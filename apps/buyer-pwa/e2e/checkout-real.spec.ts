import { expect, test, type Page, type Route } from '@playwright/test';
import { rouvrirApresArret } from './onglet-arrete';
import { GEO_ZOOM, geoVersMonde, mondeVersGeo } from '../src/geo-carte';

/**
 * SP3.2b — THE REAL QUOTE PATH, IN A REAL BROWSER, AGAINST A SCRIPTED SERVICE.
 *
 * ═══ WHY THIS FILE EXISTS ═══
 *
 * Nothing in this repo executed `createCliente` on its real-service path. The
 * unit suite tests the pure modules (`quote-port`, `quote-model`, the renderers)
 * and `cliente.spec.ts` drives the DEMO port, which never refuses, never expires
 * oddly and always reserves. So the flow's own money branches — the stale-answer
 * guard, the timer clear on Retour, the rejection catch, and both halves of the
 * clock escape — had NO coverage at all: a fresh verifier deleted each of those
 * five lines in turn and every gate stayed green.
 *
 * This suite closes that. It runs against the port-4176 build made with
 * `VITE_STOREFRONT_BASE` (see `playwright.config.ts`), so `resolveQuotePort`
 * returns the REAL `httpQuotePort`; every `/checkout/**` request is intercepted
 * here and answered by a scripted service. Real bundle, real `fetch`, real
 * timers, real DOM.
 *
 * EACH TEST NAMES THE LINE IT PROTECTS. If you delete that line, the named test
 * below must go red — that is the whole point, and it is proven by mutation.
 *
 * The `?demo-signed=` entry resolves the STOREFRONT from the demo seed (no
 * network) while the QUOTE port stays real — exactly the seam we want to drive.
 */

// VITRINE-VRAIE-1 — the harness on the real ports (4176): the published-profile
// build (4175) no longer answers `?demo-signed=` / `?demo-vitrine=`.
const BASE = 'http://127.0.0.1:4176';
/** TUILES-PROXY — a real one-pixel PNG the scripted proxy answers with, so a
 *  tile the map asked for LOADS (and stays on screen) rather than erroring. */
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const ENTRY = `${BASE}/?demo-signed=aicha-4821`;

const FULL_QUOTE = {
  quoteId: 'quote-full-1',
  paymentMode: 'FULL_PREPAY',
  productSubtotal: 11_500,
  deliveryFee: 1_000,
  buyerTotal: 12_500,
  amountPaidAtCheckout: 12_500,
  amountDueAtDelivery: 0,
};
const DOOR_QUOTE = {
  ...FULL_QUOTE,
  quoteId: 'quote-door-1',
  paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR',
  amountPaidAtCheckout: 1_000,
  amountDueAtDelivery: 11_500,
};

interface Scripted {
  /** ms the FULL quote stays valid, from the moment it is issued. */
  ttlMs?: number;
  /** R4-18 — per price ask (1st, 2nd…, the LAST repeating): how long that ask's
   *  quotes stay valid, overriding `ttlMs`. Lets a stale first price be followed
   *  by a refreshed one that stays alive while she decides. */
  ttlParDevis?: number[];
  /** R4-18 — per price ask, the LAST repeating: the delivery fee the service
   *  quotes then (the first ask 1 000, as always, unless said). */
  fraisParDevis?: number[];
  /** R4-18 — per door ask, the LAST repeating: whether the door quote is
   *  answered (overrides `doorAvailable`). */
  porteParDevis?: boolean[];
  /** PORTE-NON-VERIFIEE-1 — per door ask, the LAST repeating: what comes of
   *  it when it is not a plain quote or a plain refusal. `tardive`: the quote,
   *  after 5 s · `coupee`: nothing answers · `illisible`: something that is no
   *  answer · `limite`: too many requests · `autrePrix`: a quote, on the price
   *  her seller asks since. Overrides the two above. */
  porteReponses?: Array<'devis' | 'refus' | 'tardive' | 'coupee' | 'illisible' | 'limite' | 'autrePrix'>;
  /** PORTE-NON-VERIFIEE-1 — per price ask, the LAST repeating: what comes of
   *  the full price when it is not a price. `coupe`: nothing answers (her
   *  network is gone) · `limite`: too many requests. */
  prixReponses?: Array<'devis' | 'coupe' | 'limite'>;
  /** AUDIT-4 A-03 — the product price the service quotes now (her page showed 11 500). */
  produitDevis?: number;
  /** answer the door ask with a real quote (default: refuse, production truth) */
  doorAvailable?: boolean;
  /** hold the door ask this long (a stall) */
  doorDelayMs?: number;
  /** hold the reserve this long */
  reserveDelayMs?: number;
  /** hold EVERY quote ask this long — lets a refresh be observed mid-flight */
  quoteDelayMs?: number;
  /* ── SP3.3c — the ORDER ─────────────────────────────────────────────── */
  /** what `POST /checkout/order` answers with. Default: the service's own
   *  truth — an order exists and a charge was initiated, nobody has paid. */
  orderCreateState?: string;
  /** the states `GET /checkout/order/{id}` returns, one per read; the LAST one
   *  repeats forever. Default: it never moves, which is production today. */
  orderStates?: string[];
  /** refuse `POST /checkout/order` by name, the way the service would. */
  orderRefusal?: string;
  /** hold `POST /checkout/order` this long — makes the « order in flight »
   *  window observable, which is when she can still press Retour. */
  orderDelayMs?: number;
  /** REPERE-AUDIO-REEL — what the create says became of her voice note. */
  noteVocale?: 'gardee' | 'perdue';
  /** SP4.2b — the door leg per read, the LAST repeating. `none` = mode A. */
  doorLegs?: string[];
  /**
   * SP4.2b — the door legs AFTER a door-charge has been posted, per read, the
   * LAST repeating. Without it, reads consumed by the C7 tracking watch would
   * walk `doorLegs` toward `paid` before any charge was ever asked for —
   * exactly the premature reveal the tests exist to forbid.
   */
  doorLegsApresCharge?: string[];
  /** refuse `POST …/door-charge` by name, the way the service would. */
  doorChargeRefusal?: string;
  /** PORTE-APRES-RECHARGE-1 — the amounts the ORDER carries (its own quote's
   *  split). Default: a prepaid order (12 500 now, 0 at the door). */
  montantsCommande?: { readonly paid: number; readonly due: number };
  /* ── VRAI-SUIVI — the delivery marks + the remise route ─────────────── */
  /** The marks per read, the LAST repeating — each entry is spread into the
   *  order body ({acceptedAt…arrivedAt, livree}). Default: none, forever. */
  marques?: Array<Record<string, unknown>>;
  /** COMMANDES-GARDEES-1 — the marks for ONE order id, overriding `marques` for it. */
  marquesPar?: Record<string, Array<Record<string, unknown>>>;
  /** The remise route's code. Answered ONLY once the last-served marks carry
   *  `arrivedAt` AND the Bearer matches the create's buyerRef — the service's
   *  own gate, scripted. Absent ⇒ the route always answers the uniform 404. */
  codeRemise?: string;
  /** ENVOIS-BORNES-1 — hold every remise answer this long. */
  remiseDelayMs?: number;
  /** ENVOIS-BORNES-1 — per hold / per order (the LAST repeating), how long
   *  its answer is held; overrides `reserveDelayMs` / `orderDelayMs`. A held
   *  answer the browser gave up on is simply never delivered. */
  reserveDelaysMs?: number[];
  orderDelaysMs?: number[];
  /** ENVOIS-BORNES-1 — the real service's own rule: a price asked again under
   *  the SAME request key is answered with the SAME quote (a reload re-asks
   *  her price under her reload-stable key), and refused `expired` once that
   *  quote has run out. Off by default: the older walks were written against
   *  a service that prices every ask afresh. */
  rejouerDevis?: boolean;
}

interface Wire {
  quotes: Array<Record<string, unknown>>;
  reserves: Array<{ url: string; body: Record<string, unknown> }>;
  /** SP3.3c — every `POST /checkout/order`, in order. */
  orders: Array<{ url: string; body: Record<string, unknown> }>;
  /** …and every `GET /checkout/order/{id}` her token opened. */
  orderReads: string[];
  /** Every order read that came WITHOUT her token — the service refused it. */
  orderReadsRefused: string[];
  /** SP4.2b — every `POST …/door-charge`. */
  doorCharges: Array<{ url: string; body: Record<string, unknown> }>;
  /** VRAI-SUIVI — every `GET …/remise`, with the Authorization it carried. */
  remises: Array<{ url: string; auth: string }>;
  /** The route names in the order the browser actually asked for them, so
   *  « the hold is taken BEFORE the order » is provable and not assumed. */
  sequence: string[];
}

/** The bearer ref the scripted create hands out — the remise route's own key. */
const BUYER_REF = 'ref-buyer-e2e-1';

/** Install the scripted checkout service and return the wire log. */
async function scriptService(page: Page, opts: Scripted = {}): Promise<Wire> {
  const wire: Wire = { quotes: [], reserves: [], orders: [], orderReads: [], orderReadsRefused: [], doorCharges: [], remises: [], sequence: [] };
  const ttl = opts.ttlMs ?? 15 * 60_000;
  let issued = 0;
  /** R4-18 — door asks so far, so `porteParDevis` walks per ask. */
  let doorAsked = 0;
  /** PORTE-NON-VERIFIEE-1 — full price asks so far, so `prixReponses` walks per ask. */
  let pleins = 0;
  /** R4-18 — what each re-priced full quote charges, so the order created on
   *  it answers with ITS amounts (only filled when `fraisParDevis` is set). */
  const payeParDevis = new Map<string, number>();
  /** How many times each order has been read back, so `orderStates` walks. */
  const reads = new Map<string, number>();
  /** VRAI-SUIVI — the marks entry the LAST order read served: the remise
   *  route's « does the arrival fact exist? » gate, scripted. */
  let marquesServies: Record<string, unknown> = {};
  /** SP4.2b — reads after a door-charge walk `doorLegsApresCharge` instead. */
  let chargeReads = -1;
  /** ENVOIS-BORNES-1 — each full quote by its request key (`rejouerDevis`). */
  const devisParCle = new Map<string, unknown>();
  await page.route('**/checkout/**', async (route: Route) => {
    const req = route.request();
    const json = (status: number, body: unknown): Promise<void> =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
    } catch {
      body = {};
    }
    if (/\/reserve$/.test(req.url())) {
      wire.reserves.push({ url: req.url(), body });
      wire.sequence.push('reserve');
      const tenu = opts.reserveDelaysMs?.[Math.min(wire.reserves.length - 1, opts.reserveDelaysMs.length - 1)] ?? opts.reserveDelayMs;
      if (tenu) await new Promise((r) => setTimeout(r, tenu));
      return json(200, { status: 'reserved', reservationId: 'res-1' }).catch(() => undefined);
    }
    /* ── SP3.3c — the ORDER routes, before the quote fall-through ───────── */
    if (/\/checkout\/order$/.test(req.url()) && req.method() === 'POST') {
      wire.orders.push({ url: req.url(), body });
      wire.sequence.push('order');
      const tenu = opts.orderDelaysMs?.[Math.min(wire.orders.length - 1, opts.orderDelaysMs.length - 1)] ?? opts.orderDelayMs;
      if (tenu) await new Promise((r) => setTimeout(r, tenu));
      if (opts.orderRefusal !== undefined) return json(422, { error: opts.orderRefusal });
      const orderId = `ord-${String(body['quoteId'])}`;
      reads.set(orderId, 0);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        orderId,
        // THE SERVICE'S OWN TRUTH: a created order is not a paid one.
        state: opts.orderCreateState ?? 'payment_pending',
        amountPaidAtCheckout: opts.montantsCommande?.paid ?? payeParDevis.get(String(body['quoteId'])) ?? 12_500,
        amountDueAtDelivery: opts.montantsCommande?.due ?? 0,
        doorLeg: opts.doorLegs?.[0] ?? 'none',
        // VRAI-SUIVI — the bearer ref rides the CREATE, and only the create.
        buyerRef: BUYER_REF,
        ...(opts.noteVocale !== undefined ? { noteVocale: opts.noteVocale } : {}),
      }) }).catch(() => undefined);
    }
    /* ── SP4.2b — she asks for the product leg to be collected ──────────── */
    if (/\/door-charge$/.test(req.url()) && req.method() === 'POST') {
      wire.doorCharges.push({ url: req.url(), body });
      wire.sequence.push('door-charge');
      if (opts.doorChargeRefusal !== undefined) return json(422, { error: opts.doorChargeRefusal });
      chargeReads = 0;
      // A CHARGE INITIATED IS NOT A PAYMENT — the service answers with the door
      // leg still `due`, and only the webhook moves it.
      return json(200, {
        orderId: /\/order\/([^/]+)\/door-charge$/.exec(req.url())![1],
        state: 'confirmed',
        amountPaidAtCheckout: 1_000,
        amountDueAtDelivery: 11_500,
        doorLeg: 'due',
      });
    }
    /* ── VRAI-SUIVI — the remise route: the code, arrival-gated + bearer ── */
    if (/\/order\/[^/]+\/remise$/.test(req.url()) && req.method() === 'GET') {
      const auth = req.headers()['authorization'] ?? '';
      wire.remises.push({ url: req.url(), auth });
      wire.sequence.push('remise');
      const arrived = marquesServies['arrivedAt'] !== undefined;
      if (opts.remiseDelayMs) await new Promise((r) => setTimeout(r, opts.remiseDelayMs));
      if (opts.codeRemise !== undefined && arrived && auth === `Bearer ${BUYER_REF}`) {
        return json(200, { ok: true, code: opts.codeRemise });
      }
      // The uniform, nameless 404 — wrong token, unknown order and not-yet-
      // arrived are indistinguishable ON PURPOSE.
      return json(404, { ok: false });
    }
    const byId = /\/checkout\/order\/([^/]+)$/.exec(req.url());
    if (byId && req.method() === 'GET') {
      const orderId = decodeURIComponent(byId[1]!);
      // The real Worker answers the order view only to its buyer's own token,
      // with the uniform nameless 404 otherwise — scripted the same.
      if ((req.headers()['authorization'] ?? '') !== `Bearer ${BUYER_REF}`) {
        wire.orderReadsRefused.push(orderId);
        return json(404, { ok: false });
      }
      wire.orderReads.push(orderId);
      wire.sequence.push('order-read');
      const seen = reads.get(orderId) ?? 0;
      reads.set(orderId, seen + 1);
      const script = opts.orderStates ?? ['payment_pending'];
      const state = script[Math.min(seen, script.length - 1)]!;
      // The door leg: before any charge, `doorLegs` walks per read; AFTER a
      // charge, `doorLegsApresCharge` walks per post-charge read — so reads
      // consumed by the tracking watch can never move the leg toward `paid`
      // on their own.
      let doorLeg: string;
      if (chargeReads >= 0 && opts.doorLegsApresCharge !== undefined) {
        doorLeg = opts.doorLegsApresCharge[Math.min(chargeReads, opts.doorLegsApresCharge.length - 1)]!;
        chargeReads += 1;
      } else {
        const doors = opts.doorLegs ?? ['none'];
        doorLeg = doors[Math.min(seen, doors.length - 1)]!;
      }
      const parCommande = opts.marquesPar?.[orderId] ?? opts.marques;
      const marques = parCommande === undefined ? {} : parCommande[Math.min(seen, parCommande.length - 1)]!;
      marquesServies = marques;
      return json(200, {
        orderId,
        state,
        amountPaidAtCheckout: opts.montantsCommande?.paid ?? 12_500,
        amountDueAtDelivery: opts.montantsCommande?.due ?? 0,
        doorLeg,
        ...marques,
      });
    }
    wire.quotes.push(body);
    wire.sequence.push('quote');
    if (opts.quoteDelayMs) await new Promise((r) => setTimeout(r, opts.quoteDelayMs));
    const isDoor = body['paymentMode'] === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
    const parDevis = <T>(liste: T[] | undefined, rang: number): T | undefined =>
      liste === undefined ? undefined : liste[Math.min(rang - 1, liste.length - 1)];
    if (isDoor) {
      doorAsked += 1;
      if (opts.doorDelayMs) await new Promise((r) => setTimeout(r, opts.doorDelayMs));
      const reponse = parDevis(opts.porteReponses, doorAsked);
      if (reponse === 'coupee') return route.abort('connectionreset');
      if (reponse === 'illisible') return route.fulfill({ status: 502, contentType: 'text/html', body: '<html>502</html>' });
      if (reponse === 'limite') return json(429, { error: 'too_many_requests' });
      if (reponse === 'refus') return json(422, { error: 'pay_at_door_not_eligible' });
      if (reponse === 'autrePrix') {
        return json(200, { ...DOOR_QUOTE, productSubtotal: 12_000, buyerTotal: 13_000, amountDueAtDelivery: 12_000, expiry: new Date(Date.now() + ttl).toISOString() });
      }
      if (reponse === 'tardive') await new Promise((r) => setTimeout(r, 5_000));
      if (reponse === 'tardive' || reponse === 'devis') {
        return json(200, { ...DOOR_QUOTE, expiry: new Date(Date.now() + ttl).toISOString() }).catch(() => undefined);
      }
      // PRODUCTION TRUTH: the service refuses every pay-at-door ask today.
      if ((parDevis(opts.porteParDevis, doorAsked) ?? opts.doorAvailable) !== true) return json(422, { error: 'pay_at_door_not_eligible' });
      const ttlPorte = parDevis(opts.ttlParDevis, doorAsked) ?? ttl;
      return json(200, { ...DOOR_QUOTE, expiry: new Date(Date.now() + ttlPorte).toISOString() });
    }
    pleins += 1;
    if (parDevis(opts.prixReponses, pleins) === 'coupe') return route.abort('connectionreset');
    if (parDevis(opts.prixReponses, pleins) === 'limite') return json(429, { error: 'too_many_requests' });
    const cle = String(body['requestKey'] ?? '');
    if (opts.rejouerDevis === true && devisParCle.has(cle)) {
      const rejoue = devisParCle.get(cle) as { expiry: string };
      // …and, like it, refuses that key by name once its quote has run out.
      if (Date.parse(rejoue.expiry) <= Date.now()) return json(422, { error: 'expired' });
      return json(200, rejoue);
    }
    issued += 1;
    const produit = opts.produitDevis ?? FULL_QUOTE.productSubtotal;
    const frais = parDevis(opts.fraisParDevis, issued) ?? FULL_QUOTE.deliveryFee;
    if (opts.fraisParDevis !== undefined) payeParDevis.set(`quote-full-${issued}`, produit + frais);
    const devis = {
      ...FULL_QUOTE,
      productSubtotal: produit,
      deliveryFee: frais,
      buyerTotal: produit + frais,
      amountPaidAtCheckout: produit + frais,
      quoteId: `quote-full-${issued}`,
      expiry: new Date(Date.now() + (parDevis(opts.ttlParDevis, issued) ?? ttl)).toISOString(),
    };
    devisParCle.set(cle, devis);
    return json(200, devis);
  });
  return wire;
}

/** C1 → C3 → (Continuer, which is where the price is asked for). */
async function askForPrice(page: Page, zone = 'Gounghin'): Promise<void> {
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator(`[data-action="zone"][data-zone="${zone}"]`).click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  // BC-1b — her number for the dispatch contact; the CTA gates on it now.
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
}

/** …then on to C5 with a mode chosen. */
async function toPayer(page: Page, mode: 'A' | 'B' = 'A'): Promise<void> {
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
  await page.locator(`[data-action="choix-paiement"][data-mode="${mode}"]`).click();
}

const stage = (page: Page): Promise<string> => page.locator('main.cl-root').innerText();
const screenOf = (page: Page): Promise<string | null> =>
  page.locator('.cl-stage [data-screen]').getAttribute('data-screen');

/* ══════════════════════════════════════════════════════════════════════════ */

test('BLOCKER 3 · no way back while her payment is on its way, and its answer is kept (R4-SUITE)', async ({ page }) => {
  /**
   * PIN EVOLVED (R4-SUITE). This walk used to press the operator screen's
   * back arrow while her order was on the wire and prove the late answer was
   * dropped. That arrow was the double-order road: back, the other mode, and a
   * second « Payer » made a second order and a second payment request beside
   * the first, whose answer this phone then threw away. So now there is NO
   * way back until the service answers, and the answer lands where it should:
   * on the operator step, never on « confirmé » (only the webhook can say so).
   */
  const wire = await scriptService(page, { orderDelayMs: 1_500 });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  // PIN EVOLVED (R4-SUITE): « l’opérateur vous demande… » waits for the
  // service's answer; until then the page says « envoi ».
  await page.locator('[data-etat="envoi"]').waitFor();
  await expect(page.locator('[data-etat="operateur"]'), 'the operator is not named before the service answers').toHaveCount(0);
  await expect(page.locator('[data-action="retour-c4"]'), 'no way back while her order is unanswered').toHaveCount(0);

  await page.locator('[data-screen="C6"]').waitFor({ timeout: 10_000 });
  const text = await stage(page);
  expect(text, 'no confirmation before the webhook').not.toContain('Commande confirmée');
  expect(wire.orders.length, 'one order asked').toBe(1);
});

test('BLOCKER 3b · no way back while her hold is being taken either (R4-SUITE)', async ({ page }) => {
  // PIN EVOLVED (R4-SUITE): the reserve's in-flight window has no back
  // arrow now; when it answers, she goes on to her one order.
  const wire = await scriptService(page, { reserveDelayMs: 900 });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="envoi"]').waitFor();
  await expect(page.locator('[data-action="retour-c4"]'), 'no way back while the hold is asked').toHaveCount(0);
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 10_000 });
  expect(wire.orders.length, 'the hold went on to her one order').toBe(1);
  expect(await stage(page)).not.toContain('Commande confirmée');
});

test('BLOCKER 4 · flow.ts demanderLePrix catch — a rejecting quote source gives an honest card, never a frozen skeleton', async ({ page }) => {
  await scriptService(page);
  // A hostile-but-real environment: some privacy webviews expose `crypto` as a
  // throwing getter. `requestKeyFor` then throws OUT of the quote source.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'crypto', {
      configurable: true,
      get() {
        throw new Error('crypto is blocked on this origin');
      },
    });
  });
  await askForPrice(page);
  await page.locator('[data-screen="REFUS"]').waitFor({ timeout: 15_000 });
  expect(await screenOf(page)).toBe('REFUS');
  // the skeleton must be GONE — the frozen-forever screen is the defect
  await expect(page.locator('[data-screen="squelette"]')).toHaveCount(0);
  const text = await stage(page);
  expect(text).toContain('Nous ne pouvons pas afficher le prix.');
  expect(text).toContain('Rien n’a été payé.');
  // and she has a way forward
  expect(await page.locator('[data-screen="REFUS"] .cl-cta, [data-action="retour-c3"]').count()).toBeGreaterThan(0);
});

