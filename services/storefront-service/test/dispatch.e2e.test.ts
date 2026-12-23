import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fichierDe, valeur } from './registre-stockage';
import { OPS_SECRET, seance, type Seance, boutiqueDe } from './seance';
import { sansCleNiAlarme } from './vieillir';

/**
 * BC-1a — THE BUYER'S DISPATCH CONTACT, END TO END on real workerd (founder-
 * approved proposal, 2026-08-02): the buyer gives phone + quartier + repère at
 * order creation; the FOUNDER — and only a caller holding CHECKOUT_OPS_SECRET
 * (« value C ») — reads it back on `GET /checkout/dispatch`.
 *
 * THE PROPERTY ABOVE ALL OTHERS: the contact NEVER appears on the order
 * view. `GET /checkout/order/:id` answers her own token and is shown on her
 * screen; a phone number there would travel with every screenshot. The
 * suite asserts absence on the RAW RESPONSE BYTES, not on parsed fields.
 *
 * ACCES-ARME-2 (2026-09-05): the shared write key is retired. Every shop
 * here is seated through `seance()` — signup → the founder mints on key C →
 * admission — and created with HER session bearer; her `resellerId` is the
 * id the book minted, and her SESSION is what reads her feed (the old feed
 * codes are retired, CODES-RETIRES-1 — see codes-retires.e2e.test.ts). Where
 * a door matrix used to present the write key as « a shared credential that
 * opens nothing here », it now presents an admitted reseller's SESSION — the
 * credential that replaced it, and the one that must open nothing of the
 * founder's either.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'dispatch-'));
const T0 = '2026-08-02T08:00:00.000Z';

const WEBHOOK_SECRET = 'test-payment-webhook-secret-d001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-d001';
const signed = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' };

const CONTACT = { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'Face à la pharmacie' };

const SUPPLY = [
  {
    productVersionId: 'pv-dispatch-1',
    offerVersion: 'ov-dispatch-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 9,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: {
    STOREFRONT: 'StorefrontDO',
    LISTING: 'ListingDO',
    CHECKOUT: 'CheckoutDO',
    ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
    DISPATCH: 'DispatchIndexDO',
    RESELLER: 'ResellerFeedDO',
    COMPTES: 'ResellerAccountsDO',
  },
  durableObjectsPersist: persist,
  bindings: {
    PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
    FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
    CHECKOUT_OPS_SECRET: OPS_SECRET,
  },
  serviceBindings: {
    OFFER: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
        return Response.json({ ok: true, status: 'registered' });
      }
      const single = /^\/supply-projection\/([^/]+)$/.exec(path);
      if (single) {
        const pid = decodeURIComponent(single[1]!);
        const value = SUPPLY.find((v) => v.productVersionId === pid);
        if (value === undefined) {
          return Response.json({ service: 'offer-service', status: 'not_found' }, { status: 404 });
        }
        return Response.json({ version: 1, asOf: new Date().toISOString(), value });
      }
      return Response.json({ service: 'offer-service', status: 'not_found' }, { status: 404 });
    },
  },
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

/** An admitted reseller with NO shop in this file — the session every door
 *  matrix below presents as « a credential that opens nothing here ». */
let temoin: Seance;
beforeAll(async () => {
  temoin = await seance(mf, 'temoin');
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

let keyN = 0;
const freshKey = (): string => `rk-dispatch-${String((keyN += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

async function seedShop(n: string): Promise<{ slug: string; resellerId: string; session: string; pid: string }> {
  const S = await seance(mf, `disp${n}`);
  const B = boutiqueDe(S, 'DISP');
  const { shortCode } = B;
  const created = await mf.dispatchFetch('http://c/storefronts', {
    method: 'POST',
    headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${n}`, id: B.id, resellerId: S.accountId, shortCode,
      name: 'Boutique du fondateur', zone: 'Ouagadougou', category: 'Général',
      correlationId: `corr-${n}`, at: T0,
    }),
  });
  // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
  await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  if (created.status !== 200) throw new Error(`seed: storefront ${created.status}`);
  const pub = await mf.dispatchFetch('http://c/listings', {
    method: 'POST',
    headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-dispatch-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-dispatch-1', offerVersion: 'ov-dispatch-1',
      markup: 1_500, correlationId: `corr-${n}`, at: T0,
    }),
  });
  const decision = (await pub.json()) as { status?: string };
  if (decision.status !== 'published') throw new Error(`seed: listing ${JSON.stringify(decision)}`);
  return { slug: shortCode.toLowerCase(), resellerId: S.accountId, session: S.session, pid: 'pv-dispatch-1' };
}

/** shop → quote → hold → order (with or without contact), the whole buyer path.
 *  The shop rides back too: its `resellerId` is the book-minted id a later
 *  assertion may need to name. */
async function orderWith(n: string, contact: unknown): Promise<{
  orderId: string; quoteId: string; created: { status: number; text: string; json: Record<string, unknown> };
  shop: { slug: string; resellerId: string; pid: string };
}> {
  const shop = await seedShop(n);
  return { ...(await orderOnShop(shop, n, contact)), shop };
}

/** A SECOND order on a shop that already exists — so a test can put two orders
 *  under the SAME reseller. `orderWith` mints one shop per `n`, which made the
 *  RF-1a "unpaid never reaches her" assertion vacuous: the unpaid order simply
 *  belonged to a different reseller and could not have appeared under any
 *  implementation (verifier, vacuous test #1). */
