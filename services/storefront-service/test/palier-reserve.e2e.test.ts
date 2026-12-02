import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { cleAcheteur } from '@shop-plus/commerce-core';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, cleC, seance, type Seance } from './seance';

/**
 * ═══ A REFUSAL HISTORY IS TOLD ONLY TO A REAL RESERVATION ═══
 *
 * The §6.4 ladder is a record about a person, keyed by her phone. At the door
 * it is read only once the caller has proved he holds the quote's live
 * reservation — on the single order and on the panier alike — so a caller
 * without one gets the one answer an unreserved quote gets, whatever number
 * he types. And one door quote takes one phone: the first door attempt on it
 * keeps the phone, and any other phone on that quote gets the unreserved
 * answer too, so one reservation cannot be used to ask after many numbers.
 * Her own road is unchanged: she reserves, orders, and only then may be
 * redirected to paying everything up front (founder ruling 2026-08-04).
 * Full prepay never keeps or compares a phone.
 *
 * The real combined Worker under Miniflare. Outcomes are asked of the order
 * object (`/entry/audit`) and of the buyer's own read, never of one answer.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'palier-reserve-'));
const T0 = '2026-12-02T08:00:00.000Z';
const DOOR = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
type Mode = 'FULL_PREPAY' | typeof DOOR;

const SUPPLY = [
  { productVersionId: 'pv-pal-1', offerVersion: 'ov-pal-1', basePrice: 10_000, resellerCommission: 1_000, available: 50, productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' },
  { productVersionId: 'pv-pal-2', offerVersion: 'ov-pal-2', basePrice: 17_000, resellerCommission: 1_500, available: 50, productName: 'Sac en cuir', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' },
];

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: {
    STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
    ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', COMPTES: 'ResellerAccountsDO',
    DISPATCH: 'DispatchIndexDO', PAYMENT_GROUP: 'PaymentGroupDO',
  },
  durableObjectsPersist: persist,
  bindings: {
    CHECKOUT_OPS_SECRET: OPS_SECRET,
    FULFILLMENT_WRITE_SECRET: 'test-fulfillment-write-secret-pal',
    PAYMENT_WEBHOOK_SECRET: 'test-payment-webhook-secret-pal',
  },
  serviceBindings: {
    OFFER: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
      const single = /^\/supply-projection\/([^/]+)$/.exec(path);
      if (single) {
        const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
        if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
        return Response.json({ version: 1, asOf: new Date().toISOString(), value });
      }
      if (request.method === 'POST' && /hold|release/.test(path)) {
        return Response.json({ status: 'held', expiresAt: new Date(Date.now() + 120_000).toISOString() });
      }
      return Response.json({ status: 'not_found' }, { status: 404 });
    },
  },
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}
async function post(path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) {
  const res = await mf.dispatchFetch(`http://c${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

let seq = 0;
const rk = (): string => `rk-pal-${String((seq += 1)).padStart(4, '0')}-${'p'.repeat(10)}`;

async function boutique(n: string): Promise<{ slug: string; resellerId: string; seance: Seance }> {
  const S = await seance(mf, `pal${n}`);
  const B = boutiqueDe(S, 'PALIER');
  const cree = await post('/storefronts', {
    commandId: `cmd-create-pal-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-pal-${n}`, at: T0,
  }, S.bearer);
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.status} ${cree.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const v of SUPPLY) {
    const pub = await post('/listings', {
      commandId: `cmd-listing-pal-${n}-${v.productVersionId}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion, markup: 1_500, correlationId: `corr-pal-${n}`, at: T0,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  }
  return { slug: B.slug, resellerId: S.accountId, seance: S };
}
async function devis(shop: { slug: string; resellerId: string }, mode: Mode, pid = 'pv-pal-1'): Promise<string> {
  const q = await post('/checkout/quote', { slug: shop.slug, pid, paymentMode: mode, zoneTo: 'Ouagadougou', attributionResellerId: shop.resellerId, requestKey: rk() });
  if (q.status !== 200) throw new Error(`setup: quote ${q.status} ${q.text}`);
  return String(q.json['quoteId']);
}
async function reserver(quoteId: string, holderRef: string): Promise<void> {
  const r = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${rk()}`, holderRef });
  if (r.status !== 200) throw new Error(`setup: reserve ${r.status} ${r.text}`);
}
const contact = (phone: string) => ({ phone, quartier: 'Gounghin', repere: 'près du marché' });
const commander = (quoteId: string, holderRef: string, phone: string) =>
  post('/checkout/order', { quoteId, holderRef, commandId: `cmd-order-${rk()}`, contact: contact(phone) });
const panierPaye = (quoteIds: string[], holderRef: string, phone: string) =>
  post('/checkout/group', { quoteIds, holderRef, commandId: `cmd-grp-${rk()}`, contact: contact(phone) });

/** The order object's own record: does an order exist under this quote? */
async function audit(quoteId: string): Promise<{ exists: boolean; state: string | null }> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(`ord-${quoteId}`)).fetch('https://do/entry/audit');
  return (await res.json()) as { exists: boolean; state: string | null };
}
/** The buyer's own read of an order, with a token nobody was given. */
async function lecture(quoteId: string) {
  const res = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(`ord-${quoteId}`)}`, { headers: { Authorization: 'Bearer jeton-de-personne' } });
  return { status: res.status, text: await res.text() };
}

/** Two refusals on this number put it on « full prepay for the next orders » (§6.4). */
let doorstep = 0;
async function restreindre(phone: string): Promise<void> {
  const key = cleAcheteur(phone)!;
  const ns = await mf.getDurableObjectNamespace('LADDER');
  for (const reason of ['change_of_mind', 'insufficient_balance']) {
    const res = await ns.get(ns.idFromName(`ladder:${key}`)).fetch('https://do/entry/refusal', {
      method: 'POST',
      body: JSON.stringify({ buyerRef: key, orderId: `ord-doorstep-pal-${String((doorstep += 1)).padStart(4, '0')}`, reason, at: new Date().toISOString() }),
    });
    if (res.status !== 200) throw new Error(`setup: refusal ${res.status}`);
  }
}

/** How many order objects keep a door phone — read straight from their stores, while they run. */
const fichiers = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? fichiers(join(d, f)) : [join(d, f)]));
function ordresAvecTelephone(): number {
  return fichiers(persist).filter((f) => f.includes('OrderDO') && f.endsWith('.sqlite') && !f.includes('metadata')).filter((f) => {
    const db = new DatabaseSync(f, { readOnly: true });
    try {
      if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_cf_KV'").all().length === 0) return false;
      return db.prepare('SELECT key FROM _cf_KV').all().some((r) => Buffer.from((r as { key: Uint8Array }).key).toString('latin1') === 'porte-telephone');
    } finally {
      db.close();
    }
  }).length;
}

const RESTREINTE = '76 10 20 30';
const AUTRE_RESTREINTE = '76 10 20 31';
const PROPRE = '70 40 50 60';
const AUTRE_PROPRE = '70 40 50 61';
const toutes = Promise.all([restreindre(RESTREINTE), restreindre(AUTRE_RESTREINTE)]);

describe('the single door: the ladder answers only the holder of the quote\'s live reservation', () => {
  it('with no reservation, a restricted number and a clean one get the SAME answer — the unreserved one — and no order exists', async () => {
    await toutes;
    const q = await devis(await boutique('01'), DOOR);
    const restreinte = await commander(q, 'holder-pal-01', RESTREINTE);
    const propre = await commander(q, 'holder-pal-01', PROPRE);
    expect(`${restreinte.status} ${restreinte.text}`).toBe(`${propre.status} ${propre.text}`);
    expect(propre.status).toBe(422);
    expect(propre.json).toEqual({ error: 'quote_not_reserved' });
    expect(await audit(q)).toMatchObject({ exists: false, state: null });
  });

  it('one door quote, one phone: after a first door attempt, any other number on that quote gets the unreserved answer — her own number keeps its true one', async () => {
    await toutes;
    const shop = await boutique('02');
    const temoin = await commander(await devis(shop, DOOR), 'personne', PROPRE); // an unreserved quote's answer
    const q = await devis(shop, DOOR);
    await reserver(q, 'holder-pal-02');
    const premiere = await commander(q, 'holder-pal-02', RESTREINTE);
    expect(premiere.status, premiere.text).toBe(422);
    expect(premiere.json).toEqual({ error: 'pay_at_door_not_eligible' });
    for (const autre of [PROPRE, AUTRE_RESTREINTE]) {
      const r = await commander(q, 'holder-pal-02', autre);
      expect(`${r.status} ${r.text}`, autre).toBe(`${temoin.status} ${temoin.text}`);
    }
    expect((await commander(q, 'holder-pal-02', RESTREINTE)).json, 'her own number, again').toEqual({ error: 'pay_at_door_not_eligible' });
    // THE OBJECT: no order was born on any of these, and her read finds nothing.
    expect(await audit(q)).toMatchObject({ exists: false, state: null });
    const jamais = await lecture(await devis(shop, DOOR));
    const ici = await lecture(q);
    expect(`${ici.status} ${ici.text}`, 'a quote that kept a phone reads exactly as one never touched').toBe(`${jamais.status} ${jamais.text}`);
    expect(ici.status).toBe(404);
  });

  it('control · her road: reserved, a restricted number is redirected to full prepay; the full-prepay order with any number then goes through', async () => {
    await toutes;
    const shop = await boutique('03');
    const q = await devis(shop, DOOR);
    await reserver(q, 'holder-pal-03');
    const porte = await commander(q, 'holder-pal-03', RESTREINTE);
    expect(porte.status, porte.text).toBe(422);
    expect(porte.json).toEqual({ error: 'pay_at_door_not_eligible' });
    // « Tout payer maintenant »: a fresh full-prepay quote, another number on it.
    const tout = await devis(shop, 'FULL_PREPAY');
    await reserver(tout, 'holder-pal-03');
    const paye = await commander(tout, 'holder-pal-03', AUTRE_PROPRE);
    expect(paye.status, paye.text).toBe(200);
    expect((await audit(tout)).exists).toBe(true);
    // and a clean number, reserved, still gets the door
    const q2 = await devis(shop, DOOR);
    await reserver(q2, 'holder-pal-03b');
    expect((await commander(q2, 'holder-pal-03b', PROPRE)).status).toBe(200);
  });

  it('control · full prepay keeps no phone: a first attempt refused for another reason, then the order with another number goes through', async () => {
    const shop = await boutique('04');
    const q = await devis(shop, 'FULL_PREPAY');
    await reserver(q, 'holder-pal-04');
    const pause = await mf.dispatchFetch('http://c/reseller/accounts/pause', { method: 'POST', headers: cleC, body: JSON.stringify({ accountId: shop.resellerId }) });
    expect(pause.status).toBe(200);
    const refusee = await commander(q, 'holder-pal-04', PROPRE);
    expect(refusee.json).toEqual({ error: 'reseller_paused' });
    const reprise = await mf.dispatchFetch('http://c/reseller/accounts/resume', { method: 'POST', headers: cleC, body: JSON.stringify({ accountId: shop.resellerId }) });
    expect(reprise.status).toBe(200);
    const paye = await commander(q, 'holder-pal-04', AUTRE_PROPRE);
    expect(paye.status, paye.text).toBe(200);
    expect((await audit(q)).exists).toBe(true);
  });
});

describe('the panier door behaves as the single door', () => {
  it('with no reservation, a restricted number and a clean one get the SAME answer — the unreserved one — and no order exists', async () => {
    await toutes;
    const shop = await boutique('11');
    const q1 = await devis(shop, DOOR, 'pv-pal-1');
    const q2 = await devis(shop, DOOR, 'pv-pal-2');
    const restreinte = await panierPaye([q1, q2], 'holder-pal-11', RESTREINTE);
    const propre = await panierPaye([q1, q2], 'holder-pal-11', PROPRE);
    expect(`${restreinte.status} ${restreinte.text}`).toBe(`${propre.status} ${propre.text}`);
    expect(propre.status).toBe(422);
    expect(propre.json).toEqual({ error: 'quote_not_reserved', quoteId: q1 });
    for (const q of [q1, q2]) expect(await audit(q)).toMatchObject({ exists: false, state: null });
  });

  it('one door panier, one phone: after a first attempt, any other number gets the unreserved answer — her own number keeps its true one', async () => {
    await toutes;
    const shop = await boutique('12');
    const q1 = await devis(shop, DOOR, 'pv-pal-1');
    const q2 = await devis(shop, DOOR, 'pv-pal-2');
    const temoin = await panierPaye([q1, q2], 'holder-pal-12', PROPRE); // before the hold: the unreserved answer
    await reserver(q1, 'holder-pal-12');
    await reserver(q2, 'holder-pal-12');
    const premiere = await panierPaye([q1, q2], 'holder-pal-12', RESTREINTE);
    expect(premiere.status, premiere.text).toBe(422);
    expect(premiere.json).toEqual({ error: 'pay_at_door_not_eligible' });
    for (const autre of [PROPRE, AUTRE_RESTREINTE]) {
      const r = await panierPaye([q1, q2], 'holder-pal-12', autre);
      expect(`${r.status} ${r.text}`, autre).toBe(`${temoin.status} ${temoin.text}`);
    }
    expect((await panierPaye([q1, q2], 'holder-pal-12', RESTREINTE)).json, 'her own number, again').toEqual({ error: 'pay_at_door_not_eligible' });
    for (const q of [q1, q2]) expect(await audit(q)).toMatchObject({ exists: false, state: null });
  });

  it('a panier mixing a door quote and a full-prepay quote is refused as before, and only its door quote keeps a phone', async () => {
    const shop = await boutique('14');
    const tout = await devis(shop, 'FULL_PREPAY', 'pv-pal-2');
    const porte = await devis(shop, DOOR, 'pv-pal-1');
    await reserver(tout, 'holder-pal-14');
    await reserver(porte, 'holder-pal-14');
    const avant = ordresAvecTelephone();
    const r = await panierPaye([tout, porte], 'holder-pal-14', PROPRE);
    expect(r.status, r.text).toBe(422);
    expect(r.json).toEqual({ error: 'panier_incoherent' });
    expect(ordresAvecTelephone() - avant, 'the door quote alone keeps her phone').toBe(1);
  });

  it('control · a full-prepay panier keeps no phone: a first attempt refused for another reason, then the panier with another number goes through', async () => {
    const shop = await boutique('15');
    const q1 = await devis(shop, 'FULL_PREPAY', 'pv-pal-1');
    const q2 = await devis(shop, 'FULL_PREPAY', 'pv-pal-2');
    await reserver(q1, 'holder-pal-15');
    await reserver(q2, 'holder-pal-15');
    const avant = ordresAvecTelephone();
    const pause = await mf.dispatchFetch('http://c/reseller/accounts/pause', { method: 'POST', headers: cleC, body: JSON.stringify({ accountId: shop.resellerId }) });
    expect(pause.status).toBe(200);
    const refusee = await panierPaye([q1, q2], 'holder-pal-15', PROPRE);
    expect(refusee.json).toMatchObject({ error: 'reseller_paused' });
    const reprise = await mf.dispatchFetch('http://c/reseller/accounts/resume', { method: 'POST', headers: cleC, body: JSON.stringify({ accountId: shop.resellerId }) });
    expect(reprise.status).toBe(200);
    const paye = await panierPaye([q1, q2], 'holder-pal-15', AUTRE_PROPRE);
    expect(paye.status, paye.text).toBe(200);
    expect(ordresAvecTelephone(), 'no full-prepay order keeps a phone').toBe(avant);
  });

  it('control · reserved, a clean number pays the panier\'s door fees', async () => {
    const shop = await boutique('13');
    const q1 = await devis(shop, DOOR, 'pv-pal-1');
    const q2 = await devis(shop, DOOR, 'pv-pal-2');
    await reserver(q1, 'holder-pal-13');
    await reserver(q2, 'holder-pal-13');
    const paye = await panierPaye([q1, q2], 'holder-pal-13', PROPRE);
    expect(paye.status, paye.text).toBe(200);
    for (const q of [q1, q2]) expect((await audit(q)).exists).toBe(true);
  });
});
