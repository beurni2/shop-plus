import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PackageLostEventSchema, PlatformEventSchema } from '@platform/contracts';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, seance, boutiqueDe } from './seance';
import { composeSandboxRefund } from '../../../scripts/sandbox-payment-confirm.mjs';
import { arriveeALaPorte } from './arrivee';

/**
 * ═══ PORTE-CUSTODY part B — the door leg's provider truth reaches custody ═══
 *
 * ACCES-ARME-2 (2026-09-05): the shared write key is retired. The shop each
 * door order rides on is seated through `seance()` — signup → the founder
 * mints on key C → admission — and created with HER session bearer; her
 * `resellerId` is the id the book minted, never one this file chose.
 *
 * When `payment.door_leg_confirmed.v1` arrives on a pay-at-door order, Shop+
 * must FORWARD the provider truth to custody, at-least-once, or custody's
 * SE-I11 gate (« custody→customer ONLY after provider-confirmed door
 * payment ») never opens and the rider's drop refuses forever.
 *
 * The walk is the buyer's own — storefront → listing → DOOR quote → reserve →
 * order (with contact, §6.4 ladder clean) → checkout webhook → DOOR webhook —
 * on the REAL combined Worker bundle, so nothing here is politely constructed.
 * The webhook bytes are the frozen vault's certified mock, never hand-written.
 *
 * THE FIXED CONTRACT (custody's side is built concurrently against these
 * exact bytes): POST `${custody}/produce-shop/door-signal`, Bearer = the SAME
 * SHOP_ARM_SECRET the arm wire presents, body `{orderId, command_id, event}`
 * with the event FORWARDED VERBATIM (never re-minted, never re-actored) and
 * `command_id = door-signal-${the event's own envelope.command_id}-a${attempt}`
 * — PER-ATTEMPT (custody commits and replays every outcome per outer id, so a
 * frozen id could never re-judge `door_signal_not_awaited` after the accord;
 * the spine's true idempotency keys on the event's own envelope id). Custody
 * answers 200 `{ok:true, duplicate}` or 409 `{ok:false, reason}`; 2xx and
 * the three named 409 verdicts are DELIVERED (`producer_actor_mismatch` and
 * `door_signal_invalid` on the event, and the settled-course terminal
 * `door_signal_course_settled`); every other 409 — `door_signal_not_awaited`,
 * `order_not_open`, a file in quarantine — keeps carrying; everything else
 * retries.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'porte-custody-'));
const T0 = '2026-08-12T08:00:00.000Z';

const WEBHOOK_SECRET = 'test-payment-webhook-secret-pc001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-pc001';
const PROGRESS_SECRET = 'test-progress-write-secret-pc001';
const ARM_SECRET = 'test-shop-arm-secret-pc001';
const signed = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' };

/** The arm fact's kind, assembled at runtime — the standing exposure-gate idiom. */
const ARM_KIND = ['buyer', 'drop', 'code'].join('_');

/** Verified tier, so a §6.1-eligible DOOR quote is constructible at all.
 *  §5.4 baseline: B 10 000 · C 1 000 · M 1 500 · D 1 000 ⇒ paid now 1 000 (D),
 *  due at the door 11 500 (B + M). */