test('BLOCKER 5 · flow.ts horlogeDouteuse — a phone one hour fast still reaches the reserve', async ({ page }) => {
  const wire = await scriptService(page);
  await page.addInitScript(() => {
    const real = Date.now;
    Date.now = () => real() + 3_600_000; // one hour fast: very ordinary
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  // the service is the authority on expiry, so the request must actually go out
  await expect.poll(() => wire.reserves.length, { timeout: 10_000 }).toBeGreaterThan(0);
  expect(await stage(page)).not.toContain('Le prix doit être actualisé');
});

test('BLOCKER 5b · flow.ts prixRafraichi — ONE automatic refresh, then she is told the price expired', async ({ page }) => {
  // quotes that are fresh when issued and dead a second later
  const wire = await scriptService(page, { ttlMs: 700 });
  await askForPrice(page);
  await toPayer(page, 'A');

  await page.waitForTimeout(1_200); // the price is now stale on a CORRECT clock
  await page.locator('[data-action="payer"]').click();
  // first tap: refreshed automatically, and she is told
  await expect(page.locator('[data-screen="C5"]')).toBeVisible({ timeout: 10_000 });
  const quotesAfterFirst = wire.quotes.length;
  expect(quotesAfterFirst).toBeGreaterThan(2); // a second pair of asks went out

  await page.waitForTimeout(1_200); // …and the refreshed price is stale too
  await page.locator('[data-action="payer"]').click();
  // second tap: NO further silent refresh — she gets the honest card
  await page.locator('[data-screen="REFUS"]').waitFor({ timeout: 10_000 });
  expect(await page.locator('[data-screen="REFUS"]').getAttribute('data-motif')).toBe('expired');
  expect(await stage(page)).toContain('Le prix doit être actualisé.');
  expect(wire.quotes.length, 'it refreshed again instead of telling her').toBe(quotesAfterFirst);
});

test('ITEM 3 · the automatic refresh SAYS SO and keeps her payment mode', async ({ page }) => {
  await scriptService(page, { ttlMs: 700 });
  await askForPrice(page);
  await toPayer(page, 'A');
  const ctaBefore = await page.locator('[data-action="payer"]').innerText();
  expect(ctaBefore).toContain('Payer');

  await page.waitForTimeout(1_200);
  await page.locator('[data-action="payer"]').click();

  // The RESULT toast, named by a phrase ONLY it carries. It used to be matched
  // by a regex the in-flight toast also satisfied, which left the in-flight
  // message covered by nothing (verifier, round 6). The two are now asserted by
  // two tests against two disjoint sentences, so deleting EITHER goes red.
  // The CONTAINER, not `.cl-toast`: both toasts can be on screen at once and a
  // strict locator would then match two elements and throw — a flake.
  await expect(page.locator('.cl-toasts')).toContainText('Le montant n’a pas changé', { timeout: 10_000 });
  // …and she is back on the payment screen with her mode intact
  await expect(page.locator('[data-screen="C5"]')).toBeVisible();
  const ctaAfter = await page.locator('[data-action="payer"]').innerText();
  expect(ctaAfter, 'her chosen mode was discarded by the refresh').toContain('Payer');
  expect(ctaAfter).not.toContain('Choisissez pour continuer');
});

/**
 * R4-18 (the pack's must-pass « quote expires or selected mode becomes
 * ineligible ») — refresh with the exact current terms, and her consent
 * before payment. The refresh itself was proven above (ITEM 3, same total);
 * these two prove the harder half: when the NEW terms differ, nothing is held
 * and nothing is ordered on her first tap, she is shown the new terms, and the
 * payment that follows her second tap is made on the quote she was shown.
 */
// PIN EVOLVED (R4-SUITE): the new total was a 3-second toast and her mode stayed
// chosen, so one more tap on the same spot paid a price she may not have read.
// Now a line that stays names the old total beside the new one, and she
// chooses again before anything can be paid.
test('R4-18 · the price changed while she chose: a line that stays says the old and the new total, she chooses again, and nothing is held or ordered until she does', async ({ page }) => {
  // The first price dies a second after it is issued; the refreshed one is
  // 500 F dearer (the delivery fee moved) and stays alive.
  const wire = await scriptService(page, { ttlParDevis: [700, 15 * 60_000], fraisParDevis: [1_000, 1_500] });
  await askForPrice(page);
  await toPayer(page, 'A');
  const avant = await page.locator('[data-action="payer"]').innerText();
  expect(avant.replace(/\s/g, ''), 'the first price is the one she saw first').toContain('12500');

  await page.waitForTimeout(1_200);
  await page.locator('[data-action="payer"]').click();

  // She is told, in a line that stays, that the total moved — from what, to what.
  const ligne = page.locator('[data-screen="C5"] [data-role="total-change"]');
  await expect(ligne).toBeVisible({ timeout: 10_000 });
  await expect(ligne).toHaveAttribute('role', 'status');
  expect((await ligne.innerText()).replace(/\s/g, '')).toMatch(/13000FCFA.*12500FCFA/);
  await page.waitForTimeout(4_000);
  await expect(ligne, 'the line went away like a toast').toBeVisible();
  // No mode is chosen any more: the button pays nothing until she chooses again.
  await expect(page.locator('[data-action="choix-paiement"][aria-checked="true"]')).toHaveCount(0);
  await expect(page.locator('[data-action="payer"]')).toBeDisabled();
  await expect(page.locator('[data-action="payer"]')).toHaveText('Choisissez pour continuer');
  // …and NOTHING went out on her first tap: no hold, no order, on either price.
  expect(wire.reserves, 'a hold was taken on a price she had not seen').toEqual([]);
  expect(wire.orders, 'an order left on a price she had not seen').toEqual([]);

  // She chooses again, on the new total: the hold and the order are on the REFRESHED quote.
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  const apres = await page.locator('[data-action="payer"]').innerText();
  expect(apres.replace(/\s/g, ''), 'the button still shows the old amount').toContain('13000');
  await expect(ligne, 'the change stays said while she decides').toBeVisible();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(1);
  expect(wire.reserves.map((r) => r.url)).toEqual([expect.stringContaining('/checkout/quote/quote-full-2/reserve')]);
  expect(wire.orders[0]!.body['quoteId'], 'the order went out on the old price').toBe('quote-full-2');
});

test('R4-18 · paying at the door stopped being possible: she is told to choose again, and only her new choice is paid', async ({ page }) => {
  // The door is offered on the first ask and refused on the refresh.
  const wire = await scriptService(page, { ttlParDevis: [700, 15 * 60_000], porteParDevis: [true, false] });
  await askForPrice(page);
  await toPayer(page, 'B');
  await expect(page.locator('[data-action="payer"]')).toBeEnabled();

  await page.waitForTimeout(1_200);
  await page.locator('[data-action="payer"]').click();

  // Back on the payment screen with NO mode chosen: the door option is not offered
  // as a choice any more, and the button asks her to choose — it pays nothing.
  await expect(page.locator('[data-screen="C5"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-action="choix-paiement"][data-mode="B"]')).toHaveCount(0);
  await expect(page.locator('[data-action="payer"]')).toBeDisabled();
  await expect(page.locator('[data-action="payer"]')).toHaveText('Choisissez pour continuer');
  expect(wire.reserves, 'a hold was taken on a mode that is gone').toEqual([]);
  expect(wire.orders, 'an order left on a mode that is gone').toEqual([]);

  // She chooses again; only then is anything held and ordered — on the full-payment quote.
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(1);
  expect(wire.reserves.map((r) => r.url)).toEqual([expect.stringContaining('/checkout/quote/quote-full-2/reserve')]);
  expect(wire.orders[0]!.body['quoteId']).toBe('quote-full-2');
});

test('ITEM 3b · flow.ts in-flight toast — she is told WHY she is looking at a skeleton', async ({ page }) => {
  // A SLOW service, which is the only condition under which this message earns
  // its keep: on 2G she taps Payer, the price turns out to be stale, and she
  // would otherwise stare at a skeleton for seconds with no explanation. On a
  // fast service both toasts land together and the in-flight one is invisible —
  // which is exactly why it survived mutation until now.
  await scriptService(page, { ttlMs: 700, quoteDelayMs: 1_500 });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.waitForTimeout(1_200); // the price is now stale
  await page.locator('[data-action="payer"]').click();

  // WHILE THE REFRESH IS IN FLIGHT: the skeleton is up, and it is explained.
  await expect(page.locator('[data-screen="squelette"]')).toBeVisible({ timeout: 5_000 });
  await expect(page.locator('.cl-toasts')).toContainText('Nous demandons un nouveau prix', { timeout: 5_000 });
  // …and the RESULT sentence has not been said yet — these are two distinct
  // messages at two distinct moments, not one message asserted twice.
  expect(await page.locator('.cl-toasts').innerText()).not.toContain('Le montant n’a pas changé');

  // then the new price lands and the other sentence is said
  await expect(page.locator('[data-screen="C5"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.cl-toasts')).toContainText('Le montant n’a pas changé', { timeout: 10_000 });
});

test('NOTE 7 · a stalled door ask does not hold the bill', async ({ page }) => {
  await scriptService(page, { doorDelayMs: 20_000 });
  const t0 = Date.now();
  await askForPrice(page);
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  const elapsed = Date.now() - t0;
  expect(elapsed, `waited ${elapsed} ms for a stalled door ask`).toBeLessThan(12_000);
  const text = await stage(page);
  expect(text).toContain('Livraison par Séra');
  // the NNBSP comes from the escape, never a raw byte in source (money.ts law)
  expect(text).toContain(`1${'\u202f'}000${'\u202f'}FCFA`);
});

/* ── PORTE-NON-VERIFIEE-1 — « Pas disponible » is said only when the service said so ── */

/** …to her payment choice, nothing chosen yet. */
async function toChoix(page: Page): Promise<void> {
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-screen="C5"]').waitFor();
}
const PAS_VERIFIE = 'Nous n’avons pas pu vérifier ce choix.';

test('PORTE-NON-VERIFIEE-1 · the door answer comes late: she is told it could not be checked, « Réessayer » asks the SAME price again, and she pays at her door', async ({ page }) => {
  const wire = await scriptService(page, { rejouerDevis: true, porteReponses: ['tardive', 'tardive'] });
  await askForPrice(page);
  await toChoix(page);
  const texte = await stage(page);
  expect(texte, 'nobody said it is not available').not.toContain('Pas disponible');
  expect(texte).toContain(PAS_VERIFIE);
  await expect(page.locator('[data-action="choix-paiement"][data-mode="B"]')).toHaveCount(0);
  // Paying everything now is still hers, meanwhile.
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await expect(page.locator('[data-action="payer"]')).toBeEnabled();

  // She asks again. This time the door is what she waits for, so an answer as
  // slow as the first one still counts.
  await page.locator('[data-action="verifier-choix-porte"]').click();
  await expect(page.locator('[data-screen="squelette"]'), 'the wait says what is being checked').toContainText('Nous vérifions si vous pouvez payer le produit à la livraison');
  const porte = page.locator('[data-action="choix-paiement"][data-mode="B"]');
  await expect(porte).toBeVisible({ timeout: 15_000 });
  expect(await screenOf(page), 'back on her payment choice, not a step before').toBe('C5');
  await expect(porte, 'her place is the choice she asked about').toBeFocused();
  await expect(page.locator('[data-action="choix-paiement"][data-mode="A"]'), 'what she had chosen is kept').toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-role="total-change"]')).toHaveCount(0);
  expect(await stage(page)).not.toContain(PAS_VERIFIE);

  // Same keys for both asks: the price she was looking at, never a new one.
  const cles = wire.quotes.map((q) => `${String(q['paymentMode'])}:${String(q['requestKey'])}`);
  expect(cles).toHaveLength(4);
  expect(cles.slice(2).sort()).toEqual(cles.slice(0, 2).sort());

  await porte.click();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(1);
  expect(wire.reserves.map((r) => r.url)).toEqual([expect.stringContaining('/checkout/quote/quote-door-1/reserve')]);
  expect(wire.orders[0]!.body['quoteId']).toBe('quote-door-1');
});

for (const reponse of ['coupee', 'illisible', 'limite'] as const) {
  test(`PORTE-NON-VERIFIEE-1 · the door answer is « ${reponse} »: could not be checked, and « Réessayer » brings the choice`, async ({ page }) => {
    await scriptService(page, { rejouerDevis: true, porteReponses: [reponse, 'devis'] });
    await askForPrice(page);
    await toChoix(page);
    const texte = await stage(page);
    expect(texte).toContain(PAS_VERIFIE);
    expect(texte).not.toContain('Pas disponible');
    await page.locator('[data-action="verifier-choix-porte"]').click();
    await expect(page.locator('[data-action="choix-paiement"][data-mode="B"]')).toBeVisible({ timeout: 15_000 });
  });
}

const REPRISES: ReadonlyArray<readonly [string, Scripted]> = [
  ['her network is gone', { porteReponses: ['coupee'], prixReponses: ['devis', 'coupe'] }],
  ['the service has too many requests', { porteReponses: ['coupee'], prixReponses: ['devis', 'limite'] }],
  ['her seller changed her price since', { porteReponses: ['coupee', 'autrePrix'] }],
];
for (const [quoi, reponses] of REPRISES) {
  test(`PORTE-NON-VERIFIEE-1 · she asks again and ${quoi}: she keeps the price she had, and can still pay everything now`, async ({ page }) => {
    const wire = await scriptService(page, { rejouerDevis: true, ...reponses });
    await askForPrice(page);
    await toChoix(page);
    await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
    await page.locator('[data-action="verifier-choix-porte"]').click();
    await expect.poll(() => wire.quotes.length, { timeout: 10_000 }).toBe(4);
    await expect(page.locator('[data-screen="C5"]')).toBeVisible({ timeout: 15_000 });
    expect(await stage(page)).toContain(PAS_VERIFIE);
    await expect(page.locator('[data-action="verifier-choix-porte"]'), 'her place is the button she pressed').toBeFocused();
    await expect(page.locator('[data-action="payer"]')).toHaveText(`Payer 12${'\u202f'}500${'\u202f'}FCFA`);
    await page.locator('[data-action="payer"]').click();
    await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(1);
    expect(wire.orders[0]!.body['quoteId'], 'on the price she was shown').toBe('quote-full-1');
  });
}

test('PORTE-NON-VERIFIEE-1 · she asks again and the service now says no: « Pas disponible » is then the truth, and nothing is left to press', async ({ page }) => {
  await scriptService(page, { rejouerDevis: true, porteReponses: ['coupee', 'refus'] });
  await askForPrice(page);
  await toChoix(page);
  await page.locator('[data-action="verifier-choix-porte"]').click();
  await expect(page.locator('[data-role="pay-inel"]')).toContainText('Pas disponible pour cette commande.', { timeout: 15_000 });
  await expect(page.locator('[data-role="pay-inel"]')).toBeInViewport();
  await expect(page.locator('[data-action="verifier-choix-porte"]')).toHaveCount(0);
});

test('PORTE-NON-VERIFIEE-1 · after a payment that failed she checks the door again: her failed order still stands behind the page, so a price that runs out later is asked afresh, never held back', async ({ page }) => {
  await page.addInitScript(() => {
    const vrai = Date.now.bind(Date);
    Date.now = () => vrai() + ((window as unknown as { __avance?: number }).__avance ?? 0);
  });
  const wire = await scriptService(page, { rejouerDevis: true, porteReponses: ['coupee', 'devis'], orderStates: ['payment_failed'] });
  await askForPrice(page);
  await toChoix(page);
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-action="retour-echec"]').click({ timeout: 15_000 });
  await page.locator('[data-action="verifier-choix-porte"]').click();
  await expect(page.locator('[data-action="choix-paiement"][data-mode="B"]')).toBeVisible({ timeout: 15_000 });

  await page.evaluate(() => { (window as unknown as { __avance?: number }).__avance = 16 * 60_000; });
  await page.locator('[data-action="payer"]').click();
  await expect(page.locator('.cl-toasts')).toContainText('Le montant n’a pas changé', { timeout: 15_000 });
  await expect(page.locator('[data-screen="ENVOI-COUPE"]'), 'her order is known failed: nothing holds a new one back').toHaveCount(0);
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(2);
  expect(wire.orders.map((o) => o.body['quoteId'])).toEqual(['quote-full-1', 'quote-full-2']);
});

test('PORTE-NON-VERIFIEE-1 · she had the door checked, then records a voice note after a payment that failed: the wait speaks of her price, not of the door', async ({ page }) => {
  const wire = await scriptService(page, { rejouerDevis: true, porteReponses: ['coupee', 'devis'], orderStates: ['payment_failed'] });
  let tenir = false;
  await page.route('**/checkout/order/**', async (route: Route) => {
    if (tenir) await new Promise((r) => setTimeout(r, 2_000));
    return route.fallback();
  });
  await askForPrice(page);
  await toChoix(page);
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-action="retour-echec"]').click({ timeout: 15_000 });
  await page.locator('[data-action="verifier-choix-porte"]').click();
  await expect(page.locator('[data-action="choix-paiement"][data-mode="B"]')).toBeVisible({ timeout: 15_000 });

  await page.locator('[data-screen="C5"] [data-action="retour-c4"]').click();
  await page.locator('[data-screen="C4"] [data-action="retour-c3"]').first().click();
  await page.locator('[data-action="voix-ouvrir"]').click();
  await page.locator('[data-action="voix-demarrer"]').click();
  await page.locator('[data-action="voix-arreter"]').waitFor();
  await page.waitForTimeout(1_200);
  await page.locator('[data-action="voix-arreter"]').click();
  await page.locator('[data-role="voice-recorded"]').waitFor();
  await page.locator('[data-action="voix-garder"]').click();
  tenir = true; // her failed order is read before a new price is asked
  await page.locator('[data-action="continuer-c3"]').click();
  await expect(page.locator('[data-screen="squelette"]')).toHaveText('Nous calculons votre prix pour cette adresse…');
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  expect(wire.sequence.lastIndexOf('order-read'), 'her failed order was read before the new price was asked')
    .toBeLessThan(wire.sequence.lastIndexOf('quote'));
});

test('PORTE-NON-VERIFIEE-1 · CONTROL — the service says no at once: « Pas disponible », as before, with nothing to press', async ({ page }) => {
  await scriptService(page, { porteReponses: ['refus'] });
  await askForPrice(page);
  await toChoix(page);
  await expect(page.locator('[data-role="pay-inel"]')).toContainText('Pas disponible pour cette commande.');
  await expect(page.locator('[data-action="verifier-choix-porte"]')).toHaveCount(0);
});

test('PORTE-NON-VERIFIEE-1 · the phone’s Back while it is checked again is kept and walked: back on her delivery', async ({ page }) => {
  await scriptService(page, { rejouerDevis: true, porteReponses: ['coupee', 'tardive'] });
  await askForPrice(page);
  await toChoix(page);
  await page.locator('[data-action="verifier-choix-porte"]').click();
  await page.locator('[data-screen="squelette"]').waitFor();
  await page.evaluate(() => window.history.back());
  await expect(page.locator('[data-screen="C4"]')).toBeVisible({ timeout: 15_000 });
});

test('BLOCKER 2 · the hold follows the chosen mode — B reserves the DOOR quote', async ({ page }) => {
  const wire = await scriptService(page, { doorAvailable: true });
  await askForPrice(page);
  await toPayer(page, 'B');
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => wire.reserves.length, { timeout: 10_000 }).toBe(1);
  expect(wire.reserves[0]!.url).toContain('/checkout/quote/quote-door-1/reserve');
  expect(wire.reserves[0]!.url).not.toContain('quote-full');
});

test('SP3.3c · mode B ORDERS the door quote — the 1 000 vs 12 500 binding, in a real browser', async ({ page }) => {
  // The unit test proves `commander('B')` picks the door hold. This proves the
  // BROWSER does, on the real bundle: the pre-existing BLOCKER-2 test asserted
  // only the RESERVE url, so the highest-stakes binding in the slice had no
  // end-to-end assertion on the ORDER at all (verifier ITEM 8). An order on the
  // full quote after a « Payer à la livraison » CTA charges 12 500, not 1 000.
  const wire = await scriptService(page, { doorAvailable: true, orderStates: ['payment_pending'] });
  await askForPrice(page);
  await toPayer(page, 'B');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  expect(wire.reserves[0]!.url).toContain('quote-door-1');
  expect(wire.orders.length).toBe(1);
  expect(wire.orders[0]!.body['quoteId'], 'mode B ordered the FULL quote').toBe('quote-door-1');
  // …and under the DOOR hold's own holder ref, or the service refuses it.
  expect(wire.orders[0]!.body['holderRef']).toBe(wire.reserves[0]!.body['holderRef']);
});

test('BLOCKER 1 · a bill that does not reconcile is refused, and no figure reaches the screen', async ({ page }) => {
  await page.route('**/checkout/**', async (route: Route) => {
    const req = route.request();
    if (/\/reserve$/.test(req.url())) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'reserved' }) });
    }
    const body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
    if (body['paymentMode'] === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR') {
      return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'pay_at_door_not_eligible' }) });
    }
    // 11 500 + 1 000 is 12 500, and this server says 13 900
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ...FULL_QUOTE,
        buyerTotal: 13_900,
        amountPaidAtCheckout: 13_900,
        expiry: new Date(Date.now() + 900_000).toISOString(),
      }),
    });
  });
  await askForPrice(page);
  await page.locator('[data-screen="REFUS"]').waitFor({ timeout: 15_000 });
  expect(await page.locator('[data-screen="REFUS"]').getAttribute('data-motif')).toBe('amounts_disagree');
  const text = await stage(page);
  expect(text).not.toContain('FCFA');
  expect(text).not.toContain('chaque franc a sa place');
});

test('a NAMED server refusal reaches the buyer as its own true sentence', async ({ page }) => {
  await page.route('**/checkout/**', async (route: Route) =>
    route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'delivery_not_serviceable' }) }),
  );
  await askForPrice(page);
  await page.locator('[data-screen="REFUS"]').waitFor({ timeout: 15_000 });
  expect(await page.locator('[data-screen="REFUS"]').getAttribute('data-motif')).toBe('delivery_not_serviceable');
  expect(await stage(page)).toContain('Séra ne livre pas encore ici.');
});

/* ══════════════════════════════════════════════════════════════════════════ *
 *  SP3.3c — THE CONFIRMATION COMES FROM THE ORDER, NEVER FROM A CLOCK
 *
 *  These run against the REAL bundle and the REAL `httpQuotePort`. Each one
 *  names the line it protects: reinstate the 2 400 ms `setTimeout` that used to
 *  live in `flow.ts`'s `payer` handler and the FIRST test below must go red.
 * ══════════════════════════════════════════════════════════════════════════ */

test('SP3.3c · the server says `payment_pending` FOREVER — and the screen never says « confirmé »', async ({ page }) => {
  // PRODUCTION TRUTH, exactly: nothing posts the payment webhook, so a real
  // order stays `payment_pending`. This is the state a real buyer reaches today.
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();

  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });
  // …and it is STILL true well past the old timer's 1 200 + 2 400 ms.
  await page.waitForTimeout(5_000);

  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text, 'the screen confirmed a payment no operator confirmed').not.toContain('confirmé par l’opérateur');
  expect(text).not.toContain('Commande confirmée.');
  expect(text).toContain('Nous attendons l’opérateur.');
  // NO AMOUNT: there is no payment, so there is no figure.
  expect(text, 'the waiting screen printed an amount').not.toContain('FCFA');
  // …and the order was actually created, on the wire, after the hold.
  expect(wire.orders.length).toBe(1);
  expect(wire.sequence.indexOf('reserve')).toBeLessThan(wire.sequence.indexOf('order'));
  expect(wire.orderReads.length, 'the client never asked the server anything').toBeGreaterThan(0);
});

test('SP3.3c · the ORDER body is the allowlist — no amount crosses this wire (BC-1b: contact is its fourth key)', async ({ page }) => {
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  const body = wire.orders[0]!.body;
  // BC-1b evolved this pin exactly as its port-level twin: the fourth key is
  // the founder-approved dispatch contact — three bounded strings assembled
  // from what she typed on C3, still nowhere an amount could ride.
  expect(Object.keys(body).sort()).toEqual(['commandId', 'contact', 'holderRef', 'quoteId']);
  const contact = body['contact'] as Record<string, unknown>;
  expect(Object.keys(contact).sort()).toEqual(['phone', 'quartier', 'repere']);
  expect(contact['phone']).toBe('70 12 34 56'); // the journey's own C3 input, verbatim
  expect(contact['quartier']).toBe('Gounghin');
  for (const v of Object.values(contact)) expect(typeof v).toBe('string');
  for (const [k, v] of Object.entries(body)) {
    if (k !== 'contact') expect(typeof v, k).toBe('string');
  }
  // AS THE AMOUNTS WOULD ACTUALLY BE WRITTEN (verifier NOTE 13). The old form
  // was `/12500|11500|1000/` against a body carrying two raw uuids, where the
  // digits « 1000 » land inside 32 hex characters roughly once in a thousand
  // runs — a flake that would have been read as a real leak.
  for (const [k, v] of Object.entries(body)) {
    expect(String(v), `${k} carries an amount`).not.toMatch(/\b(?:12500|11500|1000)\b/);
  }
});

