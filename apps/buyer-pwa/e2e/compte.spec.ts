import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * ═══ COMPTE-CLIENTE — HER ACCOUNT, WALKED (founder order 2026-09-24) ═══
 *
 * On the port-4175 build (made WITH `VITE_STOREFRONT_BASE`), so the REAL
 * account port runs in a real browser. Every walk answers the four questions:
 * did the tree survive the tap · is the primary action present, pressable and
 * wired · does anything that fires by itself leave a way out · can she reach
 * the next screen. It claims NOTHING about appearance.
 *
 * THE SERVICE STAND-IN, and its bounds. `Livre` below answers the four buyer
 * account doors with the rules of the real book (services/storefront-service/
 * worker/buyer-accounts-do.ts, proven on workerd by comptes-clientes.e2e):
 * one account per phone keyed on its national digits; `phone_taken` 409 at
 * signup; one `bad_credentials` 401 for every wrong way in; a profile only on
 * the Bearer; `no_session` 401 for anything else; `email: ''` clears; a phone
 * in a profile body is `unknown_field`; a new password needs the current one
 * (`bad_password`) and ends every other session. COMPTE-CLIENTE-2: a
 * recovery code (`codes`, set by the walk as the founder's console would mint
 * it) is spent once and ends every session; `bad_code` for every wrong way;
 * « Mes commandes » adds once each, newest first, for the Bearer's account;
 * delete needs the password and frees the number. MON-COMPTE-PLUS (canon
 * 3.24.0): « articles » keeps her panier and her hearts as a boutique and a
 * product each — only `operations` in the body, each exactly a known list, a
 * known action, a lowercase slug and a plain product id, at most fifty, all
 * checked before any is applied (`bad_field operations` otherwise); added
 * once, newest first, fifty per list; removed if there; erased by delete and
 * by recovery (comptes-clientes-3.e2e proves the real book). What it does NOT mirror,
 * stated: the password hashing, the throttles, the idle life, the code's 24 h
 * life and the address ceilings — the real book's, tested there
 * (comptes-clientes*.e2e). The storefront read is scripted like every boutique
 * walk on this port.
 */

const BASE = 'http://127.0.0.1:4175';
test.use({ baseURL: BASE });

const BOUTIQUE = {
  id: 'sf-e2e-compte-1',
  slug: 'aicha-4821',
  resellerId: 'rs-e2e-compte-1',
  name: 'Chez Aïcha Mode',
  zone: 'Ouagadougou',
  discoverable: true,
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-01T00:00:00.000Z',
  curatedItems: ['p1'],
  products: [{ pid: 'p1', name: 'Bazin riche brodé', priceFcfa: 12_000, inStock: true, assetRefs: [] }],
};

interface Compte { firstName: string; lastName: string; phone: string; email?: string; password: string }
interface Article { slug: string; pid: string; at: string }
const OP_CLES = ['action', 'liste', 'pid', 'slug'];
const opValide = (o: unknown): o is { liste: 'panier' | 'favoris'; action: 'ajouter' | 'retirer'; slug: string; pid: string } => {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return false;
  const r = o as Record<string, unknown>;
  return Object.keys(r).sort().join() === OP_CLES.join() &&
    (r['liste'] === 'panier' || r['liste'] === 'favoris') && (r['action'] === 'ajouter' || r['action'] === 'retirer') &&
    typeof r['slug'] === 'string' && /^[a-z0-9-]{1,64}$/.test(r['slug']) &&
    typeof r['pid'] === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,191}$/.test(r['pid']);
};

const cle = (phone: string): string => {
  const d = phone.replace(/\D/g, '');
  const s = d.startsWith('00') ? d.slice(2) : d;
  return s.length === 11 && s.startsWith('226') ? s.slice(3) : s;
};

class Livre {
  comptes = new Map<string, Compte>();
  /** COMPTE-CLIENTE-2 — the founder's live recovery codes, by phone key. */
  codes = new Map<string, string>();
  commandes = new Map<string, { orderId: string; buyerRef: string; at: string; porte?: string }[]>();
  /** MON-COMPTE-PLUS — her panier and her hearts, by phone key. */
  articles = new Map<string, { panier: Article[]; favoris: Article[] }>();
  sessions = new Map<string, string>();
  appels: { chemin: string; corps: Record<string, unknown>; bearer: string | null }[] = [];
  horsLigne = false;
  private n = 0;
  profil(c: Compte) {
    return { ok: true, firstName: c.firstName, lastName: c.lastName, phone: c.phone, ...(c.email !== undefined ? { email: c.email } : {}), createdAt: '2026-09-24T08:00:00.000Z' };
  }
  ouvrir(k: string): string {
    this.n += 1;
    const s = `SPC-AAAA-BBBB-CCCC-${'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.slice(this.n % 28, this.n % 28 + 4)}`;
    this.sessions.set(s, k);
    return s;
  }
  async servir(route: Route): Promise<void> {
    if (this.horsLigne) return route.abort('internetdisconnected');
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    const chemin = new URL(req.url()).pathname.replace(/^\/api\/buyer\//, '');
    const corps = (req.postDataJSON() ?? {}) as Record<string, unknown>;
    const auth = req.headers()['authorization'] ?? null;
    const bearer = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
    this.appels.push({ chemin, corps, bearer });
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (chemin === 'signup') {
      const k = cle(String(corps['phone'] ?? ''));
      if (this.comptes.has(k)) return json(409, { ok: false, reason: 'phone_taken' });
      const c: Compte = {
        firstName: String(corps['firstName']), lastName: String(corps['lastName']), phone: String(corps['phone']), password: String(corps['password']),
        ...(typeof corps['email'] === 'string' && corps['email'] !== '' ? { email: corps['email'] } : {}),
      };
      this.comptes.set(k, c);
      return json(200, { ...this.profil(c), session: this.ouvrir(k) });
    }
    if (chemin === 'login') {
      const k = cle(String(corps['phone'] ?? ''));
      const c = this.comptes.get(k);
      if (c === undefined || c.password !== corps['password']) return json(401, { ok: false, reason: 'bad_credentials' });
      return json(200, { ...this.profil(c), session: this.ouvrir(k) });
    }
    if (chemin === 'logout') {
      if (bearer !== null) this.sessions.delete(bearer);
      return json(200, { ok: true });
    }
    if (chemin === 'recover') {
      // The book's real bounds (buyer-accounts-do `/recover`): names required,
      // the code read however it was heard, and the number starts CLEAN.
      for (const f of ['firstName', 'lastName']) {
        if (String(corps[f] ?? '').trim() === '') return json(400, { ok: false, reason: 'bad_field', field: f });
      }
      if (String(corps['newPassword'] ?? '').length < 8) return json(400, { ok: false, reason: 'bad_field', field: 'newPassword' });
      const k = cle(String(corps['phone'] ?? ''));
      const c = this.comptes.get(k);
      const net = String(corps['code'] ?? '').toUpperCase().replace(/[^A-Z2-7]/g, '');
      const lu = net.length === 19 && net.startsWith('SPR') ? net.slice(3) : net;
      const attendu = this.codes.get(k)?.slice(4).replace(/-/g, '');
      if (c === undefined || attendu === undefined || lu !== attendu) return json(401, { ok: false, reason: 'bad_code' });
      this.codes.delete(k);
      this.commandes.delete(k);
      this.articles.delete(k);
      const neuf: Compte = { firstName: String(corps['firstName']).trim(), lastName: String(corps['lastName']).trim(), phone: String(corps['phone']).trim(), password: String(corps['newPassword']) };
      this.comptes.set(k, neuf);
      for (const [s, kk] of [...this.sessions]) if (kk === k) this.sessions.delete(s);
      return json(200, { ...this.profil(neuf), session: this.ouvrir(k) });
    }
    if (chemin === 'orders' || chemin === 'delete') {
      const k = bearer !== null ? this.sessions.get(bearer) : undefined;
      const c = k !== undefined ? this.comptes.get(k) : undefined;
      if (k === undefined || c === undefined) return json(401, { ok: false, reason: 'no_session' });
      if (chemin === 'delete') {
        if (corps['currentPassword'] !== c.password) return json(401, { ok: false, reason: 'bad_password' });
        this.comptes.delete(k);
        this.commandes.delete(k);
        this.articles.delete(k);
        for (const [s, kk] of [...this.sessions]) if (kk === k) this.sessions.delete(s);
        return json(200, { ok: true });
      }
      const avant = this.commandes.get(k) ?? [];
      // PORTE-AUTRE-TELEPHONE-1 — the book's real shape: a door order keeps its key (`porte`).
      const neuves = ((corps['ajouter'] as { orderId: string; buyerRef: string; porte?: string }[] | undefined) ?? [])
        .filter((a) => !avant.some((b) => b.orderId === a.orderId))
        .map((a) => ({ orderId: a.orderId, buyerRef: a.buyerRef, at: '2026-09-24T08:00:00.000Z', ...(a.porte !== undefined ? { porte: a.porte } : {}) }));
      const liste = [...neuves.reverse(), ...avant].slice(0, 50);
      this.commandes.set(k, liste);
      return json(200, { ok: true, commandes: liste });
    }
    if (chemin === 'articles') {
      const k = bearer !== null ? this.sessions.get(bearer) : undefined;
      if (k === undefined || !this.comptes.has(k)) return json(401, { ok: false, reason: 'no_session' });
      const autre = Object.keys(corps).find((c) => c !== 'operations');
      if (autre !== undefined) return json(400, { ok: false, reason: 'unknown_field', field: autre });
      const ops = corps['operations'];
      if (ops !== undefined && (!Array.isArray(ops) || ops.length > 50 || !ops.every(opValide))) {
        return json(400, { ok: false, reason: 'bad_field', field: 'operations' });
      }
      const listes = this.articles.get(k) ?? { panier: [], favoris: [] };
      for (const o of (ops ?? []) as { liste: 'panier' | 'favoris'; action: string; slug: string; pid: string }[]) {
        const l = listes[o.liste];
        const i = l.findIndex((a) => a.slug === o.slug && a.pid === o.pid);
        if (o.action === 'ajouter' && i === -1) listes[o.liste] = [{ slug: o.slug, pid: o.pid, at: '2026-09-25T08:00:00.000Z' }, ...l].slice(0, 50);
        if (o.action === 'retirer' && i !== -1) listes[o.liste] = l.filter((_, j) => j !== i);
      }
      this.articles.set(k, listes);
      return json(200, { ok: true, panier: listes.panier, favoris: listes.favoris });
    }
    if (chemin === 'profile') {
      const k = bearer !== null ? this.sessions.get(bearer) : undefined;
      const c = k !== undefined ? this.comptes.get(k) : undefined;
      if (k === undefined || c === undefined) return json(401, { ok: false, reason: 'no_session' });
      if ('phone' in corps) return json(400, { ok: false, reason: 'unknown_field', field: 'phone' });
      if (corps['newPassword'] !== undefined) {
        if (corps['currentPassword'] !== c.password) return json(401, { ok: false, reason: 'bad_password' });
        c.password = String(corps['newPassword']);
        for (const [s, kk] of [...this.sessions]) if (kk === k && s !== bearer) this.sessions.delete(s);
      }
      if (typeof corps['firstName'] === 'string') c.firstName = corps['firstName'];
      if (typeof corps['lastName'] === 'string') c.lastName = corps['lastName'];
      if (corps['email'] === '') delete c.email;
      else if (typeof corps['email'] === 'string') c.email = corps['email'];
      return json(200, this.profil(c));
    }
    return json(404, { ok: false, reason: 'not_found' });
  }
}

async function ouvrir(page: Page, livre: Livre, chemin = '/?/v/aicha-4821', avant?: () => Promise<void>): Promise<string[]> {
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e.message ?? e)));
  await page.route('**/api/s/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOUTIQUE) }));
  await page.route('**/api/buyer/**', (route) => livre.servir(route));
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  if (avant !== undefined) await avant();
  await page.goto(chemin);
  return erreurs;
}

const boutique = (page: Page) => page.locator('[data-role="vitrine-identity"]');
const bande = (page: Page) => page.locator('[data-role="mon-compte"]');
/** REDESIGN-R4 B03 — on her boutique a guest's « Mon compte » chip carries no name and opens the doors. */
const invitee = async (page: Page): Promise<void> => {
  await expect(bande(page)).toHaveAttribute('data-invitee', '');
  await expect(bande(page)).toContainText('Mon compte');
};
const action = (page: Page, a: string) => page.locator(`[data-action="${a}"]`);
const champ = (page: Page, c: string) => page.locator(`[data-champ="${c}"]`);
/** REDESIGN-R4 B21 — « Mon compte » is a hub: each list and each form is its own page, one step from it. */
const hub = (page: Page) => page.locator('[data-screen="compte-profil"]');
async function vers(page: Page, ecran: 'commandes' | 'paniers' | 'coups-de-coeur' | 'modifier' | 'mot-de-passe' | 'supprimer'): Promise<void> {
  await action(page, `compte-vers-${ecran}`).click();
  await expect(page.locator(`[data-screen="compte-${ecran}"]`)).toBeVisible();
}
/** A page's own « Retour » brings her back to the hub. */
async function revenir(page: Page): Promise<void> {
  await action(page, 'compte-revenir').first().click();
  await expect(hub(page)).toBeVisible();
}
/** REDESIGN-R4 B28 — « Me déconnecter » asks first; the sheet's own button signs her out. */
async function seDeconnecter(page: Page): Promise<void> {
  await action(page, 'compte-vers-deconnexion').click();
  await page.locator('[data-role="compte-feuille"] [data-action="compte-deconnecter"]').click();
}
/** REDESIGN-R4 B25 — her names and email are read on « Mes informations », in the fields she would change. */
async function sesInfos(page: Page, o: { prenom: string; nom: string; email: string }): Promise<void> {
  await expect(champ(page, 'firstName')).toHaveValue(o.prenom);
  await expect(champ(page, 'lastName')).toHaveValue(o.nom);
  await expect(champ(page, 'email')).toHaveValue(o.email);
}
const bonjour = (page: Page) => hub(page).locator('.compte-bonjour');

async function sInscrire(page: Page, o: { prenom?: string; nom?: string; tel?: string; email?: string; mdp?: string } = {}) {
  await champ(page, 'firstName').fill(o.prenom ?? 'Awa');
  await champ(page, 'lastName').fill(o.nom ?? 'Ouédraogo');
  await champ(page, 'phone').pressSequentially(o.tel ?? '70123456');
  if (o.email !== undefined) await champ(page, 'email').fill(o.email);
  await champ(page, 'password').fill(o.mdp ?? 'grain-de-nere');
  await action(page, 'compte-inscrire').click();
}

test('the doors open on a real boutique link; « Continuer sans compte » opens her boutique and the tab remembers', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await expect(page.locator('[data-screen="compte-porte"]')).toBeVisible();
  for (const a of ['compte-vers-inscription', 'compte-vers-connexion', 'compte-invitee']) await expect(action(page, a)).toBeEnabled();
  await expect(page.locator('[data-screen="compte-porte"]')).toContainText('La vendeuse ne les voit pas');
  await action(page, 'compte-invitee').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await invitee(page);
  // The next step is reachable: a product tile carries her to the offer.
  await expect(page.locator('[data-action="produit"][data-pid="p1"]').first()).toBeVisible();
  // Opening the link again in the same tab does not ask again. (A reload on
  // Pages goes through the 404 restore to this same `?/v/` form; this preview
  // server has no restore for a deep path, so the walk opens that form itself.)
  await page.goto('/?/v/aicha-4821');
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
  // PIN EVOLVED (REDESIGN-R4 B17): the guest changes her mind: her chip opens the invitation, whose two doors are the account's.
  await bande(page).click();
  await expect(page.locator('[data-screen="compte-invitation"]')).toBeVisible();
  for (const a of ['compte-vers-inscription', 'compte-vers-connexion']) await expect(action(page, a)).toBeEnabled();
  expect(livre.appels, 'a guest sends nothing to the account book').toEqual([]);
  expect(erreurs).toEqual([]);
});

