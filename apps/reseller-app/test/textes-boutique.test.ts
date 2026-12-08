import { describe, expect, it } from 'vitest';
import { deriveShortCode, publierRefusalToastKey, saveRefusalToastKey } from '../src/vitrine/service';

/**
 * TEXTES-BOUTIQUE — the app's half of the shop's texts rules.
 *
 * The service now judges the create the way it judges a rename: the name's
 * length (3 to 24), the quartier, the code letters, and the same plain rules on
 * every text she writes. These pins say what the app does with each answer:
 *
 *  · a create refused for the name's length earns the SAME sentence the rename
 *    road already gives (« Votre boutique doit garder un nom. »), never the
 *    generic « Rien n'a changé »;
 *  · the three text refusals stay on the generic « not saved » sentence of
 *    each road until their own words are approved — the older-app behaviour,
 *    and no promise to retry;
 *  · the code letters the app derives from her name never spell a reserved
 *    word: when they would, the code falls back to the « BOUTIK » stem, so a
 *    fine name like « Sera » (the verb) is never refused because of its code.
 */

describe('TEXTES-BOUTIQUE — which sentence a refused create earns', () => {
  it('the name too short or too long on create → the rename road\'s own sentence', () => {
    expect(publierRefusalToastKey('name_too_short')).toBe('k.identite.nom_requis');
    expect(publierRefusalToastKey('name_too_long')).toBe('k.identite.nom_requis');
    // CONTROL — the rename road already says it.
    expect(saveRefusalToastKey('name_too_short')).toBe('k.identite.nom_requis');
  });

  it('the three text refusals stay on each road\'s « not saved » sentence until their words are approved', () => {
    for (const r of ['text_carries_contact', 'text_impersonates_platform', 'text_offensive']) {
      expect(saveRefusalToastKey(r), r).toBe('k.enreg.refus');
      expect(publierRefusalToastKey(r), r).toBe('k.publier.refus');
    }
  });
});

describe('TEXTES-BOUTIQUE — the code letters never spell a reserved word', () => {
  const RE = /^[A-Z]{2,12}-[0-9]{4}$/;
  it('a name whose letters spell a platform or a listed word falls back to the BOUTIK stem', () => {
    for (const nom of ['Sera', 'Séra', 'Shopplus Mode', 'Awa Shop Plus', 'Boutik Plus Fati', 'BoutikPlus', 'Mer De']) {
      const code = deriveShortCode(nom, '4821');
      expect(code, nom).toBe('BOUTIK-4821');
      expect(code, nom).toMatch(RE);
    }
  });

  it('CONTROL — letters that only contain a reserved word inside a longer one are kept', () => {
    expect(deriveShortCode('Ce sera chic', '4821')).toBe('CESERACHIC-4821');
    expect(deriveShortCode('Séraphine', '4821')).toBe('SERAPHINE-4821');
    expect(deriveShortCode('Boutik Awa', '4821')).toBe('BOUTIKAWA-4821');
    expect(deriveShortCode('Chez Aïcha Mode', '4821')).toBe('CHEZAICHAMOD-4821');
  });
});
