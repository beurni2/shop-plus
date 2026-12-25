import { expect, test, type Page } from '@playwright/test';
import { commeInvitee } from './invitee';
import { ouvrirPont, type Pont } from './pont-worker';

/**
 * ═══ HER PACKAGE DOOR, on the REAL Worker, in a real browser ═══
 *
 * Two articles from one supplier travel as one package, and at the door she
 * pays ONCE for what she keeps, through the package's own door. The rules
 * kept here are the single door's (porte-reelle.spec.ts) on the package road:
 * « not paid » only when the service has said so; a request with a time limit,
 * after which the screen watches her order; and an article of a package is
 * never sent to the single door — not even after she has closed, with
 * « C'est terminé », the article she gave back.
 *
 * Driven through `pont-worker.ts`: the real-ports build, the storefront
 * service's own Worker, its sandbox provider. The walk plays the operator,
 * Boutik+, Séra's road and the rider through the Worker's own doors, and asks
 * the LEDGER (each order's audit read).
 */

const BASE = 'http://127.0.0.1:4175';
const BAZIN = { pv: 'pv-pont-bazin', nom: 'Bazin brodé indigo', prix: 12_000, fournisseur: 'atelier-1' } as const;
const SANDALES = { pv: 'pv-pont-sandales', nom: 'Sandales en cuir tressé', prix: 8_000, fournisseur: 'atelier-1' } as const;
const PAS_ABOUTI = 'Le paiement n’a pas abouti.';
const PORTE_COLIS = /^\/checkout\/group\/[^/]+\/porte$/;
/** Any word that still asks for money, or tells her there is none to give. */
const PARLE_DE_PAYER = /Ensuite seulement|payez|à payer/i;

let pont: Pont;
test.beforeAll(async () => {
  pont = await ouvrirPont([BAZIN, SANDALES]);
});
test.afterAll(async () => {
  await pont?.fermer();
});

const texte = async (page: Page): Promise<string> => (await page.locator('main.cl-root').innerText()).replace(/\s+/g, ' ');
const portesColis = () => pont.appels.filter((a) => a.method === 'POST' && PORTE_COLIS.test(a.path));
const portesSeules = (orderId: string) => pont.appels.filter((a) => a.method === 'POST' && a.path === `/checkout/order/${orderId}/door-charge`);

/** Her shop → both articles in her panier → paid (mode B, or all of it: A) → the package on its way, both articles at her door. */
async function jusquAuColis(page: Page, retenir?: (method: string, path: string) => boolean, mode: 'A' | 'B' = 'B'): Promise<{ groupId: string; articles: string[]; du: Record<string, number>; regle: Record<string, number> }> {
  const avant = pont.paiements().length;
  await commeInvitee(page);
  await pont.brancher(page, retenir);
  await page.goto(`${BASE}/?/v/${pont.slug}`);
  // One article stands « À la une », the other in the grid: each has its one basket button.
  for (const pv of [BAZIN.pv, SANDALES.pv]) {
    const sac = page.locator(`button.vt-tile-pan[data-action="panier"][data-pid="${pv}"]`);
    await sac.waitFor({ timeout: 20_000 });
    await sac.click();
    await expect(sac).toHaveAttribute('aria-pressed', 'true');
  }
  await page.locator('[data-action="ouvrir-panier"]').click();
  await page.locator('[data-action="panier-payer"]').click();
  // Her basket link; this preview server has no deep-path restore (the Pages host does), so it opens in the form the host hands the app.
  await page.waitForURL(new RegExp(`/s/${pont.slug}\\?panier=`));
  const panier = new URL(page.url()).searchParams.get('panier')!;
  await page.goto(`${BASE}/?/s/${pont.slug}&panier=${encodeURIComponent(panier)}`);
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
  await page.locator(`[data-action="choix-paiement"][data-mode="${mode}"]`).click();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => pont.paiements().length, { timeout: 15_000 }).toBe(avant + 1);
  const groupId = pont.paiements().at(-1)!;
  const paye = pont.appels.find((a) => a.path === '/checkout/group' && a.json['groupId'] === groupId)!;
  const lignes = paye.json['articles'] as { orderId: string; amountDueAtDelivery: number; amountPaidAtCheckout: number }[];
  const articles = lignes.map((a) => a.orderId);
  const du = Object.fromEntries(lignes.map((a) => [a.orderId, a.amountDueAtDelivery]));
  const regle = Object.fromEntries(lignes.map((a) => [a.orderId, a.amountPaidAtCheckout]));
  expect(articles, 'one payment for the two articles').toHaveLength(2);
  expect((paye.json['colis'] as { orderIds: string[] }[]).map((c) => c.orderIds.length), 'one package of two').toEqual([2]);
  expect(await pont.confirmerCle(groupId, 'checkout', Number(paye.json['amountPaidAtCheckout']))).toBe(200);
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 25_000 });
  for (const id of articles) await pont.jusquALaPorteDe(id);
  return { groupId, articles, du, regle };
}

