import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, cleC } from './seance';
import {
  PAR_DATE, PAR_ID, RECU_REGISTRE, cles, ecrire, effacer, etatAvant, etatRange, fichierDe, lireCurseur, pageDeReference, valeur,
  type LigneRegistre,
} from './registre-stockage';

/**
 * ═══ LISTES-PAGES-1 — ONE PAGE OF THE FOUNDER'S ORDER LIST COSTS THE SAME AT ANY SIZE ═══
 *
 * On the REAL Worker (miniflare on the shipped bundle). The list behind his
 * dispatch console and his gains read is one Durable Object's book. Its page
 * used to load and sort EVERY row it held to answer forty; it now reads one
 * page in its stored order. Proven from where the book lives:
 *   · N rows written straight into its storage (10 000 and 100 000), one page
 *     read through the real Worker: the rows its storage read returned are
 *     at most limit + 1 at every N (the deterministic bound, read from the
 *     INTERNAL answer only), and its time stays within a bound;
 *   · every answer equals the page function the index used before
 *     (`pageDeReference`, kept verbatim), and the `next` text he holds is the
 *     same text — byte for byte on his own door;
 *   · the rows stored before this slice are indexed ONCE, on the first request
 *     that is not a restore call, in batches that each write their keys and
 *     the receipt together, so a wake that stops half way resumes with nothing
 *     lost or doubled; a restore call never starts it.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const NOM = 'dispatch-orders';
const LUES = 'X-Lignes-Lues';

function ouvrir(persist: string): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persist,
    bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
    serviceBindings: { OFFER: async () => Response.json({ status: 'not_found' }, { status: 404 }) },
  });
}

/** Wake the index once so its storage file exists; answer that file. */
async function eveiller(persist: string): Promise<string> {
  const m = ouvrir(persist);
  const ns = await m.getDurableObjectNamespace('DISPATCH');
  const r = await ns.get(ns.idFromName(NOM)).fetch('https://do/register', { method: 'POST', body: JSON.stringify({ orderId: 'ord-eveil' }) });
  expect(r.status).toBe(200);
  const hex = ns.idFromName(NOM).toString();
  await m.dispose();
  return fichierDe(persist, 'DispatchIndexDO', hex);
}

/** The index exactly as `entrees` says, nothing else of its rows left. */
function semer(fichier: string, entrees: [string, unknown][]): void {
  effacer(fichier, [PAR_ID, PAR_DATE, 'rangement:']);
  ecrire(fichier, entrees);
}

/** N rows, clocks one second apart and colliding in threes. */
function lignes(n: number, prefixe: string): LigneRegistre[] {
  const base = Date.parse('2026-01-01T00:00:00.000Z');
  return Array.from({ length: n }, (_, i) => ({
    orderId: `${prefixe}${String(i).padStart(8, '0')}`,
    firstSeenAt: new Date(base + Math.floor(i / 3) * 1000).toISOString(),
  }));
}

async function listeDo(m: Miniflare, limit: number | undefined, cursor?: string) {
  const ns = await m.getDurableObjectNamespace('DISPATCH');
  const q = [
    ...(limit === undefined ? [] : [`limit=${limit}`]),
    ...(cursor === undefined ? [] : [`cursor=${encodeURIComponent(cursor)}`]),
  ].join('&');
  const res = await ns.get(ns.idFromName(NOM)).fetch(`https://do/list${q === '' ? '' : `?${q}`}`);
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text) as Record<string, unknown>, lues: res.headers.get(LUES), text };
}

async function sonDoor(m: Miniflare, path: string) {
  const res = await m.dispatchFetch(`http://c${path}`, { headers: cleC });
  return { status: res.status, text: await res.text(), lues: res.headers.get(LUES) };
}

