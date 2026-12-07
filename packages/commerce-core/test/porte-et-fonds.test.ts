import { describe, expect, it } from 'vitest';
import {
  MockPaymentProvider,
  OrderSpine,
  WORKED_BASELINE_INPUT,
  issueQuote,
  type RefusCourse,
} from '../src/index.js';

/**
 * Two money guards of the order spine, each driven to the refusal it exists
 * for through the certified sandbox mock (the charge, the provider's own
 * webhooks):
 *   · §5.5 Option B — the door payment is the quote's amountDueAtDelivery to
 *     the franc: one franc short or over is refused by its amount, alerted,
 *     and moves nothing;
 *   · SP3.2 / SP-I13 — no confirmed order without a funded checkout leg: an
 *     order back at `paid` on its door payment after its checkout leg was
 *     refunded cannot be confirmed.
 */

const T = '2026-12-06T10:00:00.000Z';
const flags = { version: 'porte-fonds-test', flags: {}, kills: [], killedCategories: [] };

const PAY_AT_DOOR = {
  eligibility: { buyerRef: 'buyer-pf-1', state: 'allowed', buyerRefusalCount: 0, buyerRiskState: 'normal', requiredDeposit: 0 },
  sellerTier: 'verified',
  category: 'fashion_bags_fabrics',
  zoneTo: 'ouaga-centre',
  policy: {
    version: 'option-b-policy.porte-fonds-test',
    priceCapFcfa: 25_000,
    minSellerTier: 'verified',
    inspectableCategories: ['fashion_bags_fabrics'],
    networkReliableZones: ['ouaga-centre'],
  },
};

/** A REAL Option-B spine, its checkout leg charged and the order confirmed — the door still due. */
function commandePorte(seed: string) {
  const provider = new MockPaymentProvider();
  const issued = issueQuote(
    { flags, now: () => new Date(T), newId: () => `quote-${seed}` },
    {
      listingRef: 'lst-1',
      offerRef: 'offer-1',
      attributionResellerId: 'rs-1',
      ...WORKED_BASELINE_INPUT,
      paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR',
      payAtDoor: PAY_AT_DOOR,
      nowIso: T,
    } as Parameters<typeof issueQuote>[1],
  );
  if (!issued.ok) throw new Error(`quote refused: ${issued.reason}`);
  const orderId = `order-${seed}`;
  const correlationId = `corr-${seed}`;
  const spine = new OrderSpine({
    quote: issued.quote,
    supplierRef: 'sup-1',
    correlationId,
    issueCommandId: `issue-${seed}`,
    actor: 'test',
    serverTime: T,
  });
  spine.advance({ command_id: `rsv-${seed}`, actor: 'a', serverTime: T, to: 'reserved', chainAdditions: { reservation_id: `res-${seed}` } });
  spine.advance({ command_id: `pay-${seed}`, actor: 'a', serverTime: T, to: 'payment_pending', chainAdditions: { payment_attempt_id: `att-${seed}`, order_id: orderId } });
  provider.initiateCharge({ orderId, paymentAttemptId: `att-${seed}`, amount: issued.quote.amountPaidAtCheckout, correlationId, requestedAtIso: T, legType: 'checkout' });
  const webhook = provider.webhookDeliveryPlan().find((d) => d.event.payload['order_id'] === orderId && d.event.name === 'payment.checkout_leg_confirmed.v1')!.event;
  if (!spine.onProviderPaymentEvent(webhook, `att-${seed}`).applied) throw new Error('setup: checkout refused');
  if (!spine.confirmOrder({ command_id: `cf-${seed}`, actor: 't', serverTime: T }).applied) throw new Error('setup: confirm refused');
  expect(spine.doorLegState).toBe('due');
  return { spine, quote: issued.quote, orderId, correlationId };
}

/** The certified mock's own door confirmation for `amount`, under the door charge's key. */
function confirmationPorte(c: ReturnType<typeof commandePorte>, amount: number) {
  const provider = new MockPaymentProvider();
  provider.initiateCharge({ orderId: c.orderId, paymentAttemptId: `door-${c.orderId}`, amount, correlationId: c.correlationId, requestedAtIso: T, legType: 'door' });
  return provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1')!.event;
}

const JUSTIFIE: RefusCourse = { nature: 'refus_justifie', faultClass: 'seller' };

describe('the door payment is the quote\'s amount to the franc', () => {
  it('one franc short and one franc over are refused by their amount and alerted; the door stays due and no door money is recorded; the right amount pays it', () => {
    const c = commandePorte('pf1');
    const du = c.quote.amountDueAtDelivery;
    expect(du).toBeGreaterThan(0);
    for (const montant of [du - 1, du + 1]) {
      const r = c.spine.onProviderDoorPaymentEvent(confirmationPorte(c, montant), `door-${c.orderId}`);
      expect(r.applied, `${montant}`).toBe(false);
      if (r.applied) continue;
      expect(r.reason, `${montant}`).toBe('amount_mismatch');
      expect(r.alert?.payload, `${montant}`).toMatchObject({
        alert: 'provider_amount_contradicts_quote', leg: 'door', provider_amount: montant, expected_amount: du,
      });
    }
    expect(c.spine.doorLegState).toBe('due');
    expect(c.spine.ledger.escrowFor(c.orderId)!.paymentLegs.map((l) => [l.legType, l.amount])).toEqual([['checkout', c.quote.amountPaidAtCheckout]]);

    // Control: the same door, the right franc.
    expect(c.spine.onProviderDoorPaymentEvent(confirmationPorte(c, du), `door-${c.orderId}`).applied).toBe(true);
    expect(c.spine.doorLegState).toBe('paid');
  });
});

describe('no confirmed order without a funded checkout leg', () => {
  it('an order back at « paid » on its door payment after its checkout leg was refunded cannot be confirmed', () => {
    const c = commandePorte('pf2');
    // The parcel refused on the seller's fault before the door was paid: the checkout leg goes back.
    const plan = c.spine.decideRefund(JUSTIFIE);
    if (!plan.ok) throw new Error(`plan refused: ${plan.reason}`);
    const provider = new MockPaymentProvider();
    const attendus = plan.lignes.map((l, i) => {
      const refundKey = `rf-${c.orderId}-${i}`;
      expect(provider.initiateRefund({ orderId: c.orderId, refundKey, collectRef: l.collectRef, amount: l.amount, correlationId: c.correlationId, requestedAtIso: T, legType: l.legType }).outcome).toBe('accepted');
      return { ...l, refundKey };
    });
    const [rembourse] = provider.webhookDeliveryPlan().filter((d) => d.event.name === 'payment.refund_confirmed.v1').map((d) => d.event);
    expect(c.spine.onProviderRefundEvent(rembourse!, attendus).applied).toBe(true);
    expect(c.spine.journey.state).toBe('refunded');

    // The door payment that was in flight lands: the order is `paid` again, its checkout leg still refunded.
    expect(c.spine.onProviderDoorPaymentEvent(confirmationPorte(c, c.quote.amountDueAtDelivery), `door-${c.orderId}`).applied).toBe(true);
    expect(c.spine.journey.state).toBe('paid');
    expect(c.spine.ledger.escrowFor(c.orderId)!.paymentLegs.find((l) => l.legType === 'checkout')?.status).toBe('refunded');

    expect(c.spine.confirmOrder({ command_id: 'cf-again-pf2', actor: 't', serverTime: T })).toEqual({ applied: false, reason: 'no_funded_checkout_leg' });
    expect(c.spine.journey.state).toBe('paid');
  });
});
