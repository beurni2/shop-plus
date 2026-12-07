import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, seance, type Seance } from './seance';
import { LIGNE_VENTE, RECU_VENTES, VENTE_PAR_DATE, cles, ecrire, effacer, fichierDe, valeur } from './registre-stockage';

/**
 * ═══ LISTES-PAGES-1 — HER SALES, A PAGE AT A TIME, AND EVERY ONE REACHES HER ═══
 *
 * On the REAL Worker (miniflare on the shipped bundle, every Durable Object
 * real; only Boutik+'s OFFER service stood in, to the bounds `dispatch.e2e`
 * certifies). Her sales are read the way her phone reads them: her app's OWN
 * port (`HttpResellerFeed`, riding her session over `globalThis.fetch` into
 * this Worker). Nothing of the app is stubbed.
 *
 *   · her sales list is answered a page at a time (40 rows, the fan-out the
 *     platform's per-request budget allows), each page carrying the `next`
 *     that reaches the one after it, and her app follows it to the end;
 *   · a reader that does not ask for the next page (`suite=1` absent — an
 *     app installed before this) gets the same first page and is still told
 *     the list is not whole;
 *   · a page names only what it could not read; the others stay whole;
 *   · her book reads one page from storage, never her whole list, and says
 *     how many rows it read on its INTERNAL answer only;
 *   · rows that share one millisecond are neither skipped nor repeated across
 *     a page edge — a state no request can make, so it is written into the
 *     book's own storage while no Miniflare holds it (`registre-stockage.ts`);
 *   · the rows stored before this slice are indexed once, whole, resumably,
 *     and a restore call never starts it.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const T0 = '2026-12-03T08:00:00.000Z';
const BASE = 'http://c';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-lp001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-lp001';
const signed = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' };
/** The rows one storage read returned for an internal page — never on a public answer. */
const LUES = 'X-Lignes-Lues';
const FEED = 'reseller-feed';