const SUPPLY = [
  {
    productVersionId: 'pv-pc-1',
    offerVersion: 'ov-pc-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 9,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

/**
 * ═══ THE CUSTODY DOOR-SIGNAL DOUBLE — CONTRACT-CERTIFIED, AND ITS BOUNDS ═══
 *
 * NEVER KINDER THAN THE REAL DOOR (sera: custody-spine.ts
 * `consumeDoorPaidSignal` + the `/produce-shop/*` router gate), in this order,
 * which is the spine's own:
 *
 *  · `down` knob ⇒ 500 — an outage, which the wire must retry.
 *  · Bearer must equal the arm secret or 401 (the produce-shop router's gate;
 *    401 is neither 2xx nor 409, so the wire must retry it too).
 *  · The body is EXACTLY `{orderId, command_id, event}` — three keys,
 *    non-empty strings for the ids; anything else is 400 (a command-log door
 *    refuses a body it cannot read; a malformed forward is a producer bug,
 *    retried loudly into both logs).
 *  · The event must parse as canon `PlatformEvent` NAMED
 *    `payment.door_leg_confirmed.v1`, else 409 `door_signal_invalid`.
 *  · The producer actor must be of the payment-provider class — here the
 *    `payment-provider:` namespace, the class the certified provider mock
 *    emits under and the class custody's actor-provenance registry names for
 *    this event — else 409 `producer_actor_mismatch`. Custody verifies this
 *    ITSELF, which is why the wire must forward verbatim and never re-actor.
 *  · A REPLAYED `command_id` absorbs: 200 `{ok:true, duplicate:true}` — a
 *    redelivery never advances anything twice.
 *  · An order custody is NOT AWAITING a door signal for (the `awaitingDoor`
 *    knob stands in for: Option-B task, door inspection accepted, not yet
 *    confirmed) refuses 409 `door_signal_not_awaited` — driven out of order,
 *    the double says no, exactly as the real spine does.
 *  · An order whose course custody SETTLED — refused home by a valid
 *    rejection or an opened return (the `settledDoorOrders` knob) — refuses
 *    409 `door_signal_course_settled`, the E2 TERMINAL: the real spine
 *    answers it by name (raising its own refund-feedstock alert on that
 *    side) so this at-least-once sender can stop. A settled order is never
 *    also awaiting — tests move an order from one knob to the other, as the
 *    real course does.
 *  · An order whose custody file Séra has not opened yet (the `sansDossier`
 *    knob) answers 409 `order_not_open` at this door AND at the arm door,
 *    after the Bearer and the body and before any judgment or replay, and
 *    nothing is recorded — sera main ac771f6, custody-do.ts:2520-2522, the
 *    object's own guard ahead of every produce-shop route.
 *  · An order whose custody file the object holds in QUARANTINE (the
 *    `quarantaine` knob: its integrity check failed — the replay diverged,
 *    the chain or the command log does not match its head) answers 409
 *    `replay_diverged` at this door AND at the arm door, after the Bearer
 *    and the body and before anything else, and nothing is recorded — sera
 *    1c38ca1, custody-do.ts:1097-1129 (`checkIntegrity`, which names
 *    `replay_diverged` beside `chain_tampered`, `command_log_tampered`,
 *    `head_missing_for_existing_record` and
 *    `existing_command_log_without_chain`) and :2283-2309 (the object
 *    answers any of them, or `chain_does_not_name_this_object`, as a 409
 *    ahead of every route, the « order not open » guard included). The
 *    founder repairs the file; the same order is served again after.
 *  · `dropDoor` answers the drop's door-payment gate on an Option-B file and
 *    nothing else (custody-spine.ts:584-588, answered as custody-do.ts
 *    :3178-3182): 409 `door_payment_not_confirmed` until this door has
 *    ACCEPTED a signal for the order, then 200 `custody_with_customer`. The
 *    code, the delivery evidence and the inspection are not played by it;
 *    `awaitingDoor` already stands for the inspection.
 *
 * WHAT IT MAY NEVER CLAIM: nothing about custody's ledger, seals, or the
 * rider — only this door's answers. It stores no amount (SE-I09).
 */
let custodyDoorRespond: 'ok' | 'down' | 'actor_mismatch' = 'ok';
const awaitingDoor = new Set<string>();
const settledDoorOrders = new Set<string>();
/** EVERY judged command's outcome, replayed VERBATIM on a reused id — the
 * real custody-do commits refusals too (verifier BLOCKER, proven on the
 * bundle): a repeated command_id never re-judges the world. Fresh judgment
 * needs a fresh outer id, which is exactly the wire's per-attempt mint. */
const judgedDoorCommands = new Map<string, { status: number; payload: Record<string, unknown> }>();
/** Orders whose custody file Séra has not opened yet. */
const sansDossier = new Set<string>();
/** Orders whose custody file the object holds in quarantine (bounds above). */
const quarantaine = new Set<string>();
const dossierEnQuarantaine = { status: 409, payload: { ok: false, reason: 'replay_diverged' } as Record<string, unknown> };
/** Orders whose door payment this door has accepted — custody's own « paid at the door ». */
const payeALaPorte = new Set<string>();
const dossierFerme = { status: 409, payload: { ok: false, reason: 'order_not_open' } as Record<string, unknown> };

/** The drop's door-payment gate, as the real door answers it (bounds above). */
function dropDoor(orderId: string): { status: number; payload: Record<string, unknown> } {
  if (sansDossier.has(orderId)) return dossierFerme;
  if (!payeALaPorte.has(orderId)) return { status: 409, payload: { ok: false, reason: 'door_payment_not_confirmed' } };
  return { status: 200, payload: { ok: true, status: 'custody_with_customer' } };
}

function doorSignalDoor(
  auth: string | null,
  body: Record<string, unknown> | null,
): { status: number; payload: unknown } {
  if (custodyDoorRespond === 'down') return { status: 500, payload: { ok: false } };
  if (auth !== `Bearer ${ARM_SECRET}`) return { status: 401, payload: { error: 'unauthorized' } };
  // Forced permanent verdict — stands in for any event-verdict 409 the real
  // door could mint that this double's own checks cannot reach through the
  // verbatim wire (order-do pre-validates name/schema before arming).
  if (custodyDoorRespond === 'actor_mismatch') {
    return { status: 409, payload: { ok: false, reason: 'producer_actor_mismatch' } };
  }
  if (
    body === null ||
    Object.keys(body).sort().join(',') !== 'command_id,event,orderId' ||
    typeof body['orderId'] !== 'string' || body['orderId'] === '' ||
    typeof body['command_id'] !== 'string' || body['command_id'] === ''
  ) {
    return { status: 400, payload: { ok: false, reason: 'malformed' } };
  }
  // A file in quarantine answers before anything else on the object, and records nothing.
  if (quarantaine.has(body['orderId'])) return dossierEnQuarantaine;
  // No file, no door: answered before the event is judged, and not recorded.
  if (sansDossier.has(body['orderId'])) return dossierFerme;
  const parsed = PlatformEventSchema.safeParse(body['event']);
  if (!parsed.success || parsed.data.name !== 'payment.door_leg_confirmed.v1') {
    return { status: 409, payload: { ok: false, reason: 'door_signal_invalid' } };
  }
  // EXACT, like the real registry's entry — a prefix here was kinder than
  // custody ('payment-provider:evil' must refuse).
  if (parsed.data.envelope.actor !== 'payment-provider:sandbox') {
    return { status: 409, payload: { ok: false, reason: 'producer_actor_mismatch' } };
  }
  const commandId = body['command_id'];
  const prior = judgedDoorCommands.get(commandId);
  if (prior !== undefined) {
    return { status: prior.status, payload: { ...prior.payload, duplicate: true } };
  }
  const judged = settledDoorOrders.has(body['orderId'])
    ? { status: 409, payload: { ok: false, reason: 'door_signal_course_settled' } as Record<string, unknown> }
    : !awaitingDoor.has(body['orderId'])
      ? { status: 409, payload: { ok: false, reason: 'door_signal_not_awaited' } as Record<string, unknown> }
      : { status: 200, payload: { ok: true, duplicate: false } as Record<string, unknown> };
  judgedDoorCommands.set(commandId, judged);
  if (judged.status === 200) payeALaPorte.add(body['orderId']);
  return judged;
}

/** Every door-signal POST custody's door received over the WIRE, verbatim. */
const doorPosts: { auth: string | null; body: Record<string, unknown> | null; status: number }[] = [];

let mf: Miniflare;

function makeMf(persistDir: string, knobs: Record<string, string> = {}): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persistDir,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET,
      // F-30 — the door-attempt ceiling's lower-only knob, when a walk needs it.
      ...knobs,
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        // The boutik intakes answer ok so the sibling wires drain quietly;
        // they are not under test here (ORDER-PAID-WIRE / BOUTIK-SUIVI own them).
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
          return Response.json({ ok: true, status: 'registered' });
        }
        if (request.method === 'POST' && path === '/fulfillment/delivered') {
          return Response.json({ ok: true, status: 'delivered' });
        }
        const single = /^\/supply-projection\/([^/]+)$/.exec(path);
        if (single) {
          const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
          if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
          return Response.json({ version: 1, asOf: new Date().toISOString(), value });
        }
        return Response.json({ status: 'not_found' }, { status: 404 });
      },
      CUSTODY: async (request: Request) => {
        const path = new URL(request.url).pathname;
        // The ARM door, certified in vrai-suivi.e2e.test.ts where it is under
        // test; here it answers so the fourth wire drains quietly beside the
        // fifth. Same bounds: the Bearer, the four exact keys, the closed kind.
        if (request.method === 'POST' && path === '/produce-shop/secrets/arm') {
          const auth = request.headers.get('Authorization');
          const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
          if (auth !== `Bearer ${ARM_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
          if (
            body === null ||
            Object.keys(body).sort().join(',') !== 'command_id,kind,orderId,secret' ||
            body['kind'] !== ARM_KIND ||
            typeof body['secret'] !== 'string' || !/^\d{6}$/.test(body['secret'] as string)
          ) {
            return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
          }
          if (quarantaine.has(String(body['orderId']))) return Response.json(dossierEnQuarantaine.payload, { status: dossierEnQuarantaine.status });
          if (sansDossier.has(String(body['orderId']))) return Response.json(dossierFerme.payload, { status: dossierFerme.status });
          return Response.json({ ok: true, status: 'armed', kind: body['kind'] });
        }
        if (request.method === 'POST' && path === '/produce-shop/door-signal') {
          const auth = request.headers.get('Authorization');
          const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
          const answer = doorSignalDoor(auth, body);
          doorPosts.push({ auth, body, status: answer.status });
          return Response.json(answer.payload, { status: answer.status });
        }
        return Response.json({ status: 'not_found' }, { status: 404 });
      },
    },
  });
}

beforeAll(() => {
  mf = makeMf(persist);
});

afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try { return JSON.parse(text) as Record<string, unknown>; } catch { return {}; }
}

let keySeq = 0;
const freshKey = (): string => `rk-pc-${String((keySeq += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

const CONTACT = { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'près du marché' };

/** The buyer's road to a CREATED pay-at-door order, over the public routes. */
async function createdDoorOrder(n: string): Promise<{ orderId: string; quoteId: string; buyerRef: string }> {
  const S = await seance(mf, `pc${n}`);
  const B = boutiqueDe(S, 'PC');
  const created = await mf.dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${n}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique du fondateur', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-pc-${n}`, at: T0,
    }),
  });
  // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
  await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status}`);
  const pub = await mf.dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-pc-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-pc-1', offerVersion: 'ov-pc-1',
      markup: 1_500, correlationId: `corr-pc-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await mf.dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-pc-1', paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR',
      zoneTo: 'Ouagadougou', attributionResellerId: S.accountId, requestKey: freshKey(),
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string };
  if (typeof quote.quoteId !== 'string') throw new Error(`setup: door quote ${quoteRes.status}`);
  const held = await mf.dispatchFetch(
    `http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` }) },
  );
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
  const ordered = await mf.dispatchFetch('http://c/checkout/order', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
      contact: CONTACT,
    }),
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${await ordered.text()}`);
  const createJson = safeJson(await ordered.text());
  jetons.set(`ord-${quote.quoteId}`, String(createJson['buyerRef']));
  return { orderId: `ord-${quote.quoteId}`, quoteId: quote.quoteId, buyerRef: createJson['buyerRef'] as string };
}

/** A CHECKOUT-leg webhook (D = 1 000) built by the frozen vault's certified mock. */
function checkoutWebhookEvent(orderId: string, attemptId: string): unknown {
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId, paymentAttemptId: attemptId, amount: 1_000,
    correlationId: `corr-${orderId}`, requestedAtIso: T0,
  });
  return provider.webhookDeliveryPlan()[0]!.event;
}

/** A DOOR-leg webhook (B + M = 11 500) from the same certified mock. */
function doorWebhookEvent(orderId: string, attemptId: string): unknown {
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId, paymentAttemptId: attemptId, amount: 11_500,
    correlationId: `corr-${orderId}`, requestedAtIso: T0, legType: 'door',
  });
  const plan = provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1');
  if (plan === undefined) throw new Error('the certified mock emitted no door event');
  return plan.event;
}

async function postWebhook(path: string, event: unknown) {
  const res = await mf.dispatchFetch(`http://c${path}`, {
    method: 'POST', headers: signed, body: JSON.stringify(event),
  });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

/** NB-3 (E2) — the per-leg provider keys off the order's own record: a genuine
 *  webhook names its leg's key, so the suite reads it rather than fabricating. */
async function legKeyOf(orderId: string, leg: 'checkout' | 'door'): Promise<string> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit');
  const record = (await res.json()) as { legKeys?: Record<string, string> };
  const key = record.legKeys?.[leg];
  if (key === undefined) throw new Error(`no ${leg} leg key on ${orderId}`);
  return key;
}

/** The buyer ASKS for the door collection — the real road that mints the door
 *  leg's key. NB-3 refuses a door webhook for a charge never initiated, so
 *  every door confirmation in this suite now walks this first. */
