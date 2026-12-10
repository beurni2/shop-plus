import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { deserialize } from 'node:v8';
import { build, type BuildOptions, type Format, type Platform, type Plugin } from 'esbuild';
import { Miniflare } from 'miniflare';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, seance, boutiqueDe } from './seance';
import { offerDouble, safeJson, sleep, type Audit, type PorteBoutik } from './regle-helpers';

/**
 * ═══ PAYER-TIENT-1 (founder card 2026-12-02: « Hold it when payment starts »),
 * on the REAL combined Worker ═══
 *
 * THE RULE KEPT: the supplier's unit is asked of Boutik+ when HER PAYMENT
 * starts — in the single order's create and in the panier's one payment, after
 * the order exists and before any franc is asked for, under the order's own
 * reservation id and order id. A reserve asks Boutik+ for nothing. A refused
 * unit ends the attempt by name (`out_of_stock`, nothing charged, the slot
 * and the unit both given back); Boutik+'s silence never blocks the sale.
 *
 * AND THE ORDER IS BORN WHOLE: everything the create writes before the charge
 * is ONE save, its stuck watch armed in the same turn. Proven by STOPPING the
 * real create after every statement that awaits, one at a time, in a bundle
 * built by the deployed command with ONE line added (certified below), then
 * restarting the real bundle on the same storage: every order is absent or
 * whole — never between.
 *
 * THE DOUBLE is regle-helpers' Boutik+ hold door, contract-certified to the
 * real door; this file adds only the supply reads of its own products and a
 * way to hold the door's answer open. Every outcome is asked of the LEDGER.
 */

const SERVICE = resolve(import.meta.dirname, '..');
const SCRIPT = 'dist/worker/worker.mjs';
const INTAKE = 'test-intake-secret-pt01';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-pt01';
const T0 = '2026-12-02T08:00:00.000Z';
const JSON_H = { 'Content-Type': 'application/json' } as const;
const CONTACT = { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'Face à la pharmacie du marché' };

const article = (pv: string, productName: string, basePrice: number) => ({
  productVersionId: pv,
  offerVersion: `ov-${pv.slice(3)}`,
  basePrice,
  resellerCommission: 1_000,
  available: 9,
  productName,
  assetRefs: [] as string[],
  category: 'fashion_bags_fabrics',
  sellerTier: 'verified',
});
/** One product per case, so no case reads another's holds. */
const SUPPLY_PT = [
  article('pv-pt-r1', 'Bazin riche', 10_000),
  article('pv-pt-r2', 'Pagne tissé main', 8_000),
  article('pv-pt-p1', 'Robe bogolan', 10_000),
  article('pv-pt-p2', 'Sac en cuir', 17_000),
  article('pv-pt-g1', 'Bazin brodé', 10_000),
  article('pv-pt-g2', 'Bazin teint', 10_000),
  article('pv-pt-s1', 'Robe pagne', 10_000),
  article('pv-pt-s2', 'Sac tressé', 12_000),
  article('pv-pt-a1', 'Pagne wax', 9_000),
  article('pv-pt-a2', 'Chapeau de paille', 6_000),
  article('pv-pt-a3', 'Boubou brodé', 15_000),
  article('pv-pt-a4', 'Sandales en cuir', 7_000),
];

function porteDe(stock: [string, number][]): PorteBoutik {
  return { supplier: false, refusals: 0, stock: new Map(stock), holds: new Map(), holdCalls: [], intakeSecret: INTAKE };
}

/** When set, the hold door DECIDES on arrival (the call is recorded) and ANSWERS only once this resolves. */
interface Barriere {
  attendre: (() => Promise<void>) | null;
}

function offre(porte: PorteBoutik, barriere: Barriere = { attendre: null }) {
  const certifiee = offerDouble(porte);
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    const single = /^\/supply-projection\/([^/]+)$/.exec(path);
    if (single) {
      const value = SUPPLY_PT.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
      if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
      return Response.json({ version: 1, asOf: new Date().toISOString(), value });
    }
    if (request.method === 'POST' && path === '/fulfillment/stock-hold' && barriere.attendre !== null) {
      const attendre = barriere.attendre;
      const reponse = await certifiee(request);
      await attendre();
      return reponse;
    }
    return certifiee(request);
  };
}

function ouvrir(args: {
  persist: string;
  offer: (request: Request) => Promise<Response>;
  scriptPath?: string;
  bindings?: Record<string, string>;
  logs?: string[];
}): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: args.scriptPath ?? SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
      DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
      PAYMENT_GROUP: 'PaymentGroupDO', DLQ: 'DeadLetterDO',
    },
    durableObjectsPersist: args.persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      FULFILLMENT_WRITE_SECRET: INTAKE,
      ...args.bindings,
    },
    serviceBindings: { OFFER: args.offer },
    ...(args.logs !== undefined
      ? { structuredWorkerdLogs: true, handleStructuredLogs: ({ message }: { message: string }) => void args.logs!.push(message) }
      : {}),
  });
}

interface AuditPT extends Audit {
  exists?: boolean;
  chain?: Record<string, string>;
  attempts?: { attemptId: string; providerKey: string; outcome: string; collectRef?: string }[];
  escrow?: unknown;
}

