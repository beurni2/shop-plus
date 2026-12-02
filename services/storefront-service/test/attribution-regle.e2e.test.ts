import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeSandboxConfirmation } from '../../../scripts/sandbox-payment-confirm.mjs';
import { orderIdForQuote } from '../src/order-core.js';
import { OPS_SECRET, cleC, seance, boutiqueDe, type Seance } from './seance';

/**
 * ═══ ATTRIBUTION-REGLE — WHO AN ORDER PAYS, PROVEN WHERE IT IS DECIDED ═══
 *
 * The four `attribution-*` board lines check the attribution LIBRARY: a token
 * HMAC re-computed over a fixture, and the in-memory lock book. No live door
 * verifies a signed token, and neither line runs the Worker — so letting a
 * body field choose the reseller left all four green. This file drives the
 * REAL combined Worker on miniflare and asks the books after every act.
 *
 * THE LIVE RULE it pins (SP-I01: « locked from … the storefront used for
 * checkout »; §4.1: the `identity` scope, « résolue côté serveur, sans
 * signature »):
 *   · the payee is the listing's own `resellerId` in the shop the buyer
 *     bought from — which a publish can only ever set to the shop's owner
 *     (proven in (b): a publish naming anyone else is refused);
 *     a request naming anyone else is REFUSED by name (`attribution_mismatch`),
 *     never re-pointed (checkout-core.ts, decideIssueQuote);
 *   · the buyer bodies this file drives (quote, reserve, order, the group
 *     payment) are allowlists, and the query and headers are ignored on
 *     quote, reserve and order, so no other field sent there can name a seller;
 *   · the order claims the durable lock at create, from its immutable quote,
 *     and a later claim never moves it (SP-I09b.3, first-lock-wins);
 *   · an unknown, closed, paused or tampered reference attributes nobody and
 *     never the platform (SP-I09b.4, for the identity scope).
 *
 * WHAT IT DOES NOT PROVE, by the founder-scoped state in JOURNAL (2026-08-21,
 * « C1·C2·C3 + H2 »: SP5's signed product links and the arrivals/last-touch
 * surface stay open by design, « before multi-token attribution is offered »):
 * signed product links, a code typed at payment, last-touch arrival. None of
 * them exists on the live service, and nothing here claims them.
 *
 * THE BOOKS ASKED: the durable lock (through Miniflare's namespace — there is
 * deliberately no public route to it), the quote's own stored payee, the
 * request-key pointer (what a key minted), the order's own answer for each
 * seller, and each seller's sales book. Only the Boutik+ door is doubled.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'attribution-regle-'));
const T0 = '2026-11-28T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-ar1';
const signe = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' } as const;
const json = { 'Content-Type': 'application/json' } as const;

const SUPPLY = [
  {
    productVersionId: 'pv-ar-1',
    offerVersion: 'ov-ar-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 9,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
  {
    productVersionId: 'pv-ar-2',
    offerVersion: 'ov-ar-2',
    basePrice: 17_000,
    resellerCommission: 1_500,
    available: 9,
    productName: 'Sac en cuir',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

/**
 * THE BOUTIK+ DOOR, DOUBLED to the real service's answers (the same bounds as
 * `regle-helpers.ts`'s `offerDouble`, which cites the contract test in
 * boutik-plus/services/offer-service): a supply read answers the projection or
 * 404; the confirmed-order wire answers 200 `registered`; a stock hold answers
 * `held` with its reservation id and an expiry, a release `released`. Nothing
 * else exists. It decides nothing about attribution — the Worker never asks it.
 */
