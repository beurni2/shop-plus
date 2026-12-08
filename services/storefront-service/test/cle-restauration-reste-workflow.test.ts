import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { V, bascules, ouvrirBanc, propre, type Banc } from './banc-retour';

/**
 * RESTAURATION-TRACE-2 — A REWIND KEY LEFT ON THE WORKER TURNS A RELEASE RED.
 *
 * The rewind run puts RESTAURATION_CLE on the storefront Worker and removes it
 * in its own last step. A run cut off before that step, or a rollback to a
 * version that held the key, leaves it there. So every workflow that holds
 * the account token and changes this Worker's version — its deploy, its
 * rollback, and the webhook key workflow (each `secret put` makes a version) —
 * ends with one step that runs whatever happened before it, lists the key
 * NAMES of the versions that are live, and goes red by name when
 * RESTAURATION_CLE is on one of them. Not the latest upload's list: after a
 * rollback the live version is an older one, and the latest upload does not
 * say what it holds. It never removes the key: a rewind run may be live.
 *
 * Each step is read from its workflow file inside its test (a missing step is
 * a red test) and run under bash. Only `pnpm` is stood in, because through
 * wrangler it would reach Cloudflare; bash and the script are the real ones.
 */

const RACINE = join(import.meta.dirname, '../../..');
const lire = (f: string): string[] => readFileSync(join(RACINE, '.github/workflows', f), 'utf8').split('\n');