// R4-SUITE — every mistake at once: each said under its field, a count under
// the title, the focus on the first, and nothing sent.
test('sign up with several fields wrong: each is said under its own field at once, a line under the title counts them, the first takes the focus, and nothing is sent', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-inscription').click();
  await champ(page, 'phone').pressSequentially('7012');
  await champ(page, 'email').fill('awa@');
  await action(page, 'compte-inscrire').click();
  for (const c of ['firstName', 'lastName', 'phone', 'email', 'password']) {
    await expect(page.locator(`[data-refus="${c}"]`), c).toBeVisible();
    await expect(champ(page, c), c).toHaveAttribute('aria-invalid', 'true');
  }
  const resume = page.locator('[data-role="compte-resume"]');
  await expect(resume).toHaveText('5 choses à corriger : regardez sous chaque case.');
  expect(await resume.evaluate((e) => e.previousElementSibling?.classList.contains('compte-entete') ?? false), 'the count sits under the title').toBe(true);
  await expect(champ(page, 'firstName')).toBeFocused();
  expect(livre.appels).toEqual([]);
  // One left: no count, its own line only.
  await champ(page, 'firstName').fill('Awa');
  await champ(page, 'lastName').fill('Ouédraogo');
  await champ(page, 'phone').fill('');
  await champ(page, 'phone').pressSequentially('70123456');
  await champ(page, 'email').fill('');
  await action(page, 'compte-inscrire').click();
  await expect(page.locator('[data-refus="password"]')).toBeVisible();
  for (const c of ['firstName', 'lastName', 'phone', 'email']) await expect(page.locator(`[data-refus="${c}"]`), c).toBeHidden();
  await expect(resume).toHaveCount(0);
  await expect(champ(page, 'password')).toBeFocused();
  expect(livre.appels).toEqual([]);
  expect(erreurs).toEqual([]);
});

test('sign up: her five fields (email left out), then her boutique greets her by name, and her profile holds her infos', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-inscription').click();
  // A refusal before any request: an empty first name is said under its field.
  await champ(page, 'lastName').fill('Ouédraogo');
  await action(page, 'compte-inscrire').click();
  await expect(page.locator('[data-refus="firstName"]')).toBeVisible();
  expect(livre.appels).toEqual([]);
  await sInscrire(page);
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await expect(bande(page)).toContainText('Awa');
  // The exact bytes the door got: her four fields, spaced number, no email key.
  expect(livre.appels).toEqual([{ chemin: 'signup', bearer: null, corps: { firstName: 'Awa', lastName: 'Ouédraogo', phone: '70 12 34 56', password: 'grain-de-nere' } }]);
  // Her session lives in storage, never in the page.
  const session = await page.evaluate(() => JSON.parse(localStorage.getItem('sp-compte:v1') ?? '{}').session as string);
  expect(session).toMatch(/^SPC-/);
  expect(await page.content()).not.toContain(session);
  // Her profile: read from the service on her Bearer.
  // PIN EVOLVED (REDESIGN-R4 B21/B25): the hub greets her and shows her number; her names and email are on « Mes informations ».
  await bande(page).click();
  const profil = hub(page);
  await expect(bonjour(page)).toHaveText('Bonjour, Awa');
  await expect(profil.locator('[data-info="phone"]')).toHaveText('70 12 34 56');
  await expect(profil).toContainText('La vendeuse ne les voit pas');
  expect(livre.appels.filter((a) => a.chemin === 'profile').at(-1)).toEqual({ chemin: 'profile', bearer: session, corps: {} });
  await vers(page, 'modifier');
  await sesInfos(page, { prenom: 'Awa', nom: 'Ouédraogo', email: '' });
  await revenir(page);
  await action(page, 'compte-boutique').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  expect(await page.content()).not.toContain(session);
  expect(erreurs).toEqual([]);
});

test('a number that already has an account is sent to sign in, the number kept; a wrong password is one plain sentence', async ({ page }) => {
  const livre = new Livre();
  livre.comptes.set('70123456', { firstName: 'Awa', lastName: 'Ouédraogo', phone: '70 12 34 56', password: 'grain-de-nere' });
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-inscription').click();
  await sInscrire(page, { prenom: 'Awa', mdp: 'un-autre-mot' });
  const alerte = page.locator('[data-role="compte-alerte"]');
  await expect(alerte).toContainText('Ce numéro a déjà un compte');
  await alerte.locator('[data-action="compte-vers-connexion"]').click();
  await expect(page.locator('[data-screen="compte-connexion"]')).toBeVisible();
  await expect(champ(page, 'phone')).toHaveValue('70 12 34 56');
  await champ(page, 'password').fill('pas-le-bon');
  await action(page, 'compte-connecter').click();
  await expect(alerte).toContainText('Le numéro ou le mot de passe ne va pas');
  // What she typed is still there; the button is pressable again.
  await expect(champ(page, 'phone')).toHaveValue('70 12 34 56');
  await expect(action(page, 'compte-connecter')).toBeEnabled();
  await champ(page, 'password').fill('grain-de-nere');
  await action(page, 'compte-connecter').click();
  await expect(bande(page)).toContainText('Awa');
  expect(livre.appels.filter((a) => a.chemin === 'login').map((a) => a.corps)).toEqual([
    { phone: '70 12 34 56', password: 'pas-le-bon' },
    { phone: '70 12 34 56', password: 'grain-de-nere' },
  ]);
  expect(erreurs).toEqual([]);
});

test('her profile: she edits her names and clears her email, never her number; the band follows her new name', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-inscription').click();
  await sInscrire(page, { email: 'awa@exemple.bf' });
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B25): her infos are read on their own page, in the fields she changes.
  await vers(page, 'modifier');
  await sesInfos(page, { prenom: 'Awa', nom: 'Ouédraogo', email: 'awa@exemple.bf' });
  await expect(champ(page, 'phone')).toHaveCount(0);
  await expect(page.locator('[data-info="phone"]')).toHaveText('70 12 34 56');
  await champ(page, 'firstName').fill('Aïcha');
  await champ(page, 'email').fill('');
  await action(page, 'compte-enregistrer').click();
  // PIN EVOLVED (REDESIGN-R4 B25): saved, she is back on the hub with the note, greeted by her new name; the page then shows what the service kept.
  await expect(hub(page).locator('[data-role="compte-note"]')).toContainText('C’est enregistré');
  await expect(bonjour(page)).toHaveText('Bonjour, Aïcha');
  expect(livre.appels.filter((a) => a.chemin === 'profile' && Object.keys(a.corps).length > 0).at(-1)!.corps).toEqual({ firstName: 'Aïcha', lastName: 'Ouédraogo', email: '' });
  await vers(page, 'modifier');
  await sesInfos(page, { prenom: 'Aïcha', nom: 'Ouédraogo', email: '' });
  await revenir(page);
  await action(page, 'compte-boutique').click();
  await expect(bande(page)).toContainText('Aïcha');
  expect(erreurs).toEqual([]);
});

test('R4-SUITE — a save that answers late never pulls her off the page she has moved to; what it saved is kept', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-inscription').click();
  await sInscrire(page);
  await bande(page).click();
  await vers(page, 'modifier');
  // the save's answer is held while she moves on
  let lacher: (() => void) | undefined;
  const lachee = new Promise<void>((r) => { lacher = r; });
  await page.route('**/api/buyer/profile', async (route) => {
    if (route.request().method() === 'GET') return livre.servir(route);
    await lachee;
    return livre.servir(route);
  });
  await champ(page, 'firstName').fill('Aïcha');
  await action(page, 'compte-enregistrer').click();
  await revenir(page);
  await vers(page, 'commandes');
  lacher!();
  await expect.poll(() => livre.appels.filter((a) => a.chemin === 'profile' && Object.keys(a.corps).length > 0).length).toBe(1);
  await page.waitForTimeout(400);
  await expect(page.locator('[data-screen="compte-commandes"]'), 'she stays on the page she opened').toBeVisible();
  await revenir(page);
  await expect(bonjour(page), 'and what was saved is kept').toHaveText('Bonjour, Aïcha');
  expect(erreurs).toEqual([]);
});

test('a new password needs the old one; then she signs out and is a guest again', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-inscription').click();
  await sInscrire(page);
  await bande(page).click();
  await action(page, 'compte-vers-mot-de-passe').click();
  await champ(page, 'currentPassword').fill('pas-le-bon');
  await champ(page, 'newPassword').fill('nouveau-mot-long');
  // PIN EVOLVED (REDESIGN-R4 B26): the new password is typed twice.
  await champ(page, 'confirmPassword').fill('nouveau-mot-long');
  await action(page, 'compte-changer-mdp').click();
  await expect(page.locator('[data-refus="currentPassword"]')).toContainText('Ce n’est pas votre mot de passe actuel');
  await champ(page, 'currentPassword').fill('grain-de-nere');
  await action(page, 'compte-changer-mdp').click();
  await expect(page.locator('[data-role="compte-note"]')).toContainText('Mot de passe changé');
  expect(livre.comptes.get('70123456')!.password).toBe('nouveau-mot-long');
  const session = await page.evaluate(() => JSON.parse(localStorage.getItem('sp-compte:v1') ?? '{}').session as string);
  // PIN EVOLVED (REDESIGN-R4 B28): « Me déconnecter » asks first.
  await seDeconnecter(page);
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await invitee(page);
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1'))).toBeNull();
  await expect.poll(() => livre.appels.at(-1)).toEqual({ chemin: 'logout', bearer: session, corps: {} });
  expect(livre.sessions.has(session)).toBe(false);
  expect(erreurs).toEqual([]);
});

test('no network: she is told the connection cut, nothing she typed is lost, and she presses again when it returns', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-inscription').click();
  livre.horsLigne = true;
  await sInscrire(page);
  await expect(page.locator('[data-role="compte-alerte"]')).toContainText('La connexion a coupé');
  await expect(champ(page, 'firstName')).toHaveValue('Awa');
  await expect(action(page, 'compte-inscrire')).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1'))).toBeNull();
  livre.horsLigne = false;
  await action(page, 'compte-inscrire').click();
  await expect(bande(page)).toContainText('Awa');
  expect(erreurs).toEqual([]);
});

test('a session the service no longer knows: her profile asks her to sign in again, and she gets back in', async ({ page }) => {
  const livre = new Livre();
  livre.comptes.set('70123456', { firstName: 'Awa', lastName: 'Ouédraogo', phone: '70 12 34 56', password: 'grain-de-nere' });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded') === null) {
      localStorage.setItem('sp-compte:v1', JSON.stringify({ session: 'SPC-ZZZZ-ZZZZ-ZZZZ-ZZZZ', prenom: 'Awa' }));
      sessionStorage.setItem('seeded', '1');
    }
  });
  const erreurs = await ouvrir(page, livre);
  // Signed in on this phone: no doors, her boutique, her name on the band.
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await bande(page).click();
  await expect(page.locator('[data-screen="compte-connexion"]')).toBeVisible();
  await expect(page.locator('[data-role="compte-note"]')).toContainText('connectez-vous à nouveau');
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1'))).toBeNull();
  await champ(page, 'phone').pressSequentially('70123456');
  await champ(page, 'password').fill('grain-de-nere');
  await action(page, 'compte-connecter').click();
  await expect(bande(page)).toContainText('Awa');
  expect(erreurs).toEqual([]);
});

test('no doors on a product link, on the reseller\'s own previews, or on the harness', async ({ page }) => {
  const livre = new Livre();
  await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1');
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
  await page.goto('/?/v/aicha-4821&entete=classique&apercu-nu=1');
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
  await expect(bande(page)).toHaveCount(0);
  // VITRINE-VRAIE-1 — on the published build the harness address is an
  // ordinary visit: the home card, still no doors.
  await page.goto('/?demo-vitrine=aicha-4821');
  await expect(page.locator('[data-screen="racine"]')).toBeVisible();
  await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
  expect(livre.appels).toEqual([]);
});

// R4-SUITE — every product link that lands on her boutique carries « Mon
// compte » in her row, as the boutique link does; still no doors (they belong
// to the boutique link).
for (const [cas, chemin, route] of [
  ['its « pid » lost (Instagram, TikTok)', '/?/s/aicha-4821', null],
  ['a panier link with one article left', '/?/s/aicha-4821&panier=p1,p9', null],
  ['a paused shop', '/?/s/aicha-4821&pid=p1', { enPause: true, name: 'Chez Aïcha Mode' }],
] as const) {
  test(`R4-SUITE — a product link that lands on her boutique (${cas}) carries « Mon compte » in her row, and no doors`, async ({ page }) => {
    const livre = new Livre();
    const erreurs = await ouvrir(page, livre, chemin, route === null ? undefined : async () => {
      await page.route('**/api/s/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(route) }));
    });
    await expect(page.locator(route === null ? '.vt-root[data-etat="ready"]' : '.vt-root[data-etat="pause"]')).toBeVisible();
    await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
    const compte = page.locator('.vt-root [data-role="mon-compte"]');
    await expect(compte).toHaveCount(1);
    await expect(bande(page)).toHaveCount(1);
    await compte.click();
    await expect(page.locator('[data-screen="compte-invitation"]')).toBeVisible();
    await page.goBack();
    await expect(page.locator('.vt-root [data-role="mon-compte"]')).toBeVisible();
    expect(erreurs).toEqual([]);
  });
}

test('her profile when the service refuses: said plainly (not « no network »), and « Réessayer » reads it again', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-inscription').click();
  await sInscrire(page);
  let refuser = true;
  await page.route('**/api/buyer/profile', (route) =>
    refuser
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, reason: 'accounts_unavailable' }) })
      : livre.servir(route));
  await bande(page).click();
  await expect(page.locator('[data-role="compte-indisponible"]')).toContainText('Ça n’a pas marché');
  await expect(page.locator('[data-role="compte-hors-ligne"]')).toHaveCount(0);
  refuser = false;
  await action(page, 'compte-relire').click();
  // PIN EVOLVED (REDESIGN-R4 B21): the hub greets her by her first name.
  await expect(bonjour(page)).toHaveText('Bonjour, Awa');
  expect(erreurs).toEqual([]);
});

/**
 * VERIFIER BLOCKER 1 — a phone that will not let the page keep anything (a
 * WebView with storage off, a store that throws). The choice she makes must
 * still carry her through: the doors may never become a wall.
 */
for (const [nom, bloquer] of [
  ['every write refused', () => {
    Storage.prototype.setItem = () => { throw new DOMException('refusé', 'QuotaExceededError'); };
  }],
  ['the stores unreachable', () => {
    for (const k of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, k, { configurable: true, get() { throw new DOMException('refusé', 'SecurityError'); } });
    }
  }],
] as const) {
  test(`storage blocked (${nom}): « Continuer sans compte » opens the boutique, and a new account greets her and opens her profile`, async ({ page }) => {
    const livre = new Livre();
    await page.addInitScript(bloquer);
    const erreurs = await ouvrir(page, livre);
    await action(page, 'compte-invitee').click();
    await expect(boutique(page)).toContainText('Chez Aïcha Mode');
    await invitee(page);
    await bande(page).click();
    await action(page, 'compte-vers-inscription').click();
    await sInscrire(page);
    await expect(boutique(page)).toContainText('Chez Aïcha Mode');
    await expect(bande(page)).toContainText('Awa');
    await bande(page).click();
    // PIN EVOLVED (REDESIGN-R4 B21/B28): the hub greets her; « Me déconnecter » asks first.
    await expect(bonjour(page)).toHaveText('Bonjour, Awa');
    expect(livre.appels.filter((a) => a.chemin === 'signup')).toHaveLength(1);
    await seDeconnecter(page);
    await invitee(page);
    expect(erreurs).toEqual([]);
  });
}

/* ═══ COMPTE-CLIENTE-2 — the open items, walked (founder « fix the ones still open ») ═══ */

const BUYER_REF = 'ref-compte2-e2e';

/** The checkout's service, scripted as checkout-real.spec scripts it: one full
 *  quote, a hold, an order whose create carries her read token. */
