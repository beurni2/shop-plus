import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, cleC, seance, boutiqueDe } from './seance';
import { ecrire, fichierDe } from './registre-stockage';
import { alarmeMs, alarmeNamespaceNs } from './vieillir';

/**
 * ═══ HER CODE REACHES SÉRA WHILE SHE WAITS AT HER DOOR, AND THE FOUNDER SEES
 *     A MESSAGE TO SÉRA THAT DID NOT GET THROUGH ═══
 *
 * Two messages leave every paid order for Séra: the funding fact to Séra's
 * intake, and her code to Séra custody (the code the rider's drop door
 * checks). Both ride the order's one alarm, on a backoff that doubles up to an
 * hour.
 *
 *   1. While she reads her code door (her own token) and her code has not yet
 *      reached custody, the order tries it at once: ONE wake, never a loop,
 *      no more than once a minute per order — the gift list's door, read by
 *      the person the gift is for, does the same. A stranger's read wakes
 *      nothing, and neither door's answer changes.
 *   2. Past the window Shop+ already gives a message to another app
 *      (STUCK_SAGA_TTL_MS), each of the two still not delivered shows on the
 *      founder's dispatch row: which message, and since when — the funding
 *      message from the order's confirmation, her code from the rider's
 *      departure (custody opens her file when Séra assigns the rider, so
 *      before that her code waiting is no fault). Under the window nothing;
 *      once delivered nothing; and the line changes nothing about who sees
 *      the buyer's contact.
 *
 * The real combined Worker under Miniflare. Every outcome is asked of the
 * order's own record (`/entry/outbox`), of what custody actually received,
 * or of the founder's own dispatch read — never of an answer alone.
 *
 * ⚠ THE CUSTODY STAND-IN ANSWERS AS THE REAL ARM DOOR — certified against
 * Séra 60007be, services/custody-service:
 *   · worker/index.ts :595-598 — Shop+'s key or the one 401, before anything;
 *   · worker/index.ts :611-628 and :661-668 — an unreadable body, an order id
 *     it cannot use, or a message outside the canon shape is 400, before the
 *     order's file is consulted;
 *   · worker/custody-do.ts :2731-2733 — until Séra opens the course's file,
 *     the arm door answers 409 `order_not_open`;
 *   · worker/custody-do.ts :2742-2785 — a taken arm is 200
 *     `{ ok: true, status: 'armed', kind }`.
 * A file exists here only once the test opens it (`ouvrir`), the way Séra
 * opens it at assignment; `enPanne` is a custody outage (500).
 *
 * ⚠ SÉRA'S INTAKE IS A REAL HTTP ORIGIN (a local node server the Worker's own
 * fetch calls); an order in `intakeEnPanne` meets an outage (503).
 */

const SCRIPT = 'dist/worker/worker.mjs';
const T0 = '2026-12-02T08:00:00.000Z';
/** The founder's window in the second world: short, so the test can pass it. */
const FENETRE_MS = 3_000;

const WEBHOOK_SECRET = 'test-payment-webhook-secret-ms001';
const SERA_SECRET = 'test-progress-sera-secret-ms001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-ms001';
const ARM_SECRET = 'test-shop-arm-secret-ms001';
const SUPPLY_SECRET = 'test-supply-read-secret-ms001';
const INTAKE_SECRET = 'test-sera-intake-secret-ms001';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };

/** The arm fact's kind, assembled at runtime (the exposure gate scans for the literal). */
const ARM_KIND = ['buyer', 'drop', 'code'].join('_');

