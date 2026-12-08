import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { afterAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, cleC, seance, boutiqueDe } from './seance';
import { offerDouble, type PorteBoutik } from './regle-helpers';
import { fichierDe, valeur } from './registre-stockage';

/**
 * ═══ A PAYMENT THE PROVIDER ACCEPTED ENDS BY ITSELF AT THE USUAL TIME ═══
 *
 * Founder choice 15: « An accepted-then-failed payment ends by itself after
 * the usual waiting time, with the reason that already exists (« the
 * confirmation never arrived »). Her items are freed and she can pay again. A
 * late confirmation is refunded by the road that already exists. » The usual
 * time is the stuck watch's own (`STUCK_SAGA_TTL_MS`, 15 minutes unset),
 * lowered here for the test.
 *
 *   · one article at checkout, and her panier's one payment: the attempt
 *     ends with « the confirmation never arrived », her slot and the
 *     supplier's unit are given back, « Payer » makes a new attempt, and a
 *     confirmation that comes after never pays the order — it is refunded;
 *   · a package's door payment, accepted or cut off while the provider was
 *     asked: it is watched from before the provider is asked, each article
 *     carries it on the founder's « À vérifier », and past the usual time her
 *     « Payer » asks the provider again under the same key;
 *   · one article's door payment cut off while the provider was asked: it is
 *     watched like one the provider accepted.
 *
 * The real combined Worker under Miniflare, persisted to disk so a process
 * death is a real one; Boutik+ is its certified double (`offerDouble`).
 * Every outcome is asked of the order's own store or the founder's row.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const T0 = '2026-12-08T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-p41-0001';
const ARM_SECRET = 'test-shop-arm-secret-p41-0001';
const SUPPLY_SECRET = 'test-supply-read-secret-p41-0001';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const TTL = 1_500;
const LIMITE = 90_000;
const CONTACT = { phone: '70 21 43 65', quartier: 'Gounghin', repere: 'le kiosque vert' };
type Mode = 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
const PORTE: Mode = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

const SUPPLY = [
  { productVersionId: 'pv-af-1', offerVersion: 'ov-af-1', basePrice: 10_000, resellerCommission: 1_000 },
  { productVersionId: 'pv-af-2', offerVersion: 'ov-af-2', basePrice: 7_000, resellerCommission: 700 },
].map((v) => ({ ...v, available: 40, productName: 'Pagne tissé', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));

function boutik(porte: PorteBoutik) {
  const portes = offerDouble(porte);
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === '/supply-grouping') {
      if (request.headers.get('Authorization') !== `Bearer ${SUPPLY_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
      const ids = ((await request.json().catch(() => null)) as { productVersionIds?: unknown } | null)?.productVersionIds;
      if (!Array.isArray(ids) || ids.length < 2) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      return Response.json({ groups: [ids] });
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

const dossiers: string[] = [];
const ouverts = new Set<Miniflare>();
afterAll(async () => {
  for (const mf of ouverts) await mf.dispose().catch(() => undefined);
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

const lire = (t: string): Record<string, unknown> => {
  try { return JSON.parse(t) as Record<string, unknown>; } catch { return {}; }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Audit {
  state: string;
  attempts: { attemptId: string; outcome: string }[];
  doorAttempts: { attemptId: string; outcome: string }[];
  legKeys: Record<string, string>;
  release: { status: string; reservationId?: string } | null;
  holdRelease: { status: string; reservationId: string } | null;
  remboursement: { decision: string; lignes: unknown[] } | null;
  escrow: { paymentLegs: unknown[] } | null;
  reconAlerts: { name: string; payload: Record<string, unknown> }[];
}

function monde(etiquette: string, extra: Record<string, string> = {}) {
  const persist = mkdtempSync(join(tmpdir(), `paiement-accepte-finit-${etiquette}-`));
  dossiers.push(persist);
  const porte: PorteBoutik = { supplier: false, refusals: 0, stock: new Map(SUPPLY.map((v) => [v.productVersionId, 40])) };
  const construire = (plus: Record<string, string> = {}) => {
    const mf = new Miniflare({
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
        SHOP_ARM_SECRET: ARM_SECRET,
        SUPPLY_READ_SECRET: SUPPLY_SECRET,
        STUCK_SAGA_TTL_MS: String(TTL),
        ...extra,
        ...plus,
      },
      serviceBindings: {
        OFFER: boutik(porte),
        CUSTODY: async () => Response.json({ ok: true, duplicate: false, status: 'armed', kind: ['buyer', 'drop', 'code'].join('_') }),
      },
      // Séra's intake, for a world that names it (SERA_INTAKE_BASE): it takes the fact, as Séra does.
      outboundService: async (request: Request) =>
        new URL(request.url).hostname === 'sera.test' ? Response.json({ ok: true }) : new Response(null, { status: 502 }),
    });
    ouverts.add(mf);
    return mf;
  };
  let mf = construire();
  const w = {
    porte,
    persist,
    get mf() { return mf; },
    /** A process death and a fresh start on the same disk. */
    async relancer(plus: Record<string, string> = {}) {
      await mf.dispose().catch(() => undefined);
      ouverts.delete(mf);
      mf = construire(plus);
    },
    async arreter() {
      await mf.dispose().catch(() => undefined);
      ouverts.delete(mf);
    },
    async call(path: string, init: RequestInit = {}) {
      const res = await mf.dispatchFetch(`http://c${path}`, init);
      const text = await res.text();
      return { status: res.status, text, json: lire(text) };
    },
    post(path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) {
      return w.call(path, { method: 'POST', headers, body: JSON.stringify(body) });
    },
    async audit(orderId: string): Promise<Audit> {
      const ns = await mf.getDurableObjectNamespace('ORDER');
      return (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as Audit;
    },
    async groupe(groupId: string): Promise<Record<string, unknown>> {
      const ns = await mf.getDurableObjectNamespace('PAYMENT_GROUP');
      return lire(await (await ns.get(ns.idFromName(groupId)).fetch('https://do/entry/retours')).text());
    },
    async idHex(classe: 'ORDER' | 'PAYMENT_GROUP', nom: string): Promise<string> {
      const ns = await mf.getDurableObjectNamespace(classe);
      return ns.idFromName(nom).toString();
    },
    async jusqua(orderId: string, ok: (a: Audit) => boolean, ms: number): Promise<Audit> {
      const fin = Date.now() + ms;
      let a = await w.audit(orderId);
      while (!ok(a) && Date.now() < fin) {
        await sleep(100);
        a = await w.audit(orderId);
      }
      return a;
    },
    async aVerifier(orderId: string): Promise<string[]> {
      let cursor: string | undefined;
      for (;;) {
        const body = (await w.call(`/checkout/dispatch?limit=40${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`, { headers: cleC })).json;
        const r = ((body['orders'] as { orderId?: string; aVerifier?: { elements: { classe: string }[] } | null }[]) ?? []).find((x) => x.orderId === orderId);
        if (r !== undefined) return (r.aVerifier?.elements ?? []).map((e) => e.classe);
        if (typeof body['next'] !== 'string') return [];
        cursor = body['next'];
      }
    },
    async boutique(n: string) {
      const S = await seance(mf, `af${n}`);
      const B = boutiqueDe(S, 'FINIT');
      const created = await w.post('/storefronts', {
        commandId: `cmd-create-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
        name: 'Boutique de Salimata', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-af-${n}`, at: T0,
      }, S.bearer);
      if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
      await w.post(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
      for (const v of SUPPLY) {
        const pub = await w.post('/listings', {
          commandId: `cmd-listing-${n}-${v.productVersionId}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id,
          resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion,
          markup: 1_000, correlationId: `corr-af-${n}`, at: T0,
        }, S.bearer);
        if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
      }
      return { slug: B.slug, resellerId: S.accountId };
    },
    async devis(shop: { slug: string; resellerId: string }, pid: string, mode: Mode, cle: string, panier?: string[]) {
      const q = await w.post('/checkout/quote', {
        slug: shop.slug, pid, paymentMode: mode, zoneTo: 'Ouagadougou', attributionResellerId: shop.resellerId,
        requestKey: `rk-af-${cle}-${'q'.repeat(12)}`, ...(panier !== undefined ? { panier } : {}),
      });
      if (typeof q.json['quoteId'] !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
      return q.json as { quoteId: string; amountPaidAtCheckout: number };
    },
    async reserver(quoteId: string, holderRef: string, commandId: string) {
      const r = await w.post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId, holderRef });
      if (r.status !== 200) throw new Error(`setup: reserve ${r.status} ${r.text}`);
    },
    webhook: (event: unknown) => w.post('/checkout/webhook/payment', event, signe),
  };
  return w;
}

/** The certified mock's own checkout confirmation for a charge under `key`. */
function confirmation(orderId: string, key: string, amount: number) {
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({ orderId, paymentAttemptId: key, amount, correlationId: `corr-${orderId}`, requestedAtIso: T0, legType: 'checkout' });
  return provider.webhookDeliveryPlan()[0]!.event;
}

/** The order's input log, asked of its own store on a stopped world. */
function journalDe(persist: string, hex: string): { kind: string; reason?: string }[] {
  return valeur<{ kind: string; reason?: string }[]>(fichierDe(persist, 'OrderDO', hex), 'order-input-log') ?? [];
}

/* ───────────────────────────── at checkout ───────────────────────────── */

describe('a checkout payment the provider accepted and never confirmed', () => {
  it('one article: at the usual time the attempt ends with « the confirmation never arrived », her slot and unit go back, and « Payer » makes a new attempt', async () => {
    const w = monde('seul');
    const shop = await w.boutique('0101');
    const q = await w.devis(shop, 'pv-af-1', 'FULL_PREPAY', '0101');
    const holderRef = 'holder-af-0101';
    await w.reserver(q.quoteId, holderRef, 'cmd-rsv-0101-a');
    const cree = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-0101-a', contact: CONTACT });
    expect(cree.status, cree.text).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    const avant = await w.audit(orderId);
    expect({ etat: avant.state, essais: avant.attempts.map((x) => x.outcome) }).toEqual({ etat: 'payment_pending', essais: ['accepted'] });
    const tenue = [...(w.porte.holds ?? new Map()).entries()].find(([, o]) => o === orderId)?.[0];
    expect(tenue, 'the supplier set her unit aside when her payment started').toBeDefined();

    // No confirmation ever comes. The usual time passes, and twice over.
    const fini = await w.jusqua(orderId, (a) => a.state !== 'payment_pending' && a.release?.status === 'delivered' && a.holdRelease?.status === 'delivered', 3 * TTL + 8_000);
    expect({
      etat: fini.state,
      creneau: fini.release?.status ?? null,
      unite: fini.holdRelease?.status ?? null,
      uniteRendue: [...(w.porte.holds ?? new Map()).values()].includes(orderId),
    }, 'the attempt ended and both holds were given back').toEqual({ etat: 'payment_failed', creneau: 'delivered', unite: 'delivered', uniteRendue: false });

    // She pays again on the same quote: a new attempt, under the same leg key.
    await w.reserver(q.quoteId, holderRef, 'cmd-rsv-0101-b');
    const encore = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-0101-b', contact: CONTACT });
    expect(encore.status, encore.text).toBe(200);
    const apres = await w.audit(orderId);
    expect({ etat: apres.state, essais: apres.attempts.map((x) => x.outcome), cle: apres.legKeys['checkout'] }).toEqual({
      etat: 'payment_pending',
      essais: ['accepted', 'accepted'],
      cle: avant.legKeys['checkout'],
    });

    // Asked of the order's own store: the attempt ended with the reason that already exists.
    const hex = await w.idHex('ORDER', orderId);
    await w.arreter();
    const fins = journalDe(w.persist, hex).filter((e) => e.kind === 'fail');
    expect(fins.map((e) => e.reason)).toEqual(['webhook_never_arrived']);
  }, LIMITE);

  it('one article: a confirmation that comes after the attempt ended never pays the order — her money comes back in full', async () => {
    const w = monde('tardive');
    const shop = await w.boutique('0102');
    const q = await w.devis(shop, 'pv-af-1', 'FULL_PREPAY', '0102');
    const holderRef = 'holder-af-0102';
    await w.reserver(q.quoteId, holderRef, 'cmd-rsv-0102');
    expect((await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-0102', contact: CONTACT })).status).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    const fini = await w.jusqua(orderId, (a) => a.state !== 'payment_pending', 3 * TTL + 8_000);
    expect(fini.state).toBe('payment_failed');

    const r = await w.webhook(confirmation(orderId, fini.legKeys['checkout']!, q.amountPaidAtCheckout));
    expect(`${r.status} ${String(r.json['status'])}`, r.text).toBe('200 applied');
    const a = await w.audit(orderId);
    expect({ etat: a.state, decision: a.remboursement?.decision, lignes: a.remboursement?.lignes.length }).toEqual({
      etat: 'payment_failed',
      decision: 'ouvert',
      lignes: 1,
    });
  }, LIMITE);

  it('one article: once the provider has spoken about the attempt (a confirmation for another amount), it never ends by itself — it waits on « À vérifier » and nothing is given back', async () => {
    const w = monde('parle');
    const shop = await w.boutique('0104');
    const q = await w.devis(shop, 'pv-af-1', 'FULL_PREPAY', '0104');
    const holderRef = 'holder-af-0104';
    await w.reserver(q.quoteId, holderRef, 'cmd-rsv-0104');
    expect((await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-0104', contact: CONTACT })).status).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    const avant = await w.audit(orderId);
    expect(avant.state).toBe('payment_pending');

    // The provider confirms the attempt, for an amount the quote never asked: refused, and on file.
    const r = await w.webhook(confirmation(orderId, avant.legKeys['checkout']!, q.amountPaidAtCheckout + 500));
    expect(r.status, r.text).not.toBe(200);
    const parle = await w.audit(orderId);
    expect(parle.reconAlerts.map((a) => a.payload['alert'])).toEqual(['provider_amount_contradicts_quote']);

    // The usual time passes — the watch fires — and then twice over.
    const vu = await w.jusqua(orderId, (a) => a.reconAlerts.some((x) => x.name === 'saga.stuck.v1'), 3 * TTL + 8_000);
    expect(vu.reconAlerts.filter((x) => x.name === 'saga.stuck.v1'), 'the watch ran past the usual time').toHaveLength(1);
    await sleep(2 * TTL + 1_000);
    const apres = await w.audit(orderId);
    expect({
      etat: apres.state,
      creneau: apres.release,
      unite: apres.holdRelease,
      uniteTenue: [...(w.porte.holds ?? new Map()).values()].includes(orderId),
    }, 'still waiting, her slot and the supplier\'s unit still held').toEqual({ etat: 'payment_pending', creneau: null, unite: null, uniteTenue: true });
    expect(await w.aVerifier(orderId)).toEqual(expect.arrayContaining(['provider_amount_contradicts_quote', 'stuck_paiement']));

    // Asked of the order's own store: no ending was written.
    const hex = await w.idHex('ORDER', orderId);
    await w.arreter();
    expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail')).toEqual([]);
  }, LIMITE);

  it('her panier: the one payment ends for every article at the usual time, each article\'s holds go back, and « Payer » makes a new attempt', async () => {
    const w = monde('panier');
    const shop = await w.boutique('0103');
    const panier = ['pv-af-1', 'pv-af-2'];
    const [qa, qb] = [await w.devis(shop, 'pv-af-1', 'FULL_PREPAY', '0103a', panier), await w.devis(shop, 'pv-af-2', 'FULL_PREPAY', '0103b', panier)];
    const holderRef = 'holder-af-0103';
    await w.reserver(qa.quoteId, holderRef, 'cmd-rsv-0103-a');
    await w.reserver(qb.quoteId, holderRef, 'cmd-rsv-0103-b');
    const paye = await w.post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: 'cmd-grp-0103-1', contact: CONTACT });
    expect(paye.status, paye.text).toBe(200);
    const ids = [`ord-${qa.quoteId}`, `ord-${qb.quoteId}`];
    for (const id of ids) expect((await w.audit(id)).state).toBe('payment_pending');

    const finis = await Promise.all(ids.map((id) => w.jusqua(id, (a) => a.state !== 'payment_pending' && a.holdRelease?.status === 'delivered', 3 * TTL + 10_000)));
    expect(finis.map((a) => [a.state, a.holdRelease?.status ?? null])).toEqual([['payment_failed', 'delivered'], ['payment_failed', 'delivered']]);

    for (const q of [qa, qb]) await w.reserver(q.quoteId, holderRef, `cmd-rsv-0103-${q.quoteId}-2`);
    const encore = await w.post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: 'cmd-grp-0103-2', contact: CONTACT });
    expect(encore.status, encore.text).toBe(200);
    const apres = await Promise.all(ids.map((id) => w.audit(id)));
    expect(apres.map((a) => [a.state, a.attempts.length])).toEqual([['payment_pending', 2], ['payment_pending', 2]]);

    const hexes = await Promise.all(ids.map((id) => w.idHex('ORDER', id)));
    await w.arreter();
    // Its wait ran out: told to each article as a timeout, a value every release still running reads.
    for (const hex of hexes) expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail').map((e) => e.reason)).toEqual(['charge_timeout']);
  }, LIMITE);
});

/* ───────────────────────────── at her door ───────────────────────────── */

async function colisAPayer(w: ReturnType<typeof monde>, n: string) {
  const shop = await w.boutique(n);
  const panier = ['pv-af-1', 'pv-af-2'];
  const [qa, qb] = [await w.devis(shop, 'pv-af-1', PORTE, `${n}a`, panier), await w.devis(shop, 'pv-af-2', PORTE, `${n}b`, panier)];
  const holderRef = `holder-af-${n}`;
  await w.reserver(qa.quoteId, holderRef, `cmd-rsv-${n}-a`);
  await w.reserver(qb.quoteId, holderRef, `cmd-rsv-${n}-b`);
  const paye = await w.post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: `cmd-grp-${n}`, contact: CONTACT });
  if (paye.status !== 200) throw new Error(`setup: group ${paye.status} ${paye.text}`);
  const groupId = String(paye.json['groupId']);
  const packageId = (paye.json['colis'] as { packageId: string }[])[0]!.packageId;
  const key = (await w.call(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, { headers: signe })).json['legKey'] as string;
  const conf = await w.webhook(confirmation(groupId, key, qa.amountPaidAtCheckout + qb.amountPaidAtCheckout));
  if (conf.status !== 200) throw new Error(`setup: confirmation ${conf.status} ${conf.text}`);
  const ids = [`ord-${qa.quoteId}`, `ord-${qb.quoteId}`];
  return { groupId, packageId, holderRef, ids };
}

type Collecte = { attempts: { outcome: string }[]; ditSansConfirmation?: string[] };
const collectes = (g: Record<string, unknown>): Collecte[] => Object.values((g['portes'] ?? {}) as Record<string, Collecte>);

describe('a package door payment that may have taken her money', () => {
  it('cut off while the provider was asked: each article carries it on « À vérifier », and past the usual time her « Payer » asks the provider again', async () => {
    const w = monde('coupee');
    const c = await colisAPayer(w, '0201');
    // Her door payment comes on the day of delivery, long after her panier was paid: its own watch is over.
    await sleep(TTL + 1_000);
    // The provider takes 15 s to answer; the process dies while it is asked.
    await w.relancer({ PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ callTimeMs: 15_000 }) });
    const enVol = w.mf
      .dispatchFetch(`http://c/checkout/group/${c.groupId}/porte`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ packageId: c.packageId, orderIds: c.ids, holderRef: c.holderRef, commandId: 'cmd-porte-0201-1' }) })
      .catch(() => null);
    let vu: Collecte[] = [];
    for (let i = 0; i < 80 && vu[0]?.attempts.length !== 1; i += 1) {
      await sleep(50);
      vu = collectes(await w.groupe(c.groupId));
    }
    expect(vu.map((x) => x.attempts.map((a) => a.outcome))).toEqual([['pending']]);
    await w.relancer();
    await enVol;

    await sleep(TTL + 2_500);
    expect(await Promise.all(c.ids.map((id) => w.aVerifier(id))), 'each article tells the founder').toEqual([['stuck_paiement_porte'], ['stuck_paiement_porte']]);
    const encore = await w.post(`/checkout/group/${c.groupId}/porte`, { packageId: c.packageId, orderIds: c.ids, holderRef: c.holderRef, commandId: 'cmd-porte-0201-2' });
    expect(encore.status, encore.text).toBe(200);
    expect(collectes(await w.groupe(c.groupId)).map((x) => x.attempts.map((a) => a.outcome)), 'the provider was asked again, for the same collection').toEqual([['pending', 'accepted']]);
  }, LIMITE);

  it('accepted and never confirmed: past the usual time her « Payer » asks the provider again for the same collection', async () => {
    const w = monde('acceptee');
    const c = await colisAPayer(w, '0202');
    const premier = await w.post(`/checkout/group/${c.groupId}/porte`, { packageId: c.packageId, orderIds: c.ids, holderRef: c.holderRef, commandId: 'cmd-porte-0202-1' });
    expect(premier.status, premier.text).toBe(200);
    await sleep(TTL + 2_500);
    const encore = await w.post(`/checkout/group/${c.groupId}/porte`, { packageId: c.packageId, orderIds: c.ids, holderRef: c.holderRef, commandId: 'cmd-porte-0202-2' });
    expect(encore.status, encore.text).toBe(200);
    expect(collectes(await w.groupe(c.groupId)).map((x) => x.attempts.map((a) => a.outcome))).toEqual([['accepted', 'accepted']]);
  }, LIMITE);
});

describe('one article\'s door payment cut off while the provider was asked', () => {
  it('it is watched like one the provider accepted: past the usual time it is on « À vérifier »', async () => {
    // Séra takes the order's fact, so no wire of this order is still waiting: only the payment's own watch can wake it.
    const w = monde('porte-seule', { SERA_INTAKE_BASE: 'https://sera.test', SERA_INTAKE_SECRET: 'test-sera-intake-p41-0001' });
    const shop = await w.boutique('0301');
    const q = await w.devis(shop, 'pv-af-1', PORTE, '0301');
    const holderRef = 'holder-af-0301';
    await w.reserver(q.quoteId, holderRef, 'cmd-rsv-0301');
    expect((await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: 'cmd-order-0301', contact: CONTACT })).status).toBe(200);
    const orderId = `ord-${q.quoteId}`;
    expect((await w.webhook(confirmation(orderId, (await w.audit(orderId)).legKeys['checkout']!, q.amountPaidAtCheckout))).status).toBe(200);
    // Her door payment comes on the day of delivery, long after she paid at checkout: that payment's watch is over.
    await sleep(TTL + 1_000);

    await w.relancer({ PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ callTimeMs: 15_000 }) });
    const enVol = w.mf
      .dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}/door-charge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ holderRef, commandId: 'cmd-door-0301' }) })
      .catch(() => null);
    let a = await w.audit(orderId);
    for (let i = 0; i < 80 && a.doorAttempts.length !== 1; i += 1) {
      await sleep(50);
      a = await w.audit(orderId);
    }
    expect(a.doorAttempts.map((x) => x.outcome)).toEqual(['pending']);
    await w.relancer();
    await enVol;
    await w.audit(orderId);

    await sleep(TTL + 2_500);
    expect(await w.aVerifier(orderId)).toEqual(['stuck_paiement_porte']);
  }, LIMITE);
});
