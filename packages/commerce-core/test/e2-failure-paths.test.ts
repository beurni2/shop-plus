import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DeadLetterQueue,
  MockPaymentProvider,
  OrderSpine,
  ProblemReportBook,
  WORKED_BASELINE_INPUT,
  decideReservation,
  issueQuote,
  reservationReconciliationAlert,
  type ReservationState,
} from '../src/index.js';

const T = '2026-07-10T12:00:00.000Z';
const LATER = (mins: number) => new Date(Date.parse(T) + mins * 60_000).toISOString();
// RESERVATION-REGLE-1: the digest is the caller's (the vault is runtime-neutral) — Node's here, Web Crypto's in the Worker.
const sha256Hex = (raw: string): string => createHash('sha256').update(raw, 'utf8').digest('hex');
const flags = { version: 'e2-test', flags: {}, kills: [], killedCategories: [] };

function freshSpine(seed: string): OrderSpine {
  const issued = issueQuote(
    { flags, now: () => new Date(T), newId: () => `quote-${seed}` },
    { listingRef: 'lst-1', offerRef: 'offer-1', attributionResellerId: 'rs-1', ...WORKED_BASELINE_INPUT },
  );
  if (!issued.ok) throw new Error('quote refused');
  return new OrderSpine({
    quote: issued.quote,
    supplierRef: 'sup-1',
    correlationId: `corr-${seed}`,
    issueCommandId: `issue-${seed}`,
    actor: 'commerce-core:e2',
    serverTime: T,
  });
}

function toPaymentPending(spine: OrderSpine, seed: string): void {
  spine.advance({ command_id: `rsv-${seed}`, actor: 'a', serverTime: T, to: 'reserved', chainAdditions: { reservation_id: `res-${seed}` } });
  spine.advance({ command_id: `pay-${seed}`, actor: 'a', serverTime: T, to: 'payment_pending', chainAdditions: { payment_attempt_id: `att-${seed}-1`, order_id: `order-${seed}` } });
}

