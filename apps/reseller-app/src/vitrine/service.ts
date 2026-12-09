/**
 * RESELLER-STOREFRONT-WRITE-1 — the app's client to the LIVE storefront-service
 * write API. These are the reseller app's FIRST outbound calls: create + publish/
 * unpublish a storefront, upload its cover/avatar into R2, and list what exists.
 *
 * THE SEAM (founder ruling — a NEW port, not VitrineCollectionPort, which is
 * listings/discoverability and assumes a storefront already exists): the real HTTP
 * adapter reaches the base from `EXPO_PUBLIC_STOREFRONT_BASE` and presents HER
 * SESSION (`Authorization: Bearer SPS-…`) on every call. When the base is unset the
 * resolver returns **`null`** — see RESELLER-SEAM-HONESTY-1 on
 * `resolveStorefrontService` below. It used to return an
 * in-memory demo adapter that CANNOT FAIL, which turned an unset env into a SUCCESS
 * TOAST with nothing written; that adapter now lives in `service.demo.ts`, is
 * imported by tests only, and `scripts/gates/no-demo-adapter-in-bundle.mjs` proves it
 * is absent from the exported bundle by grepping the artifact.
 *
 * NO CREDENTIAL IN THE BUNDLE (ACCES-ARME-2, founder « Seated » 2026-09-05): the
 * shared write key that used to ship inside the EAS update — shared, readable by
 * anyone who extracted the bundle, unable to tell one reseller from another — is
 * retired on both sides. Her session is minted by the service's account book at
 * admission, lives only on her device, and is the ONLY thing that opens a write;
 * the Worker binds every act to her account and her shop.
 *
 * RN-safe: no `@platform/*` runtime import (Metro law) — the command shape is
 * mirrored locally and the service validates it (an invalid `shortCode` is refused
 * server-side).
 */

// PERSONNALISER-REAL-1 — the storefront shape is the one the customize screens
// already mirror from canon (§3.1). TYPE-ONLY, so nothing new enters the RN
// bundle: one shape for the seam and the screens, never two that drift.
import type { Storefront } from './customize/storefront';
import type { Verdict } from '../offline/queue';
import { DELAI_ENVOI_MS, DELAI_LECTURE_MS, fetchBorne, baseSure } from './fetch-borne';
// The ONE list of shop-name rules the service judges with — this single file,
// not the commerce-core package entry, so none of the money vault rides into
// her phone's bundle beside it. It imports nothing.
import { refuseShortCodeLetters } from '../../../../packages/commerce-core/src/store-name-policy';

/** The service's `CreateStorefrontCommand` (storefront-core.ts), mirrored. `shortCode`
 * is validated to `[A-Z]{2,12}-[0-9]{4}` server-side; the canon slug DERIVES from it. */
export interface CreateStorefrontCommand {
  readonly commandId: string;
  readonly id: string;
  readonly resellerId: string;
  readonly shortCode: string;
  readonly name: string;
  readonly zone: string;
  readonly category: string;
  readonly correlationId: string;
}

/** One row of the admin list (GET /storefronts). */
export interface StorefrontRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly discoverable: boolean;
}

/** Honest result — never claims success on a failed call (offline-first law). */
export type ServiceResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };

/**
 * WHICH SENTENCE A REFUSED SAVE EARNS — a pure decision, because the old one was
 * a ternary chain ending in « Réessayez dans un moment » for EVERYTHING it did
 * not recognise.
 *
 * ═══ THE DEFECT THIS CLOSES (founder-caught on his own phone, 2026-07-30) ═══
 *
 * He tapped « Masque » in Personnaliser and the screen said « Pas enregistré.
 * Réessayez dans un moment. » The service had refused with `unknown_header_style`
 * — the deployed Worker still spoke the six-style canon while the app already
 * offered eleven. That refusal is PERMANENT until the service is redeployed: no
 * amount of retrying could ever have worked, and the screen sent her to do
 * exactly that, on the one screen where she is arranging her own shop.
 *
 * THE RULE, inverted from what it was: the retry sentence is earned ONLY by
 * reasons that are genuinely transient. Everything else says it was not saved
 * and does NOT promise that trying again will help. An unrecognised reason is
 * treated as PERMANENT, not transient — the safe default is the one that does
 * not make a promise we cannot keep.
 */
const TRANSIENT_REASONS: ReadonlySet<string> = new Set(['offline', 'unreadable']);

/**
 * FILE-ATTENTE-1 (AUDIT-SHOP-2 F-17b) — IS THIS REASON THE NETWORK'S, or a
 * service that answered without deciding? The one rule the two toast
 * decisions below already shared — the network, an unreadable answer, or a
 * 408/429/5xx — stated ONCE now that a third road reads it: these are the
 * reasons that earn « réessayez » AND the only reasons a Ma Vitrine intent
 * is kept on the phone instead of being told. A NAMED refusal is a decision,
 * and a decision is told, never retried behind her back.
 */
export function raisonReseau(reason: string): boolean {
  if (TRANSIENT_REASONS.has(reason)) return true;
  // COMPTES-PORTE-1 — the per-address ceiling answers 429 by this name; it
  // decides nothing, exactly as a bare 429 does.
  if (reason === 'too_many_requests') return true;
  const http = /^http_(\d{3})$/.exec(reason);
  if (http === null) return false;
  const code = Number(http[1]);
  return code === 408 || code === 429 || code >= 500;
}

