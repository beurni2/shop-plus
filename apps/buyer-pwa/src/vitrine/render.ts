/**
 * VITRINE — Phase-1/2 renderers: C-VIT1…9 composed into V1/V2/V3/V4/V5/V6.
 *
 * SP-I03 (unchanged law): the buyer sees the RESELLER as the commercial
 * relationship and HER prices only — no supplier, no commission, no net, no
 * margin exists in any model this module touches (§8.11 grep-law). Prices are
 * signed-page values rendered verbatim (décret « render-only »).
 *
 * DOM shape mirrors the pixel source node-for-node (tags included — the
 * planche wraps template variables in `<v>` elements; so do we) so the Phase-4
 * property diff can walk both trees in parallel. Product-art glyphs are canon
 * SVG in the planche's `<em>` slot (no-emoji law) — the one masked divergence.
 */

import { t, tf } from '../i18n';
import { esc } from '../format';
import { epingleSvg, fmtCoords, viseurSvg } from '../geo-carte';
import { fmtFCFA } from '../cliente/money';
import { productFromSeed, seedProduct, type VitrineProduct, type VitrineSeedProduct } from './catalog';
import { focusPosition, petite, type Storefront, type VitrineTrust, type ProductVoiceNote, type ProductVoiceNotes } from './profile';
import { renderVoiceChip } from './voice-player';
import {
  iconBack,
  iconBrokenLink,
  iconCheck,
  iconChevron,
  iconDevanture,
  iconShieldCheck,
  iconBag,
  iconHeart,
  iconLock,
  iconPersonne,
  iconCroix,
  iconPin,
  iconStar,
  iconTag,
  iconWifiOff,
  productGlyph,
} from './icons';
import { VITRINE_THEMES } from './themes';
import { isFavorite } from './favorites';
import { inPanier, panierOf, prixVu } from './panier';
import { pidsPayes } from '../cliente/panier-port';
import { localStorageOrUndefined } from '../cliente/quote-port';
import { listeGardee, type CadeauListe, type ListePublique } from './liste';
import { ligneCadeau } from '../cadeau';
import { QUARTIERS_OUAGADOUGOU } from '../cliente/quartiers-ouagadougou';
import { enteteMontreBio, renderEntete, type EnteteKey } from './entetes';

/** « X\u202fFCFA » — the ONE formatter (cliente/money): U+202F thousands +
 * U+202F before FCFA, built from the escaped constant — never Intl (ICU
 * drift), never a bare « F », never a raw byte in source (PWA-CLEANUP-1 §2). */
export function fmtFcfa(n: number): string {
  return fmtFCFA(n);
}

/* ------------------------------------------------------------ components -- */

/**
 * PARTAGE-HORS-ENTÊTE (2026-08-18) — the bar held two things, « retour » and
 * « partager ». With the share sign gone the bar is EMPTY whenever the buyer
 * did not arrive from a product, and `.vt-topbar` is 40px tall: on the hero
 * screens it is absolutely positioned so an empty one costs nothing, but the
 * OFFLINE screen has no hero and the band sat in normal flow — 40px of blank
 * warm surface above « Pas de connexion ». So the bar is drawn only when it
 * has something to carry.
 */
function topBar(opts: { back: boolean; accent: string }): string {
  return opts.back
    ? `<div class="vt-topbar" data-role="vitrine-topbar"><button class="vt-topbtn" data-action="retour" aria-label="${t('vit.retour_aria')}">${iconBack(17, '#1C1710', 2.1)}</button></div>`
    : '';
}

/**
 * VITRINE-NORTH-STAR-1 — the hero's PHOTO COLUMN (founder mockup, 2026-07-28).
 *
 * The 134px strip cropped her portrait-orientation photograph at the neck — the
 * exact complaint the founder raised on product photos. In the hero the photo
 * fills a full-height column beside the identity panel, so the whole image shows.
 * The three honesty branches are unchanged from MEDIA-2: a real url renders a
 * real <img>; live-without-url is the woven habillage, never a caption claiming
 * a photo; none is the tissé + filigrane. Same data-roles and classes, so the
 * MEDIA-2 tests keep asserting the same truths.
 */
function cover(sf: Storefront): string {
  const initial = esc(sf.name.replace(/^Chez\s+/i, '').charAt(0).toUpperCase());
  if (sf.cover.status === 'live' && sf.cover.url) {
    // ENTETES-C — her framing ONLY when present: an unframed cover emits the
    // exact bytes it always did (the ENTETES-A byte-identity pins hold).
    const pos = focusPosition(sf.cover.focus);
    return [
      '<div class="vt-hero-photo vt-cover-photo" data-role="vitrine-cover" data-etat="live">',
      `<img class="vt-cover-img" src="${esc(petite(sf.cover.url))}" alt="${t('vit.cover_alt')}" loading="lazy" decoding="async"${pos !== undefined ? ` style="object-position:${pos}"` : ''}>`,
      '</div>',
    ].join('');
  }
  if (sf.cover.status === 'live') {
    return [
      '<div class="vt-hero-photo vt-cover-live" data-role="vitrine-cover" data-etat="live">',
      '<div class="vt-cover-stripes vt-cover-stripes-photo"></div>',
      `<em class="vt-glyph" data-glyph="photo">${productGlyph('photo')}</em>`,
      `<div class="vt-cover-caps">${t('vit.cover_caps')}</div>`,
      '</div>',
    ].join('');
  }
  // §4.2/§6: uploading/pending/error are RESELLER-side states — the buyer keeps
  // seeing the previous truth (none → tissé, former live stays live server-side).
  return [
    '<div class="vt-hero-photo" data-role="vitrine-cover" data-etat="none">',
    '<div class="vt-cover-stripes"></div>',
    `<div class="vt-filigrane">${initial}</div>`,
    '</div>',
  ].join('');
}

/**
 * C-VIT3 — the trust chips row (system-locked; never themed beyond §1.2).
 *
 * BUYER-REAL-HONESTY-1 — the NO-HISTORY state (founder ruling). A merchant with
 * no deliveries, no rating and no reviews has earned no social proof, and the
 * page says so plainly: « Nouvelle vendeuse ». Not blank space (which reads as a
 * broken page), and never a borrowed count. The two SYSTEM chips stay in every
 * case — « Livraison Séra vérifiée & scellée » and « Paiement protégé » are
 * promises the platform makes, not history the reseller earned.
 */
export function chips(sf: Storefront, trust: VitrineTrust): string {
  const th = VITRINE_THEMES[sf.theme];
  // The mockup's full trust row, three cells with a subline each. His July
  // promises (« Rapide & sécurisée », « 100% sécurisé », « Les meilleurs prix
  // garantis / Moins cher, toujours ») were taken off on his R4 card
  // (2026-12-14, « Remove them, as in the pack »): every subline now says only
  // what the platform does today. No review row: stars wait for the Cercle
  // gate, where reviews are proven.
  const cell = (icon: string, label: string, sub: string): string =>
    `<div class="vt-cell"><span class="vt-cell-icon">${icon}</span><span class="vt-cell-text"><span class="vt-cell-label">${label}</span><span class="vt-cell-sub">${sub}</span></span></div>`;
  return [
    '<div class="vt-trustrow" data-role="vitrine-trust">',
    cell(iconShieldCheck(15, th.deep, 2), t('vit.chip_sera'), t('vit.cell_sera_sub')),
    cell(iconLock(15, th.deep, 2), t('vit.chip_paiement'), t('vit.cell_paiement_sub')),
    cell(iconTag(15, '#C89A3F', 2), t('vit.cell_prix'), t('vit.cell_prix_sub')),
    '</div>',
  ].join('');
}

/**
 * VITRINE-NORTH-STAR-1 — the HERO (founder mockup, 2026-07-28): identity panel in
 * the theme's deep tone beside the full-height cover photo. Forêt renders the
 * mockup's exact green; the other three habillages render the same layout in
 * their own DNA — layout from tokens, never a hardcoded color (design-system law).
 *
 * HONESTY LINES HELD AGAINST THE MOCKUP: « +1,2k clientes satisfaites » is NOT
 * built — deliveredCount renders only when ≥ 1 and is real; zero history says
 * « Nouvelle vendeuse » (BUYER-REAL-HONESTY-1, unchanged). No star row: stars
 * wait for the Cercle gate, where reviews are proven.
 */
export function hero(sf: Storefront, trust: VitrineTrust, opts: { compact?: boolean } = {}, floatBar = ''): string {
  const th = VITRINE_THEMES[sf.theme];
  const initial = esc(sf.name.replace(/^Chez\s+/i, '').charAt(0).toUpperCase());
  // MEDIA-2 — her portrait or the monogram; photo-mode-without-url falls back.
  // Round 4 (founder mockup): the gold-ringed monogram with the little check
  // bubble riding the circle's edge — the vérifiée mark next to her portrait.
  // VERIFIEE-MERITEE-1 (canon 3.27.0 §4.1) — the mention and both vérifiée
  // marks are earned by one sale Séra delivered; an unknown count claims nothing.
  const verifiee = trust.deliveredCount >= 1;
  const badge = verifiee ? `<span class="vt-avatar-badge">${iconCheck(9, '#F6F0E4', 3)}</span>` : '';
  // ENTETES-C — her portrait framing, only when present (same law as the cover).
  const avatarPos = focusPosition(sf.avatar.focus);
  const avatar =
    sf.avatar.mode === 'photo' && sf.avatar.url
      ? `<span class="vt-avatar vt-avatar-photo"><img class="vt-avatar-img" src="${esc(petite(sf.avatar.url))}" alt="${t('vit.avatar_alt')}" loading="lazy" decoding="async"${avatarPos !== undefined ? ` style="object-position:${avatarPos}"` : ''}>${badge}</span>`
      : `<span class="vt-avatar">${initial}${badge}</span>`;
  const panel = [
    '<div class="vt-hero-id" data-role="vitrine-identity">',
    avatar,
    `<div class="vt-namerow"><v>${esc(sf.name)}</v>${verifiee ? `<span class="vt-rosette">${iconCheck(12, '#FFFFFF', 3)}</span>` : ''}</div>`,
  ];
  if (!opts.compact && sf.tagline) panel.push(`<div class="vt-tagline"><v>${esc(sf.tagline)}</v></div>`);
  panel.push(`<div class="vt-zone">${iconPin(13, '#C89A3F', 2)}${verifiee ? `${t('vit.verifiee')} ` : ''}<v>${esc(sf.zone)}</v></div>`);
  if (!opts.compact) {
    if (sf.bio) panel.push(`<div class="vt-bio"><v>${esc(sf.bio)}</v></div>`);
    if (trust.deliveredCount >= 1) {
      panel.push(
        `<div class="vt-rep" data-role="reputation"><v>${trust.deliveredCount}</v> ${t(trust.deliveredCount === 1 ? 'vit.vente_livree' : 'vit.ventes_livrees')}</div>`,
      );
    }
  }
  panel.push('</div>');
  // No earned proof AT ALL → the state is named, never left as suspicious blank.
  // On the PHOTO, as the mockup places it (round 3, founder walk). A count the
  // service did not give is not zero: neither claim is drawn (VITRINE-VRAIE-1).
  const nouvelle =
    trust.inconnu !== true && trust.deliveredCount === 0 && trust.reviewCount === 0
      ? `<span class="vt-chip-nouvelle" data-role="chip-nouvelle">${iconStar(12, th.deep)}${t('vit.nouvelle_vendeuse')}</span>`
      : '';
  return [
    '<div class="vt-hero" data-role="vitrine-hero">',
    floatBar,
    panel.join(''),
    `<div class="vt-hero-side">${cover(sf)}${nouvelle}</div>`,
    '</div>',
  ].join('');
}

/** NORTH-STAR round 3 — the mockup's section heading: glyph + sentence-case
 *  title + an optional « Voir tout › » that SCROLLS (a real anchor, not a dead
 *  link — there is no separate page to go to; the boutique IS this page). */
function sectionHead(glyph: string, title: string, linkLabel?: string, anchor?: string, count?: number): string {
  const link =
    linkLabel !== undefined && anchor !== undefined
      ? `<button type="button" class="vt-head-link" data-action="ancre" data-cible="${anchor}">${linkLabel}${iconChevron(12, '#6F6355', 2.2)}</button>`
      : '';
  const n = count !== undefined ? `<i class="vt-head-n">· <v>${count}</v></i>` : '';
  return `<div class="vt-head"><span class="vt-head-glyph">${glyph}</span><b class="vt-head-title">${title}</b>${n}<span class="vt-head-spacer"></span>${link}</div>`;
}

