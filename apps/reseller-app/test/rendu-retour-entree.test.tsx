import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — SAISIE-RETOUR-1: the phone's Back on the sign-up and sign-in
 * forms returns to the welcome, and leaves the app only from there ═══
 *
 * A new seller taps « Commencer », types her name, presses Back: the app
 * closed, and on an older Android what she typed went with it. Inside the
 * app, Back already goes back one step (R4-SUITE); the entrance had no Back
 * of its own. Walked here on the mounted App with the gate ARMED:
 *   · Back on the sign-up form → the welcome, the app still open, and what she
 *     typed still in the field when she comes back to it;
 *   · Back on the sign-in form → the welcome;
 *   · Back on the welcome → the phone may leave (the only place it may);
 *   · after her session ended in the middle of a screen, the app keeps that
 *     screen for her return; Back at the entrance must not eat it.
 *
 * The doubles are the ones `rendu-session-vie` certifies against the deployed
 * door (/reseller/session 401 `no_session`, /reseller/login 200 with a fresh
 * `SPS-` session). WHAT IT MAY NEVER CLAIM: appearance — see
 * `test/doubles/react-native.tsx`.
 */

const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const SESSION_NEUVE = 'SPS-NEUF-NEUF-NEUF-NEUF';
const COMPTE = { accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } as const;
const BIENVENUE = 'Votre boutique. Votre avenir.';
const INSCRIPTION = 'Créons votre compte';
const CONNEXION = 'Heureuse de vous revoir';
const FINIE = 'Votre session est finie. Connectez-vous à nouveau pour continuer.';

function routes(etat: { profilMort: boolean; inscription?: Promise<void> }): Route[] {
  return [
    // signup — the REAL door's 200 (as rendu-entree-armee): her account, pending, with the session
    (path, body) =>
      path === '/reseller/signup'
        ? (async () => {
            await etat.inscription;
            return { status: 200, json: { ok: true, accountId: 'rs-7777', name: (body?.['name'] as string) ?? '', state: 'pending_access', session: SESSION } };
          })()
        : null,
    (path) =>
      path === '/supply-projections'
        ? { status: 200, json: { offers: [], diagnostic: { status: 'ok', refusals: [] } } }
        : null,
    (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, ...COMPTE } } : null),
    (path) => (path === '/reseller/login' ? { status: 200, json: { ok: true, ...COMPTE, session: SESSION_NEUVE } } : null),
    (path) =>
      path === '/reseller/profile'
        ? etat.profilMort
          ? { status: 401, json: { ok: false, reason: 'no_session' } }
          : { status: 200, json: { ok: true, ...COMPTE, email: 'awa@example.bf', phone: '70 11 22 33' } }
        : null,
    (path) => (path === '/reseller/ventes' ? { status: 200, json: { ok: true, ventes: [], incomplet: false } } : null),
    (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
  ];
}

async function seedAdmise(): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(COMPTE));
  await expoAccessCodeStore().write(SESSION);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7777' }));
}

/** Press the phone's Back. The double is imported AFTER the mount so it is the instance the App got. */
async function retourTelephone(screen: Screen): Promise<{ quitte: boolean }> {
  const { BackHandler } = await import('./doubles/react-native');
  BackHandler.quitte = false;
  await act(async () => {
    BackHandler.simuler();
  });
  await screen.settle();
  return { quitte: BackHandler.quitte };
}

