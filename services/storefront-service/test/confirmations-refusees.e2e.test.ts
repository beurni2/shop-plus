import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { afterAll, describe, expect, it } from 'vitest';
import { composeSandboxRefund } from '../../../scripts/sandbox-payment-confirm.mjs';
import { cleC, seance, boutiqueDe } from './seance';
import { arriveeALaPorte } from './arrivee';

/**
 * ═══ Provider confirmations the order refuses, on the REAL Worker (miniflare
 * on the shipped bundle; every Durable Object real; only Boutik+'s OFFER
 * service stood in: it registers the confirmation and serves the one supply
 * projection). ═══
 *
 * A confirmation is provider truth only when it names a charge this order
 * asked for. Each refusal here is asked of the order's own ledger — its
 * escrow, its door leg, its outbox — never of the answer alone.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'confirmations-refusees-'));
const T0 = '2026-12-06T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-cr001';
const PROGRESS_SECRET = 'test-progress-write-secret-cr001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-cr001';

const SUPPLY = [
  {
    productVersionId: 'pv-cr-1',
    offerVersion: 'ov-cr-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 50,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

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
      PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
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

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

type Seance = Awaited<ReturnType<typeof seance>>;
type Mode = 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
const PORTE: Mode = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

/** Her shop, her listing, a quote in the given mode, its hold and the order with the buyer's contact — not yet paid. */
async function commande(S: Seance, n: string, phoneAcheteuse: string, mode: Mode): Promise<{ orderId: string; paye: number; du: number }> {
  const B = boutiqueDe(S, 'CR');
  const created = await monde().dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique de Salimata', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-cr-${n}`, at: T0,
    }),
  });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${await created.text()}`);
  await monde().dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  const pub = await monde().dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-cr-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-cr-1', offerVersion: 'ov-cr-1',
      markup: 1_500, correlationId: `corr-cr-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await monde().dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-cr-1', paymentMode: mode, zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: `rk-cr-${n}-${'x'.repeat(10)}`,
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string; amountPaidAtCheckout?: number; amountDueAtDelivery?: number };
  if (typeof quote.quoteId !== 'string') throw new Error(`setup: quote ${quoteRes.status} ${JSON.stringify(quote)}`);
  const held = await monde().dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` }),
  });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
  const ordered = await monde().dispatchFetch('http://c/checkout/order', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
      contact: { phone: phoneAcheteuse, quartier: 'Gounghin', repere: 'en face de la pharmacie' },
    }),
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${await ordered.text()}`);
  return { orderId: `ord-${quote.quoteId}`, paye: Number(quote.amountPaidAtCheckout), du: Number(quote.amountDueAtDelivery) };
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

interface Audit {
  state: string;
  doorLeg: string;
  legKeys: Record<string, string>;
  escrow: { paymentLegs: { legType: string; amount: number; collectRef: string }[] } | null;
  reconAlerts: { payload: Record<string, unknown> }[];
}

async function auDo(orderId: string, path: string): Promise<Record<string, unknown>> {
  const ns = await monde().getDurableObjectNamespace('ORDER');
  return safeJson(await (await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`)).text());
}

const audit = async (orderId: string): Promise<Audit> => (await auDo(orderId, '/entry/audit')) as unknown as Audit;

/** The certified mock's own door confirmation for this order, with `over` laid on its payload. */
function confirmationPorte(orderId: string, amount: number, over: Record<string, unknown>): unknown {
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId, paymentAttemptId: `att-door-${orderId}`, amount,
    correlationId: `corr-${orderId}`, requestedAtIso: T0, legType: 'door',
  });
  const event = structuredClone(provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1')!.event) as unknown as {
    payload: Record<string, unknown>;
  };
  event.payload = { ...event.payload, ...over };
  return event;
}

async function webhookPorte(event: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await monde().dispatchFetch('http://c/checkout/webhook/door', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET },
    body: JSON.stringify(event),
  });
  return { status: res.status, body: safeJson(await res.text()) };
}

/** The buyer at her door: the order asks the provider for the product's payment. */
async function chargerPorte(orderId: string, n: string): Promise<void> {
  await arriveeALaPorte(monde(), orderId);
  const res = await monde().dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}/door-charge`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ holderRef: `holder-${n}`, commandId: `cmd-door-${n}` }),
  });
  if (res.status !== 200) throw new Error(`setup: door charge ${res.status} ${await res.text()}`);
}

