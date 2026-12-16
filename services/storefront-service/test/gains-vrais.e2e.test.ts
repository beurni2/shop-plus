import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
import { Miniflare } from 'miniflare';
import { PackageLostEventSchema, PlatformEventSchema } from '@platform/contracts';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { ENREGISTREMENTS, formeConnue } from '@platform/recorded-answers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeSandboxRefund } from '../../../scripts/sandbox-payment-confirm.mjs';
import { OPS_SECRET, cleC, seance, type Seance, boutiqueDe } from './seance';
import { fichierVoisin } from './bundle-voisin';
import { arriveeALaPorte } from './arrivee';

/**
 * ═══ THE FOUNDER'S « VOS GAINS » LISTS A SALE ONLY WHEN ITS MONEY CAME IN
 * AND NOTHING ON RECORD SENDS IT BACK — on the REAL Worker ═══
 *
 * His direction (Boutik+ RB-3): « the tab of the successful orders completed
 * with the money share well explained ». Build Spec SP-I13: « no confirmed
 * order without the required funded legs for its mode »; SP-I04: earnings are
 * projections of the Quote/Ledger/Settlement only; §6.3: acceptance at the
 * door is finality; SP6: « the order is `refunded` only when the provider's
 * `payment.refund_confirmed.v1` has confirmed every refund due ».
 *
 * So `/checkout/gains` serves an order when (a) every leg its payment mode
 * owes is provider-confirmed — a pay-at-the-door order once its door leg is —
 * and (b) nothing on record ended it before acceptance: no refusal of any
 * form, no supplier or founder rejection, no lost parcel, no refund asked,
 * declined or confirmed. A refusal recorded AFTER acceptance ends nothing.
 * The row it serves is the order's own row, key for key, in the recorded form.
 *
 * miniflare on the shipped bundle, every Durable Object real, Séra and
 * Boutik+ each on their own credential. Only Boutik+'s OFFER service stands
 * in, to the bounds `remboursement-sans-impasse.e2e` certifies. Every road is
 * asked of the order's OWN book first (its state, door leg, paid legs, refund
 * record, ledger lines), then of the founder's door.
 *
 * The last case reads the same answers through the Boutik+ console's OWN
 * gains port, bundled from the Boutik+ clone. Without the clone on a laptop
 * it SKIPS with the reason in its title, so a green run never reads as proven;
 * under CI, which places the clone beside this one, nothing skips and an
 * absent clone FAILS naming the file it needed.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-gvr001';
const BOUTIK_SECRET = 'test-progress-boutik-secret-gvr001';
const SERA_SECRET = 'test-progress-sera-secret-gvr001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-gvr001';
const T0 = '2026-12-02T08:00:00.000Z';
const BASE = 'http://c';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const deBoutik = { 'Content-Type': 'application/json', Authorization: `Bearer ${BOUTIK_SECRET}` };
const deSera = { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` };

/** Door-eligible (verified tier, inspectable category), so both payment modes exist. */
const SUPPLY = [
  {
    productVersionId: 'pv-gvr-1',
    offerVersion: 'ov-gvr-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 80,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

/** The row keys today's founder door serves, in their order — the recorded form's keys. */
const CLES_DU_RANG = ['ok', 'exists', 'orderId', 'state', 'createdAt', 'productVersionId', 'zoneTo', 'split', 'livree', 'obligations'];
const PORTE_GAINS = ENREGISTREMENTS.find((p) => p.producteur === 'shop-plus' && p.methode === 'GET' && p.chemin === '/checkout/gains');

const registered = new Set<string>();
const livraisons = new Map<string, string>();

/** Boutik+'s OFFER door, certified to its real door as `remboursement-sans-impasse.e2e` pins it. */
async function offre(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
    const body = (await request.json().catch(() => null)) as { payload?: { orderId?: string } } | null;
    if (typeof body?.payload?.orderId === 'string') registered.add(body.payload.orderId);
    return Response.json({ ok: true, status: 'registered' });
  }
  if (request.method === 'POST' && path === '/fulfillment/delivered') {
    // Certified to Boutik+'s real door, as livraison-boutik pins it.
    if (request.headers.get('Authorization') !== `Bearer ${FULFILL_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const parsed = PlatformEventSchema.safeParse(await request.json().catch(() => null));
    const p = parsed.success ? (parsed.data.payload as Record<string, unknown>) : null;
    const orderId = p?.['order_id'];
    if (
      !parsed.success || parsed.data.name !== 'delivery.validated.v1' ||
      typeof orderId !== 'string' || orderId === '' || orderId.length > 256 ||
      p['result'] !== 'validated' || p['settlement_eligibility'] !== true ||
      parsed.data.envelope.serverTime === '' || Number.isNaN(Date.parse(parsed.data.envelope.serverTime))
    ) {
      return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
    }
    if (!registered.has(orderId)) return Response.json({ ok: false, reason: 'unknown_order' }, { status: 404 });
    const already = livraisons.get(orderId);
    if (already !== undefined) return Response.json({ ok: true, status: 'already_delivered', deliveredAt: already });
    livraisons.set(orderId, parsed.data.envelope.serverTime);
    return Response.json({ ok: true, status: 'delivered', deliveredAt: parsed.data.envelope.serverTime });
  }
  if (request.method === 'POST' && path === '/fulfillment/delivery-refused') {
    // Certified to Boutik+'s real door (handleRefusedIntake): canonical
    // parse, name, bounded order_id — else 400; unregistered is 200.
    if (request.headers.get('Authorization') !== `Bearer ${FULFILL_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const parsed = PlatformEventSchema.safeParse(await request.json().catch(() => null));
    const p = parsed.success ? (parsed.data.payload as Record<string, unknown>) : null;
    const orderId = p?.['order_id'];
    if (!parsed.success || parsed.data.name !== 'delivery.refused.v1' || typeof orderId !== 'string' || orderId === '' || orderId.length > 256) {
      return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
    }
    if (!registered.has(orderId)) return Response.json({ ok: true, status: 'unknown_order' });
    const rentre = p['fault_class'] === 'buyer' || p['fault_class'] === 'payment_provider';
    return Response.json(rentre ? { ok: true, status: 'restock_on_return' } : { ok: true, status: 'no_restock', faultClass: typeof p['fault_class'] === 'string' ? p['fault_class'] : null });
  }
  const single = /^\/supply-projection\/([^/]+)$/.exec(path);
  if (single) {
    const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
    if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
    return Response.json({ version: 1, asOf: new Date().toISOString(), value });
  }
  return Response.json({ status: 'not_found' }, { status: 404 });
}

interface Monde {
  readonly mf: Miniflare;
  readonly persist: string;
}
function monter(etiquette: string, comportement?: Record<string, unknown>): Monde {
  const persist = mkdtempSync(join(tmpdir(), `gains-vrais-${etiquette}-`));
  const mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      PROGRESS_WRITE_SECRET: BOUTIK_SECRET,
      SERA_PROGRESS_SECRET: SERA_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      ...(comportement !== undefined ? { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify(comportement) } : {}),
    },
    serviceBindings: { OFFER: offre },
  });
  return { mf, persist };
}