/**
 * C-VIT4 art — the NO-IMAGE state (founder ruling, BUYER-REAL-HONESTY-1).
 *
 * A woven, geometric, clearly ORNAMENTAL placeholder that fills the tile with
 * pattern — and is LABELLED « SANS PHOTO » so it can never be mistaken for the
 * product. The buyer flow promises « Photo réelle de l'article », so an
 * unlabelled ornament that read as the item itself would make the surface lie.
 * The label follows the C1 precedent (`cliente/screens.ts`: the caps label +
 * four corner ticks INSIDE the frame). « Sans photo » describes the state and
 * promises nothing — « à venir » would be a promise the platform makes on the
 * seller's behalf, and if she never adds a photo the platform lied.
 *
 * THEME-DERIVED, NOT SEED-DERIVED: the weave is drawn in CSS from the
 * storefront's own habillage tokens (`--vt-soft` / `--vt-accent`, the same woven
 * vocabulary as the cover stripes), so each of the four habillages produces its
 * own — and it works for a product carrying NO seed data at all. The retired
 * `p.art` gradient + `p.glyph` came from VITRINE_SEED demo data that a real
 * product does not have; the demo now shows what a buyer will actually get.
 */
/**
 * VIGNETTES-1 (AUDIT-SHOP-2 F-22) — the 320 px vignette for every SMALL frame.
 *
 * Boutik+'s media service answers `GET /media/{token}?v=thumb` with the
 * vignette the device made beside the photograph (≤ 96 KB, long edge 320 px)
 * — and FALLS BACK to the photograph itself when no vignette exists (a
 * photograph older than THUMB-PRODUIT-1 never gains one), so this needs no
 * client-side fallback: the URL is always answerable. Before this slice every
 * 170 px grid tile, panier card and liste row pulled the full 1280 px
 * derivative — a shop of eight articles cost 1–3 MB over a 1.5 Mbps link for
 * two columns of thumbnails (PERF-BUDGETS: « thumbnail ≤ 15 KB »).
 *
 * `taille` names the frame: `'vignette'` for tiles, rows and posters,
 * `'pleine'` for the « À la une » card (full-width, 210 px tall — a 320 px
 * vignette upscaled ×3 on a dense screen is a blur on the one photograph the
 * seller chose to lead with). The C1 frame and the gallery are full by
 * construction (`cliente/screens.ts`) and never pass through here.
 *
 * Only http(s) refs are rewritten: a `data:` ref (harness seeds) would be
 * corrupted by a query, and a ref already carrying one takes `&`.
 */
type TailleArt = 'vignette' | 'pleine';

