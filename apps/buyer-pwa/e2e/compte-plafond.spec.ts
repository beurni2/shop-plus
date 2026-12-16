import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * ═══ HER ACCOUNT WHEN HER ADDRESS HAS ASKED TOO MUCH IN ONE MINUTE ═══
 *
 * The service puts a per-address ceiling on every buyer door that carries her
 * session (profile, orders, saved items, leaving, logout). Past it the door
 * answers `429 {ok:false, reason:'too_many_requests'}` with `Retry-After: 60`,
 * writes nothing, and lifts within the minute. On the port-4175 build (made
 * WITH `VITE_STOREFRONT_BASE`), so the REAL account port runs in a real
 * browser, these walks meet that answer on three acts and ask the four
 * questions — did the tree survive the tap · is the act present, pressable and
 * wired · does what fires by itself leave a way out · can she reach the next
 * step:
 *   · « Mon compte » (the profile read, which fires by itself): her session is
 *     kept, the card says « Ça n’a pas marché… » with « Réessayer », and once
 *     the minute passes « Réessayer » shows her profile;
 *   · « Oui, supprimer mon compte »: her session is kept, « Trop d’essais… »
 *     is said, the button is live, nothing of her account is gone; once the
 *     minute passes the same button deletes it and she is a guest;
 *   · « Me déconnecter »: the phone forgets her at once whatever the door
 *     answers, so she reaches her boutique signed out on this phone.
 *
 * THE SERVICE STAND-IN, and its bounds. `Livre` below answers the buyer
 * account doors these walks use with the real book's rules
 * (services/storefront-service/worker/buyer-accounts-do.ts, the walks of
 * `compte.spec.ts`): a profile only on a Bearer the book holds, `no_session`
 * 401 otherwise; delete needs her password (`bad_password`) and ends every
 * session; logout ends the presented session; « Mes commandes » and her saved
 * items answer empty lists. The ceiling's answer is the real Worker's, word
 * for word and header for header (services/storefront-service/worker/index.ts
 * and src/limite.ts `refusLimiteCompte`, proven on workerd by
 * `plafond-sessions.e2e`): asked before the book, so a refused call writes
 * nothing. What it does NOT mirror: the password hashing, the throttles' own
 * counting, the idle life, the ceiling's real window (the walk lifts it by
 * hand). Only the network is faked; no app code is stubbed.
 *
 * NEVER CLAIMED: anything about appearance.
 */

const BASE = 'http://127.0.0.1:4175';
test.use({ baseURL: BASE });

const BOUTIQUE = {
  id: 'sf-e2e-plafond-1',
  slug: 'aicha-4821',
  resellerId: 'rs-e2e-plafond-1',
  name: 'Chez Aïcha Mode',
  zone: 'Ouagadougou',
  discoverable: true,
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-01T00:00:00.000Z',
  curatedItems: ['p1'],
  products: [{ pid: 'p1', name: 'Bazin riche brodé', priceFcfa: 12_000, inStock: true, assetRefs: [] }],
};

const SESSION = 'SPC-AWAA-AWAA-AWAA-AWAA';
const CLE = '70123456';
const MOT = 'grain-de-nere';
const PORTES_DE_SESSION = ['profile', 'orders', 'articles', 'delete', 'logout'];

interface Compte { firstName: string; lastName: string; phone: string; password: string }

class Livre {
  comptes = new Map<string, Compte>();
  sessions = new Map<string, string>();
  appels: { chemin: string; bearer: string | null; status: number }[] = [];
  /** The minute: while true, every door that carries a session meets the ceiling. */
  plafond = false;
  async servir(route: Route): Promise<void> {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    const chemin = new URL(req.url()).pathname.replace(/^\/api\/buyer\//, '');
    const corps = (req.postDataJSON() ?? {}) as Record<string, unknown>;
    const auth = req.headers()['authorization'] ?? null;
    const bearer = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      this.appels.push({ chemin, bearer, status });
      return route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });
    };
    if (this.plafond && PORTES_DE_SESSION.includes(chemin)) {
      return json(429, { ok: false, reason: 'too_many_requests' }, { 'Retry-After': '60' });
    }
    const k = bearer !== null ? this.sessions.get(bearer) : undefined;
    const c = k !== undefined ? this.comptes.get(k) : undefined;
    if (chemin === 'logout') {
      if (bearer !== null) this.sessions.delete(bearer);
      return json(200, { ok: true });
    }
    if (k === undefined || c === undefined) return json(401, { ok: false, reason: 'no_session' });
    if (chemin === 'profile') {
      return json(200, { ok: true, firstName: c.firstName, lastName: c.lastName, phone: c.phone, createdAt: '2026-09-24T08:00:00.000Z' });
    }
    if (chemin === 'orders') return json(200, { ok: true, commandes: [] });
    if (chemin === 'articles') return json(200, { ok: true, panier: [], favoris: [] });
    if (chemin === 'delete') {
      if (corps['currentPassword'] !== c.password) return json(401, { ok: false, reason: 'bad_password' });
      this.comptes.delete(k);
      for (const [s, kk] of [...this.sessions]) if (kk === k) this.sessions.delete(s);
      return json(200, { ok: true });
    }
    return json(404, { ok: false, reason: 'not_found' });
  }
}

