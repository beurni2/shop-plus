import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Screen } from './rendu';
import { installAnimationFrame } from './doubles/animation-frame';

/**
 * REDESIGN-R4 phase 5b — her profile, her outbox, and the two questions.
 *
 * R55 the hub's fourth door · R59 « État de synchronisation » · R60
 * « Abandonner cet envoi ? » · R61 « Me déconnecter ? » · R62 the paused
 * door · R56-R58 « Annuler » on each form and the new password typed twice.
 *
 * Only `globalThis.fetch` is faked (a session-aware book below); the App, its
 * ports, its outbox and its stores are the shipped files. Bound: no claim about
 * appearance — order is read from the text the screen holds, nothing more.
 */

const SA = 'SPS-AAAA-AAAA-AAAA-AAAA';
const A = { accountId: 'rs-7777', name: 'Awa', state: 'active' } as const;
const FILE = 'file:///rendu/file-attente.v1.json';
const appareil = () => import('./doubles/expo-file-system');

const offre = (pv: string, name: string) => ({
  productVersionId: pv, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000,
  available: 5, productName: name, assetRefs: [] as string[], category: 'mode',
});

interface Appel { path: string; method: string; auth: string | null; body: Record<string, unknown> | null }

function livre() {
  const etat = {
    ecrituresMortes: false,
    profilMort: false,
    pause: false,
    /** While set, a POST /listings waits here until released. */
    tenir: null as null | Promise<void>,
    /** While set, the session read waits here until released. */
    tenirSession: null as null | Promise<void>,
    /** While set, a profile SAVE (a non-empty patch) waits here until released. */
    tenirProfil: null as null | Promise<void>,
  };
  const shop = {
    id: 'sf-7777', resellerId: 'rs-7777', slug: 'chezawa-7777', discoverable: true, curatedItems: ['pv-bazin'], name: 'Chez Awa', zone: 'Ouagadougou',
    category: 'mode', createdAt: '2026-09-01T08:00:00.000Z', updatedAt: '2026-10-01T08:00:00.000Z', tagline: '', bio: '', cover: { status: 'none' },
    avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  };
  const appels: Appel[] = [];
  wire([]);
  const json = (status: number, j: unknown) => new Response(JSON.stringify(j), { status, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = (async (input: string, init?: RequestInit): Promise<Response> => {
    const u = new URL(input, 'http://shop.test');
    const path = u.pathname;
    const method = init?.method ?? 'GET';
    const h = (init?.headers ?? {}) as Record<string, string>;
    const auth = typeof h['Authorization'] === 'string' ? h['Authorization'] : null;
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    appels.push({ path, method, auth, body });
    const qui = auth === `Bearer ${SA}` ? { ...A, state: etat.pause ? 'paused' : 'active' } : null;
    if (path === '/supply-projections') {
      return json(200, { offers: [offre('pv-bazin', 'Bazin riche'), offre('pv-sac', 'Sac en cuir'), offre('pv-pagne', 'Pagne tissé')], diagnostic: { status: 'ok', refusals: [] } });
    }
    if (path === '/reseller/session' && etat.tenirSession !== null) await etat.tenirSession;
    if (path === '/reseller/session') return qui === null ? json(401, { ok: false }) : json(200, { ok: true, ...qui });
    if (path === '/reseller/profile') {
      if (etat.tenirProfil !== null && body !== null && Object.keys(body).length > 0) await etat.tenirProfil;
      if (etat.profilMort) return json(503, { ok: false, reason: 'accounts_unavailable' });
      return qui === null ? json(401, { ok: false }) : json(200, { ok: true, ...qui, email: 'awa@example.bf', phone: '70 11 22 33' });
    }
    if (path === '/reseller/logout') return json(200, { ok: true });
    if (path === '/reseller/ventes') return qui === null ? json(401, {}) : json(200, { ok: true, incomplet: false, ventes: [] });
    if (qui === null) return json(401, { error: 'unauthorized' });
    if (path === '/storefronts' && method === 'GET') return json(200, [{ id: shop.id, slug: shop.slug, name: shop.name, discoverable: true, resellerId: shop.resellerId }]);
    if (path === '/storefronts/sf-7777' && method === 'GET') return json(200, shop);
    if (/^\/listings\/by-pid\//.test(path)) return json(404, { error: 'not_found' });
    if (method === 'POST' && etat.ecrituresMortes) throw new TypeError('Network request failed');
    if (path === '/listings' && method === 'POST') {
      if (etat.tenir !== null) await etat.tenir;
      const pid = String(body?.['productVersionId']);
      if (!shop.curatedItems.includes(pid)) shop.curatedItems.push(pid);
      return json(200, { status: 'published' });
    }
    if (path === '/storefronts/sf-7777/items/remove' && method === 'POST') {
      shop.curatedItems = shop.curatedItems.filter((x) => x !== body?.['pid']);
      return json(200, { status: 'removed', storefront: shop });
    }
    return json(404, { error: 'no_route', path });
  }) as typeof fetch;
  return { etat, shop, appels };
}

type Entree = Record<string, unknown>;
const ajout = (pid: string, nom: string, en: Partial<Entree> = {}): Entree => ({
  name: 'listing.publish', pid, payload: { markup: 2500, nom }, status: 'pending', attempts: 0, enqueuedAt: 1, compte: 'rs-7777', ...en,
});
const retrait = (pid: string, nom: string): Entree => ({
  name: 'listing.remove', pid, payload: { nom }, status: 'pending', attempts: 0, enqueuedAt: 2, compte: 'rs-7777',
});

async function awa(entries: Entree[], o: { pause?: boolean } = {}): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify({ ...A, state: o.pause === true ? 'paused' : 'active' }));
  await expoAccessCodeStore().write(SA);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7777' }));
  if (entries.length > 0) (await appareil()).poserFichier(FILE, JSON.stringify({ version: 1, entries }));
}

const passer = async (s: Screen, n = 12): Promise<void> => { for (let i = 0; i < n; i++) await s.settle(); };
const surDisque = async (): Promise<{ pid: string; status: string; compte?: string }[]> => {
  const brut = (await appareil()).fichierBrut(FILE);
  return brut === undefined || brut === '' ? [] : (JSON.parse(brut) as { entries: { pid: string; status: string; compte?: string }[] }).entries;
};
/** Where a fragment first stands among the screen's texts (-1 when absent). */
const rang = (s: Screen, fragment: string): number => s.texts().findIndex((x) => x.includes(fragment));
const ecrituresListing = (m: ReturnType<typeof livre>) => m.appels.filter((c) => c.method === 'POST' && c.path === '/listings');
const champs = (s: Screen) => s.tree.root.findAllByType('TextInput' as never);

async function versEnvois(s: Screen): Promise<void> {
  await s.press('Profil');
  await passer(s);
  await s.press('État de synchronisation');
  await passer(s);
}

beforeEach(async () => {
  vi.resetModules();
  wiredEnv();
  (await appareil()).resetFiles();
  process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
  rendre = installAnimationFrame();
});
let rendre: () => void = () => {};
afterEach(() => {
  rendre();
  delete (globalThis as { fetch?: unknown }).fetch;
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
});

describe('R55 — the hub: four doors in the pack\'s order, the fourth says what waits on this phone', () => {
  it('the doors, in order; the outbox door says what waits and what could not leave, and opens its page', async () => {
    const m = livre();
    m.etat.ecrituresMortes = true;
    await awa([ajout('pv-pagne', 'Pagne tissé'), retrait('pv-bazin', 'Bazin riche'), ajout('pv-sac', 'Sac en cuir', { status: 'failed', failureReason: 'markup_over_cap' })]);
    const s = await mountApp();
    await passer(s);
    await s.press('Profil');
    await passer(s);
    expect(s.shows('Mon profil'), JSON.stringify(s.texts())).toBe(true);
    const ordre = ['Mes informations', 'Mes rayons', 'Mot de passe', 'État de synchronisation'].map((f) => rang(s, f));
    expect(ordre.every((r) => r >= 0), JSON.stringify(s.texts())).toBe(true);
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
    expect(s.shows('2 envois attendent sur ce téléphone. 1 envoi n’a pas pu partir.')).toBe(true);
    // Q2/Q4: the door is pressable and reaches its page.
    expect(s.canPress('État de synchronisation')).toBe(true);
    await s.press('État de synchronisation');
    await passer(s);
    expect(s.shows('Envois de ce compte')).toBe(true);
    // Its way back: the header's « Retour » lands on the hub.
    await s.press('Retour');
    await passer(s);
    expect(s.shows('Mon profil')).toBe(true);
    s.unmount();
  });

  it('nothing waits: the door says so; and when the book cannot be read the door still stands (the outbox is on the phone)', async () => {
    const m = livre();
    m.etat.profilMort = true;
    await awa([]);
    const s = await mountApp();
    await passer(s);
    await s.press('Profil');
    await passer(s);
    expect(s.shows('Pas de réseau. Réessayez dès que ça revient.'), JSON.stringify(s.texts())).toBe(true);
    // The book's three doors are absent (PROFIL-PRO-1), the outbox door is not.
    expect(s.canPress('Mes informations')).toBe(false);
    expect(s.shows('Rien n’attend sur ce téléphone.')).toBe(true);
    await s.press('État de synchronisation');
    await passer(s);
    expect(s.shows('Envois de ce compte')).toBe(true);
    expect(s.canPress('Vérifier les envois'), 'nothing to check').toBe(false);
    s.unmount();
  });
});

describe('R59 — « État de synchronisation »', () => {
  it('her sends in the pack\'s order; a check with no network says so and keeps them; with the network they leave; a refused one is read and taken off the list', async () => {
    const m = livre();
    m.etat.ecrituresMortes = true;
    await awa([ajout('pv-pagne', 'Pagne tissé'), retrait('pv-bazin', 'Bazin riche'), ajout('pv-sac', 'Sac en cuir', { status: 'failed', failureReason: 'markup_over_cap' })]);
    const s = await mountApp();
    await passer(s);
    await versEnvois(s);

    expect(s.shows('Vos envois en attente sont gardés sur ce téléphone, sous votre compte.'), JSON.stringify(s.texts())).toBe(true);
    const ordre = ['Ajouts en attente', 'Ajout de Pagne tissé', 'Retraits en attente', 'Retrait de Bazin riche', 'Échecs à vérifier', 'Ajout de Sac en cuir'].map((f) => rang(s, f));
    expect(ordre.every((r) => r >= 0), JSON.stringify(s.texts())).toBe(true);
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
    expect(s.texts().filter((x) => x === 'En attente')).toHaveLength(2);
    // The refused one says why, in the sentence her tap would have earned.
    expect(s.shows('Ce montant dépasse le plafond.')).toBe(true);

    // No network: the check says so, and everything still waits.
    await s.press('Vérifier les envois');
    await passer(s);
    expect(s.shows('Le réseau ne passe pas. Vos envois attendent toujours sur ce téléphone.'), JSON.stringify(s.texts())).toBe(true);
    expect((await surDisque()).filter((e) => e.status === 'pending')).toHaveLength(2);

    // The network is back and her phone comes to the front: the pass sends them,
    // they leave, the shop says so — and the old « no network » sentence goes with them.
    m.etat.ecrituresMortes = false;
    const { AppState } = await import('./doubles/react-native');
    AppState.simuler('active');
    await passer(s, 20);
    expect(ecrituresListing(m).filter((c) => c.body?.['productVersionId'] === 'pv-pagne').length).toBeGreaterThan(0);
    expect(m.appels.some((c) => c.path === '/storefronts/sf-7777/items/remove' && c.body?.['pid'] === 'pv-bazin')).toBe(true);
    expect(m.shop.curatedItems).toEqual(['pv-pagne']);
    expect(s.shows('2 envois passés. Votre boutique est à jour.'), JSON.stringify(s.texts())).toBe(true);
    expect(s.shows('Ajout de Pagne tissé')).toBe(false);
    expect(s.shows('Le réseau ne passe pas.')).toBe(false);
    expect(s.canPress('Vérifier les envois'), 'nothing left to send').toBe(false);
    expect(s.shows('Vos envois en attente sont gardés'), 'the note speaks only while something waits').toBe(false);
    // The refused one is never sent again; she reads it and takes it off.
    expect(ecrituresListing(m).some((c) => c.body?.['productVersionId'] === 'pv-sac')).toBe(false);
    await s.press('Retirer de la liste');
    await passer(s);
    expect(s.shows('Ajout de Sac en cuir')).toBe(false);
    expect(s.shows('Rien n’attend sur ce téléphone.')).toBe(true);
    expect(await surDisque()).toEqual([]);
    s.unmount();
  });
});

describe('R59 — the words of a send the service has not answered, and of one it gave up on', () => {
  it('tried and unanswered reads as such; a send that failed after many service faults promises no retry', async () => {
    const m = livre();
    m.etat.ecrituresMortes = true;
    await awa([ajout('pv-pagne', 'Pagne tissé', { attempts: 2 }), ajout('pv-sac', 'Sac en cuir', { status: 'failed', failureReason: 'http_503' })]);
    const s = await mountApp();
    await passer(s);
    await versEnvois(s);
    expect(s.shows('En attente : le service n’a pas encore répondu'), JSON.stringify(s.texts())).toBe(true);
    expect(s.shows('Le service n’a pas pu le prendre, après plusieurs essais. Il ne repartira pas')).toBe(true);
    expect(s.shows('Réessayez dans un moment'), 'no promise of a retry that does not exist').toBe(false);
    s.unmount();
  });
});

describe('R60 — « Abandonner cet envoi ? »', () => {
  it('asks first; « Garder en attente » keeps it; her answer lets it go, says nothing was sent, and nothing ever is', async () => {
    const m = livre();
    m.etat.ecrituresMortes = true;
    await awa([ajout('pv-pagne', 'Pagne tissé')]);
    const s = await mountApp();
    await passer(s);
    await versEnvois(s);

    await s.press('Abandonner');
    await passer(s, 2);
    expect(s.shows('Abandonner cet envoi ?')).toBe(true);
    expect(s.texts().filter((x) => x === 'Ajout de Pagne tissé'), 'the send is named in the question').toHaveLength(2);
    expect(s.shows('Cet envoi ne partira pas.')).toBe(true);

    await s.press('Garder en attente');
    await passer(s, 2);
    expect(s.shows('Abandonner cet envoi ?')).toBe(false);
    expect(await surDisque()).toHaveLength(1);

    await s.press('Abandonner');
    await passer(s, 2);
    await s.press('Abandonner cet envoi');
    await passer(s);
    expect(s.shows('Annulé. Cet envoi ne partira pas.'), JSON.stringify(s.texts())).toBe(true);
    expect(s.shows('Ajout de Pagne tissé')).toBe(false);
    expect(await surDisque()).toEqual([]);
    // The launch pass tried once and met the dead network; from her answer on,
    // a pass that runs (her phone back at the front, the network back) tries nothing more.
    const essais = ecrituresListing(m).length;
    m.etat.ecrituresMortes = false;
    const { AppState } = await import('./doubles/react-native');
    AppState.simuler('active');
    await passer(s, 20);
    expect(ecrituresListing(m).length, 'an abandoned send never leaves').toBe(essais);
    expect(m.shop.curatedItems).not.toContain('pv-pagne');
    s.unmount();
  });

  it('a pass that starts while the question is open puts her answer to sleep and says why; once the send lands the question closes', async () => {
    const m = livre();
    m.etat.ecrituresMortes = true;
    await awa([ajout('pv-pagne', 'Pagne tissé')]);
    const s = await mountApp();
    await passer(s);
    await versEnvois(s);
    await s.press('Abandonner');
    await passer(s, 2);
    expect(s.canPress('Abandonner cet envoi')).toBe(true);
    // The network comes back with her phone brought to the front: a pass starts and is on its way.
    let lacher: () => void = () => {};
    m.etat.ecrituresMortes = false;
    m.etat.tenir = new Promise<void>((r) => { lacher = r; });
    const { AppState } = await import('./doubles/react-native');
    AppState.simuler('active');
    await passer(s, 4);
    expect(s.shows('Un envoi est en cours. Réessayez dans un instant.'), JSON.stringify(s.texts())).toBe(true);
    expect(s.canPress('Abandonner cet envoi'), 'no abandon of a send that may be on its way').toBe(false);
    expect(s.canPress('Garder en attente')).toBe(true);
    lacher();
    await passer(s, 20);
    expect(s.shows('Abandonner cet envoi ?'), 'nothing left to abandon').toBe(false);
    expect(s.shows('Annulé. Cet envoi ne partira pas.')).toBe(false);
    expect(m.shop.curatedItems).toContain('pv-pagne');
    expect(await surDisque()).toEqual([]);
    s.unmount();
  });

  it('while a pass is sending, nothing can be abandoned; once it lands the send has left the list', async () => {
    const m = livre();
    let lacher: () => void = () => {};
    m.etat.tenir = new Promise<void>((r) => { lacher = r; });
    await awa([ajout('pv-pagne', 'Pagne tissé')]);
    const s = await mountApp();
    await passer(s);
    await versEnvois(s);
    expect(ecrituresListing(m), 'the launch pass is on its way').toHaveLength(1);
    expect(s.shows('Envoi…'), JSON.stringify(s.texts())).toBe(true);
    expect(s.canPress('Abandonner'), 'no abandon while it may already be on its way').toBe(false);
    expect(s.canPress('Envoi…')).toBe(false);
    lacher();
    await passer(s, 20);
    expect(s.shows('Ajout de Pagne tissé')).toBe(false);
    expect(s.shows('Rien n’attend sur ce téléphone.')).toBe(true);
    expect(m.shop.curatedItems).toContain('pv-pagne');
    s.unmount();
  });
});

describe('R61 — « Me déconnecter ? »', () => {
  it('names what waits; « Rester connectée » keeps her in; her answer signs her out and her sends stay on this phone, hers', async () => {
    const m = livre();
    m.etat.ecrituresMortes = true;
    await awa([ajout('pv-pagne', 'Pagne tissé'), retrait('pv-bazin', 'Bazin riche')]);
    const s = await mountApp();
    await passer(s);
    await s.press('Profil');
    await passer(s);

    await s.press('Me déconnecter');
    await passer(s, 2);
    expect(s.shows('Me déconnecter ?')).toBe(true);
    expect(s.shows('Votre session sera fermée sur ce téléphone.')).toBe(true);
    expect(s.shows('2 envois attendent encore. Ils restent gardés pour vous sur ce téléphone')).toBe(true);
    expect(m.appels.some((c) => c.path === '/reseller/logout'), 'nothing leaves before her answer').toBe(false);

    await s.press('Rester connectée');
    await passer(s, 2);
    expect(s.shows('Me déconnecter ?')).toBe(false);
    expect(s.shows('Mon profil')).toBe(true);
    expect(m.appels.some((c) => c.path === '/reseller/logout')).toBe(false);

    await s.press('Me déconnecter');
    await passer(s, 2);
    await s.press('Me déconnecter', 1);
    await passer(s);
    expect(s.shows('Vous êtes bien déconnectée'), JSON.stringify(s.texts())).toBe(true);
    expect(m.appels.some((c) => c.path === '/reseller/logout' && c.auth === `Bearer ${SA}`)).toBe(true);
    const restes = await surDisque();
    expect(restes.map((e) => e.pid).sort()).toEqual(['pv-bazin', 'pv-pagne']);
    expect(restes.every((e) => e.compte === 'rs-7777')).toBe(true);
    s.unmount();
  });

  it('with nothing waiting, the question says only that the session closes', async () => {
    livre();
    await awa([]);
    const s = await mountApp();
    await passer(s);
    await s.press('Profil');
    await passer(s);
    await s.press('Me déconnecter');
    await passer(s, 2);
    expect(s.shows('Votre session sera fermée sur ce téléphone.')).toBe(true);
    expect(s.shows('attend encore')).toBe(false);
    expect(s.shows('attendent encore')).toBe(false);
    s.unmount();
  });
});

describe('R62 — the paused door', () => {
  it('says what the pause does, checks again with the button asleep meanwhile, and lets her sign out after one question', async () => {
    const m = livre();
    m.etat.pause = true;
    await awa([], { pause: true });
    const s = await mountApp();
    await passer(s);
    expect(s.shows('Votre accès est en pause'), JSON.stringify(s.texts())).toBe(true);
    const ordre = [
      'Pendant la pause, votre boutique ne prend pas de nouvelle commande.',
      'Les ventes faites avant la pause suivent leur cours.',
      'Rien n’est effacé',
    ].map((f) => rang(s, f));
    expect(ordre.every((r) => r >= 0), JSON.stringify(s.texts())).toBe(true);
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
    expect(s.canPress('Opportunités'), 'the app stays closed').toBe(false);

    // The check reaches the book, the button asleep while it is answered;
    // still paused, the door stays and stays retryable.
    let lacher: () => void = () => {};
    m.etat.tenirSession = new Promise<void>((r) => { lacher = r; });
    await s.press('Actualiser mon accès');
    await passer(s, 4);
    expect(s.shows('Vérification…'), JSON.stringify(s.texts())).toBe(true);
    expect(s.canPress('Vérification…'), 'no second check while the first is answered').toBe(false);
    lacher();
    m.etat.tenirSession = null;
    await passer(s);
    expect(m.appels.some((c) => c.path === '/reseller/session')).toBe(true);
    expect(s.shows('Votre accès est en pause')).toBe(true);
    expect(s.canPress('Actualiser mon accès')).toBe(true);

    await s.press('Me déconnecter');
    await passer(s, 2);
    expect(s.shows('Me déconnecter ?')).toBe(true);
    await s.press('Rester connectée');
    await passer(s, 2);
    expect(s.shows('Votre accès est en pause')).toBe(true);
    await s.press('Me déconnecter');
    await passer(s, 2);
    await s.press('Me déconnecter', 1);
    await passer(s);
    expect(s.shows('Vous êtes bien déconnectée'), JSON.stringify(s.texts())).toBe(true);
    s.unmount();
  });

  it('the lift: « Actualiser mon accès » opens the app once the book says active', async () => {
    const m = livre();
    m.etat.pause = true;
    await awa([], { pause: true });
    const s = await mountApp();
    await passer(s);
    m.etat.pause = false;
    await s.press('Actualiser mon accès');
    await passer(s);
    expect(s.canPress('Opportunités'), JSON.stringify(s.texts())).toBe(true);
    s.unmount();
  });
});

describe('R56-R58 — « Annuler » on each form, and the new password typed twice', () => {
  it('each form\'s « Annuler » goes back to the hub and sends nothing; a password leaf left and opened again is empty', async () => {
    const m = livre();
    await awa([]);
    const s = await mountApp();
    await passer(s);
    await s.press('Profil');
    await passer(s);

    await s.press('Mes informations');
    await passer(s);
    await s.type('Awa la nouvelle', 'Votre nom');
    await s.press('Annuler');
    await passer(s);
    expect(s.shows('Mon profil')).toBe(true);

    await s.press('Mes rayons');
    await passer(s);
    await s.press('Maison');
    expect(s.shows('Vos choix : Maison'), 'a pick she then cancels').toBe(true);
    await s.press('Annuler');
    await passer(s);
    expect(s.shows('Mon profil')).toBe(true);

    await s.press('Mot de passe');
    await passer(s);
    await s.type('ancien-mdp-1', 'Votre mot de passe actuel');
    await s.type('nouveau-mdp-1', 'Nouveau mot de passe (8 lettres ou plus)');
    await s.type('nouveau-mdp-1', 'Retapez le nouveau mot de passe');
    expect(s.canPress('Enregistrer'), 'typed twice the same: the save is armed').toBe(true);
    await s.press('Annuler');
    await passer(s);
    expect(s.shows('Mon profil')).toBe(true);
    await s.press('Mot de passe');
    await passer(s);
    expect(champs(s).map((c) => String(c.props['value'])), 'cleared on exit').toEqual(['', '', '']);

    // The read posts an empty patch; a save would carry fields.
    const ecrites = m.appels.filter((c) => c.path === '/reseller/profile' && c.body !== null && Object.keys(c.body).length > 0);
    expect(m.appels.some((c) => c.path === '/reseller/profile'), 'control: the hub did read the book').toBe(true);
    expect(ecrites, 'nothing was saved').toHaveLength(0);
    s.unmount();
  });
});

describe('R4-SUITE — a save that answers after she left the leaf does not move her again', () => {
  it('« Retour » during a held save lands on the hub; the late « enregistré » leaves her on the hub, not on Accueil', async () => {
    const m = livre();
    await awa([]);
    const s = await mountApp();
    await passer(s);
    await s.press('Profil');
    await passer(s);
    await s.press('Mes informations');
    await passer(s);
    let lacher: () => void = () => {};
    m.etat.tenirProfil = new Promise<void>((r) => { lacher = r; });
    await s.type('Awa la nouvelle', 'Votre nom');
    await s.press('Enregistrer');
    await passer(s, 4);
    expect(m.appels.some((c) => c.path === '/reseller/profile' && c.body?.['name'] === 'Awa la nouvelle'), 'control: the save left').toBe(true);
    await s.press('Retour');
    await passer(s);
    expect(s.shows('Mon profil'), 'her Back took her to the hub').toBe(true);
    m.etat.tenirProfil = null;
    lacher();
    await passer(s);
    expect(s.shows('Mon profil'), JSON.stringify(s.texts())).toBe(true);
    expect(s.canPress('Mes informations'), 'still on the hub, its doors open').toBe(true);
    s.unmount();
  });
});