test('SP3.3c · the operator answers — and ONLY then does the screen confirm', async ({ page }) => {
  await scriptService(page, { orderStates: ['payment_pending', 'payment_pending', 'confirmed'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();

  // it waits first…
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });
  // …and confirms only after the server's own state moves (read 3, ~1.5+2.5+4 s).
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 20_000 });
  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text).toContain('Commande confirmée.');
  expect(text).toContain('confirmé par l’opérateur.');
});

test('R4 B39 · B41 · mode B on the real road: while she waits she is told not to pay twice, and the receipt states what her ORDER says is left at her door', async ({ page }) => {
  await scriptService(page, {
    doorAvailable: true,
    orderStates: ['payment_pending', 'payment_pending', 'confirmed'],
    montantsCommande: { paid: 1_000, due: 11_500 },
  });
  await askForPrice(page);
  await toPayer(page, 'B');
  await page.locator('[data-action="payer"]').click();

  const attente = page.locator('[data-etat="attente-operateur"]');
  await attente.waitFor({ timeout: 10_000 });
  await expect(attente).toContainText('Ne payez pas une deuxième fois.');
  await expect(page.getByRole('button', { name: 'Retour à la boutique' })).toHaveCount(0);

  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-role="reste-livraison"]')).toHaveText('À payer à la livraison : 11\u202f500\u202fFCFA');
  await expect(page.locator('[data-action="suivre"]')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Retour à la boutique' })).toBeEnabled();
});

/**
 * ═══ REDESIGN-R4 B43 · B44 · B46 — HER TRACKING, ON THE REAL ROAD ═══
 *
 * A pay-at-the-door order on its way: the title says where the parcel is, each
 * proven step carries the time the service recorded it, the page says when it
 * last heard the service, the door figure is the ORDER's own, and ONE action
 * leads. « Actualiser le suivi » takes exactly one read and never starts a
 * second watch; the rider's arrival moves the title and hands her « Vérifier
 * mon produit », which opens her door.
 */
test('R4 B43 · B44 · B46 · the real tracking: where the parcel is, when each fact was recorded, one read per tap, then her door', async ({ page }) => {
  test.setTimeout(120_000);
  const EN_ROUTE = { acceptedAt: MARQUES_ARRIVEE.acceptedAt, readyAt: MARQUES_ARRIVEE.readyAt, departedAt: MARQUES_ARRIVEE.departedAt };
  const wire = await scriptService(page, {
    doorAvailable: true,
    orderStates: ['confirmed'],
    doorLegs: ['due'],
    // the ORDER's figure, on purpose not the quote's 11 500: the tracking
    // must state the one the service recorded
    montantsCommande: { paid: 1_000, due: 11_350 },
    // read 0 is C6's; the tracking reads « en route » four times, then the arrival
    marques: [{}, EN_ROUTE, EN_ROUTE, EN_ROUTE, EN_ROUTE, MARQUES_ARRIVEE],
  });
  await askForPrice(page);
  await toPayer(page, 'B');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();

  const titre = page.locator('[data-role="titre-suivi"]');
  await expect(titre).toHaveText('Votre colis est en route', { timeout: 10_000 });
  // three proven steps, three recorded times — none for a step still ahead
  await expect(page.locator('[data-role="heure-etape"]')).toHaveCount(3);
  await expect(page.locator('[data-role="derniere-lecture"]')).toHaveText(/^Dernière actualisation : \d\d:\d\d$/);
  await expect(page.locator('[data-role="reste-porte"]')).toHaveText('À payer à la livraison : 11\u202f350\u202fFCFA');
  // ONE primary — « Actualiser le suivi » — and her code whispers under it
  await expect(page.locator('.cl-stage .cl-cta')).toHaveCount(1);
  await expect(page.locator('.cl-cta[data-action="verifier-suivi"]')).toHaveText('Actualiser le suivi');
  await expect(page.locator('.cl-c7-plus[data-action="voir-code"]')).toBeEnabled();
  await expect(page.locator('[data-action="porte"]')).toHaveCount(0);

  // her tap: ONE read, and no second watch behind it
  const lues = wire.orderReads.length;
  await page.locator('[data-action="verifier-suivi"]').click();
  await expect.poll(() => wire.orderReads.length, { timeout: 10_000 }).toBe(lues + 1);
  await page.waitForTimeout(6_000);
  expect(wire.orderReads.length, 'a second watch started beside the first').toBe(lues + 1);

  // the rider records his arrival — asked for again until the service says it
  await expect(async () => {
    await page.locator('[data-action="verifier-suivi"]').click();
    await expect(titre).toHaveText('Votre livreur est arrivé', { timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
  await expect(page.locator('[data-role="heure-etape"]')).toHaveCount(4);
  await expect(page.locator('.cl-stage .cl-cta')).toHaveCount(1);
  await expect(page.locator('.cl-cta[data-action="porte"]')).toHaveText('Vérifier mon produit');
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
});

test('R4-SUITE · the payment wait and the tracking are read again without being rebuilt: her place (focus) stays on the same control', async ({ page }) => {
  test.setTimeout(120_000);
  const EN_ROUTE = { acceptedAt: MARQUES_ARRIVEE.acceptedAt, readyAt: MARQUES_ARRIVEE.readyAt, departedAt: MARQUES_ARRIVEE.departedAt };
  const wire = await scriptService(page, {
    // five reads while the operator is silent, then confirmed; the tracking's reads say « en route »
    orderStates: ['payment_pending', 'payment_pending', 'payment_pending', 'payment_pending', 'confirmed'],
    marques: [{}, {}, {}, {}, {}, EN_ROUTE],
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  // the payment wait: the page itself holds her focus, and keeps it across reads
  const lues = wire.orderReads.length;
  await page.evaluate(() => {
    const scene = document.querySelector<HTMLElement>('.cl-stage')!;
    (scene as unknown as Record<string, unknown>)['__sienne'] = true;
    scene.focus();
  });
  await expect.poll(() => wire.orderReads.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(lues + 2);
  expect(await page.evaluate(() => (document.activeElement as unknown as Record<string, unknown> | null)?.['__sienne'] === true), 'the waiting page was rebuilt under her').toBe(true);

  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 40_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await expect(page.locator('[data-role="titre-suivi"]')).toHaveText('Votre colis est en route', { timeout: 10_000 });

  // the tracking: she is on « Garanties » with the keyboard; the watch reads twice
  const bouton = page.locator('[data-action="ouvrir-protections"]');
  await bouton.focus();
  await page.evaluate(() => {
    (document.activeElement as unknown as Record<string, unknown>)['__sienne'] = true;
  });
  const suivies = wire.orderReads.length;
  await expect.poll(() => wire.orderReads.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(suivies + 2);
  expect(await page.evaluate(() => (document.activeElement as unknown as Record<string, unknown> | null)?.['__sienne'] === true), 'the tracking was rebuilt under her').toBe(true);
  await expect(bouton).toBeFocused();
});

test('SP3.3c · `paid` WITHOUT `confirmed` is NOT a confirmation — it is a confirmation refused', async ({ page }) => {
  // The vault reaches `paid` and confirms in the same request, so a `paid` an
  // HTTP read can see is an order whose `confirmOrder` answered
  // `no_funded_checkout_leg`. It must never print the confirmation.
  await scriptService(page, { orderStates: ['paid'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(4_000);
  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text, '« paid » was read as « confirmé »').not.toContain('confirmé par l’opérateur');
  expect(text).toContain('Nous attendons l’opérateur.');
});

test('SP3.3c · `payment_failed` gets its own dignified screen, with the retry and no false comfort', async ({ page }) => {
  await scriptService(page, { orderStates: ['payment_failed'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();

  await page.locator('[data-etat="echec"]').waitFor({ timeout: 10_000 });
  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text).toContain('Le paiement n’a pas abouti.');
  expect(text).toContain('Rien n’a été confirmé.');
  // It must NOT promise that nothing was debited — the amount-divergence fault
  // reaches this state with the money possibly already collected.
  expect(text).not.toContain('prélev');
  expect(text).not.toContain('rembours');
  expect(text, 'a failed payment printed an amount').not.toContain('FCFA');
  await expect(page.locator('[data-action="reessayer-paiement"]')).toBeVisible();
  await expect(page.locator('[data-action="suivre"]')).toHaveCount(0);
});

test('SP3.3c · the retry sends a NEW command id — or nothing would actually be retried', async ({ page }) => {
  const wire = await scriptService(page, { orderStates: ['payment_failed'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 10_000 });

  await page.locator('[data-action="reessayer-paiement"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(2);
  // …and the retry button is gone the moment she taps it. A control that stays
  // under her thumb while nothing on screen changes is a control she taps again.
  await expect(page.locator('[data-action="reessayer-paiement"]')).toHaveCount(0);

  const [first, second] = wire.orders;
  expect(second!.body['quoteId'], 'the retry ordered a different quote').toBe(first!.body['quoteId']);
  expect(second!.body['commandId'], 'the retry replayed the first command — nothing was retried')
    .not.toBe(first!.body['commandId']);
});

test('SP3.3c · the retry tap is ANSWERED IMMEDIATELY — no dead tap on a money screen', async ({ page }) => {
  // The order is held open, so this measures what she sees WHILE the retry is
  // in flight — which on a Ouaga 2G link is seconds, not milliseconds.
  await scriptService(page, { orderStates: ['payment_failed'], orderDelayMs: 2_500 });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 15_000 });

  await page.locator('[data-action="reessayer-paiement"]').click();
  // The failed screen is gone AT ONCE and she is on the in-flight screen —
  // before the second order has answered, which is the whole point.
  // PIN EVOLVED (R4-SUITE): that screen says « envoi » until the service answers.
  await expect(page.locator('[data-etat="envoi"]')).toBeVisible({ timeout: 1_000 });
  await expect(page.locator('[data-etat="echec"]')).toHaveCount(0);
});

test('SP3.3c · the automatic checks STOP, and only then is a manual one offered', async ({ page }) => {
  // THE SCHEDULE IS 35 SECONDS OF REAL WAITING and it is not shortened for the
  // test: the thing being proved is that the loop TERMINATES on the numbers
  // that ship, and a test that ran against a shrunken schedule would prove it
  // about a schedule no buyer has. 35 s of CI is the price of that.
  test.setTimeout(120_000);
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  // while the schedule runs, no button — asking again would duplicate a request
  // already on its way.
  await expect(page.locator('[data-action="verifier-paiement"]')).toHaveCount(0);

  // …the whole schedule is 1.5+2.5+4+6+9+12 = 35 s. Wait it out.
  await page.locator('[data-action="verifier-paiement"]').waitFor({ timeout: 60_000 });
  const stopped = wire.orderReads.length;

  // AND IT STAYS STOPPED: no further read happens on its own.
  await page.waitForTimeout(6_000);
  expect(wire.orderReads.length, 'the client kept polling after its schedule ended').toBe(stopped);

  // one tap, exactly one more read, and the sentence does not change.
  await page.locator('[data-action="verifier-paiement"]').click();
  await expect.poll(() => wire.orderReads.length, { timeout: 10_000 }).toBe(stopped + 1);
  expect((await stage(page)).replace(/\s+/g, ' ')).toContain('Nous attendons l’opérateur.');
});

test('SP3.3c · a REFUSED order lands on the honest refusal surface, never on a confirmation', async ({ page }) => {
  await scriptService(page, { orderRefusal: 'reservation_expired' });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();

  await page.waitForTimeout(3_000);
  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text).not.toContain('confirmé par l’opérateur');
  expect(text).not.toContain('Commande confirmée.');
  // the refusal surface — a true sentence and an action, never a blank screen
  expect(await page.locator('[data-action="reessayer-prix"], [data-action="prix-a-jour"], [data-action="retour-c3"]').count())
    .toBeGreaterThan(0);
});

/* ══════════════════════════════════════════════════════════════════════════ *
 *  SP3.3c ROUND 2 — the two BLOCKERS a fresh-context verifier reproduced in a
 *  real browser against the real bundle. Each test below is the guard.
 * ══════════════════════════════════════════════════════════════════════════ */

test('BLOCKER 1 · an UNCONFIRMED payment has no road to the drop code — §6.3, Ten Laws #3', async ({ page }) => {
  /**
   * WHAT THE VERIFIER WALKED, on the committed build: C6 « Nous attendons
   * l'opérateur » → « Suivre ma commande » → C7 → simuler ×4 → « Je suis à la
   * porte » → « Tout est bon » → C9 printed « Le code de remise · 734 921 »,
   * under its own caption « Votre code apparaîtra ici dès que le paiement sera
   * confirmé par l'opérateur. Jamais avant. »
   *
   * The order is pinned at `payment_pending` for the whole test — production
   * truth today — so at no point in it is any payment confirmed.
   */
  await scriptService(page, { orderStates: ['payment_pending'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  // 1 · the road is not offered.
  await expect(page.locator('[data-action="suivre"]')).toHaveCount(0);

  // 2 · and it is not walkable even if something emits the action anyway.
  await page.evaluate(() => {
    document.querySelector('main.cl-root')?.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    const b = document.createElement('button');
    b.setAttribute('data-action', 'suivre');
    document.querySelector('main.cl-root')?.appendChild(b);
    b.click();
  });
  await page.waitForTimeout(500);
  expect(await screenOf(page), 'an unconfirmed payment reached the tracking screen').toBe('C6');

  // 3 · and the drop code is nowhere on this page, in any form.
  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text).not.toContain('code de remise');
  expect(text).not.toMatch(/\d{3}\s?\d{3}/);
});

test('BLOCKER 2 · « Vérifier à nouveau » always ANSWERS — a dead link is said, not swallowed', async ({ page }) => {
  // The full 35 s schedule has to run out against the dead link before the
  // manual check exists at all — see the sibling test for why it is not
  // shortened: the guarantee is about the numbers that ship.
  test.setTimeout(150_000);
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  // the order exists; NOW the link dies for every subsequent read.
  await page.route('**/checkout/order/**', (route) => route.abort('failed'));

  // the schedule runs itself out against a dead link…
  await page.locator('[data-action="verifier-paiement"]').waitFor({ timeout: 90_000 });
  // …and the screen SAYS the reads are not landing, instead of repeating
  // « votre commande est bien enregistrée » with nothing else changed.
  await expect(page.locator('[data-role="hors-portee"]')).toBeVisible();
  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text).toContain('Nous n’arrivons pas à joindre le service');
  // IT STILL SAYS NOTHING ABOUT THE PAYMENT. A read that did not arrive is not
  // a payment that failed, and the screen must not have drifted into one.
  expect(text).toContain('Nous attendons l’opérateur.');
  expect(text).not.toContain('n’a pas abouti');
  expect(text).not.toContain('confirmé par l’opérateur');

  // …and when the link comes back, the note goes away on the next answer.
  await page.unroute('**/checkout/order/**');
  const before = wire.orderReads.length;
  await page.locator('[data-action="verifier-paiement"]').click();
  await expect.poll(() => wire.orderReads.length, { timeout: 10_000 }).toBe(before + 1);
  await expect(page.locator('[data-role="hors-portee"]')).toHaveCount(0);
});

/** VRAI-SUIVI — the rider's whole road, as the server records it. The four
 *  simuler-walks these tests used to do are gone WITH the button: on the real
 *  path C7 advances only on these facts. */
const MARQUES_ARRIVEE = {
  acceptedAt: '2026-08-10T08:00:00.000Z',
  readyAt: '2026-08-10T08:10:00.000Z',
  departedAt: '2026-08-10T08:20:00.000Z',
  arrivedAt: '2026-08-10T08:30:00.000Z',
};

test('SP4.2b · §6.3 — she can TRACK while she still owes, but the code is withheld', async ({ page }) => {
  /**
   * THE DEFECT THIS GUARDS, reachable the day the founder opened the zone rule:
   * `state: 'confirmed'` on Option B means the DELIVERY FEE is funded — 1 000 of
   * a 12 500 order — while the product's 11 500 is still owed at the door.
   * SP3.3c's guard read only `state`, so she could inspect, tap « Tout est bon »
   * and be shown « Le code de remise » having paid a twelfth of her order.
   *
   * The service is scripted to report the door leg as `due` throughout: the
   * client knows only what the server says about it, which is the point.
   * VRAI-SUIVI: the rider HAS arrived (the marks say so), so the tracking
   * stands at step 5 and the remise route COULD answer — the door leg still
   * withholds the reveal on this client, and no code is scripted anyway.
   */
  await scriptService(page, { orderStates: ['confirmed'], doorLegs: ['due'], marques: [MARQUES_ARRIVEE] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });

  // SHE MAY FOLLOW HER ORDER — tracking is not custody transfer. The first
  // tracking read (~1.5 s) lands the server's arrival fact: step 5, real door.
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await page.locator('[data-action="porte"]').waitFor({ timeout: 10_000 });
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();

  // …and « Tout est bon » must NOT hand her the code while the money is owed.
  await page.locator('[data-action="porte-bon"]').click();
  await page.waitForTimeout(3_500); // past mode B's 2 600 ms reveal timer too
  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text, 'a drop code appeared with the door leg still owed').not.toContain('code de remise');
  expect(text).not.toMatch(/\d{3}\s?\d{3}/);
  expect(await screenOf(page), 'she was walked past the door screen unpaid').toBe('C8');
});

test('SP4.2b · …and once the provider confirms the door payment, the code is hers — the REAL one', async ({ page }) => {
  // Only the server's word about the door leg differs from the test above —
  // and the code on C9 is now the REMISE ROUTE'S, never the demo constant.
  await scriptService(page, { orderStates: ['confirmed'], doorLegs: ['paid'], marques: [MARQUES_ARRIVEE], codeRemise: '654321' });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await page.locator('[data-action="porte"]').waitFor({ timeout: 10_000 });
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
  await page.locator('[data-action="porte-bon"]').click();
  await page.locator('[data-screen="C9"]').waitFor({ timeout: 15_000 });
  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text).toContain('code de remise');
  // THE SERVICE'S CODE, paired for reading — and the '734 921' demo constant
  // nowhere on the real path.
  expect(text).toContain('654 321');
  expect(text).not.toContain('734 921');
});

test('SP4.2b · the door payment: she pays the product, THEN the code — no timer anywhere', async ({ page }) => {
  /**
   * THE 2 600 ms `setTimeout` THIS REPLACES showed « Payez le reste » and then
   * revealed her drop code two and a half seconds later — no charge sent, no
   * operator asked, no confirmation received.
   *
   * Reads 1–2 still owe; from read 3 the (scripted) webhook has landed. So the
   * code can only appear because the SERVER said the door leg is paid.
   */
  const wire = await scriptService(page, {
    doorAvailable: true, // the founder opened the zones — mode B is real now
    orderStates: ['confirmed'],
    // The leg stays `due` for EVERY read until a charge is posted — the C7
    // tracking watch consumes reads too, and none of them may move the leg.
    doorLegs: ['due'],
    doorLegsApresCharge: ['due', 'paid'],
    marques: [MARQUES_ARRIVEE],
    codeRemise: '654321',
  });
  await askForPrice(page);
  await toPayer(page, 'B');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await page.locator('[data-action="porte"]').waitFor({ timeout: 10_000 });
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();

  // « Tout est bon » now ASKS FOR THE MONEY instead of revealing anything.
  await page.locator('[data-action="porte-bon"]').click();
  await page.locator('[data-etat="paiement-porte"]').waitFor({ timeout: 10_000 });
  await expect.poll(() => wire.doorCharges.length, { timeout: 10_000 }).toBe(1);

  // NO AMOUNT ON THAT WIRE — the service's two-key allowlist.
  expect(Object.keys(wire.doorCharges[0]!.body).sort()).toEqual(['commandId', 'holderRef']);

  // …and the code appears ONLY once the server reports the leg paid.
  const waiting = (await stage(page)).replace(/\s+/g, ' ');
  expect(waiting, 'the code appeared while the charge was still in flight').not.toContain('code de remise');
  await page.locator('[data-screen="C9"]').waitFor({ timeout: 30_000 });
  const apres = (await stage(page)).replace(/\s+/g, ' ');
  expect(apres).toContain('code de remise');
  // The figure is the remise route's own — never the demo constant.
  expect(apres).toContain('654 321');
  expect(apres).not.toContain('734 921');
});

test('SP4.2b · a REFUSED door charge gets an honest screen and a retry — never a code', async ({ page }) => {
  const wire = await scriptService(page, {
    doorAvailable: true,
    orderStates: ['confirmed'],
    doorLegs: ['due'],
    // A refusal BY NAME, her order still owing the door: the one road to « pas
    // abouti ». (« door_leg_not_due » no longer is: her door may be paid, so it is watched.)
    doorChargeRefusal: 'provider_amount_divergence',
    marques: [MARQUES_ARRIVEE],
  });
  await askForPrice(page);
  await toPayer(page, 'B');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await page.locator('[data-action="porte"]').waitFor({ timeout: 10_000 });
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-action="porte-bon"]').click();

  await page.locator('[data-etat="porte-echec"]').waitFor({ timeout: 10_000 });
  const text = (await stage(page)).replace(/\s+/g, ' ');
  expect(text).toContain('Le paiement n’a pas abouti.');
  expect(text).toContain('Rien n’a été confirmé.');
  // it must NOT promise nothing was debited — the divergence fault reaches here
  expect(text).not.toContain('prélev');
  expect(text, 'a refused door charge showed the code').not.toContain('code de remise');

  // …and the retry sends a NEW command id, or nothing would be retried.
  await page.locator('[data-action="reessayer-porte"]').click();
  await expect.poll(() => wire.doorCharges.length, { timeout: 10_000 }).toBe(2);
  expect(wire.doorCharges[1]!.body['commandId']).not.toBe(wire.doorCharges[0]!.body['commandId']);
});

test('REPERE-AUDIO-REEL · the REAL recorder — her note is captured by the phone and rides the order as audioB64', async ({ page }) => {
  // Chromium's fake microphone (playwright.config launch args) feeds a REAL
  // MediaRecorder: no mock, no pantomime — the same road her phone drives.
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie');
  await page.locator('[data-action="voix-ouvrir"]').click();
  await page.locator('[data-action="voix-demarrer"]').click();
  // The permission resolved and the recording state is REAL before ARRÊTER exists.
  await page.locator('[data-action="voix-arreter"]').waitFor();
  await page.waitForTimeout(1_200); // let the fake microphone produce real bytes
  await page.locator('[data-action="voix-arreter"]').click();
  await page.locator('[data-role="voice-recorded"]').waitFor(); // the note EXISTS on the phone
  await page.locator('[data-action="voix-garder"]').click();
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  const body = wire.orders[0]!.body;
  const contact = body['contact'] as Record<string, unknown>;
  // The fourth key is the NOTE — and only ever the bytes, never a ref.
  expect(Object.keys(contact).sort()).toEqual(['audioB64', 'phone', 'quartier', 'repere']);
  expect('audioRef' in contact).toBe(false);
  const bytes = Buffer.from(String(contact['audioB64']), 'base64');
  expect(bytes.length).toBeGreaterThan(0);
  // Chromium's recorder emits WebM — the exact EBML head the media door sniffs.
  expect([...bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
});

test('R4 B31/B34 · a landmark given by VOICE ONLY rides as her note and an empty written line — never a made-up landmark', async ({ page }) => {
  // Found while building phase 8a: when she skipped the written repère and
  // kept a voice note, the jump to « Votre livraison » filled the demo
  // landmark in for her, and it rode her order to the rider.
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="voix-ouvrir"]').click();
  await page.locator('[data-action="voix-demarrer"]').click();
  await page.locator('[data-action="voix-arreter"]').waitFor();
  await page.waitForTimeout(1_200);
  await page.locator('[data-action="voix-arreter"]').click();
  await page.locator('[data-role="voice-recorded"]').waitFor();
  await page.locator('[data-action="voix-garder"]').click();
  await page.locator('[data-action="continuer-c3"]').click();

  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('[data-role="recap-repere"]')).toContainText('Note vocale privée');
  await expect(page.locator('[data-role="recap-adresse"]')).not.toContainText('pharmacie');

  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });
  const contact = wire.orders[0]!.body['contact'] as Record<string, unknown>;
  expect(contact['repere']).toBe('');
  expect(String(contact['audioB64'] ?? '').length).toBeGreaterThan(0);
});

/**
 * ═══ VOIX-ÉTAT-2 · THE SEAM TEST (founder report 2026-08-09) ═══
 *
 * « When buyer records the audio and then plays to listen back the button is
 * not displaying the pause sign and the seconds are not counting. »
 *
 * A source scan can prove the handler CONTAINS the swap; only this can prove
 * the swap REACHES her screen — a real MediaRecorder take, a real blob URL, a
 * real <audio> element in a real browser, and the DOM read back after the tap.
 * The 2026-08-04 fix on C1 shipped behind a source scan and this block, which
 * has the identical defect, was never noticed. So: the browser answers.
 */
test('VOIX-ÉTAT-2 · her own note shows PAUSE and counts while it plays, then goes back to rest', async ({ page }) => {
  await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-action="voix-ouvrir"]').click();
  await page.locator('[data-action="voix-demarrer"]').click();
  await page.locator('[data-action="voix-arreter"]').waitFor();
  await page.waitForTimeout(2_200); // a note long enough for a second to tick
  await page.locator('[data-action="voix-arreter"]').click();
  await page.locator('[data-role="voice-recorded"]').waitFor();

  const bouton = page.locator('[data-role="note-play"]');
  const horloge = page.locator('[data-role="note-time"]');
  // AT REST: the triangle, and the TOTAL she recorded.
  await expect(bouton).toHaveAttribute('aria-label', 'Écouter');
  const total = (await horloge.textContent())?.trim() ?? '';
  expect(total).toMatch(/^0:\d\d$/);

  await bouton.click();
  // THE PAUSE SIGN. Not « the code contains iconPauseSmall » — the button in
  // the page says so, which is what the founder was looking at.
  await expect(bouton).toHaveAttribute('aria-label', 'Pause', { timeout: 5_000 });
  // THE SECONDS COUNT. The clock leaves the total and lands on a real
  // position; a frozen clock is the reported bug.
  await expect(horloge).toHaveText('0:00', { timeout: 5_000 });
  await expect(horloge).toHaveText('0:01', { timeout: 5_000 });

  // …and tapping the PAUSE actually pauses, putting the face back.
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-label', 'Écouter');
  await expect(horloge).toHaveText(total);
});

/**
 * VOIX-ÉTAT-2 · C5 — THE CONTROL ON THE MONEY SCREEN.
 *
 * The verifier found this call site had never passed its button to the shared
 * player (2026-08-09): the glyph never swapped, the seconds never counted, and
 * the pause-toggle compared against a host that was always null — so tapping a
 * playing note RESTARTED it with no way to stop. On the screen where she is
 * deciding to part with money. Proven here in a real browser rather than by
 * another source scan, because a source scan is exactly what read the shared
 * player and concluded both screens used it.
 */
test('VOIX-ÉTAT-2 · C5 « Écouter la note » shows pause, counts, and stops when tapped again', async ({ page }) => {
  await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie');
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');

  const TRIANGLE = 'M0.5 0.8l9 5.2-9 5.2z';
  const BARRES = 'M0.9 0.8h2.8v10.4H0.9zm4.4 0h2.8v10.4H5.3z';
  const bouton = page.locator('[data-role="ecouter-note"]');
  await bouton.waitFor();
  const horloge = bouton.locator('.cl-voix-dur');
  const glyphe = bouton.locator('svg path');

  // AT REST: the small triangle, and NO clock — this screen never knew a total,
  // and printing one we do not have would be an invention.
  await expect(glyphe).toHaveAttribute('d', TRIANGLE);
  await expect(bouton.locator('svg')).toHaveAttribute('viewBox', '0 0 10 12');
  await expect(horloge).toHaveText('');

  await bouton.click();
  // THE PAUSE SIGN, on the live button. Under the old code this element was
  // never handed to the player, so nothing could swap it.
  await expect(glyphe).toHaveAttribute('d', BARRES, { timeout: 5_000 });
  // …in its OWN family: the 10×12 grid, not the 24-grid pair C1 uses.
  await expect(bouton.locator('svg')).toHaveAttribute('viewBox', '0 0 10 12');
  // THE CLOCK IS DRIVEN — it was empty a moment ago and now carries a position.
  await expect(horloge).toHaveText(/^\d+:\d\d$/, { timeout: 5_000 });

  // AND IT COMES BACK. The demo asset is a 1.1 s tone, so this lands via the
  // `ended` path; the same restore serves pause and error. Before the fix
  // `voixRepos` skipped the clock whenever the total was empty — which on this
  // screen is always — so the position would have been stranded here for ever.
  await expect(glyphe).toHaveAttribute('d', TRIANGLE, { timeout: 8_000 });
  await expect(horloge).toHaveText('');
});

/* ══════════════════════════════════════════════════════════════════════════ *
 *  VRAI-SUIVI — THE TRACKING IS REAL, AND HER CODE IS HERS (founder,
 *  2026-08-10). The seam tests: the REAL bundle, the REAL `httpQuotePort`,
 *  a scripted service answering the marks progressively — and not one tap of
 *  « Simuler » anywhere, because the button no longer exists on this path.
 * ══════════════════════════════════════════════════════════════════════════ */

test('VRAI-SUIVI · the timeline advances on server facts alone, and the code arrives from the remise route', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, {
    orderStates: ['confirmed'],
    // One entry per read, the LAST repeating: nothing → accepted → departed →
    // arrived → livree. The C6 payment read consumes entry 0.
    marques: [
      {},
      { acceptedAt: MARQUES_ARRIVEE.acceptedAt },
      { acceptedAt: MARQUES_ARRIVEE.acceptedAt, readyAt: MARQUES_ARRIVEE.readyAt, departedAt: MARQUES_ARRIVEE.departedAt },
      MARQUES_ARRIVEE,
      { ...MARQUES_ARRIVEE, livree: true },
    ],
    codeRemise: '123456',
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });

  // THE CREATE STORED THE ORDER ON THE PHONE — the re-entry record, written
  // where the bearer ref is born.
  const gardee = await page.evaluate(() => localStorage.getItem('sp-commandes:v1'));
  expect(gardee).toContain('ord-quote-full-1');
  expect(gardee).toContain(BUYER_REF);
  // SUIVI-REFERENCE (verifier MAJOR) — ONE number for one order: the
  // confirmation and the tracking say the same six characters.
  await expect(page.locator('.cl-conf-ref-id')).toHaveText('EFULL1');

  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  // THE REAL ORDER NUMBER in the corner — CMD-2417 is dead.
  await expect(page.locator('.cl-cmd')).toHaveText('Réf. EFULL1');
  expect(await stage(page)).not.toContain('CMD-2417');

  // The facts land one poll at a time, and the timeline follows THEM.
  await expect(page.locator('.cl-tl-t-now')).toHaveText('Préparée par la vendeuse', { timeout: 10_000 });
  await expect(page.locator('[data-action="simuler"]')).toHaveCount(0);
  await expect(page.locator('.cl-tl-t-now')).toHaveText('En route', { timeout: 10_000 });
  // BEFORE the arrival fact: no remise ask has gone out and no code exists
  // anywhere on the page.
  expect(wire.remises.length, 'the code was asked for before the rider arrived').toBe(0);
  expect(await stage(page)).not.toContain('123 456');

  // The rider taps « Je suis arrivé » (the server records arrivedAt) — step 5,
  // and the code affordance surfaces.
  await page.locator('[data-action="voir-code"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('.cl-tl-t-now')).toHaveText('À votre porte');
  await expect(page.locator('[data-action="simuler"]')).toHaveCount(0);
  await page.locator('[data-action="voir-code"]').click();
  // ═══ THE WATCH FOLLOWS HER TO C9 (verifier MAJOR, fixed 2026-08-12) ═══
  //
  // This scenario's service already reports the remise, so the moment C9 opens
  // its watch it proves `livree` and she is carried to the closing screen. That
  // is the fix: before it, opening the code KILLED the watch, so a buyer holding
  // her phone up to the rider at the door — which is exactly where she is here —
  // watched the code for ever while the delivery completed behind her.
  await page.locator('[data-screen="C10"]').waitFor({ timeout: 10_000 });
  const avecCode = (await stage(page)).replace(/\s+/g, ' ');
  expect(avecCode, 'the demo constant leaked onto the real path').not.toContain('734 921');
  // …fetched from the remise route, under HER bearer ref.
  expect(wire.remises.length).toBeGreaterThan(0);
  expect(wire.remises[0]!.auth).toBe(`Bearer ${BUYER_REF}`);

  // Back on the tracking, the last fact lands — and the screen ENDS on it.
  //
  // C10 « merci » (founder 2026-08-12: « make it close nicely … and a thank you
  // screen for buyer's pwa »). This used to assert the C7 timeline sitting at
  // « Remise » with a dismiss button bolted on; a delivered order now leaves the
  // waiting screen entirely, which is the whole change, so the timeline element
  // is GONE rather than merely at its last step.
  // She is ALREADY here — carried from C9 by the watch — so there is no
  // navigation left to do. The timeline element is GONE, not merely at its last
  // step: a delivered order leaves the waiting screen entirely.
  await expect(page.locator('.cl-tl-t-now')).toHaveCount(0);
  const merci = (await stage(page)).replace(/\s+/g, ' ');
  expect(merci, 'it says what happened, not only thank you').toContain('livrée');
  // …and the one action closes it: the phone forgets the finished order and she
  // is returned to the beginning rather than left on a screen she dismissed.
  await page.locator('[data-action="suivi-terminer"]').click();
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1'))).toBeNull();
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 10_000 });
  // Every poll that moved her timeline carried her own token; none was refused.
  expect(wire.orderReads.length).toBeGreaterThan(3);
  expect(wire.orderReadsRefused, 'an order read went out without her token').toEqual([]);
});

/**
 * R4-24 (the pack's must-pass « code displayed and the buyer taps read/ack —
 * no local delivered state »). Her code on the screen is not a delivery: only
 * the rider's remise, recorded by the service, ends the order. The code screen
 * carries no « j'ai donné le code » button on purpose, so the walk does the
 * only things she CAN do there — wait while the watch keeps reading, go back
 * to her tracking and open the code again — and asserts that none of it ever
 * reaches the closing screen, says « livrée », or forgets her order.
 */
test('R4-24 · the code shown and shown again, the rider not done: no thank-you, no « livrée », her order kept', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrived for ever: the code is hers, the remise never comes.
  const wire = await scriptService(page, { orderStates: ['confirmed'], marques: [{}, MARQUES_ARRIVEE], codeRemise: '123456' });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-action="voir-code"]').waitFor({ timeout: 15_000 });
  // The arrival read lands first: « Vérifier mon produit » then takes the top
  // of the page and the buttons move under a tap aimed a moment before.
  await expect(page.locator('[data-action="porte"]')).toBeVisible({ timeout: 15_000 });

  for (let fois = 0; fois < 2; fois++) {
    await page.locator('[data-action="voir-code"]').click();
    await expect(page.locator('.cl-code-figure')).toHaveText('123 456', { timeout: 10_000 });
    // The watch keeps reading the order behind the code — two more reads, and still no ending.
    const lus = wire.orderReads.length;
    await expect.poll(() => wire.orderReads.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(lus + 2);
    await expect(page.locator('[data-screen="C10"]')).toHaveCount(0);
    await expect(page.locator('[data-action="suivi-terminer"]')).toHaveCount(0);
    expect((await stage(page)).replace(/\s+/g, ' '), 'the screen called it delivered').not.toMatch(/livrée/i);
    // Back to her tracking: still at her door, still waiting for the rider.
    await page.locator('[data-action="retour-c7"]').click();
    await expect(page.locator('[data-screen="C7"]')).toBeVisible();
    await expect(page.locator('.cl-tl-t-now')).toHaveText('À votre porte');
  }
  // Her order is still kept on the phone — nothing local closed it.
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1'))).toContain('ord-quote-full-1');
});

/**
 * ENVOIS-BORNES-1 — a payment send whose answer never comes ENDS, on the card
 * with a button. Her order: « Vérifier ma commande », which sends the SAME
 * order again (never a second one). Her hold: « Pas de connexion » and
 * « Réessayer », with nothing ordered. (Before: « Envoi sécurisé » stood for
 * ever, with no way back and nothing to press.)
 */
test('ENVOIS-BORNES-1 · an order whose answer never comes ends on « Vérifier ma commande », which sends the same order again', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, { orderDelaysMs: [60_000, 0] });
  await askForPrice(page);
  await toPayer(page, 'A');
  const t0 = Date.now();
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="envoi"]').waitFor();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(1);
  await page.locator('[data-action="verifier-commande"]').waitFor({ timeout: 25_000 });
  expect(Date.now() - t0, 'the send was cut before its limit').toBeGreaterThanOrEqual(12_000);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 10_000 });
  await expect(page.locator('[data-etat="attente-operateur"]')).toBeVisible();
  expect(wire.orders).toHaveLength(2);
  expect(wire.orders[1]!.body['commandId'], 'the resend is the SAME order').toBe(wire.orders[0]!.body['commandId']);
  expect(wire.orders[1]!.body['quoteId']).toBe(wire.orders[0]!.body['quoteId']);
});

