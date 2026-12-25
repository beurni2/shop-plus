import { expect, test, type Page, type Route } from '@playwright/test';
import { defauts, lettresDoublees } from './grand-texte';
import { commeInvitee } from './invitee';

/**
 * ═══ REDESIGN-R4 phase 6b — the product page a buyer opens from a link ═══
 *
 * B08 the product page · B09 the photos · B10 her voice note · B11 a product
 * she cannot buy right now · B12 a product no longer offered (the last one is
 * walked in vitrine-vraie.spec.ts beside the other absent-article cards).
 *
 * Walked on port 4175, the build made the deploy's way, so every port is the
 * real HTTP adapter; the service is scripted at the network with the bodies
 * the Worker answers. The walks ask the four questions — the tree survives,
 * the primary action is present, pressable and wired, an act that fires by
 * itself leaves a way out, she reaches the next screen — and NOTHING here
 * claims appearance.
 */

const BASE = 'http://127.0.0.1:4175';
test.use({ baseURL: BASE });

const SLUG = 'aicha-4821';
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/**
 * The list as Boutik+ sends it (`wireAssetRefs`): the square photo, THE SAME
 * PICTURE CUT TALL, the proof, then the details. All four roles are required
 * there, so the second place is never another photo.
 */
const PHOTOS = ['https://media.example/media/p1-a', 'https://media.example/media/p1-a-haute', 'https://media.example/media/p1-b'];
const HAUTE = PHOTOS[1]!;
const PREUVE = PHOTOS[2]!;
const NOTE = 'https://media.example/media/p1-note';
const CLIP = 'https://media.example/media/p1-clip';

/** A real recording's container: two seconds of silence, 8 kHz mono 16-bit. */
function wav(secondes: number): Buffer {
  const taux = 8000;
  const donnees = taux * secondes * 2;
  const b = Buffer.alloc(44 + donnees);
  b.write('RIFF', 0); b.writeUInt32LE(36 + donnees, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(taux, 24); b.writeUInt32LE(taux * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(donnees, 40);
  return b;
}

function boutique(p1: { inStock: boolean; clip?: boolean }) {
  return {
    id: 'sf-e2e-r4p-1', slug: SLUG, resellerId: 'rs-e2e-r4p-1', name: 'Chez Aïcha Mode', zone: 'Rood Woko',
    curatedItems: ['p1', 'p2'], featuredItems: [],
    cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [],
    productNotes: { p1: { status: 'ready', url: NOTE, durationMs: 2000 } },
    headerStyle: 'classique', discoverable: true, createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
    products: [
      { pid: 'p1', name: 'Sac à main caramel', priceFcfa: 11_500, inStock: p1.inStock, assetRefs: PHOTOS, ...(p1.clip === true ? { videoRef: CLIP } : {}) },
      { pid: 'p2', name: 'Pagne wax 6 yards', priceFcfa: 8_500, inStock: true, assetRefs: [] },
    ],
  };
}

async function service(page: Page, reponse: () => Record<string, unknown>, lus: string[] = []): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
  await commeInvitee(page);
  await page.route('**/api/s/**', async (route: Route) => {
    lus.push(new URL(route.request().url()).search);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reponse()) });
  });
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  await page.route('https://media.example/media/p1-note', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/wav', body: wav(2) }),
  );
  await page.route(/^https:\/\/media\.example\/media\/p1-(a|a-haute|b)$/, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(PNG_1PX, 'base64') }),
  );
  // vite preview has no 404.html fallback: a tap's real `/v/…` navigation is
  // re-addressed the way GitHub Pages does it.
  await page.route(/^http:\/\/127\.0\.0\.1:4175\/(v|s)\//, (route) => {
    const u = new URL(route.request().url());
    const q = u.search ? `&${u.search.slice(1).replace(/&/g, '~and~')}` : '';
    return route.fulfill({ status: 302, headers: { location: `${BASE}/?/${u.pathname.slice(1)}${q}` } });
  });
  return errors;
}

const C1 = 'main.cl-root [data-screen="C1"]';

