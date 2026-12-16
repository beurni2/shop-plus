import { expect, test, type Page } from '@playwright/test';
import { commeInvitee } from './invitee';

/**
 * ═══ LIEN-HORS-LIGNE-1 (AUDIT-SHOP-2 F-02 · F-52) — THE LINK SHE ACTUALLY
 * SENDS, WITH NO SERVICE BEHIND IT — driven on the REAL http-port build ═══
 *
 * The audit's BLOCKER: `/s/{slug}?pid=` — the one link a reseller shares —
 * awaited its storefront resolve with no catch. The port throws its offline
 * marker on purpose (so `/v/` can draw the designed card); on this road the
 * marker escaped as an unhandled rejection and NOTHING was appended: a white
 * page, no sentence, no way out, on the network the product is built for.
 * Measured twice (the area auditor, then the supervisor) before the fix.
 *
 * This walk runs against the port-4175 build made WITH `VITE_STOREFRONT_BASE`
 * (playwright.config.ts), so the storefront port is the REAL `httpStorefrontPort`
 * and its `fetch` really fails when the service route is aborted. The
 * `?/s/…` form is what the static host's 404.html hands the app; the restore
 * script in index.html turns it back into the real `/s/{slug}` path before
 * boot — exactly the road a shared link takes on Pages.
 *
 * Written RED first: before the fix the second `expect` below (the card
 * visible) timed out with `#app` empty and a `vitrine-offline` pageerror.
 *
 * The four walk questions: the tree survives the failed resolve (no pageerror,
 * the card is there) · the primary action « Réessayer » is present, pressable
 * and wired · the act that fires by itself (the resolve) leaves a way out ·
 * she reaches the next screen — HER OFFER, C1 — once the service answers.
 * F-52 rides the same walk: a 5xx is the SERVICE absent, its own sentence, the
 * same way out — never « lien invalide », which a 404 alone still earns.
 * The walk claims NOTHING about appearance.
 */

const BASE = 'http://127.0.0.1:4175';
test.use({ baseURL: BASE });

/** The shop the service answers with, in the wire shape the port validates. */
const BOUTIQUE = {
  id: 'sf-e2e-hl-1',
  slug: 'aicha-4821',
  resellerId: 'rs-e2e-hl-1',
  name: 'Chez Aïcha Mode',
  zone: 'Rood Woko',
  curatedItems: ['p1', 'p2'],
  // p1 pinned « À la une » (full derivative), so p2 is a GRID tile (vignette).
  featuredItems: ['p1'],
  // the boutique page reads these collections off the wire (a shop without
  // `cover` throws before innerHTML — F-55, its own slice); the offer page did not
  cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], productNotes: {},
  headerStyle: 'classique', discoverable: true, createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
  products: [
    { pid: 'p1', name: 'Bazin riche brodé', priceFcfa: 12_000, inStock: true, assetRefs: [] },
    // VIGNETTES-1 — one product WITH a photograph, so the grid's vignette ask
    // and the C1 frame's full derivative are both walked on the real port.
    { pid: 'p2', name: 'Pagne wax 6 yards', priceFcfa: 8_500, inStock: true, assetRefs: ['https://media.example/media/p2-hero'] },
  ],
};

type Service = 'coupe' | 'cinq-cents' | 'introuvable' | 'ok';

/** How many times the browser asked the service for the shop — so a retry is
 *  proven to RE-RUN the resolve, not merely to leave the same card standing. */
let demandes = 0;

/** Script the storefront read: unreachable, a 500, a 404, or the shop. */
async function service(page: Page, mode: Service): Promise<void> {
  await page.unroute('**/api/s/**');
  await page.route('**/api/s/**', (route) => {
    demandes += 1;
    if (mode === 'coupe') return route.abort('failed');
    if (mode === 'cinq-cents') return route.fulfill({ status: 500, contentType: 'text/plain', body: 'Worker threw exception' });
    if (mode === 'introuvable') return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOUTIQUE) });
  });
}

async function ouvrir(page: Page, mode: Service): Promise<string[]> {
  demandes = 0;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
  // the quote asks of the offer are not this walk's subject: they fail fast
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  await service(page, mode);
  await page.goto('/?/s/aicha-4821&pid=p1');
  return errors;
}

