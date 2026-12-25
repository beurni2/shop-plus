import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Miniflare } from 'miniflare';
import { unstable_readConfig } from 'wrangler';
import { PlatformEventSchema } from '@platform/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, seance, type Seance, boutiqueDe } from './seance';
import { ecrire, fichierDe } from './registre-stockage';
import { JOUR, MINUTE, alarmeMs, lireOctets, lireTout, plusTot, vieillir } from './vieillir';
import { runtimeDe, voisin } from './bundle-voisin';

/**
 * ═══ NOTE-VOCALE-EFFACEE-1 — her voice recording leaves Boutik+ media 30 days
 *     after her order ends, through the private link between the two services ═══
 *
 * Shop+'s REAL combined Worker and Boutik+'s REAL media Worker (its own
 * bundle, found the way every crossing finds a neighbour), side by side under
 * Miniflare, joined the way wrangler.toml joins them: the link is read from
 * that file, so a name changed on one side only is a link the code never
 * finds. Her recording is uploaded through Shop+'s own upload road, and every
 * outcome is asked of BOUTIK+'S BUCKET and of the order's OWN store with the
 * world stopped — never of an answer.
 *
 * Only Boutik+'s offer doors, custody's doors and Séra's intake stand in, each
 * to its real door's bounds (the same stand-ins as adresse-30-jours). Time
 * moves by aging the stopped world (`vieillir`); the bucket lives in its own
 * folder, which aging never touches.
 *
 * World A: a single order (V1); a gift-list order (V4); an order from a list
 *   with no address, its buyer's own recording (V4); three payments for two
 *   articles each, one recording per payment (V2): one article ends first, both
 *   end together, and one whose other article cannot be read for one life.
 *   The order's door that answers « do you still hold this recording? » (V6).
 * World B: the link missing, then media without its bucket, then healthy (V3);
 *   a photograph's ref, and a ref that is not the minted shape, planted in the
 *   row (V3); a fact waiting on Boutik+ in the same wakes (V5).
 * World C: four gift lists she closes (LISTE-FERMEE-1): no order, a gift paid
 *   before, a gift ordered before and paid after, no recording.
 */

const ICI = dirname(fileURLToPath(import.meta.url));
const SCRIPT = 'dist/worker/worker.mjs';

/** Boutik+'s media Worker: the bundle its own `bundle:worker` builds. */
const MEDIAS = voisin({
  depot: 'boutik-plus',
  env: 'BOUTIK_PLUS_REPO',
  service: 'services/media-service',
  dist: 'dist/worker/worker.mjs',
  rebuild: 'pnpm --filter @boutik/media-service bundle:worker',
});
const saut = MEDIAS.raisonSaut;

/** The private link as THIS service's wrangler.toml declares it (undefined while it declares none). */
const LIEN = (unstable_readConfig({ config: join(ICI, '..', 'wrangler.toml') }).services ?? []).find(
  (s) => (s as { entrypoint?: string }).entrypoint === 'AudioEffacement',
) as { binding: string; service: string; entrypoint: string } | undefined;
/** The voice deposit link (MEDIA) as THIS service's wrangler.toml declares it. */
const DEPOT = (unstable_readConfig({ config: join(ICI, '..', 'wrangler.toml') }).services ?? []).find(
  (s) => (s as { binding: string }).binding === 'MEDIA',
) as { binding: string; service: string; entrypoint?: string };

const WEBHOOK_SECRET = 'test-payment-webhook-secret-nve001';
const SERA_SECRET = 'test-progress-sera-secret-nve001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-nve001';
const ARM_SECRET = 'test-shop-arm-secret-nve001';
const INTAKE_SECRET = 'test-sera-intake-secret-nve001';
/** A caller bound to media's private photo door (`PreuveCoursier`), as Séra's delivery service binds it: no URL, no key. */
const PHOTOGRAPHE = `
export default {
  async fetch(request, env) {
    return env.MEDIA_PREUVE.fetch(new Request('https://media/media', { method: 'POST', body: await request.arrayBuffer() }));
  },
};`;
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const cleC = { Authorization: `Bearer ${OPS_SECRET}` };

const PV = 'pv-nve-1';
const SUPPLY = {
  productVersionId: PV, offerVersion: 'ov-nve-1', basePrice: 10_000, resellerCommission: 1_000, available: 500,
  productName: 'Pagne tissé', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
};
const QUARTIER = 'Secteur 98';
const REPERE = 'Portail vert';
const PIN = { lat: 12.3, lng: -1.5, accuracy: 15 };
const ARM_KIND = ['buyer', 'drop', 'code'].join('_');

/* The order's stored keys this suite reads. */
const CONTACT = 'buyer-contact';
const FIN = 'adresse-fin';
const NOTE = 'note-vocale-a-effacer';
const LIVRE_BOUTIK = 'boutik-delivered-outbox';

const tel = (i: number): string => `70 30 40 ${String(i).padStart(2, '0')}`;
const contactDe = (i: number): Record<string, unknown> => ({ phone: tel(i), quartier: QUARTIER, repere: REPERE, pin: PIN });
/** A recording as her phone's recorder emits one: the WebM head, then opaque data (one byte per payment, so each differs). */
const webm = (fond = 0x42): Uint8Array => {
  const b = new Uint8Array(180).fill(fond);
  b[0] = 0x1a; b[1] = 0x45; b[2] = 0xdf; b[3] = 0xa3;
  return b;
};
const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A baseline JPEG of exactly `total` bytes declaring `width`×`height` (media-service's own test forge). */
function jpeg(width: number, height: number, total: number, remplissage = 0x12): Uint8Array {
  const seg = (marker: number, body: readonly number[]): number[] => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
  const tete = [
    0xff, 0xd8,
    ...seg(0xdb, [0x00, ...Array.from({ length: 64 }, (_, i) => (i % 16) + 1)]),
    ...seg(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]),
    ...seg(0xc4, [0x00, ...Array.from({ length: 16 }, () => 0), 0x05]),
    ...seg(0xda, [1, 1, 0, 0, 63, 0]),
  ];
  const out = new Uint8Array(total);
  out.set(tete, 0);
  out.fill(remplissage, tete.length, total - 2);
  out[total - 2] = 0xff;
  out[total - 1] = 0xd9;
  return out;
}

/* ─────────────────────────── the far sides that stand in, to their doors' bounds ─────────────────────────── */

const confirmes = new Set<string>();
const livrees = new Map<string, string>();
/** Boutik+'s book is down for these orders' delivered fact: a 503, as its outage answers. */
const boutikEnPanne = new Set<string>();
const essaisEnPanne = new Map<string, number>();

