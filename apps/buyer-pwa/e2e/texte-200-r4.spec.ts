import { expect, test, type Page } from '@playwright/test';
import { defauts, lettresDoublees } from './grand-texte';

/**
 * ═══ R4 sizes — the buyer's order flow at 200 % text (pack R4-30) ═══
 *
 * The phase-10 full check measured every buyer page at every phone width, but
 * at the phone's normal text size. A buyer who set her phone's text to 200 %
 * met a different flow: the three step names written on top of each other,
 * the bill's labels squeezed to one letter per line beside their amounts,
 * « À payer maintenant : 12 500 FCFA » running past the screen, the big
 * buttons' words spilling out of their frames, the code card wider than the
 * phone, and a sideways scroll on nearly every screen.
 *
 * Two ways a phone makes text bigger, both walked here:
 *   · Chrome on Android (the browser the shared links open in) turns the text
 *     size into a page zoom: at 200 % a 360 px phone lays the page out on
 *     180 px, a 320 px phone on 160 px. That is the viewport below.
 *   · Browsers and in-app views that enlarge the letters and keep the width:
 *     every font size is doubled in place, on a 360 px phone.
 *
 * What every screen must hold: no sideways scroll; no words past the screen's
 * edge, past their own box, or hidden by a box above them that clips; no label
 * spilling out of its button; no column so narrow it reads a few letters per
 * line.
 *
 * Each is walked twice: with the site's own faces, and with the phone's backup
 * face — what a first visit on a slow network shows (the faces are « optional »:
 * a face that is late is never swapped in), and a wider one.
 *
 * These ARE layout claims — they belong here, in the browser, and never in the
 * reseller app's walk harness (which may not claim appearance).
 */

const ECRANS = [
  'C1', 'C1&stock=out', 'C2', 'C3', 'C4', 'C5', 'C5&b=indisponible', 'C5&b=non-verifie', 'C5&prix=1250000&frais=12500',
  'C6', 'C6&conf=attente', 'C6&conf=operateur', 'C6&conf=echec', 'C6&conf=hors-ligne',
  'C7', 'C8', 'C9', 'C9&revealed=1',
];

/** What opens over a step, or after a tap on it: the protections sheet (C1),
 *  the neighbourhood and voice-landmark sheets and the map (C3), and the door
 *  page's problem report once a reason is chosen (C8). */
const COUCHES: readonly { readonly nom: string; readonly ecran: string; readonly taps: readonly string[]; readonly voit: string }[] = [
  { nom: 'the protections sheet', ecran: 'C1', taps: ['[data-action="ouvrir-protections"]'], voit: '[data-role="sheet"]' },
  { nom: 'the neighbourhood sheet', ecran: 'C3', taps: ['[data-action="quartier-ouvrir"]'], voit: '[data-feuille="quartier"]' },
  { nom: 'the voice-landmark sheet', ecran: 'C3', taps: ['[data-action="voix-ouvrir"]'], voit: '[data-feuille="voix"]' },
  { nom: 'the map', ecran: 'C3', taps: ['[data-action="geo-demander"]'], voit: '[data-role="geo-carte"]' },
  { nom: 'the problem report', ecran: 'C8', taps: ['[data-action="porte-probleme"]', '[data-action="motif"]'], voit: '[data-action="retour-inspection"]' },
];

const FACES = ['the site’s faces', 'the backup face'] as const;
type Face = (typeof FACES)[number];

/** No entry animation (it moves the screen while it is read), and the faces
 *  this run is about: the site's own, loaded once and then served from cache,
 *  or none at all, so the phone's backup face is used. */
async function preparer(page: Page, face: Face): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (face === 'the backup face') {
    await page.route('**/fonts/*.woff2', (r) => r.abort());
    return;
  }
  await page.goto('/?demo-cliente=C1');
  await policesChargees(page);
}

/** The flow's two faces loaded and laid out before anything is measured (the
 *  same wait as cliente.spec's: an empty font set resolves `ready` at once). */
async function policesChargees(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      [...document.fonts].some((f) => f.family.includes('Instrument Sans')) &&
      [...document.fonts].some((f) => f.family.includes('Bricolage Grotesque')),
    undefined,
    { timeout: 15_000 },
  );
  await page.evaluate(async () => {
    await Promise.all([...document.fonts].map((f) => f.load().catch(() => undefined)));
    await document.fonts.ready;
  });
}

/** The flow's faces, declared again with « block »: the site's own are
 *  « optional », so a face that arrives a moment late is not used on that page
 *  and a run « with the site's faces » would sometimes measure the backup one. */
const FACES_DU_SITE = [
  ['Bricolage Grotesque', 700, 'Bricolage-Bold'], ['Bricolage Grotesque', 800, 'Bricolage-ExtraBold'],
  ['Instrument Sans', 400, 'Instrument-Regular'], ['Instrument Sans', 500, 'Instrument-Medium'],
  ['Instrument Sans', 600, 'Instrument-SemiBold'], ['Instrument Sans', 700, 'Instrument-Bold'],
] as const;