/**
 * FILE-ATTENTE-1 — what ONE replayed send came to, for the outbox's book
 * (`src/offline/queue.ts`): a dead session halts everything and asks the
 * session road; the network halts everything and counts nothing; a service
 * that answered without deciding (5xx/408/429 — and `supply_unavailable`,
 * the Worker's own « I could not read the base right now ») counts one
 * fault; anything else is the service's NAMED word, and the intent fails
 * with it kept.
 */
export function verdictReplay(reason: string): Verdict {
  if (estSessionRefusee(reason)) return { kind: 'session' };
  // COMPTES-PORTE-1 — the per-address ceiling lifts within the minute and
  // says nothing about her intent: like the network, it stops the pass and
  // counts nothing, so meeting it any number of times never fails a kept add.
  if (TRANSIENT_REASONS.has(reason) || reason === 'too_many_requests') return { kind: 'unreachable' };
  if (raisonReseau(reason) || reason === 'supply_unavailable') return { kind: 'fault', reason };
  return { kind: 'refused', reason };
}

export function saveRefusalToastKey(reason: string): string {
  // …the network, or a service that answered nothing we could read, or a
  // 408/429/5xx that never reached a decision. Trying again in a moment is
  // TRUE here, and it is the only place it is.
  if (raisonReseau(reason)) return 'k.enreg.echec';
  if (/^http_\d{3}$/.test(reason)) return 'k.enreg.refus';
  // …the named refusals, each with the true thing to tell her.
  if (reason === 'name_too_short' || reason === 'name_too_long') return 'k.identite.nom_requis';
  // NOM-BOUTIQUE-1 (SP5.2) — the service's store-name policy, three named
  // reasons, each the plain rule she broke. Shared with the create road below.
  const nom = nomRefuseToastKey(reason);
  if (nom !== undefined) return nom;
  const texte = texteRefuseToastKey(reason);
  if (texte !== undefined) return texte;
  if (reason === 'featured_over_cap') return 'k.une.refus_cap';
  if (reason === 'sections_over_cap') return 'k.sections.refus_cap';
  if (reason === 'section_name_empty' || reason === 'section_name_too_long') return 'k.enreg.section_nom';
  // The style she picked is not in the vocabulary her shop's service speaks —
  // the app is ahead of the service. Naming it lets her keep going instead of
  // tapping a card that can never take.
  if (reason === 'unknown_header_style') return 'k.enreg.entete_indisponible';
  // Anything else, INCLUDING a reason this app has never heard of: not saved,
  // and no promise about retrying.
  return 'k.enreg.refus';
}

/**
 * RAISON-NOMMEE-1 (AUDIT-SHOP-2 F-17a) — WHICH SENTENCE A REFUSED PUBLICATION
 * EARNS: the create/publish/list roads and the listing publish. The old toast
 * printed the wire's reason verbatim — « L’envoi n’a pas marché — http_401 —
 * réessayez », « — offline — » — an English token where a reseller reads (Law
 * 6), and « réessayez » for refusals that retrying can never fix. Same rule as
 * `saveRefusalToastKey`: the retry sentence is earned ONLY by the transient;
 * a dead session is the session road's (the caller asks the book); every
 * named refusal gets its own true sentence; anything unknown is « not saved »
 * with no promise.
 */
export function publierRefusalToastKey(reason: string): string {
  if (raisonReseau(reason)) return 'k.publier.reseau';
  if (estSessionRefusee(reason)) return 'session.finie';
  if (/^http_\d{3}$/.test(reason)) return 'k.publier.refus';
  if (reason === 'slug_taken') return 'k.publier.adresse_prise';
  if (reason === 'storefront_absent') return 'fiche.publier.pas_de_boutique';
  if (reason === 'supply_unavailable') return 'fiche.publier.reessayer';
  if (reason === 'markup_over_cap') return 'k.publier.plafond';
  // NOM-BOUTIQUE-1 (SP5.2) — the create is moderated exactly as the rename is:
  // the same bounds, the same rules on the name and on every text she typed.
  if (reason === 'name_too_short' || reason === 'name_too_long') return 'k.identite.nom_requis';
  const nom = nomRefuseToastKey(reason);
  if (nom !== undefined) return nom;
  const texte = texteRefuseToastKey(reason);
  if (texte !== undefined) return texte;
  return 'k.publier.refus';
}

/** NOM-BOUTIQUE-1 — ONE mapping for both doors (rename and create): the
 *  service's three store-name refusals, each with the rule she can read. */
export function nomRefuseToastKey(reason: string): string | undefined {
  if (reason === 'name_impersonates_platform') return 'k.identite.nom_plateforme';
  if (reason === 'name_carries_contact') return 'k.identite.nom_contact';
  if (reason === 'name_offensive') return 'k.identite.nom_mots';
  return undefined;
}

/** The same three rules on her other texts (quartier, category, phrase
 *  d'accueil, presentation, section names): one mapping for both doors. An
 *  older app does not know these reasons and says « not saved », still true. */
