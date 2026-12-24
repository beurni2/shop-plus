import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen, type Wire } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — MOT-DE-PASSE-OUBLIE-1: a seller who forgot her password
 * gets back into her own shop, from the entrance, on the mounted App ═══
 *
 * She asks the Shop+ team for a code, the team calls the number of her account
 * to give it, and the entrance takes that code with the password she wants
 * from now on. Walked here with the gate ARMED:
 *   · the road is on the sign-in form, and her email comes along;
 *   · the act sleeps until the three fields are filled, then POSTs exactly
 *     what she typed, and she is IN: the new session is on the phone and her
 *     sales are read with it;
 *   · a refused code has its own sentence, keeps what she typed, and fires
 *     again; the ceiling, a dead network and a refused password each say their
 *     own name;
 *   · the phone's Back returns to the sign-in form, and waits while her code
 *     is on its way;
 *   · a new password opens no closed door: a paused account lands on the
 *     pause, an account never admitted on the admission code.
 *
 * The doubles carry the real door's answers (`/reseller/recover`: 200 with the
 * account and a fresh `SPS-` session, 401 `bad_code`, 400 `bad_field` naming
 * `newPassword`, 429 `too_many_requests`), certified on the built Worker in
 * `services/storefront-service/test/mot-de-passe-oublie.e2e.test.ts`, which
 * also drives this app's own port against it.
 *
 * WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const SESSION_NEUVE = 'SPS-NEUF-NEUF-NEUF-NEUF';
const COMPTE = { accountId: 'rs-7777', name: 'Awa Traoré' } as const;
const CODE = 'SPM-ABCD-EFGH-JKMN-PQRS';
const NOUVEAU = 'nouveau-mil-44';

const BIENVENUE = 'Votre boutique. Votre avenir.';
const CONNEXION = 'Heureuse de vous revoir';
const OUBLIE = 'Mot de passe oublié ?';
const TITRE = 'Retrouvons votre compte';
const CHAMP_EMAIL = 'Votre email';
const CHAMP_CODE = 'Code de récupération';
const CHAMP_MDP = 'Nouveau mot de passe (8 lettres ou plus)';
const VALIDER = 'Valider et entrer';
const REFUSE =
  "Ce code ne marche pas. Vérifiez l'email et le code, ou demandez-en un nouveau. Si vous l'avez déjà utilisé, connectez-vous avec votre nouveau mot de passe.";

type Reponse = { status: number; json: Record<string, unknown> };
const entree = (state: string): Reponse => ({ status: 200, json: { ok: true, ...COMPTE, state, session: SESSION_NEUVE } });
const refus = (status: number, reason: string, field?: string): Reponse => ({
  status,
  json: { ok: false, reason, ...(field === undefined ? {} : { field }) },
});

