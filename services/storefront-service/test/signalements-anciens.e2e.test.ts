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
 * ═══ HER RECORD IS WORKED OUT AGAIN ON ONE CLOCK, AND ONE UNREADABLE LADDER NEVER EMPTIES THE FOUNDER'S ROWS ═══
 *
 * Shop-Plus-Build-Spec §6.4: « The founder may cancel a fault recorded by
 * mistake from his Boutik+ console; a cancelled fault no longer counts. » Her
 * record is worked out again from the faults still standing, in the order
 * they happened. Faults an earlier release stored carry no instant of their
 * own: they are put in order by the instant Séra recorded each refusal — one
 * clock for all of them — while each is replayed at the instant its record
 * was built on (the second rung's own window, else Séra's).
 *
 * The founder's rows read the fault standing on each refused bag from the
 * buyer's ladder. A ladder that cannot be read leaves that one row without a
 * fault shown (the ladder itself still refuses a second fault on the bag);
 * every other row is still served.
 *
 * Harness as in annuler-signalement.e2e: the real combined Worker under
 * Miniflare, stopped and started on the same disk to write entries as the
 * earlier release stored them, or bytes no serializer wrote. Every outcome is
 * asked of her LADDER or of the founder's own rows.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'signalements-anciens-'));
const WEBHOOK_SECRET = 'test-payment-webhook-secret-sig03';
const SUPPLY_SECRET = 'test-supply-read-secret-sig03';
const PROGRESS_SECRET = 'test-progress-write-secret-sig03';
const T0 = '2026-12-08T08:00:00.000Z';
const signed = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' };
const cleC = { Authorization: `Bearer ${OPS_SECRET}` };

