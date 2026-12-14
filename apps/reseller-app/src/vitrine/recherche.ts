/**
 * REDESIGN-R4 R11/R12 — her search and her filters over the products ALREADY
 * READ. Nothing here asks the service: the search looks only inside the list
 * on her screen (the screen says so), and every filter is a plain yes/no on a
 * fact the offer carries. No ranking, no scoring, no reordering — the list
 * keeps the service's order (Law 5).
 */

import type { Offer } from './offers';

/** The two filters of the « Filtres » sheet. The rayon stays the chips' own state. */
export interface FiltresOpp {
  /** Only the products she can sell today (`available` above zero). */
  readonly dispo: boolean;
  /** Hide the products already in her vitrine (live or waiting for the network). */
  readonly sansDeja: boolean;
}

export const FILTRES_AUCUNS: FiltresOpp = { dispo: false, sansDeja: false };

/** How many filters are on — the count beside « Filtres ». */
export function nombreFiltres(f: FiltresOpp): number {
  return (f.dispo ? 1 : 0) + (f.sansDeja ? 1 : 0);
}

/** Lower case, accents and extra spaces gone: « Bazin » finds « bazin », « Écharpe » finds « echarpe ». */
export function normaliser(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** The filters, then the search, in the service's order. An empty search keeps everything. */
export function affinerOffres(
  offres: readonly Offer[],
  filtres: FiltresOpp,
  recherche: string,
  estDeja: (pid: string) => boolean,
): readonly Offer[] {
  const voulu = normaliser(recherche);
  return offres.filter(
    (o) =>
      (!filtres.dispo || o.available > 0) &&
      (!filtres.sansDeja || !estDeja(o.productVersionId)) &&
      (voulu === '' || normaliser(o.productName).includes(voulu)),
  );
}
