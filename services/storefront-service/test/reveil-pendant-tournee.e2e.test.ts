import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { FundingMessageV1Schema } from '@platform/contracts';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, seance, boutiqueDe } from './seance';
import { offerDouble, porteRegle, regleWorker, type PorteBoutik } from './regle-helpers';

/**
 * ═══ REVEIL-1 — a wake asked for while the order's alarm is running is kept
 *     when that run ends ═══
 *
 * An order has ONE alarm. A request that lands while a run is in progress
 * (here: the supplier refuses a paid order while the run waits on custody)
 * books « now » so its new row goes out at once. The end of the run books its
 * own nearest want — and keeps the wake already set when that one is nearer.
 *
 * The real combined Worker under Miniflare. The run is held in the middle by
 * custody's stand-in, which answers the arm only when the test lets go; the
 * refusal is sent to the real door during that hold. The outcome is asked of
 * Séra's intake (what arrived) and of the order's own book (the row delivered,
 * on its first attempt) — never of the door's answer alone.
 *
 * The other half: a request that books a LATER wake during the run (her
 * payment retry books the fifteen-minute stuck watch) never pushes back the
 * run's own nearer want. Here that want is the outbox backoff, two minutes
 * after a wire's first failed try, and no setting shortens it — so that case
 * waits about two minutes, on its own Worker.
 *
 * ⚠ THE STAND-INS — their bounds, stated once (as messages-partages states them):
 *   · custody (`CUSTODY` binding): the Bearer first (401), then a bounded
 *     `orderId` (400 `malformed`), as the real produce-shop router; each door
 *     answers its success shape — `{ok:true,status:'armed',kind}` for the
 *     arm, `{ok:true,duplicate:false}` for the other two. Every body is
 *     RECORDED before any check. For an order the test names, the arm's
 *     answer waits until the test lets go — well inside the Worker's own
 *     ten-second bound on that call, so the run is held, never failed.
 *   · Séra's intake: a node HTTP origin; the Bearer, then 200
 *     `{ok:true,orderId,applied:true}`. Every body is recorded.
 *   · Boutik+ (`OFFER` binding): the confirmed-order wire answers
 *     `registered`; the supply projection serves the one article; the hold
 *     doors answer `held`.
 *   · the second case's Boutik+ (`OFFER` on its own Worker, built by
 *     `regleWorker`): regle-helpers' `offerDouble`, certified there to the
 *     real door's bounds. In front of it, the producer's release is recorded
 *     and its answer waits until the test lets go — again well inside the
 *     Worker's ten-second bound on that call.
 * None of them judges a shape or a timing: that is the Worker's job here.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'reveil-pendant-tournee-'));
const T0 = '2026-11-29T08:00:00.000Z';

const WEBHOOK_SECRET = 'test-payment-webhook-secret-rv001';
const BOUTIK_SECRET = 'test-progress-boutik-secret-rv001';
const SERA_SECRET = 'test-progress-sera-secret-rv001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-rv001';
const ARM_SECRET = 'test-shop-arm-secret-rv001';
const SUPPLY_SECRET = 'test-supply-read-secret-rv001';
const INTAKE_SECRET = 'test-sera-intake-secret-rv001';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };

const ARTICLE = {
  productVersionId: 'pv-rv-a', offerVersion: 'ov-rv-a', basePrice: 10_000, resellerCommission: 1_000,
  productName: 'Bazin riche', available: 30, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
};

/* ─────────────────────────── custody, recording, holding the arm on demand ─────────────────────────── */

const ARM = '/produce-shop/secrets/arm';
const REF = '/produce-shop/door-reference';
const SIGNAL = '/produce-shop/door-signal';
const custodyBodies: { path: string; body: Record<string, unknown> }[] = [];
const recuParCustody = (orderId: string, path: string) =>
  custodyBodies.filter((c) => c.path === path && c.body['orderId'] === orderId).map((c) => c.body);

interface Retenue { lacher: () => void; lachee: Promise<void> }
/** The orders whose arm custody holds unanswered until the test lets go. */
const retenues = new Map<string, Retenue>();
function retenir(orderId: string): Retenue {
  let lacher!: () => void;
  const lachee = new Promise<void>((resolve) => { lacher = resolve; });
  const r: Retenue = { lacher, lachee };
  retenues.set(orderId, r);
  return r;
}