async function caisse(page: Page): Promise<{ commandes: string[]; etat: string; creation: string }> {
  // MES-COMMANDES-PAYEES — what the service says of the order, the walk's to move.
  const vu = { commandes: [] as string[], etat: 'payment_pending', creation: 'payment_pending' };
  await page.route('**/checkout/**', async (route) => {
    const req = route.request();
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const corps = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
    if (/\/reserve$/.test(req.url())) return json(200, { status: 'reserved', reservationId: 'res-1' });
    if (/\/checkout\/order$/.test(req.url()) && req.method() === 'POST') {
      const orderId = `ord-${String(corps['quoteId'])}`;
      vu.commandes.push(orderId);
      return json(200, { orderId, state: vu.creation, amountPaidAtCheckout: 13_000, amountDueAtDelivery: 0, doorLeg: 'none', buyerRef: BUYER_REF });
    }
    if (/\/checkout\/order\/[^/]+$/.test(req.url()) && req.method() === 'GET') {
      const id = decodeURIComponent(req.url().split('/').pop()!);
      // The real Worker opens the order view only to the token its create
      // answered for THAT order — the uniform 404 otherwise.
      if (!vu.commandes.includes(id) || req.headers()['authorization'] !== `Bearer ${BUYER_REF}`) return json(404, { ok: false });
      return json(200, { orderId: id, state: vu.etat, amountPaidAtCheckout: 13_000, amountDueAtDelivery: 0, doorLeg: 'none' });
    }
    if (/\/remise$/.test(req.url())) return json(404, { ok: false });
    if (corps['paymentMode'] === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR') return json(422, { error: 'pay_at_door_not_eligible' });
    return json(200, {
      quoteId: 'quote-compte2-1', paymentMode: 'FULL_PREPAY', productSubtotal: 12_000, deliveryFee: 1_000, buyerTotal: 13_000,
      amountPaidAtCheckout: 13_000, amountDueAtDelivery: 0, expiry: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
  });
  return vu;
}

/** She is signed in on this phone: the book knows her session, the phone keeps it. */
async function dejaConnectee(page: Page, livre: Livre, telephone = '70 12 34 56'): Promise<void> {
  livre.comptes.set('70123456', { firstName: 'Awa', lastName: 'Ouédraogo', phone: telephone, password: 'grain-de-nere' });
  livre.sessions.set('SPC-AWAA-AWAA-AWAA-AWAA', '70123456');
  await page.addInitScript((tel) => {
    if (sessionStorage.getItem('graine') === null) {
      localStorage.setItem('sp-compte:v1', JSON.stringify({ session: 'SPC-AWAA-AWAA-AWAA-AWAA', prenom: 'Awa', telephone: tel }));
      sessionStorage.setItem('graine', '1');
    }
  }, telephone);
}

test('the doors greet her by the boutique she opened — and that boutique is read ONCE for both', async ({ page }) => {
  const livre = new Livre();
  let lectures = 0;
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/api/s/**', (route) => {
      lectures += 1;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOUTIQUE) });
    });
  });
  // « Chez Aïcha Mode » is greeted « Bienvenue chez Aïcha Mode », never « chez Chez ».
  await expect(page.locator('[data-role="compte-porte-titre"]')).toHaveText('Bienvenue chez Aïcha Mode');
  await action(page, 'compte-invitee').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  expect(lectures).toBe(1);
  expect(erreurs).toEqual([]);
});

test('a forgotten password: « Mot de passe oublié ? » → the founder\'s code, typed as she heard it → her names and a new password → in, clean, and the old password dead', async ({ page }) => {
  const livre = new Livre();
  livre.comptes.set('70123456', { firstName: 'Intrus', lastName: 'Inconnu', email: 'intrus@exemple.bf', phone: '70 12 34 56', password: 'grain-de-nere' });
  livre.commandes.set('70123456', [{ orderId: 'ord-intrus', buyerRef: 'REF-INTRUS', at: '2026-09-24T08:00:00.000Z' }]);
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-connexion').click();
  await champ(page, 'phone').pressSequentially('70123456');
  await champ(page, 'password').fill('je-ne-sais-plus');
  await action(page, 'compte-connecter').click();
  await expect(page.locator('[data-role="compte-alerte"]')).toContainText('ne va pas');
  await action(page, 'compte-vers-recuperation').click();
  await expect(page.locator('[data-screen="compte-recuperation"]')).toContainText('L’équipe vous appelle sur votre numéro');
  await expect(page.locator('[data-role="compte-recup-neuf"]')).toContainText('Votre compte recommence à neuf');
  await expect(champ(page, 'phone')).toHaveValue('70 12 34 56');
  // The founder minted her code on his console and read it to her on the phone.
  livre.codes.set('70123456', 'SPR-ABCD-EFGH-IJKL-MNOP');
  await champ(page, 'code').fill('SPR-XXXX-XXXX-XXXX-XXXX');
  await champ(page, 'firstName').fill('Aïcha');
  await champ(page, 'lastName').fill('Kaboré');
  await champ(page, 'newPassword').fill('karite-du-soir-8');
  await action(page, 'compte-recuperer').click();
  await expect(page.locator('[data-refus="code"]')).toContainText('Ce code ne marche pas');
  // As she heard it: lower case, spaces, no « SPR ».
  await champ(page, 'code').fill('abcd efgh ijkl mnop');
  await action(page, 'compte-recuperer').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await expect(bande(page)).toContainText('Aïcha');
  expect(livre.comptes.get('70123456')).toMatchObject({ firstName: 'Aïcha', lastName: 'Kaboré', password: 'karite-du-soir-8' });
  expect(livre.comptes.get('70123456')!.email).toBeUndefined();
  expect(livre.commandes.has('70123456')).toBe(false);
  expect(livre.codes.has('70123456')).toBe(false);
  expect(erreurs).toEqual([]);
});

test('« Garder mon compte ouvert » unticked: signed in for this tab only — nothing lasting on the phone', async ({ page }) => {
  const livre = new Livre();
  livre.comptes.set('70123456', { firstName: 'Awa', lastName: 'Ouédraogo', phone: '70 12 34 56', password: 'grain-de-nere' });
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-vers-connexion').click();
  await champ(page, 'phone').pressSequentially('70123456');
  await champ(page, 'password').fill('grain-de-nere');
  await expect(page.locator('[data-role="compte-rester"]')).toBeChecked();
  await page.locator('[data-role="compte-rester"]').uncheck();
  await action(page, 'compte-connecter').click();
  await expect(bande(page)).toContainText('Awa');
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1'))).toBeNull();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('sp-compte:v1') ?? '{}').prenom)).toBe('Awa');
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B21): the hub greets her by her first name.
  await expect(bonjour(page)).toHaveText('Bonjour, Awa');
  expect(erreurs).toEqual([]);
});

test('« Mes commandes »: her orders from any phone, newest first — a tap opens its tracking; her read token never reaches the page', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  livre.commandes.set('70123456', [
    { orderId: 'ord-quote-2', buyerRef: 'REF-SECRETE-2', at: '2026-09-23T10:00:00.000Z' },
    { orderId: 'ord-quote-1', buyerRef: 'REF-SECRETE-1', at: '2026-09-20T10:00:00.000Z' },
  ]);
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => { await caisse(page); });
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B21/B22): her orders are their own page, the hub's one primary action.
  await vers(page, 'commandes');
  const lignes = page.locator('[data-action="compte-suivre"]');
  await expect(lignes).toHaveCount(2);
  await expect(lignes.nth(0)).toContainText('Commande du 23/09/2026');
  // SUIVI-REFERENCE — the same short reference the tracking shows.
  await expect(lignes.nth(0)).toContainText('Réf. QUOTE2');
  await expect(lignes.nth(0)).not.toContainText('ord-quote');
  expect(await page.content()).not.toContain('REF-SECRETE');
  await lignes.nth(1).click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  // The row and the tracking it opens say the same reference.
  await expect(page.locator('[data-screen="C7"] .cl-cmd')).toHaveText('Réf. QUOTE1');
  expect(erreurs).toEqual([]);
});

test('R4-SUITE — the tracking « Mes commandes » opened stops reading the order once Back brings her boutique again', async ({ page }) => {
  await page.clock.install();
  // Her phone's reads are counted where the page sends them, the moment it
  // sends them. Counted at the network instead, a read arrived a beat late
  // under load, after the line that looked for it.
  await page.addInitScript(() => {
    const envoyer = window.fetch.bind(window);
    const w = window as unknown as { lecturesSuivi: number };
    w.lecturesSuivi = 0;
    window.fetch = (entree: RequestInfo | URL, options?: RequestInit) => {
      const url = typeof entree === 'string' ? entree : entree instanceof URL ? entree.href : entree.url;
      if (url.includes('/checkout/order/ord-quote-1')) w.lecturesSuivi += 1;
      return envoyer(entree, options);
    };
  });
  const lectures = () => page.evaluate(() => (window as unknown as { lecturesSuivi: number }).lecturesSuivi);
  const livre = new Livre();
  await dejaConnectee(page, livre);
  livre.commandes.set('70123456', [{ orderId: 'ord-quote-1', buyerRef: 'REF-SECRETE-1', at: '2026-09-20T10:00:00.000Z' }]);
  let servies = 0;
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/checkout/order/ord-quote-1', (route) => {
      servies += 1;
      // From her second read on, her parcel is ready: a new time on her screen
      // says that read's answer landed, and so that the next one is planned.
      const pret = servies > 1 ? { readyAt: '2026-09-20T10:20:00.000Z' } : {};
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ orderId: 'ord-quote-1', state: 'confirmed', amountPaidAtCheckout: 13_000, amountDueAtDelivery: 0, doorLeg: 'none', acceptedAt: '2026-09-20T10:05:00.000Z', ...pret }),
      });
    });
  });
  const heures = page.locator('[data-role="heure-etape"]');
  await bande(page).click();
  await vers(page, 'commandes');
  await page.locator('[data-action="compte-suivre"]').first().click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  // The read's answer is on her screen (its time of acceptance) before the
  // clock moves: the next read is planned when an answer lands, and a clock
  // moved before that would plan it after the jump, under a loaded machine.
  await expect(heures).toHaveCount(1);
  // One step of the clock, to her next read (2 s) and well inside a read's
  // own 12-second limit: one long jump cut every read it started, and the
  // watch then stopped by itself before she went back, so a Back that went
  // on reading could no longer show.
  await page.clock.runFor(2_500);
  expect(await lectures(), 'and keeps reading while she looks at it').toBe(2);
  await expect(heures, 'its answer reaches her screen').toHaveCount(2);

  await page.goBack();
  await expect(page.locator('.vt-root[data-etat="ready"]'), 'Back brings her boutique').toBeVisible();
  await page.clock.runFor(5 * 60_000);
  expect(await lectures(), 'no read once she has left the tracking').toBe(2);
  expect(erreurs).toEqual([]);
});

/* ═══ PORTE-AUTRE-TELEPHONE-1 — her door from « Mes commandes » on ANOTHER phone ═══
 *
 * Founder, 2026-10-02: « door payment from another phone stays off … fix
 * this » (canon 3.27.0 SP6, fourth ruling). This phone kept NOTHING of the
 * order — no holder, no order — only her session. Her account lists the
 * order with its door's key; the rider is at her door: « Je suis à la porte »
 * → « Tout est bon » → the door charge under THAT key, and the code only once
 * the operator confirms. The control: an order whose row carries no key (she
 * prepaid it) asks no door payment (its product check opens her code). */
function porteAilleurs(page: Page): { vu: { doorCharges: Record<string, unknown>[]; doorLeg: string }; servir: () => Promise<void> } {
  const vu = { doorCharges: [] as Record<string, unknown>[], doorLeg: 'due' };
  const servir = async (): Promise<void> => {
  await page.route('**/checkout/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const id = decodeURIComponent(url.split('/checkout/order/')[1]?.split('/')[0] ?? '');
    const vue = () => ({
      orderId: id, state: 'confirmed', amountPaidAtCheckout: 1_000, amountDueAtDelivery: 11_500,
      doorLeg: id === 'ord-quote-porte-1' ? vu.doorLeg : 'none',
      acceptedAt: '2026-10-02T08:00:00.000Z', readyAt: '2026-10-02T08:10:00.000Z', departedAt: '2026-10-02T08:20:00.000Z', arrivedAt: '2026-10-02T08:30:00.000Z',
    });
    if (/\/door-charge$/.test(url) && req.method() === 'POST') {
      vu.doorCharges.push(JSON.parse(req.postData() ?? '{}') as Record<string, unknown>);
      return json(200, vue());
    }
    if (/\/remise$/.test(url)) return json(404, { ok: false });
    if (/\/checkout\/order\/[^/]+$/.test(url) && req.method() === 'GET') {
      // The real Worker opens the order view only to the token her account
      // kept for THAT order — the uniform 404 otherwise.
      const attendu = { 'ord-quote-porte-1': 'REF-PORTE-1', 'ord-quote-prepaye-1': 'REF-PREPAYE-1' }[id];
      if (attendu === undefined || req.headers()['authorization'] !== `Bearer ${attendu}`) return json(404, { ok: false });
      return json(200, vue());
    }
    return json(404, { ok: false });
  });
  };
  return { vu, servir };
}

test('PORTE-AUTRE-TELEPHONE-1 — on a phone that kept nothing, « Mes commandes » opens her door order and « Je suis à la porte » pays under the key her account kept', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  livre.commandes.set('70123456', [
    { orderId: 'ord-quote-porte-1', buyerRef: 'REF-PORTE-1', at: '2026-10-02T08:00:00.000Z', porte: 'TITULAIRE-DU-COMPTE-1' },
  ]);
  const { vu: wire, servir } = porteAilleurs(page);
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', servir);
  // This phone keeps no door holder of its own — the road can only come from her account.
  expect(await page.evaluate(() => localStorage.getItem('sp-portes:v1'))).toBeNull();
  await bande(page).click();
  await vers(page, 'commandes');
  await page.locator('[data-action="compte-suivre"]').click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  const porte = page.locator('[data-action="porte"]');
  await expect(porte, 'her door is offered').toBeVisible();
  await porte.click();
  await expect(page.locator('[data-screen="C8"]')).toBeVisible();
  await expect(page.locator('[data-role="owing"]')).toContainText('11 500');
  await page.locator('[data-action="porte-bon"]').click();
  await expect.poll(() => wire.doorCharges.length, { timeout: 10_000 }).toBe(1);
  expect(wire.doorCharges[0]!['holderRef'], 'the key her account kept').toBe('TITULAIRE-DU-COMPTE-1');
  expect(Object.keys(wire.doorCharges[0]!).sort()).toEqual(['commandId', 'holderRef']);
  // The key never reaches the page's words.
  expect(await page.content()).not.toContain('TITULAIRE-DU-COMPTE-1');
  expect(erreurs).toEqual([]);
});

test('PORTE-AUTRE-TELEPHONE-1 — the same road from « Mon compte » opened OVER a product page: her door order offers its door', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  livre.commandes.set('70123456', [
    { orderId: 'ord-quote-porte-1', buyerRef: 'REF-PORTE-1', at: '2026-10-02T08:00:00.000Z', porte: 'TITULAIRE-DU-COMPTE-1' },
  ]);
  const { vu: wire, servir } = porteAilleurs(page);
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', servir);
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await bande(page).click();
  const calque = page.locator('[data-role="compte-voile"]');
  // PIN EVOLVED (REDESIGN-R4 B22): « Voir mes commandes » first, inside the layer too.
  await calque.locator('[data-action="compte-vers-commandes"]').click();
  await calque.locator('[data-action="compte-suivre"]').click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-action="porte-bon"]').click();
  await expect.poll(() => wire.doorCharges.length, { timeout: 10_000 }).toBe(1);
  expect(wire.doorCharges[0]!['holderRef']).toBe('TITULAIRE-DU-COMPTE-1');
  expect(erreurs).toEqual([]);
});

test('PORTE-AUTRE-TELEPHONE-1 · CONTROL — an order whose row carries no key (she prepaid it) opens its tracking with no door payment', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  livre.commandes.set('70123456', [{ orderId: 'ord-quote-prepaye-1', buyerRef: 'REF-PREPAYE-1', at: '2026-10-02T08:00:00.000Z' }]);
  const ailleurs = porteAilleurs(page);
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', ailleurs.servir);
  await bande(page).click();
  await vers(page, 'commandes');
  await page.locator('[data-action="compte-suivre"]').click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  // PIN EVOLVED (R4-SUITE): at the rider's arrival every order offers her
  // product check, a prepaid one too; with nothing owed at the door it asks
  // for no money and opens her code.
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
  await page.locator('[data-action="porte-bon"]').click();
  await page.locator('[data-screen="C9"]').waitFor({ timeout: 10_000 });
  expect(ailleurs.vu.doorCharges, 'no door payment for a prepaid order').toEqual([]);
  expect(erreurs).toEqual([]);
});