/** The doors, bound to one Worker — every helper an HTTP request to it, or the order's internal audit read. */
function doors(mf: Miniflare) {
  async function call(path: string, init?: RequestInit) {
    const res = await mf.dispatchFetch(`http://c${path}`, init as never);
    const text = await res.text();
    return { status: res.status, text, json: safeJson(text) };
  }
  const post = (path: string, body: unknown, headers: Record<string, string> = JSON_H) =>
    call(path, { method: 'POST', headers, body: JSON.stringify(body) });

  async function orderDo(orderId: string, path: string): Promise<Record<string, unknown>> {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    return (await (await ns.get(ns.idFromName(orderId)).fetch(`https://do${path}`)).json()) as Record<string, unknown>;
  }
  const audit = async (orderId: string) => (await orderDo(orderId, '/entry/audit')) as AuditPT;
  async function jusqua(orderId: string, pick: (a: AuditPT) => boolean, deadlineMs = 15_000): Promise<AuditPT> {
    const start = Date.now();
    let last = await audit(orderId);
    while (!pick(last) && Date.now() - start < deadlineMs) {
      await sleep(150);
      last = await audit(orderId);
    }
    return last;
  }

  let rk = 0;
  async function boutique(n: string, pvs: string[]) {
    const S = await seance(mf, `pt${n}`);
    const B = boutiqueDe(S, 'TIENT');
    const created = await post('/storefronts', {
      commandId: `cmd-create-pt-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
      name: 'Boutique de Awa', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-pt-${n}`, at: T0,
    }, S.bearer);
    if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
    await post(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
    for (const pv of pvs) {
      const pub = await post('/listings', {
        commandId: `cmd-listing-pt-${n}-${pv}`, listingId: `lst-${B.id}-${pv}`, storefrontId: B.id,
        resellerId: S.accountId, productVersionId: pv, offerVersion: `ov-${pv.slice(3)}`,
        markup: 1_500, correlationId: `corr-pt-${n}`, at: T0,
      }, S.bearer);
      if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.status} ${pub.text}`);
    }
    return { slug: B.slug, resellerId: S.accountId };
  }
  async function devis(shop: { slug: string; resellerId: string }, pid: string) {
    rk += 1;
    const q = await post('/checkout/quote', {
      slug: shop.slug, pid, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: shop.resellerId, requestKey: `rk-pt-${Date.now()}-${rk}-${'x'.repeat(8)}`,
    });
    if (typeof q.json['quoteId'] !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
    return q.json as { quoteId: string; amountPaidAtCheckout: number };
  }
  const reserver = (quoteId: string, holderRef: string, commandId: string) =>
    post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId, holderRef });
  const commander = (quoteId: string, holderRef: string, commandId: string, contact?: typeof CONTACT) =>
    post('/checkout/order', { quoteId, holderRef, commandId, ...(contact !== undefined ? { contact } : {}) });
  const payerPanier = (quoteIds: string[], holderRef: string, commandId: string) =>
    post('/checkout/group', { quoteIds, holderRef, commandId, contact: CONTACT });
  const webhook = (body: string) =>
    call('/checkout/webhook/payment', { method: 'POST', headers: { ...JSON_H, 'X-Payment-Webhook-Key': WEBHOOK_SECRET }, body });
  /** A genuine checkout-leg confirmation, from the leg key the order actually holds. */
  const confirmation = (orderId: string, legKey: string, amount: number) =>
    JSON.stringify({
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: {
        command_id: `whk-${orderId}-${legKey}`, correlation_id: `corr-${orderId}`,
        aggregateVersion: 1, actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1',
      },
      payload: {
        provider: 'sandbox-provider', payment_attempt_id: legKey, collectRef: `collect-${orderId}`,
        amount, fee: 0, status: 'held', order_id: orderId, redelivery: false,
      },
    });
  return { call, post, audit, jusqua, orderDo, boutique, devis, reserver, commander, payerPanier, webhook, confirmation };
}

const holdsFor = (porte: PorteBoutik, pv: string) => [...(porte.holds ?? new Map()).keys()].filter((k) => k.startsWith(`${pv}|`));
const knocks = (porte: PorteBoutik) => (porte.holdCalls ?? []).filter((c) => c.road === 'hold');

const fichiers = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? fichiers(join(d, f)) : [join(d, f)]));
/**
 * THE ORDER'S OWN BOOK: the inputs its object has logged, read straight from
 * its store while the Worker runs (read-only, the plafond-sessions precedent)
 * — the object whose stored origin names this order.
 */
function journalDe(persist: string, orderId: string): { kind: string; command_id: string; reason?: string }[] {
  const trouves: { kind: string; command_id: string; reason?: string }[][] = [];
  for (const f of fichiers(persist).filter((x) => x.endsWith('.sqlite') && !x.includes('metadata'))) {
    const db = new DatabaseSync(f, { readOnly: true });
    try {
      if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_cf_KV'").all().length === 0) continue;
      const lignes = db.prepare('SELECT key, value FROM _cf_KV').all() as { key: Uint8Array; value: Uint8Array }[];
      const valeur = (cle: string) => lignes.find((l) => Buffer.from(l.key).toString('latin1') === cle)?.value;
      const origine = valeur('order-origin');
      if (origine === undefined || (deserialize(Buffer.from(origine)) as { orderId?: string }).orderId !== orderId) continue;
      const log = valeur('order-input-log');
      trouves.push(log === undefined ? [] : (deserialize(Buffer.from(log)) as { kind: string; command_id: string; reason?: string }[]));
    } finally {
      db.close();
    }
  }
  if (trouves.length !== 1) throw new Error(`expected one store for ${orderId}, found ${trouves.length}`);
  return trouves[0]!;
}

/* ═══════════════════════ the hold, asked when she pays ═══════════════════════ */

const porte = porteDe([
  ['pv-pt-r1', 3], ['pv-pt-r2', 1], ['pv-pt-p1', 1], ['pv-pt-p2', 1],
]);
const persistMain = mkdtempSync(join(tmpdir(), 'payer-tient-'));
const mf = ouvrir({ persist: persistMain, offer: offre(porte) });
const d = doors(mf);

afterAll(async () => {
  await mf.dispose();
  rmSync(persistMain, { recursive: true, force: true });
});

/**
 * The same Worker, its certified sandbox provider given a call time (the knob
 * the appel-lent suite uses: every answer comes after APPEL ms on a real
 * timer). Nothing here keeps a record of being asked, so whether it was asked
 * is read off the clock: an answer sooner than APPEL never waited on it.
 */
const APPEL = 3_000;
const porteAppel = porteDe([['pv-pt-r2', 0]]);
const persistAppel = mkdtempSync(join(tmpdir(), 'payer-tient-appel-'));
const mfAppel = ouvrir({
  persist: persistAppel,
  offer: offre(porteAppel),
  bindings: { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ callTimeMs: APPEL }) },
});
const da = doors(mfAppel);
afterAll(async () => {
  await mfAppel.dispose();
  rmSync(persistAppel, { recursive: true, force: true });
});

describe('PAYER-TIENT-1 — the unit is asked of Boutik+ when her payment starts, never at a reserve', () => {
  it('reserves nobody pays for take nothing from the producer: three anonymous reserves on three units leave all three, and a fourth buyer holds hers, pays and is confirmed', async () => {
    const shop = await d.boutique('0001', ['pv-pt-r1']);
    const avant = knocks(porte).length;
    for (let i = 1; i <= 3; i += 1) {
      const q = await d.devis(shop, 'pv-pt-r1');
      const r = await d.reserver(q.quoteId, `holder-anon-${i}`, `cmd-rsv-anon-${i}`);
      expect(r.status, r.text).toBe(200);
      expect(r.json['status']).toBe('reserved');
    }
    expect(knocks(porte).length - avant, 'a reserve knocks nothing on the producer').toBe(0);
    expect(holdsFor(porte, 'pv-pt-r1'), 'all three units are still the producer’s').toEqual([]);

    // The fourth buyer: her reserve, her order — and the unit is asked at her order.
    const q = await d.devis(shop, 'pv-pt-r1');
    const r = await d.reserver(q.quoteId, 'holder-elle', 'cmd-rsv-elle');
    expect(r.status, r.text).toBe(200);
    const c = await d.commander(q.quoteId, 'holder-elle', 'cmd-order-elle', CONTACT);
    expect(c.status, c.text).toBe(200);
    expect(c.json['state']).toBe('payment_pending');
    const orderId = `ord-${q.quoteId}`;
    const sien = knocks(porte).slice(avant);
    expect(sien, 'one knock, at her order').toHaveLength(1);
    expect(sien[0]!.auth).toBe(`Bearer ${INTAKE}`);
    expect(sien[0]!.body).toEqual({ productVersionId: 'pv-pt-r1', reservationId: r.json['reservationId'], orderId });
    const a = await d.audit(orderId);
    expect(a.attempts?.map((x) => x.outcome)).toEqual(['accepted']);
    const w = await d.webhook(d.confirmation(orderId, a.legKeys!['checkout']!, q.amountPaidAtCheckout));
    expect(w.status, w.text).toBe(200);
    expect((await d.jusqua(orderId, (x) => x.state === 'confirmed')).state).toBe('confirmed');
  });

  it('the producer has no unit when she pays: her order is refused out_of_stock, nothing is charged, the slot and the unit are given back — and once the unit is back her retry holds and pays', async () => {
    const shop = await d.boutique('0002', ['pv-pt-r2']);
    const q = await d.devis(shop, 'pv-pt-r2');
    const orderId = `ord-${q.quoteId}`;
    const r = await d.reserver(q.quoteId, 'holder-0002', 'cmd-rsv-0002');
    expect(r.status, r.text).toBe(200);
    porte.stock!.set('pv-pt-r2', 0);
    try {
      const c = await d.commander(q.quoteId, 'holder-0002', 'cmd-order-0002', CONTACT);
      expect(c.status, `the order must not charge a unit the producer has not got: ${c.text}`).toBe(422);
      expect(c.json).toEqual({ error: 'out_of_stock' });
      const a = await d.audit(orderId);
      expect(a.state, 'the attempt ended by name').toBe('payment_failed');
      expect(a.attempts, 'one attempt, never sent to the provider').toHaveLength(1);
      expect(a.attempts![0]!.outcome).toBe('pending');
      expect(a.attempts![0]!.collectRef).toBeUndefined();
      expect(a.escrow, 'nothing collected').toBeNull();
      expect([...porte.holds!.values()].includes(orderId), 'nothing held for her order').toBe(false);
      const libere = await d.jusqua(orderId, (x) => x.release?.status === 'delivered' && x.holdRelease?.status === 'delivered');
      expect(libere.release).toMatchObject({ status: 'delivered', reservationId: r.json['reservationId'] });
      expect(libere.holdRelease).toMatchObject({ status: 'delivered', productVersionId: 'pv-pt-r2', reservationId: r.json['reservationId'] });
    } finally {
      porte.stock!.set('pv-pt-r2', 1);
    }
    // THE SLOT IS FREE: a fresh reserve on the same quote answers 200, and her retry holds the unit and is charged once.
    const again = await d.reserver(q.quoteId, 'holder-0002', 'cmd-rsv-0002-b');
    expect(again.status, again.text).toBe(200);
    const retry = await d.commander(q.quoteId, 'holder-0002', 'cmd-order-0002-b', CONTACT);
    expect(retry.status, retry.text).toBe(200);
    expect(retry.json['state']).toBe('payment_pending');
    expect(porte.holds!.get(`pv-pt-r2|${again.json['reservationId']}`)).toBe(orderId);
    const b = await d.audit(orderId);
    expect(b.attempts?.map((x) => x.outcome)).toEqual(['pending', 'accepted']);
  });

  it('the producer has no unit and the provider takes its time: her refusal comes back sooner than the provider answers anything — it was never asked; an order that does pay waits on it', async () => {
    const shop = await da.boutique('0004', ['pv-pt-r2']);
    const q = await da.devis(shop, 'pv-pt-r2');
    expect((await da.reserver(q.quoteId, 'holder-0004', 'cmd-rsv-0004')).status).toBe(200);
    const t0 = Date.now();
    const c = await da.commander(q.quoteId, 'holder-0004', 'cmd-order-0004', CONTACT);
    const refus = Date.now() - t0;
    expect(c.status, c.text).toBe(422);
    expect(c.json).toEqual({ error: 'out_of_stock' });
    expect(refus, `every provider answer takes ${APPEL} ms here; her refusal took ${refus} ms`).toBeLessThan(APPEL);

    // The knob is live: with the unit there, her order is charged, and that waits on the provider.
    porteAppel.stock!.set('pv-pt-r2', 1);
    const q2 = await da.devis(shop, 'pv-pt-r2');
    expect((await da.reserver(q2.quoteId, 'holder-0004', 'cmd-rsv-0004-b')).status).toBe(200);
    const t1 = Date.now();
    const paye = await da.commander(q2.quoteId, 'holder-0004', 'cmd-order-0004-b', CONTACT);
    const charge = Date.now() - t1;
    expect(paye.status, paye.text).toBe(200);
    expect(paye.json['state']).toBe('payment_pending');
    expect(charge, `a charge waits on the provider's ${APPEL} ms`).toBeGreaterThanOrEqual(APPEL);
  });

  it('a panier with an article that has no unit, and the provider takes its time: her refusal comes back sooner than the provider answers anything — it was never asked; a panier whose articles are all held is charged and waits on it', async () => {
    const shop = await da.boutique('0005', ['pv-pt-a1', 'pv-pt-a2', 'pv-pt-a3', 'pv-pt-a4']);
    porteAppel.stock!.set('pv-pt-a1', 1);
    porteAppel.stock!.set('pv-pt-a2', 0);
    const q1 = await da.devis(shop, 'pv-pt-a1');
    const q2 = await da.devis(shop, 'pv-pt-a2');
    for (const q of [q1, q2]) expect((await da.reserver(q.quoteId, 'holder-0005', `cmd-rsv-${q.quoteId}`)).status).toBe(200);
    const t0 = Date.now();
    const g = await da.payerPanier([q1.quoteId, q2.quoteId], 'holder-0005', 'cmd-grp-0005');
    const refus = Date.now() - t0;
    expect(g.status, g.text).toBe(422);
    expect(g.json, 'the article with no unit is named').toEqual({ error: 'out_of_stock', quoteId: q2.quoteId });
    expect(refus, `every provider answer takes ${APPEL} ms here; her refusal took ${refus} ms`).toBeLessThan(APPEL);

    // The knob is live on this Worker: a panier whose articles are all held is charged, and that waits on the provider.
    porteAppel.stock!.set('pv-pt-a3', 1);
    porteAppel.stock!.set('pv-pt-a4', 1);
    const q3 = await da.devis(shop, 'pv-pt-a3');
    const q4 = await da.devis(shop, 'pv-pt-a4');
    for (const q of [q3, q4]) expect((await da.reserver(q.quoteId, 'holder-0005', `cmd-rsv-${q.quoteId}`)).status).toBe(200);
    const t1 = Date.now();
    const paye = await da.payerPanier([q3.quoteId, q4.quoteId], 'holder-0005', 'cmd-grp-0005-b');
    const charge = Date.now() - t1;
    expect(paye.status, paye.text).toBe(200);
    expect(paye.json['state']).toBe('payment_pending');
    expect(charge, `a charge waits on the provider's ${APPEL} ms`).toBeGreaterThanOrEqual(APPEL);
  });

  it('a panier whose second article has no unit is refused out_of_stock NAMING that article: nothing charged, both orders ended, the first article’s unit given back', async () => {
    const shop = await d.boutique('0003', ['pv-pt-p1', 'pv-pt-p2']);
    const q1 = await d.devis(shop, 'pv-pt-p1');
    const q2 = await d.devis(shop, 'pv-pt-p2');
    // The group asks the orders in the order of their ids: the second one is the one with nothing left.
    const [premier, second] = [{ q: q1, pv: 'pv-pt-p1' }, { q: q2, pv: 'pv-pt-p2' }].sort((a, b) =>
      `ord-${a.q.quoteId}` < `ord-${b.q.quoteId}` ? -1 : 1,
    );
    const holder = 'holder-0003';
    for (const x of [premier!, second!]) expect((await d.reserver(x.q.quoteId, holder, `cmd-rsv-${x.q.quoteId}`)).status).toBe(200);
    porte.stock!.set(second!.pv, 0);
    try {
      const g = await d.payerPanier([q1.quoteId, q2.quoteId], holder, 'cmd-grp-0003');
      expect(g.status, `the panier must not be charged for a unit the producer has not got: ${g.text}`).toBe(422);
      expect(g.json).toEqual({ error: 'out_of_stock', quoteId: second!.q.quoteId });
      for (const x of [premier!, second!]) {
        const a = await d.jusqua(`ord-${x.q.quoteId}`, (y) => y.state === 'payment_failed');
        expect(a.state, `${x.pv}: ended`).toBe('payment_failed');
        expect(a.attempts?.map((y) => [y.outcome, y.collectRef]), `${x.pv}: never collected`).toEqual([['pending', undefined]]);
        expect(a.escrow).toBeNull();
        // ITS BOOK NAMES WHY: the attempt ended on the producer's refusal (on the wire, still `charge_rejected`).
        const fins = journalDe(persistMain, `ord-${x.q.quoteId}`).filter((i) => i.kind === 'fail');
        expect(fins.map((i) => [/^ord-grp-fail-out_of_stock-/.test(i.command_id), i.reason]), `${x.pv}: ${JSON.stringify(fins)}`).toEqual([[true, 'charge_rejected']]);
      }
      const p = await d.jusqua(`ord-${premier!.q.quoteId}`, (y) => y.holdRelease?.status === 'delivered');
      expect(p.holdRelease).toMatchObject({ status: 'delivered', productVersionId: premier!.pv });
      expect(holdsFor(porte, premier!.pv), 'the first article’s unit is back').toEqual([]);
      expect(holdsFor(porte, second!.pv)).toEqual([]);
    } finally {
      porte.stock!.set(second!.pv, 1);
    }
  });

  it('a panier that pays: her answer carries the payment and, per article, only its order id and read token', async () => {
    const shop = await d.boutique('0004', ['pv-pt-p1', 'pv-pt-p2']);
    porte.stock!.set('pv-pt-p1', 5);
    porte.stock!.set('pv-pt-p2', 5);
    const q1 = await d.devis(shop, 'pv-pt-p1');
    const q2 = await d.devis(shop, 'pv-pt-p2');
    for (const q of [q1, q2]) expect((await d.reserver(q.quoteId, 'holder-0004', `cmd-rsv-${q.quoteId}`)).status).toBe(200);
    const g = await d.payerPanier([q1.quoteId, q2.quoteId], 'holder-0004', 'cmd-grp-0004');
    expect(g.status, g.text).toBe(200);
    expect(g.json['state']).toBe('payment_pending');
    expect(Object.keys(g.json).sort()).toEqual(
      ['amountDueAtDelivery', 'amountPaidAtCheckout', 'articles', 'commandes', 'deliveryTotal', 'groupId', 'paymentMode', 'state'].sort(),
    );
    for (const v of g.json['articles'] as Record<string, unknown>[]) {
      expect(Object.keys(v).sort()).toEqual(['amountDueAtDelivery', 'amountPaidAtCheckout', 'doorLeg', 'orderId', 'state']);
    }
    const commandes = g.json['commandes'] as Record<string, unknown>[];
    expect(commandes).toHaveLength(2);
    for (const c of commandes) expect(Object.keys(c).sort()).toEqual(['buyerRef', 'orderId']);
    expect(g.text, 'no hold id reaches her').not.toMatch(/reservationId|productVersionId|res-/);
  });
});

