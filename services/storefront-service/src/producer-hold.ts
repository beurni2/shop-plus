/**
 * ═══ B5.1 (RESERVATION-FOURNISSEUR-1) — THE PRODUCER'S HOLD, the calling side ═══
 *
 * Founder ruling 2026-09-17: « private door »; founder card 2026-12-02
 * (PAYER-TIENT-1): « Hold it when payment starts ». When her ORDER starts her
 * payment — the single order's create, or the panier's one payment — Shop+
 * asks Boutik+ to set ONE unit aside for that order, before any charge, over
 * the SAME binding and credential the confirmed-order wire already uses
 * (`OFFER` + `FULFILLMENT_WRITE_SECRET`), carrying Shop+'s OWN reservation id
 * — the chain's `reservation_id`, one id on both sides — and the order's id,
 * so Boutik+'s confirmed-order intake converts exactly this hold. A reserve
 * asks for nothing.
 *
 * THE LAW OF THE ANSWER, the same as the price ask's (PRODUIT-REFUSÉ-1):
 * the producer's ANSWER binds, its SILENCE does not.
 *   · `held` / `idempotent` — the unit is hers while she pays.
 *   · `refused` — the producer answered by name. 409 `insufficient_stock`:
 *     someone else holds the last unit (`epuise`). 409 `unavailable` (the
 *     product is off sale), 409 `one_open_order` (its supplier is at his limit
 *     of open orders) or 404 `not_found` (Boutik+ does not know it): the
 *     product is not on sale right now (`hors_vente`). Either way her
 *     payment's attempt ends `out_of_stock` before any charge; her slot, and
 *     any unit already set aside for her panier, are given back.
 *   · `unknown` — unreachable, 5xx whatever its body, 401 (the secret not yet
 *     set on one side), a 404 or 409 with any other body, non-JSON. The
 *     payment proceeds as it always has: an outage never blocks a sale; the
 *     oversell risk it leaves is the one the system carried before this
 *     slice, recorded honestly on his board.
 *
 * NO MOCK IS REACHABLE FROM HERE (the supply-source law): configured ⇒ the
 * real client; unconfigured ⇒ `AbsentProducerHold`, which holds nothing and
 * answers `unknown` — the honest state of a Worker with no producer bound.
 *
 * The CONTRACT this client speaks is boutik-plus's own seam test
 * (`services/offer-service/test/stock-hold.e2e.test.ts`): 200 `{status:
 * 'held'|'idempotent', reservationId, expiresAt, available}` · 409 `{error:
 * 'insufficient_stock', available}` · 409 `{error: 'unavailable', reason}` ·
 * 409 `{error: 'one_open_order'}` · 404 `{error: 'not_found'}` · release 200
 * `{status: 'released'|'idempotent', available}`. The test doubles in this
 * repo mirror those shapes byte for byte and say so.
 */

import { StockHoldMessageV1Schema } from '@platform/contracts';
import { createLogger } from '@shop-plus/observability';
import { SUPPLY_READ_TIMEOUT_MS } from './delais.js';
import { SERVICE_NAME } from './index.js';

export const HOLD_ROUTE = '/fulfillment/stock-hold';
export const HOLD_RELEASE_ROUTE = '/fulfillment/stock-hold/release';

export type HoldOutcome =
  | { readonly kind: 'held'; readonly expiresAt: string }
  /**
   * `epuise` — no unit left (`insufficient_stock`); `hors_vente` — the product
   * is not on sale right now (`unavailable`, `one_open_order`, `not_found`).
   * Both end her attempt before any charge; only what she is told differs.
   */
  | { readonly kind: 'refused'; readonly motif: 'epuise' | 'hors_vente'; readonly available: number }
  | { readonly kind: 'unknown' };

export interface ProducerHoldPort {
  hold(productVersionId: string, reservationId: string, orderId: string): Promise<HoldOutcome>;
}

export interface ProducerHoldEnv {
  readonly OFFER?: { fetch(request: Request): Promise<Response> };
  readonly FULFILLMENT_WRITE_SECRET?: string;
}

export class AbsentProducerHold implements ProducerHoldPort {
  async hold(): Promise<HoldOutcome> {
    return { kind: 'unknown' };
  }
}

export class BoundProducerHold implements ProducerHoldPort {
  private readonly secret: string | undefined;
  constructor(
    private readonly fetcher: { fetch(request: Request): Promise<Response> },
    secret?: string,
  ) {
    this.secret = secret !== undefined && secret !== '' ? secret : undefined;
  }

  async hold(productVersionId: string, reservationId: string, orderId: string): Promise<HoldOutcome> {
    const message = { productVersionId, reservationId, orderId };
    // MESSAGES-PARTAGES — checked against its canon shape where it leaves.
    // Outside it, it is not sent: her payment meets the silence it already
    // meets, and the service's log says why, once, at error. No id is
    // written: a message refused for its shape may carry a malformed one.
    if (!StockHoldMessageV1Schema.safeParse(message).success) {
      createLogger({ service: SERVICE_NAME, correlationId: crypto.randomUUID() }).error('outbox_undelivered', {
        outbox: 'stock-hold',
        attempts: 1,
        reason: 'shape_refused',
      });
      return { kind: 'unknown' };
    }
    let res: Response;
    try {
      res = await this.fetcher.fetch(
        new Request(`https://offer${HOLD_ROUTE}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(this.secret !== undefined ? { Authorization: `Bearer ${this.secret}` } : {}),
          },
          body: JSON.stringify(message),
          // One bounded attempt on the buyer's own request; silence is `unknown`.
          signal: AbortSignal.timeout(SUPPLY_READ_TIMEOUT_MS),
        }),
      );
    } catch {
      return { kind: 'unknown' };
    }
    const body = (await res.json().catch(() => null)) as
      | { status?: unknown; error?: unknown; expiresAt?: unknown; available?: unknown }
      | null;
    // THE BODY IS VERIFIED, not the status code alone (the 404/409 law of the
    // supply read): a 409 or a 404 that is not one of the producer's named
    // refusals is silence. The `unavailable` reason (the product page's rung)
    // is never read: she is told the product is not on sale, nothing finer.
    if (res.status === 409) {
      if (body?.error === 'insufficient_stock') {
        return { kind: 'refused', motif: 'epuise', available: typeof body.available === 'number' ? body.available : 0 };
      }
      return body?.error === 'unavailable' || body?.error === 'one_open_order'
        ? { kind: 'refused', motif: 'hors_vente', available: 0 }
        : { kind: 'unknown' };
    }
    if (res.status === 404) {
      return body?.error === 'not_found' ? { kind: 'refused', motif: 'hors_vente', available: 0 } : { kind: 'unknown' };
    }
    if (!res.ok || body === null) return { kind: 'unknown' };
    if ((body.status === 'held' || body.status === 'idempotent') && typeof body.expiresAt === 'string') {
      return { kind: 'held', expiresAt: body.expiresAt };
    }
    return { kind: 'unknown' };
  }
}

/** Configured ⇒ the real client; otherwise ABSENT. No third branch. */
export function resolveProducerHold(env?: ProducerHoldEnv): ProducerHoldPort {
  const fetcher = env?.OFFER;
  return fetcher !== undefined && typeof fetcher.fetch === 'function'
    ? new BoundProducerHold(fetcher, env?.FULFILLMENT_WRITE_SECRET)
    : new AbsentProducerHold();
}
