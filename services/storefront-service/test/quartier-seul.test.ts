import { describe, expect, it } from 'vitest';
import type { Storefront } from '@platform/contracts';
import { zoneWithCity, zoneWithoutDelivery } from '@shop-plus/commerce-core';
import { QUARTIERS_OUAGADOUGOU } from '../../../apps/buyer-pwa/src/cliente/quartiers-ouagadougou.js';
import { villeDe } from '../../../apps/buyer-pwa/src/cliente/quote-port.js';
import { ZONE_MAX } from '../../../apps/reseller-app/src/vitrine/customize/storefront.js';
import { toStorefrontView } from '../src/customer-projection.js';
import { quoteDeliveryFee } from '../src/delivery-source.js';

/**
 * QUARTIER-SEUL-1 — the field is called « QUARTIER », so a quartier alone is a
 * complete answer. What she types, what a buyer reads, and whether a buyer can
 * order: the pure rule, checked against the delivery price itself.
 */
const EXEMPLES: readonly (readonly [typed: string, read: string, sells: boolean])[] = [
  // her quartier alone
  ['Dassasgo', 'Dassasgo, Ouagadougou', true],
  ['Ouaga 2000', 'Ouaga 2000, Ouagadougou', true],
  ['1200 Logements', '1200 Logements, Ouagadougou', true],
  ['Secteur 30', 'Secteur 30, Ouagadougou', true],
  ['Rood Woko', 'Rood Woko, Ouagadougou', true],
  ['Université de Ouagadougou', 'Université de Ouagadougou, Ouagadougou', true],
  ['Route de Kaya', 'Route de Kaya, Ouagadougou', true],
  ['Route de Bobo', 'Route de Bobo, Ouagadougou', true],
  ['Tout Ouaga', 'Tout Ouaga, Ouagadougou', true],
  // the city written another way
  ['Ouaga', 'Ouagadougou', true],
  ['Ouagadougou.', 'Ouagadougou', true],
  ['Dassasgo, Ouaga', 'Dassasgo, Ouagadougou', true],
  ['Rood Woko · Ouaga', 'Rood Woko · Ouagadougou', true],
  ['Dassasgo, Ouagadougou.', 'Dassasgo, Ouagadougou', true],
  ['Patte d’Oie, Ouaga 2000', 'Patte d’Oie, Ouaga 2000, Ouagadougou', true],
  // no comma: the usual way to type it on a phone
  ['Dassasgo Ouagadougou', 'Dassasgo, Ouagadougou', true],
  ['Dassasgo ouaga', 'Dassasgo, Ouagadougou', true],
  ['Patte d’Oie - Ouaga', 'Patte d’Oie, Ouagadougou', true],
  ['Dassasgo (Ouagadougou)', 'Dassasgo, Ouagadougou', true],
  ['Dassasgo/Ouaga', 'Dassasgo, Ouagadougou', true],
  ['Dassasgo – Ouaga', 'Dassasgo, Ouagadougou', true],
  ['Dassasgo — Ouaga', 'Dassasgo, Ouagadougou', true],
  ['Dassasgo. Ouaga', 'Dassasgo, Ouagadougou', true],
  ['Dassasgo à Ouaga', 'Dassasgo, Ouagadougou', true],
  ['Partout dans Ouagadougou', 'Partout, Ouagadougou', true],
  ['Zone A Ouaga', 'Zone A, Ouagadougou', true],
  // what her form asks for, after a text that already holds a comma
  ['Secteur 43, Dassasgo Ouagadougou', 'Secteur 43, Dassasgo, Ouagadougou', true],
  ['Rue 12, Zogona - Ouaga', 'Rue 12, Zogona, Ouagadougou', true],
  ['Route de Bobo-Dioulasso Ouagadougou', 'Route de Bobo-Dioulasso, Ouagadougou', true],
  // left unfinished, or cut by the field's own limit
  ['Dassasgo,', 'Dassasgo, Ouagadougou', true],
  ['Dassasgo, Ou', 'Dassasgo, Ouagadougou', true],
  ['Zone industrielle de Kossodo, Ouagadougo', 'Zone industrielle de Kossodo, Ouagadougou', true],
  // the country after it names no town
  ['Dassasgo, Ouagadougou, Burkina Faso', 'Dassasgo, Ouagadougou', true],
  ['Ouagadougou, Burkina', 'Ouagadougou', true],
  ['Dassasgo, BF', 'Dassasgo, Ouagadougou', true],
  // already complete: not one letter moves
  ['Ouagadougou', 'Ouagadougou', true],
  ['OUAGADOUGOU', 'OUAGADOUGOU', true],
  ['Dassasgo, Ouagadougou', 'Dassasgo, Ouagadougou', true],
  ['Rood Woko · Ouagadougou', 'Rood Woko · Ouagadougou', true],
  ['Somgandé,ouagadougou', 'Somgandé,ouagadougou', true],
  // another place, named by her: no price there, and nothing says otherwise
  ['Bobo-Dioulasso', 'Bobo-Dioulasso', false],
  ['bobo dioulasso', 'bobo dioulasso', false],
  ['Bobo', 'Bobo', false],
  ['Fada N’Gourma', 'Fada N’Gourma', false],
  ['Koudougou', 'Koudougou', false],
  ['Ouahigouya', 'Ouahigouya', false],
  ['Bobo-Dioulasso,', 'Bobo-Dioulasso,', false],
  ['Secteur 22, Bobo-Dioulasso', 'Secteur 22, Bobo-Dioulasso', false],
  ['Secteur 22 Bobo-Dioulasso', 'Secteur 22 Bobo-Dioulasso', false],
  ['Bobo-Dioulasso secteur 22', 'Bobo-Dioulasso secteur 22', false],
  ['Bobo secteur 22', 'Bobo secteur 22', false],
  ['Secteur 22 Bobo', 'Secteur 22 Bobo', false],
  ['Bobo Dioulaso', 'Bobo Dioulaso', false],
  ['Secteur 3 Koudougou', 'Secteur 3 Koudougou', false],
  ['Marché de Kaya', 'Marché de Kaya', false],
  ['Koudougou et Ouaga', 'Koudougou et Ouaga', false],
  ['Koudougou, Burkina Faso', 'Koudougou, Burkina Faso', false],
  ['Bobo-Dioulasso, Route de Ouagadougou', 'Bobo-Dioulasso, Route de Ouagadougou', false],
  ['Ouagadougou, Ghana', 'Ouagadougou, Ghana', false],
  ['Abidjan, Côte d’Ivoire', 'Abidjan, Côte d’Ivoire', false],
  // a comma, then a place that is not a city: her form asks for the city
  ['Secteur 43, Dassasgo', 'Secteur 43, Dassasgo', false],
];

