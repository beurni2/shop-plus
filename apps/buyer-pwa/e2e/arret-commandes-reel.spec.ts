import { expect, test, type Page } from '@playwright/test';
import { commeInvitee } from './invitee';
import { ouvrirPont, type Pont } from './pont-worker';

/**
 * ═══ ARRET-COMMANDES-1 — the founder stops new orders while she is buying,
 * on the REAL Worker, in a real browser ═══
 *
 * He presses his button; she asks for her price. She must be told the truth
 * calmly (orders are paused for a moment, nothing was paid), keep a way
 * forward, and lose nothing: once he lifts it, « Réessayer » gives her the
 * price and she pays. For one article and for her whole basket. The LEDGER
 * decides whether an order exists (`pont-worker.ts`).
 */

const BASE = 'http://127.0.0.1:4175';
const ROBE = { pv: 'pv-pont-arret-robe', nom: 'Robe brodée bogolan', prix: 10_000 } as const;
const PAGNE = { pv: 'pv-pont-arret-pagne', nom: 'Pagne wax', prix: 7_000 } as const;

let pont: Pont;
test.beforeAll(async () => {
  pont = await ouvrirPont([ROBE, PAGNE]);
});
test.afterAll(async () => {
  await pont?.fermer();
});

const texte = async (page: Page): Promise<string> => (await page.locator('main.cl-root').innerText()).replace(/\s+/g, ' ');

/** « Commander », her quartier, her landmark, her number: the ask for her price leaves. */
async function demanderSonPrix(page: Page): Promise<void> {
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
}

/** Told calmly, nothing paid, and a second ask while it is still on is told the same. */
async function commandesSuspendues(page: Page): Promise<void> {
  const reessayer = page.locator('[data-action="reessayer-prix"]');
  await reessayer.waitFor({ timeout: 15_000 });
  for (let i = 0; i < 2; i += 1) {
    const lu = await texte(page);
    expect(lu).toContain('Les commandes sont suspendues un moment.');
    expect(lu).toContain('Rien n’a été payé.');
    if (i === 0) {
      const demandes = pont.appels.length;
      await reessayer.click();
      await expect.poll(() => pont.appels.length, { timeout: 15_000 }).toBeGreaterThan(demandes);
      await reessayer.waitFor({ timeout: 15_000 });
    }
  }
}

/** Lifted: the same button gives her the price, and she reaches « Payer ». */
async function reprendreEtPayer(page: Page): Promise<void> {
  await page.locator('[data-action="reessayer-prix"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
}

test('one article: orders are paused before her price, « Réessayer » says so again while they are, and gives her the price once they are not', async ({ page }) => {
  test.setTimeout(120_000);
  await commeInvitee(page);
  await pont.brancher(page);
  await pont.arreterLesCommandes(true);
  // Her shop's page and the product still open while orders are paused.
  await page.goto(`${BASE}/?/s/${pont.slug}&pid=${ROBE.pv}`);
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 20_000 });
  await demanderSonPrix(page);
  await commandesSuspendues(page);
  expect(pont.commandes(), 'no order exists').toEqual([]);

  await pont.arreterLesCommandes(false);
  await reprendreEtPayer(page);
  await expect.poll(() => pont.commandes().length, { timeout: 15_000 }).toBe(1);
  const orderId = pont.commandes()[0]!;
  const cree = pont.appels.find((a) => a.path === '/checkout/order' && a.json['orderId'] === orderId)!;
  expect(await pont.confirmer(orderId, 'checkout', Number(cree.json['amountPaidAtCheckout']))).toBe(200);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 25_000 });
  expect((await pont.registre(orderId)).state).toBe('confirmed');
});

test('her basket: the same calm words, never an article struck off, and the whole basket paid once orders resume', async ({ page }) => {
  test.setTimeout(120_000);
  await commeInvitee(page);
  await pont.brancher(page);
  await page.goto(`${BASE}/?/v/${pont.slug}`);
  for (const pv of [ROBE.pv, PAGNE.pv]) {
    const sac = page.locator(`button.vt-tile-pan[data-action="panier"][data-pid="${pv}"]`);
    await sac.waitFor({ timeout: 20_000 });
    await sac.click();
    await expect(sac).toHaveAttribute('aria-pressed', 'true');
  }
  await page.locator('[data-action="ouvrir-panier"]').click();
  await page.locator('[data-action="panier-payer"]').click();
  await page.waitForURL(new RegExp(`/s/${pont.slug}\\?panier=`));
  const panier = new URL(page.url()).searchParams.get('panier')!;
  await page.goto(`${BASE}/?/s/${pont.slug}&panier=${encodeURIComponent(panier)}`);
  await page.locator('[data-screen="C1"][data-panier]').waitFor({ timeout: 15_000 });

  await pont.arreterLesCommandes(true);
  await demanderSonPrix(page);
  await commandesSuspendues(page);
  expect(pont.paiements(), 'no payment exists').toEqual([]);

  await pont.arreterLesCommandes(false);
  await reprendreEtPayer(page);
  await expect.poll(() => pont.paiements().length, { timeout: 15_000 }).toBe(1);
  const paye = pont.appels.find((a) => a.path === '/checkout/group' && a.json['groupId'] === pont.paiements()[0])!;
  expect((paye.json['articles'] as unknown[]).length, 'both articles').toBe(2);
});
