import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleC, seance, boutiqueDe, type Seance } from './seance';

/**
 * ═══ ECRANS-REVENDEUSE-1 — HER APPEAL, ASKED AGAIN AFTER A LOST ANSWER, ON
 * THE REAL WORKER (miniflare on the shipped bundle; every Durable Object real;
 * only Boutik+'s OFFER service stood in, to the bounds `related-party.e2e`
 * uses) ═══
 *
 * Her phone sends her sentence; the order records it; the answer never
 * reaches her. She sends again. The real Worker answers `409
 * already_contested` — her FIRST words stand. Her app's OWN contest port
 * (`HttpResellerFeed.contester`, riding her session over `globalThis.fetch`
 * into this Worker) must read that as « on record », the same as a first send
 * that was answered — and every other named refusal keeps its meaning.
 *
 * The outcome is asked of the ORDER, never of the response: its stored input
 * log (the internal audit read) grows by exactly ONE across both sends, and
 * the founder's read holds her first words.
 *
 * And it CERTIFIES `apps/reseller-app/test/contestation-du-worker.ts`, the
 * stand-in the walks use: beside real orders, the same status and the same
 * body for every answer it gives, and the same row before and after.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'ecrans-revendeuse-'));
const BASE = 'http://c';
const T0 = '2026-12-01T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-er001';
const PROGRESS_SECRET = 'test-progress-write-secret-er001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-er001';

const SUPPLY = [
  {
    productVersionId: 'pv-er-1',
    offerVersion: 'ov-er-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 50,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

let mf: Miniflare;

function makeMf(): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: cleC.Authorization.slice('Bearer '.length),
      PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
    },
    serviceBindings: {
      // Boutik+'s OFFER service, as `related-party.e2e` stands it in.
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
        if (request.method === 'POST' && path === '/fulfillment/delivered') {
          return Response.json({ ok: true, status: 'delivered', deliveredAt: new Date().toISOString() });
        }
        if (request.method === 'POST' && path === '/fulfillment/delivery-refused') return Response.json({ ok: true, status: 'restock_on_return' });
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

/**
 * Her app's `fetch`, bridged into this Worker. Only the transport is bridged.
 * `perdreLaReponse` loses the NEXT answer on its way back — AFTER the Worker
 * did what it does — the way a phone loses a reply in a dead zone (RN's client
 * throws). `vus` is every answer the Worker actually gave.
 */
let perdreLaReponse = false;
const vus: { url: string; status: number; corps: string }[] = [];
const fetchAvant = globalThis.fetch;

beforeAll(() => {
  mf = makeMf();
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { signal: _signal, ...reste } = init ?? {};
    const res = await mf.dispatchFetch(url, reste as never);
    const corps = await res.text();
    vus.push({ url, status: res.status, corps });
    if (perdreLaReponse) {
      perdreLaReponse = false;
      throw new TypeError('Network request failed');
    }
    return new Response(corps, { status: res.status, headers: { 'Content-Type': res.headers.get('Content-Type') ?? 'application/json' } });
  }) as typeof fetch;
});
afterAll(async () => {
  globalThis.fetch = fetchAvant;
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

let keySeq = 0;
const freshKey = (): string => `rk-er-${String((keySeq += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

/** Her registered number, as the accounts book holds it. */
async function sonNumero(S: Seance): Promise<string> {
  const res = await mf.dispatchFetch(`${BASE}/reseller/profile`, { method: 'POST', headers: S.bearer, body: JSON.stringify({}) });
  const body = safeJson(await res.text());
  if (res.status !== 200 || typeof body['phone'] !== 'string') throw new Error(`setup: profile ${res.status} ${JSON.stringify(body)}`);
  return body['phone'];
}

/** The buyer typed her number the way people do. */
const commeTape = (registered: string): string => {
  const digits = registered.replace(/\D/g, '').replace(/^226(?=\d{8}$)/, '');
  return `${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 6)} ${digits.slice(6)}`;
};

/** A paid FULL_PREPAY order under HER attribution, with the buyer's own contact (the `related-party.e2e` road). */
async function commandePayee(S: Seance, n: string, phoneAcheteuse: string): Promise<string> {
  const B = boutiqueDe(S, 'ER');
  const created = await mf.dispatchFetch(`${BASE}/storefronts`, {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique de Salimata', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-er-${n}`, at: T0,
    }),
  });
  await mf.dispatchFetch(`${BASE}/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${await created.text()}`);
  const pub = await mf.dispatchFetch(`${BASE}/listings`, {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-er-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-er-1', offerVersion: 'ov-er-1',
      markup: 1_500, correlationId: `corr-er-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await mf.dispatchFetch(`${BASE}/checkout/quote`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-er-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: freshKey(),
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string };
  if (typeof quote.quoteId !== 'string') throw new Error(`setup: quote ${quoteRes.status} ${JSON.stringify(quote)}`);
  const held = await mf.dispatchFetch(`${BASE}/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` }),
  });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
  const ordered = await mf.dispatchFetch(`${BASE}/checkout/order`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
      contact: { phone: phoneAcheteuse, quartier: 'Gounghin', repere: 'en face de la pharmacie' },
    }),
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${await ordered.text()}`);
  const jeton = String(safeJson(await ordered.text())['buyerRef']);
  const orderId = `ord-${quote.quoteId}`;
  const vue = safeJson(await (await mf.dispatchFetch(`${BASE}/checkout/order/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${jeton}` } })).text());
  const legKey = (await audit(orderId)).legKeys?.['checkout'];
  if (legKey === undefined) throw new Error(`no checkout leg key on ${orderId}`);
  const paid = await mf.dispatchFetch(`${BASE}/checkout/webhook/payment`, {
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
        collectRef: `collect-${orderId}`, amount: Number(vue['amountPaidAtCheckout']),
        fee: 0, status: 'held', order_id: orderId, redelivery: false,
      },
    }),
  });
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${await paid.text()}`);
  return orderId;
}

/** Séra proves the delivery: the order decides §6.5 on it. */
const livree = (orderId: string) =>
  mf.dispatchFetch(`${BASE}/fulfillment/progress`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
    body: JSON.stringify({
      name: 'delivery.validated.v1',
      envelope: {
        command_id: `eligibility-${orderId}`, correlation_id: `corr-${orderId}`,
        aggregateVersion: 9, actor: 'custody-service:e1', serverTime: '2026-12-01T14:30:00.000Z', version: '1',
      },
      payload: {
        order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`,
        result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-er-001',
      },
    }),
  });

