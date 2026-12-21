import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WEBHOOK_KEY_HEADER, composeSandboxConfirmation } from '../../../scripts/sandbox-payment-confirm.mjs';
import { GARDE, LOGISTIQUE, MEDIAS, OFFRE, runtimeDe } from './bundle-voisin';
import { photoOffre } from './photo-offre';
import { OPS_SECRET, boutiqueDe, seance, type Boutique, type Seance } from './seance';

/**
 * ═══ THE RIDER'S ARRIVAL REACHES SHOP+, AND HER CODE DOOR OPENS ═══
 *
 * Her code door opens on the rider's arrival fact (founder ruling,
 * VRAI-ROUTE), and Shop+ hears that fact only as custody's `arrivee`
 * message. Two ways it could fail to land the first time, each crossed on the
 * REAL Workers — Shop+, Boutik+ offer-service and its photo service, Séra
 * logistics and custody, each from its own built bundle (the TRAVERSÉES world):
 *
 *   A. « Je suis arrivé » while custody's departure message is still out at
 *      Shop+. The arrival is sent too, and her door opens.
 *   B. A custody file whose book says « arrived » while its outbox holds no
 *      arrival message (the state a file could be left in; written here into
 *      custody's stopped store, as Séra's own test of the rule does). The
 *      rider's re-tap rebuilds it from custody's own arrival record, and her
 *      door opens at custody's instant.
 *
 * THE ONE STAND-IN IS THE ROAD, NOT A DOOR: custody's SHOP_PROGRESS binding
 * is a relay that hands every request to the real Shop+ Worker unchanged and
 * returns its real answer. It can only make the road worse than a healthy one
 * — hold a send open for a few seconds (a slow answer, under custody's own
 * ten-second send limit), or answer 503 (Shop+ unreachable) — never kinder.
 * Everything else is the TRAVERSÉES world's: native named bindings, Séra's
 * intake by URL, every other host refused and recorded.
 *
 * The outcome is asked of Shop+'s own book: her door, read with her token,
 * and the order's public steps (`/suivi`), which carry the arrival instant
 * Shop+ recorded.
 */

const ICI = dirname(fileURLToPath(import.meta.url));
const SCRIPT = 'dist/worker/worker.mjs';
const SERA_BASE = 'http://sera.test';

const WEBHOOK = 'test-at-payment-webhook';
const FULFILL = 'test-at-fulfillment-write';
const SUPPLY_READ = 'test-at-supply-read';
const PROGRESS_BOUTIK = 'test-at-progress-boutik';
const PROGRESS_SERA = 'test-at-progress-sera';
const SHOP_ARM = 'test-at-shop-arm';
const INTAKE_SHOP = 'test-at-sera-intake-shop';
const INTAKE_BOUTIK = 'test-at-sera-intake-boutik';
// Boutik+ treats a founder key shorter than 32 characters as no key at all.
const BOUTIK_OPS = 'test-at-boutik-ops-founder-key-of-32-plus';
const SERA_OPS = 'test-at-sera-ops';
const CUSTODY_OPS = 'test-at-custody-ops';
const VERIFY = 'test-at-sera-verify';
const PRODUCE = 'test-at-sera-produce';
const LIVREE = 'test-at-sera-livree';

const PV = 'pv-at-1';
/** His number as the Boutik+ under test answered it (the admission in the crossing's setup). */
let SUPPLIER = '';
const ZONE = 'Ouagadougou';
const ALL_PASS = { produit_conforme: true, quantite_complete: true, emballage_intact: true };
const PHOTO_REF = { ref: 'media/0f8fad5b-d9cb-469f-a165-70867728950e', sha256: 'b'.repeat(64), mimeType: 'image/jpeg' };
const LOC = { zone: 'Zogona, Ouagadougou', landmark: 'Pres du marche', directions: '', maskedRelay: '' };
const TRANSIT_OUTBOX_KEY = 'custody:transit-outbox:v1';

