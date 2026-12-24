import { expect, test, type Page } from '@playwright/test';
import { commeInvitee } from './invitee';
import { ouvrirPont, type Pont } from './pont-worker';

/**
 * ═══ HER DOOR PAYMENT, on the REAL Worker, in a real browser ═══
 *
 * THE RULE KEPT: at the door, the screen says « not paid » only when the
 * service has said so. While the operator has not answered — she is still
 * typing her PIN in the sun, or the answer to her request is lost on weak
 * 3G — the screen keeps waiting and gives her two ways on: « Vérifier à
 * nouveau » (a read, never a charge) and « Réessayer le paiement », which
 * reads her order first and never asks for money already paid. Her request
 * has a time limit; when it is reached the screen starts watching her order.
 *
 * Driven through `pont-worker.ts`: the real-ports build, the storefront
 * service's own Worker, its sandbox provider. The walk plays the operator
 * (the signed door webhook) and asks the LEDGER (the order's audit read).
 */

const BASE = 'http://127.0.0.1:4175';
const ROBE = { pv: 'pv-pont-robe', nom: 'Robe brodée bogolan', prix: 10_000 } as const;
const PAS_ABOUTI = 'Le paiement n’a pas abouti.';

let pont: Pont;
test.beforeAll(async () => {
  pont = await ouvrirPont([ROBE]);
});
test.afterAll(async () => {
  await pont?.fermer();
});

const texte = async (page: Page): Promise<string> => (await page.locator('main.cl-root').innerText()).replace(/\s+/g, ' ');
const chargesPorte = (): number => pont.appels.filter((a) => a.method === 'POST' && /\/door-charge$/.test(a.path)).length;

/** Her real link → C1 → … → paid at checkout → the rider at her door → the check page. */
async function jusquAuControle(page: Page, mode: 'A' | 'B', retenir?: (method: string, path: string) => boolean): Promise<{ orderId: string; duAlaPorte: number }> {
  const avant = pont.commandes().length;
  await commeInvitee(page);
  await pont.brancher(page, retenir);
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
  await page.locator(`[data-action="choix-paiement"][data-mode="${mode}"]`).click();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => pont.commandes().length, { timeout: 15_000 }).toBe(avant + 1);
  const orderId = pont.commandes().at(-1)!;
  const cree = pont.appels.find((a) => a.path === '/checkout/order' && a.json['orderId'] === orderId)!;
  expect(await pont.confirmer(orderId, 'checkout', Number(cree.json['amountPaidAtCheckout']))).toBe(200);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 25_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await pont.jusquALaPorteDe(orderId);
  await page.locator('[data-action="porte"]').waitFor({ timeout: 30_000 });
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
  return { orderId, duAlaPorte: Number(cree.json['amountDueAtDelivery']) };
}

/** The same road for a product paid at the door, up to « Le produit est conforme ». */
async function jusquALaPorte(page: Page, retenir?: (method: string, path: string) => boolean): Promise<{ orderId: string; duAlaPorte: number }> {
  const porte = await jusquAuControle(page, 'B', retenir);
  await page.locator('[data-action="porte-bon"]').click();
  return porte;
}

