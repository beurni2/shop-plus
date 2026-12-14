import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — TEXTES-BOUTIQUE: the shop's texts rules reach HER ═══
 *
 * The service judges her create and every text she writes with one rule set
 * (services/storefront-service/test/textes-boutique.e2e.test.ts pins that side).
 * These walks prove the app's half on the MOUNTED screen:
 *
 *  · CREATE « Sera »: the verb is a fine name, but its letters spell the
 *    platform; the code the app sends must not, so her create is never refused
 *    for a word she did not write;
 *  · SAVE a phrase d'accueil carrying a number, or CREATE with one in the
 *    quartier: the service refuses it by name, she reads the rule she broke,
 *    never « Enregistré » or « En ligne », and keeps a way out.
 *
 * Only `fetch` is faked; the routes are CONTRACT-CERTIFIED to
 * `worker/storefront-do.ts` as it answers once the slice is in: a create whose
 * code letters are reserved is a named 422 `{status:'refused', reason}`, any
 * other create is `{status:'created', storefront}`, the identity door answers a
 * text refusal as a named 422.
 */

const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';

const storefront = (over: Record<string, unknown> = {}) => ({
  id: SF_ID,
  resellerId: 'RS',
  slug: SLUG,
  discoverable: true,
  curatedItems: [],
  name: 'Boutique test',
  zone: 'Ouagadougou',
  category: 'mode',
  createdAt: '2026-08-15T08:00:00.000Z',
  updatedAt: '2026-08-15T08:00:00.000Z',
  tagline: '',
  bio: '',
  cover: { status: 'none' },
  avatar: { mode: 'monogram' },
  theme: 'laterite',
  sections: [],
  featuredItems: [],
  headerStyle: 'classique',
  productNotes: {},
  ...over,
});

const supply: Route = (path) =>
  path === '/supply-projections'
    ? { status: 200, json: { offers: [], diagnostic: { status: 'ok', refusals: [] } } }
    : null;

const PHRASE_PLATEFORME = 'Ce nom fait penser à Shop+, Boutik+ ou Séra. Choisissez un nom à vous.';
const TEXTE_CONTACT = 'Pas de numéro ni de lien dans vos textes. Vos clientes ont déjà votre lien.';
const ENREGISTRE = 'Enregistré — visible immédiatement';

/** The letters the service reserves in a code, as it judges them. */
const lettresReservees = (shortCode: string): boolean => {
  const l = shortCode.split('-')[0]!.toLowerCase();
  return l === 'sera' || l.includes('shopplus') || l.includes('boutikplus');
};

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

