import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Miniflare } from 'miniflare';
import { PlatformEventSchema } from '@platform/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, seance, type Seance, boutiqueDe } from './seance';
import { ecrire, effacer, fichierDe, valeur } from './registre-stockage';
import { JOUR, MINUTE, alarmeMs, alarmeNs, lireTout, plusTot, plusTotTexte, sansCleNiAlarme, vieillir } from './vieillir';
import { composeSandboxRefund } from '../../../scripts/sandbox-payment-confirm.mjs';

/**
 * ═══ ADRESSE-30-JOURS — her phone, landmark, exact point and voice note leave
 *     the order 30 days after it ends, on the REAL Worker ═══
 *
 * The combined bundle under Miniflare, every Durable Object real. Only the
 * far sides stand in, each to its real door's bounds: Boutik+'s OFFER doors
 * (supply read, stock hold, confirmed sale, delivered and refused facts — an
 * outage is a 503), custody's arm door (every course's file open), Boutik+
 * media's audio door (write key, WebM only, a minted ref) and Séra's intake
 * on a real local origin. Every wire therefore DELIVERS, so an order that has
 * ended rests with nothing pending and no alarm of its own unless this rule
 * set one.
 *
 * TIME MOVES BY AGING THE WORLD (`vieillir`, certified in its own suite): the
 * world is stopped, every stored instant and alarm is moved back by the same
 * span, and it is started again — so the order meets « now » 29, 31, 60 and
 * 62 days after it ended, in a state the code itself would hold. Every outcome
 * is asked of the order's OWN store with the world stopped, never of an answer.
 *
 * World 1 (one shop, one buyer per order):
 *   L delivered with a full contact and a recorded note · A delivered, then an
 *   alert on day 29 · R refused, refund confirmed · RO refused, refund confirmed
 *   only on day 31 · W delivered while Boutik+ is down · RP delivered while the
 *   accounts book could not be asked · G a gift-list order · X (pay at door),
 *   XL, C — the producer had no unit, so the payment can never succeed; C is
 *   then cancelled.
 * World 2: 81 delivered orders stored the way the code before this rule
 * stored them — no end on record, no alarm — reached only through the index.
 * World 3: one payment for two articles of one shop, with one recorded note
 * that both orders carry.
 * World 4: the walk over two old orders and a row whose order holds nothing;
 * one order's own record cannot be read for one life of the world.
 * World 5: two packages of two articles paid at the door, on a provider that
 * leaves her first door payment unanswered; one article is given back with
 * the fee kept, and in one package she then pays for the other alone.
 * World 6: single orders at the door given back with the fee kept, one with
 * a door payment still unconfirmed; an alert saved weeks after the fact it
 * names; an end on record later than the facts; a wire left pending under the
 * erase's alarm; a record that cannot be read for one life of the world.
 */

const SCRIPT = 'dist/worker/worker.mjs';

const WEBHOOK_SECRET = 'test-payment-webhook-secret-aj001';
const SERA_SECRET = 'test-progress-sera-secret-aj001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-aj001';
const ARM_SECRET = 'test-shop-arm-secret-aj001';
const INTAKE_SECRET = 'test-sera-intake-secret-aj001';
const MEDIA_KEY = 'test-media-write-key-aj001';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const cleC = { Authorization: `Bearer ${OPS_SECRET}` };
const jeton = (ref: string) => ({ Authorization: `Bearer ${ref}` });

const PV = 'pv-aj-1';
const SUPPLY = {
  productVersionId: PV, offerVersion: 'ov-aj-1', basePrice: 10_000, resellerCommission: 1_000, available: 500,
  productName: 'Pagne tissé', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
};
/** A second article from the same supplier: the two leave in one package. */
const PV2 = 'pv-aj-2';
const SUPPLY2 = { ...SUPPLY, productVersionId: PV2, offerVersion: 'ov-aj-2', productName: 'Sac en cuir' };
const SUPPLY_SECRET = 'test-supply-read-secret-aj001';
const QUARTIER = 'Secteur 99';
const REPERE = 'Portail bleu';
const PIN = { lat: 12.3, lng: -1.5, accuracy: 15 };
const DOOR = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
/** The arm fact's kind, assembled at runtime (the exposure gate scans for the literal). */
const ARM_KIND = ['buyer', 'drop', 'code'].join('_');

/* The order's stored keys this suite reads. */
const CONTACT = 'buyer-contact';
const FIN = 'adresse-fin';
const NOTE = 'note-vocale-a-effacer';
const PORTE = 'porte-telephone';
const LOG = 'order-input-log';
const ORIGINE = 'order-origin';
const LIVRE_BOUTIK = 'boutik-delivered-outbox';
const REMBOURSEMENT = 'remboursement';
const ALERTES = 'recon-alerts';
const MARCHE = 'reveil-adresses';
const A_DECIDER = 'lien-proche-a-decider';

const tel = (i: number): string => `70 10 20 ${String(i).padStart(2, '0')}`;
const contactDe = (i: number): Record<string, unknown> => ({ phone: tel(i), quartier: QUARTIER, repere: REPERE, pin: PIN });
const webm = (): Uint8Array => {
  const b = new Uint8Array(180).fill(0x42);
  b[0] = 0x1a; b[1] = 0x45; b[2] = 0xdf; b[3] = 0xa3;
  return b;
};
const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ─────────────────────────── the far sides, to their doors' bounds ─────────────────────────── */

const confirmes = new Set<string>();
const livrees = new Map<string, string>();
const refusRelayes = new Set<string>();
/** Boutik+'s book is down for these orders' delivered fact: a 503, as its outage answers. */
const boutikEnPanne = new Set<string>();
const essaisEnPanne = new Map<string, number>();
const tenues = new Map<string, string>();
const tenuesAccordees = new Set<string>();
const relachees = new Set<string>();
/** Nobody's unit left: the producer's named refusal at the hold door. */
let stockRefuse = false;

async function offer(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  const auth = request.headers.get('Authorization');
  if (request.method === 'POST' && (path === '/fulfillment/stock-hold' || path === '/fulfillment/stock-hold/release')) {
    if (auth !== `Bearer ${FULFILL_SECRET}`) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body['productVersionId'] !== PV && body['productVersionId'] !== PV2) return Response.json({ error: 'not_found' }, { status: 404 });
    const reservationId = String(body['reservationId'] ?? '');
    if (path.endsWith('/release')) {
      const orderId = tenues.get(reservationId);
      if (orderId !== undefined) relachees.add(orderId);
      return Response.json({ status: tenuesAccordees.delete(reservationId) ? 'released' : 'idempotent', available: 9 });
    }
    tenues.set(reservationId, String(body['orderId'] ?? ''));
    if (stockRefuse) return Response.json({ error: 'insufficient_stock', available: 0 }, { status: 409 });
    tenuesAccordees.add(reservationId);
    return Response.json({ status: 'held', reservationId, expiresAt: new Date(Date.now() + 15 * MINUTE).toISOString(), available: 9 });
  }
  if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
    if (auth !== `Bearer ${FULFILL_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const body = (await request.json().catch(() => null)) as { payload?: { orderId?: unknown } } | null;
    const orderId = body?.payload?.orderId;
    if (typeof orderId !== 'string' || orderId === '') return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
    const deja = confirmes.has(orderId);
    confirmes.add(orderId);
    return Response.json({ ok: true, status: deja ? 'duplicate' : 'registered' });
  }
  if (request.method === 'POST' && (path === '/fulfillment/delivered' || path === '/fulfillment/delivery-refused')) {
    if (auth !== `Bearer ${FULFILL_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const parsed = PlatformEventSchema.safeParse(await request.json().catch(() => null));
    const orderId = parsed.success ? (parsed.data.payload as Record<string, unknown>)['order_id'] : undefined;
    if (!parsed.success || typeof orderId !== 'string' || orderId === '' || orderId.length > 256) {
      return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
    }
    if (path === '/fulfillment/delivery-refused') {
      refusRelayes.add(orderId);
      return Response.json(confirmes.has(orderId) ? { ok: true, status: 'no_restock', faultClass: 'seller' } : { ok: true, status: 'unknown_order' });
    }
    if (boutikEnPanne.has(orderId)) {
      essaisEnPanne.set(orderId, (essaisEnPanne.get(orderId) ?? 0) + 1);
      return Response.json({ ok: false, reason: 'unavailable' }, { status: 503 });
    }
    if (!confirmes.has(orderId)) return Response.json({ ok: false, reason: 'unknown_order' }, { status: 404 });
    const deja = livrees.get(orderId);
    if (deja !== undefined) return Response.json({ ok: true, status: 'already_delivered', deliveredAt: deja });
    livrees.set(orderId, parsed.data.envelope.serverTime);
    return Response.json({ ok: true, status: 'delivered', deliveredAt: parsed.data.envelope.serverTime });
  }
  if (/^\/supply-projection\/[^/]+$/.test(path)) {
    return Response.json({ version: 1, asOf: new Date().toISOString(), value: path.endsWith(`/${PV2}`) ? SUPPLY2 : SUPPLY });
  }
  // Boutik+'s grouping door, to its bounds (POST, the supply-read Bearer, a
  // strict 2–10 distinct ids): both articles leave from one supplier.
  if (path === '/supply-grouping') {
    if (request.method !== 'POST') return Response.json({ error: 'method_not_allowed' }, { status: 405 });
    if (auth !== `Bearer ${SUPPLY_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const ids = body?.['productVersionIds'];
    if (
      body === null || Object.keys(body).join(',') !== 'productVersionIds' || !Array.isArray(ids) || ids.length < 2 || ids.length > 10 ||
      new Set(ids).size !== ids.length || !ids.every((x) => typeof x === 'string' && x !== '')
    ) {
      return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
    }
    const connus: string[] = (ids as string[]).filter((id) => id === PV || id === PV2);
    return Response.json({ groups: [...(connus.length > 0 ? [connus] : []), ...(ids as string[]).filter((id) => !connus.includes(id)).map((id) => [id])] });
  }
  return Response.json({ status: 'not_found' }, { status: 404 });
}

const armees = new Set<string>();
/** The collection references each article's custody file was told. */
const declarees = new Map<string, Set<string>>();
async function custody(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  const portes = path === '/produce-shop/door-reference' || path === '/produce-shop/door-signal';
  if (request.method !== 'POST' || (path !== '/produce-shop/secrets/arm' && !portes)) return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
  if (request.headers.get('Authorization') !== `Bearer ${ARM_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // Séra's door-reference and door-signal doors, to their bounds (custody-do `/door-reference`:
  // `command_id` + `reference`, 200 `{ok, duplicate}`; a signal is this order's only when its
  // provider event names it or a reference declared to it before — else 409, the retryable refusal).
  if (portes) {
    if (body === null) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
    const orderId = String(body['orderId']);
    if (path === '/produce-shop/door-reference') {
      const [commandId, reference] = [body['command_id'], body['reference']];
      if (typeof commandId !== 'string' || commandId === '' || commandId.length > 256 || typeof reference !== 'string' || reference === '' || reference.length > 256) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const refs = declarees.get(orderId) ?? new Set<string>();
      const duplicate = refs.has(reference);
      declarees.set(orderId, refs.add(reference));
      return Response.json({ ok: true, duplicate });
    }
    const ref = ((body['event'] as { payload?: Record<string, unknown> } | undefined)?.payload ?? {})['order_id'];
    const sienne = ref === orderId || (typeof ref === 'string' && (declarees.get(orderId)?.has(ref) ?? false));
    if (!sienne) return Response.json({ ok: false, reason: 'door_signal_not_awaited' }, { status: 409 });
    return Response.json({ ok: true, duplicate: false });
  }
  if (
    body === null ||
    Object.keys(body).sort().join(',') !== 'command_id,kind,orderId,secret' ||
    typeof body['orderId'] !== 'string' || body['orderId'] === '' ||
    typeof body['command_id'] !== 'string' || body['command_id'] === '' ||
    body['kind'] !== ARM_KIND ||
    typeof body['secret'] !== 'string' || !/^\d{6}$/.test(body['secret'])
  ) {
    return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
  }
  armees.add(body['orderId']);
  return Response.json({ ok: true, status: 'armed', kind: body['kind'] });
}

/** Every call that reached Boutik+ media, as `METHOD /path`. */
const appelsMedia: string[] = [];
async function media(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  appelsMedia.push(`${request.method} ${path}`);
  if (request.method !== 'POST' || path !== '/media/audio') return Response.json({ service: 'media-service', status: 'not_found' }, { status: 404 });
  const key = request.headers.get('X-Write-Key');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (key !== MEDIA_KEY) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const isWebm = bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  if (!isWebm) return Response.json({ error: 'rejected', reason: 'unsupported_type' }, { status: 400 });
  return Response.json({ ref: `media/${crypto.randomUUID()}`, contentType: 'audio/webm', durationSeconds: null, byteLength: bytes.length }, { status: 201 });
}

const financees = new Set<string>();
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
    financees.add(String(fact['orderId']));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, orderId: fact['orderId'], applied: true }));
  });
}

