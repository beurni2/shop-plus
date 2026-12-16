import { canonicalJsonStringify, type Quote } from '@platform/contracts';
import {
  MockPaymentProvider,
  PAY_AT_DOOR_POLICY_DEFAULTS,
  WORKED_BASELINE_INPUT,
  issueQuote,
  reservationReconciliationAlert,
} from '@shop-plus/commerce-core';
import { describe, expect, it, vi } from 'vitest';
import {
  acceptChargeForLeg,
  applyOrderInput,
  chargeFaultInput,
  checkoutLegOf,
  composeOrderConfirmedEvent,
  outboxBackoffMs,
  prochainReveil,
  decideCreateOrder,
  decideDoorCharge,
  orderIdForQuote,
  rebuildOrderSpine,
  requiredLegsFor,
  toBuyerOrderView,
  type OrderInput,
  type OrderOrigin,
  type ReservationReceipt,
} from '../src/order-core.js';
import { readSandboxBehavior, sandboxPaymentProvider } from '../src/payment-port.js';
import { OrderDO } from '../worker/order-do';

/**
 * SP3.3a — THE ORDER DECISION CORE, BY VALUE.
 *
 * Everything here is proven against the exact functions the Durable Object
 * calls, with a clock injected — so the two behaviours a real workerd test
 * cannot reach (a quote past its 15-minute expiry, a hold past its 2-minute TTL)
 * are proven here rather than left unproven, exactly as SP3.2a does for the
 * reservation. The DURABILITY claims are the e2e's, on real workerd.
 */

const T = '2026-07-30T08:00:00.000Z';
const FLAGS = { version: 'sp33a-test', flags: {}, kills: [], killedCategories: [] } as const;

/** The §5.4 worked baseline: B 10 000 · C 1 000 · M 1 500 · D 1 000. */
function fullPrepayQuote(id = 'quote-sp33a-1', at = T): { quote: Quote; bytes: string } {
  const issued = issueQuote(
    { flags: FLAGS, now: () => new Date(at), newId: () => id },
    {
      listingRef: 'lst-1',
      offerRef: 'ofr-1',
      attributionResellerId: 'rs-1',
      paymentMode: 'FULL_PREPAY',
      ...WORKED_BASELINE_INPUT,
    },
  );
  if (!issued.ok) throw new Error(`setup: quote refused ${JSON.stringify(issued)}`);
  return { quote: issued.quote, bytes: issued.canonicalBytes };
}

/** Option B needs a policy that names a zone — the shipped default names none. */
function doorQuote(id = 'quote-sp33a-b'): { quote: Quote; bytes: string } {
  const issued = issueQuote(
    { flags: FLAGS, now: () => new Date(T), newId: () => id },
    {
      listingRef: 'lst-1',
      offerRef: 'ofr-1',
      attributionResellerId: 'rs-1',
      // The spread carries `paymentMode: FULL_PREPAY`, so the mode is stated
      // AFTER it — the door mode is the point of this fixture.
      ...WORKED_BASELINE_INPUT,
      paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR',
      nowIso: T,
      payAtDoor: {
        eligibility: {
          buyerRef: 'b-1',
          state: 'allowed',
          buyerRefusalCount: 0,
          buyerRiskState: 'normal',
          requiredDeposit: 0,
        },
        sellerTier: 'verified',
        category: 'fashion_bags_fabrics',
        zoneTo: 'ouaga-centre',
        policy: {
          ...PAY_AT_DOOR_POLICY_DEFAULTS,
          version: `${PAY_AT_DOOR_POLICY_DEFAULTS.version}+sp33a-test-zone`,
          networkReliableZones: ['ouaga-centre'],
        },
      },
    },
  );
  if (!issued.ok) throw new Error(`setup: door quote refused ${JSON.stringify(issued)}`);
  return { quote: issued.quote, bytes: issued.canonicalBytes };
}

/** An ALL-DISTINCT quote: B 22 000 · C 1 500 · M 3 000 · D 1 000, so that every
 *  derived amount is a different number and a leak of any one is detectable. */
function distinctQuote(): { quote: Quote; bytes: string } {
  const issued = issueQuote(
    { flags: FLAGS, now: () => new Date(T), newId: () => 'quote-distinct' },
    {
      listingRef: 'lst-d',
      offerRef: 'ofr-d',
      attributionResellerId: 'rs-distinct',
      paymentMode: 'FULL_PREPAY',
      sellerBasePrice: 22_000,
      sellerFundedCommission: 1_500,
      resellerMarkup: 3_000,
      deliveryFee: 1_000,
    },
  );
  if (!issued.ok) throw new Error('setup: distinct quote refused');
  return { quote: issued.quote, bytes: issued.canonicalBytes };
}

function receiptFor(quoteId: string, holderRef = 'holder-1', expiresAt = '2026-07-30T08:02:00.000Z'): ReservationReceipt {
  return { quoteId, reservationId: 'res-sp33a-1', holderRef, expiresAt };
}

function originFor(orderId: string): OrderOrigin {
  return {
    orderId,
    quoteId: orderId.replace(/^ord-/u, ''),
    correlationId: `corr-${orderId}`,
    issueCommandId: 'ord-issue-c1',
    actor: 'storefront-service:checkout',
    createdAt: T,
    supplierRef: '',
  };
}

/* ═════════════════ the legs come from the MODE, never the caller ═══════════ */

describe('requiredLegsFor — §5.5 per mode, read off the quote bytes', () => {
  it('FULL_PREPAY derives ONE checkout leg of buyerTotal, due now', () => {
    const { quote } = fullPrepayQuote();
    const derived = requiredLegsFor(quote);
    expect(derived.ok).toBe(true);
    if (!derived.ok) return;
    expect(derived.legs).toEqual([{ legType: 'checkout', amount: 12_500, due: 'now' }]);
    expect(derived.legs[0]!.amount).toBe(quote.buyerTotal);
    // and the amount the provider is asked for IS that leg — never a caller's
    expect(checkoutLegOf(derived.legs)!.amount).toBe(quote.amountPaidAtCheckout);
  });

  it('Option B derives a checkout leg of D and a door leg of productSubtotal, DUE at delivery', () => {
    const { quote } = doorQuote();
    const derived = requiredLegsFor(quote);
    expect(derived.ok).toBe(true);
    if (!derived.ok) return;
    expect(derived.legs).toEqual([
      { legType: 'checkout', amount: 1_000, due: 'now' },
      { legType: 'door', amount: 11_500, due: 'at_delivery' },
    ]);
    expect(derived.legs[0]!.amount).toBe(quote.deliveryFee);
    expect(derived.legs[1]!.amount).toBe(quote.productSubtotal);
    // §5.5 to the franc, on the wire the order will be charged against
    expect(derived.legs[0]!.amount).toBe(quote.amountPaidAtCheckout);
    expect(derived.legs[1]!.amount).toBe(quote.amountDueAtDelivery);
  });

  it('A SPLIT-SHIFTED QUOTE IS REFUSED — the coherent lie the funded-legs gate exists for', () => {
    const { quote } = fullPrepayQuote();
    // paid + due still sums to buyerTotal, so the pinned reconciliation checker
    // is satisfied — but the SPLIT no longer matches the mode. This is exactly
    // `gates/fixtures/negative/order-journey.option-b.split-lie.json`'s shape.
    const shifted: Quote = { ...quote, amountPaidAtCheckout: 11_500, amountDueAtDelivery: 1_000 };
    expect(requiredLegsFor(shifted)).toEqual({ ok: false, reason: 'quote_split_incoherent' });

    const { quote: door } = doorQuote();
    const doorShifted: Quote = { ...door, amountPaidAtCheckout: door.buyerTotal, amountDueAtDelivery: 0 };
    expect(requiredLegsFor(doorShifted)).toEqual({ ok: false, reason: 'quote_split_incoherent' });
  });
});

