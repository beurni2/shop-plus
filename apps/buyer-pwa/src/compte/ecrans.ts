import { t, tf } from '../i18n';
import { esc } from '../format';
import { caretApresChiffres, telEnPaires } from '../cliente/telephone';
import { dateCourte, referenceCourte } from '../cliente/screens';
import type { ArticleCompte, ArticlesCompte, CommandeCompte, ComptePort, Echec, ProfilCliente } from './port';
import { garderSession, marquerInvitee, oublierCommandesDuCompte, oublierMarquesDuCompte, oublierSessions, rafraichirSession, sessionActive } from './garde';
import { icon } from '../icons';
import { iconBack, iconBag, iconChevron, iconHeart, iconPersonne, iconShieldCheck } from '../vitrine/icons';
import { grandTeintIcon } from '../grand-teint-icons';
import { applyTheme, type VitrineThemeKey } from '../vitrine/themes';

/**
 * ═══ COMPTE-CLIENTE — HER ACCOUNT SCREENS (founder order 2026-09-24) ═══
 *
 * « When buyer tap a reseller boutique link to open his boutique, show a
 * screen asking the buyer to sign in or sign up if they he doesn't have an
 * account yet or continue as guest. When buyer taps sign up, ask name, family
 * name, email as optional, phone number, and password, and make sure for buyer
 * who got an account has a profile section where his infos are there and
 * safe. »
 *
 *   porte        — the three doors: create, sign in, continue without one.
 *                  Continuing without an account is a full road, never a
 *                  whisper: she buys exactly as before (the canon's « no
 *                  account wall »).
 *   inscription  — prénom, nom, téléphone, email (facultatif), mot de passe.
 *   connexion    — téléphone, mot de passe.
 *   profil       — her infos, read from the service on her session; from
 *                  there she edits her names and email (never her number:
 *                  it is her login) and changes her password (the current
 *                  one first), or signs out.
 *
 * COMPTE-CLIENTE-2 (founder « fix the ones still open », 2026-09-24):
 *   recuperation — the way back for a forgotten password or a number someone
 *                  else took: the founder's one-time code, given by calling
 *                  her number, her names and a new password — the number
 *                  starts clean for her (nothing a previous holder left).
 *   profil       — also « Mes commandes » (her orders made while signed in,
 *                  from any phone) and « Supprimer mon compte ».
 *   supprimer    — her password, then everything the book holds of her goes.
 *   Sign-in, sign-up and recovery ask « Garder mon compte ouvert sur ce
 *   téléphone » — unticked, she is signed in for this tab only (a phone that
 *   restores its tabs may keep that tab open; « Me déconnecter » always ends it).
 *
 * MON-COMPTE-PLUS (founder 2026-09-25, canon 3.24.0 — SP-I05, SP6 third ruling):
 *   profil       — also « Mon panier » and « Mes coups de cœur »: the articles
 *                  she kept or liked, by boutique, each under that boutique's
 *                  own name and look, photo and name, NEVER a price, with
 *                  « Voir chez … » back into that boutique alone. And every
 *                  account screen redesigned (« more beautiful … very
 *                  professional »): the Faso Premium family, one card per
 *                  purpose, an icon with every title.
 *
 * REDESIGN-R4 (the founder's R4 pack, B17–B28):
 *   invitation   — B17: a guest's « Mon compte » from her boutique's row: why
 *                  an account helps, and that it stays optional; « Créer mon
 *                  compte » first, « Me connecter » beside it, « Retour » to
 *                  her boutique.
 *   profil       — B21: who she is, « Voir mes commandes », then one row per
 *                  page — « Mes paniers », « Mes coups de cœur », « Mes
 *                  informations », the password — then « Me déconnecter »,
 *                  which asks first (B28), and « Supprimer mon compte ».
 *   commandes, paniers, coups-de-coeur — B22–B24: each list on its own page,
 *                  read when opened (never on « Mon compte » itself).
 *   modifier, mot-de-passe, supprimer — B25–B27: the password asked twice;
 *                  deleting says what goes and what stays.
 *
 * Every act is one request on a tap, never queued: nothing about her account
 * is « done » until the service said so. A refusal keeps what she typed and
 * says, in one sentence, what to do. Server bytes reach the page escaped, and
 * her session never reaches it at all.
 */

export type EcranCompte =
  | 'porte' | 'invitation' | 'inscription' | 'connexion' | 'recuperation'
  | 'profil' | 'commandes' | 'paniers' | 'coups-de-coeur' | 'modifier' | 'mot-de-passe' | 'supprimer';

/**
 * REDESIGN-R4 B21 — the pages « Mon compte » opens. Each is ONE step in the
 * phone's history over « Mon compte », so Back (the phone's or « Retour »)
 * comes back to it, never out of the boutique.
 */
const PAGES_DU_COMPTE: ReadonlySet<string> = new Set(['commandes', 'paniers', 'coups-de-coeur', 'modifier', 'mot-de-passe', 'supprimer']);

export interface OptsCompte {
  readonly port: ComptePort;
  /** localStorage — where her session is kept. */
  readonly local: Storage | undefined;
  /** sessionStorage — where « Continuer sans compte » is remembered for the tab. */
  readonly onglet: Storage | undefined;
  readonly ecran: EcranCompte;
  /** She is done here (signed in or up, continued without, signed out, or back). */
  readonly versBoutique: () => void;
  /** COMPTE-CLIENTE-2 / PORTE-BELLE — her boutique, once its read answers:
   *  the doors greet her by the shop she opened, in its own colours. Absent
   *  or unanswered, « Shop+ ». */
  readonly boutique?: Promise<BoutiquePorte | undefined>;
  /** « Mes commandes » — open one order's tracking (the host mounts it), with its door's key when her account kept one. */
  readonly ouvrirSuivi?: (orderId: string, buyerRef: string, porte?: string) => void;
  /** Opened as a layer over a product or a payment: « Retour » goes back to
   *  that page, not to a boutique. */
  readonly enCalque?: boolean;
  /** MON-COMPTE-PLUS — one boutique, read for « Mon compte »: its name, look
   *  and products (the public boutique read; never a price reaches the page). */
  readonly lireBoutique?: (slug: string) => Promise<LectureBoutique>;
  /** MON-COMPTE-PLUS — the address of a boutique's own vitrine (« Voir chez … »). */
  readonly lienBoutique?: (slug: string) => string;
}

/**
 * MON-COMPTE-PLUS — a boutique as « Mon compte » shows her articles in it: the
 * same public bytes as her doors (name, city, look, portrait) and, per
 * product, its name, its photo and whether it is in stock. No price field
 * exists here, so none can reach the page (SP-I05: never two resellers'
 * prices on one screen).
 */
export interface ProduitCompte {
  readonly pid: string;
  readonly nom: string;
  readonly photo?: string;
  readonly disponible: boolean;
}
export interface BoutiqueCompte extends BoutiquePorte {
  /** Each card in « Mon compte » still wears that boutique's own look. */
  readonly theme: VitrineThemeKey;
  readonly produits: readonly ProduitCompte[];
}
export type LectureBoutique = BoutiqueCompte | { readonly pause: string; readonly ferme?: true } | 'hors_ligne' | 'introuvable';

const NOM_MAX = 60;

/**
 * PORTE-BELLE — what the doors show of her boutique, taken from the SAME read
 * that draws the boutique (never a second one): its name, its city, and her
 * portrait when she has one. All public boutique bytes. REDESIGN-R4: the doors
 * are Shop+'s own account chrome, so they no longer wear her habillage.
 */
export interface BoutiquePorte {
  readonly nom: string;
  readonly lieu: string;
  readonly portrait?: string;
  /** Her portrait's own framing (« x% y% »), as her boutique crops it. */
  readonly cadrage?: string;
  /** VERIFIEE-MERITEE-1 (canon 3.27.0 §4.1) — true only once Séra has delivered
   *  one of her sales; absent, these screens claim nothing. */
  readonly verifiee?: boolean;
}

/** The service's own phone rule (`cleAcheteur`), mirrored so she hears about
 *  a short number before a round trip; the service stays the authority. */