test('PORTE-AUTRE-TELEPHONE-1 — paid at the door while signed in: the order joins « Mes commandes » WITH the key it was held under, once the delivery fees are confirmed', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const vu = { reserves: [] as Record<string, unknown>[], etat: 'payment_pending' };
  const creees = new Set<string>();
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => {
    await page.route('**/checkout/**', async (route) => {
      const req = route.request();
      const url = req.url();
      const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      const corps = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
      const expiry = new Date(Date.now() + 15 * 60_000).toISOString();
      if (/\/reserve$/.test(url)) {
        vu.reserves.push(corps);
        return json(200, { status: 'reserved', reservationId: `res-${vu.reserves.length}` });
      }
      if (/\/checkout\/order$/.test(url) && req.method() === 'POST') {
        creees.add(`ord-${String(corps['quoteId'])}`);
        return json(200, { orderId: `ord-${String(corps['quoteId'])}`, state: 'payment_pending', amountPaidAtCheckout: 1_000, amountDueAtDelivery: 11_500, doorLeg: 'due', buyerRef: BUYER_REF });
      }
      if (/\/checkout\/order\/[^/]+$/.test(url) && req.method() === 'GET') {
        const id = decodeURIComponent(url.split('/').pop()!);
        // The real Worker opens the order view only to the token its create
        // answered for THAT order — the uniform 404 otherwise.
        if (!creees.has(id) || req.headers()['authorization'] !== `Bearer ${BUYER_REF}`) return json(404, { ok: false });
        return json(200, { orderId: id, state: vu.etat, amountPaidAtCheckout: 1_000, amountDueAtDelivery: 11_500, doorLeg: 'due' });
      }
      if (/\/remise$/.test(url)) return json(404, { ok: false });
      if (corps['paymentMode'] === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR') {
        return json(200, {
          quoteId: 'quote-porte-compte-1', paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', productSubtotal: 11_500, deliveryFee: 1_000, buyerTotal: 12_500,
          amountPaidAtCheckout: 1_000, amountDueAtDelivery: 11_500, expiry,
        });
      }
      return json(200, {
        quoteId: 'quote-plein-compte-1', paymentMode: 'FULL_PREPAY', productSubtotal: 11_500, deliveryFee: 1_000, buyerTotal: 12_500,
        amountPaidAtCheckout: 12_500, amountDueAtDelivery: 0, expiry,
      });
    });
  });
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-screen="C6"]')).toBeVisible();
  // The operator confirms her delivery fees: the order joins her account, with its door's key.
  vu.etat = 'confirmed';
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 20_000 });
  const titulaire = vu.reserves.at(-1)?.['holderRef'];
  expect(typeof titulaire === 'string' && titulaire !== '').toBe(true);
  await expect.poll(() => livre.commandes.get('70123456')?.map((c) => [c.orderId, c.porte])).toEqual([['ord-quote-porte-compte-1', titulaire]]);
  expect(await page.content()).not.toContain(String(titulaire));
  expect(erreurs).toEqual([]);
});

test('« Supprimer mon compte »: her password first; then she is a guest, and the book holds nothing of her — and the order she made signed in stays on this phone', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  // R4-SUITE — « Vos commandes restent chez Shop+ »: an order on its way keeps
  // its tracking here; only the marks that tied it to her account leave.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('s-semee') !== null) return;
    localStorage.setItem('sp-commandes:v1', JSON.stringify([{ orderId: 'ord-quote-du-compte', buyerRef: 'REF-COMPTE', at: '2026-12-16T08:00:00.000Z', payee: true }]));
    localStorage.setItem('sp-commandes-compte:v1', JSON.stringify(['ord-quote-du-compte']));
    sessionStorage.setItem('s-semee', '1');
  });
  const erreurs = await ouvrir(page, livre);
  await bande(page).click();
  await action(page, 'compte-vers-supprimer').click();
  // PIN EVOLVED (REDESIGN-R4 B27): what stays is said in its own list.
  await expect(page.locator('[data-screen="compte-supprimer"] [data-role="compte-supprimer-reste"]')).toContainText('Une commande en route sera livrée');
  await champ(page, 'currentPassword').fill('pas-le-bon');
  await action(page, 'compte-supprimer').click();
  await expect(page.locator('[data-refus="currentPassword"]')).toContainText('Ce n’est pas votre mot de passe actuel');
  expect(livre.comptes.has('70123456')).toBe(true);
  await champ(page, 'currentPassword').fill('grain-de-nere');
  await action(page, 'compte-supprimer').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await invitee(page);
  expect(livre.comptes.has('70123456')).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1'))).toBeNull();
  await expect(page.locator('[data-role="ma-commande"]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1') ?? '')).toContain('ord-quote-du-compte');
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes-compte:v1'))).toBeNull();
  expect(erreurs).toEqual([]);
});

test('on the payment pages: her number is filled, « Mon compte » opens OVER the payment and leaves it exactly as it was, and the order joins « Mes commandes » once the payment is confirmed', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  let vu: { commandes: string[]; etat: string; creation: string } = { commandes: [], etat: 'payment_pending', creation: 'payment_pending' };
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => { vu = await caisse(page); });
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await expect(bande(page)).toContainText('Awa');
  await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await expect(page.locator('[data-role="phone"]')).toHaveValue('70 12 34 56');
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  // Her account, OVER the payment in progress.
  await bande(page).click();
  const calque = page.locator('[data-role="compte-voile"]');
  // PIN EVOLVED (REDESIGN-R4 B21): the hub greets her by her first name.
  await expect(calque.locator('.compte-bonjour')).toHaveText('Bonjour, Awa');
  await expect(page.locator('[data-screen="C3"]')).toHaveCount(1);
  await calque.locator('[data-action="compte-boutique"]').click();
  await expect(calque).toHaveCount(0);
  await expect(page.locator('[data-role="repere"]')).toHaveValue('Face à la pharmacie du marché');
  await expect(page.locator('[data-role="phone"]')).toHaveValue('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => vu.commandes.length).toBe(1);
  // MES-COMMANDES-PAYEES — still waiting for the operator: not in her list yet.
  await expect(page.locator('[data-screen="C6"]')).toBeVisible();
  await page.waitForTimeout(1_500);
  expect(livre.commandes.get('70123456') ?? [], 'an order joined « Mes commandes » before anyone paid').toEqual([]);
  // The operator confirms: it joins, under her read token.
  vu.etat = 'confirmed';
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 20_000 });
  await expect.poll(() => livre.commandes.get('70123456')?.map((c) => [c.orderId, c.buyerRef])).toEqual([[vu.commandes[0], BUYER_REF]]);
  expect(erreurs).toEqual([]);
});

/* ═══ MES-COMMANDES-PAYEES — founder (2026-09-24): « go with your recommendation » ═══
 * An order joined « Mes commandes » the moment she tapped « Payer », so a
 * payment she never finished sat in her list, opening « Nous avons bien reçu
 * votre commande ». It now joins only once the service says her money moved —
 * on the payment screen, or on her next visit when the tab closed first.
 * Written RED first. */

async function jusquAuPaiement(page: Page): Promise<void> {
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
}

test('MES-COMMANDES-PAYEES — the service answers the payment already confirmed (a double tap, a replayed request): it joins at once', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  let vu: { commandes: string[]; etat: string; creation: string } = { commandes: [], etat: 'confirmed', creation: 'confirmed' };
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => {
    vu = await caisse(page);
    vu.etat = 'confirmed';
    vu.creation = 'confirmed';
  });
  await jusquAuPaiement(page);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 20_000 });
  await expect.poll(() => livre.commandes.get('70123456')?.map((c) => [c.orderId, c.buyerRef])).toEqual([[vu.commandes[0], BUYER_REF]]);
  expect(erreurs).toEqual([]);
});

// COMMANDES-DU-COMPTE-1 — she signs out over the product page while it shows
// an order her account holds: the page lets it go with her and starts again
// (a fresh product page, and a refresh does not bring the order back).
test('COMMANDES-DU-COMPTE-1 — signing out over her confirmed order on the product page: the page starts again, with no order on it', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  let vu: { commandes: string[]; etat: string; creation: string } = { commandes: [], etat: 'confirmed', creation: 'confirmed' };
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => {
    vu = await caisse(page);
    vu.etat = 'confirmed';
    vu.creation = 'confirmed';
  });
  await jusquAuPaiement(page);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 20_000 });
  await expect.poll(() => livre.commandes.get('70123456')?.map((c) => c.orderId)).toEqual([vu.commandes[0]]);
  await bande(page).click();
  const calque = page.locator('[data-role="compte-voile"]');
  await calque.locator('[data-action="compte-vers-deconnexion"]').click();
  await calque.locator('[data-role="compte-feuille"] [data-action="compte-deconnecter"]').click();
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await expect(page.locator('[data-screen="C6"]')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('sp-reprise:v1'))).toBeNull();
  // The same link again in this tab (a reload here would miss the preview's
  // assets under the rewritten path): still a fresh product page.
  await page.goto('/?/s/aicha-4821&pid=p1');
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await expect(page.locator('[data-screen="C6"]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1') ?? '')).not.toContain(vu.commandes[0]!);
  expect(erreurs).toEqual([]);
});

test('MES-COMMANDES-PAYEES — her payment failed; over it she signs out and Mariam signs in and retries: the order never reaches Mariam\'s list (verifier BLOCKER)', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  livre.comptes.set('70999999', { firstName: 'Mariam', lastName: 'Sawadogo', phone: '70 99 99 99', password: 'mangue-verte-9' });
  let vu: { commandes: string[]; etat: string; creation: string } = { commandes: [], etat: 'payment_failed', creation: 'payment_pending' };
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => {
    vu = await caisse(page);
    vu.etat = 'payment_failed';
  });
  await jusquAuPaiement(page);
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 20_000 });
  // Over the failed payment: Awa signs out…
  await bande(page).click();
  const calque = page.locator('[data-role="compte-voile"]');
  // PIN EVOLVED (REDESIGN-R4 B28): « Me déconnecter » asks first, in the layer.
  await calque.locator('[data-action="compte-vers-deconnexion"]').click();
  await calque.locator('[data-role="compte-feuille"] [data-action="compte-deconnecter"]').click();
  await expect(bande(page)).toContainText('Se connecter');
  // …Mariam signs in on the same screen…
  await bande(page).click();
  await calque.locator('[data-action="compte-vers-connexion"]').click();
  await calque.locator('[data-champ="phone"]').pressSequentially('70999999');
  await calque.locator('[data-champ="password"]').fill('mangue-verte-9');
  await calque.locator('[data-action="compte-connecter"]').click();
  await expect(bande(page)).toContainText('Mariam');
  // …and retries: the same order, and this time the operator confirms.
  vu.etat = 'confirmed';
  await page.locator('[data-action="reessayer-paiement"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1_000);
  expect(livre.commandes.get('70999999') ?? [], 'Awa\'s order reached Mariam\'s list').toEqual([]);
  expect(livre.commandes.get('70123456') ?? []).toEqual([]);
  expect(erreurs).toEqual([]);
});

for (const [etatPlusTard, rejoint] of [['confirmed', true], ['payment_failed', false], ['payment_pending', false]] as const) {
  test(`MES-COMMANDES-PAYEES — the tab closes while the operator is asked; next visit the service says ${etatPlusTard}: ${rejoint ? 'it joins her list then' : 'it never joins'}`, async ({ page }) => {
    const livre = new Livre();
    await dejaConnectee(page, livre);
    let vu: { commandes: string[]; etat: string; creation: string } = { commandes: [], etat: 'payment_pending', creation: 'payment_pending' };
    const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => { vu = await caisse(page); });
    await jusquAuPaiement(page);
    await expect.poll(() => vu.commandes.length).toBe(1);
    await expect(page.locator('[data-screen="C6"]')).toBeVisible();
    await page.waitForTimeout(1_500);
    expect(livre.commandes.get('70123456') ?? [], 'an order joined « Mes commandes » before anyone paid').toEqual([]);
    // She closes the tab — everything the tab kept goes with it; the operator
    // answers while she is away.
    await page.evaluate(() => sessionStorage.clear());
    vu.etat = etatPlusTard;
    await page.goto('/?/v/aicha-4821');
    await expect(bande(page)).toContainText('Awa');
    if (rejoint) {
      await expect.poll(() => livre.commandes.get('70123456')?.map((c) => [c.orderId, c.buyerRef])).toEqual([[vu.commandes[0], BUYER_REF]]);
      await expect.poll(() => page.evaluate(() => localStorage.getItem('sp-liens-dus:v1') ?? '')).not.toContain(vu.commandes[0]!);
    } else {
      await page.waitForTimeout(1_500);
      expect(livre.commandes.get('70123456') ?? []).toEqual([]);
      // Failed or still waiting: kept, asked again next visit.
      const dus = await page.evaluate(() => localStorage.getItem('sp-liens-dus:v1') ?? '');
      expect(dus).toContain(vu.commandes[0]!);
    }
    expect(await page.content()).not.toContain(BUYER_REF);
    expect(erreurs).toEqual([]);
  });
}

test('Android « Retour » on « Mon compte » over the payment closes the layer — never the payment under it', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => { await caisse(page); });
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  const url = page.url();
  await bande(page).click();
  await expect(page.locator('[data-role="compte-voile"]')).toHaveCount(1);
  await page.goBack();
  await expect(page.locator('[data-role="compte-voile"]')).toHaveCount(0);
  expect(page.url()).toBe(url);
  await expect(page.locator('[data-screen="C3"]')).toHaveCount(1);
  await expect(page.locator('[data-role="repere"]')).toHaveValue('Face à la pharmacie du marché');
  // Closed by its own button, the layer takes its history entry back: one
  // more Back is then the page's own, not a dead press.
  await bande(page).click();
  await page.locator('[data-role="compte-voile"] [data-action="compte-boutique"]').click();
  await expect(page.locator('[data-role="compte-voile"]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window.history.state as { compteCalque?: boolean } | null)?.compteCalque ?? false)).toBe(false);
  expect(erreurs).toEqual([]);
});

// R4-SUITE — the layer over a product page holds the keys as the sign-out
// question does: focus goes into it and stays there, Échap closes it, and
// closing gives focus back to « Mon compte ».
test('« Mon compte » over the product page: focus goes in and stays, Échap closes it, focus comes back to « Mon compte »', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => { await caisse(page); });
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  const dedans = () => page.evaluate(() => document.querySelector('[data-role="compte-voile"]')?.contains(document.activeElement) ?? false);
  await bande(page).focus();
  await page.keyboard.press('Enter');
  const calque = page.locator('[data-role="compte-voile"]');
  await expect(calque).toHaveCount(1);
  await expect.poll(dedans, 'focus went into the layer').toBe(true);
  for (let i = 0; i < 24; i += 1) {
    await page.keyboard.press(i % 5 === 4 ? 'Shift+Tab' : 'Tab');
    expect(await dedans(), `key ${i + 1}: focus left the layer`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(calque).toHaveCount(0);
  await expect(bande(page)).toBeFocused();
  await expect.poll(() => page.evaluate(() => (window.history.state as { compteCalque?: boolean } | null)?.compteCalque ?? false)).toBe(false);
  // Its own « Retour » gives focus back the same way.
  await bande(page).click();
  await expect.poll(dedans).toBe(true);
  await calque.locator('[data-action="compte-boutique"]').click();
  await expect(calque).toHaveCount(0);
  await expect(bande(page)).toBeFocused();
  expect(erreurs).toEqual([]);
});

// R4-SUITE — her place in that layer survives her profile landing: the hub is
// drawn again when its read answers, and a key she pressed while it was out
// keeps the control it reached (under load the focus fell out of the layer).
test('« Mon compte » over the product page: a Tab taken while her profile is still read keeps its place when it lands', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  let lacher: () => void = () => undefined;
  const lache = new Promise<void>((r) => { lacher = r; });
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => {
    await caisse(page);
    await page.route('**/api/buyer/profile', async (route) => {
      await lache;
      await livre.servir(route);
    });
  });
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  const calque = page.locator('[data-role="compte-voile"]');
  await bande(page).focus();
  await page.keyboard.press('Enter');
  await expect(calque.locator('[data-role="compte-chargement"]'), 'her profile is still being read').toBeVisible();
  await page.keyboard.press('Tab');
  const retour = calque.locator('[data-action="compte-boutique"]');
  await expect(retour).toBeFocused();
  lacher();
  await expect(bonjour(page)).toHaveText('Bonjour, Awa');
  await expect(retour, 'her place kept when the hub is drawn again').toBeFocused();
  expect(erreurs).toEqual([]);
});

test('signed in OVER the payment page, her number is there when she reaches the address screen', async ({ page }) => {
  const livre = new Livre();
  livre.comptes.set('70123456', { firstName: 'Awa', lastName: 'Ouédraogo', phone: '70 12 34 56', password: 'grain-de-nere' });
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1', async () => { await caisse(page); });
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await bande(page).click();
  const calque = page.locator('[data-role="compte-voile"]');
  await calque.locator('[data-action="compte-vers-connexion"]').click();
  await calque.locator('[data-champ="phone"]').pressSequentially('70123456');
  await calque.locator('[data-champ="password"]').fill('grain-de-nere');
  await calque.locator('[data-action="compte-connecter"]').click();
  await expect(calque).toHaveCount(0);
  await expect(bande(page)).toContainText('Awa');
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await expect(page.locator('[data-role="phone"]')).toHaveValue('70 12 34 56');
  expect(erreurs).toEqual([]);
});

test('a guest on the payment pages: « Se connecter » opens the doors over the page, and « Continuer sans compte » closes them onto it', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1');
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await expect(bande(page)).toContainText('Se connecter');
  await bande(page).click();
  const calque = page.locator('[data-role="compte-voile"]');
  await expect(calque.locator('[data-screen="compte-porte"]')).toBeVisible();
  await calque.locator('[data-action="compte-invitee"]').click();
  await expect(calque).toHaveCount(0);
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  expect(livre.appels).toEqual([]);
  expect(erreurs).toEqual([]);
});


