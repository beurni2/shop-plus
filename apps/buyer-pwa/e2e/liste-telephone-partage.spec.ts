import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * ONE PHONE, TWO PEOPLE — HER GIFT LIST LEAVES WITH HER ACCOUNT.
 *
 * Awa signs in on a shared phone and makes her gift list. Her handle to it
 * (the link and the key that edits it and shows a gift's « Code de remise »)
 * is kept on the phone. When she signs out, the next person on that phone must
 * not see her list, open « Mes cadeaux », or edit or close it: the handle she
 * made while signed in leaves with her session. A list made with NO account
 * stays on the phone as before — it is that buyer's only road back to her
 * gifts' codes.
 *
 * On the port-4175 build (made WITH `VITE_STOREFRONT_BASE`), so the REAL
 * account and list ports run in a real browser. THE STAND-INS AND THEIR
 * BOUNDS: the account book answers signup and logout with the real book's
 * shapes (services/storefront-service/worker/buyer-accounts-do.ts, as
 * compte.spec.ts's book does); the list door answers a create with a minted
 * token and edit key and a read with the public projection, the shapes of
 * worker/wishlist-do.ts; the boutique read is scripted like every boutique
 * walk on this port. It claims nothing about appearance.
 */

const BASE = 'http://127.0.0.1:4175';
test.use({ baseURL: BASE });

const TOKEN = 'T'.repeat(32);
const EDIT = 'E'.repeat(32);
const CLE = 'shopplus.listes.v1';
const BOUTIQUE = {
  id: 'sf-e2e-liste-tp-1', slug: 'aicha-4821', resellerId: 'rs-e2e-liste-tp-1', name: 'Chez Aïcha Mode', zone: 'Ouagadougou',
  discoverable: true, createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z', curatedItems: ['p1'],
  products: [{ pid: 'p1', name: 'Bazin riche brodé', priceFcfa: 12_000, inStock: true, assetRefs: [] }],
};
const LISTE = { nom: 'Awa', slug: 'aicha-4821', articles: [{ pid: 'p1', offert: false }], livraison: false };

async function ouvrir(page: Page): Promise<{ erreurs: string[]; creations: number }> {
  const etat = { erreurs: [] as string[], creations: 0 };
  page.on('pageerror', (e) => etat.erreurs.push(String(e.message ?? e)));
  await page.route('**/api/s/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOUTIQUE) }));
  await page.route('**/api/buyer/**', async (route: Route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    const chemin = new URL(req.url()).pathname.replace(/^\/api\/buyer\//, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const profil = { ok: true, firstName: 'Awa', lastName: 'Ouédraogo', phone: '70123456', createdAt: '2026-09-24T08:00:00.000Z' };
    if (chemin === 'signup') return json(200, { ...profil, session: 'SPC-AAAA-BBBB-CCCC-DDDD' });
    if (chemin === 'logout') return json(200, { ok: true });
    if (chemin === 'orders') return json(200, { ok: true, commandes: [] });
    if (chemin === 'articles') return json(200, { ok: true, panier: [], favoris: [] });
    if (chemin === 'profile') return json(200, profil);
    return json(404, { ok: false, reason: 'not_found' });
  });
  await page.route('**/api/listes', async (route: Route) => {
    etat.creations += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, token: TOKEN, editCle: EDIT, liste: LISTE }) });
  });
  await page.route('**/api/listes/**', (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, liste: LISTE }) }));
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  await page.goto('/?/v/aicha-4821');
  return etat;
}

const action = (page: Page, a: string) => page.locator(`[data-action="${a}"]`);
const carte = (page: Page) => page.locator('[data-role="vitrine-liste-carte"]');
const poignee = (page: Page) => page.evaluate((k) => Object.keys(JSON.parse(window.localStorage.getItem(k) ?? '{}') as object), CLE);

async function faireSaListe(page: Page): Promise<void> {
  await action(page, 'liste-creer').click();
  await expect(page.locator('[data-role="liste-sheet"]')).toBeVisible();
  await page.locator('input[data-liste-pid="p1"]').check();
  await page.locator('[data-role="liste-nom"]').fill('Awa');
  await action(page, 'liste-valider').click();
  await expect(page.locator('[data-role="liste-lien"]')).toContainText(`liste=${TOKEN}`);
  await action(page, 'liste-fermer').click();
  await expect(carte(page)).toContainText('La liste de Awa');
}

test('made while signed in: her list leaves with her — the next person sees the invitation, never her list or its codes', async ({ page }) => {
  const etat = await ouvrir(page);
  await action(page, 'compte-vers-inscription').click();
  await page.locator('[data-champ="firstName"]').fill('Awa');
  await page.locator('[data-champ="lastName"]').fill('Ouédraogo');
  await page.locator('[data-champ="phone"]').pressSequentially('70123456');
  await page.locator('[data-champ="password"]').fill('grain-de-nere');
  await action(page, 'compte-inscrire').click();
  await expect(page.locator('[data-role="vitrine-identity"]')).toContainText('Chez Aïcha Mode');
  await faireSaListe(page);
  expect(await poignee(page)).toEqual(['aicha-4821']);

  // She signs out.
  await page.locator('[data-role="mon-compte"]').click();
  // PIN EVOLVED (REDESIGN-R4 B28): « Me déconnecter » asks first; the sheet's own button signs her out.
  await action(page, 'compte-vers-deconnexion').click();
  await page.locator('[data-role="compte-feuille"] [data-action="compte-deconnecter"]').click();
  // PIN EVOLVED (REDESIGN-R4 B03): a guest's « Mon compte » chip on her boutique carries no name.
  await expect(page.locator('[data-role="mon-compte"]')).toHaveAttribute('data-invitee', '');

  // The next person on this phone: the invitation, never her list.
  await expect(action(page, 'liste-creer')).toBeVisible();
  await expect(carte(page)).toHaveCount(0);
  await expect(action(page, 'liste-cadeaux')).toHaveCount(0);
  expect(await poignee(page)).toEqual([]);
  // A fresh load on the same phone (the account door is not asked again): nothing of hers comes back.
  await page.goto('/?/v/aicha-4821');
  await expect(page.locator('[data-role="vitrine-identity"]')).toContainText('Chez Aïcha Mode');
  await expect(action(page, 'liste-creer')).toBeVisible();
  await expect(carte(page)).toHaveCount(0);
  await expect(action(page, 'liste-cadeaux')).toHaveCount(0);
  expect(await poignee(page)).toEqual([]);
  expect(await page.evaluate((k) => window.sessionStorage.getItem(k), CLE), 'nor in the tab').toBeNull();
  expect(etat.creations).toBe(1);
  expect(etat.erreurs).toEqual([]);
});

test('CONTROL — made with no account: her list stays on the phone, her only road back to her gifts\' codes', async ({ page }) => {
  const etat = await ouvrir(page);
  await action(page, 'compte-invitee').click();
  await expect(page.locator('[data-role="vitrine-identity"]')).toContainText('Chez Aïcha Mode');
  await faireSaListe(page);
  await page.goto('/?/v/aicha-4821');
  await expect(page.locator('[data-role="vitrine-identity"]')).toContainText('Chez Aïcha Mode');
  await expect(carte(page)).toContainText('La liste de Awa');
  expect(await poignee(page)).toEqual(['aicha-4821']);
  expect(etat.erreurs).toEqual([]);
});
