import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { arriveeALaPorte } from './arrivee';
import { OPS_SECRET, seance, boutiqueDe } from './seance';
import { composeSandboxConfirmation, composeSandboxDoorConfirmation } from '../../../scripts/sandbox-payment-confirm.mjs';

/**
 * ═══ SANDBOX-PAY-1 — the founder's tool, run EXACTLY as the workflow runs it ═══
 *
 * ACCES-ARME-2 (2026-09-05): the shared write key is retired. The shop each
 * order rides on is seated through `seance()` — signup → the founder mints on
 * key C → admission — and created with HER session bearer; her `resellerId`
 * is the id the book minted. The founder's gains and dispatch reads stay on
 * key C, exactly as the console reaches them.
 *
 * REQUIRED BY THE NO-LOOP LAW: « a slice that crosses a seam is not done until
 * ONE test crosses that seam end to end. » The seam here is the founder's
 * dispatch: `node scripts/sandbox-payment-confirm.mjs` with three env vars,
 * against the deployed Worker. So this suite does not import a composition
 * function and call it politely — it SPAWNS THE SCRIPT AS A CHILD PROCESS
 * against the REAL combined Worker listening on a REAL port, and believes only
 * (a) the child's exit code and (b) what the Worker's own order view says
 * afterwards. If the script's hand-mirrored event shape ever drifts from what
 * the vault accepts, this fails in CI instead of failing the founder mid-demo.
 *
 * The walk is the buyer's own: storefront → listing → quote → reserve → order —
 * the same routes the deployed PWA calls — then the script plays the provider.
 */

const execFileAsync = promisify(execFile);
const SCRIPT = 'dist/worker/worker.mjs';
const CONFIRM_SCRIPT = resolve(import.meta.dirname, '../../../scripts/sandbox-payment-confirm.mjs');
const persist = mkdtempSync(join(tmpdir(), 'sandbox-pay-'));
const T0 = '2026-08-08T08:00:00.000Z';

const WEBHOOK_SECRET = 'test-payment-webhook-secret-sp001';
/** The founder's tool holds its OWN key — never the provider's. */
const SANDBOX_SECRET = 'test-sandbox-confirm-secret-sp001';
const PROGRESS_SECRET = 'test-progress-write-secret-sp001';
const SUPPLY_SECRET = 'test-supply-read-secret-sp001';

