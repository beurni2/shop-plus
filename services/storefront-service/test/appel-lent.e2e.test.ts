import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { PackageLostEventSchema, PlatformEventSchema } from '@platform/contracts';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { afterAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, seance, boutiqueDe } from './seance';
import { composeSandboxRefund } from '../../../scripts/sandbox-payment-confirm.mjs';
import { groupIdFor } from '../src/payment-group-core.js';

/**
 * ═══ WHAT LANDS WHILE THE PROVIDER IS ASKED IS KEPT ═══
 *
 * A real provider takes time to answer, and its webhook can reach the order
 * while the order's own call is still out. The order object lets other
 * requests in while it waits on that call, so whatever they write must still
 * stand when the call's answer comes back:
 *
 *   · a confirmation that lands while her charge is out is never overwritten
 *     by the charge's late answer — a confirmed order stays confirmed, its
 *     money held, the supplier and Séra told, nothing released;
 *   · a refund line added while another refund is being asked stays, and is
 *     asked next — the full amount comes back;
 *   · a package is paid whole or not at all: a confirmation is never handed
 *     to an order that has not yet heard the package's payment failed; while
 *     one cannot hear it, the provider is answered 503 and redelivers.
 *
 * Beside them, what must not change: a charge that truly failed still fails
 * and releases the reservation, with or without a call time; its late
 * confirmation is still refunded in full; a package confirmed in time is
 * confirmed whole; a refusal whose delivery fee Séra kept reconciles clean.
 *
 * The real combined Worker under Miniflare. The certified sandbox stand-in is
 * given a call time (`callTimeMs`: every answer it gives comes after that many
 * ms on a real timer; absent — the deployed value — it answers at once). The
 * confirmations are the certified mock's own events. Every outcome is asked of
 * the order's LEDGER (its audit, its outboxes, its refund lines, what reached
 * the supplier), never of a door's answer alone.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const T0 = '2026-12-01T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-p22-0001';
const INTAKE_SECRET = 'test-sera-intake-secret-p22-0001';
const ARM_SECRET = 'test-shop-arm-secret-p22-0001';
const FULFILL_SECRET = 'test-fulfillment-secret-p22-0001';
const SERA_SECRET = 'test-progress-sera-secret-p22-0001';
const SUPPLY_SECRET = 'test-supply-read-secret-p22-0001';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const ARM_KIND = ['buyer', 'drop', 'code'].join('_');
/** The provider's call time: long enough for a webhook to land inside it. */
const APPEL = 1_500;
/** The certified sandbox's time-out knob: the charge times out here, the provider took the money. */
const COLLECTE = { timeoutFirstNInitiates: 1, timeoutCollects: true };
const LIMITE = 60_000;
const CONTACT = { phone: '70 44 55 66', quartier: 'Dassasgho', repere: 'la boutique bleue' };
type Mode = 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
const PORTE: Mode = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

