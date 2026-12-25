import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleC, OPS_SECRET, seance, type Seance, boutiqueDe } from './seance';

/**
 * ═══ QUARTIER-SEUL-1 — a shop whose area is her quartier alone sells like any
 * other, on the REAL Worker ═══
 *
 * miniflare on the shipped bundle, every Durable Object real; only Boutik+'s
 * OFFER service stood in. The two apps are driven through their OWN modules
 * (imported, never re-implemented): her « Identité » form's rule and her
 * app's service create the shop and put it online; the buyer site's shop
 * reader, its reading of the city and its price module open it and order.
 *
 * The field is called « QUARTIER », so « Dassasgo » is a complete answer. The
 * city, though, is what follows the last comma, for the price and for the
 * page: alone, her quartier read as a town nobody delivers to.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'quartier-seul-'));
const PV = 'pv-qs-1';
const BASE = 'http://sf';

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: {
    STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
    ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
    RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
  },
  durableObjectsPersist: persist,
  bindings: { PAYMENT_WEBHOOK_SECRET: 'test-payment-webhook-secret-qs001', CHECKOUT_OPS_SECRET: OPS_SECRET },
  serviceBindings: {
    OFFER: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (/^\/supply-projection\/[^/]+$/.test(path)) {
        return Response.json({
          version: 1,
          asOf: new Date().toISOString(),
          value: {
            productVersionId: PV, offerVersion: 'ov-qs-1', basePrice: 10_000, resellerCommission: 1_000, available: 9,
            productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
          },
        });
      }
      return Response.json({ status: 'not_found' }, { status: 404 });
    },
  },
});

beforeAll(() => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { signal: _signal, ...reste } = init ?? {};
    return (await mf.dispatchFetch(url, reste as never)) as unknown as Response;
  }) as typeof fetch;
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function memoire(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
  };
}

interface Ouverte {
  readonly S: Seance;
  readonly id: string;
  readonly slug: string;
  /** What her shop's record holds, read back through her own app. */
  readonly garde: string;
}

/** Her shop, typed in « Identité » and put online by her app, with one article in it. */
async function ouvrir(etiquette: string, tape: string): Promise<Ouverte> {
  const { HttpStorefrontService } = await import('../../../apps/reseller-app/src/vitrine/service.js');
  const { DEFAULT_STOREFRONT, saveIdentity } = await import('../../../apps/reseller-app/src/vitrine/customize/storefront.js');
  const S = await seance(mf, etiquette);
  const B = boutiqueDe(S, 'QS');
  const forme = saveIdentity(DEFAULT_STOREFRONT, { name: 'Chez Awa', tagline: '', bio: '', zone: tape });
  if (!forme.ok) throw new Error(`her form refused « ${tape} »: ${forme.toastKey}`);
  const app = new HttpStorefrontService(BASE, async () => S.session);
  const creee = await app.create({
    commandId: `c-${etiquette}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: forme.next.name, zone: forme.next.zone, category: 'Général', correlationId: `corr-${etiquette}`,
  });
  if (!creee.ok) throw new Error(`create: ${creee.reason}`);
  const enLigne = await app.publish(B.id, `corr-${etiquette}`);
  if (!enLigne.ok) throw new Error(`publish: ${enLigne.reason}`);
  const article = await mf.dispatchFetch(`${BASE}/listings`, {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${etiquette}`, listingId: `lst-${B.id}-${PV}`, storefrontId: B.id, resellerId: S.accountId,
      productVersionId: PV, offerVersion: 'ov-qs-1', markup: 1_500, correlationId: `corr-${etiquette}`, at: new Date().toISOString(),
    }),
  });
  expect(await article.text()).toContain('"published"');
  const relue = await app.getById(B.id);
  if (!relue.ok || relue.value === undefined) throw new Error('her app could not read her shop back');
  return { S, id: B.id, slug: B.slug, garde: relue.value.zone };
}

/** Her « Identité » saved again from her app, and what her record then holds. */
async function enregistrer(boutique: Ouverte, tape: string): Promise<string> {
  const { HttpStorefrontService } = await import('../../../apps/reseller-app/src/vitrine/service.js');
  const { DEFAULT_STOREFRONT, saveIdentity } = await import('../../../apps/reseller-app/src/vitrine/customize/storefront.js');
  const forme = saveIdentity(DEFAULT_STOREFRONT, { name: 'Chez Awa', tagline: '', bio: '', zone: tape });
  if (!forme.ok) throw new Error(`her form refused « ${tape} »: ${forme.toastKey}`);
  const app = new HttpStorefrontService(BASE, async () => boutique.S.session);
  const gardee = await app.saveIdentity(boutique.id, { name: forme.next.name, zone: forme.next.zone });
  if (!gardee.ok) throw new Error(`save: ${gardee.reason}`);
  const relue = await app.getById(boutique.id);
  if (!relue.ok || relue.value === undefined) throw new Error('her app could not read her shop back');
  return relue.value.zone;
}

