import { beforeEach, describe, expect, it } from 'vitest';
import { FileAttente, type QueueEntry, type QueueStore, type Verdict } from '../src/offline/queue';
import { expoFileAttenteStore } from '../src/offline/expoStore';
import { journalActes, refuserEcritures, resetFiles } from './doubles/expo-file-system';

/**
 * ═══ ECRANS-REVENDEUSE-1 — HER WAITING LIST ON A PHONE THAT REFUSES TO WRITE ═══
 *
 * D17 (docs/PERF-BUDGETS.md): « every queued action survives app-kill AND
 * device reboot ». Law 7: queued is pending, never done. So the list the app
 * acts on is the list her phone holds: a change is in memory only once her
 * phone has written it, and what her phone could not keep is never sent.
 *
 * The production store (`expoFileAttenteStore`) over the expo-file-system
 * double, whose full-disk hold refuses writes as the native write does (bound
 * at its definition). A fresh `ouvrir()` over the same double is a cold boot.
 * The interleaving case uses a store whose next write can be HELD, so a
 * replay's write and her tap can cross in the order a slow phone allows.
 */

const pids = (l: readonly QueueEntry[]): string[] => l.map((e) => e.pid);
const livre: Verdict = { kind: 'delivered' };
const boot = async (): Promise<FileAttente> => FileAttente.ouvrir(expoFileAttenteStore());
const ecritures = (): number => journalActes.filter((a) => a.acte === 'write').length;

beforeEach(() => resetFiles());

describe('ECRANS-REVENDEUSE-1 — a change is in her list only once her phone wrote it', () => {
  it('a refused add leaves the list as it was, in memory and on the phone', async () => {
    const q = await boot();
    await q.deposer('listing.publish', 'p1', { markup: 0 });
    refuserEcritures();
    await expect(q.deposer('listing.publish', 'p2', { markup: 0 })).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(pids(q.tout()), 'memory holds what the phone holds').toEqual(['p1']);
    expect(pids(q.enAttente())).toEqual(['p1']);
    refuserEcritures(0);
    expect(pids((await boot()).tout())).toEqual(['p1']);
  });

  it('a refused « Annuler » leaves the entry where it was', async () => {
    const q = await boot();
    await q.deposer('listing.publish', 'p1', { markup: 0 });
    refuserEcritures();
    await expect(q.abandonner('p1')).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(pids(q.enAttente()), 'still waiting, as the phone holds it').toEqual(['p1']);
    refuserEcritures(0);
    expect(pids((await boot()).tout())).toEqual(['p1']);
  });

  it('a refused intent never rides on a later write', async () => {
    const q = await boot();
    await q.deposer('listing.publish', 'p1', { markup: 0 });
    refuserEcritures(1);
    await expect(q.deposer('listing.publish', 'p2', { markup: 0 })).rejects.toMatchObject({ code: 'ENOSPC' });
    await q.deposer('listing.publish', 'p3', { markup: 0 });
    expect(pids(q.tout())).toEqual(['p1', 'p3']);
    expect(pids((await boot()).tout()), 'p2 was never kept, so it is never sent').toEqual(['p1', 'p3']);
    const envoyes: string[] = [];
    await q.rejouer(async (e) => {
      envoyes.push(e.pid);
      return livre;
    });
    expect(envoyes).toEqual(['p1', 'p3']);
  });

  it('R3 — refused on the first try, kept on the second: the intent is kept exactly once', async () => {
    const q = await boot();
    refuserEcritures(1);
    await expect(q.deposer('listing.publish', 'p1', { markup: 250 })).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(q.tout()).toEqual([]);
    await q.deposer('listing.publish', 'p1', { markup: 250 });
    expect(pids(q.enAttente())).toEqual(['p1']);
    const froid = await boot();
    expect(froid.restauree).toBe(true);
    expect(froid.tout().map((e) => [e.pid, e.payload['markup']])).toEqual([['p1', 250]]);
  });
});

