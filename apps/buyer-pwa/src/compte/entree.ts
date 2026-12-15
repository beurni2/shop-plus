import { t } from '../i18n';
import { icon } from '../icons';
import { grandTeintIcon } from '../grand-teint-icons';
import { verdictBande, type OrderOutcome } from '../cliente/quote-port';
import type { ComptePort } from './port';
import { decidee, estInvitee, liensDus, marquerDecidee, oublierLien, retenirLien, sessionActive, type LienDu } from './garde';
import { monterCompte, type BoutiquePorte, type EcranCompte, type LectureBoutique } from './ecrans';

/**
 * ═══ COMPTE-CLIENTE — THE BOUTIQUE'S FRONT STEP ═══
 *
 * A boutique link opens on the three doors (create an account · sign in ·
 * continue without one) unless she is already signed in on this phone or
 * already chose « Continuer sans compte » in this tab. Past the doors the
 * boutique mounts exactly as before; « Mon compte » (REDESIGN-R4 B03) is the
 * first of the boutique's compact actions under her header, opening her
 * account, or (B17) why an account helps, for a guest who changes her mind.
 * Opened from there, her account is ONE step in the phone's history: Back —
 * the phone's, or « Retour » — brings her boutique back.
 *
 * The order bands (« Ma commande », « Mes articles », and « Mes commandes »
 * when the phone keeps two or more — COMMANDES-GARDEES-1) are hers too and are
 * never removed by this step: they stay at the head of the shell.
 */

export const BANDES_COMMANDE: ReadonlySet<string> = new Set(['ma-commande', 'mes-articles', 'mes-commandes']);

export interface OptsEntree {
  readonly port: ComptePort;
  readonly local: Storage | undefined;
  readonly onglet: Storage | undefined;
  /** Mounts the boutique into the shell. REDESIGN-R4 B03: « Mon compte » rides
   *  in the boutique's own compact row (under her header) — it is handed her
   *  first name, read at each draw, and what the chip opens. */
  readonly monterBoutique: (compte: { readonly prenom: () => string | undefined; readonly ouvrir: () => void }) => void;
  /** COMPTE-CLIENTE-2 / PORTE-BELLE — her boutique, from the SAME read that draws it. */
  readonly boutique?: Promise<BoutiquePorte | undefined>;
  /** « Mes commandes » — open one order's tracking (with its door's key, when her account kept one). */
  readonly ouvrirSuivi?: (orderId: string, buyerRef: string, porte?: string) => void;
  /** MON-COMPTE-PLUS — « Mon panier » / « Mes coups de cœur »: read a boutique
   *  and link back into it. */
  readonly lireBoutique?: (slug: string) => Promise<LectureBoutique>;
  readonly lienBoutique?: (slug: string) => string;
}

/** What « Mon compte » needs beyond her session, handed down unchanged. */
const plus = (o: Pick<OptsEntree, 'lireBoutique' | 'lienBoutique'>) => ({
  ...(o.lireBoutique !== undefined ? { lireBoutique: o.lireBoutique } : {}),
  ...(o.lienBoutique !== undefined ? { lienBoutique: o.lienBoutique } : {}),
});

/**
 * The band, for her name or for a guest (MON-COMPTE-PLUS, founder: « make it
 * more professional and well structured »): her initial in a round — or the
 * person glyph for a guest — « Mon compte » above her first name or « Se
 * connecter », and the arrow that says it opens. Her name is a server byte:
 * text only, never markup.
 */
function bande(prenom: string | undefined, ouvrir: (ecran: EcranCompte) => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ma-commande bande-compte';
  b.setAttribute('data-role', 'mon-compte');
  const pastille = document.createElement('span');
  pastille.className = 'bande-pastille';
  pastille.setAttribute('aria-hidden', 'true');
  if (prenom !== undefined && prenom !== '') pastille.textContent = prenom.charAt(0).toUpperCase();
  else pastille.innerHTML = grandTeintIcon.profil(18);
  if (prenom === undefined) b.setAttribute('data-invitee', '');
  const mots = document.createElement('span');
  mots.className = 'bande-mots';
  const surtitre = document.createElement('span');
  surtitre.className = 'bande-surtitre';
  surtitre.textContent = t('compte.bande.titre');
  const nom = document.createElement('span');
  nom.className = 'ma-commande-ref bande-nom';
  nom.textContent = prenom ?? t('compte.bande.invitee');
  mots.append(surtitre, nom);
  b.append(pastille, mots);
  b.insertAdjacentHTML('beforeend', icon('chevron', 'ma-commande-chevron'));
  b.addEventListener('click', () => ouvrir(prenom !== undefined ? 'profil' : 'porte'));
  return b;
}

