import { expect, test, type Page, type Route } from '@playwright/test';
import { rouvrirApresArret } from './onglet-arrete';
import { defauts, lettresDoublees } from './grand-texte';

/**
 * PAYER-TOUT-1 — THE WALKS (founder ruling 2026-09-22: « buyers able to buy
 * and pay bagged items at the same time », option 1 — one payment, one order
 * per article). The 2026-08-10 screen law on this repo's harness: the REAL
 * page in a real browser, only `fetch` scripted, no app code stubbed.
 *
 * The four questions, on the live DOM, at every step:
 *   · did the tree survive the tap;
 *   · is the primary action present, pressable and wired;
 *   · an act that fires by itself (the operator watch) leaves a way on;
 *   · can she reach the next screen — all the way to ONE article's own
 *     tracking, and back to it after she leaves.
 *
 * Its bound, stated like every walk's: it claims NOTHING about appearance.
 */

/* ═══════════════════════ the demo build (port 4173) ═══════════════════════ */

test('DEMO · boutique → « Payer les 2 articles ensemble » → one payment → each article its own order → its own tracking → still there after she leaves', async ({ page }) => {
  await page.goto('/?demo-vitrine=aicha-4821');
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  // One article kept: no pay-together button (its own page is the road).
  // PIN EVOLVED (REDESIGN-R4 B14): the pay button lives on her panier page,
  // opened from « Mon panier » under the header — no longer on a band.
  const boutons = page.locator('.vt-tile .vt-tile-pan');
  const monPanier = page.locator('[data-action="ouvrir-panier"]');
  const pagePanier = page.locator('[data-role="vitrine-couche"][data-couche="panier"]');
  await boutons.nth(0).click();
  await monPanier.click();
  await expect(pagePanier).toBeVisible();
  await expect(page.locator('[data-action="panier-payer"]')).toHaveCount(0);
  await expect(pagePanier.locator('.vt-primbtn')).toHaveText('Ouvrir l’article');
  await pagePanier.locator('.vt-couche-retour').click();
  await expect(pagePanier).toHaveCount(0);
  // Two kept ⇒ ONE button naming the count, and still no total on the page.
  await boutons.nth(1).click();
  await monPanier.click();
  const payer = page.locator('[data-action="panier-payer"]');
  await expect(payer).toHaveText('Payer les 2 articles ensemble');
  await expect(pagePanier).not.toContainText('Total');

  // THE NEXT STEP EXISTS: the panier's own first screen, on the signed road.
  await payer.click();
  await expect(page).toHaveURL(/\/s\/aicha-4821\?panier=/);
  // The preview server has no Pages fallback: open the link the way the
  // deploy's 404 page restores it (the bornes-vitrine walk's convention).
  const pids = new URL(page.url()).searchParams.get('panier') ?? '';
  expect(pids.split(',')).toHaveLength(2);
  await page.goto(`/?/s/aicha-4821&panier=${encodeURIComponent(pids)}`);
  await expect(page.locator('[data-screen="C1"][data-panier]')).toBeVisible();
  await expect(page.locator('[data-role="panier-article"]')).toHaveCount(2);

  // The address screen is the single road's own.
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();

  // The récap: each article's line.
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('[data-role="panier-recap"] .cl-panier-recap-ligne')).toHaveCount(2);
  // PIN EVOLVED (R4-SUITE): the demo service sends no delivery count, and the
  // récap no longer takes the number of articles for one (the money page's rule).
  await expect(page.locator('[data-role="livraison-unique"]')).toContainText('Livraison par Séra');
  await expect(page.locator('[data-role="livraison-unique"]')).not.toContainText('livraisons par Séra');
  await page.locator('[data-action="continuer-c4"]').click();

  // The payment: one button, one amount.
  await page.locator('[data-screen="C5"]').waitFor();
  // REDESIGN-R4 B37 — the bill names each article. The demo service sends no
  // delivery count, so the money page keeps the plain Séra line rather than
  // take the number of articles for one.
  await expect(page.locator('[data-role="panier-bill-ligne"]')).toHaveCount(2);
  await expect(page.locator('.cl-bill')).toContainText('Livraison Séra');
  await expect(page.locator('.cl-bill')).not.toContainText('livraisons par Séra');
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();

  // The operator watch fires by itself; the confirmation lists each order.
  await page.locator('[data-screen="C6"]').waitFor();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  // REDESIGN-R4 B41 — the panier's receipt says what is left at the door: nothing, in mode A.
  await expect(page.locator('[data-role="reste-livraison"]')).toHaveText('À payer à la livraison : 0\u202fFCFA');
  const suivre = page.locator('[data-action="suivre-article"]');
  await expect(suivre).toHaveCount(2);
  // Her read tokens never reach the page.
  expect(await page.content()).not.toContain('ref-demo-');

  // ONE article's own tracking.
  await suivre.first().click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();

  // SHE LEAVES AND COMES BACK — « Mes articles commandés ensemble » reopens them.
  await page.goto('/?demo-vitrine=aicha-4821');
  const bande = page.locator('[data-role="mes-articles"]');
  await expect(bande).toBeVisible();
  await expect(bande).toContainText('2');
  await bande.click();
  await expect(page.locator('[data-screen="MES-ARTICLES"]')).toBeVisible();
  await page.locator('[data-action="suivre-article"]').nth(1).click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
});