test('the operator confirms 40 s after her request: the screen keeps waiting with « Vérifier à nouveau », never « pas abouti », and her code comes on that read', async ({ page }) => {
  test.setTimeout(180_000);
  const avantPorte = chargesPorte();
  const { orderId, duAlaPorte } = await jusquALaPorte(page);
  await page.locator('[data-etat="paiement-porte"]').waitFor({ timeout: 15_000 });
  await expect.poll(chargesPorte, { timeout: 15_000 }).toBe(avantPorte + 1);
  await page.waitForTimeout(38_000);
  const avant = await pont.registre(orderId);
  expect(avant.doorLeg, 'the operator has not answered: the ledger says neither paid nor refused').toBe('due');
  expect(avant.doorAttempts).toHaveLength(1);
  expect(await texte(page), 'never « not paid » while the ledger has not said so').not.toContain(PAS_ABOUTI);
  await expect(page.getByRole('button', { name: 'Vérifier à nouveau' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Réessayer le paiement' })).toBeEnabled();
  // The operator confirms now; she taps « Vérifier à nouveau »: a read, never a charge.
  expect(await pont.confirmer(orderId, 'door', duAlaPorte)).toBe(200);
  await page.getByRole('button', { name: 'Vérifier à nouveau' }).click();
  await expect(page.locator('[data-screen="C9"]')).toBeVisible({ timeout: 20_000 });
  const apres = await pont.registre(orderId);
  expect(apres.doorLeg).toBe('paid');
  expect(apres.doorAttempts, 'one door attempt on the ledger').toHaveLength(1);
  expect(chargesPorte(), 'no second door request').toBe(avantPorte + 1);
});

test('the operator confirmed, then she taps « Réessayer le paiement »: her order is read first, no money is asked again, and her code comes', async ({ page }) => {
  test.setTimeout(180_000);
  // The bridge serves the whole file: count this walk's requests from here.
  const avantPorte = chargesPorte();
  const { orderId, duAlaPorte } = await jusquALaPorte(page);
  await page.locator('[data-etat="paiement-porte"]').waitFor({ timeout: 15_000 });
  await expect.poll(chargesPorte, { timeout: 15_000 }).toBe(avantPorte + 1);
  const charges = chargesPorte();
  await page.waitForTimeout(38_000);
  expect(await pont.confirmer(orderId, 'door', duAlaPorte)).toBe(200);
  expect((await pont.registre(orderId)).doorLeg).toBe('paid');
  await page.getByRole('button', { name: 'Réessayer le paiement' }).click();
  await expect(page.locator('[data-screen="C9"]')).toBeVisible({ timeout: 20_000 });
  expect(await texte(page)).not.toContain(PAS_ABOUTI);
  expect(chargesPorte(), 'no door request after her money was taken').toBe(charges);
  expect((await pont.registre(orderId)).doorAttempts).toHaveLength(1);
});

test('the answer to her door request never reaches her phone: within the time limit the screen watches her order, and her code comes once the operator confirms', async ({ page }) => {
  test.setTimeout(180_000);
  const { orderId, duAlaPorte } = await jusquALaPorte(page, (method, path) => method === 'POST' && /\/door-charge$/.test(path));
  // The Worker decided (the ledger holds her attempt); her phone never heard.
  await expect.poll(async () => (await pont.registre(orderId)).doorAttempts?.length ?? 0, { timeout: 15_000 }).toBe(1);
  // Her request's time limit has passed and the operator has still not
  // answered: the screen watches, and says nothing about her money.
  await page.waitForTimeout(20_000);
  expect((await pont.registre(orderId)).doorLeg, 'the ledger says neither paid nor refused').toBe('due');
  await expect(page.locator('[data-etat="paiement-porte"]')).toBeVisible();
  expect(await texte(page), 'never « not paid » while the ledger has not said so').not.toContain(PAS_ABOUTI);
  expect(await pont.confirmer(orderId, 'door', duAlaPorte)).toBe(200);
  await expect(page.locator('[data-screen="C9"]'), 'her code, without a tap, once the time limit has passed').toBeVisible({ timeout: 45_000 });
  expect(await texte(page)).not.toContain(PAS_ABOUTI);
  expect((await pont.registre(orderId)).doorAttempts).toHaveLength(1);
});

test('she paid everything at checkout: the check page asks her for no money, and « Le produit est conforme » brings her code', async ({ page }) => {
  test.setTimeout(120_000);
  const avantPorte = chargesPorte();
  const { orderId, duAlaPorte } = await jusquAuControle(page, 'A');
  expect(duAlaPorte, 'nothing is left for her door').toBe(0);
  const controle = await texte(page);
  expect(controle).toContain('Ouvrez. Vérifiez. Tout est déjà payé.');
  expect(controle, 'no word that asks her to pay').not.toMatch(/payez|Reste à payer/i);
  await page.locator('[data-action="porte-bon"]').click();
  await expect(page.locator('[data-screen="C9"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-role="code-revele"]')).toBeVisible({ timeout: 20_000 });
  expect(chargesPorte(), 'nothing was asked at her door').toBe(avantPorte);
  expect((await pont.registre(orderId)).doorLeg).toBe('none');
});

test('she paid at her door, then goes back to the check page from her code: it says that everything is paid, and her code is one tap away', async ({ page }) => {
  test.setTimeout(150_000);
  const { orderId, duAlaPorte } = await jusquAuControle(page, 'B');
  const avant = await texte(page);
  expect(avant).toContain('Ouvrez. Vérifiez. Ensuite seulement, payez.');
  expect(avant).toContain('Reste à payer, après inspection');
  await page.locator('[data-action="porte-bon"]').click();
  await page.locator('[data-etat="paiement-porte"]').waitFor({ timeout: 15_000 });
  expect(await pont.confirmer(orderId, 'door', duAlaPorte)).toBe(200);
  await expect(page.locator('[data-role="code-revele"]')).toBeVisible({ timeout: 45_000 });
  const demandes = chargesPorte();
  // A doubt after paying: « Signaler un problème », a reason, « Retour ».
  await page.locator('[data-action="signaler-c9"]').click();
  await page.locator('[data-action="motif"]').first().click();
  await expect(page.locator('[data-role="report-note"]'), 'her money would come back').toContainText('votre argent vous revient');
  await page.locator('[data-action="retour-inspection"]').click();
  const apres = await texte(page);
  expect(apres).toContain('Ouvrez. Vérifiez. Tout est déjà payé.');
  expect(apres, 'nothing asks her to pay again').not.toMatch(/payez|Reste à payer/i);
  await page.locator('[data-action="porte-bon"]').click();
  await expect(page.locator('[data-role="code-revele"]')).toBeVisible({ timeout: 20_000 });
  expect(chargesPorte(), 'no second payment').toBe(demandes);
});
