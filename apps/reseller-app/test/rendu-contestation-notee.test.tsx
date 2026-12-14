import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { installAnimationFrame } from './doubles/animation-frame';
import { porteContester, porteVentes, type Livre, type Monde } from './contestation-du-worker';

// PIN EVOLVED (REDESIGN-R4 phase 5a, R49/R53): the « Gains » tab is « Ventes »; « Mes gains » is the switch on its screen.
/**
 * ═══ RENDU-RÉEL — ECRANS-REVENDEUSE-1: her appeal on « Mes gains » reads what the ORDER holds ═══
 *
 * The order keeps her FIRST words and answers any later send of hers with
 * `409 already_contested`. Her screen must say what the order holds, whatever
 * the network did to the answers on the way: walked on the MOUNTED App, only
 * `fetch` faked — the contest door and her sales answered by
 * `contestation-du-worker.ts`, certified to the real Worker — and the network
 * cut by a switch around the fake (a thrown fetch, as RN's client throws):
 *   · the first send reached the order and its answer was lost: her sales are
 *     read again, and the row says « Contestation notée »;
 *   · the read after it was lost too: no answer is said as no answer (never
 *     « pas partie »), with her sentence and « Envoyer »; her retry meets her
 *     own appeal and the screen says it is noted;
 *   · the founder ruled before her tap: the row shows the ruling, never « pas partie »;
 *   · a send that never left: the same « no answer », her sentence, « Envoyer »;
 *   · a REFUSAL whose re-read was lost still says « pas partie ».
 * The four questions: the tree survives each tap; « Envoyer » is there and
 * wired; a failed send leaves her a way to send again; she reaches the noted
 * state. WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const NOM = 'Boutique test';
const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const COMPTE = { accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } as const;

const NOTEE = 'Contestation notée.';
const REFUSEE = 'ce gain ne sera pas versé';
const PAS_PARTIE = 'La contestation n’est pas partie.';
const SANS_REPONSE = 'Pas de réponse pour le moment. Réessayez : si votre contestation est déjà arrivée, elle ne sera pas comptée deux fois.';
const BASE_PHRASE = 'Le numéro de la cliente est le même que le vôtre.';
const CHAMP = 'Dites-nous en une phrase pourquoi cette vente est normale.';
const MOTS = 'Ma cliente a commandé avec mon téléphone.';

const routesCommunes: Route[] = [
  (path) =>
    path === '/supply-projections'
      ? {
          status: 200,
          json: {
            offers: [
              { productVersionId: PV, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000, available: 5, productName: 'Bazin riche', assetRefs: [] as string[], category: 'mode' },
            ],
            diagnostic: { status: 'ok', refusals: [] },
          },
        }
      : null,
  (path) => (path === '/storefronts' ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: NOM, discoverable: true }] as never } : null),
  (path) =>
    /^\/storefronts\/[^/]+$/.test(path)
      ? {
          status: 200,
          json: {
            id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: true, curatedItems: [PV], name: NOM, zone: 'Ouagadougou', category: 'mode',
            createdAt: '2026-08-15T08:00:00.000Z', updatedAt: '2026-08-15T08:00:00.000Z', tagline: '', bio: '',
            cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
          } as never,
        }
      : null,
  (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, ...COMPTE } } : null),
  (path) => (path === '/reseller/profile' ? { status: 200, json: { ok: true, ...COMPTE, email: 'awa@example.bf', phone: '70 11 22 33' } } : null),
];

/** Her held sale: the buyer's number is her own; nothing contested yet. */
function livreTenu(): Livre {
  return {
    ventes: [
      { orderId: 'ord-c-0007', createdAt: '2026-12-02T09:00:00.000Z', resellerNet: 2_500, productVersionId: PV, decision: 'auto_void' },
    ],
    appels: [],
  };
}

/** The network switch: every attempt is recorded HERE (the wire cannot see the ones a dead network ate). */
function reseau(): { mort: boolean; essais: { method: string; path: string }[] } {
  const etat = { mort: false, essais: [] as { method: string; path: string }[] };
  const fil = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit): Promise<Response> => {
    etat.essais.push({ method: init?.method ?? 'GET', path: new URL(input, 'http://shop.test').pathname });
    if (etat.mort) throw new TypeError('Network request failed');
    return fil(input, init);
  }) as typeof fetch;
  return etat;
}
const lectures = (net: ReturnType<typeof reseau>): number =>
  net.essais.filter((e) => e.method === 'GET' && e.path === '/reseller/ventes').length;
const envois = (net: ReturnType<typeof reseau>): number =>
  net.essais.filter((e) => e.method === 'POST' && e.path.endsWith('/contester')).length;

async function seedAdmise(): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(COMPTE));
  await expoAccessCodeStore().write(SESSION);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7777' }));
}

async function moinsDeMouvement(): Promise<void> {
  const rn = await import('react-native');
  rn.AccessibilityInfo.isReduceMotionEnabled = async () => true;
}