export function texteRefuseToastKey(reason: string): string | undefined {
  if (reason === 'text_impersonates_platform') return 'k.identite.texte_plateforme';
  if (reason === 'text_carries_contact') return 'k.identite.texte_contact';
  if (reason === 'text_offensive') return 'k.identite.texte_mots';
  return undefined;
}

/** RAISON-NOMMEE-1 — is this reason the book's own « no session »? The caller
 *  then asks the session road rather than believing a write's 401. */
export function estSessionRefusee(reason: string): boolean {
  return reason === 'http_401' || reason === 'unauthorized';
}

/**
 * PRIX-SIGNE-1 (AUDIT-SHOP-2 F-16) — what the Worker holds for ONE listing of
 * hers: the price it SIGNED. `undefined` = no listing for that pid (an honest
 * absence, not a fault).
 *
 * CHANGER-MARGE-1 (founder « go », 2026-10-01) — read from `GET
 * /listings/by-pid/{sf}/{pid}/economics`, HER session's read of the listing as
 * stored, not the buyer join's projection (which carries no marge): her card
 * states the marge the service SIGNED and the commission frozen with it, never
 * « signed price − today's base », and a change of marge names the version it
 * replaces. Nothing here is new to her: she already reads the base and the
 * commission on every opportunity.
 */
export interface SignedListing {
  readonly listingId: string;
  readonly productVersionId: string;
  readonly customerPriceFcfa: number;
  readonly status: string;
  /** M as signed. */
  readonly markup: number;
  /** The signed version — a change of marge signs the next one. */
  readonly version: number;
  /** C as frozen at signing; absent on the oldest listings (her net is then unknown). */
  readonly resellerCommission?: number;
}

export interface UploadOutcome {
  readonly status: string;
  readonly url: string;
}

/**
 * PUBLISH-PRICE-1 — what the app sends to list a product at HER markup.
 *
 * ═══ THERE IS NO PRICE FIELD HERE, AND THAT IS THE WHOLE POINT ═══
 *
 * The founder's ruling: **the app sends the MARKUP SHE CHOSE and nothing else about
 * money.** The service reads the live supply projection through its `OFFER` binding,
 * computes `customerPriceFcfa = basePrice + markup`, and freezes that. Two reasons,
 * and the second decides it:
 *   1. The app would otherwise be AUTHORING A SIGNED AMOUNT — the number a buyer is
 *      later charged — from a `basePrice` it happened to read earlier.
 *   2. **A service cannot validate a price it did not compute.** Given only
 *      `{markup, customerPriceFcfa}` there is no check that separates an honest
 *      client from a wrong one, because the base it would check against is exactly
 *      what it was not told.
 *
 * So `customerPriceFcfa` and `offerVersion` are ABSENT from this shape — not
 * optional, absent — and a price the app could send is therefore unrepresentable
 * rather than merely discouraged. `basePrice` and `resellerCommission` are absent
 * for the same reason: the service already knows them, live.
 *
 * IDS ARE DERIVED, NEVER RANDOM (the identity-mint lesson, RESELLER-IDENTITY-1):
 * `listingId` and `commandId` come from `{storefrontId, productVersionId}`, so a
 * re-tap resolves to `idempotent` instead of minting a second signed version. An
 * independently random command id would republish on every tap.
 */
export interface PublishListingRequest {
  readonly storefrontId: string;
  readonly resellerId: string;
  readonly productVersionId: string;
  /** M — the ONLY money value the app is trusted with, because she chose it. */
  readonly markup: number;
  readonly correlationId: string;
}

/** Derived, never random — see `PublishListingRequest`. Stable per shop+product. */
export function listingIdFor(storefrontId: string, productVersionId: string): string {
  return `lst-${storefrontId}-${productVersionId}`;
}

/**
 * The write-side seam. Every method resolves to a `ServiceResult`: a network
 * failure or a non-2xx is `{ ok: false }` with a reason, NEVER a thrown error up
 * the UI (a queued/failed write is pending, never « en ligne »).
 */
/**
 * PERSONNALISER-REAL-1 — the presentation patch, the WIRE shape.
 *
 * Every field optional, absent = untouched: the K screens save one thing at a
 * time, and a patch that blanked what it did not mention would lose her work on
 * every save. No money field exists in this shape — presentation only (loi 5),
 * unrepresentable rather than merely unsent.
 */
/** REVENDEUSE-VRAIE-1 — what a save of her boutique came to: stored
 *  (`true`), not stored and said why (`false`), or kept on the phone for the
 *  network (`'attente'`, AUDIT-3 A-06 — pending, never done). */
export type SaveIssue = boolean | 'attente';

