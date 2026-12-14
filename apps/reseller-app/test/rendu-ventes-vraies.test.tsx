import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { installAnimationFrame } from './doubles/animation-frame';

// PIN EVOLVED (REDESIGN-R4 phase 5a, R49/R53): the « Gains » tab is « Ventes »; « Mes gains » is the switch on its screen.
/**
 * ═══ RENDU-RÉEL — « Mes ventes » tells each sale as it stands ═══
 *
 * Walked on the MOUNTED App (no app code stubbed; only `fetch` faked). The
 * rows are the ones `storefront-service`'s `/reseller/ventes` serves for these
 * roads, field for field — certified on the real Worker by
 * `services/storefront-service/test/gains-vrais.e2e.test.ts`:
 *   · paid, not yet delivered → « PAYÉE » with her net, and the line saying
 *     the rest of the road comes with Séra;
 *   · delivered and validated by Séra → « LIVRÉE PAR SÉRA » with her net;
 *   · delivered, with its commission held (§6.5: the buyer's number is hers)
 *     → no « PAYÉE » and no net: since redesign R4 phase 5a (R49) it is a row
 *     of its own, « EN VÉRIFICATION », whose page leads to « Contester »
 *     (R50 → R54), as « Mes gains » does;
 *   · delivered sales only → the « arrive avec Séra » line is gone.
 * Home previews the same rows. WHAT IT MAY NEVER CLAIM: appearance — see
 * `test/doubles/react-native.tsx`.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const NOM = 'Boutique test';
const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const COMPTE = { accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } as const;

const BASE = { state: 'confirmed', productVersionId: PV, zoneTo: '' } as const;
/** Paid, on its way. */
const ORDINAIRE = { ...BASE, orderId: 'ord-vv-0001', createdAt: '2026-11-26T09:00:00.000Z', resellerNet: 3_000 };
/** Séra validated the delivery. */
const LIVREE = { ...BASE, orderId: 'ord-vv-0002', createdAt: '2026-11-26T10:00:00.000Z', resellerNet: 4_000, livree: true };
/** Delivered, its commission held: the buyer's number is hers. The newest, so it would lead the home preview. */
const RETENUE = {
  ...BASE, orderId: 'ord-vv-0003', createdAt: '2026-11-26T11:00:00.000Z', resellerNet: 2_500, livree: true,
  lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: false },
};
/** A second delivered sale. */
const LIVREE_2 = { ...BASE, orderId: 'ord-vv-0004', createdAt: '2026-11-26T08:00:00.000Z', resellerNet: 1_500, livree: true };

const PAYEE = 'PAYÉE';
const LIVREE_PAR_SERA = 'LIVRÉE PAR SÉRA';
/** PIN EVOLVED (redesign R4 phase 5a, R49): the held sale is a row with words where her net would be. */
const GAIN_DE_COTE = 'Gain mis de côté pour une vérification';
const EN_VERIFICATION = 'EN VÉRIFICATION';
/** R52: shown only when she truly has no sale at all. */
const PREMIERE = 'Pas encore de vente';
const SUITE_SERA = 'La suite (route, livraison) arrive avec Séra.';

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

