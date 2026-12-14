import { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Wire } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — RECOMMENCER: a new address from the boutique's own name ═══
 *
 * FOUNDER, 2026-08-18: « each time a reseller creates a boutique, the QR
 * address reads the newly created boutique's name ». Creation has derived the
 * address from the name since SEED-NEUTRE; what was missing is the way to
 * create AGAIN — his own shop is stuck on the demo-era address. These walks
 * drive the whole journey on the mounted screen and ask the WIRE, not the
 * response, what actually happened:
 *   1. Recommencer → confirm → unpublish OLD · create NEW id with a shortCode
 *      derived from the shop's NAME · publish NEW — and the app now navigates,
 *      shares and shows the NEW address;
 *   2. « Garder mon adresse » costs nothing — no write reaches the wire;
 *   3. the first-run property he named, pinned at the wire: the create body's
 *      shortCode IS derived from the typed name.
 *
 * THE FIXTURE'S DETERMINISM, stated: the crypto double advances a counter, so
 * the FIRST mint of a mount is always `sf-0258` and a REMINT in the same mount
 * draws different digits. The create route derives its slug from the body's
 * own shortCode — `slugFromShortCode` lowercased — which is contract-certified
 * to `decideCreate` (storefront-core.ts:130): that IS what the worker does.
 */

const OLD_ID = 'sf-0258';
const OLD_SLUG = 'chezaichamod-6839';
const NOM = 'MAMAN & MOI';

const ancienne = () => ({
  id: OLD_ID,
  resellerId: 'rs-0258',
  slug: OLD_SLUG,
  discoverable: true,
  curatedItems: [],
  name: NOM,
  zone: 'Zone I, Ouagadougou',
  category: 'mode',
  createdAt: '2026-08-17T08:00:00.000Z',
  updatedAt: '2026-08-17T08:00:00.000Z',
  tagline: '',
  bio: '',
  cover: { status: 'none' },
  avatar: { mode: 'monogram' },
  theme: 'laterite',
  sections: [],
  featuredItems: [],
  headerStyle: 'classique',
  productNotes: {},
});

/** The worlds this walk needs, STATEFUL like the worker: before the recommence
 *  the old shop answers everywhere; after the create, the NEW shop does. */
function monde(): { routes: Route[] } {
  let nouvelle: ReturnType<typeof ancienne> | null = null;
  const routes: Route[] = [
    (path) =>
      path === '/supply-projections'
        ? { status: 200, json: { offers: [], diagnostic: { status: 'ok', refusals: [] } } }
        : null,
    (path, body) => {
      if (path !== '/storefronts' || body === null) return null;
      // decideCreate derives the slug from the command's shortCode — mirrored.
      const shortCode = String(body['shortCode']);
      nouvelle = {
        ...ancienne(),
        id: String(body['id']),
        resellerId: String(body['resellerId']),
        slug: shortCode.toLowerCase(),
        discoverable: false,
        name: String(body['name']),
        zone: String(body['zone']),
      };
      return { status: 200, json: { status: 'created', storefront: nouvelle } as never };
    },
    (path, body) =>
      path === '/storefronts' && body === null
        ? {
            status: 200,
            json: [
              { id: OLD_ID, slug: OLD_SLUG, name: NOM, discoverable: true },
              ...(nouvelle === null ? [] : [{ id: nouvelle.id, slug: nouvelle.slug, name: nouvelle.name, discoverable: nouvelle.discoverable }]),
            ] as never,
          }
        : null,
    (path, body) =>
      /^\/storefronts\/[^/]+\/(publish|unpublish)$/.test(path) && body !== null
        ? { status: 200, json: { status: path.endsWith('/publish') ? 'published' : 'unpublished' } }
        : null,
    (path) => {
      const m = /^\/storefronts\/([^/]+)$/.exec(path);
      if (m === null) return null;
      if (nouvelle !== null && m[1] === nouvelle.id) return { status: 200, json: nouvelle as never };
      if (m[1] === OLD_ID) return { status: 200, json: ancienne() as never };
      return { status: 404, json: { error: 'not_found' } };
    },
  ];
  return { routes };
}

