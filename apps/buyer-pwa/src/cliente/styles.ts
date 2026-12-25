/**
 * PWA CLIENTE — the stylesheet (HANDOFF Indigo §1 tokens · §2 components ·
 * §4 anatomies · §5 motion), pixel-for-pixel to "docs/PWA Cliente -
 * Redesign.dc.html". Every hex/px/radius/shadow is the pixel source's exact
 * byte. θ-parametric properties (§1.2 « qui consomme θ » — 47 accent sites)
 * read the "--vt-*" custom properties "applyTheme" sets on the container, so
 * the four habillages drive the whole flow the way the vitrine does — one
 * property flip, repaint, no reflow. Indigo is the themeless fallback (flow.ts).
 *
 * The « Jamais θ » set (§1.2) is authored in literal values so a theme change
 * can never touch it: the recording dot #E4572E, the épuisé band #9A8465→
 * #6F5E45 (fg follows θ.on by construction — §8.3), sable, gold #C89A3F, the
 * semantic statuses, the ink voice bar, the door checks #0B5B47, the ink
 * offline banner — and EVERYTHING danger: the problème/signalement surfaces
 * keep #F8E1DE / #7E1A15 / #8C1D18 / #C4574B / #D9A49C under every habillage
 * (gate-locked by the e2e; never ghost, never themed).
 *
 * θ.on at alpha uses "color-mix" (the vitrine/achat precedent — "--vt-on" is a
 * hex); θ shadows use "rgba(var(--vt-sh), a)" ("--vt-sh" is the rgb triplet).
 */

