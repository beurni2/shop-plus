import { expect, test, type Route } from '@playwright/test';

/**
 * A PRICE ASK THAT NEVER ANSWERS ENDS ON THE HONEST CARD, NEVER ON A SKELETON.
 *
 * The price is asked of the service when she taps « Continuer ». An ask that
 * never settles is ended after the limit the order reads already use (twelve
 * seconds — slow on a congested cell, not broken): she sees « Pas de
 * connexion. … Rien n'a été payé. » with « Réessayer », which really asks
 * again, and her way back.
 *
 * On the port-4176 build (the real quote port against a scripted service):
 * every price ask is held unanswered; nothing else is stubbed.
 */

const BASE = 'http://127.0.0.1:4176';
const ENTRY = `${BASE}/?demo-signed=aicha-4821`;

test('the price ask held unanswered: the card says no connection and nothing paid; « Réessayer » asks again; the way back is there', async ({ page }) => {
  test.setTimeout(60_000);
  let demandes = 0;
  await page.route('**/checkout/quote', (_route: Route) => {
    demandes += 1; // held: never answered
  });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await expect.poll(() => demandes, { timeout: 10_000 }).toBeGreaterThan(0);

  await page.locator('[data-screen="REFUS"]').waitFor({ timeout: 25_000 });
  await expect(page.locator('[data-screen="squelette"]')).toHaveCount(0);
  const texte = await page.locator('main.cl-root').innerText();
  expect(texte).toContain('Pas de connexion.');
  expect(texte).toContain('Rien n’a été payé.');
  await expect(page.locator('[data-action="retour-c3"]').first()).toBeVisible();

  const avant = demandes;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect.poll(() => demandes, { timeout: 10_000 }).toBeGreaterThan(avant);
});