async function porteDemandee(orderId: string, n: string): Promise<void> {
  await arriveeALaPorte(mf, orderId);
  const res = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}/door-charge`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ holderRef: `holder-${n}`, commandId: `cmd-door-${n}` }),
  });
  if (res.status !== 200) throw new Error(`setup: door-charge ${res.status} ${await res.text()}`);
}

/** shop → door order → confirmed (checkout leg paid): the door leg now `due`. */
async function confirmedDoorOrder(n: string): Promise<{ orderId: string; buyerRef: string }> {
  const o = await createdDoorOrder(n);
  const paid = await postWebhook(
    '/checkout/webhook/payment',
    checkoutWebhookEvent(o.orderId, await legKeyOf(o.orderId, 'checkout')),
  );
  if (paid.status !== 200) throw new Error(`setup: checkout webhook ${paid.status} ${paid.text}`);
  return o;
}

/** confirmed + door collection asked: the door webhook that names the real charge. */
async function trueDoorEvent(orderId: string): Promise<unknown> {
  return doorWebhookEvent(orderId, await legKeyOf(orderId, 'door'));
}

/** Séra's arrival fact, over the PROGRESS_WRITE_SECRET-gated transit intake. */
async function transitArrivee(orderId: string, asOf: string) {
  const res = await mf.dispatchFetch('http://c/fulfillment/transit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
    body: JSON.stringify({ orderId, stage: 'arrivee', asOf }),
  });
  return { status: res.status, text: await res.text() };
}

/** The buyer's remise read, over the public route, with her order token. */
async function remiseRead(orderId: string, jeton: string) {
  const res = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}/remise`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${jeton}` },
  });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

async function vue(orderId: string) {
  const res = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}`, saVue(orderId));
  return safeJson(await res.text());
}

async function outboxOf(orderId: string) {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/outbox');
  return safeJson(await res.text()) as {
    doorSignal?: { status?: string; attempts?: number; outcome?: string; reason?: string; deliveredAt?: string };
  };
}

const doorPostsFor = (orderId: string) =>
  doorPosts.filter((p) => p.body?.['orderId'] === orderId);

