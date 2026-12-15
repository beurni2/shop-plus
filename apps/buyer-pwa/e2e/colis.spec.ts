import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * COLIS-FOURNISSEUR-1 — THE WALKS (founder rulings 2026-09-23, decisions a–d:
 * one package and one delivery fee per supplier; at the door she may give one
 * article back and keep the rest; ONE payment at the door for what she keeps).
 * The 2026-08-10 screen law on this repo's harness: the REAL page in a real
 * browser, only `fetch` scripted, no app code stubbed.
 *
 * THE SCRIPTED SERVICE speaks the storefront Worker's own bytes, certified by
 * `services/storefront-service/test/colis.e2e.test.ts`: a panier's quote asks
 * name the panier and the package's quotes carry its product ids and ONE fee
 * shared; the price names `livraisons`; the payment names its packages; the
 * package door `POST /checkout/group/{id}/porte` takes ids only and answers
 * each article it pays for as it stands plus the one amount the operator
 * asks for; an article the rider re-sealed for home reads, on its own order,
 * the refund that opened (`remboursement`, order-core BuyerOrderView).
 *
 * The four questions, on the live DOM: the tree survives each tap; the
 * primary action is present, pressable and wired; the act that fires by
 * itself (the door watch) leaves a way on; she reaches the next screen.
 * Its bound, stated like every walk's: it claims NOTHING about appearance.
 */

// VITRINE-VRAIE-1 — the harness on the real ports (4176): the published-profile
// build (4175) no longer answers `?demo-signed=` / `?demo-vitrine=`.
const BASE = 'http://127.0.0.1:4176';
const ENTRY = `${BASE}/?demo-signed=aicha-4821&panier=p1,p2`;

const FIG: Record<string, { produit: number }> = { p1: { produit: 11_500 }, p2: { produit: 20_500 } };
const D = 1_000;
const PART: Record<string, number> = { p1: 500, p2: 500 };

interface Wire {
  quotes: Record<string, unknown>[];
  groupes: Record<string, unknown>[];
  portes: { url: string; body: Record<string, unknown> }[];
  doorCharges: string[];
  remises: { url: string; auth: string | null }[];
  /** The articles the RIDER recorded as given back — each order's read then carries its refund. */
  rendus: Set<string>;
  /** The articles the supplier did not have: refunded before the package left (`motif: 'indisponible'`). */
  indisponibles: Set<string>;
  /** COLIS-2 — how many door payments the operator leaves unanswered (the service's `timeout`). */
  porteSansReponse: number;
  /** COLIS-2 — while true, the operator has not confirmed yet: door legs still read `due`. */
  confirmationRetenue: boolean;
  /** COLIS-2 — set: the service refuses her door payment by this name, nothing paid. */
  porteRefus?: string | undefined;
  /** REDESIGN-R4 B55 — the orders Séra recorded as handed over: their read carries `livree: true`. */
  livrees: Set<string>;
}

