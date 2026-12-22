import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { WEBHOOK_KEY_HEADER, composeSandboxConfirmation } from '../../../scripts/sandbox-payment-confirm.mjs';
import { GARDE, LOGISTIQUE, MEDIAS, OFFRE, runtimeDe } from './bundle-voisin';
import { photoOffre } from './photo-offre';
import { OPS_SECRET, boutiqueDe, cleC, seance, type Boutique, type Seance } from './seance';

/**
 * ═══ TRAVERSÉES — THE FOUR MONEY AND CUSTODY CROSSINGS, ON THE REAL WORKERS ═══
 *
 * Founder law (2026-08-08): « a slice that crosses a seam is not done until
 * ONE test crosses that seam end to end … ask the LEDGER for the outcome
 * rather than believing the response. » Each seam below was proven until now
 * by two halves: Shop+ against a stand-in of its neighbour, the neighbour
 * against a stand-in of Shop+. A change on one side, with its own green test,
 * left both halves green. Here the five Workers run together, and each
 * crossing asks the RECEIVER'S OWN BOOK, through the receiver's own read door:
 *
 *   1. PAID → Boutik+. Shop+ sends order.confirmed.v1 to /fulfillment/order-
 *      confirmed. The book: Boutik+'s founder list (/fulfillment/orders).
 *   2. PAID → Séra. Shop+ sends its funding fact to logistics /intake/funding.
 *      The book: Séra's list of paid and ready orders with no course
 *      (/ops/a-preparer), which also needs Boutik+'s readiness, so the
 *      supplier readies the order on his own doors first.
 *   3. THE HANDOVER CODE → custody. Shop+ arms custody with her code at
 *      /produce-shop/secrets/arm. The book: custody's ledger and its door
 *      acts (/ops/ledger, /ops/attestations).
 *   4. DELIVERED. Custody tells Shop+ on its SHOP_PROGRESS binding, Shop+
 *      relays to Boutik+ /fulfillment/delivered. The books: Shop+'s buyer
 *      view and its founder read of the order's lines, then Boutik+'s list.
 *   5. REFUSED AT PICKUP. An order whose pickup was refused is cancelled for delivery at Séra. The book: Séra's « Retirer », « à préparer » and compose doors.
 *   6. PAID AT HER DOOR before Séra opened her custody file. Shop+ forwards
 *      the provider's door confirmation to custody /produce-shop/door-signal.
 *      The book: custody's ledger and its drop door.
 *   9. HER SHOP PAGE. Shop+ asks Boutik+ for her products, each on Boutik+'s
 *      own single read. The books: the page itself, and Shop+'s listing once
 *      Boutik+ says a product is gone.
 *
 * WHAT CROSSING 3 PROVES, AND WHAT IT DOES NOT. No read anywhere surfaces an
 * armed code: custody keeps digests only, by design. So the arm is proven at
 * the door it exists for: ONE wrong six-digit try first (custody's ledger
 * still names the rider, its door acts record the try refused, Shop+ still
 * says not delivered), then her code, read at her own door and nowhere else,
 * moves the ledger to the customer. One wrong try per course: custody counts
 * tries. Shop+'s internal wire row (/entry/outbox, custodyArm.status) is read
 * only as a « ready to try » signal, never asserted: its ceiling is
 * ARM_SIGNAL_MS, and when that passes the test goes on to the door and lets
 * custody's book decide. It does NOT prove that the code custody holds is
 * byte-for-byte hers by any read; it proves that hers opens the door and a
 * wrong one does not.
 *
 * WHAT RUNS: ONE Miniflare, five Workers, each from its own built bundle on
 * the runtime its own wrangler.toml names: Shop+ (this repository), Boutik+
 * offer-service and media-service, Séra logistics-service and custody-service.
 * They reach each other on native named service bindings, exactly the
 * bindings their wrangler.toml files declare (OFFER, CUSTODY, STOREFRONT,
 * MEDIA_PHOTO, LOGISTICS, SHOP_PROGRESS). No Worker, no Durable Object and no
 * app module is stubbed.
 *
 * THE NETWORK: Shop+ and Boutik+ reach Séra's intake by URL
 * (SERA_INTAKE_BASE). Their outbound fetch to `sera.test` is handed to the
 * logistics Worker unchanged; every other host, from any Worker, is refused
 * and recorded, and each crossing ends by asserting that nothing was.
 *
 * WHO DOES WHAT, each at the real door they use: a reseller is seated and
 * opens her shop (seance.ts); the buyer quotes, reserves and orders; the
 * provider's half is played by the founder's own sandbox tool's composer
 * (scripts/sandbox-payment-confirm.mjs) on the webhook door; the founder
 * seeds the product and mints the supplier's code at Boutik+; the supplier
 * accepts, readies and checks the pickup code with his code; Séra's founder
 * composes and assigns the course; the rider acts with his own code on
 * logistics and custody; the buyer reads her code at her own door.
 *
 * STATED STAND-INS, none of them on a crossing: Shop+'s MEDIA binding, R2
 * bucket and rate limiters are unbound (the limiters fail open), and its two
 * media base addresses (MEDIA_PUBLIC_BASE, PRODUCT_MEDIA_BASE, used only for
 * media links) are unset; Boutik+'s
 * and Séra logistics' MEDIA_AUDIO are unbound; the offer's photos and the
 * readiness photo are well-formed media refs with no upload (the offer door
 * checks their shape, then asks the real photo service to keep them, which
 * says yes and changes nothing, since it holds none of them); no
 * protection-fund binding exists in any of these five Workers.
 *
 * The neighbours' bundles live in their own repositories (bundle-voisin.ts):
 * skipped with the reason in the title on a laptop without them; under CI
 * nothing skips and a missing or stale bundle fails.
 */

const ICI = dirname(fileURLToPath(import.meta.url));
const SCRIPT = 'dist/worker/worker.mjs';
const SERA_BASE = 'http://sera.test';

const WEBHOOK = 'test-p18-payment-webhook';
const FULFILL = 'test-p18-fulfillment-write';
const SUPPLY_READ = 'test-p18-supply-read';
const PROGRESS_BOUTIK = 'test-p18-progress-boutik';
const PROGRESS_SERA = 'test-p18-progress-sera';
const SHOP_ARM = 'test-p18-shop-arm';
const INTAKE_SHOP = 'test-p18-sera-intake-shop';
const INTAKE_BOUTIK = 'test-p18-sera-intake-boutik';
// Boutik+ treats a founder key shorter than 32 characters as no key at all.
const BOUTIK_OPS = 'test-p18-boutik-ops-founder-key-of-32-plus';
const SERA_OPS = 'test-p18-sera-ops';
const CUSTODY_OPS = 'test-p18-custody-ops';
const VERIFY = 'test-p18-sera-verify';
const PRODUCE = 'test-p18-sera-produce';
const LIVREE = 'test-p18-sera-livree';

const PV = 'pv-p18-1';
/** His number as the Boutik+ under test answered it (the admission in the crossings' setup). */
let SUPPLIER = '';
const BASE_PRICE = 8_000;
const ZONE = 'Ouagadougou';
const PREPAY = 'FULL_PREPAY';
const ALL_PASS = { produit_conforme: true, quantite_complete: true, emballage_intact: true };
const PHOTO_REF = { ref: 'media/0f8fad5b-d9cb-469f-a165-70867728950e', sha256: 'b'.repeat(64), mimeType: 'image/jpeg' };
const LOC = { zone: 'Zogona, Ouagadougou', landmark: 'Pres du marche', directions: '', maskedRelay: '' };

/** Ceilings of the bounded waits, each a wire's at-least-once road under a slow machine, never a sleep. */
const BOOK_MS = 30_000;
const ARM_SIGNAL_MS = 20_000;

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

/** A setup step that did not happen is not a crossing that failed: it says so by name. */
function exiger(ok: boolean, pourquoi: string): void {
  if (!ok) throw new Error(`setup: ${pourquoi}`);
}

/** A bounded wait: reads until `vu` holds or `plafondMs` passes, returns the last read, never throws. The assertion after it decides. */
async function jusqua<T>(lire: () => Promise<T>, vu: (v: T) => boolean, plafondMs: number): Promise<T> {
  const fin = Date.now() + plafondMs;
  let v = await lire();
  while (!vu(v) && Date.now() < fin) {
    await new Promise((r) => setTimeout(r, 250));
    v = await lire();
  }
  return v;
}

/** One call at one Worker's own door, as its caller would make it. */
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

/** The network: Séra's intake by URL is the logistics Worker; any other host is refused and recorded. */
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

function monde(): Miniflare {
  const module = (nom: string, bundle: string) => [{ type: 'ESModule' as const, path: `${nom}.mjs`, contents: readFileSync(bundle, 'utf8') }];
  return new Miniflare({
    durableObjectsPersist: persist,
    workers: [
      {
        // First: the entry Worker, so seance() and dispatchFetch reach Shop+.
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
        r2Buckets: { BUCKET: 'boutik-media-p18' },
        outboundService: reseau('media-service', false),
      },
      {
        name: 'logistics-service',
        modules: module('logistics-service', LOGISTIQUE.bundle),
        ...LOGISTIQUE.runtime(),
        durableObjects: { LOGISTICS: 'LogisticsDO' },
        // Each producer holds its own intake key; the shared key is left unset.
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
        serviceBindings: { LOGISTICS: 'logistics-service', SHOP_PROGRESS: 'storefront-service' },
        outboundService: reseau('custody-service', false),
      },
    ],
  });
}

/* ─────────────────────────────── the books ─────────────────────────────── */