/** Her boutique with two articles, for a panier. */
const BOUTIQUE_DEUX = {
  ...BOUTIQUE,
  curatedItems: ['p1', 'p2'],
  products: [...BOUTIQUE.products, { pid: 'p2', name: 'Sac en cuir tressé', priceFcfa: 20_000, inStock: true, assetRefs: [] }],
};
const FIG_PANIER: Record<string, { produit: number; frais: number }> = { p1: { produit: 12_000, frais: 1_000 }, p2: { produit: 20_000, frais: 1_000 } };

/** The grouped payment's service, scripted as panier-payer.spec scripts it:
 *  a quote per article, a hold each, ONE group whose create carries each
 *  article's order and read token. */
async function caissePanier(page: Page): Promise<{ groupes: number; etat: string }> {
  const vu = { groupes: 0, etat: 'payment_pending' };
  const jetons = new Map<string, string>();
  await page.route('**/api/s/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOUTIQUE_DEUX) }));
  await page.route('**/checkout/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const corps = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
    const expiry = new Date(Date.now() + 15 * 60_000).toISOString();
    if (/\/reserve$/.test(url)) return json(200, { status: 'reserved', expiresAt: expiry });
    const vue = (state: string, ids: string[]) => {
      const articles = ids.map((id) => {
        const f = FIG_PANIER[id.split('-')[1]!]!;
        return { orderId: `ord-${id}`, state, amountPaidAtCheckout: f.produit + f.frais, amountDueAtDelivery: 0, doorLeg: 'none' };
      });
      return {
        groupId: 'grp-compte2', state, paymentMode: 'FULL_PREPAY',
        amountPaidAtCheckout: articles.reduce((s, a) => s + a.amountPaidAtCheckout, 0), amountDueAtDelivery: 0, deliveryTotal: 2_000, articles,
      };
    };
    if (/\/checkout\/group\/price$/.test(url)) {
      const ids = corps['quoteIds'] as string[];
      const produit = ids.reduce((s, id) => s + FIG_PANIER[id.split('-')[1]!]!.produit, 0);
      return json(200, { paymentMode: 'FULL_PREPAY', articles: ids.length, amountPaidAtCheckout: produit + 2_000, amountDueAtDelivery: 0, deliveryTotal: 2_000, productTotal: produit });
    }
    if (/\/checkout\/group$/.test(url) && req.method() === 'POST') {
      vu.groupes += 1;
      const v = vue('payment_pending', corps['quoteIds'] as string[]);
      v.articles.forEach((a, i) => jetons.set(a.orderId, `${BUYER_REF}-${i}`));
      return json(200, { ...v, commandes: v.articles.map((a, i) => ({ orderId: a.orderId, buyerRef: `${BUYER_REF}-${i}` })) });
    }
    if (/\/checkout\/group\/[^/]+$/.test(url) && req.method() === 'GET') return json(200, vue(vu.etat, ['q-p1-A', 'q-p2-A']));
    if (/\/checkout\/order\/[^/]+$/.test(url) && req.method() === 'GET') {
      const id = decodeURIComponent(url.split('/').pop()!);
      // The real Worker opens the order view only to the token its create
      // answered for THAT order — the uniform 404 otherwise.
      const attendu = jetons.get(id);
      if (attendu === undefined || req.headers()['authorization'] !== `Bearer ${attendu}`) return json(404, { ok: false });
      return json(200, { orderId: id, state: vu.etat, amountPaidAtCheckout: 13_000, amountDueAtDelivery: 0, doorLeg: 'none' });
    }
    if (/\/remise$/.test(url)) return json(404, { ok: false });
    if (corps['paymentMode'] === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR') return json(422, { error: 'pay_at_door_not_eligible' });
    const pid = String(corps['pid']);
    const f = FIG_PANIER[pid]!;
    return json(200, {
      quoteId: `q-${pid}-A`, paymentMode: 'FULL_PREPAY', productSubtotal: f.produit, deliveryFee: f.frais, buyerTotal: f.produit + f.frais,
      amountPaidAtCheckout: f.produit + f.frais, amountDueAtDelivery: 0, expiry,
    });
  });
  return vu;
}

test('a basket paid while signed in: her number is filled, and every article joins « Mes commandes » once the payment is confirmed', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  let vu = { groupes: 0, etat: 'payment_pending' };
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&panier=p1,p2', async () => { vu = await caissePanier(page); });
  await expect(page.locator('[data-screen="C1"][data-panier]')).toBeVisible();
  await expect(bande(page)).toContainText('Awa');
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await expect(page.locator('[data-role="phone"]')).toHaveValue('70 12 34 56');
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => vu.groupes).toBe(1);
  // MES-COMMANDES-PAYEES — still waiting for the operator: not in her list yet.
  await page.waitForTimeout(1_500);
  expect(livre.commandes.get('70123456') ?? [], 'articles joined « Mes commandes » before anyone paid').toEqual([]);
  vu.etat = 'confirmed';
  // Both articles, each with its own read token — once each, and in the book only.
  await expect.poll(() => livre.commandes.get('70123456')?.map((c) => [c.orderId, c.buyerRef]).sort()).toEqual([
    ['ord-q-p1-A', `${BUYER_REF}-0`],
    ['ord-q-p2-A', `${BUYER_REF}-1`],
  ]);
  expect(livre.appels.filter((a) => a.chemin === 'orders' && a.corps['ajouter'] !== undefined).flatMap((a) => a.corps['ajouter'] as unknown[])).toHaveLength(2);
  expect(await page.content()).not.toContain(BUYER_REF);
  expect(erreurs).toEqual([]);
});


/* ═══ PORTE-BELLE — the doors greet her boutique (founder: « very beautiful, and more structured »; R4 B02 order) ═══ */

test('PORTE-BELLE — the doors greet her boutique: her monogram, « Vendeuse vérifiée · » her city — then the guest note, the doors in order and three true reasons', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    // VERIFIEE-MERITEE-1 — her first deliveries earned the mention (the count the Worker sends).
    await page.route('**/api/s/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...BOUTIQUE, theme: 'foret', ventesLivrees: 2 }) }));
  });
  const tete = page.locator('[data-role="porte-tete"]');
  await expect(tete).toHaveAttribute('data-etat', 'boutique');
  await expect(page.locator('[data-role="porte-avatar"]')).toHaveText('A');
  await expect(page.locator('[data-role="porte-verifiee"]')).toHaveText('Vendeuse vérifiée · Ouagadougou');
  await expect(page.locator('[data-role="compte-porte-titre"]')).toHaveText('Bienvenue chez Aïcha Mode');
  // PIN EVOLVED (REDESIGN-R4 B02, was: her habillage on the doors and
  // « Créer mon compte » the primary): the doors are Shop+'s own account
  // chrome — they no longer take her boutique's theme — and « Continuer sans
  // compte » is the one primary, under the note that a guest can buy.
  await expect(page.locator('[data-screen="compte-porte"]')).not.toHaveClass(/vt-theme-/);
  await expect(page.locator('[data-role="porte-note"]')).toHaveText('Vous pouvez acheter sans créer de compte.');
  await expect(page.locator('.porte-atout')).toHaveCount(3);
  // One primary — the guest road — and every door pressable, in the order she reads them.
  await expect(page.locator('[data-screen="compte-porte"] .primary-action')).toHaveCount(1);
  await expect(page.locator('[data-screen="compte-porte"] .primary-action')).toHaveAttribute('data-action', 'compte-invitee');
  for (const a of ['compte-vers-inscription', 'compte-vers-connexion', 'compte-invitee']) await expect(action(page, a)).toBeEnabled();
  await action(page, 'compte-invitee').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  expect(erreurs).toEqual([]);
});

// PIN EVOLVED (R4-SUITE): the doors waited for nothing, so a dead or paused
// link offered them before saying there was nothing to buy. They now wait for
// the read (bounded), under the boutique's own waiting frame, and open with
// her boutique at once.
test('PORTE-BELLE — while her boutique is still being read, her boutique\'s waiting frame stands and no doors yet; when it lands, the doors open with her name', async ({ page }) => {
  const livre = new Livre();
  let lacher: (() => void) | undefined;
  const lachee = new Promise<void>((r) => { lacher = r; });
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/api/s/**', async (route) => {
      await lachee;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOUTIQUE) });
    });
  });
  await expect(page.locator('.vt-root[data-etat="loading"]')).toBeVisible();
  await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
  lacher!();
  const tete = page.locator('[data-role="porte-tete"]');
  await expect(tete).toHaveAttribute('data-etat', 'boutique');
  await expect(page.locator('[data-role="compte-porte-titre"]')).toHaveText('Bienvenue chez Aïcha Mode');
  await expect(page.locator('.vt-root[data-etat="loading"]')).toHaveCount(0);
  await action(page, 'compte-vers-inscription').click();
  await expect(page.locator('[data-screen="compte-inscription"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

// PIN EVOLVED (R4-SUITE): a dead link used to open the doors first (« the
// plain Shop+ welcome »); it now says there is no boutique, with no doors.
test('R4-SUITE — a dead boutique link says so first: the not-found card, never the doors', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/api/s/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) }));
  });
  await expect(page.locator('.vt-root[data-etat="invalid"]')).toBeVisible();
  await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
  expect(livre.appels).toEqual([]);
  expect(erreurs).toEqual([]);
});

test('R4-SUITE — a paused boutique link says so first: the pause card with « Mon compte » in reach, never the doors before it', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/api/s/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enPause: true, name: 'Chez Aïcha Mode' }) }));
  });
  await expect(page.locator('.vt-root[data-etat="pause"]')).toBeVisible();
  await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
  // her account is still one tap away, and Back brings the pause card again
  await bande(page).click();
  await expect(page.locator('[data-screen="compte-invitation"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.vt-root[data-etat="pause"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('PORTE-BELLE — a boutique read that FAILS (no network): the plain Shop+ welcome, and « Continuer sans compte » still answers', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/api/s/**', (route) => route.abort('internetdisconnected'));
  });
  const tete = page.locator('[data-role="porte-tete"]');
  await expect(tete).toHaveAttribute('data-etat', 'shop');
  await expect(page.locator('[data-role="compte-porte-titre"]')).toHaveText('Bienvenue sur Shop+');
  await action(page, 'compte-invitee').click();
  await expect(page.locator('[data-screen="compte-porte"]')).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('PORTE-BELLE — « Ma commande » says « Suivre », never the order\'s code, and still opens its tracking', async ({ page }) => {
  const livre = new Livre();
  await page.addInitScript(() => {
    localStorage.setItem('sp-commande:v1', JSON.stringify({ orderId: 'ord-quote-8ef5bb44-41fd-4f73', buyerRef: 'REF-BANDE', at: '2026-09-24T08:00:00.000Z' }));
  });
  // BANDE-PAYEE — the band stands for an order the service says she paid.
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await lectures(page, { 'ord-quote-8ef5bb44-41fd-4f73': 'confirmed' });
  });
  const bandeCommande = page.locator('[data-role="ma-commande"]');
  await expect(bandeCommande).toContainText('Ma commande');
  await expect(page.locator('[data-role="ma-commande-suivre"]')).toHaveText('Suivre');
  await expect(bandeCommande).not.toContainText('ord-quote');
  await bandeCommande.click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('R4 sizes — on a 320 px phone at its normal text size, « Ma commande » keeps its round, its words and « Suivre » on one row', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const livre = new Livre();
  await page.addInitScript(() => {
    localStorage.setItem('sp-commande:v1', JSON.stringify({ orderId: 'ord-quote-8ef5bb44-41fd-4f73', buyerRef: 'REF-BANDE', at: '2026-09-24T08:00:00.000Z' }));
  });
  await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await lectures(page, { 'ord-quote-8ef5bb44-41fd-4f73': 'confirmed' });
  });
  await expect(page.locator('[data-role="ma-commande-suivre"]')).toBeVisible();
  // Where each of the three sits, top to bottom: one row means one middle line.
  const milieux = await page.locator('[data-role="ma-commande"] > *').evaluateAll((els) =>
    els.map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
  expect(milieux).toHaveLength(3);
  expect(Math.max(...milieux) - Math.min(...milieux), '« Suivre » dropped under « Ma commande »').toBeLessThanOrEqual(2);
});


/* ═══ SUIVI-REFERENCE — the founder's report (2026-09-24): « When I tap suivre ma commande I see this » ═══
 * His screenshot: the tracking opened from « Suivre », « Le suivi » crushed onto
 * two lines, and the raw order code « ord-quote-8ef5bb44-41fd-4f73-b751-
 * 92db27a7f877 » in a pill running off the right edge of the phone. Written
 * RED first, on his exact code. The width check is the SCREEN-FIT law's own
 * (founder, 2026-07-22: zero horizontal overflow on a 360px phone) — the
 * existing SCREEN-FIT walk only ever fed this screen a short demo code. */
for (const largeurTel of [360, 390]) {
  test(`SUIVI-REFERENCE — « Suivre » opens a tracking that fits a ${largeurTel}px phone, with a reference she can read out, not the raw code`, async ({ page }) => {
    await page.setViewportSize({ width: largeurTel, height: 800 });
    const livre = new Livre();
    await page.addInitScript(() => {
      localStorage.setItem('sp-commande:v1', JSON.stringify({ orderId: 'ord-quote-8ef5bb44-41fd-4f73-b751-92db27a7f877', buyerRef: 'REF-SUIVI', at: '2026-09-24T08:00:00.000Z' }));
    });
    const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
      await lectures(page, { 'ord-quote-8ef5bb44-41fd-4f73-b751-92db27a7f877': 'confirmed' });
    });
    await page.locator('[data-role="ma-commande"]').click();
    await expect(page.locator('[data-screen="C7"]')).toBeVisible();
    const reference = page.locator('[data-screen="C7"] .cl-cmd');
    await expect(reference).toHaveText('Réf. A7F877');
    await expect(page.locator('[data-screen="C7"]')).not.toContainText('ord-quote');
    expect(await page.content()).not.toContain('REF-SUIVI');
    const largeur = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(largeur, `the tracking overflows a ${largeurTel}px phone (scrollWidth ${largeur})`).toBeLessThanOrEqual(largeurTel);
    expect(erreurs).toEqual([]);
  });
}

/* ═══ BANDE-PAYEE — the founder's report (2026-09-24): « I did not submit any commande why is there a suivre ma commande » ═══
 * The order is created — and kept on the phone — the moment she taps
 * « Payer », before any operator has said a word. His phone kept one that was
 * never paid, and every page then wore « Ma commande · Suivre » for it, opening
 * a tracking that said « Nous avons bien reçu votre commande ». A band is a
 * promise that she HAS an order, so it now waits for the service's word. Written
 * RED first. The same holds for the panier's band, the twin of this one. */

const COMMANDE_KEPT = { orderId: 'ord-quote-8ef5bb44-41fd-4f73-b751-92db27a7f877', buyerRef: 'REF-BANDE-PAYEE', at: '2026-09-24T08:00:00.000Z' };
const PANIER_KEPT = {
  groupId: 'grp-bande-1', holderRef: 'HOLD-BANDE', at: '2026-09-24T08:00:00.000Z', slug: 'aicha-4821',
  articles: [
    { orderId: 'ord-q-p1-A', buyerRef: 'REF-P1', nom: 'Bazin riche brodé', pid: 'p1' },
    { orderId: 'ord-q-p2-A', buyerRef: 'REF-P2', nom: 'Pagne tissé', pid: 'p2' },
  ],
};

/** The order reads, as the service answers them: one state per order id, or no answer at all. */
async function lectures(page: Page, etats: Record<string, string | null>): Promise<string[]> {
  const lus: string[] = [];
  await page.route('**/checkout/order/**', (route) => {
    const url = route.request().url();
    if (/\/remise$/.test(url)) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"ok":false}' });
    const id = decodeURIComponent(url.split('/').pop()!);
    lus.push(id);
    const etat = etats[id];
    if (etat === null || etat === undefined) return route.abort('internetdisconnected');
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ orderId: id, state: etat, amountPaidAtCheckout: 13_000, amountDueAtDelivery: 0, doorLeg: 'none' }) });
  });
  return lus;
}

const garde = (page: Page, cle: string) => page.evaluate((k) => localStorage.getItem(k), cle);
/** COMMANDES-GARDEES-1 — what the phone keeps for her orders and paid paniers:
 *  the lists, and the one-slot records of earlier builds they still read. */
