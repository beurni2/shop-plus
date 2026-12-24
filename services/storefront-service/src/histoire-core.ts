import { PlatformEventSchema, type OrderPackage, type SettlementObligation } from '@platform/contracts';
import { lireRefusCourse, type DoorLegState, type GroupPaymentShares, type RefusCourse } from '@shop-plus/commerce-core';
import { AUTRE, MOTS_HISTOIRE } from './histoire-mots.js';
import { chargeFaultOf, type OrderInput, type OrderOrigin } from './order-core.js';

/**
 * HISTOIRE-COMMANDE-1 — ONE ORDER'S WHOLE STORY, for the founder's console.
 *
 * Execution Contract §8, item 8: « A support agent can reconstruct any
 * transaction from the correlation chain. » Everything here is already kept by
 * the order; this file only names it, puts it in the order it happened, and
 * says where each message to the other apps stands.
 *
 * BUILT FIELD BY FIELD, never a spread: her phone, area, landmark, map point,
 * recording, order token and handover code, the provider's keys and
 * references, and the words of a reseller's appeal never enter an answer. The
 * sandbox provider's references are made of its keys, so a reference joins
 * this answer only with a real provider's.
 *
 * SAID IN CLOSED WORDS: every code a person will read is one of
 * `MOTS_HISTOIRE`, or `autre` when a record or another app says one those
 * lists do not hold.
 */

const RAISONS = MOTS_HISTOIRE.raison;

/** The word as its closed list holds it, or `autre`. */
const mot = (liste: readonly string[], v: string): string => (liste.includes(v) ? v : AUTRE);

export interface FaitHistoire {
  /** The instant given by whoever saw it happen, or null when the stored one does not read. */
  readonly le: string | null;
  readonly fait: (typeof MOTS_HISTOIRE.fait)[number];
  /** Francs, copied from the record: asked, confirmed, or going back to her. */
  readonly montant?: number;
  /** Francs kept from her refund: the delivery fee, on a refusal of hers. */
  readonly retenu?: number;
  /** How a payment the order asked for was answered. */
  readonly issue?: string;
  /** Why; which words, by fact: `MOTS_HISTOIRE.raison`. */
  readonly raison?: string;
  /** On a refusal at the door or at the supplier's: whose fault Séra recorded. */
  readonly faute?: string;
}

type NomMessage = (typeof MOTS_HISTOIRE.message.message)[number];

/** One message this order sends, as its own row says it stands. */
export interface MessageHistoire {
  readonly message: NomMessage;
  readonly etat: string;
  readonly essais: number;
  readonly livreLe?: string;
  readonly reponse?: string;
  readonly raison?: string;
}

/** What every message row carries beside its cargo; the cargo is never read here. */
export interface RangMessage {
  readonly status?: string;
  readonly attempts?: number;
  readonly deliveredAt?: string;
  readonly outcome?: string;
  readonly reason?: string;
}

/** A payment ask, checkout or door, as it was recorded. */
interface TentativeLue {
  readonly requestedAt: string;
  readonly amount: number;
  readonly outcome: string;
}

/**
 * What the payment made for several keeps of ONE of its orders at the door: a
 * package has one door payment for the articles she keeps, asked by that
 * object, never by the order.
 */
export interface PorteDuGroupe {
  readonly tentatives: readonly TentativeLue[];
  /** A door payment closed, then confirmed after all: it pays for no article, and all of it goes back to her. */
  readonly retours: readonly { readonly recuLe: string; readonly montant: number; readonly renduLe?: string }[];
}

