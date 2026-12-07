// node env has no localStorage; the vitrine's favourites pins need a fake.
const __m = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  getItem: (k: string) => __m.get(k) ?? null,
  setItem: (k: string, v: string) => void __m.set(k, v),
  removeItem: (k: string) => void __m.delete(k),
  clear: () => __m.clear(),
  key: (i: number) => [...__m.keys()][i] ?? null,
  get length() { return __m.size; },
} as Storage;
import { beforeAll, describe, expect, it } from 'vitest';
import { ENTETE_KEYS, renderEntete, type EnteteKey } from '../src/vitrine/entetes';
import { loadAllEntetes } from '../src/vitrine/entetes/registry';
import { renderVitrineReady } from '../src/vitrine/render';

/**
 * No boutique header shows a star rating or a review count — not at 3 reviews,
 * not at 17. Stars wait for the Cercle gate, where reviews are proven; until
 * then a number of « avis » is a claim the buyer cannot check. Every header is
 * RENDERED and its output read: the bytes a cliente's browser would receive.
 */

const BASE = {
  id: 'sf-sa', resellerId: 'rs-sa', slug: 'chez-sa-1',
  name: 'Chez Awa', zone: 'Gounghin, Ouagadougou', category: 'Général',
  tagline: 'Bienvenue', bio: 'Du bon tissu, choisi à la main.', theme: 'foret' as const,
  cover: { status: 'live' as const, url: 'https://svc.example/media/storefronts/sf-sa/cover/a.jpg' },
  avatar: { mode: 'monogram' as const },
  curatedItems: ['pv-1'], featuredItems: [], sections: [],
  discoverable: true, createdAt: 'T', updatedAt: 'T',
};
/** A shop with real deliveries AND a rating well past any floor. */
const NOTEE = { deliveredCount: 12, rating: '4,8', reviewCount: 17, demo: false };
/** Reviews but no delivery yet — the stars had their own row here too. */
const NOTEE_SANS_VENTE = { deliveredCount: 0, rating: '4,1', reviewCount: 5, demo: false };
const PRODUCTS = [{ pid: 'pv-1', name: 'Bazin riche', priceFcfa: 9_400, inStock: true, assetRefs: [] as string[] }];

const visible = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

const sansAvis = (html: string, rating: string): void => {
  expect(html).not.toContain('data-role="chip-avis"');
  expect(html).not.toContain(rating);
  expect(visible(html)).not.toMatch(/\bavis\b/i);
};

beforeAll(async () => {
  await loadAllEntetes();
});

describe('at 3 reviews and more, the header never shows a rating', () => {
  for (const key of [...ENTETE_KEYS, 'classique'] as readonly EnteteKey[]) {
    it(`${key}: 17 reviews at 4,8 — no chip, no rating, no « avis »`, () => {
      sansAvis(renderEntete(key, BASE as never, NOTEE as never, {}), '4,8');
      sansAvis(renderEntete(key, BASE as never, NOTEE as never, { fromProduct: true }), '4,8');
      sansAvis(renderEntete(key, BASE as never, NOTEE_SANS_VENTE as never, {}), '4,1');
    });
  }

  it('the classique page, trust band included, carries no review row', () => {
    sansAvis(renderVitrineReady(BASE as never, NOTEE as never, { fromProduct: false }, {}, PRODUCTS as never, 'classique'), '4,8');
    sansAvis(renderVitrineReady(BASE as never, NOTEE_SANS_VENTE as never, { fromProduct: false }, {}, PRODUCTS as never, 'classique'), '4,1');
  });
});