/** From her panier, the article's tracking → « Je suis à la porte » → C8. */
async function aLaPorteDe(page: Page, orderId: string): Promise<void> {
  await page.locator(`[data-action="suivre-article"][data-order="${orderId}"]`).click();
  await page.locator('[data-screen="C7"]').waitFor();
  await page.locator('[data-action="porte"]').waitFor({ timeout: 30_000 });
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
}

test('package door: the answer to her request never reaches her phone — within the time limit the screen watches, and her code comes once the operator confirms', async ({ page }) => {
  test.setTimeout(240_000);
  const { groupId, articles } = await jusquAuColis(page, (method, path) => method === 'POST' && PORTE_COLIS.test(path));
  await aLaPorteDe(page, articles[0]!);
  await page.locator('[data-action="porte-bon"]').click();
  // The Worker decided (its answer is recorded, then held); her phone never heard.
  await expect.poll(() => portesColis().length, { timeout: 15_000 }).toBe(1);
  const montant = Number(portesColis()[0]!.json['montant']);
  expect(montant, 'the service names the one amount').toBe(BAZIN.prix + 1_500 + SANDALES.prix + 1_500);
  await page.waitForTimeout(3_000);
  expect(await pont.confirmerCle(`${groupId}-porte-1`, 'door', montant)).toBe(200);
  await expect(page.locator('[data-screen="C9"]'), 'her code, without a tap, once the time limit has passed').toBeVisible({ timeout: 45_000 });
  expect(await texte(page)).not.toContain(PAS_ABOUTI);
  for (const id of articles) expect((await pont.registre(id)).doorLeg, id).toBe('paid');
  expect(portesColis(), 'one package door request').toHaveLength(1);
});