async function offer(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  const auth = request.headers.get('Authorization');
  if (request.method === 'POST' && (path === '/fulfillment/stock-hold' || path === '/fulfillment/stock-hold/release')) {
    if (auth !== `Bearer ${FULFILL_SECRET}`) return Response.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body['productVersionId'] !== PV) return Response.json({ error: 'not_found' }, { status: 404 });
    const reservationId = String(body['reservationId'] ?? '');
    if (path.endsWith('/release')) return Response.json({ status: 'idempotent', available: 9 });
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
  if (request.method === 'POST' && path === '/fulfillment/delivered') {
    if (auth !== `Bearer ${FULFILL_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const parsed = PlatformEventSchema.safeParse(await request.json().catch(() => null));
    const orderId = parsed.success ? (parsed.data.payload as Record<string, unknown>)['order_id'] : undefined;
    if (!parsed.success || typeof orderId !== 'string' || orderId === '' || orderId.length > 256) {
      return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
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
  if (/^\/supply-projection\/[^/]+$/.test(path)) return Response.json({ version: 1, asOf: new Date().toISOString(), value: SUPPLY });
  return Response.json({ status: 'not_found' }, { status: 404 });
}

const armees = new Set<string>();
async function custody(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method !== 'POST' || path !== '/produce-shop/secrets/arm') return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
  if (request.headers.get('Authorization') !== `Bearer ${ARM_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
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

/** Every message either runtime wrote, verbatim, in order. */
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
/** Shop+'s lines for one order's recording row: one per try that did not end it. */
const lignesNote = (orderId: string): Ligne[] =>
  lignes().filter((l) => l['service'] === 'storefront-service' && l['msg'] === 'outbox_undelivered' && l['outbox'] === NOTE && l['orderId'] === orderId);

/* ─────────────────────────────── the worlds ─────────────────────────────── */

let mf!: Miniflare;

/**
 * Both real Workers on their own folders. `lien: false` is a deploy whose
 * private link is not declared; `seau: false` is media with no bucket bound.
 */
function monter(persist: string, seauDir: string, o: { lien?: boolean; seau?: boolean } = {}): void {
  const lie = o.lien !== false && LIEN !== undefined;
  mf = new Miniflare({
    durableObjectsPersist: persist,
    r2Persist: seauDir,
    structuredWorkerdLogs: true,
    handleStructuredLogs: ({ message }) => {
      recus.push(message);
    },
    workers: [
      {
        // First: the entry Worker, so seance() and dispatchFetch reach Shop+.
        name: 'storefront-service',
        modules: true,
        scriptPath: SCRIPT,
        ...runtimeDe(join(ICI, '..', 'wrangler.toml')),
        durableObjects: {
          STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
          ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
          RESELLER: 'ResellerFeedDO', WISHLIST: 'WishlistDO', COMPTES: 'ResellerAccountsDO', PAYMENT_GROUP: 'PaymentGroupDO',
        },
        bindings: {
          PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
          CHECKOUT_OPS_SECRET: OPS_SECRET,
          SERA_PROGRESS_SECRET: SERA_SECRET,
          FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
          SHOP_ARM_SECRET: ARM_SECRET,
          SERA_INTAKE_BASE: intakeBase,
          SERA_INTAKE_SECRET: INTAKE_SECRET,
        },
        serviceBindings: {
          OFFER: offer,
          CUSTODY: custody,
          MEDIA: { name: DEPOT.service, ...(DEPOT.entrypoint !== undefined ? { entrypoint: DEPOT.entrypoint } : {}) },
          ...(lie ? { [LIEN!.binding]: { name: LIEN!.service, entrypoint: LIEN!.entrypoint } } : {}),
        },
      },
      {
        name: 'media-service',
        modules: [{ type: 'ESModule', path: 'media.mjs', contents: readFileSync(MEDIAS.bundle, 'utf8') }],
        ...MEDIAS.runtime(),
        ...(o.seau === false ? {} : { r2Buckets: { BUCKET: 'boutik-media-nve' } }),
      },
      {
        // The photograph goes in through a private door, as every app's does now, so this
        // test holds against the photo service before and after its public address closes.
        name: 'photographe',
        modules: [{ type: 'ESModule', path: 'photographe.mjs', contents: PHOTOGRAPHE }],
        ...MEDIAS.runtime(),
        serviceBindings: { MEDIA_PREUVE: { name: 'media-service', entrypoint: 'PreuveCoursier' } },
      },
    ],
  });
}

const WA = mkdtempSync(join(tmpdir(), 'note-vocale-a-'));
const RA = mkdtempSync(join(tmpdir(), 'note-vocale-a-seau-'));
const WB = mkdtempSync(join(tmpdir(), 'note-vocale-b-'));
const RB = mkdtempSync(join(tmpdir(), 'note-vocale-b-seau-'));
const WC = mkdtempSync(join(tmpdir(), 'note-vocale-c-'));
const RC = mkdtempSync(join(tmpdir(), 'note-vocale-c-seau-'));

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
  for (const d of [WA, RA, WB, RB, WC, RC]) rmSync(d, { recursive: true, force: true });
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
/** The order's own internal door, asked the way another order asks it. */
async function ordre(orderId: string, path: string, body?: unknown): Promise<Rep> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch(
    `https://do${path}`,
    body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) },
  );
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
const telephone = async (orderId: string): Promise<unknown> => (await ordre(orderId, '/entry/telephone-echelle')).json['phone'];
const audit = async (orderId: string) => (await ordre(orderId, '/entry/audit')).json;
const sera = (event: unknown) => post('/fulfillment/progress', event, { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` });

/* ASK BOUTIK+'S BUCKET — through the media Worker's own binding, never an answer of Shop+'s. */
const seau = () => mf.getR2Bucket('BUCKET', 'media-service');
async function octetsDe(ref: string): Promise<Uint8Array | null> {
  const o = await (await seau()).get(ref);
  return o === null ? null : new Uint8Array(await o.arrayBuffer());
}
const typeDe = async (ref: string): Promise<string | null> => (await (await seau()).head(ref))?.httpMetadata?.contentType ?? null;

async function jusqua<T>(lire: () => Promise<T>, ok: (v: T) => boolean, ms = 15_000): Promise<T> {
  const fin = Date.now() + ms;
  let v = await lire();
  while (!ok(v) && Date.now() < fin) {
    await pause(100);
    v = await lire();
  }
  return v;
}
/** Setup only: wait for what must have happened, or say what is missing. */
async function attendre(ok: () => boolean | Promise<boolean>, quoi: string, ms = 30_000): Promise<void> {
  const fin = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > fin) throw new Error(`setup: ${quoi} never happened`);
    await pause(100);
  }
}

let S: Seance;
let SLUG = '';
async function ouvrirBoutique(etiquette: string, stem: string): Promise<void> {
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
  const pub = await post('/listings', {
    commandId: `cmd-listing-${etiquette}`, listingId: `lst-${B.id}-${PV}`, storefrontId: B.id, resellerId: S.accountId,
    productVersionId: PV, offerVersion: SUPPLY.offerVersion, markup: 1_500, correlationId: `corr-${etiquette}`, at,
  }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
}

interface Ordre { orderId: string; hex: string }
interface Cmd extends Ordre { creee: Rep; paye: number; buyerRef: string }
let cleSeq = 0;
const freshKey = (): string => `rk-nve-${String((cleSeq += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;
const hexDe = async (orderId: string): Promise<string> => (await mf.getDurableObjectNamespace('ORDER')).idFromName(orderId).toString();

/** Her road to an order: quote → hold → create, her recording riding the create. A list with no address leaves both to her (`sansAdresse`). */
async function commande(nom: string, via: { contact: Record<string, unknown>; sansAdresse?: string } | { listeRef: string }): Promise<Cmd> {
  const quote = await post('/checkout/quote', {
    slug: SLUG, pid: PV, paymentMode: 'FULL_PREPAY', attributionResellerId: S.accountId, requestKey: freshKey(),
    ...('listeRef' in via ? { listeRef: via.listeRef } : { zoneTo: 'Ouagadougou' }),
  });
  const quoteId = quote.json['quoteId'];
  if (typeof quoteId !== 'string') throw new Error(`setup: quote ${quote.status} ${quote.text}`);
  const holderRef = `holder-nve-${nom}`;
  const held = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-reserve-nve-${nom}`, holderRef });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status} ${held.text}`);
  const creee = await post('/checkout/order', {
    quoteId, holderRef, commandId: `cmd-order-nve-${nom}`,
    ...('listeRef' in via ? { listeRef: via.listeRef } : { contact: via.contact, ...(via.sansAdresse !== undefined ? { listeRef: via.sansAdresse } : {}) }),
  });
  if (creee.status !== 200) throw new Error(`setup: order ${nom} ${creee.status} ${creee.text}`);
  const orderId = `ord-${quoteId}`;
  return {
    orderId, hex: await hexDe(orderId), creee,
    paye: Number(quote.json['amountPaidAtCheckout']),
    buyerRef: typeof creee.json['buyerRef'] === 'string' ? creee.json['buyerRef'] : '',
  };
}

const confirmation = (orderId: string, legKey: string, amount: number, commandId: string, serverTime: string) => ({
  name: 'payment.checkout_leg_confirmed.v1',
  envelope: { command_id: commandId, correlation_id: `corr-${orderId}`, aggregateVersion: 1, actor: 'sandbox:founder', serverTime, version: '1' },
  payload: { provider: 'sandbox-provider', payment_attempt_id: legKey, collectRef: `collect-${orderId}`, amount, fee: 0, status: 'held', order_id: orderId, redelivery: false },
});
async function payer(c: Cmd): Promise<void> {
  const legKey = ((await audit(c.orderId))['legKeys'] as Record<string, string>)['checkout']!;
  const paid = await post('/checkout/webhook/payment', confirmation(c.orderId, legKey, c.paye, `whk-${c.orderId}`, new Date().toISOString()), signe);
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${paid.text}`);
}
const valide = (orderId: string, serverTime: string) => ({
  name: 'delivery.validated.v1',
  envelope: { command_id: `eligibility-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime, version: '1' },
  payload: { order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`, result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-nve-001' },
});
async function livrer(o: Ordre): Promise<void> {
  const v = await sera(valide(o.orderId, new Date().toISOString()));
  if (v.status !== 200) throw new Error(`setup: validated ${v.status} ${v.text}`);
}

/** One payment for two articles of the shop, with one recording: her own road through the group door. */
async function groupe(nom: string, i: number, fond: number): Promise<[Ordre, Ordre]> {
  const holderRef = `holder-nve-${nom}`;
  const devis: { quoteId: string; amountPaidAtCheckout: number }[] = [];
  for (const k of ['a', 'b']) {
    const q = await post('/checkout/quote', {
      slug: SLUG, pid: PV, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou', attributionResellerId: S.accountId, requestKey: freshKey(),
    });
    if (typeof q.json['quoteId'] !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
    const held = await post(`/checkout/quote/${encodeURIComponent(q.json['quoteId'])}/reserve`, { commandId: `cmd-reserve-nve-${nom}-${k}`, holderRef });
    if (held.status !== 200) throw new Error(`setup: reserve ${held.status} ${held.text}`);
    devis.push(q.json as { quoteId: string; amountPaidAtCheckout: number });
  }
  const paye = await post('/checkout/group', {
    quoteIds: devis.map((q) => q.quoteId), holderRef, commandId: `cmd-grp-nve-${nom}`,
    contact: { ...contactDe(i), audioB64: b64(webm(fond)) },
  });
  if (paye.status !== 200) throw new Error(`setup: group ${paye.status} ${paye.text}`);
  const groupId = String(paye.json['groupId']);
  const cle = await get(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, signe);
  if (typeof cle.json['legKey'] !== 'string') throw new Error(`setup: group leg key ${cle.status} ${cle.text}`);
  const total = devis.reduce((n, q) => n + q.amountPaidAtCheckout, 0);
  const confirme = await post('/checkout/webhook/payment', confirmation(groupId, cle.json['legKey'], total, `whk-${groupId}`, new Date().toISOString()), signe);
  if (confirme.status !== 200) throw new Error(`setup: group webhook ${confirme.status} ${confirme.text}`);
  const parts = await Promise.all(devis.map(async (q) => ({ orderId: `ord-${q.quoteId}`, hex: await hexDe(`ord-${q.quoteId}`) })));
  return [parts[0]!, parts[1]!];
}

type Magasin = Record<string, unknown>;
const lire = (persist: string, o: Ordre): Magasin => lireTout(fichierDe(persist, 'OrderDO', o.hex));
const refDe = (m: Magasin): string => (m[CONTACT] as { audioRef: string }).audioRef;

/** A row the runtime cannot read back: bytes no serializer wrote (the storage fault a test can make without replacing app code). */
function brut(fichier: string, cle: string, octets: Uint8Array): void {
  const db = new DatabaseSync(fichier);
  try {
    db.prepare('INSERT OR REPLACE INTO _cf_KV (key, value) VALUES (?, ?)').run(cle, octets);
  } finally {
    db.close();
  }
}

/* ═══════════════════════ WORLD A — single, gift list, payments for two articles ═══════════════════════ */

describe.skipIf(saut !== null)(MEDIAS.titre('her recording leaves Boutik+ media 30 days after her order ends, and never while another article of her payment still holds it'), () => {
  const O: Record<string, Ordre> = {};
  const vu: Record<string, unknown> = {};
  const S0: Record<string, Magasin> = {};
  const S1: Record<string, Magasin> = {};
  const S2: Record<string, Magasin> = {};
  const S3: Record<string, Magasin> = {};
  const ref: Record<string, string> = {};
  const octets0: Record<string, Uint8Array | null> = {};
  let listeHex = '';

  beforeAll(async () => {
    MEDIAS.exigerAJour();
    /* ── day 0 ── */
    monter(WA, RA);
    await ouvrirBoutique('nvea', 'NOTEA');

    const L = await commande('l', { contact: { ...contactDe(1), audioB64: b64(webm(0x51)) } });
    vu['noteL'] = L.creee.json['noteVocale'];
    await payer(L);
    await livrer(L);
    O['L'] = L;

    const liste = await post('/listes', {
      slug: SLUG, nom: 'Ami', pids: [PV],
      livraison: { telephone: tel(10), quartier: QUARTIER, repere: REPERE, zone: `${QUARTIER}, Ouagadougou`, pin: PIN, audioB64: b64(webm(0x52)) },
    });
    if (liste.status !== 200 || typeof liste.json['token'] !== 'string') throw new Error(`setup: liste ${liste.status} ${liste.text}`);
    const G = await commande('g', { listeRef: liste.json['token'] });
    await payer(G);
    await livrer(G);
    O['G'] = G;
    listeHex = (await mf.getDurableObjectNamespace('WISHLIST')).idFromName(`liste:${liste.json['token']}`).toString();

    // A list with no address: the friend who orders gives her own, and records her own note.
    const sans = await post('/listes', { slug: SLUG, nom: 'Bibata', pids: [PV] });
    if (sans.status !== 200 || typeof sans.json['token'] !== 'string') throw new Error(`setup: liste ${sans.status} ${sans.text}`);
    const H = await commande('h', { contact: { ...contactDe(11), audioB64: b64(webm(0x53)) }, sansAdresse: sans.json['token'] });
    vu['noteH'] = H.creee.json['noteVocale'];
    await payer(H);
    await livrer(H);
    O['H'] = H;

    // One article ends first, its sibling stays open.
    [O['a1'], O['b1']] = await groupe('g1', 21, 0x61);
    await livrer(O['a1']);
    // Both end together.
    [O['a2'], O['b2']] = await groupe('g2', 22, 0x62);
    await livrer(O['a2']);
    await livrer(O['b2']);
    // One ends; its sibling, still open, cannot be read for one life.
    [O['a3'], O['b3']] = await groupe('g3', 23, 0x63);
    await livrer(O['a3']);

    const ids = Object.values(O).map((o) => o.orderId);
    await attendre(() => ids.every((id) => confirmes.has(id) && financees.has(id) && armees.has(id)), 'the confirmed wires');
    await attendre(() => ['L', 'G', 'H', 'a1', 'a2', 'b2', 'a3'].every((k) => livrees.has(O[k]!.orderId)), 'the delivered facts');
    await pause(1500);
    await mf.dispose();
    for (const [k, o] of Object.entries(O)) S0[k] = lire(WA, o);
    for (const k of ['L', 'H', 'a1', 'a2', 'a3']) ref[k] = refDe(S0[k]!);
    ref['G'] = ((lireTout(fichierDe(WA, 'WishlistDO', listeHex))['liste-record'] as { livraison?: { audioRef?: string } }).livraison?.audioRef) ?? '';

    /* ── day 0, again: the bucket, and the order's « do you still hold it? » door, asked as a sibling asks it and from outside ── */
    // The asked order's whole store and its alarm, read on either side of this life: being asked writes nothing.
    const magasinL = (): Record<string, string> =>
      Object.fromEntries([...lireOctets(fichierDe(WA, 'OrderDO', O['L']!.hex))].map(([k, v]) => [k, v.toString('hex')]));
    vu['magasinAvantL'] = magasinL();
    vu['alarmeAvantL'] = alarmeMs(fichierDe(WA, 'OrderDO', O['L']!.hex));
    monter(WA, RA);
    for (const k of ['L', 'G', 'H', 'a1', 'a2', 'a3']) {
      octets0[k] = await octetsDe(ref[k]!);
      vu[`type0${k}`] = await typeDe(ref[k]!);
    }
    vu['tenueL0'] = await ordre(O['L']!.orderId, '/entry/note-tenue', { ref: ref['L'] });
    vu['tenueAutre0'] = await ordre(O['L']!.orderId, '/entry/note-tenue', { ref: ref['a1'] });
    vu['tenueVide0'] = await ordre(`ord-quote-${crypto.randomUUID()}`, '/entry/note-tenue', { ref: ref['L'] });
    const l = encodeURIComponent(O['L']!.orderId);
    const appels: { chemin: string; cle: string; methode: string; status: number; text: string }[] = [];
    for (const chemin of ['/entry/note-tenue', `/orders/${l}/note-tenue`, `/checkout/dispatch/${l}/note-tenue`, '/checkout/entry/note-tenue', `/checkout/order/${l}/note-tenue`]) {
      for (const [cle, entetes] of [['none', {}], ['key C', cleC], ['her shop’s session', S.bearer], ['her order’s token', { Authorization: `Bearer ${L.buyerRef}` }]] as const) {
        for (const methode of ['POST', 'GET']) {
          const res = await mf.dispatchFetch(`http://c${chemin}`, {
            method: methode,
            headers: { 'Content-Type': 'application/json', ...entetes },
            ...(methode === 'POST' ? { body: JSON.stringify({ ref: ref['L'], orderId: O['L']!.orderId }) } : {}),
          });
          appels.push({ chemin, cle, methode, status: res.status, text: await res.text() });
        }
      }
    }
    vu['public'] = appels;
    await pause(500);
    await mf.dispose();
    vu['magasinApresL'] = magasinL();
    vu['alarmeApresL'] = alarmeMs(fichierDe(WA, 'OrderDO', O['L']!.hex));

    /* ── day 31 ── */
    vieillir(WA, 31 * JOUR);
    // b3's own record of her contact cannot be read, for one life (planted after the aging, which reads every row).
    vu['b3Contact'] = lireOctets(fichierDe(WA, 'OrderDO', O['b3']!.hex)).get(CONTACT);
    brut(fichierDe(WA, 'OrderDO', O['b3']!.hex), CONTACT, Uint8Array.from([0xff, 0x0f, 0x6f]));
    monter(WA, RA);
    for (const k of ['L', 'G', 'H', 'a1', 'a2', 'b2', 'a3']) {
      await attendre(async () => (await telephone(O[k]!.orderId)) === null, `the erase of ${k}`);
    }
    // What this slice makes happen is waited for, never required: its absence is what the tests below report.
    await jusqua(async () => [await typeDe(ref['L']!), await typeDe(ref['H']!), await typeDe(ref['a2']!)], (t) => t.every((x) => x === null));
    await jusqua(async () => lignesNote(O['a3']!.orderId).length, (n) => n >= 1);
    await pause(1500);
    vu['tenueL1'] = await ordre(O['L']!.orderId, '/entry/note-tenue', { ref: ref['L'] });
    for (const k of ['L', 'G', 'H', 'a1', 'a2', 'a3']) vu[`seau1${k}`] = await octetsDe(ref[k]!);
    await mf.dispose();
    for (const [k, o] of Object.entries(O)) if (k !== 'b3') S1[k] = lire(WA, o);
    vu['alarme1L'] = alarmeMs(fichierDe(WA, 'OrderDO', O['L']!.hex));

    // b3 reads again; a3's next try is due.
    brut(fichierDe(WA, 'OrderDO', O['b3']!.hex), CONTACT, vu['b3Contact'] as Uint8Array);
    vieillir(WA, 3 * MINUTE);

    /* ── day 31, a few minutes on: b1 is delivered ── */
    monter(WA, RA);
    vu['livreeB1'] = new Date().toISOString();
    await livrer(O['b1']!);
    await attendre(() => livrees.has(O['b1']!.orderId), 'b1’s delivered fact');
    await pause(2000);
    for (const k of ['a1', 'a3']) vu[`seau2${k}`] = await octetsDe(ref[k]!);
    await mf.dispose();
    for (const k of ['a3', 'b1', 'b3']) S2[k] = lire(WA, O[k]!);

    /* ── day 62: 31 days after b1 ended ── */
    vieillir(WA, 31 * JOUR);
    monter(WA, RA);
    await attendre(async () => (await telephone(O['b1']!.orderId)) === null, 'the erase of b1');
    await jusqua(async () => typeDe(ref['a1']!), (t) => t === null);
    await pause(1500);
    for (const k of ['G', 'a1', 'a3']) vu[`seau3${k}`] = await octetsDe(ref[k]!);
    await mf.dispose();
    for (const [k, o] of Object.entries(O)) S3[k] = lire(WA, o);
  }, 900_000);

  it('day 0: her recording went up through Shop+’s own road and Boutik+’s bucket holds it; every payment’s articles carry one ref', () => {
    expect(vu['noteL']).toBe('gardee');
    for (const k of ['L', 'a1', 'a2', 'a3']) {
      expect(ref[k], k).toMatch(/^media\//);
      expect(vu[`type0${k}`], k).toBe('audio/webm');
    }
    expect(octets0['L']).toEqual(webm(0x51));
    expect(octets0['G'], 'the list’s own recording').toEqual(webm(0x52));
    expect(refDe(S0['G']!), 'the gift order carries the list’s note').toBe(ref['G']);
    for (const g of ['1', '2', '3']) expect(refDe(S0[`b${g}`]!), `group ${g}`).toBe(ref[`a${g}`]);
    for (const [k, m] of Object.entries(S0)) expect(m[NOTE], k).toBeUndefined();
  });

  it('V1 — 31 days after her single order ends, Boutik+’s bucket no longer holds her recording and the order’s row says erased', () => {
    expect(S1['L']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(vu['seau1L'], 'ASK THE BUCKET: her recording is gone').toBeNull();
    const fin = S1['L']![FIN] as { effaceLe: string };
    expect(S1['L']![NOTE]).toEqual({ status: 'efface', attempts: 1, ref: ref['L'], effaceLe: expect.any(String) });
    expect((S1['L']![NOTE] as { effaceLe: string }).effaceLe >= fin.effaceLe).toBe(true);
    expect(vu['alarme1L'], 'nothing left to wake for').toBeNull();
    expect(lignesNote(O['L']!.orderId), 'erased on the first try: no line').toEqual([]);
  });

  it('V2 — the first article of her payment to end leaves the recording to the one still open: the bucket keeps it', () => {
    expect(S1['a1']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S1['a1']![NOTE]).toEqual({ status: 'au_dernier', attempts: 1, ref: ref['a1'], tenuePar: O['b1']!.orderId });
    expect(vu['seau1a1'], 'ASK THE BUCKET: still there while b1 holds it').toEqual(webm(0x61));
    expect(vu['seau2a1']).toEqual(webm(0x61));
    expect(refDe(S2['b1']!), 'b1 still holds her contact and the ref').toBe(ref['a1']);
  });

  it('V2 — the last article to end erases it: 30 days after b1 ends the bucket no longer holds it, and the first article’s row is as it was', () => {
    expect(S3['b1']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S3['b1']![NOTE]).toEqual({ status: 'efface', attempts: 1, ref: ref['a1'], effaceLe: expect.any(String) });
    expect(vu['seau3a1'], 'ASK THE BUCKET: gone').toBeNull();
    expect(S3['a1']![NOTE]).toEqual(S1['a1']![NOTE]);
  });

  it('V2 — two articles that end together: the bucket no longer holds it, both rows have ended, one at least erased it, never both left it to the other', () => {
    expect(vu['seau1a2'], 'ASK THE BUCKET: gone').toBeNull();
    const rows = ['a2', 'b2'].map((k) => S1[k]![NOTE] as { status: string; ref: string; tenuePar?: string });
    for (const r of rows) {
      expect(r.ref).toBe(ref['a2']);
      expect(['efface', 'au_dernier']).toContain(r.status);
    }
    expect(rows.some((r) => r.status === 'efface')).toBe(true);
    expect(rows.every((r) => r.status === 'au_dernier')).toBe(false);
    if (rows[0]!.status === 'au_dernier') expect(rows[0]!.tenuePar).toBe(O['b2']!.orderId);
    if (rows[1]!.status === 'au_dernier') expect(rows[1]!.tenuePar).toBe(O['a2']!.orderId);
  });

  it('V2 — while the other article cannot answer, media is never asked: the row waits and is tried again; once it answers, the row leaves it to that article', () => {
    expect(S1['a3']![CONTACT]).toEqual({ quartier: QUARTIER });
    const r1 = S1['a3']![NOTE] as { status: string; attempts: number; ref: string };
    expect(r1).toEqual({ status: 'pending', attempts: expect.any(Number), ref: ref['a3'] });
    expect(r1.attempts).toBeGreaterThanOrEqual(1);
    const [premiere] = lignesNote(O['a3']!.orderId);
    // Its record cannot be read: its call is rejected, the one form « no answer » takes (a 500 is pinned beside this file).
    expect(premiere).toEqual({
      ts: expect.any(String), level: 'warn', correlation_id: `corr-${O['a3']!.orderId}`, service: 'storefront-service',
      msg: 'outbox_undelivered', outbox: NOTE, orderId: O['a3']!.orderId, attempts: 1, reason: 'no_answer',
    });
    expect(vu['seau1a3'], 'ASK THE BUCKET: untouched').toEqual(webm(0x63));
    expect(S2['a3']![NOTE]).toEqual({ status: 'au_dernier', attempts: r1.attempts + 1, ref: ref['a3'], tenuePar: O['b3']!.orderId });
    expect(vu['seau2a3']).toEqual(webm(0x63));
    expect(vu['seau3a3']).toEqual(webm(0x63));
    expect(refDe(S3['b3']!), 'b3, never ended, still holds it').toBe(ref['a3']);
  });

  it('V4 — a gift-list order is erased with no row and no call: the list keeps its recording in the bucket, byte for byte', () => {
    expect(S1['G']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S1['G']![NOTE]).toBeUndefined();
    expect(lignesNote(O['G']!.orderId)).toEqual([]);
    expect(vu['seau1G'], 'ASK THE BUCKET: the list’s recording').toEqual(webm(0x52));
    expect(vu['seau3G']).toEqual(webm(0x52));
    // In the same life her single order’s recording went: the erase ran there.
    expect(S1['L']![NOTE]).toMatchObject({ status: 'efface' });
  });

  it('V4 — on a list with no address the friend gives her own, and the note she records is hers: 31 days after her order ends the bucket no longer holds it', () => {
    expect(vu['noteH']).toBe('gardee');
    expect(octets0['H'], 'her own recording went up').toEqual(webm(0x53));
    expect(S1['H']![CONTACT]).toEqual({ quartier: QUARTIER });
    expect(S1['H']![NOTE]).toEqual({ status: 'efface', attempts: 1, ref: ref['H'], effaceLe: expect.any(String) });
    expect(vu['seau1H'], 'ASK THE BUCKET: gone').toBeNull();
  });

  it('V6 — the « do you still hold it? » door answers another order: yes for the ref she holds, no for any other, no for an order with nothing, no once erased', () => {
    expect(vu['tenueL0']).toMatchObject({ status: 200, json: { ok: true, tient: true } });
    expect(vu['tenueAutre0']).toMatchObject({ status: 200, json: { ok: true, tient: false } });
    expect(vu['tenueVide0']).toMatchObject({ status: 200, json: { ok: true, tient: false } });
    expect(vu['tenueL1']).toMatchObject({ status: 200, json: { ok: true, tient: false } });
  });

  it('V6 — being asked writes nothing: after it answered yes and no, the asked order’s whole store and its alarm are what they were', () => {
    expect(Object.keys(vu['magasinAvantL'] as Record<string, string>)).toContain(CONTACT);
    expect(vu['magasinApresL']).toEqual(vu['magasinAvantL']);
    expect(vu['alarmeApresL']).toBe(vu['alarmeAvantL']);
  });

  it('V6 — from outside, with no key, the founder’s key, her shop’s session or her order’s token, by POST or GET, that door is never reached', () => {
    const appels = vu['public'] as { chemin: string; cle: string; methode: string; status: number; text: string }[];
    expect(appels).toHaveLength(40);
    for (const a of appels) {
      expect(a.status >= 200 && a.status < 300, `${a.methode} ${a.chemin} (${a.cle}) answered ${a.status}`).toBe(false);
      expect(a.text, `${a.methode} ${a.chemin} (${a.cle})`).not.toContain('tient');
    }
  });
});

