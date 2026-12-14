/**
 * REDESIGN-R4 phase 5a (R49-R51) — her sales as rows she can filter and open.
 *
 * It reads the SAME rows « Mes ventes » and « Mes gains » already read (one
 * fetch, `use-ventes-reelles.ts`) and decides three things, here where they
 * can be tested whole:
 *
 * - WHICH ROW IS IN WHICH FILTER. « En cours » and « Livrées » are the sales
 *   that still carry her gain; « Incidents » are the ones that do not, said as
 *   what they are: stopped before delivery, refunded to the buyer, or held for
 *   a check (§6.5). Those three used to leave the list and live on a notice
 *   line; R49 gives each its own row and its own chip instead, so she can open
 *   one and read why. Such a row carries NO figure: an ended sale has no gain,
 *   and a held one is not hers while it is held (its page names the amount set
 *   aside, under the hold's own words, as « Mes gains » already does).
 * - THE COUNTS beside each filter, only when the read is whole. A count from a
 *   list that is partial, or stopped at its ceiling, would be a number about
 *   sales nobody read (R49: « counts require complete reads »).
 * - WHAT ONE SALE'S PAGE MAY SAY (R50/R51): only facts the row carries. The
 *   wire has no supplier, no buyer, no address and no payout, so none can be
 *   shown; the payout step is said to be not in place yet, never « 0 » and
 *   never « reçu ».
 *
 * It computes no franc: the only money is `resellerNet`, copied from the wire
 * (SP-I04), and it is shown first on every row and page that still carries it
 * (his card « Keep her gain first »).
 */

import type { FeedVente } from './feed-service';
import { etatKeyPour } from './feed-model';
import { etatDeLaVente, finSansGain, lienRetenu, type EtatGain } from './gains-model';

export type FiltreVentes = 'toutes' | 'en_cours' | 'livrees' | 'incidents';
export const FILTRES_VENTES: readonly FiltreVentes[] = ['toutes', 'en_cours', 'livrees', 'incidents'];

/**
 * Why a sale no longer carries her gain. A held sale whose check ended in a
 * violation (§6.5) is not « en vérification » any more: the check is over and
 * the gain will not be paid, so it is its own incident (as « Mes gains »
 * already words it, `gains-screen.ts`).
 */
export type Incident = 'arretee' | 'remboursee' | 'retenue' | 'non_versee';

export type TonVente = 'ink' | 'ok' | 'bad' | 'warn';

export interface VenteR4 {
  readonly orderId: string;
  /** The product version the buyer bought: her app may know its name. */
  readonly pid: string;
  readonly createdAt: string;
  readonly etatKey: string;
  readonly ton: TonVente;
  /** HER NET, copied — or null on an incident, which carries no gain. */
  readonly netFcfa: number | null;
  readonly categorie: Exclude<FiltreVentes, 'toutes'>;
  readonly incident?: Incident;
}

const INCIDENT_CHIP: Readonly<Record<Incident, { readonly etatKey: string; readonly ton: TonVente }>> = {
  arretee: { etatKey: 'ventes.etat_arretee', ton: 'bad' },
  remboursee: { etatKey: 'ventes.etat_remboursee', ton: 'bad' },
  retenue: { etatKey: 'ventes.etat_retenue', ton: 'warn' },
  non_versee: { etatKey: 'ventes.etat_non_versee', ton: 'bad' },
};

export function incidentDe(r: FeedVente): Incident | null {
  const fin = finSansGain(r);
  if (fin === 'remboursee') return 'remboursee';
  if (fin === 'refusee') return 'arretee';
  if (!lienRetenu(r)) return null;
  return r.lienProche?.resolution === 'violation' ? 'non_versee' : 'retenue';
}

/**
 * The rows her list shows, newest first. A row that is none of a confirmed
 * sale, an ended sale or a held sale is NOT here: it is the « Des lignes
 * reçues ne sont pas des ventes » notice the existing model already says.
 */
export function ventesR4(rows: readonly FeedVente[]): readonly VenteR4[] {
  const out: VenteR4[] = [];
  for (const r of rows) {
    const incident = incidentDe(r);
    if (incident !== null) {
      out.push({
        orderId: r.orderId,
        pid: r.productVersionId,
        createdAt: r.createdAt,
        ...INCIDENT_CHIP[incident],
        netFcfa: null,
        categorie: 'incidents',
        incident,
      });
      continue;
    }
    if (r.state !== 'confirmed') continue;
    out.push({
      orderId: r.orderId,
      pid: r.productVersionId,
      createdAt: r.createdAt,
      etatKey: etatKeyPour(r),
      ton: r.livree === true ? 'ok' : 'ink',
      netFcfa: r.resellerNet,
      categorie: r.livree === true ? 'livrees' : 'en_cours',
    });
  }
  return out.sort((a, b) => (a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1));
}

export function filtrerVentes(ventes: readonly VenteR4[], filtre: FiltreVentes): readonly VenteR4[] {
  return filtre === 'toutes' ? ventes : ventes.filter((v) => v.categorie === filtre);
}