async function service(page: Page): Promise<Wire> {
  const w: Wire = { quotes: [], groupes: [], portes: [], doorCharges: [], remises: [], rendus: new Set(), indisponibles: new Set(), porteSansReponse: 0, confirmationRetenue: false, livrees: new Set() };
  const payees = new Set<string>();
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
    const pidDe = (id: string): string => id.split('-')[1]!;
    const door = (id: string): boolean => id.endsWith('-B');
    if (/\/reserve$/.test(url)) return json(200, { status: 'reserved', expiresAt: expiry() });
    if (/\/checkout\/group\/price$/.test(url)) {
      const ids = body['quoteIds'] as string[];
      const b = door(ids[0]!);
      const produit = ids.reduce((s, id) => s + FIG[pidDe(id)]!.produit, 0);
      return json(200, {
        paymentMode: b ? 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR' : 'FULL_PREPAY',
        articles: ids.length,
        livraisons: 1,
        amountPaidAtCheckout: b ? D : produit + D,
        amountDueAtDelivery: b ? produit : 0,
        deliveryTotal: D,
        productTotal: produit,
      });
    }
    const commande = (id: string, state: string) => {
      const b = door(id);
      const f = FIG[pidDe(id.replace(/^ord-/, ''))]!;
      const part = PART[pidDe(id.replace(/^ord-/, ''))]!;
      const t0 = new Date(Date.now() - 60_000).toISOString();
      return {
        orderId: id, state,
        amountPaidAtCheckout: b ? part : f.produit + part,
        amountDueAtDelivery: b ? f.produit : 0,
        doorLeg: !b ? 'none' : payees.has(id) && !w.confirmationRetenue ? 'paid' : 'due',
        acceptedAt: t0, readyAt: t0, departedAt: t0, arrivedAt: t0,
        ...(w.livrees.has(id) ? { livree: true } : {}),
        ...(w.rendus.has(id)
          ? { remboursement: { etat: 'en_cours', montant: part, motif: 'retour' } }
          : w.indisponibles.has(id)
            ? { remboursement: { etat: 'en_cours', montant: part, motif: 'indisponible' } }
            : {}),
      };
    };
    const vue = (state: string, ids: string[]) => {
      const articles = ids.map((id) => commande(`ord-${id}`, state));
      return {
        groupId: 'grp-e2e-colis', state,
        paymentMode: door(ids[0]!) ? 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR' : 'FULL_PREPAY',
        amountPaidAtCheckout: articles.reduce((s, a) => s + a.amountPaidAtCheckout, 0),
        amountDueAtDelivery: articles.reduce((s, a) => s + a.amountDueAtDelivery, 0),
        deliveryTotal: D,
        articles,
        colis: [{ packageId: 'colis-e2e-1', orderIds: ids.map((id) => `ord-${id}`) }],
      };
    };
    if (/\/checkout\/group\/[^/]+\/porte$/.test(url) && req.method() === 'POST') {
      w.portes.push({ url, body });
      // COLIS-2 — the operator did not answer: the service's own refusal.
      if (w.porteSansReponse > 0) {
        w.porteSansReponse -= 1;
        return json(422, { error: 'timeout' });
      }
      if (w.porteRefus !== undefined) return json(422, { error: w.porteRefus });
      // The service pays what she keeps: an article the rider took back leaves
      // the payment (its lost first try took nothing — storefront colis.e2e).
      const ids = (body['orderIds'] as string[]).filter((id) => !w.rendus.has(id) && !w.indisponibles.has(id));
      for (const id of ids) payees.add(id);
      return json(200, {
        articles: ids.map((id) => ({ ...commande(id, 'confirmed'), doorLeg: 'due' })),
        montant: ids.reduce((s, id) => s + FIG[pidDe(id.replace(/^ord-/, ''))]!.produit, 0),
      });
    }
    if (/\/checkout\/group$/.test(url) && req.method() === 'POST') {
      w.groupes.push(body);
      const v = vue('payment_pending', body['quoteIds'] as string[]);
      return json(200, { ...v, commandes: v.articles.map((a, i) => ({ orderId: a.orderId, buyerRef: `ref-secret-${i}` })) });
    }
    if (/\/checkout\/group\/[^/]+$/.test(url) && req.method() === 'GET') {
      const ids = (w.groupes.at(-1)?.['quoteIds'] as string[] | undefined) ?? [];
      // The service's rule (PANIER-PRIVE-1): only one of the payment's own buyer tokens opens it.
      if (!ids.some((_, i) => req.headers()['authorization'] === `Bearer ref-secret-${i}`)) return json(404, { ok: false });
      return json(200, vue('confirmed', ids));
    }
    if (/\/door-charge$/.test(url)) {
      w.doorCharges.push(url);
      return json(409, { error: 'porte_du_colis' });
    }
    if (/\/remise$/.test(url)) {
      // The remise door's real bytes: `{ok:true, code}` — the package's ONE code
      // for an article whose door leg is paid; the nameless 404 otherwise.
      w.remises.push({ url, auth: req.headers()['authorization'] ?? null });
      const id = decodeURIComponent(/\/order\/([^/]+)\/remise$/.exec(url)![1]!);
      return payees.has(id) ? json(200, { ok: true, code: '424242' }) : json(404, { ok: false });
    }
    const lecture = /\/checkout\/order\/([^/]+)$/.exec(url);
    if (lecture && req.method() === 'GET') return json(200, commande(decodeURIComponent(lecture[1]!), 'confirmed'));
    // A quote: each article, each mode, priced inside its package.
    w.quotes.push(body);
    const pid = String(body['pid']);
    const b = body['paymentMode'] === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
    const f = FIG[pid]!;
    const part = PART[pid]!;
    return json(200, {
      quoteId: `q-${pid}-${b ? 'B' : 'A'}`,
      paymentMode: body['paymentMode'],
      productSubtotal: f.produit,
      deliveryFee: part,
      buyerTotal: f.produit + part,
      amountPaidAtCheckout: b ? part : f.produit + part,
      amountDueAtDelivery: b ? f.produit : 0,
      expiry: expiry(),
      colis: ['p1', 'p2'],
    });
  });
  return w;
}