/** Three articles of one supplier (one package when bought together), door-eligible. */
const SUPPLY = [
  { productVersionId: 'pv-al-1', offerVersion: 'ov-al-1', basePrice: 2_000, resellerCommission: 200, supplier: 'sup-al' },
  { productVersionId: 'pv-al-2', offerVersion: 'ov-al-2', basePrice: 10_000, resellerCommission: 1_000, supplier: 'sup-al' },
  { productVersionId: 'pv-al-3', offerVersion: 'ov-al-3', basePrice: 4_000, resellerCommission: 400, supplier: 'sup-al' },
].map((v) => ({ ...v, available: 40, productName: 'Pagne tissé', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));
const MARGES: Record<string, number> = { 'pv-al-1': 333, 'pv-al-2': 1_500, 'pv-al-3': 600 };

/** The media door's write key, given only to the world that sends a voice note. */
const MEDIA_KEY = 'test-media-write-key-p22-0001';
/**
 * When set, the media door awaits this before answering (repere-audio's
 * barrier): her voice note is the one outside call a package payment makes
 * after its attempt is durable and before any of its orders is created.
 */
let barriereMedia: (() => Promise<void>) | null = null;
/** A WebM note as the recorder emits one: the EBML head, then opaque data. */
const webmNote = (): string => {
  const b = new Uint8Array(180).fill(0x42);
  b[0] = 0x1a; b[1] = 0x45; b[2] = 0xdf; b[3] = 0xa3;
  return Buffer.from(b).toString('base64');
};

/** Every order id the supplier's confirmed-order door heard, and every funding fact Séra's intake heard. */
const fournisseur: string[] = [];
const faitsSera: string[] = [];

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
      SERA_INTAKE_BASE: 'https://sera-intake.p22.test',
      SERA_INTAKE_SECRET: INTAKE_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      SERA_PROGRESS_SECRET: SERA_SECRET,
      SUPPLY_READ_SECRET: SUPPLY_SECRET,
      ...extra,
    },
    // Séra's intake: the funding fact is the Worker's outbound fetch.
    outboundService: async (request: Request) => {
      const corps = await request.text();
      if (request.headers.get('Authorization') !== `Bearer ${INTAKE_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
      const fact = safeJson(corps);
      if (typeof fact['orderId'] === 'string') faitsSera.push(fact['orderId']);
      return Response.json({ ok: true, orderId: fact['orderId'], applied: true });
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
          const body = (await request.json().catch(() => null)) as { payload?: { orderId?: string } } | null;
          if (typeof body?.payload?.orderId === 'string') fournisseur.push(body.payload.orderId);
          return Response.json({ ok: true, status: 'registered' });
        }
        if (request.method === 'POST' && path === '/fulfillment/delivery-refused') {
          if (request.headers.get('Authorization') !== `Bearer ${FULFILL_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
          const parsed = PlatformEventSchema.safeParse(await request.json().catch(() => null));
          if (!parsed.success || parsed.data.name !== 'delivery.refused.v1') return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
          return Response.json({ ok: true, status: 'no_restock', faultClass: 'seller' });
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
      // The certified media door (repere-audio's): each clause is the real route's own bound.
      MEDIA: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method !== 'POST' || path !== '/media/audio') return Response.json({ service: 'media-service', status: 'not_found' }, { status: 404 });
        const key = request.headers.get('X-Write-Key');
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (barriereMedia !== null) await barriereMedia();
        if (key !== MEDIA_KEY) return Response.json({ error: 'unauthorized' }, { status: 401 });
        const isWebm = bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
        if (!isWebm) return Response.json({ error: 'rejected', reason: 'unsupported_type' }, { status: 400 });
        return Response.json({ ref: `media/${crypto.randomUUID()}`, contentType: 'audio/webm', durationSeconds: null, byteLength: bytes.length }, { status: 201 });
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
const somme = (xs: readonly { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);

interface Ligne { legType: string; collectRef: string; amount: number; refundKey: string; etat: string; essais: number }
interface Audit {
  state: string;
  inputCount: number;
  legKeys: Record<string, string>;
  attempts: { attemptId: string; providerKey: string; outcome: string }[];
  doorAttempts: { attemptId: string; providerKey: string; outcome: string }[];
  escrow: { paymentLegs: { legType: string; amount: number; collectRef: string }[] } | null;
  release: { status: string; reason: string } | null;
  holdRelease: { status: string; reason: string } | null;
  remboursement: { decision: string; refus: { nature: string } | null; lignes: Ligne[] } | null;
  refunds: { amount: number; refundKey: string; collectRef: string }[];
  reconAlerts: { name: string; payload: Record<string, unknown> }[];
  doorLeg: string;
  stuckCharges: Record<string, unknown>;
}
interface Boite { outbox?: { status: string }; seraOutbox?: { status: string } }

let seq = 0;
const rk = (): string => `rk-al-${String((seq += 1)).padStart(4, '0')}-${'z'.repeat(10)}`;

/** One Worker, its own persist directory, its own bindings. */
function monde(etiquette: string, extra: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), `appel-lent-${etiquette}-`));
  const mf = makeMf(dir, extra);
  mondes.push({ mf, dir });

  async function call(path: string, init: RequestInit = {}) {
    const res = await mf.dispatchFetch(`http://c${path}`, init);
    const text = await res.text();
    return { status: res.status, text, json: safeJson(text) };
  }
  const post = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
    call(path, { method: 'POST', headers, body: JSON.stringify(body) });
  async function doLire(orderId: string, path: string): Promise<Record<string, unknown>> {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    return (await (await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`)).json()) as Record<string, unknown>;
  }
  const audit = async (orderId: string) => (await doLire(orderId, '/entry/audit')) as unknown as Audit & { exists?: boolean };
  const boite = async (orderId: string) => (await doLire(orderId, '/entry/outbox')) as unknown as Boite;
  async function jusqua(orderId: string, ok: (a: Audit) => boolean, deadlineMs = 10_000): Promise<Audit> {
    const start = Date.now();
    let a = await audit(orderId);
    while (!ok(a) && Date.now() - start < deadlineMs) {
      await sleep(50);
      a = await audit(orderId);
    }
    return a;
  }

  async function boutique(n: string) {
    const S = await seance(mf, `al${n}`);
    const B = boutiqueDe(S, 'LENT');
    const created = await post('/storefronts', {
      commandId: `cmd-create-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
      name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-al-${n}`, at: T0,
    }, S.bearer);
    if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
    await post(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
    for (const v of SUPPLY) {
      const pub = await post('/listings', {
        commandId: `cmd-listing-${n}-${v.productVersionId}`, listingId: `lst-al-${n}-${v.productVersionId}`, storefrontId: B.id,
        resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion,
        markup: MARGES[v.productVersionId], correlationId: `corr-al-${n}`, at: T0,
      }, S.bearer);
      if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
    }
    return { slug: B.slug, resellerId: S.accountId };
  }
  async function devis(shop: { slug: string; resellerId: string }, pid: string, mode: Mode = 'FULL_PREPAY', panier?: string[]) {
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
  const webhookPorte = (event: unknown) => post('/checkout/webhook/door', event, signe);
  const sera = (event: unknown) => post('/fulfillment/progress', event, { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` });
  const reconcile = async (orderId: string) => {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    return (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/reconcile')).json()) as Record<string, unknown>;
  };

  /** The refunds the order asked, read behind the webhook key; each confirmed as the provider would, once. */
  async function confirmerDemandes(orderId: string, dejaConfirmes: Set<string>): Promise<number> {
    const r = await call(`/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, { headers: signe });
    if (r.status !== 200) return 0;
    let n = 0;
    for (const d of (r.json['remboursements'] as { legType: string; refundKey: string; amount: number; collectRef: string }[]) ?? []) {
      if (dejaConfirmes.has(d.refundKey)) continue;
      const ok = await post('/checkout/webhook/refund', composeSandboxRefund(orderId, d, new Date().toISOString()), signe);
      expect(ok.status, ok.text).toBe(200);
      dejaConfirmes.add(d.refundKey);
      n += 1;
    }
    return n;
  }
  /**
   * The provider confirms every refund the order asks, as it asks them, until
   * nothing is left to ask and nothing new appears for a while.
   */
  async function rembourserCeQuiEstDemande(orderId: string, calmeMs = 3 * APPEL): Promise<Audit> {
    const confirmes = new Set<string>();
    let calmeDepuis = Date.now();
    const fin = Date.now() + 30_000;
    while (Date.now() < fin) {
      const a = await audit(orderId);
      const enAttente = (a.remboursement?.lignes ?? []).some((l) => l.etat === 'a_demander');
      const n = await confirmerDemandes(orderId, confirmes);
      if (n > 0 || enAttente) calmeDepuis = Date.now();
      else if (Date.now() - calmeDepuis > calmeMs) return a;
      await sleep(100);
    }
    return audit(orderId);
  }

  return { mf, call, post, doLire, audit, boite, jusqua, boutique, devis, reserver, webhook, webhookPorte, sera, reconcile, rembourserCeQuiEstDemande };
}

/** The certified mock's own checkout confirmation of what it collected under this key. */
function confirmation(orderId: string, key: string, amount: number, correlationId = `corr-${orderId}`) {
  const provider = new MockPaymentProvider(COLLECTE);
  expect(provider.initiateCharge({ orderId, paymentAttemptId: key, amount, correlationId, requestedAtIso: T0, legType: 'checkout' }).outcome).toBe('timeout');
  return provider.webhookDeliveryPlan()[0]!.event;
}
/** The certified mock's own door confirmation. */
function confirmationPorte(orderId: string, key: string, amount: number) {
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({ orderId, paymentAttemptId: key, amount, correlationId: `corr-${orderId}`, requestedAtIso: T0, legType: 'door' });
  return provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1')!.event;
}
/** Her refusal at the door, the delivery fee kept by Séra. */
const refusFraisGardes = (orderId: string) => ({
  name: 'delivery.refused.v1',
  envelope: { command_id: `door-buyer-refusal-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: '2026-12-01T09:00:00.000Z', version: '1' },
  payload: { order_id: orderId, task_id: `task-${orderId}`, family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true },
});
const perdu = (orderId: string) =>
  PackageLostEventSchema.parse({
    name: 'package.lost.v1',
    envelope: { command_id: `package-lost-${orderId}`, correlation_id: `corr-lost-${orderId}`, aggregateVersion: 1, actor: 'custody-service:e1', serverTime: '2026-12-01T10:00:00.000Z', version: '1' },
    payload: { orderId, at: '2026-12-01T10:00:00.000Z' },
  });

/**
 * A charge that truly failed (no confirmation while it was out), then the
 * provider's late confirmation: what the order wrote at the failure, and how
 * it ended once every refund it asked was confirmed.
 */
async function echecPuisConfirmationTardive(w: ReturnType<typeof monde>, n: string) {
  const shop = await w.boutique(n);
  const q = await w.devis(shop, 'pv-al-1');
  const holderRef = `holder-al-${n}`;
  await w.reserver(q.quoteId, holderRef);
  const orderId = `ord-${q.quoteId}`;
  const cree = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: `cmd-order-al-${n}`, contact: CONTACT });
  expect(cree.status, cree.text).toBe(200);
  const echec = await w.audit(orderId);
  const tard = await w.webhook(confirmation(orderId, echec.legKeys['checkout']!, q.amountPaidAtCheckout));
  expect(tard.status, tard.text).toBe(200);
  const fin = await w.rembourserCeQuiEstDemande(orderId);
  return {
    echec: {
      state: echec.state,
      attempts: echec.attempts.map((x) => x.outcome),
      escrow: echec.escrow,
      release: echec.release?.reason ?? null,
      holdRelease: echec.holdRelease?.reason ?? null,
    },
    fin: {
      state: fin.state,
      lignes: (fin.remboursement?.lignes ?? []).map((l) => [l.legType, l.amount, l.etat]),
      rendu: somme(fin.refunds),
    },
    fournisseurDit: fournisseur.includes(orderId),
  };
}
/** What both worlds must read: the failure written, the reservation released, then all of it refunded. */
const ECHEC_PUIS_REMBOURSE = {
  echec: { state: 'payment_failed', attempts: ['timeout'], escrow: null, release: 'payment_failed', holdRelease: 'payment_failed' },
  fin: { state: 'refunded', lignes: [['checkout', 3_333, 'demande']], rendu: 3_333 },
  fournisseurDit: false,
};

