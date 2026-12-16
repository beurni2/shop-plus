import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { PlatformEventSchema } from '@platform/contracts';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { afterAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, cleC, seance, boutiqueDe } from './seance';
import { aEntenduSansConfirmation } from '../worker/payment-group-do';
import { arriveeALaPorte } from './arrivee';

/**
 * ═══ A CHARGE THAT MAY HAVE TAKEN MONEY IS ALWAYS WATCHED ═══
 *
 * A payment the provider accepted but never confirmed, or one that timed out
 * here while the provider may have collected, can still be money of hers held
 * by the provider. Such a payment is never left unwatched: once the stuck
 * watch's time passes (the same TTL as every other watch), ONE `saga.stuck.v1`
 * names the open payment on the founder's « À vérifier », once, and while it is
 * open the order's dispatch row is not finished — her contact stays readable.
 *
 *   · a single door charge, accepted, never confirmed;
 *   · a package door collection, accepted, never confirmed (each of its orders);
 *   · a checkout charge that timed out here while the provider collected —
 *     alone, or her package's one collection (each of its orders).
 *
 * Beside them: an alarm that runs after the alert raises nothing more, a
 * group that tells an order again raises nothing more, and the existing
 * `payment_pending` watch answers exactly as before.
 *
 * The real combined Worker under Miniflare; the stuck TTL lowered for tests
 * (`STUCK_SAGA_TTL_MS`, unset ⇒ the 15-minute default). Every outcome is asked
 * of the order's LEDGER: its durable alert record and the founder's own row.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const T0 = '2026-12-01T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-p22-0002';
const ARM_SECRET = 'test-shop-arm-secret-p22-0002';
const FULFILL_SECRET = 'test-fulfillment-secret-p22-0002';
const SERA_SECRET = 'test-progress-sera-secret-p22-0002';
const SUPPLY_SECRET = 'test-supply-read-secret-p22-0002';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const ARM_KIND = ['buyer', 'drop', 'code'].join('_');
/** The stuck watch's time here. */
const TTL = 3_000;
const COLLECTE = { timeoutFirstNInitiates: 1, timeoutCollects: true };
const LIMITE = 60_000;
const CONTACT = { phone: '70 44 55 66', quartier: 'Dassasgho', repere: 'la boutique bleue' };
type Mode = 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
const PORTE: Mode = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