test('F-02 — the service unreachable: the designed card, no pageerror; « Réessayer » re-runs HER road and reaches the offer', async ({ page }) => {
  const errors = await ouvrir(page, 'coupe');
  const carte = page.locator('[data-etat="horsligne"]');
  await expect(carte).toBeVisible();
  await expect(carte).toHaveAttribute('data-raison', 'reseau');
  const reessayer = page.locator('[data-action="reessayer"]');
  await expect(reessayer).toBeVisible();
  expect(errors, 'the tree survived the failed resolve').toEqual([]);
  expect(demandes, 'one resolve was asked on land').toBe(1);

  // still no service: the retry RE-ASKS (a second resolve on the wire) and
  // lands on the same card, never a blank
  await reessayer.click();
  await expect.poll(() => demandes, { message: 'the retry re-ran the resolve' }).toBe(2);
  await expect(page.locator('[data-etat="horsligne"]')).toBeVisible();
  expect(errors).toEqual([]);

  // the network returns: « Réessayer » reaches THE OFFER (C1), not the boutique
  await service(page, 'ok');
  await page.locator('[data-action="reessayer"]').click();
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await expect(page.locator('main.cl-root')).toContainText('Bazin riche brodé');
  await expect(page.locator('[data-etat="horsligne"]')).toHaveCount(0);
  expect(demandes).toBe(3);
  expect(errors).toEqual([]);
});

// COMMANDES-GARDEES-1 — with two orders kept, her way back is « Mes commandes »:
// a retry clears what the road mounted, never that band.
test('COMMANDES-GARDEES-1 — « Réessayer » re-runs her road and never takes « Mes commandes » away', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('commandes-semees') !== null) return;
    localStorage.setItem('sp-commandes:v1', JSON.stringify([
      { orderId: 'ord-a', buyerRef: 'ref-a', at: '2026-10-01T08:00:00.000Z', payee: true },
      { orderId: 'ord-b', buyerRef: 'ref-b', at: '2026-09-30T08:00:00.000Z', payee: true },
    ]));
    sessionStorage.setItem('commandes-semees', '1');
  });
  const errors = await ouvrir(page, 'coupe');
  await expect(page.locator('[data-etat="horsligne"]')).toBeVisible();
  const bande = page.locator('[data-role="mes-commandes"]');
  await expect(bande).toContainText('2');
  await service(page, 'ok');
  await page.locator('[data-action="reessayer"]').click();
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await expect(bande).toContainText('2');
  expect(errors).toEqual([]);
});

// …and a single paid panier's band, the third shape of the one band (verifier minor 1).
test('COMMANDES-GARDEES-1 — « Réessayer » never takes a paid panier\'s band away', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('panier-seme') !== null) return;
    localStorage.setItem('sp-paniers-payes:v1', JSON.stringify([{
      groupId: 'grp-1', holderRef: 'h-1', at: '2026-10-01T08:00:00.000Z', slug: 'aicha-4821', payee: true,
      articles: [{ orderId: 'ord-a', buyerRef: 'ref-a', nom: 'Bazin', pid: 'p1' }, { orderId: 'ord-b', buyerRef: 'ref-b', nom: 'Pagne', pid: 'p2' }],
    }]));
    sessionStorage.setItem('panier-seme', '1');
  });
  const errors = await ouvrir(page, 'coupe');
  await expect(page.locator('[data-etat="horsligne"]')).toBeVisible();
  const bande = page.locator('[data-role="mes-articles"]');
  await expect(bande).toContainText('2');
  await service(page, 'ok');
  await page.locator('[data-action="reessayer"]').click();
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await expect(bande).toContainText('2');
  expect(errors).toEqual([]);
});