let principal: Monde;
/** A provider that declines every refund by name — the one knob this Worker reads, on its own Worker. */
let refusant: Monde;
/** Where the Boutik+ console's fetch lands. */
let cible: Miniflare;

beforeAll(() => {
  principal = monter('principal');
  refusant = monter('refusant', { refuseRefunds: true });
  cible = principal.mf;
  // The console's fetch, crossing into the chosen Worker. Only the transport is bridged.
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { signal: _signal, ...reste } = init ?? {};
    return (await cible.dispatchFetch(url, reste as never)) as unknown as Response;
  }) as typeof fetch;
});
afterAll(async () => {
  delete (globalThis as { fetch?: unknown }).fetch;
  for (const m of [principal, refusant]) {
    await m?.mf.dispose();
    if (m !== undefined) rmSync(m.persist, { recursive: true, force: true });
  }
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const poste = async (mf: Miniflare, path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) => {
  const res = await mf.dispatchFetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
};

/** The order object's own bytes on one of its internal roads. */
async function auDo(mf: Miniflare, orderId: string, path: string): Promise<string> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return (await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`)).text();
}

interface Audit {
  state: string;
  doorLeg: string;
  legKeys: Record<string, string>;
  escrow: { paymentLegs: { legType: string; amount: number; status: string }[] } | null;
  remboursement: {
    decision: string;
    refus: { nature: string } | null;
    retenu: number;
    lignes: { legType: string; etat: string; amount: number }[];
  } | null;
  refunds: { amount: number; refundKey: string }[];
}
const audit = async (mf: Miniflare, orderId: string): Promise<Audit> => JSON.parse(await auDo(mf, orderId, '/entry/audit')) as Audit;

/** THE LEDGER'S OWN LINES, on the founder's key-C read. */
interface Ligne { party: string; amount: number; state: string; holds: string[] }
async function lignes(mf: Miniflare, orderId: string): Promise<Ligne[]> {
  const res = await mf.dispatchFetch(`${BASE}/orders/${encodeURIComponent(orderId)}/related-party`, { headers: cleC });
  const body = safeJson(await res.text());
  if (res.status !== 200) throw new Error(`founder read ${res.status} ${JSON.stringify(body)}`);
  return (body['obligations'] as Ligne[] | undefined) ?? [];
}

async function jusqua<T>(lire: () => Promise<T>, ok: (x: T) => boolean, nom: string): Promise<T> {
  let x = await lire();
  for (let i = 0; i < 160 && !ok(x); i += 1) {
    await new Promise((r) => setTimeout(r, 50));
    x = await lire();
  }
  if (!ok(x)) throw new Error(`never reached: ${nom} — last ${JSON.stringify(x)}`);
  return x;
}

/** The founder's door, every page, as served: the rows and each page's body. */
async function gainsServis(mf: Miniflare): Promise<{ rows: Record<string, unknown>[]; corps: Record<string, unknown>[] }> {
  const rows: Record<string, unknown>[] = [];
  const corps: Record<string, unknown>[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    const res = await mf.dispatchFetch(`${BASE}/checkout/gains?limit=40${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`, { headers: cleC });
    const text = await res.text();
    expect(res.status, text).toBe(200);
    const body = safeJson(text);
    corps.push(body);
    rows.push(...((body['gains'] as Record<string, unknown>[] | undefined) ?? []));
    if (typeof body['next'] !== 'string') return { rows, corps };
    cursor = body['next'];
  }
  throw new Error('the founder sweep never ended');
}
const idsServis = async (mf: Miniflare): Promise<string[]> => (await gainsServis(mf)).rows.map((r) => String(r['orderId']));

let seq = 0;
const freshKey = (): string => `rk-gvr-${String((seq += 1)).padStart(4, '0')}-${'q'.repeat(10)}`;

type Mode = 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
const ACHETEUSE = '76 00 99 88';

/** A provider-confirmed checkout leg on an order under HER attribution. */
async function commandePayee(mf: Miniflare, S: Seance, n: string, mode: Mode, phone = ACHETEUSE): Promise<string> {
  const B = boutiqueDe(S, 'GVR');
  const created = await poste(mf, '/storefronts', {
    commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
    shortCode: B.shortCode, name: 'Boutique de Awa', zone: 'Ouagadougou',
    category: 'Général', correlationId: `corr-gvr-${n}`, at: T0,
  }, S.bearer);
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
  await poste(mf, `/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  const pub = await poste(mf, '/listings', {
    commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-gvr-1`, storefrontId: B.id,
    resellerId: S.accountId, productVersionId: 'pv-gvr-1', offerVersion: 'ov-gvr-1',
    markup: 1_500, correlationId: `corr-gvr-${n}`, at: T0,
  }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  const quote = await poste(mf, '/checkout/quote', {
    slug: B.slug, pid: 'pv-gvr-1', paymentMode: mode, zoneTo: 'Ouagadougou',
    attributionResellerId: S.accountId, requestKey: freshKey(),
  });
  const quoteId = quote.json['quoteId'];
  if (typeof quoteId !== 'string') throw new Error(`setup: quote ${quote.status} ${quote.text}`);
  const held = await poste(mf, `/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status} ${held.text}`);
  const ordered = await poste(mf, '/checkout/order', {
    quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
    contact: { phone, quartier: 'Gounghin', repere: 'en face de la pharmacie' },
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${ordered.text}`);
  const orderId = `ord-${quoteId}`;
  const vue = safeJson(
    await (await mf.dispatchFetch(`${BASE}/checkout/order/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${String(ordered.json['buyerRef'])}` } })).text(),
  );
  const legKey = (await audit(mf, orderId)).legKeys['checkout'];
  if (legKey === undefined) throw new Error(`no checkout leg key on ${orderId}`);
  const paid = await poste(mf, '/checkout/webhook/payment', {
    name: 'payment.checkout_leg_confirmed.v1',
    envelope: {
      command_id: `whk-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1,
      actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1',
    },
    payload: {
      provider: 'sandbox-provider', payment_attempt_id: legKey,
      collectRef: `collect-${orderId}`, amount: Number(vue['amountPaidAtCheckout']),
      fee: 0, status: 'held', order_id: orderId, redelivery: false,
    },
  }, signe);
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${paid.text}`);
  if ((await audit(mf, orderId)).state !== 'confirmed') throw new Error(`setup: ${orderId} not confirmed`);
  return orderId;
}

/** The buyer pays the product at the door; the provider confirms that leg. */
async function payerALaPorte(mf: Miniflare, orderId: string, n: string): Promise<void> {
  await arriveeALaPorte(mf, orderId);
  const porte = await poste(mf, `/checkout/order/${encodeURIComponent(orderId)}/door-charge`, { holderRef: `holder-${n}`, commandId: `cmd-door-${n}` });
  if (porte.status !== 200) throw new Error(`setup: door charge ${porte.status} ${porte.text}`);
  const split = safeJson(await auDo(mf, orderId, '/entry/gains'))['split'] as { productSubtotal: number };
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId, paymentAttemptId: (await audit(mf, orderId)).legKeys['door']!, amount: split.productSubtotal,
    correlationId: `corr-${orderId}`, requestedAtIso: T0, legType: 'door',
  });
  const event = provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1')!.event;
  const paid = await poste(mf, '/checkout/webhook/door', event, signe);
  if (paid.status !== 200) throw new Error(`setup: door webhook ${paid.status} ${paid.text}`);
}

/** Séra's refused-course fact, on Séra's own credential. */
const refus = (mf: Miniflare, orderId: string, payload: Record<string, unknown>) =>
  poste(mf, '/fulfillment/progress', {
    name: 'delivery.refused.v1',
    envelope: {
      command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`,
      aggregateVersion: 9, actor: 'custody-service:e1', serverTime: T0, version: '1',
    },
    payload: { order_id: orderId, task_id: `task-${orderId}`, ...payload },
  }, deSera);

/** Séra's validated delivery, on Séra's own credential. */
const valide = (mf: Miniflare, orderId: string) =>
  poste(mf, '/fulfillment/progress', {
    name: 'delivery.validated.v1',
    envelope: {
      command_id: `eligibility-${orderId}`, correlation_id: `corr-${orderId}`,
      aggregateVersion: 9, actor: 'custody-service:e1', serverTime: T0, version: '1',
    },
    payload: {
      order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`,
      result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-gvr-001',
    },
  }, deSera);

/**
 * Boutik+'s `fulfillment.rejected.v1`, as its offer service composes it
 * (`ful-rejected-{orderId}`, the canon progress payload). The supplier's
 * refusal and the founder's « Annuler et rembourser » are both sent as this
 * one event, on Boutik+'s credential.
 */
const rejet = (mf: Miniflare, orderId: string) =>
  poste(mf, '/fulfillment/progress', {
    name: 'fulfillment.rejected.v1',
    envelope: { command_id: `ful-rejected-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1, actor: 'offer-service:fulfillment', serverTime: T0, version: 'v1' },
    payload: { orderId, at: T0 },
  }, deBoutik);

/** Séra's `package.lost.v1`, parsed with canon before it is sent, as the sender does. */
const perdu = (mf: Miniflare, orderId: string) =>
  poste(mf, '/fulfillment/progress', PackageLostEventSchema.parse({
    name: 'package.lost.v1',
    envelope: { command_id: `lost-${orderId}`, correlation_id: `corr-lost-${orderId}`, aggregateVersion: 1, actor: 'custody-service:e1', serverTime: T0, version: '1' },
    payload: { orderId, at: T0 },
  }), deSera);

/** The founder's sandbox tool: wait until the order asked the provider, then confirm every refund it asked. */
async function confirmerRemboursements(mf: Miniflare, orderId: string): Promise<void> {
  const demandes = await jusqua(
    async () => {
      const res = await mf.dispatchFetch(`${BASE}/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, { headers: signe });
      return { status: res.status, json: safeJson(await res.text()) };
    },
    (d) => d.status === 200,
    `the refund of ${orderId} asked`,
  );
  for (const r of demandes.json['remboursements'] as { refundKey: string; amount: number; collectRef: string }[]) {
    const ok = await poste(mf, '/checkout/webhook/refund', composeSandboxRefund(orderId, r, new Date().toISOString()), signe);
    if (ok.status !== 200) throw new Error(`refund confirmation ${ok.status} ${ok.text}`);
  }
}

