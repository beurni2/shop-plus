import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The Worker's main module exports what the runtime starts — its classes and
 * its handler — and nothing else: a plain value among its exports stops the
 * Worker from starting (workerd: « Incorrect type for map entry … not of type
 * 'function or ExportedHandler' »). So the page size the founder's pages and
 * the dispatch index's walk share lives with the index, and the main module
 * imports it.
 */
const sansCommentaires = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const source = (f: string): string => sansCommentaires(readFileSync(new URL(`../worker/${f}`, import.meta.url), 'utf8'));

describe('the page size the founder’s pages and the index’s walk share', () => {
  it('lives with the index, is imported by the Worker’s main module, and is never one of the Worker’s exports', () => {
    const principal = source('index.ts');
    const exportations = principal.match(/\bexport\b[^;]*;/g) ?? [];
    expect(exportations.some((e) => /\bOrderDO\b/.test(e)), 'the export statements were found').toBe(true);
    expect(exportations.filter((e) => /\bPAGE_DISPATCH\b/.test(e))).toEqual([]);
    expect(principal).toMatch(/import\s*\{[^}]*\bPAGE_DISPATCH\b[^}]*\}\s*from\s*'\.\/dispatch-index-do\.js'/);

    const registre = source('dispatch-index-do.ts');
    expect(registre).toMatch(/^export const PAGE_DISPATCH = 40;$/m);
    expect(registre, 'the index imports nothing from the Worker’s main module').not.toMatch(/from\s*'\.\/index(\.js)?'/);
  });
});
