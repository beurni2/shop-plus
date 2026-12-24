/**
 * ═══ SANDBOX-PAY-1 — the sandbox provider's MISSING HALF, in the founder's hand ═══
 *
 * WHY THIS EXISTS. The deployed Worker charges every order against the certified
 * in-process sandbox provider (`payment-port.ts`) — but nothing has ever played
 * the provider's OTHER half: delivering the confirmation webhook. So every real
 * order a buyer creates on the deployed PWA sits in `payment_pending` until its
 * 15 minutes end unpaid (founder choice 15), and no console ever lights up.
 * This script is that other half: the founder
 * dispatches it (via `.github/workflows/sandbox-payment.yml`) with an order id,
 * and it does exactly what a real aggregator's callback would do — POST a
 * canon-shaped `payment.checkout_leg_confirmed.v1` to the ONE route that can
 * declare money received, holding the tool's OWN key, `SANDBOX_CONFIRM_SECRET`.
 * It never reads the provider's key (`PAYMENT_WEBHOOK_SECRET`), and the Worker
 * accepts the tool's key only while it charges through the sandbox (auth.ts).
 *
 * WHAT IT DOES NOT DO. It does not touch the Worker, the vault, the canon, or
 * the money waterfall — the webhook route, its secret, and every franc-exact
 * check it faces were built in SP3.3a and are exercised unchanged. Ten Laws #2
 * holds: the webhook remains the only payment truth; the buyer's screen moves
 * only because the vault accepted this event. The aggregator Decision (⏳,
 * Build Spec §12) stays open and untouched: no provider is named, no credential
 * exists, and this whole file RETIRES at the Real-Money Gate when a real
 * aggregator takes over the half it stands in for.
 *
 * WHAT THE VAULT VALIDATES — read from it, not assumed (`order-spine.ts`,
 * onProviderPaymentEvent): the canon envelope, the event name,
 * `correlation_id === corr-<orderId>` (minted deterministically at order
 * create, order-do.ts), state `payment_pending`, `amount ===
 * quote.amountPaidAtCheckout` TO THE FRANC, a funded status — and, since
 * NB-3 (E2), that `payment_attempt_id` NAMES THE LEG'S PROVIDER KEY, the id
 * the order actually charged with. A real aggregator knows that key because
 * we charged it with one; this stand-in reads it from the secret-gated
 * `GET /checkout/webhook/leg-key/{orderId}` before composing. The amount is
 * read behind the same key (`GET /checkout/webhook/order/{orderId}`) — the
 * same figure the buyer saw.
 *
 * IDEMPOTENT BY CONSTRUCTION: the envelope `command_id` is derived from the
 * order id alone, so a double dispatch is the provider redelivering the same
 * webhook — which the vault ABSORBS (one leg, one payment, proven in
 * sp33a-order-path.mjs). A founder double-tap cannot double-confirm.
 *
 * PAYER-TOUT-1 — A GROUPED PAYMENT. When the buyer paid her boutique panier
 * at once, ONE collection was charged for all its orders, under the GROUP's
 * id (`grp-…`), key and correlation. The founder may paste the group id or
 * ANY of its order ids: the key read names the group, and this tool then
 * confirms the group — the one amount the provider was asked for, read
 * behind the same key (`GET /checkout/webhook/group/{groupId}`) — never one
 * order's share, which the vault would refuse.
 *
 * PORTE-D-ESSAI-1 — AT HER DOOR (`PAIEMENT_PORTE=true`). An order whose
 * product is paid at the door (§5.5) has a second payment: it is asked of the
 * provider when she taps « Le produit est conforme » with the rider there, and
 * her code opens only once the provider confirms it (§6.3). This tool plays
 * that confirmation too, on the door's own route, for one article or for a
 * package's one payment. It confirms only a payment that was asked, for the
 * sum that was asked, and only while the delivery is not over. It dates it
 * now: should the rider have recorded that she cannot pay, Séra counts it only
 * if that time falls inside the one 15-minute window it then opens (its spec,
 * §6.4).
 */

import { createHash } from 'node:crypto';

export const SANDBOX_ACTOR = 'payment-provider:sandbox';

/**
 * The event a sandbox provider would deliver for this order's checkout leg.
 * Field-for-field the shape the certified mock emits (`payment-provider-mock.ts`,
 * webhookDeliveryPlan) — mirrored, not imported, so this file runs with zero
 * dependencies on a bare `node` in the workflow. The seam test in
 * `services/storefront-service/test/sandbox-payment-confirm.e2e.test.ts` holds
 * this composition to the REAL Worker's acceptance, so a drift between the two
 * fails CI rather than failing the founder.
 *
 * THE WIRE BODY IS THE BARE EVENT — the route parses the request body with
 * `PlatformEventSchema` directly and adds its own `{event}` wrap when handing
 * it to the object. My first cut wrapped it here too, and the real Worker
 * refused it `malformed_event` — caught by the seam test, exactly its job.
 */
