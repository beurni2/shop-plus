import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * HER GIFT LIST, KEPT SAFE AND REACHABLE.
 *
 *  · A wish a friend already gave offers no « Retirer »: it stays on her list.
 *  · An act on her list that never answers ends after the limit the list
 *    reads already use (twelve seconds): the inline reason shows and every
 *    button wakes again — never a sheet frozen with nothing to press.
 *  · Her first name is checked before it leaves the phone: a name the service
 *    cannot show is stopped here, and a Mooré name goes through.
 *  · The list sheet is a dialog a keyboard can use: focus moves in, stays in,
 *    and Échap closes it back onto the button that opened it.
 *  · The link she shares is exactly her boutique's address with the list's
 *    token — never her edit key — and a list made on another boutique never
 *    opens on this one.
 *
 * On the port-4176 build (the real liste port against a scripted service).
 */

const BASE = 'http://127.0.0.1:4176';
const TOKEN = 'T'.repeat(32);
const EDIT = 'E'.repeat(32);

async function avecListe(page: Page, pids: string[]): Promise<void> {
  await page.addInitScript(
    ({ token, editCle, pids: p }: { token: string; editCle: string; pids: string[] }) => {
      if (window.localStorage.getItem('shopplus.listes.v1') === null) {
        window.localStorage.setItem('shopplus.listes.v1', JSON.stringify({ 'aicha-4821': { token, editCle, nom: 'Awa', pids: p, createdAt: 'T' } }));
      }
    },
    { token: TOKEN, editCle: EDIT, pids },
  );
}
const liste = (articles: { pid: string; offert: boolean }[]) =>
  JSON.stringify({ ok: true, liste: { nom: 'Awa', slug: 'aicha-4821', articles } });

test('a wish already given offers no « Retirer »; one nobody gave still does', async ({ page }) => {
  await avecListe(page, ['p1', 'p2']);
  await page.route('**/listes/**', (route: Route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: liste([{ pid: 'p1', offert: true }, { pid: 'p2', offert: false }]) }),
  );
  await page.goto(`${BASE}/?demo-vitrine=aicha-4821`);
  await page.locator('[data-role="vitrine-liste-carte"] [data-action="liste-creer"]').click();
  await expect(page.locator('[data-action="liste-retirer"][data-pid="p2"]')).toBeVisible();
  await expect(page.locator('[data-role="liste-sheet"]')).toContainText('Déjà offert');
  await expect(page.locator('[data-action="liste-retirer"][data-pid="p1"]'), 'a given wish cannot be taken off').toHaveCount(0);
});

test('an act that never answers: after the list reads’ limit the reason shows and every button wakes', async ({ page }) => {
  test.setTimeout(60_000);
  await avecListe(page, ['p1', 'p2']);
  let actes = 0;
  await page.route('**/listes/**', (route: Route) => {
    if (route.request().method() === 'POST') {
      actes += 1; // held: never answered
      return;
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: liste([{ pid: 'p1', offert: false }, { pid: 'p2', offert: false }]) });
  });
  await page.goto(`${BASE}/?demo-vitrine=aicha-4821`);
  await page.locator('[data-role="vitrine-liste-carte"] [data-action="liste-creer"]').click();
  await page.locator('[data-action="liste-retirer"][data-pid="p1"]').click();
  await expect.poll(() => actes).toBe(1);
  await expect(page.locator('[data-action="liste-ajouter"][data-pid="p4"]')).toBeDisabled();

  await expect(page.locator('[data-role="liste-alerte"]')).toHaveText('Impossible pour le moment. Réessayez.', { timeout: 25_000 });
  await expect(page.locator('[data-action="liste-retirer"][data-pid="p1"]')).toBeEnabled();
  await expect(page.locator('[data-action="liste-ajouter"][data-pid="p4"]')).toBeEnabled();
  await expect(page.locator('[data-action="liste-fermer-demande"]')).toBeEnabled();
  // …and the act really is wired: tapping again asks again.
  await page.locator('[data-action="liste-retirer"][data-pid="p1"]').click();
  await expect.poll(() => actes).toBe(2);
});

test('closing her list when the answer never comes: the reason shows and she can act again', async ({ page }) => {
  test.setTimeout(60_000);
  await avecListe(page, ['p1']);
  let fermetures = 0;
  await page.route('**/listes/**', (route: Route) => {
    if (route.request().method() === 'POST' && route.request().url().endsWith('/fermer')) {
      fermetures += 1; // held: never answered
      return;
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: liste([{ pid: 'p1', offert: false }]) });
  });
  await page.goto(`${BASE}/?demo-vitrine=aicha-4821`);
  await page.locator('[data-role="vitrine-liste-carte"] [data-action="liste-creer"]').click();
  await page.locator('[data-action="liste-fermer-demande"]').click();
  await page.locator('[data-action="liste-fermer-liste"]').click();
  await expect.poll(() => fermetures).toBe(1);
  await expect(page.locator('[data-role="liste-alerte"]')).toHaveText('Impossible pour le moment. Réessayez.', { timeout: 25_000 });
  await expect(page.locator('[data-action="liste-fermer-liste"]').first()).toBeEnabled();
});

