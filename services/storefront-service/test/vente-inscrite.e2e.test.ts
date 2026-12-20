import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { cleC, seance, boutiqueDe } from './seance';
import { MINUTE, vieillir } from './vieillir';

/**
 * ═══ VENTE-INSCRITE-1 — A PAID SALE REACHES HER « MES VENTES » EVEN WHEN HER
 * BOOK COULD NOT BE REACHED AT THE MOMENT OF PAYMENT — on the REAL Worker
 * (miniflare on the shipped bundle; every Durable Object real; only Boutik+'s
 * OFFER service stood in, to the bounds `ventes-livrees-lien` uses) ═══
 *
 * A sale enters her list when its payment is confirmed: the order tells her
 * sales book « this order is hers ». That message was one try, its failure
 * swallowed, and only a REDELIVERED payment message tried again. A provider
 * that delivers once (the normal case) left a paid sale missing from her
 * « Mes ventes » and « Mes gains » for ever, while the founder's board showed
 * it.
 *
 * Now the message is a row written WITH the confirmation, sent at once, and
 * sent again by the order's own alarm until her book has taken it — the rule
 * every other message of the order already follows.
 *
 * How the book is « down » without standing in for any app code: the first
 * world is the same Worker started WITHOUT her sales book's binding (exactly
 * what a missing or unreachable book looks like to the order). The world is
 * then stopped, made two hours older (`vieillir`, so the alarm's backoff has
 * passed), and started again WITH the binding. Her own sales read, on her own
 * session, is asked first; the order's ledger after.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'vente-inscrite-'));
const persistControle = mkdtempSync(join(tmpdir(), 'vente-inscrite-controle-'));
const T0 = '2026-12-20T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-vin01';
const FULFILL_SECRET = 'test-fulfillment-write-secret-vin01';

const SUPPLY = [
  {
    productVersionId: 'pv-vin-1',
    offerVersion: 'ov-vin-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 50,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

let mf: Miniflare | undefined;

function monter(avecSonCarnet: boolean, dossier: string): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      COMPTES: 'ResellerAccountsDO',
      ...(avecSonCarnet ? { RESELLER: 'ResellerFeedDO' } : {}),
    },
    durableObjectsPersist: dossier,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: cleC.Authorization.slice('Bearer '.length),
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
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
}

const monde = (): Miniflare => {
  if (mf === undefined) throw new Error('no world is running');
  return mf;
};

afterAll(async () => {
  await mf?.dispose().catch(() => undefined);
  rmSync(persist, { recursive: true, force: true });
  rmSync(persistControle, { recursive: true, force: true });
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function jusqua<T>(lire: () => Promise<T>, ok: (v: T) => boolean, ms = 20_000): Promise<T> {
  const fin = Date.now() + ms;
  let v = await lire();
  while (!ok(v) && Date.now() < fin) {
    await pause(150);
    v = await lire();
  }
  return v;
}

type Seance = Awaited<ReturnType<typeof seance>>;

/** Her shop online, and a FULL_PREPAY order under her attribution — not yet paid. */
async function commande(S: Seance, n: string): Promise<{ orderId: string; paye: number }> {
  const B = boutiqueDe(S, 'VIN');
  const created = await monde().dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique de Salimata', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-vin-${n}`, at: T0,
    }),
  });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status}`);
  await monde().dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  const pub = await monde().dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-vin-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-vin-1', offerVersion: 'ov-vin-1',
      markup: 1_500, correlationId: `corr-vin-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await monde().dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-vin-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: `rk-vin-${n}-${'x'.repeat(10)}`,
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string; amountPaidAtCheckout?: number };
  if (typeof quote.quoteId !== 'string') throw new Error(`setup: quote ${quoteRes.status}`);
  const held = await monde().dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` }),
  });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
  const ordered = await monde().dispatchFetch('http://c/checkout/order', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
      contact: { phone: '76 55 44 33', quartier: 'Gounghin', repere: 'en face de la pharmacie' },
    }),
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status}`);
  return { orderId: `ord-${quote.quoteId}`, paye: Number(quote.amountPaidAtCheckout) };
}

