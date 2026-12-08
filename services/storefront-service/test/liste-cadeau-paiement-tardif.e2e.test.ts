import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeSandboxRefund } from '../../../scripts/sandbox-payment-confirm.mjs';
import { OPS_SECRET, seance, boutiqueDe } from './seance';

/**
 * ═══ A WISH SET ASIDE FOR A PAYMENT THAT CAME TOO LATE IS OFFERED AGAIN,
 *     on the REAL combined Worker ═══
 *
 * A friend's payment first asks her list to set the wish aside for her
 * order, and only once the list has answered is her payment judged. Her
 * attempt can end while that question is out: the provider's answer to her
 * charge was lost, and the provider took the money anyway. Her money then
 * arrives after her attempt ended — recorded, never a sale, given back in
 * full — and the wish her order set aside must be offered again, so the next
 * friend can give it.
 *
 * The state is reached through the real objects, in the order the code
 * allows. Her charge times out (the certified sandbox's knob: the provider
 * took the money), so her attempt ends. The list receives the very request
 * her payment sends it — the setting-aside the list had already answered
 * when her attempt ended. Then the provider's confirmation arrives. That is
 * exactly where her payment stands when the list's answer comes back: the
 * wish held for her order, her attempt over, her money in. Asked of the
 * list's own read and the order's own book.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'liste-tardif-'));
const WEBHOOK_SECRET = 'test-payment-webhook-secret-lt001';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
/** The certified sandbox's time-out knob: each order's first charge times out, and the provider took the money. */
const COLLECTE = { timeoutFirstNInitiates: 1, timeoutCollects: true };

const SUPPLY = [
  {
    productVersionId: 'pv-lt-1', offerVersion: 'ov-lt-1', basePrice: 10_000, resellerCommission: 1_000, available: 9,
    productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
  },
];
const LIVRAISON = { telephone: '70123457', quartier: 'Dassasgho', repere: 'Portail vert, cour commune', zone: 'Dassasgho, Ouagadougou' };

/** What Boutik+ was told is confirmed — one entry per order the Worker sold. */
const confirmees: string[] = [];

let mf: Miniflare;
beforeAll(() => {
  mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
      DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', WISHLIST: 'WishlistDO',
      COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify(COLLECTE),
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
          const corps = (await request.json().catch(() => null)) as { payload?: { orderId?: string; order_id?: string } } | null;
          confirmees.push(String(corps?.payload?.orderId ?? corps?.payload?.order_id ?? JSON.stringify(corps)));
          return Response.json({ ok: true, status: 'registered' });
        }
        const single = /^\/supply-projection\/([^/]+)$/.exec(path);
        if (single) {
          const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
          if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
          return Response.json({ version: 1, asOf: new Date().toISOString(), value });
        }
        return Response.json({ status: 'not_found' }, { status: 404 });
      },
    },
  });
});

afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

const sur = (t: string): Record<string, unknown> => {
  try {
    return JSON.parse(t) as Record<string, unknown>;
  } catch {
    return {};
  }
};
async function appel(path: string, init: RequestInit = {}) {
  const res = await mf.dispatchFetch(`http://c${path}`, init as never);
  const text = await res.text();
  return { status: res.status, text, json: sur(text) };
}
const poste = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  appel(path, { method: 'POST', headers, body: JSON.stringify(body) });

async function boutique(n: string): Promise<{ slug: string; resellerId: string }> {
  const S = await seance(mf, `lt${n}`);
  const B = boutiqueDe(S, 'LT');
  const T = new Date().toISOString();
  const cree = await poste('/storefronts', {
    commandId: `cmd-create-lt-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Awa',
    zone: 'Ouagadougou', category: 'Général', correlationId: `corr-lt-${n}`, at: T,
  }, S.bearer);
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.text}`);
  await poste(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  const pub = await poste('/listings', {
    commandId: `cmd-listing-lt-${n}`, listingId: `lst-${B.id}-pv-lt-1`, storefrontId: B.id, resellerId: S.accountId,
    productVersionId: 'pv-lt-1', offerVersion: 'ov-lt-1', markup: 1_500, correlationId: `corr-lt-${n}`, at: T,
  }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  return { slug: B.slug, resellerId: S.accountId };
}

async function registre(orderId: string): Promise<Record<string, unknown>> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return sur(await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).text());
}
/** The list's own record of who holds each mark, as its creator's key reads it. */
async function cadeaux(token: string, editCle: string): Promise<unknown> {
  const ns = await mf.getDurableObjectNamespace('WISHLIST');
  const lu = await ns
    .get(ns.idFromName(`liste:${token}`))
    .fetch('https://do/entry/cadeaux', { method: 'POST', body: JSON.stringify({ editCle }) });
  return sur(await lu.text())['cadeaux'];
}
async function vue(orderId: string, buyerRef: string): Promise<Record<string, unknown>> {
  return (await appel(`/checkout/order/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${buyerRef}` } })).json;
}
async function jusqua(lire: () => Promise<boolean>, quoi: string): Promise<void> {
  const fin = Date.now() + 10_000;
  while (!(await lire())) {
    if (Date.now() > fin) throw new Error(`never: ${quoi}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** The list's own public read: is this wish shown as given? */
async function estOffert(token: string, pid: string): Promise<boolean | undefined> {
  const lu = await appel(`/listes/${encodeURIComponent(token)}`);
  return ((lu.json['liste'] as { articles?: { pid: string; offert: boolean }[] } | undefined)?.articles ?? []).find((x) => x.pid === pid)?.offert;
}

/** One friend's road to a created order: list price → hold → order. Her first charge times out here. */
async function amie(b: { slug: string; resellerId: string }, token: string, n: string) {
  const q = await poste('/checkout/quote', {
    slug: b.slug, pid: 'pv-lt-1', paymentMode: 'FULL_PREPAY', listeRef: token, attributionResellerId: b.resellerId,
    requestKey: `rk-lt-${n}-${'y'.repeat(10)}`,
  });
  expect(q.status, q.text).toBe(200);
  const quoteId = String(q.json['quoteId']);
  const r = await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-reserve-lt-${n}`, holderRef: `holder-lt-${n}` });
  expect(r.status, r.text).toBe(200);
  const o = await poste('/checkout/order', { quoteId, holderRef: `holder-lt-${n}`, commandId: `cmd-order-lt-${n}`, listeRef: token });
  expect(o.status, o.text).toBe(200);
  return { quoteId, orderId: `ord-${quoteId}`, buyerRef: String(o.json['buyerRef']), montant: Number(q.json['amountPaidAtCheckout']) };
}