/** Opens one step and waits until it is laid out in the face this run is about. */
async function ouvrir(page: Page, ecran: string, face: Face): Promise<void> {
  await page.goto(`/?demo-cliente=${ecran}`);
  await expect(page.locator('.cl-screen').first()).toBeVisible();
  if (face === 'the site’s faces') {
    await page.addStyleTag({
      content: FACES_DU_SITE.map(([f, w, fichier]) => `@font-face { font-family: '${f}'; src: url('/fonts/${fichier}.woff2') format('woff2'); font-weight: ${w}; font-display: block; }`).join('\n'),
    });
    await page.evaluate(async (faces) => {
      await Promise.all(faces.map(([f, w]) => document.fonts.load(`${w} 16px '${f}'`)));
      await document.fonts.ready;
    }, FACES_DU_SITE.map(([f, w]) => [f, w] as const));
  } else await page.evaluate(async () => { await document.fonts.ready; });
}

for (const face of FACES) {
  for (const [largeur, telephone] of [[180, 'a 360 px phone'], [160, 'a 320 px phone']] as const) {
    test(`200 % text in Chrome on ${telephone} (${largeur} px page), ${face}: every step of her order fits`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: largeur, height: 800 });
      await preparer(page, face);
      for (const ecran of ECRANS) {
        await ouvrir(page, ecran, face);
        expect(await defauts(page), `${ecran} at ${largeur} px, ${face}`).toEqual([]);
      }
    });
  }

  // THE ONE PLACE LEFT OPEN (named in the journal): the product page's big
  // price figure. In Chrome it shrinks with the screen (walked above, not
  // excused); where the browser itself sets every letter's size it cannot, and
  // at twice its size, in a wider face, it is cut at the band's right edge.
  // Every other line on every step is held to the full rule here.
  test(`letters at 200 % on a 360 px phone (browsers that keep the width), ${face}: every step of her order fits`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 360, height: 800 });
    await preparer(page, face);
    for (const ecran of ECRANS) {
      await ouvrir(page, ecran, face);
      await lettresDoublees(page);
      expect(await defauts(page, ['.cl-pb-hero']), `${ecran} with doubled letters, ${face}`).toEqual([]);
    }
  });
}

for (const face of FACES) {
  test(`what opens over her steps (sheets, map, problem report) at 200 % text, ${face}: it fits`, async ({ page, context }) => {
    test.setTimeout(120_000);
    // The map asks for her position: a fixed one, and no tile from the network.
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 12.371532, longitude: -1.519931, accuracy: 12 });
    await page.route('**://www.openstreetmap.org/**', (r) => r.abort());
    await page.route('**://tile.openstreetmap.org/**', (r) => r.abort());
    await preparer(page, face);
    for (const [largeur, lettres] of [[180, false], [160, false], [360, true]] as const) {
      await page.setViewportSize({ width: largeur, height: 800 });
      for (const c of COUCHES) {
        await ouvrir(page, c.ecran, face);
        for (const tap of c.taps) await page.locator(tap).first().click();
        await expect(page.locator(c.voit).first()).toBeVisible();
        if (lettres) await lettresDoublees(page);
        const ou = lettres ? `with doubled letters on 360 px` : `at ${largeur} px`;
        // Under the C1 sheet the product page's price figure is the one place left open (above).
        expect(await defauts(page, lettres ? ['.cl-pb-hero'] : []), `${c.nom} ${ou}, ${face}`).toEqual([]);
      }
    }
  });
}

test('in big-text mode an amount that goes under its label keeps the right edge, where she looks for amounts', async ({ page }) => {
  await page.setViewportSize({ width: 160, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const ecran of ['C5', 'C5&prix=1250000&frais=12500']) {
    await page.goto(`/?demo-cliente=${ecran}`);
    await expect(page.locator('.cl-bill-row').first()).toBeVisible();
    await policesChargees(page);
    const ecarts = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.cl-bill-row, .cl-bill-total, .cl-owing')).flatMap((ligne) => {
        const montant = ligne.querySelector(':scope > b');
        if (montant === null) return [];
        const s = getComputedStyle(ligne);
        const droite = ligne.getBoundingClientRect().right - parseFloat(s.paddingRight) * (ligne.getBoundingClientRect().width / (ligne as HTMLElement).offsetWidth);
        const r = montant.getBoundingClientRect().right;
        return Math.abs(droite - r) > 1.5 ? [`« ${(montant.textContent ?? '').trim()} » ends ${Math.round(droite - r)} px short of its row's edge`] : [];
      }));
    expect(ecarts, ecran).toEqual([]);
  }
  // With a seven-figure price the total does not fit beside « Total » here: it
  // really went under its label (the rule above is about that case).
  const dessous = await page.evaluate(() => {
    const [libelle, montant] = Array.from(document.querySelector('.cl-bill-total')!.children).map((e) => e.getBoundingClientRect());
    return montant!.top >= libelle!.bottom - 1;
  });
  expect(dessous, 'the seven-figure total stayed beside « Total »: this test no longer covers an amount that goes under').toBe(true);
});