export const CLIENTE_STYLES = `
  .cl-root {
    --cld: 'Bricolage Grotesque', sans-serif;
    --clt: 'Instrument Sans', system-ui, sans-serif;
    position: relative;
    background: #F4EFE6; color: #1C1710;
    font-family: var(--clt); min-height: 100vh;
    display: flex; flex-direction: column;
    -webkit-font-smoothing: antialiased;
    /* SCREEN-FIT (founder, 2026-07-22): the flow OWNS the viewport — full
       width on every phone; on wider screens a phone-shaped column centered
       on the pixel's desk background (the out-of-frame #EDE6D8). */
    width: 100%; max-width: 430px; margin: 0 auto;
    /* SCALE-UP ×1.15 (founder, 2026-07-22 — « still small »): a UNIFORM zoom
       of the whole flow — type, spacing, icons, photo, touch targets scale
       together, layout reflows (unlike transform), text stays crisp. The
       pixel handoff's px values remain the anatomy; this is the founder's
       global magnification on top. */
    zoom: 1.15;
  }
  /* Kill the legacy Grand Teint main{padding:16px} box around the flow — it
     shrank every screen ~32px below design (founder: « everything is looking
     small »). And the legacy « main > div » display:grid rule turned the
     stage into a grid whose auto track floors at content min-content — THE
     360px-overflow root cause: the track grew to 386px and every screen
     stretched with it. The flow's own §1.4 paddings are the only chrome. */
  main.cl-root { padding: 0; }
  main.cl-root > div { display: block; }
  /* The desk behind the column on wide screens (pixel out-of-frame bg). */
  body:has(.cl-root) { background: #EDE6D8; }
  .cl-root * { box-sizing: border-box; margin: 0; }
  /* color:inherit — iOS Safari paints unstyled <button> text in its own
     BLUE; the C4/C5 card titles and amounts must be the design INK
     (founder screenshot, 2026-07-22). :where() keeps specificity at 0,0,1
     so every explicitly-colored button (danger .cl-c7-report, .cl-door-bad)
     still wins with its single class. */
  .cl-root button { font: inherit; cursor: pointer; }
  :where(.cl-root) button { color: inherit; }
  .cl-root a { color: var(--vt-accent); text-decoration: none; }
  .cl-root a:hover { color: var(--vt-deep); text-decoration: underline; }

  /* Chrome — liseré tissé 6 partout (§1.4). The pixel's « zone 54 » models
     the PHONE STATUS BAR, which the frame provided in the prototype and the
     OS provides on a real device — so here it is the safe-area inset (0 in a
     browser tab, the real notch inset installed/standalone). 54px of dead
     paper at the top was screen the buyer paid for (founder, 2026-07-22). */
  .cl-status { height: env(safe-area-inset-top, 0px); flex: none; }
  .cl-lisere {
    height: 6px; flex: none;
    background: repeating-linear-gradient(90deg,
      var(--vt-accent) 0 18px, #F4EFE6 18px 24px, #C89A3F 24px 32px, #F4EFE6 32px 38px);
    transition: background .3s;
  }
  /* Bandeau hors-ligne global — bande encre, sous le liseré (Jamais θ). */
  .cl-offline {
    flex: none; display: flex; align-items: center; justify-content: center; gap: 8px;
    background: #1C1710; color: #F6F0E4; padding: 9px 16px;
    font-size: 12px; font-weight: 600;
  }
  /* min-width:0 — a column-flex item's stretched width is floored at its
     content min-content (Blink); without this the STAGE itself grew past the
     viewport on 360px phones and every screen stretched with it. */
  .cl-stage { flex: 1; position: relative; min-width: 0; }
  /* CONFIANCE-LISIBLE-1 (F-57) — the stage takes focus on a NEW screen so the
     screen is announced; a ring around the whole stage would be noise. */
  .cl-stage:focus { outline: none; }
  /* R4 sizes (200 % text) — every screen is the « cl-ecran » container: the
     big-text rules at the end of this sheet read how many letters wide it is.
     Its overlays (sheets, map face, gallery, toasts) are siblings of the
     stage, never children, so the containment pins nothing that is fixed. */
  .cl-screen { padding: 16px 20px 46px; container: cl-ecran / inline-size; }
  @media (prefers-reduced-motion: no-preference) {
    .cl-screen { animation: clIn .32s cubic-bezier(.2,.8,.2,1); }
  }

  /* ══ SKELETON (état loading — mêmes dimensions que le contenu) ══ */
  .cl-skel { padding: 18px 20px; display: flex; flex-direction: column; gap: 14px; }
  .cl-skel > div {
    border-radius: 12px;
    background: linear-gradient(90deg, #ECE4D4 25%, #F6F1E7 50%, #ECE4D4 75%);
    background-size: 640px 100%;
  }
  @media (prefers-reduced-motion: no-preference) { .cl-skel > div { animation: clShimmer 1.2s linear infinite; } }
  .cl-skel-mot { font-size: 14px; line-height: 1.5; color: #6F6355; }
  .cl-skel-title { height: 18px; width: 170px; border-radius: 9px; }
  .cl-skel-carte { height: 96px; border-radius: 18px; }
  .cl-skel-cta { height: 54px; border-radius: 16px; }

  /* ══ C1 — en-tête boutique ══ */
  .cl-head { display: flex; align-items: center; gap: 12px; }
  .cl-avatar {
    width: 40px; height: 40px; border-radius: 14px; flex: none;
    background: var(--vt-accent); color: var(--vt-on);
    display: flex; align-items: center; justify-content: center;
    font-family: var(--cld); font-weight: 800; font-size: 15px;
    transition: background .3s;
  }
  .cl-idcol { flex: 1; min-width: 0; }
  /* R4 sizes: her name and « Vendeuse vérifiée » wrap, never end in « … ».
     On every phone up to 430 px the row cut the trust words to « Ven… » (and
     to nothing at 320); a long name lost its end. A wrapped line costs a few
     pixels; a cut one loses the meaning. */
  .cl-shopname { font-family: var(--cld); font-weight: 800; font-size: 17px; letter-spacing: -.01em; overflow-wrap: anywhere; }
  /* No overflow:hidden on the row (verifier, CONFIANCE-LISIBLE-1): it clipped « Voir »'s
     44px hit box to the 12px line, so the thumb still met 15px. « Voir la boutique »
     drops under « Vendeuse vérifiée » when both do not fit; the gap, not a dot,
     separates them, so no line ever ends on a dangling « · ». */
  .cl-verirow { font-size: 12px; color: #6F6355; display: flex; flex-wrap: wrap; align-items: center; column-gap: 12px; row-gap: 2px; white-space: nowrap; min-width: 0; }
  /* Under very large text the words themselves may wrap rather than run under the shield. */
  .cl-veri { display: inline-flex; align-items: center; gap: 5px; flex: 0 1 auto; min-width: 0; }
  .cl-veri-txt { white-space: normal; min-width: 0; }
  /* R4 sizes: once « Voir la boutique » drops to its own line, the lower edge
     of its 44px hit area reaches past the header, under the photo's top. It
     stays on top there, so the thumb still meets it at its bottom edge. */
  .cl-voir { flex: none; position: relative; z-index: 1; }
  .cl-veri-check { color: var(--vt-accent); display: inline-flex; flex: none; }
  /* CONFIANCE-LISIBLE-1 (AUDIT-SHOP-2 F-56) — every control on the buyer flow
     is a ≥ 44px target. « Voir » keeps its 12px face inside the identity row:
     the hit area grows through padding and the layout stays through the
     negative margin. The discs, chips and the stop button simply grow to 44. */
  .cl-voir { color: var(--vt-accent); font-weight: 700; cursor: pointer; border: none; background: transparent; padding: 16px 8px; margin: -16px -8px; min-height: 44px; min-width: 44px; font-size: 12px; }
  .cl-shield {
    width: 44px; height: 44px; border-radius: 99px; flex: none;
    border: 1px solid #E5DCC9; background: #FFFFFF;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 1px 2px rgba(28,22,15,.05); color: var(--vt-accent);
    transition: transform .15s;
  }
  .cl-shield:active { transform: scale(.92); }
  .cl-round-btn {
    width: 44px; height: 44px; border-radius: 99px; flex: none;
    border: 1px solid #E5DCC9; background: #FFFFFF; color: #1C1710;
    display: flex; align-items: center; justify-content: center;
    transition: transform .15s;
  }
  .cl-round-btn:active { transform: scale(.92); }

  /* ══ C1 — photo sable + ticks encre ══ */
  /* REAL-PRODUCT-RENDER-1 — la PHOTO réelle remplit le cadre ; sans photo, le
     même tissage ornemental que les tuiles, dérivé de l'habillage. */
  /* CADRE-C1 (founder order 2026-08-03: « the square frame there on that screen
     is cropping part of images, drop the square rule on that screen as well »).

     The media is now IN FLOW and sets the frame's height from its own real
     proportions — "position: absolute; inset: 0" inside a fixed 238px box is
     exactly what beheaded his portrait photographs. Bounded so one panorama
     cannot make a sliver and one full-length shot cannot fill the screen; inside
     those bounds nothing is trimmed at all, which is the point of the order.

     "z-index: 1" IS LOAD-BEARING. ".cl-photo-caps" is an in-flow flex child that
     the absolutely-positioned media used to paint over — that is why « PHOTO
     RÉELLE DE L'ARTICLE » is not visible on a card that has a photo. Now that the
     media is in flow, the caption is pushed OUT of flow (below) and the media
     is lifted above it, so the frame looks exactly as it did. Without this the
     caption would suddenly appear across his product photo. */
  .cl-photo-img {
    position: relative; z-index: 1;
    width: 100%; height: auto; min-height: 200px; max-height: 70vh;
    object-fit: cover; display: block;
  }
  /* …and the caption goes under the media rather than beneath it in flow. */
  .cl-photo[data-role="photo-reelle"] .cl-photo-caps { position: absolute; z-index: 0; }
  /* The overlays must clear the lifted media: ticks, count and the épuisé veil
     all sat above it purely by DOM order before, which "z-index: 1" broke. */
  .cl-photo .cl-tick, .cl-photo-count, .cl-photo-veil { z-index: 2; }
  .cl-photo-sansphoto { background: var(--vt-soft, #F1E7D3); }
  .cl-weave {
    position: absolute; inset: 0; width: 100%; height: 100%;
    background-image:
      repeating-linear-gradient(135deg,
        color-mix(in srgb, var(--vt-accent, #C2571B) 14%, transparent) 0px,
        color-mix(in srgb, var(--vt-accent, #C2571B) 14%, transparent) 9px,
        rgba(0,0,0,0) 9px, rgba(0,0,0,0) 22px),
      repeating-linear-gradient(45deg,
        color-mix(in srgb, var(--vt-accent, #C2571B) 9%, transparent) 0px,
        color-mix(in srgb, var(--vt-accent, #C2571B) 9%, transparent) 9px,
        rgba(0,0,0,0) 9px, rgba(0,0,0,0) 22px);
  }
  .cl-photo-sansphoto .cl-photo-caps { position: relative; }
  /* CADRE-C1 — "height: 238px" REMOVED. It cropped every photograph that was
     not that shape, which is precisely the founder's report. The frame now
     takes the media's height; "min-height" keeps the SANS-PHOTO state (which
     has no media to measure) at exactly the box it always had. */
  .cl-photo {
    margin-top: 14px; position: relative; min-height: 238px; border-radius: 22px; overflow: hidden;
    background: #F1E7D3; border: 1px solid #EDE4D3;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px;
    box-shadow: 0 16px 36px -18px rgba(28,22,15,.3);
  }
  .cl-tick { position: absolute; width: 14px; height: 14px; }
  .cl-tick-tl { top: 14px; left: 14px; border-top: 2px solid rgba(28,22,15,.4); border-left: 2px solid rgba(28,22,15,.4); }
  .cl-tick-tr { top: 14px; right: 14px; border-top: 2px solid rgba(28,22,15,.4); border-right: 2px solid rgba(28,22,15,.4); }
  .cl-tick-bl { bottom: 14px; left: 14px; border-bottom: 2px solid rgba(28,22,15,.4); border-left: 2px solid rgba(28,22,15,.4); }
  .cl-tick-br { bottom: 14px; right: 14px; border-bottom: 2px solid rgba(28,22,15,.4); border-right: 2px solid rgba(28,22,15,.4); }
  .cl-photo-glyph { color: #1C1710; display: flex; filter: drop-shadow(0 6px 12px rgba(0,0,0,.18)); }
  .cl-photo-glyph svg { width: 64px; height: 64px; }
  .cl-photo-caps { font-size: 10.5px; font-weight: 700; letter-spacing: .16em; color: #8D7C64; }
  .cl-photo-veil { position: absolute; inset: 0; background: rgba(244,239,230,.78); display: flex; align-items: center; justify-content: center; }
  .cl-epuise-stamp { border: 2px solid #1C1710; background: #FFFFFF; border-radius: 12px; padding: 9px 18px; font-family: var(--cld); font-weight: 800; font-size: 14px; letter-spacing: .2em; }
  /* Laptop (pack ch. 3: « product detail image/content split », a 960 px work
     area): the photo bounded on the left, the price, her note and « Commander »
     beside it — never a phone column on a wide desk. 835 × the flow's 1.15
     zoom = 960. Forms keep their narrow column. */
  @media (min-width: 1024px) {
    .cl-root:has(> .cl-stage > .cl-screen[data-screen="C1"]:not([data-panier])) { max-width: 835px; }
    .cl-screen[data-screen="C1"]:not([data-panier]) { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); column-gap: 28px; align-items: start; }
    .cl-screen[data-screen="C1"] > .cl-head { grid-column: 1 / -1; }
    .cl-c1-media { position: sticky; top: 16px; }
  }
  .cl-caption-row { margin-top: 9px; display: flex; justify-content: space-between; gap: 10px; font-size: 12px; color: #6F6355; }
  /* VENDU-PAR (founder, 2026-08-14): the WHOLE boutique name displays, so it
   * must be allowed to wrap — nowrap on a long name clipped it at the card. */
  .cl-vendu { font-weight: 700; color: #1C1710; text-align: right; }
  .cl-prodtitle { margin: 14px 0 0; font-family: var(--cld); font-weight: 800; font-size: 26px; line-height: 1.1; letter-spacing: -.02em; color: inherit; text-transform: none; }
  .cl-chiprow { margin-top: 8px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .cl-variant { font-size: 11px; font-weight: 700; padding: 5px 11px; border-radius: 99px; white-space: nowrap; border: 1.5px solid #1C1710; }
  /* QUARTIER-SEUL-1 — a long area goes on two lines; on one it pushed the page sideways. */
  .cl-prod-zone { font-size: 12.5px; color: #6F6355; }

  /* ══ C-VOIX — lecteur note vocale (§2) ══ */
  .cl-voix { margin-top: 14px; display: flex; align-items: center; gap: 12px; background: #FFFFFF; border: 1px solid #EDE4D3; border-radius: 18px; padding: 11px 14px; box-shadow: 0 1px 2px rgba(28,22,15,.04); }
  .cl-voix-play {
    width: 48px; height: 48px; border-radius: 99px; border: none; flex: none;
    background: var(--vt-accent); color: var(--vt-on);
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 10px 22px -10px rgba(var(--vt-sh),.55);
    transition: transform .15s, background .3s;
  }
  .cl-voix-play:active { transform: scale(.92); }
  .cl-voix-col { flex: 1; min-width: 0; }
  .cl-voix-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .cl-voix-title { font-size: 13px; font-weight: 700; }
  .cl-voix-dur { font-size: 10.5px; font-weight: 700; font-feature-settings: 'tnum'; color: #6F6355; background: #EFE8DA; border-radius: 99px; padding: 3px 8px; white-space: nowrap; }
  .cl-wave { display: flex; align-items: flex-end; gap: 2px; height: 22px; margin-top: 7px; }
  .cl-wavebar { width: 3px; border-radius: 99px; background: var(--vt-accent); transition: background .3s; }

  /* ══ C-PB — bande prix signature (§2) ══ */
  .cl-pb {
    margin-top: 14px; border-radius: 22px; overflow: hidden; position: relative;
    background: linear-gradient(140deg, var(--vt-accent), var(--vt-deep)); color: var(--vt-on);
    box-shadow: 0 16px 36px -14px rgba(var(--vt-sh),.5);
    transition: background .3s;
  }
  .cl-pb-fil { height: 3px; background: repeating-linear-gradient(90deg, #C89A3F 0 10px, color-mix(in srgb, var(--vt-on) 32%, transparent) 10px 14px); }
  .cl-pb-tex { position: absolute; inset: 0; background: repeating-linear-gradient(135deg, rgba(255,255,255,.05) 0 12px, transparent 12px 30px); pointer-events: none; }
  .cl-pb-inner { padding: 15px 18px 14px; position: relative; }
  .cl-pb-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .cl-pb-overline { font-size: 10.5px; font-weight: 700; letter-spacing: .14em; opacity: .85; }
  .cl-pb-pill { display: inline-flex; align-items: center; gap: 5px; border: 1px solid color-mix(in srgb, var(--vt-on) 40%, transparent); border-radius: 99px; padding: 4px 9px; font-size: 9.5px; font-weight: 700; letter-spacing: .12em; white-space: nowrap; }
  .cl-pb-amount { display: flex; align-items: baseline; margin-top: 6px; }
  /* R4 sizes: 40 px on every phone at its normal size (20 % of the narrowest
     screen is wider than that); under very large text the figure shrinks with
     the screen instead of being cut by the band's rounded edge. */
  .cl-pb-hero { font-family: var(--cld); font-weight: 800; font-size: 40px; font-size: min(40px, 20cqi); line-height: 1; letter-spacing: -.02em; font-feature-settings: 'tnum'; white-space: nowrap; }
  .cl-pb-suffix { font-family: var(--cld); font-weight: 700; font-size: 16px; }
  .cl-pb-foot { margin-top: 11px; padding-top: 10px; border-top: 1px solid color-mix(in srgb, var(--vt-on) 22%, transparent); font-size: 11px; line-height: 1.5; opacity: .85; }
  /* Épuisée — fond neutre (Jamais θ) ; fg suit θ.on par construction (§8.3). */
  .cl-pb-epuise { background: linear-gradient(140deg, #9A8465, #6F5E45); box-shadow: 0 16px 36px -14px rgba(28,22,15,.35); }
  .cl-pb-epuise .cl-pb-fil { background: repeating-linear-gradient(90deg, color-mix(in srgb, var(--vt-on) 40%, transparent) 0 10px, color-mix(in srgb, var(--vt-on) 15%, transparent) 10px 14px); }
  .cl-pb-epuise .cl-pb-amount { opacity: .85; }
  .cl-pb-epuise .cl-pb-hero { text-decoration: line-through; text-decoration-thickness: 3px; text-decoration-color: color-mix(in srgb, var(--vt-on) 55%, transparent); }

  /* ══ C1 — carte confiance ══ */
  .cl-trust { margin-top: 12px; border-radius: 20px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); overflow: hidden; }
  .cl-trust-row { display: flex; align-items: center; gap: 11px; min-height: 46px; padding: 0 16px; border-bottom: 1px solid #F3EDDE; }
  .cl-trust-row:last-child { border-bottom: none; }
  .cl-trust-ic { color: #1C1710; display: inline-flex; flex: none; }
  .cl-trust-txt { flex: 1; font-size: 13.5px; font-weight: 600; }
  .cl-trust-link { display: flex; align-items: center; gap: 11px; min-height: 46px; padding: 0 16px; width: 100%; border: none; background: transparent; text-align: left; }
  .cl-trust-link:active { background: #FBF6EB; }
  .cl-trust-link .cl-trust-ic, .cl-trust-link .cl-trust-chev { color: var(--vt-accent); display: inline-flex; flex: none; }
  .cl-trust-link-txt { flex: 1; font-size: 13.5px; font-weight: 700; color: var(--vt-accent); }
  .cl-epuise-card { margin-top: 12px; padding: 13px 15px; border-radius: 16px; background: #F1E7D3; color: #4A3F33; font-size: 12.5px; line-height: 1.55; }
  /* AUDIT-4 A-03 — the price moved since her page: the same calm card, said before she pays. */
  .cl-prix-change { margin-top: 12px; padding: 13px 15px; border-radius: 16px; background: #F1E7D3; color: #4A3F33; font-size: 13px; line-height: 1.55; }
  /* CONTACT-WHATSAPP-1 — the whisper row to the seller: same anatomy as the
     trust card above it (Commander stays the ONE primary action). An anchor,
     not a button — the OS opens WhatsApp, no JS in between. */
  .cl-wa { margin-top: 12px; display: flex; align-items: center; gap: 11px; min-height: 48px; padding: 0 16px; border-radius: 20px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); text-decoration: none; color: inherit; }
  .cl-wa:active { background: #FBF6EB; }
  .cl-wa-ic { color: var(--vt-accent); display: inline-flex; flex: none; }
  .cl-wa-txt { flex: 1; font-size: 13.5px; font-weight: 700; color: var(--vt-accent); }
  .cl-wa-sub { display: block; font-size: 11.5px; font-weight: 500; color: #6F6355; margin-top: 1px; }
  .cl-wa-chev { color: var(--vt-accent); display: inline-flex; flex: none; }

  /* ══ CHECKOUT-POLI-1 — l'habillage des trois écrans d'étape (C3 · C4 · C5),
     founder-approved canvas 2026-09-02. The colours are the family's own:
     θ (--vt-*) stays the action/choice; ok green #DFEEE3/#14603A = confirmed;
     Séra amber (seraColour #D9A441/#8F6812/#B98A1F/#241A05, tint #FBF3DF,
     warn #F6E9C8/#5F4403) = the course and the rider; terracotta (pwaColour
     #F7E7D8/#C2571B/#7A340E) = what happens at her door; gold #E0A11B/#C89A3F
     = the recommendation. All Jamais θ by the same rule as the semantic set. */
  .cl-etape { background: radial-gradient(140% 36% at 100% 0%, var(--vt-soft) 0%, transparent 60%); }
  .cl-etape-sera { background: radial-gradient(140% 36% at 100% 0%, #FBF3DF 0%, transparent 60%); }
  .cl-rail { margin-top: 14px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
  .cl-rail-seg { height: 4px; border-radius: 99px; background: #E5DCC9; }
  .cl-rail-on { background: var(--vt-accent); transition: background .3s; }
  .cl-rail-done { background: #14603A; }
  .cl-rail-lab { margin-top: 6px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; font-size: 10px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #8A7D6B; }
  .cl-rail-lab .cl-rail-ici { color: var(--vt-deep); }
  .cl-rail-lab .cl-rail-fait { color: #14603A; }

  /* ══ CTA ══ */
  /* THE display: block BELOW IS LOAD-BEARING, not tidying (round 5, verifier).
     A button's UA display is inline-block, and the C5 orphan sweep enumerates
     text blocks by COMPUTED DISPLAY — so the CTA, the one element on the money
     screen that both carries an amount and IS the screen's single primary
     action, could not enter the swept set at all. At a large basket its label
     wraps, and it was measured BELOW the bar every other sentence on that screen
     is held to, with no gate able to see it. That is the third accidental
     narrowing of this sweep: by selector (round 2), by state (round 4), by
     computed display (here). The button lays out identically — full width, its
     own line, contents still centred — and the e2e now asserts it was swept. */
  .cl-cta {
    display: block;
    margin-top: 14px; width: 100%; min-height: 56px; padding-top: 8px; padding-bottom: 8px; border-radius: 16px; border: none;
    /* CHECKOUT-POLI-1 — a breath of light at the top of the button; still θ,
       so every habillage keeps its own primary. The COLOR stays on
       background-color (the habillage e2e reads it there); the gradient rides
       background-image on top. cl-cta-off's shorthand resets both. */
    background-color: var(--vt-accent);
    background-image: linear-gradient(180deg, color-mix(in srgb, var(--vt-accent) 86%, #FFFFFF) 0%, var(--vt-accent) 62%);
    color: var(--vt-on);
    font-family: var(--cld); font-weight: 700; font-size: 16px;
    font-feature-settings: 'tnum';
    box-shadow: 0 12px 26px -10px rgba(var(--vt-sh),.5);
    transition: transform .15s, background .2s;
  }
  .cl-cta:active { transform: scale(.98); }
  .cl-cta-c1 { font-size: 16.5px; }
  .cl-cta-off { background: #DDD5C3; color: #8A7D6B; box-shadow: none; cursor: default; }
  /* REDESIGN-R4 B11 — the épuisé page's quiet second act, full width under her boutique. */
  .cl-c1-actualiser { display: block; width: 100%; min-height: 48px; }
  .cl-footnote { margin-top: 10px; text-align: center; font-size: 11.5px; color: #6F6355; }

  /* ══ C-STEP — en-tête d'étape ══ */
  .cl-stephead { display: flex; align-items: center; gap: 10px; }
  .cl-steptitle { flex: 1; margin: 0; font-family: var(--cld); font-weight: 800; font-size: 20px; letter-spacing: -.02em; color: inherit; text-transform: none; }
  .cl-intro { margin-top: 10px; font-size: 13.5px; line-height: 1.55; color: #4A3F33; }
  .cl-overline { margin-top: 18px; font-size: 11px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #6F6355; }

  /* ══ C3 — zones · repère · voix ══ */
  .cl-chips { margin-top: 9px; display: flex; flex-wrap: wrap; gap: 8px; }
  .cl-chip {
    display: inline-flex; align-items: center; height: 44px; padding: 0 15px; border-radius: 99px; white-space: nowrap;
    border: 1.5px solid #E5DCC9; background: #FFFFFF; color: #1C1710;
    font-size: 13.5px; font-weight: 600;
    transition: transform .15s, background .2s;
  }
  .cl-chip:active { transform: scale(.95); }
  /* QUARTIERS-OUAGA-1 — 77 official quartiers need a bounded, scrollable
     cloud under the filter field: complete without burying the screen. */
  .cl-chips-quartiers {
    max-height: 176px; overflow-y: auto; -webkit-overflow-scrolling: touch;
    padding: 2px 2px 6px; align-content: flex-start;
  }
  .cl-chip-libre { border-style: dashed; }
  .cl-chip-on { border-color: var(--vt-accent); background: var(--vt-soft); color: var(--vt-deep); }
  .cl-field {
    margin-top: 8px; width: 100%; font: inherit; font-size: 15.5px; padding: 15px;
    border-radius: 14px; border: 1.5px solid #E5DCC9; background: #FFFFFF; color: #1C1710; outline: none;
  }
  .cl-field:focus { border-color: var(--vt-accent); box-shadow: 0 0 0 3px rgba(var(--vt-sh),.12); }
  /* REDESIGN-R4 B29 — permanent labels over the fields, a helper line under
     each (the pack's anatomy); the quartier field is a button that opens its
     sheet, drawn as a field so it reads as « fill me in ». */
  .cl-champ-label { display: block; margin-top: 18px; font-size: 13.5px; font-weight: 700; color: #1C1710; }
  .cl-champ-label + .cl-field, .cl-champ-label + .cl-zone-choisie { margin-top: 8px; }
  .cl-champ-aide { margin-top: 6px; font-size: 12px; line-height: 1.45; color: #6F6355; }
  .cl-champ-erreur { margin-top: 6px; font-size: 13px; font-weight: 700; line-height: 1.45; color: #7E1A15; }
  .cl-field[aria-invalid="true"] { border-color: #7E1A15; }
  .cl-field-choix { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 56px; text-align: left; color: #6F6355; }
  .cl-field-choix-txt { flex: 1; min-width: 0; }
  .cl-voix-gardee {
    margin-top: 9px; display: flex; align-items: center; gap: 12px;
    min-height: 60px; padding: 10px 14px; border-radius: 18px; background: #FFFFFF;
    border: 1px solid #EDE4D3; box-shadow: 0 1px 2px rgba(28,22,15,.04);
  }
  .cl-voix-gardee-duree { font-feature-settings: 'tnum'; font-weight: 700; color: #1C1710; }
  .cl-voix-gardee { align-items: flex-start; padding-top: 14px; padding-bottom: 12px; }
  .cl-voix-gardee .cl-zone-changer { align-self: flex-start; margin-top: 8px; }
  /* REDESIGN-R4 B30/B31 — the two C3 sheets wear the protections sheet's
     anatomy; they rise once, when they open, never on a redraw. */
  .cl-feuille-intro { margin-top: 6px; font-size: 13.5px; line-height: 1.5; color: #4A3F33; }
  .cl-feuille .cl-champ-label { margin-top: 14px; }
  .cl-chips-feuille { max-height: min(38vh, 300px); }
  .cl-feuille .cl-sheet-cta { min-height: 52px; height: auto; }
  .cl-feuille .cl-sheet-cta.cl-cta-off { background: #DDD5C3; color: #8A7D6B; }
  .cl-feuille-annuler {
    margin-top: 10px; width: 100%; min-height: 48px; border-radius: 15px;
    border: 1.5px solid #E5DCC9; background: #FFFFFF; color: var(--vt-deep);
    font-family: var(--cld); font-weight: 700; font-size: 15px;
  }
  .cl-voix-enregistrer {
    margin-top: 16px; width: 100%; min-height: 56px; border-radius: 16px; border: none;
    display: flex; align-items: center; justify-content: center; gap: 10px;
    background: #1C1710; color: #F6F0E4; font-family: var(--cld); font-weight: 700; font-size: 15.5px;
  }
  .cl-voix-enregistrer-ic { display: flex; color: #F7B48A; }
  .cl-refaire-seul { display: block; margin-top: 4px; }
  /* CHECKOUT-POLI-1 — the two quiet offers (voix · position) become calm card
     rows with a coloured chip and a chevron, so Continuer stays the one thing
     on C3 that looks like a button. Non-idle states keep their own anatomy. */
  .cl-ligne {
    margin-top: 9px; display: flex; align-items: center; gap: 12px; text-align: left;
    width: 100%; min-height: 60px; padding: 10px 14px; border-radius: 18px;
    border: 1px solid #EDE4D3; background: #FFFFFF;
    box-shadow: 0 1px 2px rgba(28,22,15,.04); transition: transform .15s;
  }
  .cl-ligne:active { transform: scale(.98); }
  .cl-ligne-ic { width: 36px; height: 36px; border-radius: 12px; flex: none; display: flex; align-items: center; justify-content: center; }
  .cl-ligne-ic-voix { background: #F7E7D8; color: #C2571B; }
  .cl-ligne-ic-pos { background: var(--vt-soft); color: var(--vt-accent); }
  .cl-ligne-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .cl-ligne-t { font-size: 14.5px; font-weight: 700; }
  .cl-ligne-s { font-size: 12px; color: #6F6355; line-height: 1.4; }
  .cl-ligne-chev { color: #C9BFAE; display: flex; flex: none; }
  .cl-voice-rec { margin-top: 9px; display: flex; align-items: center; gap: 12px; height: 56px; padding: 0 8px 0 16px; border-radius: 15px; background: #1C1710; color: #F6F0E4; }
  .cl-rec-dot { width: 10px; height: 10px; border-radius: 99px; background: #E4572E; flex: none; }
  @media (prefers-reduced-motion: no-preference) { .cl-rec-dot { animation: clPulse 1s ease infinite; } }
  .cl-rec-time { flex: 1; font-weight: 700; font-size: 16px; font-feature-settings: 'tnum'; }
  .cl-rec-stop { height: 44px; padding: 0 16px; border-radius: 11px; border: none; background: #F6F0E4; color: #1C1710; font-weight: 700; font-size: 12.5px; letter-spacing: .06em; }
  .cl-rec-hint { margin-top: 8px; font-size: 12px; color: #6F6355; }
  .cl-voice-done { margin-top: 9px; display: flex; align-items: center; gap: 11px; height: 56px; padding: 0 12px 0 8px; border-radius: 15px; border: 1.5px solid #1C1710; background: #FFFFFF; }
  .cl-voice-done-play { width: 44px; height: 44px; border-radius: 11px; border: none; background: #1C1710; color: #F6F0E4; display: flex; align-items: center; justify-content: center; flex: none; }
  .cl-voice-done-wave { color: #1C1710; display: flex; flex: 1; min-width: 0; }
  .cl-voice-done-time { font-weight: 700; font-size: 13px; font-feature-settings: 'tnum'; flex: none; }
  .cl-refaire { border: none; background: transparent; color: var(--vt-accent); font-size: 11.5px; font-weight: 700; letter-spacing: .05em; text-decoration: underline; white-space: nowrap; flex: none; min-height: 44px; min-width: 44px; padding: 0 8px; }
  .cl-voice-note { margin-top: 9px; display: flex; align-items: center; gap: 10px; padding: 13px 15px; border-radius: 15px; font-size: 12.5px; line-height: 1.5; }
  .cl-voice-note svg { flex: none; }
  .cl-voice-queued { background: #F6E9C8; color: #5F4403; }
  .cl-voice-refused { background: #F1E7D3; color: #4A3F33; align-items: flex-start; }
  .cl-geo-cours { margin-top: 9px; display: flex; align-items: center; gap: 10px; padding: 13px 15px; border-radius: 15px; background: #F1E7D3; color: #4A3F33; font-size: 12.5px; }
  .cl-geo-dot { width: 10px; height: 10px; border-radius: 99px; background: #1C1710; flex: none; }
  @media (prefers-reduced-motion: no-preference) { .cl-geo-dot { animation: clPulse 1s ease infinite; } }
  .cl-geo-done { margin-top: 9px; display: flex; align-items: center; gap: 10px; padding: 12px 12px 12px 15px; border-radius: 15px; border: 1.5px solid #1C1710; background: #FFFFFF; }
  /* QUARTIER-CHOISI — the folded picker: the kept-state row anatomy her
   * position row already speaks (white card, the quiet uppercase way out). */
  .cl-zone-choisie {
    margin-top: 10px; display: flex; align-items: center; gap: 12px;
    min-height: 60px; padding: 10px 14px; border-radius: 18px; background: #FFFFFF;
    border: 1px solid #EDE4D3; box-shadow: 0 1px 2px rgba(28,22,15,.04);
  }
  .cl-zc-puce { width: 36px; height: 36px; border-radius: 12px; flex: none; display: flex; align-items: center; justify-content: center; background: #DFEEE3; color: #14603A; }
  .cl-zone-choisie-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .cl-zone-choisie-nom { min-width: 0; font-size: 14.5px; font-weight: 700; color: #1C1710; }
  .cl-zone-choisie-ville { font-size: 12px; color: #6F6355; }
  .cl-zone-changer {
    border: none; background: var(--vt-soft); color: var(--vt-deep);
    font-size: 11.5px; font-weight: 700; letter-spacing: .05em;
    white-space: nowrap; flex: none; min-height: 44px; padding: 0 14px; border-radius: 99px;
    display: flex; align-items: center; transition: background .3s, color .3s;
  }
  .cl-geo-done-ic { color: #1C1710; display: flex; flex: none; }
  .cl-geo-done-txt { flex: 1; min-width: 0; font-size: 12.5px; line-height: 1.5; color: #1C1710; }
  .cl-geo-retirer { border: none; background: transparent; color: var(--vt-accent); font-size: 11.5px; font-weight: 700; letter-spacing: .05em; text-decoration: underline; white-space: nowrap; flex: none; min-height: 44px; padding: 0 10px; display: flex; align-items: center; }
  .cl-geo-note { margin-top: 9px; display: flex; align-items: center; gap: 10px; padding: 13px 15px; border-radius: 15px; font-size: 12.5px; line-height: 1.5; }
  /* B33 — the fact, the written road, then « Réessayer » under them: the page's
     own button stays the way on (« Continuer sans GPS » is her main road). */
  .cl-geo-refus { background: #F1E7D3; color: #4A3F33; flex-direction: column; align-items: flex-start; gap: 2px; }
  .cl-geo-refus .cl-geo-retirer { padding: 0; margin-top: 2px; }
  .cl-geo-refus-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .cl-geo-refus-t { font-weight: 700; color: #1C1710; }
  .cl-geo-allege { background: #FFFFFF; border: 1.5px dashed #E5DCC9; color: #6F6355; }
  /* GEO-CARTE-PRO — the reference anatomy: the map full-bleed under a fixed
   * centre pin, floating chrome over it, the sheet riding its bottom edge.
   * The .cl-root prefix: the face is a direct child of main, where the
   * legacy kill rule « main.cl-root > div » (display: block) outranks one
   * class — without the boost the column collapses (vue 0px; driven red). */
  .cl-root .cl-geo-carte { position: fixed; inset: 0; z-index: 60; display: flex; flex-direction: column; background: #FAF6ED; }
  .cl-geo-vue { position: relative; flex: 1; min-height: 0; overflow: hidden; background: #F1E7D3; touch-action: none; cursor: grab; }
  .cl-geo-tuiles { position: absolute; inset: 0; will-change: transform; }
  .cl-geo-tuiles img { position: absolute; width: 256px; height: 256px; max-width: none; user-select: none; pointer-events: none; }
  .cl-geo-epingle {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -100%);
    color: var(--vt-accent); z-index: 3; pointer-events: none;
    filter: drop-shadow(0 2px 3px rgba(28, 23, 16, .35));
  }
  .cl-geo-haut {
    position: absolute; z-index: 4; left: 12px; right: 12px;
    top: calc(12px + env(safe-area-inset-top, 0px));
    display: flex; align-items: center; gap: 10px;
  }
  .cl-geo-flot {
    width: 44px; height: 44px; flex: none; border: none; border-radius: 14px;
    background: rgba(255, 248, 238, .95); color: #1C1710; font-size: 20px; line-height: 1;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 2px 10px rgba(28, 23, 16, .18);
  }
  .cl-geo-pill {
    flex: 1; min-width: 0; min-height: 44px; display: flex; align-items: center; justify-content: center;
    padding: 10px 14px; border-radius: 14px; background: rgba(255, 248, 238, .95);
    box-shadow: 0 2px 10px rgba(28, 23, 16, .18);
    font-size: 13px; font-weight: 700; color: #1C1710; text-align: center; line-height: 1.35;
  }
  .cl-geo-recentrer { position: absolute; z-index: 4; right: 14px; bottom: 34px; }
  .cl-geo-attrib {
    position: absolute; z-index: 3; left: 10px; bottom: 22px;
    font-size: 10px; color: #6F6355; background: rgba(255, 248, 238, .75);
    padding: 1px 6px; border-radius: 8px; pointer-events: none;
  }
  .cl-geo-sheet {
    position: relative; z-index: 5; flex: none; max-height: 52vh; overflow-y: auto;
    margin-top: -18px; border-radius: 22px 22px 0 0; background: #FFF8EE;
    padding: 8px 16px calc(16px + env(safe-area-inset-bottom, 0px));
    box-shadow: 0 -6px 18px rgba(28, 23, 16, .12);
    /* R4 sizes — the map's sheet reads its own width, as the screens do. */
    container: cl-ecran / inline-size;
  }
  .cl-geo-poignee { width: 44px; height: 5px; border-radius: 3px; background: #E5DCC9; margin: 2px auto 10px; }
  .cl-geo-coords {
    display: flex; align-items: center; gap: 8px;
    font-size: 15px; font-weight: 700; color: #1C1710; font-variant-numeric: tabular-nums;
  }
  .cl-geo-coords-ic { color: var(--vt-accent); display: inline-flex; }
  .cl-geo-carte-ok { margin-top: 14px; }
  /* CHECKOUT-POLI-1 — the privacy line becomes a quiet green note: the claim
     is a KEPT one (the relay exists), so it wears the confirmed colour. */
  .cl-privline { margin-top: 14px; display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-radius: 14px; background: #DFEEE3; color: #14603A; font-size: 12.5px; font-weight: 600; line-height: 1.45; }
  .cl-privline svg { flex: none; }
  .cl-cta-c3 { margin-top: 16px; }

  /* ══ C4 — récap + options livraison ══ */
  .cl-recap { margin-top: 10px; display: flex; gap: 12px; align-items: center; min-height: 60px; padding: 10px 14px; border-radius: 18px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); }
  .cl-recap-flag { width: 36px; height: 36px; border-radius: 12px; background: var(--vt-soft); color: var(--vt-accent); display: flex; align-items: center; justify-content: center; flex: none; transition: background .3s, color .3s; }
  .cl-recap-col { flex: 1; min-width: 0; }
  .cl-recap-zone { font-size: 10.5px; font-weight: 700; letter-spacing: .12em; color: #6F6355; }
  .cl-recap-rep { margin-top: 3px; font-size: 14px; font-weight: 600; line-height: 1.4; }
  .cl-modifier { border: none; background: var(--vt-soft); color: var(--vt-deep); font-size: 11.5px; font-weight: 700; letter-spacing: .05em; flex: none; min-height: 44px; padding: 0 14px; border-radius: 99px; display: flex; align-items: center; transition: background .3s, color .3s; }
  /* REDESIGN-R4 B34 — her address read back as label/value rows, and one
     precise way to change it (a quiet full-width second action). */
  .cl-revue { margin-top: 10px; padding: 2px 16px; border-radius: 18px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); }
  .cl-revue-ligne { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; padding: 13px 0; }
  .cl-revue-ligne + .cl-revue-ligne { border-top: 1px solid #F1EADC; }
  .cl-revue-l { flex: none; font-size: 13px; color: #6F6355; }
  .cl-revue-v { min-width: 0; text-align: right; font-size: 14px; font-weight: 700; line-height: 1.4; color: #1C1710; overflow-wrap: anywhere; }
  .cl-secondaire {
    margin-top: 10px; width: 100%; min-height: 48px; border-radius: 15px;
    border: 1.5px solid #E5DCC9; background: #FFFFFF; color: var(--vt-deep);
    font-family: var(--cld); font-weight: 700; font-size: 14.5px;
  }
  .cl-secondaire-sous { margin-top: 6px; border-color: transparent; background: transparent; }
  .cl-law { margin-top: 14px; font-size: 13px; line-height: 1.55; color: #4A3F33; }

  /* ══ PAYER-TOUT-1 — the panier: its list, its récap lines, its per-article « Suivre ».
     The récap's palette (same card, same sand border); names wrap, never truncate. ══ */
  .cl-panier-boutique { margin-top: 6px; font-size: 13px; color: #6F6355; }
  .cl-panier-liste, .cl-panier-recap, .cl-panier-suivi { margin-top: 12px; border-radius: 18px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); overflow: hidden; }
  .cl-panier-ligne { display: flex; align-items: center; gap: 12px; min-height: 64px; padding: 10px 14px; border-bottom: 1px solid #F3EDDE; }
  .cl-panier-ligne:last-child, .cl-panier-recap-ligne:last-child { border-bottom: none; }
  .cl-panier-img { width: 44px; height: 44px; border-radius: 12px; object-fit: cover; flex: none; background: var(--vt-soft); }
  .cl-panier-nom { flex: 1; min-width: 0; font-size: 14.5px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
  .cl-panier-prix { flex: none; font-size: 14.5px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .cl-panier-recap-ligne { display: flex; align-items: baseline; gap: 12px; padding: 12px 14px; border-bottom: 1px solid #F3EDDE; }
  .cl-panier-suivi-titre { padding: 12px 14px 4px; font-size: 10.5px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #6F6355; }
  .cl-panier-suivre { flex: none; min-height: 44px; padding: 0 18px; border: none; border-radius: 99px; background: var(--vt-deep); color: var(--vt-on); font: inherit; font-size: 13.5px; font-weight: 700; cursor: pointer; }
  .cl-panier-suivi-note { padding: 10px 14px 14px; font-size: 12.5px; line-height: 1.45; color: #6F6355; }
  .cl-opt {
    margin-top: 11px; display: block; width: 100%; position: relative; padding: 16px;
    border-radius: 18px; border: 1.5px solid #E0D6C2; background: #FFFFFF; text-align: left;
    transition: transform .15s, border-color .2s;
    box-shadow: 0 1px 2px rgba(28,22,15,.04);
  }
  .cl-opt:active { transform: scale(.98); }
  .cl-opt-on { border: 2px solid var(--vt-accent); box-shadow: 0 12px 30px -14px rgba(var(--vt-sh),.35); }
  .cl-opt-mark { position: absolute; top: 12px; right: 12px; width: 26px; height: 26px; border-radius: 99px; background: var(--vt-accent); color: var(--vt-on); display: flex; align-items: center; justify-content: center; }
  @media (prefers-reduced-motion: no-preference) { .cl-opt-mark { animation: clPop .3s; } }
  .cl-opt-row { display: flex; align-items: center; gap: 10px; padding-right: 34px; }
  .cl-opt-title { flex: 1; font-weight: 700; font-size: 14.5px; }
  .cl-opt-fee { font-family: var(--cld); font-weight: 800; font-size: 17px; font-feature-settings: 'tnum'; white-space: nowrap; }
  .cl-opt-sub { margin-top: 5px; font-size: 13px; line-height: 1.5; color: #6F6355; }
  /* CHECKOUT-POLI-1 — the black-bar quote becomes a soft note. Base = the
     confirmed green (C5's inspection promise); -sera = the course's amber
     (C4's « payée à Séra »). Text-only on purpose: an svg child would compute
     block and silently drop the sentence from the C5 orphan sweep. */
  .cl-quote { margin-top: 14px; padding: 12px 14px; border-radius: 14px; background: #DFEEE3; color: #14603A; font-size: 13.5px; font-weight: 600; line-height: 1.5; }
  .cl-quote-sera { background: #F6E9C8; color: #5F4403; }
  /* CHECKOUT-POLI-1 — the Séra course card (C4's one server-priced line):
     amber wash, the woven gradient bar, the golden scooter chip, the fee in
     Séra's deep amber, and the ecosystem's three proofs as green badges. */
  .cl-course { padding: 0; overflow: hidden; border-color: #EBD9AE; background: linear-gradient(180deg, #FBF3DF 0%, #FFFFFF 62%); }
  .cl-course-fil { height: 5px; background: linear-gradient(90deg, #D9A441 0%, #C89A3F 50%, #C2571B 100%); }
  .cl-course-corps { padding: 15px 16px 14px; }
  .cl-course-ic { width: 44px; height: 44px; border-radius: 14px; flex: none; display: flex; align-items: center; justify-content: center; background: linear-gradient(160deg, #E4B657 0%, #D9A441 55%, #B98A1F 100%); color: #241A05; box-shadow: 0 6px 14px -8px rgba(143,104,18,.6); }
  .cl-course-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .cl-course .cl-opt-fee { font-size: 22px; color: #8F6812; }
  .cl-course-preuves { margin-top: 13px; padding-top: 13px; border-top: 1px solid #F3EDDE; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .cl-preuve { display: flex; align-items: center; justify-content: center; gap: 5px; min-height: 30px; border-radius: 99px; background: #DFEEE3; border: 1px solid #C9E2D1; font-size: 10.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #14603A; }
  .cl-preuve svg { flex: none; }
  .cl-cta-step { margin-top: 16px; }

  /* ══ C5 — récap montants + modes ══ */
  .cl-bill { margin-top: 10px; padding: 4px 17px 0; border-radius: 20px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); }
  /* CHECKOUT-POLI-1 — a coloured point before each bill line, naming whose
     franc it is (Dan Fani rose = the article, Séra amber = the course). As
     ::before, deliberately: an element child would blockify out of the orphan
     sweep and the clip check; a pseudo is invisible to both filters. */
  .cl-fil-art::before, .cl-fil-sera::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 99px; margin-right: 8px; }
  .cl-fil-art::before { background: #A31D4E; }
  .cl-fil-sera::before { background: #D9A441; }
  .cl-bill-row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 12px 0; border-bottom: 1px solid #F3EDDE; font-size: 13.5px; }
  /* THE LABEL WRAPS; IT NEVER TRUNCATES (SP3.3b1, founder finding).
     It used to carry white-space nowrap + overflow hidden + text-overflow
     ellipsis, and at 360px that rendered « Livraison Séra — ja… » — deleting
     « jamais cachée », which IS that row's promise: the one line telling her the
     delivery fee is not buried in the product price. The article name lost its
     end the same way. §5: « French long-text tested (labels don't truncate
     meaning) » — an ellipsis on a money row is a sentence the buyer never reads.
     A second line costs 20px; the amount keeps nowrap and stays hard-right. */
  .cl-bill-row span { min-width: 0; overflow-wrap: anywhere; }
  .cl-bill-row b { font-feature-settings: 'tnum'; white-space: nowrap; flex: none; }
  .cl-bill-liv { color: #6F6355; }
  /* REDESIGN-R4 B37 — a panier's articles, under its own line: quieter. */
  .cl-bill-article { padding: 7px 0 7px 14px; font-size: 13px; color: #6F6355; }
  .cl-bill-article b { font-weight: 600; color: #4A3F33; }
  .cl-bill-liv b { color: #1C1710; }
  /* CHECKOUT-POLI-1 — the Total on its own θ-tinted band, full-bleed inside
     the card (negative margins swallow the card's side padding), figure at
     22 in the deep ink. Hierarchy stays: nothing else on the receipt is 22. */
  .cl-bill-total { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin: 0 -17px; padding: 14px 17px; background: linear-gradient(90deg, var(--vt-soft) 0%, color-mix(in srgb, var(--vt-soft) 40%, #FFFFFF) 100%); border-top: 1px solid color-mix(in srgb, var(--vt-accent) 22%, #FFFFFF); border-radius: 0 0 19px 19px; transition: background .3s; }
  .cl-bill-total span { font-weight: 700; font-size: 14px; color: var(--vt-deep); }
  .cl-bill-total b { font-family: var(--cld); font-weight: 800; font-size: 22px; font-feature-settings: 'tnum'; white-space: nowrap; color: var(--vt-deep); }
  /* THE HONESTY LINE READS LIKE A SENTENCE, not like a layout accident.
     Right-aligned it wrapped « … chaque franc a / sa place. », stranding two
     words against the right edge. It needs 422px on one line and the column is
     273px, so it MUST wrap; what it must not do is wrap badly. The promise
     clause is one no-wrap unit (see renderC5), so the break can only fall at
     the em dash — deterministic on every engine, no modern-CSS dependency.
     LEFT, because a wrapped sentence with a ragged right edge reads as prose
     and a ragged left one reads as an accident. */
  .cl-reconcile { margin-top: 7px; text-align: left; font-size: 11.5px; font-weight: 600; color: #6F6355; font-feature-settings: 'tnum'; }
  .cl-reconcile-promesse { white-space: nowrap; }
  .cl-payradio { margin-top: 18px; }
  .cl-payopt { margin-top: 10px; box-shadow: none; padding: 16px 13px; }
  /* REDESIGN-R4 B36 — the radio ring sits in the title row itself, so the
     row keeps no reserve for C4's corner check mark. Empty before she
     chooses; the accent with a white centre once chosen. */
  .cl-payopt .cl-opt-row { padding-right: 0; }
  .cl-radio { flex: none; width: 22px; height: 22px; box-sizing: border-box; border-radius: 99px; border: 2px solid #C9BDA6; background: #FFFFFF; }
  .cl-opt-on .cl-radio { border-color: var(--vt-accent); background: var(--vt-accent); box-shadow: inset 0 0 0 4px #FFFFFF; }
  .cl-payopt .cl-opt-title { font-size: 14px; line-height: 1.3; }
  .cl-payopt-ic { color: #1C1710; display: inline-flex; flex: none; }
  .cl-payopt-body { margin-top: 7px; font-size: 13.5px; line-height: 1.5; color: #6F6355; }
  .cl-payopt-body b { color: #1C1710; font-feature-settings: 'tnum'; }
  /* §6.1 — LES DEUX LIGNES EN GRAS, one per option, the money before the prose.
     Ink (not the muted body): they are the answer to « combien maintenant ».
     12px is MEASURED, not chosen: at 360px the longest of the four lines
     (« À payer à la livraison : 11 500 FCFA ») needs 293px of the card's 275px
     at 13px, and a line that wraps on one option but not the next reads as an
     accident. The pay cards give back 3px of side padding for the same reason.
     Hierarchy is intact: the Total above stays the headline at 20px.
     A big amount (a 250 000 FCFA article) may still wrap, and MUST be allowed
     to: white-space nowrap here would push the card past a 360px phone, and a
     horizontal scrollbar on the payment screen is worse than a second line. */
  .cl-payline { margin: 8px -12px 0; padding: 8px 12px; border-radius: 11px; font-weight: 700; font-size: 12px; line-height: 1.45; background: var(--vt-soft); color: var(--vt-deep); font-feature-settings: 'tnum'; transition: background .3s, color .3s; }
  /* CHECKOUT-POLI-1 — the two §6.1 lines wear their colours: θ = paid NOW
     (the action), terracotta = paid at her DOOR. The sentences are the spec's
     bytes, untouched; only the ground under them changed. Full-width rows,
     never half-width tiles, and the tint's side padding is paid for by
     NEGATIVE margins of the same size — the text measure stays byte-for-byte
     the proven one (padding alone re-orphaned « … : 0 FCFA » at 320px under
     the fallback face; driven red, then this). */
  .cl-payline[data-role="payline-livraison"] { background: #F7E7D8; color: #7A340E; }
  .cl-payline + .cl-payline { margin-top: 6px; }
  .cl-payline + .cl-payopt-body { margin-top: 10px; }
  /* §6.1's non-refundable-delivery warning. Sober, never alarmist: it states a
     consequence, so it earns weight and the sable ground, not the danger set. */
  .cl-payopt-warn { margin-top: 9px; padding: 9px 11px; border-radius: 12px; background: #F6E9C8; border: 1px solid #EDD9A8; font-size: 12.5px; font-weight: 600; line-height: 1.45; color: #5F4403; }
  /* §6.1's one-line replay, immediately above the CTA: what she is about to
     agree to, in her own numbers, before the payment leaves. */
  .cl-redite { margin-top: 13px; text-align: center; font-size: 13.5px; font-weight: 700; line-height: 1.45; color: #1C1710; font-feature-settings: 'tnum'; }
  /* THE QUESTION IS NEVER LEFT ALONE (round 4). « … à la livraison — » /
     « d'accord ? » stranded the question she is agreeing to on a third line at
     28.6% of the block — the same defect the honesty line had, on the sentence
     that asks for her consent. The closing clause is one no-wrap unit, so the
     break falls before it and the last line is always a full one. It carries no
     amount, so it cannot grow past the card and force a horizontal scroll. */
  .cl-redite-fin { white-space: nowrap; }
  /* …and the same device on option B's NAME (round 5). « Payer le produit à la
     livraison » cannot fit one line at 360px (needs 267px, has 215px), and it
     was breaking as « … à la / livraison », stranding the word that says WHICH
     option this is. Glued, it reads « Payer le produit / à la livraison ». Used
     by BOTH sites that name option B — the payable card and the « Pas
     disponible » head — because it is one string. */
  .cl-titre-fin { white-space: nowrap; }
  /* « Écouter la note de la vendeuse » — the reseller's own note, back on the
     payment screen (founder ruling 2026-07-30). It WHISPERS: the CTA is the one
     primary action on this screen, so this is a small underlined link with the
     play glyph, never a second button.

     WHY IT IS SELECTED WITH TWO CLASSES AND NOT ONE, which is a measured cascade
     fact and not a style preference: the ".cl-root button" rule above sets the
     FONT SHORTHAND to inherit, which resets font-size AND font-weight, and it is
     specificity (0,1,1). A single-class button rule is (0,1,0) and LOSES to it,
     so this control rendered at the inherited 16px/400 instead of 11.5px/700 —
     measured in Chromium — and at 16px the nowrap label overflowed a 360px phone
     (scrollWidth 377) and failed SCREEN-FIT. Two classes, (0,2,0), beat it.

     FLAGGED, NOT FIXED HERE: ".cl-refaire" and ".cl-modifier" have the identical
     shape and lose the identical way — both measured at 16px/400 in the same run.
     That is a pre-existing module-wide defect, fixing it moves C3 and C4 pixels,
     and it is not this work order's scope.

     NOWRAP because a control LABEL that breaks mid-phrase reads as prose rather
     than as something to tap. It is invisible to the C5 orphan sweep either way
     (inline-flex is not a text block, and its svg child computes display block,
     so the glue filter skips it too) — so it is asserted on its own, by name, in
     the « Écouter la note » e2e rather than left to the sweep.

     ═══ min-height: 44px — THE HIT AREA, AND WHY IT IS NOT OPTIONAL ═══

     §5 is explicit: « ≥44px touch targets ». Whispering is about WEIGHT, never
     about REACH, and this control had none: measured in Chromium at 360px it
     rendered 272.61 × 19.83px, because an unpadded inline-flex at 11.5px/1.5 is
     one 17.25px line box and nothing more (× the module's 1.15 zoom on
     ".cl-root"). Nowrap, one line, fits its column and smaller than the CTA were
     all asserted — not one of them is a hit area, and a control that looks
     available and cannot be hit is worse than no control at all. This is the ONE
     thing on the money screen that reaches a mid-literacy buyer in her own
     language rather than in text; she taps it with a thumb, in the sun, on a hot
     phone.

     min-height rather than a transform, because a transform paints a bigger
     control without enlarging the box that receives the tap — the exact lie this
     rule exists to remove. box-sizing is border-box module-wide (".cl-root *"),
     so 44px is the real outer box; "align-items: center" keeps the label
     optically where it already was, with the added reach split above and below.

     44px IS THE CSS BOX, NOT THE RENDERED ONE, and that is deliberate: the 1.15
     zoom renders it at 50.59px, so the target clears §5 twice over and would
     still clear it if that zoom were ever removed. The e2e asserts BOTH numbers
     for exactly that reason.

     "margin-top: 9px" GOES, and is not merely deleted: the 13.4px of centring
     space above the label now does that margin's job, so keeping both would push
     the CTA a further 9px down a screen that already scrolls at 360px (Ten Laws
     #7). Net vertical cost of the hit area is +17.75px of CSS box (+20.4px as
     rendered), paid once.

     THE GLYPH AND THE LABEL SHARE ONE HIT AREA, not two: both are children of
     this single "button" element, so the 44px box is one target and the triangle
     is inside it. The e2e asserts exactly that, in both C5 states that render
     this control. */
  .cl-root .cl-ecouter { min-height: 44px; padding: 0; border: none; background: transparent; display: inline-flex; align-items: center; gap: 6px; color: var(--vt-accent); font-size: 11.5px; font-weight: 700; letter-spacing: .05em; text-decoration: underline; cursor: pointer; white-space: nowrap; }
  /* R4 sizes: one line from 360 px up (pinned by the C5 listen walk). On a
     320 px phone with a wider system face the one-line label ran 1 px past the
     screen, so there it may wrap; its clock stays whole. */
  @media (max-width: 359px) { .cl-root .cl-ecouter { white-space: normal; text-align: left; } .cl-root .cl-ecouter .cl-voix-dur { white-space: nowrap; } }
  .cl-payinel { margin-top: 10px; padding: 16px; border-radius: 18px; border: 1px solid #EDE4D3; background: #FBF6EB; }
  .cl-payinel-head { display: flex; align-items: center; gap: 10px; opacity: .45; }
  .cl-payinel-head span { font-weight: 700; font-size: 14.5px; }
  .cl-payinel-body { margin-top: 7px; font-size: 13px; line-height: 1.55; color: #6F6355; }
  .cl-payinel:focus { outline: none; }
  /* PORTE-NON-VERIFIEE-1 — not checked is not « off »: the option's name keeps its full ink. */
  .cl-payinel-nv .cl-payinel-head { opacity: 1; }
  .cl-cta-c5 { margin-top: 15px; }
  /* CHECKOUT-POLI-1 — « recommandé » as a golden pill inside option A's title.
     Kept display:inline so the title's children stay all-inline and the title
     never leaves the orphan sweep; the uppercase is the transform's, the byte
     underneath stays §6.1's lowercase word. */
  .cl-reco { padding: 2px 8px; border-radius: 99px; background: linear-gradient(90deg, #E0A11B, #C89A3F); color: #241A05; font-size: 10.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
  /* CHECKOUT-POLI-1 — the selected card gets a θ-soft breath under its θ
     border, so « chosen » reads in colour as well as in the corner mark. */
  .cl-opt-on { background: linear-gradient(180deg, color-mix(in srgb, var(--vt-soft) 55%, #FFFFFF) 0%, #FFFFFF 46%); }
  .cl-providers { margin-top: 10px; text-align: center; font-size: 10.5px; font-weight: 700; letter-spacing: .12em; color: #6F6355; }
  /* Provider points — the operators' own colours, as pseudo-elements for the
     same sweep reason as the bill points. */
  .cl-prov-fin { white-space: nowrap; }
  .cl-prov-om::before, .cl-prov-moov::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 99px; margin-right: 5px; }
  .cl-prov-om::before { background: #F16E00; }
  .cl-prov-moov::before { background: #0057A8; }
  .cl-footnote-c5 { margin-top: 5px; }

  /* ══ C5 — envoi / opérateur ══ */
  .cl-sub { padding: 70px 16px 0; display: flex; flex-direction: column; align-items: center; text-align: center; }
  @media (prefers-reduced-motion: no-preference) { .cl-sub { animation: clIn .3s; } }
  .cl-sub-overline { font-size: 11px; font-weight: 700; letter-spacing: .14em; color: #6F6355; }
  .cl-sub-title { margin-top: 10px; font-family: var(--cld); font-weight: 800; font-size: 28px; letter-spacing: -.02em; }
  .cl-sub-body { margin-top: 10px; font-size: 14px; line-height: 1.55; color: #4A3F33; max-width: 280px; }
  .cl-sub-body b { font-feature-settings: 'tnum'; color: #1C1710; }
  /* « ENVOI SÉCURISÉ » — THE PARTY THE MONEY IS GOING TO IS NEVER LEFT ALONE
     (round 6). « Nous envoyons votre demande de / paiement de {X} FCFA à /
     l'opérateur. » stranded « l'opérateur. » at 0.334 of the block — below the
     0.35 orphan bar, in all four combinations (both modes × both baskets), and
     FIXED regardless of the amount, because the last line was the tail alone.
     This is the moment the payment leaves her hands; the stranded word is who
     is receiving it.
     Same device as cl-reconcile-promesse, cl-redite-fin and cl-titre-fin,
     for the fourth time: the closing clause is one no-wrap unit, so the break
     falls BEFORE « à » and the last line reads « à l'opérateur. » → 0.388.
     WHY THE TAIL STOPS HERE and does not reach back to « de paiement de »:
     everything further back drags the AMOUNT onto the last line, and a last
     line carrying francs grows with the basket — measured 0.92 at 19 753 086,
     but one digit more and it wraps again, putting the same stub back. An
     amount-free tail is worth less headroom that never moves: 0.388 is the same
     number at every basket this screen can be given. */
  .cl-envoi-fin { white-space: nowrap; }
  .cl-bar-track { width: 190px; height: 4px; border-radius: 99px; background: #EFE4D2; margin-top: 28px; overflow: hidden; }
  .cl-bar-fill { width: 100%; height: 100%; border-radius: 99px; background: var(--vt-accent); }
  @media (prefers-reduced-motion: no-preference) { .cl-bar-fill { animation: clBar 1.4s ease-in-out infinite; } }
  .cl-prov { padding: 54px 16px 0; display: flex; flex-direction: column; align-items: center; text-align: center; }
  @media (prefers-reduced-motion: no-preference) { .cl-prov { animation: clIn .3s; } }
  .cl-prov-phone { width: 64px; height: 64px; border-radius: 20px; border: 2px solid #1C1710; color: #1C1710; display: flex; align-items: center; justify-content: center; }
  .cl-prov-title { margin-top: 16px; font-family: var(--cld); font-weight: 800; font-size: 24px; line-height: 1.2; letter-spacing: -.02em; }
  .cl-prov-body { margin-top: 10px; font-size: 14px; line-height: 1.6; color: #4A3F33; max-width: 290px; }
  .cl-prov-body b { font-feature-settings: 'tnum'; color: #1C1710; }
  /* THE OPERATOR SCREEN, TREATED LIKE THE TITLE RATHER THAN LEFT ON ITS MARGIN
     (round 6). « Composez votre code secret / Orange Money pour valider /
     {X} FCFA. » sat at 0.363 — 1.3% above the bar, the same thin margin the
     option-B title was carrying when the founder reversed « leave it ». It also
     MOVED with the basket (0.363 · 0.404 · 0.498 · 0.537), so what passed was
     the fixture, not the setting.
     WHERE THE NO-WRAP UNIT BELONGS, and why it is a HEAD and not a tail here:
     the last line is the AMOUNT, and no unit containing an amount may ever be
     glued on this screen (the cl-payline rule — nowrap on francs pushes the
     card past a 360px phone, and a horizontal scrollbar on a payment screen is
     worse than a second line). A tail is therefore unavailable; gluing « pour
     valider » alone changes nothing, measured, because those words already sit
     together. What DOES move the break is the name of the credential she is
     being asked to compose, which was itself being split across two lines.
     Held together it read « Composez votre / code secret Orange Money / pour
     valider {X} FCFA. » → 0.581 at the smallest basket and 0.754 at the
     largest. Used by BOTH screens that ask for the code — C5's opérateur and
     C8's door leg — because it is one sentence.
     OPERATEUR-VRAI-1 (F-60): the sentence no longer names an operator the app
     does not know — it is OPERATEUR.corps, « Votre opérateur vous demande
     votre code secret pour valider {X}. » — and the glued unit is
     OPERATEUR.cle, « code secret », the credential phrase alone. The e2e
     sweep re-measures the last-line ratio on both screens at every basket. */
  .cl-prov-cle { white-space: nowrap; }
  .cl-prov-wait { margin-top: 22px; display: flex; align-items: center; gap: 10px; padding: 12px 17px; border-radius: 15px; border: 1.5px solid #E0D6C2; background: #FFFFFF; }
  .cl-prov-dots { display: inline-flex; gap: 4px; }
  .cl-prov-dot { width: 7px; height: 7px; border-radius: 99px; background: #1C1710; }
  @media (prefers-reduced-motion: no-preference) {
    .cl-prov-dot { animation: clPulse 1.2s ease infinite; }
    .cl-prov-dot:nth-child(2) { animation-delay: .2s; }
    .cl-prov-dot:nth-child(3) { animation-delay: .4s; }
  }
  .cl-prov-wait span:last-child { font-size: 12.5px; font-weight: 700; }
  .cl-prov-law { margin-top: 16px; font-size: 12.5px; line-height: 1.55; color: #6F6355; max-width: 290px; }

  /* ══ C6 — confirmation (3 variantes) ══ */
  .cl-conf { padding: 40px 0 0; display: flex; flex-direction: column; align-items: center; text-align: center; }
  .cl-conf-disc { width: 78px; height: 78px; border-radius: 99px; background: var(--vt-accent); color: var(--vt-on); display: flex; align-items: center; justify-content: center; box-shadow: 0 18px 40px -12px rgba(var(--vt-sh),.55); transition: background .3s; }
  @media (prefers-reduced-motion: no-preference) { .cl-conf-disc { animation: clPop .45s cubic-bezier(.2,.8,.2,1); } }
  .cl-conf-ring { width: 78px; height: 78px; border-radius: 99px; border: 2px solid #1C1710; color: #1C1710; display: flex; align-items: center; justify-content: center; }
  /* The page titles are h1 now: the shell's h1 (capitals, ink) must not reach them. */
  .cl-conf-title { margin: 18px 0 0; font-family: var(--cld); font-weight: 800; font-size: 27px; letter-spacing: -.02em; color: inherit; text-transform: none; }
  .cl-conf-title-pending { font-size: 26px; }
  .cl-conf-title-offline { font-size: 25px; }
  .cl-conf-body { margin-top: 8px; font-size: 14px; line-height: 1.55; color: #4A3F33; }
  .cl-conf-body-max { line-height: 1.6; max-width: 300px; }
  .cl-conf-body b { font-feature-settings: 'tnum'; color: #1C1710; }
  /* REDESIGN-R4 B41 — §6.1's door line on the receipt, the same band she
     read on the payment page; B39 — the waiting page's one warning. */
  .cl-payline.cl-conf-reste { margin: 12px 0 0; padding: 9px 14px; font-size: 13px; background: #F7E7D8; color: #7A340E; }
  .cl-conf-une-fois { margin-top: 12px; font-size: 13.5px; font-weight: 700; line-height: 1.5; color: #1C1710; max-width: 300px; }
  .cl-cta-relance { margin-top: 22px; }
  .cl-conf-chip { margin-top: 16px; padding: 10px 16px; border-radius: 12px; background: #F6E9C8; color: #5F4403; font-size: 12px; font-weight: 700; letter-spacing: .06em; }
  /* SP3.3c — the read did not reach the service. A NOTE, not an alarm: the
     order is fine, we simply could not ask about it. */
  .cl-conf-horsportee { margin-top: 12px; padding: 11px 14px; border-radius: 14px; border: 1px solid #E0D6C2; background: #FFFFFF; font-size: 13px; line-height: 1.5; color: #6F6355; max-width: 300px; }
  /* SANDBOX-PAY-1 — the order reference WHISPERS below the state card: small,
     sub colour, selectable so a long finger-press can copy it. The id itself
     breaks anywhere rather than pushing the screen wide. */
  .cl-conf-ref { margin-top: 14px; text-align: center; font-size: 12px; color: #6F6355; }
  .cl-conf-ref-id { display: inline-block; word-break: break-all; user-select: all; -webkit-user-select: all; font-weight: 700; }
  /* SP3.3c — « Vérifier à nouveau » at the door, offered only once the
     automatic checks have stopped, beside the door's retry. 44px tall. On C6
     it is the page's one action (REDESIGN-R4 B39) and takes the big button. */
  .cl-conf-relance { margin-top: 14px; min-height: 44px; padding: 12px 20px; border-radius: 14px; border: 1.5px solid #E0D6C2; background: #FFFFFF; color: #4A3F33; font: inherit; font-size: 13.5px; font-weight: 700; cursor: pointer; }
  /* LISTE-MERCI — the gift block on the confirmed card: warm surface, one
     primary action, refusal inline. It sits BELOW the three steps and keeps
     their card language — celebration with dignity, not confetti. */
  .cl-merci { margin-top: 18px; padding: 14px 16px; border-radius: 14px; background: #FFFFFF; border: 1.5px solid #E0D6C2; text-align: left; }
  .cl-merci-titre { font-size: 15px; font-weight: 800; color: #1C1710; }
  .cl-merci-corps { margin-top: 4px; font-size: 12.5px; color: #6F6355; }
  .cl-merci-label { display: block; margin-top: 12px; font-size: 12.5px; font-weight: 700; color: #1C1710; }
  .cl-merci-input { display: block; width: 100%; box-sizing: border-box; margin-top: 6px; min-height: 44px; padding: 0 12px; font: inherit; font-size: 15px; color: #1C1710; background: #FFFFFF; border: 1.5px solid #E0D6C2; border-radius: 12px; }
  .cl-merci-alerte { margin-top: 8px; font-size: 12.5px; font-weight: 600; color: #7E1A15; }
  .cl-merci-cta { margin-top: 12px; }
  /* …and the failed payment's ring. The danger tokens this app already uses on
     the problem banner, at ring weight — a border, never a filled alarm. */
  .cl-conf-ring-echec { border-color: #7E1A15; color: #7E1A15; }
  .cl-cta-echec { margin-top: 22px; }
  /* SP4.2b — the door's own failure, same family as C6's: a ring, never a
     filled alarm, and the retry as the one primary action. */
  /* §6.2's buyer-risk line — a quiet, honest note above the two doors. It is
     not a warning banner: it protects her by being read, not by shouting. */
  .cl-door-risque { margin-top: 14px; padding: 11px 14px; border-radius: 14px; background: #F6E9C8; color: #5F4403; font-size: 12.5px; line-height: 1.5; }
  .cl-door-echec { padding: 34px 0 0; display: flex; flex-direction: column; align-items: center; text-align: center; }
  .cl-steps { margin-top: 22px; padding: 4px 17px; border-radius: 20px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); }
  .cl-step-row { display: flex; align-items: center; gap: 12px; padding: 13px 0; border-bottom: 1px solid #F3EDDE; }
  .cl-step-row:last-child { border-bottom: none; }
  .cl-step-num { width: 24px; height: 24px; border-radius: 8px; background: var(--vt-soft); color: var(--vt-deep); display: flex; align-items: center; justify-content: center; font-family: var(--cld); font-weight: 800; font-size: 12px; flex: none; transition: background .3s, color .3s; }
  .cl-step-txt { font-size: 13.5px; font-weight: 600; }
  .cl-cta-c6 { margin-top: 22px; }

  /* ══ C7 — le suivi ══ */
  /* REDESIGN-R4 B43 — the order she follows, first: its article and the reference she can read out. */
  .cl-c7-commande { margin-top: 14px; display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 18px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); }
  .cl-c7-photo { flex: none; width: 52px; height: 52px; border-radius: 12px; object-fit: cover; background: #F1E7D3; }
  .cl-c7-commande-txt { min-width: 0; }
  .cl-c7-nom { font-size: 14.5px; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere; }
  .cl-cmd { display: inline-block; margin-top: 2px; font-size: 12.5px; font-weight: 600; color: #6F6355; font-feature-settings: 'tnum'; overflow-wrap: anywhere; }
  .cl-c7-intro { margin-top: 8px; font-size: 13px; line-height: 1.5; color: #4A3F33; }
  /* Bannière problème — danger, gate-locked (Jamais θ, jamais ghost). */
  .cl-problem { margin-top: 12px; padding: 13px 15px; border-radius: 16px; background: #F8E1DE; color: #7E1A15; font-size: 13px; font-weight: 600; line-height: 1.5; }
  /* REMBOURSEMENT-1 — her refund on the tracking: the figure first and large, the why beneath. */
  .cl-rembourse { margin-top: 12px; padding: 14px 15px; border-radius: 18px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); }
  .cl-rembourse-montant { font-family: var(--cld); font-weight: 800; font-size: 22px; line-height: 1.25; letter-spacing: -.01em; color: var(--vt-deep); font-feature-settings: 'tnum'; }
  .cl-rembourse-corps { margin-top: 6px; font-size: 13px; line-height: 1.5; color: #4A3F33; }
  .cl-rembourse-frais { margin-top: 8px; font-size: 12.5px; line-height: 1.45; color: #6F6355; }
  .cl-tl { margin-top: 16px; padding: 17px 17px 5px; border-radius: 20px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); }
  .cl-tl-titre { margin-bottom: 14px; font-family: var(--cld); font-weight: 800; font-size: 16px; letter-spacing: -.01em; }
  .cl-tl-row { display: flex; gap: 13px; }
  .cl-tl-rail { display: flex; flex-direction: column; align-items: center; width: 22px; flex: none; }
  .cl-tl-dot { width: 20px; height: 20px; border-radius: 99px; display: flex; align-items: center; justify-content: center; flex: none; box-sizing: border-box; background: #FFFFFF; border: 2px solid #E0D6C2; }
  .cl-tl-dot-done { background: var(--vt-accent); border-color: var(--vt-accent); color: var(--vt-on); }
  .cl-tl-dot-now { border-color: var(--vt-accent); }
  .cl-tl-heart { width: 8px; height: 8px; border-radius: 99px; background: var(--vt-accent); }
  @media (prefers-reduced-motion: no-preference) { .cl-tl-heart { animation: clPulse 1.2s ease infinite; } }
  .cl-tl-bar { width: 2.5px; flex: 1; min-height: 20px; background: #EDE4D3; }
  .cl-tl-bar-done { background: var(--vt-accent); }
  .cl-tl-body { padding-bottom: 15px; flex: 1; }
  .cl-tl-toprow { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }
  /* B43 — the recorded time of a proven step, set apart from its words. */
  .cl-tl-heure { margin-left: auto; font-size: 12px; font-weight: 600; color: #6F6355; font-feature-settings: 'tnum'; white-space: nowrap; }
  .cl-tl-t { font-size: 14px; }
  .cl-tl-t-done { font-weight: 700; }
  .cl-tl-t-now { font-weight: 800; }
  .cl-tl-t-future { font-weight: 500; color: #8A7D6B; }
  .cl-now-badge { background: var(--vt-accent); color: var(--vt-on); font-size: 9px; font-weight: 800; letter-spacing: .1em; padding: 3px 7px; border-radius: 99px; white-space: nowrap; }
  .cl-tl-d { margin-top: 2px; font-size: 12.5px; line-height: 1.45; color: #6F6355; }
  .cl-sim { margin-top: 12px; width: 100%; min-height: 46px; border-radius: 14px; border: 1.5px dashed #C9BDA3; background: transparent; color: #6F6355; font-weight: 600; font-size: 13px; transition: transform .15s; }
  .cl-sim:active { transform: scale(.98); }
  .cl-c7-actions { margin-top: 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .cl-c7-btn { min-height: 50px; border-radius: 14px; border: 1.5px solid #E5DCC9; background: #FFFFFF; color: #1C1710; font-weight: 700; font-size: 12.5px; transition: transform .15s; }
  .cl-c7-btn:active { transform: scale(.97); }
  /* « Signaler un problème » — danger affordance, gate-locked (Jamais θ). */
  .cl-c7-report { border-color: #D9A49C; color: #8C1D18; }
  .cl-cta-door { margin-top: 14px; }
  /* B43/B57 — how fresh the facts are, stated quietly under them. */
  .cl-c7-frais { margin-top: 10px; font-size: 12.5px; color: #6F6355; font-feature-settings: 'tnum'; }
  /* A second road under the primary one: full width, quiet, still a real 48 px target. */
  .cl-c7-plus { display: block; width: 100%; height: auto; min-height: 48px; margin-top: 10px; font-size: 13.5px; }

  /* ══ C8 — à la porte ══ */
  .cl-door-title { margin-top: 16px; font-family: var(--cld); font-weight: 800; font-size: 25px; line-height: 1.15; letter-spacing: -.02em; }
  .cl-door-sub { margin-top: 9px; font-size: 13.5px; line-height: 1.55; color: #4A3F33; }
  .cl-checklist { margin-top: 14px; padding: 4px 17px; border-radius: 20px; border: 1px solid #EDE4D3; background: #FFFFFF; box-shadow: 0 1px 2px rgba(28,22,15,.04); }
  .cl-check-row { display: flex; align-items: center; gap: 11px; padding: 13px 0; border-bottom: 1px solid #F3EDDE; }
  .cl-check-row:last-child { border-bottom: none; }
  .cl-check-row svg { flex: none; color: #0B5B47; }
  .cl-check-row span { font-size: 14px; font-weight: 600; }
  .cl-owing { margin-top: 12px; display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 14px 16px; border-radius: 16px; background: #F1E7D3; }
  .cl-owing span { font-size: 13.5px; font-weight: 600; }
  .cl-owing b { font-family: var(--cld); font-weight: 800; font-size: 18px; font-feature-settings: 'tnum'; white-space: nowrap; }
  /* REDESIGN-R4 B47 — accept and problem at EQUAL weight: one above the
     other, the same size, the same dress, only the ink tells them apart.
     The accept ink is the page's own (#1C1710), never the theme accent:
     Brique, Latérite and Dan Fani accents read red beside the danger red. */
  .cl-check-titre { margin-top: 18px; font-size: 11.5px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; color: #6F6355; }
  .cl-check-titre + .cl-checklist { margin-top: 8px; }
  .cl-door-garantie { margin-top: 10px; font-size: 12.5px; line-height: 1.5; color: #4A3F33; }
  .cl-door-paths { margin-top: 15px; display: grid; grid-template-columns: 1fr; gap: 10px; }
  .cl-door-good { min-height: 56px; padding-top: 8px; padding-bottom: 8px; border-radius: 16px; border: 1.5px solid #1C1710; background: #FFFFFF; color: #1C1710; font-family: var(--cld); font-weight: 700; font-size: 14.5px; transition: transform .15s; }
  .cl-door-good:disabled { opacity: .5; }
  .cl-door-good:active { transform: scale(.98); }
  /* « Signaler un problème » — danger à poids égal, gate-locked (Jamais θ, jamais ghost). */
  .cl-door-bad { min-height: 56px; padding-top: 8px; padding-bottom: 8px; border-radius: 16px; border: 1.5px solid #C4574B; background: #FFFFFF; color: #8C1D18; font-family: var(--cld); font-weight: 700; font-size: 14.5px; transition: transform .15s; }
  .cl-door-bad:active { transform: scale(.98); }
  .cl-c7-signaler { display: block; width: 100%; margin-top: 10px; }
  .cl-door-equal { margin-top: 11px; text-align: center; font-size: 12px; line-height: 1.5; color: #6F6355; }
  .cl-door-pay { padding: 44px 0 0; display: flex; flex-direction: column; align-items: center; text-align: center; }
  @media (prefers-reduced-motion: no-preference) { .cl-door-pay { animation: clIn .3s; } }
  .cl-report-title { margin-top: 16px; font-family: var(--cld); font-weight: 800; font-size: 23px; letter-spacing: -.02em; }
  .cl-report-sub { margin-top: 7px; font-size: 13.5px; line-height: 1.5; color: #4A3F33; }
  .cl-reasons { margin-top: 13px; display: flex; flex-direction: column; gap: 9px; }
  .cl-reason { display: flex; align-items: center; gap: 11px; width: 100%; padding: 15px; border-radius: 16px; border: 1.5px solid #E0D6C2; background: #FFFFFF; color: #1C1710; font-size: 14px; font-weight: 600; text-align: left; transition: transform .15s, background .2s; }
  .cl-reason:active { transform: scale(.98); }
  .cl-reason-on { border: 2px solid var(--vt-accent); background: var(--vt-soft); color: var(--vt-deep); }
  /* Note refus — danger, gate-locked. */
  .cl-report-note { margin-top: 14px; padding: 14px 16px; border-radius: 16px; background: #F8E1DE; color: #7E1A15; font-size: 13px; font-weight: 600; line-height: 1.55; }
  @media (prefers-reduced-motion: no-preference) { .cl-report-note { animation: clIn .3s; } }
  .cl-report-cta { margin-top: 13px; width: 100%; height: 54px; border-radius: 16px; border: none; background: #1C1710; color: #F6F0E4; font-family: var(--cld); font-weight: 700; font-size: 15px; transition: transform .15s; }
  .cl-report-cta:active { transform: scale(.98); }
  @media (prefers-reduced-motion: no-preference) { .cl-report-cta { animation: clIn .3s; } }

  /* ══ C9 — le code de remise ══ */
  .cl-code-hidden { padding: 56px 0 0; display: flex; flex-direction: column; align-items: center; text-align: center; color: #8D7C64; }
  .cl-code-dots { margin-top: 26px; font-family: var(--cld); font-weight: 800; font-size: 34px; letter-spacing: .28em; font-feature-settings: 'tnum'; }
  .cl-code-hidden-body { margin-top: 22px; font-size: 14px; line-height: 1.6; color: #4A3F33; max-width: 290px; }
  .cl-code-revealed { padding: 30px 0 0; display: flex; flex-direction: column; align-items: center; text-align: center; }
  .cl-code-overline { font-size: 10.5px; font-weight: 700; letter-spacing: .16em; color: #6F6355; }
  .cl-code-card { position: relative; margin-top: 14px; border: 2px solid #1C1710; border-radius: 22px; padding: 28px 36px; background: #FFFFFF; box-shadow: 0 18px 40px -16px rgba(28,22,15,.3); }
  /* R4 sizes: on a 320 px phone the card stood 1 px past the screen edge;
     the code itself must never be cut, so the side padding gives way. */
  @media (max-width: 359px) { .cl-code-card { padding-left: 20px; padding-right: 20px; } }
  @media (prefers-reduced-motion: no-preference) { .cl-code-card { animation: clPop .45s cubic-bezier(.2,.8,.2,1); } }
  .cl-code-tick { position: absolute; width: 12px; height: 12px; }
  .cl-code-tick-tl { top: 9px; left: 9px; border-top: 2px solid var(--vt-accent); border-left: 2px solid var(--vt-accent); }
  .cl-code-tick-tr { top: 9px; right: 9px; border-top: 2px solid var(--vt-accent); border-right: 2px solid var(--vt-accent); }
  .cl-code-tick-bl { bottom: 9px; left: 9px; border-bottom: 2px solid var(--vt-accent); border-left: 2px solid var(--vt-accent); }
  .cl-code-tick-br { bottom: 9px; right: 9px; border-bottom: 2px solid var(--vt-accent); border-right: 2px solid var(--vt-accent); }
  .cl-code-figure { font-family: var(--cld); font-weight: 800; font-size: 46px; letter-spacing: .12em; font-feature-settings: 'tnum'; white-space: nowrap; }
  .cl-code-proof { margin-top: 18px; font-weight: 700; font-size: 16px; }
  .cl-code-how { margin-top: 7px; font-size: 13.5px; line-height: 1.6; color: #4A3F33; max-width: 280px; }
  .cl-code-kept { margin-top: 20px; display: flex; align-items: center; gap: 8px; padding: 11px 15px; border-radius: 14px; background: #F1E7D3; color: #4A3F33; font-size: 12.5px; font-weight: 600; }
  .cl-code-kept svg { flex: none; }

  /* ══ C10 — merci (founder 2026-08-12: « close nicely … a thank you screen ») ══
     Borrowed wholesale from the C9 proof block's vocabulary — the same warm
     sand, the same radii, the same measure — because this is the same moment
     seen from the other side, and a bespoke look here would read as a
     different app congratulating her. Centred, generous, one CTA. */
  .cl-merci { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 34px 20px 26px; }
  .cl-merci-sceau { display: flex; align-items: center; justify-content: center; width: 68px; height: 68px; border-radius: 999px; background: #F1E7D3; color: #2F6B4F; }
  .cl-merci-titre { margin-top: 18px; font-weight: 800; font-size: 26px; letter-spacing: -.01em; }
  .cl-merci-corps { margin-top: 10px; font-size: 15px; line-height: 1.6; color: #4A3F33; max-width: 290px; }
  .cl-merci-preuve { margin-top: 18px; padding: 11px 15px; border-radius: 14px; background: #F1E7D3; color: #4A3F33; font-size: 12.5px; font-weight: 600; }
  .cl-merci .cl-cta { margin-top: 26px; width: 100%; }
  .cl-merci .cl-c7-commande { margin-top: 18px; width: 100%; text-align: left; }

  /* ══ C2 — sheet protections ══ */
  .cl-scrim { position: fixed; inset: 0; z-index: 60; background: rgba(24,18,11,.45); display: flex; align-items: flex-end; }
  @media (prefers-reduced-motion: no-preference) { .cl-scrim { animation: clFade .2s ease; } }
  .cl-sheet { background: #FCF9F2; width: 100%; max-width: 430px; margin: 0 auto; border-radius: 30px 30px 0 0; padding: 10px 22px 44px; max-height: 86%; overflow-y: auto; box-shadow: 0 -18px 50px rgba(24,18,11,.25); container: cl-ecran / inline-size; }
  @media (prefers-reduced-motion: no-preference) { .cl-sheet { animation: clUp .34s cubic-bezier(.32,.72,.25,1); } }
  /* R4 B30/B31 — the .cl-root prefix, as for the map face and the gallery: the
     address sheets are direct children of main, where the legacy kill rule
     « main.cl-root > div » (display: block) outranks one class, and the sheet
     rose to the top of the screen with no scrim left above it (driven red). */
  .cl-root .cl-scrim-feuille { display: flex; }
  /* R4 — the pack's 48 px thumb on every control the two sheets, the kept
     note and the « position non disponible » line carry. */
  .cl-feuille .cl-chip { height: 48px; }
  .cl-feuille .cl-rec-stop, .cl-feuille .cl-voice-done-play { height: 48px; }
  .cl-feuille .cl-voice-done-play { width: 48px; }
  .cl-feuille .cl-voice-rec, .cl-feuille .cl-voice-done { height: 60px; }
  .cl-feuille .cl-refaire { min-height: 48px; min-width: 48px; }
  .cl-voix-gardee .cl-zone-changer, .cl-zone-choisie .cl-zone-changer, .cl-geo-refus .cl-geo-retirer { min-height: 48px; }
  .cl-scrim.cl-scrim-feuille, .cl-sheet.cl-feuille { animation: none; }
  @media (prefers-reduced-motion: no-preference) {
    .cl-scrim.cl-scrim-feuille.cl-feuille-ouverture { animation: clFade .2s ease; }
    .cl-sheet.cl-feuille.cl-feuille-ouverture { animation: clUp .34s cubic-bezier(.32,.72,.25,1); }
  }
  .cl-grabber { width: 40px; height: 5px; border-radius: 99px; background: #DDD2BC; margin: 6px auto 16px; }
  .cl-sheet-title { font-family: var(--cld); font-weight: 800; font-size: 20px; letter-spacing: -.01em; }
  .cl-prot-row { margin-top: 16px; display: flex; gap: 13px; align-items: flex-start; }
  .cl-prot-row + .cl-prot-row { margin-top: 14px; }
  .cl-prot-ic { width: 38px; height: 38px; border-radius: 12px; background: var(--vt-soft); color: var(--vt-deep); display: flex; align-items: center; justify-content: center; flex: none; transition: background .3s, color .3s; }
  .cl-prot-t { font-weight: 700; font-size: 14.5px; }
  .cl-prot-d { margin-top: 2px; font-size: 13px; line-height: 1.5; color: #6F6355; }
  .cl-sheet-cta { margin-top: 18px; width: 100%; height: 52px; border-radius: 15px; border: none; background: var(--vt-accent); color: var(--vt-on); font-family: var(--cld); font-weight: 700; font-size: 15px; transition: transform .15s; }
  .cl-sheet-cta:active { transform: scale(.98); }

  /* ══ TOASTS ══ */
  /* ANNONCES-1 — the one line a screen reader reads a short note from
     (src/annonce.ts), on every page: out of sight, still read. */
  .sp-annonce { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
  .cl-toasts { position: fixed; top: 66px; left: 0; right: 0; z-index: 80; display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; }
  .cl-toast { background: #1C1710; color: #F6F0E4; font-size: 13px; font-weight: 600; padding: 12px 17px; border-radius: 99px; max-width: 86%; box-shadow: 0 12px 30px rgba(0,0,0,.35); }
  @media (prefers-reduced-motion: no-preference) { .cl-toast { animation: clToast .25s cubic-bezier(.2,.8,.2,1); } }

  /* ══ GALERIE PHOTOS (RESELLER-UX-2 item 4 — founder order on his own C1) ══
     Full-screen over solid ink (photography on a dark field; no translucency to
     shimmer on a low-end GPU). Nav targets ≥44px; the counter is tabular. The
     frame's affordance: cursor + the photo-count pill when more than one. */
  .cl-photo[data-action="photo-galerie"] { cursor: pointer; }
  .cl-photo-count {
    position: absolute; right: 10px; bottom: 10px;
    background: rgba(28,23,16,.72); color: #F4EFE6;
    font-family: var(--clt); font-size: 11.5px; font-weight: 700;
    padding: 4px 10px; border-radius: 999px; letter-spacing: .2px;
    font-variant-numeric: tabular-nums;
  }
  /* REDESIGN-R4 B09 — the .cl-root prefix, as for the map face: the gallery
     is a direct child of main, where the legacy kill rule « main.cl-root > div »
     (display: block) outranked one class. The column never formed, so the
     photo stopped at its own size and the buttons rode up under it instead of
     sitting at the bottom (found by the swipe walk: a 1px-high scene). */
  .cl-root .cl-galerie {
    position: fixed; inset: 0; z-index: 60; background: #1C1710;
    display: flex; flex-direction: column; gap: 0; container: cl-ecran / inline-size;
  }
  @media (prefers-reduced-motion: no-preference) { .cl-galerie { animation: clFade .18s ease; } }
  /* DIAPO-C1 (SP2.3) — the slideshow's whole motion: a short fade as each photo
     lands. The swap patches the ONE <img> in place (the flow toggles this class
     off and on with a style flush on that node, so the animation replays there
     and nowhere else — the screen is never rebuilt for a swap). Opacity only. */
  @media (prefers-reduced-motion: no-preference) { .cl-photo-img.cl-diapo { animation: clFade .35s ease; } }
  .cl-galerie-top {
    display: flex; align-items: center; justify-content: space-between;
    gap: 12px; padding: max(16px, env(safe-area-inset-top)) 16px 10px;
  }
  .cl-galerie-titre {
    color: #F4EFE6; font-family: var(--clt); font-size: 14px; font-weight: 700;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .cl-galerie-fermer {
    min-height: 48px; padding: 0 16px; border-radius: 12px;
    background: none; border: 1.5px solid #F4EFE6; color: #F4EFE6;
    font-family: var(--clt); font-size: 13px; font-weight: 700; cursor: pointer;
  }
  /* REDESIGN-R4 B09 — a sideways swipe belongs to the gallery (next / previous
     photo), so the browser keeps only vertical pan and pinch here; otherwise it
     would claim the gesture and cancel the pointer before it ends. Nothing in
     the scene can be selected either: a swipe made with a mouse selected the
     photo, and the next swipe then DRAGGED that selection, which cancels the
     pointer — the page did not turn. */
  .cl-galerie-scene {
    flex: 1; display: flex; align-items: center; justify-content: center; min-height: 0;
    touch-action: pan-y pinch-zoom; -webkit-user-select: none; user-select: none;
  }
  .cl-galerie-img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
  /* The count above, the two buttons under it sharing the row. With the count
     between them, all three broke in two (« 3 sur / 4 ») on a 360 px phone,
     the most common one. */
  .cl-galerie-bas {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: center;
    gap: 8px; padding: 10px 12px max(22px, env(safe-area-inset-bottom));
  }
  .cl-galerie-nav {
    min-height: 48px; padding: 0 10px; flex: 1 1 auto; max-width: 240px; border-radius: 12px;
    background: none; border: 1.5px solid #F4EFE6; color: #F4EFE6;
    font-family: var(--clt); font-size: 13px; font-weight: 700; cursor: pointer; white-space: nowrap;
  }
  .cl-galerie-nav:disabled { opacity: .35; cursor: default; }
  .cl-galerie-compteur {
    order: -1; flex: 1 0 100%; text-align: center; white-space: nowrap;
    color: #F4EFE6; font-family: var(--clt); font-size: 12.5px; font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  /* The phone held sideways: the row is wide enough for the three, and height
     is what is short, so the count goes back between the buttons and the photo
     takes its line. In letters, not pixels: with big text it stays above. */
  @container cl-ecran (min-width: 28em) {
    .cl-galerie-compteur { order: 0; flex: 0 0 auto; padding: 0 6px; }
  }

  /* ══ R4 SIZES — VERY BIG TEXT (pack R4-30: « 200 % text ») ══

     Chrome on Android turns the phone's text size into a page zoom: at 200 %
     a 360 px phone lays the page out on 180 px, a 320 px phone on 160 px.
     Other browsers and in-app views grow the letters and keep the width. Both
     end the same way: far fewer letters fit on a line. Two rules answer it,
     and neither can touch a phone at its normal size.

     1 · Under 260 px the flow's own ×1.15 magnification gives way: the phone
     already magnifies, and the two together left 156 px for every sentence.
     No phone is that narrow at its normal size (the smallest we serve is 320). */
  @media (max-width: 259px) {
    .cl-root { zoom: 1; }
    .cl-screen { padding-left: 12px; padding-right: 12px; }
    .cl-sheet, .cl-geo-sheet { padding-left: 14px; padding-right: 14px; }
  }
  /* 2 · When a screen is narrower than 14 of its own letters (about 224 px at
     normal text; the narrowest normal screen measures 238), the screen is in
     big text: welds give way, rows that held a label and an amount side by
     side let the amount go under, chips and titles wrap, the step names stack.
     Measured in letters, not pixels, so it follows the text size wherever it
     comes from. A browser without container queries keeps today's layout. */
  @container cl-ecran (max-width: 14em) {
    :where(.cl-screen, .cl-sheet, .cl-geo-sheet) * { overflow-wrap: break-word; hyphens: auto; }
    /* …but a name, a step title or a chip is never cut by a hyphen: it moves
       whole. The big centred titles (« Commande confirmée. ») keep the hyphen:
       a word wider than the phone is better cut « Com-mande » than « Command e ». */
    .cl-shopname, .cl-vendu, .cl-prodtitle, .cl-c7-nom, .cl-panier-nom, .cl-bill-article,
    .cl-steptitle, .cl-sheet-title, .cl-tl-titre, .cl-tl-t, .cl-sub-title, .cl-opt-title,
    .cl-now-badge, .cl-reco, .cl-variant, .cl-pb-pill, .cl-rail-lab { hyphens: manual; }
    .cl-root .cl-bill-row b, .cl-root .cl-bill-total b, .cl-root .cl-owing b { flex: 0 1 auto; min-width: 0; white-space: normal; overflow-wrap: normal; text-align: right; }
    /* The total's figure never splits, so it shrinks with the screen instead:
       « 1 262 500 » in its own face needs 104 px of the 100 a 320 px phone
       leaves it at 200 % (Chrome lays that phone out on 160 px). */
    .cl-root .cl-bill-total b { font-size: min(22px, 15cqi); }
    .cl-nb::after { content: '\\200B'; }
    .cl-reconcile-promesse, .cl-redite-fin, .cl-titre-fin, .cl-envoi-fin, .cl-prov-cle,
    .cl-variant, .cl-pb-pill, .cl-now-badge, .cl-code-figure { white-space: normal; }
    .cl-root .cl-ecouter { white-space: normal; text-align: left; }
    /* A neighbourhood's name (« Zone industrielle de Kossodo ») goes on two
       lines inside its chip, which grows; one word wider than the chip
       (« Toudoubwéogo » on 160 px) is cut inside it, never past the screen.
       The sheet's chips keep 48 px. */
    .cl-chips .cl-chip { white-space: normal; overflow-wrap: anywhere; height: auto; min-height: 44px; max-width: 100%; padding: 6px 11px; }
    .cl-feuille .cl-chips .cl-chip { min-height: 48px; }
    /* Each protection: its icon above its words, which then get the sheet's width. */
    .cl-prot-row { flex-direction: column; gap: 8px; }
    /* C1 — her name keeps the room beside the avatar; the shield goes under. */
    .cl-head { flex-wrap: wrap; row-gap: 8px; }
    .cl-idcol { flex: 1 1 6em; }
    .cl-head .cl-shield { margin-left: auto; }
    .cl-pb-amount { flex-wrap: wrap; }
    .cl-steptitle { flex: 1 1 auto; min-width: 0; }
    .cl-voix-top { flex-wrap: wrap; }
    /* The three step names: one under the other's end, never on top of it. */
    .cl-rail-lab { display: flex; flex-wrap: wrap; column-gap: 1.2em; row-gap: 2px; }
    /* A label and its amount: side by side while both fit, the amount under
       the label (still on the right) when they do not. Never letter by letter. */
    .cl-bill-row, .cl-bill-total, .cl-owing, .cl-opt-row { flex-wrap: wrap; }
    .cl-bill-row b, .cl-bill-total b, .cl-owing b, .cl-opt-fee { margin-left: auto; }
    .cl-revue-ligne { flex-direction: column; align-items: stretch; gap: 2px; }
    .cl-revue-v { text-align: left; }
    .cl-ligne { flex-wrap: wrap; }
    .cl-ligne-col { flex: 1 1 7em; }
    .cl-c7-actions { grid-template-columns: minmax(0, 1fr); }
    /* The real road (her quartier kept, the panier, Séra's delivery card): a
       name keeps a readable width and what sits beside it goes under, on the
       right; the three proofs stack. */
    .cl-zone-choisie, .cl-panier-ligne, .cl-panier-recap-ligne { flex-wrap: wrap; }
    .cl-zone-choisie-col, .cl-panier-nom { flex: 1 1 7em; }
    .cl-zone-choisie .cl-zone-changer, .cl-panier-prix, .cl-panier-suivre { margin-left: auto; }
    .cl-course .cl-opt-row { padding-right: 0; }
    .cl-course-col { flex: 1 1 7em; }
    .cl-course-preuves { grid-template-columns: minmax(0, 1fr); }
    /* The photos: the two buttons go one under the other; the photo keeps the room. */
    .cl-galerie-bas { gap: 4px 8px; padding-top: 6px; padding-bottom: max(12px, env(safe-area-inset-bottom)); }
  }

  /* ══ MOTION (§5 — pixel keyframes; reduced-motion coupe tout) ══ */
  @keyframes clIn { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes clUp { from { opacity: .4; transform: translateY(44px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes clFade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes clToast { from { opacity: 0; transform: translateY(-14px) scale(.96); } to { opacity: 1; transform: translateY(0) scale(1); } }
  @keyframes clShimmer { 0% { background-position: -320px 0; } 100% { background-position: 320px 0; } }
  @keyframes clPulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
  @keyframes clPop { 0% { transform: scale(.6); opacity: 0; } 60% { transform: scale(1.06); } 100% { transform: scale(1); opacity: 1; } }
  @keyframes clBar { 0% { transform: scaleX(0); transform-origin: left; } 55% { transform: scaleX(1); transform-origin: left; } 56% { transform-origin: right; } 100% { transform: scaleX(0); transform-origin: right; } }
`;
