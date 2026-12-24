import {
  shopPlusTheme as theme,
  type,
  money,
  spacing,
  radius,
  touch,
  motion,
  interaction,
  band,
  skeleton,
  landmark,
} from '@platform/ui-tokens/legacy';
import { shopR4Colour, shopR4Layout, shopR4Radius, shopR4TouchTarget, shopR4Typography } from '@platform/ui-tokens/shop-r4';
import { vitrineSlugFromPath, signedProductSlugFromPath, recordVitrineArrival, vitrineHref, deployBaseFromPath } from './vitrine-link';
import { mountCadeau } from './cadeau';
import { garderDoubleTape } from './double-tape';
import { demoStorefrontPort, focusPosition, petite, resolveStorefrontPort, VitrineOffline, VitrinePause } from './vitrine/profile';
import { harnessProfil, monterArticleAbsent, monterAttenteVitrine, mountVitrine, type VitrineEtat } from './vitrine/flows';
import { enteteOverride } from './vitrine/entetes';
import { avantDelai, ENTETE_DELAI_MS } from './vitrine/entetes/registry';
import { ENT_STYLES } from './vitrine/entries';
import { createCliente, type ClienteEcran } from './cliente/flow';

/**
 * ═══ ONE MOUNTED FLOW AT A TIME, AND THE OLD ONE IS STOPPED ═══
 *
 * `createCliente` registers a `visibilitychange` listener and runs a delivery
 * watch that now HOLDS instead of expiring. Mounting a second flow without
 * stopping the first therefore left the first one polling the service every
 * twenty seconds, for ever, into a container already removed from the page —
 * the ordinary case being « Ma commande » tapped over a product page,
 * which doubles her data and battery cost on exactly the phone this app is for.
 *
 * So every mount goes through {@link monterCliente}, which stops whatever was
 * mounted before it.
 */
let arreterCliente: (() => void) | null = null;

function monterCliente(...args: Parameters<typeof createCliente>): void {
  arreterCliente?.();
  arreterCliente = createCliente(...args);
}
import { clienteProduit, clienteProduitReel, composeQuote, harnessFrancs } from './cliente/seed';
import { commandIdFor, commandeGardee, commandesGardees, forgetRequestKey, garderCommande, garderEnvoi, lireEnvoi, localStorageOrUndefined, oublierCommande, oublierPorte, orderCommandIdFor, porteGardee, requestKeyFor, resolveQuotePort, resolveSuiviCadeau, verdictBande, villeDe, type CommandeGardee, type EnvoiGarde } from './cliente/quote-port';
import { SUIVI } from './cliente/screens';
import { monterMesArticles, monterMesCommandes, monterPanier } from './cliente/panier-montage';
import { garderPanierPaye, oublierPanierPaye, panierPaye, paniersPayes, resolveSuiviArticle, type PanierPaye } from './cliente/panier-port';
import { t } from './i18n';
import { DOOR_GRACE_DEMANDEE_MS, fetchClienteQuote, MODES_WIRE, relanceArticle, type QuoteBase, type QuoteFetch } from './cliente/quote-model';
import { LISTE_TOKEN, resolveListePort } from './vitrine/liste';
import { productFromSeed, seedProduct } from './vitrine/catalog';
import { CLIENTE_STYLES } from './cliente/styles';
import { COMPTE_STYLES } from './compte/styles';
import { VITRINE_THEMES, type VitrineThemeKey } from './vitrine/themes';
// The Faso Premium face substrate (six @font-face, WO-FP STEP 0) — injected as
// raw CSS so './fonts/…' stays document-relative (the Archivo pattern; correct
// under base './' at the root and under any sub-path).
import fontsCss from './fonts.css?raw';
import { monterRacine } from './racine-view';
import { resolveComptePort } from './compte/port';
import { BANDES_COMMANDE, creerRattacheur, lierLesCommandesDues, monterBandeCompte, monterEntreeCompte } from './compte/entree';
import { creerSynchroArticles } from './compte/articles';
import type { LectureBoutique } from './compte/ecrans';
import { observerPanier } from './vitrine/panier';
import { observerFavoris } from './vitrine/favorites';
import { vignette } from './vitrine/render';
import { COMMANDES_OUBLIEES, sessionActive } from './compte/garde';
import { icon } from './icons';
import { iconBag } from './vitrine/icons';
import type { StorefrontProfilePort } from './vitrine/profile';

/**
 * The buyer PWA shell (WO-5.3 chrome). The legacy Grand Teint demo params
 * (journey/skeleton/order/checkout) are RETIRED and un-generatable — the
 * vitrine.test source scan locks the retired route out of src/ forever.
 * Every colour, dimension, radius
 * and duration is a Grand Teint token resolved to a CSS custom property; the
 * style sheet carries NO hardcoded colour and no dimension outside the token
 * vars (the ui-scan test proves it — the only literal dimension is a 1px
 * hairline, and exactly one cubic-bezier approximates motion.springSoft, whose
 * duration IS the token var).
 *
 * Font: Archivo variable, font-display:optional so first paint never waits —
 * system-ui renders immediately and the real face swaps in only inside the
 * optional window (CLS=0 by construction: optional never swaps mid-page). The
 * woff2 is WO-5.1's substrate at public/fonts/archivo-latin-var.woff2 (served
 * document-relative as ./fonts/…, correct under base:'./' at the root or a sub-path);
 * the font-load e2e proves it responds 200 and the Archivo face actually loads
 * (document.fonts resolves) — a wrong path fails LOUD there, never silently.
 */

// DOUBLE-TAPE-1 — before any screen adds its own listener.
garderDoubleTape(window);

const root = document.documentElement;
const px = (n: number): string => `${n}px`;
const ms = (n: number): string => `${n}ms`;

// Colours — one loop over the merged shared+shop palette (`.colours`, British).
for (const [name, value] of Object.entries(theme.colours)) {
  root.style.setProperty(`--c-${name}`, value);
}
root.style.setProperty('--skeleton-bg', skeleton.bg);
// REDESIGN-R4 — the Modern Indigo chrome (pack ch.3) for the GENERIC buyer
// screens only: the front door, the account screens and system states. A
// boutique keeps its own palette (--vt-*), never these.
for (const [name, value] of Object.entries(shopR4Colour)) {
  root.style.setProperty(`--r4-${name}`, value);
}

// Spacing scale 4/8/12/16/24/34.
root.style.setProperty('--sp-xs', px(spacing.xs));
root.style.setProperty('--sp-sm', px(spacing.sm));
root.style.setProperty('--sp-md', px(spacing.md));
root.style.setProperty('--sp-lg', px(spacing.lg));
root.style.setProperty('--sp-xl', px(spacing.xl));
root.style.setProperty('--sp-xxl', px(spacing.xxl));

// Radius — buttons/chips/pill; boxes and cards are radius 0 (used inline).
root.style.setProperty('--r-button', px(radius.button));
root.style.setProperty('--r-chip', px(radius.chip));
root.style.setProperty('--r-pill', px(radius.pill));

// Type scale sizes + the letterspacing of the caps labels.
root.style.setProperty('--t-labelXS', px(type.scale.labelXS.size));
root.style.setProperty('--t-label', px(type.scale.label.size));
root.style.setProperty('--t-labelLG', px(type.scale.labelLG.size));
root.style.setProperty('--t-caption', px(type.scale.caption.size));
root.style.setProperty('--t-body', px(type.scale.body.size));
root.style.setProperty('--t-row', px(type.scale.row.size));
root.style.setProperty('--t-title', px(type.scale.title.size));
root.style.setProperty('--t-titleLG', px(type.scale.titleLG.size));
root.style.setProperty('--t-display', px(type.scale.display.size));
root.style.setProperty('--ls-labelXS', px(type.scale.labelXS.ls));
root.style.setProperty('--ls-label', px(type.scale.label.ls));
root.style.setProperty('--ls-labelLG', px(type.scale.labelLG.ls));

// Money — l'argent en majesté.
root.style.setProperty('--m-hero', px(money.amountScale.hero.size));
root.style.setProperty('--m-page', px(money.amountScale.page.size));
root.style.setProperty('--m-section', px(money.amountScale.section.size));
root.style.setProperty('--m-row', px(money.amountScale.row.size));
root.style.setProperty('--m-reconcile', px(money.reconcileLine.size));
root.style.setProperty('--ls-reconcile', px(money.reconcileLine.ls));

// Landmark — le repère, pas l'adresse.
root.style.setProperty('--lm-repere', px(landmark.repere.size));
root.style.setProperty('--lm-zone', px(landmark.zone.size));
root.style.setProperty('--ls-zone', px(landmark.zone.ls));
root.style.setProperty('--lm-border', px(landmark.cardBorderPx));

// Interaction — structural selection + press/skeleton feedback.
root.style.setProperty('--hair-mid', px(interaction.hairline.medium));
root.style.setProperty('--hair-strong', px(interaction.hairline.strong));
root.style.setProperty('--accent-edge', px(interaction.accentEdgePx));
root.style.setProperty('--sel-border', px(interaction.selectedBorderPx));
root.style.setProperty('--tick-size', px(interaction.cornerTick.sizePx));
root.style.setProperty('--tick-stroke', px(interaction.cornerTick.strokePx));
root.style.setProperty('--tick-inset', px(interaction.cornerTick.insetPx));
root.style.setProperty('--sel-mark', px(interaction.selectedMark.sizePx));
root.style.setProperty('--press-scale', `${interaction.pressScale}`);
root.style.setProperty('--pressed-opacity', `${interaction.pressedOpacity}`);
root.style.setProperty('--disabled-opacity', `${interaction.disabledOpacity}`);
root.style.setProperty('--skeleton-floor', `${interaction.skeletonPulseFloor}`);

// Band · touch · motion.
root.style.setProperty('--theme-strip', px(band.themeStripPx));
root.style.setProperty('--touch', px(touch.minTargetPx));
root.style.setProperty('--touch-gap', px(touch.minGapPx));
root.style.setProperty('--motion-standard', ms(motion.standardMs));
root.style.setProperty('--motion-quick', ms(motion.quickMs));
root.style.setProperty('--motion-instant', ms(motion.instantMs));
root.style.setProperty('--skeleton-pulse', ms(skeleton.pulseMs));

// Icon display sizes drawn from the spacing scale (no fresh literals).
root.style.setProperty('--icon', px(spacing.xl));
root.style.setProperty('--icon-sm', px(spacing.lg));

const fontsStyle = document.createElement('style');
fontsStyle.setAttribute('data-faso-fonts', '');
fontsStyle.textContent = fontsCss;
document.head.appendChild(fontsStyle);

const entStyle = document.createElement('style');
entStyle.setAttribute('data-vitrine-entries', '');
entStyle.textContent = ENT_STYLES;
document.head.appendChild(entStyle);

