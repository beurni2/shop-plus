import { act, type ReactTestInstance } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — ACCUEIL-PRO: the first screen, real bytes only ═══
 *
 * FOUNDER, 2026-08-17: « Fix the accueil as well remove all mocks, and make
 * very professional and well detailed and very simple ». The money block and
 * the sales rows were already honest (ACCUEIL-HONESTY-1); what was still fake
 * was the IDENTITY — « Aïcha », the « Gounghin » quartier, an unconditional
 * vérifié badge — plus a « Comment ça marche » pill wired to nothing and the
 * Cercle card's « 214 membres » demo count. These walks read the MOUNTED tree:
 *   1. the shop card is HER shop — name, zone, the badge only when live
 *      (REDESIGN-R4 phase 2: the header became R09's shop card);
 *   2. no shop resolved → an honest sentence, NO badge, NO borrowed name;
 *   3. « Explorer les produits » still reaches the product grid;
 *   4. no door into the demo Cercle: the SP9 screens stay mounted under the
 *      founder's scoped override, but nothing on the home screen opens them
 *      (founder, 2026-11-26: hide it until the Cercle is built);
 *   5. none of the retired demo bytes can come back.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const NOM = 'Boutique test';

const offer = () => ({
  productVersionId: PV,
  offerVersion: 'ov-1',
  basePrice: 10_000,
  resellerCommission: 1_000,
  available: 5,
  productName: 'Bazin riche',
  assetRefs: [] as string[],
  category: 'mode',
});

const storefront = () => ({
  id: SF_ID,
  resellerId: 'RS',
  slug: SLUG,
  discoverable: true,
  curatedItems: [PV],
  name: NOM,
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
});

/** CONTRACT-CERTIFIED to `storefront-service` (same rows as rendu-partager):
 *  the list answers `{id, slug, name}` rows; the by-id read answers the canon
 *  Storefront. The sales feed route is deliberately NOT wired: the accueil's
 *  money block must answer with its honest silence, never a figure. */
const routes: Route[] = [
  (path) =>
    path === '/supply-projections'
      ? { status: 200, json: { offers: [offer()], diagnostic: { status: 'ok', refusals: [] } } }
      : null,
  (path) =>
    path === '/storefronts'
      ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: NOM, discoverable: true }] as never }
      : null,
  (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: storefront() as never } : null),
];