export function vignette(ref: string): string {
  if (!/^https?:\/\//.test(ref)) return ref;
  return `${ref}${ref.includes('?') ? '&' : '?'}v=thumb`;
}

function tileArt(veiled: boolean, assetRefs: readonly string[] = [], taille: TailleArt = 'vignette'): string {
  // REAL-PRODUCT-RENDER-1 — the HERO ref, when there is one. `assetRefs[0]` is
  // the hero by the convention boutik enforces AT ITS PRODUCER (the consumer
  // does not re-rank: no ordering logic, no scoring — loi 5 deterministic).
  // `loading=lazy` + `decoding=async` because a grid of photos on a 1GB Android
  // over patchy data must not block the first paint (perf is a design feature).
  const hero = assetRefs[0];
  const veil = veiled ? `<div class="vt-veil"><span class="vt-tampon">${t('vit.epuise')}</span></div>` : '';
  if (hero !== undefined && hero !== '') {
    return [
      '<div class="vt-tile-art vt-tile-art-photo" data-role="tile-photo">',
      `<img class="vt-tile-photo" src="${esc(taille === 'vignette' ? vignette(hero) : hero)}" alt="" loading="lazy" decoding="async">`,
      veil,
      '</div>',
    ].join('');
  }
  return [
    '<div class="vt-tile-art vt-tile-art-sansphoto" data-role="tile-sans-photo">',
    '<div class="vt-weave"></div>',
    '<div class="vt-tick vt-tick-tl"></div><div class="vt-tick vt-tick-tr"></div><div class="vt-tick vt-tick-bl"></div><div class="vt-tick vt-tick-br"></div>',
    `<div class="vt-sansphoto-caps">${t('vit.sans_photo')}</div>`,
    veil,
    '</div>',
  ].join('');
}

/** C-VIT4 — tuile produit v2. Épuisé: voile + tampon, muette (aria-disabled).
 * A `ready` voice note adds the compact « Note vocale » chip (in-stock tiles only —
 * an épuisé tile is muette and carries no interactive child). */
/** The wishlist heart — a real button inside the product card (AUDIT-4 B-06:
 *  the card is no longer a button, so nothing interactive is nested in one);
 *  closest() routes its tap to `favori`, never to `produit`. */
function fav(pid: string): string {
  const on = isFavorite(pid);
  return `<button type="button" class="vt-fav${on ? ' vt-fav-on' : ''}" data-action="favori" data-pid="${esc(pid)}" aria-pressed="${on}" aria-label="${t('vit.favori_aria')}">${iconHeart(16, '#1C1710', 1.9)}</button>`;
}

/** PANIER-BOUTON-1 (founder 2026-09-20: « remove the white add to cart button
 *  on the image and make it be the one close to the price on the purple ») —
 *  the ONE add-to-panier control, in the price row: the deep-ink disc that
 *  was a decoration is now the real button. Same law as the heart: a
 *  role=button inside the tile button, closest() routes its tap to `panier`,
 *  never to `produit`; device-local truth via panier.ts; « on » = in her
 *  panier (`vt-pan-on`, the class applyPanierState flips). The art now
 *  carries the heart alone. */
function panBouton(slug: string, pid: string): string {
  const on = inPanier(slug, pid);
  return `<button type="button" class="vt-tile-pan${on ? ' vt-pan-on' : ''}" data-action="panier" data-pid="${esc(pid)}" aria-pressed="${on}" aria-label="${t('vit.panier_aria')}">${iconBag(15, 'currentColor', 2)}</button>`;
}

function tile(p: VitrineProduct, note: ProductVoiceNote | undefined, slug: string): string {
  const cls = p.inStock ? 'vt-tile' : 'vt-tile vt-tile-epuise';
  // AUDIT-4 B-06 — the card is a link a keyboard can reach (Enter opens it,
  // flows.ts), not a <button>: its heart, bag and voice chip are buttons of
  // their own, and a button may not hold buttons. A <div>, because <article>
  // may not take role="link"; named by its name and price alone, so the
  // heart's and bag's labels are not read out as the link's name.
  const nomId = `vt-nom-${esc(p.pid)}`;
  const prixId = `vt-prix-${esc(p.pid)}`;
  const attrs = p.inStock
    ? `data-action="produit" data-pid="${esc(p.pid)}" role="link" tabindex="0" aria-labelledby="${nomId} ${prixId}"`
    : 'aria-disabled="true"';
  // NORTH-STAR-1 — the heart is REAL (favorites.ts) and, since
  // PANIER-VITRINE-1, so is the panier button: both device-local, both honest,
  // because a decorative chip would be a dead button. Neither renders on an
  // épuisé — an add nobody can complete would lie. « Livraison par Séra »
  // names who delivers, never how fast (the July « 24–48h » left on his R4
  // card: no delivery time is guessed). No WhatsApp tap on a tile since
  // PANIER-BOUTON-1: that option lives on the buyer's own product page.
  return [
    `<div class="${cls}" data-role="vitrine-produit" ${attrs}>`,
    `<div class="vt-artwrap">${produitArt(p, !p.inStock)}${p.inStock ? fav(p.pid) : ''}</div>`,
    '<div class="vt-tile-body">',
    `<div class="vt-tile-name"${p.inStock ? ` id="${nomId}"` : ''}><v>${esc(p.name)}</v></div>`,
    '<div class="vt-tile-pricerow">',
    `<div class="vt-tile-price"${p.inStock ? ` id="${prixId}"` : ''}><v>${fmtFcfa(p.priceFcfa)}</v></div>`,
    p.inStock ? panBouton(slug, p.pid) : '',
    '</div>',
    p.inStock ? `<div class="vt-tile-livree">${t('vit.livraison_sera')}</div>` : '',
    p.inStock ? renderVoiceChip(note) : '',
    '</div>',
    '</div>',
  ].join('');
}

/**
 * C-VIT5 — tuile à la une (jamais un épuisé: auto-retrait à l'affichage).
 *
 * NORTH-STAR-1 — the mockup's featured card, honest: the badge says « À LA UNE »
 * (her true curation choice) and never « BEST SELLER » (a sales claim no data
 * backs). No per-product stars — product reviews do not exist yet, and a star
 * row would be invented. « Commander » is a labeled CTA inside the one button
 * this card already is; it opens her product page, same action as the card.
 */
/**
 * VIDEO-PRODUIT V-1e (founder order 2026-08-02: « I want the short video to be
 * the hero card and will start playing a preview when a client/viewer scrolls
 * and pause on that ») — when the product carries a clip, the FEATURED card's
 * art is a `<video>`: MUTED (the only autoplay browsers permit, and the only
 * one that respects her cliente), `playsinline` (never a fullscreen hijack),
 * `loop`, `preload="metadata"` with the HERO PHOTOGRAPH as poster — so a slow
 * connection sees the photo instantly and the clip's bytes flow only when it
 * actually plays. Play/pause on scroll is `video-scroll.ts`'s observer; this
 * function only DECLARES the element.
 *
 * EVERY CARD, NOT ONLY THE HERO (founder order 2026-08-03: « I want the video
 * to be displayed on any product if it has one not just a la une product »).
 * The first cut kept grid tiles as photographs because a page of autoplaying
 * clips on a 1GB Android is a stutter. That concern is answered by the
 * observer, not by the markup: `video-scroll.ts` plays AT MOST ONE clip at a
 * time (starting one pauses every sibling) and every element is
 * `preload="none"` with the photograph as poster — so an unplayed card
 * costs a poster image, exactly what it cost as a photo tile. What the founder
 * asked for and what the phone can carry are the same build.
 *
 * ÉPUISÉ TILES STAY PHOTOGRAPHS: a sold-out tile is veiled and muette, and a
 * clip playing under a « épuisé » stamp advertises what cannot be bought.
 */
function produitArt(p: VitrineProduct, veiled: boolean, taille: TailleArt = 'vignette'): string {
  const clip = p.videoRef;
  if (!veiled && clip !== undefined && clip !== '') {
    const poster = p.assetRefs[0];
    const posterSrc = poster !== undefined && poster !== '' ? (taille === 'vignette' ? vignette(poster) : poster) : undefined;
    return [
      '<div class="vt-tile-art vt-tile-art-photo" data-role="tile-video">',
      // VITRINE-VRAIE-1 (AUDIT-3 B-14) — `preload="none"`: no clip byte leaves
      // the network until the scroll player starts it, and it never starts
      // one when she asked for less (`lectureRetenue`).
      `<video class="vt-video-hero" data-role="video-hero" src="${esc(clip)}" muted playsinline loop preload="none"${posterSrc !== undefined ? ` poster="${esc(posterSrc)}"` : ''}></video>`,
      '</div>',
    ].join('');
  }
  return tileArt(veiled, p.assetRefs, taille);
}

function featuredArt(p: VitrineProduct): string {
  return produitArt(p, false, 'pleine'); // the hero is never an épuisé (auto-retrait)
}

/**
 * GRILLE-ETAGEE — the storefront's product grid, staggered (founder order
 * 2026-08-03: « Apply all these changes on ma boutique/storefront as well, the
 * size, the space scale, the square, etc »), matching what opportunités got.
 *
 * WHY THIS FUNCTION EXISTS AT ALL: the grid was `<div class="vt-grid">` with
 * every tile as a direct child of a two-column CSS grid — and a CSS grid lays
 * out in ROWS, so the two tiles on a line always shared a top and a bottom.
 * Same defect as the reseller's `numColumns={2}`, same fix: two columns that
 * flow INDEPENDENTLY, so a tall card pushes only its own column down.
 *
 * THE SPLIT IS ALTERNATING INDEX, deliberately the same rule as the reseller
 * app's — evens left, odds right, pure and stable (Loi 5). CSS `column-count`
 * would have done this in one line, but it fills COLUMN-MAJOR: articles 1-2-3
 * would run down the left column and 4-5-6 down the right, silently changing
 * the order she arranged her shop in. Reading order is hers, not the layout's.
 *
 * ONE GRID GOES THROUGH HERE since sections stopped being drawn (2026-08-19).
 * It carried both — the sections and the residual — because a shop where one
 * grid staggers and the other does not looks broken rather than designed.
 */
function grille(prods: readonly VitrineProduct[], notes: ProductVoiceNotes, slug: string): string {
  const colonne = (c: 0 | 1): string =>
    prods.filter((_, i) => i % 2 === c).map((p) => tile(p, notes[p.pid], slug)).join('');
  return `<div class="vt-grid"><div class="vt-col">${colonne(0)}</div><div class="vt-col">${colonne(1)}</div></div>`;
}

function featuredTile(p: VitrineProduct, note: ProductVoiceNote | undefined, pinnedByHer: boolean, slug: string): string {
  // PANIER-BOUTON-1 — the same one control as the grid, in the same place:
  // beside the price. The art keeps the badge and the heart, nothing else.
  // B-06 — a named <div> link, as the grid's card (its own ids: never the grid's).
  const nomId = `vt-une-nom-${esc(p.pid)}`;
  const prixId = `vt-une-prix-${esc(p.pid)}`;
  return [
    `<div class="vt-featured" data-role="vitrine-a-la-une" data-action="produit" data-pid="${esc(p.pid)}" role="link" tabindex="0" aria-labelledby="${nomId} ${prixId}">`,
    `<div class="vt-featured-artwrap">${featuredArt(p)}${pinnedByHer ? `<span class="vt-featured-badge">${t('vit.a_la_une')}</span>` : ''}${fav(p.pid)}</div>`,
    '<div class="vt-featured-body">',
    `<span class="vt-featured-name" id="${nomId}"><v>${esc(p.name)}</v></span>`,
    `<div class="vt-featured-pricerow"><b class="vt-featured-price" id="${prixId}"><v>${fmtFcfa(p.priceFcfa)}</v></b>${panBouton(slug, p.pid)}</div>`,
    `<span class="vt-featured-livree">${t('vit.livraison_sera')}</span>`,
    renderVoiceChip(note),
    `<span class="vt-featured-cta">${t('vit.commander')}</span>`,
    '</div>',
    '</div>',
  ].join('');
}

/** C-VIT7 — bande encre + footer (« la page signée fait foi »). */
function inkBandAndFooter(sf: Storefront): string {
  return [
    `<div class="vt-band" data-role="vitrine-bande">${tf('vit.bande', {
      lien: `<b>${t('vit.bande_lien')}</b>`,
    })} ${t('vit.bande_recap')}</div>`,
    `<div class="vt-foot1">${t('vit.footer_prive')}</div>`,
    `<div class="vt-foot2">${t('vit.footer_verifiee')} <b><v>/v/${esc(sf.slug)}</v></b></div>`,
  ].join('');
}

/**
 * Grid-order law: curatedItems order, in-stock first inside each group, épuisé
 * last (§6).
 *
 * BUYER-REAL-HONESTY-1 — the DEMO-CATALOGUE FILL IS REMOVED. This function used
 * to append `VITRINE_SEED.filter(p => !sf.curatedItems.includes(p.pid))` whenever
 * no explicit pids were passed, so a store whose curated pids are not demo-seed
 * pids rendered the ENTIRE demo catalogue as if it were hers. It was masked only
 * because `flows.ts` routes a zero-item store to `renderVitrineEmpty` — it would
 * have detonated the moment a real store had one product. A storefront now shows
 * HER items and nothing else; a store with none renders the honest empty state.
 */
function orderedProducts(
  sf: Storefront,
  pids?: readonly string[],
  described?: readonly VitrineProduct[],
): VitrineProduct[] {
  const wanted = pids ?? sf.curatedItems;
  // BUYER-LIVE-WIRE-3 — REAL PRODUCTS WIN. When the service described them, the
  // grid is built from THOSE records; the demo seed is consulted only when nothing
  // was described (the offline harness). The seed lookup was previously the ONLY
  // path, so a real `productVersionId` — which is not a seed pid — resolved to
  // nothing and the grid rendered ZERO TILES for a shop that genuinely had a
  // product. Order still follows `curatedItems`, which stays the membership truth.
  const all =
    described !== undefined
      ? wanted.map((pid) => described.find((p) => p.pid === pid)).filter((p): p is VitrineProduct => p !== undefined)
      : wanted
          .map(seedProduct)
          .filter((p): p is VitrineSeedProduct => !!p)
          .map(productFromSeed);
  return [...all.filter((p) => p.inStock), ...all.filter((p) => !p.inStock)];
}

/* --------------------------------------------------------------- screens -- */

export interface VitrineRenderOpts {
  /** ← appears only when arrived from a product page (§4.1). */
  readonly fromProduct: boolean;
  /** VITRINE-VRAIE-1 (AUDIT-3 B-01) — some of her articles could not be
   *  described just now: the page says so, with « Réessayer ». */
  readonly incomplet?: boolean;
  /** VITRINE-VRAIE-1 (AUDIT-3 B-13) — a friend's liste link: the liste she
   *  came for leads the page. Absent, her articles lead and the creator's
   *  invitation follows the first of them. */
  readonly listeEnTete?: boolean;
  /** REDESIGN-R4 B03 — present only where an account road exists (the real
   *  boutique link with a configured service): « Mon compte » joins the row. */
  readonly compte?: CompteRendu | undefined;
  // PANIER-BOUTON-1 (founder 2026-09-20) retired CONTACT-WHATSAPP-2's tile
  // chip: the boutique grid carries no WhatsApp tap; the option lives on the
  // buyer's own product page (CONTACT-WHATSAPP-1, cliente/screens.ts), so the
  // reseller's digits no longer ride into this render.
}

/**
 * REDESIGN-R4 B03 — the boutique's three compact actions, under her header:
 * « Mon compte » (only where an account road exists — the caller hands
 * `compte` down), « Coups de cœur » and « Mon panier », each with its real
 * count. They replace the PANIER-VITRINE-1 band above the showcase and the
 * tall « Mon compte » band at the top of the shell: her shelf and her account
 * are one tap away, and her articles lead the page (pack ch.6: « compact
 * contextual actions », no tall banners before merchandise).
 *
 * `sf` null ⇒ a shop with no shelf to show (her pause): the account alone.
 * Her first name is a server byte — escaped, and spoken only to a screen
 * reader beside « Mon compte » (the pastille shows its first letter).
 */
export interface CompteRendu {
  readonly prenom?: string | undefined;
}

export function renderActionsBoutique(
  sf: Storefront | null,
  described?: readonly VitrineProduct[],
  compte?: CompteRendu,
): string {
  const boutons: string[] = [];
  if (compte !== undefined) {
    const prenom = compte.prenom !== undefined && compte.prenom !== '' ? compte.prenom : undefined;
    const pastille = prenom !== undefined ? esc(prenom.charAt(0).toUpperCase()) : iconPersonne(15, 'currentColor', 2);
    boutons.push(
      `<button type="button" class="vt-action vt-action-compte" data-action="compte" data-role="mon-compte"${prenom === undefined ? ' data-invitee=""' : ''}>` +
        `<span class="vt-action-haut"><span class="vt-action-pastille" aria-hidden="true">${pastille}</span></span>` +
        `<span class="vt-action-mot">${t('compte.bande.titre')}</span>` +
        (prenom !== undefined ? `<span class="vt-sr">, <v>${esc(prenom)}</v></span>` : '') +
        '</button>',
    );
  }
  if (sf !== null) {
    const nFavoris = compteur(favorisIci(sf, described).length);
    const nPanier = compteur(panierOf(sf.slug).length);
    boutons.push(
      `<button type="button" class="vt-action" data-action="ouvrir-favoris" aria-haspopup="dialog">` +
        `<span class="vt-action-haut">${iconHeart(16, 'currentColor', 1.9)}${nFavoris.vu}</span><span class="vt-action-mot">${t('vit.actions_favoris')}</span>${nFavoris.dit}</button>`,
      `<button type="button" class="vt-action" data-action="ouvrir-panier" aria-haspopup="dialog">` +
        `<span class="vt-action-haut">${iconBag(16, 'currentColor', 1.9)}${nPanier.vu}</span><span class="vt-action-mot">${t('vit.panier_titre')}</span>${nPanier.dit}</button>`,
    );
  }
  if (boutons.length === 0) return '';
  return `<div class="vt-actions" data-role="vitrine-actions">${boutons.join('')}</div>`;
}

/** The count a chip carries: the digit for the eye beside its icon, and the
 *  words for a screen reader AFTER the chip's word (« Mon panier, 2 articles »).
 *  Zero carries nothing. */
function compteur(n: number): { readonly vu: string; readonly dit: string } {
  if (n === 0) return { vu: '', dit: '' };
  const mots = n === 1 ? t('vit.actions_un_article') : tf('vit.actions_n_articles', { n: String(n) });
  return { vu: `<span class="vt-action-n" aria-hidden="true"><v>${n}</v></span>`, dit: `<span class="vt-sr">, ${mots}</span>` };
}

/**
 * B13 — her coups de cœur HERE: the articles of this boutique whose heart is
 * on, in her curation order. D04 holds (pack ch.6): the heart stays ONE
 * « gardé » per product on this phone — the page names exactly that, the
 * articles of this boutique she kept on this phone, and never claims the
 * hearts belong to this shop.
 */
export function favorisIci(sf: Storefront, described?: readonly VitrineProduct[]): VitrineProduct[] {
  return orderedProducts(sf, undefined, described).filter((p) => isFavorite(p.pid));
}

/** The full-page layer both pages share: « Retour », her title, then the page. */
function couche(kind: 'panier' | 'favoris', titre: string, corps: string): string {
  return [
    // tabindex -1: a tap on its plain words keeps the focus inside the page, so
    // Échap and the Tab loop still answer.
    `<div class="vt-couche" data-role="vitrine-couche" data-couche="${kind}" role="dialog" aria-modal="true" aria-labelledby="vt-couche-titre" tabindex="-1">`,
    '<div class="vt-couche-tete">',
    `<button type="button" class="vt-couche-retour" data-action="couche-fermer">${iconBack(17, 'currentColor', 2.1)}<span>${t('vit.retour_aria')}</span></button>`,
    '</div>',
    `<h2 class="vt-couche-titre" id="vt-couche-titre" tabindex="-1">${titre}</h2>`,
    corps,
    '</div>',
  ].join('');
}

/** One article row: its photo, name and this boutique's price, opening its own page. */
function ligne(p: VitrineProduct, etat: string, retirer: string, ouvrable: boolean, role: string): string {
  return [
    `<li class="vt-ligne${ouvrable ? '' : ' vt-ligne-fermee'}" data-role="${role}" data-pid="${esc(p.pid)}">`,
    `<button type="button" class="vt-ligne-vis"${ouvrable ? ` data-action="produit" data-pid="${esc(p.pid)}"` : ' aria-disabled="true" disabled'}>`,
    `<span class="vt-ligne-art">${tileArt(!p.inStock, p.assetRefs)}</span>`,
    '<span class="vt-ligne-mots">',
    `<span class="vt-ligne-nom"><v>${esc(p.name)}</v></span>`,
    `<span class="vt-ligne-prix"><v>${fmtFcfa(p.priceFcfa)}</v></span>`,
    etat,
    '</span>',
    '</button>',
    retirer,
    '</li>',
  ].join('');
}

/**
 * B14 « Mon panier » — with B15 (« Votre panier a changé ») and B16 (empty)
 * inline. Her saved articles for THIS boutique, in her order, each with its
 * price and whether it can be bought now. NO TOTAL (PANIER-VITRINE-1): the
 * only total is the service's, on the payment screens. Nothing leaves her
 * panier by itself (pack B15): an épuisé article stays, tagged; one the
 * boutique no longer lists stays as one plain line she can remove; the pay
 * button names exactly how many it pays.
 *
 * `incomplet` — the read could not describe all of her articles just now: an
 * unknown pid may simply not have loaded, so it is never called « plus
 * proposé » on such a read (the B07 law: a failed read is not an absence).
 */
export function renderCouchePanier(sf: Storefront, described?: readonly VitrineProduct[], incomplet = false): string {
  const saved = panierOf(sf.slug);
  if (saved.length === 0) {
    return couche(
      'panier',
      t('vit.panier_vide_titre'),
      [
        `<p class="vt-couche-corps" data-role="panier-vide">${t('vit.panier_vide_corps')}</p>`,
        `<button type="button" class="vt-primbtn" data-action="couche-fermer">${t('vit.voir_les_produits')}</button>`,
      ].join(''),
    );
  }
  const parPid = new Map(orderedProducts(sf, undefined, described).map((p) => [p.pid, p]));
  const dejaPayes = pidsPayes(sf.slug, localStorageOrUndefined());
  const aPayer = pidsAPayer(sf, described);
  const nouveaux = prixActualises(sf, described);
  let epuises = 0;
  let absents = 0;
  let nonCharges = 0;
  const lignes: string[] = [];
  for (const pid of saved) {
    const p = parPid.get(pid);
    if (p === undefined) {
      if (incomplet) {
        nonCharges += 1;
        continue;
      }
      absents += 1;
      lignes.push(
        `<li class="vt-ligne vt-ligne-absente" data-role="panier-absent" data-pid="${esc(pid)}"><span class="vt-ligne-absente-mots">${t('vit.panier_absent')}</span>` +
          `<button type="button" class="vt-ghostbtn vt-ligne-absente-retirer" data-action="panier" data-pid="${esc(pid)}">${t('vit.panier_retirer')}</button></li>`,
      );
      continue;
    }
    const paye = dejaPayes.has(pid);
    // An article she already ordered is not « a change » in her panier, even
    // when it now reads épuisé: its row says « Déjà commandé », and the money
    // moment stays calm.
    if (!p.inStock && !paye) epuises += 1;
    // R4-16 — a price that changed since she saw it is named on its own row,
    // with the price she saw: the row's price above is today's.
    const avant = nouveaux.get(pid);
    const etat = paye
      ? `<span class="vt-ligne-etat" data-etat="commande">${t('vit.panier_etat_commande')}</span>`
      : avant !== undefined
        ? `<span class="vt-ligne-etat vt-ligne-etat-epuise" data-etat="prix">${tf('vit.panier_etat_prix', { avant: `<v>${fmtFcfa(avant)}</v>` })}</span>`
        : p.inStock
          ? `<span class="vt-ligne-etat" data-etat="dispo">${t('vit.panier_etat_dispo')}</span>`
          : `<span class="vt-ligne-etat vt-ligne-etat-epuise" data-etat="epuise">${t('vit.panier_etat_epuise')}</span>`;
    const retirer = `<button type="button" class="vt-ligne-retirer" data-action="panier" data-pid="${esc(pid)}" aria-label="${tf('vit.panier_retirer_nom_aria', { nom: esc(p.name) })}">${iconCroix(14, 'currentColor', 2.4)}</button>`;
    // PAYER-TOUT-1 — an article her phone records as ordered is never offered
    // for payment again, so its row does not open its purchase page either.
    lignes.push(ligne(p, etat, retirer, p.inStock && !paye, 'panier-article'));
  }
  /**
   * B15 (pack R4-16) — what changed, in the pack's order: what she cannot buy
   * now, then the prices that changed, then that her other articles stay.
   * Nothing leaves her panier by itself, and nothing is paid at a price she
   * has not accepted.
   */
  const indisponibles = epuises + absents;
  const prix = nouveaux.size;
  const restants = saved.length - indisponibles - prix - nonCharges;
  const alerte =
    indisponibles + prix > 0
      ? `<div class="vt-couche-alerte" data-role="panier-change" role="status"><strong>${t('vit.panier_change_titre')}</strong>` +
        (indisponibles > 0
          ? `<span>${indisponibles === 1 ? t('vit.panier_change_un') : tf('vit.panier_change_plusieurs', { n: String(indisponibles) })}</span>`
          : '') +
        (prix > 0 ? `<span data-role="panier-prix-change">${prix === 1 ? t('vit.panier_prix_un') : tf('vit.panier_prix_plusieurs', { n: String(prix) })}</span>` : '') +
        (restants > 0 ? `<span>${t('vit.panier_restants')}</span>` : '') +
        '</div>'
      : '';
  const pasCharges = nonCharges > 0 ? `<p class="vt-couche-corps" data-role="panier-non-charges">${t('vit.panier_non_charges')}</p>` : '';
  /**
   * PAYER-TOUT-1 (founder ruling 2026-09-22) kept as the pack's « Vérifier »:
   * two to ten articles she can buy ⇒ one button pays them together, naming
   * the count; one ⇒ its own page is the road; more than ten ⇒ the service's
   * bound said plainly, never a button that would be refused.
   */
  let suite: string;
  if (prix > 0) {
    // R4-16 — her yes to the new price comes before any road to paying it.
    // The button carries the prices this page showed: those, and only those,
    // become the prices she saw.
    const montres = [...nouveaux.keys()].map((pid) => `${pid}:${parPid.get(pid)!.priceFcfa}`).join(',');
    suite =
      `<button type="button" class="vt-primbtn" data-action="panier-accepter-prix" data-prix="${esc(montres)}">${t(prix === 1 ? 'vit.panier_accepter_prix_un' : 'vit.panier_accepter_prix_plusieurs')}</button>` +
      `<button type="button" class="vt-ghostbtn vt-couche-second" data-action="couche-fermer">${t('vit.continuer_achats')}</button>`;
  } else if (aPayer.length >= 2 && aPayer.length <= PANIER_PAYER_MAX) {
    suite =
      `<button type="button" class="vt-primbtn" data-action="panier-payer">${tf('vit.panier_payer_tout', { n: String(aPayer.length) })}</button>` +
      `<button type="button" class="vt-ghostbtn vt-couche-second" data-action="couche-fermer">${t('vit.continuer_achats')}</button>`;
  } else if (aPayer.length === 1) {
    suite =
      `<button type="button" class="vt-primbtn" data-action="produit" data-pid="${esc(aPayer[0]!)}">${t('vit.panier_ouvrir_article')}</button>` +
      `<button type="button" class="vt-ghostbtn vt-couche-second" data-action="couche-fermer">${t('vit.continuer_achats')}</button>`;
  } else if (aPayer.length > PANIER_PAYER_MAX) {
    suite =
      `<p class="vt-couche-corps" data-role="panier-trop">${tf('vit.panier_trop', { max: String(PANIER_PAYER_MAX) })}</p>` +
      `<button type="button" class="vt-primbtn" data-action="couche-fermer">${t('vit.continuer_achats')}</button>`;
  } else {
    suite = `<button type="button" class="vt-primbtn" data-action="couche-fermer">${t('vit.voir_les_produits')}</button>`;
  }
  return couche(
    'panier',
    t('vit.panier_titre'),
    [
      alerte,
      `<ul class="vt-couche-liste" data-role="panier-liste">${lignes.join('')}</ul>`,
      pasCharges,
      `<p class="vt-couche-note">${t('vit.panier_note')}</p>`,
      suite,
    ].join(''),
  );
}

/** B13 « Mes coups de cœur » — this boutique's articles she kept on this phone. */
export function renderCoucheFavoris(sf: Storefront, described?: readonly VitrineProduct[]): string {
  const ici = favorisIci(sf, described);
  if (ici.length === 0) {
    return couche(
      'favoris',
      t('vit.favoris_titre'),
      [
        `<p class="vt-couche-corps" data-role="favoris-vide">${t('vit.favoris_vide')}</p>`,
        `<button type="button" class="vt-primbtn" data-action="couche-fermer">${t('vit.voir_les_produits')}</button>`,
      ].join(''),
    );
  }
  const lignes = ici.map((p) => {
    const etat = p.inStock ? '' : `<span class="vt-ligne-etat vt-ligne-etat-epuise" data-etat="epuise">${t('vit.panier_etat_epuise')}</span>`;
    const retirer = `<button type="button" class="vt-ligne-retirer vt-ligne-coeur" data-action="favori" data-pid="${esc(p.pid)}" aria-pressed="true" aria-label="${tf('vit.favoris_retirer_aria', { nom: esc(p.name) })}">${iconHeart(16, 'currentColor', 1.9)}</button>`;
    return ligne(p, etat, retirer, p.inStock, 'favori-article');
  });
  return couche(
    'favoris',
    t('vit.favoris_titre'),
    [
      `<ul class="vt-couche-liste" data-role="favoris-liste">${lignes.join('')}</ul>`,
      `<p class="vt-couche-note">${t('vit.favoris_note')}</p>`,
      `<button type="button" class="vt-ghostbtn vt-couche-second" data-action="couche-fermer">${t('vit.retour_boutique')}</button>`,
    ].join(''),
  );
}

/** The service pays at most ten articles at once (its fan-out bound). */
export const PANIER_PAYER_MAX = 10;

/**
 * R4-16 — her saved articles she could pay now whose price is not the one she
 * last saw: pid → the price she saw, in her order. An article with no price
 * noted (kept before prices were noted) is never called changed.
 */
export function prixActualises(sf: Storefront, described?: readonly VitrineProduct[]): Map<string, number> {
  const parPid = new Map(orderedProducts(sf, undefined, described).map((p) => [p.pid, p]));
  const out = new Map<string, number>();
  for (const pid of pidsAPayer(sf, described)) {
    const vu = prixVu(sf.slug, pid);
    if (vu !== undefined && vu !== parPid.get(pid)!.priceFcfa) out.set(pid, vu);
  }
  return out;
}

/** The boutique's price today for each of her saved articles it describes — what her panier page shows. */
export function prixDuPanier(sf: Storefront, described?: readonly VitrineProduct[]): Map<string, number> {
  const parPid = new Map(orderedProducts(sf, undefined, described).map((p) => [p.pid, p]));
  const out = new Map<string, number>();
  for (const pid of panierOf(sf.slug)) {
    const p = parPid.get(pid);
    if (p !== undefined) out.set(pid, p.priceFcfa);
  }
  return out;
}

/** The in-stock articles the band's « payer ensemble » sends, in her order —
 *  never one her phone records as already ordered in a panier payment (the
 *  tab that paid may have died before it could take them off her panier). */
export function pidsAPayer(sf: Storefront, described?: readonly VitrineProduct[]): string[] {
  const parPid = new Map(orderedProducts(sf, undefined, described).map((p) => [p.pid, p]));
  const dejaPayes = pidsPayes(sf.slug, localStorageOrUndefined());
  return panierOf(sf.slug).filter((pid) => parPid.get(pid)?.inStock === true && !dejaPayes.has(pid));
}

/* ------------------------------------------------- LISTE-ENVIES-1 (2026-08-25) -- */

/** The articles the builder sheet OFFERS — her catalogue's in-stock rows, in
 *  her own curation order. Exported so flows opens the sheet from the same
 *  resolution every band renders from (one source, two surfaces). */
export function articlesPourListe(sf: Storefront, described?: readonly VitrineProduct[]): VitrineProduct[] {
  return orderedProducts(sf, undefined, described).filter((p) => p.inStock);
}

/** LISTE-REFAIRE — the WHOLE catalogue keyed by pid, épuisé included: the
 *  redo sheet must offer removing an article precisely because it can no
 *  longer be bought. (Creation keeps its in-stock filter — ADDING a dead
 *  fiche to a liste stays banned, and the redo compose re-applies it to
 *  anything not already on the liste.) */
export function articlesPourModif(sf: Storefront, described?: readonly VitrineProduct[]): Map<string, VitrineProduct> {
  return new Map(orderedProducts(sf, undefined, described).map((p) => [p.pid, p]));
}

/**
 * THE CREATOR'S ENTRY — one quiet row, deliberately a whisper: the boutique's
 * primary action stays « buy », and the liste must invite without shouting.
 * Two states from the device-local record: never made one here → the
 * invitation; made one → her liste's card with the share action first (the
 * link is the product of this feature) and « refaire » as the secondary road
 * — since LISTE-REFAIRE an UPDATE in place: same token, same link, marks
 * kept. A fresh link is minted only by a first create or the introuvable
 * way-out.
 */
export function renderListeBand(sf: Storefront): string {
  const gardee = listeGardee(sf.slug);
  if (gardee === undefined) {
    return [
      '<div class="vt-liste-inviter" data-role="vitrine-liste-inviter">',
      `<div class="vt-liste-inviter-txt">${iconHeart(15, '#B4544B', 1.9)}<div><div class="vt-liste-titre">${t('vit.liste_entree_titre')}</div><div class="vt-liste-texte">${t('vit.liste_entree_texte')}</div></div></div>`,
      `<button class="vt-liste-cta" data-action="liste-creer">${t('vit.liste_entree_cta')}</button>`,
      '</div>',
    ].join('');
  }
  const detail =
    gardee.pids.length === 1
      ? tf('vit.liste_votre_detail_un', { nom: gardee.nom })
      : tf('vit.liste_votre_detail', { nom: gardee.nom, n: String(gardee.pids.length) });
  return [
    '<div class="vt-liste-carte" data-role="vitrine-liste-carte">',
    `<div class="vt-liste-inviter-txt">${iconHeart(15, '#B4544B', 1.9)}<div><div class="vt-liste-titre">${t('vit.liste_votre_titre')}</div><div class="vt-liste-texte"><v>${esc(detail)}</v></div></div></div>`,
    '<div class="vt-liste-actions">',
    `<button class="vt-liste-cta" data-action="liste-partager">${t('vit.liste_partager')}</button>`,
    // LISTE-REFAIRE (founder, 2026-08-26: « make the removing and adding
    // items all be on 'refaire ma liste' ») — ONE secondary road: with a
    // liste, this same action opens the ONE sheet where checking adds and
    // unchecking removes, over the update door, so her LINK NEVER CHANGES.
    `<button class="vt-liste-secondaire" data-action="liste-creer">${t('vit.liste_refaire')}</button>`,
    // LISTE-CADEAUX — her third, quiet road: where each granted wish stands,
    // and the remise code once the service reveals it. Rendered whenever the
    // handle exists: the sheet's own honest faces cover « rien encore ».
    `<button class="vt-liste-secondaire" data-action="liste-cadeaux">${t('vit.liste_cadeaux_cta')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/**
 * THE BUILDER SHEET — CREATION ONLY: her boutique's IN-STOCK articles as
 * check rows, pre-checked from her hearts, her first name, the WhatsApp
 * opt-in, one primary action that mints the link. Épuisé articles are not
 * offered — a liste that sends friends to a dead fiche would be a dead
 * button wearing a gift bow. (Editing an EXISTING liste is
 * `renderListeGestion` below — LISTE-REFAIRE-2 retired the checkbox+save
 * model there: the founder found a save word confusing for « remove ».)
 */
export function renderListeSheet(articles: readonly VitrineProduct[], precoche: ReadonlySet<string>): string {
  const rows = articles.map((p) => [
    `<label class="vt-liste-row" data-role="liste-choix">`,
    `<input type="checkbox" class="vt-liste-case" data-liste-pid="${esc(p.pid)}"${precoche.has(p.pid) ? ' checked' : ''}>`,
    `<div class="vt-liste-row-art">${tileArt(false, p.assetRefs)}</div>`,
    `<div class="vt-liste-row-infos"><div class="vt-liste-row-nom"><v>${esc(p.name)}</v></div><div class="vt-liste-row-prix"><v>${fmtFcfa(p.priceFcfa)}</v></div></div>`,
    '</label>',
  ].join(''));
  return [
    '<div class="vt-liste-voile" data-role="liste-sheet" role="dialog" aria-modal="true" aria-labelledby="liste-sheet-titre">',
    '<div class="vt-liste-sheet">',
    `<div class="vt-liste-sheet-head"><div class="vt-liste-sheet-titre" id="liste-sheet-titre">${t('vit.liste_sheet_titre')}</div><button class="vt-liste-fermer" data-action="liste-fermer" aria-label="${t('vit.liste_fermer_aria')}">×</button></div>`,
    `<div class="vt-liste-texte">${t('vit.liste_sheet_texte')}</div>`,
    `<div class="vt-liste-rows">${rows.join('')}</div>`,
    `<label class="vt-liste-nom"><span class="vt-liste-nom-label">${t('vit.liste_nom_label')}</span>`,
    `<input type="text" class="vt-liste-nom-input" data-role="liste-nom" maxlength="24" autocomplete="given-name">`,
    `<span class="vt-liste-texte">${t('vit.liste_nom_aide')}</span></label>`,
    // LISTE-MERCI — the WhatsApp opt-in IS filling this field (one optional
    // input beats a checkbox that reveals one — fewer controls, same choice).
    // The number never appears on the shared liste; the aide says who will
    // see it and why.
    `<label class="vt-liste-nom"><span class="vt-liste-nom-label">${t('vit.liste_tel_label')}</span>`,
    `<input type="tel" class="vt-liste-nom-input" data-role="liste-tel" maxlength="24" inputmode="tel" autocomplete="tel">`,
    `<span class="vt-liste-texte">${t('vit.liste_tel_aide')}</span></label>`,
    // LISTE-ADRESSE — her PRIVATE delivery info, one optional block: filling
    // the quartier (the official list, one native select — honest on a 1GB
    // phone) is the choice; the aide says the one thing that matters — her
    // friends will never see it. The service keeps every byte off the public
    // read; only « an address exists » ever leaves.
    `<div class="vt-liste-section-titre">${t('vit.liste_adresse_titre')}</div>`,
    `<div class="vt-liste-texte">${t('vit.liste_adresse_aide')}</div>`,
    `<label class="vt-liste-nom"><span class="vt-liste-nom-label">${t('vit.liste_quartier_label')}</span>`,
    `<select class="vt-liste-nom-input" data-role="liste-quartier"><option value="">${t('vit.liste_quartier_choix')}</option>${QUARTIERS_OUAGADOUGOU.map((q) => `<option value="${esc(q)}">${esc(q)}</option>`).join('')}</select></label>`,
    `<label class="vt-liste-nom"><span class="vt-liste-nom-label">${t('vit.liste_tel_livraison_label')}</span>`,
    `<input type="tel" class="vt-liste-nom-input" data-role="liste-tel-livraison" maxlength="32" inputmode="tel"></label>`,
    `<label class="vt-liste-nom"><span class="vt-liste-nom-label">${t('vit.liste_repere_label')}</span>`,
    `<input type="text" class="vt-liste-nom-input" data-role="liste-repere" maxlength="200"></label>`,
    // LISTE-VOIX — « on the repère add the audio option » (founder,
    // 2026-08-27): the recorded repère joins her PRIVATE delivery info. The
    // block's aide above already says who never sees any of it; the typed
    // repère stays the primary road (the C3 recorder's own law).
    `<div data-role="liste-voix-slot">${renderListeVoix({ etape: 'repos' })}</div>`,
    `<div data-role="liste-geo-slot">${renderListeGeo('repos')}</div>`,
    '<div class="vt-liste-alerte" data-role="liste-alerte" role="alert" hidden></div>',
    `<button class="vt-liste-valider" data-action="liste-valider">${t('vit.liste_creer_cta')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/**
 * ═══ LISTE-VOIX — THE RECORDED REPÈRE'S FOUR FACES (founder, 2026-08-27:
 * « on the repère add the audio option repère where the creator can record
 * and it will be added to the delivery informations ») ═══
 *
 * The C3 recorder's own anatomy, on the liste sheet: rest (one quiet button
 * — the typed repère stays primary), recording (the clock ticks, ARRÊTER is
 * the way out; the flow caps at 5 minutes), recorded (her note EXISTS on the
 * phone: replay, refaire, supprimer), and the honest refus (no mic ≠ no
 * liste — the sentence C3 already speaks). The bytes ride the create inside
 * `livraison.audioB64`; nothing here ever claims what became of them —
 * `noteVocale` on the answer owns that.
 */
export type ListeVoixEtat =
  | { readonly etape: 'repos' }
  | { readonly etape: 'enregistre'; readonly duree: string }
  | { readonly etape: 'faite'; readonly duree: string }
  | { readonly etape: 'refus' };

export function renderListeVoix(etat: ListeVoixEtat): string {
  if (etat.etape === 'enregistre') {
    return [
      '<div class="vt-liste-voix vt-liste-voix-rec" data-role="liste-voix-rec">',
      `<span class="vt-liste-voix-point"></span><span>${t('vit.liste_voix_enregistrement')}</span>`,
      `<span class="vt-liste-voix-duree" data-role="liste-voix-duree"><v>${esc(etat.duree)}</v></span>`,
      `<button class="vt-liste-row-btn" data-action="liste-voix-arreter">${t('vit.liste_voix_arreter')}</button>`,
      '</div>',
    ].join('');
  }
  if (etat.etape === 'faite') {
    return [
      '<div class="vt-liste-voix" data-role="liste-voix-faite">',
      `<button class="vt-liste-row-btn vt-liste-voix-play" data-action="liste-voix-lire" aria-label="${t('vit.liste_voix_ecouter')}">${t('vit.liste_voix_ecouter')}</button>`,
      `<span class="vt-liste-voix-texte">${t('vit.liste_voix_faite')} · <v>${esc(etat.duree)}</v></span>`,
      `<button class="vt-liste-row-btn" data-action="liste-voix-demarrer">${t('vit.liste_voix_refaire')}</button>`,
      `<button class="vt-liste-row-btn" data-action="liste-voix-supprimer">${t('vit.liste_voix_supprimer')}</button>`,
      '</div>',
    ].join('');
  }
  if (etat.etape === 'refus') {
    return `<div class="vt-liste-texte" data-role="liste-voix-refus">${t('vit.liste_voix_refus')}</div>`;
  }
  return `<button class="vt-liste-row-btn vt-liste-voix-btn" data-action="liste-voix-demarrer">${t('vit.liste_voix_demarrer')}</button>`;
}

/**
 * GEO-ACHAT-1 (liste half) — the position block's four faces, the C3 law on
 * this surface: the quiet offer, the search under way, the kept pin speaking
 * its consent sentence with a total Retirer, and the honest refusal that
 * gates nothing. The render never sees a coordinate — only the face.
 */
export type ListeGeoEtat = 'repos' | 'encours' | 'carte' | 'faite' | 'refus';

/**
 * GEO-CARTE-PRO (founder, 2026-08-31, with the reference screen: « Make the
 * webview look like this and same on the wishlist as well ») — the map she
 * MOVES, on the liste. The reference anatomy exactly as C3 wears it: the
 * map full-bleed under a fixed centre pin, the floating × and the one
 * floating instruction, the recentre act, the sheet with the live
 * coordinates, her quartier, her repère, and ONE « Confirmer ce lieu ».
 *
 * The quartier and repère here are MIRRORS of the liste sheet's own fields
 * (which stand behind this face and are what `liste-valider` reads): typing
 * in the mirror writes through to the real node at once, so every road out
 * of this face — confirm, annuler, even the sheet closing — leaves the real
 * fields carrying what she typed. One static fix seeds the view (SE-I08);
 * blank tiles never block the confirm — her position is the fix.
 */
function renderListeGeoCarte(
  c: { readonly lat: number; readonly lng: number },
  quartier: string,
  repere: string,
): string {
  const options = QUARTIERS_OUAGADOUGOU.map(
    (q) => `<option value="${esc(q)}"${q === quartier ? ' selected' : ''}>${esc(q)}</option>`,
  ).join('');
  return [
    '<div class="vt-geo-carte" data-role="liste-geo-carte">',
    '<div class="vt-geo-vue" data-role="geo-vue">',
    '<div class="vt-geo-tuiles" data-role="geo-tuiles"></div>',
    `<span class="vt-geo-epingle">${epingleSvg(40)}</span>`,
    '<div class="vt-geo-haut">',
    `<button class="vt-geo-flot" data-action="liste-geo-carte-annuler" aria-label="${t('vit.liste_geo_annuler_aria')}">×</button>`,
    `<div class="vt-geo-pill">${t('vit.liste_geo_deplacer')}</div>`,
    '</div>',
    `<button class="vt-geo-flot vt-geo-recentrer" data-action="liste-geo-recentrer" aria-label="${t('vit.liste_geo_recentrer')}">${viseurSvg(20)}</button>`,
    '<div class="vt-geo-attrib">© OpenStreetMap</div>',
    '</div>',
    '<div class="vt-geo-sheet">',
    '<div class="vt-geo-poignee"></div>',
    `<div class="vt-geo-coords"><span class="vt-geo-coords-ic">${epingleSvg(16)}</span><span data-role="geo-coords">${fmtCoords(c)}</span></div>`,
    `<label class="vt-liste-nom"><span class="vt-liste-nom-label">${t('vit.liste_quartier_label')}</span>`,
    `<select class="vt-liste-nom-input" data-role="liste-carte-quartier"><option value=""${quartier === '' ? ' selected' : ''}>${t('vit.liste_quartier_choix')}</option>${options}</select></label>`,
    `<label class="vt-liste-nom"><span class="vt-liste-nom-label">${t('vit.liste_repere_label')}</span>`,
    `<input type="text" class="vt-liste-nom-input" data-role="liste-carte-repere" maxlength="200" value="${esc(repere)}"></label>`,
    `<button class="vt-liste-valider" data-action="liste-geo-confirmer">${t('vit.liste_geo_confirmer')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

export function renderListeGeo(
  etat: ListeGeoEtat,
  carte?: { readonly lat: number; readonly lng: number } | null,
  champs?: { readonly quartier: string; readonly repere: string },
): string {
  if (etat === 'encours') {
    return `<div class="vt-liste-geo" data-role="liste-geo-cours"><span class="vt-liste-voix-point"></span><span>${t('vit.liste_geo_encours')}</span></div>`;
  }
  if (etat === 'carte') {
    // The slot keeps the searching face (nothing is KEPT yet); the full-
    // bleed overlay above it carries the one question. `champs` seeds the
    // mirror fields with what the real sheet fields hold right now.
    return [
      `<div class="vt-liste-geo" data-role="liste-geo-cours"><span class="vt-liste-voix-point"></span><span>${t('vit.liste_geo_encours')}</span></div>`,
      carte !== undefined && carte !== null
        ? renderListeGeoCarte(carte, champs?.quartier ?? '', champs?.repere ?? '')
        : '',
    ].join('');
  }
  if (etat === 'faite') {
    return [
      '<div class="vt-liste-geo" data-role="liste-geo-faite">',
      `<span class="vt-liste-voix-texte">${t('vit.liste_geo_faite')}</span>`,
      `<button class="vt-liste-row-btn" data-action="liste-geo-retirer">${t('vit.liste_geo_retirer')}</button>`,
      '</div>',
    ].join('');
  }
  if (etat === 'refus') {
    return `<div class="vt-liste-texte" data-role="liste-geo-refus">${t('vit.liste_geo_refus')}</div>`;
  }
  // TUILES-PRIVEES-1 (AUDIT-SHOP-2 F-24) — the consent sentence stands BEFORE
  // the map opens, and it says the truth: the exact point is the rider's
  // alone; the map around it is OpenStreetMap's — asked of OUR Worker since
  // TUILES-PROXY, never by her phone of the host.
  return [
    `<button class="vt-liste-row-btn vt-liste-geo-btn" data-action="liste-geo-demander">${t('vit.liste_geo_demander')}</button>`,
    `<div class="vt-liste-texte" data-role="liste-geo-source">${t('vit.liste_geo_source')}</div>`,
  ].join('');
}

/**
 * ═══ LISTE-REFAIRE-2 — THE GESTION SHEET (founder, 2026-08-26: « the word
 * enregistrer and the flow makes it more confusing for someone wanting to
 * remove an item, and also add the option to add an item and make very
 * clear and very simple ») ═══
 *
 * NO SAVE WORD, NO CHECKBOX MODEL. Two plain sections and one verb per row:
 *  · « Sur votre liste » — her articles, each with « Retirer ». A given row
 *    wears « Déjà offert » where its price would sit, and no « Retirer »: a
 *    gift stays on her liste. An épuisé article on the liste still renders
 *    (removing it is a reason she came).
 *  · « Ajouter un article » — the in-stock articles NOT yet hers, each with
 *    « Ajouter »; empty → the honest « Tout est déjà sur votre liste. »
 * EVERY TAP ACTS IMMEDIATELY (one update-door call), the rows move, the
 * card follows — there is nothing to commit and nothing to remember. The
 * one sentence above the sections is the promise that makes the sheet safe
 * to touch: the LINK STAYS THE SAME.
 */
export function renderListeGestion(
  miennes: readonly { readonly p: VitrineProduct; readonly offert: boolean }[],
  ajoutables: readonly VitrineProduct[],
): string {
  const rowMienne = ({ p, offert }: { p: VitrineProduct; offert: boolean }): string => [
    `<div class="vt-liste-row" data-role="liste-mienne">`,
    `<div class="vt-liste-row-art">${tileArt(!p.inStock, p.assetRefs)}</div>`,
    `<div class="vt-liste-row-infos"><div class="vt-liste-row-nom"><v>${esc(p.name)}</v></div>`,
    offert
      ? `<div class="vt-liste-offert-badge">${iconCheck(12, '#3F7D5C', 2.6)}${t('vit.liste_offert')}</div>`
      : `<div class="vt-liste-row-prix"><v>${fmtFcfa(p.priceFcfa)}</v></div>`,
    '</div>',
    // A wish a friend already gave is hers for good: no « Retirer » on it.
    offert ? '' : `<button class="vt-liste-row-btn" data-action="liste-retirer" data-pid="${esc(p.pid)}">${t('vit.liste_retirer')}</button>`,
    '</div>',
  ].join('');
  const rowAjoutable = (p: VitrineProduct): string => [
    `<div class="vt-liste-row" data-role="liste-ajoutable">`,
    `<div class="vt-liste-row-art">${tileArt(false, p.assetRefs)}</div>`,
    `<div class="vt-liste-row-infos"><div class="vt-liste-row-nom"><v>${esc(p.name)}</v></div><div class="vt-liste-row-prix"><v>${fmtFcfa(p.priceFcfa)}</v></div></div>`,
    `<button class="vt-liste-row-btn vt-liste-row-btn-ajout" data-action="liste-ajouter" data-pid="${esc(p.pid)}">${t('vit.liste_ajouter')}</button>`,
    '</div>',
  ].join('');
  return [
    '<div class="vt-liste-voile" data-role="liste-sheet" data-face="gestion" role="dialog" aria-modal="true" aria-labelledby="liste-sheet-titre">',
    '<div class="vt-liste-sheet">',
    `<div class="vt-liste-sheet-head"><div class="vt-liste-sheet-titre" id="liste-sheet-titre">${t('vit.liste_sheet_titre')}</div><button class="vt-liste-fermer" data-action="liste-fermer" aria-label="${t('vit.liste_fermer_aria')}">×</button></div>`,
    `<div class="vt-liste-texte">${t('vit.liste_modif_texte')}</div>`,
    '<div class="vt-liste-alerte" data-role="liste-alerte" role="alert" hidden></div>',
    `<div class="vt-liste-section-titre">${t('vit.liste_mienne_titre')}</div>`,
    `<div class="vt-liste-rows">${miennes.map(rowMienne).join('')}</div>`,
    `<div class="vt-liste-section-titre">${t('vit.liste_ajouter_titre')}</div>`,
    ajoutables.length === 0
      ? `<div class="vt-liste-texte" data-role="liste-ajout-vide">${t('vit.liste_ajouter_vide')}</div>`
      : `<div class="vt-liste-rows">${ajoutables.map(rowAjoutable).join('')}</div>`,
    // LISTE-FERMER-2 (founder, 2026-08-27: « Add the direct Fermer ma liste
    // button as well ») — the direct road to the same asked question, a
    // deliberate whisper BELOW both sections: closing is never the sheet's
    // primary action. It shares the row-btn class so the in-flight act
    // disable-and-wake law covers it with its siblings; the wire stays
    // untouched until the confirm face answers.
    `<button class="vt-liste-row-btn vt-liste-fermer-directe" data-action="liste-fermer-demande">${t('vit.liste_fermer_cta')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/**
 * ═══ LISTE-FERMER — THE LAST ARTICLE'S QUESTION, AND THE FAREWELL (founder
 * order, 2026-08-27: « allow the wishlist creator to remove all his items to
 * terminate the wishlist ») ═══
 *
 * Retirer on the LAST article is no longer refused — it becomes THIS asked
 * question: cause and effect in plain words (the liste closes, the link
 * stops working), one primary action that closes, one whisper that keeps.
 * The refusal path is as dignified as the act (the trust test): « Garder ma
 * liste » walks straight back to the gestion sheet, nothing spent.
 *
 * LISTE-FERMER-2 — the SAME face now serves TWO roads, so the question is a
 * parameter: the last-Retirer road explains why the tap led here; the
 * direct « Fermer ma liste » entry asks plainly. One face, one confirm act,
 * one wire — only the sentence differs.
 */
export function renderListeFermerConfirm(question: string): string {
  return [
    '<div class="vt-liste-voile" data-role="liste-sheet" data-face="fermer" role="dialog" aria-modal="true" aria-labelledby="liste-sheet-titre">',
    '<div class="vt-liste-sheet">',
    `<div class="vt-liste-sheet-head"><div class="vt-liste-sheet-titre" id="liste-sheet-titre">${t('vit.liste_sheet_titre')}</div><button class="vt-liste-fermer" data-action="liste-fermer" aria-label="${t('vit.liste_fermer_aria')}">×</button></div>`,
    `<div class="vt-liste-texte" data-role="liste-fermer-question">${question}</div>`,
    '<div class="vt-liste-alerte" data-role="liste-alerte" role="alert" hidden></div>',
    `<button class="vt-liste-valider" data-action="liste-fermer-liste">${t('vit.liste_fermer_cta')}</button>`,
    `<button class="vt-liste-secondaire" data-action="liste-garder">${t('vit.liste_garder_cta')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/** …and the closed liste's honest goodbye: what happened, what it means for
 *  the shared link, and the one way forward (the boutique underneath — the
 *  card is already back to the invitation). */
export function renderListeFermee(): string {
  return [
    '<div class="vt-liste-voile" data-role="liste-sheet" data-face="fermee" role="dialog" aria-modal="true" aria-labelledby="liste-sheet-titre">',
    '<div class="vt-liste-sheet">',
    `<div class="vt-liste-sheet-head"><div class="vt-liste-sheet-titre" id="liste-sheet-titre">${t('vit.liste_sheet_titre')}</div><button class="vt-liste-fermer" data-action="liste-fermer" aria-label="${t('vit.liste_fermer_aria')}">×</button></div>`,
    `<div class="vt-liste-texte" data-role="liste-fermee">${t('vit.liste_fermee')}</div>`,
    `<button class="vt-liste-valider" data-action="liste-fermer">${t('vit.liste_fermee_cta')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/**
 * ═══ LISTE-CADEAUX — « MES CADEAUX », her gifts' own sheet ═══
 *
 * One row per GRANTED wish: the article's name, the delivery sentence (the
 * ?cadeau page's own `ligneCadeau` law — one law, two surfaces), and the
 * remise code once the service reveals it (arrival recorded, door settled —
 * decided server-side; before that moment an honest « il s'affichera ici »,
 * after delivery nothing — the code's moment has passed). A row whose order
 * could not answer says « suivi indisponible » rather than pretending.
 * NO amount renders here, ever — the ?cadeau dignity law, kept.
 */
export type ListeCadeauxEtat =
  | { readonly etape: 'chargement' }
  | { readonly etape: 'hors-ligne' }
  | { readonly etape: 'introuvable' }
  | { readonly etape: 'cadeaux'; readonly rows: readonly { readonly titre: string; readonly cadeau: CadeauListe }[] };

export function renderListeCadeaux(etat: ListeCadeauxEtat): string {
  let corps: string;
  if (etat.etape === 'chargement') {
    corps = `<div class="vt-liste-attente" data-role="liste-cadeaux-attente">${t('vit.liste_chargement')}</div>`;
  } else if (etat.etape === 'hors-ligne') {
    corps = [
      `<div class="vt-liste-texte" data-role="liste-cadeaux-horsligne">${t('vit.liste_hors_ligne')}</div>`,
      `<button class="vt-liste-valider" data-action="liste-cadeaux">${t('vit.reessayer')}</button>`,
    ].join('');
  } else if (etat.etape === 'introuvable') {
    corps = [
      `<div class="vt-liste-texte" data-role="liste-cadeaux-introuvable">${t('vit.liste_introuvable')}</div>`,
      `<button class="vt-liste-valider" data-action="liste-creer" data-mode="nouvelle">${t('vit.liste_entree_cta')}</button>`,
    ].join('');
  } else if (etat.rows.length === 0) {
    corps = [
      `<div class="vt-liste-texte" data-role="liste-cadeaux-vide">${t('vit.liste_cadeaux_vide')}</div>`,
      `<button class="vt-liste-valider" data-action="liste-partager">${t('vit.liste_partager')}</button>`,
    ].join('');
  } else {
    const rows = etat.rows.map(({ titre, cadeau }) => {
      const suivi = cadeau.suivi;
      let bas: string;
      if (suivi === undefined) {
        bas = `<div class="vt-liste-texte" data-role="cadeau-indisponible">${t('vit.liste_cadeaux_indisponible')}</div>`;
      } else if (cadeau.code !== undefined) {
        bas = [
          `<div class="vt-liste-code" data-role="cadeau-code">`,
          `<div class="vt-liste-code-label">${t('vit.liste_cadeaux_code_label')}</div>`,
          `<div class="vt-liste-code-chiffres"><v>${esc(cadeau.code)}</v></div>`,
          `<div class="vt-liste-texte">${t('vit.liste_cadeaux_code_aide')}</div>`,
          '</div>',
        ].join('');
      } else if (suivi.livree === true) {
        // Delivered: the état line already says it; a code after the door
        // would only confuse.
        bas = '';
      } else {
        bas = `<div class="vt-liste-texte" data-role="cadeau-attente-code">${t('vit.liste_cadeaux_attente_code')}</div>`;
      }
      return [
        `<div class="vt-liste-cadeau" data-role="liste-cadeau" data-pid="${esc(cadeau.pid)}">`,
        `<div class="vt-liste-row-nom"><v>${esc(titre)}</v></div>`,
        suivi !== undefined ? `<div class="vt-liste-cadeau-etat" data-role="cadeau-etat">${ligneCadeau(suivi)}</div>` : '',
        bas,
        '</div>',
      ].join('');
    });
    corps = [
      `<div class="vt-liste-texte">${t('vit.liste_cadeaux_texte')}</div>`,
      `<div class="vt-liste-rows">${rows.join('')}</div>`,
    ].join('');
  }
  return [
    '<div class="vt-liste-voile" data-role="liste-sheet" data-face="cadeaux" role="dialog" aria-modal="true" aria-labelledby="liste-sheet-titre">',
    '<div class="vt-liste-sheet">',
    `<div class="vt-liste-sheet-head"><div class="vt-liste-sheet-titre" id="liste-sheet-titre">${t('vit.liste_cadeaux_titre')}</div><button class="vt-liste-fermer" data-action="liste-fermer" aria-label="${t('vit.liste_fermer_aria')}">×</button></div>`,
    corps,
    '</div>',
    '</div>',
  ].join('');
}

/**
 * LISTE-REFAIRE — the redo sheet's WAITING FACES. The interactive face is
 * `renderListeSheet` with `edition`; these three cover the server read that
 * precedes it (the marks and the current selection live there). The
 * hors-ligne retry is the SAME open action; introuvable's way out is a FRESH
 * create (`data-mode="nouvelle"` skips the redo branch — the dead handle is
 * replaced on the next successful create, newest-wins).
 */
export type ListeModifEtat =
  | { readonly etape: 'chargement' }
  | { readonly etape: 'hors-ligne' }
  | { readonly etape: 'introuvable' };

export function renderListeModif(etat: ListeModifEtat): string {
  let corps: string;
  if (etat.etape === 'chargement') {
    corps = `<div class="vt-liste-attente" data-role="liste-modif-attente">${t('vit.liste_chargement')}</div>`;
  } else if (etat.etape === 'hors-ligne') {
    corps = [
      `<div class="vt-liste-texte" data-role="liste-modif-horsligne">${t('vit.liste_hors_ligne')}</div>`,
      `<button class="vt-liste-valider" data-action="liste-creer">${t('vit.reessayer')}</button>`,
    ].join('');
  } else {
    corps = [
      `<div class="vt-liste-texte" data-role="liste-modif-introuvable">${t('vit.liste_introuvable')}</div>`,
      `<button class="vt-liste-valider" data-action="liste-creer" data-mode="nouvelle">${t('vit.liste_entree_cta')}</button>`,
    ].join('');
  }
  return [
    '<div class="vt-liste-voile" data-role="liste-sheet" data-face="attente" role="dialog" aria-modal="true" aria-labelledby="liste-sheet-titre">',
    '<div class="vt-liste-sheet">',
    `<div class="vt-liste-sheet-head"><div class="vt-liste-sheet-titre" id="liste-sheet-titre">${t('vit.liste_sheet_titre')}</div><button class="vt-liste-fermer" data-action="liste-fermer" aria-label="${t('vit.liste_fermer_aria')}">×</button></div>`,
    corps,
    '</div>',
    '</div>',
  ].join('');
}

/**
 * THE LINK-READY STATE — the sheet's second face, the feature's emotional
 * peak (celebration with dignity: a check, the truth, the link, no confetti).
 * The link is SHOWN, not only shareable: seeing the thing makes it real, and
 * copying by hand must stay possible on a phone whose share sheet fails.
 */
export function renderListeLien(lien: string, notePerdue = false): string {
  return [
    '<div class="vt-liste-voile" data-role="liste-sheet" role="dialog" aria-modal="true" aria-labelledby="liste-sheet-titre">',
    '<div class="vt-liste-sheet">',
    `<div class="vt-liste-sheet-head"><div class="vt-liste-sheet-titre" id="liste-sheet-titre">${iconCheck(16, '#3F7D5C', 2.4)} ${t('vit.liste_prete')}</div><button class="vt-liste-fermer" data-action="liste-fermer" aria-label="${t('vit.liste_fermer_aria')}">×</button></div>`,
    `<div class="vt-liste-texte">${t('vit.liste_prete_texte')}</div>`,
    // LISTE-VOIX — the one loss spoken, on the order road's own create-only
    // discipline: her liste is fine, her typed repère stands, the note did
    // not survive the media door. Never shown otherwise.
    notePerdue ? `<div class="vt-liste-texte" data-role="liste-note-perdue">${t('vit.liste_voix_perdue')}</div>` : '',
    `<div class="vt-liste-lien" data-role="liste-lien"><v>${esc(lien)}</v></div>`,
    `<button class="vt-liste-valider" data-action="liste-partager" data-lien="${esc(lien)}">${t('vit.liste_partager')}</button>`,
    `<button class="vt-liste-secondaire" data-action="liste-copier" data-lien="${esc(lien)}">${t('vit.liste_copier')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/**
 * THE FRIEND'S BANNER — « La liste de {nom} », her wishes as cards. Each
 * ungiven article opens its OWN fiche carrying the liste token (per-product
 * checkout — the no-combined-cart law holds on the gift road too); a given
 * one wears « Déjà offert » and offers no action — PROVIDER-CONFIRMED truth,
 * displayed, never computed here. « Tout mettre au panier » fills the
 * device-local shelf only: a convenience, never a checkout.
 */
export function renderListeAmie(liste: ListePublique, sf: Storefront, described?: readonly VitrineProduct[]): string {
  const catalogue = orderedProducts(sf, undefined, described);
  const parPid = new Map(catalogue.map((p) => [p.pid, p]));
  const cartes: string[] = [];
  let restants = 0;
  for (const a of liste.articles) {
    const p = parPid.get(a.pid);
    if (p === undefined) continue; // delisted — renders nothing (the panier convention)
    if (a.offert) {
      cartes.push([
        '<div class="vt-pan-card vt-liste-offerte" data-role="liste-article" data-offert="1">',
        '<div class="vt-pan-vis" aria-disabled="true">',
        `<div class="vt-pan-art">${tileArt(true, p.assetRefs)}</div>`,
        `<div class="vt-pan-name"><v>${esc(p.name)}</v></div>`,
        `<div class="vt-liste-offert-badge">${iconCheck(12, '#3F7D5C', 2.6)}${t('vit.liste_offert')}</div>`,
        '</div>',
        '</div>',
      ].join(''));
      continue;
    }
    const dispo = p.inStock;
    if (dispo) restants += 1;
    cartes.push([
      `<div class="vt-pan-card${dispo ? '' : ' vt-pan-card-epuise'}" data-role="liste-article">`,
      `<button class="vt-pan-vis"${dispo ? ` data-action="liste-produit" data-pid="${esc(p.pid)}"` : ' aria-disabled="true" disabled'}>`,
      `<div class="vt-pan-art">${tileArt(!dispo, p.assetRefs)}</div>`,
      `<div class="vt-pan-name"><v>${esc(p.name)}</v></div>`,
      `<div class="vt-pan-price"><v>${fmtFcfa(p.priceFcfa)}</v></div>`,
      dispo ? `<div class="vt-liste-offrir">${t('vit.liste_offrir')}</div>` : '',
      '</button>',
      '</div>',
    ].join(''));
  }
  if (cartes.length === 0) return renderListeIntrouvable();
  return [
    '<div class="vt-liste-amie" data-role="vitrine-liste-amie">',
    `<div class="vt-panier-head">${iconHeart(15, '#B4544B', 1.9)}<span class="vt-panier-titre"><v>${esc(tf('vit.liste_amie_titre', { nom: liste.nom }))}</v></span></div>`,
    `<div class="vt-liste-texte">${t('vit.liste_amie_texte')}</div>`,
    `<div class="vt-panier-row">${cartes.join('')}</div>`,
    restants > 0 ? `<button class="vt-liste-secondaire" data-action="liste-tout-panier">${t('vit.liste_tout_panier')}</button>` : '',
    '</div>',
  ].join('');
}

/** The friend band's three honest non-ready states (designed, never a wall). */
export function renderListeChargement(): string {
  return `<div class="vt-liste-amie vt-liste-attente" data-role="vitrine-liste-attente">${t('vit.liste_chargement')}</div>`;
}
export function renderListeIntrouvable(): string {
  return `<div class="vt-liste-amie vt-liste-attente" data-role="vitrine-liste-introuvable">${t('vit.liste_introuvable')}</div>`;
}
export function renderListeHorsLigne(): string {
  return [
    '<div class="vt-liste-amie vt-liste-attente" data-role="vitrine-liste-horsligne">',
    `<div>${t('vit.liste_hors_ligne')}</div>`,
    `<button class="vt-liste-secondaire" data-action="liste-reessayer">${t('vit.reessayer')}</button>`,
    '</div>',
  ].join('');
}

/** V1/V2 — the vitrine, ready state. One renderer; the profile decides.
 * `notes` (pid → voice note) is render-only: a `ready` note adds the tile chip;
 * everything else renders no chip (§ honesty — a `pending` note never shows). */
export function renderVitrineReady(
  sf: Storefront,
  trust: VitrineTrust,
  opts: VitrineRenderOpts,
  notes: ProductVoiceNotes = {},
  /** BUYER-LIVE-WIRE-3 — the service's described products. Absent ⇒ the demo seed
   *  path (offline harness). Present ⇒ the ONLY source of tiles. */
  described?: readonly VitrineProduct[],
  /** ENTETES-A — which of the five selectable headers to draw. `'classique'`
   *  (the default, and every existing caller) renders the unchanged hero+chips;
   *  the founder's `?entete=` preview swaps ONLY this header unit. Everything
   *  below — à la une, grid, bande, footer — is shared and untouched. */
  entete: EnteteKey = 'classique',
): string {
  const th = VITRINE_THEMES[sf.theme];
  const parts = [
    renderEntete(
      entete,
      sf,
      trust,
      { fromProduct: opts.fromProduct },
      topBar({ back: opts.fromProduct, accent: th.accent }),
    ),
  ];

  // VITRINE-PRESENTATION-1 (founder defect report 2026-08-02) — the sentence
  // she typed in K2 must reach her cliente. Eight styled units carry it inside
  // the header; the cinematic families deliberately do not, and until now the
  // page rendered it nowhere for them. It appears here, once, directly under
  // the en-tête — and never twice: `enteteMontreBio` mirrors the dispatch's own
  // resolution, so a fallback-to-classique draw (unloaded chunk) counts as the
  // hero, which already shows it.
  if (sf.bio !== '' && !enteteMontreBio(entete)) {
    parts.push(`<div class="vt-presentation" data-role="vitrine-presentation"><v>${esc(sf.bio)}</v></div>`);
  }

  // REDESIGN-R4 B03 — her account, her coups de cœur and her panier, one
  // compact row under the header (the slot lets a tap refresh the counts in
  // place without re-rendering the page under a playing voice note).
  parts.push(`<div data-role="vitrine-actions-slot">${renderActionsBoutique(sf, described, opts.compte)}</div>`);

  // VITRINE-VRAIE-1 (AUDIT-3 B-01) — articles she lists that could not be
  // shown just now are SAID, never silently missing from the grid.
  if (opts.incomplet === true) {
    parts.push(
      `<div class="vt-incomplet" data-role="vitrine-incomplet"><span>${t('vit.articles_incomplet')}</span><button type="button" class="vt-ghostbtn" data-action="reessayer">${t('vit.actualiser_produits')}</button></div>`,
    );
  }

  // LISTE-ENVIES-1 — the liste's slot. FLOWS fills it after mount (the
  // friend's liste is a network read; the creator's band is drawn from the
  // device-local record) — the renderer only reserves the place, so a
  // re-render never flashes a stale liste. VITRINE-VRAIE-1 (AUDIT-3 B-13): it
  // leads only for a friend who tapped a shared liste link — she came for
  // exactly this. Otherwise her articles lead, and the creator's invitation
  // waits under the first of them (one primary action above the fold).
  const listeSlot = '<div data-role="vitrine-liste-slot"></div>';
  if (opts.listeEnTete === true) parts.push(listeSlot);

  // « PRODUIT À LA UNE » — ≤ 2 pinned, never an out-of-stock article. When she
  // pinned NOTHING (K5), the page still leads with her FIRST in-stock article —
  // deterministic (her own curation order, position 1), so the page has the
  // mockup's shape from day one. The « À LA UNE » badge stays HER claim only:
  // the auto-lead renders without it.
  const pinned = orderedProducts(sf, sf.featuredItems, described)
    .filter((p) => p.inStock)
    .slice(0, 2);
  const autoLead = pinned.length === 0
    ? orderedProducts(sf, undefined, described).filter((p) => p.inStock).slice(0, 1)
    : [];
  const featured = pinned.length > 0 ? pinned : autoLead;
  // UNE SEULE GRILLE (founder, 2026-08-19: « remove sections on buyers page as
  // well ») — the page no longer draws her stored `sections`. He removed the
  // EDITOR on 2026-08-13 (« Sans sections, une seule grille. ») but the page
  // kept drawing groupings nobody could change any more, and BOTH duplicate
  // defects of 2026-08-19 lived in that gap: a pinned article redrawn inside
  // its group, and an article listed in two groups drawn twice. One grid can
  // draw one article once, by construction.
  //
  // The FIELD is canon (§5) and untouched: the wire still carries her grouping
  // and the service still stores it. Only the rendering ends.
  const featuredShown = new Set(featured.map((p) => p.pid));
  // computed BEFORE the featured header so « Voir tout » renders only when the
  // anchor it targets will exist (verifier NB3: a link to a missing id is the
  // dead button its own comment banned).
  const anythingBelow = orderedProducts(sf, undefined, described).some(
    (p) => !featuredShown.has(p.pid),
  );
  if (featured.length > 0) {
    parts.push(
      sectionHead(
        iconStar(15, '#C89A3F'),
        t('vit.head_une'),
        anythingBelow ? t('vit.voir_tout') : undefined,
        anythingBelow ? 'vt-anchor-grid' : undefined,
      ),
    );
    for (const p of featured) parts.push(featuredTile(p, notes[p.pid], pinned.length > 0, sf.slug));
    if (opts.listeEnTete !== true) parts.push(listeSlot);
    if (anythingBelow) parts.push('<div id="vt-anchor-grid"></div>');
  }

  // THE ONE GRID — every article she curated, in her own order.
  //
  // NORTH-STAR-1 fix (verifier blocker): a featured article also rendered in the
  // grid, and « AUTRES ARTICLES » containing the same article is a title lying
  // about its own list. The exclusion is the pids the featured block ACTUALLY
  // rendered: an épuisé featured item never reaches the hero, so it still
  // appears (voilé) here.
  const residual = orderedProducts(sf, undefined, described).filter(
    (p) => !featuredShown.has(p.pid),
  );
  // Round 4 (verifier B3): a one-product shop's only article IS the auto-lead, so
  // the residual is empty — a heading announcing « Autres articles · 0 » over an
  // empty grid is a heading lying about its own list. Nothing renders instead.
  if (residual.length > 0) {
    // « AUTRES ARTICLES » only when something CAME BEFORE it — since sections
    // left, that is the « à la une » block alone. With nothing above, « autres »
    // would refer to nothing and the honest title is « TOUS LES ARTICLES ».
    const residualLabel = featured.length > 0 ? t('vit.head_autres') : t('vit.head_tous');
    parts.push(sectionHead(iconBag(15, '#6F6355', 1.9), residualLabel, undefined, undefined, residual.length));
    parts.push(grille(residual, notes, sf.slug));
  }
  // Nothing in stock to lead with: the invitation follows the grid.
  if (opts.listeEnTete !== true && featured.length === 0) parts.push(listeSlot);

  parts.push(inkBandAndFooter(sf));
  return wrap(parts.join(''));
}

/** V6 — vide (avant le premier article): identité compacte + carte dashed. */
export function renderVitrineEmpty(
  sf: Storefront,
  trust: VitrineTrust,
  opts: VitrineRenderOpts,
  /** ENTETES-A — same law as the ready screen: the header unit is the only
   *  thing the key swaps; the dashed empty card and the bande never change. */
  entete: EnteteKey = 'classique',
): string {
  // Her whole shop name, as she wrote it: a first word alone turned « Le
  // Grenier de Fati » into « Le ».
  const nom = `<v>${esc(sf.name)}</v>`;
  return wrap(
    [
      renderEntete(
        entete,
        sf,
        trust,
        { compact: true, fromProduct: opts.fromProduct },
        topBar({ back: opts.fromProduct, accent: VITRINE_THEMES[sf.theme].accent }),
      ),
      // REDESIGN-R4 B05 — her account and what she kept stay reachable on an
      // empty shop (a kept article may be the one that left).
      `<div data-role="vitrine-actions-slot">${renderActionsBoutique(sf, [], opts.compte)}</div>`,
      '<div class="vt-empty" data-role="vitrine-vide">',
      iconDevanture(40, '#8A7D6B', 1.7),
      `<div class="vt-empty-titre">${t('vit.vide_titre')}</div>`,
      `<div class="vt-empty-corps">${tf('vit.vide_corps', { nom })}</div>`,
      // REDESIGN-R4 B05 — the one act on an empty shop is to ask again: she
      // may be adding her first article right now. No other shop suggested.
      `<button type="button" class="vt-primbtn" data-action="reessayer">${t('vit.actualiser_boutique')}</button>`,
      '</div>',
      `<div class="vt-band" data-role="vitrine-bande">${tf('vit.bande', {
        lien: `<b>${t('vit.bande_lien')}</b>`,
      })} ${t('vit.bande_recap')}</div>`,
    ].join(''),
  );
}

/**
 * VITRINE-VRAIE-1 (AUDIT-3 B-01) — her shop answered, but none of her articles
 * could be described just now (a supply hiccup). Her identity stays on top;
 * the card says the truth and offers « Réessayer » — never « prépare sa
 * boutique » over a shop that is full.
 */
export function renderVitrineIndisponible(
  sf: Storefront,
  trust: VitrineTrust,
  opts: VitrineRenderOpts,
  entete: EnteteKey = 'classique',
): string {
  return wrap(
    [
      renderEntete(
        entete,
        sf,
        trust,
        { compact: true, fromProduct: opts.fromProduct },
        topBar({ back: opts.fromProduct, accent: VITRINE_THEMES[sf.theme].accent }),
      ),
      // B07 — no article described just now: her account stays one tap away;
      // her shelf waits for a read that can describe it.
      `<div data-role="vitrine-actions-slot">${renderActionsBoutique(null, undefined, opts.compte)}</div>`,
      '<div class="vt-empty" data-role="vitrine-indisponible">',
      iconDevanture(40, '#8A7D6B', 1.7),
      `<div class="vt-empty-titre">${t('vit.articles_indispo_titre')}</div>`,
      `<div class="vt-empty-corps">${t('vit.articles_indispo_corps')}</div>`,
      `<button type="button" class="vt-ghostbtn" data-action="reessayer">${t('vit.actualiser_produits')}</button>`,
      '</div>',
      // AUDIT-4 B-04 — §4.1: « Livré par Séra » and « Paiement protégé » stand
      // on every buyer surface; the compact headers carry neither, so the same
      // band as the empty state says them here.
      `<div class="vt-band" data-role="vitrine-bande">${tf('vit.bande', {
        lien: `<b>${t('vit.bande_lien')}</b>`,
      })} ${t('vit.bande_recap')}</div>`,
    ].join(''),
  );
}

/**
 * VITRINE-VRAIE-1 (AUDIT-3 B-02, B-04) — a product link whose article is not
 * on sale in HER shop: removed, auto-hidden, or never hers (a mangled or demo
 * id). Her boutique is live one tap away, so that is the one act — never « ce
 * lien ne mène à aucune boutique », never a demo product dressed as hers.
 * `indisponible`: the article IS hers but could not be described just now —
 * « Réessayer » leads, her boutique whispers. Her name is a server byte.
 */
export function renderArticleAbsent(kind: 'retire' | 'indisponible', nom: string): string {
  const retire = kind === 'retire';
  // REDESIGN-R4 B12 — her boutique (of ORIGIN: never another seller's, never a
  // stand-in product) is the one act on the « retiré » card. The
  // « indisponible » card is a read that failed just now, not a product she
  // cannot buy: « Réessayer », the act its own sentence asks for, stays first.
  const voir = `<button type="button" class="${retire ? 'vt-primbtn' : 'vt-ghostbtn'}" data-action="voir-boutique">${t('vit.voir_boutique')}</button>`;
  return wrap(
    [
      `<div class="vt-state" data-role="${retire ? 'article-retire' : 'article-indisponible'}">`,
      `<div class="vt-picto">${iconDevanture(28, '#1C1710', 1.9)}</div>`,
      `<h3>${retire ? t('vit.article_retire_titre') : t('vit.article_indispo_titre')}</h3>`,
      `<p>${retire ? tf('vit.article_retire_corps', { nom: esc(nom) }) : t('vit.indisponible_corps')}</p>`,
      retire ? voir : `<button type="button" class="vt-primbtn" data-action="reessayer">${t('vit.reessayer')}</button>${voir}`,
      '</div>',
    ].join(''),
  );
}

/** V3 — squelette (750 ms; exact-box, CLS 0). */
export function renderVitrineSkeleton(): string {
  const skTile =
    '<div class="vt-sk-tile"><div class="vt-sk-art vt-shim"></div><div class="vt-sk-body"><div class="vt-sk-line1"></div><div class="vt-sk-line2"></div></div></div>';
  // NB2 (verifier): the skeleton mirrors the READY layout — the hero is the
  // first child and the topbar lives inside it, so the load has no 40px jolt.
  return wrap(
    [
      '<div class="vt-sk-cover vt-shim"></div>',
      '<div class="vt-sk-identity">',
      '<div class="vt-sk-avatar"></div>',
      '<div class="vt-sk-name vt-shim"></div>',
      '<div class="vt-sk-zone"></div>',
      '</div>',
      `<div class="vt-sk-grid">${skTile}${skTile}${skTile}${skTile}</div>`,
      `<div class="vt-sk-note">${t('vit.ouverture')}</div>`,
    ].join(''),
  );
}

/** V4 — hors ligne (sans cache). C-VIT9. */
/** `raison` (LIEN-HORS-LIGNE-1, AUDIT-SHOP-2 F-52): `reseau` — no connection;
 *  `service` — the service was reached and did not answer as itself. Same
 *  card, same way out; only the sentence changes, so she is never told « pas
 *  de réseau » while her WhatsApp works. */
export function renderVitrineOffline(raison: 'reseau' | 'service' = 'reseau'): string {
  const service = raison === 'service';
  return wrap(
    [
      topBar({ back: false, accent: '#C2571B' }),
      `<div class="vt-state" data-etat="horsligne" data-raison="${raison}">`,
      `<div class="vt-picto">${iconWifiOff(30, '#1C1710', 1.9)}</div>`,
      `<h3>${t(service ? 'vit.indisponible_titre' : 'vit.horsligne_titre')}</h3>`,
      `<p>${t(service ? 'vit.indisponible_corps' : 'vit.horsligne_corps')}</p>`,
      `<button type="button" class="vt-ghostbtn" data-action="reessayer">${t('vit.reessayer')}</button>`,
      '</div>',
    ].join(''),
  );
}

/** V5 — lien invalide (honest not-found; the ONLY exit from the identity). */
export function renderVitrineInvalid(): string {
  return wrap(
    [
      '<div class="vt-state" data-etat="invalide">',
      `<div class="vt-picto">${iconBrokenLink(28, '#1C1710', 1.9)}</div>`,
      `<h3>${t('vit.invalide_titre')}</h3>`,
      `<p>${t('vit.invalide_corps')}</p>`,
      `<button type="button" class="vt-ghostbtn" data-action="decouvrir">${t('vit.decouvrir')}</button>`,
      '</div>',
    ].join(''),
  );
}

/**
 * PAUSE-VENTE-1 (founder ruling 2026-09-17) — THE SHOP RESTS. The founder
 * paused her; the service answered her name and no products. An honest,
 * designed state (§5): whose shop it is, that it is resting, what to do — come
 * back later with the same link. No product, no price, no « Commander » that a
 * refusal would then contradict; the one ghost way out is the same as the
 * not-found card's (the root card takes another link). Her name is a server
 * byte and travels through `esc`.
 */
export function renderVitrinePause(nom: string, raison?: 'hors_ligne', compte?: CompteRendu): string {
  // EN-LIGNE-1 (founder ruling 2026-10-02) — the same designed card for a shop
  // that is not en ligne, saying so in its own words.
  const fermee = raison === 'hors_ligne';
  return wrap(
    [
      `<div class="vt-state" data-etat="pause"${fermee ? ' data-raison="hors_ligne"' : ''}>`,
      `<div class="vt-picto">${iconDevanture(28, '#1C1710', 1.9)}</div>`,
      `<h3>${tf(fermee ? 'vit.ferme_titre' : 'vit.pause_titre', { nom: esc(nom) })}</h3>`,
      `<p>${t(fermee ? 'vit.ferme_corps' : 'vit.pause_corps')}</p>`,
      // REDESIGN-R4 B06 — new purchases stop; an order already placed does
      // not (neither ruling touches a born order). « Ma commande » above the
      // card, when this phone holds one, is the way to it.
      `<p data-role="pause-commandes">${t('vit.pause_commandes')}</p>`,
      // REDESIGN-R4 B06 — her account (« Mes commandes ») stays reachable on a
      // resting shop; nothing to buy, so no shelf.
      renderActionsBoutique(null, undefined, compte),
      `<button type="button" class="vt-ghostbtn" data-action="reessayer">${t('vit.actualiser_boutique')}</button>`,
      `<button type="button" class="vt-ghostbtn" data-action="decouvrir">${t('vit.decouvrir')}</button>`,
      '</div>',
    ].join(''),
  );
}

function wrap(inner: string): string {
  return `<div class="vt-status"></div><div class="vt-lisere"></div><div class="vt-scroll vt-screen">${inner}</div>`;
}

/** C-ENT icons re-exported for the E-screen grafts (product page entries). */
export const entIcons = { iconChevron, iconDevanture, iconCheck };