async function attendre(screen: Screen, fragment: string): Promise<void> {
  for (let i = 0; i < 25 && !screen.shows(fragment); i += 1) await screen.settle();
  expect(screen.shows(fragment), `expected « ${fragment} »; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
}

/** What the field labelled `label` holds — the app's own state, as the field shows it. */
function valeur(screen: Screen, label: string): unknown {
  return screen.tree.root.findAll((n) => (n.type as unknown) === 'TextInput' && n.props['accessibilityLabel'] === label)[0]?.props['value'];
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

describe('SAISIE-RETOUR-1 — the phone’s Back on the entrance forms returns to the welcome', () => {
  it('sign-up form → Back → the welcome, her name still typed; the welcome → Back → the phone may leave', async () => {
    wire(routes({ profilMort: false }));
    const screen = await mountApp();
    await attendre(screen, BIENVENUE);
    await screen.press('Commencer');
    expect(screen.shows(INSCRIPTION)).toBe(true);
    await screen.type('Awa Traoré', 'Votre nom');

    const r1 = await retourTelephone(screen);
    expect(r1.quitte, 'Back on the sign-up form did not close the app').toBe(false);
    expect(screen.shows(BIENVENUE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows(INSCRIPTION)).toBe(false);

    await screen.press('Commencer');
    expect(valeur(screen, 'Votre nom'), 'what she typed is still there').toBe('Awa Traoré');

    await retourTelephone(screen);
    expect(screen.shows(BIENVENUE)).toBe(true);
    const r3 = await retourTelephone(screen);
    expect(r3.quitte, 'from the welcome, the phone may leave').toBe(true);
    screen.unmount();
  }, 30_000);

  it('sign-in form → Back → the welcome, not the phone’s home screen', async () => {
    wire(routes({ profilMort: false }));
    const screen = await mountApp();
    await attendre(screen, BIENVENUE);
    await screen.press('J\'ai déjà un compte');
    expect(screen.shows(CONNEXION)).toBe(true);

    const r = await retourTelephone(screen);
    expect(r.quitte, 'Back on the sign-in form did not close the app').toBe(false);
    expect(screen.shows(BIENVENUE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.canPress('Commencer'), 'and the welcome still leads on').toBe(true);
    screen.unmount();
  }, 30_000);

  it('while her details are on their way, Back waits: the form stays, the app stays, and her account still opens', async () => {
    let lacher: () => void = () => undefined;
    const etat = { profilMort: false, inscription: new Promise<void>((r) => { lacher = r; }) };
    const fils = wire(routes(etat));
    const screen = await mountApp();
    await attendre(screen, BIENVENUE);
    await screen.press('Commencer');
    await screen.type('Awa Traoré', 'Votre nom');
    await screen.type('70112233', 'Votre numéro WhatsApp');
    await screen.type('awa@example.bf', 'Votre email');
    await screen.type('grain-de-nere-77', 'Votre mot de passe (8 lettres ou plus)');
    await screen.press('Créer mon compte');
    await attendre(screen, 'Un instant…');
    expect(fils.calls.some((c) => c.path === '/reseller/signup'), 'CONTROL — her details left the phone').toBe(true);

    const r = await retourTelephone(screen);
    expect(r.quitte, 'Back did not close the app mid-send').toBe(false);
    expect(screen.shows(INSCRIPTION), 'she is still on her form').toBe(true);
    expect(screen.shows(BIENVENUE)).toBe(false);

    await act(async () => {
      lacher();
    });
    await attendre(screen, 'Votre accès Shop+');
    screen.unmount();
  }, 30_000);

  it('her session ended on « Mon profil »: Back at the entrance goes to the welcome, then lets the phone leave, and her screen is still kept for her return', async () => {
    await seedAdmise();
    const etat = { profilMort: true };
    wire(routes(etat));
    const screen = await mountApp();
    await screen.press('Profil');
    await attendre(screen, FINIE);
    expect(screen.shows(CONNEXION)).toBe(true);

    const r = await retourTelephone(screen);
    expect(r.quitte, 'Back at the entrance did not close the app').toBe(false);
    expect(screen.shows(BIENVENUE), `Back was answered by the welcome; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);

    // The welcome is the entrance's first step: Back there is the phone's,
    // never a quiet step back through the screens kept behind it.
    const r2 = await retourTelephone(screen);
    expect(r2.quitte, 'from the welcome the phone may leave, even with her screens kept behind it').toBe(true);
    expect(screen.shows(BIENVENUE)).toBe(true);

    etat.profilMort = false;
    await screen.press('J\'ai déjà un compte');
    await screen.type('awa@example.bf', 'Votre email');
    await screen.type('grain-de-nere-77', 'Votre mot de passe (8 lettres ou plus)');
    await screen.press('Me connecter');
    await attendre(screen, 'Mon profil');
    expect(screen.canPress('Me déconnecter'), 'signed in again, she is back on the screen she was on').toBe(true);
    screen.unmount();
  }, 30_000);
});