/** The towns the rule knows, as she would write them: the other provincial capitals, Pouytenga, and the big cities next door. */
const AUTRES_VILLES = [
  'Arbinda', 'Banfora', 'Batié', 'Bobo', 'Bobo-Dioulasso', 'Bobodioulasso', 'Dioulasso', 'Bogandé', 'Boromo', 'Boulsa', 'Boussé', 'Dano',
  'Dédougou', 'Diapaga', 'Diébougou', 'Djibo', 'Dori', 'Fada', 'Fada N’Gourma', 'Fadangourma', 'Gaoua', 'Gayéri', 'Gorom-Gorom', 'Gourcy',
  'Houndé', 'Kantchari', 'Kaya', 'Kombissiri', 'Kongoussi', 'Koudougou', 'Koupéla', 'Léo', 'Manga', 'Nouna', 'Orodara', 'Ouahigouya',
  'Ouargaye', 'Pama', 'Pô', 'Pouytenga', 'Réo', 'Sapouy', 'Sebba', 'Sindou', 'Solenzo', 'Tenkodogo', 'Titao', 'Toma', 'Tougan', 'Yako',
  'Ziniaré', 'Zorgho', 'Abidjan', 'Accra', 'Bamako', 'Bouaké', 'Cotonou', 'Kumasi', 'Lomé', 'Niamey', 'Sikasso', 'Yamoussoukro',
];

const BUYER = 'Gounghin, Ouagadougou';