test('ENVOIS-BORNES-1 · a hold that never answers ends on « Pas de connexion » with « Réessayer », and nothing is ordered', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, { reserveDelaysMs: [60_000, 0] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="envoi"]').waitFor();
  await page.locator('[data-screen="REFUS"][data-motif="unreachable"]').waitFor({ timeout: 25_000 });
  expect(wire.orders, 'an order left after a hold that never answered').toHaveLength(0);
  await page.locator('[data-action="reessayer-prix"]').click();
  await page.locator('[data-screen="C4"], [data-screen="C5"]').first().waitFor({ timeout: 15_000 });
});

/**
 * ENVOIS-BORNES-1 — « don't pay twice » survives every reload while an order
 * may be on its way. The page keeps the order it sent last (its price, its
 * holder, its command), so a reload lands on « Vérifier ma commande » AT ONCE,
 * with no price asked again: its button sends THAT order — the same command,
 * so the service answers the order it already has — even once its price has
 * run out, and for her RETRY too (her retry's own command, never a new one).
 * Never a fresh « Payer », where the other mode would be a second order.
 */
const sansNoteEnvoi = (page: Page): Promise<void> =>
  page.evaluate(() => {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('sp-envoi:')) sessionStorage.removeItem(k);
  });

test('ENVOIS-BORNES-1 · a reload after her order left asks no price: « Vérifier ma commande » at once, reload after reload, and it sends the same order', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, { orderDelaysMs: [60_000, 0], rejouerDevis: true });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(1);
  const prix = wire.quotes.length;
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-action="payer"]'), 'a fresh Payer after her order left').toHaveCount(0);
  expect(wire.quotes.length, 'a price asked again after her order left').toBe(prix);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('[data-etat="attente-operateur"]')).toBeVisible();
  expect(wire.orders).toHaveLength(2);
  expect(wire.orders[1]!.body['commandId'], 'the resend is the SAME order').toBe(wire.orders[0]!.body['commandId']);
  expect(wire.orders[1]!.body['quoteId']).toBe(wire.orders[0]!.body['quoteId']);
  expect(wire.quotes.length, 'a price asked to send it').toBe(prix);
});

test('ENVOIS-BORNES-1 · a reload once her price has run out still sends the same order, and the screen names no amount it cannot vouch for', async ({ page }) => {
  test.setTimeout(120_000);
  // Her price lives 15 s, and the service refuses it under her key once it has run out.
  const wire = await scriptService(page, { ttlMs: 15_000, orderDelaysMs: [60_000, 3_000], rejouerDevis: true });
  await askForPrice(page);
  await toPayer(page, 'A');
  const prixRecu = Date.now();
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(1);
  await page.waitForTimeout(Math.max(0, prixRecu + 16_000 - Date.now()));
  const prix = wire.quotes.length;
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  expect(wire.quotes.length, 'a price asked again after her order left').toBe(prix);
  await page.locator('[data-action="verifier-commande"]').click();
  // On its way again (held 3 s): her payment's face, with no figure on it.
  const envoi = page.locator('[data-screen="C5"][data-etat="envoi"]');
  await expect(envoi).toBeVisible();
  await expect(envoi, 'an amount the page no longer holds').not.toContainText('FCFA');
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('[data-etat="attente-operateur"]')).toBeVisible();
  expect(wire.orders).toHaveLength(2);
  expect(wire.orders[1]!.body['commandId'], 'the resend is the SAME order').toBe(wire.orders[0]!.body['commandId']);
  expect(wire.orders[1]!.body['quoteId']).toBe(wire.orders[0]!.body['quoteId']);
  // CONTROL — her price really is dead: asked again under her key, the service refuses it.
  const sienne = wire.quotes.find((q) => q['paymentMode'] === 'FULL_PREPAY');
  expect(sienne, 'her price was asked').toBeDefined();
  const refus = await page.evaluate(async (corps) => {
    const r = await fetch('/api/checkout/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corps });
    return { status: r.status, corps: await r.text() };
  }, JSON.stringify(sienne));
  expect(refus.status).toBe(422);
  expect(refus.corps).toContain('expired');
});

test('ENVOIS-BORNES-1 · with no note of the order sent (a page opened before), a second reload while her price is asked again still lands on « Vérifier ma commande »', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, { orderDelaysMs: [60_000, 0], quoteDelayMs: 3_000, rejouerDevis: true });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(1);
  const prixAvant = wire.quotes.length;
  await sansNoteEnvoi(page);
  await rouvrirApresArret(page);
  // The resumed page is asking its price again (held 3 s): reload once more.
  await expect.poll(() => wire.quotes.length, { timeout: 10_000 }).toBeGreaterThan(prixAvant);
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-action="payer"]'), 'a fresh Payer after her order left').toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 15_000 });
  expect(wire.orders).toHaveLength(2);
  expect(wire.orders[1]!.body['commandId']).toBe(wire.orders[0]!.body['commandId']);
});

test('ENVOIS-BORNES-1 · a reload while her retry is on its way lands on « Vérifier ma commande », which sends that retry', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, { orderStates: ['payment_failed'], orderDelaysMs: [0, 8_000, 0], rejouerDevis: true });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-action="reessayer-paiement"]').waitFor({ timeout: 20_000 });
  await page.locator('[data-action="reessayer-paiement"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(2);
  expect(wire.orders[1]!.body['commandId'], 'the retry is a new attempt').not.toBe(wire.orders[0]!.body['commandId']);
  const prix = wire.quotes.length;
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-action="payer"]')).toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 15_000 });
  expect(wire.orders).toHaveLength(3);
  // Her retry, exactly: the same order and the same attempt — never her
  // first, failed attempt replayed, never a new one, never the other mode.
  expect(wire.orders[2]!.body['quoteId'], 'the resend is the SAME order').toBe(wire.orders[1]!.body['quoteId']);
  expect(wire.orders[2]!.body['commandId'], 'the resend is her retry').toBe(wire.orders[1]!.body['commandId']);
  expect(wire.quotes.length, 'a price asked again after her retry left').toBe(prix);
});

test('ENVOIS-BORNES-1 · her retry whose answer never comes ends on « Vérifier ma commande », and a reload keeps it', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, { orderStates: ['payment_failed'], orderDelaysMs: [0, 60_000, 0], rejouerDevis: true });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-action="reessayer-paiement"]').waitFor({ timeout: 20_000 });
  await page.locator('[data-action="reessayer-paiement"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(2);
  // Her retry is cut by its limit: the card says so, and nothing is in motion on the page.
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 25_000 });
  await rouvrirApresArret(page);
  await page.locator('[data-screen="ENVOI-COUPE"]').waitFor({ timeout: 20_000 });
  await expect(page.locator('[data-action="payer"]'), 'a fresh Payer after her retry was cut').toHaveCount(0);
  await page.locator('[data-action="verifier-commande"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(3);
  expect(wire.orders[2]!.body['quoteId'], 'the resend is the SAME order').toBe(wire.orders[1]!.body['quoteId']);
  expect(wire.orders[2]!.body['commandId'], 'the resend is her retry').toBe(wire.orders[1]!.body['commandId']);
});

/**
 * ENVOIS-BORNES-1 — her code is her ORDER's, not a screen's. The arrival read
 * on her tracking asks for the code at once; she taps « Voir mon code » while
 * that answer is still on its way. The one answer lands on the code screen
 * she opened: no second ask, no tap to retry. (Before: the move to the code
 * screen threw the answer away and the code screen's own ask was refused as
 * a second request, so she waited for the next tracking read to ask again.)
 */
test('ENVOIS-BORNES-1 · the code asked on her tracking reaches the code screen she opened meanwhile, asked once', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, { orderStates: ['confirmed'], marques: [{}, MARQUES_ARRIVEE], codeRemise: '482615', remiseDelayMs: 4_000 });
  // Her order's reads can be held, so that only the code's own answer can draw it.
  let tenir = false;
  const tenues: Array<() => void> = [];
  await page.route(/\/checkout\/order\/[^/]+$/, async (route) => {
    if (tenir && route.request().method() === 'GET') await new Promise<void>((lacher) => tenues.push(lacher));
    await route.fallback();
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  // The arrival read landed and asked for her code (its answer is held 4 s).
  await expect.poll(() => wire.remises.length, { timeout: 15_000 }).toBe(1);
  await expect(page.locator('[data-action="porte"]')).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-action="voir-code"]').click();
  await page.locator('[data-screen="C9"]').waitFor();
  // No read of her order answers from here: her code appears by its own answer.
  tenir = true;
  await expect(page.locator('.cl-code-figure')).toHaveText('482 615', { timeout: 7_000 });
  tenir = false;
  for (const lacher of tenues.splice(0)) lacher();
  // The watch keeps reading behind the code; it never asks for the code again.
  const lus = wire.orderReads.length;
  await expect.poll(() => wire.orderReads.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(lus + 2);
  expect(wire.remises.length, 'her code was asked a second time').toBe(1);
});

/**
 * ═══ PORTE-APRES-RECHARGE-1 (AUDIT-4 A-01, founder « go », 2026-10-01) ═══
 *
 * She chose « Payer le produit à la livraison ». A cheap Android kills the tab
 * (WhatsApp, MoMo, a call) long before the rider comes. When he is at her
 * door, her tracking must still let her PAY: « Je suis à la porte » → « Tout
 * est bon » → the door charge, under the SAME holder the door order was
 * created under, and the code only once the operator confirms. Before this
 * slice the reopened tracking withheld the door road, so she could neither
 * pay nor get her code. Same phone only: the holder stays on this phone.
 */
const PORTE_B: Scripted = {
  doorAvailable: true,
  orderStates: ['confirmed'],
  doorLegs: ['due'],
  doorLegsApresCharge: ['due', 'paid'],
  marques: [MARQUES_ARRIVEE],
  codeRemise: '654321',
  montantsCommande: { paid: 1_000, due: 11_500 },
};

async function payerLaLivraison(page: Page): Promise<void> {
  await askForPrice(page);
  await toPayer(page, 'B');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
}