export interface SourcesHistoire {
  readonly origin: OrderOrigin;
  readonly etat: string;
  readonly porte: DoorLegState;
  readonly chaine: { readonly quote_id: string; readonly reservation_id?: string; readonly payment_attempt_id?: string };
  readonly tentativesFinies: readonly string[];
  readonly journal: readonly OrderInput[];
  readonly dus: readonly SettlementObligation[];
  readonly tentatives: readonly TentativeLue[];
  readonly tentativesPorte: readonly TentativeLue[];
  /** Absent when this order never entered a package's door payment; null when that payment did not answer. */
  readonly porteDuGroupe?: PorteDuGroupe | null;
  readonly preparation?: { readonly acceptedAt?: string; readonly readyAt?: string };
  readonly trajet?: { readonly departedAt?: string; readonly arrivedAt?: string };
  readonly refusFournisseurLe?: string;
  readonly colisPerduLe?: string;
  /** Séra's refused-course event, as it arrived. */
  readonly refusSera?: unknown;
  readonly remboursement?: {
    readonly ouvertLe: string;
    readonly decision: string;
    readonly refus: RefusCourse | null;
    readonly retenu: number;
    readonly lignes: readonly { readonly legType: string; readonly amount: number }[];
  };
  readonly aVerifier: readonly { readonly classe: string; readonly le: string | null }[];
  /** « À vérifier » lines the order's record had no room to keep. */
  readonly aVerifierCoupees: number;
  readonly effaceLe?: string;
  readonly messages: readonly (readonly [NomMessage, RangMessage | undefined])[];
}

export interface Histoire {
  readonly orderId: string;
  readonly etat: string;
  /** Where the payment at her door stands: nothing due, due, or paid. */
  readonly porte: DoorLegState;
  /** Execution Contract §6, name for name; null where the order holds none yet. */
  readonly chaine: {
    readonly correlation_id: string;
    readonly quote_id: string;
    readonly reservation_id: string | null;
    readonly payment_attempt_id: string | null;
    readonly prior_payment_attempt_ids: readonly string[];
    readonly order_id: string;
    readonly package_id: string | null;
    readonly delivery_task_id: string | null;
    readonly validation_id: string | null;
    readonly settlement_obligation_ids: readonly string[];
    /** No payout exists yet: always null until payouts are built. */
    readonly provider_payout_id: null;
  };
  /** The orders she paid for in the same payment, this one among them, and that payment's one sum; null when paid alone. */
  readonly payeeAvec: { readonly groupId: string; readonly orderIds: readonly string[]; readonly montant: number } | null;
  readonly colis: OrderPackage | null;
  readonly dus: readonly { readonly pour: string; readonly montant: number; readonly etat: string; readonly retenues: readonly string[] }[];
  readonly faits: readonly FaitHistoire[];
  /** How many « à vérifier » lines the record had no room to keep: the story says so rather than look whole. */
  readonly aVerifierCoupees: number;
  /** True when her package's door payment did not answer: the story says so rather than look whole. */
  readonly porteNonLue: boolean;
  readonly messages: readonly MessageHistoire[];
}

