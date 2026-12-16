// node env has no localStorage; the favorites pins need a Storage-shaped fake.
const __m = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  getItem: (k: string) => __m.get(k) ?? null,
  setItem: (k: string, v: string) => void __m.set(k, v),
  removeItem: (k: string) => void __m.delete(k),
  clear: () => __m.clear(),
  key: (i: number) => [...__m.keys()][i] ?? null,
  get length() { return __m.size; },
} as Storage;
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { VitrineViewModel } from '../src/vitrine-view';
import { harnessProfil } from '../src/vitrine/flows';
import { renderVitrineEmpty, renderVitrineIndisponible, renderVitrineReady } from '../src/vitrine/render';
import { looksLikeProductForTest, httpStorefrontPort, VitrineOffline } from '../src/vitrine/profile';
import { toggleFavorite, resetFavoritesCache } from '../src/vitrine/favorites';
import {
  vitrineSlugFromPath,
  deployBaseFromPath,
  vitrineHref,
  signedHref,
  recordVitrineArrival,
  readArrivals,
  resolveVitrineSlug,
  type VitrineIdentity,
} from '../src/vitrine-link';

/**
 * WO-7.1 Part B — the vitrine + the ONE LINK-FORMAT LAW. These pin the
 * founder's condition 2 (canon /v/{slug} link form, pathname routing) and the
 * SP-I03 no-leak + Part 6.1 trust-before-products invariants.
 */

const model: VitrineViewModel = {
  resellerName: 'Aïcha',
  zone: 'Rood Woko, Ouagadougou',
  products: [
    { productName: 'Bazin riche brodé', priceFcfa: 11_500, inStock: true },
    { productName: 'Foulard wax', priceFcfa: 3_500, inStock: false },
  ],
};

describe('the ONE LINK-FORMAT LAW — the app READS the canon /v/{slug} form (it never emits one)', () => {
  // BUNDLE-SANS-ZOD-1 (AUDIT-SHOP-2 F-21): `identityLinkSuffix`/`identityLink`
  // were the buyer bundle's only reason to import `@platform/contracts` at
  // runtime, and no app code called them. Emitting the link is the reseller
  // app's job; this surface parses it.
  it('the app routes /v/{slug} from location.pathname (base-tolerant), never from a query', () => {
    expect(vitrineSlugFromPath('/shop-plus/v/aicha-4821')).toBe('aicha-4821');
    expect(vitrineSlugFromPath('/v/aicha-4821')).toBe('aicha-4821');
    expect(vitrineSlugFromPath('/shop-plus/')).toBeUndefined();
    expect(vitrineSlugFromPath('/shop-plus/v/aicha-4821/')).toBe('aicha-4821');
  });

  it('the demo slug resolves to its identity; an unknown slug resolves to nothing', () => {
    expect(resolveVitrineSlug('aicha-4821')?.resellerId).toBe('res_aicha');
    expect(resolveVitrineSlug('inconnue-0000')).toBeUndefined();
  });
});

describe('BUG 2 — outbound vitrine navigation is base-aware (deploy sub-path safe, never 404)', () => {
  it('recovers the deploy base from the current route (sub-path deploy vs local root)', () => {
    // Pages sub-path deploy — the base must survive whatever route we navigate FROM
    expect(deployBaseFromPath('/shop-plus/s/aicha-4821')).toBe('/shop-plus');
    expect(deployBaseFromPath('/shop-plus/v/aicha-4821')).toBe('/shop-plus');
    expect(deployBaseFromPath('/shop-plus/')).toBe('/shop-plus');
    expect(deployBaseFromPath('/shop-plus/index.html')).toBe('/shop-plus');
    // local root — no base
    expect(deployBaseFromPath('/s/aicha-4821')).toBe('');
    expect(deployBaseFromPath('/')).toBe('');
  });

  it('vitrineHref lands under the SAME base the routing reads — never the origin root', () => {
    // the bug: a hardcoded `/v/{slug}` resolves off the origin root and 404s on Pages
    expect(vitrineHref('/shop-plus/s/aicha-4821', 'aicha-4821')).toBe('/shop-plus/v/aicha-4821');
    expect(vitrineHref('/shop-plus/', 'aicha-4821')).toBe('/shop-plus/v/aicha-4821');
    // local root keeps the canon root form
    expect(vitrineHref('/', 'aicha-4821')).toBe('/v/aicha-4821');
    expect(vitrineHref('/s/aicha-4821', 'aicha-4821')).toBe('/v/aicha-4821');
  });

  it('signedHref opens THAT product as the base-aware /s/{slug}?pid= achat offer (the tile-tap target)', () => {
    // the redesign vitrine tile-tap navigates here (replacing the retired
    // ?demo-journey route): the real pid rides ?pid= and resolves against her
    // catalog on land (BUG 3 fix), base-aware so Pages restores it via 404.html.
    expect(signedHref('/shop-plus/v/aicha-4821', 'aicha-4821', 'p2')).toBe('/shop-plus/s/aicha-4821?pid=p2');
    expect(signedHref('/', 'aicha-4821', 'p5')).toBe('/s/aicha-4821?pid=p5');
    // no pid → the bare signed offer (her first curated product on land)
    expect(signedHref('/shop-plus/', 'aicha-4821', '')).toBe('/shop-plus/s/aicha-4821');
  });
});

describe('SP-I03 — her prices only; no supplier identity, no commission, no split', () => {

  it('the model type cannot even carry supplier/commission (structural)', () => {
    // @ts-expect-error — no supplier field exists on the product model
    const leak: VitrineViewModel['products'][number] = { productName: 'x', priceFcfa: 1, inStock: true, supplierId: 'sup' };
    expect(leak.priceFcfa).toBe(1);
  });

  it('the checked-in no-supplier-contact gate fixture matches the vitrine view (pinning)', () => {
    // The standing SP-I03 gate (no-supplier-contact.mjs) scans THIS surface; the
    // fixture is pinned to the real view model so the gate never drifts from render.
    const view = resolveVitrineSlug('aicha-4821')!.view;
    const fixture = JSON.parse(
      readFileSync(
        join(import.meta.dirname, '../../../gates/fixtures/customer-surfaces/vitrine-view.json'),
        'utf8',
      ),
    );
    expect(view).toEqual(fixture);
  });
});