/** THE ORDER'S OWN BOOK: the internal audit read of its stored input log. */
async function audit(orderId: string): Promise<{ inputCount?: number; legKeys?: Record<string, string> }> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
    inputCount?: number;
    legKeys?: Record<string, string>;
  };
}

/** THE FOUNDER'S read, on key C: decision · appeal · ruling, as stored. */
async function lectureFondateur(orderId: string): Promise<Record<string, unknown>> {
  const res = await mf.dispatchFetch(`${BASE}/orders/${encodeURIComponent(orderId)}/related-party`, { headers: cleC });
  if (res.status !== 200) throw new Error(`founder read ${res.status}`);
  return safeJson(await res.text());
}

const trancher = (orderId: string, outcome: 'clear' | 'violation') =>
  mf.dispatchFetch(`${BASE}/orders/${encodeURIComponent(orderId)}/related-party/resolve`, {
    method: 'POST', headers: cleC, body: JSON.stringify({ outcome }),
  });

/** The door itself, raw: status and body as the Worker gives them. */
async function vraiContester(S: Seance, orderId: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await mf.dispatchFetch(`${BASE}/reseller/ventes/${encodeURIComponent(orderId)}/contester`, {
    method: 'POST', headers: S.bearer, body: JSON.stringify(body),
  });
  return { status: res.status, json: safeJson(await res.text()) };
}

/** Her row as the real wire serves it, on the read her app makes. */
async function vraieLigne(S: Seance, orderId: string): Promise<Record<string, unknown> | undefined> {
  const res = await mf.dispatchFetch(`${BASE}/reseller/ventes?suite=1`, { headers: { Authorization: S.bearer.Authorization } });
  const ventes = (safeJson(await res.text())['ventes'] as Record<string, unknown>[] | undefined) ?? [];
  return ventes.find((v) => v['orderId'] === orderId);
}

const port = async () => {
  const { HttpResellerFeed } = await import('../../../apps/reseller-app/src/sales/feed-service');
  return new HttpResellerFeed(BASE);
};

const PREMIERS = 'C’est ma voisine : elle a commandé avec mon téléphone.';
const AUTRES = 'Ma voisine a pris mon téléphone pour commander.';

