import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeSandboxRefund } from '../../../scripts/sandbox-payment-confirm.mjs';
import { OPS_SECRET, seance, boutiqueDe } from './seance';

/**
 * ═══ A GIFT LIST'S RULES, on the REAL combined Worker ═══
 *
 * A gift list keeps her delivery details private: a friend asks a price by
 * naming the list, and her quartier never reaches the friend, nor anyone the
 * link was forwarded to — not even as the difference between two answers.
 * A list closed while a friend pays never yields an order with no place to
 * deliver. A wish already given is not priced, ordered or paid again; when
 * two friends pay at once, the first payment the provider confirms wins and
 * the second friend's money comes back in full, by the road that already
 * gives back a payment that cannot complete.
 *
 * Every assertion asks the Worker's own doors — the order's audit and its
 * buyer read, the founder's dispatch board, what Boutik+ was told — never a
 * response alone.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'liste-regles-'));
const WEBHOOK_SECRET = 'test-payment-webhook-secret-lr001';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };

const SUPPLY = [
  {
    productVersionId: 'pv-lr-1', offerVersion: 'ov-lr-1', basePrice: 10_000, resellerCommission: 1_000, available: 9,
    productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
  },
  {
    productVersionId: 'pv-lr-2', offerVersion: 'ov-lr-2', basePrice: 6_000, resellerCommission: 600, available: 9,
    productName: 'Écharpe tissée', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
  },
];

const LIVRAISON = { telephone: '70123456', quartier: 'Dassasgho', repere: 'Portail bleu, cour commune', zone: 'Dassasgho, Ouagadougou' };
const AUTRE_ZONE = 'Gounghin, Ouagadougou';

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
    bindings: { PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET, CHECKOUT_OPS_SECRET: OPS_SECRET },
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

let seq = 0;
const cle = (): string => `rk-lr-${String((seq += 1)).padStart(4, '0')}-${'y'.repeat(10)}`;

async function boutique(n: string): Promise<{ slug: string; resellerId: string }> {
  const S = await seance(mf, `lr${n}`);
  const B = boutiqueDe(S, 'LR');
  const T = new Date().toISOString();
  const cree = await poste('/storefronts', {
    commandId: `cmd-create-lr-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Awa',
    zone: 'Ouagadougou', category: 'Général', correlationId: `corr-lr-${n}`, at: T,
  }, S.bearer);
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.text}`);
  await poste(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const [i, pv] of (['pv-lr-1', 'pv-lr-2'] as const).entries()) {
    const pub = await poste('/listings', {
      commandId: `cmd-listing-lr-${n}-${i}`, listingId: `lst-${B.id}-${pv}`, storefrontId: B.id, resellerId: S.accountId,
      productVersionId: pv, offerVersion: `ov-lr-${i + 1}`, markup: 1_500, correlationId: `corr-lr-${n}`, at: T,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  }
  return { slug: B.slug, resellerId: S.accountId };
}

async function creerListe(slug: string, pids: string[], livraison?: typeof LIVRAISON): Promise<{ token: string; editCle: string }> {
  const r = await poste('/listes', { slug, nom: 'Awa', pids, ...(livraison !== undefined ? { livraison } : {}) });
  if (r.status !== 200) throw new Error(`setup: liste ${r.text}`);
  return { token: String(r.json['token']), editCle: String(r.json['editCle']) };
}

/** A friend's price, asked by naming the list (her zone stays on the service). */
const prixListe = (b: { slug: string; resellerId: string }, pid: string, token: string, requestKey = cle()) =>
  poste('/checkout/quote', { slug: b.slug, pid, paymentMode: 'FULL_PREPAY', listeRef: token, attributionResellerId: b.resellerId, requestKey });
/** An ordinary price, for a destination the caller names. */
const prixOrdinaire = (b: { slug: string; resellerId: string }, pid: string, zoneTo: string, requestKey = cle()) =>
  poste('/checkout/quote', { slug: b.slug, pid, paymentMode: 'FULL_PREPAY', zoneTo, attributionResellerId: b.resellerId, requestKey });

