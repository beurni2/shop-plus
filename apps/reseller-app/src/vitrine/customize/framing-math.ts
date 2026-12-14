/**
 * ENTETES-C — the framing sheet's PURE math. No react-native import: every
 * function here is EXECUTED by Node tests, and the sheet imports THESE — the
 * preview is the tested function, never an inline re-derivation (what she sees
 * while dragging is what CSS `object-position` does on her buyer page).
 *
 * THE MODEL is CSS `object-fit: cover` + `object-position: x% y%`, exactly as
 * the buyer render emits it:
 *   · the image is COVER-SCALED: scale = max(frameW/imgW, frameH/imgH);
 *   · along an axis where the scaled image overflows the frame, the crop
 *     offset is `(scaledSize − frameSize) · p/100` — p 0 shows the start edge,
 *     p 100 the end edge, 50 the centre;
 *   · the preview translates the image by MINUS that offset;
 *   · a drag of Δpx moves the image WITH the finger, so the percentage moves
 *     AGAINST it: Δp = −Δpx · 100 / overflow. Clamped 0–100, rounded to
 *     integers — the canon `StorefrontPhotoFocusSchema` stores integers.
 *
 * Deterministic only (loi 5): the numbers are HER hand on the photo. There is
 * no face detection, no saliency, nothing "smart" — the default IS the header
 * style's contract position, below.
 */

import type { HeaderStyleKey, PhotoFocus } from './storefront';

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The cover-scaled (object-fit: cover) size of `image` inside `frame`. */
export function coverScaledSize(image: Size, frame: Size): Size {
  if (image.width <= 0 || image.height <= 0) return { width: frame.width, height: frame.height };
  const scale = Math.max(frame.width / image.width, frame.height / image.height);
  return { width: image.width * scale, height: image.height * scale };
}

/** How far the scaled image overhangs the frame on one axis (never negative). */
export function overflowFor(scaledSize: number, frameSize: number): number {
  return Math.max(0, scaledSize - frameSize);
}

/** CSS object-position: the crop offset at percentage `p` on one axis. */
export function offsetFor(scaledSize: number, frameSize: number, p: number): number {
  return (overflowFor(scaledSize, frameSize) * p) / 100;
}

/** The preview translate for percentage `p` — the exact negative of the crop
 *  offset, so the sheet shows the same pixels the buyer page will crop to. */
export function translateFor(scaledSize: number, frameSize: number, p: number): number {
  return -offsetFor(scaledSize, frameSize, p);
}

/** Clamp + integer-round a percentage (canon stores integers 0–100). */
/** The sheet's stage bounds — the frame fits this box on a small phone.
 *  HERE, in the pure module, so the drag-regression tests execute the SAME
 *  numbers the sheet renders from (verifier MINOR, 2026-08-13: the test
 *  re-implemented them, and a changed sheet would have left it green against
 *  a stage the sheet no longer used). */
export const STAGE_MAX_W = 300;
export const STAGE_MAX_H = 320;

export function clampPercent(p: number): number {
  return Math.min(100, Math.max(0, Math.round(p)));
}

/**
 * A drag delta (px, finger direction) applied to the percentage she started
 * the gesture at. No overflow on the axis ⇒ nothing to slide ⇒ the start value
 * (clamped), so a photo that exactly fits can never be dragged out of frame.
 */
export function dragToPercent(startP: number, deltaPx: number, scaledSize: number, frameSize: number): number {
  const overflow = overflowFor(scaledSize, frameSize);
  if (overflow <= 0) return clampPercent(startP);
  return clampPercent(startP - (deltaPx * 100) / overflow);
}

/**
 * REDESIGN-R4 R29/R30 — the move buttons, for a hand that cannot drag. One
 * press moves the PHOTO one fixed step in the button's direction, the same
 * sense as a drag (photo up ⇒ the crop shows more of its lower part ⇒ y
 * grows), clamped to the stored 0–100 integers like every other focus. No
 * zoom: the stored focus is {x, y} only.
 *
 * Only on an axis where the photo is larger than its frame, exactly as the
 * drag (`dragToPercent` leaves an axis with no overflow alone): a cover-fit
 * photo overflows on one axis at most, and an unmeasured one on none, so a
 * button on the other axis would store a framing nobody saw move.
 */