/** At her door, from the tracking she reopened: she pays, then the code. */
async function payerALaPorteDepuisLeSuivi(page: Page, wire: Wire): Promise<void> {
  await page.locator('[data-screen="C7"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="porte"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
  // What she still owes at this door — the ORDER's own figure.
  await expect(page.locator('[data-role="owing"]')).toContainText('11 500');
  await page.locator('[data-action="porte-bon"]').click();
  await expect.poll(() => wire.doorCharges.length, { timeout: 10_000 }).toBe(1);
  // The SAME holder the door order was held and created under — anything
  // else is `reservation_held_by_another` on the real service.
  const titulaire = wire.reserves.at(-1)!.body['holderRef'];
  expect(typeof titulaire === 'string' && titulaire !== '').toBe(true);
  expect(wire.doorCharges[0]!.body['holderRef']).toBe(titulaire);
  expect(Object.keys(wire.doorCharges[0]!.body).sort()).toEqual(['commandId', 'holderRef']);
  // The code only once the operator confirmed — never before.
  await page.locator('[data-screen="C9"]').waitFor({ timeout: 30_000 });
  expect((await stage(page)).replace(/\s+/g, ' ')).toContain('654 321');
}

test('PORTE-APRES-RECHARGE-1 · a reload on her tracking: « Je suis à la porte » is still hers, and she pays at her door', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, PORTE_B);
  await payerLaLivraison(page);
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await page.reload();
  await payerALaPorteDepuisLeSuivi(page, wire);
});

test('PORTE-APRES-RECHARGE-1 · the tab closed: « Ma commande » reopens her tracking WITH the door', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, PORTE_B);
  await payerLaLivraison(page);
  // The tab dies: its sessionStorage dies with it. Only what the phone keeps
  // (localStorage) survives.
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  const bande = page.locator('[data-role="ma-commande"]');
  await bande.waitFor({ timeout: 15_000 });
  await bande.click();
  await payerALaPorteDepuisLeSuivi(page, wire);
  // What the phone keeps names the order and, in its own store, the door
  // holder — never a code, never an amount.
  const portes = await page.evaluate(() => JSON.parse(localStorage.getItem('sp-portes:v1') ?? '[]') as Array<Record<string, unknown>>);
  expect(portes.map((e) => e['orderId'])).toEqual(['ord-quote-door-1']);
  const garde = await page.evaluate(() => (localStorage.getItem('sp-commandes:v1') ?? '') + (localStorage.getItem('sp-portes:v1') ?? ''));
  expect(garde).not.toContain('654321');
  expect(garde).not.toContain('11500');
});

test('PORTE-APRES-RECHARGE-1 · « C’est terminé » forgets her door holder with her order', async ({ page }) => {
  test.setTimeout(90_000);
  // Her door is already paid and the parcel handed over: the tracking ends.
  await scriptService(page, {
    doorAvailable: true,
    orderStates: ['confirmed'],
    doorLegs: ['paid'],
    marques: [{ ...MARQUES_ARRIVEE, livree: true }],
    codeRemise: '654321',
    montantsCommande: { paid: 1_000, due: 11_500 },
  });
  await payerLaLivraison(page);
  expect(await page.evaluate(() => localStorage.getItem('sp-portes:v1'))).toContain('ord-quote-door-1');
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-action="suivi-terminer"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivi-terminer"]').click();
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 10_000 });
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('sp-portes:v1'))).toBeNull();
});

test('PORTE-APRES-RECHARGE-1 · CONTROL — a prepaid order keeps no door holder, and its reopened tracking asks no door payment', async ({ page }) => {
  test.setTimeout(90_000);
  // The door option EXISTS (a door quote, a door holder) — she chooses to pay
  // everything now, and the phone must keep no holder for that order.
  const wire = await scriptService(page, { doorAvailable: true, orderStates: ['confirmed'], marques: [MARQUES_ARRIVEE], codeRemise: '654321' });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  const garde = await page.evaluate(() => JSON.parse(localStorage.getItem('sp-commandes:v1') ?? '[]') as Array<Record<string, unknown>>);
  expect(garde.map((c) => c['orderId'])).toEqual(['ord-quote-full-1']);
  expect(await page.evaluate(() => localStorage.getItem('sp-portes:v1'))).toBeNull();
  await page.evaluate(() => sessionStorage.clear());
  const luesAvant = wire.orderReads.length;
  await page.goto(ENTRY);
  await page.locator('[data-role="ma-commande"]').click();
  await page.locator('[data-action="voir-code"]').waitFor({ timeout: 15_000 });
  // The door could only appear once the reopened tracking READ the rider's
  // arrival (verifier minor 4) — wait for that read, and for the arrival step
  // it proves, before asserting there is no door.
  await expect.poll(() => wire.orderReads.length, { timeout: 15_000 }).toBeGreaterThan(luesAvant);
  await expect(page.locator('[data-screen="C7"] .cl-tl-dot-done')).toHaveCount(4, { timeout: 15_000 });
  // PIN EVOLVED (R4-SUITE): at the rider's arrival every order offers her
  // product check, a prepaid one too. It needs no door holder: « Tout est
  // bon » asks for no money and opens her code.
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
  await page.locator('[data-action="porte-bon"]').click();
  await page.locator('[data-screen="C9"]').waitFor({ timeout: 10_000 });
  expect(wire.doorCharges, 'no door payment for a prepaid order').toEqual([]);
});

/**
 * ═══ COMMANDES-GARDEES-1 (AUDIT-4 A-02, founder « go », 2026-10-01) ═══
 *
 * Monday she buys a pagne without an account; Tuesday, while it travels, she
 * buys something else from another link. Before this slice her phone kept
 * only the newest order: when the pagne's rider came, its tracking and its
 * code were out of her reach (the code is never stored; her read token came
 * once, at the create). Now the phone keeps both, and the band lists them.
 */

/** One prepaid checkout, start to confirmation, in a fresh tab (sessionStorage dies with the tab). */
async function commanderEnEntier(page: Page): Promise<void> {
  if (page.url() !== 'about:blank') await page.evaluate(() => sessionStorage.clear());
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
}

test('COMMANDES-GARDEES-1 · two orders on one phone, no account: the band lists both, and each opens its own tracking', async ({ page }) => {
  test.setTimeout(120_000);
  await scriptService(page, { orderStates: ['confirmed'], marques: [MARQUES_ARRIVEE], codeRemise: '654321' });
  await commanderEnEntier(page); // ord-quote-full-1 — the pagne
  await commanderEnEntier(page); // ord-quote-full-2 — the second order
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  const bande = page.locator('[data-role="mes-commandes"]');
  await bande.waitFor({ timeout: 15_000 });
  await expect(bande).toContainText('Mes commandes');
  await expect(bande).toContainText('2');
  await expect(page.locator('[data-role="ma-commande"]')).toHaveCount(0);
  await bande.click();
  await page.locator('[data-screen="MES-COMMANDES"]').waitFor();
  const lignes = page.locator('[data-role="commande-gardee"]');
  await expect(lignes).toHaveCount(2);
  // Her short references — never her read token, never an amount.
  await expect(page.locator('[data-screen="MES-COMMANDES"]')).toContainText('Réf. EFULL1');
  await expect(page.locator('[data-screen="MES-COMMANDES"]')).toContainText('Réf. EFULL2');
  expect(await page.content()).not.toContain(BUYER_REF);
  // Each row opens its own tracking: the newer order first…
  await page.locator('[data-action="ouvrir-commande"][data-order="ord-quote-full-2"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await expect(page.locator('.cl-cmd')).toHaveText('Réf. EFULL2');
  // …then, on a later visit, the FIRST order — the one the old phone would have lost.
  await page.goto(ENTRY);
  await page.locator('[data-role="mes-commandes"]').click();
  await page.locator('[data-action="ouvrir-commande"][data-order="ord-quote-full-1"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await expect(page.locator('.cl-cmd')).toHaveText('Réf. EFULL1');
  // …and its code, from the remise route, at her door. The tap waits for the
  // arrival to be read: when it lands, « Vérifier mon produit » takes the top
  // of the page and the buttons move, so a tap aimed a moment before could
  // land on it (seen once on a loaded runner).
  await expect(page.locator('[data-action="porte"]')).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-action="voir-code"]').click();
  await page.locator('[data-screen="C9"]').waitFor({ timeout: 15_000 });
  expect((await stage(page)).replace(/\s+/g, ' ')).toContain('654 321');
});

test('COMMANDES-GARDEES-1 · a door order, then another order: the first one still pays at her door', async ({ page }) => {
  test.setTimeout(150_000);
  const wire = await scriptService(page, PORTE_B);
  await payerLaLivraison(page); // ord-quote-door-1, its holder kept
  await commanderEnEntier(page); // ord-quote-full-1, a later order on the same phone
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(ENTRY);
  await page.locator('[data-role="mes-commandes"]').click();
  await page.locator('[data-action="ouvrir-commande"][data-order="ord-quote-door-1"]').click();
  await page.locator('[data-screen="C7"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-screen="C8"]').waitFor();
  await page.locator('[data-action="porte-bon"]').click();
  await expect.poll(() => wire.doorCharges.length, { timeout: 10_000 }).toBe(1);
  // The holder the DOOR order was held under — not the later order's.
  const tenue = wire.reserves.find((r) => /quote-door-1\/reserve$/.test(r.url))!.body['holderRef'];
  expect(wire.doorCharges[0]!.body['holderRef']).toBe(tenue);
  await page.locator('[data-screen="C9"]').waitFor({ timeout: 30_000 });
});

test('COMMANDES-GARDEES-1 · « C’est terminé » on one order forgets only that one; the other keeps its own band', async ({ page }) => {
  test.setTimeout(120_000);
  await scriptService(page, {
    orderStates: ['confirmed'],
    marques: [MARQUES_ARRIVEE],
    marquesPar: { 'ord-quote-full-1': [{ ...MARQUES_ARRIVEE, livree: true }] },
    codeRemise: '654321',
  });
  await commanderEnEntier(page);
  await commanderEnEntier(page);
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(ENTRY);
  await page.locator('[data-role="mes-commandes"]').click();
  await page.locator('[data-action="ouvrir-commande"][data-order="ord-quote-full-1"]').click();
  await page.locator('[data-action="suivi-terminer"]').click();
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 10_000 });
  const garde = await page.evaluate(() => localStorage.getItem('sp-commandes:v1') ?? '');
  expect(garde).not.toContain('ord-quote-full-1');
  expect(garde).toContain('ord-quote-full-2');
  // One order left: the one-order band, as before.
  const bande = page.locator('[data-role="ma-commande"]');
  await bande.waitFor({ timeout: 15_000 });
  await expect(page.locator('[data-role="mes-commandes"]')).toHaveCount(0);
  await bande.click();
  await expect(page.locator('.cl-cmd')).toHaveText('Réf. EFULL2');
});

test('VRAI-SUIVI · re-entry — « Ma commande » reopens the REAL tracking of the stored order', async ({ page }) => {
  test.setTimeout(90_000);
  const wire = await scriptService(page, { orderStates: ['confirmed'], marques: [MARQUES_ARRIVEE], codeRemise: '654321' });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });

  // The tab dies; she comes back to the shell. The stored order is the way in.
  // REPRISE-PWA made a same-tab goto a REFRESH (the journey snapshot resumes
  // her place — the wanted behaviour); this test's premise is the CLOSED tab,
  // whose sessionStorage dies with it, so the snapshot is ended by hand and
  // only the localStorage band survives.
  await page.evaluate(() => sessionStorage.removeItem('sp-reprise:v1'));
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  const bande = page.locator('[data-role="ma-commande"]');
  await bande.waitFor();
  await expect(bande).toContainText('Ma commande');
  // PORTE-BELLE — the band says « Suivre », not the order's code; the code
  // stays on the tracking screen it opens (asserted just below).
  await expect(bande).toContainText('Suivre');
  await expect(bande).not.toContainText('ord-quote-full-1');
  await bande.click();

  await page.locator('[data-screen="C7"]').waitFor();
  await expect(page.locator('.cl-cmd')).toHaveText('Réf. EFULL1');
  // The re-entry polls the REAL service: the arrival fact lands, step 5.
  await page.locator('[data-action="voir-code"]').waitFor({ timeout: 15_000 });
  // No Simuler. PIN EVOLVED (R4-SUITE): her product check stands at the
  // arrival, as for every order; this order is paid in full, so it asks for
  // no money (the prepaid control above walks it to her code).
  await expect(page.locator('[data-action="simuler"]')).toHaveCount(0);
  await expect(page.locator('[data-action="porte"]')).toBeVisible();
  // Her code, from the remise route, under the STORED bearer ref.
  await page.locator('[data-action="voir-code"]').click();
  await page.locator('[data-role="code-revele"]').waitFor({ timeout: 10_000 });
  expect((await stage(page)).replace(/\s+/g, ' ')).toContain('654 321');
  expect(wire.remises[0]!.auth).toBe(`Bearer ${BUYER_REF}`);
});

/**
 * ═══ REMBOURSEMENT-1 — SHE REFUSED THE PARCEL AT THE DOOR ═══
 *
 * She is on her code screen, the rider is there, and she refuses (the rider
 * records it; the server opens her refund). Her screen must not sit on a code
 * nobody will ever ask for: the watch carries her back to the tracking, where
 * the card says what comes back, why the delivery fee stays paid, and — once
 * the provider confirms — that it is done. A confirmed refund ends the watch,
 * and « C'est terminé » takes her home.
 */
test('REMBOURSEMENT-1 · a refused parcel: from her code screen to the refund card, then done, then home', async ({ page }) => {
  test.setTimeout(120_000);
  const REFUS = { ...MARQUES_ARRIVEE, remboursement: { etat: 'en_cours', montant: 11_500, fraisGardes: 1_000 } };
  const FAIT = { ...MARQUES_ARRIVEE, remboursement: { etat: 'fait', montant: 11_500, fraisGardes: 1_000 } };
  const wire = await scriptService(page, {
    orderStates: ['confirmed', 'confirmed', 'confirmed', 'paid', 'paid', 'refunded'],
    // Read 0 is C6's; 1 lands the arrival on C7; 2 is C9's first read; the
    // refusal lands on 3 (two seconds later, while she is on C9); 5 confirms it.
    marques: [{}, MARQUES_ARRIVEE, MARQUES_ARRIVEE, REFUS, REFUS, FAIT],
    codeRemise: '246810',
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  // Read 1 lands the arrival on C7 (the buttons move when it does): tap after it.
  await expect(page.locator('[data-action="porte"]')).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-action="voir-code"]').click();
  await page.locator('[data-screen="C9"]').waitFor();

  // THE REFUSAL LANDS WHILE SHE HOLDS HER CODE — the watch carries her back.
  const carte = page.locator('[data-role="remboursement"]');
  await carte.waitFor({ timeout: 15_000 });
  expect(await screenOf(page)).toBe('C7');
  await expect(carte).toHaveAttribute('data-etat', 'en-cours');
  // REDESIGN-R4 B53 — the title says where the refund stands; asking again leads.
  await expect(page.locator('[data-role="titre-suivi"]')).toHaveText('Remboursement en cours');
  await expect(page.locator('.cl-cta[data-action="verifier-suivi"]')).toHaveText('Actualiser le remboursement');
  const enCours = (await carte.innerText()).replace(/\s+/g, ' ');
  expect(enCours).toContain('11 500 FCFA vous reviennent');
  expect(enCours).toContain('Votre argent revient sur le numéro qui a payé');
  expect(enCours).toContain('1 000 FCFA');
  // No code left to open and no door left to pay.
  await expect(page.locator('[data-action="voir-code"]')).toHaveCount(0);
  await expect(page.locator('[data-action="porte"]')).toHaveCount(0);

  // THE PROVIDER CONFIRMS — the card says it is done.
  await expect(carte).toHaveAttribute('data-etat', 'fait', { timeout: 15_000 });
  expect((await carte.innerText()).replace(/\s+/g, ' ')).toContain('Remboursement fait');
  // B54 — the operator confirmed it: the title says so, and the way out leads.
  await expect(page.locator('[data-role="titre-suivi"]')).toHaveText('Remboursement confirmé');
  await expect(page.locator('.cl-cta[data-action="suivi-terminer"]')).toBeEnabled();
  expect((await carte.innerText()).replace(/\s+/g, ' ')).toContain('11 500 FCFA');

  // A CONFIRMED REFUND ENDS THE WATCH — nothing further can change, so no read.
  const lues = wire.orderReads.length;
  await page.waitForTimeout(7_000);
  expect(wire.orderReads.length, 'the watch kept reading a finished refund').toBe(lues);

  // …and the one way on is pressable and takes her home, the phone forgetting it.
  await page.locator('[data-action="suivi-terminer"]').click();
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 10_000 });
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1'))).toBeNull();
});

/**
 * ═══ SHOP+ SP6 — THE PAYMENT FAILED, AND THE PROVIDER TOOK THE MONEY AFTER ALL ═══
 *
 * Her charge timed out and she saw « Le paiement n'a pas abouti. ». Later the
 * provider confirms it took the money: the service gives every franc back by
 * itself. When she taps « Réessayer le paiement », the service answers that the
 * money is coming back — nothing more is taken — and the screen says so with a
 * way on. Her phone keeps that order, so « Ma commande » opens its refund card,
 * followed to done.
 */
test('SP6 · a payment that failed, then confirmed late: the retry is answered calmly, the band opens the refund card, followed to done', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const EN_COURS = { remboursement: { etat: 'en_cours', montant: 12_500, motif: 'paiement' } };
  const FAIT = { remboursement: { etat: 'fait', montant: 12_500, motif: 'paiement' } };
  const wire = await scriptService(page, {
    // Read 0 is C6's: the payment failed, nothing known yet. From read 1 (a
    // shell that boots on the boutique page may take it, else the band) the
    // late money is being refunded; read 4 confirms it — so the tracking always
    // reads it in progress first.
    orderStates: ['payment_failed', 'payment_failed', 'payment_failed', 'payment_failed', 'refunded'],
    marques: [{}, EN_COURS, EN_COURS, EN_COURS, FAIT],
  });
  // The service's answer to a second order on the same quote: the refund is under way.
  const commandes: Array<Record<string, unknown>> = [];
  await page.route('**/checkout/order', async (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    commandes.push(JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>);
    if (commandes.length === 1) return route.fallback();
    return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'paiement_rembourse' }) });
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 15_000 });

  // SHE TRIES AGAIN — and is told the money is coming back, never charged again.
  await page.locator('[data-action="reessayer-paiement"]').click();
  const refus = page.locator('[data-screen="REFUS"]');
  await refus.waitFor({ timeout: 15_000 });
  expect(await refus.getAttribute('data-motif')).toBe('paiement_rembourse');
  const texte = (await refus.innerText()).replace(/\s+/g, ' ');
  expect(texte).toContain('LE PAIEMENT');
  expect(texte).toContain('Votre argent vous revient.');
  expect(texte, 'money did move: never the no-money sentence').not.toContain('Rien n’a été payé');
  expect(texte).toContain('Le paiement n’a pas abouti, et votre argent revient sur le numéro qui a payé. Rien de plus ne sera pris pour cette commande.');
  expect(commandes).toHaveLength(2);
  expect(commandes[1]!['quoteId']).toBe(commandes[0]!['quoteId']);
  for (const action of ['payer', 'reessayer-paiement', 'reessayer-prix', 'prix-a-jour']) {
    await expect(page.locator(`[data-action="${action}"]`), action).toHaveCount(0);
  }
  expect(errors, 'the tree survived the tap').toEqual([]);
  // The one way on is pressable and wired: it leaves for her boutique.
  await page.locator('[data-screen="REFUS"] [data-action="voir-boutique"]').click();
  await page.waitForURL(/\/v\/aicha-4821$/, { timeout: 15_000 });
  expect(commandes, 'no further order was asked for').toHaveLength(2);

  // SHE COMES BACK — her phone kept this order, and the band opens its refund.
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  const bande = page.locator('[data-role="ma-commande"]');
  await bande.waitFor({ timeout: 15_000 });
  await bande.click();
  const carte = page.locator('[data-role="remboursement"]');
  await carte.waitFor({ timeout: 15_000 });
  expect(await screenOf(page)).toBe('C7');
  await expect(carte).toHaveAttribute('data-etat', 'en-cours');
  const enCours = (await carte.innerText()).replace(/\s+/g, ' ');
  expect(enCours).toContain('12 500 FCFA vous reviennent');
  expect(enCours).toContain('Le paiement n’a pas abouti. Votre argent revient sur le numéro qui a payé.');
  expect(enCours).not.toContain('Le colis retourne');
  for (const action of ['payer', 'reessayer-paiement', 'porte', 'voir-code']) {
    await expect(page.locator(`[data-action="${action}"]`), action).toHaveCount(0);
  }

  // THE PROVIDER CONFIRMS THE REFUND — the card says it is done.
  await expect(carte).toHaveAttribute('data-etat', 'fait', { timeout: 20_000 });
  const fait = (await carte.innerText()).replace(/\s+/g, ' ');
  expect(fait).toContain('Remboursement fait');
  expect(fait).toContain('12 500 FCFA');
  expect(fait).toContain('Le paiement n’avait pas abouti. L’argent est revenu sur le numéro qui a payé.');

  // …and the one way on takes her home, the phone forgetting it.
  await page.locator('[data-action="suivi-terminer"]').click();
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 10_000 });
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1'))).toBeNull();
  expect(wire.orders, 'the scripted service saw only the first order').toHaveLength(1);
  expect(errors).toEqual([]);
});

/**
 * ═══ SHOP+ SP6 — HER PHONE STILL KNOWS THE ORDER WHEN THE LATE MONEY ARRIVES ═══
 *
 * Her charge timed out and she left. On her next visit the service still says
 * no money moved: no band, but the phone keeps the order. The provider then
 * confirms it took the money after all, and the refund opens by itself: on the
 * visit after that, « Ma commande » opens her refund.
 */
test('SP6 · failed with no money yet: no band, the order kept; the late refund then opens from « Ma commande »', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const wire = await scriptService(page, { orderStates: ['payment_failed'] });
  // The service's read once the late money is being refunded; before that, the scripted one above.
  let rembourse = false;
  await page.route('**/checkout/order/*', async (route: Route) => {
    const req = route.request();
    if (!rembourse || req.method() !== 'GET' || (req.headers()['authorization'] ?? '') !== `Bearer ${BUYER_REF}`) return route.fallback();
    const orderId = decodeURIComponent(/\/checkout\/order\/([^/]+)$/.exec(req.url())![1]!);
    wire.orderReads.push(orderId);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        orderId, state: 'payment_failed', amountPaidAtCheckout: 12_500, amountDueAtDelivery: 0, doorLeg: 'none',
        remboursement: { etat: 'en_cours', montant: 12_500, motif: 'paiement' },
      }),
    });
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="echec"]').waitFor({ timeout: 15_000 });
  const orderId = `ord-${String(wire.orders[0]!.body['quoteId'])}`;
  const commandesDuTel = (): Promise<string> => page.evaluate(() => localStorage.getItem('sp-commandes:v1') ?? '');
  expect(await commandesDuTel()).toContain(orderId);

  // SHE COMES BACK — no money moved yet: no band, and the phone keeps the order.
  await page.evaluate(() => sessionStorage.clear());
  const avant = wire.orderReads.length;
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await expect.poll(() => wire.orderReads.length, { timeout: 15_000 }).toBeGreaterThan(avant);
  await page.waitForTimeout(800);
  await expect(page.locator('[data-role="ma-commande"]'), 'a band for an order with no money').toHaveCount(0);
  expect(await commandesDuTel(), 'the phone kept the order for the next visit').toContain(orderId);
  expect(await commandesDuTel()).not.toContain('"payee":true');

  // THE LATE MONEY ARRIVES, its refund opens — and the next visit reaches it.
  rembourse = true;
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  const bande = page.locator('[data-role="ma-commande"]');
  await bande.waitFor({ timeout: 15_000 });
  await bande.click();
  const carte = page.locator('[data-role="remboursement"]');
  await carte.waitFor({ timeout: 15_000 });
  expect(await screenOf(page)).toBe('C7');
  await expect(carte).toHaveAttribute('data-etat', 'en-cours');
  const texte = (await carte.innerText()).replace(/\s+/g, ' ');
  expect(texte).toContain('12 500 FCFA vous reviennent');
  expect(texte).toContain('Le paiement n’a pas abouti. Votre argent revient sur le numéro qui a payé.');
  for (const action of ['payer', 'reessayer-paiement', 'porte', 'voir-code']) {
    await expect(page.locator(`[data-action="${action}"]`), action).toHaveCount(0);
  }
  expect(wire.orders, 'no second order was ever asked for').toHaveLength(1);
  expect(errors).toEqual([]);
});

