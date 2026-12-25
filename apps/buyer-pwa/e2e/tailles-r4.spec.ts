import { expect, test, type Page, type Route } from '@playwright/test';
import { commeInvitee } from './invitee';

/**
 * ═══ REDESIGN-R4 phase 10 — every buyer page at every phone and screen size ═══
 *
 * The pack's size table (narrow phone 320 · the phones of record 360 and 390 ·
 * large phone 430 · tablet 768 · computer 1280) and its must-pass check R4-30
 * (« no obscured input/action, truncated amount or meaning »), walked on the
 * real builds. The full check found what no walk had asked: at 360 px — the
 * most common phone — her boutique slid sideways in its default header (the
 * three promise cells needed about 370 px side by side), and the product page
 * cut « Vendeuse vérifiée » to « Ven… » on every phone up to 430 px.
 *
 * What each page must hold, at each width:
 *   · nothing reaches past the screen's right edge (no sideways scroll);
 *   · no text is cut short: no word ends in « … », no line clipped by its box;
 *   · the trust words and the delivery code stay whole and on the screen;
 *   · on a computer the boutique is one column of at most 960 px, centred.
 *
 * These ARE layout claims — they belong here, in the browser, and never in the
 * reseller app's walk harness (which may not claim appearance).
 */

const LARGEURS: Array<[number, number]> = [[320, 568], [360, 800], [390, 844], [430, 932], [768, 1024], [1280, 800]];
const PUBLIE = 'http://127.0.0.1:4175';
const SLUG = 'aicha-4821';
/** A 24-character name — the longest her boutique may carry — and a long product name with a seven-figure price. */
const NOM_LONG = 'Chez Mariam Ouédraogo Ka';
/** QUARTIER-SEUL-1 — the longest area a buyer can read: the 40 characters her field takes, and the city the service writes after them. */
const LIEU_LONG = 'Zone industrielle de Kossodo, secteur 19, Ouagadougou';
const PRODUITS = [
  { pid: 'p1', name: 'Robe brodée bogolan grande taille pour cérémonie', priceFcfa: 1_250_000, inStock: true, assetRefs: [] as string[] },
  { pid: 'p2', name: 'Pagne wax 6 yards', priceFcfa: 2_450_000, inStock: true, assetRefs: [] as string[] },
  { pid: 'p3', name: 'Sandales tressées', priceFcfa: 6_000, inStock: false, assetRefs: [] as string[] },
];
const BOUTIQUE = {
  id: 'sf-e2e-r4-10', slug: SLUG, resellerId: 'rs-e2e-r4-10', name: NOM_LONG, zone: LIEU_LONG,
  curatedItems: PRODUITS.map((p) => p.pid), featuredItems: [],
  cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], productNotes: {},
  headerStyle: 'classique', discoverable: true, createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
};
const ECRANS = ['C1', 'C1&stock=out', 'C2', 'C3', 'C4', 'C5', 'C5&b=indisponible', 'C5&b=non-verifie', 'C6', 'C7', 'C8', 'C9', 'C9&revealed=1'];

interface Mesure { largeur: number; defile: number; depasse: string[]; coupes: string[] }

/**
 * Measured on the live DOM: how far the page scrolls sideways, what passes the
 * screen's edge, and what is cut. « Cut » is judged on the TEXT ITSELF (a Range
 * over the element's words) and on each control's box, against the screen AND
 * against every box above it that clips — a product tile, a sheet, a layer —
 * so a price or a button hidden by its own card is caught, not excused by it.
 * Purely decorative drawings (aria-hidden, e.g. the big monogram letter) are
 * clipped on purpose and are not read.
 */
