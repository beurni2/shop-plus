import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { installAnimationFrame } from './doubles/animation-frame';

/**
 * ═══ RENDU-RÉEL — « Mes gains »: the locked figure's count-up stops with the screen ═══
 *
 * Walked on the MOUNTED App (no app code stubbed; only `fetch` faked). Her
 * locked sale makes the hero count up to its net over a few hundred
 * milliseconds, one device frame at a time. When she leaves the screen
 * mid-count, no frame may run any more: not while the device still gives
 * frames, and not after (a frame that outlives its screen asks for the next
 * one on a device that no longer answers).
 *
 * The frames come from `test/doubles/animation-frame.ts`, unchanged. This walk
 * only wraps the installed double to COUNT the frames that fire after the
 * screen is gone and to keep what they throw; it never answers in its place.
 * WHAT IT MAY NEVER CLAIM: appearance — the double's own bound.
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

/** Real time passes, with React allowed to apply what the frames set. */
const laisserPasser = (ms: number): Promise<void> =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

/** The figure the hero shows right now, as a number of francs. */
function chiffreDuHero(screen: Screen): number | undefined {
  const lu = screen.texts().join(' | ');
  const m = new RegExp(`${HERO} \\| ([\\d\\s\\u202f\\u00a0]+) \\| FCFA`).exec(lu);
  return m === null ? undefined : Number(m[1]!.replace(/\D/g, ''));
}

let desinstaller: () => void = () => {};
let ecranParti = false;
/** Frames that fired after the screen was gone, and what they threw. */
let apresDepart = 0;
let lances: unknown[] = [];

/** Wraps the installed double: each frame it schedules is counted once the screen is gone, and what it throws is kept. */
function compterLesImages(): void {
  const g = globalThis as unknown as { requestAnimationFrame: (cb: (t: number) => void) => number };
  const donne = g.requestAnimationFrame;
  g.requestAnimationFrame = (cb) =>
    donne((t) => {
      if (ecranParti) apresDepart += 1;
      try {
        cb(t);
      } catch (e) {
        lances.push(e);
      }
    });
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
  desinstaller = installAnimationFrame();
  compterLesImages();
  ecranParti = false;
  apresDepart = 0;
  lances = [];
});
afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
  desinstaller();
});

describe('« Mes gains » — the locked figure stops counting when she leaves the screen', () => {
  it('she leaves mid-count: no frame runs after the screen is gone, while the device gives frames and after it stops, and nothing is thrown', async () => {
    await seedAdmise();
    wire(routes);
    const screen = await mountApp();
    for (let i = 0; i < 10 && !screen.canPress('Gains'); i += 1) await screen.settle();
    await screen.press('Gains');
    for (let i = 0; i < 25 && !screen.shows(HERO); i += 1) await screen.settle();
    expect(screen.shows(HERO), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);

    // A few frames into the count, and not at its end: otherwise this walk would prove nothing.
    await laisserPasser(60);
    const enCours = chiffreDuHero(screen);
    expect(enCours, `the hero's figure; on screen: ${JSON.stringify(screen.texts())}`).toBeDefined();
    expect(enCours!, 'the count had already reached her net before she left: on a machine this slow the walk cannot see a frame outlive the screen').toBeLessThan(3_000);

    screen.unmount();
    ecranParti = true;
    // The device still gives frames…
    await new Promise((r) => setTimeout(r, 120));
    const tantQueLAppareilRepond = apresDepart;
    // …then it stops, and time goes on.
    desinstaller();
    desinstaller = () => {};
    await new Promise((r) => setTimeout(r, 120));

    expect.soft(tantQueLAppareilRepond, 'frames that ran after the screen was gone, while the device still gave frames').toBe(0);
    expect.soft(apresDepart, 'frames that ran after the screen was gone, in all').toBe(0);
    expect.soft(lances.map(String), 'what those frames threw').toEqual([]);
  });
});
