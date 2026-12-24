import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * scripts/compat proves, by hand before a deploy, that a shop written by the old
 * release still opens under the new one: it needs two builds of two commits. On
 * ONE build it proves nothing about age, but it shows the two scripts still do
 * what they say: a rule that moves under them is seen the day it moves.
 */

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const lance = async (script: string, dossier: string): Promise<string> =>
  (await promisify(execFile)(process.execPath, [`scripts/compat/${script}`, dossier], { cwd: REPO })).stdout;

/** The answer printed under one label. */
const lu = (sortie: string, label: RegExp): Record<string, unknown> => {
  const lignes = sortie.split('\n');
  const i = lignes.findIndex((l) => label.test(l));
  expect(i, String(label)).toBeGreaterThan(-1);
  return JSON.parse(lignes.slice(i + 1).find((l) => l.startsWith('{') && !l.startsWith('{"ts"'))!) as Record<string, unknown>;
};

const dossiers: string[] = [];
const dossier = (): string => {
  dossiers.push(mkdtempSync(join(tmpdir(), 'compat-')));
  return dossiers.at(-1)!;
};
afterEach(() => {
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('scripts/compat — the old-release check does what it says', () => {
  it('writes a real shop, then reads the same one back and publishes into it', { timeout: 60_000 }, async () => {
    const d = dossier();
    const avant = lu(await lance('seed-old.mjs', d), /^== GET \/s\//);
    expect(avant).toMatchObject({ headerStyle: 'heritage', cover: { status: 'live' }, curatedItems: ['pv-a2-1'] });

    const lecture = await lance('read-new.mjs', d);
    expect(lu(lecture, /^== GET \/s\//)).toEqual(avant);
    expect(lu(lecture, /^== POST \/listings/)).toMatchObject({ status: 'published' });
    expect(lu(lecture, /^== POST \/checkout\/quote/)).toMatchObject({ productSubtotal: 9200, deliveryFee: 1000, buyerTotal: 10200 });
  });

  it('a refused step ends the run with an error, never on « DONE »', async () => {
    const { show } = (await import(join(REPO, 'scripts/compat/compat-lib.mjs'))) as { show(label: string, res: Response): Promise<unknown> };
    await expect(show('POST /storefronts', Response.json({ error: 'not_owner' }, { status: 403 }))).rejects.toThrow('POST /storefronts was refused');
    // No shop was ever written here.
    await expect(lance('read-new.mjs', dossier())).rejects.toThrow('no seance.json');
  });
});
