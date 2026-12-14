import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

// PIN EVOLVED (REDESIGN-R4 phase 5a, R49/R53): the « Gains » tab is « Ventes »; « Mes gains » is the switch on its screen.
/**
 * ═══ RENDU-RÉEL — « Mes gains »: the locked figure's count-up stops with the screen ═══
 *
 * Walked on the MOUNTED App (no app code stubbed; only `fetch` faked). Her
 * locked sale puts her net on the hero through the shared kit's count-up,
 * which listens to an animated value. The walk proves the hero lands on her
 * net, and that when she leaves the screen nothing of the count runs any
 * more: its listener is let go, its animation is stopped, and nothing is
 * thrown, neither as she leaves nor when the value moves again afterwards.
 *
 * The animated value is the react-native double's, with the real listener
 * API. This walk only READS what that double records (the listeners each
 * value still has, how many times its animation was stopped); it never
 * answers in its place.
 * WHAT IT MAY NEVER CLAIM: appearance or animation timing, the double's own
 * bound. The double lands a timing at once, so the walk sees where the count
 * ends, never how it got there.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0259';
const SLUG = 'boutique-0002';
const NOM = 'Boutique test';
const SESSION = 'SPS-AAAA-BBBB-CCCC-EEEE';
const COMPTE = { accountId: 'rs-7778', name: 'Awa Traoré', state: 'active' } as const;
const HERO = 'Gain réservé pour vous';
/** Paid, not yet delivered: the locked hero's one sale. */
const VERROUILLEE = { state: 'confirmed', createdAt: '2026-11-26T09:00:00.000Z', productVersionId: PV, zoneTo: 'Ouagadougou', orderId: 'ord-gc-0001', resellerNet: 3_000 };

const routes: Route[] = [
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
  (path) => (path === '/reseller/ventes' ? { status: 200, json: { ok: true, ventes: [VERROUILLEE], incomplet: false } } : null),
];

async function seedAdmise(): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(COMPTE));
  await expoAccessCodeStore().write(SESSION);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7778' }));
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
  vi.restoreAllMocks();
});

describe('« Mes gains » — the locked figure stops counting when she leaves the screen', () => {
  it('the hero lands on her net; when she leaves, the count lets go of its value and its animation is stopped, and nothing is thrown then or after', async () => {
    await seedAdmise();
    wire(routes);
    const screen = await mountApp();
    for (let i = 0; i < 10 && !screen.canPress('Ventes'); i += 1) await screen.settle();
    await screen.press('Ventes'); await screen.press('Mes gains');
    for (let i = 0; i < 25 && !screen.shows(HERO); i += 1) await screen.settle();
    expect(screen.shows(HERO), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.settle();

    const lu = screen.texts();
    const chiffre = lu[lu.indexOf(HERO) + 1];
    expect(chiffre?.replace(/[\u202f\u00a0]/g, ' '), `the hero's figure; on screen: ${JSON.stringify(lu)}`).toBe('3 000 FCFA');

    // The same module the App was given: what the double recorded of the count.
    const rn = await import('./doubles/react-native');
    const comptes = rn.Animated.Value.creees.filter((v) => v.ajouts > 0);
    expect(comptes.length, 'the hero counts on an animated value it listens to').toBeGreaterThan(0);
    expect(comptes.map((v) => v.valeur), 'where the count ends: her net').toEqual(comptes.map(() => 3_000));
    expect(comptes.some((v) => v.ecouteurs > 0), 'while she reads the screen, the count still listens').toBe(true);

    const lances: unknown[] = [];
    const signale = vi.spyOn(console, 'error');
    try {
      screen.unmount();
    } catch (e) {
      lances.push(e);
    }
    // Afterwards the value moves again, as a late tick would: nothing of the count may run.
    for (const v of comptes) {
      try {
        v.setValue(1_500);
      } catch (e) {
        lances.push(e);
      }
    }
    await new Promise((r) => setTimeout(r, 120));

    expect.soft(comptes.map((v) => v.ecouteurs), 'listeners still attached after she left').toEqual(comptes.map(() => 0));
    expect.soft(comptes.every((v) => v.arrets >= 1), 'the count\'s animation was stopped as she left').toBe(true);
    expect.soft(lances.map(String), 'what was thrown as she left or after').toEqual([]);
    expect.soft(signale.mock.calls.map((c) => String(c[0])), 'what React reported after she left').toEqual([]);
  });
});