export const FOCUS_PAS = 5;
export type DirectionCadre = 'haut' | 'bas' | 'gauche' | 'droite';

/** The directions a photo of `scaled` size can move inside `frame`. */
export function directionsPossibles(scaled: Size, frame: Size): readonly DirectionCadre[] {
  const x = overflowFor(scaled.width, frame.width) > 0;
  const y = overflowFor(scaled.height, frame.height) > 0;
  return [...(y ? (['haut', 'bas'] as const) : []), ...(x ? (['gauche', 'droite'] as const) : [])];
}

export function deplacerFocus(f: PhotoFocus, d: DirectionCadre, scaled: Size, frame: Size): PhotoFocus {
  if (!directionsPossibles(scaled, frame).includes(d)) return f;
  if (d === 'haut') return { x: f.x, y: clampPercent(f.y + FOCUS_PAS) };
  if (d === 'bas') return { x: f.x, y: clampPercent(f.y - FOCUS_PAS) };
  if (d === 'gauche') return { x: clampPercent(f.x + FOCUS_PAS), y: f.y };
  return { x: clampPercent(f.x - FOCUS_PAS), y: f.y };
}

/** The CSS `object-position` value a stored pair renders as. */
export function focusPosition(f: PhotoFocus): string {
  return `${f.x}% ${f.y}%`;
}

/* ------------------------------------------------- representative frames -- */

export type FrameKind = 'cover' | 'avatar';

/**
 * The REPRESENTATIVE frame of one header style: aspect + silhouette, never a
 * pixel replica of the five headers (« voir comme cliente » is the truth
 * mirror — the sheet says so in its hint line). Radii are FRACTIONS of the
 * rendered frame WIDTH so the silhouette scales with the sheet.
 */
export interface FrameSpec {
  /** width / height of the frame box. */
  readonly aspect: number;
  /** A circle frame (Royale's medallion, every avatar) — radius = half size. */
  readonly circle: boolean;
  /** Corner radii as fractions of the frame width: [tl, tr, br, bl]. */
  readonly radii: readonly [number, number, number, number];
}

const RECT = (aspect: number, r: number): FrameSpec => ({ aspect, circle: false, radii: [r, r, r, r] });
const CIRCLE: FrameSpec = { aspect: 1, circle: true, radii: [0.5, 0.5, 0.5, 0.5] };

/**
 * ENTETES-F — the SÉRIE 4 five, from each style's own relevé (« Photo » /
 * « Héros fendu »). The canon keys are unchanged; the silhouettes are the
 * contract's. ONE definition for both kinds: the frame's shape does not change
 * with which photograph fills it, and two copies would be two answers that can
 * disagree. Hero heights are the unit's own: padding-top 74 (14 + the 60 px
 * status bleed) + the column's min-height + the bottom padding.
 *   · Prestige   — panneau 186 wide over the full 358 hero. Its diagonal is a
 *     `clip-path`, which this preview cannot draw; radii 0 is the honest
 *     approximation, and the CROP it teaches her is exact.
 *   · Terracotta — the full right column, 47 % of 360 over a 344 hero.
 *   · Étendard   — the fixed 158×212 card, r4.
 *   · Douceur    — the organic galet, 168×240 as the buyer sheet finally
 *     renders it: the relevé's 196×264 did not leave the text column room to
 *     clear the photo, and THIS number is the one her drag must preview.
 *   · Tissage    — the full right column, 46 % of 360 over a 340 hero.
 */
const BEURNI_FRAMES = {
  harmattan: { aspect: (0.47 * 360) / 344, circle: false, radii: [0, 0, 0, 0] },
  balafon: { aspect: 158 / 212, circle: false, radii: [4 / 158, 4 / 158, 4 / 158, 4 / 158] },
  seance: { aspect: 168 / 240, circle: false, radii: [0.54, 0.46, 0.42, 0.58] },
} as const satisfies Record<string, FrameSpec>;

