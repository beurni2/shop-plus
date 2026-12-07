import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TUILES_CACHE_S } from '../src/tuiles';
import { OPS_SECRET } from './seance';

/**
 * ═══ EVERY ANSWER LEAVES NEVER-CACHE, UNLESS IT NAMES ITS OWN ═══
 *
 * Her contacts, her codes, her account, the founder's lists: no answer of
 * this Worker may sit in a browser's or a phone's cache. So every answer that
 * names no Cache-Control leaves with `private, no-store` — every route, every
 * method, every refusal, and the router's own 404. Three answers name their
 * own and keep it: health (`no-store`), the map tiles (public, a day) and the
 * media (public, content-versioned).
 *
 * Walked on the REAL combined Worker (Miniflare), every durable object bound,
 * over EVERY template of the Worker's own route table, read from its source so
 * a route added later is walked too. Every outbound fetch lands on a scripted
 * tile host; the offer service is a stand-in that knows nothing. Nothing of the
 * Worker is stubbed.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'jamais-en-cache-'));
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9, 9]);
const JAMAIS = 'private, no-store';

/** The templates whose answers name their own Cache-Control. */
const SIENS = new Set(['/health', '/tiles/:z/:x/:y', '/media/*']);

/** The Worker's own route table, as its source declares it. */
function routesDuWorker(): string[] {
  const src = readFileSync('worker/index.ts', 'utf8');
  const debut = src.indexOf('const ROUTES: readonly string[] = [');
  expect(debut, 'the route table is where the walk reads it').toBeGreaterThanOrEqual(0);
  const corps = src.slice(debut, src.indexOf('];', debut));
  return [...corps.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
}

const VALEURS: Record<string, string> = {
  z: '17', x: '65432', y: '32109.png', slug: 'boutique-0001', storefrontId: 'sf-0001', pid: 'pv-1', variant: 'v1',
  listingId: 'lst-0001', liste: 'liste-0001', quoteId: 'q-0001', orderId: 'ord-personne-0001', groupId: `grp-${'0'.repeat(40)}`,
};
function chemin(modele: string): string {
  return modele
    .split('/')
    .map((s) => (s === '*' ? 'x/photo.jpg' : s.startsWith(':') ? (VALEURS[s.slice(1)] ?? 'x') : s))
    .join('/');
}

const METHODES = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: {
    STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO', ORDER: 'OrderDO',
    DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', LADDER: 'BuyerLadderDO', COMPTES: 'ResellerAccountsDO',
    ATTRIBUTION_LOCK: 'AttributionLockDO', WISHLIST: 'WishlistDO', DLQ: 'DeadLetterDO', PAYMENT_GROUP: 'PaymentGroupDO',
    COMPTES_CLIENTES: 'BuyerAccountsDO',
  },
  r2Buckets: ['BUCKET'],
  durableObjectsPersist: persist,
  bindings: {
    CHECKOUT_OPS_SECRET: OPS_SECRET,
    PAYMENT_WEBHOOK_SECRET: 'test-payment-webhook-secret-jc01',
    FULFILLMENT_WRITE_SECRET: 'test-fulfillment-write-secret-jc01',
  },
  serviceBindings: {
    OFFER: async () => Response.json({ service: 'offer-service', status: 'not_found' }, { status: 404 }),
  },
  outboundService: async () =>
    new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=3600' } }),
});

beforeAll(async () => {
  await mf.ready;
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

async function demander(methode: string, path: string): Promise<{ status: number; cache: string | null }> {
  const corps = methode === 'POST' || methode === 'PUT' || methode === 'PATCH';
  const res = await mf.dispatchFetch(`http://c${path}`, {
    method: methode,
    ...(corps ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}),
  });
  await res.arrayBuffer();
  return { status: res.status, cache: res.headers.get('cache-control') };
}

describe('every answer leaves never-cache unless it names its own', () => {
  it('every template of the route table, under every method, and a path no route knows', async () => {
    const routes = routesDuWorker();
    expect(routes.length, 'the walk read the whole table').toBeGreaterThan(70);
    for (const r of ['/health', '/tiles/:z/:x/:y', '/media/*', '/checkout/dispatch', '/buyer/profile']) expect(routes).toContain(r);

    const ecarts: string[] = [];
    for (const modele of [...routes, '/pas-une-route/du-tout']) {
      for (const methode of METHODES) {
        const { status, cache } = await demander(methode, chemin(modele));
        const attendu = SIENS.has(modele) ? cache !== null : cache === JAMAIS;
        if (!attendu) ecarts.push(`${methode} ${modele} → ${String(status)} ${String(cache)}`);
      }
    }
    expect(ecarts).toEqual([]);
  }, 120_000);

  it('an answer that names its own keeps it: health stays no-store, a tile stays public', async () => {
    expect(await demander('GET', '/health')).toEqual({ status: 200, cache: 'no-store' });
    expect(await demander('GET', chemin('/tiles/:z/:x/:y'))).toEqual({ status: 200, cache: `public, max-age=${String(TUILES_CACHE_S)}` });
  });

  it('the service run outside the Worker leaves through the same rule', async () => {
    const service = (await import('../src/index')).default;
    const res = await service.fetch(new Request('http://c/pas-une-route/du-tout'));
    expect(res.headers.get('cache-control')).toBe(JAMAIS);
    expect((await service.fetch(new Request('http://c/health'))).headers.get('cache-control')).toBe('no-store');
  });
});