async function ordre(orderId: string, path: string): Promise<Record<string, unknown>> {
  const ns = await monde().getDurableObjectNamespace('ORDER');
  return safeJson(await (await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`)).text());
}

/** The provider's confirmation of the checkout leg, delivered ONCE. */
async function payer(orderId: string, paye: number): Promise<void> {
  const legKey = ((await ordre(orderId, '/entry/audit'))['legKeys'] as Record<string, string> | undefined)?.['checkout'];
  if (legKey === undefined) throw new Error(`no checkout leg key on ${orderId}`);
  const paid = await monde().dispatchFetch('http://c/checkout/webhook/payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET },
    body: JSON.stringify({
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: {
        command_id: `whk-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1,
        actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1',
      },
      payload: {
        provider: 'sandbox-provider', payment_attempt_id: legKey,
        collectRef: `collect-${orderId}`, amount: paye,
        fee: 0, status: 'held', order_id: orderId, redelivery: false,
      },
    }),
  });
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status}`);
}

/** Her own sales read, as her app makes it: the order ids her list holds. */
async function sesVentes(S: Seance): Promise<string[]> {
  const res = await monde().dispatchFetch('http://c/reseller/ventes', { headers: { Authorization: S.bearer.Authorization } });
  const body = safeJson(await res.text());
  if (res.status !== 200) return [];
  return ((body['ventes'] as { orderId?: string }[] | undefined) ?? []).map((v) => String(v.orderId));
}

interface Rang { status?: string; attempts?: number }
const rangDe = async (orderId: string): Promise<Rang | undefined> =>
  (await ordre(orderId, '/entry/outbox'))['inscriptionRevendeuse'] as Rang | undefined;

describe('VENTE-INSCRITE-1 — her paid sale reaches her list, whatever her book answered at payment', () => {
  it('her book unreachable when the payment is confirmed (one webhook, never redelivered): once it is back, the order sends the sale again and it shows in her « Mes ventes »', async () => {
    mf = monter(false, persist);
    const S = await seance(monde(), 'vin');
    const c = await commande(S, 'a');
    await payer(c.orderId, c.paye);
    // The order's alarm has run once (Boutik+'s message is its first wire) — her book was asked and could not answer.
    const boite = await jusqua(() => ordre(c.orderId, '/entry/outbox'), (b) => (b['outbox'] as Rang | undefined)?.status === 'delivered');
    expect((boite['outbox'] as Rang | undefined)?.status, 'the alarm ran in the first world').toBe('delivered');
    await mf.dispose();
    mf = undefined;

    vieillir(persist, 120 * MINUTE);
    mf = monter(true, persist);
    const vues = await jusqua(() => sesVentes(S), (ids) => ids.includes(c.orderId));
    expect(vues, 'her « Mes ventes » holds the paid sale').toContain(c.orderId);
    const rang = await jusqua(() => rangDe(c.orderId), (r) => r?.status === 'delivered');
    expect(rang?.status, 'the order\'s ledger: her book took the sale').toBe('delivered');
    expect(rang?.attempts ?? 0, 'it took more than the one try at payment').toBeGreaterThan(1);
    await mf.dispose();
    mf = undefined;
  }, 90_000);

  it('CONTROL — her book reachable: the sale is in her list the moment the payment answer comes back, in one try', async () => {
    mf = monter(true, persistControle);
    const S = await seance(monde(), 'vinc');
    const c = await commande(S, 'b');
    await payer(c.orderId, c.paye);
    expect(await sesVentes(S), 'no alarm waited for').toContain(c.orderId);
    expect(await rangDe(c.orderId)).toMatchObject({ status: 'delivered', attempts: 1 });
    await mf.dispose();
    mf = undefined;
  }, 60_000);
});