export function composeSandboxConfirmation(orderId, amount, nowIso, legKey) {
  return {
    name: 'payment.checkout_leg_confirmed.v1',
    envelope: {
      // Deterministic from the order: a re-dispatch is a REDELIVERY, absorbed.
      command_id: `whk-sandbox-${orderId}`,
      correlation_id: `corr-${orderId}`,
      aggregateVersion: 1,
      actor: SANDBOX_ACTOR,
      serverTime: nowIso,
      version: '1',
    },
    payload: {
      provider: 'sandbox-provider',
      // NB-3: the charge the order ACTUALLY initiated — the vault refuses any other name.
      payment_attempt_id: legKey,
      collectRef: `collect-${legKey}`,
      // Echoed from the order's OWN view — the vault refuses a franc short.
      amount,
      fee: 0,
      status: 'held',
      order_id: orderId,
      redelivery: false,
    },
  };
}

/**
 * PORTE-D-ESSAI-1 — the confirmation a sandbox provider would deliver for the
 * payment at her door: `ref` is the order, or the package's door collection,
 * whichever the charge was opened for. Field for field the certified mock's
 * door event (the seam test compares the two). Its command id is its own: the
 * order has already heard the first payment's, and would absorb this one as a
 * redelivery of it.
 */
export function composeSandboxDoorConfirmation(ref, amount, nowIso, legKey) {
  return {
    name: 'payment.door_leg_confirmed.v1',
    envelope: {
      command_id: `whk-sandbox-door-${ref}`,
      correlation_id: `corr-${ref}`,
      aggregateVersion: 1,
      actor: SANDBOX_ACTOR,
      serverTime: nowIso,
      version: '1',
    },
    payload: {
      provider: 'sandbox-provider',
      payment_attempt_id: legKey,
      collectRef: `collect-${legKey}`,
      amount,
      fee: 0,
      status: 'held',
      order_id: ref,
      redelivery: false,
    },
  };
}

/**
 * REMBOURSEMENT-1 (founder ruling 2026-09-23) — the refund confirmation a
 * sandbox provider would deliver for ONE refund the order asked for: its key,
 * the collection it was taken from, the amount asked. Field-for-field the
 * certified mock's refund event, mirrored for the same zero-dependency reason
 * as the confirmation above; the seam test holds it to the real Worker. The
 * command id derives from the refund key, so a re-dispatch is a redelivery.
 */
export function composeSandboxRefund(orderId, remboursement, nowIso) {
  return {
    name: 'payment.refund_confirmed.v1',
    envelope: {
      command_id: `whk-sandbox-refund-${remboursement.refundKey}`,
      correlation_id: `corr-${orderId}`,
      aggregateVersion: 1,
      actor: SANDBOX_ACTOR,
      serverTime: nowIso,
      version: '1',
    },
    payload: {
      provider: 'sandbox-provider',
      refund_key: remboursement.refundKey,
      refundRef: `refund-${remboursement.refundKey}`,
      collectRef: remboursement.collectRef,
      amount: remboursement.amount,
      fee: 0,
      status: 'refunded',
      order_id: orderId,
      redelivery: false,
    },
  };
}

/**
 * THIS SCRIPT'S LOG IS PUBLIC (the workflow runs in a public repository). It
 * names an order or a group only by a short fingerprint of its id — the same
 * id always gives the same « #1a2b3c4d », so two lines about one order still
 * match — and never prints an amount, a key or a service answer: a refusal
 * names only the service's error code.
 */
export const empreinte = (id) => `#${createHash('sha256').update(String(id)).digest('hex').slice(0, 8)}`;
const codeErreur = (body) => {
  const e = body && typeof body === 'object' ? body.error : undefined;
  return typeof e === 'string' && /^[a-z_]{1,64}$/.test(e) ? e : 'sans code';
};

/** The header the webhook gate reads (`auth.ts` PAYMENT_WEBHOOK_KEY_HEADER). */
export const WEBHOOK_KEY_HEADER = 'X-Payment-Webhook-Key';
/** What the founder does next when her first payment ended unpaid. */
const PAIEMENT_FINI = ' — her payment ended without a confirmation (it waits 15 minutes): she pays again from her page, then start this run with the number it shows';
/** What the founder reads when the secret here is not the deployed one — every secret-gated read says the same. */
const SECRET_REFUSE = 'KEY READ REFUSED 401 — SANDBOX_CONFIRM_SECRET here does not match the deployed Worker. Re-run the payment-webhook-secret workflow, then this one.';

