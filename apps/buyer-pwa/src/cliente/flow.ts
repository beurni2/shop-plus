/**
 * PWA CLIENTE — the orchestrator (§3 modèle & machine à états), the pixel
 * prototype's logic class ported behavior-for-behavior: the same state shape,
 * the same gates (canC3/canC4/canC5), the same timers (§3.4 — 1 200 ms envoi,
 * 2 400 ms opérateur, 2 600 ms porte, 1 000 ms chrono vocal, 2.8 s toast), the
 * same `jump()` prefill (zone Gounghin · repère « Face à la pharmacie du
 * marché » · livraison today · mode B).
 *
 * `applyTheme` sets the habillage on the container ONCE (survives innerHTML
 * re-renders); every screen reads it through the stylesheet, so all four §1.2
 * habillages drive the flow the way the vitrine does — as a GATE/AUDIT lever.
 * FOUNDER RULING (2026-07-22): the buyer flow renders INDIGO ALWAYS on every
 * real entry; main.ts passes 'indigo' on the signed path and the storefront
 * theme no longer wins here. (The canon `Storefront.theme` default → indigo
 * remains a contracts change, flagged, NOT made here.)
 *
 * « Le code de remise fait foi » — C9 reveals ONLY on `leg2:'confirmed'`:
 * mode A at « Le produit est conforme »; mode B after the operator confirms the rest
 * (2 600 ms). Never before (§3.2).
 */

import { fmtCoords, monterCarteVue } from '../geo-carte';
import { applyTheme, type VitrineThemeKey } from '../vitrine/themes';
import {
  renderC1, renderC1Panier, renderC10, renderC3,
  renderQuartierChips, renderC4, renderC5, renderC6, renderC7, renderC8, renderC9,
  renderEnvoiCoupe, renderEnvoiSansMontant, renderGalerie, renderGeoCarte, renderOffline, renderQuartierFeuille, renderRefus, renderSheet, renderSkeleton, renderToasts,
  renderVoixFeuille,
  galerieSlides,
  heroClip,
  heroPhoto,
  etapeDeSuivi,
  splitFor, MERCI, MESSAGES, SUIVI_STEPS, VOIX,
  type ArticlePanierVue, type ClienteProduit, type ClienteQuote, type ConfirmEtat, type DoorEtat,
  type GeoEtat, type Livraison, type ModePaiement, type ModeSplit, type VoiceEtat,
  type ManqueC3,
} from './screens';
import { t, tf } from '../i18n';
import { fmtFCFA } from './money';
import { caretApresChiffres, telEnPaires } from './telephone';
import { iconPause, iconPauseSmall, iconPlay, iconPlaySmall } from './icons';

/**
 * « m:ss » for the ticking clock — the SAME shape `m.voiceDuree` already shows
 * (« 0:12 »), so the number that appears while it plays and the number that was
 * there before it started belong to one another instead of being two formats.
 */
