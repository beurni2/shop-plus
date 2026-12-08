import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';

/**
 * THE ROLLBACK STEP, RUN ON A BENCH.
 *
 * The step « List the versions… » is read from rollback.yml and run under bash
 * in a small git repository whose commits play main, the floor and a side
 * branch, with the real decision (scripts/rollback/decide.mjs) and the real
 * storefront-deploy.yml copied in. Only `pnpm` (through it, wrangler would
 * reach Cloudflare), `curl` (Cloudflare's API and the live /health) and
 * `sleep` are stood in; bash, node, git, the decision and the step's own
 * script are the real ones. The step's plain env values (never a `${{ }}`)
 * are passed as the workflow holds them, then the bench's own on top.
 *
 * THE STAND-INS AND THEIR BOUNDS.
 * pnpm — wrangler 4.130.0's own JSON outputs, nothing else:
 *   `exec wrangler versions list --json`  the newest 10 versions, oldest first
 *     ({id, number, metadata{created_on, author_email, source}, annotations?});
 *   `exec wrangler versions view <id> --json` one version with
 *     resources.script.etag and resources.bindings (a key is
 *     {type: 'secret_text', name}: its name, never its value);
 *   `exec wrangler deployments list --json` the deployments, oldest first
 *     ({id, created_on, author_email, versions[{version_id, percentage}]}).
 *   Anything else is written down as unexpected and fails (exit 3).
 * curl — exactly the flags the step uses (-sS -m N -K - -X M -o F -w FMT -H H
 *   --data-binary @F URL); an unknown flag, or a call no answer was written
 *   for, is written down as unexpected and fails. Cloudflare's API:
 *   GET /accounts, POST /accounts/{a}/workers/scripts/{s}/deployments[?force=true],
 *   answered from a script of answers in order; the live /health. The bearer
 *   is read from the config on stdin, never from argv.
 * sleep — returns at once.
 * Every answer carries an author e-mail and a marker no log may print, and
 * every run is checked for unexpected calls.
 */

export const RACINE = join(import.meta.dirname, '../../..');
export const lire = (f: string): string => readFileSync(join(RACINE, f), 'utf8');

