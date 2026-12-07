/**
 * VITRINE — §3.1 Storefront (la propriété de la revendeuse) + its PORT.
 *
 * CANON LANDED (v1.1.0, pin be2199c): StorefrontSchema carries the 7 §3.1
 * fields (tagline/bio/cover/avatar/theme/sections/featuredItems) additive and
 * defaulted — the promised pin-swap happened and the local shape is retired;
 * this module consumes the canon type + parses its demo data with the canon
 * schema in the conformance test (drift fails in vitest, never on a device).
 *
 * FLAG STOREFRONT-MEDIA-BACKING (named follow-on — NOT wired now): image
 * upload/hosting and the « vérification Séra » moderation backend DO NOT
 * EXIST. `cover.status` / `avatar.mode='photo'` are demo-fed states behind
 * this port; the K3 timers (§4.4) simulate the cycle honestly ([DEMO]-marked).
 * Swapping in the real media backend changes the ADAPTER, never the port.
 */

// CANON v1.1.0 (pin be2199c): StorefrontSchema now CARRIES the 7 §3.1 fields —
// the local shape is RETIRED; this surface consumes the canon type directly.
// Canon guards the boundary at name ≤ 120; the reseller app enforces 3–24 at
// ITS edit boundary (§3.1/QA §8.6) — the buyer only renders.
import type { Storefront } from '@platform/contracts';
import type { VitrineProduct } from './catalog';
// ENTETES-B — the app's own closed key list (this surface consumes the WIRE,
// not the canon package at runtime). Pinned to the EXECUTED canon import
// (STOREFRONT_HEADER_STYLES) by entetes.test.ts — a seventh canon style fails
// a buyer test instead of silently coercing to classique.
import { ENTETE_KEYS, type EnteteKey } from './entetes';
// THEMES-8b — same reasoning, same shape: the app's own closed habillage record
// is the runtime authority here, pinned to the EXECUTED canon import by
// themes-canon.test.ts, so a ninth canon habillage fails a buyer test rather
// than reaching `VITRINE_THEMES[key]` as `undefined`.
import { VITRINE_THEMES, DEFAULT_THEME, type VitrineThemeKey } from './themes';

export type { Storefront };

/** S8 trust data riding the vitrine (render-only, system-locked — never themed, never edited). */
export interface VitrineTrust {
  /** « N ventes livrées par Séra » — exact count, hidden below 1. */
  readonly deliveredCount: number;
  /** Review chip appears only at ≥ 3 verified reviews (§9.4 frozen threshold). */
  readonly rating: string;
  readonly reviewCount: number;
  /** Demo (test-data) trust → rendered with the honest « démo » discipline. */
  readonly demo: boolean;
  /** VITRINE-VRAIE-1 (AUDIT-3 B-05) — the service could not say how many
   *  sales were delivered: neither « N ventes livrées » nor « Nouvelle
   *  vendeuse » is true then, so neither is drawn. */
  readonly inconnu?: boolean;
}

/** VITRINE-VRAIE-1 — what a reader asks of the boutique read: the articles a
 *  product link names (described first, alone), or — absent — the whole shop. */
export interface DemandeLecture {
  readonly pids?: readonly string[];
}

/**
 * PER-PRODUCT VOICE NOTE — the reseller's optional recorded note about ONE
 * product (LOCAL shape; canon has none yet — see the canon-needs note below).
 * The BUYER only ever renders a `ready` note (a real, playable url): a note the
 * reseller just recorded is `pending` on her side (no server persists it), so
 * it is NOT buyer-visible — honesty law (queued = pending, never « en ligne »).
 * `recording`/`recorded` are reseller-only capture states, never seen here.
 *
 * CANON WOULD NEED (report, not built): one additive, defaulted field on
 * StorefrontSchema — `productNotes?: Record<pid, { status; url; durationMs }>`
 * (status enum below), mirroring how cover/avatar landed additive in v1.1.0.
 */
export type ProductVoiceStatus = 'none' | 'recording' | 'recorded' | 'pending' | 'ready';
export interface ProductVoiceNote {
  readonly status: ProductVoiceStatus;
  /** Playable source when `ready`; null until a real take exists. */
  readonly url: string | null;
  /** Displayed length (« 0:01 »). 0 until captured. */
  readonly durationMs: number;
}
/** pid → note. Absent pid = no note = the buyer renders NOTHING (no gap). */
export type ProductVoiceNotes = Readonly<Record<string, ProductVoiceNote>>;

