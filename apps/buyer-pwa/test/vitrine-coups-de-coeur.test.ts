// node env has no localStorage; hearts and panier need the same fake the
// favourites tests pin.
const __m = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  getItem: (k: string) => __m.get(k) ?? null,
  setItem: (k: string, v: string) => void __m.set(k, v),
  removeItem: (k: string) => void __m.delete(k),
  clear: () => __m.clear(),
  key: (i: number) => [...__m.keys()][i] ?? null,
  get length() { return __m.size; },
} as Storage;
import { beforeEach, describe, expect, it } from 'vitest';
import { renderActionsBoutique, renderCoucheFavoris, renderVitrineEmpty, renderVitrinePause, renderVitrineReady } from '../src/vitrine/render';
import { resetFavoritesCache, toggleFavorite } from '../src/vitrine/favorites';
import { resetPanierCache } from '../src/vitrine/panier';

/**
 * REDESIGN-R4 B13 « Mes coups de cœur » and the B03 « Coups de cœur » chip.
 * D04 (plan, kept): the heart stays ONE « gardé » per product on this phone —
 * the page lists the articles of THIS boutique whose heart is on, and says
 * exactly that, never that the hearts belong to the shop.
 */

const SF = {
  id: 'sf-f', resellerId: 'rs-f', slug: 'chez-awa-1',
  name: 'Chez Awa', zone: 'Dassasgho, Ouagadougou', category: 'Général',
  tagline: '', bio: '', theme: 'foret' as const,
  cover: { status: 'none' as const },
  avatar: { mode: 'monogram' as const },
  curatedItems: ['p1', 'p2', 'p3'], featuredItems: ['p1'], sections: [],
  discoverable: true, createdAt: 'T', updatedAt: 'T',
};
const TRUST = { deliveredCount: 3, rating: '', reviewCount: 0, demo: false };
const prods = (epuise: string[] = []) =>
  ['p1', 'p2', 'p3'].map((pid, i) => ({
    pid, name: `Article ${i + 1}`, priceFcfa: 1_000 * (i + 1),
    inStock: !epuise.includes(pid), assetRefs: ['https://media.example/media/h.jpg'],
  }));
const page = (products = prods()) => renderCoucheFavoris(SF as never, products as never);

beforeEach(() => {
  localStorage.clear();
  resetFavoritesCache();
  resetPanierCache();
});

describe('B13 — her coups de cœur in THIS boutique', () => {
  it('lists, in her curation order, only the articles whose heart is on — one price each, no sum', () => {
    toggleFavorite('p3', 'chez-awa-1');
    toggleFavorite('p1', 'chez-awa-1');
    const html = page();
    const rows = html.match(/data-role="favori-article" data-pid="(p\d)"/g) ?? [];
    expect(rows).toEqual(['data-role="favori-article" data-pid="p1"', 'data-role="favori-article" data-pid="p3"']);
    expect(html).not.toContain('Article 2');
    expect((html.match(/FCFA/g) ?? []).length).toBe(2);
    expect(html).toContain('Les articles de cette boutique que vous avez gardés sur ce téléphone.');
  });

  it('a heart kept for a pid this boutique does not sell never shows here', () => {
    toggleFavorite('ailleurs', 'une-autre-1');
    expect(page()).toContain('data-role="favoris-vide"');
  });

  it('each row opens its page and carries a pressed heart that takes it off, naming the article', () => {
    toggleFavorite('p2', 'chez-awa-1');
    const html = page();
    expect(html).toContain('<button type="button" class="vt-ligne-vis" data-action="produit" data-pid="p2">');
    expect(html).toContain('data-action="favori" data-pid="p2" aria-pressed="true" aria-label="Retirer Article 2 de mes coups de cœur"');
  });

  it('an épuisé coup de cœur stays, tagged, and cannot be opened', () => {
    toggleFavorite('p2', 'chez-awa-1');
    const html = page(prods(['p2']));
    expect(html).toContain('data-etat="epuise"');
    expect(html).toContain('aria-disabled="true" disabled');
    expect(html).not.toContain('data-action="produit"');
  });

  it('empty ⇒ how to keep one, and ONE way back to the products', () => {
    const html = page();
    expect(html).toContain('Touchez le cœur d’un article pour le garder ici.');
    expect(html.match(/class="vt-primbtn"/g) ?? []).toHaveLength(1);
    expect(html).toContain('data-action="couche-fermer">Voir les produits');
  });

  it('the page is one dialog with « Retour », a focusable title, and its back road', () => {
    toggleFavorite('p1', 'chez-awa-1');
    const html = page();
    expect(html).toMatch(/^<div class="vt-couche" data-role="vitrine-couche" data-couche="favoris" role="dialog" aria-modal="true" aria-labelledby="vt-couche-titre" tabindex="-1">/);
    expect(html).toContain('<h2 class="vt-couche-titre" id="vt-couche-titre" tabindex="-1">Mes coups de cœur</h2>');
    expect(html).toContain('class="vt-couche-retour" data-action="couche-fermer"');
    expect(html).toContain('data-action="couche-fermer">Retour à la boutique');
  });
});

describe('B03 — the compact row: the chips carry real counts, and only where they mean something', () => {
  it('« Coups de cœur » counts this boutique\'s kept articles; zero carries no figure', () => {
    expect(renderActionsBoutique(SF as never, prods() as never)).not.toContain('vt-action-n');
    toggleFavorite('p1', 'chez-awa-1');
    toggleFavorite('p2', 'chez-awa-1');
    toggleFavorite('ailleurs', 'une-autre-1');
    const row = renderActionsBoutique(SF as never, prods() as never);
    const fav = row.split('data-action="ouvrir-favoris"')[1]!.split('</button>')[0]!;
    expect(fav).toContain('<v>2</v>');
    expect(fav).toContain('<span class="vt-sr">, 2 articles</span>');
  });

  it('a shop with no shelf to show (her pause) carries the account alone — or nothing', () => {
    expect(renderActionsBoutique(null, undefined, undefined)).toBe('');
    const seul = renderActionsBoutique(null, undefined, { prenom: 'Awa' });
    expect(seul).toContain('data-action="compte"');
    expect(seul).not.toContain('ouvrir-favoris');
    expect(seul).not.toContain('ouvrir-panier');
  });

  it('her empty shop keeps the whole row (her panier may hold articles); her paused shop keeps « Mon compte » alone', () => {
    const vide = renderVitrineEmpty(SF as never, TRUST as never, { compte: {} } as never);
    expect(vide).toContain('data-action="compte"');
    expect(vide).toContain('data-action="ouvrir-panier"');
    expect(vide).toContain('data-action="ouvrir-favoris"');
    const pause = renderVitrinePause('Chez Awa', undefined, { prenom: 'Awa' });
    expect(pause).toContain('data-action="compte"');
    expect(pause).not.toContain('data-action="ouvrir-panier"');
    expect(pause).not.toContain('data-action="ouvrir-favoris"');
    expect(renderVitrinePause('Chez Awa', undefined, undefined)).not.toContain('data-role="vitrine-actions"');
  });

  it('both shelf chips announce a page, with the word next to every icon', () => {
    const row = renderVitrineReady(SF as never, TRUST as never, {} as never, {}, prods() as never, 'classique');
    expect(row).toContain('data-action="ouvrir-favoris" aria-haspopup="dialog"');
    expect(row).toContain('data-action="ouvrir-panier" aria-haspopup="dialog"');
    expect(row).toContain('<span class="vt-action-mot">Coups de cœur</span>');
    expect(row).toContain('<span class="vt-action-mot">Mon panier</span>');
  });
});
