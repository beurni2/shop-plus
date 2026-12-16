import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { afterAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, cleC, seance, boutiqueDe } from './seance';
import { offerDouble, type PorteBoutik } from './regle-helpers';
import { ecrire, effacer, fichierDe, valeur } from './registre-stockage';
import { MINUTE, vieillir } from './vieillir';
import { arriveeALaPorte } from './arrivee';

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
 *     watched like one the provider accepted;
 *   · what keeps an attempt from ending by itself: the provider has spoken
 *     about the order (a confirmation refused, or one that came after an
 *     attempt ended), a full alert record that had to drop one, a
 *     confirmation that reached her panier's payment — even while its ending
 *     was deciding;
 *   · what an ending gives back: only the hold its own attempt runs on, never
 *     over a release of an earlier attempt still on its way;
 *   · her panier's ending says whether the provider had accepted: accepted,
 *     each article ends as « the confirmation never arrived » and its erase
 *     clock runs; cut off before any answer, each keeps it as a charge that
 *     may have taken her money, watched, its erase waiting.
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
/** Boutik+'s double, and its release door down on demand (the row stays on its way). */
type Porte = PorteBoutik & { liberationEnPanne?: boolean; liberationsRefusees?: number };
const PORTE: Mode = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

const SUPPLY = [
  { productVersionId: 'pv-af-1', offerVersion: 'ov-af-1', basePrice: 10_000, resellerCommission: 1_000 },
  { productVersionId: 'pv-af-2', offerVersion: 'ov-af-2', basePrice: 7_000, resellerCommission: 700 },
].map((v) => ({ ...v, available: 40, productName: 'Pagne tissé', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));

function boutik(porte: Porte) {
  const portes = offerDouble(porte);
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (porte.liberationEnPanne === true && path === '/fulfillment/stock-hold/release') {
      porte.liberationsRefusees = (porte.liberationsRefusees ?? 0) + 1;
      return new Response(null, { status: 503 });
    }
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
  correlationId: string;
  attempts: { attemptId: string; outcome: string }[];
  doorAttempts: { attemptId: string; outcome: string }[];
  legKeys: Record<string, string>;
  release: { status: string; reservationId?: string } | null;
  holdRelease: { status: string; reservationId: string } | null;
  remboursement: { decision: string; lignes: unknown[] } | null;
  escrow: { paymentLegs: unknown[] } | null;
  reconAlerts: { name: string; payload: Record<string, unknown> }[];
  stuck: { emittedAt: string } | null;
  stuckCharges: Record<string, unknown>;
}

function monde(etiquette: string, extra: Record<string, string> = {}) {
  const persist = mkdtempSync(join(tmpdir(), `paiement-accepte-finit-${etiquette}-`));
  dossiers.push(persist);
  const porte: Porte = { supplier: false, refusals: 0, stock: new Map(SUPPLY.map((v) => [v.productVersionId, 40])) };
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

/** The supplier still sets a unit aside for this order. */
const uniteTenue = (w: ReturnType<typeof monde>, orderId: string): boolean => [...(w.porte.holds ?? new Map()).values()].includes(orderId);

/** One article at checkout, her payment accepted. */
async function articlePaye(w: ReturnType<typeof monde>, n: string) {
  const shop = await w.boutique(n);
  const q = await w.devis(shop, 'pv-af-1', 'FULL_PREPAY', n);
  const holderRef = `holder-af-${n}`;
  await w.reserver(q.quoteId, holderRef, `cmd-rsv-${n}-1`);
  const cree = await w.post('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: `cmd-order-${n}-1`, contact: CONTACT });
  if (cree.status !== 200) throw new Error(`setup: order ${cree.status} ${cree.text}`);
  return { q, holderRef, orderId: `ord-${q.quoteId}` };
}

/** « Payer » again on the same quote (her try `essai`). */
async function payerEncore(w: ReturnType<typeof monde>, a: { q: { quoteId: string }; holderRef: string }, n: string, essai: number) {
  await w.reserver(a.q.quoteId, a.holderRef, `cmd-rsv-${n}-${essai}`);
  return w.post('/checkout/order', { quoteId: a.q.quoteId, holderRef: a.holderRef, commandId: `cmd-order-${n}-${essai}`, contact: CONTACT });
}

/** Her panier of two articles at checkout, its one payment accepted. */
async function panierPaye(w: ReturnType<typeof monde>, n: string) {
  const shop = await w.boutique(n);
  const panier = ['pv-af-1', 'pv-af-2'];
  const [qa, qb] = [await w.devis(shop, 'pv-af-1', 'FULL_PREPAY', `${n}a`, panier), await w.devis(shop, 'pv-af-2', 'FULL_PREPAY', `${n}b`, panier)];
  const holderRef = `holder-af-${n}`;
  await w.reserver(qa.quoteId, holderRef, `cmd-rsv-${n}-a`);
  await w.reserver(qb.quoteId, holderRef, `cmd-rsv-${n}-b`);
  const paye = await w.post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: `cmd-grp-${n}-1`, contact: CONTACT });
  const repondu = Date.now();
  if (paye.status !== 200 || typeof paye.json['groupId'] !== 'string') throw new Error(`setup: group ${paye.status} ${paye.text}`);
  const groupId = paye.json['groupId'];
  const key = (await w.call(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, { headers: signe })).json['legKey'] as string;
  return { qa, qb, holderRef, groupId, key, repondu, total: qa.amountPaidAtCheckout + qb.amountPaidAtCheckout, ids: [`ord-${qa.quoteId}`, `ord-${qb.quoteId}`] };
}

/** « Payer » again on her panier (her try `essai`). */
async function panierEncore(w: ReturnType<typeof monde>, p: Awaited<ReturnType<typeof panierPaye>>, n: string, essai: number) {
  for (const q of [p.qa, p.qb]) await w.reserver(q.quoteId, p.holderRef, `cmd-rsv-${n}-${q.quoteId}-${essai}`);
  return w.post('/checkout/group', { quoteIds: [p.qa.quoteId, p.qb.quoteId], holderRef: p.holderRef, commandId: `cmd-grp-${n}-${essai}`, contact: CONTACT });
}

/** A whole number of hours past every backoff a row or a notice can be on. */
const LOIN = 120 * MINUTE;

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

  it('one article: once the provider spoke about an earlier attempt, her next attempt never ends by itself — the order\'s charges share one provider key', async () => {
    // The provider takes 1 s to answer, and its first answer is a time-out.
    const w = monde('apres-echec', { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNInitiates: 1, callTimeMs: 1_000 }) });
    const shop = await w.boutique('0105');
    const q = await w.devis(shop, 'pv-af-1', 'FULL_PREPAY', '0105');
    const a = { q, holderRef: 'holder-af-0105', orderId: `ord-${q.quoteId}` };
    await w.reserver(q.quoteId, a.holderRef, 'cmd-rsv-0105-1');
    const enCours = w.post('/checkout/order', { quoteId: q.quoteId, holderRef: a.holderRef, commandId: 'cmd-order-0105-1', contact: CONTACT });
    // While the provider is asked, it confirms the charge for another amount: refused, and on file.
    let vu = await w.audit(a.orderId).catch(() => null);
    for (let i = 0; i < 40 && vu?.state !== 'payment_pending'; i += 1) {
      await sleep(25);
      vu = await w.audit(a.orderId).catch(() => null);
    }
    const r = await w.webhook(confirmation(a.orderId, vu!.legKeys['checkout']!, q.amountPaidAtCheckout + 500));
    expect(r.status, r.text).not.toBe(200);
    await enCours;
    const premier = await w.audit(a.orderId);
    expect({
      etat: premier.state,
      essais: premier.attempts.map((x) => x.outcome),
      alertes: premier.reconAlerts.filter((x) => x.name === 'reconciliation.alert.v1').map((x) => x.payload['alert']),
    }, 'the first attempt timed out, after the provider spoke about it').toEqual({ etat: 'payment_failed', essais: ['timeout'], alertes: ['provider_amount_contradicts_quote'] });

    // She pays again: a new attempt, under the same provider key.
    const encore = await payerEncore(w, a, '0105', 2);
    expect(encore.status, encore.text).toBe(200);
    const deux = await w.audit(a.orderId);
    expect({ etat: deux.state, essais: deux.attempts.map((x) => x.outcome), cle: deux.legKeys['checkout'] }).toEqual({ etat: 'payment_pending', essais: ['timeout', 'accepted'], cle: vu!.legKeys['checkout'] });

    // Past her new attempt's usual time, twice over: it waits, her unit still set aside.
    await sleep(2 * TTL + 2_000);
    const apres = await w.audit(a.orderId);
    expect({ etat: apres.state, uniteTenue: uniteTenue(w, a.orderId) }).toEqual({ etat: 'payment_pending', uniteTenue: true });
    const hex = await w.idHex('ORDER', a.orderId);
    await w.arreter();
    expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail').map((e) => e.reason), 'only the first attempt ended').toEqual(['charge_timeout']);
  }, LIMITE);

  it('one article: when her next attempt ends too, the unit given back is the one that attempt holds', async () => {
    const w = monde('seconde');
    const a = await articlePaye(w, '0106');
    const premier = await w.jusqua(a.orderId, (x) => x.state !== 'payment_pending' && x.holdRelease?.status === 'delivered', 3 * TTL + 8_000);
    const uniteA = premier.holdRelease!.reservationId;
    const encore = await payerEncore(w, a, '0106', 2);
    expect(encore.status, encore.text).toBe(200);
    expect(uniteTenue(w, a.orderId), 'her new attempt holds a unit again').toBe(true);

    const second = await w.jusqua(a.orderId, (x) => x.state !== 'payment_pending' && x.holdRelease?.status === 'delivered' && x.holdRelease.reservationId !== uniteA, 3 * TTL + 8_000);
    expect({
      etat: second.state,
      autreUnite: second.holdRelease?.reservationId !== uniteA,
      rendue: second.holdRelease?.status ?? null,
      uniteTenue: uniteTenue(w, a.orderId),
    }, 'the second attempt gave back its own unit').toEqual({ etat: 'payment_failed', autreUnite: true, rendue: 'delivered', uniteTenue: false });
  }, LIMITE);

  it('one article: an attempt that names no hold of its own (made while an older release ran) ends, and gives back nothing — its hold runs out by itself', async () => {
    // The usual time is long here: the world is stopped, written as the older release left it, then aged past it.
    const w = monde('sans-tenue', { STUCK_SAGA_TTL_MS: String(10 * MINUTE) });
    const a = await articlePaye(w, '0107');
    const hex = await w.idHex('ORDER', a.orderId);
    await w.arreter();
    const fichier = fichierDe(w.persist, 'OrderDO', hex);
    expect(valeur(fichier, 'attempt-reservation'), 'this release names the hold of each attempt').toEqual(expect.objectContaining({ reservationId: expect.any(String) }));
    effacer(fichier, ['attempt-reservation']);
    vieillir(w.persist, 11 * MINUTE);
    await w.relancer();

    const fini = await w.jusqua(a.orderId, (x) => x.state !== 'payment_pending', 8_000);
    await sleep(1_000);
    const apres = await w.audit(a.orderId);
    expect({ etat: fini.state, creneau: apres.release, unite: apres.holdRelease, uniteTenue: uniteTenue(w, a.orderId) }).toEqual({
      etat: 'payment_failed',
      creneau: null,
      unite: null,
      uniteTenue: true,
    });
    await w.arreter();
    expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail').map((e) => e.reason)).toEqual(['webhook_never_arrived']);
  }, LIMITE);

  it('one article: a full alert record that had to drop one never ends by itself — what it dropped may be the provider speaking', async () => {
    const w = monde('rogne', { STUCK_SAGA_TTL_MS: String(10 * MINUTE) });
    const a = await articlePaye(w, '0108');
    const { correlationId } = await w.audit(a.orderId);
    const hex = await w.idHex('ORDER', a.orderId);
    await w.arreter();
    // The record as the cap leaves it: fifty kept, none a confirmation it refused, and one it could not keep.
    const maintenant = new Date().toISOString();
    const gardees = Array.from({ length: 50 }, (_, i) => ({
      name: 'reconciliation.alert.v1',
      envelope: { command_id: `recon-whk-ref-af-${i}`, correlation_id: correlationId, aggregateVersion: 1, actor: 'commerce-core:ops', serverTime: maintenant, version: '1' },
      payload: { alert: 'webhook_names_foreign_refund' },
    }));
    ecrire(fichierDe(w.persist, 'OrderDO', hex), [['recon-alerts', { alerts: gardees, dropped: 1, enregistreLe: maintenant }]]);
    vieillir(w.persist, 11 * MINUTE);
    await w.relancer();

    const vu = await w.jusqua(a.orderId, (x) => x.stuck !== null, 8_000);
    expect(vu.stuck, 'the watch ran past the usual time').not.toBeNull();
    await sleep(1_000);
    const apres = await w.audit(a.orderId);
    expect({ etat: apres.state, creneau: apres.release, unite: apres.holdRelease, uniteTenue: uniteTenue(w, a.orderId) }).toEqual({
      etat: 'payment_pending',
      creneau: null,
      unite: null,
      uniteTenue: true,
    });
    await w.arreter();
    expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail')).toEqual([]);
  }, LIMITE);

  it('one article: her next attempt\'s ending waits while the earlier attempt\'s unit is still being given back, then ends and gives back its own', async () => {
    const w = monde('en-route');
    w.porte.liberationEnPanne = true;
    const a = await articlePaye(w, '0109');
    const premier = await w.jusqua(a.orderId, (x) => x.state !== 'payment_pending' && x.release?.status === 'delivered', 3 * TTL + 8_000);
    expect({ etat: premier.state, unite: premier.holdRelease?.status ?? null }, 'the supplier cannot take the unit back yet').toEqual({ etat: 'payment_failed', unite: 'pending' });
    const uniteA = premier.holdRelease!.reservationId;
    expect((await payerEncore(w, a, '0109', 2)).status).toBe(200);
    expect((await w.audit(a.orderId)).state).toBe('payment_pending');

    // Past her new attempt's usual time, twice over: its alarm ran (the earlier release was tried again), and it waits.
    const essaisAvant = w.porte.liberationsRefusees ?? 0;
    await sleep(2 * TTL + 2_000);
    const attente = await w.audit(a.orderId);
    expect({
      etat: attente.state,
      unite: attente.holdRelease?.reservationId,
      statut: attente.holdRelease?.status,
      retente: (w.porte.liberationsRefusees ?? 0) > essaisAvant,
    }).toEqual({ etat: 'payment_pending', unite: uniteA, statut: 'pending', retente: true });

    // The supplier answers again; the earlier unit's backoff passes.
    w.porte.liberationEnPanne = false;
    await w.arreter();
    vieillir(w.persist, LOIN);
    await w.relancer();
    const fin = await w.jusqua(a.orderId, (x) => x.state !== 'payment_pending' && x.holdRelease?.status === 'delivered' && x.holdRelease.reservationId !== uniteA, 10_000);
    expect({ etat: fin.state, rendue: fin.holdRelease?.status ?? null, autreUnite: fin.holdRelease?.reservationId !== uniteA, uniteTenue: uniteTenue(w, a.orderId) }).toEqual({
      etat: 'payment_failed',
      rendue: 'delivered',
      autreUnite: true,
      uniteTenue: false,
    });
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

    // The provider had accepted: no article keeps it as a charge that may have taken her money.
    await sleep(TTL + 1_000);
    const vus = await Promise.all(ids.map(async (id) => ({ marques: (await w.audit(id)).stuckCharges, aVerifier: (await w.aVerifier(id)).includes('stuck_paiement_echoue') })));
    expect(vus).toEqual([{ marques: {}, aVerifier: false }, { marques: {}, aVerifier: false }]);
    // Asked of each article's own store: « the confirmation never arrived », and her erase clock runs.
    const hexes = await Promise.all(ids.map((id) => w.idHex('ORDER', id)));
    await w.arreter();
    for (const hex of hexes) {
      expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail').map((e) => e.reason)).toEqual(['webhook_never_arrived']);
      expect(valeur(fichierDe(w.persist, 'OrderDO', hex), 'adresse-fin'), 'her erase clock runs').toEqual({ fin: expect.any(String) });
    }
    await w.relancer();

    for (const q of [qa, qb]) await w.reserver(q.quoteId, holderRef, `cmd-rsv-0103-${q.quoteId}-2`);
    const encore = await w.post('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: 'cmd-grp-0103-2', contact: CONTACT });
    expect(encore.status, encore.text).toBe(200);
    const apres = await Promise.all(ids.map((id) => w.audit(id)));
    expect(apres.map((a) => [a.state, a.attempts.length])).toEqual([['payment_pending', 2], ['payment_pending', 2]]);
  }, LIMITE);

  it('her panier cut off while the provider was asked: at the usual time each article keeps it as a charge that may have taken her money — watched, its erase waiting', async () => {
    const w = monde('panier-coupe');
    const shop = await w.boutique('0110');
    const panier = ['pv-af-1', 'pv-af-2'];
    const [qa, qb] = [await w.devis(shop, 'pv-af-1', 'FULL_PREPAY', '0110a', panier), await w.devis(shop, 'pv-af-2', 'FULL_PREPAY', '0110b', panier)];
    const holderRef = 'holder-af-0110';
    await w.reserver(qa.quoteId, holderRef, 'cmd-rsv-0110-a');
    await w.reserver(qb.quoteId, holderRef, 'cmd-rsv-0110-b');
    const ids = [`ord-${qa.quoteId}`, `ord-${qb.quoteId}`];
    // The provider takes 15 s to answer; the process dies while it is asked.
    await w.relancer({ PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ callTimeMs: 15_000 }) });
    const enVol = w.mf
      .dispatchFetch('http://c/checkout/group', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: 'cmd-grp-0110-1', contact: CONTACT }) })
      .catch(() => null);
    // Every article is held at the supplier: the provider is being asked.
    for (let i = 0; i < 100 && !ids.every((id) => uniteTenue(w, id)); i += 1) await sleep(50);
    expect(ids.map((id) => uniteTenue(w, id))).toEqual([true, true]);
    await sleep(300);
    await w.relancer();
    await enVol;

    const finis = await Promise.all(ids.map((id) => w.jusqua(id, (a) => a.state !== 'payment_pending' && a.holdRelease?.status === 'delivered', 3 * TTL + 10_000)));
    expect(finis.map((a) => a.state)).toEqual(['payment_failed', 'payment_failed']);
    const vus = await Promise.all(ids.map((id) => w.jusqua(id, (a) => Object.keys(a.stuckCharges).length > 0, 2 * TTL + 4_000)));
    expect(vus.map((a) => Object.keys(a.stuckCharges).length), 'each article watches the charge').toEqual([1, 1]);
    // Asked of each article's own store: the alert « À vérifier » reads for it.
    expect(vus.map((a) => Object.values(a.stuckCharges).map((m) => (m as { classe?: unknown }).classe))).toEqual([['stuck_paiement_echoue'], ['stuck_paiement_echoue']]);

    const hexes = await Promise.all(ids.map((id) => w.idHex('ORDER', id)));
    await w.arreter();
    for (const hex of hexes) {
      expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail').map((e) => e.reason)).toEqual(['charge_timeout']);
      expect(valeur(fichierDe(w.persist, 'OrderDO', hex), 'adresse-fin') ?? null, 'her erase waits').toBeNull();
    }
  }, LIMITE);

  it('her panier: a confirmation that lands while the usual-time ending is deciding keeps the payment — every article paid, nothing given back', async () => {
    // Sandbox only: the ending pauses 3 s between reading her articles and deciding, and the
    // confirmation's first pass reaches only the first article (its redelivery reaches both).
    const w = monde('course', { PAYMENT_GROUP_SANDBOX_BEHAVIOR: JSON.stringify({ endingPassesPausedAfterReads: 1, confirmationPassesCutAfterFirstOrder: 1 }) });
    const p = await panierPaye(w, '0111');
    // The ending is due by `repondu + TTL`; the confirmation lands 1.2 s on, inside its pause.
    await sleep(Math.max(0, p.repondu + TTL + 1_200 - Date.now()));
    const premiere = await w.webhook(confirmation(p.groupId, p.key, p.total));
    expect(premiere.status, `the first pass reached the first article only: ${premiere.text}`).toBe(503);
    const pendant = await Promise.all(p.ids.map((id) => w.audit(id)));
    expect(pendant.map((a) => a.state).sort(), 'nothing had ended when it landed: one article paid, the other still waiting').toEqual(['confirmed', 'payment_pending']);

    await sleep(3_500);
    const redelivree = await w.webhook(confirmation(p.groupId, p.key, p.total));
    expect(`${redelivree.status} ${String(redelivree.json['status'])}`, redelivree.text).toBe('200 applied');
    const apres = await Promise.all(p.ids.map((id) => w.audit(id)));
    expect(apres.map((a) => ({ etat: a.state, creneau: a.release, unite: a.holdRelease, remboursement: a.remboursement }))).toEqual([
      { etat: 'confirmed', creneau: null, unite: null, remboursement: null },
      { etat: 'confirmed', creneau: null, unite: null, remboursement: null },
    ]);

    const hexG = await w.idHex('PAYMENT_GROUP', p.groupId);
    const hexes = await Promise.all(p.ids.map((id) => w.idHex('ORDER', id)));
    await w.arreter();
    expect(valeur(fichierDe(w.persist, 'PaymentGroupDO', hexG), 'sandbox-ending-pauses'), 'the ending reached its pause').toBe(1);
    for (const hex of hexes) expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail')).toEqual([]);
  }, LIMITE);

  it('her panier: once the provider confirmed another amount, the payment never ends by itself — each article waits on « À vérifier », nothing given back', async () => {
    const w = monde('panier-parle');
    const p = await panierPaye(w, '0112');
    const r = await w.webhook(confirmation(p.groupId, p.key, p.total + 500));
    expect(r.status, r.text).not.toBe(200);

    // The usual time passes, and twice over.
    await sleep(3 * TTL + 2_000);
    const apres = await Promise.all(p.ids.map((id) => w.audit(id)));
    expect(apres.map((a) => ({ etat: a.state, creneau: a.release, unite: a.holdRelease })), 'still waiting, her slots and units still held').toEqual([
      { etat: 'payment_pending', creneau: null, unite: null },
      { etat: 'payment_pending', creneau: null, unite: null },
    ]);
    expect(p.ids.map((id) => uniteTenue(w, id))).toEqual([true, true]);
    for (const id of p.ids) expect(await w.aVerifier(id)).toEqual(expect.arrayContaining(['provider_amount_contradicts_quote']));
    const hexes = await Promise.all(p.ids.map((id) => w.idHex('ORDER', id)));
    await w.arreter();
    for (const hex of hexes) expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail')).toEqual([]);
  }, LIMITE);

  it('her panier: a confirmation that comes after the payment ended pays no article — the ending reaches each first, and her money comes back', async () => {
    // Sandbox only: the ending's first notice reaches the first article alone.
    const w = monde('panier-tardive', { PAYMENT_GROUP_SANDBOX_BEHAVIOR: JSON.stringify({ noticePassesCutAfterFirstOrder: 1 }) });
    const p = await panierPaye(w, '0113');
    const etats = async () => (await Promise.all(p.ids.map((id) => w.audit(id)))).map((a) => a.state);
    const fin = Date.now() + 3 * TTL + 8_000;
    while (!(await etats()).includes('payment_failed') && Date.now() < fin) await sleep(100);
    expect((await etats()).sort(), 'one article has heard, the other not yet').toEqual(['payment_failed', 'payment_pending']);

    const r = await w.webhook(confirmation(p.groupId, p.key, p.total));
    expect(r.status, r.text).toBe(200);
    const apres = await Promise.all(p.ids.map((id) => w.audit(id)));
    expect(apres.map((a) => ({ etat: a.state, decision: a.remboursement?.decision ?? null }))).toEqual([
      { etat: 'payment_failed', decision: 'ouvert' },
      { etat: 'payment_failed', decision: 'ouvert' },
    ]);
    const hexes = await Promise.all(p.ids.map((id) => w.idHex('ORDER', id)));
    await w.arreter();
    for (const hex of hexes) expect(journalDe(w.persist, hex).filter((e) => e.kind === 'fail').map((e) => e.reason)).toEqual(['webhook_never_arrived']);
  }, LIMITE);

  it('her panier: her next payment\'s ending waits while an article\'s earlier unit is still being given back, then ends and gives back its own', async () => {
    const w = monde('panier-en-route');
    w.porte.liberationEnPanne = true;
    const p = await panierPaye(w, '0114');
    const premiers = await Promise.all(p.ids.map((id) => w.jusqua(id, (a) => a.state !== 'payment_pending' && a.release?.status === 'delivered', 3 * TTL + 10_000)));
    expect(premiers.map((a) => [a.state, a.holdRelease?.status ?? null]), 'the supplier cannot take the units back yet').toEqual([['payment_failed', 'pending'], ['payment_failed', 'pending']]);
    const unitesA = premiers.map((a) => a.holdRelease!.reservationId);
    const encore = await panierEncore(w, p, '0114', 2);
    expect(encore.status, encore.text).toBe(200);

    // Past the new payment's usual time, twice over: each article waits.
    await sleep(3 * TTL + 2_000);
    const attente = await Promise.all(p.ids.map((id) => w.audit(id)));
    expect(attente.map((a, i) => ({ etat: a.state, unite: a.holdRelease?.reservationId === unitesA[i], statut: a.holdRelease?.status }))).toEqual([
      { etat: 'payment_pending', unite: true, statut: 'pending' },
      { etat: 'payment_pending', unite: true, statut: 'pending' },
    ]);

    // The supplier answers again: every backoff passes, twice (whichever wakes first, the other follows).
    w.porte.liberationEnPanne = false;
    const hexG = await w.idHex('PAYMENT_GROUP', p.groupId);
    await w.arreter();
    expect(valeur(fichierDe(w.persist, 'PaymentGroupDO', hexG), 'failure-notice'), 'the ending was told, and waits to be heard').toEqual(
      expect.objectContaining({ outcome: 'timeout', acceptee: true, remaining: expect.arrayContaining(p.ids) }),
    );
    for (const tour of [1, 2]) {
      vieillir(w.persist, LOIN);
      await w.relancer();
      for (const id of p.ids) await w.audit(id);
      await w.groupe(p.groupId);
      await sleep(2_000);
      if (tour === 1) await w.arreter();
    }
    const fins = await Promise.all(p.ids.map((id, i) => w.jusqua(id, (a) => a.state !== 'payment_pending' && a.holdRelease?.status === 'delivered' && a.holdRelease.reservationId !== unitesA[i], 10_000)));
    expect(fins.map((a, i) => ({ etat: a.state, rendue: a.holdRelease?.status ?? null, autreUnite: a.holdRelease?.reservationId !== unitesA[i] }))).toEqual([
      { etat: 'payment_failed', rendue: 'delivered', autreUnite: true },
      { etat: 'payment_failed', rendue: 'delivered', autreUnite: true },
    ]);
    expect(p.ids.map((id) => uniteTenue(w, id))).toEqual([false, false]);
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
  for (const id of ids) await arriveeALaPorte(w.mf, id);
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
    await arriveeALaPorte(w.mf, orderId);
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