async function main() {
  const base = (process.env.STOREFRONT_BASE ?? '').trim().replace(/\/+$/, '');
  const pasted = (process.env.ORDER_ID ?? '').trim();
  const secret = process.env.SANDBOX_CONFIRM_SECRET ?? '';
  if (base === '' || pasted === '' || secret === '') {
    console.error('missing STOREFRONT_BASE, ORDER_ID or SANDBOX_CONFIRM_SECRET');
    process.exit(2);
  }

  // Two different payments: a run that could mean either sends neither.
  const remboursement = (process.env.REMBOURSEMENT ?? '').trim() === 'true';
  const aLaPorte = (process.env.PAIEMENT_PORTE ?? '').trim() === 'true';
  if (remboursement && aLaPorte) {
    console.error('REFUSING: tick one box only — the payment at the door, or the refund. Nothing was sent.');
    process.exit(1);
  }

  // REMBOURSEMENT-1 — the refund mode: confirm the refunds this ORDER asked for.
  if (remboursement) {
    await rembourser(base, pasted, secret);
    return;
  }

  // PORTE-D-ESSAI-1 — the door mode: confirm what she pays with the rider there.
  if (aLaPorte) {
    await payerALaPorte(base, pasted, secret);
    return;
  }

  // PAYER-TOUT-1 — an order paid inside a group is confirmed AS its group.
  let orderId = pasted;
  if (!pasted.startsWith('grp-')) {
    const probe = await fetch(`${base}/checkout/webhook/leg-key/${encodeURIComponent(pasted)}?leg=checkout`, {
      headers: { [WEBHOOK_KEY_HEADER]: secret },
    });
    const probed = await probe.json().catch(() => ({}));
    if (probe.status === 200 && typeof probed.groupId === 'string') {
      console.log(`order ${empreinte(pasted)} was paid in the grouped payment ${empreinte(probed.groupId)} — confirming the group.`);
      orderId = probed.groupId;
    }
  }
  const groupe = orderId.startsWith('grp-');

  const view = async () => {
    // An order's and a payment's own views answer only their buyer, so the
    // founder reads the state and the amount behind the tool's key.
    const lecture = groupe ? 'group' : 'order';
    const res = await fetch(`${base}/checkout/webhook/${lecture}/${encodeURIComponent(orderId)}`, { headers: { [WEBHOOK_KEY_HEADER]: secret } });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  };

  // ── the order, before ────────────────────────────────────────────────────
  const before = await view();
  if (before.status === 401) {
    console.error(SECRET_REFUSE);
    process.exit(1);
  }
  if (before.status === 404) {
    console.error(`NO SUCH ORDER: ${empreinte(orderId)} — check the id (it starts with ord- or grp-).`);
    process.exit(1);
  }
  if (before.status !== 200) {
    console.error(`order read failed: HTTP ${before.status} (${codeErreur(before.body)})`);
    process.exit(1);
  }
  const state = String(before.body.state ?? '');
  const amount = Number(before.body.amountPaidAtCheckout);
  console.log(`order ${empreinte(orderId)}: state=${state}`);

  if (state === 'confirmed') {
    console.log('ALREADY CONFIRMED — nothing to do. (A redelivery would be absorbed; not sending one.)');
    return;
  }
  if (state !== 'payment_pending') {
    console.error(`REFUSING: the order is '${state}', not 'payment_pending'${state === 'payment_failed' ? PAIEMENT_FINI : ' — a sandbox confirmation here would be refused by the vault (out_of_order)'}. Nothing was sent.`);
    process.exit(1);
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    console.error('REFUSING: the order view names no positive amountPaidAtCheckout. Nothing was sent.');
    process.exit(1);
  }

  // ── the key the provider must echo (NB-3) ────────────────────────────────
  const keyRes = await fetch(`${base}/checkout/webhook/leg-key/${encodeURIComponent(orderId)}?leg=checkout`, {
    headers: { [WEBHOOK_KEY_HEADER]: secret },
  });
  const keyBody = await keyRes.json().catch(() => ({}));
  if (keyRes.status === 401) {
    console.error(SECRET_REFUSE);
    process.exit(1);
  }
  if (keyRes.status !== 200 || typeof keyBody.legKey !== 'string') {
    console.error(`KEY READ FAILED: HTTP ${keyRes.status} (${codeErreur(keyBody)}) — a payment_pending order always holds its checkout leg key; investigate before retrying. Nothing was sent.`);
    process.exit(1);
  }

  // ── the provider's half ──────────────────────────────────────────────────
  const res = await fetch(`${base}/checkout/webhook/payment`, {
    method: 'POST',
    headers: { [WEBHOOK_KEY_HEADER]: secret, 'Content-Type': 'application/json' },
    body: JSON.stringify(composeSandboxConfirmation(orderId, amount, new Date().toISOString(), keyBody.legKey)),
  });
  const answer = await res.json().catch(() => ({}));
  if (res.status === 401) {
    console.error('WEBHOOK REFUSED 401 — SANDBOX_CONFIRM_SECRET here does not match the deployed Worker. Re-run the payment-webhook-secret workflow, then this one.');
    process.exit(1);
  }
  if (res.status !== 200) {
    console.error(`WEBHOOK REFUSED: HTTP ${res.status} (${codeErreur(answer)}) — nothing moved.`);
    process.exit(1);
  }
  console.log('webhook accepted.');

  // ── the order, after — the vault's word, not the response's ─────────────
  const after = await view();
  const afterState = String(after.body.state ?? '');
  console.log(`order ${empreinte(orderId)}: state=${afterState}`);
  if (afterState !== 'confirmed') {
    console.error('the webhook answered 200 but the order did not reach confirmed — investigate before retrying.');
    process.exit(1);
  }
  console.log('CONFIRMED. The buyer sees it paid; the Boutik+ board and the Séra funding fact follow by outbox (at-least-once, within about a minute).');
}

