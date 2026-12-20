import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RESTAURATION-1 — the workflow that rewinds one ledger, read as text.
 *
 * The run is the founder's own tap on a live Worker, so what it may never do
 * is pinned here line by line: start any other way, run from a branch, run
 * before the release guard, show the object's name in a log before it is
 * masked, keep its one-run key anywhere but the shell that made it, leave that
 * key on the Worker, or write anything else. The file is read inside each test
 * so a missing file is a red test, not a broken suite.
 */

const RACINE = join(import.meta.dirname, '../../..');
const FICHIER = '.github/workflows/restauration.yml';
const lire = (): string => readFileSync(join(RACINE, FICHIER), 'utf8');
const lignes = (): string[] => lire().split('\n');

// The same reading rules as scripts/gates/deploy-chain-locked.mjs.
const sansCommentaire = (l: string): string => l.replace(/(^|\s)#.*$/, '');
const retrait = (l: string): number => l.search(/\S/);

function blocDuHaut(ls: string[], cle: string): string[] | null {
  const debut = ls.findIndex((l) => new RegExp(`^${cle}:`).test(l));
  if (debut < 0) return null;
  const out = [sansCommentaire(ls[debut]!)];
  for (const l of ls.slice(debut + 1)) {
    if (l.trim() !== '' && retrait(l) === 0 && !l.startsWith('#')) break;
    out.push(sansCommentaire(l));
  }
  return out;
}

interface Tache { nom: string; lignes: string[] }
function taches(ls: string[]): Tache[] {
  const bloc = blocDuHaut(ls, 'jobs') ?? [];
  const out: Tache[] = [];
  for (const l of bloc.slice(1)) {
    const m = l.match(/^ {2}([\w-]+):\s*$/);
    if (m) out.push({ nom: m[1]!, lignes: [] });
    else if (out.length > 0) out[out.length - 1]!.lignes.push(l);
  }
  return out;
}

function etapes(t: Tache): string[][] {
  const at = t.lignes.findIndex((l) => /^\s+steps:\s*$/.test(l));
  if (at < 0) return [];
  const out: string[][] = [];
  let item = -1;
  for (const l of t.lignes.slice(at + 1)) {
    if (l.trim() === '') { if (out.length) out[out.length - 1]!.push(l); continue; }
    const ind = retrait(l);
    if (item < 0 && /^\s*- /.test(l)) item = ind;
    if (ind < item) break;
    if (ind === item && /^\s*- /.test(l)) out.push([l]);
    else if (out.length) out[out.length - 1]!.push(l);
  }
  return out;
}

/** The one job, and its steps with comments stripped. */
function laTache(): { tache: Tache; pas: string[][]; texte: string[] } {
  const ts = taches(lignes());
  expect(ts.map((t) => t.nom)).toHaveLength(1);
  const tache = ts[0]!;
  const pas = etapes(tache);
  return { tache, pas, texte: pas.map((p) => p.join('\n')) };
}

/** A step's `run:` script (block or one line). */
function scriptDe(pas: string[]): string {
  const i = pas.findIndex((l) => /^\s*(?:-\s+)?run:/.test(l));
  if (i < 0) return '';
  const v = pas[i]!.replace(/^\s*(?:-\s+)?run:\s*/, '').trim();
  return /^[|>][-+]?$/.test(v) ? pas.slice(i + 1).join('\n') : v;
}

/** A step's own key (`if`, `name`, `working-directory`), never one under env:/with:. */
function cleDe(pas: string[], cle: string): string | null {
  const item = retrait(pas[0]!);
  const premier = pas[0]!.match(new RegExp(`^\\s*-\\s+${cle}:\\s*(.*)$`));
  if (premier) return premier[1]!.trim();
  for (const l of pas.slice(1)) {
    if (retrait(l) !== item + 2) continue;
    const m = l.match(new RegExp(`^\\s*${cle}:\\s*(.*)$`));
    if (m) return m[1]!.trim();
  }
  return null;
}

/** The dispatch inputs: name → its own lines. */
function entrees(): Map<string, string[]> {
  const on = blocDuHaut(lignes(), 'on') ?? [];
  const at = on.findIndex((l) => /^ {4}inputs:\s*$/.test(l));
  const out = new Map<string, string[]>();
  if (at < 0) return out;
  let courant: string | null = null;
  for (const l of on.slice(at + 1)) {
    if (l.trim() === '') continue;
    if (retrait(l) <= 4) break;
    const m = l.match(/^ {6}([\w-]+):\s*$/);
    if (m) { courant = m[1]!; out.set(courant, []); continue; }
    if (courant) out.get(courant)!.push(l);
  }
  return out;
}
const propriete = (ls: string[], cle: string): string | null =>
  ls.map((l) => l.match(new RegExp(`^ {8}${cle}:\\s*(.*)$`))?.[1]?.trim()).find((v) => v !== undefined) ?? null;
const options = (ls: string[]): string[] => {
  const at = ls.findIndex((l) => /^ {8}options:\s*$/.test(l));
  if (at < 0) return [];
  const out: string[] = [];
  for (const l of ls.slice(at + 1)) {
    const m = l.match(/^ {10}-\s+(\S+)\s*$/);
    if (!m) break;
    out.push(m[1]!);
  }
  return out;
};

/** The door's own class list, read from the Worker (the same constant the e2e pins). */
function classesDeLaPorte(): string[] {
  const src = readFileSync(join(import.meta.dirname, '../worker/index.ts'), 'utf8');
  const m = src.match(/const CLASSES_RESTAURATION\b[^=]*=\s*\[([^\]]*)\]/);
  expect(m, 'CLASSES_RESTAURATION in worker/index.ts').not.toBeNull();
  return [...m![1]!.matchAll(/'([A-Z_]+)'/g)].map((x) => x[1]!);
}

/** The storefront Worker's address, as rollback.yml already holds it. */
function adresseDuWorker(): string {
  const rb = readFileSync(join(RACINE, '.github/workflows/rollback.yml'), 'utf8');
  const m = rb.match(/^\s+BASE_0:\s*(https:\/\/storefront-service\.\S+?)\s*$/m);
  expect(m, 'BASE_0 in rollback.yml').not.toBeNull();
  return m![1]!;
}

