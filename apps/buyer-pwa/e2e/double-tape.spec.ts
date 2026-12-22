import { expect, test, type Page } from '@playwright/test';

/**
 * DOUBLE-TAPE-1 — a second tap never acts on the next screen. Real touch taps,
 * at a phone size where each step of the order puts something under the finger
 * that just pressed « Commander » or « Continuer »: her voice note, a delivery
 * day, a way to pay.
 */
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

/** The gestures before this one are over (two taps apart are two gestures). */
const poser = (page: Page) => page.waitForTimeout(600);

/** Two taps of one gesture, exactly where the control stands. */
async function doubleTape(page: Page, action: string, ecart: number): Promise<{ x: number; y: number }> {
  const bouton = page.locator(`[data-action="${action}"]`).first();
  await bouton.scrollIntoViewIfNeeded();
  await poser(page);
  const b = (await bouton.boundingBox())!;
  const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(ecart);
  await page.touchscreen.tap(p.x, p.y);
  await poser(page);
  return p;
}

/** What stands under that point now: without it, a walk here would prove nothing. */
const sousLeDoigt = (page: Page, p: { x: number; y: number }) =>
  page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-action]')?.getAttribute('data-action') ?? null, p);

async function remplirC3(page: Page): Promise<void> {
  await page.goto('/?demo-cliente=C3');
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
}

test('« Commander » tapped twice opens the address step and nothing over it; her own tap there then opens her voice note', async ({ page }) => {
  await page.goto('/?demo-cliente=C1');
  const p = await doubleTape(page, 'commander', 150);
  await page.locator('[data-screen="C3"]').waitFor();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await sousLeDoigt(page, p)).toBe('voix-ouvrir');
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('« Continuer » tapped twice on her address chooses no delivery day for her; her own tap does', async ({ page }) => {
  await remplirC3(page);
  const p = await doubleTape(page, 'continuer-c3', 150);
  await page.locator('[data-screen="C4"]').waitFor();
  expect(await sousLeDoigt(page, p)).toBe('choix-livraison');
  const choisi = page.locator('.cl-opt-on[data-action="choix-livraison"]');
  await expect(choisi).toHaveCount(0);
  await page.touchscreen.tap(p.x, p.y);
  await expect(choisi).toHaveCount(1);
});

for (const ecart of [80, 250]) {
  test(`her last « Continuer » tapped twice (${ecart} ms) chooses no way to pay for her; her own tap does, and she can pay`, async ({ page }) => {
    await remplirC3(page);
    await page.locator('[data-action="continuer-c3"]').click();
    await page.locator('[data-screen="C4"]').waitFor();
    await poser(page);
    await page.locator('[data-action="choix-livraison"][data-choix="today"]').click();
    const p = await doubleTape(page, 'continuer-c4', ecart);
    await page.locator('[data-screen="C5"][data-etat="choix"]').waitFor();
    expect(await sousLeDoigt(page, p)).toBe('choix-paiement');
    const choisie = page.locator('[data-action="choix-paiement"][aria-checked="true"]');
    await expect(choisie).toHaveCount(0);
    await expect(page.locator('[data-action="payer"]')).toBeDisabled();
    await page.touchscreen.tap(p.x, p.y);
    await expect(choisie).toHaveCount(1);
    await expect(page.locator('[data-action="payer"]')).toBeEnabled();
  });
}

test('a mouse’s double-click on her last « Continuer » chooses nothing for her either', async ({ page }) => {
  await remplirC3(page);
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-action="choix-livraison"][data-choix="today"]').click();
  const bouton = page.locator('[data-action="continuer-c4"]');
  await bouton.scrollIntoViewIfNeeded();
  const b = (await bouton.boundingBox())!;
  const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await page.mouse.dblclick(p.x, p.y);
  await page.locator('[data-screen="C5"][data-etat="choix"]').waitFor();
  expect(await sousLeDoigt(page, p)).toBe('choix-paiement');
  await expect(page.locator('[data-action="choix-paiement"][aria-checked="true"]')).toHaveCount(0);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('[data-action="choix-paiement"][aria-checked="true"]')).toHaveCount(1);
});

/**
 * A face can change without its step changing: the map over the address step,
 * the problem list at her door. Each walk stands at a phone size where the new
 * face puts something that acts under the same finger.
 */
const lieuTrouve = (page: Page) =>
  page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (ok) =>
      ok({ coords: { latitude: 12.3714, longitude: -1.5197, accuracy: 12 }, timestamp: Date.now() } as unknown as GeolocationPosition);
  });

test('her position asked with two taps opens the map and chooses no quartier for her; her own tap does', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await lieuTrouve(page);
  await page.goto('/?demo-cliente=C3');
  const p = await doubleTape(page, 'geo-demander', 150);
  await page.locator('[data-role="geo-carte"]').waitFor();
  expect(await sousLeDoigt(page, p)).toBe('zone');
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator('[data-action="zone"]')).toHaveCount(0);
});

for (const [hauteur, dessous] of [[830, 'retour-c1'], [560, 'quartier-ouvrir']] as const) {
  test(`the map closed with two taps leaves her on her address step (${dessous} behind its ×)`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: hauteur });
    await lieuTrouve(page);
    await page.goto('/?demo-cliente=C3');
    await page.locator('[data-action="geo-demander"]').click();
    await page.locator('[data-role="geo-carte"]').waitFor();
    const p = await doubleTape(page, 'geo-carte-annuler', 150);
    await expect(page.locator('[data-role="geo-carte"]')).toHaveCount(0);
    await expect(page.locator('[data-screen="C3"]')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await sousLeDoigt(page, p)).toBe(dessous);
  });
}

test('at her door, « Un problème » tapped twice chooses no reason for her; her own tap does', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 560 });
  await page.goto('/?demo-cliente=C8');
  const p = await doubleTape(page, 'porte-probleme', 150);
  expect(await sousLeDoigt(page, p)).toBe('motif');
  await expect(page.locator('.cl-reason-on')).toHaveCount(0);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator('.cl-reason-on')).toHaveCount(1);
});

test('at her door, « Retour » from her reason tapped twice never says the product is good for her', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?demo-cliente=C8');
  await page.locator('[data-action="porte-probleme"]').click();
  await page.locator('[data-action="motif"]').first().click();
  const p = await doubleTape(page, 'retour-inspection', 150);
  expect(await sousLeDoigt(page, p)).toBe('porte-bon');
  await expect(page.locator('[data-screen="C8"] [data-etat="inspection"]')).toBeVisible();
});
