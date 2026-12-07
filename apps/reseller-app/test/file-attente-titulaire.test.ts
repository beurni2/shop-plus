import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileAttente, type QueueEntry, type QueueStore, type Verdict } from '../src/offline/queue';

/**
 * ONE PHONE, MORE THAN ONE RESELLER — the outbox's owner rules, proven by
 * execution over a REAL on-disk file (a fresh `ouvrir` is a cold boot).
 *
 * Each entry carries the account it was made under; the file shows and sends
 * its titulaire's entries only; the account the phone knows at launch adopts
 * the entries no account owns; nobody signed in holds everything; a closed
 * file sends and writes nothing more, even mid-pass.
 */

const dirs: string[] = [];
function storeSur(path: string): QueueStore {
  return {
    async read() {
      return existsSync(path) ? readFileSync(path, 'utf8') : null;
    },
    async write(data) {
      writeFileSync(path, data);
    },
    async garder(data) {
      writeFileSync(`${path}.perdu-${Date.now()}`, data);
    },
  };
}
function disque(): { store: QueueStore; path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'fa-tit-'));
  dirs.push(dir);
  const path = join(dir, 'file-attente.v1.json');
  return { store: storeSur(path), path };
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const AWA = { compte: 'rs-7777' } as const;
const BINTOU = { compte: 'rs-8888' } as const;
const surDisque = (path: string): QueueEntry[] => (JSON.parse(readFileSync(path, 'utf8')) as { entries: QueueEntry[] }).entries;
const livre = async (): Promise<Verdict> => ({ kind: 'delivered' });

describe('her entries are hers', () => {
  it('an entry is stamped with the account it was made under, and the next reseller sees and sends none of it', async () => {
    const { store, path } = disque();
    const awa = await FileAttente.ouvrir(store, { titulaire: AWA });
    await awa.deposer('listing.publish', 'pv-pagne', { markup: 2500 });
    expect(surDisque(path).map((e) => [e.pid, e.compte])).toEqual([['pv-pagne', 'rs-7777']]);

    const bintou = await FileAttente.ouvrir(storeSur(path), { titulaire: BINTOU });
    expect(bintou.tout()).toEqual([]);
    expect(bintou.enAttente()).toEqual([]);
    const envoyes: string[] = [];
    const bilan = await bintou.rejouer(async (e) => { envoyes.push(e.pid); return { kind: 'delivered' }; });
    expect(envoyes).toEqual([]);
    expect(bilan).toMatchObject({ livres: 0, restants: 0, arret: 'aucun' });
    // Her own word on the same product does not replace Awa's.
    await bintou.deposer('listing.publish', 'pv-pagne', { markup: 500 });
    await bintou.abandonner('pv-pagne');
    expect(surDisque(path).map((e) => [e.pid, e.compte, e.payload['markup']])).toEqual([['pv-pagne', 'rs-7777', 2500]]);

    const deRetour = await FileAttente.ouvrir(storeSur(path), { titulaire: AWA });
    expect(deRetour.enAttente().map((e) => e.pid)).toEqual(['pv-pagne']);
    await deRetour.rejouer(livre);
    expect(surDisque(path)).toEqual([]);
  });

  it('the account the phone knows at launch adopts the entries no account owns; nobody signed in holds them, never sends them', async () => {
    const { path } = disque();
    writeFileSync(path, JSON.stringify({
      version: 1,
      entries: [{ name: 'listing.publish', pid: 'pv-pagne', payload: { markup: 2500 }, status: 'pending', attempts: 0, enqueuedAt: 1 }],
    }));
    const personne = await FileAttente.ouvrir(storeSur(path), { titulaire: 'personne' });
    expect(personne.tout()).toEqual([]);
    const envoyes: string[] = [];
    await personne.rejouer(async (e) => { envoyes.push(e.pid); return { kind: 'delivered' }; });
    expect(envoyes).toEqual([]);
    await expect(personne.deposer('listing.publish', 'pv-sac', {})).rejects.toThrow();
    expect(surDisque(path).map((e) => [e.pid, e.compte])).toEqual([['pv-pagne', undefined]]);

    // A login while the app runs does not adopt them: they belong to whoever was in at launch.
    personne.pour(BINTOU);
    expect(personne.tout()).toEqual([]);

    const awa = await FileAttente.ouvrir(storeSur(path), { titulaire: AWA });
    expect(surDisque(path).map((e) => [e.pid, e.compte])).toEqual([['pv-pagne', 'rs-7777']]);
    expect(awa.enAttente().map((e) => e.pid)).toEqual(['pv-pagne']);
  });

  it('with no accounts on the phone (the gate disarmed) the entries no account owns are the phone\'s, as before', async () => {
    const { store, path } = disque();
    const q = await FileAttente.ouvrir(store);
    await q.deposer('listing.publish', 'pv-pagne', {});
    expect(surDisque(path)[0]).not.toHaveProperty('compte');
    expect(q.enAttente().map((e) => e.pid)).toEqual(['pv-pagne']);
  });
});

describe('a closed file', () => {
  it('her session ends while one of her changes is still being written and a pass waits behind it: the pass sends nothing', async () => {
    const { path } = disque();
    const base = storeSur(path);
    let tenir = false;
    let lacher!: () => void;
    const retenue = new Promise<void>((r) => { lacher = r; });
    let commencee!: () => void;
    const enCours = new Promise<void>((r) => { commencee = r; });
    const store: QueueStore = {
      ...base,
      write: async (data) => {
        if (tenir) {
          commencee();
          await retenue;
        }
        await base.write(data);
      },
    };
    const q = await FileAttente.ouvrir(store, { titulaire: AWA });
    await q.deposer('listing.publish', 'pv-pagne', {});
    tenir = true;
    const ecriture = q.deposer('listing.publish', 'pv-sac', {});
    await enCours;
    const envoyes: string[] = [];
    const passe = q.rejouer(async (e) => { envoyes.push(e.pid); return { kind: 'delivered' }; });
    const fermee = q.fermer();
    lacher();
    await ecriture;
    await fermee;
    await passe;
    expect(envoyes, 'nothing leaves once her session ended').toEqual([]);
  });

  it('her session ends while a send is on its way: once it lands, nothing more leaves and nothing is written', async () => {
    const { store, path } = disque();
    const q = await FileAttente.ouvrir(store, { titulaire: AWA });
    await q.deposer('listing.publish', 'pv-pagne', {});
    await q.deposer('storefront.identity', '__boutique__', { patch: { bio: 'Awa' } });
    const avant = readFileSync(path, 'utf8');
    let lacher!: () => void;
    const retenue = new Promise<void>((r) => { lacher = r; });
    let parti!: () => void;
    const enRoute = new Promise<void>((r) => { parti = r; });
    const envoyes: string[] = [];
    const passe = q.rejouer(async (e) => {
      envoyes.push(e.pid);
      if (e.pid === 'pv-pagne') {
        parti();
        await retenue;
      }
      return { kind: 'delivered' };
    });
    await enRoute;
    await q.fermer();
    lacher();
    const bilan = await passe;
    expect(envoyes, 'only the send already on its way').toEqual(['pv-pagne']);
    expect(bilan.arret).toBe('stockage');
    expect(readFileSync(path, 'utf8'), 'the closed file wrote nothing').toBe(avant);
    expect(q.tout()).toEqual([]);
    await expect(q.deposer('listing.publish', 'pv-sac', {})).rejects.toThrow();
    q.pour(AWA);
    expect(q.tout(), 'a closed file stays closed').toEqual([]);
  });
});
