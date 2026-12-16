import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ R4-SUITE (2026-12-16) — the seller app's findings, each walked RED first ═══
 *
 * A full read of the finished R4 redesign found these on the live app. Each walk
 * reproduces what she met, on the REAL App with only `globalThis.fetch` faked
 * (the fake service is the one the outbox walks certify against the Worker).
 *
 * NEVER CLAIMED: anything about appearance — the double lays out nothing.
 */

const PV_A = 'pv-bazin';
const NAMES: Record<string, string> = { [PV_A]: 'Bazin riche' };

const offer = (pv: string) => ({
  productVersionId: pv,
  offerVersion: 'ov-1',
  basePrice: 10_000,
  resellerCommission: 1_000,
  available: 5,
  productName: NAMES[pv] ?? pv,
  assetRefs: [] as string[],
  category: 'mode',
});

function storefront(curated: readonly string[]) {
  return {
    id: 'SF', resellerId: 'RS', slug: 'boutique-0001', discoverable: true, curatedItems: [...curated],
    name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
    createdAt: '2026-09-12T08:00:00.000Z', updatedAt: '2026-09-12T08:00:00.000Z',
    tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
    sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  };
}

function service(opts: { offers: readonly string[]; curated: readonly string[] }): {
  routes: Route[];
  state: { curated: string[]; publishes: { pid: string; markup: number }[] };
} {
  const state = { curated: [...opts.curated], publishes: [] as { pid: string; markup: number }[] };
  const routes: Route[] = [
    (path) =>
      path === '/supply-projections'
        ? { status: 200, json: { offers: opts.offers.map(offer), diagnostic: { status: 'ok', refusals: [] } } }
        : null,
    (path, body) => {
      if (path !== '/listings') return null;
      const pid = typeof body?.['productVersionId'] === 'string' ? (body['productVersionId'] as string) : '';
      const markup = typeof body?.['markup'] === 'number' ? (body['markup'] as number) : NaN;
      state.publishes.push({ pid, markup });
      if (!state.curated.includes(pid)) state.curated.push(pid);
      return { status: 200, json: { status: 'published' } };
    },
    (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
    (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: storefront(state.curated) as never } : null),
    (path) => (/^\/listings\/by-pid\//.test(path) ? { status: 404, json: { error: 'not_found' } } : null),
  ];
  return { routes, state };
}

/** The network switch: `ecrituresMortes` kills only her sends (the add), `mort` kills everything. */
function reseau(): { mort: boolean; ecrituresMortes: boolean } {
  const etat = { mort: false, ecrituresMortes: false };
  const fil = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit): Promise<Response> => {
    const ecriture = (init?.method ?? 'GET') !== 'GET';
    if (etat.mort || (etat.ecrituresMortes && ecriture)) throw new TypeError('Network request failed');
    return fil(input, init);
  }) as typeof fetch;
  return etat;
}

async function laisserPasser(screen: Awaited<ReturnType<typeof mountApp>>): Promise<void> {
  for (let i = 0; i < 8; i++) await screen.settle();
}

const champMontant = (screen: Awaited<ReturnType<typeof mountApp>>): unknown =>
  screen.tree.root
    .findAllByType('TextInput' as never)
    .find((i) => String(i.props['accessibilityLabel'] ?? '').includes('Vous ajoutez'))?.props['value'];

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  vi.useRealTimers();
});

describe('R4-SUITE — the seller app', () => {
  it('finding 2 — after a relaunch, a kept add reads HER amount, and « Appliquer » never rewrites it with the default', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const premier = await mountApp();
    await premier.press('Opportunités');
    await premier.press('Bazin riche');
    net.ecrituresMortes = true;
    await premier.press('Ajouter à ma boutique');
    await premier.settle();
    await premier.press('Voir dans ma boutique');
    await premier.settle();
    await premier.press('Ouvrir Bazin riche');
    await premier.press('Changer le montant ajouté');
    await premier.type('500', 'Vous ajoutez, en FCFA');
    await premier.press('Appliquer ce montant');
    await laisserPasser(premier);
    expect(premier.shows('En attente d’envoi')).toBe(true);
    premier.unmount();

    // ── COLD BOOT: the feed answers, her sends still cannot leave ──────────
    const second = await mountApp();
    await second.press('Boutique');
    await laisserPasser(second);
    await second.press('Ouvrir Bazin riche');
    await second.settle();
    expect(second.shows('En attente d’envoi')).toBe(true);
    expect(second.texts().join(' | '), 'her cliente price is base + HER 500').toMatch(/10[\s  ]500/);
    await second.press('Changer le montant ajouté');
    expect(champMontant(second), 'the sheet opens on the amount that will sign').toBe('500');
    await second.press('Appliquer ce montant');
    await laisserPasser(second);
    await second.press('← Retour');
    net.ecrituresMortes = false;
    await second.press('Envoyer maintenant');
    await laisserPasser(second);
    const pubs = w.calls.filter((c) => c.path === '/listings');
    expect(pubs.at(-1)?.body?.['markup'], 'the replay signs HER amount, never the default').toBe(500);
    second.unmount();
  }, 30_000);
});