describe('TEXTES-BOUTIQUE — her texts on the mounted screen', () => {
  it('CREATE « Sera »: the code sent does not spell the platform, the create is accepted and the publish follows', async () => {
    const fils = wire([
      supply,
      (path, body) => {
        if (path !== '/storefronts' || body === null) return null;
        const code = String(body['shortCode']);
        if (lettresReservees(code)) return { status: 422, json: { status: 'refused', reason: 'name_impersonates_platform' } };
        return {
          status: 200,
          json: { status: 'created', storefront: storefront({ name: 'Sera', slug: code.toLowerCase(), discoverable: false }) } as never,
        };
      },
      (path, body) => (path === '/storefronts' && body === null ? { status: 200, json: [] as never } : null),
      (path) => (/^\/storefronts\/[^/]+\/publish$/.test(path) ? { status: 200, json: { status: 'published' } } : null),
      (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 404, json: { error: 'not_found' } } : null),
    ]);
    const screen = await mountApp();
    await screen.settle();
    await screen.press('Ma Vitrine');
    await screen.settle();
    await screen.press('Personnaliser ma boutique');
    await screen.settle();
    await screen.press('Identité');
    await screen.settle();
    await screen.type('Sera', 'NOM DE LA BOUTIQUE');
    await screen.type('Ouagadougou', 'QUARTIER');
    await screen.press('Enregistrer');
    await screen.settle();
    // PIN EVOLVED (REDESIGN-R4 R37): the hub's button opens the review page; « Publier ma boutique » sends.
    await screen.press('Mettre ma boutique en ligne');
    await screen.press('Publier ma boutique');
    await screen.settle();

    const creates = fils.calls.filter((c) => c.path === '/storefronts' && c.method === 'POST');
    expect(creates, 'the create never left the phone').toHaveLength(1);
    expect(String(creates[0]!.body!['name'])).toBe('Sera');
    expect(String(creates[0]!.body!['shortCode']), 'the code letters must not spell the platform').toMatch(/^BOUTIK-\d{4}$/);
    expect(screen.shows(PHRASE_PLATEFORME), `she was told her name looks like the platform: ${JSON.stringify(screen.texts().slice(0, 30))}`).toBe(false);
    expect(fils.calls.some((c) => /\/publish$/.test(c.path)), 'the publish followed the create').toBe(true);
    screen.unmount();
  });

  it('SAVE a phrase d\'accueil with a number: the service refuses it, she reads the rule, never « Enregistré », and keeps a way out', async () => {
    const fils = wire([
      supply,
      (path, body) =>
        path === '/storefronts' && body === null
          ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: 'Boutique test', discoverable: true }] as never }
          : null,
      (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: storefront() as never } : null),
      (path, body) =>
        /^\/storefronts\/[^/]+\/identity$/.test(path) && body !== null
          ? { status: 422, json: { status: 'refused', reason: 'text_carries_contact' } }
          : null,
    ]);
    const screen = await mountApp();
    await screen.settle();
    await screen.press('Ma Vitrine');
    await screen.settle();
    await screen.press('Personnaliser ma boutique');
    await screen.settle();
    await screen.press('Identité');
    await screen.settle();
    await screen.type('Appelez 70 12 34 56', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer');
    await screen.settle();

    const envoye = fils.calls.find((c) => /\/identity$/.test(c.path) && c.method === 'POST');
    expect(envoye, 'the save never left the phone').toBeDefined();
    expect(String((envoye!.body as { patch?: { tagline?: string } }).patch?.tagline)).toBe('Appelez 70 12 34 56');
    expect(screen.shows(TEXTE_CONTACT), `on screen: ${JSON.stringify(screen.texts().slice(0, 30))}`).toBe(true);
    expect(screen.shows(ENREGISTRE), 'a refused save must never say « Enregistré »').toBe(false);
    expect(screen.texts().length, 'the tree died on the refusal').toBeGreaterThan(0);
    expect(screen.canPress('Enregistrer') || screen.canPress('Identité'), 'no way out after the refusal').toBe(true);
    screen.unmount();
  });

  it('CREATE with a number in the quartier: the service refuses it, she reads the rule, no publish follows, and she can try again', async () => {
    const fils = wire([
      supply,
      (path, body) =>
        path === '/storefronts' && body !== null
          ? { status: 422, json: { status: 'refused', reason: 'text_carries_contact' } }
          : null,
      (path, body) => (path === '/storefronts' && body === null ? { status: 200, json: [] as never } : null),
      (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 404, json: { error: 'not_found' } } : null),
    ]);
    const screen = await mountApp();
    await screen.settle();
    await screen.press('Ma Vitrine');
    await screen.settle();
    await screen.press('Personnaliser ma boutique');
    await screen.settle();
    await screen.press('Identité');
    await screen.settle();
    await screen.type('Chez Fati', 'NOM DE LA BOUTIQUE');
    await screen.type('Tampouy 7012 3456', 'QUARTIER');
    await screen.press('Enregistrer');
    await screen.settle();
    // PIN EVOLVED (REDESIGN-R4 R37): the hub's button opens the review page; « Publier ma boutique » sends.
    await screen.press('Mettre ma boutique en ligne');
    await screen.press('Publier ma boutique');
    await screen.settle();

    const creates = fils.calls.filter((c) => c.path === '/storefronts' && c.method === 'POST');
    expect(creates, 'the create never left the phone').toHaveLength(1);
    expect(String(creates[0]!.body!['zone'])).toBe('Tampouy 7012 3456');
    expect(fils.calls.some((c) => /\/publish$/.test(c.path)), 'a refused create must never be followed by a publish').toBe(false);
    expect(screen.shows(TEXTE_CONTACT), `on screen: ${JSON.stringify(screen.texts().slice(0, 30))}`).toBe(true);
    expect(screen.shows('En ligne :'), 'a refused create must never toast « En ligne »').toBe(false);
    // PIN EVOLVED (REDESIGN-R4 R37): she stays on the review page, whose send is pressable again.
    expect(screen.canPress('Publier ma boutique'), 'the way out: she fixes the quartier and tries again').toBe(true);
    screen.unmount();
  });
});
