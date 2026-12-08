import { describe, expect, it, vi } from 'vitest';
import {
  DOMAIN_PAYLOAD_SCHEMAS,
  MockTimeoutError,
  PaymentRefundEventPayloadSchema,
  certifyAdapter,
  type EmissionControls,
  type EmissionResult,
  type MockAdapter,
  type ProjectionRead,
  type TransitionAttempt,
} from '@platform/certification';
import type { PlatformEvent } from '@platform/contracts';
import { MockPaymentProvider } from '../src/mocks/payment-provider-mock.js';

/**
 * WO-2.5 — §3 RE-CERTIFICATION of the GROWN payment-provider mock (8/8, no
 * partial passes). The adapter mirrors the E1-assembly pattern (the founder-
 * reviewed live-certifiables adapter): the mock's OWN misbehavior knobs are
 * used where they exist (timeout, duplicate, stale reads, idempotency-key
 * refusal); the remaining §3 misbehaviors are transport-level around the
 * mock's REAL emissions. The emitted sequence now INCLUDES the Option-B
 * door-leg webhook — the certified surface is the mock as it exists after
 * this work order, not the pre-door subset.
 */

const CHECKOUT_D = 1_000; // Option-B checkout leg = D (§5.5)
const DOOR_PRODUCT = 11_500; // Option-B door leg = productSubtotal (§5.5)

async function deliverUnderControls(
  domain: string,
  seed: string,
  events: PlatformEvent[],
  controls: EmissionControls,
): Promise<EmissionResult> {
  if (controls.timeout) {
    throw new MockTimeoutError(`${domain}: simulated provider timeout for seed ${seed}`);
  }
  let sequence = events;
  if (controls.duplicate && sequence.length >= 2) {
    sequence = [...sequence.slice(0, 2), sequence[1]!, ...sequence.slice(2)];
  }
  if (controls.outOfOrder && sequence.length >= 3) {
    sequence = [...sequence.slice(0, -2), sequence[sequence.length - 1]!, sequence[sequence.length - 2]!];
  }
  if (controls.delayMs !== undefined && controls.delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, controls.delayMs));
  }
  if (controls.partialFailure && sequence.length >= 2) {
    return {
      delivered: sequence.slice(0, 1).map((event) => ({ event, deliveredAt: Date.now() })),
      failure: { afterCount: 1, reason: `${domain}: simulated mid-sequence failure` },
    };
  }
  return { delivered: sequence.map((event) => ({ event, deliveredAt: Date.now() })) };
}

/**
 * Charge BOTH §5.5 legs through the real mock, refund the checkout leg through
 * its own initiateRefund, and return its webhook plan — so the certified
 * sequence carries the refund confirmation the mock really emits too.
 */
function chargeBothLegs(provider: MockPaymentProvider, seed: string): PlatformEvent[] {
  const base = { orderId: `order_${seed}`, correlationId: `corr_${seed}`, requestedAtIso: new Date().toISOString() };
  const checkout = provider.initiateCharge({ ...base, paymentAttemptId: `payatt_${seed}`, amount: CHECKOUT_D, legType: 'checkout' });
  if (checkout.outcome !== 'accepted') throw new Error(`checkout charge refused: ${checkout.outcome}`);
  const door = provider.initiateCharge({ ...base, paymentAttemptId: `dooratt_${seed}`, amount: DOOR_PRODUCT, legType: 'door' });
  if (door.outcome !== 'accepted') throw new Error(`door charge refused: ${door.outcome}`);
  const refund = provider.initiateRefund({ ...base, refundKey: `refund_${seed}`, collectRef: checkout.collectRef, amount: CHECKOUT_D, legType: 'checkout' });
  if (refund.outcome !== 'accepted') throw new Error(`checkout refund refused: ${refund.outcome}`);
  return provider.webhookDeliveryPlan().map((d) => d.event);
}

