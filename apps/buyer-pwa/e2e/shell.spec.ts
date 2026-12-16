import { expect, test } from '@playwright/test';
import { shopPlusTheme as theme } from '@platform/ui-tokens/legacy';
import { shopR4Colour } from '@platform/ui-tokens/shop-r4';

// DoD: "reseller shell + PWA shell boot with ui-tokens theme shop-plus".
// This drives the real built PWA in a real Chromium.

function hexToRgb(hex: string): string {
  const n = hex.replace('#', '');
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  return `rgb(${r}, ${g}, ${b})`;
}

test('the PWA shell boots on the shop-plus theme, the honest card as root', async ({ page }) => {
  // RACINE-HONNETE-1 (AUDIT-SHOP-2 F-19) — the root is the card that takes her
  // seller's link, never the demo directory.
  await page.goto('/');
  await expect(page).toHaveTitle('Shop+');
  await expect(page.locator('[data-screen="racine"]')).toBeVisible();
  // The shell itself still boots on the shop-plus theme's tokens…
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--c-paper'))).toBe(theme.colours.paper);
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--c-ink'))).toBe(theme.colours.ink);
  // …and PIN EVOLVED (REDESIGN-R4 B01, founder card « Yes, Modern Indigo »):
  // the front-door card is system chrome, so it wears Modern Indigo — the
  // wordmark in its primary, on its canvas — no longer the old ink on paper.
  const marque = page.locator('h1.racine-marque');
  await expect(marque).toHaveText('Shop+');
  await expect(marque).toHaveCSS('color', hexToRgb(shopR4Colour.primary));
  await expect(page.locator('body')).toHaveCSS('background-color', hexToRgb(shopR4Colour.canvas));
  await expect(page.locator('[data-role="boutique"]')).toHaveCount(0);
});

test('DECOUVERTE-RETIREE-1 (SP-I05 amended): the retired ?demo-boutiques= lever lands on the honest card — no store list, no search, no directory title', async ({ page }) => {
  await page.goto('/?demo-boutiques=default');
  await expect(page.locator('[data-screen="racine"]')).toBeVisible();
  await expect(page.locator('h1.bq-title')).toHaveCount(0);
  await expect(page.locator('[data-role="boutique"]')).toHaveCount(0);
  await expect(page.locator('[data-role="ordering-sentence"]')).toHaveCount(0);
  await expect(page.locator('input[type="search"]')).toHaveCount(0);
  // The one control the front door offers: the link her seller sent.
  await expect(page.locator('[data-role="racine-lien"]')).toBeVisible();
});

test('the page declares itself an installable PWA: manifest, a served 192/512 icon pair, theme-color, touch icon (INSTALLABLE-1)', async ({ page }) => {
  await page.goto('/');
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  // WO-4.2E: base './' — the manifest link is RELATIVE so the same build
  // serves local preview and GitHub Pages project hosting.
  expect(manifestHref).toBe('./manifest.webmanifest');
  const manifest = await page.request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBeTruthy();
  const corps = (await manifest.json()) as { icons: Array<{ src: string; sizes: string; purpose: string }> };
  expect(corps).toMatchObject({ name: 'Shop+', display: 'standalone' });
  // AUDIT-SHOP-2 F-20: with `"icons": []` no install prompt ever fired. Each
  // declared icon is a REAL served PNG of the declared size.
  expect(corps.icons.map((i) => i.sizes).sort()).toEqual(['192x192', '512x512']);
  for (const icone of corps.icons) {
    expect(icone.purpose).toBe('any maskable');
    const reponse = await page.request.get(new URL(icone.src, 'http://127.0.0.1:4173/manifest.webmanifest').href);
    expect(reponse.ok(), icone.src).toBeTruthy();
    expect(reponse.headers()['content-type']).toContain('image/png');
    const octets = await reponse.body();
    const taille = Number(icone.sizes.split('x')[0]);
    expect(octets.readUInt32BE(16), `${icone.src} width`).toBe(taille);
    expect(octets.readUInt32BE(20), `${icone.src} height`).toBe(taille);
  }
  // PIN EVOLVED (R4-SUITE): Shop+'s Modern Indigo, never the old orange.
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#3730A3');
  const touche = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect(touche).toBeTruthy();
  const toucheReponse = await page.request.get(new URL(touche ?? '', 'http://127.0.0.1:4173/').href);
  expect(toucheReponse.ok()).toBeTruthy();
  expect((await toucheReponse.body()).readUInt32BE(16)).toBe(180);
});

// The E2 order-view/checkout demos (?demo-order / ?demo-checkout) rode the
// legacy Grand Teint buyer surface, now retired. Equal-weight prominence in the
// pixel PARCOURS D'ACHAT is proven by e2e/achat.spec.ts (the « Un souci ? »
// danger-prominence lock) + the door/refusal semantics living in commerce-core.