/** Ceilings of the bounded waits, never a sleep. */
const BOOK_MS = 30_000;
const PORTE_MS = 20_000;
/**
 * After one failed send, custody's next wake stands one rung out on its own
 * ladder, 30 s · 2¹ (Séra custody `passe`). A message rebuilt meanwhile rides
 * that standing wake, never an earlier one (« a wake already standing flushes
 * it »), so B's door is waited for past that rung.
 */
const RANG_MS = 60_000;

type Json = Record<string, unknown>;
type Reponse = { status: number; json: Json };

let persist = '';
const horsReseau: string[] = [];
let mf!: Miniflare;
let S!: Seance;
let B!: Boutique;
let codeFournisseur = '';
let offerVersion = '';

const saut = OFFRE.raisonSaut ?? MEDIAS.raisonSaut ?? LOGISTIQUE.raisonSaut ?? GARDE.raisonSaut;
const titre = (t: string): string => OFFRE.titre(MEDIAS.titre(LOGISTIQUE.titre(GARDE.titre(t))));

function lireJson(texte: string): Json {
  try {
    return JSON.parse(texte) as Json;
  } catch {
    return {};
  }
}
function exiger(ok: boolean, pourquoi: string): void {
  if (!ok) throw new Error(`setup: ${pourquoi}`);
}
async function jusqua<T>(lire: () => Promise<T>, vu: (v: T) => boolean, plafondMs: number): Promise<T> {
  const fin = Date.now() + plafondMs;
  let v = await lire();
  while (!vu(v) && Date.now() < fin) {
    await new Promise((r) => setTimeout(r, 250));
    v = await lire();
  }
  return v;
}

async function porte(worker: string, chemin: string, cle: string | null, corps?: unknown, entetes: Record<string, string> = {}): Promise<Reponse> {
  const w = await mf.getWorker(worker);
  const res = await w.fetch(`http://${worker}${chemin}`, {
    method: corps === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(cle === null ? {} : { Authorization: `Bearer ${cle}` }), ...entetes },
    ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
  });
  return { status: res.status, json: lireJson(await res.text()) };
}
const shop = (chemin: string, cle: string | null, corps?: unknown, entetes?: Record<string, string>) => porte('storefront-service', chemin, cle, corps, entetes);
const boutik = (chemin: string, cle: string, corps?: unknown) => porte('offer-service', chemin, cle, corps);
const sera = (chemin: string, cle: string, corps?: unknown) => porte('logistics-service', chemin, cle, corps);
const garde = (chemin: string, cle: string, corps?: unknown) => porte('custody-service', chemin, cle, corps);
const webhook = { [WEBHOOK_KEY_HEADER]: WEBHOOK };

function reseau(depuis: string, versSera: boolean) {
  return async (request: Request): Promise<Response> => {
    const u = new URL(request.url);
    if (versSera && u.origin === SERA_BASE) {
      const corps = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text();
      const w = await mf.getWorker('logistics-service');
      return (await w.fetch(request.url, { method: request.method, headers: request.headers, body: corps })) as unknown as Response;
    }
    horsReseau.push(`${depuis} → ${u.host}`);
    throw new TypeError(`no route to ${u.host}`);
  };
}

/* ─────────────────────── the road from custody to Shop+ ─────────────────────── */

interface Passage { orderId: string; stage: string; status: number }
const relais = {
  /** One send of this order and stage held open until `lacher` resolves. */
  retenue: null as null | { cle: string; atteinte: () => void; lacher: Promise<void> },
  /** `orderId:stage` sends that meet Shop+ unreachable (503). */
  injoignable: new Set<string>(),
  /** Every transit send that crossed, with the answer it got. */
  passages: [] as Passage[],
};
const passages = (orderId: string, stage: string) => relais.passages.filter((p) => p.orderId === orderId && p.stage === stage);

