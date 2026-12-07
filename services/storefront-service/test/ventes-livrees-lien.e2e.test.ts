import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { RESELLER_FEED_NAME } from '../worker/reseller-feed-do';
import { cleC, seance, boutiqueDe } from './seance';
import { cles, effacer, fichierDe, valeur } from './registre-stockage';
import { MINUTE, vieillir } from './vieillir';

/**
 * ═══ A DELIVERED SALE COUNTS ON HER BOUTIQUE ONLY WHEN NO §6.5 HOLD STANDS ON
 * IT — on the REAL Worker (miniflare on the shipped bundle; every Durable
 * Object real; only Boutik+'s OFFER service stood in, to the bounds
 * `related-party.e2e` uses) ═══
 *
 *   « Auto-void commission: same verified identity / phone / … During
 *     investigation commission is held » · « on clear → paid » · « on
 *     violation → the commission stays with the platform »
 *
 * Her « ventes livrées » is the count a buyer reads on her page, and the one
 * that earns her « Vendeuse vérifiée ». The rule every road that counts it
 * reads (the founder's ruling, safest default): a sale on which a related-
 * party hold stands is not counted while it is held, is counted once he
 * clears it, and is never counted on a violation. The roads are Séra's
 * delivery, its redelivery, the decision the order makes later on its own
 * alarm, his ruling, and her own sales read.
 *
 * The count is asked of her page, `GET /s/{slug}` — what a buyer reads. A
 * mark left before this rule is planted through the feed book's own internal
 * door, exactly as the order wrote it then. The one-time catch-up is woken by
 * putting the feed book back as an older Worker left it (rows, no marks, no
 * receipt) with the world stopped, and its marks are read from the stopped
 * book itself. Her number is never put in any failure message here.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'ventes-livrees-lien-'));
const persistReprise = mkdtempSync(join(tmpdir(), 'ventes-livrees-lien-reprise-'));
const T0 = '2026-12-06T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-vll01';
const PROGRESS_SECRET = 'test-progress-write-secret-vll01';
const FULFILL_SECRET = 'test-fulfillment-write-secret-vll01';

const SUPPLY = [
  {
    productVersionId: 'pv-vll-1',
    offerVersion: 'ov-vll-1',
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

function monter(comptes: boolean, dossier = persist): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO',
      ...(comptes ? { COMPTES: 'ResellerAccountsDO' } : {}),
    },
    durableObjectsPersist: dossier,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: cleC.Authorization.slice('Bearer '.length),
      PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
          return Response.json({ ok: true, status: 'registered' });
        }
        if (request.method === 'POST' && path === '/fulfillment/delivered') {
          return Response.json({ ok: true, status: 'delivered', deliveredAt: new Date().toISOString() });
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
  rmSync(persistReprise, { recursive: true, force: true });
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

type Seance = Awaited<ReturnType<typeof seance>>;

/** Her registered number, as the accounts book holds it — never printed. */
async function sonNumero(S: Seance): Promise<string> {
  const res = await monde().dispatchFetch('http://c/reseller/profile', { method: 'POST', headers: S.bearer, body: JSON.stringify({}) });
  const body = safeJson(await res.text());
  if (res.status !== 200 || typeof body['phone'] !== 'string') throw new Error(`setup: profile ${res.status}`);
  return body['phone'];
}

/** The buyer typed her number the way people do: no country code, spaces of her own. */
const commeTape = (registered: string): string => {
  const digits = registered.replace(/\D/g, '').replace(/^226(?=\d{8}$)/, '');
  return `${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 6)} ${digits.slice(6)}`;
};