/** Under the order bands, above everything else. */
function placerBande(app: HTMLElement, b: HTMLElement): void {
  app.querySelector('[data-role="mon-compte"]')?.remove();
  const dernieres = Array.from(app.children).filter((e) => BANDES_COMMANDE.has(e.getAttribute('data-role') ?? ''));
  const apres = dernieres[dernieres.length - 1];
  if (apres !== undefined) apres.after(b);
  else app.prepend(b);
}

export function monterEntreeCompte(app: HTMLElement, opts: OptsEntree): void {
  const vider = (): void => {
    for (const enfant of Array.from(app.children)) {
      if (!BANDES_COMMANDE.has(enfant.getAttribute('data-role') ?? '')) enfant.remove();
    }
    window.scrollTo?.(0, 0);
  };

  const ouvrirCompte = (ecran: EcranCompte, versBoutique: () => void = suivre): void => {
    vider();
    const main = document.createElement('main');
    app.append(main);
    monterCompte(main, {
      port: opts.port, local: opts.local, onglet: opts.onglet, ecran, versBoutique,
      ...(opts.boutique !== undefined ? { boutique: opts.boutique } : {}),
      ...(opts.ouvrirSuivi !== undefined ? { ouvrirSuivi: opts.ouvrirSuivi } : {}),
      ...plus(opts),
    });
  };

  /** REDESIGN-R4 — her account, opened from her boutique's row, as one step. */
  let pasCompte = false;
  const surRetourCompte = (): void => {
    // A page of her account closing onto « Mon compte » is not this step's return.
    if ((window.history.state as { compteVue?: unknown } | null)?.compteVue === true) return;
    window.removeEventListener('popstate', surRetourCompte);
    pasCompte = false;
    suivre();
  };
  /** Done with her account (back, signed in or out, gone without one): the
   *  step's return brings her boutique back. */
  const quitterCompte = (): void => {
    if (pasCompte) window.history.back();
    else suivre();
  };
  function suivre(): void {
    const g = sessionActive(opts.local, opts.onglet);
    if (g === undefined && !estInvitee(opts.onglet)) {
      ouvrirCompte('porte');
      return;
    }
    vider();
    opts.monterBoutique({
      prenom: () => sessionActive(opts.local, opts.onglet)?.prenom,
      ouvrir: () => {
        if (!pasCompte) {
          try {
            window.history.pushState({ compteVue: true }, '');
            pasCompte = true;
            window.addEventListener('popstate', surRetourCompte);
          } catch {
            /* a page that keeps no history: « Retour » still brings her boutique back */
          }
        }
        ouvrirCompte(sessionActive(opts.local, opts.onglet) !== undefined ? 'profil' : 'invitation', quitterCompte);
      },
    });
  }

  suivre();
}

/**
 * ═══ COMPTE-CLIENTE-2 — « MON COMPTE » ON THE PRODUCT AND PAYMENT PAGES ═══
 *
 * (Founder « fix the ones still open »: the account « as well with the
 * payment pwa ».) No doors here — they belong to the boutique link — only the
 * band, and it opens her account ON TOP of the page, never in its place: the
 * product page and any payment in progress stay mounted underneath, untouched,
 * and « Retour » closes the layer onto them exactly as she left them.
 */
export function monterBandeCompte(
  app: HTMLElement,
  opts: Omit<OptsEntree, 'monterBoutique' | 'boutique'>,
): void {
  // Android's Back closes the layer, as « Retour » does — never the payment
  // under it (verifier minor 3): opening adds ONE history entry, Back takes it
  // and closes; a button close takes it back itself.
  let entree = false;
  const retirer = (): void => {
    document.querySelector('[data-role="compte-voile"]')?.remove();
    document.body.classList.remove('compte-voile-ouvert');
    poser();
  };
  const surRetour = (): void => {
    // REDESIGN-R4 B21 — a page of her account closing onto « Mon compte » stays in the layer.
    if ((window.history.state as { compteCalque?: unknown } | null)?.compteCalque === true) return;
    entree = false;
    window.removeEventListener('popstate', surRetour);
    retirer();
  };
  const fermer = (): void => {
    if (entree) {
      entree = false;
      window.removeEventListener('popstate', surRetour);
      window.history.back();
    }
    retirer();
  };
  const ouvrir = (ecran: EcranCompte): void => {
    retirer();
    if (!entree) {
      window.history.pushState({ compteCalque: true }, '');
      entree = true;
      window.addEventListener('popstate', surRetour);
    }
    const voile = document.createElement('div');
    voile.className = 'compte-voile';
    voile.setAttribute('data-role', 'compte-voile');
    voile.setAttribute('role', 'dialog');
    voile.setAttribute('aria-modal', 'true');
    const main = document.createElement('main');
    voile.append(main);
    document.body.append(voile);
    document.body.classList.add('compte-voile-ouvert');
    monterCompte(main, {
      port: opts.port, local: opts.local, onglet: opts.onglet, ecran, versBoutique: fermer, enCalque: true,
      ...(opts.ouvrirSuivi !== undefined ? { ouvrirSuivi: (orderId: string, buyerRef: string, porte?: string) => { fermer(); opts.ouvrirSuivi?.(orderId, buyerRef, porte); } } : {}),
      ...plus(opts),
    });
  };
  function poser(): void {
    placerBande(app, bande(sessionActive(opts.local, opts.onglet)?.prenom, ouvrir));
  }
  poser();
}