export function makeGrownPaymentProviderAdapter(): MockAdapter {
  return {
    domain: 'payment-provider',
    producerSchema: DOMAIN_PAYLOAD_SCHEMAS['payment-provider'],
    async emit(seed, controls): Promise<EmissionResult> {
      if (controls.timeout) {
        // REAL knob: the provider mock times out its first N initiates.
        const provider = new MockPaymentProvider({ timeoutFirstNInitiates: 1 });
        const charge = provider.initiateCharge({
          orderId: `order_${seed}`, paymentAttemptId: `payatt_${seed}`,
          amount: CHECKOUT_D, correlationId: `corr_${seed}`, requestedAtIso: new Date().toISOString(),
        });
        if (charge.outcome === 'timeout') throw new MockTimeoutError('sandbox provider timed out (its own knob)');
        throw new Error(`expected the provider's own timeout, got ${charge.outcome}`);
      }
      // REAL knob: duplicates = the provider redelivers the same webhook
      // (same command_id), exactly as configured.
      const provider = new MockPaymentProvider(controls.duplicate ? { webhookCopies: 2 } : {});
      const webhooks = chargeBothLegs(provider, seed);
      // Payout responses extend the same sandbox provider (E1-certified
      // sequence shape) — they give the sequence its ordered version tail.
      const payoutPayload = (status: 'held' | 'captured') => ({
        provider: 'sandbox-provider',
        payment_attempt_id: `payatt_${seed}`,
        collectRef: `payout_${seed}`,
        amount: CHECKOUT_D,
        fee: 0,
        status,
        order_id: `order_${seed}`,
        redelivery: false,
      });
      const envelope = (n: number) => ({
        command_id: `${seed}-payout-${n}`,
        correlation_id: `corr_${seed}`,
        aggregateVersion: n,
        actor: 'payment-provider:sandbox',
        serverTime: new Date().toISOString(),
        version: '1',
      });
      const events: PlatformEvent[] = [
        ...webhooks,
        { name: 'payout.submitted.v1', envelope: envelope(2), payload: payoutPayload('held') },
        { name: 'payout.paid.v1', envelope: envelope(3), payload: payoutPayload('captured') },
      ];
      // duplicates already REAL (webhookCopies); everything else transport-level.
      return deliverUnderControls(this.domain, seed, events, { ...controls, duplicate: false });
    },
    async readProjection(seed, options): Promise<ProjectionRead> {
      // REAL knob: stale status reads served by the provider itself.
      const provider = new MockPaymentProvider(options.stale ? { staleStatusReads: 1 } : {});
      provider.initiateCharge({
        orderId: `order_${seed}`, paymentAttemptId: `payatt_${seed}`,
        amount: CHECKOUT_D, correlationId: `corr_${seed}`, requestedAtIso: new Date().toISOString(),
      });
      const status = provider.getStatus(`payatt_${seed}`);
      return options.stale
        ? { version: 1, asOf: new Date().toISOString(), value: { status: status.status } }
        : { version: 2, asOf: new Date().toISOString(), value: { status: status.status } };
    },
    attemptInvalidTransition(): TransitionAttempt {
      // REAL refusal: same paymentAttemptId, different amount — the
      // provider's idempotency-key check rejects it (door legs included).
      const provider = new MockPaymentProvider({});
      const base = { orderId: 'order_x', paymentAttemptId: 'dooratt_x', correlationId: 'corr_x', requestedAtIso: new Date().toISOString() };
      provider.initiateCharge({ ...base, amount: DOOR_PRODUCT, legType: 'door' });
      const second = provider.initiateCharge({ ...base, amount: DOOR_PRODUCT + 1, legType: 'door' });
      return second.outcome === 'rejected_invalid'
        ? { from: `door@${DOOR_PRODUCT}`, to: `door@${DOOR_PRODUCT + 1}`, accepted: false, reason: `provider mock refused: ${second.reason}` }
        : { from: `door@${DOOR_PRODUCT}`, to: `door@${DOOR_PRODUCT + 1}`, accepted: true };
    },
  };
}