export interface StorefrontIdentityPatch {
  readonly name?: string;
  readonly tagline?: string;
  readonly bio?: string;
  /** VITRINE-QUARTIER-1 — her quartier, editable at last (founder defect report
   *  2026-08-02: it was written once at CREATE and no route could change it).
   *  The service refuses an empty one (`zone_required`) and > 40 (`zone_too_long`). */
  readonly zone?: string;
  readonly theme?: string;
  readonly featuredItems?: readonly string[];
  readonly sections?: readonly { readonly id: string; readonly name: string; readonly pids: readonly string[] }[];
  /** HER ARRANGEMENT — the K5 ▲▼ order. The service accepts a PERMUTATION of what
   *  she already has and refuses anything that would add or drop a product:
   *  membership is earned by publishing, never changed by a reorder. */
  readonly curatedItems?: readonly string[];
  /** ENTETES-B — her chosen boutique header. Wire-shaped like `theme`; the
   *  service refuses anything outside the canon closed set (`unknown_header_style`). */
  readonly headerStyle?: string;
  /**
   * ENTETES-C — her framing of the cover photograph (canon photo focus:
   * integers 0–100, CSS object-position percentages). TRI-STATE: absent =
   * untouched · `null` = CLEAR (back to the header's own framing) · pair = set.
   * The service refuses a malformed pair (`bad_focus`) and a framing with no
   * photo under it (`no_photo_to_frame`).
   */
  readonly coverFocus?: { readonly x: number; readonly y: number } | null;
  /** ENTETES-C — the same tri-state framing for her portrait. */
  readonly avatarFocus?: { readonly x: number; readonly y: number } | null;
}

export interface StorefrontServicePort {
  create(cmd: CreateStorefrontCommand): Promise<ServiceResult<{ status: string; slug: string | null; storefront?: Storefront }>>;
  /** PERSONNALISER-REAL-1 — HER shop as the service holds it. `undefined` value =
   *  the honest not-found (no shop under that id yet), never a fabricated seed. */
  getById(id: string): Promise<ServiceResult<Storefront | undefined>>;
  /** PERSONNALISER-REAL-1 — persist the presentation. The named refusal reasons
   *  (`name_too_short`, `featured_over_cap`, …) survive to her screen. */
  saveIdentity(id: string, patch: StorefrontIdentityPatch): Promise<ServiceResult<{ status: string }>>;
  /** VITRINE-VISIBLE-1 — the toggle's write. The decision may carry the shop
   *  as the Worker now holds it, so the screen can adopt the read-back. */
  publish(id: string, correlationId: string): Promise<ServiceResult<{ status: string; storefront?: Storefront }>>;
  unpublish(id: string, correlationId: string): Promise<ServiceResult<{ status: string; storefront?: Storefront }>>;
  uploadCover(storefrontId: string, bytes: Uint8Array, contentType: string): Promise<ServiceResult<UploadOutcome>>;
  uploadAvatar(storefrontId: string, bytes: Uint8Array, contentType: string): Promise<ServiceResult<UploadOutcome>>;
  /**
   * PHOTOS-LEGERES-1 — the SMALL copy of the photo she just put on her shop,
   * for buyers' phones. It names the photo it was made from (`photoUrl`, the
   * address the upload answered); the service stores it only beside that photo,
   * and only while it is still the one on her shop.
   */
  uploadPetite(kind: 'cover' | 'avatar', storefrontId: string, photoUrl: string, bytes: Uint8Array): Promise<ServiceResult<{ readonly petite: true }>>;
  /**
   * VOIX-PRODUIT — her recorded note for ONE product. Same seam as the photos,
   * two extra facts the service needs: WHICH product it is about, and how long
   * the take ran. The service writes the note onto her shop and answers with
   * the address it stored; the app never authors one.
   */
  uploadVoiceNote(
    storefrontId: string,
    pid: string,
    bytes: Uint8Array,
    contentType: string,
    durationMs: number,
  ): Promise<ServiceResult<UploadOutcome>>;
  /**
   * VOIX-SUPPRIMER-1 (founder, 2026-08-12: « build the real delete ») — take
   * ONE product's note OFF her shop, for buyers as well as for her.
   *
   * « Supprimer » used to clear the note on her phone alone and toast « Note
   * supprimée. » while the service kept serving the audio on the fiche; once
   * the shop's own notes were wired into her screen, it came back at the next
   * read. The shop rides back on the answer for the same reason `removeItem`
   * carries it: a POST that lands followed by a GET that does not is an
   * ordinary event on this network, and it would leave the note on screen
   * under a message saying it is gone.
   */
  removeVoiceNote(
    storefrontId: string,
    pid: string,
  ): Promise<ServiceResult<{ status: string; storefront?: Storefront }>>;
  list(): Promise<ServiceResult<readonly StorefrontRow[]>>;
  /** PRIX-SIGNE-1 — the signed listing for one of her products, or `undefined`. */
  readListing(storefrontId: string, productVersionId: string): Promise<ServiceResult<SignedListing | undefined>>;
  /**
   * PUBLISH-PRICE-1 — list a product at HER markup. The service signs the price.
   *
   * The reasons this can fail are DISTINCT and stay distinct all the way to her
   * screen: `supply_unavailable` means the offer could not be read right now and
   * she should try again; anything else is a fault. A refusal she can retry is the
   * correct failure — a price signed against a base nobody could read is not.
   *
   * RE-AJOUT (founder bug, 2026-08-13): an `idempotent` answer can now carry
   * `remise: true` + the post-add `storefront` — the service's word that a
   * product she had REMOVED just returned to her shop (at its original signed
   * marge; the pinned command id stays pinned). A plain idempotent replay
   * carries neither field.
   */
  publishListing(
    req: PublishListingRequest,
  ): Promise<ServiceResult<{ status: string; remise?: boolean; storefront?: Storefront }>>;
  /**
   * CHANGER-MARGE-1 — sign a NEW price for a product she already sells: the
   * same publish, under a command id of its own (`marge-{listing}-v{next}-m{M}`),
   * so the service signs the next version (« REPUBLISH IS A NEW VERSION, NEVER
   * A MUTATION ») and a retry of the same change replays instead of signing twice.
   * Orders already placed keep the price they were quoted.
   */
  changerMarge(
    req: PublishListingRequest & { readonly versionActuelle: number },
  ): Promise<ServiceResult<{ status: string }>>;
  /**
   * VITRINE-RETRAIT (founder, 2026-08-11: « when they delete products from their
   * ma vitrine these products still show on their boutique ») — take ONE product
   * OUT of her shop.
   *
   * There was no such call and no such route: membership was append-only, so
   * « retirer » could only ever be a local gesture and her boutique kept the
   * product for good. The service's decision also clears the pin and the section
   * rows for that pid, so nothing on the buyer's page can point at a product the
   * shop no longer holds.
   *
   * IDEMPOTENT: removing a pid she does not hold answers `not_present`, which is
   * the outcome she asked for — a retry after a lost answer converges quietly
   * instead of painting a failure over work already done.
   */
  removeItem(
    storefrontId: string,
    pid: string,
  ): Promise<ServiceResult<{ status: string; storefront?: Storefront }>>;
}

