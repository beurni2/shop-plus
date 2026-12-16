import { expect, test, type Page } from '@playwright/test';
import { commeInvitee } from './invitee';
import { ouvrirPont, type Pont } from './pont-worker';

/**
 * ═══ HER PAYMENT FAILED, SHE RECORDED HER NOTE AGAIN, AND PAID ═══
 *
 * Her payment does not go through. From the failure screen's « Retour » she
 * goes back to her delivery details,
 * records her voice note again, and pays. The note she pays with is a new one,
 * so her payment is a NEW order with its own price, its own note and its own
 * erase; the failed order keeps the note it had. The new order is paid, and
 * nothing the failed order holds stands in its way: no article held, no
 * open order counted against her, no door code. Her reseller sees one sale.
 *
 * Driven through `pont-worker.ts`: the real-ports build, the storefront
 * service's own Worker under Miniflare, its sandbox provider, Boutik+'s
 * certified stand-in. While she pays the first time the provider does not
 * answer (its certified time-out knob, which takes no money); it is well
 * behaved again before she pays with her new note. The walk asks the LEDGER
 * (each order's audit read) and her reseller's own sales read, never the
 * screen alone.
 */

const BASE = 'http://127.0.0.1:4175';
const ROBE = { pv: 'pv-pont-note', nom: 'Robe brodée bogolan', prix: 10_000 } as const;

let pont: Pont;
test.beforeAll(async () => {
  pont = await ouvrirPont([ROBE]);
});
test.afterAll(async () => {
  await pont?.fermer();
});

/** The orders her payments asked for, in order (an order's id is its price's). */
const demandees = (): string[] =>
  pont.appels.filter((a) => a.method === 'POST' && a.path === '/checkout/order').map((a) => `ord-${String(a.corps['quoteId'])}`);

async function enregistrer(page: Page, demarrer = 'voix-demarrer'): Promise<void> {
  // B31: the note is made in its own sheet, and kept with « Garder ».
  await page.locator('[data-action="voix-ouvrir"]').click();
  await page.locator(`[data-action="${demarrer}"]`).click();
  await page.locator('[data-action="voix-arreter"]').waitFor();
  await page.waitForTimeout(1_200);
  await page.locator('[data-action="voix-arreter"]').click();
  await page.locator('[data-role="voice-recorded"]').waitFor();
  await page.locator('[data-action="voix-garder"]').click();
  await page.locator('[data-role="feuille"]').waitFor({ state: 'detached' });
}

async function payerMaintenant(page: Page): Promise<void> {
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
}

test('her payment fails; she goes back, records her note again and pays: a new order, paid, and the failed one blocks nothing', async ({ page }) => {
  test.setTimeout(240_000);
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e.message ?? e)));
  await commeInvitee(page);
  await pont.brancher(page);
  await page.goto(`${BASE}/?/s/${pont.slug}&pid=${ROBE.pv}`);
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 20_000 });
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await enregistrer(page);

  // The provider does not answer when she pays: her payment fails.
  await pont.paiement({ timeoutFirstNInitiates: 9 });
  await payerMaintenant(page);
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 20_000 });
  const echouee = demandees().at(-1)!;
  expect((await pont.registre(echouee)).state).toBe('payment_failed');

  // PIN EVOLVED (R4-SUITE): there is no way back while a payment is on its
  // way any more (that road made a second order beside an unanswered one).
  // From a payment KNOWN failed, the failure screen's « Retour » takes her back
  // to the payment choice, and from there to her delivery details (Q1: the
  // tree survives each tap).
  await page.locator('[data-etat="echec"] [data-action="retour-echec"]').click();
  await page.locator('[data-screen="C5"] [data-action="retour-c4"]').click();
  await page.locator('[data-screen="C4"]').waitFor();
  await page.locator('[data-screen="C4"] [data-action="retour-c3"]').first().click();
  await page.locator('[data-screen="C3"]').waitFor();
  // She records her note again.
  await enregistrer(page, 'voix-refaire');
  expect(demandees(), 'going back asked for nothing').toHaveLength(1);
  expect((await pont.registre(echouee)).state).toBe('payment_failed');
  await pont.paiement({});

  // Q2/Q4: « Continuer » and « Payer » are wired, and she reaches her payment.
  const avant = pont.commandes().length;
  await payerMaintenant(page);
  await expect.poll(() => pont.commandes().length, { timeout: 20_000 }).toBeGreaterThan(avant);
  const nouvelle = pont.commandes().at(-1)!;
  expect(nouvelle, 'the payment with her new note is a new order').not.toBe(echouee);
  const cree = pont.appels.filter((a) => a.path === '/checkout/order' && a.json['orderId'] === nouvelle).at(-1)!;
  expect(await pont.confirmer(nouvelle, 'checkout', Number(cree.json['amountPaidAtCheckout']))).toBe(200);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 25_000 });

  // The ledger: the new order is paid, the failed one stays failed, and her reseller sees one sale.
  const paye = await pont.registre(nouvelle);
  expect(paye.state, JSON.stringify(paye)).toBe('confirmed');
  expect((await pont.registre(echouee)).state).toBe('payment_failed');
  expect(await pont.ventes()).toEqual([nouvelle]);
  expect(erreurs).toEqual([]);
});
