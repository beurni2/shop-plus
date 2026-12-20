import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SAUVEGARDE-GARDEE-1 — every road that writes her held shop goes through the
 * guard that refuses an answer older than the one on screen
 * (`adopterStorefront`). The walk in `rendu-revendeuse-vraie` drives one road
 * on screen (her phrase); this pins every call site, so a road added later
 * cannot skip the guard unseen.
 */
describe('SAUVEGARDE-GARDEE-1 — her held shop is written through the guard only', () => {
  it('the only direct writes left are the guard itself and the « no shop yet » answer', () => {
    const app = readFileSync(join(import.meta.dirname, '..', 'App.tsx'), 'utf8');
    const ecritures = [...app.matchAll(/setLiveStorefront\((.*)$/gm)].map((m) => (m[1] as string).trim());
    expect(ecritures).toEqual(['(held) =>', 'null);']);
    expect((app.match(/adopterStorefront\(/g) ?? []).length, 'CONTROL — the roads do go through the guard').toBeGreaterThan(15);
  });
});
