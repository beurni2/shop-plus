import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Miniflare } from 'miniflare';
import {
  DeliveryRefusedEventSchema,
  DeliveryValidatedEventSchema,
  DoorReferenceMessageV1Schema,
  DoorSignalMessageV1Schema,
  DropCodeArmMessageV1Schema,
  FundingMessageV1Schema,
  StockHoldMessageV1Schema,
  StockReleaseMessageV1Schema,
  TransitMessageV1Schema,
  type DeliveryRefusedEvent,
  type DeliveryRefusedPayload,
  type DeliveryValidatedEvent,
  type TransitMessageV1,
} from '@platform/contracts';
import { MockPaymentProvider, MockSeraEligibilityEmitter } from '@shop-plus/commerce-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeSandboxConfirmation } from '../../../scripts/sandbox-payment-confirm.mjs';
import { WEBHOOK_SECRET as REGLE_WEBHOOK_SECRET, offerDouble, porteRegle, regleWorker, type PorteBoutik } from './regle-helpers';
import { OPS_SECRET, seance, boutiqueDe } from './seance';
import { arriveeALaPorte } from './arrivee';

/**
 * ═══ MESSAGES-PARTAGES — every message Shop+ sends or receives at a door
 *     has ONE shape, the canon's, checked at both ends ═══
 *
 * Execution Contract §3: « Producer/consumer conformance tests run in CI. »
 * The approved shapes document: « Each shape is strict. A field the shape
 * does not name is refused by name at the receiver. The sender checks its own
 * message against the same shape before it sends, so a mistake stops in the
 * sender's own tests, not on the road. » — and « What does not change: … any
 * door's answer; any key; any stored record. »
 *
 * The real combined Worker under Miniflare. A SENT message is captured where
 * it leaves — at Séra's intake (a real local origin the Worker's own fetch
 * calls), at custody's binding, at Boutik+'s binding — and parsed with the
 * canon shape; then the same captured body with one field more must fail it.
 * A RECEIVED message is built with the canon type and sent to the real door;
 * its outcome is asked of the order's own book, never of the answer alone.
 *
 * ⚠ THE STAND-INS — their bounds, stated once:
 *   · custody (`CUSTODY` binding): the Bearer first (401), then a bounded
 *     `orderId` (400 `malformed`), as the real produce-shop router; every
 *     course's file is taken as open (Séra opened it at assignment), so each
 *     door answers its success shape — `{ok:true,status:'armed',kind}` for the
 *     arm, `{ok:true,duplicate:false}` for the other two. Every body is
 *     RECORDED before any check: the proof is what left this Worker.
 *   · Séra's intake: a node HTTP origin; the Bearer, then 200
 *     `{ok:true,orderId,applied:true}`. Every body is recorded.
 *   · Boutik+ (`OFFER` binding): the confirmed-order wire answers
 *     `registered`; the two relays record every body before the credential
 *     check, then answer as Boutik+'s doors do (`delivered`; `no_restock`).
 *     The hold doors (second world) are regle-helpers' certified double.
 * None of them judges a shape: that is the Worker's job here, and a stand-in
 * that refused would hide whether the Worker sent at all.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'messages-partages-'));
const T0 = '2026-11-28T08:00:00.000Z';

const WEBHOOK_SECRET = 'test-payment-webhook-secret-mp001';
const BOUTIK_SECRET = 'test-progress-boutik-secret-mp001';
const SERA_SECRET = 'test-progress-sera-secret-mp001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-mp001';
const ARM_SECRET = 'test-shop-arm-secret-mp001';
const SUPPLY_SECRET = 'test-supply-read-secret-mp001';
const INTAKE_SECRET = 'test-sera-intake-secret-mp001';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
/** The supplier's bare reference, as Séra's spine carries it on `delivery.validated.v1`. */
const SUP_REF = 'sup-mp-1';

/** Two articles from ONE supplier (a package when bought together); either sells alone too. */
const SUPPLY = [
  { productVersionId: 'pv-mp-a', offerVersion: 'ov-mp-a', basePrice: 10_000, resellerCommission: 1_000, supplier: 'sup-mp-1', productName: 'Bazin riche' },
  { productVersionId: 'pv-mp-b', offerVersion: 'ov-mp-b', basePrice: 7_000, resellerCommission: 700, supplier: 'sup-mp-1', productName: 'Sac en cuir' },
].map((v) => ({ ...v, available: 30, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));
const PANIER = ['pv-mp-a', 'pv-mp-b'];

/* ─────────────────────────── custody, recording ─────────────────────────── */

const ARM = '/produce-shop/secrets/arm';
const REF = '/produce-shop/door-reference';
const SIGNAL = '/produce-shop/door-signal';
/** Every body custody's three doors received, in order. */
const custodyBodies: { path: string; body: Record<string, unknown> }[] = [];
const recuParCustody = (orderId: string, path: string) =>
  custodyBodies.filter((c) => c.path === path && c.body['orderId'] === orderId).map((c) => c.body);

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
  if (path === ARM) return Response.json({ ok: true, status: 'armed', kind: body['kind'] });
  return Response.json({ ok: true, duplicate: false });
}

/* ─────────────────────────── Séra's intake, a real origin ─────────────────────────── */

/** Every funding or cancel fact the intake received, as parsed from the wire. */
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

/* ─────────────────────────── Boutik+, recording the relays ─────────────────────────── */

const DELIVERED = '/fulfillment/delivered';
const REFUSED = '/fulfillment/delivery-refused';
/** Every relayed event Boutik+'s two doors received, in order. */
const offerBodies: { path: string; body: Record<string, unknown> }[] = [];
const relaye = (orderId: string, path: string) =>
  offerBodies
    .filter((o) => o.path === path && (o.body['payload'] as Record<string, unknown> | undefined)?.['order_id'] === orderId)
    .map((o) => o.body);