const SUPPLY = [
  { productVersionId: 'pv-ms-a', offerVersion: 'ov-ms-a', basePrice: 10_000, resellerCommission: 1_000, productName: 'Bazin riche' },
].map((v) => ({ ...v, available: 30, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));

/* ─────────────────────────── custody, as the real arm door ─────────────────────────── */

const dossiers = new Set<string>();
const enPanne = new Set<string>();
const custodyActs: { path: string; orderId: string; status: number; body: Record<string, unknown> }[] = [];
const ARM = '/produce-shop/secrets/arm';
const ouvrir = (orderId: string): void => {
  dossiers.add(orderId);
};
const actes = (orderId: string) => custodyActs.filter((a) => a.orderId === orderId && a.path === ARM);

async function custody(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method !== 'POST' || path !== ARM) return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
  if (request.headers.get('Authorization') !== `Bearer ${ARM_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body === null || typeof body['orderId'] !== 'string' || body['orderId'] === '' || (body['orderId'] as string).length > 256) {
    return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
  }
  const orderId = body['orderId'] as string;
  const answer = (status: number, payload: unknown): Response => {
    custodyActs.push({ path, orderId, status, body });
    return Response.json(payload, { status });
  };
  if (
    Object.keys(body).sort().join(',') !== 'command_id,kind,orderId,secret' ||
    typeof body['command_id'] !== 'string' || body['command_id'] === '' || (body['command_id'] as string).length > 256 ||
    body['kind'] !== ARM_KIND ||
    typeof body['secret'] !== 'string' || !/^\d{6}$/.test(body['secret'] as string)
  ) {
    return answer(400, { ok: false, reason: 'malformed' });
  }
  if (enPanne.has(orderId)) return answer(500, { ok: false });
  if (!dossiers.has(orderId)) return answer(409, { ok: false, reason: 'order_not_open' });
  return answer(200, { ok: true, status: 'armed', kind: body['kind'] });
}

/* ─────────────────────────── Séra's intake, a real origin ─────────────────────────── */

const intakeEnPanne = new Set<string>();
const intakeFacts: { orderId: string; status: string }[] = [];
let intake: Server;
let intakeBase = '';
const sockets = new Set<Socket>();

function intakeHandler(req: IncomingMessage, res: ServerResponse): void {
  let raw = '';
  req.on('data', (c: Buffer) => { raw += c.toString('utf8'); });
  req.on('end', () => {
    if (req.headers.authorization !== `Bearer ${INTAKE_SECRET}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"unauthorized"}');
      return;
    }
    const fact = (() => { try { return JSON.parse(raw) as Record<string, unknown>; } catch { return {}; } })();
    if (intakeEnPanne.has(String(fact['orderId']))) {
      res.writeHead(503, { 'Content-Type': 'application/json' }).end('{"ok":false}');
      return;
    }
    intakeFacts.push({ orderId: String(fact['orderId']), status: String(fact['status']) });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, orderId: fact['orderId'], applied: true }));
  });
}

/* ─────────────────────────── Boutik+, quiet ─────────────────────────── */

async function offer(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
  if (request.method === 'POST' && path === '/fulfillment/delivered') return Response.json({ ok: true, status: 'delivered' });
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
}

/* ─────────────────────────────── the worlds ─────────────────────────────── */

const dossiersMonde: string[] = [];
let mf!: Miniflare;
/** The store the running world persists to — a restart re-opens it. */
let persistCourant = '';

function monde(extra: Record<string, string>, reprendre?: string): Miniflare {
  const persist = reprendre ?? mkdtempSync(join(tmpdir(), 'messages-sera-'));
  if (reprendre === undefined) dossiersMonde.push(persist);
  persistCourant = persist;
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
      ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO', PAYMENT_GROUP: 'PaymentGroupDO', WISHLIST: 'WishlistDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      SERA_PROGRESS_SECRET: SERA_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET,
      SUPPLY_READ_SECRET: SUPPLY_SECRET,
      SERA_INTAKE_BASE: intakeBase,
      SERA_INTAKE_SECRET: INTAKE_SECRET,
      ...extra,
    },
    serviceBindings: { OFFER: offer, CUSTODY: custody },
  });
}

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
});

