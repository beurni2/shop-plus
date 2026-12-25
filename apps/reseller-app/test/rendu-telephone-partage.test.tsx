import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Screen } from './rendu';
import { installAnimationFrame } from './doubles/animation-frame';

// PIN EVOLVED (REDESIGN-R4 phase 5a, R49/R53): the « Gains » tab is « Ventes »; « Mes gains » is the switch on its screen.
/**
 * ONE PHONE, TWO RESELLERS — AN ACCOUNT CHANGE IS A FRESH PHONE.
 *
 * Awa (rs-7777) and Bintou (rs-8888) share one phone. When Awa signs out —
 * even when her sign-out never reaches the book — nothing of hers may act or
 * show under Bintou: not her changes still waiting on the phone, not her shop
 * or prices held in memory, not the sales screen's remembered session. Her
 * waiting changes are KEPT for her, on the phone, and leave under her own
 * session the next time she signs in. Nothing else on the phone is wiped.
 *
 * Only `globalThis.fetch` is faked (a session-aware book below); the App, its
 * ports, its outbox and its stores are the shipped files. Bound: no claim about
 * appearance. One limit stated plainly: a « relaunch » here is a new mount in
 * the same process, so module-level state is NOT cleared between the two
 * mounts — stricter than a real phone, never kinder.
 */

const SA = 'SPS-AAAA-AAAA-AAAA-AAAA';
const SB = 'SPS-BBBB-BBBB-BBBB-BBBB';
const A = { accountId: 'rs-7777', name: 'Awa', state: 'active' } as const;
const B = { accountId: 'rs-8888', name: 'Bintou', state: 'active' } as const;
const FILE = 'file:///rendu/file-attente.v1.json';
const COPIE_GARDEE = 'file:///rendu/file-attente.v1.json.perdu-1.json';
/** A file of the phone's that no reseller owns: a sign-out never touches it. */
const AUTRE_FICHIER = 'file:///rendu/reglages-du-telephone.json';
/** The files a sign-out may change: her session, her account, her identity, and the outbox (whose entries are checked one by one). */
const SIENS = /\/(reseller-access-code\.v1\.txt|reseller-compte\.v1\.txt|reseller-identity\.v1\.json|file-attente\.v1\.json)$/;
/** The phone's files, through the SAME module instance the App imports (a
 *  static import would be a stale copy once `vi.resetModules()` has run). */
const appareil = () => import('./doubles/expo-file-system');

const offre = (pv: string, name: string) => ({
  productVersionId: pv, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000,
  available: 5, productName: name, assetRefs: [] as string[], category: 'mode',
});

function boutique(id: string, reseller: string, slug: string, name: string, curated: string[]) {
  return {
    id, resellerId: reseller, slug, discoverable: true, curatedItems: curated, name, zone: 'Ouagadougou', category: 'mode',
    createdAt: '2026-09-01T08:00:00.000Z', updatedAt: '2026-10-01T08:00:00.000Z', tagline: '', bio: '', cover: { status: 'none' },
    avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  };
}

interface Appel { path: string; method: string; auth: string | null; body: Record<string, unknown> | null }

/** The book: who a bearer is, each one's shop, each one's sales. A sign-out
 *  that reaches it revokes the bearer; one that does not leaves it valid. */
