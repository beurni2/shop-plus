import { describe, expect, it } from 'vitest';
import type { Offer } from '../src/vitrine/offers';
import { FILTRES_AUCUNS, affinerOffres, nombreFiltres, normaliser } from '../src/vitrine/recherche';
import { changementOffre } from '../src/vitrine/offre-changee';

/**
 * REDESIGN-R4 phase 2b — the two pure helpers behind the product list (R11,
 * R12) and the re-read before an add (R19). The walks in
 * `rendu-produits-r4.test.tsx` prove the screens use them; these pin the
 * edges a walk would take a dozen mounts to reach.
 */

const offre = (pid: string, nom: string, extra: Partial<Offer> = {}): Offer => ({
  productVersionId: pid,
  offerVersion: 'ov-1',
  basePrice: 10_000,
  resellerCommission: 1_000,
  available: 5,
  productName: nom,
  assetRefs: [],
  ...extra,
});

const LISTE: readonly Offer[] = [
  offre('a', 'Bazin riche'),
  offre('b', 'Écharpe  en SOIE', { available: 0 }),
  offre('c', 'Pagne tissé'),
];
const pids = (l: readonly Offer[]) => l.map((o) => o.productVersionId);

describe('R11/R12 — affinerOffres', () => {
  it('no filter and no search keeps everything, in the service order', () => {
    expect(pids(affinerOffres(LISTE, FILTRES_AUCUNS, '', () => false))).toEqual(['a', 'b', 'c']);
    expect(pids(affinerOffres(LISTE, FILTRES_AUCUNS, '   ', () => false)), 'spaces alone are no search').toEqual(['a', 'b', 'c']);
  });

  it('the search ignores accents, capitals and doubled spaces, on both sides', () => {
    expect(normaliser('  Écharpe  en SOIE ')).toBe('echarpe en soie');
    expect(pids(affinerOffres(LISTE, FILTRES_AUCUNS, 'echarpe en', () => false))).toEqual(['b']);
    expect(pids(affinerOffres(LISTE, FILTRES_AUCUNS, 'TISSÉ', () => false))).toEqual(['c']);
    expect(pids(affinerOffres(LISTE, FILTRES_AUCUNS, 'i', () => false)), 'a substring, not a prefix').toEqual(['a', 'b', 'c']);
    expect(affinerOffres(LISTE, FILTRES_AUCUNS, 'zzz', () => false)).toEqual([]);
  });

  it('« Disponibles aujourd’hui » drops a product with nothing in stock; « Cacher ceux de ma vitrine » drops hers', () => {
    expect(pids(affinerOffres(LISTE, { dispo: true, sansDeja: false }, '', () => false))).toEqual(['a', 'c']);
    expect(pids(affinerOffres(LISTE, { dispo: false, sansDeja: true }, '', (p) => p === 'a'))).toEqual(['b', 'c']);
    expect(pids(affinerOffres(LISTE, { dispo: true, sansDeja: true }, 'a', (p) => p === 'a'))).toEqual(['c']);
  });

  it('the count beside « Filtres »', () => {
    expect(nombreFiltres(FILTRES_AUCUNS)).toBe(0);
    expect(nombreFiltres({ dispo: true, sansDeja: false })).toBe(1);
    expect(nombreFiltres({ dispo: true, sansDeja: true })).toBe(2);
  });
});

describe('R19 — changementOffre', () => {
  const vue = offre('a', 'Bazin riche');

  it('the same terms are no change — a new version alone (a photo, a name) does not stop her', () => {
    expect(changementOffre(vue, { ...vue })).toBeNull();
    expect(changementOffre(vue, { ...vue, offerVersion: 'ov-9', productName: 'Bazin riche brodé', assetRefs: ['x'] })).toBeNull();
  });

  it('a base or a commission that moved is named with before and now', () => {
    expect(changementOffre(vue, { ...vue, basePrice: 12_000 })).toEqual({ base: { avant: 10_000, apres: 12_000 } });
    expect(changementOffre(vue, { ...vue, resellerCommission: 800 })).toEqual({ commission: { avant: 1_000, apres: 800 } });
    expect(changementOffre(vue, { ...vue, basePrice: 9_000, resellerCommission: 1_200 })).toEqual({
      base: { avant: 10_000, apres: 9_000 },
      commission: { avant: 1_000, apres: 1_200 },
    });
  });

  it('stock that ran out is a change; stock she already saw at zero, or that only moved, is not', () => {
    expect(changementOffre(vue, { ...vue, available: 0 })).toEqual({ epuise: true });
    expect(changementOffre({ ...vue, available: 0 }, { ...vue, available: 0 })).toBeNull();
    expect(changementOffre(vue, { ...vue, available: 2 })).toBeNull();
  });

  it('a product gone from the list is « retiré »', () => {
    expect(changementOffre(vue, undefined)).toEqual({ retire: true });
  });
});
