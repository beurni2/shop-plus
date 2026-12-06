import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QuoteSchema, assertQuoteReconciles } from '@platform/contracts';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { cleC, seance, boutiqueDe } from './seance';
import { ecrire, fichierDe, valeur } from './registre-stockage';

/**
 * ═══ HER NET IS THE STORED QUOTE'S, TO THE FRANC, WHATEVER THE FEE — on the
 * REAL Worker (miniflare on the shipped bundle; every Durable Object real;
 * only Boutik+'s OFFER service stood in) ═══
 *
 *   « reseller fee 20%·(C+M) · reseller sees net » — and at FRAIS-ZERO
 *   (founder 2026-08-25) every rate is 0, so a live quote's net IS C + M.
 *
 * With the rates at 0 nothing a request can make tells « her net, copied off
 * the quote » from « C + M, worked out again »: both give the same franc. So
 * this world is stopped once the sale is paid, and the order's own stored
 * quote is written back as a quote issued under a reseller fee above zero
 * would stand — the fee, her net (C + M − fee) and the platform's product fee
 * revenue moved together, §5.4 still reconciling, the canon schema still
 * parsing it. Started again, her sales and the founder's board must carry the
 * STORED net, never C + M.
 *
 * The fee below is a number of this test only (20 % of C + M here); no rate
 * is set anywhere. WRITE ONLY WHILE NO MINIFLARE HOLDS THE FOLDER.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'net-avec-frais-'));
const T0 = '2026-12-06T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-nf001';
const FRAIS = 500;

const SUPPLY = [
  {
    productVersionId: 'pv-nf-1',
    offerVersion: 'ov-nf-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 50,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

const confirmees = new Set<string>();
let mf: Miniflare | undefined;

function monter(): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: cleC.Authorization.slice('Bearer '.length),
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
          const body = (await request.json().catch(() => null)) as { payload?: { orderId?: string } } | null;
          if (typeof body?.payload?.orderId === 'string') confirmees.add(body.payload.orderId);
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
}

const monde = (): Miniflare => {
  if (mf === undefined) throw new Error('no world is running');
  return mf;
};

afterAll(async () => {
  await mf?.dispose().catch(() => undefined);
  rmSync(persist, { recursive: true, force: true });
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Setup only: wait for a far side to have heard what it must, or say what is missing. */
async function attendre(ok: () => boolean, quoi: string, ms = 30_000): Promise<void> {
  const fin = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > fin) throw new Error(`setup: ${quoi} never happened`);
    await pause(100);
  }
}

type Seance = Awaited<ReturnType<typeof seance>>;

/** Her shop, her listing, a FULL_PREPAY quote, its hold and the order — not yet paid. */
async function commande(S: Seance, n: string): Promise<{ orderId: string; paye: number }> {
  const B = boutiqueDe(S, 'NF');
  const created = await monde().dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique de Salimata', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-nf-${n}`, at: T0,
    }),
  });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${await created.text()}`);
  await monde().dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  const pub = await monde().dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-nf-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-nf-1', offerVersion: 'ov-nf-1',
      markup: 1_500, correlationId: `corr-nf-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await monde().dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-nf-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: `rk-nf-${n}-${'x'.repeat(10)}`,
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string; amountPaidAtCheckout?: number };
  if (typeof quote.quoteId !== 'string') throw new Error(`setup: quote ${quoteRes.status}`);
  const held = await monde().dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` }),
  });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
  const ordered = await monde().dispatchFetch('http://c/checkout/order', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
      contact: { phone: '70 11 22 33', quartier: 'Gounghin', repere: 'en face de la pharmacie' },
    }),
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status}`);
  return { orderId: `ord-${quote.quoteId}`, paye: Number(quote.amountPaidAtCheckout) };
}

