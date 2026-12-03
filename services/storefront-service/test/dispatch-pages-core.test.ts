import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PAR_DATE, PAR_ID, effacer, ecrire, etatRange, fichierDe, lireCurseur, pageDeReference, type LigneRegistre } from './registre-stockage';

/**
 * DISPATCH-PAGES-1 — the page under the one condition no request can
 * manufacture: rows registered on the SAME millisecond. The index mints
 * `firstSeenAt` itself, so the collisions are written into the REAL index
 * object's own storage while no Miniflare holds it (`registre-stockage.ts`),
 * and every case below is then asked of that object. It is exactly under a
 * collision that a tie-less order lets a cursor repeat or skip rows. The walk
 * is the console's own loop, verbatim: follow `next` until absent, and the
 * union must be the whole list, once.
 *
 * LISTES-PAGES-1 — the index no longer sorts anything; each answer is held to
 * the page function it used before (`pageDeReference`), kept verbatim as the
 * reference order, as well as to the literal order each case names.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'dispatch-pages-core-'));
const T = '2026-09-03T10:00:00.000Z';
const T2 = '2026-09-03T10:00:00.001Z';

const row = (orderId: string, firstSeenAt: string): LigneRegistre => ({ orderId, firstSeenAt });

/** Each case on its own index object of the same class, so no case sees another's rows. */
const CAS: Record<string, LigneRegistre[]> = {
  'un-milliseconde': [row('ord-a', T), row('ord-c', T), row('ord-e', T), row('ord-b', T), row('ord-d', T)],
  bord: [row('ord-a', T), row('ord-b', T), row('ord-x', T2)],
  melange: [row('ord-1', '2026-09-01T00:00:00.000Z'), row('ord-2', T), row('ord-3', T2)],
  'en-route': [row('ord-a', T), row('ord-b', T), row('ord-c', T2)],
  entiere: [row('ord-a', T), row('ord-b', T), row('ord-c', T2)],
  disparue: [row('ord-a', T), row('ord-c', T)],
};

const options = { modules: true, scriptPath: SCRIPT, durableObjects: { DISPATCH: 'DispatchIndexDO' }, durableObjectsPersist: persist };
let mf: Miniflare;

beforeAll(async () => {
  // Wake each object once so its storage file exists, then write its rows where they live.
  const eveil = new Miniflare(options);
  const ns = await eveil.getDurableObjectNamespace('DISPATCH');
  const ids: Record<string, string> = {};
  for (const nom of Object.keys(CAS)) {
    const r = await ns.get(ns.idFromName(nom)).fetch('https://do/register', { method: 'POST', body: JSON.stringify({ orderId: 'ord-eveil' }) });
    expect(r.status).toBe(200);
    ids[nom] = ns.idFromName(nom).toString();
  }
  await eveil.dispose();
  for (const [nom, rows] of Object.entries(CAS)) {
    const fichier = fichierDe(persist, 'DispatchIndexDO', ids[nom]!);
    effacer(fichier, [PAR_ID, PAR_DATE, 'rangement:']);
    ecrire(fichier, etatRange(rows));
  }
  mf = new Miniflare(options);
});
afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