async function reserver(quoteId: string, n: string): Promise<void> {
  const r = await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-reserve-lr-${n}`, holderRef: `holder-lr-${n}` });
  if (r.status !== 200) throw new Error(`setup: reserve ${r.text}`);
}
const commander = (quoteId: string, n: string, token: string, extra: Record<string, unknown> = {}) =>
  poste('/checkout/order', { quoteId, holderRef: `holder-lr-${n}`, commandId: `cmd-order-lr-${n}`, listeRef: token, ...extra });

async function registre(orderId: string): Promise<Record<string, unknown>> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  return sur(await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).text());
}
async function vue(orderId: string, buyerRef: string): Promise<Record<string, unknown>> {
  return (await appel(`/checkout/order/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${buyerRef}` } })).json;
}

/** The order's story, as the founder's own door tells it. */
async function histoire(orderId: string): Promise<Record<string, unknown>[]> {
  const lu = await appel(`/checkout/dispatch/${encodeURIComponent(orderId)}/histoire`, { headers: { Authorization: `Bearer ${OPS_SECRET}` } });
  expect(lu.status, lu.text).toBe(200);
  return lu.json['faits'] as Record<string, unknown>[];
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

async function offert(token: string, pid: string): Promise<boolean> {
  const fin = Date.now() + 8_000;
  for (;;) {
    const lu = await appel(`/listes/${encodeURIComponent(token)}`);
    const a = ((lu.json['liste'] as { articles?: { pid: string; offert: boolean }[] } | undefined)?.articles ?? []).find((x) => x.pid === pid);
    if (a?.offert === true) return true;
    if (Date.now() > fin) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** One friend's whole road to a created order on a list with her address: price → hold → order. */
async function amie(b: { slug: string; resellerId: string }, pid: string, token: string, n: string) {
  const q = await prixListe(b, pid, token);
  expect(q.status, q.text).toBe(200);
  const quoteId = String(q.json['quoteId']);
  await reserver(quoteId, n);
  const o = await commander(quoteId, n, token);
  expect(o.status, o.text).toBe(200);
  return { orderId: `ord-${quoteId}`, buyerRef: String(o.json['buyerRef']), montant: Number(q.json['amountPaidAtCheckout']) };
}

describe('her quartier stays hers: a list price and an ordinary price never answer each other', () => {
  it('asked under one request key, an ordinary price never replays or refuses because of a list price — whatever quartier it names, either order', async () => {
    const b = await boutique('0001');
    const { token } = await creerListe(b.slug, ['pv-lr-1'], LIVRAISON);

    // List first, then an ordinary price under the SAME key: another quartier, then hers.
    const k1 = cle();
    const l1 = await prixListe(b, 'pv-lr-1', token, k1);
    expect(l1.status, l1.text).toBe(200);
    const faux = await prixOrdinaire(b, 'pv-lr-1', AUTRE_ZONE, k1);
    const k2 = cle();
    const l2 = await prixListe(b, 'pv-lr-1', token, k2);
    expect(l2.status, l2.text).toBe(200);
    const juste = await prixOrdinaire(b, 'pv-lr-1', LIVRAISON.zone, k2);
    expect([faux.status, juste.status], 'a wrong and a right quartier get the same kind of answer').toEqual([200, 200]);
    expect(juste.json['quoteId'], 'the right quartier never replays her list price').not.toBe(l2.json['quoteId']);
    expect(faux.json['quoteId']).not.toBe(l1.json['quoteId']);

    // Ordinary first, then the list under the SAME key.
    const k3 = cle();
    const o3 = await prixOrdinaire(b, 'pv-lr-1', LIVRAISON.zone, k3);
    expect(o3.status, o3.text).toBe(200);
    const l3 = await prixListe(b, 'pv-lr-1', token, k3);
    const k4 = cle();
    const o4 = await prixOrdinaire(b, 'pv-lr-1', AUTRE_ZONE, k4);
    expect(o4.status, o4.text).toBe(200);
    const l4 = await prixListe(b, 'pv-lr-1', token, k4);
    expect([l3.status, l4.status], 'the list answers the same after an ordinary price for her quartier and for another').toEqual([200, 200]);
    expect(l3.json['quoteId'], 'her list price is never an ordinary price').not.toBe(o3.json['quoteId']);
    expect(l4.json['quoteId']).not.toBe(o4.json['quoteId']);
  });

  it('an ordinary price can never carry her address: the order refuses it the same way whatever quartier it was priced for, and her phone reaches no board', async () => {
    const b = await boutique('0002');
    const { token } = await creerListe(b.slug, ['pv-lr-1'], LIVRAISON);
    const reponses: { status: number; json: Record<string, unknown> }[] = [];
    const ids: string[] = [];
    for (const [i, zone] of [LIVRAISON.zone, AUTRE_ZONE].entries()) {
      const q = await prixOrdinaire(b, 'pv-lr-1', zone);
      expect(q.status, q.text).toBe(200);
      ids.push(`ord-${String(q.json['quoteId'])}`);
      await reserver(String(q.json['quoteId']), `0002-${i}`);
      const o = await commander(String(q.json['quoteId']), `0002-${i}`, token);
      reponses.push({ status: o.status, json: o.json });
      expect((await registre(`ord-${String(q.json['quoteId'])}`))['exists'], `${zone}: no order is made`).toBe(false);
    }
    expect(reponses, 'one fixed refusal, whatever the zone').toEqual([
      { status: 422, json: { error: 'liste_zone_incoherente' } },
      { status: 422, json: { error: 'liste_zone_incoherente' } },
    ]);
    const tableau = await appel('/checkout/dispatch', { headers: { Authorization: `Bearer ${OPS_SECRET}` } });
    expect(tableau.status).toBe(200);
    const lignes = ((tableau.json['orders'] ?? []) as { orderId?: string }[]).filter((r) => ids.includes(String(r.orderId)));
    expect(JSON.stringify(lignes), 'her phone is on no order made from an ordinary price').not.toContain(LIVRAISON.telephone);
  });
});

describe('a list closed while a friend pays never makes an order with no place', () => {
  it('closed between her list price and her order: the order is refused by name, and nothing is charged', async () => {
    const b = await boutique('0003');
    const { token, editCle } = await creerListe(b.slug, ['pv-lr-1'], LIVRAISON);
    const q = await prixListe(b, 'pv-lr-1', token);
    expect(q.status, q.text).toBe(200);
    const quoteId = String(q.json['quoteId']);
    await reserver(quoteId, '0003');
    expect((await poste(`/listes/${encodeURIComponent(token)}/fermer`, { editCle })).status).toBe(200);
    const o = await commander(quoteId, '0003', token);
    expect({ status: o.status, json: o.json }).toEqual({ status: 422, json: { error: 'liste_hors_boutique' } });
    const r = await registre(`ord-${quoteId}`);
    expect(r['exists'], 'no order exists').toBe(false);
    expect(r['legKeys'], 'no charge was asked').toBeUndefined();
  });

  it('closed AFTER her order was made: her retry still gets her own order back, with its token', async () => {
    const b = await boutique('0004');
    const { token, editCle } = await creerListe(b.slug, ['pv-lr-1'], LIVRAISON);
    const q = await prixListe(b, 'pv-lr-1', token);
    const quoteId = String(q.json['quoteId']);
    await reserver(quoteId, '0004');
    const premier = await commander(quoteId, '0004', token);
    expect(premier.status, premier.text).toBe(200);
    expect((await poste(`/listes/${encodeURIComponent(token)}/fermer`, { editCle })).status).toBe(200);
    const encore = await commander(quoteId, '0004', token);
    expect(encore.status, encore.text).toBe(200);
    expect(encore.json['buyerRef']).toBe(premier.json['buyerRef']);
  });
});

describe('a wish already given is not priced, ordered or paid again', () => {
  it('once a friend has paid it, the list price is refused by name', async () => {
    const b = await boutique('0005');
    const { token } = await creerListe(b.slug, ['pv-lr-1', 'pv-lr-2'], LIVRAISON);
    const une = await amie(b, 'pv-lr-1', token, '0005a');
    expect((await payer(une.orderId, une.montant)).status).toBe(200);
    expect(await offert(token, 'pv-lr-1')).toBe(true);
    const deux = await prixListe(b, 'pv-lr-1', token);
    expect({ status: deux.status, json: deux.json }).toEqual({ status: 409, json: { ok: false, reason: 'liste_deja_offert' } });
    // The other wish on her list is still offered.
    expect((await prixListe(b, 'pv-lr-2', token)).status).toBe(200);
  });

  it('priced before the first friend paid, the second friend’s order is refused by name, and nothing is charged — with her address or without', async () => {
    const b = await boutique('0006');
    const avec = await creerListe(b.slug, ['pv-lr-1'], LIVRAISON);
    const q = await prixListe(b, 'pv-lr-1', avec.token);
    const quoteId = String(q.json['quoteId']);
    await reserver(quoteId, '0006b');
    const une = await amie(b, 'pv-lr-1', avec.token, '0006a');
    expect((await payer(une.orderId, une.montant)).status).toBe(200);
    expect(await offert(avec.token, 'pv-lr-1')).toBe(true);
    const o = await commander(quoteId, '0006b', avec.token);
    expect({ status: o.status, json: o.json }).toEqual({ status: 422, json: { error: 'liste_deja_offert' } });
    expect((await registre(`ord-${quoteId}`))['exists'], 'no order exists').toBe(false);

    // A list without her address: the friend gives her own details, and the rule is the same.
    const sans = await creerListe(b.slug, ['pv-lr-2']);
    const premier = await prixOrdinaire(b, 'pv-lr-2', 'Ouagadougou');
    await reserver(String(premier.json['quoteId']), '0006c');
    const contact = { contact: { phone: '76000001', quartier: 'Gounghin', repere: 'Près du marché' } };
    const p1 = await commander(String(premier.json['quoteId']), '0006c', sans.token, contact);
    expect(p1.status, p1.text).toBe(200);
    expect((await payer(`ord-${String(premier.json['quoteId'])}`, Number(premier.json['amountPaidAtCheckout']))).status).toBe(200);
    expect(await offert(sans.token, 'pv-lr-2')).toBe(true);
    const second = await prixOrdinaire(b, 'pv-lr-2', 'Ouagadougou');
    await reserver(String(second.json['quoteId']), '0006d');
    const p2 = await commander(String(second.json['quoteId']), '0006d', sans.token, { contact: { phone: '76000002', quartier: 'Pissy', repere: 'Face à l’école' } });
    expect({ status: p2.status, json: p2.json }).toEqual({ status: 422, json: { error: 'liste_deja_offert' } });
  });

  it('two friends pay at once, one after the other: the first payment wins, the second friend’s money comes back in full, and Boutik+ hears of one sale', async () => {
    const b = await boutique('0007');
    const { token } = await creerListe(b.slug, ['pv-lr-1'], LIVRAISON);
    const une = await amie(b, 'pv-lr-1', token, '0007a');
    const deux = await amie(b, 'pv-lr-1', token, '0007b');
    expect((await payer(une.orderId, une.montant)).status).toBe(200);
    expect(await offert(token, 'pv-lr-1')).toBe(true);
    await payer(deux.orderId, deux.montant);
    expect((await registre(une.orderId))['state']).toBe('confirmed');
    expect((await registre(deux.orderId))['state'], 'the second order is never sold').toBe('payment_failed');
    const vueDeux = await vue(deux.orderId, deux.buyerRef);
    expect(vueDeux['remboursement'], 'her money comes back in full, by the road for a payment that could not complete').toEqual({ etat: 'en_cours', montant: deux.montant, motif: 'paiement' });
    // The provider confirms the refund the Worker asked for.
    const demandes = await appel(`/checkout/webhook/refund-key/${encodeURIComponent(deux.orderId)}`, { headers: signe });
    expect(demandes.status, demandes.text).toBe(200);
    for (const l of demandes.json['remboursements'] as { refundKey: string; collectRef: string; amount: number }[]) {
      expect((await poste('/checkout/webhook/refund', composeSandboxRefund(deux.orderId, l, new Date().toISOString()), signe)).status).toBe(200);
    }
    expect((await vue(deux.orderId, deux.buyerRef))['remboursement']).toEqual({ etat: 'fait', montant: deux.montant, motif: 'paiement' });
    // The founder reads why: the gift was won first, THEN her money came in, and all of it went back. The provider
    // dated her payment before the order ended the attempt, and the story still tells the end first.
    const sienne = await histoire(deux.orderId);
    expect(sienne.map(({ le: _, ...f }) => f)).toEqual([
      { fait: 'commande_creee' },
      { fait: 'paiement_demande', montant: deux.montant, issue: 'accepted' },
      { fait: 'paiement_echoue', raison: 'liste_deja_offert' },
      { fait: 'paiement_recu_apres_echec', montant: deux.montant },
      { fait: 'remboursement_ouvert', montant: deux.montant, raison: 'paiement_apres_echec' },
      { fait: 'remboursement_confirme', montant: deux.montant },
    ]);
    const le = (nom: string) => String(sienne.find((f) => f['fait'] === nom)?.['le']);
    expect(le('paiement_recu_apres_echec') < le('paiement_echoue'), 'the provider’s own instant is shown as it gave it').toBe(true);
    await new Promise((r) => setTimeout(r, 500));
    expect(confirmees.filter((id) => id === une.orderId || id === deux.orderId), 'Boutik+ is told of the first sale only').toEqual([une.orderId]);
  });

  it('two friends’ payments land at the same moment: exactly one is sold, the other is given back in full', async () => {
    const b = await boutique('0008');
    const { token } = await creerListe(b.slug, ['pv-lr-1'], LIVRAISON);
    const une = await amie(b, 'pv-lr-1', token, '0008a');
    const deux = await amie(b, 'pv-lr-1', token, '0008b');
    await Promise.all([payer(une.orderId, une.montant), payer(deux.orderId, deux.montant)]);
    const etats = [(await registre(une.orderId))['state'], (await registre(deux.orderId))['state']];
    expect([...etats].sort(), 'one sale, one payment given back').toEqual(['confirmed', 'payment_failed']);
    const perdante = etats[0] === 'confirmed' ? deux : une;
    expect((await vue(perdante.orderId, perdante.buyerRef))['remboursement']).toEqual({ etat: 'en_cours', montant: perdante.montant, motif: 'paiement' });
  });
});