/**
 * REMBOURSEMENT-1 — the provider's refund half. It reads, behind the tool's
 * key, ONLY the refunds this order asked of the provider (a refused
 * delivery opens them; nothing else can), confirms each, and reads the
 * order's own view after: `refunded` is the vault's word, not this script's.
 */
async function rembourser(base, orderId, secret) {
  if (orderId.startsWith('grp-')) {
    console.error('REFUSING: a refund belongs to ONE order — paste the refused article\'s order id (ord-…), not the group\'s.');
    process.exit(1);
  }
  const probe = await fetch(`${base}/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, {
    headers: { [WEBHOOK_KEY_HEADER]: secret },
  });
  const body = await probe.json().catch(() => ({}));
  if (probe.status === 401) {
    console.error('KEY READ REFUSED 401 — SANDBOX_CONFIRM_SECRET here does not match the deployed Worker.');
    process.exit(1);
  }
  if (probe.status !== 200 || !Array.isArray(body.remboursements)) {
    console.error(`NO REFUND ASKED for ${empreinte(orderId)} (HTTP ${probe.status}) — a refund exists only after Séra refused the delivery home. Nothing was sent.`);
    process.exit(1);
  }
  for (const r of body.remboursements) {
    const res = await fetch(`${base}/checkout/webhook/refund`, {
      method: 'POST',
      headers: { [WEBHOOK_KEY_HEADER]: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(composeSandboxRefund(orderId, r, new Date().toISOString())),
    });
    const answer = await res.json().catch(() => ({}));
    if (res.status !== 200) {
      console.error(`REFUND CONFIRMATION REFUSED: HTTP ${res.status} (${codeErreur(answer)}) — nothing moved.`);
      process.exit(1);
    }
    console.log(`refund (${String(r.legType).replace(/[^a-z_]/g, '')} leg) confirmed.`);
  }
  const after = await fetch(`${base}/checkout/webhook/order/${encodeURIComponent(orderId)}`, {
    headers: { [WEBHOOK_KEY_HEADER]: secret },
  });
  const vue = await after.json().catch(() => ({}));
  console.log(`order ${empreinte(orderId)}: state=${String(vue.state ?? '')}`);
  if (vue.state !== 'refunded') {
    console.error('the confirmations answered 200 but the order is not refunded — investigate before retrying.');
    process.exit(1);
  }
  console.log('REFUNDED. The buyer sees her money on its way back.');
}

/**
 * PORTE-D-ESSAI-1 — the provider's half at her door. Everything it needs is
 * read behind the tool's key: the order (its first payment confirmed, and
 * something due at the door), the charge she opened, then where that payment
 * stands and its sum. An article of a package is paid with its package, so the
 * payment confirmed is the package's, and « paid » is every article's word.
 */
async function payerALaPorte(base, orderId, secret) {
  const arreter = (phrase) => {
    console.error(phrase);
    process.exit(1);
  };
  const lire = async (chemin) => {
    const res = await fetch(`${base}/checkout/webhook/${chemin}`, { headers: { [WEBHOOK_KEY_HEADER]: secret } });
    if (res.status === 401) arreter(SECRET_REFUSE);
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  if (orderId.startsWith('grp-')) {
    arreter("REFUSING: a door payment is found by an article — paste the number of one order she is paying for (ord-…), not the group's. Nothing was sent.");
  }

  const commande = await lire(`order/${encodeURIComponent(orderId)}`);
  if (commande.status === 404) arreter(`NO SUCH ORDER: ${empreinte(orderId)} — check the id (it starts with ord-).`);
  if (commande.status !== 200) arreter(`order read failed: HTTP ${commande.status} (${codeErreur(commande.body)})`);
  const { state, doorLeg, refusee } = commande.body;
  if (typeof doorLeg !== 'string') {
    arreter('REFUSING: the live order service is older than this tool and cannot say where the door payment stands — release the order service, then start this run again. Nothing was sent.');
  }
  console.log(`order ${empreinte(orderId)}: state=${state}, door payment=${doorLeg}`);
  if (state !== 'confirmed') {
    const suite = state === 'payment_pending' ? ' — its first payment comes first: start this run without the door tick' : state === 'payment_failed' ? PAIEMENT_FINI : '';
    arreter(`REFUSING: the order is '${state}', not 'confirmed'${suite}. Nothing was sent.`);
  }
  if (doorLeg === 'none') {
    arreter('REFUSING: nothing is due at the door — this order was paid in full at the start. Nothing was sent.');
  }
  if (refusee === true) {
    arreter('REFUSING: nothing more is paid for this order at the door — its delivery is over: refused, or she gave this article back. If she keeps other articles of the parcel, paste the number of one of them. Nothing was sent.');
  }

  const cle = await lire(`leg-key/${encodeURIComponent(orderId)}?leg=door`);
  if (cle.status === 404) {
    arreter('NOT ASKED YET: she has not tapped « Le produit est conforme » on her page (the rider must be at her door first) — start this run again once she has. Nothing was sent.');
  }
  if (cle.status !== 200 || typeof cle.body.legKey !== 'string') {
    arreter(`KEY READ FAILED: HTTP ${cle.status} (${codeErreur(cle.body)}). Nothing was sent.`);
  }
  const colis = typeof cle.body.groupId === 'string';
  const ref = colis ? cle.body.groupId : orderId;
  if (colis) console.log(`order ${empreinte(orderId)} is paid at the door with its package ${empreinte(ref)} — confirming the package's one payment.`);
  const faits = () => lire(`${colis ? 'group' : 'order'}/${encodeURIComponent(ref)}`);

  const avant = await faits();
  if (avant.status !== 200) arreter(`door payment read failed: HTTP ${avant.status} (${codeErreur(avant.body)}). Nothing was sent.`);
  if (avant.body.doorLeg === 'closed') {
    arreter('REFUSING: this door payment was closed, its provider had taken nothing — paste the number of an article she keeps, once she has tapped « Le produit est conforme » again. Nothing was sent.');
  }
  if (avant.body.doorLeg === 'paid') {
    console.log('ALREADY PAID AT THE DOOR — nothing to do. (A redelivery would be absorbed; not sending one.)');
    return;
  }
  const amount = Number(avant.body.amountDueAtDelivery);
  if (!Number.isFinite(amount) || amount <= 0) {
    arreter('REFUSING: the read names no positive amount due at the door. Nothing was sent.');
  }

  const res = await fetch(`${base}/checkout/webhook/door`, {
    method: 'POST',
    headers: { [WEBHOOK_KEY_HEADER]: secret, 'Content-Type': 'application/json' },
    body: JSON.stringify(composeSandboxDoorConfirmation(ref, amount, new Date().toISOString(), cle.body.legKey)),
  });
  const answer = await res.json().catch(() => ({}));
  if (res.status !== 200) {
    arreter(`WEBHOOK REFUSED: HTTP ${res.status} (${codeErreur(answer)}) — a run started again counts nothing twice.`);
  }
  console.log('webhook accepted.');

  const apres = await faits();
  console.log(`door payment=${apres.body.doorLeg}`);
  if (apres.body.doorLeg !== 'paid') {
    arreter('the webhook answered 200 but the door payment does not read paid — investigate before retrying.');
  }
  console.log('PAID AT THE DOOR. Her code opens on her page, and Séra hears it within about a minute.');
}

// Import-safe: the seam test imports the composition without running this.
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
