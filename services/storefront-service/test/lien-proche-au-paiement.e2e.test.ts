import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { MOT_DE_PASSE, cleC, seance, boutiqueDe } from './seance';
import { fichierDe, valeur } from './registre-stockage';
import { lireTout } from './vieillir';

/**
 * ═══ Build Spec §6.5 — HER NUMBER AS IT STOOD WHEN THE SALE WAS PAID COUNTS,
 * on the REAL Worker (miniflare on the shipped bundle; every Durable Object
 * real; only Boutik+'s OFFER service stood in, to the bounds
 * `related-party.e2e` uses). ═══
 *
 *   « Auto-void commission: same verified identity / phone / mobile-money
 *     account, or reseller buying through their own account »
 *
 * The decision is made at delivery, days after the payment, and her number in
 * the accounts book can change in between (her profile, with her password).
 * So when the payment is confirmed the order asks the book, on its own alarm,
 * whether the buyer's number is hers — and keeps only that yes or no, never a
 * number. At delivery the commission is voided when that answer was yes OR
 * today's comparison matches.
 *
 * The outcome is asked of the founder's key-C read and of the order's own
 * store with the world stopped — never of an answer alone.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'lien-proche-au-paiement-'));
const T0 = '2026-12-06T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-lq001';
const PROGRESS_SECRET = 'test-progress-write-secret-lq001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-lq001';
const A_COMPARER = 'lien-proche-a-comparer';
const AU_PAIEMENT = 'lien-proche-au-paiement';

const SUPPLY = [
  {
    productVersionId: 'pv-lq-1',
    offerVersion: 'ov-lq-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 50,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

const confirmees = new Set<string>();
const livrees = new Set<string>();
let mf: Miniflare | undefined;

function monter(comptes: boolean): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO',
      ...(comptes ? { COMPTES: 'ResellerAccountsDO' } : {}),
    },
    durableObjectsPersist: persist,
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
          const body = (await request.json().catch(() => null)) as { payload?: { orderId?: string } } | null;
          if (typeof body?.payload?.orderId === 'string') confirmees.add(body.payload.orderId);
          return Response.json({ ok: true, status: 'registered' });
        }
        if (request.method === 'POST' && path === '/fulfillment/delivered') {
          const body = (await request.json().catch(() => null)) as { payload?: { order_id?: string } } | null;
          if (typeof body?.payload?.order_id === 'string') livrees.add(body.payload.order_id);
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
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Setup only: wait for a far side to have heard what it must, or say what is missing. */
async function attendre(ok: () => boolean, quoi: string, ms = 30_000): Promise<void> {
  const fin = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > fin) throw new Error(`setup: ${quoi} never happened`);
    await pause(100);
  }
}

type Seance = Awaited<ReturnType<typeof seance>>;

/** Her registered number, as the accounts book holds it. */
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

/** Her shop, her listing, a FULL_PREPAY quote, its hold and the order with the buyer's contact — not yet paid. */
async function commande(S: Seance, n: string, phoneAcheteuse: string): Promise<{ orderId: string; paye: number }> {
  const B = boutiqueDe(S, 'LQ');
  const created = await monde().dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique de Salimata', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-lq-${n}`, at: T0,
    }),
  });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${await created.text()}`);
  await monde().dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  const pub = await monde().dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-lq-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-lq-1', offerVersion: 'ov-lq-1',
      markup: 1_500, correlationId: `corr-lq-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await monde().dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-lq-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: `rk-lq-${n}-${'x'.repeat(10)}`,
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string; amountPaidAtCheckout?: number };
  if (typeof quote.quoteId !== 'string') throw new Error(`setup: quote ${quoteRes.status} ${JSON.stringify(quote)}`);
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
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${await ordered.text()}`);
  return { orderId: `ord-${quote.quoteId}`, paye: Number(quote.amountPaidAtCheckout) };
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
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${await paid.text()}`);
}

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
        result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-lq-001',
      },
    }),
  });

interface Obligation { party: string; amount: number; state: string; holds: string[] }