async function offer(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
  if (request.method === 'POST' && (path === DELIVERED || path === REFUSED)) {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (body !== null) offerBodies.push({ path, body });
    if (request.headers.get('Authorization') !== `Bearer ${FULFILL_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
    return path === DELIVERED
      ? Response.json({ ok: true, status: 'delivered' })
      : Response.json({ ok: true, status: 'no_restock', faultClass: 'seller' });
  }
  if (path === '/supply-grouping') {
    if (request.headers.get('Authorization') !== `Bearer ${SUPPLY_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const ids = ((await request.json().catch(() => null)) as { productVersionIds?: string[] } | null)?.productVersionIds ?? [];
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
    const { supplier: _cache, ...value } = v;
    return Response.json({ version: 1, asOf: new Date().toISOString(), value });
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

/** The order object's own read or write — its book, never the act's answer. */
async function auDo(orderId: string, path: string, body?: unknown) {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch(
    `https://do${path}`,
    body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) },
  );
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

interface Rang { status?: string; attempts?: number; deliveredAt?: string; fact?: Record<string, unknown> }
interface Boite {
  seraOutbox?: Rang; seraAnnulation?: Rang; livraisonOutbox?: Rang; refusOutbox?: Rang;
  custodyArm?: Rang; doorReferences?: Record<string, Rang>; doorSignal?: Rang;
}
const boite = async (orderId: string) => (await auDo(orderId, '/entry/outbox')).json as Boite;
const audit = async (orderId: string) =>
  (await auDo(orderId, '/entry/audit')).json as { remboursement?: { decision: string; refus: { nature: string } | null } | null };
const lignes = async (orderId: string) =>
  ((await auDo(orderId, '/entry/gains')).json['obligations'] as { party: string; amount: number }[] | undefined) ?? [];

async function jusqua<T>(lire: () => Promise<T> | T, ok: (v: T) => boolean, timeoutMs = 8_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let v = await lire();
  while (!ok(v) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
    v = await lire();
  }
  return v;
}

/** One setup, shared by the tests that read it; run once, on first use. */
function uneFois<T>(f: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | undefined;
  return () => (p ??= f());
}

let keySeq = 0;
const rk = (): string => `rk-mp-${String((keySeq += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

type Mode = 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

async function boutique(n: string): Promise<{ slug: string; resellerId: string }> {
  const S = await seance(mf, `mp${n}`);
  const B = boutiqueDe(S, 'MP');
  const { shortCode } = B;
  const created = await post('/storefronts', {
    commandId: `cmd-create-mp-${n}`, id: B.id, resellerId: S.accountId, shortCode,
    name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-mp-${n}`, at: T0,
  }, S.bearer);
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const [i, v] of SUPPLY.entries()) {
    const pub = await post('/listings', {
      commandId: `cmd-listing-mp-${n}-${i}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion,
      markup: 500, correlationId: `corr-mp-${n}`, at: T0,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  }
  return { slug: shortCode.toLowerCase(), resellerId: S.accountId };
}

async function devis(shop: { slug: string; resellerId: string }, pid: string, mode: Mode, panier?: string[]) {
  const res = await post('/checkout/quote', {
    slug: shop.slug, pid, paymentMode: mode, zoneTo: 'Ouagadougou', attributionResellerId: shop.resellerId,
    requestKey: rk(), ...(panier !== undefined ? { panier } : {}),
  });
  if (res.status !== 200) throw new Error(`setup: quote ${res.status} ${res.text}`);
  return res.json as { quoteId: string; amountPaidAtCheckout: number; amountDueAtDelivery: number };
}

async function reserver(quoteId: string, holderRef: string): Promise<void> {
  const res = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${rk()}`, holderRef });
  if (res.status !== 200) throw new Error(`setup: reserve ${res.status} ${res.text}`);
}

/** One article, alone, paid whole at checkout: the orderId and HER token. */
async function commandePayee(n: string): Promise<{ orderId: string; jeton: string }> {
  const shop = await boutique(n);
  const q = await devis(shop, 'pv-mp-a', 'FULL_PREPAY');
  const holderRef = `holder-mp-${n}`;
  await reserver(q.quoteId, holderRef);
  const orderId = `ord-${q.quoteId}`;
  const ordered = await post('/checkout/order', {
    quoteId: q.quoteId, holderRef, commandId: `cmd-order-mp-${n}`,
    contact: { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'près du marché' },
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${ordered.text}`);
  const jeton = ordered.json['buyerRef'];
  if (typeof jeton !== 'string') throw new Error('setup: no buyer token');
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId, paymentAttemptId: ((await auDo(orderId, '/entry/audit')).json['legKeys'] as Record<string, string>)['checkout']!,
    amount: q.amountPaidAtCheckout, correlationId: `corr-${orderId}`, requestedAtIso: T0,
  });
  const paid = await post('/checkout/webhook/payment', provider.webhookDeliveryPlan()[0]!.event, signe);
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${paid.text}`);
  return { orderId, jeton };
}

/** Two articles of one package, paid at the door: the checkout leg paid, the door chosen, then the door payment confirmed. */
async function colisPayeALaPorte(n: string) {
  const DOOR: Mode = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
  const shop = await boutique(n);
  const [qa, qb] = [await devis(shop, 'pv-mp-a', DOOR, PANIER), await devis(shop, 'pv-mp-b', DOOR, PANIER)];
  const holderRef = `holder-mp-${n}`;
  for (const q of [qa, qb]) await reserver(q.quoteId, holderRef);
  const [oa, ob] = [`ord-${qa.quoteId}`, `ord-${qb.quoteId}`];
  const paid = await post('/checkout/group', {
    quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: `cmd-colis-mp-${n}`,
    contact: { phone: '70 44 55 66', quartier: 'Dassasgho', repere: 'la boutique bleue' },
  });
  if (paid.status !== 200) throw new Error(`setup: group ${paid.status} ${paid.text}`);
  const groupId = String(paid.json['groupId']);
  const packageId = (paid.json['colis'] as { packageId: string }[])[0]!.packageId;
  const k = await call(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, { headers: signe });
  const charge = await post('/checkout/webhook/payment', composeSandboxConfirmation(groupId, qa.amountPaidAtCheckout + qb.amountPaidAtCheckout, new Date().toISOString(), k.json['legKey']), signe);
  if (charge.status !== 200) throw new Error(`setup: checkout leg ${charge.status} ${charge.text}`);
  const collectId = `${groupId}-porte-1`;
  for (const id of [oa, ob]) await arriveeALaPorte(mf, id);
  const porte = await post(`/checkout/group/${groupId}/porte`, { packageId, orderIds: [oa, ob], holderRef, commandId: `cmd-porte-mp-${n}` });
  if (porte.status !== 200) throw new Error(`setup: porte ${porte.status} ${porte.text}`);
  const kd = await call(`/checkout/webhook/leg-key/${encodeURIComponent(collectId)}?leg=door`, { headers: signe });
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({ orderId: collectId, paymentAttemptId: String(kd.json['legKey']), amount: qa.amountDueAtDelivery + qb.amountDueAtDelivery, correlationId: `corr-${collectId}`, requestedAtIso: T0, legType: 'door' });
  const event = provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1')!.event;
  const door = await post('/checkout/webhook/door', event, signe);
  if (door.status !== 200) throw new Error(`setup: door leg ${door.status} ${door.text}`);
  return { oa, ob, collectId };
}

const sera = (path: string, body: unknown) =>
  post(path, body, { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` });
const boutik = (path: string, body: unknown) =>
  post(path, body, { 'Content-Type': 'application/json', Authorization: `Bearer ${BOUTIK_SECRET}` });
const reponse = (r: { status: number; text: string }) => `${r.status} ${r.text}`;

/** The shape check both halves of every sender test run. */
interface Forme { safeParse(v: unknown): { success: boolean; error?: { issues: unknown } } }
function tientSaForme(forme: Forme, body: Record<string, unknown> | undefined, quoi: string): void {
  expect(body, `${quoi}: the message left this Worker`).toBeDefined();
  const lu = forme.safeParse(body);
  expect(lu.success, `${quoi} parses its canon shape: ${JSON.stringify(lu.error?.issues)}`).toBe(true);
  expect(forme.safeParse({ ...body, champ_en_trop: 1 }).success, `${quoi} with one field more fails its shape`).toBe(false);
}

/* ─────────────── the canon messages a door receives, built with the canon types ─────────────── */

const enveloppe = (orderId: string, commandId: string) => ({
  command_id: commandId, correlation_id: `corr-${orderId}`, aggregateVersion: 9,
  actor: 'custody-service:e1', serverTime: '2026-11-28T12:00:00.000Z', version: '1',
});
const valide = (orderId: string): DeliveryValidatedEvent => ({
  name: 'delivery.validated.v1',
  envelope: enveloppe(orderId, `eligibility-${orderId}`),
  payload: {
    order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`,
    result: 'validated', settlement_eligibility: true, supplier_ref: SUP_REF,
  },
});
/** The four forms Séra's spine emits, each with the refund it opens. */
const FORMES: { forme: string; nature: string; payload: (orderId: string) => DeliveryRefusedPayload }[] = [
  {
    forme: 'pickup refusal', nature: 'refus_enlevement',
    payload: (o) => ({ order_id: o, task_id: `task-${o}`, rejection: 'pickup_refusal', fault_class: 'seller', failed_checks: ['article_different'] }),
  },
  {
    forme: 'proof rejected', nature: 'livraison_rejetee',
    payload: (o) => ({ order_id: o, task_id: `task-${o}`, result: 'rejected', reasons: ['photo_illisible'] }),
  },
  {
    forme: 'refused for a fault', nature: 'refus_justifie',
    payload: (o) => ({ order_id: o, task_id: `task-${o}`, rejection: 'valid_rejection', fault_class: 'seller' }),
  },
  {
    forme: 'refused by the buyer', nature: 'refus_acheteur',
    payload: (o) => ({ order_id: o, task_id: `task-${o}`, family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true }),
  },
];
const refusee = (orderId: string, payload: DeliveryRefusedPayload): DeliveryRefusedEvent => ({
  name: 'delivery.refused.v1',
  envelope: enveloppe(orderId, `refus-${orderId}`),
  payload,
});
const transit = (orderId: string, stage: TransitMessageV1['stage'], asOf: string): TransitMessageV1 => ({ orderId, stage, asOf });
/** A body with one payload field more, or one less — never canon. */
const avecPayload = (event: { payload: object }, extra: Record<string, unknown>) => ({ ...event, payload: { ...event.payload, ...extra } });
const sansPayload = (event: { payload: object }, cle: string) => {
  const payload: Record<string, unknown> = { ...event.payload };
  delete payload[cle];
  return { ...event, payload };
};