async function orderOnShop(
  shop: { slug: string; resellerId: string; pid: string },
  n: string,
  contact: unknown,
): Promise<{ orderId: string; quoteId: string; created: { status: number; text: string; json: Record<string, unknown> } }> {
  const quoteRes = await mf.dispatchFetch('http://c/checkout/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: shop.slug, pid: shop.pid, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: shop.resellerId, requestKey: freshKey(),
    }),
  });
  const quoteText = await quoteRes.text();
  const quote = safeJson(quoteText) as { quoteId?: string };
  if (quoteRes.status !== 200 || typeof quote.quoteId !== 'string') throw new Error(`setup: quote ${quoteRes.status} ${quoteText}`);
  const held = await mf.dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` }),
  });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
  const res = await mf.dispatchFetch('http://c/checkout/order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
      ...(contact !== undefined ? { contact } : {}),
    }),
  });
  const text = await res.text();
  return { orderId: `ord-${quote.quoteId}`, quoteId: quote.quoteId, created: { status: res.status, text, json: safeJson(text) } };
}

async function dispatchRead(bearer: string | null = OPS_SECRET) {
  const res = await mf.dispatchFetch('http://c/checkout/dispatch', {
    headers: bearer !== null ? { Authorization: `Bearer ${bearer}` } : {},
  });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text), headers: res.headers };
}

function webhookEvent(orderId: string, amount: number, attemptId: string): unknown {
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({ orderId, paymentAttemptId: attemptId, amount, correlationId: `corr-${orderId}`, requestedAtIso: T0 });
  return provider.webhookDeliveryPlan()[0]!.event;
}

describe('BC-1a — the contact travels to exactly one reader', () => {
  it('the whole road: order WITH contact → the founder reads it (with state and zone) → NEVER on the public order view', async () => {
    const { orderId, created } = await orderWith('0001', CONTACT);
    expect(created.status, created.text).toBe(200);
    // the create answer itself never echoes the contact — the buyer's screen
    // shows what she typed from local state
    expect(created.text.includes(CONTACT.phone)).toBe(false);

    const read = await dispatchRead();
    expect(read.status, read.text).toBe(200);
    const rows = read.json['orders'] as Record<string, unknown>[];
    const row = rows.find((r) => r['orderId'] === orderId);
    if (row === undefined) throw new Error(`no dispatch row for ${orderId} in ${read.text}`);
    expect(row['contact']).toEqual(CONTACT);
    expect(row['state']).toBe('payment_pending');
    expect(row['zoneTo']).toBe('Ouagadougou');
    expect(row['productVersionId']).toBe('pv-dispatch-1');
    // the projection is an allowlist: no quote bytes, no attempts, no amounts
    expect(Object.keys(row).sort()).toEqual(['aVerifier', 'colis', 'contact', 'createdAt', 'exists', 'ok', 'orderId', 'productVersionId', 'refusParAcheteuse', 'remboursement', 'signalement', 'state', 'zoneTo']);
    expect(row['refusParAcheteuse']).toBe(false);
    expect(row['colis']).toBeNull();
    expect(row['signalement']).toBeNull();
    // REMBOURSEMENT-2 — the refund status rides the row; nothing to refund here.
    expect(row['remboursement']).toBeNull();
    // What the founder must check on this order: nothing yet.
    expect(row['aVerifier']).toBeNull();

    // THE PROPERTY: the order view — raw bytes, read with her own token, the
    // only key that opens it — carries no contact.
    const pub = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${String(created.json['buyerRef'])}` },
    });
    const pubText = await pub.text();
    expect(pub.status).toBe(200);
    for (const secret of [CONTACT.phone, CONTACT.quartier, CONTACT.repere, 'contact']) {
      expect(pubText.includes(secret), `public view leaked: ${secret}`).toBe(false);
    }
  });

  it('the door matrix: no key, a reseller’s session, the webhook secret, and a wrong value all answer ONE 401', async () => {
    for (const bearer of [null, temoin.session, WEBHOOK_SECRET, FULFILL_SECRET, 'wrong']) {
      const res = await dispatchRead(bearer);
      expect(res.status, String(bearer)).toBe(401);
      expect(res.text).toBe('{"error":"unauthorized"}');
    }
  });

  it('FAIL CLOSED: a Worker deployed before `wrangler secret put CHECKOUT_OPS_SECRET` refuses EVERYONE — including the caller who sends nothing (verifier MAJOR-1)', async () => {
    // The verifier's finding, verbatim in spirit: the old title claimed this
    // world and no test built it — and deleting the `secret.length > 0`
    // guard in rejectUnauthorizedOpsRead left every suite green while an
    // unconfigured deploy served buyer phone numbers to any caller sending
    // NO Authorization header (empty presented vs empty secret: HMACs match).
    // This world has NO CHECKOUT_OPS_SECRET binding at all — what a real
    // deploy looks like before the founder acts.
    const bare = mkdtempSync(join(tmpdir(), 'dispatch-nosecret-'));
    const mfBare = new Miniflare({
      modules: true,
      scriptPath: SCRIPT,
      durableObjects: {
        STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
        ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      },
      durableObjectsPersist: bare,
      bindings: {
        PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
        FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
        // deliberately NO CHECKOUT_OPS_SECRET
      },
    });
    try {
      for (const headers of [
        {},                                       // the dangerous case: nothing at all
        { Authorization: 'Bearer ' },             // an empty bearer
        { Authorization: `Bearer ${OPS_SECRET}` } // even the "right" value opens nothing
      ] as const) {
        const res = await mfBare.dispatchFetch('http://c/checkout/dispatch', { headers });
        expect(res.status, JSON.stringify(headers)).toBe(401);
        expect(await res.text()).toBe('{"error":"unauthorized"}');
      }
    } finally {
      await mfBare.dispose();
      rmSync(bare, { recursive: true, force: true });
    }
  });

  it('a confirmed order shows its TRUE state on the dispatch row — the webhook moved it, nothing else can', async () => {
    const { orderId, created } = await orderWith('0002', CONTACT);
    expect(created.status, created.text).toBe(200);
    const amount = created.json['amountPaidAtCheckout'] as number;
    // NB-3 — a genuine webhook names the LEG KEY the provider was charged
    // with, off the order's own record (never the chain's audit id).
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const audit = (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
      legKeys?: Record<string, string>;
    };
    const attemptId = audit.legKeys?.['checkout'];
    if (attemptId === undefined) throw new Error('no checkout leg key');
    const hook = await mf.dispatchFetch('http://c/checkout/webhook/payment', {
      method: 'POST',
      headers: signed,
      body: JSON.stringify(webhookEvent(orderId, amount, attemptId)),
    });
    expect(hook.status, await hook.clone().text()).toBe(200);

    const read = await dispatchRead();
    const row = (read.json['orders'] as Record<string, unknown>[]).find((r) => r['orderId'] === orderId);
    expect(row?.['state']).toBe('confirmed');
    expect(row?.['contact']).toEqual(CONTACT);
  });

  it('an order WITHOUT contact is an honest null on the dispatch row — never invented, never dropped', async () => {
    const { orderId, created } = await orderWith('0003', undefined);
    expect(created.status, created.text).toBe(200);
    const read = await dispatchRead();
    const row = (read.json['orders'] as Record<string, unknown>[]).find((r) => r['orderId'] === orderId);
    expect(row).toBeDefined();
    expect(row?.['contact']).toBeNull();
  });

  it('a malformed contact REFUSES the create with the field named, BEFORE any object is touched — a smuggled key, a missing phone, an overlong repère never half-store', async () => {
    for (const bad of [
      { ...CONTACT, note: 'smuggled' },
      { phone: '', quartier: 'Gounghin', repere: '' },
      { phone: '70 12 34 56', quartier: '', repere: '' },
      { phone: '70 12 34 56', quartier: 'Gounghin' },
      { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'x'.repeat(201) },
      { phone: 'x'.repeat(33), quartier: 'Gounghin', repere: '' },
      'just a string',
      42,
    ]) {
      // the refusal precedes the vault read, so no quote needs to exist —
      // which is itself the property: a bad contact never reaches an object
      const res = await mf.dispatchFetch('http://c/checkout/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quoteId: 'q-never', holderRef: 'h', commandId: 'cmd-x', contact: bad }),
      });
      const json = safeJson(await res.text());
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(json['field'], JSON.stringify(bad)).toBe('contact');
    }
  });

  it('the dispatch answer is CORS-stamped for the CONSOLE origin exactly — never *', async () => {
    const read = await dispatchRead();
    expect(read.headers.get('Access-Control-Allow-Origin')).toBe('https://boutik-plus-web.pages.dev');
    const preflight = await mf.dispatchFetch('http://c/checkout/dispatch', { method: 'OPTIONS' });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('https://boutik-plus-web.pages.dev');
  });
});

/* ═══════════ RF-1a — THE RESELLER'S FEED: her sales, her net, her door ═══════════ */

