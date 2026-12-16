import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, cleC, seance, boutiqueDe } from './seance';
import { arriveeALaPorte } from './arrivee';

/**
 * ═══ RENVOI-SERA — THE FOUNDER SENDS AN ORDER TO SÉRA AGAIN ═══
 *
 * Shop+ tells Séra four kinds of facts about a paid order, each on its own
 * at-least-once row: that it is funded (and, for an order refused before its
 * road, that it is cancelled) to Séra's delivery book, and her code and, for a
 * door payment, the provider's door confirmation to her custody file. Each
 * row is marked `delivered` once Séra took it, and never sent again. A Séra
 * book brought back to an earlier moment forgets what it took after that
 * moment; Shop+ has no way to know.
 *
 * So the founder has one act, on his key C beside the refusal door:
 * `POST /checkout/dispatch/:orderId/resend-sera` with `{commandId}`. Every
 * Séra-bound row Shop+ already delivered for that order goes back to waiting,
 * and the order's own alarm sends each again, in the order the alarm always
 * sends them, with its original command id and body. A refused order (the
 * supplier refused it, or its course was refused while custody did not hold
 * her code) gets only its funding facts again, never a custody fact. A lost
 * parcel is refused by name and nothing is sent: a funded fact never goes
 * again for it, and one sent again that is still waiting when the parcel is
 * declared lost stops in the same write. The act is also refused by name when nothing was ever
 * delivered, and when every row it may send is already waiting. A command id
 * answers the same bytes every time. The code is never in an answer or a log
 * line. Custody that still holds her code answers it sent again by replaying
 * its recorded « armed » answer.
 *
 * The real combined Worker under Miniflare. The outcome is asked of what
 * Séra's doors received and answered, and of the order's own rows — the act's
 * answer alone proves nothing.
 *
 * ⚠ THE STAND-INS ANSWER AS SÉRA'S DOORS DO (sera c38d969, read only):
 *   · custody, `/produce-shop/secrets/arm` and `/produce-shop/door-signal`
 *     (services/custody-service/worker/custody-do.ts): a file not opened
 *     answers 409 `order_not_open` and records nothing; every other command
 *     is judged once per `command_id` and its answer recorded (`priorFor`
 *     :2388-2393 — a repeated id with the same content replays the recorded
 *     answer with `duplicate: true`, with other content is 409
 *     `command_id_reused_with_other_content`; the content compared leaves out
 *     the id and the instant, `fingerprint` :890-897, and the arm's code is
 *     compared by its sha-256, `digestSecret`). A door signal whose EVENT was
 *     already taken is absorbed 200 `{ok:true, duplicate:true}`
 *     (custody-spine.ts `consumeDoorPaidSignal` :991-993); one the file is not
 *     awaiting is 409 `door_signal_not_awaited`, recorded like any answer.
 *   · logistics, `/intake/funding` (services/logistics-service/worker/
 *     logistics-do.ts :2261-2355, `financementIgnore` :478-484): a fact with
 *     nothing stored is applied; a cancellation over a funded fact is applied;
 *     an older fact is acknowledged and not applied (`older_fact_ignored`);
 *     a funded fact over a cancellation is acknowledged and not applied
 *     (`order_cancelled`); the same fact again is applied, changing nothing.
 *   · `rembobiner` is the stand-in for a Séra book brought back to before
 *     Shop+'s facts: it forgets the order's recorded commands, code, signals
 *     and funding, and keeps whether the file is open and awaiting.
 * WHAT THEY MAY NEVER CLAIM: anything about the rider, the seal or the
 * ledger. The crossing on the real Séra Workers is traversees.e2e.test.ts.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const T0 = '2026-12-03T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-rs001';
const BOUTIK_SECRET = 'test-progress-write-secret-rs001';
const SERA_SECRET = 'test-progress-sera-secret-rs001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-rs001';
const ARM_SECRET = 'test-shop-arm-secret-rs001';
const SUPPLY_SECRET = 'test-supply-read-secret-rs001';
const INTAKE_SECRET = 'test-sera-intake-secret-rs001';
const SERA_BASE = 'http://sera.test';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const ARM_KIND = ['buyer', 'drop', 'code'].join('_');
const ROUTE = '/checkout/dispatch/:orderId/resend-sera';

const SUPPLY = [
  { productVersionId: 'pv-rs-a', offerVersion: 'ov-rs-a', basePrice: 10_000, resellerCommission: 1_000, productName: 'Bazin riche' },
].map((v) => ({ ...v, available: 40, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));

type Json = Record<string, unknown>;
const sha = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

/* ─────────────────────────── what Séra's doors received, in order ─────────────────────────── */

interface Trace { porte: 'funding' | 'arm' | 'door-signal'; orderId: string; corps: string; status: number; reponse: Json }
const traces: Trace[] = [];
const tracesDe = (orderId: string, porte?: Trace['porte']) => traces.filter((t) => t.orderId === orderId && (porte === undefined || t.porte === porte));

/* ─────────────────────────── custody, as its two Shop+ doors ─────────────────────────── */