/** BOUTIK+'S BOOK: the order's row on the founder's list, read with his key. */
async function ligneBoutik(orderId: string): Promise<Json | undefined> {
  const r = await boutik('/fulfillment/orders', BOUTIK_OPS);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json['orders'] as Json[]).find((o) => o['orderId'] === orderId);
}
/** SÉRA'S BOOK: the founder's list of paid and ready orders with no course. */
async function ligneSera(orderId: string): Promise<Json | undefined> {
  const r = await sera('/ops/a-preparer', SERA_OPS);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json['attente'] as Json[]).find((l) => l['orderId'] === orderId);
}
/** CUSTODY'S LEDGER. */
const registre = (orderId: string) => garde(`/ops/ledger?orderId=${encodeURIComponent(orderId)}`, CUSTODY_OPS);
/** CUSTODY'S DOOR ACTS for one kind: kind, id, instant, rider and outcome only, no secret. */
async function actes(orderId: string, kind: string): Promise<Json[]> {
  const r = await garde(`/ops/attestations?orderId=${encodeURIComponent(orderId)}`, CUSTODY_OPS);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json['doorActs'] as Json[]).filter((a) => a['kind'] === kind);
}
/** SHOP+'S BOOK, as the buyer reads it: her order's view, with the token her order answered. */
async function vueAcheteuse(c: Commande): Promise<Json> {
  const r = await shop(`/checkout/order/${encodeURIComponent(c.orderId)}`, c.jeton);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return r.json;
}
/** SHOP+'S BOOK, as the founder reads it on key C: the order's lines as stored. */
async function lignesFondateur(orderId: string): Promise<Json> {
  const res = await mf.dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party`, { headers: cleC });
  expect(res.status).toBe(200);
  return lireJson(await res.text());
}
/** The quote as Shop+ stored it, immutable: the figures every line must copy. */
async function devisStocke(quoteId: string): Promise<Json> {
  const ns = await mf.getDurableObjectNamespace('CHECKOUT', 'storefront-service');
  const res = await ns.get(ns.idFromName(quoteId)).fetch('https://do/entry');
  return (lireJson(await res.text())['quote'] as Json | undefined) ?? {};
}
/** « Ready to try » only (crossing 3's header): the state of Shop+'s arm wire. Read, never asserted. */
async function armeChezShop(orderId: string): Promise<string | undefined> {
  const ns = await mf.getDurableObjectNamespace('ORDER', 'storefront-service');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/outbox');
  return (lireJson(await res.text())['custodyArm'] as Json | undefined)?.['status'] as string | undefined;
}

/* ─────────────────────────────── the roads ─────────────────────────────── */

interface Commande {
  readonly orderId: string;
  readonly quoteId: string;
  readonly jeton: string;
}

/** The buyer's own road: quote → reserve → order. */
async function commander(n: string): Promise<Commande> {
  const q = await shop('/checkout/quote', null, {
    slug: B.slug, pid: PV, paymentMode: PREPAY, zoneTo: ZONE,
    attributionResellerId: S.accountId, requestKey: `rk-p18-${n}-${'x'.repeat(12)}`,
  });
  exiger(q.status === 200 && typeof q.json['quoteId'] === 'string', `quote ${q.status} ${JSON.stringify(q.json)}`);
  const quoteId = q.json['quoteId'] as string;
  const r = await shop(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, null, { commandId: `cmd-reserve-p18-${n}`, holderRef: `holder-p18-${n}` });
  exiger(r.status === 200, `reserve ${r.status} ${JSON.stringify(r.json)}`);
  const o = await shop('/checkout/order', null, { quoteId, holderRef: `holder-p18-${n}`, commandId: `cmd-order-p18-${n}` });
  exiger(o.status === 200 && typeof o.json['buyerRef'] === 'string', `order ${o.status}`);
  return { orderId: `ord-${quoteId}`, quoteId, jeton: o.json['buyerRef'] as string };
}

/** The provider's half, composed by the founder's own sandbox tool, on the webhook door. */
async function payer(c: Commande): Promise<void> {
  const id = encodeURIComponent(c.orderId);
  const avant = await shop(`/checkout/webhook/order/${id}`, null, undefined, webhook);
  exiger(avant.status === 200 && avant.json['state'] === 'payment_pending', `order read ${avant.status} ${String(avant.json['state'])}`);
  const cle = await shop(`/checkout/webhook/leg-key/${id}?leg=checkout`, null, undefined, webhook);
  exiger(cle.status === 200 && typeof cle.json['legKey'] === 'string', `leg key ${cle.status}`);
  const paye = await shop('/checkout/webhook/payment', null, composeSandboxConfirmation(c.orderId, Number(avant.json['amountPaidAtCheckout']), new Date().toISOString(), cle.json['legKey']), webhook);
  exiger(paye.status === 200, `webhook ${paye.status} ${JSON.stringify(paye.json)}`);
  const apres = await shop(`/checkout/webhook/order/${id}`, null, undefined, webhook);
  exiger(apres.json['state'] === 'confirmed', `the order did not reach confirmed: ${String(apres.json['state'])}`);
}

/** The supplier readies the paid order on his own doors, with his own code. Returns the instant his book recorded. */
async function pretParLui(orderId: string): Promise<string> {
  const ligne = await jusqua(() => ligneBoutik(orderId), (l) => l !== undefined, BOOK_MS);
  exiger(ligne !== undefined, `the paid order never reached Boutik+'s book within ${BOOK_MS} ms`);
  const accepte = await boutik('/fulfillment/accept', codeFournisseur, { orderId });
  exiger(accepte.json['ok'] === true, `accept ${accepte.status} ${JSON.stringify(accepte.json)}`);
  const defi = await boutik('/fulfillment/ready/challenge', codeFournisseur, { orderId });
  exiger(defi.json['ok'] === true && typeof defi.json['challenge'] === 'string', `challenge ${defi.status} ${JSON.stringify(defi.json)}`);
  const pret = await boutik('/fulfillment/ready', codeFournisseur, {
    orderId, photoRef: PHOTO_REF, readinessChallenge: defi.json['challenge'],
    qty: 1, variant: PV, availableConfirmed: true, at: new Date().toISOString(),
  });
  exiger(pret.json['ok'] === true, `ready ${pret.status} ${JSON.stringify(pret.json)}`);
  const readyAt = ((await ligneBoutik(orderId))?.['fulfillment'] as Json | undefined)?.['readyAt'];
  exiger(typeof readyAt === 'string', 'Boutik+ holds no readyAt after his ready');
  return readyAt as string;
}

/** The rider's own session read: what Séra released to his phone. */
async function moi(codeRider: string): Promise<Json> {
  const r = await sera('/rider/moi', codeRider);
  exiger(r.status === 200, `rider session ${r.status}`);
  return ((r.json['rider'] as Json | undefined)?.['assignment'] as Json | null) ?? {};
}

interface Course {
  readonly codeRider: string;
  readonly chain: Json;
  readonly codeScelle: string;
}

/**
 * The course to the seal: readied at Boutik+, composed and assigned at Séra,
 * custody's file opened, the pickup code checked by the supplier, the
 * package verified and sealed by the rider. Every step is setup: a refusal
 * here throws by name, it is not one of the four crossings.
 */
async function course(c: Commande, riderId: string, p: string): Promise<Course> {
  await pretParLui(c.orderId);
  const ligne = await jusqua(() => ligneSera(c.orderId), (l) => l !== undefined, BOOK_MS);
  exiger(ligne !== undefined, `Séra never listed ${c.orderId} as paid and ready within ${BOOK_MS} ms`);
  const debut = new Date();
  const tache = await sera('/ops/task', SERA_OPS, {
    command_id: `${p}-t`, orderId: c.orderId, location: LOC,
    window: { start: debut.toISOString(), end: new Date(debut.getTime() + 8 * 3_600_000).toISOString() },
  });
  exiger(tache.json['admitted'] === true, `task ${tache.status} ${JSON.stringify(tache.json)}`);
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
  const ouvert = await jusqua(() => registre(c.orderId), (r) => r.status === 200, BOOK_MS);
  exiger(ouvert.status === 200, `custody never opened the file of ${c.orderId}`);

  const verdict = await boutik('/fulfillment/ramassage/verify', codeFournisseur, { orderId: c.orderId, codeRamassage: (await moi(codeRider as string))['codeRamassage'] });
  exiger(verdict.json['verdict'] === 'confirme', `pickup check ${verdict.status} ${JSON.stringify(verdict.json)}`);
  const session = await jusqua(() => moi(codeRider as string), (a) => typeof a['codeVerification'] === 'string', BOOK_MS);
  exiger(typeof session['codeVerification'] === 'string', 'Séra never released the verification code to the rider');
  const v = await garde('/rider/verification', codeRider as string, {
    orderId: c.orderId, command_id: `${p}-v`, presentedPickupCode: session['codeVerification'],
    checkResults: ALL_PASS, dwellSec: 150, evidenceBundleId: `ev-${p}`,
  });
  exiger(v.json['ok'] === true && v.json['kind'] === 'accepted', `verification ${v.status} ${JSON.stringify(v.json)}`);
  const scelle = await garde('/rider/custody/begin', codeRider as string, { orderId: c.orderId, command_id: `${p}-b`, custodySealId: session['codeScelle'], sealPhotoRefs: [] });
  exiger(scelle.status === 200, `custody begin ${scelle.status} ${JSON.stringify(scelle.json)}`);
  return { codeRider: codeRider as string, chain: scelle.json['chain'] as Json, codeScelle: session['codeScelle'] as string };
}

/** On the road, at her door, her code read at HER door, and the delivery evidence: everything up to the drop. */
async function aSaPorte(c: Commande, k: Course, p: string): Promise<string> {
  const part = await garde('/rider/transit/depart', k.codeRider, { orderId: c.orderId, command_id: `${p}-dep` });
  exiger(part.status === 200, `depart ${part.status} ${JSON.stringify(part.json)}`);
  // « Ready to try », never asserted: past the ceiling the drop below goes on and custody's book decides.
  await jusqua(() => armeChezShop(c.orderId), (s) => s === 'delivered', ARM_SIGNAL_MS);
  const arrive = await garde('/rider/transit/arrive', k.codeRider, { orderId: c.orderId, command_id: `${p}-arr` });
  exiger(arrive.status === 200, `arrive ${arrive.status} ${JSON.stringify(arrive.json)}`);
  const sienne = await jusqua(() => shop(`/checkout/order/${encodeURIComponent(c.orderId)}/remise`, c.jeton), (r) => r.status === 200, BOOK_MS);
  exiger(sienne.status === 200 && typeof sienne.json['code'] === 'string', `her door never opened after arrival (${sienne.status})`);
  const preuve = await garde('/rider/delivery/evidence', k.codeRider, {
    orderId: c.orderId, command_id: `${p}-ev`,
    bundle: { taskId: k.chain['task_id'], packageId: k.chain['package_id'], custodySealId: k.codeScelle, artifacts: [], capturedAt: new Date().toISOString() },
  });
  exiger(preuve.status === 200, `evidence ${preuve.status} ${JSON.stringify(preuve.json)}`);
  return sienne.json['code'] as string;
}

/**
 * The exposure gate flags this file, on the field below. It is
 * named here because this crossing hands custody the code the buyer read at
 * her own remise door, in the field the rider's drop door reads, and never on
 * a seller or reseller surface. The gate names this file and this field in
 * its allow list, on the founder's word (2026-11-29).
 */
const deposer = (c: Commande, k: Course, commandId: string, code: string) =>
  garde('/rider/delivery/drop', k.codeRider, { orderId: c.orderId, command_id: commandId, dropCode: code });

/* ──────────────────── a Séra book brought back to an earlier moment ──────────────────── */

/**
 * A REWIND, PLAYED HONESTLY. Séra's rewind brings ONE object's book back to
 * an earlier moment and leaves every other book as it is. Here the world is
 * stopped, that one object's own storage files are put back as they were at
 * the earlier moment, and the world starts again: Shop+, Boutik+ and every
 * other Séra object keep what they hold. Miniflare keeps each object's
 * storage apart, as `<persist>/<worker>-<Class>/<object id>.sqlite` with its
 * -wal and -shm, which is what lets one object, and only it, go back.
 */
interface Photo {
  readonly dossier: string;
  readonly id: string;
  readonly copie: string;
}
const fichiersDe = (dossier: string, id: string): string[] =>
  readdirSync(dossier).filter((f) => f === `${id}.sqlite` || f.startsWith(`${id}.sqlite-`));
async function relancer(): Promise<void> {
  mf = monde();
  await mf.ready;
}
/** The world stopped, a copy of ONE object's own files taken, the world started again. */
async function photo(worker: string, classe: string, binding: string, nom: string): Promise<Photo> {
  const ns = await mf.getDurableObjectNamespace(binding, worker);
  const id = ns.idFromName(nom).toString();
  await mf.dispose();
  const dossier = join(persist, `${worker}-${classe}`);
  const fichiers = fichiersDe(dossier, id);
  exiger(fichiers.includes(`${id}.sqlite`), `${worker} keeps no storage of its own for this ${classe}`);
  const copie = mkdtempSync(join(tmpdir(), 'traversees-photo-'));
  for (const f of fichiers) copyFileSync(join(dossier, f), join(copie, f));
  await relancer();
  return { dossier, id, copie };
}
/** The rewind: the world stopped, that one object's files put back as the photo holds them, the world started again. */
async function rembobiner(p: Photo): Promise<void> {
  await mf.dispose();
  for (const f of fichiersDe(p.dossier, p.id)) rmSync(join(p.dossier, f));
  for (const f of readdirSync(p.copie)) copyFileSync(join(p.copie, f), join(p.dossier, f));
  rmSync(p.copie, { recursive: true, force: true });
  await relancer();
}
/** The founder's « Renvoyer à Séra » on the order, on key C. */
const renvoyer = (orderId: string, commandId: string) =>
  shop(`/checkout/dispatch/${encodeURIComponent(orderId)}/resend-sera`, null, { commandId }, cleC);