/**
 * ENTETES-H · Indigo — the FIRST style whose photo is the header itself: a
 * 300px full-width band, not a framed inset. Her drag therefore previews a
 * 360×300 landscape band with square corners, because that is literally what
 * the buyer draws.
 */
/** ENTETES-H · SÉRIE 3 — ten faithful replicas of the supplied boards. */
const SERIE3_FRAMES = {
  // Audace — a 172 disc pushed off the right edge at −42, so only ~130 show.
  // The preview draws the WHOLE disc: the CROP is exact, the cut is not drawn,
  // and the default bias (40 %) is what keeps her face off the cut.
  audace: CIRCLE,
  // Fleurie — the organic galet, 158×196. Its eight-value border-radius cannot
  // be expressed as four corner fractions, so the silhouette approximates the
  // blob with the four dominant ones; the CROP it teaches her is exact.
  fleurie: { aspect: 158 / 196, circle: false, radii: [0.62, 0.38, 0.56, 0.44] },
  // Pop — the browser window's SCREEN, 158 tall inside the 3px outline. The
  // window's chrome bar, its black border and its −1° tilt are frame, not
  // Néon — the taped frame, 150×184 inside its 3px fluo edge. The tape, the
  // glow and the 2° tilt are frame, not photo, so none of them enters the
  // Perle — a 186 disc pushed off the right edge at −44. Same approximation as
  // Audace: the whole disc is drawn, the CROP is exact, and the
  // Braise — the 172 photo circle laid on the coral disc, offset and biting the
  // right edge. The disc behind it is decoration, not frame; her drag positions
  // the circle, and the 46 % bias keeps her face off the cut.
  braise: CIRCLE,
  // Graffiti — the polaroid's photo window, 138x150 inside its white print. The
  // Dunda — the 158 dye-knot circle. Its dashed ring is decoration around the
  // Karité — the CUSHION: 162 square at border-radius 42%, which is a squircle
  // and deliberately NOT a circle. The leaf resting on its edge is decoration.
  karite: { aspect: 1, circle: false, radii: [0.42, 0.42, 0.42, 0.42] },
  // Calebasse — le bol, un cercle 160 au triple rebord.
  calebasse: { aspect: 1, circle: true, radii: [0.5, 0.5, 0.5, 0.5] },
  // Pagne — le portrait, un cercle 146 dans sa couronne de perles.
  pagne: { aspect: 1, circle: true, radii: [0.5, 0.5, 0.5, 0.5] },
} as const satisfies Record<string, FrameSpec>;

/**
 * ENTETES-L — the SÉRIE 8/9 set, each read off its own module's CSS rather than
 * off the relevé, because the module is what the buyer actually draws. It was
 * six until ENTETES-N retired Fil d'or with the other three the founder cut.
 *
 * THE DECORATION IS NEVER IN THE SILHOUETTE.
 * Bazin's silver mount (8px), Billet's intaglio hatch, Hologramme's 10px ring
 * and Couverture's red flat offset are all drawn OUTSIDE the photo box — they
 * are frame, not photograph — so none of them enters the shape her drag
 * positions. This is the same rule Kraft's white print and Fleurie's blob
 * already follow; it is the reason the sheet's crop matches the buyer's byte
 * for byte.
 *
 *   · Bazin       — the cameo OVAL, 144×178. `circle:true` on a non-square box
 *     is « radius = half the box », which is exactly the ellipse drawn.
 *   · Couverture  — full-height, flush right: 150 wide from top 84 to the hero's
 *     foot. The hero is padding 76 + col 252 + 18 = 346, so the panel is 262
 *     tall. Square corners, as a printed plate is.
 *   · Billet      — the engraved oval, 142×176.
 *   · Enseigne    — the tube ring, a 146 circle.
 *   · Hologramme  — the crown, a 144 circle.
 */
