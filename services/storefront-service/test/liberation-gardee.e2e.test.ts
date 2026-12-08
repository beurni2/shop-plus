import { rmSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { offerDouble, porteRegle, regleWorker, type PorteBoutik } from './regle-helpers';

/**
 * ═══ A RELEASE STILL ON ITS WAY IS NEVER REPLACED — on the REAL Worker ═══
 *
 * An order keeps ONE slot-release row and ONE unit-release row. When her
 * first attempt fails, the unit it held goes back to Boutik+ through that
 * row. If Boutik+'s release door is down, the row waits, pending, on the
 * alarm. Her retry may then fail too — the provider times out, or Boutik+
 * refuses the unit by name — and that failure must not write its own row
 * over the one still waiting: the first unit would never be given back.
 * The ending waits for the earlier release to leave, as the accepted path
 * and the usual-time ending already do.
 *
 * THE DOUBLE: Boutik+'s door from `regle-helpers.ts` (certified there), with
 * one switch added here — `releaseEnPanne` makes the RELEASE road answer 503
 * `{ok:false, reason:'unavailable'}`, the outage answer the confirmed wire's
 * double already models (`porte.supplier`); every call is still recorded. The
 * hold road is untouched. The proof is the order's own rows, asked of its
 * Durable Object, never the response.
 */

const INTAKE_SECRET = 'test-intake-secret-lg01';
const PV = 'pv-rr-1';

const porte: PorteBoutik = {
  supplier: false,
  refusals: 0,
  stock: new Map([[PV, 50]]),
  holds: new Map(),
  holdCalls: [],
  intakeSecret: INTAKE_SECRET,
};
let releaseEnPanne = false;
const boutik = offerDouble(porte);
const { mf, persist } = regleWorker({
  persistPrefix: 'liberation-gardee-',
  bindings: {
    // Each order's first two charges time out: her first attempt and her retry.
    PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNInitiates: 2 }),
    FULFILLMENT_WRITE_SECRET: INTAKE_SECRET,
  },
  offer: async (request: Request) => {
    if (releaseEnPanne && request.method === 'POST' && new URL(request.url).pathname === '/fulfillment/stock-hold/release') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      (porte.holdCalls ??= []).push({ road: 'release', auth: request.headers.get('Authorization'), body });
      return Response.json({ ok: false, reason: 'unavailable' }, { status: 503 });
    }
    return boutik(request);
  },
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});
const { audit, jusqua, creerCommande, reserver, retenter } = porteRegle(mf);

type AuditAttempts = Awaited<ReturnType<typeof audit>> & { attempts?: { attemptId: string; outcome: string }[] };

/** Her first attempt failed; its slot went back, its unit's release waits on a closed door. */
async function premierEchecEnAttente(n: string) {
  const c = await creerCommande(n);
  expect(c.state, 'her first charge times out').toBe('payment_failed');
  const a = (await jusqua(
    c.orderId,
    (x) => x.release?.status === 'delivered' && (x.holdRelease?.attempts ?? 0) >= 1,
  )) as AuditAttempts;
  const premier = a.attempts?.[0]?.attemptId;
  expect(typeof premier, JSON.stringify(a.attempts)).toBe('string');
  expect(a.holdRelease, 'the unit release waits on the closed door').toMatchObject({
    status: 'pending',
    commandId: `hrel-${premier}`,
    reservationId: c.firstReservationId,
  });
  // Her slot is free again, so she can hold a fresh one for her retry.
  const b = await reserver(c.quoteId, c.holderRef, `cmd-fresh-${n}`);
  expect(b.status, JSON.stringify(b.body)).toBe(200);
  expect(b.body.reservationId).not.toBe(c.firstReservationId);
  return { ...c, premier: premier as string };
}

describe('a failure that is not accepted never replaces a release still waiting', () => {
  it('her retry times out too: the unit release still names her FIRST attempt and its hold', async () => {
    releaseEnPanne = true;
    try {
      const c = await premierEchecEnAttente('lg01');
      const retry = await retenter(c.quoteId, c.holderRef, 'cmd-order-lg01-retry');
      const apres = (await audit(c.orderId)) as AuditAttempts;
      expect(apres.attempts?.length, 'the retry was a second attempt').toBe(2);
      expect(apres.holdRelease, `the waiting release was not replaced (retry ${retry.status} ${JSON.stringify(retry.body)})`).toMatchObject({
        status: 'pending',
        commandId: `hrel-${c.premier}`,
        reservationId: c.firstReservationId,
      });
    } finally {
      releaseEnPanne = false;
    }
  }, 30_000);

  it('Boutik+ refuses the unit at her retry: the unit release still names her FIRST attempt and its hold', async () => {
    releaseEnPanne = true;
    try {
      const c = await premierEchecEnAttente('lg02');
      (porte.horsVente ??= new Map()).set(PV, 'product_not_active');
      let retry: Awaited<ReturnType<typeof retenter>>;
      try {
        retry = await retenter(c.quoteId, c.holderRef, 'cmd-order-lg02-retry');
      } finally {
        porte.horsVente.delete(PV);
      }
      const apres = await audit(c.orderId);
      expect(apres.holdRelease, `the waiting release was not replaced (retry ${retry.status} ${JSON.stringify(retry.body)})`).toMatchObject({
        status: 'pending',
        commandId: `hrel-${c.premier}`,
        reservationId: c.firstReservationId,
      });
    } finally {
      releaseEnPanne = false;
    }
  }, 30_000);
});
