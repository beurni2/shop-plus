import { describe, expect, it } from 'vitest';
import { compterFiltres, dansFiltre, estIndisponible, etatProduit, FILTRES_VITRINE, type AttenteProduit, type Dispo, type EtatProduit } from '../src/vitrine/etat-produit';
import type { Offer } from '../src/vitrine/offers';

/**
 * REDESIGN-R4 phase 3 (R21, R22, R25) — the one answer the hub's counts, its
 * filter and the product page all read. Each rule here is a sentence she sees:
 * a wrong state is a product called sold out when it is not, or a sale offered
 * from one that cannot be sold. What the supply says and what waits on her
 * phone are two facts, and neither hides the other (R22).
 */

const offre = (available: number): Offer =>
  ({
    productVersionId: 'pv-1',
    offerVersion: 'ov-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available,
    productName: 'Bazin riche',
    assetRefs: [],
  }) as unknown as Offer;

describe('etatProduit — what the supply says, and what waits on her phone, apart', () => {
  it('in stock is « disponible », zero left is « épuisé »', () => {
    expect(etatProduit({ offre: offre(3), attente: null, listeLue: true }).dispo).toBe('disponible');
    expect(etatProduit({ offre: offre(1), attente: null, listeLue: true }).dispo).toBe('disponible');
    expect(etatProduit({ offre: offre(0), attente: null, listeLue: true }).dispo).toBe('epuise');
  });

  it('absent from a list that ANSWERED is « retiré »; absent with no answer is unknown, never called unavailable', () => {
    expect(etatProduit({ offre: undefined, attente: null, listeLue: true }).dispo).toBe('retire');
    expect(etatProduit({ offre: undefined, attente: null, listeLue: false }).dispo).toBe('inconnu');
  });

  it('a change waiting on her phone is its own fact: it never hides what the supply says', () => {
    const cas: [Offer | undefined, boolean, Dispo][] = [
      [offre(3), true, 'disponible'],
      [offre(0), true, 'epuise'],
      [undefined, true, 'retire'],
      [undefined, false, 'inconnu'],
    ];
    for (const [o, listeLue, dispo] of cas) {
      for (const attente of ['ajout', 'retrait', null] as AttenteProduit[]) {
        expect(etatProduit({ offre: o, attente, listeLue }), `${dispo} + ${String(attente)}`).toEqual({ dispo, attente });
      }
    }
  });
});

describe('estIndisponible — no new sale may start from it', () => {
  it('is true for sold out and not offered only', () => {
    const tous: Dispo[] = ['disponible', 'epuise', 'retire', 'inconnu'];
    expect(tous.filter(estIndisponible)).toEqual(['epuise', 'retire']);
  });
});

const e = (dispo: Dispo, attente: AttenteProduit = null): EtatProduit => ({ dispo, attente });

describe('the filters and their counts', () => {
  it('« Tous » holds every product; stock filters read the supply; « En attente » reads her phone', () => {
    const cas: [EtatProduit, readonly string[]][] = [
      [e('disponible'), ['tous', 'disponibles']],
      [e('epuise'), ['tous', 'indisponibles']],
      [e('retire'), ['tous', 'indisponibles']],
      // R22: never dropped from her list, never counted as on sale or off.
      [e('inconnu'), ['tous']],
      [e('disponible', 'ajout'), ['tous', 'disponibles', 'attente']],
      [e('epuise', 'retrait'), ['tous', 'indisponibles', 'attente']],
      [e('inconnu', 'ajout'), ['tous', 'attente']],
    ];
    for (const [etat, filtres] of cas) {
      expect(FILTRES_VITRINE.filter((f) => dansFiltre(etat, f)), JSON.stringify(etat)).toEqual(filtres);
    }
  });

  it('counts are the rows each filter would show', () => {
    const etats = [e('disponible'), e('disponible'), e('epuise'), e('retire'), e('disponible', 'ajout'), e('inconnu')];
    expect(compterFiltres(etats)).toEqual({ tous: 6, disponibles: 3, indisponibles: 2, attente: 1 });
    for (const f of FILTRES_VITRINE) {
      expect(compterFiltres(etats)[f], f).toBe(etats.filter((x) => dansFiltre(x, f)).length);
    }
    expect(compterFiltres([])).toEqual({ tous: 0, disponibles: 0, indisponibles: 0, attente: 0 });
  });
});