/** Both articles leave from ONE supplier: asked as one panier, they are one package. */
const SUPPLY = [
  {
    productVersionId: 'pv-sandbox-1',
    offerVersion: 'ov-sandbox-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 9,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
  {
    // PAYER-TOUT-1 — a second article, so a panier can be paid at once.
    productVersionId: 'pv-sandbox-2',
    offerVersion: 'ov-sandbox-2',
    basePrice: 14_000,
    resellerCommission: 1_200,
    available: 9,
    productName: 'Sac en cuir',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  // A REAL LISTENING PORT (0 = ephemeral): the child process reaches the
  // Worker over HTTP exactly as the workflow reaches workers.dev.
  port: 0,
  durableObjects: {
    STOREFRONT: 'StorefrontDO',
    LISTING: 'ListingDO',
    CHECKOUT: 'CheckoutDO',
    ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO',
    LADDER: 'BuyerLadderDO',
    DISPATCH: 'DispatchIndexDO',
    RESELLER: 'ResellerFeedDO',
    COMPTES: 'ResellerAccountsDO',
    PAYMENT_GROUP: 'PaymentGroupDO',
  },
  durableObjectsPersist: persist,
  bindings: {
    PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
    SANDBOX_CONFIRM_SECRET: SANDBOX_SECRET,
    CHECKOUT_OPS_SECRET: OPS_SECRET,
    PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
    SUPPLY_READ_SECRET: SUPPLY_SECRET,
  },
  serviceBindings: {
    OFFER: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
        return Response.json({ ok: true, status: 'registered' });
      }
      // Boutik+'s grouping door, with its real bounds (certified in colis.e2e.test.ts).
      if (path === '/supply-grouping') {
        if (request.method !== 'POST') return Response.json({ error: 'method_not_allowed' }, { status: 405 });
        if (request.headers.get('Authorization') !== `Bearer ${SUPPLY_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
        const body = (await request.json().catch(() => null)) as { productVersionIds?: unknown } | null;
        const ids = body?.productVersionIds;
        if (
          body === null || Object.keys(body).join(',') !== 'productVersionIds' ||
          !Array.isArray(ids) || ids.length < 2 || ids.length > 10 || new Set(ids).size !== ids.length ||
          !ids.every((x) => typeof x === 'string' && x !== '')
        ) {
          return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
        }
        const connus = (ids as string[]).filter((id) => SUPPLY.some((v) => v.productVersionId === id));
        const seuls = (ids as string[]).filter((id) => !connus.includes(id)).map((id) => [id]);
        return Response.json({ groups: [...(connus.length > 0 ? [connus] : []), ...seuls] });
      }
      const single = /^\/supply-projection\/([^/]+)$/.exec(path);
      if (single) {
        const pid = decodeURIComponent(single[1]!);
        const value = SUPPLY.find((v) => v.productVersionId === pid);
        if (value === undefined) {
          return Response.json({ service: 'offer-service', status: 'not_found' }, { status: 404 });
        }
        return Response.json({ version: 1, asOf: new Date().toISOString(), value });
      }
      return Response.json({ service: 'offer-service', status: 'not_found' }, { status: 404 });
    },
  },
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

let keyN = 0;
const freshKey = (): string => `rk-sandbox-${String((keyN += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

const PORTE = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

/** The buyer's own road: storefront → listing → quote → reserve → order. */
async function realOrder(n: string, paymentMode: 'FULL_PREPAY' | typeof PORTE = 'FULL_PREPAY'): Promise<{ orderId: string }> {
  const S = await seance(mf, `sand${n}`);
  const B = boutiqueDe(S, 'SAND');
  const created = await mf.dispatchFetch('http://c/storefronts', {
    method: 'POST',
    headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${n}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique du fondateur', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-${n}`, at: T0,
    }),
  });
  // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
  await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status}`);
  const pub = await mf.dispatchFetch('http://c/listings', {
    method: 'POST',
    headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-sandbox-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-sandbox-1', offerVersion: 'ov-sandbox-1',
      markup: 1_500, correlationId: `corr-${n}`, at: T0,
    }),
  });
  const decision = (await pub.json()) as { status?: string };
  if (decision.status !== 'published') throw new Error(`setup: listing ${JSON.stringify(decision)}`);

  const quoteRes = await mf.dispatchFetch('http://c/checkout/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-sandbox-1', paymentMode, zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: freshKey(),
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string };
  if (quoteRes.status !== 200 || typeof quote.quoteId !== 'string') {
    throw new Error(`setup: quote ${quoteRes.status}`);
  }
  const held = await mf.dispatchFetch(
    `http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` }),
    },
  );
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
  const res = await mf.dispatchFetch('http://c/checkout/order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
      // The rider reaches her at her door: paying there needs her number.
      ...(paymentMode === PORTE ? { contact: { phone: `7044${n}`, quartier: 'Dassasgho', repere: 'la boutique bleue' } } : {}),
    }),
  });
  if (res.status !== 200) throw new Error(`setup: order ${res.status} ${await res.text()}`);
  jetons.set(`ord-${quote.quoteId}`, String(safeJson(await res.text())['buyerRef']));
  return { orderId: `ord-${quote.quoteId}` };
}

async function publicState(orderId: string): Promise<{ state: string; body: Record<string, unknown> }> {
  const res = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}`, saVue(orderId));
  const body = safeJson(await res.text());
  return { state: String(body['state'] ?? `http-${res.status}`), body };
}

/**
 * The founder's dispatch, verbatim: the script, three env vars, an exit code.
 * The tool's key rides `SANDBOX_CONFIRM_SECRET` (`undefined` leaves it unset);
 * `autres` adds what else the run's environment holds. Neither key is ever
 * inherited from the machine running the suite.
 */
async function runScript(
  orderId: string,
  secret: string | undefined,
  autres: Record<string, string> = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const base = String(await mf.ready);
  const env: Record<string, string | undefined> = { ...process.env, STOREFRONT_BASE: base, ORDER_ID: orderId };
  delete env['PAYMENT_WEBHOOK_SECRET'];
  delete env['SANDBOX_CONFIRM_SECRET'];
  delete env['SANDBOX_CONFIRM_SECRET_NEXT'];
  if (secret !== undefined) env['SANDBOX_CONFIRM_SECRET'] = secret;
  Object.assign(env, autres);
  try {
    const out = await execFileAsync(process.execPath, [CONFIRM_SCRIPT], { env });
    return { code: 0, stdout: out.stdout, stderr: out.stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { code: e.code ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

// The order view answers only its buyer: each read carries the token her
// create answered, kept here per order.
const jetons = new Map<string, string>();
const saVue = (orderId: string) => {
  const jeton = jetons.get(orderId);
  // A read of an order this file never created would pass on an empty 404.
  if (jeton === undefined) throw new Error(`no buyer token kept for ${orderId}`);
  return { headers: { Authorization: `Bearer ${jeton}` } };
};

describe('SANDBOX-PAY-1 — the founder plays the provider against the real Worker', () => {
  it('a wrong secret is refused at the door, and the order does not move', async () => {
    const { orderId } = await realOrder('0001');
    expect((await publicState(orderId)).state).toBe('payment_pending');

    const run = await runScript(orderId, 'not-the-sandbox-key');
    expect(run.code, run.stdout + run.stderr).not.toBe(0);
    expect(run.stderr).toContain('KEY READ REFUSED 401 — SANDBOX_CONFIRM_SECRET here does not match the deployed Worker. Re-run the payment-webhook-secret workflow, then this one.');
    expect((await publicState(orderId)).state, 'a refused webhook must move nothing').toBe(
      'payment_pending',
    );
  }, 60_000);

  it('the whole road: buyer orders → the script confirms → the vault agrees, franc-exact', async () => {
    const { orderId } = await realOrder('0002');
    const before = await publicState(orderId);
    expect(before.state).toBe('payment_pending');
    // FULL_PREPAY on B=10 000 + M=1 500 (+ delivery per zone): whatever the
    // immutable Quote says is what the script must echo — read, not computed.
    const amount = Number(before.body['amountPaidAtCheckout']);
    expect(amount).toBeGreaterThan(0);

    const run = await runScript(orderId, SANDBOX_SECRET);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.stdout).toContain('CONFIRMED');

    // The Worker's own word — never the script's.
    const after = await publicState(orderId);
    expect(after.state).toBe('confirmed');
    expect(Number(after.body['amountPaidAtCheckout']), 'the paid figure is the quoted figure').toBe(
      amount,
    );

    // ⚠ AND THE FOUNDER'S OWN READ SEES IT — the console's Livraisons zone
    // reads GET /checkout/dispatch under key C; this is the row he watches.
    const read = await mf.dispatchFetch('http://c/checkout/dispatch', {
      headers: { Authorization: `Bearer ${OPS_SECRET}` },
    });
    expect(read.status).toBe(200);
    const rows = (safeJson(await read.text())['orders'] ?? []) as Record<string, unknown>[];
    const row = rows.find((r) => r['orderId'] === orderId);
    expect(row, 'the dispatch board must carry the order').toBeDefined();
    expect(row?.['state']).toBe('confirmed');
  }, 60_000);

  it('a second dispatch is a no-op that says so — a double-tap cannot double-confirm', async () => {
    const { orderId } = await realOrder('0003');
    expect((await runScript(orderId, SANDBOX_SECRET)).code).toBe(0);

    const again = await runScript(orderId, SANDBOX_SECRET);
    expect(again.code, again.stdout + again.stderr).toBe(0);
    expect(again.stdout).toContain('ALREADY CONFIRMED');
    expect((await publicState(orderId)).state).toBe('confirmed');
  }, 60_000);

  it('PAYER-TOUT-1 — handed ONE article of a grouped payment, the script confirms the GROUP; the vault agrees for every order', async () => {
    const S = await seance(mf, 'sandgrp');
    const B = boutiqueDe(S, 'SAND');
    const n = '0020';
    const created = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: S.bearer,
      body: JSON.stringify({
        commandId: `cmd-create-${n}`, id: B.id, resellerId: S.accountId,
        shortCode: B.shortCode, name: 'Boutique du fondateur', zone: 'Ouagadougou',
        category: 'Général', correlationId: `corr-${n}`, at: T0,
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    expect(created.status).toBe(200);
    const quoteIds: string[] = [];
    for (const [i, pid] of ['pv-sandbox-1', 'pv-sandbox-2'].entries()) {
      const pub = await mf.dispatchFetch('http://c/listings', {
        method: 'POST',
        headers: S.bearer,
        body: JSON.stringify({
          commandId: `cmd-listing-${n}-${i}`, listingId: `lst-${B.id}-${pid}`, storefrontId: B.id,
          resellerId: S.accountId, productVersionId: pid, offerVersion: pid.replace('pv-', 'ov-'),
          markup: 1_500, correlationId: `corr-${n}`, at: T0,
        }),
      });
      expect(((await pub.json()) as { status?: string }).status).toBe('published');
      const quoteRes = await mf.dispatchFetch('http://c/checkout/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: B.slug, pid, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
          attributionResellerId: S.accountId, requestKey: freshKey(),
        }),
      });
      const quote = safeJson(await quoteRes.text()) as { quoteId: string };
      quoteIds.push(quote.quoteId);
      const held = await mf.dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commandId: `cmd-reserve-${n}-${i}`, holderRef: `holder-${n}` }),
      });
      expect(held.status).toBe(200);
    }
    const paid = await mf.dispatchFetch('http://c/checkout/group', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quoteIds, holderRef: `holder-${n}`, commandId: `cmd-group-${n}` }),
    });
    const group = safeJson(await paid.text());
    expect(paid.status, JSON.stringify(group)).toBe(200);
    const orderIds = quoteIds.map((q) => `ord-${q}`);
    for (const c of (group['commandes'] ?? []) as { orderId: string; buyerRef: string }[]) jetons.set(c.orderId, c.buyerRef);

    // The founder pastes ONE article's order id, as he sees it on his board.
    const run = await runScript(orderIds[1]!, SANDBOX_SECRET);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.stdout).toContain(`grouped payment #${(await import('node:crypto')).createHash('sha256').update(String(group['groupId'])).digest('hex').slice(0, 8)}`);
    expect(run.stdout).toContain('CONFIRMED');
    for (const id of orderIds) expect((await publicState(id)).state).toBe('confirmed');

    // Pasting the group id afterwards is the redelivery a double-tap is.
    const again = await runScript(String(group['groupId']), SANDBOX_SECRET);
    expect(again.code, again.stdout + again.stderr).toBe(0);
    expect(again.stdout).toContain('ALREADY CONFIRMED');
  }, 60_000);

  it('a typo’d order id fails BY NAME, and nothing is sent', async () => {
    const run = await runScript('ord-does-not-exist', SANDBOX_SECRET);
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain('NO SUCH ORDER');
  }, 60_000);

  it('the tool holds only its own key: without SANDBOX_CONFIRM_SECRET it stops by name, even beside the right provider key, and nothing moves', async () => {
    const { orderId } = await realOrder('0030');
    const run = await runScript(orderId, undefined, { PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET });
    expect(run.code, run.stdout + run.stderr).toBe(2);
    expect(run.stderr).toContain('missing STOREFRONT_BASE, ORDER_ID or SANDBOX_CONFIRM_SECRET');
    expect((await publicState(orderId)).state, 'the provider key in its environment must open nothing for it').toBe('payment_pending');
  }, 60_000);

  it('the tool sends its own key and no other: a wrong provider key beside it changes nothing, the order is confirmed', async () => {
    const { orderId } = await realOrder('0031');
    const run = await runScript(orderId, SANDBOX_SECRET, { PAYMENT_WEBHOOK_SECRET: 'not-the-provider-key' });
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.stdout).toContain('CONFIRMED');
    expect((await publicState(orderId)).state).toBe('confirmed');
  }, 60_000);

  it("the provider's key still opens the money door: the tool's own composition, sent with PAYMENT_WEBHOOK_SECRET, confirms a real order", async () => {
    const { orderId } = await realOrder('0032');
    const before = await publicState(orderId);
    const amount = Number(before.body['amountPaidAtCheckout']);
    const signe = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' };
    const key = await mf.dispatchFetch(`http://c/checkout/webhook/leg-key/${encodeURIComponent(orderId)}?leg=checkout`, { headers: signe });
    const legKey = String(safeJson(await key.text())['legKey']);
    expect(key.status).toBe(200);
    const sent = await mf.dispatchFetch('http://c/checkout/webhook/payment', {
      method: 'POST',
      headers: signe,
      body: JSON.stringify(composeSandboxConfirmation(orderId, amount, new Date().toISOString(), legKey)),
    });
    expect(sent.status, await sent.clone().text()).toBe(200);
    expect((await publicState(orderId)).state).toBe('confirmed');
  }, 60_000);
});