async function custody(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method !== 'POST' || (path !== ARM && path !== REF && path !== SIGNAL)) {
    return Response.json({ status: 'not_found' }, { status: 404 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body !== null) custodyBodies.push({ path, body });
  if (request.headers.get('Authorization') !== `Bearer ${ARM_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  if (body === null || typeof body['orderId'] !== 'string' || body['orderId'] === '' || (body['orderId'] as string).length > 256) {
    return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
  }
  if (path === ARM) {
    const r = retenues.get(body['orderId'] as string);
    if (r !== undefined) await r.lachee;
    return Response.json({ ok: true, status: 'armed', kind: body['kind'] });
  }
  return Response.json({ ok: true, duplicate: false });
}

/* ─────────────────────────── Séra's intake, a real origin ─────────────────────────── */

const intakeBodies: Record<string, unknown>[] = [];
let intake: Server;
let intakeBase = '';
const sockets = new Set<Socket>();

function intakeHandler(req: IncomingMessage, res: ServerResponse): void {
  let raw = '';
  req.on('data', (c: Buffer) => { raw += c.toString('utf8'); });
  req.on('end', () => {
    const fact = (() => { try { return JSON.parse(raw) as Record<string, unknown>; } catch { return null; } })();
    if (fact !== null) intakeBodies.push(fact);
    if (req.headers.authorization !== `Bearer ${INTAKE_SECRET}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"unauthorized"}');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, orderId: fact?.['orderId'], applied: true }));
  });
}
const recuParSera = (orderId: string, status: 'funded' | 'cancelled') =>
  intakeBodies.filter((f) => f['orderId'] === orderId && f['status'] === status);

/* ─────────────────────────── Boutik+ ─────────────────────────── */

async function offer(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
  const single = /^\/supply-projection\/([^/]+)$/.exec(path);
  if (single) {
    if (decodeURIComponent(single[1]!) !== ARTICLE.productVersionId) return Response.json({ status: 'not_found' }, { status: 404 });
    return Response.json({ version: 1, asOf: new Date().toISOString(), value: ARTICLE });
  }
  if (request.method === 'POST' && /hold|release/.test(path)) {
    return Response.json({ status: 'held', expiresAt: new Date(Date.now() + 120_000).toISOString() });
  }
  return Response.json({ status: 'not_found' }, { status: 404 });
}

/* ─────────────────────────── the second case: the producer's release, held on demand ─────────────────────────── */

const RELEASE_PRODUCTEUR = '/fulfillment/stock-hold/release';
// Boutik+ knows the product and has units to set aside: a product it does not
// know is now refused by name. Enough units that no walk here runs out.
const porteStock: PorteBoutik = { supplier: false, refusals: 0, stock: new Map([['pv-rr-1', 100]]) };
const doubleStock = offerDouble(porteStock);
const liberationsRecues: Record<string, unknown>[] = [];
let liberationTenue: Retenue | undefined;
function tenirLiberation(): Retenue {
  let lacher!: () => void;
  const lachee = new Promise<void>((resolve) => { lacher = resolve; });
  liberationTenue = { lacher, lachee };
  return liberationTenue;
}
async function boutikRetenant(request: Request): Promise<Response> {
  if (request.method === 'POST' && new URL(request.url).pathname === RELEASE_PRODUCTEUR && liberationTenue !== undefined) {
    liberationsRecues.push((await request.clone().json().catch(() => ({}))) as Record<string, unknown>);
    await liberationTenue.lachee;
  }
  return doubleStock(request);
}

let mf: Miniflare;

beforeAll(async () => {
  intake = createServer(intakeHandler);
  intake.on('connection', (s: Socket) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise<void>((resolve) => intake.listen(0, '127.0.0.1', resolve));
  const addr = intake.address();
  if (addr === null || typeof addr === 'string') throw new Error('setup: intake address');
  intakeBase = `http://127.0.0.1:${addr.port}`;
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
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      PROGRESS_WRITE_SECRET: BOUTIK_SECRET,
      SERA_PROGRESS_SECRET: SERA_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET,
      SUPPLY_READ_SECRET: SUPPLY_SECRET,
      SERA_INTAKE_BASE: intakeBase,
      SERA_INTAKE_SECRET: INTAKE_SECRET,
    },
    serviceBindings: { OFFER: offer, CUSTODY: custody },
  });
});

afterAll(async () => {
  for (const r of retenues.values()) r.lacher();
  await mf?.dispose();
  for (const s of sockets) s.destroy();
  await new Promise<void>((resolve) => intake.close(() => resolve()));
  rmSync(persist, { recursive: true, force: true });
});

/* ─────────────────────────────── the harness ─────────────────────────────── */

function safeJson(text: string): Record<string, unknown> {
  try { return JSON.parse(text) as Record<string, unknown>; } catch { return {}; }
}