async function mesurer(page: Page): Promise<Mesure> {
  return page.evaluate(() => {
    const largeur = window.innerWidth;
    const nom = (el: Element) => {
      const h = el as HTMLElement;
      const cls = typeof h.className === 'string' ? h.className.split(' ')[0] : '';
      return `${h.tagName.toLowerCase()}${cls !== '' ? '.' + cls : ''} «${(h.innerText ?? h.getAttribute('aria-label') ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)}»`;
    };
    const visible = (el: Element) => {
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden') return false;
      const b = el.getBoundingClientRect();
      return b.width > 0 && b.height > 0;
    };
    const decoratif = (el: Element) => el.closest('[aria-hidden="true"], svg') !== null;
    const depasse: string[] = [];
    const coupes: string[] = [];
    const vus = new Set<Element>();
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      if (!visible(el) || decoratif(el)) continue;
      const h = el as HTMLElement;
      // Screen-reader-only words are 1 px boxes on purpose.
      if (h.matches('.vt-sr')) continue;
      const aDuTexte = Array.from(h.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
      const commande = h.matches('button, a[href], [role="button"], [role="radio"], input, select, textarea');
      if (!aDuTexte && !commande) continue;
      let boite: DOMRect;
      if (aDuTexte) {
        const r = document.createRange();
        r.selectNodeContents(h);
        boite = r.getBoundingClientRect();
      } else {
        boite = h.getBoundingClientRect();
      }
      if (boite.right > largeur + 1 || boite.left < -1) depasse.push(`${nom(h)} ${Math.round(boite.left)}→${Math.round(boite.right)}`);
      const s = getComputedStyle(h);
      if (aDuTexte && (s.overflowX !== 'visible' || s.textOverflow === 'ellipsis') && h.scrollWidth > h.clientWidth + 1) coupes.push(`${nom(h)} ${h.scrollWidth}>${h.clientWidth}`);
      // Every box above it that clips: the words or the control must sit inside it.
      for (let p = h.parentElement; p !== null && p !== document.body; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if (ox === 'visible') continue;
        const b = p.getBoundingClientRect();
        if (boite.right > b.right + 1 || boite.left < b.left - 1) {
          if (!vus.has(h)) coupes.push(`${nom(h)} hors de ${nom(p).split(' ')[0]} (${Math.round(boite.left)}→${Math.round(boite.right)} dans ${Math.round(b.left)}→${Math.round(b.right)})`);
          vus.add(h);
        }
      }
    }
    return { largeur, defile: document.documentElement.scrollWidth, depasse: depasse.slice(0, 8), coupes: coupes.slice(0, 8) };
  });
}

function attendre(m: Mesure, ou: string): void {
  expect(m.defile, `${ou} @${m.largeur}: the page scrolls sideways`).toBeLessThanOrEqual(m.largeur);
  expect(m.depasse, `${ou} @${m.largeur}: something reaches past the screen's edge`).toEqual([]);
  expect(m.coupes, `${ou} @${m.largeur}: text is cut short`).toEqual([]);
}

/** Her published boutique at the network (the boutique-r4 walk's convention). */
async function servir(page: Page): Promise<string[]> {
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e.message ?? e)));
  await commeInvitee(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('shopplus.panier.v1', JSON.stringify({ 'aicha-4821': ['p1', 'p2'] }));
    } catch {
      /* about:blank has no storage */
    }
  });
  await page.route('**/api/s/**', async (route: Route) => {
    const url = new URL(route.request().url());
    const demandes = (url.searchParams.get('pid') ?? '').split(',').filter((p) => p !== '');
    const products = demandes.length > 0 ? PRODUITS.filter((p) => demandes.includes(p.pid)) : PRODUITS;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...BOUTIQUE, products }) });
  });
  await page.route('**/checkout/**', (route) => route.abort('failed'));
  await page.route(/^http:\/\/127\.0\.0\.1:4175\/(v|s)\//, (route) => {
    const u = new URL(route.request().url());
    const q = u.search ? `&${u.search.slice(1).replace(/&/g, '~and~')}` : '';
    return route.fulfill({ status: 302, headers: { location: `${PUBLIE}/?/${u.pathname.slice(1)}${q}` } });
  });
  return erreurs;
}