/** Séra's validated delivery, on Séra's own credential. */
async function livree(orderId: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await monde().dispatchFetch('http://c/fulfillment/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
    body: JSON.stringify({
      name: 'delivery.validated.v1',
      envelope: {
        command_id: `eligibility-${orderId}`, correlation_id: `corr-${orderId}`,
        aggregateVersion: 9, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1',
      },
      payload: {
        order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`,
        result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-cr-001',
      },
    }),
  });
  return { status: res.status, body: safeJson(await res.text()) };
}

/** The founder's read, on key C: the payout lines as the ledger stores them. */
async function lignesDePaiement(orderId: string): Promise<unknown> {
  const res = await monde().dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party`, { headers: cleC });
  if (res.status !== 200) throw new Error(`setup: founder read ${res.status}`);
  return safeJson(await res.text())['obligations'];
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The checkout payment's confirmation exactly as `payer` sent it, under another command id: the same money announced again. */
async function encoreLaCaisse(orderId: string, paye: number, commandId: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const cle = (await audit(orderId)).legKeys['checkout'];
  const res = await monde().dispatchFetch('http://c/checkout/webhook/payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET },
    body: JSON.stringify({
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: {
        command_id: commandId, correlation_id: `corr-${orderId}`, aggregateVersion: 1,
        actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1',
      },
      payload: {
        provider: 'sandbox-provider', payment_attempt_id: cle,
        collectRef: `collect-${orderId}`, amount: paye,
        fee: 0, status: 'held', order_id: orderId, redelivery: false,
      },
    }),
  });
  return { status: res.status, body: safeJson(await res.text()) };
}

/** Séra brought the parcel back: refused on the seller's fault, on Séra's own credential. */
async function refusee(orderId: string): Promise<void> {
  const res = await monde().dispatchFetch('http://c/fulfillment/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
    body: JSON.stringify({
      name: 'delivery.refused.v1',
      envelope: {
        command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`,
        aggregateVersion: 9, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1',
      },
      payload: { order_id: orderId, task_id: `task-${orderId}`, rejection: 'valid_rejection', fault_class: 'seller' },
    }),
  });
  if (res.status !== 200) throw new Error(`setup: refusal ${res.status} ${await res.text()}`);
}

/** The founder's sandbox tool: wait until the order asked the provider for her refund, then confirm every one. */
async function rembourser(orderId: string): Promise<void> {
  const fin = Date.now() + 20_000;
  let res = await monde().dispatchFetch(`http://c/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, { headers: { 'X-Payment-Webhook-Key': WEBHOOK_SECRET } });
  while (res.status !== 200) {
    if (Date.now() > fin) throw new Error(`setup: the refund of ${orderId} was never asked`);
    await pause(200);
    res = await monde().dispatchFetch(`http://c/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, { headers: { 'X-Payment-Webhook-Key': WEBHOOK_SECRET } });
  }
  for (const r of safeJson(await res.text())['remboursements'] as { refundKey: string; amount: number; collectRef: string }[]) {
    const ok = await monde().dispatchFetch('http://c/checkout/webhook/refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET },
      body: JSON.stringify(composeSandboxRefund(orderId, r, new Date().toISOString())),
    });
    if (ok.status !== 200) throw new Error(`setup: refund confirmation ${ok.status} ${await ok.text()}`);
  }
}

describe('provider confirmations the order refuses — nothing reaches the book, custody or the payout lines', () => {
  it('a door confirmation on an order whose door was never charged is refused even when its charge id is null: door still due, no door money, no door signal', async () => {
    mf ??= monter();
    const S = await seance(monde(), 'cr1');
    const c = await commande(S, '0001', '76 10 20 31', PORTE);
    await payer(c.orderId, c.paye);
    const avant = await audit(c.orderId);
    // The door is owed and no charge was ever asked for it.
    expect([avant.state, avant.doorLeg, 'door' in avant.legKeys]).toEqual(['confirmed', 'due', false]);

    const res = await webhookPorte(confirmationPorte(c.orderId, c.du, { payment_attempt_id: null }));
    expect({ status: res.status, error: res.body['error'] }).toEqual({ status: 422, error: 'attempt_mismatch' });

    const apres = await audit(c.orderId);
    expect(apres.doorLeg).toBe('due');
    expect(apres.escrow?.paymentLegs.map((l) => [l.legType, l.amount])).toEqual([['checkout', c.paye]]);
    const outbox = await auDo(c.orderId, '/entry/outbox');
    expect(outbox['ok']).toBe(true);
    expect('doorSignal' in outbox).toBe(false);
  });

  it('a door confirmation naming the checkout payment\'s collection reference is no replay: refused and alerted, door still due, and Séra\'s delivery writes no payout lines', async () => {
    mf ??= monter();
    const S = await seance(monde(), 'cr2');
    const c = await commande(S, '0002', '76 10 20 32', PORTE);
    await payer(c.orderId, c.paye);
    await chargerPorte(c.orderId, '0002');
    const cle = (await audit(c.orderId)).legKeys['door'];
    expect(typeof cle).toBe('string');

    // Her door charge's own id, the right amount — and the checkout payment's collection reference.
    const res = await webhookPorte(confirmationPorte(c.orderId, c.du, { payment_attempt_id: cle, collectRef: `collect-${c.orderId}` }));
    expect({ status: res.status, error: res.body['error'] }).toEqual({ status: 409, error: 'conflicting_escrow_for_order' });

    const apres = await audit(c.orderId);
    expect(apres.doorLeg).toBe('due');
    expect(apres.escrow?.paymentLegs.map((l) => [l.legType, l.collectRef, l.amount])).toEqual([['checkout', `collect-${c.orderId}`, c.paye]]);
    expect(apres.reconAlerts.map((a) => [a.payload['alert'], a.payload['refusal']])).toEqual([
      ['conflicting_provider_confirmation', 'conflicting_escrow_for_order'],
    ]);
    expect('doorSignal' in (await auDo(c.orderId, '/entry/outbox'))).toBe(false);

    const v = await livree(c.orderId);
    expect({ status: v.status, reason: v.body['reason'] }).toEqual({ status: 409, reason: 'eligibility_before_funded_legs' });
    expect(await lignesDePaiement(c.orderId)).toEqual([]);
  });

  it('the same payment confirmed again after her refund is refused and alerted once, however often it comes back; a paid order alerts the same way', async () => {
    mf ??= monter();
    const S = await seance(monde(), 'cr3');
    const c = await commande(S, '0003', '76 10 20 33', 'FULL_PREPAY');
    await payer(c.orderId, c.paye);
    await refusee(c.orderId);
    await rembourser(c.orderId);
    const avant = await audit(c.orderId);
    expect(avant.state).toBe('refunded');

    for (const fois of [1, 2]) {
      const res = await encoreLaCaisse(c.orderId, c.paye, `whk-rival-${c.orderId}`);
      expect({ fois, status: res.status, error: res.body['error'] }).toEqual({ fois, status: 409, error: 'out_of_order' });
    }
    const apres = await audit(c.orderId);
    expect(apres.state).toBe('refunded');
    expect(apres.escrow).toEqual(avant.escrow);
    expect(apres.reconAlerts.map((a) => [a.payload['alert'], a.payload['local_state']])).toEqual([['conflicting_provider_confirmation', 'refunded']]);

    // Control: on an order paid and not refunded, the same second confirmation is refused and alerted as before.
    const t = await commande(await seance(monde(), 'cr4'), '0004', '76 10 20 34', 'FULL_PREPAY');
    await payer(t.orderId, t.paye);
    const res = await encoreLaCaisse(t.orderId, t.paye, `whk-rival-${t.orderId}`);
    expect({ status: res.status, error: res.body['error'] }).toEqual({ status: 409, error: 'out_of_order' });
    expect((await audit(t.orderId)).reconAlerts.map((a) => [a.payload['alert'], a.payload['local_state']])).toEqual([['conflicting_provider_confirmation', 'confirmed']]);
  });

  it('a door confirmation one franc short or one franc over is refused by its amount and alerted; door still due, no door money, no door signal; the right franc then pays the door', async () => {
    mf ??= monter();
    const S = await seance(monde(), 'cr5');
    const c = await commande(S, '0005', '76 10 20 35', PORTE);
    await payer(c.orderId, c.paye);
    await chargerPorte(c.orderId, '0005');
    const cle = (await audit(c.orderId)).legKeys['door'];
    expect(typeof cle).toBe('string');

    // Her door charge's own id; only the franc is wrong. Each is its own delivery from the provider.
    for (const [montant, envoi] of [[c.du - 1, 'court'], [c.du + 1, 'plus']] as const) {
      const event = confirmationPorte(c.orderId, montant, { payment_attempt_id: cle }) as { envelope: Record<string, unknown> };
      event.envelope = { ...event.envelope, command_id: `whk-porte-${envoi}-${c.orderId}` };
      const res = await webhookPorte(event);
      expect({ montant, status: res.status, error: res.body['error'] }).toEqual({ montant, status: 422, error: 'amount_mismatch' });
    }

    const apres = await audit(c.orderId);
    expect(apres.doorLeg).toBe('due');
    expect(apres.escrow?.paymentLegs.map((l) => [l.legType, l.amount])).toEqual([['checkout', c.paye]]);
    expect(apres.reconAlerts.map((a) => [a.payload['alert'], a.payload['leg'], a.payload['provider_amount'], a.payload['expected_amount']])).toEqual([
      ['provider_amount_contradicts_quote', 'door', c.du - 1, c.du],
      ['provider_amount_contradicts_quote', 'door', c.du + 1, c.du],
    ]);
    expect('doorSignal' in (await auDo(c.orderId, '/entry/outbox'))).toBe(false);

    // Control: the same charge, the right franc.
    const juste = await webhookPorte(confirmationPorte(c.orderId, c.du, { payment_attempt_id: cle }));
    expect(juste.status).toBe(200);
    expect((await audit(c.orderId)).doorLeg).toBe('paid');
  });
});