const SERIE89_FRAMES = {
  bazin: { aspect: 144 / 178, circle: true, radii: [0.5, 0.5, 0.5, 0.5] },
  couverture: { aspect: 150 / 262, circle: false, radii: [0, 0, 0, 0] },
  billet: { aspect: 142 / 176, circle: true, radii: [0.5, 0.5, 0.5, 0.5] },
  enseigne: CIRCLE,
  hologramme: CIRCLE,
} as const satisfies Record<string, FrameSpec>;

/**
 * ENTETES-M — the SÉRIE 10/11 six, read off each module's CSS as the ENTETES-L
 * six were, and with the same exclusion: decoration is frame, not photograph.
 *
 *   · Dentelle   — the 126 circle INSIDE the 144 collerette (inset 9). The
 *     picots and basting rings are the collerette's, not the photo's.
 *   · Bougainvillier — THE ARCH, and the only silhouette here that is not a
 *     simple shape: 150 wide, from top 24 to the hero's foot, `border-radius
 *     110px 110px 0 0`. The hero is padding 74 + column (34 offset + 224
 *     min-height + 22 pad) = 354, so the arch is 330 tall. FrameSpec carries
 *     four corner FRACTIONS of the width, so 110/150 on the two top corners
 *     reproduces the doorway exactly.
 *   · Flamboyant — the 120 circle inside the 150 sun ring (inset 11 + a 4px
 *     outer fillet ⇒ 128 of drawn circle; the PHOTO is the 120).
 *   · Hibiscus   — the 110 circle that sits ON the corolla. The flower is
 *     behind it and is not part of the crop.
 *   · Papillons  — the 126 circle inside the 146 orbit (inset 10).
 *   · Guirlande  — the polaroid's PRINT: 132 wide inside the 148 frame, 132
 *     tall, square corners. The white border, the caption, the pegs and the
 *     2° hang are frame — none of them enters what her drag positions.
 */
const SERIE1011_FRAMES = {
  dentelle: CIRCLE,
  bougain: { aspect: 150 / 330, circle: false, radii: [110 / 150, 110 / 150, 0, 0] },
  flamboyant: CIRCLE,
  hibiscus: CIRCLE,
  papillons: CIRCLE,
  guirlande: { aspect: 132 / 132, circle: false, radii: [0, 0, 0, 0] },
} as const satisfies Record<string, FrameSpec>;

/** Each module's own `framePhoto` bias, style for style — and each module's
 *  `.vt-avatar-img` rule carries the SAME value, so one map serves both kinds. */
const SERIE1011_FOCUS = {
  dentelle: { x: 50, y: 26 },
  bougain: { x: 50, y: 22 },
  flamboyant: { x: 50, y: 26 },
  hibiscus: { x: 50, y: 26 },
  papillons: { x: 50, y: 26 },
  guirlande: { x: 50, y: 30 },
} as const satisfies Record<string, PhotoFocus>;

/** Each of the six draws its cover at its module's own `framePhoto` bias — the
 *  second argument of the `framePhoto(v, '…')` call, style for style. */
const SERIE89_FOCUS = {
  bazin: { x: 50, y: 25 },
  couverture: { x: 50, y: 22 },
  billet: { x: 50, y: 25 },
  enseigne: { x: 50, y: 26 },
  hologramme: { x: 50, y: 26 },
} as const satisfies Record<string, PhotoFocus>;

const SERIE3_FOCUS = {
  audace: { x: 40, y: 28 },
  fleurie: { x: 44, y: 26 },
  braise: { x: 46, y: 28 },
  karite: { x: 50, y: 28 },
  calebasse: { x: 50, y: 26 },
  pagne: { x: 50, y: 26 },
} as const satisfies Record<string, PhotoFocus>;