/* ─────────────────────────── a checkout charge ─────────────────────────── */

describe('a checkout charge the provider answers slowly', () => {
  const w = monde('r1', { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ ...COLLECTE, callTimeMs: APPEL }) });

  it('a confirmation that lands while her charge is out is never overwritten by the charge\'s late time-out: the order stays confirmed, its money held, the supplier and Séra told, nothing released — and a redelivery opens no refund', async () => {
    const shop = await w.boutique('0001');
    const q = await w.devis(shop, 'pv-al-1');
    expect(q.amountPaidAtCheckout).toBe(3_333);
    const holderRef = 'holder-al-0001';
    await w.reserver(q.quoteId, holderRef);
    const orderId = `ord-${q.quoteId}`;

    let repondu = false;
    const enVol = w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-al-0001', contact: CONTACT })
      .finally(() => { repondu = true; });
    // The charge is out: its attempt is durable before the provider is called.
    const pendant = await w.jusqua(orderId, (a) => a.attempts?.length === 1 && typeof a.legKeys?.['checkout'] === 'string');
    const key = pendant.legKeys['checkout']!;
    const event = confirmation(orderId, key, 3_333);
    const r = await w.webhook(event);
    expect(`${r.status} ${String(r.json['status'])}`, r.text).toBe('200 applied');
    expect(repondu, 'the confirmation landed while her charge was still out').toBe(false);
    const cree = await enVol;
    expect(cree.status, cree.text).toBe(200);
    expect((await w.audit(orderId)).attempts.map((x) => x.outcome), 'the provider\'s answer to the call was the time-out').toEqual(['timeout']);

    // The wires the confirmation queued have had time to leave.
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline && !(fournisseur.includes(orderId) && faitsSera.includes(orderId))) await sleep(100);
    const lu = async () => {
      const a = await w.audit(orderId);
      const b = await w.boite(orderId);
      return {
        state: a.state,
        checkoutLeg: a.escrow?.paymentLegs.filter((l) => l.legType === 'checkout').map((l) => l.amount) ?? [],
        release: a.release?.status ?? null,
        holdRelease: a.holdRelease?.status ?? null,
        remboursement: a.remboursement?.lignes.map((l) => l.amount) ?? null,
        fournisseurDit: fournisseur.includes(orderId),
        seraDit: faitsSera.includes(orderId),
        outbox: b.outbox?.status ?? null,
        seraOutbox: b.seraOutbox?.status ?? null,
      };
    };
    const apresLAppel = await lu();
    const doublon = await w.webhook(event);
    await sleep(500);
    const apresDoublon = await lu();

    const attendu = {
      state: 'confirmed', checkoutLeg: [3_333], release: null, holdRelease: null, remboursement: null,
      fournisseurDit: true, seraDit: true, outbox: 'delivered', seraOutbox: 'delivered',
    };
    expect({ apresLAppel, doublon: `${doublon.status} ${String(doublon.json['status'])}`, apresDoublon }).toEqual({
      apresLAppel: attendu,
      doublon: '200 duplicate',
      apresDoublon: attendu,
    });
  }, LIMITE);

  it('a charge that truly failed under the call time still fails and releases the reservation, and its late confirmation is still refunded in full', async () => {
    expect(await echecPuisConfirmationTardive(w, '0011')).toEqual(ECHEC_PUIS_REMBOURSE);
  }, LIMITE);
});

