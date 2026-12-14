import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { passerLeDepart } from './depart';
import { mountApp, wire, wiredEnv, type Route, type Wire } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { MAX_FAUTES } from '../src/offline/queue';

/**
 * ═══ RENDU-RÉEL — WHEN HER ADDRESS HAS ASKED TOO MUCH IN ONE MINUTE ═══
 *
 * The service puts a per-address ceiling on every door that carries her
 * session. Past it, the door answers 429 `too_many_requests` and the ceiling
 * lifts within the minute. These walks mount the REAL App with only
 * `globalThis.fetch` faked and ask the four questions on every road the
 * ceiling can meet:
 *   · « Ajouter à ma vitrine » answered by the ceiling: the add is KEPT on her
 *     phone and waits, never told as refused; a kept add that meets the
 *     ceiling again — more times than the outbox tolerates service faults —
 *     stays waiting and counts nothing, never « N’a pas pu partir »; once the
 *     minute passes, « Envoyer maintenant » sends it and her shop shows it;
 *   · « Valider mon accès » (admission), « Vérifier à nouveau » (the pause screen) and
 *     « Enregistrer » (her information) answered by the ceiling: she reads the
 *     one-minute sentence, the tree survives, the button stays pressable, and
 *     once the minute passes the same button takes her to the next step;
 *   · « Profil » read under the ceiling: the card says the one-minute
 *     sentence, never « Pas de réseau », and its « Vérifier à nouveau » reaches
 *     her profile once the minute passes.
 *
 * THE FAKES' BOUNDS, certified to the real Worker (storefront-service
 * `plafond-sessions.e2e`): a guarded write past the ceiling answers
 * `429 {error:'too_many_requests'}`; an account door past it answers
 * `429 {ok:false, reason:'too_many_requests'}`; nothing is written behind a
 * refusal. The fake sends no `Retry-After` header (the app reads none). Her
 * vitrine's book (`vitrine` below: a first publish answers `published` and
 * lands in `curatedItems`) keeps the real Worker's bounds, certified by
 * storefront-service `file-attente.e2e`; the walks ask that book for the
 * outcome, never the screen alone.
 *
 * NEVER CLAIMED: anything about appearance — see `test/doubles/react-native.tsx`.
 */

const TROP_VITE = "Trop de demandes d'un coup. Dans une minute, ça repart.";
const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const PV_A = 'pv-bazin';

const offre = {
  productVersionId: PV_A, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000,
  available: 5, productName: 'Bazin riche', assetRefs: [] as string[], category: 'mode',
};
function boutique(curated: readonly string[]) {
  return {
    id: 'SF', resellerId: 'RS', slug: 'boutique-0001', discoverable: true, curatedItems: [...curated],
    name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
    createdAt: '2026-09-12T08:00:00.000Z', updatedAt: '2026-09-12T08:00:00.000Z',
    tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
    sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  };
}

/** The minute: while `actif`, every door the fake guards answers the ceiling. */
type Plafond = { actif: boolean; refus: string[] };
const plafond = (): Plafond => ({ actif: false, refus: [] });
const REFUS_GARDE = { status: 429, json: { error: 'too_many_requests' } };
const REFUS_COMPTE = { status: 429, json: { ok: false, reason: 'too_many_requests' } };

