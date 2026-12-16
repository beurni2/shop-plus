import { expect, test, type Page, type Route } from '@playwright/test';
import { commeInvitee } from './invitee';

/**
 * ═══ R4-16 — her panier when a price changed since she saw it (pack B15
 * « Votre panier a changé »), walked on the PUBLISHED build ═══
 *
 * Port 4175 is built the deploy's way; the service is scripted at the network
 * with the bodies the Worker answers, and the boutique's prices move between
 * visits the way a reseller's do. The four questions, on the live DOM: the
 * tree survives every tap · her yes is present, pressable and wired · there is
 * a way out without agreeing (« Continuer mes achats », « retirer ») · she
 * reaches the next screen (the signed panier road). NOTHING here claims
 * appearance.
 */

const BASE = 'http://127.0.0.1:4175';
test.use({ baseURL: BASE });

const SLUG = 'aicha-4821';
const BOUTIQUE = {
  id: 'sf-e2e-r4-16', slug: SLUG, resellerId: 'rs-e2e-r4-16', name: 'Chez Aïcha Mode', zone: 'Rood Woko',
  curatedItems: ['p1', 'p2'], featuredItems: [],
  cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], productNotes: {},
  headerStyle: 'classique', discoverable: true, createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
};

/** Her shop at the network, its prices read at each visit from `prix`; `panier` seeds an older phone's panier (pids only). */
async function ouvrir(page: Page, prix: Record<string, number>, panier?: string[]): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
  await commeInvitee(page);
  await page.addInitScript((g) => {
    try {
      if (sessionStorage.getItem('r4-16-seme') !== null) return;
      sessionStorage.setItem('r4-16-seme', '1');
      if (g !== null) localStorage.setItem('shopplus.panier.v1', JSON.stringify({ 'aicha-4821': g }));
    } catch {
      /* about:blank has no storage to seed */
    }
  }, panier ?? null);
  await page.route('**/api/s/**', async (route: Route) => {
    const products = [
      { pid: 'p1', name: 'Sac à main caramel', priceFcfa: prix['p1']!, inStock: true, assetRefs: [] as string[] },
      { pid: 'p2', name: 'Pagne wax 6 yards', priceFcfa: prix['p2']!, inStock: true, assetRefs: [] as string[] },
    ];
    const demandes = (new URL(route.request().url()).searchParams.get('pid') ?? '').split(',').filter((p) => p !== '');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...BOUTIQUE, products: demandes.length > 0 ? products.filter((p) => demandes.includes(p.pid)) : products }),
    });
  });
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  // GitHub Pages' 404.html re-addressing, as the other published-build walks do.
  await page.route(/^http:\/\/127\.0\.0\.1:4175\/(v|s)\//, (route) => {
    const u = new URL(route.request().url());
    const q = u.search ? `&${u.search.slice(1).replace(/&/g, '~and~')}` : '';
    return route.fulfill({ status: 302, headers: { location: `${BASE}/?/${u.pathname.slice(1)}${q}` } });
  });
  await page.goto(`/?/v/${SLUG}`);
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  return errors;
}

async function revenir(page: Page): Promise<void> {
  await page.reload();
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
}

const monPanier = (page: Page) => page.locator('[data-action="ouvrir-panier"]');
const pagePanier = (page: Page) => page.locator('[data-role="vitrine-couche"][data-couche="panier"]');
const rangee = (page: Page, pid: string) => pagePanier(page).locator(`[data-role="panier-article"][data-pid="${pid}"]`);
const tuilePanier = (page: Page, pid: string) => page.locator(`.vt-root .vt-tile-pan[data-pid="${pid}"]`).first();