/*
 * Running a step's own script under bash. Only the two tools that would reach
 * a live service are stood in for: `curl` (the door) and `pnpm` (wrangler,
 * Cloudflare). Everything else — bash, node, openssl, the script itself — is
 * the real thing, so what is asserted is what the run would do.
 *
 * The door stand-in answers `regarder` with one bookmark, and once a
 * `redemarrer` was asked with FAUX_APRES (by default another bookmark, as a
 * book that restarted reads), `redemarrer` with 202, and `restaurer` with
 * FAUX_RESTAURER: « CODE BODY », or « perdu » for an answer that never came
 * (curl's own timeout, exit 28). Its `regarder` and `redemarrer` answers carry
 * FAUX_EMPREINTE as their `empreinte`, as the door's 2xx answers do, or no
 * `empreinte` at all when FAUX_SANS_EMPREINTE is set (a release from before
 * fingerprints). FAUX_REGARDER, when set (« CODE BODY »), is every `regarder`
 * answer instead. Every
 * call is written to FAUX_JOURNAL, so a test can see what was asked and what
 * never was.
 */
const MARQUE_AVANT = '00000000-00000001-00000000-00000000000000000000000000000000';
const MARQUE_VOULUE = '00000000-00000000-00000000-00000000000000000000000000000000';
const MARQUE_APRES = '00000000-00000002-00000000-00000000000000000000000000000000';
/** A fingerprint in its shape: 64 lowercase hex, made up. */
const EMPREINTE = 'ab'.repeat(32);
const FAUX_CURL = `#!/usr/bin/env bash
set -u
sortie=""; corps=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) sortie="$2"; shift 2 ;;
    --data-binary) corps="\${2#@}"; shift 2 ;;
    *) shift ;;
  esac
done
cat > /dev/null
emp=""
[ -n "\${FAUX_SANS_EMPREINTE:-}" ] || emp=$(printf ',"empreinte":"%s"' "\${FAUX_EMPREINTE-${EMPREINTE}}")
action=$(node -e 'process.stdout.write(String(require(process.argv[1]).action))' "$corps")
echo "curl $action" >> "$FAUX_JOURNAL"
case "$action" in
  regarder)
    if [ -n "\${FAUX_REGARDER:-}" ]; then printf '%s' "\${FAUX_REGARDER#* }" > "$sortie"; printf '%s' "\${FAUX_REGARDER%% *}"; exit 0; fi
    marque="${MARQUE_AVANT}"
    if grep -qx 'curl redemarrer' "$FAUX_JOURNAL"; then marque="\${FAUX_APRES:-${MARQUE_APRES}}"; fi
    printf '{"ok":true,"maintenant":"%s"%s}' "$marque" "$emp" > "$sortie"; printf 200 ;;
  restaurer)
    if [ "$FAUX_RESTAURER" = "perdu" ]; then printf 000; exit 28; fi
    printf '%s' "\${FAUX_RESTAURER#* }" > "$sortie"; printf '%s' "\${FAUX_RESTAURER%% *}" ;;
  *) printf '{"ok":true,"redemarre":true%s}' "$emp" > "$sortie"; printf 202 ;;
esac
`;
const FAUX_PNPM = `#!/usr/bin/env bash
cle=$(cat)
if [[ "$cle" =~ ^[0-9a-f]{64}$ ]]; then echo "pnpm $* (a 64-hex key on stdin)" >> "$FAUX_JOURNAL"; else echo "pnpm $* (no key on stdin)" >> "$FAUX_JOURNAL"; fi
exit "\${FAUX_POSE:-0}"
`;

interface Jeu { code: number; sortie: string; journal: string[]; resume: string }

