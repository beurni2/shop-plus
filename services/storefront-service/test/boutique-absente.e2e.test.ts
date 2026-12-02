import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, seance, type Boutique, type Seance } from './seance';

/**
 * ═══ « CRÉEZ D'ABORD VOTRE BOUTIQUE » REACHES THE RESELLER WITH NO SHOP ═══
 *
 * Founder ruling 2026-08-11, « no boutique, no publication »: a publish with
 * no shop behind it is refused, and her app tells her the step that is hers —
 * create her boutique first. Her shop's id is hers by construction
 * (`sf-{the digits of her rs- account}`), so when the shop she names is her
 * OWN id and it does not exist yet, the answer is `409 storefront_absent`,
 * the word her app turns into that sentence. Any other id keeps the one mute
 * `404 not_found`: whether someone else's shop exists is never told.
 *
 * The real combined Worker under Miniflare. Each refusal is asked of the
 * book afterwards: no listing was born, no shop was made.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'boutique-absente-'));
const T0 = '2026-12-02T08:00:00.000Z';
const PV = 'pv-ba-1';

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO' },
  durableObjectsPersist: persist,
  bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
  serviceBindings: {
    OFFER: async (request: Request) => {
      if (/^\/supply-projection\/[^/]+$/.test(new URL(request.url).pathname)) {
        return Response.json({
          version: 1,
          asOf: new Date().toISOString(),
          value: {
            productVersionId: PV, offerVersion: 'ov-ba-1', basePrice: 10_000, resellerCommission: 1_000, available: 9,
            productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
          },
        });
      }
      return Response.json({ status: 'not_found' }, { status: 404 });
    },
  },
});

afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}
async function appel(path: string, init: RequestInit = {}): Promise<{ status: number; text: string; json: Record<string, unknown> }> {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
/** « Ajouter à ma vitrine », as her app sends it. */
const publier = (s: Seance, storefrontId: string, n: string, entetes: Record<string, string> = s.bearer) =>
  appel('/listings', {
    method: 'POST', headers: entetes,
    body: JSON.stringify({
      commandId: `cmd-ba-${n}`, listingId: `lst-${storefrontId}-${PV}`, storefrontId, resellerId: s.accountId,
      productVersionId: PV, offerVersion: 'ov-ba-1', markup: 1_500, correlationId: `corr-ba-${n}`, at: T0,
    }),
  });
/** THE BOOK: nothing was born behind a refusal — no listing under the id she named, no shop under hers. */
async function rienNe(s: Seance, n: string, storefrontId: string): Promise<void> {
  expect((await appel(`/listings/lst-${storefrontId}-${PV}`, { headers: s.bearer })).status, 'no listing was born').toBe(404);
  const ns = await mf.getDurableObjectNamespace('STOREFRONT');
  expect((await ns.get(ns.idFromName(storefrontId)).fetch('https://do/entry')).status, 'no shop was made').toBe(404);
}

let Elle!: Seance;
let SaBoutique!: Boutique;
let Voisine!: Seance;
let BVoisine!: Boutique;
let SansBoutique!: Seance;

beforeAll(async () => {
  Elle = await seance(mf, 'ba');
  SaBoutique = boutiqueDe(Elle, 'BA');
  Voisine = await seance(mf, 'bavoisine');
  BVoisine = boutiqueDe(Voisine, 'BAVOISINE');
  const cree = await appel('/storefronts', {
    method: 'POST', headers: Voisine.bearer,
    body: JSON.stringify({ commandId: 'cmd-ba-voisine', id: BVoisine.id, resellerId: Voisine.accountId, shortCode: BVoisine.shortCode, name: 'Boutique voisine', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-ba-voisine', at: T0 }),
  });
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.status} ${cree.text}`);
  SansBoutique = await seance(mf, 'basans');
}, 120_000);

describe('a reseller with no shop is told to create it first', () => {
  it('her own shop id, not created yet: 409 storefront_absent, and nothing is born', async () => {
    const r = await publier(Elle, SaBoutique.id, '1');
    expect(r.status, r.text).toBe(409);
    expect(r.json).toEqual({ error: 'storefront_absent' });
    await rienNe(Elle, '1', SaBoutique.id);
  });

  it('control · another reseller\'s shop that exists is still the mute 404, and nothing is born', async () => {
    const r = await publier(Elle, BVoisine.id, '2');
    expect(r.status, r.text).toBe(404);
    expect(r.json).toEqual({ error: 'not_found' });
    expect((await appel(`/listings/lst-${BVoisine.id}-${PV}`, { headers: Elle.bearer })).status).toBe(404);
  });

  it('control · another reseller\'s own id that has no shop yet is the same mute 404: no one learns whether it exists', async () => {
    const sonId = boutiqueDe(SansBoutique, 'BASANS').id;
    const r = await publier(Elle, sonId, '3');
    expect(r.status, r.text).toBe(404);
    expect(r.json).toEqual({ error: 'not_found' });
    await rienNe(Elle, '3', sonId);
    // …the very answer an id that is nobody's gets
    const personne = await publier(Elle, 'sf-jamais-creee', '4');
    expect(personne.status).toBe(404);
    expect(personne.text).toBe(r.text);
  });

  it('control · no session is still 401', async () => {
    const r = await publier(Elle, SaBoutique.id, '5', { 'Content-Type': 'application/json' });
    expect(r.status, r.text).toBe(401);
  });

  it('control · once her shop exists, the same publish goes through', async () => {
    const cree = await appel('/storefronts', {
      method: 'POST', headers: Elle.bearer,
      body: JSON.stringify({ commandId: 'cmd-ba-elle', id: SaBoutique.id, resellerId: Elle.accountId, shortCode: SaBoutique.shortCode, name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-ba-elle', at: T0 }),
    });
    expect(cree.status, cree.text).toBe(200);
    const r = await publier(Elle, SaBoutique.id, '6');
    expect(r.status, r.text).toBe(200);
    expect(r.json['status']).toBe('published');
  });
});
