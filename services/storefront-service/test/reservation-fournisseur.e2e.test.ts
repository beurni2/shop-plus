import { rmSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { seance, boutiqueDe } from './seance';
import { offerDouble, porteRegle, regleWorker, safeJson, type PorteBoutik } from './regle-helpers';

/**
 * ═══ B5.1 (RESERVATION-FOURNISSEUR-1) — THE CALLING SIDE, on the REAL Worker ═══
 *
 * Founder ruling 2026-09-17: « private door »; founder card 2026-12-02
 * (PAYER-TIENT-1): « Hold it when payment starts ». When a buyer's ORDER
 * starts her payment, this Worker asks Boutik+ for ONE unit under the
 * reservation id she holds, over the confirmed-order wire's own binding and
 * credential, before any charge; a reserve asks for nothing. A payment that
 * fails gives the unit back through a durable row on the order's alarm.
 *
 * THE DOUBLE IS CONTRACT-CERTIFIED to the real door
 * (`boutik-plus/services/offer-service/test/stock-hold.e2e.test.ts`): every
 * answer it emits is a shape that suite asserts on real workerd. And it
 * RECORDS: the proof here is the bytes that left this Worker — the road, the
 * credential, the ids — never the presence of a port.
 */

const INTAKE_SECRET = 'test-intake-secret-0001';
const PV = 'pv-rr-1';
const T0 = '2026-09-18T08:00:00.000Z';

const porte: PorteBoutik = {
  supplier: false,
  refusals: 0,
  stock: new Map([[PV, 5]]),
  holds: new Map(),
  holdCalls: [],
  intakeSecret: INTAKE_SECRET,
};
const { mf, persist } = regleWorker({
  persistPrefix: 'reservation-fournisseur-',
  bindings: {
    PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNInitiates: 1 }),
    FULFILLMENT_WRITE_SECRET: INTAKE_SECRET,
  },
  offer: offerDouble(porte),
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});
const { audit, jusqua, creerCommande, reserver, retenter } = porteRegle(mf);

const calls = () => porte.holdCalls ?? [];
const holdsOf = () => calls().filter((c) => c.road === 'hold');
const releasesOf = () => calls().filter((c) => c.road === 'release');
/** Her order's unit release has been tried at least once, so it never lands inside the next case's count. */
const releaseEssayee = (orderId: string) => jusqua(orderId, (x) => x.holdRelease == null || x.holdRelease.attempts >= 1);

