import { expect, test } from '@playwright/test';

/**
 * WO-SIGNED-LINK — the product deep-link `/s/{slug}`, « the one she
 * sends » (§6.2.1 Arrival; SP-I09). The signed offer now mounts the pixel-for-
 * pixel PWA CLIENTE C1 (Édition Indigo) in HER habillage. These lock the FROZEN
 * guarantees the redesign must preserve: (1) the offer's product page MOUNTS
 * with her signed price; (2) her arrival is RECORDED on land exactly as `/v/`
 * records it; (3) her full vitrine is REACHABLE from the offer; and the honest
 * not-found / out-of-stock / private paths.
 *
 * Driven through the `?demo-signed=` harness (pathname stays at root) — under
 * `vite preview`'s relative base a restored deep pathname never boots the app
 * (the SAME constraint the other reachability specs carry). The real-pathname
 * parse is pinned in test/signed-product-link.test.ts; both feed one block.
 */

const NNBSP = String.fromCharCode(0x202f);
const ARRIVALS_KEY = 'shop-plus.arrivals.v1';

async function arrivals(page: import('@playwright/test').Page) {
  return page.evaluate((key) => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as { scope: string; resellerId: string }[]) : [];
    } catch {
      return [];
    }
  }, ARRIVALS_KEY);
}

test('the product link opens the offer — S1 mounts, arrival is locked to her, her vitrine is one tap away', async ({ page }) => {
  await page.goto('/?demo-signed=aicha-4821');

  // (1) the OFFER mounts — the pixel C1 product page, in the cliente namespace.
  const produit = page.locator('main.cl-root [data-screen="C1"]');
  await expect(produit).toBeVisible();
  await expect(page.locator('.cl-shopname')).toHaveText('Chez Aïcha Mode');
  // her signed price, byte-exact (money render-only).
  const amount = await page.locator('.cl-pb-hero').first().evaluate((el) => el.textContent);
  expect(amount).toBe(`11${NNBSP}500`);
  // SP-I03 on the rendered offer: no commission, no supplier, anywhere.
  const body = (await page.locator('body').innerText()).toLowerCase();
  expect(body).not.toContain('commission');
  expect(body).not.toContain('fournisseur');

  // (2) attribution is recorded on land EXACTLY as /v/ does — one identity-scope
  // arrival locked to her (SP-I09). A direct signed land never touched the
  // vitrine, so this is the only place it could have been recorded.
  const arr = await arrivals(page);
  expect(arr).toHaveLength(1);
  expect(arr[0]!.scope).toBe('identity');
  expect(arr[0]!.resellerId).toBe('res_aicha');

  // (3) her full storefront is REACHABLE — the header « Voir la boutique › »
  // carries her canon /v/{slug}, and the click actually navigates there.
  const voir = page.locator('.cl-voir[data-action="voir-boutique"]');
  await expect(voir).toHaveAttribute('data-slug', 'aicha-4821');
  const [request] = await Promise.all([
    page.waitForRequest(/\/v\/aicha-4821$/),
    voir.click(),
  ]);
  expect(new URL(request.url()).pathname).toMatch(/\/v\/aicha-4821$/);
});

test('the product link renders INDIGO — always, whatever her vitrine habillage (founder ruling 2026-07-22)', async ({ page }) => {
  // Aïcha's vitrine is laterite; the buyer C1→C9 flow no longer inherits it.
  await page.goto('/?demo-signed=aicha-4821');
  await expect(page.locator('.cl-cta')).toHaveCSS('background-color', 'rgb(62, 75, 140)'); // indigo accent
  const accent = await page
    .locator('main.cl-root')
    .evaluate((el) => getComputedStyle(el).getPropertyValue('--vt-accent').trim());
  expect(accent).toBe('#3E4B8C');
});

test('out-of-stock — the product link still resolves and lands on the épuisé offer', async ({ page }) => {
  // p3 (Sac cuir artisanal) is the real out-of-stock catalog product.
  await page.goto('/?demo-signed=aicha-4821&pid=p3');

  const produit = page.locator('main.cl-root [data-screen="C1"]');
  await expect(produit).toBeVisible();
  await expect(page.locator('.cl-prodtitle')).toHaveText('Sac cuir artisanal');
  // PIN EVOLVED (REDESIGN-R4 B11): no « Commander » at all on an épuisé
  // product, not even greyed — her boutique is the one act.
  await expect(page.locator('[data-action="commander"]')).toHaveCount(0);
  await expect(page.locator('.cl-cta-c1[data-action="voir-boutique"]')).toHaveAttribute('data-slug', 'aicha-4821');
  await expect(page.locator('.cl-epuise-stamp')).toContainText('ÉPUISÉ');
  await expect(page.locator('.cl-voir[data-action="voir-boutique"]')).toHaveAttribute('data-slug', 'aicha-4821');
  const amount = await page.locator('.cl-pb-epuise .cl-pb-hero').evaluate((el) => el.textContent);
  expect(amount).toBe(`17${NNBSP}000`);
  expect(await arrivals(page)).toHaveLength(1);
});

