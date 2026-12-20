import { expect, test, type Page } from '@playwright/test';
import { rouvrirApresArret } from './onglet-arrete';
import { commeInvitee } from './invitee';
import { ouvrirPont, type Pont } from './pont-worker';

/**
 * ═══ ENVOIS-BORNES-1 — HER BASKET'S PAYMENT LEFT, THEN THE PAGE RELOADED:
 *     ONE PAYMENT, on the REAL Worker, in a real browser ═══
 *
 * She pays her basket. The Worker takes the payment, and its answer never
 * reaches her phone — the page reloads (a cheap Android killing the tab, a
 * tap on the browser's refresh). The page must come back on « Vérifier ma
 * commande », whose one button sends THAT payment again: the same command, so
 * the Worker answers the payment it already has. Never a fresh « Payer »,
 * where the other mode would be a second payment beside the first.
 *
 * Driven through `pont-worker.ts`: the real-ports build, the storefront
 * service's own Worker under Miniflare, its sandbox provider, Boutik+'s
 * certified stand-in. The walk asks the LEDGER (each order's audit read) and
 * the Worker's own answers, never the screen alone.
 */

const BASE = 'http://127.0.0.1:4175';
const BOGOLAN = { pv: 'pv-pont-recharge-bogolan', nom: 'Robe bogolan', prix: 10_000 } as const;
const PAGNE = { pv: 'pv-pont-recharge-pagne', nom: 'Pagne wax', prix: 7_000 } as const;

let pont: Pont;
test.beforeAll(async () => {
  pont = await ouvrirPont([BOGOLAN, PAGNE]);
});
test.afterAll(async () => {
  await pont?.fermer();
});

const paiementsDemandes = () => pont.appels.filter((a) => a.method === 'POST' && a.path === '/checkout/group');
/** Every price her basket asked: each article's quote, and the basket's totals. */
const prixDemandes = () => pont.appels.filter((a) => a.method === 'POST' && (a.path === '/checkout/quote' || a.path === '/checkout/group/price')).length;

/** Her basket of the two articles, up to the payment choice: returns the basket's own address. */
async function jusquAuChoix(page: Page): Promise<string> {
  await page.goto(`${BASE}/?/v/${pont.slug}`);
  for (const pv of [BOGOLAN.pv, PAGNE.pv]) {
    const sac = page.locator(`button.vt-tile-pan[data-action="panier"][data-pid="${pv}"]`);
    await sac.waitFor({ timeout: 20_000 });
    await sac.click();
    await expect(sac).toHaveAttribute('aria-pressed', 'true');
  }
  await page.locator('[data-action="ouvrir-panier"]').click();
  await page.locator('[data-action="panier-payer"]').click();
  await page.waitForURL(new RegExp(`/s/${pont.slug}\\?panier=`));
  const panier = new URL(page.url()).searchParams.get('panier')!;
  const lien = `${BASE}/?/s/${pont.slug}&panier=${encodeURIComponent(panier)}`;
  await page.goto(lien);
  await page.locator('[data-screen="C1"][data-panier]').waitFor({ timeout: 15_000 });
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
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  return lien;
}

test('her basket payment left and the page reloaded: « Vérifier ma commande », the same payment, one payment in the ledger', async ({ page }) => {
  test.setTimeout(240_000);
  let retenir = false;
  await commeInvitee(page);
  await pont.brancher(page, (method, path) => retenir && method === 'POST' && path === '/checkout/group');
  const lien = await jusquAuChoix(page);

  // She pays: the Worker takes the payment, and its answer is held.
  retenir = true;
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => paiementsDemandes().length, { timeout: 15_000 }).toBe(1);
  const premier = paiementsDemandes()[0]!;
  const groupId = String(premier.json['groupId']);
  expect(groupId, 'the Worker created the payment').toMatch(/\S/);

  // The phone stops her tab before the answer comes (no page code runs after
  // that), and she opens it again. Her basket's deep address is answered by
  // the Pages host in the form it hands the app; this preview server has no
  // deep-path restore, so the walk opens that form in the same tab, from her
  // session's notes as they stood when the tab stopped.
  retenir = false;
  const prix = prixDemandes();
  await rouvrirApresArret(page, lien);
  pont.relacher();
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 30_000 });
  await expect(page.locator('[data-action="payer"]'), 'a fresh Payer after her payment left').toHaveCount(0);
  await expect(page.locator('[data-action="choix-paiement"]'), 'the other mode, after her payment left').toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-etat="attente-operateur"]')).toBeVisible();
  // The page kept the payment it sent: no price was asked again to send it.
  expect(prixDemandes(), 'a price asked again after her payment left').toBe(prix);

  // The Worker: the resend is the same command, answered with the same payment.
  expect(paiementsDemandes()).toHaveLength(2);
  const second = paiementsDemandes()[1]!;
  expect(second.corps['commandId'], 'the resend is the SAME payment command').toBe(premier.corps['commandId']);
  expect(second.json['groupId'], 'the Worker answered the payment it already had').toBe(groupId);
  // The ledger: each article's one order, waiting for the operator — nothing else was created.
  const articles = (premier.json['articles'] as { orderId: string }[]).map((a) => a.orderId);
  expect(articles).toHaveLength(2);
  for (const id of articles) expect((await pont.registre(id)).state, id).toBe('payment_pending');
  expect(new Set(pont.paiements()), 'one payment').toEqual(new Set([groupId]));
});