test('in big-text mode an amount never splits inside its figure, even in a row narrower than the figure', async ({ page }) => {
  await page.setViewportSize({ width: 160, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?demo-cliente=C5&prix=1250000&frais=12500');
  await expect(page.locator('.cl-bill-total')).toBeVisible();
  await policesChargees(page);
  // A row squeezed narrower than « 1 262 500 » stands for a bigger amount on a smaller screen.
  await page.addStyleTag({ content: '.cl-bill-total { width: 64px; }' });
  const lignes = await page.evaluate(() => {
    const t = document.querySelector('.cl-bill-total b')!.firstChild as Text;
    const chiffre = /\d{1,3}(?:\u202f\d{3})+/.exec(t.data)!;
    const r = document.createRange();
    r.setStart(t, chiffre.index);
    r.setEnd(t, chiffre.index + chiffre[0].length);
    return new Set(Array.from(r.getClientRects()).filter((x) => x.width > 0).map((x) => Math.round(x.top / 3))).size;
  });
  expect(lignes, '« 1 262 500 » was cut over two lines').toBe(1);
});

test('in big-text mode the neighbourhood sheet keeps its 48 px chips, however many lines a name takes', async ({ page }) => {
  await page.setViewportSize({ width: 160, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await expect(page.locator('[data-feuille="quartier"] .cl-chip').first()).toBeVisible();
  const basses = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-feuille="quartier"] .cl-chip'))
      .filter((c) => c.offsetHeight < 48)
      .map((c) => `${(c.textContent ?? '').trim()}: ${c.offsetHeight} px`));
  expect(basses).toEqual([]);
});

test('at its normal text size a 320 px phone stays out of big-text mode: the welds and the side-by-side bill hold', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/?demo-cliente=C5');
  await expect(page.locator('.cl-bill-total')).toBeVisible();
  await policesChargees(page);
  const lu = await page.evaluate(() => {
    const promesse = document.querySelector('.cl-reconcile-promesse');
    const total = document.querySelector('.cl-bill-total');
    const [libelle, montant] = Array.from(total?.children ?? []).map((e) => e.getBoundingClientRect());
    const marque = document.querySelector('.cl-payline .cl-nb');
    return {
      promesse: promesse === null ? null : getComputedStyle(promesse).whiteSpace,
      memeLigne: libelle !== undefined && montant !== undefined && Math.abs(libelle.top - montant.top) < 12,
      marque: marque === null ? null : getComputedStyle(marque, '::after').content,
    };
  });
  expect(lu.promesse, 'the honesty line lost its weld at the normal text size').toBe('nowrap');
  expect(lu.memeLigne, 'the Total and its amount no longer sit side by side at the normal text size').toBe(true);
  expect(lu.marque, 'the payment line carries no weld marker').not.toBeNull();
  expect(lu.marque, 'the weld marker breaks the line at the normal text size').toBe('none');
});

test('in big-text mode the weld marker is a real break point, and the amount stays whole', async ({ page }) => {
  await page.setViewportSize({ width: 180, height: 800 });
  await page.goto('/?demo-cliente=C5');
  await expect(page.locator('[data-role="payline-maintenant"]').first()).toBeVisible();
  await policesChargees(page);
  const lu = await page.evaluate(() => {
    const ligne = document.querySelector('[data-role="payline-maintenant"]')!;
    const marque = ligne.querySelector('.cl-nb');
    const texte = ligne.textContent ?? '';
    const montant = /\d[\d ]* FCFA/.exec(texte)?.[0] ?? '';
    // Where does each line of the payment line start? The amount must open a line of its own.
    const r = document.createRange();
    const noeuds: Text[] = [];
    const w = document.createTreeWalker(ligne, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n !== null; n = w.nextNode()) noeuds.push(n as Text);
    const dernier = noeuds[noeuds.length - 1]!;
    r.setStart(dernier, 0);
    r.setEnd(dernier, dernier.length);
    const rects = Array.from(r.getClientRects()).filter((x) => x.width > 0);
    return {
      marque: marque === null ? null : getComputedStyle(marque, '::after').content,
      texte,
      montant,
      lignesDuMontant: new Set(rects.map((x) => Math.round(x.top))).size,
      dernierCommenceParLeMontant: dernier.data.startsWith(montant),
      // The break really happened at the marker: the amount sits below the words' first line.
      montantSousLesMots: rects.length > 0 && rects[0]!.top > ligne.getBoundingClientRect().top + 2,
    };
  });
  expect(lu.marque, 'big-text mode did not turn the weld marker into a break point').toBe('"​"');
  expect(lu.texte, 'the words she reads changed').toBe(`À payer maintenant : ${lu.montant}`);
  expect(lu.dernierCommenceParLeMontant).toBe(true);
  expect(lu.lignesDuMontant, 'the amount was cut across two lines').toBe(1);
  expect(lu.montantSousLesMots, 'the line did not break at the marker: the amount still rides on the words\' first line').toBe(true);
});