const SUPPLY = [
  { productVersionId: 'pv-ps-1', offerVersion: 'ov-ps-1', basePrice: 10_000, resellerCommission: 1_000, supplier: 'sup-ps' },
  { productVersionId: 'pv-ps-2', offerVersion: 'ov-ps-2', basePrice: 7_000, resellerCommission: 700, supplier: 'sup-ps' },
].map((v) => ({ ...v, available: 40, productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));
const MARGES: Record<string, number> = { 'pv-ps-1': 1_500, 'pv-ps-2': 1_200 };

/** Boutik+'s grouping door, with its real bounds (as colis.e2e pins it). */
function grouping(auth: string | null, body: unknown): Response {
  if (auth !== `Bearer ${SUPPLY_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const ids = (body as { productVersionIds?: unknown } | null)?.productVersionIds;
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 10 || new Set(ids).size !== ids.length || !ids.every((x) => typeof x === 'string' && x !== '')) {
    return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
  }
  const groupes = new Map<string, string[]>();
  const seuls: string[][] = [];
  for (const id of ids as string[]) {
    const f = SUPPLY.find((v) => v.productVersionId === id)?.supplier;
    if (f === undefined) seuls.push([id]);
    else groupes.set(f, [...(groupes.get(f) ?? []), id]);
  }
  return Response.json({ groups: [...groupes.values(), ...seuls] });
}

function makeMf(dir: string, extra: Record<string, string>): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
      DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
      PAYMENT_GROUP: 'PaymentGroupDO', DLQ: 'DeadLetterDO',
    },
    durableObjectsPersist: dir,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      SERA_PROGRESS_SECRET: SERA_SECRET,
      SUPPLY_READ_SECRET: SUPPLY_SECRET,
      STUCK_SAGA_TTL_MS: String(TTL),
      ...extra,
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
        if (request.method === 'POST' && path === '/fulfillment/delivery-refused') {
          if (request.headers.get('Authorization') !== `Bearer ${FULFILL_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
          const parsed = PlatformEventSchema.safeParse(await request.json().catch(() => null));
          if (!parsed.success || parsed.data.name !== 'delivery.refused.v1') return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
          return Response.json({ ok: true, status: 'restock_on_return' });
        }
        if (path === '/supply-grouping') {
          if (request.method !== 'POST') return Response.json({ error: 'method_not_allowed' }, { status: 405 });
          return grouping(request.headers.get('Authorization'), await request.json().catch(() => null));
        }
        const single = /^\/supply-projection\/([^/]+)$/.exec(path);
        if (single) {
          const v = SUPPLY.find((x) => x.productVersionId === decodeURIComponent(single[1]!));
          if (v === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
          const { supplier: _f, ...value } = v;
          return Response.json({ version: 1, asOf: new Date().toISOString(), value });
        }
        if (request.method === 'POST' && /hold|release/.test(path)) {
          return Response.json({ status: 'held', expiresAt: new Date(Date.now() + 120_000).toISOString() });
        }
        return Response.json({ status: 'not_found' }, { status: 404 });
      },
      CUSTODY: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.headers.get('Authorization') !== `Bearer ${ARM_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (body === null) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
        if (request.method === 'POST' && path === '/produce-shop/secrets/arm') return Response.json({ ok: true, status: 'armed', kind: ARM_KIND });
        if (request.method === 'POST' && path === '/produce-shop/door-reference') return Response.json({ ok: true, duplicate: false });
        if (request.method === 'POST' && path === '/produce-shop/door-signal') return Response.json({ ok: true, duplicate: false });
        return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      },
    },
  });
}

const mondes: { mf: Miniflare; dir: string }[] = [];
afterAll(async () => {
  for (const m of mondes) {
    await m.mf.dispose();
    rmSync(m.dir, { recursive: true, force: true });
  }
});

/* ─────────────────────────────── the harness ─────────────────────────────── */

function safeJson(text: string): Record<string, unknown> {
  try { return JSON.parse(text) as Record<string, unknown>; } catch { return {}; }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Audit {
  state: string;
  legKeys: Record<string, string>;
  attempts: { attemptId: string; outcome: string }[];
  doorAttempts: { attemptId: string; outcome: string }[];
  remboursement: { lignes: unknown[] } | null;
  reconAlerts: { name: string; envelope: { command_id: string; serverTime: string }; payload: Record<string, unknown> }[];
  /** The `payment_pending` watch's once-mark. */
  stuck: { emittedAt: string } | null;
  /** The open-charge watch's once-marks, by attempt or collection. */
  stuckCharges: Record<string, { emittedAt: string; commandId: string; classe: string }>;
}
interface Rang {
  orderId?: string;
  contact?: Record<string, unknown> | null;
  contactMasque?: unknown;
  remboursement?: { etat: string } | null;
  aVerifier?: { elements: { classe: string }[] } | null;
}

let seq = 0;
const rk = (): string => `rk-ps-${String((seq += 1)).padStart(4, '0')}-${'z'.repeat(10)}`;

function monde(etiquette: string, extra: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), `paiement-surveille-${etiquette}-`));
  const mf = makeMf(dir, extra);
  mondes.push({ mf, dir });

  async function call(path: string, init: RequestInit = {}) {
    const res = await mf.dispatchFetch(`http://c${path}`, init);
    const text = await res.text();
    return { status: res.status, text, json: safeJson(text) };
  }
  const post = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
    call(path, { method: 'POST', headers, body: JSON.stringify(body) });
  async function audit(orderId: string): Promise<Audit> {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    return (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as Audit;
  }
  async function jusqua(orderId: string, ok: (a: Audit) => boolean, deadlineMs: number): Promise<Audit> {
    const start = Date.now();
    let a = await audit(orderId);
    while (!ok(a) && Date.now() - start < deadlineMs) {
      await sleep(100);
      a = await audit(orderId);
    }
    return a;
  }
  /** The order's wires, as the order reads them. */
  async function boite(orderId: string): Promise<{ refusOutbox?: { status: string; deliveredAt?: string } }> {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    return (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/outbox')).json()) as { refusOutbox?: { status: string; deliveredAt?: string } };
  }
  /** What the payment group posts to one of its orders, posted again as a group retry would. */
  async function direA(orderId: string, path: string, body: unknown) {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const res = await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  }
  /** The founder's row, through the Worker's own dispatch door (key C). */
  async function rang(orderId: string): Promise<Rang | undefined> {
    let cursor: string | undefined;
    for (;;) {
      const body = (await call(`/checkout/dispatch?limit=40${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`, { headers: cleC })).json;
      const r = ((body['orders'] as Rang[]) ?? []).find((x) => x.orderId === orderId);
      if (r !== undefined) return r;
      if (typeof body['next'] !== 'string') return undefined;
      cursor = body['next'];
    }
  }
  async function boutique(n: string) {
    const S = await seance(mf, `ps${n}`);
    const B = boutiqueDe(S, 'GARDE');
    const created = await post('/storefronts', {
      commandId: `cmd-create-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
      name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-ps-${n}`, at: T0,
    }, S.bearer);
    if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
    await post(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
    for (const v of SUPPLY) {
      const pub = await post('/listings', {
        commandId: `cmd-listing-${n}-${v.productVersionId}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id,
        resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion,
        markup: MARGES[v.productVersionId], correlationId: `corr-ps-${n}`, at: T0,
      }, S.bearer);
      if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
    }
    return { slug: B.slug, resellerId: S.accountId };
  }
  async function devis(shop: { slug: string; resellerId: string }, pid: string, mode: Mode, panier?: string[]) {
    const q = await post('/checkout/quote', {
      slug: shop.slug, pid, paymentMode: mode, zoneTo: 'Ouagadougou', attributionResellerId: shop.resellerId, requestKey: rk(),
      ...(panier !== undefined ? { panier } : {}),
    });
    if (typeof q.json['quoteId'] !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
    return q.json as { quoteId: string; amountPaidAtCheckout: number; amountDueAtDelivery: number; deliveryFee: number };
  }
  async function reserver(quoteId: string, holderRef: string) {
    const r = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-rsv-${rk()}`, holderRef });
    if (r.status !== 200) throw new Error(`setup: reserve ${r.status} ${r.text}`);
  }
  const webhook = (event: unknown) => post('/checkout/webhook/payment', event, signe);
  const sera = (event: unknown) => post('/fulfillment/progress', event, { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` });
  return { mf, call, post, audit, jusqua, boite, direA, rang, boutique, devis, reserver, webhook, sera };
}

/** The certified mock's own checkout confirmation. */
function confirmation(orderId: string, key: string, amount: number) {
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({ orderId, paymentAttemptId: key, amount, correlationId: `corr-${orderId}`, requestedAtIso: T0, legType: 'checkout' });
  return provider.webhookDeliveryPlan()[0]!.event;
}
/** Her refusal at the door, the delivery fee kept by Séra: nothing she paid at checkout is owed back. */
const refusFraisGardes = (orderId: string) => ({
  name: 'delivery.refused.v1',
  envelope: { command_id: `door-buyer-refusal-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: '2026-12-01T09:00:00.000Z', version: '1' },
  payload: { order_id: orderId, task_id: `task-${orderId}`, family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true },
});

/** What the founder can see about an open payment: the stuck alerts, his « À vérifier », and whether her contact is still there. */
async function surveillance(w: ReturnType<typeof monde>, orderId: string) {
  const a = await w.audit(orderId);
  const r = await w.rang(orderId);
  return {
    alertes: a.reconAlerts
      .filter((x) => x.name === 'saga.stuck.v1')
      .map((x) => Object.fromEntries(['stuck_in', 'leg', 'attempt_id', 'collect_id'].filter((k) => k in x.payload).map((k) => [k, x.payload[k]]))),
    aVerifier: (r?.aVerifier?.elements ?? []).map((e) => e.classe),
    contactGarde: r?.contact !== null && r?.contact !== undefined && r.contactMasque === undefined,
  };
}

/* ─────────────────────────────── at her door ─────────────────────────────── */

describe('a door payment the provider accepted and never confirmed', () => {
  const w = monde('porte', {});

  it('a single door charge: one alert names the open payment, once, on « À vérifier », and while it is open her row is not finished', async () => {
    const shop = await w.boutique('0101');
    const q = await w.devis(shop, 'pv-ps-1', PORTE);
    const holderRef = 'holder-ps-0101';
    await w.reserver(q.quoteId, holderRef);
    const cree = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ps-0101', contact: CONTACT });
    expect(cree.status, cree.text).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    expect((await w.webhook(confirmation(orderId, (await w.audit(orderId)).legKeys['checkout']!, q.amountPaidAtCheckout))).status).toBe(200);
    await arriveeALaPorte(w.mf, orderId);
    const porte = await w.post(`/checkout/order/${encodeURIComponent(orderId)}/door-charge`, { holderRef, commandId: 'cmd-door-ps-0101' });
    expect(porte.status, porte.text).toBe(200);
    const tentative = (await w.audit(orderId)).doorAttempts.at(-1)!;
    expect(tentative.outcome, 'the provider accepted her door payment').toBe('accepted');
    // She gives the parcel back at the door; Séra kept the fee: nothing confirmed is owed back.
    expect((await w.sera(refusFraisGardes(orderId))).status).toBe(200);
    await sleep(500);
    const avant = await surveillance(w, orderId);

    // The watch's time passes — then passes again, to prove the alert is raised once.
    await sleep(2 * TTL + 1_500);
    const apres = await surveillance(w, orderId);
    expect({ avant: avant.contactGarde, apres }).toEqual({
      avant: true,
      apres: {
        alertes: [{ stuck_in: 'door_payment', leg: 'door', attempt_id: tentative.attemptId }],
        aVerifier: ['stuck_paiement_porte'],
        contactGarde: true,
      },
    });
  }, LIMITE);

  it('a package door collection: each of its orders gets the alert naming the collection, once, and neither row is finished', async () => {
    const shop = await w.boutique('0102');
    const panier = ['pv-ps-1', 'pv-ps-2'];
    const [qa, qb] = [await w.devis(shop, 'pv-ps-1', PORTE, panier), await w.devis(shop, 'pv-ps-2', PORTE, panier)];
    const holderRef = 'holder-ps-0102';
    for (const q of [qa, qb]) await w.reserver(q.quoteId, holderRef);
    const paid = await w.post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: 'cmd-grp-ps-0102', contact: CONTACT });
    expect(paid.status, paid.text).toBe(200);
    const groupId = String(paid.json['groupId']);
    const packageId = (paid.json['colis'] as { packageId: string }[])[0]!.packageId;
    const key = (await w.call(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, { headers: signe })).json['legKey'] as string;
    expect((await w.webhook(confirmation(groupId, key, qa.amountPaidAtCheckout + qb.amountPaidAtCheckout))).status).toBe(200);
    const [oa, ob] = [`ord-${qa.quoteId}`, `ord-${qb.quoteId}`];
    for (const id of [oa, ob]) expect((await w.audit(id)).state).toBe('confirmed');
    // One door payment for both: the provider accepts it and never confirms.
    for (const id of [oa, ob]) await arriveeALaPorte(w.mf, id);
    const porte = await w.post(`/checkout/group/${groupId}/porte`, { packageId, orderIds: [oa, ob], holderRef, commandId: 'cmd-porte-ps-0102' });
    expect(porte.status, porte.text).toBe(200);
    // Told before its time, an article answers « nothing open » with its door leg, so the group tells it again later.
    const tot = await w.direA(oa, '/entry/porte-sans-confirmation', { collectId: `${groupId}-porte-1`, requestedAt: new Date().toISOString() });
    expect({ reponse: tot.json, alertes: (await surveillance(w, oa)).alertes }).toEqual({
      reponse: { ok: true, status: 'nothing_open', doorLeg: 'due' },
      alertes: [],
    });
    for (const id of [oa, ob]) expect((await w.sera(refusFraisGardes(id))).status).toBe(200);
    await sleep(500);
    const avant = await Promise.all([oa, ob].map((id) => surveillance(w, id)));

    await sleep(2 * TTL + 1_500);
    const apres = await Promise.all([oa, ob].map((id) => surveillance(w, id)));
    const attendu = {
      alertes: [{ stuck_in: 'door_payment', leg: 'door', collect_id: `${groupId}-porte-1` }],
      aVerifier: ['stuck_paiement_porte'],
      contactGarde: true,
    };
    expect({ avant: avant.map((x) => x.contactGarde), apres }).toEqual({ avant: [true, true], apres: [attendu, attendu] });

    // Told again, as a group retry would: each order already holds its alert — nothing new is raised.
    for (const id of [oa, ob]) {
      const a = await w.audit(id);
      const deja = a.reconAlerts.filter((x) => x.name === 'saga.stuck.v1');
      const encore = await w.direA(id, '/entry/porte-sans-confirmation', { collectId: `${groupId}-porte-1`, requestedAt: String(deja[0]!.payload['pending_since']) });
      const apresRedit = await w.audit(id);
      expect({
        reponse: `${encore.status} ${String(encore.json['status'])}`,
        alertes: apresRedit.reconAlerts.filter((x) => x.name === 'saga.stuck.v1').map((x) => x.envelope.command_id),
        marque: apresRedit.stuckCharges,
      }).toEqual({
        reponse: '200 duplicate',
        alertes: deja.map((x) => x.envelope.command_id),
        marque: a.stuckCharges,
      });
    }
  }, LIMITE);

  it('the alert is raised once, not on every alarm: an alarm that runs after it raises nothing more and leaves its once-mark as it was', async () => {
    const shop = await w.boutique('0103');
    const q = await w.devis(shop, 'pv-ps-1', PORTE);
    const holderRef = 'holder-ps-0103';
    await w.reserver(q.quoteId, holderRef);
    const cree = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ps-0103', contact: CONTACT });
    expect(cree.status, cree.text).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    expect((await w.webhook(confirmation(orderId, (await w.audit(orderId)).legKeys['checkout']!, q.amountPaidAtCheckout))).status).toBe(200);
    await arriveeALaPorte(w.mf, orderId);
    const porte = await w.post(`/checkout/order/${encodeURIComponent(orderId)}/door-charge`, { holderRef, commandId: 'cmd-door-ps-0103' });
    expect(porte.status, porte.text).toBe(200);
    const tentative = (await w.audit(orderId)).doorAttempts.at(-1)!;
    expect(tentative.outcome).toBe('accepted');

    const leve = await w.jusqua(orderId, (a) => a.reconAlerts.some((x) => x.name === 'saga.stuck.v1'), TTL + 12_000);
    const alerte = leve.reconAlerts.find((x) => x.name === 'saga.stuck.v1')!;
    const marque = leve.stuckCharges[tentative.attemptId];
    expect(marque?.commandId, 'the once-mark names the alert it raised').toBe(alerte.envelope.command_id);

    // Séra's refusal arms the order's alarm at once; that alarm runs past the TTL with the payment still open.
    expect((await w.sera(refusFraisGardes(orderId))).status).toBe(200);
    const fin = Date.now() + 10_000;
    let relais = (await w.boite(orderId)).refusOutbox;
    while (relais?.status !== 'delivered' && Date.now() < fin) {
      await sleep(100);
      relais = (await w.boite(orderId)).refusOutbox;
    }
    // And another TTL later.
    await sleep(TTL + 1_500);
    const apres = await w.audit(orderId);
    expect({
      alarmeApres: relais?.status === 'delivered' && Date.parse(relais.deliveredAt!) > Date.parse(alerte.envelope.serverTime),
      alertes: apres.reconAlerts.filter((x) => x.name === 'saga.stuck.v1').map((x) => x.envelope.command_id),
      marque: apres.stuckCharges,
      aVerifier: (await surveillance(w, orderId)).aVerifier,
    }).toEqual({
      alarmeApres: true,
      alertes: [alerte.envelope.command_id],
      marque: { [tentative.attemptId]: marque },
      aVerifier: ['stuck_paiement_porte'],
    });
  }, LIMITE);

  it('the existing watch is unchanged: an order left in payment_pending raises its own alert, once, and nothing else', async () => {
    const shop = await w.boutique('0104');
    const q = await w.devis(shop, 'pv-ps-1', 'FULL_PREPAY');
    const holderRef = 'holder-ps-0104';
    await w.reserver(q.quoteId, holderRef);
    const cree = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ps-0104', contact: CONTACT });
    expect(cree.status, cree.text).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    expect((await w.audit(orderId)).state).toBe('payment_pending');

    await sleep(2 * TTL + 1_500);
    const a = await w.audit(orderId);
    expect({ ...(await surveillance(w, orderId)), marque: a.stuck !== null, marquesCharge: a.stuckCharges }).toEqual({
      alertes: [{ stuck_in: 'payment_pending' }],
      aVerifier: ['stuck_paiement'],
      contactGarde: true,
      marque: true,
      marquesCharge: {},
    });
  }, LIMITE);
});

/* ───────────────────────────── at checkout ───────────────────────────── */

describe('a checkout charge that timed out here while the provider collected', () => {
  const w = monde('echec', { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify(COLLECTE) });

  it('the failed order whose last charge timed out: one alert names the attempt, once, on « À vérifier »', async () => {
    const shop = await w.boutique('0201');
    const q = await w.devis(shop, 'pv-ps-1', 'FULL_PREPAY');
    const holderRef = 'holder-ps-0201';
    await w.reserver(q.quoteId, holderRef);
    const cree = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ps-0201', contact: CONTACT });
    expect(cree.status, cree.text).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    const a = await w.audit(orderId);
    expect(a.state).toBe('payment_failed');
    expect(a.attempts.map((x) => x.outcome)).toEqual(['timeout']);

    await sleep(2 * TTL + 1_500);
    expect(await surveillance(w, orderId)).toEqual({
      alertes: [{ stuck_in: 'payment_failed', leg: 'checkout', attempt_id: a.attempts[0]!.attemptId }],
      aVerifier: ['stuck_paiement_echoue'],
      contactGarde: true,
    });
  }, LIMITE);

  it('a package collection that timed out at checkout: each order, failed with its last charge timed out, gets the alert naming its own attempt, once', async () => {
    const shop = await w.boutique('0202');
    const panier = ['pv-ps-1', 'pv-ps-2'];
    const [qa, qb] = [await w.devis(shop, 'pv-ps-1', 'FULL_PREPAY', panier), await w.devis(shop, 'pv-ps-2', 'FULL_PREPAY', panier)];
    const holderRef = 'holder-ps-0202';
    for (const q of [qa, qb]) await w.reserver(q.quoteId, holderRef);
    const paid = await w.post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: 'cmd-grp-ps-0202', contact: CONTACT });
    expect(paid.status, paid.text).toBe(200);
    const ids = [`ord-${qa.quoteId}`, `ord-${qb.quoteId}`];
    const audits = await Promise.all(ids.map((id) => w.audit(id)));
    expect(audits.map((a) => [a.state, a.attempts.at(-1)?.outcome])).toEqual([['payment_failed', 'timeout'], ['payment_failed', 'timeout']]);

    await sleep(2 * TTL + 1_500);
    expect(await Promise.all(ids.map((id) => surveillance(w, id)))).toEqual(audits.map((a) => ({
      alertes: [{ stuck_in: 'payment_failed', leg: 'checkout', attempt_id: a.attempts.at(-1)!.attemptId }],
      aVerifier: ['stuck_paiement_echoue'],
      contactGarde: true,
    })));
  }, LIMITE);
});

describe('the group counts an article told only once it has heard', () => {
  it('the alert recorded or already held, an unknown collection, or nothing open on a paid door leg: told; nothing open on a leg not paid, a refusal, or no answer: told again on the next pass', () => {
    expect({
      recorded: aEntenduSansConfirmation(200, { ok: true, status: 'recorded' }),
      duplicate: aEntenduSansConfirmation(200, { ok: true, status: 'duplicate' }),
      inconnue: aEntenduSansConfirmation(404, { ok: false, reason: 'unknown_order' }),
      payee: aEntenduSansConfirmation(200, { ok: true, status: 'nothing_open', doorLeg: 'paid' }),
      due: aEntenduSansConfirmation(200, { ok: true, status: 'nothing_open', doorLeg: 'due' }),
      sansJambe: aEntenduSansConfirmation(200, { ok: true, status: 'nothing_open' }),
      malforme: aEntenduSansConfirmation(400, { ok: false, reason: 'malformed' }),
      muet: aEntenduSansConfirmation(503, null),
    }).toEqual({ recorded: true, duplicate: true, inconnue: true, payee: true, due: false, sansJambe: false, malforme: false, muet: false });
  });
});
