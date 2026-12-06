import { describe, expect, it } from 'vitest';
import { DeadLetterDO } from '../worker/dead-letter-do';

/**
 * THE PARKED-POISON BOOK FREES A SLOT ITS INDEX STILL NAMES: an
 * acknowledgement that removed the entry and stopped before the index was
 * written leaves an id the book counts and cannot show. Acknowledging that id
 * again frees its slot, instead of answering « unknown » for ever while the
 * book stays one slot fuller than what it holds.
 *
 * The real runtime cannot stop an acknowledgement between its two writes, so
 * this is driven here: the book itself, its real routes, over an in-memory
 * storage. THE ONE STAND-IN, AND ITS BOUNDS: that storage. It keeps values as
 * a Durable Object keeps them (a copy per read and write), and on demand it
 * fails the next write of the index, once — the stop between the two writes.
 * It decides nothing the book decides.
 */

const INDEX = 'parked-index';

function livre() {
  const lignes = new Map<string, unknown>();
  let indexEnPanne = false;
  const storage = {
    get: async (k: string) => structuredClone(lignes.get(k)),
    put: async (k: string | Record<string, unknown>, v?: unknown) => {
      const ecrits = typeof k === 'string' ? { [k]: v } : k;
      if (indexEnPanne && INDEX in ecrits) {
        indexEnPanne = false;
        throw new Error('stopped before the index was written');
      }
      for (const [cle, valeur] of Object.entries(ecrits)) lignes.set(cle, structuredClone(valeur));
    },
    delete: async (k: string) => lignes.delete(k),
  };
  const objet = new DeadLetterDO({ storage } as never);
  const poste = (chemin: string, corps: unknown) =>
    objet.fetch(new Request(`https://do${chemin}`, { method: 'POST', body: JSON.stringify(corps) }));
  const lire = async () =>
    (await (await objet.fetch(new Request('https://do/entry/parked'))).json()) as {
      entries: { parkId: string }[];
      held: number;
      acknowledged: { parkId: string }[];
    };
  return { poste, lire, arreterLIndex: () => (indexEnPanne = true) };
}

const parquer = (raw: string) => ({ raw, reason: 'not_json', correlationId: 'corr-dlq', sha256Hex: 'a'.repeat(64) });

describe('an acknowledgement stopped between its two writes', () => {
  it('acknowledging the same id again frees the slot its index still names', async () => {
    const b = livre();
    expect((await b.poste('/entry/park', parquer('{"torn":'))).status).toBe(200);
    expect((await b.poste('/entry/park', parquer('{"torn-again":'))).status).toBe(200);

    b.arreterLIndex();
    await expect(b.poste('/entry/acknowledge', { parkId: 'dlq-1' })).rejects.toThrow();
    const coupe = await b.lire();
    expect({ held: coupe.held, entries: coupe.entries.map((e) => e.parkId) }, 'the index still names the id the entry left').toEqual({
      held: 2,
      entries: ['dlq-2'],
    });

    const encore = await b.poste('/entry/acknowledge', { parkId: 'dlq-1' });
    expect(encore.status).toBe(200);
    expect(await encore.json()).toEqual({ ok: true, acknowledged: 'dlq-1', at: expect.any(String) });
    const apres = await b.lire();
    expect({ held: apres.held, entries: apres.entries.map((e) => e.parkId) }, 'the slot is free: the index follows the entries').toEqual({
      held: 1,
      entries: ['dlq-2'],
    });

    // Nothing else moves: an id never parked, and the one just freed, are still unknown.
    for (const parkId of ['dlq-9', 'dlq-1']) {
      const r = await b.poste('/entry/acknowledge', { parkId });
      expect([r.status, await r.json()]).toEqual([404, { ok: false, reason: 'unknown_park_id' }]);
    }
    // The other entry is acknowledged as before, its digest kept.
    const autre = await b.poste('/entry/acknowledge', { parkId: 'dlq-2' });
    expect(await autre.json()).toEqual({ ok: true, acknowledged: 'dlq-2', sha256Hex: 'a'.repeat(64), at: expect.any(String) });
    expect((await b.lire()).held).toBe(0);
  });
});