const style = document.createElement('style');
style.textContent = `
  @font-face {
    font-family: 'Archivo';
    font-display: optional;
    src: url('./fonts/archivo-latin-var.woff2') format('woff2');
    font-weight: 400 900;
    font-stretch: 75% 125%;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--c-paper);
    color: var(--c-ink);
    font-family: 'Archivo', system-ui, sans-serif;
    font-size: var(--t-body);
    line-height: ${type.scale.body.lh};
    -webkit-font-smoothing: antialiased;
  }
  /* AppHeader — quiet ink wordmark + the 4 px theme strip (the brand mark). */
  header {
    padding: var(--sp-md) var(--sp-lg);
    border-bottom: var(--theme-strip) solid var(--c-themeStrip);
  }
  h1 {
    margin: 0;
    color: var(--c-ink);
    font-size: var(--t-labelLG);
    font-weight: ${type.scale.labelLG.wght};
    letter-spacing: var(--ls-labelLG);
    text-transform: uppercase;
  }
  main { padding: var(--sp-lg); display: grid; gap: var(--sp-lg); }
  h2 {
    margin: 0;
    font-size: var(--t-title);
    font-weight: ${type.scale.title.wght};
    line-height: ${type.scale.title.lh};
  }
  h3 { display: flex; align-items: center; gap: var(--sp-sm); }
  .empty-state {
    background: var(--c-surfaceMuted);
    border: var(--hair-mid) solid var(--c-hairlineStrong);
    padding: var(--sp-xl);
    color: var(--c-body);
    font-size: var(--t-body);
  }
  /* Offline is a designed state: a full-width ink band, never an alert. */
  .offline-banner {
    margin: 0;
    background: var(--c-ink);
    color: var(--c-onInk);
    font-size: var(--t-label);
    font-weight: ${type.scale.label.wght};
    letter-spacing: var(--ls-label);
    padding: var(--sp-sm) var(--sp-lg);
  }
  .journey-screen > section, .journey-screen > div { display: grid; gap: var(--sp-lg); }
  main > div { display: grid; gap: var(--sp-lg); }
  .order-view { display: grid; gap: var(--sp-lg); }
  @media (prefers-reduced-motion: no-preference) {
    .journey-screen { animation: screen-in var(--motion-standard) cubic-bezier(0.2, 0.8, 0.25, 1); }
    @keyframes screen-in { from { opacity: 0; transform: translateY(var(--sp-sm)); } }
    .rec-dot { animation: dot-pulse var(--skeleton-pulse) ease-in-out infinite; }
    .skeleton-fill, .skeleton-line { animation: skeleton-pulse var(--skeleton-pulse) ease-in-out infinite; }
    @keyframes dot-pulse { 50% { opacity: var(--skeleton-floor); } }
    @keyframes skeleton-pulse { 50% { opacity: var(--skeleton-floor); } }
  }
  /* Quiet back step + tertiary links. */
  .link-quiet {
    border: 0; background: none; color: var(--c-primaryStrong);
    font-size: var(--t-labelXS); font-weight: ${type.scale.labelXS.wght};
    letter-spacing: var(--ls-labelXS); text-transform: uppercase;
    text-decoration: underline; text-underline-offset: var(--sp-xs);
    min-height: var(--touch); text-align: left; padding: 0;
    display: inline-flex; align-items: center; gap: var(--sp-xs);
  }
  .back-step { display: inline-flex; padding: var(--sp-sm) 0; }
  .back-icon { width: var(--icon-sm); height: var(--icon-sm); transform: scaleX(-1); }
  /* Buttons: one primary per screen; problem paths equal-weight. */
  .primary-action {
    min-height: var(--touch); border: 0; border-radius: var(--r-button);
    background: var(--c-ink); color: var(--c-onInk);
    font-size: var(--t-label); font-weight: ${type.scale.label.wght};
    letter-spacing: var(--ls-label); text-transform: uppercase;
    padding: var(--sp-md) var(--sp-lg);
    display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-sm);
  }
  .primary-action:active { opacity: var(--pressed-opacity); }
  .secondary-action {
    min-height: var(--touch); border: var(--hair-mid) solid var(--c-hairlineStrong);
    background: var(--c-paper); color: var(--c-ink);
    font-size: var(--t-label); font-weight: ${type.scale.label.wght};
    letter-spacing: var(--ls-label); text-transform: uppercase;
    padding: var(--sp-sm) var(--sp-lg);
    display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-sm);
  }
  .problem-path { border-color: var(--c-danger); color: var(--c-danger); }
  .action-row { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-md); }
  .action.action-equal {
    min-height: var(--touch);
    border: var(--hair-mid) solid var(--c-ink);
    background: var(--c-paper);
    color: var(--c-ink);
    font-size: var(--t-label); font-weight: ${type.scale.label.wght};
    letter-spacing: var(--ls-label); text-transform: uppercase;
    padding: var(--sp-sm) var(--sp-md);
    display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-sm);
  }
  .tracking-actions { display: grid; gap: var(--sp-md); justify-items: start; }
  .btn-icon { width: var(--icon-sm); height: var(--icon-sm); flex: none; }
  /* C1 — the premium photo frame + corner ticks + PriceBand. */
  .product-photo-frame { margin: 0; display: grid; gap: var(--sp-sm); }
  .product-photo {
    position: relative; overflow: hidden;
    border: var(--hair-mid) solid var(--c-hairlineStrong); background: var(--c-sand);
    aspect-ratio: 4 / 5;
  }
  .product-photo svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .product-photo-initial {
    position: absolute; inset: 0; display: grid; place-items: center;
    font-size: var(--m-hero); font-weight: ${money.amountScale.hero.wght};
    color: var(--c-primaryStrong);
  }
  .tick { position: absolute; width: var(--tick-size); height: var(--tick-size); border: 0 solid var(--c-ink); }
  .tick-tl { top: var(--tick-inset); left: var(--tick-inset); border-top-width: var(--tick-stroke); border-left-width: var(--tick-stroke); }
  .tick-tr { top: var(--tick-inset); right: var(--tick-inset); border-top-width: var(--tick-stroke); border-right-width: var(--tick-stroke); }
  .tick-bl { bottom: var(--tick-inset); left: var(--tick-inset); border-bottom-width: var(--tick-stroke); border-left-width: var(--tick-stroke); }
  .tick-br { bottom: var(--tick-inset); right: var(--tick-inset); border-bottom-width: var(--tick-stroke); border-right-width: var(--tick-stroke); }
  .photo-caption {
    margin: 0; font-size: var(--t-caption); color: var(--c-muted);
    line-height: ${type.scale.caption.lh};
  }
  .reseller-line { margin: 0; font-size: var(--t-body); display: flex; align-items: center; gap: var(--sp-sm); flex-wrap: wrap; }
  .reseller-name { font-weight: ${type.scale.bodyStrong.wght}; }
  .verified-badge {
    color: var(--c-success); font-size: var(--t-labelXS);
    font-weight: ${type.scale.labelXS.wght}; letter-spacing: var(--ls-labelXS);
    text-transform: uppercase;
    background: var(--c-successTint); border: 1px solid var(--c-success);
    padding: var(--sp-xs) var(--sp-sm);
  }
  .product-name { font-size: var(--t-titleLG); font-weight: ${type.scale.titleLG.wght}; line-height: ${type.scale.titleLG.lh}; }
  /* PriceBand — the signature money moment. */
  .price-band {
    display: grid; grid-template-columns: 1fr auto; align-items: center;
    column-gap: var(--sp-md);
    background: var(--c-primary); color: var(--c-onPrimary);
    padding: var(--sp-md) var(--sp-lg);
  }
  .price-band-label {
    grid-column: 1; font-size: var(--t-labelXS); font-weight: ${type.scale.labelXS.wght};
    letter-spacing: var(--ls-labelXS); text-transform: uppercase; color: var(--c-primarySoft);
  }
  .price-band-note {
    grid-column: 2; grid-row: 1 / span 2; align-self: center; text-align: right;
    max-inline-size: 38%; font-size: var(--t-caption); color: var(--c-primarySoft);
    line-height: ${type.scale.caption.lh};
  }
  .fcfa-hero {
    grid-column: 1; margin: 0; white-space: nowrap;
    font-size: var(--m-page); line-height: ${money.amountScale.page.lh};
    font-weight: ${money.amountScale.page.wght}; font-variant-numeric: tabular-nums;
    color: var(--c-onPrimary);
  }
  .trust-row { display: flex; gap: var(--sp-sm); flex-wrap: wrap; }
  .trust-chip {
    font-size: var(--t-labelXS); font-weight: ${type.scale.labelXS.wght};
    letter-spacing: var(--ls-labelXS); text-transform: uppercase;
    color: var(--c-ink); background: var(--c-paper);
    border: 1px solid var(--c-hairlineStrong); border-radius: var(--r-chip);
    padding: var(--sp-xs) var(--sp-sm);
  }
  /* C1 skeleton — clones the exact boxes (CLS = 0). */
  .skeleton-fill { background: var(--skeleton-bg); border-radius: var(--r-chip); }
  .product-photo.skeleton-fill { border-color: var(--c-hairline); }
  .skeleton-line { display: block; height: var(--t-body); background: var(--skeleton-bg); border-radius: var(--r-chip); }
  .skeleton-line-mid { width: 55%; }
  .skeleton-line-wide { width: 78%; }
  .skeleton-line-band { height: var(--m-page); width: 60%; }
  .price-band-skeleton { background: var(--c-sand); }
  .product-page-skeleton .primary-action { min-height: var(--touch); }
  /* C3 — the landmark capture form. */
  .step-line { margin: 0; color: var(--c-muted); font-size: var(--t-labelXS); font-weight: ${type.scale.labelXS.wght}; letter-spacing: var(--ls-labelXS); text-transform: uppercase; }
  .field { display: grid; gap: var(--sp-xs); }
  .field-label { margin: 0; font-size: var(--t-labelXS); font-weight: ${type.scale.labelXS.wght}; letter-spacing: var(--ls-labelXS); text-transform: uppercase; color: var(--c-muted); }
  .field-input {
    min-height: var(--touch); border: var(--hair-mid) solid var(--c-hairlineStrong);
    background: var(--c-paper); color: var(--c-ink);
    font-size: var(--t-body); padding: var(--sp-sm) var(--sp-md);
  }
  .field-repere { font-weight: ${type.scale.bodyStrong.wght}; }
  .chips { display: flex; gap: var(--sp-sm); flex-wrap: wrap; }
  .chip {
    min-height: var(--touch); border: 1px solid var(--c-hairlineStrong);
    background: var(--c-paper); color: var(--c-ink);
    font-size: var(--t-body); padding: var(--sp-sm) var(--sp-lg);
  }
  .chip-on { border: var(--sel-border) solid var(--c-ink); background: var(--c-sand); font-weight: ${type.scale.bodyStrong.wght}; }
  .quiet-line { margin: 0; color: var(--c-body); font-size: var(--t-caption); line-height: ${type.scale.caption.lh}; }
  .voice-note { display: grid; gap: var(--sp-sm); background: var(--c-surfaceMuted); border: var(--hair-mid) solid var(--c-hairlineStrong); padding: var(--sp-lg); }
  .voice-action { justify-self: start; }
  .listen-icon { width: var(--icon-sm); height: var(--icon-sm); color: var(--c-primaryStrong); flex: none; }
  .rec-dot { width: var(--sp-sm); height: var(--sp-sm); border-radius: var(--r-pill); background: var(--c-danger); display: inline-block; }
  /* Status chips — never a green lie before server truth. */
  .status-chip {
    margin: 0; display: inline-flex; align-items: center; gap: var(--sp-sm);
    font-size: var(--t-labelXS); font-weight: ${type.scale.labelXS.wght};
    letter-spacing: var(--ls-labelXS); text-transform: uppercase;
    border: 1px solid currentColor; border-radius: var(--r-chip);
    padding: var(--sp-xs) var(--sp-sm); justify-self: start;
  }
  .status-ok { color: var(--c-success); }
  .status-pending { color: var(--c-warning); }
  .status-info { color: var(--c-primaryStrong); }
  .status-muted { color: var(--c-muted); }
  /* C4 — Séra's quote as OptionCards; selection is structural (accent edge). */
  .delivery-quote .quote-table { display: grid; gap: var(--sp-sm); }
  .quote-row {
    position: relative; min-height: var(--touch);
    display: flex; justify-content: space-between; align-items: center; gap: var(--sp-sm);
    border: var(--hair-mid) solid var(--c-hairlineStrong); background: var(--c-paper);
    color: var(--c-ink); font-size: var(--t-body);
    padding: var(--sp-md) var(--sp-lg); text-align: left;
  }
  .quote-label { font-weight: ${type.scale.bodyStrong.wght}; }
  .quote-row-on { border: var(--sel-border) solid var(--c-ink); padding-left: var(--sp-xl); }
  .quote-row-on::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: var(--accent-edge); background: var(--c-primary); }
  .quote-row-on::after { content: ''; position: absolute; top: 0; right: 0; width: var(--sel-mark); height: var(--sel-mark); background: var(--c-ink); }
  /* Money figures — tabular, confident. */
  .fcfa-figure { margin: 0; font-size: var(--m-page); line-height: ${money.amountScale.page.lh}; font-weight: ${money.amountScale.page.wght}; font-variant-numeric: tabular-nums; }
  .fcfa-figure-inline { font-weight: ${money.amountScale.row.wght}; font-variant-numeric: tabular-nums; }
  .fcfa-line { margin: 0; font-size: var(--t-body); display: flex; justify-content: space-between; gap: var(--sp-sm); }
  .reconcile-line { margin: 0; text-align: right; font-size: var(--m-reconcile); font-weight: ${money.reconcileLine.wght}; letter-spacing: var(--ls-reconcile); font-variant-numeric: tabular-nums; color: var(--c-body); }
  /* C5 — the two-option checkout (HairlineBoxes). */
  .checkout-view { display: grid; gap: var(--sp-lg); }
  .checkout-option {
    background: var(--c-paper); border: var(--hair-mid) solid var(--c-hairlineStrong);
    padding: var(--sp-lg); display: grid; gap: var(--sp-md);
  }
  .checkout-option h3 { margin: 0; font-size: var(--t-body); font-weight: ${type.scale.title.wght}; }
  .option-icon-slot { display: inline-flex; }
  .option-icon { width: var(--icon); height: var(--icon); color: var(--c-primary); flex: none; }
  .block-icon { width: var(--icon-sm); height: var(--icon-sm); color: var(--c-ink); flex: none; }
  .fee-warning, .option-summary, .replay-line { margin: 0; font-size: var(--t-caption); color: var(--c-body); line-height: ${type.scale.caption.lh}; }
  .checkout-option p { margin: 0; }
  .checkout-option-unavailable { background: var(--c-surfaceMuted); border-style: dashed; color: var(--c-muted); }
  .audio-note {
    display: flex; align-items: center; gap: var(--sp-sm);
    margin: 0; min-height: var(--touch);
    color: var(--c-primaryStrong); border: 1px solid var(--c-hairline);
    padding: var(--sp-sm) var(--sp-md);
  }
  .audio-note-label { font-size: var(--t-labelXS); font-weight: ${type.scale.labelXS.wght}; letter-spacing: var(--ls-labelXS); text-transform: uppercase; text-decoration: underline; text-underline-offset: var(--sp-xs); }
  .audio-note-pending { color: var(--c-muted); }
  /* « Note vocale » — the per-product voice-note player (house standard §5): the
     filled play triangle + caps label + visible duration. Tap plays (no autoplay). */
  /* VOIX-VISIBLE (founder 2026-08-04: « make its area more visible, nice and
     professional on both sides »). It was an inline-flex outline chip that read
     as a minor link beside the price — on a product whose seller took the
     trouble to RECORD something, the one human moment on the page looked like a
     footnote. It is now a full-width card with a filled disc, a sentence that
     says whose voice it is, and the duration in tabular figures.
     THE RULES ARE UNCHANGED: tap to play, never autoplay, duration always
     visible, and a note without a ready url still renders nothing at all. */
  .voix-note { margin: 0; }
  .voix-btn {
    display: flex; width: 100%; align-items: center; gap: var(--sp-md); text-align: left;
    min-height: var(--touch); border: 1px solid var(--c-hairline); border-radius: var(--r-md);
    background: var(--c-surface); color: var(--c-ink);
    padding: var(--sp-md); cursor: pointer;
  }
  .voix-btn:active { opacity: var(--pressed-opacity); }
  /* The disc is the affordance: filled, primary, unmistakably a play control. */
  .voix-icon {
    width: var(--icon-md); height: var(--icon-md); flex: none; box-sizing: content-box;
    padding: var(--sp-sm); border-radius: var(--r-pill);
    background: var(--c-primary); color: var(--c-onPrimary);
  }
  .voix-texte { flex: 1; display: grid; gap: var(--sp-xs); min-width: 0; }
  .voix-label { font-size: var(--t-bodyStrong); font-weight: ${type.scale.bodyStrong.wght}; }
  .voix-sous { font-size: var(--t-caption); color: var(--c-muted); }
  .voix-duration { font-size: var(--t-bodyStrong); font-weight: ${type.scale.bodyStrong.wght}; color: var(--c-primaryStrong); font-variant-numeric: tabular-nums; flex: none; }
  /* C7 — the coarse honest timeline (never a GPS dot). */
  .timeline { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-md); }
  .timeline-step { position: relative; display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: var(--sp-md); font-size: var(--t-body); }
  .timeline-dot { position: relative; z-index: 1; width: var(--sp-md); height: var(--sp-md); border-radius: var(--r-pill); background: var(--c-paper); border: 1px solid var(--c-hairlineStrong); display: grid; place-items: center; flex: none; }
  .timeline-step:not(:first-child) .timeline-dot::before { content: ''; position: absolute; left: 50%; transform: translateX(-50%); bottom: 100%; width: var(--tick-stroke); height: var(--sp-md); background: var(--c-hairlineStrong); }
  .timeline-done { color: var(--c-muted); }
  .timeline-done .timeline-dot { background: var(--c-ink); border-color: var(--c-ink); color: var(--c-onInk); }
  .timeline-done .timeline-dot::before { background: var(--c-ink); }
  .dot-check { width: var(--sp-sm); height: var(--sp-sm); }
  .timeline-now { font-weight: ${type.scale.bodyStrong.wght}; }
  .timeline-now .timeline-dot { border: var(--sel-border) solid var(--c-primary); }
  .timeline-now .timeline-dot::before { background: var(--c-ink); }
  .timeline-later { color: var(--c-soft); }
  .timeline-label { min-width: 0; }
  .now-chip {
    font-size: var(--t-labelXS); font-weight: ${type.scale.labelXS.wght};
    letter-spacing: var(--ls-labelXS); text-transform: uppercase;
    background: var(--c-primary); color: var(--c-onPrimary);
    border-radius: var(--r-chip); padding: var(--sp-xs) var(--sp-sm);
  }
  /* C8 / C9 — the door block + the drop-code frame. */
  .door-block { display: grid; gap: var(--sp-md); background: var(--c-paper); border: var(--hair-mid) solid var(--c-hairlineStrong); padding: var(--sp-lg); }
  .door-block h3 { margin: 0; font-size: var(--t-body); font-weight: ${type.scale.title.wght}; }
  .door-block p { margin: 0; font-size: var(--t-body); }
  .code-box { display: grid; gap: var(--sp-md); border: var(--sel-border) solid var(--c-ink); padding: var(--sp-lg); text-align: center; justify-items: center; }
  .code-box-locked { border-style: dashed; }
  .code-lock-icon { width: var(--icon); height: var(--icon); color: var(--c-muted); }
  .code-frame { position: relative; padding: var(--sp-lg) var(--sp-xl); }
  .code-tick { border-color: var(--c-primary); }
  .code-figure {
    margin: 0; font-size: var(--m-hero); line-height: ${money.amountScale.hero.lh};
    font-weight: ${money.amountScale.hero.wght}; font-variant-numeric: tabular-nums;
    letter-spacing: var(--sp-sm); color: var(--c-ink);
  }
  .code-figure-hidden { color: var(--c-muted); letter-spacing: var(--sp-md); }
  /* C2 — « Vos protections » sheet. */
  .protections-sheet {
    background: var(--c-paper); border-top: var(--sel-border) solid var(--c-ink);
    padding: var(--sp-xl); display: grid; gap: var(--sp-lg);
  }
  .sheet-handle { justify-self: center; width: var(--touch); height: var(--tick-stroke); background: var(--c-hairlineStrong); border-radius: var(--r-pill); }
  .protections-list { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-md); font-size: var(--t-body); line-height: ${type.scale.body.lh}; }
  .protection-row { margin: 0; padding-left: var(--sp-lg); border-left: var(--sel-border) solid var(--c-ink); }

  /* WO-7.1 — THE VITRINE (S5). Ink-on-paper: the store name a poster header,
     the trust chrome before products, hairline product rows, HER price big. */
  .vitrine { display: grid; gap: var(--sp-lg); }
  .vitrine-head { display: grid; gap: var(--sp-xs); }
  .vitrine-store-name { margin: 0; font-size: var(--t-display); line-height: ${type.scale.display.lh}; font-weight: 900; text-transform: uppercase; color: var(--c-ink); }
  .vitrine-verified { margin: 0; }
  .vitrine-trust { display: grid; gap: var(--sp-sm); padding-bottom: var(--sp-sm); border-bottom: var(--hair-strong) solid var(--c-hairline); }
  .vitrine-privacy { margin: 0; font-size: var(--t-caption); line-height: ${type.scale.caption.lh}; color: var(--c-body); }
  .vitrine-reputation-line { margin: 0; font-size: var(--t-caption); line-height: ${type.scale.caption.lh}; color: var(--c-primaryStrong); }
  .vitrine-reputation { font-weight: ${type.scale.bodyStrong.wght}; }
  .vitrine-products { display: grid; gap: 0; border: var(--hair-mid) solid var(--c-hairlineStrong); }
  .vitrine-product { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-md); padding: var(--sp-md) var(--sp-lg); min-height: var(--touch); border-top: var(--hair-mid) solid var(--c-hairline); text-decoration: none; color: var(--c-ink); }
  .vitrine-product:first-child { border-top: 0; }
  .vitrine-product-name { font-size: var(--t-body); }
  .vitrine-price { font-variant-numeric: tabular-nums; font-weight: 700; color: var(--c-ink); white-space: nowrap; }
  .vitrine-product-epuise { color: var(--c-muted); }
  .vitrine-epuise-chip { font-size: var(--t-labelXS); letter-spacing: var(--ls-labelXS); text-transform: uppercase; color: var(--c-muted); }

  /* LISTE-MERCI — the gift-tracking page (?cadeau=). One card, the state
     line, four marks and a real refresh; every value a token var (the
     markup-only law: the top-level module renders markup only). */
  .cd-root { margin: 0 auto; padding: var(--sp-xl) var(--sp-lg) var(--sp-xxl); color: var(--c-ink); }
  .cd-carte { background: var(--c-surface); border-radius: var(--r-button); padding: var(--sp-lg); border: var(--hair-mid) solid var(--c-hairline); }
  .cd-titre { font-size: var(--t-title); font-weight: 800; }
  .cd-etat { margin-top: var(--sp-xs); font-size: var(--t-row); font-weight: 700; color: var(--c-success); }
  .cd-texte { margin-top: var(--sp-xs); font-size: var(--t-caption); color: var(--c-body); }
  .cd-marques { margin-top: var(--sp-lg); display: flex; flex-direction: column; gap: var(--sp-sm); }
  .cd-marque { display: flex; align-items: center; gap: var(--sp-sm); font-size: var(--t-label); color: var(--c-body); }
  .cd-marque-point { width: var(--sp-sm); height: var(--sp-sm); border-radius: var(--r-pill); background: var(--c-hairline); flex: none; }
  .cd-marque-faite .cd-marque-point { background: var(--c-success); }
  .cd-marque-faite { font-weight: 700; color: var(--c-ink); }
  .cd-actualiser { display: block; width: 100%; margin-top: var(--sp-lg); min-height: var(--touch); border: var(--hair-mid) solid var(--c-hairline); border-radius: var(--r-button); background: none; color: var(--c-ink); font: inherit; font-size: var(--t-label); font-weight: 700; cursor: pointer; }


  /* RACINE-HONNETE-1 — the honest front door: one sentence, one field, one act.
     REDESIGN-R4 B01 — dressed in the generic Modern Indigo chrome (pack ch.3):
     cool canvas, a white card around the one field, sentence-case labels, one
     indigo button. No boutique colour here: no boutique is open yet. */
  body:has(.racine) { background: var(--r4-canvas); }
  .racine { display: grid; gap: var(--sp-lg); width: 100%; max-width: ${px(shopR4Layout.buyerFormMax)}; margin-inline: auto; color: var(--r4-ink); }
  .racine-tete { padding: 0 0 var(--sp-md); border-bottom: 1px solid var(--r4-border); }
  .racine-marque { margin: 0; color: var(--r4-primary); font-size: ${px(shopR4Typography.section.size)}; line-height: ${px(shopR4Typography.section.line)}; letter-spacing: 0; text-transform: none; }
  .racine-titre { margin: 0; font-size: ${px(shopR4Typography.page.size)}; line-height: ${px(shopR4Typography.page.line)}; font-weight: 700; color: var(--r4-ink); }
  .racine-sous { margin: 0; font-size: ${px(shopR4Typography.body.size)}; line-height: ${px(shopR4Typography.body.line)}; color: var(--r4-mutedOnSoft); }
  .racine-form { display: grid; gap: var(--sp-md); padding: var(--sp-lg); background: var(--r4-surface); border: 1px solid var(--r4-border); border-radius: ${px(shopR4Radius[2])}; }
  .racine .field-label { font-size: ${px(shopR4Typography.label.size)}; line-height: ${px(shopR4Typography.label.line)}; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--r4-ink); }
  .racine .field-input { min-height: ${px(shopR4TouchTarget)}; border: 1px solid var(--r4-controlBorder); border-radius: ${px(shopR4Radius[0])}; background: var(--r4-surface); color: var(--r4-ink); }
  .racine .field-input:focus-visible { outline: var(--hair-strong) solid var(--r4-focus); outline-offset: var(--hair-strong); }
  .racine-input[aria-invalid="true"] { border-color: var(--r4-danger); }
  .racine .primary-action { width: 100%; min-height: ${px(shopR4TouchTarget)}; border-radius: ${px(shopR4Radius[0])}; background: var(--r4-primary); color: var(--r4-surface); font-size: ${px(shopR4Typography.body.size)}; font-weight: 600; letter-spacing: 0; text-transform: none; cursor: pointer; }
  .racine .primary-action:active { background: var(--r4-primaryPressed); opacity: 1; }
  .racine .primary-action:focus-visible { outline: var(--hair-strong) solid var(--r4-focus); outline-offset: var(--hair-strong); }
  .racine-refus { margin: 0; font-size: ${px(shopR4Typography.label.size)}; line-height: ${px(shopR4Typography.label.line)}; color: var(--r4-danger); }
  .racine .offline-banner { background: var(--r4-warningBg); color: var(--r4-warningText); border-radius: ${px(shopR4Radius[0])}; letter-spacing: 0; }
  .racine-pied { margin: 0; font-size: ${px(shopR4Typography.meta.size)}; line-height: ${px(shopR4Typography.meta.line)}; color: var(--r4-muted); }
`;
document.head.appendChild(style);

