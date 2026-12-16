import { expect, test, type Page, type Route } from '@playwright/test';
import { commeInvitee } from './invitee';

/**
 * ═══ REDESIGN-R4 phase 7a — her boutique's compact row (B03), her coups de
 * cœur (B13) and her panier (B14, with B15 « Votre panier a changé » and B16
 * the empty one), walked on the PUBLISHED build ═══
 *
 * Port 4175 is built the deploy's way, so every port is the real HTTP adapter;
 * the service is scripted at the network with the bodies the Worker answers
 * (the vitrine-vraie walk's convention). The four questions, on the live DOM:
 * the tree survives every tap · each primary action is present, pressable and
 * wired · every page has its way out (« Retour », Escape, the phone's Back) ·
 * she reaches the next screen (the article's own page, the signed panier road,
 * the account doors). NOTHING here claims appearance.
 */

const BASE = 'http://127.0.0.1:4175';
test.use({ baseURL: BASE });

const SLUG = 'aicha-4821';
const PRODUITS = [
  { pid: 'p1', name: 'Sac à main caramel', priceFcfa: 11_500, inStock: true, assetRefs: [] as string[] },
  { pid: 'p2', name: 'Pagne wax 6 yards', priceFcfa: 8_500, inStock: true, assetRefs: [] as string[] },
  { pid: 'p3', name: 'Sandales tressées', priceFcfa: 6_000, inStock: false, assetRefs: [] as string[] },
];
const BOUTIQUE = {
  id: 'sf-e2e-r4-7a', slug: SLUG, resellerId: 'rs-e2e-r4-7a', name: 'Chez Aïcha Mode', zone: 'Rood Woko',
  curatedItems: PRODUITS.map((p) => p.pid), featuredItems: [],
  cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], productNotes: {},
  headerStyle: 'classique', discoverable: true, createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
};

/** Her shop at the network; `garde` seeds this phone's panier and hearts before the first script runs. */
async function ouvrir(page: Page, garde: { panier?: string[]; favoris?: string[] } = {}): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
  await commeInvitee(page);
  await page.addInitScript((g) => {
    try {
      if (sessionStorage.getItem('r4-7a-seme') !== null) return;
      sessionStorage.setItem('r4-7a-seme', '1');
      if (g.panier !== undefined) localStorage.setItem('shopplus.panier.v1', JSON.stringify({ 'aicha-4821': g.panier }));
      if (g.favoris !== undefined) localStorage.setItem('shopplus.favoris.v1', JSON.stringify(g.favoris));
    } catch {
      /* about:blank (a Back past her boutique) has no storage to seed */
    }
  }, garde);
  await page.route('**/api/s/**', async (route: Route) => {
    const url = new URL(route.request().url());
    const demandes = (url.searchParams.get('pid') ?? '').split(',').filter((p) => p !== '');
    const products = demandes.length > 0 ? PRODUITS.filter((p) => demandes.includes(p.pid)) : PRODUITS;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...BOUTIQUE, products }) });
  });
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  // GitHub Pages reaches a deep `/v/…` or `/s/…` address through its 404.html,
  // which re-addresses it as `/?/v/…`; `vite preview` has no such fallback, so a
  // reload or a tap's real navigation is re-addressed here the same way.
  await page.route(/^http:\/\/127\.0\.0\.1:4175\/(v|s)\//, (route) => {
    const u = new URL(route.request().url());
    const q = u.search ? `&${u.search.slice(1).replace(/&/g, '~and~')}` : '';
    return route.fulfill({ status: 302, headers: { location: `${BASE}/?/${u.pathname.slice(1)}${q}` } });
  });
  await page.goto(`/?/v/${SLUG}`);
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  return errors;
}

const rangee = (page: Page) => page.locator('[data-role="vitrine-actions"]');
const monPanier = (page: Page) => page.locator('[data-action="ouvrir-panier"]');
const mesCoeurs = (page: Page) => page.locator('[data-action="ouvrir-favoris"]');
const couche = (page: Page, kind: 'panier' | 'favoris') => page.locator(`[data-role="vitrine-couche"][data-couche="${kind}"]`);
const tuilePanier = (page: Page, pid: string) => page.locator(`.vt-root .vt-tile-pan[data-pid="${pid}"]`).first();