describe('ECRANS-REVENDEUSE-1 — her appeal on the real Worker, through her app\'s own contest port', () => {
  it('R1 — the answer is lost AFTER the order recorded her words; she sends again; the order holds ONE appeal, her first words, and her port says it is on record', async () => {
    const S = await seance(mf, 'er1');
    const orderId = await commandePayee(S, 'r101', commeTape(await sonNumero(S)));
    expect((await livree(orderId)).status).toBe(200);
    const p = await port();
    const avant = (await audit(orderId)).inputCount ?? -1;
    expect(avant, 'setup: the order has a book').toBeGreaterThan(0);

    perdreLaReponse = true;
    expect(await p.contester(S.session, orderId, PREMIERS), 'she never heard the answer').toEqual({ ok: false, reason: 'unreachable' });
    expect(vus.at(-1)?.status, 'the Worker had answered').toBe(200);
    expect((await audit(orderId)).inputCount, 'the order recorded her words before the answer was lost').toBe(avant + 1);

    const lu = await p.mesVentes(S.session);
    const rangee = lu.ok ? lu.ventes.find((v) => v.orderId === orderId) : undefined;
    expect(rangee?.lienProche, 'her row already says it is contested').toEqual({ outcome: 'auto_void', signals: ['phone'], contestee: true });

    const encore = await p.contester(S.session, orderId, AUTRES);
    expect(vus.at(-1), 'the real answer to her second send').toMatchObject({ status: 409, corps: '{"ok":false,"reason":"already_contested"}' });
    expect((await audit(orderId)).inputCount, 'the ORDER holds ONE appeal across both sends').toBe(avant + 1);
    const fondateur = await lectureFondateur(orderId);
    expect((fondateur['appeal'] as Record<string, unknown>)['texte'], 'her FIRST words stand').toBe(PREMIERS);

    expect(encore, 'her appeal is on record: the same outcome as a first send that was answered').toEqual({ ok: true });
  });

  it('every other named refusal keeps its meaning through her port: nothing to contest, already ruled, a bad sentence, not hers', async () => {
    const S = await seance(mf, 'er2');
    const p = await port();

    const claire = await commandePayee(S, 'r201', '76 00 99 88');
    expect((await livree(claire)).status).toBe(200);
    expect(await p.contester(S.session, claire, PREMIERS)).toEqual({ ok: false, reason: 'refused' });
    expect(vus.at(-1)?.corps).toBe('{"ok":false,"reason":"nothing_to_contest"}');

    const tranchee = await commandePayee(S, 'r202', commeTape(await sonNumero(S)));
    expect((await livree(tranchee)).status).toBe(200);
    expect((await trancher(tranchee, 'violation')).status).toBe(200);
    expect(await p.contester(S.session, tranchee, PREMIERS)).toEqual({ ok: false, reason: 'refused' });
    expect(vus.at(-1)?.corps).toBe('{"ok":false,"reason":"already_resolved"}');

    const tenue = await commandePayee(S, 'r203', commeTape(await sonNumero(S)));
    expect((await livree(tenue)).status).toBe(200);
    expect(await p.contester(S.session, tenue, '   ')).toEqual({ ok: false, reason: 'refused' });
    expect(vus.at(-1)?.status).toBe(400);
    const autre = await seance(mf, 'er2b');
    expect(await p.contester(autre.session, tenue, PREMIERS), 'another reseller cannot').toEqual({ ok: false, reason: 'refused' });
    expect(vus.at(-1)?.corps).toBe('{"ok":false,"reason":"unknown_order"}');
    expect((await lectureFondateur(tenue))['appeal'], 'nothing was recorded').toBeNull();
  });

  it('R4-11 — another reseller\'s sale and an order nobody has get the very same answer: her contest never tells which orders exist', async () => {
    const S = await seance(mf, 'er2c');
    const tenue = await commandePayee(S, 'r204', commeTape(await sonNumero(S)));
    expect((await livree(tenue)).status).toBe(200);
    const autre = await seance(mf, 'er2d');
    const brut = async (orderId: string) => {
      const res = await mf.dispatchFetch(`${BASE}/reseller/ventes/${encodeURIComponent(orderId)}/contester`, {
        method: 'POST', headers: autre.bearer, body: JSON.stringify({ texte: PREMIERS }),
      });
      return { status: res.status, type: res.headers.get('Content-Type'), cache: res.headers.get('Cache-Control'), corps: await res.text() };
    };
    const etrangere = await brut(tenue);
    const inconnue = await brut('ord-personne-r4-11');
    expect(etrangere).toEqual(inconnue);
    expect(etrangere).toEqual({ status: 404, type: 'application/json', cache: 'private, no-store', corps: '{"ok":false,"reason":"unknown_order"}' });
    // …and her own contest of the same sale still goes through.
    expect((await vraiContester(S, tenue, { texte: PREMIERS })).status).toBe(200);
    expect(((await lectureFondateur(tenue))['appeal'] as Record<string, unknown>)['texte']).toBe(PREMIERS);
  });
});

