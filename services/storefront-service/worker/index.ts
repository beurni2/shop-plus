import sfRouter, { StorefrontDO } from './storefront-do.js';
import { decodeSur } from '../src/decode-sur.js';
import lstRouter, { ListingDO } from './listing-do.js';
import checkoutRouter, { CheckoutDO } from './checkout-do.js';
import orderRouter, { FORME_ID, ID_ALPHABET, OrderDO, bounded, idJournal, journalService, nomErreur, televerserNoteVocale } from './order-do.js';
import { PaymentGroupDO, groupRouter } from './payment-group-do.js';
import { isGroupId } from '../src/payment-group-core.js';
import {
  DeliveryRefusedEventSchema,
  DeliveryValidatedEventSchema,
  FulfillmentAcceptedEventSchema,
  FulfillmentProgressPayloadSchema,
  FulfillmentReadyEventSchema,
  PackageLostEventSchema,
  PlatformEventSchema,
  TransitMessageV1Schema,
} from '@platform/contracts';
import { DispatchIndexDO, DISPATCH_INDEX_NAME, PAGE_DISPATCH, estEntretienDispatch } from './dispatch-index-do.js';
import { ResellerFeedDO, RESELLER_FEED_NAME, compteCommeLivree, estEntretienFlux } from './reseller-feed-do.js';
import { WishlistDO, mintListeToken } from './wishlist-do.js';
import { LISTE_REF, LISTE_TOKEN, depassePlafond, validateListeCreate, validateListeUpdate } from '../src/wishlist-core.js';
import { BuyerLadderDO, ladderNames, ladderTenu } from './buyer-ladder-do.js';
import {
  ENTETE_APPELANT,
  RESELLER_ACCOUNTS_NAME,
  ResellerAccountsDO,
  compteEnPause,
  resoudreCompte,
  sondePbkdf2,
} from './reseller-accounts-do.js';
import { DLQ_NAME, DeadLetterDO } from './dead-letter-do.js';
import { BUYER_ACCOUNTS_NAME, BuyerAccountsDO } from './buyer-accounts-do.js';
import { SERVICE_NAME, checkoutPreflight, handleRequest, origineAccordee, sansCacheParDefaut, withReadCors, type StorefrontServiceEnv } from '../src/index.js';
import { CORRELATION_HEADER, CORRELATION_ID_MAX, correlationIdFrom, createLogger } from '@shop-plus/observability';
import { SUPPLY_COLLECTION_ROUTE, SUPPLY_DIAGNOSTIC_ROUTE } from '../src/supply-collection.js';
import { signPrice } from '../src/publish-price.js';
import { resolveSupplySource } from '../src/supply-source.js';
import { resolveColisGrouping } from '../src/colis-source.js';
import { SUPPLY_READ_TIMEOUT_MS } from '../src/delais.js';
import { orderIdForQuote } from '../src/order-core.js';
import type { R2BucketLike } from '../src/media/media-store.js';
import { IMAGE_MAX_BYTES } from '../src/media/service.js';
import { servirTuile } from '../src/tuiles.js';
import { GROUPES_COMPTE_REVENDEUSE, admis, cleAppelant, refusLimite, refusLimiteCompte, type Limiteur } from '../src/limite.js';
import {
  isWrite,
  rejectUnauthorizedOpsRead,
  paymentWebhookAuthorized,
  unauthorized,
  progressWriter,
  restaurationAutorisee,
  remiseAZeroAutorisee,
  type WriteAuthEnv,
} from './auth.js';
import {
  REMISE_PREFIX,
  compterPhotos,
  lireDemandeRemise,
  redemarrageRemiseConfirme,
  resumerLecture,
  viderPhotos,
  type SeauRemise,
  type VuRemise,
} from './remise-a-zero.js';

/**
 * THE COMBINED WORKER (STOREFRONT-DEPLOY-1, founder ruling: one combined Worker).
 * One deployable = index.ts's service routes + both Durable Object classes + the
 * R2 binding, under one wrangler.toml and one URL. The DO input-gating still
 * serializes per object exactly as before; the only composition-root indirection
 * is the namespace→fetcher SHIM below, so the tested `DurableStorefrontStore`
 * stays fetch-based and untouched. (Splitting to a separate DO Worker later is a
 * `transferred_classes` DO migration, not a cheap config change — combined is
 * right because separate costs two permanent deployables, not because a split is
 * free.)
 *
 * wrangler binds these two classes by their exported names.
 */
export { StorefrontDO, ListingDO, CheckoutDO, OrderDO, DispatchIndexDO, ResellerFeedDO, BuyerLadderDO, ResellerAccountsDO, WishlistDO, DeadLetterDO, PaymentGroupDO, BuyerAccountsDO };
/**
 * C1/C2 (audit) — the DURABLE attribution-lock authority (SP-I09b.3
 * first-lock-wins), deployed by joining THIS combined Worker like every other
 * DO class (the founder's one-combined-Worker ruling) rather than standing up
 * a second deployable. Imported from the attribution-service SOURCE — one
 * implementation, never a copy. ITS AUTH MODEL IS NO DOOR AT ALL: no route on
 * this Worker mounts /locks/*, so the lock is reachable only from inside
 * (OrderDO claims it at order create). The standalone router in
 * attribution-service stays undeployed test scaffolding.
 */
export { AttributionLockDO } from '../../attribution-service/worker/attribution-lock-do.js';

interface Env extends WriteAuthEnv {
  STOREFRONT: DurableObjectNamespace;
  LISTING: DurableObjectNamespace;
  /** SP3.2a — one instance per quote id, plus the per-request-key pointers. */
  CHECKOUT: DurableObjectNamespace;
  /** SP3.3a — one instance per ORDER id, and the order id is a function of the
   *  quote id, so one quote can never grow a second order. */
  ORDER: DurableObjectNamespace;
  /** BC-1a — the dispatch index (one singleton): order ids + first-seen
   *  clocks, so the founder's dispatch read can find the per-order objects.
   *  Holds no contact and no money. */
  DISPATCH: DurableObjectNamespace;
  /** RF-1a — the reseller feed (one singleton): her index of CONFIRMED
   *  sales, read with her account session (the old personal codes are
   *  retired, CODES-RETIRES-1). Holds no franc: every figure is read from
   *  the order's own object at read time. */
  RESELLER: DurableObjectNamespace;
  /** SP6.3 — the §6.4 buyer-refusal ladder, one instance per buyer key. */
  LADDER: DurableObjectNamespace;
  /** C1/C2 (audit) — the durable attribution-lock book, one instance per
   *  ORDER id. Claimed by OrderDO at create (SP-I09b.3 first-lock-wins);
   *  no public route reaches it. */
  ATTRIBUTION_LOCK: DurableObjectNamespace;
  /** RESELLER-ACCOUNTS-1b — the singleton account book (canon v3.8.0). */
  COMPTES?: DurableObjectNamespace;
  /** COMPTE-CLIENTE — the buyers' own account book (one singleton). OPTIONAL
   *  like COMPTES: a Worker deployed before migration v12 has no binding, and
   *  the buyer's account doors answer a named 503 — her purchase never needed it.
   *  Read in ONE place, the buyer's own doors (pinned by test). */
  COMPTES_CLIENTES?: DurableObjectNamespace;
  /** LISTE-ENVIES-1 — one instance per liste, idFromName('liste:'+token).
   *  OPTIONAL like COMPTES: a Worker deployed before migration v9 has no
   *  binding, and the liste doors answer a named 503 rather than throwing. */
  WISHLIST?: DurableObjectNamespace;
  /** RESERVATION-REGLE-1 — the parked-poison book (one singleton). OPTIONAL like
   *  WISHLIST: absent ⇒ the webhook door answers its named refusals and parks
   *  nothing; present (wrangler.toml, migration v10) ⇒ poison is kept byte-exact. */
  DLQ?: DurableObjectNamespace;
  /** PAYER-TOUT-1 — one instance per grouped payment (`grp-…`, derived from its
   *  set of quotes). OPTIONAL like DLQ: absent ⇒ the group doors answer a named
   *  503 and a group webhook is an unknown order; present (migration v11) ⇒ a
   *  buyer can pay her boutique panier at once. */
  PAYMENT_GROUP?: DurableObjectNamespace;
  /** SP3.3a — the certified sandbox provider's behaviour knobs. UNSET on the
   *  deploy (the well-behaved provider); read by OrderDO, never by a route. */
  PAYMENT_SANDBOX_BEHAVIOR?: string;
  /** RESERVATION-REGLE-2 — SANDBOX ONLY: CheckoutDO's certified release-wire fault (`{ "refuseFirstNReleases": N }`); unset on the deploy. */
  CHECKOUT_SANDBOX_BEHAVIOR?: string;
  /** PAIEMENT-GARDE-1 — SANDBOX ONLY: PaymentGroupDO's certified hand-off faults (`{ "noticePassesCutAfterFirstOrder": N, "confirmationPassesCutAfterFirstOrder": M }`); unset on the deploy. */
  PAYMENT_GROUP_SANDBOX_BEHAVIOR?: string;
  BUCKET?: R2BucketLike;
  MEDIA_PUBLIC_BASE?: string;
  STOREFRONT_GCS_BUCKET?: string;
  STOREFRONT_GCS_TOKEN?: string;
  STOREFRONT_GCS_PUBLIC_BASE?: string;
  /** Supply display source. UNSET ⇒ ABSENT product data, never mock data. */
  /** BROWSE-SUPPLY-BINDING-1 — the offer-service service binding ([[services]] in
   * wrangler.toml). Replaces the SUPPLY_BASE secret: readable config over a
   * write-only value, and no same-zone Worker-to-Worker fetch (1042) to hit. */
  OFFER?: { fetch(request: Request): Promise<Response> };
  /** Service-to-service credential for the supply read (wrangler secret, never a var). */
  SUPPLY_READ_SECRET?: string;
  /** PRODUCT-MEDIA-BASE-1 — public origin for boutik's PRODUCT media. A `[vars]`
   * value, deliberately not a secret, and NOT `MEDIA_PUBLIC_BASE` (different bucket). */
  PRODUCT_MEDIA_BASE?: string;
  /** REPERE-AUDIO-REEL — the media Worker, as a SERVICE BINDING (the
   * SUPPLY_BASE / error-1042 lesson: cross-Worker fetch rides bindings in
   * this account, never public URLs). It reaches media's private
   * `AudioDepot` entrypoint, which takes a voice note and nothing else: who may
   * call it is who binds it, so no key rides the call. UNBOUND ⇒ every note is
   * honestly `perdue`; no order is ever blocked. */
  MEDIA?: { fetch(request: Request): Promise<Response> };
  /** CUSTODY-ARMED-SIGNAL (audit E6) — the three custody wires the OrderDO
   * reads from ITS OWN env (order-do.ts). Declared here ONLY so the router can
   * compute presence booleans for /health; the router never reads a value. */
  SERA_INTAKE_BASE?: string;
  SERA_INTAKE_SECRET?: string;
  SHOP_ARM_SECRET?: string;
  /** G4 CHECKOUT-KILL — the founder's emergency stop for NEW QUOTES. Read by
   * CheckoutDO from its own env; non-empty ⇒ every new quote refuses
   * `checkout_killed` (503). Reads, orders in flight, and her shop are
   * untouched. Arm/disarm in seconds, no code deploy:
   * `printf '1' | wrangler secret put CHECKOUT_KILL` · `wrangler secret delete
   * CHECKOUT_KILL`. Declared here for documentation; the router never reads it. */
  CHECKOUT_KILL?: string;
  /** LIMITE-ANONYME-1 — the two Rate Limiting bindings (`[[ratelimits]]` in
   * wrangler.toml): a ceiling per caller address on the map tiles, and one on
   * the two anonymous create doors together. OPTIONAL by law: absent (a deploy
   * before its config, a suite that binds none) ⇒ the door stays OPEN. */
  LIMITE_TUILES?: Limiteur;
  /** VITRINE-VRAIE-1 — §4.1 « La résolution est côté serveur et limitée en débit » (the boutique and liste reads). */
  LIMITE_LECTURES?: Limiteur;
  LIMITE_CREATIONS?: Limiteur;
  /** LIMITE-REVENDEUSE-1 — the reseller's signup and login, each its own
   * budget; the /health PBKDF2 probe spends the login one. Same fail-open law. */
  LIMITE_INSCRIPTIONS?: Limiteur;
  LIMITE_CONNEXIONS?: Limiteur;
  /** COMPTE-CLIENTE — the buyer's signup and login, each its own budget
   * (never a reseller's, never the buyer's create doors). Same fail-open law. */
  LIMITE_INSCRIPTIONS_CLIENTES?: Limiteur;
  LIMITE_CONNEXIONS_CLIENTES?: Limiteur;
  /** COMPTES-PORTE-1 — the doors that carry a session, one budget per family
   * (the reseller's, the buyer's), asked before the book. Same fail-open law. */
  LIMITE_SESSIONS?: Limiteur;
  LIMITE_SESSIONS_CLIENTES?: Limiteur;
}

/**
 * CORPS-BORNE (AUDIT-SHOP-2 F-06) — WHAT A BODY MAY WEIGH, decided at the root
 * BEFORE any route reads it.
 *
 * No route read `Content-Length`, and the quote road buffered its body twice
 * (a peek at the root, then the object's own read): a 100 MB anonymous body —
 * the platform's request cap — became 200 MB of strings, over the isolate's
 * memory limit, and a memory-killed isolate cancels the OTHER buyers'
 * in-flight requests, not only the attacker's. So every body is bounded here:
 * a declared length above the road's cap is refused `413 body_too_large` at
 * once, and an undeclared (chunked) body is read up to the cap and refused
 * the byte it crosses — the bound is the bytes, never the header's word.
 * Within the bound the body is buffered ONCE and handed down as an ordinary
 * request; every `clone()` below reads that buffer.
 *
 * THE CAPS: 64 KiB for every write (a shop, a listing, the reseller book, the
 * ops doors, the webhooks — none carries a kilobyte of real payload); 2 MiB
 * for the two roads that may carry a ~1 MiB base64 voice note (an order, a
 * liste create); the media validator's own image ceiling plus headroom for
 * `/media/upload`, so the validator still names `too_large` first for a
 * photo just over ITS line.
 */
const CORPS_MAX = 64 * 1024;
const CORPS_MAX_NOTE = 2 * 1024 * 1024;
const CORPS_MAX_MEDIA = IMAGE_MAX_BYTES + 64 * 1024;

function corpsMaxPour(pathname: string): number {
  if (pathname === '/media/upload') return CORPS_MAX_MEDIA;
  // PAYER-TOUT-1 — the grouped payment carries the same one voice note.
  if (pathname === '/checkout/order' || pathname === '/checkout/group' || pathname === '/listes') return CORPS_MAX_NOTE;
  // The two money webhooks are secret-gated, never anonymous, and the spine's
  // own bounded-envelope law (a megabyte `command_id` is refused BY NAME,
  // `malformed_payload`, pinned in order-do.e2e and porte-custody.e2e) must
  // stay reachable rather than be shadowed by a 413 at the root.
  if (pathname === '/checkout/webhook/payment' || pathname === '/checkout/webhook/door' || pathname === '/checkout/webhook/refund') return CORPS_MAX_NOTE;
  return CORPS_MAX;
}

/** The buyer doors answer in their own shape and with CORS, so a browser can read the refusal. */
function corpsTropGrand(pathname: string): Response {
  const acheteur =
    pathname.startsWith('/checkout/') || pathname === '/listes' || pathname.startsWith('/listes/') || pathname.startsWith('/buyer/');
  return acheteur
    ? withReadCors(Response.json({ ok: false, reason: 'body_too_large' }, { status: 413 }))
    : Response.json({ error: 'body_too_large' }, { status: 413 });
}

