import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, cleC, seance, boutiqueDe } from './seance';
import { offerDouble, type PorteBoutik } from './regle-helpers';
import { ecrire, effacer, fichierDe, valeur } from './registre-stockage';
import { JOUR, sansCleNiAlarme, vieillir } from './vieillir';

/**
 * ═══ EVERY COPY OF HER PRIVATE DATA IS REACHED BY THE ERASE MEANT FOR IT ═══
 *
 * Her phone, her place and her voice note leave an order 30 days after it
 * ends (ADRESSE-30-JOURS). Here, the roads around that rule:
 *   · « Payer » again on the same order with the same note keeps the one
 *     recording already kept: nothing is uploaded twice, so no recording is
 *     left that no order knows (one article, and her panier's one payment);
 *   · an order that ends unpaid keeps its own note until its own erase;
 *   · the end of an order is read on the Worker's own clock: a time written
 *     by Séra or the provider later than it cannot push her erase away;
 *   · the number a pay-at-door attempt is tried with, kept (as a fingerprint)
 *     by an order that is never born, leaves with the quote's own erase — and
 *     one an older release kept with no end of its own takes the quote's end
 *     the next time the quote is used;
 *   · the founder recording a doorstep refusal is answered with the rung,
 *     never with her number;
 *   · an order that ended while an older release ran is still woken by the
 *     walk once a newer release runs.
 *
 * The real combined Worker under Miniflare, persisted to disk. Time moves by
 * aging the stopped world (`vieillir`). Boutik+ is its certified double;
 * Boutik+ media is a double of its private voice doors (who may call it is
 * who binds it). Every outcome is asked of the order's own store.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const T0 = '2026-12-08T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-p41-0002';
const SERA_SECRET = 'test-progress-sera-secret-p41-0002';
const SUPPLY_SECRET = 'test-supply-read-secret-p41-0002';
const MEDIA_KEY = 'test-media-write-key-p41-0002';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const LIMITE = 120_000;
const DOOR = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

/* The order's stored keys this suite reads. */
const CONTACT = 'buyer-contact';
const NOTE = 'note-vocale-a-effacer';
const PORTE = 'porte-telephone';
const FIN = 'adresse-fin';
const PORTE_FIN = 'porte-telephone-fin';
const MARCHE = 'reveil-adresses';

