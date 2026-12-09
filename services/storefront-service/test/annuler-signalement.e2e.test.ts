import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Miniflare } from 'miniflare';
import { appliquerRefus, eligibiliteInitiale } from '@shop-plus/commerce-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeSandboxConfirmation } from '../../../scripts/sandbox-payment-confirm.mjs';
import { ecrire, fichierDe, valeur } from './registre-stockage';
import { OPS_SECRET, seance, boutiqueDe } from './seance';
import { lireOctets } from './vieillir';

/**
 * ═══ « ANNULER CE SIGNALEMENT » ON FAULTS AN EARLIER RELEASE STORED, AND ON A LADDER THAT CANNOT BE READ ═══
 *
 * Shop-Plus-Build-Spec §6.4: « 2nd → FULL_PREPAY for next 3 orders
 * (`prepayOnlyUntil`) … The founder may cancel a fault recorded by mistake
 * from his Boutik+ console; a cancelled fault no longer counts, and cancelling
 * twice changes nothing. » Her record is worked out again from the faults
 * still standing, in the order they happened.
 *
 * Every fault stored before this release carries no instant. Such entries are
 * made here as that release stored them: written through the ladder's own
 * door, then, while no Worker holds the ladder, kept byte for byte but for
 * their instant. A ladder that cannot be read for one life holds bytes no
 * serializer wrote (the storage fault a test can make without replacing app
 * code).
 *
 * The real combined Worker under Miniflare, every Durable Object real,
 * stopped and started again on the same disk. Séra's refusal arrives on its
 * own intake in canon's shape; Boutik+'s doors stand in to their real bounds
 * as in un-signalement-par-colis.e2e. Every outcome is asked of her LADDER
 * (its own read), never of the door's answer alone.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'annuler-signalement-'));
const WEBHOOK_SECRET = 'test-payment-webhook-secret-sig02';
const SUPPLY_SECRET = 'test-supply-read-secret-sig02';
const PROGRESS_SECRET = 'test-progress-write-secret-sig02';
const T0 = '2026-12-08T08:00:00.000Z';
const signed = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' };
const cleC = { Authorization: `Bearer ${OPS_SECRET}` };

const SUPPLY = [
  { productVersionId: 'pv-sig2-c', offerVersion: 'ov-c', basePrice: 4_000, resellerCommission: 400, productName: 'Beurre de karité' },
].map((v) => ({ ...v, available: 90, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));

let mf: Miniflare;
function monter(): void {
  mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
      ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', COMPTES: 'ResellerAccountsDO',
      DISPATCH: 'DispatchIndexDO', PAYMENT_GROUP: 'PaymentGroupDO', RESELLER: 'ResellerFeedDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      FULFILLMENT_WRITE_SECRET: 'test-fulfillment-write-secret-sig02',
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      SUPPLY_READ_SECRET: SUPPLY_SECRET,
      PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
        if (request.method === 'POST' && path === '/fulfillment/delivery-refused') return Response.json({ ok: true, status: 'unknown_order' });
        const single = /^\/supply-projection\/([^/]+)$/.exec(path);
        if (single) {
          const v = SUPPLY.find((x) => x.productVersionId === decodeURIComponent(single[1]!));
          if (v === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
          return Response.json({ version: 1, asOf: new Date().toISOString(), value: v });
        }
        if (request.method === 'POST' && /hold|release/.test(path)) {
          return Response.json({ status: 'held', expiresAt: new Date(Date.now() + 120_000).toISOString() });
        }
        return Response.json({ status: 'not_found' }, { status: 404 });
      },
    },
  });
}
/** A process death and a fresh start on the same disk; `pendant` runs while no Worker holds it. */
async function relancer(pendant: () => void): Promise<void> {
  await mf.dispose();
  pendant();
  monter();
}

beforeAll(() => monter());
afterAll(async () => {
  await mf.dispose().catch(() => undefined);
  rmSync(persist, { recursive: true, force: true });
});

