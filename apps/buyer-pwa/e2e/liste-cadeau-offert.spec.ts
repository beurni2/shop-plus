import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * ═══ A WISH SOMEONE ELSE HAS ALREADY GIVEN — the friend's screen ═══
 *
 * On a gift list, a friend may open a wish that another friend has just
 * paid for. The service refuses the price, or the order, by name (its bytes
 * are pinned on the real Worker by the storefront service's
 * liste-cadeau-regles.e2e.test.ts); this walk drives the real page in a real
 * browser and asserts what she reads: that the gift was already given, that
 * nothing was paid, and the way on — reopen the list's link to choose another.
 * No pay button is offered (no retry here can succeed); the back arrow stands.
 *
 * The port-4176 build, its list and checkout calls answered with the
 * service's own bytes, exactly as vitrine-liste.spec.ts does. Its bound: it
 * claims nothing about appearance.
 */

const BASE = 'http://127.0.0.1:4176';
const TOKEN = 'T'.repeat(32);
const LISTE = { nom: 'Awa', slug: 'aicha-4821', livraison: true, articles: [{ pid: 'p2', offert: false }] };
const MOTS = ['LA LISTE', 'Cet article a déjà été offert.', 'Quelqu’un l’a offert avant vous. Rouvrez le lien de la liste pour choisir un autre cadeau. Rien n’a été payé.'];

const lisible = async (page: Page): Promise<string> => (await page.locator('main.cl-root').innerText()).replace(/\s+/g, ' ');

async function service(page: Page, refus: 'prix' | 'commande'): Promise<{ orders: Record<string, unknown>[] }> {
  const orders: Record<string, unknown>[] = [];
  await page.route('**/listes/**', (route: Route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, liste: LISTE }) }),
  );
  await page.route('**/checkout/**', async (route: Route) => {
    const req = route.request();
    const json = (status: number, body: unknown): Promise<void> =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
    if (/\/reserve$/.test(req.url())) return json(200, { status: 'reserved', reservationId: 'res-1' });
    if (/\/checkout\/order$/.test(req.url()) && req.method() === 'POST') {
      orders.push(body);
      return json(422, { error: 'liste_deja_offert' });
    }
    if (/\/checkout\/order\//.test(req.url())) return json(404, { ok: false });
    if (refus === 'prix') return json(409, { ok: false, reason: 'liste_deja_offert' });
    return json(200, {
      quoteId: 'quote-liste-offert-1', paymentMode: 'FULL_PREPAY', productSubtotal: 11_500,
      deliveryFee: 1_000, buyerTotal: 12_500, amountPaidAtCheckout: 12_500,
      amountDueAtDelivery: 0, expiry: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
  });
  return { orders };
}

async function carteOffert(page: Page): Promise<void> {
  const carte = page.locator('[data-motif="liste_deja_offert"]');
  await expect(carte, 'her card names why').toBeVisible({ timeout: 15_000 });
  const texte = await lisible(page);
  for (const m of MOTS) expect(texte).toContain(m);
  expect(texte, 'the raw name is never shown').not.toContain('liste_deja_offert');
  expect(texte, 'not the generic price sentence').not.toContain('afficher le prix');
  await expect(carte.locator('.cl-cta'), 'no pay button: no retry here can succeed').toHaveCount(0);
}

test('the wish was given while she looked: her price is refused, she reads that it was already given and that nothing was paid, and the back arrow takes her on', async ({ page }) => {
  await service(page, 'prix');
  await page.goto(`${BASE}/?demo-signed=aicha-4821&pid=p2&liste=${TOKEN}`);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await carteOffert(page);
  const retour = page.locator('[data-action="retour-c3"]').first();
  await expect(retour).toBeEnabled();
  await retour.click();
  await expect(page.locator('[data-screen="C1"]'), 'she is back on the article, free to leave for the list').toBeVisible();
});

test('given while she was paying: her order is refused, the same words, nothing was paid', async ({ page }) => {
  const { orders } = await service(page, 'commande');
  await page.goto(`${BASE}/?demo-signed=aicha-4821&pid=p2&liste=${TOKEN}`);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => orders.length, { timeout: 10_000 }).toBe(1);
  await carteOffert(page);
  await expect(page.locator('[data-screen="C6"]'), 'no confirmation screen').toHaveCount(0);
  await expect(page.locator('[data-action="retour-c3"]').first()).toBeEnabled();
});