async function versShop(request: Request): Promise<Response> {
  const corps = await request.text();
  const lu = lireJson(corps);
  const cle = `${String(lu['orderId'])}:${String(lu['stage'])}`;
  const transit = new URL(request.url).pathname === '/fulfillment/transit';
  if (transit && relais.retenue?.cle === cle) {
    const r = relais.retenue;
    relais.retenue = null;
    r.atteinte();
    await r.lacher;
  }
  if (transit && relais.injoignable.has(cle)) {
    relais.passages.push({ orderId: String(lu['orderId']), stage: String(lu['stage']), status: 503 });
    return new Response('', { status: 503 });
  }
  const w = await mf.getWorker('storefront-service');
  const res = (await w.fetch(request.url, { method: request.method, headers: request.headers, body: corps })) as unknown as Response;
  if (transit) relais.passages.push({ orderId: String(lu['orderId']), stage: String(lu['stage']), status: res.status });
  return res;
}
/** Hold the next send of `orderId:stage`: `atteinte` once it is in, `lacher()` lets it through to Shop+. */
function retenir(orderId: string, stage: string): { atteinte: Promise<void>; lacher: () => void } {
  let atteinte!: () => void;
  let lacher!: () => void;
  const vue = new Promise<void>((r) => { atteinte = r; });
  const libre = new Promise<void>((r) => { lacher = r; });
  relais.retenue = { cle: `${orderId}:${stage}`, atteinte, lacher: libre };
  return { atteinte: vue, lacher };
}

function monde(): Miniflare {
  const module = (nom: string, bundle: string) => [{ type: 'ESModule' as const, path: `${nom}.mjs`, contents: readFileSync(bundle, 'utf8') }];
  return new Miniflare({
    durableObjectsPersist: persist,
    workers: [
      {
        name: 'storefront-service',
        modules: true,
        scriptPath: SCRIPT,
        ...runtimeDe(join(ICI, '..', 'wrangler.toml')),
        durableObjects: {
          STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
          DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', LADDER: 'BuyerLadderDO', COMPTES: 'ResellerAccountsDO',
          ATTRIBUTION_LOCK: 'AttributionLockDO', WISHLIST: 'WishlistDO', DLQ: 'DeadLetterDO', PAYMENT_GROUP: 'PaymentGroupDO',
          COMPTES_CLIENTES: 'BuyerAccountsDO',
        },
        bindings: {
          PAYMENT_WEBHOOK_SECRET: WEBHOOK,
          CHECKOUT_OPS_SECRET: OPS_SECRET,
          FULFILLMENT_WRITE_SECRET: FULFILL,
          SUPPLY_READ_SECRET: SUPPLY_READ,
          PROGRESS_WRITE_SECRET: PROGRESS_BOUTIK,
          SERA_PROGRESS_SECRET: PROGRESS_SERA,
          SHOP_ARM_SECRET: SHOP_ARM,
          SERA_INTAKE_BASE: SERA_BASE,
          SERA_INTAKE_SECRET: INTAKE_SHOP,
        },
        serviceBindings: { OFFER: 'offer-service', CUSTODY: 'custody-service' },
        outboundService: reseau('storefront-service', true),
      },
      {
        name: 'offer-service',
        modules: module('offer-service', OFFRE.bundle),
        ...OFFRE.runtime(),
        durableObjects: { OFFER: 'OfferDO', FULFILLMENT: 'FulfillmentDO' },
        bindings: {
          FULFILLMENT_OPS_SECRET: BOUTIK_OPS,
          FULFILLMENT_WRITE_SECRET: FULFILL,
          SUPPLY_READ_SECRET: SUPPLY_READ,
          PROGRESS_WRITE_SECRET: PROGRESS_BOUTIK,
          SERA_INTAKE_BASE: SERA_BASE,
          SERA_INTAKE_SECRET: INTAKE_BOUTIK,
        },
        // Its own wrangler.toml binds MEDIA_PHOTO to the photo service's private door:
        // every write that names a photo asks that service to keep it, and is refused when it cannot.
        serviceBindings: { STOREFRONT: 'storefront-service', MEDIA_PHOTO: { name: 'media-service', entrypoint: 'PhotoDepot' } },
        outboundService: reseau('offer-service', true),
      },
      {
        name: 'media-service',
        modules: module('media-service', MEDIAS.bundle),
        ...MEDIAS.runtime(),
        r2Buckets: { BUCKET: 'boutik-media-at' },
        outboundService: reseau('media-service', false),
      },
      {
        name: 'logistics-service',
        modules: module('logistics-service', LOGISTIQUE.bundle),
        ...LOGISTIQUE.runtime(),
        durableObjects: { LOGISTICS: 'LogisticsDO' },
        bindings: {
          SERA_OPS_SECRET: SERA_OPS,
          SERA_INTAKE_SHOP_SECRET: INTAKE_SHOP,
          SERA_INTAKE_BOUTIK_SECRET: INTAKE_BOUTIK,
          SERA_RIDER_VERIFY_SECRET: VERIFY,
          SERA_PRODUCE_SECRET: PRODUCE,
          SERA_COURSE_LIVREE_SECRET: LIVREE,
        },
        serviceBindings: { CUSTODY: 'custody-service' },
        outboundService: reseau('logistics-service', false),
      },
      {
        name: 'custody-service',
        modules: module('custody-service', GARDE.bundle),
        ...GARDE.runtime(),
        durableObjects: { CUSTODY: 'CustodyDO', PACKAGE_CLAIM: 'PackageClaimDO' },
        bindings: {
          SERA_CUSTODY_OPS_SECRET: CUSTODY_OPS,
          SERA_PRODUCE_SECRET: PRODUCE,
          SHOP_ARM_SECRET: SHOP_ARM,
          SERA_RIDER_VERIFY_SECRET: VERIFY,
          SERA_COURSE_LIVREE_SECRET: LIVREE,
          SHOP_PROGRESS_SECRET: PROGRESS_SERA,
        },
        serviceBindings: { LOGISTICS: 'logistics-service', SHOP_PROGRESS: versShop },
        outboundService: reseau('custody-service', false),
      },
    ],
  });
}

