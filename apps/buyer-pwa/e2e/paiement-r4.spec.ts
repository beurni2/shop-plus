import { expect, test, type Page } from '@playwright/test';

/**
 * REDESIGN-R4 B36-B42 — THE PAYMENT PAGES, DRIVEN (the 2026-08-10 screen law).
 * The demo build (port 4173): the real bundle in a real browser, nothing in
 * the app stubbed. The real service's road is walked in checkout-real.spec.
 *
 * The four questions, at every step: did the page survive the tap · is the
 * one action present, pressable and wired · does what fires by itself leave
 * her a way on · can she reach the next page.
 *
 * Its bound, stated like every walk's: it claims NOTHING about appearance.
 */

const N = ' ';

async function jusquAuPaiement(page: Page): Promise<void> {
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor();
  const aujourdhui = page.locator('[data-action="choix-livraison"][data-choix="today"]');
  if ((await aujourdhui.count()) > 0) await aujourdhui.click();
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"][data-etat="choix"]').waitFor();
}

test('B36 → B38 → B41 · a real radio choice, by tap and by keyboard, then paid: the receipt says what is left at her door, and the way back to her boutique works', async ({ page }) => {
  await jusquAuPaiement(page);
  const groupe = page.getByRole('radiogroup', { name: 'Comment payer ?' });
  await expect(groupe).toBeVisible();
  const a = groupe.getByRole('radio', { name: /Tout payer maintenant/ });
  const b = groupe.getByRole('radio', { name: /Payer le produit à la livraison/ });
  const payer = page.locator('[data-action="payer"]');

  // Nothing chosen: neither checked, and the action waits for her choice.
  await expect(a).toHaveAttribute('aria-checked', 'false');
  await expect(b).toHaveAttribute('aria-checked', 'false');
  await expect(payer).toBeDisabled();

  // A tap on B: B is hers, the action names B's own figure, and her place is kept.
  await b.click();
  await expect(b).toHaveAttribute('aria-checked', 'true');
  await expect(a).toHaveAttribute('aria-checked', 'false');
  await expect(b).toBeFocused();
  await expect(payer).toBeEnabled();
  await expect(payer).toContainText(`1${N}000`);

  // The arrow keys move the choice, as in any radio group, and the focus follows.
  await page.keyboard.press('ArrowUp');
  await expect(a).toHaveAttribute('aria-checked', 'true');
  await expect(a).toBeFocused();
  await expect(payer).toContainText(`12${N}500`);
  await page.keyboard.press('ArrowDown');
  await expect(b).toHaveAttribute('aria-checked', 'true');
  await expect(b).toBeFocused();
  // …and wraps round at the end of the group.
  await page.keyboard.press('ArrowRight');
  await expect(a).toHaveAttribute('aria-checked', 'true');
  await expect(a).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(b).toHaveAttribute('aria-checked', 'true');
  await expect(b).toBeFocused();

  // An arrow with Ctrl (or Alt, or Cmd) is the browser's, not the group's.
  await page.keyboard.press('Control+ArrowUp');
  await expect(b).toHaveAttribute('aria-checked', 'true');

  // Only the chosen one sits in the Tab order.
  await expect(b).toHaveAttribute('tabindex', '0');
  await expect(a).toHaveAttribute('tabindex', '-1');

  // Pay: the operator page, then the receipt.
  await payer.click();
  await page.locator('[data-screen="C5"][data-etat="operateur"]').waitFor();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 10_000 });
  const recu = page.locator('[data-screen="C6"]');
  await expect(recu).toContainText('Commande confirmée.');
  await expect(recu.locator('[data-role="reste-livraison"]')).toHaveText(`À payer à la livraison : 11${N}500${N}FCFA`);
  await expect(page.locator('[data-action="suivre"]')).toBeEnabled();

  // « Retour à la boutique » takes her to her boutique.
  const retour = page.getByRole('button', { name: 'Retour à la boutique' });
  await expect(retour).toBeEnabled();
  await retour.click();
  await expect(page).toHaveURL(/\/v\/aicha-4821/);
});

test('B41 · mode A: the receipt says the true nothing — 0 FCFA at the door', async ({ page }) => {
  await jusquAuPaiement(page);
  await page.getByRole('radio', { name: /Tout payer maintenant/ }).click();
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 10_000 });
  await expect(page.locator('[data-role="reste-livraison"]')).toHaveText(`À payer à la livraison : 0${N}FCFA`);
});

test('B39 · B40 · waiting is told not to pay twice; a failure keeps its retry; neither offers a way out of the order', async ({ page }) => {
  await page.goto('/?demo-cliente=C6&conf=operateur');
  const attente = page.locator('[data-etat="attente-operateur"]');
  await attente.waitFor();
  await expect(attente).toContainText('Ne payez pas une deuxième fois.');
  await expect(page.getByRole('button', { name: 'Retour à la boutique' })).toHaveCount(0);

  await page.goto('/?demo-cliente=C6&conf=echec');
  const echec = page.locator('[data-etat="echec"]');
  await echec.waitFor();
  await expect(page.locator('[data-action="reessayer-paiement"]')).toBeEnabled();
  await expect(echec).not.toContainText('Ne payez pas une deuxième fois.');
  await expect(page.getByRole('button', { name: 'Retour à la boutique' })).toHaveCount(0);
});
