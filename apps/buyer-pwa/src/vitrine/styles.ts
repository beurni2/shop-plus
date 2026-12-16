/**
 * VITRINE — the redesigned buyer-surface stylesheet (Phase-1).
 *
 * Every value is the Phase-0 computed-style table's byte (colors, fonts,
 * paddings, radii, shadows, gradients) — the table, not the prose, is the
 * build target; the Phase-4 property diff re-verifies each rule against it.
 * Theme-parametric colors read the "--vt-*" custom properties "applyTheme"
 * sets, so a theme change re-tints in one repaint (§8.5, no reflow).
 *
 * Properties the Phase-0 extractor does not capture (opacity, absolute
 * offsets, alignment, overflow) are authored from HANDOFF §2 and land under
 * the final masked visual diff — documented in the Phase-4 audit.
 */

export const VITRINE_STYLES = `
  /* AUDIT-4 B-06 — the controls that were <span role="button"> are real
     buttons now, reachable by keyboard and switch access. This hands each the
     bare box the span had; the rules below then style it exactly as before.
     FIRST in the sheet on purpose: same specificity, so every later rule wins. */
  .vt-fav, .vt-tile-pan, .vt-tile-voix, .vt-ghostbtn, .vt-primbtn, .vt-head-link,
  .vt-action, .vt-couche-retour, .vt-ligne-vis, .vt-ligne-retirer {
    -webkit-appearance: none; appearance: none; box-sizing: content-box;
    margin: 0; padding: 0; border: 0; background: none;
    font: inherit; color: inherit; letter-spacing: inherit; text-align: inherit; text-transform: inherit;
  }
  .vt-root {
    /* BOUTIQUE-BLANC (founder order 2026-08-14): « the buyer facing boutique
       whitening it but without touching the en-tête/headers section ». The
       ground was a fixed warm paper for EVERY theme — the theme never lived
       here; it lives in the liseré, the en-tête sheets and the accents, all
       of which paint their OWN surfaces edge to edge (the en-tête bleeds
       over the page top and ends on its rounded corners + shadow). So the
       one line below whitens the products page under her themed header
       without moving a themed pixel. The tiles are white cards: their fill
       stops separating on white and their 1px hairline + the photograph
       carry the edge — same measured trade as the reseller app's white grid,
       pinned in test/vitrine-blanc.test.ts. The buyer PAYMENT pages (cl-*)
       keep their own warm ground: he named the boutique. */
    background: #FFFFFF; color: #1C1710;
    font-family: 'Instrument Sans', system-ui, sans-serif;
    font-size: 16px; font-weight: 400; line-height: normal;
    min-height: 100vh;
  }
  /* BOUTIQUE-BLANC (verifier) — the SHELL body behind this page still paints
     the warm paper, so the overscroll rubber-band flashed a warm seam that
     never existed when both grounds matched. Same idiom the payment pages
     already use — body:has(.cl-root) in cliente/styles.ts. */
  body:has(.vt-root) { background: #FFFFFF; }
  /* R4 sizes: on a computer her boutique is one centred column, 960 px at
     most, instead of a phone page stretched across the whole screen. */
  .vt-root { max-width: 960px; margin-left: auto; margin-right: auto; }
  .vt-root * { box-sizing: border-box; margin: 0; }
  .vt-root b, .vt-root i, .vt-root em { font-style: normal; }
  .vt-root v { display: inline; }
  /* zone 54 + liseré 6 — partout, jamais répétés (§5). */
  .vt-status { height: 54px; }
  .vt-lisere {
    height: 6px;
    background: repeating-linear-gradient(90deg,
      var(--vt-accent) 0px, var(--vt-accent) 18px,
      #F4EFE6 18px, #F4EFE6 24px,
      #C89A3F 24px, #C89A3F 32px,
      #F4EFE6 32px, #F4EFE6 38px);
    transition: background .3s;
  }
  .vt-scroll { padding: 16px 20px 46px; }

  /* Top bar — ← si venue d'une page produit, 40 r99. (Le partage a quitté
     l'en-tête le 2026-08-18, et le spacer qui le poussait à droite avec lui.) */
  /* CONFIANCE-LISIBLE-1 (F-56) — the back button is a ≥ 44px target. */
  .vt-topbar { display: flex; align-items: center; gap: 10px; height: 44px; }
  .vt-topbtn {
    width: 44px; height: 44px; border-radius: 99px;
    display: flex; align-items: center; justify-content: center;
    background: #FFFFFF; border: 1px solid #E5DCC9;
    box-shadow: 0 1px 2px rgba(28, 22, 15, 0.05);
    padding: 0; cursor: pointer; font: inherit; color: inherit;
  }
  .vt-topbtn:active { transform: scale(.92); }

  /* ═══ VITRINE-NORTH-STAR-1 — the HERO (founder mockup, 2026-07-28). ═══
     Identity panel in the theme's DEEP tone, cover photo full-height beside it.
     Forêt renders the mockup's green; every habillage renders its own DNA —
     tokens only, no hardcoded brand color (design-system law). The photo column
     replaces the 134px strip that beheaded portrait photographs. */
  /* Round 3 (founder walk): the hero bleeds to the TOP EDGE — negative margins
     cancel the scroll padding, and the top buttons float OVER the photo as in
     the mockup. Radius stays on the bottom corners only. */
  .vt-hero {
    position: relative; display: grid; grid-template-columns: 54% 46%;
    border-radius: 0 0 26px 26px; overflow: hidden;
    margin: -76px -20px 0; padding-top: 60px; /* status 54 + liseré 6 + pad 16 (verifier NB1) */
    min-height: 340px;
    background: var(--vt-deep);
    transition: background .3s;
  }
  .vt-hero .vt-topbar {
    position: absolute; top: 54px; left: 12px; right: 12px; z-index: 2; height: 40px;
  }
  .vt-hero-side { position: relative; }
  .vt-hero-side .vt-chip-nouvelle {
    position: absolute; right: 10px; bottom: 12px; z-index: 1; margin-top: 0;
  }
  .vt-hero-side .vt-hero-photo { position: absolute; inset: 0; }
  .vt-hero-id {
    position: relative; z-index: 1;
    padding: 30px 26px 22px 20px;
    color: var(--vt-on);
    display: flex; flex-direction: column; align-items: flex-start; gap: 0;
    background: var(--vt-deep);
    /* Round 4 — the mockup's big convex arc into the photo, not a small corner. */
    border-radius: 0 46% 46% 0 / 0 50% 50% 0;
  }
  /* Round 4 — the mockup's avatar: gold RING on the deep green, gold letter,
     and the vérifiée bubble riding the circle's edge. */
  .vt-avatar {
    position: relative;
    display: inline-flex; align-items: center; justify-content: center;
    width: 48px; height: 48px; border-radius: 99px;
    background: transparent; border: 2px solid #C89A3F;
    color: #C89A3F;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 19px; font-weight: 800;
  }
  .vt-avatar-badge {
    position: absolute; right: -3px; bottom: -3px;
    width: 16px; height: 16px; border-radius: 99px;
    background: var(--vt-accent); border: 2px solid var(--vt-deep);
    display: inline-flex; align-items: center; justify-content: center;
  }
  /* MEDIA-2 — her portrait fills the disc; the accent stays behind a slow load. */
  .vt-avatar-photo { overflow: hidden; padding: 0; }
  .vt-avatar-img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: inherit; }
  .vt-namerow {
    display: flex; align-items: center; gap: 8px;
    margin: 12px 0 0;
    /* Round 4, founder order (« make the headers the same ») — the mockup sets the
       shop NAME in a serif. The ONE vitrine departure from the family typeface,
       system-stack so nothing is downloaded on a patchy connection. */
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 28px; font-weight: 700; letter-spacing: -0.2px; line-height: 1.08;
    color: inherit; text-transform: none;
  }
  .vt-rosette {
    width: 20px; height: 20px; border-radius: 99px; flex: none;
    background: #1F7A4D;
    display: inline-flex; align-items: center; justify-content: center;
  }
  .vt-namerow v { display: block; }
  .vt-tagline { margin-top: 5px; font-size: 13.5px; font-weight: 700; color: #C89A3F; }
  .vt-zone {
    margin-top: 8px; display: flex; align-items: center; gap: 5px;
    font-size: 12px; font-weight: 400; color: color-mix(in srgb, var(--vt-on) 78%, transparent);
  }
  .vt-bio {
    margin-top: 10px;
    font-size: 12.5px; font-weight: 400; line-height: 1.55;
    color: color-mix(in srgb, var(--vt-on) 88%, transparent);
  }
  .vt-rep { margin-top: 10px; font-size: 12px; font-weight: 600; color: color-mix(in srgb, var(--vt-on) 85%, transparent); }
  .vt-chip-nouvelle {
    display: inline-flex; align-items: center; gap: 6px;
    margin-top: 12px; padding: 7px 12px; border-radius: 99px;
    background: #F6F0E4; color: #1C1710;
    font-size: 11.5px; font-weight: 700;
  }
  .vt-hero-photo {
    position: relative; overflow: hidden;
    background: var(--vt-soft); transition: background .3s;
    min-height: 100%;
  }
  .vt-cover-live { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; }
  .vt-cover-live .vt-glyph { font-size: 44px; }
  .vt-cover-photo { background: var(--vt-soft); }
  .vt-cover-img {
    position: absolute; inset: 0;
    width: 100%; height: 100%; object-fit: cover; display: block;
  }
  .vt-cover-stripes {
    position: absolute; inset: 0; width: 100%; height: 100%;
    background-image: repeating-linear-gradient(135deg,
      color-mix(in srgb, var(--vt-accent) 10%, transparent) 0px,
      color-mix(in srgb, var(--vt-accent) 10%, transparent) 14px,
      rgba(0,0,0,0) 14px, rgba(0,0,0,0) 34px);
  }
  .vt-cover-stripes-photo {
    background-image: repeating-linear-gradient(135deg,
      rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 12px,
      rgba(0,0,0,0) 12px, rgba(0,0,0,0) 30px);
  }
  .vt-filigrane {
    position: absolute; bottom: -30px; right: 2px;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 100px; font-weight: 800; line-height: 100px;
    color: var(--vt-accent); opacity: .16;
  }
  .vt-cover-caps {
    font-size: 9.5px; font-weight: 700; letter-spacing: 1.52px;
    color: rgba(255,246,236,.75);
  }

  /* The TRUST BAND — the two promises the platform genuinely makes, plus real
     reviews once they exist. The mockup's invented third cell is not built. */
  .vt-trustrow {
    display: flex; gap: 8px; margin-top: 12px;
  }
  .vt-cell {
    flex: 1; display: flex; align-items: center; justify-content: flex-start; gap: 8px;
    background: #FFFFFF; border: 1px solid #E5DCC9; border-radius: 16px;
    padding: 11px 10px; min-height: 56px;
    box-shadow: 0 1px 2px rgba(28, 22, 15, 0.04);
  }
  /* R4 sizes: side by side, icon and words needed about 370 px for the three
     cells, so on a 360 px phone the whole boutique slid sideways. Up to a
     large phone the icon now sits above its words, and every word keeps the
     cell's whole width. */
  @media (max-width: 420px) {
    .vt-cell { flex-direction: column; align-items: flex-start; gap: 6px; padding: 10px 8px; }
  }
  .vt-cell-icon {
    flex: none; display: inline-flex; align-items: center; justify-content: center;
    width: 34px; height: 34px; border-radius: 99px;
    background: #F6F0E4;
  }
  .vt-cell-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  /* CONFIANCE-LISIBLE-1 (AUDIT-SHOP-2 F-25) — the trust row is the smallest
     text on the page: labels floor at 11px, sublines at 10px (Aïcha, sunlight). */
  .vt-cell-label { font-size: 11px; font-weight: 700; line-height: 1.25; color: #1C1710; }
  .vt-cell-sub { font-size: 10px; font-weight: 400; line-height: 1.2; color: #6F6355; }
  /* NORTH-STAR-1 — the REAL heart. 44px: the touch law (§5) is a floor, and the
     verifier caught this at 34px under a comment claiming compliance. */
  .vt-artwrap { position: relative; }
  .vt-fav {
    position: absolute; top: 6px; right: 6px; z-index: 1;
    width: 44px; height: 44px; border-radius: 99px;
    display: inline-flex; align-items: center; justify-content: center;
    background: #FFFFFF; box-shadow: 0 1px 3px rgba(28,22,15,.14);
    color: #1C1710; cursor: pointer;
  }
  .vt-fav:active { transform: scale(.9); }
  .vt-fav svg { display: block; }
  .vt-fav-on { color: var(--vt-accent); }
  .vt-fav-on svg path { fill: currentColor; stroke: currentColor; }
  .vt-featured-artwrap .vt-fav { top: 10px; right: 10px; }

  /* PANIER-BOUTON-1 (founder 2026-09-20) — the ONE add-to-panier control
     lives in the price row, on the deep-ink disc that used to be decoration
     (the art now carries the heart alone; the WhatsApp tap left the tiles for
     the buyer's own product page). The BUTTON is 44px — the touch floor (§5)
     is a floor — while the visible disc stays 34px, drawn by the pseudo-element
     behind the bag (the « retirer » pattern); the negative vertical margin keeps
     the price row at the height the 32px decoration gave it. ON = in her
     panier: the disc turns white inside an accent ring and the bag fills with
     the accent — one glance says « déjà dedans ». vt-pan-on is the class
     applyPanierState flips, unchanged. */
  .vt-tile-pan {
    position: relative; z-index: 1; flex: none;
    width: 44px; height: 44px; margin: -6px -6px -6px 0;
    display: inline-flex; align-items: center; justify-content: center;
    color: var(--vt-on); cursor: pointer;
  }
  .vt-tile-pan::before {
    content: ''; position: absolute; z-index: -1;
    width: 34px; height: 34px; border-radius: 99px;
    background: var(--vt-deep); transition: background .3s, box-shadow .3s;
  }
  .vt-tile-pan:active { transform: scale(.9); }
  .vt-tile-pan svg { display: block; }
  .vt-tile-pan.vt-pan-on { color: var(--vt-accent); }
  .vt-tile-pan.vt-pan-on::before { background: #FFFFFF; box-shadow: inset 0 0 0 2px var(--vt-accent); }
  .vt-pan-on svg path { fill: currentColor; stroke: currentColor; }

  /* PANIER-VITRINE-1's row of small cards — now the friend's liste band's
     (her panier lives on its own page, REDESIGN-R4 B14, below). */
  .vt-panier-head { display: flex; align-items: center; gap: 8px; }
  .vt-panier-titre {
    font-family: 'Sora', 'Inter', sans-serif; font-weight: 700; font-size: 13px;
    letter-spacing: .08em; text-transform: uppercase; color: #1C1710;
  }
  .vt-panier-row {
    display: flex; gap: 10px; margin-top: 10px;
    overflow-x: auto; -webkit-overflow-scrolling: touch;
    scrollbar-width: none; padding-bottom: 4px;
  }
  .vt-panier-row::-webkit-scrollbar { display: none; }
  .vt-pan-card {
    position: relative; flex: none; width: 128px;
    background: #FFFFFF; border-radius: 14px; overflow: hidden;
    box-shadow: 0 1px 3px rgba(28,22,15,.10);
  }
  .vt-pan-vis {
    display: block; width: 100%; text-align: left;
    border: 0; padding: 0 0 10px; background: none; cursor: pointer;
  }
  .vt-pan-card-epuise .vt-pan-vis { cursor: default; }
  /* the parent clips; no height rule on .vt-tile-art itself — the grid's
     no-fixed-art-height law scans that selector and must stay true. */
  .vt-pan-art { height: 92px; overflow: hidden; }
  .vt-pan-name {
    font-size: 12.5px; font-weight: 600; color: #1C1710;
    margin: 8px 10px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .vt-pan-price { font-size: 12.5px; font-weight: 700; color: #1C1710; margin: 2px 10px 0; }

  /* LISTE-ENVIES-1 — the wishlist. The creator's row whispers (the boutique's
     primary action stays the seller's showcase); the FRIEND's banner leads,
     because her link was the whole reason she came. Same warm surfaces, same
     card family as the panier. */
  .vt-liste-inviter, .vt-liste-carte {
    margin-top: 18px; padding: 12px 14px;
    background: #FFFFFF; border-radius: 14px;
    box-shadow: 0 1px 3px rgba(28,22,15,.10);
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
  }
  .vt-liste-carte { flex-direction: column; align-items: stretch; }
  .vt-liste-inviter-txt { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .vt-liste-inviter-txt svg { flex: none; }
  .vt-liste-titre {
    font-family: 'Sora', 'Inter', sans-serif; font-weight: 700; font-size: 13px;
    letter-spacing: .08em; text-transform: uppercase; color: #1C1710;
  }
  .vt-liste-texte { font-size: 12.5px; color: #6F6355; margin-top: 2px; }
  .vt-liste-actions { display: flex; gap: 10px; margin-top: 10px; }
  .vt-liste-cta {
    flex: none; min-height: 44px; padding: 0 16px;
    border: 0; border-radius: 12px; cursor: pointer;
    background: #1C1710; color: #FFF8EE;
    font-family: 'Sora', 'Inter', sans-serif; font-weight: 700; font-size: 13px;
  }
  .vt-liste-cta:active { transform: scale(.97); }
  .vt-liste-secondaire {
    min-height: 44px; padding: 0 14px; margin-top: 0;
    border: 1.5px solid rgba(28,22,15,.16); border-radius: 12px; cursor: pointer;
    background: none; color: #1C1710; font-weight: 700; font-size: 13px;
  }
  .vt-liste-amie > .vt-liste-secondaire { margin-top: 12px; width: 100%; }

  /* the builder sheet — an overlay the page underneath survives. */
  .vt-liste-voile {
    position: fixed; inset: 0; z-index: 60;
    background: rgba(28,22,15,.45);
    display: flex; align-items: flex-end; justify-content: center;
  }
  .vt-liste-sheet {
    width: 100%; max-width: 480px; max-height: 86vh; overflow-y: auto;
    background: #FFF8EE; border-radius: 22px 22px 0 0; padding: 18px 20px 24px;
  }
  .vt-liste-sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .vt-liste-sheet-titre {
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 18px; font-weight: 800; letter-spacing: -0.2px; color: #1C1710;
    display: inline-flex; align-items: center; gap: 8px;
  }
  .vt-liste-fermer {
    width: 44px; height: 44px; border: 0; background: none; cursor: pointer;
    font-size: 20px; line-height: 1; color: #6F6355;
  }
  .vt-liste-rows { margin-top: 12px; display: flex; flex-direction: column; gap: 8px; }
  .vt-liste-row {
    display: flex; align-items: center; gap: 12px; min-height: 44px;
    background: #FFFFFF; border-radius: 14px; padding: 8px 12px; cursor: pointer;
    box-shadow: 0 1px 3px rgba(28,22,15,.08);
  }
  .vt-liste-case { width: 20px; height: 20px; flex: none; accent-color: #1C1710; }
  .vt-liste-row-art { width: 44px; height: 44px; flex: none; border-radius: 10px; overflow: hidden; }
  .vt-liste-row-infos { min-width: 0; }
  .vt-liste-row-nom {
    font-size: 13px; font-weight: 600; color: #1C1710;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .vt-liste-row-prix { font-size: 12.5px; font-weight: 700; color: #1C1710; }
  .vt-liste-section-titre {
    margin-top: 16px; font-size: 13px; font-weight: 800; color: #1C1710;
    letter-spacing: .01em;
  }
  .vt-liste-row-infos { flex: 1; }
  .vt-liste-row-btn {
    flex: none; min-height: 44px; padding: 0 16px; border-radius: 12px;
    border: 1.5px solid #D9CFC2; background: #FFFFFF; color: #1C1710;
    font-size: 13px; font-weight: 700; cursor: pointer;
  }
  .vt-liste-row-btn:disabled { opacity: .55; cursor: default; }
  .vt-liste-row-btn-ajout { border-color: #1C1710; background: #1C1710; color: #FFF8EF; }
  .vt-liste-nom-label { display: block; font-size: 12.5px; font-weight: 700; color: #1C1710; }
  .vt-liste-nom-input {
    display: block; width: 100%; box-sizing: border-box; margin-top: 6px;
    min-height: 44px; padding: 0 12px; font-size: 15px; color: #1C1710;
    background: #FFFFFF; border: 1.5px solid rgba(28,22,15,.16); border-radius: 12px;
  }
  .vt-liste-alerte {
    margin-top: 10px; font-size: 12.5px; font-weight: 600; color: #B4544B;
  }
  .vt-liste-valider {
    display: block; width: 100%; margin-top: 14px; min-height: 48px;
    border: 0; border-radius: 14px; cursor: pointer;
    background: #1C1710; color: #FFF8EE;
    font-family: 'Sora', 'Inter', sans-serif; font-weight: 700; font-size: 14px;
  }
  .vt-liste-valider:disabled { opacity: .55; cursor: default; }
  .vt-liste-sheet .vt-liste-secondaire { display: block; width: 100%; margin-top: 10px; }
  .vt-liste-lien {
    margin-top: 12px; padding: 10px 12px; border-radius: 12px;
    background: #FFFFFF; border: 1.5px dashed rgba(28,22,15,.22);
    font-size: 12px; color: #1C1710; word-break: break-all;
    font-variant-numeric: tabular-nums;
  }

  /* the friend's banner + its honest waiting states */
  .vt-liste-amie {
    margin-top: 18px; padding: 12px 14px;
    background: #FFFFFF; border-radius: 14px;
    box-shadow: 0 1px 3px rgba(28,22,15,.10);
  }
  .vt-liste-attente { font-size: 13px; color: #6F6355; }
  .vt-liste-offrir {
    margin: 6px 10px 0; font-size: 12px; font-weight: 700; color: #3F7D5C;
  }
  .vt-liste-offerte .vt-pan-vis { cursor: default; }
  .vt-liste-offert-badge {
    display: inline-flex; align-items: center; gap: 4px;
    margin: 6px 10px 0; font-size: 12px; font-weight: 700; color: #3F7D5C;
  }
  .vt-liste-offert-badge svg { flex: none; }

  /* LISTE-VOIX — the recorded repère's faces on the create sheet. */
  .vt-liste-voix {
    display: flex; align-items: center; gap: 8px; margin-top: 10px;
    font-size: 12.5px; font-weight: 600; color: #1C1710;
  }
  .vt-liste-voix-btn { margin-top: 10px; }
  .vt-liste-voix-point {
    width: 9px; height: 9px; border-radius: 50%; background: #B4544B;
    flex: none;
  }
  .vt-liste-voix-duree { font-variant-numeric: tabular-nums; }
  .vt-liste-voix-texte { flex: 1; min-width: 0; }
  .vt-liste-geo { margin-top: 8px; display: flex; align-items: center; gap: 10px; }
  /* GEO-CARTE-PRO — the reference anatomy: the map full-bleed under a fixed
   * centre pin, floating chrome over it, the sheet riding its bottom edge. */
  .vt-geo-carte { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; background: #FFF8EE; }
  .vt-geo-vue { position: relative; flex: 1; min-height: 0; overflow: hidden; background: #F6EEDD; touch-action: none; cursor: grab; }
  .vt-geo-tuiles { position: absolute; inset: 0; will-change: transform; }
  .vt-geo-tuiles img { position: absolute; width: 256px; height: 256px; max-width: none; user-select: none; pointer-events: none; }
  .vt-geo-epingle {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -100%);
    color: #B4544B; z-index: 3; pointer-events: none;
    filter: drop-shadow(0 2px 3px rgba(28, 23, 16, .35));
  }
  .vt-geo-haut {
    position: absolute; z-index: 4; left: 12px; right: 12px;
    top: calc(12px + env(safe-area-inset-top, 0px));
    display: flex; align-items: center; gap: 10px;
  }
  .vt-geo-flot {
    width: 44px; height: 44px; flex: none; border: none; border-radius: 14px;
    background: rgba(255, 248, 238, .95); color: #1C1710; font-size: 20px; line-height: 1;
    display: flex; align-items: center; justify-content: center; cursor: pointer;
    box-shadow: 0 2px 10px rgba(28, 23, 16, .18);
  }
  .vt-geo-pill {
    flex: 1; min-width: 0; min-height: 44px; display: flex; align-items: center; justify-content: center;
    padding: 10px 14px; border-radius: 14px; background: rgba(255, 248, 238, .95);
    box-shadow: 0 2px 10px rgba(28, 23, 16, .18);
    font-size: 13px; font-weight: 700; color: #1C1710; text-align: center; line-height: 1.35;
  }
  .vt-geo-recentrer { position: absolute; z-index: 4; right: 14px; bottom: 34px; }
  .vt-geo-attrib {
    position: absolute; z-index: 3; left: 10px; bottom: 22px;
    font-size: 10px; color: #6F6355; background: rgba(255, 248, 238, .75);
    padding: 1px 6px; border-radius: 8px; pointer-events: none;
  }
  .vt-geo-sheet {
    position: relative; z-index: 5; flex: none; max-height: 52vh; overflow-y: auto;
    margin-top: -18px; border-radius: 22px 22px 0 0; background: #FFF8EE;
    padding: 8px 20px calc(18px + env(safe-area-inset-bottom, 0px));
    box-shadow: 0 -6px 18px rgba(28, 23, 16, .12);
  }
  .vt-geo-poignee { width: 44px; height: 5px; border-radius: 3px; background: #EADFC9; margin: 2px auto 10px; }
  .vt-geo-coords {
    display: flex; align-items: center; gap: 8px;
    font-size: 15px; font-weight: 700; color: #1C1710; font-variant-numeric: tabular-nums;
  }
  .vt-geo-coords-ic { color: #B4544B; display: inline-flex; }
  .vt-liste-geo-btn { margin-top: 8px; }

  /* LISTE-FERMER-2 — the direct close entry: full width below the sections,
   * the alerte red spoken quietly (destructive, never shouting). */
  .vt-liste-fermer-directe {
    display: block; width: 100%; margin-top: 16px;
    border-color: rgba(180,84,75,.45); color: #B4544B;
  }

  /* LISTE-CADEAUX — her gifts' rows and the remise code (large, confident
   * figures — the money-moment trust law). */
  .vt-liste-cadeau {
    padding: 12px 0; border-bottom: 1px solid rgba(28,22,15,.08);
  }
  .vt-liste-cadeau:last-child { border-bottom: 0; }
  .vt-liste-cadeau-etat {
    margin-top: 4px; font-size: 12.5px; font-weight: 700; color: #3F7D5C;
  }
  .vt-liste-code {
    margin-top: 10px; padding: 10px 12px; border-radius: 12px;
    background: #FFFFFF; border: 1.5px dashed rgba(28,22,15,.22);
  }
  .vt-liste-code-label { font-size: 12px; font-weight: 700; color: #6F6355; }
  .vt-liste-code-chiffres {
    margin-top: 2px; font-size: 26px; font-weight: 800; color: #1C1710;
    letter-spacing: .14em; font-variant-numeric: tabular-nums;
  }

  /* NORTH-STAR round 3 — the mockup's section heading. */
  .vt-head { display: flex; align-items: center; gap: 8px; margin-top: 24px; }
  .vt-head-glyph { display: inline-flex; flex: none; }
  .vt-head-title {
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 17px; font-weight: 800; letter-spacing: -0.2px; color: #1C1710;
  }
  .vt-head-n { font-size: 12px; font-weight: 700; color: #8A7D6B; font-variant-numeric: tabular-nums; }
  .vt-head-spacer { flex: 1; }
  .vt-head-link {
    display: inline-flex; align-items: center; gap: 2px;
    min-height: 44px; padding: 0 4px;
    font-size: 12.5px; font-weight: 700; color: #6F6355; cursor: pointer;
  }

  /* La grille. (Le titre de groupe est parti avec les sections, 2026-08-19.) */
  /* GRILLE-ETAGEE (founder order 2026-08-03 — the same treatment opportunités
     got: « the size, the space scale, the square »).

     TWO INDEPENDENT COLUMNS, NOT A CSS GRID. "grid-template-columns: 1fr 1fr"
     lays out in ROWS, so the two tiles on a line always shared a top and a
     bottom — the same lock-step the reseller's "numColumns={2}" produced. Flex
     columns with "align-items: flex-start" let each column fall where its own
     cards land, and the shorter column is never stretched to match.

     THE NEGATIVE MARGIN IS THE « SPACE SCALE » (measured, not guessed). The page
     scrolls inside ".vt-scroll { padding: 16px 20px 46px }", and 20px each side
     is right for TEXT — pulling that padding in globally would shove the whole
     page against the bezel. So only the GRID escapes it: -16px leaves 4px at the
     screen edge, and the gutter is 4px to match.
       before  390 − (20×2) − 12 = 338 ⇒ 169px card (43.3% of the screen)
       after   390 − ( 4×2) −  4 = 378 ⇒ 189px card (48.5%)
     Identical arithmetic to the reseller grid, and within half a point of the
     founder's reference (206/428 = 48.1%). */
  .vt-grid { display: flex; align-items: flex-start; gap: 4px; margin: 10px -16px 0; }
  .vt-col { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 4px; }

  /* C-VIT4 — la tuile produit v2. */
  .vt-tile {
    /* A <div role="link"> since B-06: border-box, the box the <button> it was had by default. */
    display: block; text-align: left; width: 100%; box-sizing: border-box;
    border: 1px solid #EDE4D3; border-radius: 18px; background: #FFFFFF;
    box-shadow: 0 1px 2px rgba(28, 22, 15, 0.04);
    padding: 0; overflow: hidden; cursor: pointer;
    font: inherit; color: inherit;
  }
  .vt-tile:active { transform: scale(.97); }
  /* CADRE — the fixed 132px height is GONE (founder order: « Drop the square
     rule », extended here). A height every card shares is a height that keeps
     the columns in lock-step, and it also crops every portrait photograph to a
     letterbox. The media now sets its own height from its real proportions.

     ON THE WEB THIS NEEDS NO MEASUREMENT AT ALL: the browser knows an image's
     intrinsic ratio and "height: auto" simply obeys it. (The reseller app had to
     measure via "onLoad" because React Native has no such thing — same rule,
     cheaper implementation here.)

     The flex centring moved to the SANS-PHOTO variant, which is the only branch
     that still needs to centre anything inside a box of its own height. */
  .vt-tile-art { position: relative; }
  /* C-VIT4 — la PHOTO réelle du produit (REAL-PRODUCT-RENDER-1) : la première
     référence d'image (le héros) remplit la tuile. object-fit cover garde le
     cadrage sur toutes les proportions ; le fond sable évite le flash blanc
     pendant le chargement sur réseau lent. */
  .vt-tile-art-photo { background-color: var(--vt-soft); display: block; }
  /* CADRE — the photograph decides the card's height, WITHIN BOUNDS.
     "height: auto" obeys the real ratio; the min/max keep one panorama or one
     full-length screenshot from producing a letterbox sliver or a card taller
     than the phone, which would wreck the whole column beneath it. "object-fit:
     cover" still governs, so only those clamped extremes are trimmed — where the
     old fixed height trimmed EVERY photo that was not 4:3.
     The px bounds approximate the same band the reseller clamps by ratio
     ([0.75, 1.33] w/h ⇒ roughly 142–252px tall at a 189px card). They are px
     and not exact ratios because clamping intrinsic media by ratio needs
     container queries, and this page has to render on old Android WebViews. */
  .vt-tile-photo {
    position: static; width: 100%; height: auto; min-height: 120px; max-height: 260px;
    object-fit: cover; display: block;
  }

  /* C-VIT4 — l'état SANS PHOTO (BUYER-REAL-HONESTY-1, décision fondateur).
     Un tissage ornemental, géométrique, DÉRIVÉ DU THÈME (--vt-soft / --vt-accent,
     le même vocabulaire tissé que la couverture) — donc chacun des
     habillages produit le sien, et il fonctionne pour un produit sans aucune
     donnée d'image. Jamais pris pour le produit : les quatre équerres et la
     mention « SANS PHOTO » (précédent C1) le désignent comme un ornement. */
  /* CADRE — the SANS-PHOTO tile KEEPS a height of its own, and must: there is no
     photograph here to derive one from, so without this the woven habillage
     collapses to nothing and the card becomes a bare caption. 132px is the
     height every tile used to have, so the honest no-photo state looks exactly
     as it did. Same principle as the reseller's « unmeasured ⇒ the old square ».
     This carries the flex centring that ".vt-tile-art" used to provide. */
  .vt-tile-art-sansphoto {
    background-color: var(--vt-soft); height: 132px;
    display: flex; align-items: center; justify-content: center;
    flex-direction: column; gap: 0;
    transition: background-color .3s;
  }
  .vt-weave {
    position: absolute; inset: 0; width: 100%; height: 100%;
    background-image:
      repeating-linear-gradient(135deg,
        color-mix(in srgb, var(--vt-accent) 14%, transparent) 0px,
        color-mix(in srgb, var(--vt-accent) 14%, transparent) 7px,
        rgba(0,0,0,0) 7px, rgba(0,0,0,0) 17px),
      repeating-linear-gradient(45deg,
        color-mix(in srgb, var(--vt-accent) 9%, transparent) 0px,
        color-mix(in srgb, var(--vt-accent) 9%, transparent) 7px,
        rgba(0,0,0,0) 7px, rgba(0,0,0,0) 17px);
  }
  .vt-tick { position: absolute; width: 11px; height: 11px; }
  .vt-tick-tl { top: 10px; left: 10px; border-top: 2px solid var(--vt-deep); border-left: 2px solid var(--vt-deep); opacity: .38; }
  .vt-tick-tr { top: 10px; right: 10px; border-top: 2px solid var(--vt-deep); border-right: 2px solid var(--vt-deep); opacity: .38; }
  .vt-tick-bl { bottom: 10px; left: 10px; border-bottom: 2px solid var(--vt-deep); border-left: 2px solid var(--vt-deep); opacity: .38; }
  .vt-tick-br { bottom: 10px; right: 10px; border-bottom: 2px solid var(--vt-deep); border-right: 2px solid var(--vt-deep); opacity: .38; }
  .vt-sansphoto-caps {
    position: relative;
    font-size: 9.5px; font-weight: 700; letter-spacing: .16em;
    color: var(--vt-deep); opacity: .62;
  }
  .vt-glyph { display: block; font-size: 44px; filter: drop-shadow(0 2px 4px rgba(28,22,15,.25)); }
  .vt-veil {
    position: absolute; inset: 0; width: 100%; height: 100%;
    display: flex; align-items: center; justify-content: center;
    background: rgba(244, 239, 230, 0.72);
  }
  .vt-tampon {
    display: block; background: #FFFFFF; border: 1px solid #1C1710; border-radius: 10px;
    padding: 5px 11px;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 10.5px; font-weight: 800; letter-spacing: 1.89px;
  }
  .vt-tile-body { padding: 10px 12px 12px; }
  .vt-tile-name { font-size: 13.5px; font-weight: 700; line-height: 1.25; min-height: 34px; }
  .vt-tile-price {
    margin-top: 4px; white-space: nowrap;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 14.5px; font-weight: 800; color: var(--vt-deep);
    font-variant-numeric: tabular-nums;
    transition: color .3s;
  }
  .vt-tile-epuise .vt-tile-price { color: #6F6355; }
  /* R4 sizes: a seven-figure price in a half-width tile on a 320 px phone
     pushed the panier button out of the card (the tile clips). The row now
     wraps: the price stays whole on its line and the button drops under it,
     still on the right (its auto left margin). */
  .vt-tile-pricerow { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .vt-tile-pricerow .vt-tile-pan { margin-left: auto; }
  .vt-tile-livree { margin-top: 3px; font-size: 10.5px; font-weight: 600; color: #6F6355; }

  /* « Note vocale » — the tile voice chip (tap-to-play; the play triangle +
     duration). A real <button> inside the product card (a <div role="link"> since
     AUDIT-4 B-06): its own tap target, themed to the accent. The delegated handler plays it; the tile's
     « produit » navigation never fires on a voice tap (closest() wins here). */
  /* VOIX-VISIBLE (founder 2026-08-04) — it was a small pill showing only a play
     glyph and « 0:05 », which reads as a timestamp, not as an invitation: a
     buyer had no way to know a real person had recorded something about this
     product. It carries the WORD now, full width under the price, on the theme
     accent so it is the warmest thing on the tile. Still a <span role=button>
     inside the tile <button> (never a nested <button>), still one delegated
     handler, still no autoplay. */
  .vt-tile-voix {
    display: flex; width: 100%; box-sizing: border-box; align-items: center; gap: 7px; margin-top: 8px;
    /* AUDIT-4 B-07 — §5 « ≥ 44px touch targets »: it was 36px, the one control under the floor. */
    min-height: 44px; padding: 5px 12px 5px 7px; border-radius: 999px;
    background: var(--vt-soft); color: var(--vt-deep); cursor: pointer;
    font-family: 'Instrument Sans', system-ui, sans-serif;
    font-size: 11.5px; font-weight: 700; letter-spacing: .2px;
    font-variant-numeric: tabular-nums;
  }
  .vt-tile-voix:active { transform: scale(.97); }
  /* The glyph sits in a filled disc — the same house listen affordance the
     product page uses, so one visual idea means « there is a voice here » in
     both places. */
  .vt-tile-voix-icon {
    width: 14px; height: 14px; flex: none; box-sizing: content-box; padding: 6px;
    border-radius: 999px; background: var(--vt-accent); color: var(--vt-on);
  }
  /* The word wraps inside the pill rather than ending in « … »: on a 320 or
     360 px phone the half-width tile left « Note voc… ». */
  .vt-tile-voix-mot { flex: 1; min-width: 0; text-align: left; line-height: 1.2; }
  .vt-tile-voix-dur { flex: none; opacity: .75; }
  .vt-featured .vt-tile-voix { flex-basis: 100%; margin-top: 2px; }

  /* C-VIT5 — tuile à la une (pleine largeur). */
  .vt-featured {
    display: block; text-align: left; width: 100%; box-sizing: border-box;
    border-radius: 20px; background: #FFFFFF; border: 0; padding: 0; overflow: hidden;
    box-shadow: 0 1px 2px rgba(28,22,15,.04), 0 10px 30px -16px rgba(28,22,15,.14);
    cursor: pointer; font: inherit; color: inherit; margin-top: 12px;
    border: 1px solid #EDE4D3;
  }
  .vt-featured:active { transform: scale(.985); }
  /* NORTH-STAR-1 — the big featured card: tall photo, « À LA UNE » badge (her
     true curation, never « BEST SELLER »), price large, Commander CTA. */
  .vt-featured-artwrap { position: relative; }
  /* THE « À LA UNE » HERO KEEPS ITS DESIGNED 210px. It is ONE full-width card
     with nothing beside it, so it aligns with nothing and cannot lock a column —
     the stagger has no work for it to do, and letting a portrait photo make it
     420px tall would push the whole grid below the fold. Scoped exactly like the
     reseller, where the fiche héro and the vitrine card kept their square.

     …AND ITS MEDIA IS TOLD TO FILL THAT HEIGHT. This override is load-bearing:
     the grid rule above sets "height: auto" with px bounds, and inherited here
     it would leave the hero's photo floating at its own size inside a 210px box,
     with the sand background showing through. */
  .vt-featured .vt-tile-art { height: 210px; }
  .vt-featured .vt-tile-photo,
  .vt-featured .vt-video-hero { height: 100%; min-height: 0; max-height: none; }
  .vt-featured .vt-sansphoto-caps { font-size: 10.5px; }
  .vt-featured-badge {
    position: absolute; top: 12px; left: 12px;
    background: #F6F0E4; color: #1C1710;
    font-size: 10px; font-weight: 800; letter-spacing: 1.1px;
    padding: 6px 10px; border-radius: 99px;
    box-shadow: 0 1px 3px rgba(28,22,15,.14);
  }
  .vt-featured-body { padding: 14px 16px 16px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 10px; }
  .vt-featured-name { flex-basis: 100%; display: block; font-size: 17.5px; font-weight: 800; line-height: 1.25; font-family: 'Bricolage Grotesque', sans-serif; }
  .vt-featured-price {
    white-space: nowrap; display: block;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 19px; font-weight: 800; color: var(--vt-deep);
    font-variant-numeric: tabular-nums;
  }
  /* PANIER-BOUTON-1 — the featured card's price row: price left, the one
     panier button right, the same disc as the grid (its 44px box is absorbed
     by the row, so the card keeps its rhythm). */
  .vt-featured-pricerow { flex-basis: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .vt-featured-livree { display: block; font-size: 11px; font-weight: 600; color: #6F6355; }
  .vt-featured-cta {
    flex-basis: 100%; margin-top: 6px;
    display: flex; align-items: center; justify-content: center;
    min-height: 48px; border-radius: 14px;
    background: var(--vt-deep); color: var(--vt-on);
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 14.5px; font-weight: 700;
    transition: background .3s;
  }

  /* VITRINE-PRESENTATION-1 — her présentation under a header that gives it no
     slot: a quiet warm card, her words only, no chrome competing with the hero. */
  /* VIDEO-PRODUIT V-1e — the featured card's video hero: fills the art frame
     exactly as the photograph does; the poster shows until the observer plays. */
  /* CADRE — a CLIP sizes itself exactly as a photograph does, and under the same
     bounds: a product's video is the same product, so it may not follow a
     different height law from its photo or the grid would jump as clips load.
     "height: 100%" here would resolve against an auto-height parent and collapse
     the tile — the bug this line is written to prevent. */
  .vt-video-hero {
    width: 100%; height: auto; min-height: 120px; max-height: 260px;
    object-fit: cover; display: block;
  }

  .vt-presentation {
    margin-top: 14px; border-radius: 18px;
    background: #FFFDF8; border: 1px solid #EAE1CF;
    color: #3A3126;
    font-size: 13px; font-weight: 400; line-height: 1.6;
    padding: 13px 16px;
  }

  /* C-VIT7 — bande encre + footer. */
  .vt-band {
    margin-top: 18px; border-radius: 18px;
    background: #1C1710; color: #F6F0E4;
    font-size: 12.5px; font-weight: 400; line-height: 1.55;
    padding: 14px 16px;
  }
  .vt-band b { font-weight: 700; }
  .vt-foot1 { margin-top: 12px; text-align: center; font-size: 11.5px; color: #6F6355; }
  .vt-foot2 { margin-top: 5px; text-align: center; font-size: 11.5px; color: #6F6355; }
  .vt-foot2 b { font-weight: 700; font-variant-numeric: tabular-nums; }

  /* C-VIT8 — squelette. */
  .vt-shim {
    background-image: linear-gradient(100deg, #ECE4D4 30%, #F6F1E7 45%, #ECE4D4 60%);
    background-size: 320px 100%;
  }
  .vt-sk-cover { height: 340px; border-radius: 0 0 26px 26px; margin: -76px -20px 0; }
  .vt-sk-identity { margin-top: 12px; text-align: left; }
  .vt-sk-avatar {
    display: inline-block; width: 44px; height: 44px; border-radius: 99px;
    background: #ECE4D4; border: 2px solid #F4EFE6;
  }
  .vt-sk-name { width: 170px; height: 20px; border-radius: 8px; margin: 10px 0 0; }
  .vt-sk-zone { width: 120px; height: 12px; border-radius: 6px; margin: 8px 0 0; background: #ECE4D4; }
  .vt-sk-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 24px; }
  .vt-sk-tile {
    border: 1px solid #EDE4D3; border-radius: 18px; background: #FFFFFF;
    box-shadow: 0 1px 2px rgba(28, 22, 15, 0.04); overflow: hidden;
  }
  .vt-sk-art { height: 132px; display: flex; }
  .vt-sk-body { padding: 10px 12px 12px; }
  .vt-sk-line1 { width: 148px; height: 12px; border-radius: 6px; background: #ECE4D4; }
  .vt-sk-line2 { width: 95px; height: 14px; border-radius: 6px; background: #ECE4D4; margin-top: 8px; }
  .vt-sk-note { margin-top: 16px; text-align: center; font-size: 11.5px; color: #8A7D6B; }
  @media (prefers-reduced-motion: no-preference) {
    .vt-shim { animation: vtShim 1.15s linear infinite; }
    @keyframes vtShim { from { background-position: -320px 0; } to { background-position: 320px 0; } }
    .vt-screen { animation: vtIn .32s cubic-bezier(.2,.8,.2,1); }
    @keyframes vtIn { from { opacity: 0; transform: translateY(10px); } }
  }

  /* C-VIT9 — états pleine page. */
  .vt-state {
    padding: 84px 10px 0;
    display: flex; flex-direction: column; align-items: center; text-align: center;
  }
  .vt-picto {
    width: 64px; height: 64px; border-radius: 20px; border: 2px solid #1C1710;
    display: flex; align-items: center; justify-content: center;
  }
  .vt-state h3 {
    display: block; gap: normal; /* the shell styles h3 as flex+gap globally */
    margin-top: 18px;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 24px; font-weight: 800; letter-spacing: -0.48px; line-height: 27.6px;
  }
  .vt-state p {
    margin-top: 8px; max-width: 300px;
    font-size: 13.5px; font-weight: 400; line-height: 21.6px; color: #4A3F33;
  }
  .vt-ghostbtn {
    margin-top: 18px; height: 48px; padding: 0 26px;
    display: flex; align-items: center; justify-content: center;
    background: #FFFFFF; border: 1px solid #E5DCC9; border-radius: 14px;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 14.5px; font-weight: 700; color: #1C1710;
    cursor: pointer;
  }
  /* VITRINE-VRAIE-1 — the one primary act of an article card (ink, like the liste CTA). */
  .vt-primbtn {
    margin-top: 18px; min-height: 48px; padding: 0 26px;
    display: flex; align-items: center; justify-content: center;
    background: #1C1710; color: #FFF8EE; border-radius: 14px;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 14.5px; font-weight: 700;
    cursor: pointer;
  }
  .vt-primbtn + .vt-ghostbtn { margin-top: 10px; }
  /* VITRINE-VRAIE-1 — some articles not shown just now: said, with « Réessayer ». */
  .vt-incomplet {
    margin-top: 14px; border-radius: 14px;
    background: #FCF9F2; border: 1px dashed #DDD2BC;
    padding: 10px 12px 10px 14px;
    display: flex; align-items: center; gap: 12px;
    font-size: 12.5px; line-height: 1.5; color: #4A3F33;
  }
  .vt-incomplet .vt-ghostbtn { margin-top: 0; height: 44px; padding: 0 16px; flex: none; }

  /* V6 — la carte vide (dashed). */
  .vt-empty {
    margin-top: 24px; border-radius: 20px;
    background: #FCF9F2; border: 1px dashed #DDD2BC;
    padding: 30px 22px;
    display: flex; flex-direction: column; align-items: center; text-align: center;
  }
  .vt-empty-titre {
    margin-top: 12px;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 18px; font-weight: 800;
  }
  .vt-empty-corps { margin-top: 6px; max-width: 270px; font-size: 13px; line-height: 20.8px; color: #6F6355; }

  /* REDESIGN-R4 B03 — her three compact actions under the header: one
     outlined chip each, the icon (and its count on a small disc) above the
     word, so « Coups de cœur » keeps one line on a 360px phone. Labels still
     wrap rather than cut (long French on a 320px phone). */
  .vt-actions { display: flex; gap: 8px; margin-top: 14px; }
  .vt-action {
    box-sizing: border-box; flex: 1 1 0; min-width: 0; min-height: 48px; padding: 7px 6px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
    background: #FFFFFF; border: 1px solid #E5DCC9; border-radius: 14px;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 12.5px; font-weight: 700; line-height: 1.15; color: #1C1710;
    text-align: center; cursor: pointer;
  }
  .vt-action-haut { display: inline-flex; align-items: center; gap: 5px; }
  .vt-action:active { transform: scale(.97); }
  .vt-action-haut > svg { flex: none; color: var(--vt-accent); }
  .vt-action-pastille {
    flex: none; width: 24px; height: 24px; border-radius: 99px;
    display: inline-flex; align-items: center; justify-content: center;
    background: var(--vt-deep); color: var(--vt-on); font-size: 12px; font-weight: 800;
  }
  .vt-action-n {
    flex: none; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 99px;
    display: inline-flex; align-items: center; justify-content: center;
    background: var(--vt-deep); color: var(--vt-on); font-size: 11.5px; font-weight: 800;
  }
  /* Words for a screen reader only (her name on « Mon compte », a count's « articles »). */
  .vt-sr {
    position: absolute; width: 1px; height: 1px; overflow: hidden;
    clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap;
  }
  .vt-state .vt-actions { width: 100%; max-width: 300px; }

  /* REDESIGN-R4 B13/B14 — her coups de cœur and her panier: a page laid OVER
     the boutique (her place in it stays underneath), in the boutique's own
     white and accents. Under the toast (10), so « Retiré » still shows. */
  .vt-couche {
    position: fixed; inset: 0; z-index: 9; overflow-y: auto; overscroll-behavior: contain;
    background: #FFFFFF; outline: none;
    padding: max(8px, env(safe-area-inset-top)) 20px max(28px, env(safe-area-inset-bottom));
  }
  .vt-couche > * { max-width: 480px; margin-left: auto; margin-right: auto; }
  .vt-couche-tete { display: flex; align-items: center; min-height: 52px; }
  .vt-couche-retour {
    min-height: 48px; padding: 0 14px 0 6px;
    display: inline-flex; align-items: center; gap: 6px;
    border-radius: 14px; font-size: 14.5px; font-weight: 700; color: #1C1710; cursor: pointer;
  }
  .vt-couche-titre {
    display: block; margin-top: 6px; outline: none;
    font-family: 'Bricolage Grotesque', sans-serif;
    font-size: 26px; font-weight: 800; letter-spacing: -0.5px; line-height: 1.15; color: #1C1710;
  }
  .vt-couche-alerte {
    margin-top: 16px; padding: 12px 14px; border-radius: 14px;
    background: #FFF4E5; border: 1px solid #F1D7B0;
    display: flex; flex-direction: column; gap: 4px;
    font-size: 13.5px; line-height: 1.45; color: #6B3E0A;
  }
  .vt-couche-alerte strong { font-weight: 800; }
  .vt-couche-liste { list-style: none; padding: 0; margin-top: 16px; display: flex; flex-direction: column; gap: 10px; }
  .vt-ligne {
    display: flex; align-items: stretch; overflow: hidden;
    background: #FFFFFF; border: 1px solid #EFE7D8; border-radius: 16px;
  }
  .vt-ligne-vis {
    flex: 1; min-width: 0; padding: 10px;
    display: flex; align-items: center; gap: 12px; text-align: left; cursor: pointer;
  }
  .vt-ligne-fermee .vt-ligne-vis { cursor: default; }
  /* the parent clips (the grid's no-fixed-art-height law, as .vt-pan-art). */
  .vt-ligne-art { flex: none; width: 64px; height: 64px; border-radius: 12px; overflow: hidden; }
  /* at 64px the tile's words do not fit: the row's own line says « Épuisé ». */
  .vt-ligne-art .vt-sansphoto-caps, .vt-ligne-art .vt-tampon { display: none; }
  .vt-ligne-mots { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .vt-ligne-nom { font-size: 14.5px; font-weight: 700; line-height: 1.3; color: #1C1710; }
  .vt-ligne-prix { font-size: 13.5px; font-weight: 700; color: #1C1710; }
  .vt-ligne-etat { font-size: 12.5px; font-weight: 600; color: #2F6B4F; }
  .vt-ligne-etat-epuise { color: #9A4A12; }
  .vt-ligne-etat[data-etat="commande"] { color: #6F6355; }
  .vt-ligne-retirer {
    flex: none; width: 48px; min-height: 48px; border-left: 1px solid #EFE7D8;
    display: flex; align-items: center; justify-content: center; color: #6F6355; cursor: pointer;
  }
  .vt-ligne-coeur { color: #B4544B; }
  .vt-ligne-coeur svg path { fill: currentColor; }
  .vt-ligne-absente {
    align-items: center; gap: 12px; padding: 10px 10px 10px 14px;
    background: #FCF9F2; border-style: dashed;
    font-size: 13.5px; line-height: 1.45; color: #4A3F33;
  }
  .vt-ligne-absente-mots { flex: 1; }
  .vt-couche .vt-ligne-absente-retirer { margin-top: 0; height: 48px; padding: 0 16px; flex: none; }
  .vt-couche-corps { margin-top: 12px; font-size: 14.5px; line-height: 1.5; color: #4A3F33; }
  .vt-couche-note { margin-top: 14px; font-size: 13px; line-height: 1.5; color: #6F6355; }
  .vt-couche .vt-primbtn, .vt-couche .vt-couche-second { box-sizing: border-box; width: 100%; }
  .vt-couche .vt-primbtn { margin-top: 20px; }
  .vt-couche .vt-couche-second { margin-top: 10px; }

  /* C-TOAST — toast encre (Boutik+ §2). */
  .vt-toast {
    position: fixed; left: 50%; bottom: 34px; transform: translateX(-50%);
    background: #1C1710; color: #F6F0E4;
    font-size: 12.5px; font-weight: 400;
    padding: 11px 16px; border-radius: 12px;
    display: flex; align-items: center; gap: 8px;
    white-space: nowrap; z-index: 10;
  }
  .vt-toast svg { color: #8FD4B4; }
  @media (prefers-reduced-motion: no-preference) {
    .vt-toast { animation: vtToast 2.8s forwards; }
    @keyframes vtToast {
      0% { opacity: 0; transform: translate(-50%, 14px); }
      8%, 88% { opacity: 1; transform: translate(-50%, 0); }
      100% { opacity: 0; transform: translate(-50%, -6px); }
    }
  }
`;
