import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, seance } from './seance';

/**
 * ═══ A GIFT ALREADY GIVEN STAYS ON HER LIST ═══
 *
 * Once a friend's payment is confirmed and the wish is marked « offert », no
 * edit of the list takes it away: an edit that leaves it out keeps it, with
 * its mark, and the list of her gifts still names it. A given wish whose
 * product has since left the shop never blocks her from editing the rest.
 * A wish that was never given is still hers to remove, and a product the shop
 * does not hold still cannot be added.
 *
 * A gift paid for a wish she took off before the payment was confirmed brings
 * it back, given — even past twenty, because the twenty bind only her own
 * wishes; her own twenty-first is still refused (founder, 2026-12-08). If that
 * payment is refunded, the gift leaves her list with it: the wish she took off
 * never comes back as one of hers, and no friend can be asked to pay for it.
 *
 * A list's name is a first name as people here write it: Mooré and Dioula
 * letters (ɛ, ɔ, ŋ, ʋ, ẽ), accents typed either way, a final period. The buyer
 * site checks the very same pattern before sending.
 *
 * On the REAL combined Worker: the payment is confirmed through the provider's
 * door, and the list and her gifts are read back from the list's own doors.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'liste-offert-garde-'));
const WEBHOOK_SECRET = 'test-payment-webhook-secret-log01';
const BOUTIK_SECRET = 'test-progress-write-secret-og001';
const signe = { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET };

const SUPPLY = Array.from({ length: 22 }, (_, i) => `pv-og-${i + 1}`).map((pv, i) => ({
  productVersionId: pv, offerVersion: `ov-og-${i + 1}`, basePrice: 10_000, resellerCommission: 1_000, available: 9,
  productName: `Article ${i + 1}`, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
}));
const LIVRAISON = { telephone: '70123456', quartier: 'Dassasgho', repere: 'Portail bleu', zone: 'Dassasgho, Ouagadougou' };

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
    bindings: { PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET, CHECKOUT_OPS_SECRET: OPS_SECRET, PROGRESS_WRITE_SECRET: BOUTIK_SECRET },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') return Response.json({ ok: true, status: 'registered' });
        const single = /^\/supply-projection\/([^/]+)$/.exec(path);
        if (single) {
          const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
          if (value !== undefined) return Response.json({ version: 1, asOf: new Date().toISOString(), value });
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
const cle = (): string => `rk-og-${String((seq += 1)).padStart(4, '0')}-${'z'.repeat(10)}`;

async function boutique(n: string, combien = 3) {
  const S = await seance(mf, `og${n}`);
  const B = boutiqueDe(S, 'OG');
  const cree = await poste('/storefronts', {
    commandId: `cmd-og-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Awa',
    zone: 'Ouagadougou', category: 'Général', correlationId: `corr-og-${n}`,
  }, S.bearer);
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.text}`);
  await poste(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  for (const [i, s] of SUPPLY.slice(0, combien).entries()) {
    const pub = await poste('/listings', {
      commandId: `cmd-og-l-${n}-${i}`, listingId: `lst-${B.id}-${s.productVersionId}`, storefrontId: B.id, resellerId: S.accountId,
      productVersionId: s.productVersionId, offerVersion: s.offerVersion, markup: 1_500, correlationId: `corr-og-${n}`,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
  }
  return { id: B.id, slug: B.slug, resellerId: S.accountId, bearer: S.bearer as unknown as Record<string, string> };
}
async function creerListe(slug: string, pids: string[]) {
  const r = await poste('/listes', { slug, nom: 'Awa', pids, livraison: LIVRAISON });
  if (r.status !== 200) throw new Error(`setup: liste ${r.text}`);
  return { token: String(r.json['token']), editCle: String(r.json['editCle']) };
}
async function payer(orderId: string, montant: number) {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const audit = sur(await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).text());
  const legKey = (audit['legKeys'] as Record<string, string> | undefined)?.['checkout'];
  if (legKey === undefined) throw new Error(`no checkout key on ${orderId}`);
  const r = await poste('/checkout/webhook/payment', {
    name: 'payment.checkout_leg_confirmed.v1',
    envelope: { command_id: `whk-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1, actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1' },
    payload: { provider: 'sandbox-provider', payment_attempt_id: legKey, collectRef: `collect-${orderId}`, amount: montant, fee: 0, status: 'held', order_id: orderId, redelivery: false },
  }, signe);
  expect(r.status, r.text).toBe(200);
}
/** A friend gives one wish: price on the list, hold, order, and the provider confirms. */
async function offrir(b: { slug: string; resellerId: string }, pid: string, token: string, n: string): Promise<string> {
  const q = await poste('/checkout/quote', { slug: b.slug, pid, paymentMode: 'FULL_PREPAY', listeRef: token, attributionResellerId: b.resellerId, requestKey: cle() });
  expect(q.status, q.text).toBe(200);
  const quoteId = String(q.json['quoteId']);
  expect((await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-og-r-${n}`, holderRef: `h-og-${n}` })).status).toBe(200);
  const o = await poste('/checkout/order', { quoteId, holderRef: `h-og-${n}`, commandId: `cmd-og-o-${n}`, listeRef: token });
  expect(o.status, o.text).toBe(200);
  const orderId = `ord-${quoteId}`;
  await payer(orderId, Number(q.json['amountPaidAtCheckout']));
  return orderId;
}
type Article = { pid: string; offert: boolean };
const articles = async (token: string): Promise<Article[]> =>
  ((await appel(`/listes/${encodeURIComponent(token)}`)).json['liste'] as { articles: Article[] }).articles;
async function marque(token: string, pid: string): Promise<boolean> {
  const fin = Date.now() + 8_000;
  for (;;) {
    if ((await articles(token)).find((a) => a.pid === pid)?.offert === true) return true;
    if (Date.now() > fin) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
}
async function parti(token: string, pid: string): Promise<boolean> {
  const fin = Date.now() + 8_000;
  for (;;) {
    if (!(await articles(token)).some((a) => a.pid === pid)) return true;
    if (Date.now() > fin) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
}
const modifier = (token: string, editCle: string, pids: string[]) => poste(`/listes/${encodeURIComponent(token)}`, { editCle, pids });
const cadeaux = async (token: string, editCle: string) =>
  ((await poste(`/listes/${encodeURIComponent(token)}/cadeaux`, { editCle })).json['cadeaux'] ?? []) as { pid: string; suivi?: unknown }[];
/** Her gifts as her sheet reads them: the gift's row, with its tracking read from the gift's own order (never its id). */
const SUIVI_CONFIRME = { pid: 'pv-og-1', suivi: { livree: false, state: 'confirmed' } };

describe('a gift already given stays on her list', () => {
  it('an edit that leaves out a given wish keeps it, with its mark, and her gifts still name it; a wish never given is removed', async () => {
    const b = await boutique('0001');
    const { token, editCle } = await creerListe(b.slug, ['pv-og-1', 'pv-og-2']);
    await offrir(b, 'pv-og-1', token, '0001');
    expect(await marque(token, 'pv-og-1'), 'the payment marked the wish').toBe(true);

    const r = await modifier(token, editCle, ['pv-og-3']);
    expect(r.status, r.text).toBe(200);
    const apres = await articles(token);
    expect(apres.find((a) => a.pid === 'pv-og-1'), 'the given wish is still on the list, still given').toEqual({ pid: 'pv-og-1', offert: true });
    expect(apres.some((a) => a.pid === 'pv-og-2'), 'the wish nobody gave is gone').toBe(false);
    expect(apres.some((a) => a.pid === 'pv-og-3')).toBe(true);
    expect(await cadeaux(token, editCle), 'her road to the gift’s tracking').toEqual([SUIVI_CONFIRME]);
  });

  it('a given wish whose product left the shop never blocks an edit; a product the shop does not hold still cannot be added', async () => {
    const b = await boutique('0002');
    const { token, editCle } = await creerListe(b.slug, ['pv-og-1', 'pv-og-2']);
    await offrir(b, 'pv-og-1', token, '0002');
    expect(await marque(token, 'pv-og-1')).toBe(true);
    const retire = await poste(`/storefronts/${encodeURIComponent(b.id)}/items/remove`, { pid: 'pv-og-1' }, b.bearer);
    expect(retire.status, retire.text).toBe(200);

    const r = await modifier(token, editCle, ['pv-og-1', 'pv-og-3']);
    expect(r.status, `an edit naming the given wish: ${r.text}`).toBe(200);
    expect((await articles(token)).map((a) => a.pid).sort()).toEqual(['pv-og-1', 'pv-og-3']);
    expect(await cadeaux(token, editCle), 'her road to the gift’s tracking').toEqual([SUIVI_CONFIRME]);

    // CONTROL — the membership rule still holds for a wish nobody gave.
    const refus = await modifier(token, editCle, ['pv-og-1', 'pv-og-3', 'pv-jamais-tenu']);
    expect(refus.status).toBe(422);
    expect(refus.json['reason']).toBe('produit_hors_boutique');
  });
});

describe('a gift for a wish she took off before it was confirmed', () => {
  it('brings it back, given, even past twenty; her own twenty-first wish is still refused, a list a gift took past twenty still edits', async () => {
    const b = await boutique('0005', 22);
    const vingt = Array.from({ length: 20 }, (_, i) => `pv-og-${i + 1}`);
    const { token, editCle } = await creerListe(b.slug, vingt);
    // A friend takes pv-og-1 while it is on the list; the payment is not in yet.
    const q = await poste('/checkout/quote', { slug: b.slug, pid: 'pv-og-1', paymentMode: 'FULL_PREPAY', listeRef: token, attributionResellerId: b.resellerId, requestKey: cle() });
    expect(q.status, q.text).toBe(200);
    const quoteId = String(q.json['quoteId']);
    expect((await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: 'cmd-og-r-0005', holderRef: 'h-og-0005' })).status).toBe(200);
    const o = await poste('/checkout/order', { quoteId, holderRef: 'h-og-0005', commandId: 'cmd-og-o-0005', listeRef: token });
    expect(o.status, o.text).toBe(200);
    // …she takes it off and puts another in its place: twenty of her own.
    const sans = [...vingt.slice(1), 'pv-og-21'];
    const r = await modifier(token, editCle, sans);
    expect(r.status, r.text).toBe(200);
    expect((await articles(token)).some((a) => a.pid === 'pv-og-1'), 'taken off before the payment').toBe(false);

    const orderId = `ord-${quoteId}`;
    await payer(orderId, Number(q.json['amountPaidAtCheckout']));
    expect(await marque(token, 'pv-og-1'), 'the paid gift is back on her list, given').toBe(true);
    const apres = await articles(token);
    expect(apres, 'twenty of hers and the gift').toHaveLength(21);
    expect(apres.find((a) => a.pid === 'pv-og-1')).toEqual({ pid: 'pv-og-1', offert: true });
    expect(await cadeaux(token, editCle), 'her road to the gift’s tracking').toEqual([SUIVI_CONFIRME]);

    // Her own twenty-first is refused, whether or not she names the gift.
    for (const pids of [[...sans, 'pv-og-22'], ['pv-og-1', ...sans, 'pv-og-22']]) {
      const trop = await modifier(token, editCle, pids);
      expect(trop.status, trop.text).toBe(400);
      expect(trop.json['reason']).toBe('trop_d_articles');
    }
    // A list the gift took past twenty still edits: all twenty-one named, or the gift left out.
    expect((await modifier(token, editCle, ['pv-og-1', ...sans])).status).toBe(200);
    const echange = await modifier(token, editCle, [...sans.slice(1), 'pv-og-22']);
    expect(echange.status, echange.text).toBe(200);
    expect((await articles(token)).find((a) => a.pid === 'pv-og-1')).toEqual({ pid: 'pv-og-1', offert: true });
  });

  it('when that payment is refunded, the gift leaves her list: her twenty stay hers, and the wish she took off cannot be paid for again', async () => {
    const b = await boutique('0006', 22);
    const vingt = Array.from({ length: 20 }, (_, i) => `pv-og-${i + 1}`);
    const { token, editCle } = await creerListe(b.slug, vingt);
    const q = await poste('/checkout/quote', { slug: b.slug, pid: 'pv-og-1', paymentMode: 'FULL_PREPAY', listeRef: token, attributionResellerId: b.resellerId, requestKey: cle() });
    expect(q.status, q.text).toBe(200);
    const quoteId = String(q.json['quoteId']);
    expect((await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: 'cmd-og-r-0006', holderRef: 'h-og-0006' })).status).toBe(200);
    const o = await poste('/checkout/order', { quoteId, holderRef: 'h-og-0006', commandId: 'cmd-og-o-0006', listeRef: token });
    expect(o.status, o.text).toBe(200);
    const sans = [...vingt.slice(1), 'pv-og-21'];
    expect((await modifier(token, editCle, sans)).status, 'she takes it off before the payment').toBe(200);
    const orderId = `ord-${quoteId}`;
    await payer(orderId, Number(q.json['amountPaidAtCheckout']));
    expect(await marque(token, 'pv-og-1'), 'the paid gift is back on her list, given').toBe(true);
    expect(await articles(token), 'twenty of hers and the gift').toHaveLength(21);

    // The seller cannot send it (Boutik+'s refusal, on its own key): her friend's refund is decided.
    const at = new Date().toISOString();
    const refus = await poste('/fulfillment/progress', {
      name: 'fulfillment.rejected.v1',
      envelope: { command_id: `ful-rejected-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1, actor: 'offer-service:fulfillment', serverTime: at, version: '1' },
      payload: { orderId, at },
    }, { 'Content-Type': 'application/json', Authorization: `Bearer ${BOUTIK_SECRET}` });
    expect(refus.status, refus.text).toBe(200);
    expect(await parti(token, 'pv-og-1'), 'the refunded gift left her list').toBe(true);
    const apres = await articles(token);
    expect(apres.map((a) => a.pid).sort(), 'her twenty, as she left them').toEqual([...sans].sort());
    expect(apres.filter((a) => a.offert), 'nothing on it is given').toEqual([]);
    const garde = await modifier(token, editCle, sans);
    expect(garde.status, `an edit keeping all twenty: ${garde.text}`).toBe(200);
    const encore = await poste('/checkout/quote', { slug: b.slug, pid: 'pv-og-1', paymentMode: 'FULL_PREPAY', listeRef: token, attributionResellerId: b.resellerId, requestKey: cle() });
    expect({ status: encore.status, json: encore.json }, 'the wish she took off is not on her list').toEqual({ status: 409, json: { ok: false, reason: 'liste_hors_boutique' } });
  });
});

