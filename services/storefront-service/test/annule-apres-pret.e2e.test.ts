import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeSandboxConfirmation, composeSandboxRefund } from '../../../scripts/sandbox-payment-confirm.mjs';
import { OPS_SECRET, seance, boutiqueDe } from './seance';

/**
 * ═══ CANCELLED AFTER « PRÊT », on the REAL combined Worker ═══
 *
 * Boutik+ may now cancel an order after it was marked ready, until the rider
 * has sealed the parcel, and it says so with the same refusal it sends before
 * « prêt » (fulfillment.rejected.v1, its third fact for that order). Shop+
 * changes nothing for it: this file pins that the road Shop+ already has
 * takes that refusal after « prêt » exactly as before — her money back in
 * full, Séra's delivery book told the order is cancelled after being told it
 * was funded — for a prepaid order, a pay-at-door order and one article of a
 * package. It asks the order's own ledger, her own read, and what Séra's
 * book received.
 *
 * Séra's funding door and custody are stand-ins with the real routes' bounds
 * (renvoi-sera.e2e.test.ts holds them to the real Workers' answers); Boutik+
 * is quiet except for its grouping answer.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'annule-apres-pret-'));
const WEBHOOK_SECRET = 'test-payment-webhook-secret-ap001';
const BOUTIK_SECRET = 'test-progress-write-secret-ap001';
const SERA_SECRET = 'test-progress-sera-secret-ap001';
const ARM_SECRET = 'test-shop-arm-secret-ap001';
const INTAKE_SECRET = 'test-sera-intake-secret-ap001';
const SERA_BASE = 'http://sera.test';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const CONTACT = { phone: '70 44 55 66', quartier: 'Dassasgho', repere: 'la boutique bleue' };
const ARM_KIND = ['buyer', 'drop', 'code'].join('_');

const SUPPLY = [
  { productVersionId: 'pv-ap-a', offerVersion: 'ov-ap-a', basePrice: 10_000, resellerCommission: 1_000, productName: 'Bazin riche' },
  { productVersionId: 'pv-ap-b', offerVersion: 'ov-ap-b', basePrice: 6_000, resellerCommission: 600, productName: 'Écharpe tissée' },
].map((v) => ({ ...v, available: 40, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));

/** What Séra's delivery book received, per order, in order. */
const livre = new Map<string, string[]>();

async function offre(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  const single = /^\/supply-projection\/([^/]+)$/.exec(path);
  if (single) {
    const v = SUPPLY.find((x) => x.productVersionId === decodeURIComponent(single[1]!));
    if (v === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
    return Response.json({ version: 1, asOf: new Date().toISOString(), value: v });
  }
  if (request.method === 'POST' && path === '/supply-grouping') {
    const ids = ((await request.json().catch(() => null)) as { productVersionIds?: string[] } | null)?.productVersionIds ?? [];
    return Response.json({ groups: [ids] });
  }
  if (request.method === 'POST' && /hold|release/.test(path)) return Response.json({ status: 'held', expiresAt: new Date(Date.now() + 120_000).toISOString() });
  if (request.method === 'POST') return Response.json({ ok: true, status: 'registered' });
  return Response.json({ status: 'not_found' }, { status: 404 });
}

async function garde(request: Request): Promise<Response> {
  if (request.headers.get('Authorization') !== `Bearer ${ARM_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const path = new URL(request.url).pathname;
  if (path === '/produce-shop/secrets/arm') return Response.json({ ok: true, status: 'armed', kind: ARM_KIND });
  if (path === '/produce-shop/door-reference') return Response.json({ ok: true, duplicate: false });
  return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
}

async function reseau(request: Request): Promise<Response> {
  const u = new URL(request.url);
  if (u.origin !== SERA_BASE || u.pathname !== '/intake/funding' || request.method !== 'POST') throw new TypeError(`no route to ${u.host}`);
  if (request.headers.get('Authorization') !== `Bearer ${INTAKE_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const fait = (await request.json().catch(() => null)) as { orderId?: unknown; status?: unknown; asOf?: unknown } | null;
  if (typeof fait?.orderId !== 'string' || typeof fait.asOf !== 'string' || (fait.status !== 'funded' && fait.status !== 'cancelled')) {
    return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
  }
  livre.set(fait.orderId, [...(livre.get(fait.orderId) ?? []), fait.status]);
  return Response.json({ ok: true, orderId: fait.orderId, applied: true });
}

let mf: Miniflare;
beforeAll(() => {
  mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
      ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO', PAYMENT_GROUP: 'PaymentGroupDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET, CHECKOUT_OPS_SECRET: OPS_SECRET,
      PROGRESS_WRITE_SECRET: BOUTIK_SECRET, SERA_PROGRESS_SECRET: SERA_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET, SERA_INTAKE_BASE: SERA_BASE, SERA_INTAKE_SECRET: INTAKE_SECRET,
    },
    serviceBindings: { OFFER: offre, CUSTODY: garde },
    outboundService: reseau,
  });
});
afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