/** Runs one step's script under bash with the stand-ins first on PATH. */
function jouer(script: string, env: Record<string, string>, inputs: Record<string, string>): Jeu {
  const ici = mkdtempSync(join(tmpdir(), 'restauration-jeu-'));
  try {
    const bin = join(ici, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'curl'), FAUX_CURL, { mode: 0o755 });
    writeFileSync(join(bin, 'pnpm'), FAUX_PNPM, { mode: 0o755 });
    const evenement = join(ici, 'evenement.json');
    writeFileSync(evenement, JSON.stringify({ inputs }));
    const journal = join(ici, 'journal');
    writeFileSync(journal, '');
    const resume = join(ici, 'resume.md');
    writeFileSync(resume, '');
    let code = 0;
    let sortie = '';
    try {
      sortie = execFileSync('bash', ['-c', script], {
        env: { PATH: `${bin}:${process.env['PATH'] ?? ''}`, HOME: ici, RUNNER_TEMP: ici, GITHUB_EVENT_PATH: evenement, GITHUB_STEP_SUMMARY: resume, FAUX_JOURNAL: journal, ...env },
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      code = e.status ?? 1;
      sortie = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    return { code, sortie, journal: readFileSync(journal, 'utf8').split('\n').filter(Boolean), resume: readFileSync(resume, 'utf8') };
  } finally {
    rmSync(ici, { recursive: true, force: true });
  }
}

describe('RESTAURATION-1 — the rewind workflow, read as text', () => {
  it('starts only by a hand dispatch', () => {
    const ls = lignes();
    expect(ls.some((l) => /^on:\s*$/.test(l))).toBe(true);
    const on = blocDuHaut(ls, 'on')!;
    const declencheurs = on.map((l) => l.match(/^ {2}([\w-]+):/)?.[1]).filter((x): x is string => x !== undefined);
    expect(declencheurs).toEqual(['workflow_dispatch']);
  });

  it('asks exactly classe (the door\'s own list), nom, action, instant and marque — no worker', () => {
    const e = entrees();
    expect([...e.keys()]).toEqual(['classe', 'nom', 'action', 'instant', 'marque']);

    const classe = e.get('classe')!;
    expect(propriete(classe, 'type')).toBe('choice');
    expect(propriete(classe, 'required')).toBe('true');
    expect(options(classe)).toEqual(classesDeLaPorte());

    const nom = e.get('nom')!;
    expect(propriete(nom, 'type')).toBe('string');
    expect(propriete(nom, 'required')).toBe('true');
    // A default would be an object's name written in a public file.
    expect(propriete(nom, 'default')).toBeNull();

    const action = e.get('action')!;
    expect(propriete(action, 'type')).toBe('choice');
    expect(propriete(action, 'required')).toBe('true');
    // `regarder` first: it is the default a hurried tap gets, and it changes nothing.
    expect(options(action)).toEqual(['regarder', 'restaurer', 'redemarrer']);

    for (const champ of ['instant', 'marque']) {
      expect(propriete(e.get(champ)!, 'type'), champ).toBe('string');
      expect(propriete(e.get(champ)!, 'required'), champ).toBe('false');
    }
  });

  it('holds read-only permissions, as the release workflows (the guard reads ci and the pull requests)', () => {
    const perms = (blocDuHaut(lignes(), 'permissions') ?? []).slice(1).map((l) => l.trim()).filter(Boolean);
    expect(perms.sort()).toEqual(['actions: read', 'contents: read', 'pull-requests: read']);
  });

  it('queues with every release, rollback and key rotation of the same Worker, and never cancels a run in flight', () => {
    const conc = (blocDuHaut(lignes(), 'concurrency') ?? []).slice(1).map((l) => l.trim()).filter(Boolean);
    // One run on the Worker at a time: a rewind never runs beside a deploy, a
    // rollback or a key rotation. A waiting run a newer one replaces shows
    // « cancelled » and is started again; it never began, so nothing changed.
    expect(conc.sort()).toEqual(['cancel-in-progress: false', 'group: storefront-service']);
  });

  it('runs one job, on main only, behind the production environment, with the release guard in its rescue form as its first run step', () => {
    const { tache, pas } = laTache();
    expect(tache.lignes.filter((l) => /^ {4}if:/.test(l))).toEqual(["    if: github.ref == 'refs/heads/main'"]);
    expect(tache.lignes.filter((l) => /^ {4}environment:/.test(l))).toEqual(['    environment: production']);

    const premierRun = pas.findIndex((p) => scriptDe(p) !== '');
    // `secours`: main's newest commit with a green push run of ci, whatever a
    // newer scheduled run says — a red board must not lock the way back.
    expect(scriptDe(pas[premierRun]!).trim()).toBe('bash scripts/release-guard.sh secours');
    expect(pas[premierRun]!.join('\n')).toMatch(/^\s+GH_TOKEN: \$\{\{ github\.token \}\}\s*$/m);
    // Only the checkout of this commit may come before the guard.
    for (const avant of pas.slice(0, premierRun)) {
      expect(cleDe(avant, 'uses') ?? '').toMatch(/^actions\/checkout@[0-9a-f]{40}\b/);
    }
  });

  it('masks the object\'s name the moment it reads it, in the step right after the guard, before any other step touches it', () => {
    const { pas, texte } = laTache();
    const garde = pas.findIndex((p) => scriptDe(p).trim() === 'bash scripts/release-guard.sh secours');
    const lecteurs = texte.map((t, i) => (/GITHUB_EVENT_PATH|\bnom\b/.test(t) ? i : -1)).filter((i) => i >= 0);
    expect(lecteurs.length).toBeGreaterThan(0);
    const masque = lecteurs[0]!;
    expect(masque).toBe(garde + 1);

    const script = scriptDe(pas[masque]!);
    expect(script).toMatch(/GITHUB_EVENT_PATH/);
    expect(script).toMatch(/::add-mask::/);
    // A name with a line break would be masked only up to the break; an empty
    // or overlong one is refused here, before the Worker would refuse it.
    expect(script).toMatch(/\\r|\\n|\[\\r\\n\]/);
    expect(script).toMatch(/\b200\b/);
    expect(script).toMatch(/exit 1|process\.exit\(1\)|exitCode\s*=\s*1/);
  });

  it('never writes the name as an expression, anywhere in the file (an env: value is printed before a mask applies)', () => {
    const tout = lire();
    expect(tout).not.toMatch(/inputs\.nom\b/);
    expect(tout).not.toMatch(/inputs\[\s*['"]nom['"]\s*\]/);
    expect(tout).not.toMatch(/github\.event\.inputs/);
    expect(tout).not.toMatch(/toJSON\(\s*(inputs|github)/);
    expect(tout).not.toMatch(/^run-name:/m);
  });

  it('makes one key for this run only: generated, masked, then piped onto the Worker — and it never leaves that step', () => {
    const tout = lire();
    const { pas, texte } = laTache();
    expect(tout.match(/secret put/g)).toHaveLength(1);
    const ici = texte.findIndex((t) => /secret put/.test(t));
    const script = scriptDe(pas[ici]!);

    const genere = script.indexOf('openssl rand -hex 32');
    const masque = script.indexOf('::add-mask::');
    const pose = script.search(/\|\s*pnpm exec wrangler secret put RESTAURATION_CLE\b/);
    expect(genere).toBeGreaterThanOrEqual(0);
    expect(masque).toBeGreaterThan(genere);
    expect(pose).toBeGreaterThan(masque);
    // A put that fails is named, never only red: a rolled-back Worker refuses it (wrangler 4, code 10215).
    const ligne = script.slice(pose, script.indexOf('\n', pose));
    expect(ligne).toMatch(/^\| pnpm exec wrangler secret put RESTAURATION_CLE \|\| \{ echo "::error title=The key could not be put::[^"\n]*"; exit 1; \}$/);
    expect(ligne).toMatch(/Nothing was changed/);
    expect(ligne).toMatch(/release the fix from main first, then run again/);
    expect(cleDe(pas[ici]!, 'working-directory')).toBe('services/storefront-service');
    expect(pas[ici]!.join('\n')).toMatch(/^\s+CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}\s*$/m);

    // The key lives in that shell alone: never handed to a later step.
    expect(tout).not.toMatch(/GITHUB_ENV|GITHUB_OUTPUT/);
    // The name's mask step comes first.
    const masqueNom = texte.findIndex((t) => /GITHUB_EVENT_PATH/.test(t));
    expect(ici).toBeGreaterThan(masqueNom);
  });

  it('waits at most 90 s for the key to open the door, asking with `regarder`', () => {
    const { pas, texte } = laTache();
    const script = scriptDe(pas[texte.findIndex((t) => /secret put/.test(t))]!);
    expect(script).toMatch(/\b90\b/);
    expect(script).toMatch(/\b401\b/);
    expect(script).toMatch(/regarder/);
    // A live Worker released before the door answers 401 there too (the session write gate).
    const fin = script.slice(script.indexOf('after 90 s'));
    const ligne = fin.slice(0, fin.indexOf('\n'));
    expect(ligne).toMatch(/or the live Worker is a release from before the door/);
    expect(ligne).toMatch(/release it from main first/);
    expect(ligne).toMatch(/Nothing was changed/);
  });

  it('bounds every wait: each call to the door 30 s, the step that holds the key 10 min, the job 20 min', () => {
    const { tache, pas, texte } = laTache();
    const ici = texte.findIndex((t) => /secret put/.test(t));
    const script = scriptDe(pas[ici]!);
    const appel = script.split('\n').filter((l) => /\bcurl\b/.test(l));
    expect(appel).toHaveLength(1);
    expect(appel[0]).toMatch(/\bcurl -sS -m 30 /);
    expect(cleDe(pas[ici]!, 'timeout-minutes')).toBe('10');
    expect(tache.lignes.filter((l) => /^ {4}timeout-minutes:/.test(l))).toEqual(['    timeout-minutes: 20']);
  });

  it('a key the wrangler stand-in refuses to put: the run says so, and never calls the door', () => {
    const { pas, texte } = laTache();
    const script = scriptDe(pas[texte.findIndex((t) => /secret put/.test(t))]!);
    const inputs = { classe: 'ORDER', nom: 'ord-quote-essai', action: 'regarder' };
    const env = { CLASSE: 'ORDER', ACTION: 'regarder', INSTANT: '', MARQUE: '', BASE: 'https://storefront-service.exemple' };

    const refuse = jouer(script, { ...env, FAUX_POSE: '1' }, inputs);
    expect(refuse.code, refuse.sortie).toBe(1);
    expect(refuse.sortie).toContain('::error title=The key could not be put::');
    expect(refuse.journal).toEqual(['pnpm exec wrangler secret put RESTAURATION_CLE (a 64-hex key on stdin)']);

    // The control: the same run with the put accepted reaches the door.
    const pose = jouer(script, env, inputs);
    expect(pose.code, pose.sortie).toBe(0);
    expect(pose.sortie).not.toContain('The key could not be put');
    expect(pose.journal).toEqual(['pnpm exec wrangler secret put RESTAURATION_CLE (a 64-hex key on stdin)', 'curl regarder', 'curl regarder']);
  });

  it('sends the key only as a header read from stdin, and never asks curl to print headers', () => {
    const tout = lire().split('\n').map(sansCommentaire);
    const avecCle = tout.filter((l) => /Authorization/.test(l));
    expect(avecCle.length).toBeGreaterThan(0);
    for (const l of avecCle) expect(l).toMatch(/printf .*\|\s*curl\b.*-H @-/);
    for (const l of tout.filter((x) => /\bcurl\b/.test(x))) {
      expect(l).not.toMatch(/\s(-v|--verbose|--trace\S*|-i|--include|-D|--dump-header)\b/);
    }
  });

  it('after restaurer, prints the undo instruction, restarts the object, then reads its new moment', () => {
    const { pas, texte } = laTache();
    const script = scriptDe(pas[texte.findIndex((t) => /secret put/.test(t))]!);
    const annuler = script.indexOf('to undo, run this again with action restaurer and marque');
    expect(annuler).toBeGreaterThanOrEqual(0);
    const redemarre = script.indexOf('redemarrer', annuler);
    expect(redemarre).toBeGreaterThan(annuler);
    expect(script.indexOf('regarder', redemarre)).toBeGreaterThan(redemarre);
  });

  it('a rewind whose restart did not answer 202 is named ARMED, with how to fire it now or cancel it; a slow restart is read again for 30 s', () => {
    const { pas, texte } = laTache();
    const script = scriptDe(pas[texte.findIndex((t) => /secret put/.test(t))]!);
    const annuler = script.indexOf('to undo, run this again with action restaurer and marque');
    // The restart is asked in a way set -e cannot cut short: no answer at all is a failure too.
    const redemarre = script.slice(annuler).search(/CODE=\$\(appeler redemarrer "" ""\) \|\| CODE=/);
    expect(redemarre).toBeGreaterThanOrEqual(0);
    const apres = script.slice(annuler + redemarre);
    const arme = apres.indexOf('::error title=The rewind is set but the object did not restart::');
    expect(arme).toBeGreaterThan(0);
    const ligne = apres.slice(arme, apres.indexOf('\n', arme));
    expect(ligne).toMatch(/next restart, whenever that is/);
    expect(ligne).toMatch(/To make it happen now, run again with action redemarrer/);
    expect(ligne).toMatch(/To cancel it, run again with action restaurer and marque \$RETOUR/);
    expect(apres.indexOf('exit 1', arme)).toBeGreaterThan(arme);
    // After the 202: the read is retried every 3 s for up to 30 s before it is a failure.
    const relu = apres.slice(arme);
    const essai = relu.search(/SECONDS \+ 30\b/);
    expect(essai).toBeGreaterThan(0);
    const boucle = relu.slice(essai);
    expect(boucle).toMatch(/appeler regarder "" ""\) \|\| CODE=/);
    expect(boucle).toMatch(/sleep 3\b/);
  });

  /** The `restaurer)` branch of the act, up to the next action. */
  function brancheRestaurer(): string {
    const { pas, texte } = laTache();
    const script = scriptDe(pas[texte.findIndex((t) => /secret put/.test(t))]!);
    const debut = script.search(/^\s*restaurer\)\s*$/m);
    expect(debut).toBeGreaterThan(0);
    const fin = debut + script.slice(debut).search(/^\s*redemarrer\)\s*$/m);
    expect(fin).toBeGreaterThan(debut);
    return script.slice(debut, fin);
  }

  it('a restore whose answer is lost or 5xx is named « may be set », with the bookmark from just before to cancel it; a 4xx set nothing', () => {
    const b = brancheRestaurer();
    // The bookmark from just before, read and printed BEFORE the restore is asked.
    const lu = b.search(/CODE=\$\(appeler regarder "" ""\) \|\| CODE=/);
    const avant = b.search(/AVANT=\$\(lire maintenant\)/);
    const dit = b.search(/echo "[^"\n]*\$AVANT/);
    const demande = b.search(/CODE=\$\(appeler restaurer "" "\$MARQUE"\) \|\| CODE="no answer"/);
    expect(lu).toBeGreaterThan(0);
    expect(avant).toBeGreaterThan(lu);
    expect(dit).toBeGreaterThan(avant);
    expect(demande, 'the restore call is guarded: set -e must not swallow a lost answer').toBeGreaterThan(dit);
    // No restore is asked without a bookmark-shaped one to cancel it with.
    expect(b.slice(avant, demande)).toContain('^[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{32}$');
    const apres = b.slice(demande);
    const peutEtre = apres.indexOf('::error title=The rewind may be set::');
    expect(peutEtre).toBeGreaterThan(0);
    const ligne = apres.slice(peutEtre, apres.indexOf('\n', peutEtre));
    // The cancel is ONE run: its own restore restarts the object. No second step named.
    expect(ligne).toMatch(/run again with action restaurer and marque \$AVANT\."$/);
    expect(ligne).not.toMatch(/redemarrer/);
    expect(apres.indexOf('exit 1', peutEtre)).toBeGreaterThan(peutEtre);
    // The two answers given before any rewind is set are read by their raison, before « may be set ».
    const raison = apres.search(/RAISON=\$\(lire raison 2>\/dev\/null\) \|\| RAISON=""/);
    expect(raison).toBeGreaterThan(0);
    expect(raison).toBeLessThan(peutEtre);
    const tri = apres.slice(raison, peutEtre);
    expect(tri).toContain('[ "$CODE" = "501" ] && [ "$RAISON" = "restauration_indisponible" ]');
    expect(tri).toContain('[ "$CODE" = "503" ] && [ "$RAISON" = "classe_indisponible" ]');
    expect(tri).toMatch(/::error title=Nothing was set::[^\n]*\$RAISON/);
    // A 4xx is the door's own refusal, before any object: nothing was set.
    expect(apres).toMatch(/^\s*4\?\?\)[^\n]*::error title=Nothing was set::[^\n]*exit 1/m);
    // Both errors come before anything that treats the restore as done.
    expect(peutEtre).toBeLessThan(apres.indexOf('RETOUR='));
  });

  it('run under bash: only 501 restauration_indisponible and 503 classe_indisponible say « Nothing was set »; every other failed restore says « may be set » with the bookmark from just before', () => {
    const { pas, texte } = laTache();
    const script = scriptDe(pas[texte.findIndex((t) => /secret put/.test(t))]!);
    const inputs = { classe: 'ORDER', nom: 'ord-quote-essai', action: 'restaurer' };
    const env = { CLASSE: 'ORDER', ACTION: 'restaurer', INSTANT: '', MARQUE: MARQUE_VOULUE, BASE: 'https://storefront-service.exemple' };
    const avantLaRestauration = ['pnpm exec wrangler secret put RESTAURATION_CLE (a 64-hex key on stdin)', 'curl regarder', 'curl regarder', 'curl restaurer'];

    for (const [reponse, raison] of [
      ['501 {"ok":false,"raison":"restauration_indisponible"}', 'restauration_indisponible'],
      ['503 {"ok":false,"raison":"classe_indisponible"}', 'classe_indisponible'],
    ] as const) {
      const j = jouer(script, { ...env, FAUX_RESTAURER: reponse }, inputs);
      expect(j.code, `${reponse}\n${j.sortie}`).toBe(1);
      const ligne = j.sortie.split('\n').find((l) => l.startsWith('::error title=Nothing was set::')) ?? '';
      expect(ligne, `${reponse}\n${j.sortie}`).toContain(raison);
      expect(j.sortie, reponse).not.toContain('may be set');
      expect(j.journal, reponse).toEqual(avantLaRestauration);
    }

    for (const reponse of [
      '501 {"ok":false,"raison":"autre_chose"}',
      '501 {"ok":false}',
      '501 {"ok":false,"raison":"classe_indisponible"}',
      '503 {"ok":false,"raison":"restauration_indisponible"}',
      '503 {"ok":false}',
      '500 {"ok":false,"raison":"restauration_indisponible"}',
      // RESTAURATION-TRACE-2 — the door's own answer when its call to the object failed.
      '500 {"ok":false,"raison":"appel_echoue"}',
      '502 <html>bad gateway</html>',
      'perdu',
    ]) {
      const j = jouer(script, { ...env, FAUX_RESTAURER: reponse }, inputs);
      expect(j.code, `${reponse}\n${j.sortie}`).toBe(1);
      const ligne = j.sortie.split('\n').find((l) => l.startsWith('::error title=The rewind may be set::')) ?? '';
      expect(ligne, `${reponse}\n${j.sortie}`).toContain(`run again with action restaurer and marque ${MARQUE_AVANT}.`);
      expect(ligne, reponse).not.toContain('redemarrer');
      expect(j.sortie, reponse).not.toContain('Nothing was set');
      // Never restarted: the cancel run's own restore restarts it.
      expect(j.journal, reponse).toEqual(avantLaRestauration);
    }

    // The control: a 200 with its undo bookmark restarts the object and reads it again.
    const ok = jouer(script, { ...env, FAUX_RESTAURER: `200 {"ok":true,"retour":"${MARQUE_AVANT}"}` }, inputs);
    expect(ok.code, ok.sortie).toBe(0);
    expect(ok.sortie).toContain(`::notice title=Retour::to undo, run this again with action restaurer and marque ${MARQUE_AVANT}`);
    expect(ok.journal).toEqual([...avantLaRestauration, 'curl redemarrer', 'curl regarder']);
  });

  it('a 200 with no undo bookmark, or one not in its shape, stops before the restart and names the way back', () => {
    const b = brancheRestaurer();
    const retour = b.search(/RETOUR=\$\(lire retour\) \|\| RETOUR=""/);
    expect(retour, 'reading retour is guarded: a body that is not JSON must not kill the step blind').toBeGreaterThan(0);
    const apres = b.slice(retour);
    const forme = apres.search(/\[\[ "\$RETOUR" =~ \^\[0-9a-f\]\{8\}-\[0-9a-f\]\{8\}-\[0-9a-f\]\{8\}-\[0-9a-f\]\{32\}\$ \]\]/);
    expect(forme).toBeGreaterThan(0);
    const sans = apres.indexOf('::error title=The rewind is set but no undo bookmark came back::');
    expect(sans).toBeGreaterThan(forme);
    const ligne = apres.slice(sans, apres.indexOf('\n', sans));
    expect(ligne).toMatch(/restaurer and marque \$AVANT/);
    const sortie = apres.indexOf('exit 1', sans);
    expect(sortie).toBeGreaterThan(sans);
    // Never restarted, never « undo with » an empty bookmark.
    expect(apres.indexOf('appeler redemarrer')).toBeGreaterThan(sortie);
    expect(apres.indexOf('to undo, run this again')).toBeGreaterThan(sortie);
  });

  it('talks only to the storefront Worker, at the address rollback.yml already uses', () => {
    const tout = lire();
    const base = adresseDuWorker();
    expect(tout).toContain(base);
    expect(tout).toContain('/ops/restauration');
    const adresses = [...tout.matchAll(/https:\/\/[^\s"'`)]+/g)].map((m) => m[0]);
    for (const a of adresses) {
      expect(a.startsWith(base) || /^https:\/\/(x-access-token:\$\{PLATFORM_CONTRACTS_READ_TOKEN\}@)?github\.com\/beurni2\/platform-contracts$/.test(a), a).toBe(true);
    }
  });

  it('removes the key in every outcome, and fails loudly if it is still on the Worker', () => {
    const { pas } = laTache();
    const dernier = pas[pas.length - 1]!;
    expect(cleDe(dernier, 'if')).toBe('always()');
    expect(cleDe(dernier, 'working-directory')).toBe('services/storefront-service');
    expect(dernier.join('\n')).toMatch(/^\s+CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}\s*$/m);
    const script = scriptDe(dernier);
    expect(script).toMatch(/set -euo pipefail/);
    const retire = script.search(/pnpm exec wrangler secret delete RESTAURATION_CLE\b/);
    expect(retire).toBeGreaterThanOrEqual(0);
    const relu = script.indexOf('pnpm exec wrangler secret list', retire);
    expect(relu).toBeGreaterThan(retire);
    expect(script.indexOf('exit 1', relu)).toBeGreaterThan(relu);
  });

  it('trusts no list it could not read: no tool means no key was written; the delete follows the list; an unreadable or still-holding list is red', () => {
    const { pas } = laTache();
    const script = scriptDe(pas[pas.length - 1]!);
    // Never piped into grep under pipefail: a list that cannot be read must be seen, not read as « absent ».
    expect(script).not.toMatch(/secret list\s*\|/);
    // The tool was never installed ⇒ the key step never ran ⇒ no key was written: said, and green.
    const outil = script.search(/if \[ ! -x node_modules\/\.bin\/wrangler \]; then/);
    expect(outil).toBeGreaterThanOrEqual(0);
    const vert = script.indexOf('exit 0', outil);
    expect(vert).toBeGreaterThan(outil);
    expect(script.indexOf('wrangler secret')).toBeGreaterThan(vert);
    // Two reads into a file, each checked; the delete between them, only when the first list holds the key.
    const lectures = [...script.matchAll(/if ! pnpm exec wrangler secret list > "\$LISTE"; then/g)].map((m) => m.index!);
    expect(lectures).toHaveLength(2);
    const retire = script.search(/pnpm exec wrangler secret delete RESTAURATION_CLE\b/);
    expect(lectures[0]!).toBeLessThan(retire);
    expect(lectures[1]!).toBeGreaterThan(retire);
    const tient = script.slice(lectures[0]!, retire).search(/if grep -q '"name": \*"RESTAURATION_CLE"' "\$LISTE"; then/);
    expect(tient).toBeGreaterThan(0);
    for (const at of lectures) {
      const bloc = script.slice(at, at + script.slice(at).search(/\n\s*fi\s*\n/));
      expect(bloc, 'an unreadable list').toMatch(/::error[^\n]*may still be on the Worker/);
      expect(bloc, 'an unreadable list').toMatch(/exit 1/);
    }
    const fin = script.slice(lectures[1]!);
    const encore = fin.search(/if grep -q '"name": \*"RESTAURATION_CLE"' "\$LISTE"; then/);
    expect(encore).toBeGreaterThan(0);
    expect(fin.slice(encore)).toMatch(/::error[^\n]*Workers & Pages[^\n]*RESTAURATION_CLE/);
    expect(fin.indexOf('exit 1', encore)).toBeGreaterThan(encore);
  });

  it('a delete that fails is named « Clé encore posée », with the way to remove the key by hand', () => {
    const { pas } = laTache();
    const script = scriptDe(pas[pas.length - 1]!);
    const ligne = script.split('\n').find((l) => /wrangler secret delete RESTAURATION_CLE\b/.test(l)) ?? '';
    expect(ligne.trim()).toMatch(/^printf 'y\\n' \| pnpm exec wrangler secret delete RESTAURATION_CLE \|\| \{ echo "::error title=Clé encore posée::[^"\n]*"; exit 1; \}$/);
    expect(ligne).toMatch(/Cloudflare dashboard, Workers & Pages, storefront-service, Settings, Variables and Secrets, RESTAURATION_CLE, delete/);
  });

  it('no annotation title holds a comma (a comma there starts the command\'s next property, so it would cut the title)', () => {
    const titres = [...lire().matchAll(/::(?:error|notice|warning) title=([^:\n]*)::/g)].map((m) => m[1]!);
    expect(titres.length).toBeGreaterThan(8);
    for (const t of titres) expect(t, t).not.toContain(',');
  });

  it('run under bash: the mask step refuses a Re-run of restaurer (it replays the same inputs) before anything is touched', () => {
    const { pas, texte } = laTache();
    const masque = scriptDe(pas[texte.findIndex((t) => /GITHUB_EVENT_PATH/.test(t))]!);
    const essai = (action: string, tentative: string): Jeu =>
      jouer(masque, { GITHUB_RUN_ATTEMPT: tentative }, { classe: 'ORDER', nom: 'ord-quote-essai', action });

    const rejoue = essai('restaurer', '2');
    expect(rejoue.code, rejoue.sortie).toBe(1);
    expect(rejoue.sortie).toContain('start a new run; Re-run would rewind again');
    expect(rejoue.sortie).toMatch(/Nothing was touched/);
    // The name is masked first, whatever is refused after.
    expect(rejoue.sortie).toContain('::add-mask::ord-quote-essai');
    expect(rejoue.journal).toEqual([]);

    for (const [action, tentative] of [['restaurer', '1'], ['regarder', '2'], ['redemarrer', '3'], ['regarder', '1']] as const) {
      const j = essai(action, tentative);
      expect(j.code, `${action} ${tentative}\n${j.sortie}`).toBe(0);
      expect(j.sortie).toContain('::add-mask::ord-quote-essai');
      expect(j.sortie).not.toContain('Re-run');
    }
  });

  it('writes nothing else: no other key, no deploy, no rollback, no build, no other secret', () => {
    const tout = lire();
    const ecritures = [...tout.matchAll(/wrangler\s+secret\s+(put|delete|bulk)\s*(\S*)/g)];
    expect(ecritures.map((m) => `${m[1]} ${m[2]}`).sort()).toEqual(['delete RESTAURATION_CLE', 'put RESTAURATION_CLE']);
    // Line by line, as the release gate reads it: `\s` must not run on past a line's end.
    for (const l of tout.split('\n')) {
      expect(l).not.toMatch(/wrangler(\s+\S+)*\s+(deploy|rollback)\b/);
      expect(l).not.toMatch(/pnpm build|bundle:worker|esbuild|wrangler\s+(d1|kv|r2|queues)\b/);
    }
    expect(tout).not.toMatch(/SANDBOX_CONFIRM_SECRET/);
    const secrets = new Set([...tout.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]));
    expect([...secrets].sort()).toEqual(['CLOUDFLARE_API_TOKEN', 'PLATFORM_CONTRACTS_READ_TOKEN']);
  });

  it('passes the release-chain gate as it stands (SHA pins, no npx, permissions, the guard first)', () => {
    let sortie = '';
    let code = 0;
    try {
      sortie = execFileSync('node', ['scripts/gates/deploy-chain-locked.mjs', FICHIER], { cwd: RACINE, encoding: 'utf8', stdio: 'pipe' });
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      code = e.status ?? 1;
      sortie = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    expect(sortie).not.toMatch(/FAILED|ERROR/);
    expect(sortie).toMatch(/^deploy-chain-locked OK — 1 workflow\(s\)/);
    expect(code).toBe(0);
  });
});

/**
 * RESTAURATION-TRACE-2 — what the run tells the founder about WHICH object it
 * touched, without its name, and whether the book really restarted.
 */
describe('RESTAURATION-TRACE-2 — the fingerprint on every act, and a restart that did not happen said as such', () => {
  const NOM = 'ord-quote-essai';
  const inputs = (action: string) => ({ classe: 'ORDER', nom: NOM, action });
  const env = (action: string, extra: Record<string, string> = {}) => ({
    CLASSE: 'ORDER', ACTION: action, INSTANT: '', MARQUE: action === 'restaurer' ? MARQUE_VOULUE : '', BASE: 'https://storefront-service.exemple', ...extra,
  });
  const leScript = (): string => {
    const { pas, texte } = laTache();
    return scriptDe(pas[texte.findIndex((t) => /secret put/.test(t))]!);
  };
  const LIGNE = `empreinte (this object's fingerprint): ${EMPREINTE}`;
  const restaurerOk = { FAUX_RESTAURER: `200 {"ok":true,"retour":"${MARQUE_VOULUE}","empreinte":"${EMPREINTE}"}` };

  it('run under bash: regarder prints the fingerprint line and writes it, with the act and the bookmark, to the run summary — never the name', () => {
    const j = jouer(leScript(), env('regarder'), inputs('regarder'));
    expect(j.code, j.sortie).toBe(0);
    expect(j.sortie.split('\n')).toContain(LIGNE);
    expect(j.resume).toContain(LIGNE);
    expect(j.resume).toContain('regarder');
    expect(j.resume).toContain(MARQUE_AVANT);
    expect(j.resume).not.toContain(NOM);
  });

  it('run under bash: restaurer prints the fingerprint line, and its summary holds the act, the bookmark before, the undo bookmark and the bookmark after', () => {
    const j = jouer(leScript(), env('restaurer', restaurerOk), inputs('restaurer'));
    expect(j.code, j.sortie).toBe(0);
    expect(j.sortie.split('\n')).toContain(LIGNE);
    expect(j.resume).toContain(LIGNE);
    expect(j.resume).toContain('restaurer');
    for (const marque of [MARQUE_AVANT, MARQUE_VOULUE, MARQUE_APRES]) expect(j.resume, marque).toContain(marque);
    expect(j.resume).not.toContain(NOM);
  });

  it('run under bash: redemarrer prints the fingerprint line and writes it to the summary', () => {
    const j = jouer(leScript(), env('redemarrer'), inputs('redemarrer'));
    expect(j.code, j.sortie).toBe(0);
    expect(j.sortie.split('\n')).toContain(LIGNE);
    expect(j.resume).toContain(LIGNE);
    expect(j.resume).toContain('redemarrer');
  });

  // PIN EVOLVED (EMPREINTE-CLE-1): the warning names the missing fingerprint key first.
  const SANS =
    '::warning title=No fingerprint::the door gave no fingerprint for this object, so this run cannot be found by it later. The service has no fingerprint key yet (docs/runbooks/RESTAURATION.md section 6) or is a release from before fingerprints; the act goes on.';

  it('run under bash: a fingerprint missing or not in its 64-lowercase-hex shape is never printed as one nor written to the summary, says so in one warning, and the act goes on', () => {
    const cas: [string, Record<string, string>][] = [
      ['missing', { FAUX_SANS_EMPREINTE: '1' }],
      ['empty', { FAUX_EMPREINTE: '' }],
      ['the name', { FAUX_EMPREINTE: NOM }],
      ['upper-case', { FAUX_EMPREINTE: EMPREINTE.toUpperCase() }],
      ['63 hex', { FAUX_EMPREINTE: EMPREINTE.slice(1) }],
      ['65 hex', { FAUX_EMPREINTE: `${EMPREINTE}a` }],
    ];
    for (const [quoi, extra] of cas) {
      const j = jouer(leScript(), env('regarder', extra), inputs('regarder'));
      expect(j.code, `${quoi}\n${j.sortie}`).toBe(0);
      expect(j.sortie.split('\n').filter((l) => l.startsWith("empreinte (this object's fingerprint)")), quoi).toEqual([]);
      expect(j.sortie.split('\n').filter((l) => l === SANS), quoi).toHaveLength(1);
      // The act went on: the bookmark is read, printed and written down.
      expect(j.sortie.split('\n'), quoi).toContain(`maintenant (this book now): ${MARQUE_AVANT}`);
      expect(j.resume, quoi).toContain(MARQUE_AVANT);
      if (extra['FAUX_EMPREINTE']) expect(j.resume, quoi).not.toContain(extra['FAUX_EMPREINTE']);
      expect(j.resume, quoi).not.toContain(NOM);
    }
    // restaurer and redemarrer go on too, with the same one warning.
    const r = jouer(leScript(), env('restaurer', { ...restaurerOk, FAUX_SANS_EMPREINTE: '1' }), inputs('restaurer'));
    expect(r.code, r.sortie).toBe(0);
    expect(r.sortie.split('\n').filter((l) => l === SANS)).toHaveLength(1);
    expect(r.journal.slice(-3)).toEqual(['curl restaurer', 'curl redemarrer', 'curl regarder']);
    const d = jouer(leScript(), env('redemarrer', { FAUX_SANS_EMPREINTE: '1' }), inputs('redemarrer'));
    expect(d.code, d.sortie).toBe(0);
    expect(d.sortie.split('\n').filter((l) => l === SANS)).toHaveLength(1);
    // The control: a fingerprint in its shape gives no warning.
    expect(jouer(leScript(), env('regarder'), inputs('regarder')).sortie).not.toContain('No fingerprint');
  });

  it('run under bash: a book whose bookmark after the restart is still the one from just before goes red, as « still waiting », with the way to fire it or undo it', () => {
    const j = jouer(leScript(), env('restaurer', { ...restaurerOk, FAUX_APRES: MARQUE_AVANT }), inputs('restaurer'));
    expect(j.code, j.sortie).toBe(1);
    expect(j.sortie.split('\n'), j.sortie).toContain(
      `::error title=Rewind still waiting::the rewind is still waiting: the book has not restarted (its bookmark is still ${MARQUE_AVANT}). To make it happen now, run again with action redemarrer. To cancel it, run again with action restaurer and marque ${MARQUE_VOULUE}`,
    );
    // It was asked to restart, and read again: the red is about what the book says after.
    expect(j.journal).toEqual(['pnpm exec wrangler secret put RESTAURATION_CLE (a 64-hex key on stdin)', 'curl regarder', 'curl regarder', 'curl restaurer', 'curl redemarrer', 'curl regarder']);
    // The control: a bookmark that moved stays green.
    const ok = jouer(leScript(), env('restaurer', restaurerOk), inputs('restaurer'));
    expect(ok.code, ok.sortie).toBe(0);
    expect(ok.sortie).not.toContain('still waiting');
  });

  it('run under bash: the door\'s 500 appel_echoue (its call to the object failed) is red for regarder, and « The rewind may be set » for restaurer', () => {
    const echec = '500 {"ok":false,"raison":"appel_echoue"}';
    const lu = jouer(leScript(), env('regarder', { FAUX_REGARDER: echec }), inputs('regarder'));
    expect(lu.code, lu.sortie).toBe(1);
    expect(lu.sortie.split('\n')).toContain(`regarder answered 500: {"ok":false,"raison":"appel_echoue"}`);
    expect(lu.sortie).not.toContain('maintenant (');
    const r = jouer(leScript(), env('restaurer', { FAUX_RESTAURER: echec }), inputs('restaurer'));
    expect(r.code, r.sortie).toBe(1);
    expect(r.sortie.split('\n')).toContain(
      `::error title=The rewind may be set::Its answer was lost (500), and the object may have set the rewind before that. To cancel it, run again with action restaurer and marque ${MARQUE_AVANT}.`,
    );
    expect(r.sortie).not.toContain('Nothing was set');
  });

  it('run under bash: a marque not in a bookmark\'s shape is never written to the summary nor printed; the door refuses it and the run is red, « Nothing was set »', () => {
    const faux = 'pv:0f0e0d0c-0000-4000-8000-00000000abcd';
    const j = jouer(leScript(), env('restaurer', { MARQUE: faux, FAUX_RESTAURER: '400 {"ok":false,"raison":"champ_invalide","champ":"marque"}' }), inputs('restaurer'));
    expect(j.code, j.sortie).toBe(1);
    expect(j.sortie.split('\n')).toContain('::error title=Nothing was set::restaurer answered 400: the door refused it before the book was touched.');
    expect(j.sortie).not.toContain('0f0e0d0c-0000-4000-8000-00000000abcd');
    expect(j.resume).not.toContain('0f0e0d0c-0000-4000-8000-00000000abcd');
    expect(j.resume).not.toContain('marque (the moment asked for)');
    // The control: a marque in its shape is written down, as asked.
    const ok = jouer(leScript(), env('restaurer', restaurerOk), inputs('restaurer'));
    expect(ok.resume).toContain(`marque (the moment asked for): ${MARQUE_VOULUE}`);
  });

  it('the « still waiting » check reads the bookmark after against AVANT, after the read that follows the restart', () => {
    const script = leScript();
    const debut = script.search(/^\s*restaurer\)\s*$/m);
    const b = script.slice(debut, debut + script.slice(debut).search(/^\s*redemarrer\)\s*$/m));
    const relu = b.search(/SECONDS \+ 30\b/);
    const attente = b.indexOf('::error title=Rewind still waiting::');
    expect(relu).toBeGreaterThan(0);
    expect(attente).toBeGreaterThan(relu);
    expect(b.slice(relu, attente)).toMatch(/"\$AVANT"/);
    expect(b.indexOf('exit 1', attente)).toBeGreaterThan(attente);
  });
});