/* ═════════════════ the real-path build against a scripted service ═════════════════ */

// VITRINE-VRAIE-1 — the harness on the real ports (4176): the published-profile
// build (4175) no longer answers `?demo-signed=` / `?demo-vitrine=`.
const BASE = 'http://127.0.0.1:4176';
const ENTRY = `${BASE}/?demo-signed=aicha-4821&panier=p1,p2`;

interface Wire {
  quotes: Record<string, unknown>[];
  reserves: { url: string; body: Record<string, unknown> }[];
  prix: Record<string, unknown>[];
  groupes: Record<string, unknown>[];
  groupReads: string[];
  /** PANIER-PRIVE-1 — the Authorization every payment read carried (`null` = none). */
  groupAuths: (string | null)[];
  orderReads: string[];
  doorCharges: { url: string; body: Record<string, unknown> }[];
}

const FIG: Record<string, { produit: number; frais: number }> = {
  p1: { produit: 11_500, frais: 1_000 },
  p2: { produit: 20_500, frais: 1_000 },
  p4: { produit: 9_200, frais: 1_000 },
};

/**
 * SP6 — `tardif`: the provider confirmed the timed-out collection after all, and
 * the service refunds it. Once `arrive`, a payment under a NEW pay command is
 * refused `paiement_rembourse` before any charge (the orders' own guard); a pay
 * command already answered gets its first answer again (the group's replay
 * road), exactly as the service does.
 */