export interface StorefrontProfilePort {
  /** Resolve a slug to its storefront — undefined = honest not-found (V5). A
   * PRIVATE storefront still resolves (loi 4: no « boutique fermée » exists).
   * `notes` carries the per-product voice notes (only `ready` ones play).
   *
   * ASYNC (STOREFRONT-READ-PATH-1): a real HTTP adapter fetches the storefront
   * from storefront-service; the demo adapter resolves synchronously but returns
   * the same Promise shape so callers await ONE seam. undefined still = the
   * honest not-found the flow renders (VitrineEtat 'invalid'). */
  resolve(slug: string, demande?: DemandeLecture): Promise<
    | {
        storefront: Storefront;
        trust: VitrineTrust;
        notes: ProductVoiceNotes;
        /**
         * BUYER-LIVE-WIRE-3 — the products the SERVICE described, carried through
         * to the renderer. Absent ⇒ the demo seed path (the offline harness).
         *
         * THE DEFECT THIS CLOSES: the service has emitted this array since
         * REAL-PRODUCT-RENDER-1 and NOTHING READ IT. The renderer mapped
         * `curatedItems` through the DEMO SEED, so a real `productVersionId` —
         * which is not a seed pid — resolved to nothing and a shop with a genuine
         * published product rendered ZERO TILES. The shapes are identical by
         * design (`VitrineProductRecord` ≡ `VitrineProduct`), so this is carried
         * with zero transformation, exactly as `catalog.ts` always intended.
         */
        products?: readonly VitrineProduct[];
        /**
         * VITRINE-VRAIE-1 (AUDIT-3 B-01) — some articles she lists could not
         * be described just now (a supply hiccup, a page that did not land).
         * The page says so and offers « Réessayer »; it never reads as an
         * empty shop or a dead link.
         */
        incomplet?: boolean;
        /**
         * CONTACT-WHATSAPP-1 — the reseller's registration number, wa.me-ready
         * digits, already normalized and vouched for SERVER-SIDE (active
         * account only; the service omits the key otherwise). Re-checked at
         * this boundary like every other wire field: digits or absent. Absent
         * ⇒ no WhatsApp tap renders anywhere — the honest no-contact state.
         */
        whatsapp?: string;
      }
    | undefined
  >;
}

/* ------------------------------------------------------------------ DEMO -- */

/** V1 — jour 1, the default that must suffice (§5 V1: most resellers never customise). */
const AICHA_DEFAULT: Storefront = {
  id: 'sf_aicha',
  resellerId: 'res_aicha',
  slug: 'aicha-4821',
  name: 'Chez Aïcha Mode',
  tagline: '',
  bio: '',
  zone: 'Gounghin, Ouagadougou',
  category: 'mode',
  createdAt: '2026-07-01T08:00:00.000Z',
  updatedAt: '2026-07-19T08:00:00.000Z',
  theme: 'laterite',
  cover: { status: 'none' },
  avatar: { mode: 'monogram' },
  curatedItems: ['p1', 'p2', 'p4', 'p5', 'p7', 'p8', 'k1', 'p3'],
  featuredItems: [],
  sections: [],
  // canon §5.6 field — the published / en-ligne fact; the LINK always resolves (loi 4).
  // DECOUVERTE-RETIREE-1: no directory reads it any more (SP-I05 amended).
  discoverable: true,
  // ENTETES-B — jour 1: the shipped default header, exactly as canon backfills it
  headerStyle: 'classique',
  // VOIX-PRODUIT — the canon default. The DEMO's own notes live in
  // AICHA_VOICE_NOTES beside the profile, never on the storefront record, so
  // this stays what canon backfills for a real shop: no note.
  productNotes: {},
};

/** V2 — the customised variant (Indigo · cover · à la une · sections), §5 V2 exact. */
const AICHA_CUSTOMISED: Storefront = {
  ...AICHA_DEFAULT,
  tagline: 'Le wax et le cuir, choisis à la main',
  bio: 'Je choisis chaque pièce moi-même chez des vendeurs vérifiés — livrée scellée par Séra, inspectée avant de payer.',
  theme: 'indigo',
  // ENTETES-C — NON-default framings on purpose (the ENTETES-B headerStyle
  // rule): a test driving the customised variant sees HER values ride the
  // port, not the defaults agreeing with themselves. The avatar stays
  // monogram and the cover url-less, exactly as before — the framing is
  // carried data here, exercised on the render by the tests' own fixtures.
  cover: { status: 'live', focus: { x: 30, y: 70 } },
  avatar: { mode: 'monogram', focus: { x: 40, y: 20 } },
  // ENTETES-B — a NON-classique key on purpose, so every path a test drives
  // through the customised variant exercises the field-driven header honestly.
  headerStyle: 'royale',
  featuredItems: ['p1', 'p5'],
  sections: [
    { id: 's1', name: 'Mode & tissus', pids: ['p2', 'p7', 'p8'] },
    { id: 's2', name: 'Sacs & chaussures', pids: ['p4', 'p3'] },
    { id: 's3', name: 'Maison & beauté', pids: ['p5', 'k1'] },
  ],
};

const AICHA_TRUST: VitrineTrust = { deliveredCount: 16, rating: '4,8', reviewCount: 12, demo: true };