function livre(o: { ecrituresMortes?: boolean; sansBoutiqueB?: boolean } = {}) {
  const etat = { ecrituresMortes: o.ecrituresMortes ?? false, logoutMort: false, ventesBEnPanne: 0, revoquees: new Set<string>() };
  const shops: Record<string, Record<string, unknown> & { curatedItems: string[] }> = {
    'sf-7777': boutique('sf-7777', 'rs-7777', 'chezawa-7777', 'Chez Awa', ['pv-bazin']),
  };
  if (o.sansBoutiqueB !== true) shops['sf-8888'] = boutique('sf-8888', 'rs-8888', 'bintoumode-8888', 'Bintou Mode', ['pv-sac']);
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
    const jeton = auth?.replace(/^Bearer /, '') ?? '';
    const qui = etat.revoquees.has(jeton) ? null : jeton === SA ? A : jeton === SB ? B : null;
    if (path === '/supply-projections') {
      return json(200, { offers: [offre('pv-bazin', 'Bazin riche'), offre('pv-sac', 'Sac en cuir'), offre('pv-pagne', 'Pagne tissé')], diagnostic: { status: 'ok', refusals: [] } });
    }
    if (path === '/reseller/session') return qui === null ? json(401, { ok: false }) : json(200, { ok: true, ...qui });
    if (path === '/reseller/profile') return qui === null ? json(401, { ok: false }) : json(200, { ok: true, ...qui, email: `${qui.name}@example.bf`, phone: '70 11 22 33' });
    if (path === '/reseller/logout') {
      if (etat.logoutMort) throw new TypeError('Network request failed');
      etat.revoquees.add(jeton);
      return json(200, { ok: true });
    }
    if (path === '/reseller/login') {
      // A login issues her session afresh: the bearer a sign-out revoked is live again.
      const [qui2, jeton2] = body?.['email'] === 'awa@example.bf' ? [A, SA] : [B, SB];
      etat.revoquees.delete(jeton2);
      return json(200, { ok: true, ...qui2, session: jeton2 });
    }
    if (/^\/reseller\/ventes\/[^/]+\/contester$/.test(path)) return qui === null ? json(401, {}) : json(200, { ok: true });
    if (path === '/reseller/ventes') {
      if (qui === null) return json(401, { error: 'unauthorized' });
      if (qui === B && etat.ventesBEnPanne > 0) { etat.ventesBEnPanne -= 1; return json(503, { ok: false }); }
      const vente = qui === A
        ? { orderId: 'ord-awa', state: 'confirmed', createdAt: '2026-12-01T08:00:00.000Z', resellerNet: 7_777, productVersionId: 'pv-bazin', zoneTo: '',
            lienProche: { outcome: 'held_for_review', signals: ['shared_phone'], contestee: false } }
        : { orderId: 'ord-bintou', state: 'confirmed', createdAt: '2026-12-01T08:00:00.000Z', resellerNet: 1_111, productVersionId: 'pv-sac', zoneTo: '' };
      return json(200, { ok: true, incomplet: false, ventes: [vente] });
    }
    if (qui === null) return json(401, { error: 'unauthorized' });
    const sienne = `sf-${qui.accountId.slice(3)}`;
    if (path === '/storefronts' && method === 'GET') {
      return json(200, Object.values(shops).filter((s) => s['resellerId'] === qui.accountId)
        .map((s) => ({ id: s['id'], slug: s['slug'], name: s['name'], discoverable: true, resellerId: s['resellerId'] })));
    }
    const lecture = /^\/storefronts\/([^/]+)$/.exec(path);
    if (lecture && method === 'GET') return lecture[1] === sienne && shops[sienne] ? json(200, shops[sienne]) : json(404, { error: 'not_found' });
    if (/^\/listings\/by-pid\//.test(path)) return json(404, { error: 'not_found' });
    if (method === 'POST' && etat.ecrituresMortes) throw new TypeError('Network request failed');
    if (path === '/listings' && method === 'POST') {
      const s = shops[sienne];
      if (body?.['storefrontId'] !== sienne || s === undefined) return json(404, { error: 'not_found' });
      const pid = String(body['productVersionId']);
      if (!s.curatedItems.includes(pid)) s.curatedItems.push(pid);
      return json(200, { status: 'published' });
    }
    const ident = /^\/storefronts\/([^/]+)\/identity$/.exec(path);
    if (ident && method === 'POST') {
      const s = shops[sienne];
      if (ident[1] !== sienne || s === undefined) return json(404, { error: 'not_found' });
      Object.assign(s, (body?.['patch'] ?? {}) as Record<string, unknown>);
      return json(200, { status: 'saved' });
    }
    return json(404, { error: 'no_route', path });
  }) as typeof fetch;
  return { etat, shops, appels };
}

/** Awa signed in on this phone; optionally two of her changes wait in the
 *  outbox, written by a release that did not yet record whose they are. */
async function awaSurLeTelephone(attente: boolean): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(A));
  await expoAccessCodeStore().write(SA);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7777' }));
  if (attente) {
    (await appareil()).poserFichier(FILE, JSON.stringify({
      version: 1,
      entries: [
        { name: 'listing.publish', pid: 'pv-pagne', payload: { markup: 2500, nom: 'Pagne tissé' }, status: 'pending', attempts: 0, enqueuedAt: 1 },
        { name: 'storefront.identity', pid: '__boutique__', payload: { patch: { tagline: 'Les pagnes de Awa', bio: 'Awa, Gounghin, derrière la mosquée' } }, status: 'pending', attempts: 0, enqueuedAt: 2 },
      ],
    }));
  }
}

