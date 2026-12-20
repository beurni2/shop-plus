import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — SESSION-LECTURES-1: Opportunités and Boutique notice that
 * her session ended ═══
 *
 * She changed her password on another phone. On this one, « Mes ventes » and
 * « Mon profil » already took the service's « not signed in » answer as the
 * reason to ask whether her session is over (SESSION-VIE-1), but the products
 * read and her shop read did not: both showed « could not be read, try again »
 * for ever. Now the same road is taken from both: the answer is a reason to
 * ASK, the session read is the word, and the entrance says why.
 *
 * The doubles are certified against the deployed service: a dead session on
 * `/supply-projections` and on `/storefronts/{id}` is ONE identical 401
 * `{ error: 'unauthorized' }` (worker/auth.ts `unauthorized()`, ACCES-ARME-2),
 * and `/reseller/session` answers 401 `no_session` for a revoked session.
 * WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const COMPTE = { accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } as const;
const FINIE = 'Votre session est finie. Connectez-vous à nouveau pour continuer.';

interface Livre {
  sessionMorte: boolean;
  offresMortes: boolean;
  boutiqueMorte: boolean;
  sessionsLues: number;
}

const BOUTIQUE = {
  id: 'SF', resellerId: 'rs-7777', slug: 'boutique-7777', discoverable: true, curatedItems: [],
  name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
  createdAt: '2026-09-12T08:00:00.000Z', updatedAt: '2026-09-12T08:00:00.000Z',
  tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
  sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
};

function routes(livre: Livre): Route[] {
  return [
    (path) => {
      if (path !== '/supply-projections') return null;
      return livre.offresMortes
        ? { status: 401, json: { error: 'unauthorized' } }
        : { status: 200, json: { offers: [], diagnostic: { status: 'ok', refusals: [] } } };
    },
    (path) => {
      if (path !== '/reseller/session') return null;
      livre.sessionsLues += 1;
      return livre.sessionMorte ? { status: 401, json: { ok: false, reason: 'no_session' } } : { status: 200, json: { ok: true, ...COMPTE } };
    },
    (path) => (path === '/reseller/ventes' ? { status: 200, json: { ok: true, ventes: [], incomplet: false } } : null),
    (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
    (path) => {
      if (!/^\/storefronts\/[^/]+$/.test(path)) return null;
      return livre.boutiqueMorte ? { status: 401, json: { error: 'unauthorized' } } : { status: 200, json: BOUTIQUE as never };
    },
  ];
}

async function seedAdmise(): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(COMPTE));
  await expoAccessCodeStore().write(SESSION);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7777' }));
}

async function attendre(screen: Screen, fragment: string): Promise<void> {
  for (let i = 0; i < 25 && !screen.shows(fragment); i += 1) await screen.settle();
  expect(screen.shows(fragment), `expected « ${fragment} »; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
}

async function ouverte(livre: Livre): Promise<Screen> {
  await seedAdmise();
  wire(routes(livre));
  const screen = await mountApp();
  for (let i = 0; i < 25 && !screen.canPress('Opportunités'); i += 1) await screen.settle();
  expect(screen.canPress('Opportunités'), 'CONTROL — her app opened on a live session').toBe(true);
  return screen;
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
});

describe('SESSION-LECTURES-1 — a « not signed in » answer on her products or her shop asks whether her session ended', () => {
  it('Opportunités: the products read is refused and the session read says it is over → the entrance, saying why', async () => {
    const livre: Livre = { sessionMorte: false, offresMortes: false, boutiqueMorte: false, sessionsLues: 0 };
    const screen = await ouverte(livre);
    const avant = livre.sessionsLues;
    livre.sessionMorte = true;
    livre.offresMortes = true;
    await screen.press('Opportunités');
    await attendre(screen, FINIE);
    expect(livre.sessionsLues, 'the session read was asked after the refusal').toBeGreaterThan(avant);
    expect(screen.shows('Me connecter'), 'the way back in is there').toBe(true);
    expect(screen.canPress('Opportunités'), 'no app shell behind a dead session').toBe(false);
    screen.unmount();
  }, 30_000);

  it('Boutique: her shop read is refused and the session read says it is over → the entrance, saying why', async () => {
    const livre: Livre = { sessionMorte: false, offresMortes: false, boutiqueMorte: false, sessionsLues: 0 };
    const screen = await ouverte(livre);
    const avant = livre.sessionsLues;
    livre.sessionMorte = true;
    livre.boutiqueMorte = true;
    await screen.press('Boutique');
    await attendre(screen, FINIE);
    expect(livre.sessionsLues, 'the session read was asked after the refusal').toBeGreaterThan(avant);
    expect(screen.shows('Me connecter')).toBe(true);
    screen.unmount();
  }, 30_000);

  it('CONTROL — the products read is refused but the session read says she is still in: she stays in', async () => {
    const livre: Livre = { sessionMorte: false, offresMortes: false, boutiqueMorte: false, sessionsLues: 0 };
    const screen = await ouverte(livre);
    const avant = livre.sessionsLues;
    livre.offresMortes = true;
    await screen.press('Opportunités');
    for (let i = 0; i < 10; i += 1) await screen.settle();
    expect(livre.sessionsLues, 'the session read was asked').toBeGreaterThan(avant);
    expect(screen.shows(FINIE)).toBe(false);
    expect(screen.canPress('Opportunités'), 'her app stands').toBe(true);
    screen.unmount();
  }, 30_000);
});
