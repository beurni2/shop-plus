import { makeHealthFetch, provenance } from '@shop-plus/observability';
import type { ResellerListing, Storefront } from '@platform/contracts';
import { resolveMediaStore, type MediaEnv, type R2ObjectBodyLike } from './media/media-store.js';
import { PETITE_ATTENTE_MS, PETITE_SUFFIXE, StorefrontMediaService, petiteKeyFor, validerPetite, type MediaKind } from './media/service.js';
import { absoluteAssetRefs, joinVitrineProduct, toStorefrontView, whatsappDigits, type VitrineProductRecord } from './customer-projection.js';
import { resolveStorefrontStore, type StorefrontStoreEnv } from './storefront-store.js';
import { resolveSupplySource, type SupplySourceEnv } from './supply-source.js';
import { SUPPLY_COLLECTION_ROUTE, SUPPLY_DIAGNOSTIC_ROUTE, readSupplyCollection } from './supply-collection.js';
import { decodeSur } from './decode-sur.js';

/**
 * storefront-service: Storefront authoring + customer-surface projections (Shop+
 * OWNS Storefront & Attribution, §5.2) + STOREFRONT-MEDIA-BACKING — the
 * through-a-service media backend (cover/avatar/voice upload → validate → store →
 * moderation hold → buyer projection). Canonical shapes are imported from the
 * pin, never redefined.
 */
export const SERVICE_NAME = 'storefront-service';

/** The canonical shapes this service will serve views of. */
export type StorefrontServiceShapes = { storefront: Storefront; resellerListing: ResellerListing };

export * from './customer-projection.js';
export * from './storefront-aggregate.js';
export * from './listing-aggregate.js';
export * from './media/media-store.js';
export * from './media/service.js';

// Silent sink: the combined Worker writes the service's one line per request,
// and the shared handler's own 404 line would name the raw path.
const health = makeHealthFetch(SERVICE_NAME, () => undefined);

/**
 * SERVICE-PROVENANCE-1 — /health answers WHICH BUILD is live (`release`, the git
 * sha) and WHICH WIRE SHAPE it speaks (`canon`, the pinned contracts version).
 * Both are injected at bundle time; an unstamped build answers the honest `dev`.
 *
 * WHY IT IS COMPOSED HERE AND NOT IN THE SHARED HANDLER (a real constraint, not a
 * preference): boutik puts it inside `makeHealthFetch`, but that handler is shared
 * with `services/attribution-service`, which is FROZEN — byte-identical, zero
 * diff — and its health test pins the exact body. Changing the shared handler
 * would force an edit to a frozen file. So the stamp is composed at THIS service's
 * own edge; the shared handler, and therefore every frozen consumer of it, is
 * untouched. Only the 200 carries the fields; the 404 is unchanged.
 */
/**
 * CUSTODY-ARMED-SIGNAL (audit E6) — presence booleans for the three custody
 * wires, composed onto /health's 200. A deploy is deliberately GREEN when these
 * are unset (the deploy-order law: the arm outbox holds and retries, nothing is
 * dropped) — but green-with-a-warning surfaced the stalled state to nobody. The
 * live Worker itself is the one place that KNOWS, so it answers: set or unset,
 * NEVER a value. Computed at the composition root (worker/index.ts) from env
 * presence — the secrets themselves are never handed to this module.
 */
export interface CustodyWires {
  /** SE-LIVE-2 — where the funding fact is delivered (`--var` at deploy). */
  readonly seraIntakeBase: boolean;
  /** SE-LIVE-2 — the key Séra's intake door requires. */
  readonly seraIntakeSecret: boolean;
  /** VRAI-SUIVI — the key this Worker presents to arm the buyer's drop code. */
  readonly shopArmSecret: boolean;
  /**
   * DURCISSEMENT-SERVICE-2 (AUDIT-SHOP-2 F-68) — the key Séra's progress
   * door must present to mark an arrival here (SECTEURS-PROGRES-1). The one
   * presence fact the signal did not carry, and the one that decides whether
   * Boutik+'s credential can still mint `delivery.validated.v1` on its own:
   * unset, the split is not armed and the shared write secret still rules.
   */
  readonly seraProgressSecret: boolean;
}

/**
 * PBKDF2-HAUSSE-1 — what `/health?pbkdf2=1` answers: one derivation at the
 * accounts book's current iteration count, run by the probe the composition
 * root injects. The deploy smoke asks it so the LIVE runtime — the only one
 * that enforces the plan's ceiling — says whether it accepts the count before
 * any reseller's login can meet a refusal. Only on the flag: a plain /health
 * stays the cheap freshness instrument it is.
 */
export interface SondePbkdf2 {
  readonly iterations: number;
  readonly ok: boolean;
  readonly digest?: string;
  readonly error?: string;
}

async function healthWithProvenance(request: Request, custody?: CustodyWires, sonde?: () => Promise<SondePbkdf2>): Promise<Response> {
  const res = health(request);
  if (res.status !== 200) return res;
  const body = (await res.json()) as Record<string, unknown>;
  if (custody !== undefined) body['custody'] = custody;
  // GET only: a HEAD carries no body to answer with, and the router's ceiling
  // is asked on GET — a HEAD that derived would be the free derivation the
  // ceiling exists to refuse (verifier, MAJOR 1).
  if (sonde !== undefined && request.method === 'GET' && new URL(request.url).searchParams.get('pbkdf2') === '1') body['pbkdf2'] = await sonde();
  const headers = new Headers(res.headers);
  // THE FRESHNESS INSTRUMENT MUST NOT BE CACHEABLE (founder finding, on a real
  // deploy): this response existed to answer WHICH BUILD IS LIVE, and it carried no
  // Cache-Control at all — so an edge could serve a cached 200 with an OLD release,
  // which is indistinguishable from a stale deploy. A check that cannot distinguish
  // the two states it separates is not a check. `no-store`, composed HERE at this
  // service's edge and NOT in the shared makeHealthFetch, for the same reason as
  // the stamp itself: services/attribution-service is frozen and consumes the
  // shared handler.
  headers.set('Cache-Control', 'no-store');
  return Response.json({ ...body, ...provenance() }, { status: 200, headers });
}

/** The media moderation registry persists across requests. In workerd the env
 * rides each fetch; in Node it reads process.env. No GCS creds → the mock store. */