interface Dossier {
  ouvert: boolean;
  attendPorte: boolean;
  journal: Map<string, { contenu: string; status: number; body: Json }>;
  codes: Set<string>;
  signaux: Set<string>;
  payeALaPorte: boolean;
}
const dossiers = new Map<string, Dossier>();
const gardeEnPanne = new Set<string>();
function dossier(orderId: string): Dossier {
  let d = dossiers.get(orderId);
  if (d === undefined) {
    d = { ouvert: false, attendPorte: false, journal: new Map(), codes: new Set(), signaux: new Set(), payeALaPorte: false };
    dossiers.set(orderId, d);
  }
  return d;
}
/** The stand-in for a custody file brought back to before Shop+'s facts (bounds above). */
function rembobinerGarde(orderId: string): void {
  const d = dossier(orderId);
  d.journal.clear();
  d.codes.clear();
  d.signaux.clear();
  d.payeALaPorte = false;
}

async function garde(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.headers.get('Authorization') !== `Bearer ${ARM_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Json | null;
  if (body === null || typeof body['orderId'] !== 'string' || typeof body['command_id'] !== 'string' || body['command_id'] === '') {
    return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
  }
  const orderId = body['orderId'] as string;
  const commandId = body['command_id'] as string;
  const d = dossier(orderId);
  const trace = (porte: Trace['porte'], status: number, reponse: Json): Response => {
    traces.push({ porte, orderId, corps: JSON.stringify(body), status, reponse });
    return Response.json(reponse, { status });
  };
  if (gardeEnPanne.has(orderId)) return Response.json({ ok: false }, { status: 500 });
  let contenu: string;
  let porte: Trace['porte'];
  if (path === '/produce-shop/secrets/arm') {
    if (Object.keys(body).sort().join(',') !== 'command_id,kind,orderId,secret' || body['kind'] !== ARM_KIND || typeof body['secret'] !== 'string' || !/^\d{6}$/.test(body['secret'])) {
      return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
    }
    porte = 'arm';
    contenu = JSON.stringify({ kind: 'arm_secret', secretKind: body['kind'], secretDigest: sha(body['secret']) });
  } else if (path === '/produce-shop/door-signal') {
    if (Object.keys(body).sort().join(',') !== 'command_id,event,orderId') return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
    porte = 'door-signal';
    contenu = JSON.stringify({ kind: 'door_signal', event: body['event'] });
  } else {
    return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
  }
  if (!d.ouvert) return trace(porte, 409, { ok: false, reason: 'order_not_open' });
  const prior = d.journal.get(commandId);
  if (prior !== undefined) {
    if (prior.contenu !== contenu) return trace(porte, 409, { ok: false, reason: 'command_id_reused_with_other_content' });
    return trace(porte, prior.status, { ...prior.body, duplicate: true });
  }
  let status: number;
  let reponse: Json;
  if (porte === 'arm') {
    d.codes.add(sha(body['secret'] as string));
    [status, reponse] = [200, { ok: true, status: 'armed', kind: body['kind'] }];
  } else {
    const envelope = ((body['event'] as Json | undefined)?.['envelope'] as Json | undefined)?.['command_id'];
    if (typeof envelope === 'string' && d.signaux.has(envelope)) [status, reponse] = [200, { ok: true, duplicate: true }];
    else if (!d.attendPorte) [status, reponse] = [409, { ok: false, reason: 'door_signal_not_awaited' }];
    else {
      d.signaux.add(String(envelope));
      d.payeALaPorte = true;
      [status, reponse] = [200, { ok: true, duplicate: false }];
    }
  }
  d.journal.set(commandId, { contenu, status, body: reponse });
  return trace(porte, status, reponse);
}

/* ─────────────────────────── Séra's delivery book, its funding door ─────────────────────────── */

const livre = new Map<string, { status: string; asOf: string }>();
const livreEnPanne = new Set<string>();
/** Séra's answer for this order is held open until `lacherSera` is called (then a 503), so a test can act while a send is on the wire. */
let tenue: { orderId: string; lacher: Promise<void> } | null = null;
let tenuesEnVol = 0;
const rembobinerLivre = (orderId: string): void => {
  livre.delete(orderId);
};

async function reseau(request: Request): Promise<Response> {
  const u = new URL(request.url);
  if (u.origin !== SERA_BASE || u.pathname !== '/intake/funding' || request.method !== 'POST') throw new TypeError(`no route to ${u.host}`);
  if (request.headers.get('Authorization') !== `Bearer ${INTAKE_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const corps = await request.text();
  const fait = (() => { try { return JSON.parse(corps) as Json; } catch { return null; } })();
  if (fait === null || typeof fait['orderId'] !== 'string' || typeof fait['asOf'] !== 'string' || (fait['status'] !== 'funded' && fait['status'] !== 'cancelled')) {
    return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
  }
  const orderId = fait['orderId'] as string;
  if (tenue !== null && tenue.orderId === orderId) {
    tenuesEnVol += 1;
    traces.push({ porte: 'funding', orderId, corps, status: 503, reponse: { ok: false } });
    await tenue.lacher;
    return Response.json({ ok: false }, { status: 503 });
  }
  if (livreEnPanne.has(orderId)) return Response.json({ ok: false }, { status: 503 });
  const arrive = { status: fait['status'] as string, asOf: fait['asOf'] as string };
  const garde_ = livre.get(orderId);
  let reponse: Json;
  if (garde_ !== undefined && !(arrive.status === 'cancelled' && garde_.status !== 'cancelled') && Date.parse(arrive.asOf) < Date.parse(garde_.asOf)) {
    reponse = { ok: true, orderId, applied: false, reason: 'older_fact_ignored' };
  } else if (garde_ !== undefined && garde_.status === 'cancelled' && arrive.status !== 'cancelled') {
    reponse = { ok: true, orderId, applied: false, reason: 'order_cancelled' };
  } else {
    livre.set(orderId, arrive);
    reponse = { ok: true, orderId, applied: true };
  }
  traces.push({ porte: 'funding', orderId, corps, status: 200, reponse });
  return Response.json(reponse);
}

/* ─────────────────────────── Boutik+, quiet ─────────────────────────── */

async function offre(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  const single = /^\/supply-projection\/([^/]+)$/.exec(path);
  if (single) {
    const v = SUPPLY.find((x) => x.productVersionId === decodeURIComponent(single[1]!));
    if (v === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
    return Response.json({ version: 1, asOf: new Date().toISOString(), value: v });
  }
  if (request.method === 'POST' && /hold|release/.test(path)) return Response.json({ status: 'held', expiresAt: new Date(Date.now() + 120_000).toISOString() });
  if (request.method === 'POST') return Response.json({ ok: true, status: 'registered' });
  return Response.json({ status: 'not_found' }, { status: 404 });
}

/* ─────────────────────────────── the world ─────────────────────────────── */

const recus: string[] = [];
let mf!: Miniflare;
const persist = mkdtempSync(join(tmpdir(), 'renvoi-sera-'));

function monde(): Miniflare {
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
      PROGRESS_WRITE_SECRET: BOUTIK_SECRET,
      SERA_PROGRESS_SECRET: SERA_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET,
      SUPPLY_READ_SECRET: SUPPLY_SECRET,
      SERA_INTAKE_BASE: SERA_BASE,
      SERA_INTAKE_SECRET: INTAKE_SECRET,
    },
    serviceBindings: { OFFER: offre, CUSTODY: garde },
    outboundService: reseau,
    structuredWorkerdLogs: true,
    handleStructuredLogs: ({ message }: { message: string }) => {
      recus.push(message);
    },
  });
}
beforeAll(() => {
  mf = monde();
});
afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Json {
  try { return JSON.parse(text) as Json; } catch { return {}; }
}
interface Reponse { status: number; text: string; json: Json }
async function appel(path: string, init: RequestInit = {}): Promise<Reponse> {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
const post = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  appel(path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

/** The founder's act, as his console would send it. */
const renvoyer = (orderId: string, corps: unknown, entetes: Record<string, string> = cleC) =>
  post(`/checkout/dispatch/${encodeURIComponent(orderId)}/resend-sera`, corps, entetes);

async function doDe(orderId: string, path: string): Promise<Json> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return safeJson(await (await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`)).text());
}
interface Rang { status?: string; attempts?: number; outcome?: string; reason?: string }
const boite = async (orderId: string) =>
  (await doDe(orderId, '/entry/outbox')) as { seraOutbox?: Rang; seraAnnulation?: Rang; custodyArm?: Rang; doorSignal?: Rang };

async function jusqua<T>(lire: () => Promise<T> | T, ok: (v: T) => boolean, timeoutMs = 10_000): Promise<T> {
  const fin = Date.now() + timeoutMs;
  let v = await lire();
  while (!ok(v) && Date.now() < fin) {
    await new Promise((r) => setTimeout(r, 50));
    v = await lire();
  }
  return v;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
function exiger(ok: boolean, pourquoi: string): void {
  if (!ok) throw new Error(`setup: ${pourquoi}`);
}

let seq = 0;
const rk = (): string => `rk-rs-${String((seq += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

async function boutique(n: string): Promise<{ slug: string; resellerId: string }> {
  const S = await seance(mf, `rs${n}`);
  const B = boutiqueDe(S, 'RS');
  const cree = await post('/storefronts', {
    commandId: `cmd-create-rs-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique des essais', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-rs-${n}`, at: T0,
  }, S.bearer);
  exiger(cree.status === 200, `storefront ${cree.status} ${cree.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  const pub = await post('/listings', {
    commandId: `cmd-listing-rs-${n}`, listingId: `lst-${B.id}-pv-rs-a`, storefrontId: B.id, resellerId: S.accountId,
    productVersionId: 'pv-rs-a', offerVersion: 'ov-rs-a', markup: 500, correlationId: `corr-rs-${n}`, at: T0,
  }, S.bearer);
  exiger(pub.json['status'] === 'published', `listing ${pub.text}`);
  return { slug: B.slug, resellerId: S.accountId };
}

type Mode = 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
interface Commande { orderId: string; holderRef: string }

/** A created order, not paid. */
async function commande(n: string, mode: Mode = 'FULL_PREPAY'): Promise<Commande> {
  const shop = await boutique(n);
  const q = await post('/checkout/quote', { slug: shop.slug, pid: 'pv-rs-a', paymentMode: mode, zoneTo: 'Ouagadougou', attributionResellerId: shop.resellerId, requestKey: rk() });
  exiger(q.status === 200, `quote ${q.status} ${q.text}`);
  const quoteId = q.json['quoteId'] as string;
  const holderRef = `holder-rs-${n}`;
  exiger((await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${rk()}`, holderRef })).status === 200, 'reserve');
  const o = await post('/checkout/order', { quoteId, holderRef, commandId: `cmd-order-rs-${n}`, contact: { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'près du marché' } });
  exiger(o.status === 200, `order ${o.status} ${o.text}`);
  return { orderId: `ord-${quoteId}`, holderRef };
}

/** The provider confirms the checkout leg, composed by the certified mock. */
async function payer(c: Commande): Promise<void> {
  const audit = await doDe(c.orderId, '/entry/audit');
  const lu = await appel(`/checkout/webhook/order/${encodeURIComponent(c.orderId)}`, { headers: signe });
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId: c.orderId, paymentAttemptId: (audit['legKeys'] as Record<string, string>)['checkout']!,
    amount: Number(lu.json['amountPaidAtCheckout']), correlationId: `corr-${c.orderId}`, requestedAtIso: T0,
  });
  const paye = await post('/checkout/webhook/payment', provider.webhookDeliveryPlan()[0]!.event, signe);
  exiger(paye.status === 200, `webhook ${paye.status} ${paye.text}`);
}

/** Her door collection asked, and the provider's door confirmation for it. */
async function confirmationPorte(c: Commande, n: string): Promise<unknown> {
  await arriveeALaPorte(mf, c.orderId);
  const d = await post(`/checkout/order/${encodeURIComponent(c.orderId)}/door-charge`, { holderRef: c.holderRef, commandId: `cmd-door-rs-${n}` });
  exiger(d.status === 200, `door-charge ${d.status} ${d.text}`);
  const audit = await doDe(c.orderId, '/entry/audit');
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId: c.orderId, paymentAttemptId: (audit['legKeys'] as Record<string, string>)['door']!, amount: 10_500,
    correlationId: `corr-${c.orderId}`, requestedAtIso: T0, legType: 'door',
  });
  const plan = provider.webhookDeliveryPlan().find((x) => x.event.name === 'payment.door_leg_confirmed.v1');
  exiger(plan !== undefined, 'the certified mock emitted no door confirmation');
  return plan!.event;
}

