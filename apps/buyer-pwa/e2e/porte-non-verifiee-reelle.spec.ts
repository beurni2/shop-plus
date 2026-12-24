import { expect, test, type Page } from '@playwright/test';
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
 */

const BASE = 'http://127.0.0.1:4175';
const ROBE = { pv: 'pv-pont-robe', nom: 'Robe brodée bogolan', prix: 10_000 } as const;
const PORTE = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

let pont: Pont;
test.beforeAll(async () => {
  pont = await ouvrirPont([ROBE]);
});
test.afterAll(async () => {
  await pont?.fermer();
});

const texte = async (page: Page): Promise<string> => (await page.locator('main.cl-root').innerText()).replace(/\s+/g, ' ');

test('the Worker’s door answer is lost on the way: « could not be checked », then « Réessayer » brings the same price back and she pays at her door', async ({ page }) => {
  test.setTimeout(120_000);
  let retenir = true;
  await commeInvitee(page);
  await pont.brancher(page, (method, path, corps) => retenir && method === 'POST' && path === '/checkout/quote' && corps['paymentMode'] === PORTE);
  await page.goto(`${BASE}/?/s/${pont.slug}&pid=${ROBE.pv}`);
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

  retenir = false;
  await page.locator('[data-action="verifier-choix-porte"]').click();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click({ timeout: 15_000 });

  // The Worker gave the same two quotes back: nothing new was priced.
  const devis = pont.appels.filter((a) => a.path === '/checkout/quote');
  const ids = (porte: boolean): unknown[] => devis.filter((a) => (a.corps['paymentMode'] === PORTE) === porte).map((a) => a.json['quoteId']);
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