test('she keeps two articles, the boutique raises one price: her panier names it with the price she saw, keeps both, and asks her yes before the pay road', async ({ page }) => {
  const prix = { p1: 11_500, p2: 8_500 };
  const errors = await ouvrir(page, prix);
  await tuilePanier(page, 'p1').click();
  await tuilePanier(page, 'p2').click();
  await expect(monPanier(page).locator('.vt-action-n')).toHaveText('2');

  // The reseller raises the bag's price; she comes back later.
  prix.p1 = 12_500;
  await revenir(page);
  await monPanier(page).click();
  const p = pagePanier(page);
  const alerte = p.locator('[data-role="panier-change"]');
  await expect(alerte).toContainText('Votre panier a changé');
  await expect(alerte).toContainText('Le prix d’un article a changé. Vérifiez-le avant de payer.');
  await expect(alerte).toContainText('Vos autres articles restent dans votre panier.');
  await expect(rangee(page, 'p1').locator('.vt-ligne-prix')).toHaveText(/^12\s500\sFCFA$/);
  await expect(rangee(page, 'p1').locator('[data-etat="prix"]')).toHaveText(/^Prix actualisé · avant 11\s500\sFCFA$/);
  await expect(rangee(page, 'p2').locator('[data-etat="dispo"]')).toHaveText('Disponible');
  await expect(monPanier(page).locator('.vt-action-n')).toHaveText('2'); // nothing left by itself
  // No road to paying until she says yes.
  await expect(p.locator('[data-action="panier-payer"]')).toHaveCount(0);
  const oui = p.getByRole('button', { name: 'Accepter le nouveau prix' });
  await expect(oui).toBeEnabled();

  await oui.click();
  await expect(page.locator('.vt-toast')).toContainText('Nouveau prix accepté');
  await expect(alerte).toHaveCount(0);
  await expect(rangee(page, 'p1').locator('[data-etat="dispo"]')).toHaveText('Disponible');
  const payer = p.locator('[data-action="panier-payer"]');
  await expect(payer).toHaveText('Payer les 2 articles ensemble');
  await expect(payer).toBeFocused();

  // Her yes is remembered: coming back at the same price asks nothing again.
  await revenir(page);
  await monPanier(page).click();
  await expect(pagePanier(page).locator('[data-role="panier-change"]')).toHaveCount(0);
  const nav = page.waitForRequest((r) => r.isNavigationRequest() && /\/s\/aicha-4821\?panier=/.test(r.url()));
  await pagePanier(page).locator('[data-action="panier-payer"]').click();
  expect((new URL((await nav).url()).searchParams.get('panier') ?? '').split(',')).toEqual(['p1', 'p2']);
  expect(errors).toEqual([]);
});

test('a panier kept before prices were noted: the first visit claims no change and notes what it shows; a later change is named', async ({ page }) => {
  const prix = { p1: 11_500, p2: 8_500 };
  const errors = await ouvrir(page, prix, ['p1', 'p2']);
  await monPanier(page).click();
  await expect(pagePanier(page).locator('[data-role="panier-change"]')).toHaveCount(0);
  await expect(pagePanier(page).locator('[data-action="panier-payer"]')).toHaveText('Payer les 2 articles ensemble');

  prix.p2 = 8_000; // and down is a change too
  await revenir(page);
  await monPanier(page).click();
  await expect(rangee(page, 'p2').locator('[data-etat="prix"]')).toHaveText(/^Prix actualisé · avant 8\s500\sFCFA$/);
  await expect(rangee(page, 'p1').locator('[data-etat="dispo"]')).toHaveText('Disponible');
  await expect(pagePanier(page).locator('.vt-primbtn')).toHaveText('Accepter le nouveau prix');
  expect(errors).toEqual([]);
});

test('her way out without agreeing: « Continuer mes achats » changes nothing; « retirer » takes the article off, its price with it; added back, it carries today\'s price', async ({ page }) => {
  const prix = { p1: 11_500, p2: 8_500 };
  const errors = await ouvrir(page, prix);
  await tuilePanier(page, 'p1').click();
  await tuilePanier(page, 'p2').click();
  prix.p1 = 13_000;
  await revenir(page);

  await monPanier(page).click();
  await pagePanier(page).getByRole('button', { name: 'Continuer mes achats' }).click();
  await expect(pagePanier(page)).toHaveCount(0);
  await monPanier(page).click();
  await expect(rangee(page, 'p1').locator('[data-etat="prix"]')).toBeVisible(); // still asked: closing is not a yes

  await pagePanier(page).getByRole('button', { name: 'Retirer Sac à main caramel du panier' }).click();
  await expect(rangee(page, 'p1')).toHaveCount(0);
  await expect(pagePanier(page).locator('[data-role="panier-change"]')).toHaveCount(0);
  await expect(pagePanier(page).locator('.vt-primbtn')).toHaveText('Ouvrir l’article'); // the one left opens its own page
  await pagePanier(page).getByRole('button', { name: 'Continuer mes achats' }).click();

  await tuilePanier(page, 'p1').click(); // back in, at the price her tile shows now
  await monPanier(page).click();
  await expect(pagePanier(page).locator('[data-etat="prix"]')).toHaveCount(0);
  await expect(pagePanier(page).locator('[data-action="panier-payer"]')).toHaveText('Payer les 2 articles ensemble');
  expect(errors).toEqual([]);
});