/**
 * ═══ REMBOURSEMENT-2 — THE ARTICLE WAS NOT AVAILABLE ═══
 *
 * She paid; before anything left, the supplier said « je ne peux pas fournir »
 * and the server opened her refund with the reason `indisponible`. Her
 * tracking must say THAT — never « the parcel is going back », because no
 * parcel ever left — and follow the refund to « fait », then let her go home.
 */
test('REMBOURSEMENT-2 · an article not available: the tracking says so, the refund is followed to done, then home', async ({ page }) => {
  test.setTimeout(120_000);
  // Accepted first, then refused (verifier MAJOR): the road had begun.
  const ACCEPTEE = { acceptedAt: '2026-09-23T07:10:00.000Z' };
  const INDISPO = { ...ACCEPTEE, remboursement: { etat: 'en_cours', montant: 12_500, motif: 'indisponible' } };
  const FAIT = { ...ACCEPTEE, remboursement: { etat: 'fait', montant: 12_500, motif: 'indisponible' } };
  const wire = await scriptService(page, {
    orderStates: ['confirmed', 'confirmed', 'confirmed', 'refunded'],
    // Read 0 is C6's; the refusal is already on the first tracking read; 3 confirms it.
    marques: [{}, INDISPO, INDISPO, FAIT],
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();

  const carte = page.locator('[data-role="remboursement"]');
  await carte.waitFor({ timeout: 15_000 });
  await expect(carte).toHaveAttribute('data-etat', 'en-cours');
  const enCours = (await carte.innerText()).replace(/\s+/g, ' ');
  expect(enCours).toContain('12 500 FCFA vous reviennent');
  expect(enCours).toContain('Cet article n’est plus disponible');
  expect(enCours, 'no parcel ever left — it cannot be « going back »').not.toContain('Le colis retourne');
  // No step of the road is « now » under the card — not « la vendeuse prépare ».
  await expect(page.locator('.cl-tl-t-now')).toHaveCount(0);
  await expect(page.locator('.cl-now-badge')).toHaveCount(0);
  await expect(page.locator('[data-action="voir-code"]')).toHaveCount(0);
  await expect(page.locator('[data-action="porte"]')).toHaveCount(0);

  await expect(carte).toHaveAttribute('data-etat', 'fait', { timeout: 20_000 });
  const fait = (await carte.innerText()).replace(/\s+/g, ' ');
  expect(fait).toContain('Remboursement fait');
  expect(fait).toContain('Cet article n’était plus disponible');

  const lues = wire.orderReads.length;
  await page.waitForTimeout(7_000);
  expect(wire.orderReads.length, 'the watch kept reading a finished refund').toBe(lues);

  await page.locator('[data-action="suivi-terminer"]').click();
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 10_000 });
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1'))).toBeNull();
});

/**
 * ═══ COLIS-PERDU-1 — THE PARCEL WAS LOST ON THE ROAD ═══
 *
 * She paid; the rider left with her parcel; Séra declared it lost on the way
 * and the server opened her refund with the reason `perdu` — every franc, the
 * delivery fee included. Her tracking must say THAT, calmly, follow the refund
 * to « fait », and let her go home: never « the parcel is going back », never
 * a step left « now » under the card, never a code or a door to open.
 */
test('COLIS-PERDU-1 · a parcel lost on the road: the tracking says so calmly, the refund is followed to done, then home', async ({ page }) => {
  test.setTimeout(120_000);
  const EN_ROUTE = { acceptedAt: MARQUES_ARRIVEE.acceptedAt, readyAt: MARQUES_ARRIVEE.readyAt, departedAt: MARQUES_ARRIVEE.departedAt };
  const PERDU = { ...EN_ROUTE, remboursement: { etat: 'en_cours', montant: 12_500, motif: 'perdu' } };
  const FAIT = { ...EN_ROUTE, remboursement: { etat: 'fait', montant: 12_500, motif: 'perdu' } };
  const wire = await scriptService(page, {
    orderStates: ['confirmed', 'confirmed', 'confirmed', 'refunded'],
    marques: [{}, PERDU, PERDU, FAIT],
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();

  const carte = page.locator('[data-role="remboursement"]');
  await carte.waitFor({ timeout: 15_000 });
  await expect(carte).toHaveAttribute('data-etat', 'en-cours');
  const enCours = (await carte.innerText()).replace(/\s+/g, ' ');
  expect(enCours).toContain('12 500 FCFA vous reviennent');
  expect(enCours).toContain('Votre colis s’est perdu en route');
  expect(enCours).toContain('livraison comprise');
  expect(enCours, 'a lost parcel is not « going back »').not.toContain('Le colis retourne');
  await expect(page.locator('.cl-tl-t-now')).toHaveCount(0);
  await expect(page.locator('.cl-now-badge')).toHaveCount(0);
  await expect(page.locator('[data-action="voir-code"]')).toHaveCount(0);
  await expect(page.locator('[data-action="porte"]')).toHaveCount(0);

  await expect(carte).toHaveAttribute('data-etat', 'fait', { timeout: 20_000 });
  const fait = (await carte.innerText()).replace(/\s+/g, ' ');
  expect(fait).toContain('Remboursement fait');
  expect(fait).toContain('Tout votre argent est revenu');

  const lues = wire.orderReads.length;
  await page.waitForTimeout(7_000);
  expect(wire.orderReads.length, 'the watch kept reading a finished refund').toBe(lues);

  await page.locator('[data-action="suivi-terminer"]').click();
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 10_000 });
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1'))).toBeNull();
});

/**
 * REMBOURSEMENT-1 (verifier BLOCKER 2) — PAY AT THE DOOR, PARCEL ALREADY
 * REFUSED. She refused it and Séra kept the delivery fee, so nothing comes
 * back. She taps « Je suis à la porte », then « Tout est bon ». The service
 * refuses the charge by name (`course_refusee`), and her screen does NOT
 * become a payment failure with a retry that can never succeed: it takes her
 * to the tracking, where the card says she owes nothing more, the parcel goes
 * back, and why the fee stays paid — and « C'est terminé » takes her home.
 */
test('REMBOURSEMENT-1 · pay at the door after the parcel was refused: no failed payment, the « rien de plus à payer » card, then home', async ({ page }) => {
  test.setTimeout(120_000);
  const RIEN = { ...MARQUES_ARRIVEE, remboursement: { etat: 'rien', montant: 0, fraisGardes: 1_000 } };
  const wire = await scriptService(page, {
    doorAvailable: true,
    orderStates: ['confirmed'],
    doorLegs: ['due'],
    doorChargeRefusal: 'course_refusee',
    marques: [MARQUES_ARRIVEE, MARQUES_ARRIVEE, MARQUES_ARRIVEE, RIEN],
  });
  await askForPrice(page);
  await toPayer(page, 'B');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await page.locator('[data-action="porte"]').click();
  await page.locator('[data-action="porte-bon"]').click();
  await expect.poll(() => wire.doorCharges.length, { timeout: 10_000 }).toBe(1);

  const carte = page.locator('[data-role="remboursement"]');
  await carte.waitFor({ timeout: 15_000 });
  expect(await screenOf(page)).toBe('C7');
  await expect(page.locator('[data-etat="porte-echec"]')).toHaveCount(0);
  await expect(carte).toHaveAttribute('data-etat', 'rien');
  const texte = (await carte.innerText()).replace(/\s+/g, ' ');
  expect(texte).toContain('Rien de plus à payer');
  expect(texte).toContain('Le colis retourne chez la vendeuse.');
  expect(texte).toContain('1 000 FCFA');
  await expect(page.locator('[data-action="voir-code"]')).toHaveCount(0);
  await expect(page.locator('[data-action="porte"]')).toHaveCount(0);

  await page.locator('[data-action="suivi-terminer"]').click();
  await page.locator('[data-screen="C1"]').waitFor({ timeout: 10_000 });
  expect(await page.evaluate(() => localStorage.getItem('sp-commandes:v1'))).toBeNull();
});

/**
 * REMBOURSEMENT-1 (verifier BLOCKER 1, her side) — SHE WAS PAYING AT THE DOOR
 * WHEN SÉRA REFUSED. The charge went out; while the door watch waits on the
 * operator, the order starts carrying her refund. The watch must not carry her
 * to a drop code: it yields to the tracking, whose card says what comes back.
 */
test('REMBOURSEMENT-1 · paying at the door when the refusal lands: the door watch yields to the refund card, never to a code', async ({ page }) => {
  test.setTimeout(120_000);
  const REFUS = { ...MARQUES_ARRIVEE, remboursement: { etat: 'en_cours', montant: 12_500 } };
  const wire = await scriptService(page, {
    doorAvailable: true,
    orderStates: ['confirmed'],
    doorLegs: ['due'],
    doorLegsApresCharge: ['due', 'paid'],
    marques: [MARQUES_ARRIVEE, MARQUES_ARRIVEE, MARQUES_ARRIVEE, REFUS],
    codeRemise: '135790',
  });
  await askForPrice(page);
  await toPayer(page, 'B');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await page.locator('[data-action="porte"]').click();
  // Every screen she passes through from here, in order — so a code screen
  // shown for an instant and then left still counts (the end state alone hid it).
  await page.evaluate(() => {
    const w = window as unknown as { __ecrans: string[] };
    w.__ecrans = [];
    const noter = (): void => {
      const e = document.querySelector('.cl-stage [data-screen]')?.getAttribute('data-screen');
      if (e && w.__ecrans[w.__ecrans.length - 1] !== e) w.__ecrans.push(e);
    };
    noter();
    new MutationObserver(noter).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  await page.locator('[data-action="porte-bon"]').click();
  await page.locator('[data-etat="paiement-porte"]').waitFor({ timeout: 10_000 });

  const carte = page.locator('[data-role="remboursement"]');
  await carte.waitFor({ timeout: 15_000 });
  expect(await screenOf(page)).toBe('C7');
  const parcours = await page.evaluate(() => (window as unknown as { __ecrans: string[] }).__ecrans);
  expect(parcours, 'she was carried through her code screen').not.toContain('C9');
  expect(parcours).toEqual(['C8', 'C7']);
  await expect(carte).toHaveAttribute('data-etat', 'en-cours');
  expect((await carte.innerText()).replace(/\s+/g, ' ')).toContain('12 500 FCFA vous reviennent');
  // Never the code screen: the door leg read « paid » on the same read the
  // refund arrived on, and the refund won. (One remise read did go out — the
  // tracking's own prefetch when the arrival fact landed, before any refusal.)
  expect(wire.doorCharges.length).toBe(1);
  expect(await stage(page)).not.toContain('135 790');
  await expect(page.locator('[data-role="code-revele"]')).toHaveCount(0);
  await expect(page.locator('[data-action="voir-code"]')).toHaveCount(0);
});

/**
 * ═══ SUIVI-VIVANT, THE TWO THINGS ITS OWN TESTS COULD NOT SEE ═══
 *
 * The slice that made the delivery watch hold instead of expiring was proven by
 * unit tests over two PURE VALUES — the ladder array and `attenteLivraison`. A
 * verifier mutated the CALL SITE three ways (delete the visibility listener,
 * force the page permanently hidden, replace the scheduled delay with 1 ms) and
 * the whole suite stayed green through all three, because nothing anywhere
 * drove `createCliente`. The seam e2e above did not help either: its scripted
 * delivery finishes inside the OLD schedule, so it passes identically on the
 * broken code.
 *
 * These two drive the real bundle in a real browser and count what the SERVICE
 * actually received. Between them they pin the whole mechanism: the watch keeps
 * asking while the reads land, and it stops — handing her back a control —
 * when they do not.
 */
test('SUIVI-VIVANT · the watch does NOT give up: it is still asking long after the old ladder had surrendered', async ({ page }) => {
  test.setTimeout(240_000);
  /**
   * THIS ONE RUNS ON REAL TIME, ON PURPOSE, AND IT IS SLOW.
   *
   * I first wrote it against Playwright's fake clock and it passed in ten
   * seconds — proving nothing: after `clock.resume()` the fast-forward no
   * longer drives the page's timers, so « two simulated minutes » advanced
   * nothing and the assertion below was satisfied by four ordinary reads, which
   * the OLD ladder also allowed. That is precisely the flaw this test exists to
   * correct in the seam test above it, reproduced. A mutation proved it: the
   * 1 ms spin loop stayed green.
   *
   * So it waits. The old ladder gave up after SIX scheduled reads (~35 s); this
   * asserts the watch is still asking on the NINTH, which no pre-fix build can
   * reach. Ninety seconds of wall clock is the price of an honest answer.
   */

  // The parcel is accepted and moving, and it NEVER arrives — the case the old
  // ladder handled by giving up thirty-five seconds in.
  const wire = await scriptService(page, {
    orderStates: ['confirmed'],
    marques: [{}, { acceptedAt: MARQUES_ARRIVEE.acceptedAt }],
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();

  // Let the ladder's first rungs run, then jump past where the OLD one died.
  // SUIVI_PAIEMENT_MS totals ~35 s over six scheduled reads; two minutes of
  // held 20 s rungs is far beyond it.
  // THE ASSERTION NO PRE-FIX BUILD CAN PASS. `SUIVI_PAIEMENT_MS` has six
  // rungs, so the old watch made SEVEN reads in all and then surrendered. Nine
  // reads is past the end of a ladder that used to run out.
  await expect
    .poll(() => wire.orderReads.length, { timeout: 150_000, intervals: [1_000] })
    .toBeGreaterThanOrEqual(9);
  // …and nothing claims the link is down, because nothing has gone wrong.
  // (REDESIGN-R4 B43: « Actualiser le suivi » is now offered for the whole
  // live delivery, so its presence no longer says anything about the link.)
  await expect(page.locator('[data-role="suivi-hors-portee"]')).toHaveCount(0);

  /**
   * AND IT IS A WATCH, NOT A HAMMER — the other half, and the half that a
   * « does it keep asking? » assertion can never see. A verifier replaced the
   * scheduled delay with the literal 1 at the call site and every test stayed
   * green: an infinite ladder is only affordable at the RATE it holds. Two
   * simulated minutes at the held 20 s rung is a handful of reads; a 1 ms loop
   * over the same window is tens of thousands of requests against the service
   * and her data.
   */
  /**
   * Measured over a SETTLED WINDOW, not at the instant the poll above resolves.
   * Read count alone cannot tell a hold from a storm: the poll returns the
   * moment the ninth read lands, so a spin loop looks identical to a 20 s rung
   * until you let the clock run. Ten seconds at the held rung is at most one
   * more read; a loop scheduled at 0 or 1 ms is thousands. Both mutations that
   * survived an earlier version of this test — `?? 0` in `attenteLivraison`
   * and the literal `1` at the call site — are caught here and nowhere else.
   */
  const apresNeuf = wire.orderReads.length;
  await page.waitForTimeout(10_000);
  expect(
    wire.orderReads.length - apresNeuf,
    'the watch is spinning, not holding — this is a request storm on her paid data',
  ).toBeLessThanOrEqual(2);
  // …and the timeline still tells her the truth it was told, not a guess.
  await expect(page.locator('.cl-tl-t-now')).toHaveText('Préparée par la vendeuse');
});

test('SUIVI-VIVANT · in her pocket the watch SLEEPS, and it is current the instant she looks', async ({ page }) => {
  test.setTimeout(120_000);
  /**
   * THE HALF NOTHING DROVE. The hold is only affordable because the watch
   * stops entirely while the page is hidden and takes one immediate read when
   * she returns. A verifier deleted the `visibilitychange` registration and
   * forced `cacheeMaintenant()` permanently true, and the whole suite stayed
   * green through both — the first leaves a parked watch that can never wake
   * (a permanently frozen screen, strictly worse than the bug this slice
   * fixed), the second stops the watch after one read for ever.
   *
   * THE ONE DOUBLE, and its bound stated: `visibilityState` is a NATIVE
   * boundary Playwright cannot drive, so it is overridden here and the real
   * event is dispatched. Nothing in the app is stubbed — `cacheeMaintenant`,
   * the park, the listener and `reprendreSuivi` are all the shipped code.
   */
  const cacher = async (hidden: boolean): Promise<void> => {
    await page.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', { value: h ? 'hidden' : 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  };

  const wire = await scriptService(page, {
    orderStates: ['confirmed'],
    marques: [{}, { acceptedAt: MARQUES_ARRIVEE.acceptedAt }],
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  await expect.poll(() => wire.orderReads.length, { timeout: 20_000 }).toBeGreaterThan(1);

  // ── THE PHONE GOES IN THE POCKET ────────────────────────────────────────
  await cacher(true);
  // One read may already have been in flight or armed when she locked it; let
  // that settle, then measure a window in which NOTHING may be spent.
  await page.waitForTimeout(3_000);
  const enPoche = wire.orderReads.length;
  await page.waitForTimeout(30_000);
  expect(
    wire.orderReads.length,
    'the watch kept polling while the page was hidden — this is her paid data in a pocket',
  ).toBe(enPoche);

  // ── SHE LOOKS AGAIN ─────────────────────────────────────────────────────
  // Immediately, because the whole point of sleeping is that the screen is
  // CURRENT the instant she looks; waiting out a rung first would show her a
  // stale step and prove the sleep was a downgrade.
  await cacher(false);
  await expect
    .poll(() => wire.orderReads.length, { timeout: 5_000 })
    .toBeGreaterThan(enPoche);
  // …and it is a WATCH she came back to, not a single read: the ladder resumed.
  const auRetour = wire.orderReads.length;
  await expect.poll(() => wire.orderReads.length, { timeout: 40_000 }).toBeGreaterThan(auRetour);
});

test('SUIVI-VIVANT · a link that will not answer STOPS the watch and gives her the control back', async ({ page }) => {
  test.setTimeout(120_000);
  /**
   * THIS IS THE VERIFIER'S BLOCKER, DRIVEN. Making the ladder infinite also
   * deleted the only `suiviRelance = true`, so « Vérifier à nouveau » could no
   * longer render — and C7's other controls are all gated on facts a failing
   * read never delivers. A dead link therefore left her on a frozen screen with
   * nothing to press, while the phone spent a request every twenty seconds on
   * paid data. The founder's original bug, in a worse dress, caused by its fix.
   */
  const wire = await scriptService(page, { orderStates: ['confirmed'], marques: [{}] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();

  // The order exists; NOW every subsequent read dies on the wire — counted,
  // because an aborted read never reaches the scripted service's own log.
  let echecs = 0;
  await page.route('**/checkout/order/**', (route) => {
    echecs += 1;
    return route.abort('failed');
  });

  // A run of refusals stops the automatic ladder; the page says the service
  // is out of reach, and her own control is on it (REDESIGN-R4 B43/B57: it
  // now stands for the whole live delivery, so it is there from the start).
  await expect(page.locator('[data-role="suivi-hors-portee"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-action="verifier-suivi"]')).toBeEnabled();
  await expect.poll(() => echecs, { timeout: 60_000 }).toBeGreaterThanOrEqual(3);

  // AND THE POLLING ACTUALLY STOPPED. This is the half a « the button is
  // there » assertion cannot see: an infinite ladder would keep spending her
  // data behind the very control that says it is her choice now.
  const arrete = echecs;
  await page.waitForTimeout(25_000);
  expect(echecs, 'the watch kept polling a dead link behind her back').toBe(arrete);

  // A FAILED READ IS STILL NOT A FAILED DELIVERY — the timeline keeps every
  // proven step and says only that the network is missing.
  const texte = (await stage(page)).replace(/\s+/g, ' ');
  expect(texte).not.toContain('livrée');

  // Her tap is answered: the link comes back, exactly one read goes out, and
  // the honest « we cannot reach the service » note clears.
  await page.unroute('**/checkout/order/**');
  const lues = wire.orderReads.length;
  await page.locator('[data-action="verifier-suivi"]').click();
  await expect.poll(() => wire.orderReads.length, { timeout: 15_000 }).toBe(lues + 1);
  await expect(page.locator('[data-role="suivi-hors-portee"]')).toHaveCount(0);
});

test('SUIVI-VIVANT · « Ma commande » over a LIVE flow strands no orphan — the superseded watch stops', async ({ page }) => {
  test.setTimeout(240_000);
  /**
   * THE LEAK THE TEARDOWN EXISTS FOR, driven end to end. `createCliente`
   * registers a visibility listener and runs a watch that now holds for ever;
   * `main.ts`'s « Ma commande » band removes the previous instance's DOM
   * without a page reload. Before `monterCliente`, the detached instance kept
   * polling its order every rung into a container no longer in the document —
   * two immortal watches on one phone, on paid data. Nothing drove that road:
   * the existing re-entry test does a full `goto`, which is a fresh document
   * and kills the old watch for free.
   *
   * Here both instances share ONE document. The wire mints one order id per
   * checkout, so the two watches are told apart by what they ask for.
   */
  const wire = await scriptService(page, { orderStates: ['confirmed'], marques: [{}] });

  // Checkout ONE stores the order the band will reopen (ord-quote-full-1).
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });

  // Reboot the shell: the band renders over the signed flow (instance A).
  // REPRISE-PWA: the premise is a fresh visit, not a refresh — the journey
  // snapshot (sessionStorage) is ended by hand, as a closed tab ends it.
  await page.evaluate(() => sessionStorage.removeItem('sp-reprise:v1'));
  await page.goto(ENTRY);
  await page.locator('[data-role="ma-commande"]').waitFor();

  // Instance A buys AGAIN in the same document and tracks ord-quote-full-2.
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  const lit2 = () => wire.orderReads.filter((id) => id === 'ord-quote-full-2').length;
  const lit1 = () => wire.orderReads.filter((id) => id === 'ord-quote-full-1').length;
  await expect.poll(lit2, { timeout: 20_000 }).toBeGreaterThan(0);

  // She taps « Ma commande »: instance A's DOM goes, instance B mounts — SAME
  // document, no reload. This is the exact road that used to leak.
  await page.locator('[data-role="ma-commande"]').click();
  await page.locator('[data-screen="C7"]').waitFor();

  // Instance B is ALIVE: the stored order's reads flow.
  const avantB = lit1();
  await expect.poll(lit1, { timeout: 20_000 }).toBeGreaterThan(avantB);

  // And instance A is DEAD. One in-flight read may still land; after a settle,
  // a 25 s window — early rungs AND the held 20 s one — must add NOTHING.
  await page.waitForTimeout(3_000);
  const orphelin = lit2();
  await page.waitForTimeout(25_000);
  expect(
    lit2() - orphelin,
    'the superseded instance is still polling its order — the orphan watch is back',
  ).toBe(0);
});

/* ══════════════════════════════════════════════════════════════════════════ *
 *  REPRISE-PWA + CODE-VISIBLE (founder, 2026-08-13):
 *  « when i refresh at any step it always takes me back to the initial payment
 *  screen commander like a new produt order to buy again. and when i am on the
 *  suivi screen i can not go back to the previous screen to see the code to
 *  give the rider. »
 *
 *  Written RED FIRST, against the shipped bundle, before the fix — each one
 *  reproduces one of his two sentences in a real browser.
 * ══════════════════════════════════════════════════════════════════════════ */

test('REPRISE · un rechargement au milieu du parcours garde sa place', async ({ page }) => {
  await scriptService(page);
  await askForPrice(page);
  await toPayer(page, 'A'); // C5, mode A chosen — a mid-journey step with a choice made

  await page.reload();

  // RED today: the flow remounts at C1 — « like a new product order to buy again ».
  await page.locator('[data-screen="C5"]').waitFor({ timeout: 15_000 });
  // …and her CHOICE is intact: the CTA is the live « Payer », not the unchosen state.
  const cta = await page.locator('[data-action="payer"]').innerText();
  expect(cta).toContain('Payer');
  expect(cta).not.toContain('Choisissez pour continuer');
});

test('REPRISE · un rechargement après paiement retombe sur sa commande', async ({ page }) => {
  test.setTimeout(120_000);
  const wire = await scriptService(page, { orderStates: ['confirmed'], marques: [MARQUES_ARRIVEE], codeRemise: '654321' });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();

  // ── the refresh, on the tracking ──────────────────────────────────────────
  await page.reload();
  // RED today: C1 renders and the order is nowhere on screen.
  await page.locator('[data-screen="C7"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('.cl-cmd')).toHaveText('Réf. EFULL1');
  // …and the delivery watch is LIVE again: reads keep flowing to the service.
  // (This is the assertion the « resume skips the watch restart » mutation —
  // the e6bcc54 class — must turn red: a resumed C7 with a dead watch renders
  // and never reads.)
  const apresRecharge = wire.orderReads.length;
  await expect.poll(() => wire.orderReads.length, { timeout: 20_000 }).toBeGreaterThan(apresRecharge);

  // ── the refresh, on the code screen ───────────────────────────────────────
  await page.locator('[data-action="voir-code"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="voir-code"]').click();
  await page.locator('[data-role="code-revele"]').waitFor({ timeout: 10_000 });
  await page.reload();
  await page.locator('[data-screen="C9"]').waitFor({ timeout: 15_000 });
  // The code is BACK — and it is the REMISE ROUTE'S answer, never a stored
  // byte: nothing in the tab's storage may carry it.
  await page.locator('[data-role="code-revele"]').waitFor({ timeout: 15_000 });
  expect((await stage(page)).replace(/\s+/g, ' ')).toContain('654 321');
  const stocke = await page.evaluate(() =>
    JSON.stringify(Object.keys(sessionStorage).map((k) => [k, sessionStorage.getItem(k)])),
  );
  expect(stocke, 'the drop code was persisted on the phone').not.toContain('654321');
  // PRIVEE-APRES-CONFIRMATION (AUDIT-SHOP-2 F-58) — nor her NUMBER: once the
  // operator confirmed, the order holds her contact and the tab's snapshot
  // stops carrying it for the rest of the delivery. Real sessionStorage, real
  // build: the snapshot is still there (the refresh above resumed on it) and
  // it names the order, not her.
  expect(stocke, 'the snapshot still exists — the refresh resumed on it').toContain('sp-reprise:v1');
  expect(stocke, 'her number persisted on the phone for the whole delivery').not.toContain('70 12 34 56');
  expect(stocke, 'her number persisted on the phone (digits without spaces)').not.toContain('70123456');
  // ═══ AND THE C9-RESUME RESTARTS THE WATCH TOO (verifier MAJOR, 2026-08-13:
  // deleting demarrerSuivi() from THIS resume branch left the whole suite
  // green — the code re-showed via demanderLeCode alone while the delivery
  // watch stayed dead, the e6bcc54 class on the reload road: `livree` would
  // never arrive and the code screen would sit there past the delivery). ═══
  const apresRechargeC9 = wire.orderReads.length;
  await expect
    .poll(() => wire.orderReads.length, { timeout: 20_000 })
    .toBeGreaterThan(apresRechargeC9);
});

test('REPRISE · the same link again: in the same tab her order goes on, in a new tab it sells a second one, her first order still one tap away', async ({ page, context }) => {
  test.setTimeout(120_000);
  // The founder's ruling is a REFRESH's (2026-08-13): the journey belongs to
  // its tab. A new tab is a new visit, so the link sells again.
  await scriptService(page, { orderStates: ['confirmed'], marques: [MARQUES_ARRIVEE] });
  await commanderEnEntier(page);
  await page.goto(ENTRY);
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('[data-action="commander"]')).toHaveCount(0);

  const onglet = await context.newPage();
  await scriptService(onglet, { orderStates: ['confirmed'], marques: [MARQUES_ARRIVEE] });
  await onglet.goto(ENTRY);
  await onglet.locator('[data-screen="C1"]').waitFor();
  await expect(onglet.locator('[data-action="commander"]')).toBeEnabled();
  await onglet.locator('[data-role="ma-commande"]').click();
  await onglet.locator('[data-screen="C7"]').waitFor({ timeout: 15_000 });
  await expect(onglet.locator('.cl-cmd')).toHaveText('Réf. EFULL1');
});

test('REPRISE · un rechargement pendant le paiement re-demande la vérité au serveur', async ({ page }) => {
  test.setTimeout(120_000);
  /**
   * THE LIKELIEST REAL REFRESH (verifier MAJOR, 2026-08-13 — correct in code,
   * held by nothing): she pays, the screen waits on the provider, and she
   * refreshes. The resume must land on the WAITING screen — never a resumed
   * « paid » — and the confirmation may arrive ONLY through reads made after
   * the reload. The service answers pending twice, then confirmed, so a
   * snapshot that trusted its own memory would claim a state the server had
   * not yet said.
   *
   * BANDE-PAYEE: the reloaded shell asks once whether the kept order was paid
   * (its « Ma commande » band waits for that word), so the script carries one
   * more « pending » for that read.
   */
  const wire = await scriptService(page, {
    orderStates: ['pending', 'pending', 'pending', 'confirmed'],
    marques: [MARQUES_ARRIVEE],
    codeRemise: '654321',
  });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 15_000 });

  await page.reload();
  // The resume lands on C6 WAITING — in-flight is never resumed as paid.
  await page.locator('[data-screen="C6"]').waitFor({ timeout: 15_000 });
  expect((await stage(page)).replace(/\s+/g, ' ')).not.toContain('confirmée');
  // …and the truth arrives through POST-reload reads: the watch re-asks until
  // the service itself says confirmed, and only then does the screen move.
  const lecturesAvant = wire.orderReads.length;
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 20_000 });
  expect(
    wire.orderReads.length,
    'the confirmation must come from a read made AFTER the reload — never from the snapshot',
  ).toBeGreaterThan(lecturesAvant);
});

test('CODE-VISIBLE · depuis le suivi, le code reste à portée', async ({ page }) => {
  test.setTimeout(120_000);
  // THE ARRIVAL FACT LAGS — the rider is at her door, « Je suis arrivé » has
  // not landed yet. The reads carry no arrivedAt until she has opened her
  // code; only then does it exist. The remise route stays arrival-gated
  // throughout (the service's own bound). Held by the walk, not by a count of
  // reads: under load the arrival landed between her finger going down and
  // coming up on « Voir mon code », the button moved under it, and the tap
  // did nothing.
  const marques: Array<Record<string, unknown>> = [
    {},
    { acceptedAt: MARQUES_ARRIVEE.acceptedAt },
    { acceptedAt: MARQUES_ARRIVEE.acceptedAt, readyAt: MARQUES_ARRIVEE.readyAt, departedAt: MARQUES_ARRIVEE.departedAt },
  ];
  const wire = await scriptService(page, { orderStates: ['confirmed'], marques, codeRemise: '654321' });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await page.locator('[data-screen="C7"]').waitFor();

  // WITHOUT the arrival fact, « Voir mon code » is offered. RED today: the
  // arrivedAt gate withholds it, and she is locked out of her own code at the
  // exact moment the rider is standing in front of her.
  const voir = page.locator('[data-action="voir-code"]');
  await voir.waitFor({ timeout: 4_000 });
  // She taps a screen that has settled: the first tracking reads write the
  // « Dernière actualisation » line and the steps' times above her buttons,
  // and on a slower machine that moved « Voir mon code » 58 px while the
  // driver's finger was down — it lifted on « Actualiser le suivi », and C9
  // never came. The three marks before the arrival are all on screen first.
  await expect(page.locator('[data-role="heure-etape"]')).toHaveCount(3, { timeout: 15_000 });
  await page.locator('[data-role="derniere-lecture"]').waitFor();
  // …and the arrival fact has genuinely NOT landed at this moment.
  expect(await page.locator('.cl-tl-t-now').innerText()).not.toBe('À votre porte');

  // Present AND pressable AND wired: the tap lands on the code screen, alive.
  await voir.click();
  await page.locator('[data-screen="C9"]').waitFor();
  // Before the service hands the code over, the screen says so honestly —
  // the client cannot reveal what the remise route has not answered.
  await expect(page.locator('[data-role="code-cache"]')).toBeVisible();
  // The watch is STILL RUNNING on the code screen: the arrival fact lands,
  // the code is fetched from the remise route, and it appears under her eyes.
  marques.push(MARQUES_ARRIVEE);
  await page.locator('[data-role="code-revele"]').waitFor({ timeout: 45_000 });
  expect((await stage(page)).replace(/\s+/g, ' ')).toContain('654 321');

  // …and back on the suivi, the watch survives the return (the four questions:
  // the tree lived, the action moved her, and the next step stays reachable).
  await page.locator('[data-action="retour-c7"]').click();
  await page.locator('[data-screen="C7"]').waitFor();
  const avantRetour = wire.orderReads.length;
  await expect.poll(() => wire.orderReads.length, { timeout: 30_000 }).toBeGreaterThan(avantRetour);
});

test('REPERE-AUDIO-REEL · a LOST note gets its sentence — the diagnostic hole the founder hit is closed', async ({ page }) => {
  // The service says the note could not be kept (`noteVocale: 'perdue'`).
  // Before this test's line existed, NOTHING anywhere said so — the founder
  // stood at Terminées wondering whether the note was never sent or died on
  // the media hop. Now the buyer's own screen says it, once, calmly.
  await scriptService(page, { orderStates: ['payment_pending'], noteVocale: 'perdue' });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie');
  await page.locator('[data-action="voix-ouvrir"]').click();
  await page.locator('[data-action="voix-demarrer"]').click();
  await page.locator('[data-action="voix-arreter"]').waitFor();
  await page.waitForTimeout(600);
  await page.locator('[data-action="voix-arreter"]').click();
  await page.locator('[data-role="voice-recorded"]').waitFor();
  await page.locator('[data-action="voix-garder"]').click();
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });
  await expect(page.locator('main.cl-root')).toContainText('Votre note vocale n’a pas pu être gardée');
  // …and the honest half-sentence beside it: her written repère DID travel.
  await expect(page.locator('main.cl-root')).toContainText('Votre repère écrit est bien transmis');
});

/* ═══ GEO-ACHAT-1/2 — HER PIN, DRIVEN (founder: « GO » + the 2026-08-31 map
 * order). The REAL Geolocation API under Playwright's grant: the capture now
 * lands on the CARTE face — a real map asking « est-ce bien ici ? » — and
 * ONLY « Confirmer » keeps the pin, with its consent sentence. Annuler is a
 * full answer, RETIRER is total, and the create carries the EXACT bytes the
 * device produced — never without her word. The map's TILES are deliberately
 * BLOCKED in this walk: a map that cannot load must never block the confirm
 * (offline honesty — her position is the fix, not the tiles). The denied
 * road is walked beside it: the honest face, the road still open, no pin key
 * on the wire. (SE-I07 upstream: supporting evidence, never proof.) */

/** GEO-CARTE-PRO — one drag of the town under the fixed pin: press at the
 *  view's centre, pull by (dx, dy), release. The commit math is the app's
 *  own module, so the walks can name the EXPECTED coordinates by value. */
async function glisserCarte(page: Page, dx: number, dy: number): Promise<void> {
  const bb = await page.locator('[data-role="geo-vue"]').boundingBox();
  if (bb === null) throw new Error('geo-vue introuvable');
  const cx = bb.x + bb.width / 2;
  const cy = bb.y + bb.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy, { steps: 4 });
  await page.mouse.up();
}