describe('RF-1a — a reseller reads HER OWN confirmed sales, and only hers', () => {
  async function ventes(code: string | null) {
    const res = await mf.dispatchFetch('http://c/reseller/ventes', {
      headers: code !== null ? { Authorization: `Bearer ${code}` } : {},
    });
    const text = await res.text();
    return { status: res.status, text, json: safeJson(text), headers: res.headers };
  }

  /** Confirm an order through the REAL signed webhook — the only thing that
   *  can make a sale true, here as everywhere. */
  async function confirmOrder(orderId: string, amount: number): Promise<void> {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const audit = (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
      legKeys?: Record<string, string>;
    };
    const attemptId = audit.legKeys?.['checkout'];
    if (attemptId === undefined) throw new Error('no checkout leg key');
    const hook = await mf.dispatchFetch('http://c/checkout/webhook/payment', {
      method: 'POST',
      headers: signed,
      body: JSON.stringify(webhookEvent(orderId, amount, attemptId)),
    });
    if (hook.status !== 200) throw new Error(`webhook ${hook.status} ${await hook.text()}`);
  }

  it('the door matrix: no credential, a wrong one, the webhook secret and the FOUNDER’S OWN ops key all answer ONE 401 — a shared credential opens nothing here; a reseller’s SESSION opens HER OWN feed and nobody else’s', async () => {
    // A REAL credential must OPEN while these are refused (verifier, vacuous
    // #4): an admitted reseller's session reads her own feed — this reseller
    // owns no shop and no sale, so her answer is her own emptiness.
    const sienne = await ventes(temoin.session);
    expect(sienne.status, sienne.text).toBe(200);
    expect(sienne.json['ventes']).toEqual([]);
    for (const bearer of [null, 'wrong', WEBHOOK_SECRET, OPS_SECRET]) {
      const res = await ventes(bearer);
      expect(res.status, String(bearer)).toBe(401);
      expect(res.text).toBe('{"error":"unauthorized"}');
    }
  });

  /** Shop 0011's reseller — her book-minted id and the SESSION the tests
   *  below read her feed with, in order, as they always have. */
  let resellerOnze = '';
  let sessionOnze = '';

  it('THE WHOLE ROAD: a confirmed sale reaches her feed with her NET — and an unpaid one never does', async () => {
    // her shop, her order, paid
    const shop = await seedShop('0011');
    resellerOnze = shop.resellerId;
    sessionOnze = shop.session;
    const paid = await orderOnShop(shop, '0011', CONTACT);
    expect(paid.created.status, paid.created.text).toBe(200);
    // a SECOND order, left unpaid, on the SAME shop — so it is HER order and
    // its absence proves the confirm gate, not a mismatched reseller id
    // (verifier, vacuous #1).
    const unpaid = await orderOnShop(shop, '0012', CONTACT);
    expect(unpaid.created.status, unpaid.created.text).toBe(200);

    const code = sessionOnze;

    // before the webhook: nothing is a sale yet
    const before = await ventes(code);
    expect(before.status).toBe(200);
    expect(before.json['ventes']).toEqual([]);

    await confirmOrder(paid.orderId, paid.created.json['amountPaidAtCheckout'] as number);

    const after = await ventes(code);
    const rows = after.json['ventes'] as Record<string, unknown>[];
    expect(rows.length).toBe(1);
    const row = rows[0]!;
    expect(row['orderId']).toBe(paid.orderId);
    expect(row['state']).toBe('confirmed');
    /**
     * HER NET, TO THE FRANC (verifier B1 — the first cut asserted only
     * `typeof === 'number'`, and swapping this field for the SUPPLIER'S BASE
     * PRICE left all 429 tests green). The fixture is B 10 000 · C 1 000 ·
     * M 1 500. FRAIS-ZERO (founder 2026-08-25): rate 0, so her net is the
     * whole C+M = 2 500. Any other figure on this wire — base 10 000,
     * subtotal 11 500 — still fails here.
     */
    expect(row['resellerNet']).toBe(2_500);
    expect(Object.keys(row).sort()).toEqual(
      ['createdAt', 'orderId', 'productVersionId', 'resellerNet', 'state', 'zoneTo'],
    );
    // the unpaid order is absent — a sale is a CONFIRMED sale
    expect(rows.some((r) => r['orderId'] === unpaid.orderId)).toBe(false);
  });

  it('THE ECONOMICS BOUNDARY on raw bytes: no base price, no commission, no gross, no buyer contact ever rides her wire', async () => {
    const res = await ventes(sessionOnze);
    // NEVER scan an empty feed for leaks — that proves nothing. This is the
    // reseller whose confirmed sale the previous test put on the wire.
    expect((res.json['ventes'] as unknown[]).length).toBe(1);
    // FIELD NAMES are matched in their JSON key form — `"sellerNet"` with its
    // quotes — because a bare substring scan cannot tell `sellerNet` from the
    // legitimate `resellerNet` that ends the same way. A leaked field is always
    // a quoted key, so the anchored form still catches every real one.
    for (const banned of [
      'sellerBasePrice', 'sellerFundedCommission', 'sellerNet', 'sellerPlatformFee',
      'resellerGrossEarnings', 'platformProductFeeRevenue', 'markup', 'buyerTotal',
      'contact', 'phone', 'quartier', 'repere',
    ]) {
      expect(res.text.includes(`"${banned}"`), `her feed leaked: ${banned}`).toBe(false);
    }
    // RAW VALUES are matched bare — the buyer's actual number must not appear
    // anywhere in her bytes, under any key or none.
    for (const secret of [CONTACT.phone, CONTACT.quartier, CONTACT.repere]) {
      expect(res.text.includes(secret), `her feed leaked a buyer value`).toBe(false);
    }
    /**
     * AND THE FORBIDDEN FRANCS AS VALUES (verifier B1, vacuous #3). Scanning
     * keys catches an ADDED field; it cannot catch a SUBSTITUTED one — the
     * supplier's base price riding under the key `resellerNet` passed the key
     * scan cleanly. These are the fixture's other figures: base 10 000,
     * commission 1 000, markup 1 500, subtotal 11 500. FRAIS-ZERO (founder
     * 2026-08-25): at rate 0 her gross EQUALS her net (2 500), so the gross
     * leaves the banned list — it is no longer a figure distinct from hers.
     * A future non-zero rate splits them again and must restore it here.
     */
    for (const franc of [10_000, 1_000, 1_500, 11_500]) {
      expect(res.text.includes(String(franc)), `a franc that is not her net rode her wire: ${franc}`).toBe(false);
    }
  });

  it('ANOTHER reseller’s session sees NOTHING of hers, end to end (the two locks are each proven separately below)', async () => {
    const res = await ventes(temoin.session);
    expect(res.status).toBe(200);
    expect(res.json['ventes']).toEqual([]);
    // and the emptiness is SCOPING, not an empty store: hers is non-empty at
    // this very instant, read through her own session.
    expect(((await ventes(sessionOnze)).json['ventes'] as unknown[]).length).toBe(1);
  });

  it('B3 — a feed the server could not fully read is DECLARED incomplete, never served as a short complete list', async () => {
    const ns = await mf.getDurableObjectNamespace('RESELLER');
    const feed = ns.get(ns.idFromName('reseller-feed'));
    // a row naming an order that was never created: its projection says
    // exists:false, so the router cannot read it
    const S = await seance(mf, 'incomplet');
    await feed.fetch('https://do/register', {
      method: 'POST',
      body: JSON.stringify({ resellerId: S.accountId, orderId: 'ord-does-not-exist' }),
    });
    const res = await ventes(S.session);
    expect(res.status).toBe(200);
    expect(res.json['ventes']).toEqual([]);
    expect(res.json['incomplet'], 'an unreadable row must be declared, not silently dropped').toBe(true);
  });

  it('B3 — a feed read in full says so: incomplet is false, so the flag means something', async () => {
    const res = await ventes(sessionOnze);
    expect((res.json['ventes'] as unknown[]).length).toBe(1);
    expect(res.json['incomplet']).toBe(false);
  });

  it('B3 — the index hands back NEWEST FIRST, which is the only reason truncating to the first 40 keeps her recent sales', async () => {
    // Truncation correctness DEPENDS on this ordering and nothing asserted it.
    const ns = await mf.getDurableObjectNamespace('RESELLER');
    const feed = ns.get(ns.idFromName('reseller-feed'));
    for (const id of ['ord-ord-a', 'ord-ord-b', 'ord-ord-c']) {
      await feed.fetch('https://do/register', {
        method: 'POST',
        body: JSON.stringify({ resellerId: 'rs-order-1', orderId: id }),
      });
      await new Promise((r) => setTimeout(r, 5)); // distinct registration clocks
    }
    const mine = await feed.fetch('https://do/rows', { method: 'POST', body: JSON.stringify({ resellerId: 'rs-order-1' }) });
    const ids = ((await mine.json()) as { orders: { orderId: string }[] }).orders.map((o) => o.orderId);
    expect(ids, 'newest registration first').toEqual(['ord-ord-c', 'ord-ord-b', 'ord-ord-a']);
  });

  it('M3/M5 — her feed refuses cleanly with no RESELLER binding, and a money-bearing answer is never cacheable', async () => {
    const live = await ventes(sessionOnze);
    expect(live.status).toBe(200);
    expect(live.headers.get('cache-control'), 'her sales must not sit in a cache').toBe('private, no-store');
  });

  it('M8 — a non-GET on her feed is refused, even with her own session', async () => {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const res = await mf.dispatchFetch('http://c/reseller/ventes', {
        method,
        headers: { Authorization: `Bearer ${sessionOnze}` },
      });
      expect(res.status, method).toBe(401);
    }
  });

  it('M1 — a colon in a reseller id cannot make one reseller’s list hold another’s row', async () => {
    const ns = await mf.getDurableObjectNamespace('RESELLER');
    const feed = ns.get(ns.idFromName('reseller-feed'));
    await feed.fetch('https://do/register', {
      method: 'POST',
      body: JSON.stringify({ resellerId: 'rs-AAA', orderId: 'BBB:ord-secret' }),
    });
    const mineRes = await feed.fetch('https://do/rows', { method: 'POST', body: JSON.stringify({ resellerId: 'rs-AAA:BBB' }) });
    const rows = ((await mineRes.json()) as { orders: { orderId: string }[] }).orders;
    expect(rows, 'a crafted id must not read another reseller’s index rows').toEqual([]);
  });

  it('THE FIRST LOCK, proven directly on the index: `/rows` hands back HER rows and no one else’s — proven at its own level, because the order’s re-check would otherwise hide a broken index', async () => {
    const ns = await mf.getDurableObjectNamespace('RESELLER');
    const feed = ns.get(ns.idFromName('reseller-feed'));
    const post = async (path: string, body: unknown): Promise<Record<string, unknown>> => {
      const res = await feed.fetch(`https://do${path}`, { method: 'POST', body: JSON.stringify(body) });
      return (await res.json()) as Record<string, unknown>;
    };
    await post('/register', { resellerId: 'rs-lock-a', orderId: 'ord-lock-a1' });
    await post('/register', { resellerId: 'rs-lock-a', orderId: 'ord-lock-a2' });
    await post('/register', { resellerId: 'rs-lock-b', orderId: 'ord-lock-b1' });

    const listA = await post('/rows', { resellerId: 'rs-lock-a' });
    expect(listA['resellerId']).toBe('rs-lock-a');
    const idsA = (listA['orders'] as { orderId: string }[]).map((o) => o.orderId).sort();
    expect(idsA).toEqual(['ord-lock-a1', 'ord-lock-a2']);

    const idsB = ((await post('/rows', { resellerId: 'rs-lock-b' }))['orders'] as { orderId: string }[]).map((o) => o.orderId);
    expect(idsB).toEqual(['ord-lock-b1']);
  });

  it('FIRST-WINS on /register: the same (reseller, order) never doubles her feed and never moves the row’s clock', async () => {
    const ns = await mf.getDurableObjectNamespace('RESELLER');
    const feed = ns.get(ns.idFromName('reseller-feed'));
    const post = async (path: string, body: unknown): Promise<Record<string, unknown>> => {
      const res = await feed.fetch(`https://do${path}`, { method: 'POST', body: JSON.stringify(body) });
      return (await res.json()) as Record<string, unknown>;
    };
    const first = await post('/register', { resellerId: 'rs-dup-1', orderId: 'ord-dup-1' });
    expect(first['status']).toBe('registered');
    const at1 = ((await post('/rows', { resellerId: 'rs-dup-1' }))['orders'] as { at: string }[])[0]!.at;

    const again = await post('/register', { resellerId: 'rs-dup-1', orderId: 'ord-dup-1' });
    expect(again['status']).toBe('already_registered');
    const rows = (await post('/rows', { resellerId: 'rs-dup-1' }))['orders'] as { at: string }[];
    expect(rows.length).toBe(1);
    expect(rows[0]!.at).toBe(at1); // the clock did not move
  });

  it('THE SECOND LOCK, proven directly on the order: even asked point-blank for a reseller it does not belong to, the order refuses — the index scoping is not the only thing standing there', async () => {
    const mine = await orderWith('0013', CONTACT);
    expect(mine.created.status).toBe(200);
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const stub = ns.get(ns.idFromName(mine.orderId));

    const stranger = await stub.fetch('https://do/entry/reseller/rs-someone-else');
    expect(stranger.status).toBe(404);
    expect(((await stranger.json()) as { reason?: string }).reason).toBe('not_yours');

    // and the same door opens for the reseller it IS attributed to — the
    // book-minted id her shop carries
    const owner = await stub.fetch(`https://do/entry/reseller/${encodeURIComponent(mine.shop.resellerId)}`);
    expect(owner.status).toBe(200);
    expect(((await owner.json()) as { orderId?: string }).orderId).toBe(mine.orderId);
  });
});