/** A paid order whose funding fact and code Séra took. */
async function payeeEtLivree(n: string): Promise<Commande> {
  const c = await commande(n);
  dossier(c.orderId).ouvert = true;
  await payer(c);
  const b = await jusqua(() => boite(c.orderId), (x) => x.seraOutbox?.status === 'delivered' && x.custodyArm?.status === 'delivered');
  exiger(b.seraOutbox?.status === 'delivered' && b.custodyArm?.status === 'delivered', `the two rows of ${c.orderId} were not delivered: ${JSON.stringify(b)}`);
  return c;
}

const sansCode = (t: Trace): string => t.corps;

/* ─────────────────────────────── the door ─────────────────────────────── */

describe('RENVOI-SERA — the door: key C only, one field, the order named by its path', () => {
  it('a preflight and the console\'s key; every other key and method is refused, and nothing is sent', async () => {
    const c = await payeeEtLivree('d1');
    const avant = traces.length;
    const pre = await appel(`/checkout/dispatch/${encodeURIComponent(c.orderId)}/resend-sera`, { method: 'OPTIONS' });
    expect(pre.status).toBe(204);
    for (const entetes of [
      { 'Content-Type': 'application/json' },
      { 'Content-Type': 'application/json', Authorization: 'Bearer pas-la-cle' },
      { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` },
      { 'Content-Type': 'application/json', Authorization: `Bearer ${BOUTIK_SECRET}` },
      { ...signe },
    ]) {
      const r = await renvoyer(c.orderId, { commandId: 'renvoi-d1' }, entetes);
      expect(r.status, JSON.stringify(entetes)).toBe(401);
    }
    expect((await appel(`/checkout/dispatch/${encodeURIComponent(c.orderId)}/resend-sera`, { headers: cleC })).status).toBe(401);
    await pause(300);
    expect(traces.length).toBe(avant);
  });

  it('its one field, checked by name: not an object, no commandId, a commandId out of its alphabet or bound, another field', async () => {
    const c = await payeeEtLivree('d2');
    const avant = traces.length;
    for (const corps of ['pas du json', '[]', 'null', '{}', { commandId: '' }, { commandId: 'a b' }, { commandId: 'x'.repeat(129) }, { commandId: 42 }]) {
      const r = await renvoyer(c.orderId, corps);
      expect(`${r.status} ${r.text}`, JSON.stringify(corps)).toBe('400 {"ok":false,"reason":"malformed"}');
    }
    const autre = await renvoyer(c.orderId, { commandId: 'renvoi-d2', phone: '70 00 00 00' });
    expect(`${autre.status} ${autre.text}`).toBe('400 {"ok":false,"reason":"unknown_field","field":"phone"}');
    expect((await renvoyer(c.orderId, { commandId: 'x'.repeat(128) })).status).toBe(202);
    await pause(300);
    expect(traces.slice(avant).every((t) => t.orderId === c.orderId)).toBe(true);
  });

  it('an order that does not exist → 404 not_found; one never paid → 409 nothing_delivered', async () => {
    expect(`${(await renvoyer('ord-qt-nexistepas', { commandId: 'renvoi-d3' })).status}`).toBe('404');
    expect((await renvoyer('ord-qt-nexistepas', { commandId: 'renvoi-d3' })).json).toEqual({ ok: false, reason: 'not_found' });
    const c = await commande('d3');
    const r = await renvoyer(c.orderId, { commandId: 'renvoi-d3b' });
    expect({ status: r.status, body: r.json }).toEqual({ status: 409, body: { ok: false, reason: 'nothing_delivered' } });
  });

  it('every row still waiting → 409 already_pending, and nothing is sent again', async () => {
    const c = await commande('d4');
    gardeEnPanne.add(c.orderId);
    livreEnPanne.add(c.orderId);
    await payer(c);
    const b = await jusqua(() => boite(c.orderId), (x) => (x.seraOutbox?.attempts ?? 0) >= 1 && (x.custodyArm?.attempts ?? 0) >= 1);
    exiger(b.seraOutbox?.status === 'pending' && b.custodyArm?.status === 'pending', `rows of ${c.orderId}: ${JSON.stringify(b)}`);
    const r = await renvoyer(c.orderId, { commandId: 'renvoi-d4' });
    expect({ status: r.status, body: r.json }).toEqual({ status: 409, body: { ok: false, reason: 'already_pending' } });
    expect(await boite(c.orderId)).toMatchObject({ seraOutbox: { status: 'pending', attempts: b.seraOutbox!.attempts }, custodyArm: { status: 'pending', attempts: b.custodyArm!.attempts } });
  });
});

/* ─────────────────────────────── the act ─────────────────────────────── */

describe('RENVOI-SERA — every fact Séra took goes back to waiting and is sent again, as first sent', () => {
  it('202 queued: the funding fact and her code are sent again, each byte for byte with its original command id, and both rows end delivered', async () => {
    const c = await payeeEtLivree('a1');
    const [fonds1] = tracesDe(c.orderId, 'funding');
    const [code1] = tracesDe(c.orderId, 'arm');
    const avant = await boite(c.orderId);
    const r = await renvoyer(c.orderId, { commandId: 'renvoi-a1' });
    expect({ status: r.status, body: r.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
    await jusqua(() => tracesDe(c.orderId).length, (n) => n >= 4);
    const [, fonds2] = tracesDe(c.orderId, 'funding');
    const [, code2] = tracesDe(c.orderId, 'arm');
    expect(fonds2, 'the funding fact was not sent again').toBeDefined();
    expect(code2, 'her code was not sent again').toBeDefined();
    expect(fonds2!.corps === fonds1!.corps, 'the funding fact sent again is not the one first sent').toBe(true);
    expect(sansCode(code2!) === sansCode(code1!), 'her code sent again is not the command first sent').toBe(true);
    // Séra's answers to a fact it already holds: the same fact applied again, the code's recorded answer replayed.
    expect(fonds2!.reponse).toEqual({ ok: true, orderId: c.orderId, applied: true });
    expect(code2!.reponse).toEqual({ ok: true, status: 'armed', kind: ARM_KIND, duplicate: true });
    const apres = await jusqua(() => boite(c.orderId), (x) => x.seraOutbox?.status === 'delivered' && x.custodyArm?.status === 'delivered');
    expect(apres).toMatchObject({
      seraOutbox: { status: 'delivered', attempts: avant.seraOutbox!.attempts! + 1 },
      custodyArm: { status: 'delivered', attempts: avant.custodyArm!.attempts! + 1 },
    });
  });

  it('a replay of the same command id answers the same bytes and sends nothing again — after a restart too', async () => {
    const c = await payeeEtLivree('a2');
    const premier = await renvoyer(c.orderId, { commandId: 'renvoi-a2' });
    expect(premier.status).toBe(202);
    await jusqua(() => boite(c.orderId), (x) => x.seraOutbox?.status === 'delivered' && x.custodyArm?.status === 'delivered' && tracesDe(c.orderId).length >= 4);
    const envoyes = tracesDe(c.orderId).length;
    const encore = await renvoyer(c.orderId, { commandId: 'renvoi-a2' });
    expect({ status: encore.status, text: encore.text }).toEqual({ status: premier.status, text: premier.text });
    await mf.dispose();
    mf = monde();
    const apresRedemarrage = await renvoyer(c.orderId, { commandId: 'renvoi-a2' });
    expect({ status: apresRedemarrage.status, text: apresRedemarrage.text }).toEqual({ status: premier.status, text: premier.text });
    await pause(500);
    expect(tracesDe(c.orderId).length).toBe(envoyes);
    // A new command id is a new act.
    expect((await renvoyer(c.orderId, { commandId: 'renvoi-a2-bis' })).status).toBe(202);
    await jusqua(() => tracesDe(c.orderId).length, (n) => n >= envoyes + 2);
    expect(tracesDe(c.orderId).length).toBe(envoyes + 2);
  }, 60_000);

  it('Séra\'s books brought back to before the facts: the code and the funding are taken anew, not replayed', async () => {
    const c = await payeeEtLivree('a3');
    rembobinerGarde(c.orderId);
    rembobinerLivre(c.orderId);
    expect(dossier(c.orderId).codes.size).toBe(0);
    const r = await renvoyer(c.orderId, { commandId: 'renvoi-a3' });
    expect(r.status).toBe(202);
    await jusqua(() => tracesDe(c.orderId).length, (n) => n >= 4);
    expect(tracesDe(c.orderId, 'arm')[1]?.reponse).toEqual({ ok: true, status: 'armed', kind: ARM_KIND });
    expect(tracesDe(c.orderId, 'funding')[1]?.reponse).toEqual({ ok: true, orderId: c.orderId, applied: true });
    expect(dossier(c.orderId).codes.size).toBe(1);
    expect(livre.get(c.orderId)?.status).toBe('funded');
  });
});

/* ─────────────────────────────── endings ─────────────────────────────── */

const rejetFournisseur = (orderId: string) => {
  const at = new Date().toISOString();
  return {
    name: 'fulfillment.rejected.v1',
    envelope: { command_id: `ful-rejected-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 2, actor: 'offer-service:fulfillment', serverTime: at, version: '1' },
    payload: { orderId, at },
  };
};
const perdu = (orderId: string) => ({
  name: 'package.lost.v1',
  envelope: { command_id: `lost-${orderId}`, correlation_id: `corr-lost-${orderId}`, aggregateVersion: 1, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1' },
  payload: { orderId, at: new Date().toISOString() },
});
const refusCourse = (orderId: string, payload: Json) => ({
  name: 'delivery.refused.v1',
  envelope: {
    command_id: payload['rejection'] === 'pickup_refusal' ? `pickup-refusal-${orderId}` : `door-valid-rejection-${orderId}`,
    correlation_id: `corr-${orderId}`, aggregateVersion: 3, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1',
  },
  payload: { order_id: orderId, task_id: `task-${orderId}`, ...payload },
});
const PICKUP: Json = { rejection: 'pickup_refusal', fault_class: 'seller', failed_checks: ['emballage_intact'] };
const PORTE: Json = { rejection: 'valid_rejection', fault_class: 'seller' };
const progres = (cle: string, event: unknown) => post('/fulfillment/progress', event, { 'Content-Type': 'application/json', Authorization: `Bearer ${cle}` });

describe('RENVOI-SERA — the endings: a lost parcel is refused by name; a refused order gets only its funding facts again', () => {
  it('the supplier refused, and Séra\'s delivery book forgot the cancellation: 202, the funded fact then the cancelled fact, each as first sent, and nothing to custody', async () => {
    const c = await payeeEtLivree('f1');
    expect((await progres(BOUTIK_SECRET, rejetFournisseur(c.orderId))).json).toMatchObject({ ok: true, status: 'recorded' });
    await jusqua(() => boite(c.orderId), (x) => x.seraAnnulation?.status === 'delivered');
    const premiers = tracesDe(c.orderId);
    const [fonds1, annule1] = tracesDe(c.orderId, 'funding');
    exiger(JSON.parse(annule1!.corps)['status'] === 'cancelled', 'the second funding message is not the cancelled fact');
    const armAvant = (await boite(c.orderId)).custodyArm;
    exiger(armAvant?.status === 'delivered', `custody never took her code: ${JSON.stringify(armAvant)}`);
    rembobinerLivre(c.orderId);
    const r = await renvoyer(c.orderId, { commandId: 'renvoi-f1' });
    expect({ status: r.status, body: r.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
    await jusqua(() => tracesDe(c.orderId).length, (n) => n >= premiers.length + 2);
    await pause(500);
    const renvoyes = tracesDe(c.orderId).slice(premiers.length);
    expect(renvoyes.map((t) => `${t.porte} ${t.porte === 'funding' ? String(JSON.parse(t.corps)['status']) : ''}`.trim())).toEqual(['funding funded', 'funding cancelled']);
    expect(renvoyes[0]!.corps === fonds1!.corps, 'the funded fact sent again is not the one first sent').toBe(true);
    expect(renvoyes[1]!.corps === annule1!.corps, 'the cancelled fact sent again is not the one first sent').toBe(true);
    // Séra's book, brought back to before both, ends where it was: cancelled.
    expect(livre.get(c.orderId)?.status).toBe('cancelled');
    expect((await boite(c.orderId)).custodyArm, 'her code\'s row was touched on a refused order').toEqual(armAvant);
  });

  it('Séra lost the parcel: 409 delivery_ended colis_perdu, nothing is sent and no row moves', async () => {
    const c = await payeeEtLivree('f2');
    // The control: a funded fact Séra already took is left exactly as it was by the loss.
    const financementAvant = (await boite(c.orderId)).seraOutbox;
    expect((await progres(SERA_SECRET, perdu(c.orderId))).json).toMatchObject({ ok: true, status: 'recorded' });
    expect((await boite(c.orderId)).seraOutbox, 'the loss rewrote a funded fact Séra already took').toEqual(financementAvant);
    const avant = tracesDe(c.orderId).length;
    const rangs = await boite(c.orderId);
    const r = await renvoyer(c.orderId, { commandId: 'renvoi-f2' });
    expect({ status: r.status, body: r.json }).toEqual({ status: 409, body: { ok: false, reason: 'delivery_ended', ending: 'colis_perdu' } });
    await pause(500);
    expect(tracesDe(c.orderId).length).toBe(avant);
    expect(await boite(c.orderId)).toMatchObject({ seraOutbox: rangs.seraOutbox, custodyArm: rangs.custodyArm });
  });

  it('Séra lost the parcel while the funded fact sent again was still waiting: it never reaches Séra after the loss, its row reads stopped for the lost parcel, and a second press is refused', async () => {
    const c = await payeeEtLivree('f5');
    const fondsAvant = tracesDe(c.orderId, 'funding').length;
    const attemptsAvant = (await boite(c.orderId)).seraOutbox!.attempts!;
    livreEnPanne.add(c.orderId);
    const r = await renvoyer(c.orderId, { commandId: 'renvoi-f5' });
    expect({ status: r.status, body: r.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
    const enAttente = await jusqua(() => boite(c.orderId), (x) => x.seraOutbox?.status === 'pending' && x.seraOutbox.attempts === attemptsAvant + 1);
    exiger(enAttente.seraOutbox?.status === 'pending' && enAttente.seraOutbox.attempts === attemptsAvant + 1, `the funded fact sent again did not fail once and wait: ${JSON.stringify(enAttente.seraOutbox)}`);
    livreEnPanne.delete(c.orderId);
    expect((await progres(SERA_SECRET, perdu(c.orderId))).json).toMatchObject({ ok: true, status: 'recorded' });
    // The loss opens her refund and wakes the alarm at once; the refund is
    // asked after every Séra wire in the same pass, so once it is asked, the
    // funded fact has had its try.
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const demande = await jusqua(async () => (await ns.get(ns.idFromName(c.orderId)).fetch('https://do/entry/refund-key')).status, (s) => s === 200);
    exiger(demande === 200, `her refund was never asked after the loss (${demande})`);
    expect(tracesDe(c.orderId, 'funding').length, 'a funded fact reached Séra after it lost the parcel').toBe(fondsAvant);
    expect((await boite(c.orderId)).seraOutbox).toMatchObject({ status: 'abandoned', reason: 'colis_perdu', attempts: attemptsAvant + 1, abandonedAt: expect.any(String) });
    const encore = await renvoyer(c.orderId, { commandId: 'renvoi-f5-2' });
    expect({ status: encore.status, body: encore.json }).toEqual({ status: 409, body: { ok: false, reason: 'delivery_ended', ending: 'colis_perdu' } });
    await pause(500);
    expect(tracesDe(c.orderId, 'funding').length, 'a funded fact reached Séra after the second press').toBe(fondsAvant);
  });

  it('a course refused at her door before custody took her code: 202, only the funded fact is sent again, and her code\'s stopped row stays stopped', async () => {
    const c = await commande('f3');
    gardeEnPanne.add(c.orderId);
    await payer(c);
    await jusqua(() => boite(c.orderId), (x) => x.seraOutbox?.status === 'delivered' && (x.custodyArm?.attempts ?? 0) >= 1);
    expect((await progres(SERA_SECRET, refusCourse(c.orderId, PORTE))).json).toMatchObject({ ok: true, status: 'recorded' });
    const armAvant = (await boite(c.orderId)).custodyArm;
    exiger(armAvant?.status === 'abandoned', 'the arm row was not stopped by the refusal');
    // Custody answers again: whatever reaches it now would be recorded.
    gardeEnPanne.delete(c.orderId);
    dossier(c.orderId).ouvert = true;
    const premiers = tracesDe(c.orderId);
    const [fonds1] = tracesDe(c.orderId, 'funding');
    const r = await renvoyer(c.orderId, { commandId: 'renvoi-f3' });
    expect({ status: r.status, body: r.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
    await jusqua(() => tracesDe(c.orderId).length, (n) => n >= premiers.length + 1);
    await pause(500);
    const renvoyes = tracesDe(c.orderId).slice(premiers.length);
    expect(renvoyes.map((t) => `${t.porte} ${t.porte === 'funding' ? String(JSON.parse(t.corps)['status']) : ''}`.trim())).toEqual(['funding funded']);
    expect(renvoyes[0]!.corps === fonds1!.corps).toBe(true);
    expect((await boite(c.orderId)).custodyArm).toEqual(armAvant);
  });

  it('control · refused at pickup after custody took her code: custody keeps her file, so every fact goes again: the funded fact, the cancelled fact, then her code, in that order, each as first sent', async () => {
    const c = await payeeEtLivree('f4');
    expect((await progres(SERA_SECRET, refusCourse(c.orderId, PICKUP))).json).toMatchObject({ ok: true, status: 'recorded' });
    await jusqua(() => boite(c.orderId), (x) => x.seraAnnulation?.status === 'delivered');
    const premiers = tracesDe(c.orderId);
    const [fonds1, annule1] = tracesDe(c.orderId, 'funding');
    const [code1] = tracesDe(c.orderId, 'arm');
    exiger(JSON.parse(annule1!.corps)['status'] === 'cancelled', 'the second funding message is not the cancelled fact');
    const r = await renvoyer(c.orderId, { commandId: 'renvoi-f4' });
    expect({ status: r.status, body: r.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
    await jusqua(() => tracesDe(c.orderId).length, (n) => n >= premiers.length + 3);
    const renvoyes = tracesDe(c.orderId).slice(premiers.length);
    expect(renvoyes.map((t) => `${t.porte} ${t.porte === 'funding' ? String(JSON.parse(t.corps)['status']) : ''}`.trim())).toEqual(['funding funded', 'funding cancelled', 'arm']);
    expect(renvoyes[0]!.corps === fonds1!.corps).toBe(true);
    expect(renvoyes[1]!.corps === annule1!.corps).toBe(true);
    expect(sansCode(renvoyes[2]!) === sansCode(code1!)).toBe(true);
    // Séra's book ends where it was: cancelled.
    expect(livre.get(c.orderId)?.status).toBe('cancelled');
  });
});

/* ─────────────────────────────── the door payment ─────────────────────────────── */

describe('RENVOI-SERA — a door payment: its signal is sent again with its event word for word, under a fresh attempt id', () => {
  it('custody that still holds it absorbs it; custody brought back to before it takes it anew', async () => {
    const c = await commande('p1', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
    const d = dossier(c.orderId);
    d.ouvert = true;
    await payer(c);
    const confirmation = await confirmationPorte(c, 'p1');
    // Paid before the accord: custody records « not awaited » under the first attempt id.
    expect((await post('/checkout/webhook/door', confirmation, signe)).status).toBe(200);
    await jusqua(() => tracesDe(c.orderId, 'door-signal').length, (n) => n >= 1);
    d.attendPorte = true;
    expect((await post('/checkout/webhook/door', confirmation, signe)).status).toBe(200);
    await jusqua(() => boite(c.orderId), (x) => x.doorSignal?.status === 'delivered');
    const premiers = tracesDe(c.orderId, 'door-signal');
    exiger(premiers.at(-1)?.reponse['ok'] === true && d.payeALaPorte, `custody never took the door signal: ${JSON.stringify(premiers.map((t) => t.reponse))}`);
    const ids = new Set(premiers.map((t) => JSON.parse(t.corps)['command_id'] as string));
    const base = (JSON.parse(premiers[0]!.corps)['command_id'] as string).replace(/-a\d+$/, '');

    const r = await renvoyer(c.orderId, { commandId: 'renvoi-p1' });
    expect(r.status).toBe(202);
    await jusqua(() => tracesDe(c.orderId, 'door-signal').length, (n) => n > premiers.length);
    const encore = tracesDe(c.orderId, 'door-signal')[premiers.length]!;
    const lu = JSON.parse(encore.corps) as Json;
    expect(lu['command_id']).toMatch(new RegExp(`^${base}-a\\d+$`));
    expect(ids.has(lu['command_id'] as string), 'the signal was sent again under an attempt id custody already judged').toBe(false);
    expect(lu['event']).toEqual(JSON.parse(premiers[0]!.corps)['event']);
    expect(encore.reponse).toEqual({ ok: true, duplicate: true });
    expect(await jusqua(() => boite(c.orderId), (x) => x.doorSignal?.status === 'delivered')).toMatchObject({ doorSignal: { status: 'delivered', outcome: 'accepted' } });

    rembobinerGarde(c.orderId);
    expect(d.payeALaPorte).toBe(false);
    expect((await renvoyer(c.orderId, { commandId: 'renvoi-p1-bis' })).status).toBe(202);
    await jusqua(() => d.payeALaPorte, (v) => v);
    expect(d.payeALaPorte, 'custody brought back never heard her door payment again').toBe(true);
  }, 60_000);
});

/* ─────────────────────────────── what is written ─────────────────────────────── */

describe('RENVOI-SERA — her code is in no answer and no log line; the service line names the act', () => {
  it('the act\'s answers and every line the runtime wrote hold neither her code nor its digest; one line per act names its route, the order and the status', async () => {
    const c = await payeeEtLivree('j1');
    const code = JSON.parse(tracesDe(c.orderId, 'arm')[0]!.corps)['secret'] as string;
    const reponses = [
      await renvoyer(c.orderId, { commandId: 'renvoi-j1' }, { ...cleC, 'x-correlation-id': 'corr-rs-j1-0001' }),
      await renvoyer(c.orderId, { commandId: 'renvoi-j1' }, { ...cleC, 'x-correlation-id': 'corr-rs-j1-0002' }),
    ];
    await jusqua(() => tracesDe(c.orderId).length, (n) => n >= 4);
    await pause(500);
    for (const r of reponses) {
      expect(r.text.includes(code), 'an answer holds her code').toBe(false);
      expect(r.text.includes(sha(code)), 'an answer holds her code\'s digest').toBe(false);
    }
    expect(recus.filter((m) => m.includes(code)).length, 'a log line holds her code').toBe(0);
    expect(recus.filter((m) => m.includes(sha(code))).length, 'a log line holds her code\'s digest').toBe(0);
    const lignes = recus.flatMap((m) => { try { return [JSON.parse(m) as Json]; } catch { return []; } });
    for (const cid of ['corr-rs-j1-0001', 'corr-rs-j1-0002']) {
      const l = lignes.filter((x) => x['correlation_id'] === cid);
      expect(l, cid).toHaveLength(1);
      expect(l[0]).toMatchObject({ route: ROUTE, method: 'POST', status: 202, orderId: c.orderId });
    }
  });
});

describe('RENVOI-SERA — a parcel declared lost while its fact is on the wire: the loss stands', () => {
  it('the send that was out when the loss landed never writes its copy back, and no « funded » leaves after the loss', async () => {
    const c = await payeeEtLivree('31');
    let lacher!: () => void;
    tenue = { orderId: c.orderId, lacher: new Promise<void>((r) => { lacher = r; }) };
    tenuesEnVol = 0;
    expect((await renvoyer(c.orderId, { commandId: 'renvoi-perte-31' })).status).toBe(202);
    await jusqua(() => tenuesEnVol, (n) => n >= 1);
    expect(tenuesEnVol, 'a send is on the wire').toBeGreaterThanOrEqual(1);
    expect((await progres(SERA_SECRET, perdu(c.orderId))).json).toMatchObject({ ok: true, status: 'recorded' });
    expect((await boite(c.orderId)).seraOutbox?.status).toBe('abandoned');
    const envoisALaPerte = tracesDe(c.orderId, 'funding').length;

    tenue = null;
    lacher();
    await pause(3_000);
    // Asked of the order's own row, and of what reached Séra.
    expect((await boite(c.orderId)).seraOutbox?.status, 'the loss still stands on the row').toBe('abandoned');
    expect(tracesDe(c.orderId, 'funding').length, 'nothing left for Séra after the loss').toBe(envoisALaPerte);
  }, 60_000);
});