async function bornerCorps(request: Request, max: number): Promise<Request | Response> {
  const { pathname } = new URL(request.url);
  const declared = Number(request.headers.get('Content-Length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > max) return corpsTropGrand(pathname);
  const reader = request.body!.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return corpsTropGrand(pathname);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Request(request.url, { method: request.method, headers: request.headers, body: bytes });
}

/**
 * RESTAURATION-1 — THE BOOKS THE REWIND DOOR REACHES: the nine books of
 * commerce, by binding name, fixed here and never read from env. The other
 * four SQLite books of this Worker are left out by the founder's ruling
 * (batch 9), and a test holds this list plus those four equal to
 * wrangler.toml's bindings, so a new book cannot be forgotten:
 *   - LADDER: named by the buyer's phone, and a phone is never typed into a run;
 *   - WISHLIST: named by the list's bearer secret, and a list holds a phone and an address;
 *   - COMPTES and COMPTES_CLIENTES: a rewind would bring back erased accounts
 *     and ended sessions, so accounts are never rewound.
 * All thirteen still carry the object side (worker/restauration.ts).
 */
const CLASSES_RESTAURATION = ['STOREFRONT', 'LISTING', 'CHECKOUT', 'ORDER', 'DISPATCH', 'RESELLER', 'ATTRIBUTION_LOCK', 'DLQ', 'PAYMENT_GROUP'] as const;
type ClasseRestauration = (typeof CLASSES_RESTAURATION)[number];
const estClasseRestauration = (v: unknown): v is ClasseRestauration =>
  typeof v === 'string' && (CLASSES_RESTAURATION as readonly string[]).includes(v);

const CHAMPS_RESTAURATION: ReadonlySet<string> = new Set(['classe', 'nom', 'action', 'instant', 'marque']);
const MARQUE_RESTAURATION = /^[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{32}$/;
const INSTANT_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
/** Cloudflare keeps 30 days of a book's history; a little clock drift is allowed ahead. */
const RESTAURATION_AVANCE_MS = 60_000;
const RESTAURATION_RECUL_MS = 30 * 86_400_000;

/** What the door's log line may add: the book, the act and the object's fingerprint, once a book was asked. Never its name. */
const VUE_RESTAURATION = new WeakMap<Response, { classe: ClasseRestauration; action: string; empreinte: string }>();

/**
 * RESTAURATION-TRACE-2 — THE OBJECT'S FINGERPRINT: lowercase hex SHA-256 of
 * « classe:nom », the name exactly as received. The run and the log can then
 * say which object was touched, and a later run can be matched to it, without
 * ever writing the name.
 */
async function empreinteDe(classe: string, nom: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${classe}:${nom}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The one rejection that proves the restart: the object reset itself for the
 * rewind. Measured on workerd: the stub call rejects with an Error whose
 * message is the abort's reason and which carries `durableObjectReset`. A
 * throw with the same words, or a reset for another reason, is not it.
 */
function remiseAZeroDeRestauration(e: unknown): boolean {
  return e instanceof Error && e.message === 'restauration' && (e as { durableObjectReset?: unknown }).durableObjectReset === true;
}

/** The objects answer this prefix before their own routes; only the door below builds it. */
function cheminRestauration(pathname: string): boolean {
  if (pathname.includes('/__restauration/')) return true;
  // Each segment on its own, as the routes decode them: one escape that will
  // not decode must not hide the prefix another segment decodes to.
  return pathname
    .split('/')
    .map((segment) => decodeSur(segment) ?? segment)
    .join('/')
    .includes('/__restauration/');
}

function instantAdmis(instant: unknown): boolean {
  if (typeof instant !== 'string' || !INSTANT_UTC.test(instant)) return false;
  const ms = Date.parse(instant);
  // A date the calendar does not have (« 02-30 ») would roll into another day.
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 19) !== instant.slice(0, 19)) return false;
  const maintenant = Date.now();
  return ms <= maintenant + RESTAURATION_AVANCE_MS && ms >= maintenant - RESTAURATION_RECUL_MS;
}

const refusChampRestauration = (raison: 'champ_invalide' | 'champ_inconnu', champ: string): Response =>
  Response.json({ ok: false, raison, champ }, { status: 400 });

/**
 * RESTAURATION-1 — THE REWIND DOOR, `POST /ops/restauration`, the founder's
 * workflow run alone (docs/runbooks/RESTAURATION.md). Every field is checked
 * by name before any object is touched; the object's answer passes through as
 * it gave it, except a restart, whose call never answers by design.
 */
async function porteRestauration(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST' || !(await restaurationAutorisee(request, env))) return unauthorized();
  let corps: unknown;
  try {
    corps = JSON.parse(await request.text());
  } catch {
    corps = null;
  }
  if (corps === null || typeof corps !== 'object' || Array.isArray(corps)) {
    return Response.json({ ok: false, raison: 'corps_invalide' }, { status: 400 });
  }
  const champs = corps as Record<string, unknown>;
  const inconnu = Object.keys(champs).find((k) => !CHAMPS_RESTAURATION.has(k));
  if (inconnu !== undefined) return refusChampRestauration('champ_inconnu', inconnu);
  const { classe, nom, action, instant, marque } = champs;
  if (!estClasseRestauration(classe)) return refusChampRestauration('champ_invalide', 'classe');
  if (typeof nom !== 'string' || nom.length === 0 || nom.length > 200) return refusChampRestauration('champ_invalide', 'nom');
  if (action !== 'regarder' && action !== 'restaurer' && action !== 'redemarrer') return refusChampRestauration('champ_invalide', 'action');
  if (instant !== undefined && (action !== 'regarder' || !instantAdmis(instant))) return refusChampRestauration('champ_invalide', 'instant');
  if (action === 'restaurer' ? typeof marque !== 'string' || !MARQUE_RESTAURATION.test(marque) : marque !== undefined) {
    return refusChampRestauration('champ_invalide', 'marque');
  }
  const empreinte = await empreinteDe(classe, nom);
  const vue = { classe, action, empreinte };
  const ns = env[classe];
  if (ns === undefined) {
    const absent = Response.json({ ok: false, raison: 'classe_indisponible' }, { status: 503 });
    VUE_RESTAURATION.set(absent, vue);
    return absent;
  }
  const corpsObjet = action === 'restaurer' ? { marque } : instant !== undefined ? { instant } : {};
  const appel = ns.get(ns.idFromName(nom)).fetch(`https://do/__restauration/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpsObjet),
  });
  let res: Response;
  if (action === 'redemarrer') {
    try {
      res = await appel;
    } catch (e) {
      res = remiseAZeroDeRestauration(e)
        ? Response.json({ ok: true, redemarre: true }, { status: 202 })
        : Response.json({ ok: false, raison: 'redemarrage_non_confirme' }, { status: 503 });
    }
  } else {
    // A call that failed is answered by name, so its one log line still says
    // which book, which act and which object: for restaurer it is the case
    // where the rewind may be set.
    try {
      res = await appel;
    } catch {
      res = Response.json({ ok: false, raison: 'appel_echoue' }, { status: 500 });
    }
  }
  if (res.status >= 200 && res.status < 300) {
    const corpsRendu = (await res.json()) as Record<string, unknown>;
    res = Response.json({ ...corpsRendu, empreinte }, { status: res.status });
  }
  VUE_RESTAURATION.set(res, vue);
  return res;
}

/**
 * REMISE-A-ZERO — THE BOOKS THE FRESH-START DOOR EMPTIES, by binding name,
 * fixed here and never read from env: all thirteen SQLite books of
 * wrangler.toml (a test holds the three lists equal: this one, the file's and
 * the workflow's). Unlike the rewind door, none is left out — a fresh start
 * leaves no book behind, the accounts included.
 */
const CLASSES_REMISE = [
  'STOREFRONT',
  'LISTING',
  'CHECKOUT',
  'ORDER',
  'DISPATCH',
  'RESELLER',
  'LADDER',
  'COMPTES',
  'ATTRIBUTION_LOCK',
  'WISHLIST',
  'DLQ',
  'PAYMENT_GROUP',
  'COMPTES_CLIENTES',
] as const;
type ClasseRemise = (typeof CLASSES_REMISE)[number];

/** Per book, the keys it writes by itself on waking (its own housekeeping, never a person's record); a book not named writes none. */
const ENTRETIEN_REMISE: Partial<Readonly<Record<ClasseRemise, (cle: string) => boolean>>> = {
  DISPATCH: estEntretienDispatch,
  RESELLER: estEntretienFlux,
};
const aucunEntretien = (): boolean => false;

/** What the fresh-start door's log line may add: its book, its act and, once the whole body passed, the object's fingerprint. Never its id. */
const VUE_REMISE = new WeakMap<Response, VuRemise>();

/** The fresh-start prefix, read exactly as `cheminRestauration` reads its own. */
function cheminRemise(pathname: string): boolean {
  if (pathname.includes(REMISE_PREFIX)) return true;
  return pathname
    .split('/')
    .map((segment) => decodeSur(segment) ?? segment)
    .join('/')
    .includes(REMISE_PREFIX);
}

/**
 * REMISE-A-ZERO — THE FRESH-START DOOR, `POST /ops/remise-a-zero`, the
 * founder's remise-a-zero workflow run alone, behind its own one-run key
 * `REMISE_A_ZERO_CLE`. It empties ONE object, named by its Cloudflare id,
 * and restarts it; or it counts or empties one page of the photo store. Every
 * field is checked by name before anything is touched (worker/remise-a-zero.ts).
 */
async function porteRemiseAZero(request: Request, env: Env): Promise<Response> {
  // ONE key, no `_NEXT` twin: it lives for one workflow run, like the rewind key.
  if (!(await remiseAZeroAutorisee(request, env))) return unauthorized();
  if (request.method !== 'POST') {
    return Response.json({ ok: false, raison: 'methode_refusee' }, { status: 405, headers: { Allow: 'POST' } });
  }
  const vu: VuRemise = {};
  const res = await remiseAZero(request, env, vu);
  VUE_REMISE.set(res, vu);
  return res;
}

async function remiseAZero(request: Request, env: Env, vu: VuRemise): Promise<Response> {
  let corps: unknown;
  try {
    corps = JSON.parse(await request.text());
  } catch {
    corps = null;
  }
  const lu = lireDemandeRemise(corps, CLASSES_REMISE, vu);
  if ('refus' in lu) return Response.json({ ok: false, ...lu.refus }, { status: 400 });
  const demande = lu.demande;
  if (demande.action === 'compter-photos' || demande.action === 'vider-photos') {
    // The service's R2BucketLike names only put and get; the native binding also lists and deletes.
    const seau = env.BUCKET as unknown as SeauRemise | undefined;
    if (seau === undefined) return Response.json({ ok: false, raison: 'photos_indisponibles' }, { status: 503 });
    return Response.json(demande.action === 'vider-photos' ? await viderPhotos(seau) : await compterPhotos(seau, demande.curseur));
  }
  const { id, action } = demande;
  const classe = demande.classe as ClasseRemise;
  const ns = env[classe];
  if (ns === undefined) return Response.json({ ok: false, raison: 'classe_indisponible' }, { status: 503 });
  let objetId: DurableObjectId;
  try {
    objetId = ns.idFromString(id);
  } catch {
    // An id this book never made: refused before anything is reached.
    return Response.json({ ok: false, raison: 'champ_invalide', champ: 'id' }, { status: 400 });
  }
  const empreinte = await empreinteDe(classe, id);
  vu.empreinte = empreinte;
  // A new request with no body and no header: never the caller's key.
  const appel = ns.get(objetId).fetch(`https://do${REMISE_PREFIX}${action}`, { method: 'POST' });
  let res: Response;
  try {
    res = await appel;
  } catch (e) {
    if (action === 'redemarrer') {
      return redemarrageRemiseConfirme(e)
        ? Response.json({ ok: true, redemarre: true, empreinte }, { status: 202 })
        : Response.json({ ok: false, raison: 'redemarrage_non_confirme' }, { status: 503 });
    }
    return Response.json({ ok: false, raison: 'appel_echoue' }, { status: 500 });
  }
  if (action === 'lire') {
    // Counts only leave the Worker: the object's key names stop here.
    const resume = res.status === 200 ? resumerLecture(await res.json().catch(() => undefined), ENTRETIEN_REMISE[classe] ?? aucunEntretien) : undefined;
    if (resume === undefined) return Response.json({ ok: false, raison: 'lecture_illisible' }, { status: 502 });
    return Response.json({ ok: true, lu: true, ...resume, empreinte }, { status: 200 });
  }
  if (res.status >= 200 && res.status < 300) {
    const corpsRendu = (await res.json()) as Record<string, unknown>;
    return Response.json({ ...corpsRendu, empreinte }, { status: res.status });
  }
  return res;
}

/**
 * THE SERVICE'S LOG — every path this Worker answers, as a template. A line
 * names the template, never the path: a path can carry a reseller's shop
 * name, a buyer's map tile or a list's key. A literal template comes before
 * the parameter one it would otherwise lose to; `*` takes the rest of a path.
 */
const ROUTES: readonly string[] = [
  '/health',
  '/tiles/:z/:x/:y',
  '/s/:slug',
  '/media/upload',
  '/media/*',
  '/supply-projections',
  '/supply-projections/diagnostic',
  '/storefronts',
  '/storefronts/:storefrontId',
  '/storefronts/:storefrontId/publish',
  '/storefronts/:storefrontId/unpublish',
  '/storefronts/:storefrontId/identity',
  '/storefronts/:storefrontId/media',
  '/storefronts/:storefrontId/voice',
  '/storefronts/:storefrontId/voice/remove',
  '/storefronts/:storefrontId/items',
  '/storefronts/:storefrontId/items/remove',
  '/listings',
  '/listings/by-pid/:pid/:variant',
  '/listings/by-pid/:pid/:variant/economics',
  '/listings/:listingId',
  '/listings/:listingId/hide',
  '/listes',
  '/listes/:liste',
  '/listes/:liste/fermer',
  '/listes/:liste/cadeaux',
  '/checkout/quote',
  '/checkout/quote/:quoteId/reserve',
  '/checkout/order',
  '/checkout/order/:orderId',
  '/checkout/order/:orderId/door-charge',
  '/checkout/order/:orderId/remise',
  '/checkout/order/:orderId/liste-merci',
  '/checkout/order/:orderId/suivi',
  '/checkout/group',
  '/checkout/group/price',
  '/checkout/group/:groupId',
  '/checkout/group/:groupId/porte',
  '/checkout/webhook/payment',
  '/checkout/webhook/door',
  '/checkout/webhook/refund',
  '/checkout/webhook/leg-key/:id',
  '/checkout/webhook/refund-key/:id',
  '/checkout/webhook/order/:orderId',
  '/checkout/webhook/group/:groupId',
  '/checkout/dlq',
  '/checkout/dlq/acknowledge',
  '/checkout/gains',
  '/checkout/dispatch',
  '/checkout/dispatch/:orderId/refusal',
  '/checkout/dispatch/:orderId/resend-sera',
  '/orders/:orderId/related-party',
  '/orders/:orderId/related-party/resolve',
  '/fulfillment/progress',
  '/fulfillment/transit',
  '/reseller/signup',
  '/reseller/login',
  '/reseller/session',
  '/reseller/admission',
  '/reseller/profile',
  '/reseller/logout',
  '/reseller/accounts',
  '/reseller/accounts/access-code',
  '/reseller/accounts/access-code/reveal',
  '/reseller/accounts/pause',
  '/reseller/accounts/resume',
  '/reseller/suivi',
  '/reseller/ventes',
  '/reseller/ventes/:orderId/contester',
  '/buyer/signup',
  '/buyer/login',
  '/buyer/recover',
  '/buyer/profile',
  '/buyer/logout',
  '/buyer/orders',
  '/buyer/articles',
  '/buyer/delete',
  '/buyer/accounts/recovery-code',
  '/ops/restauration',
  '/ops/remise-a-zero',
];

type IdsRoute = { orderId?: string; quoteId?: string; groupId?: string };

/** The template a path answers to, and the ids it names — each only in its minted shape. */
function routeDe(pathname: string): { route: string; ids: IdsRoute } {
  const segments = pathname.split('/').slice(1);
  for (const route of ROUTES) {
    const modele = route.split('/').slice(1);
    const reste = modele[modele.length - 1] === '*';
    const fixes = reste ? modele.length - 1 : modele.length;
    if (reste ? segments.length <= fixes : segments.length !== fixes) continue;
    if (reste && segments.slice(fixes).join('/') === '') continue;
    const ids: IdsRoute = {};
    let ok = true;
    for (let i = 0; i < fixes && ok; i++) {
      const m = modele[i]!;
      const seg = segments[i]!;
      if (!m.startsWith(':')) {
        ok = m === seg;
        continue;
      }
      ok = seg !== '';
      const nom = m.slice(1);
      if ((nom === 'orderId' || nom === 'quoteId' || nom === 'groupId') && FORME_ID[nom].test(seg)) ids[nom] = seg;
    }
    if (ok) return { route, ids };
  }
  return { route: 'unmatched', ids: {} };
}

const METHODES = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
/** A refused key, a refused owner, a body too big, a ceiling reached: worth a look, not a fault. */
const STATUTS_AVERTIS = new Set([401, 403, 413, 429]);

export default {
  // ADRESSE-PROPRE — every answer leaves through the one origin rule,
  // and through the never-cache rule when it names no Cache-Control of its own.
  // THE SERVICE'S LOG — and every request writes ONE line; the answer leaves untouched.
  async fetch(request: Request, env: Env): Promise<Response> {
    const debut = Date.now();
    const { route, ids } = routeDe(new URL(request.url).pathname);
    const method = METHODES.has(request.method) ? request.method : 'OTHER';
    let res: Response;
    let restauration: VuRemise | undefined;
    try {
      const brut = await repondre(request, env);
      restauration = VUE_RESTAURATION.get(brut) ?? VUE_REMISE.get(brut);
      res = sansCacheParDefaut(origineAccordee(request, brut));
    } catch (e) {
      // Said once, then thrown on unchanged: the caller gets the runtime's own answer.
      createLogger({ service: SERVICE_NAME, correlationId: correlationIdFrom(request) }).error('request', {
        route,
        method,
        status: 500,
        durationMs: Date.now() - debut,
        ...ids,
        error: nomErreur(e),
      });
      throw e;
    }
    // The chain the answer carries (health mints one when none came in), else the caller's.
    const correlationId = (res.headers.get(CORRELATION_HEADER) ?? correlationIdFrom(request)).slice(0, CORRELATION_ID_MAX);
    const niveau = res.status >= 500 ? 'error' : STATUTS_AVERTIS.has(res.status) ? 'warn' : 'info';
    createLogger({ service: SERVICE_NAME, correlationId })[niveau]('request', {
      route,
      method,
      status: res.status,
      durationMs: Date.now() - debut,
      ...ids,
      ...restauration,
    });
    return res;
  },
};

// The Worker's routes, unchanged; kept at their former indentation so the
// move into this function is the only change to them.
async function repondre(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // ═══ RESTAURATION-1 — NO ROAD FROM OUTSIDE TO THE OBJECTS' REWIND ═══
    // Every object answers `/__restauration/*` before its own routes, and only
    // the door below builds those paths. So a path that holds the prefix
    // anywhere, as sent or with each segment decoded once, is 404 here, before
    // every ceiling, key and route: no pass-through, today's or a later one,
    // can carry it in.
    if (cheminRestauration(pathname)) return Response.json({ ok: false, raison: 'introuvable' }, { status: 404 });
    // REMISE-A-ZERO — the same for the fresh start's object side.
    if (cheminRemise(pathname)) return Response.json({ ok: false, raison: 'introuvable' }, { status: 404 });

    // ═══ LIMITE-ANONYME-1 — THE ANONYMOUS CREATE DOORS SHARE ONE CEILING ═══
    // A new quote, a new order and a new liste are the buyer's anonymous
    // CREATE doors (the reserve, the door charge and every liste edit need an
    // existing object; every read is uncounted). Asked here, BEFORE the body
    // is read: a refused flood must not cost us a 2 MiB read per ask, and the
    // ceiling needs only the address and the path. The preflight is never
    // refused (OPTIONS is not a POST). Past the ceiling the answer is a named
    // 429 the browser can read, and « Rien n'a été payé » stays true. The
    // reseller's signup and login doors have budgets of their OWN, just below
    // (LIMITE-REVENDEUSE-1): a reseller must never be refused because buyers
    // in her neighbourhood are ordering. The numbers and the fail-open law are
    // in src/limite.ts and wrangler.toml.
    if (
      request.method === 'POST' &&
      (pathname === '/checkout/quote' || pathname === '/checkout/order' || pathname === '/checkout/group' || pathname === '/listes') &&
      !(await admis(env.LIMITE_CREATIONS, request))
    ) {
      return withReadCors(refusLimite());
    }

    // ═══ VITRINE-VRAIE-1 — THE PUBLIC READS HAVE A CEILING TOO (§4.1) ═══
    // « La résolution est côté serveur et limitée en débit. » A boutique read
    // answers her name, quartier, WhatsApp and priced catalogue for a short
    // code anyone can guess (PRENOM-NNNN), so a per-address ceiling stands in
    // front of `/s/*` and the liste read. Generous — a big shop is read in
    // pages and carriers put a neighbourhood behind one address — and it fails
    // OPEN like every limiter here. The buyer site reads the 429 as « la
    // boutique ne répond pas », with « Réessayer ».
    if (
      request.method === 'GET' &&
      (pathname.startsWith('/s/') || pathname.startsWith('/listes/')) &&
      !(await admis(env.LIMITE_LECTURES, request))
    ) {
      return withReadCors(refusLimite());
    }

    // ═══ LIMITE-REVENDEUSE-1 — THE RESELLER'S TWO ANONYMOUS DOORS, EACH ITS OWN BUDGET ═══
    // Signup and login answer a stranger by design. They share neither the
    // buyer's budget nor each other's: a signup creates an account and spends
    // one of 10 000 ids, a login is one derivation and one guess — different
    // costs, different floods. The book behind the login door still counts
    // refusals per EMAIL (SESSION-VIE-1); this is the per-ADDRESS ceiling the
    // book cannot see, asked before the body is read. The refusal wears the
    // doors' own shape (`{ ok, reason }`), which the app already reads as
    // « attendez ». The PBKDF2 probe on /health spends the LOGIN budget: it
    // costs exactly what a login costs (one derivation) and must not be a
    // free way to burn it. An IPv6 caller is one /48 at these three doors.
    if (request.method === 'POST' && pathname === '/reseller/signup' && !(await admis(env.LIMITE_INSCRIPTIONS, request, GROUPES_COMPTE_REVENDEUSE))) {
      return withResellerCors(refusLimiteCompte());
    }
    if (request.method === 'POST' && pathname === '/reseller/login' && !(await admis(env.LIMITE_CONNEXIONS, request, GROUPES_COMPTE_REVENDEUSE))) {
      return withResellerCors(refusLimiteCompte());
    }
    if (request.method === 'GET' && pathname === '/health' && url.searchParams.get('pbkdf2') === '1' && !(await admis(env.LIMITE_CONNEXIONS, request, GROUPES_COMPTE_REVENDEUSE))) {
      return withReadCors(refusLimite());
    }
    // COMPTE-CLIENTE — the buyer's two anonymous account doors, each its OWN
    // budget: a neighbourhood signing up must never refuse a reseller's login,
    // nor a buyer's order. The book behind the login door adds its per-PHONE
    // count; this is the per-ADDRESS ceiling it cannot see.
    if (request.method === 'POST' && pathname === '/buyer/signup' && !(await admis(env.LIMITE_INSCRIPTIONS_CLIENTES, request))) {
      return withReadCors(refusLimiteCompte());
    }
    if (request.method === 'POST' && (pathname === '/buyer/login' || pathname === '/buyer/recover') && !(await admis(env.LIMITE_CONNEXIONS_CLIENTES, request))) {
      return withReadCors(refusLimiteCompte());
    }
    // COMPTES-PORTE-1 — the doors that carry a SESSION. Each one hands the
    // bearer to the accounts book before it is judged, so a made-up bearer
    // costs the book a read; one per-address budget per family stands in
    // front, asked here, before the body is read and before the book is
    // asked. The guarded writes and reads that present an `SPS-` session share
    // the reseller's budget at the gate below. Login, signup and recovery keep
    // their own budgets above.
    if (
      ((request.method === 'POST' &&
        (pathname === '/reseller/session' || pathname === '/reseller/admission' || pathname === '/reseller/profile' ||
          pathname === '/reseller/logout' || /^\/reseller\/ventes\/[^/]+\/contester$/.test(pathname))) ||
        (request.method === 'GET' && pathname === '/reseller/ventes')) &&
      !(await admis(env.LIMITE_SESSIONS, request))
    ) {
      return withResellerCors(refusLimiteCompte());
    }
    if (
      request.method === 'POST' &&
      (pathname === '/buyer/profile' || pathname === '/buyer/logout' || pathname === '/buyer/orders' || pathname === '/buyer/articles' || pathname === '/buyer/delete') &&
      !(await admis(env.LIMITE_SESSIONS_CLIENTES, request))
    ) {
      return withReadCors(refusLimiteCompte());
    }

    // CORPS-BORNE (AUDIT-SHOP-2 F-06) — bounded before anything reads it.
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS' && request.body !== null) {
      const borne = await bornerCorps(request, corpsMaxPour(pathname));
      if (borne instanceof Response) return borne;
      request = borne;
    }

    // RESTAURATION-1 — the rewind door: its own one-run key, never a session.
    if (pathname === '/ops/restauration') return porteRestauration(request, env);
    // REMISE-A-ZERO — the fresh-start door: its own one-run key, never a session.
    if (pathname === '/ops/remise-a-zero') return porteRemiseAZero(request, env);

    // ═══ TUILES-PROXY (AUDIT-SHOP-2 F-24) — THE BUYER'S MAP TILES, PUBLIC AND READ-ONLY ═══
    // Above every gate on purpose: a buyer holds no key. The route matches its
    // own exact path rule inside (z13 to z19 — the buyer map and the founder
    // console — in-range integers,
    // GET/HEAD) and asks the tile host as THIS Worker — nothing of her request
    // rides upstream, and the copy stays at the edge (src/tuiles.ts has the why).
    if (pathname.startsWith('/tiles/')) {
      // The global `fetch` must be CALLED as the global's own method: handed
      // over as a bare property it runs with the wrong `this` and workerd
      // refuses it as an illegal invocation — which the road would turn into
      // a 502 for every tile. The seam test caught exactly that; the arrow
      // keeps the call on the global.
      // LIMITE-ANONYME-1 — the ceiling is asked BEFORE the cache: every ask
      // spends the budget, a hit no less than a miss.
      if (!(await admis(env.LIMITE_TUILES, request))) return refusLimite();
      return servirTuile(request, { fetch: (entree, init) => fetch(entree, init), cache: caches.default });
    }

    // ═══ SP3.2a — THE CHECKOUT SURFACE IS PUBLIC, BY DESIGN AND BY NECESSITY ═══
    //
    // A BUYER HOLDS NO KEY AND MUST NEVER NEED ONE. The shared write secret is
    // inlined in the RESELLER app bundle (SERVICE-WRITE-AUTH-1); shipping it to
    // every browser that opens a boutique link would publish it outright. So
    // these routes are declared here, ABOVE the write gate, and they are
    // the only writes on this Worker that answer without a credential.
    //
    // WHAT THAT DOES **NOT** OPEN, stated precisely because an exemption is a
    // hole until proven otherwise:
    //   · THE FIVE ROUTES ARE MATCHED EXACTLY (SP3.3a added the two order ones)
    //     — two `===` and three anchored
    //     regexes that admit a single path segment. `/checkout/anything-else`,
    //     and every other method on these paths, falls through to the gate below
    //     and is refused 401 exactly as before. (Prefix matching is how an auth
    //     check failed open on boutik's side; the `===` idiom is used here for
    //     the same reason it is used for `/supply-projections`.)
    //   · NO AMOUNT CAN ARRIVE. `QuoteRequest` has no money field to land in and
    //     the router refuses unknown keys outright, so the most valuable thing
    //     an anonymous caller could try to say — a price — is unsayable.
    //   · NO ECONOMICS CAN LEAVE. Every response is `toBuyerQuoteView`,
    //     `toBuyerOrderView` or a named refusal; the supplier's base, the
    //     commission, both nets, the payment attempt ids and the provider's
    //     collect references stay inside the Worker.
    //   · IT WRITES NOTHING SOMEONE ELSE OWNS. A quote is a new object under a
    //     server-minted id; an order is a new object under an id derived from
    //     that quote's; no storefront, listing, media object or event is touched.
    //   · IT CANNOT DECLARE MONEY RECEIVED. `POST /checkout/order` initiates a
    //     charge and nothing more; the only route that can move an order to
    //     `paid` is the secret-gated webhook below, and even it is validated to
    //     the franc against the immutable Quote by the frozen vault.
    // KNOWN AND ACCEPTED RESIDUE (journalled): an open POST lets an anonymous
    // caller create quote objects at will. They are per-request-key, expire in
    // 15 minutes, and hold no money. LIMITE-ANONYME-1 put a per-address
    // ceiling in front of this door (asked at the top of this handler, before
    // the body is read) — it bounds the WORK one address can make us do, not
    // the request count the Free plan meters, which only a paid plan or a
    // zone-level rule bounds; that half stays on the real-money gate's list.
    const isCheckoutQuote = pathname === '/checkout/quote';
    const isCheckoutQuoteById = /^\/checkout\/quote\/[^/]+$/.test(pathname);
    const isCheckoutReserve = /^\/checkout\/quote\/[^/]+\/reserve$/.test(pathname);
    // SP3.3a — the ORDER surface. Public for the SAME reason and on the SAME
    // terms: a buyer holds no key, no amount can arrive (the body is a
    // three-key allowlist with no money field), and no economics can leave (the
    // OrderDO projects inside itself, so the Quote never crosses to the router).
    // The WEBHOOK is deliberately NOT here — it is secret-gated below.
    const isOrderCreate = pathname === '/checkout/order';
    const isOrderById = /^\/checkout\/order\/[^/]+$/.test(pathname);
    /**
     * SP4.2a-bis — the buyer asking for the product leg to be collected at her
     * door. PUBLIC on the SAME terms as order creation: no key exists for her to
     * hold, no amount can arrive (a two-key allowlist with no money field), no
     * economics can leave, and her claim is the `holderRef` that took the hold.
     *
     * IT CANNOT DECLARE THAT MONEY ARRIVED — that is the webhook, on the other
     * side of the secret. This route only asks a provider to collect.
     */
    const isOrderDoorCharge = /^\/checkout\/order\/[^/]+\/door-charge$/.test(pathname);
    /**
     * VRAI-SUIVI — the buyer's remise read. PUBLIC PATH on the same terms as
     * the order read (she holds no service key), but the ANSWER is gated
     * inside the object on the order's own buyer token AND Séra's arrival
     * fact, with one constant-shape 404 for every refusal. No amount can
     * arrive (GET, no body) and none can leave (the 200 carries the six-digit
     * code and nothing else). Matched exactly, like its five neighbours.
     */
    const isOrderRemise = /^\/checkout\/order\/[^/]+\/remise$/.test(pathname);
    /**
     * LISTE-MERCI — the purchaser's notify read, PUBLIC on the remise route's
     * exact terms (public path, private answer: buyer-token-gated inside the
     * object, one uniform 404 for every refusal). GET, no body, and the 200
     * carries a first name + wa.me digits and nothing else.
     */
    const isOrderListeMerci = /^\/checkout\/order\/[^/]+\/liste-merci$/.test(pathname);
    /** AUDIT-4 A-04 — the gift link's read: the delivery steps, no amount (order-do.ts). */
    const isOrderSuivi = /^\/checkout\/order\/[^/]+\/suivi$/.test(pathname);
    const isPublicQuote =
      (request.method === 'POST' && (isCheckoutQuote || isCheckoutReserve)) ||
      (request.method === 'GET' && isCheckoutQuoteById);
    const isPublicOrder =
      (request.method === 'POST' && (isOrderCreate || isOrderDoorCharge)) ||
      (request.method === 'GET' && (isOrderById || isOrderRemise || isOrderListeMerci || isOrderSuivi));
    if (
      request.method === 'OPTIONS' &&
      (isCheckoutQuote || isCheckoutQuoteById || isCheckoutReserve || isOrderCreate || isOrderById ||
        isOrderDoorCharge || isOrderRemise || isOrderListeMerci || isOrderSuivi)
    ) {
      return checkoutPreflight();
    }
    if (isPublicQuote) {
      /**
       * SP3.3a — THE RESERVATION RECEIPT IS MIRRORED HERE, at the composition
       * root, for the same reason the cross-aggregate `curatedItems` write below
       * lives here: it spans two aggregates and belongs where both bindings do.
       *
       * WHY IT MUST EXIST AT ALL: `CheckoutDO` owns the reservation and exposes
       * exactly one reservation route — `reserve` — which CREATES a hold when
       * nobody holds one. So there is no way to ASK who holds a quote without
       * also taking the hold, and an order path that took a hold in order to
       * check one would let a caller who never reserved order on the second try.
       * The hold is therefore COPIED into the order's own object at the moment
       * the vault decides it, where `decideCreateOrder` reads it in a
       * single-object read.
       *
       * IT CANNOT WIDEN ANYTHING: the copy is written only when the vault
       * answered 200, it never moves backwards in time (the OrderDO refuses an
       * earlier `expiresAt`), and a copy that is lost or stale fails CLOSED —
       * the order refuses `quote_not_reserved` or `reservation_expired`, and the
       * buyer's next (idempotent) reserve writes it again. The buyer's own
       * reserve response is untouched by it, byte for byte.
       */
      const mirrorSource =
        isCheckoutReserve && request.method === 'POST' ? request.clone() : undefined;
      /**
       * ═══ LISTE-ADRESSE-1 — A GIFT'S QUOTE NAMES THE LISTE, NEVER THE
       *     DESTINATION (founder order, 2026-08-27) ═══
       *
       * A quote body carrying `listeRef` is priced FOR THE CREATOR'S STORED
       * ZONE, resolved HERE (the one layer holding the WISHLIST binding) and
       * forwarded to the vault as an ordinary zoneTo — the money-path
       * validator underneath does not change at all. The laws:
       *  · `zoneTo` alongside `listeRef` is refused BY NAME — one source of
       *    truth for the destination, never two that could disagree;
       *  · a liste without a stored address answers `liste_sans_adresse`
       *    (the honest client never asks — the public boolean said no);
       *  · the friend's answer carries the FEE and never the zone: the vault
       *    echoes no destination on the buyer wire.
       * The order door completes the pair: it re-reads the liste and refuses
       * any quote whose stored zoneTo disagrees with hers, so a hand-crafted
       * quote priced elsewhere can never carry her delivery.
       */
      let quoteRequest = request;
      /** The list a gift price is asked on — its own request-key space in the vault. */
      let listePrix: string | undefined;
      if (isCheckoutQuote && request.method === 'POST') {
        const peeked = (await request.clone().json().catch(() => null)) as Record<string, unknown> | null;
        if (peeked !== null && typeof peeked === 'object' && !Array.isArray(peeked) && peeked['listeRef'] !== undefined) {
          if (typeof peeked['listeRef'] !== 'string' || !LISTE_REF.test(peeked['listeRef'])) {
            return withReadCors(Response.json({ ok: false, reason: 'bad_field', field: 'listeRef' }, { status: 400 }));
          }
          if (peeked['zoneTo'] !== undefined) {
            return withReadCors(Response.json({ ok: false, reason: 'bad_field', field: 'zoneTo' }, { status: 400 }));
          }
          if (env.WISHLIST === undefined) {
            return withReadCors(Response.json({ ok: false, reason: 'listes_indisponibles' }, { status: 503 }));
          }
          const lu = await env.WISHLIST.get(env.WISHLIST.idFromName(`liste:${peeked['listeRef']}`)).fetch(
            new Request('https://do/entry/livraison'),
          );
          const livre =
            lu.status === 200
              ? ((await lu.json().catch(() => null)) as { livraison?: { zone?: unknown }; slug?: unknown; pids?: unknown; offerts?: unknown } | null)
              : null;
          const zone = livre?.livraison?.zone;
          if (typeof zone !== 'string' || zone === '') {
            return withReadCors(Response.json({ ok: false, reason: 'liste_sans_adresse' }, { status: 422 }));
          }
          // VITRINE-VRAIE-1 — a liste is HER wishes in ONE boutique: priced to
          // her address only on that boutique, and only for an article she
          // listed. Another seller's page holding her link is refused by name
          // (SP-I05: a buyer one reseller brought is never walked to another).
          const pidsListe = Array.isArray(livre?.pids) ? (livre!.pids as unknown[]) : [];
          if (livre?.slug !== peeked['slug'] || !pidsListe.includes(peeked['pid'])) {
            return withReadCors(Response.json({ ok: false, reason: 'liste_hors_boutique' }, { status: 409 }));
          }
          // A wish a friend already paid for is not priced again.
          if (Array.isArray(livre?.offerts) && (livre!.offerts as unknown[]).includes(peeked['pid'])) {
            return withReadCors(Response.json({ ok: false, reason: 'liste_deja_offert' }, { status: 409 }));
          }
          const { listeRef: _retire, ...reste } = peeked;
          quoteRequest = new Request(request, { body: JSON.stringify({ ...reste, zoneTo: zone }) });
          listePrix = peeked['listeRef'] as string;
        }
      }
      // CORS through the SAME exact-origin helper the buyer read routes use —
      // the PWA is served cross-origin from GitHub Pages, so without it the
      // browser blocks the 200 it just received.
      const answered = await checkoutRouter.fetch(quoteRequest, {
        CHECKOUT: env.CHECKOUT,
        // The same namespace→fetcher shim the service env uses, so the
        // checkout router depends on neither DO namespace directly and this
        // composition root stays the one place that holds all three.
        STOREFRONT_DO: { fetch: (req: Request): Promise<Response> => sfRouter.fetch(req, env) },
        LISTING_DO: { fetch: (req: Request): Promise<Response> => lstRouter.fetch(req, env) },
        // SELLER-TIER-WIRE-1 — the §6.1 gate's two facts (`sellerTier`,
        // `category`) are read from the supply projection, SERVER-SIDE, and no
        // longer accepted from the buyer's body. The SAME resolver the read
        // routes use (`src/index.ts`), so there is one supply seam in this
        // Worker and not two: `OFFER` bound ⇒ the real client, absent ⇒
        // `AbsentSupplySource`, and the certified mock is reachable from
        // neither.
        SUPPLY: resolveSupplySource(env),
        // COLIS-FOURNISSEUR-1 — Boutik+'s grouping door, over the supply
        // read's own binding and credential: absent ⇒ every article alone.
        COLIS: resolveColisGrouping(env),
        // PAUSE-VENTE-1 — the access port (the accounts book's `/state-of`),
        // handed in only when the book is bound: a paused owner's shop mints
        // no quote. Same explicit-grant law as its neighbours; absent, the
        // door issues as before (fail-open on the binding, as on a hiccup).
        // Bounded by the buyer-path read's ceiling: a busy book is a hiccup.
        ...(env.COMPTES !== undefined
          ? { ACCES: { enPause: (resellerId: string): Promise<boolean> => compteEnPause(env, resellerId, AbortSignal.timeout(SUPPLY_READ_TIMEOUT_MS)) } }
          : {}),
        ...(listePrix !== undefined ? { LISTE: listePrix } : {}),
      });
      if (mirrorSource !== undefined && answered.status === 200) {
        await mirrorReservationReceipt(env, pathname, mirrorSource, answered.clone());
      }
      return withReadCors(answered);
    }
    if (isPublicOrder) {
      // BC-1a — the dispatch index learns about the order the moment its
      // create answers 200 (first of the TWO best-effort registration
      // moments; the webhook below is the second).
      const createSource =
        isOrderCreate && request.method === 'POST' ? request.clone() : undefined;
      const answered = await orderRouter.fetch(request, {
        ORDER: env.ORDER,
        CHECKOUT: env.CHECKOUT,
        // SP6.3 — the §6.4 ladder book, NAMED EXPLICITLY like its two
        // neighbours. This composition root hands each router the exact
        // bindings it may reach rather than the whole env, so a capability
        // a route was not given is one it cannot use by accident. Adding
        // the ladder here is what makes the buyer rung readable at order
        // create; forgetting it fails CLOSED (the door refuses), which is
        // how this omission was found.
        LADDER: env.LADDER,
        // REPERE-AUDIO-REEL — the media door, for the buyer's voice note at
        // create. Same explicit-grant law; forgetting it fails SOFT by
        // design (the note is `perdue`, the sale never blocks).
        ...(env.MEDIA !== undefined ? { MEDIA: env.MEDIA } : {}),
        // LISTE-ADRESSE — the liste book, for the gift order's background
        // contact attach and the zone-coherence check. Same explicit-grant
        // law; forgetting it would fail SOFT here (no attach) but the quote
        // road above is gated on the same binding, so no address-priced
        // quote could exist for this door to mismatch.
        ...(env.WISHLIST !== undefined ? { WISHLIST: env.WISHLIST } : {}),
      });
      if (createSource !== undefined && answered.status === 200) {
        await mirrorDispatchRow(env, createSource);
      }
      return withReadCors(answered);
    }

    /**
     * ═══ PAYER-TOUT-1 — THE GROUPED PAYMENT'S THREE DOORS (founder ruling
     *     2026-09-22, « 1 then 2 ») ═══
     *
     * PUBLIC on the order doors' EXACT terms, and matched exactly like them:
     * two `===` and one anchored single-segment regex. What that does NOT open:
     *   · NO AMOUNT CAN ARRIVE — both bodies are allowlists with no money
     *     field; the total is the server's sum of each quote's own figure.
     *   · NO ECONOMICS CAN LEAVE — the price answer is four totals of figures
     *     each article's quote view already shows her; the pay and read
     *     answers are each order's own projection, built inside the order.
     *   · THE READ IS HERS ALONE (PANIER-PRIVE-1) — it answers only one of
     *     the payment's own orders' buyer tokens, on her order view's terms,
     *     and a 200 leaves stamped `private, no-store` (payment-group-do.ts).
     *   · IT CANNOT DECLARE MONEY RECEIVED — it asks the provider for one
     *     collection; only the secret-gated webhook confirms, and every order
     *     judges that confirmation in the vault against its own records.
     * The pay door shares the anonymous create ceiling (above) and the voice
     * note's body cap; a read never spends either.
     */
    const isGroupPay = pathname === '/checkout/group';
    const isGroupPrice = pathname === '/checkout/group/price';
    const isGroupById = /^\/checkout\/group\/[^/]+$/.test(pathname) && !isGroupPrice;
    // COLIS-FOURNISSEUR-1 — the package's one door payment, on the single
    // door's terms (public, an allowlist of ids, no amount in or out).
    const isGroupPorte = /^\/checkout\/group\/[^/]+\/porte$/.test(pathname);
    if (request.method === 'OPTIONS' && (isGroupPay || isGroupPrice || isGroupById || isGroupPorte)) {
      return checkoutPreflight();
    }
    if (
      (request.method === 'POST' && (isGroupPay || isGroupPrice || isGroupPorte)) ||
      (request.method === 'GET' && isGroupById)
    ) {
      if (env.PAYMENT_GROUP === undefined) {
        return withReadCors(Response.json({ error: 'paiement_groupe_indisponible' }, { status: 503 }));
      }
      const answered = await groupRouter.fetch(request, {
        CHECKOUT: env.CHECKOUT,
        PAYMENT_GROUP: env.PAYMENT_GROUP,
        LADDER: env.LADDER,
      });
      // BC-1a — every order the payment created enters the dispatch index at
      // this same moment, like a single order at its create.
      if (isGroupPay && answered.status === 200) {
        const body = (await answered.clone().json().catch(() => null)) as { articles?: { orderId?: unknown }[] } | null;
        await mirrorDispatchRows(env, (body?.articles ?? []).map((a) => a.orderId));
      }
      return withReadCors(answered);
    }

    /**
     * ═══ LISTE-ENVIES-1 — THE WISHLIST DOORS (founder order, 2026-08-25) ═══
     *
     * PUBLIC on the checkout surface's EXACT terms: a buyer holds no key and
     * must never need one to make or open a wish list. What that does NOT
     * open, stated like its neighbours because an exemption is a hole until
     * proven otherwise:
     *   · MATCHED EXACTLY — one `===`, one anchored single-segment regex,
     *     and one anchored two-segment action regex whose second segment is a
     *     LITERAL ALTERNATION (`fermer|cadeaux` — LISTE-CADEAUX); every other
     *     method and every other `/listes/...` shape answers the namespace's
     *     own LOCAL 404 right below (DURCISSEMENT-SERVICE-1, F-27) — never
     *     the write gate, never the shared handler that logs the path.
     *   · THE CADEAUX DOOR SERVES THE CREATOR ONLY — the edit key is the
     *     credential (hash-compared inside the object, wrong key ≡ absent
     *     liste), and what leaves per gift is the pid, the journey facts the
     *     public ?cadeau view already serves, and the remise code under the
     *     remise door's own reveal conditions (decided inside the OrderDO).
     *     No orderId, no amount, no contact crosses out.
     *   · NO AMOUNT CAN ARRIVE — the create/update bodies are exact-key
     *     allowlists (`wishlist-core`) with no money field, and the pids must
     *     already be ON the boutique (checked against `curatedItems` below),
     *     so a caller cannot even name a product the shop does not sell.
     *   · NO ECONOMICS CAN LEAVE — the only answer shape is `projectListe`:
     *     nom, slug, pids, and « offert » as a bare boolean. No price, no
     *     supplier, no orderId crosses out.
     *   · IT CANNOT DECLARE ANYTHING PAID — « offert » is written only by the
     *     OrderDO's outbox at the provider-confirmed transition; the DO route
     *     that writes it (/entry/offert) is mapped to no public path at all.
     *   · WRITES ARE TOKEN-SCOPED — a liste is reachable only by its own
     *     192-bit server-minted token, and editing needs the edit key, which
     *     is hash-compared inside the object (absent liste and wrong key are
     *     one uniform 404 — no oracle).
     * KNOWN AND ACCEPTED RESIDUE (journalled — the THIRD named admission of
     * this class, after the open quote POST and the signup POST): an open
     * POST lets an anonymous caller create liste objects at will. They hold
     * no money and no personal data beyond a first name. LIMITE-ANONYME-1
     * bounds this door with the buyer's create ceiling (asked at the top of
     * this handler, before the body — and this door's body may carry a voice
     * note, so the read it spares is the largest on the Worker); the request
     * COUNT the Free plan meters stays unbounded, as on the quote door.
     */
    const isListeCreate = pathname === '/listes';
    const isListeByToken = /^\/listes\/[^/]+$/.test(pathname);
    // LISTE-CADEAUX — the creator's two edit-key doors: close the liste,
    // read her gifts. POST because the key rides the BODY, never a URL.
    const listeAction = /^\/listes\/([^/]+)\/(fermer|cadeaux)$/.exec(pathname);
    if (request.method === 'OPTIONS' && (isListeCreate || isListeByToken || listeAction !== null)) {
      // The checkout preflight, verbatim: same exact origin, and these doors
      // need the same POST + Content-Type grant the order routes needed.
      return checkoutPreflight();
    }
    if (
      (request.method === 'POST' && isListeCreate) ||
      ((request.method === 'GET' || request.method === 'POST') && isListeByToken) ||
      (request.method === 'POST' && listeAction !== null)
    ) {
      if (env.WISHLIST === undefined) {
        return withReadCors(Response.json({ ok: false, reason: 'listes_indisponibles' }, { status: 503 }));
      }
      const wishlist = env.WISHLIST;
      const listeStub = (token: string): DurableObjectStub => wishlist.get(wishlist.idFromName(`liste:${token}`));
      const neverCache = (res: Response): Response => {
        const out = new Response(res.body, res);
        out.headers.set('Cache-Control', 'private, no-store');
        return withReadCors(out);
      };
      if (isListeCreate) {
        const body = (await request.json().catch(() => null)) as unknown;
        // LISTE-VOIX — THE PUBLIC WIRE NEVER NAMES A REF (the
        // readBuyerContactWire law, applied to this door): a caller who could
        // send `audioRef` could attach a stranger's note to their deliveries.
        // The shared validator accepts the stored form because the DO
        // re-validates this root's OWN composed payload — so the refusal
        // lives HERE, at the one public door, by name.
        const livraisonBrute = (body as { livraison?: { audioRef?: unknown } } | null)?.livraison;
        if (livraisonBrute !== null && typeof livraisonBrute === 'object' && livraisonBrute.audioRef !== undefined) {
          return neverCache(Response.json({ ok: false, reason: 'bad_field', field: 'livraison' }, { status: 400 }));
        }
        const asked = validateListeCreate(body);
        if (!asked.ok) {
          return neverCache(
            Response.json(
              { ok: false, reason: asked.error, ...(asked.field !== undefined ? { field: asked.field } : {}) },
              { status: 400 },
            ),
          );
        }
        // THE BOUTIQUE IS RESOLVED THROUGH ITS OWN SLUG ROAD — the same
        // pointer→entry read `GET /s/{slug}` uses, so an unknown slug is the
        // same honest not-found. The pids must be a SUBSET of her curatedItems:
        // a liste can only ever wish for what the shop actually sells.
        const sfRes = await sfRouter.fetch(new Request(`https://svc/s/${encodeURIComponent(asked.value.slug)}`), env);
        if (sfRes.status !== 200) {
          return neverCache(Response.json({ ok: false, reason: 'boutique_inconnue' }, { status: 404 }));
        }
        // The DO road answers the storefront FLAT (`/entry` returns
        // `entry.storefront`), so membership reads at the top level.
        const entry = (await sfRes.json().catch(() => null)) as { curatedItems?: unknown; discoverable?: unknown } | null;
        // EN-LIGNE-1 (canon 3.27.0 §4.1) — a boutique not en ligne takes no
        // liste, refused BEFORE membership so the answer never says what a
        // closed shop holds.
        if (entry?.discoverable === false) {
          return neverCache(Response.json({ ok: false, reason: 'boutique_hors_ligne' }, { status: 422 }));
        }
        const curated = entry?.curatedItems;
        const curatedSet = new Set(Array.isArray(curated) ? (curated as string[]) : []);
        for (const pid of asked.value.pids) {
          if (!curatedSet.has(pid)) {
            return neverCache(Response.json({ ok: false, reason: 'produit_hors_boutique', field: pid }, { status: 422 }));
          }
        }
        /**
         * LISTE-VOIX — HER NOTE BECOMES A REF BEFORE THE LISTE IS BORN (the
         * order road's REPERE-AUDIO-REEL discipline, verbatim): this Worker
         * hands the bytes to the media door with ITS OWN write key, and only
         * the minted opaque ref is stored — a Durable Object value never
         * carries a megabyte of base64, and the write key never rides in any
         * public bundle. BEST-EFFORT BY RULING: a refusing media backend must
         * never block her liste — the typed repère and the address stand —
         * but the loss is NAMED on the response (`noteVocale: 'perdue'`),
         * never silent.
         */
        let noteVocale: 'gardee' | 'perdue' | undefined;
        let livraisonFinale = asked.value.livraison;
        if (asked.value.audioB64 !== undefined && livraisonFinale !== undefined) {
          const ref = await televerserNoteVocale(env, asked.value.audioB64);
          if (ref !== null) {
            livraisonFinale = { ...livraisonFinale, audioRef: ref };
            noteVocale = 'gardee';
          } else {
            noteVocale = 'perdue';
          }
        }
        const token = mintListeToken();
        const editCle = mintListeToken();
        const created = await listeStub(token).fetch(
          new Request('https://do/entry/create', {
            method: 'POST',
            // Composed EXPLICITLY, never a spread of the command: the bytes
            // (`audioB64`) stop HERE — only the stored form crosses to the DO.
            body: JSON.stringify({
              liste: {
                slug: asked.value.slug,
                nom: asked.value.nom,
                pids: asked.value.pids,
                ...(asked.value.telephone !== undefined ? { telephone: asked.value.telephone } : {}),
                ...(livraisonFinale !== undefined ? { livraison: livraisonFinale } : {}),
              },
              editCle,
            }),
          }),
        );
        const decided = (await created.json().catch(() => null)) as { ok?: boolean; liste?: unknown } | null;
        if (decided?.ok !== true || decided.liste === undefined) {
          // The only refusal a validated create can meet is a token-name
          // collision — not a real event at 192 bits, so it is answered as
          // the retryable unavailability it would be.
          return neverCache(Response.json({ ok: false, reason: 'listes_indisponibles' }, { status: 503 }));
        }
        // THE EDIT KEY LEAVES EXACTLY ONCE, here, never-cache — the buyer-ref
        // create-only discipline. The share token is the link; the edit key
        // stays on the creator's own phone. `noteVocale` is the same
        // create-only fact the order road serves: what became of her note.
        return neverCache(
          Response.json({ ok: true, token, editCle, liste: decided.liste, ...(noteVocale !== undefined ? { noteVocale } : {}) }),
        );
      }
      // LISTE-CADEAUX — the creator's action doors. The malformed-token law
      // is the by-token read's, verbatim; the BODY crosses to the object
      // VERBATIM (the update door's discipline — the object's own validation
      // refuses, never this layer).
      if (listeAction !== null) {
        const actionToken = decodeOrderId(listeAction[1]!);
        if (actionToken === undefined || !LISTE_TOKEN.test(actionToken)) {
          return neverCache(Response.json({ ok: false, reason: 'not_found' }, { status: 404 }));
        }
        const actionBody = await request.text();
        if (listeAction[2] === 'fermer') {
          // « remove all his items to terminate the wishlist » — the object
          // deletes everything or refuses uniformly; nothing to add here.
          return neverCache(
            await listeStub(actionToken).fetch(
              new Request('https://do/entry/delete', { method: 'POST', body: actionBody }),
            ),
          );
        }
        // cadeaux — the object hash-checks her key and names the gift orders;
        // THEN this root (the one layer holding both namespaces) asks each
        // order for its journey and, when the OrderDO's own remise conditions
        // say so, the code. ≤20 by the liste's own ceiling. A gift whose
        // order cannot answer degrades to its pid alone — the sheet says
        // « suivi indisponible », never a dead screen.
        const decided = await listeStub(actionToken).fetch(
          new Request('https://do/entry/cadeaux', { method: 'POST', body: actionBody }),
        );
        if (!decided.ok) return neverCache(decided);
        const lu = (await decided.json().catch(() => null)) as
          | { ok?: boolean; nom?: unknown; cadeaux?: unknown }
          | null;
        if (lu?.ok !== true || typeof lu.nom !== 'string' || !Array.isArray(lu.cadeaux)) {
          return neverCache(Response.json({ ok: false, reason: 'listes_indisponibles' }, { status: 503 }));
        }
        const rows = await Promise.all(
          (lu.cadeaux as { pid?: unknown; orderId?: unknown }[]).map(async (c) => {
            const pid = typeof c?.pid === 'string' ? c.pid : undefined;
            const orderId = typeof c?.orderId === 'string' ? c.orderId : undefined;
            if (pid === undefined) return null;
            if (orderId === undefined) return { pid };
            const res = await env.ORDER.get(env.ORDER.idFromName(orderId))
              .fetch(
                new Request('https://do/entry/cadeau-liste', {
                  method: 'POST',
                  body: JSON.stringify({ listeRef: actionToken }),
                }),
              )
              .catch(() => undefined);
            const facts =
              res === undefined
                ? null
                : ((await res.json().catch(() => null)) as { ok?: boolean; suivi?: unknown; code?: unknown } | null);
            if (facts?.ok !== true || facts.suivi === undefined) return { pid };
            // The orderId NEVER rides out — the pid keys the row; the suivi
            // and code are relayed as the OrderDO allowlisted them.
            return { pid, suivi: facts.suivi, ...(typeof facts.code === 'string' ? { code: facts.code } : {}) };
          }),
        );
        return neverCache(Response.json({ ok: true, nom: lu.nom, cadeaux: rows.filter((r) => r !== null) }));
      }
      // BY TOKEN — read (friend) or update (creator). A malformed token is
      // the SAME uniform 404 an unknown one earns inside the object: the
      // charset pin refuses it before it becomes a Durable Object name.
      const rawToken = decodeOrderId(pathname.slice('/listes/'.length));
      if (rawToken === undefined || !LISTE_TOKEN.test(rawToken)) {
        return neverCache(Response.json({ ok: false, reason: 'not_found' }, { status: 404 }));
      }
      if (request.method === 'GET') {
        return neverCache(await listeStub(rawToken).fetch(new Request('https://do/entry')));
      }
      // UPDATE — the body crosses VERBATIM so the object's exact-key
      // allowlist refuses a smuggled field rather than this layer stripping
      // it (the accounts-door discipline); the edit key is hash-compared
      // inside, where absent-liste and wrong-key are one indistinguishable 404.
      const updateBody = await request.text();
      /**
       * VERIFIER (MINOR 1, handled once) — THE MEMBERSHIP LAW HOLDS FOR THE
       * LISTE'S WHOLE LIFE, not only its birth: an update's pids are checked
       * against the SAME curatedItems the create checked, through the liste's
       * own stored slug. Only a WELL-FORMED body is checked here — a malformed
       * one still crosses verbatim so the object's allowlist names the field.
       * No new oracle: the check runs before the edit-key compare, but the
       * slug it could reveal is already on the PUBLIC projection, and the
       * catalogue is the boutique's public page. A boutique that no longer
       * resolves skips the check rather than stranding her liste — nothing
       * downstream renders a pid the catalogue cannot resolve anyway.
       */
      const askedUpdate = validateListeUpdate((() => {
        try { return JSON.parse(updateBody) as unknown; } catch { return null; }
      })());
      if (askedUpdate.ok) {
        const luRes = await listeStub(rawToken).fetch(new Request('https://do/entry'));
        const lu = (await luRes.json().catch(() => null)) as { liste?: { slug?: unknown; articles?: unknown } } | null;
        const slugListe = lu?.liste?.slug;
        // A wish a friend already gave is hers whatever the shop holds now:
        // it is never checked against the catalogue and never counts toward
        // her twenty (the object decides both again, on its own record).
        const offerts = new Set(
          (Array.isArray(lu?.liste?.articles) ? (lu.liste.articles as { pid?: unknown; offert?: unknown }[]) : [])
            .filter((a) => a.offert === true && typeof a.pid === 'string')
            .map((a) => a.pid as string),
        );
        if (depassePlafond(askedUpdate.value.pids, offerts)) {
          return neverCache(Response.json({ ok: false, reason: 'trop_d_articles', field: 'pids' }, { status: 400 }));
        }
        if (typeof slugListe === 'string') {
          const sfRes = await sfRouter.fetch(new Request(`https://svc/s/${encodeURIComponent(slugListe)}`), env);
          if (sfRes.status === 200) {
            const entry = (await sfRes.json().catch(() => null)) as { curatedItems?: unknown; discoverable?: unknown } | null;
            if (entry?.discoverable === false) {
              return neverCache(Response.json({ ok: false, reason: 'boutique_hors_ligne' }, { status: 422 }));
            }
            const curatedSet = new Set(Array.isArray(entry?.curatedItems) ? (entry.curatedItems as string[]) : []);
            for (const pid of askedUpdate.value.pids) {
              if (!curatedSet.has(pid) && !offerts.has(pid)) {
                return neverCache(Response.json({ ok: false, reason: 'produit_hors_boutique', field: pid }, { status: 422 }));
              }
            }
          }
        }
      }
      return neverCache(
        await listeStub(rawToken).fetch(
          new Request('https://do/entry/update', { method: 'POST', body: updateBody }),
        ),
      );
    }
    /**
     * DURCISSEMENT-SERVICE-1 (AUDIT-SHOP-2 F-27) — A TOKEN-BEARING PATH NEVER
     * REACHES THE SHARED 404. Every other method and every other `/listes/...`
     * shape used to fall through the whole router to the shared health
     * handler, whose « route not found » line logs the PATH verbatim — a
     * 192-bit liste secret, in clear, in the Worker's log (measured: `HEAD
     * /listes/<token>`, `GET /listes/<token>/cadeaux`). The namespace answers
     * its own not-found here, in the doors' own shape, and logs nothing.
     * Oracle-free like the doors: no object is touched to answer it.
     */
    if (isListeCreate || pathname.startsWith('/listes/')) {
      const absent = Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      absent.headers.set('Cache-Control', 'private, no-store');
      return withReadCors(absent);
    }

    /**
     * ═══ RF-1a — THE RESELLER'S OWN FEED (founder order, 2026-08-02) ═══
     *
     * HER PERSONAL CODE IS THE IDENTITY, presented as Bearer and resolved
     * INSIDE the object (hash lookup — no secret ever compares against
     * attacker-controlled bytes). No body carries a resellerId anywhere in
     * this flow, so no caller can ask for a feed that is not theirs; a
     * missing or unknown code answers the SAME uniform 401.
     *
     * WHY IT CANNOT BE THE SHARED WRITE KEY: that key ships inside every
     * reseller's app bundle, so it identifies nobody — and this route
     * answers with francs. Her net plus her displayed price yields the
     * supplier's base by subtraction; a shared credential here would be the
     * `/listings*` leak with extra steps.
     *
     * The fan-out reads each order's own reseller projection, so a stale
     * state or a stale franc is unrepresentable: the index holds ids only.
     */
    /**
     * ═══ READINESS-RETURN-1c — THE RETURN LEG'S INTAKE (founder order,
     *     2026-08-02: « build the return signal ») ═══
     *
     * Boutik+ delivers `fulfillment.accepted.v1` / `fulfillment.ready.v1` here
     * at-least-once. This is the FIRST event this Worker receives rather than
     * sends, so it gets its own secret (`PROGRESS_WRITE_SECRET`) — never the
     * one this Worker uses to write INTO Boutik+.
     *
     * PARSED THROUGH THE CANON ARTIFACT ON RECEIPT, which is the whole point
     * of binding name to payload: a body carrying a supplier id, a readiness
     * challenge, a photo or a franc is refused HERE, by construction, even if
     * a future producer bug tried to send one. The refusal is a 400 and not a
     * 5xx, deliberately: a producer bug must surface as a repeating refusal in
     * both Workers' logs, while a real outage stays retryable.
     *
     * The gate runs BEFORE any dispatch, so a 401 can never become an
     * existence oracle for order ids.
     */
    if (pathname === '/fulfillment/progress') {
      if (request.method !== 'POST') return unauthorized();
      /**
       * SECTEURS-PROGRES-1 (AUDIT-SHOP-1 slice e) — WHO is writing is settled
       * FIRST (uniform 401, before any parse), and WHAT they may write is
       * enforced at each event's own dispatch: Boutik+'s credential opens the
       * preparation facts alone, Séra's the delivery marks alone. A valid
       * credential on the wrong event is a 403 BY NAME. The senders differ on
       * what they do with it — the verifier's catch: Séra's three wires judge
       * by `res.ok` alone and RETRY on their alarm, so the founder's
       * secret-swap window loses no delivery mark in either order; Boutik+'s
       * preparation wire PARKS a 403 permanently (`refused_by_consumer`,
       * one attempt, its own deliberate law). A correct swap never shows
       * Boutik+ a 403 — its credential stays valid on its own doors in both
       * worlds — but pasting the Séra value into `PROGRESS_WRITE_SECRET`
       * would silently park preparation facts: the runbook in wrangler.toml
       * names it.
       */
      const writer = await progressWriter(request, env);
      if (writer === null) return unauthorized();
      const raw: unknown = await request.json().catch(() => null);
      const accepted = FulfillmentAcceptedEventSchema.safeParse(raw);
      const ready = accepted.success ? null : FulfillmentReadyEventSchema.safeParse(raw);
      if (accepted.success || (ready !== null && ready.success)) {
        if (writer === 'sera') {
          return Response.json({ ok: false, reason: 'wrong_writer' }, { status: 403 });
        }
        const event = accepted.success ? accepted.data : ready!.data!;
        const fact = event.name === 'fulfillment.accepted.v1' ? 'accepted' : 'ready';
        return env.ORDER.get(env.ORDER.idFromName(event.payload.orderId)).fetch(
          new Request('https://do/entry/preparation', {
            method: 'POST',
            body: JSON.stringify({ fact, at: event.payload.at }),
          }),
        );
      }
      /**
       * SE-LIVE-5b — the THIRD event this door accepts: Séra's
       * `delivery.validated.v1`. The door first checks, strictly, the fields
       * the custody spine actually emits — a body carrying anything less is
       * refused 400 like every other non-canonical caller — then parses the
       * whole event with its canon shape (below). The RAW event goes to the
       * vault untouched: the spine re-parses the envelope, checks the order's
       * own correlation and absorbs redeliveries by command_id.
       */
      /**
       * STOCK-VENDU-1b — the FOURTH event this door accepts: Séra's
       * `delivery.refused.v1` (already canon; sent so Boutik+ can restock the
       * returned unit). Same strict binding-at-the-door discipline as the
       * validated signal: the order id bounded, the raw event forwarded
       * verbatim, the DO first-wins per order.
       */
      /**
       * REMBOURSEMENT-2 — Boutik+'s `fulfillment.rejected.v1`: the supplier
       * refused a paid order. Canon lists the name; its payload is the SAME
       * canon progress payload as accepted/ready — {orderId, at}, strict — so
       * it is bound here to that artifact: anything more is refused 400. Only
       * Boutik+'s credential may write it.
       */
      const rejetee = PlatformEventSchema.safeParse(raw);
      if (rejetee.success && rejetee.data.name === 'fulfillment.rejected.v1') {
        if (writer === 'sera') {
          return Response.json({ ok: false, reason: 'wrong_writer' }, { status: 403 });
        }
        const p = FulfillmentProgressPayloadSchema.safeParse(rejetee.data.payload);
        if (!p.success) return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
        return env.ORDER.get(env.ORDER.idFromName(p.data.orderId)).fetch(
          new Request('https://do/entry/fournisseur-refuse', {
            method: 'POST',
            body: JSON.stringify({ at: p.data.at }),
          }),
        );
      }
      const refusee = PlatformEventSchema.safeParse(raw);
      if (refusee.success && refusee.data.name === 'delivery.refused.v1') {
        if (writer === 'boutik') {
          return Response.json({ ok: false, reason: 'wrong_writer' }, { status: 403 });
        }
        const p = refusee.data.payload as Record<string, unknown>;
        if (typeof p['order_id'] !== 'string' || p['order_id'] === '' || p['order_id'].length > 256) {
          return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
        }
        // MESSAGES-PARTAGES (canon 3.30.0) — after the door's own refusals, the
        // event is parsed with its canon shape: one of its four forms, nothing
        // more, or 400 naming the field. A check only: what travels on is unchanged.
        const canon = DeliveryRefusedEventSchema.safeParse(raw);
        if (!canon.success) {
          return Response.json({ ok: false, reason: 'event_not_canonical', field: champRefuse(canon.error.issues) }, { status: 400 });
        }
        return env.ORDER.get(env.ORDER.idFromName(p['order_id'])).fetch(
          new Request('https://do/entry/course-refusee', {
            method: 'POST',
            body: JSON.stringify(refusee.data),
          }),
        );
      }
      /**
       * COLIS-PERDU-1 (founder ruling 2026-11-27) — Séra's `package.lost.v1`:
       * the founder declared the parcel lost while a rider held it. Canon types
       * it, so the strict canon artifact is the binding: one field more is
       * refused 400. A delivery mark, so only Séra's credential writes it. One
       * event per order the parcel carried, each to its own order object.
       */
      const perdu = PlatformEventSchema.safeParse(raw);
      if (perdu.success && perdu.data.name === 'package.lost.v1') {
        if (writer === 'boutik') {
          return Response.json({ ok: false, reason: 'wrong_writer' }, { status: 403 });
        }
        const lost = PackageLostEventSchema.safeParse(raw);
        if (!lost.success) return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
        return env.ORDER.get(env.ORDER.idFromName(lost.data.payload.orderId)).fetch(
          new Request('https://do/entry/colis-perdu', {
            method: 'POST',
            // The whole canon event rides along, for the supplier's book word for word.
            body: JSON.stringify({ at: lost.data.payload.at, event: lost.data }),
          }),
        );
      }
      const validated = PlatformEventSchema.safeParse(raw);
      if (validated.success && validated.data.name === 'delivery.validated.v1') {
        if (writer === 'boutik') {
          return Response.json({ ok: false, reason: 'wrong_writer' }, { status: 403 });
        }
        const p = validated.data.payload as Record<string, unknown>;
        if (
          typeof p['order_id'] !== 'string' ||
          p['order_id'] === '' ||
          p['order_id'].length > 256 ||
          p['result'] !== 'validated' ||
          p['settlement_eligibility'] !== true ||
          // audit G1: the signal names the SUPPLIER that gets paid. Without it
          // the spine would record a settlement obligation to an empty payee.
          // Refuse at the boundary so Séra resends with the ref.
          typeof p['supplier_ref'] !== 'string' ||
          p['supplier_ref'] === ''
        ) {
          return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
        }
        // MESSAGES-PARTAGES (canon 3.30.0) — canon now types this payload too:
        // after the field checks above, the whole event is parsed with its
        // shape, or 400 naming the field. A check only: what travels on is unchanged.
        const canon = DeliveryValidatedEventSchema.safeParse(raw);
        if (!canon.success) {
          return Response.json({ ok: false, reason: 'event_not_canonical', field: champRefuse(canon.error.issues) }, { status: 400 });
        }
        return env.ORDER.get(env.ORDER.idFromName(p['order_id'])).fetch(
          new Request('https://do/entry/eligibility', {
            method: 'POST',
            body: JSON.stringify(validated.data),
          }),
        );
      }
      return Response.json({ ok: false, reason: 'event_not_canonical' }, { status: 400 });
    }

    /**
     * ═══ VRAI-SUIVI — SÉRA'S TRANSIT MARKS (the buyer-tracking intake) ═══
     *
     * Séra tells this Worker the rider departed (`en_route`) and arrived
     * (`arrivee`), so the buyer's « Mes commandes » can say where her package
     * stands — SP6's masked relay: a stage and an instant, never a rider
     * identity and never a position. SÉRA'S OWN credential opens it
     * (SECTEURS-PROGRES-1: `SERA_PROGRESS_SECRET` once the founder mints it,
     * the legacy shared value until then — the same classifier as
     * `/fulfillment/progress`), and the gate runs BEFORE any dispatch so the
     * 401 is never an existence oracle.
     *
     * EXACT-SHAPE BODY: {orderId, stage, asOf} and nothing else — an unknown
     * field, an unknown stage or an unparseable instant refuses 400 BY NAME
     * (a producer bug must surface as a repeating refusal in both Workers'
     * logs). An order this Worker does not know is 404 and NOT a write: the
     * producer retries, exactly as the preparation intake has it.
     */
    if (pathname === '/fulfillment/transit') {
      if (request.method !== 'POST') return unauthorized();
      // SECTEURS-PROGRES-1 — this whole door is Séra's: no body inspection
      // needed to know Boutik+'s credential has no business here.
      const writer = await progressWriter(request, env);
      if (writer === null) return unauthorized();
      if (writer === 'boutik') {
        return Response.json({ ok: false, reason: 'wrong_writer' }, { status: 403 });
      }
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      for (const key of Object.keys(body)) {
        if (key !== 'orderId' && key !== 'stage' && key !== 'asOf') {
          return Response.json({ ok: false, reason: 'unknown_field', field: key }, { status: 400 });
        }
      }
      const orderId = body['orderId'];
      const stage = body['stage'];
      const asOf = body['asOf'];
      if (
        typeof orderId !== 'string' || orderId === '' || orderId.length > 256 ||
        (stage !== 'en_route' && stage !== 'arrivee') ||
        typeof asOf !== 'string' || Number.isNaN(Date.parse(asOf))
      ) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      // MESSAGES-PARTAGES (canon 3.30.0) — after the door's own bounds, the
      // canon shape: what it still refuses (an untrimmed id) is named.
      const canon = TransitMessageV1Schema.safeParse(body);
      if (!canon.success) {
        return Response.json({ ok: false, reason: 'malformed', field: champRefuse(canon.error.issues) }, { status: 400 });
      }
      return env.ORDER.get(env.ORDER.idFromName(orderId)).fetch(
        new Request('https://do/entry/transit', {
          method: 'POST',
          body: JSON.stringify({ stage, at: asOf }),
        }),
      );
    }

    /**
     * RELATED-PARTY-1 — HER appeal (§6.5 « appeal path »): one sentence on
     * one of her sales, riding her session. Active accounts only, refused by
     * name otherwise; the sentence is trimmed and bounded here (1–200
     * characters, a form field, never a document); the ORDER checks that the
     * sale is hers against the frozen quote, so no session contests
     * another's. Answers the order's own refusals (`nothing_to_contest`,
     * `already_contested`, `already_resolved`) unchanged.
     */
    {
      const lien = /^\/reseller\/ventes\/([^/]+)\/contester$/.exec(pathname);
      if (lien !== null) {
        if (request.method === 'OPTIONS') return resellerPreflight();
        if (request.method !== 'POST') return withResellerCors(unauthorized());
        const auth = request.headers.get('Authorization') ?? '';
        const bearer = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : '';
        const compte = bearer === '' ? undefined : await resoudreCompte(env, bearer);
        if (compte === undefined) return withResellerCors(unauthorized());
        if (compte.state === 'paused') {
          return withResellerCors(Response.json({ ok: false, reason: 'access_paused' }, { status: 403 }));
        }
        if (compte.state === 'pending_access') {
          return withResellerCors(Response.json({ ok: false, reason: 'access_required' }, { status: 403 }));
        }
        const body = (await request.json().catch(() => null)) as { texte?: unknown } | null;
        const texte = typeof body?.texte === 'string' ? body.texte.trim() : '';
        if (body === null || Object.keys(body).length !== 1 || texte === '' || texte.length > 200) {
          return withResellerCors(Response.json({ ok: false, reason: 'bad_field', field: 'texte' }, { status: 400 }));
        }
        // A segment that will not decode is an order nobody has: the same
        // answer the order's own object gives an unknown id.
        const orderId = decodeSur(lien[1]!);
        if (orderId === null) {
          const inconnue = Response.json({ ok: false, reason: 'unknown_order' }, { status: 404 });
          inconnue.headers.set('Cache-Control', 'private, no-store');
          return withResellerCors(inconnue);
        }
        const res = await env.ORDER.get(env.ORDER.idFromName(orderId)).fetch(
          new Request('https://do/entry/related-party/appeal', {
            method: 'POST',
            body: JSON.stringify({ claimedBy: compte.accountId, texte, at: new Date().toISOString() }),
          }),
        );
        const answer = new Response(res.body, { status: res.status, headers: { 'Content-Type': 'application/json' } });
        answer.headers.set('Cache-Control', 'private, no-store');
        return withResellerCors(answer);
      }
    }

    if (pathname === '/reseller/ventes') {
      if (request.method === 'OPTIONS') return resellerPreflight();
      if (request.method !== 'GET') return withResellerCors(unauthorized());
      const auth = request.headers.get('Authorization') ?? '';
      const code = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : '';
      if (code === '') return withResellerCors(unauthorized());
      // RF-1a (verifier M3) — a Worker deployed before migration v5 has no
      // RESELLER binding. Refuse like every other unauthorized caller rather
      // than throwing a raw TypeError onto the wire.
      if (env.RESELLER === undefined) return withResellerCors(unauthorized());
      const feed = env.RESELLER.get(env.RESELLER.idFromName(RESELLER_FEED_NAME));
      /**
       * RESELLER-ACCOUNTS-1b — HER ACCOUNT SESSION opens this read, and
       * nothing else does. A resolved-but-not-active account is refused BY
       * NAME — the founder's pause must read as a pause, never as a network
       * fault or a bad credential. CODES-RETIRES-1 (founder ruling
       * 2026-09-30): the old `SP-` feed codes are retired, so anything that is
       * not an active session is the one uniform 401.
       */
      type MineShape = { ok?: boolean; resellerId?: string; orders?: { orderId: string }[]; next?: unknown } | null;
      const compte = await resoudreCompte(env, code);
      if (compte === undefined) return withResellerCors(unauthorized());
      if (compte.state === 'paused') {
        return withResellerCors(Response.json({ ok: false, reason: 'access_paused' }, { status: 403 }));
      }
      if (compte.state === 'pending_access') {
        return withResellerCors(Response.json({ ok: false, reason: 'access_required' }, { status: 403 }));
      }
      /**
       * LISTES-PAGES-1 — ONE PAGE of her list per request: her book answers
       * at most the fan-out bound of rows after `?cursor=` (the `next` the
       * previous page answered, echoed verbatim), and this page carries the
       * `next` that reaches the one after it. A cursor her book cannot read
       * is the caller's mistake, refused by name.
       */
      const params = new URL(request.url).searchParams;
      const cursor = params.get('cursor');
      const rowsRes = await feed.fetch(
        new Request('https://do/rows', {
          method: 'POST',
          body: JSON.stringify({ resellerId: compte.accountId, limit: feedFanoutMax(env), ...(cursor !== null ? { cursor } : {}) }),
        }),
      );
      if (rowsRes.status === 400 && cursor !== null) {
        return withResellerCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
      }
      const mine = (await rowsRes.json().catch(() => null)) as MineShape;
      if (mine?.ok !== true || typeof mine.resellerId !== 'string' || !Array.isArray(mine.orders)) {
        return withResellerCors(unauthorized());
      }
      const next = typeof mine.next === 'string' ? mine.next : undefined;
      /**
       * THE FAN-OUT, BOUNDED AND HONEST ABOUT WHAT IT COULD NOT READ
       * (verifier B3). The first cut looped over every row with a bare
       * `catch {}`, which meant a failed read became a SHORTER LIST OF HER
       * MONEY served as `200 ok` — she could not tell « you have no sales »
       * from « we could not read your sales ». Two changes: the loop is
       * capped well under the platform's per-request subrequest ceiling (one
       * page), and anything not read is COUNTED and declared. A partial
       * answer is allowed (one bad order must not blank her feed) but it is
       * never allowed to look complete.
       */
      let illisibles = 0;
      const ventes: unknown[] = [];
      const livrees: string[] = [];
      const retenues: string[] = [];
      for (const row of mine.orders) {
        try {
          const res = await env.ORDER.get(env.ORDER.idFromName(row.orderId)).fetch(
            new Request(`https://do/entry/reseller/${encodeURIComponent(mine.resellerId)}`),
          );
          const v = (await res.json().catch(() => null)) as Record<string, unknown> | null;
          const projected = projectVente(v);
          if (projected === null) illisibles += 1;
          else {
            ventes.push(projected);
            if (v?.['livree'] === true) {
              const lien = projected['lienProche'] as { resolution?: unknown } | undefined;
              (compteCommeLivree(true, lien) ? livrees : retenues).push(projected['orderId'] as string);
            }
          }
        } catch {
          illisibles += 1;
        }
      }
      // VITRINE-VRAIE-1 (SP8) — what her own read sees delivered is marked in
      // her book (idempotent, one hop, best-effort): a delivery validated
      // before her boutique counted them is counted the next time she looks.
      if (livrees.length > 0) {
        await feed
          .fetch(new Request('https://do/livrees/marquer', { method: 'POST', body: JSON.stringify({ resellerId: mine.resellerId, orderIds: livrees.slice(0, 50) }) }))
          .catch(() => undefined);
      }
      // …and what she sees delivered under a standing §6.5 hold is taken back
      // (`compteCommeLivree`): a mark left before that rule stops counting the
      // next time she looks. One more hop, still under the platform's fifty.
      if (retenues.length > 0) {
        await feed
          .fetch(new Request('https://do/livrees/retirer', { method: 'POST', body: JSON.stringify({ resellerId: mine.resellerId, orderIds: retenues.slice(0, 50) }) }))
          .catch(() => undefined);
      }
      // `suite=1` is a reader that follows `next`: for it, `incomplet` names
      // only a row of THIS page that could not be read. A reader that does
      // not (an app installed before this) is told the list is not whole
      // while more remain — the honesty it always had.
      const suite = params.get('suite') === '1';
      // RF-1a (verifier M5) — an authenticated money-bearing answer is never
      // a cacheable one.
      const answer = Response.json({
        ok: true,
        ventes,
        incomplet: illisibles > 0 || (!suite && next !== undefined),
        ...(next !== undefined ? { next } : {}),
      });
      answer.headers.set('Cache-Control', 'private, no-store');
      return withResellerCors(answer);
    }

    /**
     * ═══ COMPTE-CLIENTE — THE BUYER'S OWN ACCOUNT DOORS (founder 2026-09-24) ═══
     *
     * Public on the checkout's terms — the exact buyer origin, the checkout
     * preflight (POST + Authorization + Content-Type) — because a stranger
     * must be able to create an account and sign in. Nothing else on this
     * Worker reads the book behind them: no order, quote, liste, seller,
     * supplier, rider or founder road. Profile and logout ride her session as
     * a Bearer; the book receives it in the body (a DO fetch has no ambient
     * auth). Signup and login carry their body verbatim — the book's own
     * allowlist refuses a smuggled field. Every answer is `private, no-store`.
     */
    const porteCliente = ['/buyer/signup', '/buyer/login', '/buyer/profile', '/buyer/logout', '/buyer/recover', '/buyer/orders', '/buyer/articles', '/buyer/delete'];
    if (porteCliente.includes(pathname)) {
      if (request.method === 'OPTIONS') return checkoutPreflight();
      const prive = { headers: { 'Cache-Control': 'private, no-store' } };
      if (request.method !== 'POST') return withReadCors(Response.json({ ok: false, reason: 'method_not_allowed' }, { status: 405, ...prive }));
      if (env.COMPTES_CLIENTES === undefined) {
        return withReadCors(Response.json({ ok: false, reason: 'accounts_unavailable' }, { status: 503, ...prive }));
      }
      const livre = env.COMPTES_CLIENTES.get(env.COMPTES_CLIENTES.idFromName(BUYER_ACCOUNTS_NAME));
      let corps: string;
      if (pathname === '/buyer/profile' || pathname === '/buyer/logout' || pathname === '/buyer/orders' || pathname === '/buyer/articles' || pathname === '/buyer/delete') {
        const auth = request.headers.get('Authorization') ?? '';
        const session = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : '';
        const body = (await request.json().catch(() => ({}))) as unknown;
        const champs = body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
        corps = JSON.stringify({ ...champs, session });
      } else {
        corps = await request.text();
      }
      // COMPTES-PORTE-1 — the login counts failures per number AND caller, so
      // the book is told the caller; set here on a request built here, never
      // carried over from the client's own headers.
      const appelant: Record<string, string> = pathname === '/buyer/login' ? { [ENTETE_APPELANT]: cleAppelant(request) } : {};
      const answer = await livre.fetch(new Request(`https://do${pathname.slice('/buyer'.length)}`, { method: 'POST', body: corps, headers: appelant }));
      const out = new Response(answer.body, answer);
      out.headers.set('Cache-Control', 'private, no-store');
      return withReadCors(out);
    }

    /**
     * COMPTE-CLIENTE-2 — THE FOUNDER'S RECOVERY CODE for a buyer's NUMBER. Key
     * C, the same credential as his account console. The answer is the code
     * and when it expires — never her name, her email or anything else.
     */
    if (pathname === '/buyer/accounts/recovery-code') {
      if (request.method === 'OPTIONS') return dispatchPreflight('POST');
      if (request.method !== 'POST') return withDispatchCors(unauthorized());
      const refused = await rejectUnauthorizedOpsRead(request, env);
      if (refused) return withDispatchCors(refused);
      if (env.COMPTES_CLIENTES === undefined) {
        return withDispatchCors(Response.json({ ok: false, reason: 'accounts_unavailable' }, { status: 503 }));
      }
      const livre = env.COMPTES_CLIENTES.get(env.COMPTES_CLIENTES.idFromName(BUYER_ACCOUNTS_NAME));
      const answer = await livre.fetch(new Request('https://do/recovery-code', { method: 'POST', body: await request.text() }));
      const out = new Response(answer.body, answer);
      out.headers.set('Cache-Control', 'private, no-store');
      return withDispatchCors(out);
    }

    /**
     * ═══ RESELLER-ACCOUNTS-1b — THE ACCOUNT DOORS (canon v3.8.0) ═══
     *
     * PUBLIC on the same terms as checkout: a stranger holds no key and must
     * be able to CREATE an account and LOG IN. What that does not open: no
     * money can arrive or leave through these routes, the admission code is
     * founder-minted, and every read behind them refuses on account state.
     * LIMITE-REVENDEUSE-1: signup and login each carry a per-ADDRESS ceiling,
     * asked at the top of this handler before the body is read (their own
     * budgets — never the buyer's, never each other's); the book behind the
     * login door adds its per-EMAIL count (SESSION-VIE-1). What the address
     * ceiling does not close: the request COUNT the Free plan meters (a 429 is
     * a counted invocation), exactly as on the buyer's doors.
     */
    if (
      pathname === '/reseller/signup' ||
      pathname === '/reseller/login' ||
      pathname === '/reseller/session' ||
      pathname === '/reseller/admission' ||
      pathname === '/reseller/profile' ||
      pathname === '/reseller/logout'
    ) {
      if (request.method === 'OPTIONS') return resellerPreflight();
      if (request.method !== 'POST') return withResellerCors(unauthorized());
      if (env.COMPTES === undefined) {
        return withResellerCors(Response.json({ ok: false, reason: 'accounts_unavailable' }, { status: 503 }));
      }
      const comptes = env.COMPTES.get(env.COMPTES.idFromName(RESELLER_ACCOUNTS_NAME));
      // session/admission/profile/logout authenticate with the Bearer; the DO
      // receives it in the body because a DO fetch has no ambient auth of its own.
      // SESSION-VIE-1 — logout is her own act on her own session, so it rides
      // the same bearer road; the book answers `ok` whatever the row's state.
      if (
        pathname === '/reseller/session' ||
        pathname === '/reseller/admission' ||
        pathname === '/reseller/profile' ||
        pathname === '/reseller/logout'
      ) {
        const auth = request.headers.get('Authorization') ?? '';
        const session = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : '';
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const answer = await comptes.fetch(
          new Request(`https://do${pathname.slice('/reseller'.length)}`, {
            method: 'POST',
            body: JSON.stringify({ ...body, session }),
          }),
        );
        const out = new Response(answer.body, answer);
        out.headers.set('Cache-Control', 'private, no-store');
        return withResellerCors(out);
      }
      // signup/login carry credentials in the body VERBATIM — the DO's own
      // allowlist refuses a smuggled field rather than this layer stripping it.
      // COMPTES-PORTE-1 — the login counts failures per email AND caller; the
      // caller is set here, on a request built here (an IPv6 caller's /48).
      const appelant: Record<string, string> = pathname === '/reseller/login' ? { [ENTETE_APPELANT]: cleAppelant(request, GROUPES_COMPTE_REVENDEUSE) } : {};
      const answer = await comptes.fetch(
        new Request(`https://do${pathname.slice('/reseller'.length)}`, { method: 'POST', body: await request.text(), headers: appelant }),
      );
      const out = new Response(answer.body, answer);
      out.headers.set('Cache-Control', 'private, no-store');
      return withResellerCors(out);
    }

    /**
     * THE FOUNDER'S ACCOUNT CONSOLE — roster, pause/resume, admission-code
     * mint, and the suivi. Key C, the same credential as the dispatch board:
     * same person, same Worker, same class of act.
     */
    if (
      pathname === '/reseller/accounts' ||
      pathname === '/reseller/accounts/access-code' ||
      pathname === '/reseller/accounts/access-code/reveal' ||
      pathname === '/reseller/accounts/pause' ||
      pathname === '/reseller/accounts/resume'
    ) {
      const isList = pathname === '/reseller/accounts';
      if (request.method === 'OPTIONS') return dispatchPreflight(isList ? 'GET' : 'POST');
      if (request.method !== (isList ? 'GET' : 'POST')) return withDispatchCors(unauthorized());
      const refused = await rejectUnauthorizedOpsRead(request, env);
      if (refused) return withDispatchCors(refused);
      if (env.COMPTES === undefined) {
        return withDispatchCors(Response.json({ ok: false, reason: 'accounts_unavailable' }, { status: 503 }));
      }
      const comptes = env.COMPTES.get(env.COMPTES.idFromName(RESELLER_ACCOUNTS_NAME));
      const cible = isList ? '/accounts' : pathname.slice('/reseller/accounts'.length);
      return withDispatchCors(
        await comptes.fetch(
          new Request(`https://do${cible}`, isList ? undefined : { method: 'POST', body: await request.text() }),
        ),
      );
    }

    /**
     * LE SUIVI — every account, its confirmed sales and its net, in one read.
     * Key C. The counts are EXACT COUNTS and the francs are COPIES of frozen
     * quote nets summed (SP-I04's law, and the gains ladder's §6.5 hold rule —
     * `compteSuivi`, Boutik+ AUDIT-B+2 F-71) — no score,
     * no rank is computed anywhere; the console sorts by the count it shows.
     * Fan-out bounded and HONEST: what could not be read within the budget is
     * counted and declared per row (`incomplet`), never silently dropped.
     */
    if (pathname === '/reseller/suivi') {
      if (request.method === 'OPTIONS') return dispatchPreflight();
      if (request.method !== 'GET') return withDispatchCors(unauthorized());
      const refused = await rejectUnauthorizedOpsRead(request, env);
      if (refused) return withDispatchCors(refused);
      if (env.COMPTES === undefined || env.RESELLER === undefined) {
        return withDispatchCors(Response.json({ ok: false, reason: 'accounts_unavailable' }, { status: 503 }));
      }
      const q = new URL(request.url).searchParams;
      if (q.get('paged') === '1') {
        const answer = await suiviPagine(env, env.COMPTES, env.RESELLER, q.get('cursor'));
        answer.headers.set('Cache-Control', 'private, no-store');
        return withDispatchCors(answer);
      }
      /**
       * DURCISSEMENT-SERVICE-1 (AUDIT-SHOP-2 F-28) — ONE BUDGET FOR EVERY
       * SUBREQUEST THIS HANDLER MAKES. The roster read and the feed read used
       * to sit OUTSIDE the « global order-read budget » (and the feed was read
       * once PER account): 1 + 50 + 40 = 91 asks on a platform that allows 50,
       * so past a handful of accounts with sales the board degraded to
       * `incomplet` rows for a reason the budget never named. Now the feed
       * answers every account's rows in ONE read (`/rows-for-many`), and the
       * roster and that read are paid from the same budget as the order reads
       * — the ceiling the code declares is the ceiling the code spends.
       */
      let budget = feedFanoutMax(env);
      const comptes = env.COMPTES.get(env.COMPTES.idFromName(RESELLER_ACCOUNTS_NAME));
      budget -= 1; // the roster
      const listRes = await comptes.fetch(new Request('https://do/accounts'));
      const list = (await listRes.json().catch(() => null)) as
        | { ok?: boolean; accounts?: { accountId: string; name: string; state: string }[] }
        | null;
      if (list?.ok !== true || !Array.isArray(list.accounts)) {
        return withDispatchCors(Response.json({ ok: false, reason: 'unreadable' }, { status: 502 }));
      }
      const feed = env.RESELLER.get(env.RESELLER.idFromName(RESELLER_FEED_NAME));
      const page = list.accounts.slice(0, 50);
      type Feuille = { ok?: boolean; rows?: Record<string, { orderId: string }[]> } | null;
      let feuille: Feuille = null;
      if (budget > 0) {
        budget -= 1; // the feed, ONE read for every account on the page
        const rowsRes = await feed
          .fetch(new Request('https://do/rows-for-many', { method: 'POST', body: JSON.stringify({ resellerIds: page.map((a) => a.accountId) }) }))
          .catch(() => null);
        feuille = rowsRes === null ? null : ((await rowsRes.json().catch(() => null)) as Feuille);
      }
      const lignes: unknown[] = [];
      for (const acc of page) {
        const rows = feuille?.ok === true ? feuille.rows?.[acc.accountId] : undefined;
        if (!Array.isArray(rows)) {
          lignes.push({ accountId: acc.accountId, name: acc.name, state: acc.state, ventes: 0, netFcfa: 0, incomplet: true });
          continue;
        }
        const compte = compteSuivi();
        let incomplet = false;
        for (const row of rows) {
          if (budget <= 0) { incomplet = true; break; }
          budget -= 1;
          try {
            const res = await env.ORDER.get(env.ORDER.idFromName(row.orderId)).fetch(
              new Request(`https://do/entry/reseller/${encodeURIComponent(acc.accountId)}`),
            );
            const v = (await res.json().catch(() => null)) as Record<string, unknown> | null;
            const projected = projectVente(v);
            if (projected === null) { incomplet = true; continue; }
            compte.ajouter(projected);
          } catch {
            incomplet = true;
          }
        }
        lignes.push({ accountId: acc.accountId, name: acc.name, state: acc.state, ...compte.champs(), incomplet });
      }
      const answer = Response.json({ ok: true, lignes });
      answer.headers.set('Cache-Control', 'private, no-store');
      return withDispatchCors(answer);
    }

    /**
     * ═══ BC-1a — THE FOUNDER'S DISPATCH READ (approved proposal, 2026-08-02) ═══
     *
     * The ONE door to buyer contact: `Authorization: Bearer` against
     * CHECKOUT_OPS_SECRET (« value C » — this Worker's founder credential,
     * held nowhere but his browser and this Worker's encrypted store), gated
     * BEFORE any dispatch so the 401 is never an existence oracle. The write
     * key, the webhook secret, and Boutik+'s ops key all open nothing here.
     *
     * The read fans out from the index to each order's OWN internal dispatch
     * projection — state, contact, product facts; no quote bytes, no
     * attempts, no economics — so this route can never serve a stale contact
     * or invent a state. Unbounded at pilot scale on purpose (the paid-order
     * book's reasoning).
     *
     * CORS: the CONSOLE's exact origin, never `*` and never the buyer PWA's —
     * a different reader, its own stamp.
     */
    /**
     * RB-3 — THE GAINS READ: every CONFIRMED order's frozen waterfall, to the
     * founder alone (key C — the same credential as the dispatch read: one
     * Shop+ ops door, one identity). Composed exactly as the dispatch read is:
     * the index names the orders, each OrderDO serves ITS OWN stored split
     * (or refuses 422 if its bytes no longer reconcile — a refused row is
     * DROPPED here, never rendered wrong). Only `confirmed` rows leave: an
     * unpaid order has no gains to explain.
     */
    /**
     * ═══ DISPATCH-PAGES-1 (AUDIT-SHOP-1 slice b) — THE FAN-OUT IS PAGED ═══
     *
     * Both reads below list the index and then make ONE subrequest per listed
     * order to that order's own object — and the platform caps subrequests
     * per request, so the console 500'd the moment the LIFETIME order count
     * crossed the budget (measured ceiling ≈ 49 on the Free plan). Now each
     * request reads ONE page: `?limit=` (absent = 40; 1..40, else 400 BY
     * NAME — a bigger page would simply re-create the bug) after `?cursor=`
     * (the `next` a previous page answered, echoed verbatim; the index
     * refuses a malformed one by name). `next` present means more pages —
     * the console follows it, one HTTP request per page, each within budget.
     */
    /**
     * RESERVATION-REGLE-1 — THE PARKED-POISON READ, on key C like the dispatch
     * and gains reads (one Shop+ ops door, one identity): every body the
     * webhook door refused as poison, byte-exact with its digest, the park
     * events, and the honest counts of what the cap clipped. Nothing here is
     * money — bytes the consumer REFUSED, never applied to any order.
     */
    if (pathname === '/checkout/dlq') {
      if (request.method === 'OPTIONS') return dispatchPreflight();
      if (request.method !== 'GET') return withDispatchCors(unauthorized());
      const refused = await rejectUnauthorizedOpsRead(request, env);
      if (refused) return withDispatchCors(refused);
      if (env.DLQ === undefined) {
        return withDispatchCors(Response.json({ ok: false, reason: 'dlq_unbound' }, { status: 503 }));
      }
      const res = await env.DLQ.get(env.DLQ.idFromName(DLQ_NAME)).fetch(new Request('https://do/entry/parked'));
      const book = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (book === null || book['ok'] !== true) {
        return withDispatchCors(Response.json({ ok: false, reason: 'dlq_unavailable' }, { status: 503 }));
      }
      // The founder's Commandes tab needs only how many bodies wait to be read:
      // a full book is up to ~4.8 MB, past what his phone reads in its bound.
      // Exactly `?compte=1` answers the counts, never a body byte; any other
      // query is the full read above, unchanged.
      if (url.search === '?compte=1') {
        const compte = (v: unknown): number => (Number.isSafeInteger(v) ? (v as number) : 0);
        return withDispatchCors(Response.json({
          ok: true,
          held: compte(book['held']),
          dropped: compte(book['dropped']),
          oversize: Array.isArray(book['oversize']) ? book['oversize'].length : 0,
        }));
      }
      return withDispatchCors(Response.json(book));
    }

    /**
     * RESERVATION-REGLE-2 — THE ACKNOWLEDGEMENT, on key C like the account
     * console's writes (one Shop+ ops door, one identity, a POST). The
     * operator has read the bytes: the entry leaves the book and its digest,
     * reason and the instant stay under `acknowledged` — nothing vanishes
     * unread. Until this road a saturated book stayed full until a deploy.
     */
    if (pathname === '/checkout/dlq/acknowledge') {
      if (request.method === 'OPTIONS') return dispatchPreflight('POST');
      if (request.method !== 'POST') return withDispatchCors(unauthorized());
      const refused = await rejectUnauthorizedOpsRead(request, env);
      if (refused) return withDispatchCors(refused);
      if (env.DLQ === undefined) {
        return withDispatchCors(Response.json({ ok: false, reason: 'dlq_unbound' }, { status: 503 }));
      }
      let args: { parkId?: unknown };
      try {
        args = (await request.json()) as { parkId?: unknown };
      } catch {
        return withDispatchCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
      }
      if (typeof args.parkId !== 'string' || !/^dlq-\d{1,9}$/.test(args.parkId)) {
        return withDispatchCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
      }
      const res = await env.DLQ.get(env.DLQ.idFromName(DLQ_NAME)).fetch(
        new Request('https://do/entry/acknowledge', { method: 'POST', body: JSON.stringify({ parkId: args.parkId }) }),
      );
      return withDispatchCors(new Response(res.body, { status: res.status, headers: { 'Content-Type': 'application/json' } }));
    }

    /**
     * RELATED-PARTY-1 — the FOUNDER'S read and ruling on one order's §6.5
     * decision, on key C (`CHECKOUT_OPS_SECRET`): `GET /orders/{id}/related-party`
     * carries the decision with its signals, her appeal with her words, his
     * ruling, and the settlement lines AS STORED with their holds; `POST
     * …/resolve { outcome: 'clear' | 'violation' }` records his ruling once.
     * No other key opens either road.
     */
    {
      const lien = /^\/orders\/([^/]+)\/related-party(\/resolve)?$/.exec(pathname);
      if (lien !== null) {
        if (request.method === 'OPTIONS') return dispatchPreflight();
        const refused = await rejectUnauthorizedOpsRead(request, env);
        if (refused) return withDispatchCors(refused);
        // A segment that will not decode is an order nobody has: the same
        // answer the order's own object gives an unknown id, on both roads.
        const orderId = decodeSur(lien[1]!);
        const stub = orderId === null ? null : env.ORDER.get(env.ORDER.idFromName(orderId));
        const inconnue = () => withDispatchCors(Response.json({ ok: false, reason: 'unknown_order' }, { status: 404 }));
        if (lien[2] === undefined) {
          if (request.method !== 'GET') return withDispatchCors(unauthorized());
          if (stub === null) return inconnue();
          const res = await stub.fetch(new Request('https://do/entry/related-party'));
          return withDispatchCors(new Response(res.body, { status: res.status, headers: { 'Content-Type': 'application/json' } }));
        }
        if (request.method !== 'POST') return withDispatchCors(unauthorized());
        const body = (await request.json().catch(() => null)) as { outcome?: unknown } | null;
        if (body === null || (body.outcome !== 'clear' && body.outcome !== 'violation') || Object.keys(body).length !== 1) {
          return withDispatchCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
        }
        if (stub === null) return inconnue();
        const res = await stub.fetch(
          new Request('https://do/entry/related-party/resolve', {
            method: 'POST',
            body: JSON.stringify({ outcome: body.outcome, at: new Date().toISOString() }),
          }),
        );
        return withDispatchCors(new Response(res.body, { status: res.status, headers: { 'Content-Type': 'application/json' } }));
      }
    }

    if (pathname === '/checkout/gains' || pathname === '/checkout/dispatch') {
      if (request.method === 'OPTIONS') return dispatchPreflight();
      if (request.method !== 'GET') return withDispatchCors(unauthorized());
      const refused = await rejectUnauthorizedOpsRead(request, env);
      if (refused) return withDispatchCors(refused);
      const params = new URL(request.url).searchParams;
      const limitRaw = params.get('limit');
      const limit = limitRaw === null ? PAGE_DISPATCH : Number(limitRaw);
      if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_DISPATCH) {
        return withDispatchCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
      }
      const cursor = params.get('cursor');
      const stub = env.DISPATCH.get(env.DISPATCH.idFromName(DISPATCH_INDEX_NAME));
      const listRes = await stub.fetch(
        new Request(`https://do/list?limit=${limit}${cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`),
      );
      if (listRes.status === 400) {
        // the index refused the cursor — the caller's mistake, named, never
        // dressed up as an index outage
        return withDispatchCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
      }
      const list = (await listRes.json().catch(() => null)) as
        | { ok?: boolean; orders?: { orderId: string; firstSeenAt: string }[]; next?: string }
        | null;
      if (list?.ok !== true || !Array.isArray(list.orders)) {
        return withDispatchCors(Response.json({ ok: false, reason: 'index_unavailable' }, { status: 503 }));
      }
      const suite = typeof list.next === 'string' ? { next: list.next } : {};
      if (pathname === '/checkout/gains') {
        const gains: unknown[] = [];
        for (const entry of list.orders) {
          const res = await env.ORDER.get(env.ORDER.idFromName(entry.orderId)).fetch(
            new Request('https://do/entry/gains'),
          );
          const row = (await res.json().catch(() => null)) as
            | { ok?: boolean; exists?: boolean; state?: string; dansGains?: boolean }
            | null;
          // The order decides (`dansGains`: every due leg paid, nothing ended
          // it); the field is the order's own and leaves with the row unserved.
          if (row?.ok === true && row.exists === true && row.state === 'confirmed' && row.dansGains === true) {
            const { dansGains: _interne, ...servi } = row;
            gains.push(servi);
          }
        }
        return withDispatchCors(Response.json({ ok: true, gains, ...suite }));
      }
      const rows: unknown[] = [];
      for (const entry of list.orders) {
        const res = await env.ORDER.get(env.ORDER.idFromName(entry.orderId)).fetch(
          new Request('https://do/entry/dispatch'),
        );
        const row = (await res.json().catch(() => null)) as { ok?: boolean; exists?: boolean; refusParAcheteuse?: unknown } | null;
        if (row?.ok === true && row.exists === true) {
          // The fault standing on this order's bag, read on her own ladder.
          rows.push({ ...row, signalement: row.refusParAcheteuse === true ? await signalementDuColis(env, entry.orderId) : null });
        }
      }
      return withDispatchCors(Response.json({ ok: true, orders: rows, ...suite }));
    }

    /**
     * ═══ SP6.3 — THE FOUNDER RECORDS ONE DOORSTEP REFUSAL (§6.4) ═══
     *
     * `POST /checkout/dispatch/{orderId}/refusal`, key C, same door and same
     * credential as the dispatch read it sits beside: he is already looking at
     * that row when the rider tells him what happened.
     *
     * ═══ THE BUYER IS NAMED BY THE ORDER, NEVER BY THE CALLER ═══
     *
     * The body carries ONE field — the §6.4 reason. It cannot carry a phone,
     * and that is the whole shape of this route: the key is read from the
     * ORDER'S OWN contact, server-side, through the order's internal
     * phone-only read (`/entry/telephone-echelle`). A console typo can therefore refuse the wrong
     * ORDER (visible, and his to correct) but can never move a stranger's
     * ladder — which a phone field would have made a one-digit mistake away.
     * Same law as §6.1's facts: the values a decision is measured by come from
     * server truth, never from the wire.
     *
     * A door that only the founder holds, on a Worker whose write key, webhook
     * secret and Boutik+ ops key all open nothing here.
     */
    {
      const refusalRoute = /^\/checkout\/dispatch\/([^/]+)\/refusal$/.exec(pathname);
      if (refusalRoute !== null) {
        if (request.method === 'OPTIONS') return dispatchPreflight('POST');
        if (request.method !== 'POST') return withDispatchCors(unauthorized());
        const refused = await rejectUnauthorizedOpsRead(request, env);
        if (refused) return withDispatchCors(refused);
        if (env.LADDER === undefined) {
          return withDispatchCors(Response.json({ ok: false, reason: 'ladder_unavailable' }, { status: 503 }));
        }
        const orderId = decodeOrderId(refusalRoute[1]!);
        if (orderId === undefined) return withDispatchCors(Response.json({ ok: false, reason: 'not_found' }, { status: 404 }));

        const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
          return withDispatchCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
        }
        for (const key of Object.keys(body)) {
          // ONE FIELD, and the allowlist is the shape — a `phone` sent here is
          // refused by NAME rather than ignored, so a client that thinks it may
          // name the buyer learns immediately that it may not.
          if (key !== 'reason') {
            return withDispatchCors(Response.json({ ok: false, reason: 'unknown_field', field: key }, { status: 400 }));
          }
        }

        // THE ORDER'S OWN PHONE, read from its stored contact — not the
        // dispatch row, which holds a finished order's contact back
        // (VIE-PRIVEE-ACHETEUSE) while her ladder still needs its key.
        const orderRes = await env.ORDER.get(env.ORDER.idFromName(orderId)).fetch(
          new Request('https://do/entry/telephone-echelle'),
        );
        const order = (await orderRes.json().catch(() => null)) as
          | { ok?: boolean; exists?: boolean; phone?: unknown }
          | null;
        if (order?.ok !== true || order.exists !== true) {
          return withDispatchCors(Response.json({ ok: false, reason: 'not_found' }, { status: 404 }));
        }
        const phone = order.phone;
        if (typeof phone !== 'string' || phone === '') {
          // No contact on the order — there is no buyer to key a ladder to, and
          // inventing one is not on the table. Named so the console can say
          // something true instead of « it did not work ».
          return withDispatchCors(Response.json({ ok: false, reason: 'no_contact_on_order' }, { status: 422 }));
        }
        const names = ladderNames(phone);
        if (names === null) {
          return withDispatchCors(Response.json({ ok: false, reason: 'phone_not_keyable' }, { status: 422 }));
        }
        // ONE TRUE FAULT PER DOORSTEP (founder choices 14 and 16): a fault is
        // recorded only on an order Séra recorded as refused by the buyer.
        const faits = await refusColis(env, orderId);
        if (faits?.refuseeParAcheteuse !== true) {
          return withDispatchCors(Response.json({ ok: false, reason: 'not_refused_by_buyer' }, { status: 422 }));
        }
        // One number, any spelling: the ladder that already holds her record.
        const name = await ladderTenu(env.LADDER, names);
        if (name === undefined) {
          return withDispatchCors(Response.json({ ok: false, reason: 'ladder_unavailable' }, { status: 503 }));
        }

        // The DO validates the reason against §6.4's closed vocabulary and
        // applies the rung; nothing here decides anything about her history.
        // A ladder that cannot be read answers « unavailable » by name, never a
        // crash, as the take-back door does: tried again later, it works.
        const reponse = await env.LADDER.get(env.LADDER.idFromName(name)).fetch(
          new Request('https://do/entry/refusal', {
            method: 'POST',
            // REFUS-IDEMPOTENCE-1 — the order id travels INTO the ladder as
            // the idempotency key (founder ruling, option A). It comes from
            // the path this route already matched, never from the body, so
            // the one-field allowlist above is untouched and a caller still
            // cannot say anything about who is being recorded.
            body: JSON.stringify({
              buyerRef: name,
              orderId,
              reason: body.reason,
              at: new Date().toISOString(),
              // The bag it left in: one refused doorstep is one fault.
              colis: faits.colis,
            }),
          }),
        ).catch(() => null);
        if (reponse === null) return withDispatchCors(Response.json({ ok: false, reason: 'ladder_unavailable' }, { status: 503 }));
        // Her ladder record names her by her keyed number (`buyerRef`): the
        // console reads the rung and the count, and her number never leaves.
        const lu = (await reponse.json().catch(() => null)) as Record<string, unknown> | null;
        const record = lu?.['record'];
        const sortie =
          lu !== null && typeof record === 'object' && record !== null
            ? { ...lu, record: Object.fromEntries(Object.entries(record).filter(([k]) => k !== 'buyerRef')) }
            : lu;
        const entetes = new Headers(reponse.headers);
        entetes.delete('content-length');
        return withDispatchCors(new Response(JSON.stringify(sortie), { status: reponse.status, headers: entetes }));
      }
    }

    /**
     * ═══ « ANNULER CE SIGNALEMENT » — THE FOUNDER TAKES ONE FAULT BACK ═══
     *
     * `POST /checkout/dispatch/{orderId}/refusal/cancel`, key C, the refusal's
     * own door, body `{}` (any field is refused by name). The fault standing on
     * this order, or else on its bag, is taken back on her own ladder, which
     * works her record out again from the faults still standing. Not tied to
     * Séra's word: a fault recorded by mistake before that rule must still be
     * his to take back. Her keyed number never leaves.
     */
    {
      const cancelRoute = /^\/checkout\/dispatch\/([^/]+)\/refusal\/cancel$/.exec(pathname);
      if (cancelRoute !== null) {
        if (request.method === 'OPTIONS') return dispatchPreflight('POST');
        if (request.method !== 'POST') return withDispatchCors(unauthorized());
        const refused = await rejectUnauthorizedOpsRead(request, env);
        if (refused) return withDispatchCors(refused);
        if (env.LADDER === undefined) {
          return withDispatchCors(Response.json({ ok: false, reason: 'ladder_unavailable' }, { status: 503 }));
        }
        const orderId = decodeOrderId(cancelRoute[1]!);
        if (orderId === undefined) return withDispatchCors(Response.json({ ok: false, reason: 'not_found' }, { status: 404 }));
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
          return withDispatchCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
        }
        const champ = Object.keys(body)[0];
        if (champ !== undefined) {
          return withDispatchCors(Response.json({ ok: false, reason: 'unknown_field', field: champ }, { status: 400 }));
        }
        const order = await telephoneEchelle(env, orderId);
        const faits = await refusColis(env, orderId);
        if (order === undefined || faits === undefined) return withDispatchCors(Response.json({ ok: false, reason: 'not_found' }, { status: 404 }));
        if (typeof order.phone !== 'string' || order.phone === '') {
          return withDispatchCors(Response.json({ ok: false, reason: 'no_contact_on_order' }, { status: 422 }));
        }
        const names = ladderNames(order.phone);
        if (names === null) return withDispatchCors(Response.json({ ok: false, reason: 'phone_not_keyable' }, { status: 422 }));
        const at = new Date().toISOString();
        for (const name of names) {
          const ladder = env.LADDER.get(env.LADDER.idFromName(name));
          const demander = (instants: Record<string, string>) =>
            ladder
              .fetch(new Request('https://do/entry/refusal/cancel', { method: 'POST', body: JSON.stringify({ orderIds: faits.colis, at, instants }) }))
              .catch(() => null);
          let reponse = await demander({});
          if (reponse === null) return withDispatchCors(Response.json({ ok: false, reason: 'ladder_unavailable' }, { status: 503 }));
          let lu = (await reponse.json().catch(() => null)) as Record<string, unknown> | null;
          if (reponse.status === 409 && lu?.['reason'] === 'instants_needed' && Array.isArray(lu['orderIds'])) {
            // Faults an earlier release wrote without their instant: each one's,
            // read on its order's stored Séra event.
            const instants: Record<string, string> = {};
            for (const id of lu['orderIds'] as string[]) {
              const lue = await refusColis(env, id);
              if (lue?.refusAt !== undefined) instants[id] = lue.refusAt;
            }
            reponse = await demander(instants);
            if (reponse === null) return withDispatchCors(Response.json({ ok: false, reason: 'ladder_unavailable' }, { status: 503 }));
            lu = (await reponse.json().catch(() => null)) as Record<string, unknown> | null;
          }
          if (reponse.status === 404 && lu?.['reason'] === 'nothing_recorded') continue;
          const record = lu?.['record'];
          const sortie =
            lu !== null && typeof record === 'object' && record !== null
              ? { ...lu, record: Object.fromEntries(Object.entries(record).filter(([k]) => k !== 'buyerRef')) }
              : lu;
          return withDispatchCors(Response.json(sortie, { status: reponse.status }));
        }
        return withDispatchCors(Response.json({ ok: false, reason: 'nothing_recorded' }, { status: 404 }));
      }
    }

    /**
     * ═══ RESTAURATION-TRACE-2 — « RENVOYER À SÉRA » ═══
     *
     * `POST /checkout/dispatch/{orderId}/resend-sera`, key C, the refusal's
     * own door: after a Séra book was brought back to an earlier moment, the
     * founder sends this order's facts to Séra again. ONE field, `commandId`,
     * checked by name; the order is named by the path only. The order decides
     * what goes again and answers (worker/order-do.ts, `/entry/renvoi-sera`).
     */
    {
      const renvoiRoute = /^\/checkout\/dispatch\/([^/]+)\/resend-sera$/.exec(pathname);
      if (renvoiRoute !== null) {
        if (request.method === 'OPTIONS') return dispatchPreflight('POST');
        if (request.method !== 'POST') return withDispatchCors(unauthorized());
        const refused = await rejectUnauthorizedOpsRead(request, env);
        if (refused) return withDispatchCors(refused);
        const orderId = decodeOrderId(renvoiRoute[1]!);
        if (orderId === undefined) return withDispatchCors(Response.json({ ok: false, reason: 'not_found' }, { status: 404 }));
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
          return withDispatchCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
        }
        const autre = Object.keys(body).find((k) => k !== 'commandId');
        if (autre !== undefined) return withDispatchCors(Response.json({ ok: false, reason: 'unknown_field', field: autre }, { status: 400 }));
        const commandId = body['commandId'];
        if (!bounded(commandId, 128) || !ID_ALPHABET.test(commandId)) {
          return withDispatchCors(Response.json({ ok: false, reason: 'malformed' }, { status: 400 }));
        }
        return withDispatchCors(
          await env.ORDER.get(env.ORDER.idFromName(orderId)).fetch(
            new Request('https://do/entry/renvoi-sera', { method: 'POST', body: JSON.stringify({ commandId }) }),
          ),
        );
      }
    }

    /**
     * ═══ SP3.3a — THE PAYMENT WEBHOOK: AUTHENTICATED BEFORE IT IS ROUTED ═══
     *
     * It is NOT in the public exemption above and never can be: it is the only
     * route in this repo that can declare money received, and an order it moves
     * to `confirmed` is an order Séra will take into custody and settlement will
     * later pay out against.
     *
     * THE SECRET IS ITS OWN (`PAYMENT_WEBHOOK_SECRET`, a `wrangler secret`,
     * never `[vars]`, never in a bundle) and it FAILS CLOSED like every gate in
     * `auth.ts`: with no secret configured, every webhook is
     * 401. The founder's sandbox tool holds a key of its own
     * (`SANDBOX_CONFIRM_SECRET`) that opens these same doors only while the
     * Worker charges through the sandbox, and each key has a `_NEXT` so it can
     * change with no gap (auth.ts). The check runs HERE, before any dispatch,
     * so a rejected webhook never reaches a Durable Object and the 401 can
     * never become an existence oracle for order ids. Matched with `===` and
     * POST only — every other method on this path falls through to the write
     * gate and is refused there.
     */
    /**
     * SP4.2a — THE DOOR LEG'S WEBHOOK JOINS IT, on the SAME secret and the SAME
     * terms. It declares that the buyer paid for the product at her door, which
     * is the fact §6.3 puts in front of the drop code and Ten Laws #3 puts in
     * front of custody transfer — so it belongs on this side of the gate and
     * never in the public exemption above.
     *
     * ONE CONDITION, TWO PATHS, so neither can be added to the public list by
     * accident: a future edit that widens the exemption has to walk past this.
     */
    /**
     * NB-3 (E2) — the sandbox stand-in READS THE KEY IT MUST ECHO. The vault
     * now refuses any webhook naming a charge the order never initiated, and a
     * real aggregator knows its key because we charged it with one — the
     * founder's SANDBOX-PAY-1 tool stands in for that aggregator, so it reads
     * the key here. SAME gate as the webhook itself (its holder can already
     * declare money received — reading one opaque key widens nothing), GET
     * only, and it RETIRES with the tool at the Real-Money Gate.
     */
    // VIE-PRIVEE-ACHETEUSE — `order/{id}`: the same tool's read of the three
    // facts it checks before and after it confirms (state and the two sums),
    // now that the buyer's own view answers her token alone. Same gate, GET
    // only; it retires with the tool at the Real-Money Gate.
    // PANIER-PRIVE-1 — `group/{id}`: its read of a grouped payment (state and
    // the one amount), for the same reason and behind the same line.
    if (request.method === 'GET' && /^\/checkout\/webhook\/(leg-key|refund-key|order|group)\//.test(pathname)) {
      if (!(await paymentWebhookAuthorized(request, env))) return unauthorized();
      if (pathname.startsWith('/checkout/webhook/group/')) {
        if (env.PAYMENT_GROUP === undefined) return Response.json({ ok: false }, { status: 404 });
        return groupRouter.fetch(request, { CHECKOUT: env.CHECKOUT, PAYMENT_GROUP: env.PAYMENT_GROUP, LADDER: env.LADDER });
      }
      return orderRouter.fetch(request, {
        ORDER: env.ORDER,
        CHECKOUT: env.CHECKOUT,
        LADDER: env.LADDER,
        // PAYER-TOUT-1 — a group id's key is its group's.
        ...(env.PAYMENT_GROUP !== undefined ? { PAYMENT_GROUP: env.PAYMENT_GROUP } : {}),
      });
    }
    if (
      request.method === 'POST' &&
      (pathname === '/checkout/webhook/payment' || pathname === '/checkout/webhook/door' || pathname === '/checkout/webhook/refund')
    ) {
      if (!(await paymentWebhookAuthorized(request, env))) return unauthorized();
      // BC-1a — the SECOND best-effort registration moment: a 200 webhook
      // means the order certainly exists, so a row the create-time mirror
      // lost is repaired here, idempotently.
      const webhookSource = request.clone();
      const answered = await orderRouter.fetch(request, {
        ORDER: env.ORDER,
        CHECKOUT: env.CHECKOUT,
        // RESERVATION-REGLE-1 — the parked-poison book, handed to THIS road
        // only: the webhook door is the one consumer that parks what it refuses.
        ...(env.DLQ !== undefined ? { DLQ: env.DLQ } : {}),
        // PAYER-TOUT-1 — a confirmation naming a group goes to its group.
        ...(env.PAYMENT_GROUP !== undefined ? { PAYMENT_GROUP: env.PAYMENT_GROUP } : {}),
        // SP6.3 — the §6.4 ladder book, NAMED EXPLICITLY like its two
        // neighbours. This composition root hands each router the exact
        // bindings it may reach rather than the whole env, so a capability
        // a route was not given is one it cannot use by accident. Adding
        // the ladder here is what makes the buyer rung readable at order
        // create; forgetting it fails CLOSED (the door refuses), which is
        // how this omission was found.
        LADDER: env.LADDER,
      });
      if (answered.status === 200) await mirrorDispatchRow(env, webhookSource);
      return answered;
    }

    // KEY-GATED READS — safe methods skip the write gate below, so any read that is
    // NOT buyer-facing is gated EXPLICITLY here, before any dispatch:
    //
    //   · GET /storefronts — the admin list (RESELLER-STOREFRONT-WRITE-1).
    //   · /listings* — the WHOLE listings surface (LISTING-READ-GATE-1). The canon
    //     `ResellerListing` this returns carries `markup` (M): with her displayed
    //     price (B + M) in hand, M yields the SUPPLIER'S BASE PRICE B by subtraction.
    //     That is precisely the economics leak SP-I03 exists to prevent, and it was
    //     live on the deployed Worker — harmless ONLY because no listing exists yet.
    //     This is a RESELLER/OPERATOR surface and never a buyer route: the buyer's
    //     per-product read is a separate, stripped projection (piece (a)), so gating
    //     the whole surface costs the buyer nothing. Reads AND writes now need the key.
    const isListings = pathname === '/listings' || pathname.startsWith('/listings/');
    //   · EVERY storefront READ (STOREFRONT-READ-GATE-1, founder order 2026-07-27).
    //     `GET /storefronts` (the admin list) was gated; `GET /storefronts/{id}` was
    //     NOT — it fell through to the DO router, so anyone who guessed an id could
    //     read a shop's `curatedItems`, name, zone and discoverable flag without a
    //     credential. No money is on that shape (no price, markup or commission, so
    //     no loi 1/2 leak), but her CURATION is hers, and a private shop being
    //     readable by id is the same fail-open family as the listings leak.
    //     THE BUYER PAYS NOTHING FOR THIS: her public page is `GET /s/{slug}`, a
    //     separate stripped projection that stays open — verified, not assumed
    //     (the buyer PWA contains no `/storefronts` caller at all).
    //     PREFIX HERE IS DELIBERATE, unlike the `===` idioms above: `/storefronts/`
    //     has exactly one GET sub-route (`/{id}`), every other sub-path is a POST
    //     already caught by the write gate, and the media route lives under
    //     `/media/...`, a different prefix entirely.
    const isStorefrontRead =
      request.method === 'GET' && (pathname === '/storefronts' || pathname.startsWith('/storefronts/'));
    //   · /supply-projections (BROWSE-SUPPLY-1) — the reseller browse read. It
    //     returns `basePrice` and `resellerCommission` for EVERY offer, the same
    //     economics the listings gate protects, so open would be the identical
    //     fail-open leak. Gated on the key the app ALREADY holds: a second bundled
    //     secret is no better protected, because both are readable by anyone who
    //     extracts the bundle. THE BLAST RADIUS OF THAT KEY IS THEREFORE WIDER — it
    //     now means « can write storefronts » AND « can read all supply economics »
    //     — and it rides the standing hard gate: no reseller but the founder
    //     onboards until real per-reseller identity lands, at which point this
    //     becomes per-reseller auth and the shared key goes away entirely.
    //     MATCHED EXACTLY, never by prefix: `/supply-projections` does NOT start
    //     with `/supply-projection/`, which is how a prefix check failed OPEN on
    //     boutik's side. `isListings` above is the same idiom and the reason this
    //     one is written with `===`.
    const isSupplyCollection = pathname === SUPPLY_COLLECTION_ROUTE;
    //   · /supply-projections/diagnostic (DIAGNOSTIC-OFFRE-1, founder 2026-09-16)
    //     — the founder's OWN read of what the supply road served and refused,
    //     and why. KEY C ALONE: never a session (a reseller sees an honest empty
    //     state, never a diagnosis — the same rule the collection's diagnostic
    //     field already states), never open. The one identical 401 otherwise,
    //     computed before any dispatch. Exact match, like its parent: this path
    //     is `===` its own string and starts no prefix the gates below read.
    if (request.method === 'GET' && pathname === SUPPLY_DIAGNOSTIC_ROUTE) {
      const refused = await rejectUnauthorizedOpsRead(request, env);
      if (refused) return refused;
      return handleRequest(request, env);
    }
    /**
     * ═══ RESELLER-AUTH-1 (AUDIT-SHOP-1 slice a2a) — WHO IS CALLING, AND WHAT IS HERS ═══
     *
     * The audit's MAJOR: every write ran on ONE shared key baked into the app,
     * and the per-reseller session was never consulted on a write — so any
     * admitted reseller could write into a rival's shop as herself. Now an
     * ACTIVE account's session (`Authorization: Bearer SPS-…`, the same bearer
     * her feed already rides) authorises every write and every key-gated read
     * on its own, and when it does, OWNERSHIP IS ENFORCED: the shop she creates
     * carries her own account id, and every act on a shop — reads included —
     * reaches only a shop whose `resellerId` is hers (`saBoutique`); a foreign
     * or absent shop answers ONE mute 404, so the check can never become an
     * existence oracle. A listing is owned through its shop.
     *
     * ═══ ACCES-ARME-2 (a2b phase 2, founder « Seated » 2026-09-05) — THE SHARED
     * KEY IS RETIRED. ═══ There is no key path any more: a write, a listings
     * read, a storefront read or the supply read is HER SESSION or 401 — ONE
     * identical 401, computed before any dispatch or existence lookup, so it
     * can never become an existence oracle. Pending and paused sessions are
     * nobody here (`sessionActive` resolves ACTIVE only). The two exemptions
     * are the FOUNDER'S OWN roads on key C (`CHECKOUT_OPS_SECRET`, his
     * credential alone, never in any bundle): the directory read `GET
     * /storefronts` (the operator list the key used to open), and on ANY shop
     * the takedown `POST /storefronts/{id}/unpublish` and the cleanup `DELETE
     * /storefronts/{id}` (STOREFRONT-DELETE-1's operator road) — both exist
     * for the key-era orphan, a shop that belongs to no account, which no
     * session could ever touch and which must not linger under a device-era
     * id the book could one day mint again. Nothing else on key C: no create,
     * no publish, no identity, no media, no listing, no by-id read.
     */
    const gardee = isWrite(request.method) || isListings || isStorefrontRead || isSupplyCollection;
    // COMPTES-PORTE-1 — a session presented here is a read of the accounts
    // book: the reseller's session budget is asked first (see the top of
    // `repondre`). Only an `SPS-` bearer ever reaches the book.
    if (gardee && (request.headers.get('Authorization') ?? '').startsWith('Bearer SPS-') && !(await admis(env.LIMITE_SESSIONS, request))) {
      return refusLimite();
    }
    const appelante = gardee ? await sessionActive(request, env) : undefined;
    if (appelante === undefined) {
      if (gardee) {
        const routeOperateur =
          (request.method === 'GET' && pathname === '/storefronts') ||
          (request.method === 'POST' && /^\/storefronts\/[^/]+\/unpublish$/.test(pathname)) ||
          (request.method === 'DELETE' && /^\/storefronts\/[^/]+$/.test(pathname));
        if (!routeOperateur) return unauthorized();
        const refused = await rejectUnauthorizedOpsRead(request, env);
        if (refused) return refused;
      }
    } else {
      // Her cover, avatar and voice notes are addresses only the upload road
      // writes, from bytes it stored (`POST /media/upload`, which reaches the
      // shop through the internal router, never this door). No session may hand
      // the shop an address of its own choosing — hers included — and the
      // answer is the same mute one any shop that is not hers gets.
      if (request.method === 'POST' && /^\/storefronts\/[^/]+\/(?:media|voice)$/.test(pathname)) return pasLaSienne();
      const refus = await refuserHorsPropriete(appelante, request, pathname, env);
      if (refus !== null) return refus;
    }
    // RESELLER-AUTH-1 — with a session, the admin list is HER list: rows of
    // other resellers' shops never leave. Her shop carries her own number
    // (`sf-{the digits of her rs- id}`), so her list is that one shop, read from
    // the shop alone — one read however many shops exist, never the whole
    // directory filtered afterwards. The founder's key-C read keeps the
    // directory, one page at a time.
    if (appelante !== undefined && request.method === 'GET' && pathname === '/storefronts') {
      return Response.json(await saListe(env, appelante.accountId));
    }
    // DO-management surfaces → the DO routers (idFromName addressing lives there).
    if (pathname === '/storefronts' || pathname.startsWith('/storefronts/')) {
      return sfRouter.fetch(request, env);
    }
    // REAL-PRODUCT-RENDER-1 (a2) — MEMBERSHIP is stated HERE, at the composition
    // root, because it is CROSS-AGGREGATE: publishing a listing appends its pid to
    // the storefront's canon `curatedItems`. Neither aggregate router depends on
    // the other's namespace (the standalone listing worker still runs); the
    // coordination lives where both bindings do. ORDER OF INTENT: curatedItems is
    // the MEMBERSHIP statement, the pid pointer (written by the listing router) is
    // the LOOKUP that resolves it.
    // ═══ PUBLISH-PRICE-1 — THE SERVICE SIGNS HER PRICE, THE APP NEVER DOES ═══
    //
    // The app sends the MARKUP SHE CHOSE and nothing else about money. Here, at the
    // boundary where an untrusted caller exists, the live base is read through the
    // OFFER binding and `customerPriceFcfa = basePrice + markup` is computed. Any
    // `customerPriceFcfa` or `offerVersion` that ARRIVED on the request is DISCARDED
    // — the derived values overwrite them, so the app cannot author a signed amount
    // even by sending one, and a stale `offerVersion` cannot ride in either.
    //
    // SUPPLY UNREACHABLE ⇒ REFUSE (founder ruling). 409, never a fallback: signing
    // against a cached or app-supplied base is how a buyer gets charged a price
    // nobody authorised. A refusal she can retry is the correct failure.
    if (request.method === 'POST' && pathname === '/listings') {
      const cmd = (await request.clone().json().catch(() => null)) as
        | { storefrontId?: string; productVersionId?: string; markup?: unknown; customerPriceFcfa?: unknown }
        | null;
      if (cmd === null || typeof cmd.productVersionId !== 'string' || cmd.productVersionId === '') {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      // ═══ MONEY-SHAPE-1 — A SUPPLIED PRICE IS REFUSED, NOT DISCARDED ═══
      //
      // PUBLISH-PRICE-1 silently dropped an inbound `customerPriceFcfa` and answered
      // 200. That is a caller sending a money value, being ignored, and never
      // learning it — the same shape as a success message that cannot fail. The
      // price is DERIVED here; a caller who supplies one has a wrong model of who
      // owns the amount, and the honest answer is to say so.
      //
      // SAFE AT THE BOUNDARY ONLY: `services/attribution-service` (FROZEN VAULT)
      // publishes through the IN-MEMORY REGISTRY, never over HTTP, so this refusal
      // cannot reach it — VERIFIED, not assumed (`premiere-commande-reelle.e2e.test
      // .ts:92` calls `listings.publish({…})` directly on `ListingRegistry`). The
      // pure core still accepts the field, so the frozen path is untouched.
      if ('customerPriceFcfa' in cmd) {
        return Response.json({ error: 'price_not_accepted' }, { status: 400 });
      }
      // « Stock vérifié au hub » is Boutik+'s hub mark to give, never a
      // reseller's to send: refused by name, like a supplied price.
      if ('stockAssurance' in cmd) {
        return Response.json({ error: 'stock_assurance_not_accepted' }, { status: 400 });
      }
      /**
       * ═══ NO BOUTIQUE, NO PUBLICATION (founder ruling 2026-08-11) ═══
       *
       * A verifier walked this: `decidePublish` never checks that a storefront
       * exists, and the MEMBERSHIP write that follows answers `absent` at HTTP
       * 200 — which this root then ignored. So a reseller who had not yet put
       * her boutique online could publish, be told « C'est ajouté à votre
       * vitrine », and have it in no vitrine at all: a success message that
       * cannot fail, over a product no buyer could ever reach.
       *
       * THE CHECK IS BEFORE THE PUBLISH, not after. Publishing first and
       * undoing on `absent` would mean a signed listing existing for a moment
       * with no shop behind it, and an undo that can itself fail. Refusing
       * first leaves nothing to undo.
       *
       * IT REFUSES ONLY ON A DEFINITE 404. An unreachable or erroring shop read
       * is NOT « she has no shop » — that would take publishing down for
       * everyone on a hiccup — so anything but a clean not-found falls through
       * and the pre-existing behaviour stands.
       */
      if (typeof cmd.storefrontId === 'string' && cmd.storefrontId !== '') {
        const shop = await sfRouter
          .fetch(new Request(`https://do/storefronts/${encodeURIComponent(cmd.storefrontId)}`), env)
          .catch(() => undefined);
        if (shop !== undefined && shop.status === 404) {
          return Response.json({ error: 'storefront_absent' }, { status: 409 });
        }
      }
      const signed = signPrice(await resolveSupplySource(env).economics(cmd.productVersionId), cmd.markup);
      if (signed.status !== 'signed') {
        // The reason is NAMED, not collapsed: each needs a different response from
        // whoever is looking — retry, fix the amount, or lower it under the cap.
        return Response.json(
          { error: signed.status, ...(signed.status === 'markup_over_cap' ? { cap: signed.cap } : {}) },
          { status: signed.status === 'supply_unavailable' ? 409 : 400 },
        );
      }
      const priced = new Request(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify({
          ...cmd,
          customerPriceFcfa: signed.customerPriceFcfa, // DERIVED HERE from the live base
          offerVersion: signed.offerVersion, // from the SAME live projection
          // MONEY-SHAPE-1 — C frozen from the SAME projection that priced the buyer's
          // side, so both halves of the artifact are signed against one reading.
          resellerCommission: signed.resellerCommission,
        }),
      });
      const res = await lstRouter.fetch(priced, env);
      const decision = (await res.clone().json().catch(() => null)) as { status?: string } | null;
      /**
       * ═══ RE-AJOUT (founder bug, 2026-08-13) — AN IDEMPOTENT PUBLISH STATES
       * MEMBERSHIP TOO ═══
       *
       * « When I add a product to ma vitrine, remove it and trying t re-add it,
       * it says the product exist already » — over an EMPTY vitrine. The app
       * pins every publish of a product to ONE command id (deliberate: a re-tap
       * stays idempotent, and the deferred re-price road stays closed), so a
       * re-add after « Retirer de ma vitrine » replays `idempotent` here — and
       * this append used to run only on `published`, so the product could never
       * return. « Publish states membership » is this root's own law; a replay
       * is still a publish, so it states it too. The listing itself is NOT
       * re-signed — the product returns at the marge that add signed.
       * CHANGER-MARGE-1: a price change travels under a command id of its own,
       * so once she has changed it the stored command is no longer the add's,
       * and a re-add is a NEW publish — the next version, at the marge the add
       * carries, answered `published` (never a replay of an older price).
       */
      if (
        (decision?.status === 'published' || decision?.status === 'idempotent') &&
        cmd?.storefrontId &&
        cmd?.productVersionId
      ) {
        const added = await sfRouter.fetch(
          new Request(`https://do/storefronts/${encodeURIComponent(cmd.storefrontId)}/items`, {
            method: 'POST',
            // DURCISSEMENT-SERVICE-1 (F-65) — no `at`: the storefront router stamps it.
            body: JSON.stringify({ pid: cmd.productVersionId }),
          }),
          env,
        );
        /**
         * THE MEMBERSHIP ANSWER IS READ, not thrown away. The pre-check above
         * makes `absent` nearly unreachable, but « nearly » is what the shop
         * being deleted between the two calls costs — and a publish that
         * reports success while the product is in no shop is the exact lie
         * this ruling closes. Named so she is told, rather than left to
         * discover an empty vitrine.
         */
        const membership = (await added.json().catch(() => null)) as
          | { status?: string; storefront?: unknown }
          | null;
        if (membership?.status === 'absent') {
          return Response.json({ error: 'storefront_absent' }, { status: 409 });
        }
        /**
         * RE-AJOUT, the answer's half: an IDEMPOTENT publish whose append
         * genuinely ADDED (the product was gone — a re-add after removal)
         * says so: `remise: true`, with the post-add shop off the decider's
         * own answer (the removeItem precedent — the shop comes off the
         * write, never a second read). An idempotent replay whose append
         * answered `already_present` keeps today's body EXACTLY — `remise`
         * appears only when something actually returned. A `published`
         * answer keeps today's body exactly, too.
         */
        if (decision.status === 'idempotent' && membership?.status === 'added') {
          const replay = (await res.json().catch(() => null)) as Record<string, unknown> | null;
          return Response.json(
            {
              ...(replay ?? { status: 'idempotent' }),
              remise: true,
              ...(membership.storefront !== undefined ? { storefront: membership.storefront } : {}),
            },
            { status: res.status },
          );
        }
      }
      return res;
    }
    if (pathname === '/listings' || pathname.startsWith('/listings/')) return lstRouter.fetch(request, env);
    // Service surfaces (POST /media/upload · GET /s/{slug} · GET /media/{key} ·
    // health) → handleRequest, with the SHIM: DurableStorefrontStore reaches the
    // storefront DO by fetch, resolved here against the DO namespace.
    const serviceEnv: StorefrontServiceEnv = {
      ...(env.BUCKET !== undefined ? { BUCKET: env.BUCKET } : {}),
      ...(env.MEDIA_PUBLIC_BASE !== undefined ? { MEDIA_PUBLIC_BASE: env.MEDIA_PUBLIC_BASE } : {}),
      ...(env.STOREFRONT_GCS_BUCKET !== undefined ? { STOREFRONT_GCS_BUCKET: env.STOREFRONT_GCS_BUCKET } : {}),
      ...(env.STOREFRONT_GCS_TOKEN !== undefined ? { STOREFRONT_GCS_TOKEN: env.STOREFRONT_GCS_TOKEN } : {}),
      ...(env.STOREFRONT_GCS_PUBLIC_BASE !== undefined ? { STOREFRONT_GCS_PUBLIC_BASE: env.STOREFRONT_GCS_PUBLIC_BASE } : {}),
      ...(env.OFFER !== undefined ? { OFFER: env.OFFER } : {}),
      ...(env.PRODUCT_MEDIA_BASE !== undefined ? { PRODUCT_MEDIA_BASE: env.PRODUCT_MEDIA_BASE } : {}),
      ...(env.SUPPLY_READ_SECRET !== undefined ? { SUPPLY_READ_SECRET: env.SUPPLY_READ_SECRET } : {}),
      STOREFRONT_DO: { fetch: (req: Request): Promise<Response> => sfRouter.fetch(req, env) },
      // The JOIN reaches the listing DO through the SAME shim pattern. Internal:
      // the public /listings* surface stays key-gated above (LISTING-READ-GATE-1).
      LISTING_DO: { fetch: (req: Request): Promise<Response> => lstRouter.fetch(req, env) },
      // CUSTODY-ARMED-SIGNAL (audit E6) — presence only, computed HERE so the
      // secret values never enter the service env (the explicit-grant law:
      // health needs « set or unset », so that is all it is handed).
      CUSTODY_WIRES: {
        seraIntakeBase: (env.SERA_INTAKE_BASE ?? '') !== '',
        seraIntakeSecret: (env.SERA_INTAKE_SECRET ?? '') !== '',
        shopArmSecret: (env.SHOP_ARM_SECRET ?? '') !== '',
        seraProgressSecret: (env.SERA_PROGRESS_SECRET ?? '') !== '',
      },
      // PBKDF2-HAUSSE-1 — the probe the deploy smoke asks (`/health?pbkdf2=1`):
      // one derivation at the current count, so the LIVE runtime says whether it
      // accepts the raise before any reseller's login can meet a refusal.
      PBKDF2_SONDE: sondePbkdf2,
      // CONTACT-WHATSAPP-1 — the owner-contact port over the accounts book's
      // internal /contact-of: the phone of an ACTIVE account, or undefined for
      // everything else (no compte, paused, pending, transport failure — the
      // boutique read renders unchanged on all of them). The port carries the
      // ONE field the join needs, never the account record.
      // PAUSE-VENTE-1 — the access port over the book's internal /state-of:
      // TRUE only on a positive « paused » for the shop's owner, so her page
      // answers the designed pause instead of her products. False on every
      // hiccup (the port's own law), and absent when the book is unbound. Both
      // book reads on her page stop at the buyer-path read's ceiling: a book
      // busy with password work is a hiccup, never a page that hangs.
      ...(env.COMPTES !== undefined
        ? { ACCES: { enPause: (resellerId: string): Promise<boolean> => compteEnPause(env, resellerId, AbortSignal.timeout(SUPPLY_READ_TIMEOUT_MS)) } }
        : {}),
      // VITRINE-VRAIE-1 (SP8) — her delivered-sales count from her feed book;
      // `undefined` on any hiccup, so the page claims nothing it could not read.
      ...(env.RESELLER !== undefined
        ? {
            LIVREES: {
              compte: async (resellerId: string): Promise<number | undefined> => {
                const res = await env
                  .RESELLER!.get(env.RESELLER!.idFromName(RESELLER_FEED_NAME))
                  .fetch(new Request('https://do/livrees', { method: 'POST', body: JSON.stringify({ resellerId }) }))
                  .catch(() => undefined);
                if (res === undefined || !res.ok) return undefined;
                const body = (await res.json().catch(() => null)) as { compte?: unknown } | null;
                return typeof body?.compte === 'number' && Number.isInteger(body.compte) && body.compte >= 0 ? body.compte : undefined;
              },
            },
          }
        : {}),
      ...(env.COMPTES !== undefined
        ? {
            CONTACT: {
              whatsappOf: async (resellerId: string): Promise<string | undefined> => {
                const res = await env
                  .COMPTES!.get(env.COMPTES!.idFromName(RESELLER_ACCOUNTS_NAME))
                  .fetch(new Request('https://do/contact-of', { method: 'POST', body: JSON.stringify({ accountId: resellerId }), signal: AbortSignal.timeout(SUPPLY_READ_TIMEOUT_MS) }))
                  .catch(() => undefined);
                if (res === undefined || !res.ok) return undefined;
                const body = (await res.json().catch(() => null)) as { phone?: unknown } | null;
                return typeof body?.phone === 'string' && body.phone !== '' ? body.phone : undefined;
              },
            },
          }
        : {}),
    };
    return handleRequest(request, serviceEnv);
}