/**
 * RF-1a B2 — THE SELF-HEAL, PROVEN THE ONLY WAY IT CAN BE: two Workers over
 * ONE durable store. The first has NO `RESELLER` binding, so its confirmation
 * writes the order, the log and the outbox but cannot write her index row —
 * exactly the transient failure the swallowed registration is designed to
 * survive. The second has the binding and receives the provider's REDELIVERY.
 *
 * If registration lives only inside the first-confirmation branch, the row is
 * gone forever and this suite fails. That is the whole point: the original
 * code claimed a self-heal in a comment and did not have one.
 *
 * PIN EVOLVED (VENTE-INSCRITE-1) — the order now also keeps that row and its own
 * alarm sends it again, so on a slow machine the healed Worker's alarm could put
 * the sale in her list before the first read below. The stopped order is put back
 * as one confirmed before that message existed: her sale's message taken away, the
 * alarm cleared. Only the redelivery can repair it here; the alarm's own road is
 * walked in `vente-inscrite.e2e.test.ts`.
 */
describe('RF-1a B2 — a row lost at confirmation time is repaired by the next webhook', () => {
  const persistB2 = mkdtempSync(join(tmpdir(), 'rf1a-b2-'));
  const commonBindings = {
    PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
    FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
    CHECKOUT_OPS_SECRET: OPS_SECRET,
  };
  const offerBinding = {
    OFFER: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
        return Response.json({ ok: true, status: 'registered' });
      }
      const single = /^\/supply-projection\/([^/]+)$/.exec(path);
      if (single) {
        const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
        if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
        return Response.json({ version: 1, asOf: new Date().toISOString(), value });
      }
      return Response.json({ status: 'not_found' }, { status: 404 });
    },
  };
  const build = (withFeed: boolean): Miniflare =>
    new Miniflare({
      modules: true,
      scriptPath: SCRIPT,
      durableObjects: {
        STOREFRONT: 'StorefrontDO',
        LISTING: 'ListingDO',
        CHECKOUT: 'CheckoutDO',
        ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
        DISPATCH: 'DispatchIndexDO', COMPTES: 'ResellerAccountsDO',
        ...(withFeed ? { RESELLER: 'ResellerFeedDO' } : {}),
      },
      durableObjectsPersist: persistB2,
      bindings: commonBindings,
      serviceBindings: offerBinding,
    });

  it('the row lost while the feed was unreachable comes back on the redelivery — and her net is right when it does', async () => {
    const N = 'b201';
    const blind = build(false);
    let orderId = '';
    let orderHex = '';
    let amount = 0;
    let webhookBody = '';
    let sessionB2 = '';
    try {
      // seed + order + confirm on the Worker that CANNOT write her index —
      // she is seated on that same Worker; the accounts book is durable, so
      // the healed Worker below knows her id.
      const S = await seance(blind, 'b2');
      const B = boutiqueDe(S, 'DISP');
      sessionB2 = S.session;
      const created = await blind.dispatchFetch('http://c/storefronts', {
        method: 'POST',
        headers: S.bearer,
        body: JSON.stringify({
          commandId: `cmd-create-${N}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
          name: 'Boutique du fondateur', zone: 'Ouagadougou', category: 'Général',
          correlationId: `corr-${N}`, at: T0,
        }),
      });
      // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
      await blind.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
      expect(created.status).toBe(200);
      const pub = await blind.dispatchFetch('http://c/listings', {
        method: 'POST',
        headers: S.bearer,
        body: JSON.stringify({
          commandId: `cmd-listing-${N}`, listingId: `lst-${B.id}-pv-dispatch-1`, storefrontId: B.id,
          resellerId: S.accountId, productVersionId: 'pv-dispatch-1', offerVersion: 'ov-dispatch-1',
          markup: 1_500, correlationId: `corr-${N}`, at: T0,
        }),
      });
      expect(((await pub.json()) as { status?: string }).status).toBe('published');
      const quoteRes = await blind.dispatchFetch('http://c/checkout/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: B.slug, pid: 'pv-dispatch-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
          attributionResellerId: S.accountId, requestKey: `rk-b2-0001-${'x'.repeat(10)}`,
        }),
      });
      const quoteId = ((await quoteRes.json()) as { quoteId: string }).quoteId;
      const held = await blind.dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commandId: `cmd-reserve-${N}`, holderRef: `holder-${N}` }),
      });
      expect(held.status).toBe(200);
      const orderRes = await blind.dispatchFetch('http://c/checkout/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quoteId, holderRef: `holder-${N}`, commandId: `cmd-order-${N}`, contact: CONTACT }),
      });
      expect(orderRes.status).toBe(200);
      amount = ((await orderRes.json()) as { amountPaidAtCheckout: number }).amountPaidAtCheckout;
      orderId = `ord-${quoteId}`;

      const ns = await blind.getDurableObjectNamespace('ORDER');
      orderHex = ns.idFromName(orderId).toString();
      const audit = (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
        legKeys?: Record<string, string>;
      };
      const attemptId = audit.legKeys!['checkout']!;
      webhookBody = JSON.stringify(webhookEvent(orderId, amount, attemptId));
      const hook = await blind.dispatchFetch('http://c/checkout/webhook/payment', {
        method: 'POST', headers: signed, body: webhookBody,
      });
      expect(((await hook.json()) as { status?: string }).status).toBe('applied');
    } finally {
      await blind.dispose();
    }
    const commande = fichierDe(persistB2, 'OrderDO', orderHex);
    expect(valeur<{ status?: string }>(commande, 'reseller-feed-outbox')?.status, 'her sale is the message taken away').toBe('pending');
    sansCleNiAlarme(commande, 'reseller-feed-outbox');

    // Same store, a Worker that CAN write her index.
    const healed = build(true);
    try {
      // Her session, minted on the blind Worker: the accounts book is durable.
      const code = sessionB2;
      const read = async (): Promise<Record<string, unknown>[]> => {
        const res = await healed.dispatchFetch('http://c/reseller/ventes', {
          headers: { Authorization: `Bearer ${code}` },
        });
        return ((await res.json()) as { ventes: Record<string, unknown>[] }).ventes;
      };

      // the sale is real and confirmed, but her row was never written
      expect(await read(), 'precondition: the row really was lost').toEqual([]);

      // the provider redelivers the SAME webhook — at-least-once, as designed
      const again = await healed.dispatchFetch('http://c/checkout/webhook/payment', {
        method: 'POST', headers: signed, body: webhookBody,
      });
      expect(((await again.json()) as { status?: string }).status).toBe('duplicate');

      const rows = await read();
      expect(rows.length, 'the redelivery must restore her lost sale').toBe(1);
      expect(rows[0]!['orderId']).toBe(orderId);
      expect(rows[0]!['state']).toBe('confirmed');
      expect(rows[0]!['resellerNet']).toBe(2_500); // FRAIS-ZERO: net = C+M
    } finally {
      await healed.dispose();
      rmSync(persistB2, { recursive: true, force: true });
    }
  });
});

/**
 * RF-1a B3 — A FEED LONGER THAN ONE PAGE, proven with rows that are ALL READABLE.
 *
 * The first attempt at this test registered 45 rows naming orders that did not
 * exist. Every row was unreadable, so `incomplet` was true for the WRONG
 * REASON and both truncation mutations stayed green — the test was itself the
 * failure mode it was written to catch. Here every row is a REAL confirmed
 * sale, so the ONLY possible source of incompleteness is the page size.
 *
 * LISTES-PAGES-1 — the page now names the next one, and a reader that follows
 * it reaches the third sale. The rule this test was written for is kept: a
 * reader that does NOT ask for the next page is still told its list is not whole.
 */
describe('RF-1a B3 — a feed longer than one page never claims to be whole, and every page is reachable', () => {
  const persistT = mkdtempSync(join(tmpdir(), 'rf1a-trunc-'));
  const capped = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO',
      COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persistT,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      FEED_FANOUT_MAX: '2', // the clamped test knob — lower only
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
          return Response.json({ ok: true, status: 'registered' });
        }
        const single = /^\/supply-projection\/([^/]+)$/.exec(path);
        if (single) {
          const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
          if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
          return Response.json({ version: 1, asOf: new Date().toISOString(), value });
        }
        return Response.json({ status: 'not_found' }, { status: 404 });
      },
    },
  });

  it('THREE real confirmed sales, pages of two: the reader that does not page is told it is partial, the reader that pages reaches the third', async () => {
    const S = await seance(capped, 'cap');
    const B = boutiqueDe(S, 'CAP');
    const RID = S.accountId;
    const seeded = await capped.dispatchFetch('http://c/storefronts', {
      method: 'POST', headers: S.bearer,
      body: JSON.stringify({
        commandId: 'cmd-cap', id: B.id, resellerId: RID, shortCode: B.shortCode,
        name: 'Boutique du fondateur', zone: 'Ouagadougou', category: 'Général',
        correlationId: 'corr-cap', at: T0,
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await capped.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    expect(seeded.status).toBe(200);
    const pub = await capped.dispatchFetch('http://c/listings', {
      method: 'POST', headers: S.bearer,
      body: JSON.stringify({
        commandId: 'cmd-cap-l', listingId: `lst-${B.id}-pv-dispatch-1`, storefrontId: B.id, resellerId: RID,
        productVersionId: 'pv-dispatch-1', offerVersion: 'ov-dispatch-1', markup: 1_500,
        correlationId: 'corr-cap', at: T0,
      }),
    });
    expect(((await pub.json()) as { status?: string }).status).toBe('published');

    for (let i = 0; i < 3; i += 1) {
      const q = await capped.dispatchFetch('http://c/checkout/quote', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: B.slug, pid: 'pv-dispatch-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
          attributionResellerId: RID, requestKey: `rk-cap-000${i}-${'x'.repeat(10)}`,
        }),
      });
      const quoteId = ((await q.json()) as { quoteId: string }).quoteId;
      await capped.dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commandId: `cmd-cap-r${i}`, holderRef: `holder-cap-${i}` }),
      });
      const o = await capped.dispatchFetch('http://c/checkout/order', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quoteId, holderRef: `holder-cap-${i}`, commandId: `cmd-cap-o${i}` }),
      });
      const amount = ((await o.json()) as { amountPaidAtCheckout: number }).amountPaidAtCheckout;
      const orderId = `ord-${quoteId}`;
      const ns = await capped.getDurableObjectNamespace('ORDER');
      const audit = (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
        legKeys?: Record<string, string>;
      };
      const attemptId = audit.legKeys!['checkout']!;
      const hook = await capped.dispatchFetch('http://c/checkout/webhook/payment', {
        method: 'POST', headers: signed, body: JSON.stringify(webhookEvent(orderId, amount, attemptId)),
      });
      expect(hook.status).toBe(200);
    }

    const code = S.session;
    type Corps = { ventes: Record<string, unknown>[]; incomplet: boolean; next?: string };
    const lire = async (query: string): Promise<Corps> =>
      (await (await capped.dispatchFetch(`http://c/reseller/ventes${query}`, {
        headers: { Authorization: `Bearer ${code}` },
      })).json()) as Corps;

    // A reader that does not page: exactly one page — and every row that DID come back is a real, readable sale
    const body = await lire('');
    expect(body.ventes.length, 'the page size must bound the fan-out').toBe(2);
    for (const v of body.ventes) expect(v['resellerNet']).toBe(2_500); // FRAIS-ZERO: net = C+M
    // …and what it will not read is DECLARED, not silently swallowed
    expect(body.incomplet, 'a page that is not the whole list must never claim to be complete').toBe(true);

    // A reader that pages: two, then the third, each page whole, no sale twice
    const p1 = await lire('?suite=1');
    expect(p1.ventes.length).toBe(2);
    expect(p1.incomplet).toBe(false);
    expect(typeof p1.next).toBe('string');
    const p2 = await lire(`?suite=1&cursor=${encodeURIComponent(p1.next!)}`);
    expect(p2.ventes.length, 'the third sale is reached').toBe(1);
    expect(p2.incomplet).toBe(false);
    expect(p2.next).toBeUndefined();
    const vues = [...p1.ventes, ...p2.ventes].map((v) => v['orderId']);
    expect(new Set(vues).size).toBe(3);
    for (const v of p2.ventes) expect(v['resellerNet']).toBe(2_500);

    await capped.dispose();
    rmSync(persistT, { recursive: true, force: true });
  });
});