function fmtSecondes(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * The screens a watch reads again and again: the payment wait (C6), the
 * tracking (C7), the door wait (C8) and her code (C9). A read changes a line or
 * two there, so only those lines move: the control she is on, and the place a
 * screen reader was reading, stay where they were.
 */
/** Where each field « Vérifier la livraison » can name lives on C3. */
const CHAMP_C3: Record<ManqueC3, string> = { quartier: '#cl-c3-quartier', repere: '#cl-c3-repere', numero: '#cl-c3-tel' };

const ECRANS_RELUS: ReadonlySet<string> = new Set(['C6', 'C7', 'C8', 'C9']);

/** Bring `vers` to `depuis`, keeping every node whose tag is unchanged. */
function patcher(vers: Node, depuis: Node): void {
  const avant = Array.from(vers.childNodes);
  const apres = Array.from(depuis.childNodes);
  apres.forEach((neuf, i) => {
    const ancien = avant[i];
    if (ancien === undefined) {
      vers.appendChild(neuf);
      return;
    }
    if (ancien.nodeType !== neuf.nodeType || ancien.nodeName !== neuf.nodeName) {
      vers.replaceChild(neuf, ancien);
      return;
    }
    if (!(ancien instanceof Element) || !(neuf instanceof Element)) {
      if (ancien.nodeValue !== neuf.nodeValue) ancien.nodeValue = neuf.nodeValue;
      return;
    }
    if (ancien.outerHTML === neuf.outerHTML) return;
    for (const a of Array.from(ancien.attributes)) if (!neuf.hasAttribute(a.name)) ancien.removeAttribute(a.name);
    for (const a of Array.from(neuf.attributes)) if (ancien.getAttribute(a.name) !== a.value) ancien.setAttribute(a.name, a.value);
    patcher(ancien, neuf);
  });
  for (const reste of avant.slice(apres.length)) vers.removeChild(reste);
}
import { prixExpire, type OrderFetch, type QuoteFetch, type Relance, type RemiseFetch, type ReserveFetch } from './quote-model';
import { garderCommande, garderPorte, localStorageOrUndefined, oublierCommande, oublierPorte, type ServerOrder } from './quote-port';
import type { PorteOutcome } from './panier-port';
import { REPRISE_CLE, REPRISE_PANIER_CLE, garderReprise, lireReprise, oublierReprise, type Reprise } from './reprise';
import { DEMO_ADRESSE } from './seed';
import { annoncer, preparerAnnonces } from '../annonce';
import { creerEnregistreurNote, type EnregistreurNote, type NoteEnregistree } from './voice-note';

export type ClienteEcran = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'C9' | 'C10';
/** C2 is the protections SHEET, not a linear stop — mounting at C2 opens the
 * sheet over C1 (PWA-CLEANUP-1 §5: the reachability gate covers every screen,
 * C2 included). The linear machine walks the pixel's 8-screen list. */
type EcranLineaire = Exclude<ClienteEcran, 'C2'>;
const ECRANS: readonly EcranLineaire[] = ['C1', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9'];

export interface ClienteInit {
  readonly produit: ClienteProduit;
  /**
   * The frozen quote for the HARNESS path (seed.ts composes it — the mock quote
   * service). OPTIONAL on purpose (SP3.2b): the real signed path passes NONE and
   * supplies `quoteSource` instead, so a locally composed price is not merely
   * unused there — it is absent, and therefore unrenderable. That is the
   * structural half of « no price we invented ever reaches a buyer ».
   */
  readonly quote?: ClienteQuote | undefined;
  /**
   * ASK THE SERVER FOR THE PRICE (SP3.2b). Present ⇒ the flow asks ONCE, at
   * `continuer-c3` — the first moment the destination is known — shows the
   * existing skeleton while it waits, and renders ONLY what comes back.
   * ABSENT ⇒ today's behaviour, byte for byte, off `init.quote`.
   *
   * The argument is the buyer's chosen QUARTIER (`state.zone`); the caller
   * composes it into the wire `zoneTo` (« {quartier}, {ville} ») because only
   * the caller knows her shop's city. `renouveler` asks for a NEW request key —
   * the « Voir le prix à jour » action after an expiry, and nothing else.
   * `porteDemandee` asks for the SAME price again and waits for the door's
   * answer — her « Réessayer » on a door choice that could not be checked.
   */
  readonly quoteSource?: ((quartier: string, renouveler?: boolean, porteDemandee?: boolean) => Promise<QuoteFetch>) | undefined;
  /**
   * LISTE-ADRESSE — the liste this fiche was opened through STORED AN ADDRESS
   * (its public boolean said so; the address itself never reaches this app).
   * Present ⇒ C3 is never mounted: « Commander » asks the price directly (the
   * caller's quoteSource names the liste, and the service prices her private
   * zone), C4 says « Livré chez {nom}, à son adresse. » instead of a récap the
   * friend never wrote, and every step-back from the price lands on C1.
   */
  readonly livraisonListe?: { readonly nom: string } | undefined;
  readonly theme?: VitrineThemeKey | undefined;
  readonly ecran?: ClienteEcran | undefined;
  /** §6 props (the pixel prototype's exact set). */
  readonly epuise?: boolean | undefined;
  readonly sansVoix?: boolean | undefined;
  readonly offline?: boolean | undefined;
  readonly bIndisponible?: boolean | undefined;
  readonly bNonVerifie?: boolean | undefined;
  readonly microRefuse?: boolean | undefined;
  readonly demo?: boolean | undefined;
  /** Harness levers (reachability): squelette · C6 variant · C9 révélé. */
  readonly etat?: 'ready' | 'loading' | undefined;
  readonly conf?: ConfirmEtat | undefined;
  readonly revealed?: boolean | undefined;
  /** Navigate to her full vitrine — the frozen attribution seam (main.ts). */
  readonly onVitrine?: ((slug: string) => void) | undefined;
  /** REPERE-AUDIO-REEL — the recorder seam. Tests and the harness inject a
   *  fake; the real app records with the phone's own MediaRecorder. */
  readonly enregistreur?: EnregistreurNote | undefined;
  /**
   * ═══ VRAI-SUIVI — THE RE-ENTRY MOUNT (« Ma commande ») ═══
   *
   * Present ⇒ this flow opens ON AN EXISTING ORDER: it mounts at C7, polls the
   * order's own state through `etatCommande`, and asks the remise route for
   * the code through `remise`, with the buyer's stored bearer ref. There is NO
   * live checkout handle on this path — no quote, no hold — so C7 offers
   * « Je suis à la porte » only when `payerALaPorte` is passed (a holder this
   * phone kept, PORTE-APRES-RECHARGE-1); without it the door is withheld,
   * because a button that cannot complete is a false affordance.
   */
  readonly suivi?: {
    readonly orderId: string;
    readonly buyerRef: string | null;
    readonly etatCommande: (orderId: string, buyerRef: string) => Promise<OrderFetch>;
    readonly remise: (orderId: string, buyerRef: string) => Promise<RemiseFetch>;
    /**
     * PAYER-TOUT-1 — an article paid inside a panier pays its PRODUCT at its
     * own door, from its own tracking: the holder that paid the panier is
     * kept on the phone, so this re-entry CAN start a door payment, and
     * « Je suis à la porte » is offered. PORTE-APRES-RECHARGE-1: a single
     * door order passes it too when this phone kept its holder. Absent ⇒
     * withheld.
     */
    readonly payerALaPorte?: ((orderId: string, essai: number) => Promise<OrderFetch>) | undefined;
    /**
     * COLIS-FOURNISSEUR-1 — this article travels in a package (decision d:
     * « one payment at the door for the products she keeps »). At the door
     * she tells the RIDER what she gives back — his record is the only one
     * (verifier M3/M4) — and her screen shows it off each article's own
     * order; she pays ONCE, through `payer`, for the rest. The tracking then
     * follows an article she keeps (its code is the package's). Absent ⇒ the
     * article's own door, as before.
     */
    readonly colis?: {
      readonly articles: readonly { readonly orderId: string; readonly nom: string; readonly buyerRef: string }[];
      readonly payer: (gardes: readonly string[], essai: number) => Promise<PorteOutcome>;
    } | undefined;
    /** PAYER-TOUT-1 — what « C'est terminé » forgets on the phone: a panier
     *  article's own line. Absent ⇒ this order leaves the phone's order list
     *  (COMMANDES-GARDEES-1), the others stay. */
    readonly oublier?: (() => void) | undefined;
  } | undefined;
  /**
   * ═══ PAYER-TOUT-1 — THE PANIER, PAID AT ONCE (founder ruling 2026-09-22) ═══
   *
   * Present ⇒ this flow pays a whole panier in ONE payment. `quoteSource` is
   * the panier's (panier-source.ts), so the address screen, the payment
   * screen, the operator wait and the retry are this flow's own, unchanged.
   * What differs is only what the panier has and one article has not: C1
   * lists the articles, C4 lists their lines and counts the parcels, and C6
   * lists each article's own order with its own « Suivre » — which hands
   * that order to the host (`onSuivre`), because each article is tracked,
   * delivered and paid at its door on its own.
   */
  readonly panier?: {
    readonly articles: readonly ArticlePanierVue[];
    readonly lignes: () => readonly { readonly nom: string; readonly produitFcfa: number }[];
    readonly payes: () => readonly { readonly orderId: string; readonly buyerRef: string; readonly nom: string }[];
    readonly onSuivre: (orderId: string, buyerRef: string, nom: string) => void;
    /** COLIS-FOURNISSEUR-1 — the deliveries the service counted, once it priced the panier. */
    readonly livraisons?: (() => number | undefined) | undefined;
    /** COLIS-FOURNISSEUR-1 — which of her orders travel together, once paid. */
    readonly colis?: (() => readonly { readonly orderIds: readonly string[] }[]) | undefined;
  } | undefined;
  /** VRAI-SUIVI — after « C'est terminé » clears the stored order, the host
   *  decides where she lands (main.ts reloads onto the shell). */
  readonly onTerminee?: (() => void) | undefined;
  /** COMPTE-CLIENTE-2 — her account's number, filling C3's empty field; she
   *  can change it like anything she typed. Asked when the field is filled,
   *  never at mount: she may sign in, or out, over the page (verifier minor 2).
   *  Absent, or no one signed in: the field starts empty. */
  readonly telephoneCompte?: (() => string | undefined) | undefined;
  /** COMPTE-CLIENTE-2 — told the order she just created, then told again
   *  (`payee`) once the service says her money moved: only then does a
   *  signed-in buyer's « Mes commandes » list it (MES-COMMANDES-PAYEES). Best
   *  effort; the order never waits on it. */
  readonly rattacher?: ((c: { readonly orderId: string; readonly buyerRef: string; readonly porte?: string; readonly payee?: true }) => void) | undefined;
  /**
   * ═══ REPRISE-PWA — THE TAB'S JOURNEY SURVIVES A REFRESH (2026-08-13) ═══
   *
   * Present ⇒ the flow KEEPS a journey snapshot in sessionStorage on every
   * state change and field commit (screen + what she entered — reprise.ts
   * names what may never be in it), and on mount RESUMES a snapshot matching
   * this link instead of opening at C1. Only the plain signed entry passes
   * this; the harness and the « Ma commande » re-entry never do.
   *
   * The two port functions are the ORDER-SCOPED reads a resumed tracking
   * polls with — the same pair the re-entry uses — because a reload destroys
   * the live checkout handle, and the order's truth lives with the server,
   * never in the snapshot.
   */
  readonly reprise?: {
    readonly lien: string;
    readonly storage: Storage | undefined;
    /** ENVOIS-BORNES-1 — the panier: ONLY « her payment left and is not
     *  settled » is kept, and a reload lands on « Vérifier ma commande ».
     *  Its tracking has its own road (« Mes articles »), never this one. */
    readonly envoiSeulement?: boolean;
    readonly etatCommande?: (orderId: string, buyerRef: string) => Promise<OrderFetch>;
    readonly remise?: (orderId: string, buyerRef: string) => Promise<RemiseFetch>;
    /** PORTE-APRES-RECHARGE-1 — her door for a resumed order, when this phone
     *  keeps its holder (AUDIT-4 A-01); absent ⇒ the door stays withheld. */
    readonly porte?: ((orderId: string) => ((orderId: string, essai: number) => Promise<OrderFetch>) | undefined) | undefined;
    /** ENVOIS-BORNES-1 — her payment as the page kept it when it left (the
     *  quote, the holder, the last command sent), in this mode; absent when
     *  the page kept none. A reload acts on THAT payment with no price. */
    readonly relance?: ((mode: ModePaiement) => Relance | undefined) | undefined;
  } | undefined;
  /**
   * ═══ LISTE-MERCI — « PRÉVENIR {nom} » (founder order, 2026-08-26) ═══
   *
   * Present ⇒ this checkout was opened THROUGH a wishlist link. Once the
   * payment is PROVIDER-CONFIRMED, the flow asks `charger` for the creator's
   * notify facts (a read gated server-side on this order's own buyer token —
   * every refusal is one uniform 404 that simply renders no block), and C6
   * offers the purchaser « Prévenir {nom} » : their prénom, one tap, and the
   * message leaves from THEIR OWN WhatsApp with `lienCadeau(orderId)` inside
   * so the creator can follow the delivery. The number never enters the DOM.
   */
  readonly merci?: {
    readonly charger: (orderId: string, buyerRef: string) => Promise<
      { status: 'merci'; nom: string; telephone: string } | { status: 'indisponible' }
    >;
    readonly lienCadeau: (orderId: string) => string;
  } | undefined;
}

interface FlowState {
  loading: boolean;
  screen: EcranLineaire;
  offline: boolean;
  stock: 'ok' | 'out';
  bInel: boolean;
  /** PORTE-NON-VERIFIEE-1 — `bInel` because nobody answered, not because the service said no. */
  bNonVerifie: boolean;
  sheet: boolean;
  toasts: Array<{ id: number; m: string }>;
  zone: string | null;
  /** QUARTIERS-OUAGA-1 — the quartier filter's text. UI state only: it is
   *  deliberately NOT part of the reprise snapshot (the pinned key list). */
  zoneFiltre: string;
  /** QUARTIER-CHOISI — CHANGER reopened the folded picker. UI state like
   *  the filter, never in the reprise snapshot: a resumed zone lands on the
   *  folded row, the truthful face for a choice already made. */
  zoneEdition: boolean;
  /** REDESIGN-R4 B30/B31 — the sheet standing over C3. UI state like the
   *  filter: never in the reprise snapshot (a refresh lands on the page). */
  feuille: 'quartier' | 'voix' | null;
  /** B30 — the chip she pressed in the quartier sheet. Nothing is hers
   *  until « Confirmer ce quartier »; Annuler drops it. */
  zoneCandidat: string | null;
  repere: string;
  /** BC-1b — her number, captured on C3 for the dispatch contact. */
  phone: string;
  voice: VoiceEtat;
  vSec: number;
  /** REPERE-AUDIO-REEL — the RECORDED note (bytes + her replay URL), held on
   *  the phone until it rides the order create. null = nothing recorded. */
  note: NoteEnregistree | null;
  /** GEO-ACHAT-1 — the position block's face. Like `zoneFiltre`, deliberately
   *  NOT in the reprise snapshot: a refresh forgets the pin (no coordinates
   *  ever sit in sessionStorage) and one tap brings it back. */
  geo: GeoEtat;
  /** The captured pin, held on the phone until it rides the order create
   *  beside the rest of the contact. null = none captured. */
  pin: { lat: number; lng: number; accuracy?: number } | null;
  delivery: Livraison | null;
  pay: ModePaiement | null;
  paying: 'idle' | 'submitting' | 'provider';
  confirmState: ConfirmEtat;
  /** PRIVEE-APRES-CONFIRMATION (F-58) — the operator's confirmation as a FACT
   *  the server stated (or the demo timer played): set only there, never by a
   *  default. `confirmState` cannot carry this: its mount default is the demo's
   *  « confirmed », and a resumed C6 holds that default until the server has
   *  been re-asked (verifier, F-58). */
  confirmeParServeur: boolean;
  step: number;
  problem: boolean;
  door: DoorEtat;
  leg2: 'idle' | 'confirmed';
  reason: string | null;
  /** RESELLER-UX-2 item 4 — the photo gallery: open at this index, null = closed. */
  galerie: number | null;
  /** DIAPO-C1 (SP2.3) — the photo the C1 frame currently shows while the
   *  slideshow plays (0 = the hero). UI state like `zoneFiltre`: never in the
   *  reprise snapshot — a refresh starts the show again from the hero. */
  diapo: number;
  /* ── SP3.2b — the server's price, and only the server's ────────────────── */
  /** The quote the SERVER issued, filled from its bytes. null until it answers. */
  serverQuote: ClienteQuote | null;
  /** The refusal NAME currently on screen (server's word, or 'unreachable'). */
  refus: string | null;
  /** PAYER-TOUT-1 — in a panier, the article the refusal on screen is about. */
  refusArticle: string | null;
  /**
   * ECRANS-CLIENTE-1 — her « Payer » left and its answer did not come back
   * readable, or came back naming a fault the service records after the order
   * is saved. The order may exist and her phone may be asked to pay, so this
   * is never a refusal card (« Rien n'a été payé » would be a guess): it waits
   * on « Vérifier ma commande », which sends the SAME attempt again.
   */
  envoiCoupe: boolean;
  /**
   * ECRANS-CLIENTE-1 — the refusal now standing answers « Vérifier ma
   * commande ». A charge may have gone out under the attempt that came
   * before, so its card never says « Rien n'a été payé ». Ends when a screen
   * is landed on, an arriving order included (it lands on C6).
   */
  apresRenvoi: boolean;
  /**
   * The live quote's handles: its expiry instant and its reservation. `reserve`
   * takes NO argument — the command id was minted once with the quote and is
   * closed over, so every tap of Payer holds under the SAME command and the
   * buyer's own retry replays her own hold instead of colliding with it.
   */
  live: {
    quoteId: string;
    commandId: string;
    expiry: string;
    reserve: (mode: ModePaiement) => Promise<ReserveFetch>;
    /** SP3.3c — create the order for the chosen mode, and read it back. Bound
     *  to the same per-mode quote the hold was taken on. */
    commander: (mode: ModePaiement, essai: number, contact?: { phone: string; quartier: string; repere: string; audioB64?: string; pin?: { lat: number; lng: number; accuracy?: number } }) => Promise<OrderFetch>;
    etatCommande: (orderId: string, buyerRef: string) => Promise<OrderFetch>;
    /** SP4.2b — ask for the product leg to be collected at her door. */
    payerALaPorte: (orderId: string, essai: number) => Promise<OrderFetch>;
    /** VRAI-SUIVI — ask the remise route for the code, with her bearer ref. */
    remise: (orderId: string, buyerRef: string) => Promise<RemiseFetch>;
    /** PORTE-APRES-RECHARGE-1 — the door order's holder, kept with her order. */
    titulairePorte: string | undefined;
  } | null;
  /**
   * The phone's clock disagreed with a QUOTE THE SERVICE JUST ISSUED, so the
   * local expiry check is not evidence about the price. See `payer`.
   */
  horlogeDouteuse: boolean;
  /** One automatic refresh per price, so a stale quote cannot loop forever. */
  prixRafraichi: boolean;
  /** The automatic refresh moved her total: the old and the new, said on C5 until she leaves it. */
  totalChange: { avant: number; maintenant: number } | null;
  /** « Vérifier la livraison » was tapped on an unfinished page: the first field it named. */
  c3Manque: ManqueC3 | null;
  /* ── SP3.3c — the order, and the operator's answer ─────────────────────── */
  /** The order this checkout created, once the service has created one. */
  orderId: string | null;
  /** Which ORDER attempt this is — 0, then +1 per deliberate retry after a
   *  failed payment. It is part of the order command id's storage slot, so a
   *  double-tap replays and a retry does not. */
  essai: number;
  /** The automatic checks have stopped ⇒ C6 offers « Vérifier à nouveau ». */
  relance: boolean;
  /** The LAST read of the order did not reach the service. Says nothing
   *  about the payment — only that we could not ask (verifier BLOCKER 2). */
  horsPortee: boolean;
  /**
   * SP4.2b — where the DOOR leg stands, as the SERVER last reported it.
   * `null` until an order exists. See `revelationPermise`.
   */
  doorLeg: string | null;
  /**
   * MONTANT-COMMANDE-1 (AUDIT-SHOP-2 F-54) — the ORDER's own amounts, as the
   * SERVER last carried them (`amountPaidAtCheckout` / `amountDueAtDelivery`
   * on every order read). `null` until an order read arrives. C6's confirmed
   * sentence states THIS, never the quote's carried split: a confirmed payment
   * is read off the order the operator confirmed, not off a price screen she
   * looked at before the order existed (« ask the ledger, not the response »).
   */
  montants: ModeSplit | null;
  /** Which DOOR-charge attempt this is — +1 per deliberate retry. */
  essaiPorte: number;
  /** The door watch ran out of reads with the leg still owed: C8 keeps its
   *  waiting screen and offers « Vérifier à nouveau » and « Réessayer le
   *  paiement ». Never a failure — only the operator's silence. */
  relancePorte: boolean;
  /** The door payment is on its way to the service, no answer yet: « envoi ». */
  porteEnvoi: boolean;
  /** The last door read did not land (the tracking's own offline line). */
  porteHorsPortee: boolean;
  /** The service refused the door payment because every try is used: no retry from here, only the read. */
  porteEpuisee: boolean;
  /** COLIS-FOURNISSEUR-1 — the package's articles still hers to pay for: all but those the rider recorded as given back. */
  gardes: string[];
  /** COLIS-FOURNISSEUR-1 — the articles the rider recorded as given back (each order's own refund says so). */
  rendus: string[];
  /** Of those, the articles the supplier did not have: refunded before the package left, never handed back by her. */
  indisponibles: string[];
  /** COLIS-FOURNISSEUR-1 — the one amount the service asked the operator for, once it answered. */
  montantPorte: number | null;
  /* ── VRAI-SUIVI — the delivery's facts, and her code ───────────────────── */
  /** Her bearer ref for the remise route — the CREATE's own byte, or the
   *  stored one on a re-entry. null = this session never learned one. */
  buyerRef: string | null;
  /** LISTE-MERCI — the creator's notify facts, once the confirmed order's
   *  merci read answered. The telephone lives HERE and only here: it becomes
   *  the wa.me address at tap time and never enters the DOM. */
  merci: { nom: string; telephone: string } | null;
  /** One merci read per order — the ask fires on the FIRST confirmed sight. */
  merciDemande: boolean;
  /** The four delivery marks, EXACTLY as the server last reported them.
   *  Replaced wholesale on every read: absence = « pas encore », never done. */
  marques: {
    acceptedAt?: string | undefined;
    readyAt?: string | undefined;
    departedAt?: string | undefined;
    arrivedAt?: string | undefined;
  };
  /** The remise happened — terminal. Once the server says it, it stays said:
   *  a delivered order cannot un-deliver, and a glitchy later read must not
   *  resurrect a live tracking. */
  livree: boolean;
  /** The code the REMISE ROUTE answered — the only code the real C9 can show.
   *  null until the service hands one over (post-arrival, by its design). */
  codeRemise: string | null;
  /** The C7 ladder ran out ⇒ the refresh stays offered on the tracking. */
  suiviRelance: boolean;
  /** The LAST tracking read did not reach the service. Same law as C6's
   *  `horsPortee`: it says nothing about the delivery, ever. */
  suiviHorsPortee: boolean;
  /** PORTE-ARRIVEE-1 — she asked for her door before the rider was
   *  there: the tracking says when it opens, until the arrival is a fact. */
  codeALArrivee: boolean;
  /** REDESIGN-R4 B43/B57 — when the service last ANSWERED a tracking read
   *  (this phone's clock). A failed read leaves it as it was: the facts on
   *  screen keep their age, and say it. */
  suiviLuA: number | null;
  /** B43 — her own « Actualiser » is in flight: the button waits for it. */
  suiviEnLecture: boolean;
  /** She tapped « C'est terminé » — the button goes away, the screen stays. */
  termineeVue: boolean;
  /** REMBOURSEMENT-1 — her refund, as the server last carried it. A ratchet
   *  like `livree`: a refund that opened does not un-open on a bad read. */
  remboursement: NonNullable<ServerOrder['remboursement']> | null;
}

/**
 * ═══ HOW OFTEN THE CLIENT ASKS THE SERVER WHETHER THE OPERATOR ANSWERED ═══
 *
 * NEITHER §6.1 NOR §6.3 NAMES A CADENCE — this is a documented safest default
 * under Ten Laws #7 (« offline-first, low-end Android first »), founder-tunable,
 * and it is one constant so tuning it is one edit.
 *
 * BACKOFF, AND THEN A STOP. Six reads over about 35 seconds: quick at first,
 * because a sandbox webhook can land in a second and a buyer staring at a
 * waiting screen deserves the answer as soon as it exists; slowing down,
 * because after ten seconds it is no longer arriving quickly and every extra
 * read is her data and her battery. THEN IT STOPS — and this is the part that
 * matters most on this market's phones: a client that polls forever is a client
 * that drains a 1 GB Android in a pocket for an answer that may take an hour.
 * When it stops, the screen does NOT change its meaning; it grows a « Vérifier
 * à nouveau » button, so asking again is her choice and costs one request.
 *
 * NOTHING HERE IS A DEADLINE ON THE PAYMENT. Running out of reads means « we
 * stopped asking », never « it failed » — the order is exactly as alive as it
 * was, and the screen keeps saying the same true sentence.
 */
export const SUIVI_PAIEMENT_MS: readonly number[] = [1_500, 2_500, 4_000, 6_000, 9_000, 12_000];

/**
 * ═══ THE DELIVERY IS NOT A PAYMENT, AND IT NEEDED ITS OWN CADENCE ═══
 *
 * Founder, 2026-08-12: « le suivi screen there is not updating in real time
 * with product movements. »
 *
 * THE CAUSE: the delivery watch reused {@link SUIVI_PAIEMENT_MS}. That ladder is
 * right for what it was built for — a payment confirms in seconds, so six reads
 * over ~35 s then stop is generous. A DELIVERY takes half an hour or more. Thirty
 * five seconds after she lands on C7 the reads were exhausted, the screen froze
 * on whatever step it had, and « Vérifier à nouveau » made every subsequent
 * movement something she had to ask for by hand. Nothing was broken; it had
 * simply stopped looking.
 *
 * SO IT RAMPS AND THEN HOLDS. Quick at first (she has just paid and wants to see
 * the rider accept), settling to one read every twenty seconds for as long as
 * the parcel is moving. The last value REPEATS — reaching the end of this array
 * is no longer « stop asking », it is « keep asking at this rate ».
 *
 * AND THE BATTERY ARGUMENT IN THE COMMENT ABOVE IS ANSWERED, NOT IGNORED: a
 * client that polls forever in a pocket is exactly what that comment refuses,
 * and it was right. The watch now SLEEPS WHENEVER THE PAGE IS HIDDEN and takes
 * one immediate read when she comes back — so it costs nothing at all while the
 * phone is in her pocket, and it is current the instant she looks. That is the
 * behaviour « real time » actually means on a 1 GB Android on paid data.
 *
 * It still ends for good at `livree`: a finished order costs her no further read.
 */
export const SUIVI_LIVRAISON_MS: readonly number[] = [2_000, 3_000, 5_000, 8_000, 12_000, 20_000];

/**
 * How many CONSECUTIVE refused reads before the watch stops asking by itself.
 *
 * The hold added above is only safe while the reads can land. Three in a row
 * means the service is not answering for this order, and continuing would be a
 * poll every twenty seconds, for ever, on a screen with no control on it and on
 * her paid data. At three the ladder stops and « Actualiser le suivi » waits —
 * one request, on her choice. A single read that lands resets the count.
 */
export const SUIVI_ECHECS_AVANT_PAUSE = 3;

/**
 * COLIS-FOURNISSEUR-1 — how often, and for how long, the package's door reads
 * what the rider recorded: every 4 s for 6 minutes — the time she stands at
 * the door with him — then the screen rests on the last word it read.
 */
export const RENDUS_INTERVALLE_MS = 4_000;
export const RENDUS_LECTURES_MAX = 90;

/** How far a finger must travel across the open gallery before it counts as
 *  a swipe to the next photo; a shorter move is a tap or a shaky thumb. */
export const GLISSE_MIN_PX = 48;

/** The wait before read `etape`, holding at the last rung instead of running
 *  out. Exported so a test can pin « it never stops » by value. */
export function attenteLivraison(etape: number): number {
  const dernier = SUIVI_LIVRAISON_MS[SUIVI_LIVRAISON_MS.length - 1]!;
  return SUIVI_LIVRAISON_MS[etape] ?? dernier;
}

/**
 * THE SERVER'S ORDER STATE → WHAT C6 IS ALLOWED TO SAY. An ALLOWLIST, in one
 * place, and everything it does not name falls to « we are waiting ».
 *
 *  · `confirmed` ALONE prints the confirmation. It is the state the vault
 *    reaches only through `confirmOrder`, which re-reads the order's own funding
 *    record and refuses `no_funded_checkout_leg` — so it cannot exist without a
 *    funded leg (SP-I13, and the gate of that name).
 *  · `paid` DOES NOT. It looks like the happier word and it is the trap: the
 *    webhook path advances to `paid` and confirms in the same breath, so an
 *    order OBSERVED at `paid` is one where confirmation was REFUSED. Reading it
 *    as « confirmé » would print the confirmation for exactly the orders whose
 *    funding the vault rejected.
 *  · `payment_failed` is the only failure. There is no generic « failed »
 *    terminal in this system (Ten Laws #3) and this function invents none.
 *  · `quote_issued` · `reserved` · `payment_pending` · `cancelled` · `refunded`
 *    — and any state this client has never heard of — all mean « not confirmed,
 *    not failed », which is the waiting screen. FAIL CLOSED: an unknown state
 *    must never be able to print a confirmation.
 */
/**
 * ═══ MAY THE DROP CODE BE REVEALED AT ALL? — §6.3, IN ONE FUNCTION ═══
 *
 * §6.3, verbatim: « the buyer enters the drop code **last, after** any door
 * payment is provider-confirmed ». Ten Laws #3: custody transfers only after
 * provider-confirmed payment of **every due leg**.
 *
 * ═══ THE DEFECT THIS CLOSES, AND IT WENT LIVE-SHAPED IN ONE COMMIT ═══
 *
 * SP3.3c's guard asked only « is the order `confirmed`? ». On FULL_PREPAY that
 * is the whole bill and the guard was right. **On Option B, `confirmed` means
 * the DELIVERY FEE is funded — 1 000 FCFA — while the product's 11 500 is still
 * owed at the door.** So a mode-B buyer could inspect, tap « Tout est bon », and
 * be shown « Le code de remise » having paid a twelfth of her order.
 *
 * IT WAS UNREACHABLE ONLY BECAUSE MODE B WAS UNREACHABLE — the empty zone
 * allowlist refused every pay-at-door quote. The founder opened that rule on
 * 2026-08-01, so this stopped being theoretical in the same change, and closing
 * it is part of that change rather than a later slice.
 *
 * ═══ ABSENT MEANS OWED ═══
 *
 * `doorLeg === null` — an older Worker that does not send the field, a read that
 * never landed — WITHHOLDS the code. The unknown case and the owed case get the
 * same answer, so nothing can be revealed by a field going missing. `'none'` is
 * the only value that means « nothing was ever owed here », and it is the
 * server's word, never inferred from an amount.
 *
 * THE HARNESS PATH (`reel === false`) keeps its documented levers: it has no
 * order to consult and is labelled a demo everywhere it is offered.
 */
export function revelationPermise(reel: boolean, confirmState: ConfirmEtat, doorLeg: string | null): boolean {
  if (!reel) return true;
  if (confirmState !== 'confirmed') return false;
  return doorLeg === 'none' || doorLeg === 'paid';
}

export function etatDeC6(state: string): ConfirmEtat {
  if (state === 'confirmed') return 'confirmed';
  if (state === 'payment_failed') return 'echec';
  return 'attente';
}

/**
 * Mount the buyer's flow into `container`.
 *
 * ═══ IT RETURNS A TEARDOWN, AND THAT IS NOT OPTIONAL ANY MORE ═══
 *
 * It used to return nothing, and the `visibilitychange` listener it registers
 * was never removed. That was harmless only by accident: the delivery watch ran
 * out after six rungs, so an instance whose DOM had been thrown away stopped by
 * itself in about thirty-five seconds. SUIVI-VIVANT made the ladder hold, and
 * the accident became a leak — a detached instance polling the service every
 * twenty seconds for as long as the tab is open, rendering into a container
 * that is no longer in the document, its listener holding the whole closure
 * alive. Two of them, in the ordinary case where she opens « Ma commande » over
 * a product page.
 *
 * So the caller is handed the way to stop it, and `main.ts` stops the previous
 * instance before mounting the next.
 */
export function createCliente(container: HTMLElement, init: ClienteInit): () => void {
  applyTheme(container, init.theme ?? 'indigo');
  container.classList.add('cl-root');
  preparerAnnonces();

  const m = init.produit;
  const demo = init.demo ?? true;
  // C2 mounts as C1 with the protections sheet open (it is an overlay, not a stop).
  const startScreen: EcranLineaire = init.ecran === 'C2' ? 'C1' : (init.ecran ?? 'C1');

  const state: FlowState = {
    loading: (init.etat ?? 'ready') === 'loading',
    screen: startScreen,
    offline: init.offline ?? false,
    stock: (init.epuise ?? false) ? 'out' : 'ok',
    bInel: init.bIndisponible ?? false,
    bNonVerifie: init.bNonVerifie ?? false,
    sheet: init.ecran === 'C2',
    toasts: [],
    zone: null,
    zoneFiltre: '',
    zoneEdition: false,
    feuille: null,
    zoneCandidat: null,
    repere: '',
    phone: init.telephoneCompte?.() ?? '',
    voice: (init.microRefuse ?? false) ? 'refused' : 'idle',
    vSec: 0,
    note: null,
    geo: 'repos',
    pin: null,
    delivery: null,
    pay: null,
    paying: 'idle',
    confirmState: init.conf ?? 'confirmed',
    confirmeParServeur: false,
    step: 1,
    problem: false,
    door: 'inspecting',
    leg2: (init.revealed ?? false) ? 'confirmed' : 'idle',
    reason: null,
    galerie: null,
    diapo: 0,
    serverQuote: null,
    refus: null,
    refusArticle: null,
    envoiCoupe: false,
    apresRenvoi: false,
    live: null,
    horlogeDouteuse: false,
    prixRafraichi: false,
    totalChange: null,
    c3Manque: null,
    orderId: null,
    essai: 0,
    relance: false,
    horsPortee: false,
    doorLeg: null,
    montants: null,
    essaiPorte: 0,
    relancePorte: false,
    porteEnvoi: false,
    porteHorsPortee: false,
    porteEpuisee: false,
    gardes: init.suivi?.colis?.articles.map((a) => a.orderId) ?? [],
    rendus: [],
    indisponibles: [],
    montantPorte: null,
    buyerRef: null,
    merci: null,
    merciDemande: false,
    marques: {},
    livree: false,
    codeRemise: null,
    suiviRelance: false,
    suiviHorsPortee: false,
    codeALArrivee: false,
    suiviLuA: null,
    suiviEnLecture: false,
    termineeVue: false,
    remboursement: null,
  };

  /**
   * ═══ VRAI-SUIVI — IS THIS A REAL BUYER'S FLOW? ═══
   *
   * TRUE on both real roads: the signed checkout (`quoteSource` — every franc
   * asked of the service) and the re-entry (`suivi` — an order this phone
   * remembers). On either, C7 derives its step from server facts, « Simuler »
   * is unrenderable, and C9 can only ever show a code the remise route
   * answered. FALSE only on the `?demo-cliente=` harness, which keeps its
   * documented levers and its clearly-labelled demo code.
   */
  const reel = init.quoteSource !== undefined || init.suivi !== undefined;
  if (init.suivi !== undefined) {
    state.orderId = init.suivi.orderId;
    state.buyerRef = init.suivi.buyerRef;
  }
  /** WHO ANSWERS A TRACKING READ — the re-entry's own port, the live
   *  checkout's handle, or (REPRISE-PWA) the resumed journey's order-scoped
   *  port. null = nobody can (the harness), so nothing polls. */
  const lireCommande = (): ((orderId: string, buyerRef: string) => Promise<OrderFetch>) | null =>
    init.suivi?.etatCommande ??
    (state.live !== null ? state.live.etatCommande : null) ??
    relance?.etatCommande ??
    init.reprise?.etatCommande ??
    null;
  const lireRemise = (): ((orderId: string, buyerRef: string) => Promise<RemiseFetch>) | null =>
    init.suivi?.remise ?? (state.live !== null ? state.live.remise : null) ?? init.reprise?.remise ?? null;
  /**
   * PAYER-TOUT-1 — WHO CAN START HER DOOR PAYMENT: the live checkout's handle,
   * a panier article's own (its re-entry carries the panier's holder), or —
   * PORTE-APRES-RECHARGE-1 — the holder THIS phone kept for this order, on a
   * reload or a reopened tracking. null = nobody can, and the door road is
   * withheld (a prepaid order, or another phone).
   */
  const porteHandle = (): ((orderId: string, essai: number) => Promise<OrderFetch>) | null =>
    state.live !== null
      ? state.live.payerALaPorte
      : (init.suivi?.payerALaPorte ?? (state.orderId !== null ? init.reprise?.porte?.(state.orderId) : undefined) ?? null);
  /** A door she can pay at: her order's own, or — for an article in a package — the package's one door. */
  const porteOuverte = (): boolean => porteHandle() !== null || init.suivi?.colis !== undefined;
  /** R4-SUITE — nothing owed at her door (paid in full, or paid there already):
   *  her product check needs no door holder, only the order's own word. */
  const rienALaPorte = (): boolean => state.doorLeg === 'none' || state.doorLeg === 'paid';

  /**
   * THE ONE QUOTE EVERY SCREEN READS. The server's answer wins the moment it
   * exists; otherwise the harness's composed quote; otherwise NOTHING — and
   * « nothing » is a real answer here, not a bug to paper over. On the real path
   * `init.quote` is absent, so a screen reached without a server quote has no
   * figures to show and says so (`renderRefus`) rather than showing figures it
   * made up.
   */
  const quoteOrNull = (): ClienteQuote | null => state.serverQuote ?? init.quote ?? null;
  // No mount-time prefill — the pixel mounts startScreen on the RAW state and
  // keeps mid-flow screens coherent with RENDER-TIME fallbacks (zone/repère on
  // C4, today/B on C5·C6·C8). C4 therefore mounts with NO option selected and
  // C3 mounts empty, exactly like the prototype.

  // ONE audio element for « Note vocale » — created on the FIRST TAP only (never
  // autoplay, law 5: recorded audio; the [DEMO] tone until the media backend).
  let voixAudio: HTMLAudioElement | null = null;

  /**
   * THE ONE AUDIO PATH IN THIS APP (founder ruling 2026-07-30).
   *
   * C1's player and C5's « Écouter la note » both come through here: one
   * element, one src assignment, one `play()`. The ruling asked for the note to
   * be listenable from the payment screen and the work order forbade a second
   * audio implementation, so the shared part was lifted rather than copied.
   *
   * WHAT THE CALLER OWNS IS ONLY THE REFUSAL SENTENCE, and that is the entire
   * difference between the two screens: C1 keeps its « (démo) » toast, and C5
   * must never say that word — see `MESSAGES.noteInjouable`. The `catch` is not
   * decoration: `play()` rejects on autoplay policy and on a codec this device
   * cannot decode, and an unhandled rejection on the payment screen is a
   * console error where a true sentence belongs.
   */
  /**
   * ═══ VOIX-ÉTAT — THE PLAYER HAD NO FACE (founder, 2026-08-04) ═══
   *
   * « the seconds are still not counting when i tap play the audio here and the
   * play button doesn't change to pause button. » Literally true, twice over:
   * this function drove the <audio> element and touched NO DOM. The triangle
   * was drawn once by `renderC1` and never swapped; the duration was
   * `m.voiceDuree`, a static string. Tapping did play the note — and looked
   * exactly like tapping nothing.
   *
   * (I had fixed the vitrine's player first. Same defect, different file: the
   * screen he was pointing at is C1, and « the buyer's pwa » means THIS one.)
   *
   * `bouton` is the element that was tapped, so the state lives on the control
   * that caused it and dies with it: every screen here replaces innerHTML, so a
   * re-render cannot inherit a stale « pause » — the node it belonged to is
   * gone. Both C1 and C5 come through here, so both gain this at once, which is
   * the reason the shared part was lifted in the first place.
   */
  let voixHote: HTMLElement | null = null;
  let voixTotal = '';

  /**
   * VOIX-ÉTAT-2 — THE GLYPH KEEPS ITS OWN FORM. C1's control carries the
   * 24-grid triangle; C5's carries the small 10×12 one. Swapping both to the
   * 24-grid pause would resize C5's button mid-tap. The existing svg's viewBox
   * says which family it belongs to, so the pair is chosen from the DOM rather
   * than assumed from the screen.
   */
  const voixGlyphe = (el: HTMLElement, lecture: boolean): void => {
    const cible = el.querySelector('svg');
    if (cible === null) return;
    const petit = cible.getAttribute('viewBox') === '0 0 10 12';
    cible.outerHTML = petit
      ? (lecture ? iconPauseSmall(13, 14) : iconPlaySmall(13, 14))
      : (lecture ? iconPause(16) : iconPlay(16));
    // REDESIGN-R4 B10 — the NAME follows the glyph: while her note plays the
    // control says « Pause », and at rest it gets its own label back.
    // A button named by its own visible words (the payment screen's « Écouter
    // la note… ») keeps them: its name must stay the words she reads.
    if (lecture) {
      if (el.dataset['repos'] === undefined) {
        const repos = el.getAttribute('aria-label');
        if (repos === null) return;
        el.dataset['repos'] = repos;
      }
      el.setAttribute('aria-label', VOIX.pause);
    } else if (el.dataset['repos'] !== undefined) {
      el.setAttribute('aria-label', el.dataset['repos']);
    }
  };
  const voixHorloge = (texte: string): void => {
    const cible = document.querySelector('.cl-voix-dur');
    if (cible instanceof HTMLElement) cible.textContent = texte;
  };
  /** Back to rest: the triangle returns and the clock shows the total again. */
  const voixRepos = (): void => {
    if (voixHote === null) return;
    voixGlyphe(voixHote, false);
    // ALWAYS restore, including to the empty string. C5 has no total to go back
    // to, and the old `if (voixTotal !== '')` guard would have stranded the
    // counting position on that button for ever.
    voixHorloge(voixTotal);
    voixHote = null;
  };

  function jouerLaNote(url: string, siRefus: () => void, bouton?: HTMLElement): void {
    if (!voixAudio) {
      voixAudio = new Audio();
      // EVERY way playback can stop puts the control back. A pause glyph over
      // silence is the same lie as a play glyph over sound.
      voixAudio.addEventListener('ended', voixRepos);
      voixAudio.addEventListener('pause', voixRepos);
      voixAudio.addEventListener('error', voixRepos);
      voixAudio.addEventListener('timeupdate', () => {
        if (voixHote !== null && voixAudio !== null) voixHorloge(fmtSecondes(voixAudio.currentTime));
      });
    }
    // Tapping the note that is PLAYING pauses it — the pause glyph has to mean
    // something when she taps it.
    if (voixHote !== null && bouton === voixHote && !voixAudio.paused) {
      voixAudio.pause();
      return;
    }
    if (voixAudio.src !== url) voixAudio.src = url;
    voixAudio.currentTime = 0;
    voixRepos(); // a second control takes over: the first goes back to rest
    if (bouton !== undefined) {
      voixHote = bouton;
      const dur = document.querySelector('.cl-voix-dur');
      voixTotal = dur instanceof HTMLElement ? dur.textContent ?? '' : '';
      voixGlyphe(bouton, true);
      voixHorloge(fmtSecondes(0));
    }
    void voixAudio.play().catch((e: unknown) => {
      voixRepos(); // a refusal must not leave a pause glyph over nothing
      siRefus();
      return e;
    });
  }

  let t1: ReturnType<typeof setTimeout> | null = null;
  let t2: ReturnType<typeof setTimeout> | null = null;
  /** SP3.3c — the next scheduled read of the order. Cleared by `clearT()` with
   *  the rest, so leaving the screen stops asking. */
  let tSuivi: ReturnType<typeof setTimeout> | null = null;
  /** COLIS-FOURNISSEUR-1 — the package door's read of what the rider recorded. */
  let tRendus: ReturnType<typeof setTimeout> | null = null;
  /**
   * Where the delivery watch parked when the page went hidden — `null` when it
   * is not parked. The pocket case: no timer runs, so a screen she is not
   * looking at costs nothing, and `reprendreSuivi` reads once on return.
   */
  let suiviEnAttenteDeRetour: number | null = null;
  /**
   * CONSECUTIVE refused reads on the delivery watch. Reset by any read that
   * lands; at {@link SUIVI_ECHECS_AVANT_PAUSE} the automatic ladder stops and
   * the manual control comes back. See the run-of-refusals block below.
   */
  let echecsSuivi = 0;
  let ticker: ReturnType<typeof setInterval> | null = null;

  /** REPERE-AUDIO-REEL — the recorder behind « Enregistrer le repère ». One
   *  per flow; tests and the harness inject a fake through `init`. */
  const enregistreur: EnregistreurNote = init.enregistreur ?? creerEnregistreurNote();
  /**
   * PRIVEE-APRES-CONFIRMATION (AUDIT-SHOP-2 F-58) — release her recorded note:
   * the bytes that rode the order and the local replay URL. The audit measured
   * both living until the tab died (a whole delivery) and one more blob URL
   * leaking on every REFAIRE, while the liste side revoked. Called when a take
   * is replaced and once the operator has confirmed — never before: a retry
   * after `payment_failed` sends her note again, so it must still be there.
   */
  function libererNote(): void {
    if (state.note === null) return;
    URL.revokeObjectURL(state.note.blobUrl);
    state.note = null;
  }
  /** The capture ceiling — a repère is a sentence, not a speech. The media
   *  door's own walls (2 MiB / 60 s) sit far behind this. */
  const NOTE_MAX_SEC = 30;
  /** One replay element for HER OWN note (blob URL — never leaves the phone). */
  let noteAudio: HTMLAudioElement | null = null;
  /** GEO-ACHAT-2 — the UNCONFIRMED fix the carte face is asking about. A
   *  closure variable, never state: it exists only between the capture and
   *  her answer, dies on Annuler and on every screen change, and cannot be
   *  serialised into a snapshot by construction. Only `geo-confirmer` may
   *  promote it to `state.pin`. */
  let pinCandidat: { lat: number; lng: number; accuracy?: number } | null = null;
  /** GEO-CARTE-PRO — the CAPTURED fix, kept beside the candidate so the
   *  viseur can undo her drags without a second sensor read. Same lifetime
   *  as the candidate; never state, never a snapshot. */
  let fixOrigine: { lat: number; lng: number; accuracy?: number } | null = null;
  /**
   * THE NOTE HER LAST ORDER WAS SENT WITH, for the price on screen, by the
   * number of her take (null: none; undefined: no order sent on it yet) — a
   * number, so her bytes are never held past their release. A retry of the
   * same order keeps the note the order already holds, so a note recorded
   * again after that is a NEW order: « Continuer » asks a fresh price, the
   * « Voir le prix à jour » road. The failed order keeps its own note and its
   * own erase. Never state, never a snapshot.
   */
  let prise = 0;
  let noteDeLaCommande: number | null | undefined;
  const priseActuelle = (): number | null => (state.note === null ? null : prise);
  /**
   * A charge may have been sent on the price on screen: set when her order is
   * asked for, cleared when the service refuses it by name before any charge,
   * and with the price. While it stands and her order does not read failed, a
   * changed note never makes a second order (`nouvelleCommandePermise`).
   */
  let chargeEnvoyee = false;
  /** The price on its way was asked for the door's answer (« Réessayer »): the wait says so. */
  let attentePorte = false;
  /**
   * ENVOIS-BORNES-1 — AFTER A RELOAD, HER PAYMENT WITHOUT A PRICE. A price
   * asked again may have run out (a payment that left 15 minutes ago) or be
   * out of reach, and neither may ever turn her waiting payment into a fresh
   * « Payer »: a new price is a new order. So the page acts on the payment it
   * kept (`init.reprise.relance`) until a price is on screen again, and,
   * where it kept none, the snapshot it resumed from waits for « Vérifier »
   * to ask the price again (`repriseEnvoi`).
   */
  let relance: Relance | null = null;
  let repriseEnvoi: Reprise | null = null;
  /** The flow was stopped: an answer landing after it draws nothing. */
  let arrete = false;
  /**
   * ═══ VOIX-ÉTAT-2 — HER OWN NOTE HAD NO FACE EITHER (founder, 2026-08-09) ═══
   *
   * « When buyer records the audio and then plays to listen back the button is
   * not displaying the pause sign and the seconds are not counting. » Exactly
   * right, and for the third time in this codebase for the same reason: the
   * handler drove the <audio> element and touched NO DOM. C1/C5's player and
   * the vitrine's were fixed on 2026-08-04; THIS one — the note she just
   * recorded, the moment she most wants to know « did that work? » — was never
   * given the same treatment.
   *
   * The DOM it drives is the recorded block, which `render()` rebuilds on every
   * state change, so a stale pause glyph cannot outlive it.
   */
  const noteBloc = (role: 'note-play' | 'note-time'): HTMLElement | null => {
    const el = container.querySelector(`[data-role="${role}"]`);
    return el instanceof HTMLElement ? el : null;
  };
  const noteGlyphe = (lecture: boolean): void => {
    const bouton = noteBloc('note-play');
    const cible = bouton?.querySelector('svg');
    if (cible !== null && cible !== undefined) cible.outerHTML = lecture ? iconPauseSmall(13, 14) : iconPlaySmall(13, 14);
    // The control's NAME, from the one table the inline-copy gate reads —
    // the same strings `renderVoiceBlock` puts on the button at rest, so the
    // markup and this handler cannot drift into two different words.
    bouton?.setAttribute('aria-label', lecture ? VOIX.pause : VOIX.ecouter);
  };
  const noteHorloge = (texte: string): void => {
    const cible = noteBloc('note-time');
    if (cible !== null) cible.textContent = texte;
  };
  /** Back to rest — the triangle returns and the clock shows the TOTAL again
   *  (`recTime()`, the length she actually recorded), never a frozen position. */
  const noteRepos = (): void => {
    noteGlyphe(false);
    noteHorloge(recTime());
  };

  /** Stop = the button AND the 30 s cap, one act: assemble the note, keep it
   *  for the order, and say the honest state (queued when offline — kept, it
   *  rides the order once the network is back; the order needs network too). */
  const arreterNote = (): void => {
    if (ticker) clearInterval(ticker);
    ticker = null;
    micOuvert = false;
    const gen = voixGen;
    void enregistreur.arreter().then((note) => {
      // REDESIGN-R4 B31 — she cancelled the sheet while this take was being
      // put together: it is not hers to keep, and its replay URL dies now.
      if (gen !== voixGen) {
        if (note !== null) URL.revokeObjectURL(note.blobUrl);
        return;
      }
      prise += 1;
      state.note = note;
      state.voice = note === null ? 'refused' : state.offline ? 'queued' : 'recorded';
      render();
    });
  };

  /**
   * ═══ REDESIGN-R4 B31 — « EXPLIQUER AVEC VOTRE VOIX », A SHEET ═══
   *
   * The recorder lives in a sheet now, and the sheet has ONE promise: nothing
   * recorded in it is hers until « Garder cette note privée ». So opening it
   * keeps what she had (her earlier note stays alive, its bytes and its
   * replay URL untouched) and « Annuler » — or the scrim, Échap, the phone's
   * Back — gives exactly that back: the take, its state, its length and its
   * number (`prise`, which tells a changed note from the one her last order
   * was sent with). Every take the sheet made and she did not keep is
   * released on the spot (F-58: no replay URL outlives its use).
   */
  let voixAvant: { note: NoteEnregistree | null; voice: VoiceEtat; vSec: number; prise: number } | null = null;
  /** Bumped when the voice sheet is left without keeping: an answer from the
   *  recorder that started before that moment is dropped. */
  let voixGen = 0;
  /** The microphone is being asked for: no take exists yet, so nothing can
   *  be kept and a second ask would open a second microphone. */
  let micDemande = false;
  /** The microphone is recording right now (between its start and its stop). */
  let micOuvert = false;
  /** Release the take on screen unless it is the one she had before the
   *  sheet opened — that one is only released once she keeps another. */
  function lacherPrise(): void {
    if (state.note === null) return;
    if (voixAvant !== null && state.note === voixAvant.note) {
      state.note = null;
      return;
    }
    libererNote();
  }
  function annulerVoix(): void {
    if (voixAvant === null) return;
    voixGen += 1;
    if (ticker) clearInterval(ticker);
    ticker = null;
    if (micOuvert) {
      micOuvert = false;
      void enregistreur.arreter().then((n) => { if (n !== null) URL.revokeObjectURL(n.blobUrl); });
    }
    noteAudio?.pause();
    lacherPrise();
    state.note = voixAvant.note;
    state.voice = voixAvant.voice;
    state.vSec = voixAvant.vSec;
    prise = voixAvant.prise;
    voixAvant = null;
  }
  function garderVoix(): void {
    if (voixAvant === null || state.note === null || (state.voice !== 'recorded' && state.voice !== 'queued')) return;
    voixGen += 1;
    noteAudio?.pause();
    const ancienne = voixAvant.note;
    if (ancienne !== null && ancienne !== state.note) URL.revokeObjectURL(ancienne.blobUrl);
    voixAvant = null;
  }

  /**
   * THE PAYMENT ATTEMPT'S GENERATION (verifier BLOCKER 3).
   *
   * Cancelling has to cancel what is ALREADY IN FLIGHT, not just what is
   * scheduled. `clearT()` kills the pending timers, but a reservation request
   * already on the wire resolves later and would happily schedule the provider
   * simulation onto a buyer who left. Every `clearT()` bumps this counter; a
   * resolved `reserve` compares the generation it started in and does nothing if
   * it has moved. « Nous ne dirons jamais le contraire » has to survive her
   * pressing Retour.
   */
  let generation = 0;
  /** AUDIT-4 A-03 — has this visit shown her the page's price? A reload that
   *  resumes on C4–C6 has not, and the page may since have been re-read at a
   *  newer price, so the « price changed » note waits until C1 has been drawn.
   *  (The reload snapshot may carry no amount — reprise.ts — so the price she
   *  saw before the reload cannot be kept.) */
  let prixPageVu = true;

  /**
   * ═══ DIAPO-C1 — SP2.3 « Lazy slideshow + fallback: queued, cancellable, static fallback » ═══
   *
   * The C1 frame plays the product's captures one after another, gently, and
   * ONLY when it costs her nothing: two slides or more, motion not reduced,
   * the network not declared slow.
   *  · QUEUED — the next photo is fetched in the background AFTER the hero has
   *    painted and only when its turn comes: one image in flight, never the
   *    whole shelf at once, so a 1GB Android on 3G shows the product first and
   *    the rest as it can.
   *  · WITH A CLIP (DIAPO-VIDEO-1, founder 2026-09-17: « the slideshow will
   *    need to wait for a video to finish before moving to the next ») — the
   *    clip is the FIRST slide, as in the gallery, and its turn ends when IT
   *    ends: the loop comes off while the show is on, the photographs follow,
   *    then the clip again, waited for again.
   *  · CANCELLABLE — a tap on the frame ends the show for this visit and opens
   *    the gallery ON THE SLIDE SHE IS LOOKING AT; leaving C1 clears the timer
   *    (`clearT`, the same law every screen's timers obey); a hidden tab holds
   *    its place instead of advancing unseen.
   *  · STATIC FALLBACK — reduced motion, `saveData` / 2g, a queued photo that
   *    fails, or a runtime with no `Image`: the hero stays, exactly as before
   *    this slice — a clip loops on its own, as VIDEO-PARTOUT left it. Nothing
   *    on this road can blank the frame.
   * The pace is a safest default (journalled): four seconds — a market pace,
   * not a billboard's.
   */
  const DIAPO_INTERVALLE_MS = 4000;
  let diapoT: ReturnType<typeof setTimeout> | null = null;
  /** null = not decided yet · true = playing · false = cancelled / fell back, for this mount. */
  let diapoActif: boolean | null = null;
  /**
   * The generation of the ONE photo in flight (−1 = none): a turn that comes
   * mid-fetch — a timer armed by a re-render, or a clip ending — must not start
   * a second fetch (verifier) — but a fetch left behind by a jump (`clearT`
   * bumps the generation) belongs to a visit that ended and must not stall the
   * next one. `avancer` is the one place that reads it.
   */
  let diapoEnVol = -1;
  /**
   * DIAPO-VIDEO-1 (founder 2026-09-17: « make sure the slideshow will need to
   * wait for a video to finish before moving to the next ») — the show's slides
   * are the gallery's, in the gallery's order: the clip first when there is
   * one, then every photograph. `state.diapo` indexes this list, so the tap
   * opens the gallery on the very slide she is looking at.
   */
  const diapoSlides = (): ReturnType<typeof galerieSlides> => galerieSlides(m);
  /** The frame's clip element, when the frame holds one. */
  const clipDuCadre = (): HTMLVideoElement | null => container.querySelector<HTMLVideoElement>('video.cl-photo-img');
  /** The clip element whose `ended` the show is waiting for — one at a time, and only the live one. */
  let clipEcoute: HTMLVideoElement | null = null;
  function diapoPermis(): boolean {
    if (diapoActif !== null) return diapoActif;
    const reduit = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const conn =
      typeof navigator !== 'undefined'
        ? (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection
        : undefined;
    const lent = conn?.saveData === true || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g';
    diapoActif = diapoSlides().length > 1 && !reduit && !lent;
    return diapoActif;
  }
  function arreterDiapo(): void {
    diapoActif = false;
    if (diapoT !== null) clearTimeout(diapoT);
    diapoT = null;
    clipEcoute = null;
    // DIAPO-VIDEO-1 — the fallback is the clip as before this slice: looping
    // on its own. Ended under the show's watch, it is started again.
    const v = clipDuCadre();
    if (v !== null && !v.loop) {
      v.loop = true;
      if (v.ended) void v.play().catch(() => undefined);
    }
  }
  /** One photo, fetched by the browser's own image loader; a failure REJECTS (the fallback's cue). */
  function prechargerPhoto(src: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const Img = (globalThis as { Image?: new () => { onload: (() => void) | null; onerror: (() => void) | null; src: string } }).Image;
      // No message on either rejection: nobody reads it (the handler only
      // stops the show), and the buyer module's copy gate rightly treats any
      // sentence-shaped literal here as copy that belongs in the catalog.
      if (typeof Img !== 'function') {
        reject();
        return;
      }
      const i = new Img();
      i.onload = () => resolve();
      i.onerror = () => reject();
      i.src = src;
    });
  }
  /**
   * THE SWAP PATCHES THE FRAME IN PLACE — never `render()` (verifier, blocking).
   * A rebuild of `container.innerHTML` every four seconds would replay the
   * screen's entry motion on the whole page, reset an open sheet's scroll and
   * rebuild a playing voice note's face — the exact lie VOIX-ÉTAT-2 closed. So
   * only the ONE `<img>` changes: its `src`, its index, and its fade (the class
   * comes off and back on, with a style flush on that node alone, so the
   * animation replays on it and on nothing else). `state.diapo` still moves,
   * so a LATER real render (a toast, a chip) draws the same photo.
   */
  function peindreDiapo(): void {
    const el = container.querySelector<HTMLElement>('.cl-photo-img');
    const slide = diapoSlides()[state.diapo];
    if (el === null || slide === undefined) return;
    // DIAPO-VIDEO-1 — between a photograph and the clip the ELEMENT changes,
    // still in place: a fresh <video> autoplays on insertion (VIDEO-PARTOUT),
    // a fresh <img> fades in on its class. The screen around it is untouched.
    const tientLeClip = el.getAttribute('data-role') === 'video-hero';
    if (slide.kind === 'clip') {
      if (!tientLeClip) el.outerHTML = heroClip(slide.src, m.assetRefs[0] ?? '');
      return;
    }
    if (tientLeClip) {
      el.outerHTML = heroPhoto(slide.src, state.diapo, true);
      return;
    }
    const img = el as HTMLImageElement;
    img.setAttribute('data-diapo', String(state.diapo));
    img.classList.remove('cl-diapo');
    void img.offsetWidth;
    img.src = slide.src;
    img.classList.add('cl-diapo');
  }
  /** A turn comes: the timer fired, or the clip ended. */
  function tick(): void {
    diapoT = null;
    if (state.screen !== 'C1' || state.loading || state.galerie !== null || state.refus !== null || diapoActif !== true) return;
    // Unseen (a hidden tab) or under her protections sheet (a money moment
    // she is reading): hold the place, advance nothing.
    if (state.sheet || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
      diapoT = setTimeout(tick, DIAPO_INTERVALLE_MS);
      return;
    }
    avancer();
  }
  function avancer(): void {
    const slides = diapoSlides();
    const suivante = (state.diapo + 1) % slides.length;
    const cible = slides[suivante];
    if (cible === undefined) return;
    if (cible.kind === 'clip') {
      // The clip is not fetched through the photo loader: it played once
      // already, and a fresh element streams as it plays (VIDEO-PARTOUT).
      state.diapo = suivante;
      peindreDiapo();
      planifierDiapo();
      return;
    }
    // One photograph in flight per visit: the clip's end mid-fetch starts no second.
    if (diapoEnVol === generation) return;
    const gen = generation;
    diapoEnVol = gen;
    prechargerPhoto(cible.src).then(
      () => {
        if (diapoEnVol === gen) diapoEnVol = -1;
        // Landed on a screen she has left, or after a tap: the photo stays cached, the frame stays.
        if (gen !== generation || diapoActif !== true || state.screen !== 'C1' || state.galerie !== null) return;
        // DIAPO-VIDEO-1 — landed while a restarted clip plays (a real render
        // redrew the frame mid-fetch): the clip is never cut short. It is
        // listened to already (`armerDiapo`); its end asks again, from the cache.
        const v = clipDuCadre();
        if (v !== null && !v.ended) return;
        state.diapo = suivante;
        peindreDiapo();
        planifierDiapo();
      },
      () => {
        if (diapoEnVol === gen) diapoEnVol = -1;
        arreterDiapo();
      },
    );
  }
  /**
   * DIAPO-VIDEO-1 — on the clip the show waits for `ended`. The loop comes off
   * THIS element (a re-render makes a new one, which is followed in its turn);
   * `arreterDiapo` puts it back. Already over: the turn is now.
   */
  function attendreClip(v: HTMLVideoElement): void {
    v.loop = false;
    if (v.ended) {
      tick();
      return;
    }
    if (clipEcoute === v) return;
    clipEcoute = v;
    const gen = generation;
    v.addEventListener(
      'ended',
      () => {
        // A dead element — replaced by a re-render, or left behind by a jump — ends nothing.
        if (gen !== generation || clipEcoute !== v) return;
        clipEcoute = null;
        tick();
      },
      { once: true },
    );
  }
  function planifierDiapo(): void {
    if (diapoT !== null) return;
    if (diapoSlides()[state.diapo]?.kind === 'clip') {
      const v = clipDuCadre();
      if (v !== null) attendreClip(v);
      return;
    }
    diapoT = setTimeout(tick, DIAPO_INTERVALLE_MS);
  }
  /** After each render of C1: keep the show going, but only once the hero has painted. */
  function armerDiapo(): void {
    if (state.screen !== 'C1' || state.loading || state.galerie !== null || state.refus !== null) return;
    if (!diapoPermis()) return;
    // DIAPO-VIDEO-1 — on the clip there is no paint to wait for: its own
    // `ended` is the turn. A re-render made a FRESH element (restarted from
    // the top), so any turn still pending for the old one is dropped and the
    // new one is waited for — the show never moves on mid-clip.
    if (diapoSlides()[state.diapo]?.kind === 'clip') {
      if (diapoT !== null) clearTimeout(diapoT);
      diapoT = null;
      // Straight to the element, not through `planifierDiapo`: a photograph
      // may be in flight from the clip's first ending (verifier) — that
      // landing must find this clip listened to, and yield to it.
      const v = clipDuCadre();
      if (v !== null) attendreClip(v);
      return;
    }
    if (diapoT !== null) return;
    const img = container.querySelector<HTMLImageElement>('.cl-photo-img');
    if (img === null) return;
    if (img.complete) {
      planifierDiapo();
      return;
    }
    img.addEventListener(
      'load',
      () => {
        if (diapoActif === true && diapoT === null && state.screen === 'C1' && state.galerie === null) planifierDiapo();
      },
      { once: true },
    );
  }

  function clearT(): void {
    if (t1) clearTimeout(t1);
    if (t2) clearTimeout(t2);
    if (tSuivi) clearTimeout(tSuivi);
    if (tRendus) clearTimeout(tRendus);
    tRendus = null;
    if (ticker) clearInterval(ticker);
    // DIAPO-C1 — leaving a screen cancels what that screen started, the show included.
    if (diapoT !== null) clearTimeout(diapoT);
    diapoT = null;
    clipEcoute = null;
    t1 = t2 = tSuivi = null;
    suiviEnAttenteDeRetour = null;
    echecsSuivi = 0;
    // B43 — a read she asked for belongs to the generation that asked: its
    // answer will be dropped, so its waiting button must not outlive it.
    state.suiviEnLecture = false;
    ticker = null;
    generation += 1;
  }

  function prefill(screen: EcranLineaire): void {
    const idx = ECRANS.indexOf(screen);
    // GEO-ACHAT-2 — a confirmed pin is a real destination: fabricating a
    // demo zone/repère over it would put an invented quartier ON THE WIRE
    // (the contact is assembled from these fields at send). The prefill
    // exists for direct harness mounts, where no pin can exist.
    if (idx >= 1 && state.pin === null) {
      state.zone = state.zone || DEMO_ADRESSE.zone;
      // HER VOICE IS HER REPÈRE when she wrote none: the demo sentence must
      // not fill the gap, or « Face à la pharmacie du marché » rides her
      // order to the rider (found driving the B34 review, REDESIGN-R4).
      const voixGardee = state.voice === 'recorded' || state.voice === 'queued';
      if (!voixGardee) state.repere = state.repere || DEMO_ADRESSE.repere;
    }
    if (idx >= 2 && screen !== 'C3') state.delivery = state.delivery || 'today';
    if (idx >= 4) state.pay = state.pay || 'B';
  }

  function jump(screen: EcranLineaire, extra?: Partial<FlowState>): void {
    clearT();
    // LEAVING C3 STOPS HER NOTE (verifier, 2026-08-09). Nothing paused it, so
    // her own voice followed her onto C4 and C5 with no control anywhere on
    // screen to stop it — the same defect Séra already treats as a bug when the
    // rider accepts a course. The control is gone; the sound goes with it.
    noteAudio?.pause();
    // GEO-ACHAT-2 — a question she walked away from is a question answered
    // « non »: the candidate dies with the screen, and a carte face never
    // survives a navigation (the LISTE-VOIX consent lesson, on the map).
    pinCandidat = null;
    if (state.geo === 'carte') state.geo = 'repos';
    state.sheet = false;
    state.paying = 'idle';
    // Landing on a screen ends the refusal that was standing in front of it.
    state.refus = null;
    state.refusArticle = null;
    state.envoiCoupe = false;
    state.apresRenvoi = false;
    // Pixel order (§3): prefill FIRST, the explicit extra LAST — so a jump's
    // own resets (« Commander » → C3 vide · C4 → livraison non choisie) always
    // win over the prefill. Inverting this leaked the demo zone/repère into
    // the live buyer path (verifier finding, 2026-07-22).
    if (screen !== 'C5') state.totalChange = null;
    state.c3Manque = null;
    state.porteEnvoi = false;
    state.porteHorsPortee = false;
    prefill(screen);
    Object.assign(state, extra);
    state.screen = screen;
    render();
  }

  function toast(msg: string): void {
    const id = Date.now() + Math.random();
    state.toasts.push({ id, m: msg });
    annoncer(msg, 2800);
    render();
    setTimeout(() => {
      state.toasts = state.toasts.filter((t) => t.id !== id);
      render();
    }, 2800);
  }

  const recTime = (): string => `0:${String(state.vSec).padStart(2, '0')}`;
  const noteGardee = (): boolean => state.voice === 'recorded' || state.voice === 'queued';
  const telValide = (): boolean => (state.phone.match(/[0-9]/g) ?? []).length >= 8;
  // GEO-ACHAT-2 (founder, 2026-08-31): a CONFIRMED position makes the number
  // the only requirement — the quartier and the repère still help the rider
  // but gate nothing. Without a pin, the standing law is untouched: quartier
  // + number + (written repère or her voice).
  const canC3 = (): boolean =>
    telValide() &&
    (state.pin !== null ||
      (!!state.zone && (state.repere.trim().length > 0 || state.voice === 'recorded' || state.voice === 'queued')));
  /** The first field `canC3` still waits for, in the page's own order. */
  const manqueC3 = (): ManqueC3 | null =>
    state.pin === null && !state.zone
      ? 'quartier'
      : state.pin === null && state.repere.trim().length === 0 && state.voice !== 'recorded' && state.voice !== 'queued'
        ? 'repere'
        : !telValide() ? 'numero' : null;

  // REDESIGN-R4 B30/B31 — a position that lands while a sheet stands waits
  // under it as « searching »: the map face is a page of its own (with its
  // own quartier list), and it opens once the sheet is put away.
  const carteRetenue = (): boolean => state.geo === 'carte' && feuilleVisible();
  const c3State = (): Parameters<typeof renderC3>[0] => ({
    zone: state.zone, zoneFiltre: state.zoneFiltre, zoneEdition: state.zoneEdition,
    repere: state.repere, phone: state.phone,
    voice: state.voice, recTime: recTime(), geo: state.geo,
    // GEO-ACHAT-2 — the carte face's unconfirmed fix; the ONE place a
    // coordinate reaches a render, because the map must centre on it.
    carte: state.geo === 'carte' && pinCandidat !== null ? { lat: pinCandidat.lat, lng: pinCandidat.lng } : null,
    canContinue: canC3(),
    // A line about a field she has since given would be a false one.
    ...(state.c3Manque !== null && state.c3Manque === manqueC3() ? { manque: state.c3Manque } : {}),
    // REDESIGN-R4 B31 — while the voice sheet stands, the page keeps showing
    // what she had before opening it: nothing in the sheet is hers yet.
    ...(voixAvant !== null
      ? { voixPage: voixAvant.voice, recTimePage: `0:${String(voixAvant.vSec).padStart(2, '0')}` }
      : {}),
  });

  /** REDESIGN-R4 B43 — the article on her tracking, as this flow knows it: a
   *  re-entry's stub has no name, and then the card shows the reference alone.
   *  B55 — once a package's tracking has moved to an article she keeps, the
   *  card names THAT article (its name is all the package knows of it): the
   *  opened one may be the one she gave back. */
  function produitSuivi(): { nom: string; variante?: string; photo?: string } | undefined {
    const colis = init.suivi?.colis;
    if (colis !== undefined && state.orderId !== init.suivi?.orderId) {
      const suivi = colis.articles.find((a) => a.orderId === state.orderId);
      return suivi !== undefined && suivi.nom !== '' ? { nom: suivi.nom } : undefined;
    }
    if (m.productName === '') return undefined;
    const photo = m.assetRefs[0];
    return {
      nom: m.productName,
      ...(m.variant !== undefined ? { variante: m.variant } : {}),
      ...(photo !== undefined && photo !== '' ? { photo } : {}),
    };
  }

  function screenHtml(): string {
    // A NAMED REFUSAL OUTRANKS EVERY SCREEN. It is not an overlay and not a
    // toast: while it stands, there is no price, so no priced screen may draw.
    if (state.refus !== null) return renderRefus(state.refus, state.refusArticle ?? undefined, state.apresRenvoi);
    if (state.envoiCoupe) return renderEnvoiCoupe();
    const q = quoteOrNull();
    switch (state.screen) {
      case 'C1':
        if (init.panier !== undefined) return renderC1Panier({ shopName: m.shopName, articles: init.panier.articles });
        return renderC1(m, { epuise: state.stock === 'out', sansVoix: init.sansVoix ?? false, diapo: state.diapo });
      case 'C3':
        return renderC3(c3State());
      case 'C4':
        // Render-time fallbacks — the pixel's zoneUpper/repereRecap `||` pair,
        // so a direct C4 mount shows a coherent récap without touching state.
        // GEO-ACHAT-2 — on the pin road NOTHING is fabricated: an invented
        // « Gounghin » or demo repère would end up in the dispatch contact.
        return q === null ? renderRefus('') : renderC4(q, {
          zone: state.zone || (state.pin !== null ? '' : DEMO_ADRESSE.zone),
          // REDESIGN-R4 B34 — the demo address is the harness's direct-mount
          // fallback only. On the real road the review shows exactly what her
          // order carries (a reload keeps no voice note, so an empty repère
          // shows no row rather than an invented « Face à la pharmacie »), and
          // a buyer who gave her repère BY VOICE is shown her note.
          repereRecap: state.pin !== null || noteGardee() || reel ? state.repere.trim() : state.repere || DEMO_ADRESSE.repere,
          positionGps: state.pin !== null,
          noteVocale: noteGardee(),
          delivery: state.delivery,
          ligneUnique: state.serverQuote !== null,
          // LISTE-ADRESSE — the récap the friend never wrote is replaced by
          // the one true sentence; the fallbacks above become unreachable
          // fiction on this road and must never paint.
          ...(init.livraisonListe !== undefined ? { livreChez: init.livraisonListe.nom } : {}),
          ...(init.panier !== undefined
            ? { panier: { lignes: init.panier.lignes(), ...(init.panier.livraisons?.() !== undefined ? { livraisons: init.panier.livraisons()! } : {}) } }
            : {}),
          // AUDIT-4 A-03 — only the service's own price is compared, never a demo composition.
          ...(init.panier === undefined && prixPageVu && state.serverQuote !== null && state.serverQuote.produitFcfa !== m.priceFcfa
            ? { prixChange: { avant: m.priceFcfa, maintenant: state.serverQuote.produitFcfa } }
            : {}),
        });
      case 'C5':
        // ENVOIS-BORNES-1 — « Vérifier ma commande » after a reload sends her
        // kept payment with no price on the page: its « envoi » face, unpriced.
        if (q === null) return state.paying === 'submitting' && relance !== null ? renderEnvoiSansMontant() : renderRefus('');
        return renderC5(m, q, {
          delivery: state.delivery ?? 'today', pay: state.pay,
          paying: state.paying, bInel: state.bInel, bNonVerifie: state.bNonVerifie,
          ...(state.totalChange !== null ? { totalChange: state.totalChange } : {}),
          // REDESIGN-R4 B37 — the panier's articles and deliveries, read as C4 reads them.
          ...(init.panier !== undefined
            ? { panier: { lignes: init.panier.lignes(), ...(init.panier.livraisons?.() !== undefined ? { livraisons: init.panier.livraisons()! } : {}) } }
            : {}),
        });
      case 'C6':
        // SP3.3b2 — THE `?? 'B'` IS GONE. It invented a mode on any mount where
        // she had not chosen one, and then stated that mode's fee as a payment
        // the operator had confirmed. `state.pay === null` now yields no split,
        // and C6 renders the sentence without an amount rather than with a
        // guessed one.
        // MONTANT-COMMANDE-1 (F-54) — once the SERVER has named an order, the
        // amount C6 states is that order's own (`montants`, carried by every
        // order read), never the quote's split: the confirmed sentence is read
        // off the order the operator confirmed. `orderId` set with `montants`
        // still null is the resumed C6, which mounts in `attente` and prints no
        // amount until its re-ask answers. The quote's split remains only where
        // no server order exists — the demo road.
        // ENVOIS-BORNES-1 — her order after a reload needs no price: its own
        // amounts come with its first read.
        return q === null && state.orderId === null ? renderRefus('') : renderC6(m, {
          confirmState: state.confirmState,
          paid: state.orderId !== null
            ? (state.montants ?? undefined)
            : state.pay === null || q === null ? undefined : splitFor(q, state.delivery ?? 'today', state.pay),
          relance: state.relance,
          horsPortee: state.horsPortee,
          // SANDBOX-PAY-1 — the server's own order id, or nothing: the
          // offline/outbox states have no server order to name yet.
          commande: state.orderId ?? undefined,
          // LISTE-MERCI — the creator's prénom alone; the number stays in
          // state and never enters the DOM.
          merci: state.merci !== null ? { nom: state.merci.nom } : undefined,
          panier: init.panier !== undefined ? { articles: init.panier.payes(), colis: init.panier.colis?.() ?? [] } : undefined,
        });
      case 'C7': {
        if (reel) {
          /**
           * ═══ VRAI-SUIVI — THE REAL TIMELINE DERIVES FROM FACTS ═══
           *
           * The step is `etapeDeSuivi` over the marks the SERVER last reported
           * — never `state.step`, never a tap, never a clock. « Simuler » is
           * unrenderable on this branch (`reel: true` wins over the `demo`
           * default). « Je suis à la porte » needs a door handle (the door
           * charge rides it): a re-entry has one only when this phone kept
           * the order's holder (PORTE-APRES-RECHARGE-1).
           */
          return renderC7({
            step: etapeDeSuivi({ ...state.marques, livree: state.livree }),
            problem: state.problem,
            demo,
            reel: true,
            commande: state.orderId ?? undefined,
            // ═══ CODE-VISIBLE (founder 2026-08-13): « when i am on the suivi
            // screen i can not go back to the previous screen to see the code
            // to give the rider. » The arrivedAt gate is GONE — her own code
            // road stays open for the whole live delivery. The gate protected
            // nothing: the reveal authority is the REMISE ROUTE, which answers
            // by its own rules (and refuses before them), so pre-arrival C9
            // shows the honest waiting card — while the gate locked her out at
            // the door whenever the arrival fact lagged. Only `livree` still
            // closes the road: a delivered order has no code left to give.
            voirCode: !state.livree,
            porte: porteOuverte() || rienALaPorte(),
            relance: state.suiviRelance,
            horsPortee: state.suiviHorsPortee,
            codeALArrivee: state.codeALArrivee && state.marques.arrivedAt === undefined,
            terminee: (state.livree || state.remboursement?.etat === 'fait' || state.remboursement?.etat === 'rien') && !state.termineeVue,
            remboursement: state.remboursement ?? undefined,
            produit: produitSuivi(),
            marques: state.marques,
            luA: state.suiviLuA ?? undefined,
            lecture: state.suiviEnLecture,
            // B44 — the ORDER's own door figure while its door leg is owed; a
            // package's one payment is the service's to state at the door.
            reste: state.doorLeg === 'due' && init.suivi?.colis === undefined ? state.montants?.dueAtDelivery : undefined,
          });
        }
        return renderC7({
          step: state.step,
          problem: state.problem,
          demo,
          produit: produitSuivi(),
          reste: state.pay !== null && q !== null ? splitFor(q, state.delivery ?? 'today', state.pay)?.dueAtDelivery : undefined,
        });
      }
      case 'C8':
        // PAYER-TOUT-1 — a panier article's tracking has no quote, and needs
        // none: what she owes at this door is her ORDER's own amount, as the
        // server last carried it.
        return q === null && !porteOuverte() && !rienALaPorte() ? renderRefus('') : renderC8(m, q, {
          door: state.door,
          relance: state.relancePorte,
          envoi: state.porteEnvoi,
          horsPortee: state.porteHorsPortee,
          epuisee: state.porteEpuisee,
          pay: state.pay ?? 'B',
          reason: state.reason,
          // THE SERVER'S SPLIT for her chosen mode, or NO figure at all. Same
          // rule as C6's amount clause: `undefined` is a state with no amount,
          // never a state with a fallback one. Nothing is owed any more once
          // the server says her door payment is confirmed: she comes back to
          // this page from her code.
          duAlaPorte: state.doorLeg === 'paid'
            ? 0
            : state.pay !== null && q !== null
              ? splitFor(q, state.delivery ?? 'today', state.pay)?.dueAtDelivery
              : state.montants?.dueAtDelivery,
          // COLIS-FOURNISSEUR-1 — her package, and what she keeps of it.
          ...(init.suivi?.colis !== undefined
            ? { colis: { articles: init.suivi.colis.articles, rendus: state.rendus, indisponibles: state.indisponibles }, montantPorte: state.montantPorte ?? undefined }
            : {}),
        });
      case 'C10':
        // The end of the road. Everything it says is true of any finished
        // delivery, and a finished order must not depend on a read: the order
        // card is this phone's own memory (B55).
        return renderC10({ produit: produitSuivi(), commande: state.orderId ?? undefined });
      case 'C9': {
        // Only where the door step can open: C8 holds no state without one.
        // On a real order, only once Séra records the rider at her door: before
        // that there is nothing in her hands to report (« Signaler » on the
        // tracking stays for the road).
        const peutSignaler = (q !== null || porteOuverte() || rienALaPorte()) && (!reel || state.marques.arrivedAt !== undefined);
        if (reel) {
          /**
           * ═══ VRAI-SUIVI — THE REAL C9 SHOWS THE REMISE ROUTE'S CODE, OR
           *     WAITS HONESTLY. `CODE_REMISE` (the '734 921' demo constant) is
           *     UNREACHABLE from this branch: the renderer's real variant reads
           *     only `state.codeRemise`, which only the service can fill. ═══
           */
          return renderC9({
            revealed: state.codeRemise !== null,
            reel: true,
            ...(state.codeRemise !== null ? { code: state.codeRemise } : {}),
            arrivee: state.marques.arrivedAt !== undefined,
            relance: state.suiviRelance,
            lecture: state.suiviEnLecture,
            signaler: peutSignaler,
          });
        }
        return renderC9({ revealed: state.leg2 === 'confirmed', signaler: peutSignaler });
      }
    }
  }

  /**
   * WHICH TRUE SENTENCE THIS ANSWER GETS. The server's own name when it refused;
   * `unreachable` ONLY when nothing answered (that is the screen that says « Pas
   * de connexion », and it must not be shown to someone on full 4G);
   * `answer_unreadable` when a reply arrived that we could not read — an unnamed
   * 500, a proxy's HTML, amounts that fail the money shape-check. The latter is
   * not in the refusal table, so it renders the GENERIC card (« Nous ne pouvons
   * pas afficher le prix. »), which is the only thing true about it.
   */
  function nomDuRefus(r: { status: 'refused'; reason: string } | { status: 'unreachable' } | { status: 'unreadable' }): string {
    if (r.status === 'refused') return r.reason;
    return r.status === 'unreadable' ? 'answer_unreadable' : 'unreachable';
  }

  /**
   * ECRANS-CLIENTE-1 — the create answers that do NOT prove nothing was
   * charged. A cut or an unreadable body may follow a create that went
   * through. `leg_key_not_durable` and `provider_amount_divergence` are named
   * by the order AFTER it was saved (the charge may already be asked).
   * `not_found` and `unknown_order` on this road are the router failing to
   * read an order's answer, never a refusal before the charge (an unknown
   * quote is `quote_unknown`). `paiement_occupe` is a panier's payment still
   * finishing an attempt whose charge went out, or may have. Every other
   * name is refused before any money moves and keeps its own card.
   */
  const APRES_ENREGISTREMENT = new Set(['leg_key_not_durable', 'provider_amount_divergence', 'not_found', 'unknown_order', 'paiement_occupe']);
  function reponsePerdue(r: { status: 'refused'; reason: string } | { status: 'unreachable' } | { status: 'unreadable' }): boolean {
    return r.status !== 'refused' || APRES_ENREGISTREMENT.has(r.reason);
  }

  /**
   * ASK THE SERVER FOR THE PRICE — once, at the first moment the destination
   * exists. The skeleton stands while it waits; the answer decides the screen.
   * NOTHING here composes, guesses, or falls back to a local price: a refusal
   * and an unreachable service both land on the honest surface, because a price
   * we invented is worse than no price.
   */
  /**
   * ENVOIS-BORNES-1 — a resumed payment that had LEFT, whose price could not
   * be asked again (run out, out of reach): never a refusal card, whose ways
   * on lead to a new price, so to a second order beside the first. The page
   * says what it knows (her order may be on its way) and « Vérifier ma
   * commande » asks again.
   */
  function envoiSansPrix(reprendre: Reprise | undefined): boolean {
    if (reprendre?.envoi !== true) return false;
    repriseEnvoi = reprendre;
    chargeEnvoyee = true;
    state.envoiCoupe = true;
    render();
    return true;
  }

  /** RETOUR-ETAPES-1 — the price ask, then any Back she pressed while it was
   *  asked: walked once its answer has placed her screen (a toast drawn on
   *  the way is not her screen yet). */
  async function demanderLePrix(renouveler = false, auto = false, reprendre?: Reprise, porteDemandee = false): Promise<void> {
    try {
      await demanderLePrixSeul(renouveler, auto, reprendre, porteDemandee);
    } finally {
      retourApresPrix();
    }
  }

  /** PORTE-NON-VERIFIEE-1 — she asked about paying at the door, so her place
   *  is the answer: the choice, now hers to take, or the block that says why not. */
  function placerSurLaPorte(): void {
    container
      .querySelector<HTMLElement>('[data-action="choix-paiement"][data-mode="B"], [data-action="verifier-choix-porte"], [data-role="pay-inel"]')
      ?.focus();
  }

  async function demanderLePrixSeul(renouveler: boolean, auto: boolean, reprendre: Reprise | undefined, porteDemandee: boolean): Promise<void> {
    const ask = init.quoteSource;
    if (ask === undefined) return;
    // WHAT SHE HAD CHOSEN, so an automatic refresh does not quietly throw it
    // away (verifier ITEM 3): she tapped « Payer 12 500 FCFA », not « take me
    // back to the delivery screen and forget which button I pressed ».
    const modeAvant = state.pay;
    const totalAvant = state.serverQuote?.totalToday ?? null;
    state.refus = null;
    state.loading = true;
    attentePorte = porteDemandee;
    // SAY THAT IT IS HAPPENING. The skeleton alone reads as « still loading »;
    // this names the reason she was moved off the Payer button.
    if (auto) toast(MESSAGES.prixEnCoursDeMiseAJour);
    render();
    let fetched: QuoteFetch;
    try {
      fetched = await ask(state.zone ?? '', renouveler, porteDemandee);
    } catch {
      // ANY REJECTION, FROM ANY CAUSE, LANDS ON A SCREEN WITH AN ACTION
      // (verifier BLOCKER 4). Without this the throw escaped, `loading` stayed
      // true, and the buyer sat on the skeleton forever — no message, no back
      // button, no request ever sent. A frozen screen on the money path is the
      // worst answer available; the honest generic card is the least bad.
      state.loading = false;
      if (envoiSansPrix(reprendre)) return;
      if (!porteDemandee) state.refus = 'answer_unreadable';
      render();
      if (porteDemandee) placerSurLaPorte();
      return;
    }
    state.loading = false;
    if (fetched.status !== 'ready') {
      if (envoiSansPrix(reprendre)) return;
      // PORTE-NON-VERIFIEE-1 — no answer, or « too many requests », says
      // nothing about the price she already has: she keeps it, her choice too,
      // and the door is still unchecked. The same when the door comes back at
      // another price (her seller changed hers since): the one she was shown
      // still stands.
      if (
        porteDemandee &&
        (fetched.status !== 'refused' || fetched.reason === 'too_many_requests' || fetched.reason === 'amounts_disagree')
      ) {
        render();
        placerSurLaPorte();
        return;
      }
      state.refus = nomDuRefus(fetched);
      state.refusArticle = fetched.status === 'refused' ? (fetched.article ?? null) : null;
      render();
      return;
    }
    const memePrix = fetched.ids.fullQuoteId === state.live?.quoteId;
    if (!memePrix) {
      noteDeLaCommande = undefined;
      chargeEnvoyee = false;
    }
    state.serverQuote = fetched.quote;
    state.bInel = fetched.bIndisponible;
    state.bNonVerifie = fetched.bNonVerifie === true;
    state.live = {
      quoteId: fetched.ids.fullQuoteId,
      commandId: fetched.ids.commandId,
      expiry: fetched.expiry,
      reserve: fetched.reserve,
      commander: fetched.commander,
      etatCommande: fetched.etatCommande,
      payerALaPorte: fetched.payerALaPorte,
      remise: fetched.remise,
      titulairePorte: fetched.titulairePorte,
    };
    // PORTE-NON-VERIFIEE-1 — the very price she was looking at: the same
    // checkout goes on (a failed try's order behind it included), and only the
    // door's answer is new. Just answered, so alive (the clock rule below).
    if (porteDemandee && memePrix) {
      state.horlogeDouteuse = prixExpire(fetched.expiry, Date.now());
      jump('C5');
      placerSurLaPorte();
      return;
    }
    // A NEW PRICE IS A NEW CHECKOUT. The old order id belonged to the old
    // quote; carrying it forward would let « Vérifier à nouveau » poll an order
    // that no longer describes what she is about to pay.
    state.orderId = null;
    state.confirmeParServeur = false;
    // The same price is the same checkout: her next « Payer » replays her
    // latest try, never an older try's stored answer.
    state.essai = memePrix ? state.essai : 0;
    state.relance = false;
    state.horsPortee = false;
    state.doorLeg = null;
    state.montants = null;
    state.essaiPorte = 0;
    // …and the old order's delivery facts die with its id (VRAI-SUIVI).
    state.buyerRef = null;
    state.marques = {};
    state.livree = false;
    state.codeRemise = null;
    state.suiviRelance = false;
    state.suiviHorsPortee = false;
    state.suiviLuA = null;
    state.termineeVue = false;
    state.remboursement = null;
    // ═══ IS THIS PHONE'S CLOCK TRUSTWORTHY? (verifier BLOCKER 5) ═══
    // A quote the service JUST issued is alive by construction. If this device
    // reads it as already expired, the wrong clock is the phone's — so the local
    // expiry gate is not evidence about the price and must not be allowed to
    // refuse forever. An unparsable/absent expiry lands here too: « this phone
    // cannot tell » is the same situation.
    state.horlogeDouteuse = prixExpire(fetched.expiry, Date.now());
    // « THIS PRICE CAME FROM AN AUTOMATIC REFRESH », and nothing else.
    //
    // THE DEFECT THIS CLOSES (found while writing the round-5 spec): this line
    // read `= false` unconditionally, so the flag was cleared by the very
    // refresh that set it. The « one automatic refresh, then tell her » rule it
    // exists to enforce could therefore never fire — every Payer tap on a stale
    // price silently re-asked, forever, and `Ce prix a expiré` was unreachable.
    // That is exactly why the verifier's mutation of the `!state.prixRafraichi`
    // guard survived: the guard was already dead. A MANUAL ask (Continuer,
    // Réessayer, « Voir le prix à jour ») still clears it — she asked, so she
    // gets a fresh allowance.
    state.prixRafraichi = auto;

    if (auto || porteDemandee) {
      // TELL HER WHAT CHANGED, calmly, and only if something did.
      const total = fetched.quote.totalToday;
      const change = totalAvant !== null && totalAvant !== total;
      // A moved total is said in a line that stays on C5, old beside new; a
      // toast would be gone before she read it, and one more tap on the same
      // spot would pay it.
      if (auto && !change) toast(MESSAGES.prixRafraichiIdentique);
      // KEEP HER WHERE SHE WAS, WITH HER MODE — unless the new quote makes that
      // mode impossible, in which case the existing « Pas disponible » state on
      // C5 already speaks for itself and she chooses again. A new total is new
      // terms: she chooses again too, so her next tap is a choice made on it.
      const modeEncorePossible = modeAvant === 'A' || (modeAvant === 'B' && !fetched.bIndisponible);
      if (modeAvant !== null || porteDemandee) {
        jump('C5', { delivery: 'today', pay: modeEncorePossible && !change ? modeAvant : null, totalChange: change ? { avant: totalAvant, maintenant: total } : null });
        if (porteDemandee) placerSurLaPorte();
        return;
      }
    }
    // ═══ REPRISE-PWA — the refresh lands back on HER screen, not on ours ═══
    //
    // C4, C5 and C6 cannot render without the server's price, so the resume
    // came through this ask. The request key and command ids are deliberately
    // reload-stable (quote-port.ts), so on the real service this re-ask is
    // answered with the SAME quote and her own hold/order replay — the exact
    // reload road those storage slots were built for.
    if (reprendre !== undefined) {
      // Her C3 answers travel as jump EXTRAS so the demo prefill can never
      // dress a real journey (the 2026-07-22 leak class): extras win last.
      const extras = { zone: reprendre.zone, repere: reprendre.repere, phone: reprendre.phone };
      if (reprendre.ecran === 'C6' && reprendre.orderId !== null && reprendre.buyerRef !== null) {
        // The order is hers again — but its truth is the SERVER'S: C6 mounts
        // WAITING and the payment watch re-asks, so a payment that was in
        // flight resumes as « nous attendons », never as paid (the SP3.3c law,
        // kept across the reload). `essai` restored ⇒ a retry from here mints
        // a genuinely new command instead of replaying the old attempt.
        state.orderId = reprendre.orderId;
        state.buyerRef = reprendre.buyerRef;
        state.essai = reprendre.essai;
        jump('C6', { ...extras, confirmState: 'attente', delivery: reprendre.delivery ?? 'today', pay: reprendre.pay, step: 1 });
        suivreLePaiement(reprendre.orderId, generation, 0);
        return;
      }
      // R4-SUITE — her order was sent and no answer came before the page
      // went: the card the page itself showed, whose one button sends THAT
      // order again (the same price comes back for the same request key, the
      // same attempt gives the same command), never a new one in either mode.
      if (reprendre.ecran === 'C5' && reprendre.envoi === true && reprendre.pay !== null) {
        chargeEnvoyee = true;
        // The SAME attempt, or « Vérifier » would replay an older one (the
        // new price's reset above set it back to 0).
        state.essai = reprendre.essai;
        jump('C5', { ...extras, delivery: reprendre.delivery ?? 'today', pay: reprendre.pay, envoiCoupe: true });
        return;
      }
      // Mode B may have died with the re-asked quote — the same rule the
      // automatic refresh applies: an impossible mode is unchosen, never
      // silently swapped for another.
      const modePossible = reprendre.pay === 'A' || (reprendre.pay === 'B' && !fetched.bIndisponible);
      jump(reprendre.ecran === 'C5' ? 'C5' : 'C4', {
        ...extras,
        delivery: reprendre.delivery ?? 'today',
        pay: modePossible ? reprendre.pay : null,
      });
      return;
    }
    // ONE fee for this zone pair ⇒ nothing to choose ⇒ the C4 CTA is live on
    // arrival. `delivery` is set only so the selectors have a slot to read; both
    // slots carry the SAME server figure, so the choice cannot change a franc.
    jump('C4', { delivery: 'today' });
  }

  /**
   * ═══ SP3.3c — ASK THE SERVER WHETHER THE OPERATOR ANSWERED ═══
   *
   * ONE READ, then it schedules the next one from `SUIVI_PAIEMENT_MS` — or
   * stops and hands the buyer the button. Reads the order's OWN state and
   * nothing else; there is no clock in this function and no branch in which it
   * can decide, by itself, that a payment happened.
   *
   * A FAILED READ IS NOT A FAILED PAYMENT, and the code says so structurally:
   * `refused`, `unreachable` and `unreadable` all leave `confirmState`
   * UNTOUCHED and simply schedule the next read. Her order is exactly as alive
   * as it was a second ago — we merely did not learn anything. Turning a lost
   * poll into a visible failure would be this app inventing a payment outcome,
   * which is the whole class of bug this slice exists to remove.
   *
   * `gen` IS THE ATTEMPT'S GENERATION (the BLOCKER-3 device, reused): she may
   * tap « Suivre ma commande » or « Réessayer » while a read is on the wire, and
   * a read that resolves into a screen it no longer belongs to must write
   * nothing at all.
   */
  function suivreLePaiement(orderId: string, gen: number, etape: number): void {
    // ENVOIS-BORNES-1 — the live checkout's read, or, after a reload with no
    // price, the order-scoped read her payment's own token answers.
    const lire = lireCommande();
    if (lire === null) return;
    // VIE-PRIVEE-ACHETEUSE — her order read carries her own token; the create kept it.
    void lire(orderId, state.buyerRef ?? '').then((r) => {
      if (gen !== generation) return;
      // DID THE READ ARRIVE? That is ALL this records. It never becomes a
      // payment outcome — `confirmState` is untouched on every failure branch,
      // exactly as before. It exists so « Vérifier à nouveau » always answers
      // her instead of being a tap that changes nothing (verifier BLOCKER 2).
      state.horsPortee = r.status !== 'order';
      if (r.status === 'order') {
        const etat = etatDeC6(r.order.state);
        state.confirmState = etat;
        state.doorLeg = r.order.doorLeg ?? null;
        absorberMarques(r.order); // VRAI-SUIVI — every order read carries the marks
        // SETTLED, EITHER WAY ⇒ STOP ASKING. `confirmed` and `echec` are the two
        // states the server will not move off on its own, so a further read
        // could only ever return the same answer at her expense.
        if (etat !== 'attente') {
          state.relance = false;
          // LISTE-MERCI — the poll is the ordinary road to a confirmed sight.
          if (etat === 'confirmed') {
            state.confirmeParServeur = true;
            chargerMerci();
            libererNote(); // PRIVEE-APRES-CONFIRMATION — her note has ridden; nothing needs it now
            lierAuCompte();
          }
          render();
          return;
        }
      }
      const attente = SUIVI_PAIEMENT_MS[etape];
      if (attente === undefined) {
        // OUT OF SCHEDULED READS — not out of hope. The sentence on screen does
        // not change; she gains a way to ask again, one request at a time.
        state.relance = true;
        render();
        return;
      }
      render();
      tSuivi = setTimeout(() => suivreLePaiement(orderId, gen, etape + 1), attente);
    });
  }

  /**
   * ═══ SP4.2b — SHE PAYS FOR THE PRODUCT AT HER DOOR, AND THEN WAITS ═══
   *
   * §5.5: « product paid by MoMo AT THE DOOR BEFORE CUSTODY TRANSFER; not COD ».
   * §6.3: the drop code comes AFTER that payment is provider-confirmed.
   *
   * THE 2 600 ms `setTimeout` THAT USED TO STAND HERE IS GONE. It showed her
   * « Payez le reste » and then, two and a half seconds later, revealed her drop
   * code — with no charge sent, no operator asked and no confirmation received.
   * The same clock-instead-of-a-server defect SP3.3c removed from C6, one screen
   * later and with custody on it.
   *
   * WHAT HAPPENS NOW: the charge is requested, `door = 'accepted'` stands while
   * the operator is asked (that screen already says the right thing — « Le
   * livreur ne peut pas dire "payé" à votre place. Seul l'opérateur confirme. »),
   * and the ORDER is polled until its own `doorLeg` says `paid`. Only then does
   * `revelationPermise` let C9 exist.
   */
  function payerALaPorte(gen: number): void {
    const payer = porteHandle();
    const id = state.orderId;
    if (payer === null || id === null) return;
    state.door = 'accepted';
    state.relancePorte = false;
    state.porteEnvoi = true;
    state.porteHorsPortee = false;
    render();
    void payer(id, state.essaiPorte).then((r) => {
      if (gen !== generation) return;
      state.porteEnvoi = false;
      state.porteHorsPortee = r.status === 'unreachable';
      render();
      if (r.status === 'refused' && r.reason === 'rider_not_arrived') {
        retourAvantArrivee();
        return;
      }
      if (r.status === 'refused' && r.reason === 'course_refusee') {
        // REMBOURSEMENT-1 — Séra refused the parcel: there is nothing left to
        // pay at this door. Her tracking says what comes back (or that nothing does).
        jump('C7');
        demarrerSuivi();
        return;
      }
      if (r.status !== 'order') {
        // NO ANSWER IS NOT « NOT PAID ». Her request may have reached the
        // operator, or her door may already be paid: only her order can say,
        // so it is watched. A refusal by name is checked against her order
        // once before anything is said (see `suivreLaPorte`).
        suivreLaPorte(id, gen, 0, refusParNom(r));
        return;
      }
      // A 200 IS NOT A PAYMENT. The order comes back with the door leg still
      // `due` by the service's own design; the webhook is what moves it.
      state.doorLeg = r.order.doorLeg ?? null;
      suivreLaPorte(id, gen, 0);
    });
  }

  /**
   * A DOOR REQUEST THE SERVICE REFUSED BY NAME — the only answer after which
   * « pas abouti » may be said, and only once her order confirms the door is
   * still owed. Silence (her request timed out, the operator did not answer
   * the service in time — `timeout` —, no network, an unreadable answer),
   * « the door is not due » (it may be paid already) and « a payment is still
   * finishing » say nothing about her money: those are watched. The name is
   * kept: the failure card depends on it.
   */
  function refusParNom(r: { readonly status: string; readonly reason?: string }): string | null {
    return r.status === 'refused' && r.reason !== 'timeout' && r.reason !== 'door_leg_not_due' && r.reason !== 'paiement_occupe'
      ? (r.reason ?? '')
      : null;
  }

  /**
   * ═══ COLIS-FOURNISSEUR-1 — ONE PAYMENT AT THE DOOR FOR WHAT SHE KEEPS ═══
   *
   * The package's articles she keeps, paid in ONE collection (decision d). The
   * same honesty as the single door: a 200 is not a payment — the service
   * answers what the operator will ask her for, and the tracking then WATCHES
   * an article she keeps until its own door leg reads `paid`. When the
   * article she opened is one she gives back, the tracking moves to one she
   * keeps: that is where her code, the package's, will be.
   */
  /**
   * WHAT THE RIDER RECORDED, read off each article's own order: an article
   * he re-sealed for home carries its refund — she gave it back. Read on
   * arrival at the package's door and every few seconds while she stands
   * there (bounded, like every watch); leaving the screen ends it.
   */
  function lireLesRendus(gen: number, etape: number): void {
    const colis = init.suivi?.colis;
    const lire = lireCommande();
    if (colis === undefined || lire === null) return;
    void Promise.all(colis.articles.map((a) => lire(a.orderId, a.buyerRef).then((r) => ({ id: a.orderId, r }), () => ({ id: a.orderId, r: null })))).then((lus) => {
      if (gen !== generation || state.screen !== 'C8') return;
      const rendus = lus.filter((x) => x.r?.status === 'order' && x.r.order.remboursement !== undefined).map((x) => x.id);
      // The refund's own reason tells « the supplier had none » from « she gave it back ».
      const indisponibles = lus.filter((x) => x.r?.status === 'order' && x.r.order.remboursement?.motif === 'indisponible').map((x) => x.id);
      if (
        rendus.length !== state.rendus.length || rendus.some((id) => !state.rendus.includes(id)) ||
        indisponibles.length !== state.indisponibles.length || indisponibles.some((id) => !state.indisponibles.includes(id))
      ) {
        state.rendus = rendus;
        state.indisponibles = indisponibles;
        state.gardes = colis.articles.map((a) => a.orderId).filter((id) => !rendus.includes(id));
        render();
      }
      if (state.door === 'inspecting' && etape + 1 < RENDUS_LECTURES_MAX) {
        tRendus = setTimeout(() => lireLesRendus(gen, etape + 1), RENDUS_INTERVALLE_MS);
      }
    });
  }

  /**
   * PORTE-ARRIVEE-1 — the service refused the product leg because Séra
   * has not recorded the rider at THIS article's door (a package's articles
   * each hear the rider's arrival on their own). Nothing was asked of her
   * operator: back to her tracking, which says when the door opens. The
   * arrival mark this page held is set aside; the watch's next read puts back
   * exactly what the service holds.
   */
  function retourAvantArrivee(): void {
    const { arrivedAt: _plusUnFait, ...marques } = state.marques;
    jump('C7', { marques, codeALArrivee: true });
    demarrerSuivi();
  }

  /** « Je suis à la porte »: the door, and — for a package — what the rider recorded. */
  function allerALaPorte(): void {
    jump('C8', { door: 'inspecting', leg2: 'idle', reason: null });
    if (init.suivi?.colis !== undefined) lireLesRendus(generation, 0);
  }

  function payerLeColis(gen: number): void {
    const colis = init.suivi?.colis;
    const gardes = [...state.gardes];
    if (colis === undefined || gardes.length === 0) return;
    state.door = 'accepted';
    state.relancePorte = false;
    state.montantPorte = null;
    state.porteEnvoi = true;
    state.porteHorsPortee = false;
    render();
    void colis.payer(gardes, state.essaiPorte).then((r) => {
      if (gen !== generation) return;
      state.porteEnvoi = false;
      state.porteHorsPortee = r.status === 'unreachable';
      render();
      if (r.status === 'refused' && r.reason === 'rider_not_arrived') {
        retourAvantArrivee();
        return;
      }
      if (r.status === 'refused' && r.reason === 'course_refusee') {
        jump('C7');
        demarrerSuivi();
        return;
      }
      /** The tracking follows an article this payment is for — the one she opened when it is. */
      const suivre = (payes: readonly string[]): string => {
        const cible = state.orderId !== null && payes.includes(state.orderId) ? state.orderId : payes[0] ?? gardes[0]!;
        const article = colis.articles.find((a) => a.orderId === cible);
        if (article !== undefined && cible !== state.orderId) {
          state.orderId = article.orderId;
          state.buyerRef = article.buyerRef;
          state.codeRemise = null;
        }
        return cible;
      };
      if (r.status !== 'porte') {
        // The single door's law on the package road: silence is watched, a
        // refusal by name is checked against her order once.
        suivreLaPorte(suivre(gardes), gen, 0, refusParNom(r));
        return;
      }
      state.montantPorte = r.montant;
      // What the ONE payment is for, as the service says it (an article given
      // back since leaves it); the tracking follows one of those.
      const cible = suivre(r.articles.map((a) => a.orderId));
      state.doorLeg = r.articles.find((a) => a.orderId === cible)?.doorLeg ?? state.doorLeg;
      render();
      suivreLaPorte(cible, gen, 0);
    });
  }

  /**
   * WATCH THE DOOR LEG, on the same bounded schedule the checkout leg uses and
   * for the same reasons (Ten Laws #7 — her data, her battery, at her door).
   *
   * A FAILED READ IS NOT A FAILED PAYMENT: the loop keeps its state and simply
   * asks again. Running out of reads leaves her on the waiting screen with the
   * money owed and nothing claimed — never on a drop code, and never on
   * « pas abouti »: the operator's silence is not a refusal. She can ask again,
   * or retry the payment.
   *
   * `refusee` — the name the service refused her request by: the first read
   * that lands decides. Paid ⇒ her code; still owed ⇒ only now the failure
   * card, which offers no retry once every try is used.
   */
  function suivreLaPorte(orderId: string, gen: number, etape: number, refusee: string | null = null): void {
    const lire = lireCommande();
    if (lire === null) return;
    void lire(orderId, state.buyerRef ?? '').then((r) => {
      if (gen !== generation) return;
      // The tracking's rule at the door: a read that did not land says so.
      state.porteHorsPortee = r.status !== 'order';
      if (r.status === 'order') {
        state.doorLeg = r.order.doorLeg ?? null;
        absorberMarques(r.order); // VRAI-SUIVI — the door watch reads orders too
        if (state.remboursement !== null) {
          // REMBOURSEMENT-1 — the parcel was refused while she paid: no code
          // to open; her tracking's card carries what comes back.
          jump('C7');
          demarrerSuivi();
          return;
        }
        if (state.doorLeg === 'paid') {
          // PROVIDER-CONFIRMED. Only now, and §6.3 is satisfied. On the real
          // path C9 shows the REMISE ROUTE'S code (or its honest wait) — the
          // ask goes out AFTER the jump, so it lives in the NEW generation and
          // its answer is not discarded as a stale one.
          jump('C9', { leg2: 'confirmed', step: 6, door: 'inspecting' });
          if (state.marques.arrivedAt !== undefined) demanderLeCode();
          // ═══ THE WATCH FOLLOWS HER TO C9 — the voir-code fix (e6bcc54),
          // owed on this road too. `jump` killed the delivery watch; without
          // this restart the remise happens, the server records `livree`, and
          // her screen shows the code for ever — no C10, no close.
          demarrerSuivi();
          return;
        }
        if (refusee !== null) {
          // Refused by name, and her order says the door is still owed.
          state.door = 'echec';
          state.porteEpuisee = refusee === 'door_attempts_exhausted';
          render();
          return;
        }
      }
      const attente = SUIVI_PAIEMENT_MS[etape];
      if (attente === undefined) {
        // Out of scheduled reads. She stays where she is — owed, unconfirmed,
        // and told so — with « Vérifier à nouveau » and the retry under her thumb.
        state.relancePorte = true;
        render();
        return;
      }
      render();
      tSuivi = setTimeout(() => suivreLaPorte(orderId, gen, etape + 1, refusee), attente);
    });
  }

  /**
   * ═══ VRAI-SUIVI — THE DELIVERY'S FACTS, TAKEN FROM EVERY ORDER READ ═══
   *
   * The marks are REPLACED WHOLESALE with what the server just said — this
   * client holds no memory a fresh read cannot overrule, because the server is
   * the only party that ever recorded a fact. `livree` alone is a ratchet: a
   * remise that happened cannot un-happen, and a glitchy later read must not
   * resurrect a finished tracking.
   */
  function absorberMarques(order: ServerOrder): void {
    // MONTANT-COMMANDE-1 (F-54) — the order's own amounts ride every order read
    // the same way its marks do; C6's confirmed sentence is read off them.
    state.montants = { paidNow: order.amountPaidAtCheckout, dueAtDelivery: order.amountDueAtDelivery };
    state.marques = {
      ...(order.acceptedAt !== undefined ? { acceptedAt: order.acceptedAt } : {}),
      ...(order.readyAt !== undefined ? { readyAt: order.readyAt } : {}),
      ...(order.departedAt !== undefined ? { departedAt: order.departedAt } : {}),
      ...(order.arrivedAt !== undefined ? { arrivedAt: order.arrivedAt } : {}),
    };
    if (order.livree === true) state.livree = true;
    if (order.remboursement !== undefined) state.remboursement = order.remboursement;
  }

  /**
   * ═══ VRAI-SUIVI — ASK FOR HER CODE, ONCE THE ARRIVAL FACT EXISTS ═══
   *
   * Fired from exactly two places: a tracking read that just observed
   * `arrivedAt`, and the C9 entry/retry. Single-flight (`codeEnDemande`), and
   * idempotent once a code exists. A refusal is SILENT here on purpose: the
   * waiting card already says the true sentence, and the service's nameless
   * 404 carries nothing further to say.
   *
   * ENVOIS-BORNES-1 — HER CODE IS HER ORDER'S, NOT A SCREEN'S. The ask most
   * often starts on the tracking (the arrival read) and lands after she
   * tapped « Voir mon code »: that jump bumps the generation, and C9's own ask
   * is skipped as a second one. So a code for the SAME order is kept whatever
   * screen she is on. The redraw still obeys the generation guard (the
   * standing BLOCKER-3 device), except on C9, which is waiting for exactly
   * this answer.
   */
  let codeEnDemande = false;
  function demanderLeCode(): void {
    const id = state.orderId;
    const ref = state.buyerRef;
    const lire = lireRemise();
    if (id === null || ref === null || lire === null) return;
    if (codeEnDemande || state.codeRemise !== null) return;
    codeEnDemande = true;
    const gen = generation;
    void lire(id, ref).then((r) => {
      codeEnDemande = false;
      const memeCommande = state.orderId === id && state.buyerRef === ref;
      if (r.status === 'code' && memeCommande) state.codeRemise = r.code;
      // A stopped flow draws nothing (its page has moved on).
      if (!arrete && (gen === generation || (memeCommande && state.screen === 'C9'))) render();
    });
  }

  /**
   * ═══ VRAI-SUIVI — WATCH THE DELIVERY, on the SAME bounded ladder the
   *     payment watch uses, and for the same Ten-Laws-#7 reasons ═══
   *
   * One read, then the next from `SUIVI_PAIEMENT_MS` — or it stops and hands
   * her « Vérifier à nouveau ». It reads the order's OWN marks and nothing
   * else: there is no clock here and no branch that can advance a step by
   * itself. A FAILED READ IS NOT A FAILED DELIVERY — `suiviHorsPortee` adds a
   * fact about the network and removes none about the parcel. The ladder ends
   * for good at `livree`: a finished order costs her no further data.
   */
  function suivreLaLivraison(orderId: string, gen: number, etape: number): void {
    const lire = lireCommande();
    if (lire === null) return;
    void lire(orderId, state.buyerRef ?? '').then((r) => {
      if (gen !== generation) return;
      state.suiviEnLecture = false;
      state.suiviHorsPortee = r.status !== 'order';
      if (r.status === 'order') {
        state.suiviLuA = Date.now();
        absorberMarques(r.order);
        state.doorLeg = r.order.doorLeg ?? null;
        // THE ARRIVAL FACT LANDED ⇒ her code exists on the service. Fetch it
        // now, so « Voir mon code » opens on the figure and not on a spinner.
        if (state.marques.arrivedAt !== undefined && state.codeRemise === null) demanderLeCode();
        if (state.remboursement !== null) {
          // ═══ REMBOURSEMENT-1 — THE DELIVERY ENDED IN A REFUND ═══
          //
          // Her screen is C7's refund card, wherever the watch found her: C9's
          // code has nothing left to open. A CONFIRMED refund ends the watch as
          // `livree` does — nothing further can change, so no further read.
          state.suiviRelance = false;
          if (state.screen !== 'C7') {
            jump('C7');
            demarrerSuivi();
            return;
          }
          if (state.remboursement.etat === 'fait') {
            render();
            return;
          }
        }
        if (state.livree) {
          // ═══ THE DELIVERY IS PROVEN ⇒ THE SCREEN ENDS (founder 2026-08-12) ══
          //
          // It used to stay on C7 — a six-step timeline with a « C'est terminé »
          // button bolted on — so a finished order still read as one being
          // waited for. `jump` bumps the generation, which also stops this watch
          // for good: a finished order costs her no further read.
          state.suiviRelance = false;
          jump('C10');
          return;
        }
        // A read that ANSWERED clears the run: the ladder holds for as long as
        // the service is actually talking to her.
        echecsSuivi = 0;
      } else {
        /**
         * ═══ THE WATCH HOLDS ONLY WHILE IT CAN SUCCEED (verifier BLOCKER) ═══
         *
         * SUIVI-VIVANT made the ladder infinite and, in the same stroke, deleted
         * the only `suiviRelance = true` — so « Vérifier à nouveau » could no
         * longer render and C7's other controls are all gated on facts a failing
         * read never delivers. Two states were therefore reachable and
         * INESCAPABLE: an order the service will never answer for (a purged id,
         * a record written against another base) and a link that keeps refusing.
         * The screen froze with no control on it while her phone spent a request
         * every twenty seconds on paid data — the founder's original bug in a
         * worse dress, and caused by its fix.
         *
         * So the hold is CONDITIONAL on the reads landing. A run of refusals
         * stops the automatic ladder and hands her back the one honest control:
         * asking again, one request, on her choice. That is Ten-Laws #7 read
         * correctly — a failed read is still not a failed delivery, so the
         * timeline keeps every proven step and `suiviHorsPortee` says only that
         * the network is missing.
         */
        echecsSuivi += 1;
        if (echecsSuivi >= SUIVI_ECHECS_AVANT_PAUSE) {
          state.suiviRelance = true;
          render();
          return;
        }
      }
      // NO LONGER RUNS OUT (founder 2026-08-12). The ladder ramps and then holds,
      // so the timeline keeps following the parcel instead of freezing 35 s in
      // and making every later movement something she has to ask for.
      render();
      if (cacheeMaintenant()) {
        // Hidden page ⇒ no timer at all. `reprendreSuivi` takes one read the
        // moment she returns, so nothing is missed and nothing is spent.
        suiviEnAttenteDeRetour = etape;
        return;
      }
      tSuivi = setTimeout(() => suivreLaLivraison(orderId, gen, etape + 1), attenteLivraison(etape));
    });
  }

  /** Start (or restart) the tracking watch — every road INTO C7 calls this,
   *  after its `jump` has already bumped the generation. */
  function demarrerSuivi(): void {
    const id = state.orderId;
    if (!reel || id === null || state.livree || state.remboursement?.etat === 'fait') return;
    state.suiviRelance = false;
    suiviEnAttenteDeRetour = null;
    echecsSuivi = 0;
    suivreLaLivraison(id, generation, 0);
  }

  /**
   * Is the page hidden right now? Guarded rather than assumed: this module runs
   * under a test DOM and inside a service-worker-less shell where `document`
   * may not carry `visibilityState`, and a wrong answer here would either
   * park a watch that never resumes or poll a pocket forever.
   */
  function cacheeMaintenant(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
  }

  /**
   * SHE CAME BACK — take one read immediately, then resume the ladder where it
   * parked. Immediately, because the whole point of sleeping in her pocket is
   * that the screen is CURRENT the instant she looks at it; waiting out a rung
   * first would show her a stale step and prove the sleep was a downgrade.
   */
  function reprendreSuivi(): void {
    if (suiviEnAttenteDeRetour === null || cacheeMaintenant()) return;
    const id = state.orderId;
    const etape = suiviEnAttenteDeRetour;
    suiviEnAttenteDeRetour = null;
    if (!reel || id === null || state.livree || state.remboursement?.etat === 'fait') return;
    suivreLaLivraison(id, generation, etape + 1);
  }

  const ecouteVisibilite =
    typeof document !== 'undefined' && typeof document.addEventListener === 'function';
  if (ecouteVisibilite) document.addEventListener('visibilitychange', reprendreSuivi);

  /**
   * STOP THIS INSTANCE FOR GOOD. Bumps the generation first, so any read
   * already on the wire is discarded when it lands rather than rendering into a
   * detached container; then kills every timer and takes the listener off
   * `document`. Idempotent — calling it twice is a no-op, which matters because
   * the caller cannot always know whether a mount happened.
   */
  function arreter(): void {
    arrete = true;
    generation += 1;
    clearT();
    if (ecouteVisibilite && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', reprendreSuivi);
    }
    // RETOUR-ETAPES-1 — her steps stay in the browser: the next mount reads them back.
    if (histoireEtapes) {
      window.removeEventListener('popstate', surRetourEtape);
      window.removeEventListener('click', surTouche, true);
      window.removeEventListener('keydown', surTouche, true);
    }
  }

  /**
   * CREATE THE ORDER, THEN WATCH IT. The « ENVOI SÉCURISÉ » screen stands while
   * the order request is on the wire; C6 mounts on the state the SERVICE
   * returned, which today is `payment_pending` and therefore « Nous attendons
   * l'opérateur. » — never a confirmation, because a created order is not a
   * paid one.
   */
  /** BC-1b — the dispatch contact, from C3's own answers: her number, her
   *  quartier, and the repère (possibly '' when she chose the voice note or
   *  the pin — the service accepts an empty repère). GEO-ACHAT-2: a confirmed
   *  pin stands in for the quartier, so the contact rides with quartier ''
   *  on the phone-only road — the service holds the same law at its door.
   *  Assembled at SEND, so a corrected number on a retry travels corrected. */
  function contactLivraison(): { phone: string; quartier: string; repere: string; audioB64?: string; pin?: { lat: number; lng: number; accuracy?: number } } | undefined {
    const phone = state.phone.trim();
    const quartier = state.zone ?? '';
    if (phone === '' || (quartier === '' && state.pin === null)) return undefined;
    const repere = state.repere.trim().slice(0, 200);
    return {
      phone: phone.slice(0, 32),
      quartier: quartier.slice(0, 120),
      repere,
      // REPERE-AUDIO-REEL — her recorded note rides the create beside the
      // text, assembled at SEND like everything else here.
      ...(state.note !== null ? { audioB64: state.note.audioB64 } : {}),
      // GEO-ACHAT-1 — her pin rides the same way: present only while the
      // « Position ajoutée » face stands, gone the moment she retires it.
      ...(state.pin !== null ? { pin: state.pin } : {}),
    };
  }

  /**
   * NEVER A SECOND ORDER WHILE THE FIRST MAY STILL BE PAID. A new price (so a
   * new order) only when no charge was sent on this one, or her order reads
   * failed now. Any other answer — waiting, paid, no answer, an order whose
   * answer never reached this phone — keeps her order: the same price, the
   * same order, the note it already holds. A price that ran out is no
   * exception.
   */
  async function nouvelleCommandePermise(): Promise<boolean> {
    if (!chargeEnvoyee) return true;
    const lire = lireCommande();
    if (lire === null || state.orderId === null || state.buyerRef === null) return false;
    const lu = await lire(state.orderId, state.buyerRef).catch(() => null);
    return lu?.status === 'order' && lu.order.state === 'payment_failed';
  }

  /**
   * A price that ran out: a fresh price is a new order, so it is asked for
   * only when `nouvelleCommandePermise` allows it. Otherwise she lands on the
   * cut-off card, whose « Vérifier » replays the same command on the same
   * price — the order already sent is the only one.
   */
  function prixNeufSiPermis(auto: boolean): void {
    if (!chargeEnvoyee) {
      void demanderLePrix(true, auto);
      return;
    }
    const gen = generation;
    void nouvelleCommandePermise().then((oui) => {
      if (gen !== generation) return;
      if (oui) {
        void demanderLePrix(true, auto);
        return;
      }
      state.refus = null;
      state.refusArticle = null;
      state.envoiCoupe = true;
      render();
    });
  }

  /**
   * ENVOIS-BORNES-1 — HER ORDER FAILED, AND THE PAGE WAS RELOADED SINCE: her
   * payment choice needs a price, and the one her order was made on may have
   * run out. A FRESH price (new keys, so never the failed attempt's stored
   * answer), landing on her payment choice in her mode where it still exists.
   * Her order reads failed, so a new order is allowed (`nouvelleCommandePermise`).
   */
  function prixApresEchec(): void {
    chargeEnvoyee = false;
    void demanderLePrix(true, false, {
      lien: init.reprise?.lien ?? '',
      ecran: 'C5',
      zone: state.zone,
      repere: state.repere,
      phone: state.phone,
      delivery: state.delivery,
      pay: state.pay,
      orderId: null,
      buyerRef: null,
      essai: 0,
    });
  }

  function passerLaCommande(mode: ModePaiement, gen: number, renvoi = false): void {
    const live = state.live;
    // ENVOIS-BORNES-1 — after a reload with no price on the page, her payment
    // as the page kept it: « Vérifier ma commande » sends the very command it
    // sent last, a retry a new attempt on the same order.
    const gardee = relance;
    const envoyer: (() => Promise<OrderFetch>) | null =
      live !== null
        ? () => live.commander(mode, state.essai, contactLivraison())
        : gardee === null
          ? null
          : renvoi
            ? () => gardee.renvoyer(contactLivraison())
            : () => gardee.commander(mode, state.essai, contactLivraison());
    if (envoyer === null) return;
    const titulairePorte = live !== null ? live.titulairePorte : gardee?.titulairePorte;
    // « Envoi » until the service answers: there is no request at her
    // operator to tell her about before the order exists (C6 says it then).
    state.paying = 'submitting';
    // ENVOIS-BORNES-1 — « sent » is true BEFORE the screen that says so is
    // drawn: drawing it writes the reload note, and a tab the phone stops
    // while her order is on its way runs no more code to write it.
    noteDeLaCommande = priseActuelle();
    chargeEnvoyee = true;
    render();
    void envoyer().then((r) => {
      if (gen !== generation) return;
      if (r.status !== 'order') {
        state.paying = 'idle';
        // The answer was lost, or names a fault after the order was saved:
        // the charge may be in motion, so she waits on the same attempt.
        if (reponsePerdue(r)) {
          state.envoiCoupe = true;
          render();
          return;
        }
        // The service refused to create the order BY NAME, before any charge
        // (an expired hold, a hold someone else has, a dead quote). Its own
        // name reaches the honest refusal surface, exactly as a refused
        // reserve does. NOTHING was charged.
        chargeEnvoyee = false;
        state.refus = nomDuRefus(r);
        state.refusArticle = r.status === 'refused' ? (r.article ?? null) : null;
        render();
        return;
      }
      state.orderId = r.order.orderId;
      state.doorLeg = r.order.doorLeg ?? null;
      absorberMarques(r.order);
      /**
       * ═══ VRAI-SUIVI — THE ORDER FOLLOWS HER PHONE HOME ═══
       *
       * The CREATE (and only the create — the service's design) carries her
       * bearer ref. It is kept, and the {orderId, buyerRef, at} record lands
       * in localStorage so « Ma commande » can reopen this tracking after the
       * tab dies — beside every other order this phone keeps
       * (COMMANDES-GARDEES-1). Best-effort: a dead storage costs the
       * shortcut, never the order.
       */
      if (r.order.buyerRef !== undefined) {
        state.buyerRef = r.order.buyerRef;
        garderCommande(
          { orderId: r.order.orderId, buyerRef: r.order.buyerRef, at: new Date().toISOString() },
          localStorageOrUndefined(),
        );
        // PORTE-APRES-RECHARGE-1 — a door order keeps its holder in its own
        // store, so the tracking she reopens after the tab died can still pay
        // at her door, whatever she orders next on this phone.
        if (mode === 'B' && titulairePorte !== undefined) {
          garderPorte(r.order.orderId, titulairePorte, localStorageOrUndefined());
        }
        // PORTE-AUTRE-TELEPHONE-1 — a door order's key goes to her account with it.
        init.rattacher?.({
          orderId: r.order.orderId,
          buyerRef: r.order.buyerRef,
          ...(mode === 'B' && titulairePorte !== undefined ? { porte: titulairePorte } : {}),
        });
      }
      const etat = etatDeC6(r.order.state);
      // PRIVEE-APRES-CONFIRMATION — the server's word is recorded BEFORE the
      // jump renders, so the snapshot that render writes already carries it
      // (a create that answers already-confirmed is the replay / double-tap road).
      if (etat === 'confirmed') state.confirmeParServeur = true;
      jump('C6', { confirmState: etat, step: 1, orderId: r.order.orderId, relance: false, horsPortee: false });
      // REPERE-AUDIO-REEL — a LOST note gets its sentence, spoken once, calm:
      // her order is untouched and her written repère travelled. Silence here
      // was the diagnostic hole the founder hit — a note could die on the
      // media hop with nothing anywhere saying so.
      if (r.order.noteVocale === 'perdue') {
        toast(t('cl.flow.note_perdue'));
      }
      // `jump` cleared the timers and bumped the generation — so the watch must
      // start from the NEW one, or its first read would discard itself.
      if (etat === 'attente') suivreLePaiement(r.order.orderId, generation, 0);
      // LISTE-MERCI — a create that answered ALREADY-CONFIRMED (the replay /
      // double-tap road) is a confirmed sight too.
      if (etat === 'confirmed') {
        chargerMerci();
        libererNote(); // PRIVEE-APRES-CONFIRMATION — same moment, this road
        lierAuCompte();
      }
    });
  }

  /**
   * LISTE-MERCI — ask ONCE, on the first confirmed sight, for the creator's
   * notify facts. Total by construction: `indisponible` (which is also every
   * network failure, the port's law) simply never renders the block — the
   * confirmation screen must not grow an error wall about a gift affordance.
   * The generation is deliberately NOT consulted: the answer mutates no
   * money state, and a purchaser who navigated away and back still deserves
   * the block on the confirmed screen she returns to. What IS consulted is
   * the container's own liveness (verifier MINOR 2): an answer landing after
   * teardown renders nothing — the instance's standing law that no read may
   * land in a detached container.
   */
  /** MES-COMMANDES-PAYEES — the service said her money moved: the order owed to her account joins it now. */
  function lierAuCompte(): void {
    if (state.orderId !== null && state.buyerRef !== null) init.rattacher?.({ orderId: state.orderId, buyerRef: state.buyerRef, payee: true });
  }

  function chargerMerci(): void {
    const source = init.merci;
    if (source === undefined || state.merciDemande) return;
    if (state.orderId === null || state.buyerRef === null) return;
    state.merciDemande = true;
    void source.charger(state.orderId, state.buyerRef).then((r) => {
      if (r.status !== 'merci' || !container.isConnected) return;
      state.merci = { nom: r.nom, telephone: r.telephone };
      render();
    });
  }

  /**
   * REPRISE-PWA — write the journey where a refresh will look for it. Called
   * from `render()` (the one choke point every state change crosses) and from
   * every field commit, so the snapshot is never older than the screen. C1 and
   * C10 CLEAR the slot instead of writing: the start and the end of a journey
   * are not places a refresh should resurrect. What is written — and what may
   * never be — is the codec's law (reprise.ts): no code, no server truth, no
   * amount.
   */
  /** ENVOIS-BORNES-1 — the panier and a product page each keep their note in their own slot. */
  const cleReprise = init.reprise?.envoiSeulement === true ? REPRISE_PANIER_CLE : REPRISE_CLE;

  function noterReprise(): void {
    const rep = init.reprise;
    if (rep === undefined) return;
    if (rep.envoiSeulement === true) {
      // ENVOIS-BORNES-1 — THE PANIER KEEPS ONE THING: her payment left this
      // page and is not settled (sent and unanswered, or answered and still
      // waiting for the operator). A reload then lands on « Vérifier ma
      // commande », which sends THAT payment again — the same command, so the
      // service answers the payment it already has — never a fresh « Payer »,
      // where the other mode would be a second payment. Anything else clears
      // the slot, and only when the slot is this panier's. On C5 this is the
      // single article's own rule: her first payment on its way (no order
      // yet), or her RETRY on its way or cut (an order exists, and the attempt
      // she just sent is the one to send again).
      const enCours =
        chargeEnvoyee &&
        (state.screen === 'C5'
          ? state.orderId === null || state.paying !== 'idle' || state.envoiCoupe
          : state.screen === 'C6' && state.confirmState === 'attente');
      if (enCours) {
        garderReprise(
          {
            lien: rep.lien,
            ecran: 'C5',
            zone: state.zone,
            repere: state.repere,
            phone: state.phone,
            delivery: state.delivery,
            pay: state.pay,
            orderId: null,
            buyerRef: null,
            essai: state.essai,
            envoi: true,
          },
          rep.storage,
          cleReprise,
        );
      } else if (lireReprise(rep.storage, rep.lien, cleReprise) !== undefined) {
        oublierReprise(rep.storage, cleReprise);
      }
      return;
    }
    if (state.screen === 'C1' || state.screen === 'C10') {
      oublierReprise(rep.storage, cleReprise);
      return;
    }
    // PRIVEE-APRES-CONFIRMATION (AUDIT-SHOP-2 F-58) — once the operator has
    // CONFIRMED, the order holds her contact and no retry can ever need it
    // again, so the snapshot stops carrying her number and her repère for the
    // rest of the delivery (a whole day, on a shared phone). Before that
    // moment they stay: a retry after `payment_failed` assembles the contact
    // again from what she typed, and a refresh on C6-attente must keep it —
    // including the resumed C6 whose re-ask stands refused, where `confirmState`
    // is still the mount default and only the server's own word may decide.
    const confirmee = state.orderId !== null && state.confirmeParServeur;
    garderReprise(
      {
        lien: rep.lien,
        ecran: state.screen,
        zone: state.zone,
        repere: confirmee ? '' : state.repere,
        phone: confirmee ? '' : state.phone,
        delivery: state.delivery,
        pay: state.pay,
        orderId: state.orderId,
        buyerRef: state.buyerRef,
        essai: state.essai,
        // Her first order on its way (no order known yet), or — ENVOIS-BORNES-1 —
        // her RETRY on its way or cut: an order exists, and the attempt she just
        // sent is the one « Vérifier ma commande » must send again.
        envoi: state.screen === 'C5' && chargeEnvoyee && (state.orderId === null || state.paying !== 'idle' || state.envoiCoupe),
      },
      rep.storage,
      cleReprise,
    );
  }

  /**
   * ═══ RETOUR-ETAPES-1 — THE PHONE'S BACK IS EACH STEP'S OWN « RETOUR » ═══
   *
   * Her order's steps change in place on one address, so the phone's Back
   * used to leave the page from any of them: out to the shop, or closed when
   * she came from a WhatsApp link. Each step now stands on its own history
   * step (same address), and Back does exactly what the screen's « Retour »
   * does: the payment choice goes back to her delivery, her delivery to her
   * address, her address to the product; a refusal to her address; her door
   * and her code to her tracking; the map's question means « Ce n'est pas
   * là ». Where the screen shows no « Retour » (her payment on its way,
   * « Vérifier ma commande »), Back does nothing, so she can never start a
   * second payment beside the first; a Back pressed while her price is asked
   * is kept, and walked once her screen is drawn.
   *
   * ONE BROWSER RULE SHAPES THIS. Chrome skips, on Back, every history step a
   * page added without her touching it since her last Back, and Back then
   * leaves the page at once. So a step is added only after a touch of hers
   * (a step owed while she had not touched the page waits for her next
   * touch), and never added back from a Back. Steps are counted from the
   * page's own entry, marked 0; a reload keeps them and the count is read back.
   */
  const histoireEtapes =
    typeof window !== 'undefined' &&
    typeof window.history?.pushState === 'function' &&
    typeof window.history.replaceState === 'function' &&
    typeof window.history.go === 'function';
  const etapeDe = (etat: unknown): number | null => {
    const k = etat !== null && typeof etat === 'object' ? (etat as { etapeCliente?: unknown }).etapeCliente : undefined;
    return typeof k === 'number' && Number.isInteger(k) && k >= 0 ? k : null;
  };
  /** How many of her steps stand above the page's own entry where the browser is now. */
  let pasHistoire = histoireEtapes ? (etapeDe(window.history.state) ?? 0) : 0;
  /** She touched the page since the last Back or Forward. */
  let toucheeDepuisRetour = false;
  /** The mount's first paint shows the product before a reload's own screen
   *  comes back: the steps are left alone until the mount has settled. */
  let montageFini = false;
  const carteOuverte = (): boolean =>
    state.screen === 'C3' && state.refus === null && !state.loading && state.geo === 'carte' && pinCandidat !== null && !carteRetenue();
  /** How many Back steps her screen stands above the product or her tracking; null while her price is asked. */
  function profondeurVoulue(): number | null {
    if (state.loading) return null;
    // LISTE-ADRESSE — with a stored address the step behind the price is the product.
    const adresse = init.livraisonListe !== undefined ? 0 : 1;
    if (state.refus !== null) return adresse + 1;
    switch (state.screen) {
      case 'C3': return carteOuverte() ? 2 : 1;
      case 'C4': return adresse + 1;
      case 'C5': return adresse + 2;
      case 'C8':
      case 'C9': return 1;
      // The product, and her order once sent (C6, C7): Back leaves, as before.
      default: return 0;
    }
  }
  type Retour = 'retour-c1' | 'retour-c3' | 'retour-c4' | 'retour-c7' | 'geo-carte-annuler';
  /** The « Retour » her screen shows now, or null where it shows none. */
  function retourAffiche(): Retour | null {
    if (state.loading) return null;
    if (state.refus !== null) return 'retour-c3';
    if (state.envoiCoupe) return null;
    switch (state.screen) {
      case 'C3': return carteOuverte() ? 'geo-carte-annuler' : 'retour-c1';
      case 'C4': return 'retour-c3';
      case 'C5': return state.paying === 'idle' ? 'retour-c4' : null;
      case 'C8':
      case 'C9': return 'retour-c7';
      default: return null;
    }
  }
  /** A Back pressed while her price was asked: walked once her screen is drawn. */
  let retourDiffere = false;
  /** Her price's answer has placed her screen: the Back she pressed meanwhile is walked now. */
  function retourApresPrix(): void {
    if (!retourDiffere || arrete || !container.isConnected || profondeurVoulue() === null) return;
    retourDiffere = false;
    marcherVers(pasHistoire);
    alignerHistoire();
  }
  /** Step her screens back until they stand where the browser stands (step k). */
  function marcherVers(k: number): void {
    // One Back is one « Retour »; a Back that jumped several steps (the
    // browser's long-press list) is as many, each on its own screen.
    for (let garde = 0; garde < 4; garde += 1) {
      const voulue = profondeurVoulue();
      const retour = retourAffiche();
      if (voulue === null || voulue <= k || retour === null) break;
      revenir(retour);
    }
  }
  /** Bring the browser's steps to her screen: take back the ones she left, add the ones she reached. */
  function alignerHistoire(): void {
    if (!histoireEtapes || !montageFini) return;
    const voulue = profondeurVoulue();
    if (voulue === null || voulue === pasHistoire) return;
    const etat: unknown = window.history.state;
    const ici = etapeDe(etat);
    // A sheet, the photos or her account stand on top with their own step:
    // theirs to take back first (their Back lands here again).
    const pageNue = etat === null || etat === undefined || (typeof etat === 'object' && Object.keys(etat).length === 0);
    if (ici === null && !(pasHistoire === 0 && pageNue)) return;
    if (voulue < pasHistoire) {
      const n = pasHistoire - voulue;
      pasHistoire = voulue;
      window.history.go(-n);
      return;
    }
    if (!toucheeDepuisRetour) return;
    if (ici === null) window.history.replaceState({ etapeCliente: 0 }, '');
    while (pasHistoire < voulue) {
      pasHistoire += 1;
      window.history.pushState({ etapeCliente: pasHistoire }, '');
    }
  }
  const surRetourEtape = (ev: PopStateEvent): void => {
    toucheeDepuisRetour = false;
    const k = etapeDe(ev.state);
    if (k === null || !container.isConnected) return;
    if (k < pasHistoire) {
      pasHistoire = k;
      // While her price is asked there is no screen to step back from yet:
      // the Back is kept and walked once her screen is drawn, never lost
      // (a lost Back left the browser a step below her screen, so the next
      // Back walked two screens at once).
      if (profondeurVoulue() === null) retourDiffere = true;
      else marcherVers(k);
    } else {
      pasHistoire = k;
    }
    alignerHistoire();
  };
  // A click comes after the press that counts as her touch (on a finger, its
  // lift); a key counts as it goes down, Échap excepted.
  const surTouche = (ev: Event): void => {
    if (!ev.isTrusted || (ev.type === 'keydown' && (ev as KeyboardEvent).key === 'Escape')) return;
    toucheeDepuisRetour = true;
    alignerHistoire();
  };
  if (histoireEtapes) {
    window.addEventListener('popstate', surRetourEtape);
    window.addEventListener('click', surTouche, true);
    window.addEventListener('keydown', surTouche, true);
  }
  /** The screen's « Retour », pressed or meant by the phone's Back: one road. */
  function revenir(action: Retour): void {
    switch (action) {
      // ── LEAVING A SCREEN CANCELS WHAT THAT SCREEN STARTED ──────────────────
      // `clearT()` was missing here (verifier BLOCKER 3, pre-existing): backing
      // out of « ENVOI SÉCURISÉ » left the provider simulation's timers running,
      // and 2 400 ms later the flow teleported her onto « Paiement de 12 500
      // FCFA confirmé par l'opérateur. » — directly against that same screen's
      // « Rien n'est confirmé tant que l'opérateur n'a pas répondu. Nous ne
      // dirons jamais le contraire. » It also now sits in front of a REAL
      // server-side hold. `clearT()` bumps the generation, so a reservation
      // already in flight cannot schedule anything either.
      case 'retour-c1':
        clearT(); state.paying = 'idle'; state.refus = null; state.apresRenvoi = false; state.screen = 'C1'; render(); return;
      case 'retour-c3':
        // Also the « Changer de zone » action on the refusal surface: she goes
        // back to the one thing she can change, and the next Continuer re-asks.
        // LISTE-ADRESSE — with a stored address there IS no C3 to go back to:
        // the step behind the price is the product itself.
        clearT(); state.paying = 'idle'; state.refus = null; state.apresRenvoi = false;
        state.screen = init.livraisonListe !== undefined ? 'C1' : 'C3';
        render(); return;
      case 'retour-c4':
        // R4-SUITE — while her hold or her order is on its way
        // there is no way back: a stale tap must not drop the answer (the
        // generation would move) nor open the other mode beside it.
        if (state.paying !== 'idle') return;
        clearT(); state.paying = 'idle'; state.refus = null; state.apresRenvoi = false; state.screen = 'C4'; render(); return;
      case 'retour-c7':
        jump('C7', { step: Math.max(state.step, 1) });
        // VRAI-SUIVI — landing back on the tracking restarts its watch, in
        // the generation the jump just opened.
        demarrerSuivi();
        return;
      case 'geo-carte-annuler':
        // « Ce n'est pas là » is a full answer: the candidate dies here and
        // the quiet offer returns — nothing was kept, nothing rides.
        pinCandidat = null;
        fixOrigine = null;
        state.geo = 'repos';
        render();
        return;
    }
  }

  /** CONFIANCE-LISIBLE-1 (AUDIT-SHOP-2 F-57) — the screen the last paint drew.
   *  Every paint replaces `container.innerHTML`, so focus fell to <body> on
   *  every screen change and a screen reader heard nothing of the new screen.
   *  When the SCREEN changes, the stage takes focus (tabindex -1, no ring) so
   *  the new screen is announced; a state change on the same screen leaves
   *  focus alone (typing never re-renders anyway), and the first paint too. */
  let ecranPeint: ClienteEcran | null = null;

  function render(): void {
    // VOIX-ÉTAT-2 — THE FACE MUST SURVIVE THE REBUILD (verifier, 2026-08-09).
    // This replaces the WHOLE of `container.innerHTML`, so the recorded block
    // comes back from `renderVoiceBlock` with the play triangle and the static
    // total — while `noteAudio` keeps playing and `timeupdate` keeps writing the
    // running position into the freshly-built clock node. Tapping a zone chip
    // mid-note left her looking at a play triangle over a counting clock, which
    // is the same lie as a pause glyph over silence, inverted.
    //
    // The audio is NOT stopped here: a re-render is not her asking for silence
    // (a toast alone triggers one), and cutting her own note because a chip
    // moved would be its own defect. The face is re-applied instead.
    const noteEnCours = noteAudio !== null && !noteAudio.paused;
    // REDESIGN-R4 B10 — the seller's note gets the same care: a redraw while
    // it plays (the photos opening or closing, a toast) rebuilt her button at
    // rest, and the next tap restarted the note instead of pausing it.
    const voixEnCours = voixAudio !== null && !voixAudio.paused && voixHote !== null ? voixHote.getAttribute('data-action') : null;
    // REDESIGN-R4 B09 — a redraw under the open photos (a toast ending) must
    // not drop the keyboard's focus out of the dialog onto the page beneath.
    const actif = state.galerie !== null && typeof document !== 'undefined' ? document.activeElement : null;
    const actifGalerie = actif?.closest('[data-role="galerie"]') != null ? actif.getAttribute('data-action') : null;
    // REDESIGN-R4 B30/B31 — the same care inside a sheet: a redraw (a toast,
    // a take ending) keeps her focus on the control she was on.
    const actifFeuille = state.feuille !== null && typeof document !== 'undefined' ? document.activeElement : null;
    // Her title counts too: the sheet opens with focus there, and a redraw
    // (the microphone answering) must not drop it onto the page body.
    const repereFeuille = actifFeuille?.closest('[data-role="feuille"]') != null ? (cleDeFocus(actifFeuille) ?? '#cl-feuille-titre') : null;
    if (state.screen === 'C1' && !state.loading && state.refus === null) prixPageVu = true;
    // REDESIGN-R4 B09 — a redraw keeps the photo she already has. The frame
    // takes its height from the photo (CADRE-C1), and a fresh <img> is short
    // until the phone finds the picture again: on a slow phone that came AFTER
    // the photos closed and the browser put her back, so the page grew above
    // her and she landed one frame-difference lower (PR checks, twice). The
    // same decoded node, put back when its markup is unchanged, never shrinks.
    const photoAvant = container.querySelector<HTMLImageElement>('img.cl-photo-img');
    const photoGardee = photoAvant !== null && photoAvant.complete && photoAvant.naturalWidth > 0 ? photoAvant : null;
    const html = [
      '<div class="cl-status"></div>',
      '<div class="cl-lisere"></div>',
      state.offline ? renderOffline() : '',
      `<div class="cl-stage" tabindex="-1">${state.loading ? renderSkeleton(attentePorte) : screenHtml()}</div>`,
      state.sheet ? renderSheet() : '',
      state.galerie !== null ? renderGalerie(m, state.galerie) : '',
      // GEO-CARTE-PRO — the carte face is a TOP layer like the galerie, a
      // SIBLING of the stage: inside `.cl-screen` its entry animation's
      // transform would capture the face's position:fixed and pin it to the
      // scrolled screen box (driven red before this line existed).
      state.screen === 'C3' && state.refus === null && !state.loading && state.geo === 'carte' && pinCandidat !== null && !carteRetenue()
        ? renderGeoCarte(c3State(), { lat: pinCandidat.lat, lng: pinCandidat.lng })
        : '',
      // REDESIGN-R4 B30/B31 — the two C3 sheets, top layers for the same reason.
      feuilleVisible() && state.feuille === 'quartier'
        ? renderQuartierFeuille({ candidat: state.zoneCandidat, filtre: state.zoneFiltre })
        : '',
      feuilleVisible() && state.feuille === 'voix' ? renderVoixFeuille(c3State()) : '',
      renderToasts(state.toasts),
    ].join('');
    if (typeof document !== 'undefined' && ecranPeint === state.screen && ECRANS_RELUS.has(state.screen) && container.firstChild !== null) {
      const ici = document.activeElement;
      const gabarit = document.createElement('template');
      gabarit.innerHTML = html;
      patcher(container, gabarit.content);
      // The control she was on is gone (its line ended): her place is the page.
      if (ici !== null && ici !== document.body && !ici.isConnected) container.querySelector<HTMLElement>('.cl-stage')?.focus({ preventScroll: true });
    } else {
      container.innerHTML = html;
    }
    if (photoGardee !== null) {
      const neuve = container.querySelector('img.cl-photo-img');
      if (neuve !== null && neuve.outerHTML === photoGardee.outerHTML) neuve.replaceWith(photoGardee);
    }
    if (noteEnCours && noteAudio !== null) {
      noteGlyphe(true);
      noteHorloge(fmtSecondes(noteAudio.currentTime));
    }
    if (voixEnCours !== null && voixAudio !== null) {
      const bouton = container.querySelector<HTMLElement>(`[data-action="${voixEnCours}"]`);
      if (bouton !== null) {
        voixHote = bouton;
        voixGlyphe(bouton, true);
        voixHorloge(fmtSecondes(voixAudio.currentTime));
      }
    }
    if (repereFeuille !== null) {
      (container.querySelector<HTMLElement>(`[data-role="feuille"] ${repereFeuille}`) ?? container.querySelector<HTMLElement>('#cl-feuille-titre'))?.focus();
    }
    if (actifGalerie !== null) {
      const ici = container.querySelector<HTMLButtonElement>(`[data-role="galerie"] [data-action="${actifGalerie}"]`);
      (ici !== null && !ici.disabled ? ici : container.querySelector<HTMLElement>('[data-action="galerie-fermer"]'))?.focus();
    }
    if (ecranPeint !== null && state.screen !== ecranPeint) {
      container.querySelector<HTMLElement>('.cl-stage')?.focus({ preventScroll: true });
      // R4 B34 — a new step opens at its top, as the account screens do: she
      // taps « Vérifier la livraison » at the bottom of a long page, and the
      // next step used to open half-way down, its rail and title out of sight.
      globalThis.scrollTo?.(0, 0);
    }
    ecranPeint = state.screen;
    // GEO-CARTE-PRO — the carte face just rebuilt: fill its tile grid around
    // the candidate and wire the drag. A finished drag COMMITS to the
    // candidate (accuracy dropped — the ±m described the sensor's fix, not
    // the point her hand chose) and re-renders; mid-drag only the coordinate
    // readout moves. Promotion to a kept pin stays `geo-confirmer`'s alone.
    if (state.geo === 'carte' && pinCandidat !== null) {
      const vue = container.querySelector('[data-role="geo-vue"]');
      if (vue instanceof HTMLElement) {
        monterCarteVue(
          vue,
          pinCandidat,
          (c) => {
            if (state.geo !== 'carte') return;
            pinCandidat = { lat: Math.round(c.lat * 1e6) / 1e6, lng: Math.round(c.lng * 1e6) / 1e6 };
            render();
          },
          (c) => {
            const noeud = container.querySelector('[data-role="geo-coords"]');
            if (noeud !== null) noeud.textContent = fmtCoords(c);
          },
        );
      }
    }
    // DIAPO-C1 — the frame just rebuilt: keep the show going (or start it once
    // the hero has painted). A no-op on every other screen and under the gallery.
    armerDiapo();
    noterReprise();
    alignerHistoire();
  }

  /**
   * ═══ REDESIGN-R4 B30/B31 — THE TWO C3 SHEETS ═══
   *
   * A sheet is a dialog over the page: focus goes to its title when it opens
   * and back to the control that opened it when it closes; Tab stays inside;
   * Échap, the scrim and the phone's Back all mean « Annuler » (one history
   * step, the gallery's way). Neither sheet writes anything until its own
   * confirm: Annuler leaves the page exactly as it was.
   */
  const feuilleVisible = (): boolean => state.feuille !== null && state.screen === 'C3' && state.refus === null && !state.loading;
  /** A selector that finds the same control again after a redraw. */
  function cleDeFocus(el: Element): string | null {
    const action = el.getAttribute('data-action');
    const zone = el.getAttribute('data-zone');
    if (action === null) {
      const role = el.getAttribute('data-role');
      return role !== null ? '[data-role="' + role + '"]' : null;
    }
    // A quartier name she typed may hold a quote: JSON's quoting is a valid
    // CSS string (her one-line input holds no control characters).
    return zone === null ? '[data-action="' + action + '"]' : '[data-action="' + action + '"][data-zone=' + JSON.stringify(zone) + ']';
  }
  let feuilleEnHistoire = false;
  const surRetourFeuille = (): void => {
    feuilleEnHistoire = false;
    window.removeEventListener('popstate', surRetourFeuille);
    if (state.feuille !== null) fermerFeuille(false);
  };
  function ouvrirFeuille(quelle: 'quartier' | 'voix'): void {
    if (quelle === 'quartier') {
      state.zoneCandidat = state.zone;
      state.zoneFiltre = '';
    } else {
      voixAvant = { note: state.note, voice: state.voice, vSec: state.vSec, prise };
    }
    state.feuille = quelle;
    render();
    // The sheet rises once, when it opens — not again on every redraw.
    container.querySelector('[data-role="feuille"]')?.classList.add('cl-feuille-ouverture');
    container.querySelector('[data-role="feuille"]')?.parentElement?.classList.add('cl-feuille-ouverture');
    if (histoire && !feuilleEnHistoire) {
      window.history.pushState({ feuilleC3: quelle }, '');
      feuilleEnHistoire = true;
      window.addEventListener('popstate', surRetourFeuille);
    }
    container.querySelector<HTMLElement>('#cl-feuille-titre')?.focus();
  }
  /** garde: her confirm was pressed; otherwise this is Annuler. */
  function fermerFeuille(garde: boolean): void {
    const quelle = state.feuille;
    if (quelle === null) return;
    if (feuilleEnHistoire) {
      feuilleEnHistoire = false;
      window.removeEventListener('popstate', surRetourFeuille);
      window.history.back();
    }
    if (quelle === 'quartier') {
      if (garde && state.zoneCandidat !== null) {
        state.zone = state.zoneCandidat;
        state.zoneEdition = false;
      }
      state.zoneCandidat = null;
      state.zoneFiltre = '';
    } else if (garde) {
      garderVoix();
    } else {
      annulerVoix();
    }
    state.feuille = null;
    render();
    // Back to where she was: the control that opened the sheet (a confirmed
    // quartier folds the field into its row, so focus lands on « Changer »).
    const retour = quelle === 'quartier'
      ? container.querySelector<HTMLElement>('[data-action="zone-changer"], [data-action="quartier-ouvrir"]')
      : container.querySelector<HTMLElement>('[data-action="voix-ouvrir"]');
    // (A map face that waited under the sheet now covers the page: focus the step.)
    (retour ?? container.querySelector<HTMLElement>('.cl-stage'))?.focus({ preventScroll: true });
  }

  /** Live-enable the C3 CTA while she types — no re-render, no lost focus. */
  function patchC3Cta(): void {
    const btn = container.querySelector<HTMLButtonElement>('[data-action="continuer-c3"]');
    if (!btn) return;
    const on = canC3();
    btn.classList.toggle('cl-cta-off', !on);
    if (on) btn.removeAttribute('aria-disabled');
    else btn.setAttribute('aria-disabled', 'true');
    // She typed what the line asked for: the line and the field's mark go.
    if (state.c3Manque !== null && state.c3Manque !== manqueC3()) {
      state.c3Manque = null;
      container.querySelector('[data-role="c3-manque"]')?.remove();
      container.querySelector('[data-screen="C3"] [aria-invalid="true"]')?.removeAttribute('aria-invalid');
    }
  }

  /*
   * REDESIGN-R4 B09 — the gallery is a dialog she can leave and walk the way
   * she prefers: the named buttons, the keyboard (Échap, ←, →) and a swipe.
   * Focus goes to « Fermer » when it opens and back to the photo when it
   * closes, so she lands where she was.
   */
  // Phone Back closes the photos and leaves her on the product: opening them
  // adds one history step (same address), the way the account overlay does.
  let galerieEnHistoire = false;
  const histoire = typeof window !== 'undefined' && typeof window.history?.pushState === 'function';
  const surRetourGalerie = (): void => {
    galerieEnHistoire = false;
    window.removeEventListener('popstate', surRetourGalerie);
    if (state.galerie !== null) fermerGalerie();
  };
  function ouvrirGalerie(idx: number): void {
    state.galerie = idx;
    render();
    if (histoire && !galerieEnHistoire) {
      window.history.pushState({ galerieProduit: true }, '');
      galerieEnHistoire = true;
      window.addEventListener('popstate', surRetourGalerie);
    }
    container.querySelector<HTMLElement>('[data-action="galerie-fermer"]')?.focus();
  }
  function fermerGalerie(): void {
    if (galerieEnHistoire) {
      galerieEnHistoire = false;
      window.removeEventListener('popstate', surRetourGalerie);
      window.history.back();
    }
    state.galerie = null;
    render();
    // preventScroll: she comes back to the exact place she left, not to
    // wherever the browser would scroll the photo frame into view.
    container.querySelector<HTMLElement>('[data-action="photo-galerie"]')?.focus({ preventScroll: true });
  }
  function allerGalerie(pas: -1 | 1): void {
    if (state.galerie === null) return;
    // THE BOUND COUNTS SLIDES, NOT PHOTOGRAPHS. It used to count `assetRefs`
    // alone; once the clip became slide 0 that was one short, and the LAST
    // PHOTO became unreachable — a silent off-by-one that no amount of tapping
    // would reveal as a bug, only as a missing photo.
    const dernier = Math.max(0, galerieSlides(m).length - 1);
    const suivant = Math.min(dernier, Math.max(0, state.galerie + pas));
    if (suivant === state.galerie) return;
    state.galerie = suivant;
    render();
    // The button she pressed may have just become the disabled end: keep the
    // focus inside the dialog.
    const ici = container.querySelector<HTMLButtonElement>(`[data-action="${pas === 1 ? 'galerie-suivante' : 'galerie-precedente'}"]`);
    (ici !== null && !ici.disabled ? ici : container.querySelector<HTMLElement>('[data-action="galerie-fermer"]'))?.focus();
  }
  /**
   * REDESIGN-R4 B36 — a choice redraws the page, and the radio she chose is a
   * new node: the keyboard's focus goes back onto it, so a keyboard or screen
   * reader user keeps her place in the group (without scrolling the page).
   */
  function choisirMode(mode: ModePaiement): void {
    state.pay = mode;
    render();
    container.querySelector<HTMLElement>(`[data-action="choix-paiement"][data-mode="${mode}"]`)?.focus({ preventScroll: true });
  }
  container.addEventListener('keydown', (ev) => {
    // REDESIGN-R4 B36 — the arrow keys move between the payable options, as in
    // any radio group; an option the service did not price is not a radio.
    // Alt / Ctrl / Cmd with an arrow belong to the browser (Back, Forward…).
    const fleche = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(ev.key) && !ev.altKey && !ev.ctrlKey && !ev.metaKey;
    const radio = fleche ? ((ev.target as Element | null)?.closest('[role="radio"][data-action="choix-paiement"]') ?? null) : null;
    if (radio !== null) {
      const modes = Array.from(container.querySelectorAll('[role="radio"][data-action="choix-paiement"]')).map((b) => b.getAttribute('data-mode') as ModePaiement);
      const ici = modes.indexOf(radio.getAttribute('data-mode') as ModePaiement);
      const pas = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : -1;
      const suivant = modes[(ici + pas + modes.length) % modes.length];
      ev.preventDefault();
      if (suivant !== undefined) choisirMode(suivant);
      return;
    }
    if (state.feuille !== null) {
      // REDESIGN-R4 B30/B31 — Échap is « Annuler »; Tab stays in the sheet
      // (the page beneath is covered, so the keyboard must not wander there).
      if (ev.key === 'Escape') { ev.preventDefault(); fermerFeuille(false); return; }
      if (ev.key === 'Tab') {
        const dedans = Array.from(container.querySelectorAll<HTMLElement>('[data-role="feuille"] button:not([disabled]), [data-role="feuille"] input'));
        const premier = dedans[0];
        const dernier = dedans[dedans.length - 1];
        if (premier === undefined || dernier === undefined) return;
        const actif = document.activeElement;
        if (ev.shiftKey && (actif === premier || !dedans.includes(actif as HTMLElement))) { ev.preventDefault(); dernier.focus(); }
        else if (!ev.shiftKey && (actif === dernier || !dedans.includes(actif as HTMLElement))) { ev.preventDefault(); premier.focus(); }
      }
      return;
    }
    if (state.galerie === null) {
      // The photo frame is a button to her screen reader; Entrée and Espace
      // open it the way a tap does.
      if ((ev.key === 'Enter' || ev.key === ' ') && (ev.target as Element).closest('[data-action="photo-galerie"]') !== null) {
        ev.preventDefault();
        arreterDiapo();
        ouvrirGalerie(state.diapo);
      }
      return;
    }
    if (ev.key === 'Escape') { ev.preventDefault(); fermerGalerie(); }
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); allerGalerie(1); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); allerGalerie(-1); }
    else if (ev.key === 'Tab') {
      // The gallery covers the page, so Tab stays inside it: a keyboard must
      // not wander into the product page hidden underneath.
      const dedans = Array.from(container.querySelectorAll<HTMLElement>('[data-role="galerie"] button:not([disabled]), [data-role="galerie"] video[controls]'));
      const premier = dedans[0];
      const dernier = dedans[dedans.length - 1];
      if (premier === undefined || dernier === undefined) return;
      const actif = document.activeElement;
      if (ev.shiftKey && (actif === premier || !dedans.includes(actif as HTMLElement))) { ev.preventDefault(); dernier.focus(); }
      else if (!ev.shiftKey && (actif === dernier || !dedans.includes(actif as HTMLElement))) { ev.preventDefault(); premier.focus(); }
    }
  });
  let glisseDepuis: number | null = null;
  container.addEventListener('pointerdown', (ev) => {
    const cible = ev.target as Element;
    // Not on the clip: a sideways drag there is her finger on the video's own
    // timeline, and must never turn the page under it.
    glisseDepuis = state.galerie !== null && cible.closest('.cl-galerie-scene') !== null && cible.closest('video') === null ? ev.clientX : null;
  });
  container.addEventListener('pointerup', (ev) => {
    if (glisseDepuis === null) return;
    const dx = ev.clientX - glisseDepuis;
    glisseDepuis = null;
    if (Math.abs(dx) >= GLISSE_MIN_PX) allerGalerie(dx < 0 ? 1 : -1);
  });
  container.addEventListener('pointercancel', () => { glisseDepuis = null; });

  container.addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement;
    const role = el.getAttribute('data-role');
    if (role === 'repere') { state.repere = el.value; patchC3Cta(); }
    if (role === 'quartier-filtre') {
      // QUARTIERS-OUAGA-1 — typing filters the répertoire; only the chip
      // cloud is patched (a full re-render would steal her caret, the same
      // law the repère and phone fields already live by).
      state.zoneFiltre = el.value;
      const nuage = container.querySelector('[data-role="quartier-chips"]');
      if (nuage !== null) nuage.innerHTML = renderQuartierChips(state.feuille === 'quartier' ? state.zoneCandidat : state.zone, state.zoneFiltre);
    }
    if (role === 'phone') {
      /**
       * TEL-PAIRES (founder order 2026-08-09) — the field does what its own
       * placeholder shows: pairs, as she types. The caret is restored after
       * the same COUNT OF DIGITS it stood behind, so a correction in the
       * middle never throws her to the end of her number.
       */
      const caret = el.selectionStart ?? el.value.length;
      const chiffresAvant = el.value.slice(0, caret).replace(/\D/g, '').length;
      const net = telEnPaires(el.value);
      if (net !== el.value) {
        el.value = net;
        const pos = caretApresChiffres(net, chiffresAvant);
        el.setSelectionRange(pos, pos);
      }
      state.phone = net;
      patchC3Cta();
    }
    // REPRISE-PWA — a field commit is journey state too: the typed repère and
    // her number survive a refresh even though typing never re-renders.
    noterReprise();
  });

  container.addEventListener('click', (ev) => {
    const el = (ev.target as HTMLElement).closest('[data-action]');
    if (!(el instanceof HTMLElement)) return;
    const action = el.getAttribute('data-action');
    switch (action) {
      case 'sheet-noop':
        return;
      case 'voir-boutique':
        init.onVitrine?.(el.getAttribute('data-slug') ?? m.slug);
        return;
      // REDESIGN-R4 B11 — « Actualiser » on an épuisé product: the page reads
      // her offer again from the same link (stock may be back), nothing else.
      case 'actualiser-offre':
        window.location.reload();
        return;
      case 'ouvrir-protections':
        state.sheet = true; render(); return;
      // — la galerie photos (RESELLER-UX-2 item 4) — only reachable when the
      // frame rendered the affordance, i.e. at least one photo exists.
      case 'photo-galerie':
        // DIAPO-C1 — the tap ENDS the show for this visit and opens the gallery
        // on the very slide she is looking at (DIAPO-VIDEO-1: the show's index
        // IS the gallery's — the clip first when there is one).
        arreterDiapo();
        ouvrirGalerie(state.diapo); return;
      case 'galerie-fermer':
        fermerGalerie(); return;
      case 'galerie-precedente':
        allerGalerie(-1); return;
      case 'galerie-suivante':
        allerGalerie(1); return;
      case 'fermer-protections':
      case 'fermer-protections-cta':
        state.sheet = false; render(); return;
      case 'commander':
        if (state.stock !== 'out') {
          // LISTE-ADRESSE — her address is stored; the friend only pays. The
          // price is asked NOW (the destination is the liste's own), and the
          // delivery form never mounts.
          if (init.livraisonListe !== undefined) {
            if (init.quoteSource !== undefined) { void demanderLePrix(); return; }
            jump('C4', { delivery: null });
            return;
          }
          jump('C3', {
            // COMPTE-CLIENTE-2 — a signed-in buyer's number fills the empty field.
            zone: null, repere: '', phone: init.telephoneCompte?.() ?? '',
            voice: (init.microRefuse ?? false) ? 'refused' : 'idle', vSec: 0, note: null,
            geo: 'repos', pin: null,
          });
        }
        return;
      // The screens' « Retour » (and « Changer de zone » on a refusal): the
      // same road as the phone's Back (RETOUR-ETAPES-1).
      case 'retour-c1':
      case 'retour-c3':
      case 'retour-c4':
      case 'retour-c7':
        revenir(action); return;
      // REFUS-NOMMÉS-1 (F-53) — the two door refusals (a gift, a buyer the
      // door ladder turns away) send her back to the payment choice with
      // « Tout payer maintenant » already chosen: the one mode the service
      // will take. The next Payer holds the FULL quote fresh.
      case 'payer-tout':
        clearT(); state.paying = 'idle'; state.refus = null; state.apresRenvoi = false; state.pay = 'A'; state.screen = 'C5'; render(); return;
      // R4-SUITE — B40 « Retour », from a payment KNOWN failed:
      // back to the payment choice. What she pays from there is a new attempt
      // on that order (a new command id), as « Réessayer » is; a fresh price
      // (her note changed, the other mode) is a new order, which a failed one
      // allows (`nouvelleCommandePermise`).
      case 'retour-echec':
        if (state.screen !== 'C6' || state.confirmState !== 'echec') return;
        clearT(); state.essai += 1; state.relance = false; state.paying = 'idle'; state.refus = null; state.apresRenvoi = false;
        // ENVOIS-BORNES-1 — after a reload her payment choice has no price to
        // stand on: a fresh one, which her failed order allows.
        if (state.live === null && init.quoteSource !== undefined) {
          prixApresEchec();
          return;
        }
        state.screen = 'C5'; render(); return;
      // ── LISTE-MERCI — the purchaser tells the creator, from their OWN phone ──
      case 'merci-whatsapp': {
        const source = init.merci;
        if (source === undefined || state.merci === null || state.orderId === null) return;
        const prenom = (container.querySelector<HTMLInputElement>('[data-role="merci-prenom"]')?.value ?? '').trim();
        const alerte = container.querySelector<HTMLElement>('[data-role="merci-alerte"]');
        // The refusal is INLINE and actionable — a prénom she can type, never
        // a wall on a money screen.
        if (prenom === '') {
          if (alerte !== null) {
            alerte.textContent = MERCI.prenomManque;
            alerte.hidden = false;
          }
          return;
        }
        // The address is the service's wa.me digits, re-checked here so a
        // corrupted value can never open anything but a wa.me link — the
        // wa.me-only law (CONTACT-WHATSAPP-1), applied where the URL is born.
        if (!/^\d{8,15}$/.test(state.merci.telephone)) return;
        // Replacement-FUNCTION form (verifier MINOR 3): `$&`-class patterns
        // in a prénom or product name travel verbatim instead of expanding.
        const texte = MERCI.message
          .replace('{prenom}', () => prenom)
          .replace('{article}', () => m.productName)
          .replace('{lien}', () => source.lienCadeau(state.orderId as string));
        // POLITIQUE-CONTENU-1 (F-61) — `noreferrer` beside `noopener`: the page
        // she opens WhatsApp from can carry `?liste=` or `?pid=` in its URL, and an
        // old WebView would send that URL as the Referer. Now nothing is sent.
        window.open(`https://wa.me/${state.merci.telephone}?text=${encodeURIComponent(texte)}`, '_blank', 'noopener,noreferrer');
        return;
      }
      // — C1 —
      case 'voix-lire': {
        // REAL tap-to-play (founder order 2026-07-22): the reseller's note
        // plays here. No url (no ready note) → the honest demo toast.
        //
        // UNCHANGED BEHAVIOUR, one level of extraction (2026-07-30): the play
        // itself moved into `jouerLaNote` so C5 can reuse it. This screen keeps
        // its demo toast on BOTH the missing-url branch and the refusal branch,
        // exactly as before — the work order that added C5's control put C1's
        // behaviour explicitly out of scope.
        const url = el.getAttribute('data-voix-url');
        const demo = (): void => toast(tf('cl.demo.note_toast', { titre: VOIX.titre, duree: m.voiceDuree ?? '' }));
        if (url) jouerLaNote(url, demo, el);
        else demo();
        return;
      }
      // — C5 — « Écouter la note », the founder's 2026-07-30 reversal.
      //
      // THERE IS NO « no url » BRANCH HERE, AND THAT IS THE POINT. `renderC5`
      // emits this button only when `voiceUrl` exists, so the state C1 answers
      // with a « (démo) » toast is UNREACHABLE from the payment screen — not
      // handled differently, absent. A control that plays nothing never exists
      // on the screen where she is deciding to part with money.
      case 'voix-lire-paiement': {
        const url = el.getAttribute('data-voix-url');
        // `el` — THE THIRD ARGUMENT WAS MISSING HERE (verifier, 2026-08-09).
        // C1 has passed its button since 2026-08-04; this call site never did,
        // so `voixHote` stayed null, the `timeupdate` handler was gated out,
        // the glyph never swapped, and the pause-toggle (which compares against
        // `voixHote`) could never match — tapping a playing note RESTARTED it
        // with no way to stop. On the screen where she decides to part with
        // money. The shared player was right; one call site was not using it.
        if (url) jouerLaNote(url, () => toast(MESSAGES.noteInjouable), el);
        return;
      }
      // — C3 —
      case 'zone':
        if (state.feuille === 'quartier') {
          // REDESIGN-R4 B30 — in the sheet a chip is a CANDIDATE: pressed,
          // and « Confirmer ce quartier » wakes. Only the cloud and the
          // button are patched, so the sheet does not rise again and her
          // focus stays on the chip she pressed.
          state.zoneCandidat = el.getAttribute('data-zone');
          const nuage = container.querySelector('[data-role="quartier-chips"]');
          if (nuage !== null) nuage.innerHTML = renderQuartierChips(state.zoneCandidat, state.zoneFiltre);
          const ok = container.querySelector<HTMLButtonElement>('[data-action="quartier-confirmer"]');
          if (ok !== null) { ok.disabled = false; ok.classList.remove('cl-cta-off'); }
          const ici = cleDeFocus(el);
          if (ici !== null) container.querySelector<HTMLElement>(`[data-role="quartier-chips"] ${ici}`)?.focus();
          return;
        }
        // QUARTIER-CHOISI — on the map's sheet, picking is also ANSWERING:
        // the folded row takes the picker's place until « Changer » reopens it.
        state.zone = el.getAttribute('data-zone');
        state.zoneEdition = false;
        render();
        return;
      case 'zone-changer':
        if (state.geo === 'carte' && pinCandidat !== null) {
          // On his map face the picker stays inline (a sheet over the map
          // would be a dialog over a dialog). The way back is total: the
          // picker returns with her chip pressed and a fresh filter.
          state.zoneEdition = true;
          state.zoneFiltre = '';
          render();
          return;
        }
        ouvrirFeuille('quartier');
        return;
      case 'quartier-ouvrir':
        ouvrirFeuille('quartier');
        return;
      case 'quartier-confirmer':
        if (state.feuille !== 'quartier' || state.zoneCandidat === null) return;
        fermerFeuille(true);
        return;
      case 'feuille-annuler':
        fermerFeuille(false);
        return;
      case 'voix-ouvrir':
        ouvrirFeuille('voix');
        return;
      case 'voix-garder':
        if (state.feuille !== 'voix' || state.note === null || (state.voice !== 'recorded' && state.voice !== 'queued')) return;
        fermerFeuille(true);
        return;
      case 'voix-demarrer':
      case 'voix-refaire':
        // REPERE-AUDIO-REEL — the REAL microphone, no more pantomime. The
        // permission prompt answers first; a refusal (hers, or a browser with
        // no recorder) lands on the standing honest state, and the typed
        // repère stays the primary road.
        // PRIVEE-APRES-CONFIRMATION (F-58) — REFAIRE releases the old take:
        // its bytes and its replay URL, which leaked once per re-record.
        // REDESIGN-R4 B31 — except the take she had before opening the sheet:
        // « Annuler » gives that one back, so it lives until she keeps another.
        if (micDemande) return;
        lacherPrise();
        // VOIX-ÉTAT-2 — REFAIRE while her old note is playing must silence it:
        // recording over her own voice coming out of the speaker is a note
        // nobody can use.
        noteAudio?.pause();
        // REDESIGN-R4 B31 — the old take is gone from the sheet at once: a
        // low-end phone can take a second to open its microphone, and the
        // old face left « Garder » awake over a note that no longer existed.
        micDemande = true;
        state.voice = 'idle';
        render();
        {
          const gen = voixGen;
          void enregistreur.demarrer().then((debut) => {
            micDemande = false;
            if (gen !== voixGen || state.feuille !== 'voix') {
              // She left the sheet while the microphone was being asked for:
              // whatever started is stopped, and nothing is kept.
              if (debut === 'recording') void enregistreur.arreter().then((n) => { if (n !== null) URL.revokeObjectURL(n.blobUrl); });
              return;
            }
            if (debut === 'refused') {
              state.voice = 'refused';
              render();
              return;
            }
            micOuvert = true;
            state.voice = 'recording';
            state.vSec = 0;
            render();
            ticker = setInterval(() => {
              state.vSec += 1;
              const t = container.querySelector('[data-role="rec-time"]');
              if (t) t.textContent = recTime();
              // The cap is the SAME act as her own ARRÊTER — never a lost note.
              if (state.vSec >= NOTE_MAX_SEC) arreterNote();
            }, 1000);
          });
        }
        return;
      case 'voix-arreter':
        arreterNote();
        return;
      case 'voix-lire-note': {
        // HER OWN replay, from the phone's blob — nothing fetched, nothing sent.
        const url = state.note?.blobUrl;
        if (url === undefined || typeof Audio === 'undefined') return;
        if (noteAudio === null) {
          noteAudio = new Audio();
          // EVERY way playback can stop puts the control back. A pause glyph
          // over silence is the same lie as a play glyph over sound.
          noteAudio.addEventListener('ended', noteRepos);
          noteAudio.addEventListener('pause', noteRepos);
          noteAudio.addEventListener('error', noteRepos);
          noteAudio.addEventListener('timeupdate', () => {
            if (noteAudio !== null && !noteAudio.paused) noteHorloge(fmtSecondes(noteAudio.currentTime));
          });
        }
        // Tapping her note WHILE it plays pauses it — the pause glyph has to
        // mean something when she taps it.
        if (!noteAudio.paused && noteAudio.src === url) {
          noteAudio.pause();
          return;
        }
        if (noteAudio.src !== url) noteAudio.src = url;
        noteAudio.currentTime = 0;
        noteGlyphe(true);
        noteHorloge(fmtSecondes(0));
        void noteAudio.play().catch(() => {
          noteRepos(); // a refusal must not leave a pause glyph over nothing
          toast(MESSAGES.noteInjouable);
        });
        return;
      }
      case 'geo-demander': {
        /**
         * GEO-ACHAT-1 — one tap, HER choice; the browser's permission prompt
         * answers first. A refusal (hers, a phone without GPS, a fix that
         * never comes — the 10 s timeout is the way out of this automatic
         * act) lands on the honest face, and the written address stays the
         * whole road: the pin is comfort for the rider, never a gate.
         */
        if (typeof navigator === 'undefined' || navigator.geolocation === undefined) {
          state.geo = 'refus'; render(); return;
        }
        state.geo = 'encours';
        render();
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            // A fix landing after she moved on is DROPPED (the LISTE-VOIX
            // lesson: an act she can no longer see is an act she cannot
            // retract) — and the face returns to the quiet offer so a later
            // C3 never shows a search that is not running.
            if (state.screen !== 'C3' || state.geo !== 'encours') {
              if (state.geo === 'encours') state.geo = 'repos';
              return;
            }
            // GEO-ACHAT-2 — the fix is a CANDIDATE, not a pin: the carte face
            // shows it on a real map and asks; only « Confirmer » keeps it.
            pinCandidat = {
              // Six decimals ≈ 11 cm — every digit past that is noise on the
              // wire pretending to be precision.
              lat: Math.round(pos.coords.latitude * 1e6) / 1e6,
              lng: Math.round(pos.coords.longitude * 1e6) / 1e6,
              ...(Number.isFinite(pos.coords.accuracy)
                ? { accuracy: Math.min(100_000, Math.max(0, Math.round(pos.coords.accuracy))) }
                : {}),
            };
            // GEO-CARTE-PRO — the capture is also the RECENTRE anchor: the
            // viseur returns the dragged map to this fix, never to a fresh
            // sensor read (SE-I08: one static capture seeds everything).
            fixOrigine = pinCandidat;
            state.geo = 'carte';
            render();
          },
          () => {
            if (state.screen !== 'C3' || state.geo !== 'encours') {
              if (state.geo === 'encours') state.geo = 'repos';
              return;
            }
            state.geo = 'refus';
            render();
          },
          { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
        );
        return;
      }
      case 'geo-confirmer':
        // GEO-ACHAT-2 — HER answer to the map's one question. This is the
        // only line in the app that turns a candidate into a kept pin.
        if (state.geo !== 'carte' || pinCandidat === null) return;
        state.pin = pinCandidat;
        pinCandidat = null;
        state.geo = 'faite';
        render();
        return;
      case 'geo-carte-annuler':
        revenir(action); return;
      case 'geo-recentrer':
        // GEO-CARTE-PRO — the viseur undoes her drags: the candidate returns
        // to the CAPTURED fix, accuracy and all (the ±m byte describes that
        // point again). Never a new sensor read.
        if (state.geo !== 'carte' || fixOrigine === null) return;
        pinCandidat = { ...fixOrigine };
        render();
        return;
      case 'geo-retirer':
        // Retirer is total: no coordinate survives it anywhere in this app.
        state.pin = null; state.geo = 'repos'; render(); return;
      case 'continuer-c3':
        if (!canC3()) {
          // The grey button still answers: it takes her to the first thing
          // missing and says what it needs.
          state.c3Manque = manqueC3();
          render();
          container.querySelector<HTMLElement>(CHAMP_C3[state.c3Manque ?? 'numero'])?.focus();
          return;
        }
        // SP3.2b — the destination is now known, so this is where the price is
        // asked for. No quoteSource ⇒ the harness path, unchanged. Her note
        // changed since her last order: a fresh price, so a new order — only
        // when that order can no longer be paid (`nouvelleCommandePermise`).
        if (init.quoteSource !== undefined) {
          if (noteDeLaCommande === undefined || noteDeLaCommande === priseActuelle()) {
            void demanderLePrix(false);
            return;
          }
          state.loading = true;
          attentePorte = false;
          render();
          void nouvelleCommandePermise().then((oui) => demanderLePrix(oui));
          return;
        }
        jump('C4', { delivery: null });
        return;
      // — the refusal surface's own two actions —
      case 'reessayer-prix':
        void demanderLePrix(); return;
      // PORTE-NON-VERIFIEE-1 — « Réessayer » on the door choice: the same price
      // asked again (same keys, so the same quotes), and the door waited for.
      case 'verifier-choix-porte':
        void demanderLePrix(false, false, undefined, true); return;
      case 'prix-a-jour':
        // An expired price is dead. A NEW price needs a NEW request key, or the
        // server hands back the same expired quote forever.
        prixNeufSiPermis(false); return;
      // — C4 —
      case 'choix-livraison':
        state.delivery = (el.getAttribute('data-choix') as Livraison) ?? 'today'; render(); return;
      case 'continuer-c4':
        if (state.delivery) jump('C5', { pay: null });
        return;
      // — C5 —
      case 'choix-paiement':
        if (state.paying !== 'idle') return; // R4-SUITE
        choisirMode((el.getAttribute('data-mode') as ModePaiement) ?? 'A'); return;
      case 'payer': {
        // R4-SUITE — never a second request while the first is
        // unanswered, in either mode.
        if (!state.pay || state.paying !== 'idle') return;
        const live = state.live;
        if (live !== null) {
          const mode = state.pay;
          // ─── THE REAL PATH, IN THIS ORDER, AND THE ORDER IS THE POINT ───
          //
          // 1. THE EXPIRY FAST-PATH — A COURTESY, NOT THE AUTHORITY.
          //
          //    THE SERVER OWNS EXPIRY (verifier BLOCKER 5). This gate used to
          //    treat the PHONE'S clock as the sole authority, and a phone one
          //    hour fast could then never buy anything: every refresh minted a
          //    genuinely live quote, every Payer tap died on « Ce prix a
          //    expiré », and NOT ONE reserve request was ever sent. The screen
          //    blamed the price for the clock.
          //
          //    Fail-closed is right; fail-closed WITH NO ESCAPE is not. So:
          //    read as expired ⇒ refresh ONCE automatically (a new key, a new
          //    price). If the freshly issued quote ALSO reads expired, this
          //    phone cannot tell the time — `horlogeDouteuse` — and we SEND THE
          //    RESERVE and let the only authority that can actually answer,
          //    answer. Nothing unsafe can follow: the service refuses an
          //    expired quote BY NAME, and a named server refusal is a true
          //    sentence where a clock-skew guess is not.
          if (prixExpire(live.expiry, Date.now()) && !state.horlogeDouteuse) {
            if (!state.prixRafraichi) {
              state.paying = 'idle';
              // AUTOMATIC: a new key, a new price, a word on screen, and she
              // lands back on C5 with her mode intact (verifier ITEM 3).
              prixNeufSiPermis(true);
              return;
            }
            state.paying = 'idle'; state.refus = 'expired'; render(); return;
          }
          // 2. THEN THE HOLD, ON THE QUOTE FOR THE MODE SHE CHOSE. « ENVOI
          //    SÉCURISÉ » stands while it is taken — the reservation IS the
          //    first step of sending her request, and it is the only screen
          //    this slice is allowed to show here. `reserve` takes no COMMAND
          //    id: each mode's command was minted with its quote, so tapping
          //    back and paying again REPLAYS her own hold (the vault's
          //    `reserveCommandId` match) instead of colliding with it.
          const gen = generation;
          state.paying = 'submitting'; render();
          void live.reserve(mode).then((r) => {
            // SHE LEFT WHILE THIS WAS ON THE WIRE — cancel means cancel, so a
            // late answer schedules nothing and says nothing (BLOCKER 3).
            if (gen !== generation) return;
            if (r.status !== 'reserved') {
              state.paying = 'idle';
              state.refus = nomDuRefus(r);
              state.refusArticle = r.status === 'refused' ? (r.article ?? null) : null;
              render();
              return;
            }
            /**
             * ═══ SP3.3c — THE 2 400 ms `setTimeout` THAT USED TO LIVE HERE IS
             *     GONE, AND IT WAS THE WORST LINE IN THIS APP ═══
             *
             * It read: `t2 = setTimeout(() => jump('C6', { confirmState:
             * 'confirmed' }), 2400)`. Two and a half seconds after she tapped
             * Payer, the screen said « Paiement de 12 500 FCFA confirmé par
             * l'opérateur. » No order had been created. No charge had been
             * initiated. No webhook had arrived. And this was NOT a demo path:
             * `pwa-preview.yml` builds with `VITE_STOREFRONT_BASE`, so the
             * sentence stood in front of a REAL hold on a REAL quote at the real
             * Worker. Ten Laws #2 — « provider webhooks are the only payment
             * truth » — was being contradicted by a clock.
             *
             * The order is now CREATED, and C6 mounts on the state the service
             * returns. The only thing that can produce « confirmé » is the
             * order's own `confirmed`, and only a signed webhook validated to
             * the franc can produce that.
             */
            passerLaCommande(mode, gen);
          });
          return;
        }
        if (state.offline) { jump('C6', { confirmState: 'offline' }); return; }
        state.paying = 'submitting'; render();
        t1 = setTimeout(() => {
          state.paying = 'provider'; render();
          t2 = setTimeout(() => {
            jump('C6', { confirmState: 'confirmed', confirmeParServeur: true, step: 1 });
            libererNote(); // PRIVEE-APRES-CONFIRMATION — the demo road too
          }, 2400);
        }, 1200);
        return;
      }
      // ECRANS-CLIENTE-1 — « Vérifier ma commande »: the SAME attempt, so the
      // SAME command id. The service replays its stored answer, or answers
      // the order as it stands; it never opens a second order. An attempt the
      // service ended on a fault is retried under the SAME leg key, which
      // cannot collect twice. A refusal named in answer is therefore not
      // proof that nothing was paid: `apresRenvoi` changes its sentence.
      case 'verifier-commande': {
        const mode = state.pay;
        if (mode === null) return;
        if (state.live === null && relance === null) {
          // ENVOIS-BORNES-1 — no payment kept and no price yet: ask the price
          // again, on the journey she resumed (it lands back on this card).
          if (repriseEnvoi !== null) void demanderLePrix(false, false, repriseEnvoi);
          return;
        }
        state.envoiCoupe = false;
        state.apresRenvoi = true;
        state.screen = 'C5';
        passerLaCommande(mode, generation, true);
        return;
      }
      // — C6 (SP3.3c) —
      //
      // « VÉRIFIER À NOUVEAU » — ONE read, on her word, after the automatic
      // ones stopped. It does not restart the schedule: she asked once, she
      // gets one answer, and the button stays if the answer is still « we are
      // waiting ». That is the shape that respects a metered connection.
      case 'verifier-paiement': {
        const id = state.orderId;
        if (id === null) return;
        state.relance = false;
        render();
        suivreLePaiement(id, generation, SUIVI_PAIEMENT_MS.length);
        return;
      }
      // « RÉESSAYER LE PAIEMENT » — a NEW attempt, and therefore a new order
      // command id (`state.essai` is part of its storage slot). Reusing the old
      // one would replay the first answer: the button would look like it worked
      // and nothing would have been retried. The PROVIDER key is untouched by
      // this — it belongs to the leg, is minted once server-side and is reused
      // across every retry, which is what stops a retry from collecting twice.
      case 'reessayer-paiement': {
        const mode = state.pay;
        if (mode === null) return;
        if (state.live === null && relance === null) {
          // ENVOIS-BORNES-1 — her failed order after a reload, with no payment
          // kept: a fresh price, which a failed order allows.
          if (init.quoteSource !== undefined && state.screen === 'C6' && state.confirmState === 'echec') prixApresEchec();
          return;
        }
        clearT();
        state.essai += 1;
        state.relance = false;
        /**
         * SHOW HER THE TAP LANDED, BEFORE ANYTHING IS ON THE WIRE.
         *
         * THE DEFECT THIS CLOSES, found re-reading this handler: without this
         * line the screen does not change at all until `commander` RESOLVES —
         * C6 keeps rendering « Le paiement n'a pas abouti. » with the retry
         * button still sitting under her thumb. On a Ouaga 2G link that is
         * several seconds of a dead tap on a money screen, and a dead tap on a
         * money screen gets tapped again.
         *
         * It goes back to C5's operator screen, which is where the FIRST
         * attempt already waits while its order request is in flight — so the
         * retry walks the same visual path as the attempt it is repeating,
         * rather than inventing a second waiting surface. `passerLaCommande`
         * renders it immediately and jumps to C6 on the answer.
         *
         * A SECOND TAP CANNOT DOUBLE-CHARGE, and that was checked rather than
         * assumed: the button is gone the instant this renders, and even a
         * racing tap only reaches `order-do.ts`'s « an order exists and its
         * payment has not failed » branch, which returns the order as it
         * stands — never a second order, never a second charge.
         */
        state.screen = 'C5';
        passerLaCommande(mode, generation);
        return;
      }
      // — C6 · C7 —
      case 'suivre':
        // BELT AND BRACES ON THE SAME LAW `renderC6` now enforces by omission
        // (verifier BLOCKER 1). The button is not rendered unless the payment is
        // confirmed; this makes the rule hold even if some future screen, or a
        // stray harness mount, emits the action anyway. A tracking timeline for
        // an unconfirmed payment is the first step of the walk that ended in a
        // revealed drop code.
        // FOLLOWING a delivery is NOT custody transfer, so this keeps SP3.3c's
        // rule and does NOT wait on the door leg. §6.3 governs the DROP CODE;
        // tracking an order whose product money is still owed is the whole
        // point of Option B — she tracks, the rider arrives, she inspects, she
        // pays, and only THEN does the code exist. (Caught by its own e2e: the
        // first version of this guard blocked the tracking screen too.)
        if (state.live !== null && state.confirmState !== 'confirmed') return;
        jump('C7', { step: Math.max(state.step, 1) });
        // VRAI-SUIVI — the real tracking starts watching the order the moment
        // it is on screen (bounded ladder; stops at livree or hands her the
        // manual check).
        demarrerSuivi();
        return;
      // PAYER-TOUT-1 — one article of the paid panier: its own order, its own
      // tracking, handed to the host with her read token (never through the DOM).
      case 'suivre-article': {
        const orderId = el.getAttribute('data-order') ?? '';
        const paye = init.panier?.payes().find((p) => p.orderId === orderId);
        if (paye === undefined || state.confirmState !== 'confirmed') return;
        init.panier?.onSuivre(paye.orderId, paye.buyerRef, paye.nom);
        return;
      }
      case 'simuler':
        // BELT AND BRACES on the renderer's own omission: the simulation must
        // never advance a REAL order's timeline, even if something emits the
        // action anyway — the real step derives from server facts and ignores
        // `state.step`, but a guard that costs one line keeps the invariant
        // even if that derivation ever changes.
        if (reel) return;
        state.step += 1; render(); return;
      // ── VRAI-SUIVI — the code, and the tracking's own manual check ────────
      case 'voir-code':
        // §6.3 — THE CODE COMES LAST, AFTER THE DOOR LEG IS PAID (founder,
        // 2026-08-21; audit A1/A2). On Option B the product is still owed at
        // the door (`doorLeg === 'due'`): the reveal road would only earn the
        // honest « pas encore » (the server withholds too, now), so « Voir mon
        // code » takes her to the DOOR — the SAME screen « Je suis à la porte »
        // opens — where she pays and the code reveals on confirmation. Full
        // prepay and an already-paid door keep the direct reveal below.
        if (porteOuverte() && state.confirmState === 'confirmed' && state.doorLeg === 'due') {
          // PORTE-ARRIVEE-1 (the founder's choice, 2026-12-16) — the
          // door, and its payment, open only once Séra records the rider at
          // her door; before that the tracking says when (the service refuses
          // the product leg too).
          if (reel && state.marques.arrivedAt === undefined) {
            state.codeALArrivee = true;
            render();
            return;
          }
          allerALaPorte();
          return;
        }
        // CODE-VISIBLE (2026-08-13): offered for the whole live delivery —
        // the arrival gate is gone; the REMISE ROUTE stays the sole reveal
        // authority, and the fetch goes out in the generation the jump opens.
        jump('C9');
        demanderLeCode();
        // ═══ THE WATCH FOLLOWS HER TO C9 (verifier MAJOR, 2026-08-12) ═══
        //
        // C9 is where she IS at the moment the delivery is proven: the rider is
        // at the door, she has opened her code to show him. `jump` bumps the
        // generation and kills the delivery watch, and nothing restarted it
        // here — so the rider took the remise, the server set `livree`, and her
        // screen went on showing the code for ever. She only ever reached the
        // closing screen by pressing back to C7 first, which is a road she has
        // no reason to take while holding her phone up to a stranger.
        //
        // The watch's own rule does the rest: when it proves `livree` it jumps
        // to C10 from wherever it is running.
        demarrerSuivi();
        return;
      case 'verifier-code':
        demanderLeCode();
        return;
      case 'verifier-suivi': {
        /**
         * REACHABLE AGAIN, and this is the way out of a frozen C7.
         *
         * It was dead for one commit: SUIVI-VIVANT made the ladder hold and
         * deleted the only `suiviRelance = true`, so `renderC7` could not emit
         * this action and a screen whose reads all failed had no control on it
         * at all. REDESIGN-R4 B43 offers « Actualiser le suivi » for the whole
         * live delivery; the run-of-refusals flag keeps it in reach while
         * another action leads.
         *
         * One read she asked for may cross a watch read already on the wire:
         * that one is dropped by the generation (one extra request, never a
         * second watch).
         *
         * It resumes at the HELD rung, not at the top: the ladder's early rungs
         * are for a parcel that has just started moving, and an order she has
         * been watching for an hour does not need them. And it clears the run,
         * so a service that has come back gets the full benefit of the hold
         * again rather than pausing after one more stumble.
         */
        const id = state.orderId;
        if (id === null || state.suiviEnLecture) return;
        // REDESIGN-R4 B43 — « Actualiser le suivi » is offered for the whole
        // live delivery now, so the watch may well be RUNNING when she taps:
        // it is stopped first (a fresh generation), and this read carries the
        // ladder on. One watch, never two side by side.
        clearT();
        state.suiviRelance = false;
        state.suiviEnLecture = true;
        render();
        suivreLaLivraison(id, generation, SUIVI_LIVRAISON_MS.length);
        return;
      }
      case 'suivi-terminer': {
        // « Terminer » — the phone forgets the finished order. The order itself
        // lives on the service; only the shortcut goes away.
        if (init.suivi?.oublier !== undefined) init.suivi.oublier();
        else if (state.orderId !== null) oublierCommande(state.orderId, localStorageOrUndefined());
        if (state.orderId !== null) oublierPorte(state.orderId, localStorageOrUndefined());
        state.termineeVue = true;
        if (init.onTerminee !== undefined) {
          // A host that wants to own the ending gets it (the shell uses this to
          // return to its own home) — unchanged.
          init.onTerminee();
          return;
        }
        // ═══ AND IT CLOSES (founder 2026-08-12: « make it close nicely and
        //     return to the initial state ») ═══
        //
        // Without a host hook this used to `render()` — repainting the very
        // screen she had just dismissed, so the one action on it appeared to do
        // nothing. She goes back to the beginning, and the ORDER'S OWN STATE is
        // cleared with her: leaving `orderId` and the marks behind would let a
        // later screen resurrect a delivery she has finished with.
        state.orderId = null;
        state.confirmeParServeur = false;
        state.montants = null;
        state.buyerRef = null;
        state.marques = {};
        state.livree = false;
        state.codeRemise = null;
        state.suiviRelance = false;
        state.suiviHorsPortee = false;
        state.suiviLuA = null;
        state.remboursement = null;
        // `problem` MUST NOT RIDE INTO HER NEXT ORDER (verifier BLOCKER,
        // 2026-08-12). Nothing else in this module ever clears it. If she
        // flagged a problem on THIS order and the delivery completed anyway,
        // the flag rode through « Terminer » into her next checkout and its
        // banner printed over an order that has none (until ECRANS-CLIENTE-1
        // it also withheld « Je suis à la porte » and « Voir mon code »). That
        // road exists only because this reset opened C1 as a destination, so
        // closing it belongs here.
        state.problem = false;
        jump('C1');
        return;
      }
      case 'porte':
        // The button stands only at arrival; a stale tap waits for the fact too.
        if (reel && state.marques.arrivedAt === undefined && state.doorLeg === 'due') return;
        allerALaPorte(); return;
      case 'signaler-c7':
        state.problem = true; render(); return;
      // B50 → B51 — from her code, the same problem choices as at the door.
      case 'signaler-c9':
        jump('C8', { door: 'report', reason: null }); return;
      // — C8 —
      case 'porte-bon':
        /**
         * ═══ THE DROP CODE NEVER REVEALS ON AN UNCONFIRMED PAYMENT ═══
         *
         * `leg2: 'confirmed'` is the single flag `renderC9` reveals on, so this
         * is the one line that decides whether « Le code de remise » appears.
         * §6.3: « the buyer enters the drop code last, after any door payment is
         * provider-confirmed. » Ten Laws #3: custody transfers only after
         * provider-confirmed payment of every due leg.
         *
         * ON THE REAL PATH (`state.live !== null`) THE ONLY EVIDENCE OF PAYMENT
         * IS THE ORDER'S OWN STATE, so that is what is read. The harness path
         * keeps its documented reachability levers (`?revealed=`,
         * `?demo-cliente=C9`) — it has no order to consult and it is labelled a
         * demo everywhere it is offered.
         */
        // ═══ SP4.2b — « TOUT EST BON » NOW BRANCHES ON WHAT SHE STILL OWES ═══
        //
        // The order must exist and be confirmed before anything at the door
        // happens at all. Then: money owed ⇒ COLLECT IT; nothing owed ⇒ the
        // reveal, still behind `revelationPermise`.
        if (porteOuverte() && state.confirmState !== 'confirmed') return;
        // COLIS-FOURNISSEUR-1 — a package's door is paid ONCE, for what she keeps.
        if (init.suivi?.colis !== undefined && state.doorLeg === 'due') {
          payerLeColis(generation);
          return;
        }
        if (porteHandle() !== null && state.doorLeg === 'due') {
          payerALaPorte(generation);
          return;
        }
        // `reel`, not `state.live !== null` (VRAI-SUIVI): the re-entry mount
        // has no live handle but is every bit a real buyer, and the harness
        // levers must not open for it. Reachable since PORTE-APRES-RECHARGE-1:
        // a reopened tracking offers « Je suis à la porte » when this phone
        // kept the order's holder.
        if (!revelationPermise(reel, state.confirmState, state.doorLeg)) return;
        // ═══ EVERY C9 ENTRY RESTARTS THE DELIVERY WATCH — the voir-code fix
        // (e6bcc54), owed on both of these roads too. `jump` kills the watch;
        // without the restart the server records `livree` and nobody reads it:
        // the code stands on screen for ever, no C10, no close. On C9 the
        // watch's own arrivedAt rule fetches her code, and its `livree` rule
        // ends the screen. (No-op on the demo path — `demarrerSuivi` holds on
        // `!reel`.)
        // A real order whose door is already paid (or never owed) goes straight
        // to her code: the operator's waiting screen below is the demo's, and
        // on a reopened road it would ask her PIN for money already collected
        // (verifier minor 3).
        if (state.pay === 'A' || reel) { jump('C9', { leg2: 'confirmed', step: 6 }); demarrerSuivi(); return; }
        state.door = 'accepted'; render();
        t1 = setTimeout(() => { jump('C9', { leg2: 'confirmed', step: 6, door: 'inspecting' }); demarrerSuivi(); }, 2600);
        return;
      // SP4.2b — a NEW attempt, and therefore a new command id, exactly as C6's
      // retry works. The provider key belongs to the LEG and is reused, so a
      // retry cannot collect twice. HER ORDER IS READ FIRST: the operator may
      // have confirmed while she waited, and then nothing is asked again — the
      // watch takes her to her code.
      case 'reessayer-porte': {
        const colisPorte = init.suivi?.colis !== undefined;
        const id = state.orderId;
        if (id === null || (!colisPorte && porteHandle() === null)) return;
        clearT();
        state.door = 'accepted';
        state.relancePorte = false;
        render();
        const gen = generation;
        const relancer = (): void => {
          state.essaiPorte += 1;
          if (colisPorte) payerLeColis(gen);
          else payerALaPorte(gen);
        };
        const lire = lireCommande();
        if (lire === null) {
          relancer();
          return;
        }
        void lire(id, state.buyerRef ?? '').then((r) => {
          if (gen !== generation) return;
          if (r.status === 'order' && r.order.doorLeg === 'paid') suivreLaPorte(id, gen, SUIVI_PAIEMENT_MS.length);
          else relancer();
        });
        return;
      }
      // « VÉRIFIER À NOUVEAU » at the door — ONE read, on her word, the C6 shape.
      case 'verifier-porte': {
        const id = state.orderId;
        if (id === null) return;
        state.relancePorte = false;
        render();
        suivreLaPorte(id, generation, SUIVI_PAIEMENT_MS.length);
        return;
      }
      case 'porte-probleme':
        state.door = 'report'; state.reason = null; render(); return;
      case 'motif':
        state.reason = el.getAttribute('data-motif'); render(); return;
      // ECRANS-CLIENTE-1 — the rider records the problem on his phone; hers
      // sends nothing. « Retour » brings back the inspection, « Le produit est conforme »
      // with it, and the tracking watch runs on untouched. A package's reading
      // of what the rider recorded stopped while she chose a reason, so it
      // starts again, as at the door.
      case 'retour-inspection':
        state.door = 'inspecting'; state.reason = null; render();
        if (init.suivi?.colis !== undefined) {
          if (tRendus) clearTimeout(tRendus);
          lireLesRendus(generation, 0);
        }
        return;
    }
  });

  /**
   * ═══ REPRISE-PWA — RESUME THE TAB'S JOURNEY (founder, 2026-08-13) ═══
   *
   * Each screen resumes through a road the flow ALREADY owns — never a bespoke
   * one, so every guard on those roads still guards:
   *
   *  · C3 — her fields come back; there is nobody to ask.
   *  · C4 · C5 · C6 — unrenderable without the server's price, so the resume
   *    ASKS AGAIN through `demanderLePrix` (reload-stable keys ⇒ the real
   *    service answers the same quote and her own hold/order replay). A
   *    refusal lands on the flow's own refusal surface. C6 then re-asks the
   *    ORDER: a payment in flight resumes as WAITING, never as paid.
   *  · C7 · C9 — the tracking needs no price: it polls through the
   *    order-scoped `init.reprise` ports (the « Ma commande » pair). Every
   *    entry restarts the delivery watch (the e6bcc54 law), and C9 re-asks the
   *    remise route for the code — the snapshot never carried it.
   *  · C8 resumes to C7, not C8: she re-enters her door through « Je suis à
   *    la porte », which a reload keeps only when this phone kept the door
   *    order's holder (`init.reprise.porte`, PORTE-APRES-RECHARGE-1) — never a
   *    « Le produit est conforme » that cannot complete. Her code stays one tap away
   *    (« Voir mon code », CODE-VISIBLE).
   *  · `livree` is NOT trusted from the snapshot: if the order finished while
   *    the tab was away, the restarted watch proves it and ends the screen
   *    (C10) by its own rule.
   */
  function reprendreParcours(r: Reprise): void {
    state.zone = r.zone;
    state.repere = r.repere;
    state.phone = r.phone;
    state.delivery = r.delivery;
    state.pay = r.pay;
    state.essai = r.essai;
    if (r.ecran === 'C3') {
      // Extras, not prefill: a resumed journey must never inherit the demo
      // zone/repère (the 2026-07-22 leak class) — what she typed, even empty,
      // wins last.
      // GEO-ACHAT-1 — the snapshot never carries a pin (no coordinates in
      // sessionStorage), so a resumed C3 opens on the quiet offer.
      jump('C3', { zone: r.zone, repere: r.repere, phone: r.phone, geo: 'repos', pin: null });
      return;
    }
    if (r.ecran === 'C4' || r.ecran === 'C5' || r.ecran === 'C6') {
      // The target screen AND the order linkage are claimed BEFORE the ask, so
      // the snapshot keeps naming a valid journey while the skeleton (or a
      // refusal) stands — a second refresh mid-ask resumes the same journey
      // instead of falling to C1. (`demanderLePrix`'s own « a new price is a
      // new checkout » reset still runs; the C6 resume tail restores after it.)
      state.screen = r.ecran;
      state.orderId = r.orderId;
      state.buyerRef = r.buyerRef;
      // ENVOIS-BORNES-1 — HER PAYMENT LEFT BEFORE THE RELOAD: no price is asked
      // again. A price asked now may have run out or be out of reach, and a
      // new one is a new order beside the one she may be paying. Her sent
      // payment lands on « Vérifier ma commande », which sends the command
      // the page kept; her order lands on its waiting screen, read with her
      // own token. The price is asked only where the page kept nothing to act
      // on (an older page, a storage that would not keep it).
      const envoye = r.ecran === 'C5' && r.envoi === true && r.pay !== null;
      const commande = r.ecran === 'C6' && r.orderId !== null && r.buyerRef !== null;
      if ((envoye || commande) && r.pay !== null) relance = init.reprise?.relance?.(r.pay) ?? null;
      if (envoye && relance !== null) {
        chargeEnvoyee = true;
        jump('C5', { zone: r.zone, repere: r.repere, phone: r.phone, delivery: r.delivery ?? 'today', pay: r.pay, envoiCoupe: true });
        return;
      }
      if (commande && r.orderId !== null && (relance !== null || init.reprise?.etatCommande !== undefined)) {
        chargeEnvoyee = true;
        jump('C6', { zone: r.zone, repere: r.repere, phone: r.phone, confirmState: 'attente', delivery: r.delivery ?? 'today', pay: r.pay, step: 1 });
        suivreLePaiement(r.orderId, generation, 0);
        return;
      }
      // An order sent before the reload stays « sent » while its price is
      // asked again, and its card stays owed: a second reload mid-ask keeps
      // it too, a retry included (an order exists, so only the card says so).
      if (r.envoi === true) {
        chargeEnvoyee = true;
        state.envoiCoupe = true;
      }
      prixPageVu = false;
      void demanderLePrix(false, false, r);
      return;
    }
    // C7 · C8 · C9 — the tracking road. The codec guarantees the linkage; the
    // guard is belt-and-braces against a future codec loosening.
    if (r.orderId === null || r.buyerRef === null) return;
    state.orderId = r.orderId;
    state.buyerRef = r.buyerRef;
    if (r.ecran === 'C9') {
      // The voir-code entry, verbatim: jump, ask the remise route for the
      // code, restart the watch (e6bcc54 — a C9 whose watch is dead shows the
      // code for ever, no C10, no close).
      jump('C9', { repere: r.repere, phone: r.phone });
      demanderLeCode();
      demarrerSuivi();
      return;
    }
    jump('C7', { step: Math.max(state.step, 1), repere: r.repere, phone: r.phone });
    demarrerSuivi();
  }

  // REPRISE-PWA — read BEFORE the first render: rendering C1 clears the slot
  // (C1 is the fresh start), so reading after would erase what we came for.
  const repriseAvant = init.reprise !== undefined ? lireReprise(init.reprise.storage, init.reprise.lien, cleReprise) : undefined;

  render();
  // VRAI-SUIVI — the re-entry mount opens ON the tracking, so its watch starts
  // with it: first read on the ladder's first rung, exactly as « Suivre ma
  // commande » starts it in-flow.
  if (init.suivi !== undefined && state.screen === 'C7') demarrerSuivi();
  // REPRISE-PWA — a matching snapshot resumes her journey instead of C1. Only
  // the plain signed entry (mounted at C1, no re-entry source) carries
  // `reprise`, so an explicit-screen mount can never be overridden by it.
  else if (repriseAvant !== undefined && startScreen === 'C1') reprendreParcours(repriseAvant);
  // RETOUR-ETAPES-1 — now her screen is the one she will see: the steps follow it.
  montageFini = true;
  alignerHistoire();

  return arreter;
}

export { SUIVI_STEPS };
