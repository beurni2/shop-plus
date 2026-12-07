import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeSandboxConfirmation } from '../../../scripts/sandbox-payment-confirm.mjs';
import { OPS_SECRET, seance, type Seance, boutiqueDe } from './seance';

/**
 * PANIER-PRIVE-1 — THE BASKET PAYMENT'S READ ANSWERS ONLY ITS BUYER, on the
 * REAL combined Worker (Miniflare): the composition root, the group doors, the
 * webhook secret gate, PaymentGroupDO, OrderDO and her sales book — none of it
 * stubbed. Only the OFFER binding (Boutik+'s supply read and the
 * confirmed-order intake) is a stand-in, as in every order suite.
 *
 * The rule kept, the single order's own (VIE-PRIVEE-ACHETEUSE): the payment's
 * view answers only a bearer that is one of ITS OWN orders' buyer tokens,
 * each compared by the order itself in constant time. No header, an empty
 * one, a stranger's token, another payment's token and an unknown payment all
 * get the same nameless `{ok:false}` 404; a 200 is `private, no-store`. The
 * founder's sandbox tool reads the state and the one amount behind the
 * webhook secret, and nothing else.
 *
 * Every outcome is asked of the LEDGER: the payment as her own token reads
 * it, beside each order's own audit — never a write's answer.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'panier-prive-'));
const T0 = '2026-11-30T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-pp01';
const SANDBOX_SECRET = 'test-sandbox-confirm-secret-pp01';
const signed = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' };

const SUPPLY = [
  {
    productVersionId: 'pv-pp-1',
    offerVersion: 'ov-pp-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 9,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
  {
    productVersionId: 'pv-pp-2',
    offerVersion: 'ov-pp-2',
    basePrice: 17_000,
    resellerCommission: 1_500,
    available: 9,
    productName: 'Sac en cuir',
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
    ORDER: 'OrderDO',
    ATTRIBUTION_LOCK: 'AttributionLockDO',
    LADDER: 'BuyerLadderDO',
    COMPTES: 'ResellerAccountsDO',
    DISPATCH: 'DispatchIndexDO',
    RESELLER: 'ResellerFeedDO',
    PAYMENT_GROUP: 'PaymentGroupDO',
  },
  durableObjectsPersist: persist,
  bindings: {
    CHECKOUT_OPS_SECRET: OPS_SECRET,
    FULFILLMENT_WRITE_SECRET: 'test-fulfillment-write-secret-pp01',
    PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
    SANDBOX_CONFIRM_SECRET: SANDBOX_SECRET,
  },
  serviceBindings: {
    OFFER: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
      const single = /^\/supply-projection\/([^/]+)$/.exec(path);
      if (single) {
        const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
        if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
        return Response.json({ version: 1, asOf: new Date().toISOString(), value });
      }
      // B5.1 — the producer's hold door answers « held » for every unit here.
      if (request.method === 'POST' && /hold|release/.test(path)) {
        return Response.json({ status: 'held', expiresAt: new Date(Date.now() + 120_000).toISOString() });
      }
      return Response.json({ status: 'not_found' }, { status: 404 });
    },
  },
});

afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

/* ─────────────────────────────── the harness ─────────────────────────────── */

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function call(path: string, init: RequestInit = {}) {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text), headers: res.headers };
}

const post = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  call(path, { method: 'POST', headers, body: JSON.stringify(body) });

const porteur = (jeton: string) => ({ headers: { Authorization: `Bearer ${jeton}` } });

let seq = 0;
const rk = (): string => `rk-pp-${String(seq++).padStart(4, '0')}-${'p'.repeat(10)}`;

interface Boutique {
  slug: string;
  resellerId: string;
  S: Seance;
}