describe('with no call time (the deployed value)', () => {
  const w = monde('r0', { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify(COLLECTE) });

  it('the charge answers as today: the failure is written, the reservation released, and the late confirmation refunded in full', async () => {
    expect(await echecPuisConfirmationTardive(w, '0010')).toEqual(ECHEC_PUIS_REMBOURSE);
  }, LIMITE);
});

/* ───────────────────────────── a refund ask ───────────────────────────── */

describe('a refund the provider answers slowly', () => {
  const w = monde('r2', { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ callTimeMs: APPEL }) });

  it('paid at the door, the parcel lost: the door confirmation lands while the checkout refund is being asked — the line it adds stays and is asked next, both are confirmed, and the full amount comes back', async () => {
    const shop = await w.boutique('0002');
    const q = await w.devis(shop, 'pv-al-2', PORTE);
    const [D, BM] = [q.amountPaidAtCheckout, q.amountDueAtDelivery];
    expect(D).toBe(q.deliveryFee);
    const holderRef = 'holder-al-0002';
    await w.reserver(q.quoteId, holderRef);
    const cree = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-al-0002', contact: CONTACT });
    expect(cree.status, cree.text).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    const paye = await w.webhook(confirmationPorteCheckout(orderId, (await w.audit(orderId)).legKeys['checkout']!, D));
    expect(paye.status, paye.text).toBe(200);
    // At her door the provider is asked for the product; it accepts and has not confirmed yet.
    const porte = await w.post(`/checkout/order/${encodeURIComponent(orderId)}/door-charge`, { holderRef, commandId: 'cmd-door-al-0002' });
    expect(porte.status, porte.text).toBe(200);
    const doorKey = (await w.audit(orderId)).legKeys['door']!;

    // The parcel is lost; the refund opens, and the checkout leg is asked back of the provider.
    expect((await w.sera(perdu(orderId))).status).toBe(200);
    const pendant = await w.jusqua(orderId, (a) => (a.remboursement?.lignes ?? []).some((l) => l.legType === 'checkout' && l.essais >= 1 && l.etat === 'a_demander'));
    expect(pendant.remboursement?.lignes.map((l) => [l.legType, l.etat])).toEqual([['checkout', 'a_demander']]);
    // While that ask is out, the provider's door confirmation lands.
    const tard = await w.webhookPorte(confirmationPorte(orderId, doorKey, BM));
    expect(tard.status, tard.text).toBe(200);
    const auMilieu = await w.audit(orderId);
    expect(auMilieu.remboursement!.lignes.find((l) => l.legType === 'checkout')!.etat, 'the door confirmation landed while the checkout refund was still being asked').toBe('a_demander');

    const fin = await w.rembourserCeQuiEstDemande(orderId);
    const rapprochement = await w.reconcile(orderId);
    expect({
      state: fin.state,
      lignes: (fin.remboursement?.lignes ?? []).map((l) => [l.legType, l.amount, l.etat]).sort(),
      rendu: somme(fin.refunds),
      // The pass holds `refunded` to every refund it owed: an unrefunded leg would be named here.
      rapprochement: ((rapprochement['alerts'] as { payload: Record<string, unknown> }[]) ?? []).map((x) => x.payload['alert']),
    }).toEqual({
      state: 'refunded',
      lignes: [['checkout', D, 'demande'], ['door', BM, 'demande']],
      rendu: BM + D,
      rapprochement: [],
    });
  }, LIMITE);

  it('her refusal with the delivery fee kept: what she paid beyond the fee comes back, and the pass reads the refunded order clean', async () => {
    const shop = await w.boutique('0014');
    const q = await w.devis(shop, 'pv-al-2');
    const holderRef = 'holder-al-0014';
    await w.reserver(q.quoteId, holderRef);
    const cree = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-al-0014', contact: CONTACT });
    expect(cree.status, cree.text).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    const paye = await w.webhook(confirmationPorteCheckout(orderId, (await w.audit(orderId)).legKeys['checkout']!, q.amountPaidAtCheckout));
    expect(paye.status, paye.text).toBe(200);
    expect((await w.sera(refusFraisGardes(orderId))).status).toBe(200);

    const fin = await w.rembourserCeQuiEstDemande(orderId);
    const rapprochement = await w.reconcile(orderId);
    expect({
      state: fin.state,
      lignes: (fin.remboursement?.lignes ?? []).map((l) => [l.legType, l.amount, l.etat]),
      rendu: somme(fin.refunds),
      rapprochement: ((rapprochement['alerts'] as { payload: Record<string, unknown> }[]) ?? []).map((x) => x.payload['alert']),
    }).toEqual({
      state: 'refunded',
      lignes: [['checkout', q.amountPaidAtCheckout - q.deliveryFee, 'demande']],
      rendu: q.amountPaidAtCheckout - q.deliveryFee,
      rapprochement: [],
    });
  }, LIMITE);

  it('a package whose one collection is confirmed in time is confirmed whole: every order confirmed, its share held, the supplier told, nothing refunded', async () => {
    const shop = await w.boutique('0012');
    const panier = ['pv-al-1', 'pv-al-2'];
    const [q1, q2] = [await w.devis(shop, 'pv-al-1', 'FULL_PREPAY', panier), await w.devis(shop, 'pv-al-2', 'FULL_PREPAY', panier)];
    const holderRef = 'holder-al-0012';
    for (const q of [q1, q2]) await w.reserver(q.quoteId, holderRef);
    const paid = await w.post('/checkout/group', { quoteIds: [q1.quoteId, q2.quoteId], holderRef, commandId: 'cmd-grp-al-0012', contact: CONTACT });
    expect(paid.status, paid.text).toBe(200);
    const groupId = String(paid.json['groupId']);
    const parts = [
      { orderId: `ord-${q1.quoteId}`, amount: q1.amountPaidAtCheckout },
      { orderId: `ord-${q2.quoteId}`, amount: q2.amountPaidAtCheckout },
    ];
    const key = (await w.call(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, { headers: signe })).json['legKey'] as string;
    const r = await w.webhook(confirmationPorteCheckout(groupId, key, somme(parts)));
    expect(r.status, r.text).toBe(200);
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline && !parts.every((p) => fournisseur.includes(p.orderId))) await sleep(100);
    const fins = await Promise.all(parts.map((p) => w.audit(p.orderId)));
    expect(parts.map((p, i) => ({
      state: fins[i]!.state,
      checkoutLeg: fins[i]!.escrow?.paymentLegs.filter((l) => l.legType === 'checkout').map((l) => l.amount) ?? [],
      remboursement: fins[i]!.remboursement,
      fournisseurDit: fournisseur.includes(p.orderId),
    }))).toEqual(parts.map((p) => ({ state: 'confirmed', checkoutLeg: [p.amount], remboursement: null, fournisseurDit: true })));
  }, LIMITE);
});

