import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { deserialize, serialize } from 'node:v8';

/**
 * The reseller accounts book's OWN store, asked on disk: the sqlite file
 * Miniflare keeps for the object under the persist folder (the way
 * `comptes-porte.e2e.test.ts` asks the buyer book). Reading is allowed while
 * the Worker runs; WRITING — how a record from before a rule is planted — only
 * while no Miniflare holds the folder, so the object reads it fresh on its
 * next start.
 */

const fichiers = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? fichiers(join(d, f)) : [join(d, f)]));
const texte = (k: unknown): string => Buffer.from(k as Uint8Array).toString('latin1');

/** The one sqlite file holding `account:` keys. */
export function fichierDuLivre(dossier: string): string {
  const trouves = fichiers(dossier).filter((f) => f.endsWith('.sqlite') && !f.includes('metadata')).filter((f) => {
    const db = new DatabaseSync(f, { readOnly: true });
    try {
      if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_cf_KV'").all().length === 0) return false;
      return db.prepare('SELECT key FROM _cf_KV').all().some((r) => texte((r as { key: unknown }).key).startsWith('account:'));
    } finally {
      db.close();
    }
  });
  if (trouves.length !== 1) throw new Error(`expected one reseller accounts book, found ${trouves.length}`);
  return trouves[0]!;
}

/** Every key of the book and its value, as the book wrote them. */
export function lireLivre(dossier: string): Map<string, unknown> {
  const db = new DatabaseSync(fichierDuLivre(dossier), { readOnly: true });
  try {
    const lignes = db.prepare('SELECT key, value FROM _cf_KV').all() as { key: unknown; value: Uint8Array }[];
    return new Map(lignes.map((r) => [texte(r.key), deserialize(Buffer.from(r.value)) as unknown]));
  } finally {
    db.close();
  }
}

/** Plant rows and remove keys — only while no Miniflare holds the folder. */
export function ecrireLivre(dossier: string, ecritures: Record<string, unknown>, effacer: readonly string[] = []): void {
  const db = new DatabaseSync(fichierDuLivre(dossier));
  try {
    for (const [k, v] of Object.entries(ecritures)) db.prepare('INSERT OR REPLACE INTO _cf_KV (key, value) VALUES (?, ?)').run(k, serialize(v));
    for (const k of effacer) db.prepare('DELETE FROM _cf_KV WHERE key = ?').run(k);
  } finally {
    db.close();
  }
}
