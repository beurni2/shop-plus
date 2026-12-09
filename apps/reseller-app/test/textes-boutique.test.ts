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
 *  · the three text refusals earn their own sentence on both roads, the
 *    words the founder approved (2026-12-08); a reason this app has never heard
 *    of stays « not saved » with no promise — what an older app says to these;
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

  it('the three text refusals earn their own sentence on both roads; an unknown reason stays « not saved »', () => {
    for (const [r, cle] of [
      ['text_impersonates_platform', 'k.identite.texte_plateforme'],
      ['text_carries_contact', 'k.identite.texte_contact'],
      ['text_offensive', 'k.identite.texte_mots'],
    ] as const) {
      expect(saveRefusalToastKey(r), r).toBe(cle);
      expect(publierRefusalToastKey(r), r).toBe(cle);
    }
    // What an older app, which never heard of these reasons, says to them.
    expect(saveRefusalToastKey('text_jamais_vu')).toBe('k.enreg.refus');
    expect(publierRefusalToastKey('text_jamais_vu')).toBe('k.publier.refus');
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