/**
 * MESSAGES-PARTAGES — the field a canon parse refused, named so the sender's
 * own log says what to fix: a field the shape does not know, by its key, else
 * the first field it found wrong. A union is read through its closest form,
 * the one with the fewest faults.
 */
interface Ecart {
  readonly code: string;
  readonly path: readonly PropertyKey[];
  readonly keys?: readonly string[];
  readonly errors?: readonly (readonly Ecart[])[];
}
function cheminRefuse(ecarts: readonly Ecart[], base: readonly PropertyKey[]): readonly PropertyKey[] {
  const inconnu = ecarts.find((e) => e.code === 'unrecognized_keys' && e.keys !== undefined && e.keys.length > 0);
  if (inconnu !== undefined) return [...base, ...inconnu.path, inconnu.keys![0]!];
  const premier = ecarts[0];
  if (premier === undefined) return base;
  const formes = premier.errors ?? [];
  if (formes.length > 0) {
    const proche = formes.reduce((a, b) => (b.length < a.length ? b : a));
    return cheminRefuse(proche, [...base, ...premier.path]);
  }
  return [...base, ...premier.path];
}
const champRefuse = (ecarts: readonly Ecart[]): string => cheminRefuse(ecarts, []).map(String).join('.');

/**
 * RESELLER-AUTH-1 — the caller's ACTIVE session, or nobody. Only an `SPS-`
 * bearer is consulted: key C and the progress secret ride the same header on
 * routes answered above this gate (the old `SP-` feed codes are retired,
 * CODES-RETIRES-1). Pending and paused accounts resolve to nobody — the state the
 * founder set outranks the credential she holds, here as on every read.
 */