/** Her wire exactly as the Worker sends it. */
async function sonFil(mf: Miniflare, S: Seance): Promise<{ text: string; body: Record<string, unknown> }> {
  const res = await mf.dispatchFetch(`${BASE}/reseller/ventes`, { headers: { Authorization: `Bearer ${S.session}` } });
  const text = await res.text();
  if (res.status !== 200) throw new Error(`her wire ${res.status} ${text}`);
  return { text, body: safeJson(text) };
}

async function sonNumero(mf: Miniflare, S: Seance): Promise<string> {
  const res = await mf.dispatchFetch(`${BASE}/reseller/profile`, { method: 'POST', headers: S.bearer, body: JSON.stringify({}) });
  const body = safeJson(await res.text());
  if (res.status !== 200 || typeof body['phone'] !== 'string') throw new Error(`setup: profile ${res.status} ${JSON.stringify(body)}`);
  return body['phone'];
}
/** The buyer typed her number the way people do: no country code, spaces of her own. */
const commeTape = (registered: string): string => {
  const digits = registered.replace(/\D/g, '').replace(/^226(?=\d{8}$)/, '');
  return `${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 6)} ${digits.slice(6)}`;
};

/** Orders the founder's tab must serve, and orders it must never serve — gathered for the console's read. */
const servies = new Set<string>();
const finies = new Set<string>();
/** The same, on the Worker whose provider declines refunds. */
const ailleurs = { servie: '', finie: '' };

