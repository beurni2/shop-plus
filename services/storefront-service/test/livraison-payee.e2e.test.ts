import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, seance, type Seance } from './seance';
import { arriveeALaPorte } from './arrivee';

/**
 * ═══ HER SALE SAYS WHEN THE ARTICLE IS STILL TO BE PAID AT THE DOOR — on the
 * REAL Worker (miniflare on the shipped bundle, every Durable Object real;
 * only Boutik+'s OFFER service stood in, to the bounds `listes-pages.e2e`
 * and `gains-verite.e2e` use). ═══
 *
 * Build Spec §5.5: Option B pays `D` at checkout and the product
 * (`amountDueAtDelivery = productSubtotal`) at the door. A sale confirmed on
 * its delivery fee alone is not a paid sale, so her row carries ONE yes/no
 * fact — `porteDue: true` — while the order's door leg is due, and nothing
 * otherwise. Never an amount: her net stays the only franc on her wire.
 *
 * Each road is asked of the order's OWN book first (its state, its door leg),
 * then of the order's read for her (`/entry/reseller/{id}`), then of her wire
 * exactly as the Worker serves it, and last through her app's OWN port
 * (`HttpResellerFeed`, riding her session over `globalThis.fetch` into this
 * Worker). Nothing of the app is stubbed. The row shapes asserted here are
 * the rows `apps/reseller-app/test/rendu-livraison-payee.test.tsx` walks.
 *
 *   (1) pay at the door, only the delivery fee confirmed ⇒ `porteDue: true`;
 *   (2) the provider confirms the door leg ⇒ the flag is gone;
 *   (3) paid in full ⇒ never the flag;
 *   (4) refused at the door ⇒ the sale ended, so never the flag — even though
 *       the order stays `confirmed` and its door leg is never paid.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'livraison-payee-'));
const WEBHOOK_SECRET = 'test-payment-webhook-secret-lvp001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-lvp001';
const PROGRESS_SECRET = 'test-progress-write-secret-lvp001';
const T0 = '2026-12-07T08:00:00.000Z';
const BASE = 'http://c';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };

/** Door-eligible (verified tier, inspectable category), so both payment modes exist. */
const SUPPLY = [
  {
    productVersionId: 'pv-lvp-1',
    offerVersion: 'ov-lvp-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 50,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

let mf: Miniflare;

beforeAll(() => {
  mf = new Miniflare({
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
        if (request.method === 'POST' && path === '/fulfillment/delivery-refused') {
          // Boutik+ RETOUR-RAYON-1: a door refusal waits for the supplier's return code.
          return Response.json({ ok: true, status: 'restock_on_return' });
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
  // Her app's `fetch`, crossing into THIS Worker. Only the transport is bridged.
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { signal: _signal, ...reste } = init ?? {};
    return (await mf.dispatchFetch(url, reste as never)) as unknown as Response;
  }) as typeof fetch;
});
afterAll(async () => {
  delete (globalThis as { fetch?: unknown }).fetch;
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const poste = async (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) => {
  const res = await mf.dispatchFetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
};

/** The order object's own answer on one of its internal roads. */
async function auDo(orderId: string, path: string): Promise<Record<string, unknown>> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return safeJson(await (await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`)).text());
}

interface Audit {
  state: string;
  doorLeg: string;
  legKeys: Record<string, string>;
  remboursement: { decision: string } | null;
}
const audit = async (orderId: string): Promise<Audit> => (await auDo(orderId, '/entry/audit')) as unknown as Audit;

/** The order's read for HER, the one her sales list is built from. */
const lectureDuVendeur = (orderId: string, S: Seance): Promise<Record<string, unknown>> =>
  auDo(orderId, `/entry/reseller/${encodeURIComponent(S.accountId)}`);

/** Her wire exactly as the Worker sends it, one row per order id. */
async function sonFil(S: Seance): Promise<Map<string, Record<string, unknown>>> {
  const res = await mf.dispatchFetch(`${BASE}/reseller/ventes`, { headers: { Authorization: `Bearer ${S.session}` } });
  const body = safeJson(await res.text());
  if (res.status !== 200) throw new Error(`her wire ${res.status} ${JSON.stringify(body)}`);
  expect(body['incomplet'], 'every row was read').toBe(false);
  return new Map(((body['ventes'] as Record<string, unknown>[] | undefined) ?? []).map((r) => [String(r['orderId']), r]));
}

/** A row less its identity and her net: what is left says what the sale IS. */
function forme(fil: Map<string, Record<string, unknown>>, orderId: string): Record<string, unknown> {
  const r = fil.get(orderId);
  expect(r, `${orderId} on her wire`).toBeDefined();
  const { orderId: _o, createdAt: _c, resellerNet, productVersionId: _p, ...reste } = r!;
  expect(typeof resellerNet, 'her net, the one franc on her row').toBe('number');
  return reste;
}

let seq = 0;
const freshKey = (): string => `rk-lvp-${String((seq += 1)).padStart(4, '0')}-${'w'.repeat(10)}`;

type Mode = 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

/** A provider-confirmed checkout leg on an order under HER attribution (the `gains-vrais.e2e` road). */
async function commandePayee(S: Seance, n: string, mode: Mode): Promise<string> {
  const B = boutiqueDe(S, 'LVP');
  const created = await poste('/storefronts', {
    commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
    shortCode: B.shortCode, name: 'Boutique de Awa', zone: 'Ouagadougou',
    category: 'Général', correlationId: `corr-lvp-${n}`, at: T0,
  }, S.bearer);
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
  await poste(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  const pub = await poste('/listings', {
    commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-lvp-1`, storefrontId: B.id,
    resellerId: S.accountId, productVersionId: 'pv-lvp-1', offerVersion: 'ov-lvp-1',
    markup: 1_500, correlationId: `corr-lvp-${n}`, at: T0,
  }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  const quote = await poste('/checkout/quote', {
    slug: B.slug, pid: 'pv-lvp-1', paymentMode: mode, zoneTo: 'Ouagadougou',
    attributionResellerId: S.accountId, requestKey: freshKey(),
  });
  const quoteId = quote.json['quoteId'];
  if (typeof quoteId !== 'string') throw new Error(`setup: quote ${quote.status} ${quote.text}`);
  const held = await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status} ${held.text}`);
  const ordered = await poste('/checkout/order', {
    quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
    contact: { phone: '76 00 99 88', quartier: 'Gounghin', repere: 'en face de la pharmacie' },
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${ordered.text}`);
  const orderId = `ord-${quoteId}`;
  const legKey = (await audit(orderId)).legKeys['checkout'];
  if (legKey === undefined) throw new Error(`no checkout leg key on ${orderId}`);
  const paid = await poste('/checkout/webhook/payment', {
    name: 'payment.checkout_leg_confirmed.v1',
    envelope: {
      command_id: `whk-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1,
      actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1',
    },
    payload: {
      provider: 'sandbox-provider', payment_attempt_id: legKey,
      collectRef: `collect-${orderId}`, amount: Number(ordered.json['amountPaidAtCheckout']),
      fee: 0, status: 'held', order_id: orderId, redelivery: false,
    },
  }, signe);
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${paid.text}`);
  return orderId;
}

/** The buyer pays the product at the door; the provider confirms that leg (the `gains-vrais.e2e` road). */
async function payerALaPorte(orderId: string, n: string): Promise<void> {
  await arriveeALaPorte(mf, orderId);
  const porte = await poste(`/checkout/order/${encodeURIComponent(orderId)}/door-charge`, { holderRef: `holder-${n}`, commandId: `cmd-door-${n}` });
  if (porte.status !== 200) throw new Error(`setup: door charge ${porte.status} ${porte.text}`);
  const split = (await auDo(orderId, '/entry/gains'))['split'] as { productSubtotal: number };
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId, paymentAttemptId: (await audit(orderId)).legKeys['door']!, amount: split.productSubtotal,
    correlationId: `corr-${orderId}`, requestedAtIso: T0, legType: 'door',
  });
  const event = provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1')!.event;
  const paid = await poste('/checkout/webhook/door', event, signe);
  if (paid.status !== 200) throw new Error(`setup: door webhook ${paid.status} ${paid.text}`);
}

/** Séra's refused-course fact, on the progress door (the `gains-verite.e2e` road). */
const refus = (orderId: string, payload: Record<string, unknown>) =>
  poste('/fulfillment/progress', {
    name: 'delivery.refused.v1',
    envelope: {
      command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`,
      aggregateVersion: 9, actor: 'custody-service:e1', serverTime: T0, version: '1',
    },
    payload: { order_id: orderId, task_id: `task-${orderId}`, ...payload },
  }, { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` });

describe('her sale says when the article is still to be paid at the door — on the real Worker', () => {
  it('(1) pay at the door, only the delivery fee confirmed: the order says `porteDue`, her wire carries it, and it is no amount', async () => {
    const S = await seance(mf, 'lvp1');
    const orderId = await commandePayee(S, '0001', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');

    const livre = await audit(orderId);
    expect(livre.state).toBe('confirmed');
    expect(livre.doorLeg, 'the product is still owed at the door').toBe('due');

    expect((await lectureDuVendeur(orderId, S))['porteDue'], 'the order\'s read for her').toBe(true);
    expect(forme(await sonFil(S), orderId)).toEqual({ state: 'confirmed', zoneTo: '', porteDue: true });
  }, 60_000);

  it('(2) the provider confirms the door leg: the flag leaves the order\'s read and her wire', async () => {
    const S = await seance(mf, 'lvp2');
    const orderId = await commandePayee(S, '0002', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
    expect((await lectureDuVendeur(orderId, S))['porteDue'], 'before: still to be paid at the door').toBe(true);

    await payerALaPorte(orderId, '0002');
    expect((await audit(orderId)).doorLeg).toBe('paid');
    expect('porteDue' in (await lectureDuVendeur(orderId, S)), 'after: the order\'s read says nothing of the door').toBe(false);
    expect(forme(await sonFil(S), orderId)).toEqual({ state: 'confirmed', zoneTo: '' });
  }, 60_000);

  it('(3) paid in full: never the flag', async () => {
    const S = await seance(mf, 'lvp3');
    const orderId = await commandePayee(S, '0003', 'FULL_PREPAY');
    expect((await audit(orderId)).doorLeg).toBe('none');
    expect('porteDue' in (await lectureDuVendeur(orderId, S))).toBe(false);
    expect(forme(await sonFil(S), orderId)).toEqual({ state: 'confirmed', zoneTo: '' });
  }, 60_000);

  it('(4) refused at the door: the sale ended, so neither her read nor her wire says the article is still to be paid', async () => {
    const S = await seance(mf, 'lvp6');
    const orderId = await commandePayee(S, '0006', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
    expect((await lectureDuVendeur(orderId, S))['porteDue'], 'before: still to be paid at the door').toBe(true);
    const r = await refus(orderId, { family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true });
    expect(`${r.status} ${r.text}`).toBe('200 {"ok":true,"status":"recorded"}');

    // THE LEDGER: still `confirmed`, the door leg never paid — and the order ended.
    const livre = await audit(orderId);
    expect(livre.state).toBe('confirmed');
    expect(livre.doorLeg, 'nothing pays the door leg of a refused sale').toBe('due');
    expect(livre.remboursement?.decision).toBe('ouvert');

    const lue = await lectureDuVendeur(orderId, S);
    expect(lue['refusee'], 'her read knows the sale ended').toBe(true);
    expect('porteDue' in lue, 'the order\'s read for her').toBe(false);
    expect(forme(await sonFil(S), orderId)).toEqual({ state: 'confirmed', zoneTo: '', refusee: true });
  }, 60_000);

  it('her own app reads her wire: the sale still to be paid at the door keeps the flag; the paid one has none', async () => {
    const S = await seance(mf, 'lvp4');
    const aLaPorte = await commandePayee(S, '0004', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
    const payee = await commandePayee(S, '0005', 'FULL_PREPAY');
    const { HttpResellerFeed } = await import('../../../apps/reseller-app/src/sales/feed-service');
    const res = await new HttpResellerFeed(BASE).mesVentes(S.session);
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    const parId = new Map(res.ventes.map((v) => [v.orderId, v as unknown as Record<string, unknown>]));
    expect(parId.get(aLaPorte)?.['porteDue'], 'the door sale, as her app holds it').toBe(true);
    expect(parId.has(payee), 'the paid sale is on her list').toBe(true);
    expect('porteDue' in parId.get(payee)!, 'the paid sale carries no door fact').toBe(false);
  }, 60_000);
});