async function attendre(screen: Screen, fragment: string): Promise<void> {
  for (let i = 0; i < 25 && !screen.shows(fragment); i += 1) await screen.settle();
  expect(screen.shows(fragment), `expected « ${fragment} »; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
}

async function laisserPasser(screen: Screen): Promise<void> {
  for (let i = 0; i < 10; i += 1) await screen.settle();
}

/** What her field holds now — the sentence she typed must survive a failed send. */
function champ(screen: Screen): string | undefined {
  const f = screen.tree.root.findAllByType('TextInput' as never).find((i) => i.props['placeholder'] === CHAMP);
  return f === undefined ? undefined : (f.props['value'] as string);
}

const montant = (n: number): RegExp =>
  new RegExp(String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s\\u202f\\u00a0]') + '(?:[\\s\\u00a0]| \\| )FCFA');

async function ouvrirSaContestation(livre: Livre, monde: Monde = {}): Promise<{ screen: Screen; net: ReturnType<typeof reseau> }> {
  await seedAdmise();
  await moinsDeMouvement();
  wire([...routesCommunes, porteVentes(livre), porteContester(livre, monde)]);
  const net = reseau();
  const screen = await mountApp();
  for (let i = 0; i < 10 && !screen.canPress('Ventes'); i += 1) await screen.settle();
  await screen.press('Ventes'); await screen.press('Mes gains');
  // PIN EVOLVED (REDESIGN-R4 R54): the held sale's reason and « Contester » are on its own page.
  await attendre(screen, 'Voir pourquoi');
  await screen.press('Voir pourquoi');
  await attendre(screen, BASE_PHRASE);
  await screen.press('Contester');
  await screen.settle();
  await screen.type(MOTS, CHAMP);
  return { screen, net };
}

let desinstaller: () => void = () => {};
beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
  desinstaller = installAnimationFrame();
});
afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
  desinstaller();
});

describe('ECRANS-REVENDEUSE-1 — « Contester » says what the order holds, whatever the network did to the answer', () => {
  it('R1a — the send reached the order and its answer was lost: her sales are read again and the row says « Contestation notée »; never « pas partie »', async () => {
    const livre = livreTenu();
    const { screen, net } = await ouvrirSaContestation(livre, { reponsePerdue: true });
    const avant = lectures(net);
    await screen.press('Envoyer');
    await laisserPasser(screen);

    expect(livre.appels, 'the order holds ONE appeal, her words').toEqual([{ orderId: 'ord-c-0007', texte: MOTS }]);
    expect(lectures(net), 'her sales were read again after the lost answer').toBe(avant + 1);
    await attendre(screen, NOTEE);
    expect(screen.shows(PAS_PARTIE), 'an appeal on record is never « pas partie »').toBe(false);
    expect(screen.canPress('Envoyer'), 'nothing left to send').toBe(false);
    expect(screen.canPress('Contester'), 'no second control').toBe(false);
    expect(envois(net)).toBe(1);
    screen.unmount();
  }, 20_000);

  it('R1b — the answer AND the read after it were lost: « pas de réponse », never « pas partie », with her sentence; her retry meets her own appeal and the screen says it is noted; the order keeps ONE appeal, her first words', async () => {
    const livre = livreTenu();
    let net!: ReturnType<typeof reseau>;
    const monde: Monde = { reponsePerdue: true, apresAppel: () => { net.mort = true; } };
    const ouvert = await ouvrirSaContestation(livre, monde);
    const screen = ouvert.screen;
    net = ouvert.net;
    const avant = lectures(net);
    await screen.press('Envoyer');
    await laisserPasser(screen);

    expect(livre.appels).toHaveLength(1);
    expect(lectures(net), 'her sales were asked again (the dead network ate the read)').toBe(avant + 1);
    await attendre(screen, SANS_REPONSE);
    expect(screen.shows(PAS_PARTIE), 'an answer that never came back is not « pas partie »: it may have arrived').toBe(false);
    expect(champ(screen), 'her sentence is still in the field').toBe(MOTS);
    expect(screen.canPress('Envoyer'), 'a way to send again').toBe(true);

    // ── the network returns; she sends again, with other words ─────────────
    net.mort = false;
    await screen.type('Ma cliente est ma voisine.', CHAMP);
    await screen.press('Envoyer');
    await laisserPasser(screen);

    expect(envois(net), 'two sends left the phone').toBe(2);
    expect(livre.appels, 'the order keeps ONE appeal, her FIRST words').toEqual([{ orderId: 'ord-c-0007', texte: MOTS }]);
    expect(lectures(net), 'and her sales were read again after the retry').toBe(avant + 2);
    await attendre(screen, NOTEE);
    expect(screen.shows(PAS_PARTIE), 'her appeal is on record: never « pas partie » again').toBe(false);
    expect(screen.canPress('Envoyer')).toBe(false);
    expect(screen.canPress('Contester')).toBe(false);
    screen.unmount();
  }, 20_000);

  it('R1c — the founder ruled « violation » before her tap: the row shows the ruling, never « pas partie », no control', async () => {
    const livre = livreTenu();
    const { screen, net } = await ouvrirSaContestation(livre);
    livre.ventes[0]!.resolution = 'violation';
    const avant = lectures(net);
    await screen.press('Envoyer');
    await laisserPasser(screen);

    expect(livre.appels, 'the order took nothing').toEqual([]);
    expect(lectures(net), 'her sales were read again after the refusal').toBe(avant + 1);
    await attendre(screen, REFUSEE);
    expect(screen.shows(PAS_PARTIE)).toBe(false);
    expect(screen.canPress('Envoyer')).toBe(false);
    expect(screen.canPress('Contester')).toBe(false);
    screen.unmount();
  }, 20_000);

  it('R1c — the founder ruled « clear » before her tap: the sale is ordinary locked money again, never « pas partie »', async () => {
    const livre = livreTenu();
    const { screen, net } = await ouvrirSaContestation(livre);
    livre.ventes[0]!.resolution = 'clear';
    const avant = lectures(net);
    await screen.press('Envoyer');
    await laisserPasser(screen);

    expect(lectures(net)).toBe(avant + 1);
    // PIN EVOLVED (R54): its page says the sale is no longer under a check, and « Mes gains » carries it as locked money.
    await attendre(screen, 'n’est plus en vérification');
    expect(screen.shows(BASE_PHRASE), 'no longer on the held rung').toBe(false);
    expect(screen.shows(PAS_PARTIE)).toBe(false);
    expect(screen.canPress('Contester')).toBe(false);
    await screen.press('Retour');
    for (let i = 0; i < 40 && !montant(2_500).test(screen.texts().join(' | ')); i += 1) await screen.settle();
    expect(screen.texts().join(' | '), 'her net is locked money again').toMatch(montant(2_500));
    expect(screen.canPress('Voir pourquoi'), 'no held sale left to open').toBe(false);
    screen.unmount();
  }, 20_000);

  it('R1d — a send with no answer at all: « pas de réponse », never « pas partie », her sentence, « Envoyer »; the order holds nothing; once the network is back her send is noted', async () => {
    const livre = livreTenu();
    const { screen, net } = await ouvrirSaContestation(livre);
    net.mort = true;
    await screen.press('Envoyer');
    await laisserPasser(screen);

    expect(livre.appels, 'nothing reached the order').toEqual([]);
    await attendre(screen, SANS_REPONSE);
    expect(screen.shows(PAS_PARTIE), 'the phone cannot know it did not arrive: never « pas partie »').toBe(false);
    expect(champ(screen), 'her sentence is still in the field').toBe(MOTS);
    expect(screen.canPress('Envoyer')).toBe(true);

    net.mort = false;
    await screen.press('Envoyer');
    await laisserPasser(screen);
    expect(livre.appels).toEqual([{ orderId: 'ord-c-0007', texte: MOTS }]);
    await attendre(screen, NOTEE);
    expect(screen.shows(PAS_PARTIE)).toBe(false);
    expect(screen.shows(SANS_REPONSE)).toBe(false);
    screen.unmount();
  }, 20_000);

  it('R1e — a REFUSAL whose re-read was lost still says « pas partie », never « pas de réponse »; once the network is back the row shows why', async () => {
    const livre = livreTenu();
    await seedAdmise();
    await moinsDeMouvement();
    let net!: ReturnType<typeof reseau>;
    const porte = porteContester(livre);
    // the network dies right after the door's FIRST answer: her quiet re-read is lost
    let coupe = false;
    const puisCoupe: Route = (path, body, search) => {
      const r = porte(path, body, search);
      if (r !== null && !coupe) {
        coupe = true;
        net.mort = true;
      }
      return r;
    };
    wire([...routesCommunes, porteVentes(livre), puisCoupe]);
    net = reseau();
    const screen = await mountApp();
    for (let i = 0; i < 10 && !screen.canPress('Ventes'); i += 1) await screen.settle();
    await screen.press('Ventes'); await screen.press('Mes gains');
    await attendre(screen, 'Voir pourquoi');
    await screen.press('Voir pourquoi');
    await attendre(screen, BASE_PHRASE);
    await screen.press('Contester');
    await screen.settle();
    await screen.type(MOTS, CHAMP);
    livre.ventes[0]!.resolution = 'violation';
    const avant = lectures(net);
    await screen.press('Envoyer');
    await laisserPasser(screen);

    expect(livre.appels, 'the order took nothing').toEqual([]);
    expect(lectures(net), 'her sales were asked again (the dead network ate the read)').toBe(avant + 1);
    await attendre(screen, PAS_PARTIE);
    expect(screen.shows(SANS_REPONSE), 'a refusal is an answer').toBe(false);
    expect(champ(screen), 'her sentence is still in the field').toBe(MOTS);
    expect(screen.canPress('Envoyer'), 'a way to send again').toBe(true);

    net.mort = false;
    await screen.press('Envoyer');
    await laisserPasser(screen);
    await attendre(screen, REFUSEE);
    expect(screen.canPress('Envoyer')).toBe(false);
    screen.unmount();
  }, 20_000);
});