describe('A8 — landing on the vitrine records an IDENTITY-scope arrival (last-touch)', () => {
  it('records scope=identity with no offerId, and readArrivals returns it', () => {
    const map = new Map<string, string>();
    const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    const identity = resolveVitrineSlug('aicha-4821') as VitrineIdentity;
    const arrival = recordVitrineArrival(identity, '2026-07-13T00:00:00.000Z', 'corr-1', store);
    expect(arrival).toEqual({ resellerId: 'res_aicha', scope: 'identity', arrivedAt: '2026-07-13T00:00:00.000Z', correlationId: 'corr-1' });
    expect(arrival).not.toHaveProperty('offerId'); // identity scope forbids offerId
    expect(readArrivals(store)).toHaveLength(1);
  });
});

describe('PWA-CLEANUP-1 §4 — the retired Grand Teint vitrine renderer is GONE and its route is un-generatable', () => {
  it('no source under src/ can emit the retired ?demo-journey route', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.ts') || e.name.endsWith('.css') ? [join(dir, e.name)] : [],
      );
    for (const f of walk(join(import.meta.dirname, '..', 'src'))) {
      const src = readFileSync(f, 'utf8');
      expect(src.includes('demo-journey'), `${f} can still generate the retired ?demo-journey route`).toBe(false);
    }
  });
  it('vitrine-view exports NO renderer any more — only the SP-I03 types + reputationText', async () => {
    const mod = await import('../src/vitrine-view');
    expect(Object.keys(mod).sort()).toEqual(['reputationText']);
    expect('renderVitrine' in mod).toBe(false);
  });
});

/* ------------------------------------------------- BUYER-LIVE-WIRE-2 -- */

describe('BUYER-LIVE-WIRE-2 — a REAL /v/{slug} entry reaches the env-gated port', () => {
  it('A REAL PATH TAKES NO DEMO PROFIL — this is the whole defect, by value', () => {
    // `mountVitrine` picks the demo adapter whenever `harness.profil` is TRUTHY.
    // The route used to pass `'default'` for an absent param, so a real shared
    // link was pinned to the demo adapter and VITE_STOREFRONT_BASE could not be
    // read no matter how correctly it was set. `undefined` is what routes a real
    // entry to `resolveStorefrontPort()`.
    expect(harnessProfil(true, null)).toBeUndefined();
    // …and a real path ignores the lever even when one is present, because a
    // shared link must never be steerable into demo data by a query string.
    expect(harnessProfil(true, 'perso')).toBeUndefined();
    expect(harnessProfil(true, 'vide')).toBeUndefined();
  });

  it('THE HARNESS KEEPS EVERY LEVER — the audit surface is not collateral damage', () => {
    expect(harnessProfil(false, null)).toBe('default');
    expect(harnessProfil(false, 'perso')).toBe('customised');
    expect(harnessProfil(false, 'vide')).toBe('empty');
    expect(harnessProfil(false, 'nonsense')).toBe('default');
  });

  it('THE ROUTE USES IT, and the always-truthy ternary is gone from main.ts', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    expect(main).toMatch(/profil: harnessProfil\(isRealVitrinePath, profilParam\)/);
    // The exact shape that shipped the bug — a ternary chain whose last branch is
    // the truthy 'default' — must not come back on this route.
    expect(main).not.toMatch(/profil: profilParam === 'perso' \? 'customised' : profilParam === 'vide' \? 'empty' : 'default'/);
    // and the real-path test is derived from the PATH, never from a query param
    expect(main).toMatch(/const isRealVitrinePath = vitrineSlugFromPath\(window\.location\.pathname\) !== undefined;/);
  });

  it('BOTH ROUTES NOW AGREE — /s/ and /v/ each send a real path to the env-gated port', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    // /s/ already had it right; the two disagreeing is what made this survive.
    expect(main).toMatch(/const port = isRealPath \? resolveStorefrontPort\(\) : demoStorefrontPort\(profil\)/);
    const flows = readFileSync(join(__dirname, '..', 'src/vitrine/flows.ts'), 'utf8');
    // COMPTE-CLIENTE-2 — a real entry may hand in the port it reads through
    // (the welcome step shares the boutique's FIRST read); what it hands in is
    // `resolveStorefrontPort()` itself, wrapped (main.ts, asserted below).
    expect(flows).toMatch(/harness\.profil \? demoStorefrontPort\(harness\.profil\) : \(harness\.port \?\? resolveStorefrontPort\(\)\)/);
    expect(main).toMatch(/const lecture = resolveStorefrontPort\(\);/);
  });
});

/* ------------------------------------------------- BUYER-LIVE-WIRE-3 -- */

describe('BUYER-LIVE-WIRE-3 — a REAL product renders; the demo seed is not the only source', () => {
  const sfReal = {
    id: 'sf-1869', resellerId: 'rs-1869', slug: 'chezaichamod-1869',
    name: 'Chez Aïcha Mod', zone: 'Ouagadougou', category: 'Général',
    tagline: '', bio: '', theme: 'laterite' as const,
    cover: { status: 'none' as const }, avatar: { mode: 'monogram' as const },
    curatedItems: ['pv-real-0001'], featuredItems: [], sections: [],
    discoverable: false, createdAt: 'T', updatedAt: 'T',
  };
  const trust = { deliveredCount: 0, rating: '', reviewCount: 0, demo: false };
  const described = [
    { pid: 'pv-real-0001', name: 'Bogolan brodé', priceFcfa: 9_200, inStock: true, assetRefs: [] as string[] },
  ];

  it('THE PRODUCT APPEARS — a productVersionId is not a seed pid, and that was the whole failure', () => {
    // Before this fix the grid mapped curatedItems through the DEMO SEED, so a
    // real pid resolved to nothing and a shop with a genuine published product
    // rendered ZERO TILES. The founder saw exactly that: « it opens the boutique
    // but no product is in there ».
    const html = renderVitrineReady(sfReal as never, trust, { fromProduct: false }, {}, described);
    expect(html).toContain('Bogolan brodé');
    expect(html).toContain('data-pid="pv-real-0001"');
    // …and the price is HER signed price, rendered verbatim
    expect(html).toMatch(/9\D?200/);
  });

  it('WITHOUT DESCRIBED PRODUCTS THE SEED PATH SURVIVES — the offline harness is not collateral damage', () => {
    const sfDemo = { ...sfReal, curatedItems: ['p1'] };
    const html = renderVitrineReady(sfDemo as never, trust, { fromProduct: false }, {});
    expect(html).toContain('Robe brodée bogolan'); // the p1 seed name
  });

  it('A REAL PID WITH NO DESCRIPTION STILL RENDERS NOTHING — omission stays honest', () => {
    // The service omits what it cannot describe; the renderer must not invent.
    const html = renderVitrineReady(sfReal as never, trust, { fromProduct: false }, {}, []);
    expect(html).not.toContain('Bogolan');
    expect(html).not.toContain('Robe brodée'); // and NEVER falls back to demo data
  });

  it('THE GRID FOLLOWS curatedItems ORDER, and épuisé sorts last', () => {
    const sfTwo = { ...sfReal, curatedItems: ['pv-a', 'pv-b', 'pv-c'] };
    const three = [
      { pid: 'pv-a', name: 'Alpha', priceFcfa: 100, inStock: false, assetRefs: [] as string[] },
      { pid: 'pv-b', name: 'Bravo', priceFcfa: 200, inStock: true, assetRefs: [] as string[] },
      { pid: 'pv-c', name: 'Charlie', priceFcfa: 300, inStock: true, assetRefs: [] as string[] },
    ];
    const html = renderVitrineReady(sfTwo as never, trust, { fromProduct: false }, {}, three);
    expect(html.indexOf('Bravo')).toBeLessThan(html.indexOf('Charlie'));
    expect(html.indexOf('Charlie')).toBeLessThan(html.indexOf('Alpha')); // épuisé last
  });
});