const commandesDuTel = (page: Page) => page.evaluate(() => (localStorage.getItem('sp-commandes:v1') ?? '') + (localStorage.getItem('sp-commande:v1') ?? ''));
const paniersDuTel = (page: Page) => page.evaluate(() => (localStorage.getItem('sp-paniers-payes:v1') ?? '') + (localStorage.getItem('sp-panier-paye:v1') ?? ''));

for (const [etat, sansArgent] of [['payment_pending', false], ['payment_failed', true], ['cancelled', true], [null, false]] as const) {
  test(`BANDE-PAYEE — an order the service says is ${etat ?? 'unreachable'}: no « Ma commande » band, and the phone keeps it for the next visit${sansArgent ? ', and its door holder leaves' : ''}`, async ({ page }) => {
    const livre = new Livre();
    // PORTE-APRES-RECHARGE-1 — the phone also keeps this order's door holder,
    // and another order's.
    const autrePorte = { orderId: 'ord-autre-porte', titulaire: 'titulaire-autre' };
    await page.addInitScript(([c, autre]) => {
      localStorage.setItem('sp-commande:v1', JSON.stringify(c));
      localStorage.setItem('sp-portes:v1', JSON.stringify([{ orderId: c.orderId, titulaire: 'titulaire-gardee' }, autre]));
    }, [COMMANDE_KEPT, autrePorte] as const);
    let lus: string[] = [];
    const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
      lus = await lectures(page, { [COMMANDE_KEPT.orderId]: etat });
    });
    await expect(page.locator('[data-screen="compte-porte"]')).toBeVisible();
    await expect(page.locator('[data-role="ma-commande"]'), 'a band for an order nobody paid').toHaveCount(0, { timeout: 2_000 });
    // It asked the service — and after the answer landed, still no band.
    await expect.poll(() => lus.length).toBeGreaterThan(0);
    // A failed order's door holder leaves with it; nobody else's does.
    if (sansArgent) await expect.poll(() => garde(page, 'sp-portes:v1')).toBe(JSON.stringify([autrePorte]));
    await page.waitForTimeout(500);
    await expect(page.locator('[data-role="ma-commande"]')).toHaveCount(0);
    expect(await commandesDuTel(page)).toContain(COMMANDE_KEPT.orderId);
    if (!sansArgent) expect(await garde(page, 'sp-portes:v1')).toContain(COMMANDE_KEPT.orderId);
    expect(erreurs).toEqual([]);
  });
}

test('BANDE-PAYEE — an order the service says is paid: the band stands, opens its tracking, and a later visit with no network still shows it', async ({ page }) => {
  const livre = new Livre();
  await page.addInitScript((c) => {
    if (sessionStorage.getItem('bande-payee-seme') === null) {
      localStorage.setItem('sp-commande:v1', JSON.stringify(c));
      sessionStorage.setItem('bande-payee-seme', '1');
    }
  }, COMMANDE_KEPT);
  let lus: string[] = [];
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    lus = await lectures(page, { [COMMANDE_KEPT.orderId]: 'confirmed' });
  });
  const bandeCommande = page.locator('[data-role="ma-commande"]');
  await expect(bandeCommande).toContainText('Ma commande');
  await expect(bandeCommande).toContainText('Suivre');
  expect(lus).toContain(COMMANDE_KEPT.orderId);

  // The next visit, offline: the phone already heard « paid » — the band
  // stands without asking, as it always did for a paid order.
  await expect.poll(() => commandesDuTel(page)).toContain('"payee":true');
  await page.unroute('**/checkout/order/**');
  await page.route('**/checkout/**', (route) => route.abort('internetdisconnected'));
  // The link reopened as the deploy's 404 page restores it (the preview server
  // has no Pages fallback, so a bare reload of the rewritten path is a 404).
  const demandes: string[] = [];
  page.on('request', (req) => { if (req.url().includes('/checkout/order/')) demandes.push(req.url()); });
  await page.goto('/?/v/aicha-4821');
  await expect(bandeCommande).toContainText('Suivre');
  expect(demandes, 'a paid order already known asks the service again').toEqual([]);
  await bandeCommande.click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  expect(await page.content()).not.toContain('REF-BANDE-PAYEE');
  expect(erreurs).toEqual([]);
});

for (const [etat, visible, oublie] of [['payment_pending', false, false], ['payment_failed', false, true], ['cancelled', false, true], ['confirmed', true, false]] as const) {
  test(`BANDE-PAYEE — the panier's band follows the same rule: its payment ${etat} ⇒ ${visible ? 'the band, still there offline on the next visit' : oublie ? 'no band, and the phone forgets it' : 'no band, the record kept'}`, async ({ page }) => {
    const livre = new Livre();
    await page.addInitScript((p) => {
      if (sessionStorage.getItem('panier-seme') === null) {
        localStorage.setItem('sp-panier-paye:v1', JSON.stringify(p));
        sessionStorage.setItem('panier-seme', '1');
      }
    }, PANIER_KEPT);
    let lus: string[] = [];
    const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
      lus = await lectures(page, { 'ord-q-p1-A': etat, 'ord-q-p2-A': etat });
    });
    await expect(page.locator('[data-screen="compte-porte"]')).toBeVisible();
    const bandePanier = page.locator('[data-role="mes-articles"]');
    if (visible) {
      await expect(bandePanier).toContainText('2');
      // The next visit, offline: the phone already heard « paid » (verifier MAJOR).
      await expect.poll(() => paniersDuTel(page)).toContain('"payee":true');
      await page.unroute('**/checkout/order/**');
      await page.route('**/checkout/**', (route) => route.abort('internetdisconnected'));
      const demandes: string[] = [];
      page.on('request', (req) => { if (req.url().includes('/checkout/order/')) demandes.push(req.url()); });
      await page.goto('/?/v/aicha-4821');
      await expect(bandePanier).toContainText('2');
      expect(demandes, 'a paid panier already known asks the service again').toEqual([]);
      await bandePanier.click();
      await expect(page.locator('[data-screen="MES-ARTICLES"]')).toBeVisible();
    } else {
      await expect(bandePanier, 'a band for articles nobody paid').toHaveCount(0, { timeout: 2_000 });
      await expect.poll(() => lus.length).toBeGreaterThan(0);
      if (oublie) await expect.poll(() => paniersDuTel(page)).toBe('');
      await page.waitForTimeout(500);
      await expect(bandePanier).toHaveCount(0);
      if (!oublie) expect(await paniersDuTel(page)).toContain('grp-bande-1');
    }
    expect(erreurs).toEqual([]);
  });
}

test('BANDE-PAYEE — an old answer never erases the order a retry kept since (verifier minor 1)', async ({ page }) => {
  const livre = new Livre();
  await page.addInitScript((c) => localStorage.setItem('sp-commande:v1', JSON.stringify(c)), COMMANDE_KEPT);
  let lacher: () => void = () => undefined;
  const lu = new Promise<void>((ok) => { lacher = ok; });
  let arrive = false;
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/checkout/order/**', async (route) => {
      arrive = true;
      await lu;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ orderId: COMMANDE_KEPT.orderId, state: 'payment_failed', amountPaidAtCheckout: 13_000, amountDueAtDelivery: 0, doorLeg: 'none' }) });
    });
  });
  await expect.poll(() => arrive).toBe(true);
  // While the first read hangs, her retry keeps the SAME order again, at a new time.
  const reessai = { ...COMMANDE_KEPT, at: '2026-09-24T08:05:00.000Z' };
  await page.evaluate((c) => localStorage.setItem('sp-commandes:v1', JSON.stringify([c])), reessai);
  lacher();
  await page.waitForTimeout(800);
  expect(await commandesDuTel(page)).toContain('2026-09-24T08:05:00.000Z');
  await expect(page.locator('[data-role="ma-commande"]')).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('BANDE-PAYEE — a band whose answer lands late stays off a screen she already opened (verifier minor 2)', async ({ page }) => {
  const livre = new Livre();
  await page.addInitScript(({ c, p }) => {
    localStorage.setItem('sp-commande:v1', JSON.stringify(c));
    localStorage.setItem('sp-panier-paye:v1', JSON.stringify({ ...p, payee: true }));
  }, { c: COMMANDE_KEPT, p: PANIER_KEPT });
  let lacher: () => void = () => undefined;
  const lu = new Promise<void>((ok) => { lacher = ok; });
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/checkout/order/**', async (route) => {
      const url = route.request().url();
      if (/\/remise$/.test(url)) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"ok":false}' });
      const id = decodeURIComponent(url.split('/').pop()!);
      if (id === COMMANDE_KEPT.orderId) await lu;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ orderId: id, state: 'confirmed', amountPaidAtCheckout: 13_000, amountDueAtDelivery: 0, doorLeg: 'none' }) });
    });
  });
  // The panier is known paid: its band stands at once; she opens it.
  await page.locator('[data-role="mes-articles"]').click();
  await expect(page.locator('[data-screen="MES-ARTICLES"]')).toBeVisible();
  // Only now does the other order's « paid » land.
  lacher();
  await expect.poll(() => commandesDuTel(page)).toContain('"payee":true');
  await page.waitForTimeout(300);
  await expect(page.locator('[data-role="ma-commande"]')).toHaveCount(0);
  await expect(page.locator('[data-screen="MES-ARTICLES"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

/* ═══ COMMANDES-GARDEES-1 (AUDIT-4 A-02) — an order AND a paid panier on one phone ═══
 * Kept by an earlier build (its one-slot records), both paid: ONE band, « Mes
 * commandes · 2 », whose list opens each its own way — the order its
 * tracking, the panier its articles. Written RED first: the phone used to
 * show two bands, one per record, and only ever the newest of each. */
test('COMMANDES-GARDEES-1 — an order and a paid panier: one band « Mes commandes · 2 », each opening its own road', async ({ page }) => {
  const livre = new Livre();
  await page.addInitScript(({ c, p }) => {
    if (sessionStorage.getItem('gardees-seme') === null) {
      localStorage.setItem('sp-commande:v1', JSON.stringify(c));
      localStorage.setItem('sp-panier-paye:v1', JSON.stringify(p));
      sessionStorage.setItem('gardees-seme', '1');
    }
  }, { c: COMMANDE_KEPT, p: PANIER_KEPT });
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await lectures(page, { [COMMANDE_KEPT.orderId]: 'confirmed', 'ord-q-p1-A': 'confirmed', 'ord-q-p2-A': 'confirmed' });
  });
  const bandeListe = page.locator('[data-role="mes-commandes"]');
  await expect(bandeListe).toContainText('Mes commandes');
  await expect(bandeListe).toContainText('2');
  await expect(page.locator('[data-role="ma-commande"]')).toHaveCount(0);
  await expect(page.locator('[data-role="mes-articles"]')).toHaveCount(0);
  // Both records now live in the lists; the old slots are folded in.
  await expect.poll(() => garde(page, 'sp-commandes:v1')).toContain('"payee":true');
  await expect.poll(() => garde(page, 'sp-paniers-payes:v1')).toContain('"payee":true');
  expect(await garde(page, 'sp-commande:v1')).toBeNull();
  expect(await garde(page, 'sp-panier-paye:v1')).toBeNull();

  await bandeListe.click();
  await expect(page.locator('[data-screen="MES-COMMANDES"]')).toBeVisible();
  await expect(page.locator('[data-role="commande-gardee"]')).toHaveCount(1);
  await expect(page.locator('[data-role="panier-garde"]')).toContainText('2 articles payés ensemble');
  expect(await page.content()).not.toContain('REF-BANDE-PAYEE');
  expect(await page.content()).not.toContain('REF-P1');
  await page.locator('[data-action="ouvrir-panier"]').click();
  await expect(page.locator('[data-screen="MES-ARTICLES"]')).toBeVisible();

  await page.goto('/?/v/aicha-4821');
  await page.locator('[data-role="mes-commandes"]').click();
  await page.locator('[data-action="ouvrir-commande"]').click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  await expect(page.locator('[data-screen="C7"] .cl-cmd')).toHaveText('Réf. A7F877');
  expect(erreurs).toEqual([]);
});

// COMMANDES-GARDEES-1 (verifier BLOCKER) — the account step kept its own list
// of order bands and did not know « Mes commandes »: crossing the doors, or
// opening « Mon compte », took the band away. Written RED first.
test('COMMANDES-GARDEES-1 — « Mes commandes » survives the doors and « Mon compte », and stays above « Mon compte »', async ({ page }) => {
  const livre = new Livre();
  await page.addInitScript((c) => {
    if (sessionStorage.getItem('deux-semees') !== null) return;
    localStorage.setItem('sp-commandes:v1', JSON.stringify([
      { ...c, payee: true },
      { orderId: 'ord-quote-deuxieme', buyerRef: 'REF-DEUX', at: '2026-09-23T08:00:00.000Z', payee: true },
    ]));
    sessionStorage.setItem('deux-semees', '1');
  }, COMMANDE_KEPT);
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await lectures(page, {});
  });
  const liste = page.locator('[data-role="mes-commandes"]');
  // PIN EVOLVED (REDESIGN-R4 B03): « Mon compte » is a chip in the boutique's row now, so a shell child HOLDING it counts as its place.
  const ordre = () => page.evaluate(() => Array.from(document.querySelector('#app')?.children ?? []).map((e) => (e.querySelector('[data-role="mon-compte"]') !== null ? 'mon-compte' : e.getAttribute('data-role') ?? e.tagName)));
  await expect(page.locator('[data-screen="compte-porte"]')).toBeVisible();
  await expect(liste).toContainText('2');
  // Past the doors: the band is still there, and above « Mon compte ».
  await action(page, 'compte-invitee').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await expect(liste).toContainText('2');
  let roles = await ordre();
  expect(roles.indexOf('mes-commandes')).toBeGreaterThanOrEqual(0);
  expect(roles.indexOf('mes-commandes')).toBeLessThan(roles.indexOf('mon-compte'));
  // PIN EVOLVED (REDESIGN-R4 B17): « Mon compte » opens the invitation now, and its « Retour » brings her back: still there.
  await bande(page).click();
  await expect(page.locator('[data-screen="compte-invitation"]')).toBeVisible();
  await expect(liste).toContainText('2');
  await action(page, 'compte-boutique').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  roles = await ordre();
  expect(roles.indexOf('mes-commandes')).toBeGreaterThanOrEqual(0);
  expect(roles.indexOf('mes-commandes')).toBeLessThan(roles.indexOf('mon-compte'));
  expect(erreurs).toEqual([]);
});

// COMMANDES-DU-COMPTE-1 (the founder's choice, 2026-12-16) — on a shared phone, signing
// out takes the orders she made signed in off it: the band stops offering
// them at once, the phone forgets their tracking and door; a guest's stays.
test('signing out takes her signed-in orders off this phone at once — band, tracking and door — and a guest order stays, and so does one her account does not hold yet', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  await page.addInitScript((c) => {
    if (sessionStorage.getItem('b-semees') !== null) return;
    localStorage.setItem('sp-commandes:v1', JSON.stringify([
      { orderId: 'ord-quote-du-compte', buyerRef: 'REF-COMPTE', at: '2026-12-16T08:00:00.000Z', payee: true },
      { orderId: 'ord-quote-pas-encore', buyerRef: 'REF-ATTENTE', at: '2026-12-16T09:00:00.000Z' },
      { ...c, payee: true },
    ]));
    localStorage.setItem('sp-portes:v1', JSON.stringify([{ orderId: 'ord-quote-du-compte', titulaire: 'TIT-COMPTE' }]));
    localStorage.setItem('sp-commandes-compte:v1', JSON.stringify(['ord-quote-pas-encore', 'ord-quote-du-compte']));
    // Made signed in, its payment's word not come yet: not in her account yet.
    localStorage.setItem('sp-liens-dus:v1', JSON.stringify([{ orderId: 'ord-quote-pas-encore', buyerRef: 'REF-ATTENTE', session: 'SPC-AWAA-AWAA-AWAA-AWAA' }]));
    sessionStorage.setItem('b-semees', '1');
  }, COMMANDE_KEPT);
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await lectures(page, {});
  });
  // The band offers only orders known paid (BANDE-PAYEE): the one still
  // waiting for its payment's word is not on it, before or after.
  await expect(page.locator('[data-role="mes-commandes"]')).toContainText('2');
  await bande(page).click();
  await seDeconnecter(page);
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  // Her account's order left the band at once; the guest's order is its one line.
  await expect(page.locator('[data-role="ma-commande"]')).toBeVisible();
  await expect(page.locator('[data-role="mes-commandes"]')).toHaveCount(0);
  const garde = await page.evaluate(() => ({
    commandes: localStorage.getItem('sp-commandes:v1') ?? '',
    portes: localStorage.getItem('sp-portes:v1'),
    marques: localStorage.getItem('sp-commandes-compte:v1'),
  }));
  expect(garde.commandes).not.toContain('ord-quote-du-compte');
  expect(garde.commandes).toContain(COMMANDE_KEPT.orderId);
  expect(garde.commandes, 'not in her account yet: it stays, or it would be nowhere').toContain('ord-quote-pas-encore');
  expect(garde.portes).toBeNull();
  expect(garde.marques).toBeNull();
  expect(erreurs).toEqual([]);
});