describe('ECRANS-REVENDEUSE-1 — the walks\' stand-in answers what the real Worker answers', () => {
  it('the same status and body for every answer, and the same row before, after her words and after the ruling', async () => {
    const double = await import('../../../apps/reseller-app/test/contestation-du-worker');
    const S = await seance(mf, 'er3');
    const numero = await sonNumero(S);
    const tenue = await commandePayee(S, 'c301', commeTape(numero));
    const claire = await commandePayee(S, 'c302', '76 00 99 88');
    const sansDecision = await commandePayee(S, 'c303', '76 00 99 77');
    const jugee = await commandePayee(S, 'c304', commeTape(numero));
    for (const o of [tenue, claire, jugee]) expect((await livree(o)).status).toBe(200);

    /** The stand-in's book, seeded from what the real order holds. */
    const tenueDe = async (orderId: string): Promise<import('../../../apps/reseller-app/test/contestation-du-worker').VenteTenue> => {
      const r = (await vraieLigne(S, orderId)) ?? {};
      const decision = ((await lectureFondateur(orderId))['decision'] as Record<string, unknown> | null)?.['outcome'];
      return {
        orderId,
        createdAt: String(r['createdAt']),
        resellerNet: Number(r['resellerNet']),
        productVersionId: String(r['productVersionId']),
        ...(decision === undefined ? {} : { decision: decision as 'auto_void' | 'held_for_review' | 'clear' }),
      };
    };
    const livre = { ventes: [await tenueDe(tenue), await tenueDe(claire), await tenueDe(sansDecision), await tenueDe(jugee)], appels: [] as { orderId: string; texte: string }[] };
    const dans = (orderId: string) => livre.ventes.find((v) => v.orderId === orderId)!;
    expect(dans(tenue).decision, 'setup: her own number holds the sale').toBe('auto_void');
    expect(dans(claire).decision).toBe('clear');
    expect(dans(sansDecision).decision, 'setup: not delivered, no decision yet').toBeUndefined();

    const pareil = async (orderId: string, body: unknown, quoi: string): Promise<void> => {
      const vrai = await vraiContester(S, orderId, body);
      const faux = double.reponseContester(livre, orderId, body as Record<string, unknown> | null);
      expect(faux, quoi).toEqual(vrai);
    };
    const pareilleLigne = async (orderId: string, quoi: string): Promise<void> => {
      expect(double.rangee(dans(orderId)), quoi).toEqual(await vraieLigne(S, orderId));
    };

    await pareilleLigne(tenue, 'a held sale, before her words');
    await pareilleLigne(claire, 'a clear sale: no lienProche at all');

    await pareil(tenue, { texte: '   ' }, 'an empty sentence');
    await pareil(tenue, { texte: 'x'.repeat(201) }, 'more than 200 characters');
    await pareil(tenue, { texte: 'Ma voisine.', autre: 1 }, 'a field beside her sentence');
    await pareil(tenue, {}, 'no sentence');
    await pareil(tenue, null, 'no body');
    await pareil('ord-inconnue', { texte: 'Bonjour.' }, 'an order nobody has');
    await pareil(claire, { texte: PREMIERS }, 'a clear sale');
    await pareil(sansDecision, { texte: PREMIERS }, 'a sale with no decision yet');
    await pareil(tenue, { texte: `  ${PREMIERS}  ` }, 'her first words');
    expect(livre.appels, 'the stand-in recorded her trimmed words').toEqual([{ orderId: tenue, texte: PREMIERS }]);
    expect(((await lectureFondateur(tenue))['appeal'] as Record<string, unknown>)['texte'], 'and so did the order').toBe(PREMIERS);
    await pareilleLigne(tenue, 'a held sale, her words recorded');
    await pareil(tenue, { texte: AUTRES }, 'her words already there');

    expect((await trancher(tenue, 'clear')).status).toBe(200);
    dans(tenue).resolution = 'clear';
    await pareilleLigne(tenue, 'contested, then cleared');
    await pareil(tenue, { texte: AUTRES }, 'contested and ruled: the ruling answers first');

    expect((await trancher(jugee, 'violation')).status).toBe(200);
    dans(jugee).resolution = 'violation';
    await pareilleLigne(jugee, 'ruled a violation, never contested');
    await pareil(jugee, { texte: PREMIERS }, 'ruled before any words');

    // `/reseller/ventes`: one page, nothing left to read, newest first.
    const vrai = await mf.dispatchFetch(`${BASE}/reseller/ventes?suite=1`, { headers: { Authorization: S.bearer.Authorization } });
    const vraiCorps = safeJson(await vrai.text());
    const faux = (await double.porteVentes(livre)('/reseller/ventes', null, '?suite=1'))!;
    expect(faux.status).toBe(vrai.status);
    expect(Object.keys(faux.json).sort()).toEqual(Object.keys(vraiCorps).sort());
    expect(faux.json['incomplet']).toBe(vraiCorps['incomplet']);
    expect((faux.json['ventes'] as Record<string, unknown>[]).map((v) => v['orderId'])).toEqual(
      (vraiCorps['ventes'] as Record<string, unknown>[]).map((v) => v['orderId']),
    );
  });
});