// PWA CLIENTE — the pixel-for-pixel C1→C9 buyer-flow stylesheet (Édition
// Indigo), its own `.cl-*` namespace reading the `--vt-*` theme props
// applyTheme sets on the container. Injected after the Grand Teint sheet; the
// two never collide (disjoint class names), so the legacy demo surfaces keep
// their chrome. (The S1–S7 achat module is retired — superseded 2026-07-22.)
const clienteStyle = document.createElement('style');
clienteStyle.setAttribute('data-cliente', '');
clienteStyle.textContent = CLIENTE_STYLES;
document.head.appendChild(clienteStyle);

// MON-COMPTE-PLUS — her account screens, the doors and the bands at the head
// of the shell, on Faso Premium (its own compte/ and porte/ and band classes).
const compteStyle = document.createElement('style');
compteStyle.setAttribute('data-compte', '');
compteStyle.textContent = COMPTE_STYLES;
document.head.appendChild(compteStyle);

/** Validate a harness `theme` param against the closed §1.2 set (default indigo).
 *  THEMES-8b — DERIVED from the record, never a second hand-typed list: this
 *  said four while the set was eight, so `?theme=brique` silently rendered
 *  indigo. The same defect class as the service's « Pas enregistré », one
 *  surface over. */
const CLIENTE_THEMES: readonly VitrineThemeKey[] = Object.keys(VITRINE_THEMES) as VitrineThemeKey[];
function clienteTheme(raw: string | null): VitrineThemeKey {
  return raw && (CLIENTE_THEMES as readonly string[]).includes(raw) ? (raw as VitrineThemeKey) : 'indigo';
}