/**
 * Derive a VALID `[A-Z]{2,12}-[0-9]{4}` short code from the shop name + a 4-digit
 * suffix the caller generates ONCE and persists (so a re-tap is idempotent, not a
 * second storefront). Accents are stripped (é→E); a name with < 2 ASCII letters
 * falls back to `BOUTIK`. Deterministic — no ML, no generation (loi 5).
 */
export function deriveShortCode(name: string, digitsSuffix: string): string {
  const letters = name.normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 12);
  // Her code becomes her address for good, and the service judges its letters
  // as it judges a name. A fine name can still spell a reserved word once its
  // letters are glued (« Sera », « Mer De »): such letters fall back to the
  // same stem a name with no letters gets, so her create is never refused for
  // a word she did not write.
  const stem = letters.length >= 2 && refuseShortCodeLetters(letters) === undefined ? letters : 'BOUTIK';
  const digits = (digitsSuffix.replace(/\D/g, '') + '0000').slice(0, 4);
  return `${stem}-${digits}`;
}

/* ---------------------------------------------------------------- HTTP -- */

/** The REAL adapter — the live Worker over `fetch`, her session as the bearer. */
export class HttpStorefrontService implements StorefrontServicePort {
  private readonly base: string;
  /**
   * RESELLER-AUTH-1 (AUDIT-SHOP-1 slice a2a) — `lireBearer` answers the session
   * this device holds (the same `SPS-` bearer her feed rides), read at EACH call
   * because the store can change under a running app (signup, a founder pause
   * refresh). With one, every request carries `Authorization: Bearer` and the
   * Worker binds the act to HER account and HER shop. ACCES-ARME-2: the session
   * is the ONLY credential — a device with none sends no credential at all, and
   * the Worker answers 401 (the access gate is armed, so no such device exists
   * past the entrance).
   */
  constructor(
    base: string,
    private readonly lireBearer: () => Promise<string | null> = async () => null,
  ) {
    this.base = base.replace(/\/+$/, '');
  }

  private async headers(extra?: Record<string, string>): Promise<Record<string, string>> {
    const bearer = await this.lireBearer().catch(() => null);
    return {
      // Only a SESSION is an identity: anything else in the store (nothing
      // else is written there today) is not presented here.
      ...(bearer !== null && bearer.startsWith('SPS-') ? { Authorization: `Bearer ${bearer}` } : {}),
      ...extra,
    };
  }

  private async postJson(path: string, body: unknown): Promise<ServiceResult<{ status: string; slug: string | null; storefront?: Storefront }>> {
    let res: Response;
    try {
      res = await fetchBorne(`${this.base}${path}`, {
        method: 'POST',
        headers: await this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      }, DELAI_LECTURE_MS);
    } catch {
      return { ok: false, reason: 'offline' };
    }
    const data = (await res.json().catch(() => null)) as { status?: string; storefront?: Storefront; error?: string; reason?: string } | null;
    // RAISON-NOMMEE-1 — the Worker's NAMED refusal survives (`slug_taken`,
    // `unauthorized`, …) exactly as publishListing keeps its own; collapsing it
    // to the status code threw away the one word that decides what she is told.
    // NOM-BOUTIQUE-1 — a refused NAME on the create rides `reason` (the identity
    // route's own shape, 422 `{status:'refused', reason}`); it is read first.
    if (!res.ok) return { ok: false, reason: data?.reason ?? data?.error ?? `http_${res.status}` };
    // ACCUEIL-PRO (verifier) — the worker's create decision carries HER canon
    // storefront; hand it through (validated the same way getById validates)
    // so the caller can adopt the read-back. Without it, only `liveShop` moves
    // on publish and a dropped re-read leaves the accueil telling her to
    // create the shop she just put online.
    const sf = data?.storefront;
    const canon = sf !== undefined && typeof sf.slug === 'string' ? sf : undefined;
    return {
      ok: true,
      value: {
        status: data?.status ?? 'ok',
        slug: data?.storefront?.slug ?? null,
        ...(canon !== undefined ? { storefront: canon } : {}),
      },
    };
  }

