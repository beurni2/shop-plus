import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrderDO } from '../worker/order-do';

/**
 * A REFUNDED GIFT'S WAY BACK TO THE LISTE WAITS FOR ITS « OFFERT » MARK: the
 * lift is never sent while the mark itself is still on its way, or the mark
 * would land after it and stay on a gift that is not coming.
 *
 * The real runtime always sends the mark first in one alarm pass, and cannot
 * make the liste refuse the mark while it takes the lift, so this is driven
 * here: the order object itself, its real flush, over an in-memory storage.
 *
 * THE ONE STAND-IN, AND ITS BOUNDS: the WISHLIST namespace. It answers only
 * `POST /entry/plus-offert`, with 200 `{ ok: true, status: 'cleared' }`; any
 * other call is recorded as out of bounds and fails the test. It decides
 * nothing a liste decides.
 */

const A = 'ord-quote-00000000-0000-4000-8000-00000000000a';
const FAIT = { listeRef: 'L'.repeat(32), pid: 'pv-le-1', orderId: A };

function monde(offert: { status: string } | undefined) {
  const lignes = new Map<string, unknown>([
    ['liste-plus-offert-outbox', { status: 'pending', fact: FAIT, attempts: 0 }],
    ['order-origin', { orderId: A }],
    ...(offert !== undefined ? [['liste-offert-outbox', offert] as [string, unknown]] : []),
  ]);
  const storage = {
    get: async (k: string) => structuredClone(lignes.get(k)),
    put: async (k: string, v: unknown) => {
      lignes.set(k, structuredClone(v));
    },
  };
  const envois: { liste: string; corps: unknown }[] = [];
  const horsBornes: string[] = [];
  const env = {
    WISHLIST: {
      idFromName: (n: string) => n,
      get: (liste: string) => ({
        fetch: async (r: Request) => {
          const chemin = new URL(r.url).pathname;
          if (r.method !== 'POST' || chemin !== '/entry/plus-offert') {
            horsBornes.push(`${r.method} ${chemin}`);
            return new Response(null, { status: 500 });
          }
          envois.push({ liste, corps: JSON.parse(await r.text()) });
          return Response.json({ ok: true, status: 'cleared' });
        },
      }),
    },
  };
  const objet = new OrderDO({ storage } as never, env as never) as unknown as { flushListePlusOffertOutbox(): Promise<number> };
  return { essai: () => objet.flushListePlusOffertOutbox(), lignes, envois, horsBornes };
}

afterEach(() => vi.restoreAllMocks());

describe('a refunded gift is taken off the liste only after its mark arrived', () => {
  it('while the mark is still on its way, the lift waits: nothing is sent and the row is untouched', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const m = monde({ status: 'pending' });
    expect(await m.essai()).toBe(0);
    expect(m.envois).toEqual([]);
    expect(m.lignes.get('liste-plus-offert-outbox')).toEqual({ status: 'pending', fact: FAIT, attempts: 0 });
    expect(m.horsBornes).toEqual([]);
  });

  it('once the mark arrived, the lift is sent once, naming that pid and that order, and is done', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const m = monde({ status: 'delivered' });
    expect(await m.essai()).toBe(0);
    expect(m.envois).toEqual([{ liste: `liste:${FAIT.listeRef}`, corps: { pid: 'pv-le-1', orderId: A } }]);
    expect(m.lignes.get('liste-plus-offert-outbox')).toMatchObject({ status: 'delivered', attempts: 1 });
    expect(await m.essai()).toBe(0);
    expect(m.envois).toHaveLength(1);
    expect(m.horsBornes).toEqual([]);
  });
});