describe('ECRANS-REVENDEUSE-1 — the replay on a phone that refuses to write', () => {
  it('a send that landed but could not be noted STOPS the pass, never throws, and leaves the list as the phone holds it; the next pass sends it again and it leaves once noted', async () => {
    const q = await boot();
    await q.deposer('listing.publish', 'p1', { markup: 0 });
    await q.deposer('listing.remove', 'p2', { nom: 'Sac' });
    refuserEcritures();
    const envoyes: string[] = [];
    const bilan = await q.rejouer(async (e) => {
      envoyes.push(e.pid);
      return livre;
    });
    expect(bilan).toEqual({ livres: 0, refuses: 0, restants: 2, arret: 'stockage', nonNote: 'delivered' });
    expect(envoyes, 'the pass stopped at the first send it could not note').toEqual(['p1']);
    expect(pids(q.enAttente()), 'as the phone holds it').toEqual(['p1', 'p2']);
    expect(q.dejaParti('p1'), 'this session knows the send landed').toBe(true);
    expect(q.dejaParti('p2'), 'never sent').toBe(false);

    refuserEcritures(0);
    expect(pids((await boot()).tout())).toEqual(['p1', 'p2']);
    const second = await q.rejouer(async (e) => {
      envoyes.push(e.pid);
      return livre;
    });
    expect(second).toEqual({ livres: 2, refuses: 0, restants: 0, arret: 'aucun' });
    expect(envoyes).toEqual(['p1', 'p1', 'p2']);
    expect((await boot()).tout()).toEqual([]);
    expect(q.dejaParti('p1'), 'it left the list: nothing is remembered').toBe(false);
  });

  it('a landed send the phone could not note is forgotten once she replaces it', async () => {
    const q = await boot();
    await q.deposer('listing.publish', 'p1', { markup: 0 });
    refuserEcritures();
    await q.rejouer(async () => livre);
    expect(q.dejaParti('p1')).toBe(true);
    refuserEcritures(0);
    await q.deposer('listing.publish', 'p1', { markup: 500 });
    expect(q.dejaParti('p1'), 'her new word was never sent').toBe(false);
  });

  it('a named refusal that could not be noted stops the pass too: the entry stays waiting, never « failed » in memory alone', async () => {
    const q = await boot();
    await q.deposer('listing.publish', 'p1', { markup: 0 });
    refuserEcritures();
    const bilan = await q.rejouer(async () => ({ kind: 'refused', reason: 'markup_over_cap' }));
    expect(bilan).toEqual({ livres: 0, refuses: 0, restants: 1, arret: 'stockage', nonNote: 'refused' });
    expect(q.echecs()).toEqual([]);
    expect(pids(q.enAttente())).toEqual(['p1']);
    expect(q.dejaParti('p1'), 'a refusal is not a send that landed').toBe(false);
  });

  it('a service fault that could not be noted stops the pass and is named as what it was', async () => {
    const q = await boot();
    await q.deposer('listing.publish', 'p1', { markup: 0 });
    refuserEcritures();
    const bilan = await q.rejouer(async () => ({ kind: 'fault', reason: 'http_503' }));
    expect(bilan).toEqual({ livres: 0, refuses: 0, restants: 1, arret: 'stockage', nonNote: 'fault' });
    expect(q.tout().map((e) => [e.pid, e.attempts])).toEqual([['p1', 0]]);
  });

  it('an outcome that changes nothing (no network) writes nothing — so a full phone cannot break it', async () => {
    const q = await boot();
    await q.deposer('listing.publish', 'p1', { markup: 0 });
    const avant = ecritures();
    refuserEcritures();
    const bilan = await q.rejouer(async () => ({ kind: 'unreachable' }));
    expect(bilan).toEqual({ livres: 0, refuses: 0, restants: 1, arret: 'reseau' });
    expect(ecritures(), 'no write was even tried').toBe(avant);
  });
});

