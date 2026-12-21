import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ═══ WHERE THE CROSSING TESTS FIND THE OTHER APPS' WORKERS ═══
 *
 * A neighbour's Worker bundle (Séra's logistics and custody, Boutik+'s offer
 * and photo services) lives in another repository. It is looked for where
 * its env var points (SERA_REPO, BOUTIK_PLUS_REPO) or in a clone BESIDE this
 * one, which is how CI places it. The policy is Boutik+'s own
 * (apps/supplier-app/test/bundle-voisin.ts), copied as a policy, not imported:
 *
 *  · absent on a laptop: the tests SKIP, and the reason is written into their
 *    titles, so a green run never reads as « proven »;
 *  · absent under CI: nothing skips; the first use FAILS with the same reason,
 *    because a CI run that skipped them would read as proven;
 *  · present but OLDER than its own worker/ or src/: REFUSED, because a stale
 *    bundle proves a service that no longer exists.
 *
 * Each neighbour's compatibility date and flags are read from its own
 * wrangler.toml, so the Worker runs on the runtime its deploy names.
 */

const ICI = dirname(fileURLToPath(import.meta.url));

export interface Voisin {
  /** The bundle's absolute path. */
  readonly bundle: string;
  /** The reason the tests skip on this machine, or null (found, or under CI). */
  readonly raisonSaut: string | null;
  /** At first use: throws if absent or older than its source. */
  exigerAJour(): void;
  /** The title, with the reason it skipped written into it. */
  titre(t: string): string;
  /** The runtime its wrangler.toml names. */
  runtime(): { compatibilityDate: string; compatibilityFlags: string[] };
}

export function voisin(o: { depot: string; env: string; service: string; dist: string; rebuild: string }): Voisin {
  const brut = process.env[o.env];
  const racine = brut !== undefined && brut.trim() !== '' ? resolve(brut.trim()) : resolve(ICI, '../../../..', o.depot);
  const service = join(racine, o.service);
  const bundle = join(service, o.dist);
  const absent = existsSync(bundle)
    ? null
    : `pas de bundle ${o.depot} à ${bundle} (clone ${o.depot} à côté de ce dépôt ou ${o.env}, puis ${o.rebuild})`;
  const enCI = (process.env['CI'] ?? '').trim() !== '';
  const raisonSaut = enCI ? null : absent;
  return {
    bundle,
    raisonSaut,
    exigerAJour: () => {
      if (absent !== null) throw new Error(absent);
      const b = statSync(bundle).mtimeMs;
      const source = Math.max(...['worker', 'src'].map((d) => join(service, d)).filter(existsSync).map(plusRecent));
      if (source > b) {
        throw new Error(`the ${o.depot} bundle at ${bundle} is older than its source — rebuild it (${o.rebuild}) before this seam proves anything`);
      }
    },
    titre: (t) => (raisonSaut === null ? t : `${t} — SAUTÉ : ${raisonSaut}`),
    runtime: () => runtimeDe(join(service, 'wrangler.toml')),
  };
}

export interface FichierVoisin {
  /** The file's absolute path in the neighbour's clone. */
  readonly fichier: string;
  /** The reason the tests skip on this machine, or null (found, or under CI). */
  readonly raisonSaut: string | null;
  /** At first use: throws, naming the file, if it is absent. */
  exiger(): void;
  /** The title, with the reason it skipped written into it. */
  titre(t: string): string;
}

/**
 * Any other file of a neighbour's clone (its console's own port, a captured
 * answer it keeps), found where `voisin` finds a bundle and under the same
 * rule: off CI an absent file skips with its reason, under CI nothing skips
 * and the first use fails naming the file.
 */
export function fichierVoisin(o: { depot: string; env: string; chemin: string }): FichierVoisin {
  const brut = process.env[o.env];
  const racine = brut !== undefined && brut.trim() !== '' ? resolve(brut.trim()) : resolve(ICI, '../../../..', o.depot);
  const fichier = join(racine, o.chemin);
  const absent = existsSync(fichier)
    ? null
    : `pas de fichier ${o.depot} à ${fichier} (clone ${o.depot} à côté de ce dépôt ou ${o.env})`;
  const raisonSaut = (process.env['CI'] ?? '').trim() !== '' ? null : absent;
  return {
    fichier,
    raisonSaut,
    exiger: () => {
      if (absent !== null) throw new Error(absent);
    },
    titre: (t) => (raisonSaut === null ? t : `${t} — SAUTÉ : ${raisonSaut}`),
  };
}

/** The compatibility date and flags a wrangler.toml names; a missing date is a failure, never a default. */
export function runtimeDe(toml: string): { compatibilityDate: string; compatibilityFlags: string[] } {
  const texte = readFileSync(toml, 'utf8');
  const date = /^compatibility_date\s*=\s*"([^"]+)"/m.exec(texte)?.[1];
  if (date === undefined) throw new Error(`${toml} names no compatibility_date`);
  const flags = /^compatibility_flags\s*=\s*\[([^\]]*)\]/m.exec(texte)?.[1];
  return {
    compatibilityDate: date,
    compatibilityFlags: flags === undefined ? [] : [...flags.matchAll(/"([^"]+)"/g)].map((m) => m[1]!),
  };
}

function plusRecent(dir: string): number {
  let max = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    max = Math.max(max, e.isDirectory() ? plusRecent(p) : statSync(p).mtimeMs);
  }
  return max;
}

export const LOGISTIQUE = voisin({
  depot: 'sera',
  env: 'SERA_REPO',
  service: 'services/logistics-service',
  dist: 'dist-worker/worker.mjs',
  rebuild: 'pnpm --filter @sera/logistics-service bundle:worker',
});

export const GARDE = voisin({
  depot: 'sera',
  env: 'SERA_REPO',
  service: 'services/custody-service',
  dist: 'dist-worker/worker.mjs',
  rebuild: 'pnpm --filter @sera/custody-service bundle:worker',
});

export const OFFRE = voisin({
  depot: 'boutik-plus',
  env: 'BOUTIK_PLUS_REPO',
  service: 'services/offer-service',
  dist: 'dist/worker/worker.mjs',
  rebuild: 'pnpm --filter @boutik/offer-service bundle:worker',
});

/** Boutik+'s photo service: its offer service asks it to keep every photo an offer names. */
export const MEDIAS = voisin({
  depot: 'boutik-plus',
  env: 'BOUTIK_PLUS_REPO',
  service: 'services/media-service',
  dist: 'dist/worker/worker.mjs',
  rebuild: 'pnpm --filter @boutik/media-service bundle:worker',
});