const SUPPLY = [
  { productVersionId: 'pv-sig3-c', offerVersion: 'ov-c', basePrice: 4_000, resellerCommission: 400, productName: 'Beurre de karité' },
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
      FULFILLMENT_WRITE_SECRET: 'test-fulfillment-write-secret-sig03',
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
const rk = (): string => `rk-sig3-${String((seq += 1)).padStart(4, '0')}-${'s'.repeat(10)}`;

let boutique: { slug: string; resellerId: string } | undefined;
async function shop(): Promise<{ slug: string; resellerId: string }> {
  if (boutique !== undefined) return boutique;
  const S = await seance(mf, 'signalement3');
  const B = boutiqueDe(S, 'SIGA');
  const cree = await post('/storefronts', { commandId: 'cmd-create-sig3', id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-sig3', at: T0 }, S.bearer);
  if (cree.status !== 200) throw new Error(`seed: storefront ${cree.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  const v = SUPPLY[0]!;
  const pub = await post('/listings', { commandId: 'cmd-listing-sig3', listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id, resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion, markup: 1_000, correlationId: 'corr-sig3', at: T0 }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`seed: publish ${pub.text}`);
  boutique = { slug: B.shortCode.toLowerCase(), resellerId: S.accountId };
  return boutique;
}

/** One article alone, paid in full, confirmed. */
async function seule(phone: string): Promise<string> {
  const s = await shop();
  const q = await post('/checkout/quote', { slug: s.slug, pid: 'pv-sig3-c', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou', attributionResellerId: s.resellerId, requestKey: rk() });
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


/** The founder's rows, as his console reads them. */
async function lignes(): Promise<{ status: number; text: string; rows: Record<string, Record<string, unknown>> }> {
  const r = await call('/checkout/dispatch', { headers: cleC });
  const rows = Array.isArray(r.json['orders']) ? (r.json['orders'] as Record<string, unknown>[]) : [];
  return { status: r.status, text: r.text, rows: Object.fromEntries(rows.map((o) => [String(o['orderId']), o])) };
}

/* ──────────────────────────────── the walks ──────────────────────────────── */

describe('faults an earlier release stored are put in order on Séra’s clock', () => {
  it('a second fault saved late, after a third Séra recorded earlier: her record is worked out with the second before the third', async () => {
    const NOM = 'ladder:70446630';
    const phone = '70 44 66 30';
    const [u1, u2, u3] = [await seule(phone), await seule(phone), await seule(phone)];
    const t0 = Date.now() - 120_000;
    const iso = (ms: number) => new Date(t0 + ms).toISOString();
    // What Séra recorded: three refusals at her door, ten seconds apart.
    await refuseeParElle(u1, iso(0));
    await refuseeParElle(u2, iso(10_000));
    await refuseeParElle(u3, iso(20_000));
    // What the ladder saved: the second reached it late, after Séra had already recorded the third.
    // The third is an honest absence: it opens no window, so its own record carries no instant of
    // its own — only Séra's clock can say it came after the second.
    expect((await auLadder(NOM, '/entry/refusal', { buyerRef: NOM, orderId: u1, reason: 'change_of_mind', at: iso(1_000), colis: [u1] })).status).toBe(200);
    const r2 = await auLadder(NOM, '/entry/refusal', { buyerRef: NOM, orderId: u2, reason: 'insufficient_balance', at: iso(25_000), colis: [u2] });
    expect(String(r2.json['rung'])).toBe('prepay_only_window');
    const r3 = await auLadder(NOM, '/entry/refusal', { buyerRef: NOM, orderId: u3, reason: 'honest_absence', at: iso(26_000), colis: [u3] });
    expect(`${r3.status} ${String(r3.json['rung'])}`).toBe('200 no_escalation_honest');

    // As the earlier release stored them: the same entries, with no instant of their own.
    const fichier = await fichierLadder(NOM);
    await relancer(() => {
      for (const id of [u1, u2, u3]) {
        const e = valeur<Record<string, unknown>>(fichier, `refus:${id}`);
        if (e === undefined || typeof e['at'] !== 'string') throw new Error(`setup: refus:${id} ${JSON.stringify(e)}`);
        const { at: _at, ...sansInstant } = e;
        ecrire(fichier, [[`refus:${id}`, sansInstant]]);
      }
    });

    // The founder takes the first back; the second and third still stand.
    const pris = await annuler(u1);
    expect({ status: pris.status, cancelled: pris.json['cancelled'], orderId: pris.json['orderId'] }, pris.text).toEqual({ status: 200, cancelled: 'change_of_mind', orderId: u1 });

    // In the order Séra recorded them — the second, then the third — each at the
    // instant its record was built on: the second's own window, the third's Séra instant.
    // Replayed the other way round (the third's Séra instant before the second's window),
    // her record would end on the second's reason instead of the third's.
    const attendu = appliquerRefus(appliquerRefus(eligibiliteInitiale(NOM), 'insufficient_balance', iso(25_000)).record, 'honest_absence', iso(20_000)).record;
    const autreOrdre = appliquerRefus(appliquerRefus(eligibiliteInitiale(NOM), 'honest_absence', iso(20_000)).record, 'insufficient_balance', iso(25_000)).record;
    expect(attendu, 'the two orders give two different records').not.toEqual(autreOrdre);
    expect((await auLadder(NOM, '/entry')).json['record'], 'her record, the second fault before the third').toEqual(attendu);
  }, 120_000);
});

describe('one ladder that cannot be read never empties the founder’s rows', () => {
  it('her refused order is still a row, with no fault shown; another buyer’s row is served with its own fault', async () => {
    const NOM = 'ladder:70446631';
    const u = await seule('70 44 66 31');
    await refuseeParElle(u, new Date().toISOString());
    expect((await signaler(u)).status).toBe(200);
    const autre = await seule('70 44 66 32');
    await refuseeParElle(autre, new Date().toISOString());
    expect((await signaler(autre)).status).toBe(200);

    const fichier = await fichierLadder(NOM);
    let ligne: Buffer | undefined;
    await relancer(() => {
      ligne = lireOctets(fichier).get(`refus:${u}`);
      if (ligne === undefined) throw new Error(`setup: no refus:${u} row`);
      ligneBrute(fichier, `refus:${u}`, Uint8Array.from([0xff, 0x0f, 0x6f]));
    });

    const l = await lignes();
    expect(l.status, `the founder's rows are served: ${l.text.slice(0, 300)}`).toBe(200);
    expect(l.rows[u], 'her order is still a row').toBeDefined();
    expect(l.rows[u]!['refusParAcheteuse']).toBe(true);
    expect(l.rows[u]!['signalement'], 'no fault shown while her ladder cannot be read').toBeNull();
    expect(l.rows[autre]!['signalement']).toEqual({ orderId: autre, reason: 'change_of_mind' });

    // Her ladder itself still refuses a second fault on the bag while it cannot be read: by name, never a crash.
    const encore = await signaler(u);
    expect({ status: encore.status, reason: encore.json['reason'] }, encore.text).toEqual({ status: 503, reason: 'ladder_unavailable' });

    await relancer(() => ligneBrute(fichier, `refus:${u}`, ligne!));
    expect((await lignes()).rows[u]!['signalement'], 'read again, the fault shows').toEqual({ orderId: u, reason: 'change_of_mind' });
  }, 120_000);
});