/** A store whose NEXT write can be held until released — the slow phone. */
function tenu(): { store: QueueStore; tenir: () => void; lacher: () => void; tenues: () => number } {
  let disque: string | null = null;
  let aTenir = false;
  const attentes: (() => void)[] = [];
  return {
    store: {
      async read() {
        return disque;
      },
      async write(data: string) {
        if (aTenir) {
          aTenir = false;
          await new Promise<void>((r) => attentes.push(r));
        }
        disque = data;
      },
      async garder() {},
    },
    tenir: () => {
      aTenir = true;
    },
    lacher: () => {
      for (const r of attentes.splice(0)) r();
    },
    tenues: () => attentes.length,
  };
}

describe('ECRANS-REVENDEUSE-1 — a replay never sends what she cancelled or replaced while her phone was still writing it', () => {
  it('she cancels P; her phone is slow to write it; a replay starts meanwhile: P is never sent', async () => {
    const t = tenu();
    const q = await FileAttente.ouvrir(t.store);
    await q.deposer('listing.publish', 'P', { markup: 0 });
    t.tenir();
    const annule = q.abandonner('P');
    for (let i = 0; i < 50 && t.tenues() === 0; i += 1) await Promise.resolve();
    expect(t.tenues(), 'her cancel is being written').toBe(1);
    const envoyes: string[] = [];
    const passe = q.rejouer(async (e) => {
      envoyes.push(e.pid);
      return livre;
    });
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
    t.lacher();
    await annule;
    const bilan = await passe;
    expect(envoyes, 'what she cancelled never leaves').toEqual([]);
    expect(bilan).toEqual({ livres: 0, refuses: 0, restants: 0, arret: 'aucun' });
    expect((await FileAttente.ouvrir(t.store)).tout()).toEqual([]);
  });

  it('she changes the marge of P; her phone is slow to write it; a replay starts meanwhile: the OLD P is never sent, hers leaves on the next pass', async () => {
    const t = tenu();
    const q = await FileAttente.ouvrir(t.store);
    await q.deposer('listing.publish', 'P', { markup: 0 });
    t.tenir();
    const change = q.deposer('listing.publish', 'P', { markup: 500 });
    for (let i = 0; i < 50 && t.tenues() === 0; i += 1) await Promise.resolve();
    expect(t.tenues(), 'her new marge is being written').toBe(1);
    const envoyes: unknown[] = [];
    const envoyer = async (e: QueueEntry): Promise<Verdict> => {
      envoyes.push(e.payload['markup']);
      return livre;
    };
    const passe = q.rejouer(envoyer);
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
    t.lacher();
    await change;
    await passe;
    expect(envoyes, 'the marge she replaced never signs').toEqual([]);
    await q.rejouer(envoyer);
    expect(envoyes, 'hers does').toEqual([500]);
  });
});

describe('ECRANS-REVENDEUSE-1 — one change at a time: a replay writing while she taps never loses her tap', () => {
  it('the replay noting a landed send is slow; she keeps a new add meanwhile; after both, her add survives a cold boot and the landed one is gone', async () => {
    const t = tenu();
    const q = await FileAttente.ouvrir(t.store);
    await q.deposer('listing.publish', 'E', { markup: 0 });
    t.tenir();
    const passe = q.rejouer(async () => livre);
    for (let i = 0; i < 50 && t.tenues() === 0; i += 1) await Promise.resolve();
    expect(t.tenues(), 'the replay is writing').toBe(1);

    const tape = q.deposer('listing.publish', 'X', { markup: 100 });
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
    t.lacher();
    await passe;
    await tape;

    expect(pids(q.tout())).toEqual(['X']);
    const froid = await FileAttente.ouvrir(t.store);
    expect(pids(froid.tout()), 'her add survived; the landed send is gone').toEqual(['X']);
  });
});