async function jusquauPaiement(page: Page, mode: 'A' | 'B'): Promise<void> {
  await page.goto(ENTRY);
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
}

test('REAL · one supplier, one package: « 1 livraison », every quote asks with her panier, and the order list shows them together', async ({ page }) => {
  const w = await service(page);
  await jusquauPaiement(page, 'A');
  // THE ONE DELIVERY, counted by the service — not one per article.
  await expect(page.locator('[data-role="livraison-unique"]')).toContainText('1 livraison par Séra');
  await expect(page.locator('[data-role="livraison-unique"]')).toContainText('1');
  for (const q of w.quotes) expect([...(q['panier'] as string[])].sort()).toEqual(['p1', 'p2']);
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  // REDESIGN-R4 B37 — the money page's bill keeps the service's count too.
  await expect(page.locator('.cl-bill')).toContainText('1 livraison par Séra');
  await expect(page.locator('[data-role="panier-bill-ligne"]')).toHaveCount(2);
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  // The two travel together, and each still has its own « Suivre ».
  const colis = page.locator('[data-role="panier-colis"]');
  await expect(colis).toContainText('Ces 2 articles arrivent ensemble, dans un seul colis.');
  await expect(colis.locator('[data-action="suivre-article"]')).toHaveCount(2);
  // No amount crossed the wire: no field names a sum, and no field carries a
  // number. The field names are read, never the whole body's text: her
  // request keys are random hex, and « fcfa » is a run of hex letters.
  for (const b of [...w.quotes, ...w.groupes]) {
    const { noms, feuilles } = deplier(b);
    expect(noms.filter((n) => /amount|total|fcfa|prix/i.test(n)), JSON.stringify(b)).toEqual([]);
    expect(feuilles.filter((f) => typeof f === 'number'), JSON.stringify(b)).toEqual([]);
  }
});

/** A request body's field names and its leaf values, at any depth. */
function deplier(v: unknown, noms: string[] = [], feuilles: unknown[] = []): { noms: string[]; feuilles: unknown[] } {
  if (Array.isArray(v)) for (const x of v) deplier(x, noms, feuilles);
  else if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      noms.push(k);
      deplier(x, noms, feuilles);
    }
  } else feuilles.push(v);
  return { noms, feuilles };
}