async function waitForDoorPosts(orderId: string, n = 1, timeoutMs = 8_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (doorPostsFor(orderId).length < n && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function waitForDoorSignalDone(orderId: string, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  let box = await outboxOf(orderId);
  while (box.doorSignal?.status !== 'delivered' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
    box = await outboxOf(orderId);
  }
  return box;
}

/* ═══════════ the double itself, certified before anything rides it ═══════════ */

// The order view answers only its buyer: each read carries the token her
// create answered, kept here per order.
const jetons = new Map<string, string>();
const saVue = (orderId: string) => {
  const jeton = jetons.get(orderId);
  // A read of an order this file never created would pass on an empty 404.
  if (jeton === undefined) throw new Error(`no buyer token kept for ${orderId}`);
  return { headers: { Authorization: `Bearer ${jeton}` } };
};

describe('PORTE-CUSTODY — the custody double is certified: never kinder than the real door', () => {
  const okAuth = `Bearer ${ARM_SECRET}`;
  const bodyFor = (orderId: string, event: unknown, attempt = 0) => {
    const parsed = PlatformEventSchema.parse(event);
    return { orderId, command_id: `door-signal-${parsed.envelope.command_id}-a${attempt}`, event };
  };

  it('driven OUT OF ORDER (custody not awaiting) it refuses 409 door_signal_not_awaited', () => {
    const event = doorWebhookEvent('ord-cert-a', 'att-cert-a');
    const res = doorSignalDoor(okAuth, bodyFor('ord-cert-a', event));
    expect(res.status).toBe(409);
    expect(res.payload).toEqual({ ok: false, reason: 'door_signal_not_awaited' });
  });

  it('a REPLAYED command_id absorbs: {ok:true, duplicate:true} — even once no longer awaited', () => {
    awaitingDoor.add('ord-cert-b');
    const event = doorWebhookEvent('ord-cert-b', 'att-cert-b');
    const body = bodyFor('ord-cert-b', event);
    expect(doorSignalDoor(okAuth, body)).toEqual({ status: 200, payload: { ok: true, duplicate: false } });
    expect(doorSignalDoor(okAuth, body)).toEqual({ status: 200, payload: { ok: true, duplicate: true } });
    awaitingDoor.delete('ord-cert-b');
    // Still absorbed after the await window closed — the spine's own order.
    expect(doorSignalDoor(okAuth, body)).toEqual({ status: 200, payload: { ok: true, duplicate: true } });
  });

  it('a renamed event is 409 door_signal_invalid; a re-actored one 409 producer_actor_mismatch', () => {
    awaitingDoor.add('ord-cert-c');
    const event = doorWebhookEvent('ord-cert-c', 'att-cert-c') as {
      name: string; envelope: Record<string, unknown>; payload: unknown;
    };
    const renamed = { ...event, name: 'payment.checkout_leg_confirmed.v1' };
    expect(doorSignalDoor(okAuth, bodyFor('ord-cert-c', renamed)).status).toBe(409);
    expect(doorSignalDoor(okAuth, bodyFor('ord-cert-c', renamed)).payload).toMatchObject({ reason: 'door_signal_invalid' });
    // Re-actored: the exact temptation the verbatim law forbids — a forwarder
    // stamping ITS actor over the provider's would be refused by custody.
    const reactored = { ...event, envelope: { ...event.envelope, actor: 'storefront-service:checkout' } };
    expect(doorSignalDoor(okAuth, bodyFor('ord-cert-c', reactored)).payload).toMatchObject({ reason: 'producer_actor_mismatch' });
    awaitingDoor.delete('ord-cert-c');
  });

  it('a SETTLED course refuses 409 door_signal_course_settled — the terminal the real spine answers by name', () => {
    settledDoorOrders.add('ord-cert-e');
    const event = doorWebhookEvent('ord-cert-e', 'att-cert-e');
    const res = doorSignalDoor(okAuth, bodyFor('ord-cert-e', event));
    expect(res.status).toBe(409);
    expect(res.payload).toEqual({ ok: false, reason: 'door_signal_course_settled' });
    settledDoorOrders.delete('ord-cert-e');
  });

  it('the wrong Bearer is 401 and a malformed body 400 — both non-terminal for the wire', () => {
    const event = doorWebhookEvent('ord-cert-d', 'att-cert-d');
    expect(doorSignalDoor('Bearer pas-le-bon', bodyFor('ord-cert-d', event)).status).toBe(401);
    expect(doorSignalDoor(okAuth, null).status).toBe(400);
    expect(doorSignalDoor(okAuth, { orderId: 'ord-cert-d', event }).status).toBe(400);
    const extra = { ...bodyFor('ord-cert-d', event), amount: 11_500 };
    expect(doorSignalDoor(okAuth, extra).status).toBe(400);
  });

  it('no custody file yet: 409 order_not_open before the event is judged, nothing recorded — the same id is judged afresh once the file opens', () => {
    sansDossier.add('ord-cert-f');
    awaitingDoor.add('ord-cert-f');
    const body = bodyFor('ord-cert-f', doorWebhookEvent('ord-cert-f', 'att-cert-f'));
    expect(doorSignalDoor(okAuth, body)).toEqual({ status: 409, payload: { ok: false, reason: 'order_not_open' } });
    // Before the event is judged: even a renamed event meets the closed file first.
    const renamed = { ...(body.event as Record<string, unknown>), name: 'payment.checkout_leg_confirmed.v1' };
    expect(doorSignalDoor(okAuth, { ...body, event: renamed }).payload).toMatchObject({ reason: 'order_not_open' });
    // After the Bearer and the body: those keep their own answers.
    expect(doorSignalDoor('Bearer pas-le-bon', body).status).toBe(401);
    expect(doorSignalDoor(okAuth, { orderId: 'ord-cert-f' }).status).toBe(400);
    sansDossier.delete('ord-cert-f');
    expect(doorSignalDoor(okAuth, body), 'nothing was recorded under that id').toEqual({ status: 200, payload: { ok: true, duplicate: false } });
    awaitingDoor.delete('ord-cert-f');
  });

  it('the drop on an Option-B file refuses door_payment_not_confirmed until this door accepted her door payment', () => {
    expect(dropDoor('ord-cert-g')).toEqual({ status: 409, payload: { ok: false, reason: 'door_payment_not_confirmed' } });
    const body = bodyFor('ord-cert-g', doorWebhookEvent('ord-cert-g', 'att-cert-g'));
    expect(doorSignalDoor(okAuth, body).payload).toMatchObject({ reason: 'door_signal_not_awaited' });
    expect(dropDoor('ord-cert-g'), 'a refused signal pays nothing').toMatchObject({ status: 409 });
    awaitingDoor.add('ord-cert-g');
    expect(doorSignalDoor(okAuth, bodyFor('ord-cert-g', doorWebhookEvent('ord-cert-g', 'att-cert-g'), 1)).status).toBe(200);
    expect(dropDoor('ord-cert-g')).toEqual({ status: 200, payload: { ok: true, status: 'custody_with_customer' } });
    awaitingDoor.delete('ord-cert-g');
  });

  it('a file in quarantine: 409 replay_diverged before anything else on the object, nothing recorded — the same id is judged afresh once the file is repaired', () => {
    quarantaine.add('ord-cert-q');
    awaitingDoor.add('ord-cert-q');
    const body = bodyFor('ord-cert-q', doorWebhookEvent('ord-cert-q', 'att-cert-q'));
    expect(doorSignalDoor(okAuth, body)).toEqual({ status: 409, payload: { ok: false, reason: 'replay_diverged' } });
    // Before the event is judged: even a renamed event meets the quarantine first.
    const renamed = { ...(body.event as Record<string, unknown>), name: 'payment.checkout_leg_confirmed.v1' };
    expect(doorSignalDoor(okAuth, { ...body, event: renamed }).payload).toMatchObject({ reason: 'replay_diverged' });
    // After the Bearer and the body: those keep their own answers.
    expect(doorSignalDoor('Bearer pas-le-bon', body).status).toBe(401);
    expect(doorSignalDoor(okAuth, { orderId: 'ord-cert-q' }).status).toBe(400);
    quarantaine.delete('ord-cert-q');
    expect(doorSignalDoor(okAuth, body), 'nothing was recorded under that id').toEqual({ status: 200, payload: { ok: true, duplicate: false } });
    awaitingDoor.delete('ord-cert-q');
  });
});

/* ══════════════════ the wire, on the real Worker bundle ══════════════════ */

describe('PORTE-CUSTODY — the applied door webhook arms the wire and the alarm posts the contract bytes', () => {
  it('door confirmed → ONE POST {orderId, command_id, event} — Bearer, deterministic id, event VERBATIM', async () => {
    custodyDoorRespond = 'ok';
    const { orderId } = await confirmedDoorOrder('0001');
    awaitingDoor.add(orderId);
    await porteDemandee(orderId, '0001');
    const event = await trueDoorEvent(orderId);
    const applied = await postWebhook('/checkout/webhook/door', event);
    expect(applied.status, applied.text).toBe(200);
    expect(applied.json['doorLeg']).toBe('paid');

    await waitForDoorPosts(orderId);
    const posts = doorPostsFor(orderId);
    expect(posts, 'the signal must have been attempted at all').toHaveLength(1);
    const post = posts[0]!;
    expect(post.auth).toBe(`Bearer ${ARM_SECRET}`);
    expect(post.status, 'the certified double accepted it').toBe(200);
    // EXACTLY the contract keys — no amount, no extra field can ride this wire.
    expect(Object.keys(post.body!).sort()).toEqual(['command_id', 'event', 'orderId']);
    expect(post.body!['orderId']).toBe(orderId);
    // DETERMINISTIC command id, derived from the EVENT'S OWN envelope: a
    // redelivery replays at custody's command log instead of counting twice.
    const envelope = (event as { envelope: { command_id: string; actor: string } }).envelope;
    expect(post.body!['command_id']).toBe(`door-signal-${envelope.command_id}-a0`);
    // THE EVENT TRAVELS VERBATIM — same name, same envelope (actor included:
    // custody verifies the producer itself), same payload. Never re-minted.
    expect(post.body!['event']).toEqual(event);

    // …and the row records the delivery, durably, as ACCEPTED.
    const box = await waitForDoorSignalDone(orderId);
    expect(box.doorSignal?.status).toBe('delivered');
    expect(box.doorSignal?.outcome).toBe('accepted');
    expect(typeof box.doorSignal?.deliveredAt).toBe('string');
    awaitingDoor.delete(orderId);
  }, 60_000);

  it('a REDELIVERED door webhook is absorbed and arms NO second row — still exactly one POST', async () => {
    custodyDoorRespond = 'ok';
    const { orderId } = await confirmedDoorOrder('0002');
    awaitingDoor.add(orderId);
    await porteDemandee(orderId, '0002');
    const event = await trueDoorEvent(orderId);
    expect((await postWebhook('/checkout/webhook/door', event)).status).toBe(200);
    await waitForDoorPosts(orderId);
    await waitForDoorSignalDone(orderId);

    const again = await postWebhook('/checkout/webhook/door', event);
    expect(again.status).toBe(200);
    expect(again.json['status']).toBe('duplicate');
    await new Promise((r) => setTimeout(r, 400));
    // The spine absorbed it, so the outbox armed only on the newly-applied
    // branch: one POST ever, and the recorded row did not move.
    expect(doorPostsFor(orderId)).toHaveLength(1);
    const box = await outboxOf(orderId);
    expect(box.doorSignal?.status).toBe('delivered');
    expect(box.doorSignal?.attempts).toBe(1);
    awaitingDoor.delete(orderId);
  }, 60_000);

  it('custody DOWN: the row stays pending with attempts counted and the retry booked — the money path never notices', async () => {
    custodyDoorRespond = 'down';
    try {
      const { orderId } = await confirmedDoorOrder('0003');
      awaitingDoor.add(orderId);
      await porteDemandee(orderId, '0003');
      expect((await postWebhook('/checkout/webhook/door', await trueDoorEvent(orderId))).status).toBe(200);
      await waitForDoorPosts(orderId);
      const deadline = Date.now() + 5_000;
      let box = await outboxOf(orderId);
      while ((box.doorSignal?.attempts ?? 0) < 1 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 50));
        box = await outboxOf(orderId);
      }
      // A 500 is an outage, not an answer: pending, attempts counted, the next
      // alarm booked on the shared backoff (its instant is minutes away — the
      // STATE is the proof, the repo's standing precedent for these wires; the
      // schedule itself is outboxBackoffMs, proven by value in order-core).
      expect(box.doorSignal?.status, 'an unheard signal stays pending — never delivered').toBe('pending');
      expect(box.doorSignal?.attempts).toBeGreaterThanOrEqual(1);
      expect(box.doorSignal?.outcome).toBeUndefined();
      // The door leg itself is untouched — the wire is a relay, never a gate.
      expect((await vue(orderId))['doorLeg']).toBe('paid');
      awaitingDoor.delete(orderId);
    } finally {
      custodyDoorRespond = 'ok';
    }
  }, 60_000);

  it('custody says door_signal_not_awaited: the wire KEEPS CARRYING — she paid before the accord was noted, and the signal lands once it is', async () => {
    custodyDoorRespond = 'ok';
    const { orderId } = await confirmedDoorOrder('0004');
    // NOT in `awaitingDoor` — the genuinely reachable race: the buyer pays on
    // her page BEFORE the rider records her accord. `not_awaited` is custody's
    // STATE, not a verdict on the event — treating it as carriage complete
    // stranded the order forever (the provider never redelivers; custody
    // would await a signal nobody re-sends). The row must stay PENDING.
    await porteDemandee(orderId, '0004');
    const event0004 = await trueDoorEvent(orderId);
    expect((await postWebhook('/checkout/webhook/door', event0004)).status).toBe(200);
    await waitForDoorPosts(orderId);
    let box = await outboxOf(orderId);
    expect(box.doorSignal?.status).toBe('pending');
    expect(box.doorSignal?.outcome).toBeUndefined();
    expect(box.doorSignal?.attempts).toBe(1);

    // The rider records the accord — custody now awaits. The provider's
    // redelivery of the SAME webhook (its own at-least-once) trips the
    // duplicate-branch revival hook, so the retry fires now rather than on
    // the backoff rung — same command_id, and the signal lands.
    awaitingDoor.add(orderId);
    expect((await postWebhook('/checkout/webhook/door', event0004)).status).toBe(200);
    box = await waitForDoorSignalDone(orderId);
    expect(box.doorSignal?.status).toBe('delivered');
    expect(box.doorSignal?.outcome).toBe('accepted');
    const posts = doorPostsFor(orderId);
    expect(posts.length).toBeGreaterThanOrEqual(2);
    // FRESH outer id per attempt (custody replays a recorded 409 verbatim for
    // a reused id — the frozen id was the stranding); one shared base, and
    // the EVENT'S envelope id constant, which is what keeps custody's
    // consumption and alert idempotent across the re-judgments.
    const ids = posts.map((p) => String((p.body as Record<string, unknown>)['command_id']));
    expect(new Set(ids).size).toBeGreaterThanOrEqual(2);
    expect(new Set(ids.map((i) => i.replace(/-a\d+$/, ''))).size).toBe(1);
    expect(
      new Set(posts.map((p) => (PlatformEventSchema.parse((p.body as Record<string, unknown>)['event'])).envelope.command_id)).size,
    ).toBe(1);
    awaitingDoor.delete(orderId);
  }, 60_000);

  it('custody says door_signal_course_settled: she paid, then the course was refused home — TERMINAL, recorded with its reason, never re-posted', async () => {
    custodyDoorRespond = 'ok';
    const { orderId } = await confirmedDoorOrder('0008');
    // NOT in `awaitingDoor`: she paid before the accord was noted, so the
    // wire is carrying on `not_awaited` — exactly the 0004 race, until…
    await porteDemandee(orderId, '0008');
    const event0008 = await trueDoorEvent(orderId);
    expect((await postWebhook('/checkout/webhook/door', event0008)).status).toBe(200);
    await waitForDoorPosts(orderId);
    let box = await outboxOf(orderId);
    expect(box.doorSignal?.status).toBe('pending');

    // …the rider records her VALID refusal: custody settles the course home
    // and will never await this signal again. The provider's redelivery
    // trips the revival hook; custody answers the E2 terminal by name, and
    // the wire STOPS — refused, reason kept, nothing re-posted.
    settledDoorOrders.add(orderId);
    expect((await postWebhook('/checkout/webhook/door', event0008)).status).toBe(200);
    box = await waitForDoorSignalDone(orderId);
    expect(box.doorSignal?.status).toBe('delivered');
    expect(box.doorSignal?.outcome).toBe('refused');
    expect(box.doorSignal?.reason).toBe('door_signal_course_settled');
    const after = doorPostsFor(orderId).length;
    await new Promise((r) => setTimeout(r, 400));
    expect(doorPostsFor(orderId)).toHaveLength(after);
    // Shop+'s own record of the provider truth is untouched by custody's no
    // — the refund routing is E3's, fed by custody's alert on its side.
    expect((await vue(orderId))['doorLeg']).toBe('paid');
    settledDoorOrders.delete(orderId);
  }, 60_000);

  it("custody's verdict on the EVENT ITSELF is terminal: recorded as refused, reason kept, never re-posted", async () => {
    custodyDoorRespond = 'actor_mismatch';
    try {
      const { orderId } = await confirmedDoorOrder('0006');
      await porteDemandee(orderId, '0006');
      expect((await postWebhook('/checkout/webhook/door', await trueDoorEvent(orderId))).status).toBe(200);
      await waitForDoorPosts(orderId);
      const box = await waitForDoorSignalDone(orderId);
      expect(box.doorSignal?.status).toBe('delivered');
      expect(box.doorSignal?.outcome).toBe('refused');
      expect(box.doorSignal?.reason).toBe('producer_actor_mismatch');
      expect(box.doorSignal?.attempts).toBe(1);
      // Terminal: custody judged the event itself (and raised its own
      // reconciliation alert on that side) — no further POST arrives.
      await new Promise((r) => setTimeout(r, 400));
      expect(doorPostsFor(orderId)).toHaveLength(1);
      // …and Shop+'s own spine is untouched by custody's no.
      expect((await vue(orderId))['doorLeg']).toBe('paid');
    } finally {
      custodyDoorRespond = 'ok';
    }
  }, 60_000);

  it('a MEGABYTE command_id on the door event is refused BY NAME before anything is applied or armed', async () => {
    const { orderId } = await confirmedDoorOrder('0005');
    await porteDemandee(orderId, '0005');
    const event = (await trueDoorEvent(orderId)) as { envelope: { command_id: string } };
    event.envelope.command_id = 'x'.repeat(1_048_576);
    const res = await postWebhook('/checkout/webhook/door', event);
    expect(res.status).toBe(422);
    expect(res.json['error']).toBe('envelope_field_too_long');
    const box = await outboxOf(orderId);
    expect(box.doorSignal, 'nothing armed for a refused event').toBeUndefined();
    // The order is untouched: a NORMAL door webhook still lands afterwards.
    awaitingDoor.add(orderId);
    const ok = await postWebhook('/checkout/webhook/door', await trueDoorEvent(orderId));
    expect(ok.status, ok.text).toBe(200);
    awaitingDoor.delete(orderId);
  }, 60_000);
});