const SUPPLY = [
  { productVersionId: 'pv-ce-1', offerVersion: 'ov-ce-1', basePrice: 10_000, resellerCommission: 1_000 },
  { productVersionId: 'pv-ce-2', offerVersion: 'ov-ce-2', basePrice: 7_000, resellerCommission: 700 },
].map((v) => ({ ...v, available: 40, productName: 'Pagne tissé', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));

const webm = (octet: number): string => {
  const b = new Uint8Array(180).fill(octet);
  b[0] = 0x1a; b[1] = 0x45; b[2] = 0xdf; b[3] = 0xa3;
  return Buffer.from(b).toString('base64');
};
const NOTE_A = webm(0x42);
const contact = (phone: string, note?: string) => ({ phone, quartier: 'Secteur 99', repere: 'Portail bleu', ...(note !== undefined ? { audioB64: note } : {}) });

/* ─────────────────────────── the far sides ─────────────────────────── */

const porte: PorteBoutik = { supplier: false, refusals: 0, stock: new Map(SUPPLY.map((v) => [v.productVersionId, 40])) };
function boutik() {
  const portes = offerDouble(porte);
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === '/supply-grouping') {
      if (request.headers.get('Authorization') !== `Bearer ${SUPPLY_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
      const ids = ((await request.json().catch(() => null)) as { productVersionIds?: unknown } | null)?.productVersionIds;
      if (!Array.isArray(ids) || ids.length < 2) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      return Response.json({ groups: [ids] });
    }
    if (request.method === 'POST' && (path === '/fulfillment/delivered' || path === '/fulfillment/delivery-refused')) {
      return Response.json({ ok: true, status: 'delivered' });
    }
    const single = /^\/supply-projection\/([^/]+)$/.exec(path);
    if (single) {
      const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
      if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
      return Response.json({ version: 1, asOf: new Date().toISOString(), value });
    }
    return portes(request);
  };
}

/** Every recording Boutik+ media kept, in order, and whether its call carried the public door's write key. */
const depots: { ref: string; cleEcrite: boolean }[] = [];
const effaces: string[] = [];
/** Boutik+ media's private `AudioDepot` entrypoint: POST /media/audio, no key, the public door's own 201. */
async function depot(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method !== 'POST' || path !== '/media/audio') return Response.json({ error: 'not_found' }, { status: 404 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  const isWebm = bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  if (!isWebm) return Response.json({ error: 'rejected', reason: 'unsupported_type' }, { status: 400 });
  const ref = `media/${crypto.randomUUID()}`;
  depots.push({ ref, cleEcrite: request.headers.has('X-Write-Key') });
  return Response.json({ ref, contentType: 'audio/webm', durationSeconds: null, byteLength: bytes.length }, { status: 201 });
}
/** Boutik+ media's private `AudioEffacement` entrypoint: POST {ref}, answered `efface`. */
async function effacement(request: Request): Promise<Response> {
  if (request.method !== 'POST') return Response.json({ error: 'not_found' }, { status: 404 });
  const ref = ((await request.json().catch(() => null)) as { ref?: unknown } | null)?.ref;
  if (typeof ref !== 'string') return Response.json({ error: 'malformed', param: 'ref' }, { status: 400 });
  effaces.push(ref);
  return Response.json({ status: 'efface', ref });
}

/* ─────────────────────────── the world ─────────────────────────── */

const persist = mkdtempSync(join(tmpdir(), 'copies-effacees-'));
let mf!: Miniflare;
function monter(): void {
  mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
      DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
      PAYMENT_GROUP: 'PaymentGroupDO', DLQ: 'DeadLetterDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      SERA_PROGRESS_SECRET: SERA_SECRET,
      SUPPLY_READ_SECRET: SUPPLY_SECRET,
      // Still set on the deployed Worker until it is removed: present here so
      // the test proves it is never sent, not merely absent.
      MEDIA_WRITE_KEY: MEDIA_KEY,
    },
    serviceBindings: { OFFER: boutik(), MEDIA: depot, MEDIA_EFFACEMENT: effacement },
  });
}
monter();
async function arreter(): Promise<void> {
  await mf.dispose();
}
afterAll(async () => {
  await mf.dispose().catch(() => undefined);
  rmSync(persist, { recursive: true, force: true });
});

const lire = (t: string): Record<string, unknown> => {
  try { return JSON.parse(t) as Record<string, unknown>; } catch { return {}; }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function call(path: string, init: RequestInit = {}) {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, text, json: lire(text) };
}
const post = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  call(path, { method: 'POST', headers, body: JSON.stringify(body) });
async function ordre(orderId: string, path: string) {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const r = await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`);
  return lire(await r.text());
}
const hexDe = async (orderId: string): Promise<string> => (await mf.getDurableObjectNamespace('ORDER')).idFromName(orderId).toString();
const magasin = (hex: string, cle: string) => valeur<Record<string, unknown>>(fichierDe(persist, 'OrderDO', hex), cle);

let shop!: { slug: string; resellerId: string };
let cle = 0;
async function devis(pid: string, mode = 'FULL_PREPAY', panier?: string[]) {
  const q = await post('/checkout/quote', {
    slug: shop.slug, pid, paymentMode: mode, zoneTo: 'Ouagadougou', attributionResellerId: shop.resellerId,
    requestKey: `rk-ce-${String((cle += 1)).padStart(4, '0')}-${'c'.repeat(12)}`, ...(panier !== undefined ? { panier } : {}),
  });
  if (typeof q.json['quoteId'] !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
  return q.json as { quoteId: string; amountPaidAtCheckout: number };
}
async function reserver(quoteId: string, holderRef: string, commandId: string) {
  const r = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId, holderRef });
  if (r.status !== 200) throw new Error(`setup: reserve ${r.status} ${r.text}`);
}
const confirmation = (orderId: string, legKey: string, amount: number) => ({
  name: 'payment.checkout_leg_confirmed.v1',
  envelope: { command_id: `whk-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1, actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1' },
  payload: { provider: 'sandbox-provider', payment_attempt_id: legKey, collectRef: `collect-${orderId}`, amount, fee: 0, status: 'held', order_id: orderId, redelivery: false },
});
const valide = (orderId: string, serverTime: string) => ({
  name: 'delivery.validated.v1',
  envelope: { command_id: `eligibility-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime, version: '1' },
  payload: { order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`, result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-ce-001' },
});
/** Séra recorded the parcel refused BY THE BUYER at her door: a fault is recorded only on such an order. */
const refuseeParElle = (orderId: string) => ({
  name: 'delivery.refused.v1',
  envelope: { command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1' },
  payload: { order_id: orderId, task_id: `task-${orderId}`, family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true },
});

/** What the suite carries from one step to the next. */
const vu: Record<string, string> = {};

describe('every copy of her private data is reached by its erase', () => {
  it('setup: one shop, two articles', async () => {
    const S = await seance(mf, 'ce');
    const B = boutiqueDe(S, 'COPIES');
    const created = await post('/storefronts', {
      commandId: 'cmd-create-ce', id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
      name: 'Boutique de Rasmata', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-ce', at: T0,
    }, S.bearer);
    expect(created.status, created.text).toBe(200);
    await post(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-ce' }, S.bearer);
    for (const v of SUPPLY) {
      const pub = await post('/listings', {
        commandId: `cmd-listing-ce-${v.productVersionId}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id,
        resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion, markup: 1_000, correlationId: 'corr-ce', at: T0,
      }, S.bearer);
      expect(pub.json['status'], pub.text).toBe('published');
    }
    shop = { slug: B.slug, resellerId: S.accountId };
  }, LIMITE);

  it('« Payer » again on the same order with the same note: one recording kept, and the order holds that one', async () => {
    const q = await devis('pv-ce-1');
    const holderRef = 'holder-ce-retry';
    porte.stock!.set('pv-ce-1', 0);
    await reserver(q.quoteId, holderRef, 'cmd-rsv-ce-retry-1');
    const premiere = await post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ce-retry-1', contact: contact('70 31 00 01', NOTE_A) });
    const orderId = `ord-${q.quoteId}`;
    expect((await ordre(orderId, '/entry/audit'))['state'], premiere.text).toBe('payment_failed');
    porte.stock!.set('pv-ce-1', 40);
    const avant = depots.length;
    await reserver(q.quoteId, holderRef, 'cmd-rsv-ce-retry-2');
    const encore = await post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ce-retry-2', contact: contact('70 31 00 01', NOTE_A) });
    expect(encore.status, encore.text).toBe(200);
    expect((await ordre(orderId, '/entry/audit'))['state']).toBe('payment_pending');
    vu['retry'] = orderId;
    vu['retryRef'] = depots[avant - 1]!.ref;
    expect({ deposees: depots.length - avant + 1 }, 'one recording for the order, whatever the number of tries').toEqual({ deposees: 1 });
  }, LIMITE);

  it('« Payer » again on the same panier with the same note: one recording kept for the whole panier', async () => {
    const panier = ['pv-ce-1', 'pv-ce-2'];
    const [qa, qb] = [await devis('pv-ce-1', 'FULL_PREPAY', panier), await devis('pv-ce-2', 'FULL_PREPAY', panier)];
    const holderRef = 'holder-ce-panier';
    porte.stock!.set('pv-ce-2', 0);
    for (const q of [qa, qb]) await reserver(q.quoteId, holderRef, `cmd-rsv-ce-panier-${q.quoteId}-1`);
    const avant = depots.length;
    const premiere = await post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: 'cmd-grp-ce-1', contact: contact('70 31 00 02', NOTE_A) });
    expect(premiere.status, premiere.text).not.toBe(200);
    porte.stock!.set('pv-ce-2', 40);
    for (const q of [qa, qb]) await reserver(q.quoteId, holderRef, `cmd-rsv-ce-panier-${q.quoteId}-2`);
    const encore = await post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: 'cmd-grp-ce-2', contact: contact('70 31 00 02', NOTE_A) });
    expect(encore.status, encore.text).toBe(200);
    vu['panierA'] = `ord-${qa.quoteId}`;
    vu['panierB'] = `ord-${qb.quoteId}`;
    vu['panierRef'] = depots[avant]!.ref;
    expect({ deposees: depots.length - avant }, 'one recording for the panier, whatever the number of tries').toEqual({ deposees: 1 });
  }, LIMITE);

  it('her note reaches Boutik+ media through its private door: no upload carries the public door\'s write key', async () => {
    expect(depots.length).toBeGreaterThan(0);
    expect(depots.map((d) => d.cleEcrite)).toEqual(depots.map(() => false));
  });

  it('an order that ends unpaid keeps its own note (a fact for the erase below)', async () => {
    const q = await devis('pv-ce-1');
    const holderRef = 'holder-ce-echec';
    porte.stock!.set('pv-ce-1', 0);
    await reserver(q.quoteId, holderRef, 'cmd-rsv-ce-echec');
    const avant = depots.length;
    await post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ce-echec', contact: contact('70 31 00 03', NOTE_A) });
    porte.stock!.set('pv-ce-1', 40);
    const orderId = `ord-${q.quoteId}`;
    expect((await ordre(orderId, '/entry/audit'))['state']).toBe('payment_failed');
    expect(depots.length - avant).toBe(1);
    vu['echec'] = orderId;
    vu['echecRef'] = depots[avant]!.ref;
  }, LIMITE);

  it('an order delivered with a delivery time far in the future (a fact for the erase below)', async () => {
    const q = await devis('pv-ce-1');
    const holderRef = 'holder-ce-futur';
    await reserver(q.quoteId, holderRef, 'cmd-rsv-ce-futur');
    expect((await post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ce-futur', contact: contact('70 31 00 04') })).status).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    const legKey = ((await ordre(orderId, '/entry/audit'))['legKeys'] as Record<string, string>)['checkout']!;
    expect((await post('/checkout/webhook/payment', confirmation(orderId, legKey, q.amountPaidAtCheckout), signe)).status).toBe(200);
    const livre = await post('/fulfillment/progress', valide(orderId, '2099-01-01T00:00:00.000Z'), { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` });
    expect(livre.status, livre.text).toBe(200);
    vu['futur'] = orderId;
  }, LIMITE);

  it('the founder records a doorstep refusal: the answer names the rung, never her number — first time or again', async () => {
    const phone = '70 31 00 05';
    const ordres: string[] = [];
    for (const n of ['a', 'b']) {
      const q = await devis('pv-ce-2');
      const holderRef = `holder-ce-refus-${n}`;
      await reserver(q.quoteId, holderRef, `cmd-rsv-ce-refus-${n}`);
      expect((await post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: `cmd-order-ce-refus-${n}`, contact: contact(phone) })).status).toBe(200);
      ordres.push(`ord-${q.quoteId}`);
    }
    vu['refusPhone'] = phone;
    const chiffres = phone.replace(/\D/g, '');
    const corps: string[] = [];
    for (const orderId of ordres) expect((await post('/fulfillment/progress', refuseeParElle(orderId), { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` })).status).toBe(200);
    for (const orderId of [ordres[0]!, ordres[0]!, ordres[1]!]) {
      const r = await post(`/checkout/dispatch/${encodeURIComponent(orderId)}/refusal`, { reason: 'change_of_mind' }, { 'Content-Type': 'application/json', ...cleC });
      expect(r.status, r.text).toBe(200);
      corps.push(r.text);
    }
    expect(corps.map((t) => ({ sansNumero: !t.replace(/\D/g, '').includes(chiffres.slice(-8)), sansRef: !('buyerRef' in ((lire(t)['record'] as object | undefined) ?? {})) }))).toEqual([
      { sansNumero: true, sansRef: true },
      { sansNumero: true, sansRef: true },
      { sansNumero: true, sansRef: true },
    ]);
  }, LIMITE);

  it('a pay-at-door attempt the ladder turns away: the order is never born, and the quote keeps her number\'s fingerprint (a fact for the erase below)', async () => {
    const q = await devis('pv-ce-2', DOOR);
    const holderRef = 'holder-ce-porte';
    await reserver(q.quoteId, holderRef, 'cmd-rsv-ce-porte');
    const refus = await post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ce-porte', contact: contact(vu['refusPhone']!) });
    expect(`${refus.status} ${String(refus.json['error'] ?? refus.json['reason'])}`, refus.text).toMatch(/^4\d\d pay_at_door_not_eligible$/);
    const orderId = `ord-${q.quoteId}`;
    expect((await ordre(orderId, '/entry/audit'))['exists']).toBe(false);
    vu['nonNee'] = orderId;
  }, LIMITE);

  it('another pay-at-door attempt the ladder turns away (a fact for the erase below: an older release will have kept it)', async () => {
    const q = await devis('pv-ce-2', DOOR);
    const holderRef = 'holder-ce-porte-ancienne';
    await reserver(q.quoteId, holderRef, 'cmd-rsv-ce-porte-ancienne-1');
    const refus = await post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ce-porte-ancienne-1', contact: contact(vu['refusPhone']!) });
    expect(`${refus.status} ${String(refus.json['error'] ?? refus.json['reason'])}`, refus.text).toMatch(/^4\d\d pay_at_door_not_eligible$/);
    vu['nonNeeAncienne'] = `ord-${q.quoteId}`;
    vu['nonNeeAncienneQuote'] = q.quoteId;
  }, LIMITE);

  it('an order that ended while an older release ran (a fact for the walk below)', async () => {
    const q = await devis('pv-ce-1');
    const holderRef = 'holder-ce-ancienne';
    await reserver(q.quoteId, holderRef, 'cmd-rsv-ce-ancienne');
    expect((await post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-ce-ancienne', contact: contact('70 31 00 06') })).status).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    const legKey = ((await ordre(orderId, '/entry/audit'))['legKeys'] as Record<string, string>)['checkout']!;
    expect((await post('/checkout/webhook/payment', confirmation(orderId, legKey, q.amountPaidAtCheckout), signe)).status).toBe(200);
    expect((await post('/fulfillment/progress', valide(orderId, new Date().toISOString()), { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` })).status).toBe(200);
    // The founder's console reads the index: its walk runs to the end of the book.
    expect((await call('/checkout/dispatch?limit=40', { headers: cleC })).status).toBe(200);
    await sleep(3_000);
    vu['ancienne'] = orderId;
    vu['index'] = (await mf.getDurableObjectNamespace('DISPATCH')).idFromName('dispatch-orders').toString();
  }, LIMITE);

  it('31 days on: each copy is gone from where it was kept', async () => {
    const hex = Object.fromEntries(await Promise.all(['retry', 'panierA', 'panierB', 'echec', 'futur', 'nonNee', 'nonNeeAncienne', 'ancienne'].map(async (k) => [k, await hexDe(vu[k]!)])));
    await arreter();
    // The older release: it never armed this order's erase, and its walk reached the end of the book.
    sansCleNiAlarme(fichierDe(persist, 'OrderDO', hex['ancienne']!), FIN);
    // The older release kept her number's fingerprint with no end of its own, and armed no erase.
    sansCleNiAlarme(fichierDe(persist, 'OrderDO', hex['nonNeeAncienne']!), PORTE_FIN);
    const marche = valeur<Record<string, unknown>>(fichierDe(persist, 'DispatchIndexDO', vu['index']!), MARCHE);
    expect(marche?.['fin'], 'the walk had reached the end of the book').toEqual(expect.any(String));
    ecrire(fichierDe(persist, 'DispatchIndexDO', vu['index']!), [[MARCHE, { lignes: Number(marche!['lignes']), passages: Number(marche!['passages']), fin: marche!['fin'] }]]);
    effacer(fichierDe(persist, 'DispatchIndexDO', vu['index']!), ['reveil-adresses-version']);
    expect(valeur(fichierDe(persist, 'OrderDO', hex['nonNee']!), PORTE), 'her number\'s fingerprint is kept before its time').toEqual(expect.any(String));

    // A newer release starts: the founder opens his console.
    monter();
    expect((await call('/checkout/dispatch?limit=40', { headers: cleC })).status).toBe(200);
    // Her quote is used again (its slot still hers): the ladder turns it away again, and the fingerprint takes the quote's end.
    const encore = await post('/checkout/order', { quoteId: vu['nonNeeAncienneQuote'], holderRef: 'holder-ce-porte-ancienne', commandId: 'cmd-order-ce-porte-ancienne-2', contact: contact(vu['refusPhone']!) });
    expect(`${encore.status} ${String(encore.json['error'] ?? encore.json['reason'])}`, encore.text).toMatch(/^4\d\d pay_at_door_not_eligible$/);
    await sleep(3_000);
    await arreter();
    expect(valeur(fichierDe(persist, 'OrderDO', hex['nonNeeAncienne']!), PORTE_FIN), 'used again, the fingerprint took its quote\'s end').toEqual(expect.any(String));

    vieillir(persist, 31 * JOUR);
    monter();
    // Each object is woken (a request loads it; its own alarm, now due, runs).
    for (const k of ['echec', 'futur', 'nonNee', 'nonNeeAncienne', 'ancienne']) await ordre(vu[k]!, '/entry/audit');
    await sleep(4_000);
    await arreter();

    // Each copy is its own check, so one copy left behind never hides another.
    expect.soft({
      retry: magasin(hex['retry']!, CONTACT)?.['audioRef'],
      panier: [magasin(hex['panierA']!, CONTACT)?.['audioRef'], magasin(hex['panierB']!, CONTACT)?.['audioRef']],
    }, 'the orders hold the one recording that was kept').toEqual({ retry: vu['retryRef'], panier: [vu['panierRef'], vu['panierRef']] });
    expect.soft(
      [magasin(hex['echec']!, CONTACT), magasin(hex['echec']!, NOTE)?.['ref'], effaces.includes(vu['echecRef']!)],
      'the order that ended unpaid: her address, then her note, erased',
    ).toEqual([{ quartier: 'Secteur 99' }, vu['echecRef'], true]);
    expect.soft(magasin(hex['futur']!, CONTACT), 'the order delivered « in the future »: her address erased').toEqual({ quartier: 'Secteur 99' });
    expect.soft(valeur(fichierDe(persist, 'OrderDO', hex['nonNee']!), PORTE) ?? null, 'the order never born: her number\'s fingerprint erased').toBeNull();
    expect.soft(valeur(fichierDe(persist, 'OrderDO', hex['nonNeeAncienne']!), PORTE) ?? null, 'the order never born, kept by an older release: her number\'s fingerprint erased').toBeNull();
    expect.soft(magasin(hex['ancienne']!, CONTACT), 'the order that ended under an older release: her address erased').toEqual({ quartier: 'Secteur 99' });
    monter();
  }, LIMITE);
});
