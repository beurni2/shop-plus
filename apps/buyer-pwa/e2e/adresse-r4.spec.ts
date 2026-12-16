import { expect, test, type Page } from '@playwright/test';

/**
 * R4 phase 8a — « Où vous livrer ? » (B29), its two sheets (B30 quartier,
 * B31 voice), the position that cannot be had (B33) and « Votre livraison »
 * (B34), walked in a real browser on the harness.
 *
 * The four questions, for each sheet: the tree survives every tap, the
 * primary action is present and wired, a way out always exists (Annuler,
 * Escape, the scrim, the phone's Back), and she reaches the next step.
 * Like every walk, it may claim nothing about appearance.
 */

const feuille = (page: Page) => page.locator('[data-role="feuille"]');
const actif = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null) return '';
    return el.getAttribute('data-action') ?? el.getAttribute('data-role') ?? el.id ?? el.tagName;
  });
const focusDansLaFeuille = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.activeElement?.closest('[data-role="feuille"]') != null);

test('B29/B30 · the quartier sheet: focus moves in, Tab stays in, Escape / the scrim / Back keep nothing, « Confirmer » keeps her pick', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-screen="C3"]').waitFor();

  // B29 — three labelled fields and one primary action.
  await expect(page.getByLabel('Quartier', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Repère', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Téléphone', { exact: true })).toBeVisible();
  await expect(page.locator('[data-action="continuer-c3"]')).toHaveText(/Vérifier la livraison/);

  // Open: a dialog, named by its title, and focus inside it.
  await page.locator('[data-action="quartier-ouvrir"]').click();
  const dialogue = page.getByRole('dialog', { name: 'Choisir votre quartier' });
  await expect(dialogue).toBeVisible();
  await expect(dialogue).toHaveAttribute('aria-modal', 'true');
  expect(await actif(page)).toBe('cl-feuille-titre');
  // « Confirmer » sleeps until she picks.
  await expect(page.locator('[data-action="quartier-confirmer"]')).toBeDisabled();

  // Tab never leaves the sheet, forwards or backwards.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await focusDansLaFeuille(page), `Tab ${i + 1} stays in the sheet`).toBe(true);
  }
  await page.locator('[data-role="quartier-filtre"]').focus();
  await page.keyboard.press('Shift+Tab');
  expect(await focusDansLaFeuille(page), 'Shift+Tab from the first field wraps to the end').toBe(true);
  expect(await actif(page)).toBe('feuille-annuler');

  // A pick is only a candidate: the chip is pressed, the page is untouched.
  await page.locator('[data-action="zone"][data-zone="Pissy"]').click();
  await expect(page.locator('[data-action="zone"][data-zone="Pissy"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-action="quartier-confirmer"]')).toBeEnabled();
  expect(await focusDansLaFeuille(page), 'the pick keeps her focus in the sheet').toBe(true);

  // Escape: the sheet goes, nothing is kept, focus returns to the field.
  await page.keyboard.press('Escape');
  await expect(feuille(page)).toHaveCount(0);
  await expect(page.locator('[data-role="zone-choisie"]')).toHaveCount(0);
  expect(await actif(page)).toBe('quartier-ouvrir');

  // The scrim: the same answer.
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Pissy"]').click();
  await page.mouse.click(180, 20);
  await expect(feuille(page)).toHaveCount(0);
  await expect(page.locator('[data-role="zone-choisie"]')).toHaveCount(0);

  // The phone's Back closes the sheet and leaves her on C3.
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Pissy"]').click();
  await page.goBack();
  await expect(feuille(page)).toHaveCount(0);
  await expect(page.locator('[data-screen="C3"]')).toBeVisible();
  await expect(page.locator('[data-role="zone-choisie"]')).toHaveCount(0);

  // « Annuler »: the same.
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(feuille(page)).toHaveCount(0);

  // « Confirmer ce quartier »: her pick folds into one row, focus on « Changer ».
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Pissy"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await expect(feuille(page)).toHaveCount(0);
  await expect(page.locator('[data-role="zone-choisie"]')).toContainText('Pissy');
  expect(await actif(page)).toBe('zone-changer');

  // The sheet's history step was taken back when it closed (Confirmer, and
  // Annuler above): the page's history is as it was before the sheet.
  await expect.poll(() => page.evaluate(() => (history.state as { feuilleC3?: string } | null)?.feuilleC3 ?? null)).toBeNull();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor();
});