/** The provider confirms the checkout leg, under the key the order actually holds. */
async function payer(orderId: string, montant: number) {
  const legKey = ((await registre(orderId))['legKeys'] as Record<string, string> | undefined)?.['checkout'];
  if (legKey === undefined) throw new Error(`no checkout key on ${orderId}`);
  return poste('/checkout/webhook/payment', {
    name: 'payment.checkout_leg_confirmed.v1',
    envelope: { command_id: `whk-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1, actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1' },
    payload: { provider: 'sandbox-provider', payment_attempt_id: legKey, collectRef: `collect-${orderId}`, amount: montant, fee: 0, status: 'held', order_id: orderId, redelivery: false },
  }, signe);
}

describe('a wish set aside for a payment that came after its attempt ended is offered again', () => {
  it('her attempt ended while the list held the wish for her: her money comes back in full, the list offers the wish again, and the next friend gives it', async () => {
    const b = await boutique('0001');
    const cree = await poste('/listes', { slug: b.slug, nom: 'Awa', pids: ['pv-lt-1'], livraison: LIVRAISON });
    expect(cree.status, cree.text).toBe(200);
    const token = String(cree.json['token']);
    const editCle = String(cree.json['editCle']);

    // Her charge's answer was lost and the provider took the money: her attempt is over.
    const awa = await amie(b, token, 'a');
    expect((await registre(awa.orderId))['state']).toBe('payment_failed');

    // The list had already set the wish aside for her order (her payment's own request).
    const ns = await mf.getDurableObjectNamespace('WISHLIST');
    const mise = await ns
      .get(ns.idFromName(`liste:${token}`))
      .fetch('https://do/entry/offert', { method: 'POST', body: JSON.stringify({ pid: 'pv-lt-1', orderId: awa.orderId }) });
    expect(sur(await mise.text())['status'], 'the wish is held for her order').toBe('marked');
    expect(await estOffert(token, 'pv-lt-1')).toBe(true);
    expect(await cadeaux(token, editCle)).toEqual([{ pid: 'pv-lt-1', orderId: awa.orderId }]);

    // Her money arrives: after her attempt ended, so it is recorded and never sells.
    expect((await payer(awa.orderId, awa.montant)).status).toBe(200);
    expect((await registre(awa.orderId))['state'], 'her order is never sold').toBe('payment_failed');
    expect((await vue(awa.orderId, awa.buyerRef))['remboursement'], 'her money comes back in full').toEqual({ etat: 'en_cours', montant: awa.montant, motif: 'paiement' });

    // The list offers the wish again, on its own read.
    await jusqua(async () => (await estOffert(token, 'pv-lt-1')) === false, 'the wish is offered again');
    expect(await cadeaux(token, editCle), 'no mark is left for her order').toEqual([]);

    // Her refund completes on the provider's word.
    const demandes = await appel(`/checkout/webhook/refund-key/${encodeURIComponent(awa.orderId)}`, { headers: signe });
    expect(demandes.status, demandes.text).toBe(200);
    for (const l of demandes.json['remboursements'] as { refundKey: string; collectRef: string; amount: number }[]) {
      expect((await poste('/checkout/webhook/refund', composeSandboxRefund(awa.orderId, l, new Date().toISOString()), signe)).status).toBe(200);
    }
    expect((await vue(awa.orderId, awa.buyerRef))['remboursement']).toEqual({ etat: 'fait', montant: awa.montant, motif: 'paiement' });

    // The next friend gives it: her first charge times out too, she tries again, and the provider confirms.
    const binta = await amie(b, token, 'b');
    expect((await registre(binta.orderId))['state']).toBe('payment_failed');
    await jusqua(async () => ((await registre(binta.orderId))['release'] as { status?: string } | null)?.status === 'delivered', 'her hold is released');
    const encore = await poste('/checkout/order', { quoteId: binta.quoteId, holderRef: 'holder-lt-b', commandId: 'cmd-order-lt-b-retry', listeRef: token });
    expect(encore.status, encore.text).toBe(200);
    expect((await registre(binta.orderId))['state']).toBe('payment_pending');
    expect((await payer(binta.orderId, binta.montant)).status).toBe(200);
    expect((await registre(binta.orderId))['state'], 'the next friend’s gift is sold').toBe('confirmed');
    expect(await estOffert(token, 'pv-lt-1'), 'the wish is given').toBe(true);
    expect(await cadeaux(token, editCle), 'by her').toEqual([{ pid: 'pv-lt-1', orderId: binta.orderId }]);
    expect((await vue(binta.orderId, binta.buyerRef))['remboursement'] ?? null, 'nothing of hers is given back').toBeNull();
    await jusqua(async () => confirmees.includes(binta.orderId), 'Boutik+ hears of her sale');
    expect(confirmees.filter((id) => id === awa.orderId || id === binta.orderId), 'Boutik+ hears of one sale').toEqual([binta.orderId]);
  });
});