describe('« Vos gains » serves a sale once its money is in, and never one that ended — on the real Worker', () => {
  it('R1 — product at the door: absent while only the delivery fee is paid; present once the provider confirms the door leg, its figures unchanged', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr1');
    const orderId = await commandePayee(mf, S, '0001', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');

    // THE BOOK: confirmed on the delivery fee alone; the product leg still due.
    const avant = await audit(mf, orderId);
    const entree = safeJson(await auDo(mf, orderId, '/entry/gains'));
    const split = entree['split'] as Record<string, number>;
    expect(avant.state).toBe('confirmed');
    expect(avant.doorLeg, 'the product is still owed at the door').toBe('due');
    expect(avant.escrow?.paymentLegs.map((l) => [l.legType, l.amount]), 'one paid leg: the delivery fee').toEqual([['checkout', split['deliveryFee']]]);

    expect(await idsServis(mf), 'the product money has not come in: not a gain yet').not.toContain(orderId);

    await payerALaPorte(mf, orderId, '0001');
    servies.add(orderId);
    const apres = await audit(mf, orderId);
    expect(apres.doorLeg).toBe('paid');
    expect(apres.escrow?.paymentLegs.map((l) => [l.legType, l.amount])).toEqual([['checkout', split['deliveryFee']], ['door', split['productSubtotal']]]);

    const row = (await gainsServis(mf)).rows.find((r) => r['orderId'] === orderId);
    expect(row, 'every leg the mode owes is confirmed: the sale is served').toBeDefined();
    expect(JSON.stringify(row!['split']), 'the same frozen figures, byte for byte').toBe(JSON.stringify(split));
  }, 60_000);

  it('R2a — product at the door, refused by the buyer with the delivery fee kept: nothing is due back; the door rule keeps it out (its product leg was never paid), the ended rule behind it — never served', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr2a');
    const orderId = await commandePayee(mf, S, '0002', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
    const r = await refus(mf, orderId, { family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true });
    finies.add(orderId);
    expect(`${r.status} ${r.text}`).toBe('200 {"ok":true,"status":"recorded"}');

    const a = await audit(mf, orderId);
    expect(a.state, 'the order state alone still says confirmed').toBe('confirmed');
    expect(a.remboursement).toMatchObject({ decision: 'ouvert', lignes: [] });
    expect(await lignes(mf, orderId)).toEqual([]);

    expect(await idsServis(mf)).not.toContain(orderId);
  }, 60_000);

  it('R2b — paid in full, refused by Séra, the refund asked and not yet confirmed: never served', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr2b');
    const orderId = await commandePayee(mf, S, '0003', 'FULL_PREPAY');
    const r = await refus(mf, orderId, { rejection: 'valid_rejection', fault_class: 'seller' });
    finies.add(orderId);
    expect(r.status, r.text).toBe(200);

    const a = await jusqua(() => audit(mf, orderId), (x) => x.remboursement?.lignes[0]?.etat === 'demande', 'the refund asked of the provider');
    expect(a.state).toBe('confirmed');
    expect(a.remboursement?.decision).toBe('ouvert');
    expect(a.refunds, 'the provider has not confirmed it').toEqual([]);

    expect(await idsServis(mf)).not.toContain(orderId);
  }, 60_000);

  it('R2c — the supplier refuses the paid order: never served', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr2c');
    const orderId = await commandePayee(mf, S, '0004', 'FULL_PREPAY');
    const r = await rejet(mf, orderId);
    finies.add(orderId);
    expect(r.status, r.text).toBe(200);

    const a = await audit(mf, orderId);
    expect(a.state).toBe('confirmed');
    expect(a.remboursement).toMatchObject({ decision: 'ouvert', refus: { nature: 'refus_fournisseur' } });

    expect(await idsServis(mf)).not.toContain(orderId);
  }, 60_000);

  it('R2d — the founder\'s « Annuler et rembourser » (the same canon event from Boutik+): never served', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr2d');
    const orderId = await commandePayee(mf, S, '0005', 'FULL_PREPAY');
    const r = await rejet(mf, orderId);
    finies.add(orderId);
    expect(r.status, r.text).toBe(200);

    const a = await audit(mf, orderId);
    expect(a.state).toBe('confirmed');
    expect(a.doorLeg, 'paid in full: only the ended rule can keep it out').toBe('none');
    expect(a.remboursement).toMatchObject({ decision: 'ouvert', refus: { nature: 'refus_fournisseur' } });

    expect(await idsServis(mf)).not.toContain(orderId);
  }, 60_000);

  it('R2e — Séra declares the parcel lost: never served', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr2e');
    const orderId = await commandePayee(mf, S, '0006', 'FULL_PREPAY');
    const r = await perdu(mf, orderId);
    finies.add(orderId);
    expect(r.status, r.text).toBe(200);

    const a = await audit(mf, orderId);
    expect(a.state).toBe('confirmed');
    expect(a.remboursement).toMatchObject({ decision: 'ouvert', refus: { nature: 'colis_perdu' } });

    expect(await idsServis(mf)).not.toContain(orderId);
  }, 60_000);

  it('R2f — the provider declines the refund by name: never served (and a clean sale on the same Worker still is)', async () => {
    const { mf } = refusant;
    const S = await seance(mf, 'gvr2f');
    const temoin = await commandePayee(mf, S, '0007', 'FULL_PREPAY');
    const orderId = await commandePayee(mf, S, '0008', 'FULL_PREPAY');
    Object.assign(ailleurs, { servie: temoin, finie: orderId });
    const r = await refus(mf, orderId, { rejection: 'valid_rejection', fault_class: 'seller' });
    expect(r.status, r.text).toBe(200);

    const a = await jusqua(() => audit(mf, orderId), (x) => x.remboursement?.lignes[0]?.etat === 'refuse', 'the refund declined by the provider');
    expect(a.state).toBe('confirmed');
    expect(a.refunds).toEqual([]);

    const ids = await idsServis(mf);
    expect(ids, 'CONTROL — a clean sale on this Worker is served').toContain(temoin);
    expect(ids).not.toContain(orderId);
  }, 60_000);

  it('R2g — refused, then the refund confirmed by the provider: never served', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr2g');
    const orderId = await commandePayee(mf, S, '0009', 'FULL_PREPAY');
    const r = await refus(mf, orderId, { rejection: 'valid_rejection', fault_class: 'seller' });
    finies.add(orderId);
    expect(r.status, r.text).toBe(200);
    await confirmerRemboursements(mf, orderId);
    expect((await audit(mf, orderId)).state).toBe('refunded');

    expect(await idsServis(mf)).not.toContain(orderId);
  }, 60_000);

  it('R2h — delivered and accepted, THEN a refusal arrives: the delivery stands and the sale is still served', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr2h');
    const orderId = await commandePayee(mf, S, '0010', 'FULL_PREPAY');
    const v = await valide(mf, orderId);
    expect(`${v.status} ${v.text}`).toBe('200 {"ok":true,"status":"recorded","obligations":2}');
    const r = await refus(mf, orderId, { rejection: 'valid_rejection', fault_class: 'seller' });
    expect(r.status, r.text).toBe(200);

    const a = await audit(mf, orderId);
    expect(a.remboursement?.decision, 'nothing is refunded after acceptance').toBe('livraison_acceptee');
    expect(await lignes(mf, orderId)).toHaveLength(2);

    servies.add(orderId);
    const row = (await gainsServis(mf)).rows.find((x) => x['orderId'] === orderId);
    expect(row, 'a refusal after acceptance ended nothing').toBeDefined();
    expect(row!['livree']).toBe(true);
  }, 60_000);

  it('R2i — product at the door, its door leg confirmed by the provider, then refused at the door with the refund asked: never served', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr2i');
    const orderId = await commandePayee(mf, S, '0017', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
    await payerALaPorte(mf, orderId, '0017');
    expect((await audit(mf, orderId)).doorLeg, 'every leg the mode owes is paid').toBe('paid');
    const r = await refus(mf, orderId, { family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true });
    finies.add(orderId);
    expect(`${r.status} ${r.text}`).toBe('200 {"ok":true,"status":"recorded"}');

    const a = await jusqua(
      () => audit(mf, orderId),
      (x) => (x.remboursement?.lignes.length ?? 0) > 0 && x.remboursement!.lignes.every((l) => l.etat === 'demande'),
      'the refund asked of the provider',
    );
    expect(a.state).toBe('confirmed');
    expect(a.doorLeg, 'the door leg stays paid: only the ended rule can keep it out').toBe('paid');
    expect(a.remboursement?.decision).toBe('ouvert');
    expect(a.remboursement?.lignes.map((l) => l.legType), 'the product paid at the door is what goes back').toContain('door');
    expect(a.refunds, 'the provider has not confirmed it').toEqual([]);

    expect(await idsServis(mf)).not.toContain(orderId);
  }, 60_000);

  it('R3 — a clean prepaid sale and a delivered one are served as the order\'s own row, key for key, in the recorded form', async () => {
    const { mf } = principal;
    expect(PORTE_GAINS, 'the recorded door exists in the pinned package').toBeDefined();
    const S = await seance(mf, 'gvr3');
    const propre = await commandePayee(mf, S, '0011', 'FULL_PREPAY');
    const livree = await commandePayee(mf, S, '0012', 'FULL_PREPAY');
    expect((await valide(mf, livree)).status).toBe(200);
    expect(await lignes(mf, livree), 'the ledger holds the delivered sale\'s two lines').toHaveLength(2);

    const { rows } = await gainsServis(mf);
    for (const orderId of [propre, livree]) {
      servies.add(orderId);
      const servi = rows.find((r) => r['orderId'] === orderId);
      expect(servi, `${orderId} is served`).toBeDefined();
      const entree = safeJson(await auDo(mf, orderId, '/entry/gains'));
      expect(Object.keys(servi!), 'exactly today\'s keys, in today\'s order').toEqual(CLES_DU_RANG);
      expect(JSON.stringify(servi), 'the order\'s own row, byte for byte').toBe(JSON.stringify(Object.fromEntries(CLES_DU_RANG.map((k) => [k, entree[k]]))));
      expect(formeConnue(PORTE_GAINS!.formes, 200, { ok: true, gains: [servi] }), `a recorded form: ${JSON.stringify(servi)}`).toBe(true);
    }
  }, 60_000);

  it('her three sales on ONE answer of her wire — a paid one, a delivered one, a delivered one whose commission is held — the rows her « Mes ventes » walk reads', async () => {
    const { mf } = principal;
    const S = await seance(mf, 'gvr4');
    const payee = await commandePayee(mf, S, '0013', 'FULL_PREPAY');
    const livree = await commandePayee(mf, S, '0014', 'FULL_PREPAY');
    const retenue = await commandePayee(mf, S, '0015', 'FULL_PREPAY', commeTape(await sonNumero(mf, S)));
    expect(`${(await valide(mf, livree)).status}`).toBe('200');
    const v = await valide(mf, retenue);
    expect(`${v.status} ${v.text}`).toBe('200 {"ok":true,"status":"recorded","obligations":2}');
    expect((await lignes(mf, retenue)).find((l) => l.party.startsWith('reseller:'))?.state, 'her line is held (§6.5)').toBe('Held');

    const { body } = await sonFil(mf, S);
    expect(body['ok']).toBe(true);
    expect(body['incomplet']).toBe(false);
    const parId = new Map(((body['ventes'] as Record<string, unknown>[]) ?? []).map((r) => [String(r['orderId']), r]));
    const forme = (id: string) => {
      const r = parId.get(id);
      expect(r, `${id} on her wire`).toBeDefined();
      const { orderId: _o, createdAt: _c, resellerNet, productVersionId: _p, ...reste } = r!;
      expect(typeof resellerNet).toBe('number');
      return reste;
    };
    expect(forme(payee)).toEqual({ state: 'confirmed', zoneTo: '' });
    expect(forme(livree)).toEqual({ state: 'confirmed', zoneTo: '', livree: true });
    expect(forme(retenue)).toEqual({ state: 'confirmed', zoneTo: '', livree: true, lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: false } });

    // The founder's tab serves all three (paid, not ended); the held share's
    // line keeps its own state on the row, as before.
    const ids = await idsServis(mf);
    for (const id of [payee, livree, retenue]) {
      expect(ids).toContain(id);
      servies.add(id);
    }
  }, 60_000);
});