/** The console's loop on the real index: follow `next` until absent. */
async function marcherDo(m: Miniflare, limit: number): Promise<string[]> {
  const vus: string[] = [];
  let cursor: string | undefined;
  for (let tours = 0; tours < 200; tours += 1) {
    const p = await listeDo(m, limit, cursor);
    expect(p.status, p.text.slice(0, 200)).toBe(200);
    vus.push(...(p.json['orders'] as { orderId: string }[]).map((o) => o.orderId));
    if (typeof p.json['next'] !== 'string') return vus;
    cursor = p.json['next'];
  }
  throw new Error('the walk did not terminate');
}

function marcherReference(rows: readonly LigneRegistre[], limit: number): string[] {
  const vus: string[] = [];
  let apres: { seen: string; id: string } | undefined;
  for (let tours = 0; tours < 200; tours += 1) {
    const { orders, next } = pageDeReference(rows, limit, apres);
    vus.push(...orders.map((o) => o.orderId));
    if (next === undefined) return vus;
    apres = lireCurseur(next);
  }
  throw new Error('the reference walk did not terminate');
}

const reference = (rows: readonly LigneRegistre[], limit: number, cursor?: string) => ({
  ok: true,
  ...pageDeReference(rows, limit, cursor === undefined ? undefined : lireCurseur(cursor)),
});

/** His door's answer, byte for byte, when the index rows name no order that exists. */
const surSaPorte = (rows: readonly LigneRegistre[], limit: number, cursor?: string): string => {
  const { next } = pageDeReference(rows, limit, cursor === undefined ? undefined : lireCurseur(cursor));
  return JSON.stringify({ ok: true, orders: [], ...(next !== undefined ? { next } : {}) });
};

const clesAttendues = (rows: readonly LigneRegistre[]): string[] => rows.map((r) => `${PAR_DATE}${r.firstSeenAt}|${r.orderId}`).sort();

async function mediane(f: () => Promise<unknown>): Promise<number> {
  await f();
  await f();
  const t: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    const a = performance.now();
    await f();
    t.push(performance.now() - a);
  }
  t.sort((x, y) => x - y);
  return (t[3]! + t[4]!) / 2;
}

describe('R5 — one page of his order list, at 10 000 and 100 000 rows', () => {
  const persist = mkdtempSync(join(tmpdir(), 'registre-pages-'));
  let fichier = '';
  const medianes: Record<number, { page: number; porte: number }> = {};

  beforeAll(async () => {
    fichier = await eveiller(persist);
  });
  afterAll(() => {
    rmSync(persist, { recursive: true, force: true });
  });

  for (const N of [10_000, 100_000]) {
    describe(`${N} rows`, () => {
      const rows = lignes(N, 'ord-quote-');
      let m: Miniflare | undefined;
      beforeAll(() => {
        semer(fichier, etatRange(rows));
        m = ouvrir(persist);
      }, 60_000);
      afterAll(async () => {
        await m?.dispose();
      });

      it('the first page, a page from the middle, and the `next` on his own door are the ones he always got', async () => {
        expect((await listeDo(m!, 40)).json).toEqual(reference(rows, 40));
        const milieu = String(reference(rows, N / 2).next);
        expect((await listeDo(m!, 40, milieu)).json).toEqual(reference(rows, 40, milieu));
        const porte = await sonDoor(m!, '/checkout/dispatch?limit=40');
        expect(`${porte.status} ${porte.text}`).toBe(`200 ${surSaPorte(rows, 40)}`);
        expect(porte.lues, 'never the internal count on his door').toBeNull();
        const gains = await sonDoor(m!, '/checkout/gains?limit=40');
        expect(gains.status).toBe(200);
        expect(gains.lues).toBeNull();
      });

      it('the book read at most limit + 1 rows for each page, wherever it starts', async () => {
        const p1 = await listeDo(m!, 40);
        expect(p1.lues, 'the internal page says how many rows its storage read returned').not.toBeNull();
        expect(Number(p1.lues), 'one page reads at most limit + 1 rows, whatever N').toBeLessThanOrEqual(41);
        const p2 = await listeDo(m!, 40, String(reference(rows, N / 2).next));
        expect(p2.lues).not.toBeNull();
        expect(Number(p2.lues)).toBeLessThanOrEqual(41);
      });

      it('one page, timed through the real Worker', async () => {
        const ns = await m!.getDurableObjectNamespace('DISPATCH');
        const stub = ns.get(ns.idFromName(NOM));
        medianes[N] = {
          page: await mediane(async () => (await stub.fetch('https://do/list?limit=40')).text()),
          porte: await mediane(async () => (await m!.dispatchFetch('http://c/checkout/dispatch?limit=40', { headers: cleC })).text()),
        };
        console.info(`[registre-pages] N=${N}: index page ${medianes[N]!.page.toFixed(1)} ms, his door ${medianes[N]!.porte.toFixed(1)} ms (medians of 8)`);
      }, 120_000);
    });
  }

  it('the time of one page stays within a bound while the book grows tenfold', () => {
    const petit = medianes[10_000]!;
    const grand = medianes[100_000]!;
    expect(grand.page, `index page: ${petit.page.toFixed(1)} ms at 10 000, ${grand.page.toFixed(1)} ms at 100 000`).toBeLessThanOrEqual(3 * petit.page + 10);
  });
});

