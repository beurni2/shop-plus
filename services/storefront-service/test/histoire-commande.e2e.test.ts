import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  composeSandboxConfirmation,
  composeSandboxDoorConfirmation,
  composeSandboxRefund,
} from '../../../scripts/sandbox-payment-confirm.mjs';
import { OPS_SECRET, seance, boutiqueDe } from './seance';
import { JOUR, MINUTE, plusTot, vieillir } from './vieillir';

/**
 * ═══ HISTOIRE-COMMANDE-1 — ONE ORDER'S WHOLE STORY, on the REAL Worker ═══
 *
 * Execution Contract §8, item 8: « A support agent can reconstruct any
 * transaction from the correlation chain. » §6 names the chain. Every order
 * here is walked by the doors a person or a sister app really uses — her
 * checkout, the provider's webhook, Boutik+'s and Séra's progress doors — and
 * then the founder's own door is asked for its story:
 *
 *   · every fact in the order it happened, each sum to the franc;
 *   · the chain's numbers, null where the order holds none yet;
 *   · where each message to the other apps stands;
 *   · and NOTHING of hers: no phone, area, landmark or map point, no token, no
 *     handover code, no key or reference of the provider.
 *
 * Boutik+, Séra's delivery book and Séra's custody are stand-ins with the real
 * routes' bounds (messages-partages, renvoi-sera and porte-custody hold them
 * to the real doors): the credential first, then the shape, then the answer
 * that means « taken ». None of them says what the story should be.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-hc001';
const BOUTIK_SECRET = 'test-progress-write-secret-hc001';
const SERA_SECRET = 'test-progress-sera-secret-hc001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-hc001';
const ARM_SECRET = 'test-shop-arm-secret-hc001';
const INTAKE_SECRET = 'test-sera-intake-secret-hc001';
const SERA_BASE = 'http://sera.test';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
const cleC = { Authorization: `Bearer ${OPS_SECRET}` };
const ARM_KIND = ['buyer', 'drop', 'code'].join('_');
const PORTE = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

const CONTACT = { phone: '70 44 55 66', quartier: 'Dassasgho', repere: 'la boutique bleue', pin: { lat: 12.371532, lng: -1.519931, accuracy: 12 } };
/** Every trace of her contact, however a phone or a point may be written. */
const SES_DETAILS = ['70 44 55 66', '70445566', '22670445566', 'Dassasgho', 'boutique bleue', '12.371532', '1.519931'];