test('her first name is checked before it leaves the phone; a Mooré name goes through', async ({ page }) => {
  const creations: Record<string, unknown>[] = [];
  await page.route('**/listes', async (route: Route) => {
    creations.push(JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>);
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, token: TOKEN, editCle: EDIT, liste: { nom: 'Pɛɛlga', slug: 'aicha-4821', articles: [{ pid: 'p1', offert: false }] } }),
    });
  });
  await page.goto(`${BASE}/?demo-vitrine=aicha-4821`);
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await page.locator('[data-action="liste-creer"]').click();
  await page.locator('input[data-liste-pid="p1"]').check();
  await page.locator('[data-role="liste-tel-livraison"]').fill('70 12 34 56');
  await page.locator('[data-role="liste-quartier"]').selectOption('Dassasgo');
  await page.locator('[data-role="liste-repere"]').fill('Portail bleu');

  await page.locator('[data-role="liste-nom"]').fill('Awa 💕');
  await page.locator('[data-action="liste-valider"]').click();
  await expect(page.locator('[data-role="liste-alerte"]')).toBeVisible();
  await page.waitForTimeout(500);
  expect(creations, 'a name the service cannot show never left the phone').toHaveLength(0);
  await expect(page.locator('[data-role="liste-nom"]')).toBeEditable();

  await page.locator('[data-role="liste-nom"]').fill('Pɛɛlga');
  await page.locator('[data-action="liste-valider"]').click();
  await expect(page.locator('[data-role="liste-lien"]')).toContainText(`/v/aicha-4821?liste=${TOKEN}`);
  expect(creations).toHaveLength(1);
  expect(creations[0]!['nom']).toBe('Pɛɛlga');
});

test('the list sheet is a dialog a keyboard can use: focus moves in, stays in, and Échap closes it onto its opener', async ({ page }) => {
  await page.goto(`${BASE}/?demo-vitrine=aicha-4821`);
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  const ouvreur = page.locator('[data-action="liste-creer"]').first();
  await ouvreur.focus();
  await page.keyboard.press('Enter');
  const feuille = page.locator('[data-role="liste-sheet"]');
  await expect(feuille).toBeVisible();
  await expect(feuille).toHaveAttribute('role', 'dialog');
  await expect(feuille).toHaveAttribute('aria-modal', 'true');
  const titre = await feuille.getAttribute('aria-labelledby');
  expect(titre, 'the dialog is named by its title').not.toBeNull();
  await expect(page.locator(`[id="${titre}"]`)).toHaveText("Ma liste d'envies");

  const dedans = () => page.evaluate(() => document.querySelector('[data-role="liste-sheet"]')?.contains(document.activeElement) === true);
  expect(await dedans(), 'focus moved into the sheet').toBe(true);
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab');
    expect(await dedans(), `Tab ${i + 1} stayed in the sheet`).toBe(true);
  }
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await dedans(), `Shift+Tab ${i + 1} stayed in the sheet`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(feuille).toHaveCount(0);
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['action'])).toBe('liste-creer');
});

test('the link she shares is her boutique’s address with the list’s token, never her edit key; another boutique’s list never opens here', async ({ page }) => {
  await page.route('**/listes', (route: Route) =>
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, token: TOKEN, editCle: EDIT, liste: { nom: 'Awa', slug: 'aicha-4821', articles: [{ pid: 'p1', offert: false }] } }),
    }),
  );
  await page.goto(`${BASE}/?demo-vitrine=aicha-4821`);
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await page.locator('[data-action="liste-creer"]').click();
  await page.locator('input[data-liste-pid="p1"]').check();
  await page.locator('[data-role="liste-nom"]').fill('Awa');
  await page.locator('[data-role="liste-tel-livraison"]').fill('70 12 34 56');
  await page.locator('[data-role="liste-quartier"]').selectOption('Dassasgo');
  await page.locator('[data-role="liste-repere"]').fill('Portail bleu');
  await page.locator('[data-action="liste-valider"]').click();
  const lien = (await page.locator('[data-role="liste-lien"]').innerText()).trim();
  expect(lien.endsWith(`/v/aicha-4821?liste=${TOKEN}`), lien).toBe(true);
  expect(lien).not.toContain(EDIT);
  expect(lien).not.toContain('editCle');

  await page.unroute('**/listes');
  await page.route('**/listes/**', (route: Route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, liste: { nom: 'Fati', slug: 'autre-0001', articles: [{ pid: 'p1', offert: false }] } }) }),
  );
  await page.goto(`${BASE}/?demo-vitrine=aicha-4821&liste=${'V'.repeat(32)}`);
  await expect(page.locator('[data-role="vitrine-liste-introuvable"]')).toBeVisible();
  await expect(page.locator('[data-role="vitrine-liste-amie"]')).toHaveCount(0);
});