/** How many rows each filter holds — or null when the read is not whole. */
export function comptesVentes(ventes: readonly VenteR4[], complet: boolean): Readonly<Record<FiltreVentes, number>> | null {
  if (!complet) return null;
  return {
    toutes: ventes.length,
    en_cours: ventes.filter((v) => v.categorie === 'en_cours').length,
    livrees: ventes.filter((v) => v.categorie === 'livrees').length,
    incidents: ventes.filter((v) => v.categorie === 'incidents').length,
  };
}

/** One line of « Faits de cette vente »: a label and what the row proves. */
export interface FaitVente {
  readonly libelleKey: string;
  readonly valeurKey: string;
}

export type GainVente =
  /** Her net stands, on this step of the ladder. */
  | { readonly kind: 'net'; readonly netFcfa: number; readonly etapeKey: string }
  /** Ended before delivery, refunded, or a check that ended in a violation: no gain on this sale. */
  | { readonly kind: 'aucun' }
  /** Held for a check (§6.5): set aside, said with the words « Mes gains » uses for it, never as her gain. */
  | { readonly kind: 'retenu'; readonly netFcfa: number };

export interface DetailVente {
  readonly orderId: string;
  readonly pid: string;
  readonly createdAt: string;
  readonly gain: GainVente;
  readonly faits: readonly FaitVente[];
  /** R51 — the card that says why this sale needs her attention, when it does. */
  /** `retenue`: the sale has its own held-gain page (R54) — an open check, or one that ended in a violation. */
  readonly attention?: { readonly titreKey: string; readonly texteKey: string; readonly retenue: boolean };
}

const ETAPE_KEY: Readonly<Partial<Record<EtatGain, string>>> = {
  Projected: 'gains.projected_titre',
  Locked: 'gains.locked_titre',
  Eligible: 'gains.eligible_titre',
};

function paiement(r: FeedVente): string {
  if (r.state === 'refunded') return 'ventes.fait_paiement_rembourse';
  if (r.porteDue === true) return 'ventes.etat_livraison_payee';
  return r.state === 'confirmed' ? 'ventes.fait_paiement_confirme' : 'ventes.fait_paiement_attente';
}

function preparation(r: FeedVente, finie: boolean): string {
  if (r.readyAt !== undefined) return 'ventes.fait_preparation_prete';
  if (r.acceptedAt !== undefined) return 'ventes.fait_preparation_en_cours';
  // An ended sale will get no news from the supplier: « pas encore » would promise some.
  return finie ? 'ventes.fait_preparation_aucune' : 'ventes.fait_preparation_rien';
}

function livraison(r: FeedVente, finie: boolean): string {
  if (r.livree === true) return 'ventes.fait_livraison_livree';
  if (r.refusee === true) return 'ventes.fait_livraison_arretee';
  // An ended sale with no delivery fact: « pas encore » would promise one.
  return finie ? 'ventes.fait_livraison_aucune' : 'ventes.fait_livraison_pas_encore';
}

/** R50 — everything one sale's page may say, from its row alone. */
export function detailVente(r: FeedVente): DetailVente {
  const incident = incidentDe(r);
  const finie = incident === 'arretee' || incident === 'remboursee';
  const faits: FaitVente[] = [
    { libelleKey: 'ventes.fait_paiement', valeurKey: paiement(r) },
    { libelleKey: 'ventes.fait_preparation', valeurKey: preparation(r, finie) },
    { libelleKey: 'ventes.fait_livraison', valeurKey: livraison(r, finie) },
  ];
  const etat = etatDeLaVente(r);
  const etapeKey = etat === null ? undefined : ETAPE_KEY[etat];
  // Only a gain that stands has a payout step to speak of, and it is not in place yet.
  if (incident === null && etapeKey !== undefined) faits.push({ libelleKey: 'ventes.fait_versement', valeurKey: 'ventes.fait_versement_absent' });
  const gain: GainVente =
    incident === 'retenue'
      ? { kind: 'retenu', netFcfa: r.resellerNet }
      : finie || incident === 'non_versee' || etapeKey === undefined
        ? { kind: 'aucun' }
        : { kind: 'net', netFcfa: r.resellerNet, etapeKey };
  const attention =
    incident === 'arretee'
      ? { titreKey: 'ventes.attention_arretee_titre', texteKey: 'ventes.attention_arretee_texte', retenue: false }
      : incident === 'remboursee'
        ? { titreKey: 'ventes.attention_remboursee_titre', texteKey: 'ventes.attention_remboursee_texte', retenue: false }
        : incident === 'retenue'
          ? { titreKey: 'ventes.attention_retenue_titre', texteKey: 'gains.lien_proche_texte', retenue: true }
          : incident === 'non_versee'
            ? { titreKey: 'ventes.attention_non_versee_titre', texteKey: 'gains.lien_proche_refusee', retenue: true }
            : undefined;
  return {
    orderId: r.orderId,
    pid: r.productVersionId,
    createdAt: r.createdAt,
    gain,
    faits,
    ...(attention === undefined ? {} : { attention }),
  };
}

/**
 * Net-first descriptor for the R49 row (SP-I04/SP-I12): ONE money figure, her
 * net, and an incident row carries none at all.
 */
export function venteR4Surface(): { surface: string; moneyFieldsInRenderOrder: string[] } {
  return { surface: 'ventes-r4-row', moneyFieldsInRenderOrder: ['resellerNet'] };
}