/** Her vitrine's service, stateful like the queue walk's (`rendu-file-attente`), behind the ceiling. */
function vitrine(p: Plafond): { routes: Route[]; curated: string[] } {
  const etat = { curated: [] as string[] };
  const vus = new Set<string>();
  return {
    curated: etat.curated,
    routes: [
      (path) => (path === '/supply-projections' ? { status: 200, json: { offers: [offre], diagnostic: { status: 'ok', refusals: [] } } } : null),
      (path, body) => {
        if (path !== '/listings') return null;
        if (p.actif) {
          p.refus.push(path);
          return REFUS_GARDE;
        }
        const commandId = String(body?.['commandId'] ?? '');
        const rejoue = vus.has(commandId);
        vus.add(commandId);
        const pid = String(body?.['productVersionId'] ?? '');
        if (!etat.curated.includes(pid)) etat.curated.push(pid);
        return { status: 200, json: { status: rejoue ? 'idempotent' : 'published' } };
      },
      (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
      (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: boutique(etat.curated) as never } : null),
      (path) => (/^\/listings\/by-pid\//.test(path) ? { status: 404, json: { error: 'not_found' } } : null),
    ],
  };
}

/** A replay is a chain of awaited wire calls and file writes; let it run out. */
async function laisserPasser(screen: Awaited<ReturnType<typeof mountApp>>): Promise<void> {
  for (let i = 0; i < 8; i++) await screen.settle();
}
async function attendre(screen: Awaited<ReturnType<typeof mountApp>>, fragment: string): Promise<void> {
  for (let i = 0; i < 25 && !screen.shows(fragment); i += 1) await screen.settle();
  expect(screen.shows(fragment), `expected « ${fragment} »; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
});

describe('« Ajouter à ma vitrine » meets the ceiling: kept, waiting, and sent once the minute passes', () => {
  it('the tap answered by the ceiling keeps the add on her phone, waiting — never told as refused; « Envoyer maintenant » after the minute sends it and her shop shows it', async () => {
    const p = plafond();
    const svc = vitrine(p);
    const w: Wire = wire(svc.routes);
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');

    p.actif = true;
    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);
    expect(p.refus, 'the tap reached the door and met the ceiling').toEqual(['/listings']);
    expect(screen.shows('Ce n’est pas enregistré. Rien n’a changé.'), 'a ceiling is not a refusal').toBe(false);
    // PIN EVOLVED (redesign R18, founder card 2026-12-14 « Show "Produit
    // ajouté" »): the kept add is said on the product page itself; the
    // waiting card is one tap away, on Ma Vitrine.
    expect(screen.shows('Ajout en attente'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Voir dans ma boutique');
    await laisserPasser(screen);
    expect(screen.shows('En attente d’envoi')).toBe(true);
    expect(screen.canPress('Envoyer maintenant')).toBe(true);
    expect(svc.curated, 'nothing was written behind the ceiling').toEqual([]);

    // the minute passes; she sends it herself
    p.actif = false;
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    const envois = w.calls.filter((c) => c.path === '/listings');
    expect(envois, 'the tap, then the send').toHaveLength(2);
    expect(envois[1]?.body?.['productVersionId']).toBe(PV_A);
    expect(svc.curated).toEqual([PV_A]);
    expect(screen.shows('Envoyé. Votre boutique est à jour.')).toBe(true);
    expect(screen.shows('En attente d’envoi')).toBe(false);
    // PIN EVOLVED (REDESIGN-R4 phase 3): her product is a row on Ma Vitrine and its real control is on its page (R23), one tap away.
    await screen.press('Ouvrir Bazin riche');
    expect(screen.canPress('Retirer de ma boutique'), 'the product is on her shop, with its real control').toBe(true);
    screen.unmount();
  }, 20_000);

  it('a kept add whose send meets the ceiling more times than the outbox tolerates faults stays waiting, counted nothing — not « N’a pas pu partir » — and goes once the minute passes', async () => {
    const p = plafond();
    const svc = vitrine(p);
    const w = wire(svc.routes);
    // the network dies under the tap, so the add is kept the ordinary way
    const fil = globalThis.fetch;
    const reseau = { mort: false };
    globalThis.fetch = (async (input: string, init?: RequestInit): Promise<Response> => {
      if (reseau.mort) throw new TypeError('Network request failed');
      return fil(input, init);
    }) as typeof fetch;
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    reseau.mort = true;
    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);
    await screen.press('Voir dans ma boutique'); // R18: she stays on the product
    await laisserPasser(screen);
    expect(screen.shows('En attente d’envoi')).toBe(true);

    // the network is back, but her address has asked too much this minute —
    // more times than the outbox lets a service fault fail an intent
    reseau.mort = false;
    p.actif = true;
    const { fichierBrut } = await import('./doubles/expo-file-system');
    const rencontres = MAX_FAUTES + 1;
    for (let i = 1; i <= rencontres; i += 1) {
      await screen.press('Envoyer maintenant');
      await laisserPasser(screen);
      expect(p.refus, `send ${i} reached the door and met the ceiling`).toHaveLength(i);
      expect(screen.shows('N’a pas pu partir'), `send ${i}: a ceiling is not a failure; on screen: ${JSON.stringify(screen.texts())}`).toBe(false);
      expect(screen.shows('En attente d’envoi'), `send ${i}: still waiting`).toBe(true);
      expect(screen.canPress('Envoyer maintenant'), `send ${i}: the act stays`).toBe(true);
      // THE OUTBOX ITSELF: her add is still there, waiting, and the ceiling counted nothing against it.
      const garde = JSON.parse(fichierBrut('file:///rendu/file-attente.v1.json') ?? '{}') as { entries?: { pid: string; status: string; attempts: number }[] };
      expect(garde.entries?.map((e) => [e.pid, e.status, e.attempts]), `send ${i}: the outbox`).toEqual([[PV_A, 'pending', 0]]);
    }
    expect(svc.curated).toEqual([]);

    p.actif = false;
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    const envois = w.calls.filter((c) => c.path === '/listings');
    expect(envois.length, 'every meeting, then the send after the minute (the dead-network tap never left the phone)').toBe(rencontres + 1);
    expect(envois.at(-1)?.body?.['productVersionId'], 'the send after the minute is her add').toBe(PV_A);
    expect(svc.curated).toEqual([PV_A]);
    expect(screen.shows('Envoyé. Votre boutique est à jour.')).toBe(true);
    expect(screen.shows('En attente d’envoi')).toBe(false);
    screen.unmount();
  }, 20_000);
});

/* ─────────────── her account doors ─────────────── */

const routesDeBase: Route[] = [
  (path) => (path === '/supply-projections' ? { status: 200, json: { offers: [offre], diagnostic: { status: 'ok', refusals: [] } } } : null),
  (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
  (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 404, json: { error: 'not_found' } } : null),
];
async function seed(state: 'pending_access' | 'paused' | 'active'): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify({ accountId: 'rs-7777', name: 'Awa Traoré', state }));
  await expoAccessCodeStore().write(SESSION);
}

describe('her account doors meet the ceiling: the one-minute sentence, the button live, the next step after the minute', () => {
  it('« Valider mon accès »: the ceiling\'s sentence, the door still there and pressable; after the minute « Valider mon accès » opens the app', async () => {
    process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
    await seed('pending_access');
    const p = plafond();
    const etat = { state: 'pending_access' as string };
    const w = wire([
      ...routesDeBase,
      (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, accountId: 'rs-7777', name: 'Awa Traoré', state: etat.state } } : null),
      (path) => {
        if (path !== '/reseller/admission') return null;
        if (p.actif) {
          p.refus.push(path);
          return REFUS_COMPTE;
        }
        etat.state = 'active';
        return { status: 200, json: { ok: true, state: 'active' } };
      },
    ]);
    const screen = await mountApp();
    await attendre(screen, 'Votre accès Shop+');
    await screen.type('SPA-1111-2222-3333-4444', "Votre code d'accès");

    p.actif = true;
    await screen.press('Valider mon accès');
    await screen.settle();
    expect(p.refus, 'the port was called').toEqual(['/reseller/admission']);
    await attendre(screen, TROP_VITE);
    expect(screen.shows('Votre accès Shop+'), 'the tree survived; she is still at the door').toBe(true);
    expect(screen.canPress('Valider mon accès'), 'the act stays').toBe(true);

    p.actif = false;
    await screen.press('Valider mon accès');
    await passerLeDepart(screen);
    for (let i = 0; i < 8 && !screen.canPress('Opportunités'); i += 1) await screen.settle();
    expect(w.calls.filter((c) => c.path === '/reseller/admission')).toHaveLength(2);
    expect(screen.canPress('Opportunités'), `after the minute: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  });

  // PIN EVOLVED (REDESIGN-R4 R62): the pause screen's button reads « Actualiser mon accès ».
  it('« Actualiser mon accès » on the pause screen: the ceiling\'s sentence under the button, the button live; after the minute it opens the app', async () => {
    process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
    await seed('paused');
    const p = plafond();
    const etat = { state: 'paused' as string };
    wire([
      ...routesDeBase,
      (path) => {
        if (path !== '/reseller/session') return null;
        if (p.actif) {
          p.refus.push(path);
          return REFUS_COMPTE;
        }
        return { status: 200, json: { ok: true, accountId: 'rs-7777', name: 'Awa Traoré', state: etat.state } };
      },
    ]);
    const screen = await mountApp();
    await attendre(screen, 'Votre accès est en pause');

    // the founder lifts the pause; her address has asked too much this minute
    etat.state = 'active';
    p.actif = true;
    await screen.press('Actualiser mon accès');
    await attendre(screen, TROP_VITE);
    expect(p.refus.length, 'the check reached the door').toBeGreaterThan(0);
    expect(screen.shows('Votre accès est en pause'), 'the tree survived').toBe(true);
    expect(screen.canPress('Actualiser mon accès'), 'and stays retryable').toBe(true);

    p.actif = false;
    await screen.press('Actualiser mon accès');
    for (let i = 0; i < 8 && !screen.canPress('Opportunités'); i += 1) await screen.settle();
    expect(screen.canPress('Opportunités'), `after the minute: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  });

  it('« Enregistrer » on « Mes informations »: the ceiling\'s sentence, still on the form with her typing; after the minute the save lands', async () => {
    await seed('active');
    const p = plafond();
    const serveur = { name: 'Awa Traoré' };
    const w = wire([
      ...routesDeBase,
      (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, accountId: 'rs-7777', name: serveur.name, state: 'active' } } : null),
      (path, body) => {
        if (path !== '/reseller/profile') return null;
        if (p.actif) {
          p.refus.push(path);
          return REFUS_COMPTE;
        }
        if (typeof body?.['name'] === 'string') serveur.name = body['name'];
        return { status: 200, json: { ok: true, accountId: 'rs-7777', name: serveur.name, email: 'awa@example.bf', phone: '70 11 22 33', state: 'active' } };
      },
    ]);
    const screen = await mountApp();
    await screen.press('Profil');
    for (let i = 0; i < 8 && !screen.canPress('Mes informations'); i += 1) await screen.settle();
    await screen.press('Mes informations');
    await screen.type('Awa Ouédraogo', 'Votre nom');

    p.actif = true;
    await screen.press('Enregistrer');
    await attendre(screen, TROP_VITE);
    expect(p.refus, 'the save reached the door').toEqual(['/reseller/profile']);
    expect(screen.shows("Trop d'essais. Attendez un quart d'heure, puis réessayez."), 'a ceiling is not her password count').toBe(false);
    expect(screen.shows('Mes informations'), 'still on the form').toBe(true);
    expect(screen.canPress('Enregistrer'), 'the act stays').toBe(true);
    const valeurs = screen.tree.root.findAllByType('TextInput' as never).map((i) => String(i.props['value']));
    expect(valeurs, 'her typing is kept').toContain('Awa Ouédraogo');

    p.actif = false;
    await screen.press('Enregistrer');
    await attendre(screen, "C'est enregistré.");
    const sauves = w.calls.filter((c) => c.path === '/reseller/profile' && c.body !== null && Object.keys(c.body).length > 0);
    expect(sauves.at(-1)?.body?.['name']).toBe('Awa Ouédraogo');
    expect(screen.shows('Mon profil'), 'back on the hub').toBe(true);
    screen.unmount();
  });

  it('« Profil » read under the ceiling: the card says the one-minute sentence, never « Pas de réseau »; its « Vérifier à nouveau » reaches her profile after the minute', async () => {
    await seed('active');
    const p = plafond();
    p.actif = true;
    wire([
      ...routesDeBase,
      (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } } : null),
      (path) => {
        if (path !== '/reseller/profile') return null;
        if (p.actif) {
          p.refus.push(path);
          return REFUS_COMPTE;
        }
        return { status: 200, json: { ok: true, accountId: 'rs-7777', name: 'Awa Traoré', email: 'awa@example.bf', phone: '70 11 22 33', state: 'active' } };
      },
    ]);
    const screen = await mountApp();
    await screen.press('Profil');
    await attendre(screen, TROP_VITE);
    expect(p.refus.length, 'the read reached the door and met the ceiling').toBeGreaterThan(0);
    expect(screen.shows('Pas de réseau. Réessayez dès que ça revient.'), 'a ceiling is not a dead network').toBe(false);
    expect(screen.shows('Mon profil'), 'the tree survived; she is on her profile').toBe(true);
    expect(screen.canPress('Vérifier à nouveau'), 'the card keeps its retry').toBe(true);

    p.actif = false;
    await screen.press('Vérifier à nouveau');
    for (let i = 0; i < 8 && !screen.canPress('Mes informations'); i += 1) await screen.settle();
    expect(screen.canPress('Mes informations'), `after the minute her profile is read: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows(TROP_VITE), 'the sentence is gone with the ceiling').toBe(false);
    screen.unmount();
  });
});