/** Her shop online, and a FULL_PREPAY order under her attribution with the given buyer number — not yet paid. */
async function commande(S: Seance, n: string, phoneAcheteuse: string): Promise<{ orderId: string; slug: string; paye: number }> {
  const B = boutiqueDe(S, 'VLL');
  const created = await monde().dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique de Salimata', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-vll-${n}`, at: T0,
    }),
  });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status}`);
  await monde().dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  const pub = await monde().dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-vll-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-vll-1', offerVersion: 'ov-vll-1',
      markup: 1_500, correlationId: `corr-vll-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await monde().dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-vll-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: `rk-vll-${n}-${'x'.repeat(10)}`,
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
      contact: { phone: phoneAcheteuse, quartier: 'Gounghin', repere: 'en face de la pharmacie' },
    }),
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status}`);
  return { orderId: `ord-${quote.quoteId}`, slug: B.slug, paye: Number(quote.amountPaidAtCheckout) };
}

/** The provider's confirmation of the checkout leg, under the key the order charged with. */
async function payer(orderId: string, paye: number): Promise<void> {
  const nsOrd = await monde().getDurableObjectNamespace('ORDER');
  const auditRec = (await (await nsOrd.get(nsOrd.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
    legKeys?: Record<string, string>;
  };
  const legKey = auditRec.legKeys?.['checkout'];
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

/** Séra's validated delivery; the same call again is its redelivery. */
const livree = (orderId: string) =>
  monde().dispatchFetch('http://c/fulfillment/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
    body: JSON.stringify({
      name: 'delivery.validated.v1',
      envelope: {
        command_id: `eligibility-${orderId}`, correlation_id: `corr-${orderId}`,
        aggregateVersion: 9, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1',
      },
      payload: {
        order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`,
        result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-vll-001',
      },
    }),
  });

/** THE FOUNDER'S ruling, on key C. */
const trancher = (orderId: string, outcome: 'clear' | 'violation') =>
  monde().dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party/resolve`, {
    method: 'POST', headers: cleC, body: JSON.stringify({ outcome }),
  });

/** THE FOUNDER'S read of the decision, on key C. */
async function decision(orderId: string): Promise<Record<string, unknown> | null> {
  const res = await monde().dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party`, { headers: cleC });
  return (safeJson(await res.text())['decision'] as Record<string, unknown> | null | undefined) ?? null;
}

/** Her own sales read, as her app makes it. */
async function sesVentes(S: Seance): Promise<void> {
  const res = await monde().dispatchFetch('http://c/reseller/ventes', { headers: { Authorization: S.bearer.Authorization } });
  expect(res.status, 'her sales read').toBe(200);
  await res.text();
}

/** What a buyer reads on her page: the delivered-sales count. */
async function compte(slug: string): Promise<unknown> {
  const res = await monde().dispatchFetch(`http://c/s/${slug}`);
  expect(res.status).toBe(200);
  return safeJson(await res.text())['ventesLivrees'];
}

/** A mark as the order left it before this rule: through the feed book's own internal door. */
async function marqueAncienne(S: Seance, orderId: string): Promise<void> {
  const ns = await monde().getDurableObjectNamespace('RESELLER');
  const res = await ns.get(ns.idFromName(RESELLER_FEED_NAME)).fetch('https://do/livrees/marquer', {
    method: 'POST', body: JSON.stringify({ resellerId: S.accountId, orderIds: [orderId] }),
  });
  expect(safeJson(await res.text())['nouvelles'], 'the old mark is planted').toBe(1);
}

/** Her own-number sale, paid and delivered: the order holds her line (auto-void). */
async function venteRetenue(etiquette: string, n: string): Promise<{ S: Seance; orderId: string; slug: string }> {
  const S = await seance(monde(), etiquette);
  const { orderId, slug, paye } = await commande(S, n, commeTape(await sonNumero(S)));
  await payer(orderId, paye);
  expect((await livree(orderId)).status, 'Séra\'s delivery').toBe(200);
  expect((await decision(orderId))?.['outcome'], 'the order holds her line').toBe('auto_void');
  return { S, orderId, slug };
}

/** The four sales of the first world, in the order the tests make them. */
const vues: { orderId: string; slug: string; resellerId: string }[] = [];