test('R4-SUITE · the grey « Vérifier la livraison » still answers: it takes her to the first field missing and says what it needs, and the line goes once she gives it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-role="repere"]').fill('');
  await page.locator('[data-role="phone"]').fill('');
  const bouton = page.locator('[data-action="continuer-c3"]');
  const ligne = page.locator('[data-role="c3-manque"]');
  await expect(bouton).toHaveAttribute('aria-disabled', 'true');

  // nothing given: the quartier, first on the page
  await bouton.click({ force: true });
  await expect(ligne).toHaveText('Choisissez d’abord votre quartier.');
  await expect(ligne).toHaveAttribute('role', 'alert');
  await expect(page.locator('#cl-c3-quartier')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.locator('[data-action="zone"][data-zone="Pissy"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await expect(ligne).toHaveCount(0);

  // then the repère (or her note); typing it takes the line away at once
  await bouton.click({ force: true });
  await expect(ligne).toHaveText('Écrivez un repère, ou laissez une note vocale.');
  await expect(page.locator('#cl-c3-repere')).toBeFocused();
  await expect(page.locator('#cl-c3-repere')).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.type('Face au grand portail');
  await expect(ligne).toHaveCount(0);
  await expect(page.locator('#cl-c3-repere')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#cl-c3-repere'), 'her caret stayed in the field').toBeFocused();

  // then her number
  await bouton.click({ force: true });
  await expect(ligne).toHaveText('Écrivez votre numéro de 8 chiffres.');
  await expect(page.locator('#cl-c3-tel')).toBeFocused();
  await page.keyboard.type('70123456');
  await expect(ligne).toHaveCount(0);
  await expect(bouton).not.toHaveAttribute('aria-disabled', 'true');
  await bouton.click();
  await page.locator('[data-screen="C4"]').waitFor();
});

test('B31 · the voice sheet: nothing to keep before a take; « Garder » keeps it on the page; a new take cancelled keeps the old one', async ({ page }) => {
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-screen="C3"]').waitFor();

  await page.locator('[data-action="voix-ouvrir"]').click();
  await expect(page.getByRole('dialog', { name: 'Expliquer avec votre voix' })).toBeVisible();
  expect(await actif(page)).toBe('cl-feuille-titre');
  await expect(page.locator('[data-action="voix-garder"]')).toBeDisabled();

  await page.locator('[data-action="voix-demarrer"]').click();
  await expect(page.locator('[data-role="voice-recording"]')).toBeVisible();
  await page.waitForTimeout(1_200);
  await page.locator('[data-action="voix-arreter"]').click();
  await expect(page.locator('[data-role="voice-recorded"]')).toBeVisible();
  await expect(page.locator('[data-action="voix-garder"]')).toBeEnabled();
  await page.locator('[data-action="voix-garder"]').click();

  // Kept: the page says so, with its length, and offers « Changer ».
  await expect(feuille(page)).toHaveCount(0);
  const gardee = page.locator('[data-role="voice-gardee"]');
  await expect(gardee).toContainText('Note vocale privée');
  await expect(gardee).toContainText('Elle partira avec votre commande.');
  expect(await actif(page)).toBe('voix-ouvrir');
  const duree = (await gardee.innerText()).match(/\d+:\d\d/)?.[0];
  expect(duree, 'the kept note shows its length').toBeTruthy();

  // A new take, then the phone's Back: the sheet goes, the first note stands.
  await page.locator('[data-action="voix-ouvrir"]').click();
  await page.locator('[data-action="voix-refaire"]').click();
  await expect(page.locator('[data-role="voice-recording"]')).toBeVisible();
  await page.waitForTimeout(600);
  await page.locator('[data-action="voix-arreter"]').click();
  await expect(page.locator('[data-role="voice-recorded"]')).toBeVisible();
  await page.goBack();
  await expect(feuille(page)).toHaveCount(0);
  await expect(page.locator('[data-screen="C3"]')).toBeVisible();
  await expect(gardee).toContainText(duree!);
  expect(await actif(page)).toBe('voix-ouvrir');

  // A new take, then Escape: the first note stands, untouched.
  await page.locator('[data-action="voix-ouvrir"]').click();
  await page.locator('[data-action="voix-refaire"]').click();
  await expect(page.locator('[data-role="voice-recording"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(feuille(page)).toHaveCount(0);
  await expect(gardee).toContainText(duree!);

  // The voice alone, with her quartier and number, is enough to go on.
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await expect(page.locator('[data-action="continuer-c3"]')).toBeEnabled();
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor();
  // B34 — her repère reads as her note, never as a written line she did not write.
  await expect(page.locator('[data-role="recap-repere"]')).toContainText('Note vocale privée');
  await expect(page.locator('[data-role="recap-adresse"]')).not.toContainText('pharmacie');
});

test('B33 · a position the phone cannot give: a named fact, the written road open, and « Réessayer » asks again', async ({ page }) => {
  // The one native double, bound stated: getCurrentPosition answers
  // POSITION_UNAVAILABLE at once and counts the asks. No app code is stubbed,
  // and this walk claims nothing about the browser's own permission prompt.
  await page.addInitScript(() => {
    (window as unknown as { __demandes: number }).__demandes = 0;
    navigator.geolocation.getCurrentPosition = (_ok, err) => {
      (window as unknown as { __demandes: number }).__demandes += 1;
      err?.({ code: 2, message: 'unavailable', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
    };
  });
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-screen="C3"]').waitFor();

  await page.locator('[data-action="geo-demander"]').click();
  const refus = page.locator('[data-role="geo-refus"]');
  await expect(refus).toContainText('Position non disponible.');
  await expect(refus).toContainText('Vous pouvez indiquer votre quartier et un repère.');
  const reessayer = refus.getByRole('button', { name: 'Réessayer' });
  await expect(reessayer).toBeVisible();
  await reessayer.click();
  await expect(refus).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __demandes: number }).__demandes)).toBe(2);

  // The written road is open all along.
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor();
});