/* ═════════ the late confirmation, landing while the unit is being asked ═════════ */

const porteLente = porteDe([['pv-pt-g1', 5], ['pv-pt-g2', 5]]);
const barriere: Barriere = { attendre: null };
const persistLent = mkdtempSync(join(tmpdir(), 'payer-tient-lent-'));
const mfLent = ouvrir({
  persist: persistLent,
  offer: offre(porteLente, barriere),
  bindings: { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNInitiates: 1 }) },
});
const dl = doors(mfLent);
afterAll(async () => {
  await mfLent.dispose();
  rmSync(persistLent, { recursive: true, force: true });
});

/** Her first charge timed out (attempt A); its unit and slot are back; she reserved again (B) and taps « Payer ». */
async function secondeTentative(n: string, pv: string) {
  const shop = await dl.boutique(n, [pv]);
  const q = await dl.devis(shop, pv);
  const orderId = `ord-${q.quoteId}`;
  const holder = `holder-${n}`;
  expect((await dl.reserver(q.quoteId, holder, `cmd-rsv-${n}-a`)).status).toBe(200);
  const first = await dl.commander(q.quoteId, holder, `cmd-order-${n}-a`, CONTACT);
  expect(first.status, first.text).toBe(200);
  expect(first.json['state'], 'the first charge timed out here').toBe('payment_failed');
  const a = await dl.jusqua(orderId, (x) => x.release?.status === 'delivered' && x.holdRelease?.status === 'delivered');
  expect(a.attempts?.map((x) => x.outcome)).toEqual(['timeout']);
  const again = await dl.reserver(q.quoteId, holder, `cmd-rsv-${n}-b`);
  expect(again.status, again.text).toBe(200);
  return { shop, orderId, holder, quoteId: q.quoteId, amount: q.amountPaidAtCheckout, legKey: a.legKeys!['checkout']!, reservationB: String(again.json['reservationId']) };
}