describe('E2 scenario #1 — payment failure: the release is the rule, the alert is the net', () => {
  it('payment_pending → payment_failed (canonical enum member), reason recorded', () => {
    const spine = freshSpine('pf1');
    toPaymentPending(spine, 'pf1');
    const failed = spine.failPayment({ command_id: 'fail-1', actor: 'a', serverTime: LATER(1), reason: 'charge_timeout' });
    expect(failed.ok).toBe(true);
    expect(spine.journey.state).toBe('payment_failed');
    expect(spine.lastPaymentFailure).toEqual({ reason: 'charge_timeout', at: LATER(1) });
  });

  it('the reservation releases IMMEDIATELY on failure — no TTL wait, idempotent, stock-clean', () => {
    let res: ReservationState = { status: 'none' };
    const reserved = decideReservation(res, { kind: 'reserve', command_id: 'r1', quoteId: 'q1', holderRef: 'b1', nowIso: T, newReservationId: 'res-1' });
    if (!reserved.ok) throw new Error('reserve failed');
    res = reserved.state;
    // BEFORE the 2-minute TTL: release must not wait it out.
    const released = decideReservation(res, { kind: 'release', command_id: 'rel-1', quoteId: 'q1', nowIso: LATER(1), reason: 'payment_failed' });
    expect(released.ok && released.state.status === 'released').toBe(true);
    if (!released.ok) return;
    const replay = decideReservation(released.state, { kind: 'release', command_id: 'rel-1', quoteId: 'q1', nowIso: LATER(2), reason: 'payment_failed' });
    expect(replay.ok && 'idempotentReplay' in replay && replay.idempotentReplay).toBe(true);
    // a released slot is re-reservable — stock returned
    const again = decideReservation(released.state, { kind: 'reserve', command_id: 'r2', quoteId: 'q1', holderRef: 'b2', nowIso: LATER(2), newReservationId: 'res-2' });
    expect(again.ok).toBe(true);
  });

  it('a CONFIRMED reservation refuses release (un-confirming is the E3 saga)', () => {
    let res: ReservationState = { status: 'none' };
    const reserved = decideReservation(res, { kind: 'reserve', command_id: 'r1', quoteId: 'q1', holderRef: 'b1', nowIso: T, newReservationId: 'res-1' });
    if (!reserved.ok) throw new Error('reserve failed');
    const confirmed = decideReservation(reserved.state, { kind: 'confirm', command_id: 'c1', quoteId: 'q1', nowIso: T });
    if (!confirmed.ok) throw new Error('confirm failed');
    const release = decideReservation(confirmed.state, { kind: 'release', command_id: 'rel-1', quoteId: 'q1', nowIso: T, reason: 'cancelled' });
    expect(release.ok).toBe(false);
    if (!release.ok) expect(release.reason).toBe('already_confirmed');
  });

  it('SAFETY NET: a reservation still held after payment failure yields reconciliation.alert.v1', () => {
    const spine = freshSpine('pf2');
    toPaymentPending(spine, 'pf2');
    spine.failPayment({ command_id: 'fail-2', actor: 'a', serverTime: LATER(1), reason: 'charge_rejected' });
    const heldReservation: ReservationState = {
      status: 'reserved', quoteId: 'quote-pf2', reservationId: 'res-pf2', holderRef: 'b',
      reserveCommandId: 'r', expiresAt: LATER(2),
    };
    const alert = reservationReconciliationAlert(spine, heldReservation, { serverTime: LATER(3) });
    expect(alert).not.toBeNull();
    expect(alert!.name).toBe('reconciliation.alert.v1');
    expect(alert!.payload['alert']).toBe('reservation_held_after_payment_failure');
    // clean world → no alert
    const released: ReservationState = { status: 'released', quoteId: 'quote-pf2', priorReservationId: 'res-pf2' };
    expect(reservationReconciliationAlert(spine, released, { serverTime: LATER(3) })).toBeNull();
    // RESERVATION-REGLE-2: a hold under ANOTHER id is the buyer's fresh hold
    // after the release — healthy, not the held-after-failure class.
    const fresh: ReservationState = { ...heldReservation, reservationId: 'res-pf2-fresh' };
    expect(reservationReconciliationAlert(spine, fresh, { serverTime: LATER(3) })).toBeNull();
    expect(alert!.payload['reservation_id_held']).toBe('res-pf2');
    // …unless the caller names THAT hold as the failing attempt's own (a retry
    // authorized on the fresh hold, verifier MAJOR): then it IS the class.
    const retryHeld = reservationReconciliationAlert(spine, fresh, { serverTime: LATER(3), ownReservationId: 'res-pf2-fresh' });
    expect(retryHeld).not.toBeNull();
    expect(retryHeld!.payload['reservation_id_held']).toBe('res-pf2-fresh');
    // and the caller's word wins over the chain's birth hold in the other direction too
    expect(reservationReconciliationAlert(spine, heldReservation, { serverTime: LATER(3), ownReservationId: 'res-pf2-fresh' })).toBeNull();
  });

  it('RETRY needs a genuinely new attempt id; the prior id is audited, never silently replaced', () => {
    const spine = freshSpine('pf3');
    toPaymentPending(spine, 'pf3');
    spine.failPayment({ command_id: 'fail-3', actor: 'a', serverTime: LATER(1), reason: 'webhook_never_arrived' });
    const reusedId = spine.retryPayment({ command_id: 'retry-bad', actor: 'a', serverTime: LATER(2), newPaymentAttemptId: 'att-pf3-1' });
    expect(reusedId.ok).toBe(false);
    if (!reusedId.ok) expect(reusedId.reason).toBe('retry_requires_new_attempt_id');
    const retried = spine.retryPayment({ command_id: 'retry-1', actor: 'a', serverTime: LATER(2), newPaymentAttemptId: 'att-pf3-2' });
    expect(retried.ok).toBe(true);
    expect(spine.journey.state).toBe('payment_pending');
    expect(spine.journey.chain.payment_attempt_id).toBe('att-pf3-2');
    expect(spine.journey.priorPaymentAttemptIds).toEqual(['att-pf3-1']);
    if (retried.ok) expect(retried.event.payload['previous_payment_attempt_id']).toBe('att-pf3-1');
  });
});