async function call(path: string, init: RequestInit = {}) {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
const post = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  call(path, { method: 'POST', headers, body: JSON.stringify(body) });

/** The order object's own read — its book, never the act's answer. */
async function auDo(orderId: string, path: string) {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

interface Rang { status?: string; attempts?: number; reason?: string }
interface Boite { seraOutbox?: Rang; seraAnnulation?: Rang; custodyArm?: Rang }
const boite = async (orderId: string) => (await auDo(orderId, '/entry/outbox')).json as Boite;

/** A bounded poll, ended as soon as the reading is right. */
async function jusqua<T>(lire: () => Promise<T> | T, ok: (v: T) => boolean, timeoutMs = 8_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let v = await lire();
  while (!ok(v) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
    v = await lire();
  }
  return v;
}

let keySeq = 0;
const rk = (): string => `rk-rv-${String((keySeq += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

/** One article, alone, paid whole at checkout. With `tenir`, custody holds its arm until the test lets go. */
async function commandePayee(n: string, tenir: boolean): Promise<{ orderId: string; retenue: Retenue | undefined }> {
  const S = await seance(mf, `rv${n}`);
  const B = boutiqueDe(S, 'RV');
  const created = await post('/storefronts', {
    commandId: `cmd-create-rv-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-rv-${n}`, at: T0,
  }, S.bearer);
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  const pub = await post('/listings', {
    commandId: `cmd-listing-rv-${n}`, listingId: `lst-${B.id}-${ARTICLE.productVersionId}`, storefrontId: B.id,
    resellerId: S.accountId, productVersionId: ARTICLE.productVersionId, offerVersion: ARTICLE.offerVersion,
    markup: 500, correlationId: `corr-rv-${n}`, at: T0,
  }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  const quote = await post('/checkout/quote', {
    slug: B.shortCode.toLowerCase(), pid: ARTICLE.productVersionId, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
    attributionResellerId: S.accountId, requestKey: rk(),
  });
  if (quote.status !== 200) throw new Error(`setup: quote ${quote.status} ${quote.text}`);
  const quoteId = String(quote.json['quoteId']);
  const holderRef = `holder-rv-${n}`;
  const reserved = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${rk()}`, holderRef });
  if (reserved.status !== 200) throw new Error(`setup: reserve ${reserved.status} ${reserved.text}`);
  const orderId = `ord-${quoteId}`;
  const ordered = await post('/checkout/order', {
    quoteId, holderRef, commandId: `cmd-order-rv-${n}`,
    contact: { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'près du marché' },
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${ordered.text}`);
  // Before the payment: the arm is booked by the payment and sent by the run it starts.
  const retenue = tenir ? retenir(orderId) : undefined;
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId, paymentAttemptId: ((await auDo(orderId, '/entry/audit')).json['legKeys'] as Record<string, string>)['checkout']!,
    amount: Number(quote.json['amountPaidAtCheckout']), correlationId: `corr-${orderId}`, requestedAtIso: T0,
  });
  const paid = await post('/checkout/webhook/payment', provider.webhookDeliveryPlan()[0]!.event, signe);
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${paid.text}`);
  return { orderId, retenue };
}

