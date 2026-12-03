import { expect, test, type Route } from '@playwright/test';

/**
 * ECRANS-CLIENTE-1 — THE GIFT PAGE WHEN IT CANNOT READ (the screen law, on the
 * deploy build: port 4175 carries the published profile and the REAL
 * `httpSuiviCadeau`, so every read below is a real `fetch` in a real browser,
 * answered here).
 *
 * Only the Worker's own « this order does not exist » — a 404 whose body is
 * its JSON `{"error":"unknown_order"}` — may say the order cannot be found.
 * Anything else that is not the delivery (a cut, a server fault, a busy
 * answer, an operator's page, a body that is not the delivery) is a read that
 * did not happen: the page says so and offers « Actualiser », and pressing it
 * asks again. The four questions: the tree survives · « Actualiser » is
 * present, pressable and wired (the next read happens) · the read fires by
 * itself on load, so its failure leaves that way out · the next step (the
 * delivery's facts) is reached once an answer comes.
 *
 * Bound: nothing here claims anything about appearance.
 */

const BASE = 'http://127.0.0.1:4175';
const PAS_LU = 'Le suivi ne s’affiche pas pour le moment. Réessayez.';
const INTROUVABLE = 'Nous ne trouvons pas cette commande.';
const BONNE = { status: 200, contentType: 'application/json', body: JSON.stringify({ state: 'confirmed', acceptedAt: '2026-08-26T10:00:00Z' }) };

type Mauvaise = (route: Route) => Promise<void>;
const PAS_LUES: ReadonlyArray<readonly [string, Mauvaise]> = [
  ['the connection drops', (r) => r.abort('failed')],
  ['the service answers 500', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'internal' }) })],
  ['the service is busy (429)', (r) => r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'rate_limited' }) })],
  ['an operator page answers 200', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Connectez-vous au réseau</body></html>' })],
  ['a JSON that is not the delivery', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ foo: 1 }) })],
  ['a 404 page that is not the service’s own', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '<html><body>Not found</body></html>' })],
];

for (const [cas, mauvaise] of PAS_LUES) {
  test(`CADEAU — ${cas}: the page says it could not read, and « Actualiser » asks again`, async ({ page }) => {
    let lectures = 0;
    let reponse: Mauvaise = mauvaise;
    await page.route('**/checkout/order/*/suivi', (route: Route) => {
      lectures += 1;
      return reponse(route);
    });
    await page.goto(`${BASE}/?cadeau=ord-g1`);

    const main = page.locator('main');
    await expect(main).toContainText(PAS_LU, { timeout: 15_000 });
    await expect(main).not.toContainText(INTROUVABLE);
    const actualiser = page.locator('[data-action="cadeau-actualiser"]');
    await expect(actualiser).toBeVisible();

    // the way out is wired: pressing it makes the next read happen, and a
    // good answer reaches the delivery's facts
    const avant = lectures;
    reponse = (r) => r.fulfill(BONNE);
    await actualiser.click();
    await expect.poll(() => lectures).toBe(avant + 1);
    await expect(page.locator('[data-role="cadeau-suivi"]')).toBeVisible();
    await expect(page.locator('[data-role="cadeau-etat"]')).toHaveText('En préparation');
  });
}

test('CADEAU — the service’s own « unknown order » says so, and still offers « Actualiser », which asks again', async ({ page }) => {
  let lectures = 0;
  let inconnue = true;
  await page.route('**/checkout/order/*/suivi', (route: Route) => {
    lectures += 1;
    return inconnue
      ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'unknown_order' }) })
      : route.fulfill(BONNE);
  });
  await page.goto(`${BASE}/?cadeau=ord-g2`);

  const main = page.locator('main');
  await expect(main).toContainText(INTROUVABLE, { timeout: 15_000 });
  await expect(main).not.toContainText(PAS_LU);
  const actualiser = page.locator('[data-action="cadeau-actualiser"]');
  await expect(actualiser).toBeVisible();

  const avant = lectures;
  inconnue = false;
  await actualiser.click();
  await expect.poll(() => lectures).toBe(avant + 1);
  await expect(page.locator('[data-role="cadeau-suivi"]')).toBeVisible();
});
