import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { centreDe, mesurerTrajets } from '../worker/trajets.js';

/**
 * TRAJETS-1 — the timer on the service's trips to its records. A stand-in
 * namespace whose objects answer after a set time, on a set clock: what is
 * proven here is the count, the clock and that nothing else moves. The same
 * figures off the real runtime are in journal.e2e and dispatch-pages.e2e.
 */
class Espace {
  // As the runtime's own, it answers only on itself: a wrapper has no private part.
  readonly #prefixe = 'id:';
  constructor(private readonly delai: (nom: string) => number, private readonly faute?: Error) {}
  idFromName(nom: string): string { return this.#prefixe + nom; }
  get(id: string): { nom: string; fetch(r: Request): Promise<Response> } {
    const { delai, faute } = this;
    return {
      nom: id.slice(3),
      fetch(): Promise<Response> {
        const nom = this.nom; // a call that lost its `this` fails here, as the runtime's would
        return new Promise((ok, non) => setTimeout(() => (faute !== undefined ? non(faute) : ok(new Response(nom))), delai(nom)));
      },
    };
  }
}
const demande = () => new Request('https://do/entry');
const lire = (ns: Espace, nom: string) => ns.get(ns.idFromName(nom)).fetch(demande());

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

describe('TRAJETS-1 — what one request’s trips to its records cost', () => {
  it('one after another: each is a trip of its own, and the waits add up', async () => {
    const { env, bilan } = mesurerTrajets({ ORDER: new Espace((n) => (n === 'a' ? 30 : 50)) });
    const course = (async () => { await lire(env.ORDER, 'a'); await lire(env.ORDER, 'b'); await lire(env.ORDER, 'a'); })();
    await vi.advanceTimersByTimeAsync(500);
    await course;
    expect(bilan()).toEqual({ objectCalls: 3, objectTrips: 3, objectMinMs: 30, objectMaxMs: 50, objectWaitMs: 110 });
  });

  it('asked together, in any book: one trip, as long as its slowest', async () => {
    const { env, bilan } = mesurerTrajets({ ORDER: new Espace(() => 30), LISTING: new Espace(() => 80) });
    const course = Promise.all([lire(env.ORDER, 'a'), lire(env.LISTING, 'b'), lire(env.ORDER, 'c')]);
    await vi.advanceTimersByTimeAsync(500);
    expect((await Promise.all((await course).map((r) => r.text())))).toEqual(['a', 'b', 'c']);
    expect(bilan()).toEqual({ objectCalls: 3, objectTrips: 1, objectMinMs: 30, objectMaxMs: 80, objectWaitMs: 80 });
  });

  it('a call that fails is counted, and its error reaches the caller unchanged', async () => {
    const faute = new Error('objet perdu');
    const { env, bilan } = mesurerTrajets({ ORDER: new Espace(() => 20, faute) });
    const issue = lire(env.ORDER, 'a').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(100);
    expect(await issue).toBe(faute);
    expect(bilan()).toMatchObject({ objectCalls: 1, objectTrips: 1, objectWaitMs: 20 });
  });

  it('a line written while other calls are still out counts their wait so far', async () => {
    const { env, bilan } = mesurerTrajets({ ORDER: new Espace(() => 20, new Error('objet perdu')), LISTING: new Espace(() => 90) });
    const course = Promise.all([lire(env.ORDER, 'a'), lire(env.LISTING, 'b')]).catch(() => bilan());
    await vi.advanceTimersByTimeAsync(500);
    expect(await course).toEqual({ objectCalls: 2, objectTrips: 1, objectMinMs: 20, objectMaxMs: 20, objectWaitMs: 20 });
    expect(bilan(), 'and once they are all back, the whole').toMatchObject({ objectMaxMs: 90, objectWaitMs: 90 });
  });

  it('every other binding is the very one the Worker was given; a request with no trip has nothing to say', () => {
    // The runtime's own service binding: any property asked of it is a callable.
    const OFFER = new Proxy({}, { get: () => () => undefined });
    const BUCKET = { get: async () => null };
    const donne = { OFFER, BUCKET, CLE: 'x', ORDER: new Espace(() => 1), WISHLIST: undefined };
    const { env, bilan } = mesurerTrajets(donne);
    expect(env.OFFER).toBe(OFFER);
    expect(env.BUCKET).toBe(BUCKET);
    expect(env.CLE).toBe('x');
    expect(env.WISHLIST).toBeUndefined();
    expect(Object.keys(env)).toEqual(Object.keys(donne));
    expect(bilan()).toEqual({});
  });

  it('two requests on one Worker each count their own', async () => {
    const donne = { ORDER: new Espace(() => 10) };
    const un = mesurerTrajets(donne);
    const deux = mesurerTrajets(donne);
    const course = Promise.all([lire(un.env.ORDER, 'a'), lire(deux.env.ORDER, 'b'), lire(deux.env.ORDER, 'c')]);
    await vi.advanceTimersByTimeAsync(100);
    await course;
    expect(un.bilan()).toMatchObject({ objectCalls: 1 });
    expect(deux.bilan()).toMatchObject({ objectCalls: 2 });
  });

  it('the data centre is written only in its three-letter form', () => {
    const avec = (cf: unknown) => centreDe(Object.assign(demande(), { cf }));
    expect(avec({ colo: 'OUA' })).toEqual({ colo: 'OUA' });
    for (const cf of [undefined, null, {}, { colo: 12 }, { colo: 'oua' }, { colo: 'Rue 12.34' }]) expect(avec(cf)).toEqual({});
  });
});
