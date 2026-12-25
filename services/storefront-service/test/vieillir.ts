import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { deserialize, serialize } from 'node:v8';

/**
 * ═══ VIEILLIR — a persisted Miniflare world, made older ═══
 *
 * workerd's clock is the machine's: a test cannot wait thirty days. What it
 * can do is stop the world and write it back as it would stand had every
 * stored fact happened N earlier — then start it again and let the code meet
 * « now ». Every instant moves by the same N, so the world it writes is one
 * the code itself could hold, only older:
 *   · every UTC instant (`YYYY-MM-DDTHH:MM:SS[.fff]Z`) inside a stored value,
 *     however deep, inside a string (a quote's frozen bytes) or a key (a
 *     date-ordered index), and an object key that is one;
 *   · every number that is an instant in epoch milliseconds (within a year of
 *     this run — amounts and counts are nowhere near);
 *   · the object's alarm, in both places Miniflare keeps it (the object's own
 *     `_cf_METADATA` row 1 and its namespace's `_cf_ALARM`, in nanoseconds).
 * Nothing else is touched: a row with no instant keeps its stored bytes, and a
 * file with nothing to move is never opened for writing.
 *
 * Certified against itself in `vieillir.e2e.test.ts`. WRITE ONLY WHILE NO
 * MINIFLARE HOLDS THE FOLDER (the runtime keeps its own copy of what it read).
 */

export const SECONDE = 1_000;
export const MINUTE = 60_000;
export const JOUR = 86_400_000;

const INSTANT = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z/g;
const MAINTENANT = Date.now();
const BAS = MAINTENANT - 366 * JOUR;
const HAUT = MAINTENANT + 366 * JOUR;

/** Every UTC instant in a text, `ms` earlier, in the same written form. */
export function plusTotTexte(s: string, ms: number): string {
  return s.replace(INSTANT, (m) => {
    const fraction = /\.(\d+)Z$/.exec(m)?.[1];
    const secondes = Date.parse(`${m.slice(0, 19)}Z`) - ms;
    const ecrit = new Date(secondes).toISOString().slice(0, 19);
    return fraction === undefined ? `${ecrit}Z` : `${ecrit}.${fraction}Z`;
  });
}

/** A stored value with every instant in it `ms` earlier; anything else as it was. */
export function plusTot<T>(v: T, ms: number): T {
  return deplacer(v, ms) as T;
}

function deplacer(v: unknown, ms: number): unknown {
  if (typeof v === 'string') return plusTotTexte(v, ms);
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > BAS && v < HAUT ? v - ms : v;
  if (Array.isArray(v)) return v.map((x) => deplacer(x, ms));
  if (v instanceof Date) return new Date(v.getTime() - ms);
  if (v !== null && typeof v === 'object') {
    const proto = Object.getPrototypeOf(v);
    if (proto === Object.prototype || proto === null) {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [plusTotTexte(k, ms), deplacer(x, ms)]));
    }
  }
  return v;
}

export const fichiers = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? fichiers(p) : [p];
  });

const tablesDe = (db: DatabaseSync): Set<string> =>
  new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));

function avec<T>(fichier: string, lecture: boolean, faire: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(fichier, lecture ? { readOnly: true } : {});
  try {
    return faire(db);
  } finally {
    db.close();
  }
}

