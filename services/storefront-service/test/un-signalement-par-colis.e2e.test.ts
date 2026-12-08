import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeSandboxConfirmation } from '../../../scripts/sandbox-payment-confirm.mjs';
import { OPS_SECRET, seance, boutiqueDe } from './seance';

/**
 * ═══ ONE TRUE FAULT PER DOORSTEP, AND ONE BUYER WHATEVER THE SPELLING ═══
 *
 * Shop-Plus-Build-Spec §6.4: « 1st ordinary buyer-fault → … 2nd → FULL_PREPAY
 * for next 3 orders ». The founder's choices of 2026-12-07: a fault is
 * accepted only on an order Séra recorded as refused BY THE BUYER; one refused
 * bag is ONE fault (a second « Signaler » answers « déjà noté pour ce colis »);
 * he can take one back (« Annuler ce signalement »). And one Burkina number is
 * one buyer, written with or without its trunk 0.
 *
 * The real combined Worker under Miniflare, every Durable Object real. Séra's
 * refusal arrives on its own intake in canon's shapes; Boutik+'s doors stand
 * in to their real bounds (grouping, hold, confirmed sale, refused fact).
 * Every outcome is asked of the buyer's LADDER (its own read) and of the
 * founder's dispatch rows — never of the door's answer alone.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'un-signalement-'));
const WEBHOOK_SECRET = 'test-payment-webhook-secret-sig01';
const SUPPLY_SECRET = 'test-supply-read-secret-sig01';
const PROGRESS_SECRET = 'test-progress-write-secret-sig01';
const T0 = '2026-12-08T08:00:00.000Z';
const signed = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' };
const cleC = { Authorization: `Bearer ${OPS_SECRET}` };
const DOOR = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

/** Two articles from ONE supplier (they leave in one bag), a third from another. */
const SUPPLY = [
  { productVersionId: 'pv-sig-a', offerVersion: 'ov-a', basePrice: 10_000, resellerCommission: 1_000, supplier: 'sup-1', productName: 'Bazin riche' },
  { productVersionId: 'pv-sig-b', offerVersion: 'ov-b', basePrice: 7_000, resellerCommission: 700, supplier: 'sup-1', productName: 'Sac en cuir' },
  { productVersionId: 'pv-sig-c', offerVersion: 'ov-c', basePrice: 4_000, resellerCommission: 400, supplier: 'sup-2', productName: 'Beurre de karité' },
].map((v) => ({ ...v, available: 90, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));

const mf = new Miniflare({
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
    FULFILLMENT_WRITE_SECRET: 'test-fulfillment-write-secret-sig01',
    PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
    SUPPLY_READ_SECRET: SUPPLY_SECRET,
    PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
  },
  serviceBindings: {
    OFFER: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
      if (request.method === 'POST' && path === '/fulfillment/delivery-refused') return Response.json({ ok: true, status: 'unknown_order' });
      if (request.method === 'POST' && path === '/supply-grouping') {
        if (request.headers.get('Authorization') !== `Bearer ${SUPPLY_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
        const ids = ((await request.json()) as { productVersionIds: string[] }).productVersionIds;
        const groupes = new Map<string, string[]>();
        for (const id of ids) {
          const f = SUPPLY.find((v) => v.productVersionId === id)?.supplier ?? id;
          groupes.set(f, [...(groupes.get(f) ?? []), id]);
        }
        return Response.json({ groups: [...groupes.values()] });
      }
      const single = /^\/supply-projection\/([^/]+)$/.exec(path);
      if (single) {
        const v = SUPPLY.find((x) => x.productVersionId === decodeURIComponent(single[1]!));
        if (v === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
        const { supplier: _s, ...value } = v;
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
const rk = (): string => `rk-sig-${String((seq += 1)).padStart(4, '0')}-${'s'.repeat(10)}`;

interface Shop { slug: string; resellerId: string }
let boutique: Shop | undefined;
async function shop(): Promise<Shop> {
  if (boutique !== undefined) return boutique;
  const S = await seance(mf, 'signalement');
  const B = boutiqueDe(S, 'SIG');
  const cree = await post('/storefronts', { commandId: 'cmd-create-sig', id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-sig', at: T0 }, S.bearer);
  if (cree.status !== 200) throw new Error(`seed: storefront ${cree.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const [i, v] of SUPPLY.entries()) {
    const pub = await post('/listings', { commandId: `cmd-listing-sig-${i}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id, resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion, markup: 1_000, correlationId: 'corr-sig', at: T0 }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`seed: publish ${pub.text}`);
  }
  boutique = { slug: B.shortCode.toLowerCase(), resellerId: S.accountId };
  return boutique;
}

const contact = (phone: string) => ({ phone, quartier: 'Dassasgho', repere: 'la boutique bleue' });

async function devis(pid: string, mode = 'FULL_PREPAY', panier?: string[]): Promise<{ quoteId: string; amountPaidAtCheckout: number }> {
  const s = await shop();
  const q = await post('/checkout/quote', { slug: s.slug, pid, paymentMode: mode, zoneTo: 'Ouagadougou', attributionResellerId: s.resellerId, requestKey: rk(), ...(panier !== undefined ? { panier } : {}) });
  if (q.status !== 200) throw new Error(`quote ${q.status} ${q.text}`);
  return q.json as unknown as { quoteId: string; amountPaidAtCheckout: number };
}
async function reserver(quoteId: string, holderRef: string): Promise<void> {
  const r = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${rk()}`, holderRef });
  if (r.status !== 200) throw new Error(`reserve ${r.status} ${r.text}`);
}
async function confirmer(ref: string, amount: number): Promise<void> {
  const key = await call(`/checkout/webhook/leg-key/${encodeURIComponent(ref)}?leg=checkout`, { headers: signed });
  if (key.status !== 200) throw new Error(`leg-key ${key.text}`);
  const res = await post('/checkout/webhook/payment', composeSandboxConfirmation(ref, amount, new Date().toISOString(), key.json['legKey']), signed);
  if (res.status !== 200) throw new Error(`webhook ${res.text}`);
}

/** One article alone, paid in full, confirmed. */
async function seule(phone: string, pid = 'pv-sig-c'): Promise<string> {
  const q = await devis(pid);
  const holder = `holder-${rk()}`;
  await reserver(q.quoteId, holder);
  const o = await post('/checkout/order', { quoteId: q.quoteId, holderRef: holder, commandId: `cmd-order-${rk()}`, contact: contact(phone) });
  if (o.status !== 200) throw new Error(`order ${o.status} ${o.text}`);
  const orderId = `ord-${q.quoteId}`;
  await confirmer(orderId, q.amountPaidAtCheckout);
  return orderId;
}

/** Two articles of one supplier, paid in one payment: ONE bag. */
async function sac(phone: string): Promise<{ oa: string; ob: string; packageId: string }> {
  const panier = ['pv-sig-a', 'pv-sig-b'];
  const qa = await devis('pv-sig-a', 'FULL_PREPAY', panier);
  const qb = await devis('pv-sig-b', 'FULL_PREPAY', panier);
  const holder = `holder-${rk()}`;
  await reserver(qa.quoteId, holder);
  await reserver(qb.quoteId, holder);
  const paye = await post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef: holder, commandId: `cmd-grp-${rk()}`, contact: contact(phone) });
  if (paye.status !== 200) throw new Error(`group ${paye.status} ${paye.text}`);
  const colis = paye.json['colis'] as { packageId: string; orderIds: string[] }[];
  if (colis.length !== 1) throw new Error(`one bag expected: ${paye.text}`);
  await confirmer(String(paye.json['groupId']), qa.amountPaidAtCheckout + qb.amountPaidAtCheckout);
  return { oa: `ord-${qa.quoteId}`, ob: `ord-${qb.quoteId}`, packageId: colis[0]!.packageId };
}

const seraDit = (orderId: string, payload: Record<string, unknown>) =>
  post('/fulfillment/progress', {
    name: 'delivery.refused.v1',
    envelope: { command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: T0, version: '1' },
    payload: { order_id: orderId, task_id: `task-${orderId}`, ...payload },
  }, { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` });
/** Séra recorded the parcel as refused BY THE BUYER at her door. */
async function refuseeParElle(orderId: string): Promise<void> {
  const r = await seraDit(orderId, { family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true });
  if (r.status !== 200) throw new Error(`sera refusal ${r.status} ${r.text}`);
}
/** Séra recorded a valid rejection: the seller's fault, not hers. */
async function refuseeFauteVendeur(orderId: string): Promise<void> {
  const r = await seraDit(orderId, { rejection: 'valid_rejection', fault_class: 'seller' });
  if (r.status !== 200) throw new Error(`sera refusal ${r.status} ${r.text}`);
}

const signaler = (orderId: string, reason = 'change_of_mind') =>
  post(`/checkout/dispatch/${encodeURIComponent(orderId)}/refusal`, { reason }, { 'Content-Type': 'application/json', ...cleC });
const annuler = (orderId: string, body: unknown = {}, headers: Record<string, string> = cleC) =>
  post(`/checkout/dispatch/${encodeURIComponent(orderId)}/refusal/cancel`, body, { 'Content-Type': 'application/json', ...headers });

/** Her ladder, read from its own object: the record and whether one exists. */
async function echelle(cle: string): Promise<{ known: boolean; record: Record<string, unknown> }> {
  const ns = await mf.getDurableObjectNamespace('LADDER');
  const res = await ns.get(ns.idFromName(`ladder:${cle}`)).fetch('https://do/entry');
  return (await res.json()) as { known: boolean; record: Record<string, unknown> };
}

/** The founder's rows, as his console reads them. */
async function lignes(): Promise<Record<string, Record<string, unknown>>> {
  const r = await call('/checkout/dispatch', { headers: cleC });
  expect(r.status, r.text).toBe(200);
  return Object.fromEntries((r.json['orders'] as Record<string, unknown>[]).map((o) => [String(o['orderId']), o]));
}

/* ──────────────────────────────── the walks ──────────────────────────────── */

describe('one refused bag is one fault, recorded only where Séra says the buyer refused', () => {
  it('a bag of two articles refused at her door: the first « Signaler » counts, the second answers « already noted for this bag » and counts nothing', async () => {
    const { oa, ob } = await sac('70 44 55 01');
    await refuseeParElle(oa);
    await refuseeParElle(ob);

    const premier = await signaler(oa);
    expect(premier.status, premier.text).toBe(200);
    expect(premier.json['rung']).toBe('first_fault_recorded');

    for (const reason of ['change_of_mind', 'insufficient_balance']) {
      const second = await signaler(ob, reason);
      expect(second.status, second.text).toBe(409);
      expect(second.json).toEqual({ ok: false, reason: 'already_recorded_for_package', recorded: 'change_of_mind', orderId: oa });
    }
    // The same order pressed again still replays its own first answer.
    const encore = await signaler(oa);
    expect(encore.status).toBe(200);
    expect(encore.json['replay']).toBe(true);

    const lu = await echelle('70445501');
    expect(lu.known).toBe(true);
    expect(lu.record['buyerRefusalCount'], 'ONE doorstep, ONE fault').toBe(1);
    expect(lu.record['state']).not.toBe('prepay_only');
  });

  it('an order Séra never recorded as refused by the buyer takes no fault: delivered-in-progress, or refused for the seller’s fault', async () => {
    const enRoute = await seule('70 44 55 02');
    const r1 = await signaler(enRoute);
    expect(r1.status, r1.text).toBe(422);
    expect(r1.json).toEqual({ ok: false, reason: 'not_refused_by_buyer' });

    const vendeur = await seule('70 44 55 02');
    await refuseeFauteVendeur(vendeur);
    const r2 = await signaler(vendeur);
    expect(r2.status, r2.text).toBe(422);
    expect(r2.json).toEqual({ ok: false, reason: 'not_refused_by_buyer' });

    expect((await echelle('70445502')).known, 'nothing was written on her ladder').toBe(false);
  });
});

describe('« Annuler ce signalement » — the founder takes one fault back', () => {
  it('taken back through any article of the bag: her record is recomputed without it; a second press is a replay; the bag can be signalled again', async () => {
    const { oa, ob } = await sac('70 44 55 03');
    await refuseeParElle(oa);
    await refuseeParElle(ob);
    expect((await signaler(oa)).status).toBe(200);

    const pre = await mf.dispatchFetch(`http://c/checkout/dispatch/${encodeURIComponent(ob)}/refusal/cancel`, { method: 'OPTIONS' });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('Access-Control-Allow-Methods')).toBe('POST');

    const pris = await annuler(ob);
    expect(pris.status, pris.text).toBe(200);
    expect(pris.json['ok']).toBe(true);
    expect(pris.json['cancelled']).toBe('change_of_mind');
    expect(pris.json['orderId']).toBe(oa);
    expect((pris.json['record'] as Record<string, unknown>)['buyerRefusalCount']).toBe(0);
    expect(pris.text, 'her keyed number never leaves').not.toContain('"buyerRef"');

    const encore = await annuler(oa);
    expect(encore.status, encore.text).toBe(200);
    expect(encore.json['replay']).toBe(true);
    expect(encore.json['cancelled']).toBe('change_of_mind');

    expect((await echelle('70445503')).record['buyerRefusalCount'], 'the ladder itself says zero').toBe(0);

    const nouveau = await signaler(ob, 'insufficient_balance');
    expect(nouveau.status, nouveau.text).toBe(200);
    expect(nouveau.json['rung']).toBe('first_fault_recorded');
    expect((await echelle('70445503')).record['buyerRefusalCount']).toBe(1);
  });

  it('two doorsteps put her on prepay-only; taking the first back brings her record back to one fault, with no prepay window', async () => {
    const un = await seule('70 44 55 04');
    const deux = await seule('70 44 55 04');
    await refuseeParElle(un);
    await refuseeParElle(deux);
    expect((await signaler(un)).json['rung']).toBe('first_fault_recorded');
    expect((await signaler(deux)).json['rung']).toBe('prepay_only_window');
    expect((await echelle('70445504')).record['prepayOnlyUntil']).toEqual(expect.any(String));

    const pris = await annuler(un);
    expect(pris.status, pris.text).toBe(200);
    const lu = await echelle('70445504');
    expect(lu.record['buyerRefusalCount']).toBe(1);
    expect(lu.record['prepayOnlyUntil'] ?? null, 'one fault opens no prepay window').toBeNull();
  });

  it('a fault taken back stays gone: taking back the other leaves nothing, and the same order signalled again counts afresh', async () => {
    const un = await seule('70 44 55 10');
    const deux = await seule('70 44 55 10');
    await refuseeParElle(un);
    await refuseeParElle(deux);
    expect((await signaler(un)).json['rung']).toBe('first_fault_recorded');
    expect((await signaler(deux)).json['rung']).toBe('prepay_only_window');

    expect((await annuler(un)).status).toBe(200);
    const fini = await annuler(deux);
    expect(fini.status, fini.text).toBe(200);
    expect((await echelle('70445510')).record['buyerRefusalCount'], 'both taken back: nothing stands').toBe(0);

    const encore = await signaler(un);
    expect(encore.status, encore.text).toBe(200);
    expect(encore.json['replay'], 'counted afresh, never the answer of the fault taken back').toBeUndefined();
    expect(encore.json['rung']).toBe('first_fault_recorded');
    expect((await echelle('70445510')).record['buyerRefusalCount']).toBe(1);
  });

  it('answers by name: nothing to take back, an unknown order, a smuggled field, no key', async () => {
    const rien = await seule('70 44 55 05');
    const r1 = await annuler(rien);
    expect(r1.status, r1.text).toBe(404);
    expect(r1.json).toEqual({ ok: false, reason: 'nothing_recorded' });

    const r2 = await annuler('ord-personne');
    expect(r2.status).toBe(404);
    expect(r2.json['reason']).toBe('not_found');

    const r3 = await annuler(rien, { reason: 'fraud' });
    expect(r3.status).toBe(400);
    expect(r3.json).toMatchObject({ ok: false, reason: 'unknown_field', field: 'reason' });

    for (const headers of [{}, { Authorization: 'Bearer pas-la-cle' }]) {
      expect((await annuler(rien, {}, headers)).status).toBe(401);
    }
  });
});

describe('the founder’s rows say which orders Séra recorded as refused by the buyer, their bag, and the fault standing on it', () => {
  it('a refused bag carries its bag and its one fault on both rows; an order on its way carries none; a fault taken back leaves the rows', async () => {
    const { oa, ob, packageId } = await sac('70 44 55 06');
    const enRoute = await seule('70 44 55 06');
    await refuseeParElle(oa);
    await refuseeParElle(ob);
    expect((await signaler(oa)).status).toBe(200);

    let l = await lignes();
    for (const id of [oa, ob]) {
      expect(l[id]!['refusParAcheteuse'], id).toBe(true);
      expect(l[id]!['colis']).toEqual({ packageId, orderIds: [oa, ob] });
      expect(l[id]!['signalement']).toEqual({ orderId: oa, reason: 'change_of_mind' });
    }
    expect(l[enRoute]!['refusParAcheteuse']).toBe(false);
    expect(l[enRoute]!['colis']).toBeNull();
    expect(l[enRoute]!['signalement']).toBeNull();

    expect((await annuler(oa)).status).toBe(200);
    l = await lignes();
    expect(l[oa]!['signalement']).toBeNull();
    expect(l[ob]!['signalement']).toBeNull();
  });
});

describe('one Burkina number is one buyer, with or without its trunk 0', () => {
  it('a fault under « 0 76 10 20 30 » and one under « 76 10 20 30 » are her two faults; the door then stays shut for « +226 (0) 76 10 20 30 »', async () => {
    const avecZero = await seule('0 76 10 20 30');
    const sans = await seule('76 10 20 30');
    await refuseeParElle(avecZero);
    await refuseeParElle(sans);
    expect((await signaler(avecZero)).json['rung']).toBe('first_fault_recorded');
    const deux = await signaler(sans);
    expect(deux.status, deux.text).toBe(200);
    expect(deux.json['rung'], 'the same woman: her second fault').toBe('prepay_only_window');
    expect((deux.json['record'] as Record<string, unknown>)['buyerRefusalCount']).toBe(2);

    const q = await devis('pv-sig-c', DOOR);
    const holder = `holder-${rk()}`;
    await reserver(q.quoteId, holder);
    const porte = await post('/checkout/order', { quoteId: q.quoteId, holderRef: holder, commandId: `cmd-order-${rk()}`, contact: contact('+226 (0) 76 10 20 30') });
    expect(porte.status, porte.text).toBe(422);
    expect(porte.json).toEqual({ error: 'pay_at_door_not_eligible' });
  });
});

/* ───────────── the founder's console, from the Boutik+ clone ───────────── */

const ICI = dirname(fileURLToPath(import.meta.url));
const BOUTIK = (() => {
  const brut = process.env['BOUTIK_PLUS_REPO'];
  return brut !== undefined && brut.trim() !== '' ? resolve(brut.trim()) : resolve(ICI, '../../../../boutik-plus');
})();
const PORT_CONSOLE = join(BOUTIK, 'apps/supplier-app/src/operations/dispatch-service.ts');
const absent = existsSync(PORT_CONSOLE)
  ? null
  : `pas de clone boutik-plus à ${BOUTIK} (clone boutik-plus à côté de ce dépôt ou BOUTIK_PLUS_REPO)`;
// test/bundle-voisin.ts's house rule: under CI the console half never skips.
const raisonSaut = (process.env['CI'] ?? '').trim() !== '' ? null : absent;
const titre = (t: string): string => (raisonSaut === null ? t : `${t} — SAUTÉ : ${raisonSaut}`);

/** The console's names for this rule's answers, in ONE place: what its port
 *  says for « not refused by the buyer », for « already noted for this bag »,
 *  and the method that takes a fault back. */
const CONSOLE = {
  pasRefuseeParElle: 'pas_refus_acheteuse',
  dejaNotePourCeColis: 'deja_colis',
  annuler: 'annulerSignalement',
} as const;

type Reponse = { ok: boolean; reason?: string };
interface ConsoleRefus { signalerRefus(cle: string, orderId: string, motif: string): Promise<Reponse> }
interface ConsoleLecture { listLivraisons(cle: string): Promise<{ ok: boolean; rows?: Record<string, unknown>[] }> }

let module_: { resolveRefusService: () => unknown; resolveDispatchService: () => unknown } | undefined;
/** The console's own source, bundled as it stands in its clone, imported unchanged. */
function consoleBoutik(): { refus: ConsoleRefus & Record<string, unknown>; lecture: ConsoleLecture } {
  if (absent !== null) throw new Error(absent);
  if (module_ === undefined) {
    const out = join(mkdtempSync(join(tmpdir(), 'console-signalement-')), 'dispatch-service.cjs');
    buildSync({ entryPoints: [PORT_CONSOLE], bundle: true, format: 'cjs', platform: 'node', outfile: out, logLevel: 'silent' });
    module_ = createRequire(import.meta.url)(out) as typeof module_;
  }
  const refus = module_!.resolveRefusService() as (ConsoleRefus & Record<string, unknown>) | null;
  const lecture = module_!.resolveDispatchService() as ConsoleLecture | null;
  if (refus === null || lecture === null) throw new Error('the console resolved no port');
  return { refus, lecture };
}

/** The console's rows for these orders, as its own reader keeps them. */
async function lignesConsole(ids: string[]): Promise<Record<string, Record<string, unknown> | undefined>> {
  const lu = await consoleBoutik().lecture.listLivraisons(OPS_SECRET);
  expect(lu.ok, JSON.stringify(lu)).toBe(true);
  return Object.fromEntries(ids.map((id) => [id, (lu.rows ?? []).find((r) => r['orderId'] === id)]));
}

describe('the founder’s console keeps the rule: one fault per refused bag, only where Séra says the buyer refused, and taken back from his screen', () => {
  const avant = globalThis.fetch;
  beforeAll(() => {
    process.env['EXPO_PUBLIC_SHOP_CHECKOUT_BASE'] = 'http://shop.test';
    (globalThis as { fetch: unknown }).fetch = async (url: string, init?: RequestInit) => {
      const { signal: _signal, ...rest } = init ?? {};
      const res = await mf.dispatchFetch(url, rest as never);
      const text = await res.text();
      return new Response(text, { status: res.status, headers: res.headers as unknown as HeadersInit });
    };
  });
  afterAll(() => {
    globalThis.fetch = avant;
  });

  it.skipIf(raisonSaut !== null)(titre('« Signaler » on an order Séra recorded as the seller’s fault: the console says so by name, and her ladder stays empty'), async () => {
    const vendeur = await seule('70 44 55 07');
    await refuseeFauteVendeur(vendeur);

    const r = await consoleBoutik().refus.signalerRefus(OPS_SECRET, vendeur, 'change_of_mind');
    expect(r, 'not « no usable number »: she has one').toEqual({ ok: false, reason: CONSOLE.pasRefuseeParElle });
    expect((await echelle('70445507')).known, 'nothing was written on her ladder').toBe(false);
  }, 60_000);

  it.skipIf(raisonSaut !== null)(titre('one bag refused at her door: the second « Signaler » from the console is « already noted for this bag », and both rows show the bag and its one fault'), async () => {
    const { oa, ob, packageId } = await sac('70 44 55 08');
    await refuseeParElle(oa);
    await refuseeParElle(ob);
    const { refus } = consoleBoutik();

    expect(await refus.signalerRefus(OPS_SECRET, oa, 'change_of_mind')).toEqual({ ok: true });
    expect(await refus.signalerRefus(OPS_SECRET, ob, 'insufficient_balance')).toEqual({ ok: false, reason: CONSOLE.dejaNotePourCeColis });
    expect((await echelle('70445508')).record['buyerRefusalCount'], 'ONE doorstep, ONE fault').toBe(1);

    const l = await lignesConsole([oa, ob]);
    for (const id of [oa, ob]) {
      expect(l[id], `${id} is on his screen`).toBeDefined();
      expect(l[id]!['refusParAcheteuse'], id).toBe(true);
      expect(l[id]!['colis'], id).toEqual({ packageId, orderIds: [oa, ob] });
      expect(l[id]!['signalement'], id).toEqual({ orderId: oa, reason: 'change_of_mind' });
    }
  }, 60_000);

  it.skipIf(raisonSaut !== null)(titre('« Annuler ce signalement » from the console: her ladder says zero, his rows carry no fault, and a second press changes nothing'), async () => {
    const { oa, ob } = await sac('70 44 55 09');
    await refuseeParElle(oa);
    await refuseeParElle(ob);
    const { refus } = consoleBoutik();
    expect(await refus.signalerRefus(OPS_SECRET, oa, 'change_of_mind')).toEqual({ ok: true });

    const annuler_ = refus[CONSOLE.annuler];
    expect(typeof annuler_, `the console's port has « ${CONSOLE.annuler} »`).toBe('function');
    const prendre = annuler_ as (cle: string, orderId: string) => Promise<Reponse>;
    expect(await prendre(OPS_SECRET, ob)).toEqual({ ok: true });
    expect(await prendre(OPS_SECRET, ob), 'a second press is the same answer').toEqual({ ok: true });
    expect((await echelle('70445509')).record['buyerRefusalCount'], 'the ladder itself says zero').toBe(0);

    // The console's port drops a fault that is not there (Shop+ sends null, the
    // port leaves the field out), and his screen reads a missing one as none.
    const l = await lignesConsole([oa, ob]);
    for (const id of [oa, ob]) {
      expect(l[id], `${id} is on his screen`).toBeDefined();
      expect(l[id]!['refusParAcheteuse'], id).toBe(true);
      expect(l[id]!['signalement'], id).toBeUndefined();
    }
  }, 60_000);
});