async function service(
  page: Page,
  o: {
    refuseReserveOf?: string; groupStates?: string[]; door?: boolean; groupCreateState?: string; tardif?: { arrive: boolean };
    /** ENVOIS-BORNES-1 — per payment / per payment read (the LAST repeating),
     *  how long its answer is held. One the browser gave up on is never delivered. */
    tenirPaiementMs?: number[]; tenirLectureMs?: number[];
    /** PORTE-NON-VERIFIEE-1 — this article's first door answer is cut on the way. */
    porteCoupee?: string;
  } = {},
): Promise<Wire> {
  const w: Wire = { quotes: [], reserves: [], prix: [], groupes: [], groupReads: [], groupAuths: [], orderReads: [], doorCharges: [] };
  const reponses = new Map<string, unknown>();
  const expiry = (): string => new Date(Date.now() + 15 * 60_000).toISOString();
  await page.route('**/checkout/**', async (route: Route) => {
    const req = route.request();
    const url = req.url();
    const json = (status: number, body: unknown): Promise<void> =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
    } catch {
      body = {};
    }
    const door = (id: string): boolean => id.endsWith('-B');
    if (/\/reserve$/.test(url)) {
      w.reserves.push({ url, body });
      if (o.refuseReserveOf !== undefined && url.includes(`q-${o.refuseReserveOf}-`)) return json(409, { error: 'already_reserved' });
      return json(200, { status: 'reserved', expiresAt: expiry() });
    }
    if (/\/checkout\/group\/price$/.test(url)) {
      w.prix.push(body);
      const ids = body['quoteIds'] as string[];
      const b = door(ids[0]!);
      const produit = ids.reduce((s, id) => s + FIG[id.split('-')[1]!]!.produit, 0);
      const frais = ids.reduce((s, id) => s + FIG[id.split('-')[1]!]!.frais, 0);
      return json(200, {
        paymentMode: b ? 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR' : 'FULL_PREPAY',
        articles: ids.length,
        amountPaidAtCheckout: b ? frais : produit + frais,
        amountDueAtDelivery: b ? produit : 0,
        deliveryTotal: frais,
        productTotal: produit,
      });
    }
    const vue = (state: string, ids: string[]) => {
      const b = door(ids[0]!);
      const articles = ids.map((id) => {
        const f = FIG[id.split('-')[1]!]!;
        return { orderId: `ord-${id}`, state, amountPaidAtCheckout: b ? f.frais : f.produit + f.frais, amountDueAtDelivery: b ? f.produit : 0, doorLeg: b ? 'due' : 'none' };
      });
      return {
        groupId: 'grp-e2e-1',
        state,
        paymentMode: b ? 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR' : 'FULL_PREPAY',
        amountPaidAtCheckout: articles.reduce((s, a) => s + a.amountPaidAtCheckout, 0),
        amountDueAtDelivery: articles.reduce((s, a) => s + a.amountDueAtDelivery, 0),
        deliveryTotal: 2_000,
        articles,
      };
    };
    if (/\/checkout\/group$/.test(url) && req.method() === 'POST') {
      w.groupes.push(body);
      const cmd = String(body['commandId']);
      if (o.tardif !== undefined && reponses.has(cmd)) return json(200, reponses.get(cmd));
      if (o.tardif?.arrive === true) return json(409, { error: 'paiement_rembourse' });
      const v = vue(o.groupCreateState ?? 'payment_pending', body['quoteIds'] as string[]);
      const reponse = { ...v, commandes: v.articles.map((a, i) => ({ orderId: a.orderId, buyerRef: `ref-secret-${i}` })) };
      reponses.set(cmd, reponse);
      const tenu = o.tenirPaiementMs?.[Math.min(w.groupes.length - 1, o.tenirPaiementMs.length - 1)];
      if (tenu) await new Promise((r) => setTimeout(r, tenu));
      return json(200, reponse).catch(() => undefined);
    }
    if (/\/checkout\/group\/[^/]+$/.test(url) && req.method() === 'GET') {
      // The service's rule (PANIER-PRIVE-1): the payment answers one of its own
      // orders' buyer tokens, and anything else gets the one nameless 404.
      const auth = req.headers()['authorization'] ?? null;
      w.groupAuths.push(auth);
      const jetons = ((w.groupes.at(-1)?.['quoteIds'] as string[] | undefined) ?? []).map((_, i) => `Bearer ref-secret-${i}`);
      if (auth === null || !jetons.includes(auth)) return json(404, { ok: false });
      w.groupReads.push(url);
      const script = o.groupStates ?? ['payment_pending', 'confirmed'];
      const state = script[Math.min(w.groupReads.length - 1, script.length - 1)]!;
      const ids = (w.groupes.at(-1)?.['quoteIds'] as string[] | undefined) ?? [];
      const tenu = o.tenirLectureMs?.[Math.min(w.groupReads.length - 1, o.tenirLectureMs.length - 1)];
      if (tenu) await new Promise((r) => setTimeout(r, tenu));
      return json(200, vue(state, ids)).catch(() => undefined);
    }
    if (/\/door-charge$/.test(url)) {
      w.doorCharges.push({ url, body });
      const id = decodeURIComponent(/\/order\/([^/]+)\/door-charge$/.exec(url)![1]!);
      return json(200, { orderId: id, state: 'confirmed', amountPaidAtCheckout: 1_000, amountDueAtDelivery: 11_500, doorLeg: 'due' });
    }
    if (/\/remise$/.test(url)) return json(404, { ok: false });
    const lecture = /\/checkout\/order\/([^/]+)$/.exec(url);
    if (lecture && req.method() === 'GET') {
      const id = decodeURIComponent(lecture[1]!);
      w.orderReads.push(id);
      const b = door(id);
      // The rider is at her door: every delivery mark stands.
      const t0 = new Date(Date.now() - 60_000).toISOString();
      return json(200, {
        orderId: id, state: 'confirmed', amountPaidAtCheckout: b ? 1_000 : 12_500, amountDueAtDelivery: b ? 11_500 : 0, doorLeg: b ? 'due' : 'none',
        acceptedAt: t0, readyAt: t0, departedAt: t0, arrivedAt: t0,
      });
    }
    // A quote: each article, each mode — its own id names both.
    w.quotes.push(body);
    const pid = String(body['pid']);
    const b = body['paymentMode'] === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
    if (b && o.door !== true) return json(422, { error: 'pay_at_door_not_eligible' });
    if (b && o.porteCoupee === pid && w.quotes.filter((q) => q['pid'] === pid && q['paymentMode'] === body['paymentMode']).length === 1) {
      return route.abort('connectionreset');
    }
    const f = FIG[pid]!;
    return json(200, {
      quoteId: `q-${pid}-${b ? 'B' : 'A'}`,
      paymentMode: body['paymentMode'],
      productSubtotal: f.produit,
      deliveryFee: f.frais,
      buyerTotal: f.produit + f.frais,
      amountPaidAtCheckout: b ? f.frais : f.produit + f.frais,
      amountDueAtDelivery: b ? f.produit : 0,
      expiry: expiry(),
    });
  });
  return w;
}