/** A phone she is already signed in on: her session kept, and the book holding it. */
async function ouvrir(page: Page, livre: Livre): Promise<string[]> {
  livre.comptes.set(CLE, { firstName: 'Awa', lastName: 'Ouédraogo', phone: '70 12 34 56', password: MOT });
  livre.sessions.set(SESSION, CLE);
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('graine') === null) {
      localStorage.setItem('sp-compte:v1', JSON.stringify({ session: s, prenom: 'Awa', telephone: '70 12 34 56' }));
      sessionStorage.setItem('graine', '1');
    }
  }, SESSION);
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e.message ?? e)));
  await page.route('**/api/s/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOUTIQUE) }));
  await page.route('**/api/buyer/**', (route) => livre.servir(route));
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  await page.goto('/?/v/aicha-4821');
  return erreurs;
}

const boutique = (page: Page) => page.locator('[data-role="vitrine-identity"]');
const bande = (page: Page) => page.locator('[data-role="mon-compte"]');
const action = (page: Page, a: string) => page.locator(`[data-action="${a}"]`);
const champ = (page: Page, c: string) => page.locator(`[data-champ="${c}"]`);
const sessionGardee = (page: Page) =>
  page.evaluate(() => (JSON.parse(localStorage.getItem('sp-compte:v1') ?? '{}') as { session?: string }).session ?? null);

test('« Mon compte » read meets the ceiling: she stays signed in, the card says so with « Réessayer », and after the minute « Réessayer » shows her profile', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await expect(bande(page)).toContainText('Awa');

  livre.plafond = true;
  await bande(page).click();
  const profil = page.locator('[data-screen="compte-profil"]');
  await expect(profil.locator('[data-role="compte-indisponible"]')).toHaveText('Ça n’a pas marché. Réessayez dans un moment.');
  await expect(action(page, 'compte-relire')).toHaveText('Réessayer');
  await expect(action(page, 'compte-relire')).toBeEnabled();
  expect(livre.appels.filter((a) => a.chemin === 'profile'), 'the read reached the door, on her Bearer, and met the ceiling')
    .toEqual([{ chemin: 'profile', bearer: SESSION, status: 429 }]);
  expect(await sessionGardee(page), 'the ceiling never signs her out').toBe(SESSION);
  await expect(page.locator('[data-screen="compte-connexion"]')).toHaveCount(0);

  livre.plafond = false;
  await action(page, 'compte-relire').click();
  // PIN EVOLVED (REDESIGN-R4 B21): the hub greets her by her first name; her names are on « Mes informations », one tap away.
  await expect(profil.locator('.compte-bonjour')).toHaveText('Bonjour, Awa');
  await expect(action(page, 'compte-vers-modifier'), 'the next step is there').toBeEnabled();
  expect(await sessionGardee(page)).toBe(SESSION);
  expect(erreurs).toEqual([]);
});

test('« Oui, supprimer mon compte » meets the ceiling: she stays signed in, « Trop d’essais » is said, nothing is gone; after the minute the same button deletes it and she is a guest', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B21): the hub greets her by her first name.
  await expect(page.locator('[data-screen="compte-profil"] .compte-bonjour')).toHaveText('Bonjour, Awa');
  await action(page, 'compte-vers-supprimer').click();
  await expect(page.locator('[data-screen="compte-supprimer"]')).toBeVisible();
  await champ(page, 'currentPassword').fill(MOT);

  livre.plafond = true;
  await action(page, 'compte-supprimer').click();
  // PIN EVOLVED (R4-SUITE): the ceiling lifts within the minute, so it says one minute.
  await expect(page.locator('[data-role="compte-alerte"]')).toHaveText('Trop d’essais. Attendez une minute, puis réessayez.');
  await expect(page.locator('[data-screen="compte-supprimer"]'), 'the tree survived; she is still on the screen').toBeVisible();
  await expect(action(page, 'compte-supprimer'), 'the act stays').toBeEnabled();
  expect(livre.appels.filter((a) => a.chemin === 'delete')).toEqual([{ chemin: 'delete', bearer: SESSION, status: 429 }]);
  expect(await sessionGardee(page), 'the ceiling never signs her out').toBe(SESSION);
  expect(livre.comptes.has(CLE), 'nothing of her account is gone').toBe(true);

  livre.plafond = false;
  await action(page, 'compte-supprimer').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  // PIN EVOLVED (REDESIGN-R4 B03): a guest's « Mon compte » chip on her boutique carries no name.
  await expect(bande(page)).toHaveAttribute('data-invitee', '');
  expect(livre.comptes.has(CLE), 'after the minute her account is deleted').toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1'))).toBeNull();
  expect(erreurs).toEqual([]);
});

test('« Me déconnecter » meets the ceiling: the phone forgets her at once, she reaches her boutique signed out, and the door was called once with her Bearer', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B21): the hub greets her by her first name.
  await expect(page.locator('[data-screen="compte-profil"] .compte-bonjour')).toHaveText('Bonjour, Awa');

  livre.plafond = true;
  // PIN EVOLVED (REDESIGN-R4 B28): « Me déconnecter » asks first; the sheet's own button signs her out.
  await action(page, 'compte-vers-deconnexion').click();
  await page.locator('[data-role="compte-feuille"] [data-action="compte-deconnecter"]').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  // PIN EVOLVED (REDESIGN-R4 B03): a guest's « Mon compte » chip on her boutique carries no name.
  await expect(bande(page)).toHaveAttribute('data-invitee', '');
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1')), 'signed out on this phone').toBeNull();
  await expect.poll(() => livre.appels.filter((a) => a.chemin === 'logout')).toEqual([{ chemin: 'logout', bearer: SESSION, status: 429 }]);
  // The next step is reachable: a product tile carries her to the offer.
  await expect(page.locator('[data-action="produit"][data-pid="p1"]').first()).toBeVisible();
  expect(erreurs).toEqual([]);
});
