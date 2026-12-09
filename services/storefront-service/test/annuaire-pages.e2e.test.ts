import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, cleC, seance, type Seance } from './seance';

/**
 * ═══ THE SHOP DIRECTORY READS WHAT IT SHOWS ═══
 *
 * The founder's directory of shops answers one page at a time — forty shops,
 * the page size his dispatch pages already use for the same request budget —
 * and names the next page in the `X-Suite` header, so the body stays the bare
 * list every reader already parses. Each row carries the shop's name as the
 * shop holds it now, so a renamed shop shows its new name.
 *
 * A reseller's own list is her one shop, read from her shop alone, however
 * many shops exist: her app (its own port, below) finds her shop with one read.
 *
 * On the REAL combined Worker, 45 shops. The pages are checked against the
 * shops the test created, and her row against what her shop holds.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'annuaire-pages-'));
const N = 45;
const RENOMMEE = 7;

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO' },
  durableObjectsPersist: persist,
  bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
});

const sieges: { S: Seance; id: string; slug: string }[] = [];
beforeAll(async () => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { signal: _signal, ...reste } = init ?? {};
    return (await mf.dispatchFetch(url, reste as never)) as unknown as Response;
  }) as typeof fetch;
  for (let i = 0; i < N; i += 1) {
    const S = await seance(mf, `annuaire${i}`);
    const B = boutiqueDe(S, 'AWA');
    const r = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: S.bearer,
      body: JSON.stringify({
        commandId: `cmd-annuaire-${i}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
        name: `Chez Awa ${i}`, zone: 'Ouagadougou', category: 'Général', correlationId: `corr-annuaire-${i}`,
      }),
    });
    if (r.status !== 200) throw new Error(`setup: create ${i} answered ${r.status} ${await r.text()}`);
    sieges.push({ S, id: B.id, slug: B.slug });
  }
}, 300_000);
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

type Ligne = { id: string; slug: string; name: string; discoverable: boolean; resellerId?: string };
async function page(query = ''): Promise<{ status: number; lignes: Ligne[]; suite: string | null }> {
  const res = await mf.dispatchFetch(`http://c/storefronts${query}`, { headers: cleC });
  const corps = (await res.json().catch(() => null)) as unknown;
  return { status: res.status, lignes: Array.isArray(corps) ? (corps as Ligne[]) : [], suite: res.headers.get('X-Suite') };
}
async function toutesLesPages(): Promise<Ligne[]> {
  const lues: Ligne[] = [];
  let suite: string | null = null;
  for (let tour = 0; tour < 10; tour += 1) {
    const p = await page(suite === null ? '' : `?cursor=${encodeURIComponent(suite)}`);
    expect(p.status).toBe(200);
    lues.push(...p.lignes);
    suite = p.suite;
    if (suite === null) return lues;
  }
  throw new Error('the directory never ended');
}

describe('the founder’s directory answers one page at a time', () => {
  it('45 shops: a first page of 40 that names the next, a second page of 5 that names none — every shop once', async () => {
    const premiere = await page();
    expect(premiere.status).toBe(200);
    expect(premiere.lignes, 'the first page holds forty shops').toHaveLength(40);
    expect(premiere.suite, 'the first page names the next').not.toBeNull();
    const seconde = await page(`?cursor=${encodeURIComponent(premiere.suite!)}`);
    expect(seconde.status).toBe(200);
    expect(seconde.lignes).toHaveLength(5);
    expect(seconde.suite, 'the last page names no next page').toBeNull();
    const ids = [...premiere.lignes, ...seconde.lignes].map((l) => l.id);
    expect(new Set(ids).size, 'no shop twice').toBe(N);
    expect([...ids].sort()).toEqual(sieges.map((s) => s.id).sort());
  });

  it('a page size past forty, zero or not a number is refused by name', async () => {
    for (const q of ['?limit=41', '?limit=0', '?limit=deux']) {
      const p = await page(q);
      expect(p.status, q).toBe(400);
    }
    expect((await page('?limit=3')).lignes).toHaveLength(3);
  });

  it('a renamed shop shows its new name in the directory and in her own list', async () => {
    const elle = sieges[RENOMMEE]!;
    const r = await mf.dispatchFetch(`http://c/storefronts/${elle.id}/identity`, {
      method: 'POST', headers: elle.S.bearer, body: JSON.stringify({ patch: { name: 'Awa Pagnes' } }),
    });
    expect(r.status, await r.text()).toBe(200);
    const ligne = (await toutesLesPages()).find((l) => l.id === elle.id);
    expect(ligne?.name, 'the directory names the shop as it is now').toBe('Awa Pagnes');
    const sienne = (await (await mf.dispatchFetch('http://c/storefronts', { headers: elle.S.bearer })).json()) as Ligne[];
    expect(sienne.map((l) => l.name)).toEqual(['Awa Pagnes']);
  });
});

describe('her own list is her one shop, read from her shop alone', () => {
  it('her app’s own port finds her shop, even when it is not on the directory’s first page', async () => {
    const premiere = new Set((await page()).lignes.map((l) => l.id));
    // The ids are random, so the renamed shop may sit past the first page too; it no longer carries its first name.
    const elle = sieges.find((s, i) => i !== RENOMMEE && !premiere.has(s.id))!;
    expect(elle, 'a shop past the first page exists').toBeDefined();
    const { HttpStorefrontService } = await import('../../../apps/reseller-app/src/vitrine/service.js');
    const port = new HttpStorefrontService('http://c', async () => elle.S.session);
    const r = await port.list();
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.ok && r.value).toEqual([
      { id: elle.id, slug: elle.slug, name: `Chez Awa ${sieges.indexOf(elle)}`, discoverable: false, resellerId: elle.S.accountId },
    ]);
  });
});