/* ─────────────────────────────── the roads ─────────────────────────────── */

interface Commande { readonly orderId: string; readonly jeton: string }

async function commander(n: string): Promise<Commande> {
  const q = await shop('/checkout/quote', null, {
    slug: B.slug, pid: PV, paymentMode: 'FULL_PREPAY', zoneTo: ZONE,
    attributionResellerId: S.accountId, requestKey: `rk-at-${n}-${'x'.repeat(12)}`,
  });
  exiger(q.status === 200 && typeof q.json['quoteId'] === 'string', `quote ${q.status} ${JSON.stringify(q.json)}`);
  const quoteId = q.json['quoteId'] as string;
  const r = await shop(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, null, { commandId: `cmd-reserve-at-${n}`, holderRef: `holder-at-${n}` });
  exiger(r.status === 200, `reserve ${r.status} ${JSON.stringify(r.json)}`);
  const o = await shop('/checkout/order', null, { quoteId, holderRef: `holder-at-${n}`, commandId: `cmd-order-at-${n}` });
  exiger(o.status === 200 && typeof o.json['buyerRef'] === 'string', `order ${o.status}`);
  const c = { orderId: `ord-${quoteId}`, jeton: o.json['buyerRef'] as string };
  const id = encodeURIComponent(c.orderId);
  const avant = await shop(`/checkout/webhook/order/${id}`, null, undefined, webhook);
  exiger(avant.status === 200 && avant.json['state'] === 'payment_pending', `order read ${avant.status}`);
  const cle = await shop(`/checkout/webhook/leg-key/${id}?leg=checkout`, null, undefined, webhook);
  exiger(cle.status === 200 && typeof cle.json['legKey'] === 'string', `leg key ${cle.status}`);
  const paye = await shop('/checkout/webhook/payment', null, composeSandboxConfirmation(c.orderId, Number(avant.json['amountPaidAtCheckout']), new Date().toISOString(), cle.json['legKey']), webhook);
  exiger(paye.status === 200, `webhook ${paye.status} ${JSON.stringify(paye.json)}`);
  return c;
}

