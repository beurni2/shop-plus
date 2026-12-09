import { describe, expect, it } from 'vitest';
import router, { StorefrontDO } from '../worker/storefront-do';

/**
 * THE DIRECTORY READ STAYS UNDER THE REQUEST BUDGET, HOWEVER MANY SHOPS EXIST.
 *
 * The platform refuses a request past fifty subrequests. The directory used to
 * read its index and then EVERY shop, one subrequest each, so it died for good
 * past about fifty shops. A page now reads the index and at most forty shops.
 *
 * The shop router and the shop object are the real ones; the one stand-in is
 * the object namespace, held in memory. It counts every call into a shop
 * object and, like the platform, throws past its budget. It decides nothing.
 */

function espace(budget = Infinity) {
  const objets = new Map<string, StorefrontDO>();
  let appels = 0;
  let plafond = budget;
  const ns = {
    idFromName: (nom: string) => ({ nom }),
    get: (id: { nom: string }) => ({
      fetch: async (req: Request) => {
        appels += 1;
        if (appels > plafond) throw new Error('Too many subrequests');
        let o = objets.get(id.nom);
        if (o === undefined) {
          const m = new Map<string, unknown>();
          const storage = {
            get: async (k: string) => structuredClone(m.get(k)),
            put: async (k: string, v: unknown) => void m.set(k, structuredClone(v)),
            delete: async (k: string) => m.delete(k),
          };
          o = new StorefrontDO({ storage } as never, {} as never);
          objets.set(id.nom, o);
        }
        return o.fetch(req);
      },
    }),
  };
  return { env: { STOREFRONT: ns }, appels: () => appels, remettre: (b: number) => { appels = 0; plafond = b; } };
}

describe('the directory read and the request budget', () => {
  it('60 shops, a budget of 50: the first page answers within it — the index and forty shops', async () => {
    const e = espace();
    for (let i = 0; i < 60; i += 1) {
      const d = String(1000 + i);
      const r = await router.fetch(new Request('https://x/storefronts', {
        method: 'POST',
        body: JSON.stringify({
          commandId: `c-${d}`, id: `sf-${d}`, resellerId: `rs-${d}`, shortCode: `AWA-${d}`,
          name: `Chez Awa ${d}`, zone: 'Ouagadougou', category: 'Général', correlationId: `k-${d}`,
        }),
      }), e.env as never);
      expect(r.status).toBe(200);
    }
    e.remettre(50);
    const res = await router.fetch(new Request('https://x/storefronts'), e.env as never);
    expect(res.status).toBe(200);
    expect(((await res.json()) as unknown[]).length).toBe(40);
    expect(e.appels(), 'one index read and one read per shop on the page').toBeLessThanOrEqual(41);
    expect(res.headers.get('X-Suite')).not.toBeNull();
  });
});