test('BUG 3 (regression) — a REAL shared pid opens THAT real product, never the demo robe', async ({ page }) => {
  // The reseller shares /s/{slug}?pid={vitrine-pid} (productShareUrl +
  // sharePidFor → p2/p5/…). p2 is « Pagne wax 6 yards » 20 500 — the cliente side
  // must resolve it against HER catalog, not fall back to the robe (11 500).
  await page.goto('/?demo-signed=aicha-4821&pid=p2');
  const produit = page.locator('main.cl-root [data-screen="C1"]');
  await expect(produit).toBeVisible();
  await expect(page.locator('.cl-prodtitle')).toHaveText('Pagne wax 6 yards');
  await expect(page.locator('.cl-prodtitle')).not.toHaveText('Robe brodée bogolan');
  const amount = await page.locator('.cl-pb-hero').first().evaluate((el) => el.textContent);
  expect(amount).toBe(`20${NNBSP}500`);

  // a second real product resolves to ITS own data too (p5 = Coffret karité 6 900).
  await page.goto('/?demo-signed=aicha-4821&pid=p5');
  await expect(page.locator('.cl-prodtitle')).toHaveText('Coffret karité pur');
  const amount5 = await page.locator('.cl-pb-hero').first().evaluate((el) => el.textContent);
  expect(amount5).toBe(`6${NNBSP}900`);
});

test('a bare product link (no pid) lands on her first real curated product', async ({ page }) => {
  await page.goto('/?demo-signed=aicha-4821');
  // curatedItems[0] = p1 (Robe brodée bogolan, 11 500) — her real default offer.
  await expect(page.locator('.cl-prodtitle')).toHaveText('Robe brodée bogolan');
  const amount = await page.locator('.cl-pb-hero').first().evaluate((el) => el.textContent);
  expect(amount).toBe(`11${NNBSP}500`);
});

test('an unresolvable ?pid falls to the honest not-found — never a silent product swap (PWA-CLEANUP-1)', async ({ page }) => {
  // zz9 is in NOBODY'S catalog. The slug resolves (she exists) but the link
  // names a product that does not — the honest invalid surface answers, and
  // no other product is offered in its place.
  await page.goto('/?demo-signed=aicha-4821&pid=zz9');
  await expect(page.locator('[data-etat="invalid"]')).toBeVisible();
  await expect(page.locator('[data-screen="C1"]')).toHaveCount(0);
  await expect(page.locator('.cl-prodtitle')).toHaveCount(0);
});

test('unknown / expired slug — honest not-found, and it pays nobody (no arrival recorded)', async ({ page }) => {
  await page.goto('/?demo-signed=inconnue-0000');

  // the honest not-found is the /v/ invalid surface — never a bespoke error wall.
  await expect(page.locator('[data-etat="invalid"]')).toBeVisible();
  await expect(page.locator('[data-screen="C1"]')).toHaveCount(0);
  // SP-I09 fails closed: a slug that resolves to nobody records NO arrival.
  expect(await arrivals(page)).toHaveLength(0);
});

test('privée vitrine — her product link still resolves the offer (loi 4; there is no directory to be listed in — DECOUVERTE-RETIREE-1)', async ({ page }) => {
  await page.goto('/?demo-signed=aicha-4821&demo-signed-profil=prive');

  // « il n'y a pas de boutique fermée » — the private storefront's link opens
  // the offer exactly like a public one; only the directory would hide her.
  const produit = page.locator('main.cl-root [data-screen="C1"]');
  await expect(produit).toBeVisible();
  await expect(page.locator('.cl-voir[data-action="voir-boutique"]')).toHaveAttribute('data-slug', 'aicha-4821');
  // resolved → her arrival is recorded, same as the public path.
  const arr = await arrivals(page);
  expect(arr).toHaveLength(1);
  expect(arr[0]!.resellerId).toBe('res_aicha');
});