async function sessionActive(request: Request, env: Env): Promise<{ accountId: string } | undefined> {
  const auth = request.headers.get('Authorization') ?? '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : '';
  if (!bearer.startsWith('SPS-')) return undefined;
  const compte = await resoudreCompte(env, bearer);
  return compte !== undefined && compte.state === 'active' ? { accountId: compte.accountId } : undefined;
}

/** Is this shop hers? Absent, unreadable and foreign all answer the same `false`. */
async function saBoutique(env: Env, accountId: string, storefrontId: string): Promise<boolean> {
  const res = await sfRouter
    .fetch(new Request(`https://do/storefronts/${encodeURIComponent(storefrontId)}`), env)
    .catch(() => undefined);
  if (res === undefined || res.status !== 200) return false;
  const shop = (await res.json().catch(() => null)) as { resellerId?: unknown } | null;
  return shop?.resellerId === accountId;
}

/** ONE mute not-found for everything that is not hers — never an oracle. */
const pasLaSienne = (): Response => Response.json({ error: 'not_found' }, { status: 404 });


/** Is this listing hers? Absent (a new id) is `true`; foreign or unreadable is `false`. */
async function saListeOuLibre(env: Env, accountId: string, listingId: string): Promise<boolean> {
  const res = await lstRouter
    .fetch(new Request(`https://do/listings/${encodeURIComponent(listingId)}`), env)
    .catch(() => undefined);
  if (res === undefined) return false;
  if (res.status === 404) return true;
  if (res.status !== 200) return false;
  const listing = (await res.json().catch(() => null)) as { resellerId?: unknown } | null;
  return listing?.resellerId === accountId;
}

