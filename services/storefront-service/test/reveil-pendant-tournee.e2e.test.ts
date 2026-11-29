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

interface Retenue { lacher: () => void; lachee: Promise<void>; repondue: boolean }
/** The orders whose arm custody holds unanswered until the test lets go. */
const retenues = new Map<string, Retenue>();
function retenir(orderId: string): Retenue {
  let lacher!: () => void;
  const lachee = new Promise<void>((resolve) => { lacher = resolve; });
  const r: Retenue = { lacher, lachee, repondue: false };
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
    if (r !== undefined) {
      await r.lachee;
      r.repondue = true;
    }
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

interface Rang { status?: string; attempts?: number }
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
    commandId: `cmd-listing-rv-${n}`, listingId: `lst-rv-${n}`, storefrontId: B.id,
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
      expect(retenue!.repondue, 'custody has not answered yet: the refusal landed inside the run').toBe(false);
    } finally {
      retenue!.lacher();
    }
    await annulationArrivee(orderId);
  }, 60_000);

  it('control: a supplier refusal recorded after the run has ended reaches Séra within seconds', async () => {
    const { orderId } = await commandePayee('T2', false);
    const b = await jusqua(() => boite(orderId), (x) => x.custodyArm?.status === 'delivered');
    expect(b.custodyArm?.status, 'the run that carried the arm has ended').toBe('delivered');
    const rejet = await refusFournisseur(orderId);
    expect(rejet.status, rejet.text).toBe(200);
    expect(rejet.json['status'], rejet.text).toBe('recorded');
    await annulationArrivee(orderId);
  }, 60_000);
});
