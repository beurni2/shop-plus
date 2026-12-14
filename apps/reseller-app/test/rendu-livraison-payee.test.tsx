import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { installAnimationFrame } from './doubles/animation-frame';

/**
 * ═══ RENDU-RÉEL — a sale whose article is still to be paid at the door is
 * never called « PAYÉE » ═══
 *
 * Walked on the MOUNTED App (no app code stubbed; only `fetch` faked), on her
 * home preview and on « Mes ventes ». The rows are the ones
 * `storefront-service`'s `/reseller/ventes` serves for these roads, field for
 * field — certified on the real Worker by
 * `services/storefront-service/test/livraison-payee.e2e.test.ts` (the door
 * roads and the prepaid one) and `gains-vrais.e2e.test.ts` (delivered):
 *   · pay at the door, only the delivery fee paid (`porteDue: true`)
 *     → « Livraison payée — l'article se paie à la porte »;
 *   · paid in full → « PAYÉE »;
 *   · pay at the door, the door leg paid, nothing later yet → « PAYÉE »;
 *   · delivered and validated by Séra → « LIVRÉE PAR SÉRA ».
 * The new line replaces ONLY the « PAYÉE » fallback: a later step proven
 * (« EN PRÉPARATION », « PRÊTE ») reads as it always did, and an ended or held
 * sale shows no figure (since redesign R4 phase 5a it is a row of its own,
 * with words where the figure would be).
 *
 * WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0262';
const SLUG = 'boutique-0005';
const NOM = 'Boutique test';
const SESSION = 'SPS-AAAA-BBBB-CCCC-HHHH';
const COMPTE = { accountId: 'rs-7782', name: 'Awa Traoré', state: 'active' } as const;

const BASE = { state: 'confirmed', productVersionId: PV, zoneTo: '' } as const;
/** Pay at the door: only the delivery fee is paid. The newest, so it leads the home preview. */
const PORTE_DUE = { ...BASE, orderId: 'ord-lvp-0001', createdAt: '2026-12-07T11:00:00.000Z', resellerNet: 2_000, porteDue: true };
/** Paid in full. */
const PREPAYEE = { ...BASE, orderId: 'ord-lvp-0002', createdAt: '2026-12-07T10:00:00.000Z', resellerNet: 3_000 };
/** Pay at the door, the door leg confirmed, nothing later on record yet. */
const PORTE_PAYEE = { ...BASE, orderId: 'ord-lvp-0003', createdAt: '2026-12-07T09:00:00.000Z', resellerNet: 4_000 };
/** Pay at the door, delivered and validated by Séra. */
const PORTE_LIVREE = { ...BASE, orderId: 'ord-lvp-0004', createdAt: '2026-12-07T08:00:00.000Z', resellerNet: 5_000, livree: true };

const LIVRAISON_PAYEE = "Livraison payée — l'article se paie à la porte";
const PAYEE = 'PAYÉE';
const LIVREE_PAR_SERA = 'LIVRÉE PAR SÉRA';
const EN_PREPARATION = 'EN PRÉPARATION';
const PRETE = 'PRÊTE';
/** PIN EVOLVED (redesign R4 phase 5a, R49): an ended or held sale is now its own row, with no figure. */
const SANS_GAIN = 'Pas de gain sur cette vente';
const GAIN_DE_COTE = 'Gain mis de côté pour une vérification';
const ARRETEE = 'ARRÊTÉE AVANT LA LIVRAISON';
const EN_VERIFICATION = 'EN VÉRIFICATION';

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
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7782' }));
}

async function moinsDeMouvement(): Promise<void> {
  const rn = await import('react-native');
  rn.AccessibilityInfo.isReduceMotionEnabled = async () => true;
}

/** A franc figure as the screen prints it, whatever space it groups with. */
const montant = (n: number): string =>
  String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s\\u202f\\u00a0]') + '(?:[\\s\\u00a0]| \\| )FCFA';

/** One sale's row as home's preview prints it: « + 2 000 FCFA net », then its chip. */
const ligne = (net: number, chip: string): RegExp =>
  new RegExp(`\\+[\\s\\u202f\\u00a0]${montant(net)}[\\s\\u202f\\u00a0]net \\| ${chip}(?: \\||$)`);

/**
 * PIN EVOLVED (redesign R4 phase 5a, R49): one row of « Mes ventes » — her
 * gain first, then the product and the day, then its chip.
 */
const ligneListe = (net: number, chip: string): RegExp =>
  new RegExp(`\\+[\\s\\u202f\\u00a0]${montant(net)}[\\s\\u202f\\u00a0]net \\| [^|]+ \\| Commande du [^|]+ \\| ${chip}(?: \\||$)`);

/** An ended or held sale's row: words where a figure would be, then the product, the day, its chip. */
const ligneSansChiffre = (mots: string, chip: string): RegExp =>
  new RegExp(`${mots} \\| [^|]+ \\| Commande du [^|]+ \\| ${chip}(?: \\||$)`);

const combien = (lu: string, mot: string): number => lu.split(mot).length - 1;