/** Her list: her one shop if it exists and is hers, in the directory's row shape. */
async function saListe(
  env: Env,
  accountId: string,
): Promise<{ id: string; slug: string; name: string; discoverable: boolean; resellerId: string }[]> {
  const chiffres = /^rs-(\d{4})$/.exec(accountId)?.[1];
  if (chiffres === undefined) return [];
  const res = await sfRouter.fetch(new Request(`https://do/storefronts/sf-${chiffres}`), env);
  if (res.status !== 200) return [];
  const sf = (await res.json().catch(() => null)) as
    | { id?: unknown; slug?: unknown; name?: unknown; discoverable?: unknown; resellerId?: unknown }
    | null;
  if (sf === null || sf.resellerId !== accountId || typeof sf.id !== 'string' || typeof sf.slug !== 'string' || typeof sf.name !== 'string') {
    return [];
  }
  return [{ id: sf.id, slug: sf.slug, name: sf.name, discoverable: sf.discoverable === true, resellerId: accountId }];
}

/**
 * RESELLER-AUTH-1 — the ownership rule, route by route, for a caller WITH a
 * session. `null` means « proceed ». A shop she creates must carry her own
 * account id (403 `not_owner` — there is no target to be mute about); every
 * act on an existing shop, listing or by-pid read must land on a shop that is
 * hers; the media upload names its shop in the query and that shop must be
 * hers; only the supply read needs the active session alone, because it is
 * the same catalogue for every admitted reseller.
 */