/** The centre a finished (dx, dy) drag must commit, to the app's own 1e-6
 *  rounding — the map slid means the centre moved the OTHER way. */
function centreApresGlisse(depuis: { lat: number; lng: number }, dx: number, dy: number): { lat: number; lng: number } {
  const c = geoVersMonde(depuis.lat, depuis.lng, GEO_ZOOM);
  const g = mondeVersGeo(c.x - dx, c.y - dy, GEO_ZOOM);
  return { lat: Math.round(g.lat * 1e6) / 1e6, lng: Math.round(g.lng * 1e6) / 1e6 };
}

test('GEO-ACHAT-2 · the map asks, she answers — Annuler keeps nothing, Confirmer keeps the pin, RETIRER total, the exact bytes on the create', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.371532, longitude: -1.519931, accuracy: 12 });
  // The dead-map road, on purpose: no tile ever loads, the buttons must.
  await page.route('**://www.openstreetmap.org/**', (r) => r.abort());
  await page.route('**://tile.openstreetmap.org/**', (r) => r.abort());
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();

  // The tap opens the MAP, centred on her fix — nothing is kept yet. The
  // sheet speaks the candidate's coordinates, five decimals.
  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-role="geo-carte"]').waitFor();
  await expect(page.locator('[data-role="geo-coords"]')).toHaveText('12.37153, -1.51993');

  // « Annuler » is a full answer: the quiet offer returns, no pin exists.
  await page.locator('[data-action="geo-carte-annuler"]').click();
  await page.locator('[data-action="geo-demander"]').waitFor();
  await expect(page.locator('[data-role="geo-done"]')).toHaveCount(0);

  // She asks again and CONFIRMS — the kept face, its consent sentence verbatim.
  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-action="geo-confirmer"]').click();
  await page.locator('[data-role="geo-done"]').waitFor();
  await expect(page.locator('[data-role="geo-done"]')).toContainText('Position ajoutée. Le point exact va à l’équipe Séra et à votre livreur. Son appli de cartes peut s’en servir.');

  // RETIRER is total — the quiet offer returns, and she can change her mind back.
  await page.locator('[data-action="geo-retirer"]').click();
  await page.locator('[data-action="geo-demander"]').waitFor();
  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-action="geo-confirmer"]').click();
  await page.locator('[data-role="geo-done"]').waitFor();

  await page.locator('[data-action="quartier-ouvrir"]').click();

  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();

  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  // THE WIRE: the pin rides INSIDE the contact — exact keys, exact bytes, no
  // amount anywhere near it.
  const body = wire.orders[0]!.body;
  expect(Object.keys(body).sort()).toEqual(['commandId', 'contact', 'holderRef', 'quoteId']);
  const contact = body['contact'] as Record<string, unknown>;
  expect(Object.keys(contact).sort()).toEqual(['phone', 'pin', 'quartier', 'repere']);
  expect(contact['pin']).toEqual({ lat: 12.371532, lng: -1.519931, accuracy: 12 });
});

test('QUARTIER-CHOISI · picking folds the field into one row; CHANGER reopens the sheet with her chip pressed; the SECOND choice rides the wire', async ({ page }) => {
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();

  // Untouched: one labelled field that opens the list (B29), no folded row,
  // and no list on the page itself (B30 is a sheet).
  await expect(page.getByLabel('Quartier', { exact: true })).toBeVisible();
  await expect(page.locator('[data-action="quartier-ouvrir"]')).toBeVisible();
  await expect(page.locator('[data-role="zone-choisie"]')).toHaveCount(0);
  await expect(page.locator('[data-role="quartier-chips"]')).toHaveCount(0);

  // She picks in the sheet and confirms — the field folds, as ordered: one
  // calm row with her quartier and CHANGER, no field, no cloud.
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await expect(page.locator('[data-role="feuille"]')).toHaveCount(0);
  await expect(page.locator('[data-role="zone-choisie"]')).toContainText('Gounghin');
  await expect(page.locator('[data-action="zone-changer"]')).toBeVisible();
  await expect(page.locator('[data-role="quartier-filtre"]')).toHaveCount(0);
  await expect(page.locator('[data-role="quartier-chips"]')).toHaveCount(0);

  // CHANGER brings the list back, her chip still pressed — the choice
  // already made is never lost while she looks for a better one.
  await page.locator('[data-action="zone-changer"]').click();
  await expect(page.locator('[data-role="quartier-filtre"]')).toBeVisible();
  await expect(page.locator('[data-action="zone"][data-zone="Gounghin"]')).toHaveClass(/cl-chip-on/);
  await expect(page.locator('[data-action="zone"][data-zone="Gounghin"]')).toHaveAttribute('aria-pressed', 'true');

  // A second pick folds it again — and it is the SECOND choice that rides.
  await page.locator('[data-action="zone"][data-zone="Pissy"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await expect(page.locator('[data-role="zone-choisie"]')).toContainText('Pissy');
  await expect(page.locator('[data-role="quartier-filtre"]')).toHaveCount(0);

  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  expect(wire.quotes[0]!['zoneTo']).toBe('Pissy, Ouagadougou');
  const contact = wire.orders[0]!.body['contact'] as Record<string, unknown>;
  expect(contact['quartier']).toBe('Pissy');
  expect(JSON.stringify(contact)).not.toContain('Gounghin');
});

test('GEO-CARTE-PRO · she DRAGS the town under the pin: the coordinates follow her hand, the viseur undoes, and the create carries the DRAGGED point — accuracy left behind', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.371532, longitude: -1.519931, accuracy: 12 });
  // Tiles blocked on purpose, again: the DRAG must work on the calm ground
  // too — her hand's point is the fix, never the pixels under it.
  await page.route('**://www.openstreetmap.org/**', (r) => r.abort());
  await page.route('**://tile.openstreetmap.org/**', (r) => r.abort());
  // TUILES-PROXY (AUDIT-SHOP-2 F-24) — WHERE HER PHONE ASKS FOR THE MAP. Every
  // request the page makes is recorded; the tile host stays aborted above (a
  // request there would be both aborted AND counted); our Worker's proxy path
  // is served a one-pixel PNG so the tiles really load. What the walk holds:
  // the tiles are asked of OUR base in the proxy's own shape, and not one
  // request leaves for OpenStreetMap.
  const tuilesDemandees: string[] = [];
  const versOsm: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (/openstreetmap\.org/.test(u)) versOsm.push(u);
    if (/\/tiles\//.test(u)) tuilesDemandees.push(u);
  });
  await page.route('**/tiles/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(PNG_1PX, 'base64') }));
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-role="geo-carte"]').waitFor();
  await expect(page.locator('[data-role="geo-coords"]')).toHaveText('12.37153, -1.51993');
  await expect.poll(() => tuilesDemandees.length, { message: 'the map asked for no tile at all' }).toBeGreaterThan(0);
  for (const u of tuilesDemandees) {
    expect(u, 'a tile asked outside the proxy shape on OUR base').toMatch(/^http:\/\/127\.0\.0\.1:9099\/api\/tiles\/17\/\d+\/\d+\.png$/);
  }
  expect(versOsm, 'her phone spoke to OpenStreetMap').toEqual([]);
  // …and the tiles the proxy answered are ON the screen and LOADED — a
  // decoded pixel, not merely an <img> not yet errored (`monterCarteVue`
  // drops a tile that errors; an appended node counts before either event).
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLImageElement>('[data-role="geo-tuiles"] img')].filter((i) => i.complete && i.naturalWidth > 0).length,
      ),
    )
    .toBeGreaterThan(0);

  // One drag — the sheet's coordinates must become EXACTLY the app's own
  // inverse-Mercator of her hand's offset (the module computes the
  // expectation, the walk holds the screen to it).
  const apres1 = centreApresGlisse({ lat: 12.371532, lng: -1.519931 }, -120, 60);
  await glisserCarte(page, -120, 60);
  await expect(page.locator('[data-role="geo-coords"]')).toHaveText(`${apres1.lat.toFixed(5)}, ${apres1.lng.toFixed(5)}`);

  // The viseur undoes her drags: back to the CAPTURED fix, by value.
  await page.locator('[data-action="geo-recentrer"]').click();
  await expect(page.locator('[data-role="geo-coords"]')).toHaveText('12.37153, -1.51993');

  // A MICRO-PRESS (3 px — a tap, not a drag) commits nothing AND the readout
  // returns to the standing candidate (verifier MINORs 1+2: the tap rule was
  // implemented but driven nowhere, and the readout kept speaking the drifted
  // point the confirm would never keep). The wire-level half of the proof is
  // below: the next drag's expectation starts from the UNMOVED fix, so a
  // micro-press that committed would red the byte-exact create assert.
  await glisserCarte(page, -3, 0);
  await expect(page.locator('[data-role="geo-coords"]')).toHaveText('12.37153, -1.51993');

  // She drags again — a different pull — and CONFIRMS this one.
  const apres2 = centreApresGlisse({ lat: 12.371532, lng: -1.519931 }, 90, -140);
  await glisserCarte(page, 90, -140);
  await expect(page.locator('[data-role="geo-coords"]')).toHaveText(`${apres2.lat.toFixed(5)}, ${apres2.lng.toFixed(5)}`);
  await page.locator('[data-action="geo-confirmer"]').click();
  await page.locator('[data-role="geo-done"]').waitFor();

  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  // THE WIRE: the DRAGGED point, byte for byte — and NO accuracy key: the
  // sensor's ±12 m described its fix, never the point her hand chose.
  const contact = wire.orders[0]!.body['contact'] as Record<string, unknown>;
  expect(contact['pin']).toEqual({ lat: apres2.lat, lng: apres2.lng });
  expect(JSON.stringify(contact)).not.toContain('accuracy');
});

test('GEO-ACHAT-2 · the PHONE-ONLY road: confirmed position + number, no quartier, no repère — and no fabricated byte anywhere', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.371532, longitude: -1.519931, accuracy: 12 });
  await page.route('**://www.openstreetmap.org/**', (r) => r.abort());
  await page.route('**://tile.openstreetmap.org/**', (r) => r.abort());
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();

  // She confirms her position and touches NOTHING else.
  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-action="geo-confirmer"]').click();
  await page.locator('[data-role="geo-done"]').waitFor();
  // What-happens-next is stated on the kept face…
  await expect(page.locator('[data-role="geo-allege"]')).toContainText('Votre numéro suffit pour continuer.');
  // …and the number is STILL required: the pin alone opens nothing.
  await expect(page.locator('[data-action="continuer-c3"]')).toBeDisabled();

  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await expect(page.locator('[data-action="continuer-c3"]')).toBeEnabled();
  await page.locator('[data-action="continuer-c3"]').click();

  // The récap says the truth — her position, never an invented « GOUNGHIN ».
  await page.locator('[data-role="recap-gps"]').waitFor();
  await expect(page.locator('[data-role="recap-gps"]')).toContainText('Position GPS');
  await expect(page.locator('[data-role="recap-gps"]')).toContainText('Ajoutée');
  await expect(page.locator('[data-role="recap-quartier"]')).toHaveCount(0);
  await expect(page.locator('[data-role="recap-adresse"]')).not.toContainText('Gounghin');

  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  // THE PRICE was asked for the BARE CITY — same tariff row, no quartier named.
  expect(wire.quotes[0]!['zoneTo']).toBe('Ouagadougou');
  // THE WIRE: phone + pin, and the empty fields ride EMPTY — nothing invented.
  const contact = wire.orders[0]!.body['contact'] as Record<string, unknown>;
  expect(Object.keys(contact).sort()).toEqual(['phone', 'pin', 'quartier', 'repere']);
  expect(contact['phone']).toBe('70 12 34 56');
  expect(contact['quartier']).toBe('');
  expect(contact['repere']).toBe('');
  expect(contact['pin']).toEqual({ lat: 12.371532, lng: -1.519931, accuracy: 12 });
});

test('GEO-ACHAT-2 · ANNULER reaches the wire on C3 too: the create after « ce n\'est pas là » carries not one pin byte', async ({ page, context }) => {
  // The consent seam, driven on the checkout as on the liste (the verifier's
  // finding named this twin): after Annuler the standing road applies and
  // the contact must ride pin-free — face and wire never disagreeing.
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.371532, longitude: -1.519931, accuracy: 12 });
  await page.route('**://www.openstreetmap.org/**', (r) => r.abort());
  await page.route('**://tile.openstreetmap.org/**', (r) => r.abort());
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();

  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-role="geo-carte"]').waitFor();
  await page.locator('[data-action="geo-carte-annuler"]').click();
  await page.locator('[data-action="geo-demander"]').waitFor();

  await page.locator('[data-action="quartier-ouvrir"]').click();

  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();

  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  const contact = wire.orders[0]!.body['contact'] as Record<string, unknown>;
  expect(Object.keys(contact).sort()).toEqual(['phone', 'quartier', 'repere']);
  expect(JSON.stringify(wire.orders[0]!.body)).not.toContain('12.371532');
});