/** The steps of a workflow's one steps: list, each as its lines (indent 6 items). */
function etapes(ls: string[]): string[][] {
  const at = ls.findIndex((l) => /^ {4}steps:\s*$/.test(l));
  expect(at, 'steps:').toBeGreaterThanOrEqual(0);
  const out: string[][] = [];
  for (const l of ls.slice(at + 1)) {
    if (/^ {6}- /.test(l)) out.push([l]);
    else if (l.trim() !== '' && l.search(/\S/) <= 6) { if (/^ {6}#/.test(l)) continue; break; }
    else if (out.length) out[out.length - 1]!.push(l);
  }
  return out;
}
const nomDe = (pas: string[]): string => pas[0]!.match(/^ {6}- name:\s*(.*)$/)?.[1]?.trim() ?? '';
/** A step's own key at indent 8 (`if`, `working-directory`), never one under env:. */
const cleDe = (pas: string[], cle: string): string | null =>
  pas.map((l) => l.match(new RegExp(`^ {8}${cle}:\\s*(.*)$`))?.[1]?.trim()).find((v) => v !== undefined) ?? null;
/** A step's `run: |` block, dedented. */
function scriptDe(pas: string[]): string {
  const i = pas.findIndex((l) => /^ {8}run: \|\s*$/.test(l));
  expect(i, `run: | in « ${nomDe(pas)} »`).toBeGreaterThanOrEqual(0);
  const corps: string[] = [];
  for (const l of pas.slice(i + 1)) {
    if (l.trim() !== '' && l.search(/\S/) < 10) break;
    corps.push(l.slice(10));
  }
  return corps.join('\n');
}

const ETAPE = 'A rewind key left on the service turns this run red (names only)';
const ERREUR =
  '::error title=Rewind key still on this service::RESTAURATION_CLE is on storefront-service: a rewind run was cut off, or a rollback brought back a version that held it. Remove it: Cloudflare dashboard, Workers, storefront-service, Settings, Variables and Secrets.';
const NON_VU =
  '::warning title=Rewind key not checked::the keys of storefront-service could not be listed, so this run cannot say whether RESTAURATION_CLE is on it. Look by hand: Cloudflare dashboard, Workers, storefront-service, Settings, Variables and Secrets.';
const ABSENT = 'RESTAURATION_CLE: not on storefront-service';
const LISTE_LIVE = 'pnpm exec wrangler versions secret list';
const FICHIERS = ['storefront-deploy.yml', 'rollback.yml', 'payment-webhook-secret.yml'] as const;

/** The check as each workflow holds it: the last step, found by its name. */
function verification(f: string): { pas: string[]; rang: number; toutes: string[][] } {
  const toutes = etapes(lire(f));
  const rang = toutes.findIndex((p) => nomDe(p) === ETAPE);
  expect(rang, `step « ${ETAPE} » in ${f}`).toBeGreaterThanOrEqual(0);
  return { pas: toutes[rang]!, rang, toutes };
}

// The deploy tool's stand-in, bounded by wrangler 4.130.0 itself:
// `versions secret list` (no flag) lists « the secrets currently deployed »,
// one header per version of the current deployment then one name per line
// (FAUX_LIVE), or fails with FAUX_LIVE_CODE. `secret list`, with or without
// --format json, reads the LATEST upload instead: here a different list
// (FAUX_DERNIERE), so a step that read it would be caught. Every call is
// written down.
const FAUX_PNPM = `#!/usr/bin/env bash
echo "pnpm $*" >> "$FAUX_JOURNAL"
case "$*" in
  "exec wrangler versions secret list")
    [ "\${FAUX_LIVE_CODE:-0}" = "0" ] || { echo "the list was refused" >&2; exit "$FAUX_LIVE_CODE"; }
    printf '%s\\n' "$FAUX_LIVE" ;;
  "exec wrangler secret list"|"exec wrangler secret list --format json")
    printf '%s\\n' "$FAUX_DERNIERE" ;;
esac
exit 0
`;

interface Jeu { code: number; sortie: string; journal: string[] }

/** Runs the step's script in a working directory with (or without) the installed tool. */
function jouer(script: string, env: Record<string, string>, installe = true): Jeu {
  const ici = mkdtempSync(join(tmpdir(), 'cle-reste-jeu-'));
  try {
    const bin = join(ici, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'pnpm'), FAUX_PNPM, { mode: 0o755 });
    const service = join(ici, 'service');
    mkdirSync(service);
    if (installe) {
      mkdirSync(join(service, 'node_modules', '.bin'), { recursive: true });
      writeFileSync(join(service, 'node_modules', '.bin', 'wrangler'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 });
    }
    const journal = join(ici, 'journal');
    writeFileSync(journal, '');
    let code = 0;
    let sortie = '';
    try {
      sortie = execFileSync('bash', ['-c', script], {
        cwd: service,
        env: { PATH: `${bin}:${process.env['PATH'] ?? ''}`, HOME: ici, FAUX_JOURNAL: journal, ...env },
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      code = e.status ?? 1;
      sortie = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    return { code, sortie, journal: readFileSync(journal, 'utf8').split('\n').filter(Boolean) };
  } finally {
    rmSync(ici, { recursive: true, force: true });
  }
}

/** One live version as `wrangler versions secret list` prints it: its header, then one key name per line, then a blank line. */
const version = (id: string, pct: number, ...noms: string[]): string =>
  [`-- Version ${id} (${pct}%) secrets --`, ...noms.map((n) => `Secret Name: ${n}`), ''].join('\n');
/** The latest upload's list, as `wrangler secret list --format json` prints it. */
const derniere = (...noms: string[]): string => JSON.stringify(noms.map((name) => ({ name, type: 'secret_text' })), null, 2);
const PROPRES = ['CHECKOUT_OPS_SECRET', 'PAYMENT_WEBHOOK_SECRET', 'SHOP_ARM_SECRET'];
const V1 = '0a1b2c3d-0000-4000-8000-000000000001';
const V2 = '0a1b2c3d-0000-4000-8000-000000000002';

describe.each(FICHIERS)('%s — a rewind key left on the Worker turns the run red, by name', (f) => {
  it('the check is the LAST step, runs whatever happened before it, in the service folder, with the account token alone', () => {
    const { pas, rang, toutes } = verification(f);
    expect(rang).toBe(toutes.length - 1);
    expect(cleDe(pas, 'if')).toBe('always()');
    expect(cleDe(pas, 'working-directory')).toBe('services/storefront-service');
    const secrets = [...pas.join('\n').matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]);
    expect(secrets).toEqual(['CLOUDFLARE_API_TOKEN']);
  });

  it('live only: RESTAURATION_CLE on the version that answers and not on the latest upload → red, with the one line that names it and the way to remove it', () => {
    const j = jouer(scriptDe(verification(f).pas), { FAUX_LIVE: version(V1, 100, 'CHECKOUT_OPS_SECRET', 'RESTAURATION_CLE', 'SHOP_ARM_SECRET'), FAUX_DERNIERE: derniere(...PROPRES) });
    expect(j.code, j.sortie).toBe(1);
    expect(j.sortie.split('\n')).toContain(ERREUR);
    expect(j.journal).toEqual([LISTE_LIVE]);
  });

  it('latest only: on the latest upload but on no version that answers (a rollback took it off the live one) → green', () => {
    const j = jouer(scriptDe(verification(f).pas), { FAUX_LIVE: version(V1, 100, ...PROPRES), FAUX_DERNIERE: derniere(...PROPRES, 'RESTAURATION_CLE') });
    expect(j.code, j.sortie).toBe(0);
    expect(j.sortie.trim().split('\n').at(-1)).toBe(ABSENT);
    expect(j.sortie).not.toContain('::error');
    expect(j.journal).toEqual([LISTE_LIVE]);
  });

  it('only its next value, or a look-alike, on the live version → green', () => {
    const j = jouer(scriptDe(verification(f).pas), {
      FAUX_LIVE: version(V1, 100, 'RESTAURATION_CLE_NEXT', 'XRESTAURATION_CLE', 'RESTAURATION_CLEF'),
      FAUX_DERNIERE: derniere('RESTAURATION_CLE'),
    });
    expect(j.code, j.sortie).toBe(0);
    expect(j.sortie.trim().split('\n').at(-1)).toBe(ABSENT);
    expect(j.sortie).not.toContain('Rewind key still on this service');
    expect(j.journal).toEqual([LISTE_LIVE]);
  });

  it('two versions live at a split, the second carrying it → red', () => {
    const live = [version(V1, 70, ...PROPRES), version(V2, 30, ...PROPRES, 'RESTAURATION_CLE')].join('\n');
    const j = jouer(scriptDe(verification(f).pas), { FAUX_LIVE: live, FAUX_DERNIERE: derniere(...PROPRES) });
    expect(j.code, j.sortie).toBe(1);
    expect(j.sortie.split('\n')).toContain(ERREUR);
    expect(j.journal).toEqual([LISTE_LIVE]);
    // The control: the same split with neither version carrying it is green.
    const propre = jouer(scriptDe(verification(f).pas), { FAUX_LIVE: [version(V1, 70, ...PROPRES), version(V2, 30, ...PROPRES)].join('\n'), FAUX_DERNIERE: derniere(...PROPRES) });
    expect(propre.code, propre.sortie).toBe(0);
    expect(propre.sortie.trim().split('\n').at(-1)).toBe(ABSENT);
  });

  it('a list Cloudflare refuses is the warning, never a green « absent » and never a red', () => {
    const j = jouer(scriptDe(verification(f).pas), { FAUX_LIVE: '', FAUX_LIVE_CODE: '1', FAUX_DERNIERE: derniere(...PROPRES) });
    expect(j.code, j.sortie).toBe(0);
    expect(j.sortie.split('\n')).toContain(NON_VU);
    expect(j.sortie).not.toContain(ABSENT);
    expect(j.sortie).not.toContain('::error');
    expect(j.journal).toEqual([LISTE_LIVE]);
  });

  it('no tool installed: nothing is listed, and it is the same warning', () => {
    const j = jouer(scriptDe(verification(f).pas), { FAUX_LIVE: version(V1, 100, 'RESTAURATION_CLE'), FAUX_DERNIERE: derniere() }, false);
    expect(j.code, j.sortie).toBe(0);
    expect(j.journal).toEqual([]);
    expect(j.sortie.trim()).toBe(NON_VU);
  });

  it('never removes or writes a key, and makes exactly one list call', () => {
    const script = scriptDe(verification(f).pas);
    expect(script).not.toMatch(/secret\s+(delete|put|bulk)/);
    expect(script).not.toMatch(/\$\{\{/);
    const planted = jouer(script, { FAUX_LIVE: version(V1, 100, 'RESTAURATION_CLE'), FAUX_DERNIERE: derniere('RESTAURATION_CLE') });
    expect(planted.journal).toEqual([LISTE_LIVE]);
  });
});

describe('rollback.yml — a rewind key that went back with a version is named with the way to remove it', () => {
  // The rollback step, driven on the bench through a forced switch: Cloudflare
  // answers 10220, « keys_go_back » is ticked, the same switch goes with force.
  let banc!: Banc;
  beforeAll(() => { banc = ouvrirBanc(); });
  afterAll(() => banc.fermer());
  const CLES = { v6: ['CHECKOUT_OPS_SECRET', 'RESTAURATION_CLE', 'SHOP_ARM_SECRET'], v9: ['CHECKOUT_OPS_SECRET', 'SERA_PROGRESS_SECRET', 'SHOP_ARM_SECRET'] };
  const DIX_MILLE_DEUX_CENT_VINGT = [{ status: 400, body: { success: false, errors: [{ code: 10220, message: 'The following secrets have changed: SHOP_ARM_SECRET' }] } }];

  it('after a forced switch, RESTAURATION_CLE says to remove it from the dashboard, never to put it back; an ordinary key comes back only by moving forward', () => {
    const run = banc.jouer({ rollback: true, version: V['v6']!, cles: true, bascule: DIX_MILLE_DEUX_CENT_VINGT, nomsDeCles: CLES });
    expect(run.code, run.sortie).toBe(0);
    expect(bascules(run)).toEqual(['(sans force)', '?force=true']);
    propre(run);
    const lignes = run.sortie.split('\n');
    // The advice a key on that version is given, after the name and the fact.
    const conseil = (k: string): string => {
      const debut = `::warning title=Key ${k} went back with the version::${k} now holds the value it had in that older version. `;
      const l = lignes.filter((x) => x.startsWith(debut));
      expect(l, k).toHaveLength(1);
      return l[0]!.slice(debut.length);
    };
    expect(conseil('RESTAURATION_CLE')).toBe('remove it: Cloudflare dashboard, Workers, storefront-service, Settings, Variables and Secrets');
    // An ordinary key storefront-deploy writes, and one it does not.
    expect(conseil('SHOP_ARM_SECRET')).toBe("Today's value comes back only by moving forward: run storefront-deploy on main (it writes this key). Never put a key on the rolled-back code.");
    expect(conseil('CHECKOUT_OPS_SECRET')).toBe("Today's value comes back only by moving forward: run storefront-deploy on main first. It does not write this key, so put it again the way it was first set only after that deploy, never on the rolled-back code.");
    // A key the live version had and that version has not.
    expect(lignes).toContain('::warning title=Key SERA_PROGRESS_SECRET is not on that version::SERA_PROGRESS_SECRET is not on that version: it comes back only when the service moves forward.');
    expect(run.sortie).not.toMatch(/put (it|today's value) back/i);
  });

  it('the control: a switch Cloudflare takes without force names no key', () => {
    const run = banc.jouer({ rollback: true, version: V['v6']!, cles: true, nomsDeCles: CLES });
    expect(run.code, run.sortie).toBe(0);
    expect(bascules(run)).toEqual(['(sans force)']);
    expect(run.sortie).not.toContain('::warning title=Key ');
    propre(run);
  });
});

describe('the three workflows still pass the release-chain gate as they stand', () => {
  it.each(FICHIERS)('%s', (f) => {
    let sortie = '';
    let code = 0;
    try {
      sortie = execFileSync('node', ['scripts/gates/deploy-chain-locked.mjs', `.github/workflows/${f}`], { cwd: RACINE, encoding: 'utf8', stdio: 'pipe' });
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      code = e.status ?? 1;
      sortie = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    expect(sortie).toMatch(/^deploy-chain-locked OK — 1 workflow\(s\)/);
    expect(code).toBe(0);
  });
});