test.describe('R4-30 — sizes: every page fits every phone and screen, and no word is cut', () => {
  test('her boutique (default header, longest name and area), her panier and the product page, on the published build', async ({ page }) => {
    test.setTimeout(120_000);
    const erreurs = await servir(page);
    for (const [w, h] of LARGEURS) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`${PUBLIE}/?/v/${SLUG}`);
      await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
      attendre(await mesurer(page), 'boutique');
      // The three promise cells: each one wholly on the screen, its words whole.
      const cellules = page.locator('[data-role="vitrine-trust"] .vt-cell');
      await expect(cellules).toHaveCount(3);
      const boites = await cellules.evaluateAll((els) => els.map((e) => ({
        cellule: e.getBoundingClientRect().toJSON() as DOMRect,
        // each line of words, as the browser laid it out (a Range measures the text itself, not its box)
        mots: Array.from(e.querySelectorAll('.vt-cell-label, .vt-cell-sub')).map((m) => {
          const r = document.createRange();
          r.selectNodeContents(m);
          const b = r.getBoundingClientRect();
          return { texte: (m.textContent ?? '').trim(), gauche: b.left, droite: b.right };
        }),
      })));
      for (const { cellule, mots } of boites) {
        expect(cellule.left, `a promise cell starts off the screen @${w}`).toBeGreaterThanOrEqual(0);
        expect(cellule.right, `a promise cell ends past the screen @${w}`).toBeLessThanOrEqual(w);
        for (const m of mots) {
          expect(m.gauche, `« ${m.texte} » starts outside its cell @${w}`).toBeGreaterThanOrEqual(cellule.left);
          expect(m.droite, `« ${m.texte} » runs out of its cell into the next @${w}`).toBeLessThanOrEqual(cellule.right);
        }
      }
      if (w >= 1000) {
        const racine = await page.locator('.vt-root').evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
        expect(racine.width, 'on a computer her boutique stays one column of at most 960 px').toBeLessThanOrEqual(960);
        expect(Math.abs(racine.left - (w - racine.right)), 'and that column is centred').toBeLessThanOrEqual(1);
      }

      await page.locator('[data-action="ouvrir-panier"]').click();
      await expect(page.locator('[data-role="vitrine-couche"][data-couche="panier"]')).toBeVisible();
      attendre(await mesurer(page), 'panier');

      await page.goto(`${PUBLIE}/?/s/${SLUG}&pid=p1`);
      await expect(page.locator('[data-screen="C1"]')).toBeVisible();
      attendre(await mesurer(page), 'produit');
      // R4-SUITE — on a computer the product page is the pack's split: the
      // photo bounded on the left, the price and « Commander » beside it, on
      // the first screen; on a phone the photo comes first, the price under it.
      const photo = await page.locator('[data-screen="C1"] .cl-photo').evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
      const prix = await page.locator('[data-role="price-band"]').evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
      const commander = await page.locator('[data-action="commander"]').evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
      if (w >= 1024) {
        const racine = await page.locator('main.cl-root').evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
        expect(racine.width, `the product page uses the desk, up to 960 px @${w}`).toBeGreaterThan(900);
        expect(racine.width, `and never more than 960 px @${w}`).toBeLessThanOrEqual(961);
        expect(prix.left, `the price stands beside the photo, not under it @${w}`).toBeGreaterThanOrEqual(photo.right);
        expect(prix.top, `the price starts level with the photo @${w}`).toBeLessThan(photo.bottom);
        expect(commander.bottom, `« Commander » is on the first screen @${w}`).toBeLessThanOrEqual(h);
      } else {
        expect(prix.top, `on a phone the price comes under the photo @${w}`).toBeGreaterThanOrEqual(photo.bottom);
      }
    }
    expect(erreurs).toEqual([]);
  });

  test('every payment and delivery screen of the flow, and « Vendeuse vérifiée » stays whole', async ({ page }) => {
    test.setTimeout(180_000);
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(String(e.message ?? e)));
    for (const [w, h] of LARGEURS) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('/');
      attendre(await mesurer(page), 'entrée');
      // The harness boutique carries voice notes on its tiles: « Note vocale » stays a whole word.
      await page.goto(`/?/v/${SLUG}`);
      await expect(page.locator('.vt-tile-voix').first()).toBeVisible();
      attendre(await mesurer(page), 'boutique avec notes vocales');
      for (const q of ECRANS) {
        await page.goto(`/?demo-cliente=${q}`);
        await expect(page.locator('main.cl-root')).toBeVisible();
        attendre(await mesurer(page), q);
      }
      // The trust words on the product page: on the screen, and not one letter clipped.
      await page.goto('/?demo-cliente=C1');
      const veri = page.locator('.cl-veri-txt');
      await expect(veri).toHaveText('Vendeuse vérifiée');
      const v = await veri.evaluate((e) => ({ r: e.getBoundingClientRect().right, sw: e.scrollWidth, cw: e.clientWidth, larg: innerWidth }));
      expect(v.r, `« Vendeuse vérifiée » runs off the screen @${w}`).toBeLessThanOrEqual(v.larg);
      expect(v.sw, `« Vendeuse vérifiée » is cut @${w}`).toBeLessThanOrEqual(v.cw);
      // The delivery code: the proof she shows at the door is never cut or pushed off the screen.
      await page.goto('/?demo-cliente=C9&revealed=1');
      const carte = await page.locator('.cl-code-card').evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
      expect(carte.left, `the code card starts off the screen @${w}`).toBeGreaterThanOrEqual(0);
      expect(carte.right, `the code card ends past the screen @${w}`).toBeLessThanOrEqual(w);
    }
    expect(erreurs).toEqual([]);
  });
});
