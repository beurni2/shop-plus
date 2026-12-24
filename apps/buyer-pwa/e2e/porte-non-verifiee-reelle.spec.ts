import { expect, test, type Page, type Route } from '@playwright/test';
import { commeInvitee } from './invitee';
import { ouvrirPont, type Pont } from './pont-worker';

/**
 * ═══ PORTE-NON-VERIFIEE-1 — the door answer that comes late, on the REAL
 * Worker, in a real browser ═══
 *
 * The Worker answers her door ask; the answer never reaches her phone in
 * time. Her payment choice says it could not be checked, never « Pas
 * disponible », and « Réessayer » asks the same price again: the Worker gives
 * back the very quotes it issued, and she pays at her door on that price. The
 * LEDGER decides (the order's own audit read, `pont-worker.ts`).
 *
 * And when the ask itself never reached the Worker, the door is priced only
 * when she asks again. Her seller may have changed her price since: the price
 * she was shown still stands for its quarter of an hour, the door's is another
 * one, and she must never be left between the two.
 */

const BASE = 'http://127.0.0.1:4175';
const ROBE = { pv: 'pv-pont-robe', nom: 'Robe brodée bogolan', prix: 10_000 } as const;
const SAC = { pv: 'pv-pont-sac', nom: 'Sac en cuir', prix: 10_000 } as const;
const PAGNE = { pv: 'pv-pont-pagne', nom: 'Pagne wax', prix: 10_000 } as const;
const PORTE = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

let pont: Pont;
test.beforeAll(async () => {
  pont = await ouvrirPont([ROBE, SAC, PAGNE]);
});
test.afterAll(async () => {
  await pont?.fermer();
});

const texte = async (page: Page): Promise<string> => (await page.locator('main.cl-root').innerText()).replace(/\s+/g, ' ');

const lien = (pv: string): string => `${BASE}/?/s/${pont.slug}&pid=${pv}`;

/** From the article's own link to her payment choice, where the door could not be checked. */
async function jusquauChoix(page: Page, pv: string): Promise<void> {
  await page.goto(lien(pv));
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 20_000 });
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  expect(await texte(page)).toContain('Nous n’avons pas pu vérifier ce choix.');
  expect(await texte(page)).not.toContain('Pas disponible');
}

/** The price asks of one walk, as the Worker answered them. */
const devisDe = (pv: string, porte: boolean) =>
  pont.appels.filter((a) => a.path === '/checkout/quote' && a.corps['pid'] === pv && (a.corps['paymentMode'] === PORTE) === porte);

test('the Worker’s door answer is lost on the way: « could not be checked », then « Réessayer » brings the same price back and she pays at her door', async ({ page }) => {
  test.setTimeout(120_000);
  let retenir = true;
  await commeInvitee(page);
  await pont.brancher(page, (method, path, corps) => retenir && method === 'POST' && path === '/checkout/quote' && corps['paymentMode'] === PORTE);
  await jusquauChoix(page, ROBE.pv);

  retenir = false;
  await page.locator('[data-action="verifier-choix-porte"]').click();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click({ timeout: 15_000 });

  // The Worker gave the same two quotes back: nothing new was priced.
  const ids = (porte: boolean): unknown[] => devisDe(ROBE.pv, porte).map((a) => a.json['quoteId']);
  expect(ids(false)).toHaveLength(2);
  expect(new Set(ids(false)).size).toBe(1);
  expect(ids(true)).toHaveLength(2);
  expect(new Set(ids(true)).size).toBe(1);

  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => pont.commandes().length, { timeout: 15_000 }).toBe(1);
  const orderId = pont.commandes()[0]!;
  const cree = pont.appels.find((a) => a.path === '/checkout/order' && a.json['orderId'] === orderId)!;
  expect(cree.corps['quoteId'], 'her order stands on the door price she was shown').toBe(ids(true)[0]);
  expect(await pont.confirmer(orderId, 'checkout', Number(cree.json['amountPaidAtCheckout']))).toBe(200);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 25_000 });
  const registre = await pont.registre(orderId);
  expect(registre.state).toBe('confirmed');
  expect(registre.doorLeg, 'the product is owed at her door').toBe('due');
  // 10 000 + 1 500 of the shop, delivery apart: to the franc.
  expect(Number(cree.json['amountDueAtDelivery'])).toBe(11_500);
});

