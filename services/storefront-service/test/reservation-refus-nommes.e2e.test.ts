import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { deserialize } from 'node:v8';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, seance, boutiqueDe } from './seance';
import { offerDouble, safeJson, sleep, type Audit, type PorteBoutik } from './regle-helpers';

/**
 * THE PRODUCER'S NAMED REFUSALS AT THE HOLD, on the REAL combined Worker.
 *
 * THE RULE KEPT: when Boutik+ refuses her unit by name — the product is off
 * sale (`unavailable`, with the product page's reason), its supplier is at his
 * limit of open orders (`one_open_order`), or Boutik+ does not know the
 * product (`not_found`) — her attempt ends by name exactly as « no unit left »
 * ends it: nothing is charged, her slot is given back, nothing is held. She is
 * told the product is not on sale right now (`product_unavailable`), never
 * that someone took the last one. Anything else Boutik+ answers is still
 * silence, and silence never blocks the sale.
 *
 * THE DOUBLE is regle-helpers' Boutik+ hold door, contract-certified to the
 * real door (its named refusals are Boutik+'s own bodies); this file adds the
 * supply reads of its own products. Every outcome is asked of the LEDGER.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const INTAKE = 'test-intake-secret-rn01';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-rn01';
const T0 = '2026-12-07T08:00:00.000Z';
const JSON_H = { 'Content-Type': 'application/json' } as const;
const CONTACT = { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'Face à la pharmacie du marché' };

const article = (pv: string, productName: string, basePrice: number) => ({
  productVersionId: pv, offerVersion: `ov-${pv.slice(3)}`, basePrice, resellerCommission: 1_000, available: 9,
  productName, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
});
/** One product per case, so no case reads another's holds. */
/** The product page's own reasons, each one a product off sale. */
const RAISONS = ['product_not_active', 'product_not_approved', 'offer_not_active', 'offer_not_effective', 'no_photo', 'stock_unconfirmed'] as const;
const SUPPLY_RN = [
  ...RAISONS.map((_, i) => article(`pv-rn-hv${i}`, 'Bazin riche', 10_000)),
  article('pv-rn-oc', 'Pagne tissé main', 8_000),
  article('pv-rn-nf', 'Robe bogolan', 10_000),
  article('pv-rn-g1', 'Sac en cuir', 17_000),
  article('pv-rn-g2', 'Bazin brodé', 10_000),
  article('pv-rn-zz', 'Pagne wax', 9_000),
  article('pv-rn-ci', 'Bazin carnet', 9_000),
  article('pv-rn-cj', 'Sac carnet', 9_000),
  article('pv-rn-ck', 'Pagne carnet', 9_000),
];

/** `pv-rn-nf` is on the supply read and absent from the door's stock: Boutik+ does not know it. */
const porte: PorteBoutik = {
  supplier: false, refusals: 0, holds: new Map(), holdCalls: [], intakeSecret: INTAKE,
  stock: new Map([...RAISONS.map((_, i): [string, number] => [`pv-rn-hv${i}`, 3]), ['pv-rn-oc', 3], ['pv-rn-g1', 3], ['pv-rn-g2', 3], ['pv-rn-zz', 3], ['pv-rn-ci', 3], ['pv-rn-cj', 3], ['pv-rn-ck', 3]]),
  horsVente: new Map(RAISONS.map((r, i): [string, string] => [`pv-rn-hv${i}`, r])),
  uneCommandeOuverte: new Set(['pv-rn-oc']),
};
/** The pvs whose hold answer is a 409 Boutik+ never names — silence, as today. */
const muets = new Set<string>();
/** The pvs whose hold answer is a 503 with a named body — still silence: a 5xx never refuses. */
const carnetMuet = new Set<string>(['pv-rn-ci', 'pv-rn-cj']);