describe('her delivered-sales count — not counted while held, counted once cleared, never on a violation', () => {
  it('held: Séra\'s delivery, its redelivery and her own sales read leave it uncounted; the founder clears it and it counts once', async () => {
    mf = monter(true);
    const { S, orderId, slug } = await venteRetenue('vll1', '0001');
    vues.push({ orderId, slug, resellerId: S.accountId });
    expect(await compte(slug), 'held, after the delivery').toBe(0);
    expect((await livree(orderId)).status, 'Séra\'s redelivery').toBe(200);
    expect(await compte(slug), 'held, after the redelivery').toBe(0);
    await sesVentes(S);
    expect(await compte(slug), 'held, after her sales read').toBe(0);

    expect((await trancher(orderId, 'clear')).status).toBe(200);
    expect(await compte(slug), 'cleared').toBe(1);
    await sesVentes(S);
    expect((await livree(orderId)).status).toBe(200);
    expect(await compte(slug), 'cleared, counted once').toBe(1);
  });

  it('a violation: never counted, whatever road comes after', async () => {
    const { S, orderId, slug } = await venteRetenue('vll2', '0002');
    vues.push({ orderId, slug, resellerId: S.accountId });
    expect((await trancher(orderId, 'violation')).status).toBe(200);
    expect(await compte(slug), 'after the ruling').toBe(0);
    expect((await livree(orderId)).status).toBe(200);
    await sesVentes(S);
    expect(await compte(slug), 'after a redelivery and her sales read').toBe(0);
  });

  it('a mark left before this rule on a held sale: the founder\'s violation ruling takes it back', async () => {
    const { S, orderId, slug } = await venteRetenue('vll3', '0003');
    vues.push({ orderId, slug, resellerId: S.accountId });
    await marqueAncienne(S, orderId);
    expect(await compte(slug), 'the old mark counts').toBe(1);
    expect((await trancher(orderId, 'violation')).status).toBe(200);
    expect(await compte(slug), 'after the violation ruling').toBe(0);
  });

  it('a mark left before this rule on a held sale: her own sales read takes it back while the hold stands', async () => {
    const { S, orderId, slug } = await venteRetenue('vll4', '0004');
    vues.push({ orderId, slug, resellerId: S.accountId });
    await marqueAncienne(S, orderId);
    expect(await compte(slug), 'the old mark counts').toBe(1);
    await sesVentes(S);
    expect(await compte(slug), 'after her sales read').toBe(0);
  });

  it('the one-time catch-up over a book an older Worker left (rows, no marks, no receipt) marks the cleared sale and none of the three held ones', async () => {
    expect(vues).toHaveLength(4);
    const hex = (await monde().getDurableObjectNamespace('RESELLER')).idFromName(RESELLER_FEED_NAME).toString();
    await mf!.dispose();
    mf = undefined;
    const f = fichierDe(persist, 'ResellerFeedDO', hex);
    effacer(f, ['livree', 'rattrapage:']);
    expect(cles(f, 'livree'), 'no mark and no count left').toEqual([]);

    mf = monter(true);
    const fin = Date.now() + 20_000;
    while ((await compte(vues[0]!.slug)) !== 1 && Date.now() < fin) await pause(200);
    await pause(1500);
    await mf.dispose();
    mf = undefined;

    const recu = valeur<{ lignes: number; marquees: number; fin?: string }>(f, 'rattrapage:livrees');
    expect(recu?.fin, 'the catch-up ran to its end').toBeDefined();
    expect(recu?.lignes).toBe(4);
    expect(recu?.marquees).toBe(1);
    const [clair] = vues;
    expect(cles(f, 'livree:'), 'the one mark is the cleared sale\'s').toEqual([`livree:${encodeURIComponent(clair!.resellerId)}:${clair!.orderId}`]);
  });

  it('delivered while the accounts book cannot answer, then held by the order\'s own later decision: the count it had is taken back', async () => {
    mf = monter(true, persistReprise);
    const S = await seance(monde(), 'vll5');
    const { orderId, slug, paye } = await commande(S, '0005', commeTape(await sonNumero(S)));
    await mf.dispose();

    // A deploy where the accounts book cannot be asked: paid, delivered, nothing decided.
    mf = monter(false, persistReprise);
    await payer(orderId, paye);
    expect((await livree(orderId)).status).toBe(200);
    expect(await decision(orderId), 'nothing decided yet').toBeNull();
    expect(await compte(slug), 'no hold stands yet').toBe(1);
    await pause(1500);
    await mf.dispose();

    // Past every retry the order booked, the book is bound again: the order decides on its own alarm.
    vieillir(persistReprise, 61 * MINUTE);
    mf = monter(true, persistReprise);
    const fin = Date.now() + 20_000;
    while ((await decision(orderId)) === null && Date.now() < fin) await pause(200);
    expect((await decision(orderId))?.['outcome'], 'decided by the order itself').toBe('auto_void');
    let lu = await compte(slug);
    while (lu !== 0 && Date.now() < fin) {
      await pause(200);
      lu = await compte(slug);
    }
    expect(lu, 'held by the later decision').toBe(0);
    await mf.dispose();
    mf = undefined;
  }, 120_000);
});