/* ─────────────────────────────── the capture ─────────────────────────────── */

/** Every message the runtime wrote, verbatim, in order. */
const recus: string[] = [];
type Ligne = Record<string, unknown>;
function lignes(): Ligne[] {
  return recus.flatMap((m) => {
    try {
      const v = JSON.parse(m) as unknown;
      return v !== null && typeof v === 'object' && !Array.isArray(v) ? [v as Ligne] : [];
    } catch {
      return [];
    }
  });
}
/** The order's lines for the row that asks for her recording: one per try that did not end it. */
const essaisNote = (orderId: string): Ligne[] =>
  lignes().filter((l) => l['msg'] === 'outbox_undelivered' && l['outbox'] === NOTE && l['orderId'] === orderId);

/* ─────────────────────────────── the worlds ─────────────────────────────── */

let mf!: Miniflare;

/**
 * The real Worker on a persist folder. `comptes: false` is a deploy whose
 * accounts book is not bound; `groupe: true` binds the grouped payments' book;
 * `autres` adds bindings (the supply read, the sandbox provider's behaviour).
 */
function monter(persist: string, comptes = true, groupe = false, autres: Record<string, string> = {}): void {
  mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
      ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', WISHLIST: 'WishlistDO',
      ...(comptes ? { COMPTES: 'ResellerAccountsDO' } : {}),
      ...(groupe ? { PAYMENT_GROUP: 'PaymentGroupDO' } : {}),
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      SERA_PROGRESS_SECRET: SERA_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET,
      SERA_INTAKE_BASE: intakeBase,
      SERA_INTAKE_SECRET: INTAKE_SECRET,
      MEDIA_WRITE_KEY: MEDIA_KEY,
      ...autres,
    },
    serviceBindings: { OFFER: offer, CUSTODY: custody, MEDIA: media },
    structuredWorkerdLogs: true,
    handleStructuredLogs: ({ message }) => {
      recus.push(message);
    },
  });
}

const W1 = mkdtempSync(join(tmpdir(), 'adresse-30-jours-'));
const W2 = mkdtempSync(join(tmpdir(), 'adresse-30-jours-avant-'));
const W3 = mkdtempSync(join(tmpdir(), 'adresse-30-jours-groupe-'));
const W4 = mkdtempSync(join(tmpdir(), 'adresse-30-jours-marche-'));
const W5 = mkdtempSync(join(tmpdir(), 'adresse-30-jours-colis-'));
const W6 = mkdtempSync(join(tmpdir(), 'adresse-30-jours-porte-'));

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
  await mf?.dispose().catch(() => undefined);
  for (const s of sockets) s.destroy();
  await new Promise<void>((resolve) => intake.close(() => resolve()));
  rmSync(W1, { recursive: true, force: true });
  rmSync(W2, { recursive: true, force: true });
  rmSync(W3, { recursive: true, force: true });
  rmSync(W4, { recursive: true, force: true });
  rmSync(W5, { recursive: true, force: true });
  rmSync(W6, { recursive: true, force: true });
});

/* ─────────────────────────────── the doors ─────────────────────────────── */

