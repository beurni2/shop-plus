/**
 * VITRINE — §4 machine à états & flux (buyer side).
 *
 * §4.2 loading (squelette C-VIT8) → ready · offline (retry → 900 ms squelette)
 * · invalid (unknown slug — honest not-found; a PRIVATE vitrine resolves like
 * a public one, loi 4: no « boutique fermée » state exists in this machine) ·
 * empty (0 articles → V6). §4.4 timers: squelette 750 ms; « Réessayer »
 * 900 ms. Attribution: an IDENTITY-scope arrival (A8, last-touch) is recorded
 * on land — the same seam as before, byte-unchanged (§0 loi 3: the attribution
 * is locked to the link; navigating vitrine → product keeps it).
 *
 * Tile tap → the product page of THAT product under the SAME
 * attribution (the existing journey spine is ENTERED, never modified).
 */

import { isFavorite, resetFavoritesCache, toggleFavorite } from './favorites';
import { accepterPrix, inPanier, noterPrixMontres, resetPanierCache, togglePanier } from './panier';
import { t } from '../i18n';
import { deployBaseFromPath, recordVitrineArrival, signedHref, vitrineHref } from '../vitrine-link';
import { demoStorefrontPort, resolveStorefrontPort, VitrineOffline, VitrinePause, type StorefrontProfilePort } from './profile';
import { garderListe, listeGardee, oublierListe, resolveListePort, LISTE_MAX_ARTICLES, NOM_LISTE, type ListeLecture, type ListeLivraison } from './liste';
import { creerEnregistreurNote, type EnregistreurNote, type NoteEnregistree } from '../cliente/voice-note';
import { localStorageOrUndefined, villeDe } from '../cliente/quote-port';
import { sessionActive, sessionGardee } from '../compte/garde';
import type { VitrineProduct } from './catalog';
import {
  articlesPourListe,
  articlesPourModif,
  renderListeCadeaux,
  renderListeFermee,
  renderListeFermerConfirm,
  renderListeGestion,
  renderListeModif,
  renderListeGeo,
  renderListeVoix,
  renderArticleAbsent,
  renderVitrineEmpty,
  renderVitrineIndisponible,
  renderVitrineInvalid,
  renderVitrineOffline,
  renderVitrinePause,
  renderActionsBoutique,
  renderCoucheFavoris,
  renderCouchePanier,
  pidsAPayer,
  prixDuPanier,
  renderListeAmie,
  renderListeBand,
  renderListeChargement,
  renderListeHorsLigne,
  renderListeIntrouvable,
  renderListeLien,
  renderListeSheet,
  renderVitrineReady,
  renderVitrineSkeleton,
} from './render';
import { fmtCoords, monterCarteVue } from '../geo-carte';
import { applyTheme, DEFAULT_THEME } from './themes';
import { VITRINE_STYLES } from './styles';
import { ENTETES_STYLES, type EnteteKey } from './entetes';
import { loadEntete, loadedEnteteCss } from './entetes/registry';
import { iconCheck } from './icons';
import { annoncer, preparerAnnonces } from '../annonce';
import { wireVoicePlay } from './voice-player';
import { mountVideoScroll } from './video-scroll';

/** V-1e — the live observer's unmount; replaced on every ready render. */
let demonteVideos: () => void = () => {};

export type VitrineEtat = 'loading' | 'ready' | 'empty' | 'offline' | 'invalid' | 'pause';

export interface VitrineHarness {
  /** Gate/audit-only overrides (harness levers) — never the shared link. */
  readonly etat?: VitrineEtat | undefined;
  readonly profil?: 'default' | 'customised' | 'empty' | undefined;
  readonly fromProduct?: boolean | undefined;
  /** Freeze timers for the audit (no 750 ms transition). */
  readonly fige?: boolean | undefined;
  /** ENTETES-A/B — the founder's `?entete=` preview OVERRIDE. Present ⇒ it wins
   *  over the storefront's own `headerStyle`; ABSENT (undefined) ⇒ the field
   *  drives the render (classique when the field is absent too). */
  readonly entete?: EnteteKey | undefined;
  /** APERÇU NU — render her header with EMPTY photo frames, so the frame itself
   *  is what he sees while choosing. View-only; nothing is saved. */
  readonly sansPhotos?: boolean | undefined;
  /** LIEN-HORS-LIGNE-1 (AUDIT-SHOP-2 F-02) — the signed road (`/s/{slug}`)
   *  mounts THIS surface when its own resolve finds no service: `etat:
   *  'offline'`, the absence the port named, and a « Réessayer » that re-runs
   *  THAT road — her offer, not the boutique. Absent, « Réessayer » re-resolves
   *  the vitrine as it always did. */
  readonly raison?: 'reseau' | 'service' | undefined;
  readonly reessayer?: (() => void) | undefined;
  /** COMPTE-CLIENTE-2 — the port the REAL entry reads through, handed in so
   *  the welcome step can read her boutique's name from the SAME first read
   *  (one fetch on a 2G phone, not two). Absent, the env-gated port as always. */
  readonly port?: StorefrontProfilePort | undefined;
  /** REDESIGN-R4 B03 — the account road, when one exists: her first name read
   *  at each draw, and what « Mon compte » opens. Absent (harness, previews, no
   *  configured service), the row carries no « Mon compte ». */
  readonly compte?: { readonly prenom: () => string | undefined; readonly ouvrir: () => void } | undefined;
}

/**
 * ENTETES-B — WHICH HEADER MOUNTS, as a pure decision (the harnessProfil
 * precedent: a rule buried in the mount is a rule no test can fail loudly).
 *
 * The `?entete=` override is the founder's preview lever and WINS when present
 * — byte-for-byte its ENTETES-A behaviour. With no override, HER CHOSEN
 * `headerStyle` drives; a storefront not yet resolved (loading/offline/invalid)
 * renders classique, exactly as the pages before this field did.
 */
export function enteteForRender(
  override: EnteteKey | undefined,
  headerStyle: EnteteKey | undefined,
): EnteteKey {
  return override ?? headerStyle ?? 'classique';
}

/**
 * APERÇU NU — the header WITHOUT her photographs (founder, 2026-08-04: « on the
 * entetes webviews do not put the uploaded photo on frames, just leave it
 * blank »).
 *
 * WHY HE IS RIGHT, and it is not only taste: he is choosing between forty-three
 * FRAMES. With his own cover filling each one, the eye reads the PHOTOGRAPH —
 * the same picture, forty-three times, cropped slightly differently — and the
 * frame itself, which is the only thing that actually differs, is the part he
 * cannot see. Empty, the shape is the subject.
 *
 * PURE, AND EXPORTED, for the reason `enteteForRender` is: a rule buried in the
 * mount is a rule no test can fail loudly.
 *
 * IT REMOVES, NEVER INVENTS. The cover falls back to `status: 'none'` and the
 * avatar to its monogram — the two states a shop that never uploaded anything
 * already has, drawn by the theme's own woven default. No placeholder image, no
 * stand-in photograph: this is the honest empty header, not a fake one.
 *
 * IT IS A RENDER-TIME VIEW ONLY. Nothing is saved, nothing is patched — the
 * preview cannot alter her shop by being looked at, which is the same rule
 * « Appliquer » exists to keep.
 */
export function sansPhotos<T extends { cover: unknown; avatar: unknown }>(sf: T): T {
  return { ...sf, cover: { status: 'none' }, avatar: { mode: 'monogram' } };
}

/** ENTETES-A perf guard, kept for BOTH sources: classique — every shop that
 *  never chose — must not pay the entetes sheet parse for CSS it cannot match. */
export function needsEnteteSheet(key: EnteteKey): boolean {
  return key !== 'classique';
}

/**
 * WHICH STATE ACTUALLY RENDERS — a pure decision (founder field report: « voir
 * ma boutique en ligne » showed « Ce lien ne mène à aucune boutique » BEFORE
 * the shop appeared).
 *
 * ONLY the states that READ the storefront (`ready`, `empty` — they dereference
 * it) fall back to the honest not-found when there is none. The old inline
 * guard was `etat !== 'invalid' && !resolved ⇒ invalid`, which also swallowed
 * `loading`: every real visit painted the terminal « aucune boutique » card for
 * the whole network round-trip, then replaced it with the shop. A designed
 * loading state exists precisely so a slow network never reads as a dead link —
 * showing a terminal error while still loading is a lie about her boutique.
 *
 * `loading` / `offline` / `invalid` render no storefront field, so they pass
 * through untouched.
 */
export function etatForRender(etat: VitrineEtat, hasResolved: boolean): VitrineEtat {
  if (hasResolved) return etat;
  return etat === 'ready' || etat === 'empty' ? 'invalid' : etat;
}

/**
 * LISTE-VOIX — the note wire bound's INLINE MIRROR, pure and exported (the
 * `enteteForRender` law: a rule buried in the mount is a rule no test can
 * fail loudly — the verifier proved this one unfalsifiable in place). Same
 * operator, same constant as the door's `AUDIO_B64_MAX_CHARS`: a note the
 * door would refuse must refuse HERE, under her thumb, before the wire.
 */
export function noteDepasseLaVoie(base64Chars: number): boolean {
  return base64Chars > 1_400_000;
}

/**
 * BUYER-LIVE-WIRE-2 — WHICH PORT A `/v/{slug}` ENTRY GETS, made a decision that can
 * be TESTED instead of a ternary buried in the route dispatch.
 *
 * ═══ THE DEFECT THIS CLOSES (founder-caught on the live deploy) ═══
 *
 * `mountVitrine` picks `harness.profil ? demoStorefrontPort(profil) :
 * resolveStorefrontPort()`. The `/v/` route in `main.ts` passed
 * `profil: profilParam === 'perso' ? 'customised' : profilParam === 'vide' ? 'empty'
 * : 'default'` — a ternary chain with **NO undefined branch**, so an absent
 * `?demo-vitrine-profil` still produced the truthy `'default'`.
 *
 * **`harness.profil` was therefore ALWAYS truthy, and `resolveStorefrontPort()` was
 * UNREACHABLE from the one route that carries real shared links.** Wiring
 * `VITE_STOREFRONT_BASE` put the service URL in the bundle correctly and the route
 * never read it: a real storefront resolved against the DEMO adapter, where only
 * `aicha-4821` exists, so every real slug rendered the honest not-found.
 *
 * The `/s/{slug}` route already had this right (`isRealPath ? resolveStorefrontPort()
 * : demoStorefrontPort(profil)`), which is why the two routes disagreed.
 *
 * ═══ WHY THIS IS A FUNCTION AND NOT A ONE-CHARACTER FIX ═══
 *
 * The bug was invisible to every check that existed: the value WAS in the bundle, the
 * build WAS green, the content hash DID match. None of those could see that nothing
 * read it. A decision that can be unit-tested is the only kind that fails loudly, so
 * the rule lives here with a test that drives both branches by value.
 *
 * THE RULE: a harness profil applies ONLY to a harness entry (`?demo-vitrine=…`).
 * A REAL path entry gets `undefined`, which is what routes it to the env-gated port.
 */