async function porteBoutik(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
    return Response.json({ ok: true, status: 'registered' });
  }
  if (request.method === 'POST' && path === '/fulfillment/stock-hold') {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json({ status: 'held', reservationId: String(body['reservationId'] ?? ''), expiresAt: '2100-01-01T00:00:00.000Z', available: 8 });
  }
  if (request.method === 'POST' && path === '/fulfillment/stock-hold/release') {
    return Response.json({ status: 'released', available: 9 });
  }
  const single = /^\/supply-projection\/([^/]+)$/.exec(path);
  if (single) {
    const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
    if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
    return Response.json({ version: 1, asOf: new Date().toISOString(), value });
  }
  return Response.json({ status: 'not_found' }, { status: 404 });
}

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: {
    STOREFRONT: 'StorefrontDO',
    LISTING: 'ListingDO',
    CHECKOUT: 'CheckoutDO',
    ORDER: 'OrderDO',
    LADDER: 'BuyerLadderDO',
    ATTRIBUTION_LOCK: 'AttributionLockDO',
    COMPTES: 'ResellerAccountsDO',
    RESELLER: 'ResellerFeedDO',
    DISPATCH: 'DispatchIndexDO',
    PAYMENT_GROUP: 'PaymentGroupDO',
    WISHLIST: 'WishlistDO',
  },
  durableObjectsPersist: persist,
  bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET, PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET },
  serviceBindings: { OFFER: porteBoutik },
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

/* ───────────────────────────────── doors ───────────────────────────────── */

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function appel(path: string, init: RequestInit = {}) {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, json: safeJson(text), text };
}
const poste = (path: string, body: unknown, headers: Record<string, string> = json) =>
  appel(path, { method: 'POST', headers, body: JSON.stringify(body) });

let seq = 0;
const rk = (): string => `rk-ar-${String((seq += 1)).padStart(4, '0')}-${'z'.repeat(10)}`;

interface Boutique {
  readonly S: Seance;
  readonly resellerId: string;
  readonly id: string;
  readonly slug: string;
}

/** Her shop, en ligne, selling both articles — seated on the real doors. */
async function boutique(stem: string): Promise<Boutique> {
  const S = await seance(mf, `ar${stem.toLowerCase()}`);
  const B = boutiqueDe(S, stem);
  const created = await poste('/storefronts', {
    commandId: `cmd-create-${stem}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique de quartier', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-${stem}`, at: T0,
  }, S.bearer);
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
  const online = await poste(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  if (online.status !== 200) throw new Error(`setup: publish ${online.status} ${online.text}`);
  for (const [i, v] of SUPPLY.entries()) {
    const pub = await poste('/listings', {
      commandId: `cmd-listing-${stem}-${i}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion,
      markup: 1_500, correlationId: `corr-${stem}`, at: T0,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  }
  return { S, resellerId: S.accountId, id: B.id, slug: B.slug };
}

function demande(shop: Boutique, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    slug: shop.slug, pid: 'pv-ar-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
    attributionResellerId: shop.resellerId, requestKey: rk(), ...over,
  };
}

async function devisReserve(shop: Boutique, holderRef: string, pid = 'pv-ar-1') {
  const q = await poste('/checkout/quote', demande(shop, { pid }));
  if (q.status !== 200) throw new Error(`setup: quote ${q.status} ${q.text}`);
  const quoteId = String(q.json['quoteId']);
  const r = await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-res-${rk()}`, holderRef });
  if (r.status !== 200) throw new Error(`setup: reserve ${r.status} ${r.text}`);
  return { quoteId, orderId: orderIdForQuote(quoteId), amount: Number(q.json['amountPaidAtCheckout']) };
}

/* ───────────────────────────────── books ───────────────────────────────── */

/** The durable attribution lock for an order (null = never claimed). */
async function verrou(orderId: string): Promise<Record<string, unknown> | null> {
  const ns = await mf.getDurableObjectNamespace('ATTRIBUTION_LOCK');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/lock');
  return ((await res.json()) as { lock?: Record<string, unknown> | null }).lock ?? null;
}

/** The payee stored ON the quote, or undefined when no quote exists under this id. */
async function payeeDuDevis(quoteId: string): Promise<string | undefined> {
  const ns = await mf.getDurableObjectNamespace('CHECKOUT');
  const res = await ns.get(ns.idFromName(quoteId)).fetch('https://do/entry');
  const body = (await res.json()) as { ok?: boolean; quote?: { attributionResellerId?: string } };
  return body.ok === true ? body.quote?.attributionResellerId : undefined;
}

/**
 * WHAT A REQUEST KEY MINTED. The pointer is claim-or-tell: a key a refusal
 * already claimed TELLS its quote id; a key never claimed answers `claimed`
 * with this probe's id, which proves nothing was ever minted under it (the
 * probe's pointer names no quote, and the key is never used again).
 */
async function cleMinte(requestKey: string): Promise<{ quoteId: string; claimed: boolean }> {
  const ns = await mf.getDurableObjectNamespace('CHECKOUT');
  const res = await ns.get(ns.idFromName(`key:${requestKey}`)).fetch('https://do/key/claim', {
    method: 'POST',
    body: JSON.stringify({ candidateQuoteId: `quote-sonde-${requestKey}` }),
  });
  return (await res.json()) as { quoteId: string; claimed: boolean };
}

/** The listing book under a listing id: the stored canon listing, or undefined. */
async function annonce(listingId: string): Promise<{ resellerId?: string } | undefined> {
  const ns = await mf.getDurableObjectNamespace('LISTING');
  const res = await ns.get(ns.idFromName(listingId)).fetch('https://do/entry');
  return res.status === 200 ? ((await res.json()) as { resellerId?: string }) : undefined;
}

/** Which listing sells this product in this shop (the by-pid pointer the quote reads). */
async function annonceDuProduit(storefrontId: string, pid: string): Promise<string | undefined> {
  const ns = await mf.getDurableObjectNamespace('LISTING');
  const res = await ns.get(ns.idFromName(`pid:${storefrontId}:${pid}`)).fetch('https://do/pid-pointer');
  return res.status === 200 ? ((await res.json()) as { listingId?: string }).listingId : undefined;
}

/** Does the order exist at all (its own audit read)? */
async function commandeExiste(orderId: string): Promise<boolean> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit');
  return ((await res.json()) as { exists?: boolean }).exists === true;
}

/** The order's OWN answer to « is this sale hers? » — from its frozen quote. */
async function commandePour(orderId: string, resellerId: string): Promise<'sienne' | 'pas_la_sienne' | 'absente'> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch(`https://do/entry/reseller/${encodeURIComponent(resellerId)}`);
  const body = (await res.json()) as { ok?: boolean; exists?: boolean; reason?: string };
  if (body.ok === true && body.exists === true) return 'sienne';
  if (body.ok === true && body.exists === false) return 'absente';
  if (body.reason === 'not_yours') return 'pas_la_sienne';
  throw new Error(`order ${orderId} answered ${JSON.stringify(body)}`);
}