async function boutique(): Promise<Boutique> {
  const S = await seance(mf, 'pp');
  const B = boutiqueDe(S, 'PRIVE');
  const created = await post(
    '/storefronts',
    { commandId: 'cmd-create-pp', id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-pp', at: T0 },
    S.bearer,
  );
  if (created.status !== 200) throw new Error(`seed: storefront ${created.status} ${created.text}`);
  await post(`/storefronts/${B.id}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const [i, v] of SUPPLY.entries()) {
    const pub = await post(
      '/listings',
      {
        commandId: `cmd-listing-pp-${i}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id, resellerId: S.accountId,
        productVersionId: v.productVersionId, offerVersion: v.offerVersion, markup: i === 0 ? 1_500 : 2_500,
        correlationId: 'corr-pp', at: T0,
      },
      S.bearer,
    );
    if (pub.json['status'] !== 'published') throw new Error(`seed: publish ${pub.text}`);
  }
  return { slug: B.shortCode.toLowerCase(), resellerId: S.accountId, S };
}

/** Both articles, priced and held under one holder, then paid together. */
async function payerEnsemble(shop: Boutique, n: string) {
  const quotes: { quoteId: string; amountPaidAtCheckout: number }[] = [];
  const holderRef = `holder-pp-${n}`;
  for (const v of SUPPLY) {
    const q = await post('/checkout/quote', {
      slug: shop.slug, pid: v.productVersionId, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: shop.resellerId, requestKey: rk(),
    });
    if (q.status !== 200) throw new Error(`quote ${q.status} ${q.text}`);
    const quoteId = String(q.json['quoteId']);
    const held = await post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${rk()}`, holderRef });
    if (held.status !== 200) throw new Error(`reserve ${held.status} ${held.text}`);
    quotes.push({ quoteId, amountPaidAtCheckout: Number(q.json['amountPaidAtCheckout']) });
  }
  const paid = await post('/checkout/group', { quoteIds: quotes.map((q) => q.quoteId), holderRef, commandId: `cmd-grp-pp-${n}` });
  if (paid.status !== 200) throw new Error(`group ${paid.status} ${paid.text}`);
  const commandes = paid.json['commandes'] as { orderId: string; buyerRef: string }[];
  return {
    groupId: String(paid.json['groupId']),
    total: quotes.reduce((s, q) => s + q.amountPaidAtCheckout, 0),
    jetons: commandes.map((c) => c.buyerRef),
  };
}

async function audit(orderId: string): Promise<{ state: string | null }> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit');
  return (await res.json()) as { state: string | null };
}

/** The payment's address, from its orders alone: `grp-` + 40 hex of sha256 over the sorted quote ids. */
const adresseDe = (orderIds: readonly string[]): string =>
  `grp-${createHash('sha256').update(orderIds.map((id) => id.replace(/^ord-/, '')).sort().join('\n')).digest('hex').slice(0, 40)}`;

/* ──────────────────────────────── the walks ──────────────────────────────── */

describe('PANIER-PRIVE-1 — the basket payment’s read answers only its buyer', () => {
  let shop: Boutique;
  let A: Awaited<ReturnType<typeof payerEnsemble>>;
  let B: Awaited<ReturnType<typeof payerEnsemble>>;
  let ventes: string[];

  beforeAll(async () => {
    shop = await boutique();
    A = await payerEnsemble(shop, 'a');
    // Confirmed by the founder's own composition, behind the webhook secret.
    const key = await call(`/checkout/webhook/leg-key/${encodeURIComponent(A.groupId)}?leg=checkout`, { headers: signed });
    if (key.status !== 200) throw new Error(`leg-key ${key.status} ${key.text}`);
    const ok = await post('/checkout/webhook/payment', composeSandboxConfirmation(A.groupId, A.total, new Date().toISOString(), key.json['legKey']), signed);
    if (ok.status !== 200) throw new Error(`webhook ${ok.status} ${ok.text}`);
    // Another payment of the same boutique: its buyer holds tokens of her own.
    B = await payerEnsemble(shop, 'b');
    const lu = await call('/reseller/ventes', { headers: shop.S.bearer });
    if (lu.status !== 200) throw new Error(`ventes ${lu.status} ${lu.text}`);
    ventes = ((lu.json['ventes'] as { orderId: string }[] | undefined) ?? []).map((v) => v.orderId);
  }, 120_000);

  it('her sales read names the two orders paid together, and the payment’s address follows from them', () => {
    expect(ventes).toHaveLength(2);
    expect(adresseDe(ventes)).toBe(A.groupId);
    expect(A.jetons).toHaveLength(2);
    expect(B.jetons).toHaveLength(2);
  });

  it('no header, an empty one, a stranger’s token, another payment’s token and an unknown payment get the same nameless 404', async () => {
    const path = `/checkout/group/${adresseDe(ventes)}`;
    const sans = await call(path);
    expect(sans.status, sans.text).toBe(404);
    expect(sans.json).toEqual({ ok: false });
    expect(sans.headers.get('Cache-Control'), 'a refusal is stamped never-cache like every answer').toBe('private, no-store');
    const nulle = await call('/pas-une-route/du-tout');
    expect(nulle.status, nulle.text).toBe(404);
    expect(nulle.headers.get('Cache-Control'), 'the router’s own 404 is stamped like the refusals').toBe(sans.headers.get('Cache-Control'));
    const refus = [
      ['an empty bearer', await call(path, { headers: { Authorization: 'Bearer ' } })],
      ['a stranger’s token', await call(path, porteur('jeton-qui-ne-vaut-rien-0000000000'))],
      ['another payment’s token', await call(path, porteur(B.jetons[0]!))],
      ['an unknown payment', await call(`/checkout/group/grp-${'0'.repeat(40)}`, porteur(A.jetons[0]!))],
    ] as const;
    for (const [nom, r] of refus) {
      expect(r.status, nom).toBe(404);
      expect(r.text, `${nom} is refused exactly like no header`).toBe(sans.text);
      expect(r.headers.get('Cache-Control'), `${nom}: a refusal is stamped never-cache like every answer`).toBe('private, no-store');
    }
    // A segment that is not a payment id stays the named 400 it always was.
    expect((await call('/checkout/group/pas-un-paiement', porteur(A.jetons[0]!))).status).toBe(400);
  }, 60_000);

  it('each of the payment’s own tokens reads it, stamped never-cache, and what it reads is the ledger', async () => {
    const path = `/checkout/group/${A.groupId}`;
    for (const jeton of A.jetons) {
      const lu = await call(path, porteur(jeton));
      expect(lu.status, lu.text).toBe(200);
      expect(lu.headers.get('Cache-Control')).toBe('private, no-store');
      expect(lu.json['groupId']).toBe(A.groupId);
      expect(lu.json['state']).toBe('confirmed');
      expect(lu.json['amountPaidAtCheckout']).toBe(A.total);
      const articles = lu.json['articles'] as { orderId: string; state: string }[];
      expect(articles.map((a) => a.orderId).sort()).toEqual([...ventes].sort());
      for (const a of articles) expect(a.state, a.orderId).toBe((await audit(a.orderId)).state);
    }
    // Her browser may send her token on this read.
    const pre = await mf.dispatchFetch(`http://c${path}`, { method: 'OPTIONS', headers: { Origin: 'https://shop-plus.pages.dev', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('Access-Control-Allow-Headers') ?? '').toMatch(/Authorization/);
  }, 60_000);

  it('the founder’s sandbox tool reads the state and the one amount behind the webhook secret, and nothing else', async () => {
    const path = `/checkout/webhook/group/${encodeURIComponent(A.groupId)}`;
    expect((await call(path)).status, 'no secret').toBe(401);
    expect((await call(path, { headers: { 'X-Payment-Webhook-Key': 'pas-le-secret' } })).status, 'wrong secret').toBe(401);
    expect((await call(path, porteur(A.jetons[0]!))).status, 'her token is not the secret').toBe(401);
    for (const cle of [WEBHOOK_SECRET, SANDBOX_SECRET]) {
      const lu = await call(path, { headers: { 'X-Payment-Webhook-Key': cle } });
      expect(lu.status, lu.text).toBe(200);
      expect(lu.json).toEqual({ state: 'confirmed', amountPaidAtCheckout: A.total });
    }
    const inconnu = await call(`/checkout/webhook/group/grp-${'0'.repeat(40)}`, { headers: { 'X-Payment-Webhook-Key': WEBHOOK_SECRET } });
    expect(inconnu.status).toBe(404);
    expect(inconnu.json).toEqual({ ok: false });
  }, 60_000);
});