/**
 * A REAL storefront's trust (BUYER-REAL-HONESTY-1, VITRINE-VRAIE-1): HER count
 * of delivered sales as the service counts it, no rating, no reviews, and
 * `demo:false` — never another reseller's sixteen deliveries. Zero is a real
 * answer (« Nouvelle vendeuse »); a count the service did not give is UNKNOWN,
 * and unknown draws neither claim.
 */
function confianceReelle(ventesLivrees: unknown): VitrineTrust {
  return typeof ventesLivrees === 'number' && Number.isInteger(ventesLivrees) && ventesLivrees >= 0
    ? { deliveredCount: ventesLivrees, rating: '', reviewCount: 0, demo: false }
    : { deliveredCount: 0, rating: '', reviewCount: 0, demo: false, inconnu: true };
}

/**
 * V-demo voice notes — two products carry a `ready` note ([DEMO] placeholder
 * tone, STOREFRONT-MEDIA-BACKING). p1 is featured, p5 is a regular tile, so the
 * « Note vocale » affordance is demonstrable on a featured tile, a grid tile, and
 * both their product pages. Everything else has no note → the buyer sees
 * nothing (no placeholder gap). Swapping in the real media backend replaces
 * these urls; the shape and the player never change.
 */
// FOUNDER ORDER (2026-07-22): EVERY curated product carries a ready [DEMO]
// note, so the « Note vocale » card is present and playable on every shared C1 —
// not just p1/p5. Same placeholder asset; the media backend swaps the url.
//
// BUNDLE-SANS-ZOD-1 (AUDIT-SHOP-2 F-88): the tone is fetched HERE, lazily —
// its 3.7 KB gzip rode the entry bundle for every real buyer while only this
// demo adapter (and the `?demo-cliente=` harness) ever plays it. `resolve` is
// already async, so the chunk lands on the one microtask that needs it.
const AICHA_NOTE_PIDS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p7', 'p8', 'k1'] as const;
async function aichaVoiceNotes(): Promise<ProductVoiceNotes> {
  // VOIX-HORS-LIGNE (ci #633 on the Tier 3 merge): this chunk is lazy and
  // NOT precached (SW-PRECACHE-1), so a cold offline open of the demo shop
  // whose notes were never fetched online rejected here — and the whole
  // resolve with it: the buyer got the offline card instead of the shop. The
  // notes are an enhancement; the shop is not. Locally the walk never saw it
  // because Chromium 141's offline emulation does not reach a service
  // worker's own fetch (the chunk quietly came from the live server); the
  // runner's Chromium 149 told the truth.
  let asset: { DEMO_VOICE_URL: string; DEMO_VOICE_DURATION_MS: number };
  try {
    asset = await import('./voice-asset');
  } catch {
    return {};
  }
  const note: ProductVoiceNote = { status: 'ready', url: asset.DEMO_VOICE_URL, durationMs: asset.DEMO_VOICE_DURATION_MS };
  return Object.fromEntries(AICHA_NOTE_PIDS.map((pid) => [pid, note]));
}

/**
 * The demo adapter. `aicha-4821` resolves to the DEFAULT profile; the audit
 * harness swaps in the customised profile via `demoProfileVariant`. Unknown
 * slugs are honest not-found. (VITRINE-REAL-BACKING / the storefront-service
 * feed replaces this adapter; the port does not change.)
 */
export function demoStorefrontPort(variant: 'default' | 'customised' | 'empty' | 'private' = 'default'): StorefrontProfilePort {
  return {
    // async only to satisfy the widened port seam — the demo data is in-process,
    // so this resolves on the next microtask with no network (the offline harness).
    async resolve(slug: string) {
      if (slug !== 'aicha-4821') return undefined;
      if (variant === 'empty') {
        // V6 — before the first article: identity present, zero products, no
        // review chip yet (< 3 avis — a new reseller's honest day 1), no notes.
        return {
          storefront: { ...AICHA_DEFAULT, curatedItems: [] },
          trust: { deliveredCount: 0, rating: '', reviewCount: 0, demo: true },
          notes: {},
        };
      }
      const notes = await aichaVoiceNotes();
      if (variant === 'customised') return { storefront: AICHA_CUSTOMISED, trust: AICHA_TRUST, notes };
      // privée (canon §5.6, loi 4): discoverable:false, and the PRODUCT LINK still
      // resolves — there is no « boutique fermée ». The product page mounts
      // exactly as for a published store. DECOUVERTE-RETIREE-1 (SP-I05 amended):
      // there is no directory left for the flag to hide her from; the link is
      // the only road to any store.
      if (variant === 'private') return { storefront: { ...AICHA_DEFAULT, discoverable: false }, trust: AICHA_TRUST, notes };
      return { storefront: AICHA_DEFAULT, trust: AICHA_TRUST, notes };
    },
  };
}

/* --------------------------------------------------------- REAL (partial) -- */