/* ═══ the stranded row is recovered, never abandoned (call-site pins) ═══ */

describe('PORTE-CUSTODY — crash-window recovery, held to the standing call-site-pin standard', () => {
  /**
   * ⚠ WHY THESE ARE CALL-SITE PINS AND NOT DRIVEN CASES — the same argument
   * the VRAI-SUIVI and BOUTIK-SUIVI pins carry verbatim: the stranded state
   * is « pending outbox, NO alarm », reachable only by a crash in the narrow
   * window between the batch put and `setAlarm`, which no test can produce
   * from outside the object. The four older wires' hooks are held to exactly
   * this standard. Every anchor is asserted found before it is used — an
   * anchor that did not match proves nothing.
   */
  const src = readFileSync(
    join(import.meta.dirname, '..', 'worker', 'order-do.ts'),
    'utf8',
  );
  const anchored = (needle: string): number => {
    const at = src.indexOf(needle);
    expect(at, `anchor not found: ${needle}`).toBeGreaterThan(-1);
    return at;
  };

  it('the row enters the SAME atomic batch as the door log append', () => {
    const rowAt = anchored('[DOOR_SIGNAL_KEY]: {');
    const putStart = src.lastIndexOf('await this.state.storage.put({', rowAt);
    expect(putStart, 'the row is written inside a batch put').toBeGreaterThan(-1);
    const batch = src.slice(putStart, src.indexOf('});', putStart));
    expect(batch).toContain('[LOG_KEY]: [...log, input]');
    expect(batch).toContain('[DOOR_SIGNAL_KEY]: {');
  });

  it('the checkout-webhook recovery hook covers the FIFTH wire', () => {
    const hook = src.slice(anchored('const stranded = await this.state.storage.get'));
    const guard = hook.slice(0, hook.indexOf('setAlarm'));
    expect(guard).toContain('DOOR_SIGNAL_KEY');
    expect(guard).toContain("strandedPorte?.status === 'pending'");
  });

  it('a REDELIVERED door webhook re-arms a stranded pending row', () => {
    // The `strandedPorte` read exists at THREE sites (checkout hook,
    // eligibility hook, door hook) — anchor on the DOOR branch's own
    // distinctive comment so this pin cannot be satisfied by the wrong site.
    const hookAt = anchored('the redelivery IS a recovery hook for a');
    const branch = src.slice(hookAt, src.indexOf("status: 'duplicate', doorLeg: spine.doorLegState", hookAt));
    expect(branch).toContain('DOOR_SIGNAL_KEY');
    expect(branch).toContain("strandedPorte?.status === 'pending'");
    expect(branch).toContain('setAlarm(Date.now())');
    // …and NO alarm-is-null guard survives here: a pending row's booked
    // backoff rung is deliberately pulled FORWARD by a redelivery — a
    // not_awaited retry waits on that rung while a rider stands at a door.
    expect(branch).not.toContain('getAlarm');
    expect(branch).not.toContain('storage.put');
  });

  it('a REDELIVERED eligibility re-arms it too', () => {
    const dup = src.slice(anchored('if (outcome.duplicate) {'));
    const body = dup.slice(0, dup.indexOf("status: 'duplicate'"));
    expect(body).toContain('DOOR_SIGNAL_KEY');
    expect(body).not.toContain('storage.put');
  });

  it('the alarm flushes the fifth wire and re-arms on its pending count', () => {
    // COLIS-2 — the fifth wire now waits while a package's door reference
    // has not reached custody yet (its own backoff rung meanwhile), and the
    // reference wire joins the shared re-arm.
    anchored('const doorSignalPending = referencePending > 0 ? await this.doorSignalEnAttente() : await this.flushDoorSignalOutbox();');
    // STOCK-VENDU-1b widened the shared re-arm to the SIXTH wire (the
    // refused-course relay), LISTE-ENVIES-1 to the SEVENTH (the offert
    // marker), RESERVATION-REGLE-1 to the EIGHTH (the reservation release),
    // NOTE-VOCALE-EFFACEE-1 to the recording's row, the related-party rows
    // (her number compared at payment, the decision still to make);
    // the pin follows each widening so the fifth wire's count is still
    // provably inside it.
    // The lost-parcel relay to Boutik+ joins the same re-arm.
    // VENTE-INSCRITE-1 adds the sale's row on its way to her « Mes ventes »
    // list (PIN EVOLVED: one more name inside the same max).
    anchored('Math.max(comparePending, lienPending, boutikPending, inscriptionPending, seraPending, annulationPending, livraisonPending, armPending, referencePending, doorSignalPending, refusPending, perduPending, offertPending, releasePending, holdReleasePending, remboursementPending, notePending)');
  });
});

/**
 * ═══ §6.3 — THE DROP CODE COMES LAST, AFTER THE DOOR LEG IS PAID ═══
 *
 * Spec §6.3: « the buyer enters the drop code last, after any door payment is
 * provider-confirmed. » On an Option-B order the code is minted at CONFIRM —
 * which for Option B is the delivery-fee leg — while the product (B+M) is still
 * owed at the door (doorLeg = 'due'). The server remise route is the reveal
 * authority; it must withhold the code while the door leg is due, in the SAME
 * constant-shape 404 as every other « pas encore ».
 *
 * The audit (2026-08-21) found the route gated on arrival + token only, never
 * on the door leg — and arrival precedes door payment, so an arrived buyer
 * could read her code before paying the product. This walk drives the real
 * Worker to prove the gate. It was RED before the door-leg condition was added.
 */
