import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { deserialize, serialize } from 'node:v8';

/**
 * ═══ LISTES-PAGES-1 — AN OBJECT'S OWN STORAGE, read and written where it lives ═══
 *
 * Miniflare persists each Durable Object in one SQLite file (`_cf_KV`: the key
 * as TEXT, the value as the runtime's v8 serialization — the same format the
 * runtime reads back). Two things here can only be done there:
 *   · put a book in a state no request can manufacture — rows that share one
 *     millisecond, or ten thousand to a million rows in seconds;
 *   · ask the book what it HOLDS, rather than what a route answers.
 *
 * WRITE ONLY WHILE NO MINIFLARE HOLDS THE OBJECT: the runtime keeps its own
 * copy of what it has read, so a write under a live object is a write it may
 * never see. Every helper below opens the file, does one thing, and closes it.
 */

const fichiers = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? fichiers(p) : [p];
  });

/** The one SQLite file of the object `id` (its hex) of class `classe`. */
export function fichierDe(persist: string, classe: string, id: string): string {
  const trouves = fichiers(persist).filter((f) => f.includes(classe) && f.endsWith(`${id}.sqlite`));
  if (trouves.length !== 1) throw new Error(`fichierDe: ${trouves.length} files for ${classe}/${id} under ${persist}`);
  return trouves[0]!;
}

function ouvrir<T>(fichier: string, faire: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(fichier);
  try {
    return faire(db);
  } finally {
    db.close();
  }
}

const avecPrefixe = 'substr(key, 1, length(?)) = ?';

/** Every key under a prefix, in the book's own key order. */
export function cles(fichier: string, prefixe: string): string[] {
  return ouvrir(fichier, (db) =>
    (db.prepare(`SELECT key FROM _cf_KV WHERE ${avecPrefixe} ORDER BY key`).all(prefixe, prefixe) as { key: string }[]).map((r) => r.key),
  );
}

export function valeur<T>(fichier: string, cle: string): T | undefined {
  return ouvrir(fichier, (db) => {
    const r = db.prepare('SELECT value FROM _cf_KV WHERE key = ?').get(cle) as { value: Uint8Array } | undefined;
    return r === undefined ? undefined : (deserialize(Buffer.from(r.value)) as T);
  });
}

/** Write entries in ONE transaction (insert or replace). */
export function ecrire(fichier: string, entrees: Iterable<readonly [string, unknown]>): void {
  ouvrir(fichier, (db) => {
    db.exec('BEGIN');
    const ins = db.prepare('INSERT OR REPLACE INTO _cf_KV (key, value) VALUES (?, ?)');
    for (const [k, v] of entrees) ins.run(k, serialize(v));
    db.exec('COMMIT');
  });
}

/** Erase every key under each prefix. */
export function effacer(fichier: string, prefixes: readonly string[]): void {
  ouvrir(fichier, (db) => {
    for (const p of prefixes) db.prepare(`DELETE FROM _cf_KV WHERE ${avecPrefixe}`).run(p, p);
  });
}

/* ───────────────────────── the dispatch index's shapes ───────────────────────── */

export interface LigneRegistre {
  readonly orderId: string;
  readonly firstSeenAt: string;
}

/** The first-wins record by order id — the shape every index stored before this slice. */
export const PAR_ID = 'dispatch:';
/** The newest-first page key: the clock, then the order id. */
export const PAR_DATE = 'parDate:';
/** The receipt of the one-time indexing of the rows stored before. */
export const RECU_REGISTRE = 'rangement:parDate';

/** The rows exactly as an index held them BEFORE this slice: by id only, no receipt. */
export function etatAvant(rows: readonly LigneRegistre[]): [string, unknown][] {
  return rows.map((r) => [`${PAR_ID}${r.orderId}`, { orderId: r.orderId, firstSeenAt: r.firstSeenAt }]);
}

/** The rows as an index holds them AFTER its one indexing: both keys, and the finished receipt. */
export function etatRange(rows: readonly LigneRegistre[]): [string, unknown][] {
  return [
    ...etatAvant(rows),
    ...rows.map((r): [string, unknown] => [`${PAR_DATE}${r.firstSeenAt}|${r.orderId}`, { orderId: r.orderId, firstSeenAt: r.firstSeenAt }]),
    [RECU_REGISTRE, { lignes: rows.length, fin: '2026-12-03T00:00:00.000Z' }],
  ];
}

/**
 * THE ORDER THE INDEX ANSWERED BEFORE THIS SLICE — its page function, kept
 * here verbatim as the reference every new answer is held to: sort every row
 * (`firstSeenAt` desc, then `orderId` desc), cut after the cursor by
 * COMPARISON, mint `next` from the page's last row. The index no longer sorts
 * anything; what it answers must still equal this, byte for byte.
 */
export function pageDeReference(
  rows: readonly LigneRegistre[],
  limit: number | undefined,
  apres: { seen: string; id: string } | undefined,
): { orders: { orderId: string; firstSeenAt: string }[]; next?: string } {
  const tri = [...rows].sort((a, b) =>
    a.firstSeenAt === b.firstSeenAt
      ? a.orderId < b.orderId ? 1 : -1
      : a.firstSeenAt < b.firstSeenAt ? 1 : -1,
  );
  const debutIdx =
    apres === undefined
      ? 0
      : tri.findIndex(
          (r) => r.firstSeenAt < apres.seen || (r.firstSeenAt === apres.seen && r.orderId < apres.id),
        );
  const restant = debutIdx < 0 ? [] : tri.slice(debutIdx);
  const page = limit === undefined ? restant : restant.slice(0, limit);
  const orders = page.map((r) => ({ orderId: r.orderId, firstSeenAt: r.firstSeenAt }));
  const dernier = page[page.length - 1];
  const next =
    limit !== undefined && dernier !== undefined && page.length < restant.length
      ? `${encodeURIComponent(dernier.firstSeenAt)}|${encodeURIComponent(dernier.orderId)}`
      : undefined;
  return { orders, ...(next !== undefined ? { next } : {}) };
}

/** A `next` text read back into the comparison it names. */
export function lireCurseur(next: string): { seen: string; id: string } {
  const sep = next.indexOf('|');
  return { seen: decodeURIComponent(next.slice(0, sep)), id: decodeURIComponent(next.slice(sep + 1)) };
}

/* ───────────────────────── her feed's shapes ───────────────────────── */

export const LIGNE_VENTE = 'row:';
export const VENTE_PAR_DATE = 'vente:';
export const RECU_VENTES = 'rangement:ventes';