export function harnessProfil(
  isRealPath: boolean,
  profilParam: string | null,
): 'default' | 'customised' | 'empty' | undefined {
  // A real shared link NEVER takes a demo profil — not even the default one.
  if (isRealPath) return undefined;
  if (profilParam === 'perso') return 'customised';
  if (profilParam === 'vide') return 'empty';
  return 'default';
}

/** ONE sheet, however many mounts: the signed road re-mounts on « Réessayer »
 *  (LIEN-HORS-LIGNE-1), and a second identical sheet would only pile up. */
function poserFeuilleVitrine(): void {
  if (document.head.querySelector('style[data-vitrine]') === null) {
    const style = document.createElement('style');
    style.setAttribute('data-vitrine', '');
    style.textContent = VITRINE_STYLES;
    document.head.appendChild(style);
  }
}

/**
 * VITRINE-VRAIE-1 (AUDIT-3 B-06) — the product link she was sent draws its
 * frame AT ONCE: the boutique skeleton, while the read is out. The link used
 * to await the read with nothing on screen — a white page for as long as a
 * slow or stalled network took. Returns the remover the road calls when the
 * answer (or the time limit) lands.
 */
export function monterAttenteVitrine(host: HTMLElement): () => void {
  poserFeuilleVitrine();
  const root = document.createElement('div');
  root.className = 'vt-root';
  root.setAttribute('data-screen', 'vitrine');
  root.setAttribute('data-etat', 'loading');
  // No shop is in hand yet: the wait is Shop+'s own page, so it wears Shop+'s
  // indigo, never one seller's habillage.
  applyTheme(root, 'indigo');
  root.innerHTML = renderVitrineSkeleton();
  host.appendChild(root);
  return () => root.remove();
}

/**
 * VITRINE-VRAIE-1 (AUDIT-3 B-02, B-04) — the product link's article is not on
 * sale in her shop (`retire`), or is hers but could not be described just now
 * (`indisponible`). Drawn in HER colours with her name; « Voir la boutique »
 * leads to her shop, « Réessayer » re-runs the link's own road.
 */
export function monterArticleAbsent(
  host: HTMLElement,
  carte: {
    readonly kind: 'retire' | 'indisponible';
    readonly nom: string;
    readonly theme: Parameters<typeof applyTheme>[1];
    readonly voirBoutique: () => void;
    readonly reessayer: () => void;
  },
): void {
  poserFeuilleVitrine();
  const root = document.createElement('div');
  root.className = 'vt-root';
  root.setAttribute('data-screen', 'vitrine');
  root.setAttribute('data-etat', 'article');
  applyTheme(root, carte.theme);
  root.innerHTML = renderArticleAbsent(carte.kind, carte.nom);
  root.addEventListener('click', (ev) => {
    const action = (ev.target as HTMLElement).closest('[data-action]')?.getAttribute('data-action');
    if (action === 'voir-boutique') carte.voirBoutique();
    else if (action === 'reessayer') carte.reessayer();
  });
  host.appendChild(root);
}

const SKELETON_MS = 750;
const RETRY_MS = 900;
const enum Never {}
void 0 as unknown as Never; // keep const enum from being elided as unused