/** The same world with NO storefront — the day before she creates her shop. */
const routesSansBoutique: Route[] = [
  routes[0]!,
  (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
];

/** A shop RECORD without the live listing: the by-id read answers her
 *  storefront while the admin list answers no row — the state between a save
 *  landing and the listing catching up. Her name is true; « live » is not yet. */
const routesNonListee: Route[] = [
  routes[0]!,
  (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
  routes[2]!,
];

/** Her account on the device, as the entrance writes it (same store as rendu-profil). */
async function seedCompte(): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify({ accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' }));
  await expoAccessCodeStore().write('SPS-AAAA-BBBB-CCCC-DDDD');
}

/** The same world, with the account book answering her session. */
const routesAvecCompte: Route[] = [
  ...routes,
  (path) =>
    path === '/reseller/session'
      ? { status: 200, json: { ok: true, accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } }
      : null,
];

/** The hub's OWN sentence: only the mounted Cercle hub prints it. */
const HUB_CERCLE = 'vos membres, vos campagnes.';

/** Every control a thumb can press, innermost, in render order — the same
 *  rule the harness's `press` uses, without needing a label in advance. */
function controles(screen: Screen): ReactTestInstance[] {
  const atteignable = (n: ReactTestInstance): boolean => {
    for (let c: ReactTestInstance | null = n; c !== null; c = (c.parent as ReactTestInstance | null) ?? null) {
      if (c.props['pointerEvents'] === 'none') return false;
    }
    return true;
  };
  const tous = screen.tree.root.findAll(
    (n) => typeof n.props['onPress'] === 'function' && n.props['disabled'] !== true && atteignable(n),
  );
  return tous.filter((h) => !tous.some((o) => o !== h && h.findAll((n) => n === o).length > 0));
}

const nomDe = (n: ReactTestInstance): string => {
  const morceaux: string[] = [];
  const marche = (enfants: readonly (ReactTestInstance | string)[]): void => {
    for (const e of enfants) typeof e === 'string' ? morceaux.push(e) : marche(e.children);
  };
  marche(n.children);
  const a11y = n.props['accessibilityLabel'];
  return `${morceaux.join('')}${typeof a11y === 'string' ? ` [${a11y}]` : ''}`;
};

/** Press every control of a freshly mounted screen, one per mount, and name
 *  each one after which the Cercle hub is on screen. */
async function balayer(monter: () => Promise<Screen>): Promise<string[]> {
  const premier = await monter();
  const noms = controles(premier).map(nomDe);
  premier.unmount();
  expect(noms.length, 'the sweep must see the screen’s controls').toBeGreaterThan(3);
  const atterrit: string[] = [];
  for (let i = 0; i < noms.length; i += 1) {
    const screen = await monter();
    const c = controles(screen)[i];
    expect(c, `control #${i} (${noms[i]}) is gone on a fresh mount`).toBeDefined();
    expect(nomDe(c!), `control #${i} is a different control on a fresh mount`).toBe(noms[i]);
    await act(async () => {
      (c!.props['onPress'] as () => void)();
      await Promise.resolve();
    });
    for (let k = 0; k < 4; k += 1) await screen.settle();
    if (screen.shows(HUB_CERCLE)) atterrit.push(noms[i]!);
    screen.unmount();
  }
  return atterrit;
}

async function surAccueil(r: Route[] = routes) {
  wire(r);
  const screen = await mountApp();
  await screen.settle();
  return screen;
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

describe('ACCUEIL-PRO — the first screen carries real bytes or honest silence', () => {
  it('the shop card is HER shop: real name, real zone, the vérifié mark — none of the demo identity', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 2, R09) — the header is now the shop
    // card under the greeting; the zone stands on its own line, no « · ».
    const screen = await surAccueil();
    const lu = screen.texts().join(' | ');
    expect(lu, `her real shop name leads the shop card — on screen: ${lu.slice(0, 400)}`).toContain(NOM);
    expect(screen.texts(), 'her real zone rides the name').toContain('Ouagadougou');
    expect(lu, 'the plain greeting renders').toContain('Bonjour');
    /**
     * THE MOCKS, ABSENT BY THEIR BYTES: the demo reseller's first name, her
     * invented quartier, the Cercle demo count, and the pill that pressed to
     * nothing. Each byte named so a regression names itself.
     */
    for (const demo of ['Aïcha', 'Gounghin', '214', 'Comment ça marche']) {
      expect(lu, `the demo byte « ${demo} » is back on the screen`).not.toContain(demo);
    }
    // The vérifié mark is PRESENT — her shop is live in this fixture.
    const { IconCoche } = await import('../src/ui/icons');
    expect(screen.tree.root.findAllByType(IconCoche).length).toBeGreaterThanOrEqual(1);
    // MARQUE-MOT-1 (AUDIT-SHOP-2 F-78) — « icons always paired with text »: the
    // mark says its word, « En ligne », and never stands alone.
    expect(lu, 'the mark must carry its word').toContain('En ligne');
    screen.unmount();
  });

  it('no shop resolved → an honest sentence, NO badge, NO borrowed name — on the accueil AND on Ma Vitrine', async () => {
    const screen = await surAccueil(routesSansBoutique);
    const lu = screen.texts().join(' | ');
    expect(lu, 'the honest no-shop sentence renders').toContain('Créez votre boutique : touchez « Boutique », en bas.');
    expect(lu).not.toContain(NOM);
    expect(lu).not.toContain('Aïcha');
    // An unconditional badge is a fake badge: no shop, no vérifié mark.
    const { IconCoche } = await import('../src/ui/icons');
    expect(screen.tree.root.findAllByType(IconCoche), 'a vérifié mark with no live shop').toHaveLength(0);
    expect(lu, 'no mark, no word either').not.toContain('En ligne');
    // Ma Vitrine's header holds the same law — its badge sites are SEPARATE
    // JSX from the accueil's, so this walk must stand on that screen too.
    await screen.press('Boutique');
    await screen.settle();
    expect(screen.texts().join(' | ')).not.toContain('Aïcha');
    expect(
      screen.tree.root.findAllByType(IconCoche),
      'a vérifié mark on Ma Vitrine with no live shop',
    ).toHaveLength(0);
    screen.unmount();
  });

  it('a shop record without the live listing: her name renders, the badge WAITS', async () => {
    /**
     * The vérifié mark answers to `liveShop` (the listing read-back), not to
     * the record read — a badge that rode the name alone would mark a shop
     * « live » the instant its row was saved. This world reaches the state the
     * inner guard exists for; without it, this test cannot redden.
     */
    const screen = await surAccueil(routesNonListee);
    const lu = screen.texts().join(' | ');
    expect(lu, 'her name renders from the record read').toContain(NOM);
    const { IconCoche } = await import('../src/ui/icons');
    expect(
      screen.tree.root.findAllByType(IconCoche),
      'the badge must wait for the live listing',
    ).toHaveLength(0);
    screen.unmount();
  });

  it('the money block answers with its honest silence — never a figure without a sale', async () => {
    const screen = await surAccueil();
    const lu = screen.texts().join(' | ');
    // The feed route is unwired: no honest number exists, so a SENTENCE renders
    // (ACCUEIL-HONESTY-1) — and the retired demo figures cannot come back.
    expect(lu, 'no demo monthly figure').not.toContain('34 500');
    expect(lu, 'no demo month').not.toContain('juin');
    expect(
      screen.shows("Vos gains sont prêts à s'afficher.") ||
        screen.shows('Lecture de vos gains…') ||
        screen.shows("Rien n'est perdu. Vos ventes vous attendent ici."),
      `one of the honest silence sentences renders — on screen: ${lu.slice(0, 600)}`,
    ).toBe(true);
    screen.unmount();
  });

  it('« Explorer les produits » reaches the product grid', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 2, R09) — « Trouver des produits à
    // vendre » became the pack's « Explorer les produits »; on the daily home
    // the filled button is « Partager ma boutique » (the R09 preview).
    const screen = await surAccueil();
    await screen.press('Explorer les produits');
    await screen.settle();
    expect(screen.shows('Bazin riche'), `the grid did not open: ${JSON.stringify(screen.texts().slice(0, 20))}`).toBe(true);
    screen.unmount();
  });

  it('POLICE-MESURE — the first paint waits for the real faces, and NEVER for a broken one', async () => {
    /**
     * FOUNDER, 2026-08-17, zoomed screenshot: the « e » of « vendre » sliced
     * down the middle INSIDE a button with wide empty space on both sides, and
     * « gagnez vo » cut on the line above. The box was never the problem — the
     * MEASUREMENT was: `useFonts` was fired and its result discarded, so the
     * first screen was laid out in the system fallback and then drawn in
     * Instrument Sans / Bricolage, which are wider. Every glyph past the
     * measured width is clipped. It hits the accueil alone because that is the
     * only screen painted inside the font-loading window — Partager, reached
     * later, always measured correctly.
     *
     * The old comment called the fallback « metrics-close ». His phone says it
     * is not, and a first paint measured in the wrong font is a first paint
     * that lies about its own width.
     */
    vi.resetModules();
    /** The alias routes several expo modules through ONE double, so the mock
     *  keeps every other export and overrides `useFonts` alone. */
    vi.doMock('expo-font', async () => ({
      ...(await vi.importActual<Record<string, unknown>>('expo-font')),
      useFonts: () => [false, null],
    }));
    wire(routes);
    const attente = await mountApp();
    expect(
      attente.texts(),
      'the screen painted — and measured itself — before the faces resolved',
    ).toHaveLength(0);
    attente.unmount();

    // …and a face that FAILS must never hold the app hostage.
    vi.resetModules();
    vi.doMock('expo-font', async () => ({
      ...(await vi.importActual<Record<string, unknown>>('expo-font')),
      useFonts: () => [false, new Error('face manquante')],
    }));
    wire(routes);
    const quandMeme = await mountApp();
    expect(quandMeme.shows('Bonjour'), 'a broken face blocked the whole app').toBe(true);
    quandMeme.unmount();

    /**
     * …and the wait is BOUNDED. A face fetched over a stalled LAN in Expo Go
     * neither loads nor errors, and an unbounded gate would leave her on an
     * empty screen for ever. Past the ceiling the app paints in the fallback —
     * what it did before this slice. The ceiling is IMPORTED, never copied, so
     * the test cannot drift from the number the app actually uses.
     */
    vi.resetModules();
    vi.useFakeTimers();
    vi.doMock('expo-font', async () => ({
      ...(await vi.importActual<Record<string, unknown>>('expo-font')),
      useFonts: () => [false, null],
    }));
    wire(routes);
    const borne = await mountApp();
    expect(borne.texts(), 'the gate must hold before the ceiling').toHaveLength(0);
    const { PLAFOND_ATTENTE_POLICES_MS } = await import('../App');
    await act(async () => {
      vi.advanceTimersByTime(PLAFOND_ATTENTE_POLICES_MS + 100);
    });
    await borne.settle();
    expect(borne.shows('Bonjour'), 'the bounded wait never released the screen').toBe(true);
    borne.unmount();
    vi.useRealTimers();
    vi.doUnmock('expo-font');
  });

  it('CTA-ENTIÈRE — the label stands alone on the button, and the tagline is said ONCE', async () => {
    /**
     * FOUNDER, 2026-08-17, from his phone: « the "trouver des produits à
     * vendre" the end is cut, and also remove the little cube ». The button was
     * a `flexDirection: 'row'` box with NO horizontal padding, and RN defaults
     * `flexShrink: 0` — so the icon took its width first and the label, unable
     * to shrink or wrap, ran past the button and was clipped mid-word.
     *
     * WHAT THIS WALK MAY AND MAY NOT SAY: it can count the cube (a component
     * in the tree) and count how many times a sentence is printed (content).
     * It may NOT claim the label is un-clipped — that is layout, which no walk
     * in this repo is allowed to assert; the box's own shape is pinned in
     * `ui-kit.test.ts`, and his eyes on the phone are the last check.
     */
    const screen = await surAccueil();
    const { IconProduits } = await import('../src/ui/icons');
    // The ONE cube left on the accueil is the dock's « Opportunités » tab —
    // a canon tab glyph paired with its label. The button carries none.
    expect(
      screen.tree.root.findAllByType(IconProduits),
      'the cube is back on the button (the dock tab is the only one allowed)',
    ).toHaveLength(1);
    // The tagline was printed TWICE — once as header chrome, once under
    // « Bonjour ». One screen, one sentence. PIN EVOLVED (REDESIGN-R4 phase
    // 2): the line under the greeting is now R09's « Votre activité, au même
    // endroit. », and the old tagline is gone with its key.
    const fois = screen.texts().filter((s) => s.includes('Votre activité, au même endroit.')).length;
    expect(fois, 'the line under the greeting is printed more than once').toBe(1);
    expect(screen.texts().join(' | ')).not.toContain('Choisissez de beaux produits');
    // …and the way to the products still says its whole sentence.
    expect(screen.canPress('Explorer les produits')).toBe(true);
    screen.unmount();
  });

  it('no door into the demo Cercle — with no account and with one — and the way to the products still works', async () => {
    for (const avecCompte of [false, true]) {
      resetFiles();
      if (avecCompte) await seedCompte();
      const screen = await surAccueil(avecCompte ? routesAvecCompte : routes);
      expect(screen.shows('Bonjour'), `the home screen did not mount (compte: ${String(avecCompte)})`).toBe(true);
      expect(screen.canPress('Mon Cercle'), `a Cercle door on the home screen (compte: ${String(avecCompte)})`).toBe(false);
      expect(screen.shows('Mon Cercle')).toBe(false);
      expect(screen.shows('Vendez ensemble, dans votre quartier.')).toBe(false);
      // The way to the products still says its whole sentence, and still lands.
      await screen.press('Explorer les produits');
      await screen.settle();
      expect(screen.shows('Bazin riche'), `the primary action did not reach the products: ${JSON.stringify(screen.texts().slice(0, 12))}`).toBe(true);
      screen.unmount();
    }
  });

  it('no control on the home screen lands on the Cercle hub — every one pressed, each on a fresh mount', async () => {
    // Each mount starts from the same device and a fresh app, whatever the previous press wrote.
    const atterrit = await balayer(async () => {
      vi.resetModules();
      resetFiles();
      await seedCompte();
      return surAccueil(routesAvecCompte);
    });
    expect(atterrit, 'these home controls open the demo Cercle hub').toEqual([]);
    const sansCompte = await balayer(async () => {
      vi.resetModules();
      resetFiles();
      return surAccueil(routes);
    });
    expect(sansCompte, 'these home controls open the demo Cercle hub (no account)').toEqual([]);
  }, 20_000); // a fresh full-app mount per control — the house budget for a full-app walk (rendu-file-attente)

  it('BADGE-FIABLE — one failed launch read must not hide the vérifié mark all session', async () => {
    /**
     * FOUNDER, 2026-08-17 (« fix these 2 things »): the badge answered to a
     * single launch-time list read; one patchy-2G failure hid the mark for the
     * whole session, for a genuinely live shop. This world fails that FIRST
     * read and heals the connection after — the mark must appear on a later
     * hub entry, not wait for a restart.
     */
    let appels = 0;
    const monde: Route[] = [
      routes[0]!,
      (path, body) => {
        if (path !== '/storefronts' || body !== null) return null;
        appels += 1;
        return appels === 1
          ? { status: 500, json: { error: 'indisponible' } }
          : { status: 200, json: [{ id: SF_ID, slug: SLUG, name: NOM, discoverable: true }] as never };
      },
      routes[2]!,
    ];
    wire(monde);
    const screen = await mountApp();
    await screen.settle();
    const { IconCoche } = await import('../src/ui/icons');
    // The failed read leaves the mark honestly absent…
    expect(screen.tree.root.findAllByType(IconCoche)).toHaveLength(0);
    // …and a later hub entry re-asks instead of staying blind until restart.
    await screen.press('Boutique');
    await screen.settle();
    await screen.press('Accueil');
    await screen.settle();
    expect(
      screen.tree.root.findAllByType(IconCoche).length,
      'the vérifié mark never recovered from one failed launch read',
    ).toBeGreaterThanOrEqual(1);
    screen.unmount();
  });

  it('publishing her shop reaches the accueil in the same breath — never « Créez votre boutique » after « En ligne »', async () => {
    /**
     * The false state this closes (verifier): `publishOnline` set only
     * `liveShop`; the accueil's honest-absent sentence answers to
     * `liveStorefront`, whose only re-readers are the vitrine/personnaliser
     * entry effects — and those DROP their in-flight answer when she leaves
     * early. Publish, hop to the accueil before the re-read lands, and the
     * screen told her to create the shop the toast just confirmed. The create
     * response carries the canon storefront; the app now adopts it directly.
     * This walk drives that exact journey.
     */
    /** THE PATCHY-2G WORLD, stated: before the create her id reads an honest
     *  404; the create POST succeeds (the worker's decision carries the canon
     *  storefront); and every read AFTER it FAULTS — the connection that had
     *  one POST left in it, which is this market's ordinary weather. Only the
     *  create response itself can tell the accueil the truth. (A dropped
     *  in-flight read has the same shape; the fault is the drivable form —
     *  the harness answers instantly, so a true mid-hop race cannot be held
     *  open here, and this world is the honest equivalent.) */
    let creee = false;
    const monde: Route[] = [
      routes[0]!,
      (path, body) => {
        if (path !== '/storefronts' || body === null) return null;
        creee = true; // the worker's create decision, canon storefront inside
        return { status: 200, json: { status: 'created', storefront: storefront() } as never };
      },
      (path, body) =>
        path === '/storefronts' && body === null
          ? creee
            ? { status: 500, json: { error: 'indisponible' } }
            : { status: 200, json: [] as never }
          : null,
      (path, body) =>
        /^\/storefronts\/[^/]+\/publish$/.test(path) && body !== null
          ? { status: 200, json: { status: 'published' } }
          : null,
      (path) =>
        /^\/storefronts\/[^/]+$/.test(path)
          ? creee
            ? { status: 500, json: { error: 'indisponible' } }
            : { status: 404, json: { error: 'not_found' } }
          : null,
    ];
    const fils = wire(monde);
    const screen = await mountApp();
    await screen.settle();
    expect(screen.shows('Créez votre boutique : touchez « Boutique », en bas.'), 'the walk must START from the honest absence').toBe(true);

    await screen.press('Boutique');
    await screen.settle();
    await screen.press('Personnaliser ma boutique');
    await screen.settle();

    /** SEED-NEUTRE — the first-run stack carries NONE of the demo identity:
     *  no « Chez Aïcha Mode », no « Gounghin », no demo « /v/aicha-4821 »
     *  where her link will be. And pressing publish on the UNFILLED form is
     *  refused with a sentence, never sent. */
    const k1 = screen.texts().join(' | ');
    for (const demo of ['Chez Aïcha Mode', 'Gounghin', 'aicha-4821', '8 articles']) {
      expect(k1, `the demo seed byte « ${demo} » is on the first-run stack`).not.toContain(demo);
    }
    // No shop, no articles — the K5 row states the honest zero, never the
    // demo catalog's count (verifier: « 8 articles » survived the first scan).
    expect(k1, 'the first-run article count must be the honest zero').toContain('0 épinglé(s) · 0 articles');
    // PIN EVOLVED (REDESIGN-R4 R37): the hub's button opens the review page; the
    // empty form is said there, before any send, and its primary rests.
    await screen.press('Mettre ma boutique en ligne');
    await screen.settle();
    expect(screen.shows('Pour publier, votre boutique a besoin d’un nom et d’un quartier.'), 'the empty form must be refused with a sentence').toBe(true);
    expect(screen.canPress('Publier ma boutique'), 'and never sent').toBe(false);

    // She names her shop the way the flow intends: Identité, then publish.
    // PIN EVOLVED (REDESIGN-R4 R37): Identité is reached from the review page, which she comes back to.
    await screen.press('Compléter mon identité');
    await screen.settle();
    await screen.type(NOM, 'NOM DE LA BOUTIQUE');
    await screen.type('Ouagadougou', 'QUARTIER');
    await screen.press('Enregistrer');
    await screen.settle();
    await screen.press('Publier ma boutique');
    await screen.settle();
    expect(screen.shows('En ligne : boutique-0001'), 'the publish toast must land first').toBe(true);
    /** THE PROPERTY THE FOUNDER NAMED (2026-08-18: « each time a reseller
     *  creates a boutique, the QR address reads the newly created boutique's
     *  name ») — pinned at the WIRE: the create body's shortCode is derived
     *  from the name she typed, and the slug the service mints is that
     *  shortCode lowercased. The fixture answers a fixed slug; this reads the
     *  REQUEST, which is the app's half of the property. */
    const envoye = fils.calls.filter((c) => c.path === '/storefronts' && c.method === 'POST');
    expect(envoye).toHaveLength(1);
    expect(String((envoye[0]!.body as Record<string, unknown>)['shortCode'])).toMatch(/^BOUTIQUETEST-\d{4}$/);

    // Leave the customize stack (no dock there), then hop home by the tab.
    // PIN EVOLVED (R4-SUITE): Personnaliser's own « Retour » is its one way out; the App chip is gone there.
    await screen.press('Retour');
    await screen.settle();
    await screen.press('Accueil');
    await screen.settle();
    const lu = screen.texts().join(' | ');
    expect(lu, 'the accueil must show the shop the service just confirmed').toContain(NOM);
    expect(lu, 'the create-your-shop sentence outlived the publish').not.toContain('Créez votre boutique');
    screen.unmount();
  });
});