/** `sessionStorage`, or nothing. Merely READING the property throws in a
 *  locked-down webview or with third-party storage blocked, and the checkout
 *  request key must degrade to a fresh uuid there rather than take the mount
 *  down (the `recordVitrineArrival` best-effort precedent, one route over). */
function sessionStorageOrUndefined(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/**
 * MON-COMPTE-PLUS — one boutique of her lists, as « Mon compte » shows it: the
 * public boutique read (the same one her boutique page makes; it records no
 * arrival), mapped to its name, look and each product's name, vignette and
 * stock. The price the read carries is dropped HERE and goes no further.
 */
async function lireBoutiqueCompte(slug: string): Promise<LectureBoutique> {
  try {
    const r = await resolveStorefrontPort().resolve(slug);
    if (r === undefined) return 'introuvable';
    const sf = r.storefront;
    const portrait = sf.avatar.mode === 'photo' && sf.avatar.url ? petite(sf.avatar.url) : undefined;
    const cadrage = portrait !== undefined ? focusPosition(sf.avatar.focus) : undefined;
    return {
      nom: sf.name, lieu: sf.zone, theme: sf.theme,
      ...(portrait !== undefined ? { portrait } : {}),
      ...(cadrage !== undefined ? { cadrage } : {}),
      ...(r.trust.deliveredCount >= 1 ? { verifiee: true } : {}),
      produits: (r.products ?? []).map((p) => {
        const photo = p.assetRefs.find((ref) => ref !== '');
        return { pid: p.pid, nom: p.name, disponible: p.inStock, ...(photo !== undefined ? { photo: vignette(photo) } : {}) };
      }),
    };
  } catch (e) {
    // EN-LIGNE-1 — a shop not en ligne is closed in her lists too, in its own words.
    if (e instanceof VitrinePause) return e.raison === 'hors_ligne' ? { pause: e.nom, ferme: true } : { pause: e.nom };
    return 'hors_ligne';
  }
}

const app = document.querySelector('#app');
if (app) {
  /**
   * VRAI-SUIVI — one order's tracking takes the screen: the cliente flow at C7
   * over the env-gated port, exactly as the signed path mounts it. « Ma
   * commande » opens it for the phone's kept order; COMPTE-CLIENTE-2's « Mes
   * commandes » opens it for any order her account lists, and then « C'est
   * terminé » forgets the phone's shortcut only when it is THIS order's.
   */
  /** BANDE-PAYEE (verifier minor 2) — a whole screen took the shell's place: a band whose read lands late stays out of it. */
  let shellRemplace = false;
  const ouvrirSuivi = (orderId: string, buyerRef: string, oublier?: () => void, porteCompte?: string): void => {
    shellRemplace = true;
    for (const child of Array.from(app.children)) child.remove();
    const port = resolveQuotePort();
    // PORTE-APRES-RECHARGE-1 (AUDIT-4 A-01) — a pay-at-the-door order whose
    // holder this phone kept can still be paid at her door from here;
    // PORTE-AUTRE-TELEPHONE-1 — or whose key her account kept, on any phone.
    const porte = porteGardee(orderId, port, localStorageOrUndefined(), sessionStorageOrUndefined(), porteCompte);
    const suiviMain = document.createElement('main');
    monterCliente(suiviMain, {
      // C7/C9 read nothing off the product; the record deliberately stores
      // none (no amount, no name — nothing worth stealing). C7 has no back
      // road to C1. The door screen (C8) renders on this stub when this phone
      // kept the order's holder: its checklist then names no variant.
      produit: { shopName: '', prenom: '', slug: '', productName: '', zone: '', priceFcfa: 0, assetRefs: [], inStock: true },
      theme: 'indigo',
      ecran: 'C7',
      suivi: {
        orderId,
        buyerRef,
        etatCommande: (id, ref) => port.orderState(id, ref),
        remise: (id, ref) => port.remise(id, ref),
        ...(porte !== undefined ? { payerALaPorte: porte } : {}),
        ...(oublier !== undefined ? { oublier } : {}),
      },
      // « C'est terminé » forgot this order; the reload lands her on the shell,
      // with the band of whatever else the phone still keeps.
      onTerminee: () => {
        window.location.reload();
      },
    });
    app.append(suiviMain);
  };
  /** « Mes commandes » → her order's tracking; the phone's shortcut is forgotten only if it is this order's. */
  const suiviDepuisCompte = (orderId: string, buyerRef: string, porte?: string): void =>
    ouvrirSuivi(orderId, buyerRef, () => {
      oublierCommande(orderId, localStorageOrUndefined());
    }, porte);
  /**
   * BANDEAUX-RETIRÉS (founder order 2026-08-14): « remove … the one on
   * buyer's payment pwa ». The WO-4.2E sandbox ribbon stood here,
   * unconditionally, on every screen. It answered to no canon sentence —
   * verified across the contract and the Shop+ spec — so this is his
   * product call, not a spec change. WHAT IT COST IS NAMED IN THE JOURNAL:
   * while the provider is still the sandbox mock, no band on the buyer's
   * screen says the payment is a test. The honest sentences that speak on
   * their OWN events survive untouched — « Rien n'a été débité » on a
   * refusal, on a cancellation — because those are facts about what
   * happened, not chrome.
   */

  const params = new URLSearchParams(window.location.search);
  // ENTETES-A/B — the founder's header preview, an OVERRIDE threaded through
  // the mount: absent ⇒ undefined (her headerStyle drives, inside flows);
  // present ⇒ the exact ENTETES-A coercion, winning over the field. The
  // absent/present distinction is the pure `enteteOverride`, pinned by test.
  const entete = enteteOverride(window.location.search);
  // PWA CLIENTE harness: drives any C1–C9 screen/state under any of the four
  // habillages (C2 mounts C1 with the sheet open). `?demo-cliente=<C1..C9>&theme=&stock=out&voix=0&offline=1&b=indisponible|non-verifie&micro=refuse&demo=0&etat=loading&conf=&revealed=1&prix=&frais=`.
  // (`prix`/`frais` = what the mock quote service is asked to price — `harnessFrancs`.)
  // (The retired `?demo-achat=` S1–S7 param is read by NOTHING — un-generatable.)
  // CODES-EFFACES-1 (founder order 2026-09-30) — the harness walks a demo order
  // with a demonstration code, so the site real links open never answers it:
  // the deploy builds with VITE_PROFILE 'production' (pwa-preview.yml), and
  // there the address is an ordinary visit. Unset (local runs, tests) keeps it.
  // VITRINE-VRAIE-1 (AUDIT-3 B-03, B-08) — the published site answers NO
  // testing address: the demo boutique, the demo offer and their state levers
  // close here exactly as `?demo-cliente=` did (CODES-EFFACES-1).
  const sitePublie = import.meta.env.VITE_PROFILE === 'production';
  const clienteDemo = sitePublie ? null : params.get('demo-cliente');
  const CLIENTE_ECRANS: readonly ClienteEcran[] = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9'];

  /**
   * MON-COMPTE-PLUS (founder 2026-09-25, canon 3.24.0) — while she is signed
   * in, what changes in her panier and her hearts on this phone is also kept
   * with her account (and what is still owed from an earlier visit goes now);
   * « Mon compte » reads each boutique of her lists for its name, look and
   * products — never a price — and links back into that boutique alone.
   */
  const comptePortArticles = clienteDemo === null ? resolveComptePort() : undefined;
  const synchroArticles = comptePortArticles !== undefined
    ? creerSynchroArticles(comptePortArticles, localStorageOrUndefined(), sessionStorageOrUndefined())
    : undefined;
  if (synchroArticles !== undefined) {
    observerPanier((slug, pid, present) => synchroArticles.noter('panier', slug, pid, present));
    observerFavoris((slug, pid, present) => synchroArticles.noter('favoris', slug, pid, present));
    synchroArticles.envoyer();
  }
  const comptePlus = {
    lireBoutique: lireBoutiqueCompte,
    lienBoutique: (slug: string) => vitrineHref(window.location.pathname, slug),
  };

  // VITRINE (redesign — HANDOFF §5). Reached by the canon /v/{slug} path
  // (restored by the 404.html SPA-fallback before boot); the ?demo-vitrine*
  // params are a LOCAL/GATE/audit harness only, never the shared link. The
  // controller records the IDENTITY-scope arrival (A8, last-touch) itself and
  // owns the §4.2 state machine (squelette → ready · offline · invalide · vide).
  const vitrineSlug = vitrineSlugFromPath(window.location.pathname) ?? (sitePublie ? null : params.get('demo-vitrine')) ?? undefined;

  // THE PRODUCT DEEP-LINK — `/s/{slug}`, « the one she sends » (§6.2.1
  // Arrival; SP-I09). It opens the OFFER (the product page), never the
  // directory. Resolved through the SAME storefront port as `/v/` — no second
  // scheme — so a vitrine that is not en ligne answers the same closed card
  // (EN-LIGNE-1, canon 3.27.0 §4.1).
  // The `?demo-signed=` param is a LOCAL/GATE harness (like `?demo-vitrine`),
  // never the shared link; the shared link is the path the 404.html SPA-fallback
  // restores before boot. `?pid=` names the offered product; `demo-signed-profil`
  // is an audit-only lever for the privée state.
  const signedSlug = signedProductSlugFromPath(window.location.pathname) ?? (sitePublie ? null : params.get('demo-signed')) ?? undefined;

  /**
   * LISTE-MERCI — THE GIFT-TRACKING PAGE, `?cadeau={orderId}` (founder order
   * 2026-08-26: « give him the option to track the delivery as well »). The
   * link the purchaser's WhatsApp message carries. A READ-ONLY view over the
   * public order projection: status and the delivery marks — never the code
   * (buyer-token-gated), never an amount, never a contact. Query form on the
   * root, so no router/404.html change — the liste link's own precedent.
   */
  const cadeauId = params.get('cadeau');

  if (cadeauId !== null && /^[A-Za-z0-9][A-Za-z0-9_-]{0,191}$/.test(cadeauId)) {
    const main = document.createElement('main');
    mountCadeau(main, cadeauId, resolveSuiviCadeau());
    app.append(main);
  } else if (signedSlug) {
    const profil = params.get('demo-signed-profil') === 'prive' ? 'private' : 'default';
    // A REAL shared link (the path slug) resolves through the env-gated port —
    // the real HTTP adapter iff a service base is configured, else the demo
    // (offline). The `?demo-signed=` audit harness keeps the demo port + its
    // profil lever. Widened to await ONE seam (STOREFRONT-READ-PATH-1).
    const isRealPath = signedProductSlugFromPath(window.location.pathname) !== undefined;
    const port = isRealPath ? resolveStorefrontPort() : demoStorefrontPort(profil);
    // COMPTE-CLIENTE-2 — her account « as well with the payment pwa »: on a
    // REAL offer link, « Mon compte » opens ON TOP of the page (the payment in
    // progress stays mounted under it), her number fills the checkout, and her
    // orders join « Mes commandes ». No doors here — they belong to the boutique.
    const comptePortOffre = isRealPath ? resolveComptePort() : undefined;
    const rattacher = comptePortOffre !== undefined ? creerRattacheur(comptePortOffre, localStorageOrUndefined(), sessionStorageOrUndefined()) : undefined;
    // LIEN-HORS-LIGNE-1 (AUDIT-SHOP-2 F-02) — THE LINK SHE ACTUALLY SENDS, WITH
    // NO SERVICE BEHIND IT. This road awaited the resolve with no catch: the
    // port's offline marker (thrown on purpose so `/v/` can draw its card)
    // escaped as an unhandled rejection and NOTHING was appended — a white
    // page, no sentence, no way out, on the one link a reseller shares, on
    // the network the product is built for. Now the same designed card the
    // `/v/` road draws, and « Réessayer » re-runs THIS road: her offer, not
    // the boutique. Every run clears what the road mounted before — never the
    // « Ma commande » band, which the shell prepends beside it and which is her
    // way back to a live order (verifier, LIEN-HORS-LIGNE-1).
    // R4-SUITE — a product link that lands on her boutique (its `?pid=` lost,
    // a panier no longer one, a paused shop) carries « Mon compte » in her
    // row, as the boutique link does; no doors, they belong to that link.
    const versBoutique = (): void => {
      if (comptePortOffre === undefined) {
        mountVitrine(app as HTMLElement, signedSlug);
        return;
      }
      monterEntreeCompte(app as HTMLElement, {
        port: comptePortOffre,
        local: localStorageOrUndefined(),
        onglet: sessionStorageOrUndefined(),
        portes: false,
        monterBoutique: (compte) => mountVitrine(app as HTMLElement, signedSlug, { compte }),
        quitterSuivi: () => {
          arreterCliente?.();
          arreterCliente = null;
        },
        ouvrirSuivi: suiviDepuisCompte,
        ...comptePlus,
      });
    };
    const monterOffre = async (): Promise<void> => {
    for (const enfant of Array.from(app.children)) {
      const role = enfant.getAttribute('data-role');
      if (!BANDES_COMMANDE.has(role ?? '') && role !== 'mon-compte') enfant.remove();
    }
    const pidParam = params.get('pid');
    const panierParam = params.get('panier');
    // VITRINE-VRAIE-1 (AUDIT-3 B-12) — a REAL product link that lost its
    // `?pid=` (Instagram and TikTok strip it, §4.1) lands on HER BOUTIQUE —
    // the same arrival, recorded by the mount — never her first article
    // dressed as the one she shared. The harness keeps its first-article entry.
    if (isRealPath && (pidParam === null || pidParam === '') && panierParam === null) {
      versBoutique();
      return;
    }
    // The article(s) this link names, asked of the service so it describes
    // THEM first and alone, wherever they sit in her shop (AUDIT-3 B-01).
    const demandes = panierParam !== null
      ? [...new Set(panierParam.split(',').filter((p) => p !== ''))]
      : pidParam !== null && pidParam !== '' ? [pidParam] : [];
    // VITRINE-VRAIE-1 (AUDIT-3 B-06) — a frame at once, never a white page
    // while the read is out; it leaves when the screen it waited for mounts.
    const retirerAttente = monterAttenteVitrine(app as HTMLElement);
    let resolved: Awaited<ReturnType<typeof port.resolve>>;
    try {
      resolved = await port.resolve(signedSlug, demandes.length > 0 ? { pids: demandes } : undefined);
    } catch (e) {
      retirerAttente();
      if (e instanceof VitrinePause) {
        // PAUSE-VENTE-1 — the founder paused her: the product link lands
        // on the SAME designed pause card the `/v/` road draws (the mount
        // resolves and reads the pause itself, exactly as the not-found road
        // below re-resolves). No offer, no price: she cannot sell.
        versBoutique();
        return;
      }
      if (!(e instanceof VitrineOffline)) throw e;
      mountVitrine(app as HTMLElement, signedSlug, { etat: 'offline', raison: e.raison, reessayer: () => void monterOffre() });
      return;
    }
    if (!resolved) {
      // Unknown or expired slug → the HONEST not-found, reusing the `/v/` path's
      // invalid surface exactly (no bespoke error wall; §5 honest states).
      retirerAttente();
      mountVitrine(app as HTMLElement, signedSlug);
    } else {
      // Arrival attribution, recorded on land EXACTLY as the `/v/` path records
      // it — the same function, the same IDENTITY scope, the same store. A direct
      // signed land never touched the vitrine, so this is where the token is
      // locked to her (SP-I09). Best-effort: storage failure never blocks the
      // offer (§5 — the money moment must not be gated on telemetry).
      try {
        recordVitrineArrival(
          {
            resellerId: resolved.storefront.resellerId,
            shortCode: '',
            slug: signedSlug,
            view: { resellerName: resolved.storefront.name, zone: resolved.storefront.zone, products: [] },
            reputation: { count: resolved.trust.deliveredCount, demo: resolved.trust.demo },
          },
          new Date().toISOString(),
          `signed-${signedSlug}-${Date.now()}`,
          window.sessionStorage,
        );
      } catch {
        /* storage unavailable — arrival is best-effort */
      }
      if (comptePortOffre !== undefined) {
        monterBandeCompte(app as HTMLElement, {
          port: comptePortOffre,
          local: localStorageOrUndefined(),
          onglet: sessionStorageOrUndefined(),
          ouvrirSuivi: suiviDepuisCompte,
          ...comptePlus,
        });
      }
      // THE SIGNED OFFER — the pixel-for-pixel PWA CLIENTE C1 (Édition Indigo),
      // ALWAYS in indigo (founder ruling 2026-07-22 — the storefront theme no
      // longer wins on the buyer flow; the vitrine keeps hers). BUG 3 law:
      // `?pid=` resolves against HER REAL vitrine catalog (seedProduct, the
      // same resolution the vitrine uses), so a shared product opens as ITSELF
      // — never the demo robe. No pid → her first curated item; an EXPLICIT
      // pid that resolves to nothing falls to the honest not-found (the same
      // surface as an unresolvable slug) — never a silent product swap
      // (PWA-CLEANUP-1 §1: a wrong link must say so, not sell something else).
      // épuisé / sans-voix derive from the real product + its real voice note. The
      // quote is composed ONCE by the mock quote service (composeQuote) —
      // render-only from there. « Voir la boutique › » navigates to her full
      // vitrine at the canon `/v/{slug}` (base-aware), the FROZEN attribution
      // seam — arrival locked to her above.
      /**
       * ═══ PAYER-TOUT-1 — `?panier=pid,pid,…`: HER PANIER, PAID AT ONCE ═══
       * (founder ruling 2026-09-22). The boutique's band sends the in-stock
       * articles she kept; each pid resolves exactly as a single product does
       * (described wins, seed is the offline fallback). Fewer than two left
       * to pay — sold out since, or a mangled link — is not a panier: she
       * lands on her boutique, where the band tells the truth.
       */
      // VITRINE-VRAIE-1 (AUDIT-3 B-02) — the demo seed answers ONLY where no
      // service described anything (the demo port, the offline harness). A
      // shop the service read never borrows a demo article, on either road.
      const surSeed = resolved.products === undefined;
      if (panierParam !== null) {
        retirerAttente();
        const pids = demandes;
        const produits = pids
          .map((p) => resolved.products?.find((x) => x.pid === p) ?? (surSeed && seedProduct(p) ? productFromSeed(seedProduct(p)!) : undefined))
          .filter((p): p is NonNullable<typeof p> => p !== undefined && p.inStock);
        // The ten-article bound is the LINK's: the read now asks at most ten, so a
        // longer link would otherwise pay its first ten in silence (verifier N4).
        if (produits.length < 2 || pids.length > 10) {
          versBoutique();
          return;
        }
        const main = document.createElement('main');
        app.append(main);
        const telephoneCompte = comptePortOffre !== undefined ? () => sessionActive(localStorageOrUndefined(), sessionStorageOrUndefined())?.telephone : undefined;
        monterPanier(main, {
          monter: monterCliente,
          ...(telephoneCompte !== undefined ? { telephoneCompte } : {}),
          boutique: {
            name: resolved.storefront.name,
            slug: signedSlug,
            zone: resolved.storefront.zone,
            resellerId: resolved.storefront.resellerId,
          },
          articles: produits.map((p) => {
            const photo = p.assetRefs.find((r) => r !== '');
            return { pid: p.pid, nom: p.name, prixFcfa: p.priceFcfa, ...(photo !== undefined ? { photo } : {}) };
          }),
          session: sessionStorageOrUndefined(),
          garde: localStorageOrUndefined(),
          onVitrine: (slug) => {
            window.location.href = vitrineHref(window.location.pathname, slug);
          },
          onTerminee: () => window.location.reload(),
          ...(rattacher !== undefined ? { rattacher } : {}),
        });
        return;
      }
      // The harness entry with no pid opens its first article; a REAL link
      // without one already went to her boutique above.
      const defaultPid = resolved.storefront.curatedItems[0] ?? 'p1';
      const pid = pidParam || defaultPid;
      // BUYER-LIVE-WIRE-4 — THE PRODUCT PAGE READS WHAT THE SERVICE DESCRIBED,
      // exactly as the vitrine grid now does (BUYER-LIVE-WIRE-3).
      //
      // THE DEFECT THIS CLOSES: this line resolved the pid through `seedProduct`
      // ALONE — the demo seed. A real `productVersionId` is not a seed pid, so
      // `product` was undefined and tapping a REAL tile landed on the honest
      // not-found instead of the buyer flow. Same root cause as the empty grid,
      // one route over: the vitrine and the product page each resolved products
      // from the demo catalogue while the service was describing them for free.
      //
      // DESCRIBED WINS; THE SEED ANSWERS ONLY ON THE DEMO PORT (`surSeed`) —
      // VITRINE-VRAIE-1 (AUDIT-3 B-02): a real link once opened « Sandales cuir
      // homme » at a demo price under her name. A pid that resolves to neither
      // says so rather than selling something else.
      const described = resolved.products?.find((p) => p.pid === pid);
      const seed = surSeed ? seedProduct(pid) : undefined;
      const product = described ?? (seed ? productFromSeed(seed) : undefined);
      const main = document.createElement('main');
      if (!product && surSeed) {
        // Harness: unresolvable pid — the `/v/` invalid surface, as it was.
        retirerAttente();
        mountVitrine(app as HTMLElement, signedSlug, { etat: 'invalid' });
      } else if (!product) {
        // VITRINE-VRAIE-1 (AUDIT-3 B-04) — her shop answered; this article is
        // not on sale in it. Hers but not described just now (a supply
        // hiccup) ⇒ « Réessayer »; removed, auto-hidden or never hers ⇒ « n'est
        // plus en vente chez {elle} » — and either way her boutique, one tap.
        retirerAttente();
        const sienne = resolved.storefront.curatedItems.includes(pid) && resolved.incomplet === true;
        monterArticleAbsent(app as HTMLElement, {
          kind: sienne ? 'indisponible' : 'retire',
          nom: resolved.storefront.name,
          theme: resolved.storefront.theme,
          voirBoutique: () => {
            window.location.href = vitrineHref(window.location.pathname, signedSlug);
          },
          reessayer: () => void monterOffre(),
        });
      } else {
        // CONTACT-WHATSAPP-1 — the resolved contact rides INTO the product
        // model here, the one seam between the boutique read and the fiche.
        const { produit } = clienteProduitReel(
          {
            ...resolved.storefront,
            ...(resolved.whatsapp !== undefined ? { whatsapp: resolved.whatsapp } : {}),
            // VERIFIEE-MERITEE-1 — earned by one sale Séra delivered (canon 3.27.0 §4.1).
            verifiee: resolved.trust.deliveredCount >= 1,
          },
          product,
          resolved.notes[product.pid],
        );
        // SP3.2b — THE REAL PATH ASKS THE SERVICE FOR THE PRICE.
        //
        // What this replaces: `quote: composeQuote(produit.priceFcfa)`, i.e. the
        // buyer's total was COMPOSED IN HER BROWSER off the signed product price
        // plus a hardcoded 1 000/800 delivery card. Every franc on C4/C5/C6/C8
        // was this app's arithmetic, not Séra's tariff and not the checkout
        // service's waterfall. No `quote` is passed here any more, so a locally
        // composed price is not merely unused on this path — it is ABSENT.
        //
        // The port is env-gated exactly like the storefront one: the real HTTP
        // adapter iff VITE_STOREFRONT_BASE is configured, the certified harness
        // port otherwise (which is why a preview with no service still works).
        // The harness needs the price of the article actually on screen — hence
        // `produit.priceFcfa`; the real adapter is told no amount, ever.
        const quotePort = resolveQuotePort(produit.priceFcfa);
        const ville = villeDe(resolved.storefront.zone);
        // LISTE-ENVIES-1 — the wishlist token this fiche was opened WITH (a
        // friend tapped the liste's card on the vitrine). Shape-checked here
        // so a mangled param is NO liste rather than a refused order later;
        // it rides the order create only (see fetchClienteQuote's last param).
        const listeParam = params.get('liste');
        const listeDemandee = listeParam !== null && LISTE_TOKEN.test(listeParam) ? listeParam : undefined;
        // LISTE-ADRESSE — WHETHER the liste stored an address (a public
        // boolean; the address itself never reaches this app). Read before
        // the mount because it decides the ROAD: stored ⇒ the friend only
        // pays (C3 never mounts, the quote names the liste). A read that
        // fails keeps today's fill-it-yourself road — honest degradation.
        const listeLue = listeDemandee !== undefined ? await resolveListePort().lire(listeDemandee) : undefined;
        // VITRINE-VRAIE-1 (AUDIT-3 B-10) — a liste made on ANOTHER boutique,
        // or one that does not wish for THIS article, never rides: no address
        // of hers on this order, no « offert » mark from another seller's sale
        // (the service refuses it by name, `liste_hors_boutique`). The buyer
        // simply buys for herself.
        const listeAilleurs =
          listeLue !== undefined && listeLue.status === 'liste' &&
          (listeLue.liste.slug !== resolved.storefront.slug || !listeLue.liste.articles.some((a) => a.pid === pid));
        const listeRef = listeAilleurs ? undefined : listeDemandee;
        const livraisonListe =
          listeRef !== undefined && listeLue !== undefined && listeLue.status === 'liste' && listeLue.liste.livraison
            ? { nom: listeLue.liste.nom }
            : undefined;
        const quoteBase = (quartier: string): QuoteBase => ({
          slug: signedSlug,
          pid,
          // Her quartier + HER SHOP'S CITY. The delivery source prices a city
          // pair; the quartier is what the buyer actually names. GEO-ACHAT-2:
          // on the phone-only road she names NO quartier — the bare city rides
          // and prices identically (cityOf reads the last segment either way).
          zoneTo: quartier === '' ? ville : `${quartier}, ${ville}`,
          // SP-I09 — the LOCKED reseller, read off the resolved storefront.
          // Absent ⇒ the service refuses `attribution_missing` by name.
          attributionResellerId: resolved.storefront.resellerId,
        });
        // REPRISE-PWA — this journey's own key in the tab (see `reprise` below).
        const lienReprise = livraisonListe !== undefined ? `${signedSlug}#${pid}#liste:${listeRef}` : `${signedSlug}#${pid}`;
        // ENVOIS-BORNES-1 — each payment's quote, holder and command, kept the
        // moment it leaves: a reload sends THAT payment again with no price.
        const noterEnvoi = (e: EnvoiGarde): void => garderEnvoi(lienReprise, e, sessionStorageOrUndefined());
        const quoteSource = async (quartier: string, renouveler?: boolean, porteDemandee?: boolean): Promise<QuoteFetch> => {
          const base = quoteBase(quartier);
          const storage = sessionStorageOrUndefined();
          // « Voir le prix à jour » — the old price is dead, so its key must die
          // with it or the server hands back the same expired quote forever.
          if (renouveler === true) {
            for (const paymentMode of MODES_WIRE) forgetRequestKey({ ...base, paymentMode }, storage);
          }
          return fetchClienteQuote(
            quotePort,
            base,
            (intent) => requestKeyFor(intent, storage),
            // Keyed on the QUOTE id, so a reload mid-checkout replays her own
            // hold instead of colliding with it.
            (quoteId) => commandIdFor(quoteId, storage),
            // The door ask's grace period — the module's own default, or the
            // long one when she asked for the door again (PORTE-NON-VERIFIEE-1).
            porteDemandee === true ? DOOR_GRACE_DEMANDEE_MS : undefined,
            // SP3.3c — the ORDER command id, keyed on (quote, attempt) and
            // backed by the same session storage: a reload while she waits on
            // the operator replays her own order instead of creating a second
            // command against it, and a deliberate retry after a failed payment
            // gets a genuinely new one.
            (quoteId, essai) => orderCommandIdFor(quoteId, essai, storage),
            // LISTE-ENVIES-1 — the liste token, forwarded on the create only.
            listeRef,
            // LISTE-ADRESSE — the liste stored an address: the quote names it
            // and the service prices her private zone (zoneTo stays home).
            livraisonListe !== undefined,
            noterEnvoi,
          );
        };
        // FOUNDER RULING (2026-07-22, supersedes the earlier theme seam): the
        // buyer C1→C9 flow is ALWAYS INDIGO — the resolved storefront's theme
        // no longer drives it. Her vitrine keeps her habillage; the harness
        // `theme=` param stays as the §1.2 gate/audit lever only.
        const telephoneCompte = comptePortOffre !== undefined ? () => sessionActive(localStorageOrUndefined(), sessionStorageOrUndefined())?.telephone : undefined;
        monterCliente(main, {
          produit,
          quoteSource,
          theme: 'indigo',
          ecran: 'C1',
          ...(telephoneCompte !== undefined ? { telephoneCompte } : {}),
          ...(rattacher !== undefined ? { rattacher } : {}),
          epuise: !produit.inStock,
          sansVoix: produit.voiceDuree === undefined,
          // REPRISE-PWA (founder 2026-08-13) — the tab's journey survives a
          // refresh. Keyed to THIS link (slug#pid) so another product's link
          // never resumes it; sessionStorage so a CLOSED tab ends it — the
          // cross-visit road stays the « Ma commande » band below, unchanged.
          // The two reads are the order-scoped pair the band's re-entry
          // already polls with, over the same env-gated port.
          // LISTE-ADRESSE — the pay-only road: C3 never mounts, C4 carries
          // « Livré chez {nom}, à son adresse. », the order sends no contact
          // and the service attaches hers in the background.
          ...(livraisonListe !== undefined ? { livraisonListe } : {}),
          reprise: {
            // LISTE-ADRESSE (verifier MAJOR 1) — the GIFT road resumes ONLY
            // its own journeys: a stale non-liste snapshot under the plain
            // key carries a typed phone that would ride every gift order
            // into the server's liste_contact_conflit refusal, forever, and
            // could even remount the C3 this road exists to never show. A
            // road-scoped key makes both unrepresentable — and keeps a gift
            // journey's snapshot invisible to later non-liste visits too.
            lien: lienReprise,
            storage: sessionStorageOrUndefined(),
            // ENVOIS-BORNES-1 — her payment as this tab last sent it, acted on
            // with no price: a price that ran out or cannot be read never
            // stands between her and « Vérifier ma commande ».
            relance: (mode) => {
              const envoi = lireEnvoi(lienReprise, sessionStorageOrUndefined());
              return envoi !== undefined && envoi.mode === mode
                ? relanceArticle(quotePort, envoi, (quoteId, essai) => orderCommandIdFor(quoteId, essai, sessionStorageOrUndefined()), listeRef, noterEnvoi)
                : undefined;
            },
            etatCommande: (id, ref) => quotePort.orderState(id, ref),
            remise: (id, ref) => quotePort.remise(id, ref),
            // PORTE-APRES-RECHARGE-1 — a reload keeps her door when this
            // phone kept the order's holder.
            porte: (id) => porteGardee(id, quotePort, localStorageOrUndefined(), sessionStorageOrUndefined()),
          },
          // LISTE-MERCI — only a fiche opened THROUGH a liste link offers the
          // gift block; the read is buyer-token-gated server-side, and the
          // message's tracking link is the absolute ?cadeau= form.
          ...(listeRef !== undefined
            ? {
                merci: {
                  charger: (id: string, ref: string) => quotePort.listeMerci(id, ref),
                  lienCadeau: (id: string) =>
                    `${window.location.origin}${deployBaseFromPath(window.location.pathname)}/?cadeau=${encodeURIComponent(id)}`,
                },
              }
            : {}),
          onVitrine: (slug) => {
            // LISTE-ENVIES-1 — a friend who arrived through a liste keeps her
            // banner when she steps back to the boutique.
            const retour = vitrineHref(window.location.pathname, slug);
            window.location.href = listeRef !== undefined ? `${retour}?liste=${encodeURIComponent(listeRef)}` : retour;
          },
        });
        retirerAttente();
        app.append(main);
      }
    }
    };
    // COMMANDES-DU-COMPTE-1 — the order this page was following left the
    // phone with her session: the product page starts again, fresh.
    window.addEventListener(COMMANDES_OUBLIEES, (e) => {
      if ((e as CustomEvent<{ parcours?: boolean }>).detail?.parcours === true) void monterOffre();
    });
    void monterOffre();
  } else if (clienteDemo && (CLIENTE_ECRANS as readonly string[]).includes(clienteDemo)) {
    // The PWA CLIENTE harness — every C1–C9 screen/state × the four habillages,
    // reachable and gate-lockable (the shared link boots at root under preview).
    const theme = clienteTheme(params.get('theme'));
    // Resolve the demo storefront from the port (no inline shop name in the
    // shell); the harness theme param drives all four habillages.
    // Harness — ALWAYS the demo port (must work with no service reachable),
    // widened to await the one seam (STOREFRONT-READ-PATH-1, item 6).
    void (async () => {
    const sf = (await demoStorefrontPort('default').resolve('aicha-4821'))?.storefront;
    // The two harness franc levers (`harnessFrancs`) — absent on every real
    // entry, so the demo article and Séra's demo tariff stand exactly as they
    // were. Present, they change what the MOCK SERVICE is asked to price.
    const prix = harnessFrancs(params.get('prix'));
    const frais = harnessFrancs(params.get('frais'));
    /**
     * `?voix=0` REMOVES THE NOTE ITSELF, not just C1's player.
     *
     * Until the 2026-07-30 ruling that put « Écouter la note » back on C5 (see
     * that screen's own four-ruling record in `screens.ts`), this lever set
     * `sansVoix` alone, which hid the C1 voice block while the seeded
     * `voiceUrl` stayed on the product. C5 renders its control off that same
     * `voiceUrl`, so the old lever would have left the harness's « this product
     * has no voice note » state offering the note anyway — on the payment
     * screen. Dropping the two note fields is also what the REAL path produces
     * (`clienteProduitReel` fills both only from a `ready` note with a url), so
     * the harness models that absence rather than approximating it.
     *
     * `sansVoix` is STILL PASSED below: it is C1's own prop, and the two agree.
     */
    const avecNote = params.get('voix') !== '0';
    const { voiceDuree, voiceUrl: _ref, ...base } = clienteProduit({ name: sf?.name ?? '', slug: sf?.slug ?? 'aicha-4821' });
    // BUNDLE-SANS-ZOD-1 (F-88) — the [DEMO] tone is its own chunk, fetched by
    // this harness alone; the seed carries only a ref to it (`DEMO_VOICE_REF`).
    const voiceUrl = avecNote ? (await import('./vitrine/voice-asset')).DEMO_VOICE_URL : undefined;
    const produit = {
      ...base,
      /**
       * §6.2 — the harness lever for the inspection row, on the HARNESS product.
       *
       * CATEGORY-WIRE-1 wired the REAL path (canon v3.0.0 → boutik's producer →
       * the supply projection → `/s/{slug}` → `clienteProduitReel`), so a real
       * product link now carries the supplier's own category and needs no lever.
       * This one stays for the harness product, which has no supplier and so no
       * category to carry — it is how the three §6.2 rows are still walked on a
       * device without a live offer-service. An unknown value falls to the
       * conservative row exactly as an absent one does.
       */
      ...(params.get('cat') !== null ? { category: params.get('cat') as string } : {}),
      inStock: params.get('stock') !== 'out',
      ...(prix !== undefined ? { priceFcfa: prix } : {}),
      ...(avecNote && voiceDuree !== undefined ? { voiceDuree } : {}),
      ...(avecNote && voiceUrl !== undefined ? { voiceUrl } : {}),
    };
    const confRaw = params.get('conf');
    const main = document.createElement('main');
    monterCliente(main, {
      produit,
      quote: composeQuote(produit.priceFcfa, frais),
      theme,
      ecran: clienteDemo as ClienteEcran,
      epuise: !produit.inStock,
      sansVoix: params.get('voix') === '0',
      offline: params.get('offline') === '1',
      bIndisponible: params.get('b') === 'indisponible' || params.get('b') === 'non-verifie',
      bNonVerifie: params.get('b') === 'non-verifie',
      microRefuse: params.get('micro') === 'refuse',
      demo: params.get('demo') !== '0',
      etat: params.get('etat') === 'loading' ? 'loading' : 'ready',
      /**
       * SP3.3c — the two NEW states got harness levers (verifier NOTE 10).
       * Without them neither « Nous attendons l'opérateur » nor « Le paiement
       * n'a pas abouti » was reachable from `?demo-cliente=`, so neither could
       * be photographed or walked on a device — and the founder's device walk
       * is the one review this project cannot do for itself.
       *
       * `?conf=attente` KEPT ITS OLD MEANING (the queued-on-the-phone state) so
       * no existing link or screenshot changes: the new states are `operateur`
       * and `echec`, named after what they are.
       */
      conf:
        confRaw === 'attente' ? 'pending'
        : confRaw === 'operateur' ? 'attente'
        : confRaw === 'echec' ? 'echec'
        : confRaw === 'hors-ligne' ? 'offline'
        : 'confirmed',
      revealed: params.get('revealed') === '1',
      onVitrine: (slug) => {
        window.location.href = vitrineHref(window.location.pathname, slug);
      },
    });
    app.append(main);
    })();
  } else if (vitrineSlug && params.get('affiche') === 'qr') {
    /**
     * AFFICHE-QR (founder, 2026-08-15) — the boutique page in its PRINT dress:
     * the reseller app's « Imprimer le code QR » lands here. Same query-param
     * pattern as `apercu-nu` below — it changes what this one render draws and
     * nothing that is stored. The poster module owns the sheet.
     */
    // Its own lazy chunk (the neighbours' `void (async …)` pattern): a cliente
    // opening a shop never downloads a byte of the print sheet.
    // ENTETE-BORNEE-1 (AUDIT-4 B-01) — a file that never comes is bounded too:
    // past the bound she gets the boutique's designed offline card and
    // « Réessayer » (a reload: a hung module import is never retried in-page),
    // never a blank page.
    // While the file comes, the boutique's own waiting frame stands.
    const retirerAttente = monterAttenteVitrine(app as HTMLElement);
    void (async () => {
      const mod = await avantDelai(import('./affiche/poster'), ENTETE_DELAI_MS).catch(() => undefined);
      retirerAttente();
      if (mod === undefined) {
        mountVitrine(app as HTMLElement, vitrineSlug, { etat: 'offline', raison: 'reseau', reessayer: () => window.location.reload() });
        return;
      }
      mod.mountAffiche(app as HTMLElement, vitrineSlug);
    })();
  } else if (vitrineSlug) {
    const VIT_ETATS: readonly VitrineEtat[] = ['loading', 'ready', 'empty', 'offline', 'invalid', 'pause'];
    const etatParam = params.get('demo-vitrine-etat');
    const profilParam = params.get('demo-vitrine-profil');
    // BUYER-LIVE-WIRE-2 — a REAL `/v/{slug}` entry takes NO demo profil, so it
    // reaches the env-gated port. The old inline ternary had no undefined branch
    // and always produced `'default'`, which pinned this route to the demo adapter
    // and made `VITE_STOREFRONT_BASE` unreadable no matter how correctly it was set.
    // Mirrors what the `/s/{slug}` route above already did.
    const isRealVitrinePath = vitrineSlugFromPath(window.location.pathname) !== undefined;
    // LISTE-ENVIES-1 — a shared liste link is `/v/{slug}?liste={token}` (the
    // ONE `/v/` link form, no second scheme). Shape-checked here: a mangled
    // token mounts the plain boutique, never an error wall over her shop.
    const listeParam = params.get('liste');
    // VITRINE-VRAIE-1 (AUDIT-3 B-03) — the state levers are the harness's,
    // the `harnessProfil` rule: a REAL link never takes them (a forwarded
    // `?demo-vitrine-etat=pause` drew a fake pause over an active seller),
    // and the published site never answers them at all. The reseller's own
    // preview levers (`entete`, `apercu-nu`) are not state and stay.
    const leviers = !isRealVitrinePath && !sitePublie;
    const monterBoutique = (
      portLecture?: StorefrontProfilePort,
      compte?: { readonly prenom: () => string | undefined; readonly ouvrir: () => void },
    ): void => mountVitrine(app as HTMLElement, vitrineSlug, {
      ...(portLecture !== undefined ? { port: portLecture } : {}),
      ...(compte !== undefined ? { compte } : {}),
      etat: leviers && etatParam && (VIT_ETATS as readonly string[]).includes(etatParam) ? (etatParam as VitrineEtat) : undefined,
      profil: harnessProfil(isRealVitrinePath, profilParam),
      fromProduct: leviers && params.get('demo-vitrine-depuis') === 'produit',
      fige: leviers && params.has('demo-vitrine-fige'),
      entete,
      // APERÇU NU — the reseller's en-tête preview asks for empty photo frames,
      // so the FRAME is what he compares across forty-three styles instead of
      // his own cover cropped forty-three ways. View-only: it changes what this
      // one render draws and nothing that is stored.
      sansPhotos: params.has('apercu-nu'),
    }, listeParam !== null && LISTE_TOKEN.test(listeParam) ? listeParam : undefined);
    /**
     * COMPTE-CLIENTE (founder order 2026-09-24) — a REAL boutique link opens on
     * the three doors (create an account · sign in · continue without one)
     * unless she is signed in or already chose to continue without. Never on
     * the harness, and never on the reseller's own previews of his page
     * (`?entete=` / `apercu-nu`): he is looking at his frame, not shopping.
     * Without a configured service there is no account road and the boutique
     * opens exactly as before.
     */
    const apercuRevendeur = entete !== undefined || params.has('apercu-nu');
    const comptePort = isRealVitrinePath && !apercuRevendeur ? resolveComptePort() : undefined;
    if (comptePort === undefined) {
      monterBoutique();
    } else {
      /**
       * COMPTE-CLIENTE-2 — her boutique is read ONCE, starting now, while she
       * chooses at the doors: the doors take its name from that read, and the
       * boutique's first draw is served the SAME answer (one fetch on a 2G
       * phone, and the shop already loading when she taps). Any later read —
       * « Réessayer » — goes to the service afresh.
       */
      const lecture = resolveStorefrontPort();
      const premiere = lecture.resolve(vitrineSlug);
      let servie = false;
      const portPartage: StorefrontProfilePort = {
        resolve: (slug) => {
          if (!servie && slug === vitrineSlug) {
            servie = true;
            return premiere;
          }
          return lecture.resolve(slug);
        },
      };
      // R4-SUITE — a dead or paused shop says so first, never behind the
      // doors: the doors wait for the read (bounded), under the boutique's
      // own waiting frame. A read that cannot land still opens them.
      monterAttenteVitrine(app as HTMLElement);
      monterEntreeCompte(app as HTMLElement, {
        port: comptePort,
        local: localStorageOrUndefined(),
        onglet: sessionStorageOrUndefined(),
        portes: premiere.then((r) => r !== undefined, (e: unknown) => !(e instanceof VitrinePause)),
        monterBoutique: (compte) => monterBoutique(portPartage, compte),
        // R4-SUITE — an order's tracking opened from « Mes
        // commandes » stops reading once Back brings her boutique again.
        quitterSuivi: () => {
          arreterCliente?.();
          arreterCliente = null;
        },
        boutique: premiere.then((r) => {
          if (r === undefined) return undefined;
          const sf = r.storefront;
          const portrait = sf.avatar.mode === 'photo' && sf.avatar.url ? petite(sf.avatar.url) : undefined;
          const cadrage = portrait !== undefined ? focusPosition(sf.avatar.focus) : undefined;
          return {
            nom: sf.name, lieu: sf.zone,
            ...(portrait !== undefined ? { portrait } : {}),
            ...(cadrage !== undefined ? { cadrage } : {}),
            ...(r.trust.deliveredCount >= 1 ? { verifiee: true } : {}),
          };
        }).catch(() => undefined),
        ouvrirSuivi: suiviDepuisCompte,
        ...comptePlus,
      });
    }
  } else {
    // RACINE-HONNETE-1 (AUDIT-SHOP-2 F-19, F-63) — the root and every unmatched
    // path land on the HONEST card: a boutique opens from the link her seller
    // sent, and the card takes that link. DECOUVERTE-RETIREE-1 (founder,
    // 2026-09-17; SP-I05 amended): there is NO cross-reseller discovery — the
    // WO-7.2a S3 directory that used to stand here, then survived behind the
    // harness lever, is gone with the lever: a buyer reaches a
    // store only through the link or QR her seller sent. (The legacy Grand
    // Teint buyer demo params are retired, and so is the S1–S7 achat module
    // with its ?demo-achat= param; the pixel PWA CLIENTE C1→C9 is the buyer
    // purchase surface now, via /s/{slug} and ?demo-cliente=.)
    const main = document.createElement('main');
    monterRacine(main, { enLigne: navigator.onLine, pathname: window.location.pathname });
    app.append(main);
  }

  /**
   * ═══ VRAI-SUIVI — « MA COMMANDE », THE WAY BACK TO A LIVE ORDER ═══
   *
   * The order create stores `{orderId, buyerRef, at}` in the phone's order
   * list (`sp-commandes:v1`, COMMANDES-GARDEES-1). When one exists, every
   * shell entry — the directory, a vitrine, a product page — carries a
   * quiet band at the head of the shell that reopens the REAL tracking: `createCliente`
   * mounted straight at C7 with a `suivi` source over the env-gated port, so
   * the re-entry polls the same service the checkout did. NOT offered on the
   * `?demo-cliente=` harness — a demo walk must never wear a real order.
   *
   * PORTE-BELLE: the band says « Suivre › », not the order's reference — a
   * code like « ord-quote-8ef5… » means nothing to her at the head of every
   * page; the reference stays on the tracking screen it opens, where it
   * belongs.
   *
   * BANDE-PAYEE (founder report 2026-09-24): the record is written when she
   * taps « Payer », before anyone paid — so the band stands only once the
   * service says her money moved (`verdictBande`). One read, and only until it
   * says so: the record then remembers, and the band stands at once, offline
   * too, as it always did for a paid order.
   */
  const garde = localStorageOrUndefined();
  // MES-COMMANDES-PAYEES — an order owed to her account whose tab closed before
  // the operator confirmed joins « Mes commandes » here, once the service says paid.
  const comptePortShell = clienteDemo === null ? resolveComptePort() : undefined;
  if (comptePortShell !== undefined) {
    lierLesCommandesDues(comptePortShell, garde, sessionStorageOrUndefined(), (id, ref) => resolveQuotePort().orderState(id, ref));
  }
  /**
   * COMMANDES-GARDEES-1 (AUDIT-4 A-02) — every order and every paid panier
   * this phone keeps, not only the newest. ONE quiet band whatever their
   * number: one known paid ⇒ the band of that one, exactly as before; two or
   * more ⇒ « Mes commandes » and their count, opening the list where each one
   * has its own way back to its tracking.
   */
  const commandesConnues = clienteDemo === null ? commandesGardees(garde) : [];
  const paniersConnus = clienteDemo === null ? paniersPayes(garde) : [];
  const commandesPayees = new Map<string, CommandeGardee>(commandesConnues.filter((c) => c.payee === true).map((c) => [c.orderId, c]));
  const paniersPayesVus = new Map<string, PanierPaye>(paniersConnus.filter((p) => p.payee === true).map((p) => [p.groupId, p]));
  const ouvrirMesArticles = (paye: PanierPaye): void => {
    shellRemplace = true;
    for (const child of Array.from(app.children)) child.remove();
    const main = document.createElement('main');
    app.append(main);
    monterMesArticles(main, {
      monter: monterCliente,
      paye,
      session: sessionStorageOrUndefined(),
      garde: localStorageOrUndefined(),
      onTerminee: () => window.location.reload(),
    });
  };
  const ouvrirMesCommandes = (commandes: readonly CommandeGardee[], paniers: readonly PanierPaye[]): void => {
    shellRemplace = true;
    for (const child of Array.from(app.children)) child.remove();
    const main = document.createElement('main');
    app.append(main);
    monterMesCommandes(main, {
      commandes,
      paniers,
      ouvrirCommande: (c) => ouvrirSuivi(c.orderId, c.buyerRef),
      ouvrirPanier: ouvrirMesArticles,
    });
  };
  const poserBande = (): void => {
    // Only the order bands — « Mon compte » wears the same class and stays.
    for (const vieille of Array.from(app.querySelectorAll(':scope > [data-role="ma-commande"], :scope > [data-role="mes-articles"], :scope > [data-role="mes-commandes"]'))) vieille.remove();
    if (shellRemplace) return;
    const commandes = [...commandesPayees.values()];
    const paniers = [...paniersPayesVus.values()];
    if (commandes.length + paniers.length === 0) return;
    const btn = document.createElement('button');
    btn.className = 'ma-commande';
    const label = document.createElement('span');
    const pastille = document.createElement('span');
    pastille.className = 'bande-pastille';
    const droite = document.createElement('span');
    if (commandes.length + paniers.length >= 2) {
      btn.setAttribute('data-role', 'mes-commandes');
      label.textContent = t('compte.commandes.titre');
      pastille.innerHTML = icon('colis', 'bande-glyphe');
      droite.className = 'ma-commande-ref';
      droite.textContent = String(commandes.length + paniers.length);
      btn.addEventListener('click', () => ouvrirMesCommandes(commandes, paniers));
    } else if (commandes.length === 1) {
      const seule = commandes[0]!;
      btn.setAttribute('data-role', 'ma-commande');
      label.textContent = SUIVI.reentree;
      pastille.innerHTML = icon('colis', 'bande-glyphe');
      droite.className = 'ma-commande-ref ma-commande-suivre';
      droite.setAttribute('data-role', 'ma-commande-suivre');
      droite.textContent = t('bande.suivre');
      droite.insertAdjacentHTML('beforeend', icon('chevron', 'ma-commande-chevron'));
      btn.addEventListener('click', () => ouvrirSuivi(seule.orderId, seule.buyerRef));
    } else {
      const paye = paniers[0]!;
      btn.setAttribute('data-role', 'mes-articles');
      label.textContent = t('cl.panier.reentree');
      pastille.innerHTML = iconBag(18, 'currentColor', 1.9);
      droite.className = 'ma-commande-ref';
      droite.textContent = String(paye.articles.length);
      btn.addEventListener('click', () => ouvrirMesArticles(paye));
    }
    btn.append(pastille, label, droite);
    // BANDEAUX-RETIRÉS — the band takes the ribbon's old place at the head of the shell.
    app.prepend(btn);
  };
  poserBande();
  // COMMANDES-DU-COMPTE-1 — signing out took her signed-in orders off this
  // phone: the bands of this visit stop offering them at once.
  window.addEventListener(COMMANDES_OUBLIEES, () => {
    const restent = new Set(commandesGardees(garde).map((c) => c.orderId));
    for (const id of [...commandesPayees.keys()]) if (!restent.has(id)) commandesPayees.delete(id);
    const paniersRestants = new Map(paniersPayes(garde).map((p) => [p.groupId, p]));
    for (const id of [...paniersPayesVus.keys()]) {
      const reste = paniersRestants.get(id);
      if (reste === undefined) paniersPayesVus.delete(id);
      else paniersPayesVus.set(id, { ...reste, payee: true });
    }
    poserBande();
  });
  for (const gardeeSure of commandesConnues) {
    if (gardeeSure.payee === true) continue;
    void resolveQuotePort().orderState(gardeeSure.orderId, gardeeSure.buyerRef).then((r) => {
      const verdict = verdictBande(r);
      // A checkout that kept this order again since (a retry: same id, new
      // time; verifier minor 1) must not lose it to this older answer.
      const encore = commandeGardee(gardeeSure.orderId, garde)?.at === gardeeSure.at;
      // No money yet: the order stays, so a late payment's refund still finds
      // it. Its door holder leaves: late money on it is refunded, never paid
      // at the door, and a retry in its checkout keeps the holder again.
      if (verdict === 'sans_argent') oublierPorte(gardeeSure.orderId, garde);
      if (verdict !== 'payee') return;
      if (encore) garderCommande({ ...gardeeSure, payee: true }, garde);
      commandesPayees.set(gardeeSure.orderId, gardeeSure);
      poserBande();
    });
  }
  for (const paye of paniersConnus) {
    if (paye.payee === true) continue;
    // The articles were paid in ONE payment, so the first article's order speaks for it.
    void resolveSuiviArticle().orderState(paye.articles[0]!.orderId, paye.articles[0]!.buyerRef).then((r) => {
      const verdict = verdictBande(r);
      const actuel = panierPaye(paye.groupId, garde);
      const encore = actuel?.at === paye.at;
      // Its record keeps these articles out of « payer ensemble », so a panier no money moved for must leave.
      if (verdict === 'sans_argent' && encore) oublierPanierPaye(paye.groupId, garde);
      if (verdict !== 'payee') return;
      // The record as it is NOW: an article finished in another tab since this
      // page loaded stays finished (verifier NOTE 1).
      if (encore && actuel !== undefined) garderPanierPaye({ ...actuel, payee: true }, garde);
      paniersPayesVus.set(paye.groupId, paye);
      poserBande();
    });
  }
}

// ═══ LA COQUILLE HORS LIGNE (COQUILLE-HORS-LIGNE-1, Law 7) ═══
// Installed and cold-opened without network, the PWA used to be the browser's
// own error page. sw.js (built from sw.template.js) precaches the shell and
// answers navigations only when the network has already failed — online
// behaviour is byte-identical. './sw.js' resolves against document.baseURI,
// which the deep-link restore pins to the app root, so the scope is the deploy
// base on every road. PROD only: the dev server has no built sw.js. A failed
// registration must leave the app exactly as it was before this slice — the
// shell never waits on it and never surfaces it.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