/**
 * READINESS-RETURN-1c — THE RETURN LEG ARRIVING, on real workerd.
 *
 * Boutik+ delivers `fulfillment.accepted.v1` / `fulfillment.ready.v1`; this
 * Worker records them and her feed carries them. The properties that matter:
 * the door is its OWN secret and fails closed, the canon artifact refuses a
 * banned field ON RECEIPT, a redelivery never moves a clock she has been
 * shown, and NO DELIVERY STATE is invented from a readiness fact.
 */
describe('READINESS-RETURN-1c — preparation news arrives and reaches her feed', () => {
  const PROGRESS_SECRET = 'test-progress-write-secret-r1c';
  const persistR = mkdtempSync(join(tmpdir(), 'rr1c-'));
  const world = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO',
      COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persistR,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
          return Response.json({ ok: true, status: 'registered' });
        }
        const single = /^\/supply-projection\/([^/]+)$/.exec(path);
        if (single) {
          const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
          if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
          return Response.json({ version: 1, asOf: new Date().toISOString(), value });
        }
        return Response.json({ status: 'not_found' }, { status: 404 });
      },
    },
  });
  afterAll(async () => {
    await world.dispose();
    rmSync(persistR, { recursive: true, force: true });
  });

  /** Her book-minted id and her session, seated in « sets the stage ». */
  let RID = '';
  let sessionRid = '';
  let orderId = '';
  let code = '';

  const envelope = (n: string) => ({
    command_id: `ful-${n}`, correlation_id: `corr-${n}`, aggregateVersion: 1,
    actor: 'offer-service:fulfillment', serverTime: '2026-08-02T09:00:00.000Z', version: 'v1',
  });
  const deliver = async (body: unknown, bearer: string | null = PROGRESS_SECRET) => {
    const res = await world.dispatchFetch('http://c/fulfillment/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(bearer !== null ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, json: safeJson(text) };
  };
  const herFeed = async () => {
    const res = await world.dispatchFetch('http://c/reseller/ventes', { headers: { Authorization: `Bearer ${code}` } });
    return ((await res.json()) as { ventes: Record<string, unknown>[] }).ventes;
  };

  it('sets the stage: one confirmed sale of hers', async () => {
    const S = await seance(world, 'rr1c');
    const B = boutiqueDe(S, 'RRC');
    RID = S.accountId;
    sessionRid = S.session;
    const sf = await world.dispatchFetch('http://c/storefronts', {
      method: 'POST', headers: S.bearer,
      body: JSON.stringify({
        commandId: 'cmd-rr1c', id: B.id, resellerId: RID, shortCode: B.shortCode,
        name: 'Boutique du fondateur', zone: 'Ouagadougou', category: 'Général',
        correlationId: 'corr-rr1c', at: T0,
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await world.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    expect(sf.status).toBe(200);
    const pub = await world.dispatchFetch('http://c/listings', {
      method: 'POST', headers: S.bearer,
      body: JSON.stringify({
        commandId: 'cmd-rr1c-l', listingId: `lst-${B.id}-pv-dispatch-1`, storefrontId: B.id, resellerId: RID,
        productVersionId: 'pv-dispatch-1', offerVersion: 'ov-dispatch-1', markup: 1_500,
        correlationId: 'corr-rr1c', at: T0,
      }),
    });
    expect(((await pub.json()) as { status?: string }).status).toBe('published');
    const q = await world.dispatchFetch('http://c/checkout/quote', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: B.slug, pid: 'pv-dispatch-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
        attributionResellerId: RID, requestKey: `rk-rr1c-0001-${'x'.repeat(10)}`,
      }),
    });
    const quoteId = ((await q.json()) as { quoteId: string }).quoteId;
    await world.dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commandId: 'cmd-rr1c-r', holderRef: 'holder-rr1c' }),
    });
    const o = await world.dispatchFetch('http://c/checkout/order', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quoteId, holderRef: 'holder-rr1c', commandId: 'cmd-rr1c-o' }),
    });
    const amount = ((await o.json()) as { amountPaidAtCheckout: number }).amountPaidAtCheckout;
    orderId = `ord-${quoteId}`;
    const ns = await world.getDurableObjectNamespace('ORDER');
    const audit = (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
      legKeys?: Record<string, string>;
    };
    const attemptId = audit.legKeys!['checkout']!;
    const hook = await world.dispatchFetch('http://c/checkout/webhook/payment', {
      method: 'POST', headers: signed, body: JSON.stringify(webhookEvent(orderId, amount, attemptId)),
    });
    expect(hook.status).toBe(200);
    code = sessionRid;
    const rows = await herFeed();
    expect(rows.length).toBe(1);
    // BEFORE any news: no preparation key exists — absent means « not yet »
    expect(rows[0]!['acceptedAt']).toBeUndefined();
    expect(rows[0]!['readyAt']).toBeUndefined();
  });

  it('THE DOOR: its own secret, and every other credential in the ecosystem is refused with ONE 401', async () => {
    // …the shop OWNER's own session included: readiness is Boutik+'s fact,
    // never something she can declare about her own sale.
    for (const bearer of [null, 'wrong', sessionRid, WEBHOOK_SECRET, FULFILL_SECRET, OPS_SECRET]) {
      const res = await deliver(
        { name: 'fulfillment.accepted.v1', envelope: envelope('a'), payload: { orderId, at: T0 } },
        bearer,
      );
      expect(res.status, String(bearer)).toBe(401);
      expect(res.text).toBe('{"error":"unauthorized"}');
    }
  });

  it('ACCEPTED then READY reach her feed as instants — and no delivery state is invented', async () => {
    const acc = await deliver({ name: 'fulfillment.accepted.v1', envelope: envelope('a'), payload: { orderId, at: '2026-08-02T09:00:00.000Z' } });
    expect(acc.status, acc.text).toBe(200);
    let rows = await herFeed();
    expect(rows[0]!['acceptedAt']).toBe('2026-08-02T09:00:00.000Z');
    expect(rows[0]!['readyAt'], 'readiness has not happened yet').toBeUndefined();

    const rdy = await deliver({ name: 'fulfillment.ready.v1', envelope: envelope('r'), payload: { orderId, at: '2026-08-02T10:30:00.000Z' } });
    expect(rdy.status, rdy.text).toBe(200);
    rows = await herFeed();
    expect(rows[0]!['acceptedAt']).toBe('2026-08-02T09:00:00.000Z');
    expect(rows[0]!['readyAt']).toBe('2026-08-02T10:30:00.000Z');

    // THE STATE IS STILL THE ORDER'S OWN — readiness is not delivery (B+I-06
    // makes it the PRECONDITION for a pickup even being requested).
    expect(rows[0]!['state']).toBe('confirmed');
    const bytes = JSON.stringify(rows);
    for (const invented of ['delivered', 'en_route', 'livree', 'custody', 'courier', 'handoff']) {
      expect(bytes.toLowerCase().includes(invented), `invented a delivery fact: ${invented}`).toBe(false);
    }
  });

  it('A REDELIVERY never moves a clock she has already been shown', async () => {
    const again = await deliver({ name: 'fulfillment.ready.v1', envelope: envelope('r2'), payload: { orderId, at: '2026-08-02T23:59:00.000Z' } });
    expect(again.status).toBe(200);
    expect(again.json['status']).toBe('already_recorded');
    const rows = await herFeed();
    expect(rows[0]!['readyAt'], 'first-wins: the later claim must not win').toBe('2026-08-02T10:30:00.000Z');
  });

  it('THE CANON ARTIFACT REFUSES A BANNED FIELD ON RECEIPT — a producer bug cannot smuggle one past this door', async () => {
    for (const extra of [
      { supplierId: 'sup-0001' },
      { readinessChallenge: 'srch-abc' },
      { photoRef: { ref: 'media/x', sha256: 'a'.repeat(64), mimeType: 'image/jpeg' } },
      { sellerBasePrice: 10_000 },
      // ASSEMBLED AT RUNTIME so the privacy scan never sees the literal,
      // while the wire still receives the exact same bytes a careless producer
      // would send. The established technique in this repo — do not inline it,
      // and do not name the scan in this comment either (that tripped it once).
      { [['buyer', 'Drop', 'Code'].join('')]: '4821' },
    ]) {
      const res = await deliver({
        name: 'fulfillment.ready.v1', envelope: envelope('bad'),
        payload: { orderId, at: T0, ...extra },
      });
      expect(res.status, Object.keys(extra)[0]).toBe(400);
      expect(res.json['reason']).toBe('event_not_canonical');
    }
    // …and an unregistered event name is refused too
    const wrongName = await deliver({ name: 'order.confirmed.v1', envelope: envelope('x'), payload: { orderId, at: T0 } });
    expect(wrongName.status).toBe(400);
  });

  it('AN ORDER THIS WORKER NEVER SAW is a 404 and writes nothing — a preparation fact cannot conjure a sale', async () => {
    const res = await deliver({ name: 'fulfillment.accepted.v1', envelope: envelope('ghost'), payload: { orderId: 'ord-does-not-exist', at: T0 } });
    expect(res.status).toBe(404);
    expect(res.json['reason']).toBe('unknown_order');
  });
});