  create(cmd: CreateStorefrontCommand): Promise<ServiceResult<{ status: string; slug: string | null; storefront?: Storefront }>> {
    return this.postJson('/storefronts', cmd);
  }

  /** PERSONNALISER-REAL-1 — the read. It SENDS the key (this app holds one and a
   *  keyed read costs nothing), but note honestly: only `GET /storefronts` (the
   *  list) is key-gated on the Worker today — `GET /storefronts/{id}` is not, so
   *  a guessed id can read a shop's curation uncredentialled. NO money is on that
   *  shape (no price, markup or commission), so nothing of loi 1/2 leaks; the gap
   *  is NAMED for the founder rather than closed inside a UI slice.
   *  A 404 is `{ok:true, value:undefined}` — an honest absence, not a retry. */
  async getById(id: string): Promise<ServiceResult<Storefront | undefined>> {
    let res: Response;
    try {
      res = await fetchBorne(`${this.base}/storefronts/${encodeURIComponent(id)}`, { headers: await this.headers() }, DELAI_LECTURE_MS);
    } catch {
      return { ok: false, reason: 'offline' };
    }
    if (res.status === 404) return { ok: true, value: undefined };
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    const data = (await res.json().catch(() => null)) as Storefront | null;
    // A body that will not parse is a FAULT, never an empty shop: rendering
    // « pas encore de boutique » over a broken read is the disappearance family.
    if (data === null || typeof data.slug !== 'string') return { ok: false, reason: 'unreadable' };
    return { ok: true, value: data };
  }