test('F-52 — a 5xx is the SERVICE absent: its own sentence, the same way out; the retry reaches the offer', async ({ page }) => {
  const errors = await ouvrir(page, 'cinq-cents');
  const carte = page.locator('[data-etat="horsligne"]');
  await expect(carte).toBeVisible();
  await expect(carte).toHaveAttribute('data-raison', 'service');
  await expect(page.locator('.vt-root')).not.toHaveAttribute('data-etat', 'invalid');
  await expect(page.locator('main, .vt-root')).not.toContainText('aucune boutique');
  expect(errors).toEqual([]);

  await service(page, 'ok');
  await page.locator('[data-action="reessayer"]').click();
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('control — a real 404 still earns the honest not-found, never the retry card', async ({ page }) => {
  const errors = await ouvrir(page, 'introuvable');
  await expect(page.locator('.vt-root[data-etat="invalid"]')).toBeVisible();
  await expect(page.locator('[data-etat="horsligne"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('VIGNETTES-1 (F-22) — on the real port the grid tile asks the media service for the 320 px vignette; the C1 frame keeps the full derivative', async ({ page }) => {
  // the fake media host answers nothing — the walk is about the URL asked, not the bytes
  await page.route('https://media.example/**', (route) => route.abort('failed'));
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  await service(page, 'ok');
  await commeInvitee(page);
  await page.goto('/?/v/aicha-4821');
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  const tuile = page.locator('.vt-tile[data-pid="p2"] img.vt-tile-photo');
  await expect(tuile).toHaveAttribute('src', 'https://media.example/media/p2-hero?v=thumb');
  // the offer page of the same product: the frame looked at, full
  await page.goto('/?/s/aicha-4821&pid=p2');
  await expect(page.locator('[data-screen="C1"]')).toBeVisible();
  await expect(page.locator('.cl-photo-img')).toHaveAttribute('src', 'https://media.example/media/p2-hero');
});

// R4-SUITE — a first visit waits for her shop under its own frame (the doors
// come only once the shop is known): that frame is Shop+'s page too.
test('R4-SUITE — on a first visit, the wait before her shop is known is Shop+ indigo', async ({ page }) => {
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  let lacher: () => void = () => undefined;
  const tenue = new Promise<void>((r) => { lacher = r; });
  await page.route('**/api/s/**', async (route) => {
    await tenue;
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' });
  });
  await page.goto('/?/v/aicha-4821');
  const attente = page.locator('.vt-root[data-etat="loading"]');
  await expect(attente).toBeVisible();
  await expect(attente).toHaveClass(/vt-theme-indigo/);
  await expect(attente).not.toHaveClass(/vt-theme-laterite/);
  lacher();
  await expect(page.locator('.vt-root[data-etat="invalid"]')).toBeVisible();
});

// R4-SUITE — Shop+'s own pages (the wait, the dead link, the offline card)
// wear Shop+'s indigo; only HER shop wears her habillage. The phone's bar is
// Shop+'s indigo everywhere.
test('R4-SUITE — the wait, the dead link and the offline card are Shop+ indigo; her shop keeps her own habillage', async ({ page }) => {
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  // the wait: held until the walk has looked at it
  let lacher: () => void = () => undefined;
  const tenue = new Promise<void>((r) => { lacher = r; });
  await page.route('**/api/s/**', async (route) => {
    await tenue;
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' });
  });
  await commeInvitee(page);
  await page.goto('/?/v/aicha-4821');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#3730A3');
  const attente = page.locator('.vt-root[data-etat="loading"]');
  await expect(attente).toBeVisible();
  await expect(attente).toHaveClass(/vt-theme-indigo/);
  await expect(attente).not.toHaveClass(/vt-theme-laterite/);
  lacher();
  const mort = page.locator('.vt-root[data-etat="invalid"]');
  await expect(mort).toBeVisible();
  await expect(mort).toHaveClass(/vt-theme-indigo/);
  await expect(mort).not.toHaveClass(/vt-theme-laterite/);

  await service(page, 'coupe');
  await page.goto('/?/v/aicha-4821');
  const coupe = page.locator('.vt-root[data-etat="offline"]');
  await expect(coupe).toBeVisible();
  await expect(coupe).toHaveClass(/vt-theme-indigo/);

  // her shop, with her Forêt: her habillage, not Shop+'s
  await page.unroute('**/api/s/**');
  await page.route('**/api/s/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...BOUTIQUE, theme: 'foret' }) }));
  await page.goto('/?/v/aicha-4821');
  const sienne = page.locator('.vt-root[data-etat="ready"]');
  await expect(sienne).toBeVisible();
  await expect(sienne).toHaveClass(/vt-theme-foret/);
});