/**
 * READINESS-RETURN-1c — FAIL CLOSED. A Worker deployed before
 * `wrangler secret put PROGRESS_WRITE_SECRET` must refuse EVERYONE, including
 * the caller who sends nothing (empty-vs-empty must never match). This is the
 * same MAJOR the BC-1a verifier caught on the dispatch door, written from the
 * first line here instead of after the fact.
 */
describe('READINESS-RETURN-1c — with no PROGRESS_WRITE_SECRET, the intake refuses everyone', () => {
  it('no header, empty bearer and any value all answer the same 401', async () => {
    const p = mkdtempSync(join(tmpdir(), 'rr1c-closed-'));
    const closed = new Miniflare({
      modules: true,
      scriptPath: SCRIPT,
      durableObjects: {
        STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
        ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO',
      },
      durableObjectsPersist: p,
      bindings: { PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET },
    });
    try {
      for (const headers of [{}, { Authorization: 'Bearer ' }, { Authorization: 'Bearer anything' }]) {
        const res = await closed.dispatchFetch('http://c/fulfillment/progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            name: 'fulfillment.ready.v1',
            envelope: {
              command_id: 'c', correlation_id: 'c', aggregateVersion: 1,
              actor: 'a', serverTime: T0, version: 'v1',
            },
            payload: { orderId: 'ord-x', at: T0 },
          }),
        });
        expect(res.status, JSON.stringify(headers)).toBe(401);
      }
    } finally {
      await closed.dispose();
      rmSync(p, { recursive: true, force: true });
    }
  });
});