describe('a list’s name is a first name as people here write it', () => {
  it('Mooré and Dioula letters, accents typed either way, a final period: the list is made and keeps the name', async () => {
    const b = await boutique('0003');
    for (const nom of ['Pɛɛlga', 'Wẽnd-Yam', 'Tʋʋmda', 'Kɔfi', 'Ŋaanɛ', 'Aïcha', 'Cœur', 'Rasmata Kaboré.']) {
      const r = await poste('/listes', { slug: b.slug, nom, pids: ['pv-og-1'] });
      expect(r.status, `${nom}: ${r.text}`).toBe(200);
      const lu = await appel(`/listes/${encodeURIComponent(String(r.json['token']))}`);
      expect((lu.json['liste'] as { nom: string }).nom, nom).toBe(nom);
    }
  });

  it('an emoji, another script, a symbol, an invisible character or a name with no letter is still refused as the name', async () => {
    const b = await boutique('0004');
    for (const nom of ['Awa 💕', 'محمد', 'Ἀλέξανδρος', 'Awa & Ali', 'Awa​', 'Awa‮', '<b>Awa</b>', 'x'.repeat(25), 'A\u034Fwa', '....', '   ', '\u0301\u0301', '- 12']) {
      const r = await poste('/listes', { slug: b.slug, nom, pids: ['pv-og-1'] });
      expect(r.status, JSON.stringify(nom)).toBe(400);
      expect(r.json['field'], JSON.stringify(nom)).toBe('nom');
    }
  });
});

describe('the buyer site checks her list’s name with the service’s own pattern', () => {
  it('the two patterns are the same text and the same flags', async () => {
    const service = await import('../src/wishlist-core.js');
    const site = await import('../../../apps/buyer-pwa/src/vitrine/liste.js');
    expect(site.NOM_LISTE.source).toBe(service.NOM_LISTE.source);
    expect(site.NOM_LISTE.flags).toBe(service.NOM_LISTE.flags);
  });
});