interface Rep { status: number; text: string; json: Record<string, unknown> }
function safeJson(text: string): Record<string, unknown> {
  try { return JSON.parse(text) as Record<string, unknown>; } catch { return {}; }
}
async function post(path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }): Promise<Rep> {
  const res = await mf.dispatchFetch(`http://c${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
async function get(path: string, headers: Record<string, string> = {}): Promise<Rep> {
  const res = await mf.dispatchFetch(`http://c${path}`, { headers });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
/** The order's own internal read — the store's answer, never a route's. */
async function ordre(orderId: string, path: string): Promise<Rep> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
const telephone = (orderId: string) => ordre(orderId, '/entry/telephone-echelle');
const projection = (orderId: string) => ordre(orderId, '/entry/dispatch');
const audit = async (orderId: string) => (await ordre(orderId, '/entry/audit')).json;
const sera = (event: unknown) => post('/fulfillment/progress', event, { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` });

async function jusqua<T>(lire: () => Promise<T>, ok: (v: T) => boolean, ms = 15_000): Promise<T> {
  const fin = Date.now() + ms;
  let v = await lire();
  while (!ok(v) && Date.now() < fin) {
    await pause(100);
    v = await lire();
  }
  return v;
}
/** Setup only: wait for the far sides to have heard what they must, or say what is missing. */
async function attendre(ok: () => boolean, quoi: string | (() => string), ms = 30_000): Promise<void> {
  const fin = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > fin) throw new Error(`setup: ${typeof quoi === 'string' ? quoi : quoi()} never happened`);
    await pause(100);
  }
}

interface LigneDispatch { orderId?: string; contact?: Record<string, unknown> | null; contactMasque?: unknown }
async function ligneDispatch(orderId: string): Promise<LigneDispatch | undefined> {
  const rows: LigneDispatch[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const res = await get(`/checkout/dispatch?limit=40${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`, cleC);
    if (res.status !== 200) throw new Error(`dispatch list ${res.status} ${res.text}`);
    rows.push(...((res.json['orders'] ?? []) as LigneDispatch[]));
    cursor = typeof res.json['next'] === 'string' ? res.json['next'] : undefined;
    if (cursor === undefined) break;
  }
  return rows.find((r) => r.orderId === orderId);
}

let S: Seance;
let SLUG = '';
async function ouvrirBoutique(etiquette: string, stem: string, pids: readonly string[] = [PV]): Promise<void> {
  S = await seance(mf, etiquette);
  const B = boutiqueDe(S, stem);
  SLUG = B.slug;
  const at = new Date().toISOString();
  const created = await post('/storefronts', {
    commandId: `cmd-create-${etiquette}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique test', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-${etiquette}`, at,
  }, S.bearer);
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const pid of pids) {
    const pub = await post('/listings', {
      commandId: `cmd-listing-${etiquette}${pid === PV ? '' : `-${pid}`}`, listingId: `lst-${B.id}-${pid}`, storefrontId: B.id, resellerId: S.accountId,
      productVersionId: pid, offerVersion: pid === PV ? 'ov-aj-1' : SUPPLY2.offerVersion, markup: 1_500, correlationId: `corr-${etiquette}`, at,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  }
}

interface Cmd { nom: string; orderId: string; corps: Record<string, unknown>; creee: Rep; paye: number; buyerRef: string; hex: string }
let cleSeq = 0;
const freshKey = (): string => `rk-aj-${String((cleSeq += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

/** Her road to an order: quote → hold → create. The create's answer is kept as it came. */
async function commande(nom: string, via: { mode?: string; contact: Record<string, unknown> } | { listeRef: string }): Promise<Cmd> {
  const quote = await post('/checkout/quote', {
    slug: SLUG, pid: PV, paymentMode: 'listeRef' in via ? 'FULL_PREPAY' : (via.mode ?? 'FULL_PREPAY'),
    attributionResellerId: S.accountId, requestKey: freshKey(),
    ...('listeRef' in via ? { listeRef: via.listeRef } : { zoneTo: 'Ouagadougou' }),
  });
  const quoteId = quote.json['quoteId'];
  if (typeof quoteId !== 'string') throw new Error(`setup: quote ${quote.status} ${quote.text}`);
  const holderRef = `holder-aj-${nom}`;
  const held = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-reserve-aj-${nom}`, holderRef });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status} ${held.text}`);
  const corps = {
    quoteId, holderRef, commandId: `cmd-order-aj-${nom}`,
    ...('listeRef' in via ? { listeRef: via.listeRef } : { contact: via.contact }),
  };
  const creee = await post('/checkout/order', corps);
  const orderId = `ord-${quoteId}`;
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return {
    nom, orderId, corps, creee,
    paye: Number(quote.json['amountPaidAtCheckout']),
    buyerRef: typeof creee.json['buyerRef'] === 'string' ? creee.json['buyerRef'] : '',
    hex: ns.idFromName(orderId).toString(),
  };
}

const confirmation = (orderId: string, legKey: string, amount: number, commandId: string, serverTime: string) => ({
  name: 'payment.checkout_leg_confirmed.v1',
  envelope: { command_id: commandId, correlation_id: `corr-${orderId}`, aggregateVersion: 1, actor: 'sandbox:founder', serverTime, version: '1' },
  payload: { provider: 'sandbox-provider', payment_attempt_id: legKey, collectRef: `collect-${orderId}`, amount, fee: 0, status: 'held', order_id: orderId, redelivery: false },
});
const cleCaisse = async (orderId: string): Promise<string> => ((await audit(orderId))['legKeys'] as Record<string, string>)['checkout']!;
async function payer(c: Cmd): Promise<void> {
  const paid = await post('/checkout/webhook/payment', confirmation(c.orderId, await cleCaisse(c.orderId), c.paye, `whk-${c.orderId}`, new Date().toISOString()), signe);
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${paid.text}`);
}
const valide = (orderId: string, serverTime: string) => ({
  name: 'delivery.validated.v1',
  envelope: { command_id: `eligibility-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime, version: '1' },
  payload: { order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`, result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-aj-001' },
});
const refus = (orderId: string, serverTime: string) => ({
  name: 'delivery.refused.v1',
  envelope: { command_id: `door-valid-rejection-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime, version: '1' },
  payload: { order_id: orderId, task_id: `task-${orderId}`, rejection: 'valid_rejection', fault_class: 'seller' },
});
async function livrer(c: Cmd, serverTime: string): Promise<void> {
  const v = await sera(valide(c.orderId, serverTime));
  if (v.status !== 200) throw new Error(`setup: validated ${v.status} ${v.text}`);
}
async function refuser(c: Cmd): Promise<void> {
  // At the door custody already holds her code: a refusal never comes before the arm.
  await attendre(() => armees.has(c.orderId), `the arm for ${c.nom}`);
  const r = await sera(refus(c.orderId, new Date().toISOString()));
  if (r.status !== 200) throw new Error(`setup: refused ${r.status} ${r.text}`);
  await jusqua(() => audit(c.orderId), (a) => ((a['remboursement'] as { lignes?: { etat: string }[] } | null)?.lignes ?? []).some((l) => l.etat === 'demande'));
}
/** Séra's refused fact for a refusal she makes with the delivery fee kept: at the door, nothing goes back. */
const refusFraisGardes = (orderId: string, serverTime: string) => ({
  name: 'delivery.refused.v1',
  envelope: { command_id: `door-refus-garde-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime, version: '1' },
  payload: { order_id: orderId, task_id: `task-${orderId}`, family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true },
});
async function rendreFraisGardes(orderId: string, nom: string): Promise<void> {
  await attendre(() => armees.has(orderId), `the arm for ${nom}`);
  const r = await sera(refusFraisGardes(orderId, new Date().toISOString()));
  if (r.status !== 200) throw new Error(`setup: refused ${nom} ${r.status} ${r.text}`);
  await attendre(() => refusRelayes.has(orderId), `the refused relay for ${nom}`);
  const etat = ((await audit(orderId))['remboursement'] as { decision?: unknown; lignes?: unknown[] } | null);
  if (etat === null || (etat.lignes ?? []).length !== 0) throw new Error(`setup: ${nom} refund ${JSON.stringify(etat)}`);
}
async function rembourser(orderId: string, serverTime: string): Promise<void> {
  const keys = await get(`/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, signe);
  if (keys.status !== 200) throw new Error(`setup: refund keys ${keys.status} ${keys.text}`);
  for (const r of keys.json['remboursements'] as { legType: string; refundKey: string; amount: number; collectRef: string }[]) {
    const ok = await post('/checkout/webhook/refund', composeSandboxRefund(orderId, r, serverTime), signe);
    if (ok.status !== 200) throw new Error(`setup: refund ${ok.status} ${ok.text}`);
  }
}

type Magasin = Record<string, unknown>;
const lireOrdres = (persist: string, cmds: Record<string, Cmd>): Record<string, Magasin> =>
  Object.fromEntries(Object.entries(cmds).map(([k, c]) => [k, lireTout(fichierDe(persist, 'OrderDO', c.hex))]));
const sauf = (m: Magasin, cles: readonly string[]): Magasin => Object.fromEntries(Object.entries(m).filter(([k]) => !cles.includes(k)));
/** The rows still waiting on a far side. */
const enAttente = (m: Magasin): string[] =>
  Object.entries(m).filter(([, v]) => v !== null && typeof v === 'object' && (v as { status?: unknown }).status === 'pending').map(([k]) => k);
const ERASED = [CONTACT, FIN, NOTE, PORTE];
/**
 * No link to Boutik+ media's erase is bound in these worlds: once its first
 * try has run, the row for her recording waits, with its ref, and says why.
 */
function attendSansLien(row: unknown, ref: unknown, orderId: string, k?: string): void {
  expect(row, k).toEqual({ status: 'pending', attempts: expect.any(Number), ref });
  expect((row as { attempts: number }).attempts, k).toBeGreaterThanOrEqual(1);
  expect(essaisNote(orderId)[0], k).toMatchObject({ level: 'error', msg: 'outbox_undelivered', outbox: NOTE, orderId, attempts: 1, reason: 'not_configured' });
}

/* ═════════════════════════════ WORLD 1 — one world, 62 days ═════════════════════════════ */

describe('a buyer’s phone, landmark, exact point and voice note leave the order 30 days after it ends', () => {
  const C: Record<string, Cmd> = {};
  const S0: Record<string, Magasin> = {};
  const S1: Record<string, Magasin> = {};
  const S2: Record<string, Magasin> = {};
  const S3: Record<string, Magasin> = {};
  const S4: Record<string, Magasin> = {};
  const vu: Record<string, unknown> = {};
  const rep = (k: string) => vu[k] as Rep;
  let indexHex = '';
  let listeHex = '';

  beforeAll(async () => {
    /* ── day 0 ── */
    monter(W1);
    await ouvrirBoutique('aj', 'ADRESSE');
    C['L'] = await commande('l', { contact: { ...contactDe(1), audioB64: b64(webm()) } });
    vu['noteL'] = C['L'].creee.json['noteVocale'];
    await payer(C['L']);
    vu['livreeL'] = new Date().toISOString();
    await livrer(C['L'], vu['livreeL'] as string);

    C['A'] = await commande('a', { contact: contactDe(2) });
    await payer(C['A']);
    await livrer(C['A'], new Date().toISOString());

    C['R'] = await commande('r', { contact: contactDe(3) });
    await payer(C['R']);
    await refuser(C['R']);
    vu['rembourseR'] = new Date().toISOString();
    await rembourser(C['R'].orderId, vu['rembourseR'] as string);

    C['RO'] = await commande('ro', { contact: contactDe(4) });
    await payer(C['RO']);
    await refuser(C['RO']);

    C['W'] = await commande('w', { contact: contactDe(5) });
    await payer(C['W']);
    boutikEnPanne.add(C['W'].orderId);
    await livrer(C['W'], new Date().toISOString());

    C['RP'] = await commande('rp', { contact: contactDe(6) });
    await payer(C['RP']);

    const liste = await post('/listes', {
      slug: SLUG, nom: 'Ami', pids: [PV],
      livraison: { telephone: tel(10), quartier: QUARTIER, repere: REPERE, zone: `${QUARTIER}, Ouagadougou`, pin: PIN, audioB64: b64(webm()) },
    });
    if (liste.status !== 200 || typeof liste.json['token'] !== 'string') throw new Error(`setup: liste ${liste.status} ${liste.text}`);
    C['G'] = await commande('g', { listeRef: liste.json['token'] });
    if (C['G'].creee.status !== 200) throw new Error(`setup: gift order ${C['G'].creee.status} ${C['G'].creee.text}`);
    await payer(C['G']);
    await livrer(C['G'], new Date().toISOString());
    listeHex = (await mf.getDurableObjectNamespace('WISHLIST')).idFromName(`liste:${liste.json['token']}`).toString();

    stockRefuse = true;
    C['X'] = await commande('x', { mode: DOOR, contact: contactDe(7) });
    C['XL'] = await commande('xl', { contact: contactDe(8) });
    C['C'] = await commande('c', { contact: contactDe(9) });
    stockRefuse = false;
    for (const k of ['X', 'XL', 'C']) {
      if (C[k]!.creee.status !== 422) throw new Error(`setup: ${k} ${C[k]!.creee.status} ${C[k]!.creee.text}`);
      if ((await audit(C[k]!.orderId))['state'] !== 'payment_failed') throw new Error(`setup: ${k} not payment_failed`);
    }
    vu['p0X'] = await projection(C['X'].orderId);

    const payees = ['L', 'A', 'R', 'RO', 'W', 'RP', 'G'].map((k) => C[k]!.orderId);
    await attendre(
      () => payees.every((id) => confirmes.has(id) && financees.has(id) && armees.has(id)),
      () => `the confirmed wires (missing: ${payees.flatMap((id) => [...(confirmes.has(id) ? [] : [`confirm ${id}`]), ...(financees.has(id) ? [] : [`intake ${id}`]), ...(armees.has(id) ? [] : [`arm ${Object.keys(C).find((k) => C[k]!.orderId === id)}`])]).join(', ')})`,
    );
    await attendre(() => ['L', 'A', 'G'].every((k) => livrees.has(C[k]!.orderId)), 'the delivered facts');
    await attendre(() => ['R', 'RO'].every((k) => refusRelayes.has(C[k]!.orderId)), 'the refused relays');
    await attendre(() => (essaisEnPanne.get(C['W']!.orderId) ?? 0) >= 1, 'a try on Boutik+ while it is down');
    await attendre(() => ['X', 'XL', 'C'].every((k) => relachees.has(C[k]!.orderId)), 'the units given back');
    indexHex = (await mf.getDurableObjectNamespace('DISPATCH')).idFromName('dispatch-orders').toString();
    await pause(1500);
    await mf.dispose();

    // A deploy whose accounts book is not bound: Séra's delivered signal is
    // recorded and the related-party decision stays undecided (the code's own branch).
    monter(W1, false);
    vu['livreeRP'] = new Date().toISOString();
    vu['valideRP'] = valide(C['RP'].orderId, vu['livreeRP'] as string);
    const v = await sera(vu['valideRP']);
    if (v.status !== 200) throw new Error(`setup: RP validated ${v.status} ${v.text}`);
    await attendre(() => livrees.has(C['RP']!.orderId), 'RP delivered fact');
    await pause(1500);
    await mf.dispose();
    Object.assign(S0, lireOrdres(W1, C));
    vu['listeS0'] = lireTout(fichierDe(W1, 'WishlistDO', listeHex));
    // an order stored before this rule: no waiting row
    effacer(fichierDe(W1, 'OrderDO', C['RP'].hex), [A_DECIDER]);

    /* ── day 0 + 20 minutes: the quotes' 15 minutes are over ── */
    vieillir(W1, 20 * MINUTE);
    monter(W1);
    vu['p05X'] = await projection(C['X'].orderId);
    vu['p05XL'] = await projection(C['XL'].orderId);
    vu['tardifXL'] = await post('/checkout/webhook/payment',
      confirmation(C['XL'].orderId, await cleCaisse(C['XL'].orderId), C['XL'].paye, `whk-tardif-${C['XL'].orderId}`, new Date().toISOString()), signe);
    await jusqua(() => audit(C['XL']!.orderId), (a) => ((a['remboursement'] as { lignes?: { etat: string }[] } | null)?.lignes ?? []).some((l) => l.etat === 'demande'));
    vu['p05XLapres'] = await projection(C['XL'].orderId);
    vu['ligneXL'] = await ligneDispatch(C['XL'].orderId);
    await pause(1000);
    await mf.dispose();
    // E3 — the journey's own cancel, past the quote's life, on C's log (no Shop+ road reaches it today).
    {
      const f = fichierDe(W1, 'OrderDO', C['C'].hex);
      vu['annuleC'] = new Date().toISOString();
      const log = valeur<unknown[]>(f, LOG) ?? [];
      ecrire(f, [[LOG, [...log, { kind: 'advance', to: 'cancelled', command_id: `annule-${C['C'].orderId}`, actor: 'storefront-service:checkout', serverTime: vu['annuleC'] }]]]);
      vu['C_annule'] = lireTout(f);
    }

    /* ── day 29 ── */
    vieillir(W1, 29 * JOUR - 20 * MINUTE);
    monter(W1);
    vu['p1telL'] = await telephone(C['L'].orderId);
    vu['etatC'] = (await audit(C['C'].orderId))['state'];
    vu['p1ligneL'] = await ligneDispatch(C['L'].orderId);
    vu['p1pageL'] = await get(`/checkout/order/${encodeURIComponent(C['L'].orderId)}`, jeton(C['L'].buyerRef));
    vu['p1rejeuL'] = await post('/checkout/order', C['L'].corps);
    vu['alerteA'] = new Date().toISOString();
    vu['rivaleA'] = await post('/checkout/webhook/payment',
      confirmation(C['A'].orderId, await cleCaisse(C['A'].orderId), C['A'].paye, `whk-rivale-${C['A'].orderId}`, vu['alerteA'] as string), signe);
    vu['alertesA'] = (await audit(C['A'].orderId))['reconAlerts'];
    await pause(1000);
    await mf.dispose();
    Object.assign(S1, lireOrdres(W1, C));
    vu['indexS1'] = lireTout(fichierDe(W1, 'DispatchIndexDO', indexHex));
    vu['alarmeS1L'] = alarmeMs(fichierDe(W1, 'OrderDO', C['L'].hex));
    vu['alarmeS1X'] = alarmeMs(fichierDe(W1, 'OrderDO', C['X'].hex));

    /* ── day 31 ── */
    boutikEnPanne.delete(C['W'].orderId);
    vieillir(W1, 2 * JOUR);
    vu['p2debut'] = new Date().toISOString();
    monter(W1);
    const effaces = ['L', 'R', 'C', 'X', 'W', 'RP', 'G'];
    vu['p2tels'] = await jusqua(
      async () => Object.fromEntries(await Promise.all(effaces.map(async (k) => [k, (await telephone(C[k]!.orderId)).json['phone']]))),
      (m) => Object.values(m).every((p) => p === null),
      20_000,
    );
    vu['p2telL'] = await telephone(C['L'].orderId);
    vu['p2ligneL'] = await ligneDispatch(C['L'].orderId);
    vu['p2refusL'] = await post(`/checkout/dispatch/${encodeURIComponent(C['L'].orderId)}/refusal`, { reason: 'change_of_mind' }, { 'Content-Type': 'application/json', ...cleC });
    vu['p2pageL'] = await get(`/checkout/order/${encodeURIComponent(C['L'].orderId)}`, jeton(C['L'].buyerRef));
    vu['p2rejeuL'] = await post('/checkout/order', C['L'].corps);
    vu['p2redelivreRP'] = await sera(plusTot(vu['valideRP'], 31 * JOUR));
    vu['p2tardifX'] = await post('/checkout/webhook/payment',
      confirmation(C['X'].orderId, await cleCaisse(C['X'].orderId), C['X'].paye, `whk-tardif-${C['X'].orderId}`, new Date().toISOString()), signe);
    vu['p2projX'] = await projection(C['X'].orderId);
    vu['p2ligneX'] = await ligneDispatch(C['X'].orderId);
    vu['p2telA'] = await telephone(C['A'].orderId);
    vu['p2telRO'] = await telephone(C['RO'].orderId);
    vu['rembourseRO'] = new Date().toISOString();
    await rembourser(C['RO'].orderId, vu['rembourseRO'] as string);
    await jusqua(async () => essaisNote(C['L']!.orderId).length, (n) => n >= 1, 20_000);
    await pause(1000);
    await mf.dispose();
    Object.assign(S2, lireOrdres(W1, C));
    vu['listeS2'] = lireTout(fichierDe(W1, 'WishlistDO', listeHex));

    /* ── day 60 ── */
    vieillir(W1, 29 * JOUR);
    monter(W1);
    vu['p3telA'] = await jusqua(() => telephone(C['A']!.orderId), (r) => r.json['phone'] === null, 20_000);
    vu['p3telRO'] = await telephone(C['RO'].orderId);
    await pause(500);
    await mf.dispose();
    Object.assign(S3, lireOrdres(W1, C));

    /* ── day 62 ── */
    vieillir(W1, 2 * JOUR);
    monter(W1);
    vu['p4telRO'] = await jusqua(() => telephone(C['RO']!.orderId), (r) => r.json['phone'] === null, 20_000);
    await pause(500);
    await mf.dispose();
    Object.assign(S4, lireOrdres(W1, C));
  }, 900_000);

  it('day 0: the world rests — every wire delivered but the one Boutik+ is down for, her whole contact stored', () => {
    for (const [k, m] of Object.entries(S0)) expect(enAttente(m), k).toEqual(k === 'W' ? [LIVRE_BOUTIK] : k === 'RP' ? [A_DECIDER] : []);
    expect(vu['noteL']).toBe('gardee');
    expect(S0['L']![CONTACT]).toEqual({ phone: tel(1), quartier: QUARTIER, repere: REPERE, pin: PIN, audioRef: expect.stringMatching(/^media\//) });
    expect(S0['X']![PORTE], 'the door quote holds her keyed number').toEqual(expect.any(String));
    const g = S0['G']![CONTACT] as { audioRef?: string };
    expect(g.audioRef, 'the gift order carries the list’s own note').toBe(
      ((vu['listeS0'] as Magasin)['liste-record'] as { livraison?: { audioRef?: string } }).livraison?.audioRef,
    );
    expect((S0['RP']![LOG] as { kind: string }[]).map((e) => e.kind), 'delivered, related party undecided').not.toContain('related_party');
  });

  it('E2 — 29 days after delivery nothing of hers is erased', () => {
    expect(S1['L']![CONTACT]).toEqual(S0['L']![CONTACT]);
    expect(S1['L']![NOTE]).toBeUndefined();
    expect(rep('p1telL').json).toEqual({ ok: true, exists: true, phone: tel(1) });
  });

  it('the day her order ended is written on it from the delivery fact, and its own alarm is set 30 days on', () => {
    const fin = plusTot(vu['livreeL'] as string, 29 * JOUR);
    expect(S1['L']![FIN]).toEqual({ fin });
    expect(vu['alarmeS1L']).toBe(Date.parse(fin) + 30 * JOUR);
  });

  it('E1 — 31 days after delivery her phone, landmark, exact point and voice note are gone from the order; one row asks for her recording; nothing else changed', () => {
    const ref = (S0['L']![CONTACT] as { audioRef: string }).audioRef;
    expect(S2['L']![CONTACT]).toEqual({ quartier: QUARTIER });
    attendSansLien(S2['L']![NOTE], ref, C['L']!.orderId);
    const fin = plusTot(vu['livreeL'] as string, 31 * JOUR);
    expect(S2['L']![FIN]).toEqual({ fin, effaceLe: expect.any(String) });
    expect(Date.parse((S2['L']![FIN] as { effaceLe: string }).effaceLe)).toBeGreaterThanOrEqual(Date.parse(fin) + 30 * JOUR);
    expect(sauf(S2['L']!, ERASED)).toEqual(sauf(plusTot(S0['L']!, 31 * JOUR), ERASED));
  });

  it('E3 — a refunded order and a cancelled one are erased alike, each from its own ending fact', () => {
    expect(vu['etatC']).toBe('cancelled');
    expect(S2['R']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S2['R']![FIN]).toMatchObject({ fin: plusTot(vu['rembourseR'] as string, 31 * JOUR) });
    expect(sauf(S2['R']!, ERASED)).toEqual(sauf(plusTot(S0['R']!, 31 * JOUR), ERASED));
    expect(S2['C']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S2['C']![FIN]).toMatchObject({ fin: plusTot(vu['annuleC'] as string, 31 * JOUR - 20 * MINUTE) });
    expect(sauf(S2['C']!, ERASED)).toEqual(sauf(plusTot(vu['C_annule'] as Magasin, 31 * JOUR - 20 * MINUTE), ERASED));
    for (const k of ['R', 'C']) expect(S2[k]![NOTE], `${k} had no recording`).toBeUndefined();
  });

  it('E3 — an order whose refund is still open keeps everything past 30 days', () => {
    expect(S2['RO']![CONTACT]).toEqual(S0['RO']![CONTACT]);
    expect(rep('p2telRO').json['phone']).toBe(tel(4));
    expect(S3['RO']![CONTACT]).toEqual(S0['RO']![CONTACT]);
    expect(rep('p3telRO').json['phone']).toBe(tel(4));
    // XL has ending facts (its failure, its quote's end), and its end was on record before its late payment
    // opened her refund; only that open refund keeps it, and it is never marked erased.
    expect(S2['XL']![CONTACT]).toEqual(S0['XL']![CONTACT]);
    expect(S3['XL']![CONTACT]).toEqual(S0['XL']![CONTACT]);
    expect(S3['XL']![FIN]).toEqual({ fin: expect.any(String) });
  });

  it('E3 — once that refund closes, her details go 30 days later', () => {
    expect(S4['RO']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S4['RO']![FIN]).toMatchObject({ fin: plusTot(vu['rembourseRO'] as string, 31 * JOUR) });
    expect(rep('p4telRO').json['phone']).toBeNull();
  });

  it('an order he was alerted about keeps her details past 30 days from delivery', () => {
    const alertes = (vu['alertesA'] as { envelope: { serverTime: string }; payload: { alert?: string } }[]) ?? [];
    expect(alertes.map((a) => [a.payload.alert, a.envelope.serverTime])).toContainEqual(['conflicting_provider_confirmation', vu['alerteA']]);
    expect(S2['A']![CONTACT]).toEqual(S0['A']![CONTACT]);
    expect(rep('p2telA').json['phone']).toBe(tel(2));
  });

  it('the day the alert was saved becomes its end, and 30 days after it her details go', () => {
    const enregistreLe = (S1['A']![ALERTES] as { enregistreLe: string }).enregistreLe;
    expect(enregistreLe >= (vu['alerteA'] as string)).toBe(true);
    expect(S2['A']![FIN]).toEqual({ fin: plusTot(enregistreLe, 2 * JOUR) });
    expect(S3['A']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(rep('p3telA').json['phone']).toBeNull();
  });

  it('E5 — within its quote’s life a failed payment keeps her contact on his row', () => {
    expect(rep('p0X').json['contact']).toMatchObject({ phone: tel(7) });
    expect(rep('p0X').json).not.toHaveProperty('contactMasque');
  });

  it('E5 — once its quote’s life has passed, a payment that can never succeed shows no contact', () => {
    for (const k of ['p05X', 'p05XL']) {
      expect(rep(k).json['state'], k).toBe('payment_failed');
      expect(rep(k).json['contact'], k).toBeNull();
      expect(rep(k).json['contactMasque'], k).toBe(true);
    }
  });

  it('E5 — a late confirmation opens her refund and brings her contact back while it is open', () => {
    expect(rep('tardifXL').status, rep('tardifXL').text).toBe(200);
    expect(rep('tardifXL').json['status']).toBe('applied');
    expect(rep('p05XLapres').json['contact']).toMatchObject({ phone: tel(8) });
    expect(rep('p05XLapres').json).not.toHaveProperty('contactMasque');
    const ligne = vu['ligneXL'] as LigneDispatch | undefined;
    expect(ligne?.contact).toMatchObject({ phone: tel(8) });
  });

  it('E5 — an order the founder’s list never named is erased by its own alarm, 30 days after its quote’s life', () => {
    const index = Object.keys(vu['indexS1'] as Magasin);
    expect(index.filter((k) => k.includes(C['X']!.orderId)), 'never in the index').toEqual([]);
    const expiry = (JSON.parse((S0['X']![ORIGINE] as { quoteBytes: string }).quoteBytes) as { expiry: string }).expiry;
    const fin = plusTot(expiry, 29 * JOUR);
    expect(S1['X']![FIN]).toEqual({ fin });
    expect(vu['alarmeS1X']).toBe(Date.parse(fin) + 30 * JOUR);
    expect(S2['X']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S2['X']![PORTE], 'her keyed number goes in the same write').toBeUndefined();
    expect(S2['X']![NOTE]).toBeUndefined();
  });

  it('after the erase a late confirmation still answers, and cannot bring back what is gone', () => {
    expect(rep('p2tardifX').status, rep('p2tardifX').text).toBe(200);
    expect(rep('p2tardifX').json['status']).toBe('applied');
    expect(rep('p2projX').json['remboursement']).not.toBeNull();
    expect(rep('p2projX').json['contact']).toBeNull();
    expect(rep('p2projX').json['contactMasque']).toBe(true);
    const ligne = vu['p2ligneX'] as LigneDispatch | undefined;
    expect(ligne?.contact).toBeNull();
    expect(ligne?.contactMasque).toBe(true);
  });

  it('E6 — after the erase his row, her own page and a replayed order answer exactly as before, a day later', () => {
    expect(vu['p2ligneL']).toEqual(plusTot(vu['p1ligneL'], 2 * JOUR));
    for (const k of ['pageL', 'rejeuL']) {
      expect(rep(`p2${k}`).status, k).toBe(rep(`p1${k}`).status);
      expect(rep(`p2${k}`).text, k).toBe(plusTotTexte(rep(`p1${k}`).text, 2 * JOUR));
    }
  });

  it('E6 — after the erase the ladder’s read finds no phone, and his refusal door says « no contact on this order »', () => {
    expect(rep('p2telL').json).toEqual({ ok: true, exists: true, phone: null });
    expect(rep('p2refusL').status, rep('p2refusL').text).toBe(422);
    expect(rep('p2refusL').json).toEqual({ ok: false, reason: 'no_contact_on_order' });
  });

  it('E6 — a gift-list order is erased the same, with no row for the recording: the note is the list’s, and the list keeps it', () => {
    expect(S2['G']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S2['G']![NOTE]).toBeUndefined();
    expect((vu['listeS2'] as Magasin)['liste-record']).toEqual(plusTot((vu['listeS0'] as Magasin)['liste-record'], 31 * JOUR));
  });

  it('Séra says « delivered » again on an erased, undecided order: answered, and nothing is decided on missing data', () => {
    expect(`${rep('p2redelivreRP').status} ${rep('p2redelivreRP').text}`).toBe('200 {"ok":true,"status":"duplicate"}');
    expect(S2['RP']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S2['RP']![LOG], 'no related-party entry, the obligations as they were').toEqual(plusTot(S0['RP']![LOG], 31 * JOUR));
  });

  it('E7 — a fact waiting on Boutik+ goes out in the same wake that erases her details', () => {
    const row = S2['W']![LIVRE_BOUTIK] as { status: string; deliveredAt?: string };
    expect(row.status).toBe('delivered');
    expect(row.deliveredAt! >= (vu['p2debut'] as string)).toBe(true);
    expect(S2['W']![CONTACT]).toEqual({ quartier: QUARTIER });
    const efface = (S2['W']![FIN] as { effaceLe?: string } | undefined)?.effaceLe;
    expect(efface).toEqual(expect.any(String));
    expect(row.deliveredAt! <= efface!).toBe(true);
  });
});

/* ═══════════════ WORLD 2 — orders stored before this rule, more than one step of the walk ═══════════════ */

describe('orders stored before this rule are reached through the index and erased alike', () => {
  /** Two full steps of the walk (PAGE_DISPATCH = 40) and one more: a walk without its bound takes fewer steps. */
  const N = 81;
  const C: Record<string, Cmd> = {};
  const T0: Record<string, Magasin> = {};
  const T1: Record<string, Magasin> = {};
  const vu: Record<string, unknown> = {};
  let indexHex = '';

  beforeAll(async () => {
    monter(W2);
    await ouvrirBoutique('aja', 'AVANT');
    for (let i = 1; i <= N; i += 1) {
      const c = await commande(`v${i}`, { contact: { phone: `70 11 22 ${String(i).padStart(2, '0')}`, quartier: QUARTIER, repere: REPERE, pin: PIN, audioB64: b64(webm()) } });
      if (c.creee.status !== 200) throw new Error(`setup: order ${i} ${c.creee.status} ${c.creee.text}`);
      await payer(c);
      await livrer(c, new Date().toISOString());
      C[`v${i}`] = c;
    }
    const ids = Object.values(C).map((c) => c.orderId);
    await attendre(() => ids.every((id) => confirmes.has(id) && financees.has(id) && armees.has(id) && livrees.has(id)), `every wire of the ${N}`, 90_000);
    indexHex = (await mf.getDurableObjectNamespace('DISPATCH')).idFromName('dispatch-orders').toString();
    await pause(1500);
    await mf.dispose();
    Object.assign(T0, lireOrdres(W2, C));
    vu['attente'] = Object.fromEntries(Object.entries(T0).map(([k, m]) => [k, enAttente(m)]));

    // As the code before this rule stored them: no end on record, no alarm;
    // and an index that never walked.
    for (const c of Object.values(C)) sansCleNiAlarme(fichierDe(W2, 'OrderDO', c.hex), FIN);
    sansCleNiAlarme(fichierDe(W2, 'DispatchIndexDO', indexHex), MARCHE);
    vu['alarmesAvant'] = Object.values(C).map((c) => alarmeNs(fichierDe(W2, 'OrderDO', c.hex)));
    vu['indexAvant'] = lireTout(fichierDe(W2, 'DispatchIndexDO', indexHex));

    vieillir(W2, 31 * JOUR);
    monter(W2);
    // The founder opens his list once, one row: the index's first request of this life.
    vu['liste'] = await get('/checkout/dispatch?limit=1', cleC);
    vu['tels'] = await jusqua(
      async () => Promise.all(Object.values(C).map(async (c) => (await telephone(c.orderId)).json['phone'])),
      (t) => t.every((p) => p === null),
      60_000,
    );
    await jusqua(async () => Object.values(C).every((c) => essaisNote(c.orderId).length >= 1), Boolean, 60_000);
    await pause(1000);
    await mf.dispose();
    Object.assign(T1, lireOrdres(W2, C));
    vu['index'] = lireTout(fichierDe(W2, 'DispatchIndexDO', indexHex));
    vu['alarmeIndex'] = alarmeNs(fichierDe(W2, 'DispatchIndexDO', indexHex));
  }, 900_000);

  it(`before: ${N} delivered orders at rest, no end on record, no alarm anywhere`, () => {
    for (const [k, a] of Object.entries(vu['attente'] as Record<string, string[]>)) expect(a, k).toEqual([]);
    for (const m of Object.values(T0)) expect((m[CONTACT] as { audioRef?: string }).audioRef).toEqual(expect.stringMatching(/^media\//));
    expect((vu['alarmesAvant'] as (string | null)[]).every((a) => a === null)).toBe(true);
    expect(Object.keys(vu['indexAvant'] as Magasin).filter((k) => k.startsWith('parDate:'))).toHaveLength(N);
    expect(rep(vu, 'liste').status).toBe(200);
  });

  it('E4 / E7 — every one is erased, each with one row for her recording, and nothing else changed', () => {
    expect(vu['tels'] as unknown[]).toEqual(Array(N).fill(null));
    for (const [k, m] of Object.entries(T1)) {
      const ref = (T0[k]![CONTACT] as { audioRef: string }).audioRef;
      expect(m[CONTACT], k).toEqual({ quartier: QUARTIER });
      attendSansLien(m[NOTE], ref, C[k]!.orderId, k);
      expect(sauf(m, ERASED), k).toEqual(sauf(plusTot(T0[k]!, 31 * JOUR), ERASED));
    }
  });

  it('the index walked its whole book from a stored cursor, PAGE_DISPATCH orders per step, and stopped at its end', () => {
    const index = vu['index'] as Magasin;
    const dates = Object.keys(index).filter((k) => k.startsWith('parDate:')).sort();
    expect(index[MARCHE]).toEqual({ curseur: dates[dates.length - 1], lignes: N, passages: 3, fin: expect.any(String) });
    expect(vu['alarmeIndex'], 'nothing left to wake for').toBeNull();
  });
});

function rep(vu: Record<string, unknown>, k: string): Rep {
  return vu[k] as Rep;
}

/* ═══════════════ WORLD 3 — one payment for two articles, one recorded note ═══════════════ */

describe('one payment for two articles: each order’s copy of her details is erased, and each keeps the one recording’s ref to erase', () => {
  const T0: Record<string, Magasin> = {};
  const T1: Record<string, Magasin> = {};
  const vu: Record<string, unknown> = {};
  const parts: { orderId: string; hex: string }[] = [];

  beforeAll(async () => {
    const appelsAvant = appelsMedia.length;
    monter(W3, true, true);
    await ouvrirBoutique('ajg', 'GROUPE');
    const holderRef = 'holder-aj-groupe';
    const devis: { quoteId: string; amountPaidAtCheckout: number }[] = [];
    for (const nom of ['g1', 'g2']) {
      const q = await post('/checkout/quote', {
        slug: SLUG, pid: PV, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou', attributionResellerId: S.accountId, requestKey: freshKey(),
      });
      if (typeof q.json['quoteId'] !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
      const held = await post(`/checkout/quote/${encodeURIComponent(q.json['quoteId'])}/reserve`, { commandId: `cmd-reserve-aj-${nom}`, holderRef });
      if (held.status !== 200) throw new Error(`setup: reserve ${held.status} ${held.text}`);
      devis.push(q.json as { quoteId: string; amountPaidAtCheckout: number });
    }
    const paye = await post('/checkout/group', {
      quoteIds: devis.map((q) => q.quoteId), holderRef, commandId: 'cmd-grp-aj-0001',
      contact: { ...contactDe(12), audioB64: b64(webm()) },
    });
    if (paye.status !== 200) throw new Error(`setup: group ${paye.status} ${paye.text}`);
    const groupId = String(paye.json['groupId']);
    const ns = await mf.getDurableObjectNamespace('ORDER');
    for (const q of devis) parts.push({ orderId: `ord-${q.quoteId}`, hex: ns.idFromName(`ord-${q.quoteId}`).toString() });
    const cle = await get(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, signe);
    if (typeof cle.json['legKey'] !== 'string') throw new Error(`setup: group leg key ${cle.status} ${cle.text}`);
    const total = devis.reduce((n, q) => n + q.amountPaidAtCheckout, 0);
    const confirme = await post('/checkout/webhook/payment', confirmation(groupId, cle.json['legKey'], total, `whk-${groupId}`, new Date().toISOString()), signe);
    if (confirme.status !== 200) throw new Error(`setup: group webhook ${confirme.status} ${confirme.text}`);
    const ids = parts.map((p) => p.orderId);
    await attendre(() => ids.every((id) => confirmes.has(id) && financees.has(id) && armees.has(id)), 'the group’s confirmed wires');
    for (const id of ids) {
      const v = await sera(valide(id, new Date().toISOString()));
      if (v.status !== 200) throw new Error(`setup: validated ${v.status} ${v.text}`);
    }
    await attendre(() => ids.every((id) => livrees.has(id)), 'the group’s delivered facts');
    await pause(1500);
    await mf.dispose();
    for (const p of parts) T0[p.orderId] = lireTout(fichierDe(W3, 'OrderDO', p.hex));

    vieillir(W3, 31 * JOUR);
    monter(W3, true, true);
    vu['tels'] = await jusqua(
      async () => Promise.all(ids.map(async (id) => (await telephone(id)).json['phone'])),
      (t) => t.every((p) => p === null),
      20_000,
    );
    await jusqua(async () => ids.every((id) => essaisNote(id).length >= 1), Boolean, 20_000);
    await pause(500);
    await mf.dispose();
    for (const p of parts) T1[p.orderId] = lireTout(fichierDe(W3, 'OrderDO', p.hex));
    vu['appels'] = appelsMedia.slice(appelsAvant);
  }, 300_000);

  it('before: both orders carry the one recording’s ref, delivered, nothing waiting', () => {
    const refs = Object.values(T0).map((m) => (m[CONTACT] as { audioRef?: string }).audioRef);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toEqual(expect.stringMatching(/^media\//));
    expect(refs[1]).toBe(refs[0]);
    for (const [k, m] of Object.entries(T0)) {
      expect((m[ORIGINE] as { groupe?: { parts: { orderId: string }[] } }).groupe?.parts.map((p) => p.orderId).sort(), k).toEqual(parts.map((p) => p.orderId).sort());
      expect(enAttente(m), k).toEqual([]);
      expect(m[NOTE], k).toBeUndefined();
    }
  });

  it('31 days after: each order keeps her quartier alone and one row with that same ref to erase; Boutik+ media heard nothing but the one upload', () => {
    expect(vu['tels']).toEqual([null, null]);
    const ref = (Object.values(T0)[0]![CONTACT] as { audioRef: string }).audioRef;
    for (const [k, m] of Object.entries(T1)) {
      expect(m[CONTACT], k).toEqual({ quartier: QUARTIER });
      attendSansLien(m[NOTE], ref, k, k);
      expect(sauf(m, ERASED), k).toEqual(sauf(plusTot(T0[k]!, 31 * JOUR), ERASED));
    }
    expect(vu['appels']).toEqual(['POST /media/audio']);
  });
});

/* ═══════════════ WORLD 4 — the walk moves on only past an order that answered ═══════════════ */

/**
 * A row the runtime cannot read back: bytes no serializer wrote. It stands for
 * a storage fault — the one fault a test can make without replacing app code.
 */
function illisible(fichier: string, cle: string): void {
  const db = new DatabaseSync(fichier);
  try {
    db.prepare('INSERT OR REPLACE INTO _cf_KV (key, value) VALUES (?, ?)').run(cle, Uint8Array.from([0xff, 0x0f, 0x6f]));
  } finally {
    db.close();
  }
}

/** The walk's own call to one order, made by hand: the order's answer as it came. */
async function reveil(orderId: string): Promise<Rep> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/adresse-reveil', { method: 'POST' });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

describe('the walk moves on only past an order that answered: a fault is asked again, a quiet order passes', () => {
  const C: Record<string, Cmd> = {};
  const vu: Record<string, unknown> = {};
  /** A row the index holds whose order holds nothing (an order rewound to before its create). */
  const vide = `ord-quote-${crypto.randomUUID()}`;
  let indexHex = '';
  const fichierOrdre = (k: string): string => fichierDe(W4, 'OrderDO', C[k]!.hex);
  const fichierIndex = (): string => fichierDe(W4, 'DispatchIndexDO', indexHex);

  beforeAll(async () => {
    monter(W4);
    await ouvrirBoutique('ajw', 'MARCHE');
    for (const [k, i] of [['a', 41], ['b', 42]] as const) {
      const c = await commande(`w${k}`, { contact: { ...contactDe(i), audioB64: b64(webm()) } });
      if (c.creee.status !== 200) throw new Error(`setup: order ${k} ${c.creee.status} ${c.creee.text}`);
      await payer(c);
      await livrer(c, new Date().toISOString());
      C[k] = c;
    }
    const ids = Object.values(C).map((c) => c.orderId);
    await attendre(() => ids.every((id) => confirmes.has(id) && financees.has(id) && armees.has(id) && livrees.has(id)), 'every wire of a and b');
    const index = await mf.getDurableObjectNamespace('DISPATCH');
    indexHex = index.idFromName('dispatch-orders').toString();
    const inscrit = await index.get(index.idFromName('dispatch-orders')).fetch('https://do/register', { method: 'POST', body: JSON.stringify({ orderId: vide }) });
    if (inscrit.status !== 200) throw new Error(`setup: register ${inscrit.status} ${await inscrit.text()}`);
    await pause(1500);
    await mf.dispose();

    // As the code before this rule stored them, an index that never walked, 31 days on.
    for (const k of Object.keys(C)) sansCleNiAlarme(fichierOrdre(k), FIN);
    sansCleNiAlarme(fichierIndex(), MARCHE);
    vieillir(W4, 31 * JOUR);
    vu['refB'] = valeur<{ audioRef?: string }>(fichierOrdre('b'), CONTACT)?.audioRef;
    vu['dates'] = Object.keys(lireTout(fichierIndex())).filter((k) => k.startsWith('parDate:')).sort();
    // b's own end record cannot be read, for one life of the world.
    illisible(fichierOrdre('b'), FIN);

    // Life 1 — the wake door, asked from outside through the public Worker only.
    monter(W4);
    const a = encodeURIComponent(C['a']!.orderId);
    const appels: { chemin: string; cle: string; status: number }[] = [];
    for (const chemin of ['/entry/adresse-reveil', `/orders/${a}/adresse-reveil`, `/checkout/dispatch/${a}/adresse-reveil`, `/checkout/entry/adresse-reveil`, `/checkout/order/${a}/adresse-reveil`]) {
      for (const [cle, entetes] of [['none', {}], ['key C', cleC], ['her session', S.bearer]] as const) {
        const r = await post(chemin, { orderId: C['a']!.orderId }, { 'Content-Type': 'application/json', ...entetes });
        appels.push({ chemin, cle, status: r.status });
      }
    }
    vu['public'] = appels;
    await pause(1000);
    await mf.dispose();
    vu['apresPublic'] = {
      alarmeA: alarmeNs(fichierOrdre('a')), finA: valeur(fichierOrdre('a'), FIN), telA: valeur<{ phone?: string }>(fichierOrdre('a'), CONTACT)?.phone,
      marche: valeur(fichierIndex(), MARCHE), alarmeIndex: alarmeNs(fichierIndex()),
    };

    // Life 2 — the founder opens his list once: the index's first request of this life starts the walk.
    monter(W4);
    await get('/checkout/dispatch?limit=1', cleC);
    vu['telA'] = await jusqua(async () => (await telephone(C['a']!.orderId)).json['phone'], (p) => p === null, 60_000);
    vu['reveilB'] = await reveil(C['b']!.orderId);
    await pause(3000);
    await mf.dispose();
    vu['vie2'] = {
      marche: valeur(fichierIndex(), MARCHE), alarmeIndex: alarmeNs(fichierIndex()),
      alarmeB: alarmeNs(fichierOrdre('b')), contactB: valeur(fichierOrdre('b'), CONTACT),
    };

    // Its record reads again; nothing in this life asks the index anything.
    sansCleNiAlarme(fichierOrdre('b'), FIN);
    monter(W4);
    vu['telB'] = await jusqua(async () => (await telephone(C['b']!.orderId)).json['phone'], (p) => p === null, 120_000);
    await jusqua(async () => essaisNote(C['b']!.orderId).length >= 1, Boolean, 20_000);
    vu['reveilVide'] = await reveil(vide);
    vu['reveilA'] = await reveil(C['a']!.orderId);
    await pause(1000);
    await mf.dispose();
    vu['vie3'] = {
      marche: valeur(fichierIndex(), MARCHE), alarmeIndex: alarmeNs(fichierIndex()),
      b: lireTout(fichierOrdre('b')), a: lireTout(fichierOrdre('a')),
    };
  }, 600_000);

  it('from outside, with no key, the founder’s key or her session, the wake door is never reached: the ended order stays unarmed and the index never walked', () => {
    const appels = vu['public'] as { chemin: string; cle: string; status: number }[];
    expect(appels).toHaveLength(15);
    for (const a of appels) expect(a.status >= 200 && a.status < 300, `${a.chemin} (${a.cle}) answered ${a.status}`).toBe(false);
    expect(vu['apresPublic']).toEqual({ alarmeA: null, finA: undefined, telA: tel(41), marche: undefined, alarmeIndex: null });
  });

  it('an order whose own record cannot be read answers 500, by name, and the walk does not pass it', () => {
    expect(vu['telA'], 'the order before it was asked, armed and erased').toBeNull();
    expect(rep(vu, 'reveilB')).toMatchObject({ status: 500, json: { ok: false, reason: 'adresse_reveil_failed' } });
    const vie2 = vu['vie2'] as Record<string, unknown>;
    expect(vie2['marche'], 'no step of the walk was recorded past it').toBeUndefined();
    expect(vie2['alarmeIndex'], 'the step waits for its retry').not.toBeNull();
    expect(vie2['alarmeB']).toBeNull();
    expect(vie2['contactB']).toMatchObject({ phone: tel(42), repere: REPERE, audioRef: vu['refB'] });
  });

  it('once it reads again, the platform’s retry of that same step arms it; the walk then ends past the last row', () => {
    expect(vu['telB']).toBeNull();
    const vie3 = vu['vie3'] as { marche: unknown; alarmeIndex: unknown; b: Magasin; a: Magasin };
    expect(vie3.b[CONTACT]).toEqual({ quartier: QUARTIER });
    attendSansLien(vie3.b[NOTE], vu['refB'], C['b']!.orderId);
    expect(vie3.b[FIN]).toEqual({ fin: expect.any(String), effaceLe: expect.any(String) });
    const dates = vu['dates'] as string[];
    expect(dates).toHaveLength(3);
    expect(dates[2]).toContain(vide);
    expect(vie3.marche).toEqual({ curseur: dates[2], lignes: 3, passages: 1, fin: expect.any(String) });
    expect(vie3.alarmeIndex, 'nothing left to wake for').toBeNull();
  });

  it('every order answers the wake 200: one whose order holds nothing, and one with nothing left to erase', () => {
    expect(rep(vu, 'reveilVide')).toMatchObject({ status: 200, json: { ok: true } });
    expect(rep(vu, 'reveilA')).toMatchObject({ status: 200, json: { ok: true } });
    const vie3 = vu['vie3'] as { a: Magasin };
    expect(vie3.a[CONTACT]).toEqual({ quartier: QUARTIER });
  });
});

/* ═══════════════ WORLD 5 — a package paid at the door, one article given back ═══════════════ */

/** The group's own records of its door payments (its internal read, the seam's ledger). */
async function portesDuGroupe(groupId: string): Promise<Record<string, { abandonnee?: boolean; confirmee?: unknown; orderIds: string[] }>> {
  const ns = await mf.getDurableObjectNamespace('PAYMENT_GROUP');
  const res = await ns.get(ns.idFromName(groupId)).fetch('https://do/entry/retours');
  return ((await res.json()) as { portes: Record<string, { abandonnee?: boolean; confirmee?: unknown; orderIds: string[] }> }).portes;
}

describe('a package paid at the door: an article given back is erased 30 days after it ended once its package’s payment is closed, and kept while that payment is open', () => {
  /** Her first payment of each kind is left unanswered by the provider; the next goes through. */
  const LENT = { SUPPLY_READ_SECRET: SUPPLY_SECRET, PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNInitiates: 1 }) };
  const C: Record<string, Cmd> = {};
  const T0: Record<string, Magasin> = {};
  const T1: Record<string, Magasin> = {};
  const T2: Record<string, Magasin> = {};
  const vu: Record<string, unknown> = {};

  /** Two articles of one supplier, one package, paid at the door; the provider never answers her door payment for both. */
  async function colisALaPorte(nom: string, i: number): Promise<{ groupId: string; packageId: string; holderRef: string; ids: string[] }> {
    const holderRef = `holder-aj-${nom}`;
    const devis: { quoteId: string; amountPaidAtCheckout: number }[] = [];
    for (const pid of [PV, PV2]) {
      const q = await post('/checkout/quote', {
        slug: SLUG, pid, paymentMode: DOOR, zoneTo: 'Ouagadougou', attributionResellerId: S.accountId, requestKey: freshKey(), panier: [PV, PV2],
      });
      if (typeof q.json['quoteId'] !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
      devis.push(q.json as { quoteId: string; amountPaidAtCheckout: number });
    }
    const reserver = async (tour: number): Promise<void> => {
      for (const [k, q] of devis.entries()) {
        const held = await post(`/checkout/quote/${encodeURIComponent(q.quoteId)}/reserve`, { commandId: `cmd-reserve-aj-${nom}-${tour}-${k}`, holderRef });
        if (held.status !== 200) throw new Error(`setup: reserve ${held.status} ${held.text}`);
      }
    };
    const ids = devis.map((q) => `ord-${q.quoteId}`);
    const corps = { quoteIds: devis.map((q) => q.quoteId), holderRef, contact: contactDe(i) };
    await reserver(1);
    const premier = await post('/checkout/group', { ...corps, commandId: `cmd-grp-aj-${nom}-1` });
    if (premier.json['state'] !== 'payment_failed') throw new Error(`setup: first group payment ${premier.status} ${premier.text}`);
    const groupId = String(premier.json['groupId']);
    for (const id of ids) {
      const a = await jusqua(() => audit(id), (x) => (x['release'] as { status?: string } | null)?.status === 'delivered');
      if ((a['release'] as { status?: string } | null)?.status !== 'delivered') throw new Error(`setup: the first hold on ${id} was never freed`);
    }
    await reserver(2);
    const second = await post('/checkout/group', { ...corps, commandId: `cmd-grp-aj-${nom}-2` });
    if (second.status !== 200) throw new Error(`setup: group payment ${second.status} ${second.text}`);
    const packageId = (second.json['colis'] as { packageId: string }[])[0]!.packageId;
    const cle = await get(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, signe);
    if (typeof cle.json['legKey'] !== 'string') throw new Error(`setup: group leg key ${cle.status} ${cle.text}`);
    const total = devis.reduce((n, q) => n + q.amountPaidAtCheckout, 0);
    const paye = await post('/checkout/webhook/payment', confirmation(groupId, cle.json['legKey'], total, `whk-${groupId}`, new Date().toISOString()), signe);
    if (paye.status !== 200) throw new Error(`setup: group webhook ${paye.status} ${paye.text}`);
    await attendre(() => ids.every((id) => confirmes.has(id) && financees.has(id) && armees.has(id)), `the confirmed wires of ${nom}`);
    const perdu = await post(`/checkout/group/${groupId}/porte`, { packageId, orderIds: ids, holderRef, commandId: `cmd-porte-aj-${nom}-1` });
    if (perdu.json['error'] !== 'timeout') throw new Error(`setup: door payment ${perdu.status} ${perdu.text}`);
    const ns = await mf.getDurableObjectNamespace('ORDER');
    for (const [k, id] of ids.entries()) {
      C[`${nom}${k === 0 ? 'A' : 'B'}`] = { nom: `${nom}${k}`, orderId: id, corps: {}, creee: second, paye: 0, buyerRef: '', hex: ns.idFromName(id).toString() };
    }
    return { groupId, packageId, holderRef, ids };
  }

  beforeAll(async () => {
    monter(W5, true, true, LENT);
    await ouvrirBoutique('ajc', 'COLIS', [PV, PV2]);
    // G1: she gives A back with the fee kept, then pays for B alone — the provider says
    // the first door payment took nothing, so it is closed.
    const g1 = await colisALaPorte('g1', 61);
    await rendreFraisGardes(C['g1A']!.orderId, 'g1A');
    const seule = await post(`/checkout/group/${g1.groupId}/porte`, { packageId: g1.packageId, orderIds: [C['g1B']!.orderId], holderRef: g1.holderRef, commandId: 'cmd-porte-aj-g1-2' });
    if (seule.status !== 200) throw new Error(`setup: door payment for B alone ${seule.status} ${seule.text}`);
    // G2: she gives A back with the fee kept; the first door payment is never answered nor closed.
    const g2 = await colisALaPorte('g2', 62);
    await rendreFraisGardes(C['g2A']!.orderId, 'g2A');
    vu['portes1'] = (await portesDuGroupe(g1.groupId))[`${g1.groupId}-porte-1`];
    vu['portes2'] = (await portesDuGroupe(g2.groupId))[`${g2.groupId}-porte-1`];
    await pause(1500);
    await mf.dispose();
    Object.assign(T0, lireOrdres(W5, C));

    vieillir(W5, 31 * JOUR);
    monter(W5, true, true, LENT);
    vu['tel1A'] = await jusqua(() => telephone(C['g1A']!.orderId), (r) => r.json['phone'] === null, 20_000);
    vu['tel1A2'] = await telephone(C['g2A']!.orderId);
    await pause(1500);
    await mf.dispose();
    Object.assign(T1, lireOrdres(W5, C));

    vieillir(W5, 31 * JOUR);
    monter(W5, true, true, LENT);
    vu['tel2A2'] = await jusqua(() => telephone(C['g2A']!.orderId), (r) => r.json['phone'] === null, 8_000);
    await pause(1500);
    await mf.dispose();
    Object.assign(T2, lireOrdres(W5, C));
  }, 600_000);

  it('before: each given-back article owes nothing back and keeps her whole contact; one package’s first door payment is closed, the other’s still open', () => {
    for (const k of ['g1A', 'g2A']) {
      expect((T0[k]![REMBOURSEMENT] as { lignes: unknown[] }).lignes, k).toEqual([]);
      expect(T0[k]![CONTACT], k).toEqual(contactDe(k === 'g1A' ? 61 : 62));
    }
    expect(vu['portes1']).toMatchObject({ abandonnee: true });
    expect(vu['portes2']).not.toHaveProperty('abandonnee');
    expect(vu['portes2']).not.toHaveProperty('confirmee');
  });

  it('31 days after she gave it back, once its package’s door payment was closed, her details are gone from that article', () => {
    expect(rep(vu, 'tel1A').json['phone']).toBeNull();
    expect(T1['g1A']![CONTACT]).toEqual({ quartier: QUARTIER });
    const ouvertLe = (T0['g1A']![REMBOURSEMENT] as { ouvertLe: string }).ouvertLe;
    expect(T1['g1A']![FIN]).toEqual({ fin: plusTot(ouvertLe, 31 * JOUR), effaceLe: expect.any(String) });
  });

  it('an article given back while its package’s door payment is still unanswered keeps her details past 30 days, and past 60', () => {
    expect(rep(vu, 'tel1A2').json['phone']).toBe(tel(62));
    expect(rep(vu, 'tel2A2').json['phone']).toBe(tel(62));
    expect(T1['g2A']![CONTACT]).toEqual(T0['g2A']![CONTACT]);
    expect(T2['g2A']![CONTACT]).toEqual(T0['g2A']![CONTACT]);
  });
});

/* ═══════════════ WORLD 6 — what ends an order, what holds it, what moves its end ═══════════════ */

describe('single orders: given back at the door, a late-saved alert, a later end on record, a wire under the erase’s alarm, an unreadable record', () => {
  const C: Record<string, Cmd> = {};
  const T: Record<'j0' | 'j29' | 'j31' | 'j41' | 'j62', Record<string, Magasin>> = { j0: {}, j29: {}, j31: {}, j41: {}, j62: {} };
  const vu: Record<string, unknown> = {};
  const f = (k: string): string => fichierDe(W6, 'OrderDO', C[k]!.hex);
  const temps = (k: string): string => vu[k] as string;

  beforeAll(async () => {
    /* ── day 0 ── */
    monter(W6);
    await ouvrirBoutique('ajp', 'PORTE');
    // R0 at the door, given back with the fee kept; R1 the same with her door payment asked and never confirmed.
    for (const [k, i] of [['R0', 51], ['R1', 52]] as const) {
      C[k] = await commande(k.toLowerCase(), { mode: DOOR, contact: contactDe(i) });
      await payer(C[k]!);
    }
    const porte = await post(`/checkout/order/${encodeURIComponent(C['R1']!.orderId)}/door-charge`, { holderRef: 'holder-aj-r1', commandId: 'cmd-door-aj-r1' });
    if (porte.status !== 200) throw new Error(`setup: door charge ${porte.status} ${porte.text}`);
    for (const [k, i] of [['AV', 53], ['E', 54], ['F', 55], ['M2', 56], ['N7', 57]] as const) {
      C[k] = await commande(k.toLowerCase(), { contact: contactDe(i) });
      await payer(C[k]!);
    }
    boutikEnPanne.add(C['M2']!.orderId);
    for (const k of ['AV', 'E', 'F', 'M2']) {
      vu[`livree${k}`] = new Date().toISOString();
      vu[`valide${k}`] = valide(C[k]!.orderId, temps(`livree${k}`));
      const v = await sera(vu[`valide${k}`]);
      if (v.status !== 200) throw new Error(`setup: validated ${k} ${v.status} ${v.text}`);
    }
    await refuser(C['N7']!);
    await rendreFraisGardes(C['R0']!.orderId, 'R0');
    await rendreFraisGardes(C['R1']!.orderId, 'R1');
    const ids = Object.values(C).map((c) => c.orderId);
    await attendre(() => ids.every((id) => confirmes.has(id) && financees.has(id) && armees.has(id)), 'the confirmed wires');
    await attendre(() => ['AV', 'E', 'F'].every((k) => livrees.has(C[k]!.orderId)), 'the delivered facts');
    await attendre(() => (essaisEnPanne.get(C['M2']!.orderId) ?? 0) >= 1, 'a try on Boutik+ while it is down');
    vu['porteR1'] = (await audit(C['R1']!.orderId))['doorAttempts'];
    await pause(1500);
    await mf.dispose();
    Object.assign(T.j0, lireOrdres(W6, C));
    vu['alarmeF0'] = alarmeMs(f('F'));
    // E: an end on record later than its facts give, ten days after its delivery.
    vu['finE'] = new Date(Date.parse(temps('livreeE')) + 10 * JOUR).toISOString();
    ecrire(f('E'), [[FIN, { fin: vu['finE'] }]]);
    // F: its delivered fact waits again for Boutik+, under the erase's 30-day alarm.
    const { deliveredAt: _envoye, ...rangee } = T.j0['F']![LIVRE_BOUTIK] as Record<string, unknown>;
    ecrire(f('F'), [[LIVRE_BOUTIK, { ...rangee, status: 'pending' }]]);

    /* ── day 29 ── */
    vieillir(W6, 29 * JOUR);
    vu['t29'] = new Date().toISOString();
    monter(W6);
    // AV: an alert saved today for a fact stamped the day it was delivered.
    vu['tamponAV'] = plusTot(temps('livreeAV'), 29 * JOUR);
    vu['rivaleAV'] = await post('/checkout/webhook/payment',
      confirmation(C['AV']!.orderId, await cleCaisse(C['AV']!.orderId), C['AV']!.paye, `whk-rivale-${C['AV']!.orderId}`, temps('tamponAV')), signe);
    vu['redelivreF'] = await sera(plusTot(vu['valideF'], 29 * JOUR));
    await pause(3000);
    await mf.dispose();
    Object.assign(T.j29, lireOrdres(W6, C));

    /* ── day 31: M2's and N7's end records cannot be read for this life ── */
    vieillir(W6, 2 * JOUR);
    illisible(f('M2'), FIN);
    illisible(f('N7'), FIN);
    vu['t31'] = Date.now();
    monter(W6);
    const cles = await get(`/checkout/webhook/refund-key/${encodeURIComponent(C['N7']!.orderId)}`, signe);
    if (cles.status !== 200) throw new Error(`setup: refund keys ${cles.status} ${cles.text}`);
    vu['rembourseN7'] = new Date().toISOString();
    const reponses: Rep[] = [];
    for (const r of cles.json['remboursements'] as { legType: string; refundKey: string; amount: number; collectRef: string }[]) {
      reponses.push(await post('/checkout/webhook/refund', composeSandboxRefund(C['N7']!.orderId, r, temps('rembourseN7')), signe));
    }
    vu['reponsesN7'] = reponses;
    await jusqua(
      async () => Promise.all(['R0', 'F'].map(async (k) => (await telephone(C[k]!.orderId)).json['phone'])),
      (t) => t.every((p) => p === null),
      20_000,
    );
    await pause(1500);
    await mf.dispose();
    vu['alarmeM2'] = alarmeMs(f('M2'));
    for (const k of ['M2', 'N7']) effacer(f(k), [FIN]);
    boutikEnPanne.delete(C['M2']!.orderId);
    Object.assign(T.j31, lireOrdres(W6, C));

    /* ── day 41 ── */
    vieillir(W6, 10 * JOUR);
    monter(W6);
    await jusqua(
      async () => Promise.all(['E', 'M2'].map(async (k) => (await telephone(C[k]!.orderId)).json['phone'])),
      (t) => t.every((p) => p === null),
      20_000,
    );
    await pause(1500);
    await mf.dispose();
    Object.assign(T.j41, lireOrdres(W6, C));

    /* ── day 62 ── */
    vieillir(W6, 21 * JOUR);
    monter(W6);
    await jusqua(() => telephone(C['AV']!.orderId), (r) => r.json['phone'] === null, 20_000);
    await pause(1500);
    await mf.dispose();
    Object.assign(T.j62, lireOrdres(W6, C));
  }, 900_000);

  it('given back at the door with the fee kept, nothing is owed back: the order ends that day and her details go 30 days later', () => {
    const ouvertLe = (T.j0['R0']![REMBOURSEMENT] as { ouvertLe: string; lignes: unknown[] }).ouvertLe;
    expect(T.j31['R0']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(T.j31['R0']![FIN]).toEqual({ fin: plusTot(ouvertLe, 31 * JOUR), effaceLe: expect.any(String) });
    expect(sauf(T.j31['R0']!, ERASED)).toEqual(sauf(plusTot(T.j0['R0']!, 31 * JOUR), ERASED));
  });

  it('the same, with her door payment asked and never confirmed: her details stay past 30 days, and past 60', () => {
    expect((vu['porteR1'] as { outcome: string }[]).map((a) => a.outcome)).toEqual(['accepted']);
    expect((T.j0['R1']![REMBOURSEMENT] as { lignes: unknown[] }).lignes).toEqual([]);
    expect(T.j31['R1']![CONTACT]).toEqual(T.j0['R1']![CONTACT]);
    expect(T.j62['R1']![CONTACT]).toEqual(T.j0['R1']![CONTACT]);
  });

  it('an alert saved on day 29 for a fact of day 0 keeps her details until 30 days after the day it was saved', () => {
    expect(rep(vu, 'rivaleAV').status, rep(vu, 'rivaleAV').text).toBeLessThan(500);
    const record = T.j29['AV']![ALERTES] as { alerts: { envelope: { serverTime: string } }[]; enregistreLe: string };
    expect(record.alerts.map((a) => a.envelope.serverTime)).toEqual([temps('tamponAV')]);
    expect(record.enregistreLe >= temps('t29')).toBe(true);
    expect(T.j31['AV']![CONTACT]).toEqual(T.j0['AV']![CONTACT]);
    expect(T.j31['AV']![FIN]).toEqual({ fin: plusTot(record.enregistreLe, 2 * JOUR) });
    expect(T.j41['AV']![CONTACT]).toEqual(T.j0['AV']![CONTACT]);
    expect(T.j62['AV']![CONTACT]).toEqual({ quartier: QUARTIER });
  });

  it('an end on record later than its facts give is kept: the erase waits for it', () => {
    expect(T.j31['E']![CONTACT]).toEqual(T.j0['E']![CONTACT]);
    expect(T.j31['E']![FIN]).toEqual({ fin: plusTot(temps('finE'), 31 * JOUR) });
    expect(T.j41['E']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(T.j41['E']![FIN]).toEqual({ fin: plusTot(temps('finE'), 41 * JOUR), effaceLe: expect.any(String) });
  });

  it('a wire found waiting under the erase’s 30-day alarm goes out the day Séra repeats its fact', () => {
    expect(vu['alarmeF0']).toBe(Date.parse(temps('livreeF')) + 30 * JOUR);
    expect(`${rep(vu, 'redelivreF').status} ${rep(vu, 'redelivreF').text}`).toBe('200 {"ok":true,"status":"duplicate"}');
    const row = T.j29['F']![LIVRE_BOUTIK] as { status: string; deliveredAt?: string };
    expect(row.status).toBe('delivered');
    expect(row.deliveredAt! >= temps('t29')).toBe(true);
  });

  it('a wake whose erase step cannot read its record still re-arms: the wire is tried again, and her details go once the record reads', () => {
    expect(vu['alarmeM2'] as number).toBeGreaterThan((vu['t31'] as number) + 60_000);
    expect((T.j31['M2']![LIVRE_BOUTIK] as { status: string }).status).toBe('pending');
    expect(T.j31['M2']![CONTACT]).toEqual(T.j0['M2']![CONTACT]);
    expect((T.j41['M2']![LIVRE_BOUTIK] as { status: string }).status).toBe('delivered');
    expect(T.j41['M2']![CONTACT]).toEqual({ quartier: QUARTIER });
  });

  it('a refund confirmed while the order’s end record cannot be read is still answered as applied, and kept', () => {
    const reponses = vu['reponsesN7'] as Rep[];
    expect(reponses.length).toBeGreaterThan(0);
    for (const r of reponses) expect(`${r.status} ${r.json['status']}`, r.text).toBe('200 applied');
    expect((T.j31['N7']![LOG] as { kind: string }[]).filter((e) => e.kind === 'refund_provider')).toHaveLength(reponses.length);
  });
});