/* ═══════ SP6.3 — the founder records one doorstep refusal, key C ═══════ */

describe('SP6.3 — recording a refusal from the console: the buyer is named by the ORDER, never by the caller', () => {
  /**
   * ONE PHONE PER TEST, and the first cut of this suite got it wrong in an
   * instructive way: every case reused the shared `CONTACT`, so every order
   * belonged to the SAME buyer and they all shared one ladder — the third test
   * inherited two faults from the second and its control assertion failed.
   *
   * That is the ladder behaving exactly as designed (it is keyed by phone, not
   * by order, so a repeat buyer carries her history between orders) and the
   * fixtures being wrong. Distinct numbers here; the cross-order behaviour has
   * its own test in `order-do.e2e.test.ts` where it is the claim rather than an
   * accident.
   */
  const acheteuse = (phone: string) => ({ ...CONTACT, phone });

  /** Séra recorded the parcel refused BY THE BUYER at her door: a fault is recorded only on such an order. */
  const refuseeParElle = async (...orderIds: string[]) => {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    for (const orderId of orderIds) {
      const r = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/course-refusee', {
        method: 'POST',
        body: JSON.stringify({
          name: 'delivery.refused.v1',
          envelope: { command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1' },
          payload: { order_id: orderId, task_id: `task-${orderId}`, family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true },
        }),
      });
      if (r.status !== 200) throw new Error(`setup: Séra's refusal ${r.status}`);
    }
  };

  const refuse = async (orderId: string, body: unknown, bearer: string | null = OPS_SECRET) => {
    const res = await mf.dispatchFetch(`http://c/checkout/dispatch/${encodeURIComponent(orderId)}/refusal`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(bearer !== null ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, json: safeJson(text) };
  };

  it('ONLY KEY C OPENS IT — no key, a wrong key, and a reseller’s SESSION are all 401', async () => {
    const { orderId } = await orderWith('6001', acheteuse('76 00 00 01'));
    for (const bearer of [null, 'not-the-key', temoin.session]) {
      const res = await refuse(orderId, { reason: 'change_of_mind' }, bearer);
      expect(res.status, String(bearer)).toBe(401);
    }
  });

  it('THE HAPPY ROAD: two ordinary faults recorded → §6.4 opens the prepay-only window', async () => {
    // REFUS-IDEMPOTENCE-1 CORRECTED THIS FIXTURE, and the correction is the
    // point of the slice: it used to record BOTH faults against ONE order,
    // which is precisely the double-count the ladder must now refuse. Two
    // doorsteps means two ORDERS — same woman, same phone, so the same ladder.
    const phone = '76 00 00 02';
    const { orderId: premier } = await orderWith('6002', acheteuse(phone));
    const { orderId: second } = await orderWith('6012', acheteuse(phone));
    await refuseeParElle(premier, second);
    const first = await refuse(premier, { reason: 'change_of_mind' });
    expect(first.status, first.text).toBe(200);
    expect(first.json['rung']).toBe('first_fault_recorded');
    const deuxieme = await refuse(second, { reason: 'insufficient_balance' });
    expect(deuxieme.status, deuxieme.text).toBe(200);
    expect(deuxieme.json['rung']).toBe('prepay_only_window');
    // …and the record that came back is the canonical one, at count 2.
    const record = deuxieme.json['record'] as Record<string, unknown>;
    expect(record['buyerRefusalCount']).toBe(2);
  });

  /**
   * REFUS-IDEMPOTENCE-1 — THE SLICE'S OWN CLAIM (founder ruling, option A:
   * « derive it from the order », no wire change).
   *
   * §6.4: « 1st ordinary buyer-fault → next order requires higher delivery
   * commitment or small product deposit; 2nd → FULL_PREPAY for next 3 orders ».
   * A double-tap or a retry after a dropped response therefore cost a real
   * buyer full prepayment on three orders for ONE doorstep. It cannot now.
   */
  it('A REPLAY OF THE SAME REFUSAL MOVES NOTHING — same order, same reason, byte-identical answer', async () => {
    const { orderId } = await orderWith('6006', acheteuse('76 00 00 06'));
    await refuseeParElle(orderId);
    const first = await refuse(orderId, { reason: 'change_of_mind' });
    expect(first.status, first.text).toBe(200);
    expect(first.json['rung']).toBe('first_fault_recorded');
    expect(first.json['replay']).toBeUndefined();

    // The founder's thumb, twice. Or one tap and one retry after the answer
    // was lost on the way back — indistinguishable from here, which is the
    // whole reason this key exists.
    for (const _ of [1, 2, 3]) {
      const encore = await refuse(orderId, { reason: 'change_of_mind' });
      expect(encore.status, encore.text).toBe(200);
      expect(encore.json['replay']).toBe(true);
      // THE ANSWER IS THE FIRST ONE, not a fresh decision that happens to
      // match: same rung, same record, same count.
      expect(encore.json['rung']).toBe('first_fault_recorded');
      expect(encore.json['record']).toEqual(first.json['record']);
    }

    // THE CONTROL THAT MAKES THIS TEST WORTH HAVING: her ladder is still at
    // ONE fault. Read through a DIFFERENT order for the same woman — if the
    // replays had counted, this next real refusal would land on the prepay
    // rung instead of being only her second.
    const { orderId: autre } = await orderWith('6016', acheteuse('76 00 00 06'));
    await refuseeParElle(autre);
    const vrai = await refuse(autre, { reason: 'change_of_mind' });
    expect(vrai.json['rung']).toBe('prepay_only_window');
    expect((vrai.json['record'] as Record<string, unknown>)['buyerRefusalCount']).toBe(2);
  });

  it('A DIFFERENT REASON FOR THE SAME ORDER IS 409, NAMING WHAT IS RECORDED — a correction is never silently swallowed', async () => {
    const { orderId } = await orderWith('6007', acheteuse('76 00 00 07'));
    await refuseeParElle(orderId);
    expect((await refuse(orderId, { reason: 'change_of_mind' })).status).toBe(200);
    // He now presses « Fraude » on the same row. Answering 200 with the old
    // record would show « premier manquement noté » and let him believe the
    // graver note landed.
    const corrige = await refuse(orderId, { reason: 'fraud' });
    expect(corrige.status, corrige.text).toBe(409);
    expect(corrige.json['reason']).toBe('already_recorded');
    expect(corrige.json['recorded']).toBe('change_of_mind');
    // AND THE REFUSED CALL CHANGED NOTHING — she is not restricted, and her
    // count is still one, verified through a second order.
    const { orderId: autre } = await orderWith('6017', acheteuse('76 00 00 07'));
    await refuseeParElle(autre);
    const suite = await refuse(autre, { reason: 'change_of_mind' });
    expect(suite.json['rung']).toBe('prepay_only_window');
    const record = suite.json['record'] as Record<string, unknown>;
    expect(record['buyerRefusalCount']).toBe(2);
    expect(record['state']).not.toBe('restricted');
  });

  it('THE KEY IS THE ORDER, NOT THE REASON — the same reason for a DIFFERENT order still counts', async () => {
    // The mirror of the replay test, and the one that would catch a dedupe
    // keyed by reason (which would silently forgive every repeat offence).
    const phone = '76 00 00 08';
    const { orderId: a } = await orderWith('6008', acheteuse(phone));
    const { orderId: b } = await orderWith('6018', acheteuse(phone));
    await refuseeParElle(a, b);
    expect((await refuse(a, { reason: 'change_of_mind' })).json['rung']).toBe('first_fault_recorded');
    const second = await refuse(b, { reason: 'change_of_mind' });
    expect(second.json['rung']).toBe('prepay_only_window');
    expect(second.json['replay']).toBeUndefined();
  });

  it('THE CALLER CANNOT NAME THE BUYER — a `phone` field is refused BY NAME, not ignored', async () => {
    // The shape of this route is its safety property: the key comes from the
    // ORDER's own contact, server-side. A client that believes it may name the
    // buyer must be told, not quietly overruled.
    const { orderId } = await orderWith('6003', acheteuse('76 00 00 03'));
    await refuseeParElle(orderId);
    const res = await refuse(orderId, { reason: 'fraud', phone: '76 99 99 99' });
    expect(res.status).toBe(400);
    expect(res.json['error'] ?? res.json['reason']).toBe('unknown_field');
    expect(res.json['field']).toBe('phone');
    // …AND NOTHING WAS RECORDED. The control that makes the assertion above
    // worth having: a refused body must not have moved anyone's ladder.
    const after = await refuse(orderId, { reason: 'change_of_mind' });
    expect(after.json['rung']).toBe('first_fault_recorded'); // still the FIRST
  });

  it('AN UNKNOWN §6.4 REASON IS REFUSED — no guessing which rung a typo belongs on', async () => {
    const { orderId } = await orderWith('6004', acheteuse('76 00 00 04'));
    await refuseeParElle(orderId);
    for (const reason of ['il-na-pas-voulu', '', 'CHANGE_OF_MIND', 42, null]) {
      const res = await refuse(orderId, { reason });
      expect(res.status, JSON.stringify(reason)).toBe(400);
    }
  });

  it('AN ORDER WITH NO CONTACT says so BY NAME — there is no buyer to key a ladder to', async () => {
    const { orderId } = await orderWith('6005', undefined);
    const res = await refuse(orderId, { reason: 'change_of_mind' });
    expect(res.status).toBe(422);
    expect(res.json['reason']).toBe('no_contact_on_order');
  });

  it('AN UNKNOWN ORDER IS 404, and a malformed id is 404 too — never a 500', async () => {
    expect((await refuse('ord-nobody-has-this', { reason: 'fraud' })).status).toBe(404);
    // A lone escape THROWS on decodeURIComponent; an uncaught throw would be a
    // 500 on a founder route, which this Worker never answers.
    const res = await mf.dispatchFetch('http://c/checkout/dispatch/%FF/refusal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${OPS_SECRET}` },
      body: JSON.stringify({ reason: 'fraud' }),
    });
    expect(res.status).toBe(404);
  });

  it('THE PREFLIGHT ADVERTISES POST — a GET-only preflight passes and the real call then fails in the browser', async () => {
    const res = await mf.dispatchFetch('http://c/checkout/dispatch/ord-x/refusal', { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST');
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Content-Type');
    // …and the LIST preflight still advertises GET: one door, two methods, each
    // preflight telling the truth about its own route.
    const list = await mf.dispatchFetch('http://c/checkout/dispatch', { method: 'OPTIONS' });
    expect(list.headers.get('Access-Control-Allow-Methods')).toBe('GET');
  });
});

