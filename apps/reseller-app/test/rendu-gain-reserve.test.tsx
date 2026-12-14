import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { installAnimationFrame } from './doubles/animation-frame';
import { formatFcfa } from '../src/earnings';

// PIN EVOLVED (REDESIGN-R4 phase 5a, R49/R53): the « Gains » tab is « Ventes »; « Mes gains » is the switch on its screen.
/**
 * ═══ RENDU-RÉEL — a confirmed gain waiting for the delivery is « réservé » ═══
 *
 * Walked on the MOUNTED App (no app code stubbed; only `fetch` faked). Her one
 * sale is confirmed and not yet delivered: its gain waits for Séra. The title
 * she reads over it, on her home card and on the big card of « Mes gains »,
 * is « Gain réservé pour vous » — calm money words (Contract §10.5) — and the
 * line under it still says what has to happen next. The row is the paid,
 * not-yet-delivered sale `storefront-service` serves, field for field
 * (certified by `services/storefront-service/test/gains-vrais.e2e.test.ts`).
 *
 * WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0261';
const SLUG = 'boutique-0004';
const NOM = 'Boutique test';
const SESSION = 'SPS-AAAA-BBBB-CCCC-GGGG';
const COMPTE = { accountId: 'rs-7781', name: 'Awa Traoré', state: 'active' } as const;
/** Paid, not yet delivered: the one sale waiting for its delivery. */
const EN_ATTENTE = { state: 'confirmed', createdAt: '2026-11-26T09:00:00.000Z', productVersionId: PV, zoneTo: '', orderId: 'ord-gr-0001', resellerNet: 3_000 };

const TITRE = 'Gain réservé pour vous';
const SOUS_TITRE = 'La commande est confirmée. Ce gain sera à vous dès que Séra confirmera la livraison.';
const ANCIEN = 'Gain bloqué pour vous';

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
  (path) => (path === '/reseller/ventes' ? { status: 200, json: { ok: true, ventes: [EN_ATTENTE], incomplet: false } } : null),
];

async function seedAdmise(): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(COMPTE));
  await expoAccessCodeStore().write(SESSION);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7781' }));
}

async function moinsDeMouvement(): Promise<void> {
  const rn = await import('react-native');
  rn.AccessibilityInfo.isReduceMotionEnabled = async () => true;
}

async function attendre(screen: Screen, ok: () => boolean): Promise<void> {
  for (let i = 0; i < 25 && !ok(); i += 1) await screen.settle();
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

describe('a confirmed gain waiting for its delivery reads « Gain réservé pour vous », at home and in « Mes gains »', () => {
  it('home card → « Gains » → the big card: the same title, the line under it unchanged, and the old word nowhere', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes);
    const screen = await mountApp();

    // Home: her gains card names the waiting gain.
    await attendre(screen, () => screen.canPress('Ventes') && screen.shows(TITRE));
    expect(screen.canPress('Ventes'), `home, with the way to « Mes gains »; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    const accueil = screen.texts().join(' | ');
    expect(accueil, 'the home card titles the waiting gain').toContain(TITRE);
    expect(accueil, 'the old title is gone').not.toContain(ANCIEN);

    // « Mes gains »: the big card, and what happens next under it.
    await screen.press('Ventes'); await screen.press('Mes gains');
    await attendre(screen, () => screen.shows(SOUS_TITRE));
    const gains = screen.texts().join(' | ');
    expect(gains, `« Mes gains » is on screen: ${gains.slice(0, 600)}`).toContain(SOUS_TITRE);
    expect(gains, 'the big card titles the waiting gain').toContain(TITRE);
    expect(gains, 'the old title is gone').not.toContain(ANCIEN);
    screen.unmount();
  });
});

describe('a pay-at-door sale whose article is still to be paid at the door is not « réservé »', () => {
  it('only the delivery fee is paid: « Mes gains » shows her net under « En attente de paiement », and the « réservé » hero holds nothing', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire([
      (path) =>
        path === '/reseller/ventes'
          ? { status: 200, json: { ok: true, ventes: [{ ...EN_ATTENTE, orderId: 'ord-gr-0002', porteDue: true }], incomplet: false } }
          : null,
      ...routes,
    ]);
    const screen = await mountApp();
    await attendre(screen, () => screen.canPress('Ventes'));
    await screen.press('Ventes'); await screen.press('Mes gains');
    await attendre(screen, () => screen.shows('En attente de paiement'));
    const gains = screen.texts();
    const attente = gains.indexOf('En attente de paiement');
    expect(attente, `« Mes gains »: ${gains.join(' | ').slice(0, 600)}`).toBeGreaterThan(-1);
    // PIN EVOLVED (REDESIGN-R4 R53): the step's row is its name, count, meaning, then her net.
    expect(gains.slice(attente, attente + 4).join(' | '), 'her net, on the waiting row').toContain(formatFcfa(3_000));
    const reserve = gains.indexOf(TITRE);
    expect(reserve, 'the « réservé » rung is still on her ladder').toBeGreaterThan(-1);
    expect(gains.slice(reserve, reserve + 3).join(' | '), 'nothing is « réservé » while the article is unpaid').not.toMatch(/3[\s\u202f\u00a0]000/);
    expect(screen.canPress('Accueil'), 'she can leave her gains').toBe(true);
    screen.unmount();
  });
});
