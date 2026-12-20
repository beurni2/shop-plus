import { expect, test } from '@playwright/test';

/**
 * PANIER-VITRINE-1 — THE WALK (the 2026-08-10 screen law, on this repo's own
 * harness: Playwright drives the REAL page in a real browser with real
 * localStorage). The founder's exact claim is the thing driven: she puts an
 * article in her panier, LEAVES (a genuine page reload — a fresh document,
 * a fresh script world), COMES BACK, and it is still there.
 *
 * PIN EVOLVED (REDESIGN-R4 B03/B14, 2026-12-15): the band above the showcase
 * became the « Mon panier » chip under her header (with its count) and her
 * panier page laid over the boutique. The four questions, on the live DOM:
 *   · did the tree survive the tap — the chip counts, the page opens;
 *   · is the action present AND pressable AND wired — the tile's button writes
 *     the store and the chip's count follows without navigation;
 *   · a way out — « retirer » removes it, the page says the panier is empty;
 *   · the next step — the row opens the article's own page.
 */

test('the panier survives leaving and coming back — no account, her phone remembers', async ({ page }) => {
  await page.goto('/?demo-vitrine=aicha-4821');
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  const monPanier = page.locator('[data-action="ouvrir-panier"]');
  const compte = monPanier.locator('.vt-action-n');
  const pagePanier = page.locator('[data-role="vitrine-couche"][data-couche="panier"]');
  // A clean start: the chip is there, with no count.
  await expect(monPanier).toBeVisible();
  await expect(compte).toHaveCount(0);

  // She puts the first in-stock article in her panier — the tap goes to the
  // deep-ink button beside the price (PANIER-BOUTON-1: the one add-to-panier
  // control, the art carries the heart alone), never to the product
  // navigation (closest() law).
  const chip = page.locator('.vt-tile .vt-tile-pan').first();
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(compte).toHaveText('1');
  await expect(page).toHaveURL(/demo-vitrine=aicha-4821/); // no navigation happened
  await monPanier.click();
  await expect(pagePanier).toBeVisible();
  const nom = await pagePanier.locator('[data-role="panier-article"] .vt-ligne-nom').first().innerText();
  expect(nom.length).toBeGreaterThan(0);

  // SHE LEAVES AND COMES BACK — a real reload: new document, new script world,
  // only her phone's storage carries the continuity.
  await page.reload();
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await expect(pagePanier).toHaveCount(0); // she lands on the boutique, not on a page over it
  await expect(compte).toHaveText('1');
  // …and the tile's button shows the kept state again.
  await expect(page.locator('.vt-tile .vt-tile-pan').first()).toHaveAttribute('aria-pressed', 'true');
  await monPanier.click();
  await expect(pagePanier.locator('[data-role="panier-article"] .vt-ligne-nom').first()).toHaveText(nom);
  // The row is wired to the product page (the next step exists).
  await expect(pagePanier.locator('[data-role="panier-article"] [data-action="produit"]').first()).toBeVisible();
  // NO TOTAL: one price per article, nothing summed (per-product truth).
  await expect(pagePanier.locator('.vt-ligne-prix')).toHaveCount(1);
  await expect(pagePanier).not.toContainText('Total');

  // THE WAY OUT — « retirer » empties her panier and the page says so.
  await pagePanier.locator('[data-role="panier-article"] .vt-ligne-retirer').first().click();
  await expect(pagePanier.locator('[data-role="panier-vide"]')).toBeVisible();
  await pagePanier.locator('.vt-primbtn').click(); // « Voir les produits »
  await expect(pagePanier).toHaveCount(0);
  await expect(compte).toHaveCount(0);
  await expect(page.locator('.vt-tile .vt-tile-pan').first()).toHaveAttribute('aria-pressed', 'false');
  // …and staying gone across another return.
  await page.reload();
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await expect(compte).toHaveCount(0);
});

/**
 * ANNONCES-1 — a short note is said out loud. « Dans votre panier, sur ce
 * téléphone » showed for three seconds and went, and a blind buyer's screen
 * reader never read it: nothing marked it as news. Now one status line,
 * empty and out of sight, is on the page BEFORE any note (a line that
 * arrives with its words is not read by every screen reader), each note is
 * written into it, and it is emptied when the note goes. The note she sees
 * is hidden from the screen reader, so she never hears it twice.
 */
test('ANNONCES-1 · her basket note is written in the status line that was on the page before it', async ({ page }) => {
  await page.goto('/?demo-vitrine=aicha-4821');
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  const ligne = page.locator('#sp-annonce[role="status"]');
  await expect(ligne, 'the status line is there before any note').toHaveCount(1);
  await expect(ligne).toHaveText('');
  await page.locator('.vt-tile .vt-tile-pan').first().click();
  await expect(ligne).toHaveText('Dans votre panier, sur ce téléphone');
  await expect(page.locator('.vt-toast'), 'the note she sees is not read a second time').toHaveAttribute('aria-hidden', 'true');
  await expect(ligne, 'emptied when the note goes').toHaveText('', { timeout: 6_000 });
});