function offre(p: PorteBoutik) {
  const certifiee = offerDouble(p);
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    const single = /^\/supply-projection\/([^/]+)$/.exec(path);
    if (single) {
      const value = SUPPLY_RN.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
      if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
      return Response.json({ version: 1, asOf: new Date().toISOString(), value });
    }
    if (request.method === 'POST' && path === '/fulfillment/stock-hold') {
      const body = (await request.clone().json().catch(() => ({}))) as Record<string, unknown>;
      if (muets.has(String(body['productVersionId']))) {
        (p.holdCalls ??= []).push({ road: 'hold', auth: request.headers.get('Authorization'), body });
        return Response.json({ error: 'autre_chose' }, { status: 409 });
      }
      if (carnetMuet.has(String(body['productVersionId']))) {
        (p.holdCalls ??= []).push({ road: 'hold', auth: request.headers.get('Authorization'), body });
        return Response.json({ error: 'carnet_indisponible' }, { status: 503 });
      }
    }
    return certifiee(request);
  };
}

const persist = mkdtempSync(join(tmpdir(), 'refus-nommes-'));
const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: {
    STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
    ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
    DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
    PAYMENT_GROUP: 'PaymentGroupDO', DLQ: 'DeadLetterDO',
  },
  durableObjectsPersist: persist,
  bindings: { PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET, CHECKOUT_OPS_SECRET: OPS_SECRET, FULFILLMENT_WRITE_SECRET: INTAKE },
  serviceBindings: { OFFER: offre(porte) },
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

interface AuditRN extends Audit {
  attempts?: { attemptId: string; providerKey: string; outcome: string; collectRef?: string }[];
  escrow?: unknown;
}

async function call(path: string, init?: RequestInit) {
  const res = await mf.dispatchFetch(`http://c${path}`, init as never);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
const post = (path: string, body: unknown, headers: Record<string, string> = JSON_H) =>
  call(path, { method: 'POST', headers, body: JSON.stringify(body) });
async function audit(orderId: string): Promise<AuditRN> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as AuditRN;
}
async function jusqua(orderId: string, pick: (a: AuditRN) => boolean, deadlineMs = 15_000): Promise<AuditRN> {
  const start = Date.now();
  let last = await audit(orderId);
  while (!pick(last) && Date.now() - start < deadlineMs) {
    await sleep(150);
    last = await audit(orderId);
  }
  return last;
}
async function boutique(n: string, pvs: string[]) {
  const S = await seance(mf, `rn${n}`);
  const B = boutiqueDe(S, 'REFUS');
  const created = await post('/storefronts', {
    commandId: `cmd-create-rn-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique de Awa', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-rn-${n}`, at: T0,
  }, S.bearer);
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${created.text}`);
  await post(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const pv of pvs) {
    const pub = await post('/listings', {
      commandId: `cmd-listing-rn-${n}-${pv}`, listingId: `lst-${B.id}-${pv}`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: pv, offerVersion: `ov-${pv.slice(3)}`,
      markup: 1_500, correlationId: `corr-rn-${n}`, at: T0,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.status} ${pub.text}`);
  }
  return { slug: B.slug, resellerId: S.accountId };
}
let rk = 0;
async function devis(shop: { slug: string; resellerId: string }, pid: string) {
  rk += 1;
  const q = await post('/checkout/quote', {
    slug: shop.slug, pid, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
    attributionResellerId: shop.resellerId, requestKey: `rk-rn-${Date.now()}-${rk}-${'x'.repeat(8)}`,
  });
  if (typeof q.json['quoteId'] !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
  return q.json as { quoteId: string; amountPaidAtCheckout: number };
}
const reserver = (quoteId: string, holderRef: string, commandId: string) =>
  post(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId, holderRef });
const commander = (quoteId: string, holderRef: string, commandId: string) =>
  post('/checkout/order', { quoteId, holderRef, commandId, contact: CONTACT });
const payerPanier = (quoteIds: string[], holderRef: string, commandId: string) =>
  post('/checkout/group', { quoteIds, holderRef, commandId, contact: CONTACT });