async function jusquauPaiement(page: Page, mode: 'A' | 'B' = 'A', entree = ENTRY): Promise<void> {
  await page.goto(entree);
  await page.locator('[data-screen="C1"][data-panier]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator(`[data-action="choix-paiement"][data-mode="${mode}"]`).click();
}

test('REAL · one payment: every article held under ONE holder, ONE group asked, no amount on any wire, and each order tracked on its own', async ({ page }) => {
  const w = await service(page);
  await jusquauPaiement(page);
  // The one amount on the button is the SERVICE's total.
  await expect(page.locator('[data-action="payer"]')).toContainText('34');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-screen="C6"]').waitFor();
  // Waiting first — never « confirmé » before the operator.
  await expect(page.locator('[data-etat="attente-operateur"]')).toBeVisible();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });

  // THE WIRE: both articles held, one holder; one group with both quotes.
  expect(w.reserves.map((r) => /quote\/([^/]+)\/reserve/.exec(r.url)![1]).sort()).toEqual(['q-p1-A', 'q-p2-A']);
  expect(new Set(w.reserves.map((r) => r.body['holderRef'])).size).toBe(1);
  expect(w.groupes).toHaveLength(1);
  expect((w.groupes[0]!['quoteIds'] as string[]).sort()).toEqual(['q-p1-A', 'q-p2-A']);
  expect(w.groupes[0]!['holderRef']).toBe(w.reserves[0]!.body['holderRef']);
  expect(Object.keys(w.groupes[0]!).sort()).toEqual(['commandId', 'contact', 'holderRef', 'quoteIds']);
  for (const b of [...w.prix, ...w.groupes, ...w.reserves.map((r) => r.body)]) {
    expect(JSON.stringify(b)).not.toMatch(/amount|total|fcfa|prix/i);
  }
  // Her read tokens stay in memory, never in the page.
  expect(await page.content()).not.toContain('ref-secret');
  // The status she read came through her own token, on every payment read.
  expect(w.groupReads.length).toBeGreaterThan(0);
  expect(w.groupAuths).toEqual(w.groupAuths.map(() => 'Bearer ref-secret-0'));

  // ONE article's own tracking reads ITS order.
  await page.locator('[data-action="suivre-article"][data-order="ord-q-p2-A"]').click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  await expect.poll(() => w.orderReads.includes('ord-q-p2-A')).toBe(true);
});

/**
 * REFERENCE-PANIER-1 — the number she reads out finds HER order. Paying
 * several articles at once gives the payment a number of its own, and the
 * page showed that one: six characters no order carries, so whoever helps
 * her found nothing with them. Each article says its own order's number —
 * while she waits, once it is confirmed, in its tracking and after she comes
 * back — and the payment's own number is shown nowhere.
 */
const REFERENCES = ['RDQP1A', 'RDQP2A'];
const REFERENCE_DU_PAIEMENT = 'RPE2E1';

test('REFERENCE-PANIER-1 · every article paid together says its own order’s number, the same from the wait to its tracking and after she comes back', async ({ page }) => {
  const etats = ['payment_pending'];
  await service(page, { groupStates: etats });
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();

  // SHE WAITS — each article by name, with its own order's number.
  await expect(page.locator('[data-etat="attente-operateur"]')).toBeVisible();
  await expect(page.locator('.cl-conf-ref')).toHaveCount(1);
  await expect(page.locator('.cl-conf-ref > div')).toHaveText(['Robe brodée bogolan · Réf. RDQP1A', 'Pagne wax 6 yards · Réf. RDQP2A']);
  await expect(page.locator('.cl-conf-ref-id')).toHaveText(REFERENCES);
  await expect(page.locator('[data-action="suivre-article"]'), 'tracking waits for the operator').toHaveCount(0);
  expect(await page.content()).not.toContain(REFERENCE_DU_PAIEMENT);

  // CONFIRMED — the same numbers, each on its article's line, and said once.
  etats[0] = 'confirmed';
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  const lignes = page.locator('[data-role="panier-commande"]');
  await expect(lignes.locator('.cl-panier-nom v')).toHaveText(['Robe brodée bogolan', 'Pagne wax 6 yards']);
  await expect(lignes.locator('.cl-cmd')).toHaveText(REFERENCES.map((r) => `Réf. ${r}`));
  await expect(page.locator('.cl-conf-ref')).toHaveCount(0);
  expect(await page.content()).not.toContain(REFERENCE_DU_PAIEMENT);

  // ITS TRACKING — opened from the line that says it, the same number.
  await lignes.nth(1).locator('[data-action="suivre-article"]').click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  await expect(page.locator('.cl-cmd')).toHaveText('Réf. RDQP2A');

  // SHE COMES BACK LATER — « Mes articles commandés ensemble » says them again.
  await page.goto(`${BASE}/?demo-signed=aicha-4821`);
  await page.locator('[data-role="mes-articles"]').click();
  await expect(page.locator('[data-screen="MES-ARTICLES"]')).toBeVisible();
  await expect(lignes.locator('.cl-cmd')).toHaveText(REFERENCES.map((r) => `Réf. ${r}`));
  expect(await page.content()).not.toContain(REFERENCE_DU_PAIEMENT);
});

test('REFERENCE-PANIER-1 · a payment that did not go through keeps each article’s own number', async ({ page }) => {
  await service(page, { groupCreateState: 'payment_failed', groupStates: ['payment_failed'] });
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('.cl-conf-ref-id')).toHaveText(REFERENCES);
  expect(await page.content()).not.toContain(REFERENCE_DU_PAIEMENT);
});