test('package door: the operator confirms 40 s after her request — the screen keeps waiting with « Vérifier à nouveau », never « pas abouti », and her code comes on that read', async ({ page }) => {
  test.setTimeout(240_000);
  const avantPortes = portesColis().length;
  const { groupId, articles } = await jusquAuColis(page);
  await aLaPorteDe(page, articles[0]!);
  await page.locator('[data-action="porte-bon"]').click();
  await page.locator('[data-etat="paiement-porte"]').waitFor({ timeout: 15_000 });
  await expect.poll(() => portesColis().length, { timeout: 15_000 }).toBe(avantPortes + 1);
  const montant = Number(portesColis().at(-1)!.json['montant']);
  await page.waitForTimeout(38_000);
  for (const id of articles) expect((await pont.registre(id)).doorLeg, `${id}: the operator has not answered`).toBe('due');
  expect(await texte(page), 'never « not paid » while the ledger has not said so').not.toContain(PAS_ABOUTI);
  await expect(page.getByRole('button', { name: 'Vérifier à nouveau' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Réessayer le paiement' })).toBeEnabled();
  expect(await pont.confirmerCle(`${groupId}-porte-1`, 'door', montant)).toBe(200);
  await page.getByRole('button', { name: 'Vérifier à nouveau' }).click();
  await expect(page.locator('[data-screen="C9"]')).toBeVisible({ timeout: 20_000 });
  for (const id of articles) expect((await pont.registre(id)).doorLeg, id).toBe('paid');
  expect(portesColis().length, 'no second package door request').toBe(avantPortes + 1);
});

test('package: she gives one article back and closes it with « C’est terminé » — the one she keeps is still paid through the package door, never the single door, and her code comes', async ({ page }) => {
  test.setTimeout(240_000);
  const avantPortes = portesColis().length;
  const { groupId, articles, du } = await jusquAuColis(page);
  const [rendu, garde] = [articles[0]!, articles[1]!];
  await aLaPorteDe(page, rendu);
  // The rider records that she gives the first back; her door screen shows his record.
  await pont.rendre(rendu);
  await expect(page.locator('[data-role="colis-porte"]')).toContainText('Rendu au livreur', { timeout: 15_000 });
  // The provider confirms the refund the Worker opened for it.
  await pont.rembourser(rendu);
  // She goes back to the article she gave back, reads its refund, and closes it.
  await page.locator('[data-action="retour-c7"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await expect(async () => {
    if ((await page.locator('[data-action="verifier-suivi"]').count()) > 0) await page.locator('[data-action="verifier-suivi"]').click();
    await expect(page.locator('[data-role="remboursement"]')).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await page.locator('[data-action="suivi-terminer"]').click();
  // Later, from her shop's band, the article she keeps.
  await page.goto(`${BASE}/?/v/${pont.slug}`);
  const bande = page.locator('[data-role="mes-articles"], [data-role="mes-commandes"]');
  await bande.first().waitFor({ timeout: 20_000 });
  await bande.first().click();
  const lien = page.locator(`[data-action="suivre-article"][data-order="${garde}"]`);
  await expect(async () => {
    if ((await lien.count()) === 0 && (await page.locator('[data-action="ouvrir-panier"]').count()) > 0) await page.locator('[data-action="ouvrir-panier"]').first().click();
    await expect(lien).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  await aLaPorteDe(page, garde);
  await page.locator('[data-action="porte-bon"]').click();
  await expect.poll(() => portesColis().length + portesSeules(garde).length, { timeout: 15_000 }).toBeGreaterThan(avantPortes);
  expect(portesSeules(garde), 'the single door is never asked for a package article').toHaveLength(0);
  const demande = portesColis().at(-1)!;
  expect(demande.path).toBe(`/checkout/group/${groupId}/porte`);
  const montant = Number(demande.json['montant']);
  expect(montant, 'she pays for the one she keeps').toBe(du[garde]);
  expect(await pont.confirmerCle(`${groupId}-porte-1`, 'door', montant)).toBe(200);
  await expect(page.locator('[data-screen="C9"]')).toBeVisible({ timeout: 45_000 });
  expect(await texte(page)).not.toContain(PAS_ABOUTI);
  expect((await pont.registre(garde)).doorLeg).toBe('paid');
  expect((await pont.registre(rendu)).doorLeg, 'nothing taken for the article she gave back').not.toBe('paid');
});

test('package: paid at her door, then back on the check page from her code — each article she keeps reads « Payé », and nothing asks her to pay again', async ({ page }) => {
  test.setTimeout(150_000);
  const { groupId, articles } = await jusquAuColis(page);
  await aLaPorteDe(page, articles[0]!);
  await expect(page.locator('[data-role="colis-article"][data-etat="a-payer"]')).toHaveCount(2);
  const avantPortes = portesColis().length;
  await page.locator('[data-action="porte-bon"]').click();
  await expect.poll(() => portesColis().length, { timeout: 15_000 }).toBe(avantPortes + 1);
  expect(await pont.confirmerCle(`${groupId}-porte-1`, 'door', Number(portesColis().at(-1)!.json['montant']))).toBe(200);
  await expect(page.locator('[data-role="code-revele"]')).toBeVisible({ timeout: 45_000 });
  await page.locator('[data-action="signaler-c9"]').click();
  await page.locator('[data-action="motif"]').first().click();
  await page.locator('[data-action="retour-inspection"]').click();
  await expect(page.locator('[data-role="colis-article"][data-etat="paye"]')).toHaveCount(2);
  const apres = await texte(page);
  expect(apres).toContain('Ouvrez. Vérifiez. Tout est déjà payé.');
  expect(apres).not.toMatch(PARLE_DE_PAYER);
  await page.locator('[data-action="porte-bon"]').click();
  await expect(page.locator('[data-role="code-revele"]')).toBeVisible({ timeout: 20_000 });
  expect(portesColis(), 'no second payment').toHaveLength(avantPortes + 1);
});

test('package paid in full at checkout: nothing at her door speaks of paying — an article she gives back says its price comes back, then both, and her tracking says how much', async ({ page }) => {
  test.setTimeout(150_000);
  const avantPortes = portesColis().length;
  const { articles, regle } = await jusquAuColis(page, undefined, 'A');
  await aLaPorteDe(page, articles[0]!);
  const colis = page.locator('[data-role="colis-porte"]');
  await expect(colis.locator('[data-etat="paye"]')).toHaveCount(2);
  expect(await texte(page)).not.toMatch(PARLE_DE_PAYER);
  await expect(colis).toContainText('Vous rendez un article ? Dites-le au livreur. Son prix vous revient.');

  // The rider records what she gives back, one article then the other.
  await pont.rendre(articles[0]!);
  await expect(colis.locator('[data-etat="rendu"]')).toHaveCount(1, { timeout: 15_000 });
  expect(await texte(page)).not.toMatch(PARLE_DE_PAYER);
  await pont.rendre(articles[1]!);
  await expect(colis.locator('[data-role="colis-aucun"]')).toHaveText('Ce que vous avez payé pour les articles vous revient.', { timeout: 15_000 });
  expect(await texte(page)).not.toMatch(PARLE_DE_PAYER);
  await expect(page.locator('[data-action="porte-bon"]'), 'nothing left to accept').toBeDisabled();

  // To the franc: refused for the seller's fault, all she paid for that article comes back, said on its own tracking.
  await page.locator('[data-action="retour-c7"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await expect(async () => {
    if ((await page.locator('[data-action="verifier-suivi"]').count()) > 0) await page.locator('[data-action="verifier-suivi"]').click();
    await expect(page.locator('[data-role="remboursement"]')).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  expect(regle[articles[0]!], 'its price, and its share of the delivery').toBeGreaterThan(SANDALES.prix + 1_500);
  expect((await page.locator('[data-role="remboursement"]').innerText()).replace(/\s/g, '')).toMatch(new RegExp(`^${regle[articles[0]!]}FCFA`));
  expect(portesColis(), 'no payment was asked at her door').toHaveLength(avantPortes);
});