/** The checkout leg of a door-mode order, confirmed by the certified mock (no time-out). */
function confirmationPorteCheckout(orderId: string, key: string, amount: number) {
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({ orderId, paymentAttemptId: key, amount, correlationId: `corr-${orderId}`, requestedAtIso: T0, legType: 'checkout' });
  return provider.webhookDeliveryPlan()[0]!.event;
}

/* ─────────────────────────────── a package ─────────────────────────────── */

describe('a package paid in one collection', () => {
  const w = monde('r3', {
    PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify(COLLECTE),
    PAYMENT_GROUP_SANDBOX_BEHAVIOR: JSON.stringify({ noticePassesCutAfterFirstOrder: 1 }),
  });

  it('the collection times out and one order has not heard it yet when the late confirmation lands: both end the same way — nothing confirmed to the supplier, all of the money refunded', async () => {
    const shop = await w.boutique('0003');
    const panier = ['pv-al-1', 'pv-al-2'];
    const [q1, q2] = [await w.devis(shop, 'pv-al-1', 'FULL_PREPAY', panier), await w.devis(shop, 'pv-al-2', 'FULL_PREPAY', panier)];
    const holderRef = 'holder-al-0003';
    for (const q of [q1, q2]) await w.reserver(q.quoteId, holderRef);
    const paid = await w.post('/checkout/group', { quoteIds: [q1.quoteId, q2.quoteId], holderRef, commandId: 'cmd-grp-al-0003', contact: CONTACT });
    expect(paid.status, paid.text).toBe(200);
    expect((paid.json['colis'] as unknown[] | undefined)?.length, 'the two articles are one package').toBe(1);
    const groupId = String(paid.json['groupId']);
    const parts = [
      { orderId: `ord-${q1.quoteId}`, amount: q1.amountPaidAtCheckout },
      { orderId: `ord-${q2.quoteId}`, amount: q2.amountPaidAtCheckout },
    ];
    const total = somme(parts);
    // The certified fault held one order's failure notice back.
    const etats = await Promise.all(parts.map(async (p) => (await w.audit(p.orderId)).state));
    expect([...etats].sort(), 'one order heard the failure, the other not yet').toEqual(['payment_failed', 'payment_pending']);

    const key = (await w.call(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, { headers: signe })).json['legKey'] as string;
    const r = await w.webhook(confirmation(groupId, key, total, `corr-${groupId}`));
    expect(r.status, r.text).toBe(200);

    const fins: Audit[] = [];
    for (const p of parts) fins.push(await w.rembourserCeQuiEstDemande(p.orderId, 2_000));
    expect(parts.map((p, i) => ({
      state: fins[i]!.state,
      lignes: (fins[i]!.remboursement?.lignes ?? []).map((l) => l.amount),
      rendu: somme(fins[i]!.refunds),
      fournisseurDit: fournisseur.includes(p.orderId),
    }))).toEqual(parts.map((p) => ({ state: 'refunded', lignes: [p.amount], rendu: p.amount, fournisseurDit: false })));
    expect(somme(fins.flatMap((a) => a.refunds)), 'all of the collection comes back').toBe(total);
  }, LIMITE);
});

