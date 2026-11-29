import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WEBHOOK_KEY_HEADER, composeSandboxConfirmation } from '../../../scripts/sandbox-payment-confirm.mjs';
import { GARDE, LOGISTIQUE, OFFRE, runtimeDe } from './bundle-voisin';
import { OPS_SECRET, boutiqueDe, cleC, seance, type Boutique, type Seance } from './seance';

/**
 * ═══ TRAVERSÉES — THE FOUR MONEY AND CUSTODY CROSSINGS, ON THE REAL WORKERS ═══
 *
 * Founder law (2026-08-08): « a slice that crosses a seam is not done until
 * ONE test crosses that seam end to end … ask the LEDGER for the outcome
 * rather than believing the response. » Each seam below was proven until now
 * by two halves: Shop+ against a stand-in of its neighbour, the neighbour
 * against a stand-in of Shop+. A change on one side, with its own green test,
 * left both halves green. Here the four Workers run together, and each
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
 * WHAT RUNS: ONE Miniflare, four Workers, each from its own built bundle on
 * the runtime its own wrangler.toml names: Shop+ (this repository), Boutik+
 * offer-service, Séra logistics-service and custody-service. They reach each
 * other on native named service bindings, exactly the bindings their
 * wrangler.toml files declare (OFFER, CUSTODY, STOREFRONT, LOGISTICS,
 * SHOP_PROGRESS). No Worker, no Durable Object and no app module is stubbed.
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
 * and Séra logistics' MEDIA_AUDIO are unbound; the readiness photo is a
 * well-formed media ref with no upload (the offer door checks its shape only);
 * no protection-fund binding exists in any of these four Workers.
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
const BOUTIK_OPS = 'test-p18-boutik-ops';
const SERA_OPS = 'test-p18-sera-ops';
const CUSTODY_OPS = 'test-p18-custody-ops';
const VERIFY = 'test-p18-sera-verify';
const PRODUCE = 'test-p18-sera-produce';
const LIVREE = 'test-p18-sera-livree';

const PV = 'pv-p18-1';
const SUPPLIER = 'supplier-p18-1';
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

const saut = OFFRE.raisonSaut ?? LOGISTIQUE.raisonSaut ?? GARDE.raisonSaut;
const titre = (t: string): string => OFFRE.titre(LOGISTIQUE.titre(GARDE.titre(t)));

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
        serviceBindings: { STOREFRONT: 'storefront-service' },
        outboundService: reseau('offer-service', true),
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

/* ─────────────────────────────── the crossings ─────────────────────────────── */

describe.skipIf(saut !== null)(titre('TRAVERSÉES — the four money and custody crossings, Shop+ with the real Boutik+ and the real Séra'), () => {
  beforeAll(async () => {
    OFFRE.exigerAJour();
    LOGISTIQUE.exigerAJour();
    GARDE.exigerAJour();
    persist = mkdtempSync(join(tmpdir(), 'traversees-'));
    mf = monde();
    await mf.ready;

    const minted = await boutik('/fulfillment/supplier-code', BOUTIK_OPS, { supplierId: SUPPLIER });
    exiger(minted.status === 200 && typeof minted.json['code'] === 'string', `supplier code ${minted.status}`);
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
      available: 20,
      asOf: new Date(maintenant).toISOString(),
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
      commandId: 'cmd-listing-p18', listingId: 'lst-p18-1', storefrontId: B.id, resellerId: S.accountId,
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
});