export function numeroComplet(brut: string): boolean {
  const chiffres = brut.replace(/\D/g, '');
  const sansPrefixe = chiffres.startsWith('00') ? chiffres.slice(2) : chiffres;
  const national = sansPrefixe.length === 11 && sansPrefixe.startsWith('226') ? sansPrefixe.slice(3) : sansPrefixe;
  return national.length >= 8 && national.length <= 15;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One sentence per way a door refuses — the field it names, or the whole form. */
function phraseRefus(e: Echec): { champ?: string; texte: string } {
  if (e.kind === 'hors_ligne') return { texte: t('compte.refus.hors_ligne') };
  if (e.kind === 'session_perdue') return { texte: t('compte.refus.session') };
  switch (e.reason) {
    case 'bad_field':
    case 'unknown_field':
      switch (e.field) {
        case 'firstName': return { champ: 'firstName', texte: t('compte.champ.prenom') };
        case 'lastName': return { champ: 'lastName', texte: t('compte.champ.nom') };
        case 'phone': return { champ: 'phone', texte: t('compte.champ.telephone') };
        case 'email': return { champ: 'email', texte: t('compte.champ.email') };
        case 'password': return { champ: 'password', texte: t('compte.champ.mot_de_passe') };
        case 'newPassword': return { champ: 'newPassword', texte: t('compte.champ.mot_de_passe') };
        case 'currentPassword': return { champ: 'currentPassword', texte: t('compte.champ.mot_actuel') };
        default: return { texte: t('compte.refus.indisponible') };
      }
    case 'phone_taken': return { champ: 'phone', texte: t('compte.refus.numero_pris') };
    case 'bad_credentials': return { texte: t('compte.refus.identifiants') };
    case 'bad_password': return { champ: 'currentPassword', texte: t('compte.refus.mot_actuel') };
    case 'bad_code': return { champ: 'code', texte: t('compte.refus.code') };
    // The password throttle holds a quarter hour; the address ceiling lifts
    // within the minute (Retry-After: 60) — each says the wait it means.
    case 'too_many_attempts': return { texte: t('compte.refus.trop') };
    case 'too_many_requests': return { texte: t('compte.refus.trop_vite') };
    default: return { texte: t('compte.refus.indisponible') };
  }
}

/* ─────────────────────────────── renderers ─────────────────────────────── */

/** The privacy line, with the shield the boutique's trust row wears. */
const prive = (): string =>
  `<div class="compte-prive-bloc">${iconShieldCheck(18, 'currentColor', 1.9)}<p class="compte-prive" data-role="compte-prive">${t('compte.prive')}</p></div>`;
const alerte = (): string => '<p class="compte-alerte" data-role="compte-alerte" role="alert" hidden></p>';
/** Back, as an arrow AND its word (icon + word, never icon alone). */
const retour = (action: string, libelle: string): string =>
  `<button class="link-quiet back-step" type="button" data-action="${action}">${iconBack(18, 'currentColor', 2)}<span>${libelle}</span></button>`;
/** A screen's head: its glyph in a soft round, its title, one line of why. */
const entete = (glyphe: string, titre: string, sous?: string): string =>
  `<header class="compte-entete"><span class="compte-entete-icone" aria-hidden="true">${glyphe}</span>` +
  `<h2 class="compte-titre">${titre}</h2>${sous !== undefined ? `<p class="compte-sous">${sous}</p>` : ''}</header>`;
const glyphe = (nom: string): string => icon(nom, 'compte-entete-glyphe');
const personne = (): string => grandTeintIcon.profil(22);

function champ(o: {
  cle: string; label: string; type: string; autocomplete: string; valeur?: string;
  inputmode?: string; placeholder?: string; aide?: string; mdp?: boolean;
}): string {
  const id = `compte-${o.cle}`;
  return [
    `<div class="field compte-champ" data-champ-bloc="${o.cle}">`,
    `<label class="field-label" for="${id}">${o.label}</label>`,
    '<div class="compte-saisie">',
    `<input class="field-input compte-input" id="${id}" name="${o.cle}" data-champ="${o.cle}" type="${o.type}" autocomplete="${o.autocomplete}"`,
    o.inputmode !== undefined ? ` inputmode="${o.inputmode}"` : '',
    o.placeholder !== undefined ? ` placeholder="${esc(o.placeholder)}"` : '',
    o.valeur !== undefined ? ` value="${esc(o.valeur)}"` : '',
    ` aria-describedby="${id}-refus${o.aide !== undefined ? ` ${id}-aide` : ''}">`,
    o.mdp === true
      ? `<button class="secondary-action compte-voir" type="button" data-action="compte-voir" data-pour="${o.cle}" aria-pressed="false">${t('compte.voir')}</button>`
      : '',
    '</div>',
    o.aide !== undefined ? `<p class="compte-aide" id="${id}-aide">${o.aide}</p>` : '',
    `<p class="compte-champ-refus" id="${id}-refus" data-refus="${o.cle}" hidden></p>`,
    '</div>',
  ].join('');
}

/** « Garder mon compte ouvert sur ce téléphone » — ticked unless she unticks it. */
const rester = (): string =>
  `<label class="compte-rester"><input type="checkbox" data-role="compte-rester" checked> <span>${t('compte.rester')}</span></label>`;

/** « Chez Aïcha Mode » is greeted « Bienvenue chez Aïcha Mode », never « chez Chez ». */
const nomAccueil = (nom: string): string => nom.replace(/^chez\s+/i, '');

/**
 * PORTE-BELLE (founder, 2026-09-24: « make this screen … very beautiful, and
 * more structured ») — the head of the doors, in three honest states:
 *   attente  — her boutique is still being read: a quiet placeholder, and the
 *              doors below already work;
 *   boutique — her shop's portrait or monogram, the vérifiée mark and her city
 *              (the boutique's own words), and the welcome by name;
 *   (absent) — no boutique behind these doors (a layer over a payment page,
 *              or a read that failed): the plain Shop+ welcome.
 */
export function renderPorteTete(b?: BoutiquePorte | 'attente'): string {
  const sous = `<p class="porte-sous">${t('compte.porte.sous')}</p>`;
  if (b === 'attente') {
    return [
      '<div class="porte-tete" data-role="porte-tete" data-etat="attente" aria-busy="true">',
      '<div class="porte-identite" aria-hidden="true"><span class="porte-avatar porte-avatar-attente"></span><span class="skeleton-line porte-ligne-attente"></span></div>',
      `<h2 class="porte-titre" data-role="compte-porte-titre">${t('compte.porte.titre_court')}</h2>`,
      sous,
      '</div>',
    ].join('');
  }
  if (b === undefined) {
    return [
      '<div class="porte-tete" data-role="porte-tete" data-etat="shop">',
      `<h2 class="porte-titre" data-role="compte-porte-titre">${t('compte.porte.titre')}</h2>`,
      sous,
      '</div>',
    ].join('');
  }
  const nom = nomAccueil(b.nom);
  // ONE vérifiée mark, as her boutique draws it: the tick riding her portrait
  // or monogram, in her own accent — never a second tick beside it.
  const bulle = b.verifiee === true ? `<span class="porte-avatar-bulle">${icon('coche', 'porte-bulle-glyphe')}</span>` : '';
  const cadrage = b.cadrage !== undefined ? ` style="object-position:${esc(b.cadrage)}"` : '';
  const avatar = b.portrait !== undefined
    ? `<span class="porte-avatar porte-avatar-photo" data-role="porte-avatar"><img class="porte-avatar-img" src="${esc(b.portrait)}" alt="${t('vit.avatar_alt')}" decoding="async"${cadrage}>${bulle}</span>`
    : `<span class="porte-avatar" data-role="porte-avatar" aria-hidden="true">${esc(nom.charAt(0).toUpperCase())}${bulle}</span>`;
  return [
    '<div class="porte-tete" data-role="porte-tete" data-etat="boutique">',
    '<div class="porte-identite">',
    avatar,
    b.lieu !== '' ? `<p class="porte-verifiee" data-role="porte-verifiee">${b.verifiee === true ? `${t('vit.verifiee')} ` : ''}${esc(b.lieu)}</p>` : '',
    '</div>',
    `<h2 class="porte-titre" data-role="compte-porte-titre">${tf('compte.porte.titre_boutique', { boutique: esc(nom) })}</h2>`,
    sous,
    '</div>',
  ].join('');
}

const atout = (glyphe: string, titre: string, texte: string): string =>
  `<li class="porte-atout"><span class="porte-atout-icone">${icon(glyphe, 'porte-atout-glyphe')}</span>` +
  `<span class="porte-atout-mots"><strong class="porte-atout-titre">${t(titre)}</strong><span class="porte-atout-texte">${t(texte)}</span></span></li>`;

/**
 * The three doors come FIRST, all of them on the first screen of a small
 * phone (verifier BLOCKER: a guest road below the fold is an account wall).
 * REDESIGN-R4 B02: the note « you can buy without an account » comes before
 * the doors, then « Créer mon compte » and « Me connecter » as two equal
 * outlined doors, and « Continuer sans compte » as the ONE filled button —
 * the pack's principal task, and the canon's « no account wall ». The reasons
 * follow, for the one who wants them; the privacy line closes the screen for
 * EVERY road — it is as true without an account as with one.
 */
export function renderPorte(b?: BoutiquePorte | 'attente'): string {
  return [
    '<section class="compte porte" data-screen="compte-porte">',
    renderPorteTete(b),
    `<p class="porte-note" data-role="porte-note">${t('compte.porte.invitee_note')}</p>`,
    '<div class="porte-actions">',
    `<button class="secondary-action" type="button" data-action="compte-vers-inscription">${t('compte.porte.creer')}</button>`,
    `<button class="secondary-action" type="button" data-action="compte-vers-connexion">${t('compte.porte.connecter')}</button>`,
    `<button class="primary-action" type="button" data-action="compte-invitee">${t('compte.porte.invitee')}</button>`,
    '</div>',
    '<div class="porte-atouts" data-role="porte-atouts">',
    `<p class="porte-atouts-titre">${t('compte.porte.atouts_titre')}</p>`,
    '<ul class="porte-atouts-liste">',
    atout('colis', 'compte.porte.atout1_titre', 'compte.porte.atout1_texte'),
    atout('telephone', 'compte.porte.atout2_titre', 'compte.porte.atout2_texte'),
    atout('cadenas', 'compte.porte.atout3_titre', 'compte.porte.atout3_texte'),
    '</ul>',
    '</div>',
    prive(),
    '</section>',
  ].join('');
}

/**
 * REDESIGN-R4 B17 — « Mon compte » for a guest, opened from her boutique's
 * row: the pack's three reasons in its order (her orders, her articles, and
 * that the account stays optional), then « Créer mon compte » as the one
 * filled button and « Me connecter » beside it. « Retour » takes her back to
 * the boutique she was in: buying without an account is never blocked here.
 */
export function renderInvitation(): string {
  const raison = (glypheHtml: string, titre: string, texte: string): string =>
    `<li class="porte-atout"><span class="porte-atout-icone" aria-hidden="true">${glypheHtml}</span>` +
    `<span class="porte-atout-mots"><strong class="porte-atout-titre">${t(titre)}</strong><span class="porte-atout-texte">${t(texte)}</span></span></li>`;
  return [
    '<section class="compte compte-ecran compte-invitation" data-screen="compte-invitation">',
    retour('compte-boutique', t('retour')),
    entete(personne(), t('compte.profil.titre')),
    // The card holds the list, as on the doors: one element carrying both classes lost the card's padding to the list's.
    '<div class="porte-atouts" data-role="compte-invitation-raisons">',
    '<ul class="porte-atouts-liste">',
    raison(icon('colis', 'porte-atout-glyphe'), 'compte.invitation.commandes_titre', 'compte.porte.atout1_texte'),
    raison(iconHeart(20, 'currentColor', 1.9), 'compte.invitation.articles_titre', 'compte.invitation.articles_texte'),
    raison(icon('coche', 'porte-atout-glyphe'), 'compte.invitation.facultatif_titre', 'compte.invitation.facultatif_texte'),
    '</ul>',
    '</div>',
    '<div class="porte-actions">',
    `<button class="primary-action" type="button" data-action="compte-vers-inscription">${t('compte.porte.creer')}</button>`,
    `<button class="secondary-action" type="button" data-action="compte-vers-connexion">${t('compte.porte.connecter')}</button>`,
    '</div>',
    prive(),
    '</section>',
  ].join('');
}

/** Where « Retour » on sign-up and sign-in leads: the screen she came from —
 *  the doors on a first arrival, B17 from her boutique's row. */
export type Accueil = 'porte' | 'invitation';

/** REDESIGN-R4 B18 — the current fields and checks only (no code sent by SMS,
 *  nothing to verify), and « Continuer sans compte » under the form: the
 *  account stays optional on the very screen that offers it. */
export function renderInscription(accueil: Accueil = 'porte'): string {
  return [
    '<section class="compte compte-ecran" data-screen="compte-inscription">',
    retour(`compte-vers-${accueil}`, t('retour')),
    entete(personne(), t('compte.inscription.titre'), t('compte.inscription.sous')),
    '<form class="compte-form compte-carte" data-role="compte-form" novalidate>',
    champ({ cle: 'firstName', label: t('compte.label.prenom'), type: 'text', autocomplete: 'given-name' }),
    champ({ cle: 'lastName', label: t('compte.label.nom'), type: 'text', autocomplete: 'family-name' }),
    champ({ cle: 'phone', label: t('compte.label.telephone'), type: 'tel', autocomplete: 'tel', inputmode: 'tel', placeholder: t('compte.telephone_exemple') }),
    champ({ cle: 'email', label: t('compte.label.email'), type: 'email', autocomplete: 'email', inputmode: 'email' }),
    champ({ cle: 'password', label: t('compte.label.mot_de_passe'), type: 'password', autocomplete: 'new-password', aide: t('compte.aide.mot_de_passe'), mdp: true }),
    rester(),
    alerte(),
    `<button class="primary-action" type="submit" data-action="compte-inscrire">${t('compte.inscription.envoyer')}</button>`,
    '</form>',
    `<button class="secondary-action" type="button" data-action="compte-invitee">${t('compte.porte.invitee')}</button>`,
    prive(),
    `<button class="link-quiet" type="button" data-action="compte-vers-connexion">${t('compte.inscription.deja')}</button>`,
    '</section>',
  ].join('');
}

export function renderConnexion(note?: string, telephone?: string, accueil: Accueil = 'porte'): string {
  return [
    '<section class="compte compte-ecran" data-screen="compte-connexion">',
    retour(`compte-vers-${accueil}`, t('retour')),
    entete(glyphe('cle'), t('compte.connexion.titre'), t('compte.connexion.sous')),
    note !== undefined ? `<p class="compte-note" data-role="compte-note">${note}</p>` : '',
    '<form class="compte-form compte-carte" data-role="compte-form" novalidate>',
    champ({ cle: 'phone', label: t('compte.label.telephone'), type: 'tel', autocomplete: 'tel', inputmode: 'tel', placeholder: t('compte.telephone_exemple'), ...(telephone !== undefined ? { valeur: telephone } : {}) }),
    champ({ cle: 'password', label: t('compte.label.mot_de_passe'), type: 'password', autocomplete: 'current-password', mdp: true }),
    rester(),
    alerte(),
    `<button class="primary-action" type="submit" data-action="compte-connecter">${t('compte.connexion.envoyer')}</button>`,
    '</form>',
    `<button class="link-quiet" type="button" data-action="compte-vers-recuperation">${t('compte.connexion.oublie')}</button>`,
    `<button class="link-quiet" type="button" data-action="compte-vers-inscription">${t('compte.connexion.creer')}</button>`,
    '</section>',
  ].join('');
}

/** Her initials, for the round at the head of her account — letters, escaped. */
const initiales = (p: ProfilCliente): string => `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase();

/** One row of « Mon compte »: its glyph, its words, and the arrow that says it opens a page. */
const ligneCompte = (action: string, glypheHtml: string, mots: string): string =>
  `<button class="secondary-action compte-ligne" type="button" data-action="${action}">` +
  `<span class="compte-ligne-icone" aria-hidden="true">${glypheHtml}</span><span class="compte-ligne-mots">${mots}</span>${iconChevron(18, 'currentColor', 2)}</button>`;

/**
 * REDESIGN-R4 B21 — her account as a hub, in the pack's order: who she is and
 * « Voir mes commandes » (the one filled button), then one row per page —
 * « Mes paniers », « Mes coups de cœur », « Mes informations », her password
 * — then « Me déconnecter » (asked first, B28) and, quietly, « Supprimer mon
 * compte ». Only her profile is read here; each list is read on its own page.
 * While read: a placeholder; the read's failure: said, with « Réessayer ».
 */
export function renderProfil(etat: ProfilCliente | 'chargement' | 'hors_ligne' | 'indisponible', note?: string, enCalque = false): string {
  const tete = [
    '<section class="compte compte-ecran compte-profil" data-screen="compte-profil">',
    retour('compte-boutique', enCalque ? t('retour') : t('compte.profil.retour')),
    `<h2 class="compte-titre">${t('compte.profil.titre')}</h2>`,
    note !== undefined ? `<p class="compte-note" data-role="compte-note" role="status">${note}</p>` : '',
  ];
  if (etat === 'chargement') {
    return [...tete, '<div class="compte-carte compte-infos" data-role="compte-chargement" aria-busy="true">',
      '<span class="skeleton-line skeleton-line-wide"></span><span class="skeleton-line skeleton-line-mid"></span>',
      '<span class="skeleton-line skeleton-line-wide"></span></div>', '</section>'].join('');
  }
  if (etat === 'hors_ligne' || etat === 'indisponible') {
    return [...tete,
      etat === 'hors_ligne'
        ? `<p class="offline-banner" data-role="compte-hors-ligne">${t('compte.profil.hors_ligne')}</p>`
        : `<p class="compte-alerte" data-role="compte-indisponible">${t('compte.refus.indisponible')}</p>`,
      `<button class="primary-action" type="button" data-action="compte-relire">${t('compte.reessayer')}</button>`,
      '</section>'].join('');
  }
  return [
    ...tete,
    '<div class="compte-carte compte-identite">',
    '<div class="compte-identite-tete">',
    `<span class="compte-avatar" aria-hidden="true">${esc(initiales(etat))}</span>`,
    '<div class="compte-identite-mots">',
    `<p class="compte-bonjour">${tf('compte.profil.bonjour', { prenom: esc(etat.firstName) })}</p>`,
    `<p class="compte-identite-tel" data-info="phone">${esc(etat.phone)}</p>`,
    '</div>',
    '</div>',
    `<button class="primary-action" type="button" data-action="compte-vers-commandes">${t('compte.commandes.voir')}</button>`,
    '</div>',
    '<div class="compte-carte compte-reglages" data-role="compte-pages">',
    ligneCompte('compte-vers-paniers', iconBag(20, 'currentColor', 1.9), t('compte.paniers.titre')),
    ligneCompte('compte-vers-coups-de-coeur', iconHeart(20, 'currentColor', 1.9), t('compte.favoris.titre')),
    ligneCompte('compte-vers-modifier', iconPersonne(20, 'currentColor', 1.9), t('compte.modifier.titre')),
    ligneCompte('compte-vers-mot-de-passe', icon('cadenas', 'compte-ligne-glyphe'), t('compte.profil.mot_de_passe')),
    '</div>',
    prive(),
    `<button class="secondary-action compte-deconnecter" type="button" data-action="compte-vers-deconnexion" aria-haspopup="dialog">${t('compte.profil.deconnecter')}</button>`,
    `<button class="secondary-action problem-path compte-supprimer-lien" type="button" data-action="compte-vers-supprimer">${t('compte.supprimer.ouvrir')}</button>`,
    '</section>',
  ].join('');
}

/** The head of each page « Mon compte » opens: « Retour » to it, the page's
 *  glyph, title and one line of why. */
const tetePage = (ecran: string, glypheHtml: string, titre: string, sous?: string, danger = false): string =>
  `<section class="compte compte-ecran${danger ? ' compte-danger' : ''}" data-screen="compte-${ecran}">` +
  retour('compte-revenir', t('retour')) + entete(glypheHtml, titre, sous);

/** REDESIGN-R4 B22 — « Mes commandes » on its own page, read when opened. */
export function renderPageCommandes(etat: readonly CommandeCompte[] | 'chargement' | 'echec'): string {
  return tetePage('commandes', glyphe('colis'), t('compte.commandes.titre'), t('compte.commandes.sous')) + renderCommandes(etat) + '</section>';
}

/** REDESIGN-R4 B23 / B24 — her coups de cœur, or her paniers, by boutique, on
 *  their own page: names and photos, never a price, never one basket for two
 *  boutiques — each boutique's card leads back into that boutique alone. */
export function renderPageArticles(liste: 'panier' | 'favoris', etat: EtatArticles, lien: (slug: string) => string = () => '#'): string {
  const panier = liste === 'panier';
  return tetePage(
    panier ? 'paniers' : 'coups-de-coeur',
    panier ? iconBag(22, 'currentColor', 1.9) : iconHeart(22, 'currentColor', 1.9),
    panier ? t('compte.paniers.titre') : t('compte.favoris.titre'),
    panier ? t('compte.paniers.sous') : t('compte.favoris.sous'),
  ) + renderArticles(liste, etat, lien) + '</section>';
}

/** « Mes commandes »: while read, its failure, none yet, or her orders. The
 *  order's reference is on the page (as « Ma commande » shows it); her read
 *  token for it never is — the controller keeps it. */
export function renderCommandes(etat: readonly CommandeCompte[] | 'chargement' | 'echec'): string {
  if (etat === 'chargement') {
    return '<div class="compte-commandes" data-role="compte-commandes" aria-busy="true"><span class="skeleton-line skeleton-line-wide"></span></div>';
  }
  if (etat === 'echec') {
    return [
      '<div class="compte-commandes" data-role="compte-commandes">',
      `<p class="compte-sous" data-role="compte-commandes-echec">${t('compte.commandes.echec')}</p>`,
      `<button class="secondary-action" type="button" data-action="compte-commandes-relire">${t('compte.reessayer')}</button>`,
      '</div>',
    ].join('');
  }
  if (etat.length === 0) {
    return `<div class="compte-commandes" data-role="compte-commandes"><p class="compte-sous compte-vide-ligne" data-role="compte-commandes-vide">${t('compte.commandes.vide')}</p></div>`;
  }
  return [
    '<div class="compte-commandes" data-role="compte-commandes">',
    ...etat.map((c) =>
      `<button class="compte-commande" type="button" data-action="compte-suivre" data-order="${esc(c.orderId)}">` +
      `<span class="compte-commande-icone" aria-hidden="true">${icon('colis', 'compte-commande-glyphe')}</span>` +
      `<span class="compte-commande-mots"><span class="compte-commande-date">${tf('compte.commandes.ligne', { date: dateCourte(c.at) })}</span>` +
      `<span class="compte-commande-ref">${esc(tf('cl.c7.reference', { ref: referenceCourte(c.orderId) }))}</span>` +
      `<span class="compte-commande-suivre">${t('compte.commandes.suivre')}</span></span>` +
      `${iconChevron(18, 'currentColor', 2)}</button>`),
    '</div>',
  ].join('');
}

/* ─────────────── MON-COMPTE-PLUS — her panier and her coups de cœur ─────────────── */

export interface GroupeArticles {
  readonly slug: string;
  readonly pids: readonly string[];
}

/** Her articles by boutique, the boutique she touched last first, each
 *  boutique's articles newest first — the order she kept them, nothing ranked. */
export function grouperArticles(articles: readonly ArticleCompte[]): GroupeArticles[] {
  const groupes = new Map<string, string[]>();
  for (const a of articles) {
    const g = groupes.get(a.slug);
    if (g === undefined) groupes.set(a.slug, [a.pid]);
    else if (!g.includes(a.pid)) g.push(a.pid);
  }
  return [...groupes].map(([slug, pids]) => ({ slug, pids }));
}

export type EtatArticles =
  | 'chargement'
  | 'echec'
  | 'hors_ligne'
  | { readonly groupes: readonly GroupeArticles[]; readonly boutiques: ReadonlyMap<string, LectureBoutique | 'chargement'> };

const avatarBoutique = (b: BoutiquePorte): string => {
  const cadrage = b.cadrage !== undefined ? ` style="object-position:${esc(b.cadrage)}"` : '';
  return b.portrait !== undefined
    ? `<span class="compte-boutique-avatar"><img src="${esc(b.portrait)}" alt="${t('vit.avatar_alt')}" decoding="async" loading="lazy"${cadrage}></span>`
    : `<span class="compte-boutique-avatar" aria-hidden="true">${esc(nomAccueil(b.nom).charAt(0).toUpperCase())}</span>`;
};

/** One boutique's card: her articles there — photo, name, stock — and the
 *  one way back into that boutique alone. NEVER a price (SP-I05). */
function carteBoutique(g: GroupeArticles, lecture: LectureBoutique | 'chargement', lien: (slug: string) => string): string {
  const slug = esc(g.slug);
  if (lecture === 'introuvable') return '';
  if (lecture === 'chargement') {
    return `<article class="compte-boutique" data-boutique="${slug}" aria-busy="true"><span class="skeleton-line skeleton-line-mid"></span><span class="skeleton-line skeleton-line-wide"></span></article>`;
  }
  if (lecture === 'hors_ligne') {
    return `<article class="compte-boutique compte-boutique-muette" data-boutique="${slug}"><p class="compte-sous">${t('compte.articles.boutique_hors_ligne')}</p></article>`;
  }
  if ('pause' in lecture) {
    return [
      `<article class="compte-boutique compte-boutique-muette" data-boutique="${slug}">`,
      `<header class="compte-boutique-tete"><span class="compte-boutique-avatar" aria-hidden="true">${esc(nomAccueil(lecture.pause).charAt(0).toUpperCase())}</span>`,
      `<span class="compte-boutique-mots"><span class="compte-boutique-nom">${esc(lecture.pause)}</span><span class="compte-boutique-lieu">${t(lecture.ferme === true ? 'compte.articles.ferme' : 'compte.articles.pause')}</span></span></header>`,
      '</article>',
    ].join('');
  }
  const produits = g.pids.flatMap((pid) => {
    const p = lecture.produits.find((x) => x.pid === pid);
    return p !== undefined ? [p] : [];
  });
  const nombre = produits.length === 1 ? t('compte.articles.un') : tf('compte.articles.plusieurs', { n: String(produits.length) });
  return [
    `<article class="compte-boutique" data-boutique="${slug}" data-theme="${esc(lecture.theme)}">`,
    '<header class="compte-boutique-tete">',
    avatarBoutique(lecture),
    `<span class="compte-boutique-mots"><span class="compte-boutique-nom">${esc(lecture.nom)}</span>`,
    lecture.lieu !== '' ? `<span class="compte-boutique-lieu">${lecture.verifiee === true ? `${t('vit.verifiee')} ` : ''}${esc(lecture.lieu)}</span>` : '',
    '</span>',
    produits.length > 0 ? `<span class="compte-boutique-nombre">${nombre}</span>` : '',
    '</header>',
    produits.length > 0
      ? `<ul class="compte-produits">${produits.map((p) =>
        `<li class="compte-produit" data-pid="${esc(p.pid)}"${p.disponible ? '' : ' data-epuise=""'}>` +
        `<span class="compte-produit-art">${p.photo !== undefined ? `<img src="${esc(p.photo)}" alt="" decoding="async" loading="lazy">` : iconBag(22, 'currentColor', 1.6)}</span>` +
        `<span class="compte-produit-nom">${esc(p.nom)}</span>` +
        (p.disponible ? '' : `<span class="compte-produit-epuise">${t('vit.epuise')}</span>`) +
        '</li>').join('')}</ul>`
      : `<p class="compte-sous">${t('compte.articles.plus_en_vente')}</p>`,
    `<a class="compte-voir-chez" data-role="compte-voir-chez" href="${esc(lien(g.slug))}"><span>${tf('compte.articles.voir_chez', { boutique: esc(nomAccueil(lecture.nom)) })}</span>${iconChevron(18, 'currentColor', 2)}</a>`,
    '</article>',
  ].join('');
}

/** « Mon panier » or « Mes coups de cœur »: while read, its failure, empty
 *  (with the true next step), or her articles by boutique. */
export function renderArticles(liste: 'panier' | 'favoris', etat: EtatArticles, lien: (slug: string) => string = () => '#'): string {
  const role = `compte-${liste}`;
  if (etat === 'chargement') {
    return `<div class="compte-articles" data-role="${role}" aria-busy="true"><span class="skeleton-line skeleton-line-wide"></span><span class="skeleton-line skeleton-line-mid"></span></div>`;
  }
  if (etat === 'echec' || etat === 'hors_ligne') {
    return [
      `<div class="compte-articles" data-role="${role}">`,
      `<p class="compte-sous" data-role="${role}-echec">${etat === 'hors_ligne' ? t('compte.articles.echec') : t('compte.articles.indisponible')}</p>`,
      `<button class="secondary-action" type="button" data-action="compte-articles-relire">${t('compte.reessayer')}</button>`,
      '</div>',
    ].join('');
  }
  // A boutique that no longer exists takes its articles with it: a list whose
  // every boutique is gone is an empty list, said so (verifier minor 1).
  const groupes = etat.groupes.filter((g) => etat.boutiques.get(g.slug) !== 'introuvable');
  if (groupes.length === 0) {
    return [
      `<div class="compte-articles" data-role="${role}">`,
      `<div class="compte-vide-bloc" data-role="${role}-vide">`,
      `<span class="compte-vide-icone" aria-hidden="true">${liste === 'panier' ? iconBag(22, 'currentColor', 1.9) : iconHeart(22, 'currentColor', 1.9)}</span>`,
      `<p class="compte-vide-titre">${liste === 'panier' ? t('compte.panier.vide') : t('compte.favoris.vide')}</p>`,
      `<p class="compte-sous">${liste === 'panier' ? t('compte.panier.vide_sous') : t('compte.favoris.vide_sous')}</p>`,
      '</div></div>',
    ].join('');
  }
  const horsLigne = groupes.some((g) => etat.boutiques.get(g.slug) === 'hors_ligne');
  return [
    `<div class="compte-articles" data-role="${role}">`,
    ...groupes.map((g) => carteBoutique(g, etat.boutiques.get(g.slug) ?? 'chargement', lien)),
    horsLigne ? `<button class="secondary-action" type="button" data-action="compte-articles-relire">${t('compte.reessayer')}</button>` : '',
    '</div>',
  ].join('');
}

export function renderRecuperation(telephone?: string): string {
  return [
    '<section class="compte compte-ecran" data-screen="compte-recuperation">',
    retour('compte-vers-connexion', t('retour')),
    entete(glyphe('reprendre'), t('compte.recup.titre'), t('compte.recup.comment')),
    `<p class="compte-note compte-note-douce" data-role="compte-recup-neuf">${t('compte.recup.neuf')}</p>`,
    '<form class="compte-form compte-carte" data-role="compte-form" novalidate>',
    champ({ cle: 'phone', label: t('compte.label.telephone'), type: 'tel', autocomplete: 'tel', inputmode: 'tel', placeholder: t('compte.telephone_exemple'), ...(telephone !== undefined ? { valeur: telephone } : {}) }),
    champ({ cle: 'code', label: t('compte.label.code'), type: 'text', autocomplete: 'one-time-code', placeholder: t('compte.code_exemple') }),
    champ({ cle: 'firstName', label: t('compte.label.prenom'), type: 'text', autocomplete: 'given-name' }),
    champ({ cle: 'lastName', label: t('compte.label.nom'), type: 'text', autocomplete: 'family-name' }),
    champ({ cle: 'newPassword', label: t('compte.label.mot_nouveau'), type: 'password', autocomplete: 'new-password', aide: t('compte.aide.mot_de_passe'), mdp: true }),
    rester(),
    alerte(),
    `<button class="primary-action" type="submit" data-action="compte-recuperer">${t('compte.recup.envoyer')}</button>`,
    '</form>',
    '</section>',
  ].join('');
}

/**
 * REDESIGN-R4 B27 — before her password, what deleting does, exactly as the
 * service does it: her account (names, number, email, password), the list of
 * her orders and the articles kept in it go, and every phone she is on closes;
 * her orders themselves stay with Shop+, as the rules ask, and an order on its
 * way is still delivered. No promise of erasing more than that.
 */
export function renderSupprimer(): string {
  return [
    tetePage('supprimer', glyphe('alerte'), t('compte.supprimer.titre'), undefined, true),
    '<div class="compte-carte compte-effets" data-role="compte-supprimer-effets">',
    `<p class="compte-infos-titre compte-effets-titre">${t('compte.supprimer.part_titre')}</p>`,
    '<ul class="compte-effets-liste" data-role="compte-supprimer-part">',
    `<li>${t('compte.supprimer.part_compte')}</li>`,
    `<li>${t('compte.supprimer.part_listes')}</li>`,
    `<li>${t('compte.supprimer.part_telephones')}</li>`,
    '</ul>',
    `<p class="compte-infos-titre compte-effets-titre">${t('compte.supprimer.reste_titre')}</p>`,
    '<ul class="compte-effets-liste" data-role="compte-supprimer-reste">',
    `<li>${t('compte.supprimer.reste_commandes')}</li>`,
    '</ul>',
    '</div>',
    '<form class="compte-form compte-carte" data-role="compte-form" novalidate>',
    champ({ cle: 'currentPassword', label: t('compte.label.mot_de_passe'), type: 'password', autocomplete: 'current-password', mdp: true }),
    alerte(),
    `<button class="primary-action problem-path" type="submit" data-action="compte-supprimer">${t('compte.supprimer.envoyer')}</button>`,
    `<button class="secondary-action" type="button" data-action="compte-revenir">${t('compte.annuler')}</button>`,
    '</form>',
    '</section>',
  ].join('');
}

/** REDESIGN-R4 B25 — « Mes informations »: her names and email to change, her
 *  number shown and fixed (it is her login: no way to move an account onto
 *  another number from here). A refusal keeps what she typed; her confirmed
 *  infos stay as they were until the service says otherwise. */
export function renderModifier(p: ProfilCliente): string {
  return [
    tetePage('modifier', personne(), t('compte.modifier.titre')),
    '<form class="compte-form compte-carte" data-role="compte-form" novalidate>',
    champ({ cle: 'firstName', label: t('compte.label.prenom'), type: 'text', autocomplete: 'given-name', valeur: p.firstName }),
    champ({ cle: 'lastName', label: t('compte.label.nom'), type: 'text', autocomplete: 'family-name', valeur: p.lastName }),
    '<div class="field compte-champ">',
    `<p class="field-label">${t('compte.label.telephone')}</p>`,
    `<p class="compte-fixe" data-info="phone">${esc(p.phone)}</p>`,
    `<p class="compte-aide">${t('compte.modifier.numero_fixe')}</p>`,
    '</div>',
    champ({ cle: 'email', label: t('compte.label.email'), type: 'email', autocomplete: 'email', inputmode: 'email', valeur: p.email ?? '' }),
    alerte(),
    `<button class="primary-action" type="submit" data-action="compte-enregistrer">${t('compte.modifier.enregistrer')}</button>`,
    `<button class="secondary-action" type="button" data-action="compte-revenir">${t('compte.annuler')}</button>`,
    '</form>',
    '</section>',
  ].join('');
}

/** REDESIGN-R4 B26 — the current password, the new one, and the new one again
 *  (the same rule as before: at least 8). The page holds them only while it is
 *  open: leaving it takes the fields with it, and nothing reaches the address. */
export function renderMotDePasse(): string {
  return [
    tetePage('mot-de-passe', glyphe('cadenas'), t('compte.mdp.titre'), t('compte.mdp.autres')),
    '<form class="compte-form compte-carte" data-role="compte-form" novalidate>',
    champ({ cle: 'currentPassword', label: t('compte.label.mot_actuel'), type: 'password', autocomplete: 'current-password', mdp: true }),
    champ({ cle: 'newPassword', label: t('compte.label.mot_nouveau'), type: 'password', autocomplete: 'new-password', aide: t('compte.aide.mot_de_passe'), mdp: true }),
    champ({ cle: 'confirmPassword', label: t('compte.label.mot_confirmer'), type: 'password', autocomplete: 'new-password', mdp: true }),
    alerte(),
    `<button class="primary-action" type="submit" data-action="compte-changer-mdp">${t('compte.mdp.envoyer')}</button>`,
    `<button class="secondary-action" type="button" data-action="compte-revenir">${t('compte.annuler')}</button>`,
    '</form>',
    '</section>',
  ].join('');
}

/**
 * REDESIGN-R4 B28 — « Me déconnecter ? », asked over « Mon compte » (a sheet,
 * her account still behind it): this phone may be shared, and what signing out
 * closes and keeps. « Me déconnecter » does what it always did — the phone
 * forgets her session and what it owed her account, and the service is told —
 * and « Annuler », Échap or the phone's Back leave her where she was.
 */
export function renderDeconnexion(): string {
  return [
    '<div class="compte-feuille-voile" data-role="compte-feuille">',
    '<div class="compte compte-feuille" role="dialog" aria-modal="true" aria-labelledby="compte-feuille-titre" aria-describedby="compte-feuille-texte" tabindex="-1">',
    `<h2 class="compte-titre" id="compte-feuille-titre" tabindex="-1">${t('compte.deconnexion.titre')}</h2>`,
    '<div class="compte-feuille-texte" id="compte-feuille-texte">',
    `<p class="compte-sous">${t('compte.deconnexion.partage')}</p>`,
    '<ul class="compte-effets-liste">',
    `<li>${t('compte.deconnexion.commandes')}</li>`,
    `<li>${t('compte.deconnexion.telephone')}</li>`,
    '</ul>',
    '</div>',
    `<button class="primary-action" type="button" data-action="compte-deconnecter">${t('compte.profil.deconnecter')}</button>`,
    `<button class="secondary-action" type="button" data-action="compte-revenir">${t('compte.annuler')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/* ─────────────────────────────── controller ────────────────────────────── */

export function monterCompte(main: HTMLElement, opts: OptsCompte): void {
  const { port } = opts;
  let profil: ProfilCliente | null = null;
  let enCours = false;
  /** Each page drawn counts one: an answer knows whether its page still stands. */
  let affichages = 0;
  /** « Mes commandes » as last read: her read tokens live HERE, never in the page. */
  let commandes: readonly CommandeCompte[] = [];
  /** MON-COMPTE-PLUS — her panier and hearts as her account last answered, and
   *  each boutique as it was read (once per visit of this screen). */
  let articles: ArticlesCompte | 'chargement' | 'echec' | 'hors_ligne' = 'chargement';
  const lectures = new Map<string, LectureBoutique | 'chargement'>();
  const lien = (slug: string): string => opts.lienBoutique?.(slug) ?? '#';
  let boutique: BoutiquePorte | 'attente' | undefined = opts.boutique !== undefined ? 'attente' : undefined;
  const session = () => sessionActive(opts.local, opts.onglet);
  /** Where « Retour » on sign-up and sign-in leads: the screen this visit began on. */
  const accueil: Accueil = opts.ecran === 'invitation' ? 'invitation' : 'porte';
  /** REDESIGN-R4 B21 — a page « Mon compte » opened (or its B28 sheet) stands as
   *  ONE step in the phone's history above it. `puisRetour` is what that step's
   *  return does when she is leaving, instead of showing « Mon compte » again. */
  let pasPage = false;
  let puisRetour: (() => void) | undefined;
  /** The row that opened the page: it takes the focus back on her return. */
  let ouvreur: string | undefined;

  const valeur = (cle: string): string => main.querySelector<HTMLInputElement>(`[data-champ="${cle}"]`)?.value ?? '';

  const effacerRefus = (): void => {
    main.querySelector('[data-role="compte-resume"]')?.remove();
    for (const p of main.querySelectorAll<HTMLElement>('[data-refus]')) p.hidden = true;
    for (const i of main.querySelectorAll<HTMLInputElement>('[data-champ]')) i.removeAttribute('aria-invalid');
    const a = main.querySelector<HTMLElement>('[data-role="compte-alerte"]');
    if (a !== null) {
      a.hidden = true;
      a.replaceChildren();
    }
  };

  /** A field's own sentence under it; anything else in the form's alert. A
   *  taken number also offers the road it points to, with her number kept. */
  const montrerRefus = (r: { champ?: string; texte: string }, numeroPris = false): void => {
    const sous = r.champ !== undefined ? main.querySelector<HTMLElement>(`[data-refus="${r.champ}"]`) : null;
    if (sous !== null && !numeroPris) {
      sous.textContent = r.texte;
      sous.hidden = false;
      const input = main.querySelector<HTMLInputElement>(`[data-champ="${r.champ}"]`);
      input?.setAttribute('aria-invalid', 'true');
      input?.focus();
      return;
    }
    const a = main.querySelector<HTMLElement>('[data-role="compte-alerte"]');
    if (a === null) return;
    const texte = document.createElement('span');
    texte.textContent = r.texte;
    a.replaceChildren(texte);
    if (numeroPris) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'secondary-action';
      b.setAttribute('data-action', 'compte-vers-connexion');
      b.textContent = t('compte.porte.connecter');
      a.append(b);
      main.querySelector<HTMLInputElement>('[data-champ="phone"]')?.setAttribute('aria-invalid', 'true');
    }
    a.hidden = false;
  };

  /** R4-SUITE — every field to fix at once, each said under it; the first
   *  takes the focus, and with more than one, a line under the title counts
   *  them. Nothing is sent while one remains. */
  type Faute = { champ: string; texte: string };
  const fautes = (liste: readonly (Faute | false)[]): boolean => {
    const vues = liste.filter((f): f is Faute => f !== false);
    if (vues.length === 0) return false;
    for (const f of vues) {
      const sous = main.querySelector<HTMLElement>(`[data-refus="${f.champ}"]`);
      if (sous !== null) {
        sous.textContent = f.texte;
        sous.hidden = false;
      }
      main.querySelector<HTMLInputElement>(`[data-champ="${f.champ}"]`)?.setAttribute('aria-invalid', 'true');
    }
    const entete = main.querySelector('[data-role="compte-form"]')?.closest('[data-screen]')?.querySelector('.compte-entete');
    if (vues.length > 1 && entete != null) {
      const resume = document.createElement('p');
      resume.className = 'compte-resume';
      resume.setAttribute('data-role', 'compte-resume');
      resume.setAttribute('role', 'alert');
      resume.textContent = tf('compte.fautes', { n: String(vues.length) });
      entete.after(resume);
    }
    main.querySelector<HTMLInputElement>(`[data-champ="${vues[0]!.champ}"]`)?.focus();
    return true;
  };

  /** While a request is out, the form's one submit is busy and cannot fire twice. */
  const occupe = (oui: boolean): void => {
    enCours = oui;
    const b = main.querySelector<HTMLButtonElement>('[data-role="compte-form"] [type="submit"]');
    if (b === null) return;
    b.disabled = oui;
    b.setAttribute('aria-busy', oui ? 'true' : 'false');
  };

  const cablerTelephone = (): void => {
    const tel = main.querySelector<HTMLInputElement>('[data-champ="phone"]');
    tel?.addEventListener('input', () => {
      const avant = tel.value.slice(0, tel.selectionStart ?? tel.value.length).replace(/\D/g, '').length;
      tel.value = telEnPaires(tel.value);
      const pos = caretApresChiffres(tel.value, avant);
      tel.setSelectionRange(pos, pos);
    });
  };

  /** The screens a visitor sees without an account: never her profile's read. */
  const SANS_COMPTE: ReadonlySet<EcranCompte> = new Set(['porte', 'invitation', 'inscription', 'connexion', 'recuperation']);

  const afficher = (ecran: EcranCompte, extra: { note?: string; telephone?: string } = {}): void => {
    affichages += 1;
    enCours = false;
    document.body.classList.remove('compte-feuille-ouverte');
    main.innerHTML =
      ecran === 'porte' ? renderPorte(boutique)
      : ecran === 'invitation' ? renderInvitation()
      : ecran === 'inscription' ? renderInscription(accueil)
      : ecran === 'connexion' ? renderConnexion(extra.note, extra.telephone, accueil)
      : ecran === 'recuperation' ? renderRecuperation(extra.telephone)
      // Every page of « Mon compte » needs her profile read first.
      : profil === null ? renderProfil('chargement', extra.note, opts.enCalque === true)
      : ecran === 'commandes' ? renderPageCommandes('chargement')
      : ecran === 'paniers' ? renderPageArticles('panier', 'chargement', lien)
      : ecran === 'coups-de-coeur' ? renderPageArticles('favoris', 'chargement', lien)
      : ecran === 'modifier' ? renderModifier(profil)
      : ecran === 'mot-de-passe' ? renderMotDePasse()
      : ecran === 'supprimer' ? renderSupprimer()
      : renderProfil(profil, extra.note, opts.enCalque === true);
    cablerTelephone();
    if (SANS_COMPTE.has(ecran)) return;
    if (profil === null) void lireProfil(extra.note);
    else if (ecran === 'commandes') void lireCommandes();
    else if (ecran === 'paniers') void lireArticles('panier');
    else if (ecran === 'coups-de-coeur') void lireArticles('favoris');
  };

  /** Her session ended elsewhere: this phone forgets it, and she is asked to sign in, said plainly. */
  const sessionPerdue = (): void => {
    oublierSessions(opts.local, opts.onglet);
    profil = null;
    const auConnexion = (): void => afficher('connexion', { note: t('compte.refus.session') });
    // From a page, its step goes first: Back from the sign-in then leaves her
    // account instead of drawing the same sign-in again.
    if (pasPage) sortir(auConnexion);
    else auConnexion();
  };

  /* ── REDESIGN-R4 B21–B28: her account's pages, one history step each ── */

  const etatHistoire = (): Record<string, unknown> => {
    const e: unknown = window.history.state;
    return e !== null && typeof e === 'object' ? (e as Record<string, unknown>) : {};
  };
  const pousser = (quoi: string): void => {
    if (pasPage) return;
    try {
      window.history.pushState({ ...etatHistoire(), compteEcran: quoi }, '');
      pasPage = true;
    } catch {
      /* a page that keeps no history: « Retour » still brings her back */
    }
  };
  const retirerFeuille = (): boolean => {
    const f = main.querySelector('[data-role="compte-feuille"]');
    if (f === null) return false;
    f.remove();
    document.body.classList.remove('compte-feuille-ouverte');
    main.querySelector<HTMLElement>('[data-action="compte-vers-deconnexion"]')?.focus();
    return true;
  };
  /** « Mon compte » again — the sheet put away, or the page left — with the
   *  focus on the row she came from. */
  const auCompte = (note?: string): void => {
    if (retirerFeuille()) return;
    afficher('profil', note !== undefined ? { note } : {});
    if (ouvreur !== undefined) main.querySelector<HTMLElement>(`[data-action="${ouvreur}"]`)?.focus();
  };
  const versPage = (ecran: EcranCompte, depuis: string): void => {
    ouvreur = depuis;
    pousser(ecran);
    afficher(ecran);
    window.scrollTo?.(0, 0);
  };
  /** « Retour » / « Annuler » on a page: the page's own step is taken back, so
   *  the phone's Back and the button are one road. */
  const revenir = (note?: string): void => {
    if (pasPage) {
      puisRetour = () => auCompte(note);
      window.history.back();
      return;
    }
    auCompte(note);
  };
  /** Leaving her account forward (her boutique, an order, the sign-in): the
   *  page's step goes first, so no dead step is left behind her. */
  const sortir = (puis: () => void): void => {
    if (pasPage) {
      puisRetour = puis;
      window.history.back();
      return;
    }
    puis();
  };
  const surRetour = (): void => {
    if (!main.isConnected) {
      window.removeEventListener('popstate', surRetour);
      return;
    }
    const ecran = etatHistoire()['compteEcran'];
    if (typeof ecran === 'string') {
      // Forward again onto a page she had left, or onto the question: « Mon
      // compte » is under it.
      pasPage = true;
      if (profil === null) return;
      if (ecran === 'deconnexion') {
        if (main.querySelector('[data-screen="compte-profil"]') === null) afficher('profil');
        ouvrirFeuille();
      } else if (PAGES_DU_COMPTE.has(ecran)) afficher(ecran as EcranCompte);
      return;
    }
    if (!pasPage) return;
    pasPage = false;
    const puis = puisRetour ?? (() => auCompte());
    puisRetour = undefined;
    puis();
  };
  window.addEventListener('popstate', surRetour);

  const ouvrirFeuille = (): void => {
    if (main.querySelector('[data-role="compte-feuille"]') !== null) return;
    pousser('deconnexion');
    main.insertAdjacentHTML('beforeend', renderDeconnexion());
    document.body.classList.add('compte-feuille-ouverte');
    main.querySelector<HTMLElement>('#compte-feuille-titre')?.focus();
  };

  /** Each boutique card in that boutique's own look (the --vt-* its page wears). */
  const peindreBoutiques = (): void => {
    for (const carte of main.querySelectorAll<HTMLElement>('.compte-boutique[data-theme]')) {
      applyTheme(carte, carte.getAttribute('data-theme') as VitrineThemeKey);
    }
  };

  const poserArticles = (): void => {
    for (const liste of ['panier', 'favoris'] as const) {
      const ici = main.querySelector(`[data-role="compte-${liste}"]`);
      if (ici === null) continue;
      ici.outerHTML = renderArticles(
        liste,
        typeof articles === 'string' ? articles : { groupes: grouperArticles(articles[liste]), boutiques: lectures },
        lien,
      );
    }
    peindreBoutiques();
  };

  const lireUneBoutique = async (slug: string): Promise<LectureBoutique> => {
    if (opts.lireBoutique === undefined) return 'introuvable';
    try {
      return await opts.lireBoutique(slug);
    } catch {
      return 'hors_ligne';
    }
  };

  /** MON-COMPTE-PLUS — her lists from her account, then each boutique of the
   *  list on the page (REDESIGN-R4 B23/B24: one list per page), three at a
   *  time, each card landing as its boutique answers. A boutique that did not
   *  answer keeps its place and says so, with « Réessayer ». */
  const lireArticles = async (liste: 'panier' | 'favoris'): Promise<void> => {
    const ici = `[data-role="compte-${liste}"]`;
    const g = session();
    if (g === undefined) return sessionPerdue();
    if (main.querySelector(ici) === null) return;
    const r = await port.articles(g.session);
    if (main.querySelector(ici) === null) return;
    // Her session ended elsewhere: as her profile says it (verifier minor 2).
    if (r.kind === 'session_perdue') return sessionPerdue();
    if (r.kind !== 'ok') {
      articles = r.kind === 'hors_ligne' ? 'hors_ligne' : 'echec';
      poserArticles();
      return;
    }
    articles = r.value;
    const aLire = [...new Set(r.value[liste].map((a) => a.slug))]
      .filter((slug) => { const l = lectures.get(slug); return l === undefined || l === 'hors_ligne'; });
    for (const slug of aLire) lectures.set(slug, 'chargement');
    poserArticles();
    const file = [...aLire];
    const suivant = async (): Promise<void> => {
      const slug = file.shift();
      if (slug === undefined) return;
      lectures.set(slug, await lireUneBoutique(slug));
      if (main.querySelector(ici) !== null) poserArticles();
      await suivant();
    };
    await Promise.all([suivant(), suivant(), suivant()]);
  };

  /** « Mes commandes » is read when its page opens: a failed read says so,
   *  with a way to try again. */
  const lireCommandes = async (): Promise<void> => {
    const g = session();
    if (g === undefined) return sessionPerdue();
    if (main.querySelector('[data-role="compte-commandes"]') === null) return;
    const r = await port.commandes(g.session);
    const ici = main.querySelector('[data-role="compte-commandes"]');
    if (ici === null) return;
    if (r.kind === 'session_perdue') return sessionPerdue();
    if (r.kind === 'ok') commandes = r.value;
    ici.outerHTML = renderCommandes(r.kind === 'ok' ? r.value : 'echec');
  };

  /** R4-SUITE — the hub drawn again when its read answers keeps her keyboard
   *  place: the control she reached, or its « Retour » when that one is gone. */
  const redessiner = (html: string): void => {
    const ici = document.activeElement;
    const action = ici instanceof HTMLElement && main.contains(ici) ? (ici.getAttribute('data-action') ?? '') : null;
    main.innerHTML = html;
    if (action === null) return;
    (main.querySelector<HTMLElement>(`[data-action="${action}"]`) ?? main.querySelector<HTMLElement>('[data-action="compte-boutique"]'))?.focus();
  };

  /** The profile is read on every arrival — the service, not this phone, is
   *  where her infos live. A lost session sends her to sign in, said plainly. */
  const lireProfil = async (note?: string): Promise<void> => {
    const g = session();
    if (g === undefined) {
      afficher('connexion', { note: t('compte.refus.session') });
      return;
    }
    const r = await port.lireProfil(g.session);
    if (r.kind === 'ok') {
      profil = r.value;
      rafraichirSession(opts.local, opts.onglet, { session: g.session, prenom: r.value.firstName, telephone: r.value.phone });
      redessiner(renderProfil(r.value, note, opts.enCalque === true));
      return;
    }
    if (r.kind === 'session_perdue') return sessionPerdue();
    redessiner(renderProfil(r.kind === 'hors_ligne' ? 'hors_ligne' : 'indisponible', undefined, opts.enCalque === true));
  };

  /** Signed in: kept on this phone when she ticked « Rester connectée », in
   *  this tab only when she did not. */
  const entrer = (sessionNeuve: string, p: ProfilCliente): void => {
    const resterIci = main.querySelector<HTMLInputElement>('[data-role="compte-rester"]')?.checked !== false;
    oublierSessions(opts.local, opts.onglet);
    garderSession(resterIci ? opts.local : opts.onglet, { session: sessionNeuve, prenom: p.firstName, telephone: p.phone });
    sortir(opts.versBoutique);
  };

  main.addEventListener('input', (ev) => {
    const cible = ev.target;
    if (!(cible instanceof HTMLInputElement)) return;
    const cle = cible.getAttribute('data-champ');
    const sous = cle !== null ? main.querySelector<HTMLElement>(`[data-refus="${cle}"]`) : null;
    if (sous !== null) sous.hidden = true;
    cible.removeAttribute('aria-invalid');
  });

  main.addEventListener('click', (ev) => {
    // B28 — a tap on the shade around the sheet is « Annuler ».
    if ((ev.target as Element | null)?.getAttribute?.('data-role') === 'compte-feuille') {
      revenir();
      return;
    }
    const el = (ev.target as Element | null)?.closest?.('[data-action]');
    if (!(el instanceof HTMLElement)) return;
    const action = el.getAttribute('data-action');
    switch (action) {
      case 'compte-vers-porte': afficher('porte'); break;
      case 'compte-vers-invitation': afficher('invitation'); break;
      case 'compte-vers-inscription': afficher('inscription'); break;
      case 'compte-vers-connexion':
      case 'compte-vers-recuperation': {
        // A number she typed carries over to the next form: she typed it once.
        const tel = valeur('phone');
        afficher(action === 'compte-vers-connexion' ? 'connexion' : 'recuperation', tel !== '' ? { telephone: tel } : {});
        break;
      }
      case 'compte-vers-commandes': versPage('commandes', action); break;
      case 'compte-vers-paniers': versPage('paniers', action); break;
      case 'compte-vers-coups-de-coeur': versPage('coups-de-coeur', action); break;
      case 'compte-vers-modifier': versPage('modifier', action); break;
      case 'compte-vers-mot-de-passe': versPage('mot-de-passe', action); break;
      case 'compte-vers-supprimer': versPage('supprimer', action); break;
      case 'compte-vers-deconnexion': ouvrirFeuille(); break;
      case 'compte-revenir': revenir(); break;
      case 'compte-commandes-relire': {
        const ici = main.querySelector('[data-role="compte-commandes"]');
        if (ici !== null) ici.outerHTML = renderCommandes('chargement');
        void lireCommandes();
        break;
      }
      case 'compte-articles-relire': {
        const liste = main.querySelector('[data-role="compte-panier"]') !== null ? 'panier' : 'favoris';
        articles = 'chargement';
        poserArticles();
        void lireArticles(liste);
        break;
      }
      case 'compte-suivre': {
        const c = commandes.find((x) => x.orderId === el.getAttribute('data-order'));
        if (c !== undefined) sortir(() => opts.ouvrirSuivi?.(c.orderId, c.buyerRef, c.porte));
        break;
      }
      case 'compte-invitee':
        marquerInvitee(opts.onglet);
        sortir(opts.versBoutique);
        break;
      case 'compte-boutique': sortir(opts.versBoutique); break;
      case 'compte-relire':
        profil = null;
        afficher('profil');
        break;
      case 'compte-voir': {
        const pour = el.getAttribute('data-pour');
        const input = pour !== null ? main.querySelector<HTMLInputElement>(`[data-champ="${pour}"]`) : null;
        if (input === null) break;
        const montre = input.type === 'password';
        input.type = montre ? 'text' : 'password';
        el.textContent = montre ? t('compte.masquer') : t('compte.voir');
        el.setAttribute('aria-pressed', montre ? 'true' : 'false');
        break;
      }
      case 'compte-deconnecter': {
        // B28, once she said yes: the question goes first (its hold on the
        // page with it, and its button, so a second tap finds nothing); the
        // phone forgets her at once; the service is told on a best effort.
        retirerFeuille();
        const g = session();
        oublierCommandesDuCompte(opts.local, opts.onglet);
        oublierSessions(opts.local, opts.onglet);
        marquerInvitee(opts.onglet);
        profil = null;
        if (g !== undefined) void port.deconnecter(g.session);
        sortir(opts.versBoutique);
        break;
      }
      default: break;
    }
  });

  // B28 — the sheet holds the keys while it is open: Échap is « Annuler »,
  // and Tab walks its two buttons only, never the page behind it.
  main.addEventListener('keydown', (ev) => {
    const feuille = main.querySelector<HTMLElement>('.compte-feuille');
    if (feuille === null) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      revenir();
      return;
    }
    if (ev.key !== 'Tab') return;
    const boutons = Array.from(feuille.querySelectorAll<HTMLElement>('button'));
    const premier = boutons[0];
    const dernier = boutons[boutons.length - 1];
    if (premier === undefined || dernier === undefined) return;
    const ici = document.activeElement;
    if (ev.shiftKey && (ici === premier || !(ici instanceof HTMLElement) || !feuille.contains(ici) || ici.id === 'compte-feuille-titre' || ici === feuille)) {
      ev.preventDefault();
      dernier.focus();
    } else if (!ev.shiftKey && (ici === dernier || !(ici instanceof Node) || !feuille.contains(ici))) {
      ev.preventDefault();
      premier.focus();
    }
  });

  main.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (enCours) return;
    effacerRefus();
    const ecran = main.querySelector('[data-screen]')?.getAttribute('data-screen');
    if (ecran === 'compte-inscription') void inscrire();
    else if (ecran === 'compte-connexion') void connecter();
    else if (ecran === 'compte-modifier') void enregistrer();
    else if (ecran === 'compte-mot-de-passe') void changerMotDePasse();
    else if (ecran === 'compte-recuperation') void recuperer();
    else if (ecran === 'compte-supprimer') void supprimer();
  });

  const nomValide = (v: string): boolean => v.trim() !== '' && v.trim().length <= NOM_MAX;

  const inscrire = async (): Promise<void> => {
    const firstName = valeur('firstName').trim();
    const lastName = valeur('lastName').trim();
    const phone = valeur('phone').trim();
    const email = valeur('email').trim();
    const password = valeur('password');
    if (fautes([
      !nomValide(firstName) && { champ: 'firstName', texte: t('compte.champ.prenom') },
      !nomValide(lastName) && { champ: 'lastName', texte: t('compte.champ.nom') },
      !numeroComplet(phone) && { champ: 'phone', texte: t('compte.champ.telephone') },
      email !== '' && !EMAIL.test(email) && { champ: 'email', texte: t('compte.champ.email') },
      password.length < 8 && { champ: 'password', texte: t('compte.champ.mot_de_passe') },
    ])) return;
    occupe(true);
    const r = await port.inscrire({ firstName, lastName, phone, password, ...(email !== '' ? { email } : {}) });
    occupe(false);
    if (r.kind === 'ok') return entrer(r.value.session, r.value.profil);
    montrerRefus(phraseRefus(r), r.kind === 'refus' && r.reason === 'phone_taken');
  };

  const connecter = async (): Promise<void> => {
    const phone = valeur('phone').trim();
    const password = valeur('password');
    if (fautes([
      !numeroComplet(phone) && { champ: 'phone', texte: t('compte.champ.telephone') },
      password === '' && { champ: 'password', texte: t('compte.champ.mot_vide') },
    ])) return;
    occupe(true);
    const r = await port.connecter(phone, password);
    occupe(false);
    if (r.kind === 'ok') return entrer(r.value.session, r.value.profil);
    montrerRefus(phraseRefus(r));
  };

  /** The two profile writes share one ending: the service's answer becomes
   *  her profile, and a lost session sends her to sign in. */
  const ecrire = async (patch: Parameters<ComptePort['modifierProfil']>[1], note: string): Promise<void> => {
    const g = session();
    if (g === undefined) return sessionPerdue();
    const page = affichages;
    occupe(true);
    const r = await port.modifierProfil(g.session, patch);
    // R4-SUITE — she may have left this page while it was sending: what was
    // saved is kept, but only the page that asked may move her.
    const resteIci = main.isConnected && affichages === page;
    if (r.kind === 'ok') {
      profil = r.value;
      rafraichirSession(opts.local, opts.onglet, { session: g.session, prenom: r.value.firstName, telephone: r.value.phone });
      // Saved: back to « Mon compte », the page's step taken, and it says so.
      // The button stays busy until then: a second tap sends nothing.
      if (resteIci) revenir(note);
      return;
    }
    if (!resteIci) return;
    occupe(false);
    if (r.kind === 'session_perdue') return sessionPerdue();
    montrerRefus(phraseRefus(r));
  };

  const enregistrer = async (): Promise<void> => {
    if (profil === null) return;
    const firstName = valeur('firstName').trim();
    const lastName = valeur('lastName').trim();
    const email = valeur('email').trim();
    if (fautes([
      !nomValide(firstName) && { champ: 'firstName', texte: t('compte.champ.prenom') },
      !nomValide(lastName) && { champ: 'lastName', texte: t('compte.champ.nom') },
      email !== '' && !EMAIL.test(email) && { champ: 'email', texte: t('compte.champ.email') },
    ])) return;
    await ecrire({ firstName, lastName, email }, t('compte.modifier.fait'));
  };

  const changerMotDePasse = async (): Promise<void> => {
    const currentPassword = valeur('currentPassword');
    const newPassword = valeur('newPassword');
    // B26 — the new one typed twice, the same: checked here, before any request.
    if (fautes([
      currentPassword === '' && { champ: 'currentPassword', texte: t('compte.champ.mot_actuel') },
      newPassword.length < 8 && { champ: 'newPassword', texte: t('compte.champ.mot_de_passe') },
      valeur('confirmPassword') !== newPassword && { champ: 'confirmPassword', texte: t('compte.champ.mot_confirmer') },
    ])) return;
    await ecrire({ currentPassword, newPassword }, t('compte.mdp.fait'));
  };

  const recuperer = async (): Promise<void> => {
    const phone = valeur('phone').trim();
    const code = valeur('code').trim();
    const firstName = valeur('firstName').trim();
    const lastName = valeur('lastName').trim();
    const newPassword = valeur('newPassword');
    if (fautes([
      !numeroComplet(phone) && { champ: 'phone', texte: t('compte.champ.telephone') },
      code === '' && { champ: 'code', texte: t('compte.champ.code') },
      !nomValide(firstName) && { champ: 'firstName', texte: t('compte.champ.prenom') },
      !nomValide(lastName) && { champ: 'lastName', texte: t('compte.champ.nom') },
      newPassword.length < 8 && { champ: 'newPassword', texte: t('compte.champ.mot_de_passe') },
    ])) return;
    occupe(true);
    const r = await port.recuperer(phone, code, newPassword, { firstName, lastName });
    occupe(false);
    if (r.kind === 'ok') return entrer(r.value.session, r.value.profil);
    montrerRefus(phraseRefus(r));
  };

  const supprimer = async (): Promise<void> => {
    const g = session();
    if (g === undefined) return sessionPerdue();
    const currentPassword = valeur('currentPassword');
    if (fautes([currentPassword === '' && { champ: 'currentPassword', texte: t('compte.champ.mot_vide') }])) return;
    occupe(true);
    const r = await port.supprimer(g.session, currentPassword);
    if (r.kind === 'ok') {
      // Her orders stay (« Vos commandes restent chez Shop+ »): an order on
      // its way still needs its tracking and its code on this phone.
      oublierMarquesDuCompte(opts.local);
      oublierSessions(opts.local, opts.onglet);
      marquerInvitee(opts.onglet);
      profil = null;
      sortir(opts.versBoutique);
      return;
    }
    occupe(false);
    if (r.kind === 'session_perdue') return sessionPerdue();
    montrerRefus(phraseRefus(r));
  };

  afficher(opts.ecran);
  // Her boutique lands on the doors when its read answers; a read that fails,
  // or finds nothing, turns the placeholder into the plain Shop+ welcome — the
  // doors below never waited for it.
  const poserBoutique = (b: BoutiquePorte | undefined): void => {
    boutique = b !== undefined && b.nom !== '' ? b : undefined;
    const tete = main.querySelector('[data-role="porte-tete"]');
    if (tete === null) return;
    tete.outerHTML = renderPorteTete(boutique);
  };
  void opts.boutique?.then(poserBoutique, () => poserBoutique(undefined));
}