describe('§3 re-certification — grown payment-provider mock (WO-2.5, door flow included)', () => {
  it('certifies 8/8 — no partial passes', async () => {
    const scorecard = await certifyAdapter(makeGrownPaymentProviderAdapter());
    for (const result of scorecard.results) {
      expect(result.passed, `${result.behavior}: ${result.detail}`).toBe(true);
    }
    expect(scorecard.score).toBe('8/8');
    expect(scorecard.certified).toBe(true);
  });

  it('the certified emission sequence contains BOTH §5.5 leg webhooks with distinct canon names', async () => {
    const result = await makeGrownPaymentProviderAdapter().emit('door-proof', {});
    const names = result.delivered.map((d) => d.event.name);
    expect(names).toContain('payment.checkout_leg_confirmed.v1');
    expect(names).toContain('payment.door_leg_confirmed.v1');
    const door = result.delivered.find((d) => d.event.name === 'payment.door_leg_confirmed.v1')!;
    expect(door.event.payload['amount']).toBe(DOOR_PRODUCT);
    const refund = result.delivered.find((d) => d.event.name === 'payment.refund_confirmed.v1');
    expect(refund, 'the certified sequence carries the refund confirmation').toBeDefined();
    expect(PaymentRefundEventPayloadSchema.safeParse(refund!.event.payload).success).toBe(true);
  });
});

/**
 * COLIS-2 — what became of a charge whose answer was lost, as the mock's
 * provider answers it. `not_collected` is a FINAL answer, given only for a
 * charge that failed and took nothing; a stale read or a key never seen is
 * `unknown` and promises nothing — the caller acts on neither.
 */
describe('COLIS-2 — the mock says what became of a lost charge', () => {
  const charge = (key: string) => ({ orderId: 'grp-1-porte-1', paymentAttemptId: key, amount: 21_500, correlationId: 'corr-grp-1-porte-1', requestedAtIso: '2026-09-23T10:00:00.000Z', legType: 'door' as const });

  it('a timed-out charge that took nothing is `not_collected` — and one never seen is `unknown`', () => {
    const provider = new MockPaymentProvider({ timeoutFirstNInitiates: 1 });
    expect(provider.initiateCharge(charge('pk-1'))).toEqual({ outcome: 'timeout' });
    expect(provider.chargeStatus('pk-1')).toEqual({ status: 'not_collected' });
    expect(provider.chargeStatus('pk-jamais')).toEqual({ status: 'unknown' });
    // Nothing was taken: it has no webhook to deliver.
    expect(provider.webhookDeliveryPlan()).toEqual([]);
  });

  it('a timed-out charge that TOOK the money is `collected`, and its confirmation still comes', () => {
    const provider = new MockPaymentProvider({ timeoutFirstNInitiates: 1, timeoutCollects: true });
    expect(provider.initiateCharge(charge('pk-2'))).toEqual({ outcome: 'timeout' });
    expect(provider.chargeStatus('pk-2')).toEqual({ status: 'collected', collectRef: 'collect-pk-2' });
    const [d] = provider.webhookDeliveryPlan();
    expect(d?.event.payload['payment_attempt_id']).toBe('pk-2');
    // Retried under the same key, it takes nothing twice.
    expect(provider.initiateCharge(charge('pk-2'))).toMatchObject({ outcome: 'accepted', collectRef: 'collect-pk-2' });
    expect(provider.webhookDeliveryPlan()).toHaveLength(1);
  });

  it('a STALE read is `unknown` — never `not_collected` — even for a charge that took the money', () => {
    const provider = new MockPaymentProvider({ timeoutFirstNInitiates: 1, timeoutCollects: true, staleStatusReads: 1 });
    provider.initiateCharge(charge('pk-3'));
    expect(provider.chargeStatus('pk-3')).toEqual({ status: 'unknown' });
    expect(provider.chargeStatus('pk-3')).toEqual({ status: 'collected', collectRef: 'collect-pk-3' });
  });
});