async function refuserHorsPropriete(
  appelante: { accountId: string },
  request: Request,
  pathname: string,
  env: Env,
): Promise<Response | null> {
  if (request.method === 'POST' && pathname === '/storefronts') {
    const cmd = (await request.clone().json().catch(() => null)) as { resellerId?: unknown; id?: unknown; shortCode?: unknown } | null;
    if (cmd?.resellerId !== appelante.accountId) return Response.json({ error: 'not_owner' }, { status: 403 });
    // VERIFIER (a2a): the core answers a COLLIDING id with the existing shop in
    // the body — the very object the by-id read is muted to hide. An id that
    // already belongs to someone else is therefore nobody's here; her own
    // (the idempotent re-create) and a free id go through.
    if (typeof cmd.id !== 'string' || cmd.id === '') return Response.json({ error: 'malformed' }, { status: 400 });
    // Her shop carries her own number: `sf-{the digits of her rs- id}`, its
    // short code ending in the same digits. Decided from the session alone,
    // BEFORE the existence read, so the answer is the same whether the named
    // shop exists or not.
    const chiffres = /^rs-(\d{4})$/.exec(appelante.accountId)?.[1];
    if (
      chiffres === undefined ||
      cmd.id !== `sf-${chiffres}` ||
      typeof cmd.shortCode !== 'string' ||
      !cmd.shortCode.endsWith(`-${chiffres}`)
    ) {
      return Response.json({ error: 'not_owner' }, { status: 403 });
    }
    const existante = await sfRouter
      .fetch(new Request(`https://do/storefronts/${encodeURIComponent(cmd.id)}`), env)
      .catch(() => undefined);
    if (existante === undefined) return pasLaSienne();
    if (existante.status === 200) {
      const shop = (await existante.json().catch(() => null)) as { resellerId?: unknown } | null;
      if (shop?.resellerId !== appelante.accountId) return pasLaSienne();
    }
    return null;
  }
  // VERIFIER (a2a): the upload is not a blob she later attaches — `handleMediaUpload`
  // itself points the shop in its query at the stored bytes (cover, avatar, voice)
  // through the router directly. So the shop in the query must be hers.
  if (request.method === 'POST' && pathname === '/media/upload') {
    const storefrontId = new URL(request.url).searchParams.get('storefrontId');
    if (storefrontId === null || storefrontId === '') return Response.json({ error: 'malformed' }, { status: 400 });
    return (await saBoutique(env, appelante.accountId, storefrontId)) ? null : pasLaSienne();
  }
  let m = /^\/storefronts\/([^/]+)(?:\/.*)?$/.exec(pathname);
  if (m) {
    const id = decodeSur(m[1]!);
    return id !== null && (await saBoutique(env, appelante.accountId, id)) ? null : pasLaSienne();
  }
  if (request.method === 'POST' && pathname === '/listings') {
    const cmd = (await request.clone().json().catch(() => null)) as
      | { storefrontId?: unknown; resellerId?: unknown; listingId?: unknown; productVersionId?: unknown }
      | null;
    // With an identity in hand, a publish that names no shop is a signed price
    // with no vitrine behind it — the NO-BOUTIQUE ruling, refused by name.
    if (typeof cmd?.storefrontId !== 'string' || cmd.storefrontId === '') {
      return Response.json({ error: 'malformed' }, { status: 400 });
    }
    if (typeof cmd.listingId !== 'string' || cmd.listingId === '') {
      return Response.json({ error: 'malformed' }, { status: 400 });
    }
    // The listing's payee is HER — SP-I01 locks every order's resellerId from
    // this artifact, so a listing naming anyone else would route her sales away.
    if (cmd.resellerId !== appelante.accountId) return Response.json({ error: 'not_owner' }, { status: 403 });
    // A command with no product is the publish's own `malformed`, answered
    // here, before any shop or listing is read, so the answer is the same
    // whatever lives under the id it names.
    if (typeof cmd.productVersionId !== 'string' || cmd.productVersionId === '') {
      return Response.json({ error: 'malformed' }, { status: 400 });
    }
    // COMPTES-PORTE-1 — a listing's id is `lst-{the shop}-{the product}`, the
    // one id her app derives (`listingIdFor`). Any other id could be the one
    // another reseller's app derives for her own shop tomorrow, so it is
    // refused from the command alone, before anything is read.
    if (cmd.listingId !== `lst-${cmd.storefrontId}-${cmd.productVersionId}`) {
      return Response.json({ error: 'not_owner' }, { status: 403 });
    }
    if (!(await saBoutique(env, appelante.accountId, cmd.storefrontId))) {
      // « No boutique, no publication » (founder ruling 2026-08-11) names HER
      // next step: when the shop she names is her OWN id — `sf-{the digits of
      // her rs- id}`, the only id she can ever create — and it is not there
      // yet, she is told to create it first. Decided from the session alone,
      // so it tells nobody anything about a shop that is not hers; every
      // other id, and her own on anything but a definite not-found, stays mute.
      const chiffres = /^rs-(\d{4})$/.exec(appelante.accountId)?.[1];
      if (chiffres !== undefined && cmd.storefrontId === `sf-${chiffres}`) {
        const sienne = await sfRouter
          .fetch(new Request(`https://do/storefronts/${encodeURIComponent(cmd.storefrontId)}`), env)
          .catch(() => undefined);
        if (sienne?.status === 404) return Response.json({ error: 'storefront_absent' }, { status: 409 });
      }
      return pasLaSienne();
    }
    // VERIFIER (a2a): a publish is also a REWRITE of whatever already lives under
    // `listingId` (version N+1, or the idempotent replay of its command). Ids are
    // derivable, so an existing listing must be hers — or the id is nobody's.
    return (await saListeOuLibre(env, appelante.accountId, cmd.listingId)) ? null : pasLaSienne();
  }
  m = /^\/listings\/by-pid\/([^/]+)\/[^/]+(?:\/economics)?$/.exec(pathname);
  if (m) {
    const id = decodeSur(m[1]!);
    return id !== null && (await saBoutique(env, appelante.accountId, id)) ? null : pasLaSienne();
  }
  m = /^\/listings\/([^/]+)(?:\/hide)?$/.exec(pathname);
  if (m) {
    // A listing by id is owned by its PAYEE: the canon artifact carries her
    // `resellerId` (the id SP-I01 locks every order to) and, past this gate,
    // a publish can only ever carry the caller's own. Absent, foreign, or
    // unreadable answer the same mute not-found.
    const id = decodeSur(m[1]!);
    if (id === null) return pasLaSienne();
    const res = await lstRouter
      .fetch(new Request(`https://do/listings/${encodeURIComponent(id)}`), env)
      .catch(() => undefined);
    if (res === undefined || res.status !== 200) return pasLaSienne();
    const listing = (await res.json().catch(() => null)) as { resellerId?: unknown } | null;
    return listing?.resellerId === appelante.accountId ? null : pasLaSienne();
  }
  return null;
}