async function moi(codeRider: string): Promise<Json> {
  const r = await sera('/rider/moi', codeRider);
  exiger(r.status === 200, `rider session ${r.status}`);
  return ((r.json['rider'] as Json | undefined)?.['assignment'] as Json | null) ?? {};
}

/** Readied at Boutik+, composed and assigned at Séra, verified and sealed by the rider: he holds the parcel. Returns his code. */
async function course(c: Commande, riderId: string, p: string): Promise<string> {
  const ligne = await jusqua(async () => ((await boutik('/fulfillment/orders', BOUTIK_OPS)).json['orders'] as Json[] | undefined)?.find((o) => o['orderId'] === c.orderId), (l) => l !== undefined, BOOK_MS);
  exiger(ligne !== undefined, 'the paid order never reached Boutik+');
  exiger((await boutik('/fulfillment/accept', codeFournisseur, { orderId: c.orderId })).json['ok'] === true, 'accept');
  const defi = await boutik('/fulfillment/ready/challenge', codeFournisseur, { orderId: c.orderId });
  exiger(typeof defi.json['challenge'] === 'string', `challenge ${JSON.stringify(defi.json)}`);
  const pret = await boutik('/fulfillment/ready', codeFournisseur, {
    orderId: c.orderId, photoRef: PHOTO_REF, readinessChallenge: defi.json['challenge'],
    qty: 1, variant: PV, availableConfirmed: true, at: new Date().toISOString(),
  });
  exiger(pret.json['ok'] === true, `ready ${JSON.stringify(pret.json)}`);
  const attente = await jusqua(async () => ((await sera('/ops/a-preparer', SERA_OPS)).json['attente'] as Json[] | undefined)?.find((l) => l['orderId'] === c.orderId), (l) => l !== undefined, BOOK_MS);
  exiger(attente !== undefined, 'Séra never listed the order as paid and ready');
  const debut = new Date();
  const tache = await sera('/ops/task', SERA_OPS, {
    command_id: `${p}-t`, orderId: c.orderId, location: LOC,
    window: { start: debut.toISOString(), end: new Date(debut.getTime() + 8 * 3_600_000).toISOString() },
  });
  exiger(tache.json['admitted'] === true, `task ${JSON.stringify(tache.json)}`);
  exiger((await sera('/ops/riders', SERA_OPS, { riderId, displayName: riderId, phoneAlias: p })).status === 200, 'rider record');
  exiger((await sera('/ops/riders/certify', SERA_OPS, { riderId, certified: true })).status === 200, 'rider certify');
  const codeRider = (await sera('/ops/rider-code/mint', SERA_OPS, { riderId })).json['code'];
  exiger(typeof codeRider === 'string', 'rider code mint');
  exiger((await sera('/rider/ack-privacy', codeRider as string, {})).status === 200, 'rider privacy');
  exiger((await sera('/rider/shift/start', codeRider as string, {})).status === 200, 'rider shift');
  const donne = await sera('/ops/assign', SERA_OPS, { command_id: `${p}-a`, taskId: tache.json['taskId'], riderId });
  exiger(donne.json['ok'] === true, `assign ${JSON.stringify(donne.json)}`);
  const assignmentId = (donne.json['assignment'] as Json)['assignmentId'];
  exiger((await sera('/rider/assignment/ack', codeRider as string, { assignmentId })).status === 200, 'assignment ack');
  const ouvert = await jusqua(() => garde(`/ops/ledger?orderId=${encodeURIComponent(c.orderId)}`, CUSTODY_OPS), (r) => r.status === 200, BOOK_MS);
  exiger(ouvert.status === 200, 'custody never opened the file');
  const verdict = await boutik('/fulfillment/ramassage/verify', codeFournisseur, { orderId: c.orderId, codeRamassage: (await moi(codeRider as string))['codeRamassage'] });
  exiger(verdict.json['verdict'] === 'confirme', `pickup check ${JSON.stringify(verdict.json)}`);
  const session = await jusqua(() => moi(codeRider as string), (a) => typeof a['codeVerification'] === 'string', BOOK_MS);
  exiger(typeof session['codeVerification'] === 'string', 'Séra never released the verification code');
  const v = await garde('/rider/verification', codeRider as string, {
    orderId: c.orderId, command_id: `${p}-v`, presentedPickupCode: session['codeVerification'],
    checkResults: ALL_PASS, dwellSec: 150, evidenceBundleId: `ev-${p}`,
  });
  exiger(v.json['ok'] === true && v.json['kind'] === 'accepted', `verification ${JSON.stringify(v.json)}`);
  const scelle = await garde('/rider/custody/begin', codeRider as string, { orderId: c.orderId, command_id: `${p}-b`, custodySealId: session['codeScelle'], sealPhotoRefs: [] });
  exiger(scelle.status === 200, `custody begin ${JSON.stringify(scelle.json)}`);
  return codeRider as string;
}

