import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * ═══ THE SANDBOX SWITCHES ARE NEVER PART OF A DEPLOY ═══
 *
 * The Worker reads switches that make its certified stand-ins misbehave for
 * tests (a provider that answers late, a hand-off that is cut, a pause in the
 * panier's ending). Absent is their deployed value: a deploy that set one would
 * run real money through test behaviour. This test reads the files that decide
 * what ships — `wrangler.toml` and every workflow — and refuses any name of the
 * switch family (`…SANDBOX_BEHAVIOR`) outside a comment.
 *
 * The family is found by its pattern, not by a list, so a new switch is covered
 * the day it is written; and the switches the Worker reads today must each be
 * found by that pattern, so a renamed one cannot slip past it.
 *
 * Its bound: the deploy files in this repository. A value put by hand in the
 * Cloudflare dashboard is not visible from here.
 */

const FAMILLE = /[A-Z_]*SANDBOX_BEHAVIOR/g;

/** The switches the Worker reads today. */
const CONNUS = ['PAYMENT_SANDBOX_BEHAVIOR', 'PAYMENT_GROUP_SANDBOX_BEHAVIOR', 'CHECKOUT_SANDBOX_BEHAVIOR'] as const;

/** Every switch name in a deploy file, comments set aside (TOML and YAML both comment with `#`). */
function nomsDeplies(texte: string): string[] {
  const sansCommentaires = texte
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('#'))
    .map((l) => l.replace(/\s#.*$/, ''))
    .join('\n');
  return [...sansCommentaires.matchAll(FAMILLE)].map((m) => m[0]);
}

const fichiersTs = (dossier: string): string[] =>
  readdirSync(dossier, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? fichiersTs(join(dossier, e.name)) : e.name.endsWith('.ts') ? [join(dossier, e.name)] : [],
  );

const WORKFLOWS = '../../.github/workflows';

describe('the sandbox switches are never part of a deploy', () => {
  it('the switches the Worker reads are each found by the family pattern', () => {
    const lus = new Set(fichiersTs('worker').flatMap((f) => [...readFileSync(f, 'utf8').matchAll(FAMILLE)].map((m) => m[0])));
    for (const nom of CONNUS) {
      expect(lus.has(nom), `${nom} is read by the Worker`).toBe(true);
      expect(nom.match(FAMILLE), `${nom} is found whole by the pattern`).toEqual([nom]);
    }
  });

  it('wrangler.toml sets none of them', () => {
    expect(nomsDeplies(readFileSync('wrangler.toml', 'utf8'))).toEqual([]);
  });

  it('no workflow sets one, passes one or puts one', () => {
    const fichiers = readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f));
    expect(fichiers.length, 'the workflows were found').toBeGreaterThan(0);
    for (const f of fichiers) expect(nomsDeplies(readFileSync(join(WORKFLOWS, f), 'utf8')), f).toEqual([]);
  });

  it('the scan bites: a switch set any of these ways is found; a comment that names one is not', () => {
    expect(nomsDeplies('[vars]\nPAYMENT_GROUP_SANDBOX_BEHAVIOR = "{}"\n')).toEqual(['PAYMENT_GROUP_SANDBOX_BEHAVIOR']);
    expect(nomsDeplies('[env.preview.vars]\nPAYMENT_SANDBOX_BEHAVIOR = "{}"\n')).toEqual(['PAYMENT_SANDBOX_BEHAVIOR']);
    expect(nomsDeplies('        run: pnpm exec wrangler deploy --var CHECKOUT_SANDBOX_BEHAVIOR:"{}"\n')).toEqual(['CHECKOUT_SANDBOX_BEHAVIOR']);
    expect(nomsDeplies('        run: echo "{}" | pnpm exec wrangler secret put PAYMENT_GROUP_SANDBOX_BEHAVIOR\n')).toEqual(['PAYMENT_GROUP_SANDBOX_BEHAVIOR']);
    expect(nomsDeplies('    env:\n      CHECKOUT_SANDBOX_BEHAVIOR: "{}"\n')).toEqual(['CHECKOUT_SANDBOX_BEHAVIOR']);
    expect(nomsDeplies('# PAYMENT_SANDBOX_BEHAVIOR is absent on the deploy\nmain = "x" # CHECKOUT_SANDBOX_BEHAVIOR too\n')).toEqual([]);
  });
});