const sur = (t: string): Record<string, unknown> => {
  try {
    return JSON.parse(t) as Record<string, unknown>;
  } catch {
    return {};
  }
};
async function appel(path: string, init: RequestInit = {}) {
  const res = await mf.dispatchFetch(`http://c${path}`, init as never);
  const text = await res.text();
  return { status: res.status, text, json: sur(text) };
}
const poste = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  appel(path, { method: 'POST', headers, body: JSON.stringify(body) });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let seq = 0;
const cle = (): string => `rk-ap-${String((seq += 1)).padStart(4, '0')}-${'z'.repeat(10)}`;

type Mode = 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

async function boutique(n: string): Promise<{ slug: string; resellerId: string }> {
  const S = await seance(mf, `ap${n}`);
  const B = boutiqueDe(S, 'AP');
  const T = new Date().toISOString();
  const cree = await poste('/storefronts', {
    commandId: `cmd-create-ap-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Awa',
    zone: 'Ouagadougou', category: 'Général', correlationId: `corr-ap-${n}`, at: T,
  }, S.bearer);
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.text}`);
  await poste(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const v of SUPPLY) {
    const pub = await poste('/listings', {
      commandId: `cmd-listing-ap-${n}-${v.productVersionId}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion, markup: 1_500, correlationId: `corr-ap-${n}`, at: T,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  }
  return { slug: B.slug, resellerId: S.accountId };
}

async function prix(b: { slug: string; resellerId: string }, pid: string, mode: Mode, panier?: string[]) {
  const q = await poste('/checkout/quote', {
    slug: b.slug, pid, paymentMode: mode, zoneTo: 'Ouagadougou', attributionResellerId: b.resellerId, requestKey: cle(),
    ...(panier !== undefined ? { panier } : {}),
  });
  if (q.status !== 200) throw new Error(`setup: quote ${q.text}`);
  return { quoteId: String(q.json['quoteId']), paye: Number(q.json['amountPaidAtCheckout']) };
}
async function reserver(quoteId: string, holderRef: string): Promise<void> {
  const r = await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${cle()}`, holderRef });
  if (r.status !== 200) throw new Error(`setup: reserve ${r.text}`);
}

async function registre(orderId: string) {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return sur(await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).text()) as {
    state?: string;
    legKeys?: Record<string, string>;
    remboursement?: { decision: string; refus: { nature: string } | null; lignes: { legType: string; amount: number }[] } | null;
  };
}
async function boite(orderId: string) {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return sur(await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/outbox')).text()) as {
    seraOutbox?: { status?: string };
    seraAnnulation?: { status?: string };
  };
}
async function jusqua<T>(lire: () => Promise<T>, ok: (v: T) => boolean, ms = 10_000): Promise<T> {
  const fin = Date.now() + ms;
  let v = await lire();
  while (!ok(v) && Date.now() < fin) {
    await pause(50);
    v = await lire();
  }
  return v;
}
const vue = async (orderId: string, buyerRef: string) =>
  (await appel(`/checkout/order/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${buyerRef}` } })).json;

/** The provider confirms a payment: an order's own leg key, or a panier's through the signed key read. */
async function confirmer(id: string, montant: number, groupe = false) {
  const legKey = groupe
    ? String((await appel(`/checkout/webhook/leg-key/${encodeURIComponent(id)}?leg=checkout`, { headers: signe })).json['legKey'])
    : (await registre(id)).legKeys?.['checkout'];
  const r = await poste('/checkout/webhook/payment', composeSandboxConfirmation(id, montant, new Date().toISOString(), legKey), signe);
  if (r.status !== 200) throw new Error(`setup: webhook ${r.text}`);
}

