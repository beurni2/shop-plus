import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

// PIN EVOLVED (REDESIGN-R4 phase 5a, R49/R53): the « Gains » tab is « Ventes »; « Mes gains » is the switch on its screen.
/**
 * RENDU-RÉEL — his card of 2026-12-14, « Yes, « Boutique » as in the pack »:
 * her « Ma Vitrine » tab is « Boutique », and the app says « ma boutique »
 * where it said « vitrine », as the R4 pack writes it.
 *
 * The walk drives the real App: the tab is reached by its new name, its
 * screen is titled « Ma boutique », the add button on a product says
 * « Ajouter à ma boutique », and no hub shows the old word. The catalog half
 * keeps the old word from coming back: only the closed Cercle's line still
 * holds it (Cercle is build-gated and not shown).
 *
 * Appearance is not claimed here — only words and the road between screens.
 */

const OFFER = {
  productVersionId: 'pv-1',
  offerVersion: 'ov-1',
  basePrice: 10_000,
  resellerCommission: 1_000,
  available: 5,
  productName: 'Bazin riche',
  assetRefs: [] as string[],
  category: 'mode',
};

const routes: Route[] = [
  (p) =>
    p === '/supply-projections'
      ? { status: 200, json: { offers: [OFFER], diagnostic: { status: 'ok', refusals: [] } } }
      : null,
  (p) => (p === '/storefronts' ? { status: 200, json: [] as never } : null),
  (p) => (/^\/storefronts\/[^/]+$/.test(p) ? { status: 404, json: { error: 'not_found' } } : null),
];

type Entree = { key: string; fr: string };
const catalog = JSON.parse(
  readFileSync(new URL('../i18n/catalog.json', import.meta.url), 'utf8'),
) as Entree[];

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

describe('« Boutique » — his tab name, and « ma boutique » in her words', () => {
  it('the catalog: the tab is « Boutique »; only the closed Cercle line still says « vitrine »', () => {
    expect(catalog.find((e) => e.key === 'nav.tab_vitrine')?.fr).toBe('Boutique');
    expect(catalog.find((e) => e.key === 'vitrine.title')?.fr).toBe('Ma boutique');
    const encore = catalog.filter((e) => /vitrine/i.test(e.fr)).map((e) => e.key);
    expect(encore).toEqual(['ce.parrainage_avant']);
  });

  it('she reaches her shop by « Boutique », it is titled « Ma boutique », and no hub says « vitrine »', async () => {
    wire(routes);
    const screen = await mountApp();

    expect(screen.canPress('Ma Vitrine'), 'the old tab name is gone').toBe(false);
    for (const hub of ['Accueil', 'Opportunités', 'Boutique', 'Ventes', 'Profil'] as const) {
      await screen.press(hub);
      expect(screen.texts().join(' | ').toLowerCase(), `${hub} still says « vitrine »`).not.toContain('vitrine');
    }

    await screen.press('Boutique');
    expect(screen.shows('Ma boutique'), 'her shop screen carries its new title').toBe(true);
    screen.unmount();
  });

  it('a product she opens offers « Ajouter à ma boutique »', async () => {
    wire(routes);
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    await screen.settle();

    expect(screen.canPress('Ajouter à ma boutique'), 'her next step is there, in the new words').toBe(true);
    expect(screen.texts().join(' | ').toLowerCase()).not.toContain('vitrine');
    screen.unmount();
  });
});