  /**
   * PERSONNALISER-REAL-1 — save the presentation. The service's NAMED refusals
   * (422 `{status:'refused', reason}`) survive as that reason, because « votre nom
   * est trop court » and « c'est un défaut » are different things to tell her.
   */
  async saveIdentity(id: string, patch: StorefrontIdentityPatch): Promise<ServiceResult<{ status: string }>> {
    let res: Response;
    try {
      res = await fetchBorne(`${this.base}/storefronts/${encodeURIComponent(id)}/identity`, {
        method: 'POST',
        headers: await this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ patch }),
      }, DELAI_LECTURE_MS);
    } catch {
      return { ok: false, reason: 'offline' };
    }
    const data = (await res.json().catch(() => null)) as { status?: string; reason?: string } | null;
    if (res.status === 422 && data?.reason) return { ok: false, reason: data.reason };
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    return { ok: true, value: { status: data?.status ?? 'saved' } };
  }

  publish(id: string, correlationId: string): Promise<ServiceResult<{ status: string; storefront?: Storefront }>> {
    return this.postJson(`/storefronts/${encodeURIComponent(id)}/publish`, { id, correlationId });
  }

  unpublish(id: string, correlationId: string): Promise<ServiceResult<{ status: string; storefront?: Storefront }>> {
    return this.postJson(`/storefronts/${encodeURIComponent(id)}/unpublish`, { id, correlationId });
  }

  private async upload(
    kind: 'cover' | 'avatar' | 'voice',
    storefrontId: string,
    bytes: Uint8Array,
    contentType: string,
    // VOIX-PRODUIT — only a note carries these, and the query only grows when
    // they are present, so the photo request is byte-identical to what it was.
    extra?: { pid: string; durationMs: number },
  ): Promise<ServiceResult<UploadOutcome>> {
    const q =
      `?kind=${kind}&storefrontId=${encodeURIComponent(storefrontId)}` +
      (extra ? `&pid=${encodeURIComponent(extra.pid)}&durationMs=${String(Math.max(0, Math.floor(extra.durationMs)))}` : '');
    let res: Response;
    try {
      res = await fetchBorne(`${this.base}/media/upload${q}`, {
        method: 'POST',
        headers: await this.headers({ 'Content-Type': contentType }),
        // RN fetch accepts a typed array as the raw body at runtime; the cast bridges
        // the RN `BodyInit_` typing at this one network boundary.
        body: bytes as unknown as BodyInit_,
      }, DELAI_ENVOI_MS);
    } catch {
      return { ok: false, reason: 'offline' };
    }
    const data = (await res.json().catch(() => null)) as { status?: string; url?: string; error?: string } | null;
    // MEDIA-2 — KEEP THE SERVICE'S NAMED REASON, exactly as publishListing does.
    // Collapsing everything to `http_${status}` threw away `too_large`,
    // `bad_dimensions`, `storefront_absent` and `not_pointed` at this one line, so
    // every one of them reached her as the same « essayez une image plus légère » —
    // advice that fixes exactly one of them.
    if (!res.ok) return { ok: false, reason: data?.error ?? `http_${res.status}` };
    return { ok: true, value: { status: data?.status ?? 'pending', url: data?.url ?? '' } };
  }

  uploadCover(storefrontId: string, bytes: Uint8Array, contentType: string): Promise<ServiceResult<UploadOutcome>> {
    return this.upload('cover', storefrontId, bytes, contentType);
  }

  uploadAvatar(storefrontId: string, bytes: Uint8Array, contentType: string): Promise<ServiceResult<UploadOutcome>> {
    return this.upload('avatar', storefrontId, bytes, contentType);
  }

  uploadVoiceNote(
    storefrontId: string,
    pid: string,
    bytes: Uint8Array,
    contentType: string,
    durationMs: number,
  ): Promise<ServiceResult<UploadOutcome>> {
    return this.upload('voice', storefrontId, bytes, contentType, { pid, durationMs });
  }

  async uploadPetite(
    kind: 'cover' | 'avatar',
    storefrontId: string,
    photoUrl: string,
    bytes: Uint8Array,
  ): Promise<ServiceResult<{ readonly petite: true }>> {
    const q = `?kind=${kind}&storefrontId=${encodeURIComponent(storefrontId)}&petite=1&photo=${encodeURIComponent(photoUrl)}`;
    let res: Response;
    try {
      res = await fetchBorne(`${this.base}/media/upload${q}`, {
        method: 'POST',
        headers: await this.headers({ 'Content-Type': 'image/jpeg' }),
        body: bytes as unknown as BodyInit_,
      }, DELAI_ENVOI_MS);
    } catch {
      return { ok: false, reason: 'offline' };
    }
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) return { ok: false, reason: data?.error ?? `http_${res.status}` };
    return { ok: true, value: { petite: true } };
  }

  async removeVoiceNote(
    storefrontId: string,
    pid: string,
  ): Promise<ServiceResult<{ status: string; storefront?: Storefront }>> {
    let res: Response;
    try {
      res = await fetchBorne(`${this.base}/storefronts/${encodeURIComponent(storefrontId)}/voice/remove`, {
        method: 'POST',
        headers: await this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ pid }),
      }, DELAI_LECTURE_MS);
    } catch {
      return { ok: false, reason: 'offline' };
    }
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    const body = (await res.json().catch(() => null)) as
      | { status?: string; storefront?: Storefront }
      | null;
    if (body === null || typeof body.status !== 'string') return { ok: false, reason: 'malformed' };
    // `no_note` is a SUCCESS with nothing to show: the note is not on her shop,
    // which is exactly what she asked for. The caller distinguishes them by
    // `status`, never by ok/not-ok.
    return {
      ok: true,
      value: { status: body.status, ...(body.storefront !== undefined ? { storefront: body.storefront } : {}) },
    };
  }

  /**
   * PUBLISH-PRICE-1 — POST /listings carrying the markup and no price at all.
   *
   * The service answers 409 `supply_unavailable` when it could not read the live
   * base, and 400 `markup_invalid` for a markup that is not a usable amount. Both
   * are surfaced with their NAMED reason rather than collapsed into `http_409`,
   * because « réessayez » and « c'est un défaut » are different things to tell her.
   */
  async publishListing(
    req: PublishListingRequest,
  ): Promise<ServiceResult<{ status: string; remise?: boolean; storefront?: Storefront }>> {
    const listingId = listingIdFor(req.storefrontId, req.productVersionId);
    return this.poster(req, `publish-${listingId}`); // DERIVED — a re-tap is idempotent, not a second version
  }

  async changerMarge(
    req: PublishListingRequest & { readonly versionActuelle: number },
  ): Promise<ServiceResult<{ status: string }>> {
    const listingId = listingIdFor(req.storefrontId, req.productVersionId);
    const res = await this.poster(req, `marge-${listingId}-v${req.versionActuelle + 1}-m${req.markup}`);
    return res.ok ? { ok: true, value: { status: res.value.status } } : res;
  }

  private async poster(
    req: PublishListingRequest,
    commandId: string,
  ): Promise<ServiceResult<{ status: string; remise?: boolean; storefront?: Storefront }>> {
    const listingId = listingIdFor(req.storefrontId, req.productVersionId);
    let res: Response;
    try {
      res = await fetchBorne(`${this.base}/listings`, {
        method: 'POST',
        headers: await this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          commandId,
          listingId,
          storefrontId: req.storefrontId,
          resellerId: req.resellerId,
          productVersionId: req.productVersionId,
          markup: req.markup, // the ONLY money value the app sends
          correlationId: req.correlationId,
        }),
      }, DELAI_LECTURE_MS);
    } catch {
      return { ok: false, reason: 'offline' };
    }
    const data = (await res.json().catch(() => null)) as
      | { status?: string; error?: string; remise?: boolean; storefront?: Storefront }
      | null;
    // The service's own named refusal survives to the caller — collapsing it to the
    // HTTP code here would throw away the one word that decides what she is told.
    if (!res.ok) return { ok: false, reason: data?.error ?? `http_${res.status}` };
    // RE-AJOUT — `remise` + the post-add shop survive to the screen when the
    // service sent them (a removed product just returned); dropping them here
    // was how every answer collapsed into « déjà ».
    return {
      ok: true,
      value: {
        status: data?.status ?? 'published',
        ...(data?.remise === true ? { remise: true } : {}),
        ...(data?.storefront !== undefined ? { storefront: data.storefront } : {}),
      },
    };
  }

  async removeItem(
    storefrontId: string,
    pid: string,
  ): Promise<ServiceResult<{ status: string; storefront?: Storefront }>> {
    let res: Response;
    try {
      res = await fetchBorne(`${this.base}/storefronts/${encodeURIComponent(storefrontId)}/items/remove`, {
        method: 'POST',
        headers: await this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ pid }),
      }, DELAI_LECTURE_MS);
    } catch {
      return { ok: false, reason: 'offline' };
    }
    /**
     * THE SHOP RIDES BACK ON THE ANSWER (verifier BLOCKER). The decision body is
     * `{status, storefront}` and the first cut discarded the storefront, so the
     * screen had to make a SECOND read to learn the outcome — and a POST that
     * lands followed by a GET that does not is an ordinary event on the network
     * Law 7 names. That left the removed product on screen under « Retiré de
     * votre boutique. »: the exact symptom, with a success message over it.
     * Reading the shop off the write closes the window entirely.
     */
    const data = (await res.json().catch(() => null)) as
      | { status?: string; error?: string; storefront?: Storefront }
      | null;
    if (!res.ok) return { ok: false, reason: data?.error ?? `http_${res.status}` };
    return {
      ok: true,
      value: {
        status: data?.status ?? 'removed',
        ...(data?.storefront !== undefined ? { storefront: data.storefront } : {}),
      },
    };
  }

  async list(): Promise<ServiceResult<readonly StorefrontRow[]>> {
    let res: Response;
    try {
      res = await fetchBorne(`${this.base}/storefronts`, { method: 'GET', headers: await this.headers() }, DELAI_LECTURE_MS);
    } catch {
      return { ok: false, reason: 'offline' };
    }
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    const rows = (await res.json().catch(() => null)) as StorefrontRow[] | null;
    return { ok: true, value: Array.isArray(rows) ? rows : [] };
  }

  async readListing(storefrontId: string, productVersionId: string): Promise<ServiceResult<SignedListing | undefined>> {
    let res: Response;
    try {
      res = await fetchBorne(
        `${this.base}/listings/by-pid/${encodeURIComponent(storefrontId)}/${encodeURIComponent(productVersionId)}/economics`,
        { method: 'GET', headers: await this.headers() },
        DELAI_LECTURE_MS,
      );
    } catch {
      return { ok: false, reason: 'offline' };
    }
    if (res.status === 404) return { ok: true, value: undefined };
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    // The listing AS STORED: `{ listing: { id, productVersionId, markup, version, status, … }, customerPriceFcfa, resellerCommission? }`.
    const data = (await res.json().catch(() => null)) as
      | { listing?: { id?: unknown; productVersionId?: unknown; markup?: unknown; version?: unknown; status?: unknown }; customerPriceFcfa?: unknown; resellerCommission?: unknown }
      | null;
    const franc = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
    const l = data?.listing;
    // An amount that is not a franc integer is a FAULT, never a number on her card.
    if (
      data === null || l === undefined ||
      typeof l.id !== 'string' ||
      typeof l.productVersionId !== 'string' ||
      typeof l.status !== 'string' ||
      !franc(data.customerPriceFcfa) ||
      !franc(l.markup) ||
      !(typeof l.version === 'number' && Number.isInteger(l.version) && l.version >= 1) ||
      (data.resellerCommission !== undefined && !franc(data.resellerCommission))
    ) {
      return { ok: false, reason: 'unreadable' };
    }
    return {
      ok: true,
      value: {
        listingId: l.id,
        productVersionId: l.productVersionId,
        customerPriceFcfa: data.customerPriceFcfa,
        status: l.status,
        markup: l.markup,
        version: l.version,
        ...(data.resellerCommission !== undefined ? { resellerCommission: data.resellerCommission as number } : {}),
      },
    };
  }
}