/**
 * SP3.3a — COPY A DECIDED HOLD INTO THE ORDER THAT WILL BE ASKED ABOUT IT.
 *
 * Reads only values that already crossed this boundary: the quote id from the
 * path, the holder from the request the caller sent, the reservation id and the
 * expiry from the answer `CheckoutDO` just gave. It computes nothing, decides
 * nothing, and carries NO MONEY — a receipt is four strings.
 *
 * TOTAL AND SILENT ON FAILURE, deliberately — and this is load-bearing, not
 * politeness: it runs AFTER the buyer's reservation has already succeeded, so
 * anything it could throw (a Worker deployed before the `ORDER` migration ran, a
 * body that will not re-read) would turn her 200 into a 500 for a hold she
 * actually has. The cost of a lost copy is that the ORDER refuses
 * `quote_not_reserved` until the next reserve (which is idempotent and rewrites
 * it) — a refusal, never a wrong success.
 */
/**
 * RF-1a — the reseller app is Expo (native shell today, web preview
 * tomorrow), so there is no single browser origin to pin the way the
 * console's exact-origin stamp does. `*` is safe HERE on the same terms the
 * checkout wire states: this Worker holds no cookie and no ambient
 * credential, and this route answers ONLY to a personal Bearer code the page
 * must knowingly attach. THE TRIPWIRE: the day any cookie or session enters
 * this Worker, `*` stops being safe and this comment is the review flag.
 */