/**
 * A described product needs the five fields the tile renders — nothing else.
 *
 * CATEGORY-WIRE-1 adds NO sixth requirement, on purpose. `category` arrives
 * from canon v3.0.0, so an older deployed Worker omits it; requiring it would
 * make every product on that Worker fail this check and VANISH from her page.
 * A young field must never be able to empty a shop.
 *
 * A MALFORMED CATEGORY IS NOT THE PRODUCT'S FAULT EITHER (verifier finding).
 * This function briefly rejected a non-string category — and rejecting HERE
 * means `filter` DROPS THE WHOLE RECORD, so `category: 5` deleted the product
 * from her grid and sent her product link to the not-found screen. That is the
 * same shop-emptying failure the paragraph above refuses, reached by a bad
 * value instead of an absent one, and the comment that used to sit here
 * claimed the opposite ("falls back to the conservative row"). It does not
 * fall back; it disappears. So the category is NOT validated here at all — it
 * is STRIPPED at the boundary below, exactly as `headerStyle` and the
 * cover/avatar `focus` already are, and a stripped category is an absent one:
 * the conservative row.
 *
 * BORNES-VITRINE-1 (AUDIT-SHOP-2 F-55) — THE PHOTOGRAPHS FOLLOW THE SAME LAW.
 * This guard used to ask `Array.isArray(assetRefs)` and nothing about the
 * items, so `assetRefs: [123]` passed here and threw in the renderer's
 * `esc(vignette(123))` — before `innerHTML`, so the whole shop went BLANK on
 * one bad photograph reference (the audit measured it). The four fields the
 * tile cannot draw without stay required; the photographs are normalised in
 * `productFromWire`: a non-string item is dropped, a non-array is no photo.
 * A product without a usable photograph is a « sans photo » tile, never a
 * vanished product and never a blank page.
 */
function looksLikeProduct(v: unknown): v is VitrineProduct {
  if (v === null || typeof v !== 'object') return false;
  const p = v as VitrineProduct;
  return (
    // A pid is an IDENTIFIER — it lands in `data-pid="${pid}"` on the page and
    // in `applyFavoriteState`'s `[data-pid="${pid}"]` selector. The contract
    // types `productVersionId` as a bare string, so the boundary pins the
    // charset: real pids are `p1`/`pv-real-0001`; anything carrying markup or
    // selector metacharacters is not a product Boutik+ published, and is
    // dropped here (fail closed) rather than rendered (audit D1).
    typeof p.pid === 'string' &&
    /^[A-Za-z0-9_-]+$/.test(p.pid) &&
    typeof p.name === 'string' &&
    typeof p.priceFcfa === 'number' &&
    typeof p.inStock === 'boolean'
  );
}

