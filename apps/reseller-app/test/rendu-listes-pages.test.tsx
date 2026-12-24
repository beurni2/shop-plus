import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen, type Wire } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { installAnimationFrame } from './doubles/animation-frame';
import { curseur, pagesDuWorker, ventes } from './ventes-du-worker';

// PIN EVOLVED (REDESIGN-R4 phase 5a, R49/R53): the « Gains » tab is « Ventes »; « Mes gains » is the switch on its screen.
/**
 * ═══ RENDU-RÉEL — every sale reaches « Mes ventes » and « Mes gains », a page at a time ═══
 *
 * Walked on the MOUNTED App (no app code stubbed; only `fetch` faked). The
 * `/reseller/ventes` route is `./ventes-du-worker.ts`, which answers the way
 * `storefront-service`'s real Worker does, page for page — CERTIFIED there,
 * module and real Worker side by side, by
 * `services/storefront-service/test/listes-pages.e2e.test.ts` (« the walk's
 * stand-in answers the shape the real Worker answers »).
 * The walks: 45 sales are all on both screens with the whole total; a list
 * longer than her app reads says it shows her most recent ones — never that
 * something could not be read; a page lost on the way shows the honest
 * offline state, never a shorter list; and the next step stays reachable.
 * WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const NOM = 'Boutique test';
const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const COMPTE = { accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } as const;

const PAYEE = 'PAYÉE';
const VENTES_INCOMPLET = "Cette liste n'est pas complète.";
const GAINS_INCOMPLET = "Nous n'avons pas pu tout lire.";
const HORS_LIGNE = "Vos ventes n'ont pas pu être lues.";
const RECHARGER = 'Actualiser mes ventes';
const plafondVentes = (n: number): string => `Voici vos ${n} ventes les plus récentes. Les plus anciennes ne sont pas dans cette liste.`;
const plafondGains = (n: number): string => `Ces montants comptent vos ${n} ventes les plus récentes. Les plus anciennes ne sont pas comptées ici.`;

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

async function seedAdmise(): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(COMPTE));
  await expoAccessCodeStore().write(SESSION);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7777' }));
}

async function attendre(screen: Screen, fragment: string): Promise<void> {
  for (let i = 0; i < 60 && !screen.shows(fragment); i += 1) await screen.settle();
  expect(screen.shows(fragment), `expected « ${fragment} »; on screen: ${JSON.stringify(screen.texts().slice(0, 40))}`).toBe(true);
}

/** A franc figure as the screen prints it, whatever space it groups with. */
const montant = (n: number): RegExp =>
  new RegExp(String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s\\u202f\\u00a0]') + '(?:[\\s\\u00a0]| \\| )FCFA');

const combien = (lu: string, mot: string): number => lu.split(mot).length - 1;

/** « Mes gains », its hero figure painted. */
async function surMesGains(screen: Screen, total: number): Promise<string> {
  for (let i = 0; i < 20 && !screen.canPress('Ventes'); i += 1) await screen.settle();
  await screen.press('Ventes'); await screen.press('Mes gains');
  await attendre(screen, 'Gain réservé pour vous');
  for (let i = 0; i < 60 && !montant(total).test(screen.texts().join(' | ')); i += 1) await screen.settle();
  const lu = screen.texts().join(' | ');
  expect(lu, `the hero carries ${total} FCFA`).toMatch(montant(total));
  return lu;
}

/** Home → « Toutes mes ventes » → « Mes ventes », until `pret` reads true on what is painted. */
async function surMesVentes(screen: Screen, pret: (lu: string) => boolean): Promise<string> {
  for (let i = 0; i < 20 && !screen.canPress('Toutes mes ventes'); i += 1) await screen.settle();
  expect(screen.canPress('Toutes mes ventes'), 'home, with the way to « Mes ventes »').toBe(true);
  await screen.press('Toutes mes ventes');
  for (let i = 0; i < 60 && !pret(screen.texts().join(' | ')); i += 1) await screen.settle();
  const lu = screen.texts().join(' | ');
  expect(screen.canPress('Toutes mes ventes'), 'this is « Mes ventes », not home still').toBe(false);
  return lu;
}

const sesLectures = (w: Wire) => w.calls.filter((c) => c.path === '/reseller/ventes');

let desinstaller: () => void = () => {};
async function moinsDeMouvement(): Promise<void> {
  const rn = await import('react-native');
  rn.AccessibilityInfo.isReduceMotionEnabled = async () => true;
}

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

