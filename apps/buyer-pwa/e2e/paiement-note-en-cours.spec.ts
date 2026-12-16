import { expect, test, type Page } from '@playwright/test';
import { commeInvitee } from './invitee';
import { ouvrirPont, type Pont, type Registre } from './pont-worker';

/**
 * ═══ HER PAYMENT IS ON ITS WAY: NO WAY BACK, ONE ORDER, ONE CHARGE ═══
 *
 * She pays. The provider takes the charge, and its answer never reaches her
 * phone. She used to be able to go back, record her voice note again and
 * pay again; the R4-SUITE pass closed that road (it could make a second order
 * beside the first). Now the screen offers no way back while the payment is
 * on its way, and the lost answer's card asks about that same order. One
 * order, one charge — and when the provider confirms it, she
 * is paid once and her reseller sees one sale.
 *
 * The same when her phone reads her price as run out meanwhile: a price that
 * ran out never makes a new order while a charge was sent on it. And the same
 * when it is her retry that is on its way, after a first try that failed: her
 * order reads « waiting », so it is kept.
 *
 * Driven through `pont-worker.ts`: the real-ports build, the storefront
 * service's own Worker under Miniflare, its sandbox provider, Boutik+'s
 * certified stand-in. Her phone's clock is the one native boundary moved
 * here; nothing of the app is stubbed. The walk asks the LEDGER (each order's
 * audit read) and her reseller's own sales read, never the screen alone.
 */

const BASE = 'http://127.0.0.1:4175';
const ROBE = { pv: 'pv-pont-en-cours', nom: 'Robe brodée bogolan', prix: 10_000 } as const;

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

/** Her phone's clock, moved on demand. */
async function horloge(page: Page): Promise<(ms: number) => Promise<void>> {
  await page.addInitScript(() => {
    const vrai = Date.now.bind(Date);
    Date.now = () => vrai() + ((window as unknown as { __avance?: number }).__avance ?? 0);
  });
  return async (ms) => {
    await page.evaluate((x) => { (window as unknown as { __avance?: number }).__avance = x; }, ms);
  };
}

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

async function marcher(
  page: Page,
  avant: (avancer: (ms: number) => Promise<void>) => Promise<void>,
  retente = false,
): Promise<void> {
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e.message ?? e)));
  let retenir = false;
  const avancer = await horloge(page);
  await commeInvitee(page);
  await pont.brancher(page, (method, path) => retenir && method === 'POST' && path === '/checkout/order');
  // A retry walk: the provider does not answer her first try (its certified time-out knob, which takes no money).
  await pont.paiement(retente ? { timeoutFirstNInitiates: 1 } : {});
  const ventesAvant = await pont.ventes();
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

  // She pays: the provider takes the charge, and its answer never reaches her phone.
  const dejaDemandees = demandees().length;
  if (retente) {
    await payerMaintenant(page);
    await page.locator('[data-etat="echec"]').waitFor({ timeout: 20_000 });
    retenir = true;
    await page.locator('[data-action="reessayer-paiement"]').click();
  } else {
    retenir = true;
    await payerMaintenant(page);
  }
  await expect.poll(() => demandees().length, { timeout: 15_000 }).toBe(dejaDemandees + (retente ? 2 : 1));
  const premiere = demandees().at(-1)!;
  await expect.poll(async () => (await pont.registre(premiere)).state, { timeout: 15_000 }).toBe('payment_pending');
  await avant(avancer);

  // PIN EVOLVED (R4-SUITE): she used to go back here, record her note again
  // and pay, and this walk proved no second order came of it. That road is
  // gone — it was the double-order road — so the walk now proves there is no
  // way back while her payment is on its way, and that its answer, when it
  // comes, is the one she lands on.
  // PIN EVOLVED (R4-SUITE): until the service answers, the page says « envoi ».
  await expect(page.locator('[data-screen="C5"][data-etat="envoi"]')).toBeVisible();
  await expect(page.locator('[data-action="retour-c4"]'), 'no way back while her payment is on its way').toHaveCount(0);
  retenir = false;
  pont.relacher();
  // The held answer never reaches her phone: the page says so, and its one
  // button asks the service about THIS order (the same command), never a new one.
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 25_000 });
  await expect(page.locator('[data-action="retour-c4"]'), 'still no way back').toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 25_000 });

  // The ledger: every order she asked for is the first one, and it was charged once.
  expect(new Set(demandees().slice(dejaDemandees)), 'no second order').toEqual(new Set([premiere]));
  const registre = (await pont.registre(premiere)) as Registre & { attempts?: { outcome: string }[] };
  expect({ etat: registre.state, essais: registre.attempts?.map((a) => a.outcome) }, 'one charge that can take her money').toEqual({
    etat: 'payment_pending',
    essais: retente ? ['timeout', 'accepted'] : ['accepted'],
  });

  // The provider confirms it: she is paid once, and her reseller sees one sale.
  const cree = pont.appels.find((a) => a.path === '/checkout/order' && a.json['orderId'] === premiere)!;
  expect(await pont.confirmer(premiere, 'checkout', Number(cree.json['amountPaidAtCheckout']))).toBe(200);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 25_000 });
  expect((await pont.registre(premiere)).state).toBe('confirmed');
  expect((await pont.ventes()).filter((v) => !ventesAvant.includes(v))).toEqual([premiere]);
  expect(erreurs).toEqual([]);
}

test('her payment is on its way: no way back, and its own answer is the one she lands on — one order, one charge', async ({ page }) => {
  test.setTimeout(240_000);
  await marcher(page, async () => undefined);
});

test('the same when her phone reads the price as run out meanwhile: still no way back, still one order', async ({ page }) => {
  test.setTimeout(240_000);
  // Her phone's clock moves past the price's end (15 minutes) while the charge is on its way.
  await marcher(page, (avancer) => avancer(16 * 60_000));
});

test('the same when it is her retry that is on its way: no way back, one order, one charge', async ({ page }) => {
  test.setTimeout(240_000);
  await marcher(page, async () => undefined, true);
});