test('B34 · « Votre livraison » reads her answers back; « Modifier mon adresse » returns with them intact; « Vérifier le paiement » goes on', async ({ page }) => {
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-screen="C3"]').waitFor();
  // R4-SUITE — each step's title is the page's one main heading.
  const titre = async (texte: RegExp): Promise<void> => {
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texte);
  };
  await titre(/Où vous livrer/);
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Portail bleu après le maquis');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  // She taps the button at the BOTTOM of the page, as on a phone.
  await page.setViewportSize({ width: 360, height: 640 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator('[data-action="continuer-c3"]').click();

  const c4 = page.locator('[data-screen="C4"]');
  await c4.waitFor();
  // A new step opens at its top: the rail and the title are what she sees
  // first, never the middle of the page she left.
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(c4.locator('.cl-steptitle')).toHaveText(/Votre livraison/);
  await titre(/Votre livraison/);
  await expect(page.locator('[data-role="recap-quartier"]')).toContainText('Gounghin');
  await expect(page.locator('[data-role="recap-repere"]')).toContainText('Portail bleu après le maquis');
  await expect(page.locator('[data-role="recap-gps"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Modifier mon adresse' }).click();
  await page.locator('[data-screen="C3"]').waitFor();
  await expect(page.locator('[data-role="zone-choisie"]')).toContainText('Gounghin');
  await expect(page.locator('[data-role="repere"]')).toHaveValue('Portail bleu après le maquis');
  await expect(page.locator('[data-role="phone"]')).toHaveValue('70 12 34 56');

  await page.locator('[data-action="continuer-c3"]').click();
  await c4.waitFor();
  await expect(page.locator('[data-action="continuer-c4"]')).toHaveText(/Vérifier le paiement/);
  // (the harness's two time cards; the real road shows one server fee)
  await page.locator('[data-action="choix-livraison"][data-choix="tomorrow"]').click();
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await titre(/Comment/);
});

