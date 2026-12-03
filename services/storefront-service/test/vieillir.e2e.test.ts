import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fichierDe } from './registre-stockage';
import { JOUR, MINUTE, alarmeNamespaceNs, alarmeNs, fichiers, lireOctets, vieillir } from './vieillir';

/**
 * ═══ VIEILLIR, CERTIFIED AGAINST ITSELF ═══
 *
 * The adresse-30-jours suite moves a whole persisted world back in time with
 * `vieillir`; everything it proves rests on that helper doing exactly that and
 * nothing more. So it is held here to three facts, on a real workerd object
 * whose rows hold every form an instant takes in this Worker's storage (a
 * value, a value without milliseconds, an epoch-millisecond number, a key, an
 * object key, an instant inside a JSON string) beside rows that hold none:
 *   · aged by 0, every database and write-ahead log is byte-identical;
 *   · aged by N, every instant it changed is exactly N earlier — the
 *     expectations below are written from the clock, never from the helper —
 *     and the alarm too, in both books;
 *   · aged by N, no other byte changed: every row without an instant keeps its
 *     stored bytes, no row appears or vanishes but the renamed key.
 * Then the runtime itself reads the aged world back and its alarm rings.
 */

const SCRIPT = `
export class Bac {
  constructor(state) { this.state = state; }
  async fetch(request) {
    const u = new URL(request.url);
    if (u.pathname === '/remplir') {
      const { valeurs, alarme } = await request.json();
      for (const [k, v] of valeurs) await this.state.storage.put(k, v);
      await this.state.storage.put('octets', new Uint8Array([1, 2, 3, 250]));
      await this.state.storage.setAlarm(alarme);
      return Response.json({ ok: true });
    }
    const tout = await this.state.storage.list();
    return Response.json({
      valeurs: Object.fromEntries([...tout].map(([k, v]) => [k, v instanceof Uint8Array ? Array.from(v) : v])),
      alarme: await this.state.storage.getAlarm(),
    });
  }
  async alarm() { await this.state.storage.put('sonne', true); }
}
export default { fetch(request, env) { return env.BAC.get(env.BAC.idFromName('bac')).fetch(request); } };`;

const persist = mkdtempSync(join(tmpdir(), 'vieillir-'));
const monde = () => new Miniflare({ modules: true, script: SCRIPT, durableObjects: { BAC: 'Bac' }, durableObjectsPersist: persist });

/** The clock, to the second; every instant below is written from it. */
const T = Math.floor(Date.now() / 1000) * 1000;
const iso = (ms: number): string => new Date(ms).toISOString();
const isoSansMs = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;
const N = JOUR + MINUTE;
const LOIN = 4_102_444_800_000;

const valeursA = (d: number): [string, unknown][] => [
  ['instant', iso(T + 123 - d)],
  ['sans-ms', isoSansMs(T - d)],
  ['rangee', { quand: iso(T - d), liste: [iso(T + 1000 - d), 'texte'], montant: 12_500, ms: T - d, petit: 42, loin: LOIN, [iso(T - d)]: 'cle-instant' }],
  ['octets-json', JSON.stringify({ expiry: iso(T + 900_000 - d), id: 'q-1', montant: 11_500 })],
  [`parDate:${iso(T - d)}|ord-1`, { orderId: 'ord-1', firstSeenAt: iso(T - d) }],
  ['jour-seul', '2026-12-03'],
  ['empreinte', 'f'.repeat(64)],
  ['rien', 'aucun instant ici'],
];
const AVEC_INSTANT = new Set(['instant', 'sans-ms', 'rangee', 'octets-json']);
const ALARME = T + JOUR;

let fichier = '';
/**
 * Every stored byte: the databases and their write-ahead logs. The `-shm`
 * file is left out on purpose — it is SQLite's shared-memory index, holds no
 * stored data, and any reader (the runtime included) rewrites it on open.
 */
const empreintes = (): Map<string, string> =>
  new Map(
    fichiers(persist)
      .filter((f) => !f.endsWith('-shm'))
      .map((f) => [f, createHash('sha256').update(readFileSync(f)).digest('hex')]),
  );

beforeAll(async () => {
  const mf = monde();
  const ok = await mf.dispatchFetch('http://x/remplir', { method: 'POST', body: JSON.stringify({ valeurs: valeursA(0), alarme: ALARME }) });
  expect(ok.status).toBe(200);
  const hex = (await mf.getDurableObjectNamespace('BAC')).idFromName('bac').toString();
  await mf.dispose();
  fichier = fichierDe(persist, 'Bac', hex);
}, 60_000);

afterAll(() => rmSync(persist, { recursive: true, force: true }));

describe('vieillir — the aging helper the 30-day suite rests on', () => {
  it('aged by 0: every database and write-ahead log of the stopped world is byte-identical', () => {
    const avant = empreintes();
    expect([...avant.keys()].some((f) => f.endsWith('-wal')), 'the world still holds a write-ahead log').toBe(true);
    vieillir(persist, 0);
    expect(empreintes()).toEqual(avant);
  });

  it('aged by N: each instant exactly N earlier, the alarm in both books too, and no other byte changed', () => {
    const avant = lireOctets(fichier);
    const alarmeAvant = alarmeNs(fichier);
    const livreAvant = alarmeNamespaceNs(fichier);
    expect(alarmeAvant, 'the object holds its alarm').toBe(String(BigInt(ALARME) * 1_000_000n));
    expect(livreAvant).not.toBeNull();

    vieillir(persist, N);
    const apres = lireOctets(fichier);

    const attendu = new Map(valeursA(N));
    attendu.set('octets', new Uint8Array([1, 2, 3, 250]));
    expect([...apres.keys()].sort(), 'the one renamed key, nothing else added or lost').toEqual([...attendu.keys()].sort());
    for (const [cle, octets] of apres) {
      if (AVEC_INSTANT.has(cle) || cle.startsWith('parDate:')) {
        expect(deserialize(octets), cle).toEqual(attendu.get(cle));
      } else {
        expect(octets.equals(avant.get(cle)!), `${cle}: its stored bytes are untouched`).toBe(true);
      }
    }
    expect(alarmeNs(fichier)).toBe(String(BigInt(alarmeAvant!) - BigInt(N) * 1_000_000n));
    expect(alarmeNamespaceNs(fichier)).toBe(String(BigInt(livreAvant!) - BigInt(N) * 1_000_000n));
  });

  it('the runtime reads the aged world back, and the alarm now past rings on restart', async () => {
    const mf = monde();
    try {
      let lu = (await (await mf.dispatchFetch('http://x/lire')).json()) as { valeurs: Record<string, unknown>; alarme: number | null };
      const fin = Date.now() + 10_000;
      while (lu.valeurs['sonne'] !== true && Date.now() < fin) {
        await new Promise((r) => setTimeout(r, 100));
        lu = (await (await mf.dispatchFetch('http://x/lire')).json()) as typeof lu;
      }
      expect(lu.valeurs).toEqual({ ...Object.fromEntries(valeursA(N)), octets: [1, 2, 3, 250], sonne: true });
      expect(lu.alarme).toBeNull();
    } finally {
      await mf.dispose();
    }
  }, 60_000);
});