/**
 * ═══ PORTE-D-ESSAI-1 — THE TOOL PLAYS THE PAYMENT AT HER DOOR TOO ═══
 *
 * Shop+ Build Spec §5.5: « product paid by MoMo at the door before custody
 * transfer; not COD », `amountDueAtDelivery = productSubtotal`; §6.3: « the
 * buyer enters the drop code last, after any door payment is
 * provider-confirmed ». The tool only ever confirmed the first payment, so a
 * practice order paid at the door stopped there: the rider waited for a
 * confirmation nobody could send, and her code never opened.
 *
 * The same SPAWNED SCRIPT, the workflow's « paiement_porte » tick set
 * (`PAIEMENT_PORTE`), against the same real Worker: one article alone, and a
 * supplier's package paid in one payment. What moved is asked of the order's
 * own record (its paid legs, to the franc) and of her code's own door. The two
 * walks a package needs a stored world for — a payment cut between its two
 * articles, a closed payment — are in colis.e2e.test.ts.
 */
describe('PORTE-D-ESSAI-1 — the founder plays the provider at her door', () => {
  const A_LA_PORTE = { PAIEMENT_PORTE: 'true' };
  const confirmerLeDebut = async (orderId: string): Promise<void> => {
    const run = await runScript(orderId, SANDBOX_SECRET);
    if (run.code !== 0) throw new Error(`setup: first payment ${run.stdout}${run.stderr}`);
  };
  const demander = async (orderId: string, n: string): Promise<void> => {
    const res = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}/door-charge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ holderRef: `holder-${n}`, commandId: `cmd-porte-${n}` }),
    });
    if (res.status !== 200) throw new Error(`setup: door-charge ${res.status} ${await res.text()}`);
  };
  /** The order's own record: what its door leg is, and the legs paid into it. */
  const registre = async (orderId: string) => {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit');
    const a = (await res.json()) as { doorLeg?: string; escrow: { paymentLegs: { legType: string; amount: number }[] } | null; reconAlerts: unknown[] };
    return {
      porte: a.doorLeg,
      payesALaPorte: (a.escrow?.paymentLegs ?? []).filter((l) => l.legType === 'door').map((l) => l.amount),
      alertes: a.reconAlerts.length,
    };
  };
  /** Séra's word that this delivery is over: what the rider recorded at her door, or her 15 minutes ended unpaid. */
  const refuser = async (orderId: string, pourquoi: Record<string, unknown>): Promise<void> => {
    const res = await mf.dispatchFetch('http://c/fulfillment/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
      body: JSON.stringify({
        name: 'delivery.refused.v1',
        envelope: { command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1' },
        payload: { order_id: orderId, task_id: `task-${orderId}`, ...pourquoi },
      }),
    });
    if (res.status !== 200) throw new Error(`setup: refus ${res.status} ${await res.text()}`);
  };
  const SANS_PAYER = { family: 'return', reason_code: 'insufficient_balance', fault_class: 'buyer', fee_retained: true };
  const RENDU = { rejection: 'valid_rejection', fault_class: 'seller' };
  const sonCode = async (orderId: string): Promise<number> =>
    (await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}/remise`, saVue(orderId))).status;

  /** Two articles of one supplier: one package, one delivery fee now, one payment at the door. */
  async function colisALaPorte(n: string) {
    const S = await seance(mf, `sand${n}`);
    const B = boutiqueDe(S, 'SAND');
    const created = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: S.bearer,
      body: JSON.stringify({
        commandId: `cmd-create-${n}`, id: B.id, resellerId: S.accountId,
        shortCode: B.shortCode, name: 'Boutique du fondateur', zone: 'Ouagadougou',
        category: 'Général', correlationId: `corr-${n}`, at: T0,
      }),
    });
    if (created.status !== 200) throw new Error(`setup: storefront ${created.status}`);
    await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    const pids = SUPPLY.map((v) => v.productVersionId);
    for (const [i, pid] of pids.entries()) {
      const pub = await mf.dispatchFetch('http://c/listings', {
        method: 'POST',
        headers: S.bearer,
        body: JSON.stringify({
          commandId: `cmd-listing-${n}-${i}`, listingId: `lst-${B.id}-${pid}`, storefrontId: B.id,
          resellerId: S.accountId, productVersionId: pid, offerVersion: pid.replace('pv-', 'ov-'),
          markup: 1_500, correlationId: `corr-${n}`, at: T0,
        }),
      });
      if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
    }
    const devis: { quoteId: string; amountDueAtDelivery: number }[] = [];
    for (const [i, pid] of pids.entries()) {
      const quoteRes = await mf.dispatchFetch('http://c/checkout/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: B.slug, pid, paymentMode: PORTE, zoneTo: 'Ouagadougou',
          attributionResellerId: S.accountId, requestKey: freshKey(), panier: pids,
        }),
      });
      const quote = safeJson(await quoteRes.text()) as { quoteId: string; amountDueAtDelivery: number };
      if (quoteRes.status !== 200) throw new Error(`setup: quote ${quoteRes.status}`);
      devis.push(quote);
      const held = await mf.dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commandId: `cmd-reserve-${n}-${i}`, holderRef: `holder-${n}` }),
      });
      if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
    }
    const paid = await mf.dispatchFetch('http://c/checkout/group', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        quoteIds: devis.map((q) => q.quoteId), holderRef: `holder-${n}`, commandId: `cmd-group-${n}`,
        contact: { phone: `7044${n}`, quartier: 'Dassasgho', repere: 'la boutique bleue' },
      }),
    });
    const group = safeJson(await paid.text());
    if (paid.status !== 200) throw new Error(`setup: group ${paid.status} ${JSON.stringify(group)}`);
    for (const c of (group['commandes'] ?? []) as { orderId: string; buyerRef: string }[]) jetons.set(c.orderId, c.buyerRef);
    const colis = (group['colis'] ?? []) as { packageId: string }[];
    expect(colis, 'the two articles must travel as ONE package').toHaveLength(1);
    const orderIds = devis.map((q) => `ord-${q.quoteId}`);
    const groupId = String(group['groupId']);
    const payerLaPorte = async (gardes: string[] = orderIds): Promise<number> => {
      const res = await mf.dispatchFetch(`http://c/checkout/group/${groupId}/porte`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packageId: colis[0]!.packageId, orderIds: gardes, holderRef: `holder-${n}`, commandId: `cmd-porte-${n}` }),
      });
      const j = safeJson(await res.text());
      if (res.status !== 200) throw new Error(`setup: porte ${res.status} ${JSON.stringify(j)}`);
      return Number(j['montant']);
    };
    return { groupId, orderIds, parts: devis.map((q) => q.amountDueAtDelivery), payerLaPorte };
  }

  it('the whole road at the door: her payment is asked, the tool confirms it, her product is paid to the franc and only then her code opens', async () => {
    const { orderId } = await realOrder('0101', PORTE);
    await confirmerLeDebut(orderId);
    await arriveeALaPorte(mf, orderId);
    const du = Number((await publicState(orderId)).body['amountDueAtDelivery']);
    expect(du, 'the product, B + M, is what is owed at her door').toBe(11_500);
    await demander(orderId, '0101');
    expect(await registre(orderId)).toEqual({ porte: 'due', payesALaPorte: [], alertes: 0 });
    expect(await sonCode(orderId), 'her code before the door payment is confirmed').toBe(404);

    const run = await runScript(orderId, SANDBOX_SECRET, A_LA_PORTE);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.stdout).toContain('PAID AT THE DOOR');
    expect(await registre(orderId)).toEqual({ porte: 'paid', payesALaPorte: [11_500], alertes: 0 });
    expect(await sonCode(orderId), 'her code once the door payment is confirmed').toBe(200);

    // A second run is the provider redelivering: said so, and nothing is paid twice.
    const encore = await runScript(orderId, SANDBOX_SECRET, A_LA_PORTE);
    expect(encore.code, encore.stdout + encore.stderr).toBe(0);
    expect(encore.stdout).toContain('ALREADY PAID AT THE DOOR');
    expect(await registre(orderId)).toEqual({ porte: 'paid', payesALaPorte: [11_500], alertes: 0 });
  }, 60_000);

  it('a package: handed ONE of its articles, the tool confirms its one payment, and each article is paid its own share', async () => {
    const c = await colisALaPorte('0102');
    await confirmerLeDebut(c.orderIds[0]!);
    for (const id of c.orderIds) await arriveeALaPorte(mf, id);
    const montant = await c.payerLaPorte();
    expect(montant).toBe(c.parts[0]! + c.parts[1]!);
    for (const id of c.orderIds) expect((await registre(id)).porte).toBe('due');

    const run = await runScript(c.orderIds[1]!, SANDBOX_SECRET, A_LA_PORTE);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.stdout).toContain('PAID AT THE DOOR');
    for (const [i, id] of c.orderIds.entries()) {
      expect(await registre(id), id).toEqual({ porte: 'paid', payesALaPorte: [c.parts[i]], alertes: 0 });
      expect(await sonCode(id), id).toBe(200);
    }
    // Its other article is the same payment: already paid, nothing sent again.
    const autre = await runScript(c.orderIds[0]!, SANDBOX_SECRET, A_LA_PORTE);
    expect(autre.code, autre.stdout + autre.stderr).toBe(0);
    expect(autre.stdout).toContain('ALREADY PAID AT THE DOOR');
  }, 60_000);

  it('before her payment at the door is asked, nothing is sent, for one article and for a package, and the run says what is missing', async () => {
    const { orderId } = await realOrder('0104', PORTE);
    await confirmerLeDebut(orderId);
    const c = await colisALaPorte('0105');
    await confirmerLeDebut(c.orderIds[0]!);
    for (const id of [orderId, c.orderIds[0]!]) {
      const run = await runScript(id, SANDBOX_SECRET, A_LA_PORTE);
      expect(run.code, run.stdout + run.stderr).toBe(1);
      expect(run.stderr).toContain('NOT ASKED YET');
      expect(await registre(id)).toEqual({ porte: 'due', payesALaPorte: [], alertes: 0 });
    }
  }, 60_000);

  it('once the delivery is over nothing is sent, and the run says it is over: her 15 minutes ended unpaid, the parcel refused before she tapped, one article of a package given back', async () => {
    // She asked to pay, then Séra's window ended unpaid: a confirmation now would take money for a delivery that is over.
    const { orderId: tropTard } = await realOrder('0109', PORTE);
    await confirmerLeDebut(tropTard);
    await arriveeALaPorte(mf, tropTard);
    await demander(tropTard, '0109');
    await refuser(tropTard, SANS_PAYER);
    // Refused before she tapped: waiting for her tap would wait for ever.
    const { orderId: refusee } = await realOrder('0110', PORTE);
    await confirmerLeDebut(refusee);
    await arriveeALaPorte(mf, refusee);
    await refuser(refusee, RENDU);
    // One article of a package given back; she pays for the other.
    const c = await colisALaPorte('0111');
    await confirmerLeDebut(c.orderIds[0]!);
    for (const id of c.orderIds) await arriveeALaPorte(mf, id);
    await refuser(c.orderIds[0]!, RENDU);
    expect(await c.payerLaPorte([c.orderIds[1]!])).toBe(c.parts[1]);

    for (const id of [tropTard, refusee, c.orderIds[0]!]) {
      const avant = (await publicState(id)).body;
      expect(avant, 'her own page carries nothing of the tool’s').not.toHaveProperty('refusee');
      const run = await runScript(id, SANDBOX_SECRET, A_LA_PORTE);
      expect(run.code, run.stdout + run.stderr).toBe(1);
      expect(run.stderr).toContain('nothing more is paid for this order at the door');
      expect(await registre(id), id).toEqual({ porte: 'due', payesALaPorte: [], alertes: 0 });
      // Her page, her refund's sum included, is what it was.
      expect((await publicState(id)).body, id).toEqual(avant);
    }
    // The article she keeps is paid, alone, for its own share.
    const garde = await runScript(c.orderIds[1]!, SANDBOX_SECRET, A_LA_PORTE);
    expect(garde.code, garde.stdout + garde.stderr).toBe(0);
    expect(garde.stdout).toContain('PAID AT THE DOOR');
    expect(await registre(c.orderIds[1]!)).toEqual({ porte: 'paid', payesALaPorte: [c.parts[1]], alertes: 0 });
    expect(await registre(c.orderIds[0]!)).toEqual({ porte: 'due', payesALaPorte: [], alertes: 0 });
  }, 60_000);

  it('refuses by name what it cannot be: a first payment still waiting, an order with nothing due at the door, a group’s number, both ticks at once', async () => {
    const { orderId: attend } = await realOrder('0106', PORTE);
    const tot = await runScript(attend, SANDBOX_SECRET, A_LA_PORTE);
    expect(tot.code, tot.stdout + tot.stderr).toBe(1);
    expect(tot.stderr).toContain("REFUSING: the order is 'payment_pending'");
    expect((await publicState(attend)).state, 'the door tick must never confirm the first payment').toBe('payment_pending');

    const { orderId: prepaye } = await realOrder('0107');
    await confirmerLeDebut(prepaye);
    const rien = await runScript(prepaye, SANDBOX_SECRET, A_LA_PORTE);
    expect(rien.code, rien.stdout + rien.stderr).toBe(1);
    expect(rien.stderr).toContain('REFUSING: nothing is due at the door');

    const groupe = await runScript(`grp-${'0'.repeat(40)}`, SANDBOX_SECRET, A_LA_PORTE);
    expect(groupe.code, groupe.stdout + groupe.stderr).toBe(1);
    expect(groupe.stderr).toContain('REFUSING: a door payment is found by an article');

    const deux = await runScript(attend, SANDBOX_SECRET, { ...A_LA_PORTE, REMBOURSEMENT: 'true' });
    expect(deux.code, deux.stdout + deux.stderr).toBe(1);
    expect(deux.stderr).toContain('REFUSING: tick one box only');
    expect((await publicState(attend)).state).toBe('payment_pending');
  }, 60_000);

  it('a wrong key and an unknown order stop it by name, at the door as at the first payment', async () => {
    const { orderId } = await realOrder('0108', PORTE);
    const cle = await runScript(orderId, 'not-the-sandbox-key', A_LA_PORTE);
    expect(cle.code).toBe(1);
    expect(cle.stderr).toContain('KEY READ REFUSED 401');
    const inconnue = await runScript('ord-does-not-exist', SANDBOX_SECRET, A_LA_PORTE);
    expect(inconnue.code).toBe(1);
    expect(inconnue.stderr).toContain('NO SUCH ORDER');
  }, 60_000);

  it('what the tool sends is the certified mock’s own door event, field for field, under a command id of its own', () => {
    const at = '2026-12-24T18:00:00.000Z';
    const provider = new MockPaymentProvider({});
    provider.initiateCharge({ orderId: 'ord-q-1', paymentAttemptId: 'leg-1', amount: 11_500, correlationId: 'corr-ord-q-1', requestedAtIso: at, legType: 'door' });
    const certifie = provider.webhookDeliveryPlan()[0]!.event;
    expect(certifie.name).toBe('payment.door_leg_confirmed.v1');
    const outil = composeSandboxDoorConfirmation('ord-q-1', 11_500, at, 'leg-1');
    expect({ ...outil, envelope: { ...outil.envelope, command_id: certifie.envelope.command_id } }).toEqual(certifie);
    // The same run twice is one redelivery; and never the first payment's id,
    // which the order has already heard and would absorb without paying.
    expect(outil.envelope.command_id).toBe(composeSandboxDoorConfirmation('ord-q-1', 11_500, at, 'leg-1').envelope.command_id);
    expect(outil.envelope.command_id).not.toBe(composeSandboxConfirmation('ord-q-1', 11_500, at, 'leg-1').envelope.command_id);
  });
});