/**
 * COMPTE-CLIENTE-2 — « Mes commandes » learns each order she makes while
 * signed in. Best effort and never awaited — her order is already hers on the
 * service; a missed link costs the list one row, never the order. A guest's
 * order is linked to nobody.
 *
 * MES-COMMANDES-PAYEES (founder, 2026-09-24) — told at the create, it only
 * REMEMBERS the order as owed to the session signed in now (`retenirLien`);
 * told again with `payee` — the service said her money moved — it sends the
 * owed link, under that session, once per order per page. An order never paid
 * never joins her list. The page keeps what it was told too, so a store that
 * refuses every write costs the next visit, never the payment seen here.
 */
export type Rattacheur = (c: { readonly orderId: string; readonly buyerRef: string; readonly porte?: string; readonly payee?: true }) => void;

export function creerRattacheur(
  port: ComptePort,
  local: Storage | undefined,
  onglet: Storage | undefined,
): Rattacheur {
  const envoyes = new Set<string>();
  const dus = new Map<string, LienDu>();
  const decidees = new Set<string>();
  return (c) => {
    if (c.payee !== true) {
      // The first create decides whose the order is; a retried payment answers
      // the same order again and never re-aims it (verifier BLOCKER).
      if (decidees.has(c.orderId) || decidee(onglet, c.orderId)) return;
      decidees.add(c.orderId);
      marquerDecidee(onglet, c.orderId);
      const g = sessionActive(local, onglet);
      if (g === undefined) return;
      const l = { orderId: c.orderId, buyerRef: c.buyerRef, session: g.session, ...(c.porte !== undefined ? { porte: c.porte } : {}) };
      dus.set(c.orderId, l);
      retenirLien(local, onglet, l);
      return;
    }
    // The page's copy stands in only for a store that refused, and only while
    // that session is still hers here: a sign-out forgets it (verifier minor 2).
    const memoire = dus.get(c.orderId);
    const l =
      liensDus(local, onglet).find((x) => x.orderId === c.orderId) ??
      (memoire !== undefined && memoire.session === sessionActive(local, onglet)?.session ? memoire : undefined);
    if (l === undefined || envoyes.has(c.orderId)) return;
    envoyes.add(c.orderId);
    void port
      .commandes(l.session, [{ orderId: l.orderId, buyerRef: l.buyerRef, ...(l.porte !== undefined ? { porte: l.porte } : {}) }])
      .then((r) => {
        // No network, or the book could not answer (a server error reads
        // « indisponible », verifier minor 3): still owed — the next « paid »
        // sight, or the next visit, sends it. So does a door's per-address ceiling: « wait a minute ».
        if (r.kind === 'hors_ligne' || (r.kind === 'refus' && (r.reason === 'indisponible' || r.reason === 'too_many_requests'))) {
          envoyes.delete(c.orderId);
          return;
        }
        // Linked, or the book answered by name (her session ended since): owed no more.
        dus.delete(c.orderId);
        oublierLien(local, onglet, c.orderId);
      })
      .catch(() => undefined);
  };
}

/**
 * MES-COMMANDES-PAYEES — the tab that paid may have closed before the operator
 * confirmed. On each visit, every order still owed asks the service once:
 * paid ⇒ it joins her list; anything else ⇒ asked again next visit. The same
 * rule as the band at the head of her pages (`verdictBande`): a payment that
 * failed stays owed too — « Réessayer » answers the same order, and money the
 * provider confirms late opens a refund she must be able to follow from here.
 */
export function lierLesCommandesDues(
  port: ComptePort,
  local: Storage | undefined,
  onglet: Storage | undefined,
  lireEtat: (orderId: string, buyerRef: string) => Promise<OrderOutcome>,
): void {
  const liens = liensDus(local, onglet);
  if (liens.length === 0) return;
  const rattacher = creerRattacheur(port, local, onglet);
  for (const l of liens) {
    void lireEtat(l.orderId, l.buyerRef).then((r) => {
      if (verdictBande(r) === 'payee') rattacher({ orderId: l.orderId, buyerRef: l.buyerRef, payee: true });
    });
  }
}
