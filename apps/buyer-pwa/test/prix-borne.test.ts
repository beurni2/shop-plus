import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpPanierPort } from '../src/cliente/panier-port';
import { httpQuotePort, LECTURE_COMMANDE_TIMEOUT_MS } from '../src/cliente/quote-port';

/**
 * A PRICE ASK THAT NEVER ANSWERS IS « UNREACHABLE » AFTER THE ORDER READS' LIMIT.
 *
 * The price of one article (`/checkout/quote`) and of a basket
 * (`/checkout/group/price`) are bounded exactly like the order read and the
 * door ask beside them: an answer that has not come in twelve seconds ends
 * the ask as `unreachable` — the honest « Pas de connexion » card — never a
 * promise that stays pending with nothing on her screen to press.
 *
 * The one stand-in is `fetch`: it never answers, and gives up only when its
 * signal is aborted, as a browser's does.
 */

function filMuet(): { url: string }[] {
  const appels: { url: string }[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    appels.push({ url });
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
    });
  });
  return appels;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const INTENT = {
  slug: 'aicha-4821', pid: 'p1', paymentMode: 'FULL_PREPAY', zoneTo: 'Gounghin', attributionResellerId: 'rs-0001',
} as never;

async function attendre<T>(p: Promise<T>): Promise<{ lu: () => T | 'en attente' }> {
  let fini: T | 'en attente' = 'en attente';
  void p.then((v) => { fini = v; });
  return { lu: () => fini };
}

describe('a price ask is bounded like the order reads beside it', () => {
  it('one article: still waiting just before the limit, « unreachable » at the limit', async () => {
    vi.useFakeTimers();
    const appels = filMuet();
    const r = await attendre(httpQuotePort('http://svc/api').request(INTENT, 'rk-prix-0001-xxxxxxxxxx'));
    await vi.advanceTimersByTimeAsync(LECTURE_COMMANDE_TIMEOUT_MS - 1);
    expect(r.lu()).toBe('en attente');
    await vi.advanceTimersByTimeAsync(1);
    expect(r.lu()).toEqual({ status: 'unreachable' });
    expect(appels.map((a) => a.url)).toEqual(['http://svc/api/checkout/quote']);
  });

  it('a basket: still waiting just before the limit, « unreachable » at the limit', async () => {
    vi.useFakeTimers();
    const appels = filMuet();
    const r = await attendre(httpPanierPort('http://svc/api').prix(['quote-1', 'quote-2']));
    await vi.advanceTimersByTimeAsync(LECTURE_COMMANDE_TIMEOUT_MS - 1);
    expect(r.lu()).toBe('en attente');
    await vi.advanceTimersByTimeAsync(1);
    expect(r.lu()).toEqual({ status: 'unreachable' });
    expect(appels.map((a) => a.url)).toEqual(['http://svc/api/checkout/group/price']);
  });
});