const SUPPLY = [
  {
    productVersionId: 'pv-lp-1',
    offerVersion: 'ov-lp-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 99,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

function ouvrir(persist: string, extra: Record<string, string> = {}): Miniflare {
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
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      ...extra,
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

/** The Worker her app's `fetch` crosses into, and every URL it asked. Only the transport is bridged. */
let cible: Miniflare;
const appels: string[] = [];
beforeAll(() => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    appels.push(url);
    const { signal: _signal, ...reste } = init ?? {};
    return (await cible.dispatchFetch(url, reste as never)) as unknown as Response;
  }) as typeof fetch;
});
afterAll(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function poste(m: Miniflare, path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) {
  const res = await m.dispatchFetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

/** Her shop, online, with one listing (markup 1 500 on a 1 000 commission: her net is 2 500 a sale). */
async function saBoutique(m: Miniflare, S: Seance, stem: string): Promise<string> {
  const B = boutiqueDe(S, stem);
  const created = await poste(m, '/storefronts', {
    commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique de Awa', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-${B.id}`, at: T0,
  }, S.bearer);
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
  await poste(m, `/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  const pub = await poste(m, '/listings', {
    commandId: `cmd-listing-${B.id}`, listingId: `lst-${B.id}-pv-lp-1`, storefrontId: B.id, resellerId: S.accountId,
    productVersionId: 'pv-lp-1', offerVersion: 'ov-lp-1', markup: 1_500, correlationId: `corr-${B.id}`, at: T0,
  }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  return B.slug;
}

let seq = 0;
/**
 * One sale under HER attribution, confirmed by the provider's webhook. Answers
 * its order id. Paid in full unless asked otherwise; a door sale pays its
 * delivery fee here and names a buyer contact, which the door road requires.
 */
async function vendre(
  m: Miniflare,
  S: Seance,
  slug: string,
  mode: 'FULL_PREPAY' | 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR' = 'FULL_PREPAY',
): Promise<string> {
  const n = String((seq += 1)).padStart(4, '0');
  const q = await poste(m, '/checkout/quote', {
    slug, pid: 'pv-lp-1', paymentMode: mode, zoneTo: 'Ouagadougou',
    attributionResellerId: S.accountId, requestKey: `rk-lp-${n}-${'x'.repeat(10)}`,
  });
  const quoteId = q.json['quoteId'];
  if (typeof quoteId !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
  const held = await poste(m, `/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-lp-r${n}`, holderRef: `holder-lp-${n}` });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status} ${held.text}`);
  const o = await poste(m, '/checkout/order', {
    quoteId, holderRef: `holder-lp-${n}`, commandId: `cmd-lp-o${n}`,
    ...(mode === 'FULL_PREPAY' ? {} : { contact: { phone: '76 00 99 88', quartier: 'Gounghin', repere: 'en face de la pharmacie' } }),
  });
  if (o.status !== 200) throw new Error(`setup: order ${o.status} ${o.text}`);
  const orderId = `ord-${quoteId}`;
  const ns = await m.getDurableObjectNamespace('ORDER');
  const audit = (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as { legKeys?: Record<string, string> };
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId, paymentAttemptId: audit.legKeys!['checkout']!, amount: Number(o.json['amountPaidAtCheckout']),
    correlationId: `corr-${orderId}`, requestedAtIso: T0,
  });
  const hook = await poste(m, '/checkout/webhook/payment', provider.webhookDeliveryPlan()[0]!.event, signed);
  if (hook.status !== 200) throw new Error(`setup: webhook ${hook.status} ${hook.text}`);
  return orderId;
}

interface Page {
  status: number;
  ventes: { orderId: string; resellerNet: number }[];
  incomplet: unknown;
  next: unknown;
  lues: string | null;
  text: string;
}

/** One page of her sales on the public door, exactly as the Worker answers it. */
async function page(m: Miniflare, S: Seance, query = ''): Promise<Page> {
  const res = await m.dispatchFetch(`${BASE}/reseller/ventes${query}`, { headers: { Authorization: `Bearer ${S.session}` } });
  const text = await res.text();
  const json = safeJson(text);
  return {
    status: res.status,
    ventes: (json['ventes'] as Page['ventes'] | undefined) ?? [],
    incomplet: json['incomplet'],
    next: json['next'],
    lues: res.headers.get(LUES),
    text,
  };
}

/** Her book's INTERNAL page — reachable only from the composition root. */
async function interne(m: Miniflare, path: string, body: unknown) {
  const ns = await m.getDurableObjectNamespace('RESELLER');
  const res = await ns.get(ns.idFromName(FEED)).fetch(`https://do${path}`, { method: 'POST', body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, json: safeJson(text), lues: res.headers.get(LUES), text };
}

/** HER phone's read: her app's own port, every page it decides to ask. */
async function sonApp(S: Seance) {
  const { HttpResellerFeed } = await import('../../../apps/reseller-app/src/sales/feed-service');
  appels.length = 0;
  const res = await new HttpResellerFeed(BASE).mesVentes(S.session);
  return { res, urls: [...appels] };
}

const somme = (ventes: readonly { resellerNet: number }[]): number => ventes.reduce((s, v) => s + v.resellerNet, 0);
const ids = (ventes: readonly { orderId: string }[]): string[] => ventes.map((v) => v.orderId);

describe('LISTES-PAGES-1 — 45 confirmed sales: every one reaches her, a page at a time', () => {
  const persist = mkdtempSync(join(tmpdir(), 'listes-pages-'));
  let mf: Miniflare;
  let S: Seance;
  const vendues: string[] = [];

  beforeAll(async () => {
    mf = ouvrir(persist);
    cible = mf;
    S = await seance(mf, 'pages');
    const slug = await saBoutique(mf, S, 'PAGES');
    for (let i = 0; i < 45; i += 1) vendues.push(await vendre(mf, S, slug));
  }, 240_000);
  afterAll(async () => {
    await mf?.dispose();
    rmSync(persist, { recursive: true, force: true });
  });

  it('R1 — her own app walks every page: 45 sales, 112 500 FCFA net, and nothing is called partial', async () => {
    const { res, urls } = await sonApp(S);
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    expect(res.ventes.length, 'every one of her 45 sales').toBe(45);
    expect(new Set(ids(res.ventes)).size, 'no sale twice').toBe(45);
    expect([...ids(res.ventes)].sort()).toEqual([...vendues].sort());
    expect(somme(res.ventes), 'the whole of her net: 45 × 2 500').toBe(112_500);
    expect(res.incomplet, 'every page was read whole').toBe(false);
    // Her app asked two pages, both as a reader that follows `next`, the second from the first one's `next`.
    expect(urls.length, JSON.stringify(urls)).toBe(2);
    for (const u of urls) expect(new URL(u).searchParams.get('suite'), u).toBe('1');
    expect(new URL(urls[0]!).searchParams.get('cursor')).toBeNull();
    expect(new URL(urls[1]!).searchParams.get('cursor')).not.toBeNull();
  });

  it('R1 — on the wire: 40, then 5 reached by the first page\'s `next`; each page whole; no public answer says how much the book read', async () => {
    const p1 = await page(mf, S, '?suite=1');
    expect(p1.status, p1.text).toBe(200);
    expect(p1.ventes.length).toBe(40);
    expect(p1.incomplet, 'a whole page, with more after it, is not « incomplete » to a reader that follows').toBe(false);
    expect(typeof p1.next, p1.text.slice(-200)).toBe('string');
    expect(p1.lues, 'the internal row count never rides a public answer').toBeNull();

    const p2 = await page(mf, S, `?suite=1&cursor=${encodeURIComponent(String(p1.next))}`);
    expect(p2.status, p2.text).toBe(200);
    expect(p2.ventes.length).toBe(5);
    expect(p2.incomplet).toBe(false);
    expect(p2.next, 'the last page names no next').toBeUndefined();
    expect(p2.lues).toBeNull();

    const tout = [...ids(p1.ventes), ...ids(p2.ventes)];
    expect(new Set(tout).size, 'no sale on both pages').toBe(45);
    expect([...tout].sort()).toEqual([...vendues].sort());
  });

  /**
   * The reseller app's walks stand her sales door in with
   * `apps/reseller-app/test/ventes-du-worker.ts`. Certified here: that module
   * and two real pages, side by side, held to one shape — the answer's keys
   * (`next` only while more remain), pages of 40, `next` as the escaped
   * « clock|id » of the page's last row, the keys of a row, the reader without
   * `suite=1` told page one is not whole, and a cursor that is not « clock|id »
   * refused by name.
   */
  it("the walk's stand-in answers the shape the real Worker answers, page for page", async () => {
    const double = await import('../../../apps/reseller-app/test/ventes-du-worker');
    const route = double.pagesDuWorker(double.ventes(45, 'pv-lp-1'));
    const doubleDit = async (search: string) => (await route('/reseller/ventes', null, search))!;

    const vrai1 = await page(mf, S, '?suite=1');
    const vrai2 = await page(mf, S, `?suite=1&cursor=${encodeURIComponent(String(vrai1.next))}`);
    const faux1 = await doubleDit('?suite=1');
    const faux2 = await doubleDit(`?suite=1&cursor=${encodeURIComponent(String(faux1.json['next']))}`);

    const LIGNE = ['createdAt', 'orderId', 'productVersionId', 'resellerNet', 'state', 'zoneTo'];
    expect(Object.keys(safeJson(vrai1.text)).sort(), 'a page with more after it').toEqual(['incomplet', 'next', 'ok', 'ventes']);
    expect(Object.keys(safeJson(vrai2.text)).sort(), 'the last page').toEqual(['incomplet', 'ok', 'ventes']);
    for (const [vrai, faux] of [[vrai1, faux1], [vrai2, faux2]] as const) {
      expect(faux.status).toBe(vrai.status);
      expect(Object.keys(faux.json).sort()).toEqual(Object.keys(safeJson(vrai.text)).sort());
      expect((faux.json['ventes'] as unknown[]).length).toBe(vrai.ventes.length);
      expect(faux.json['incomplet']).toBe(vrai.incomplet);
      for (const v of vrai.ventes) expect(Object.keys(v).sort(), 'a paid sale on the real wire').toEqual(LIGNE);
      for (const v of faux.json['ventes'] as Record<string, unknown>[]) expect(Object.keys(v).sort(), 'a paid sale on the stand-in').toEqual(LIGNE);
    }
    expect(vrai1.ventes.length).toBe(double.PAGE);

    // `next`: one separator, each side URI-escaped, an instant then the id of the page's last row.
    const forme = (next: unknown, ventes: readonly { orderId: string }[]): void => {
      expect(typeof next).toBe('string');
      const texte = String(next);
      const sep = texte.indexOf('|');
      expect(sep).toBeGreaterThan(0);
      expect(texte.indexOf('|', sep + 1)).toBe(-1);
      const horloge = decodeURIComponent(texte.slice(0, sep));
      const id = decodeURIComponent(texte.slice(sep + 1));
      expect(horloge).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(texte.slice(0, sep)).toBe(encodeURIComponent(horloge));
      expect(texte.slice(sep + 1)).toBe(encodeURIComponent(id));
      expect(id).toBe(ventes[ventes.length - 1]!.orderId);
    };
    forme(vrai1.next, vrai1.ventes);
    forme(faux1.json['next'], faux1.json['ventes'] as { orderId: string }[]);

    // Without `suite=1`, both tell page one it is not whole.
    const vraiAncien = await page(mf, S);
    const fauxAncien = await doubleDit('');
    expect(vraiAncien.incomplet).toBe(true);
    expect(fauxAncien.json['incomplet']).toBe(true);
    expect(Object.keys(fauxAncien.json).sort()).toEqual(Object.keys(safeJson(vraiAncien.text)).sort());

    // A cursor that is not « clock|id »: the same refusal, byte for byte.
    const vraiRefus = await page(mf, S, '?suite=1&cursor=pas-de-separateur');
    const fauxRefus = await doubleDit('?suite=1&cursor=pas-de-separateur');
    expect(`${fauxRefus.status} ${JSON.stringify(fauxRefus.json)}`).toBe(`${vraiRefus.status} ${vraiRefus.text}`);
  });

  it('a reader that does not ask for the next page gets the same first 40 and is still told the list is not whole', async () => {
    const ancien = await page(mf, S);
    expect(ancien.status, ancien.text).toBe(200);
    expect(ancien.ventes.length).toBe(40);
    expect(ancien.incomplet, 'more remain, and this reader will not ask for them').toBe(true);
    expect(ancien.lues).toBeNull();
    const suivant = await page(mf, S, '?suite=1');
    expect(ids(ancien.ventes), 'the same first page, in the same order').toEqual(ids(suivant.ventes));
  });

  it('her book reads one page from storage, never her whole list: at most limit + 1 rows per internal page', async () => {
    const p1 = await interne(mf, '/rows', { resellerId: S.accountId, limit: 40 });
    expect(p1.status, p1.text.slice(0, 300)).toBe(200);
    expect((p1.json['orders'] as unknown[]).length).toBe(40);
    expect(typeof p1.json['next']).toBe('string');
    expect(p1.lues, 'the internal page says how many rows it read').not.toBeNull();
    expect(Number(p1.lues)).toBeGreaterThan(0);
    expect(Number(p1.lues), 'one page reads at most limit + 1 rows').toBeLessThanOrEqual(41);

    const p2 = await interne(mf, '/rows', { resellerId: S.accountId, limit: 40, cursor: p1.json['next'] });
    expect(p2.status, p2.text).toBe(200);
    expect((p2.json['orders'] as unknown[]).length).toBe(5);
    expect(p2.json['next']).toBeUndefined();
    expect(Number(p2.lues)).toBeLessThanOrEqual(41);

    // No limit asked: one page of the default size, never the whole list.
    const parDefaut = await interne(mf, '/rows', { resellerId: S.accountId });
    expect(parDefaut.status).toBe(200);
    expect((parDefaut.json['orders'] as unknown[]).length).toBe(40);
    expect(Number(parDefaut.lues)).toBeLessThanOrEqual(41);
  });

  it('a cursor that does not read as « clock|id » is refused by name, never read as an empty list; one naming a point before every sale is an honest empty page', async () => {
    for (const cursor of ['pas-de-separateur', 'a|%E0']) {
      const p = await page(mf, S, `?suite=1&cursor=${encodeURIComponent(cursor)}`);
      expect(`${p.status} ${p.text}`, cursor).toBe('400 {"ok":false,"reason":"malformed"}');
    }
    const avantTout = await page(mf, S, `?suite=1&cursor=${encodeURIComponent('0000|rien')}`);
    expect(`${avantTout.status} ${avantTout.text}`).toBe('200 {"ok":true,"ventes":[],"incomplet":false}');
  });

  it('R3 — a page whose one order cannot be read says so; the other page is whole; her walk carries it', async () => {
    const r = await interne(mf, '/register', { resellerId: S.accountId, orderId: 'ord-absente-r3' });
    expect(r.json['status']).toBe('registered');

    const p1 = await page(mf, S, '?suite=1');
    expect(p1.ventes.length, 'the newest page: 40 rows, one of them unreadable').toBe(39);
    expect(p1.incomplet, 'this page could not read one of its rows').toBe(true);
    expect(typeof p1.next).toBe('string');
    const p2 = await page(mf, S, `?suite=1&cursor=${encodeURIComponent(String(p1.next))}`);
    expect(p2.ventes.length).toBe(6);
    expect(p2.incomplet, 'the other page is whole').toBe(false);

    const { res } = await sonApp(S);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.ventes.length, 'every sale that could be read').toBe(45);
    expect(res.incomplet, 'and her app is told one row could not be').toBe(true);
  });
});

describe('LISTES-PAGES-1 — sales registered on ONE millisecond across a page edge', () => {
  const persist = mkdtempSync(join(tmpdir(), 'listes-pages-meme-ms-'));
  const PAGE_DE_DEUX = { FEED_FANOUT_MAX: '2' };
  const MEME = '2026-12-03T09:00:00.000Z';
  let mf: Miniflare | undefined;
  let S: Seance;
  let fichier = '';
  const vendues: string[] = [];
  const demarrer = (): Miniflare => {
    mf = ouvrir(persist, PAGE_DE_DEUX);
    cible = mf;
    return mf;
  };
  const arreter = async (): Promise<void> => {
    await mf?.dispose();
    mf = undefined;
  };

  beforeAll(async () => {
    const m = demarrer();
    S = await seance(m, 'meme');
    const slug = await saBoutique(m, S, 'MEME');
    for (let i = 0; i < 3; i += 1) vendues.push(await vendre(m, S, slug));
    const ns = await m.getDurableObjectNamespace('RESELLER');
    const idHex = ns.idFromName(FEED).toString();
    await arreter();

    // Her three rows, given ONE clock, in both the shape stored before and the time-ordered one.
    fichier = fichierDe(persist, 'ResellerFeedDO', idHex);
    const sesLignes = `${LIGNE_VENTE}${encodeURIComponent(S.accountId)}:`;
    const lignes = cles(fichier, sesLignes);
    expect(lignes.length).toBe(3);
    effacer(fichier, [`${VENTE_PAR_DATE}${encodeURIComponent(S.accountId)}:`]);
    ecrire(fichier, lignes.flatMap((k): [string, unknown][] => {
      const { orderId } = valeur<{ orderId: string }>(fichier, k)!;
      return [
        [k, { orderId, at: MEME }],
        [`${VENTE_PAR_DATE}${encodeURIComponent(S.accountId)}:${MEME}|${orderId}`, { orderId, at: MEME }],
      ];
    }));
    demarrer();
  }, 120_000);
  afterAll(async () => {
    await arreter();
    rmSync(persist, { recursive: true, force: true });
  });

  it('R2 — pages of two over three sales on one millisecond: the edge falls inside the tie, and no sale is skipped or repeated', async () => {
    const ordre = [...vendues].sort().reverse(); // one clock: the order id decides, newest-first order desc

    const p1 = await page(cible, S, '?suite=1');
    expect(p1.status, p1.text).toBe(200);
    expect(ids(p1.ventes)).toEqual(ordre.slice(0, 2));
    expect(p1.incomplet).toBe(false);
    expect(p1.next, 'the cursor names the last row of the page: its clock, then its id').toBe(
      `${encodeURIComponent(MEME)}|${encodeURIComponent(ordre[1]!)}`,
    );
    const p2 = await page(cible, S, `?suite=1&cursor=${encodeURIComponent(String(p1.next))}`);
    expect(ids(p2.ventes)).toEqual(ordre.slice(2));
    expect(p2.next).toBeUndefined();

    const { res } = await sonApp(S);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(ids(res.ventes), 'her app holds the three, once each, in the one total order').toEqual(ordre);
    expect(res.incomplet).toBe(false);
    expect(somme(res.ventes)).toBe(7_500);
  });

  /**
   * The rows stored before this slice carry no time-ordered key. The book
   * indexes them once, on its first request that is not a restore call, in
   * batches that each write their keys and the receipt together — so a wake
   * that stops half way resumes from the receipt with nothing lost or doubled.
   */
  describe('the rows stored before are indexed once, whole and resumably', () => {
    const AUTRE = 'rs-9001';
    /** Three hundred rows of another reseller, written in the shape stored before, clocks colliding in threes. */
    const anciennes: [string, unknown][] = Array.from({ length: 300 }, (_, i) => {
      const orderId = `ord-quote-ancien-${String(i).padStart(4, '0')}`;
      const at = new Date(Date.parse('2026-10-01T00:00:00.000Z') + Math.floor(i / 3) * 60_000).toISOString();
      return [`${LIGNE_VENTE}${AUTRE}:${orderId}`, { orderId, at }];
    });

    /** Every row of the book, by its key in the shape stored before, as the time-ordered key it must have. */
    function attendues(): Map<string, string> {
      const out = new Map<string, string>();
      for (const k of cles(fichier, LIGNE_VENTE)) {
        const { orderId, at } = valeur<{ orderId: string; at: string }>(fichier, k)!;
        const corps = k.slice(LIGNE_VENTE.length);
        const revendeuse = corps.slice(0, corps.indexOf(':'));
        out.set(k, `${VENTE_PAR_DATE}${revendeuse}:${at}|${orderId}`);
      }
      return out;
    }

    it('a book holding only the rows stored before: her walk reads them all, and storage then holds one time-ordered key per row and a finished receipt', async () => {
      await arreter();
      effacer(fichier, [VENTE_PAR_DATE, RECU_VENTES]);
      ecrire(fichier, anciennes);
      demarrer();

      const { res } = await sonApp(S);
      expect(res.ok && res.ventes.length).toBe(3);

      await arreter();
      const voulu = attendues();
      expect(voulu.size).toBe(303);
      expect(cles(fichier, VENTE_PAR_DATE)).toEqual([...voulu.values()].sort());
      expect(valeur<{ lignes: number; fin?: string }>(fichier, RECU_VENTES)).toMatchObject({ lignes: 303, fin: expect.any(String) });
      demarrer();
    });

    it('a move stopped after two batches resumes from its receipt on the next wake: nothing lost, nothing twice', async () => {
      await arreter();
      const voulu = attendues();
      const ordre = [...voulu.keys()].sort();
      effacer(fichier, [VENTE_PAR_DATE, RECU_VENTES]);
      const faits = ordre.slice(0, 254);
      ecrire(fichier, [
        ...faits.map((k): [string, unknown] => [voulu.get(k)!, valeur(fichier, k)]),
        [RECU_VENTES, { curseur: faits[faits.length - 1], lignes: faits.length }],
      ]);
      demarrer();

      const r = await interne(cible, '/livrees', { resellerId: AUTRE });
      expect(r.status).toBe(200);

      await arreter();
      expect(cles(fichier, VENTE_PAR_DATE)).toEqual([...voulu.values()].sort());
      expect(valeur<{ lignes: number; fin?: string }>(fichier, RECU_VENTES)).toMatchObject({ lignes: 303, fin: expect.any(String) });
      demarrer();
    });

    it('a restore call never starts the move; the first ordinary request after it does', async () => {
      await arreter();
      effacer(fichier, [VENTE_PAR_DATE, RECU_VENTES]);
      demarrer();

      const ns = await cible.getDurableObjectNamespace('RESELLER');
      const stub = () => ns.get(ns.idFromName(FEED));
      const regarde = await stub().fetch('https://do/__restauration/regarder', { method: 'POST', body: '{}' });
      expect(regarde.status, await regarde.text()).toBe(200);
      const restaure = await stub().fetch('https://do/__restauration/restaurer', { method: 'POST', body: '{}' });
      expect(`${restaure.status} ${await restaure.text()}`).toBe('501 {"ok":false,"raison":"restauration_indisponible"}');

      await arreter();
      expect(cles(fichier, VENTE_PAR_DATE), 'nothing indexed by a restore call').toEqual([]);
      expect(valeur(fichier, RECU_VENTES)).toBeUndefined();
      demarrer();

      const ns2 = await cible.getDurableObjectNamespace('RESELLER');
      await expect(
        ns2.get(ns2.idFromName(FEED)).fetch('https://do/__restauration/redemarrer', { method: 'POST', body: '{}' }),
      ).rejects.toThrow();
      const { res } = await sonApp(S);
      expect(res.ok && ids(res.ventes)).toEqual([...vendues].sort().reverse());

      await arreter();
      expect(cles(fichier, VENTE_PAR_DATE)).toEqual([...attendues().values()].sort());
      expect(valeur<{ fin?: string }>(fichier, RECU_VENTES)?.fin).toEqual(expect.any(String));
      demarrer();
    });
  });
});

/**
 * The stand-in's door sale — paid at checkout on its delivery fee alone, the
 * article still to be paid at the door — held to the row the real Worker
 * serves for that road: a paid sale's keys plus `porteDue`, and `porteDue` a
 * literal `true`, never an amount. Its own small world, so the 45-sale counts
 * above stay what they are.
 */
describe("the walk's stand-in answers a door sale's row the way the real Worker does", () => {
  const persist = mkdtempSync(join(tmpdir(), 'listes-pages-porte-'));
  let mf: Miniflare;
  let S: Seance;

  beforeAll(async () => {
    mf = ouvrir(persist);
    cible = mf;
    S = await seance(mf, 'porte');
    const slug = await saBoutique(mf, S, 'PORTE');
    await vendre(mf, S, slug, 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
  }, 60_000);
  afterAll(async () => {
    await mf?.dispose();
    rmSync(persist, { recursive: true, force: true });
  });

  it('a sale still to be paid at the door: the same keys, and `porteDue: true` on both', async () => {
    const double = await import('../../../apps/reseller-app/test/ventes-du-worker');
    const route = double.pagesDuWorker([double.aLaPorte(double.ventes(1, 'pv-lp-1')[0]!)]);
    const faux = (await route('/reseller/ventes', null, '?suite=1'))!;
    const vrai = await page(mf, S, '?suite=1');

    expect(vrai.status).toBe(200);
    expect(vrai.ventes.length, 'her one sale on the real wire').toBe(1);
    const reel = vrai.ventes[0] as unknown as Record<string, unknown>;
    const doublee = (faux.json['ventes'] as Record<string, unknown>[])[0]!;
    const LIGNE_PORTE = ['createdAt', 'orderId', 'porteDue', 'productVersionId', 'resellerNet', 'state', 'zoneTo'];
    expect(Object.keys(reel).sort(), 'a door sale on the real wire').toEqual(LIGNE_PORTE);
    expect(Object.keys(doublee).sort(), 'a door sale on the stand-in').toEqual(LIGNE_PORTE);
    expect(reel['porteDue']).toBe(true);
    expect(doublee['porteDue']).toBe(true);
  });
});