/**
 * The photo frame takes the photograph's own height once it arrives (274 px
 * before, 314 px after, at 360 px wide). A walk that measures the page's
 * scroll must wait for it, or a photo landing while the photos are open moves
 * everything under it by those 40 px — what PR 48's checks once caught
 * (530 asked, 570 read): the page had not settled, the close had not moved her.
 */
async function photoArrivee(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('img.cl-photo-img') as HTMLImageElement | null)?.naturalWidth ?? 0))
    .toBeGreaterThan(0);
}

test.describe('B08 — the product page', () => {
  test('photo, price and what it leaves out, then her note, then Séra; no signature claim; « Commander » reaches the next step', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: true }));
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    const c1 = page.locator(C1);
    await expect(c1).toBeVisible();
    await expect(page.locator('.cl-prodtitle')).toHaveText('Sac à main caramel');
    // R4-SUITE — the product's name is the page's one main heading.
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sac à main caramel');
    // « no technical signature claim before launch gate »
    await expect(c1).not.toContainText('SIGNÉE');
    await expect(c1).not.toContainText(/sign[ée]/i);
    await expect(c1.locator('[data-role="price-band"] .cl-pb-pill')).toHaveCount(0);
    // The true rows, and never « inspectez avant de payer » (a prepaid order is paid first).
    await expect(c1.locator('[data-role="price-band"]')).toContainText('Livraison Séra en plus');
    await expect(c1).toContainText('Livré par Séra, au repère choisi');
    await expect(c1).toContainText('Paiement protégé jusqu’à la livraison');
    await expect(c1).not.toContainText('inspectez');
    // The pack's order, read from the page itself: photo → price → note → Séra.
    const ordre = await c1.evaluate((root) => {
      const y = (sel: string) => {
        const el = root.querySelector(sel);
        return el === null ? -1 : Array.from(root.querySelectorAll('*')).indexOf(el);
      };
      return [y('[data-action="photo-galerie"]'), y('[data-role="price-band"]'), y('[data-role="voix"]'), y('.cl-trust')];
    });
    expect(ordre.every((i) => i >= 0), `missing a block: ${ordre.join(',')}`).toBe(true);
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
    // The one primary act is pressable and leads on.
    const commander = c1.locator('[data-action="commander"]');
    await expect(commander).toBeEnabled();
    await commander.click();
    // One size, so she goes straight to « Où vous livrer ? » (C2 only asks a choice).
    await expect(page.locator('[data-screen="C3"]')).toBeVisible();
    await expect(page.locator(C1)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

type Boite = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/** The most a product carries: a clip, and six addresses, one of them the tall cut — six pages to turn. */
function boutiquePleine() {
  const b = boutique({ inStock: true, clip: true });
  return { ...b, products: b.products.map((p) => (p.pid === 'p1' ? { ...p, assetRefs: [...PHOTOS, PHOTOS[0]!, PREUVE, PHOTOS[0]!] } : p)) };
}

test.describe('B09 — the photos', () => {
  test('two pictures are two photos: the same picture cut tall is never counted, shown or downloaded as another one', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: true }));
    const demandees: string[] = [];
    page.on('request', (r) => { if (r.url().startsWith('https://media.example/')) demandees.push(r.url()); });
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    await expect(page.locator(C1)).toBeVisible();
    await expect(page.locator('.cl-photo-count')).toHaveText('2 photos');
    await page.locator('[data-action="photo-galerie"]').click();
    const galerie = page.locator('[data-role="galerie"]');
    const compteur = galerie.locator('[data-role="galerie-compteur"]');
    await expect(compteur).toHaveText('1 sur 2');
    await expect(galerie.locator('img')).toHaveAttribute('src', PHOTOS[0]!);
    await galerie.locator('[data-action="galerie-suivante"]').click();
    await expect(compteur).toHaveText('2 sur 2');
    await expect(galerie.locator('img')).toHaveAttribute('src', PREUVE);
    await expect(galerie.locator('[data-action="galerie-suivante"]')).toBeDisabled();
    expect(demandees, 'the tall cut was never asked for').not.toContain(HAUTE);
    expect(errors).toEqual([]);
  });

  test('a tap opens them, « Fermer » holds the focus, arrows and Tab stay inside, Échap brings her back to the same place', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: true }));
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    await expect(page.locator(C1)).toBeVisible();
    await photoArrivee(page);
    await page.evaluate(() => window.scrollTo(0, 60));
    await page.locator('[data-action="photo-galerie"]').click();

    const galerie = page.locator('[data-role="galerie"]');
    await expect(galerie).toBeVisible();
    // Her place is read once the photos are open: the robot's click may scroll
    // the frame into view before it taps (it does when a redraw lands on the
    // tap and it tries again), and that scroll is the robot's, not the page's.
    const avant = await page.evaluate(() => window.scrollY);
    await expect(galerie).toHaveAttribute('aria-modal', 'true');
    await expect(galerie.locator('[data-action="galerie-fermer"]')).toBeFocused();
    const compteur = galerie.locator('[data-role="galerie-compteur"]');
    await expect(compteur).toHaveText('1 sur 2');

    await page.keyboard.press('ArrowRight');
    await expect(compteur).toHaveText('2 sur 2');
    await expect(galerie.locator('img')).toHaveAttribute('src', PREUVE);
    // At the last photo « Suivant » is off, and the focus did not fall out.
    await expect(galerie.locator('[data-action="galerie-suivante"]')).toBeDisabled();
    expect(await page.evaluate(() => document.activeElement?.closest('[data-role="galerie"]') !== null)).toBe(true);
    await page.keyboard.press('ArrowLeft');
    await expect(compteur).toHaveText('1 sur 2');

    // Tab and Shift+Tab never leave the gallery for the page hidden behind it.
    for (const touche of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(touche);
      expect(await page.evaluate(() => document.activeElement?.closest('[data-role="galerie"]') !== null), touche).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(galerie).toHaveCount(0);
    await expect(page.locator('[data-action="photo-galerie"]')).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(avant);
    expect(errors).toEqual([]);
  });

  test('at every phone size « Précédente », « 3 sur 6 » and « Suivante » each stay on one line, whole and on the screen, the two buttons side by side', async ({ page }) => {
    // The phone's backup face, what a first visit on a slow network shows, is
    // the wider one: what holds in it holds in the site's own.
    await page.route('**/fonts/*.woff2', (r) => r.abort());
    const errors = await service(page, boutiquePleine);
    await page.route('https://media.example/media/p1-clip', (route) => route.fulfill({ status: 404, body: '' }));
    for (const [w, h] of [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`/?/s/${SLUG}&pid=p1`);
      await expect(page.locator(C1)).toBeVisible();
      await page.locator('[data-action="photo-galerie"]').click();
      const galerie = page.locator('[data-role="galerie"]');
      for (let i = 0; i < 2; i++) await galerie.locator('[data-action="galerie-suivante"]').click();
      await expect(galerie.locator('[data-role="galerie-compteur"]')).toHaveText('3 sur 6');
      const mots = await galerie.locator('.cl-galerie-bas').evaluate((bas) =>
        Array.from(bas.children).map((e) => {
          const r = document.createRange();
          r.selectNodeContents(e);
          const b = e.getBoundingClientRect();
          return {
            mot: (e.textContent ?? '').trim(),
            lignes: new Set(Array.from(r.getClientRects()).map((c) => Math.round(c.top))).size,
            surLEcran: b.left >= 0 && b.right <= innerWidth,
            tientDansSaBoite: e.scrollWidth <= e.clientWidth + 1,
            haut: Math.round(b.top),
            hauteur: Math.round(b.height),
          };
        }),
      );
      expect(mots.map((m) => m.mot)).toEqual(['‹ Précédente', '3 sur 6', 'Suivante ›']);
      for (const m of mots) {
        expect(m.lignes, `« ${m.mot} » breaks in two @${w}`).toBe(1);
        expect(m.surLEcran, `« ${m.mot} » leaves the screen @${w}`).toBe(true);
        expect(m.tientDansSaBoite, `« ${m.mot} » is cut @${w}`).toBe(true);
      }
      expect(Math.min(mots[0]!.hauteur, mots[2]!.hauteur), `a thumb finds both buttons @${w}`).toBeGreaterThanOrEqual(48);
      expect(mots[2]!.haut, `the two buttons stand side by side @${w}`).toBe(mots[0]!.haut);
    }
    expect(errors).toEqual([]);
  });

  test('the phone held sideways: the count stands between the two buttons, so the photo keeps the little height there is; letters doubled, it goes back above', async ({ page }) => {
    await page.route('**/fonts/*.woff2', (r) => r.abort());
    const errors = await service(page, boutiquePleine);
    await page.route('https://media.example/media/p1-clip', (route) => route.fulfill({ status: 404, body: '' }));
    for (const [w, h] of [[568, 320], [640, 360], [667, 375], [844, 390], [932, 430]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`/?/s/${SLUG}&pid=p1`);
      await expect(page.locator(C1)).toBeVisible();
      await page.locator('[data-action="photo-galerie"]').click();
      const galerie = page.locator('[data-role="galerie"]');
      for (let i = 0; i < 2; i++) await galerie.locator('[data-action="galerie-suivante"]').click();
      await expect(galerie.locator('[data-role="galerie-compteur"]')).toHaveText('3 sur 6');
      const lire = async (): Promise<{ avant: Boite; compte: Boite; apres: Boite; photo: Boite }> => {
        const boite = async (sel: string): Promise<Boite> => {
          const b = await galerie.locator(sel).boundingBox();
          if (b === null) throw new Error(`no ${sel} @${w}`);
          return b;
        };
        return {
          avant: await boite('[data-action="galerie-precedente"]'),
          compte: await boite('[data-role="galerie-compteur"]'),
          apres: await boite('[data-action="galerie-suivante"]'),
          photo: await boite('.cl-galerie-scene'),
        };
      };
      const milieu = (b: Boite): number => b.y + b.height / 2;
      const b = await lire();
      expect(b.compte.x, `the count after « Précédente » @${w}`).toBeGreaterThanOrEqual(b.avant.x + b.avant.width);
      expect(b.apres.x, `and before « Suivante » @${w}`).toBeGreaterThanOrEqual(b.compte.x + b.compte.width);
      expect(Math.abs(milieu(b.compte) - milieu(b.avant)), `on the buttons’ own row @${w}`).toBeLessThanOrEqual(2);
      expect(b.photo.height, `the photo keeps the room @${w}×${h}`).toBeGreaterThan(h * 0.42);
      expect(await defauts(page, [':not(.cl-galerie *)', '.cl-galerie-titre']), `@${w}`).toEqual([]);
      await lettresDoublees(page);
      const g = await lire();
      expect(await defauts(page, [':not(.cl-galerie *)', '.cl-galerie-titre']), `letters doubled @${w}`).toEqual([]);
      expect(g.avant.y, `the two buttons side by side, letters doubled @${w}`).toBe(g.apres.y);
      expect(g.compte.y + g.compte.height, `the count above them, letters doubled @${w}`).toBeLessThanOrEqual(g.avant.y);
      expect(g.apres.y + g.apres.height, `on the screen, letters doubled @${w}`).toBeLessThanOrEqual(h);
      expect(g.photo.height, `the photo keeps its room, letters doubled @${w}`).toBeGreaterThan(h / 5);
    }
    expect(errors).toEqual([]);
  });

  test('at 200 % text (Chrome’s page zoom, or letters doubled in place) both buttons and the count are whole, and the photo keeps its room', async ({ page }) => {
    await page.route('**/fonts/*.woff2', (r) => r.abort());
    const errors = await service(page, boutiquePleine);
    await page.route('https://media.example/media/p1-clip', (route) => route.fulfill({ status: 404, body: '' }));
    for (const [w, h, lettres] of [[160, 284, false], [180, 320, false], [360, 640, true]] as const) {
      const ou = lettres ? `letters doubled @${w}` : `@${w}`;
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`/?/s/${SLUG}&pid=p1`);
      await expect(page.locator(C1)).toBeVisible();
      await page.locator('[data-action="photo-galerie"]').click();
      const galerie = page.locator('[data-role="galerie"]');
      await galerie.locator('[data-action="galerie-suivante"]').click();
      await expect(galerie.locator('img')).toBeVisible();
      if (lettres) await lettresDoublees(page);
      // Read inside the photos only. The product's name ends in « … » in this
      // bar at every size: its whole name is on the page under it.
      expect(await defauts(page, [':not(.cl-galerie *)', '.cl-galerie-titre']), ou).toEqual([]);
      for (const mot of ['galerie-fermer', 'galerie-precedente', 'galerie-suivante']) {
        const b = await galerie.locator(`[data-action="${mot}"]`).boundingBox();
        if (b === null) throw new Error(`no ${mot} ${ou}`);
        expect(b.x >= 0 && b.x + b.width <= w && b.y >= 0 && b.y + b.height <= h, `${mot} is wholly on the screen ${ou}`).toBe(true);
      }
      const scene = await galerie.locator('.cl-galerie-scene').boundingBox();
      expect(scene?.height ?? 0, `the photo keeps its room ${ou}`).toBeGreaterThan(h / 5);
      await galerie.locator('[data-action="galerie-suivante"]').click();
      await expect(galerie.locator('[data-role="galerie-compteur"]')).toHaveText('3 sur 6');
    }
    expect(errors).toEqual([]);
  });

  test('opened from the keyboard with the photo scrolled off the screen, Échap brings her back to the same scroll, not to the photo', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: true }));
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    await expect(page.locator(C1)).toBeVisible();
    await photoArrivee(page);
    const cadre = page.locator('[data-action="photo-galerie"]');
    const bas = await cadre.evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
    await page.evaluate((y) => window.scrollTo(0, y + 20), bas);
    const avant = await page.evaluate(() => window.scrollY);
    expect(avant, 'the page is tall enough to scroll the photo away').toBe(Math.round(bas + 20));
    await cadre.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-role="galerie"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-role="galerie"]')).toHaveCount(0);
    await expect(cadre).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(avant);
    expect(errors).toEqual([]);
  });

  test('opening and closing the photos keeps the very photo the page had: a slow phone never shows a short frame that moves her place', async ({ page }) => {
    // The PR checks' red, twice: on the runner the page's photo was drawn
    // fresh when the photos closed, sat short until the picture came back, and
    // the page grew above her after the browser had put her back (+40 px).
    // Here the browser always finds it at once, so the walk asserts the cause
    // instead: the page keeps the same, already-loaded photo (a DOM fact).
    const errors = await service(page, () => boutique({ inStock: true }));
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    await expect(page.locator(C1)).toBeVisible();
    await photoArrivee(page);
    await page.evaluate(() => { (document.querySelector('img.cl-photo-img') as HTMLImageElement & { gardee?: boolean }).gardee = true; });
    const cadre = page.locator('[data-action="photo-galerie"]');
    await cadre.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-role="galerie"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-role="galerie"]')).toHaveCount(0);
    expect(await page.evaluate(() => (document.querySelector('img.cl-photo-img') as HTMLImageElement & { gardee?: boolean }).gardee === true), 'the same photo, not one drawn fresh').toBe(true);
    expect(errors).toEqual([]);
  });

  test('phone Back closes the photos and leaves her on the product; closing them with « Fermer » leaves no extra Back step', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: true }));
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    await expect(page.locator(C1)).toBeVisible();
    const adresse = page.url();
    const longueur = await page.evaluate(() => history.length);
    await page.locator('[data-action="photo-galerie"]').click();
    await expect(page.locator('[data-role="galerie"]')).toBeVisible();
    await page.goBack();
    await expect(page.locator('[data-role="galerie"]')).toHaveCount(0);
    await expect(page.locator(C1)).toBeVisible();
    expect(page.url()).toBe(adresse);
    // Opened again and closed by its button: the step it added is taken back.
    await page.locator('[data-action="photo-galerie"]').click();
    await page.locator('[data-action="galerie-fermer"]').click();
    await expect(page.locator('[data-role="galerie"]')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (history.state as { galerieProduit?: boolean } | null)?.galerieProduit ?? false)).toBe(false);
    expect(await page.evaluate(() => history.length)).toBe(longueur + 1);
    await expect(page.locator(C1)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a redraw under the open photos (a toast ending) keeps the keyboard inside them', async ({ page }) => {
    // A phone that refuses to play gives a toast; its end redraws the page.
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = function play(): Promise<void> {
        return Promise.reject(new DOMException('NotAllowedError', 'NotAllowedError'));
      };
    });
    const errors = await service(page, () => boutique({ inStock: true }));
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    await page.locator('[data-role="voix"] [data-action="voix-lire"]').click();
    await expect(page.locator('.cl-toast')).toBeVisible();
    await page.locator('[data-action="photo-galerie"]').click();
    const galerie = page.locator('[data-role="galerie"]');
    await page.keyboard.press('ArrowRight');
    await expect(galerie.locator('[data-role="galerie-compteur"]')).toHaveText('2 sur 2');
    // « Suivante » is off at the last photo, so the focus went to « Fermer »;
    // Tab moves it to « Précédente ».
    await expect(galerie.locator('[data-action="galerie-fermer"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(galerie.locator('[data-action="galerie-precedente"]')).toBeFocused();
    await expect(page.locator('.cl-toast')).toHaveCount(0, { timeout: 6000 });
    await expect(galerie.locator('[data-action="galerie-precedente"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(galerie).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('the keyboard opens them from the photo, and a swipe turns the page', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: true }));
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    await expect(page.locator(C1)).toBeVisible();
    await page.locator('[data-action="photo-galerie"]').focus();
    await page.keyboard.press('Enter');
    const galerie = page.locator('[data-role="galerie"]');
    await expect(galerie).toBeVisible();
    const compteur = galerie.locator('[data-role="galerie-compteur"]');
    await expect(compteur).toHaveText('1 sur 2');

    const scene = await galerie.locator('.cl-galerie-scene').boundingBox();
    if (scene === null) throw new Error('no gallery scene');
    const y = scene.y + scene.height / 2;
    const glisser = async (de: number, a: number) => {
      await page.mouse.move(de, y);
      await page.mouse.down();
      await page.mouse.move(a, y, { steps: 4 });
      await page.mouse.up();
    };
    await glisser(scene.x + scene.width * 0.8, scene.x + scene.width * 0.2);
    await expect(compteur).toHaveText('2 sur 2');
    // A short wobble is a tap, not a swipe.
    await glisser(scene.x + scene.width / 2, scene.x + scene.width / 2 + 10);
    await expect(compteur).toHaveText('2 sur 2');
    await glisser(scene.x + scene.width * 0.2, scene.x + scene.width * 0.8);
    await expect(compteur).toHaveText('1 sur 2');

    await galerie.locator('[data-action="galerie-fermer"]').click();
    await expect(galerie).toHaveCount(0);
    await expect(page.locator('[data-action="commander"]')).toBeEnabled();
    expect(errors).toEqual([]);
  });
});