describe('a package whose failure notice cannot reach every order when the late confirmation lands', () => {
  const w = monde('r3b', {
    PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify(COLLECTE),
    PAYMENT_GROUP_SANDBOX_BEHAVIOR: JSON.stringify({ noticePassesCutAfterFirstOrder: 2 }),
  });

  it('the provider is answered 503 and no order is handed anything; its redelivery finds every order failed, and all of the money is refunded', async () => {
    const shop = await w.boutique('0013');
    const panier = ['pv-al-1', 'pv-al-2', 'pv-al-3'];
    const qs = [];
    for (const pid of panier) qs.push(await w.devis(shop, pid, 'FULL_PREPAY', panier));
    const holderRef = 'holder-al-0013';
    for (const q of qs) await w.reserver(q.quoteId, holderRef);
    const paid = await w.post('/checkout/group', { quoteIds: qs.map((q) => q.quoteId), holderRef, commandId: 'cmd-grp-al-0013', contact: CONTACT });
    expect(paid.status, paid.text).toBe(200);
    expect((paid.json['colis'] as unknown[] | undefined)?.length, 'the three articles are one package').toBe(1);
    const groupId = String(paid.json['groupId']);
    const parts = qs.map((q) => ({ orderId: `ord-${q.quoteId}`, amount: q.amountPaidAtCheckout }));
    const total = somme(parts);
    const key = (await w.call(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, { headers: signe })).json['legKey'] as string;
    const event = confirmation(groupId, key, total, `corr-${groupId}`);

    const occupe = await w.webhook(event);
    const pendant = await Promise.all(parts.map((p) => w.audit(p.orderId)));
    expect({
      reponse: `${occupe.status} ${String(occupe.json['error'])}`,
      etats: pendant.map((a) => a.state).sort(),
      remboursements: pendant.map((a) => a.remboursement),
    }, 'one order still had not heard the failure: nothing was handed to any order').toEqual({
      reponse: '503 paiement_occupe',
      etats: ['payment_failed', 'payment_failed', 'payment_pending'],
      remboursements: [null, null, null],
    });

    const redelivery = await w.webhook(event);
    expect(redelivery.status, redelivery.text).toBe(200);
    const fins: Audit[] = [];
    for (const p of parts) fins.push(await w.rembourserCeQuiEstDemande(p.orderId, 2_000));
    expect(parts.map((p, i) => ({
      state: fins[i]!.state,
      rendu: somme(fins[i]!.refunds),
      fournisseurDit: fournisseur.includes(p.orderId),
    }))).toEqual(parts.map((p) => ({ state: 'refunded', rendu: p.amount, fournisseurDit: false })));
    expect(somme(fins.flatMap((a) => a.refunds)), 'all of the collection comes back').toBe(total);
  }, LIMITE);
});

/* ─────────────── a package confirmed while the provider is asked ─────────────── */