// COMMANDES-GARDEES-1 (verifier NOTE 1) — the panier's « paid » is written on
// the record as it is NOW: an article another tab finished while this page's
// read was out stays finished.
test('COMMANDES-GARDEES-1 — a panier article finished in another tab stays finished when this page learns « paid »', async ({ page }) => {
  const livre = new Livre();
  await page.addInitScript((p) => {
    if (sessionStorage.getItem('panier-seme') !== null) return;
    localStorage.setItem('sp-paniers-payes:v1', JSON.stringify([p]));
    sessionStorage.setItem('panier-seme', '1');
  }, PANIER_KEPT);
  let lacher: () => void = () => undefined;
  const lu = new Promise<void>((ok) => { lacher = ok; });
  let arrive = false;
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/checkout/order/**', async (route) => {
      const url = route.request().url();
      if (/\/remise$/.test(url)) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"ok":false}' });
      arrive = true;
      await lu;
      const id = decodeURIComponent(url.split('/').pop()!);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ orderId: id, state: 'confirmed', amountPaidAtCheckout: 13_000, amountDueAtDelivery: 0, doorLeg: 'none' }) });
    });
  });
  await expect.poll(() => arrive).toBe(true);
  // Another tab finishes the first article while this page's read is out.
  await page.evaluate((p) => localStorage.setItem('sp-paniers-payes:v1', JSON.stringify([{ ...p, articles: p.articles.slice(1) }])), PANIER_KEPT);
  lacher();
  await expect.poll(() => paniersDuTel(page)).toContain('"payee":true');
  const garde = await paniersDuTel(page);
  expect(garde).not.toContain('ord-q-p1-A');
  expect(garde).toContain('ord-q-p2-A');
  expect(erreurs).toEqual([]);
});

/* ═══ MON-COMPTE-PLUS — her panier and her coups de cœur in « Mon compte » ═══
 *
 * Founder, 2026-09-25: « in their mon compte … see the products they added to
 * their cart from different resellers, and … products they liked » — « by
 * boutique, no prices », « in her account » (canon 3.24.0). Walked on the real
 * port: two boutiques, each read by its own slug as the page reads it. */

const BOUTIQUE_AICHA = {
  ...BOUTIQUE,
  curatedItems: ['p1', 'p2'],
  products: [...BOUTIQUE.products, { pid: 'p2', name: 'Pagne wax hollandais', priceFcfa: 8_500, inStock: true, assetRefs: [] }],
};
const BOUTIQUE_MARIAM = {
  id: 'sf-e2e-compte-2', slug: 'mariam-1203', resellerId: 'rs-e2e-compte-2', name: 'Mariam Style', zone: 'Bobo-Dioulasso',
  discoverable: true, createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
  curatedItems: ['m1'], products: [{ pid: 'm1', name: 'Sac en raphia', priceFcfa: 15_000, inStock: true, assetRefs: [] }],
};
const deuxBoutiques = async (page: Page): Promise<void> => {
  await page.route('**/api/s/**', (route) => {
    const slug = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '');
    const b = slug === 'mariam-1203' ? BOUTIQUE_MARIAM : slug === 'aicha-4821' ? BOUTIQUE_AICHA : undefined;
    return b === undefined
      ? route.fulfill({ status: 404, contentType: 'application/json', body: '{"ok":false,"reason":"not_found"}' })
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
  });
};
const art = (slug: string, pid: string): Article => ({ slug, pid, at: '2026-09-25T08:00:00.000Z' });
const coeur = (page: Page, pid: string) => page.locator(`.vt-root [data-action="favori"][data-pid="${pid}"]`).first();
const auPanier = (page: Page, pid: string) => page.locator(`.vt-root [data-action="panier"][data-pid="${pid}"]`).first();

test('MON-COMPTE-PLUS — « Mon compte » shows her panier and her coups de cœur by boutique, never a price, and « Voir chez … » opens that boutique', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  livre.articles.set('70123456', { panier: [art('mariam-1203', 'm1'), art('aicha-4821', 'p1')], favoris: [art('aicha-4821', 'p2')] });
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', () => deuxBoutiques(page));
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  // PIN EVOLVED (REDESIGN-R4 B03): the boutique's « Mon compte » chip shows her initial in its round; her first name is said to a screen reader.
  await expect(bande(page).locator('.vt-action-pastille')).toHaveText('A');
  await expect(bande(page).locator('.vt-action-mot')).toHaveText('Mon compte');
  await expect(bande(page).locator('.vt-sr')).toHaveText(', Awa');
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B23/B24): each list is its own page, opened from the hub.
  await vers(page, 'paniers');
  const panier = page.locator('[data-role="compte-panier"]');
  await expect(panier.locator('article.compte-boutique')).toHaveCount(2);
  await expect(panier.locator('[data-boutique="mariam-1203"]')).toContainText('Mariam Style');
  await expect(panier.locator('[data-boutique="mariam-1203"]')).toContainText('Sac en raphia');
  await expect(panier.locator('[data-boutique="aicha-4821"]')).toContainText('Bazin riche brodé');
  await expect(panier.locator('[data-boutique="aicha-4821"]'), 'only what SHE kept').not.toContainText('Pagne');
  // VERIFIEE-MERITEE-1 — neither boutique has a delivered sale here: her city, never the mention.
  await expect(panier.locator('[data-boutique="mariam-1203"] .compte-boutique-lieu')).toHaveText('Bobo-Dioulasso');
  await expect(panier).not.toContainText('Vendeuse vérifiée');
  // Never a price — not in the lists, not anywhere on « Mon compte ».
  const sansPrix = /FCFA|12\s?000|15\s?000|8\s?500/;
  expect(await page.locator('[data-screen="compte-paniers"]').innerText()).not.toMatch(sansPrix);
  await revenir(page);
  expect(await hub(page).innerText()).not.toMatch(sansPrix);
  await vers(page, 'coups-de-coeur');
  const favoris = page.locator('[data-role="compte-favoris"]');
  await expect(favoris.locator('article.compte-boutique')).toHaveCount(1);
  await expect(favoris).toContainText('Pagne wax hollandais');
  expect(await page.locator('[data-screen="compte-coups-de-coeur"]').innerText()).not.toMatch(sansPrix);
  await revenir(page);
  await vers(page, 'paniers');
  // The way in is that boutique alone — the same address her boutique's own
  // link carries. This preview server has no Pages fallback for a deep path, so
  // the host's (proven on the emulator by deploy-base.spec) is stood in for.
  const voir = panier.locator('[data-boutique="mariam-1203"] [data-role="compte-voir-chez"]');
  await expect(voir).toHaveAttribute('href', '/v/mariam-1203');
  await expect(voir).toContainText('Voir chez Mariam Style');
  await page.route('**/v/mariam-1203', (route) => route.fulfill({ status: 302, headers: { location: '/?/v/mariam-1203' } }));
  await voir.click();
  await expect(boutique(page)).toContainText('Mariam Style');
  await expect(bande(page)).toContainText('Awa');
  expect(erreurs).toEqual([]);
});

test('MON-COMPTE-PLUS — signed in, a heart or a panier tap in a boutique is kept in her account, as a boutique and a product only; untapped, it leaves', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', () => deuxBoutiques(page));
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await coeur(page, 'p1').click();
  await auPanier(page, 'p2').click();
  await expect.poll(() => livre.articles.get('70123456')).toEqual({ panier: [art('aicha-4821', 'p2')], favoris: [art('aicha-4821', 'p1')] });
  const envois = livre.appels.filter((c) => c.chemin === 'articles');
  expect(envois.length).toBeGreaterThan(0);
  for (const c of envois) expect(JSON.stringify(c.corps), 'a price or a name travelled').not.toMatch(/prix|price|12000|8500|Bazin|Pagne/i);
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B23/B24): each list on its own page.
  await vers(page, 'coups-de-coeur');
  await expect(page.locator('[data-role="compte-favoris"]')).toContainText('Bazin riche brodé');
  await revenir(page);
  await vers(page, 'paniers');
  await expect(page.locator('[data-role="compte-panier"]')).toContainText('Pagne wax hollandais');
  await revenir(page);
  // Back in her boutique, she changes her mind on the heart.
  await action(page, 'compte-boutique').click();
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await coeur(page, 'p1').click();
  await expect.poll(() => livre.articles.get('70123456')?.favoris).toEqual([]);
  await bande(page).click();
  await vers(page, 'coups-de-coeur');
  await expect(page.locator('[data-role="compte-favoris-vide"]')).toBeVisible();
  await revenir(page);
  await vers(page, 'paniers');
  await expect(page.locator('[data-role="compte-panier"]')).toContainText('Pagne wax hollandais');
  expect(erreurs).toEqual([]);
});

test('MON-COMPTE-SEULE — a guest\'s taps reach nobody, and signing in joins none of them: her account holds only what she keeps while signed in (founder ruling)', async ({ page }) => {
  const livre = new Livre();
  livre.comptes.set('70123456', { firstName: 'Awa', lastName: 'Ouédraogo', phone: '70 12 34 56', password: 'grain-de-nere' });
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', () => deuxBoutiques(page));
  await action(page, 'compte-invitee').click();
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await auPanier(page, 'p1').click();
  await coeur(page, 'p2').click();
  await page.waitForTimeout(400);
  expect(livre.appels.filter((c) => c.chemin === 'articles'), 'a guest\'s taps went to an account').toEqual([]);
  // PIN EVOLVED (REDESIGN-R4 B03/B17): the guest's chip reads « Mon compte », as the pack's row does, and opens the invitation.
  await invitee(page);
  await bande(page).click();
  await action(page, 'compte-vers-connexion').click();
  await champ(page, 'phone').pressSequentially('70123456');
  await champ(page, 'password').fill('grain-de-nere');
  await action(page, 'compte-connecter').click();
  await expect(bande(page).locator('.vt-sr')).toHaveText(', Awa');
  await page.waitForTimeout(600);
  expect(livre.appels.filter((c) => c.chemin === 'articles' && Array.isArray(c.corps['operations'])), 'what the phone kept as a guest joined her account').toEqual([]);
  // Now signed in, what she keeps IS hers: the other article, kept now, reaches her account alone.
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await auPanier(page, 'p2').click();
  await expect.poll(() => livre.articles.get('70123456')).toEqual({ panier: [art('aicha-4821', 'p2')], favoris: [] });
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B23/B24): each list on its own page.
  await vers(page, 'paniers');
  await expect(page.locator('[data-role="compte-panier"]')).toContainText('Pagne wax hollandais');
  await expect(page.locator('[data-role="compte-panier"]')).not.toContainText('Bazin');
  await revenir(page);
  await vers(page, 'coups-de-coeur');
  await expect(page.locator('[data-role="compte-favoris-vide"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('MON-COMPTE-PLUS — a heart tapped with no network stays owed on her phone and reaches her account on her next visit', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', () => deuxBoutiques(page));
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  const coupe = (route: Route) => route.abort('internetdisconnected');
  await page.route('**/api/buyer/articles', coupe);
  await coeur(page, 'p1').click();
  await expect.poll(async () => (await garde(page, 'sp-articles-dus:v1')) ?? '').toContain('"pid":"p1"');
  expect(livre.articles.get('70123456')).toBeUndefined();
  await page.unroute('**/api/buyer/articles', coupe);
  // Her next visit (a /v/ reload has no fallback on this preview server).
  await page.goto('/?/v/aicha-4821');
  await expect.poll(() => livre.articles.get('70123456')?.favoris).toEqual([art('aicha-4821', 'p1')]);
  await expect.poll(async () => (await garde(page, 'sp-articles-dus:v1')) ?? '').toBe('');
  expect(erreurs).toEqual([]);
});

test('MON-COMPTE-PLUS — her lists, read by themselves, fail with a way out: « Réessayer » reads them again', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  let lectures = 0;
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await deuxBoutiques(page);
    await page.route('**/api/buyer/articles', (route) => {
      lectures += 1;
      return lectures === 1
        ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"reason":"indisponible"}' })
        : livre.servir(route);
    });
  });
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B21/B23/B24): the hub reads no list; each list page reads its own, and a failed one keeps its way back.
  await expect(bonjour(page)).toHaveText('Bonjour, Awa');
  await vers(page, 'paniers');
  await expect(page.locator('[data-role="compte-panier-echec"]')).toBeVisible();
  await action(page, 'compte-articles-relire').first().click();
  await expect(page.locator('[data-role="compte-panier-vide"]')).toBeVisible();
  expect(lectures).toBe(2);
  await revenir(page);
  await vers(page, 'coups-de-coeur');
  await expect(page.locator('[data-role="compte-favoris-vide"]')).toBeVisible();
  expect(lectures).toBe(3);
  expect(erreurs).toEqual([]);
});

test('MON-COMPTE-PLUS — a shared phone: what Awa kept while signed in never joins the account signed in after her (verifier BLOCKER)', async ({ page }) => {
  const livre = new Livre();
  livre.comptes.set('70123456', { firstName: 'Awa', lastName: 'Ouédraogo', phone: '70 12 34 56', password: 'grain-de-nere' });
  livre.comptes.set('76543210', { firstName: 'Mariam', lastName: 'Kaboré', phone: '76 54 32 10', password: 'karite-du-soir' });
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', () => deuxBoutiques(page));
  // Awa, on Mariam's phone: signs in, keeps one article, likes another, signs out.
  await action(page, 'compte-vers-connexion').click();
  await champ(page, 'phone').pressSequentially('70123456');
  await champ(page, 'password').fill('grain-de-nere');
  await action(page, 'compte-connecter').click();
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await auPanier(page, 'p1').click();
  await coeur(page, 'p2').click();
  await expect.poll(() => livre.articles.get('70123456')).toEqual({ panier: [art('aicha-4821', 'p1')], favoris: [art('aicha-4821', 'p2')] });
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B28): « Me déconnecter » asks first.
  await seDeconnecter(page);
  await invitee(page);
  // Mariam signs in on her own phone.
  await bande(page).click();
  await action(page, 'compte-vers-connexion').click();
  await champ(page, 'phone').pressSequentially('76543210');
  await champ(page, 'password').fill('karite-du-soir');
  await action(page, 'compte-connecter').click();
  await expect(bande(page).locator('.vt-sr')).toHaveText(', Mariam');
  await page.waitForTimeout(600);
  expect(livre.articles.get('76543210')?.panier ?? [], 'Awa\'s panier joined Mariam\'s account').toEqual([]);
  expect(livre.articles.get('76543210')?.favoris ?? [], 'Awa\'s heart joined Mariam\'s account').toEqual([]);
  // Awa's account still holds what she kept.
  expect(livre.articles.get('70123456')).toEqual({ panier: [art('aicha-4821', 'p1')], favoris: [art('aicha-4821', 'p2')] });
  expect(erreurs).toEqual([]);
});

/* ═══ PHOTOS-LEGERES-1 (AUDIT-4 B-02) — her portrait, downloaded small, at the
 * doors and on « Mon compte » ═══ (the boutique's own headers: vitrine-vraie). */
const PORTRAIT_PETITE = 'https://media.invalid/media/storefronts/sf-e2e-compte-2/avatar/a.jpeg';
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const photosDemandees = async (page: Page): Promise<string[]> => {
  const demandes: string[] = [];
  await page.route('https://media.invalid/**', (route) => {
    demandes.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1PX });
  });
  return demandes;
};

test('PHOTOS-LEGERES — the doors ask her portrait small, never the full photo', async ({ page }) => {
  const livre = new Livre();
  const demandes = await photosDemandees(page);
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/api/s/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...BOUTIQUE, avatar: { mode: 'photo', url: PORTRAIT_PETITE } }) }));
  });
  await expect(page.locator('[data-role="porte-avatar"] img')).toHaveCount(1);
  await expect.poll(() => demandes.length, 'her portrait was never asked for').toBeGreaterThan(0);
  expect(demandes.filter((u) => u !== `${PORTRAIT_PETITE}?v=petite`)).toEqual([]);
  expect(erreurs).toEqual([]);
});