/** Until `laisser` is called, her door ask never reaches the Worker. */
async function perdreLaPorte(page: Page): Promise<() => void> {
  let perdue = true;
  await page.route('**/api/checkout/quote', (route: Route) =>
    perdue && (route.request().postDataJSON() as Record<string, unknown> | null)?.['paymentMode'] === PORTE ? route.abort('connectionreset') : route.fallback());
  return () => { perdue = false; };
}

test('her door ask never arrived and her seller changed her price since: « Réessayer » leaves her the price she was shown, her choice and a way to pay it', async ({ page }) => {
  test.setTimeout(120_000);
  await commeInvitee(page);
  await pont.brancher(page);
  const laisser = await perdreLaPorte(page);
  await jusquauChoix(page, SAC.pv);
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  const montant = await page.locator('[data-action="payer"]').innerText();

  await pont.changerLaMarge(SAC.pv, 2_000);
  laisser();
  await page.locator('[data-action="verifier-choix-porte"]').click();
  await expect.poll(() => devisDe(SAC.pv, true).length, { timeout: 15_000 }).toBe(1);
  await expect(page.locator('[data-action="payer"]')).toHaveText(montant, { timeout: 15_000 });
  await expect(page.locator('[data-action="choix-paiement"][data-mode="A"]')).toHaveAttribute('aria-checked', 'true');
  expect(await texte(page)).toContain('Nous n’avons pas pu vérifier ce choix.');
  // Two prices, both the Worker's: the one she was shown, and the new one at the door.
  expect(devisDe(SAC.pv, false).map((a) => a.json['productSubtotal'])).toEqual([11_500, 11_500]);
  expect(devisDe(SAC.pv, true)[0]!.json['productSubtotal']).toBe(12_000);

  const avant = pont.commandes().length;
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => pont.commandes().length, { timeout: 15_000 }).toBe(avant + 1);
  const orderId = pont.commandes()[avant]!;
  const cree = pont.appels.find((a) => a.path === '/checkout/order' && a.json['orderId'] === orderId)!;
  expect(cree.corps['quoteId']).toBe(devisDe(SAC.pv, false)[0]!.json['quoteId']);
  expect(await pont.confirmer(orderId, 'checkout', Number(cree.json['amountPaidAtCheckout']))).toBe(200);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 25_000 });
  expect((await pont.registre(orderId)).state).toBe('confirmed');
  expect(Number(cree.json['amountPaidAtCheckout']), 'the price she was shown, to the franc').toBe(11_500 + Number(devisDe(SAC.pv, false)[0]!.json['deliveryFee']));
});

test('the same, and her page is opened again: the two prices disagree, neither is shown, and « Réessayer » brings today’s, door included', async ({ page }) => {
  test.setTimeout(120_000);
  await commeInvitee(page);
  await pont.brancher(page);
  const laisser = await perdreLaPorte(page);
  await jusquauChoix(page, PAGNE.pv);

  await pont.changerLaMarge(PAGNE.pv, 2_000);
  laisser();
  await page.goto(lien(PAGNE.pv)); // the same tab: what the page keeps for a reload stays
  const refus = page.locator('[data-screen="REFUS"][data-motif="amounts_disagree"]');
  await expect(refus).toBeVisible({ timeout: 20_000 });
  expect(await texte(page)).not.toContain('FCFA');

  await refus.locator('button.cl-cta').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click({ timeout: 15_000 });
  const avant = pont.commandes().length;
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => pont.commandes().length, { timeout: 15_000 }).toBe(avant + 1);
  const orderId = pont.commandes()[avant]!;
  const cree = pont.appels.find((a) => a.path === '/checkout/order' && a.json['orderId'] === orderId)!;
  expect(await pont.confirmer(orderId, 'checkout', Number(cree.json['amountPaidAtCheckout']))).toBe(200);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 25_000 });
  expect((await pont.registre(orderId)).doorLeg).toBe('due');
  expect(Number(cree.json['amountDueAtDelivery']), 'today’s price, to the franc').toBe(12_000);
});
