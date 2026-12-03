import { afterEach, describe, expect, it, vi } from 'vitest';
import { FEED_TOTAL_MS, HttpResellerFeed, PAGES_MAX } from '../src/sales/feed-service';

/**
 * LISTES-PAGES-1 — her port's page walk at its boundary, over a scripted
 * `fetch`: what it does with an answer the Worker never gives, a refusal on a
 * later page, and its ceiling. The walk on the mounted App is
 * `rendu-listes-pages.test.tsx`; the real Worker's pages are certified in
 * `services/storefront-service/test/listes-pages.e2e.test.ts`.
 */

const VENTE = { orderId: 'ord-1', state: 'confirmed', createdAt: '2026-12-01T10:00:00.000Z', resellerNet: 2_500, productVersionId: 'pv-1', zoneTo: '' };
const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
  vi.useRealTimers();
});

/** Each call answers `repondre(n)` (n counts from 1); every URL asked is kept. */
function script(repondre: (n: number) => Response): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url));
    return repondre(urls.length);
  }) as unknown as typeof fetch;
  return urls;
}
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

/** As `script`, each answer arriving `ms` after it is asked (fake timers drive the clock). */
function scriptLent(ms: number, repondre: (n: number) => Response): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url));
    const n = urls.length;
    await new Promise((r) => setTimeout(r, ms));
    return repondre(n);
  }) as unknown as typeof fetch;
  return urls;
}

describe('her sales port — every page, whole or nothing', () => {
  for (const next of [42, '', null, ['x']]) {
    it(`a \`next\` that is not a non-empty text (${JSON.stringify(next)}) is a malformed answer, never sent back as a cursor`, async () => {
      const urls = script(() => json({ ok: true, ventes: [VENTE], incomplet: false, next }));
      expect(await new HttpResellerFeed('https://api.example').mesVentes('SPS-x')).toEqual({ ok: false, reason: 'malformed' });
      expect(urls.length).toBe(1);
    });
  }

  it('a refusal on a later page is the one refusal: nothing read before it is shown', async () => {
    const urls = script((n) => (n === 1 ? json({ ok: true, ventes: [VENTE], incomplet: false, next: 'a|b' }) : json({ error: 'unauthorized' }, 401)));
    expect(await new HttpResellerFeed('https://api.example').mesVentes('SPS-x')).toEqual({ ok: false, reason: 'unauthorized' });
    expect(urls).toEqual(['https://api.example/reseller/ventes?suite=1', 'https://api.example/reseller/ventes?suite=1&cursor=a%7Cb']);
  });

  it(`stops at ${PAGES_MAX} pages with more after them, and says how many sales it holds`, async () => {
    const urls = script((n) => json({ ok: true, ventes: [{ ...VENTE, orderId: `ord-${n}` }], incomplet: false, next: `c|${n}` }));
    const res = await new HttpResellerFeed('https://api.example').mesVentes('SPS-x');
    expect(res).toMatchObject({ ok: true, incomplet: false, plafond: PAGES_MAX });
    expect(res.ok && res.ventes.length).toBe(PAGES_MAX);
    expect(urls.length, 'not one page more').toBe(PAGES_MAX);
  });

  it(`pages of 7 s: the walk stops at its ${FEED_TOTAL_MS / 1000} s budget with the sales it holds — her most recent — and asks no page after it`, async () => {
    vi.useFakeTimers();
    const urls = scriptLent(7_000, (n) => json({ ok: true, ventes: [{ ...VENTE, orderId: `ord-${n}` }], incomplet: false, next: `c|${n}` }));
    const lecture = new HttpResellerFeed('https://api.example').mesVentes('SPS-x');
    // Long enough for a walk of every page, so a walk that ignored the budget would end too — and be counted.
    await vi.advanceTimersByTimeAsync(PAGES_MAX * 7_000 + 1_000);
    const res = await lecture;
    // Pages asked at 0, 7, 14, 21 and 28 s; at 35 s the budget is spent.
    expect(res).toEqual({ ok: true, ventes: expect.any(Array), incomplet: false, plafond: 5 });
    expect(res.ok && res.ventes.map((v) => v.orderId)).toEqual(['ord-1', 'ord-2', 'ord-3', 'ord-4', 'ord-5']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(urls.length, 'not one page after the budget').toBe(5);
  });

  it('pages of 1 s: a walk inside the budget is unchanged — it reads to the page ceiling', async () => {
    vi.useFakeTimers();
    const urls = scriptLent(1_000, (n) => json({ ok: true, ventes: [{ ...VENTE, orderId: `ord-${n}` }], incomplet: false, next: `c|${n}` }));
    const lecture = new HttpResellerFeed('https://api.example').mesVentes('SPS-x');
    await vi.advanceTimersByTimeAsync(PAGES_MAX * 1_000 + 1_000);
    const res = await lecture;
    expect(res).toMatchObject({ ok: true, incomplet: false, plafond: PAGES_MAX });
    expect(urls.length).toBe(PAGES_MAX);
  });

  it('a read that ends on its own carries no ceiling', async () => {
    script((n) => json({ ok: true, ventes: [{ ...VENTE, orderId: `ord-${n}` }], incomplet: false, ...(n < 3 ? { next: `c|${n}` } : {}) }));
    const res = await new HttpResellerFeed('https://api.example').mesVentes('SPS-x');
    expect(res).toEqual({ ok: true, ventes: expect.any(Array), incomplet: false });
    expect(res.ok && res.ventes.length).toBe(3);
  });
});