/* ═══════════════ the reservation is PROVEN, never assumed ═════════════════ */

describe('decideCreateOrder — the hold must be the caller\'s own', () => {
  const now = new Date('2026-07-30T08:01:00.000Z');

  it('a quote held by THIS holder, unexpired, creates the order', () => {
    const { quote, bytes } = fullPrepayQuote();
    const decision = decideCreateOrder({
      quoteBytes: bytes,
      quoteId: quote.id,
      holderMatches: true,
      receipt: receiptFor(quote.id),
      now,
    });
    expect(decision.ok).toBe(true);
    if (!decision.ok) return;
    expect(decision.reservationId).toBe('res-sp33a-1');
    expect(decision.quote.id).toBe(quote.id);
  });

  it('NO RESERVATION AT ALL is refused by name — an order is never created on a free quote', () => {
    const { quote, bytes } = fullPrepayQuote();
    expect(
      decideCreateOrder({ quoteBytes: bytes, quoteId: quote.id, holderMatches: false, receipt: undefined, now }),
    ).toEqual({ ok: false, reason: 'quote_not_reserved' });
  });

  it('A RECEIPT FOR ANOTHER QUOTE proves nothing about this one', () => {
    const { quote, bytes } = fullPrepayQuote();
    expect(
      decideCreateOrder({
        quoteBytes: bytes,
        quoteId: quote.id,
        holderMatches: true,
        receipt: receiptFor('quote-someone-else'),
        now,
      }),
    ).toEqual({ ok: false, reason: 'quote_not_reserved' });
  });

  it('ANOTHER HOLDER IS REFUSED BY NAME — the SP3.2a flag, closed', () => {
    // The flag: anyone who learns a quote id can take its 2-minute hold. The
    // order path cannot give the hold back, but it can refuse to let a caller
    // who does NOT hold it order on top of one who does.
    const { quote, bytes } = fullPrepayQuote();
    expect(
      decideCreateOrder({
        quoteBytes: bytes,
        quoteId: quote.id,
        holderMatches: false,
        receipt: receiptFor(quote.id, 'holder-1'),
        now,
      }),
    ).toEqual({ ok: false, reason: 'reservation_held_by_another' });
  });

  it('AN EXPIRED HOLD is refused — proven by value, since no test can wait out a TTL', () => {
    const { quote, bytes } = fullPrepayQuote();
    expect(
      decideCreateOrder({
        quoteBytes: bytes,
        quoteId: quote.id,
        holderMatches: true,
        receipt: receiptFor(quote.id, 'holder-1', '2026-07-30T08:00:30.000Z'),
        now, // 08:01:00 — thirty seconds past the hold
      }),
    ).toEqual({ ok: false, reason: 'reservation_expired' });
  });

  it('AN EXPIRED QUOTE is refused — a revived price is a price nobody agreed to', () => {
    const { quote, bytes } = fullPrepayQuote();
    expect(
      decideCreateOrder({
        quoteBytes: bytes,
        quoteId: quote.id,
        holderMatches: true,
        receipt: receiptFor(quote.id, 'holder-1', '2026-07-30T09:00:00.000Z'),
        now: new Date('2026-07-30T08:16:00.000Z'), // one minute past the 15-min TTL
      }),
    ).toEqual({ ok: false, reason: 'quote_expired' });
  });

  it('absent, mismatched and unreadable bytes are three named refusals, never a crash', () => {
    const { quote, bytes } = fullPrepayQuote();
    const receipt = receiptFor(quote.id);
    expect(
      decideCreateOrder({ quoteBytes: undefined, quoteId: quote.id, holderMatches: true, receipt, now }),
    ).toEqual({ ok: false, reason: 'quote_unknown' });
    expect(
      decideCreateOrder({ quoteBytes: bytes, quoteId: 'quote-another', holderMatches: true, receipt, now }),
    ).toEqual({ ok: false, reason: 'quote_unknown' });
    expect(
      decideCreateOrder({ quoteBytes: '{not json', quoteId: quote.id, holderMatches: true, receipt, now }),
    ).toEqual({ ok: false, reason: 'stored_quote_unreadable' });
    // BYTES THAT PARSE TO A VALID QUOTE BUT ARE NOT ITS CANONICAL FORM. The
    // vault's store keeps the BYTES and re-checks that they ARE the quote, so a
    // record whose serialization has drifted — by so much as a trailing byte —
    // is refused rather than parsed-and-trusted. Byte-stability is the property
    // the whole immutable-quote design rests on.
    const drifted = `${canonicalJsonStringify(quote)}\n`;
    expect(
      decideCreateOrder({ quoteBytes: drifted, quoteId: quote.id, holderMatches: true, receipt, now }),
    ).toEqual({ ok: false, reason: 'stored_quote_unreadable' });
    // …and a quote whose SPLIT has drifted from its mode is a different, equally
    // named refusal — never a charge.
    const shifted = canonicalJsonStringify({ ...quote, amountPaidAtCheckout: 1, amountDueAtDelivery: 12_499 });
    expect(
      decideCreateOrder({ quoteBytes: shifted, quoteId: quote.id, holderMatches: true, receipt, now }),
    ).toEqual({ ok: false, reason: 'quote_split_incoherent' });
  });

  it('the order id is a pure function of the quote id — one quote can never grow two orders', () => {
    expect(orderIdForQuote('quote-abc')).toBe('ord-quote-abc');
    expect(orderIdForQuote('quote-abc')).toBe(orderIdForQuote('quote-abc'));
  });
});

/* ══════════════════════ the buyer wire (the boundary) ═════════════════════ */