/** A wire collection of identifiers: the strings it holds, nothing else — a non-array is empty. */
function chaines(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
/** A wire text: the string it is, or nothing. */
function texte(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
/**
 * BORNES-VITRINE-1 — a wire `cover`/`avatar`: the object with its `url` kept
 * only as a string (a number reached `esc(...).replace` and threw), its
 * `focus` through the ENTETES-C sanitizer, or the seed's default when the
 * field is absent or not an object with its discriminant. The renderer draws
 * `none`/`monogram` as the woven habillage — the designed empty state.
 */
function partFromWire<T extends { readonly focus?: unknown; readonly url?: unknown }>(
  raw: unknown,
  discriminant: 'status' | 'mode',
  fallback: T,
): T {
  if (raw === null || typeof raw !== 'object') return fallback;
  const part = raw as T & Record<'status' | 'mode', unknown>;
  if (typeof part[discriminant] !== 'string') return fallback;
  const { url, ...rest } = part;
  return sanitizeFocus({ ...rest, ...(typeof url === 'string' ? { url } : {}) } as T);
}

/**
 * CATEGORY-WIRE-1 — the category normalised at the ONE network boundary, on the
 * `headerStyleFromWire` precedent. A non-string (or absent) category becomes an
 * ABSENT key rather than a dropped product: `inspectionPour` then returns the
 * conservative §6.2 row and §6.1 refuses Option B, which is the fail-closed
 * behaviour the whole field was specified to have. Downstream never sees a
 * `category` that is not a string, so no consumer needs to re-check it.
 */
function productFromWire(p: VitrineProduct): VitrineProduct {
  // VIDEO-PRODUIT — same boundary law as `category`: a non-string (or absent)
  // videoRef becomes an ABSENT key; downstream never re-checks it.
  const { category, videoRef, assetRefs, ...rest } = p;
  return {
    ...rest,
    // BORNES-VITRINE-1 — only string references reach the renderer.
    assetRefs: chaines(assetRefs),
    ...(typeof category === 'string' ? { category } : {}),
    ...(typeof videoRef === 'string' && videoRef !== '' ? { videoRef } : {}),
  };
}

/**
 * A storefront looks real when the service handed back an id, a slug and a
 * NAME — the renderer reads `name` in eight places (the monogram, the title,
 * the WhatsApp line) and a shop without one is not a shop Boutik+ published:
 * the honest not-found, never a throw (BORNES-VITRINE-1). Every OTHER field
 * the page reads is defaulted at the boundary below, so an old or partial
 * projection draws the designed empty states instead of a blank.
 */
function looksLikeStorefront(v: unknown): v is Storefront {
  if (typeof v !== 'object' || v === null) return false;
  const sf = v as Storefront;
  return typeof sf.id === 'string' && typeof sf.slug === 'string' && typeof sf.name === 'string';
}

/* Test seams — CATEGORY-WIRE-1 r2. Both are boundary logic a verifier proved
 * was unasserted; exported so a test can drive them directly rather than
 * through a full mount, which is what let two mutations stay green. */
export const looksLikeProductForTest = looksLikeProduct;
export const productFromWireForTest = productFromWire;

/**
 * ENTETES-B — the wire's headerStyle, validated AT THE PORT BOUNDARY. An OLD
 * deployed service omits the field entirely, and this static page must keep
 * rendering (classique, the shipped default) rather than break on the absence;
 * an unknown value falls back the same way — never an unstyled header.
 */
function headerStyleFromWire(raw: unknown): EnteteKey {
  return typeof raw === 'string' && (ENTETE_KEYS as readonly string[]).includes(raw) ? (raw as EnteteKey) : 'classique';
}

/**
 * THEMES-8b (verifier finding) — the wire's `theme`, validated at the SAME
 * boundary, and for a harder reason than the header's.
 *
 * `headerStyle` had this guard from its first day; `theme` never did, and the
 * difference is a crash. `applyTheme` reads `VITRINE_THEMES[key].accent`
 * (themes.ts) and `render.ts` reads `VITRINE_THEMES[sf.theme]` at four more
 * sites — an unknown key is `undefined` there, so `.accent` throws, and the
 * throw happens BEFORE `root.innerHTML` is assigned (flows.ts). The buyer would
 * get a blank page: not the offline state, not a default habillage, nothing.
 *
 * THAT IS REACHABLE BECAUSE THE THREE ARTIFACTS DEPLOY SEPARATELY. The service
 * can be ahead of a cached PWA bundle by one habillage — the mirror image of
 * « Pas enregistré », which was this same skew pointing the other way. Guarded
 * here, an unknown habillage costs the seller her colours and nothing else.
 */
function themeFromWire(raw: unknown): VitrineThemeKey {
  return typeof raw === 'string' && Object.prototype.hasOwnProperty.call(VITRINE_THEMES, raw)
    ? (raw as VitrineThemeKey)
    : DEFAULT_THEME;
}

/**
 * ENTETES-C — a wire `focus`, validated the same way (the `headerStyleFromWire`
 * pattern): a canon-shaped pair — integers 0–100, exactly {x, y} — passes
 * through; anything else (floats, strings, lone axes, extra keys, a hostile
 * wire) yields `undefined`, so downstream code never sees garbage.
 */
export function focusFromWire(raw: unknown): { x: number; y: number } | undefined {
  if (raw === null || typeof raw !== 'object' || Object.keys(raw).length !== 2) return undefined;
  const { x, y } = raw as { x?: unknown; y?: unknown };
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 100 &&
    typeof y === 'number' && Number.isInteger(y) && y >= 0 && y <= 100
    ? { x, y }
    : undefined;
}

/** The CSS `object-position` a stored framing renders as — `undefined` when
 *  there is none, so the style's own contract framing stays in charge. Shared
 *  by the classique render and the five headers (ONE reading, no drift). */
export function focusPosition(raw: unknown): string | undefined {
  const f = focusFromWire(raw);
  return f === undefined ? undefined : `${f.x}% ${f.y}%`;
}

/**
 * PHOTOS-LEGERES-1 (AUDIT-4 B-02) — her cover and portrait, asked SMALL: the
 * service answers the copy her phone made (640 px cover, 384 px portrait), or
 * the photo itself while none exists. Every header, the account card and the
 * product link draw her photos through this, so no buyer screen downloads the
 * 2048 px original. Only a served address grows the ask (`vignette`'s rule).
 */
export function petite(ref: string): string {
  if (!/^https?:\/\//.test(ref)) return ref;
  return `${ref}${ref.includes('?') ? '&' : '?'}v=petite`;
}

/** ENTETES-C — strip a non-canon `focus` OFF a wire sub-object (cover/avatar)
 *  so the resolved storefront carries either a valid pair or no key at all. */
function sanitizeFocus<T extends { readonly focus?: unknown }>(part: T): T {
  const f = focusFromWire(part.focus);
  const { focus: _dropped, ...rest } = part;
  return (f === undefined ? rest : { ...rest, focus: f }) as T;
}

/**
 * The REAL storefront adapter (STOREFRONT-READ-PATH-1). It fetches the storefront
 * from storefront-service (`GET {base}/s/{slug}` → the buyer-safe StorefrontView)
 * and returns it as the real storefront.
 *
 * BUYER-REAL-HONESTY-1 — trust and notes are ABSENT, never borrowed. This
 * adapter previously returned `{...AICHA_TRUST}` and `AICHA_VOICE_NOTES` for
 * EVERY real storefront, so a real reseller's page displayed sixteen deliveries,
 * 4,8 stars and twelve reviews she never earned — and played ANOTHER RESELLER'S
 * recorded voice as if it were hers. Both are removed at the source:
 *   · TRUST → HER delivered-sales count from the service (VITRINE-VRAIE-1),
 *     unknown when the service gives none (`confianceReelle`).
 *   · NOTES → HER OWN notes from the wire (VOIX-PRODUIT, `notesFromWire`).
 * The DEMO port keeps its demo trust and demo notes untouched (offline harness).
 *
 * A 404 (unknown slug) resolves to `undefined` — the honest not-found the flow
 * renders as VitrineEtat 'invalid'; a missing network or service raises
 * `VitrineOffline` (`lireVue`); never a neighbouring store.
 */
/**
 * VOIX-PRODUIT — the wire's `productNotes` turned into the shape the render
 * already speaks, defensively.
 *
 * WHY A PARSER AND NOT A CAST: this is a network boundary. The buyer plays
 * whatever url lands here, so a missing, blank or non-string url must drop the
 * ENTRY — not reach an <audio> element that then fails silently and leaves her
 * tapping a dead button. Everything that survives is `ready` WITH a real url,
 * which is exactly what the existing render contract means by a playable note.
 *
 * `durationMs` is normalised rather than trusted: it drives « 0:08 », and a
 * negative or fractional value would print nonsense next to a real recording.
 */
function notesFromWire(raw: unknown): ProductVoiceNotes {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, ProductVoiceNote> = {};
  for (const [pid, value] of Object.entries(raw as Record<string, unknown>)) {
    if (pid === '' || value === null || typeof value !== 'object') continue;
    const { url, durationMs } = value as { url?: unknown; durationMs?: unknown };
    if (typeof url !== 'string' || url === '') continue;
    const ms = typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0 ? Math.floor(durationMs) : 0;
    out[pid] = { status: 'ready', url, durationMs: ms };
  }
  return out;
}

/** audit F3 — raised by the HTTP port when the fetch itself throws (no
 *  connection), so the mount can tell « pas de connexion » from a real
 *  not-found. Never raised by the demo port; caught in `mountVitrine` and on
 *  the signed road in `main.ts` (LIEN-HORS-LIGNE-1).
 *
 *  `raison` names WHICH absence it was (AUDIT-SHOP-2 F-52): `reseau` — the
 *  fetch itself threw (no connection); `service` — the service was reached and
 *  did not answer as itself (a 5xx, a proxy page). Both earn « Réessayer »,
 *  never « lien invalide »; they differ only in the sentence. */
export class VitrineOffline extends Error {
  constructor(readonly raison: 'reseau' | 'service' = 'reseau') {
    super('vitrine-offline');
    this.name = 'VitrineOffline';
  }
}

/**
 * PAUSE-VENTE-1 (founder ruling 2026-09-17: « paused resellers can not sell
 * anything until they are reactivated ») — the service answered the shop's
 * PAUSE instead of the shop: `{ enPause: true, name, slug }` on a 200. Raised
 * by the HTTP port the way `VitrineOffline` is, and for the same reason: kept
 * OUT of the resolve return type so every caller that reads a storefront is
 * untouched, and caught at the two mounts (`mountVitrine`, the signed road)
 * that draw the designed pause card with her name on it.
 */
export class VitrinePause extends Error {
  /** EN-LIGNE-1 (founder ruling 2026-10-02) — the same closed card for a shop
   *  that is not en ligne: `raison` names which closure it is, so the card says
   *  « fait une pause » or « n'est pas en ligne », never the other. */
  constructor(readonly nom: string, readonly raison: 'pause' | 'hors_ligne' = 'pause') {
    super('vitrine-pause');
    this.name = 'VitrinePause';
  }
}

/** The pause projection, and nothing that merely resembles it: the flag must
 *  be the literal `true` and the name a string — a shop record never carries
 *  `enPause`, so a real storefront can never be read as a pause. */
function looksLikePause(v: unknown): v is { enPause: true; name: string } | { horsLigne: true; name: string } {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as { enPause?: unknown; horsLigne?: unknown; name?: unknown };
  return (p.enPause === true || p.horsLigne === true) && typeof p.name === 'string';
}

/**
 * VITRINE-VRAIE-1 (AUDIT-3 B-06) — how long ONE boutique read may hang before
 * the buyer is shown the designed offline card with « Réessayer ». The
 * delivery-tracking read's floor (`LECTURE_COMMANDE_TIMEOUT_MS`): slow on a
 * congested cell is twelve seconds; a read that never settles left her on a
 * blank page with nothing to press.
 */
export const LECTURE_VITRINE_TIMEOUT_MS = 12_000;

/** The Worker describes at most ten asked articles per read (`MAX_PIDS_DEMANDES`). */
const MAX_PIDS_DEMANDES = 10;
/** A shop is read in pages; past this many the rest is said, never silently dropped. */
const MAX_PAGES_VITRINE = 20;

/**
 * One read of the boutique road, bounded in time. `undefined` is a 4xx — the
 * honest not-found; the two absences that are NOT the link's fault raise
 * `VitrineOffline` with the name of what happened.
 *
 * audit F3: a THROWN fetch is « pas de connexion », NOT a wrong link. Raise the
 * OFFLINE marker so the mount routes the designed offline surface — kept OUT
 * of the resolve return type so every not-found caller is untouched.
 * LIEN-HORS-LIGNE-1 (AUDIT-SHOP-2 F-52) — a 5xx, or a 2xx whose body is not
 * JSON (a proxy or captive-portal page), is the SERVICE not answering.
 * VITRINE-VRAIE-1 — a 429 is the read limiter (§4.1) asking her to wait: the
 * service's answer, never « ce lien ne mène à aucune boutique ». The timer
 * covers the body as well as the headers: a stream that stalls mid-body is
 * the same hang. `AbortController` (not `AbortSignal.timeout`, which the
 * targeted WebViews do not all carry), guarded so its absence degrades to
 * the unbounded read rather than a throw.
 */
async function lireVue(url: string): Promise<unknown> {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const stall = ctrl === null ? null : setTimeout(() => ctrl.abort(), LECTURE_VITRINE_TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' }, ...(ctrl !== null ? { signal: ctrl.signal } : {}) });
    } catch {
      throw new VitrineOffline();
    }
    if (res.status >= 500 || res.status === 429) throw new VitrineOffline('service');
    if (!res.ok) return undefined; // 404 and any other 4xx → honest not-found
    const view: unknown = await res.json().catch(() => null);
    if (view === null) throw new VitrineOffline(ctrl?.signal.aborted === true ? 'reseau' : 'service');
    return view;
  } finally {
    if (stall !== null) clearTimeout(stall);
  }
}

/** A page's described articles, through the same five-field check as the first. */
function produitsDe(view: unknown): VitrineProduct[] | undefined {
  const raw = (view as { products?: unknown } | null)?.products;
  return Array.isArray(raw) ? raw.filter(looksLikeProduct).map(productFromWire) : undefined;
}

export function httpStorefrontPort(baseUrl: string): StorefrontProfilePort {
  const base = baseUrl.replace(/\/+$/, '');
  return {
    async resolve(slug: string, demande?: DemandeLecture) {
      const racine = `${base}/s/${encodeURIComponent(slug)}`;
      // A product link asks for ITS article(s): the Worker describes those
      // first and alone, wherever they sit in her shop (AUDIT-3 B-01).
      const pids = [...new Set((demande?.pids ?? []).filter((p) => /^[A-Za-z0-9_-]+$/.test(p)))].slice(0, MAX_PIDS_DEMANDES);
      const view = await lireVue(pids.length > 0 ? `${racine}?pid=${encodeURIComponent(pids.join(','))}` : racine);
      if (view === undefined) return undefined;
      // PAUSE-VENTE-1 — the founder paused her: the service says so on a 200
      // with her name and no products. Decided BEFORE the storefront check,
      // which would otherwise read this honest answer as « lien invalide ».
      // EN-LIGNE-1 — a shop not en ligne answers the same way, with its own flag.
      if (looksLikePause(view)) throw new VitrinePause(view.name, (view as { horsLigne?: unknown }).horsLigne === true ? 'hors_ligne' : 'pause');
      if (!looksLikeStorefront(view)) return undefined;
      // BUYER-LIVE-WIRE-3 — the service's `products` ride through, each record
      // checked for the five fields the tile renders. VITRINE-VRAIE-1: a wire
      // without the array is a shop with nothing described — never the demo
      // seed (AUDIT-3 B-02); `products` is absent only on the demo port.
      const products = produitsDe(view) ?? [];
      let incomplet = (view as { incomplet?: unknown }).incomplet === true;
      // VITRINE-VRAIE-1 (AUDIT-3 B-01) — the WHOLE shop, page by page. The
      // first answer names where the next page starts (`suite`), which is also
      // the page size; the rest are asked together. A page that does not land
      // costs the articles it held, said on the page — never the shop.
      const suite = (view as { suite?: unknown }).suite;
      if (pids.length === 0 && typeof suite === 'number' && Number.isInteger(suite) && suite > 0) {
        const total = chaines((view as { curatedItems?: unknown }).curatedItems).length;
        const departs: number[] = [];
        for (let d = suite; d < total; d += suite) departs.push(d);
        if (departs.length > MAX_PAGES_VITRINE - 1) {
          departs.length = MAX_PAGES_VITRINE - 1;
          incomplet = true;
        }
        const pages = await Promise.all(departs.map((d) => lireVue(`${racine}?depuis=${d}`).catch(() => undefined)));
        for (const page of pages) {
          const lus = page !== undefined && looksLikeStorefront(page) ? produitsDe(page) : undefined;
          if (lus === undefined) {
            incomplet = true;
            continue;
          }
          if ((page as { incomplet?: unknown }).incomplet === true) incomplet = true;
          for (const p of lus) if (!products.some((q) => q.pid === p.pid)) products.push(p);
        }
      }
      // ENTETES-B — the field is normalised HERE, once, so every consumer of the
      // resolved storefront reads a valid key (old wire without it ⇒ classique).
      // ENTETES-C — the framing gets the same treatment: a non-canon `focus` on
      // cover/avatar is STRIPPED at this one boundary, never seen downstream.
      const withHeader = {
        ...view,
        headerStyle: headerStyleFromWire((view as { headerStyle?: unknown }).headerStyle),
        // THEMES-8b — normalised HERE, once, like the header beside it: every
        // downstream reader indexes VITRINE_THEMES with a key that exists.
        theme: themeFromWire((view as { theme?: unknown }).theme),
      } as Storefront;
      // BORNES-VITRINE-1 (AUDIT-SHOP-2 F-55) — every field the page reads is
      // made SAFE HERE, once: the collections are the strings they hold, the
      // texts are strings or empty, cover and avatar carry the seed's default
      // when absent. A storefront the service handed back without `cover`
      // threw at `sf.cover.status` before `innerHTML` — a blank page for the
      // buyer on one missing field. Now it draws the designed empty states.
      const w = withHeader as unknown as Record<string, unknown>;
      const storefront: Storefront = {
        ...withHeader,
        zone: texte(w['zone']),
        tagline: texte(w['tagline']),
        bio: texte(w['bio']),
        curatedItems: chaines(w['curatedItems']),
        featuredItems: chaines(w['featuredItems']),
        sections: Array.isArray(w['sections']) ? (w['sections'] as Storefront['sections']) : [],
        cover: partFromWire<Storefront['cover']>(w['cover'], 'status', { status: 'none' }),
        avatar: partFromWire<Storefront['avatar']>(w['avatar'], 'mode', { mode: 'monogram' }),
      };
      // VOIX-PRODUIT — HER OWN notes now arrive on the wire, so the `{}` that
      // BUYER-REAL-HONESTY-1 put here is replaced by the real thing rather than
      // relaxed. The honesty rule it enforced is UNCHANGED and is what this
      // parser keeps: a note is rendered only if it is THIS shop's and playable.
      // The service already ships ready-only, so this is the second line —
      // network boundary, hostile shape, same discipline as `products`.
      // VITRINE-VRAIE-1 (AUDIT-3 B-05) — TRUST is HER count now: the Worker
      // counts her delivered sales and serves it on the first page. Absent or
      // malformed is unknown, never zero and never borrowed.
      const notes = notesFromWire((view as { productNotes?: unknown }).productNotes);
      // CONTACT-WHATSAPP-1 — digits or absent, decided HERE once (network
      // boundary, hostile shape — the `products` discipline). 10–15 digits is
      // the wa.me-usable band the service already normalized into; anything
      // else is treated as absent rather than becoming a dead link.
      const rawWa = (view as { whatsapp?: unknown }).whatsapp;
      const whatsapp = typeof rawWa === 'string' && /^\d{10,15}$/.test(rawWa) ? rawWa : undefined;
      return {
        storefront,
        trust: confianceReelle((view as { ventesLivrees?: unknown }).ventesLivrees),
        notes,
        products,
        ...(incomplet ? { incomplet: true } : {}),
        ...(whatsapp !== undefined ? { whatsapp } : {}),
      };
    },
  };
}

/**
 * Choose the storefront port by the environment (the `resolveMediaStore` /
 * `resolveStorefrontStore` client analogue): the REAL HTTP adapter iff a service
 * base is configured at build time, the in-process DEMO adapter otherwise. Read
 * defensively so vitest (no Vite env) and any non-Vite context resolve to demo —
 * the harness must work with no service reachable.
 */
export function resolveStorefrontPort(): StorefrontProfilePort {
  const env = (import.meta as { env?: { VITE_STOREFRONT_BASE?: string } }).env;
  const base = env?.VITE_STOREFRONT_BASE;
  return base ? httpStorefrontPort(base) : demoStorefrontPort();
}