test('REAL · at the door she gives one article back TO THE RIDER: her screen shows his record, and she pays ONCE for the one she keeps; her code follows', async ({ page }) => {
  const w = await service(page);
  await jusquauPaiement(page, 'B');
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  const titulaire = w.groupes[0]!['holderRef'];

  // She follows the SECOND article, then says she is at the door.
  await page.locator('[data-action="suivre-article"][data-order="ord-q-p2-B"]').click();
  await expect(page.locator('[data-screen="C7"]')).toBeVisible();
  // REDESIGN-R4 B44 — a package is paid ONCE at its door, for what she keeps:
  // no single article's figure on her tracking (the service states the one
  // amount at the door).
  await expect(page.locator('[data-action="porte"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-role="derniere-lecture"]')).toBeVisible();
  await expect(page.locator('[data-role="reste-porte"]')).toHaveCount(0);
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();

  // « Dans ce colis »: both articles to pay, and no second record on her
  // phone — she tells the rider (verifier M3/M4).
  const articles = page.locator('[data-role="colis-porte"] [data-role="colis-article"]');
  await expect(articles).toHaveCount(2);
  await expect(articles.nth(0)).toContainText('À payer');
  await expect(articles.nth(1)).toContainText('À payer');
  await expect(page.locator('[data-action="garder-article"]')).toHaveCount(0);

  // The rider re-seals the second for home: her screen follows HIS record.
  w.rendus.add('ord-q-p2-B');
  await expect(articles.nth(1)).toContainText('Rendu au livreur', { timeout: 10_000 });
  await expect(articles.nth(0)).toContainText('À payer');
  // The operator confirms only once the walk has read the screen it shows her.
  w.confirmationRetenue = true;
  await page.locator('[data-action="porte-bon"]').click();

  // ONE door payment, for exactly the one she keeps, under the panier's holder — no amount on the wire.
  await expect.poll(() => w.portes.length).toBe(1);
  expect(w.portes[0]!.url).toContain('/checkout/group/grp-e2e-colis/porte');
  expect(w.portes[0]!.body['orderIds']).toEqual(['ord-q-p1-B']);
  expect(w.portes[0]!.body['packageId']).toBe('colis-e2e-1');
  expect(w.portes[0]!.body['holderRef']).toBe(titulaire);
  expect(Object.keys(w.portes[0]!.body).sort()).toEqual(['commandId', 'holderRef', 'orderIds', 'packageId']);
  // The single door is never asked for a package's article.
  expect(w.doorCharges).toHaveLength(0);
  // The operator screen names the SERVICE's one amount.
  await expect(page.locator('[data-etat="paiement-porte"]')).toContainText(/11\s?500/);
  w.confirmationRetenue = false;

  // The watch follows the article she KEEPS; once its door leg reads paid, her code shows.
  await expect(page.locator('[data-screen="C9"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-screen="C9"]')).toContainText('424');
  // …asked with the KEPT article's own read token (the second, given back, never).
  const lue = w.remises.find((r) => r.url.includes('/order/ord-q-p1-B/remise'));
  expect(lue?.auth).toBe('Bearer ref-secret-0');
  expect(await page.content()).not.toContain('ref-secret');

  // REDESIGN-R4 B55 — the rider hands over the one she kept: her thank-you
  // card names THAT article, never the one she opened and gave back.
  w.livrees.add('ord-q-p1-B');
  await expect(page.locator('[data-screen="C10"]')).toBeVisible({ timeout: 20_000 });
  const carte = page.locator('[data-role="commande-suivie"]');
  await expect(carte).toContainText('Robe brodée bogolan');
  await expect(carte).not.toContainText('Pagne wax');
  await expect(carte).not.toContainText('FCFA');
  await expect(page.locator('[data-action="suivi-terminer"]')).toBeVisible();
});

/** Her package at the door, followed from its first article: « Dans ce colis » on screen. */
async function aLaPorteDuColis(page: Page): Promise<void> {
  await jusquauPaiement(page, 'B');
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-action="suivre-article"][data-order="ord-q-p1-B"]').click();
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
}

test('REAL · an article the supplier did not have is « Plus disponible, pas dans le colis », never « Rendu au livreur », and she pays once for the one she keeps', async ({ page }) => {
  const w = await service(page);
  w.indisponibles.add('ord-q-p2-B');
  await aLaPorteDuColis(page);
  const articles = page.locator('[data-role="colis-porte"] [data-role="colis-article"]');
  await expect(articles).toHaveCount(2);
  await expect(articles.nth(1)).toContainText('Plus disponible, pas dans le colis', { timeout: 10_000 });
  await expect(articles.nth(1)).not.toContainText('Rendu au livreur');
  await expect(articles.nth(0)).toContainText('À payer');
  await expect(page.locator('[data-role="colis-aucun"]')).toHaveCount(0);
  await page.locator('[data-action="porte-bon"]').click();
  await expect.poll(() => w.portes.length).toBe(1);
  expect(w.portes[0]!.body['orderIds']).toEqual(['ord-q-p1-B']);
});