export function mountVitrine(
  host: HTMLElement,
  slug: string,
  harness: VitrineHarness = {},
  /** LISTE-ENVIES-1 — the `?liste=` token a shared liste link carries. A REAL
   *  param (shape-checked in main.ts), never a harness lever: present, the
   *  liste slot renders the FRIEND's banner from a service read; absent, it
   *  renders the creator's own band from the device-local record. */
  listeToken?: string,
): void {
  poserFeuilleVitrine();
  preparerAnnonces();

  // ENTETES-A/B — the five headers' sheet, its own element so the vitrine sheet
  // stays byte-unchanged. Every rule is scoped under a per-style root class
  // (.vt-ry/.vt-he/.vt-ch/.vt-cr/.vt-dy), so nothing leaks into the page or
  // between styles even though all five are always present.
  //
  // Verifier (perf, HANDOFF §6): classique — every EXISTING shop — must not pay
  // the 33.7 KB parse for CSS it never matches; the sheet mounts only when one
  // of the five is actually selected. ENTETES-B: the selected key can now
  // arrive WITH the storefront (`headerStyle`), which resolves after mount — so
  // the sheet mounts lazily at render time, once, whichever source names a
  // non-classique key first (`?entete=` at the loading render, the field at the
  // ready render).
  //
  // ENTETES-G: a lazily-loaded style carries its OWN css in its chunk, so the
  // sheet is re-written (not appended to) whenever a new unit has arrived. One
  // <style data-entetes> element, always — appending a second would leave the
  // page's cascade depending on fetch order.
  let enteteSheetText = '';
  const ensureEnteteSheet = (): void => {
    const text = ENTETES_STYLES + loadedEnteteCss();
    if (text === enteteSheetText) return;
    enteteSheetText = text;
    const existing = document.head.querySelector('style[data-entetes]');
    const enteteStyle = existing ?? document.createElement('style');
    enteteStyle.setAttribute('data-entetes', '');
    enteteStyle.textContent = text;
    if (existing === null) document.head.appendChild(enteteStyle);
  };

  // The audit harness (a profil override) drives the DEMO adapter; a real entry
  // uses the env-gated port — the real HTTP adapter iff a service base is
  // configured at build time, the in-process demo otherwise (offline-safe).
  const port: StorefrontProfilePort = harness.profil ? demoStorefrontPort(harness.profil) : (harness.port ?? resolveStorefrontPort());
  const root = document.createElement('div');
  root.className = 'vt-root';
  root.setAttribute('data-screen', 'vitrine');
  host.appendChild(root);

  const fromProduct = harness.fromProduct ?? false;

  // « Note vocale » tile chips play here (tap only, never autoplay). Attached once;
  // it no-ops on every non-voice click and survives re-renders (delegated).
  wireVoicePlay(root);

  type Resolved = Awaited<ReturnType<StorefrontProfilePort['resolve']>>;
  // audit F3 — the mount's local view of a resolution: the storefront, a
  // not-found (`undefined`), or « pas de connexion » (`'offline'`, never a
  // value the port's own return type carries). PAUSE-VENTE-1 adds the shop's
  // PAUSE, with her name — the port raises it the way it raises offline.
  type RenderInput = Resolved | 'offline' | { readonly pause: string; readonly raison?: 'hors_ligne' };
  /** The one shape below that carries a storefront — the two sentinels do not. */
  const estBoutique = (r: RenderInput): r is NonNullable<Resolved> =>
    r !== undefined && r !== null && r !== 'offline' && !('pause' in r);
  // LIEN-HORS-LIGNE-1 — WHICH absence the last resolve met (the sentence on the
  // offline card): the caller's word when it mounted the state itself, else
  // whatever the port names when its fetch fails.
  let raisonHorsLigne: 'reseau' | 'service' = harness.raison ?? 'reseau';

  // PANIER-VITRINE-1 — what the last READY render drew from, kept so a panier
  // tap can refresh the band in place without re-resolving or re-rendering
  // the page (a full re-render would stop a playing voice note mid-word).
  let dernierPret: { sf: Parameters<typeof renderCouchePanier>[0]; described?: Parameters<typeof renderCouchePanier>[1] } | null = null;
  /** REDESIGN-R4 B13/B14 — the boutique the row and its two pages draw from:
   *  set on the ready AND the empty screen (an empty shop can still hold her
   *  panier), with whether that read described every article. */
  let vue: { sf: Parameters<typeof renderCouchePanier>[0]; described?: Parameters<typeof renderCouchePanier>[1]; incomplet: boolean } | null = null;
  const compteRendu = (): { prenom?: string } | undefined => {
    if (harness.compte === undefined) return undefined;
    const prenom = harness.compte.prenom();
    return prenom !== undefined ? { prenom } : {};
  };

  /* ── REDESIGN-R4 B13/B14 — her coups de cœur and her panier, as pages ──── */
  // Each opens OVER the boutique, so the page and her place in it stay
  // underneath, untouched. It is a page to her: one history step, so the
  // phone's Back closes it, and « Retour » takes that step back itself (the
  // B09 photo viewer's law — Back never leaves the boutique from here).
  let couche: 'panier' | 'favoris' | null = null;
  let coucheEnHistoire = false;
  const histoireCouche = typeof window !== 'undefined' && typeof window.history?.pushState === 'function';
  const surRetourCouche = (): void => {
    coucheEnHistoire = false;
    window.removeEventListener('popstate', surRetourCouche);
    fermerCouche();
  };
  /** The row's counts, refreshed in place — never a page re-render. */
  const rafraichirActions = (): void => {
    const slot = root.querySelector('[data-role="vitrine-actions-slot"]');
    if (slot !== null && vue !== null) slot.innerHTML = renderActionsBoutique(vue.sf, vue.described, compteRendu());
  };
  const dessinerCouche = (): void => {
    // A redraw after a tap inside the page keeps her place: the same scroll,
    // and the focus on the row that took the place of the one she acted on
    // (the next one after a « retirer »). A fresh page starts on its title.
    const avant = root.querySelector<HTMLElement>('[data-role="vitrine-couche"]');
    const defilement = avant?.scrollTop ?? 0;
    const ici = document.activeElement;
    const rang =
      avant !== null && ici !== null && avant.contains(ici)
        ? Array.from(avant.querySelectorAll('.vt-couche-liste > li')).findIndex((li) => li.contains(ici))
        : -1;
    avant?.remove();
    if (couche === null || vue === null) return;
    root.insertAdjacentHTML(
      'beforeend',
      couche === 'panier' ? renderCouchePanier(vue.sf, vue.described, vue.incomplet) : renderCoucheFavoris(vue.sf, vue.described),
    );
    // R4-16 — the prices this page showed are the prices she saw, for any
    // article whose price her phone had not noted yet.
    if (couche === 'panier') noterPrixMontres(vue.sf.slug, prixDuPanier(vue.sf, vue.described));
    const page = root.querySelector<HTMLElement>('[data-role="vitrine-couche"]');
    if (page === null) return;
    page.scrollTop = defilement;
    const lignes = page.querySelectorAll('.vt-couche-liste > li');
    const ligne = rang >= 0 && lignes.length > 0 ? lignes[Math.min(rang, lignes.length - 1)] : undefined;
    const cible = ligne?.querySelector<HTMLElement>('.vt-ligne-retirer, .vt-ligne-absente-retirer') ?? page.querySelector<HTMLElement>('.vt-couche-titre');
    cible?.focus({ preventScroll: true });
  };
  const ouvrirCouche = (kind: 'panier' | 'favoris'): void => {
    if (vue === null) return;
    couche = kind;
    dessinerCouche();
    if (histoireCouche && !coucheEnHistoire) {
      window.history.pushState({ vitrineCouche: true }, '');
      coucheEnHistoire = true;
      window.addEventListener('popstate', surRetourCouche);
    }
  };
  function fermerCouche(): void {
    if (coucheEnHistoire) {
      coucheEnHistoire = false;
      window.removeEventListener('popstate', surRetourCouche);
      window.history.back();
    }
    const kind = couche;
    couche = null;
    root.querySelector('[data-role="vitrine-couche"]')?.remove();
    // Focus back on the chip that opened it (redrawn since, if a count moved).
    if (kind !== null) root.querySelector<HTMLElement>(`[data-action="ouvrir-${kind}"]`)?.focus({ preventScroll: true });
  }
  /**
   * Leaving the boutique. From inside an open page, the page's own history
   * step is REPLACED by where she goes, so Back from there lands on her
   * boutique once, never on a second copy of it.
   */
  const partir = (href: string): void => {
    if (coucheEnHistoire) window.location.replace(href);
    else window.location.href = href;
  };
  /**
   * Back to this boutique from the browser's memory of it (she paid, or opened
   * an article, then pressed Back): the panier and hearts may have changed
   * meanwhile — a paid panier takes its articles off — so they are read again
   * from the phone, every button and count follows, and an open page is drawn
   * again (its history step still current) or put away (the step was replaced
   * when she left from it). A « retirer » never writes back an old list.
   */
  const relireDuTelephone = (): void => {
    if (vue === null) return;
    resetPanierCache();
    resetFavoritesCache();
    const pids = new Set(Array.from(root.querySelectorAll('.vt-root [data-pid]'), (e) => e.getAttribute('data-pid') ?? ''));
    for (const pid of pids) {
      applyPanierState(root, pid, inPanier(vue.sf.slug, pid));
      applyFavoriteState(root, pid, isFavorite(pid));
    }
    rafraichirActions();
    // the page last: the buttons above also flip a page's own « retirer »
    if (couche !== null) {
      const etat = window.history.state as { vitrineCouche?: unknown } | null;
      if (etat?.vitrineCouche === true) dessinerCouche();
      else {
        coucheEnHistoire = false;
        window.removeEventListener('popstate', surRetourCouche);
        couche = null;
        root.querySelector('[data-role="vitrine-couche"]')?.remove();
      }
    }
  };
  window.addEventListener('pageshow', (ev) => {
    if (ev.persisted) relireDuTelephone();
  });
  // R4-SUITE — the same re-read when « Mon compte » hands this
  // boutique back as she left it (her panier, hearts or name may have moved).
  root.addEventListener('vt-revenue', relireDuTelephone);
  /** A page re-render took the layer's nodes: forget it, history step included. */
  const oublierCouche = (): void => {
    if (couche === null && !coucheEnHistoire) return;
    couche = null;
    if (coucheEnHistoire) {
      coucheEnHistoire = false;
      window.removeEventListener('popstate', surRetourCouche);
      window.history.back();
    }
  };

  /* ── LISTE-ENVIES-1 — the liste slot's own little machine ──────────────── */
  const listePort = resolveListePort();
  // The friend's liste, as last read: 'chargement' while the read is in
  // flight, the port's own answer after. Cached so a band refresh never
  // refetches; « Réessayer » is the one deliberate refetch.
  let listeAmie: ListeLecture | 'chargement' = 'chargement';
  let listeDemandee = false;
  // LISTE-REFAIRE-2 — the gestion sheet's truth while it is open: her liste
  // as LAST ANSWERED BY THE SERVICE (pids + offert marks). Every Retirer /
  // Ajouter recomputes the next selection from THIS, never from the DOM.
  let listeEnGestion: { pid: string; offert: boolean }[] | null = null;
  // One act at a time (an airborne act's answer is the only truth-mover), and
  // an epoch so a READ served before an act's write can never paint over the
  // act's fresher answer (verifier MAJOR 2 — the close-and-reopen race).
  let acteEnCours = false;
  let gestionEpoch = 0;
  /** Hold ONLY what the catalogue can resolve (verifier MAJOR 1): a delisted
   *  pid renders nowhere AND rides no act — the door's membership law would
   *  422 the whole update — so it genuinely leaves on her next act, and the
   *  last-item mirror counts what she actually sees. */
  const tenirGestion = (articles: readonly { pid: string; offert: boolean }[]): void => {
    if (dernierPret === null) {
      listeEnGestion = null;
      return;
    }
    const catalogue = articlesPourModif(dernierPret.sf, dernierPret.described);
    listeEnGestion = articles.filter((a) => catalogue.has(a.pid)).map((a) => ({ pid: a.pid, offert: a.offert }));
  };
  const composeGestion = (): { miennes: { p: VitrineProduct; offert: boolean }[]; ajoutables: VitrineProduct[] } | null => {
    if (dernierPret === null || listeEnGestion === null) return null;
    // Every in-stock article is addable; her own articles render even when
    // épuisé (removing one is a reason she came).
    const catalogue = articlesPourModif(dernierPret.sf, dernierPret.described);
    const miennes: { p: VitrineProduct; offert: boolean }[] = [];
    for (const a of listeEnGestion) {
      const p = catalogue.get(a.pid);
      if (p !== undefined) miennes.push({ p, offert: a.offert });
    }
    const surListe = new Set(listeEnGestion.map((a) => a.pid));
    const ajoutables = [...catalogue.values()].filter((p) => p.inStock && !surListe.has(p.pid));
    return { miennes, ajoutables };
  };
  /* ── LISTE-VOIX — the create sheet's recorded repère ───────────────────── */
  // The NOTE lives here (bytes + her replay URL), the SHEET only shows faces:
  // exactly the C3 split (voice-note.ts owns the mic, the flow owns states,
  // the clock and the 5-minute cap). One note at a time; a re-record replaces.
  let enregistreurListe: EnregistreurNote | null = null;
  let noteListe: NoteEnregistree | null = null;
  let noteListeSecondes = 0;
  let noteListeTicker: number | null = null;
  let noteListeAudio: HTMLAudioElement | null = null;
  // VERIFIER m1/m2 (handled once) — the permission window is a WINDOW: one
  // ask at a time, and a sheet closed (or replaced) while the prompt is up
  // must orphan the grant, not the microphone. `voixDemande` bars a second
  // ask; the epoch ties the continuation to the sheet that asked — a
  // resolution landing after rangerVoix stops the recorder on the spot.
  let voixDemande = false;
  let voixEpoch = 0;
  const dureeDe = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const peindreVoix = (etat: Parameters<typeof renderListeVoix>[0]): void => {
    // Teardown-safe: no slot (sheet closed) → no paint, ever.
    const slot = root.querySelector('[data-role="liste-voix-slot"]');
    if (slot !== null) slot.innerHTML = renderListeVoix(etat);
  };
  const arreterVoix = async (): Promise<void> => {
    if (noteListeTicker !== null) {
      window.clearInterval(noteListeTicker);
      noteListeTicker = null;
    }
    const enr = enregistreurListe;
    enregistreurListe = null;
    const note = enr === null ? null : await enr.arreter();
    if (note === null) {
      peindreVoix({ etape: 'repos' });
      return;
    }
    noteListe = note;
    peindreVoix({ etape: 'faite', duree: dureeDe(noteListeSecondes) });
  };
  /** Everything off and forgotten — the sheet is closing or being replaced.
   *  A note the closed sheet no longer shows must never ride a later create
   *  (face and wire would disagree), and the microphone light must go off. */
  const rangerVoix = (): void => {
    if (noteListeTicker !== null) {
      window.clearInterval(noteListeTicker);
      noteListeTicker = null;
    }
    if (enregistreurListe !== null) {
      void enregistreurListe.arreter();
      enregistreurListe = null;
    }
    if (noteListe !== null) {
      URL.revokeObjectURL(noteListe.blobUrl);
      noteListe = null;
    }
    if (noteListeAudio !== null) {
      noteListeAudio.pause();
      noteListeAudio = null;
    }
    noteListeSecondes = 0;
    voixDemande = false;
    voixEpoch += 1;
  };
  // GEO-ACHAT-1 (liste half) — the position block's state, the C3 law on
  // this sheet: one optional capture, dropped if it lands after the sheet
  // moved on, never persisted anywhere.
  let pinListe: { lat: number; lng: number; accuracy?: number } | null = null;
  /** GEO-ACHAT-2 — the UNCONFIRMED fix the carte face is asking about (the
   *  C3 candidate law on this sheet): it exists only between the capture and
   *  her answer, dies on Annuler and on every teardown, and only
   *  `liste-geo-confirmer` may promote it to `pinListe`. */
  let pinCandidatListe: { lat: number; lng: number; accuracy?: number } | null = null;
  /** GEO-CARTE-PRO — the CAPTURED fix, kept beside the candidate so the
   *  viseur can undo her drags without a second sensor read (SE-I08). */
  let fixOrigineListe: { lat: number; lng: number; accuracy?: number } | null = null;
  let geoListe: Parameters<typeof renderListeGeo>[0] = 'repos';
  let geoEpoch = 0;
  const peindreGeo = (): void => {
    // Teardown-safe like peindreVoix: no slot (sheet closed) → no paint.
    const slot = root.querySelector('[data-role="liste-geo-slot"]');
    if (slot === null) return;
    // The carte face's mirror fields seed from what the REAL sheet fields
    // hold at this instant — the querySelector finds the real nodes because
    // they stand before this slot in the sheet's own order.
    const champs = {
      quartier: root.querySelector<HTMLSelectElement>('[data-role="liste-quartier"]')?.value ?? '',
      repere: root.querySelector<HTMLInputElement>('[data-role="liste-repere"]')?.value ?? '',
    };
    slot.innerHTML = renderListeGeo(geoListe, geoListe === 'carte' ? pinCandidatListe : null, champs);
    // GEO-CARTE-PRO — the face just rebuilt: fill the tile grid around the
    // candidate and wire the drag. A finished drag commits to the CANDIDATE
    // (accuracy dropped — the ±m described the sensor's fix, not her hand's
    // point) and repaints; promotion stays `liste-geo-confirmer`'s alone.
    if (geoListe === 'carte' && pinCandidatListe !== null) {
      const vue = slot.querySelector('[data-role="geo-vue"]');
      if (vue instanceof HTMLElement) {
        monterCarteVue(
          vue,
          pinCandidatListe,
          (c) => {
            if (geoListe !== 'carte') return;
            pinCandidatListe = { lat: Math.round(c.lat * 1e6) / 1e6, lng: Math.round(c.lng * 1e6) / 1e6 };
            peindreGeo();
          },
          (c) => {
            const noeud = slot.querySelector('[data-role="geo-coords"]');
            if (noeud !== null) noeud.textContent = fmtCoords(c);
          },
        );
      }
    }
  };
  /** Everything forgotten — the sheet is closing or being replaced. A pin
   *  the closed sheet no longer shows must never ride a later create (face
   *  and wire would disagree) — and an unanswered carte question dies with
   *  its sheet too. */
  const rangerGeo = (): void => {
    pinListe = null;
    pinCandidatListe = null;
    fixOrigineListe = null;
    geoListe = 'repos';
    geoEpoch += 1;
  };
  const remplirListeSlot = (): void => {
    const slot = root.querySelector('[data-role="vitrine-liste-slot"]');
    if (slot === null || dernierPret === null) return;
    if (listeToken === undefined) {
      slot.innerHTML = renderListeBand(dernierPret.sf);
      return;
    }
    if (listeAmie === 'chargement') {
      slot.innerHTML = renderListeChargement();
    } else if (listeAmie.status === 'liste' && listeAmie.liste.slug === dernierPret.sf.slug) {
      slot.innerHTML = renderListeAmie(listeAmie.liste, dernierPret.sf, dernierPret.described);
    } else if (listeAmie.status === 'hors-ligne') {
      slot.innerHTML = renderListeHorsLigne();
    } else {
      // Unknown token — or a token whose liste belongs to ANOTHER boutique
      // (a mismatched pairing must not drape a stranger's wishes over this
      // shop). One honest state for both.
      slot.innerHTML = renderListeIntrouvable();
    }
  };
  const chargerListe = (): void => {
    if (listeToken === undefined) return;
    listeAmie = 'chargement';
    remplirListeSlot();
    void listePort.lire(listeToken).then((res) => {
      listeAmie = res;
      remplirListeSlot();
    });
  };
  // The full absolute link — what the share sheet and the clipboard carry.
  const lienDeListe = (token: string): string =>
    `${window.location.origin}${vitrineHref(window.location.pathname, slug)}?liste=${encodeURIComponent(token)}`;
  const partagerLien = async (lien: string): Promise<void> => {
    // OS share first (the phone's own sheet — WhatsApp lives there); the
    // clipboard is the fallback, and its failure is NAMED, never silent.
    const nav = navigator as { share?: (data: { url: string }) => Promise<void>; clipboard?: { writeText(t: string): Promise<void> } };
    if (typeof nav.share === 'function') {
      try {
        await nav.share({ url: lien });
        return;
      } catch {
        /* she closed the sheet — nothing to say */
        return;
      }
    }
    await copierLien(lien);
  };
  const copierLien = async (lien: string): Promise<void> => {
    const nav = navigator as { clipboard?: { writeText(t: string): Promise<void> } };
    try {
      await nav.clipboard!.writeText(lien);
      toast(root, t('vit.liste_copie'));
    } catch {
      // No clipboard (old WebView) — the link is drawn on the sheet, so the
      // honest answer is the erreur line, not a fake « copié ».
      toast(root, t('vit.liste_erreur'));
    }
  };

  // Render from an ALREADY-RESOLVED value — the resolve happens ONCE per load
  // (never re-resolved per state), the widened async seam feeding this.
  const render = (etatDemande: VitrineEtat, resolved: RenderInput): void => {
    // audit F3 — a thrown fetch resolves to `'offline'`: force the designed
    // offline surface, never « lien invalide ». Below, `resolu` is the storefront
    // value only (the sentinels are not resolutions), so no branch reads them.
    const horsLigne = resolved === 'offline';
    // PAUSE-VENTE-1 — the shop's pause, with her name: forced the same way
    // (the founder's cut is a fact about the shop, not a lever), and the
    // `?demo-vitrine-etat=pause` lever draws it over a resolved shop's name.
    const enPause = resolved !== undefined && resolved !== null && resolved !== 'offline' && 'pause' in resolved ? resolved.pause : undefined;
    // EN-LIGNE-1 — which closure the card names.
    const fermeture = resolved !== undefined && resolved !== null && resolved !== 'offline' && 'pause' in resolved ? resolved.raison : undefined;
    const resolu = estBoutique(resolved) ? resolved : undefined;
    const etat = horsLigne ? 'offline' : enPause !== undefined ? 'pause' : etatForRender(etatDemande, resolu !== undefined);
    // APERÇU NU — applied HERE, at the single point every render reads the
    // storefront from, so no branch below can accidentally keep the photograph.
    const sfBrut = resolu?.storefront;
    const sf = sfBrut !== undefined && harness.sansPhotos === true ? sansPhotos(sfBrut) : sfBrut;
    // ENTETES-B — the mounted key: `?entete=` (the founder's preview override)
    // when present, else HER `headerStyle`, now that the storefront is in hand.
    // The port already normalised the field (absent/unknown wire ⇒ classique).
    const entete = enteteForRender(harness.entete, sf?.headerStyle);
    // VIDEO-PRODUIT V-1e — every render below REPLACES innerHTML, so the
    // previous observer must die with the nodes it watched (observers piling
    // up across navigations is a leak wearing a feature's clothes).
    demonteVideos();
    if (needsEnteteSheet(entete)) ensureEnteteSheet();
    // Her habillage only on HER shop; the wait, offline, dead-link and paused
    // pages are Shop+'s own and wear its indigo.
    applyTheme(root, sf !== undefined ? (sf.theme ?? DEFAULT_THEME) : 'indigo');
    root.setAttribute('data-etat', etat);
    // REDESIGN-R4 — every draw below replaces the page: an open panier or
    // coups de cœur page goes with it, and only the screens that draw her row
    // name the boutique it reads from.
    oublierCouche();
    vue = null;
    switch (etat) {
      case 'loading':
        root.innerHTML = renderVitrineSkeleton();
        break;
      case 'offline':
        root.innerHTML = renderVitrineOffline(raisonHorsLigne);
        break;
      case 'invalid':
        root.innerHTML = renderVitrineInvalid();
        break;
      case 'pause':
        root.innerHTML = renderVitrinePause(enPause ?? sf?.name ?? '', fermeture, compteRendu());
        break;
      case 'empty':
        root.innerHTML = renderVitrineEmpty(sf!, resolu!.trust, { fromProduct, compte: compteRendu() }, entete);
        vue = { sf: sf!, described: [], incomplet: false };
        break;
      case 'ready': {
        // BUYER-LIVE-WIRE-3 — the empty/ready decision follows WHAT CAN ACTUALLY
        // BE SHOWN, not membership alone. `curatedItems` is the membership truth,
        // but a pid the service could not describe yields no tile — so deciding on
        // membership alone rendered the READY screen with an EMPTY GRID, which
        // reads as a broken page rather than an honest state. When the service
        // described products, THAT list decides; otherwise membership does.
        const described = resolu!.products;
        const showable = described !== undefined ? described.length : sf!.curatedItems.length;
        // VITRINE-VRAIE-1 (AUDIT-3 B-01) — nothing shown BECAUSE nothing could
        // be described just now is not an empty shop: say so, with « Réessayer ».
        const incomplet = resolu!.incomplet === true;
        root.innerHTML =
          showable === 0
            ? incomplet
              ? renderVitrineIndisponible(sf!, resolu!.trust, { fromProduct, compte: compteRendu() }, entete)
              : renderVitrineEmpty(sf!, resolu!.trust, { fromProduct, compte: compteRendu() }, entete)
            : renderVitrineReady(
                sf!,
                resolu!.trust,
                // PANIER-BOUTON-1 — the resolved WhatsApp contact no longer
                // rides into the grid (no tile tap); it still reaches the fiche
                // through main.ts, where the buyer's own page keeps the option.
                { fromProduct, incomplet, listeEnTete: listeToken !== undefined, compte: compteRendu() },
                resolu!.notes,
                described,
                entete,
              );
        dernierPret = showable === 0 ? null : { sf: sf!, described };
        vue = showable === 0 ? (incomplet ? null : { sf: sf!, described: [], incomplet: false }) : { sf: sf!, described, incomplet };
        // VIDEO-PRODUIT V-1e — the scroll-play observer mounts over the nodes
        // just rendered; no video hero on the page ⇒ it mounts nothing.
        demonteVideos = mountVideoScroll(root);
        // LISTE-ENVIES-1 — fill the liste slot the renderer reserved: the
        // creator's band synchronously, the friend's banner from ONE read
        // (kicked off on the first ready render, cached across re-renders).
        if (listeToken !== undefined && !listeDemandee) {
          listeDemandee = true;
          chargerListe();
        } else {
          remplirListeSlot();
        }
        break;
      }
    }
  };

  // Arrival attribution — best-effort, never blocks the render (unchanged seam).
  const recordArrival = (resolved: RenderInput): void => {
    // A pause carries no reseller to attribute an arrival to (and no sale can
    // follow it); the two sentinels record nothing.
    if (!estBoutique(resolved)) return;
    try {
      recordVitrineArrival(
        {
          resellerId: resolved.storefront.resellerId,
          shortCode: '',
          slug,
          view: { resellerName: resolved.storefront.name, zone: resolved.storefront.zone, products: [] },
          reputation: { count: resolved.trust.deliveredCount, demo: resolved.trust.demo },
        },
        new Date().toISOString(),
        `vitrine-${slug}-${Date.now()}`,
        window.sessionStorage,
      );
    } catch {
      /* storage unavailable — arrival is best-effort */
    }
  };

  // Resolve ONCE per load and drive the state. §4.2: harness state wins (frozen
  // for the audit); else the existing squelette shows WHILE the resolve is in
  // flight (no new spinner) and holds ≥ SKELETON_MS, then ready/empty/invalid.
  // ENTETES-G — resolve the storefront AND her header style before any screen
  // that draws a header. Both `empty` and `ready` come after this; `loading`
  // draws a skeleton with no header at all, so there is no flash and no swap.
  // A style that fails to fetch leaves the key unregistered and `classique`
  // draws — her products still reach the buyer (the ENTETES-E0 law).
  const resolveWithStyle = async (): Promise<RenderInput> => {
    let resolved: RenderInput;
    try {
      resolved = await port.resolve(slug);
    } catch (e) {
      if (e instanceof VitrinePause) {
        // PAUSE-VENTE-1 — the shop rests: her name rides to the card, no
        // storefront does (nothing to draw a header from). EN-LIGNE-1 — and
        // which closure it is.
        resolved = e.raison === 'hors_ligne' ? { pause: e.nom, raison: 'hors_ligne' } : { pause: e.nom };
      } else {
        if (!(e instanceof VitrineOffline)) throw e;
        raisonHorsLigne = e.raison;
        resolved = 'offline';
      }
    }
    await loadEntete(enteteForRender(harness.entete, estBoutique(resolved) ? resolved.storefront.headerStyle : undefined));
    return resolved;
  };

  const load = (skeletonMs: number, isInitial: boolean): void => {
    // LIEN-HORS-LIGNE-1 — an offline state the CALLER already established (the
    // signed road's failed resolve, or the `?etat=offline` lever) draws at
    // once: there is no second resolve to wait on — on a slow link that wait
    // was the blank the card exists to replace — and nothing to record.
    if (harness.etat === 'offline') {
      render('offline', 'offline');
      return;
    }
    if (harness.etat !== undefined) {
      void resolveWithStyle().then((resolved) => {
        if (isInitial) recordArrival(resolved);
        render(harness.etat!, resolved);
      });
      return;
    }
    if (harness.fige === true) {
      void resolveWithStyle().then((resolved) => {
        if (isInitial) recordArrival(resolved);
        render('ready', resolved);
      });
      return;
    }
    render('loading', undefined);
    const started = Date.now();
    void resolveWithStyle().then((resolved) => {
      if (isInitial) recordArrival(resolved);
      const wait = Math.max(0, skeletonMs - (Date.now() - started));
      window.setTimeout(() => render('ready', resolved), wait);
    });
  };

  load(SKELETON_MS, true);

  // REDESIGN-R4 B07 — « Actualiser les produits » on a shop that shows SOME of
  // her articles asks again WITHOUT the skeleton: what she sees stays on the
  // screen while the read runs, and a read that cannot answer leaves it there
  // (the note stays, the button answers again). Only a real answer redraws —
  // her fuller shop, or the pause card if the shop stopped selling meanwhile.
  let actualisation = false;
  const actualiserEnPlace = (bouton: Element): void => {
    if (actualisation) return;
    actualisation = true;
    bouton.setAttribute('aria-busy', 'true');
    bouton.setAttribute('aria-disabled', 'true');
    void resolveWithStyle()
      .then((resolved) => {
        if (resolved !== 'offline') render('ready', resolved);
      })
      .catch(() => undefined)
      .finally(() => {
        actualisation = false;
        bouton.removeAttribute('aria-busy');
        bouton.removeAttribute('aria-disabled');
      });
  };

  // GEO-CARTE-PRO — the carte face's quartier/repère are MIRRORS of the real
  // sheet fields (the ones `liste-valider` reads, standing behind the face):
  // every keystroke writes through at once, so ANY road out of the face —
  // confirm, annuler, the sheet closing — leaves the real fields carrying
  // what she typed. 'change' rides along for the select, whose picks some
  // browsers report only there.
  const miroirCarte = (ev: Event): void => {
    const el = ev.target;
    if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLSelectElement)) return;
    const role = el.getAttribute('data-role');
    if (role === 'liste-carte-quartier') {
      const vrai = root.querySelector<HTMLSelectElement>('[data-role="liste-quartier"]');
      if (vrai !== null) vrai.value = el.value;
    } else if (role === 'liste-carte-repere') {
      const vrai = root.querySelector<HTMLInputElement>('[data-role="liste-repere"]');
      if (vrai !== null) vrai.value = el.value;
    }
  };
  root.addEventListener('input', miroirCarte);
  root.addEventListener('change', miroirCarte);

  // AUDIT-4 B-06 — a product card is a link a keyboard reaches; Enter on the
  // card itself opens it, as a tap does. Its heart, bag and voice chip are
  // real buttons, which the browser already answers.
  root.addEventListener('keydown', (ev) => {
    const el = ev.target as HTMLElement;
    if (ev.key === 'Enter' && el.getAttribute('role') === 'link' && el.getAttribute('data-action') === 'produit') {
      ev.preventDefault();
      el.click();
    }
    // REDESIGN-R4 B13/B14 — her panier and coups de cœur pages hold the focus
    // the same way: Échap is « Retour », Tab stays on the page she sees.
    const page = root.querySelector<HTMLElement>('[data-role="vitrine-couche"]');
    if (page !== null) {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        fermerCouche();
      } else if (ev.key === 'Tab') {
        const cibles = focalisables(page);
        if (cibles.length === 0) return;
        const premier = cibles[0]!;
        const dernier = cibles[cibles.length - 1]!;
        const ici = document.activeElement;
        // (Her title holds the focus when the page opens, and the page itself
        // after a tap on its words: Shift+Tab from either wraps to the last
        // control, as from the first.)
        if (ev.shiftKey && (ici === premier || ici === page || !page.contains(ici) || ici === page.querySelector('.vt-couche-titre'))) {
          ev.preventDefault();
          dernier.focus();
        } else if (!ev.shiftKey && (ici === dernier || !page.contains(ici))) {
          ev.preventDefault();
          premier.focus();
        }
      }
      return;
    }
    // HER LISTE SHEET IS A DIALOG: Échap closes it the way its × does, and Tab
    // walks its own controls only, round and round — never the page under it.
    const feuille = root.querySelector<HTMLElement>('[data-role="liste-sheet"]');
    if (feuille === null) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      feuille.querySelector<HTMLElement>('[data-action="liste-fermer"]')?.click();
    } else if (ev.key === 'Tab') {
      const cibles = focalisables(feuille);
      if (cibles.length === 0) return;
      const premier = cibles[0]!;
      const dernier = cibles[cibles.length - 1]!;
      const ici = document.activeElement;
      if (ev.shiftKey && (ici === premier || !feuille.contains(ici))) {
        ev.preventDefault();
        dernier.focus();
      } else if (!ev.shiftKey && (ici === dernier || !feuille.contains(ici))) {
        ev.preventDefault();
        premier.focus();
      }
    }
  });
  // …and focus follows it: in when a sheet opens (or one face replaces
  // another under her focus), back onto what opened it when it closes.
  if (typeof MutationObserver === 'function') {
    let ouvreur: HTMLElement | null = null;
    let ouverte = false;
    new MutationObserver(() => {
      const feuille = root.querySelector<HTMLElement>('[data-role="liste-sheet"]');
      if (feuille !== null) {
        if (!ouverte) {
          const avant = document.activeElement;
          ouvreur = avant instanceof HTMLElement && avant !== document.body ? avant : null;
        }
        ouverte = true;
        if (!feuille.contains(document.activeElement)) (focalisables(feuille)[0] ?? feuille).focus();
      } else if (ouverte) {
        ouverte = false;
        if (ouvreur !== null && ouvreur.isConnected) ouvreur.focus();
        ouvreur = null;
      }
    }).observe(root, { childList: true, subtree: true });
  }

  root.addEventListener('click', (ev) => {
    const target = (ev.target as HTMLElement).closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');
    if (action === 'produit') {
      // → the signed offer of THAT product — the pixel PARCOURS D'ACHAT S1, in
      // her habillage, pid resolving against her real catalog (base-aware, the
      // same `/s/{slug}` route the reseller shares). Attribution already locked.
      const pid = target.getAttribute('data-pid') ?? '';
      partir(signedHref(window.location.pathname, slug, pid));
    } else if (action === 'favori') {
      // NORTH-STAR-1 — the REAL heart. closest() resolved THIS element, so the
      // tile's `produit` navigation does not fire; preventDefault for parity with
      // the voice chip. EVERY heart carrying this pid flips (verifier blocker: a
      // product can sit in the featured card AND a section — updating only the
      // tapped node left its twin stale, and a tap on the stale twin silently
      // REVERSED the store while looking like a fix).
      ev.preventDefault();
      const pid = target.getAttribute('data-pid') ?? '';
      applyFavoriteState(root, pid, toggleFavorite(pid, dernierPret?.sf.slug));
      // REDESIGN-R4 — the row's count follows, and so does an open B13 page.
      rafraichirActions();
      if (couche !== null) dessinerCouche();
      toast(root, t(isFavorite(pid) ? 'vit.favori_garde' : 'vit.favori_retire'));
    } else if (action === 'panier') {
      // PANIER-VITRINE-1 — the panier is REAL (the favori law): toggle the
      // device-local store, flip EVERY chip carrying this pid (a product can
      // sit in the featured card AND the grid), refresh the band in place,
      // and say honestly where it went. Same action serves the tile chip and
      // the band's « retirer » — one toggle, two surfaces.
      ev.preventDefault();
      // ONE key for write AND read (verifier MINOR): the store is keyed by
      // the same sf.slug the chips and band render from — never the mount's
      // URL slug, so a future alias/redirect cannot split the panier. Chips
      // exist only on READY screens, where dernierPret is always set.
      // REDESIGN-R4 — the same toggle serves the tile's button and a B14 row's
      // « retirer », on the ready AND the empty screen (an empty shop can still
      // hold her panier); the row's count and an open B14 page follow.
      const pid = target.getAttribute('data-pid') ?? '';
      if (vue !== null) {
        // R4-16 — the price her tile showed as she added it.
        const on = togglePanier(vue.sf.slug, pid, articlesPourModif(vue.sf, vue.described).get(pid)?.priceFcfa);
        applyPanierState(root, pid, on);
        rafraichirActions();
        if (couche !== null) dessinerCouche();
        toast(root, t(on ? 'vit.panier_ajoute' : 'vit.panier_retire'));
      }
    } else if (action === 'panier-accepter-prix') {
      // R4-16 — she accepted the new prices her panier page showed: those
      // prices become the ones she saw, and the road to paying opens.
      if (vue !== null) {
        const montres = new Map<string, number>();
        for (const paire of (target.getAttribute('data-prix') ?? '').split(',')) {
          const i = paire.lastIndexOf(':');
          const f = Number(paire.slice(i + 1));
          if (i > 0 && Number.isSafeInteger(f)) montres.set(paire.slice(0, i), f);
        }
        accepterPrix(vue.sf.slug, montres);
        dessinerCouche();
        root.querySelector<HTMLElement>('[data-role="vitrine-couche"] .vt-primbtn')?.focus({ preventScroll: true });
        toast(root, t(montres.size === 1 ? 'vit.panier_prix_accepte' : 'vit.panier_prix_acceptes'));
      }
    } else if (action === 'panier-payer') {
      // PAYER-TOUT-1 — her kept articles, paid at once on the signed road:
      // the SAME `/s/{slug}` link a single article opens, carrying the panier.
      if (vue !== null) {
        const pids = pidsAPayer(vue.sf, vue.described);
        if (pids.length >= 2) {
          partir(`${signedHref(window.location.pathname, slug, '')}?panier=${encodeURIComponent(pids.join(','))}`);
        }
      }
    } else if (action === 'compte') {
      // REDESIGN-R4 B03 — « Mon compte » in the row: what the band opened.
      harness.compte?.ouvrir();
    } else if (action === 'ouvrir-panier') {
      ouvrirCouche('panier');
    } else if (action === 'ouvrir-favoris') {
      ouvrirCouche('favoris');
    } else if (action === 'couche-fermer') {
      fermerCouche();
    } else if (action === 'ancre') {
      // NORTH-STAR round 3 — « Voir tout » is a SCROLL, not a page (the boutique
      // IS this page); a link to nowhere would be the dead button the canon bans.
      const cible = target.getAttribute('data-cible') ?? '';
      document.getElementById(cible)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (action === 'retour') {
      window.history.back();
    } else if (action === 'reessayer') {
      // LIEN-HORS-LIGNE-1 — the signed road retries ITS road; the vitrine its own.
      if (harness.reessayer !== undefined) harness.reessayer();
      else if (target.closest('[data-role="vitrine-incomplet"]') !== null) actualiserEnPlace(target);
      else load(RETRY_MS, false);
    } else if (action === 'decouvrir') {
      // RACINE-HONNETE-1 — the honest root (paste another link), under the
      // deploy base; `/boutiques` was origin-absolute and led to the demo log.
      window.location.href = `${deployBaseFromPath(window.location.pathname)}/`;
    } else if (action === 'liste-creer') {
      // LISTE-REFAIRE — ONE action, two lives. No liste yet (or the way out
      // of a dead handle, data-mode="nouvelle") → the builder that CREATES,
      // pre-checked from her hearts. A liste already → the GESTION sheet
      // (server truth first — the marks live there): « Retirer » on hers,
      // « Ajouter » on the rest, every tap an immediate act, the link stays.
      if (dernierPret === null) return;
      const gardee = listeGardee(dernierPret.sf.slug);
      root.querySelector('[data-role="liste-sheet"]')?.remove();
      rangerVoix(); // LISTE-VOIX — a replaced sheet forgets its note (face-and-wire law)
      rangerGeo(); // GEO-ACHAT-1 — and its pin with it
      if (gardee === undefined || target.getAttribute('data-mode') === 'nouvelle') {
        const articles = articlesPourListe(dernierPret.sf, dernierPret.described);
        const precoche = new Set(articles.filter((p) => isFavorite(p.pid)).map((p) => p.pid));
        root.insertAdjacentHTML('beforeend', renderListeSheet(articles, precoche));
        return;
      }
      root.insertAdjacentHTML('beforeend', renderListeModif({ etape: 'chargement' }));
      const epochAuDepart = gestionEpoch;
      void listePort.lire(gardee.token).then((res) => {
        // Closed while the read was out → paint nothing (the torn-down
        // container law, LISTE-MERCI MINOR 2's lesson). An act that answered
        // meanwhile moved the epoch: this read is then STALE by construction
        // (served before the act's write) and is discarded — the act's own
        // continuation painted the fresher truth.
        const attente = root.querySelector('[data-role="liste-modif-attente"]');
        const sheet = attente?.closest('[data-role="liste-sheet"]');
        if (attente === null || sheet === null || sheet === undefined || dernierPret === null) return;
        if (gestionEpoch !== epochAuDepart) return;
        if (res.status === 'hors-ligne') {
          sheet.outerHTML = renderListeModif({ etape: 'hors-ligne' });
          return;
        }
        if (res.status === 'introuvable') {
          sheet.outerHTML = renderListeModif({ etape: 'introuvable' });
          return;
        }
        tenirGestion(res.liste.articles);
        const composed = composeGestion();
        if (composed === null || (composed.miennes.length === 0 && composed.ajoutables.length === 0)) {
          sheet.outerHTML = renderListeModif({ etape: 'introuvable' });
          return;
        }
        sheet.outerHTML = renderListeGestion(composed.miennes, composed.ajoutables);
      });
    } else if (action === 'liste-fermer') {
      root.querySelector('[data-role="liste-sheet"]')?.remove();
      rangerVoix(); // LISTE-VOIX — mic off, ticker off, note forgotten with its sheet
      rangerGeo(); // GEO-ACHAT-1 — the pin goes with its sheet
    } else if (action === 'liste-voix-demarrer') {
      // LISTE-VOIX — record (or re-record: the old note is REPLACED — one
      // note, one truth). The mic road is the C3 recorder module verbatim;
      // 'refused' is the honest face, and the liste never needs a mic.
      if (enregistreurListe !== null || voixDemande) return; // recording, or the prompt is up
      // VERIFIER MAJOR (handled once) — REFAIRE while her old note is playing
      // must SILENCE it first: recording over her own voice coming out of the
      // speaker is a note nobody can use (the checkout's own founder-reported
      // bug, C3's fix mirrored here).
      if (noteListeAudio !== null) {
        noteListeAudio.pause();
        noteListeAudio = null;
      }
      if (noteListe !== null) {
        URL.revokeObjectURL(noteListe.blobUrl);
        noteListe = null;
      }
      voixDemande = true;
      const epochVoix = voixEpoch;
      // 5-MINUTE NOTES (founder, 2026-08-27) fit the wire ONLY at a voice
      // bitrate: 24 kbps Opus × 300 s ≈ 900 KB ≈ 1.2 M base64 chars, inside
      // the order wire's 1.4 M bound with margin. Speech at 24 kbps Opus is
      // clean; the browser may approximate, so créer mirrors the bound too.
      const enr = creerEnregistreurNote({ audioBitsPerSecond: 24_000 });
      void enr.demarrer().then((etat) => {
        voixDemande = false;
        // The sheet that asked is gone (closed or replaced while the prompt
        // was up) — the grant is orphaned, the microphone goes OFF now.
        if (voixEpoch !== epochVoix) {
          if (etat === 'recording') void enr.arreter();
          return;
        }
        if (etat === 'refused') {
          peindreVoix({ etape: 'refus' });
          return;
        }
        enregistreurListe = enr;
        noteListeSecondes = 0;
        peindreVoix({ etape: 'enregistre', duree: dureeDe(0) });
        noteListeTicker = window.setInterval(() => {
          noteListeSecondes += 1;
          const horloge = root.querySelector('[data-role="liste-voix-duree"]');
          if (horloge !== null) horloge.innerHTML = `<v>${dureeDe(noteListeSecondes)}</v>`;
          // 5 minutes max (founder, 2026-08-27: « make 5 mn max instead of
          // 30 seconds ») — at the voice bitrate above, the longest note
          // still fits the wire.
          if (noteListeSecondes >= 300) void arreterVoix();
        }, 1_000);
      });
    } else if (action === 'liste-voix-arreter') {
      void arreterVoix();
    } else if (action === 'liste-voix-supprimer') {
      rangerVoix();
      peindreVoix({ etape: 'repos' });
    } else if (action === 'liste-voix-lire') {
      // Her own replay, on her own phone — the blob URL never leaves it.
      // Play/pause toggle with the aria swap the VOIX-ÉTAT law demands: the
      // button SAYS what tapping it will do.
      if (noteListe === null) return;
      const bouton = target as HTMLButtonElement;
      if (noteListeAudio !== null && !noteListeAudio.paused) {
        noteListeAudio.pause();
        return;
      }
      const repos = (): void => {
        bouton.setAttribute('aria-label', t('vit.liste_voix_ecouter'));
        bouton.textContent = t('vit.liste_voix_ecouter');
      };
      noteListeAudio = new Audio(noteListe.blobUrl);
      noteListeAudio.addEventListener('ended', repos);
      noteListeAudio.addEventListener('pause', repos);
      bouton.setAttribute('aria-label', t('vit.liste_voix_pause'));
      bouton.textContent = t('vit.liste_voix_pause');
      // A blob that will not play lands back on repos — never a dead button.
      noteListeAudio.play().catch(repos);
    } else if (action === 'liste-geo-demander') {
      // GEO-ACHAT-1 (liste half) — one tap, HER choice; the browser's
      // permission prompt answers first. A refusal (hers, a phone without
      // GPS, a fix that never comes — the 10 s timeout is the way out) lands
      // on the honest face, and the written address stays the whole road.
      if (typeof navigator === 'undefined' || navigator.geolocation === undefined) {
        geoListe = 'refus';
        peindreGeo();
        return;
      }
      geoListe = 'encours';
      peindreGeo();
      const epochGeo = geoEpoch;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          // A fix landing after the sheet moved on is DROPPED (the C3 law:
          // an act she can no longer see is an act she cannot retract).
          if (geoEpoch !== epochGeo || geoListe !== 'encours') return;
          // GEO-ACHAT-2 — the fix is a CANDIDATE: the map asks first, and
          // only « Confirmer » keeps it.
          pinCandidatListe = {
            // Six decimals ≈ 11 cm — every digit past that is noise on the
            // wire pretending to be precision.
            lat: Math.round(pos.coords.latitude * 1e6) / 1e6,
            lng: Math.round(pos.coords.longitude * 1e6) / 1e6,
            ...(Number.isFinite(pos.coords.accuracy)
              ? { accuracy: Math.min(100_000, Math.max(0, Math.round(pos.coords.accuracy))) }
              : {}),
          };
          // GEO-CARTE-PRO — the capture is also the recentre anchor.
          fixOrigineListe = pinCandidatListe;
          geoListe = 'carte';
          peindreGeo();
        },
        () => {
          if (geoEpoch !== epochGeo || geoListe !== 'encours') return;
          geoListe = 'refus';
          peindreGeo();
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
      );
    } else if (action === 'liste-geo-recentrer') {
      // GEO-CARTE-PRO — the viseur undoes her drags: the candidate returns
      // to the CAPTURED fix, accuracy and all. Never a new sensor read.
      if (geoListe !== 'carte' || fixOrigineListe === null) return;
      pinCandidatListe = { ...fixOrigineListe };
      peindreGeo();
    } else if (action === 'liste-geo-confirmer') {
      // GEO-ACHAT-2 — HER answer to the map's one question: the only line
      // on this sheet that turns a candidate into a kept pin.
      if (geoListe !== 'carte' || pinCandidatListe === null) return;
      pinListe = pinCandidatListe;
      pinCandidatListe = null;
      geoListe = 'faite';
      peindreGeo();
    } else if (action === 'liste-geo-carte-annuler') {
      // « Ce n'est pas là » is a full answer: nothing kept, the quiet offer.
      pinCandidatListe = null;
      fixOrigineListe = null;
      geoListe = 'repos';
      peindreGeo();
    } else if (action === 'liste-geo-retirer') {
      // Retirer is total: no coordinate survives it anywhere in this app.
      pinListe = null;
      geoListe = 'repos';
      peindreGeo();
    } else if (action === 'liste-valider') {
      // Read what she checked and how she signs — refusals are INLINE and
      // actionable (« dites-nous votre prénom » is a field she can fill),
      // never an error wall over the sheet.
      if (dernierPret === null) return;
      const sfSlug = dernierPret.sf.slug;
      const pids: string[] = [];
      for (const box of root.querySelectorAll<HTMLInputElement>('input[data-liste-pid]')) {
        if (box.checked) pids.push(box.getAttribute('data-liste-pid') ?? '');
      }
      const nom = (root.querySelector<HTMLInputElement>('[data-role="liste-nom"]')?.value ?? '').trim();
      const alerte = root.querySelector<HTMLElement>('[data-role="liste-alerte"]');
      const direAlerte = (message: string): void => {
        if (alerte !== null) {
          alerte.textContent = message;
          alerte.hidden = false;
        }
      };
      // VERIFIER m3 (handled once) — a create while the recorder is RUNNING
      // would drop the take with neither « gardée » nor « perdue »: the one
      // road where a note could vanish unnamed. Refused inline instead —
      // Arrêter is under her thumb.
      if (enregistreurListe !== null || voixDemande) return direAlerte(t('vit.liste_voix_en_cours'));
      // The wire bound, mirrored INLINE (the whatsappDigits-band pattern): a
      // browser that ignored the bitrate request could mint a note the door
      // would refuse with a generic erreur — she learns HERE, with the fix
      // under her thumb (refaire, plus courte).
      if (noteListe !== null && noteDepasseLaVoie(noteListe.audioB64.length)) {
        return direAlerte(t('vit.liste_voix_trop_longue'));
      }
      if (pids.length === 0) return direAlerte(t('vit.liste_vide_choix'));
      // The door's ceiling, mirrored INLINE (verifier MINOR 2): a 21st check
      // must be told the rule, never met with a generic erreur a retry can
      // never fix.
      if (pids.length > LISTE_MAX_ARTICLES) return direAlerte(t('vit.liste_trop'));
      if (nom === '') return direAlerte(t('vit.liste_nom_manque'));
      // The service's own name rule, mirrored INLINE: a sign it cannot show
      // (an emoji, another script) is told while the field is under her thumb.
      if (!NOM_LISTE.test(nom)) return direAlerte(t('vit.liste_nom_signe'));
      // LISTE-MERCI — the optional WhatsApp opt-in. Present, it must satisfy
      // the SAME bands `whatsappDigits` will apply server-side (8 Burkina
      // digits, or 10–15 international — a bare 9 is neither), so she learns
      // about a typo while the field is still under her thumb, never from a
      // served refusal wearing the generic erreur (verifier MINOR 1).
      const tel = (root.querySelector<HTMLInputElement>('[data-role="liste-tel"]')?.value ?? '').trim();
      if (tel !== '') {
        const chiffres = tel.replace(/^\+/, '').replace(/^00/, '').replace(/[\s.\-()]/g, '');
        const bande = chiffres.length === 8 || (chiffres.length >= 10 && chiffres.length <= 15);
        if (!/^\d+$/.test(chiffres) || !bande) return direAlerte(t('vit.liste_tel_invalide'));
      }
      // LISTE-ADRESSE — the optional private-address block. Touching ANY of
      // its fields is the choice, and then the two a delivery cannot happen
      // without (quartier, phone) refuse inline while under her thumb. The
      // zone is composed EXACTLY as this boutique's own checkout composes a
      // buyer's destination — same trust, same bytes.
      const quartierL = (root.querySelector<HTMLSelectElement>('[data-role="liste-quartier"]')?.value ?? '').trim();
      const telL = (root.querySelector<HTMLInputElement>('[data-role="liste-tel-livraison"]')?.value ?? '').trim();
      const repereL = (root.querySelector<HTMLInputElement>('[data-role="liste-repere"]')?.value ?? '').trim();
      let livraison: ListeLivraison | undefined;
      // LISTE-VOIX — a RECORDED repère touches the block exactly as a typed
      // one does: a voice note with no quartier and no phone is a delivery
      // that cannot happen, refused inline while under her thumb.
      // GEO-ACHAT-1 — a kept pin is the same kind of touch, for the same
      // reason: a pin alone is a door nobody can call ahead to.
      if (quartierL !== '' || telL !== '' || repereL !== '' || noteListe !== null || pinListe !== null) {
        if (quartierL === '') return direAlerte(t('vit.liste_quartier_manque'));
        if (telL === '') return direAlerte(t('vit.liste_tel_livraison_manque'));
        livraison = {
          telephone: telL, quartier: quartierL, repere: repereL,
          zone: `${quartierL}, ${villeDe(dernierPret.sf.zone)}`,
          ...(noteListe !== null ? { audioB64: noteListe.audioB64 } : {}),
          // GEO-ACHAT-1 — present only while « Position ajoutée » stands.
          ...(pinListe !== null ? { pin: pinListe } : {}),
        };
      }
      const bouton = target as HTMLButtonElement;
      bouton.disabled = true;
      bouton.textContent = t('vit.liste_creation');
      void listePort.creer(sfSlug, nom, pids, tel === '' ? undefined : tel, livraison).then((res) => {
        if (res.status !== 'creee') {
          bouton.disabled = false;
          bouton.textContent = t('vit.liste_creer_cta');
          direAlerte(t(res.status === 'nom' ? 'vit.liste_nom_signe' : 'vit.liste_erreur'));
          return;
        }
        // The handle is kept BEFORE the link is shown, so a phone that dies
        // mid-celebration still owns its liste on the next visit. Made while
        // signed in, it carries her session and is kept where her session
        // lives, so it leaves the phone with her (vitrine/liste.ts).
        const local = localStorageOrUndefined();
        const onglet = (() => { try { return window.sessionStorage; } catch { return undefined; } })();
        const signee = sessionActive(local, onglet);
        garderListe(sfSlug, {
          token: res.liste.token,
          editCle: res.liste.editCle,
          nom,
          pids,
          createdAt: new Date().toISOString(),
          ...(signee !== undefined ? { session: signee.session } : {}),
        }, signee === undefined || sessionGardee(local) !== undefined ? 'local' : 'onglet');
        const sheet = root.querySelector('[data-role="liste-sheet"]');
        if (sheet !== null) sheet.outerHTML = renderListeLien(lienDeListe(res.liste.token), res.noteVocale === 'perdue');
        // The note was consumed by the create (kept or honestly lost) — the
        // celebration face must never hide a live recorder state behind it.
        rangerVoix();
        rangerGeo(); // GEO-ACHAT-1 — the pin was consumed by the create too
        remplirListeSlot();
      });
    } else if (action === 'liste-retirer' || action === 'liste-ajouter') {
      // LISTE-REFAIRE-2 — ONE TAP, ONE ACT (founder: the save word confused
      // « remove »). The next selection is computed from the held SERVER
      // truth, the door refusals are mirrored inline BEFORE the wire is
      // spent, and while an act is on the road every row button sleeps so
      // two taps can never race each other's selection.
      if (dernierPret === null || listeEnGestion === null || acteEnCours) return;
      const sfSlug = dernierPret.sf.slug;
      const gardee = listeGardee(sfSlug);
      if (gardee === undefined) return;
      const pid = target.getAttribute('data-pid') ?? '';
      const alerte = root.querySelector<HTMLElement>('[data-role="liste-alerte"]');
      const direAlerte = (message: string): void => {
        if (alerte !== null) {
          alerte.textContent = message;
          alerte.hidden = false;
          // A refusal must be SEEN to be a refusal (verifier MAJOR 4): on a
          // full sheet the tapped row can sit far below the message.
          alerte.scrollIntoView?.({ block: 'nearest' });
        }
      };
      const actuels = listeEnGestion.map((a) => a.pid);
      // LISTE-FERMER (founder, 2026-08-27) — the last article's Retirer is no
      // longer refused: it ASKS. The sheet swaps to the confirm face — cause
      // and effect stated, nothing on the wire until she answers.
      if (action === 'liste-retirer' && actuels.length <= 1) {
        const sheet = root.querySelector('[data-role="liste-sheet"][data-face="gestion"]');
        if (sheet !== null) sheet.outerHTML = renderListeFermerConfirm(t('vit.liste_fermer_question'));
        return;
      }
      // The twenty bind HER OWN wishes: a gift a friend made is not one she
      // added, so it never takes one of her places (the service's own rule).
      const siennes = listeEnGestion.filter((a) => !a.offert).length;
      if (action === 'liste-ajouter' && siennes >= LISTE_MAX_ARTICLES) return direAlerte(t('vit.liste_trop'));
      const pids = action === 'liste-retirer' ? actuels.filter((p) => p !== pid) : [...actuels, pid];
      const boutons = [...root.querySelectorAll<HTMLButtonElement>('[data-role="liste-sheet"] .vt-liste-row-btn')];
      for (const b of boutons) b.disabled = true;
      acteEnCours = true;
      void listePort.modifier(gardee.token, gardee.editCle, pids).then((res) => {
        acteEnCours = false;
        if (res.status !== 'modifiee') {
          // The way out of a failed act: the buttons wake, the reason shows.
          for (const b of boutons) b.disabled = false;
          direAlerte(t('vit.liste_erreur'));
          return;
        }
        gestionEpoch += 1;
        // The handle may have been REPLACED while the act was on the road (a
        // dead liste's nouvelle-create, verifier MINOR 5) — a stale act must
        // never overwrite the fresh handle nor repaint another liste's sheet.
        if (listeGardee(sfSlug)?.token !== gardee.token) return;
        // The SERVICE's answer drives everything: the handle (so the card
        // can never drift), the held truth, and the repaint — the row she
        // acted on visibly moves, which IS the feedback.
        garderListe(sfSlug, { ...gardee, pids: res.liste.articles.map((a) => a.pid) });
        tenirGestion(res.liste.articles);
        remplirListeSlot();
        // Closed while the act was out → the act still happened (the server
        // answered; handle and card above are already true); only the paint
        // is skipped. The paint targets ONLY the gestion face and the
        // attente it may have been reopened into — never the create builder,
        // the link celebration, or (LISTE-CADEAUX) the cadeaux/fermer faces,
        // which a late act answer must not overwrite.
        const sheet = root.querySelector('[data-role="liste-sheet"][data-face="gestion"], [data-role="liste-sheet"][data-face="attente"]');
        const composed = composeGestion();
        if (sheet !== null && composed !== null) sheet.outerHTML = renderListeGestion(composed.miennes, composed.ajoutables);
      });
    } else if (action === 'liste-fermer-demande') {
      // LISTE-FERMER-2 — the direct road to the SAME question. Nothing on
      // the wire until she answers; the acteEnCours guard is belt and
      // braces (the button already sleeps with its row-btn siblings).
      if (acteEnCours) return;
      const sheet = root.querySelector('[data-role="liste-sheet"][data-face="gestion"]');
      if (sheet !== null) sheet.outerHTML = renderListeFermerConfirm(t('vit.liste_fermer_directe'));
    } else if (action === 'liste-garder') {
      // LISTE-FERMER — the dignified way back from the question: recompose
      // the gestion sheet from the HELD truth. Zero wire, nothing lost.
      const sheet = root.querySelector('[data-role="liste-sheet"][data-face="fermer"]');
      const composed = composeGestion();
      if (sheet !== null && composed !== null) sheet.outerHTML = renderListeGestion(composed.miennes, composed.ajoutables);
    } else if (action === 'liste-fermer-liste') {
      // LISTE-FERMER — the confirmed close. One act at a time (the gestion
      // acts' own law), both buttons sleep while it rides, and a failure
      // wakes them with the reason — the way out the RENDU-RÉEL law demands.
      if (dernierPret === null || acteEnCours) return;
      const sfSlug = dernierPret.sf.slug;
      const gardee = listeGardee(sfSlug);
      if (gardee === undefined) return;
      const alerte = root.querySelector<HTMLElement>('[data-role="liste-alerte"]');
      const bouton = target as HTMLButtonElement;
      const garderBouton = root.querySelector<HTMLButtonElement>('[data-action="liste-garder"]');
      bouton.disabled = true;
      if (garderBouton !== null) garderBouton.disabled = true;
      bouton.textContent = t('vit.liste_fermeture');
      acteEnCours = true;
      void listePort.fermer(gardee.token, gardee.editCle).then((res) => {
        acteEnCours = false;
        if (res.status !== 'fermee') {
          bouton.disabled = false;
          if (garderBouton !== null) garderBouton.disabled = false;
          bouton.textContent = t('vit.liste_fermer_cta');
          if (alerte !== null) {
            alerte.textContent = t('vit.liste_erreur');
            alerte.hidden = false;
          }
          return;
        }
        gestionEpoch += 1;
        // The handle-token anchor (the gestion acts' MINOR-5 law): a close
        // that raced a nouvelle-create must never erase the FRESH handle.
        if (listeGardee(sfSlug)?.token === gardee.token) oublierListe(sfSlug);
        listeEnGestion = null;
        remplirListeSlot();
        // Closed mid-act → the close still happened (handle and card above
        // are already true); only the farewell paint is skipped.
        const sheet = root.querySelector('[data-role="liste-sheet"][data-face="fermer"]');
        if (sheet !== null) sheet.outerHTML = renderListeFermee();
      });
    } else if (action === 'liste-cadeaux') {
      // LISTE-CADEAUX — her gifts, read FRESH on every open: the marks, the
      // journeys and the code live server-side (the gestion sheet's own
      // server-truth-first law). The same action is the hors-ligne retry.
      if (dernierPret === null) return;
      const gardee = listeGardee(dernierPret.sf.slug);
      root.querySelector('[data-role="liste-sheet"]')?.remove();
      if (gardee === undefined) return;
      root.insertAdjacentHTML('beforeend', renderListeCadeaux({ etape: 'chargement' }));
      void listePort.cadeaux(gardee.token, gardee.editCle).then((res) => {
        // Torn down while the read was out → paint nothing (the teardown law).
        const attente = root.querySelector('[data-role="liste-cadeaux-attente"]');
        const sheet = attente?.closest('[data-role="liste-sheet"]');
        if (attente === null || sheet === null || sheet === undefined || dernierPret === null) return;
        if (res.status === 'hors-ligne') {
          sheet.outerHTML = renderListeCadeaux({ etape: 'hors-ligne' });
          return;
        }
        if (res.status === 'introuvable') {
          sheet.outerHTML = renderListeCadeaux({ etape: 'introuvable' });
          return;
        }
        // Names resolve through the WHOLE catalogue (épuisé included — a
        // granted wish may have sold out since); one the catalogue no longer
        // carries at all keeps its row under a plain name.
        const catalogue = articlesPourModif(dernierPret.sf, dernierPret.described);
        const rows = res.cadeaux.map((cadeau) => ({
          titre: catalogue.get(cadeau.pid)?.name ?? t('vit.liste_cadeaux_article'),
          cadeau,
        }));
        sheet.outerHTML = renderListeCadeaux({ etape: 'cadeaux', rows });
      });
    } else if (action === 'liste-partager') {
      const porte = target.getAttribute('data-lien');
      const gardee = dernierPret !== null ? listeGardee(dernierPret.sf.slug) : undefined;
      const lien = porte ?? (gardee !== undefined ? lienDeListe(gardee.token) : undefined);
      if (lien !== undefined) void partagerLien(lien);
    } else if (action === 'liste-copier') {
      const lien = target.getAttribute('data-lien');
      if (lien !== null) void copierLien(lien);
    } else if (action === 'liste-produit') {
      // The friend's card → THAT product's own signed fiche, carrying the
      // liste token so the order can name it (per-product checkout — the
      // no-combined-cart law holds on the gift road).
      const pid = target.getAttribute('data-pid') ?? '';
      if (listeToken !== undefined) {
        window.location.href = `${signedHref(window.location.pathname, slug, pid)}&liste=${encodeURIComponent(listeToken)}`;
      }
    } else if (action === 'liste-tout-panier') {
      // A convenience for the friend: every ungiven, in-stock wish onto the
      // device-local shelf. NEVER a checkout — the panier's own law.
      if (dernierPret !== null && listeAmie !== 'chargement' && listeAmie.status === 'liste') {
        const catalogue = articlesPourListe(dernierPret.sf, dernierPret.described);
        const disponibles = new Set(catalogue.map((p) => p.pid));
        for (const a of listeAmie.liste.articles) {
          if (!a.offert && disponibles.has(a.pid) && !inPanier(dernierPret.sf.slug, a.pid)) {
            const on = togglePanier(dernierPret.sf.slug, a.pid, catalogue.find((p) => p.pid === a.pid)?.priceFcfa);
            applyPanierState(root, a.pid, on);
          }
        }
        rafraichirActions();
        toast(root, t('vit.liste_panier_fait'));
      }
    } else if (action === 'liste-reessayer') {
      chargerListe();
    }
  });
}