/**
 * PORTE-NON-VERIFIEE-1 — one article's door answer is lost: the whole panier
 * reads « could not be checked », and « Réessayer » asks every article again
 * on the same keys, so she pays the panier at her door on the prices she saw.
 */
test('PORTE-NON-VERIFIEE-1 · one article’s door answer is cut: « Réessayer » brings the door back for the whole panier, on the same prices', async ({ page }) => {
  const w = await service(page, { door: true, porteCoupee: 'p2' });
  await jusquauPaiement(page, 'A');
  expect((await page.locator('[data-screen="C5"]').innerText())).toContain('Nous n’avons pas pu vérifier ce choix.');
  await expect(page.locator('[data-action="choix-paiement"][data-mode="B"]')).toHaveCount(0);
  await page.locator('[data-action="verifier-choix-porte"]').click();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click({ timeout: 15_000 });
  const cles = w.quotes.map((q) => `${String(q['pid'])}:${String(q['paymentMode'])}:${String(q['requestKey'])}`).sort();
  expect(cles).toHaveLength(8);
  expect(new Set(cles).size, 'four asks, each made twice under its own key').toBe(4);
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => w.groupes.length, { timeout: 10_000 }).toBe(1);
  expect((w.groupes[0]!['quoteIds'] as string[]).sort()).toEqual(['q-p1-B', 'q-p2-B']);
});

/**
 * ENVOIS-BORNES-1 — the basket's payment and its reads END. A payment whose
 * answer never comes lands on « Vérifier ma commande », which sends the SAME
 * payment again; a payment read that never answers says the last read did
 * not arrive and the watch goes on. (Before: « Envoi sécurisé » or the
 * operator's wait stood for ever, with nothing to press.)
 */
test('ENVOIS-BORNES-1 · a basket payment whose answer never comes ends on « Vérifier ma commande », which sends the same payment again', async ({ page }) => {
  test.setTimeout(120_000);
  const w = await service(page, { tenirPaiementMs: [60_000, 0] });
  await jusquauPaiement(page);
  const t0 = Date.now();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => w.groupes.length, { timeout: 10_000 }).toBe(1);
  await page.locator('[data-action="verifier-commande"]').waitFor({ timeout: 25_000 });
  expect(Date.now() - t0, 'the payment was cut before its limit').toBeGreaterThanOrEqual(12_000);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 10_000 });
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  expect(w.groupes).toHaveLength(2);
  expect(w.groupes[1]!['commandId'], 'the resend is the SAME payment').toBe(w.groupes[0]!['commandId']);
});

test('ENVOIS-BORNES-1 · a basket payment read that never answers is said, and the watch goes on to her answer', async ({ page }) => {
  test.setTimeout(120_000);
  const w = await service(page, { tenirLectureMs: [60_000, 0], groupStates: ['payment_pending', 'confirmed'] });
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 10_000 });
  await expect.poll(() => w.groupReads.length, { timeout: 10_000 }).toBe(1);
  await expect(page.locator('[data-role="hors-portee"]')).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  expect(w.groupReads.length).toBeGreaterThanOrEqual(2);
});

/**
 * ENVOIS-BORNES-1 — a reload after her basket's payment left keeps « don't
 * pay twice ». The page comes back on « Vérifier ma commande », whose one
 * button sends THAT payment again (the same command, so the service answers
 * the payment it already has) — never a fresh « Payer » where the other mode
 * would be a second payment. (Before: the reload opened the basket afresh.)
 */
test('ENVOIS-BORNES-1 · a reload while her basket payment is on its way lands on « Vérifier ma commande », which sends that same payment', async ({ page }) => {
  test.setTimeout(120_000);
  const w = await service(page, { tenirPaiementMs: [8_000, 0] });
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => w.groupes.length, { timeout: 10_000 }).toBe(1);
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-action="payer"]'), 'a fresh Payer after a payment left').toHaveCount(0);
  await expect(page.locator('[data-action="choix-paiement"]')).toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  expect(w.groupes).toHaveLength(2);
  expect(w.groupes[1]!['commandId'], 'the resend is the SAME payment').toBe(w.groupes[0]!['commandId']);
  expect(w.groupes[1]!['quoteIds']).toEqual(w.groupes[0]!['quoteIds']);
});

test('ENVOIS-BORNES-1 · a reload on the operator\u2019s wait for her basket lands on « Vérifier ma commande », never on a fresh Payer', async ({ page }) => {
  test.setTimeout(120_000);
  const w = await service(page, { groupStates: ['payment_pending'] });
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 15_000 });
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-action="payer"]')).toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 15_000 });
  expect(w.groupes).toHaveLength(2);
  expect(w.groupes[1]!['commandId']).toBe(w.groupes[0]!['commandId']);
});