/* ═══════════════════════ WORLD B — the link missing, media down, a photograph, a wire waiting ═══════════════════════ */

describe.skipIf(saut !== null)(MEDIAS.titre('when media cannot be asked the row waits and is tried again; a refusal ends it; the order’s other wires never wait on it'), () => {
  const O: Record<string, Cmd> = {};
  const vu: Record<string, unknown> = {};
  const T0: Record<string, Magasin> = {};
  const T1: Record<string, Magasin> = {};
  const T2: Record<string, Magasin> = {};
  const T3: Record<string, Magasin> = {};
  const T4: Record<string, Magasin> = {};
  const ref: Record<string, string> = {};
  let photo = '';
  const photoOctets = jpeg(1280, 1280, 2_000, 0x23);
  const refusDe = (orderId: string) => lignesNote(orderId).filter((l) => l['reason'] === 'refused');
  /** Not the opaque minted shape: media refuses it before it looks in the bucket. */
  const MALFORMEE = 'media/pas-une-ref';

  beforeAll(async () => {
    MEDIAS.exigerAJour();
    /* ── day 0 ── */
    monter(WB, RB);
    await ouvrirBoutique('nveb', 'NOTEB');
    for (const [k, i, fond] of [['n', 31, 0x71], ['p', 32, 0x72], ['w', 33, 0x73], ['m', 34, 0x74]] as const) {
      O[k] = await commande(k, { contact: { ...contactDe(i), audioB64: b64(webm(fond)) } });
      await payer(O[k]);
    }
    await livrer(O['n']!);
    await livrer(O['p']!);
    await livrer(O['m']!);
    boutikEnPanne.add(O['w']!.orderId);
    await livrer(O['w']!);
    // A photograph, through media's private photo door.
    const up = await (await mf.getWorker('photographe')).fetch('http://photographe/media', {
      method: 'POST', body: photoOctets,
    } as never);
    const upJson = safeJson(await up.text());
    if (up.status !== 201 || typeof upJson['ref'] !== 'string') throw new Error(`setup: photo ${up.status} ${JSON.stringify(upJson)}`);
    photo = upJson['ref'];
    vu['typePhoto0'] = await typeDe(photo);
    const ids = Object.values(O).map((o) => o.orderId);
    await attendre(() => ids.every((id) => confirmes.has(id) && financees.has(id) && armees.has(id)), 'the confirmed wires');
    await attendre(() => ['n', 'p', 'm'].every((k) => livrees.has(O[k]!.orderId)), 'the delivered facts');
    await attendre(() => (essaisEnPanne.get(O['w']!.orderId) ?? 0) >= 1, 'a try on Boutik+ while it is down');
    await pause(1500);
    await mf.dispose();
    for (const [k, o] of Object.entries(O)) T0[k] = lire(WB, o);
    for (const k of ['n', 'p', 'w', 'm']) ref[k] = refDe(T0[k]!);

    /* ── day 31, a deploy whose link is not declared; Boutik+ still down for w ── */
    vieillir(WB, 31 * JOUR);
    monter(WB, RB, { lien: false });
    for (const k of ['n', 'p', 'w', 'm']) await attendre(async () => (await telephone(O[k]!.orderId)) === null, `the erase of ${k}`);
    await jusqua(async () => ['n', 'p', 'w', 'm'].every((k) => lignesNote(O[k]!.orderId).length >= 1), Boolean);
    for (const k of ['n', 'w']) vu[`seau1${k}`] = await octetsDe(ref[k]!);
    await pause(1000);
    await mf.dispose();
    for (const [k, o] of Object.entries(O)) T1[k] = lire(WB, o);

    // A photograph's ref planted in p's row, and a ref that is not the minted shape in m's, through the store.
    ecrire(fichierDe(WB, 'OrderDO', O['p']!.hex), [[NOTE, { ...(T1['p']![NOTE] as Magasin), ref: photo }]]);
    ecrire(fichierDe(WB, 'OrderDO', O['m']!.hex), [[NOTE, { ...(T1['m']![NOTE] as Magasin), ref: MALFORMEE }]]);
    vieillir(WB, 2 * 60 * MINUTE);
    boutikEnPanne.delete(O['w']!.orderId);

    /* ── two hours on: the link declared, media with no bucket; Boutik+ back ── */
    vu['debut2'] = new Date().toISOString();
    monter(WB, RB, { seau: false });
    await jusqua(
      async () =>
        livrees.has(O['w']!.orderId) && refusDe(O['m']!.orderId).length === 1 &&
        ['n', 'p', 'w'].every((k) => lignesNote(O[k]!.orderId).some((l) => l['status'] === 503)),
      Boolean,
    );
    await pause(1000);
    await mf.dispose();
    for (const [k, o] of Object.entries(O)) T2[k] = lire(WB, o);
    vu['alarme2w'] = alarmeMs(fichierDe(WB, 'OrderDO', O['w']!.hex));
    vu['alarme2m'] = alarmeMs(fichierDe(WB, 'OrderDO', O['m']!.hex));
    vu['lignes2m'] = lignesNote(O['m']!.orderId).length;

    /* ── two hours on: healthy ── */
    vieillir(WB, 2 * 60 * MINUTE);
    monter(WB, RB);
    await jusqua(
      async () => [await typeDe(ref['n']!), await typeDe(ref['w']!), refusDe(O['p']!.orderId).length],
      ([n, w, r]) => n === null && w === null && r === 1,
    );
    await pause(1500);
    for (const k of ['n', 'w']) vu[`seau3${k}`] = await octetsDe(ref[k]!);
    vu['seau3photo'] = await octetsDe(photo);
    vu['typePhoto3'] = await typeDe(photo);
    await mf.dispose();
    for (const [k, o] of Object.entries(O)) T3[k] = lire(WB, o);
    vu['alarme3p'] = alarmeMs(fichierDe(WB, 'OrderDO', O['p']!.hex));
    vu['refus3p'] = refusDe(O['p']!.orderId).length;

    /* ── a day on: nothing should ask again ── */
    vieillir(WB, JOUR);
    monter(WB, RB);
    await pause(3000);
    vu['seau4photo'] = await octetsDe(photo);
    await mf.dispose();
    for (const [k, o] of Object.entries(O)) T4[k] = lire(WB, o);
    vu['alarme4p'] = alarmeMs(fichierDe(WB, 'OrderDO', O['p']!.hex));
    vu['alarme4m'] = alarmeMs(fichierDe(WB, 'OrderDO', O['m']!.hex));
  }, 900_000);

  it('day 0: three recordings in the bucket, a photograph beside them, a fact waiting on Boutik+', () => {
    for (const k of ['n', 'p', 'w']) expect(ref[k], k).toMatch(/^media\//);
    expect(vu['typePhoto0']).toBe('image/jpeg');
    expect((T0['w']![LIVRE_BOUTIK] as { status: string }).status).toBe('pending');
  });

  it('V3 — the link missing: her details go, the row waits, said by name on each try, and the bucket keeps her recording', () => {
    for (const k of ['n', 'w']) {
      expect(T1[k]![CONTACT], k).toEqual({ quartier: QUARTIER });
      const r = T1[k]![NOTE] as { status: string; attempts: number; ref: string };
      expect(r, k).toEqual({ status: 'pending', attempts: expect.any(Number), ref: ref[k] });
      expect(r.attempts, k).toBeGreaterThanOrEqual(1);
      expect(lignesNote(O[k]!.orderId)[0], k).toMatchObject({ level: 'error', attempts: 1, reason: 'not_configured' });
      expect(vu[`seau1${k}`], `ASK THE BUCKET: ${k} kept`).toEqual(webm(k === 'n' ? 0x71 : 0x73));
    }
  });

  it('V3 — media with no bucket answers 503: the row still waits and is tried again', () => {
    const avant = (T1['n']![NOTE] as { attempts: number }).attempts;
    const r = T2['n']![NOTE] as { status: string; attempts: number };
    expect(r.status).toBe('pending');
    expect(r.attempts).toBeGreaterThan(avant);
    expect(lignesNote(O['n']!.orderId).find((l) => l['status'] === 503)).toMatchObject({ level: 'warn', attempts: avant + 1 });
  });

  it('V3 — once media is healthy the row says erased and the bucket no longer holds her recording', () => {
    expect(T3['n']![NOTE]).toEqual({ status: 'efface', attempts: (T2['n']![NOTE] as { attempts: number }).attempts + 1, ref: ref['n'], effaceLe: expect.any(String) });
    expect(vu['seau3n'], 'ASK THE BUCKET: gone').toBeNull();
  });

  it('V3 — a photograph’s ref in the row: media refuses it by name, the row records the refusal, the photograph is untouched, and it is never asked again', () => {
    const avant = (T2['p']![NOTE] as { attempts: number }).attempts;
    expect(T3['p']![NOTE]).toEqual({ status: 'refusee', attempts: avant + 1, ref: photo, refus: 'not_audio' });
    const refus = refusDe(O['p']!.orderId);
    expect(refus).toHaveLength(1);
    expect(refus[0]).toMatchObject({ level: 'error', attempts: avant + 1 });
    expect(vu['typePhoto3']).toBe('image/jpeg');
    expect(vu['seau3photo'], 'ASK THE BUCKET: byte for byte').toEqual(photoOctets);
    expect(vu['alarme3p'], 'nothing left to wake for').toBeNull();
    // A day later: no try, no line, the same row.
    expect(T4['p']![NOTE]).toEqual(plusTot(T3['p']![NOTE], JOUR));
    expect(refusDe(O['p']!.orderId)).toHaveLength(vu['refus3p'] as number);
    expect(vu['alarme4p']).toBeNull();
    expect(vu['seau4photo']).toEqual(photoOctets);
  });

  it('V3 — a ref that is not the minted shape: media answers 400, the row records media’s word, one line, and it is never asked again', () => {
    const avant = (T1['m']![NOTE] as { attempts: number }).attempts;
    expect(T2['m']![NOTE]).toEqual({ status: 'refusee', attempts: avant + 1, ref: MALFORMEE, refus: 'malformed' });
    const refus = refusDe(O['m']!.orderId);
    expect(refus).toHaveLength(1);
    expect(refus[0]).toMatchObject({ level: 'error', msg: 'outbox_undelivered', outbox: NOTE, attempts: avant + 1, reason: 'refused' });
    expect(vu['alarme2m'], 'nothing left to wake for').toBeNull();
    // Two more wakes of the world: the same row, no further line, no alarm.
    expect(T3['m']![NOTE]).toEqual(T2['m']![NOTE]);
    expect(T4['m']![NOTE]).toEqual(T2['m']![NOTE]);
    expect(lignesNote(O['m']!.orderId)).toHaveLength(vu['lignes2m'] as number);
    expect(vu['alarme4m']).toBeNull();
  });

  it('V5 — a fact waiting on Boutik+ goes out on the first wake once Boutik+ is back, in the same wake whose try for her recording fails', () => {
    const livre = T2['w']![LIVRE_BOUTIK] as { status: string; deliveredAt?: string };
    expect(livre.status).toBe('delivered');
    expect(livre.deliveredAt! >= (vu['debut2'] as string)).toBe(true);
    const r = T2['w']![NOTE] as { status: string; attempts: number };
    expect(r.status).toBe('pending');
    const panne = lignesNote(O['w']!.orderId).find((l) => l['status'] === 503);
    expect(panne).toMatchObject({ level: 'warn' });
    expect(String(panne!['ts']) >= livre.deliveredAt!, 'the wire went first, in the same wake').toBe(true);
    expect(vu['alarme2w'], 'the row keeps the alarm').not.toBeNull();
    expect(T3['w']![NOTE]).toMatchObject({ status: 'efface', ref: ref['w'] });
    expect(vu['seau3w'], 'ASK THE BUCKET: gone').toBeNull();
  });
});

/* ═══════════════════════ WORLD C — gift lists, once closed ═══════════════════════ */

describe.skipIf(saut !== null)(MEDIAS.titre('a closed gift list keeps nothing: her recording leaves Boutik+ media once no gift order needs it for the rider'), () => {
  /** `seule`: nobody ordered from it. `payee`: a gift paid before she closed it. `enCours`: a gift ordered before, paid after. `muette`: no recording. */
  const NOMS = ['seule', 'payee', 'enCours', 'muette'] as const;
  type Nom = (typeof NOMS)[number];
  interface Liste { token: string; editCle: string; hex: string }
  const L = {} as Record<Nom, Liste>;
  const O: Record<string, Cmd> = {};
  const vu: Record<string, unknown> = {};
  const ref = {} as Record<Nom, string>;
  /** Each list's whole store and its alarm, read with the world stopped, one life after another. */
  const vies: Record<Nom, { magasin: Magasin; alarme: number | null; lue: number }>[] = [];
  const PRISE = (o: Ordre): string => `note-prise:${o.orderId}`;
  const lireListes = (): void => {
    vies.push(Object.fromEntries(NOMS.map((n) => {
      const f = fichierDe(WC, 'WishlistDO', L[n].hex);
      return [n, { magasin: lireTout(f), alarme: alarmeMs(f), lue: Date.now() }];
    })) as (typeof vies)[number]);
  };
  /** Her recording's lines: a list has no order's name to give, so its lines name none. */
  const lignesListe = (): Ligne[] => lignes().filter((l) => l['msg'] === 'outbox_undelivered' && l['outbox'] === NOTE && l['orderId'] === undefined);

  async function creer(nom: Nom, i: number, fond?: number): Promise<void> {
    const r = await post('/listes', {
      slug: SLUG, nom: 'Mariam', pids: [PV], telephone: tel(i),
      livraison: { telephone: tel(i), quartier: QUARTIER, repere: REPERE, zone: `${QUARTIER}, Ouagadougou`, pin: PIN, ...(fond !== undefined ? { audioB64: b64(webm(fond)) } : {}) },
    });
    if (r.status !== 200 || typeof r.json['token'] !== 'string') throw new Error(`setup: liste ${nom} ${r.status} ${r.text}`);
    L[nom] = {
      token: r.json['token'], editCle: String(r.json['editCle']),
      hex: (await mf.getDurableObjectNamespace('WISHLIST')).idFromName(`liste:${r.json['token']}`).toString(),
    };
  }

  beforeAll(async () => {
    MEDIAS.exigerAJour();
    /* ── day 0: four lists, two gifts, then she closes them all ── */
    monter(WC, RC);
    await ouvrirBoutique('nvec', 'NOTEC');
    await creer('seule', 41, 0x81);
    await creer('payee', 42, 0x82);
    await creer('enCours', 43, 0x83);
    await creer('muette', 44);
    O['payee'] = await commande('payee', { listeRef: L.payee.token });
    await payer(O['payee']);
    O['enCours'] = await commande('encours', { listeRef: L.enCours.token });
    await attendre(async () => (await get(`/listes/${L.payee.token}`)).text.includes('"offert":true'), 'the paid wish');
    await mf.dispose();
    lireListes();
    for (const n of ['seule', 'payee', 'enCours'] as const) {
      ref[n] = (vies[0]![n].magasin['liste-record'] as { livraison: { audioRef: string } }).livraison.audioRef;
    }

    monter(WC, RC);
    for (const n of NOMS) {
      const ferme = await post(`/listes/${L[n].token}/fermer`, { editCle: L[n].editCle });
      if (ferme.status !== 200) throw new Error(`setup: fermer ${n} ${ferme.status} ${ferme.text}`);
    }
    vu['portes'] = await Promise.all(NOMS.flatMap((n) => [
      get(`/listes/${L[n].token}`),
      post(`/listes/${L[n].token}`, { editCle: L[n].editCle, pids: [PV] }),
      post(`/listes/${L[n].token}/fermer`, { editCle: L[n].editCle }),
      post(`/listes/${L[n].token}/cadeaux`, { editCle: L[n].editCle }),
    ]));
    await pause(500);
    await mf.dispose();
    lireListes();

    /* ── two minutes on: media has no bucket; the second gift is paid now ── */
    vieillir(WC, 2 * MINUTE);
    monter(WC, RC, { seau: false });
    await payer(O['enCours']!);
    await attendre(() => ['payee', 'enCours'].every((k) => confirmes.has(O[k]!.orderId)), 'the confirmed wires');
    await jusqua(async () => lignesListe().length, (n) => n >= 1);
    await pause(1000);
    await mf.dispose();
    lireListes();

    /* ── two hours on: media healthy; both gifts are delivered ── */
    vieillir(WC, 2 * 60 * MINUTE);
    monter(WC, RC);
    await jusqua(async () => typeDe(ref.seule), (t) => t === null);
    for (const k of ['payee', 'enCours']) await livrer(O[k]!);
    await attendre(() => ['payee', 'enCours'].every((k) => livrees.has(O[k]!.orderId)), 'the delivered facts');
    await pause(1000);
    for (const n of ['seule', 'payee', 'enCours'] as const) vu[`seau3${n}`] = await octetsDe(ref[n]);
    await mf.dispose();
    lireListes();
    for (const k of ['payee', 'enCours']) vu[`contact3${k}`] = lire(WC, O[k]!)[CONTACT];

    /* ── day 31: each gift order lets her details go ── */
    vieillir(WC, 31 * JOUR);
    monter(WC, RC);
    for (const k of ['payee', 'enCours']) await attendre(async () => (await telephone(O[k]!.orderId)) === null, `the erase of ${k}`);
    await pause(1500);
    await mf.dispose();

    /* ── the next day: the lists ask again ── */
    vieillir(WC, JOUR + 2 * MINUTE);
    monter(WC, RC);
    await jusqua(async () => [await typeDe(ref.payee), await typeDe(ref.enCours)], (t) => t.every((x) => x === null));
    await pause(1500);
    for (const n of ['payee', 'enCours'] as const) vu[`seau5${n}`] = await octetsDe(ref[n]);
    await mf.dispose();
    lireListes();
  }, 900_000);

  it('closed at once: every door of the four lists answers « not found », and no store holds a word of hers', () => {
    const portes = vu['portes'] as Rep[];
    expect(portes).toHaveLength(16);
    for (const p of portes) expect([p.status, p.json]).toEqual([404, { ok: false, reason: 'not_found' }]);
    for (const n of NOMS) {
      const texte = JSON.stringify(vies[1]![n].magasin);
      for (const sien of ['Mariam', QUARTIER, REPERE, '70304', '70 30 4', '12.3', 'audio/webm', SLUG]) expect(texte, `${n}: ${sien}`).not.toContain(sien);
    }
    expect(vies[1]!.muette, 'no recording: nothing is left, not even a wake').toMatchObject({ magasin: {}, alarme: null });
  });

  it('what a closed list still holds: her recording’s ref, and the name of each order that took it for the rider, paid or not', () => {
    expect(vies[1]!.seule.magasin).toEqual({ [NOTE]: { attempts: 0, ref: ref.seule } });
    expect(vies[1]!.payee.magasin).toEqual({ [NOTE]: { attempts: 0, ref: ref.payee }, [PRISE(O['payee']!)]: true });
    expect(vies[1]!.enCours.magasin).toEqual({ [NOTE]: { attempts: 0, ref: ref.enCours }, [PRISE(O['enCours']!)]: true });
    for (const n of ['seule', 'payee', 'enCours'] as const) expect(vies[1]![n].alarme, `${n} wakes`).not.toBeNull();
  });

  it('media down: the ref waits with its count, said once per try, and a list whose gift is on its way asks media for nothing', () => {
    const attente = vies[2]!.seule.magasin[NOTE] as { attempts: number; ref: string };
    expect(attente).toEqual({ attempts: expect.any(Number), ref: ref.seule });
    expect(attente.attempts).toBeGreaterThanOrEqual(1);
    expect(lignesListe()[0]).toEqual({
      ts: expect.any(String), level: 'warn', correlation_id: expect.any(String), service: 'storefront-service',
      msg: 'outbox_undelivered', outbox: NOTE, attempts: 1, status: 503,
    });
    expect(JSON.stringify(lignesListe()), 'never her list’s link nor her recording’s ref').not.toMatch(new RegExp(`media/|${NOMS.map((n) => L[n].token).join('|')}`));
    for (const n of ['payee', 'enCours'] as const) {
      expect(vies[2]![n].magasin[NOTE], n).toEqual({ attempts: 0, ref: ref[n] });
      const dans = vies[2]![n].alarme! - vies[2]![n].lue;
      expect(dans > JOUR - 10 * MINUTE && dans <= JOUR, `${n} asks again the next day`).toBe(true);
    }
  });

  it('once media answers, the list nobody ordered from is empty and Boutik+’s bucket no longer holds her recording', () => {
    expect(vu['seau3seule'], 'ASK THE BUCKET: gone').toBeNull();
    expect(vies[3]!.seule).toMatchObject({ magasin: {}, alarme: null });
  });

  it('a gift on its way keeps her recording for the rider: paid before she closed, or ordered before and paid after', () => {
    for (const [n, fond] of [['payee', 0x82], ['enCours', 0x83]] as const) {
      expect(vu[`seau3${n}`], `ASK THE BUCKET: ${n}`).toEqual(webm(fond));
      expect(vu[`contact3${n}`], n).toMatchObject({ quartier: QUARTIER, repere: REPERE, audioRef: ref[n] });
    }
  });

  it('once those orders let her details go, 30 days after they end, the lists erase the recordings and are empty', () => {
    for (const n of ['payee', 'enCours'] as const) {
      expect(vu[`seau5${n}`], `ASK THE BUCKET: ${n}`).toBeNull();
      expect(vies[4]![n], n).toMatchObject({ magasin: {}, alarme: null });
    }
  });
});
