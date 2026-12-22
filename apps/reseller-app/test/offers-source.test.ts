import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpOfferSource, OFFERS_ROUTE } from '../src/vitrine/offers';

/**
 * RESELLER-AUTH-1 (AUDIT-SHOP-1 slice a2a) — the supply read rides her session
 * exactly as the storefront adapter does: an `SPS-` bearer is presented as
 * `Authorization: Bearer`, an old, retired `SP-` code is not. ACCES-ARME-2 — the
 * session is the ONLY credential: a device with no store sends none at all.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch() {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ offers: [] }) } as unknown as Response;
    }),
  );
  return calls;
}

describe('HttpOfferSource — the session on the supply read', () => {
  it('an SPS session rides as Authorization: Bearer — and nothing else — on the plural route', async () => {
    const calls = stubFetch();
    await new HttpOfferSource('https://sf.example.dev/', async () => 'SPS-AAAA-BBBB-CCCC-DDDD').list();
    expect(calls[0]!.url).toBe(`https://sf.example.dev${OFFERS_ROUTE}`);
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h['Authorization']).toBe('Bearer SPS-AAAA-BBBB-CCCC-DDDD');
    expect(Object.keys(h).sort()).toEqual(['Accept', 'Authorization']);
  });

  it('anything that is not a session (an old, retired SP- code included), no store, or a store that throws: no Authorization header — and no credential of any other name', async () => {
    const calls = stubFetch();
    await new HttpOfferSource('https://sf.example.dev', async () => 'SP-AAAA-BBBB-CCCC-DDDD').list();
    await new HttpOfferSource('https://sf.example.dev').list();
    await new HttpOfferSource('https://sf.example.dev', async () => { throw new Error('store down'); }).list();
    expect(calls).toHaveLength(3);
    for (const c of calls) expect(Object.keys(c.init.headers as Record<string, string>)).toEqual(['Accept']);
  });

  it('ACCES-ARME-2 — the offer source names no key: neither the retired env nor the retired header', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'vitrine', 'offers.ts'), 'utf8');
    expect(src).not.toMatch(/EXPO_PUBLIC_STOREFRONT_WRITE_KEY|X-Write-Key|WRITE_KEY_HEADER|writeKey/);
  });
});

/**
 * LECTURE-VRAIE-1 — « no products » is said only when Boutik+ ANSWERED with
 * none. The service always answers 200 with the list it could read, and says
 * in `diagnostic.status` whether Boutik+ was read at all (`ok`, or
 * `unconfigured` · `unreachable` · `answered` · `malformed`,
 * src/supply-collection.ts). The app used to drop that word, so a Boutik+ that
 * was slow for a moment read as an empty catalogue.
 */
describe('LECTURE-VRAIE-1 — a list the service could not read is not an empty list', () => {
  const repond = (json: unknown) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => json }) as unknown as Response));
  const lire = () => new HttpOfferSource('https://sf.example.dev', async () => 'SPS-AAAA-BBBB-CCCC-DDDD').list();

  it.each(['unconfigured', 'unreachable', 'answered', 'malformed'])('« %s »: the products could not be read', async (status) => {
    repond({ offers: [], diagnostic: { status, refusals: [] } });
    expect(await lire()).toEqual({ status: 'unavailable' });
  });

  it('« ok »: the list is the list, empty or not', async () => {
    repond({ offers: [], diagnostic: { status: 'ok', refusals: [] } });
    expect(await lire()).toEqual({ status: 'ok', offers: [] });
    repond({ offers: [{ productVersionId: 'pv-1' }], diagnostic: { status: 'ok', refusals: [] } });
    expect(await lire()).toEqual({ status: 'ok', offers: [{ productVersionId: 'pv-1' }] });
  });

  it('an answer with no diagnostic is read as the list it carries', async () => {
    repond({ offers: [] });
    expect(await lire()).toEqual({ status: 'ok', offers: [] });
  });

  it('the four words are the service’s own', () => {
    const src = readFileSync(join(__dirname, '../../../services/storefront-service/src/supply-collection.ts'), 'utf8');
    const type = /readonly status: ('ok'[^;]*);/.exec(src)?.[1] ?? '';
    expect([...type.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort()).toEqual(['answered', 'malformed', 'ok', 'unconfigured', 'unreachable']);
  });
});