/** HER door, read with her token: 200 with her code once Shop+ holds the arrival. */
const saPorte = (c: Commande) => shop(`/checkout/order/${encodeURIComponent(c.orderId)}/remise`, c.jeton);
/** SHOP+'S BOOK, as her order's public steps carry it. */
const etapes = async (c: Commande): Promise<Json> => (await shop(`/checkout/order/${encodeURIComponent(c.orderId)}/suivi`, null)).json;

/* ─────────────────────── custody's stopped store ─────────────────────── */

function fichiers(d: string): string[] {
  return readdirSync(d).flatMap((nom) => {
    const p = join(d, nom);
    return statSync(p).isDirectory() ? fichiers(p) : [p];
  });
}
/** In custody's STOPPED store: the one transit outbox naming `orderId` loses its arrival message. Returns the rows changed and what is left. */
function arriveePerdue(orderId: string): { rangs: number; reste: string[] } {
  let rangs = 0;
  let reste: string[] = [];
  for (const f of fichiers(persist).filter((x) => x.endsWith('.sqlite') && !x.includes('metadata'))) {
    const db = new DatabaseSync(f);
    try {
      if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_cf_KV'").all().length === 0) continue;
      const lignes = db.prepare('SELECT key, value FROM _cf_KV').all() as unknown as { key: Uint8Array; value: Uint8Array }[];
      for (const l of lignes) {
        if (Buffer.from(l.key).toString('latin1') !== TRANSIT_OUTBOX_KEY) continue;
        const boite = deserialize(Buffer.from(l.value)) as Record<string, { body?: { orderId?: string } }>;
        if (!Object.values(boite).some((r) => r.body?.orderId === orderId)) continue;
        const { arrivee: _perdue, ...autres } = boite;
        db.prepare('UPDATE _cf_KV SET value = ? WHERE key = ?').run(serialize(autres), l.key);
        rangs += 1;
        const relu = db.prepare('SELECT value FROM _cf_KV WHERE key = ?').get(l.key) as unknown as { value: Uint8Array };
        reste = Object.keys(deserialize(Buffer.from(relu.value)) as object);
      }
    } finally {
      db.close();
    }
  }
  return { rangs, reste };
}

/* ─────────────────────────────── the crossing ─────────────────────────────── */