/* ------------------------------------------------------------ resolver -- */

/**
 * RESELLER-SEAM-HONESTY-1 — resolve the REAL HTTP client iff BOTH the base and the
 * write key are inlined at bundle time, else **`null`**. Dot access on
 * `process.env.EXPO_PUBLIC_*` (member-expression) so babel-preset-expo inlines them
 * — bracket access would survive to runtime unset.
 *
 * WHY `null` AND NOT A DEMO ADAPTER (the defect this replaces): returning
 * `DemoStorefrontService` meant an unset or mistyped env produced a SUCCESS TOAST
 * with nothing written anywhere — its `create`/`publish` cannot fail. `null` forces
 * the caller to have an honest UNCONFIGURED state instead of a false confirmation,
 * and the demo adapter now lives in `service.demo.ts`, imported by tests only, so it
 * is ABSENT from the published bundle rather than merely unselected.
 *
 * ONE variable now (ACCES-ARME-2): the base. There is no key to pair it with —
 * the credential is her session, read at each call through `lireBearer`.
 */
export function resolveStorefrontService(
  lireBearer: () => Promise<string | null> = async () => null,
): StorefrontServicePort | null {
  const base = baseSure(process.env.EXPO_PUBLIC_STOREFRONT_BASE);
  if (base !== null) return new HttpStorefrontService(base, lireBearer);
  return null;
}