const SERIE2_FRAMES = {
  indigo: { aspect: 360 / 300, circle: false, radii: [0, 0, 0, 0] },
  // Couture — a letterbox band, and the ONE style of the series with square
  // Grenat — the cameo: a 136×176 OVAL, which the FrameSpec vocabulary carries
  // exactly (circle:true is « radius = half the box », an ellipse on a
  // non-square box). Her drag previews the real portrait shape.
  grenat: { aspect: 136 / 176, circle: true, radii: [0.5, 0.5, 0.5, 0.5] },
  // Kraft — the polaroid's photo window: 124 wide inside a 138 print, 132 tall,
  // square corners. The print's white border and its 2.5° tilt are frame, not
  // photo, so they are NOT in the silhouette — her drag positions what lands
  // inside the window.
  kraft: { aspect: 124 / 132, circle: false, radii: [0, 0, 0, 0] },
  cauris: { aspect: (0.46 * 360) / 340, circle: false, radii: [0, 0, 0, 0] },
} as const satisfies Record<string, FrameSpec>;

/** Each style's relevé crop bias — what an UNFRAMED photo renders at in that
 *  frame, and therefore where her drag starts. Identical to the buyer sheet's
 *  `framePhoto` values, style for style (the contract's « cover · X% Y% »). */
const BEURNI_FOCUS = {
  harmattan: { x: 55, y: 30 },
  balafon: { x: 55, y: 22 },
  seance: { x: 60, y: 30 },
  cauris: { x: 52, y: 28 },
} as const satisfies Record<string, PhotoFocus>;

/** Indigo's relevé: « cover, object-position:50% 30% ». */
const SERIE2_FOCUS = {
  indigo: { x: 50, y: 30 },
  // « cover / 50% 22% » — a cameo crops tight, so the bias sits high.
  grenat: { x: 50, y: 22 },
  kraft: { x: 50, y: 26 },
} as const satisfies Record<string, PhotoFocus>;

/** Cover silhouettes. Most follow the ENTETES-A relevé (Royale medallion
 *  188×188 · Chaleureux galet 150×198, radii 76/58/72/62 of 150 · Cristal
 *  frame 196 tall full-width · Dynamique column 152 wide full-height) —
 *  but CADRAGE-PARITÉ (2026-08-13) rebound classique and héritage to the
 *  SHIPPED buyer CSS where the relevé had drifted from it: héritage is the
 *  full-bleed 360×298 override, classique the 46% hero column. The shipped
 *  byte outranks the relevé everywhere they disagree. */
/**
 * ENTETES-H — PARTIAL since canon v2.4.0. The vocabulary carries 31 keys but
 * only the ELEVEN that are built have a silhouette here; a key with no buyer
 * render unit has no shape to preview either. The accessor falls back to
 * `classique`, which is exactly what the buyer's `renderEntete` draws for the
 * same key — the two sheets agree on the fallback as well as on the shapes.
 */