test.describe('B03 — the compact row under her header', () => {
  test('three chips, each with its word, before her articles; « Mon compte » opens the invitation for a guest, and she comes back', async ({ page }) => {
    const errors = await ouvrir(page);
    // R4-SUITE — her shop's name is the page's one main heading.
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(await page.locator('.vt-namerow v').innerText());
    await expect(rangee(page).locator('button')).toHaveCount(3);
    await expect(rangee(page)).toContainText('Mon compte');
    await expect(rangee(page)).toContainText('Coups de cœur');
    await expect(rangee(page)).toContainText('Mon panier');
    // under her header, before the first article
    const avant = await page.evaluate(() => {
      const r = document.querySelector('[data-role="vitrine-actions"]');
      const t = document.querySelector('.vt-root [data-action="produit"]');
      return r !== null && t !== null && (r.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    });
    expect(avant).toBe(true);
    // the old shell band is gone from the boutique: ONE « Mon compte » on the page
    await expect(page.locator('[data-role="mon-compte"]')).toHaveCount(1);
    await page.locator('[data-role="mon-compte"]').click();
    // PIN EVOLVED (REDESIGN-R4 B17): a guest's chip opens the invitation; its « Retour » brings her back.
    await expect(page.locator('[data-screen="compte-invitation"]')).toBeVisible();
    await page.locator('[data-action="compte-boutique"]').click();
    await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
    await expect(rangee(page).locator('button')).toHaveCount(3);
    expect(errors).toEqual([]);
  });

  test('R4-SUITE — back from « Mon compte », her boutique is the one she left: no new read, her place kept, even offline; a heart she took meanwhile follows', async ({ page, context }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const errors = await ouvrir(page);
    let lectures = 0;
    page.on('request', (r) => { if (r.url().includes('/api/s/')) lectures += 1; });
    // Her boutique rises in (0.32 s). A chip still moving makes the test driver
    // retry its tap with its own scroll to the chip, which moves her place before
    // she taps; a person taps a page that has settled, so the walk waits for it.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => undefined)),
      ),
    );
    await page.evaluate(() => window.scrollTo(0, 260));
    const y = await page.evaluate(() => window.scrollY);
    expect(y, 'the page is long enough to scroll').toBeGreaterThan(100);
    await rangee(page).locator('[data-role="mon-compte"]').click();
    await expect(page.locator('[data-screen="compte-invitation"]')).toBeVisible();
    // she marks a heart from another tab of this phone while her account is open
    await page.evaluate(() => localStorage.setItem('shopplus.favoris.v1', JSON.stringify(['p2'])));
    await context.setOffline(true);
    await page.locator('[data-action="compte-boutique"]').click();
    await expect(page.locator('.vt-root[data-etat="ready"]'), 'her boutique, not the offline card').toBeVisible();
    expect(lectures, 'no new read of her boutique').toBe(0);
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - y), 'her place kept').toBeLessThan(4);
    await expect(mesCoeurs(page).locator('.vt-action-n'), 'the heart taken meanwhile is counted').toHaveText('1');
    await expect(page.locator('[data-role="mon-compte"]'), 'her keyboard place: the chip that opened it').toBeFocused();
    await context.setOffline(false);
    expect(errors).toEqual([]);
  });

  test('the counts follow her taps on the tiles, and come back after she leaves', async ({ page }) => {
    const errors = await ouvrir(page);
    await expect(monPanier(page).locator('.vt-action-n')).toHaveCount(0);
    await tuilePanier(page, 'p1').click();
    await tuilePanier(page, 'p2').click();
    await expect(monPanier(page).locator('.vt-action-n')).toHaveText('2');
    await expect(monPanier(page)).toContainText('2 articles'); // said to a screen reader
    await page.locator('.vt-root [data-action="favori"][data-pid="p1"]').first().click(); // an épuisé tile is silent: no heart
    await expect(mesCoeurs(page).locator('.vt-action-n')).toHaveText('1');
    await page.reload();
    await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
    await expect(monPanier(page).locator('.vt-action-n')).toHaveText('2');
    await expect(mesCoeurs(page).locator('.vt-action-n')).toHaveText('1');
    expect(errors).toEqual([]);
  });
});