/** Her sales book, read with her own session. */
async function ventesDe(shop: Boutique): Promise<string[]> {
  const res = await appel('/reseller/ventes', { headers: shop.S.bearer });
  expect(res.status, res.text).toBe(200);
  return ((res.json['ventes'] as { orderId: string }[] | undefined) ?? []).map((v) => v.orderId);
}

/** A key that minted nothing: no quote under it, no order, no lock. */
async function rienSousLaCle(requestKey: string): Promise<void> {
  const cle = await cleMinte(requestKey);
  if (!cle.claimed) {
    expect(await payeeDuDevis(cle.quoteId), 'a refused ask must leave no quote').toBeUndefined();
  }
  const orderId = orderIdForQuote(cle.quoteId);
  expect(await commandeExiste(orderId)).toBe(false);
  expect(await verrou(orderId)).toBeNull();
}

/** The four books agree: the lock, the quote, and the order name `owner`, never `other`. */
async function tousNomment(o: { quoteId: string; orderId: string }, owner: Boutique, other: Boutique): Promise<void> {
  expect(await verrou(o.orderId)).toMatchObject({ checkoutRef: o.orderId, resellerId: owner.resellerId, tokenId: o.quoteId });
  expect(await payeeDuDevis(o.quoteId)).toBe(owner.resellerId);
  expect(await commandePour(o.orderId, owner.resellerId)).toBe('sienne');
  expect(await commandePour(o.orderId, other.resellerId)).toBe('pas_la_sienne');
}

async function confirmer(o: { orderId: string; amount: number }): Promise<void> {
  const key = await appel(`/checkout/webhook/leg-key/${encodeURIComponent(o.orderId)}?leg=checkout`, { headers: signe });
  expect(key.status, key.text).toBe(200);
  const event = composeSandboxConfirmation(o.orderId, o.amount, new Date().toISOString(), key.json['legKey']);
  const hook = await poste('/checkout/webhook/payment', event, signe);
  expect(hook.status, hook.text).toBe(200);
}