/**
 * PAIEMENT-GARDE-1 — A REAL PROVIDER TAKES TIME TO ANSWER. With a call time
 * set, the mock holds every answer that many ms on a real timer, while what
 * the call set in motion — the charge and its confirmation webhook — exists
 * at once: the webhook can land before the call returns. Absent (the
 * deployed value), the call time is zero and the port awaits no timer at all.
 */
describe('PAIEMENT-GARDE-1 — the mock answers after its call time', () => {
  const charge = (key: string) => ({ orderId: 'ord-lent-1', paymentAttemptId: key, amount: 3_333, correlationId: 'corr-ord-lent-1', requestedAtIso: '2026-12-01T08:00:00.000Z', legType: 'checkout' as const });

  it('set: the answer is held for the call time, and the confirmation is already there to land before it returns', async () => {
    vi.useFakeTimers();
    try {
      const provider = new MockPaymentProvider({ callTimeMs: 1_500 });
      let answer: unknown;
      void provider.answerAfterCallTime(provider.initiateCharge(charge('lent-1'))).then((a) => { answer = a; });
      expect(provider.webhookDeliveryPlan().map((d) => d.event.payload['payment_attempt_id']), 'the webhook exists while the call is out').toEqual(['lent-1']);
      await vi.advanceTimersByTimeAsync(1_499);
      expect(answer, 'not answered before its call time').toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(answer).toMatchObject({ outcome: 'accepted', collectRef: 'collect-lent-1' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('absent: the call time is zero — nothing is held, the answer is the same', async () => {
    vi.useFakeTimers();
    try {
      const provider = new MockPaymentProvider({});
      let answer: unknown;
      void provider.answerAfterCallTime(provider.initiateCharge(charge('lent-2'))).then((a) => { answer = a; });
      await vi.advanceTimersByTimeAsync(0);
      expect(answer).toEqual(new MockPaymentProvider({}).initiateCharge(charge('lent-2')));
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * THE DOOR CONFIRMATION CARRIES THE PROVIDER'S OWN INSTANT. For the door leg,
 * `envelope.serverTime` is the instant the provider confirmed the payment —
 * not the instant the charge was asked. In this mock's virtual time the
 * provider confirms when its webhook goes out (`webhookDelayMs` after the
 * charge), and a redelivery is the SAME webhook, so it carries the same
 * instant. No delay configured: the two instants are one, as before.
 */
describe('the door confirmation carries the instant the provider confirmed it', () => {
  const porte = (key: string) => ({ orderId: 'ord-porte-1', paymentAttemptId: key, amount: 11_500, correlationId: 'corr-ord-porte-1', requestedAtIso: '2026-12-07T10:00:00.000Z', legType: 'door' as const });

  it('confirmed 40 s after the ask: every copy of the door webhook says the confirmation instant', () => {
    const provider = new MockPaymentProvider({ webhookDelayMs: 40_000, webhookCopies: 2 });
    provider.initiateCharge(porte('door-lent-1'));
    const portes = provider.webhookDeliveryPlan().filter((d) => d.event.name === 'payment.door_leg_confirmed.v1');
    expect(portes).toHaveLength(2);
    expect(portes.map((d) => d.event.envelope.serverTime)).toEqual(['2026-12-07T10:00:40.000Z', '2026-12-07T10:00:40.000Z']);
  });

  it('no delay: the confirmation instant is the ask instant', () => {
    const provider = new MockPaymentProvider({});
    provider.initiateCharge(porte('door-vite-1'));
    const [d] = provider.webhookDeliveryPlan();
    expect(d?.event.name).toBe('payment.door_leg_confirmed.v1');
    expect(d?.event.envelope.serverTime).toBe('2026-12-07T10:00:00.000Z');
  });
});