let mediaService: StorefrontMediaService | undefined;
function getMediaService(env?: MediaEnv): StorefrontMediaService {
  if (mediaService === undefined) mediaService = new StorefrontMediaService(resolveMediaStore(env));
  return mediaService;
}

const KINDS: readonly MediaKind[] = ['cover', 'avatar', 'voice'];

/**
 * THE UPLOAD ENDPOINT — phone → service → store. The app POSTs the raw bytes with
 * `kind`/`storefrontId` (and `pid`/`durationMs` for voice) in the query; the
 * service validates + stores server-side and returns the RESELLER's view (she may
 * preview her own pending upload). The buyer projection (`buyerMedia`) is what
 * strips non-live media — the buyer only ever receives a live URL.
 */
async function handleMediaUpload(request: Request, env?: StorefrontServiceEnv): Promise<Response> {
  const url = new URL(request.url);
  if (url.searchParams.get('petite') === '1') return handleMediaPetite(request, env, url);
  const kind = url.searchParams.get('kind');
  const storefrontId = url.searchParams.get('storefrontId');
  if (storefrontId === null || kind === null || !(KINDS as readonly string[]).includes(kind)) {
    return Response.json({ service: SERVICE_NAME, error: 'bad_request' }, { status: 400 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  const pidParam = url.searchParams.get('pid');
  const durationRaw = url.searchParams.get('durationMs');
  const outcome = await getMediaService(env).upload({
    storefrontId,
    kind: kind as MediaKind,
    bytes,
    at: new Date().toISOString(),
    ...(pidParam !== null ? { pid: pidParam } : {}),
    ...(durationRaw !== null ? { durationMs: Number(durationRaw) } : {}),
  });
  if (!outcome.ok) return Response.json({ service: SERVICE_NAME, error: outcome.reason }, { status: 400 });
  const r = outcome.record;
  // ═══ PERSONNALISER-MEDIA-1 — A STORED PHOTO THAT NOBODY POINTS AT IS LOST ═══
  //
  // The upload used to end here: bytes in R2, a URL in the response, and NOTHING
  // written onto her storefront — so `/s/{slug}` never carried a cover and the
  // photo existed for no one. The service writes the URL itself, at the moment it
  // knows the bytes are real: the app never gets to author a media address (the
  // PUBLISH-PRICE-1 law, applied to media), and there is no patch field it could.
  //
  // ONLY A LIVE RECORD IS POINTED AT: a kind still held for review must not appear
  // on her shop, and the buyer projection strips held media anyway.
  //
  // ═══ MEDIA-2 — THE POINTER WRITE IS THE DELIVERABLE, NOT A COURTESY ═══
  //
  // This was `.catch(() => undefined)` with the response discarded, which traps a
  // thrown rejection and NOT a 404 or 5xx Response — so an upload against an id
  // that does not exist answered `201 live` while the DO had answered 404. The app
  // then toasted success over a slot that spun « ENVOI… » forever and a shop with
  // no cover. Stored-but-unpointed is a FAILED upload from her side; it is now
  // reported as one, with the DO's own reason.
  if ((r.kind === 'cover' || r.kind === 'avatar') && r.status === 'live' && env?.STOREFRONT_DO) {
    const pointed = await env.STOREFRONT_DO.fetch(
      new Request(`https://do/storefronts/${encodeURIComponent(storefrontId)}/media`, {
        method: 'POST',
        body: JSON.stringify({ kind: r.kind, url: r.url, at: new Date().toISOString() }),
      }),
    ).catch(() => null);
    if (pointed === null || !pointed.ok) {
      // KNOWN AND ACCEPTED RESIDUE: the bytes are already in R2 at this point and
      // nothing now references them. They are unreachable by any buyer (no route
      // serves an unpointed key by guess) but they DO accumulate, and there is no
      // sweeper. Named here rather than left for someone to discover from a bill.
      const reason = pointed === null ? 'storefront_unreachable' : pointed.status === 404 ? 'storefront_absent' : 'not_pointed';
      return Response.json({ service: SERVICE_NAME, error: reason }, { status: 502 });
    }
  }
  // ═══ VOIX-PRODUIT — THE SAME LAW, FOR THE NOTE ═══
  //
  // The block above pointed cover and avatar and left `voice` out, which is
  // EXACTLY the « stored but unpointed » defect its own comment describes: the
  // bytes reached R2, nothing on the storefront referenced them, and the buyer
  // correctly rendered nothing. That is why the founder could not find where to
  // tap — the app was telling the truth about a note that existed nowhere.
  //
  // A note needs its PID: without it the service would know a shop has audio
  // but not which product it is about, so an upload with no pid is refused
  // rather than pointed at a guess.
  if (r.kind === 'voice' && r.status === 'live' && env?.STOREFRONT_DO) {
    if (pidParam === null || pidParam === '') {
      return Response.json({ service: SERVICE_NAME, error: 'pid_required' }, { status: 400 });
    }
    const pointed = await env.STOREFRONT_DO.fetch(
      new Request(`https://do/storefronts/${encodeURIComponent(storefrontId)}/voice`, {
        method: 'POST',
        body: JSON.stringify({ pid: pidParam, url: r.url, durationMs: r.durationMs ?? 0, at: new Date().toISOString() }),
      }),
    ).catch(() => null);
    if (pointed === null || !pointed.ok) {
      // Same known residue as the photo path: the bytes are in R2 and nothing
      // now references them. Named, not discovered from a bill.
      const reason = pointed === null ? 'storefront_unreachable' : pointed.status === 404 ? 'storefront_absent' : 'not_pointed';
      return Response.json({ service: SERVICE_NAME, error: reason }, { status: 502 });
    }
  }
  return Response.json(
    { service: SERVICE_NAME, kind: r.kind, status: r.status, url: r.url, width: r.width, height: r.height, durationMs: r.durationMs },
    { status: 201 },
  );
}

/** The service env — media backing + the storefront DO binding (both optional;
 * absent ⇒ the in-memory/mock substrates, so CI never reaches real storage). */
export type StorefrontServiceEnv = MediaEnv &
  StorefrontStoreEnv &
  SupplySourceEnv & {
    /** REAL-PRODUCT-RENDER-1 (a2) — the listing DO, reached through the shim for
     * the JOIN. Internal: the public `/listings*` surface stays key-gated. */
    readonly LISTING_DO?: { fetch(request: Request): Promise<Response> };
    /**
     * PRODUCT-MEDIA-BASE-1 — the PUBLIC origin serving boutik's product media
     * (`beurni-boutik-product-media`, behind media-service). Distinct from
     * `MEDIA_PUBLIC_BASE`, which is THIS service's own origin for HER cover and
     * avatar in `beurni-storefront-media`: two buckets, two bases, and conflating
     * them 404s every ref. Lives in `[vars]` — readable and versioned, never a
     * secret. Unset ⇒ the honest « SANS PHOTO » state, never a bare relative ref.
     */
    readonly PRODUCT_MEDIA_BASE?: string;
    /** CUSTODY-ARMED-SIGNAL (audit E6) — presence booleans for the custody
     * wires, computed at the composition root. Absent in Node/unit contexts
     * (no worker env to read); the deployed router always passes it. */
    readonly CUSTODY_WIRES?: CustodyWires;
    /** PBKDF2-HAUSSE-1 — the probe `/health?pbkdf2=1` runs (see `SondePbkdf2`).
     * Injected at the composition root; absent in Node/unit contexts, where the
     * flag is then simply ignored. */
    readonly PBKDF2_SONDE?: () => Promise<SondePbkdf2>;
    /**
     * CONTACT-WHATSAPP-1 — the owner-contact port, injected at the
     * composition root over the accounts book's internal `/contact-of`
     * (active accounts only). `undefined` for a reseller with no compte, a
     * non-active one, or any transport failure — the boutique read treats all
     * three as « no contact » and renders unchanged. Absent in Node/unit
     * contexts, like the bindings above.
     */
    readonly CONTACT?: { whatsappOf(resellerId: string): Promise<string | undefined> };
    /**
     * PAUSE-VENTE-1 (founder ruling 2026-09-17) — the access port over the
     * accounts book's internal `/state-of`: TRUE only when the book
     * POSITIVELY says the shop's owner is paused. A hiccup, an absent
     * binding or a shop with no compte all answer false and the page renders
     * as before — the same fail-open the CONTACT port keeps. Absent in
     * Node/unit contexts, like the bindings above.
     */
    readonly ACCES?: { enPause(resellerId: string): Promise<boolean> };
    /**
     * VITRINE-VRAIE-1 (SP8, « N ventes livrées ») — her delivered-sales count,
     * read from her feed book (one mark per order whose delivery Séra
     * validated). `undefined` on any hiccup: the page then claims nothing —
     * neither a count nor « Nouvelle vendeuse ». Absent in Node/unit contexts.
     */
    readonly LIVREES?: { compte(resellerId: string): Promise<number | undefined> };
  };

/**
 * THE READ PATH — GET /s/{slug}. Resolves against the storefront store (durable
 * when the DO binding is present, in-memory otherwise) and emits the buyer-safe
 * StorefrontView. An unknown slug is the HONEST not-found (404) the PWA already
 * renders as VitrineEtat 'invalid' — never a 500, never a neighbouring store.
 */
async function handleStorefrontRead(slug: string, env?: StorefrontServiceEnv, query?: URLSearchParams): Promise<Response> {
  const storefront = await resolveStorefrontStore(env).getBySlug(slug);
  if (storefront === undefined) {
    return Response.json({ service: SERVICE_NAME, error: 'not_found' }, { status: 404 });
  }
  /**
   * EN-LIGNE-1 (founder ruling 2026-10-02, canon 3.27.0 §4.1) — A BOUTIQUE THAT
   * IS NOT EN LIGNE IS CLOSED. Never put online, or unpublished since (hers or
   * the founder's road): the buyer reads her name and « pas en ligne », and
   * nothing she could shop from — no curation, no products, no contact. Only an
   * explicit `false` closes: a record written before the field existed stays
   * open (a young field must never close a shop). Asked before the pause: it
   * costs no hop.
   */
  if (storefront.discoverable === false) {
    return Response.json({ service: SERVICE_NAME, horsLigne: true, name: storefront.name, slug: storefront.slug }, { status: 200 });
  }
  /**
   * PAUSE-VENTE-1 (founder ruling 2026-09-17: « paused resellers can not sell
   * anything until they are reactivated ») — HER PAGE SAYS SO. A paused
   * owner's boutique answers a designed pause, not her products: a page that
   * showed prices and a « Commander » the quote would then refuse is a
   * dishonest state, and the buyer must read the truth before she browses.
   * The projection carries her NAME (the buyer sees whose shop is resting)
   * and the slug, and NOTHING else — no curation, no products, no contact.
   * Asked FIRST, so a paused shop costs no product hop at all; the port fails
   * OPEN (false) on every hiccup, so an outage never closes a shop.
   */
  if (env?.ACCES !== undefined && (await env.ACCES.enPause(storefront.resellerId).catch(() => false))) {
    return Response.json({ service: SERVICE_NAME, enPause: true, name: storefront.name, slug: storefront.slug }, { status: 200 });
  }
  /**
   * VITRINE-VRAIE-1 — THE PAGE IS READ IN PAGES, AND A LINK'S OWN PRODUCT
   * FIRST. One request may describe only MAX_PRODUITS_DECRITS products (the
   * platform's subrequest budget), and products are APPENDED to her shop — so
   * a single read silently lost her newest ones, and a shared link to her
   * 16th article answered « no boutique ». Now:
   *   · `?pid=a,b` (a product link, a panier) describes THOSE products, in
   *     her shop, before anything else — whatever their rank;
   *   · `?depuis=N` describes the window of her shop starting at N, and the
   *     answer carries `suite` (where the next window starts) while products
   *     remain — the page asks for the rest.
   * A pid that is not in her shop is not described (it is not hers to sell);
   * `incomplet` keeps ONE meaning: a hop that failed, never a page boundary.
   */
  const fenetre = fenetreDeLecture(storefront.curatedItems, query);
  const { products, incomplet } = await describeProducts(storefront.id, fenetre.pids, env);
  // SP8 — her delivered sales, on the FIRST page only (the rest of the pages
  // need no second copy, and the budget below counts this hop once).
  // VERIFIEE-MERITEE-1 (canon 3.27.0 §4.1) — a product link (`?pid=`) reads it
  // too: its page earns « Vendeuse vérifiée » from this count. At most
  // MAX_PIDS_DEMANDES products there, so 6 + 3·10 = 36 hops, inside the 50.
  const premiereLecture = fenetre.depuis === 0;
  const ventesLivrees =
    premiereLecture && env?.LIVREES !== undefined
      ? await env.LIVREES.compte(storefront.resellerId).catch(() => undefined)
      : undefined;
  /**
   * CONTACT-WHATSAPP-1 — the owner's registration phone joins her public page
   * as wa.me-ready digits, so a buyer can write to HER about a product (the
   * reseller is the commercial relationship, SP-I03; the supplier still
   * appears nowhere). Resolved through the CONTACT port — the accounts book
   * answers only for an ACTIVE account, so pausing a reseller takes her
   * number off the boutique with her. FAIL-OPEN ABSENT, never broken: a
   * contact hiccup, a shop whose owner has no compte, or a phone the
   * normalizer cannot vouch for all leave the key off, and the page renders
   * exactly as it did before this slice — the supply-hiccup law, applied to
   * contact.
   */
  let whatsapp: string | undefined;
  if (env?.CONTACT !== undefined) {
    const phone = await env.CONTACT.whatsappOf(storefront.resellerId).catch(() => undefined);
    if (phone !== undefined) whatsapp = whatsappDigits(phone);
  }
  return Response.json(
    {
      ...toStorefrontView(storefront, env?.MEDIA_PUBLIC_BASE),
      products,
      ...(whatsapp !== undefined ? { whatsapp } : {}),
      // VITRINE-LECTURE-1 — present ONLY when the page could not tell the whole
      // truth (a pid past the ceiling, a failed hop, a supply hiccup); a shop
      // whose every product was described carries no such key.
      ...(incomplet ? { incomplet: true } : {}),
      ...(fenetre.suite !== undefined ? { suite: fenetre.suite } : {}),
      ...(ventesLivrees !== undefined ? { ventesLivrees } : {}),
    },
    { status: 200 },
  );
}

/** At most this many products may be asked by name in one read — a panier pays at most ten. */
export const MAX_PIDS_DEMANDES = 10;

/**
 * VITRINE-VRAIE-1 — which of her products one read describes. PURE, so the
 * paging is proven without a Worker: asked pids (in her shop, deduplicated,
 * at most MAX_PIDS_DEMANDES) come first and end the read there; otherwise the
 * window `[depuis, depuis + MAX)` of her own order, with `suite` when more
 * remain. A malformed `depuis` reads as 0 — the first page, never an error.
 */
export function fenetreDeLecture(
  curatedItems: readonly string[],
  query?: URLSearchParams,
): { pids: readonly string[]; depuis: number; suite?: number } {
  const brut = query?.get('pid') ?? '';
  const demandes = [...new Set(brut.split(',').filter((p) => p !== '' && curatedItems.includes(p)))].slice(0, MAX_PIDS_DEMANDES);
  if (demandes.length > 0) return { pids: demandes, depuis: 0 };
  const d = Number(query?.get('depuis') ?? '0');
  const depuis = Number.isInteger(d) && d > 0 && d < curatedItems.length ? d : 0;
  const fin = depuis + MAX_PRODUITS_DECRITS;
  return {
    pids: curatedItems.slice(depuis, fin),
    depuis,
    ...(fin < curatedItems.length ? { suite: fin } : {}),
  };
}

/**
 * VITRINE-LECTURE-1 (AUDIT-SHOP-2 F-05) — THE BUDGET, STATED. The platform
 * allows 50 subrequests per request on the plan this deploys to (the code's
 * own statement in worker/index.ts). One boutique read spends: the slug
 * pointer and the entry (2), the owner's contact (1), ONE supply collection
 * read (1), then TWO listing hops per curated pid (its pid pointer, its
 * entry), plus a single supply read for a pid the collection did not carry
 * (rare) and a hide for a lapsed one (rarer). Past the budget `fetch` throws —
 * and before this slice every catch on the path turned that throw into a
 * silent omission: a shop with more than ~15 products rendered FEWER products
 * with no word about it, and each pid cost its own supply round-trip, in
 * sequence. So one read describes at most this many pids (the arithmetic
 * below), reads their listings in parallel, SAYS when it could not tell the
 * whole truth (`incomplet`), and a larger shop is read in pages.
 */
/**
 * THE ARITHMETIC (verifier finding, the platform's 50-subrequest budget): a
 * boutique read costs 6 hops (pointer, entry, the owner's access state —
 * PAUSE-VENTE-1 — contact, the collection, and her delivered-sales count —
 * VITRINE-VRAIE-1) + 2 per product on the listing side (the pid pointer, then
 * the listing) + up to 1 per product on the supply side when the collection
 * did not carry it (an omitted pid, or a collection that failed and left every
 * pid to the single road). 6 + 3·14 = 48 fits EVERY path. The rarer extras (a
 * hide for a lapsed listing) past 50 land in `incomplet`, declared, never
 * silent. A shop with more products is read in PAGES (`fenetreDeLecture`).
 */
export const MAX_PRODUITS_DECRITS = 14;
/** Listing hops in flight at once — the object hops are tiny; this keeps a large shop from opening forty at a time. */
const LOT_LECTURE = 8;

/**
 * THE JOIN, SERVER-SIDE (REAL-PRODUCT-RENDER-1 (a2)). For each pid in her
 * `curatedItems` — the canon MEMBERSHIP statement, authoritative for the buyer —
 * resolve which listing sells it (the pid pointer: the ONE question the lookup is
 * ever asked), read HER SIGNED price off that listing, describe the product from
 * SUPPLY, and join. Supplier economics never leave this Worker: the emitted record
 * carries name, her price, stock and image refs, and nothing else.
 *
 * EVERY FAILURE OMITS, NEVER INVENTS: no listing for a pid (an inconsistency), a
 * hidden listing, or an undescribable product (the DEFAULT today — no supply wire
 * exists, so `AbsentSupplySource` describes nothing) all drop that record. The
 * buyer then sees the products the shop CAN describe, and a shop that can describe
 * none renders the existing designed empty state.
 */
async function describeProducts(
  storefrontId: string,
  pids: readonly string[],
  env?: StorefrontServiceEnv,
): Promise<{ products: readonly VitrineProductRecord[]; incomplet: boolean }> {
  const listings = env?.LISTING_DO;
  if (listings === undefined || pids.length === 0) return { products: [], incomplet: false };
  const supply = resolveSupplySource(env);
  // INCOMPLET names a truth the page could not tell: a listing hop that
  // failed or answered something other than a listing, a presence the
  // producer could not settle (the caller pages her shop — VITRINE-VRAIE-1 —
  // so a window boundary is never incompleteness). A pid with NO listing
  // (an inconsistency the shop's own state carries) and a positive absence
  // (`gone`) are legitimate omissions, as they always were, and raise no flag.
  let incomplet = false;
  const lus = pids.slice(0, MAX_PRODUITS_DECRITS);
  type ListingSide = { listingId?: string; productVersionId: string; customerPriceFcfa: number; status: string };
  const sides = new Map<string, ListingSide>();
  for (let debut = 0; debut < lus.length; debut += LOT_LECTURE) {
    const lot = lus.slice(debut, debut + LOT_LECTURE);
    const reponses = await Promise.all(
      lot.map((pid) =>
        listings
          .fetch(new Request(`https://do/listings/by-pid/${encodeURIComponent(storefrontId)}/${encodeURIComponent(pid)}`))
          .catch(() => undefined),
      ),
    );
    for (let i = 0; i < lot.length; i += 1) {
      const res = reponses[i];
      if (res === undefined) {
        incomplet = true; // the hop itself failed — not an omission the shop chose
        continue;
      }
      if (res.status === 404) continue; // no resolvable listing → omitted, as before
      if (res.status !== 200) {
        incomplet = true;
        continue;
      }
      const side = (await res.json().catch(() => null)) as ListingSide | null;
      if (side === null) {
        incomplet = true;
        continue;
      }
      sides.set(lot[i]!, side);
    }
  }
  // THE SUPPLY SIDE, ONCE FOR THE WHOLE SHOP (the port's `presences`): the
  // collection read answers for every pid it carries; the rest ask the single
  // road, whose 404 is the producer's own denial.
  const presences = await supply.presences([...sides.values()].map((side) => side.productVersionId));
  const out: VitrineProductRecord[] = [];
  for (const [pid, side] of sides) {
    const seen = presences.get(side.productVersionId) ?? { kind: 'unknown' as const };
    if (seen.kind === 'unknown') incomplet = true; // a hiccup, never a positive absence
    // ═══ AUTO-HIDE-WATCH-1 — THE WATCHER LIVES WHERE THE EVIDENCE APPEARS ═══
    //
    // There is no listings enumeration (per-listing DOs, no index), so a sweeping
    // cron would need new machinery to iterate what this loop already visits. The
    // join reads supply for every curated pid on every buyer read — so the read
    // IS the watch. When the instrument POSITIVELY sees the offer lapsed
    // (`gone`: the producer answered 404 `unknown_product_version`), the standing
    // published listing flips to `auto_hidden` through the SAME decideAutoHide
    // path the key-gated route uses — once, idempotently (already-hidden ⇒
    // `unchanged`, no second event).
    //
    // THE INSTRUMENT LAW BINDS HARD HERE: `unknown` (unreachable · 5xx · stale ·
    // unparseable) NEVER hides — a supply outage must render as today's honest
    // omission, not as a shop-wide erasure of her listings — and neither does
    // `refused` (PRODUIT-REFUSÉ-1: the producer's 409, an extant offer refusing
    // service, possibly transiently): omitted, not marked incomplete (the
    // producer answered), never hidden (the one-way hide would strand her). And a
    // shop nobody reads keeps a stale listing standing — which nobody sees, and
    // the next read fixes. The hide is AWAITED: deterministic, testable, and the
    // latency lands only on the rare lapsed path whose record is omitted anyway.
    if (seen.kind === 'gone' && side.status === 'published' && typeof side.listingId === 'string') {
      await listings
        .fetch(
          new Request(`https://do/listings/${encodeURIComponent(side.listingId)}/hide`, {
            method: 'POST',
            body: JSON.stringify({
              correlationId: `supply-gone:${storefrontId}:${pid}`,
              at: new Date().toISOString(),
            }),
          }),
        )
        .catch(() => undefined); // best-effort: the record is omitted either way
    }
    const described = seen.kind === 'present' ? seen.description : undefined;
    // PRODUCT-MEDIA-BASE-1 — the refs become ABSOLUTE here, at the one place the
    // env is in scope, BEFORE the join. A relative ref must never reach the record:
    // the buyer renders it straight into `src`, so it would resolve against the
    // PWA's own origin and draw a broken image instead of the designed no-image
    // state. An unset base yields `[]`, which IS that designed state.
    // VIDEO-PRODUIT — the clip's ref becomes absolute through the SAME base as
    // the images; an unset base omits it (the honest absence — the buyer draws
    // photos only, never a broken player), exactly as assetRefs yields [].
    const videoAbs =
      described?.videoRef !== undefined ? absoluteAssetRefs(env?.PRODUCT_MEDIA_BASE, [described.videoRef]) : [];
    // The RELATIVE videoRef is STRIPPED before the spread: with an unset base
    // it would otherwise survive verbatim into the record — the exact
    // broken-ref class absoluteAssetRefs exists to prevent for the images.
    const { videoRef: _relative, ...describedSansVideo } = described ?? {};
    const supplied =
      described === undefined
        ? undefined
        : {
            ...(describedSansVideo as Omit<NonNullable<typeof described>, 'videoRef'>),
            assetRefs: absoluteAssetRefs(env?.PRODUCT_MEDIA_BASE, described.assetRefs),
            ...(videoAbs.length > 0 ? { videoRef: videoAbs[0]! } : {}),
          };
    const record = joinVitrineProduct(side, supplied);
    if (record !== undefined) out.push(record); // undescribable → omitted, never invented
  }
  return { products: out, incomplet };
}

/**
 * PHOTOS-LEGERES-1 (AUDIT-4 B-02) — her photo's SMALL COPY, beside the photo
 * she has NOW. `POST /media/upload?kind=cover|avatar&storefrontId=…&petite=1&photo={url}`
 * names the photo the copy was made from; the service reads which photo that
 * shop points at and writes beside it only when they are the same. So a copy
 * made from yesterday's cover can never land beside today's, and a photo that
 * is not on her shop (held for review, replaced, never pointed) gets none.
 * The copy ITSELF is not reviewed: the owner can post it once her photo is
 * live, and a later post replaces it. Review is off for every kind today; the
 * day `REQUIRES_REVIEW` is turned back on, the copy needs the same review
 * (named, not solved here — verifier note, PHOTOS-LEGERES-1).
 * The key written is derived from the shop's own pointer, never from the caller.
 */
async function handleMediaPetite(request: Request, env: StorefrontServiceEnv | undefined, url: URL): Promise<Response> {
  const kind = url.searchParams.get('kind');
  const storefrontId = url.searchParams.get('storefrontId');
  const photo = url.searchParams.get('photo');
  if (storefrontId === null || photo === null || photo === '' || (kind !== 'cover' && kind !== 'avatar')) {
    return Response.json({ service: SERVICE_NAME, error: 'bad_request' }, { status: 400 });
  }
  const verdict = validerPetite(new Uint8Array(await request.arrayBuffer()));
  if (!verdict.ok) return Response.json({ service: SERVICE_NAME, error: verdict.reason }, { status: 400 });
  const shop = env?.STOREFRONT_DO
    ? await env.STOREFRONT_DO.fetch(new Request(`https://do/storefronts/${encodeURIComponent(storefrontId)}`, { method: 'GET' })).catch(() => null)
    : null;
  if (shop === null || !shop.ok) {
    const reason = shop === null ? 'storefront_unreachable' : shop.status === 404 ? 'storefront_absent' : 'not_pointed';
    return Response.json({ service: SERVICE_NAME, error: reason }, { status: 502 });
  }
  const sf = (await shop.json().catch(() => null)) as { cover?: { url?: unknown }; avatar?: { url?: unknown } } | null;
  const actuelle = kind === 'cover' ? sf?.cover?.url : sf?.avatar?.url;
  const cle = typeof actuelle === 'string' && actuelle === photo ? cleDeMedia(actuelle, storefrontId, kind) : null;
  if (cle === null) return Response.json({ service: SERVICE_NAME, error: 'photo_changed' }, { status: 409 });
  await getMediaService(env).putPetite(cle, verdict.bytes, verdict.contentType);
  return Response.json({ service: SERVICE_NAME, kind, petite: true }, { status: 201 });
}

/** The stored key behind a media URL this service minted (`…/media/{key}`),
 *  or null when it is not one of THIS shop's photos of THIS kind. */
function cleDeMedia(mediaUrl: string, storefrontId: string, kind: 'cover' | 'avatar'): string | null {
  const i = mediaUrl.indexOf('/media/');
  if (i < 0) return null;
  const cle = decodeSur(mediaUrl.slice(i + '/media/'.length), decodeURI);
  if (cle === null || !cle.startsWith(`storefronts/${storefrontId}/${kind}/`) || cle.includes(PETITE_SUFFIXE)) return null;
  return cle;
}

/**
 * THE MEDIA READ ROUTE — GET /media/{key} (STOREFRONT-DEPLOY-1). Serves the bytes
 * back THROUGH THE SERVICE from the private R2 bucket (`env.BUCKET.get(key)`) —
 * the bucket is never public. Immutable cache: media keys are content-versioned
 * (a random uuid), so the Cloudflare edge (a PoP near Ouaga) absorbs the R2/ENAM
 * origin distance after the first fetch. No R2 binding (CI/local) → honest 404.
 * NOTE (journaled): a live-only gate belongs here once the media registry is
 * durable — today the buyer projection already emits live-only URLs.
 */
/**
 * PORTÉE-MEDIA (founder, 2026-08-13) — the Range header, parsed to R2's own
 * range shape. SINGLE ranges only (`bytes=a-b`, `bytes=a-`, `bytes=-n`); a
 * multi-range or unparseable header returns null and the caller serves the
 * full 200, which RFC 7233 permits (« MAY ignore the Range header field »).
 * A null here is never an error road — only `bytes=` with neither bound is
 * genuinely malformed, and it too just falls back to the full body.
 */
function parseRange(header: string | null): { offset?: number; length?: number; suffix?: number } | null {
  if (header === null) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (m === null) return null;
  const [, a, b] = m;
  if (a === '' && b === '') return null;
  if (a === '') return { suffix: Number(b) };
  if (b === '') return { offset: Number(a) };
  const offset = Number(a);
  const end = Number(b);
  if (end < offset) return null;
  return { offset, length: end - offset + 1 };
}

async function handleMediaRead(key: string, env?: MediaEnv, rangeHeader: string | null = null, standIn = false): Promise<Response> {
  const bucket = env?.BUCKET;
  if (bucket === undefined || typeof bucket.get !== 'function') {
    return Response.json({ service: SERVICE_NAME, error: 'not_found' }, { status: 404 });
  }
  /**
   * ═══ PORTÉE-MEDIA — THE iPHONE'S PLAYER ASKS IN RANGES ═══
   *
   * (Founder, 2026-08-13: « la note ne se lit pas … not hearing anything …
   * the seconds are not counting » — from an iPhone.) iOS AVPlayer probes any
   * media URL with `Range: bytes=0-1` and REFUSES the whole resource when the
   * server answers 200-full-body with no Accept-Ranges — which is exactly
   * what this route did (the 2026-08-13 seam drive recorded it, and called it
   * « not a blocker »: true for Android's player, false for every iPhone and
   * for Safari's <audio> on the buyer page). R2 serves ranges natively, so
   * the route now answers them: 206 + Content-Range for a satisfiable single
   * range, 416 + `bytes *​/total` past the end, and the full 200 — now
   * advertising `Accept-Ranges: bytes` — for no header or one this parser
   * ignores. The immutable cache header stays on every road: the keys are
   * content-versioned, a slice of an immutable object is itself immutable.
   */
  const range = parseRange(rangeHeader);
  // PHOTOS-LEGERES-1 — a photo served in place of its small copy (`standIn`)
  // is cached one hour only while that copy may still come; past
  // PETITE_ATTENTE_MS none will, and it keeps the year-long cache it always had.
  const baseHeaders = (contentType: string | undefined, uploaded?: Date): Record<string, string> => ({
    'Content-Type': contentType ?? 'application/octet-stream',
    'Cache-Control':
      standIn && (uploaded === undefined || Date.now() - uploaded.getTime() < PETITE_ATTENTE_MS)
        ? 'public, max-age=3600'
        : 'public, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
  });
  if (range !== null) {
    let object: R2ObjectBodyLike | null = null;
    let unsatisfiable = false;
    try {
      object = await bucket.get(key, { range });
    } catch {
      // R2 throws on an out-of-bounds range rather than answering — the 416
      // still owes the caller the TOTAL, so the plain object is read for it.
      unsatisfiable = true;
    }
    if (unsatisfiable || object === null) {
      const whole = await bucket.get(key);
      if (whole === null) {
        return Response.json({ service: SERVICE_NAME, error: 'not_found' }, { status: 404 });
      }
      // (A ranged get answering null while the object exists lands here too —
      // treated as unsatisfiable rather than inventing a slice.)
      const total = whole.size;
      return new Response(null, {
        status: 416,
        headers: { ...baseHeaders(whole.httpMetadata?.contentType, whole.uploaded), 'Content-Range': `bytes */${total ?? 0}` },
      });
    }
    const total = object.size ?? 0;
    // R2 reports the range it actually served; recompute from the ask only
    // when the binding (or an older shim) omits it — and CLAMP that fallback
    // to the object (verifier MINOR, 2026-08-13): a shim echoing an unclamped
    // `bytes=0-999999` ask must not mint a Content-Range wider than the body.
    // Real workerd always reports the clamped range, so this arm is armor for
    // a future nonconforming double, never the live road.
    const served = object.range ?? range;
    const start =
      served.offset ?? (served.suffix !== undefined ? Math.max(0, total - served.suffix) : 0);
    const rawLength = served.length ?? (served.suffix !== undefined ? Math.min(served.suffix, total) : total - start);
    const length = total > 0 ? Math.min(rawLength, total - start) : rawLength;
    const end = start + length - 1;
    if (total > 0 && start >= total) {
      return new Response(null, {
        status: 416,
        headers: { ...baseHeaders(object.httpMetadata?.contentType, object.uploaded), 'Content-Range': `bytes */${total}` },
      });
    }
    return new Response(object.body, {
      status: 206,
      headers: {
        ...baseHeaders(object.httpMetadata?.contentType, object.uploaded),
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': String(length),
      },
    });
  }
  const object = await bucket.get(key);
  if (object === null) {
    return Response.json({ service: SERVICE_NAME, error: 'not_found' }, { status: 404 });
  }
  return new Response(object.body, {
    status: 200,
    headers: object.size !== undefined
      ? { ...baseHeaders(object.httpMetadata?.contentType, object.uploaded), 'Content-Length': String(object.size) }
      : baseHeaders(object.httpMetadata?.contentType, object.uploaded),
  });
}

/**
 * RESELLER-STOREFRONT-WRITE-1 — CORS on the BUYER READ ROUTES ONLY. The buyer PWA
 * is served cross-origin from its own address, so its `fetch` of `GET /s/{slug}` needs
 * an allow-origin header or the browser blocks the 200. EXACT ORIGIN, never a
 * wildcard (a wildcard would let any site's JS read storefront data). The WRITE
 * routes carry NO CORS — the reseller app is React Native (not subject to CORS),
 * and letting browser origins write would widen the surface the auth gate closed.
 * Known, accepted limitation (JOURNAL): a LOCAL PWA build pointed at the live
 * Worker fails CORS until a dev origin is added deliberately — not a bug.
 */
export const CORS_READ_ORIGIN = 'https://shop-plus.pages.dev';
/**
 * ADRESSE-PROPRE — the buyer site's former address, a GitHub project page that
 * shares its origin with every other page of the account (so her saved keys
 * did too). Still answered, by exact name, only while its forwarder sends old
 * links to `CORS_READ_ORIGIN`; a later slice removes it.
 */
export const CORS_ANCIENNE_ORIGINE = 'https://beurni2.github.io';
/**
 * The one exit every answer passes (the Worker's `fetch`): an answer that
 * names the buyer site, asked from the old address, names the old address
 * instead. Nothing else is touched — the console's and the reseller's doors
 * keep their own origins, and a third origin still reads the buyer site's
 * address, which its browser refuses. Every such answer already says
 * `Vary: Origin` (withReadCors and both preflights), so no cache crosses them.
 */
export function origineAccordee(request: Request, res: Response): Response {
  if (request.headers.get('Origin') !== CORS_ANCIENNE_ORIGINE) return res;
  if (res.headers.get('Access-Control-Allow-Origin') !== CORS_READ_ORIGIN) return res;
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', CORS_ANCIENNE_ORIGINE);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
/**
 * The same exit keeps every answer out of every cache: one that names no
 * Cache-Control leaves `private, no-store` — her contacts, codes and account,
 * the founder's lists, every refusal and the router's own 404. Health, the
 * map tiles and the media name their own, and keep it.
 */
export function sansCacheParDefaut(res: Response): Response {
  if (res.headers.has('Cache-Control')) return res;
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'private, no-store');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
export function withReadCors(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', CORS_READ_ORIGIN);
  headers.set('Vary', 'Origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
/** Preflight for the read routes — 204 + the CORS headers, and (being an OPTIONS)
 * it never reaches the write gate, so it answers without a key. */
function readPreflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': CORS_READ_ORIGIN,
      'Access-Control-Allow-Methods': 'GET',
      'Access-Control-Allow-Headers': 'Accept',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  });
}

/**
 * SP3.2a — preflight for the CHECKOUT routes. Same EXACT origin as the read
 * preflight, from the same constant: a wildcard would let any site's JavaScript
 * ask this Worker for a price on a buyer's behalf.
 *
 * IT CANNOT BE `readPreflight` VERBATIM, and the difference is forced, not
 * chosen: issuing a quote is a JSON POST, so the browser will not send it unless
 * the preflight allows the POST method and the `Content-Type` header. Reusing
 * the read preflight would answer 204 and then have the browser refuse the
 * request it just approved. The ORIGIN — the part that is load-bearing for
 * security — is the shared constant; the method/header list is the part that has
 * to differ, and it is kept as narrow as the routes actually need.
 */
export function checkoutPreflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': CORS_READ_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST',
      // VRAI-SUIVI — `Authorization` joins `Content-Type`: the remise read
      // authenticates with the buyer's own Bearer token, and a preflight that
      // does not name the header makes the browser refuse the request it just
      // approved. GRANTING THE HEADER GRANTS NOTHING — the remise, liste-merci
      // and order-view routes refuse every token but the order's own.
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  });
}