describe('R6 — the rows stored before are indexed once, and every page and cursor he holds reads the same', () => {
  const persist = mkdtempSync(join(tmpdir(), 'registre-rangement-'));
  const MILLE = lignes(1000, 'ord-quote-mille-');
  let fichier = '';
  let m: Miniflare | undefined;
  const demarrer = (): Miniflare => (m = ouvrir(persist));
  const arreter = async (): Promise<void> => {
    await m?.dispose();
    m = undefined;
  };

  beforeAll(async () => {
    fichier = await eveiller(persist);
  });
  afterAll(async () => {
    await arreter();
    rmSync(persist, { recursive: true, force: true });
  });

  it('a book holding only the rows stored before: the same first page and `next`, the same whole walk; afterwards one time-ordered key per row and a finished receipt', async () => {
    semer(fichier, etatAvant(MILLE));
    const mf = demarrer();
    const p1 = await listeDo(mf, 40);
    expect(p1.json).toEqual(reference(MILLE, 40));
    expect((await sonDoor(mf, '/checkout/dispatch?limit=40')).text).toBe(surSaPorte(MILLE, 40));
    expect(await marcherDo(mf, 40)).toEqual(marcherReference(MILLE, 40));
    await arreter();

    expect(cles(fichier, PAR_DATE)).toEqual(clesAttendues(MILLE));
    expect(valeur(fichier, RECU_REGISTRE)).toMatchObject({ lignes: 1000, fin: expect.any(String) });
    expect(cles(fichier, PAR_ID).length, 'the rows stored before stay where they were').toBe(1000);
  });

  it('a cursor minted before the move, by the page function the index used then, continues after it — and cursors naming no stored row land where they always did', async () => {
    semer(fichier, etatAvant(MILLE));
    const mf = demarrer();
    const avant = String(pageDeReference(MILLE, 40, lireCurseur(String(reference(MILLE, 40).next))).next);
    // The first request of this wake carries his old cursor.
    const r = await listeDo(mf, 40, avant);
    expect(r.json).toEqual(reference(MILLE, 40, avant));
    expect((await sonDoor(mf, `/checkout/dispatch?limit=40&cursor=${encodeURIComponent(avant)}`)).text).toBe(surSaPorte(MILLE, 40, avant));

    const fs = MILLE[500]!.firstSeenAt;
    const enc = encodeURIComponent;
    for (const c of [
      `${enc(fs)}|${enc('ord-quote-mille-zzzz')}`, // a clock he saw, an id after every id on it
      `${enc(fs)}|`, // that clock, no id
      `${enc(fs.slice(0, 13))}|x`, // a shorter clock
      `${enc(`${fs}9`)}|x`, // a longer clock
      '0000|rien', // before every row
      `${enc('9999')}|x`, // after every row
    ]) {
      const p = await listeDo(mf, 40, c);
      expect(p.status, c).toBe(200);
      expect(p.json, c).toEqual(reference(MILLE, 40, c));
    }
    await arreter();
  });

  it('a move stopped after three batches resumes from its receipt on the next wake: nothing lost, nothing twice', async () => {
    semer(fichier, etatAvant(MILLE));
    const parCle = [...MILLE].sort((a, b) => (a.orderId < b.orderId ? -1 : 1)); // the order of the keys stored before
    const faits = parCle.slice(0, 381);
    ecrire(fichier, [
      ...faits.map((r): [string, unknown] => [`${PAR_DATE}${r.firstSeenAt}|${r.orderId}`, { orderId: r.orderId, firstSeenAt: r.firstSeenAt }]),
      [RECU_REGISTRE, { curseur: `${PAR_ID}${faits[faits.length - 1]!.orderId}`, lignes: faits.length }],
    ]);
    const mf = demarrer();
    expect((await listeDo(mf, 40)).json).toEqual(reference(MILLE, 40));
    await arreter();

    expect(cles(fichier, PAR_DATE)).toEqual(clesAttendues(MILLE));
    expect(valeur(fichier, RECU_REGISTRE)).toMatchObject({ lignes: 1000, fin: expect.any(String) });
  });

  it('deleting the receipt makes the next wake index again: rows held under their id key only are found, and nothing doubles', async () => {
    const cinq = lignes(5, 'ord-quote-tard-').map((r, i) => ({ ...r, firstSeenAt: new Date(Date.parse('2026-06-01T00:00:00.000Z') + i).toISOString() }));
    const tous = [...MILLE, ...cinq];
    ecrire(fichier, etatAvant(cinq));
    effacer(fichier, [RECU_REGISTRE]);
    const mf = demarrer();
    const p1 = await listeDo(mf, 40);
    expect(p1.json).toEqual(reference(tous, 40));
    expect((p1.json['orders'] as { orderId: string }[]).slice(0, 5).map((o) => o.orderId)).toEqual(cinq.map((r) => r.orderId).reverse());
    await arreter();

    expect(cles(fichier, PAR_DATE)).toEqual(clesAttendues(tous));
    expect(valeur(fichier, RECU_REGISTRE)).toMatchObject({ lignes: 1005, fin: expect.any(String) });
  });

  it('a restore call never starts the move and writes nothing; the first ordinary request after a restart does; on an indexed book the round trip changes nothing', async () => {
    semer(fichier, etatAvant(MILLE));
    let mf = demarrer();
    let ns = await mf.getDurableObjectNamespace('DISPATCH');
    const regarde = await ns.get(ns.idFromName(NOM)).fetch('https://do/__restauration/regarder', { method: 'POST', body: '{}' });
    expect(regarde.status, await regarde.text()).toBe(200);
    const restaure = await ns.get(ns.idFromName(NOM)).fetch('https://do/__restauration/restaurer', { method: 'POST', body: '{}' });
    expect(`${restaure.status} ${await restaure.text()}`).toBe('501 {"ok":false,"raison":"restauration_indisponible"}');
    await arreter();
    expect(cles(fichier, PAR_DATE), 'nothing indexed by a restore call').toEqual([]);
    expect(valeur(fichier, RECU_REGISTRE)).toBeUndefined();

    mf = demarrer();
    ns = await mf.getDurableObjectNamespace('DISPATCH');
    await expect(ns.get(ns.idFromName(NOM)).fetch('https://do/__restauration/redemarrer', { method: 'POST', body: '{}' })).rejects.toThrow();
    expect((await listeDo(mf, 40)).json).toEqual(reference(MILLE, 40));
    await arreter();
    expect(cles(fichier, PAR_DATE)).toEqual(clesAttendues(MILLE));
    const recu = valeur<{ lignes: number; fin?: string }>(fichier, RECU_REGISTRE);
    expect(recu).toMatchObject({ lignes: 1000, fin: expect.any(String) });

    mf = demarrer();
    ns = await mf.getDurableObjectNamespace('DISPATCH');
    expect((await ns.get(ns.idFromName(NOM)).fetch('https://do/__restauration/regarder', { method: 'POST', body: '{}' })).status).toBe(200);
    await expect(ns.get(ns.idFromName(NOM)).fetch('https://do/__restauration/redemarrer', { method: 'POST', body: '{}' })).rejects.toThrow();
    expect((await listeDo(mf, 40)).json).toEqual(reference(MILLE, 40));
    await arreter();
    expect(cles(fichier, PAR_DATE)).toEqual(clesAttendues(MILLE));
    expect(valeur(fichier, RECU_REGISTRE), 'an indexed book is not indexed again').toEqual(recu);
  });

  it('a rewind to before the move — time keys and receipt gone — is indexed again on the next wake', async () => {
    effacer(fichier, [PAR_DATE, RECU_REGISTRE]);
    const mf = demarrer();
    expect((await listeDo(mf, 40)).json).toEqual(reference(MILLE, 40));
    await arreter();
    expect(cles(fichier, PAR_DATE)).toEqual(clesAttendues(MILLE));
    expect(valeur(fichier, RECU_REGISTRE)).toMatchObject({ lignes: 1000, fin: expect.any(String) });
  });

  it('an order registered after the move is written under both keys at once, and leads the first page', async () => {
    const mf = demarrer();
    const ns = await mf.getDurableObjectNamespace('DISPATCH');
    const r = await ns.get(ns.idFromName(NOM)).fetch('https://do/register', { method: 'POST', body: JSON.stringify({ orderId: 'ord-neuf-r6' }) });
    expect(((await r.json()) as { status?: string }).status).toBe('registered');
    const p1 = await listeDo(mf, 40);
    expect((p1.json['orders'] as { orderId: string }[])[0]?.orderId).toBe('ord-neuf-r6');
    await arreter();

    const rangee = valeur<LigneRegistre>(fichier, `${PAR_ID}ord-neuf-r6`);
    expect(rangee?.orderId).toBe('ord-neuf-r6');
    expect(cles(fichier, PAR_DATE).filter((k) => k.endsWith('|ord-neuf-r6'))).toEqual([`${PAR_DATE}${rangee!.firstSeenAt}|ord-neuf-r6`]);
    expect(valeur(fichier, `${PAR_DATE}${rangee!.firstSeenAt}|ord-neuf-r6`)).toEqual(rangee);
  });
});

describe('R6 — 100 000 rows stored before, indexed in one wake', () => {
  const persist = mkdtempSync(join(tmpdir(), 'registre-cent-mille-'));
  afterAll(() => {
    rmSync(persist, { recursive: true, force: true });
  });

  it('the first ordinary request indexes them in one wake, answers the page he always got, and leaves 100 000 time-ordered keys and a finished receipt', async () => {
    const fichier = await eveiller(persist);
    const rows = lignes(100_000, 'ord-quote-');
    semer(fichier, etatAvant(rows));
    const m = ouvrir(persist);
    try {
      const a = performance.now();
      const p1 = await listeDo(m, 40);
      const duree = performance.now() - a;
      console.info(`[registre-pages] the move of 100 000 rows and the first page: ${duree.toFixed(0)} ms in one wake`);
      expect(p1.json).toEqual(reference(rows, 40));
    } finally {
      await m.dispose();
    }
    expect(cles(fichier, PAR_DATE).length).toBe(100_000);
    expect(valeur(fichier, RECU_REGISTRE)).toMatchObject({ lignes: 100_000, fin: expect.any(String) });
  }, 180_000);
});
