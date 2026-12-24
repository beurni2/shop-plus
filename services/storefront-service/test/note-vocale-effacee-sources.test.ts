import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unstable_readConfig } from 'wrangler';
import { describe, expect, it } from 'vitest';

/**
 * NOTE-VOCALE-EFFACEE-1 — the private link to Boutik+ media and the order's
 * « do you still hold it? » door, pinned by their CALL SITES. The door has no
 * key: being unreachable from the public Worker is its whole protection, so
 * who names it is asserted on the source here, beside the behaviour the e2e
 * worlds drive against the real media Worker.
 */
const sansCommentaires = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const racine = fileURLToPath(new URL('..', import.meta.url));
const source = (f: string): string => sansCommentaires(readFileSync(join(racine, f), 'utf8'));
const fichiersTs = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? fichiersTs(p) : p.endsWith('.ts') ? [p] : [];
  });
const compte = (t: string, motif: string): number => (t.match(new RegExp(motif, 'g')) ?? []).length;
/** Where a pattern is named across the Worker's own code, comments stripped. */
function lieux(motif: string): { lieux: Record<string, number>; lus: string[] } {
  const trouves: Record<string, number> = {};
  const lus: string[] = [];
  for (const d of ['worker', 'src']) {
    for (const f of fichiersTs(join(racine, d))) {
      const nom = relative(racine, f);
      lus.push(nom);
      const n = compte(sansCommentaires(readFileSync(f, 'utf8')), motif);
      if (n > 0) trouves[nom] = n;
    }
  }
  return { lieux: trouves, lus };
}

describe('the private link to Boutik+ media and the order’s « do you still hold it? » door', () => {
  it('wrangler.toml declares one link to media’s erase entrypoint; an order and a closed gift list read that binding, and one function asks it', () => {
    const services = (unstable_readConfig({ config: join(racine, 'wrangler.toml') }).services ?? []) as { binding: string; service: string; entrypoint?: string }[];
    const liens = services.filter((s) => s.entrypoint === 'AudioEffacement');
    expect(liens).toEqual([{ binding: 'MEDIA_EFFACEMENT', service: 'media-service', entrypoint: 'AudioEffacement' }]);
    const { lieux: ou, lus } = lieux(String.raw`\benv\.MEDIA_EFFACEMENT\b`);
    expect(lus, 'the Worker’s routes were read').toContain('worker/index.ts');
    expect(ou).toEqual({ 'worker/order-do.ts': 1, 'worker/wishlist-do.ts': 1 });
    expect(lieux(String.raw`https://media/audio/efface`).lieux).toEqual({ 'worker/order-do.ts': 1 });
    expect(lieux(String.raw`\beffacerNoteChezMedia\(media, `).lieux).toEqual({ 'worker/order-do.ts': 1, 'worker/wishlist-do.ts': 1 });
  });

  it('the door is named only by the order: its door and the one function that asks it, never a route of the public Worker', () => {
    const { lieux: ou, lus } = lieux(String.raw`/entry/note-tenue\b`);
    expect(lus).toContain('worker/index.ts');
    expect(ou).toEqual({ 'worker/order-do.ts': 2 });
    const src = source('worker/order-do.ts');
    expect(src).toMatch(/request\.method === 'POST' && pathname === '\/entry\/note-tenue'/);
    expect(src).toMatch(/new Request\('https:\/\/do\/entry\/note-tenue', \{ method: 'POST'/);
  });

  it('the row is tried in the alarm with the other wires, once, and its count joins their shared re-arm', () => {
    const src = source('worker/order-do.ts');
    const alarme = src.slice(src.indexOf('async alarm(): Promise<void> {'), src.indexOf('private async nonLivre('));
    expect(compte(src, String.raw`this\.flushNoteVocaleOutbox\(\)`)).toBe(1);
    expect(alarme).toMatch(/const notePending = await this\.flushNoteVocaleOutbox\(\);/);
    expect(alarme).toMatch(/const stillPending = Math\.max\([^)]*\bnotePending\b[^)]*\);/);
  });
});

describe('her voice note reaches Boutik+ media through its private deposit door', () => {
  it('wrangler.toml binds MEDIA to media’s deposit entrypoint, and the one upload sends no write key', () => {
    const services = (unstable_readConfig({ config: join(racine, 'wrangler.toml') }).services ?? []) as { binding: string; service: string; entrypoint?: string }[];
    expect(services.filter((s) => s.binding === 'MEDIA')).toEqual([{ binding: 'MEDIA', service: 'media-service', entrypoint: 'AudioDepot' }]);
    // The call site: the one upload is the deposit door's POST, and it carries the bytes alone.
    const { lieux: ou } = lieux(String.raw`\bmedia\.fetch\(new Request\('https://media/media/audio'`);
    expect(ou).toEqual({ 'worker/order-do.ts': 1 });
    const src = source('worker/order-do.ts');
    const depot = src.slice(src.indexOf('export async function televerserNoteVocale('), src.indexOf('const ORDER_FIELDS'));
    expect(depot).toMatch(/media\.fetch\(new Request\('https:\/\/media\/media\/audio', \{\s*method: 'POST',\s*body: bytes,\s*\}\)\)/);
    expect(depot).not.toMatch(/X-Write-Key|MEDIA_WRITE_KEY/);
  });
});