const passer = async (s: Screen, n = 12): Promise<void> => { for (let i = 0; i < n; i++) await s.settle(); };
const sept = (t: string): boolean => /7\D?777/.test(t);
const ecritures = (m: ReturnType<typeof livre>, bearer: string) =>
  m.appels.filter((c) => c.method === 'POST' && c.auth === `Bearer ${bearer}` && (c.path === '/listings' || c.path.endsWith('/identity')));
const enAttente = async (): Promise<{ pid: string }[]> => {
  const brut = (await appareil()).fichierBrut(FILE);
  return brut === undefined || brut === '' ? [] : ((JSON.parse(brut) as { entries: { pid: string }[] }).entries);
};

async function seDeconnecter(s: Screen): Promise<void> {
  await s.press('Profil');
  await passer(s);
  await s.press('Me déconnecter');
  await passer(s);
  // PIN EVOLVED (REDESIGN-R4 R61): « Me déconnecter ? » asks first; her answer signs her out.
  expect(s.shows('Me déconnecter ?'), JSON.stringify(s.texts())).toBe(true);
  await s.press('Me déconnecter', 1);
  await passer(s);
  // Q1: the tree survived the tap, and the entrance says why she is here.
  expect(s.shows('Vous êtes bien déconnectée'), JSON.stringify(s.texts())).toBe(true);
}