const SUPPLY = [
  { productVersionId: 'pv-hc-a', offerVersion: 'ov-hc-a', basePrice: 10_000, resellerCommission: 1_000, productName: 'Bazin riche' },
  { productVersionId: 'pv-hc-b', offerVersion: 'ov-hc-b', basePrice: 6_000, resellerCommission: 600, productName: 'Écharpe tissée' },
].map((v) => ({ ...v, available: 40, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified' }));

/** Boutik+ away: it takes nothing back to its stock while this stands. */
let stockMuet = false;
/** Boutik+ has no unit left to set aside while this stands. */
let stockVide = false;

async function offre(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (stockMuet && path === '/fulfillment/stock-hold/release') return Response.json({ error: 'unavailable' }, { status: 503 });
  if (stockVide && path === '/fulfillment/stock-hold') return Response.json({ error: 'insufficient_stock', available: 0 }, { status: 409 });
  const single = /^\/supply-projection\/([^/]+)$/.exec(path);
  if (single) {
    const v = SUPPLY.find((x) => x.productVersionId === decodeURIComponent(single[1]!));
    if (v === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
    return Response.json({ version: 1, asOf: new Date().toISOString(), value: v });
  }
  if (request.method === 'POST' && path === '/supply-grouping') {
    const ids = ((await request.json().catch(() => null)) as { productVersionIds?: string[] } | null)?.productVersionIds ?? [];
    return Response.json({ groups: [ids] });
  }
  if (request.method === 'POST' && /hold|release/.test(path)) return Response.json({ status: 'held', expiresAt: new Date(Date.now() + 120_000).toISOString() });
  if (request.method === 'POST' && path.startsWith('/fulfillment/')) {
    if (request.headers.get('Authorization') !== `Bearer ${FULFILL_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
    if (path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
    if (path === '/fulfillment/delivered') return Response.json({ ok: true, status: 'delivered' });
    if (path === '/fulfillment/delivery-refused') return Response.json({ ok: true, status: 'no_restock', faultClass: 'buyer' });
    if (path === '/fulfillment/package-lost') return Response.json({ ok: true, status: 'lost' });
  }
  return Response.json({ status: 'not_found' }, { status: 404 });
}

/** Boutik+'s media away: it erases nothing while this stands. */
let mediaMuet = false;
/** Every recording media keeps, by the reference it gave. */
const notes = new Set<string>();
/** Boutik+'s media, to the bounds of its two doors: `AudioDepot` takes a WebM recording, `AudioEffacement` erases one by its reference. */
async function depot(request: Request): Promise<Response> {
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/media/audio') return Response.json({ error: 'not_found' }, { status: 404 });
  const octets = new Uint8Array(await request.arrayBuffer());
  if (![0x1a, 0x45, 0xdf, 0xa3].every((o, i) => octets[i] === o)) return Response.json({ error: 'rejected', reason: 'unsupported_type' }, { status: 400 });
  const ref = `media/${crypto.randomUUID()}`;
  notes.add(ref);
  return Response.json({ ref, contentType: 'audio/webm', durationSeconds: null, byteLength: octets.length }, { status: 201 });
}
async function effacement(request: Request): Promise<Response> {
  if (request.method !== 'POST') return Response.json({ error: 'not_found' }, { status: 404 });
  const ref = ((await request.json().catch(() => null)) as { ref?: unknown } | null)?.ref;
  if (typeof ref !== 'string') return Response.json({ error: 'malformed', param: 'ref' }, { status: 400 });
  if (mediaMuet) return Response.json({ error: 'storage_unbound' }, { status: 503 });
  notes.delete(ref);
  return Response.json({ status: 'efface', ref });
}

async function garde(request: Request): Promise<Response> {
  if (request.headers.get('Authorization') !== `Bearer ${ARM_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const path = new URL(request.url).pathname;
  if (path === '/produce-shop/secrets/arm') return Response.json({ ok: true, status: 'armed', kind: ARM_KIND });
  if (path === '/produce-shop/door-reference' || path === '/produce-shop/door-signal') return Response.json({ ok: true, duplicate: false });
  return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
}

async function reseau(request: Request): Promise<Response> {
  const u = new URL(request.url);
  if (u.origin !== SERA_BASE || u.pathname !== '/intake/funding' || request.method !== 'POST') throw new TypeError(`no route to ${u.host}`);
  if (request.headers.get('Authorization') !== `Bearer ${INTAKE_SECRET}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const fait = (await request.json().catch(() => null)) as { orderId?: unknown } | null;
  if (typeof fait?.orderId !== 'string') return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
  return Response.json({ ok: true, orderId: fait.orderId, applied: true });
}

const sur = (t: string): Record<string, unknown> => {
  try {
    return JSON.parse(t) as Record<string, unknown>;
  } catch {
    return {};
  }
};
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let dernier = 0;
/** This file's one clock: two facts it dates never share an instant, so their order is the order they were sent in. */
async function instant(): Promise<string> {
  while (Date.now() <= dernier) await pause(1);
  dernier = Date.now();
  return new Date(dernier).toISOString();
}

interface Fait { le: string | null; fait: string; montant?: number; retenu?: number; issue?: string; raison?: string; faute?: string }
interface Message { message: string; etat: string; essais: number; livreLe?: string; reponse?: string; raison?: string }
interface Histoire {
  ok: true;
  orderId: string;
  etat: string;
  porte: string;
  chaine: Record<string, unknown>;
  payeeAvec: { groupId: string; orderIds: string[]; montant: number } | null;
  colis: { packageId: string; orderIds: string[] } | null;
  dus: { pour: string; montant: number; etat: string; retenues: string[] }[];
  faits: Fait[];
  aVerifierCoupees: number;
  porteNonLue: boolean;
  messages: Message[];
}
interface Commande { orderId: string; quoteId: string; buyerRef: string; paye: number; du: number; holderRef: string }

/** Every story this file read, as served, with the secrets of the order it tells: read once more at the end. */
const servies: { texte: string; secrets: string[] }[] = [];

/** One real Worker with its own store, and the roads that walk an order through it. */
function monde(prefixe: string, extra: Record<string, string> = {}) {
  const persist = mkdtempSync(join(tmpdir(), `histoire-${prefixe}-`));
  const monter = () => new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
      ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO', PAYMENT_GROUP: 'PaymentGroupDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET, CHECKOUT_OPS_SECRET: OPS_SECRET, FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
      PROGRESS_WRITE_SECRET: BOUTIK_SECRET, SERA_PROGRESS_SECRET: SERA_SECRET,
      SHOP_ARM_SECRET: ARM_SECRET, SERA_INTAKE_BASE: SERA_BASE, SERA_INTAKE_SECRET: INTAKE_SECRET,
      ...extra,
    },
    serviceBindings: { OFFER: offre, CUSTODY: garde, MEDIA: depot, MEDIA_EFFACEMENT: effacement },
    outboundService: reseau,
  });
  let mf = monter();

  async function appel(path: string, init: RequestInit = {}) {
    const res = await mf.dispatchFetch(`http://c${path}`, init as never);
    const text = await res.text();
    return { status: res.status, text, json: sur(text) };
  }
  const poste = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
    appel(path, { method: 'POST', headers, body: JSON.stringify(body) });
  const exige = async (quoi: string, r: Promise<{ status: number; text: string; json: Record<string, unknown> }>) => {
    const lu = await r;
    if (lu.status !== 200) throw new Error(`setup: ${quoi} ${lu.status} ${lu.text}`);
    return lu.json;
  };

  let seq = 0;
  const cle = (): string => `rk-hc-${prefixe}-${String((seq += 1)).padStart(4, '0')}-${'z'.repeat(10)}`;

  async function boutique(n: string): Promise<{ slug: string; resellerId: string; session: string }> {
    const S = await seance(mf, `hc${n}`);
    const B = boutiqueDe(S, 'HC');
    const T = new Date().toISOString();
    await exige('storefront', poste('/storefronts', {
      commandId: `cmd-create-hc-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Awa',
      zone: 'Ouagadougou', category: 'Général', correlationId: `corr-hc-${n}`, at: T,
    }, S.bearer));
    await poste(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
    for (const v of SUPPLY) {
      const pub = await exige('listing', poste('/listings', {
        commandId: `cmd-listing-hc-${n}-${v.productVersionId}`, listingId: `lst-${B.id}-${v.productVersionId}`, storefrontId: B.id,
        resellerId: S.accountId, productVersionId: v.productVersionId, offerVersion: v.offerVersion, markup: 1_500, correlationId: `corr-hc-${n}`, at: T,
      }, S.bearer));
      if (pub['status'] !== 'published') throw new Error(`setup: listing ${JSON.stringify(pub)}`);
    }
    return { slug: B.slug, resellerId: S.accountId, session: S.session };
  }

  /** Her price, then the product set aside for her. */
  async function devis(b: { slug: string; resellerId: string }, pid: string, mode: string, holderRef: string, panier?: string[]) {
    const q = await exige('quote', poste('/checkout/quote', {
      slug: b.slug, pid, paymentMode: mode, zoneTo: 'Ouagadougou', attributionResellerId: b.resellerId, requestKey: cle(),
      ...(panier !== undefined ? { panier } : {}),
    }));
    const quoteId = String(q['quoteId']);
    await exige('reserve', poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `rsv-${cle()}`, holderRef }));
    return { quoteId, paye: Number(q['amountPaidAtCheckout']), du: Number(q['amountDueAtDelivery']) };
  }

  async function commander(n: string, mode = 'FULL_PREPAY', contact: Record<string, unknown> = CONTACT): Promise<Commande> {
    const b = await boutique(n);
    const holderRef = `holder-hc-${n}`;
    const q = await devis(b, 'pv-hc-a', mode, holderRef);
    const o = await exige('order', poste('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: `cmd-order-hc-${n}`, contact }));
    return { ...q, orderId: `ord-${q.quoteId}`, buyerRef: String(o['buyerRef']), holderRef };
  }

  /** The key a payment was asked under, by the pretend provider's own read. */
  async function cleDe(id: string, leg: 'checkout' | 'door'): Promise<string> {
    const lu = await appel(`/checkout/webhook/leg-key/${encodeURIComponent(id)}?leg=${leg}`, { headers: signe });
    return typeof lu.json['legKey'] === 'string' ? lu.json['legKey'] : '';
  }
  /** The provider confirms a first payment: an order's own, or one made for several. */
  const confirmer = async (id: string, montant: number): Promise<void> => {
    await exige('webhook', poste('/checkout/webhook/payment', composeSandboxConfirmation(id, montant, await instant(), await cleDe(id, 'checkout')), signe));
  };
  /** The provider confirms what she paid at her door. */
  const confirmerPorte = async (id: string, montant: number): Promise<void> => {
    await exige('door webhook', poste('/checkout/webhook/door', composeSandboxDoorConfirmation(id, montant, await instant(), await cleDe(id, 'door')), signe));
  };
  /** The provider confirms every refund the order asked for; answers their keys. */
  async function rembourser(orderId: string): Promise<{ refundKey: string; collectRef: string }[]> {
    const demandes = await jusqua(
      () => appel(`/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, { headers: signe }),
      (r) => ((r.json['remboursements'] as unknown[] | undefined) ?? []).length > 0,
    );
    const lignes = demandes.json['remboursements'] as { legType: string; refundKey: string; collectRef: string; amount: number }[];
    for (const l of lignes) await exige('refund webhook', poste('/checkout/webhook/refund', composeSandboxRefund(orderId, l, await instant()), signe));
    return lignes;
  }

  const boutik = async (orderId: string, nom: 'accepted' | 'ready' | 'rejected', version: number): Promise<void> => {
    const at = await instant();
    await exige(nom, poste('/fulfillment/progress', {
      name: `fulfillment.${nom}.v1`,
      envelope: { command_id: `ful-${nom}-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: version, actor: 'offer-service:fulfillment', serverTime: at, version: '1' },
      payload: { orderId, at },
    }, { 'Content-Type': 'application/json', Authorization: `Bearer ${BOUTIK_SECRET}` }));
  };
  const cleSera = { 'Content-Type': 'application/json', Authorization: `Bearer ${SERA_SECRET}` };
  const route = async (orderId: string, stage: 'en_route' | 'arrivee'): Promise<void> => {
    await exige(stage, poste('/fulfillment/transit', { orderId, stage, asOf: await instant() }, cleSera));
  };
  const sera = async (orderId: string, name: string, payload: Record<string, unknown>): Promise<void> => {
    await exige(name, poste('/fulfillment/progress', {
      name,
      envelope: { command_id: `${name}-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: await instant(), version: '1' },
      payload,
    }, cleSera));
  };
  const livrer = (orderId: string) =>
    sera(orderId, 'delivery.validated.v1', {
      order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`, result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-hc-001',
    });

  const lireHistoire = (orderId: string, headers: Record<string, string> = cleC) => appel(`/checkout/dispatch/${encodeURIComponent(orderId)}/histoire`, { headers });
  /**
   * The story, once it says what the walk is waiting for. The Worker sends its
   * messages on its own clock, so the read waits for them and for nothing else.
   */
  async function histoire(o: { orderId: string; buyerRef: string }, pret: (h: Histoire) => boolean = () => true): Promise<Histoire> {
    const lu = await jusqua(() => lireHistoire(o.orderId), (r) => r.status !== 200 || pret(r.json as unknown as Histoire));
    expect(lu.status, lu.text).toBe(200);
    const remise = await appel(`/checkout/order/${encodeURIComponent(o.orderId)}/remise`, { headers: { Authorization: `Bearer ${o.buyerRef}` } });
    const code = Object.values(remise.json).find((v) => typeof v === 'string' && /^\d{6}$/.test(v)) as string | undefined;
    const cles = [await cleDe(o.orderId, 'checkout'), await cleDe(o.orderId, 'door')].filter((k) => k !== '');
    servies.push({ texte: lu.text, secrets: [o.buyerRef, ...cles, ...(code !== undefined ? [code] : [])] });
    return lu.json as unknown as Histoire;
  }

  return {
    appel, poste, exige, boutique, devis, commander, confirmer, confirmerPorte, rembourser, boutik, route, sera, livrer, lireHistoire, histoire,
    monde: () => mf,
    /** The same world, `ms` later: stopped, made older, started again (`vieillir`). */
    plusTard: async (ms: number) => {
      await mf.dispose();
      vieillir(persist, ms);
      mf = monter();
    },
    fermer: async () => {
      await mf.dispose();
      rmSync(persist, { recursive: true, force: true });
    },
  };
}

async function jusqua<T>(lire: () => Promise<T>, ok: (v: T) => boolean, ms = 10_000): Promise<T> {
  const fin = Date.now() + ms;
  let v = await lire();
  while (!ok(v) && Date.now() < fin) {
    await pause(50);
    v = await lire();
  }
  return v;
}

const noms = (h: Histoire): string[] => h.faits.map((f) => f.fait);
const fait = (h: Histoire, nom: string): Fait => {
  const trouves = h.faits.filter((f) => f.fait === nom);
  expect(trouves, `one « ${nom} »`).toHaveLength(1);
  return trouves[0]!;
};
const etats = (h: Histoire): Record<string, string> => Object.fromEntries(h.messages.map((m) => [m.message, m.etat]));
const passes = (...attendus: string[]) => (h: Histoire): boolean => attendus.every((m) => etats(h)[m] === 'delivered');
/** Each fact's instant reads, and no fact is told before one that happened earlier. */
function dansLOrdre(h: Histoire): void {
  const instants = h.faits.map((f) => f.le);
  for (const le of instants) expect(le).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  expect(instants).toEqual([...instants].sort());
}

let W: ReturnType<typeof monde>;
beforeAll(() => {
  W = monde('un');
});
afterAll(() => W?.fermer());

describe('HISTOIRE-COMMANDE-1 — the founder reads one order from its first instant to its last', () => {
  it('paid in full and delivered: each fact in the order it happened, each sum to the franc, the whole chain, every message passed', async () => {
    const o = await W.commander('0001');
    expect(o.paye, 'B 10 000 + M 1 500 + D 1 000').toBe(12_500);

    // Before a franc is confirmed the story already tells what was asked, and holds no number it does not have.
    const debut = await W.histoire(o);
    expect(noms(debut)).toEqual(['commande_creee', 'paiement_demande']);
    expect(debut).toMatchObject({ ok: true, orderId: o.orderId, etat: 'payment_pending', porte: 'none', payeeAvec: null, colis: null, dus: [], aVerifierCoupees: 0, messages: [] });
    expect(debut.chaine).toMatchObject({ package_id: null, delivery_task_id: null, validation_id: null, settlement_obligation_ids: [], provider_payout_id: null });

    await W.confirmer(o.orderId, o.paye);
    await W.boutik(o.orderId, 'accepted', 1);
    await W.boutik(o.orderId, 'ready', 2);
    await W.route(o.orderId, 'en_route');
    await W.route(o.orderId, 'arrivee');
    await W.livrer(o.orderId);

    const attendus = ['boutik_commande', 'sera_commande', 'revendeuse_vente', 'sera_code', 'boutik_livree'];
    const h = await W.histoire(o, passes(...attendus));
    expect(noms(h)).toEqual([
      'commande_creee', 'paiement_demande', 'paiement_confirme', 'commande_confirmee', 'fournisseur_accepte', 'colis_pret',
      'livreur_parti', 'livreur_arrive', 'livraison_validee', 'lien_proche_decide',
    ]);
    dansLOrdre(h);
    expect(fait(h, 'paiement_demande').montant).toBe(12_500);
    expect(fait(h, 'paiement_confirme').montant).toBe(12_500);

    // Execution Contract §6, name for name.
    expect(h.chaine).toEqual({
      correlation_id: `corr-${o.orderId}`,
      quote_id: o.quoteId,
      reservation_id: expect.stringMatching(/.+/),
      payment_attempt_id: expect.stringMatching(/.+/),
      prior_payment_attempt_ids: [],
      order_id: o.orderId,
      package_id: null,
      delivery_task_id: `task-${o.orderId}`,
      validation_id: `val-${o.orderId}`,
      settlement_obligation_ids: h.dus.map((d) => `${o.orderId}:${d.pour}`),
      provider_payout_id: null,
    });
    expect(h.chaine['payment_attempt_id'], 'the number the order asked under does not change when it is paid').toBe(debut.chaine['payment_attempt_id']);
    // Who is owed what: the supplier B − C, the reseller C + M (fees at 0 since 2026-08-25).
    expect(h.dus.map((d) => [d.pour.split(':')[0], d.montant, d.etat])).toEqual([['supplier', 9_000, 'Eligible'], ['reseller', 2_500, 'Eligible']]);

    expect(h.messages.map((m) => m.message).sort()).toEqual([...attendus].sort());
    for (const m of h.messages) {
      expect(m, m.message).toMatchObject({ etat: 'delivered', essais: 1 });
      expect(m.livreLe, m.message).toMatch(/Z$/);
    }
  }, 120_000);

  it('the product paid at her door: both payments, asked then confirmed, and the rider’s book told', async () => {
    const o = await W.commander('0002', PORTE);
    expect([o.paye, o.du], 'the delivery fee now, the product at the door').toEqual([1_000, 11_500]);
    await W.confirmer(o.orderId, o.paye);
    expect((await W.histoire(o)).porte, 'the product is still due at her door').toBe('due');
    await W.route(o.orderId, 'en_route');
    await W.route(o.orderId, 'arrivee');
    await W.exige('door-charge', W.poste(`/checkout/order/${encodeURIComponent(o.orderId)}/door-charge`, { holderRef: o.holderRef, commandId: 'cmd-porte-hc-0002' }));
    await W.confirmerPorte(o.orderId, o.du);
    await W.livrer(o.orderId);

    const h = await W.histoire(o, passes('sera_porte_paiement', 'sera_code'));
    expect(noms(h)).toEqual([
      'commande_creee', 'paiement_demande', 'paiement_confirme', 'commande_confirmee', 'livreur_parti', 'livreur_arrive',
      'paiement_porte_demande', 'paiement_porte_confirme', 'livraison_validee', 'lien_proche_decide',
    ]);
    dansLOrdre(h);
    expect(h.porte).toBe('paid');
    expect([fait(h, 'paiement_demande').montant, fait(h, 'paiement_confirme').montant]).toEqual([1_000, 1_000]);
    expect([fait(h, 'paiement_porte_demande').montant, fait(h, 'paiement_porte_confirme').montant]).toEqual([11_500, 11_500]);
    expect(etats(h)).toMatchObject({ sera_porte_paiement: 'delivered' });
  }, 120_000);

  it('refused at her door by her: whose fault, what goes back and what is kept, then the day the money is back', async () => {
    const o = await W.commander('0003');
    await W.confirmer(o.orderId, o.paye);
    await W.route(o.orderId, 'arrivee');
    await W.sera(o.orderId, 'delivery.refused.v1', {
      order_id: o.orderId, task_id: `task-${o.orderId}`, family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true,
    });
    const ouvert = await W.histoire(o, (h) => noms(h).includes('remboursement_ouvert'));
    expect(fait(ouvert, 'livraison_refusee').faute).toBe('buyer');
    expect(fait(ouvert, 'remboursement_ouvert'), 'the product goes back, the delivery fee is kept').toMatchObject({ montant: 11_500, retenu: 1_000 });
    expect(noms(ouvert)).not.toContain('remboursement_confirme');
    expect(ouvert.chaine['delivery_task_id'], 'Séra’s refusal names its delivery too').toBe(`task-${o.orderId}`);
    expect(ouvert.dus, 'nobody is owed for a refused product').toEqual([]);

    const cles = await W.rembourser(o.orderId);
    const h = await W.histoire(o, passes('boutik_refusee'));
    servies.push({ texte: JSON.stringify(h), secrets: cles.flatMap((l) => [l.refundKey, l.collectRef]) });
    expect(noms(h).slice(-3)).toEqual(['livraison_refusee', 'remboursement_ouvert', 'remboursement_confirme']);
    dansLOrdre(h);
    expect(fait(h, 'remboursement_confirme').montant).toBe(11_500);
    expect(h.etat).toBe('refunded');
  }, 120_000);

  it('refused by the supplier: every franc goes back, Séra is told, and her code is never sent', async () => {
    const o = await W.commander('0004');
    await W.confirmer(o.orderId, o.paye);
    await W.histoire(o, passes('sera_commande'));
    await W.boutik(o.orderId, 'rejected', 1);
    const h = await W.histoire(o, (x) => noms(x).includes('remboursement_ouvert') && passes('sera_annulation')(x));
    expect(noms(h).slice(-2)).toEqual(['fournisseur_refuse', 'remboursement_ouvert']);
    expect(fait(h, 'remboursement_ouvert')).toMatchObject({ montant: 12_500, raison: 'refus_fournisseur' });
    expect(fait(h, 'remboursement_ouvert')).not.toHaveProperty('retenu');
    expect(h.chaine).toMatchObject({ delivery_task_id: null, validation_id: null });
  }, 120_000);

  it('a parcel declared lost while a rider held it: said, refunded in full, and Boutik+ told', async () => {
    const o = await W.commander('0005');
    await W.confirmer(o.orderId, o.paye);
    await W.route(o.orderId, 'en_route');
    const at = await instant();
    await W.sera(o.orderId, 'package.lost.v1', { orderId: o.orderId, at });
    const h = await W.histoire(o, passes('boutik_perdue'));
    expect(fait(h, 'colis_perdu').le).toBe(at);
    expect(fait(h, 'remboursement_ouvert')).toMatchObject({ montant: 12_500 });
    expect(etats(h)['boutik_perdue']).toBe('delivered');
  }, 120_000);

  it('refused at the supplier’s, before the road: told apart from a refusal at her door, with whose fault, and every franc goes back', async () => {
    const o = await W.commander('0008');
    await W.confirmer(o.orderId, o.paye);
    await W.sera(o.orderId, 'delivery.refused.v1', {
      order_id: o.orderId, task_id: `task-${o.orderId}`, rejection: 'pickup_refusal', fault_class: 'seller', failed_checks: ['emballage_intact'],
    });
    const h = await W.histoire(o, (x) => noms(x).includes('remboursement_ouvert'));
    expect(noms(h).slice(-2)).toEqual(['enlevement_refuse', 'remboursement_ouvert']);
    expect(fait(h, 'enlevement_refuse')).toMatchObject({ raison: 'refus_enlevement', faute: 'seller' });
    expect(fait(h, 'remboursement_ouvert')).toMatchObject({ montant: 12_500, raison: 'refus_enlevement' });
    expect(fait(h, 'remboursement_ouvert')).not.toHaveProperty('retenu');
  }, 120_000);

  it('refused for the seller’s fault while her door payment is on its way: the refund opened first keeps its own sum, and the door’s sum joins it the moment it is confirmed', async () => {
    const o = await W.commander('0013', PORTE);
    await W.confirmer(o.orderId, o.paye);
    await W.route(o.orderId, 'arrivee');
    await W.exige('door-charge', W.poste(`/checkout/order/${encodeURIComponent(o.orderId)}/door-charge`, { holderRef: o.holderRef, commandId: 'cmd-porte-hc-0013' }));
    await W.sera(o.orderId, 'delivery.refused.v1', { order_id: o.orderId, task_id: `task-${o.orderId}`, rejection: 'valid_rejection', fault_class: 'seller' });
    const ouvert = await W.histoire(o, (h) => noms(h).includes('remboursement_ouvert'));
    const debut = ouvert.faits.slice(ouvert.faits.findIndex((f) => f.fait === 'livraison_refusee'));
    expect(debut.map(({ le: _, ...f }) => f)).toEqual([
      { fait: 'livraison_refusee', raison: 'refus_justifie', faute: 'seller' }, { fait: 'remboursement_ouvert', montant: 1_000, raison: 'refus_justifie' },
    ]);

    await W.confirmerPorte(o.orderId, o.du);
    const h = await W.histoire(o, (x) => noms(x).includes('paiement_porte_confirme'));
    const suite = h.faits.slice(h.faits.findIndex((f) => f.fait === 'livraison_refusee'));
    expect(suite.slice(0, 2), 'what was already told does not change').toEqual(debut);
    expect(suite.slice(2).map(({ le: _, ...f }) => f)).toEqual([
      { fait: 'paiement_porte_confirme', montant: 11_500 }, { fait: 'remboursement_ouvert', montant: 11_500, raison: 'refus_justifie' },
    ]);
  }, 120_000);

  /** A delivered order made under the seller's own number: her part of it is held back. */
  async function partTenue(n: string) {
    const b = await W.boutique(n);
    const elle = { 'Content-Type': 'application/json', Authorization: `Bearer ${b.session}` };
    const sonNumero = String((await W.exige('profile', W.poste('/reseller/profile', {}, elle)))['phone']);
    const holderRef = `holder-hc-${n}`;
    const q = await W.devis(b, 'pv-hc-a', 'FULL_PREPAY', holderRef);
    const cree = await W.exige('order', W.poste('/checkout/order', { quoteId: q.quoteId, holderRef, commandId: `cmd-order-hc-${n}`, contact: { ...CONTACT, phone: sonNumero } }));
    const o = { orderId: `ord-${q.quoteId}`, buyerRef: String(cree['buyerRef']) };
    await W.confirmer(o.orderId, q.paye);
    await W.livrer(o.orderId);
    const h = await W.histoire(o, (x) => noms(x).includes('lien_proche_decide'));
    expect(fait(h, 'lien_proche_decide').raison).toBe('auto_void');
    expect(du(h)).toEqual([['supplier', 9_000, 'Eligible', []], ['reseller', 2_500, 'Held', ['related_party:auto_void']]]);
    return { o, elle, sonNumero };
  }
  const du = (h: Histoire) => h.dus.map((d) => [d.pour.split(':')[0], d.montant, d.etat, d.retenues]);
  const trancher = (orderId: string, outcome: string) =>
    W.exige('ruling', W.poste(`/orders/${encodeURIComponent(orderId)}/related-party/resolve`, { outcome }, { 'Content-Type': 'application/json', ...cleC }));

  it('the seller’s own number on the order: her part is held back, then payable again once the founder rules for her; the supplier’s never moves', async () => {
    const { o, elle, sonNumero } = await partTenue('0009');
    const sesMots = 'Ma cliente a pris mon téléphone pour commander.';
    await W.exige('contest', W.poste(`/reseller/ventes/${encodeURIComponent(o.orderId)}/contester`, { texte: sesMots }, elle));
    // The orders list says it waits for him; the story tells it once, as her contest.
    expect(noms(await W.histoire(o, (x) => noms(x).includes('lien_proche_conteste'))).slice(-3)).toEqual(['livraison_validee', 'lien_proche_decide', 'lien_proche_conteste']);
    await trancher(o.orderId, 'clear');
    const h = await W.histoire(o, (x) => noms(x).includes('lien_proche_tranche'));
    expect(noms(h).slice(-4)).toEqual(['livraison_validee', 'lien_proche_decide', 'lien_proche_conteste', 'lien_proche_tranche']);
    dansLOrdre(h);
    expect(fait(h, 'lien_proche_tranche').raison).toBe('clear');
    expect(du(h)).toEqual([['supplier', 9_000, 'Eligible', []], ['reseller', 2_500, 'Eligible', []]]);
    servies.push({ texte: JSON.stringify(h), secrets: [sesMots, sonNumero, sonNumero.replace(/\D/g, '').slice(-8)] });
  }, 120_000);

  it('ruled against her: her part stays held, by the check and then by the ruling', async () => {
    const { o } = await partTenue('0010');
    await trancher(o.orderId, 'violation');
    const h = await W.histoire(o, (x) => noms(x).includes('lien_proche_tranche'));
    expect(fait(h, 'lien_proche_tranche').raison).toBe('violation');
    expect(du(h)).toEqual([['supplier', 9_000, 'Eligible', []], ['reseller', 2_500, 'Held', ['related_party:auto_void', 'related_party:violation']]]);
  }, 120_000);

  /** Two articles of one supplier, paid for in one go. */
  async function deuxArticles(n: string, mode: string) {
    const b = await W.boutique(n);
    const holderRef = `holder-hc-${n}`;
    const panier = ['pv-hc-a', 'pv-hc-b'];
    const [qa, qb] = [await W.devis(b, 'pv-hc-a', mode, holderRef, panier), await W.devis(b, 'pv-hc-b', mode, holderRef, panier)];
    const g = await W.exige('group', W.poste('/checkout/group', { quoteIds: [qa.quoteId, qb.quoteId], holderRef, commandId: `cmd-group-hc-${n}`, contact: CONTACT }));
    const groupId = String(g['groupId']);
    await W.confirmer(groupId, qa.paye + qb.paye);
    const refs = new Map((g['commandes'] as { orderId: string; buyerRef: string }[]).map((c) => [c.orderId, c.buyerRef]));
    const articles = [qa, qb].map((q) => ({ ...q, orderId: `ord-${q.quoteId}`, buyerRef: refs.get(`ord-${q.quoteId}`)! }));
    return { groupId, holderRef, packageId: (g['colis'] as { packageId: string }[])[0]!.packageId, articles, orderIds: articles.map((a) => a.orderId).sort() };
  }

  it('two articles in one payment and one parcel: each tells its own share, and names the other', async () => {
    const { groupId, packageId, articles, orderIds } = await deuxArticles('0006', 'FULL_PREPAY');
    const total = articles[0]!.paye + articles[1]!.paye;
    const parts: number[] = [];
    for (const a of articles) {
      const h = await W.histoire(a, (x) => x.etat === 'confirmed');
      expect({ ...h.payeeAvec, orderIds: [...h.payeeAvec!.orderIds].sort() }, 'the payment, every order it paid for, and its one sum').toEqual({ groupId, orderIds, montant: total });
      expect({ ...h.colis, orderIds: [...h.colis!.orderIds].sort() }, 'one parcel').toEqual({ packageId, orderIds });
      expect(h.chaine['package_id']).toBe(packageId);
      expect(noms(h)).toEqual(['commande_creee', 'paiement_demande', 'paiement_confirme', 'commande_confirmee']);
      expect(fait(h, 'paiement_demande'), 'the one payment heard the provider, not this order').not.toHaveProperty('issue');
      expect(fait(h, 'paiement_confirme').montant, 'its own share, never the whole payment').toBe(a.paye);
      parts.push(fait(h, 'paiement_confirme').montant!);
    }
    expect(parts[0]! + parts[1]!, 'the shares make the one payment').toBe(total);
  }, 120_000);

  it('a parcel paid at her door: the one payment asked for both is told on each, for its own share, and custody told whose it is', async () => {
    const g = await deuxArticles('0007', PORTE);
    for (const id of g.orderIds) {
      await W.route(id, 'en_route');
      await W.route(id, 'arrivee');
    }
    await W.exige('porte', W.poste(`/checkout/group/${encodeURIComponent(g.groupId)}/porte`, {
      packageId: g.packageId, orderIds: g.orderIds, holderRef: g.holderRef, commandId: 'cmd-porte-hc-0007',
    }));
    await W.confirmerPorte(`${g.groupId}-porte-1`, g.articles[0]!.du + g.articles[1]!.du);
    for (const a of g.articles) {
      const h = await W.histoire(a, passes('sera_porte_reference', 'sera_porte_paiement'));
      expect(h.porte).toBe('paid');
      expect(h.porteNonLue).toBe(false);
      expect(noms(h).slice(-2)).toEqual(['paiement_porte_demande', 'paiement_porte_confirme']);
      dansLOrdre(h);
      expect(fait(h, 'paiement_porte_demande')).toMatchObject({ montant: a.du, issue: 'accepted' });
      expect(fait(h, 'paiement_porte_confirme').montant).toBe(a.du);
      expect(h.messages.find((m) => m.message === 'sera_porte_reference')).toMatchObject({ etat: 'delivered', essais: 1, reponse: 'accepted' });
    }
  }, 120_000);
});

describe('a payment the order ended before it asked the provider', () => {
  it('Boutik+ has nothing left when she pays, for one article or for one of two: the story says that is why, and that the provider answered nothing', async () => {
    const b = await W.boutique('0011');
    const seul = await W.devis(b, 'pv-hc-a', 'FULL_PREPAY', 'holder-hc-0011');
    const panier = ['pv-hc-a', 'pv-hc-b'];
    const deux = [await W.devis(b, 'pv-hc-a', 'FULL_PREPAY', 'holder-hc-0012', panier), await W.devis(b, 'pv-hc-b', 'FULL_PREPAY', 'holder-hc-0012', panier)];
    stockVide = true;
    const refus = [
      await W.poste('/checkout/order', { quoteId: seul.quoteId, holderRef: 'holder-hc-0011', commandId: 'cmd-order-hc-0011', contact: CONTACT }),
      await W.poste('/checkout/group', { quoteIds: deux.map((q) => q.quoteId), holderRef: 'holder-hc-0012', commandId: 'cmd-group-hc-0012', contact: CONTACT }),
    ];
    stockVide = false;
    for (const r of refus) expect([r.status, r.json['error']], r.text).toEqual([422, 'out_of_stock']);

    for (const q of [seul, ...deux]) {
      const lu = await jusqua(
        () => W.lireHistoire(`ord-${q.quoteId}`),
        (r) => r.status !== 200 || passes('reservation_rendue', 'stock_rendu')(r.json as unknown as Histoire),
      );
      expect(lu.status, lu.text).toBe(200);
      servies.push({ texte: lu.text, secrets: [] });
      const h = lu.json as unknown as Histoire;
      expect(h.etat).toBe('payment_failed');
      expect(h.faits.map(({ le: _, ...f }) => f)).toEqual([
        { fait: 'commande_creee' }, { fait: 'paiement_demande', montant: q.paye }, { fait: 'paiement_echoue', raison: 'out_of_stock' },
      ]);
    }
  }, 120_000);
});

describe('thirty days after an order ends', () => {
  let V: ReturnType<typeof monde>;
  beforeAll(() => {
    V = monde('vieux');
  });
  afterAll(() => V?.fermer());

  it('her details are gone from the order, and its story is whole: the same facts, and the day they were erased', async () => {
    const o = await V.commander('0301');
    await V.confirmer(o.orderId, o.paye);
    await V.livrer(o.orderId);
    const avant = await V.histoire(o, passes('boutik_commande', 'sera_commande', 'revendeuse_vente', 'sera_code', 'boutik_livree'));
    expect(noms(avant)).not.toContain('coordonnees_effacees');

    await V.plusTard(31 * JOUR);
    const h = await V.histoire(o, (x) => noms(x).includes('coordonnees_effacees'));
    const { faits, ...reste } = h;
    const { faits: faitsAvant, ...resteAvant } = plusTot(avant, 31 * JOUR);
    expect(faits.slice(0, -1), 'every fact it told before').toEqual(faitsAvant);
    expect(faits.at(-1)).toEqual({ le: expect.stringMatching(/Z$/), fait: 'coordonnees_effacees' });
    expect(reste).toEqual(resteAvant);
  }, 120_000);

  it('her voice recording goes with them: told as waiting while Boutik+’s media does not answer, then as done, and never by its reference', async () => {
    const webm = new Uint8Array(180).fill(0x42);
    webm.set([0x1a, 0x45, 0xdf, 0xa3]);
    const deja = notes.size;
    const o = await V.commander('0302', 'FULL_PREPAY', { ...CONTACT, audioB64: Buffer.from(webm).toString('base64') });
    expect(notes.size, 'media took her recording').toBe(deja + 1);
    const ref = [...notes].at(-1)!;
    await V.confirmer(o.orderId, o.paye);
    await V.livrer(o.orderId);
    const note = (h: Histoire) => h.messages.find((m) => m.message === 'boutik_note_a_effacer');
    expect(note(await V.histoire(o, passes('boutik_livree'))), 'nothing to erase while the order still needs it').toBeUndefined();

    mediaMuet = true;
    await V.plusTard(31 * JOUR);
    const attend = await V.histoire(o, (h) => (note(h)?.essais ?? 0) > 0);
    expect(noms(attend)).toContain('coordonnees_effacees');
    expect(note(attend)).toEqual({ message: 'boutik_note_a_effacer', etat: 'pending', essais: 1 });
    expect(notes.has(ref), 'media still keeps it').toBe(true);

    mediaMuet = false;
    await V.plusTard(2 * MINUTE);
    const fini = await V.histoire(o, passes('boutik_note_a_effacer'));
    expect(note(fini)).toEqual({ message: 'boutik_note_a_effacer', etat: 'delivered', essais: 2, livreLe: expect.stringMatching(/Z$/) });
    expect(notes.has(ref), 'media keeps it no more').toBe(false);
    for (const h of [attend, fini]) servies.push({ texte: JSON.stringify(h), secrets: [ref, ref.slice('media/'.length)] });
  }, 120_000);
});

describe('a payment that failed, then went through', () => {
  // The certified sandbox provider answers nothing to the first charge of every order: the one road by which a payment fails for real.
  let E: ReturnType<typeof monde>;
  beforeAll(() => {
    E = monde('echec', { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNInitiates: 1 }) });
  });
  afterAll(() => E?.fermer());

  it('both asks are told, with the failure between them, and the first attempt’s number is kept', async () => {
    const o = await E.commander('0101');
    const echouee = await E.histoire(o, passes('reservation_rendue', 'stock_rendu'));
    expect(echouee.etat).toBe('payment_failed');
    expect(noms(echouee)).toEqual(['commande_creee', 'paiement_demande', 'paiement_echoue']);
    expect(fait(echouee, 'paiement_echoue').raison, 'the record’s own word for why').toMatch(/^[a-z_]+$/);
    const premier = echouee.chaine['payment_attempt_id'];

    // She taps « Réessayer »: the order sets the product aside again, then asks the payment again.
    const r = await E.exige('retry', E.poste('/checkout/order', { quoteId: o.quoteId, holderRef: o.holderRef, commandId: 'cmd-order-hc-0101-bis', contact: CONTACT }));
    expect(r['state']).toBe('payment_pending');
    await E.confirmer(o.orderId, o.paye);

    const h = await E.histoire(o, (x) => x.etat === 'confirmed');
    expect(noms(h)).toEqual(['commande_creee', 'paiement_demande', 'paiement_echoue', 'paiement_demande', 'paiement_confirme', 'commande_confirmee']);
    dansLOrdre(h);
    const demandes = h.faits.filter((f) => f.fait === 'paiement_demande');
    expect(demandes.map((f) => f.montant)).toEqual([12_500, 12_500]);
    expect(new Set(demandes.map((f) => f.issue)).size, 'the two asks were not answered alike').toBe(2);
    expect(h.chaine['prior_payment_attempt_ids']).toEqual([premier]);
    expect(h.chaine['payment_attempt_id']).not.toBe(premier);
  }, 120_000);

  it('a message Boutik+ does not take is told as it stands: waiting, tried once, and why it was sent; taken at the next try, with its instant', async () => {
    const stock = (h: Histoire) => h.messages.find((m) => m.message === 'stock_rendu');
    stockMuet = true;
    const o = await E.commander('0102');
    const bloquee = await E.histoire(o, (h) => passes('reservation_rendue')(h) && (stock(h)?.essais ?? 0) > 0);
    expect(stock(bloquee)).toEqual({ message: 'stock_rendu', etat: 'pending', essais: 1, raison: 'payment_failed' });

    stockMuet = false;
    // The next try is a minute after the first.
    await E.plusTard(2 * MINUTE);
    const passee = await E.histoire(o, passes('stock_rendu'));
    expect(stock(passee)).toEqual({ message: 'stock_rendu', etat: 'delivered', essais: 2, livreLe: expect.stringMatching(/Z$/), raison: 'payment_failed' });
  }, 120_000);
});

describe('the door: the founder’s key alone, and nothing of hers behind it', () => {
  it('no key, a wrong key, the provider’s, Boutik+’s, Séra’s, a seller’s session: one answer for all, and it tells nothing', async () => {
    const b = await W.boutique('0201');
    const o = await W.commander('0202');
    const chemin = `/checkout/dispatch/${encodeURIComponent(o.orderId)}/histoire`;
    const refus: string[] = [];
    for (const headers of [
      {}, { Authorization: 'Bearer pas-la-cle' }, { Authorization: `Bearer ${WEBHOOK_SECRET}` }, { 'X-Payment-Webhook-Key': WEBHOOK_SECRET },
      { Authorization: `Bearer ${BOUTIK_SECRET}` }, { Authorization: `Bearer ${SERA_SECRET}` }, { Authorization: `Bearer ${b.session}` },
      { Authorization: `Bearer ${o.buyerRef}` },
    ] as Record<string, string>[]) {
      const r = await W.appel(chemin, { headers });
      expect(r.status, JSON.stringify(Object.keys(headers))).toBe(401);
      refus.push(r.text);
    }
    // An order that does not exist is refused the same way without the key: the door says nothing about what exists.
    refus.push((await W.appel('/checkout/dispatch/ord-inconnue/histoire')).text);
    for (const methode of ['POST', 'PUT', 'DELETE']) {
      const r = await W.appel(chemin, { method: methode, headers: cleC });
      expect(r.status, methode).toBe(401);
      refus.push(r.text);
    }
    expect(new Set(refus).size, refus.join(' | ')).toBe(1);
  }, 120_000);

  it('with the key: an order nobody made is not found, by whatever name, and the console’s page may ask', async () => {
    for (const id of ['ord-inconnue', '%E0', 'grp-0000', `ord-${'x'.repeat(400)}`]) {
      const r = await W.appel(`/checkout/dispatch/${id}/histoire`, { headers: cleC });
      expect(r.status, id).toBe(404);
      expect(r.json, id).toEqual({ ok: false, reason: 'not_found' });
    }
    const avant = await W.monde().dispatchFetch('http://c/checkout/dispatch/ord-inconnue/histoire', { method: 'OPTIONS' });
    expect(avant.status).toBe(204);
    expect(avant.headers.get('Access-Control-Allow-Origin')).toBe((await W.monde().dispatchFetch('http://c/checkout/dispatch', { method: 'OPTIONS' })).headers.get('Access-Control-Allow-Origin'));
  }, 60_000);

  it('reading a story changes nothing: read twice, it is the same, and so is the order’s own record', async () => {
    const o = await W.commander('0203');
    await W.confirmer(o.orderId, o.paye);
    await W.histoire(o, passes('boutik_commande', 'sera_commande', 'revendeuse_vente'));
    const ns = await W.monde().getDurableObjectNamespace('ORDER');
    const registre = async () => (await ns.get(ns.idFromName(o.orderId)).fetch('https://do/entry/audit')).text();
    const avant = await registre();
    const une = (await W.lireHistoire(o.orderId)).text;
    expect((await W.lireHistoire(o.orderId)).text).toBe(une);
    expect(await registre()).toBe(avant);
  }, 120_000);

  it('every word a story served here says is one the closed list names', () => {
    for (const { texte } of servies) expect(texte).not.toContain('"autre"');
  });

  it('NOTHING OF HERS: no story served here holds her phone, area, landmark, map point, token, code, or a key or reference of the provider', () => {
    expect(servies.length, 'the walks above were read').toBeGreaterThan(10);
    expect(servies.some((s) => s.secrets.some((x) => /^\d{6}$/.test(x))), 'at least one order had her code out').toBe(true);
    for (const { texte, secrets } of servies) {
      for (const detail of SES_DETAILS) expect(texte).not.toContain(detail);
      for (const secret of secrets) {
        // Whole words: a six-digit code is looked for as a code, never inside another number.
        expect(texte, 'a secret of the order is in its story').not.toMatch(new RegExp(`(?<![0-9A-Za-z])${secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![0-9A-Za-z])`));
      }
      expect(texte).not.toMatch(/collect-|refund-|noteVocale|buyerRef|telephone|"phone"|holderRef/);
    }
  });
});