test('B30 · a position that lands while the quartier sheet stands waits under it: the sheet keeps answering, and the map opens once it is put away', async ({ page }) => {
  // The one native double, bound stated: getCurrentPosition hands its success
  // callback to the test, so the fix lands at a chosen moment. No app code is
  // stubbed; this walk claims nothing about the browser's own prompt.
  await page.addInitScript(() => {
    const w = window as unknown as { __geoPlusTard: ((p: unknown) => void) | null };
    w.__geoPlusTard = null;
    navigator.geolocation.getCurrentPosition = (ok) => { w.__geoPlusTard = ok as (p: unknown) => void; };
  });
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-role="geo-cours"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.evaluate(() => {
    const w = window as unknown as { __geoPlusTard: ((p: unknown) => void) | null };
    w.__geoPlusTard?.({ coords: { latitude: 12.3714, longitude: -1.5197, accuracy: 10 }, timestamp: 0 });
  });

  // The map waits: one list on screen, the sheet's own, and it answers.
  await expect(page.locator('[data-role="geo-carte"]')).toHaveCount(0);
  await expect(page.locator('[data-role="quartier-chips"]')).toHaveCount(1);
  await page.locator('[data-role="quartier-filtre"]').fill('pissy');
  const pissy = page.locator('[data-role="feuille"] [data-action="zone"][data-zone="Pissy"]');
  await expect(pissy).toBeVisible();
  expect(await page.locator('[data-role="feuille"] [data-action="zone"]').count()).toBeLessThan(10);
  await pissy.click();
  await expect(pissy).toHaveAttribute('aria-pressed', 'true');
  expect(await focusDansLaFeuille(page), 'the pick keeps her focus in the sheet').toBe(true);
  await page.locator('[data-action="quartier-confirmer"]').click();

  // Put away: the map she asked for now opens, her quartier kept.
  await expect(feuille(page)).toHaveCount(0);
  await expect(page.locator('[data-role="geo-carte"]')).toBeVisible();
});

test('R4 · the pack\'s 48 px thumb on the sheets\' controls, the kept note\'s « Changer » and « Réessayer »', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, err) => {
      err?.({ code: 2, message: 'unavailable', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
    };
  });
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-screen="C3"]').waitFor();
  // Read TWICE, as the listen control's walk does (cliente.spec): the rect is
  // the box her thumb meets on screen, under the module's ×1.15 zoom; the
  // offset box is the CSS box, which must clear 48 px on its own, so the
  // target does not lean on the zoom (a 44 px box renders 50.6 px).
  const hauteurs = (sel: string): Promise<Array<[number, number]>> =>
    page.locator(sel).evaluateAll((els) => els.map((el) => [el.getBoundingClientRect().height, (el as HTMLElement).offsetHeight] as [number, number]));
  const auMoins48 = async (sel: string): Promise<void> => {
    const h = await hauteurs(sel);
    expect(h.length, `${sel} present`).toBeGreaterThan(0);
    for (const [ecran, boite] of h) {
      expect(ecran, `${sel} on screen: ${ecran}`).toBeGreaterThanOrEqual(48);
      expect(boite, `${sel} CSS box: ${boite}`).toBeGreaterThanOrEqual(48);
    }
  };
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await auMoins48('[data-role="feuille"] .cl-chip');
  await auMoins48('[data-action="quartier-confirmer"]');
  await auMoins48('.cl-feuille-annuler');
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await auMoins48('[data-action="zone-changer"]');

  await page.locator('[data-action="voix-ouvrir"]').click();
  await auMoins48('[data-action="voix-demarrer"]');
  await page.locator('[data-action="voix-demarrer"]').click();
  // the microphone answers after a beat: measure the recording face, not the wait
  await page.locator('[data-role="voice-recording"]').waitFor();
  await auMoins48('[data-action="voix-arreter"]');
  await page.waitForTimeout(600);
  await page.locator('[data-action="voix-arreter"]').click();
  await page.locator('[data-role="voice-recorded"]').waitFor();
  await auMoins48('[data-action="voix-lire-note"]');
  await auMoins48('[data-action="voix-refaire"]');
  await auMoins48('[data-action="voix-garder"]');
  await page.locator('[data-action="voix-garder"]').click();
  await auMoins48('[data-role="voice-gardee"] [data-action="voix-ouvrir"]');

  await page.locator('[data-action="geo-demander"]').click();
  await auMoins48('[data-role="geo-refus"] [data-action="geo-demander"]');
});