describe('QUARTIER-SEUL-1 — what she types, what a buyer reads, whether a buyer can order', () => {
  it.each(EXEMPLES)('« %s » is read « %s », sells: %s', (typed, read, sells) => {
    expect(zoneWithCity(typed)).toBe(read);
    const price = quoteDeliveryFee(zoneWithCity(typed), BUYER);
    expect(price?.serviceable).toBe(sells);
    expect(price?.fee).toBe(sells ? 1_000 : 0);
    // Her form and the price never disagree about it.
    expect(zoneWithoutDelivery(typed)).toBe(!sells);
  });

  it('reading twice changes nothing, and an area that already sold is not touched', () => {
    for (const [typed] of EXEMPLES) {
      expect(zoneWithCity(zoneWithCity(typed)), typed).toBe(zoneWithCity(typed));
      if (quoteDeliveryFee(typed, BUYER)?.serviceable === true) expect(zoneWithCity(typed)).toBe(typed);
    }
  });

  it('every quartier the buyer page offers can be typed alone, without the comma, or cut by the field', () => {
    expect(QUARTIERS_OUAGADOUGOU.length).toBeGreaterThan(80);
    for (const quartier of QUARTIERS_OUAGADOUGOU) {
      const complete = `${quartier}, Ouagadougou`;
      expect(zoneWithCity(quartier)).toBe(complete);
      expect(zoneWithCity(`${quartier} Ouagadougou`.slice(0, ZONE_MAX))).toBe(complete);
      expect(zoneWithCity(complete.slice(0, ZONE_MAX))).toBe(complete);
      expect(quoteDeliveryFee(zoneWithCity(quartier), BUYER)?.serviceable, quartier).toBe(true);
    }
  });

  it('another town never sells, alone or beside a sector, and stays what she wrote', () => {
    for (const ville of AUTRES_VILLES) {
      for (const typed of [ville, ville.toUpperCase(), `Secteur 3 ${ville}`, `${ville} secteur 3`]) {
        expect(zoneWithCity(typed)).toBe(typed);
        expect(quoteDeliveryFee(zoneWithCity(typed), BUYER)?.serviceable, typed).toBe(false);
      }
    }
  });

  it('what her form asks her to do always works: « Ouagadougou » at the end, with or without a comma', () => {
    const fermees = EXEMPLES.filter(([, , sells]) => !sells).map(([typed]) => typed);
    expect(fermees.length).toBeGreaterThan(15);
    for (const typed of [...fermees, ...AUTRES_VILLES]) {
      expect(zoneWithoutDelivery(`${typed} Ouagadougou`), typed).toBe(false);
      expect(zoneWithoutDelivery(`${typed}, Ouagadougou`), typed).toBe(false);
    }
  });

  it('while she types « Dassasgo, Ouagadougou » her form never tells her that nobody can order', () => {
    const entier = 'Dassasgo, Ouagadougou';
    for (let n = 1; n <= entier.length; n += 1) expect(zoneWithoutDelivery(entier.slice(0, n)), entier.slice(0, n)).toBe(false);
  });

  it('no area at all stays no area, and has no price', () => {
    expect(zoneWithCity('')).toBe('');
    expect(quoteDeliveryFee(zoneWithCity(''), BUYER)).toBeUndefined();
  });

  it('a shop saved before this rule is shown with its city, on a record nobody rewrote', () => {
    const gardee = {
      id: 'sf-1', resellerId: 'RS', slug: 'awa-0001', discoverable: true, curatedItems: [], name: 'Chez Awa', zone: 'Dassasgo',
      category: 'mode', createdAt: '2026-08-15T08:00:00.000Z', updatedAt: '2026-08-15T08:00:00.000Z', tagline: '', bio: '',
      cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], featuredItems: [],
      headerStyle: 'classique', productNotes: {},
    } as unknown as Storefront;
    const vue = toStorefrontView(gardee);
    expect(vue.zone).toBe('Dassasgo, Ouagadougou');
    expect(villeDe(vue.zone), 'the city the buyer page writes on the delivery').toBe('Ouagadougou');
    expect(gardee.zone).toBe('Dassasgo');
  });
});