/* ─────────────── shared setups: run once, read by several tests ─────────────── */

const seule = uneFois(() => commandePayee('S1'));
const colis = uneFois(() => colisPayeALaPorte('S2'));
const livree = uneFois(async () => {
  const { orderId } = await commandePayee('V1');
  const envoye = valide(orderId);
  const r = await sera('/fulfillment/progress', envoye);
  return { orderId, envoye, r };
});
const refusees = uneFois(async () => {
  const out: { forme: string; nature: string; orderId: string; envoye: DeliveryRefusedEvent; r: { status: number; text: string } }[] = [];
  for (const [i, f] of FORMES.entries()) {
    const { orderId } = await commandePayee(`R${i + 1}`);
    const envoye = refusee(orderId, f.payload(orderId));
    out.push({ forme: f.forme, nature: f.nature, orderId, envoye, r: await sera('/fulfillment/progress', envoye) });
  }
  return out;
});

/* ──────────────────────────────── SENT ──────────────────────────────── */

describe('MESSAGES-PARTAGES — every message Shop+ sends to Séra and custody parses its canon shape, and one field more does not', () => {
  it('the funding fact (FundingMessageV1), an order alone: what reached Séra parses, with no package', async () => {
    const { orderId } = await seule();
    const [fait] = await jusqua(() => recuParSera(orderId, 'funded'), (f) => f.length >= 1);
    expect(fait?.['package'], 'an order alone travels in no package').toBeUndefined();
    tientSaForme(FundingMessageV1Schema, fait, 'funded fact');
    expect((await jusqua(() => boite(orderId), (b) => b.seraOutbox?.status === 'delivered')).seraOutbox).toMatchObject({ status: 'delivered' });
  }, 60_000);

  it('the funding fact (FundingMessageV1), an order in a package: what reached Séra parses, and its package lists it', async () => {
    const { oa, ob } = await colis();
    for (const id of [oa, ob]) {
      const [fait] = await jusqua(() => recuParSera(id, 'funded'), (f) => f.length >= 1);
      expect((fait?.['package'] as { orderIds?: string[] } | undefined)?.orderIds, id).toContain(id);
      tientSaForme(FundingMessageV1Schema, fait, `funded fact of ${id}`);
    }
  }, 60_000);

  it('the cancel fact (FundingMessageV1, cancelled): the supplier refuses a paid order, and what reached Séra parses', async () => {
    const { orderId } = await commandePayee('C1');
    await jusqua(() => recuParSera(orderId, 'funded'), (f) => f.length >= 1);
    const rejet = await boutik('/fulfillment/progress', {
      name: 'fulfillment.rejected.v1',
      envelope: { command_id: `fulfillment-rejected-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 2, actor: 'offer-service:fulfillment', serverTime: '2026-11-28T09:00:00.000Z', version: '1' },
      payload: { orderId, at: '2026-11-28T09:00:00.000Z' },
    });
    expect(rejet.status, rejet.text).toBe(200);
    // A bounded poll, ended as soon as the fact is seen: its alarm runs behind the refund's own wires.
    const [fait] = await jusqua(() => recuParSera(orderId, 'cancelled'), (f) => f.length >= 1, 20_000);
    tientSaForme(FundingMessageV1Schema, fait, 'cancel fact');
    expect((await jusqua(() => boite(orderId), (b) => b.seraAnnulation?.status === 'delivered')).seraAnnulation).toMatchObject({ status: 'delivered' });
  }, 60_000);

  it('the custody arm (DropCodeArmMessageV1): what reached custody parses', async () => {
    const { orderId } = await seule();
    const [arme] = await jusqua(() => recuParCustody(orderId, ARM), (a) => a.length >= 1);
    tientSaForme(DropCodeArmMessageV1Schema, arme, 'arm');
  }, 60_000);

  it('the door reference (DoorReferenceMessageV1): what reached custody parses, naming the collection', async () => {
    const { oa, ob, collectId } = await colis();
    for (const id of [oa, ob]) {
      const [ref] = await jusqua(() => recuParCustody(id, REF), (a) => a.length >= 1);
      expect(ref?.['reference'], id).toBe(collectId);
      tientSaForme(DoorReferenceMessageV1Schema, ref, `door reference of ${id}`);
    }
  }, 60_000);

  it('the door signal (DoorSignalMessageV1): what reached custody parses, carrying the provider\'s own door confirmation', async () => {
    const { oa, ob } = await colis();
    for (const id of [oa, ob]) {
      const [signal] = await jusqua(() => recuParCustody(id, SIGNAL), (a) => a.length >= 1);
      expect((signal?.['event'] as { name?: string } | undefined)?.name, id).toBe('payment.door_leg_confirmed.v1');
      tientSaForme(DoorSignalMessageV1Schema, signal, `door signal of ${id}`);
    }
  }, 60_000);
});

describe('MESSAGES-PARTAGES — the two events Shop+ relays to Boutik+ word for word parse their canon shape', () => {
  it('the delivered relay (DeliveryValidatedEvent): what reached Boutik+ parses, and is the event Séra sent', async () => {
    const { orderId, envoye } = await livree();
    const [relais] = await jusqua(() => relaye(orderId, DELIVERED), (a) => a.length >= 1);
    expect(relais, 'word for word').toEqual(envoye);
    tientSaForme(DeliveryValidatedEventSchema, relais, 'delivered relay');
  }, 60_000);

  it('the refused relay (DeliveryRefusedEvent), each of its four forms: what reached Boutik+ parses, and is the event Séra sent', async () => {
    for (const { forme, orderId, envoye } of await refusees()) {
      const [relais] = await jusqua(() => relaye(orderId, REFUSED), (a) => a.length >= 1);
      expect(relais, `${forme}: word for word`).toEqual(envoye);
      tientSaForme(DeliveryRefusedEventSchema, relais, `refused relay, ${forme}`);
    }
  }, 120_000);

  it('a stored delivered row outside the canon shape (one payload field more) is NEVER relayed: Boutik+ hears nothing, and the row stays waiting', async () => {
    const { orderId } = await commandePayee('X1');
    const stocke = await auDo(orderId, '/entry/eligibility', avecPayload(valide(orderId), { champ_en_trop: 'x' }));
    expect(stocke.status, stocke.text).toBe(200);
    const b = await jusqua(() => boite(orderId), (x) => (x.livraisonOutbox?.attempts ?? 0) >= 1);
    expect(relaye(orderId, DELIVERED), 'Boutik+ never received the non-canon event').toEqual([]);
    expect(b.livraisonOutbox).toMatchObject({ status: 'pending' });
    expect(b.livraisonOutbox!.attempts).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('a stored refused row outside the canon shape (an unreadable form) is NEVER relayed: Boutik+ hears nothing, and the row stays waiting', async () => {
    const { orderId } = await commandePayee('X2');
    const illisible = { ...refusee(orderId, FORMES[2]!.payload(orderId)), payload: { order_id: orderId, task_id: `task-${orderId}`, quoi: 'inconnu' } };
    const stocke = await auDo(orderId, '/entry/course-refusee', illisible);
    expect(stocke.status, stocke.text).toBe(200);
    const b = await jusqua(() => boite(orderId), (x) => (x.refusOutbox?.attempts ?? 0) >= 1);
    expect(relaye(orderId, REFUSED), 'Boutik+ never received the non-canon event').toEqual([]);
    expect(b.refusOutbox).toMatchObject({ status: 'pending' });
    expect(b.refusOutbox!.attempts).toBeGreaterThanOrEqual(1);
  }, 60_000);
});

/* ──────────────────────────────── RECEIVED ──────────────────────────────── */

describe('MESSAGES-PARTAGES — Séra\'s door takes the canon message, and refuses one field more by name', () => {
  it('delivery.validated.v1 as Séra composes it is taken: the book holds the two lines, the supplier\'s named by its reference', async () => {
    const { orderId, r } = await livree();
    expect(reponse(r)).toBe('200 {"ok":true,"status":"recorded","obligations":2}');
    const l = await lignes(orderId);
    expect(l).toHaveLength(2);
    expect(l.map((x) => x.party)).toContain(`supplier:${SUP_REF}`);
  }, 60_000);

  it('delivery.refused.v1, each of its four forms, is taken: the book opens her refund on that form', async () => {
    for (const { forme, nature, orderId, r } of await refusees()) {
      expect(reponse(r), forme).toBe('200 {"ok":true,"status":"recorded"}');
      expect((await audit(orderId)).remboursement, forme).toMatchObject({ refus: { nature } });
    }
  }, 120_000);

  it('the transit mark (TransitMessageV1) as Séra composes it is taken: her order view says the rider left, at Séra\'s instant', async () => {
    const { orderId, jeton } = await commandePayee('T1');
    const asOf = '2026-11-28T11:00:00.000Z';
    const r = await sera('/fulfillment/transit', transit(orderId, 'en_route', asOf));
    expect(reponse(r)).toBe(`200 {"ok":true,"status":"recorded","at":"${asOf}"}`);
    const vue = await call(`/checkout/order/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${jeton}` } });
    expect(vue.json['departedAt']).toBe(asOf);
  }, 60_000);

  it('delivery.validated.v1 with one payload field more is refused 400 by name, and the book records nothing', async () => {
    const { orderId } = await commandePayee('N1');
    const r = await sera('/fulfillment/progress', avecPayload(valide(orderId), { champ_en_trop: 'x' }));
    expect(reponse(r)).toBe('400 {"ok":false,"reason":"event_not_canonical","field":"payload.champ_en_trop"}');
    expect(await lignes(orderId), 'no line was written').toEqual([]);
    expect((await boite(orderId)).livraisonOutbox, 'nothing to relay').toBeUndefined();
  }, 60_000);

  it('delivery.validated.v1 missing a field Séra always sends (task_id) is refused 400 by name, and the book records nothing', async () => {
    const { orderId } = await commandePayee('N2');
    const r = await sera('/fulfillment/progress', sansPayload(valide(orderId), 'task_id'));
    expect(reponse(r)).toBe('400 {"ok":false,"reason":"event_not_canonical","field":"payload.task_id"}');
    expect(await lignes(orderId), 'no line was written').toEqual([]);
  }, 60_000);

  it('delivery.refused.v1 with one payload field more is refused 400 by name, and no refund opens', async () => {
    const { orderId } = await commandePayee('N3');
    const r = await sera('/fulfillment/progress', avecPayload(refusee(orderId, FORMES[2]!.payload(orderId)), { champ_en_trop: 'x' }));
    expect(reponse(r)).toBe('400 {"ok":false,"reason":"event_not_canonical","field":"payload.champ_en_trop"}');
    expect((await audit(orderId)).remboursement ?? null, 'no refund opened').toBeNull();
    expect((await boite(orderId)).refusOutbox, 'nothing to relay').toBeUndefined();
  }, 60_000);

  it('delivery.refused.v1 in none of its four forms is refused 400 by name, and no refund opens', async () => {
    const { orderId } = await commandePayee('N4');
    const r = await sera('/fulfillment/progress', { ...refusee(orderId, FORMES[2]!.payload(orderId)), payload: { order_id: orderId, task_id: `task-${orderId}`, quoi: 'inconnu' } });
    expect(reponse(r)).toBe('400 {"ok":false,"reason":"event_not_canonical","field":"payload.quoi"}');
    expect((await audit(orderId)).remboursement ?? null, 'no refund opened').toBeNull();
    expect((await boite(orderId)).refusOutbox, 'nothing to relay').toBeUndefined();
  }, 60_000);

  it('a transit mark whose orderId is not trimmed is refused 400 by name, and her order view says nothing moved', async () => {
    const { orderId, jeton } = await commandePayee('N5');
    const r = await sera('/fulfillment/transit', { orderId: `${orderId} `, stage: 'en_route', asOf: '2026-11-28T11:00:00.000Z' });
    expect(reponse(r)).toBe('400 {"ok":false,"reason":"malformed","field":"orderId"}');
    const vue = await call(`/checkout/order/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${jeton}` } });
    expect(vue.status, vue.text).toBe(200);
    expect(vue.json['departedAt']).toBeUndefined();
  }, 60_000);

  it('the eligibility stand-in\'s event, at the real door, is taken as Séra\'s own: the book holds the two lines, the supplier\'s named by its reference', async () => {
    const { orderId } = await commandePayee('E1');
    const stand = new MockSeraEligibilityEmitter({});
    stand.recordDelivered(orderId);
    expect(stand.requestValidation({ orderId, correlationId: `corr-${orderId}`, deliveredAtIso: T0, supplierRef: SUP_REF })).toEqual({ outcome: 'accepted' });
    const r = await sera('/fulfillment/progress', stand.eligibilityDeliveryPlan()[0]!.event);
    expect(reponse(r)).toBe('200 {"ok":true,"status":"recorded","obligations":2}');
    expect((await lignes(orderId)).map((x) => x.party)).toContain(`supplier:${SUP_REF}`);
  }, 60_000);
});

describe('MESSAGES-PARTAGES — the two doors keep every refusal they already had, byte for byte', () => {
  const INCONNU = 'ord-mp-inconnu-0001';

  it('/fulfillment/progress: no key 401, the wrong writer 403, the existing 400s without a field name, an unknown order 404', async () => {
    expect(reponse(await post('/fulfillment/progress', valide(INCONNU)))).toBe('401 {"error":"unauthorized"}');
    expect(reponse(await boutik('/fulfillment/progress', valide(INCONNU)))).toBe('403 {"ok":false,"reason":"wrong_writer"}');
    expect(reponse(await boutik('/fulfillment/progress', refusee(INCONNU, FORMES[2]!.payload(INCONNU))))).toBe('403 {"ok":false,"reason":"wrong_writer"}');
    expect(reponse(await sera('/fulfillment/progress', sansPayload(valide(INCONNU), 'supplier_ref')))).toBe('400 {"ok":false,"reason":"event_not_canonical"}');
    expect(reponse(await sera('/fulfillment/progress', avecPayload(valide(INCONNU), { settlement_eligibility: false })))).toBe('400 {"ok":false,"reason":"event_not_canonical"}');
    expect(reponse(await sera('/fulfillment/progress', avecPayload(refusee(INCONNU, FORMES[2]!.payload(INCONNU)), { order_id: '' })))).toBe('400 {"ok":false,"reason":"event_not_canonical"}');
    expect(reponse(await sera('/fulfillment/progress', { ...valide(INCONNU), name: 'delivery.unknown.v1' }))).toBe('400 {"ok":false,"reason":"event_not_canonical"}');
    expect(reponse(await sera('/fulfillment/progress', valide(INCONNU)))).toBe('404 {"ok":false,"reason":"unknown_order"}');
    expect(reponse(await sera('/fulfillment/progress', refusee(INCONNU, FORMES[2]!.payload(INCONNU))))).toBe('404 {"ok":false,"reason":"unknown_order"}');
  }, 60_000);

  it('/fulfillment/transit: no key 401, the wrong writer 403, a non-object 400, an unknown field 400 by name, a bad stage 400, an unknown order 404', async () => {
    const t = transit(INCONNU, 'en_route', '2026-11-28T11:00:00.000Z');
    expect(reponse(await post('/fulfillment/transit', t))).toBe('401 {"error":"unauthorized"}');
    expect(reponse(await boutik('/fulfillment/transit', t))).toBe('403 {"ok":false,"reason":"wrong_writer"}');
    expect(reponse(await sera('/fulfillment/transit', [t]))).toBe('400 {"ok":false,"reason":"malformed"}');
    expect(reponse(await sera('/fulfillment/transit', { ...t, riderId: 'rider-1' }))).toBe('400 {"ok":false,"reason":"unknown_field","field":"riderId"}');
    expect(reponse(await sera('/fulfillment/transit', { ...t, stage: 'livree' }))).toBe('400 {"ok":false,"reason":"malformed"}');
    expect(reponse(await sera('/fulfillment/transit', t))).toBe('404 {"ok":false,"reason":"unknown_order"}');
  }, 60_000);
});

/* ──────────────── SENT to Boutik+'s stock doors (a second world: the first charge times out) ──────────────── */

describe('MESSAGES-PARTAGES — the stock hold and its release to Boutik+ parse their canon shape', () => {
  const HOLD_SECRET = 'test-intake-secret-mp001';
  const porte: PorteBoutik = {
    supplier: false,
    refusals: 0,
    stock: new Map([['pv-rr-1', 5]]),
    holds: new Map(),
    holdCalls: [],
    intakeSecret: HOLD_SECRET,
  };
  let monde: { mf: Miniflare; persist: string } | undefined;
  beforeAll(() => {
    monde = regleWorker({
      persistPrefix: 'messages-partages-stock-',
      bindings: {
        PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNInitiates: 1 }),
        FULFILLMENT_WRITE_SECRET: HOLD_SECRET,
      },
      offer: offerDouble(porte),
    });
  });
  afterAll(async () => {
    await monde?.mf.dispose();
    if (monde !== undefined) rmSync(monde.persist, { recursive: true, force: true });
  });
  const echouee = uneFois(async () => {
    const c = await porteRegle(monde!.mf).creerCommande('0001');
    if (c.state !== 'payment_failed') throw new Error(`setup: the first charge should time out, got ${c.state}`);
    return c;
  });

  it('the stock hold (StockHoldMessageV1): what reached Boutik+ at her order parses', async () => {
    const c = await echouee();
    const hold = (porte.holdCalls ?? []).find((h) => h.road === 'hold' && h.body['orderId'] === c.orderId);
    tientSaForme(StockHoldMessageV1Schema, hold?.body, 'stock hold');
  }, 60_000);

  it('the stock release (StockReleaseMessageV1): what reached Boutik+ after the failed payment parses', async () => {
    const c = await echouee();
    const a = await porteRegle(monde!.mf).jusqua(c.orderId, (x) => x.holdRelease?.status === 'delivered');
    expect(a.holdRelease).toMatchObject({ status: 'delivered' });
    const release = (porte.holdCalls ?? []).find((h) => h.road === 'release' && h.body['reservationId'] === c.firstReservationId);
    tientSaForme(StockReleaseMessageV1Schema, release?.body, 'stock release');
  }, 60_000);
});

/* ──────────────── a STORED row outside its shape: each sender's own check, proven called ──────────────── */

/**
 * A composer that changes one field goes red with or without the sender's
 * check, so the tests above cannot prove that check runs. These plant the row
 * itself. The Worker is stopped; ONE key of the persisted row is renamed at
 * the same length through SQLite (never raw bytes), in the one row stored
 * under its key that names the order; the Worker is booted again on the same
 * storage with every wire live; a real request wakes the order's alarm. Then:
 * nothing left for that wire, the row still waits one attempt further on, and
 * the service's log says `shape_refused` once, at error.
 *
 * WHY A FORGE and not the order's own entry: none of these rows has an entry
 * that stores its message as received — each is composed here from the
 * order's own records (the door signal carries the provider's event, but any
 * event the order applies is an object, which is all its shape asks).
 *
 * The first boot keeps each row waiting by the plain road of a deploy: Séra's
 * intake and custody not wired yet, every refund timing out (so the cancelled
 * order still has something to ask, and its alarm can be woken); in the stock
 * world, Boutik+'s release door answering 503. No app code is replaced.
 */

const RANG = {
  funded: 'sera-funding-outbox',
  cancelled: 'sera-funding-cancel-outbox',
  arm: 'custody-arm-outbox',
  reference: 'custody-door-reference-outbox',
  signal: 'custody-door-signal-outbox',
  release: 'stock-hold-release-outbox',
} as const;

const dossiers: string[] = [];
const vivants = new Set<Miniflare>();
async function arreter(m: Miniflare): Promise<void> {
  vivants.delete(m);
  await m.dispose();
}
afterAll(async () => {
  await Promise.all([...vivants].map((m) => arreter(m)));
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

/** This file's own setup roads, run against another world. Its tests run one after another, so no test of the first world ever sees the swap. */
async function dans<T>(m: Miniflare, f: () => Promise<T>): Promise<T> {
  const ici = mf;
  mf = m;
  try {
    return await f();
  } finally {
    mf = ici;
  }
}

function fichiers(dir: string): string[] {
  return readdirSync(dir).flatMap((nom) => {
    const p = join(dir, nom);
    return statSync(p).isDirectory() ? fichiers(p) : [p];
  });
}

interface Forge { rangs: number; trouve: number; reste: number; pose: number }
/** The anchor matched once, in one row, and reading the row back finds the forged key in its place. */
const UNE_FOIS: Forge = { rangs: 1, trouve: 1, reste: 0, pose: 1 };

/**
 * Rename `de` to `vers` (same length, so the stored value stays valid) in
 * every row stored under `cle` whose bytes name `nomme`; count the rows, the
 * anchors found, and — read back from the store — what is left of each.
 */
function forger(dir: string, cle: string, nomme: string, de: string, vers: string): Forge {
  if (de.length !== vers.length) throw new Error('a forgery must not change length');
  const compte = (texte: string, s: string): number => texte.split(s).length - 1;
  const f: Forge = { rangs: 0, trouve: 0, reste: -1, pose: -1 };
  for (const fichier of fichiers(dir).filter((x) => x.endsWith('.sqlite') && !x.includes('metadata'))) {
    const db = new DatabaseSync(fichier);
    try {
      if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_cf_KV'").all().length === 0) continue;
      const rangs = db.prepare('SELECT key, value FROM _cf_KV').all() as unknown as { key: Uint8Array; value: Uint8Array }[];
      for (const rang of rangs) {
        const texte = Buffer.from(rang.value).toString('latin1');
        if (Buffer.from(rang.key).toString('latin1') !== cle || !texte.includes(nomme)) continue;
        f.rangs += 1;
        f.trouve += compte(texte, de);
        db.prepare('UPDATE _cf_KV SET value = ? WHERE key = ?').run(Buffer.from(texte.split(de).join(vers), 'latin1'), rang.key);
        const relu = db.prepare('SELECT value FROM _cf_KV WHERE key = ?').get(rang.key) as unknown as { value: Uint8Array };
        const texteRelu = Buffer.from(relu.value).toString('latin1');
        f.reste = compte(texteRelu, de);
        f.pose = compte(texteRelu, vers);
      }
    } finally {
      db.close();
    }
  }
  return f;
}

type Ligne = Record<string, unknown>;
/** Every try of one wire, for one order, that this world's log says did not deliver. */
const nonLivres = (recus: string[], outbox: string, orderId: string): Ligne[] =>
  recus
    .flatMap((m): Ligne[] => {
      try {
        const v = JSON.parse(m) as unknown;
        return v !== null && typeof v === 'object' && !Array.isArray(v) ? [v as Ligne] : [];
      } catch {
        return [];
      }
    })
    .filter((l) => l['msg'] === 'outbox_undelivered' && l['outbox'] === outbox && l['orderId'] === orderId);
const refusePourSaForme = (outbox: string, orderId: string, attempts: number): Ligne => ({
  ts: expect.any(String),
  level: 'error',
  correlation_id: `corr-${orderId}`,
  service: 'storefront-service',
  msg: 'outbox_undelivered',
  outbox,
  orderId,
  attempts,
  reason: 'shape_refused',
});

/** The first world's Worker on `dir`, bound as the one above — or with Séra's intake and custody not wired yet. Every refund times out here. */
function bootPlante(dir: string, relie: boolean, lignes?: string[]): Miniflare {
  const m = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
      ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO', PAYMENT_GROUP: 'PaymentGroupDO',
    },
    durableObjectsPersist: dir,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      PROGRESS_WRITE_SECRET: BOUTIK_SECRET,
      SERA_PROGRESS_SECRET: SERA_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET,
      SUPPLY_READ_SECRET: SUPPLY_SECRET,
      PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNRefunds: 1_000 }),
      ...(relie ? { SERA_INTAKE_BASE: intakeBase, SERA_INTAKE_SECRET: INTAKE_SECRET } : {}),
    },
    serviceBindings: { OFFER: offer, ...(relie ? { CUSTODY: custody } : {}) },
    ...(lignes !== undefined
      ? { structuredWorkerdLogs: true, handleStructuredLogs: ({ message }: { message: string }) => { lignes.push(message); } }
      : {}),
  });
  vivants.add(m);
  return m;
}

/** Boutik+'s refusal of a paid order, as its console sends it — and redelivers it. */
const rejete = (orderId: string) => ({
  name: 'fulfillment.rejected.v1',
  envelope: { command_id: `fulfillment-rejected-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 2, actor: 'offer-service:fulfillment', serverTime: '2026-11-28T09:00:00.000Z', version: '1' },
  payload: { orderId, at: '2026-11-28T09:00:00.000Z' },
});
const PARTI = '2026-11-28T11:00:00.000Z';
const depart = (orderId: string) => sera('/fulfillment/transit', transit(orderId, 'en_route', PARTI));

describe('MESSAGES-PARTAGES — a row stored outside its canon shape is never sent: each sender\'s own check runs', () => {
  /** Boot, three orders whose rows wait, stop, forge five rows, boot again with every wire live. */
  const plantes = uneFois(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'messages-partages-plantes-'));
    dossiers.push(dir);
    const premier = bootPlante(dir, false);
    const ids = await dans(premier, async () => {
      const seul = (await commandePayee('P1')).orderId;
      const annule = (await commandePayee('P2')).orderId;
      const rejet = await boutik('/fulfillment/progress', rejete(annule));
      if (rejet.status !== 200) throw new Error(`setup: rejection ${reponse(rejet)}`);
      const { oa, ob, collectId } = await colisPayeALaPorte('P3');
      const attend = async (orderId: string, ok: (b: Boite) => boolean, quoi: string): Promise<void> => {
        if (!ok(await jusqua(() => boite(orderId), ok, 20_000))) throw new Error(`setup: ${quoi} (${orderId})`);
      };
      await attend(seul, (b) => (b.seraOutbox?.attempts ?? 0) >= 1 && (b.custodyArm?.attempts ?? 0) >= 1, 'the funded fact and the arm wait');
      await attend(annule, (b) => b.seraAnnulation?.status === 'pending' && (b.seraAnnulation.attempts ?? 0) >= 1, 'the cancel fact waits');
      for (const id of [oa, ob]) {
        await attend(id, (b) => (b.doorReferences?.[collectId]?.attempts ?? 0) >= 1 && b.doorSignal?.status === 'pending', 'the door rows wait');
      }
      const refund = (await auDo(annule, '/entry/audit')).json['remboursement'] as { lignes?: { etat?: string }[] } | null;
      if (refund?.lignes?.some((l) => l.etat === 'a_demander') !== true) throw new Error('setup: her refund should still wait to be asked');
      return { seul, annule, oa, ob, collectId };
    });
    await arreter(premier);
    const forges = {
      funded: forger(dir, RANG.funded, ids.seul, 'paymentMode', 'paymentModx'),
      arm: forger(dir, RANG.arm, ids.seul, 'kind', 'kinx'),
      cancelled: forger(dir, RANG.cancelled, ids.annule, 'paymentMode', 'paymentModx'),
      reference: forger(dir, RANG.reference, ids.oa, 'orderId', 'orderIx'),
      signal: forger(dir, RANG.signal, ids.ob, 'event', 'evenx'),
    };
    const lignes: string[] = [];
    return { ...ids, forges, lignes, mf: bootPlante(dir, true, lignes) };
  });

  it('the funded fact and the custody arm, each stored outside its shape: nothing reaches Séra or custody, each row waits one attempt further on, and the log says shape_refused once for each', async () => {
    const p = await plantes();
    expect(p.forges.funded, 'the stored funded row: the anchor matched once, and the forge took').toEqual(UNE_FOIS);
    expect(p.forges.arm, 'the stored arm row: the anchor matched once, and the forge took').toEqual(UNE_FOIS);
    const avant = await dans(p.mf, () => boite(p.seul));
    // Read back through the Worker: the funding row is served whole, the forged key on it.
    expect(avant.seraOutbox?.fact).toMatchObject({ orderId: p.seul, status: 'funded', paymentModx: 'FULL_PREPAY' });
    expect(avant.seraOutbox?.fact).not.toHaveProperty('paymentMode');
    expect(avant.seraOutbox?.status).toBe('pending');
    // The arm row is served as its fate only (its fact holds her secret): it still reads, waiting.
    expect(avant.custodyArm?.status).toBe('pending');

    // Séra's rider leaves: a custody row waits, so the order's alarm runs now.
    expect(reponse(await dans(p.mf, () => depart(p.seul)))).toBe(`200 {"ok":true,"status":"recorded","at":"${PARTI}"}`);
    await jusqua(() => [...nonLivres(p.lignes, RANG.funded, p.seul), ...nonLivres(p.lignes, RANG.arm, p.seul)], (l) => l.length >= 2, 20_000);

    expect(recuParSera(p.seul, 'funded'), 'the funded fact outside its shape never reached Séra').toEqual([]);
    // Counted, never shown: an arm body carries her secret.
    expect(recuParCustody(p.seul, ARM).length, 'the arm outside its shape never reached custody').toBe(0);
    const apres = await dans(p.mf, () => boite(p.seul));
    const [fonde, arme] = [avant.seraOutbox!.attempts! + 1, avant.custodyArm!.attempts! + 1];
    expect(apres.seraOutbox).toMatchObject({ status: 'pending', attempts: fonde });
    expect(apres.custodyArm).toMatchObject({ status: 'pending', attempts: arme });
    expect(nonLivres(p.lignes, RANG.funded, p.seul)).toEqual([refusePourSaForme(RANG.funded, p.seul, fonde)]);
    expect(nonLivres(p.lignes, RANG.arm, p.seul)).toEqual([refusePourSaForme(RANG.arm, p.seul, arme)]);
  }, 120_000);

  it('the cancel fact, stored outside its shape: Séra hears the canon funded fact beside it and never the cancel, the row waits one attempt further on, and the log says shape_refused once', async () => {
    const p = await plantes();
    expect(p.forges.cancelled, 'the stored cancel row: the anchor matched once, and the forge took').toEqual(UNE_FOIS);
    const avant = await dans(p.mf, () => boite(p.annule));
    expect(avant.seraAnnulation?.fact).toMatchObject({ orderId: p.annule, status: 'cancelled', paymentModx: 'FULL_PREPAY' });
    expect(avant.seraAnnulation?.fact).not.toHaveProperty('paymentMode');
    expect(avant.seraAnnulation?.status).toBe('pending');

    // Boutik+ redelivers the supplier's refusal: her refund still waits to be asked, so the order's alarm runs now.
    expect(reponse(await dans(p.mf, () => boutik('/fulfillment/progress', rejete(p.annule))))).toBe('200 {"ok":true,"status":"duplicate"}');
    await jusqua(() => nonLivres(p.lignes, RANG.cancelled, p.annule), (l) => l.length >= 1, 20_000);

    expect(recuParSera(p.annule, 'cancelled'), 'the cancel fact outside its shape never reached Séra').toEqual([]);
    tientSaForme(FundingMessageV1Schema, recuParSera(p.annule, 'funded')[0], 'the funded fact beside it, on the same alarm');
    const n = avant.seraAnnulation!.attempts! + 1;
    expect((await dans(p.mf, () => boite(p.annule))).seraAnnulation).toMatchObject({ status: 'pending', attempts: n });
    expect(nonLivres(p.lignes, RANG.cancelled, p.annule)).toEqual([refusePourSaForme(RANG.cancelled, p.annule, n)]);
  }, 120_000);

  it('a door reference and a door signal, each stored outside its shape: custody hears only the other article\'s canon reference, each row waits one attempt further on, and the log says shape_refused once for each', async () => {
    const p = await plantes();
    expect(p.forges.reference, 'the stored door reference row: the anchor matched once, and the forge took').toEqual(UNE_FOIS);
    expect(p.forges.signal, 'the stored door signal row: the anchor matched once, and the forge took').toEqual(UNE_FOIS);
    const [a, b] = [await dans(p.mf, () => boite(p.oa)), await dans(p.mf, () => boite(p.ob))];
    // Both rows are served as their fate only: they still read, waiting.
    expect(a.doorReferences?.[p.collectId]?.status).toBe('pending');
    expect(b.doorSignal?.status).toBe('pending');

    // Séra's rider leaves with each article: a custody row waits, so each order's alarm runs now.
    for (const id of [p.oa, p.ob]) expect(reponse(await dans(p.mf, () => depart(id))), id).toBe(`200 {"ok":true,"status":"recorded","at":"${PARTI}"}`);
    await jusqua(() => [...nonLivres(p.lignes, RANG.reference, p.oa), ...nonLivres(p.lignes, RANG.signal, p.ob)], (l) => l.length >= 2, 20_000);

    // The forged reference names no order, so this collection's references are counted: only the other article's.
    const refs = custodyBodies.filter((c) => c.path === REF && c.body['reference'] === p.collectId).map((c) => c.body);
    expect(refs.map((r) => r['orderId']), 'only the other article\'s reference reached custody').toEqual([p.ob]);
    tientSaForme(DoorReferenceMessageV1Schema, refs[0], 'the other article\'s canon reference, on the same alarm as its signal');
    expect(recuParCustody(p.ob, SIGNAL), 'the signal outside its shape never reached custody').toEqual([]);
    const [nr, ns] = [a.doorReferences![p.collectId]!.attempts! + 1, b.doorSignal!.attempts! + 1];
    expect((await dans(p.mf, () => boite(p.oa))).doorReferences?.[p.collectId]).toMatchObject({ status: 'pending', attempts: nr });
    expect((await dans(p.mf, () => boite(p.ob))).doorSignal).toMatchObject({ status: 'pending', attempts: ns });
    expect(nonLivres(p.lignes, RANG.reference, p.oa)).toEqual([refusePourSaForme(RANG.reference, p.oa, nr)]);
    expect(nonLivres(p.lignes, RANG.signal, p.ob)).toEqual([refusePourSaForme(RANG.signal, p.ob, ns)]);
  }, 120_000);
});

describe('MESSAGES-PARTAGES — a stock release stored outside its canon shape is never sent: its sender\'s check runs', () => {
  const HOLD_SECRET = 'test-intake-secret-mp002';
  /** The certified sandbox's time-out knob: the first charge times out here, the provider took the money. */
  const COLLECTE = { timeoutFirstNInitiates: 1, timeoutCollects: true };
  const porte: PorteBoutik = {
    supplier: false,
    refusals: 0,
    stock: new Map([['pv-rr-1', 5]]),
    holds: new Map(),
    holdCalls: [],
    intakeSecret: HOLD_SECRET,
  };
  const double = offerDouble(porte);
  /** Boutik+'s release door down (503), every other door the certified double: what keeps the row waiting on the first boot. */
  const releaseEnPanne = async (request: Request): Promise<Response> =>
    new URL(request.url).pathname === '/fulfillment/stock-hold/release'
      ? Response.json({ ok: false, reason: 'unavailable' }, { status: 503 })
      : double(request);

  /** The stock world's Worker on `dir`, bound as regle-helpers binds it. */
  function bootStock(dir: string, boutikPlus: (request: Request) => Promise<Response>, lignes?: string[]): Miniflare {
    const m = new Miniflare({
      modules: true,
      scriptPath: SCRIPT,
      durableObjects: {
        STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
        ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
        DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
        DLQ: 'DeadLetterDO',
      },
      durableObjectsPersist: dir,
      bindings: {
        PAYMENT_WEBHOOK_SECRET: REGLE_WEBHOOK_SECRET,
        CHECKOUT_OPS_SECRET: OPS_SECRET,
        PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify(COLLECTE),
        FULFILLMENT_WRITE_SECRET: HOLD_SECRET,
      },
      serviceBindings: { OFFER: boutikPlus },
      ...(lignes !== undefined
        ? { structuredWorkerdLogs: true, handleStructuredLogs: ({ message }: { message: string }) => { lignes.push(message); } }
        : {}),
    });
    vivants.add(m);
    return m;
  }

  /** Boot, a failed payment whose release waits, stop, forge the row, boot again with the release door up. */
  const plantee = uneFois(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'messages-partages-stock-plante-'));
    dossiers.push(dir);
    const premier = bootStock(dir, releaseEnPanne);
    const c = await porteRegle(premier).creerCommande('P01');
    if (c.state !== 'payment_failed') throw new Error(`setup: the first charge should time out, got ${c.state}`);
    const a = await porteRegle(premier).jusqua(c.orderId, (x) => (x.holdRelease?.attempts ?? 0) >= 1);
    if (a.holdRelease?.status !== 'pending') throw new Error('setup: the release should wait');
    const legKey = a.legKeys?.['checkout'];
    if (legKey === undefined) throw new Error('setup: no checkout leg key');
    await arreter(premier);
    const forge = forger(dir, RANG.release, c.firstReservationId, 'reason', 'reasox');
    const lignes: string[] = [];
    return { c, legKey, forge, lignes, mf: bootStock(dir, double, lignes) };
  });

  it('a stock release stored outside its shape: Boutik+ hears no release, the row waits one attempt further on, and the log says shape_refused once', async () => {
    const s = await plantee();
    expect(s.forge, 'the stored release row: the anchor matched once, and the forge took').toEqual(UNE_FOIS);
    const P = porteRegle(s.mf);
    const avant = (await P.audit(s.c.orderId)).holdRelease as (Record<string, unknown> & { attempts: number }) | null | undefined;
    // Read back through the Worker: the row is served whole, the forged key on it.
    expect(avant).toMatchObject({ status: 'pending', reservationId: s.c.firstReservationId, reasox: 'payment_failed' });
    expect(avant).not.toHaveProperty('reason');

    // The provider confirms the charge that timed out here: her refund opens, and the order's alarm runs now.
    const provider = new MockPaymentProvider(COLLECTE);
    const charge = provider.initiateCharge({
      orderId: s.c.orderId, paymentAttemptId: s.legKey, amount: s.c.amount!, correlationId: `corr-${s.c.orderId}`, requestedAtIso: T0, legType: 'checkout',
    });
    expect(charge.outcome, 'the certified mock collected under the key that timed out').toBe('timeout');
    const tard = await P.postWebhook(JSON.stringify(provider.webhookDeliveryPlan()[0]!.event));
    expect(`${tard.status} ${String(safeJson(await tard.text())['status'])}`).toBe('200 applied');
    await jusqua(() => nonLivres(s.lignes, RANG.release, s.c.orderId), (l) => l.length >= 1, 20_000);

    expect(porte.holdCalls!.filter((h) => h.road === 'release'), 'the release outside its shape never reached Boutik+').toEqual([]);
    const n = avant!.attempts + 1;
    expect((await P.audit(s.c.orderId)).holdRelease).toMatchObject({ status: 'pending', attempts: n });
    expect(nonLivres(s.lignes, RANG.release, s.c.orderId)).toEqual([refusePourSaForme(RANG.release, s.c.orderId, n)]);
  }, 120_000);
});