test.describe('B14 — her panier, a page laid over her boutique', () => {
  test('it opens on its title; « Retour », Escape and the phone\'s Back each close it, the focus back on « Mon panier »', async ({ page }) => {
    const errors = await ouvrir(page, { panier: ['p1'] });
    const url = page.url();
    await monPanier(page).click();
    const p = couche(page, 'panier');
    await expect(p).toBeVisible();
    await expect(p.locator('#vt-couche-titre')).toBeFocused();
    await expect(p.locator('#vt-couche-titre')).toHaveText('Mon panier');
    await p.locator('.vt-couche-retour').click();
    await expect(p).toHaveCount(0);
    await expect(monPanier(page)).toBeFocused();

    await monPanier(page).click();
    await expect(p).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(p).toHaveCount(0);
    await expect(monPanier(page)).toBeFocused();

    await monPanier(page).click();
    await expect(p).toBeVisible();
    await page.goBack();
    await expect(p).toHaveCount(0);
    await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible(); // still her boutique
    expect(page.url()).toBe(url);
    expect(errors).toEqual([]);
  });

  test('Tab stays inside the page: past the last control it comes back to « Retour », and Shift+Tab from the title goes to the last', async ({ page }) => {
    const errors = await ouvrir(page, { panier: ['p1', 'p2'] });
    await monPanier(page).click();
    const p = couche(page, 'panier');
    await expect(p.locator('#vt-couche-titre')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(p.getByRole('button', { name: 'Continuer mes achats' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(p.locator('.vt-couche-retour')).toBeFocused();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.closest('[data-role="vitrine-couche"]') !== null), `Tab ${i + 1} left the page`).toBe(true);
    }
    // A tap on the page's plain words keeps the keys inside it: Shift+Tab
    // wraps, Échap closes (verifier 7a: the focus fell to the body).
    await p.locator('.vt-couche-note').click();
    await page.keyboard.press('Shift+Tab');
    await expect(p.getByRole('button', { name: 'Continuer mes achats' })).toBeFocused();
    await p.locator('.vt-couche-note').click();
    await page.keyboard.press('Escape');
    await expect(p).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('B15 — a sold-out article stays, tagged; one she can no longer buy here is one line she removes; the pay button counts only what she can buy, and reaches the signed panier road', async ({ page }) => {
    const errors = await ouvrir(page, { panier: ['p1', 'p3', 'ancien', 'p2'] });
    await monPanier(page).click();
    const p = couche(page, 'panier');
    await expect(p.locator('[data-role="panier-change"]')).toContainText('Votre panier a changé');
    await expect(p.locator('[data-role="panier-change"]')).toContainText('2 articles ne peuvent pas être achetés pour le moment.');
    await expect(p.locator('[data-role="panier-article"][data-pid="p3"]')).toContainText('Épuisé pour le moment');
    await expect(p.locator('[data-role="panier-article"][data-pid="p3"] .vt-ligne-vis')).toBeDisabled();
    await expect(p.locator('[data-role="panier-absent"]')).toHaveText(/Un article n’est plus proposé par cette boutique\.\s*Retirer/);
    await expect(p).not.toContainText('Total');
    await expect(p.locator('.vt-ligne-prix')).toHaveCount(3); // one price per article she can see, nothing summed

    // She removes the line: the alert now counts one, and the chip three; the
    // focus stays on her list, on the row that took its place.
    await p.locator('[data-role="panier-absent"] button').click();
    await expect(p.locator('[data-role="panier-absent"]')).toHaveCount(0);
    await expect(p.getByRole('button', { name: 'Retirer Pagne wax 6 yards du panier' })).toBeFocused();
    await expect(p.locator('[data-role="panier-change"]')).toContainText('Un article ne peut pas être acheté pour le moment.');
    await expect(monPanier(page).locator('.vt-action-n')).toHaveText('3');

    // The next step: the two she can buy, paid together, on the signed road.
    const payer = p.locator('[data-action="panier-payer"]');
    await expect(payer).toHaveText('Payer les 2 articles ensemble');
    const nav = page.waitForRequest((r) => r.isNavigationRequest() && /\/s\/aicha-4821\?panier=/.test(r.url()));
    await payer.click();
    const pids = new URL((await nav).url()).searchParams.get('panier') ?? '';
    expect(pids.split(',')).toEqual(['p1', 'p2']);
    expect(errors).toEqual([]);
  });

  test('« retirer » on a row takes it off at once: the page, the chip and the tile\'s button all follow; the last one leaves the empty page (B16)', async ({ page }) => {
    const errors = await ouvrir(page, { panier: ['p2'] });
    await expect(tuilePanier(page, 'p2')).toHaveAttribute('aria-pressed', 'true');
    await monPanier(page).click();
    const p = couche(page, 'panier');
    // one article she can buy: its own page is the road
    await expect(p.locator('.vt-primbtn')).toHaveText('Ouvrir l’article');
    await p.getByRole('button', { name: 'Retirer Pagne wax 6 yards du panier' }).click();
    await expect(p.locator('[data-role="panier-vide"]')).toBeVisible();
    await expect(p.locator('#vt-couche-titre')).toHaveText('Votre panier est vide');
    await expect(monPanier(page).locator('.vt-action-n')).toHaveCount(0);
    await expect(page.locator('.vt-toast')).toBeVisible();
    await p.getByRole('button', { name: 'Voir les produits' }).click();
    await expect(p).toHaveCount(0);
    await expect(tuilePanier(page, 'p2')).toHaveAttribute('aria-pressed', 'false');
    expect(errors).toEqual([]);
  });

  test('a row opens the article\'s own page, and « Ouvrir l’article » does too', async ({ page }) => {
    const errors = await ouvrir(page, { panier: ['p2'] });
    await monPanier(page).click();
    const nav = page.waitForRequest((r) => r.isNavigationRequest() && /\/s\/aicha-4821\?pid=p2/.test(r.url()));
    await couche(page, 'panier').locator('[data-role="panier-article"] [data-action="produit"]').click();
    await nav;
    await page.goto(`/?/v/${SLUG}`);
    await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
    await monPanier(page).click();
    const nav2 = page.waitForRequest((r) => r.isNavigationRequest() && /\/s\/aicha-4821\?pid=p2/.test(r.url()));
    await couche(page, 'panier').getByRole('button', { name: 'Ouvrir l’article' }).click();
    await nav2;
    expect(errors).toEqual([]);
  });
});

test.describe('B14 — leaving from inside the page, and coming back', () => {
  test('an article opened from her panier: Back lands on her boutique once, with no page left over it and no second copy behind it', async ({ page }) => {
    const errors = await ouvrir(page, { panier: ['p2'] });
    await monPanier(page).click();
    await couche(page, 'panier').locator('[data-role="panier-article"] [data-action="produit"]').click();
    await expect(page.locator('[data-screen="C1"]')).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
    await expect(couche(page, 'panier')).toHaveCount(0);
    await expect(monPanier(page).locator('.vt-action-n')).toHaveText('1');
    // the next Back leaves her boutique: her panier's step went with her
    await page.goBack();
    await expect(page.locator('.vt-root')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('back from paying (the browser keeps the page): her panier is read again from the phone, the open page follows, and « retirer » never writes the old list back', async ({ page }) => {
    const errors = await ouvrir(page, { panier: ['p1', 'p2'] });
    await monPanier(page).click();
    const p = couche(page, 'panier');
    await expect(p.locator('[data-role="panier-article"]')).toHaveCount(2);
    // What the payment pages do to her phone while she is away: the paid
    // article leaves her panier. Then the browser shows this page again
    // from its memory, with the same event a real Back sends.
    await page.evaluate(() => {
      localStorage.setItem('shopplus.panier.v1', JSON.stringify({ 'aicha-4821': ['p2'] }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await expect(p.locator('[data-role="panier-article"]')).toHaveCount(1);
    await expect(monPanier(page).locator('.vt-action-n')).toHaveText('1');
    await expect(tuilePanier(page, 'p1')).toHaveAttribute('aria-pressed', 'false');
    await p.getByRole('button', { name: 'Retirer Pagne wax 6 yards du panier' }).click();
    await expect(p.locator('[data-role="panier-vide"]')).toBeVisible();
    // the paid article was not written back: nothing is left for this boutique
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('shopplus.panier.v1') ?? '{}')['aicha-4821'] ?? [])).toEqual([]);
    expect(errors).toEqual([]);
  });
  test('back to a page she left from (its step replaced by where she went): the browser\'s copy of the open page is put away, never left over her boutique', async ({ page }) => {
    const errors = await ouvrir(page, { panier: ['p1'] });
    await monPanier(page).click();
    await expect(couche(page, 'panier')).toBeVisible();
    // the entry the browser comes back to no longer carries the page's step
    await page.evaluate(() => {
      window.history.replaceState(null, '');
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await expect(couche(page, 'panier')).toHaveCount(0);
    await expect(monPanier(page).locator('.vt-action-n')).toHaveText('1');
    await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('B13 — her coups de cœur in this boutique', () => {
  test('the hearts she kept here, each with its price; the heart on the row takes it off and everything follows; then the empty page', async ({ page }) => {
    const errors = await ouvrir(page, { favoris: ['p1', 'p3', 'ailleurs'] });
    await expect(mesCoeurs(page).locator('.vt-action-n')).toHaveText('2'); // a heart from another shop is not counted here
    await mesCoeurs(page).click();
    const p = couche(page, 'favoris');
    await expect(p.locator('#vt-couche-titre')).toBeFocused();
    await expect(p.locator('[data-role="favori-article"]')).toHaveCount(2);
    await expect(p.locator('[data-role="favori-article"][data-pid="p3"]')).toContainText('Épuisé pour le moment');
    await expect(p).toContainText('Les articles de cette boutique que vous avez gardés sur ce téléphone.');
    await p.getByRole('button', { name: 'Retirer Sac à main caramel de mes coups de cœur' }).click();
    await expect(p.locator('[data-role="favori-article"]')).toHaveCount(1);
    await expect(mesCoeurs(page).locator('.vt-action-n')).toHaveText('1');
    await expect(page.locator('.vt-root [data-action="favori"][data-pid="p1"]').first()).toHaveAttribute('aria-pressed', 'false');
    await p.getByRole('button', { name: 'Retirer Sandales tressées de mes coups de cœur' }).click();
    await expect(p.locator('[data-role="favoris-vide"]')).toContainText('Touchez le cœur d’un article pour le garder ici.');
    await p.getByRole('button', { name: 'Voir les produits' }).click();
    await expect(p).toHaveCount(0);
    await expect(mesCoeurs(page)).toBeFocused();
    expect(errors).toEqual([]);
  });
});
