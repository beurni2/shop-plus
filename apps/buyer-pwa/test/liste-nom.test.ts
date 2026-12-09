import { describe, expect, it } from 'vitest';
import { NOM_LISTE } from '../src/vitrine/liste';

/**
 * HER LIST'S NAME, CHECKED ON THE PHONE before it leaves — the service's own
 * pattern (a storefront-service test holds the two the same). A first name as
 * people here write it goes through; a name the service would refuse is
 * stopped here, with the words her sheet already has for it.
 */
describe('the name of her list, checked on the phone', () => {
  it('Mooré and Dioula letters, accents typed either way, a final period: accepted', () => {
    for (const nom of ['Awa', 'Pɛɛlga', 'Wẽnd-Yam', 'Tʋʋmda', 'Kɔfi', 'Ŋaanɛ', 'Aïcha', 'Ai\u0308cha', 'Rasmata Kaboré.', 'Awa 2']) {
      expect(NOM_LISTE.test(nom), nom).toBe(true);
    }
  });

  it('an invisible joining mark, or a name with no letter at all: refused', () => {
    for (const nom of ['A\u034Fwa', 'Awa\u034F', '....', '   ', '\u0301\u0301', '- 12', '\u2019']) {
      expect(NOM_LISTE.test(nom), JSON.stringify(nom)).toBe(false);
    }
  });
});