/** A shop + listing + quote, WITHOUT reserving — for the refusal cases. */
async function quoteSeule(n: string): Promise<{ quoteId: string; holderRef: string }> {
  const S = await seance(mf, `rf${n}`);
  const B = boutiqueDe(S, 'RFOUR');
  const created = await mf.dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-rf-${n}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique du fondateur', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-rf-${n}`, at: T0,
    }),
  });
  // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
  await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${await created.text()}`);
  const pub = await mf.dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-rf-${n}`, listingId: `lst-${B.id}-${PV}`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: PV, offerVersion: 'ov-rr-1',
      markup: 1_500, correlationId: `corr-rf-${n}`, at: T0,
    }),
  });
  if ((safeJson(await pub.text()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await mf.dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: PV, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: `rk-rf-${n}-${'x'.repeat(12)}`,
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string };
  if (typeof quote.quoteId !== 'string') throw new Error(`setup: quote ${quoteRes.status}`);
  return { quoteId: quote.quoteId, holderRef: `holder-rf-${n}` };
}

describe('RESERVATION-FOURNISSEUR-1 — her order holds the unit on Boutik+', () => {
  it('a reserve knocks nothing; her ORDER knocks the hold door with the intake credential, the product, the reservation id she holds and the order id', async () => {
    const { quoteId, holderRef } = await quoteSeule('0001');
    const avant = holdsOf().length;
    const r = await reserver(quoteId, holderRef, 'cmd-rf-01');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.status).toBe('reserved');
    expect(holdsOf().length - avant, 'the reserve knocks nothing').toBe(0);
    const c = await retenter(quoteId, holderRef, 'cmd-rf-01-order');
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    const knocks = holdsOf().slice(avant);
    expect(knocks).toHaveLength(1);
    expect(knocks[0]!.auth).toBe(`Bearer ${INTAKE_SECRET}`);
    expect(knocks[0]!.body).toEqual({ productVersionId: PV, reservationId: r.body.reservationId, orderId: `ord-${quoteId}` });
    // The producer HELD it: the release this order's timed-out charge earns
    // (PAYMENT_SANDBOX_BEHAVIOR) finds the unit and gives it back — `released`,
    // never `idempotent`.
    const a = await jusqua(`ord-${quoteId}`, (x) => x.holdRelease?.status === 'delivered');
    expect(a.holdRelease).toMatchObject({ reservationId: r.body.reservationId, answer: { status: 'released', httpStatus: 200 } });
    // a replay of the SAME order command answers the same order and knocks nothing more
    const again = await retenter(quoteId, holderRef, 'cmd-rf-01-order');
    expect(again.status).toBe(200);
    expect(holdsOf().length - avant).toBe(1);
  });

  it('the producer REFUSES at her order (nobody’s unit left) ⇒ 422 out_of_stock, nothing charged, and the slot she held is FREED — a later reserve on the same quote succeeds', async () => {
    const { quoteId, holderRef } = await quoteSeule('0002');
    const orderId = `ord-${quoteId}`;
    const r = await reserver(quoteId, holderRef, 'cmd-rf-02a');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const tenus = porte.holds!.size;
    porte.stock!.set(PV, 0);
    try {
      const c = await retenter(quoteId, holderRef, 'cmd-rf-02-order');
      expect(c.status, JSON.stringify(c.body)).toBe(422);
      expect(c.body['error']).toBe('out_of_stock');
      expect(porte.holds!.size, 'nothing held on the producer').toBe(tenus);
      const a = (await audit(orderId)) as Awaited<ReturnType<typeof audit>> & { attempts?: { outcome: string; collectRef?: string }[] };
      expect(a.state).toBe('payment_failed');
      expect(a.attempts?.map((x) => [x.outcome, x.collectRef]), 'never sent to the provider').toEqual([['pending', undefined]]);
    } finally {
      porte.stock!.set(PV, 5);
      await releaseEssayee(orderId);
    }
    // THE SLOT WAS RELEASED: a fresh command on the same quote reserves anew.
    // Had the slot stayed held, the vault would answer 409 already_reserved.
    const libere = await jusqua(orderId, (x) => x.release?.status === 'delivered');
    expect(libere.release).toMatchObject({ status: 'delivered', reservationId: r.body.reservationId });
    const back = await reserver(quoteId, holderRef, 'cmd-rf-02b');
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.status).toBe('reserved');
    expect(porte.holds!.size, 'and that reserve holds nothing either').toBe(tenus);
  });

  it('the producer’s SILENCE at her order (an outage on the hold door) never blocks the sale — the charge goes out as before', async () => {
    const { quoteId, holderRef } = await quoteSeule('0003');
    const r = await reserver(quoteId, holderRef, 'cmd-rf-03');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const avant = holdsOf().length;
    porte.holdOutage = true;
    try {
      const c = await retenter(quoteId, holderRef, 'cmd-rf-03-order');
      expect(c.status, JSON.stringify(c.body)).toBe(200);
    } finally {
      porte.holdOutage = false;
      await releaseEssayee(`ord-${quoteId}`);
    }
    expect(holdsOf().slice(avant).map((h) => h.body['reservationId']), 'her order knocked, and met silence').toEqual([r.body.reservationId]);
    const a = (await audit(`ord-${quoteId}`)) as Awaited<ReturnType<typeof audit>> & { attempts?: { outcome: string }[] };
    expect(a.attempts?.map((x) => x.outcome), 'the provider was asked (its first charge times out in this file)').toEqual(['timeout']);
  });

  it('a PAYMENT FAILURE gives the unit back: the order’s ninth wire delivers the release, naming the hold, with the credential; the producer no longer holds it', async () => {
    const before = releasesOf().length;
    const c = await creerCommande('0004');
    expect(c.state, 'the first charge times out (PAYMENT_SANDBOX_BEHAVIOR)').toBe('payment_failed');
    // Held at her order: the producer was ASKED to hold this reservation. Its
    // live map is not read here — the release wire may already have run on a
    // slow runner (ci 696 went red on exactly that race), and the release
    // itself is asserted below.
    expect(holdsOf().some((h) => h.body['reservationId'] === c.firstReservationId), 'held at her order').toBe(true);
    const a = await jusqua(c.orderId, (x) => x.holdRelease?.status === 'delivered');
    expect(a.holdRelease).toMatchObject({
      status: 'delivered',
      commandId: expect.stringMatching(/^hrel-/),
      productVersionId: PV,
      reservationId: c.firstReservationId,
      answer: { status: 'released', httpStatus: 200 },
    });
    const rel = releasesOf().slice(before);
    expect(rel).toHaveLength(1);
    expect(rel[0]!.auth).toBe(`Bearer ${INTAKE_SECRET}`);
    expect(rel[0]!.body).toEqual({ productVersionId: PV, reservationId: c.firstReservationId, reason: 'payment_failed' });
    expect(porte.holds!.has(`${PV}|${c.firstReservationId}`), 'the unit is back').toBe(false);
    // …and the slot's own release (RESERVATION-REGLE) delivered beside it
    expect((await audit(c.orderId)).release?.status).toBe('delivered');
  });
});