/** What one order's books say once its payment's wires have had time to leave. */
async function livre(w: ReturnType<typeof monde>, orderId: string) {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline && !(fournisseur.includes(orderId) && faitsSera.includes(orderId))) await sleep(100);
  const a = await w.audit(orderId);
  const b = await w.boite(orderId);
  return {
    state: a.state,
    checkoutLeg: a.escrow?.paymentLegs.filter((l) => l.legType === 'checkout').map((l) => l.amount) ?? [],
    release: a.release?.status ?? null,
    holdRelease: a.holdRelease?.status ?? null,
    remboursement: a.remboursement?.lignes.map((l) => l.amount) ?? null,
    rendu: somme(a.refunds),
    fournisseurDit: fournisseur.includes(orderId),
    seraDit: faitsSera.includes(orderId),
    outbox: b.outbox?.status ?? null,
    seraOutbox: b.seraOutbox?.status ?? null,
  };
}

describe('a package whose one collection is confirmed while the provider is still asked', () => {
  const w = monde('r5', {
    PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ ...COLLECTE, callTimeMs: APPEL }),
    PAYMENT_GROUP_SANDBOX_BEHAVIOR: JSON.stringify({ confirmationPassesCutAfterFirstOrder: 1 }),
  });

  it('one order cannot take the confirmation the first time, and the charge then answers a time-out: the package is still paid whole — every order confirmed, its share held, the supplier and Séra told, nothing released or refunded — and a redelivery changes nothing', async () => {
    const shop = await w.boutique('0005');
    const panier = ['pv-al-1', 'pv-al-2'];
    const qs = [await w.devis(shop, 'pv-al-1', 'FULL_PREPAY', panier), await w.devis(shop, 'pv-al-2', 'FULL_PREPAY', panier)];
    const holderRef = 'holder-al-0005';
    for (const q of qs) await w.reserver(q.quoteId, holderRef);
    const quoteIds = qs.map((q) => q.quoteId);
    const groupId = await groupIdFor(quoteIds);
    const parts = qs.map((q) => ({ orderId: `ord-${q.quoteId}`, amount: q.amountPaidAtCheckout }));

    let repondu = false;
    const enVol = w.post('/checkout/group', { quoteIds, holderRef, commandId: 'cmd-grp-al-0005', contact: CONTACT })
      .finally(() => { repondu = true; });
    // Every order waits on this attempt: the one charge is out.
    for (const p of parts) await w.jusqua(p.orderId, (a) => a.state === 'payment_pending');
    await sleep(200);
    const key = (await w.call(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, { headers: signe })).json['legKey'] as string;
    const event = confirmation(groupId, key, somme(parts), `corr-${groupId}`);
    const premiere = await w.webhook(event);
    expect(premiere.status, `one order could not take it, so the provider redelivers: ${premiere.text}`).toBe(503);
    expect(repondu, 'the confirmation landed while the charge was still out').toBe(false);
    const paye = await enVol;
    expect(paye.status, paye.text).toBe(200);

    const redelivery = await w.webhook(event);
    expect(`${redelivery.status} ${String(redelivery.json['status'])}`, redelivery.text).toBe('200 applied');
    const apres = [];
    for (const p of parts) apres.push(await livre(w, p.orderId));
    const doublon = await w.webhook(event);
    await sleep(500);
    const apresDoublon = [];
    for (const p of parts) apresDoublon.push(await livre(w, p.orderId));

    const attendu = parts.map((p) => ({
      state: 'confirmed', checkoutLeg: [p.amount], release: null, holdRelease: null, remboursement: null, rendu: 0,
      fournisseurDit: true, seraDit: true, outbox: 'delivered', seraOutbox: 'delivered',
    }));
    expect({ apres, doublon: `${doublon.status} ${String(doublon.json['status'])}`, apresDoublon }).toEqual({
      apres: attendu,
      doublon: '200 duplicate',
      apresDoublon: attendu,
    });
  }, LIMITE);
});

