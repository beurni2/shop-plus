import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, seance } from './seance';

/**
 * ═══ HER « À LA UNE » AND HER SECTIONS NAME ONLY PRODUCTS HER SHOP HOLDS ═══
 *
 * A save of her presentation keeps, among the products she puts « à la une »
 * and the products she files in a section, only those her shop really holds —
 * the same tidy-up removing a product from her shop already does. A product
 * she never held is never pinned on her page.
 *
 * On the REAL combined Worker; the shop's own object is asked what it holds.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'epingles-tenues-'));
const T0 = '2026-12-08T08:00:00.000Z';

const SUPPLY = [
  {
    productVersionId: 'pv-ep-1', offerVersion: 'ov-ep-1', basePrice: 10_000, resellerCommission: 1_000, available: 9,
    productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
  },
];

let mf: Miniflare;
beforeAll(() => {
  mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO' },
    durableObjectsPersist: persist,
    bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const single = /^\/supply-projection\/([^/]+)$/.exec(new URL(request.url).pathname);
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

async function poste(path: string, body: unknown, headers: Record<string, string>) {
  const res = await mf.dispatchFetch(`http://c${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, text: await res.text() };
}
async function objet(id: string): Promise<{ featuredItems?: string[]; sections?: { id: string; name: string; pids: string[] }[]; curatedItems: string[] }> {
  const ns = await mf.getDurableObjectNamespace('STOREFRONT');
  return (await (await ns.get(ns.idFromName(id)).fetch('https://do/entry')).json()) as never;
}

describe('a save pins and files only the products her shop holds', () => {
  it('a product she never held, sent « à la une » and in a section, is not kept; the one she holds is', async () => {
    const S = await seance(mf, 'epingle');
    const B = boutiqueDe(S, 'EPINGLE');
    const cree = await poste('/storefronts', {
      commandId: 'cmd-ep-1', id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Chez Awa',
      zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-ep', at: T0,
    }, S.bearer);
    expect(cree.status, cree.text).toBe(200);
    const pub = await poste('/listings', {
      commandId: 'cmd-ep-l1', listingId: `lst-${B.id}-pv-ep-1`, storefrontId: B.id, resellerId: S.accountId,
      productVersionId: 'pv-ep-1', offerVersion: 'ov-ep-1', markup: 1_500, correlationId: 'corr-ep', at: T0,
    }, S.bearer);
    expect(pub.text).toContain('"published"');
    expect((await objet(B.id)).curatedItems).toEqual(['pv-ep-1']);

    const r = await poste(`/storefronts/${B.id}/identity`, {
      patch: {
        featuredItems: ['pv-ep-1', 'pv-jamais-tenu'],
        sections: [{ id: 'sec-1', name: 'Pagnes', pids: ['pv-jamais-tenu', 'pv-ep-1'] }],
      },
    }, S.bearer);
    expect(r.status, r.text).toBe(200);

    const tenue = await objet(B.id);
    expect(tenue.featuredItems, 'only a product her shop holds is « à la une »').toEqual(['pv-ep-1']);
    expect(tenue.sections, 'only a product her shop holds is filed in a section').toEqual([
      { id: 'sec-1', name: 'Pagnes', pids: ['pv-ep-1'] },
    ]);
  });

  it('a save that names ONLY products she never held changes nothing she holds', async () => {
    const S = await seance(mf, 'epingle-seule');
    const B = boutiqueDe(S, 'EPSEULE');
    expect((await poste('/storefronts', {
      commandId: 'cmd-ep-2', id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Chez Fati',
      zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-ep2', at: T0,
    }, S.bearer)).status).toBe(200);
    const r = await poste(`/storefronts/${B.id}/identity`, { patch: { featuredItems: ['pv-jamais-tenu'] } }, S.bearer);
    expect(r.status, r.text).toBe(200);
    expect((await objet(B.id)).featuredItems ?? []).toEqual([]);
  });
});
