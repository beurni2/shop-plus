import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — the day is full: the entrance says « demain », never
 * « réseau », never « un quart d'heure » ═══
 *
 * The accounts book takes at most a hundred new accounts a UTC day (founder,
 * 2026-12-09) and answers the next one `429 { ok:false,
 * reason:'too_many_signups_today' }`. The four questions, on the mounted App
 * with the gate ARMED:
 *   · did the tree survive the tap — the 429 lands and the entrance stands;
 *   · is the act still pressable — « Créer mon compte » fires again;
 *   · does she hear the truth — « Réessayez demain »: not the minute's
 *     sentence, not the quarter hour's, not the network's;
 *   · can she reach the next step — with an account she already has,
 *     « Me connecter » takes her past the entrance to the code door.
 *
 * The fake answers what the real door answers, proven on the built Worker in
 * `services/storefront-service/test/inscriptions-du-jour.e2e.test.ts`.
 *
 * WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const JOUR_PLEIN = "Beaucoup d'inscriptions aujourd'hui. Réessayez demain.";
const TROP_VITE = "Trop de demandes d'un coup. Dans une minute, ça repart.";
const TROP = "Trop d'essais. Attendez un quart d'heure, puis réessayez.";
const PORTE_COMPTE = 'Créer mon compte';
const CONNECTER = 'Me connecter';
const PORTE_ADMISSION = 'Votre accès Shop+';
const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';

function routes(): Route[] {
  return [
    (path) => (path === '/supply-projections' ? { status: 200, json: { offers: [], diagnostic: { status: 'ok', refusals: [] } } } : null),
    // the REAL door's answer once the day holds a hundred new accounts (reseller-accounts-do.ts)
    (path) => (path === '/reseller/signup' ? { status: 429, json: { ok: false, reason: 'too_many_signups_today' } } : null),
    // login — the REAL door's 200: her account, still waiting for its code, with the session
    (path) =>
      path === '/reseller/login'
        ? { status: 200, json: { ok: true, accountId: 'rs-7777', name: 'Awa', state: 'pending_access', session: SESSION } }
        : null,
    (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, accountId: 'rs-7777', name: 'Awa', state: 'pending_access' } } : null),
  ];
}

/** His phone today: a device-era identity, no account anywhere. */
async function seedTelephone(): Promise<void> {
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '4242' }));
}

async function attendre(screen: Screen, fragment: string): Promise<void> {
  for (let i = 0; i < 25 && !screen.shows(fragment); i += 1) await screen.settle();
  expect(screen.shows(fragment), `expected « ${fragment} »; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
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

describe('the day is full — the entrance says « demain »', () => {
  it('a sign-up on a full day: « Réessayez demain », the tree stands, the act fires again; with an account she has, « Me connecter » takes her to the code door', async () => {
    await seedTelephone();
    const fils = wire(routes());
    const screen = await mountApp();
    await screen.press('Commencer'); // REDESIGN-R4 phase 1 — the welcome (R01) comes first on a fresh phone
    expect(screen.shows(PORTE_COMPTE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);

    await screen.type('Awa Traoré', 'Votre nom');
    await screen.type('70 00 00 00', 'Votre numéro WhatsApp');
    await screen.type('awa@example.bf', 'Votre email');
    await screen.type('motdepasse', 'Votre mot de passe (8 lettres ou plus)');
    await screen.press(PORTE_COMPTE);
    await attendre(screen, JOUR_PLEIN);
    expect(fils.calls.filter((c) => c.path === '/reseller/signup').length, 'the sign-up left the phone').toBe(1);
    expect(screen.shows('Pas de réseau'), 'never the network sentence on a working wire').toBe(false);
    expect(screen.shows(TROP_VITE), 'not the minute').toBe(false);
    expect(screen.shows(TROP), 'not the quarter hour').toBe(false);
    expect(screen.canPress(PORTE_COMPTE)).toBe(true);
    await screen.press(PORTE_COMPTE);
    await screen.settle();
    expect(fils.calls.filter((c) => c.path === '/reseller/signup').length).toBe(2);

    await screen.press(CONNECTER);
    await screen.settle();
    await screen.type('awa@example.bf', 'Votre email');
    await screen.type('motdepasse', 'Votre mot de passe');
    await screen.press(CONNECTER);
    await attendre(screen, PORTE_ADMISSION);
    expect(fils.calls.filter((c) => c.path === '/reseller/login').length).toBe(1);
    screen.unmount();
  });
});