test('ENVOIS-BORNES-1 · a reload while her basket\u2019s RETRY is on its way lands on « Vérifier ma commande », which sends that same retry', async ({ page }) => {
  test.setTimeout(120_000);
  const w = await service(page, { groupCreateState: 'payment_failed', groupStates: ['payment_failed'], tenirPaiementMs: [0, 8_000, 0] });
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="reessayer-paiement"]').click();
  await expect.poll(() => w.groupes.length, { timeout: 10_000 }).toBe(2);
  expect(w.groupes[1]!['commandId'], 'CONTROL — a retry is a new attempt').not.toBe(w.groupes[0]!['commandId']);
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-action="payer"]'), 'a fresh Payer after a payment left').toHaveCount(0);
  await expect(page.locator('[data-action="choix-paiement"]')).toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await expect.poll(() => w.groupes.length, { timeout: 10_000 }).toBe(3);
  // The SAME payment (the articles of the mode she chose), at her latest
  // attempt: a retry's command is minted afresh after a reload by design
  // (quote-port.ts), and the service answers any command on a payment on its
  // way with that payment as it stands (proven on the real service in
  // panier-recharge-reelle.spec.ts) — what matters is that it is never her
  // FIRST, failed attempt replayed, and never the other mode.
  expect(w.groupes[2]!['quoteIds'], 'the resend pays the same articles in the same mode').toEqual(w.groupes[1]!['quoteIds']);
  expect(w.groupes[2]!['commandId'], 'her first, failed attempt replayed').not.toBe(w.groupes[0]!['commandId']);
});

test('ENVOIS-BORNES-1 · her basket’s RETRY whose answer never comes ends on « Vérifier ma commande », and a reload keeps it', async ({ page }) => {
  test.setTimeout(120_000);
  const w = await service(page, { groupCreateState: 'payment_failed', groupStates: ['payment_failed'], tenirPaiementMs: [0, 60_000, 0] });
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="reessayer-paiement"]').click();
  await expect.poll(() => w.groupes.length, { timeout: 10_000 }).toBe(2);
  // Her retry is cut by its limit: the card says so, and nothing is in motion on the page.
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 25_000 });
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-action="payer"]'), 'a fresh Payer after her retry was cut').toHaveCount(0);
  await expect(page.locator('[data-action="choix-paiement"]')).toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await expect.poll(() => w.groupes.length, { timeout: 10_000 }).toBe(3);
  expect(w.groupes[2]!['quoteIds']).toEqual(w.groupes[1]!['quoteIds']);
  expect(w.groupes[2]!['commandId'], 'her first, failed attempt replayed').not.toBe(w.groupes[0]!['commandId']);
});

test('REAL · one article gone at the hold: she is told WHICH one, nothing is paid, and the way out is her panier', async ({ page }) => {
  const w = await service(page, { refuseReserveOf: 'p2' });
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();
  const refus = page.locator('[data-screen="REFUS"]');
  await expect(refus).toBeVisible();
  await expect(refus).toContainText('Pagne wax 6 yards n’est plus disponible.');
  await expect(refus).toContainText('Rien n’a été payé.');
  await expect(refus.locator('[data-action="voir-boutique"]')).toBeVisible();
  expect(w.groupes).toHaveLength(0);
});

test('REAL · she takes the gone article off and pays the rest: her OWN holds are replayed, never a second hold against them (verifier MAJOR 1)', async ({ page }) => {
  const w = await service(page, { refuseReserveOf: 'p4' });
  await jusquauPaiement(page, 'A', `${BASE}/?demo-signed=aicha-4821&panier=p1,p2,p4`);
  await page.locator('[data-action="payer"]').click();
  const refus = page.locator('[data-screen="REFUS"]');
  await expect(refus).toContainText('Sandales cuir homme n’est plus disponible.');
  const premiers = w.reserves.filter((r) => !r.url.includes('q-p4-')).map((r) => ({ url: r.url, commandId: r.body['commandId'], holderRef: r.body['holderRef'] }));
  expect(premiers).toHaveLength(2);
  // The way out is pressable and leads to her boutique.
  await Promise.all([page.waitForURL(/\/v\/aicha-4821/), refus.locator('[data-action="voir-boutique"]').click()]);

  // Her boutique's button sends the panier without it — in the same tab.
  w.reserves.length = 0;
  await jusquauPaiement(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  const seconds = w.reserves.map((r) => ({ url: r.url, commandId: r.body['commandId'], holderRef: r.body['holderRef'] }));
  expect(seconds).toEqual(premiers);
  expect(w.groupes.at(-1)!['holderRef']).toBe(premiers[0]!.holderRef);
});

test('REAL · the tab that paid is left before the operator confirms: opening an article\'s tracking later takes it off her boutique\'s panier (verifier minor 1)', async ({ page }) => {
  const w = await service(page, { groupStates: ['payment_pending'] });
  await page.goto(`${BASE}/`);
  await page.evaluate(() => localStorage.setItem('shopplus.panier.v1', JSON.stringify({ 'aicha-4821': ['p1', 'p2', 'p5'] })));
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-etat="attente-operateur"]')).toBeVisible();
  const panier = () => page.evaluate(() => (JSON.parse(localStorage.getItem('shopplus.panier.v1') ?? '{}') as Record<string, string[]>)['aicha-4821']);
  expect(await panier()).toEqual(['p1', 'p2', 'p5']);

  // She leaves; later, « Mes articles commandés ensemble » → one article's own tracking.
  await page.goto(`${BASE}/?demo-signed=aicha-4821`);
  await page.locator('[data-role="mes-articles"]').click();
  await expect(page.locator('[data-screen="MES-ARTICLES"]')).toBeVisible();
  await page.locator('[data-action="suivre-article"][data-order="ord-q-p1-A"]').click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  await expect.poll(() => w.orderReads.includes('ord-q-p1-A')).toBe(true);
  // Its order reads paid: THAT article leaves her panier; the others stay.
  await expect.poll(panier).toEqual(['p2', 'p5']);
});