/** One time format, whichever clock wrote it; what does not read as a time is null. */
function instant(t: unknown): string | null {
  if (typeof t !== 'string') return null;
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** A stored event's instant and body. It was admitted when it was logged; one that no longer reads says nothing. */
function lireEvenement(event: unknown): { le: string | null; corps: Record<string, unknown> } {
  const lu = PlatformEventSchema.safeParse(event);
  return lu.success ? { le: instant(lu.data.envelope.serverTime), corps: lu.data.payload as Record<string, unknown> } : { le: null, corps: {} };
}

const texte = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** The log's entries that carry the provider's own instant. */
const DU_PRESTATAIRE: ReadonlySet<OrderInput['kind']> = new Set([
  'provider',
  'group_provider',
  'provider_apres_echec',
  'door_provider',
  'door_group_provider',
  'refund_provider',
]);

/** A place in the story just after an instant: places sort as text. */
const apres = (le: string): string => `${le}+`;

/** What the provider confirmed for THIS order: its own sum, or its share of a payment made for several. */
function montantRecu(orderId: string, corps: Record<string, unknown>, parts?: GroupPaymentShares): { montant?: number } {
  const v = parts === undefined ? corps['amount'] : parts.parts.find((p) => p.orderId === orderId)?.amount;
  return typeof v === 'number' ? { montant: v } : {};
}

/** One entry of the order's log, told; the entries a payment ask already tells are left to it. */
function faitDuJournal(orderId: string, e: OrderInput): FaitHistoire | undefined {
  switch (e.kind) {
    case 'fail':
      // The rule book has three words for why; the order writes the true cause in the entry's id when it ended the attempt itself.
      return { le: instant(e.serverTime), fait: 'paiement_echoue', raison: mot(RAISONS.paiement_echoue, chargeFaultOf(e.command_id) ?? e.reason) };
    case 'confirm':
      return { le: instant(e.serverTime), fait: 'commande_confirmee' };
    case 'provider':
    case 'group_provider': {
      const { le, corps } = lireEvenement(e.event);
      return { le, fait: 'paiement_confirme', ...montantRecu(orderId, corps, e.kind === 'group_provider' ? e.groupe : undefined) };
    }
    case 'provider_apres_echec': {
      const { le, corps } = lireEvenement(e.event);
      return { le, fait: 'paiement_recu_apres_echec', ...montantRecu(orderId, corps, e.groupe) };
    }
    case 'door_provider':
    case 'door_group_provider': {
      const { le, corps } = lireEvenement(e.event);
      return { le, fait: 'paiement_porte_confirme', ...montantRecu(orderId, corps, e.kind === 'door_group_provider' ? e.collecte : undefined) };
    }
    case 'refund_provider': {
      const { le, corps } = lireEvenement(e.event);
      return { le, fait: 'remboursement_confirme', ...montantRecu(orderId, corps) };
    }
    case 'eligibility':
      return { le: lireEvenement(e.event).le, fait: 'livraison_validee' };
    case 'related_party':
      return { le: instant(e.decision.decidedAt), fait: 'lien_proche_decide', raison: mot(RAISONS.lien_proche_decide, e.decision.outcome) };
    case 'related_party_appeal':
      return { le: instant(e.appeal.at), fait: 'lien_proche_conteste' };
    case 'related_party_resolution':
      return { le: instant(e.resolution.at), fait: 'lien_proche_tranche', raison: mot(RAISONS.lien_proche_tranche, e.resolution.outcome) };
    case 'advance':
    case 'retry':
      return undefined;
  }
}

/** Séra's refused course, told: at the supplier's before the road, or at her door. */
function faitRefus(event: unknown): FaitHistoire {
  const { le, corps } = lireEvenement(event);
  const refus = lireRefusCourse(corps);
  const fait = refus?.nature === 'refus_enlevement' ? 'enlevement_refuse' : 'livraison_refusee';
  return {
    le,
    fait,
    ...(refus !== undefined ? { raison: refus.nature } : {}),
    ...(refus !== undefined && 'faultClass' in refus ? { faute: mot(MOTS_HISTOIRE.faute, refus.faultClass) } : {}),
  };
}

function messageDe(message: NomMessage, r: RangMessage): MessageHistoire {
  const mots = MOTS_HISTOIRE.message;
  return {
    message,
    etat: mot(mots.etat, r.status ?? AUTRE),
    essais: r.attempts ?? 0,
    ...(r.deliveredAt !== undefined ? { livreLe: r.deliveredAt } : {}),
    ...(r.outcome !== undefined ? { reponse: mot(mots.reponse, r.outcome) } : {}),
    ...(r.reason !== undefined ? { raison: mot(mots.raison, r.reason) } : {}),
  };
}

/**
 * Her recording's erase, asked of Boutik+'s media, as one more message: never
 * the recording's reference, media's own word for a refusal, nor which order
 * of her payment still keeps it.
 */
export function rangDeLaNote(r: { readonly status: string; readonly attempts: number; readonly effaceLe?: string } | undefined): RangMessage | undefined {
  if (r === undefined) return undefined;
  const { attempts } = r;
  switch (r.status) {
    case 'efface':
      return { status: 'delivered', attempts, ...(r.effaceLe !== undefined ? { deliveredAt: r.effaceLe } : {}) };
    case 'refusee':
      return { status: 'delivered', attempts, outcome: 'refused' };
    case 'au_dernier':
      return { status: 'abandoned', attempts, reason: 'note_gardee_par_une_autre_commande' };
    default:
      return { status: r.status, attempts };
  }
}

export function composerHistoire(s: SourcesHistoire): Histoire {
  const orderId = s.origin.orderId;
  const faits: FaitHistoire[] = [{ le: instant(s.origin.createdAt), fait: 'commande_creee' }];
  // « pending » is said only while the answer is awaited. Paid with others, an order hears
  // only that the one payment failed, never that it was accepted: it never says it waits.
  const demandes = (fait: 'paiement_demande' | 'paiement_porte_demande', tentatives: readonly TentativeLue[], attendue: boolean): void =>
    tentatives.forEach((t, i) => {
      const sansReponse = t.outcome === 'pending' && !(attendue && i === tentatives.length - 1);
      faits.push({ le: instant(t.requestedAt), fait, montant: t.amount, ...(sansReponse ? {} : { issue: mot(MOTS_HISTOIRE.issue, t.outcome) }) });
    });
  demandes('paiement_demande', s.tentatives, s.etat === 'payment_pending' && s.origin.groupe === undefined);
  /**
   * WHERE A FACT STANDS, when its own instant cannot say. The provider stamps
   * what it confirms on its own clock, before its message travels, so by that
   * instant alone money could be told before the end it came after. The order
   * logs what it hears in the order it hears it: such a fact stands between
   * the entries of ours around it, after what it answers, and before the
   * refund it opened. The instant shown stays the provider's.
   */
  const places = new Map<FaitHistoire, string>();
  const place = (f: FaitHistoire): string | null => places.get(f) ?? f.le;
  const demandesPorte = [...s.tentativesPorte, ...(s.porteDuGroupe?.tentatives ?? [])];
  const demandeePorte = instant(demandesPorte.at(-1)?.requestedAt);
  const rembourseLe = instant(s.remboursement?.ouvertLe);
  const lus = s.journal.map((e) => {
    const fait = faitDuJournal(orderId, e);
    return { e, fait, aNous: DU_PRESTATAIRE.has(e.kind) ? null : 'serverTime' in e ? instant(e.serverTime) : (fait?.le ?? null) };
  });
  let avant = '';
  lus.forEach(({ e, fait, aNous }, i) => {
    if (aNous !== null) avant = aNous;
    if (fait === undefined) return;
    faits.push(fait);
    if (fait.le === null || !DU_PRESTATAIRE.has(e.kind)) return;
    // A paid door is never asked again, so its last ask came before; a refund is confirmed once opened.
    const repond = e.kind === 'refund_provider' ? rembourseLe : e.kind.startsWith('door_') ? demandeePorte : null;
    const plusTot = [avant, ...(repond === null ? [] : [apres(repond)])];
    const plusTard = [
      lus.slice(i + 1).find((x) => x.aNous !== null)?.aNous ?? null,
      e.kind === 'provider_apres_echec' && s.remboursement?.refus?.nature === 'paiement_apres_echec' ? rembourseLe : null,
    ];
    let la = fait.le;
    for (const t of plusTard) if (t !== null && t < la) la = t;
    for (const t of plusTot) if (t > la) la = t;
    places.set(fait, la);
  });
  if (s.preparation?.acceptedAt !== undefined) faits.push({ le: instant(s.preparation.acceptedAt), fait: 'fournisseur_accepte' });
  if (s.preparation?.readyAt !== undefined) faits.push({ le: instant(s.preparation.readyAt), fait: 'colis_pret' });
  if (s.refusFournisseurLe !== undefined) faits.push({ le: instant(s.refusFournisseurLe), fait: 'fournisseur_refuse' });
  if (s.trajet?.departedAt !== undefined) faits.push({ le: instant(s.trajet.departedAt), fait: 'livreur_parti' });
  if (s.trajet?.arrivedAt !== undefined) faits.push({ le: instant(s.trajet.arrivedAt), fait: 'livreur_arrive' });
  demandes('paiement_porte_demande', demandesPorte, s.porte === 'due');
  for (const r of s.porteDuGroupe?.retours ?? []) {
    faits.push({ le: instant(r.recuLe), fait: 'paiement_porte_ferme_recu', montant: r.montant });
    if (r.renduLe !== undefined) faits.push({ le: instant(r.renduLe), fait: 'paiement_porte_ferme_rendu', montant: r.montant });
  }
  if (s.refusSera !== undefined) faits.push(faitRefus(s.refusSera));
  if (s.colisPerduLe !== undefined) faits.push({ le: instant(s.colisPerduLe), fait: 'colis_perdu' });
  if (s.remboursement !== undefined) {
    const r = s.remboursement;
    const raison = mot(RAISONS.remboursement_ouvert, r.decision === 'ouvert' && r.refus !== null ? r.refus.nature : r.decision);
    const montant = (lignes: typeof r.lignes): number => lignes.reduce((somme, l) => somme + l.amount, 0);
    // A payment at her door confirmed once the refund was open joined it then, for its own sum.
    const porte = faits.find((f) => f.fait === 'paiement_porte_confirme');
    const porteLa = porte === undefined ? null : place(porte);
    const apresCoup = porteLa !== null && rembourseLe !== null && porteLa > rembourseLe ? r.lignes.filter((l) => l.legType === 'door') : [];
    faits.push({
      le: rembourseLe,
      fait: 'remboursement_ouvert',
      montant: montant(r.lignes.filter((l) => !apresCoup.includes(l))),
      ...(r.retenu > 0 ? { retenu: r.retenu } : {}),
      raison,
    });
    if (porte !== undefined && porteLa !== null && apresCoup.length > 0) {
      const rejoint: FaitHistoire = { le: porte.le, fait: 'remboursement_ouvert', montant: montant(apresCoup), raison };
      places.set(rejoint, porteLa);
      faits.push(rejoint);
    }
  }
  for (const v of s.aVerifier) {
    const fait: FaitHistoire = { le: v.le, fait: 'a_verifier', raison: mot(RAISONS.a_verifier, v.classe) };
    // An alert the provider's word raised carries that word's instant: it stands with it.
    const cause = [...places].find(([f]) => f.le === v.le)?.[1];
    if (cause !== undefined) places.set(fait, cause);
    faits.push(fait);
  }
  if (s.effaceLe !== undefined) faits.push({ le: instant(s.effaceLe), fait: 'coordonnees_effacees' });
  // Facts of one place keep the order they were told in; one with no instant comes last.
  faits.sort((a, b) => {
    const [x, y] = [place(a), place(b)];
    return x === y ? 0 : x === null ? 1 : y === null ? -1 : x < y ? -1 : 1;
  });

  // Séra names its delivery in the message that ends it: delivered, or refused.
  const fins = s.journal.flatMap((e) => (e.kind === 'eligibility' ? [lireEvenement(e.event).corps] : []));
  if (s.refusSera !== undefined) fins.push(lireEvenement(s.refusSera).corps);
  const premier = (cle: string): string | null => fins.map((c) => texte(c[cle])).find((v) => v !== null) ?? null;

  return {
    orderId,
    etat: mot(MOTS_HISTOIRE.etat, s.etat),
    porte: s.porte,
    chaine: {
      correlation_id: s.origin.correlationId,
      quote_id: s.chaine.quote_id,
      reservation_id: s.chaine.reservation_id ?? null,
      payment_attempt_id: s.chaine.payment_attempt_id ?? null,
      prior_payment_attempt_ids: [...s.tentativesFinies],
      order_id: orderId,
      package_id: s.origin.colis?.packageId ?? null,
      delivery_task_id: premier('task_id'),
      validation_id: premier('validation_id'),
      settlement_obligation_ids: s.dus.map((d) => `${orderId}:${d.party}`),
      provider_payout_id: null,
    },
    payeeAvec:
      s.origin.groupe === undefined
        ? null
        : {
            groupId: s.origin.groupe.groupId,
            orderIds: s.origin.groupe.parts.map((p) => p.orderId),
            montant: s.origin.groupe.parts.reduce((somme, p) => somme + p.amount, 0),
          },
    colis: s.origin.colis ?? null,
    dus: s.dus.map((d) => ({
      pour: d.party,
      montant: d.amount,
      etat: mot(MOTS_HISTOIRE.du.etat, d.state),
      retenues: d.holds.map((h) => mot(MOTS_HISTOIRE.du.retenues, h)),
    })),
    faits,
    aVerifierCoupees: s.aVerifierCoupees,
    porteNonLue: s.porteDuGroupe === null,
    messages: s.messages.flatMap(([message, rang]) => (rang === undefined ? [] : [messageDe(message, rang)])),
  };
}