function monde(ventes: unknown[]): Route[] {
  return [
    ...routesCommunes,
    (path) => (path === '/reseller/ventes' ? { status: 200, json: { ok: true, ventes, incomplet: false } } : null),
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

/** A franc figure as the screen prints it, whatever space it groups with. */
const montant = (n: number): RegExp =>
  new RegExp(String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s\\u202f\\u00a0]') + '(?:[\\s\\u00a0]| \\| )FCFA');

/** A sale's net as « Mes ventes » and the home preview print it: « + 3 000 FCFA net ». */
const netDeVente = (n: number): RegExp =>
  new RegExp(`\\+[\\s\\u202f\\u00a0]${montant(n).source}[\\s\\u202f\\u00a0]net`);

const combien = (lu: string, mot: string): number => lu.split(mot).length - 1;

/** Home, with her sales preview painted (its row carrying this net). */
async function surAccueil(screen: Screen, ancre: RegExp): Promise<string> {
  for (let i = 0; i < 25 && !(screen.canPress('Toutes mes ventes') && ancre.test(screen.texts().join(' | '))); i += 1) await screen.settle();
  const lu = screen.texts().join(' | ');
  expect(screen.canPress('Toutes mes ventes'), `home, with the way to « Mes ventes »; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
  expect(lu, 'the preview is painted').toMatch(ancre);
  return lu;
}

/** « Toutes mes ventes » → « Mes ventes », its list painted (its row carrying this net). */
async function surMesVentes(screen: Screen, ancre: RegExp): Promise<string> {
  await screen.press('Toutes mes ventes');
  for (let i = 0; i < 25 && !(!screen.canPress('Toutes mes ventes') && ancre.test(screen.texts().join(' | '))); i += 1) await screen.settle();
  const lu = screen.texts().join(' | ');
  expect(screen.canPress('Toutes mes ventes'), 'this is « Mes ventes », not home still').toBe(false);
  expect(lu, `the list is painted; on screen: ${JSON.stringify(screen.texts())}`).toMatch(ancre);
  return lu;
}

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

describe('« Mes ventes » — paid, delivered and held sales, each told as it stands', () => {
  it('the held sale is no « PAYÉE » and no net — its own row says its gain is set aside; the delivered one reads « LIVRÉE PAR SÉRA »', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(monde([ORDINAIRE, LIVREE, RETENUE]));
    const screen = await mountApp();
    await surAccueil(screen, netDeVente(4_000));
    const liste = await surMesVentes(screen, netDeVente(3_000));

    expect(combien(liste, PAYEE), 'one paid chip: the sale still on its way').toBe(1);
    expect(combien(liste, LIVREE_PAR_SERA), 'the delivered sale says so').toBe(1);
    expect(liste).toMatch(netDeVente(3_000));
    expect(liste).toMatch(netDeVente(4_000));
    expect(liste, 'the held net is not shown as hers').not.toMatch(netDeVente(2_500));
    expect(liste, 'the held sale, a row that says its gain is set aside').toMatch(new RegExp(`${GAIN_DE_COTE} \\| Bazin riche \\| Commande du [^|]+ \\| ${EN_VERIFICATION}`));
    for (const somme of [5_500, 6_500, 9_500]) expect(liste, `no figure adds the held net (${somme})`).not.toMatch(montant(somme));
    expect(liste, 'a sale is still on its way: the Séra line stands').toContain(SUITE_SERA);
    screen.unmount();
  });

  it('delivered sales only → each reads « LIVRÉE PAR SÉRA » and the « arrive avec Séra » line is gone', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(monde([LIVREE, LIVREE_2]));
    const screen = await mountApp();
    await surAccueil(screen, netDeVente(4_000));
    const liste = await surMesVentes(screen, netDeVente(1_500));

    expect(combien(liste, PAYEE), 'no delivered sale is called « PAYÉE »').toBe(0);
    expect(combien(liste, LIVREE_PAR_SERA)).toBe(2);
    expect(liste).toMatch(netDeVente(4_000));
    expect(liste, 'nothing left to arrive: no line says it will').not.toContain(SUITE_SERA);
    screen.unmount();
  });

  it('home previews the same rows: the held sale is never a « PAYÉE » row with its net', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(monde([ORDINAIRE, LIVREE, RETENUE]));
    const screen = await mountApp();
    const accueil = await surAccueil(screen, netDeVente(4_000));

    expect(accueil, 'the held sale is not previewed as paid with her net').not.toMatch(netDeVente(2_500));
    expect(accueil, 'the paid sale is previewed').toMatch(netDeVente(3_000));
    expect(combien(accueil, PAYEE)).toBe(1);
    expect(combien(accueil, LIVREE_PAR_SERA)).toBe(1);
    screen.unmount();
  });

  it('from the held row she reaches « Contester », by its page and by « Mes gains »', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(monde([ORDINAIRE, LIVREE, RETENUE]));
    const screen = await mountApp();
    await surAccueil(screen, netDeVente(4_000));
    await surMesVentes(screen, netDeVente(3_000));
    await attendre(screen, GAIN_DE_COTE);

    // PIN EVOLVED (redesign R4 phase 5a, R50/R54): the row opens the sale; its
    // attention card leads to the held-gain page, where « Contester » waits.
    await screen.press('Ouvrir la vente', 0);
    await attendre(screen, 'Ce gain est en vérification');
    expect(screen.texts().join(' | '), 'her held net is not shown as hers on its page').not.toMatch(netDeVente(2_500));
    expect(screen.shows('Votre gain sur cette vente'), 'nor headed as her gain').toBe(false);
    await screen.press('Voir pourquoi');
    await attendre(screen, 'Vente concernée');
    for (let i = 0; i < 25 && !screen.canPress('Contester'); i += 1) await screen.settle();
    expect(screen.canPress('Contester'), 'the held sale, with her way to contest it').toBe(true);

    // The other road: back to the list, the switch to « Mes gains », the held step.
    await screen.press('Retour');
    await screen.press('Retour');
    await attendre(screen, GAIN_DE_COTE);
    await screen.press('Mes gains');
    await attendre(screen, 'Gain réservé pour vous');
    await screen.press('Voir pourquoi');
    await attendre(screen, 'Vente concernée');
    for (let i = 0; i < 25 && !screen.canPress('Contester'); i += 1) await screen.settle();
    expect(screen.canPress('Contester'), 'the same held sale, reached from « Mes gains »').toBe(true);
    screen.unmount();
  });

  it('her only sale is held → home has no sale in progress; the list shows the held row, never « Pas encore de vente », and « Contester » is still reachable', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(monde([RETENUE]));
    const screen = await mountApp();
    const vide = /Aucune vente en cours\./;
    await surAccueil(screen, vide);
    // PIN EVOLVED (redesign R4 phase 5a, R49/R52): the held sale is a row under
    // « Incidents »; the first-sale page is for a phone with no sale at all.
    const liste = await surMesVentes(screen, new RegExp(GAIN_DE_COTE));

    expect(liste, 'the held sale, its own row').toContain(EN_VERIFICATION);
    expect(liste, 'she has a sale: not her first-sale page').not.toContain(PREMIERE);
    expect(combien(liste, PAYEE)).toBe(0);
    expect(liste).not.toMatch(netDeVente(2_500));
    expect(liste, 'nothing on its way, so no line about Séra').not.toContain(SUITE_SERA);

    await screen.press('Retour');
    await surAccueil(screen, vide);
    await screen.press('Ventes'); await screen.press('Mes gains');
    await attendre(screen, 'Gain réservé pour vous');
    await screen.press('Voir pourquoi');
    await attendre(screen, 'Vente concernée');
    for (let i = 0; i < 25 && !screen.canPress('Contester'); i += 1) await screen.settle();
    expect(screen.canPress('Contester'), 'the held sale, with her way to contest it').toBe(true);
    screen.unmount();
  });
});