describe('E2 cancellation — pre-payment allowed; post-payment refuses closed (refund is E3)', () => {
  it('cancels cleanly from reserved (pre-payment) and from payment_failed (abandon)', () => {
    const a = freshSpine('c1');
    a.advance({ command_id: 'r', actor: 'a', serverTime: T, to: 'reserved', chainAdditions: { reservation_id: 'res-c1' } });
    const cancelled = a.cancelOrder({ command_id: 'x', actor: 'buyer', serverTime: LATER(1) });
    expect(cancelled.ok).toBe(true);
    expect(a.journey.state).toBe('cancelled');

    const b = freshSpine('c2');
    toPaymentPending(b, 'c2');
    b.failPayment({ command_id: 'f', actor: 'a', serverTime: LATER(1), reason: 'charge_timeout' });
    const abandoned = b.cancelOrder({ command_id: 'x2', actor: 'buyer', serverTime: LATER(2) });
    expect(abandoned.ok).toBe(true);
    expect(b.journey.state).toBe('cancelled');
  });

  it('REFUSES CLOSED once money has moved: paid/confirmed → refund_required_e3, money records untouched', () => {
    const spine = freshSpine('c3');
    toPaymentPending(spine, 'c3');
    const webhook = {
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: { command_id: 'whk-c3', correlation_id: 'corr-c3', aggregateVersion: 1, actor: 'payment-provider:sandbox', serverTime: LATER(1), version: '1' },
      payload: { provider: 'sandbox-provider', payment_attempt_id: 'att-c3-1', collectRef: 'col-c3', amount: 12_500, fee: 0, status: 'held', order_id: 'order-c3', redelivery: 0 },
    };
    expect(spine.onProviderPaymentEvent(webhook)).toEqual({ applied: true, duplicate: false });
    const escrowBefore = JSON.stringify(spine.ledger.escrowFor('order-c3'));

    const refusedPaid = spine.cancelOrder({ command_id: 'x3', actor: 'buyer', serverTime: LATER(2) });
    expect(refusedPaid.ok).toBe(false);
    if (!refusedPaid.ok) expect(refusedPaid.reason).toBe('refund_required_e3');
    expect(spine.journey.state).toBe('paid');
    expect(JSON.stringify(spine.ledger.escrowFor('order-c3'))).toBe(escrowBefore); // no money mutation

    const confirmed = spine.confirmOrder({ command_id: 'cf3', actor: 'a', serverTime: LATER(3) });
    expect(confirmed.applied).toBe(true);
    const refusedConfirmed = spine.cancelOrder({ command_id: 'x4', actor: 'buyer', serverTime: LATER(4) });
    expect(refusedConfirmed.ok).toBe(false);
    if (!refusedConfirmed.ok) expect(refusedConfirmed.reason).toBe('refund_required_e3');
    expect(JSON.stringify(spine.ledger.escrowFor('order-c3'))).toBe(escrowBefore);
  });

  it('refunded is never reached by a local command — before the money moved, or after it (REMBOURSEMENT-1: only the refund judge)', () => {
    const spine = freshSpine('c4');
    toPaymentPending(spine, 'c4');
    const attempt = spine.advance({ command_id: 'x5', actor: 'a', serverTime: LATER(1), to: 'refunded' });
    expect(attempt.ok).toBe(false);
    if (!attempt.ok) expect(attempt.reason).toBe('out_of_order');
    expect(spine.journey.state).toBe('payment_pending');
  });
});