/**
 * BROWSE-SUPPLY-1 — the RESELLER BROWSE READ. `GET /supply-projections` returns the
 * offers she can list, plus the DIAGNOSTIC an operator needs when the list is empty.
 *
 * NO CORS, deliberately: this is a reseller/operator surface reached by the RN app,
 * not a browser, and it carries `basePrice` + `resellerCommission` — the economics
 * the listings gate protects. Adding browser origins here would widen exactly what
 * the key gate (applied in `worker/index.ts`) just closed.
 *
 * `offers` is what the app renders. `diagnostic` is operator-facing and the app
 * ignores it: a reseller sees an honest empty state, never a diagnosis.
 */
async function handleSupplyCollection(env?: StorefrontServiceEnv): Promise<Response> {
  const result = await readSupplyCollection(env, new Date().toISOString());
  return Response.json(
    {
      // RESELLER-PHOTOS-1 (founder walk: « the product comes without the photos ») —
      // the refs become ABSOLUTE here, exactly as the buyer join does, through the
      // SAME absoluteAssetRefs and the SAME PRODUCT_MEDIA_BASE. The projection
      // carries RELATIVE paths (`media/{kind}/{captureRef}`); a phone rendering one
      // into an <Image> resolves it against nothing and draws nothing. One base,
      // one join function, two consumers — the buyer wire and this one cannot
      // disagree about where a photograph lives. An unset base yields [] and the
      // app draws its glyph tile: the designed no-photo state, never a broken image.
      // VIDEO-PRODUIT (founder order 2026-08-03) — the clip travels this wire
      // too, and through the SAME base as the photographs. The RELATIVE ref is
      // STRIPPED before the spread, exactly as the buyer join does: with an
      // unset base it would otherwise survive verbatim into a phone that
      // resolves it against nothing and plays nothing — the broken-ref class
      // `absoluteAssetRefs` exists to prevent, arriving through a new door.
      offers: result.offers.map(({ videoRef: relative, ...o }) => {
        const clip = relative === undefined ? [] : absoluteAssetRefs(env?.PRODUCT_MEDIA_BASE, [relative]);
        return {
          ...o,
          assetRefs: absoluteAssetRefs(env?.PRODUCT_MEDIA_BASE, o.assetRefs),
          ...(clip.length > 0 ? { videoRef: clip[0]! } : {}),
        };
      }),
      diagnostic: {
        status: result.status,
        refusals: result.refusals,
        ...(result.httpStatus !== undefined ? { httpStatus: result.httpStatus } : {}),
        // A DIAGNOSTIC MUST NAME ITS TARGET, NOT ONLY ITS FAILURE (founder rule,
        // from the first real fault): the resolved base this Worker actually
        // called, and — on a non-2xx — who answered it. Behind the same key as the
        // rest of the diagnostic; a service origin is a hostname, not a credential.
        ...(result.target !== undefined ? { target: result.target } : {}),
      },
    },
    { status: 200 },
  );
}