/** What a keyboard can reach inside an element, in document order. */
function focalisables(el: HTMLElement): HTMLElement[] {
  return [
    ...el.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
  ].filter((c) => !(c as HTMLButtonElement).disabled && c.closest('[hidden]') === null && c.getClientRects().length > 0);
}

/** Flip every heart carrying this pid — exported so the sync is testable by
 *  execution against a stub root, not by grepping source text. */
export function applyFavoriteState(
  scope: { querySelectorAll(sel: string): ArrayLike<Element> & Iterable<Element> },
  pid: string,
  on: boolean,
): void {
  for (const el of scope.querySelectorAll(`[data-action="favori"][data-pid="${pid}"]`)) {
    el.classList.toggle('vt-fav-on', on);
    el.setAttribute('aria-pressed', String(on));
  }
}

/** PANIER-VITRINE-1 — flip every panier chip carrying this pid (the
 *  applyFavoriteState law, same reason: twins must never disagree). */
export function applyPanierState(
  scope: { querySelectorAll(sel: string): ArrayLike<Element> & Iterable<Element> },
  pid: string,
  on: boolean,
): void {
  for (const el of scope.querySelectorAll(`[data-action="panier"][data-pid="${pid}"]`)) {
    el.classList.toggle('vt-pan-on', on);
    el.setAttribute('aria-pressed', String(on));
  }
}

function toast(root: HTMLElement, message: string): void {
  root.querySelector('.vt-toast')?.remove();
  const el = document.createElement('div');
  el.className = 'vt-toast';
  // ANNONCES-1 — the screen reader hears the note once, from the status line.
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `${iconCheck(14, '#8FD4B4', 2.6)}${message}`;
  annoncer(el.textContent ?? '', 2800);
  root.appendChild(el);
  window.setTimeout(() => el.remove(), 2800);
}