async function surK1(w?: { routes: Route[] }) {
  const fils: Wire = wire((w ?? monde()).routes);
  const screen = await mountApp();
  await screen.settle();
  await screen.press('Boutique');
  await screen.settle();
  await screen.press('Personnaliser ma boutique');
  await screen.settle();
  return { screen, fils };
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

describe('RECOMMENCER — the address follows the name, in one confirmed tap', () => {
  it('confirm → unpublish OLD, create NEW from the shop’s NAME, publish NEW — and the app lives on the new address', async () => {
    const { screen, fils } = await surK1();
    await screen.press('Recommencer ma boutique');
    // The consequences are read BEFORE anything is sent.
    expect(screen.shows('Repartir avec une nouvelle adresse ?')).toBe(true);
    expect(fils.calls.filter((c) => c.method === 'POST'), 'opening the card must send nothing').toHaveLength(0);

    await screen.press('Oui, changer d’adresse');
    await screen.settle();

    // THE WIRE IS THE WITNESS. The old shop leaves discovery…
    const unpub = fils.calls.filter((c) => c.path === `/storefronts/${OLD_ID}/unpublish`);
    expect(unpub, 'the old shop must be unpublished (best-effort)').toHaveLength(1);
    // …the create rides a NEW identity and a shortCode from the shop's NAME…
    const creates = fils.calls.filter((c) => c.path === '/storefronts' && c.method === 'POST');
    expect(creates).toHaveLength(1);
    const corps = creates[0]!.body as Record<string, unknown>;
    expect(corps['id'], 'the create must ride a NEW identity').not.toBe(OLD_ID);
    expect(String(corps['shortCode']), 'the address must be derived from the boutique’s name').toMatch(/^MAMANMOI-\d{4}$/);
    expect(corps['name']).toBe(NOM);
    expect(corps['zone']).toBe('Zone I, Ouagadougou');
    // …and the new shop is published.
    expect(fils.calls.filter((c) => c.path === `/storefronts/${String(corps['id'])}/publish`)).toHaveLength(1);

    // The toast says the NEW address, and « voir » OPENS it.
    const slugNeuf = String(corps['shortCode']).toLowerCase();
    expect(screen.shows(`En ligne : ${slugNeuf}`), `on screen: ${JSON.stringify(screen.texts().slice(0, 16))}`).toBe(true);
    const { Linking } = await import('./doubles/react-native');
    await screen.press('Voir ma boutique en ligne');
    expect(Linking.opened[Linking.opened.length - 1]).toBe(`https://shop-plus.pages.dev/v/${slugNeuf}`);

    // And the identity SURVIVES a restart: the store now holds the new digits.
    const { expoIdentityStore } = await import('../src/identity/expoStore');
    const brut = await expoIdentityStore().read();
    expect(brut, 'the new identity must be persisted').not.toBeNull();
    const digits = (JSON.parse(brut as string) as { digits: string }).digits;
    expect(`sf-${digits}`).toBe(String(corps['id']));
    screen.unmount();
  });

  it('RAISON-NOMMEE-1 (verifier MAJOR) — the create is REFUSED (slug_taken): a sentence in her words, the tree alive, no wire token — never a throw over a frozen « Envoi en cours… »', async () => {
    // This road's two refusal sites still called the deleted raw-token string
    // after the slice — `t()` throws on a missing key, so a refused fresh start
    // would have died mid-toast with the old shop already out of discovery.
    const w = monde();
    const refuse: Route = (path, body) =>
      path === '/storefronts' && body !== null ? { status: 409, json: { error: 'slug_taken' } } : null;
    const { screen, fils } = await surK1({ routes: [refuse, ...w.routes] });
    await screen.press('Recommencer ma boutique');
    await screen.press('Oui, changer d’adresse');
    for (let i = 0; i < 6 && !screen.shows('Ce nom donne une adresse déjà prise. Changez le nom de votre boutique, puis réessayez.'); i += 1) await screen.settle();

    expect(fils.calls.filter((c) => c.path === '/storefronts' && c.method === 'POST'), 'the create was attempted').toHaveLength(1);
    expect(screen.shows('Ce nom donne une adresse déjà prise. Changez le nom de votre boutique, puis réessayez.'), `on screen: ${JSON.stringify(screen.texts().slice(0, 20))}`).toBe(true);
    expect(screen.shows('Envoi en cours…'), 'the pending toast must not be frozen over a refusal').toBe(false);
    expect(screen.texts().join(' ')).not.toMatch(/slug_taken|http_\d{3}/);
    // …and the tree survived: her screen is still hers.
    expect(screen.shows('Voir ma boutique en ligne') || screen.shows('Recommencer ma boutique'), 'the tree must survive the refusal').toBe(true);
    screen.unmount();
  });

  it('« Garder mon adresse » costs nothing — no write reaches the wire, the tree lives', async () => {
    const { screen, fils } = await surK1();
    await screen.press('Recommencer ma boutique');
    await screen.press('Garder mon adresse');
    await screen.settle();
    expect(fils.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    // The quiet action is back — she can change her mind later.
    expect(screen.canPress('Recommencer ma boutique')).toBe(true);
    screen.unmount();
  });
});

/**
 * ═══ REDESIGN-R4 R40 — the reset is a dialog that names its exact scope ═══
 *
 * The scope it may claim is the code's: App's `recommencer` creates the new
 * shop from the old one's name, zone and category only (the service gives
 * every other field its default — storefront-core `decideCreate`), deletes
 * nothing, and the old address keeps answering. Her sales are not named: the
 * new shop rides a new reseller id. These walk the dialog on the mounted
 * screen; the wire is the witness that only the confirm sends anything.
 */
describe('R40 — « Repartir avec une nouvelle adresse ? », a dialog over Personnaliser', () => {
  const dialogue = (screen: Awaited<ReturnType<typeof surK1>>['screen']) =>
    screen.tree.root.findAll((x) => (x.type as unknown) === 'Modal' && x.findAll((y) => y.props['children'] === 'Repartir avec une nouvelle adresse ?').length > 0)[0];

  it('opens from the quiet action and shows her shop, its current link, « Ce qui change » and « Ce qui est gardé » — nothing sent', async () => {
    const { screen, fils } = await surK1();
    expect(dialogue(screen), 'CONTROL — no dialog before the tap').toBeUndefined();
    await screen.press('Recommencer ma boutique');
    expect(dialogue(screen), 'the dialog is on screen').toBeDefined();
    const lu = screen.texts();
    const i = (f: string): number => lu.findIndex((x) => x.includes(f));
    // The parent record: the name the new address is made from, and today's link.
    expect(i(NOM)).toBeGreaterThan(-1);
    expect(i(`https://shop-plus.pages.dev/v/${OLD_SLUG}`), JSON.stringify(lu.slice(-20))).toBeGreaterThan(-1);
    // What changes, then what is kept — in that order, each line on screen.
    const change = ['Ce qui change', 'Une nouvelle adresse, tirée du nom de votre boutique.', 'Vos photos, vos couleurs et votre en-tête repartent de zéro.', 'Votre phrase d’accueil, votre présentation, vos produits à la une et vos notes vocales aussi.', 'Vos produits seront à réajouter depuis « Opportunités ».',
      // Her old shop is taken offline first: its link opens the closed card that
      // names it (« … n’est pas en ligne »), not her old page.
      'Votre ancienne boutique ne sera plus en ligne : son ancien lien le dira.'];
    const garde = ['Ce qui est gardé', 'Le nom de votre boutique et son quartier.'];
    expect(lu.some((x) => x.includes('L’ancien lien continuera')), 'never promises the old page').toBe(false);
    for (const l of [...change, ...garde]) expect(i(l), l).toBeGreaterThan(-1);
    expect(i('Ce qui change')).toBeLessThan(i('Ce qui est gardé'));
    // It never speaks of sales or orders: this phone cannot promise where they go.
    const dansLeDialogue = dialogue(screen)!.findAll((y) => typeof y.props['children'] === 'string').map((y) => String(y.props['children']));
    expect(dansLeDialogue.length, 'CONTROL — the dialog’s own strings are read').toBeGreaterThan(8);
    expect(dansLeDialogue.filter((x) => /vente|commande/i.test(x))).toEqual([]);
    expect(screen.canPress('Oui, changer d’adresse')).toBe(true);
    expect(fils.calls.filter((c) => c.method === 'POST'), 'opening the dialog sends nothing').toHaveLength(0);
    screen.unmount();
  });

  it('« Garder mon adresse » closes the dialog with nothing on the wire', async () => {
    const { screen, fils } = await surK1();
    await screen.press('Recommencer ma boutique');
    await screen.press('Garder mon adresse');
    expect(dialogue(screen), 'the dialog is closed').toBeUndefined();
    expect(fils.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(screen.canPress('Recommencer ma boutique')).toBe(true);
    screen.unmount();
  });

  it('the phone’s Back closes it exactly like « Garder mon adresse »', async () => {
    const { screen, fils } = await surK1();
    await screen.press('Recommencer ma boutique');
    const d = dialogue(screen);
    expect(typeof d?.props['onRequestClose'], 'the dialog answers the phone’s Back').toBe('function');
    await act(async () => {
      (d!.props['onRequestClose'] as () => void)();
    });
    await screen.settle();
    expect(dialogue(screen)).toBeUndefined();
    expect(fils.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    screen.unmount();
  });

  it('confirming closes the dialog and runs today’s act: unpublish OLD, one create, publish NEW', async () => {
    const { screen, fils } = await surK1();
    await screen.press('Recommencer ma boutique');
    await screen.press('Oui, changer d’adresse');
    await screen.settle();
    expect(dialogue(screen), 'the dialog leaves once she confirms').toBeUndefined();
    expect(fils.calls.filter((c) => c.path === `/storefronts/${OLD_ID}/unpublish`)).toHaveLength(1);
    const creates = fils.calls.filter((c) => c.path === '/storefronts' && c.method === 'POST');
    expect(creates).toHaveLength(1);
    expect(fils.calls.filter((c) => c.path === `/storefronts/${String(creates[0]!.body?.['id'])}/publish`)).toHaveLength(1);
    screen.unmount();
  });
});