/** The provider's confirmation of the checkout leg, under the key the order charged with. */
async function payer(orderId: string, paye: number): Promise<void> {
  const nsOrd = await monde().getDurableObjectNamespace('ORDER');
  const auditRec = (await (await nsOrd.get(nsOrd.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
    legKeys?: Record<string, string>;
  };
  const legKey = auditRec.legKeys?.['checkout'];
  if (legKey === undefined) throw new Error(`no checkout leg key on ${orderId}`);
  const paid = await monde().dispatchFetch('http://c/checkout/webhook/payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET },
    body: JSON.stringify({
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: {
        command_id: `whk-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1,
        actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1',
      },
      payload: {
        provider: 'sandbox-provider', payment_attempt_id: legKey,
        collectRef: `collect-${orderId}`, amount: paye,
        fee: 0, status: 'held', order_id: orderId, redelivery: false,
      },
    }),
  });
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${await paid.text()}`);
}

/** Her row for this order, on her own sales read. */
async function saLigne(S: Seance, orderId: string): Promise<Record<string, unknown> | undefined> {
  const res = await monde().dispatchFetch('http://c/reseller/ventes', { headers: { Authorization: S.bearer.Authorization } });
  expect(res.status).toBe(200);
  const rows = (safeJson(await res.text())['ventes'] as Record<string, unknown>[] | undefined) ?? [];
  return rows.find((r) => r['orderId'] === orderId);
}

/** Her line on the founder's board, on key C. */
async function saRangee(S: Seance): Promise<Record<string, unknown> | undefined> {
  const res = await monde().dispatchFetch('http://c/reseller/suivi', { headers: cleC });
  expect(res.status).toBe(200);
  const lignes = (safeJson(await res.text())['lignes'] as Record<string, unknown>[] | undefined) ?? [];
  return lignes.find((l) => l['accountId'] === S.accountId);
}

interface OrigineStockee { quoteBytes: string; [cle: string]: unknown }

describe('her net is the stored quote\'s, to the franc, whatever the fee', () => {
  it('a paid sale whose stored quote carries a reseller fee above zero: her sales and the founder\'s board carry the stored net, never C + M', async () => {
    mf = monter();
    const S = await seance(monde(), 'nf1');
    const { orderId, paye } = await commande(S, '0001');
    await payer(orderId, paye);
    await attendre(() => confirmees.has(orderId), 'the confirmed sale at Boutik+');
    expect((await saLigne(S, orderId))?.['state']).toBe('confirmed');
    const hex = (await monde().getDurableObjectNamespace('ORDER')).idFromName(orderId).toString();
    await pause(500);
    await mf.dispose();
    mf = undefined;

    // The stopped world: the order's quote as one issued under a fee would stand.
    const f = fichierDe(persist, 'OrderDO', hex);
    const origine = valeur<OrigineStockee>(f, 'order-origin');
    if (origine === undefined) throw new Error('setup: the order has no stored origin');
    const quote = QuoteSchema.parse(JSON.parse(origine.quoteBytes));
    const brut = quote.sellerFundedCommission + quote.resellerMarkup;
    expect(quote.resellerPlatformFee, 'a live quote today carries no reseller fee').toBe(0);
    expect(quote.resellerNet).toBe(brut);
    const plantee = QuoteSchema.parse({
      ...quote,
      resellerPlatformFee: FRAIS,
      resellerNet: brut - FRAIS,
      platformProductFeeRevenue: quote.platformProductFeeRevenue + FRAIS,
    });
    assertQuoteReconciles(plantee);
    ecrire(f, [['order-origin', { ...origine, quoteBytes: JSON.stringify(plantee) }]]);
    const relue = QuoteSchema.parse(JSON.parse(valeur<OrigineStockee>(f, 'order-origin')!.quoteBytes));
    expect(relue.resellerNet, 'the plant is what the order now holds').toBe(brut - FRAIS);

    // Started again: every read of her money carries the stored net.
    mf = monter();
    const ligne = await saLigne(S, orderId);
    expect(ligne?.['state']).toBe('confirmed');
    expect(ligne?.['resellerNet'], 'her sales: the stored net').toBe(brut - FRAIS);
    const rangee = await saRangee(S);
    expect(rangee?.['ventes']).toBe(1);
    expect(rangee?.['netFcfa'], 'the founder\'s board: the stored net').toBe(brut - FRAIS);
    await mf.dispose();
    mf = undefined;
  }, 120_000);
});