/**
 * SP6 — THE COLLECTION TIMED OUT, THEN THE PROVIDER CONFIRMED IT AFTER ALL.
 * She paid her two articles together and was told the payment did not go
 * through. The money had in fact been taken, and the service gives it back by
 * itself. Her boutique still offers the two articles together; her next
 * payment for them is answered calmly — the money is coming back, nothing more
 * is taken — and nothing is charged.
 */
test('REAL · SP6 · the collection timed out, then was confirmed late: paying the two articles again is answered calmly, and nothing is charged', async ({ page }) => {
  test.setTimeout(120_000);
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  const tardif = { arrive: false };
  const w = await service(page, { groupCreateState: 'payment_failed', groupStates: ['payment_failed'], tardif });
  await page.goto(`${BASE}/`);
  await page.evaluate(() => localStorage.setItem('shopplus.panier.v1', JSON.stringify({ 'aicha-4821': ['p1', 'p2'] })));

  // The collection timed out: « Le paiement n'a pas abouti ».
  await jusquauPaiement(page);
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 15_000 });
  expect(w.groupes).toHaveLength(1);
  const premier = w.groupes[0]!;

  // The provider confirms it took the money; the service refunds it by itself.
  tardif.arrive = true;

  // Her boutique still offers the two articles together, and the button is wired.
  await page.goto(`${BASE}/?demo-vitrine=aicha-4821`);
  await expect(page.locator('.vt-root[data-etat="ready"]')).toBeVisible();
  await page.locator('[data-action="ouvrir-panier"]').click();
  const ensemble = page.locator('[data-action="panier-payer"]');
  await expect(ensemble).toHaveText('Payer les 2 articles ensemble');
  await Promise.all([page.waitForURL(/\/s\/aicha-4821\?panier=/), ensemble.click()]);
  const pids = new URL(page.url()).searchParams.get('panier') ?? '';
  expect(pids.split(',').sort()).toEqual(['p1', 'p2']);
  // The signed road it opens, at this harness's address for it.
  await jusquauPaiement(page, 'A', `${BASE}/?demo-signed=aicha-4821&panier=${encodeURIComponent(pids)}`);
  await page.locator('[data-action="payer"]').click();
  // The same panier in the same tab sends the same pay command: the service answers it as it did.
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 15_000 });
  expect(w.groupes).toHaveLength(2);
  expect(w.groupes[1]!['commandId']).toBe(premier['commandId']);

  // She tries again: told her money is coming back, never charged again.
  await page.locator('[data-action="reessayer-paiement"]').click();
  const refus = page.locator('[data-screen="REFUS"]');
  await refus.waitFor({ timeout: 15_000 });
  expect(await refus.getAttribute('data-motif')).toBe('paiement_rembourse');
  const texte = (await refus.innerText()).replace(/\s+/g, ' ');
  expect(texte).toContain('Votre argent vous revient.');
  expect(texte).toContain('Le paiement n’a pas abouti, et votre argent revient sur le numéro qui a payé. Rien de plus ne sera pris pour cette commande.');
  expect(texte, 'money did move: never the no-money sentence').not.toContain('Rien n’a été payé');
  for (const action of ['payer', 'reessayer-paiement', 'panier-payer']) {
    await expect(page.locator(`[data-action="${action}"]`), action).toHaveCount(0);
  }
  await expect(refus.locator('[data-action="voir-boutique"]')).toBeVisible();
  expect(w.groupes).toHaveLength(3);
  const refusee = w.groupes[2]!;
  expect(refusee['commandId'], 'her retry is a new pay command').not.toBe(premier['commandId']);
  expect((refusee['quoteIds'] as string[]).sort()).toEqual((premier['quoteIds'] as string[]).sort());
  expect(refusee['holderRef']).toBe(premier['holderRef']);

  // Nothing more is asked of the service: no payment, no door charge.
  await page.waitForTimeout(1_000);
  expect(w.groupes, 'no payment after the refusal').toHaveLength(3);
  expect(w.doorCharges).toEqual([]);
  expect(erreurs).toEqual([]);
});