describe.skipIf(saut !== null)(titre('the rider\'s arrival reaches Shop+, on the real Workers, and her code door opens'), () => {
  beforeAll(async () => {
    OFFRE.exigerAJour();
    MEDIAS.exigerAJour();
    LOGISTIQUE.exigerAJour();
    GARDE.exigerAJour();
    persist = mkdtempSync(join(tmpdir(), 'arrivee-traversee-'));
    mf = monde();
    await mf.ready;
    // Boutik+ gives a supplier his number from the name the founder types;
    // the crossings use the number the book answered, never one made up here.
    const minted = await boutik('/fulfillment/supplier-code', BOUTIK_OPS, { nom: 'Awa Bazin' });
    exiger(
      minted.status === 200 && typeof minted.json['code'] === 'string' && typeof minted.json['supplierId'] === 'string',
      `supplier code ${minted.status}`,
    );
    SUPPLIER = minted.json['supplierId'] as string;
    codeFournisseur = minted.json['code'] as string;
    const maintenant = Date.now();
    const seeded = await boutik('/offers', BOUTIK_OPS, {
      commandId: 'seed-at-1',
      offerId: 'offer-at-1',
      product: {
        id: PV, supplierId: SUPPLIER, version: 1, name: 'Bazin brode', productCode: 'FASO-AT',
        facts: {}, category: 'fashion_bags_fabrics', zone: 'Gounghin', moderationState: 'approved', status: 'active', supplyMode: 'SELLER_HELD',
      },
      draft: {
        productVersionId: PV, basePrice: 8_000, resellerCommission: 800, eligibleVariants: [], zones: [],
        effective: new Date(maintenant - 86_400_000).toISOString(), expiry: new Date(maintenant + 180 * 86_400_000).toISOString(),
      },
      available: 20,
      asOf: new Date(maintenant).toISOString(),
      assets: photoOffre('seed-at-1'),
    });
    exiger(seeded.status === 200, `seed ${seeded.status} ${JSON.stringify(seeded.json)}`);
    offerVersion = String(((await boutik(`/supply-projection/${PV}`, SUPPLY_READ)).json['value'] as Json)['offerVersion']);
    S = await seance(mf, 'at');
    B = boutiqueDe(S, 'ARRIVEE');
    const at = new Date().toISOString();
    const cree = await shop('/storefronts', null, {
      commandId: 'cmd-create-at', id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
      name: 'Boutique de l\'arrivée', zone: ZONE, category: 'Général', correlationId: 'corr-at', at,
    }, { Authorization: S.bearer.Authorization });
    exiger(cree.status === 200, `storefront ${cree.status} ${JSON.stringify(cree.json)}`);
    await shop(`/storefronts/${encodeURIComponent(B.id)}/publish`, null, { correlationId: 'corr-en-ligne' }, { Authorization: S.bearer.Authorization });
    const publie = await shop('/listings', null, {
      commandId: 'cmd-listing-at', listingId: `lst-${B.id}-${PV}`, storefrontId: B.id, resellerId: S.accountId,
      productVersionId: PV, offerVersion, markup: 1_500, correlationId: 'corr-at', at,
    }, { Authorization: S.bearer.Authorization });
    exiger(publie.json['status'] === 'published', `listing ${publie.status} ${JSON.stringify(publie.json)}`);
  }, 120_000);

  afterAll(async () => {
    await mf?.dispose();
    if (persist !== '') rmSync(persist, { recursive: true, force: true });
  }, 30_000);

  it('A · « Je suis arrivé » while the departure is still out at Shop+: the arrival lands once, and her door opens with her code', async () => {
    const c = await commander('a1');
    const codeRider = await course(c, 'rider-at-a', 'ata');
    exiger((await saPorte(c)).status === 404, 'her door is closed before the rider arrives');

    const depart = retenir(c.orderId, 'en_route');
    const part = await garde('/rider/transit/depart', codeRider, { orderId: c.orderId, command_id: 'ata-dep' });
    exiger(part.status === 200, `depart ${part.status} ${JSON.stringify(part.json)}`);
    await Promise.race([depart.atteinte, new Promise((_, non) => setTimeout(() => non(new Error('setup: the departure never left custody')), BOOK_MS))]);
    const arrive = await garde('/rider/transit/arrive', codeRider, { orderId: c.orderId, command_id: 'ata-arr' });
    exiger(arrive.status === 200 && arrive.json['status'] === 'arrived', `arrive ${arrive.status} ${JSON.stringify(arrive.json)}`);
    depart.lacher(); // Shop+ answers the departure only now

    const sienne = await jusqua(() => saPorte(c), (r) => r.status === 200, PORTE_MS);
    expect(sienne.status, `her door never opened: Shop+ heard ${JSON.stringify(relais.passages.filter((p) => p.orderId === c.orderId))}`).toBe(200);
    expect(sienne.json['code']).toMatch(/^\d{6}$/);
    expect((await etapes(c))['arrivedAt'], 'Shop+ holds custody\'s own arrival instant').toBe(arrive.json['at']);
    expect(passages(c.orderId, 'arrivee'), 'the arrival crossed once').toEqual([{ orderId: c.orderId, stage: 'arrivee', status: 200 }]);
    expect(horsReseau).toEqual([]);
  }, 240_000);

  it('B · a file that says « arrived » with no arrival message: the rider\'s re-tap brings it to Shop+, and her door opens at custody\'s instant', async () => {
    const c = await commander('b1');
    const codeRider = await course(c, 'rider-at-b', 'atb');
    const part = await garde('/rider/transit/depart', codeRider, { orderId: c.orderId, command_id: 'atb-dep' });
    exiger(part.status === 200, `depart ${part.status}`);
    await jusqua(async () => passages(c.orderId, 'en_route'), (p) => p.some((x) => x.status === 200), BOOK_MS);
    exiger(passages(c.orderId, 'en_route').some((x) => x.status === 200), 'Shop+ never recorded the departure');
    // Shop+ is unreachable when the arrival is first sent…
    relais.injoignable.add(`${c.orderId}:arrivee`);
    const arrive = await garde('/rider/transit/arrive', codeRider, { orderId: c.orderId, command_id: 'atb-arr' });
    exiger(arrive.status === 200 && arrive.json['status'] === 'arrived', `arrive ${JSON.stringify(arrive.json)}`);
    await jusqua(async () => passages(c.orderId, 'arrivee'), (p) => p.length > 0, BOOK_MS);
    exiger(passages(c.orderId, 'arrivee').length > 0, 'the arrival never left custody');

    // …and custody's file is left with the arrival in its book but no message for it.
    await mf.dispose();
    const perte = arriveePerdue(c.orderId);
    expect(perte.rangs, 'setup: one custody outbox names this order').toBe(1);
    expect(perte.reste, 'setup: the arrival message is gone from it').toEqual(['en_route']);
    relais.injoignable.clear();
    mf = monde();
    await mf.ready;
    expect((await saPorte(c)).status, 'setup: Shop+ never heard the arrival').toBe(404);

    const encore = await garde('/rider/transit/arrive', codeRider, { orderId: c.orderId, command_id: 'atb-arr-2' });
    expect(encore.json, 'the re-tap answers custody\'s first instant').toMatchObject({ ok: true, status: 'deja', at: arrive.json['at'] });
    const sienne = await jusqua(() => saPorte(c), (r) => r.status === 200, RANG_MS + PORTE_MS);
    expect(sienne.status, `her door never opened: Shop+ heard ${JSON.stringify(passages(c.orderId, 'arrivee'))}`).toBe(200);
    expect(sienne.json['code']).toMatch(/^\d{6}$/);
    expect((await etapes(c))['arrivedAt'], 'at custody\'s own instant, never the re-tap\'s').toBe(arrive.json['at']);
    expect(horsReseau).toEqual([]);
  }, 300_000);
});