const COVER_FRAMES: Partial<Record<HeaderStyleKey, FrameSpec>> = {
  /**
   * CADRAGE-PARITÉ (founder, 2026-08-13: « the photo frame is cropping wrongly
   * the photo ») — two specs disagreed with the SHIPPED buyer CSS, so the sheet
   * taught a crop the page never draws. These two sheets exist to AGREE; the
   * spec answers to the byte the buyer ships, not to the relevé.
   *
   * classique — the buyer hero is a 54%/46% grid whose photo column is
   * `position:absolute; inset:0` in the right 46% (buyer-pwa styles.ts:59 the
   * grid, :73 the photo column): `margin: -76px -20px 0` cancels the 20px
   * scroll pad so 46% resolves against the full 360, and the content box below
   * the 60px status padding of the 340 min-height is 280 tall
   * ⇒ 0.46×360 = 165.6 wide × 280 ⇒ aspect ≈ 0.591 — NOT the 3/4 card this
   * carried, which previewed a slice ~27% wider than the page crops (and, for
   * portrait photos, froze the drag entirely: 240/1536 = 320/2048 exactly,
   * zero overflow on both axes). Of the hero's `border-radius: 0 0 26px 26px`
   * only the BOTTOM-RIGHT corner touches the photo column (its bottom-left
   * sits mid-grid at 54%), inherited through `overflow: hidden` ⇒ one 26px
   * radius, bottom-right, as a fraction of the 165.6 frame width.
   *
   * heritage — the ENTETES-D full-bleed override is cascade-LAST and WINS
   * (entetes/heritage.ts:187: `margin: -60px 0 0; height: 298px;
   * border-radius: 0`, inside the full-width `.vt-ent`), so the shipped box is
   * full-width 360×298 square-cornered, not the base 340×238 r24 strip the
   * relevé recorded (heritage.ts:90, the very rule the override replaces).
   * With the app's own 2048×1536 output the old spec even flipped the drag
   * axis: the sheet was width-bound (only y dragged) while the page is
   * height-bound (only x crops).
   */
  classique: { aspect: (0.46 * 360) / 280, circle: false, radii: [0, 0, 26 / (0.46 * 360), 0] },
  royale: CIRCLE,
  heritage: RECT(360 / 298, 0),
  chaleureux: { aspect: 150 / 198, circle: false, radii: [76 / 150, 58 / 150, 72 / 150, 62 / 150] },
  dynamique: RECT(152 / 320, 0.08),
  // ENTETES-E — founder ruling 2026-07-30 (« make it all be like the 6 original
  // headers »): the Beurni Boss five draw HER COVER in their §5 frame, exactly
  // as the six put it in theirs. So the sheet shows the cover in the real
  // silhouette the buyer will see — Masque's orthogonal plank, Harmattan's and
  // Balafon's discs, Séance's 35 mm inner screen, Cauris' cowrie oval — and not
  // the classique placeholder these once carried.
  ...BEURNI_FRAMES,
  ...SERIE2_FRAMES,
  ...SERIE3_FRAMES,
  ...SERIE89_FRAMES,
  ...SERIE1011_FRAMES,
};

/**
 * ENTETES-F — the Série 4 five frame EITHER photograph in the same silhouette
 * (the contract has no separate portrait shape), so the avatar sheet shows
 * hers in the style's own frame. None of the five is a circle: Prestige's
 * 186-wide panel, Terracotta's and Tissage's full right columns, Étendard's
 * 158×212 card, Douceur's organic galet. The six keep the circle medallion
 * they have always had.
 */
/**
 * ENTETES-L — these join AVATAR_FRAMES, and that is not the SÉRIE 3 habit.
 * These styles draw ONE photo slot: `framePhoto` puts her cover in it, or her
 * portrait when she has no cover, in the SAME box. So the box is the shape for
 * both kinds, and leaving them out would have previewed her portrait as a
 * circle while the buyer draws it in Couverture's 150×262 panel or the two
 * ovals — the sheet lying about the crop it teaches.
 * (Série 3's omission is harmless only because every one of its unlisted
 * frames happens to already be a circle.)
 */
const AVATAR_FRAMES: Partial<Record<HeaderStyleKey, FrameSpec>> = {
  ...BEURNI_FRAMES,
  ...SERIE2_FRAMES,
  ...SERIE89_FRAMES,
  // ENTETES-M — same one-slot reasoning. Four of these six ARE circles, so
  // only Bougainvillier's arch and Guirlande's print actually change anything
  // here — and those two are exactly the ones a circle preview would lie about.
  ...SERIE1011_FRAMES,
};

export function frameSpecFor(style: HeaderStyleKey, kind: FrameKind): FrameSpec {
  // Her portrait: a circle medallion in the six (and classique's ring); the
  // Série 4 five frame it in their own contract silhouette (AVATAR_FRAMES).
  if (kind === 'avatar') return AVATAR_FRAMES[style] ?? CIRCLE;
  return COVER_FRAMES[style] ?? COVER_FRAMES.classique!;
}

/**
 * The header style's CONTRACT framing — what an UNFRAMED photo renders at, and
 * therefore where the sheet starts when she has saved nothing. Cover values are
 * the ENTETES-A per-style object-positions; classique emits none (browser
 * default 50% 50%). Avatars: Héritage's medallion carries 50% 32% in the
 * sheet's CSS; every other avatar renders at the default centre.
 */