test.describe('B09 — the photos, with her clip first', () => {
  test('a sideways drag on the clip is her finger on its timeline: the page does not turn; the buttons still do', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: true, clip: true }));
    await page.route('https://media.example/media/p1-clip', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    await expect(page.locator(C1)).toBeVisible();
    await page.locator('[data-action="photo-galerie"]').click();
    const galerie = page.locator('[data-role="galerie"]');
    const compteur = galerie.locator('[data-role="galerie-compteur"]');
    await expect(galerie.locator('video')).toBeVisible();
    await expect(compteur).toHaveText('1 sur 3');
    const v = await galerie.locator('video').boundingBox();
    if (v === null) throw new Error('no clip');
    const y = v.y + v.height / 2;
    await page.mouse.move(v.x + v.width * 0.8, y);
    await page.mouse.down();
    await page.mouse.move(v.x + v.width * 0.2, y, { steps: 4 });
    await page.mouse.up();
    await expect(compteur).toHaveText('1 sur 3');
    await galerie.locator('[data-action="galerie-suivante"]').click();
    await expect(compteur).toHaveText('2 sur 3');
    expect(errors).toEqual([]);
  });
});

test.describe('B10 — her voice note', () => {
  test('her true duration, a real play, and the control is named « Pause » while it plays, then her label again', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: true }));
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    const voix = page.locator('[data-role="voix"]');
    await expect(voix).toBeVisible();
    await expect(voix.locator('.cl-voix-title')).toHaveText('Note vocale');
    await expect(voix.locator('.cl-voix-dur')).toHaveText('0:02');
    const lire = voix.locator('[data-action="voix-lire"]');
    await expect(lire).toHaveAttribute('aria-label', 'Écouter la note vocale');

    await lire.click();
    await expect(lire).toHaveAttribute('aria-label', 'Pause');
    // It really plays: a refused play() puts the label back and says so.
    await page.waitForTimeout(300);
    await expect(lire).toHaveAttribute('aria-label', 'Pause');
    await expect(page.locator('.cl-toast')).toHaveCount(0);
    // The second tap PAUSES (a note that never started would restart instead,
    // and the control would still say « Pause »).
    await lire.click();
    await expect(lire).toHaveAttribute('aria-label', 'Écouter la note vocale');
    await expect(page.locator('.cl-toast')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('while it plays, opening and closing the photos (two redraws) keeps « Pause », and the next tap pauses', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: true }));
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    const lire = page.locator('[data-role="voix"] [data-action="voix-lire"]');
    await lire.click();
    await expect(lire).toHaveAttribute('aria-label', 'Pause');
    await page.locator('[data-action="photo-galerie"]').click();
    await page.locator('[data-action="galerie-fermer"]').click();
    await expect(page.locator('[data-role="galerie"]')).toHaveCount(0);
    await expect(lire).toHaveAttribute('aria-label', 'Pause');
    await lire.click();
    await expect(lire).toHaveAttribute('aria-label', 'Écouter la note vocale');
    await expect(page.locator('.cl-toast')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('B11 — a product she cannot buy right now', () => {
  test('no « Commander » at all; « Voir la boutique » opens HER boutique', async ({ page }) => {
    const errors = await service(page, () => boutique({ inStock: false }));
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    const c1 = page.locator(C1);
    await expect(c1).toBeVisible();
    await expect(c1).toContainText('Achat impossible pour le moment.');
    await expect(c1).toContainText('Vous pouvez voir sa boutique.');
    await expect(c1.locator('[data-action="commander"]')).toHaveCount(0);
    const voir = c1.locator('.cl-cta-c1[data-action="voir-boutique"]');
    await expect(voir).toHaveText('Voir la boutique');
    await expect(voir).toHaveAttribute('data-slug', SLUG);
    await voir.click();
    await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
    await expect(page.locator('.vt-root')).toContainText('Chez Aïcha Mode');
    expect(errors).toEqual([]);
  });

  test('« Actualiser » reads her offer again: back in stock, « Commander » returns', async ({ page }) => {
    const lus: string[] = [];
    let enStock = false;
    const errors = await service(page, () => boutique({ inStock: enStock }), lus);
    await page.goto(`/?/s/${SLUG}&pid=p1`);
    await expect(page.locator(C1)).toContainText('Achat impossible pour le moment.');
    const avant = lus.length;
    enStock = true;
    await page.locator('[data-action="actualiser-offre"]').click();
    await expect.poll(() => lus.length).toBeGreaterThan(avant);
    await expect(page.locator(`${C1} [data-action="commander"]`)).toBeEnabled();
    await expect(page.locator('[data-action="actualiser-offre"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