describe('her sales, a page at a time — every one reaches both screens', () => {
  it('45 sales: « Mes gains » carries the whole 112 500 FCFA, « Mes ventes » lists all 45, and neither says anything is missing', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const w = wire([...routesCommunes, pagesDuWorker(ventes(45))]);
    const screen = await mountApp();

    const gains = await surMesGains(screen, 112_500);
    expect(gains, 'not the 40 of one page').not.toMatch(montant(100_000));
    expect(gains).not.toContain(GAINS_INCOMPLET);
    expect(gains).not.toContain('ventes les plus récentes');

    expect(screen.canPress('Accueil'), 'the way home').toBe(true);
    await screen.press('Accueil');
    const liste = await surMesVentes(screen, (lu) => combien(lu, PAYEE) >= 45);
    expect(combien(liste, PAYEE), 'every one of her 45 sales').toBe(45);
    expect(liste).not.toContain(VENTES_INCOMPLET);
    expect(liste).not.toContain('ventes les plus récentes');

    // Her app read every page as a reader that follows `next`, the second from the first one's.
    const lectures = sesLectures(w);
    expect(lectures.length, JSON.stringify(lectures.map((c) => c.search))).toBeGreaterThanOrEqual(2);
    for (const c of lectures) expect(new URLSearchParams(c.search).get('suite'), c.search).toBe('1');
    expect(lectures.some((c) => new URLSearchParams(c.search).get('cursor') !== null)).toBe(true);

    expect(screen.canPress('Retour'), 'the next step is still reachable').toBe(true);
    await screen.press('Retour');
    for (let i = 0; i < 20 && !screen.canPress('Toutes mes ventes'); i += 1) await screen.settle();
    expect(screen.canPress('Toutes mes ventes'), 'back home').toBe(true);
    screen.unmount();
  });

  it('a list longer than her app reads: both screens say they show her 1000 most recent sales — never that something could not be read — and no page past the last is asked', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const toutes = ventes(1_005);
    const w = wire([...routesCommunes, pagesDuWorker(toutes)]);
    const screen = await mountApp();

    const gains = await surMesGains(screen, 2_500_000);
    expect(gains).toContain(plafondGains(1000));
    expect(gains, 'a ceiling is not a read failure').not.toContain(GAINS_INCOMPLET);

    // The 25th page was asked (from the 960th row), and no 26th (from the 1000th).
    const curseurs = sesLectures(w).map((c) => new URLSearchParams(c.search).get('cursor'));
    expect(curseurs).toContain(curseur(toutes[959]!));
    expect(curseurs, 'twenty-five pages, and not one more').not.toContain(curseur(toutes[999]!));

    await screen.press('Accueil');
    const liste = await surMesVentes(screen, (lu) => lu.includes(plafondVentes(1000)));
    expect(liste).toContain(plafondVentes(1000));
    expect(liste, 'a ceiling is not a read failure').not.toContain(VENTES_INCOMPLET);
    // REDESIGN-R4 phase 5a (R49): a list stopped at its ceiling is not whole, so no filter says a count.
    expect(liste, 'no count from a list stopped at its ceiling').not.toMatch(/(Toutes|En cours|Livrées|Incidents) \(\d+\)/);
    expect(screen.canPress('Toutes'), 'the filters are still there').toBe(true);

    expect(screen.canPress('Retour'), 'the next step is still reachable').toBe(true);
    await screen.press('Retour');
    for (let i = 0; i < 20 && !screen.canPress('Ventes'); i += 1) await screen.settle();
    expect(screen.canPress('Ventes')).toBe(true);
    screen.unmount();
  });

  it('a page lost on the way: the honest offline state, never a shorter list as if it were all — and « Actualiser mes ventes » brings all 45 back', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    // PIN EVOLVED (VENTES-RELUES-1): opening « Ventes » reads too, so the page is lost to both reads.
    const perdues = new Set([2]);
    wire([...routesCommunes, pagesDuWorker(ventes(45), { perdues })]);
    const screen = await mountApp();
    for (let i = 0; i < 60 && perdues.size > 0; i += 1) await screen.settle();
    perdues.add(2);

    const liste = await surMesVentes(screen, (lu) => lu.includes(HORS_LIGNE) || combien(lu, PAYEE) > 0);
    expect(liste, 'the read failed, and she is told so').toContain(HORS_LIGNE);
    expect(combien(liste, PAYEE), 'no half list stands in for her sales').toBe(0);

    expect(screen.canPress(RECHARGER), 'the way out of a failed read').toBe(true);
    await screen.press(RECHARGER);
    for (let i = 0; i < 60 && combien(screen.texts().join(' | '), PAYEE) < 45; i += 1) await screen.settle();
    const apres = screen.texts().join(' | ');
    expect(combien(apres, PAYEE), 'every one of her 45 sales, once the network is back').toBe(45);
    expect(apres).not.toContain(HORS_LIGNE);
    screen.unmount();
  });

  it('a page with one row the server could not read: all the others are shown, and both screens say the list is not complete', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const toutes = ventes(45);
    wire([...routesCommunes, pagesDuWorker(toutes, { illisibles: new Set([toutes[42]!.orderId]) })]);
    const screen = await mountApp();

    const gains = await surMesGains(screen, 110_000);
    expect(gains).toContain(GAINS_INCOMPLET);
    expect(gains).not.toContain('ventes les plus récentes');

    await screen.press('Accueil');
    const liste = await surMesVentes(screen, (lu) => combien(lu, PAYEE) >= 44);
    expect(combien(liste, PAYEE), 'the 44 that could be read').toBe(44);
    expect(liste).toContain(VENTES_INCOMPLET);
    screen.unmount();
  });
});
