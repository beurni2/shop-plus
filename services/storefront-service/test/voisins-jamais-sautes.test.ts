import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as voisins from './bundle-voisin';

/**
 * ═══ A CROSSING TEST NEVER SKIPS UNDER CI ═══
 *
 * A test that needs a file from another app's clone (Séra, Boutik+) skips on
 * a laptop without that clone, with the reason in its title; under CI it
 * never skips, and its first use FAILS with a message naming the file it
 * needed. One place holds that rule, `bundle-voisin.ts`: `voisin` for a
 * neighbour's Worker bundle, `fichierVoisin` for any other file of its clone.
 *
 * Asked here: the rule itself (both helpers, under CI and off it, absent and
 * present), and every source file of this repository — none but
 * `bundle-voisin.ts` finds a clone on its own, and every file that skips on
 * a neighbour's reason also calls that neighbour's first-use check.
 */

const ICI = dirname(fileURLToPath(import.meta.url));
const RACINE = resolve(ICI, '../../..');
const SAUTES = new Set(['node_modules', 'dist', 'dist-worker', 'coverage', 'test-results', 'playwright-report']);
const SOURCES = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;

function fichiers(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || SAUTES.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...fichiers(p));
    else if (SOURCES.test(e.name)) out.push(p);
  }
  return out;
}

const ciAvant = process.env['CI'];
const ouverts: string[] = [];
afterEach(() => {
  if (ciAvant === undefined) delete process.env['CI'];
  else process.env['CI'] = ciAvant;
  delete process.env['BOUTIK_PLUS_REPO_ESSAI'];
  for (const d of ouverts.splice(0)) rmSync(d, { recursive: true, force: true });
});
const vide = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'voisin-absent-'));
  ouverts.push(d);
  return d;
};

describe('the rule: off CI a missing neighbour skips with its reason, under CI it fails naming the file', () => {
  it('a neighbour Worker bundle (voisin)', () => {
    const racine = vide();
    process.env['BOUTIK_PLUS_REPO_ESSAI'] = racine;
    const options = { depot: 'boutik-plus', env: 'BOUTIK_PLUS_REPO_ESSAI', service: 'services/offer-service', dist: 'dist/worker/worker.mjs', rebuild: 'x' };
    const attendu = join(racine, 'services/offer-service/dist/worker/worker.mjs');

    process.env['CI'] = '';
    const portable = voisins.voisin(options);
    expect(portable.raisonSaut, 'off CI: skipped, the reason names the file').toContain(attendu);
    expect(portable.titre('t')).toContain('SAUTÉ');

    process.env['CI'] = 'true';
    const ci = voisins.voisin(options);
    expect(ci.raisonSaut, 'under CI: never skipped').toBeNull();
    expect(() => ci.exigerAJour(), 'under CI: its first use fails, naming the file').toThrow(attendu);
  });

  it('any other file of a neighbour clone (fichierVoisin)', () => {
    const fichierVoisin = (voisins as Record<string, unknown>)['fichierVoisin'] as
      | ((o: { depot: string; env: string; chemin: string }) => { fichier: string; raisonSaut: string | null; exiger(): void; titre(t: string): string })
      | undefined;
    expect(typeof fichierVoisin, 'bundle-voisin.ts exports fichierVoisin').toBe('function');
    if (fichierVoisin === undefined) return;
    const racine = vide();
    process.env['BOUTIK_PLUS_REPO_ESSAI'] = racine;
    const options = { depot: 'boutik-plus', env: 'BOUTIK_PLUS_REPO_ESSAI', chemin: 'apps/supplier-app/src/operations/dispatch-service.ts' };
    const attendu = join(racine, options.chemin);

    process.env['CI'] = '';
    const portable = fichierVoisin(options);
    expect(portable.fichier).toBe(attendu);
    expect(portable.raisonSaut, 'off CI: skipped, the reason names the file').toContain(attendu);
    expect(portable.titre('t')).toContain('SAUTÉ');

    process.env['CI'] = 'true';
    const ci = fichierVoisin(options);
    expect(ci.raisonSaut, 'under CI: never skipped').toBeNull();
    expect(() => ci.exiger(), 'under CI: its first use fails, naming the file').toThrow(attendu);

    mkdirSync(dirname(attendu), { recursive: true });
    writeFileSync(attendu, '// present\n');
    process.env['CI'] = '';
    const present = fichierVoisin(options);
    expect(present.raisonSaut, 'present: nothing skips').toBeNull();
    expect(() => present.exiger()).not.toThrow();
  });
});

describe('every file of this repository keeps the rule', () => {
  const tous = fichiers(RACINE);
  const lus = tous.map((p) => ({ p: relative(RACINE, p), texte: readFileSync(p, 'utf8') }));

  it('the scan read the repository (a scan that read nothing proves nothing)', () => {
    expect(lus.length).toBeGreaterThan(100);
    expect(lus.map((f) => f.p)).toContain('services/storefront-service/test/bundle-voisin.ts');
  });

  it('no file but bundle-voisin.ts finds a neighbour clone on its own', () => {
    // bundle-voisin.ts reads the variable it is handed and the clone's name it
    // is handed, so neither name stands written in it; any file where one does
    // finds a clone on its own.
    const PAR_SA_VARIABLE = /process\.env\s*(?:\[\s*['"`](?:SERA_REPO|BOUTIK_PLUS_REPO)['"`]\s*\]|\.(?:SERA_REPO|BOUTIK_PLUS_REPO)\b)/;
    const PAR_SON_CHEMIN = /['"`](?:\.\.\/)+(?:sera|boutik-plus)\b/;
    const fautifs = lus.filter((f) => PAR_SA_VARIABLE.test(f.texte) || PAR_SON_CHEMIN.test(f.texte)).map((f) => f.p);
    expect(fautifs).toEqual([]);
  });

  it('every file that skips on a neighbour reason also calls that neighbour first-use check', () => {
    const manques: string[] = [];
    for (const f of lus) {
      if (f.p.endsWith('test/bundle-voisin.ts')) continue;
      for (const m of f.texte.matchAll(/\b([A-Z][A-Z_]*)\.raisonSaut\b/g)) {
        const nom = m[1]!;
        if (!new RegExp(`\\b${nom}\\.(?:exigerAJour|exiger)\\(\\)`).test(f.texte)) manques.push(`${f.p}: ${nom}`);
      }
    }
    expect(manques).toEqual([]);
  });
});