/** The buyer's page: her shop as it is shown, and the price asked the way the product page asks it. */
async function acheter(slug: string) {
  const { httpStorefrontPort } = await import('../../../apps/buyer-pwa/src/vitrine/profile.js');
  const port = await import('../../../apps/buyer-pwa/src/cliente/quote-port.js');
  const modele = await import('../../../apps/buyer-pwa/src/cliente/quote-model.js');
  const lue = await httpStorefrontPort(BASE).resolve(slug, { pids: [PV] });
  if (lue === undefined) throw new Error('the buyer site found no shop');
  const session = memoire();
  const prix = await modele.fetchClienteQuote(
    port.httpQuotePort(BASE),
    // `main.ts`'s own composition: her quartier, then the city read off the shop.
    { slug, pid: PV, zoneTo: `Gounghin, ${port.villeDe(lue.storefront.zone)}`, attributionResellerId: lue.storefront.resellerId },
    (intent) => port.requestKeyFor(intent, session),
    (quoteId) => port.commandIdFor(quoteId, session),
    1_500,
    (quoteId, essai) => port.orderCommandIdFor(quoteId, essai, session),
  );
  return { lieu: lue.storefront.zone, prix };
}

describe('QUARTIER-SEUL-1 — her quartier alone is a complete area', () => {
  it('« Dassasgo »: the page names the city, the price comes, the order leaves for a quartier of Ouagadougou', async () => {
    const boutique = await ouvrir('qsa', 'Dassasgo');
    expect(boutique.garde, 'what she typed stays what she typed').toBe('Dassasgo');

    const { lieu, prix } = await acheter(boutique.slug);
    if (prix.status !== 'ready') throw new Error(`price: ${JSON.stringify(prix)}`);
    expect(lieu).toBe('Dassasgo, Ouagadougou');
    expect((await prix.reserve('A')).status).toBe('reserved');
    const cree = await prix.commander('A', 0, { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'près du marché' });
    if (cree.status !== 'order') throw new Error(`order: ${JSON.stringify(cree)}`);
    // The §5.4 baseline: 10 000 + 1 500, and Séra's 1 000.
    expect(cree.order.amountPaidAtCheckout + cree.order.amountDueAtDelivery).toBe(12_500);

    // The founder's own board, not the answer: where the parcel goes.
    const tableau = (await (await mf.dispatchFetch(`${BASE}/checkout/dispatch`, { headers: cleC })).json()) as { orders?: { orderId: string; zoneTo?: string }[] };
    expect((tableau.orders ?? []).find((o) => o.orderId === cree.order.orderId)?.zoneTo).toBe('Gounghin, Ouagadougou');
  }, 120_000);

  it('« Dassasgo, Ouaga »: the city’s everyday name is the city', async () => {
    const boutique = await ouvrir('qsb', 'Dassasgo, Ouaga');
    const { lieu, prix } = await acheter(boutique.slug);
    expect(prix.status, JSON.stringify(prix)).toBe('ready');
    expect(lieu).toBe('Dassasgo, Ouagadougou');
  }, 120_000);

  it('changed later from her « Identité »: her record keeps the quartier alone, and it sells; so does what her form asks for', async () => {
    const boutique = await ouvrir('qse', 'Gounghin, Ouagadougou');
    for (const [tape, lu] of [
      ['Zogona', 'Zogona, Ouagadougou'],
      // Her form asks « Ouagadougou » at the end: without a comma too.
      ['Secteur 43, Dassasgo Ouagadougou', 'Secteur 43, Dassasgo, Ouagadougou'],
    ] as const) {
      expect(await enregistrer(boutique, tape), 'what she typed stays what she typed').toBe(tape);
      const { lieu, prix } = await acheter(boutique.slug);
      expect(prix.status, JSON.stringify(prix)).toBe('ready');
      expect(lieu).toBe(lu);
    }
  }, 120_000);

  it('a shop that names ANOTHER town stays closed, and its area never says « Ouagadougou »', async () => {
    for (const [etiquette, tape] of [['qsc', 'Secteur 22, Bobo-Dioulasso'], ['qsd', 'Bobo-Dioulasso'], ['qsf', 'Bobo secteur 22'], ['qsg', 'Abidjan']] as const) {
      const boutique = await ouvrir(etiquette, tape);
      const { lieu, prix } = await acheter(boutique.slug);
      expect(lieu).toBe(tape);
      expect(prix, tape).toMatchObject({ status: 'refused', reason: 'delivery_not_serviceable' });
    }
  }, 120_000);
});