/* ─────────────────────────────── the harness ─────────────────────────────── */

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}
async function call(path: string, init: RequestInit = {}) {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
const post = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  call(path, { method: 'POST', headers, body: JSON.stringify(body) });

let seq = 0;
const rk = (): string => `rk-sig2-${String((seq += 1)).padStart(4, '0')}-${'s'.repeat(10)}`;

let boutique: { slug: string; resellerId: string } | undefined;
async function shop(): Promise<{ slug: string; resellerId: string }> {
  if (boutique !== undefined) return boutique;
  const S = await seance(mf, 'signalement2');
  const B = boutiqueDe(S, 'SIGD');
  const cree = await post('/storefronts', { commandId: 'cmd-create-sig2', id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-sig2', at: T0 }, S.bearer);
  if (cree.status !== 200) throw new Error(`seed: storefront ${cree.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  const v = SUPPLY[0]!;
  const pub = await post('/listings', { commandId: 'cmd-listing-sig2', listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id, resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion, markup: 1_000, correlationId: 'corr-sig2', at: T0 }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`seed: publish ${pub.text}`);
  boutique = { slug: B.shortCode.toLowerCase(), resellerId: S.accountId };
  return boutique;
}

/** One article alone, paid in full, confirmed. */
async function seule(phone: string): Promise<string> {
  const s = await shop();
  const q = await post('/checkout/quote', { slug: s.slug, pid: 'pv-sig2-c', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou', attributionResellerId: s.resellerId, requestKey: rk() });
  if (q.status !== 200) throw new Error(`quote ${q.status} ${q.text}`);
  const quoteId = String(q.json['quoteId']);
  const holder = `holder-${rk()}`;
  const r = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${rk()}`, holderRef: holder });
  if (r.status !== 200) throw new Error(`reserve ${r.status} ${r.text}`);
  const o = await post('/checkout/order', { quoteId, holderRef: holder, commandId: `cmd-order-${rk()}`, contact: { phone, quartier: 'Dassasgho', repere: 'la boutique bleue' } });
  if (o.status !== 200) throw new Error(`order ${o.status} ${o.text}`);
  const orderId = `ord-${quoteId}`;
  const key = await call(`/checkout/webhook/leg-key/${encodeURIComponent(orderId)}?leg=checkout`, { headers: signed });
  if (key.status !== 200) throw new Error(`leg-key ${key.text}`);
  const paid = await post('/checkout/webhook/payment', composeSandboxConfirmation(orderId, Number(q.json['amountPaidAtCheckout']), new Date().toISOString(), key.json['legKey']), signed);
  if (paid.status !== 200) throw new Error(`webhook ${paid.text}`);
  return orderId;
}

/** Séra recorded the parcel as refused BY THE BUYER at her door, at `serverTime`. */
async function refuseeParElle(orderId: string, serverTime: string): Promise<void> {
  const r = await post('/fulfillment/progress', {
    name: 'delivery.refused.v1',
    envelope: { command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime, version: '1' },
    payload: { order_id: orderId, task_id: `task-${orderId}`, family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true },
  }, { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` });
  if (r.status !== 200) throw new Error(`sera refusal ${r.status} ${r.text}`);
}

const signaler = (orderId: string, reason = 'change_of_mind') =>
  post(`/checkout/dispatch/${encodeURIComponent(orderId)}/refusal`, { reason }, { 'Content-Type': 'application/json', ...cleC });
const annuler = (orderId: string) =>
  post(`/checkout/dispatch/${encodeURIComponent(orderId)}/refusal/cancel`, {}, { 'Content-Type': 'application/json', ...cleC });

/** A request to her ladder object itself, as the router makes it. */
async function auLadder(nom: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const ns = await mf.getDurableObjectNamespace('LADDER');
  const res = await ns.get(ns.idFromName(nom)).fetch(`https://do${path}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
  return { status: res.status, json: safeJson(await res.text()) };
}
const fichierLadder = async (nom: string): Promise<string> =>
  fichierDe(persist, 'BuyerLadderDO', (await mf.getDurableObjectNamespace('LADDER')).idFromName(nom).toString());

/** One stored row replaced by the given bytes, written while no Worker holds the object. */
function ligneBrute(fichier: string, cle: string, octets: Uint8Array): void {
  const db = new DatabaseSync(fichier);
  try {
    db.prepare('INSERT OR REPLACE INTO _cf_KV (key, value) VALUES (?, ?)').run(cle, octets);
  } finally {
    db.close();
  }
}

/* ──────────────────────────────── the walks ──────────────────────────────── */

describe('« Annuler ce signalement » with faults an earlier release stored without their instant', () => {
  it('her record is worked out again from the faults still standing, in the order they happened: the second rung’s instant is read off its own window, the first’s is asked once of its order', async () => {
    const NOM = 'ladder:70445520';
    const phone = '70 44 55 20';
    const [u1, u2, u3] = [await seule(phone), await seule(phone), await seule(phone)];
    const refusU1 = new Date().toISOString();
    await refuseeParElle(u1, refusU1);
    await refuseeParElle(u2, new Date().toISOString());
    await refuseeParElle(u3, new Date().toISOString());

    // Her first two faults, written through the ladder's own door as the router writes them.
    const at1 = new Date().toISOString();
    const r1 = await auLadder(NOM, '/entry/refusal', { buyerRef: NOM, orderId: u1, reason: 'change_of_mind', at: at1, colis: [u1] });
    expect(`${r1.status} ${String(r1.json['rung'])}`).toBe('200 first_fault_recorded');
    const at2 = new Date(Date.parse(at1) + 1_000).toISOString();
    const r2 = await auLadder(NOM, '/entry/refusal', { buyerRef: NOM, orderId: u2, reason: 'insufficient_balance', at: at2, colis: [u2] });
    expect(`${r2.status} ${String(r2.json['rung'])}`, 'the second leaves her on the prepay-only window').toBe('200 prepay_only_window');
    const apresDeux = (await auLadder(NOM, '/entry')).json['record'];

    // As the earlier release stored them: the same entries, with no instant.
    const fichier = await fichierLadder(NOM);
    await relancer(() => {
      for (const id of [u1, u2]) {
        const e = valeur<Record<string, unknown>>(fichier, `refus:${id}`);
        if (e === undefined || typeof e['at'] !== 'string') throw new Error(`setup: refus:${id} ${JSON.stringify(e)}`);
        const { at: _at, ...sansInstant } = e;
        ecrire(fichier, [[`refus:${id}`, sansInstant]]);
        expect(valeur(fichier, `refus:${id}`), `refus:${id} as the earlier release stored it`).toEqual(sansInstant);
        expect(Object.keys(sansInstant).sort()).toEqual(['escalated', 'reason', 'record', 'rung']);
      }
    });

    // A third fault, recorded today through the founder's door.
    const trois = await signaler(u3);
    expect(`${trois.status} ${String(trois.json['rung'])}`, trois.text).toBe('200 prepay_only_window');
    const avantSonde = (await auLadder(NOM, '/entry')).json['record'];

    // The ladder asks for the Séra instant of both faults stored without one — the order is put on that one clock — and writes nothing while it asks.
    // It names them in its stored-key order; the order ids are random, so that order is the sorted one.
    const sonde = await auLadder(NOM, '/entry/refusal/cancel', { orderIds: [u3], at: new Date().toISOString(), instants: {} });
    expect({ status: sonde.status, json: sonde.json }).toEqual({ status: 409, json: { ok: false, reason: 'instants_needed', orderIds: [u1, u2].sort() } });
    expect((await auLadder(NOM, '/entry')).json['record'], 'nothing written while it asks').toEqual(avantSonde);
    expect((await auLadder(NOM, '/entry/signalement', { orderIds: [u3] })).json['signalement']).toEqual({ orderId: u3, reason: 'change_of_mind' });

    // The founder takes the third back: the router answers the ladder's one question from the order.
    const pris = await annuler(u3);
    expect({ status: pris.status, cancelled: pris.json['cancelled'], orderId: pris.json['orderId'] }, pris.text).toEqual({ status: 200, cancelled: 'change_of_mind', orderId: u3 });

    // Asked of her ladder: the ladder's own rule, applied in order to the two faults still standing.
    const attendu = appliquerRefus(appliquerRefus(eligibiliteInitiale(NOM), 'change_of_mind', refusU1).record, 'insufficient_balance', at2).record;
    const apres = (await auLadder(NOM, '/entry')).json['record'];
    expect(apres, 'her record, from the faults still standing, in the order they happened').toEqual(attendu);
    expect(apres, 'exactly as it stood after her second fault').toEqual(apresDeux);
  }, 120_000);
});

describe('« Annuler ce signalement » while her ladder cannot be read', () => {
  it('the door answers « ladder unavailable » by name, never a crash; once it reads again, the fault is taken back', async () => {
    const NOM = 'ladder:70445521';
    const u = await seule('70 44 55 21');
    await refuseeParElle(u, new Date().toISOString());
    expect((await signaler(u)).status).toBe(200);

    const fichier = await fichierLadder(NOM);
    let ligne: Buffer | undefined;
    await relancer(() => {
      ligne = lireOctets(fichier).get(`refus:${u}`);
      if (ligne === undefined) throw new Error(`setup: no refus:${u} row`);
      ligneBrute(fichier, `refus:${u}`, Uint8Array.from([0xff, 0x0f, 0x6f]));
    });

    const panne = await annuler(u);
    expect({ status: panne.status, reason: panne.json['reason'] }, panne.text).toEqual({ status: 503, reason: 'ladder_unavailable' });

    await relancer(() => ligneBrute(fichier, `refus:${u}`, ligne!));
    const pris = await annuler(u);
    expect({ status: pris.status, cancelled: pris.json['cancelled'] }, pris.text).toEqual({ status: 200, cancelled: 'change_of_mind' });
    expect(((await auLadder(NOM, '/entry')).json['record'] as Record<string, unknown>)['buyerRefusalCount'], 'the ladder itself says zero').toBe(0);
  }, 120_000);
});
