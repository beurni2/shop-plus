/**
 * REDESIGN-R4 phase 3 (R21, R22, R25) — what is true of each product on HER
 * shop, said once, so the hub's counts, its filter and the product page read
 * the same answer.
 *
 * Two facts stay apart (R21: « status and sync separate »; R22: « availability
 * and synchronization separately »): what the SUPPLY says of the product (in
 * stock, sold out, not offered right now, or not read) and what her PHONE
 * still holds for it (an add or a removal waiting for the network). Neither
 * hides the other: a sold-out product with a removal waiting is both.
 *
 * « retire » means the supply read answered and the product was not in it: the
 * supplier took it off, or its offer is too old to sell. That needs a read that
 * answered; without one the product is « inconnu », never called unavailable
 * on a guess (R25: no false stock claim either way). An unknown product stays
 * on her list under « Tous » (R22: an unresolved product is never dropped from
 * her management), in no choice about stock: it is neither on sale nor off.
 */
import type { Offer } from './offers';

export type Dispo = 'disponible' | 'epuise' | 'retire' | 'inconnu';
export type AttenteProduit = 'ajout' | 'retrait' | null;
export interface EtatProduit {
  readonly dispo: Dispo;
  readonly attente: AttenteProduit;
}
export type FiltreVitrine = 'tous' | 'disponibles' | 'indisponibles' | 'attente';
export const FILTRES_VITRINE: readonly FiltreVitrine[] = ['tous', 'disponibles', 'indisponibles', 'attente'];

export function etatProduit(p: {
  readonly offre: Offer | undefined;
  readonly attente: AttenteProduit;
  /** The supply list answered at least once (an older answer still counts: its age is told apart). */
  readonly listeLue: boolean;
}): EtatProduit {
  const dispo: Dispo =
    p.offre === undefined ? (p.listeLue ? 'retire' : 'inconnu') : p.offre.available > 0 ? 'disponible' : 'epuise';
  return { dispo, attente: p.attente };
}

/** A product she cannot sell today: no new sale may start from it (R25). */
export const estIndisponible = (d: Dispo): boolean => d === 'epuise' || d === 'retire';

export function dansFiltre(e: EtatProduit, f: FiltreVitrine): boolean {
  switch (f) {
    case 'tous':
      return true;
    case 'disponibles':
      return e.dispo === 'disponible';
    case 'indisponibles':
      return estIndisponible(e.dispo);
    case 'attente':
      return e.attente !== null;
  }
}

export function compterFiltres(etats: readonly EtatProduit[]): Record<FiltreVitrine, number> {
  const n: Record<FiltreVitrine, number> = { tous: 0, disponibles: 0, indisponibles: 0, attente: 0 };
  for (const e of etats) for (const f of FILTRES_VITRINE) if (dansFiltre(e, f)) n[f] += 1;
  return n;
}