/** THE FOUNDER'S read, on key C: the decision and the ledger's lines as stored. */
async function lectureFondateur(orderId: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await monde().dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party`, { headers: cleC });
  return { status: res.status, body: safeJson(await res.text()) };
}

/** Her eight digits, without the country code or the spaces anyone types. */
const chiffres = (numero: string): string => numero.replace(/\D/g, '').replace(/^226(?=\d{8}$)/, '');

/** The order's stored keys whose value holds those digits in any string, spaces, signs and dashes set aside. Keys only: never the value. */
function rangsAvec(fichier: string, huit: string): string[] {
  if (!/^\d{8}$/.test(huit)) throw new Error('rangsAvec: not eight digits');
  const textes = (v: unknown): string[] =>
    typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(textes) : v !== null && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...textes(x)]) : [];
  return Object.entries(lireTout(fichier))
    .filter(([, v]) => textes(v).some((t) => t.replace(/[\s+\-.()]/g, '').includes(huit)))
    .map(([k]) => k);
}

describe('§6.5 — her number as it stood when the sale was paid counts at delivery', () => {
  it('her own number on a paid order, then she changes her number before delivery: the decision is still auto-void and her line is held', async () => {
    mf = monter(true);
    const S = await seance(monde(), 'lq1');
    const avant = await sonNumero(S);
    const { orderId, paye } = await commande(S, '0001', commeTape(avant));
    const hex = (await monde().getDurableObjectNamespace('ORDER')).idFromName(orderId).toString();
    await payer(orderId, paye);
    // The confirmed sale reaches Boutik+ on the order's alarm: that alarm has run.
    await attendre(() => confirmees.has(orderId), 'the confirmed sale at Boutik+');

    const change = await monde().dispatchFetch('http://c/reseller/profile', {
      method: 'POST', headers: S.bearer, body: JSON.stringify({ phone: '+226 76 55 44 33', currentPassword: MOT_DE_PASSE }),
    });
    expect(change.status).toBe(200);
    const apres = await sonNumero(S);
    expect(chiffres(apres) === chiffres(avant), 'the book now holds her new number').toBe(false);

    const res = await livree(orderId);
    expect(`${res.status} ${await res.text()}`).toBe('200 {"ok":true,"status":"recorded","obligations":2}');
    const lu = await lectureFondateur(orderId);
    expect(lu.status).toBe(200);
    const decision = lu.body['decision'] as Record<string, unknown> | null;
    expect(decision?.['outcome'], 'her number at payment was the buyer\'s').toBe('auto_void');
    expect(decision?.['signals']).toEqual({ identity: ['phone'], circumstantial: [] });
    const rows = (lu.body['obligations'] as Obligation[] | undefined) ?? [];
    const sienne = rows.find((o) => o.party.startsWith('reseller:'));
    expect(sienne?.state, 'her commission is held, never payable').toBe('Held');
    expect(sienne?.holds).toEqual(['related_party:auto_void']);
    expect(rows.find((o) => o.party.startsWith('supplier:'))?.state).toBe('Eligible');
    await pause(500);
    await mf.dispose();
    mf = undefined;

    // The order's own store keeps the yes alone — her number as the book holds it now in none of its rows — and no row left to ask.
    const f = fichierDe(persist, 'OrderDO', hex);
    expect(valeur(f, AU_PAIEMENT)).toBe(true);
    expect(valeur(f, A_COMPARER), 'the row asking the book is gone with its answer').toBeUndefined();
    expect(rangsAvec(f, chiffres(apres)), 'rows of the order holding her number').toEqual([]);
  });

  it('a buyer whose number is not hers: the order keeps « no » alone, none of its rows holds her number, and the sale is clear', async () => {
    mf = monter(true);
    const S = await seance(monde(), 'lq2');
    const sien = await sonNumero(S);
    const { orderId, paye } = await commande(S, '0002', '76 11 22 33');
    const hex = (await monde().getDurableObjectNamespace('ORDER')).idFromName(orderId).toString();
    await payer(orderId, paye);
    await attendre(() => confirmees.has(orderId), 'the confirmed sale at Boutik+');
    expect((await livree(orderId)).status).toBe(200);
    const lu = await lectureFondateur(orderId);
    expect((lu.body['decision'] as Record<string, unknown> | null)?.['outcome']).toBe('clear');
    await pause(500);
    await mf.dispose();
    mf = undefined;

    const f = fichierDe(persist, 'OrderDO', hex);
    expect(valeur(f, AU_PAIEMENT)).toBe(false);
    expect(valeur(f, A_COMPARER)).toBeUndefined();
    expect(rangsAvec(f, chiffres(sien)), 'rows of the order holding her number').toEqual([]);
  });
});