/** Boutik+'s three facts on its own key: accepted, ready, then the refusal — its third. */
const boutik = (orderId: string, nom: 'accepted' | 'ready' | 'rejected', version: number) => {
  const at = new Date().toISOString();
  return poste('/fulfillment/progress', {
    name: `fulfillment.${nom}.v1`,
    envelope: { command_id: `ful-${nom}-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: version, actor: 'offer-service:fulfillment', serverTime: at, version: '1' },
    payload: { orderId, at },
  }, { 'Content-Type': 'application/json', Authorization: `Bearer ${BOUTIK_SECRET}` });
};

/** Prêt, then cancelled: what the ledger, her read and Séra's book say. */
async function annuleApresPret(orderId: string, buyerRef: string, paye: number): Promise<void> {
  await jusqua(() => boite(orderId), (x) => x.seraOutbox?.status === 'delivered');
  expect(livre.get(orderId), 'Séra was told the order is funded').toEqual(['funded']);
  expect((await boutik(orderId, 'accepted', 1)).status).toBe(200);
  expect((await boutik(orderId, 'ready', 2)).status).toBe(200);
  expect(typeof (await vue(orderId, buyerRef))['readyAt'], 'her read shows « prêt »').toBe('string');
  const refus = await boutik(orderId, 'rejected', 3);
  expect(refus.status, refus.text).toBe(200);
  expect(refus.json).toMatchObject({ ok: true, status: 'recorded' });

  const a = await jusqua(() => registre(orderId), (x) => (x.remboursement?.lignes.length ?? 0) > 0);
  expect(a.remboursement?.decision).toBe('ouvert');
  expect(a.remboursement?.refus?.nature, 'the same refusal as before « prêt »').toBe('refus_fournisseur');
  expect(a.remboursement?.lignes.map((l) => [l.legType, l.amount]), 'every franc she paid comes back').toEqual([['checkout', paye]]);
  expect((await vue(orderId, buyerRef))['remboursement']).toEqual({ etat: 'en_cours', montant: paye, motif: 'indisponible' });

  await jusqua(() => boite(orderId), (x) => x.seraAnnulation?.status === 'delivered');
  expect(livre.get(orderId), 'Séra: funded, then cancelled').toEqual(['funded', 'cancelled']);

  // The provider confirms the refund the Worker asked for: done, on the ledger and on her screen.
  const demandes = await appel(`/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, { headers: signe });
  expect(demandes.status, demandes.text).toBe(200);
  for (const l of demandes.json['remboursements'] as { refundKey: string; collectRef: string; amount: number }[]) {
    expect((await poste('/checkout/webhook/refund', composeSandboxRefund(orderId, l, new Date().toISOString()), signe)).status).toBe(200);
  }
  expect((await registre(orderId)).state).toBe('refunded');
  expect((await vue(orderId, buyerRef))['remboursement']).toEqual({ etat: 'fait', montant: paye, motif: 'indisponible' });
}

describe('Boutik+ cancels after « prêt »: Shop+ takes it by the road it already has', () => {
  it('a prepaid order: her money back in full, Séra told cancelled after funded', async () => {
    const b = await boutique('0001');
    const q = await prix(b, 'pv-ap-a', 'FULL_PREPAY');
    await reserver(q.quoteId, 'holder-ap-0001');
    const o = await poste('/checkout/order', { quoteId: q.quoteId, holderRef: 'holder-ap-0001', commandId: 'cmd-order-ap-0001', contact: CONTACT });
    expect(o.status, o.text).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    await confirmer(orderId, q.paye);
    await annuleApresPret(orderId, String(o.json['buyerRef']), q.paye);
  });

  it('a pay-at-door order: what she paid up front comes back in full, nothing is owed at the door, Séra told cancelled after funded', async () => {
    const b = await boutique('0002');
    const q = await prix(b, 'pv-ap-a', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
    await reserver(q.quoteId, 'holder-ap-0002');
    const o = await poste('/checkout/order', { quoteId: q.quoteId, holderRef: 'holder-ap-0002', commandId: 'cmd-order-ap-0002', contact: CONTACT });
    expect(o.status, o.text).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    await confirmer(orderId, q.paye);
    await annuleApresPret(orderId, String(o.json['buyerRef']), q.paye);
    const porte = await poste(`/checkout/order/${encodeURIComponent(orderId)}/door-charge`, { holderRef: 'holder-ap-0002', commandId: 'cmd-porte-ap-0002' });
    expect(porte.status, `nothing can be charged at the door any more: ${porte.text}`).not.toBe(200);
    expect((await registre(orderId) as { doorAttempts?: unknown[] }).doorAttempts ?? [], 'no door charge was asked').toEqual([]);
  });

  it('one article of a package: that article’s money back in full, Séra told it is cancelled; the other article travels on', async () => {
    const b = await boutique('0003');
    const panier = ['pv-ap-a', 'pv-ap-b'];
    const [qa, qb] = [await prix(b, 'pv-ap-a', 'FULL_PREPAY', panier), await prix(b, 'pv-ap-b', 'FULL_PREPAY', panier)];
    for (const q of [qa, qb]) await reserver(q.quoteId, 'holder-ap-0003');
    const g = await poste('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef: 'holder-ap-0003', commandId: 'cmd-colis-ap-0003', contact: CONTACT });
    expect(g.status, g.text).toBe(200);
    expect((g.json['colis'] as { orderIds: string[] }[]).map((c) => c.orderIds.length), 'one package of two').toEqual([2]);
    await confirmer(String(g.json['groupId']), qa.paye + qb.paye, true);
    const refs = new Map((g.json['commandes'] as { orderId: string; buyerRef: string }[]).map((c) => [c.orderId, c.buyerRef]));
    const [oa, ob] = [`ord-${qa.quoteId}`, `ord-${qb.quoteId}`];
    await jusqua(() => boite(ob), (x) => x.seraOutbox?.status === 'delivered');
    await annuleApresPret(oa, refs.get(oa)!, qa.paye);
    // The other article: still sold, nothing refunded, Séra never told it is cancelled.
    await pause(300);
    expect((await registre(ob)).state).toBe('confirmed');
    expect((await registre(ob)).remboursement ?? null).toBeNull();
    expect(livre.get(ob)).toEqual(['funded']);
  });
});