test('REAL · one given back to the rider, the other not available: « Il n’y a rien à payer. », never « Vous avez tout rendu », and « Un problème » stays her way', async ({ page }) => {
  const w = await service(page);
  w.indisponibles.add('ord-q-p2-B');
  await aLaPorteDuColis(page);
  w.rendus.add('ord-q-p1-B');
  const aucun = page.locator('[data-role="colis-aucun"]');
  await expect(aucun).toBeVisible({ timeout: 10_000 });
  await expect(aucun).toHaveText(/^Il n[’']y a rien à payer\.$/);
  await expect(page.locator('[data-action="porte-bon"]')).toBeDisabled();
  await expect(page.locator('[data-action="porte-probleme"]')).toBeEnabled();
  expect(w.portes).toHaveLength(0);
});

test('REAL · she gave everything back to the rider: nothing to pay here, and « Un problème » stays her way', async ({ page }) => {
  const w = await service(page);
  await jusquauPaiement(page, 'B');
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-action="suivre-article"][data-order="ord-q-p1-B"]').click();
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
  w.rendus.add('ord-q-p1-B');
  w.rendus.add('ord-q-p2-B');
  await expect(page.locator('[data-role="colis-aucun"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-action="porte-bon"]')).toBeDisabled();
  await expect(page.locator('[data-action="porte-probleme"]')).toBeEnabled();
  expect(w.portes).toHaveLength(0);
});

test('REAL · COLIS-2 — her door payment gets no answer, and she gives the sandals back before trying again: the retry is there, it asks ONCE more, and she is asked only for what she keeps', async ({ page }) => {
  // The door watch runs its whole schedule before offering the retry.
  test.setTimeout(120_000);
  const w = await service(page);
  await jusquauPaiement(page, 'B');
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-action="suivre-article"][data-order="ord-q-p1-B"]').click();
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
  const articles = page.locator('[data-role="colis-porte"] [data-role="colis-article"]');
  await expect(articles).toHaveCount(2);

  // She keeps both and pays — the operator does not answer. Silence is not a
  // refusal: she stays on the waiting screen, never « pas abouti », and once
  // the checks stop she is offered « Vérifier à nouveau » and « Réessayer ».
  w.porteSansReponse = 1;
  await page.locator('[data-action="porte-bon"]').click();
  await expect(page.locator('[data-action="verifier-porte"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-etat="paiement-porte"]')).toBeVisible();
  await expect(page.locator('[data-etat="porte-echec"]')).toHaveCount(0);
  expect(w.portes).toHaveLength(1);
  expect([...(w.portes[0]!.body['orderIds'] as string[])].sort()).toEqual(['ord-q-p1-B', 'ord-q-p2-B']);

  // The rider takes the sandals back; she tries again — the way on is there, and wired.
  w.rendus.add('ord-q-p2-B');
  w.confirmationRetenue = true;
  const encore = page.locator('[data-action="reessayer-porte"]');
  await expect(encore).toBeEnabled();
  await encore.click();
  await expect.poll(() => w.portes.length).toBe(2);
  // A new attempt of hers, never the first one's id replayed.
  expect(w.portes[1]!.body['commandId']).not.toBe(w.portes[0]!.body['commandId']);
  // Her phone asks again for the set it last showed her; it is the SERVICE
  // that leaves out what the rider took back (storefront colis.e2e).
  expect([...(w.portes[1]!.body['orderIds'] as string[])].sort()).toEqual(['ord-q-p1-B', 'ord-q-p2-B']);
  // The operator screen names the service's amount: the bazin alone (11 500), never both (32 000).
  await expect(page.locator('[data-etat="paiement-porte"]')).toContainText(/11\s?500/);
  await expect(page.locator('[data-etat="paiement-porte"]')).not.toContainText(/32\s?000/);
  w.confirmationRetenue = false;
  // …and she reaches her code for what she kept.
  await expect(page.locator('[data-screen="C9"]')).toBeVisible({ timeout: 20_000 });
});

test('REAL · COLIS-2 — her door payment is refused by name and her order still owes the door: only then « pas abouti », and the retry is a new attempt', async ({ page }) => {
  const w = await service(page);
  await jusquauPaiement(page, 'B');
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator('[data-action="choix-paiement"][data-mode="B"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('[data-role="panier-suivi"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-action="suivre-article"][data-order="ord-q-p1-B"]').click();
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();

  w.porteRefus = 'provider_amount_divergence';
  await page.locator('[data-action="porte-bon"]').click();
  await expect(page.locator('[data-etat="porte-echec"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-etat="porte-echec"]')).toContainText('Le paiement n’a pas abouti.');
  await expect(page.locator('[data-screen="C9"]')).toHaveCount(0);
  expect(w.portes).toHaveLength(1);

  w.porteRefus = undefined;
  const encore = page.locator('[data-action="reessayer-porte"]');
  await expect(encore).toBeEnabled();
  await encore.click();
  await expect.poll(() => w.portes.length).toBe(2);
  expect(w.portes[1]!.body['commandId']).not.toBe(w.portes[0]!.body['commandId']);
});
