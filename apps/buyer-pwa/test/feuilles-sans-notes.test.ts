import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { describe, expect, it } from 'vitest';
import config, { feuilleSansNotes } from '../vite.config';

/**
 * FEUILLES-SANS-NOTES-1 — the order, shop and account sheets reach her phone
 * without the notes written in them, and with nothing else taken out. What the
 * browser draws from the built sheets is walked by the whole Playwright run,
 * which serves the build; the bytes saved are read by the size gate
 * (scripts/gates/pwa-payload-budget.mjs).
 */

const SHEETS = ['cliente', 'vitrine', 'compte'] as const;
const lire = (dossier: string): string => readFileSync(join(import.meta.dirname, '..', 'src', dossier, 'styles.ts'), 'utf8');

/** A second reading, written apart from the build's: walks the text and drops each note. */
function sansNotes(texte: string): string {
  let sortie = '';
  let i = 0;
  while (i < texte.length) {
    if (texte.startsWith('/*', i)) {
      const fin = texte.indexOf('*/', i + 2);
      if (fin === -1) throw new Error('a note that never closes');
      i = fin + 2;
    } else {
      sortie += texte[i];
      i += 1;
    }
  }
  return sortie;
}

describe('FEUILLES-SANS-NOTES-1 · the style sheets ship without their notes', () => {
  it.each(SHEETS)('the %s sheet loses every note, and only its notes', (dossier) => {
    const source = lire(dossier);
    const debut = source.indexOf('`');
    const fin = source.indexOf('`', debut + 1);
    const feuille = source.slice(debut + 1, fin);
    expect((feuille.match(/\/\*/g) ?? []).length, 'CONTROL: the sheet as written does carry notes').toBeGreaterThan(5);

    const bati = feuilleSansNotes(source, `src/${dossier}/styles.ts`);
    const debutBati = bati.indexOf('`');
    const finBati = bati.indexOf('`', debutBati + 1);
    expect(bati.slice(0, debutBati), 'the code around the sheet is untouched').toBe(source.slice(0, debut));
    expect(bati.slice(finBati), 'the code around the sheet is untouched').toBe(source.slice(fin));
    expect(bati.slice(debutBati + 1, finBati), 'the sheet is the same text, its notes gone').toBe(sansNotes(feuille));
    expect(bati.slice(debutBati + 1, finBati)).not.toContain('/*');
  });

  it('a note glued to a word, or holding a value hole, stops the build instead of being guessed at', () => {
    expect(() => feuilleSansNotes('export const S = `.a/* n */.b { color: red; }`;', 'x.ts')).toThrow(/no blank on each side/);
    expect(() => feuilleSansNotes('export const S = `.a { color: red; }/* n */`;', 'x.ts')).toThrow(/no blank on each side/);
    expect(() => feuilleSansNotes('export const S = `\n  /* ${x} */\n`;', 'x.ts')).toThrow(/no blank on each side/);
    expect(() => feuilleSansNotes('export const A = `a`; export const B = `b`;', 'x.ts')).toThrow(/not ONE template literal/);
  });

  it('the build runs it first, on the three sheets only', () => {
    const plugins = (config as unknown as { plugins: Plugin[] }).plugins;
    const etape = plugins.find((p) => p.name === 'feuilles-sans-notes');
    expect(etape, 'the build carries the step').toBeDefined();
    expect(plugins.indexOf(etape as Plugin), 'before any other step reads the sheet').toBe(0);
    expect(etape?.apply).toBe('build');
    expect(etape?.enforce).toBe('pre');
    const transformer = etape?.transform as (code: string, id: string) => string | null;
    const sheet = 'export const S = `\n  /* une note */\n  .a { color: red; }\n`;';
    expect(transformer(sheet, '/r/apps/buyer-pwa/src/cliente/styles.ts')).toBe('export const S = `\n  \n  .a { color: red; }\n`;');
    expect(transformer(sheet, '/r/apps/buyer-pwa/src/vitrine/styles.ts')).not.toContain('une note');
    expect(transformer(sheet, '/r/apps/buyer-pwa/src/compte/styles.ts')).not.toContain('une note');
    expect(transformer(sheet, '/r/apps/buyer-pwa/src/main.ts'), 'any other file is left as written').toBeNull();
    expect(transformer(sheet, '/r/apps/buyer-pwa/src/vitrine/entetes/styles.ts')).toBeNull();
  });
});