describe('a package whose next attempt is still being built when a confirmation lands', () => {
  const w = monde('r6', { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify(COLLECTE), MEDIA_WRITE_KEY: MEDIA_KEY });

  it('the provider is answered 503 and no order is handed anything; once her payment is decided, its redelivery finds the whole package on one side — every order confirmed, nothing refunded', async () => {
    const shop = await w.boutique('0006');
    const panier = ['pv-al-1', 'pv-al-2'];
    const qs = [await w.devis(shop, 'pv-al-1', 'FULL_PREPAY', panier), await w.devis(shop, 'pv-al-2', 'FULL_PREPAY', panier)];
    const holderRef = 'holder-al-0006';
    for (const q of qs) await w.reserver(q.quoteId, holderRef);
    const quoteIds = qs.map((q) => q.quoteId);
    const parts = qs.map((q) => ({ orderId: `ord-${q.quoteId}`, amount: q.amountPaidAtCheckout }));

    // Her first payment times out (the provider took the money): every order hears it failed.
    const premier = await w.post('/checkout/group', { quoteIds, holderRef, commandId: 'cmd-grp-al-0006a', contact: CONTACT });
    expect(premier.status, premier.text).toBe(200);
    const groupId = String(premier.json['groupId']);
    expect((await Promise.all(parts.map((p) => w.audit(p.orderId)))).map((a) => a.state)).toEqual(['payment_failed', 'payment_failed']);
    const key = (await w.call(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, { headers: signe })).json['legKey'] as string;
    const event = confirmation(groupId, key, somme(parts), `corr-${groupId}`);

    // She pays again with a voice note: the new attempt is durable, and the note's upload is held open.
    for (const q of qs) await w.reserver(q.quoteId, holderRef);
    let arrivee = false;
    let ouvrir: () => void = () => {};
    const ouverte = new Promise<void>((resolve) => { ouvrir = resolve; });
    barriereMedia = async () => {
      arrivee = true;
      await ouverte;
    };
    try {
      const second = w.post('/checkout/group', { quoteIds, holderRef, commandId: 'cmd-grp-al-0006b', contact: { ...CONTACT, audioB64: webmNote() } });
      const debut = Date.now();
      while (!arrivee && Date.now() - debut < 10_000) await sleep(20);
      expect(arrivee, 'her second attempt is being built').toBe(true);
      const avant = await Promise.all(parts.map((p) => w.audit(p.orderId)));
      const occupe = await w.webhook(event);
      const pendant = await Promise.all(parts.map((p) => w.audit(p.orderId)));
      expect({
        reponse: `${occupe.status} ${String(occupe.json['error'])}`,
        etats: pendant.map((a) => a.state),
        entrees: pendant.map((a) => a.inputCount),
        remboursements: pendant.map((a) => a.remboursement),
      }, 'no order was handed anything').toEqual({
        reponse: '503 paiement_occupe',
        etats: ['payment_failed', 'payment_failed'],
        entrees: avant.map((a) => a.inputCount),
        remboursements: [null, null],
      });
      ouvrir();
      const paye = await second;
      expect(`${paye.status} ${String(paye.json['state'])}`, paye.text).toBe('200 payment_pending');
    } finally {
      barriereMedia = null;
    }

    const redelivery = await w.webhook(event);
    expect(`${redelivery.status} ${String(redelivery.json['status'])}`, redelivery.text).toBe('200 applied');
    const fins = [];
    for (const p of parts) fins.push(await livre(w, p.orderId));
    expect(fins.map(({ state, checkoutLeg, remboursement, rendu, fournisseurDit, seraDit }) => ({ state, checkoutLeg, remboursement, rendu, fournisseurDit, seraDit })))
      .toEqual(parts.map((p) => ({ state: 'confirmed', checkoutLeg: [p.amount], remboursement: null, rendu: 0, fournisseurDit: true, seraDit: true })));
  }, LIMITE);
});

/* ─────────────────────────── a door charge ─────────────────────────── */

describe('a door charge the provider answers slowly', () => {
  const w = monde('r7', { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ ...COLLECTE, callTimeMs: APPEL }) });

  it('her door confirmation lands while the door charge is out, and the call then answers a time-out: she is answered paid, and the ledger agrees', async () => {
    const shop = await w.boutique('0007');
    const q = await w.devis(shop, 'pv-al-2', PORTE);
    const [D, BM] = [q.amountPaidAtCheckout, q.amountDueAtDelivery];
    const holderRef = 'holder-al-0007';
    await w.reserver(q.quoteId, holderRef);
    const orderId = `ord-${q.quoteId}`;
    // Her delivery fee: its confirmation lands while that charge is out too.
    const cree = w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-al-0007', contact: CONTACT });
    const caisse = await w.jusqua(orderId, (a) => a.attempts?.length === 1 && typeof a.legKeys?.['checkout'] === 'string');
    const fraisPaye = await w.webhook(confirmation(orderId, caisse.legKeys['checkout']!, D));
    expect(fraisPaye.status, fraisPaye.text).toBe(200);
    expect((await cree).status).toBe(200);
    expect((await w.audit(orderId)).state).toBe('confirmed');

    let repondu = false;
    const porte = w.post(`/checkout/order/${encodeURIComponent(orderId)}/door-charge`, { holderRef, commandId: 'cmd-door-al-0007' })
      .finally(() => { repondu = true; });
    const auPorte = await w.jusqua(orderId, (a) => a.doorAttempts?.length === 1 && typeof a.legKeys?.['door'] === 'string');
    const tard = await w.webhookPorte(confirmationPorte(orderId, auPorte.legKeys['door']!, BM));
    expect(tard.status, tard.text).toBe(200);
    expect(repondu, 'the door confirmation landed while the door charge was still out').toBe(false);
    const repondue = await porte;
    const fin = await w.audit(orderId);
    const rapprochement = await w.reconcile(orderId);
    expect({
      reponse: `${repondue.status} ${String(repondue.json['doorLeg'])}`,
      appel: fin.doorAttempts.map((x) => x.outcome),
      state: fin.state,
      doorLeg: fin.doorLeg,
      doorLegPaye: fin.escrow?.paymentLegs.filter((l) => l.legType === 'door').map((l) => l.amount) ?? [],
      marques: fin.stuckCharges,
      rapprochement: ((rapprochement['alerts'] as { payload: Record<string, unknown> }[]) ?? []).map((x) => x.payload['alert']),
    }).toEqual({
      reponse: '200 paid',
      appel: ['timeout'],
      state: 'confirmed',
      doorLeg: 'paid',
      doorLegPaye: [BM],
      marques: {},
      rapprochement: [],
    });
  }, LIMITE);
});