/**
 * The hold's answer is held open; the provider's confirmation of attempt A's
 * charge lands through the real webhook road meanwhile; then the answer goes.
 */
async function pendantLaDemande(o: Awaited<ReturnType<typeof secondeTentative>>, n: string) {
  let ouvrir: () => void = () => {};
  const ouverte = new Promise<void>((r) => { ouvrir = r; });
  let arrivee = false;
  barriere.attendre = async () => {
    arrivee = true;
    await ouverte;
  };
  const avant = knocks(porteLente).length;
  const create = dl.commander(o.quoteId, o.holder, `cmd-order-${n}-b`, CONTACT);
  try {
    const t0 = Date.now();
    while (!arrivee && Date.now() - t0 < 5_000) await sleep(20);
    expect(arrivee, 'the order asked the producer for the unit when she paid').toBe(true);
    expect(knocks(porteLente).slice(avant).map((k) => k.body['reservationId'])).toEqual([o.reservationB]);
    const w = await dl.webhook(dl.confirmation(o.orderId, o.legKey, o.amount));
    expect(w.status, w.text).toBe(200);
    const conf = await dl.jusqua(o.orderId, (x) => x.state === 'confirmed', 1_200);
    expect(conf.state, 'the confirmation landed while the unit was being asked').toBe('confirmed');
  } finally {
    barriere.attendre = null;
    ouvrir();
  }
  return create;
}