/** The steps of a workflow's one steps: list, each as its lines (indent 6 items). */
export function etapes(ls: string[]): string[][] {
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
export const nomDe = (pas: string[]): string => pas[0]!.match(/^ {6}- name:\s*(.*)$/)?.[1]?.trim() ?? '';
export function scriptDe(pas: string[]): string {
  const i = pas.findIndex((l) => /^ {8}run: \|\s*$/.test(l));
  expect(i, `run: | in « ${nomDe(pas)} »`).toBeGreaterThanOrEqual(0);
  const corps: string[] = [];
  for (const l of pas.slice(i + 1)) {
    if (l.trim() !== '' && l.search(/\S/) < 10) break;
    corps.push(l.slice(10));
  }
  return corps.join('\n');
}
/** A step's env: values written plainly (a `${{ }}` is GitHub's to fill, never the bench's). */
function envDe(pas: string[]): Record<string, string> {
  const i = pas.findIndex((l) => /^ {8}env:\s*$/.test(l));
  if (i < 0) return {};
  const out: Record<string, string> = {};
  for (const l of pas.slice(i + 1)) {
    if (l.trim() !== '' && l.search(/\S/) < 10) break;
    const m = /^ {10}([A-Z_][A-Z0-9_]*):\s*(.*)$/.exec(l);
    if (m === null || m[2]!.includes('${{')) continue;
    const v = m[2]!.trim();
    out[m[1]!] = v.startsWith('"') ? (JSON.parse(v) as string) : v;
  }
  return out;
}

export const rollback = (): string => lire('.github/workflows/rollback.yml');
export const ETAPE = /^List the versions/;
function pasRetour(): string[] {
  const pas = etapes(rollback().split('\n')).find((p) => ETAPE.test(nomDe(p)));
  expect(pas, 'the rollback step').toBeDefined();
  return pas!;
}
export const etapeRetour = (): string => scriptDe(pasRetour());

const FAUX_PNPM = `#!/usr/bin/env bash
echo "pnpm $*" >> "$FAUX_JOURNAL"
case "$*" in
  "exec wrangler versions list --json") cat "$FAUX_DIR/versions.json" ;;
  "exec wrangler deployments list --json") cat "$FAUX_DIR/deployments.json" ;;
  "exec wrangler versions view "*" --json")
    ID="$(echo "$*" | awk '{print $5}')"
    [ -f "$FAUX_DIR/view-$ID.json" ] || { echo "not found" >&2; exit 1; }
    cat "$FAUX_DIR/view-$ID.json" ;;
  *) echo "inattendu pnpm $*" >> "$FAUX_JOURNAL"; exit 3 ;;
esac
`;
const FAUX_CURL = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const inattendu = (code) => { fs.appendFileSync(process.env.FAUX_JOURNAL, 'inattendu curl ' + JSON.stringify(a) + '\\n'); process.exit(code); };
const appel = { argv: a, method: 'GET', url: null, out: null, fmt: null, body: null, porteur: null };
for (let i = 0; i < a.length; i += 1) {
  const x = a[i];
  if (x === '-sS' || x === '-s' || x === '-S') continue;
  if (x === '-m') { i += 1; continue; }
  if (x === '-K') { if (a[i + 1] !== '-') inattendu(2); i += 1; const t = fs.readFileSync(0, 'utf8'); const m = /^header = "Authorization: Bearer ([^"]+)"$/m.exec(t); appel.porteur = m ? m[1] : null; continue; }
  if (x === '-X') { appel.method = a[i += 1]; continue; }
  if (x === '-o') { appel.out = a[i += 1]; continue; }
  if (x === '-w') { appel.fmt = a[i += 1]; continue; }
  if (x === '-H') { i += 1; continue; }
  if (x === '--data-binary') { const f = a[i += 1]; appel.body = JSON.parse(fs.readFileSync(f.slice(1), 'utf8')); continue; }
  if (/^https?:\\/\\//.test(x) && appel.url === null) { appel.url = x; continue; }
  inattendu(2);
}
fs.appendFileSync(process.env.FAUX_JOURNAL, 'curl ' + JSON.stringify(appel) + '\\n');
const reponses = JSON.parse(fs.readFileSync(process.env.FAUX_DIR + '/reponses.json', 'utf8'));
const cle = appel.method + ' ' + appel.url;
const file = reponses[cle];
if (!Array.isArray(file) || file.length === 0) inattendu(7);
const r = file.length > 1 ? file.shift() : file[0];
fs.writeFileSync(process.env.FAUX_DIR + '/reponses.json', JSON.stringify(reponses));
if (r.status === 0) process.exit(28);
if (appel.out) fs.writeFileSync(appel.out, JSON.stringify(r.body));
if (appel.fmt === '%{http_code}') process.stdout.write(String(r.status));
`;

export const MARQUE = 'MARQUE-JAMAIS-AFFICHEE';
export const COURRIEL = 'fondateur@exemple.bf';
export const JETON = 'jeton-de-test-p41-retour';
export const BASE = 'https://storefront-service.exemple.dev';
export const API = 'https://api.cloudflare.com/client/v4';
export const COMPTE = 'acc0000000000000000000000000000a';
export const BASCULE = `${API}/accounts/${COMPTE}/workers/scripts/storefront-service/deployments`;

export const V = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`v${i + 1}`, `0a1b2c3d-0000-4000-8000-0000000000${String(i + 1).padStart(2, '0')}`])) as Record<string, string>;

export interface Jeu { code: number; sortie: string; inattendus: string[]; pnpm: string[]; curl: { method: string; url: string; body: unknown; porteur: string | null; argv: string[] }[] }
export interface Partie {
  rollback: boolean; version?: string; cles?: boolean;
  live?: { version_id: string; percentage: number }[];
  comptes?: number;
  bascule?: { status: number; body: unknown }[];
  /** The key names each version holds, by version name (`v6`), as `versions view` lists them. */
  nomsDeCles?: Record<string, string[]>;
}
export interface Banc { sha: Record<'A' | 'B' | 'C' | 'D' | 'E', string>; jouer(o: Partie): Jeu; fermer(): void }

/**
 * Main is A–B–C–E, the floor is B, D sits on a side branch from B. The ten
 * versions, oldest first: v1 release A (140) · v2 its key put · v3 B known by
 * id (147) · v4 its key put · v5 release C (149) · v6 its key put · v7 D (150,
 * not on main) · v8 release E (151) · v9 its key put · v10 a hand upload.
 */
export function ouvrirBanc(): Banc {
  const depot = mkdtempSync(join(tmpdir(), 'retour-arriere-'));
  const git = (args: string[]): string =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@exemple.bf', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], {
      cwd: depot, encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', HOME: depot, GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();
  const sha: Banc['sha'] = { A: '', B: '', C: '', D: '', E: '' };
  git(['init', '-q']);
  for (const k of ['A', 'B', 'C'] as const) {
    git(['commit', '-q', '--allow-empty', '-m', k]);
    sha[k] = git(['rev-parse', 'HEAD']);
  }
  git(['checkout', '-q', '-b', 'cote', sha.B]);
  git(['commit', '-q', '--allow-empty', '-m', 'D']);
  sha.D = git(['rev-parse', 'HEAD']);
  git(['checkout', '-q', 'main']);
  git(['commit', '-q', '--allow-empty', '-m', 'E']);
  sha.E = git(['rev-parse', 'HEAD']);
  mkdirSync(join(depot, 'scripts/rollback'), { recursive: true });
  copyFileSync(join(RACINE, 'scripts/rollback/decide.mjs'), join(depot, 'scripts/rollback/decide.mjs'));
  mkdirSync(join(depot, '.github/workflows'), { recursive: true });
  copyFileSync(join(RACINE, '.github/workflows/storefront-deploy.yml'), join(depot, '.github/workflows/storefront-deploy.yml'));
  mkdirSync(join(depot, 'docs/runbooks'), { recursive: true });
  writeFileSync(join(depot, 'docs/runbooks/rollback-floors.json'), JSON.stringify({
    version: 1,
    services: { 'storefront-service': { kind: 'worker', floor: { sha: sha.B, label: 'storefront-deploy 147', why: 'test' }, known: [{ id: V['v3'], sha: sha.B, label: 'storefront-deploy 147' }] } },
  }));
  mkdirSync(join(depot, 'services/storefront-service'), { recursive: true });

  function versions() {
    const m = (k: keyof typeof sha, run: number) => `${sha[k]} storefront-deploy ${run}`;
    const lignes: [string, string | undefined, string][] = [
      ['v1', m('A', 140), 'e1'], ['v2', undefined, 'e1'],
      ['v3', undefined, 'e2'], ['v4', undefined, 'e2'],
      ['v5', m('C', 149), 'e3'], ['v6', undefined, 'e3'],
      ['v7', m('D', 150), 'e4'],
      ['v8', m('E', 151), 'e5'], ['v9', undefined, 'e5'],
      ['v10', undefined, 'e6'],
    ];
    return lignes.map(([k, message, etag], i) => ({
      nom: k,
      id: V[k]!,
      number: i + 1,
      metadata: { created_on: `2026-12-0${Math.floor(i / 3) + 1}T0${i % 3}:00:00.000000Z`, author_email: COURRIEL, source: message ? 'wrangler' : 'api', [MARQUE]: true },
      ...(message !== undefined ? { annotations: { 'workers/message': message, 'workers/triggered_by': 'upload' } } : { annotations: { 'workers/triggered_by': 'secret' } }),
      etag,
    }));
  }

  function jouer(o: Partie): Jeu {
    const ici = mkdtempSync(join(tmpdir(), 'retour-jeu-'));
    try {
      const bin = join(ici, 'bin');
      const faux = join(ici, 'faux');
      mkdirSync(bin);
      mkdirSync(faux);
      writeFileSync(join(bin, 'pnpm'), FAUX_PNPM);
      writeFileSync(join(bin, 'curl'), FAUX_CURL);
      writeFileSync(join(bin, 'sleep'), '#!/usr/bin/env bash\nexit 0\n');
      for (const f of ['pnpm', 'curl', 'sleep']) chmodSync(join(bin, f), 0o755);
      const vs = versions();
      writeFileSync(join(faux, 'versions.json'), JSON.stringify(vs.map(({ etag: _e, nom: _n, ...v }) => v), null, 2));
      for (const { nom, ...v } of vs) {
        const bindings = (o.nomsDeCles?.[nom] ?? []).map((name) => ({ type: 'secret_text', name }));
        writeFileSync(join(faux, `view-${v.id}.json`), JSON.stringify({ ...v, etag: undefined, resources: { script: { etag: v.etag, handlers: ['fetch'] }, bindings } }, null, 2));
      }
      writeFileSync(join(faux, 'deployments.json'), JSON.stringify([
        { id: 'dep-1', created_on: '2026-12-03T00:00:00Z', author_email: COURRIEL, source: 'wrangler', strategy: 'percentage', versions: [{ version_id: V['v6'], percentage: 100 }] },
        { id: 'dep-2', created_on: '2026-12-04T00:00:00Z', author_email: COURRIEL, source: 'wrangler', strategy: 'percentage', versions: o.live ?? [{ version_id: V['v9'], percentage: 100 }], [MARQUE]: true },
      ], null, 2));
      const comptes = Array.from({ length: o.comptes ?? 1 }, (_, i) => ({ id: i === 0 ? COMPTE : `acc${i}`, name: `${MARQUE} ${COURRIEL}` }));
      writeFileSync(join(faux, 'reponses.json'), JSON.stringify({
        [`GET ${API}/accounts`]: [{ status: 200, body: { success: true, errors: [], result: comptes } }],
        [`POST ${BASCULE}`]: o.bascule ?? [{ status: 200, body: { success: true, errors: [], result: { id: 'dep-3', [MARQUE]: COURRIEL } } }],
        [`POST ${BASCULE}?force=true`]: [{ status: 200, body: { success: true, errors: [], result: { id: 'dep-4', [MARQUE]: COURRIEL } } }],
        [`GET ${BASE}/health`]: [{ status: 200, body: { ok: true, release: 'abc1234', canon: '3.37.0', [MARQUE]: COURRIEL } }],
      }));
      const journal = join(ici, 'journal');
      writeFileSync(journal, '');
      let code = 0;
      let sortie = '';
      try {
        sortie = execFileSync('bash', ['-c', etapeRetour()], {
          cwd: depot,
          env: {
            ...envDe(pasRetour()),
            PATH: `${bin}:${process.env['PATH'] ?? ''}`, HOME: ici, FAUX_JOURNAL: journal, FAUX_DIR: faux,
            CLOUDFLARE_API_TOKEN: JETON, SERVICE: 'storefront-service', DO_ROLLBACK: String(o.rollback), VERSION: o.version ?? '',
            KEYS_GO_BACK: String(o.cles ?? false), BASE_0: BASE, GITHUB_RUN_ID: '4242',
          },
          encoding: 'utf8',
          stdio: 'pipe',
        });
      } catch (err) {
        const e = err as { status?: number; stdout?: string; stderr?: string };
        code = e.status ?? 1;
        sortie = `${e.stdout ?? ''}${e.stderr ?? ''}`;
      }
      const lignes = readFileSync(journal, 'utf8').split('\n').filter(Boolean);
      return {
        code,
        sortie,
        inattendus: lignes.filter((l) => l.startsWith('inattendu ')),
        pnpm: lignes.filter((l) => l.startsWith('pnpm ')),
        curl: lignes.filter((l) => l.startsWith('curl ')).map((l) => JSON.parse(l.slice(5)) as Jeu['curl'][number]),
      };
    } finally {
      rmSync(ici, { recursive: true, force: true });
    }
  }

  return { sha, jouer, fermer: () => rmSync(depot, { recursive: true, force: true }) };
}

export const bascules = (j: Jeu): string[] => j.curl.filter((c) => c.method === 'POST').map((c) => c.url.slice(BASCULE.length) || '(sans force)');
/** No unexpected call; no author e-mail, no raw answer, no key, no account id, in the public log; the key only ever on stdin. */
export function propre(j: Jeu): void {
  expect(j.inattendus, 'calls the stand-ins were not told to expect').toEqual([]);
  expect(j.sortie).not.toContain(COURRIEL);
  expect(j.sortie).not.toContain(MARQUE);
  expect(j.sortie).not.toContain(JETON);
  expect(j.sortie, 'the account id is never printed').not.toContain(COMPTE);
  for (const c of j.curl) expect(c.argv.join(' ')).not.toContain(JETON);
  for (const c of j.curl.filter((x) => x.url.startsWith(API))) expect(c.porteur).toBe(JETON);
  for (const c of j.curl.filter((x) => x.url.startsWith(BASE))) expect(c.porteur).toBeNull();
}