/* ───────────────────────────────── walks ───────────────────────────────── */

let A: Boutique;
let B: Boutique;
beforeAll(async () => {
  A = await boutique('AWA');
  B = await boutique('BINTOU');
});

describe('ATTRIBUTION-REGLE — who an order pays, on the REAL Worker', () => {
  it('(a) bought at her shop, the order is hers: the lock, the quote, the order and her sales book all name her, never the other seller', async () => {
    const o = await devisReserve(A, 'holder-ar-a');
    const created = await poste('/checkout/order', { quoteId: o.quoteId, holderRef: 'holder-ar-a', commandId: 'cmd-order-ar-a' });
    expect(created.status, created.text).toBe(200);
    await tousNomment(o, A, B);

    await confirmer(o);
    await tousNomment(o, A, B);
    expect(await ventesDe(A)).toContain(o.orderId);
    expect(await ventesDe(B)).not.toContain(o.orderId);
  });

  it('(b) a seller named in any field the buyer can send, or in a publish, never chooses who is paid', async () => {
    // THE BODY'S OWN FIELD, naming the other seller on her shop: refused by
    // name — never issued, never re-pointed.
    const autre = demande(A, { attributionResellerId: B.resellerId });
    const refused = await poste('/checkout/quote', autre);
    expect(refused.status, refused.text).toBe(422);
    expect(refused.json['error']).toBe('attribution_mismatch');
    await rienSousLaCle(String(autre['requestKey']));
    // …and her id on the OTHER seller's shop, the same.
    const croise = demande(B, { attributionResellerId: A.resellerId });
    const croiseRes = await poste('/checkout/quote', croise);
    expect(croiseRes.status, croiseRes.text).toBe(422);
    expect(croiseRes.json['error']).toBe('attribution_mismatch');
    await rienSousLaCle(String(croise['requestKey']));

    // ANY OTHER BODY FIELD that could carry a seller or a typed code is not a
    // field at all: refused by name, before any key is claimed.
    for (const champ of ['resellerId', 'ref', 'code', 'codeRevendeuse']) {
      const ask = demande(A, { [champ]: B.resellerId });
      const res = await poste('/checkout/quote', ask);
      expect(res.status, `${champ}: ${res.text}`).toBe(400);
      expect(res.json).toMatchObject({ error: 'unknown_field', field: champ });
      await rienSousLaCle(String(ask['requestKey']));
    }

    // THE QUERY AND THE HEADERS — the other seller in the link's query, in
    // made-up headers and as her session bearer: never read. Her shop's sale is hers.
    const enTete = { ...json, 'X-Reseller-Id': B.resellerId, 'X-Attribution-Reseller-Id': B.resellerId, Authorization: B.S.bearer.Authorization };
    const query = `?attributionResellerId=${B.resellerId}&ref=${B.resellerId}&resellerId=${B.resellerId}`;
    const q = await poste(`/checkout/quote${query}`, demande(A), enTete);
    expect(q.status, q.text).toBe(200);
    const quoteId = String(q.json['quoteId']);
    const orderId = orderIdForQuote(quoteId);
    expect(await payeeDuDevis(quoteId)).toBe(A.resellerId);
    const r = await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve${query}`, { commandId: 'cmd-res-ar-b', holderRef: 'holder-ar-b' }, enTete);
    expect(r.status, r.text).toBe(200);

    // The order door's body has no seller field either: refused, and no lock yet.
    for (const champ of ['attributionResellerId', 'resellerId', 'code']) {
      const res = await poste('/checkout/order', { quoteId, holderRef: 'holder-ar-b', commandId: `cmd-order-ar-b-${champ}`, [champ]: B.resellerId });
      expect(res.status, `${champ}: ${res.text}`).toBe(400);
      expect(res.json).toMatchObject({ error: 'unknown_field', field: champ });
      expect(await verrou(orderId)).toBeNull();
      expect(await commandeExiste(orderId)).toBe(false);
    }

    // A LISTE is the one other reference a shared link carries (`?liste=`):
    // it belongs to ONE boutique, so the other seller's liste never rides her sale.
    const liste = await poste('/listes', {
      slug: B.slug, nom: 'Mariage de Fati', pids: ['pv-ar-1'],
      livraison: { telephone: '70 11 22 33', quartier: 'Gounghin', repere: 'près du marché', zone: 'Ouagadougou' },
    });
    expect(liste.status, liste.text).toBe(200);
    const listeRef = String(liste.json['token']);
    const { zoneTo: _z, ...sansZone } = demande(A);
    const parListe = await poste('/checkout/quote', { ...sansZone, listeRef });
    expect(parListe.status, parListe.text).toBe(409);
    expect(parListe.json['reason']).toBe('liste_hors_boutique');
    await rienSousLaCle(String(sansZone['requestKey']));
    const commandeListe = await poste('/checkout/order', { quoteId, holderRef: 'holder-ar-b', commandId: 'cmd-order-ar-b-liste', listeRef });
    expect(commandeListe.status, commandeListe.text).toBe(422);
    expect(commandeListe.json['error']).toBe('liste_hors_boutique');
    expect(await verrou(orderId)).toBeNull();

    // The genuine order, with the other seller still in the query and the headers.
    const created = await poste(`/checkout/order${query}`, { quoteId, holderRef: 'holder-ar-b', commandId: 'cmd-order-ar-b' }, enTete);
    expect(created.status, created.text).toBe(200);
    await tousNomment({ quoteId, orderId }, A, B);

    // THE PAYEE'S ONLY SOURCE: the listing's `resellerId`, written at publish.
    // No publish can name anyone but the shop's owner — neither she (naming
    // the other seller) nor the other seller (on her shop, naming himself).
    // Her live listing for pv-ar-1 (see `boutique`). Both attempts below send
    // the very id an app derives for her shop and that product, so each is
    // refused by the rule it names — never by the id itself.
    const sienne = `lst-${A.id}-pv-ar-1`;
    const avant = JSON.stringify(await annonce(sienne));
    const publier = (S: Seance, commandId: string, resellerId: string) =>
      poste('/listings', {
        commandId, listingId: sienne, storefrontId: A.id, resellerId,
        productVersionId: 'pv-ar-1', offerVersion: 'ov-ar-1', markup: 1_500, correlationId: 'corr-vol', at: T0,
      }, S.bearer);
    const livreIntact = async () => {
      expect(JSON.stringify(await annonce(sienne)), 'nothing was written over her listing').toBe(avant);
      expect(await annonceDuProduit(A.id, 'pv-ar-1')).toBe(sienne);
      expect((await annonce(sienne))?.resellerId).toBe(A.resellerId);
      const frais = await poste('/checkout/quote', demande(A));
      expect(frais.status, frais.text).toBe(200);
      expect(await payeeDuDevis(String(frais.json['quoteId']))).toBe(A.resellerId);
    };
    // (i) Her own session, on her shop, naming the other seller as the payee.
    const parElle = await publier(A.S, 'cmd-vol-1', B.resellerId);
    expect(parElle.status, parElle.text).toBe(403);
    expect(parElle.json).toEqual({ error: 'not_owner' });
    await livreIntact();
    // (ii) The other seller's session, on HER shop, naming himself: her shop is
    // not his, and the answer is the one mute not-found.
    const parLui = await publier(B.S, 'cmd-vol-2', B.resellerId);
    expect(parLui.status, parLui.text).toBe(404);
    expect(parLui.json).toEqual({ error: 'not_found' });
    await livreIntact();
  });

  it('(c) a reference that does not resolve to her shop attributes nobody and never the platform: a named refusal, no quote, no order, no lock', async () => {
    const refuse = async (ask: Record<string, unknown>, status: number, reason: string, field?: string) => {
      const res = await poste('/checkout/quote', ask);
      expect(res.status, `${reason}: ${res.text}`).toBe(status);
      expect(res.json['error']).toBe(reason);
      if (field !== undefined) expect(res.json['field']).toBe(field);
      await rienSousLaCle(String(ask['requestKey']));
    };

    // A shop that never existed, and a slug one letter off hers.
    await refuse(demande(A, { slug: 'jamais-0000' }), 404, 'listing_unknown');
    await refuse(demande(A, { slug: `${A.slug}x` }), 404, 'listing_unknown');
    // A slug tampered out of the id alphabet.
    await refuse(demande(A, { slug: `${A.slug}/../x` }), 400, 'bad_field', 'slug');
    // A tampered seller on HER shop: the platform, the supplier, an id that exists nowhere.
    for (const intrus of ['platform', 'supplier', 'plateforme', 'rs-9999']) {
      await refuse(demande(A, { attributionResellerId: intrus }), 422, 'attribution_mismatch');
    }
    // No seller at all: nobody, never a default.
    await refuse(demande(A, { attributionResellerId: '' }), 422, 'attribution_missing');
    const { attributionResellerId: _a, ...sansVendeuse } = demande(A);
    await refuse(sansVendeuse, 422, 'attribution_missing');

    // HER SHOP DELETED (her own act): the link resolves to nothing.
    const D = await boutique('DELIA');
    const del = await appel(`/storefronts/${encodeURIComponent(D.id)}`, { method: 'DELETE', headers: D.S.bearer });
    expect(del.status, del.text).toBe(200);
    await refuse(demande(D), 404, 'listing_unknown');

    // HER SHOP TAKEN OFF LINE: refused by name, nobody attributed.
    const E = await boutique('EDWIGE');
    const off = await poste(`/storefronts/${encodeURIComponent(E.id)}/unpublish`, { correlationId: 'corr-hors-ligne' }, E.S.bearer);
    expect(off.status, off.text).toBe(200);
    await refuse(demande(E), 422, 'boutique_hors_ligne');

    // HER ACCOUNT PAUSED by the founder: no new quote, and a quote she held
    // from before the pause cannot become a sale — no order, no lock.
    const C = await boutique('CELINE');
    const avant = await devisReserve(C, 'holder-ar-c');
    const pause = await poste('/reseller/accounts/pause', { accountId: C.resellerId }, cleC);
    expect(pause.status, pause.text).toBe(200);
    await refuse(demande(C), 422, 'reseller_paused');
    const ordered = await poste('/checkout/order', { quoteId: avant.quoteId, holderRef: 'holder-ar-c', commandId: 'cmd-order-ar-c' });
    expect(ordered.status, ordered.text).toBe(422);
    expect(ordered.json['error']).toBe('reseller_paused');
    expect(await commandeExiste(avant.orderId)).toBe(false);
    expect(await verrou(avant.orderId)).toBeNull();
  });

  it('(d) once locked, no later act moves the lock — asked of the book after every act', async () => {
    const ask = demande(A);
    const q = await poste('/checkout/quote', ask);
    expect(q.status, q.text).toBe(200);
    const o = { quoteId: String(q.json['quoteId']), orderId: orderIdForQuote(String(q.json['quoteId'])), amount: Number(q.json['amountPaidAtCheckout']) };
    const r = await poste(`/checkout/quote/${encodeURIComponent(o.quoteId)}/reserve`, { commandId: 'cmd-res-ar-d', holderRef: 'holder-ar-d' });
    expect(r.status, r.text).toBe(200);
    const created = await poste('/checkout/order', { quoteId: o.quoteId, holderRef: 'holder-ar-d', commandId: 'cmd-order-ar-d' });
    expect(created.status, created.text).toBe(200);
    await tousNomment(o, A, B);

    // 1. The order again, naming the other seller: not a field.
    const encore = await poste('/checkout/order', { quoteId: o.quoteId, holderRef: 'holder-ar-d', commandId: 'cmd-order-ar-d', attributionResellerId: B.resellerId });
    expect(encore.status, encore.text).toBe(400);
    await tousNomment(o, A, B);
    // 2. The same request key, now naming the other seller: another intent, refused.
    const cle = await poste('/checkout/quote', { ...ask, attributionResellerId: B.resellerId });
    expect(cle.status, cle.text).toBe(409);
    expect(cle.json['error']).toBe('request_key_reused');
    await tousNomment(o, A, B);
    // 3. A fresh quote on her shop naming the other seller: refused by name.
    const neuf = await poste('/checkout/quote', demande(A, { attributionResellerId: B.resellerId }));
    expect(neuf.status, neuf.text).toBe(422);
    await tousNomment(o, A, B);
    // 4. The hold again, carrying a seller: not a field.
    const tenir = await poste(`/checkout/quote/${encodeURIComponent(o.quoteId)}/reserve`, { commandId: 'cmd-res-ar-d2', holderRef: 'holder-ar-d', resellerId: B.resellerId });
    expect(tenir.status, tenir.text).toBe(400);
    await tousNomment(o, A, B);
    // 5. The genuine retry: the same answer, the same lock.
    const rejeu = await poste('/checkout/order', { quoteId: o.quoteId, holderRef: 'holder-ar-d', commandId: 'cmd-order-ar-d' });
    expect(rejeu.status, rejeu.text).toBe(200);
    await tousNomment(o, A, B);
    // 6. The provider confirms: the confirmed order is hers, in her book.
    await confirmer(o);
    await tousNomment(o, A, B);
    expect(await ventesDe(A)).toContain(o.orderId);
    expect(await ventesDe(B)).not.toContain(o.orderId);

    // 7. A SECOND CLAIM ON THE BOOK, naming the other seller under another
    // token — the shape a competing signed product link would present. No
    // public door can present a second claim today (the order claims from its
    // own immutable quote, and /locks/* is mapped to nothing), so it is driven
    // on the REAL AttributionLockDO through Miniflare's namespace, as
    // attribution-lock.e2e seeds its foreign lock. Refused; the lock never moves.
    const ns = await mf.getDurableObjectNamespace('ATTRIBUTION_LOCK');
    const second = await ns.get(ns.idFromName(o.orderId)).fetch('https://do/lock', {
      method: 'POST',
      body: JSON.stringify({ checkoutRef: o.orderId, resellerId: B.resellerId, tokenId: 'jeton-produit-autre', at: new Date().toISOString() }),
    });
    expect(second.status).toBe(409);
    expect(((await second.json()) as { status?: string }).status).toBe('collision');
    await tousNomment(o, A, B);
    expect(await ventesDe(A)).toContain(o.orderId);
    expect(await ventesDe(B)).not.toContain(o.orderId);
  });

  it('(e) the grouped payment pays her too: each order locks from its own quote, and a panier naming two sellers is refused', async () => {
    // A seller field on the group's body: not a field. Nothing claimed.
    const x1 = await devisReserve(A, 'holder-ar-e1', 'pv-ar-1');
    const x2 = await devisReserve(A, 'holder-ar-e1', 'pv-ar-2');
    const champ = await poste('/checkout/group', { quoteIds: [x1.quoteId, x2.quoteId], holderRef: 'holder-ar-e1', commandId: 'cmd-grp-ar-e1', attributionResellerId: B.resellerId });
    expect(champ.status, champ.text).toBe(400);
    expect(champ.json).toMatchObject({ error: 'unknown_field', field: 'attributionResellerId' });
    for (const o of [x1, x2]) {
      expect(await verrou(o.orderId)).toBeNull();
      expect(await commandeExiste(o.orderId)).toBe(false);
    }

    // A panier mixing her article and the other seller's: refused, no order, no lock.
    const m1 = await devisReserve(A, 'holder-ar-e2', 'pv-ar-1');
    const m2 = await devisReserve(B, 'holder-ar-e2', 'pv-ar-2');
    const mixte = await poste('/checkout/group', { quoteIds: [m1.quoteId, m2.quoteId], holderRef: 'holder-ar-e2', commandId: 'cmd-grp-ar-e2' });
    expect(mixte.status, mixte.text).toBe(422);
    expect(mixte.json['error']).toBe('panier_incoherent');
    for (const o of [m1, m2]) {
      expect(await verrou(o.orderId)).toBeNull();
      expect(await commandeExiste(o.orderId)).toBe(false);
    }

    // Her panier, paid at once: every order is hers in every book.
    const paye = await poste('/checkout/group', { quoteIds: [x1.quoteId, x2.quoteId], holderRef: 'holder-ar-e1', commandId: 'cmd-grp-ar-e3' });
    expect(paye.status, paye.text).toBe(200);
    for (const o of [x1, x2]) await tousNomment(o, A, B);
  });
});