describe('PAYER-TIENT-1 — a confirmation that lands while the unit is asked: no second charge, no sold unit freed, no false « nothing was paid »', () => {
  it('the unit is granted: her order answers as it stands (confirmed), the provider is never asked again, and the unit is NOT given back — her confirmed sale takes it at Boutik+, once, and the next buyer finds none', async () => {
    porteLente.stock!.set('pv-pt-g1', 1);
    try {
      const o = await secondeTentative('0101', 'pv-pt-g1');
      const c = await pendantLaDemande(o, '0101');
      expect(c.status, c.text).toBe(200);
      expect(c.json['state']).toBe('confirmed');
      const a = await dl.audit(o.orderId);
      expect(a.attempts, 'attempt B was never sent to the provider').toHaveLength(2);
      expect(a.attempts![1]!.outcome).toBe('pending');
      expect(a.attempts![1]!.collectRef).toBeUndefined();
      // THE UNIT IS NOT GIVEN BACK: no release names the hold her sold unit sits under.
      expect(a.holdRelease?.reservationId, 'the release row is still the first attempt\'s').not.toBe(o.reservationB);

      // Her confirmed sale reaches Boutik+, which takes the held unit by her order id.
      const t0 = Date.now();
      let wire = (await dl.orderDo(o.orderId, '/entry/outbox'))['outbox'] as { status?: string } | undefined;
      while (wire?.status !== 'delivered' && Date.now() - t0 < 15_000) {
        await sleep(150);
        wire = (await dl.orderDo(o.orderId, '/entry/outbox'))['outbox'] as { status?: string } | undefined;
      }
      expect(wire?.status, 'her confirmed sale reached Boutik+').toBe('delivered');
      expect(porteLente.vendus?.has(o.orderId), 'Boutik+ registered her sale').toBe(true);
      expect(porteLente.stock!.get('pv-pt-g1'), 'the one unit left the stock, once').toBe(0);
      expect(holdsFor(porteLente, 'pv-pt-g1'), 'her hold became the sale').toEqual([]);
      expect(
        (porteLente.holdCalls ?? []).filter((k) => k.road === 'release' && k.body['reservationId'] === o.reservationB),
        'nothing ever released the hold her sold unit sat under',
      ).toEqual([]);
      expect((await dl.audit(o.orderId)).holdRelease?.reservationId).not.toBe(o.reservationB);

      // The next buyer of that product finds no unit: refused by name, nothing charged.
      const q = await dl.devis(o.shop, 'pv-pt-g1');
      const r = await dl.reserver(q.quoteId, 'holder-0101-autre', 'cmd-rsv-0101-autre');
      expect(r.status, r.text).toBe(200);
      const autre = await dl.commander(q.quoteId, 'holder-0101-autre', 'cmd-order-0101-autre', CONTACT);
      expect(autre.status, autre.text).toBe(422);
      expect(autre.json).toEqual({ error: 'out_of_stock' });
      expect(knocks(porteLente).filter((k) => k.body['reservationId'] === r.json['reservationId']), 'her hold was asked and refused').toHaveLength(1);
    } finally {
      porteLente.stock!.set('pv-pt-g1', 5);
    }
  });

  it('the unit is refused: her order still answers as it stands (confirmed) — never out_of_stock over money the provider took', async () => {
    const o = await secondeTentative('0102', 'pv-pt-g2');
    porteLente.stock!.set('pv-pt-g2', 0);
    try {
      const c = await pendantLaDemande(o, '0102');
      expect(c.status, c.text).toBe(200);
      expect(c.json['state']).toBe('confirmed');
    } finally {
      porteLente.stock!.set('pv-pt-g2', 5);
    }
    const a = await dl.audit(o.orderId);
    expect(a.state).toBe('confirmed');
    expect(a.attempts).toHaveLength(2);
    expect(a.attempts![1]!.outcome).toBe('pending');
    expect(holdsFor(porteLente, 'pv-pt-g2')).toEqual([]);
  });
});

/* ════════════════ the order is born whole: a stop after every await ════════════════ */

/**
 * The command that builds the deployed Worker, as package.json writes it,
 * split into words by the same shell pnpm runs it with — never a copied list
 * (the cles-paiement precedent).
 */