test('PHOTOS-LEGERES — « Mon compte » asks each boutique portrait small, never the full photo', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  livre.articles.set('70123456', { panier: [art('mariam-1203', 'm1')], favoris: [] });
  const demandes = await photosDemandees(page);
  const erreurs = await ouvrir(page, livre, '/?/v/aicha-4821', async () => {
    await page.route('**/api/s/**', (route) => {
      const slug = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '');
      const b = slug === 'mariam-1203' ? { ...BOUTIQUE_MARIAM, avatar: { mode: 'photo', url: PORTRAIT_PETITE } } : BOUTIQUE_AICHA;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    });
  });
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await bande(page).click();
  // PIN EVOLVED (REDESIGN-R4 B23): the panier is its own page.
  await vers(page, 'paniers');
  await expect(page.locator('[data-role="compte-panier"] [data-boutique="mariam-1203"] .compte-boutique-avatar img')).toHaveCount(1);
  await expect.poll(() => demandes.length, 'her portrait was never asked for').toBeGreaterThan(0);
  expect(demandes.filter((u) => u !== `${PORTRAIT_PETITE}?v=petite`)).toEqual([]);
  expect(erreurs).toEqual([]);
});

/* ═══ REDESIGN-R4 phase 7b — her account as the pack draws it (B17–B28) ═══
 * B17 the invitation a guest's « Mon compte » opens · B21 the hub, each list
 * and form one step away · B26 the new password typed twice · B27 deleting,
 * what goes and what stays · B28 « Me déconnecter » asks first. The phone's
 * Back and the page's « Retour » are one road. Nothing here claims appearance. */

test('B17 — a guest\'s « Mon compte » opens the invitation: three reasons, « Créer mon compte » first; its doors lead on, their Retour comes back to it, and the phone\'s Back takes her home', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-invitee').click();
  await invitee(page);
  await bande(page).click();
  const invitation = page.locator('[data-screen="compte-invitation"]');
  await expect(invitation).toBeVisible();
  await expect(invitation.locator('[data-role="compte-invitation-raisons"] li')).toHaveCount(3);
  await expect(invitation).toContainText('Compte facultatif');
  await expect(invitation).toContainText('Vous pouvez toujours acheter sans compte.');
  await expect(invitation.locator('.primary-action')).toHaveCount(1);
  await expect(invitation.locator('.primary-action')).toHaveAttribute('data-action', 'compte-vers-inscription');
  // Each door leads on; its « Retour » comes back to the invitation, not to the first-visit doors.
  for (const [porte, ecran] of [['compte-vers-inscription', 'compte-inscription'], ['compte-vers-connexion', 'compte-connexion']] as const) {
    await action(page, porte).click();
    await expect(page.locator(`[data-screen="${ecran}"]`)).toBeVisible();
    await action(page, 'compte-vers-invitation').click();
    await expect(invitation).toBeVisible();
  }
  // The phone's Back: her boutique, and no account step left behind her.
  await page.goBack();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await expect(invitation).toHaveCount(0);
  expect(await page.evaluate(() => (history.state as { compteVue?: boolean } | null)?.compteVue ?? false)).toBe(false);
  expect(livre.appels, 'a guest looking sends nothing').toEqual([]);
  expect(erreurs).toEqual([]);
});

test('B18 — from the invitation, « Continuer sans compte » under the sign-up form takes her back to her boutique as a guest, the account\'s step taken with her', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  await action(page, 'compte-invitee').click();
  await bande(page).click();
  await action(page, 'compte-vers-inscription').click();
  await expect(page.locator('[data-screen="compte-inscription"]')).toBeVisible();
  await action(page, 'compte-invitee').click();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await invitee(page);
  await expect(page.locator('[data-screen="compte-inscription"]')).toHaveCount(0);
  expect(await page.evaluate(() => (history.state as { compteVue?: boolean } | null)?.compteVue ?? false)).toBe(false);
  expect(livre.appels).toEqual([]);
  expect(erreurs).toEqual([]);
});

test('B21 — signed in, the hub: one primary act, her pages one step each; the phone\'s Back and « Retour » are one road back to the row she came from; Back again takes her home', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const erreurs = await ouvrir(page, livre);
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await bande(page).click();
  await expect(bonjour(page)).toHaveText('Bonjour, Awa');
  await expect(hub(page).locator('.primary-action')).toHaveCount(1);
  await expect(hub(page).locator('.primary-action')).toHaveAttribute('data-action', 'compte-vers-commandes');
  for (const ecran of ['commandes', 'paniers', 'coups-de-coeur', 'modifier', 'mot-de-passe', 'supprimer'] as const) {
    await vers(page, ecran);
    await page.goBack();
    await expect(hub(page)).toBeVisible();
    await expect(page.locator(`[data-screen="compte-${ecran}"]`)).toHaveCount(0);
    await expect(action(page, `compte-vers-${ecran}`), `back on the row of « ${ecran} »`).toBeFocused();
  }
  // Forward again: the page she left comes back over the hub.
  await page.goForward();
  await expect(page.locator('[data-screen="compte-supprimer"]')).toBeVisible();
  await page.goBack();
  await expect(hub(page)).toBeVisible();
  // « Retour » on a page takes its step back too: the next Back leaves her account.
  await vers(page, 'paniers');
  await revenir(page);
  await expect(action(page, 'compte-vers-paniers')).toBeFocused();
  await page.goBack();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await expect(hub(page)).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('B28 — « Me déconnecter » asks first: Échap, « Annuler », a tap beside it and the phone\'s Back each put the question away with nothing sent; the keyboard stays in it; its own button signs her out', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const erreurs = await ouvrir(page, livre);
  await bande(page).click();
  await expect(bonjour(page)).toHaveText('Bonjour, Awa');
  const feuille = page.locator('[data-role="compte-feuille"]');
  const question = feuille.locator('[role="dialog"]');
  const demander = async (): Promise<void> => {
    await action(page, 'compte-vers-deconnexion').click();
    await expect(question).toBeVisible();
    await expect(page.locator('#compte-feuille-titre')).toBeFocused();
  };
  await demander();
  await expect(question).toHaveAttribute('aria-modal', 'true');
  await expect(question).toContainText('Me déconnecter ?');
  // PIN EVOLVED (COMMANDES-DU-COMPTE-1, the founder's choice): what leaves the phone and what stays.
  await expect(question).toContainText('Les commandes passées avec votre compte quittent ce téléphone.');
  await expect(question).toContainText('Une commande dont le paiement n’est pas encore confirmé reste ici.');
  await expect(question).toContainText('Le panier, les coups de cœur et les commandes passées sans compte restent sur ce téléphone.');
  await expect(question.locator('.primary-action')).toHaveAttribute('data-action', 'compte-deconnecter');
  for (const touche of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(touche);
    expect(await page.evaluate(() => document.activeElement?.closest('[data-role="compte-feuille"]') !== null), touche).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(feuille).toHaveCount(0);
  await expect(action(page, 'compte-vers-deconnexion')).toBeFocused();
  await demander();
  await question.locator('[data-action="compte-revenir"]').click();
  await expect(feuille).toHaveCount(0);
  await demander();
  await feuille.click({ position: { x: 8, y: 8 } });
  await expect(feuille).toHaveCount(0);
  await demander();
  await page.goBack();
  await expect(feuille).toHaveCount(0);
  await expect(hub(page)).toBeVisible();
  // Forward again: the question is back, and Back puts it away once more.
  await page.goForward();
  await expect(question).toBeVisible();
  await page.goBack();
  await expect(feuille).toHaveCount(0);
  await expect(hub(page)).toBeVisible();
  expect(livre.appels.filter((a) => a.chemin === 'logout'), 'nothing sent while she was asked').toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1'))).not.toBeNull();
  // The question's own button: signed out, home, a guest; the door called once.
  await seDeconnecter(page);
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  await invitee(page);
  // Review blocker: the open question held the page still; signed out, her
  // boutique must not keep that hold (a DOM fact, not a look).
  expect(await page.evaluate(() => document.body.classList.contains('compte-feuille-ouverte')), 'the page is held still after signing out').toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1'))).toBeNull();
  await expect.poll(() => livre.appels.filter((a) => a.chemin === 'logout').length).toBe(1);
  expect(erreurs).toEqual([]);
});

test('B26 — the new password typed twice: two spellings are refused on the phone and nothing is sent; the same twice is saved, she is back on the hub with the note, and Back leaves her account', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const erreurs = await ouvrir(page, livre);
  await bande(page).click();
  await vers(page, 'mot-de-passe');
  await champ(page, 'currentPassword').fill('grain-de-nere');
  await champ(page, 'newPassword').fill('nouveau-mot-long');
  await champ(page, 'confirmPassword').fill('nouveau-mot-lonc');
  await action(page, 'compte-changer-mdp').click();
  await expect(page.locator('[data-refus="confirmPassword"]')).toContainText('Écrivez deux fois le même nouveau mot de passe.');
  expect(livre.appels.filter((a) => a.chemin === 'profile' && 'newPassword' in a.corps), 'two spellings never leave the phone').toEqual([]);
  await expect(champ(page, 'newPassword')).toHaveValue('nouveau-mot-long');
  await champ(page, 'confirmPassword').fill('nouveau-mot-long');
  // Review minor: saved, the button stays busy until her page's step is taken
  // back — a second tap in between sends nothing. The phone's Back (a browser
  // API, not app code) is slowed here so the gap can be tapped into.
  await page.evaluate(() => { const b = history.back.bind(history); history.back = () => { setTimeout(b, 1500); }; });
  const sauve = page.waitForResponse((r) => r.url().endsWith('/api/buyer/profile') && r.request().method() === 'POST');
  await action(page, 'compte-changer-mdp').click();
  await sauve;
  await page.waitForTimeout(300);
  await action(page, 'compte-changer-mdp').click({ force: true, timeout: 1000 }).catch(() => undefined);
  await expect(hub(page).locator('[data-role="compte-note"]')).toContainText('Mot de passe changé');
  await expect(action(page, 'compte-vers-mot-de-passe'), 'back on the row she came from').toBeFocused();
  expect(livre.comptes.get('70123456')!.password).toBe('nouveau-mot-long');
  expect(livre.appels.filter((a) => a.chemin === 'profile' && 'newPassword' in a.corps).map((a) => a.corps), 'the second spelling stays on the phone')
    .toEqual([{ currentPassword: 'grain-de-nere', newPassword: 'nouveau-mot-long' }]);
  await page.goBack();
  await expect(boutique(page)).toContainText('Chez Aïcha Mode');
  expect(erreurs).toEqual([]);
});

test('B27 — deleting is its own page: what goes and what stays are listed; « Annuler » brings her back to its row with nothing sent', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const erreurs = await ouvrir(page, livre);
  await bande(page).click();
  await vers(page, 'supprimer');
  const ecran = page.locator('[data-screen="compte-supprimer"]');
  await expect(ecran).toContainText('Supprimer mon compte ?');
  await expect(ecran.locator('[data-role="compte-supprimer-part"] li')).toHaveCount(3);
  await expect(ecran.locator('[data-role="compte-supprimer-reste"]')).toContainText('Vos commandes restent chez Shop+');
  await ecran.locator('.secondary-action[data-action="compte-revenir"]').click();
  await expect(hub(page)).toBeVisible();
  await expect(action(page, 'compte-vers-supprimer')).toBeFocused();
  expect(livre.appels.filter((a) => a.chemin === 'delete')).toEqual([]);
  expect(livre.comptes.has('70123456')).toBe(true);
  expect(erreurs).toEqual([]);
});

test('B21 over a product page: her account is a layer; a page inside it is one step: Back returns to the hub, Back again closes the layer; « Retour » the same; the product untouched', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  livre.commandes.set('70123456', [{ orderId: 'ord-quote-1', buyerRef: 'REF-SECRETE-1', at: '2026-09-20T10:00:00.000Z' }]);
  const erreurs = await ouvrir(page, livre, '/?/s/aicha-4821&pid=p1');
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  const adresse = page.url();
  await bande(page).click();
  const calque = page.locator('[data-role="compte-voile"]');
  await expect(calque.locator('.compte-bonjour')).toHaveText('Bonjour, Awa');
  await calque.locator('[data-action="compte-vers-commandes"]').click();
  await expect(calque.locator('[data-screen="compte-commandes"]')).toBeVisible();
  await expect(calque.locator('[data-action="compte-suivre"]')).toHaveCount(1);
  await page.goBack();
  await expect(calque.locator('[data-screen="compte-profil"]')).toBeVisible();
  await expect(calque.locator('[data-action="compte-vers-commandes"]')).toBeFocused();
  await page.goBack();
  await expect(calque).toHaveCount(0);
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  // The same road with the buttons.
  await bande(page).click();
  await calque.locator('[data-action="compte-vers-paniers"]').click();
  await expect(calque.locator('[data-screen="compte-paniers"]')).toBeVisible();
  await calque.locator('[data-action="compte-revenir"]').first().click();
  await expect(calque.locator('[data-screen="compte-profil"]')).toBeVisible();
  await calque.locator('[data-action="compte-boutique"]').click();
  await expect(calque).toHaveCount(0);
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  // Signed out from inside the layer (review blocker): it closes onto the
  // product and leaves nothing holding the page still; the band then says
  // « Se connecter ».
  await bande(page).click();
  await calque.locator('[data-action="compte-vers-deconnexion"]').click();
  await calque.locator('[data-role="compte-feuille"] [data-action="compte-deconnecter"]').click();
  await expect(calque).toHaveCount(0);
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  expect(await page.evaluate(() => document.body.classList.contains('compte-feuille-ouverte')), 'the product page is held still after signing out').toBe(false);
  await expect(bande(page)).toContainText('Se connecter');
  expect(page.url()).toBe(adresse);
  expect(await page.evaluate(() => history.state)).toBeNull();
  expect(erreurs).toEqual([]);
});

test('B25 — her session ended elsewhere while a page is open: saving asks her to sign in again, the page\'s step taken first; Back then leaves her account, never the same sign-in again', async ({ page }) => {
  const livre = new Livre();
  await dejaConnectee(page, livre);
  const erreurs = await ouvrir(page, livre);
  await bande(page).click();
  await expect(bonjour(page)).toHaveText('Bonjour, Awa');
  await vers(page, 'modifier');
  livre.sessions.clear();
  await champ(page, 'firstName').fill('Awa-Marie');
  await action(page, 'compte-enregistrer').click();
  await expect(page.locator('[data-screen="compte-connexion"]')).toBeVisible();
  await expect(page.locator('[data-role="compte-note"]')).toContainText('connectez-vous à nouveau');
  expect(await page.evaluate(() => localStorage.getItem('sp-compte:v1'))).toBeNull();
  await page.goBack();
  await expect(page.locator('[data-screen="compte-connexion"]')).toHaveCount(0);
  await expect(page.locator('[data-screen="compte-porte"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

// R4-SUITE — the ring around a field she is typing in must be seen: a solid
// mark at least 2 px wide, at 3:1 or more against the page (WCAG 1.4.11).
test('a field she types in shows a ring at least 2 px wide, at 3:1 or more against the page', async ({ page }) => {
  const livre = new Livre();
  const erreurs = await ouvrir(page, livre);
  // A first visit: the doors greet her, and « Se connecter » opens its form.
  await action(page, 'compte-vers-connexion').click();
  await page.locator('[data-champ="phone"]').focus();
  const m = await page.evaluate(async () => {
    const champ = document.querySelector('[data-champ="phone"]')!.closest('.compte-saisie') as HTMLElement;
    // The ring grows in with the field's transition: read it once it has settled.
    await Promise.all(champ.getAnimations().map((a) => a.finished));
    const cs = getComputedStyle(champ);
    let fond = 'rgba(0, 0, 0, 0)';
    for (let e: HTMLElement | null = champ.parentElement; e !== null; e = e.parentElement) {
      const c = getComputedStyle(e).backgroundColor;
      if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') { fond = c; break; }
    }
    return { ombre: cs.boxShadow, bord: cs.borderTopColor, fond };
  });
  const rgb = (css: string): [number, number, number] => {
    const x = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(css);
    return x === null ? [255, 255, 255] : [Number(x[1]), Number(x[2]), Number(x[3])];
  };
  const lum = ([r, g, b]: [number, number, number]): number => {
    const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a: [number, number, number], b: [number, number, number]) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const anneau = /(rgba?\([^)]*\))\s+0px\s+0px\s+0px\s+([\d.]+)px/.exec(m.ombre);
  expect(anneau, `no solid ring: ${m.ombre}`).not.toBeNull();
  expect(/rgba\([^)]*,\s*0?\.\d+\)/.test(anneau![1]!), `the ring is see-through: ${anneau![1]}`).toBe(false);
  expect(Number(anneau![2]), 'ring width').toBeGreaterThanOrEqual(2);
  expect(ratio(rgb(anneau![1]!), rgb(m.fond)), `ring ${anneau![1]} on ${m.fond}`).toBeGreaterThanOrEqual(3);
  expect(erreurs).toEqual([]);
});