describe('toBuyerOrderView — five fields, and not one franc of economics', () => {
  it('the keys ARE the allowlist and no banned name or value appears in the bytes', () => {
    const { quote } = distinctQuote();
    const view = toBuyerOrderView({
      orderId: 'ord-quote-distinct',
      state: 'payment_pending',
      quote,
      doorLeg: 'due',
    });
    /**
     * FOUR BECAME FIVE, DELIBERATELY, AND THIS TEST IS WHERE THAT IS DECIDED.
     *
     * `doorLeg` was added by SP4.2a because §6.3 turns on it: « the buyer enters
     * the drop code last, AFTER any door payment is provider-confirmed. » The
     * allowlist had to be EDITED to let it in, which is the whole point of
     * writing the view field by field — a projection that grew a field by
     * accident would have failed right here.
     *
     * IT IS A STATE, NEVER AN AMOUNT, so the economics scan below is unchanged
     * and still passes over it.
     */
    expect(Object.keys(view).sort()).toEqual(
      ['amountDueAtDelivery', 'amountPaidAtCheckout', 'doorLeg', 'orderId', 'state'].sort(),
    );
    const bytes = JSON.stringify(view);
    for (const banned of [
      'sellerBasePrice',
      'sellerFundedCommission',
      'sellerNet',
      'sellerPlatformFee',
      'resellerGrossEarnings',
      'resellerPlatformFee',
      'resellerNet',
      'resellerMarkup',
      'platformProductFeeRevenue',
      'paymentProcessingFeeEstimate',
      'attributionResellerId',
      'productSubtotal',
      'deliveryFee',
      'buyerTotal',
      'collectRef',
      'paymentAttemptId',
      'payment_attempt_id',
      'holderRef',
      'reservationId',
      'provider',
    ]) {
      expect(bytes.includes(banned), banned).toBe(false);
    }
    // EVERY DERIVED AMOUNT IS DISTINCT in this fixture, so a leaked VALUE is
    // detectable on its own. FRAIS-ZERO (founder 2026-08-25): at rate 0 the
    // derived set is B 22 000 · C 1 500 · M 3 000 · subtotal 25 000 ·
    // sellerNet 20 500 · resellerGross == resellerNet 4 500; the fees and the
    // platform revenue are 0, which cannot be scanned for (the view carries a
    // legitimate 0). A future non-zero rate re-derives this list.
    for (const value of ['22000', '1500', '3000', '25000', '20500', '4500']) {
      expect(bytes.includes(value), value).toBe(false);
    }
    // …and what the buyer IS owed is present and correct to the franc (SP-I13).
    expect(view.amountPaidAtCheckout).toBe(26_000);
    expect(view.amountDueAtDelivery).toBe(0);
  });

  it('an Option-B order shows what is paid now and what is due at delivery, separately', () => {
    const { quote } = doorQuote();
    const view = toBuyerOrderView({ orderId: 'ord-x', state: 'confirmed', quote });
    expect(view.amountPaidAtCheckout).toBe(1_000); // D
    expect(view.amountDueAtDelivery).toBe(11_500); // productSubtotal
    expect(view.amountPaidAtCheckout + view.amountDueAtDelivery).toBe(quote.buyerTotal);
  });
});

/* ════════════ the durable journal replays the vault's own decisions ═══════ */

describe('the input journal — the same log replays to the same state, on any process', () => {
  const orderId = 'ord-quote-sp33a-1';
  const origin = originFor(orderId);

  function toPaymentPending(): OrderInput[] {
    return [
      {
        kind: 'advance',
        to: 'reserved',
        command_id: 'ord-reserved-c1',
        actor: origin.actor,
        serverTime: T,
        chainAdditions: { reservation_id: 'res-sp33a-1' },
      },
      {
        kind: 'advance',
        to: 'payment_pending',
        command_id: 'ord-payinit-c1',
        actor: origin.actor,
        serverTime: T,
        chainAdditions: { order_id: orderId, payment_attempt_id: 'att-1' },
      },
    ];
  }

  function webhookFor(quote: Quote, attemptId: string, amount = quote.amountPaidAtCheckout): unknown {
    // THE CERTIFIED MOCK builds the bytes — not a hand-written event.
    const provider = new MockPaymentProvider({});
    provider.initiateCharge({
      orderId,
      paymentAttemptId: attemptId,
      amount,
      correlationId: origin.correlationId,
      requestedAtIso: T,
    });
    return provider.webhookDeliveryPlan()[0]!.event;
  }

  it('replaying the log twice yields the identical state, chain and escrow', () => {
    const { quote } = fullPrepayQuote();
    const log = toPaymentPending();
    const a = rebuildOrderSpine(quote, origin, log);
    const b = rebuildOrderSpine(quote, origin, log);
    expect(a.journey.state).toBe('payment_pending');
    expect(b.journey.state).toBe(a.journey.state);
    expect(b.journey.chain).toEqual(a.journey.chain);
    expect(b.journey.aggregateVersion).toBe(a.journey.aggregateVersion);
  });

  it('A CONFIRM BEFORE ANY FUNDED LEG IS REFUSED by the vault — SP-I13, at runtime', () => {
    const { quote } = fullPrepayQuote();
    const spine = rebuildOrderSpine(quote, origin, toPaymentPending());
    expect(applyOrderInput(spine, { kind: 'confirm', command_id: 'c', actor: 'a', serverTime: T })).toEqual({
      applied: false,
      reason: 'out_of_order', // not even `paid` yet — the money never moved
    });
  });

  it('AN AMOUNT THAT DOES NOT MATCH THE LEG IS REFUSED, and the order stays unpaid', () => {
    const { quote } = fullPrepayQuote();
    const spine = rebuildOrderSpine(quote, origin, toPaymentPending());
    const short = webhookFor(quote, 'att-1', quote.amountPaidAtCheckout - 1);
    // RAPPROCHEMENT-1: the money contradiction now carries its §6 alert.
    expect(applyOrderInput(spine, { kind: 'provider', event: short })).toMatchObject({
      applied: false,
      reason: 'amount_mismatch',
    });
    expect(spine.journey.state).toBe('payment_pending');
    expect(spine.ledger.escrowFor(orderId)).toBeUndefined();
  });

  it('the provider event pays, the confirm lands on a FUNDED leg, and a duplicate is absorbed', () => {
    const { quote } = fullPrepayQuote();
    const event = webhookFor(quote, 'att-1');
    const log = toPaymentPending();
    const spine = rebuildOrderSpine(quote, origin, log);
    expect(applyOrderInput(spine, { kind: 'provider', event })).toEqual({ applied: true, duplicate: false });
    expect(spine.journey.state).toBe('paid');
    const confirm: OrderInput = { kind: 'confirm', command_id: 'ord-confirm-1', actor: 'a', serverTime: T };
    expect(applyOrderInput(spine, confirm)).toEqual({ applied: true, duplicate: false });
    expect(spine.journey.state).toBe('confirmed');
    const escrow = spine.ledger.escrowFor(orderId)!;
    expect(escrow.paymentLegs).toHaveLength(1);
    expect(escrow.paymentLegs[0]!.amount).toBe(quote.amountPaidAtCheckout);

    // THE REDELIVERY: the same webhook again, on the REBUILT spine (the shape a
    // restart produces), is absorbed — not a second leg, not a second payment.
    const rebuilt = rebuildOrderSpine(quote, origin, [...log, { kind: 'provider', event }, confirm]);
    expect(rebuilt.journey.state).toBe('confirmed');
    expect(applyOrderInput(rebuilt, { kind: 'provider', event })).toEqual({ applied: true, duplicate: true });
    expect(rebuilt.ledger.escrowFor(orderId)!.paymentLegs).toHaveLength(1);
  });

  it('A RETRY AFTER FAILURE DEMANDS A NEW ATTEMPT ID — the vault refuses a reused one', () => {
    const { quote } = fullPrepayQuote();
    const log: OrderInput[] = [
      ...toPaymentPending(),
      { kind: 'fail', command_id: 'ord-fail-c1', actor: 'a', serverTime: T, reason: 'charge_timeout' },
    ];
    const spine = rebuildOrderSpine(quote, origin, log);
    expect(spine.journey.state).toBe('payment_failed');
    expect(
      applyOrderInput(spine, {
        kind: 'retry',
        command_id: 'ord-retry-c2',
        actor: 'a',
        serverTime: T,
        newPaymentAttemptId: 'att-1', // the SAME attempt — a second charge on one key
      }),
    ).toEqual({ applied: false, reason: 'retry_requires_new_attempt_id' });

    const fresh = rebuildOrderSpine(quote, origin, log);
    expect(
      applyOrderInput(fresh, {
        kind: 'retry',
        command_id: 'ord-retry-c2',
        actor: 'a',
        serverTime: T,
        newPaymentAttemptId: 'att-2',
      }),
    ).toEqual({ applied: true, duplicate: false });
    expect(fresh.journey.state).toBe('payment_pending');
    expect(fresh.journey.chain.payment_attempt_id).toBe('att-2');
    expect(fresh.journey.priorPaymentAttemptIds).toEqual(['att-1']);
  });
});