/** The whole persisted world `ms` earlier (a whole number of seconds). */
export function vieillir(persist: string, ms: number): void {
  if (!Number.isSafeInteger(ms) || ms < 0 || ms % SECONDE !== 0) throw new Error(`vieillir: ${ms} is not a whole number of seconds`);
  const ns = BigInt(ms) * 1_000_000n;
  for (const f of fichiers(persist).filter((x) => x.endsWith('.sqlite'))) {
    // One read-only pass decides; only a file with something to move is written.
    const plan = avec(f, true, (db) => {
      const tables = tablesDe(db);
      const lignes: { avant: string; apres: string; octets: Uint8Array }[] = [];
      if (tables.has('_cf_KV')) {
        for (const r of db.prepare('SELECT key, value FROM _cf_KV').all() as { key: string; value: Uint8Array }[]) {
          const v = deserialize(Buffer.from(r.value));
          const nv = deplacer(v, ms);
          const cle = plusTotTexte(r.key, ms);
          const meme = isDeepStrictEqual(v, nv);
          if (cle !== r.key || !meme) lignes.push({ avant: r.key, apres: cle, octets: meme ? r.value : serialize(nv) });
        }
      }
      const alarme =
        ms > 0 && tables.has('_cf_METADATA') &&
        db.prepare('SELECT 1 AS x FROM _cf_METADATA WHERE key = 1 AND value IS NOT NULL').get() !== undefined;
      const alarmes =
        ms > 0 && tables.has('_cf_ALARM') && db.prepare('SELECT 1 AS x FROM _cf_ALARM LIMIT 1').get() !== undefined;
      return { lignes, alarme, alarmes };
    });
    if (plan.lignes.length === 0 && !plan.alarme && !plan.alarmes) continue;
    avec(f, false, (db) => {
      db.exec('BEGIN');
      if (plan.lignes.length > 0) {
        const efface = db.prepare('DELETE FROM _cf_KV WHERE key = ?');
        const ecrit = db.prepare('INSERT OR REPLACE INTO _cf_KV (key, value) VALUES (?, ?)');
        for (const l of plan.lignes) if (l.apres !== l.avant) efface.run(l.avant);
        for (const l of plan.lignes) ecrit.run(l.apres, l.octets);
      }
      if (plan.alarme) db.prepare('UPDATE _cf_METADATA SET value = value - ? WHERE key = 1 AND value IS NOT NULL').run(ns);
      if (plan.alarmes) db.prepare('UPDATE _cf_ALARM SET scheduled_time = scheduled_time - ?').run(ns);
      db.exec('COMMIT');
    });
  }
}

/* ───────────────────────── what a stopped world holds ───────────────────────── */

/** Every stored key and its value, as the runtime would read it back (an object wiped whole keeps no table: empty). */
export function lireTout(fichier: string): Record<string, unknown> {
  return avec(fichier, true, (db) =>
    tablesDe(db).has('_cf_KV')
      ? Object.fromEntries(
          (db.prepare('SELECT key, value FROM _cf_KV ORDER BY key').all() as { key: string; value: Uint8Array }[]).map((r) => [
            r.key,
            deserialize(Buffer.from(r.value)),
          ]),
        )
      : {},
  );
}

/** Every stored key and its exact stored bytes. */
export function lireOctets(fichier: string): Map<string, Buffer> {
  return avec(fichier, true, (db) =>
    new Map((db.prepare('SELECT key, value FROM _cf_KV ORDER BY key').all() as { key: string; value: Uint8Array }[]).map((r) => [r.key, Buffer.from(r.value)])),
  );
}

/** The object's own alarm row (nanoseconds, as text), or null when none is set. */
export function alarmeNs(fichier: string): string | null {
  return avec(fichier, true, (db) => {
    if (!tablesDe(db).has('_cf_METADATA')) return null;
    const r = db.prepare('SELECT cast(value AS text) AS v FROM _cf_METADATA WHERE key = 1').get() as { v: string | null } | undefined;
    return r?.v ?? null;
  });
}

/** The object's alarm in epoch milliseconds, or null. */
export function alarmeMs(fichier: string): number | null {
  const v = alarmeNs(fichier);
  return v === null ? null : Number(BigInt(v) / 1_000_000n);
}

/** The namespace's alarm book for this object (nanoseconds, as text), or null. */
export function alarmeNamespaceNs(fichier: string): string | null {
  const meta = join(dirname(fichier), 'metadata.sqlite');
  if (!existsSync(meta)) return null;
  return avec(meta, true, (db) => {
    if (!tablesDe(db).has('_cf_ALARM')) return null;
    const r = db.prepare('SELECT cast(scheduled_time AS text) AS v FROM _cf_ALARM WHERE actor_id = ?').get(basename(fichier, '.sqlite')) as
      | { v: string | null }
      | undefined;
    return r?.v ?? null;
  });
}

/**
 * An object as it stood before a key and its alarm existed: the key removed,
 * no alarm in either book (the form the runtime writes for « none »).
 */
export function sansCleNiAlarme(fichier: string, cle: string): void {
  avec(fichier, false, (db) => {
    db.exec('BEGIN');
    db.prepare('DELETE FROM _cf_KV WHERE key = ?').run(cle);
    if (tablesDe(db).has('_cf_METADATA')) db.prepare('UPDATE _cf_METADATA SET value = NULL WHERE key = 1').run();
    db.exec('COMMIT');
  });
  const meta = join(dirname(fichier), 'metadata.sqlite');
  if (existsSync(meta)) {
    avec(meta, false, (db) => {
      if (tablesDe(db).has('_cf_ALARM')) db.prepare('DELETE FROM _cf_ALARM WHERE actor_id = ?').run(basename(fichier, '.sqlite'));
    });
  }
}