/** SHOP+'S BOOK, one wire row's fate as stored: read to know a row was sent again, never asserted alone. */
async function rangChezShop(orderId: string, cle: string): Promise<Json | undefined> {
  const ns = await mf.getDurableObjectNamespace('ORDER', 'storefront-service');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/outbox');
  return lireJson(await res.text())[cle] as Json | undefined;
}

/* ─────────────────────────────── the crossings ─────────────────────────────── */

describe.skipIf(saut !== null)(titre('TRAVERSÉES — the four money and custody crossings, Shop+ with the real Boutik+ and the real Séra'), () => {
  beforeAll(async () => {
    OFFRE.exigerAJour();
    MEDIAS.exigerAJour();
    LOGISTIQUE.exigerAJour();
    GARDE.exigerAJour();
    persist = mkdtempSync(join(tmpdir(), 'traversees-'));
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
      commandId: 'seed-p18-1',
      offerId: 'offer-p18-1',
      product: {
        id: PV, supplierId: SUPPLIER, version: 1, name: 'Bazin brode',
        productCode: 'FASO-P18', facts: {}, category: 'fashion_bags_fabrics',
        zone: 'Gounghin', moderationState: 'approved', status: 'active', supplyMode: 'SELLER_HELD',
      },
      draft: {
        productVersionId: PV, basePrice: BASE_PRICE, resellerCommission: 800,
        eligibleVariants: [], zones: [],
        effective: new Date(maintenant - 86_400_000).toISOString(), expiry: new Date(maintenant + 180 * 86_400_000).toISOString(),
      },
      // Every crossing in this file orders one unit of it (20 through crossing 7,
      // one more for crossing 8): the seed is a budget, kept above the count.
      available: 30,
      asOf: new Date(maintenant).toISOString(),
      assets: photoOffre('seed-p18-1'),
    });
    exiger(seeded.status === 200, `seed ${seeded.status} ${JSON.stringify(seeded.json)}`);
    const projection = await boutik(`/supply-projection/${PV}`, SUPPLY_READ);
    exiger(projection.status === 200, `projection ${projection.status}`);
    offerVersion = String((projection.json['value'] as Json)['offerVersion']);

    S = await seance(mf, 'p18');
    B = boutiqueDe(S, 'TRAVERSE');
    const at = new Date().toISOString();
    const cree = await shop('/storefronts', null, {
      commandId: 'cmd-create-p18', id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
      name: 'Boutique des traversées', zone: ZONE, category: 'Général', correlationId: 'corr-p18', at,
    }, { Authorization: S.bearer.Authorization });
    exiger(cree.status === 200, `storefront ${cree.status} ${JSON.stringify(cree.json)}`);
    await shop(`/storefronts/${encodeURIComponent(B.id)}/publish`, null, { correlationId: 'corr-en-ligne' }, { Authorization: S.bearer.Authorization });
    const publie = await shop('/listings', null, {
      commandId: 'cmd-listing-p18', listingId: `lst-${B.id}-${PV}`, storefrontId: B.id, resellerId: S.accountId,
      productVersionId: PV, offerVersion, markup: 1_500, correlationId: 'corr-p18', at,
    }, { Authorization: S.bearer.Authorization });
    exiger(publie.json['status'] === 'published', `listing ${publie.status} ${JSON.stringify(publie.json)}`);
  }, 120_000);

  afterAll(async () => {
    await mf?.dispose();
    if (persist !== '') rmSync(persist, { recursive: true, force: true });
  }, 30_000);

  describe('1 · paid → Boutik+', () => {
    it("the paid order lands in Boutik+'s own book as Shop+ composed it, joined to its supplier", async () => {
      const c = await commander('0001');
      await payer(c);
      const ligne = await jusqua(() => ligneBoutik(c.orderId), (l) => l !== undefined, BOOK_MS);
      expect(ligne, `the paid order is not in Boutik+'s book after ${BOOK_MS} ms`).toBeDefined();
      expect(ligne).toMatchObject({
        orderId: c.orderId,
        productVersionId: PV,
        offerVersion,
        paymentMode: PREPAY,
        zoneTo: ZONE,
        sellerBasePrice: BASE_PRICE,
        supplierId: SUPPLIER,
        supplierResolved: true,
        paidAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      });
      expect(horsReseau).toEqual([]);
    }, 90_000);
  });

  describe('2 · paid → Séra', () => {
    it("Séra's own book lists the order paid by Shop+'s funding fact and readied by Boutik+, at the instants each recorded", async () => {
      const c = await commander('0002');
      await payer(c);
      const readyAt = await pretParLui(c.orderId);
      const paidAt = (await ligneBoutik(c.orderId))?.['paidAt'];
      const ligne = await jusqua(() => ligneSera(c.orderId), (l) => l !== undefined, BOOK_MS);
      expect(ligne, `Séra does not list the order as paid and ready after ${BOOK_MS} ms`).toBeDefined();
      // Both instants are Shop+'s one confirmation instant: the funding fact and the paid order carry the same clock.
      expect(ligne).toMatchObject({ orderId: c.orderId, paymentMode: PREPAY, fundedAsOf: paidAt, readyAsOf: readyAt });
      expect(horsReseau).toEqual([]);
    }, 120_000);
  });

  describe('3 · the handover code → custody', () => {
    it("custody's book refuses one wrong try and keeps the package with the rider; her code, read at her own door, moves it to her", async () => {
      const RIDER = 'rider-p18-3';
      const c = await commander('0003');
      await payer(c);
      const k = await course(c, RIDER, 'c3');
      const sien = await aSaPorte(c, k, 'c3');
      const faux = String((Number(sien) + 1) % 1_000_000).padStart(6, '0');

      const essai = await deposer(c, k, 'c3-d0', faux);
      expect((await registre(c.orderId)).json['currentCustodian'], 'a wrong try moved the package').toBe(`courier:${RIDER}`);
      expect(await actes(c.orderId, 'confirm_drop')).toMatchObject([{ command_id: 'c3-d0', riderId: RIDER, recorded: false }]);
      expect((await vueAcheteuse(c))['livree'], 'Shop+ counts a delivery custody refused').toBe(false);
      expect(essai.status).toBe(409);
      expect(essai.json).toMatchObject({ ok: false, reason: 'drop_code_refused' });

      const remis = await deposer(c, k, 'c3-d1', sien);
      expect((await registre(c.orderId)).json['currentCustodian'], 'her code did not move the package to her').toBe('customer');
      expect(await actes(c.orderId, 'confirm_drop')).toMatchObject([
        { command_id: 'c3-d0', recorded: false },
        { command_id: 'c3-d1', riderId: RIDER, recorded: true },
      ]);
      expect(remis.status, JSON.stringify(remis.json)).toBe(200);
      expect(horsReseau).toEqual([]);
    }, 240_000);
  });

  describe('4 · delivered → Shop+ → Boutik+', () => {
    it("custody's drop reaches Shop+'s book as two lines copied from the quote, and Shop+'s relay reaches Boutik+'s book at custody's instant", async () => {
      const RIDER = 'rider-p18-4';
      const c = await commander('0004');
      await payer(c);
      const k = await course(c, RIDER, 'c4');
      const sien = await aSaPorte(c, k, 'c4');
      const remis = await deposer(c, k, 'c4-d1', sien);
      exiger(remis.status === 200, `drop ${remis.status} ${JSON.stringify(remis.json)}`);
      const depot = (await actes(c.orderId, 'confirm_drop')).find((a) => a['command_id'] === 'c4-d1');
      // Without custody's own instant the Boutik+ comparison below would compare nothing to nothing.
      exiger(typeof depot?.['at'] === 'string', `custody holds no instant for the drop c4-d1: ${JSON.stringify(depot)}`);

      const vue = await jusqua(() => vueAcheteuse(c), (v) => v['livree'] === true, BOOK_MS);
      expect(vue['livree'], `Shop+ does not hold the order delivered after ${BOOK_MS} ms`).toBe(true);
      const devis = await devisStocke(c.quoteId);
      const lignes = (await lignesFondateur(c.orderId))['obligations'] as Json[];
      expect(lignes).toEqual([
        { party: `supplier:${SUPPLIER}`, amount: devis['sellerNet'], state: 'Eligible', holds: [] },
        { party: `reseller:${S.accountId}`, amount: devis['resellerNet'], state: 'Eligible', holds: [] },
      ]);
      expect(typeof devis['sellerNet'], 'the stored quote names no seller net').toBe('number');
      expect(typeof devis['resellerNet'], 'the stored quote names no reseller net').toBe('number');

      const ligne = await jusqua(() => ligneBoutik(c.orderId), (l) => typeof (l?.['fulfillment'] as Json | undefined)?.['deliveredAt'] === 'string', BOOK_MS);
      expect((ligne?.['fulfillment'] as Json | undefined)?.['deliveredAt'], `Boutik+'s book does not hold the delivery after ${BOOK_MS} ms`).toBe(depot?.['at']);
      expect(ligne?.['supplierId']).toBe(SUPPLIER);
      expect(horsReseau).toEqual([]);
    }, 240_000);
  });

  /**
   * 5 · REFUSED AT PICKUP → Séra. Séra §6.1: « rider refuses custody, buyer
   * refunded … order fails pre-round-trip »; SE-I02: only « non-cancelled »
   * tasks may enter the dispatch queue. Custody tells Shop+ (one refused fact
   * per article, each to its own order); Séra's logistics hears it only from
   * Shop+, as the `cancelled` funding fact a supplier's refusal already sends.
   * Séra's book is asked at its own doors: « Retirer » (a paid order on an open
   * road is refused there, a cancelled one leaves), « à préparer » (paid and
   * ready, no course), and the compose door (SE-I02's gate).
   *
   * Where a fact is played rather than driven, it is sent at the door that
   * receives it, with its sender's own key, and its payload and command id
   * are exactly as the sender composes them: custody's spine for the refusal
   * forms, Boutik+'s fulfillment book for the supplier's refusal. The
   * envelope's version counter is a fixed value: Shop+ does not read it.
   */
  describe('5 · refused at pickup → Séra', () => {
    const PV2 = 'pv-p23-2';
    const REFUSE = { ...ALL_PASS, emballage_intact: false };
    const PICKUP: Json = { rejection: 'pickup_refusal', fault_class: 'seller', failed_checks: ['emballage_intact'] };
    const PORTES: { nature: string; payload: Json }[] = [
      { nature: 'refus_justifie', payload: { rejection: 'valid_rejection', fault_class: 'seller' } },
      { nature: 'refus_acheteur', payload: { family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true } },
      { nature: 'livraison_rejetee', payload: { result: 'rejected', reasons: ['photo_illisible'] } },
    ];

    /** SHOP+'S BOOK, the order's wire rows as stored. */
    async function boite(orderId: string): Promise<Json> {
      const ns = await mf.getDurableObjectNamespace('ORDER', 'storefront-service');
      const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/outbox');
      return lireJson(await res.text());
    }
    const rang = (b: Json, cle: string): Json | undefined => b[cle] as Json | undefined;
    /**
     * THE ALARM RAN AFTER THE REFUSAL WAS RECORDED: its relay to Boutik+ is
     * delivered. WHY that proves the cancel row's fate too: the order's alarm
     * flushes the cancel row to Séra BEFORE the relay row, in the same pass,
     * so a delivered relay means any cancel row written with the refusal has
     * had its try. A cancel row is waited on as well, so Séra is asked after it
     * landed; neither is asserted here.
     */
    const apresAlarme = async (orderId: string): Promise<Json> => {
      const b = await jusqua(
        () => boite(orderId),
        (x) => rang(x, 'refusOutbox')?.['status'] === 'delivered' && [undefined, 'delivered'].includes(rang(x, 'seraAnnulation')?.['status'] as string | undefined),
        BOOK_MS,
      );
      exiger(rang(b, 'refusOutbox')?.['status'] === 'delivered', `the refusal relay of ${orderId} was not delivered within ${BOOK_MS} ms: ${JSON.stringify(rang(b, 'refusOutbox'))}`);
      return b;
    };
    /** Séra was told the order is funded: its funded fact delivered. Setup. */
    const financeeChezSera = async (orderId: string): Promise<Json> => {
      const b = await jusqua(() => boite(orderId), (x) => rang(x, 'seraOutbox')?.['status'] === 'delivered', BOOK_MS);
      exiger(rang(b, 'seraOutbox')?.['status'] === 'delivered', `Séra never received the funded fact of ${orderId}`);
      return b;
    };
    /** Custody's refused-course message: its payload and command id as its spine composes them, one id per form. */
    const refusCourse = (orderId: string, payload: Json): Json => ({
      name: 'delivery.refused.v1',
      envelope: {
        command_id:
          payload['rejection'] === 'pickup_refusal' ? `pickup-refusal-${orderId}`
            : payload['rejection'] === 'valid_rejection' ? `door-valid-rejection-${orderId}`
              : payload['family'] !== undefined ? `door-refusal-${orderId}`
                : `rejected-${orderId}`,
        correlation_id: `corr-${orderId}`, aggregateVersion: 3, actor: 'custody-service:e1',
        serverTime: new Date().toISOString(), version: '1',
      },
      payload: { order_id: orderId, task_id: `task-${orderId}`, ...payload },
    });
    const parGarde = (event: Json) => shop('/fulfillment/progress', PROGRESS_SERA, event);
    /** Boutik+'s refusal message, as its fulfillment book composes it. */
    const rejetFournisseur = (orderId: string): Json => {
      const at = new Date().toISOString();
      return {
        name: 'fulfillment.rejected.v1',
        envelope: { command_id: `ful-rejected-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 2, actor: 'offer-service:fulfillment', serverTime: at, version: '1' },
        payload: { orderId, at },
      };
    };
    /** The supplier refuses the paid order on his own door, with his own code. */
    const ilRefuse = async (orderId: string): Promise<void> => {
      const ligne = await jusqua(() => ligneBoutik(orderId), (l) => l !== undefined, BOOK_MS);
      exiger(ligne !== undefined, `the paid order never reached Boutik+'s book within ${BOOK_MS} ms`);
      const r = await boutik('/fulfillment/refuse', codeFournisseur, { orderId });
      exiger(r.json['status'] === 'refused', `supplier refuse ${r.status} ${JSON.stringify(r.json)}`);
    };
    /** The founder's « Retirer » on Séra's board. A refusal there writes nothing. */
    const retirer = (orderId: string, p: string, extra: Json = {}) => sera('/ops/order/retirer', SERA_OPS, { command_id: `${p}-ret`, orderId, ...extra });
    /** The founder's hand dispatch on Séra's board: its gate names what Séra's own book holds of the order. A refusal writes nothing. */
    const tacheALaMain = (orderId: string, p: string) => {
      const debut = new Date();
      return sera('/ops/task', SERA_OPS, {
        command_id: `${p}-tache`, orderId, location: LOC,
        window: { start: debut.toISOString(), end: new Date(debut.getTime() + 8 * 3_600_000).toISOString() },
      });
    };
    /**
     * « Séra lets the order go », told the same whichever way Séra keeps a
     * refused order: while its facts sit on the board « Retirer » removes
     * them (`retire`); once Séra moves a refused order's facts off the board
     * by itself, « Retirer » finds nothing left (`inconnu`). Either way Séra's
     * gate reads the order CANCELLED (it heard the cancel: an order it never
     * heard reads stale, not cancelled), « Retirer » is never refused, and a
     * second « Retirer » finds nothing.
     */
    async function seraLaisseAller(orderId: string, p: string): Promise<void> {
      const tache = await tacheALaMain(orderId, p);
      expect({ status: tache.status, reason: tache.json['reason'] }, `Séra's gate: ${JSON.stringify(tache.json)}`).toEqual({ status: 422, reason: 'order_cancelled' });
      const ret = await retirer(orderId, p);
      expect(ret.status, `Séra's « Retirer »: ${JSON.stringify(ret.json)}`).toBe(200);
      expect(ret.json, `Séra's « Retirer »: ${JSON.stringify(ret.json)}`).toMatchObject({ ok: true, status: expect.stringMatching(/^(retire|inconnu)$/) });
      const encore = await retirer(orderId, `${p}-2`);
      expect({ status: encore.status, body: encore.json }, 'a second « Retirer » found something left').toEqual({ status: 200, body: { ok: true, status: 'inconnu' } });
    }

    /** The supplier readies one article of his, of product `pv`. */
    async function pretPour(orderId: string, pv: string): Promise<void> {
      const ligne = await jusqua(() => ligneBoutik(orderId), (l) => l !== undefined, BOOK_MS);
      exiger(ligne !== undefined, `the paid order never reached Boutik+'s book within ${BOOK_MS} ms`);
      const accepte = await boutik('/fulfillment/accept', codeFournisseur, { orderId });
      exiger(accepte.json['ok'] === true, `accept ${accepte.status} ${JSON.stringify(accepte.json)}`);
      const defi = await boutik('/fulfillment/ready/challenge', codeFournisseur, { orderId });
      exiger(defi.json['ok'] === true && typeof defi.json['challenge'] === 'string', `challenge ${defi.status} ${JSON.stringify(defi.json)}`);
      const pret = await boutik('/fulfillment/ready', codeFournisseur, {
        orderId, photoRef: PHOTO_REF, readinessChallenge: defi.json['challenge'],
        qty: 1, variant: pv, availableConfirmed: true, at: new Date().toISOString(),
      });
      exiger(pret.json['ok'] === true, `ready ${pret.status} ${JSON.stringify(pret.json)}`);
    }

    interface Ramassage {
      readonly codeRider: string;
      readonly assignmentId: string;
      readonly code: string;
    }

    /**
     * The course up to the stall: every article readied, Séra's one line,
     * the course composed and given, custody's file of every article open,
     * the pickup code checked by the supplier and released to the rider.
     * Every step is setup.
     */
    async function auRamassage(articles: readonly { orderId: string; pv: string }[], riderId: string, p: string): Promise<Ramassage> {
      for (const a of articles) await pretPour(a.orderId, a.pv);
      const tete = articles[0]!.orderId;
      const ligne = await jusqua(() => ligneSera(tete), (l) => l !== undefined, BOOK_MS);
      exiger(ligne !== undefined, `Séra never listed ${tete} as paid and ready within ${BOOK_MS} ms`);
      if (articles.length > 1) {
        const membres = ((ligne!['colis'] as Json | undefined)?.['orderIds'] as string[] | undefined) ?? [];
        exiger(membres.join(',') === articles.map((a) => a.orderId).join(','), `Séra's line is not the package: ${JSON.stringify(ligne)}`);
      }
      const debut = new Date();
      const tache = await sera('/ops/task', SERA_OPS, {
        command_id: `${p}-t`, orderId: tete, location: LOC,
        window: { start: debut.toISOString(), end: new Date(debut.getTime() + 8 * 3_600_000).toISOString() },
      });
      exiger(tache.json['admitted'] === true, `task ${tache.status} ${JSON.stringify(tache.json)}`);
      exiger((await sera('/ops/riders', SERA_OPS, { riderId, displayName: riderId, phoneAlias: p })).status === 200, 'rider record');
      exiger((await sera('/ops/riders/certify', SERA_OPS, { riderId, certified: true })).status === 200, 'rider certify');
      const codeRider = (await sera('/ops/rider-code/mint', SERA_OPS, { riderId })).json['code'];
      exiger(typeof codeRider === 'string', 'rider code mint');
      exiger((await sera('/rider/ack-privacy', codeRider as string, {})).status === 200, 'rider privacy');
      exiger((await sera('/rider/shift/start', codeRider as string, {})).status === 200, 'rider shift');
      const donne = await sera('/ops/assign', SERA_OPS, { command_id: `${p}-a`, taskId: tache.json['taskId'], riderId });
      exiger(donne.json['ok'] === true, `assign ${JSON.stringify(donne.json)}`);
      const assignmentId = (donne.json['assignment'] as Json)['assignmentId'] as string;
      exiger((await sera('/rider/assignment/ack', codeRider as string, { assignmentId })).status === 200, 'assignment ack');
      for (const a of articles) {
        const ouvert = await jusqua(() => registre(a.orderId), (r) => r.status === 200, BOOK_MS);
        exiger(ouvert.status === 200, `custody never opened the file of ${a.orderId}`);
      }
      const verdict = await boutik('/fulfillment/ramassage/verify', codeFournisseur, { orderId: tete, codeRamassage: (await moi(codeRider as string))['codeRamassage'] });
      exiger(verdict.json['verdict'] === 'confirme', `pickup check ${verdict.status} ${JSON.stringify(verdict.json)}`);
      const session = await jusqua(() => moi(codeRider as string), (a) => typeof a['codeVerification'] === 'string', BOOK_MS);
      exiger(typeof session['codeVerification'] === 'string', 'Séra never released the verification code to the rider');
      return { codeRider: codeRider as string, assignmentId, code: session['codeVerification'] as string };
    }

    /** At the stall, the rider finds the packaging damaged and refuses this article at custody's rider door. */
    async function ilRefuseAuRamassage(orderId: string, k: Ramassage, p: string): Promise<void> {
      const v = await garde('/rider/verification', k.codeRider, {
        orderId, command_id: `${p}-v`, presentedPickupCode: k.code,
        checkResults: REFUSE, dwellSec: 150, evidenceBundleId: `ev-${p}`,
      });
      exiger(v.status === 200 && v.json['kind'] === 'refused', `refusal at pickup ${v.status} ${JSON.stringify(v.json)}`);
    }

    /** The founder's « Reprendre »: the course taken back, custody never began. */
    async function reprendre(k: Ramassage, p: string): Promise<void> {
      const r = await sera('/ops/assignment/take-back', SERA_OPS, { command_id: `${p}-tb`, assignmentId: k.assignmentId, custodyNotBegun: true });
      exiger(r.status === 200 && r.json['ok'] === true, `take-back ${r.status} ${JSON.stringify(r.json)}`);
    }

    /** A package of two articles of one supplier, quoted, ordered and paid together. */
    async function commanderColis(n: string): Promise<{ articles: { orderId: string; pv: string }[]; packageId: string }> {
      const panier = [PV, PV2];
      const devis: { quoteId: string; pv: string; amount: number }[] = [];
      for (const [i, pv] of panier.entries()) {
        const q = await shop('/checkout/quote', null, {
          slug: B.slug, pid: pv, paymentMode: PREPAY, zoneTo: ZONE,
          attributionResellerId: S.accountId, requestKey: `rk-p23-${n}-${i}-${'x'.repeat(10)}`, panier,
        });
        exiger(q.status === 200 && typeof q.json['quoteId'] === 'string', `quote ${q.status} ${JSON.stringify(q.json)}`);
        devis.push({ quoteId: q.json['quoteId'] as string, pv, amount: Number(q.json['amountPaidAtCheckout']) });
      }
      const holderRef = `holder-p23-${n}`;
      for (const d of devis) {
        const r = await shop(`/checkout/quote/${encodeURIComponent(d.quoteId)}/reserve`, null, { commandId: `cmd-reserve-p23-${n}-${d.pv}`, holderRef });
        exiger(r.status === 200, `reserve ${r.status} ${JSON.stringify(r.json)}`);
      }
      const g = await shop('/checkout/group', null, { quoteIds: devis.map((d) => d.quoteId), holderRef, commandId: `cmd-group-p23-${n}` });
      exiger(g.status === 200 && typeof g.json['groupId'] === 'string', `group ${g.status} ${JSON.stringify(g.json)}`);
      const colis = g.json['colis'] as { packageId: string; orderIds: string[] }[] | undefined;
      exiger(colis?.length === 1 && colis[0]!.orderIds.length === 2, `not one package of two: ${JSON.stringify(g.json['colis'])}`);
      const groupId = g.json['groupId'] as string;
      const cle = await shop(`/checkout/webhook/leg-key/${encodeURIComponent(groupId)}?leg=checkout`, null, undefined, webhook);
      exiger(cle.status === 200 && typeof cle.json['legKey'] === 'string', `group leg key ${cle.status}`);
      const total = devis.reduce((s, d) => s + d.amount, 0);
      const paye = await shop('/checkout/webhook/payment', null, composeSandboxConfirmation(groupId, total, new Date().toISOString(), cle.json['legKey']), webhook);
      exiger(paye.status === 200, `group webhook ${paye.status} ${JSON.stringify(paye.json)}`);
      const pvDe = new Map(devis.map((d) => [`ord-${d.quoteId}`, d.pv]));
      const articles = colis![0]!.orderIds.map((orderId) => ({ orderId, pv: pvDe.get(orderId)! }));
      for (const a of articles) {
        const etat = await shop(`/checkout/webhook/order/${encodeURIComponent(a.orderId)}`, null, undefined, webhook);
        exiger(etat.json['state'] === 'confirmed', `${a.orderId} did not reach confirmed: ${String(etat.json['state'])}`);
      }
      return { articles, packageId: colis![0]!.packageId };
    }

    beforeAll(async () => {
      // A second product of the same supplier: two articles from one supplier make one package.
      const maintenant = Date.now();
      const seeded = await boutik('/offers', BOUTIK_OPS, {
        commandId: 'seed-p23-2',
        offerId: 'offer-p23-2',
        product: {
          id: PV2, supplierId: SUPPLIER, version: 1, name: 'Sac en cuir',
          productCode: 'FASO-P23', facts: {}, category: 'fashion_bags_fabrics',
          zone: 'Gounghin', moderationState: 'approved', status: 'active', supplyMode: 'SELLER_HELD',
        },
        draft: {
          productVersionId: PV2, basePrice: 6_000, resellerCommission: 600,
          eligibleVariants: [], zones: [],
          effective: new Date(maintenant - 86_400_000).toISOString(), expiry: new Date(maintenant + 180 * 86_400_000).toISOString(),
        },
        available: 20,
        asOf: new Date(maintenant).toISOString(),
        assets: photoOffre('seed-p23-2'),
      });
      exiger(seeded.status === 200, `seed ${seeded.status} ${JSON.stringify(seeded.json)}`);
      const projection = await boutik(`/supply-projection/${PV2}`, SUPPLY_READ);
      exiger(projection.status === 200, `projection ${projection.status}`);
      const publie = await shop('/listings', null, {
        commandId: 'cmd-listing-p23-2', listingId: `lst-${B.id}-${PV2}`, storefrontId: B.id, resellerId: S.accountId,
        productVersionId: PV2, offerVersion: String((projection.json['value'] as Json)['offerVersion']), markup: 1_000,
        correlationId: 'corr-p23', at: new Date().toISOString(),
      }, { Authorization: S.bearer.Authorization });
      exiger(publie.json['status'] === 'published', `listing ${publie.status} ${JSON.stringify(publie.json)}`);
    }, 60_000);

    it("R1 · a paid order refused at pickup: Shop+ writes Séra the supplier road's cancelled fact, and Séra's « Retirer » lets it go", async () => {
      const c = await commander('p23-r1');
      await payer(c);
      const finance = rang(await financeeChezSera(c.orderId), 'seraOutbox')!['fact'] as Json;
      const r = await parGarde(refusCourse(c.orderId, PICKUP));
      expect(r.json, JSON.stringify(r.json)).toMatchObject({ ok: true, status: 'recorded' });

      const annule = rang(await apresAlarme(c.orderId), 'seraAnnulation');
      expect(annule, "Shop+ holds no cancelled fact for Séra after the rider's refusal").toMatchObject({
        status: 'delivered',
        fact: { orderId: c.orderId, status: 'cancelled', paymentMode: PREPAY },
      });
      const fait = annule!['fact'] as Json;
      // The fields of the supplier's road, no more: an order alone names no package.
      expect(Object.keys(fait).sort()).toEqual(['asOf', 'orderId', 'paymentMode', 'status']);
      expect(Date.parse(fait['asOf'] as string)).toBeGreaterThan(Date.parse(finance['asOf'] as string));

      await seraLaisseAller(c.orderId, 'p23-r1');
      expect(horsReseau).toEqual([]);
    }, 120_000);

    it("R2 · THE SEAM: the rider refuses the parcel at custody's door, and Séra's own book reads the order cancelled — off « à préparer », refused at compose, let go by « Reprendre », and « Retirer » finds nothing left", async () => {
      const c = await commander('p23-r2');
      await payer(c);
      const k = await auRamassage([{ orderId: c.orderId, pv: PV }], 'rider-p23-r2', 'p23r2');
      await ilRefuseAuRamassage(c.orderId, k, 'p23r2');
      // Custody tells Shop+ on its own wire; « ready to ask » only, never asserted.
      await apresAlarme(c.orderId);

      await reprendre(k, 'p23r2');
      const ligne = await ligneSera(c.orderId);
      expect(ligne, `Séra still lists the refunded order as paid and ready: ${JSON.stringify(ligne)}`).toBeUndefined();
      const debut = new Date();
      const tache = await sera('/ops/task', SERA_OPS, {
        command_id: 'p23r2-t2', orderId: c.orderId, location: LOC,
        window: { start: debut.toISOString(), end: new Date(debut.getTime() + 8 * 3_600_000).toISOString() },
      });
      expect({ status: tache.status, admitted: tache.json['admitted'], reason: tache.json['reason'] }, JSON.stringify(tache.json)).toEqual({
        status: 422, admitted: false, reason: 'order_cancelled',
      });
      // « Reprendre » on a cancelled order's course whose parcel no courier holds ends its waiting task itself, so « Retirer » finds nothing left.
      const ret = await retirer(c.orderId, 'p23r2');
      expect({ status: ret.status, body: ret.json }, JSON.stringify(ret.json)).toEqual({ status: 200, body: { ok: true, status: 'inconnu' } });
      expect(horsReseau).toEqual([]);
    }, 240_000);

    it('R3 · a package of two, ONE article refused at pickup: its cancelled fact carries the package, and Séra keeps the other travelling', async () => {
      const { articles, packageId } = await commanderColis('r3');
      const [a, b] = [articles[0]!.orderId, articles[1]!.orderId];
      const k = await auRamassage(articles, 'rider-p23-r3', 'p23r3');
      await ilRefuseAuRamassage(a, k, 'p23r3');
      const boiteA = await apresAlarme(a);

      expect(rang(boiteA, 'seraAnnulation'), 'Shop+ holds no cancelled fact for the refused article').toMatchObject({
        status: 'delivered',
        fact: { orderId: a, status: 'cancelled', paymentMode: PREPAY, package: { packageId, orderIds: [a, b] } },
      });
      expect(rang(await boite(b), 'seraAnnulation'), 'the article still travelling was told cancelled').toBeUndefined();

      // The whole bag: Séra names only the article still paid and on its road (this answer writes nothing).
      const sac = await retirer(a, 'p23r3', { colisEntier: true });
      expect({ status: sac.status, body: sac.json }).toEqual({
        status: 409, body: { ok: false, reason: 'commande_payee_en_cours', orderIds: [b] },
      });

      await reprendre(k, 'p23r3');
      const r = await sera('/ops/a-preparer', SERA_OPS);
      expect(r.status).toBe(200);
      const lignes = (r.json['attente'] as Json[]).filter((l) => l['orderId'] === a || l['orderId'] === b);
      expect(lignes, `« à préparer » after « Reprendre »: ${JSON.stringify(lignes)}`).toEqual([
        expect.objectContaining({ orderId: b, paymentMode: PREPAY }),
      ]);
      expect(lignes[0], 'an article alone is not listed as a package').not.toHaveProperty('colis');
      expect(horsReseau).toEqual([]);
    }, 300_000);

    for (const porte of PORTES) {
      it(`control · a refusal at the door (${porte.nature}) is never a cancel: the parcel is on its way home and the course is alive`, async () => {
        const c = await commander(`p23-${porte.nature}`);
        await payer(c);
        await financeeChezSera(c.orderId);
        const r = await parGarde(refusCourse(c.orderId, porte.payload));
        expect(r.json, JSON.stringify(r.json)).toMatchObject({ ok: true, status: 'recorded' });
        const b = await apresAlarme(c.orderId);
        expect(rang(b, 'seraAnnulation')).toBeUndefined();
        const ret = await retirer(c.orderId, `p23-${porte.nature}`);
        expect({ status: ret.status, body: ret.json }).toEqual({
          status: 409, body: { ok: false, reason: 'commande_payee_en_cours', orderIds: [c.orderId] },
        });
      }, 120_000);
    }

    it("control · the supplier's refusal on his own door: exactly the cancelled fact it always sent, and Séra lets the order go", async () => {
      const c = await commander('p23-f1');
      await payer(c);
      await financeeChezSera(c.orderId);
      await ilRefuse(c.orderId);
      const b = await jusqua(() => boite(c.orderId), (x) => rang(x, 'seraAnnulation')?.['status'] === 'delivered', BOOK_MS);
      const annule = rang(b, 'seraAnnulation');
      expect(annule).toMatchObject({ status: 'delivered', fact: { orderId: c.orderId, status: 'cancelled', paymentMode: PREPAY } });
      expect(Object.keys(annule!['fact'] as Json).sort()).toEqual(['asOf', 'orderId', 'paymentMode', 'status']);
      await seraLaisseAller(c.orderId, 'p23-f1');
    }, 120_000);

    it('control · a pickup refusal redelivered writes nothing new: the cancelled fact stays as first written', async () => {
      const c = await commander('p23-rd');
      await payer(c);
      await financeeChezSera(c.orderId);
      const fait = refusCourse(c.orderId, PICKUP);
      expect((await parGarde(fait)).json).toMatchObject({ ok: true, status: 'recorded' });
      const premier = rang(await apresAlarme(c.orderId), 'seraAnnulation');
      expect(premier, 'no cancelled fact after the first refusal').toMatchObject({ status: 'delivered' });
      expect((await parGarde(fait)).json).toMatchObject({ ok: true, status: 'duplicate' });
      expect(rang(await boite(c.orderId), 'seraAnnulation')).toEqual(premier);
    }, 120_000);

    it("control · the supplier refuses first, then the rider's refusal arrives: one cancelled fact, the supplier's, kept", async () => {
      const c = await commander('p23-fp');
      await payer(c);
      await financeeChezSera(c.orderId);
      await ilRefuse(c.orderId);
      const premier = rang(await jusqua(() => boite(c.orderId), (x) => rang(x, 'seraAnnulation')?.['status'] === 'delivered', BOOK_MS), 'seraAnnulation');
      expect(premier, "no cancelled fact after the supplier's refusal").toMatchObject({ status: 'delivered' });
      expect((await parGarde(refusCourse(c.orderId, PICKUP))).json).toMatchObject({ ok: true, status: 'recorded' });
      expect(rang(await boite(c.orderId), 'seraAnnulation')).toEqual(premier);
    }, 120_000);

    it("control · the rider's refusal first, then the supplier's: one cancelled fact, the rider's, kept", async () => {
      const c = await commander('p23-pf');
      await payer(c);
      await financeeChezSera(c.orderId);
      expect((await parGarde(refusCourse(c.orderId, PICKUP))).json).toMatchObject({ ok: true, status: 'recorded' });
      const premier = rang(await apresAlarme(c.orderId), 'seraAnnulation');
      expect(premier, "no cancelled fact after the rider's refusal").toMatchObject({ status: 'delivered' });
      // Boutik+'s message at Shop+'s door: on Boutik+'s own doors the supplier can no longer refuse once the rider has (« prêt » closes it); « recorded » is the proof Shop+'s road ran.
      const rejet = await shop('/fulfillment/progress', PROGRESS_BOUTIK, rejetFournisseur(c.orderId));
      expect(rejet.json, JSON.stringify(rejet.json)).toMatchObject({ ok: true, status: 'recorded' });
      expect(rang(await boite(c.orderId), 'seraAnnulation')).toEqual(premier);
    }, 120_000);

    it('control · an order Séra was never told was funded: a pickup refusal sends Séra nothing', async () => {
      const c = await commander('p23-np');
      const r = await parGarde(refusCourse(c.orderId, PICKUP));
      expect(r.json, JSON.stringify(r.json)).toMatchObject({ ok: true, status: 'recorded' });
      // An unpaid order has no wire rows to read, so Séra's book is asked: a fact it heard would make « Retirer » find the order. Absence needs the bounded wait.
      const ret = await jusqua(() => retirer(c.orderId, 'p23-np'), (x) => x.json['status'] !== 'inconnu', ARM_SIGNAL_MS);
      expect({ status: ret.status, body: ret.json }).toEqual({ status: 200, body: { ok: true, status: 'inconnu' } });
      // « inconnu » is also what a refused order whose facts Séra moved off the board answers: Séra's gate tells the two apart.
      const tache = await tacheALaMain(c.orderId, 'p23-np');
      expect({ status: tache.status, reason: tache.json['reason'] }, `Séra's gate: ${JSON.stringify(tache.json)}`).toEqual({ status: 422, reason: 'funding_projection_stale' });
    }, 120_000);
  });

  /**
   * 6 · PAID AT HER DOOR, BEFORE SÉRA OPENED HER FILE → custody. SE-I11:
   * « custody MUST NOT transfer to the buyer before an authoritative
   * provider-confirmed door payment ». She asks for the door collection and
   * the provider confirms it while Séra has no course for her yet, so
   * custody has no file to hear it on. The provider's half is played by the
   * certified mock of the shared vault (the sandbox composer plays the
   * checkout leg only), charged the quote's own amount due at delivery; a
   * redelivery of that same confirmation is the provider's own « try again ».
   * The book: custody's ledger, and its drop door, which refuses the drop
   * until custody has heard her door payment.
   */
  describe('6 · paid at her door → custody', () => {
    const DOOR = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
    const CONTACT = { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'près du marché' };

    async function commanderALaPorte(n: string): Promise<Commande> {
      const q = await shop('/checkout/quote', null, {
        slug: B.slug, pid: PV, paymentMode: DOOR, zoneTo: ZONE,
        attributionResellerId: S.accountId, requestKey: `rk-p18-${n}-${'x'.repeat(12)}`,
      });
      exiger(q.status === 200 && typeof q.json['quoteId'] === 'string', `door quote ${q.status} ${JSON.stringify(q.json)}`);
      const quoteId = q.json['quoteId'] as string;
      const r = await shop(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, null, { commandId: `cmd-reserve-p18-${n}`, holderRef: `holder-p18-${n}` });
      exiger(r.status === 200, `reserve ${r.status} ${JSON.stringify(r.json)}`);
      const o = await shop('/checkout/order', null, { quoteId, holderRef: `holder-p18-${n}`, commandId: `cmd-order-p18-${n}`, contact: CONTACT });
      exiger(o.status === 200 && typeof o.json['buyerRef'] === 'string', `order ${o.status} ${JSON.stringify(o.json)}`);
      return { orderId: `ord-${quoteId}`, quoteId, jeton: o.json['buyerRef'] as string };
    }

    /** The provider's door confirmation, for the charge her door-charge opened, at the quote's amount due at delivery. */
    async function confirmationPorte(c: Commande): Promise<unknown> {
      const cle = await shop(`/checkout/webhook/leg-key/${encodeURIComponent(c.orderId)}?leg=door`, null, undefined, webhook);
      exiger(cle.status === 200 && typeof cle.json['legKey'] === 'string', `door leg key ${cle.status}`);
      const du = (await devisStocke(c.quoteId))['amountDueAtDelivery'];
      exiger(typeof du === 'number' && du > 0, `the stored quote names no amount due at delivery: ${String(du)}`);
      const provider = new MockPaymentProvider({});
      provider.initiateCharge({
        orderId: c.orderId, paymentAttemptId: cle.json['legKey'] as string, amount: du as number,
        correlationId: `corr-${c.orderId}`, requestedAtIso: new Date().toISOString(), legType: 'door',
      });
      const plan = provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1');
      exiger(plan !== undefined, 'the certified mock emitted no door confirmation');
      return plan!.event;
    }

    /** « Tried », never asserted: the state of Shop+'s door-signal wire, read only to know custody was asked. */
    async function porteChezShop(orderId: string): Promise<Json | undefined> {
      const ns = await mf.getDurableObjectNamespace('ORDER', 'storefront-service');
      const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/outbox');
      return lireJson(await res.text())['doorSignal'] as Json | undefined;
    }

    /**
     * 6 · HER DOOR OPENS WHEN THE RIDER IS THERE (PORTE-ARRIVEE-1, the
     * founder's choice of 2026-12-16). PIN EVOLVED: this crossing used to have
     * her pay before custody had her file; the rider's arrival now comes
     * first, so that moment can no longer happen. Before Séra records the
     * rider at her door, even with him on the road, Shop+ refuses her door
     * payment by name; once « Je suis arrivé » crosses from Séra on its own
     * wire, her door opens, custody hears her payment once, and her code
     * moves the package to her.
     */
    it('6 · her door payment is refused by name until Séra records the rider at her door; then it reaches custody once, and her code moves the package to her', async () => {
      const RIDER = 'rider-p18-6';
      const c = await commanderALaPorte('0006');
      await payer(c);
      const demanderLaPorte = () => shop(`/checkout/order/${encodeURIComponent(c.orderId)}/door-charge`, null, { holderRef: 'holder-p18-0006', commandId: 'cmd-door-p18-0006' });
      const tot = await demanderLaPorte();
      expect({ status: tot.status, body: tot.json }, 'her door before any rider').toEqual({ status: 422, body: { error: 'rider_not_arrived' } });

      const k = await course(c, RIDER, 'c6');
      const part = await garde('/rider/transit/depart', k.codeRider, { orderId: c.orderId, command_id: 'c6-dep' });
      exiger(part.status === 200, `depart ${part.status} ${JSON.stringify(part.json)}`);
      await jusqua(() => armeChezShop(c.orderId), (s) => s === 'delivered', ARM_SIGNAL_MS);
      const enRoute = await demanderLaPorte();
      expect({ status: enRoute.status, body: enRoute.json }, 'her door while the rider is on the road').toEqual({ status: 422, body: { error: 'rider_not_arrived' } });
      const arrive = await garde('/rider/transit/arrive', k.codeRider, { orderId: c.orderId, command_id: 'c6-arr' });
      exiger(arrive.status === 200, `arrive ${arrive.status} ${JSON.stringify(arrive.json)}`);
      // Séra's arrival crosses on its own wire: her door opens once Shop+ holds it.
      const demande = await jusqua(demanderLaPorte, (r) => r.status === 200, ARM_SIGNAL_MS);
      exiger(demande.status === 200, `door-charge after the arrival ${demande.status} ${JSON.stringify(demande.json)}`);
      const confirmation = await confirmationPorte(c);
      const paye = await shop('/checkout/webhook/door', null, confirmation, webhook);
      exiger(paye.status === 200, `door webhook ${paye.status} ${JSON.stringify(paye.json)}`);
      await jusqua(() => porteChezShop(c.orderId), (s) => Number(s?.['attempts'] ?? 0) >= 1 || (s !== undefined && s['status'] !== 'pending'), ARM_SIGNAL_MS);
      const debut = new Date().toISOString();
      const accord = await garde('/rider/door/inspection', k.codeRider, {
        orderId: c.orderId, command_id: 'c6-insp', inspectionCategory: 'fashion_bags_fabrics',
        packageOpened: true, manufacturerSealOpened: false, custodySealIntact: true, buyerAccepts: true,
        startedAt: debut, completedAt: new Date().toISOString(), evidenceBundleId: 'ev-c6-insp',
      });
      exiger(accord.status === 200, `door inspection ${accord.status} ${JSON.stringify(accord.json)}`);
      // The provider redelivers its confirmation, as it may: the wake.
      const encore = await shop('/checkout/webhook/door', null, confirmation, webhook);
      exiger(encore.status === 200, `door webhook redelivery ${encore.status} ${JSON.stringify(encore.json)}`);
      // « Tried », never asserted: past the ceiling the drop below goes on and custody's book decides.
      await jusqua(() => porteChezShop(c.orderId), (s) => s?.['status'] === 'delivered' && s['outcome'] === 'accepted', ARM_SIGNAL_MS);
      const sienne = await jusqua(() => shop(`/checkout/order/${encodeURIComponent(c.orderId)}/remise`, c.jeton), (r) => r.status === 200, BOOK_MS);
      exiger(sienne.status === 200 && typeof sienne.json['code'] === 'string', `her door never opened after arrival and payment (${sienne.status})`);
      const preuve = await garde('/rider/delivery/evidence', k.codeRider, {
        orderId: c.orderId, command_id: 'c6-ev',
        bundle: { taskId: k.chain['task_id'], packageId: k.chain['package_id'], custodySealId: k.codeScelle, artifacts: [], capturedAt: new Date().toISOString() },
      });
      exiger(preuve.status === 200, `evidence ${preuve.status} ${JSON.stringify(preuve.json)}`);

      const remis = await deposer(c, k, 'c6-d1', sienne.json['code'] as string);
      const livre = await registre(c.orderId);
      const payes = ((livre.json['entries'] as Json[] | undefined) ?? []).filter((e) => (e['payload'] as Json | undefined)?.['result'] === 'door_payment_confirmed');
      expect.soft(payes.length, "custody's ledger records her door payment once").toBe(1);
      expect.soft(livre.json['currentCustodian'], 'her code did not move the package to her').toBe('customer');
      expect.soft(remis.status, `the drop: ${JSON.stringify(remis.json)}`).toBe(200);
      expect(horsReseau).toEqual([]);
    }, 240_000);

    /**
     * 6b · HER PAYMENT, KEPT THROUGH A REWIND. Custody's file is brought back
     * to the moment after the rider arrived and before her door inspection.
     * Shop+ had already told custody her payment while custody was not yet
     * waiting for it, and custody keeps that word in her file. So when her
     * inspection is accepted again on the brought-back file, custody judges
     * that payment again then: her code moves the package to her with no
     * help from the founder, and a « send again » afterwards counts nothing
     * twice.
     */
    it('6b · custody brought back to before her inspection judges her earlier payment again at her accord; her code moves the package to her, and a « send again » counts it once', async () => {
      const RIDER = 'rider-p18-6b';
      const c = await commanderALaPorte('0063');
      await payer(c);

      const k = await course(c, RIDER, 'c6b');
      const part = await garde('/rider/transit/depart', k.codeRider, { orderId: c.orderId, command_id: 'c6b-dep' });
      exiger(part.status === 200, `depart ${part.status} ${JSON.stringify(part.json)}`);
      await jusqua(() => armeChezShop(c.orderId), (s) => s === 'delivered', ARM_SIGNAL_MS);
      // PIN EVOLVED (PORTE-ARRIVEE-1): she pays once the rider is at her door,
      // still before her inspection; she used to pay before he set off.
      const arrive = await garde('/rider/transit/arrive', k.codeRider, { orderId: c.orderId, command_id: 'c6b-arr' });
      exiger(arrive.status === 200, `arrive ${arrive.status} ${JSON.stringify(arrive.json)}`);
      const demande = await jusqua(
        () => shop(`/checkout/order/${encodeURIComponent(c.orderId)}/door-charge`, null, { holderRef: 'holder-p18-0063', commandId: 'cmd-door-p18-0063' }),
        (r) => r.status === 200,
        ARM_SIGNAL_MS,
      );
      exiger(demande.status === 200, `door-charge ${demande.status} ${JSON.stringify(demande.json)}`);
      const confirmation = await confirmationPorte(c);
      const paye = await shop('/checkout/webhook/door', null, confirmation, webhook);
      exiger(paye.status === 200, `door webhook ${paye.status} ${JSON.stringify(paye.json)}`);
      // The moment this crossing brings custody back to holds her payment, told while custody was not yet waiting for it.
      await jusqua(() => porteChezShop(c.orderId), (s) => Number(s?.['attempts'] ?? 0) >= 1, ARM_SIGNAL_MS);
      // Custody awaits her payment only once her inspection is accepted: before it, nothing can have been taken.
      exiger((await porteChezShop(c.orderId))?.['outcome'] !== 'accepted', 'custody took her door payment before the moment this crossing brings it back to');
      const avant = await photo('custody-service', 'CustodyDO', 'CUSTODY', c.orderId);
      const inspection = (commandId: string) => {
        const debut = new Date().toISOString();
        return garde('/rider/door/inspection', k.codeRider, {
          orderId: c.orderId, command_id: commandId, inspectionCategory: 'fashion_bags_fabrics',
          packageOpened: true, manufacturerSealOpened: false, custodySealIntact: true, buyerAccepts: true,
          startedAt: debut, completedAt: new Date().toISOString(), evidenceBundleId: `ev-${commandId}`,
        });
      };
      const payes = async (): Promise<number> =>
        (((await registre(c.orderId)).json['entries'] as Json[] | undefined) ?? [])
          .filter((e) => (e['payload'] as Json | undefined)?.['result'] === 'door_payment_confirmed').length;

      // Her inspection accepted: custody takes the payment it kept. Then the rewind forgets both.
      const accord = await inspection('c6b-insp');
      exiger(accord.status === 200, `door inspection ${accord.status} ${JSON.stringify(accord.json)}`);
      expect(await payes(), 'her accord did not count the payment custody kept from before it').toBe(1);
      await rembobiner(avant);
      expect(await payes(), 'the rewind did not bring custody back to before her payment was counted').toBe(0);

      // The rider's road again on the brought-back file: her inspection, accepted once more, and her payment judged again.
      const accordEncore = await inspection('c6b-insp2');
      exiger(accordEncore.status === 200, `door inspection again ${accordEncore.status} ${JSON.stringify(accordEncore.json)}`);
      expect(await payes(), 'her accord on the brought-back file did not judge her earlier payment again').toBe(1);

      // The founder sends the order to Séra again: the payment already counted is not counted twice.
      const tentatives = Number((await porteChezShop(c.orderId))?.['attempts'] ?? 0);
      const r = await renvoyer(c.orderId, 'renvoi-c6b');
      expect({ status: r.status, body: r.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
      const repris = await jusqua(
        () => porteChezShop(c.orderId),
        (s) => Number(s?.['attempts'] ?? 0) > tentatives && s?.['status'] === 'delivered',
        ARM_SIGNAL_MS,
      );
      expect(repris, 'the door signal was not sent again').toMatchObject({ status: 'delivered', outcome: 'accepted' });

      const sienne = await jusqua(() => shop(`/checkout/order/${encodeURIComponent(c.orderId)}/remise`, c.jeton), (r) => r.status === 200, BOOK_MS);
      exiger(sienne.status === 200 && typeof sienne.json['code'] === 'string', `her door never opened (${sienne.status})`);
      const preuve = await garde('/rider/delivery/evidence', k.codeRider, {
        orderId: c.orderId, command_id: 'c6b-ev',
        bundle: { taskId: k.chain['task_id'], packageId: k.chain['package_id'], custodySealId: k.codeScelle, artifacts: [], capturedAt: new Date().toISOString() },
      });
      exiger(preuve.status === 200, `evidence ${preuve.status} ${JSON.stringify(preuve.json)}`);
      const remis = await deposer(c, k, 'c6b-d1', sienne.json['code'] as string);
      const livre = await registre(c.orderId);
      expect.soft(await payes(), "custody's ledger records her door payment once").toBe(1);
      expect.soft(livre.json['currentCustodian'], 'her code did not move the package to her').toBe('customer');
      expect.soft(remis.status, `the drop: ${JSON.stringify(remis.json)}`).toBe(200);
      expect(horsReseau).toEqual([]);
    }, 300_000);

    /**
     * 6c · HER DOOR PAYMENT, FORGOTTEN BY A REWIND. She pays at her door after
     * her inspection is accepted, as most buyers do. Custody's file is brought
     * back to the moment after her inspection and before it heard her
     * payment. Shop+ still holds the door signal as delivered and accepted,
     * so nothing tells custody again: the drop waits on a payment custody no
     * longer knows. The founder sends the order to Séra again; the door signal
     * goes back with its event word for word, and custody's ledger records
     * her door payment once, then her code moves the package to her.
     */
    it('6c · paid after her accord, custody brought back to before her payment hears it again when the founder sends the order to Séra again, and her code then moves the package to her', async () => {
      const RIDER = 'rider-p18-6c';
      const c = await commanderALaPorte('0064');
      await payer(c);
      const k = await course(c, RIDER, 'c6c');
      const part = await garde('/rider/transit/depart', k.codeRider, { orderId: c.orderId, command_id: 'c6c-dep' });
      exiger(part.status === 200, `depart ${part.status} ${JSON.stringify(part.json)}`);
      await jusqua(() => armeChezShop(c.orderId), (s) => s === 'delivered', ARM_SIGNAL_MS);
      const arrive = await garde('/rider/transit/arrive', k.codeRider, { orderId: c.orderId, command_id: 'c6c-arr' });
      exiger(arrive.status === 200, `arrive ${arrive.status} ${JSON.stringify(arrive.json)}`);
      const debut = new Date().toISOString();
      const accord = await garde('/rider/door/inspection', k.codeRider, {
        orderId: c.orderId, command_id: 'c6c-insp', inspectionCategory: 'fashion_bags_fabrics',
        packageOpened: true, manufacturerSealOpened: false, custodySealIntact: true, buyerAccepts: true,
        startedAt: debut, completedAt: new Date().toISOString(), evidenceBundleId: 'ev-c6c-insp',
      });
      exiger(accord.status === 200, `door inspection ${accord.status} ${JSON.stringify(accord.json)}`);
      // Nothing was paid at her door yet: custody's file holds no word of a payment at this moment.
      exiger((await porteChezShop(c.orderId)) === undefined, 'Shop+ told custody of a door payment before she paid');
      const avant = await photo('custody-service', 'CustodyDO', 'CUSTODY', c.orderId);

      // She pays at her door; custody takes it. Then the rewind forgets it.
      const demande = await shop(`/checkout/order/${encodeURIComponent(c.orderId)}/door-charge`, null, { holderRef: 'holder-p18-0064', commandId: 'cmd-door-p18-0064' });
      exiger(demande.status === 200, `door-charge ${demande.status} ${JSON.stringify(demande.json)}`);
      const paye = await shop('/checkout/webhook/door', null, await confirmationPorte(c), webhook);
      exiger(paye.status === 200, `door webhook ${paye.status} ${JSON.stringify(paye.json)}`);
      const pris = await jusqua(() => porteChezShop(c.orderId), (s) => s?.['status'] === 'delivered' && s['outcome'] === 'accepted', ARM_SIGNAL_MS);
      exiger(pris?.['outcome'] === 'accepted', `custody never took her door payment: ${JSON.stringify(pris)}`);
      await rembobiner(avant);

      const sienne = await jusqua(() => shop(`/checkout/order/${encodeURIComponent(c.orderId)}/remise`, c.jeton), (r) => r.status === 200, BOOK_MS);
      exiger(sienne.status === 200 && typeof sienne.json['code'] === 'string', `her door never opened (${sienne.status})`);
      const preuve = await garde('/rider/delivery/evidence', k.codeRider, {
        orderId: c.orderId, command_id: 'c6c-ev',
        bundle: { taskId: k.chain['task_id'], packageId: k.chain['package_id'], custodySealId: k.codeScelle, artifacts: [], capturedAt: new Date().toISOString() },
      });
      exiger(preuve.status === 200, `evidence ${preuve.status} ${JSON.stringify(preuve.json)}`);
      const attend = await deposer(c, k, 'c6c-d0', sienne.json['code'] as string);
      expect({ status: attend.status, reason: attend.json['reason'] }, 'the rewind did not forget her door payment').toEqual({ status: 409, reason: 'door_payment_not_confirmed' });
      expect((await registre(c.orderId)).json['currentCustodian']).toBe(`courier:${RIDER}`);
      const tentatives = Number((await porteChezShop(c.orderId))?.['attempts'] ?? 0);

      const r = await renvoyer(c.orderId, 'renvoi-c6c');
      expect({ status: r.status, body: r.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
      const repris = await jusqua(
        () => porteChezShop(c.orderId),
        (s) => Number(s?.['attempts'] ?? 0) > tentatives && s?.['status'] === 'delivered',
        ARM_SIGNAL_MS,
      );
      expect(repris, 'the door signal was not sent again').toMatchObject({ status: 'delivered', outcome: 'accepted' });

      const remis = await deposer(c, k, 'c6c-d1', sienne.json['code'] as string);
      const livre = await registre(c.orderId);
      const payes = ((livre.json['entries'] as Json[] | undefined) ?? []).filter((e) => (e['payload'] as Json | undefined)?.['result'] === 'door_payment_confirmed');
      expect.soft(payes.length, "custody's ledger records her door payment once").toBe(1);
      expect.soft(livre.json['currentCustodian'], 'her code did not move the package to her').toBe('customer');
      expect.soft(remis.status, `the drop: ${JSON.stringify(remis.json)}`).toBe(200);
      expect(horsReseau).toEqual([]);
    }, 300_000);
  });

  /**
   * 7 · A SÉRA BOOK BROUGHT BACK TO AN EARLIER MOMENT → THE FOUNDER SENDS THE
   * ORDER TO SÉRA AGAIN. A rewind makes one Séra book forget what Shop+ told
   * it after that moment, while Shop+ still holds each of those facts as
   * delivered and so never sends them again by itself. The founder's act puts
   * every fact Séra took back to waiting, and the order's own alarm sends each
   * as first sent: the same command id, the same body. Each crossing asks the
   * rewound book itself: Séra's gate and its « à préparer » list for the
   * delivery book; custody's drop door and ledger for her code.
   *
   * Séra's delivery book is ONE object for every order (Séra's
   * logistics-do.ts, LOGISTICS_BOOK_NAME = 'logistique'); custody keeps one
   * file per order, named by the order (Séra's custody-service index.ts:
   * idFromName(orderId)).
   */
  describe('7 · a Séra book brought back to an earlier moment → the founder sends the order to Séra again', () => {
    /** The founder's hand dispatch on Séra's board: its gate names what Séra's own book holds of the order. A refusal writes nothing. */
    const tacheALaMain = (orderId: string, p: string) => {
      const debut = new Date();
      return sera('/ops/task', SERA_OPS, {
        command_id: `${p}-tache`, orderId, location: LOC,
        window: { start: debut.toISOString(), end: new Date(debut.getTime() + 8 * 3_600_000).toISOString() },
      });
    };

    it("7a · the delivery book brought back to before her payment reads the paid order stale; sent again, Séra lists it paid and ready at Shop+'s own instant", async () => {
      const c = await commander('0071');
      const avant = await photo('logistics-service', 'LogisticsDO', 'LOGISTICS', 'logistique');
      await payer(c);
      const finance = await jusqua(() => rangChezShop(c.orderId, 'seraOutbox'), (r) => r?.['status'] === 'delivered', BOOK_MS);
      exiger(finance?.['status'] === 'delivered', `Séra never took the funded fact of ${c.orderId}`);
      await rembobiner(avant);

      const readyAt = await pretParLui(c.orderId);
      const paidAt = (await ligneBoutik(c.orderId))?.['paidAt'];
      exiger(typeof paidAt === 'string', 'Boutik+ holds no paidAt');
      const oublie = await tacheALaMain(c.orderId, 'c7a-0');
      expect({ status: oublie.status, reason: oublie.json['reason'] }, `Séra's gate after the rewind: ${JSON.stringify(oublie.json)}`).toEqual({ status: 422, reason: 'funding_projection_stale' });
      expect(await ligneSera(c.orderId), 'Séra lists an order whose payment its book forgot').toBeUndefined();

      const r = await renvoyer(c.orderId, 'renvoi-c7a');
      expect({ status: r.status, body: r.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
      const ligne = await jusqua(() => ligneSera(c.orderId), (l) => l !== undefined, BOOK_MS);
      expect(ligne, `Séra does not list the order as paid and ready ${BOOK_MS} ms after it was sent again`).toBeDefined();
      expect(ligne).toMatchObject({ orderId: c.orderId, paymentMode: PREPAY, fundedAsOf: paidAt, readyAsOf: readyAt });
      expect(horsReseau).toEqual([]);
    }, 240_000);

    it("7b · custody brought back to before her code: her REAL code is refused, not yet known; sent again, the same code moves the package to her; sent once more, custody's ledger does not move", async () => {
      const RIDER = 'rider-p18-7b';
      const c = await commander('0072');
      await payer(c);
      const k = await course(c, RIDER, 'c7b');
      exiger((await armeChezShop(c.orderId)) === 'pending', 'custody took her code before the moment this crossing brings it back to');
      const avant = await photo('custody-service', 'CustodyDO', 'CUSTODY', c.orderId);
      const sien = await aSaPorte(c, k, 'c7b');
      exiger((await armeChezShop(c.orderId)) === 'delivered', 'custody never took her code');
      await rembobiner(avant);

      // The rider's road again on the rewound file, up to the drop.
      const encore = await aSaPorte(c, k, 'c7b2');
      exiger(encore === sien, 'her door read a different code');
      const attend = await deposer(c, k, 'c7b-d0', sien);
      expect({ status: attend.status, reason: attend.json['reason'] }, 'the rewind did not forget her code').toEqual({ status: 409, reason: 'drop_code_not_yet' });
      expect((await registre(c.orderId)).json['currentCustodian']).toBe(`courier:${RIDER}`);
      const tentatives = Number((await rangChezShop(c.orderId, 'custodyArm'))?.['attempts'] ?? 0);

      const r = await renvoyer(c.orderId, 'renvoi-c7b');
      expect({ status: r.status, body: r.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
      const repris = await jusqua(
        () => rangChezShop(c.orderId, 'custodyArm'),
        (a) => Number(a?.['attempts'] ?? 0) > tentatives && a?.['status'] === 'delivered',
        ARM_SIGNAL_MS,
      );
      expect(repris, 'her code was not sent again').toMatchObject({ status: 'delivered' });
      const remis = await deposer(c, k, 'c7b-d1', sien);
      expect(remis.status, JSON.stringify(remis.json)).toBe(200);
      expect((await registre(c.orderId)).json['currentCustodian'], 'her code did not move the package to her').toBe('customer');
      expect(await actes(c.orderId, 'confirm_drop')).toMatchObject([
        { command_id: 'c7b-d0', recorded: false },
        { command_id: 'c7b-d1', riderId: RIDER, recorded: true },
      ]);

      // Control: a delivered order is not refused; custody replays the code it took and its ledger stays as it is.
      const registreAvant = (await registre(c.orderId)).json;
      const avantEncore = Number((await rangChezShop(c.orderId, 'custodyArm'))?.['attempts'] ?? 0);
      const r2 = await renvoyer(c.orderId, 'renvoi-c7b-2');
      expect({ status: r2.status, body: r2.json }).toEqual({ status: 202, body: { ok: true, status: 'queued' } });
      const rejoue = await jusqua(
        () => rangChezShop(c.orderId, 'custodyArm'),
        (a) => Number(a?.['attempts'] ?? 0) > avantEncore && a?.['status'] === 'delivered',
        ARM_SIGNAL_MS,
      );
      expect(rejoue, 'her code was not sent once more').toMatchObject({ status: 'delivered' });
      expect((await registre(c.orderId)).json, "custody's ledger moved on a code it had already taken").toEqual(registreAvant);
      expect(horsReseau).toEqual([]);
    }, 300_000);
  });

  /**
   * 8 · LOST ON THE ROAD → Shop+ → Boutik+. The founder declares at Séra's
   * custody that a sealed parcel was lost; custody states package.lost.v1
   * (the order and the instant) to Shop+'s progress door, and Shop+ relays
   * that same event to Boutik+'s fulfillment door, so the supplier's book
   * no longer shows the order as still on its way. The books: custody's own
   * events (the instant it stated), Shop+'s wire row, Boutik+'s list.
   */
  describe('8 · lost on the road → Shop+ → Boutik+', () => {
    /** Where Boutik+'s list keeps the instant a parcel was lost, under `fulfillment`. */
    const CHAMP_PERTE = 'lostAt';

    it("custody's lost-parcel fact reaches Shop+, and Shop+'s relay reaches Boutik+'s book at custody's instant", async () => {
      const c = await commander('0008');
      await payer(c);
      await course(c, 'rider-p18-8', 'c8');
      const devis = await devisStocke(c.quoteId);
      exiger(typeof devis['productSubtotal'] === 'number', 'the stored quote names no product subtotal');

      const perdu = await garde('/ops/colis/perdu', CUSTODY_OPS, { orderId: c.orderId, command_id: 'c8-perdu', amount: devis['productSubtotal'] });
      exiger(perdu.status === 200 && perdu.json['status'] === 'declare', `lost ${perdu.status} ${JSON.stringify(perdu.json)}`);
      const evenements = await garde(`/ops/events?orderId=${encodeURIComponent(c.orderId)}`, CUSTODY_OPS);
      const fait = ((evenements.json['events'] as Json[] | undefined) ?? []).find((e) => e['name'] === 'package.lost.v1');
      const at = (fait?.['payload'] as Json | undefined)?.['at'];
      // Without custody's own instant the Boutik+ comparison below would compare nothing to nothing.
      exiger(typeof at === 'string', `custody states no lost-parcel fact for ${c.orderId}: ${JSON.stringify(evenements.json)}`);

      const ns = await mf.getDurableObjectNamespace('ORDER', 'storefront-service');
      const fil = await jusqua(
        async () => lireJson(await (await ns.get(ns.idFromName(c.orderId)).fetch('https://do/entry/outbox')).text())['boutikPerdu'] as Json | undefined,
        (r) => r?.['status'] === 'delivered',
        BOOK_MS,
      );
      expect(fil?.['status'], `Shop+ did not hand the lost parcel to Boutik+ within ${BOOK_MS} ms: ${JSON.stringify(fil)}`).toBe('delivered');

      const ligne = await jusqua(() => ligneBoutik(c.orderId), (l) => typeof (l?.['fulfillment'] as Json | undefined)?.[CHAMP_PERTE] === 'string', BOOK_MS);
      expect((ligne?.['fulfillment'] as Json | undefined)?.[CHAMP_PERTE], `Boutik+'s book does not hold the loss after ${BOOK_MS} ms`).toBe(at);
      expect((ligne?.['fulfillment'] as Json | undefined)?.['deliveredAt'] ?? null, 'a lost parcel is never delivered').toBeNull();
      expect(horsReseau).toEqual([]);
    }, 240_000);
  });

  describe('9 · her shop page ← Boutik+', () => {
    it("the page shows each of her products as Boutik+ describes it now, and none of Boutik+'s others; one Boutik+ deletes leaves the page and is hidden in Shop+'s own book", async () => {
      const semer = async (n: string, name: string, available: number): Promise<void> => {
        const pv = `pv-p18-${n}`;
        const maintenant = Date.now();
        const seme = await boutik('/offers', BOUTIK_OPS, {
          commandId: `seed-p18-${n}`,
          offerId: `offer-p18-${n}`,
          product: {
            id: pv, supplierId: SUPPLIER, version: 1, name, productCode: `FASO-${n}`, facts: {}, category: 'fashion_bags_fabrics',
            zone: 'Gounghin', moderationState: 'approved', status: 'active', supplyMode: 'SELLER_HELD',
          },
          draft: {
            productVersionId: pv, basePrice: BASE_PRICE, resellerCommission: 800, eligibleVariants: [], zones: [],
            effective: new Date(maintenant - 86_400_000).toISOString(), expiry: new Date(maintenant + 180 * 86_400_000).toISOString(),
          },
          available,
          asOf: new Date(maintenant).toISOString(),
          assets: photoOffre(`seed-p18-${n}`),
        });
        exiger(seme.status === 200, `seed ${n} ${seme.status} ${JSON.stringify(seme.json)}`);
      };
      const vitrine = async (): Promise<{ lus: unknown[][]; incomplet: unknown }> => {
        const page = await shop(`/s/${B.slug}`, null);
        return { lus: (page.json['products'] as Json[]).map((x) => [x['pid'], x['name'], x['priceFcfa'], x['inStock']]), incomplet: page.json['incomplet'] };
      };
      // The crossings above may have added to her shop: it is read first.
      const avant = await vitrine();
      expect(avant.lus).toContainEqual([PV, 'Bazin brode', BASE_PRICE + 1_500, true]);
      await semer('9a', 'Panier de Bolga', 4);
      await semer('9b', 'Une robe qui n’est pas dans sa boutique', 4);
      const projection = await boutik('/supply-projection/pv-p18-9a', SUPPLY_READ);
      const publie = await shop('/listings', null, {
        commandId: 'cmd-listing-p18-9a', listingId: `lst-${B.id}-pv-p18-9a`, storefrontId: B.id, resellerId: S.accountId,
        productVersionId: 'pv-p18-9a', offerVersion: String((projection.json['value'] as Json)['offerVersion']), markup: 1_500, correlationId: 'corr-p18-9a', at: new Date().toISOString(),
      }, { Authorization: S.bearer.Authorization });
      exiger(publie.json['status'] === 'published', `listing 9a ${publie.status} ${JSON.stringify(publie.json)}`);

      expect(await vitrine()).toEqual({
        lus: [...avant.lus, ['pv-p18-9a', 'Panier de Bolga', BASE_PRICE + 1_500, true]],
        incomplet: undefined,
      });

      const parti = await boutik('/offers/delete', BOUTIK_OPS, { commandId: 'del-p18-9a', offerId: 'offer-p18-9a', productVersionId: 'pv-p18-9a' });
      exiger(parti.status === 200, `delete ${parti.status} ${JSON.stringify(parti.json)}`);
      expect(await vitrine(), 'Boutik+ answered: nothing is missing from the page').toEqual({ lus: avant.lus, incomplet: undefined });
      const fiche = await shop(`/listings/by-pid/${B.id}/pv-p18-9a`, null, undefined, { Authorization: S.bearer.Authorization });
      expect(fiche.json['status']).toBe('auto_hidden');
      expect(horsReseau).toEqual([]);
    }, 60_000);
  });
});