function commandeDuBundle(): string[] {
  const pkg = JSON.parse(readFileSync(join(SERVICE, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  const cmd = pkg.scripts['bundle:worker:combined'];
  if (cmd === undefined || !cmd.startsWith('esbuild ')) throw new Error('bundle:worker:combined is not one esbuild command');
  if (/[;&|`<>\n]|\$\(/.test(cmd)) throw new Error(`bundle:worker:combined carries more than one command: ${cmd}`);
  const mots = execFileSync('sh', ['-c', `printf '%s\\0' ${cmd}`], { cwd: SERVICE, env: process.env, encoding: 'utf8' });
  return mots.split('\0').slice(0, -1);
}

/** The esbuild options those words mean. A flag this does not know stops the build. */
function optionsDe(mots: string[], outfile: string): BuildOptions {
  const [bin, ...reste] = mots;
  if (bin !== 'esbuild') throw new Error(`not an esbuild command: ${String(bin)}`);
  const entryPoints: string[] = [];
  const alias: Record<string, string> = {};
  const define: Record<string, string> = {};
  const o: BuildOptions = { absWorkingDir: SERVICE, entryPoints, alias, define, logLevel: 'silent', write: true };
  let sortie = false;
  for (const mot of reste) {
    let m: RegExpExecArray | null;
    if (!mot.startsWith('-')) entryPoints.push(mot);
    else if (mot === '--bundle') o.bundle = true;
    else if ((m = /^--format=(.+)$/.exec(mot))) o.format = m[1] as Format;
    else if ((m = /^--platform=(.+)$/.exec(mot))) o.platform = m[1] as Platform;
    else if ((m = /^--conditions=(.+)$/.exec(mot))) o.conditions = m[1]!.split(',');
    else if ((m = /^--alias:([^=]+)=(.+)$/.exec(mot))) alias[m[1]!] = m[2]!;
    else if ((m = /^--define:([^=]+)=(.+)$/.exec(mot))) define[m[1]!] = m[2]!;
    else if (/^--outfile=/.test(mot)) {
      o.outfile = outfile;
      sortie = true;
    } else throw new Error(`the variant does not know the flag ${mot} — teach it before trusting it`);
  }
  if (!sortie || entryPoints.length !== 1) throw new Error('the command names no single entry and outfile');
  return o;
}

/** One place the request may stop: right after a statement that awaits. */
interface Arret {
  readonly fichier: string;
  readonly k: number;
  /** From the region's first statement to the end of this one — unique in the file, checked at load. */
  readonly ancre: string;
  readonly debutAncre: number;
  readonly fin: number;
  readonly tete: string;
}

function contientAwait(n: ts.Node): boolean {
  if (ts.isAwaitExpression(n)) return true;
  // A nested function's awaits are its own, not this method's.
  if (ts.isFunctionLike(n)) return false;
  return ts.forEachChild(n, contientAwait) === true;
}

/**
 * The top-level statements of `classe.methode` that contain an await, from the
 * one starting with `debut` up to (excluding) the one containing `avant`.
 */
function arretsDe(fichier: string, classe: string, methode: string, debut: string, avant: string): Arret[] {
  const src = readFileSync(join(SERVICE, fichier), 'utf8');
  const sf = ts.createSourceFile(fichier, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let corps: ts.Block | undefined;
  for (const n of sf.statements) {
    if (!ts.isClassDeclaration(n) || n.name?.text !== classe) continue;
    for (const m of n.members) if (ts.isMethodDeclaration(m) && m.name.getText(sf) === methode) corps = m.body;
  }
  if (corps === undefined) throw new Error(`${classe}.${methode} not found in ${fichier}`);
  const st = corps.statements;
  const i0 = st.findIndex((s) => s.getText(sf).startsWith(debut));
  const i1 = st.findIndex((s) => s.getText(sf).includes(avant));
  if (i0 < 0 || i1 <= i0) throw new Error(`the region ${debut} … ${avant} was not found in ${classe}.${methode}`);
  const debutAncre = st[i0]!.getStart(sf);
  return st
    .slice(i0, i1)
    .filter(contientAwait)
    .map((s, i) => ({
      fichier,
      k: i + 1,
      ancre: src.slice(debutAncre, s.getEnd()),
      debutAncre,
      fin: s.getEnd(),
      tete: s.getText(sf).split('\n')[0]!.slice(0, 90),
    }));
}

/** Adds ONE line — `throw new Error('arret-k')` — after the stop's statement, in its one file, once. */
function arret(a: Arret, touches: string[]): Plugin {
  const fin = a.fichier.split('/').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]');
  return {
    name: `arret-${a.k}`,
    setup(b) {
      b.onLoad({ filter: new RegExp(`[\\\\/]${fin}$`) }, (args) => {
        const src = readFileSync(args.path, 'utf8');
        const n = src.split(a.ancre).length - 1;
        if (n !== 1) throw new Error(`the stop's anchor matched ${n} times in ${args.path}, not exactly once`);
        if (src.indexOf(a.ancre) !== a.debutAncre) throw new Error('the anchor is not where the parse put it');
        touches.push(args.path);
        return { contents: `${src.slice(0, a.fin)}\nthrow new Error('arret-${a.k}');${src.slice(a.fin)}`, loader: 'ts' };
      });
    },
  };
}

const ARRETS_CREATE = arretsDe('worker/order-do.ts', 'OrderDO', 'create', 'const logFrais', 'this.charge(');
const ARRETS_GROUPE = arretsDe('worker/payment-group-do.ts', 'PaymentGroupDO', 'pay', 'const now = new Date().toISOString();', 'initiateCharge(');

describe('PAYER-TIENT-1 — an order is absent or whole after a stop at ANY await before its charge; a panier always reaches its charge again', () => {
  // Under the service's own build output: workerd refuses a script path that
  // climbs out of the directory it was started in. Made when the cases run.
  let dossier = '';
  let persist = '';
  let base = '';
  const porteArret = porteDe([['pv-pt-s1', 1_000], ['pv-pt-s2', 1_000]]);
  // The stuck watch's window must hold from the stopped create until her
  // second command: inside it, a whole order may not be charged again. 1.5 s
  // was shorter than that span on a loaded runner, and the watch ended the
  // attempt first, so her retry was rightly charged. 8 s holds it; the wait
  // for the watch below is longer than the window.
  const FENETRE_MS = 8_000;
  const bindings = { STUCK_SAGA_TTL_MS: String(FENETRE_MS) };
  let shop: { slug: string; resellerId: string } | undefined;
  beforeAll(() => {
    dossier = mkdtempSync(join(SERVICE, 'dist', 'payer-tient-arrets-'));
    persist = mkdtempSync(join(tmpdir(), 'payer-tient-arrets-'));
    base = join(dossier, 'base.mjs');
  });
  afterAll(() => {
    rmSync(dossier, { recursive: true, force: true });
    rmSync(persist, { recursive: true, force: true });
  });

  it('the command, followed from package.json, builds the deployed bundle byte for byte; the shop is set up on it', async () => {
    await build(optionsDe(commandeDuBundle(), base));
    expect(readFileSync(base, 'utf8') === readFileSync(join(SERVICE, SCRIPT), 'utf8'), 'the followed command must rebuild dist/worker/worker.mjs exactly').toBe(true);
    expect(ARRETS_CREATE.length, 'the create has stops to sweep').toBeGreaterThan(3);
    const reel = ouvrir({ persist, offer: offre(porteArret), bindings });
    shop = await doors(reel).boutique('0201', ['pv-pt-s1', 'pv-pt-s2']);
    await reel.dispose();
  }, 60_000);

  async function variante(a: Arret): Promise<string> {
    const out = join(dossier, `arret-${a.fichier.includes('payment-group') ? 'g' : 'c'}-${a.k}.mjs`);
    const touches: string[] = [];
    await build({ ...optionsDe(commandeDuBundle(), out), plugins: [arret(a, touches)] });
    expect(touches.map((p) => p.slice(SERVICE.length + 1)), 'the stop was added in its one file, once').toEqual([a.fichier]);
    const av = readFileSync(base, 'utf8').split('\n');
    const v = readFileSync(out, 'utf8').split('\n');
    expect(v.length, 'exactly one line added').toBe(av.length + 1);
    const i = av.findIndex((l, j) => l !== v[j]);
    expect(v[i]!.trim()).toBe(`throw new Error("arret-${a.k}");`);
    expect([...v.slice(0, i), ...v.slice(i + 1)].join('\n') === av.join('\n'), 'nothing else differs').toBe(true);
    return out;
  }

  /** Absent, or whole: payment_pending (or ended by her panier's notice), one attempt under the leg's key, her token, her contact, the watch. */
  async function absenteOuEntiere(dr: ReturnType<typeof doors>, orderId: string, groupe: boolean): Promise<'absente' | 'entiere'> {
    const a = await dr.audit(orderId);
    if (a.exists === false) return 'absente';
    expect(['payment_pending', 'payment_failed'], `${orderId} is ${a.state}: an order between born and whole`).toContain(a.state);
    if (!groupe) expect(a.state).toBe('payment_pending');
    expect(a.attempts, 'one attempt').toHaveLength(1);
    expect(a.attempts![0]!.collectRef, 'never sent to the provider').toBeUndefined();
    expect(a.legKeys?.['checkout'], 'the leg’s key is durable').toBe(a.attempts![0]!.providerKey);
    expect(a.chain?.['payment_attempt_id']).toBe(a.attempts![0]!.attemptId);
    const dispatch = await dr.orderDo(orderId, '/entry/dispatch');
    expect(dispatch['contact'], 'her contact rides the order').toMatchObject({ quartier: CONTACT.quartier, repere: CONTACT.repere });
    return 'entiere';
  }

  it.each(ARRETS_CREATE.map((a) => [a.k, a.tete, a] as const))('the create stops after await %i (%s)', async (k, _tete, a) => {
    if (shop === undefined) throw new Error('setup did not run');
    const out = await variante(a);
    const logs: string[] = [];
    const v = ouvrir({ persist, offer: offre(porteArret), scriptPath: out, bindings, logs });
    const dv = doors(v);
    const q = await dv.devis(shop, 'pv-pt-s1');
    expect((await dv.reserver(q.quoteId, `holder-c-${k}`, `cmd-rsv-c-${k}`)).status).toBe(200);
    const c = await dv.commander(q.quoteId, `holder-c-${k}`, `cmd-order-c-${k}`, CONTACT);
    const p1 = await dv.devis(shop, 'pv-pt-s1');
    const p2 = await dv.devis(shop, 'pv-pt-s2');
    for (const p of [p1, p2]) expect((await dv.reserver(p.quoteId, `holder-p-${k}`, `cmd-rsv-${p.quoteId}`)).status).toBe(200);
    const g = await dv.payerPanier([p1.quoteId, p2.quoteId], `holder-p-${k}`, `cmd-grp-${k}`);
    await v.dispose();
    expect(c.status === 200 ? '' : c.text, 'the single create reached the stop').toContain(`arret-${k}`);
    console.log(`[arret ${k}] single ${c.status} · panier ${g.status} ${g.text.slice(0, 80)}`);

    const reel = ouvrir({ persist, offer: offre(porteArret), bindings });
    const dr = doors(reel);
    try {
      // THE SINGLE ORDER
      const orderId = `ord-${q.quoteId}`;
      const etat = await absenteOuEntiere(dr, orderId, false);
      const meme = await dr.commander(q.quoteId, `holder-c-${k}`, `cmd-order-c-${k}`, CONTACT);
      expect(meme.status, meme.text).toBe(200);
      expect(meme.json['state']).toBe('payment_pending');
      const neuve = await dr.commander(q.quoteId, `holder-c-${k}`, `cmd-order-c-${k}-neuve`, CONTACT);
      expect(neuve.status, neuve.text).toBe(200);
      expect(typeof neuve.json['buyerRef'], 'her read token').toBe('string');
      const apres = await dr.audit(orderId);
      if (etat === 'absente') {
        expect(apres.attempts?.map((x) => x.outcome), 'born on her retry and charged once').toEqual(['accepted']);
      } else {
        expect(meme.json['buyerRef']).toBe(neuve.json['buyerRef']);
        expect(apres.stuck ?? null, 'her second command came inside the watch’s window').toBeNull();
        expect(apres.attempts?.map((x) => x.outcome), 'a whole order is never charged twice — it waits on its watch').toEqual(['pending']);
        const vu = await dr.jusqua(orderId, (x) => x.stuck !== null && x.stuck !== undefined, FENETRE_MS + 15_000);
        expect(vu.stuck, 'its stuck watch fires').not.toBeNull();
      }
      // THE PANIER
      for (const p of [p1, p2]) await absenteOuEntiere(dr, `ord-${p.quoteId}`, true);
      const suite = await dr.payerPanier([p1.quoteId, p2.quoteId], `holder-p-${k}`, `cmd-grp-${k}-b`);
      expect(suite.status, `her panier’s next payment: ${suite.text}`).toBe(200);
      expect(suite.json['state']).toBe('payment_pending');
    } finally {
      await reel.dispose();
    }
  }, 90_000);

  it.each(ARRETS_GROUPE.map((a) => [a.k, a.tete, a] as const))('the panier’s payment stops after await %i (%s)', async (k, _tete, a) => {
    if (shop === undefined) throw new Error('setup did not run');
    const out = await variante(a);
    const v = ouvrir({ persist, offer: offre(porteArret), scriptPath: out, bindings, logs: [] });
    const dv = doors(v);
    const p1 = await dv.devis(shop, 'pv-pt-s1');
    const p2 = await dv.devis(shop, 'pv-pt-s2');
    for (const p of [p1, p2]) expect((await dv.reserver(p.quoteId, `holder-g-${k}`, `cmd-rsv-${p.quoteId}`)).status).toBe(200);
    const g = await dv.payerPanier([p1.quoteId, p2.quoteId], `holder-g-${k}`, `cmd-grp-g-${k}`);
    await v.dispose();
    expect(g.status, 'the payment reached the stop').not.toBe(200);

    const reel = ouvrir({ persist, offer: offre(porteArret), bindings });
    const dr = doors(reel);
    try {
      for (const p of [p1, p2]) await absenteOuEntiere(dr, `ord-${p.quoteId}`, true);
      const suite = await dr.payerPanier([p1.quoteId, p2.quoteId], `holder-g-${k}`, `cmd-grp-g-${k}`);
      expect(suite.status, `her panier’s next payment: ${suite.text}`).toBe(200);
      expect(suite.json['state']).toBe('payment_pending');
    } finally {
      await reel.dispose();
    }
  }, 90_000);
});

/* ════════════ a retried publish or shop creation finishes what it started ════════════ */

describe('PAYER-TIENT-1 — a publish or a shop creation stopped after its decision is finished by her retry', () => {
  let dossier = '';
  let persist = '';
  const porteR = porteDe([['pv-pt-s1', 10]]);
  beforeAll(() => {
    dossier = mkdtempSync(join(SERVICE, 'dist', 'payer-tient-retry-'));
    persist = mkdtempSync(join(tmpdir(), 'payer-tient-retry-'));
  });
  afterAll(() => {
    rmSync(dossier, { recursive: true, force: true });
    rmSync(persist, { recursive: true, force: true });
  });

  /** One line added after `ancre` in `fichier`, certified like the sweep's. */
  async function apresDecision(fichier: string, ancre: string, nom: string): Promise<string> {
    const base = join(dossier, 'base.mjs');
    await build(optionsDe(commandeDuBundle(), base));
    expect(readFileSync(base, 'utf8') === readFileSync(join(SERVICE, SCRIPT), 'utf8')).toBe(true);
    const out = join(dossier, `${nom}.mjs`);
    const touches: string[] = [];
    const plugin: Plugin = {
      name: nom,
      setup(b) {
        b.onLoad({ filter: new RegExp(`[\\\\/]${fichier.replace('/', '[\\\\/]').replace('.', '\\.')}$`) }, (args) => {
          const src = readFileSync(args.path, 'utf8');
          const n = src.split(ancre).length - 1;
          if (n !== 1) throw new Error(`the anchor matched ${n} times in ${args.path}, not exactly once`);
          touches.push(args.path);
          return { contents: src.replace(ancre, `${ancre}\nthrow new Error('${nom}');`), loader: 'ts' };
        });
      },
    };
    await build({ ...optionsDe(commandeDuBundle(), out), plugins: [plugin] });
    expect(touches.map((p) => p.slice(SERVICE.length + 1))).toEqual([fichier]);
    const a = readFileSync(base, 'utf8').split('\n');
    const v = readFileSync(out, 'utf8').split('\n');
    expect(v.length).toBe(a.length + 1);
    const i = a.findIndex((l, j) => l !== v[j]);
    expect(v[i]!.trim()).toBe(`throw new Error("${nom}");`);
    return out;
  }

  it('a publish stopped after the listing’s decision: her retry of the same command writes the pid pointer, and a buyer’s quote is issued', async () => {
    const out = await apresDecision(
      'worker/listing-do.ts',
      'const decision = (await res.clone().json().catch(() => null)) as { status?: string } | null;',
      'arret-publication',
    );
    const v = ouvrir({ persist, offer: offre(porteR), scriptPath: out, logs: [] });
    const dv = doors(v);
    const S = await seance(v, 'ptpub');
    const B = boutiqueDe(S, 'TIENT');
    const created = await dv.post('/storefronts', {
      commandId: 'cmd-create-pub', id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
      name: 'Boutique de Awa', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-pub', at: T0,
    }, S.bearer);
    expect(created.status, created.text).toBe(200);
    await dv.post(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
    const publication = {
      commandId: 'cmd-listing-pub', listingId: `lst-${B.id}-pv-pt-s1`, storefrontId: B.id, resellerId: S.accountId,
      productVersionId: 'pv-pt-s1', offerVersion: 'ov-pt-s1', markup: 1_500, correlationId: 'corr-pub', at: T0,
    };
    const stoppe = await dv.post('/listings', publication, S.bearer);
    expect(stoppe.text, 'the publish reached the stop').toContain('arret-publication');
    await v.dispose();

    const reel = ouvrir({ persist, offer: offre(porteR) });
    const dr = doors(reel);
    try {
      const retry = await dr.post('/listings', publication, S.bearer);
      expect(retry.status, retry.text).toBe(200);
      expect(retry.json['status']).toBe('idempotent');
      const ns = await reel.getDurableObjectNamespace('LISTING');
      const ptr = await ns.get(ns.idFromName(`pid:${B.id}:pv-pt-s1`)).fetch('https://do/pid-pointer');
      expect(ptr.status, 'the pid pointer is written by her retry').toBe(200);
      expect(await ptr.json()).toEqual({ listingId: `lst-${B.id}-pv-pt-s1` });
      const q = await dr.post('/checkout/quote', {
        slug: B.slug, pid: 'pv-pt-s1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
        attributionResellerId: S.accountId, requestKey: `rk-pt-pub-${'x'.repeat(12)}`,
      });
      expect(q.status, q.text).toBe(200);
      expect(typeof q.json['quoteId']).toBe('string');
    } finally {
      await reel.dispose();
    }
  }, 90_000);

  it('a shop creation stopped after the shop’s decision: her retry of the same command writes its directory row', async () => {
    const out = await apresDecision('worker/storefront-do.ts', 'const decision = (await res.clone().json()) as CreateDecision;', 'arret-creation');
    const v = ouvrir({ persist, offer: offre(porteR), scriptPath: out, logs: [] });
    const dv = doors(v);
    const S = await seance(v, 'ptsf');
    const B = boutiqueDe(S, 'TIENTSF');
    const creation = {
      commandId: 'cmd-create-sf', id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
      name: 'Boutique de Mariam', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-sf', at: T0,
    };
    const stoppe = await dv.post('/storefronts', creation, S.bearer);
    expect(stoppe.text, 'the creation reached the stop').toContain('arret-creation');
    await v.dispose();

    const reel = ouvrir({ persist, offer: offre(porteR) });
    const dr = doors(reel);
    try {
      const retry = await dr.post('/storefronts', creation, S.bearer);
      expect(retry.status, retry.text).toBe(200);
      expect(retry.json['status']).toBe('idempotent');
      const ns = await reel.getDurableObjectNamespace('STOREFRONT');
      const rows = (await (await ns.get(ns.idFromName('index')).fetch('https://do/index')).json()) as { id: string; slug: string; name: string }[];
      expect(rows.filter((r) => r.id === B.id), 'her shop’s directory row').toEqual([{ id: B.id, slug: B.slug, name: 'Boutique de Mariam' }]);
    } finally {
      await reel.dispose();
    }
  }, 90_000);
});