test('REAL · pay at the door: the one payment is the delivery fees; each article pays its product at ITS door, under the panier\'s holder', async ({ page }) => {
  const w = await service(page, { door: true });
  await jusquauPaiement(page, 'B');
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  expect((w.groupes[0]!['quoteIds'] as string[]).sort()).toEqual(['q-p1-B', 'q-p2-B']);
  const titulaire = w.groupes[0]!['holderRef'];

  await page.locator('[data-action="suivre-article"][data-order="ord-q-p1-B"]').click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  // « Je suis à la porte » is offered on a panier article's tracking…
  const porte = page.locator('[data-action="porte"]');
  await expect(porte).toBeVisible();
  await porte.click();
  await page.locator('[data-screen="C8"]').waitFor();
  await page.locator('[data-action="porte-bon"]').click();
  // …and the door charge goes out for THIS order, under the panier's holder.
  await expect.poll(() => w.doorCharges.length).toBe(1);
  expect(w.doorCharges[0]!.url).toContain('/checkout/order/ord-q-p1-B/door-charge');
  expect(w.doorCharges[0]!.body['holderRef']).toBe(titulaire);
});

/**
 * R4 sizes (pack R4-30) — the panier road at 200 % text. The demo steps are
 * walked in `texte-200-r4.spec.ts`; these screens exist only on the real road:
 * her articles listed, her kept quartier, Séra's one delivery card with its
 * proofs, the group bill and each article's tracking. Chrome's way (the page
 * laid out on 180 and 160 px) and the letters doubled on a 360 px phone.
 */
test('R4 sizes · the panier road at 200 % text: every screen of it fits', async ({ page }) => {
  test.setTimeout(150_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const vus: string[] = [];
  for (const [largeur, lettres] of [[180, false], [160, false], [360, true]] as const) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.setViewportSize({ width: largeur, height: 800 });
    const etats = ['payment_pending'];
    await service(page, { groupStates: etats });
    const voir = async (ecran: string): Promise<void> => {
      if (lettres) await lettresDoublees(page);
      // The product page's price figure under doubled letters is the one place left open (texte-200-r4).
      for (const d of await defauts(page, lettres ? ['.cl-pb-hero'] : [])) vus.push(`${ecran} ${lettres ? 'letters ×2 on 360' : `at ${largeur}`}: ${d}`);
    };
    await page.goto(ENTRY);
    await page.locator('[data-screen="C1"][data-panier]').waitFor();
    await voir('her articles');
    await page.locator('[data-action="commander"]').click();
    await page.locator('[data-screen="C3"]').waitFor();
    await page.locator('[data-action="quartier-ouvrir"]').click();
    await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
    await page.locator('[data-action="quartier-confirmer"]').click();
    await page.locator('[data-role="zone-choisie"]').waitFor();
    await voir('her kept quartier');
    await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
    await page.locator('[data-role="phone"]').fill('70 12 34 56');
    await page.locator('[data-action="continuer-c3"]').click();
    await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
    await voir('Séra’s delivery card');
    await page.locator('[data-action="continuer-c4"]').click();
    await page.locator('[data-screen="C5"]').waitFor();
    await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
    await voir('the group bill');
    await page.locator('[data-action="payer"]').click();
    await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 15_000 });
    await voir('the wait, with each article’s number');
    etats[0] = 'confirmed';
    await page.locator('[data-role="panier-suivi"]').waitFor({ timeout: 20_000 });
    await voir('each article’s tracking');
  }
  expect(vus).toEqual([]);
});

/**
 * RETOUR-ETAPES-1 — her basket's order has the same steps as one article's,
 * and the phone's Back takes them back one at a time, down to her basket.
 * (Before: Back left the page from any of them.)
 */
test('RETOUR-ETAPES-1 · in her basket too, the phone\u2019s Back takes her order back one step at a time, down to her basket', async ({ page }) => {
  const w = await service(page);
  await jusquauPaiement(page);
  const prix = w.prix.length + w.quotes.length;
  await page.goBack();
  await expect(page.locator('.cl-stage [data-screen="C4"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.cl-stage [data-screen="C3"]')).toBeVisible();
  await expect(page.locator('[data-role="repere"]')).toHaveValue('Face à la pharmacie du marché');
  await page.goBack();
  await expect(page.locator('.cl-stage [data-screen="C1"][data-panier]'), 'her basket').toBeVisible();
  expect(w.prix.length + w.quotes.length, 'going back asks no new price').toBe(prix);
});