async function liste(nom: string, limit: number | undefined, cursor?: string): Promise<{ status: number; json: Record<string, unknown> }> {
  const ns = await mf.getDurableObjectNamespace('DISPATCH');
  const q = [
    ...(limit === undefined ? [] : [`limit=${limit}`]),
    ...(cursor === undefined ? [] : [`cursor=${encodeURIComponent(cursor)}`]),
  ].join('&');
  const res = await ns.get(ns.idFromName(nom)).fetch(`https://do/list${q === '' ? '' : `?${q}`}`);
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

type Page = { orders: { orderId: string; firstSeenAt: string }[]; next?: string };

async function page(nom: string, limit: number | undefined, cursor?: string): Promise<Page> {
  const r = await liste(nom, limit, cursor);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return r.json as unknown as Page;
}

/** The console's loop on the real object: follow `next` until absent. */
async function marcher(nom: string, limit: number): Promise<string[]> {
  const vus: string[] = [];
  let cursor: string | undefined;
  for (let tours = 0; tours < 20; tours += 1) {
    const { orders, next } = await page(nom, limit, cursor);
    vus.push(...orders.map((o) => o.orderId));
    if (next === undefined) return vus;
    cursor = next;
  }
  throw new Error(`the walk did not terminate; seen so far: ${JSON.stringify(vus)}`);
}

/** The same loop on the reference order. */
function marcherReference(rows: readonly LigneRegistre[], limit: number): string[] {
  const vus: string[] = [];
  let apres: { seen: string; id: string } | undefined;
  for (let tours = 0; tours < 20; tours += 1) {
    const { orders, next } = pageDeReference(rows, limit, apres);
    vus.push(...orders.map((o) => o.orderId));
    if (next === undefined) return vus;
    apres = lireCurseur(next);
  }
  throw new Error('the reference walk did not terminate');
}

describe('the index page — a cursor over colliding clocks neither repeats nor skips', () => {
  it('five rows sharing ONE millisecond, pages of 2: the union is all five, once each, in the total order', async () => {
    const vus = await marcher('un-milliseconde', 2);
    // total order: firstSeenAt equal everywhere ⇒ orderId desc
    expect(vus).toEqual(['ord-e', 'ord-d', 'ord-c', 'ord-b', 'ord-a']);
    expect(vus).toEqual(marcherReference(CAS['un-milliseconde']!, 2));
  });

  it('a collision straddling a page BOUNDARY — the exact skip/repeat spot', async () => {
    // newest first: [x@T2, b@T, a@T] — page 1 of 2 ends INSIDE the T tie
    expect(await marcher('bord', 2)).toEqual(['ord-x', 'ord-b', 'ord-a']);
    expect(await page('bord', 2)).toEqual({ ok: true, ...pageDeReference(CAS['bord']!, 2, undefined) });
  });

  it('mixed clocks page whole: newest first across boundaries, next absent exactly at the end', async () => {
    const p1 = await page('melange', 2);
    expect(p1.orders.map((o) => o.orderId)).toEqual(['ord-3', 'ord-2']);
    expect(typeof p1.next).toBe('string');
    expect(p1).toEqual({ ok: true, ...pageDeReference(CAS['melange']!, 2, undefined) });
    const p2 = await page('melange', 2, p1.next);
    expect(p2.orders.map((o) => o.orderId)).toEqual(['ord-1']);
    expect(p2.next).toBeUndefined();
    expect(p2).toEqual({ ok: true, ...pageDeReference(CAS['melange']!, 2, lireCurseur(p1.next!)) });
  });

  it('a row registered MID-WALK lands before the cursor: nothing walked shifts, repeats, or is lost', async () => {
    const p1 = await page('en-route', 2);
    expect(p1.orders.map((o) => o.orderId)).toEqual(['ord-c', 'ord-b']);
    // a NEW order arrives between his page 1 and page 2 — through the index's own door
    const ns = await mf.getDurableObjectNamespace('DISPATCH');
    const r = await ns.get(ns.idFromName('en-route')).fetch('https://do/register', { method: 'POST', body: JSON.stringify({ orderId: 'ord-z' }) });
    expect(((await r.json()) as { status?: string }).status).toBe('registered');
    const p2 = await page('en-route', 2, p1.next);
    expect(p2.orders.map((o) => o.orderId)).toEqual(['ord-a']);
    // …and the newcomer leads the next sweep from the top
    expect((await page('en-route', 1)).orders.map((o) => o.orderId)).toEqual(['ord-z']);
  });

  it('a page as long as the list is the whole list in the same total order; no limit is refused by name', async () => {
    const p = await page('entiere', 3);
    expect(p.orders.map((o) => o.orderId)).toEqual(['ord-c', 'ord-b', 'ord-a']);
    expect(p.next).toBeUndefined();
    expect(p).toEqual({ ok: true, ...pageDeReference(CAS['entiere']!, 3, undefined) });
    // Every caller asks for a page: an index read with no limit would be the whole book.
    const sansLimite = await liste('entiere', undefined);
    expect(`${sansLimite.status} ${JSON.stringify(sansLimite.json)}`).toBe('400 {"ok":false,"reason":"malformed"}');
  });

  it('a cursor whose row is GONE still lands on the right next row (comparison, never an index)', async () => {
    const cursor = `${encodeURIComponent(T)}|${encodeURIComponent('ord-b')}`;
    const p = await page('disparue', 2, cursor);
    expect(p.orders.map((o) => o.orderId)).toEqual(['ord-a']);
    expect(p).toEqual({ ok: true, ...pageDeReference(CAS['disparue']!, 2, { seen: T, id: 'ord-b' }) });
  });
});