function withResellerCors(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function resellerPreflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      // RESELLER-ACCOUNTS-1b — the account routes are POSTs on this same
      // public reseller surface; granting the METHOD grants nothing, every
      // route still authenticates its own way (session, code, or key C).
      'Access-Control-Allow-Methods': 'GET, POST',
      'Access-Control-Allow-Headers': 'Accept, Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
    },
  });
}

/**
 * BC-1a — the dispatch view is served to the founder's CONSOLE, which lives on
 * its own Pages origin — a different reader from the buyer PWA, so its own
 * exact-origin stamp (never `*`: this route answers with buyer contact).
 */
const DISPATCH_CORS_ORIGIN = 'https://boutik-plus-web.pages.dev';

/**
 * RF-1a (verifier B3) — the fan-out ceiling. Workers cap subrequests per
 * request (50 on the free plan); past it every remaining `fetch` throws. A
 * bound WELL under that, with the overflow declared as unread rather than
 * dropped, is the difference between « we showed you part » and a silent lie.
 * Her older sales are not lost — they are simply not in this answer, and the
 * answer says so.
 */
const MAX_FEED_FANOUT = 40;

/**
 * The cap, with a TEST KNOB THAT CAN ONLY LOWER IT — the same clamped shape
 * `READINESS_TTL_MS` uses in Boutik+, and for the same reason: truncation is
 * otherwise observable only by building 41 real confirmed orders, so it went
 * untested and a mutation removing the cap stayed green. Clamped, a typo in
 * the environment can shorten her page but can never raise the ceiling above
 * the subrequest budget.
 */
/**
 * SUIVI-PAGES-1 (AUDIT-B+2 F-72) — THE REVENDEUSES BOARD, ONE PAGE PER REQUEST.
 *
 * The whole-board read kept the NEWEST 50 accounts (pending sign-ups
 * included — and the public sign-up is limited per address only), so the
 * oldest accounts, the ones with sales, fell off with no flag; and its one
 * budget ran out around 38 lifetime sales. A page spends the SAME budget —
 * the roster, the feed, then one read per order — and says where to resume:
 * `next` is `{accountId}~{the last sale read}`, so a page may stop in the
 * middle of one account's sales and the next page picks up exactly there.
 *
 * HER SALES ARE READ OLDEST FIRST AND THE CURSOR NAMES A SALE, NEVER A
 * POSITION (the slice's verifier, MAJOR 1). The feed answers newest first, so
 * a sale confirmed between two pages landed at position 0 and pushed every
 * other one down: a position-cursor re-read the sale page one had read and
 * never read the new one — a wrong total shown as a whole row. Oldest first,
 * a new sale lands AFTER the cursor and is read once; a cursor sale that is
 * gone answers 409 like a lost account.
 *
 * ACTIVE ACCOUNTS FIRST (then paused, then still waiting), oldest first
 * within each: the budget goes to the accounts that sell. Every line is a
 * PART: the console sums an account's lines across pages; `suite` says more
 * of that account's sales are on the next page, and `incomplet` that a sale
 * could not be read at all (never fixed by paging — said on her row).
 * A cursor whose account left the roster answers 409 `curseur_perdu`: the
 * console starts again rather than guess.
 */
async function suiviPagine(
  env: Env,
  comptesNs: DurableObjectNamespace,
  feedNs: DurableObjectNamespace,
  cursor: string | null,
): Promise<Response> {
  let budget = feedFanoutMax(env);
  budget -= 1; // the roster
  const listRes = await comptesNs.get(comptesNs.idFromName(RESELLER_ACCOUNTS_NAME)).fetch(new Request('https://do/accounts'));
  const list = (await listRes.json().catch(() => null)) as
    | { ok?: boolean; accounts?: { accountId: string; name: string; state: string; createdAt?: string }[] }
    | null;
  if (list?.ok !== true || !Array.isArray(list.accounts)) {
    return Response.json({ ok: false, reason: 'unreadable' }, { status: 502 });
  }
  const rang = (s: string): number => (s === 'active' ? 0 : s === 'paused' ? 1 : 2);
  const ordre = [...list.accounts].sort(
    (a, b) => rang(a.state) - rang(b.state) || ((a.createdAt ?? '') < (b.createdAt ?? '') ? -1 : (a.createdAt ?? '') > (b.createdAt ?? '') ? 1 : 0) || (a.accountId < b.accountId ? -1 : 1),
  );
  let debut = 0;
  let apres = '';
  if (cursor !== null && cursor !== '') {
    const at = cursor.indexOf('~');
    const id = at < 0 ? cursor : cursor.slice(0, at);
    apres = at < 0 ? '' : cursor.slice(at + 1);
    debut = ordre.findIndex((a) => a.accountId === id);
    if (debut < 0) return Response.json({ ok: false, reason: 'curseur_perdu' }, { status: 409 });
  }
  // the feed answers at most 50 accounts per read
  const lot = ordre.slice(debut, debut + 50);
  budget -= 1; // the feed, ONE read for every account of this page
  const feuille = await feedNs.get(feedNs.idFromName(RESELLER_FEED_NAME))
    .fetch(new Request('https://do/rows-for-many', { method: 'POST', body: JSON.stringify({ resellerIds: lot.map((a) => a.accountId) }) }))
    .then((r) => r.json() as Promise<{ ok?: boolean; rows?: Record<string, { orderId: string }[]> }>)
    .catch(() => null);
  // A page is whole or it fails: a board half-read here would be served as the truth there.
  if (feuille?.ok !== true || feuille.rows === undefined) return Response.json({ ok: false, reason: 'unreadable' }, { status: 502 });

  const lignes: unknown[] = [];
  let next: string | undefined;
  for (let k = 0; k < lot.length; k += 1) {
    const acc = lot[k]!;
    const recues = feuille.rows[acc.accountId];
    if (!Array.isArray(recues)) {
      lignes.push({ accountId: acc.accountId, name: acc.name, state: acc.state, ventes: 0, netFcfa: 0, incomplet: true });
      continue;
    }
    const rows = [...recues].reverse(); // oldest first — see the note above
    let depart = 0;
    if (k === 0 && apres !== '') {
      const i = rows.findIndex((r) => r.orderId === apres);
      if (i < 0) return Response.json({ ok: false, reason: 'curseur_perdu' }, { status: 409 });
      depart = i + 1;
    }
    let lu = depart;
    const compte = compteSuivi();
    let incomplet = false;
    while (lu < rows.length && budget > 0) {
      budget -= 1;
      const row = rows[lu]!;
      lu += 1;
      try {
        const res = await env.ORDER.get(env.ORDER.idFromName(row.orderId)).fetch(
          new Request(`https://do/entry/reseller/${encodeURIComponent(acc.accountId)}`),
        );
        const projected = projectVente((await res.json().catch(() => null)) as Record<string, unknown> | null);
        if (projected === null) { incomplet = true; continue; }
        compte.ajouter(projected);
      } catch {
        incomplet = true;
      }
    }
    const reste = lu < rows.length;
    // An account this page could not even start is left to the next page whole.
    if (!(reste && lu === depart)) {
      lignes.push({ accountId: acc.accountId, name: acc.name, state: acc.state, ...compte.champs(), incomplet, ...(reste ? { suite: true } : {}) });
    }
    if (reste) { next = `${acc.accountId}~${lu > 0 ? rows[lu - 1]!.orderId : ''}`; break; }
  }
  if (next === undefined && debut + lot.length < ordre.length) next = `${ordre[debut + lot.length]!.accountId}~`;
  return Response.json({ ok: true, lignes, total: ordre.length, ...(next !== undefined ? { next } : {}) });
}

/**
 * LE SUIVI (Boutik+ AUDIT-B+2 F-71) — HER BOOK'S RULE, on the founder's board.
 * A confirmed sale whose commission §6.5 holds (`lienProche`, not cleared —
 * under review, or a violation whose commission stays with the platform) is
 * on her `Held` rung, never her locked money (`reseller-app gains-model.ts`
 * `lienRetenu`). The board counted it as a sale and as a net, and ranked her
 * up for it. It is now counted apart, copied not recomputed (SP-I04), and the
 * key is ABSENT when there is none — never a zero standing in for nothing.
 * `misesDeCote` is her book's own word (« mis de côté le temps d'une
 * vérification »), the word the founder's console shows too.
 */
function compteSuivi(): { ajouter: (p: Record<string, unknown>) => void; champs: () => Record<string, unknown> } {
  let ventes = 0;
  let net = 0;
  let misesDeCote = 0;
  let netMisDeCote = 0;
  return {
    ajouter(p) {
      if (p['state'] !== 'confirmed' || typeof p['resellerNet'] !== 'number') return;
      // A sale that ended before delivery is counted nowhere — her own book's rule.
      if (p['refusee'] === true) return;
      const lien = p['lienProche'] as { resolution?: unknown } | undefined;
      if (lien !== undefined && lien.resolution !== 'clear') {
        misesDeCote += 1;
        netMisDeCote += p['resellerNet'];
        return;
      }
      ventes += 1;
      net += p['resellerNet'];
    },
    champs: () => ({ ventes, netFcfa: net, ...(misesDeCote > 0 ? { misesDeCote: { n: misesDeCote, netFcfa: netMisDeCote } } : {}) }),
  };
}

function feedFanoutMax(env: Env): number {
  const raw = Number((env as { FEED_FANOUT_MAX?: string }).FEED_FANOUT_MAX);
  if (!Number.isInteger(raw) || raw < 1) return MAX_FEED_FANOUT;
  return Math.min(raw, MAX_FEED_FANOUT);
}

/**
 * RF-1a (verifier M7) — RE-PROJECT AT THE ROUTER. The OrderDO's projection is
 * already a literal allowlist, but forwarding its object whole made that the
 * only thing standing between a future OrderDO field and her wire. This
 * rebuilds the row field by field and drops anything that does not typecheck,
 * so a row can never reach her half-formed and a new field upstream can never
 * ride out of here by accident. `ok`/`exists` are routing facts and stay here.
 */
function projectVente(v: Record<string, unknown> | null): Record<string, unknown> | null {
  if (v === null || v['ok'] !== true || v['exists'] !== true) return null;
  const { orderId, state, createdAt, resellerNet, productVersionId } = v;
  if (typeof orderId !== 'string' || orderId === '') return null;
  if (typeof state !== 'string' || state === '') return null;
  if (typeof createdAt !== 'string' || createdAt === '') return null;
  if (typeof resellerNet !== 'number' || !Number.isInteger(resellerNet)) return null;
  if (typeof productVersionId !== 'string') return null;
  /**
   * READINESS-RETURN-1c — the preparation instants, carried ONLY when present
   * and only when they are strings. Absent stays absent: « not yet » is a real
   * state on her screen and must never be filled in with a default.
   */
  const acceptedAt = v['acceptedAt'];
  const readyAt = v['readyAt'];
  const lienProche = lienProcheValide(v['lienProche']);
  return {
    orderId, state, createdAt, resellerNet, productVersionId,
    // VIE-PRIVEE-ACHETEUSE — never the buyer's area. An EMPTY value rides for
    // this release only: a reseller app installed before the update drops a
    // row without the key, and her sale must not vanish from her phone.
    zoneTo: '',
    ...(typeof acceptedAt === 'string' && acceptedAt !== '' ? { acceptedAt } : {}),
    ...(typeof readyAt === 'string' && readyAt !== '' ? { readyAt } : {}),
    // The two settlement facts her « Mes gains » ranks a sale by: Séra
    // validated the delivery, or the order ended before it. Only a literal
    // `true` rides; anything else is « not known », never « no ».
    ...(v['livree'] === true ? { livree: true } : {}),
    ...(v['refusee'] === true ? { refusee: true } : {}),
    // §5.5 Option B — the article is still to be paid at the door. A literal
    // `true` or nothing: never an amount on her wire.
    ...(v['porteDue'] === true ? { porteDue: true } : {}),
    // RELATED-PARTY-1 — §6.5 on her wire, only in the shape the order builds.
    ...(lienProche !== undefined ? { lienProche } : {}),
  };
}

/** RELATED-PARTY-1 — the `lienProche` field exactly as `/entry/reseller/{id}` builds it, or nothing. */
function lienProcheValide(
  raw: unknown,
): { outcome: string; signals: string[]; contestee: boolean; resolution?: string } | undefined {
  if (raw === null || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const { outcome, signals, contestee, resolution } = r;
  if (outcome !== 'auto_void' && outcome !== 'held_for_review') return undefined;
  if (!Array.isArray(signals) || !signals.every((s) => typeof s === 'string')) return undefined;
  if (typeof contestee !== 'boolean') return undefined;
  if (resolution !== undefined && resolution !== 'clear' && resolution !== 'violation') return undefined;
  return { outcome, signals: signals as string[], contestee, ...(resolution !== undefined ? { resolution } : {}) };
}

function withDispatchCors(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', DISPATCH_CORS_ORIGIN);
  headers.set('Vary', 'Origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** The order's internal phone read for her ladder: her number, and nothing else. */
async function telephoneEchelle(env: Env, orderId: string): Promise<{ phone: unknown } | undefined> {
  const res = await env.ORDER.get(env.ORDER.idFromName(orderId)).fetch(new Request('https://do/entry/telephone-echelle'));
  const lu = (await res.json().catch(() => null)) as { ok?: boolean; exists?: boolean; phone?: unknown } | null;
  if (lu?.ok !== true || lu.exists !== true) return undefined;
  return { phone: lu.phone };
}

/** The order's internal read for the founder's refusal doors: Séra's word on it, its bag (this order first), and that word's instant. */
async function refusColis(
  env: Env,
  orderId: string,
): Promise<{ refuseeParAcheteuse: boolean; colis: string[]; refusAt?: string } | undefined> {
  const res = await env.ORDER.get(env.ORDER.idFromName(orderId)).fetch(new Request('https://do/entry/refus-colis'));
  const lu = (await res.json().catch(() => null)) as
    | { ok?: boolean; exists?: boolean; refuseeParAcheteuse?: unknown; colis?: unknown; refusAt?: unknown }
    | null;
  if (lu?.ok !== true || lu.exists !== true) return undefined;
  return {
    refuseeParAcheteuse: lu.refuseeParAcheteuse === true,
    colis: Array.isArray(lu.colis) ? (lu.colis as string[]) : [orderId],
    ...(typeof lu.refusAt === 'string' ? { refusAt: lu.refusAt } : {}),
  };
}

/**
 * The fault standing on this order's bag, read on every ladder her number can
 * be under; null when none, or when her number is gone. A ladder that cannot
 * be read answers nothing for this one row — it never takes the founder's
 * other rows down with it.
 */
async function signalementDuColis(env: Env, orderId: string): Promise<unknown> {
  const order = await telephoneEchelle(env, orderId);
  const faits = await refusColis(env, orderId);
  const names = order === undefined || typeof order.phone !== 'string' ? null : ladderNames(order.phone);
  if (faits === undefined || names === null || env.LADDER === undefined) return null;
  for (const name of names) {
    const res = await env.LADDER.get(env.LADDER.idFromName(name))
      .fetch(new Request('https://do/entry/signalement', { method: 'POST', body: JSON.stringify({ orderIds: faits.colis }) }))
      .catch(() => null);
    if (res === null) continue;
    const lu = (await res.json().catch(() => null)) as { signalement?: unknown } | null;
    if (lu?.signalement !== undefined && lu.signalement !== null) return lu.signalement;
  }
  return null;
}

/** SP6.3 — a path segment that is not a decodable id is not an id. Mirrors
 *  `checkout-do.ts`'s own decoder: a lone escape THROWS on `decodeURIComponent`
 *  and an uncaught throw answers 500, which every route in this Worker refuses
 *  to do. A malformed id becomes an honest 404 instead. */
function decodeOrderId(raw: string): string | undefined {
  try {
    const decoded = decodeURIComponent(raw);
    return decoded === '' || decoded.length > 191 ? undefined : decoded;
  } catch {
    return undefined;
  }
}

function dispatchPreflight(methods: 'GET' | 'POST' = 'GET'): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': DISPATCH_CORS_ORIGIN,
      // SP6.3 — the refusal route is a POST on this same door, so the preflight
      // advertises the method the caller is actually about to use. Advertising
      // GET for a POST route is a preflight that passes and a request that then
      // fails in the browser with nothing the console can say about it.
      'Access-Control-Allow-Methods': methods,
      // Authorization: the founder's Bearer — granting the HEADER grants
      // nothing; the route still 401s anything but his key.
      'Access-Control-Allow-Headers': 'Accept, Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
    },
  });
}

/**
 * BC-1a — register one order in the dispatch index, BEST-EFFORT and swallowed
 * on purpose (the reservation mirror's own discipline): the order path, the
 * money path, and the webhook's answer are all untouched by a failed
 * registration; the row is retried at the other moment. The orderId is read
 * from the SAME field the target route itself uses — the create body's
 * `quoteId` (via `orderIdForQuote`) or the webhook payload's `order_id` — so
 * the mirror can never register a row the route would not have addressed.
 */
async function mirrorDispatchRow(env: Env, source: Request): Promise<void> {
  let orderId: string | undefined;
  try {
    const body = (await source.json().catch(() => null)) as Record<string, unknown> | null;
    if (body === null) return;
    if (typeof body['quoteId'] === 'string' && body['quoteId'] !== '') {
      orderId = orderIdForQuote(body['quoteId']);
    } else {
      const payload = body['payload'] as Record<string, unknown> | undefined;
      const fromEvent = payload?.['order_id'];
      if (typeof fromEvent === 'string' && fromEvent !== '') orderId = fromEvent;
    }
    if (orderId === undefined) return;
    // PAYER-TOUT-1 — a confirmation naming a GROUP registers each of its
    // orders: the index lists orders, never a payment.
    if (isGroupId(orderId)) {
      if (env.PAYMENT_GROUP === undefined) return;
      const res = await env.PAYMENT_GROUP.get(env.PAYMENT_GROUP.idFromName(orderId)).fetch(
        new Request('https://do/entry/parts'),
      );
      const parts = (await res.json().catch(() => null)) as { orderIds?: unknown[] } | null;
      await mirrorDispatchRows(env, parts?.orderIds ?? []);
      return;
    }
    await env.DISPATCH.get(env.DISPATCH.idFromName(DISPATCH_INDEX_NAME)).fetch(
      new Request('https://do/register', { method: 'POST', body: JSON.stringify({ orderId }) }),
    );
  } catch (e) {
    // Swallowed on purpose — see above. Nothing downstream depends on this row
    // existing; the dispatch list self-repairs at the next webhook. Said once.
    journalService(orderId).warn('dispatch_mirror_failed', { ...idJournal(orderId), error: nomErreur(e) });
  }
}

/** PAYER-TOUT-1 — the same best-effort registration, for every order of a grouped payment. */
async function mirrorDispatchRows(env: Env, orderIds: readonly unknown[]): Promise<void> {
  for (const orderId of orderIds) {
    if (typeof orderId !== 'string' || orderId === '' || isGroupId(orderId)) continue;
    try {
      await env.DISPATCH.get(env.DISPATCH.idFromName(DISPATCH_INDEX_NAME)).fetch(
        new Request('https://do/register', { method: 'POST', body: JSON.stringify({ orderId }) }),
      );
    } catch (e) {
      // Swallowed on purpose, like its single twin: the next webhook repairs. Said once.
      journalService(orderId).warn('dispatch_mirror_failed', { ...idJournal(orderId), error: nomErreur(e) });
    }
  }
}

async function mirrorReservationReceipt(
  env: Env,
  pathname: string,
  reserveRequest: Request,
  reserveResponse: Response,
): Promise<void> {
  let quoteId: string | undefined;
  try {
    const match = /^\/checkout\/quote\/([^/]+)\/reserve$/.exec(pathname);
    if (match === null) return;
    quoteId = decodeURIComponent(match[1]!);
    const asked = (await reserveRequest.json().catch(() => null)) as { holderRef?: unknown } | null;
    const answered = (await reserveResponse.json().catch(() => null)) as
      | { status?: unknown; reservationId?: unknown; expiresAt?: unknown }
      | null;
    if (asked === null || answered === null) return;
    const { holderRef } = asked;
    const { reservationId, expiresAt } = answered;
    // A hold that is not `reserved`, or that names no expiry, is not a hold this
    // order may be created against. Nothing is written.
    if (answered.status !== 'reserved') return;
    if (typeof holderRef !== 'string' || typeof reservationId !== 'string' || typeof expiresAt !== 'string') {
      return;
    }
    await env.ORDER.get(env.ORDER.idFromName(orderIdForQuote(quoteId))).fetch(
      new Request('https://do/entry/reserved', {
        method: 'POST',
        body: JSON.stringify({ quoteId, reservationId, holderRef, expiresAt }),
      }),
    );
  } catch (e) {
    // Swallowed on purpose — see the paragraph above. The order path fails
    // CLOSED without this copy; the reservation itself is unaffected. Said once.
    const orderId = quoteId === undefined ? undefined : orderIdForQuote(quoteId);
    journalService(orderId).warn('reservation_mirror_failed', { ...idJournal(orderId), error: nomErreur(e) });
  }
}