test('GEO-ACHAT-1 · a REFUSED position gates nothing — the honest face, the road open, no pin on the wire', async ({ page }) => {
  // THE ONE NATIVE DOUBLE OF THIS WALK, its bound stated: headless Chromium
  // has no reliable « she tapped non » knob (an ungranted permission may deny
  // at once or hang to the 10 s timeout — it did both on this very board), so
  // the REFUSAL case replaces getCurrentPosition with an immediate
  // PERMISSION_DENIED errback. It doubles the BROWSER's answer and nothing
  // else — no app code is stubbed, and the granted road above drives the
  // fully real API. This walk may never claim anything about the browser's
  // real permission UI.
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, err) => {
      err?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
    };
  });
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();

  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-role="geo-refus"]').waitFor({ timeout: 15_000 });
  // B33 — the fact named, the written road offered, and a way to ask again.
  await expect(page.locator('[data-role="geo-refus"]')).toContainText('Position non disponible.');
  await expect(page.locator('[data-role="geo-refus"]')).toContainText('Vous pouvez indiquer votre quartier et un repère.');
  await expect(page.locator('[data-role="geo-refus"] [data-action="geo-demander"]')).toHaveText('Réessayer');

  // The four questions end here: the tree stands, and she REACHES THE NEXT
  // STEP with her written address alone.
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });

  const contact = wire.orders[0]!.body['contact'] as Record<string, unknown>;
  expect(Object.keys(contact).sort()).toEqual(['phone', 'quartier', 'repere']);
});

test('GEO-ACHAT-1 · a fix landing AFTER she moved on is DROPPED — no pin without the consent sentence on screen (verifier MAJOR-1)', async ({ page }) => {
  // The deferred variant of the ONE native double, bound stated as before:
  // getCurrentPosition hands its success callback to the test instead of
  // answering, so the fix can be fired at a chosen LATER moment. Only the
  // browser API is doubled; no app code is stubbed.
  await page.addInitScript(() => {
    (window as unknown as { __geoLate: unknown }).__geoLate = null;
    navigator.geolocation.getCurrentPosition = (ok) => {
      (window as unknown as { __geoLate: unknown }).__geoLate = ok;
    };
  });
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();

  // She starts a capture, then leaves for the price without waiting for it.
  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-role="geo-cours"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });

  // The fix lands NOW — on a screen where the consent sentence cannot show
  // and RETIRER cannot be reached. It must go nowhere.
  await page.evaluate(() => {
    const ok = (window as unknown as { __geoLate: ((pos: unknown) => void) | null }).__geoLate;
    ok?.({ coords: { latitude: 12.3, longitude: -1.5, accuracy: 8 }, timestamp: 0 });
  });

  // Back on C3 the face is the QUIET OFFER — never a phantom search, never a
  // kept pin she was not shown. (C4 offers the retour twice — the round back
  // and « Modifier mon adresse » — one road, first affordance.)
  await page.locator('[data-action="retour-c3"]').first().click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="geo-demander"]').waitFor();

  // And the create carries NO pin: consent unspoken is a pin unsent.
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });
  const contact = wire.orders[0]!.body['contact'] as Record<string, unknown>;
  expect(Object.keys(contact).sort()).toEqual(['phone', 'quartier', 'repere']);
});

/* ═══ COPIE-ACCES-1 (AUDIT-4 A-03) — the price moved while her page was open ═══
 * Since CHANGER-MARGE-1 a seller can re-sign her price while a buyer sits on
 * the page. The quote is the truth; the delivery step now says, in figures,
 * that it differs from what the page showed — before she chooses how to pay. */
test('A-03 — a quote above the page price is said on the delivery step, with both figures; she can still go on', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
  await scriptService(page, { produitDevis: 12_400 });
  await askForPrice(page);
  const note = page.locator('[data-screen="C4"] [data-role="prix-change"]');
  await expect(note).toBeVisible();
  await expect(note).toContainText('12 400');
  await expect(note).toContainText('11 500');
  await page.locator('[data-action="continuer-c4"]').click();
  await expect(page.locator('[data-screen="C5"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('A-03 — CONTROL: the same price as the page says nothing', async ({ page }) => {
  await scriptService(page);
  await askForPrice(page);
  await expect(page.locator('[data-screen="C4"]')).toBeVisible();
  await expect(page.locator('[data-role="prix-change"]')).toHaveCount(0);
});

/* COPIE-ACCES-1 verifier NOTE 2 — after a reload that lands her straight back on
 * the delivery step, this visit never showed her the page's price, and the page
 * may have been re-read at a newer one: comparing the two could name a change
 * she never saw, backwards. The note speaks only of a price she was shown. */
test('A-03 — a reload that resumes on the delivery step says no price change, and she can still go on', async ({ page }) => {
  await scriptService(page, { produitDevis: 12_400 });
  await askForPrice(page);
  await expect(page.locator('[data-screen="C4"] [data-role="prix-change"]')).toBeVisible();
  await page.reload();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('[data-role="prix-change"]')).toHaveCount(0);
  // she can still go on
  await page.locator('[data-action="continuer-c4"]').click();
  await expect(page.locator('[data-screen="C5"]')).toBeVisible();
});

/* ═══ §6.1 · option B's warning says which refusal keeps the delivery fee ═══
 * The fee is kept when she refuses at the door an article that is as
 * described; an absence whose parcel goes back gives it back (the 2026-09-17
 * rule, canon §6.1). On the real-path build she chooses « Payer le produit à
 * la livraison » and reads that sentence, and her primary action still pays. */
test('§6.1 · option B warns that the fee stays only when she refuses at the door an article as described — and she can still pay', async ({ page }) => {
  await scriptService(page, { doorAvailable: true });
  await askForPrice(page);
  await toPayer(page, 'B');
  const c5 = page.locator('[data-screen="C5"]');
  await expect(c5.locator('[data-role="frais-non-remboursables"]')).toHaveText(
    'Frais de livraison non remboursables si vous refusez à la porte un article conforme.',
  );
  await expect(c5, 'no line promises to keep the fee of an absent buyer').not.toContainText('absent(e)');
  await expect(c5.locator('[data-action="payer"]'), 'her primary action').toBeEnabled();
});

/* ══════════════════════════════════════════════════════════════════════════ *
 *  RETOUR-ETAPES-1 — THE PHONE'S BACK IS EACH STEP'S OWN « RETOUR »
 *
 *  Her order's steps change in place on one address. Before, the phone's
 *  Back left the page from any of them: out to the shop, or closed outright
 *  when she came from a WhatsApp link. Now Back does what the screen's own
 *  « Retour » does, one step at a time; where the screen shows none (her
 *  payment on its way) it does nothing, and a Back pressed while her price is
 *  asked waits for her screen and is walked then.
 *
 *  Chrome skips, on Back, the history steps a page added without her touching
 *  it since her last Back — then Back leaves the page at once. These walks
 *  log every step the page adds and whether she had touched the page since
 *  her last Back; there must be none of the other kind. (Playwright's goBack
 *  goes to the previous entry itself, so only this log can see that rule.)
 * ══════════════════════════════════════════════════════════════════════════ */

async function surveillerEtapes(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __etapes: Array<{ etape: unknown; geste: boolean }> };
    w.__etapes = [];
    let geste = false;
    // Chrome's own list of the inputs that count as her touch.
    const toucher = (ev: Event): void => {
      if (!ev.isTrusted) return;
      if (ev.type === 'keydown' && (ev as KeyboardEvent).key === 'Escape') return;
      if (ev.type === 'pointerdown' && (ev as PointerEvent).pointerType !== 'mouse') return;
      if (ev.type === 'pointerup' && (ev as PointerEvent).pointerType === 'mouse') return;
      geste = true;
    };
    for (const type of ['keydown', 'mousedown', 'pointerdown', 'pointerup', 'touchend']) window.addEventListener(type, toucher, true);
    window.addEventListener('popstate', () => { geste = false; }, true);
    const pousser = history.pushState.bind(history);
    history.pushState = (etat: unknown, titre: string, url?: string | URL | null): void => {
      w.__etapes.push({ etape: (etat as { etapeCliente?: unknown } | null)?.etapeCliente, geste });
      pousser(etat, titre, url);
    };
  });
}
const etapesAjoutees = (page: Page): Promise<Array<{ etape: unknown; geste: boolean }>> =>
  page.evaluate(() => (window as unknown as { __etapes: Array<{ etape: unknown; geste: boolean }> }).__etapes.filter((e) => e.etape !== undefined));
const ecran = (page: Page, nom: string) => page.locator(`.cl-stage [data-screen="${nom}"]`);

test('RETOUR-ETAPES-1 · the phone\u2019s Back takes her order back one step at a time, as each « Retour » does, and keeps her answers', async ({ page }) => {
  await surveillerEtapes(page);
  const wire = await scriptService(page);
  await askForPrice(page);
  await toPayer(page, 'A');
  const prix = wire.quotes.length;
  await page.goBack();
  await expect(ecran(page, 'C4'), 'Back on the payment choice: her delivery').toBeVisible();
  await page.goBack();
  await expect(ecran(page, 'C3'), 'Back on her delivery: her address').toBeVisible();
  await expect(page.locator('[data-role="repere"]')).toHaveValue('Face à la pharmacie du marché');
  await expect(page.locator('[data-role="phone"]')).toHaveValue('70 12 34 56');
  await expect(page.locator('[data-action="zone-changer"]'), 'her quartier is still chosen').toBeVisible();
  await page.goBack();
  await expect(ecran(page, 'C1'), 'Back on her address: the product').toBeVisible();
  expect(wire.quotes.length, 'going back asks no new price').toBe(prix);
  // Forward again by her own taps, and the steps are there again.
  await page.locator('[data-action="commander"]').click();
  await ecran(page, 'C3').waitFor();
  await page.goBack();
  await expect(ecran(page, 'C1')).toBeVisible();
  const ajoutees = await etapesAjoutees(page);
  expect(ajoutees.length, 'the page added its steps').toBeGreaterThanOrEqual(4);
  expect(ajoutees.filter((e) => !e.geste), 'a step added without her touch since her last Back').toEqual([]);
});

test('RETOUR-ETAPES-1 · while her payment is on its way, the phone\u2019s Back does nothing: her one order lands, never a second', async ({ page }) => {
  await surveillerEtapes(page);
  const wire = await scriptService(page, { orderDelayMs: 3_000, orderStates: ['payment_pending'] });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await expect.poll(() => wire.orders.length, { timeout: 10_000 }).toBe(1);
  await page.goBack();
  await expect(page.locator('[data-screen="C5"][data-etat="envoi"]'), 'still her payment on its way').toBeVisible();
  await expect(page.locator('[data-action="choix-paiement"]')).toHaveCount(0);
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });
  expect(wire.orders, 'one order, never a second').toHaveLength(1);
  expect((await etapesAjoutees(page)).filter((e) => !e.geste)).toEqual([]);
});

test('RETOUR-ETAPES-1 · on a refusal, the phone\u2019s Back is its « Retour »: back to her address, her answers kept', async ({ page }) => {
  await surveillerEtapes(page);
  await scriptService(page, { orderRefusal: 'reservation_expired' });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-screen="REFUS"]').waitFor({ timeout: 10_000 });
  await page.goBack();
  await expect(ecran(page, 'C3')).toBeVisible();
  await expect(page.locator('[data-role="repere"]')).toHaveValue('Face à la pharmacie du marché');
  await page.goBack();
  await expect(ecran(page, 'C1')).toBeVisible();
  expect((await etapesAjoutees(page)).filter((e) => !e.geste)).toEqual([]);
});

test('RETOUR-ETAPES-1 · the map\u2019s question: the phone\u2019s Back means « Ce n\u2019est pas là », and she stays on her address', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.371532, longitude: -1.519931, accuracy: 12 });
  await page.route('**://www.openstreetmap.org/**', (r) => r.abort());
  await page.route('**://tile.openstreetmap.org/**', (r) => r.abort());
  await surveillerEtapes(page);
  await scriptService(page);
  await page.goto(ENTRY);
  await ecran(page, 'C1').waitFor();
  await page.locator('[data-action="commander"]').click();
  await ecran(page, 'C3').waitFor();
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-action="geo-demander"]').click();
  await page.locator('[data-role="geo-carte"]').waitFor();
  await page.goBack();
  await expect(page.locator('[data-role="geo-carte"]'), 'the map closed').toHaveCount(0);
  await expect(ecran(page, 'C3'), 'she stays on her address').toBeVisible();
  await expect(page.locator('[data-role="geo-done"]'), 'nothing was kept').toHaveCount(0);
  await expect(page.locator('[data-role="phone"]')).toHaveValue('70 12 34 56');
  await page.goBack();
  await expect(ecran(page, 'C1')).toBeVisible();
  expect((await etapesAjoutees(page)).filter((e) => !e.geste)).toEqual([]);
});

test('RETOUR-ETAPES-1 · on her code and door screens, the phone\u2019s Back is their « Retour »: back to her tracking', async ({ page }) => {
  test.setTimeout(120_000);
  await surveillerEtapes(page);
  await scriptService(page, { orderStates: ['confirmed'], marques: [MARQUES_ARRIVEE], codeRemise: '482615' });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="confirmee"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="suivre"]').click();
  await ecran(page, 'C7').waitFor();
  // Tap only once the tracking's first read has drawn (it moves the buttons).
  await page.locator('[data-role="derniere-lecture"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="voir-code"]').click();
  await ecran(page, 'C9').waitFor();
  await page.goBack();
  await expect(ecran(page, 'C7'), 'Back on her code: her tracking').toBeVisible();
  await page.locator('[data-role="derniere-lecture"]').waitFor({ timeout: 15_000 });
  await page.locator('[data-action="porte"]').click();
  await ecran(page, 'C8').waitFor();
  await page.goBack();
  await expect(ecran(page, 'C7'), 'Back at her door: her tracking').toBeVisible();
  expect((await etapesAjoutees(page)).filter((e) => !e.geste)).toEqual([]);
});

test('RETOUR-ETAPES-1 · a Back while her price is asked waits for her screen, then is walked: it left her address, so she stands on the product', async ({ page }) => {
  await surveillerEtapes(page);
  const wire = await scriptService(page, { quoteDelayMs: 3_000 });
  await askForPrice(page);
  await page.locator('[data-screen="squelette"]').waitFor();
  await page.goBack();
  await expect(page.locator('[data-screen="squelette"]'), 'her price is still being asked').toBeVisible();
  // Her price lands, and the Back she pressed is walked then: it left her
  // address's step, so she stands where her phone stands — on the product.
  await expect(ecran(page, 'C1'), 'her Back, walked once her screen was drawn').toBeVisible({ timeout: 15_000 });
  const prix = wire.quotes.length;
  // Forward again by her own taps, and one Back is one screen.
  await page.locator('[data-action="commander"]').click();
  await ecran(page, 'C3').waitFor();
  await page.goBack();
  await expect(ecran(page, 'C1')).toBeVisible();
  expect(wire.quotes.length, 'going back asks no new price').toBe(prix);
  expect((await etapesAjoutees(page)).filter((e) => !e.geste)).toEqual([]);
});

test('RETOUR-ETAPES-1 · a Back while her price is refreshed on her payment choice lands on her delivery once drawn, and her next Back on her address: one Back, one screen', async ({ page }) => {
  await surveillerEtapes(page);
  // Her first price dies before she pays; every price is held 3 s.
  const wire = await scriptService(page, { ttlParDevis: [700, 15 * 60_000], quoteDelayMs: 3_000 });
  await askForPrice(page);
  await toPayer(page, 'A');
  await page.waitForTimeout(1_200);
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-screen="squelette"]').waitFor();
  await page.goBack();
  await expect(page.locator('[data-screen="squelette"]'), 'her price is still being asked').toBeVisible();
  await expect(ecran(page, 'C4'), 'Back on her payment choice: her delivery, once drawn').toBeVisible({ timeout: 15_000 });
  await page.goBack();
  await expect(ecran(page, 'C3'), 'her next Back: her address, one screen').toBeVisible();
  await page.goBack();
  await expect(ecran(page, 'C1')).toBeVisible();
  expect(wire.reserves, 'nothing was held').toEqual([]);
  expect(wire.orders, 'nothing was ordered').toEqual([]);
  expect((await etapesAjoutees(page)).filter((e) => !e.geste)).toEqual([]);
});

test('RETOUR-ETAPES-1 · after a reload on her delivery, the phone\u2019s Back still goes back one step', async ({ page }) => {
  await surveillerEtapes(page);
  await scriptService(page);
  await askForPrice(page);
  await ecran(page, 'C4').waitFor({ timeout: 15_000 });
  await page.reload();
  await ecran(page, 'C4').waitFor({ timeout: 15_000 });
  await page.goBack();
  await expect(ecran(page, 'C3'), 'Back after the reload: her address').toBeVisible();
  await page.goBack();
  await expect(ecran(page, 'C1')).toBeVisible();
  expect((await etapesAjoutees(page)).filter((e) => !e.geste)).toEqual([]);
});

test('RETOUR-ETAPES-1 · a Back that jumps two steps at once (the browser\u2019s long-press list) lands two screens back', async ({ page }) => {
  await surveillerEtapes(page);
  const wire = await scriptService(page);
  await askForPrice(page);
  await toPayer(page, 'A');
  const prix = wire.quotes.length;
  await page.evaluate(() => window.history.go(-2));
  await expect(ecran(page, 'C3'), 'two steps back from the payment choice: her address').toBeVisible();
  await expect(page.locator('[data-role="repere"]')).toHaveValue('Face à la pharmacie du marché');
  await page.goBack();
  await expect(ecran(page, 'C1'), 'and one more: the product').toBeVisible();
  expect(wire.quotes.length, 'going back asks no new price').toBe(prix);
  expect((await etapesAjoutees(page)).filter((e) => !e.geste)).toEqual([]);
});

test.describe('RETOUR-ETAPES-1 · with a finger', () => {
  test.use({ hasTouch: true });
  test('her taps add the steps (a finger counts on its lift), and Back walks them back', async ({ page }) => {
    await surveillerEtapes(page);
    await scriptService(page);
    await page.goto(ENTRY);
    await ecran(page, 'C1').waitFor();
    await page.locator('[data-action="commander"]').tap();
    await ecran(page, 'C3').waitFor();
    await page.locator('[data-action="quartier-ouvrir"]').tap();
    await page.locator('[data-action="zone"][data-zone="Gounghin"]').tap();
    await page.locator('[data-action="quartier-confirmer"]').tap();
    await page.locator('[data-role="repere"]').fill('Face à la pharmacie du marché');
    await page.locator('[data-role="phone"]').fill('70 12 34 56');
    // PIN EVOLVED (DOUBLE-TAPE-1) — two fields typed take a person longer than
    // one gesture: this tap stands where « Confirmer » stood a moment before.
    await page.waitForTimeout(600);
    await page.locator('[data-action="continuer-c3"]').tap();
    await ecran(page, 'C4').waitFor({ timeout: 15_000 });
    await page.locator('[data-action="continuer-c4"]').tap();
    await ecran(page, 'C5').waitFor();
    await page.goBack();
    await expect(ecran(page, 'C4')).toBeVisible();
    await page.goBack();
    await expect(ecran(page, 'C3')).toBeVisible();
    await page.goBack();
    await expect(ecran(page, 'C1')).toBeVisible();
    const ajoutees = await etapesAjoutees(page);
    expect(ajoutees.length).toBeGreaterThanOrEqual(3);
    expect(ajoutees.filter((e) => !e.geste)).toEqual([]);
  });
});

/* ANNONCES-1 — the checkout's short notes are said out loud too: the status
 * line is on the page before the note, the note is written in it, and the
 * note she sees is hidden from the screen reader (never heard twice). */
test('ANNONCES-1 · « Votre note vocale n’a pas pu être gardée » is written in the status line that was on the page before it', async ({ page }) => {
  await scriptService(page, { orderStates: ['payment_pending'], noteVocale: 'perdue' });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  const ligne = page.locator('#sp-annonce[role="status"]');
  await expect(ligne, 'the status line is there before any note').toHaveCount(1);
  await expect(ligne).toHaveText('');
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  await page.locator('[data-role="repere"]').fill('Face à la pharmacie');
  await page.locator('[data-action="voix-ouvrir"]').click();
  await page.locator('[data-action="voix-demarrer"]').click();
  await page.locator('[data-action="voix-arreter"]').waitFor();
  await page.waitForTimeout(600);
  await page.locator('[data-action="voix-arreter"]').click();
  await page.locator('[data-role="voice-recorded"]').waitFor();
  await page.locator('[data-action="voix-garder"]').click();
  await page.locator('[data-action="continuer-c3"]').click();
  await toPayer(page, 'A');
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });
  await expect(ligne).toHaveText('Votre note vocale n’a pas pu être gardée. Votre repère écrit est bien transmis.');
  await expect(page.locator('.cl-toasts'), 'the note she sees is not read a second time').toHaveAttribute('aria-hidden', 'true');
});

/* REPERE-200-1 — her repère stops at 200 letters. Before, the field took any
 * length and her delivery screen read all of it back, but only the first 200
 * letters reached the rider. Now the field itself stops at 200, so what she
 * reads on her delivery is exactly what the rider gets. */
test('REPERE-200-1 · her repère stops at 200 letters: what she reads on her delivery is what reaches the rider', async ({ page }) => {
  const wire = await scriptService(page, { orderStates: ['payment_pending'] });
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="quartier-ouvrir"]').click();
  await page.locator('[data-action="zone"][data-zone="Gounghin"]').click();
  await page.locator('[data-action="quartier-confirmer"]').click();
  await page.locator('[data-role="phone"]').fill('70 12 34 56');
  const long = 'Après le grand marché, tournez à droite au kiosque orange, puis tout droit. '.repeat(4);
  expect(long.length).toBeGreaterThan(200);
  const champ = page.locator('[data-role="repere"]');
  await champ.focus();
  await page.keyboard.insertText(long);
  const garde = long.slice(0, 200);
  await expect(champ, 'the field stops at 200 letters').toHaveValue(garde);
  await page.locator('[data-action="continuer-c3"]').click();
  await page.locator('[data-screen="C4"]').waitFor({ timeout: 15_000 });
  await expect(page.locator('[data-role="recap-repere"] .cl-revue-v'), 'her delivery reads back what she typed').toHaveText(garde.trim());
  await page.locator('[data-action="continuer-c4"]').click();
  await page.locator('[data-action="choix-paiement"][data-mode="A"]').click();
  await page.locator('[data-action="payer"]').click();
  await page.locator('[data-etat="attente-operateur"]').waitFor({ timeout: 10_000 });
  const contact = wire.orders[0]!.body['contact'] as Record<string, unknown>;
  expect(contact['repere'], 'the rider gets exactly what she read').toBe(garde.trim());
});

test('REPERE-200-1 · on the map\u2019s sheet too, her repère stops at 200 letters', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.371532, longitude: -1.519931, accuracy: 12 });
  await page.route('**://www.openstreetmap.org/**', (r) => r.abort());
  await page.route('**://tile.openstreetmap.org/**', (r) => r.abort());
  await scriptService(page);
  await page.goto(ENTRY);
  await page.locator('[data-screen="C1"]').waitFor();
  await page.locator('[data-action="commander"]').click();
  await page.locator('[data-screen="C3"]').waitFor();
  await page.locator('[data-action="geo-demander"]').click();
  const carte = page.locator('[data-role="geo-carte"]');
  await carte.waitFor();
  const champ = carte.locator('[data-role="repere"]');
  await expect(champ, 'her repère stands in the map\u2019s sheet').toHaveCount(1);
  const long = 'Après le grand marché, tournez à droite au kiosque orange, puis tout droit. '.repeat(4);
  await champ.focus();
  await page.keyboard.insertText(long);
  await expect(champ, 'the field stops at 200 letters').toHaveValue(long.slice(0, 200));
});
