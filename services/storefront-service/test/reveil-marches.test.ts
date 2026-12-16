import { afterEach, describe, expect, it, vi } from 'vitest';
import { DispatchIndexDO, PAGE_DISPATCH } from '../worker/dispatch-index-do';
import { ResellerFeedDO } from '../worker/reseller-feed-do';

/**
 * REVEIL-2, the two long walks — the dispatch index's address walk and her
 * sales book's catch-up. Each step ends by asking the alarm for the next one.
 * Asked with `Date.now()`, that can be the very instant the running alarm fired
 * for, and such a wake never fires: the walk stops half way with nothing to say
 * so. The order object was fixed for the same rule (`prochainReveil`); these
 * walks now end their run with it too.
 *
 * The store below is the runtime's alarm as far as this test leans on it (seen
 * on workerd under Miniflare, see REVEIL-2 in `order-core.test.ts`): inside
 * alarm() the clock moves only on I/O; a set lands no earlier than that clock;
 * a wake at the instant the running alarm fired for is the one that just ran.
 * It claims nothing else about the platform.
 */
function magasin() {
  const lignes = new Map<string, unknown>();
  let alarme: number | null = null;
  let demarrage: Promise<unknown> = Promise.resolve();
  const triees = () => [...lignes.keys()].sort();
  const storage = {
    get: async (k: string | string[]) => {
      if (!Array.isArray(k)) return structuredClone(lignes.get(k));
      const m = new Map<string, unknown>();
      for (const c of k) if (lignes.has(c)) m.set(c, structuredClone(lignes.get(c)));
      return m;
    },
    put: async (k: string | Record<string, unknown>, v?: unknown) => {
      for (const [kk, vv] of Object.entries(typeof k === 'string' ? { [k]: v } : k)) lignes.set(kk, structuredClone(vv));
    },
    delete: async (k: string | string[]) => {
      let n = 0;
      for (const kk of Array.isArray(k) ? k : [k]) if (lignes.delete(kk)) n += 1;
      return Array.isArray(k) ? n : n > 0;
    },
    list: async (o: { prefix?: string; limit?: number; startAfter?: string }) => {
      const m = new Map<string, unknown>();
      for (const c of triees()) {
        if (o.prefix !== undefined && !c.startsWith(o.prefix)) continue;
        if (o.startAfter !== undefined && c <= o.startAfter) continue;
        if (o.limit !== undefined && m.size >= o.limit) break;
        m.set(c, structuredClone(lignes.get(c)));
      }
      return m;
    },
    getAlarm: async () => alarme,
    setAlarm: async (t: number) => {
      alarme = Math.max(t, Date.now());
    },
  };
  const state = {
    storage,
    blockConcurrencyWhile: (f: () => Promise<unknown>) => (demarrage = f()),
  };
  return {
    lignes,
    state,
    pret: () => demarrage,
    /** One alarm run at `instant`, the clock held still for all of it; the wake that will fire after it, or null. */
    async tourner(alarm: () => Promise<void>, instant: number): Promise<number | null> {
      alarme = null; // at the start of a run the running alarm reads as none
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(instant);
      try {
        await alarm();
      } finally {
        vi.useRealTimers();
      }
      return alarme !== null && alarme <= instant ? null : alarme;
    },
  };
}

/** The order books, answering each step's ask; every order asked is noted. */
function commandes(corps: unknown) {
  const demandees: string[] = [];
  const ns = {
    idFromName: (n: string) => n,
    get: (id: string) => ({
      fetch: async () => {
        demandees.push(id);
        return Response.json(corps);
      },
    }),
  };
  return { ns, demandees };
}

const INSTANT = Date.parse('2026-12-16T02:00:00.000Z');

afterEach(() => {
  vi.useRealTimers();
});

describe('REVEIL-2 — the dispatch index\'s address walk keeps walking', () => {
  it('a step that leaves orders to walk asks a wake that fires, with the clock still for the whole run', async () => {
    const m = magasin();
    for (let i = 0; i < PAGE_DISPATCH + 3; i += 1) {
      const orderId = `ord-${String(i).padStart(3, '0')}`;
      const firstSeenAt = new Date(Date.parse('2026-12-01T00:00:00.000Z') + i * 1000).toISOString();
      m.lignes.set(`parDate:${firstSeenAt}|${orderId}`, { orderId, firstSeenAt });
    }
    const { ns, demandees } = commandes({ ok: true });
    const o = new DispatchIndexDO(m.state as never, { ORDER: ns as never });

    const suivant = await m.tourner(() => o.alarm(), INSTANT);
    expect({ demandees: demandees.length, reveilApres: suivant !== null && suivant > INSTANT }).toEqual({
      demandees: PAGE_DISPATCH,
      reveilApres: true,
    });

    // …and the wake it asked walks the rest, then stops asking.
    const fin = await m.tourner(() => o.alarm(), suivant!);
    expect({ demandees: demandees.length, encore: fin }).toEqual({ demandees: PAGE_DISPATCH + 3, encore: null });
  });
});

describe('REVEIL-2 — her sales book\'s catch-up keeps walking', () => {
  it('a batch that leaves rows to ask asks a wake that fires, with the clock still for the whole run', async () => {
    const m = magasin();
    const { ns, demandees } = commandes({ ok: true, exists: true, livree: false });
    for (let i = 0; i < 3; i += 1) {
      m.lignes.set(`row:rs-reveil:ord-${i}`, { orderId: `ord-${i}`, at: '2026-12-01T00:00:00.000Z' });
    }
    const o = new ResellerFeedDO(m.state as never, { ORDER: ns as never, RATTRAPAGE_LOT: '2' });
    await m.pret();

    const suivant = await m.tourner(() => o.alarm(), INSTANT);
    expect({ demandees: demandees.length, reveilApres: suivant !== null && suivant > INSTANT }).toEqual({
      demandees: 2,
      reveilApres: true,
    });

    const fin = await m.tourner(() => o.alarm(), suivant!);
    expect({ demandees: demandees.length, encore: fin }).toEqual({ demandees: 3, encore: null });
  });
});