/**
 * DIAGNOSTIC-OFFRE-1 (founder, 2026-09-16: « fix the 3 that is still open » —
 * the video product he could not see, and could not ask the service about).
 * The SAME read as the browse collection, answered as a DIAGNOSIS: which
 * products this Worker served (id and name, no price, no commission), which
 * it refused and why (the consumer's own reason, kept by `readSupplyCollection`
 * exactly so an operator can be answered), the producer's HTTP status and the
 * target it called. Gated on key C in `worker/index.ts` — his credential, never
 * a session: a reseller sees an honest empty state, never a diagnosis.
 */
async function handleSupplyDiagnostic(env?: StorefrontServiceEnv): Promise<Response> {
  const result = await readSupplyCollection(env, new Date().toISOString());
  return Response.json(
    {
      status: result.status,
      served: result.offers.map((o) => ({ productVersionId: o.productVersionId, productName: o.productName })),
      refusals: result.refusals,
      ...(result.httpStatus !== undefined ? { httpStatus: result.httpStatus } : {}),
      ...(result.target !== undefined ? { target: result.target } : {}),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}

export const handleRequest = async (request: Request, env?: StorefrontServiceEnv): Promise<Response> => {
  const url = new URL(request.url);
  // POST /media/upload — a WRITE route: NO CORS (never buyer-facing).
  if (request.method === 'POST' && url.pathname === '/media/upload') return handleMediaUpload(request, env);
  // DIAGNOSTIC-OFFRE-1 — exact match, before its parent's exact match.
  if (request.method === 'GET' && url.pathname === SUPPLY_DIAGNOSTIC_ROUTE) return handleSupplyDiagnostic(env);
  // BROWSE-SUPPLY-1 — EXACT match, never a prefix. `/supply-projections` does not
  // start with `/supply-projection/`, which is precisely how a prefix-based auth
  // check failed open on boutik's side; the gate in `worker/index.ts` matches this
  // same string exactly for the same reason.
  if (request.method === 'GET' && url.pathname === SUPPLY_COLLECTION_ROUTE) return handleSupplyCollection(env);
  const slugMatch = /^\/s\/([^/]+)$/.exec(url.pathname);
  const mediaReadMatch = /^\/media\/(.+)$/.exec(url.pathname);
  const isReadRoute = url.pathname === '/health' || slugMatch !== null || mediaReadMatch !== null;
  // CORS preflight for the buyer read routes only.
  if (request.method === 'OPTIONS' && isReadRoute) return readPreflight();
  // PUBLIC-DECODE-1 (AUDIT-SHOP-2 F-03) — a slug or a media key that will not
  // decode (`/s/%FF`) is the honest not-found, never a 500 on the buyer's read.
  if (request.method === 'GET' && slugMatch) {
    const slug = decodeSur(slugMatch[1]!);
    if (slug === null) return withReadCors(Response.json({ service: SERVICE_NAME, error: 'not_found' }, { status: 404 }));
    return withReadCors(await handleStorefrontRead(slug, env, url.searchParams));
  }
  if (request.method === 'GET' && mediaReadMatch) {
    const key = decodeSur(mediaReadMatch[1]!, decodeURI);
    if (key === null) return withReadCors(Response.json({ service: SERVICE_NAME, error: 'not_found' }, { status: 404 }));
    const range = request.headers.get('Range');
    // PHOTOS-LEGERES-1 — her photo's small copy when it exists; else the photo
    // itself, as a stand-in (its cache: `handleMediaRead`'s `standIn` rule).
    if (url.searchParams.get('v') === 'petite') {
      const petite = await handleMediaRead(petiteKeyFor(key), env, range);
      if (petite.status !== 404) return withReadCors(petite);
      return withReadCors(await handleMediaRead(key, env, range, true));
    }
    return withReadCors(await handleMediaRead(key, env, range));
  }
  // health (and the honest 404 fallthrough) — the buyer read surface, CORS on.
  return withReadCors(await healthWithProvenance(request, env?.CUSTODY_WIRES, env?.PBKDF2_SONDE));
};

export default { fetch: async (request: Request, env?: StorefrontServiceEnv): Promise<Response> => sansCacheParDefaut(origineAccordee(request, await handleRequest(request, env))) };