async function seConnecter(s: Screen, email: string): Promise<void> {
  await s.type(email, 'Votre email');
  await s.type('grain-de-nere-77', 'Votre mot de passe');
  // Q2: the primary action is present and pressable.
  expect(s.canPress('Me connecter')).toBe(true);
  await s.press('Me connecter');
  await passer(s, 20);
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

describe('one phone, two resellers — an account change is a fresh phone', () => {
  it('her waiting changes stay hers: none leaves under the next reseller, none is lost, they leave under her own session when she is back', async () => {
    await awaSurLeTelephone(true);
    (await appareil()).poserFichier(COPIE_GARDEE, '{"version":1,"entries":[]}~');
    (await appareil()).poserFichier(AUTRE_FICHIER, '{"son":true}');
    const m = livre({ ecrituresMortes: true });
    const s = await mountApp();
    await passer(s);
    expect(m.shops['sf-7777']!.curatedItems).not.toContain('pv-pagne');
    m.etat.ecrituresMortes = false;
    const dev = await appareil();
    const avant = new Map(dev.fichiersSous('file:///rendu/').map((u): [string, string | undefined] => [u, dev.fichierBrut(u)]));
    await seDeconnecter(s);
    // Only her own state restarts: every other file on the phone is still there, byte for byte.
    for (const [u, octets] of avant) {
      if (SIENS.test(u)) continue;
      expect((await appareil()).fichierBrut(u), `${u} belongs to the phone, not to her session`).toBe(octets);
    }
    expect(avant.has(AUTRE_FICHIER)).toBe(true);
    expect((await enAttente()).map((e) => e.pid).sort(), 'her two changes are kept through the sign-out').toEqual(['__boutique__', 'pv-pagne']);
    await seConnecter(s, 'bintou@example.bf');
    await s.press('Boutique');
    await passer(s);
    // Q4: Bintou reaches her own shop.
    expect(s.shows('Bintou Mode'), JSON.stringify(s.texts().slice(0, 20))).toBe(true);
    expect(s.texts().some((t) => /attendent? sur votre téléphone/.test(t)), 'no waiting send of Awa is shown to Bintou').toBe(false);
    // The book: nothing of Awa's left under Bintou's session, Bintou's shop is untouched.
    expect(ecritures(m, SB).map((c) => c.path)).toEqual([]);
    expect(m.shops['sf-8888']!.curatedItems).toEqual(['pv-sac']);
    expect(m.shops['sf-8888']!['bio']).toBe('');
    // The phone: Awa's two changes are still there, kept for her; nothing else was wiped.
    expect((await enAttente()).map((e) => e.pid).sort()).toEqual(['__boutique__', 'pv-pagne']);
    expect((await appareil()).fichierBrut(COPIE_GARDEE)).toBe('{"version":1,"entries":[]}~');
    // Awa comes back: her changes leave under HER session, into HER shop.
    await seDeconnecter(s);
    await seConnecter(s, 'awa@example.bf');
    const sousA = ecritures(m, SA).filter((c) => c.body?.['storefrontId'] === 'sf-7777' || c.path === '/storefronts/sf-7777/identity');
    expect(sousA.some((c) => c.path === '/listings' && c.body?.['productVersionId'] === 'pv-pagne' && c.body?.['markup'] === 2500)).toBe(true);
    expect(m.shops['sf-7777']!.curatedItems).toContain('pv-pagne');
    expect(m.shops['sf-7777']!['bio']).toBe('Awa, Gounghin, derrière la mosquée');
    expect(ecritures(m, SB).map((c) => c.path)).toEqual([]);
    s.unmount();
  }, 90_000);

  it('the phone is relaunched between the two: changes no account has claimed are held, never sent under the next reseller', async () => {
    await awaSurLeTelephone(true);
    const m = livre({ ecrituresMortes: true });
    let s = await mountApp();
    await passer(s);
    await seDeconnecter(s);
    s.unmount();
    m.etat.ecrituresMortes = false;
    s = await mountApp();
    await passer(s);
    await s.press("J'ai déjà un compte"); // the welcome's (R01) quiet road to the sign-in
    await passer(s);
    await seConnecter(s, 'bintou@example.bf');
    expect(ecritures(m, SB).map((c) => c.path)).toEqual([]);
    expect(m.shops['sf-8888']!.curatedItems).toEqual(['pv-sac']);
    expect((await enAttente()).map((e) => e.pid).sort()).toEqual(['__boutique__', 'pv-pagne']);
    s.unmount();
  }, 90_000);

  it('her shop and prices do not follow: Bintou\'s Ma Vitrine and Partager are hers', async () => {
    await awaSurLeTelephone(false);
    const m = livre();
    const s = await mountApp();
    await passer(s);
    await s.press('Boutique');
    await passer(s);
    expect(s.shows('Chez Awa')).toBe(true);
    await seDeconnecter(s);
    await seConnecter(s, 'bintou@example.bf');
    await s.press('Boutique');
    await passer(s);
    const lu = s.texts();
    expect(lu.some((t) => t.includes('Chez Awa')), JSON.stringify(lu.slice(0, 20))).toBe(false);
    expect(lu.some((t) => t.includes('Bintou Mode')), JSON.stringify(lu.slice(0, 20))).toBe(true);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the card's « Partager » is on her product's page (R23) as « Partager ce produit »; the share screen it opens carries both links, so it is still where « hers, not Awa's » is read. (A bare « Partager » now hits Ma Vitrine's « Partager ma boutique », which shares at once and opens no screen.)
    await s.press('Ouvrir Sac en cuir');
    await passer(s);
    await s.press('Partager ce produit');
    await passer(s);
    const liens = s.texts().filter((t) => t.includes('https://'));
    expect(liens.some((t) => t.includes('chezawa-7777')), JSON.stringify(liens)).toBe(false);
    expect(liens.some((t) => t.includes('bintoumode-8888')), JSON.stringify(liens)).toBe(true);
    expect(m.appels.filter((c) => c.auth === `Bearer ${SB}` && c.path === '/storefronts/sf-7777').length).toBe(0);
    s.unmount();
  }, 90_000);

  it('a next reseller with no shop yet is offered « Mettre ma boutique en ligne »', async () => {
    await awaSurLeTelephone(false);
    livre({ sansBoutiqueB: true });
    const s = await mountApp();
    await passer(s);
    await s.press('Boutique');
    await passer(s);
    await seDeconnecter(s);
    await seConnecter(s, 'bintou@example.bf');
    // The dock tab (the R4 home has no header naming « Ma Vitrine » since REDESIGN-R4 phase 2).
    await s.press('Boutique');
    await passer(s);
    await s.press('Personnaliser ma boutique');
    await passer(s);
    expect(s.texts().some((t) => t.includes('Mettre ma boutique en ligne')), JSON.stringify(s.texts().slice(0, 30))).toBe(true);
    s.unmount();
  }, 90_000);

  it('her sign-out lost on the network and the next reseller\'s first sales read failing: the reload reads with the next reseller\'s session only', async () => {
    await awaSurLeTelephone(false);
    const m = livre();
    const s = await mountApp();
    await passer(s);
    expect(s.texts().some(sept), 'Awa\'s own figure on Awa\'s home').toBe(true);
    m.etat.logoutMort = true;
    // PIN EVOLVED (VENTES-RELUES-1): opening « Ventes » reads too, so both of
    // the reads that fire by themselves are lost here.
    m.etat.ventesBEnPanne = 2;
    await seDeconnecter(s);
    await seConnecter(s, 'bintou@example.bf');
    await s.press('Ventes'); await s.press('Mes gains');
    await passer(s);
    // Q3: the reads that fired by themselves failed, and the way out is there.
    expect(s.canPress('Actualiser mes ventes'), JSON.stringify(s.texts().slice(0, 12))).toBe(true);
    await s.press('Actualiser mes ventes');
    await passer(s);
    const lectures = m.appels.filter((c) => c.path === '/reseller/ventes').map((c) => c.auth);
    const apres = lectures.slice(lectures.lastIndexOf(`Bearer ${SA}`) + 1);
    expect(apres.length, JSON.stringify(lectures)).toBeGreaterThanOrEqual(2);
    expect(apres.every((a) => a === `Bearer ${SB}`), JSON.stringify(lectures)).toBe(true);
    expect(s.texts().some(sept), 'Awa\'s net is never on Bintou\'s Gains').toBe(false);
    expect(s.canPress('Contester'), 'no appeal on Awa\'s sale under Bintou').toBe(false);
    await s.press('Accueil');
    await passer(s);
    expect(s.texts().some(sept), 'Awa\'s net is never on Bintou\'s home').toBe(false);
    expect(m.appels.filter((c) => c.path.endsWith('/contester') && c.auth === `Bearer ${SA}`).length).toBe(0);
    s.unmount();
  }, 90_000);

  it('a send of hers is still on its way when she signs out: once its answer lands, nothing more of hers leaves, and what waits stays on the phone for her', async () => {
    await awaSurLeTelephone(true);
    const m = livre();
    const book = globalThis.fetch;
    // The book takes her first change at once; its answer reaches the phone only when let go.
    let lacher!: () => void;
    const retenue = new Promise<void>((r) => { lacher = r; });
    let tenue = true;
    globalThis.fetch = (async (input: string, init?: RequestInit): Promise<Response> => {
      const reponse = await book(input, init);
      if (tenue && new URL(input, 'http://shop.test').pathname === '/listings' && init?.method === 'POST') await retenue;
      return reponse;
    }) as typeof fetch;
    const s = await mountApp();
    await passer(s);
    expect(ecritures(m, SA).map((c) => c.path), 'her first change left under her session').toEqual(['/listings']);
    await seDeconnecter(s);
    await seConnecter(s, 'bintou@example.bf');
    tenue = false;
    lacher();
    await passer(s, 20);
    expect(ecritures(m, SB).map((c) => c.path), 'nothing of hers under the next reseller').toEqual([]);
    expect(ecritures(m, SA).map((c) => c.path), 'nothing more of hers after her sign-out').toEqual(['/listings']);
    expect(m.shops['sf-7777']!['bio']).toBe('');
    expect((await enAttente()).map((e) => e.pid), 'her shop change waits on the phone for her').toContain('__boutique__');
    s.unmount();
  }, 90_000);

  it('a send of hers reaches the book only after she signed out, and is refused for her ended session: that refusal asks nothing under the next reseller\'s session', async () => {
    await awaSurLeTelephone(true);
    const m = livre();
    const book = globalThis.fetch;
    // Her first change is held on the way TO the book: it arrives after her sign-out revoked her session.
    let lacher!: () => void;
    const retenue = new Promise<void>((r) => { lacher = r; });
    let tenue = true;
    let partie = false;
    globalThis.fetch = (async (input: string, init?: RequestInit): Promise<Response> => {
      if (tenue && new URL(input, 'http://shop.test').pathname === '/listings' && init?.method === 'POST') {
        partie = true;
        await retenue;
      }
      return book(input, init);
    }) as typeof fetch;
    const s = await mountApp();
    await passer(s);
    expect(partie, 'her first change is on its way').toBe(true);
    await seDeconnecter(s);
    await seConnecter(s, 'bintou@example.bf');
    const avant = m.appels.length;
    tenue = false;
    lacher();
    await passer(s, 20);
    const apres = m.appels.slice(avant);
    expect(apres.filter((c) => c.path === '/listings').map((c) => c.auth), 'it reached the book under her ended session').toEqual([`Bearer ${SA}`]);
    expect(apres.filter((c) => c.path === '/reseller/session').map((c) => c.auth), 'her refusal asks nothing under Bintou\'s session').toEqual([]);
    expect(s.shows('Votre session est finie'), JSON.stringify(s.texts().slice(0, 12))).toBe(false);
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    expect(await expoAccessCodeStore().read(), 'Bintou\'s session stays on the phone').toBe(SB);
    s.unmount();
  }, 90_000);

  /**
   * HER PROFILE SAVE, STILL ON ITS WAY WHEN SHE SIGNS OUT. Its answer lands
   * after the next reseller signed in: whatever it says, it belongs to the
   * session that sent it. A late « session over » must not end the next
   * reseller's session; a late « saved » must not put Awa's account back on
   * the phone under Bintou's session.
   */
  it.each([
    ['a late « session over »', 401],
    ['a late « saved »', 200],
  ] as const)('her profile save answers after the next reseller signed in (%s): the next reseller stays herself', async (_cas, statut) => {
    await awaSurLeTelephone(false);
    const m = livre();
    const book = globalThis.fetch;
    let lacher!: () => void;
    const retenue = new Promise<void>((r) => { lacher = r; });
    let tenue = false;
    globalThis.fetch = (async (input: string, init?: RequestInit): Promise<Response> => {
      const path = new URL(input, 'http://shop.test').pathname;
      const corps = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      if (path === '/reseller/profile' && corps?.['name'] !== undefined) {
        // Her save leaves under her session; the answer reaches the phone only when let go.
        const reponse = await book(input, init);
        tenue = true;
        await retenue;
        return statut === 401 ? new Response(JSON.stringify({ ok: false }), { status: 401, headers: { 'Content-Type': 'application/json' } }) : reponse;
      }
      return book(input, init);
    }) as typeof fetch;
    const s = await mountApp();
    await passer(s);
    await s.press('Profil');
    await passer(s);
    await s.press('Mes informations');
    await passer(s);
    await s.type('Awa Ouédraogo', 'Votre nom');
    await s.press('Enregistrer');
    await passer(s, 4);
    expect(tenue, 'her save is on its way').toBe(true);
    // Q1/Q2: « Retour » stands whatever the wire is doing, and the sign-out is reachable.
    await s.press('Retour');
    await passer(s);
    await s.press('Me déconnecter');
    await s.press('Me déconnecter', 1); // PIN EVOLVED (R61): her answer to « Me déconnecter ? »
    await passer(s);
    expect(s.shows('Vous êtes bien déconnectée'), JSON.stringify(s.texts())).toBe(true);
    await seConnecter(s, 'bintou@example.bf');
    lacher();
    await passer(s, 20);
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    const surLeTelephone = {
      session: await expoAccessCodeStore().read(),
      compte: (JSON.parse((await expoAccessCodeStore('reseller-compte.v1.txt').read()) ?? 'null') as { accountId?: string } | null)?.accountId ?? null,
    };
    expect(surLeTelephone, 'Bintou\'s session and account stay on the phone').toEqual({ session: SB, compte: B.accountId });
    expect(s.shows('Votre session est finie'), JSON.stringify(s.texts().slice(0, 12))).toBe(false);
    // Q4: Bintou reaches her own shop.
    await s.press('Boutique');
    await passer(s);
    expect(s.shows('Bintou Mode'), JSON.stringify(s.texts().slice(0, 20))).toBe(true);
    expect(s.shows('Chez Awa')).toBe(false);
    expect(m.appels.filter((c) => c.auth === `Bearer ${SA}` && c.path === '/reseller/profile' && c.body?.['name'] !== undefined).length, 'her one save left under her own session').toBe(1);
    s.unmount();
  }, 90_000);
});
