import { describe, expect, it } from 'vitest';
import { deployBaseFromPath, signedHref, vitrineHref } from '../src/vitrine-link';

/**
 * EVERY LINK THE BUYER SITE BUILDS STAYS ON THE BUYER SITE. The deploy base is
 * read off the current address; an address whose path starts with two slashes
 * (`//somewhere/v/{slug}`) never turns the base into another host, so a link
 * built on it — the vitrine, a product, « Découvrir » — resolves to the site's
 * own origin.
 */

const ORIGINE = 'https://shop-plus.pages.dev';

describe('a link built on the current address stays on the site', () => {
  it('a path that starts with two slashes never makes the base another host', () => {
    for (const chemin of ['//evil.example/v/aicha-4821', '///evil.example/v/aicha-4821', '//evil.example/s/aicha-4821', '//evil.example/']) {
      const base = deployBaseFromPath(chemin);
      expect(base.startsWith('//'), `${chemin} → base ${base}`).toBe(false);
      for (const lien of [vitrineHref(chemin, 'aicha-4821'), signedHref(chemin, 'aicha-4821', 'p1'), `${base}/`]) {
        expect(new URL(lien, ORIGINE + chemin.replace(/^\/+/, '/')).host, `${chemin} → ${lien}`).toBe('shop-plus.pages.dev');
      }
    }
  });

  it('CONTROL — the root and a sub-path deploy keep their base', () => {
    expect(deployBaseFromPath('/v/aicha-4821')).toBe('');
    expect(deployBaseFromPath('/shop-plus/v/aicha-4821')).toBe('/shop-plus');
    expect(vitrineHref('/shop-plus/s/aicha-4821', 'aicha-4821')).toBe('/shop-plus/v/aicha-4821');
  });
});