/* ─────────────── the Boutik+ console's own gains port, from its clone ─────────────── */

// The house rule of test/bundle-voisin.ts: a CI run that skipped the console
// half would read as proven, so under CI it is never skipped.
const CONSOLE_BOUTIK = fichierVoisin({ depot: 'boutik-plus', env: 'BOUTIK_PLUS_REPO', chemin: 'apps/supplier-app/src/operations/dispatch-service.ts' });
const PORT_CONSOLE = CONSOLE_BOUTIK.fichier;

interface GainsPort {
  listGains(cle: string): Promise<{ ok: boolean; rows?: { orderId: string; livree: boolean }[]; incomplet?: boolean; reason?: string }>;
}
/** The console's own source, bundled as it stands in its clone, then imported unchanged — once. */
let port: GainsPort | null = null;
function portGains(): GainsPort {
  if (port !== null) return port;
  CONSOLE_BOUTIK.exiger();
  const out = join(mkdtempSync(join(tmpdir(), 'console-gains-')), 'dispatch-service.cjs');
  buildSync({ entryPoints: [PORT_CONSOLE], bundle: true, format: 'cjs', platform: 'node', outfile: out, logLevel: 'silent' });
  const mod = createRequire(import.meta.url)(out) as { resolveGainsService: () => GainsPort | null };
  process.env['EXPO_PUBLIC_SHOP_CHECKOUT_BASE'] = 'http://shop.test';
  port = mod.resolveGainsService();
  if (port === null) throw new Error('the console resolved no gains port');
  return port;
}
async function consoleLit(mf: Miniflare): Promise<string[]> {
  cible = mf;
  const res = await portGains().listGains(OPS_SECRET);
  expect(res.ok, JSON.stringify(res)).toBe(true);
  expect(res.incomplet).toBe(false);
  return (res.rows ?? []).map((r) => r.orderId);
}