/** The supplier refuses the paid order, through Boutik+'s real door. */
const refusFournisseur = (orderId: string) =>
  post('/fulfillment/progress', {
    name: 'fulfillment.rejected.v1',
    envelope: { command_id: `fulfillment-rejected-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 2, actor: 'offer-service:fulfillment', serverTime: '2026-11-29T09:00:00.000Z', version: '1' },
    payload: { orderId, at: '2026-11-29T09:00:00.000Z' },
  }, { 'Content-Type': 'application/json', Authorization: `Bearer ${BOUTIK_SECRET}` });

/** The cancel fact reached Séra within ten seconds, in its canon shape, and the book shows it delivered on its first attempt. */
async function annulationArrivee(orderId: string): Promise<void> {
  const [fait] = await jusqua(() => recuParSera(orderId, 'cancelled'), (f) => f.length >= 1, 10_000);
  expect(fait, 'the cancel fact reached Séra within ten seconds').toBeDefined();
  const lu = FundingMessageV1Schema.safeParse(fait);
  expect(lu.success, `the cancel fact parses its canon shape: ${JSON.stringify(lu.error?.issues)}`).toBe(true);
  const b = await jusqua(() => boite(orderId), (x) => x.seraAnnulation?.status === 'delivered');
  expect(b.seraAnnulation, 'the order\'s book: the cancel row delivered on its first attempt').toMatchObject({ status: 'delivered', attempts: 1 });
}

describe('REVEIL-1 — the end of an alarm run keeps a nearer wake booked during that run', () => {
  it('a supplier refusal recorded while the run waits on custody reaches Séra within seconds of custody answering', async () => {
    const { orderId, retenue } = await commandePayee('T1', true);
    try {
      const arme = await jusqua(() => recuParCustody(orderId, ARM), (a) => a.length >= 1);
      expect(arme.length, 'the run reached custody with the arm, and custody holds it').toBe(1);
      const rejet = await refusFournisseur(orderId);
      expect(rejet.status, rejet.text).toBe(200);
      expect(rejet.json['status'], rejet.text).toBe('recorded');
      // The refusal stops the arm row at the count it held. The arm call writes
      // its attempt back only when it ends (custody's answer, or the Worker's
      // own ten-second bound), so a refusal after the run finds 1, never 0.
      expect((await boite(orderId)).custodyArm, 'the refusal landed while the run\'s arm call was still open').toMatchObject({
        status: 'abandoned', attempts: 0, reason: 'fournisseur_refuse',
      });
    } finally {
      retenue!.lacher();
    }
    await annulationArrivee(orderId);
  }, 60_000);

  it('control: a supplier refusal recorded after the run has ended reaches Séra within seconds', async () => {
    const { orderId } = await commandePayee('T2', false);
    const b = await jusqua(() => boite(orderId), (x) => x.custodyArm?.status === 'delivered');
    expect(b.custodyArm?.status, 'the arm was delivered: the run is past the arm\'s flush').toBe('delivered');
    const rejet = await refusFournisseur(orderId);
    expect(rejet.status, rejet.text).toBe(200);
    expect(rejet.json['status'], rejet.text).toBe('recorded');
    await annulationArrivee(orderId);
  }, 60_000);
});

describe('REVEIL-1 — the end of an alarm run books its own nearer want over a later wake booked during that run', () => {
  // Her first charge times out and her retry's is accepted; the checkout
  // object refuses the first release once (its certified fault); the stuck
  // watch keeps its fifteen-minute default.
  const w = regleWorker({
    persistPrefix: 'reveil-pendant-tournee-reprise-',
    bindings: {
      PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNInitiates: 1 }),
      CHECKOUT_SANDBOX_BEHAVIOR: JSON.stringify({ refuseFirstNReleases: 1 }),
    },
    offer: boutikRetenant,
  });
  const P = porteRegle(w.mf);
  afterAll(async () => {
    liberationTenue?.lacher();
    await w.mf.dispose();
    rmSync(w.persist, { recursive: true, force: true });
  });

  // This case takes about two minutes: the release is tried again two minutes
  // after its first try, and the wait for it stops at 150 s, far below the
  // fifteen-minute watch. Its own timeout is 210 s.
  it('her payment retry during the run books the fifteen-minute watch, and the release is still tried again two minutes after its first try', async () => {
    const tenue = tenirLiberation();
    const c = await P.creerCommande('0031');
    try {
      expect(c.state, 'her first charge timed out').toBe('payment_failed');
      const recues = await jusqua(() => liberationsRecues, (l) => l.length >= 1);
      expect(recues.map((b) => b['reservationId']), 'the run reached Boutik+ with the producer\'s release, and Boutik+ holds it').toEqual([c.firstReservationId]);
      const reprise = await P.retenter(c.quoteId, c.holderRef, 'cmd-order-0031-reprise');
      expect(reprise.status, JSON.stringify(reprise.body)).toBe(200);
      expect(reprise.state, 'her retry is accepted: the order waits on its payment again').toBe('payment_pending');
      // A call writes its attempt back only when it ends, so 0 on the
      // producer's row means the run is still inside that call.
      const pendant = await P.audit(c.orderId);
      expect(pendant.holdRelease, 'the run is still inside the producer\'s release').toMatchObject({ status: 'pending', attempts: 0 });
      expect(pendant.release, 'the checkout object refused the first release').toMatchObject({ status: 'pending', attempts: 1 });
    } finally {
      tenue.lacher();
    }
    const apres = await P.jusqua(c.orderId, (a) => a.release?.status === 'delivered', 150_000);
    expect(apres.release, 'the release was tried again on the run\'s own two-minute backoff, not at the fifteen-minute watch her retry booked').toMatchObject({ status: 'delivered', attempts: 2 });
    expect(apres.release?.decision?.state).toBe('released');
    expect(apres.holdRelease, 'the producer\'s release was answered once let go').toMatchObject({ status: 'delivered', attempts: 1 });
    expect(apres.stuck, 'the fifteen-minute watch has not come').toBeNull();
  }, 210_000);
});