/* ══════════ the charge and the record cannot disagree, ever ═══════════════ */

describe('acceptChargeForLeg — a divergence between the echo and the leg is a REFUSAL', () => {
  const leg = { legType: 'checkout', amount: 12_500, due: 'now' } as const;

  it('the echoed amount IS the recorded amount — the record depends on the port, not the leg', () => {
    const accepted = acceptChargeForLeg(leg, 12_500);
    expect(accepted).toEqual({ ok: true, amount: 12_500 });
    // The returned value is the ECHO. That is the ONLY number the caller may
    // write down, and it is why re-reading the leg at the record site cannot
    // reintroduce the two-edit defect: the two are proven equal first.
    if (!accepted.ok) return;
    expect(accepted.amount).toBe(12_500);
  });

  it('ONE FRANC of disagreement refuses, in either direction, and so does every other', () => {
    for (const echoed of [12_499, 12_501, 11_500, 0, 25_000, -12_500]) {
      expect(acceptChargeForLeg(leg, echoed), `echoed ${echoed}`).toEqual({
        ok: false,
        reason: 'provider_amount_divergence',
      });
    }
  });

  it('the Option-B checkout leg is measured against D, not against the buyer total', () => {
    const door = { legType: 'checkout', amount: 1_000, due: 'now' } as const;
    expect(acceptChargeForLeg(door, 1_000)).toEqual({ ok: true, amount: 1_000 });
    // 12 500 is the buyer's TOTAL — a plausible-looking wrong number, refused.
    expect(acceptChargeForLeg(door, 12_500)).toEqual({ ok: false, reason: 'provider_amount_divergence' });
  });
});

/* ══════ a defence that refuses must still leave the buyer a way out ═══════ */

describe('chargeFaultInput — both defence faults END the attempt, they do not strand it', () => {
  const orderId = 'ord-quote-fault';
  const origin: OrderOrigin = {
    orderId,
    quoteId: 'quote-fault',
    correlationId: `corr-${orderId}`,
    issueCommandId: 'ord-issue-c1',
    actor: 'storefront-service:checkout',
    createdAt: T,
    supplierRef: '',
  };
  const toPaymentPending: OrderInput[] = [
    {
      kind: 'advance',
      to: 'reserved',
      command_id: 'ord-reserved-c1',
      actor: origin.actor,
      serverTime: T,
      chainAdditions: { reservation_id: 'res-fault-1' },
    },
    {
      kind: 'advance',
      to: 'payment_pending',
      command_id: 'ord-payinit-c1',
      actor: origin.actor,
      serverTime: T,
      chainAdditions: { order_id: orderId, payment_attempt_id: 'att-1' },
    },
  ];

  /** The hold the buyer still has while her order sits in whatever state. */
  const heldReservation = {
    status: 'reserved',
    quoteId: 'quote-fault',
    reservationId: 'res-fault-1',
    holderRef: 'holder-1',
    reserveCommandId: 'cmd-reserve-1',
    expiresAt: '2026-07-30T08:02:00.000Z',
  } as const;

  it('A STRANDED ORDER HAS NO EXIT — the shape both faults used to leave behind', () => {
    // This is the defect, stated as a property rather than as history: an order
    // left at payment_pending cannot be retried, because the vault's retry edge
    // starts at payment_failed. Nothing the buyer sends can move it.
    const { quote } = fullPrepayQuote();
    const stranded = rebuildOrderSpine(quote, origin, toPaymentPending);
    expect(stranded.journey.state).toBe('payment_pending');
    expect(
      applyOrderInput(stranded, {
        kind: 'retry',
        command_id: 'ord-retry-c2',
        actor: origin.actor,
        serverTime: T,
        newPaymentAttemptId: 'att-2',
      }),
    ).toEqual({ applied: false, reason: 'out_of_order' });
    // …and the E2 safety net cannot fire either: it keys on payment FAILURE.
    expect(reservationReconciliationAlert(stranded, heldReservation, { serverTime: T })).toBeNull();
  });

  for (const fault of ['leg_key_not_durable', 'provider_amount_divergence'] as const) {
    it(`${fault}: the attempt ENDS at payment_failed, and the buyer's retry is legal again`, () => {
      const { quote } = fullPrepayQuote();
      const ended = chargeFaultInput({ fault, attemptId: 'att-1', actor: origin.actor, serverTime: T });
      // The canon reason is the documented safest default; the FAULT is named in
      // the command id, because no canon value describes what happened. ⏳ A
      // fourth `PaymentFailureReason` is a vault + contracts change (founder).
      expect(ended.kind).toBe('fail');
      if (ended.kind !== 'fail') return;
      expect(ended.reason).toBe('charge_rejected');
      expect(ended.command_id).toContain(fault);
      expect(ended.command_id).toContain('att-1');

      const log = [...toPaymentPending, ended];
      const spine = rebuildOrderSpine(quote, origin, log);
      // THE STATE THE BUYER'S EXIT NEEDS — not payment_pending.
      expect(spine.journey.state).toBe('payment_failed');
      expect(spine.journey.state).not.toBe('payment_pending');

      // THE EXIT ITSELF: a retry is legal, and it demands a NEW audit attempt id
      // exactly as every other retry does.
      expect(
        applyOrderInput(spine, {
          kind: 'retry',
          command_id: 'ord-retry-c2',
          actor: origin.actor,
          serverTime: T,
          newPaymentAttemptId: 'att-2',
        }),
      ).toEqual({ applied: true, duplicate: false });
      expect(spine.journey.state).toBe('payment_pending');
      expect(spine.journey.priorPaymentAttemptIds).toEqual(['att-1']);

      // THE RESERVATION-RELEASE PATH IS REACHED: the E2 rule keys on payment
      // failure, so a hold still standing after this fault now yields the
      // reconciliation alert it could never yield while the order was stranded.
      const failed = rebuildOrderSpine(quote, origin, log);
      const alert = reservationReconciliationAlert(failed, heldReservation, { serverTime: T });
      expect(alert).not.toBeNull();
      expect(alert!.name).toBe('reconciliation.alert.v1');
      expect((alert!.payload as Record<string, unknown>)['alert']).toBe(
        'reservation_held_after_payment_failure',
      );
    });
  }

  /**
   * ═══ THE FAULT ID IS THE ATTEMPT'S, AND HERE IS WHY THAT MATTERS ═══
   *
   * The spine dedupes on `command_id`. A buyer may send ONE command id twice:
   * the first fault ends attempt A, the same command id then retries into
   * attempt B, and a fault input keyed on the COMMAND id is silently absorbed as
   * a duplicate — leaving the order at `payment_pending` with no exit, which is
   * the exact defect this whole section exists to close, walking back in through
   * a different door. Found by re-running the probe against the fix, and pinned
   * here so it cannot return.
   */
  it('A SECOND ATTEMPT ENDS TOO — the fault id follows the attempt, not the command id', () => {
    const { quote } = fullPrepayQuote();
    const first = chargeFaultInput({
      fault: 'provider_amount_divergence',
      attemptId: 'att-1',
      actor: origin.actor,
      serverTime: T,
    });
    let log: OrderInput[] = [...toPaymentPending, first];
    let spine = rebuildOrderSpine(quote, origin, log);
    expect(spine.journey.state).toBe('payment_failed');

    // THE SAME buyer command id, a NEW attempt — the shape that used to dedupe.
    const retry: OrderInput = {
      kind: 'retry',
      command_id: 'ord-retry-cmd-order-1',
      actor: origin.actor,
      serverTime: T,
      newPaymentAttemptId: 'att-2',
    };
    log = [...log, retry];
    spine = rebuildOrderSpine(quote, origin, log);
    expect(spine.journey.state).toBe('payment_pending');

    const second = chargeFaultInput({
      fault: 'provider_amount_divergence',
      attemptId: 'att-2',
      actor: origin.actor,
      serverTime: T,
    });
    expect(second.command_id).not.toBe(first.command_id);
    expect(applyOrderInput(spine, second)).toEqual({ applied: true, duplicate: false });
    // THE SECOND ATTEMPT ENDS TOO — the order is retryable again, not stranded.
    expect(spine.journey.state).toBe('payment_failed');
    expect(rebuildOrderSpine(quote, origin, [...log, second]).journey.state).toBe('payment_failed');
  });
});