describe('R5 — the Boutik+ console\'s own « Vos gains » port reads the same truth', () => {
  it.skipIf(CONSOLE_BOUTIK.raisonSaut !== null)(CONSOLE_BOUTIK.titre('R5a — over the roads above it lists every paid sale nothing ended, and none that ended'), async () => {
    expect(servies.size, 'the roads above ran in this file first').toBeGreaterThan(0);
    expect(finies.size).toBeGreaterThan(0);
    const lus = await consoleLit(principal.mf);
    for (const id of servies) expect(lus, `${id} is a paid sale nothing ended`).toContain(id);
    for (const id of finies) expect(lus, `${id} ended before acceptance`).not.toContain(id);
  }, 90_000);

  it.skipIf(CONSOLE_BOUTIK.raisonSaut !== null)(CONSOLE_BOUTIK.titre('R5b — a door order appears only once its door leg is confirmed'), async () => {
    const S = await seance(principal.mf, 'gvr5');
    const porte = await commandePayee(principal.mf, S, '0016', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
    expect((await audit(principal.mf, porte)).doorLeg).toBe('due');
    expect(await consoleLit(principal.mf), 'only the delivery fee is in').not.toContain(porte);
    await payerALaPorte(principal.mf, porte, '0016');
    expect((await audit(principal.mf, porte)).doorLeg).toBe('paid');
    expect(await consoleLit(principal.mf), 'every leg confirmed').toContain(porte);
  }, 90_000);

  it.skipIf(CONSOLE_BOUTIK.raisonSaut !== null)(CONSOLE_BOUTIK.titre('R5c — where the provider declined the refund, only the clean sale is read'), async () => {
    expect(ailleurs.finie, 'the road above ran in this file first').not.toBe('');
    const lus = await consoleLit(refusant.mf);
    expect(lus, 'CONTROL — its clean sale is read').toContain(ailleurs.servie);
    expect(lus, 'the declined refund ended the sale').not.toContain(ailleurs.finie);
  }, 90_000);
});