/** Partial for the same reason as COVER_FRAMES: an unbuilt style has no
 *  contract crop bias, and falls back to what classique renders. */
const COVER_DEFAULTS: Partial<Record<HeaderStyleKey, PhotoFocus>> = {
  classique: { x: 50, y: 50 },
  royale: { x: 42, y: 28 },
  heritage: { x: 50, y: 18 },
  chaleureux: { x: 50, y: 24 },
  dynamique: { x: 58, y: 30 },
  // ENTETES-F — the five draw the cover at their own relevé crop bias; the
  // sheet starts her drag exactly there.
  ...BEURNI_FOCUS,
  ...SERIE2_FOCUS,
  ...SERIE3_FOCUS,
  ...SERIE89_FOCUS,
  ...SERIE1011_FOCUS,
};

/**
 * ENTETES-F — the PORTRAIT fallback is NOT the cover bias. The buyer sheet
 * crops every Série 4 portrait at one shared high bias (Série 1 §5: « biais
 * haut 18–30 %, aucune tête coupée par construction »), while BEURNI_FOCUS
 * above carries each style's COVER bias. Spreading the cover map here would
 * have taught her a 62/24 start for a portrait the buyer draws at 50/24 —
 * the two sheets must agree, so this is its own constant, pinned by test.
 */
const SERIE4_PORTRAIT: PhotoFocus = { x: 50, y: 24 };
const AVATAR_DEFAULTS: Partial<Record<HeaderStyleKey, PhotoFocus>> = {
  heritage: { x: 50, y: 32 },
  harmattan: SERIE4_PORTRAIT,
  balafon: SERIE4_PORTRAIT,
  seance: SERIE4_PORTRAIT,
  cauris: SERIE4_PORTRAIT,
  // Indigo's portrait fallback sits in the same band, at its own high bias.
  indigo: { x: 50, y: 24 },
  // the small overlapping portrait, at the relevé's own bias
  grenat: { x: 50, y: 32 },
  kraft: { x: 50, y: 32 },
  audace: { x: 40, y: 28 },
  fleurie: { x: 50, y: 32 },
  braise: { x: 46, y: 28 },
  karite: { x: 50, y: 28 },
  calebasse: { x: 50, y: 26 },
  pagne: { x: 50, y: 26 },
  // ENTETES-L — one slot, one bias: each module's `.vt-avatar-img` rule carries
  // the SAME object-position as its `framePhoto` call, so the portrait fallback
  // is the cover bias here, not the SÉRIE 4 shared 50/24.
  ...SERIE89_FOCUS,
  ...SERIE1011_FOCUS,
};

export function defaultFocusFor(style: HeaderStyleKey, kind: FrameKind): PhotoFocus {
  if (kind === 'avatar') return AVATAR_DEFAULTS[style] ?? { x: 50, y: 50 };
  return COVER_DEFAULTS[style] ?? COVER_DEFAULTS.classique!;
}

/**
 * ENTETES-APERÇU — the silhouette's box inside a picker card (founder order
 * 2026-08-03: « I want to see the en-tête preview attached to its name »).
 *
 * Pure, and separated from the component because it is ARITHMETIC WITH A CLAMP,
 * which a source-grep cannot check. Height leads so nothing can overflow the
 * card vertically; the width clamp then catches the widest silhouettes
 * (Héritage's full-bleed 360/298 band — CADRAGE-PARITÉ rebound it from the
 * relevé's 360/238) before they push out of a 47%-wide card.
 */
export const APERCU_BOX_H = 42;
export const APERCU_MAX_W = 96;

export function apercuBox(spec: FrameSpec): Size {
  const w = APERCU_BOX_H * spec.aspect;
  if (w <= APERCU_MAX_W) return { width: w, height: APERCU_BOX_H };
  return { width: APERCU_MAX_W, height: APERCU_MAX_W / spec.aspect };
}