describe('§6.3 — the code is withheld while the door leg is due, revealed once paid', () => {
  it('Option-B, arrived, door DUE → 404 (withheld); after the door leg is paid → the code', async () => {
    const o = await confirmedDoorOrder('0007');
    expect((await vue(o.orderId))['doorLeg'], 'the product is still owed at the door').toBe('due');
    expect(typeof o.buyerRef, 'the buyer token was minted at create').toBe('string');

    // Séra records the rider's arrival — the ONLY gate the route had before.
    expect((await transitArrivee(o.orderId, '2026-08-10T15:00:00.000Z')).status).toBe(200);

    // §6.3: arrived is not paid. Her own token learns « pas encore », the same
    // 404 bytes as before-arrival — the code is NOT released while B+M is owed.
    const due = await remiseRead(o.orderId, o.buyerRef);
    expect(`${due.status} ${due.text}`, 'the code must be withheld while the door leg is due').toBe('404 {"ok":false}');

    // The buyer pays the product at the door; the provider confirms it.
    await porteDemandee(o.orderId, '0007');
    const paid = await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId));
    expect(paid.status, paid.text).toBe(200);
    expect((await vue(o.orderId))['doorLeg']).toBe('paid');

    // NOW — and only now — her token reveals the code, colis en main.
    const revealed = await remiseRead(o.orderId, o.buyerRef);
    expect(revealed.status, revealed.text).toBe(200);
    expect(revealed.json['ok']).toBe(true);
    expect(/^\d{6}$/.test(revealed.json['code'] as string), 'six digits, as armed').toBe(true);
  });
});

/**
 * ═══ DURCISSEMENT-SERVICE-2 (AUDIT-SHOP-2 F-30) — THE DOOR ROAD HAS A CEILING ═══
 *
 * While the door leg is `due`, every fresh command id was authorized again and
 * appended one attempt record (and one result when accepted) — with no bound,
 * until the 128 KiB value limit wedged the order's door road: the one road
 * that lets her pay the rider. The ceiling counts attempts BY NAME and refuses
 * `door_attempts_exhausted` before any write. What it must never touch: a
 * replayed command still answers its stored result, and the provider's webhook
 * still confirms the leg — money truth is not gated on a count.
 *
 * Driven on the REAL Worker with the lower-only knob at 2 (three real charges
 * reach the ceiling instead of twenty-six); the LEDGER is asked through the
 * internal audit road, never the response alone.
 */