/* ═════════════════════════════ the provider seam ══════════════════════════ */

describe('the provider seam — one verb, the certified mock, no aggregator', () => {
  it('an accepted charge answers a collect reference and NOTHING about payment', async () => {
    const provider = sandboxPaymentProvider({}, 0);
    const outcome = await provider.initiateCharge({
      orderId: 'ord-1',
      paymentAttemptId: 'att-1',
      amount: 12_500,
      correlationId: 'corr-1',
      requestedAtIso: T,
      legType: 'checkout',
    });
    expect(outcome.accepted).toBe(true);
    if (!outcome.accepted) return;
    expect(outcome.collectRef).toBe('collect-att-1');
  });

  it('the timeout budget is measured against the attempts ALREADY initiated, so a restart cannot re-arm it', async () => {
    const behavior = { timeoutFirstNInitiates: 1 };
    const first = await sandboxPaymentProvider(behavior, 0).initiateCharge({
      orderId: 'ord-1',
      paymentAttemptId: 'att-1',
      amount: 12_500,
      correlationId: 'corr-1',
      requestedAtIso: T,
      legType: 'checkout',
    });
    // The outcome ECHOES the amount the port was called with — the record and
    // the charge read one value, so they cannot diverge.
    expect(first).toEqual({ accepted: false, reason: 'timeout', chargedAmount: 12_500 });
    // The SECOND charge on a fresh instance (what a Durable Object rebuild is)
    // must NOT time out again — otherwise « the first initiate times out »
    // silently becomes « every initiate times out » and no retry could ever pass.
    const second = await sandboxPaymentProvider(behavior, 1).initiateCharge({
      orderId: 'ord-1',
      paymentAttemptId: 'att-2',
      amount: 12_500,
      correlationId: 'corr-1',
      requestedAtIso: T,
      legType: 'checkout',
    });
    expect(second.accepted).toBe(true);
  });

  it('COLIS-2 — the status of a lost charge is the provider’s memory REPLAYED from the durable history, never a guess', async () => {
    const lost = { orderId: 'grp-1-porte-1', paymentAttemptId: 'pk-1', amount: 21_500, correlationId: 'corr-grp-1-porte-1', requestedAtIso: T, legType: 'door' as const };
    const ask = { orderId: 'grp-1-porte-1', paymentAttemptId: 'pk-1', legType: 'door' as const };
    // A fresh instance with the history: the timed-out charge took nothing.
    expect(await sandboxPaymentProvider({ timeoutFirstNInitiates: 1 }, 1, 0, [lost]).chargeStatus(ask)).toEqual({ status: 'not_collected' });
    // …or took the money, when the sandbox says its timeouts collect.
    expect(await sandboxPaymentProvider({ timeoutFirstNInitiates: 1, timeoutCollects: true }, 1, 0, [lost]).chargeStatus(ask)).toEqual({ status: 'collected', collectRef: 'collect-pk-1' });
    // Without the history the provider never saw it: it cannot say.
    expect(await sandboxPaymentProvider({ timeoutFirstNInitiates: 1 }, 1).chargeStatus(ask)).toEqual({ status: 'unknown' });
  });

  it('an unreadable behaviour config is the WELL-BEHAVED provider, never an unknown one', () => {
    expect(readSandboxBehavior(undefined)).toEqual({});
    expect(readSandboxBehavior('')).toEqual({});
    expect(readSandboxBehavior('{not json')).toEqual({});
    expect(readSandboxBehavior('[1,2]')).toEqual({});
    expect(readSandboxBehavior('{"timeoutFirstNInitiates":2}')).toEqual({ timeoutFirstNInitiates: 2 });
  });

  it('the seam names no aggregator and carries no credential', async () => {
    // A source-level claim would be a source-grep test; this is the BEHAVIOUR:
    // the only provider identity that exists anywhere on this path is the
    // sandbox one the frozen vault stamps on its own webhook.
    const provider = new MockPaymentProvider({});
    provider.initiateCharge({
      orderId: 'ord-1',
      paymentAttemptId: 'att-1',
      amount: 1,
      correlationId: 'c',
      requestedAtIso: T,
    });
    const event = provider.webhookDeliveryPlan()[0]!.event;
    expect((event.payload as Record<string, unknown>)['provider']).toBe('sandbox-provider');
  });

  /**
   * PAIEMENT-GARDE-1 — the sandbox learns a real provider's call time. Absent
   * (the deployed value) the port awaits no timer at all; set, every one of
   * its three verbs answers only once that many ms have passed.
   */
  const appels = (provider: ReturnType<typeof sandboxPaymentProvider>) => [
    provider.initiateCharge({ orderId: 'ord-1', paymentAttemptId: 'att-1', amount: 12_500, correlationId: 'corr-1', requestedAtIso: T, legType: 'checkout' }),
    provider.initiateRefund({ orderId: 'ord-1', refundKey: 'rf-1', collectRef: 'collect-att-1', amount: 12_500, correlationId: 'corr-1', requestedAtIso: T, legType: 'checkout' }),
    provider.chargeStatus({ orderId: 'ord-1', paymentAttemptId: 'att-1', legType: 'checkout' }),
  ];
  const REPONSES = [
    { accepted: true, collectRef: 'collect-att-1', chargedAmount: 12_500 },
    { accepted: true, refundRef: 'refund-rf-1' },
    { status: 'unknown' },
  ];

  it('PAIEMENT-GARDE-1 — no call time (the deployed value): every answer is handed back with no timer at all', async () => {
    vi.useFakeTimers();
    try {
      const reponses = appels(sandboxPaymentProvider(readSandboxBehavior('{"timeoutFirstNInitiates":0}'), 0));
      expect(vi.getTimerCount(), 'no timer was set').toBe(0);
      // The clock never moves: the answers come on their own.
      expect(await Promise.all(reponses)).toEqual(REPONSES);
    } finally {
      vi.useRealTimers();
    }
  });

  it('PAIEMENT-GARDE-1 — with a call time, each of the three verbs answers only once it has passed, and answers the same', async () => {
    vi.useFakeTimers();
    try {
      let recues = 0;
      const reponses = appels(sandboxPaymentProvider(readSandboxBehavior('{"callTimeMs":1500}'), 0)).map((r) =>
        (r as Promise<unknown>).then((v) => {
          recues += 1;
          return v;
        }),
      );
      await vi.advanceTimersByTimeAsync(1_499);
      expect(recues, 'nothing answered before the call time').toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(recues).toBe(3);
      expect(await Promise.all(reponses)).toEqual(REPONSES);
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ══════════ SP4.2a-bis — MAY WE COLLECT THE PRODUCT LEG, RIGHT NOW? ═══════ */

describe('decideDoorCharge — §5.5’s boundary, one condition at a time', () => {
  const HOLDER = 'holder-1';
  /** The state an Option-B order is in when the buyer is standing at her door:
   *  checkout leg funded (`confirmed`), product leg still owed (`due`). */
  // PIN EVOLVED (PORTE-ARRIVEE-1): « standing at her door » now includes
  // Séra's arrival fact — without it the product leg is not hers to pay yet.
  const AT_THE_DOOR = { orderState: 'confirmed', doorLegState: 'due', riderArrived: true } as const;

  function ask(over: Partial<Parameters<typeof decideDoorCharge>[0]> = {}) {
    const { quote } = doorQuote('quote-door-charge');
    return decideDoorCharge({
      quote,
      holderMatches: true,
      receipt: receiptFor('quote-door-charge', HOLDER),
      ...AT_THE_DOOR,
      ...over,
    });
  }

  it('AUTHORIZES the collection, and the leg it returns is the QUOTE’S OWN amountDueAtDelivery', () => {
    const { quote } = doorQuote('quote-door-charge');
    const decision = ask();
    expect(decision.ok).toBe(true);
    if (!decision.ok) return;
    // §5.5 Option B: amountDueAtDelivery == productSubtotal, to the franc, and
    // read off the immutable Quote rather than computed here.
    expect(decision.leg.legType).toBe('door');
    expect(decision.leg.amount).toBe(quote.amountDueAtDelivery);
    expect(decision.leg.due).toBe('at_delivery');
  });

  it('a FULL_PREPAY order owes nothing at a door — refused, not charged for zero', () => {
    const { quote } = distinctQuote();
    const decision = ask({ quote });
    expect(decision).toEqual({ ok: false, reason: 'door_leg_not_expected' });
  });

  it('a caller who did not take the hold cannot make her pay — and cannot pay for her', () => {
    expect(ask({ receipt: receiptFor('quote-door-charge', 'someone-else'), holderMatches: false })).toEqual({
      ok: false,
      reason: 'reservation_held_by_another',
    });
    expect(ask({ receipt: undefined })).toEqual({ ok: false, reason: 'quote_not_reserved' });
  });

  it('an order whose CHECKOUT leg is not funded cannot be asked for the product leg', () => {
    // Taking the larger amount first, on an order no provider has confirmed.
    for (const orderState of ['quote_issued', 'reserved', 'payment_pending', 'payment_failed', 'paid', 'cancelled']) {
      expect(ask({ orderState }), orderState).toEqual({ ok: false, reason: 'order_not_confirmed' });
    }
  });

  it('PORTE-ARRIVEE-1 — before Séra records the rider at her door, the product leg is refused by name; after, it is asked', () => {
    expect(ask({ riderArrived: false })).toEqual({ ok: false, reason: 'rider_not_arrived' });
    expect(ask({ riderArrived: true }).ok).toBe(true);
    // ASKED LAST: a paid door and an unconfirmed order keep their own sentence.
    expect(ask({ riderArrived: false, doorLegState: 'paid' })).toEqual({ ok: false, reason: 'door_leg_not_due' });
    expect(ask({ riderArrived: false, orderState: 'payment_pending' })).toEqual({ ok: false, reason: 'order_not_confirmed' });
  });

  it('a door leg already PAID is refused — the second defence against a second collection', () => {
    expect(ask({ doorLegState: 'paid' })).toEqual({ ok: false, reason: 'door_leg_not_due' });
    expect(ask({ doorLegState: 'none' })).toEqual({ ok: false, reason: 'door_leg_not_due' });
  });

  it('AN UNCONFIRMED ORDER IS NEVER TOLD « already paid » — the two need different sentences', () => {
    // Order matters: a caller on an unconfirmed order whose door leg reads
    // `none` must hear the fundamental refusal, not the one about paying twice.
    expect(ask({ orderState: 'payment_pending', doorLegState: 'none' })).toEqual({
      ok: false,
      reason: 'order_not_confirmed',
    });
  });

  it('unreadable stored bytes refuse rather than repair — no amount is guessed', () => {
    expect(ask({ quote: undefined })).toEqual({ ok: false, reason: 'stored_quote_unreadable' });
  });
});

/* ═══════ ORDER-PAID-WIRE-1b — composeOrderConfirmedEvent, the producer's parse ═══════ */

describe('composeOrderConfirmedEvent — canon-parsed before anything is stored or sent', () => {
  const { quote } = fullPrepayQuote('quote-opw-1');
  const CONFIRM = { command_id: 'ord-confirm-evt-1', serverTime: '2026-08-01T20:30:00.000Z' };
  const origin = (over: Partial<OrderOrigin> = {}): OrderOrigin => ({
    orderId: 'ord-quote-opw-1',
    quoteId: 'quote-opw-1',
    correlationId: 'corr-ord-quote-opw-1',
    issueCommandId: 'ord-issue-x',
    actor: 'storefront-service:order',
    createdAt: T,
    supplierRef: '',
    fulfillment: { productVersionId: 'pv-bazin-0001', zoneTo: 'Gounghin, Ouagadougou', offerVersion: 'ov-1' },
    ...over,
  });

  it('composes the approved seven-field payload, every value from a server record', () => {
    const c = composeOrderConfirmedEvent(origin(), quote, CONFIRM, 7);
    if (!c.ok) throw new Error(`expected ok, got ${c.reason}`);
    expect(c.event.name).toBe('order.confirmed.v1');
    expect(c.event.payload).toEqual({
      orderId: 'ord-quote-opw-1',
      productVersionId: 'pv-bazin-0001',
      offerVersion: 'ov-1',
      paymentMode: 'FULL_PREPAY',
      paidAt: CONFIRM.serverTime, // the CONFIRMED transition's instant — the canon pin
      zoneTo: 'Gounghin, Ouagadougou',
      sellerBasePrice: 10_000, // B verbatim, §5.4 baseline
    });
    expect(c.event.envelope.correlation_id).toBe('corr-ord-quote-opw-1');
    expect(c.event.envelope.command_id).toBe('ord-confirm-evt-1');
  });

  it('NO BANNED NAME IN THE SERIALIZED BYTES — the founder privacy rules, on the producer output', () => {
    const c = composeOrderConfirmedEvent(origin(), quote, CONFIRM, 7);
    if (!c.ok) throw new Error('expected ok');
    const bytes = JSON.stringify(c.event);
    for (const banned of [
      'supplierId', 'sellerId', 'buyerPhone', 'buyerName', 'buyerRef',
      // Assembled at runtime: the exposure gate rightly bans the buyer-secret
      // field name from every seller/reseller-side SOURCE file, and an absence
      // probe is no exception — the probe's target is the wire bytes, not this
      // file. Do not inline the literal; the gate would (correctly) fail.
      ['buyer', 'Drop', 'Code'].join(''),
      'buyerTotal', 'resellerCommission', 'resellerMarkup', 'deliveryFee', 'sellerNet',
      'resellerNet', 'holderRef',
    ]) {
      expect(bytes.includes(banned), `${banned} must not appear on the wire`).toBe(false);
    }
  });

  it('an order born WITHOUT the fulfillment facts is UNSENDABLE — an honest state, never a guess', () => {
    const { fulfillment: _dropped, ...bare } = origin();
    const c = composeOrderConfirmedEvent(bare as OrderOrigin, quote, CONFIRM, 7);
    expect(c).toEqual({ ok: false, reason: 'missing_fulfillment_fields' });
  });

  it('a value canon refuses is UNSENDABLE, not repaired — the strict parse is the gate', () => {
    const c = composeOrderConfirmedEvent(
      origin({ fulfillment: { productVersionId: '  untrimmed ', zoneTo: 'Ouaga', offerVersion: 'ov-1' } }),
      quote,
      CONFIRM,
      7,
    );
    expect(c).toEqual({ ok: false, reason: 'event_not_canonical' });
  });
});

describe('outboxBackoffMs — the retry schedule, by value', () => {
  it('doubles from one minute and CAPS at one hour, forever', () => {
    expect(outboxBackoffMs(1)).toBe(120_000);
    expect(outboxBackoffMs(2)).toBe(240_000);
    expect(outboxBackoffMs(5)).toBe(1_920_000);
    expect(outboxBackoffMs(6)).toBe(3_600_000); // the cap arrives
    expect(outboxBackoffMs(10)).toBe(3_600_000);
    expect(outboxBackoffMs(50)).toBe(3_600_000); // …and HOLDS: « retries hourly » is this line
    expect(outboxBackoffMs(1_000)).toBe(3_600_000); // no overflow past the exponent clamp
  });
});

/* ═══ a defence fault found after the provider was asked ═══════════════════ */

describe('a defence fault found after the provider was asked ends only the attempt the order still waits on', () => {
  // The object's own storage keys for its log and its two release rows.
  const LOG = 'order-input-log';
  const RELEASE = 'reservation-release-outbox';
  const HOLD_RELEASE = 'stock-hold-release-outbox';
  const { quote, bytes } = fullPrepayQuote('quote-faute-tard');
  const orderId = 'ord-quote-faute-tard';
  const origin = {
    ...originFor(orderId),
    quoteBytes: bytes,
    fulfillment: { productVersionId: 'pv-faute-1', zoneTo: 'Ouagadougou', offerVersion: 'ov-faute-1' },
  };
  const enAttente: OrderInput[] = [
    { kind: 'advance', to: 'reserved', command_id: 'ord-reserved-c1', actor: origin.actor, serverTime: T, chainAdditions: { reservation_id: 'res-faute-1' } },
    { kind: 'advance', to: 'payment_pending', command_id: 'ord-payinit-c1', actor: origin.actor, serverTime: T, chainAdditions: { order_id: orderId, payment_attempt_id: 'att-1' } },
  ];
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({ orderId, paymentAttemptId: 'att-1', amount: quote.amountPaidAtCheckout, correlationId: origin.correlationId, requestedAtIso: T });
  const confirme: OrderInput[] = [
    ...enAttente,
    { kind: 'provider', event: provider.webhookDeliveryPlan()[0]!.event },
    { kind: 'confirm', command_id: 'ord-confirm-1', actor: origin.actor, serverTime: T },
  ];
  const relance: OrderInput[] = [
    ...enAttente,
    { kind: 'fail', command_id: 'ord-fail-c1', actor: origin.actor, serverTime: T, reason: 'charge_timeout' },
    { kind: 'retry', command_id: 'ord-retry-c2', actor: origin.actor, serverTime: T, newPaymentAttemptId: 'att-2' },
  ];

  /** The object over an in-memory storage holding `log`: its own get, put and alarm calls, nothing else. */
  function objet(log: OrderInput[]) {
    const lignes = new Map<string, unknown>([[LOG, structuredClone(log)]]);
    let alarme: number | null = null;
    const storage = {
      get: async (k: string) => structuredClone(lignes.get(k)),
      put: async (k: string | Record<string, unknown>, v?: unknown) => {
        for (const [kk, vv] of Object.entries(typeof k === 'string' ? { [k]: v } : k)) lignes.set(kk, structuredClone(vv));
      },
      getAlarm: async () => alarme,
      setAlarm: async (t: number) => { alarme = t; },
    };
    const o = new OrderDO({ storage } as never, {} as never) as unknown as {
      endAttemptOnFault(q: Quote, stored: unknown, log: readonly OrderInput[], attemptId: string, fault: string, reservationId: string): Promise<Response>;
    };
    // `create()` reads the log before the provider is called: the fault path is handed THAT log.
    const fin = (lu: OrderInput[]) => o.endAttemptOnFault(quote, origin, lu, 'att-1', 'provider_amount_divergence', 'res-faute-1');
    return { fin, lignes, alarme: () => alarme };
  }

  it('the provider confirmed while it was asked: the fault answers its refusal and writes nothing, queues no release', async () => {
    expect(rebuildOrderSpine(quote, origin, confirme).journey.state).toBe('confirmed');
    const o = objet(confirme);
    const res = await o.fin(enAttente);
    expect({ status: res.status, body: await res.json(), lignes: [...o.lignes], alarme: o.alarme() }).toEqual({
      status: 422,
      body: { ok: false, reason: 'provider_amount_divergence' },
      lignes: [[LOG, confirme]],
      alarme: null,
    });
  });

  it('her next attempt has started meanwhile: the fault of the old one writes nothing, queues no release', async () => {
    expect(rebuildOrderSpine(quote, origin, relance).journey.chain.payment_attempt_id).toBe('att-2');
    const o = objet(relance);
    const res = await o.fin(enAttente);
    expect({ status: res.status, lignes: [...o.lignes], alarme: o.alarme() }).toEqual({ status: 422, lignes: [[LOG, relance]], alarme: null });
  });

  it('the order still waits on that attempt: it ends at payment_failed and both releases are queued under its hold', async () => {
    const o = objet(enAttente);
    const res = await o.fin(enAttente);
    const log = o.lignes.get(LOG) as OrderInput[];
    expect({
      status: res.status,
      state: rebuildOrderSpine(quote, origin, log).journey.state,
      ajoute: log.slice(enAttente.length).map((x) => x.kind),
      release: o.lignes.get(RELEASE),
      holdRelease: o.lignes.get(HOLD_RELEASE),
      arme: o.alarme() !== null,
    }).toEqual({
      status: 422,
      state: 'payment_failed',
      ajoute: ['fail'],
      release: expect.objectContaining({ status: 'pending', reason: 'payment_failed', reservationId: 'res-faute-1', quoteId: 'quote-faute-tard' }),
      holdRelease: expect.objectContaining({ status: 'pending', reason: 'payment_failed', reservationId: 'res-faute-1', productVersionId: 'pv-faute-1' }),
      arme: true,
    });
  });
});

/* ═══ REVEIL-2 — a wake asked for the alarm's own instant is asked again ═══ */

describe('REVEIL-2 — prochainReveil, by value', () => {
  const debut = 1_000_000;
  it('a wake at or before the run\'s start is lost: it is asked again just after it', () => {
    expect(prochainReveil(debut, debut, [])).toBe(debut + 1);
    expect(prochainReveil(debut, debut - 5, [])).toBe(debut + 1);
    expect(prochainReveil(debut, debut, [debut + 30 * 86_400_000])).toBe(debut + 1);
  });
  it('no wake is ever set at or before the run\'s start, whatever the run wants', () => {
    expect(prochainReveil(debut, null, [debut - 60_000])).toBe(debut + 1);
    expect(prochainReveil(debut, null, [debut])).toBe(debut + 1);
  });
  it('otherwise unchanged: the nearest want is set unless a nearer wake is already booked', () => {
    expect(prochainReveil(debut, null, [])).toBeUndefined();
    expect(prochainReveil(debut, null, [debut + 9_000, debut + 2_000])).toBe(debut + 2_000);
    expect(prochainReveil(debut, debut + 500, [debut + 2_000])).toBeUndefined();
    expect(prochainReveil(debut, debut + 5_000, [debut + 2_000])).toBe(debut + 2_000);
    expect(prochainReveil(debut, debut + 1, [])).toBeUndefined();
  });
});

describe('REVEIL-2 — an attempt that ends in the alarm queues its two releases AND a wake that fires', () => {
  const LOG = 'order-input-log';
  const RELEASE = 'reservation-release-outbox';
  const HOLD_RELEASE = 'stock-hold-release-outbox';
  const { bytes } = fullPrepayQuote('quote-reveil');
  const orderId = 'ord-quote-reveil';
  const origin = {
    ...originFor(orderId),
    quoteBytes: bytes,
    fulfillment: { productVersionId: 'pv-reveil-1', zoneTo: 'Ouagadougou', offerVersion: 'ov-reveil-1' },
  };
  const enAttente: OrderInput[] = [
    { kind: 'advance', to: 'reserved', command_id: 'ord-reserved-c1', actor: origin.actor, serverTime: T, chainAdditions: { reservation_id: 'res-reveil-1' } },
    { kind: 'advance', to: 'payment_pending', command_id: 'ord-payinit-c1', actor: origin.actor, serverTime: T, chainAdditions: { order_id: orderId, payment_attempt_id: 'att-1' } },
  ];

  /**
   * The runtime's alarm, as far as this test leans on it (seen on workerd under
   * Miniflare, the runtime the service runs on): inside alarm() the clock moves
   * only on I/O; a set lands at no earlier than that clock; and when the run
   * ends, a wake at the instant the running alarm fired for is the one that
   * just ran — it never fires again.
   */
  function objet(instant: number) {
    const lignes = new Map<string, unknown>([
      ['order-origin', structuredClone(origin)],
      [LOG, structuredClone(enAttente)],
      ['attempt-reservation', { attemptId: 'att-1', reservationId: 'res-reveil-1' }],
    ]);
    let alarme: number | null = null;
    const storage = {
      get: async (k: string) => structuredClone(lignes.get(k)),
      put: async (k: string | Record<string, unknown>, v?: unknown) => {
        for (const [kk, vv] of Object.entries(typeof k === 'string' ? { [k]: v } : k)) lignes.set(kk, structuredClone(vv));
      },
      delete: async (k: string | string[]) => {
        for (const kk of Array.isArray(k) ? k : [k]) lignes.delete(kk);
        return true;
      },
      getAlarm: async () => alarme,
      setAlarm: async (t: number) => { alarme = Math.max(t, Date.now()); },
    };
    const o = new OrderDO({ storage } as never, {} as never);
    return {
      lignes,
      /** One alarm run at `instant`, the runtime's clock held still for all of it; the wake that will fire after it. */
      async run(): Promise<number | null> {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(instant);
        try {
          await o.alarm();
        } finally {
          vi.useRealTimers();
        }
        return alarme !== null && alarme <= instant ? null : alarme;
      },
    };
  }

  it('past the usual time, with no tick of the clock in the run: ended, both releases queued, and the next wake comes after this run', async () => {
    const instant = Date.parse(T) + 60 * 60_000;
    const o = objet(instant);
    const suivant = await o.run();
    const log = o.lignes.get(LOG) as OrderInput[];
    expect({
      fin: log.slice(enAttente.length).map((x) => (x as { reason?: string }).reason),
      release: (o.lignes.get(RELEASE) as { status?: string } | undefined)?.status,
      holdRelease: (o.lignes.get(HOLD_RELEASE) as { status?: string; reservationId?: string } | undefined),
      reveilApres: suivant !== null && suivant > instant,
    }).toEqual({
      fin: ['webhook_never_arrived'],
      release: 'pending',
      holdRelease: expect.objectContaining({ status: 'pending', reservationId: 'res-reveil-1', attempts: 0 }),
      reveilApres: true,
    });
  });
});