/**
 * Her basket's first payment did not go through, so she tapped « Réessayer
 * le paiement »; the page reloaded while that RETRY was on its way. The page
 * comes back on « Vérifier ma commande » (never a fresh « Payer », where the
 * other mode would be a second payment beside her retry), and its button
 * sends her retry again: the page kept the payment it sent last, so the
 * resend is her retry's own command, with no price asked again. The ledger
 * says the rest: the Worker answers it with that payment as it stands, and
 * writes nothing new.
 */
test('her basket\u2019s RETRY left and the page reloaded: « Vérifier ma commande » sends that payment again, and the ledger keeps her retry as the one attempt on its way', async ({ page }) => {
  test.setTimeout(240_000);
  const debut = paiementsDemandes().length;
  const siens = () => paiementsDemandes().slice(debut);
  let retenir = false;
  await commeInvitee(page);
  await pont.brancher(page, (method, path) => retenir && method === 'POST' && path === '/checkout/group');
  const lien = await jusquAuChoix(page);

  // Her first payment: the provider does not answer (its certified time-out
  // knob, which takes no money), so the payment fails.
  await pont.paiement({ timeoutFirstNInitiates: 1 });
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 30_000 });
  expect(siens()).toHaveLength(1);
  const premier = siens()[0]!;
  const groupId = String(premier.json['groupId']);
  const articles = (premier.json['articles'] as { orderId: string }[]).map((a) => a.orderId);
  expect(articles).toHaveLength(2);
  for (const id of articles) expect((await pont.registre(id)).state, id).toBe('payment_failed');

  // Her retry reaches the Worker, and its answer is held: the phone stops her tab first.
  retenir = true;
  await page.locator('[data-action="reessayer-paiement"]').click();
  await expect.poll(() => siens().length, { timeout: 15_000 }).toBe(2);
  const retry = siens()[1]!;
  expect(retry.corps['commandId'], 'CONTROL — a retry is a new command').not.toBe(premier.corps['commandId']);
  for (const id of articles) expect((await pont.registre(id)).state, `${id} after her retry`).toBe('payment_pending');
  const apresRetry = await Promise.all(articles.map(async (id) => JSON.stringify(await pont.registre(id))));

  retenir = false;
  const prix = prixDemandes();
  await rouvrirApresArret(page, lien);
  pont.relacher();
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 30_000 });
  await expect(page.locator('[data-action="payer"]'), 'a fresh Payer after her retry left').toHaveCount(0);
  await expect(page.locator('[data-action="choix-paiement"]'), 'the other mode, after her retry left').toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-etat="attente-operateur"]')).toBeVisible();

  // The Worker: the same payment of the same articles, answered as it stands.
  expect(siens()).toHaveLength(3);
  const renvoi = siens()[2]!;
  expect(renvoi.status).toBe(200);
  expect(renvoi.corps['quoteIds'], 'the resend pays the same articles in the same mode').toEqual(retry.corps['quoteIds']);
  expect(renvoi.corps['commandId'], 'the resend is her retry, exactly').toBe(retry.corps['commandId']);
  expect(renvoi.json['groupId']).toBe(groupId);
  expect(prixDemandes(), 'a price asked again after her retry left').toBe(prix);
  // The ledger: nothing moved on either order — her retry is still the one attempt on its way.
  for (const [i, id] of articles.entries()) {
    const maintenant = await pont.registre(id);
    expect(maintenant.state, id).toBe('payment_pending');
    expect(JSON.stringify(maintenant), `${id}: the resend wrote nothing`).toBe(apresRetry[i]);
  }
  await pont.paiement({});
});