const fichiers = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? fichiers(join(d, f)) : [join(d, f)]));
/** The order's own book: the inputs its object logged, read straight from its store (read only). */
function journalDe(orderId: string): { kind: string; command_id: string; reason?: string }[] {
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
const holdsFor = (pv: string) => [...(porte.holds ?? new Map()).keys()].filter((k) => k.startsWith(`${pv}|`));
const frappes = (pv: string) => (porte.holdCalls ?? []).filter((c) => c.road === 'hold' && c.body['productVersionId'] === pv);

/** Her single order, refused at the hold by name: ended, never charged, her slot back, nothing held. */
async function refuseeParNom(n: string, pv: string): Promise<void> {
  const shop = await boutique(n, [pv]);
  const q = await devis(shop, pv);
  const orderId = `ord-${q.quoteId}`;
  const r = await reserver(q.quoteId, `holder-${n}`, `cmd-rsv-${n}`);
  expect(r.status, r.text).toBe(200);
  const c = await commander(q.quoteId, `holder-${n}`, `cmd-order-${n}`);
  expect(frappes(pv).length, 'Boutik+ was asked for her unit').toBeGreaterThan(0);
  expect(c.status, `the order must not charge a product Boutik+ refused: ${c.text}`).toBe(422);
  expect(c.json).toEqual({ error: 'product_unavailable' });
  const a = await audit(orderId);
  expect(a.state, 'the attempt ended by name').toBe('payment_failed');
  expect(a.attempts?.map((x) => [x.outcome, x.collectRef]), 'one attempt, never sent to the provider').toEqual([['pending', undefined]]);
  expect(a.escrow, 'nothing collected').toBeNull();
  const fins = journalDe(orderId).filter((i) => i.kind === 'fail');
  expect(fins.map((i) => [/^ord-fault-out_of_stock-/.test(i.command_id), i.reason]), JSON.stringify(fins)).toEqual([[true, 'charge_rejected']]);
  const libere = await jusqua(orderId, (x) => x.release?.status === 'delivered');
  expect(libere.release, 'her slot is given back').toMatchObject({ status: 'delivered', reservationId: r.json['reservationId'] });
  expect(holdsFor(pv), 'nothing held at Boutik+').toEqual([]);
}

describe('the producer\'s named refusals end her attempt by name, and she is told the product is not on sale', () => {
  it('a product off sale (`unavailable`), whatever the page\'s reason', async () => {
    for (let i = 0; i < RAISONS.length; i += 1) await refuseeParNom(`001${i}`, `pv-rn-hv${i}`);
  });

  it('a supplier at his limit of open orders (`one_open_order`)', async () => {
    await refuseeParNom('0002', 'pv-rn-oc');
  });

  it('a product Boutik+ does not know (`not_found`)', async () => {
    await refuseeParNom('0003', 'pv-rn-nf');
  });

  it('a panier whose second article is refused by name: answered NAMING that article, nothing charged, both orders ended, the first unit given back', async () => {
    const shop = await boutique('0004', ['pv-rn-g1', 'pv-rn-g2']);
    const q1 = await devis(shop, 'pv-rn-g1');
    const q2 = await devis(shop, 'pv-rn-g2');
    const [premier, second] = [{ q: q1, pv: 'pv-rn-g1' }, { q: q2, pv: 'pv-rn-g2' }].sort((a, b) =>
      `ord-${a.q.quoteId}` < `ord-${b.q.quoteId}` ? -1 : 1,
    );
    const holder = 'holder-0004';
    for (const x of [premier!, second!]) expect((await reserver(x.q.quoteId, holder, `cmd-rsv-${x.q.quoteId}`)).status).toBe(200);
    porte.uneCommandeOuverte!.add(second!.pv);
    try {
      const g = await payerPanier([q1.quoteId, q2.quoteId], holder, 'cmd-grp-0004');
      expect(g.status, `the panier must not be charged for a product Boutik+ refused: ${g.text}`).toBe(422);
      expect(g.json).toEqual({ error: 'product_unavailable', quoteId: second!.q.quoteId });
      for (const x of [premier!, second!]) {
        const a = await jusqua(`ord-${x.q.quoteId}`, (y) => y.state === 'payment_failed');
        expect(a.state, `${x.pv}: ended`).toBe('payment_failed');
        expect(a.attempts?.map((y) => [y.outcome, y.collectRef]), `${x.pv}: never collected`).toEqual([['pending', undefined]]);
        expect(a.escrow).toBeNull();
        const fins = journalDe(`ord-${x.q.quoteId}`).filter((i) => i.kind === 'fail');
        expect(fins.map((i) => [/^ord-grp-fail-out_of_stock-/.test(i.command_id), i.reason]), `${x.pv}: ${JSON.stringify(fins)}`).toEqual([[true, 'charge_rejected']]);
      }
      const p = await jusqua(`ord-${premier!.q.quoteId}`, (y) => y.holdRelease?.status === 'delivered');
      expect(p.holdRelease).toMatchObject({ status: 'delivered', productVersionId: premier!.pv });
      expect(holdsFor(premier!.pv), 'the first article\'s unit is back').toEqual([]);
      expect(holdsFor(second!.pv)).toEqual([]);
    } finally {
      porte.uneCommandeOuverte!.delete(second!.pv);
    }
  });

  it('a 409 Boutik+ does not name is still silence: the sale goes on and she is charged', async () => {
    muets.add('pv-rn-zz');
    const shop = await boutique('0005', ['pv-rn-zz']);
    const q = await devis(shop, 'pv-rn-zz');
    expect((await reserver(q.quoteId, 'holder-0005', 'cmd-rsv-0005')).status).toBe(200);
    const c = await commander(q.quoteId, 'holder-0005', 'cmd-order-0005');
    expect(frappes('pv-rn-zz').length).toBeGreaterThan(0);
    expect(c.status, c.text).toBe(200);
    expect(c.json['state']).toBe('payment_pending');
    const a = await audit(`ord-${q.quoteId}`);
    expect(a.attempts?.map((x) => x.outcome)).toEqual(['accepted']);
  });

  it('a 503 is silence whatever its body, even a named one: the sale goes on and she is charged', async () => {
    const shop = await boutique('0006', ['pv-rn-ci']);
    const q = await devis(shop, 'pv-rn-ci');
    expect((await reserver(q.quoteId, 'holder-0006', 'cmd-rsv-0006')).status).toBe(200);
    const c = await commander(q.quoteId, 'holder-0006', 'cmd-order-0006');
    expect(frappes('pv-rn-ci').length, 'Boutik+ was asked for her unit').toBeGreaterThan(0);
    expect(c.status, c.text).toBe(200);
    expect(c.json['state']).toBe('payment_pending');
    const a = await audit(`ord-${q.quoteId}`);
    expect(a.attempts?.map((x) => x.outcome), 'the charge went out').toEqual(['accepted']);
    expect(holdsFor('pv-rn-ci'), 'nothing was set aside for her').toEqual([]);
  });

  it('a panier: a 503 with a named body for one article is silence too — the one payment goes out for both', async () => {
    const shop = await boutique('0007', ['pv-rn-cj', 'pv-rn-ck']);
    const q1 = await devis(shop, 'pv-rn-cj');
    const q2 = await devis(shop, 'pv-rn-ck');
    for (const q of [q1, q2]) expect((await reserver(q.quoteId, 'holder-0007', `cmd-rsv-${q.quoteId}`)).status).toBe(200);
    const g = await payerPanier([q1.quoteId, q2.quoteId], 'holder-0007', 'cmd-grp-0007');
    expect(frappes('pv-rn-cj').length, 'Boutik+ was asked for the article').toBeGreaterThan(0);
    expect(g.status, g.text).toBe(200);
    expect(g.json['state']).toBe('payment_pending');
    expect(g.json['amountPaidAtCheckout'], 'one payment for both articles').toBe(q1.amountPaidAtCheckout + q2.amountPaidAtCheckout);
    for (const q of [q1, q2]) expect((await audit(`ord-${q.quoteId}`)).state).toBe('payment_pending');
    expect(holdsFor('pv-rn-cj'), 'nothing set aside for the article Boutik+ could not answer for').toEqual([]);
    expect(holdsFor('pv-rn-ck'), 'the other article is held as always').toHaveLength(1);
  });
});