describe('E2 problem path — a structured record that NEVER moves money', () => {
  it('creates the record on canon §6.4 reason codes, emits incident.opened.v1, idempotent', () => {
    const book = new ProblemReportBook();
    const out = book.report({
      command_id: 'pr-1', correlationId: 'corr-p1', orderId: 'order-p1',
      reasonCode: 'unusable_location', humanReasonRef: 'order.problem.ack', note: 'Portail fermé', at: T, actor: 'buyer:pwa',
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.event.name).toBe('incident.opened.v1');
    expect(out.report.reasonCode).toBe('unusable_location');
    const replay = book.report({
      command_id: 'pr-1', correlationId: 'corr-p1', orderId: 'order-p1',
      reasonCode: 'unusable_location', humanReasonRef: 'order.problem.ack', at: T, actor: 'buyer:pwa',
    });
    expect(replay.ok && replay.duplicate).toBe(true);
    expect(book.reportsFor('order-p1')).toHaveLength(1);
  });

  it('refuses an unknown reason code (derived vocabulary only)', () => {
    const book = new ProblemReportBook();
    const out = book.report({
      command_id: 'pr-2', correlationId: 'c', orderId: 'o', reasonCode: 'bad_vibes',
      humanReasonRef: 'order.problem.ack', at: T, actor: 'buyer:pwa',
    });
    expect(out.ok).toBe(false);
  });

  it('reporting a problem changes NO obligation and NO escrow on a confirmed order', () => {
    const spine = freshSpine('p2');
    toPaymentPending(spine, 'p2');
    spine.onProviderPaymentEvent({
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: { command_id: 'whk-p2', correlation_id: 'corr-p2', aggregateVersion: 1, actor: 'payment-provider:sandbox', serverTime: T, version: '1' },
      payload: { provider: 'sandbox-provider', payment_attempt_id: 'att-p2-1', collectRef: 'col-p2', amount: 12_500, fee: 0, status: 'held', order_id: 'order-p2', redelivery: 0 },
    });
    spine.confirmOrder({ command_id: 'cf', actor: 'a', serverTime: T });
    const before = JSON.stringify([spine.ledger.escrowFor('order-p2'), spine.ledger.obligationsFor('order-p2')]);
    const book = new ProblemReportBook();
    book.report({ command_id: 'pr-3', correlationId: 'corr-p2', orderId: 'order-p2', reasonCode: 'change_of_mind', humanReasonRef: 'order.problem.ack', at: T, actor: 'buyer:pwa' });
    expect(JSON.stringify([spine.ledger.escrowFor('order-p2'), spine.ledger.obligationsFor('order-p2')])).toBe(before);
  });
});

describe('E2 stuck-saga seed — clock-controlled, once, versioned TTL', () => {
  const POLICY = { version: 'stuck-ttl.v1', paymentPendingTtlMs: 15 * 60_000 };

  it('payment_pending younger than the TTL: silent; older: exactly one saga.stuck.v1', () => {
    const spine = freshSpine('s1');
    toPaymentPending(spine, 's1');
    expect(spine.checkStuckSaga(LATER(10), POLICY)).toBeNull();
    const stuck = spine.checkStuckSaga(LATER(16), POLICY);
    expect(stuck).not.toBeNull();
    expect(stuck!.name).toBe('saga.stuck.v1');
    expect(stuck!.payload['stuck_in']).toBe('payment_pending');
    expect(stuck!.payload['ttl_policy_version']).toBe('stuck-ttl.v1');
    expect(spine.checkStuckSaga(LATER(20), POLICY)).toBeNull(); // once
  });

  it('a resolved saga never alerts: paid orders are not stuck', () => {
    const spine = freshSpine('s2');
    toPaymentPending(spine, 's2');
    spine.onProviderPaymentEvent({
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: { command_id: 'whk-s2', correlation_id: 'corr-s2', aggregateVersion: 1, actor: 'payment-provider:sandbox', serverTime: LATER(1), version: '1' },
      payload: { provider: 'sandbox-provider', payment_attempt_id: 'att-s2-1', collectRef: 'col-s2', amount: 12_500, fee: 0, status: 'held', order_id: 'order-s2', redelivery: 0 },
    });
    expect(spine.checkStuckSaga(LATER(60), POLICY)).toBeNull();
  });
});

describe('RESERVATION-REGLE-2 — park ids never repeat after an acknowledgement', () => {
  it('a queue rehydrated WITHOUT an acknowledged entry, told the total ever parked, numbers the next park past it', () => {
    const first = new DeadLetterQueue();
    const a = first.park('{"a":', { reason: 'not_json', correlationId: 'c', at: T, sha256Hex: sha256Hex('{"a":') });
    const b = first.park('{"b":', { reason: 'not_json', correlationId: 'c', at: T, sha256Hex: sha256Hex('{"b":') });
    expect([a.entry.parkId, b.entry.parkId]).toEqual(['dlq-1', 'dlq-2']);
    // dlq-1 acknowledged: the seed holds dlq-2 alone, the book says two were ever parked.
    const rehydrated = new DeadLetterQueue([b.entry], 2);
    const c = rehydrated.park('{"c":', { reason: 'not_json', correlationId: 'c', at: T, sha256Hex: sha256Hex('{"c":') });
    expect(c.entry.parkId).toBe('dlq-3');
    expect(c.event.envelope.aggregateVersion).toBe(3);
    // the default (no total given) is the seed's length — what every caller before this slice relied on
    expect(new DeadLetterQueue([b.entry]).park('{"d":', { reason: 'not_json', correlationId: 'c', at: T, sha256Hex: sha256Hex('{"d":') }).entry.parkId).toBe('dlq-2');
  });
});

describe('RESERVATION-REGLE-2 — the supplier-notification watch (E2 « paid-order-no-supplier-decision », F-96)', () => {
  const POLICY = { version: 'stuck-ttl.v1', ttlMs: 15 * 60_000 };
  const CONFIRMED_AT = LATER(1);

  function confirmedSpine(seed: string): OrderSpine {
    const spine = freshSpine(seed);
    toPaymentPending(spine, seed);
    const paid = spine.onProviderPaymentEvent({
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: { command_id: `whk-${seed}`, correlation_id: `corr-${seed}`, aggregateVersion: 1, actor: 'payment-provider:sandbox', serverTime: CONFIRMED_AT, version: '1' },
      payload: { provider: 'sandbox-provider', payment_attempt_id: `att-${seed}-1`, collectRef: `col-${seed}`, amount: 12_500, fee: 0, status: 'held', order_id: `order-${seed}`, redelivery: 0 },
    });
    if (!paid.applied) throw new Error(`setup: ${paid.reason}`);
    const confirmed = spine.confirmOrder({ command_id: `cfm-${seed}`, actor: 'a', serverTime: CONFIRMED_AT });
    if (!confirmed.applied) throw new Error(`setup: ${confirmed.reason}`);
    expect(spine.journey.state).toBe('confirmed');
    return spine;
  }

  it('a PENDING notification younger than the TTL is silent; older: exactly one saga.stuck.v1 naming the wire', () => {
    const spine = confirmedSpine('sn1');
    const pending = { status: 'pending' as const, since: CONFIRMED_AT };
    expect(spine.checkStuckSupplierNotification(LATER(10), POLICY, pending)).toBeNull();
    const stuck = spine.checkStuckSupplierNotification(LATER(17), POLICY, pending);
    expect(stuck).not.toBeNull();
    expect(stuck!.name).toBe('saga.stuck.v1');
    expect(stuck!.envelope.command_id).toBe('saga-stuck-supplier-quote-sn1');
    expect(stuck!.payload['stuck_in']).toBe('confirmed');
    expect(stuck!.payload['blocked_on']).toBe('supplier_notification');
    expect(stuck!.payload['notification_status']).toBe('pending');
    expect(stuck!.payload['pending_since']).toBe(CONFIRMED_AT);
    expect(stuck!.payload['ttl_policy_version']).toBe('stuck-ttl.v1');
    expect(spine.checkStuckSupplierNotification(LATER(30), POLICY, pending)).toBeNull(); // once
  });

  it('an UNSENDABLE notification is stuck at any age — nothing retries what can never send', () => {
    const spine = confirmedSpine('sn2');
    const stuck = spine.checkStuckSupplierNotification(LATER(1), POLICY, { status: 'unsendable', since: CONFIRMED_AT });
    expect(stuck).not.toBeNull();
    expect(stuck!.payload['notification_status']).toBe('unsendable');
  });

  it('only a CONFIRMED order can be stuck on its supplier notification', () => {
    const spine = freshSpine('sn3');
    toPaymentPending(spine, 'sn3');
    expect(spine.checkStuckSupplierNotification(LATER(60), POLICY, { status: 'pending', since: T })).toBeNull();
  });

  it('the two stuck marks are independent: a payment_pending alert never silences the supplier one', () => {
    const spine = confirmedSpine('sn4');
    expect(spine.checkStuckSaga(LATER(60), { version: 'stuck-ttl.v1', paymentPendingTtlMs: 1 })).toBeNull(); // confirmed, not pending
    expect(spine.checkStuckSupplierNotification(LATER(60), POLICY, { status: 'pending', since: CONFIRMED_AT })).not.toBeNull();
  });
});

describe('E2 DLQ seed — poison parks byte-exact, nothing dropped silently', () => {
  it('schema-invalid JSON parks with the ORIGINAL BYTES preserved exactly', () => {
    const dlq = new DeadLetterQueue();
    // deliberately weird spacing + unicode + key order — bytes must survive untouched
    const poison = '{ "name":"payment.checkout_leg_confirmed.v1" ,"envelope": {"command_id":"x"}, "extra": "Boutik+ × Shop+ × Séra" }';
    const out = dlq.parkIfPoison(poison, { correlationId: 'corr-d1', at: T, sha256Hex: sha256Hex(poison) });
    expect(out.poison).toBe(true);
    expect(out.entry!.original).toBe(poison); // byte-exact, not re-serialized
    expect(out.event!.name).toBe('dlq.parked.v1');
    expect(out.event!.payload['original_sha256']).toBe(out.entry!.originalSha256);
    expect(out.entry!.originalSha256).toBe(sha256Hex(poison)); // the digest of the BYTES, not of a re-serialization
    expect(dlq.parked()).toHaveLength(1);
  });

  it('RESERVATION-REGLE-1 — a queue rehydrated from parked entries keeps counting: park ids and aggregateVersion continue', () => {
    const first = new DeadLetterQueue();
    const a = first.parkIfPoison('not json', { correlationId: 'corr-d3', at: T, sha256Hex: sha256Hex('not json') });
    expect(a.entry!.parkId).toBe('dlq-1');
    const rehydrated = new DeadLetterQueue(first.parked());
    const b = rehydrated.park('{"torn":', { reason: 'malformed_payload', correlationId: 'corr-d3', at: T, sha256Hex: sha256Hex('{"torn":') });
    expect(b.entry.parkId).toBe('dlq-2');
    expect(b.event.envelope.aggregateVersion).toBe(2);
    expect(rehydrated.parked().map((e) => e.parkId)).toEqual(['dlq-1', 'dlq-2']);
  });

  it('non-JSON parks too — a truncated storm survivor is never dropped', () => {
    const dlq = new DeadLetterQueue();
    const torn = '{"name":"order.confir'; // truncated mid-flight
    const out = dlq.parkIfPoison(torn, { correlationId: 'corr-d2', at: T, sha256Hex: sha256Hex(torn) });
    expect(out.poison).toBe(true);
    expect(out.entry!.original).toBe(torn);
    expect(out.entry!.reason).toBe('not_json');
  });

  it('a healthy canonical event does NOT park', () => {
    const dlq = new DeadLetterQueue();
    const healthy = JSON.stringify({
      name: 'order.confirmed.v1',
      envelope: { command_id: 'c', correlation_id: 'x', aggregateVersion: 1, actor: 'a', serverTime: T, version: '1' },
      payload: {},
    });
    expect(dlq.parkIfPoison(healthy, { correlationId: 'x', at: T, sha256Hex: sha256Hex(healthy) }).poison).toBe(false);
    expect(dlq.parked()).toHaveLength(0);
  });
});

/**
 * PAIEMENT-GARDE-1 — A CHARGE THAT MAY HAVE TAKEN HER MONEY is detected past
 * the same versioned TTL: a door payment accepted and never confirmed (hers,
 * or her package's one collection), or a checkout charge that timed out here
 * while the order reads `payment_failed`. The provider's confirmation closes
 * it. Detection only — the caller keeps the once-mark, so asked again the
 * vault names the same alert, by the same command id.
 */
describe('PAIEMENT-GARDE-1 — a charge that may have taken money is detected past the TTL', () => {
  const POLICY = { version: 'stuck-ttl.v1', ttlMs: 15 * 60_000 };
  const DOOR_GATE = {
    eligibility: { buyerRef: 'buyer-pg-1', state: 'allowed', buyerRefusalCount: 0, buyerRiskState: 'normal', requiredDeposit: 0 },
    sellerTier: 'verified',
    category: 'fashion_bags_fabrics',
    zoneTo: 'ouaga-centre',
    policy: {
      version: 'option-b-policy.pg-test',
      priceCapFcfa: 25_000,
      minSellerTier: 'verified',
      inspectableCategories: ['fashion_bags_fabrics'],
      networkReliableZones: ['ouaga-centre'],
    },
  };

  /** A door-mode order, its checkout leg (D) confirmed through the certified mock, the mock kept for the door. */
  function commandePorte(seed: string) {
    const issued = issueQuote(
      { flags, now: () => new Date(T), newId: () => `quote-${seed}` },
      { listingRef: 'lst-1', offerRef: 'offer-1', attributionResellerId: 'rs-1', ...WORKED_BASELINE_INPUT, paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', payAtDoor: DOOR_GATE, nowIso: T } as Parameters<typeof issueQuote>[1],
    );
    if (!issued.ok) throw new Error('quote refused');
    const spine = new OrderSpine({ quote: issued.quote, supplierRef: 'sup-1', correlationId: `corr-${seed}`, issueCommandId: `issue-${seed}`, actor: 'commerce-core:e2', serverTime: T });
    toPaymentPending(spine, seed);
    const provider = new MockPaymentProvider({});
    provider.initiateCharge({ orderId: `order-${seed}`, paymentAttemptId: `att-${seed}-1`, amount: issued.quote.amountPaidAtCheckout, correlationId: `corr-${seed}`, requestedAtIso: T, legType: 'checkout' });
    const checkout = provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.checkout_leg_confirmed.v1')!.event;
    if (!spine.onProviderPaymentEvent(checkout, `att-${seed}-1`).applied) throw new Error('setup webhook');
    if (!spine.confirmOrder({ command_id: `cf-${seed}`, actor: 'a', serverTime: T }).applied) throw new Error('setup confirm');
    return { spine, quote: issued.quote, provider };
  }

  it('her door payment accepted and never confirmed: silent within the TTL, then one alert naming it; the door confirmation closes it', () => {
    const { spine, quote, provider } = commandePorte('pg1');
    const charge = { leg: 'door' as const, attemptId: 'door-pg1', requestedAt: LATER(1) };
    expect(spine.checkStuckCharge(LATER(16), POLICY, charge), 'exactly the TTL old: not yet').toBeNull();
    const stuck = spine.checkStuckCharge(LATER(17), POLICY, charge);
    expect(stuck?.name).toBe('saga.stuck.v1');
    expect(stuck?.envelope.command_id).toBe('saga-stuck-charge-door-pg1');
    expect(stuck?.payload).toMatchObject({
      stuck_in: 'door_payment',
      blocked_on: 'provider_payment_confirmation',
      leg: 'door',
      attempt_id: 'door-pg1',
      pending_since: LATER(1),
      ttl_policy_version: 'stuck-ttl.v1',
      status: 'confirmed',
    });
    expect(stuck?.payload).not.toHaveProperty('collect_id');
    // The caller keeps the once-mark: asked again, the same alert, the same id.
    expect(spine.checkStuckCharge(LATER(30), POLICY, charge)?.envelope.command_id).toBe('saga-stuck-charge-door-pg1');

    provider.initiateCharge({ orderId: 'order-pg1', paymentAttemptId: 'door-pg1', amount: quote.amountDueAtDelivery, correlationId: 'corr-pg1', requestedAtIso: LATER(1), legType: 'door' });
    const door = provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1')!.event;
    expect(spine.onProviderDoorPaymentEvent(door, 'door-pg1').applied).toBe(true);
    expect(spine.checkStuckCharge(LATER(60), POLICY, charge), 'the provider confirmed it: nothing is open').toBeNull();
  });

  it('her package\'s one door collection: the alert names the collection', () => {
    const { spine } = commandePorte('pg2');
    const stuck = spine.checkStuckCharge(LATER(30), POLICY, { leg: 'door', collectId: 'grp-pg2-porte-1', requestedAt: LATER(1) });
    expect(stuck?.envelope.command_id).toBe('saga-stuck-charge-grp-pg2-porte-1');
    expect(stuck?.payload).toMatchObject({ stuck_in: 'door_payment', leg: 'door', collect_id: 'grp-pg2-porte-1', pending_since: LATER(1) });
    expect(stuck?.payload).not.toHaveProperty('attempt_id');
  });

  it('a checkout charge that timed out here: alerted only while the order reads payment_failed with no checkout leg — the provider\'s late confirmation closes it', () => {
    const spine = freshSpine('pg3');
    toPaymentPending(spine, 'pg3');
    const charge = { leg: 'checkout' as const, attemptId: 'att-pg3-1', requestedAt: T };
    expect(spine.checkStuckCharge(LATER(30), POLICY, charge), 'still payment_pending: the existing watch\'s case').toBeNull();
    const provider = new MockPaymentProvider({ timeoutFirstNInitiates: 1, timeoutCollects: true });
    expect(provider.initiateCharge({ orderId: 'order-pg3', paymentAttemptId: 'att-pg3-1', amount: 12_500, correlationId: 'corr-pg3', requestedAtIso: T, legType: 'checkout' }).outcome).toBe('timeout');
    expect(spine.failPayment({ command_id: 'fail-pg3', actor: 'a', serverTime: LATER(1), reason: 'charge_timeout' }).ok).toBe(true);
    expect(spine.checkStuckCharge(LATER(15), POLICY, charge), 'within the TTL').toBeNull();
    const stuck = spine.checkStuckCharge(LATER(16), POLICY, charge);
    expect(stuck?.payload).toMatchObject({ stuck_in: 'payment_failed', leg: 'checkout', attempt_id: 'att-pg3-1', status: 'payment_failed', blocked_on: 'provider_payment_confirmation' });

    const genuine = provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.checkout_leg_confirmed.v1')!.event;
    expect(spine.onProviderPaymentAfterFailure(genuine, 'att-pg3-1').applied).toBe(true);
    expect(spine.checkStuckCharge(LATER(60), POLICY, charge), 'the money is recorded and owed back: nothing is open').toBeNull();
  });
});