describe('RB-3 — the gains read serves the FROZEN waterfall, franc-exact, founder-only', () => {
  it('a confirmed order’s split reconciles on the served bytes; unconfirmed and wrong keys get nothing', async () => {
    const { orderId } = await realOrder('0010');

    // ── BEFORE confirmation: no gains to explain — the row must be absent ──
    const gate = await mf.dispatchFetch('http://c/checkout/gains', {
      headers: { Authorization: `Bearer ${OPS_SECRET}` },
    });
    expect(gate.status).toBe(200);
    const before = (safeJson(await gate.text())['gains'] ?? []) as { orderId?: string }[];
    expect(before.some((g) => g.orderId === orderId)).toBe(false);

    // ── confirm through the founder's own tool (the real webhook road) ─────
    expect((await runScript(orderId, SANDBOX_SECRET)).code).toBe(0);

    const read = await mf.dispatchFetch('http://c/checkout/gains', {
      headers: { Authorization: `Bearer ${OPS_SECRET}` },
    });
    expect(read.status).toBe(200);
    const rows = (safeJson(await read.text())['gains'] ?? []) as Record<string, unknown>[];
    const row = rows.find((g) => g['orderId'] === orderId);
    expect(row, 'the confirmed order must carry a gains row').toBeDefined();
    const s = row!['split'] as Record<string, number>;

    // ═══ TEN LAWS #1 ON THE SERVED BYTES — to the franc, not to the idea ═══
    // The listing: B=10 000 · C=1 000 · M=1 500; the quote's own delivery fee
    // rides in s.deliveryFee. Every identity checked on what the FOUNDER will
    // actually read:
    expect(s['sellerBasePrice']).toBe(10_000);
    expect(s['sellerFundedCommission']).toBe(1_000);
    expect(s['resellerMarkup']).toBe(1_500);
    expect(s['productSubtotal'], 'productSubtotal = B + M').toBe(11_500);
    expect(s['buyerTotal'], 'buyerTotal = B + M + D').toBe(11_500 + s['deliveryFee']!);
    // FRAIS-ZERO (founder 2026-08-25): both rates 0 — fees 0, nets whole.
    expect(s['sellerPlatformFee'], 'seller fee = rate 0 · B').toBe(0);
    expect(s['sellerNet'], 'seller net = B − C − fee (the commission is SELLER-funded)').toBe(9_000);
    expect(s['resellerPlatformFee'], 'reseller fee = rate 0 · (C + M)').toBe(0);
    expect(s['resellerNet'], 'reseller net = (C + M) − fee').toBe(2_500);

    // ── the door: founder key only, one uniform refusal ────────────────────
    expect(
      (await mf.dispatchFetch('http://c/checkout/gains', { headers: { Authorization: 'Bearer wrong' } }))
        .status,
    ).toBe(401);
    expect((await mf.dispatchFetch('http://c/checkout/gains')).status).toBe(401);

    // ── and the PUBLIC order view still leaks none of it (SP-I03) ──────────
    const pub = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}`, saVue(orderId));
    expect(pub.status).toBe(200);
    const pubText = await pub.text();
    for (const secret of ['sellerNet', 'resellerNet', 'sellerPlatformFee', 'sellerBasePrice']) {
      expect(pubText, `${secret} on the buyer view`).not.toContain(secret);
    }
  }, 60_000);
});

/**
 * ═══ SE-LIVE-5b — SÉRA'S VALIDATED SIGNAL BECOMES SETTLEMENT RECORDS ═══
 *
 * The event below is byte-shaped as the CUSTODY SPINE emits it
 * (sera `custody-spine.ts`, `confirmDropAndEmitEligibility`): name
 * `delivery.validated.v1`, envelope correlation `corr-{orderId}` (the
 * order's own, minted at creation — order-do.ts), actor
 * `custody-service:e1`, payload {order_id, task_id, validation_id,
 * result, settlement_eligibility} + the 5b `supplier_ref` the signal
 * carries because the storefront domain never learns a supplier. Any
 * drift in the sera emitter must be mirrored here BY HAND, eyes open.
 */
describe('SE-LIVE-5b — the delivered order settles, copied from the frozen quote', () => {
  const validatedEvent = (orderId: string, over: Record<string, unknown> = {}) => ({
    name: 'delivery.validated.v1',
    envelope: {
      command_id: `eligibility-${orderId}`,
      correlation_id: `corr-${orderId}`,
      aggregateVersion: 9,
      actor: 'custody-service:e1',
      serverTime: new Date().toISOString(),
      version: '1',
      ...(typeof over['correlation_id'] === 'string' ? { correlation_id: over['correlation_id'] } : {}),
    },
    payload: {
      order_id: orderId,
      task_id: `task-${orderId}`,
      validation_id: `val-${orderId}`,
      result: 'validated',
      settlement_eligibility: true,
      supplier_ref: 'supplier-sp001',
    },
  });

  const progress = (event: unknown, secret: string) =>
    mf.dispatchFetch('http://c/fulfillment/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify(event),
    });

  it('confirm → validated signal → exactly two Eligible obligations, franc-exact, once — and the buyer view leaks none of it', async () => {
    const { orderId } = await realOrder('0011');
    expect((await runScript(orderId, SANDBOX_SECRET)).code).toBe(0);

    const res = await progress(validatedEvent(orderId), PROGRESS_SECRET);
    const body = (safeJson(await res.text())) as { ok?: boolean; status?: string; obligations?: number };
    expect(res.status, 'the signal must be recorded').toBe(200);
    expect(body.status).toBe('recorded');
    expect(body.obligations, 'exactly two obligations — supplier and reseller').toBe(2);

    // ── the founder's gains row now says LIVRÉE, with the records ─────────
    const gains = await mf.dispatchFetch('http://c/checkout/gains', {
      headers: { Authorization: `Bearer ${OPS_SECRET}` },
    });
    const g = (safeJson(await gains.text())) as { gains?: Record<string, unknown>[] };
    const row = g.gains?.find((r) => r['orderId'] === orderId);
    expect(row, 'the delivered order still stands in the gains read').toBeDefined();
    expect(row!['livree'], 'the delivered truth').toBe(true);
    const obligations = row!['obligations'] as { party: string; amount: number; state: string }[];
    expect(obligations).toHaveLength(2);
    const supplier = obligations.find((o) => o.party.startsWith('supplier:'))!;
    const reseller = obligations.find((o) => o.party.startsWith('reseller:'))!;
    // COPIED from the frozen quote, to the franc (§5.6, B+I-05) — and the
    // supplier identity is the one the SIGNAL carried.
    expect(supplier.party).toBe('supplier:supplier-sp001');
    // FRAIS-ZERO (founder 2026-08-25): fees 0 — obligations carry the whole nets.
    expect(supplier.amount, 'supplier obligation = sellerNet (B − C − fee)').toBe(9_000);
    expect(supplier.state).toBe('Eligible');
    expect(reseller.amount, 'reseller obligation = resellerNet').toBe(2_500);
    expect(reseller.state).toBe('Eligible');
    // §5.4 reconciliation on the SERVED bytes: obligations + both platform
    // fees meet the stored subtotal exactly.
    const split = row!['split'] as Record<string, number>;
    expect(
      supplier.amount + reseller.amount + split['sellerPlatformFee']! + split['resellerPlatformFee']!,
      'obligations + fees == productSubtotal, to the franc',
    ).toBe(split['productSubtotal']);

    // ── redelivery absorbs: at-least-once, ONE fold ───────────────────────
    const again = await progress(validatedEvent(orderId), PROGRESS_SECRET);
    expect(((safeJson(await again.text())) as { status?: string }).status).toBe('duplicate');
    const gains2 = await mf.dispatchFetch('http://c/checkout/gains', {
      headers: { Authorization: `Bearer ${OPS_SECRET}` },
    });
    const row2 = ((safeJson(await gains2.text())) as { gains?: Record<string, unknown>[] }).gains?.find(
      (r) => r['orderId'] === orderId,
    );
    expect((row2!['obligations'] as unknown[]).length, 'a redelivery must not double the records').toBe(2);

    // ── the PUBLIC order view carries none of it (SP-I03) ─────────────────
    const pub = await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}`, saVue(orderId));
    expect(pub.status).toBe(200);
    const pubText = await pub.text();
    for (const secret of ['obligations', 'Eligible', 'supplier:', 'sellerNet']) {
      expect(pubText, `${secret} on the buyer view`).not.toContain(secret);
    }
  }, 60_000);

  it('the spine refuses by NAME: wrong correlation, and an order never confirmed', async () => {
    const { orderId: paid } = await realOrder('0012');
    expect((await runScript(paid, SANDBOX_SECRET)).code).toBe(0);
    const wrong = await progress(validatedEvent(paid, { correlation_id: 'corr-autre' }), PROGRESS_SECRET);
    expect(wrong.status, 'a foreign correlation is refused loudly').toBe(409);
    expect(((safeJson(await wrong.text())) as { reason?: string }).reason).toBe('wrong_correlation');

    const { orderId: unpaid } = await realOrder('0013');
    const early = await progress(validatedEvent(unpaid), PROGRESS_SECRET);
    expect(early.status, 'no settlement before confirmation').toBe(409);
    expect(((safeJson(await early.text())) as { reason?: string }).reason).toBe('out_of_order');
  }, 60_000);

  it('the door: wrong secret is a 401 and records nothing', async () => {
    const { orderId } = await realOrder('0014');
    expect((await runScript(orderId, SANDBOX_SECRET)).code).toBe(0);
    expect((await progress(validatedEvent(orderId), 'mauvaise-cle')).status).toBe(401);
    const gains = await mf.dispatchFetch('http://c/checkout/gains', {
      headers: { Authorization: `Bearer ${OPS_SECRET}` },
    });
    const row = ((safeJson(await gains.text())) as { gains?: Record<string, unknown>[] }).gains?.find(
      (r) => r['orderId'] === orderId,
    );
    expect(row!['livree'], 'a refused signal must not deliver an order').toBe(false);
  }, 60_000);
});
