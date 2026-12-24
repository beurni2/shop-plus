import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { commeInvitee } from './invitee';
import { ouvrirPont, type Pont } from './pont-worker';

/**
 * ═══ APERCU-DES-LIENS-1 — a shared link still opens her shop, now that the
 * site's function stands in front of it ═══
 *
 * Every buyer arrives by `/v/{slug}` or `/s/{slug}?pid=`, and on the host both
 * now pass through one function (apercu/worker.ts). So the BUILT site runs here
 * behind that built function, joined to the REAL storefront Worker, and a real
 * browser opens the links: as a person, and as a browser the function takes for
 * a chat's robot, which must reach the shop all the same.
 */

const PAGNE = { pv: 'pv-pont-apercu', nom: 'Pagne wax', prix: 7_000 } as const;

let pont: Pont;
let site = '';
test.beforeAll(async () => {
  pont = await ouvrirPont([PAGNE]);
  // The 4175 build: the published profile, its service base answered by the bridge.
  site = await pont.ouvrirLeSite(fileURLToPath(new URL('../.artifacts/dist-real', import.meta.url)));
});
test.afterAll(async () => {
  await pont?.fermer();
});

/** Open her shop's link and tap her article; then open the article's own link and press « Commander ». */
async function ouvrirSesLiens(page: Page): Promise<void> {
  await commeInvitee(page);
  await pont.brancher(page);
  await page.goto(`${site}/v/${pont.slug}`);
  await expect(page.locator('.vt-root[data-etat="ready"]')).toContainText('Boutique de Awa', { timeout: 20_000 });
  expect(new URL(page.url()).pathname).toBe(`/v/${pont.slug}`);
  await page.locator(`[data-action="produit"][data-pid="${PAGNE.pv}"]`).first().click();
  await expect(page.locator('[data-screen="C1"] .cl-prodtitle')).toHaveText('Pagne wax', { timeout: 20_000 });

  await page.goto(`${site}/s/${pont.slug}?pid=${PAGNE.pv}`);
  await expect(page.locator('[data-screen="C1"] .cl-prodtitle')).toHaveText('Pagne wax', { timeout: 20_000 });
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
}

test('a person opens her shop and her product, and starts an order', async ({ page }) => {
  await ouvrirSesLiens(page);
});

test.describe('a browser the function takes for a chat’s robot', () => {
  test.use({ userAgent: 'WhatsApp/2.22.20.72 A' });
  test('gets the page with her name in its head, and that page still opens her shop', async ({ page, request }) => {
    const lu = await (await request.get(`${site}/v/${pont.slug}`)).text();
    expect(lu).toContain('<meta property="og:title" content="Boutique de Awa" />');
    await ouvrirSesLiens(page);
  });
});