/* ------------------------------------------------- BUYER-LIVE-WIRE-4 -- */

describe('BUYER-LIVE-WIRE-4 — tapping a REAL tile opens the buyer flow, not the not-found', () => {
  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');

  it('THE PRODUCT PAGE PREFERS THE DESCRIBED PRODUCT — the seed-only lookup is gone', () => {
    // The defect: `const product = seed ? productFromSeed(seed) : undefined` meant a
    // real productVersionId resolved to nothing and a tapped tile landed on the
    // honest not-found instead of C1. Described wins; seed is the offline fallback.
    expect(main).toMatch(/const described = resolved\.products\?\.find\(\(p\) => p\.pid === pid\);/);
    expect(main).toMatch(/const product = described \?\? \(seed \? productFromSeed\(seed\) : undefined\);/);
    // the exact shape that shipped the bug must not come back
    expect(main).not.toMatch(/const product = seed \? productFromSeed\(seed\) : undefined;/);
  });

  it('AN UNRESOLVABLE PID STILL FALLS TO THE HONEST NOT-FOUND — no silent product swap', () => {
    // PWA-CLEANUP-1 §1 stays intact: a wrong link says so rather than selling a
    // neighbouring product. The guard is unchanged, only its input got wider.
    expect(main).toMatch(/if \(!product\) \{/);
    expect(main).toMatch(/mountVitrine\(app as HTMLElement, signedSlug, \{ etat: 'invalid' \}\)/);
  });

  it('BOTH BUYER SURFACES RESOLVE A PID THE SAME WAY — they cannot disagree about what it means', () => {
    const render = readFileSync(join(__dirname, '..', 'src/vitrine/render.ts'), 'utf8');
    // the grid: described wins, seed only when none were supplied
    expect(render).toMatch(/described !== undefined/);
    // the product page: the same precedence, expressed on one line
    expect(main).toMatch(/described \?\? \(seed/);
  });

  it('THE TILE CARRIES THE PID THE PRODUCT PAGE READS — the tap round-trips', () => {
    const render = readFileSync(join(__dirname, '..', 'src/vitrine/render.ts'), 'utf8');
    expect(render).toMatch(/data-action="produit" data-pid="\$\{esc\(p\.pid\)\}"/);
    const flows = readFileSync(join(__dirname, '..', 'src/vitrine/flows.ts'), 'utf8');
    expect(flows).toMatch(/signedHref\(window\.location\.pathname, slug, pid\)/);
    expect(main).toMatch(/const pidParam = params\.get\('pid'\);/);
    expect(main).toMatch(/const pid = pidParam \|\| defaultPid;/);
  });
});

/* ------------------------------------------------------------ MEDIA-2 -- */

/**
 * HER PHOTOGRAPH REACHES THE CLIENTE, or the badge language is spent on a lie.
 *
 * PERSONNALISER-MEDIA-1 made `cover.status:'live'` REAL (a genuine upload writes
 * it) but nothing here rendered `cover.url` — `grep -rn "cover\.url" src/` found
 * NOTHING. So the cliente got a brown gradient captioned « PHOTO DE COUVERTURE »:
 * a label asserting a photograph she cannot see. While the status was demo-fed
 * that placeholder was honest; the moment it became real it became a false claim.
 */
describe('MEDIA-2 — the cover photograph is RENDERED, not captioned', () => {
  const base = {
    id: 'sf-cov', resellerId: 'rs-cov', slug: 'chez-cov-1',
    name: 'Chez Aïcha Mod', zone: 'Ouagadougou', category: 'Général',
    tagline: '', bio: '', theme: 'laterite' as const,
    avatar: { mode: 'monogram' as const },
    curatedItems: [], featuredItems: [], sections: [],
    discoverable: true, createdAt: 'T', updatedAt: 'T',
  };
  const trust = { deliveredCount: 0, rating: '', reviewCount: 0, demo: false };
  const PHOTO = 'https://storefront-service.example.workers.dev/media/storefronts/sf-cov/cover/a.jpg';

  it('A LIVE COVER WITH A URL DRAWS AN <img> CARRYING THAT ADDRESS — asked small (PHOTOS-LEGERES-1)', () => {
    const sf = { ...base, cover: { status: 'live' as const, url: PHOTO } };
    const html = renderVitrineReady(sf as never, trust, { fromProduct: false }, {}, []);
    expect(html).toContain(`src="${PHOTO}?v=petite"`);
    expect(html).toContain('class="vt-cover-img"');
    // …and it does NOT caption a photograph, because it IS one
    expect(html).not.toContain('PHOTO DE COUVERTURE');
  });

  it('A LIVE COVER WITHOUT A URL KEEPS THE WOVEN HABILLAGE — no <img> pointing nowhere', () => {
    const sf = { ...base, cover: { status: 'live' as const } };
    const html = renderVitrineReady(sf as never, trust, { fromProduct: false }, {}, []);
    expect(html).not.toContain('vt-cover-img');
    expect(html).not.toContain('src=""');
    // …and it IS the live habillage, not a fall-through to the none branch — a
    // verifier proved this test stayed green when the branch was deleted.
    expect(html).toContain('vt-cover-live');
    expect(html).toContain('vt-cover-stripes-photo');
  });

  it('NO COVER IS STILL THE DESIGNED EMPTY STATE, never a broken image', () => {
    const sf = { ...base, cover: { status: 'none' as const } };
    const html = renderVitrineReady(sf as never, trust, { fromProduct: false }, {}, []);
    expect(html).not.toContain('vt-cover-img');
    expect(html).toContain('data-etat="none"');
  });

  it('THE URL IS ESCAPED — a storefront record is not a licence to inject markup', () => {
    const nasty = 'https://h/a.jpg" onerror="alert(1)';
    const sf = { ...base, cover: { status: 'live' as const, url: nasty } };
    const html = renderVitrineReady(sf as never, trust, { fromProduct: false }, {}, []);
    expect(html).not.toContain('onerror="alert(1)"');
  });
});

/**
 * MEDIA-2 round 2 — the AVATAR was B1 one layer down. `decideSetMedia` stored
 * `avatar:{mode:'photo',url}`, the projection carried it, the port delivered it,
 * and `identity()` drew the monogram initial unconditionally: « Votre portrait est
 * en ligne » was true of the record and false of every screen a cliente sees.
 */
describe('MEDIA-2 — the portrait is RENDERED, not replaced by an initial', () => {
  const base = {
    id: 'sf-av', resellerId: 'rs-av', slug: 'chez-av-1',
    name: 'Chez Aïcha Mod', zone: 'Ouagadougou', category: 'Général',
    tagline: '', bio: '', theme: 'laterite' as const,
    cover: { status: 'none' as const },
    curatedItems: [], featuredItems: [], sections: [],
    discoverable: true, createdAt: 'T', updatedAt: 'T',
  };
  const trust = { deliveredCount: 0, rating: '', reviewCount: 0, demo: false };
  const PORTRAIT = 'https://storefront-service.example.workers.dev/media/storefronts/sf-av/avatar/b.jpg';

  it('A PHOTO AVATAR WITH A URL DRAWS AN <img> CARRYING THAT ADDRESS — asked small (PHOTOS-LEGERES-1)', () => {
    const sf = { ...base, avatar: { mode: 'photo' as const, url: PORTRAIT } };
    const html = renderVitrineReady(sf as never, trust, { fromProduct: false }, {}, []);
    expect(html).toContain(`src="${PORTRAIT}?v=petite"`);
    expect(html).toContain('class="vt-avatar-img"');
  });

  it('MONOGRAM MODE KEEPS THE INITIAL — the designed state, not a fallback', () => {
    const sf = { ...base, avatar: { mode: 'monogram' as const } };
    const html = renderVitrineReady(sf as never, trust, { fromProduct: false }, {}, []);
    expect(html).not.toContain('vt-avatar-img');
    // VERIFIEE-MERITEE-1 — no delivery here, so no tick rides the initial.
    expect(html).toMatch(/<span class="vt-avatar">A<\/span>/);
  });

  it('PHOTO MODE WITHOUT A URL FALLS BACK TO THE INITIAL — never an <img> pointing nowhere', () => {
    const sf = { ...base, avatar: { mode: 'photo' as const } };
    const html = renderVitrineReady(sf as never, trust, { fromProduct: false }, {}, []);
    expect(html).not.toContain('vt-avatar-img');
    expect(html).not.toContain('src=""');
    // VERIFIEE-MERITEE-1 — no delivery here, so no tick rides the initial.
    expect(html).toMatch(/<span class="vt-avatar">A<\/span>/);
  });

  it('THE PORTRAIT URL IS ESCAPED', () => {
    const sf = { ...base, avatar: { mode: 'photo' as const, url: 'https://h/a.jpg" onerror="alert(1)' } };
    const html = renderVitrineReady(sf as never, trust, { fromProduct: false }, {}, []);
    expect(html).not.toContain('onerror="alert(1)"');
  });
});

/**
 * VITRINE-NORTH-STAR-1 — the founder's mockup, with its lies removed.
 *
 * The mockup carried « +1,2k clientes satisfaites », « 5 étoiles (128) »,
 * « BEST SELLER », « Les meilleurs prix garantis », « Livraison 24–48h » — none
 * backed by any data. Law 5: never fake counts. These pins EXECUTE the renderer
 * (the vacuous-test lesson: a grep on source text proves nothing).
 */
describe('NORTH-STAR-1 — the mockup layout renders; the invented numbers do not', () => {
  const sfNS = {
    id: 'sf-ns', resellerId: 'rs-ns', slug: 'chez-ns-1',
    name: 'Chez Awa', zone: 'Gounghin, Ouagadougou', category: 'Général',
    tagline: 'Bienvenue', bio: 'Du bon tissu.', theme: 'foret' as const,
    cover: { status: 'live' as const, url: 'https://svc.example/media/c.jpg' },
    avatar: { mode: 'monogram' as const },
    curatedItems: ['pv-1', 'pv-2'], featuredItems: ['pv-1'], sections: [],
    discoverable: true, createdAt: 'T', updatedAt: 'T',
  };
  const zeroTrust = { deliveredCount: 0, rating: '', reviewCount: 0, demo: false };
  const products = [
    { pid: 'pv-1', name: 'Bazin riche', priceFcfa: 9_400, inStock: true, assetRefs: ['https://svc.example/media/p1.jpg'] },
    { pid: 'pv-2', name: 'Sac duffel', priceFcfa: 5_000, inStock: true, assetRefs: [] as string[] },
  ];
  const page = () => renderVitrineReady(sfNS as never, zeroTrust, { fromProduct: false }, {}, products);

  it('THE HERO EXISTS: identity panel + full-height photo, trust band AFTER it', () => {
    const html = page();
    expect(html).toContain('data-role="vitrine-hero"');
    expect(html).toContain('class="vt-hero-photo vt-cover-photo"');
    // trust stays before products (Part 6.1) and after the hero
    const hero = html.indexOf('vitrine-hero');
    const trustAt = html.indexOf('data-role="vitrine-trust"');
    const firstTile = html.indexOf('data-role="vitrine-a-la-une"');
    expect(hero).toBeGreaterThan(-1);
    expect(trustAt).toBeGreaterThan(hero);
    expect(firstTile).toBeGreaterThan(trustAt);
  });

  it('ZERO HISTORY SHOWS « Nouvelle vendeuse » AND NO INVENTED COUNT ANYWHERE', () => {
    const html = page();
    expect(html).toContain('data-role="chip-nouvelle"');
    expect(html).not.toMatch(/clientes satisfaites/i);
    expect(html).not.toMatch(/1[,.]?2\s?k/i);
    // no star row at any number of reviews
    expect(html).not.toContain('data-role="chip-avis"');
  });

  it('REAL REVIEWS NEVER RENDER A RATING — the deliveries still do', () => {
    const withReviews = renderVitrineReady(
      sfNS as never,
      { deliveredCount: 12, rating: '4,8', reviewCount: 5, demo: false },
      { fromProduct: false }, {}, products,
    );
    expect(withReviews).not.toContain('data-role="chip-avis"');
    expect(withReviews).not.toContain('4,8');
    expect(withReviews).not.toContain('<v>5</v>');
    expect(withReviews).toContain('data-role="reputation"');
    expect(withReviews).toContain('<v>12</v>');
    expect(withReviews).not.toContain('data-role="chip-nouvelle"');
  });

  it('THE FEATURED CARD: « À LA UNE » badge, Commander CTA — never « BEST SELLER »', () => {
    const html = page();
    expect(html).toContain('class="vt-featured-badge"');
    expect(html).toMatch(/vt-featured-badge">À LA UNE</);
    expect(html).toContain('class="vt-featured-cta"');
    expect(html).toMatch(/vt-featured-cta">Commander</);
    expect(html).not.toMatch(/best\s?seller/i);
  });

  it("FOUNDER CARD (2026-12-14, « Remove them, as in the pack »): the July promises are gone, true lines in their place", () => {
    // PIN EVOLVED (was: his 2026-07-28 order, « 24–48h », « meilleurs prix
    // garantis », « 100% sécurisé », « Rapide & sécurisée » rendered as given).
    // On the R4 pack he chose to drop them: no guessed delivery time, no badge
    // the platform has not earned.
    const html = page();
    for (const promesse of ['24–48h', '24-48h', 'meilleurs prix', 'garanti', '100%', 'Rapide & sécurisée', 'Moins cher']) {
      expect(html, promesse).not.toContain(promesse);
    }
    expect(html).toContain('Livraison par Séra');
    expect(html).toContain('Au repère choisi');
    expect(html).toContain('Jusqu’à la livraison');
    expect(html).toContain('Prix clair');
    expect(html).toContain('Livraison à part');
  });

  it('THE HEART IS A REAL CONTROL, wired to the wishlist action — never decoration', () => {
    const html = page();
    expect(html).toContain('data-action="favori"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain(`data-action="favori" data-pid="pv-1"`);
  });

  it('ONE PRODUCT, ONE HEART — a featured article is not duplicated into « AUTRES »', () => {
    // Verifier blocker: pv-1 rendered as the featured card AND a grid tile — two
    // hearts that desynced on tap, and an « AUTRES ARTICLES » list containing the
    // very article it claims to be "other" than.
    const html = page();
    const hearts = html.match(/data-action="favori" data-pid="pv-1"/g) ?? [];
    expect(hearts).toHaveLength(1);
    const tiles = html.match(/data-role="vitrine-produit" data-action="produit" data-pid="pv-1"/g) ?? [];
    expect(tiles).toHaveLength(0); // pv-1 lives in the featured card only
    // …and an ÉPUISÉ pinned article leaves the hero: the AUTO-LEAD promotes the
    // next in-stock product (badge-less — the badge is HER claim only), while the
    // épuisé one still reaches the grid, voilé.
    const soldOut = [
      { pid: 'pv-1', name: 'Bazin riche', priceFcfa: 9_400, inStock: false, assetRefs: [] as string[] },
      { pid: 'pv-2', name: 'Sac duffel', priceFcfa: 5_000, inStock: true, assetRefs: [] as string[] },
    ];
    const html2 = renderVitrineReady(sfNS as never, zeroTrust, { fromProduct: false }, {}, soldOut);
    expect(html2).toContain('data-role="vitrine-a-la-une" data-action="produit" data-pid="pv-2"');
    expect(html2).not.toContain('vt-featured-badge'); // auto-lead never wears her badge
    expect(html2).toMatch(/data-role="vitrine-produit" aria-disabled="true"/);
  });

  it('A SAVED ARTICLE RENDERS ITS HEART ON — re-render reads the store (was unpinned)', () => {
    resetFavoritesCache();
    localStorage.clear();
    toggleFavorite('pv-2');
    const html = page();
    expect(html).toContain('data-action="favori" data-pid="pv-2" aria-pressed="true"');
    expect(html).toMatch(/vt-fav vt-fav-on[^>]*data-pid="pv-2"/);
    toggleFavorite('pv-2'); // leave the store clean for other tests
  });

  it('RESIDUAL TITLE IS CONTEXT-HONEST, and the auto-lead never wears her badge', () => {
    // pinned featured → « Autres articles », badge présent (her true claim)
    expect(page()).toContain('Autres articles');
    expect(page()).toContain('vt-featured-badge');
    // nothing pinned → the auto-lead takes the une position WITHOUT the badge,
    // and the rest are still honestly « autres » than it
    const noFeatured = renderVitrineReady(
      { ...sfNS, featuredItems: [] } as never, zeroTrust, { fromProduct: false }, {}, products,
    );
    expect(noFeatured).toContain('data-role="vitrine-a-la-une"');
    expect(noFeatured).not.toContain('vt-featured-badge');
    expect(noFeatured).toContain('Autres articles');
    // EVERYTHING épuisé → no lead is possible, and the honest title is « Tous »
    const allOut = products.map((p) => ({ ...p, inStock: false }));
    const dead = renderVitrineReady(
      { ...sfNS, featuredItems: [] } as never, zeroTrust, { fromProduct: false }, {}, allOut,
    );
    expect(dead).not.toContain('vitrine-a-la-une');
    expect(dead).toContain('Tous les articles');
  });
});

/**
 * Round 4 (verifier B3) — a ONE-PRODUCT shop: the only article is the auto-lead,
 * and no « Autres articles · 0 » heading may sit over an empty grid. This is the
 * most likely shape of a brand-new Shop+ seller.
 */
describe('round 4 — the one-product shop tells no lies below the lead', () => {
  const sfOne = {
    id: 'sf-one', resellerId: 'rs-one', slug: 'chez-one-1',
    name: 'Chez Awa', zone: 'Ouagadougou', category: 'Général',
    tagline: '', bio: '', theme: 'foret' as const,
    cover: { status: 'none' as const }, avatar: { mode: 'monogram' as const },
    curatedItems: ['pv-only'], featuredItems: [], sections: [],
    discoverable: true, createdAt: 'T', updatedAt: 'T',
  };
  const trust = { deliveredCount: 0, rating: '', reviewCount: 0, demo: false };
  const one = [{ pid: 'pv-only', name: 'Bazin riche', priceFcfa: 9_400, inStock: true, assetRefs: [] as string[] }];

  it('THE LEAD RENDERS; NO EMPTY « AUTRES » HEADING, NO EMPTY GRID, NO DEAD VOIR TOUT', () => {
    const html = renderVitrineReady(sfOne as never, trust, { fromProduct: false }, {}, one);
    expect(html).toContain('data-role="vitrine-a-la-une"');
    expect(html).not.toContain('Autres articles');
    // PIN REPAIRED (GRILLE-ETAGEE): this used to read `<div class="vt-grid"></div>`
    // — the empty-grid spelling BEFORE the grid grew its two column children.
    // After the change an empty grid renders as `…><div class="vt-col"></div>…`,
    // so the old string could never match and the assertion passed vacuously
    // while protecting nothing. Asserting the CLASS's absence outright is the
    // guarantee that was meant, and it cannot go stale on the inner markup.
    expect(html).not.toContain('vt-grid');
    expect(html).not.toContain('vt-col');
    // no target below ⇒ no « Voir tout » link and no orphaned anchor
    expect(html).not.toContain('data-action="ancre"');
    expect(html).not.toContain('id="vt-anchor-grid"');
  });

  it('WITH A SECOND PRODUCT THE LINK AND ITS ANCHOR BOTH EXIST — never one without the other', () => {
    const two = [...one, { pid: 'pv-2', name: 'Sac duffel', priceFcfa: 5_000, inStock: true, assetRefs: [] as string[] }];
    const sfTwo = { ...sfOne, curatedItems: ['pv-only', 'pv-2'] };
    const html = renderVitrineReady(sfTwo as never, trust, { fromProduct: false }, {}, two);
    expect(html).toContain('data-action="ancre" data-cible="vt-anchor-grid"');
    expect(html).toContain('id="vt-anchor-grid"');
    expect(html).toContain('Autres articles');
  });
});

describe('APERÇU NU — the en-tête preview shows the FRAME, not his photograph', () => {
  it('blanks BOTH photo frames, and invents nothing to fill them', async () => {
    const { sansPhotos } = await import('../src/vitrine/flows.js');
    const sf = {
      name: 'Chez Aïcha',
      cover: { status: 'live', url: 'https://m/cover.jpg', focus: { x: 40, y: 60 } },
      avatar: { mode: 'photo', url: 'https://m/face.jpg' },
    };
    const nu = sansPhotos(sf);
    // The two states a shop that never uploaded anything already has — drawn by
    // the theme's own woven default. No placeholder, no stand-in photograph.
    expect(nu.cover).toEqual({ status: 'none' });
    expect(nu.avatar).toEqual({ mode: 'monogram' });
    // the stale FRAMING goes with the photo it framed
    expect(JSON.stringify(nu)).not.toContain('focus');
    expect(JSON.stringify(nu)).not.toContain('cover.jpg');
    expect(JSON.stringify(nu)).not.toContain('face.jpg');
  });

  it('it is a VIEW — the original object is untouched', async () => {
    // The preview must not be able to change her shop by being looked at, which
    // is the same rule « Appliquer » exists to keep.
    const { sansPhotos } = await import('../src/vitrine/flows.js');
    const sf = { cover: { status: 'live', url: 'u' }, avatar: { mode: 'photo', url: 'v' } };
    const before = JSON.stringify(sf);
    void sansPhotos(sf);
    expect(JSON.stringify(sf)).toBe(before);
  });

  it('everything else about the shop survives — only the photographs go', async () => {
    const { sansPhotos } = await import('../src/vitrine/flows.js');
    const sf = {
      name: 'Chez Aïcha', slug: 'aicha-4821', theme: 'indigo', headerStyle: 'royale',
      curatedItems: ['p1', 'p2'], cover: { status: 'live', url: 'u' }, avatar: { mode: 'photo', url: 'v' },
    };
    const nu = sansPhotos(sf) as typeof sf;
    expect(nu.name).toBe('Chez Aïcha');
    expect(nu.headerStyle).toBe('royale'); // the style being previewed, obviously
    expect(nu.theme).toBe('indigo');
    expect(nu.curatedItems).toEqual(['p1', 'p2']);
  });
});

describe('VOIX-VISIBLE — the buyer can tell there is a voice to hear', () => {
  it('the tile chip carries THE WORD, not only a clock', async () => {
    const { renderVoiceChip } = await import('../src/vitrine/voice-player.js');
    const html = renderVoiceChip({ status: 'ready', url: 'https://m/a.m4a', durationMs: 5_000 });
    // « 0:05 » alone reads as a timestamp; a buyer scanning a grid has no reason
    // to tap it.
    expect(html).toContain('vt-tile-voix-mot');
    expect(html).toContain('0:05');
    // …and the rules that were already right are untouched
    expect(html).toContain('<button type="button" class="vt-tile-voix"'); // AUDIT-4 B-06: a real button; the card around it is no longer one
    expect(html).toContain('data-action="voix-produit-play"');
  });

  it('a note that is NOT playable still renders nothing at all', async () => {
    const { renderVoiceChip, renderVoicePlayer } = await import('../src/vitrine/voice-player.js');
    for (const bad of [undefined, { status: 'pending', durationMs: 0 }, { status: 'ready', url: '', durationMs: 9 }]) {
      expect(renderVoiceChip(bad as never), JSON.stringify(bad)).toBe('');
      expect(renderVoicePlayer(bad as never), JSON.stringify(bad)).toBe('');
    }
  });
});

describe('VOIX-ÉTAT — the player has a face (founder 2026-08-04)', () => {
  // « the seconds are not counting and the play button doesn't change to pause
  // button ». Exactly right: the handler drove the <audio> element and nothing
  // else. A button identical playing and stopped gives her no way to tell
  // whether her tap worked — on a slow connection that is indistinguishable
  // from broken.
  const src = readFileSync(join(import.meta.dirname, '..', 'src', 'vitrine', 'voice-player.ts'), 'utf8');

  it('the glyph swaps to a PAUSE twin, and back on every way playback can stop', () => {
    expect(src).toContain("glyphe(el, 'pause')");
    expect(src).toContain("glyphe(el, 'ecouter')");
    // ending, being paused, and FAILING all restore it — silence under a
    // « Pause » glyph is the exact lie this exists to prevent
    for (const ev of ['ended', 'pause', 'error']) {
      expect(src, `no restore on ${ev}`).toContain(`addEventListener('${ev}', repos)`);
    }
    // a failed play() restores it too
    expect(src).toContain('.catch(() => repos())');
  });

  it('the seconds COUNT while it plays, and the total returns when it stops', () => {
    expect(src).toContain("addEventListener('timeupdate'");
    expect(src).toContain('fmtVoiceDuration(audio.currentTime * 1000)');
    expect(src).toContain('horloge(el, total)'); // the total, restored
  });

  it('a SECOND note takes over cleanly — the first button never stays stuck', () => {
    // `repos()` runs before the new host is adopted, so two buttons can never
    // both read « Pause ».
    const i = src.indexOf('repos(); // a second note takes over');
    expect(i).toBeGreaterThan(0);
    expect(src.indexOf('hoteUrl = src;')).toBeGreaterThan(i);
  });

  /**
   * ═══ THE PROPERTY THESE THREE COULD NOT SEE (closed 2026-08-09) ═══
   *
   * All of the above are source scans, and every one of them passed over a
   * handler that held the tapped ELEMENT. A `innerHTML` rebuild detaches that
   * node without clearing the reference, so the clock went on being written
   * into a node no buyer could see while the visible control sat at rest.
   * Latent rather than live — after the first `ready` render the only path back
   * through the vitrine's `render()` is the offline retry, where no chip exists
   * — but it is the trap the next screen to rebuild mid-note would inherit.
   *
   * Pinned as the SHAPE that makes it impossible: the host is a URL, re-found
   * on every touch. The behaviour itself is proven in a real browser
   * (`e2e/vitrine-voix.spec.ts`), which is where a DOM question belongs.
   */
  it('the host is a URL re-found on every touch — never a held node', () => {
    expect(src).toContain('let hoteUrl: string | null = null;');
    expect(src, 'a held element is the defect').not.toMatch(/let hote: HTMLElement \| null/);
    // …and it is resolved from the LIVE document each time it is needed.
    expect(src).toContain('const hoteEl = (): HTMLElement | null =>');
    expect(src).toContain("root.querySelectorAll('[data-action=\"voix-produit-play\"]')");
    // the tick re-dresses whatever node is live now, once per rebuild
    expect(src).toContain('enLecture(hote);');
    expect(src).toContain("if (el.getAttribute(ETAT) === 'lecture') return;");
  });

  it('the pause glyph EXISTS and matches the play glyph’s ring', async () => {
    const { icon } = await import('../src/icons.js');
    const pause = icon('pause', 'x');
    const play = icon('ecouter', 'x');
    expect(pause).toContain('<svg'); // a missing glyph renders an empty <svg>
    expect(pause).toContain('circle');
    expect(pause).not.toBe(play);
    // same ring radius, so the glyph does not jump size when playback starts
    expect(pause).toContain('r="9"');
    expect(play).toContain('r="9"');
  });
});


/* ------------------------------------------------- BUYER-LIVE-WIRE-5 -- */

describe('BUYER-LIVE-WIRE-5 — a product id is an identifier, never markup (audit D1)', () => {
  // `productVersionId` is an unconstrained string on the wire (@platform/contracts
  // types it `z.ZodString`), and it lands in `data-pid="${pid}"` on the boutique
  // page AND in `applyFavoriteState`'s `[data-pid="${pid}"]` selector. Real pids
  // are simple identifiers (`p1`, `pv-real-0001`); anything else is not a product
  // Boutik+ can have published. The ONE network boundary drops it — fail closed —
  // which neutralises both the render sink and the selector at once.
  const bien = { pid: 'pv-real-0001', name: 'Bogolan', priceFcfa: 9_200, inStock: true, assetRefs: [] as string[] };

  it('THE BOUNDARY DROPS A PID THAT IS NOT A PLAIN IDENTIFIER', () => {
    expect(looksLikeProductForTest(bien)).toBe(true);
    expect(looksLikeProductForTest({ ...bien, pid: 'p1" onmouseover="alert(1)' })).toBe(false);
    expect(looksLikeProductForTest({ ...bien, pid: 'p1"]' })).toBe(false); // the selector breakout
    expect(looksLikeProductForTest({ ...bien, pid: '<img src=x>' })).toBe(false);
    expect(looksLikeProductForTest({ ...bien, pid: '' })).toBe(false); // an empty id is no id
    // …and every shape of REAL pid still passes.
    for (const pid of ['p1', 'k1', 'pv-real-0001', 'pv_real_1', 'PV-9']) {
      expect(looksLikeProductForTest({ ...bien, pid }), pid).toBe(true);
    }
  });

  it('THE RENDER SINK ESCAPES A PID ANYWAY — defence in depth at all three data-pid sites', () => {
    // Even handed a hostile pid directly (a future caller that skips the
    // boundary), no data-pid site may let it break out. Two products so BOTH
    // the featured card (auto-lead) AND a grid tile + its heart are exercised —
    // unescaping any one site reddens this.
    const A = 'a" onmouseover="x';
    const B = 'b" onclick="y';
    const sf = {
      id: 'sf-x', resellerId: 'rs-x', slug: 'chez-x',
      name: 'Chez X', zone: 'Ouagadougou', category: 'Général',
      tagline: '', bio: '', theme: 'laterite' as const,
      cover: { status: 'none' as const }, avatar: { mode: 'monogram' as const },
      curatedItems: [A, B], featuredItems: [A], sections: [],
      discoverable: false, createdAt: 'T', updatedAt: 'T',
    };
    const trust = { deliveredCount: 0, rating: '', reviewCount: 0, demo: false };
    const evil = [
      { pid: A, name: 'Piège A', priceFcfa: 100, inStock: true, assetRefs: [] as string[] },
      { pid: B, name: 'Piège B', priceFcfa: 200, inStock: true, assetRefs: [] as string[] },
    ];
    const html = renderVitrineReady(sf as never, trust, { fromProduct: false }, {}, evil);
    expect(html, 'a hostile pid broke out of data-pid').not.toContain('onmouseover="x');
    expect(html, 'a hostile pid broke out of data-pid').not.toContain('onclick="y');
    // both appear, escaped, and each is drawn (featured A, grid B + its heart)
    expect(html).toContain('data-pid="a&quot; onmouseover=&quot;x"');
    expect(html).toContain('data-pid="b&quot; onclick=&quot;y"');
  });
});


/* ------------------------------------------------- BUYER-LIVE-WIRE-6 -- */

describe('BUYER-LIVE-WIRE-6 — offline is not a wrong link (audit F3)', () => {
  // The port collapsed a thrown fetch (no connection) and a 404 both to
  // `undefined`, so an offline buyer on a VALID /v/{slug} saw « lien invalide ».
  // A thrown fetch now raises VitrineOffline; a 404 stays a plain not-found. The
  // mount catches the marker and renders the designed offline surface.
  const port = httpStorefrontPort('https://svc.example');

  it('a THROWN fetch raises VitrineOffline; a 404 is still a plain not-found', async () => {
    const original = globalThis.fetch;
    // offline — the fetch itself throws
    globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    try {
      await expect(port.resolve('chez-x')).rejects.toBeInstanceOf(VitrineOffline);
    } finally {
      globalThis.fetch = original;
    }
    // not-found — a real 404 resolves to undefined, NEVER offline
    globalThis.fetch = (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch;
    try {
      expect(await port.resolve('chez-x')).toBeUndefined();
    } finally {
      globalThis.fetch = original;
    }
  });

  it('LIEN-HORS-LIGNE-1 (AUDIT-SHOP-2 F-52) — a 5xx or a non-JSON 2xx is the SERVICE absent, never a wrong link; a thrown fetch names the network', async () => {
    const original = globalThis.fetch;
    const cases: Array<[string, () => Response]> = [
      ['a Worker 500', () => new Response('Internal Server Error', { status: 500 })],
      ['a gateway 502 page', () => new Response('<html>502</html>', { status: 502, headers: { 'Content-Type': 'text/html' } })],
      ['a 2xx that is not JSON (a proxy page)', () => new Response('<html>login</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })],
    ];
    for (const [label, answer] of cases) {
      globalThis.fetch = (async () => answer()) as unknown as typeof fetch;
      try {
        await expect(port.resolve('chez-x'), label).rejects.toMatchObject({ name: 'VitrineOffline', raison: 'service' });
      } finally {
        globalThis.fetch = original;
      }
    }
    // the network itself: the fetch throws — `reseau`, the sentence that was always there
    globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    try {
      await expect(port.resolve('chez-x')).rejects.toMatchObject({ name: 'VitrineOffline', raison: 'reseau' });
    } finally {
      globalThis.fetch = original;
    }
    // …and a 4xx other than 404 is still the honest not-found, not a retry
    globalThis.fetch = (async () => new Response('gone', { status: 410 })) as unknown as typeof fetch;
    try {
      expect(await port.resolve('chez-x')).toBeUndefined();
    } finally {
      globalThis.fetch = original;
    }
  });

  it('the mount catches the marker and routes the OFFLINE surface, never « invalide »', () => {
    // No DOM mount harness exists for the vitrine in this repo (the buyer PWA is
    // node/string-tested), so the wiring is pinned at the source the way the
    // rest of BUYER-LIVE-WIRE is: resolveWithStyle turns the thrown marker into
    // the local `'offline'` signal, and render forces the offline etat from it.
    // (The DRIVEN proof of the signed road lives in e2e/lien-hors-ligne.spec.ts.)
    const flows = readFileSync(join(__dirname, '..', 'src/vitrine/flows.ts'), 'utf8');
    expect(flows).toMatch(/if \(!\(e instanceof VitrineOffline\)\) throw e;\s*raisonHorsLigne = e\.raison;\s*resolved = 'offline';/);
    expect(flows).toMatch(/const horsLigne = resolved === 'offline';/);
    // PAUSE-VENTE-1 — the pause is routed the same way, AFTER offline and
    // before the not-found fold: offline still wins first.
    expect(flows).toMatch(/horsLigne \? 'offline' : enPause !== undefined \? 'pause' : etatForRender\(/);
    // LIEN-HORS-LIGNE-1 — the signed road catches the same marker and mounts the
    // same card, with a retry that re-runs ITS road (not the vitrine's resolve).
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    // PAUSE-VENTE-1 — the pause branch sits FIRST in the same catch (it mounts
    // the pause card and returns); the offline road after it is unchanged.
    // VITRINE-VRAIE-1 — the read now asks for the link's own article(s), and
    // the waiting frame leaves before either card mounts.
    // PIN EVOLVED (R4-SUITE): the pause card is mounted through her boutique's
    // road with « Mon compte » (versBoutique), no longer a bare mount.
    expect(main).toMatch(/resolved = await port\.resolve\(signedSlug, demandes\.length > 0 \? \{ pids: demandes \} : undefined\);\s*\} catch \(e\) \{\s*retirerAttente\(\);\s*if \(e instanceof VitrinePause\) \{[^}]*versBoutique\(\);\s*return;\s*\}\s*if \(!\(e instanceof VitrineOffline\)\) throw e;\s*mountVitrine\(app as HTMLElement, signedSlug, \{ etat: 'offline', raison: e\.raison, reessayer: \(\) => void monterOffre\(\) \}\);/);
    expect(flows).toMatch(/if \(harness\.reessayer !== undefined\) harness\.reessayer\(\);/);
  });
});

/*
 * REDESIGN-R4 B05 / B07 — the shop's honest states each carry their own way
 * to ask again (the click itself is walked in vitrine-vraie.spec).
 */
describe('REDESIGN-R4 — empty and partial shops say so, and offer a refresh', () => {
  const sfE = {
    id: 'sf-e', resellerId: 'rs-e', slug: 'chez-awa-1', name: 'Chez Awa Mode', zone: 'Gounghin',
    category: 'Général', tagline: '', bio: '', theme: 'foret' as const,
    cover: { status: 'none' as const }, avatar: { mode: 'monogram' as const },
    curatedItems: [] as string[], featuredItems: [] as string[], sections: [],
    discoverable: true, createdAt: 'T', updatedAt: 'T',
  };
  const zero = { deliveredCount: 0, rating: '', reviewCount: 0, demo: false };
  const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('B05 — an empty shop: no product yet, said plainly, with « Actualiser la boutique » as its one act', () => {
    const html = renderVitrineEmpty(sfE as never, zero, { fromProduct: false });
    expect(texte(html)).toContain('Aucun produit disponible pour le moment.');
    expect(texte(html)).toContain('Gardez le lien de Chez Awa Mode et revenez bientôt.');
    // the whole name, never its first word alone (« Le Grenier de Fati » ⇒ never « Le »)
    expect(texte(renderVitrineEmpty({ ...sfE, name: 'Le Grenier de Fati' } as never, zero, { fromProduct: false }))).toContain('Gardez le lien de Le Grenier de Fati et revenez bientôt.');
    expect(html).toMatch(/class="vt-primbtn" data-action="reessayer">Actualiser la boutique</);
    expect(html).not.toContain('prépare sa boutique');
    expect(html).not.toContain('data-action="decouvrir"');
  });

  it('B07 — some articles missing: the note keeps the others and offers « Actualiser les produits »', () => {
    const sfP = { ...sfE, curatedItems: ['pv-1', 'pv-2'] };
    const html = renderVitrineReady(sfP as never, zero, { fromProduct: false, incomplet: true }, {}, [
      { pid: 'pv-1', name: 'Bazin riche', priceFcfa: 9_400, inStock: true, assetRefs: [] },
    ]);
    expect(html).toContain('data-role="vitrine-incomplet"');
    expect(html).toMatch(/data-action="reessayer">Actualiser les produits</);
    const sfV = renderVitrineIndisponible(sfP as never, zero, { fromProduct: false });
    expect(sfV).toMatch(/data-action="reessayer">Actualiser les produits</);
  });
});