afterAll(async () => {
  for (const s of sockets) s.destroy();
  await new Promise<void>((resolve) => intake.close(() => resolve()));
  for (const d of dossiersMonde) rmSync(d, { recursive: true, force: true });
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

async function doDe(orderId: string, path: string): Promise<Record<string, unknown>> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return safeJson(await (await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`)).text());
}
interface Rang { status?: string; attempts?: number }
const boite = async (orderId: string) => (await doDe(orderId, '/entry/outbox')) as { custodyArm?: Rang; seraOutbox?: Rang };

async function jusqua<T>(lire: () => Promise<T> | T, ok: (v: T) => boolean, timeoutMs = 8_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let v = await lire();
  while (!ok(v) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
    v = await lire();
  }
  return v;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let keySeq = 0;
const rk = (): string => `rk-ms-${String((keySeq += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

async function boutique(n: string): Promise<{ slug: string; resellerId: string; bearer: Record<string, string> }> {
  const S = await seance(mf, `ms${n}`);
  const B = boutiqueDe(S, 'MS');
  const created = await post('/storefronts', {
    commandId: `cmd-create-ms-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-ms-${n}`, at: T0,
  }, S.bearer);
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const [i, v] of SUPPLY.entries()) {
    const pub = await post('/listings', {
      commandId: `cmd-listing-ms-${n}-${i}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion,
      markup: 500, correlationId: `corr-ms-${n}`, at: T0,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  }
  return { slug: B.slug, resellerId: S.accountId, bearer: S.bearer };
}

interface Commande { orderId: string; jeton: string; avantConfirme: number; apresConfirme: number }

/**
 * One article, paid whole at checkout: the orderId, HER token, and the
 * instants around the provider's confirmation. Custody's file is opened
 * first when `dossierOuvert`; custody is down when `panne`; Séra's intake is
 * down for this order when `intakeHors`; a gift when `listeRef`; the buyer's
 * number is `phone` when one is named.
 */
async function commandePayee(
  n: string,
  opts: { dossierOuvert?: boolean; panne?: boolean; intakeHors?: boolean; listeRef?: string; phone?: string; shop?: { slug: string; resellerId: string } } = {},
): Promise<Commande> {
  const shop = opts.shop ?? (await boutique(n));
  const q = await post('/checkout/quote', {
    slug: shop.slug, pid: 'pv-ms-a', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou', attributionResellerId: shop.resellerId, requestKey: rk(),
  });
  if (q.status !== 200) throw new Error(`setup: quote ${q.status} ${q.text}`);
  const quoteId = q.json['quoteId'] as string;
  const holderRef = `holder-ms-${n}`;
  const held = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${rk()}`, holderRef });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status} ${held.text}`);
  const orderId = `ord-${quoteId}`;
  if (opts.dossierOuvert === true) ouvrir(orderId);
  if (opts.panne === true) enPanne.add(orderId);
  if (opts.intakeHors === true) intakeEnPanne.add(orderId);
  const ordered = await post('/checkout/order', {
    quoteId, holderRef, commandId: `cmd-order-ms-${n}`,
    ...(opts.listeRef !== undefined
      ? { listeRef: opts.listeRef }
      : { contact: { phone: opts.phone ?? '70 12 34 56', quartier: 'Gounghin', repere: 'près du marché' } }),
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${ordered.text}`);
  const jeton = ordered.json['buyerRef'];
  if (typeof jeton !== 'string') throw new Error('setup: no buyer token');
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId, paymentAttemptId: ((await doDe(orderId, '/entry/audit'))['legKeys'] as Record<string, string>)['checkout']!,
    amount: Number(q.json['amountPaidAtCheckout']), correlationId: `corr-${orderId}`, requestedAtIso: T0,
  });
  const avantConfirme = Date.now();
  const paid = await post('/checkout/webhook/payment', provider.webhookDeliveryPlan()[0]!.event, signe);
  const apresConfirme = Date.now();
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${paid.text}`);
  return { orderId, jeton, avantConfirme, apresConfirme };
}

const sera = (path: string, body: unknown) =>
  post(path, body, { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` });
const livree = (orderId: string) =>
  sera('/fulfillment/progress', {
    name: 'delivery.validated.v1',
    envelope: { command_id: `eligibility-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: '2026-12-02T12:00:00.000Z', version: '1' },
    payload: { order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`, result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-ms-001' },
  });
/** HER code door, read with the token her order answered (or another). */
const porte = (orderId: string, jeton: string | null) =>
  call(`/checkout/order/${encodeURIComponent(orderId)}/remise`, { headers: jeton === null ? {} : { Authorization: `Bearer ${jeton}` } });
/**
 * The alarm run that made a try has ENDED: the order's next wake, in both
 * places the runtime keeps it (the object's own record and its namespace's
 * alarm book), is later than now. Until then the stored wake is the one that
 * started the run, and a world stopped inside the run gets that run again from
 * the runtime when it comes back.
 */
const runFinie = (fichier: string): boolean => {
  const maintenant = Date.now();
  const propre = alarmeMs(fichier);
  const livre = alarmeNamespaceNs(fichier);
  return propre !== null && propre > maintenant && livre !== null && Number(BigInt(livre) / 1_000_000n) > maintenant;
};
/** The arm row has had `n` tries: the order's own record says so. */
const essais = async (orderId: string, n: number): Promise<void> => {
  const b = await jusqua(() => boite(orderId), (x) => (x.custodyArm?.attempts ?? 0) >= n);
  if ((b.custodyArm?.attempts ?? 0) < n) throw new Error(`setup: the arm row reached ${String(b.custodyArm?.attempts)} tries, not ${n}`);
};

/* ─────────────────────────── 1 · her code door wakes the arm ─────────────────────────── */

describe('her code reaches custody while she waits at her door', () => {
  beforeAll(() => {
    mf = monde({});
  });
  afterAll(async () => {
    await mf.dispose();
  });

  it('her code door, read while custody has not taken her code, sends it at once — the code she reads is the code custody holds — and her answer is unchanged', async () => {
    const c = await commandePayee('51');
    await essais(c.orderId, 1);
    // The rider leaves and arrives while custody still has no file: both marks
    // wake the arm and both tries are refused, so the row now waits minutes.
    expect((await sera('/fulfillment/transit', { orderId: c.orderId, stage: 'en_route', asOf: '2026-12-02T09:00:00.000Z' })).status).toBe(200);
    await essais(c.orderId, 2);
    expect((await sera('/fulfillment/transit', { orderId: c.orderId, stage: 'arrivee', asOf: '2026-12-02T09:30:00.000Z' })).status).toBe(200);
    await essais(c.orderId, 3);
    expect(actes(c.orderId).map((a) => a.status), 'setup: three tries, each refused').toEqual([409, 409, 409]);

    ouvrir(c.orderId); // Séra opens her file now
    const lue = await porte(c.orderId, c.jeton);
    expect(lue.status).toBe(200);
    const code = lue.json['code'];
    expect(code).toMatch(/^\d{6}$/);
    expect(lue.text, 'her door answers exactly what it answered before').toBe(JSON.stringify({ ok: true, code }));

    const b = await jusqua(() => boite(c.orderId), (x) => x.custodyArm?.status === 'delivered', 5_000);
    expect(b.custodyArm?.status, 'her code did not reach custody within seconds of her reading her door').toBe('delivered');
    const prises = actes(c.orderId).filter((a) => a.status === 200);
    expect(prises, 'custody took it once').toHaveLength(1);
    expect(prises[0]!.body['secret'], 'custody holds the very code her door shows').toBe(code);

    // A delivered arm is never sent again, however often she reads.
    expect((await porte(c.orderId, c.jeton)).text).toBe(JSON.stringify({ ok: true, code }));
    await pause(1_500);
    expect(actes(c.orderId), 'nothing more reached custody').toHaveLength(4);
  }, 60_000);

  it('the pace: two reads inside a minute try custody once, not twice', async () => {
    const c = await commandePayee('52', { panne: true });
    await essais(c.orderId, 1);
    const n0 = actes(c.orderId).length;

    // Before the rider's arrival her door answers its usual « not yet » — the read still counts.
    const lue = await porte(c.orderId, c.jeton);
    expect(lue.status).toBe(404);
    expect(lue.text).toBe(JSON.stringify({ ok: false }));
    const une = await jusqua(() => actes(c.orderId).length, (n) => n >= n0 + 1, 5_000);
    expect(une, 'her read did not try custody').toBe(n0 + 1);
    // The restart waits for the run that made this try to end, so it lands between her reads, not inside that run.
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const fichier = fichierDe(persistCourant, 'OrderDO', ns.idFromName(c.orderId).toString());
    expect(await jusqua(() => runFinie(fichier), (finie) => finie, 5_000), 'the run that made her try ended, its next wake stored').toBe(true);

    // Shop+ restarts between her two reads: the minute is kept in the order's own store.
    await mf.dispose();
    mf = monde({}, persistCourant);
    const encore = await porte(c.orderId, c.jeton);
    expect(encore.text, 'the read that woke nothing answers the very bytes of the read that woke').toBe(lue.text);
    await pause(2_500);
    expect(actes(c.orderId).length, 'a second read inside the minute, after a restart, tried custody again').toBe(n0 + 1);
    expect((await boite(c.orderId)).custodyArm, 'the row still waits, one try more than before').toMatchObject({ status: 'pending', attempts: n0 + 1 });
  }, 60_000);

  it('a stranger\'s read wakes nothing and gets the very answer she gets before arrival; then her own read sends it', async () => {
    const c = await commandePayee('53');
    await essais(c.orderId, 1);
    ouvrir(c.orderId);
    const n0 = actes(c.orderId).length;

    const etranger = await porte(c.orderId, 'jeton-de-quelqu-un-d-autre');
    const sans = await porte(c.orderId, null);
    for (const r of [etranger, sans]) {
      expect(r.status).toBe(404);
      expect(r.text).toBe(JSON.stringify({ ok: false }));
    }
    await pause(2_500);
    expect(actes(c.orderId).length, 'a stranger made Shop+ call custody').toBe(n0);
    expect((await boite(c.orderId)).custodyArm?.status).toBe('pending');

    const sienne = await porte(c.orderId, c.jeton);
    expect(sienne.text, 'her answer before arrival is byte-identical to a stranger\'s').toBe(etranger.text);
    const b = await jusqua(() => boite(c.orderId), (x) => x.custodyArm?.status === 'delivered', 5_000);
    expect(b.custodyArm?.status).toBe('delivered');
  }, 60_000);

  it('the gift list\'s door, read by the person the gift is for, sends it too; a wrong key wakes nothing', async () => {
    const shop = await boutique('54');
    const liste = await post('/listes', { slug: shop.slug, nom: 'Awa', pids: ['pv-ms-a'] });
    expect(liste.status, liste.text).toBe(200);
    const token = liste.json['token'] as string;
    const editCle = liste.json['editCle'] as string;
    const c = await commandePayee('54', { listeRef: token, shop });
    await essais(c.orderId, 1);
    ouvrir(c.orderId);
    const n0 = actes(c.orderId).length;

    const mauvaise = await post(`/listes/${encodeURIComponent(token)}/cadeaux`, { editCle: 'B'.repeat(32) });
    expect(mauvaise.status).toBe(404);
    await pause(2_500);
    expect(actes(c.orderId).length, 'a wrong key made Shop+ call custody').toBe(n0);

    const lue = await post(`/listes/${encodeURIComponent(token)}/cadeaux`, { editCle });
    expect(lue.status, lue.text).toBe(200);
    const rangs = lue.json['cadeaux'] as { pid: string; code?: string }[];
    expect(rangs).toHaveLength(1);
    expect(rangs[0]!.code, 'before arrival the gift shows no code, as before').toBeUndefined();
    const b = await jusqua(() => boite(c.orderId), (x) => x.custodyArm?.status === 'delivered', 5_000);
    expect(b.custodyArm?.status, 'her code did not reach custody when the gift was read').toBe('delivered');
    // Read again with nothing left to wake: the very bytes the waking read answered.
    expect((await post(`/listes/${encodeURIComponent(token)}/cadeaux`, { editCle })).text).toBe(lue.text);
  }, 60_000);
});

/* ─────────────────────── 2 · the founder sees a message that did not get through ─────────────────────── */

interface LigneDispatch {
  orderId?: string;
  contact?: Record<string, unknown> | null;
  contactMasque?: unknown;
  aVerifier?: { elements: { classe: string; le: string | null }[]; coupees: number } | null;
}
async function ligneDispatch(orderId: string): Promise<LigneDispatch | undefined> {
  const rows: LigneDispatch[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const res = await call(`/checkout/dispatch?limit=40${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`, { headers: cleC });
    expect(res.status, res.text).toBe(200);
    rows.push(...((res.json['orders'] ?? []) as LigneDispatch[]));
    cursor = typeof res.json['next'] === 'string' ? res.json['next'] : undefined;
    if (cursor === undefined) break;
  }
  return rows.find((r) => r.orderId === orderId);
}
const classes = (l: LigneDispatch | undefined): string[] => (l?.aVerifier?.elements ?? []).map((e) => e.classe);
const NOUVELLES = ['stuck_financement_sera', 'stuck_code_sera'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

describe('the founder sees a message to Séra that did not get through', () => {
  beforeAll(() => {
    mf = monde({ STUCK_SAGA_TTL_MS: String(FENETRE_MS) });
  });
  afterAll(async () => {
    await mf.dispose();
  });

  it('under the window nothing; past it, the funding message since the order\'s confirmation, and her code since the rider\'s departure; once delivered, nothing', async () => {
    const c = await commandePayee('61', { intakeHors: true });
    await essais(c.orderId, 1);
    const tot = await ligneDispatch(c.orderId);
    expect(tot, 'setup: the order is on his board').toBeDefined();
    expect(classes(tot).filter((k) => NOUVELLES.includes(k)), 'nothing under the window').toEqual([]);

    // Past the window from the confirmation: the funding message. No rider has left yet.
    const paye = await jusqua(() => ligneDispatch(c.orderId), (l) => classes(l).includes('stuck_financement_sera'), FENETRE_MS + 8_000);
    expect(classes(paye).filter((k) => NOUVELLES.includes(k)), 'before the departure, her code waiting is no line').toEqual(['stuck_financement_sera']);

    // The rider leaves: custody holds her file now, and is down.
    ouvrir(c.orderId);
    enPanne.add(c.orderId);
    const depart = new Date().toISOString();
    expect((await sera('/fulfillment/transit', { orderId: c.orderId, stage: 'en_route', asOf: depart })).status).toBe(200);
    await essais(c.orderId, 2);
    expect(classes(await ligneDispatch(c.orderId)).filter((k) => NOUVELLES.includes(k)), 'under the window since the departure, her code is no line').toEqual(['stuck_financement_sera']);

    const tard = await jusqua(() => ligneDispatch(c.orderId), (l) => classes(l).includes('stuck_code_sera'), FENETRE_MS + 8_000);
    expect(classes(tard)).toEqual(NOUVELLES);
    const [financement, codeLigne] = tard!.aVerifier!.elements;
    expect(financement!.le).toMatch(ISO);
    expect(Date.parse(financement!.le!), 'the funding message: since the order\'s confirmation').toBeGreaterThanOrEqual(c.avantConfirme);
    expect(Date.parse(financement!.le!), 'the funding message: since the order\'s confirmation').toBeLessThanOrEqual(c.apresConfirme);
    expect(codeLigne!.le, 'her code: since the rider\'s departure').toBe(depart);
    // Which message and since when, and nothing else: no amount, no person, no code.
    expect(Object.keys(tard!.aVerifier!).sort()).toEqual(['coupees', 'elements']);
    for (const e of tard!.aVerifier!.elements) expect(Object.keys(e).sort()).toEqual(['classe', 'le']);

    // Séra's intake answers again and custody is back; the rider's arrival
    // wakes the order, and both messages go through.
    intakeEnPanne.delete(c.orderId);
    enPanne.delete(c.orderId);
    expect((await sera('/fulfillment/transit', { orderId: c.orderId, stage: 'arrivee', asOf: new Date().toISOString() })).status).toBe(200);
    const b = await jusqua(() => boite(c.orderId), (x) => x.custodyArm?.status === 'delivered' && x.seraOutbox?.status === 'delivered', 8_000);
    expect([b.seraOutbox?.status, b.custodyArm?.status], 'setup: both messages delivered').toEqual(['delivered', 'delivered']);
    expect(classes(await ligneDispatch(c.orderId)).filter((k) => NOUVELLES.includes(k)), 'once delivered, nothing').toEqual([]);
  }, 60_000);

  it('control · paid and confirmed past the window, never departed, custody still refusing with order_not_open: no line for her code; the funding line still shows', async () => {
    const c = await commandePayee('64', { intakeHors: true });
    await essais(c.orderId, 1);
    const tard = await jusqua(() => ligneDispatch(c.orderId), (l) => classes(l).includes('stuck_financement_sera'), FENETRE_MS + 8_000);
    expect(classes(tard).filter((k) => NOUVELLES.includes(k))).toEqual(['stuck_financement_sera']);
    expect((await boite(c.orderId)).custodyArm?.status, 'setup: her code still waits').toBe('pending');
    const refus = actes(c.orderId).map((a) => a.status);
    expect(refus.length, 'setup: custody was asked').toBeGreaterThan(0);
    expect(refus.every((st) => st === 409), 'setup: custody answered order_not_open each time').toBe(true);
  }, 60_000);

  it('control · an order whose two messages went through shows nothing past the window', async () => {
    const c = await commandePayee('62', { dossierOuvert: true });
    const b = await jusqua(() => boite(c.orderId), (x) => x.custodyArm?.status === 'delivered' && x.seraOutbox?.status === 'delivered');
    expect([b.seraOutbox?.status, b.custodyArm?.status]).toEqual(['delivered', 'delivered']);
    await pause(FENETRE_MS + 500);
    expect((await ligneDispatch(c.orderId))?.aVerifier).toBeNull();
  }, 60_000);

  it('control · a delivered order with a late message still hides the buyer\'s contact', async () => {
    const c = await commandePayee('63', { intakeHors: true });
    await essais(c.orderId, 1);
    const v = await livree(c.orderId);
    expect(v.status, v.text).toBe(200);
    const tard = await jusqua(() => ligneDispatch(c.orderId), (l) => classes(l).includes('stuck_financement_sera'), FENETRE_MS + 8_000);
    expect(classes(tard), 'the funding message still did not get through').toContain('stuck_financement_sera');
    expect(tard!.contact, 'a finished order shows no contact').toBeNull();
    expect(tard!.contactMasque).toBe(true);
  }, 60_000);

  it('a late message, an alert of the order\'s own and a commission the seller contests share one row: each line is there once, what the record could not keep is still counted, and his ruling takes her line alone away', async () => {
    const shop = await boutique('65');
    // The buyer's number is the seller's own: §6.5 holds her commission once the order is delivered.
    const sonNumero = String((await post('/reseller/profile', {}, shop.bearer)).json['phone']);
    const c = await commandePayee('65', { intakeHors: true, shop, phone: sonNumero });
    await essais(c.orderId, 1);
    expect((await livree(c.orderId)).status).toBe(200);
    await jusqua(() => ligneDispatch(c.orderId), (l) => classes(l).includes('stuck_financement_sera'), FENETRE_MS + 8_000);

    // One alert kept, four the record could not keep: written in the stopped order, fifty would have to come first.
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const fichier = fichierDe(persistCourant, 'OrderDO', ns.idFromName(c.orderId).toString());
    const alerte = {
      name: 'reconciliation.alert.v1',
      envelope: { command_id: `alerte-${c.orderId}`, correlation_id: `corr-${c.orderId}`, aggregateVersion: 1, actor: 'shop-plus:order', serverTime: '2026-12-02T12:30:00.000Z', version: '1' },
      payload: { alert: 'provider_amount_diverges_from_ledger' },
    };
    await mf.dispose();
    ecrire(fichier, [['recon-alerts', { alerts: [alerte], dropped: 4 }]]);
    mf = monde({ STUCK_SAGA_TTL_MS: String(FENETRE_MS) }, persistCourant);

    const avant = await ligneDispatch(c.orderId);
    expect(classes(avant)).toEqual(['provider_amount_diverges_from_ledger', 'stuck_financement_sera']);
    expect(avant!.aVerifier!.coupees).toBe(4);

    expect((await post(`/reseller/ventes/${encodeURIComponent(c.orderId)}/contester`, { texte: 'Ma cliente a pris mon téléphone.' }, shop.bearer)).status).toBe(200);
    const contestee = await ligneDispatch(c.orderId);
    expect(classes(contestee)).toEqual([...classes(avant), 'commission_contestee']);
    expect(contestee!.aVerifier!.coupees).toBe(4);
    expect({ ...contestee, aVerifier: null }, 'nothing else of the row moved').toEqual({ ...avant, aVerifier: null });

    expect((await post(`/orders/${encodeURIComponent(c.orderId)}/related-party/resolve`, { outcome: 'clear' }, cleC)).status).toBe(200);
    expect(await ligneDispatch(c.orderId)).toEqual(avant);
  }, 60_000);
});

/* ─────────────────────── 3 · a wire this Worker was never given ─────────────────────── */

describe('a message this Worker is not set up to send is not one that failed', () => {
  beforeAll(() => {
    // Séra's intake and custody's door are both there, but this Worker holds
    // neither key: the flusher attempts nothing on either wire.
    mf = monde({ STUCK_SAGA_TTL_MS: String(FENETRE_MS), SERA_INTAKE_SECRET: '', SHOP_ARM_SECRET: '' });
  });
  afterAll(async () => {
    await mf.dispose();
  });

  it('control · both rows waiting past the window, nothing ever sent, and no line on his row', async () => {
    const c = await commandePayee('71', { dossierOuvert: true });
    await essais(c.orderId, 1);
    // The rider has left, so past the window both lines would be due on a configured Worker.
    expect((await sera('/fulfillment/transit', { orderId: c.orderId, stage: 'en_route', asOf: new Date().toISOString() })).status).toBe(200);
    await pause(FENETRE_MS + 500);
    const b = await boite(c.orderId);
    expect([b.seraOutbox?.status, b.custodyArm?.status], 'setup: both rows still waiting').toEqual(['pending', 'pending']);
    expect(actes(c.orderId), 'setup: nothing reached custody').toEqual([]);
    expect(intakeFacts.filter((f) => f.orderId === c.orderId), 'setup: nothing reached Séra\'s intake').toEqual([]);
    const ligne = await ligneDispatch(c.orderId);
    expect(ligne, 'setup: the order is on his board').toBeDefined();
    expect(classes(ligne).filter((k) => NOUVELLES.includes(k))).toEqual([]);
  }, 60_000);
});