/** Press the phone's Back. The double is imported AFTER the mount so it is the instance the App got. */
async function retourTelephone(screen: Awaited<ReturnType<typeof mountApp>>): Promise<{ quitte: boolean }> {
  const { BackHandler } = await import('./doubles/react-native');
  BackHandler.quitte = false;
  await act(async () => {
    BackHandler.simuler();
  });
  await laisserPasser(screen);
  return { quitte: BackHandler.quitte };
}

describe('R4-SUITE — Android Back goes back one step, and leaves only from Accueil', () => {
  it('a product page → Back → the Opportunités list; Accueil → Back → the phone leaves the app', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    wire(svc.routes);
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    expect(screen.canPress('Ajouter à ma boutique')).toBe(true);
    const r1 = await retourTelephone(screen);
    expect(r1.quitte, 'Back did not leave the app from a product').toBe(false);
    expect(screen.canPress('Ajouter à ma boutique'), 'the product page closed').toBe(false);
    expect(screen.canPress('Bazin riche'), 'she is back on the list she came from').toBe(true);
    const r2 = await retourTelephone(screen);
    expect(r2.quitte, 'from a hub, Back goes to Accueil first').toBe(false);
    const r3 = await retourTelephone(screen);
    expect(r3.quitte, 'from Accueil, the phone may leave').toBe(true);
    screen.unmount();
  }, 30_000);
});

describe('R4-SUITE — a shop that could not be read is said, asked again, and never shown as empty', () => {
  it('first read fails: no « Aucun produit ajouté », the sentence and « Réessayer »; her press reads it and her shop appears', async () => {
    const svc = service({ offers: [PV_A], curated: [PV_A] });
    let boutiqueMorte = true;
    const panne: Route = (path) => (boutiqueMorte && /^\/storefronts\/[^/]+$/.test(path) ? { status: 503, json: { error: 'unavailable' } } : null);
    const w = wire([panne, ...svc.routes]);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisserPasser(screen);
    expect(w.calls.some((c) => /^\/storefronts\/[^/]+$/.test(c.path)), 'CONTROL — her shop was asked').toBe(true);
    expect(screen.shows('Aucun produit ajouté'), JSON.stringify(screen.texts())).toBe(false);
    expect(screen.shows('Votre boutique n’a pas pu être lue. Vérifiez le réseau, puis réessayez.')).toBe(true);
    boutiqueMorte = false;
    await screen.press('Réessayer');
    await laisserPasser(screen);
    expect(screen.shows('Boutique test'), 'her shop, read on her press').toBe(true);
    expect(screen.shows('Votre boutique n’a pas pu être lue. Vérifiez le réseau, puis réessayez.')).toBe(false);
    expect(screen.canPress('Ouvrir Bazin riche'), 'her product is back').toBe(true);
    screen.unmount();
  }, 30_000);

  it('with an add waiting on the phone: the waiting product stays on her list beside the sentence', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const panne: Route = (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 503, json: { error: 'unavailable' } } : null);
    wire([panne, ...svc.routes]);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    net.ecrituresMortes = true;
    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);
    await screen.press('Voir dans ma boutique');
    await laisserPasser(screen);
    expect(screen.shows('Votre boutique n’a pas pu être lue. Vérifiez le réseau, puis réessayez.'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.canPress('Ouvrir Bazin riche'), 'her waiting add is still on her list').toBe(true);
    expect(screen.shows('En attente d’envoi')).toBe(true);
    screen.unmount();
  }, 30_000);
});

describe('R4-SUITE — Opportunités keeps her place when she comes back from a product', () => {
  // What this pins is what the app ASKS of the phone (the list's starting
  // offset when it mounts again), never what the phone draws: the double lays
  // out nothing, and the real scroll stays with his eyes on a phone.
  const grille = (screen: Awaited<ReturnType<typeof mountApp>>) =>
    screen.tree.root.findAll((n) => (n.type as unknown) === 'ScrollView' && typeof n.props['onScroll'] === 'function')[0];

  it('scrolled to 1 200, a product opened and closed: the list mounts again at 1 200', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    wire(svc.routes);
    const screen = await mountApp();
    await screen.press('Opportunités');
    await laisserPasser(screen);
    const avant = grille(screen);
    expect(avant, 'CONTROL — the grid is the scroller with onScroll').toBeDefined();
    await act(async () => {
      (avant!.props['onScroll'] as (e: unknown) => void)({ nativeEvent: { contentOffset: { x: 0, y: 1_200 } } });
    });
    await screen.press('Bazin riche');
    expect(grille(screen), 'the product page replaced the grid').toBeUndefined();
    await screen.press('← Retour');
    await laisserPasser(screen);
    const apres = grille(screen);
    expect(apres, 'back on the grid').toBeDefined();
    expect((apres!.props['contentOffset'] as { y?: number } | undefined)?.y, 'her place').toBe(1_200);
    screen.unmount();
  }, 30_000);
});