/** Home, with her sales preview painted (its row carrying this net). */
async function surAccueil(screen: Screen, net: number): Promise<string> {
  const ancre = new RegExp(`\\+[\\s\\u202f\\u00a0]${montant(net)}`);
  for (let i = 0; i < 25 && !(screen.canPress('Toutes mes ventes') && ancre.test(screen.texts().join(' | '))); i += 1) await screen.settle();
  const lu = screen.texts().join(' | ');
  expect(screen.canPress('Toutes mes ventes'), `home, with the way to « Mes ventes »; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
  expect(lu, 'the preview is painted').toMatch(ancre);
  return lu;
}

/** « Toutes mes ventes » → « Mes ventes », its list painted (its row carrying this net). */
async function surMesVentes(screen: Screen, net: number): Promise<string> {
  const ancre = new RegExp(`\\+[\\s\\u202f\\u00a0]${montant(net)}`);
  await screen.press('Toutes mes ventes');
  for (let i = 0; i < 25 && !(!screen.canPress('Toutes mes ventes') && ancre.test(screen.texts().join(' | '))); i += 1) await screen.settle();
  const lu = screen.texts().join(' | ');
  expect(screen.canPress('Toutes mes ventes'), 'this is « Mes ventes », not home still').toBe(false);
  expect(lu, `the list is painted; on screen: ${JSON.stringify(screen.texts())}`).toMatch(ancre);
  return lu;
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

describe('a sale whose article is still to be paid at the door is never called « PAYÉE »', () => {
  it('four sales side by side, on home and on « Mes ventes »: each reads what is true of its money', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(monde([PORTE_DUE, PREPAYEE, PORTE_PAYEE, PORTE_LIVREE]));
    const screen = await mountApp();

    // Home previews her two most recent sales.
    const accueil = await surAccueil(screen, 2_000);
    expect(accueil, 'home: the door sale whose article is not paid yet').toMatch(ligne(2_000, LIVRAISON_PAYEE));
    expect(accueil, 'home: the sale paid in full').toMatch(ligne(3_000, PAYEE));
    expect(combien(accueil, PAYEE), 'home: one « PAYÉE », the paid one').toBe(1);

    // « Mes ventes »: every sale, each with its own chip.
    const liste = await surMesVentes(screen, 5_000);
    expect(liste, 'the door sale whose article is not paid yet').toMatch(ligneListe(2_000, LIVRAISON_PAYEE));
    expect(liste, 'the sale paid in full').toMatch(ligneListe(3_000, PAYEE));
    expect(liste, 'the door sale paid at the door').toMatch(ligneListe(4_000, PAYEE));
    expect(liste, 'the delivered door sale').toMatch(ligneListe(5_000, LIVREE_PAR_SERA));
    expect(combien(liste, LIVRAISON_PAYEE), 'one door line').toBe(1);
    expect(combien(liste, PAYEE), 'two « PAYÉE », both truly paid').toBe(2);
    expect(combien(liste, LIVREE_PAR_SERA)).toBe(1);
    screen.unmount();
  });

  it('a later step proven still reads as it did; a door sale that ended or is held shows no figure', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const acceptee = { ...PORTE_DUE, orderId: 'ord-lvp-0011', createdAt: '2026-12-07T11:00:00.000Z', resellerNet: 2_100, acceptedAt: '2026-12-07T11:10:00.000Z' };
    const prete = { ...PORTE_DUE, orderId: 'ord-lvp-0012', createdAt: '2026-12-07T10:00:00.000Z', resellerNet: 2_200, acceptedAt: '2026-12-07T10:10:00.000Z', readyAt: '2026-12-07T10:40:00.000Z' };
    const refusee = { ...PORTE_DUE, orderId: 'ord-lvp-0013', createdAt: '2026-12-07T09:00:00.000Z', resellerNet: 2_300, refusee: true };
    const retenue = { ...PORTE_DUE, orderId: 'ord-lvp-0014', createdAt: '2026-12-07T08:00:00.000Z', resellerNet: 2_400, lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: false } };
    wire(monde([acceptee, prete, refusee, retenue]));
    const screen = await mountApp();
    await surAccueil(screen, 2_100);
    const liste = await surMesVentes(screen, 2_200);

    expect(liste, 'accepted by the supplier: « EN PRÉPARATION », as before').toMatch(ligneListe(2_100, EN_PREPARATION));
    expect(liste, 'ready: « PRÊTE », as before').toMatch(ligneListe(2_200, PRETE));
    expect(combien(liste, LIVRAISON_PAYEE), 'the door line replaces only « PAYÉE »').toBe(0);
    // PIN EVOLVED (redesign R4 phase 5a, R49): an ended or held sale is a row
    // of its own, under « Incidents »; it still shows no figure for her gain.
    expect(liste, 'the ended sale shows no figure').not.toMatch(new RegExp(`\\+[\\s\\u202f\\u00a0]${montant(2_300)}`));
    expect(liste, 'the ended sale, a row that says it carries no gain').toMatch(ligneSansChiffre(SANS_GAIN, ARRETEE));
    expect(liste, 'the held sale shows no figure').not.toMatch(new RegExp(`\\+[\\s\\u202f\\u00a0]${montant(2_400)}`));
    expect(liste, 'the held sale, a row that says its gain is set aside').toMatch(ligneSansChiffre(GAIN_DE_COTE, EN_VERIFICATION));
    screen.unmount();
  });
});