describe('F-30 — the door-attempt ceiling, on the real Worker', () => {
  const persistPlafond = mkdtempSync(join(tmpdir(), 'porte-plafond-'));
  let mfBase: Miniflare;
  beforeAll(() => {
    mfBase = mf;
    mf = makeMf(persistPlafond, { DOOR_ATTEMPTS_MAX: '2' });
  });
  afterAll(async () => {
    await mf.dispose();
    mf = mfBase;
    rmSync(persistPlafond, { recursive: true, force: true });
  });

  async function doorAttemptsOf(orderId: string): Promise<unknown[]> {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit');
    const record = (await res.json()) as { doorAttempts?: unknown[] };
    return record.doorAttempts ?? [];
  }

  it('the third fresh command is refused by NAME before any write; a replay and the webhook are untouched', async () => {
    const o = await confirmedDoorOrder('0030');
    await arriveeALaPorte(mf, o.orderId);
    expect((await vue(o.orderId))['doorLeg']).toBe('due');
    const charge = (n: string) =>
      mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(o.orderId)}/door-charge`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ holderRef: 'holder-0030', commandId: `cmd-door-0030-${n}` }),
      });

    // Two fresh commands while the leg is due: both authorized (the leg IS
    // due), both recorded — the growth the audit measured, two steps of it.
    expect((await charge('1')).status).toBe(200);
    expect((await charge('2')).status).toBe(200);
    expect(await doorAttemptsOf(o.orderId), 'two attempts on the ledger').toHaveLength(2);

    // The third: refused by name, and the ledger did not grow.
    const trois = await charge('3');
    expect(trois.status).toBe(422);
    // the public door's refusal shape: the name under `error`, as every 422 it answers
    expect(await trois.json()).toEqual({ error: 'door_attempts_exhausted' });
    expect(await doorAttemptsOf(o.orderId), 'the ceiling wrote nothing').toHaveLength(2);
    expect((await vue(o.orderId))['doorLeg'], 'nothing moved').toBe('due');

    // A REPLAY of an accepted command still answers its stored result — the
    // replay road sits before the ceiling, as before the write.
    const rejoue = await charge('1');
    expect(rejoue.status).toBe(200);
    // the public door answers the order VIEW on success — the stored one, replayed
    expect(((await rejoue.json()) as { orderId?: string }).orderId).toBe(o.orderId);
    expect(await doorAttemptsOf(o.orderId), 'a replay is not an attempt').toHaveLength(2);

    // The provider's truth still lands: the door webhook confirms the leg.
    const paid = await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId));
    expect(paid.status, paid.text).toBe(200);
    expect((await vue(o.orderId))['doorLeg']).toBe('paid');
  });
});

/**
 * ═══ REMBOURSEMENT-1 — PAY AT THE DOOR, ONCE SÉRA HAS REFUSED THE PARCEL ═══
 *
 * The verifier's two blockers, on the real Worker: (1) a door payment that
 * lands AFTER the refusal (the charge was in flight at the door) is refunded
 * too, and no new door charge can start once the parcel was refused; (2) a
 * refusal that leaves nothing to give back still tells her screen the
 * delivery ended, with the fee it kept. The outcome is read off the LEDGER.
 */
describe('REMBOURSEMENT-1 — pay at the door, once Séra has refused the parcel', () => {
  const refus = (orderId: string, payload: Record<string, unknown>) =>
    mf.dispatchFetch('http://c/fulfillment/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
      body: JSON.stringify({
        name: 'delivery.refused.v1',
        envelope: {
          command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`,
          aggregateVersion: 9, actor: 'custody-service:e1', serverTime: '2026-09-23T10:00:00.000Z', version: '1',
        },
        payload: { order_id: orderId, task_id: `task-${orderId}`, ...payload },
      }),
    });
  const auditDe = async (orderId: string) => {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    return (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
      state: string;
      escrow: { status: string; paymentLegs: { legType: string; amount: number; status: string }[] };
      remboursement: { decision: string; retenu: number; lignes: { legType: string; etat: string; amount: number }[] } | null;
      refunds: { legType: string; amount: number }[];
    };
  };
  async function jusquADemande(orderId: string, n: number, timeoutMs = 8_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const r = (await auditDe(orderId)).remboursement;
      if (r !== null && r.lignes.length === n && r.lignes.every((l) => l.etat === 'demande')) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error(`the ${n} refund line(s) of ${orderId} were never asked`);
  }
  /** The founder's sandbox tool confirms every refund the order asked that the ledger lacks. */
  async function confirmerTout(orderId: string): Promise<void> {
    const res = await mf.dispatchFetch(`http://c/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, { headers: signed });
    const { remboursements } = safeJson(await res.text()) as { remboursements: { legType: string; refundKey: string; amount: number; collectRef: string }[] };
    const deja = new Set((await auditDe(orderId)).refunds.map((r) => r.legType));
    for (const r of remboursements.filter((x) => !deja.has(x.legType))) {
      const ok = await postWebhook('/checkout/webhook/refund', composeSandboxRefund(orderId, r, new Date().toISOString()));
      expect(ok.status, ok.text).toBe(200);
    }
  }

  it('her refusal with the fee kept, door not paid: nothing comes back, her view SAYS the delivery ended — and no door charge can start any more', async () => {
    const o = await confirmedDoorOrder('0901');
    const res = await refus(o.orderId, { family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true });
    expect(res.status).toBe(200);
    expect((await vue(o.orderId))['remboursement']).toEqual({ etat: 'rien', montant: 0, fraisGardes: 1_000, motif: 'retour' });
    // the founder's dispatch list says the same, in its own words
    // (REPONSES-ENREGISTREES-1: the Boutik+ console copies this row)
    const liste = await mf.dispatchFetch('http://c/checkout/dispatch', { headers: { Authorization: `Bearer ${OPS_SECRET}` } });
    const ligne = ((await liste.json()) as { orders: { orderId: string; remboursement: unknown }[] }).orders.find((x) => x.orderId === o.orderId);
    expect(ligne?.remboursement).toEqual({ etat: 'rien' });
    const charge = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(o.orderId)}/door-charge`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ holderRef: 'holder-0901', commandId: 'cmd-door-0901' }),
    });
    expect(charge.status).toBe(422);
    expect(await charge.json()).toEqual({ error: 'course_refusee' });
    const a = await auditDe(o.orderId);
    expect(a.escrow.paymentLegs.map((l) => l.legType)).toEqual(['checkout']);
    expect(a.remboursement).toMatchObject({ decision: 'ouvert', retenu: 1_000, lignes: [] });
  }, 60_000);

  it('a door charge in flight when Séra refuses: the door payment that lands after the order read refunded is refunded too, to the franc', async () => {
    const o = await confirmedDoorOrder('0902');
    await porteDemandee(o.orderId, '0902');
    expect((await refus(o.orderId, { rejection: 'valid_rejection', fault_class: 'seller' })).status).toBe(200);
    await jusquADemande(o.orderId, 1);
    await confirmerTout(o.orderId);
    expect((await auditDe(o.orderId)).state).toBe('refunded');
    expect((await vue(o.orderId))['remboursement']).toEqual({ etat: 'fait', montant: 1_000, motif: 'retour' });

    // The provider's door confirmation lands now — provider truth, recorded.
    const porte = await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId));
    expect(porte.status, porte.text).toBe(200);
    const apres = await auditDe(o.orderId);
    expect(apres.escrow.status, 'money is held again — the record must not claim it all went back').toBe('hold');
    // REMBOURSEMENT-2 — and the order's own label no longer runs ahead of it.
    expect(apres.state, 'the order still read « refunded » with money held').toBe('paid');
    await jusquADemande(o.orderId, 2);
    expect((await auditDe(o.orderId)).remboursement!.lignes.map((l) => [l.legType, l.amount])).toEqual([
      ['checkout', 1_000],
      ['door', 11_500],
    ]);
    expect((await vue(o.orderId))['remboursement']).toEqual({ etat: 'en_cours', montant: 12_500, motif: 'retour' });
    // A redelivered door webhook adds nothing.
    expect((await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId))).status).toBe(200);
    expect((await auditDe(o.orderId)).remboursement!.lignes).toHaveLength(2);

    await confirmerTout(o.orderId);
    const fin = await auditDe(o.orderId);
    expect(fin.refunds.map((r) => [r.legType, r.amount])).toEqual([['checkout', 1_000], ['door', 11_500]]);
    expect(fin.escrow.status).toBe('refunded');
    expect(fin.state).toBe('refunded');
    expect((await vue(o.orderId))['remboursement']).toEqual({ etat: 'fait', montant: 12_500, motif: 'retour' });
  }, 60_000);

  it('REMBOURSEMENT-2 — the supplier refuses a pay-at-the-door order: what she paid comes back, and no door charge can start', async () => {
    const o = await confirmedDoorOrder('0903');
    const rejete = await mf.dispatchFetch('http://c/fulfillment/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
      body: JSON.stringify({
        name: 'fulfillment.rejected.v1',
        envelope: {
          command_id: `ful-rejected-${o.orderId}`, correlation_id: `corr-${o.orderId}`,
          aggregateVersion: 1, actor: 'offer-service:fulfillment', serverTime: '2026-09-23T10:00:00.000Z', version: 'v1',
        },
        payload: { orderId: o.orderId, at: '2026-09-23T10:00:00.000Z' },
      }),
    });
    expect(rejete.status, await rejete.clone().text()).toBe(200);
    await jusquADemande(o.orderId, 1);
    expect((await auditDe(o.orderId)).remboursement!.lignes.map((l) => [l.legType, l.amount])).toEqual([['checkout', 1_000]]);
    expect((await vue(o.orderId))['remboursement']).toEqual({ etat: 'en_cours', montant: 1_000, motif: 'indisponible' });
    const charge = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(o.orderId)}/door-charge`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ holderRef: 'holder-0903', commandId: 'cmd-door-0903' }),
    });
    expect(charge.status).toBe(422);
    expect(await charge.json()).toEqual({ error: 'course_refusee' });
    expect((await auditDe(o.orderId)).escrow.paymentLegs.map((l) => l.legType)).toEqual(['checkout']);
  }, 60_000);
});

/**
 * ═══ PORTE-FIL — her door payment reaches custody once, waits for her file,
 *     and is never sent for a road that has ended ═══
 *
 * SE-I11: « custody MUST NOT transfer to the buyer before an authoritative
 * provider-confirmed door payment » — so the provider's word must reach
 * custody whenever custody can still use it, and never be carried for a
 * course custody will not deliver. Shop+ SP6: « A parcel Séra loses on the
 * road is refunded in full the same way … » — her refund lines stand as
 * before, whatever the wire does. Every outcome is asked of the order's own
 * record and of what the certified door received.
 */
describe('PORTE-FIL — her door payment reaches custody once, waits for her file, and stops when the road has ended', () => {
  const at = '2026-12-01T10:00:00.000Z';
  const progres = (event: unknown) =>
    mf.dispatchFetch('http://c/fulfillment/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
      body: JSON.stringify(event),
    });
  const transit = async (orderId: string, stage: 'en_route' | 'arrivee'): Promise<number> =>
    (await mf.dispatchFetch('http://c/fulfillment/transit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
      body: JSON.stringify({ orderId, stage, asOf: at }),
    })).status;
  const perdu = (orderId: string) =>
    PackageLostEventSchema.parse({
      name: 'package.lost.v1',
      envelope: { command_id: `package-lost-${orderId}`, correlation_id: `corr-lost-${orderId}`, aggregateVersion: 1, actor: 'custody-service:e1', serverTime: at, version: '1' },
      payload: { orderId, at },
    });
  const rejete = (orderId: string) => ({
    name: 'fulfillment.rejected.v1',
    envelope: { command_id: `ful-rejected-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 2, actor: 'offer-service:fulfillment', serverTime: at, version: '1' },
    payload: { orderId, at },
  });
  type Ligne = { legType: string; etat: string; amount: number };
  const lignes = async (orderId: string): Promise<Ligne[]> => {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const a = (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as { remboursement: { lignes: Ligne[] } | null };
    return a.remboursement?.lignes ?? [];
  };
  const signal = async (orderId: string) =>
    (await outboxOf(orderId)).doorSignal as { status?: string; attempts?: number; outcome?: string; reason?: string; abandonedAt?: string } | undefined;
  async function jusqua<T>(lire: () => Promise<T> | T, ok: (v: T) => boolean, plafondMs = 8_000): Promise<T> {
    const fin = Date.now() + plafondMs;
    let v = await lire();
    while (!ok(v) && Date.now() < fin) {
      await new Promise((r) => setTimeout(r, 50));
      v = await lire();
    }
    return v;
  }
  /** Séra refused the course home at her door, as custody's spine words it (a valid rejection, the seller's fault). */
  const refusee = (orderId: string) => ({
    name: 'delivery.refused.v1',
    envelope: { command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: at, version: '1' },
    payload: { order_id: orderId, task_id: `task-${orderId}`, rejection: 'valid_rejection', fault_class: 'seller' },
  });
  const brasArme = async (orderId: string) =>
    ((await outboxOf(orderId)) as { custodyArm?: { status?: string; attempts?: number } }).custodyArm;
  const demandees = (orderId: string, n: number) =>
    jusqua(() => lignes(orderId), (l) => l.length === n && l.every((x) => x.etat === 'demande'));
  const statuts = (orderId: string) => JSON.stringify(doorPostsFor(orderId).map((p) => p.status));

  it('the parcel is declared lost after the rider arrived and she paid at the door: the confirmation that lands after ends her door signal by name in the same act, custody is never asked, and both her refunds stand', async () => {
    const o = await confirmedDoorOrder('2401');
    expect(await transit(o.orderId, 'arrivee')).toBe(200);
    await porteDemandee(o.orderId, '2401');
    expect((await progres(perdu(o.orderId))).status).toBe(200);
    const paye = await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId));
    expect(paye.status, paye.text).toBe(200);

    // Asked of the record at once: the payment and the ending of its signal are one write.
    const fin = await signal(o.orderId);
    expect.soft(fin, 'the door signal of a lost parcel').toMatchObject({ status: 'abandoned', reason: 'colis_perdu' });
    expect.soft(typeof fin?.abandonedAt).toBe('string');
    // A wake (the rider's next mark), then a look: custody heard nothing for this order.
    expect(await transit(o.orderId, 'en_route')).toBe(200);
    await jusqua(() => doorPostsFor(o.orderId).length, (n) => n >= 2, 3_000);
    expect.soft(doorPostsFor(o.orderId), `custody's door was asked, answers ${statuts(o.orderId)}`).toEqual([]);

    // Her refund, as before: both legs, each on its own line.
    const l = await demandees(o.orderId, 2);
    expect(l.map((x) => [x.legType, x.amount])).toEqual([['checkout', 1_000], ['door', 11_500]]);
  }, 60_000);

  it('the supplier refused the order while her door payment was on its way: the confirmation that lands after the refusal ends her door signal by name, custody is never asked, and her refunds stand', async () => {
    const o = await confirmedDoorOrder('2402');
    // Séra never admits a course its supplier refused: custody never opens its file.
    sansDossier.add(o.orderId);
    try {
      await porteDemandee(o.orderId, '2402');
      expect((await progres(rejete(o.orderId))).status).toBe(200);
      const paye = await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId));
      expect(paye.status, paye.text).toBe(200);

      const fin = await signal(o.orderId);
      expect.soft(fin, 'the door signal of a refused order').toMatchObject({ status: 'abandoned', reason: 'fournisseur_refuse' });
      expect.soft(typeof fin?.abandonedAt).toBe('string');
      // A wake: the provider redelivers its confirmation, as it may.
      expect((await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId))).status).toBe(200);
      await jusqua(() => doorPostsFor(o.orderId).length, (n) => n >= 2, 3_000);
      expect.soft(doorPostsFor(o.orderId), `custody's door was asked, answers ${statuts(o.orderId)}`).toEqual([]);

      const l = await demandees(o.orderId, 2);
      expect(l.map((x) => [x.legType, x.amount])).toEqual([['checkout', 1_000], ['door', 11_500]]);
    } finally {
      sansDossier.delete(o.orderId);
    }
  }, 60_000);

  it('she paid at the door before Séra opened her custody file: the signal waits for the file, lands once when the rider has her accord, and the drop then reads her door as paid', async () => {
    const o = await confirmedDoorOrder('2403');
    sansDossier.add(o.orderId);
    try {
      await porteDemandee(o.orderId, '2403');
      expect((await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId))).status).toBe(200);
      await waitForDoorPosts(o.orderId);
      expect(doorPostsFor(o.orderId)[0], 'custody had no file for her yet').toMatchObject({ status: 409 });
      const essaye = await jusqua(() => signal(o.orderId), (s) => (s?.attempts ?? 0) >= 1);
      expect.soft(essaye, 'no file yet is a state, not a verdict: the signal waits').toMatchObject({ status: 'pending' });
      expect.soft(essaye?.outcome).toBeUndefined();
    } finally {
      // Séra opens her file at assignment; the rider arrives and she accepts the parcel.
      sansDossier.delete(o.orderId);
    }
    awaitingDoor.add(o.orderId);
    try {
      expect(dropDoor(o.orderId), 'custody has not heard her payment yet').toMatchObject({ status: 409, payload: { reason: 'door_payment_not_confirmed' } });
      // The wake: a rider mark. PIN EVOLVED (PORTE-ARRIVEE-1): her door opens
      // only after the arrival mark, so that mark can no longer come after
      // her payment; the other mark is the wake, as in the lost-parcel case.
      expect(await transit(o.orderId, 'en_route')).toBe(200);
      await jusqua(() => doorPostsFor(o.orderId).filter((p) => p.status === 200).length, (n) => n >= 1, 5_000);
      expect(doorPostsFor(o.orderId).filter((p) => p.status === 200), `custody's answers ${statuts(o.orderId)}`).toHaveLength(1);
      expect(await jusqua(() => signal(o.orderId), (s) => s?.status === 'delivered')).toMatchObject({ status: 'delivered', outcome: 'accepted' });
      expect(dropDoor(o.orderId), 'the drop reads her door as paid').toEqual({ status: 200, payload: { ok: true, status: 'custody_with_customer' } });
    } finally {
      awaitingDoor.delete(o.orderId);
    }
  }, 60_000);

  it('the course is refused before custody could take her code, then her door payment is confirmed: the signal is ended by name in the same act, custody is never asked, and her refunds stand', async () => {
    const o = await createdDoorOrder('2405');
    // Custody cannot take her code: the arm meets a closed file and waits.
    sansDossier.add(o.orderId);
    try {
      const paid = await postWebhook('/checkout/webhook/payment', checkoutWebhookEvent(o.orderId, await legKeyOf(o.orderId, 'checkout')));
      expect(paid.status, paid.text).toBe(200);
      const bras = await jusqua(() => brasArme(o.orderId), (a) => (a?.attempts ?? 0) >= 1);
      expect(bras, 'the arm met a closed file and waits').toMatchObject({ status: 'pending' });
      await porteDemandee(o.orderId, '2405');
      expect((await progres(refusee(o.orderId))).status).toBe(200);
      const paye = await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId));
      expect(paye.status, paye.text).toBe(200);

      const fin = await signal(o.orderId);
      expect.soft(fin, 'the door signal of a refused course').toMatchObject({ status: 'abandoned', reason: 'course_refusee' });
      expect.soft(typeof fin?.abandonedAt).toBe('string');
      // A wake: the provider redelivers its confirmation, as it may.
      expect((await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId))).status).toBe(200);
      await jusqua(() => doorPostsFor(o.orderId).length, (n) => n >= 1, 3_000);
      expect.soft(doorPostsFor(o.orderId), `custody's door was asked, answers ${statuts(o.orderId)}`).toEqual([]);

      const l = await demandees(o.orderId, 2);
      expect(l.map((x) => [x.legType, x.amount])).toEqual([['checkout', 1_000], ['door', 11_500]]);
    } finally {
      sansDossier.delete(o.orderId);
    }
  }, 60_000);

  it("custody holds her code, the course is refused, then her door payment is confirmed: the signal goes to custody once, and custody's answer for a course refused home ends it", async () => {
    const o = await confirmedDoorOrder('2406');
    const bras = await jusqua(() => brasArme(o.orderId), (a) => a?.status === 'delivered');
    expect(bras, 'custody holds her code').toMatchObject({ status: 'delivered' });
    await porteDemandee(o.orderId, '2406');
    expect((await progres(refusee(o.orderId))).status).toBe(200);
    // Custody refused the course home: its door now answers her payment by name.
    settledDoorOrders.add(o.orderId);
    try {
      const paye = await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId));
      expect(paye.status, paye.text).toBe(200);
      const fin = await jusqua(() => signal(o.orderId), (x) => x?.status === 'delivered');
      expect(fin).toMatchObject({ status: 'delivered', outcome: 'refused', reason: 'door_signal_course_settled' });
      // A wake: the provider redelivers its confirmation; nothing more is sent.
      expect((await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId))).status).toBe(200);
      await jusqua(() => doorPostsFor(o.orderId).length, (n) => n >= 2, 3_000);
      expect(doorPostsFor(o.orderId).map((p) => p.status), 'custody heard her door payment once').toEqual([409]);

      const l = await demandees(o.orderId, 2);
      expect(l.map((x) => [x.legType, x.amount])).toEqual([['checkout', 1_000], ['door', 11_500]]);
    } finally {
      settledDoorOrders.delete(o.orderId);
    }
  }, 60_000);

  it('custody holds her file in quarantine when her door payment arrives: the signal waits, and lands once the file is repaired', async () => {
    const o = await confirmedDoorOrder('2407');
    quarantaine.add(o.orderId);
    awaitingDoor.add(o.orderId);
    try {
      await porteDemandee(o.orderId, '2407');
      expect((await postWebhook('/checkout/webhook/door', await trueDoorEvent(o.orderId))).status).toBe(200);
      await waitForDoorPosts(o.orderId);
      expect(doorPostsFor(o.orderId)[0], 'custody held her file in quarantine').toMatchObject({ status: 409 });
      const essaye = await jusqua(() => signal(o.orderId), (s) => (s?.attempts ?? 0) >= 1);
      expect.soft(essaye, 'a file in quarantine is a state, not a verdict: the signal waits').toMatchObject({ status: 'pending' });
      expect.soft(essaye?.outcome).toBeUndefined();

      // The founder repairs the file; a rider mark is the wake. PIN EVOLVED
      // (PORTE-ARRIVEE-1): the arrival mark now comes before her payment.
      quarantaine.delete(o.orderId);
      expect(await transit(o.orderId, 'en_route')).toBe(200);
      await jusqua(() => doorPostsFor(o.orderId).filter((p) => p.status === 200).length, (n) => n >= 1, 5_000);
      expect(doorPostsFor(o.orderId).filter((p) => p.status === 200), `custody's answers ${statuts(o.orderId)}`).toHaveLength(1);
      expect(await jusqua(() => signal(o.orderId), (s) => s?.status === 'delivered')).toMatchObject({ status: 'delivered', outcome: 'accepted' });
      expect(dropDoor(o.orderId), 'the drop reads her door as paid').toEqual({ status: 200, payload: { ok: true, status: 'custody_with_customer' } });
    } finally {
      quarantaine.delete(o.orderId);
      awaitingDoor.delete(o.orderId);
    }
  }, 60_000);

  it('a parcel lost before any door payment: no door signal exists, custody is asked nothing about one, and the fee she paid comes back', async () => {
    const o = await confirmedDoorOrder('2404');
    expect((await progres(perdu(o.orderId))).status).toBe(200);
    const l = await demandees(o.orderId, 1);
    expect(l.map((x) => [x.legType, x.amount])).toEqual([['checkout', 1_000]]);
    expect(await signal(o.orderId)).toBeUndefined();
    expect(doorPostsFor(o.orderId)).toEqual([]);
  }, 60_000);
});