function routes(porte: { recover: () => Reponse | Promise<Reponse>; etat?: string; sessionMorte?: boolean }): Route[] {
  return [
    (path) => (path === '/supply-projections' ? { status: 200, json: { offers: [], diagnostic: { status: 'ok', refusals: [] } } } : null),
    (path) => (path === '/reseller/recover' ? porte.recover() : null),
    (path) =>
      path === '/reseller/session'
        ? porte.sessionMorte === true
          ? refus(401, 'no_session')
          : { status: 200, json: { ok: true, ...COMPTE, state: porte.etat ?? 'active' } }
        : null,
    (path) => (path === '/reseller/ventes' ? { status: 200, json: { ok: true, ventes: [], incomplet: false } } : null),
    (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
  ];
}

async function attendre(screen: Screen, fragment: string): Promise<void> {
  for (let i = 0; i < 25 && !screen.shows(fragment); i += 1) await screen.settle();
  expect(screen.shows(fragment), `expected « ${fragment} »; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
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

/** The field labelled `label`, as the app shows it. */
function champ(screen: Screen, label: string): Record<string, unknown> | undefined {
  return screen.tree.root.findAll((n) => (n.type as unknown) === 'TextInput' && n.props['accessibilityLabel'] === label)[0]?.props;
}

const envois = (fils: Wire) => fils.calls.filter((c) => c.path === '/reseller/recover');

/** From a fresh phone to the recovery form, her email typed where she tried to sign in. */
async function versRecuperation(): Promise<Screen> {
  const screen = await mountApp();
  await attendre(screen, BIENVENUE);
  await screen.press("J'ai déjà un compte");
  await screen.type('awa@example.bf', CHAMP_EMAIL);
  await screen.press(OUBLIE);
  return screen;
}

async function remplir(screen: Screen, code = CODE, mdp = NOUVEAU): Promise<void> {
  await screen.type(code, CHAMP_CODE);
  await screen.type(mdp, CHAMP_MDP);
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

describe('MOT-DE-PASSE-OUBLIE-1 — the way back into her shop, driven', () => {
  it('sign-in → « Mot de passe oublié ? » → who gives the code is said, her email came along → code + new password → she is in, with the new session', async () => {
    const fils = wire(routes({ recover: () => entree('active') }));
    const screen = await versRecuperation();
    expect(screen.shows(TITRE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    // What happens next is stated before she types anything: who gives the code, how, and what stays hers.
    expect(screen.shows("Demandez un code à l'équipe Shop+. Elle vous appelle sur le numéro de votre compte pour vous le donner.")).toBe(true);
    expect(screen.shows('Votre boutique et vos ventes restent là. Sur vos autres téléphones, il faudra vous reconnecter.')).toBe(true);
    expect(champ(screen, CHAMP_EMAIL)?.['value'], 'the email she had typed came along').toBe('awa@example.bf');

    // The act sleeps until the code is there and the new password has its eight letters.
    expect(screen.canPress(VALIDER)).toBe(false);
    await screen.type(NOUVEAU, CHAMP_MDP);
    expect(screen.canPress(VALIDER), 'no code yet').toBe(false);
    await screen.type(CODE, CHAMP_CODE);
    expect(screen.canPress(VALIDER)).toBe(true);
    await screen.type('1234567', CHAMP_MDP);
    expect(screen.canPress(VALIDER), 'seven letters are not eight').toBe(false);
    await screen.type(NOUVEAU, CHAMP_MDP);
    await screen.press(VALIDER);
    await screen.settle();

    // The door heard exactly the three things she typed, once.
    expect(envois(fils).map((c) => ({ method: c.method, body: c.body }))).toEqual([
      { method: 'POST', body: { email: 'awa@example.bf', code: CODE, newPassword: NOUVEAU } },
    ]);
    // She is IN: the entrance is gone, the app stands.
    expect(screen.shows(TITRE)).toBe(false);
    expect(screen.canPress('Opportunités'), `after: ${JSON.stringify(screen.texts())}`).toBe(true);
    // The phone keeps the NEW session, and her sales are read with it.
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    expect(await expoAccessCodeStore().read()).toBe(SESSION_NEUVE);
    const ventes = fils.calls.filter((c) => c.path === '/reseller/ventes');
    expect(ventes.length).toBeGreaterThan(0);
    expect(new Set(ventes.map((c) => c.auth))).toEqual(new Set([`Bearer ${SESSION_NEUVE}`]));
    screen.unmount();
  }, 30_000);

  it('a refused code says so in its own words, keeps what she typed, and the act fires again', async () => {
    let bon = false;
    const fils = wire(routes({ recover: () => (bon ? entree('active') : refus(401, 'bad_code')) }));
    const screen = await versRecuperation();
    await remplir(screen, 'SPM-ABCD-EFGH-JKMN-PQRT');
    await screen.press(VALIDER);
    await attendre(screen, REFUSE);
    expect(screen.shows('mot de passe incorrect'), 'never the sign-in’s sentence').toBe(false);
    expect(screen.shows('Pas de réseau')).toBe(false);
    expect(champ(screen, CHAMP_EMAIL)?.['value']).toBe('awa@example.bf');
    expect(champ(screen, CHAMP_CODE)?.['value']).toBe('SPM-ABCD-EFGH-JKMN-PQRT');
    expect(champ(screen, CHAMP_MDP)?.['value']).toBe(NOUVEAU);

    bon = true;
    await screen.type(CODE, CHAMP_CODE);
    expect(screen.canPress(VALIDER)).toBe(true);
    await screen.press(VALIDER);
    await screen.settle();
    expect(envois(fils).map((c) => c.body?.['code'])).toEqual(['SPM-ABCD-EFGH-JKMN-PQRT', CODE]);
    expect(screen.canPress('Opportunités'), `after: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  }, 30_000);

  it('the code was taken and the answer got lost on the way: pressed again it is spent, and she is told the way that works — her new password on the sign-in form', async () => {
    let prise = false;
    const fils = wire([
      (path) =>
        path === '/reseller/login'
          ? { status: 200, json: { ok: true, ...COMPTE, state: 'active', session: SESSION_NEUVE } }
          : null,
      ...routes({
        recover: () => {
          if (prise) return refus(401, 'bad_code');
          prise = true;
          return Promise.reject(new Error('the answer never came back'));
        },
      }),
    ]);
    const screen = await versRecuperation();
    await remplir(screen);
    await screen.press(VALIDER);
    await attendre(screen, 'Pas de réseau. Réessayez dès que ça revient.');
    await screen.press(VALIDER);
    await attendre(screen, REFUSE);
    expect(envois(fils)).toHaveLength(2);

    await screen.press('Revenir à la connexion');
    expect(screen.shows(CONNEXION), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.type(NOUVEAU, 'Votre mot de passe (8 lettres ou plus)');
    await screen.press('Me connecter');
    await screen.settle();
    expect(fils.calls.filter((c) => c.path === '/reseller/login').map((c) => c.body)).toEqual([
      { email: 'awa@example.bf', password: NOUVEAU },
    ]);
    expect(screen.canPress('Opportunités'), `after: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  }, 30_000);

  it('the ceiling says « dans une minute », a dead network says « réseau », a refused password names its field and takes the cursor there', async () => {
    let reponse: () => Reponse | Promise<Reponse> = () => refus(429, 'too_many_requests');
    wire(routes({ recover: () => reponse() }));
    const screen = await versRecuperation();
    await remplir(screen);
    await screen.press(VALIDER);
    await attendre(screen, "Trop de demandes d'un coup. Dans une minute, ça repart.");
    expect(screen.shows(REFUSE)).toBe(false);

    reponse = () => Promise.reject(new Error('no network'));
    await screen.press(VALIDER);
    await attendre(screen, 'Pas de réseau. Réessayez dès que ça revient.');
    expect(screen.shows(REFUSE)).toBe(false);

    reponse = () => refus(400, 'bad_field', 'newPassword');
    await screen.press(VALIDER);
    await attendre(screen, `Vérifiez « ${CHAMP_MDP} », puis réessayez.`);
    const { TextInput } = await import('./doubles/react-native');
    expect(TextInput.focused[TextInput.focused.length - 1], 'the cursor goes to the field the book named').toBe(CHAMP_MDP);
    expect(screen.canPress(VALIDER), 'every refusal leaves the act alive').toBe(true);
    screen.unmount();
  }, 30_000);

  it('the phone’s Back returns to the sign-in form, then to the welcome; while her code is on its way, Back waits', async () => {
    let lacher!: () => void;
    const tenue = new Promise<void>((r) => {
      lacher = r;
    });
    const fils = wire(routes({
      recover: async () => {
        await tenue;
        return refus(401, 'bad_code');
      },
    }));
    const screen = await versRecuperation();
    const r1 = await retourTelephone(screen);
    expect(r1.quitte, 'Back on the recovery form did not close the app').toBe(false);
    expect(screen.shows(CONNEXION), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows(TITRE)).toBe(false);
    expect(champ(screen, CHAMP_EMAIL)?.['value'], 'her email is still typed').toBe('awa@example.bf');

    await screen.press(OUBLIE);
    await remplir(screen);
    await screen.press(VALIDER);
    const r2 = await retourTelephone(screen);
    expect(r2.quitte).toBe(false);
    expect(screen.shows(TITRE), 'her code is on its way: Back waits').toBe(true);
    expect(screen.canPress('Revenir à la connexion'), 'and so does the link back').toBe(false);
    expect(envois(fils)).toHaveLength(1);
    lacher();
    await attendre(screen, REFUSE);

    // Back again, and the refusal of the code does not follow her onto the sign-in form.
    await retourTelephone(screen);
    expect(screen.shows(CONNEXION)).toBe(true);
    expect(screen.shows(REFUSE)).toBe(false);
    const r3 = await retourTelephone(screen);
    expect(r3.quitte).toBe(false);
    expect(screen.shows(BIENVENUE)).toBe(true);
    const r4 = await retourTelephone(screen);
    expect(r4.quitte, 'from the welcome, the phone may leave').toBe(true);
    screen.unmount();
  }, 30_000);

  it('« Revenir à la connexion » leads back to the sign-in form, and the road is not offered to someone creating an account', async () => {
    wire(routes({ recover: () => entree('active') }));
    const screen = await versRecuperation();
    await screen.press('Revenir à la connexion');
    expect(screen.shows(CONNEXION), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.canPress(OUBLIE)).toBe(true);
    // While her sign-in is on its way the road waits, or its refusal would land on the wrong form.
    let repondre!: () => void;
    const tenue = new Promise<void>((r) => {
      repondre = r;
    });
    wire([
      (path) =>
        path === '/reseller/login'
          ? tenue.then(() => refus(401, 'bad_credentials'))
          : null,
    ]);
    await screen.type('pas-le-bon-mot', 'Votre mot de passe (8 lettres ou plus)');
    await screen.press('Me connecter');
    expect(screen.canPress(OUBLIE)).toBe(false);
    repondre();
    await attendre(screen, 'Email ou mot de passe incorrect. Vérifiez et réessayez.');
    expect(screen.canPress(OUBLIE), 'a refused sign-in is when she needs it').toBe(true);
    await screen.press('Je suis nouvelle ici');
    expect(screen.shows('Créons votre compte')).toBe(true);
    expect(screen.canPress(OUBLIE), 'an account that does not exist has no forgotten password').toBe(false);
    screen.unmount();
  }, 30_000);

  it('the new password is masked until she asks to see it', async () => {
    wire(routes({ recover: () => entree('active') }));
    const screen = await versRecuperation();
    await remplir(screen);
    expect(champ(screen, CHAMP_MDP)?.['secureTextEntry']).toBe(true);
    await screen.press('Voir');
    expect(champ(screen, CHAMP_MDP)?.['secureTextEntry']).toBe(false);
    await screen.press('Cacher');
    expect(champ(screen, CHAMP_MDP)?.['secureTextEntry']).toBe(true);
    screen.unmount();
  }, 30_000);

  it('a new password opens no closed door: a paused account lands on the pause, one never admitted on the admission code', async () => {
    wire(routes({ recover: () => entree('paused'), etat: 'paused' }));
    const pause = await versRecuperation();
    await remplir(pause);
    await pause.press(VALIDER);
    await attendre(pause, 'Votre accès est en pause');
    expect(pause.canPress('Opportunités')).toBe(false);
    pause.unmount();

    vi.resetModules();
    resetFiles();
    wire(routes({ recover: () => entree('pending_access'), etat: 'pending_access' }));
    const attente = await versRecuperation();
    await remplir(attente);
    await attente.press(VALIDER);
    await attendre(attente, 'Votre accès Shop+');
    expect(attente.canPress('Opportunités')).toBe(false);
    attente.unmount();
  }, 30_000);

  it('her session ended on this phone: the entrance opens on the sign-in, and the road is there', async () => {
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    const { expoIdentityStore } = await import('../src/identity/expoStore');
    await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify({ ...COMPTE, state: 'active' }));
    await expoAccessCodeStore().write(SESSION);
    await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7777' }));
    const fils = wire(routes({ recover: () => entree('active'), sessionMorte: true }));
    const screen = await mountApp();
    await attendre(screen, 'Votre session est finie. Connectez-vous à nouveau pour continuer.');
    await screen.press(OUBLIE);
    expect(screen.shows(TITRE)).toBe(true);
    expect(screen.shows('Votre session est finie'), 'the sentence belongs to the sign-in form').toBe(false);
    await remplir(screen);
    expect(screen.canPress(VALIDER), 'no email typed on this phone yet').toBe(false);
    await screen.type('awa@example.bf', CHAMP_EMAIL);
    await screen.press(VALIDER);
    await screen.settle();
    expect(envois(fils)).toHaveLength(1);
    expect(screen.canPress('Opportunités'), `after: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  }, 30_000);
});
