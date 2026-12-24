import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Two release steps run under bash, as the runner would run them.
 *
 * - storefront-deploy: the check that Séra accepts Shop+'s intake key on
 *   Shop+'s door and refuses it on Boutik+'s. Every answer Séra can give —
 *   the two expected ones, a refusal, an outage, no answer at all — must end
 *   in the line that names it, and never print the key or Séra's address.
 * - sandbox-payment: the order id read from the event file, checked whole,
 *   and masked before anything else prints.
 *
 * Only `curl` is stood in (it would reach Séra). bash and node are the real
 * ones, and each script is read from the workflow file inside its test, so a
 * missing step is a red test.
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
function etape(f: string, nom: string): { pas: string[]; rang: number; toutes: string[][] } {
  const toutes = etapes(lire(f));
  const rang = toutes.findIndex((p) => nomDe(p) === nom);
  expect(rang, `step « ${nom} » in ${f}`).toBeGreaterThanOrEqual(0);
  return { pas: toutes[rang]!, rang, toutes };
}

// Séra's stand-in. It answers each door with the code the test gives it, or
// with nothing at all (« perdu »: curl's own failure, which -w still writes
// as 000). Every call is written down: method, door, how the key came, body.
const FAUX_CURL = `#!/usr/bin/env bash
set -u
methode=GET; url=""; corps=""; cle="aucune"
while [ $# -gt 0 ]; do
  case "$1" in
    -X) methode="$2"; shift 2 ;;
    -H) case "$2" in "Authorization: Bearer "*) if [ "\${2#Authorization: Bearer }" = "$FAUX_CLE" ]; then cle="la-cle"; else cle="autre"; fi ;; esac; shift 2 ;;
    -d) corps="$2"; shift 2 ;;
    -o|-w|--max-time) shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
porte="\${url#"$FAUX_BASE"}"
echo "$methode $porte $cle $corps" >> "$FAUX_JOURNAL"
case "$porte" in
  /intake/funding) reponse="$FAUX_FUNDING" ;;
  /intake/readiness) reponse="$FAUX_READINESS" ;;
  *) reponse=404 ;;
esac
if [ "$reponse" = "perdu" ]; then printf 000; exit 28; fi
printf '%s' "$reponse"
`;

interface Jeu { code: number; sortie: string; journal: string[] }

function jouer(script: string, env: Record<string, string>, evenement: unknown = {}): Jeu {
  const ici = mkdtempSync(join(tmpdir(), 'sonde-jeu-'));
  try {
    const bin = join(ici, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'curl'), FAUX_CURL, { mode: 0o755 });
    const ev = join(ici, 'evenement.json');
    writeFileSync(ev, JSON.stringify(evenement));
    const journal = join(ici, 'journal');
    writeFileSync(journal, '');
    let code = 0;
    let sortie = '';
    try {
      sortie = execFileSync('bash', ['-c', script], {
        env: { PATH: `${bin}:${process.env['PATH'] ?? ''}`, HOME: ici, GITHUB_EVENT_PATH: ev, FAUX_JOURNAL: journal, ...env },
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

const SONDE = "Check that Séra accepts this key on Shop+'s door, and only there";
const BASE = 'https://sera-intake.exemple.invalid';
const CLE = 'k3y-5h0p-0nly-7e1b9c';

function sonder(funding: string, readiness: string, sans: Partial<Record<'base' | 'cle', true>> = {}): Jeu {
  const { pas } = etape('storefront-deploy.yml', SONDE);
  return jouer(scriptDe(pas), {
    SERA_INTAKE_BASE: sans.base ? '' : `${BASE}/`,
    SERA_INTAKE_SECRET: sans.cle ? '' : CLE,
    FAUX_BASE: BASE,
    FAUX_CLE: CLE,
    FAUX_FUNDING: funding,
    FAUX_READINESS: readiness,
  });
}

/** Neither the key nor Séra's address ever reaches the log. */
function rienDeSecret(j: Jeu): void {
  expect(j.sortie).not.toContain(CLE);
  expect(j.sortie).not.toContain('exemple.invalid');
}

describe('storefront-deploy — the release checks Séra holds its key, on its own door only', () => {
  it('runs last but the always-run rewind-key check, after the key is armed and after every other check, behind production', () => {
    const ls = lire('storefront-deploy.yml');
    expect(ls.some((l) => /^ {4}environment:\s*production\s*$/.test(l))).toBe(true);
    const { rang, toutes } = etape('storefront-deploy.yml', SONDE);
    const arme = toutes.findIndex((p) => /^Arm the Sera intake key/.test(nomDe(p)));
    expect(arme).toBeGreaterThanOrEqual(0);
    expect(rang).toBeGreaterThan(arme);
    expect(rang).toBe(toutes.length - 2);
    expect(nomDe(toutes[toutes.length - 1]!)).toBe('A rewind key left on the service turns this run red (names only)');
  });

  it('400 on its own door and 401 on Boutik+\'s: the key is right, and the release stays green', () => {
    const j = sonder('400', '401');
    expect(j.code).toBe(0);
    expect(j.sortie).toContain('KEY OK');
    expect(j.journal).toEqual(['POST /intake/funding la-cle {}', 'POST /intake/readiness la-cle {}']);
    rienDeSecret(j);
  });

  it('401 on its own door: Séra does not hold this key, said by name', () => {
    const j = sonder('401', '401');
    expect(j.code).toBe(1);
    expect(j.sortie).toContain('::error title=Cle Sera refusee::');
    rienDeSecret(j);
  });

  it('an outage or no answer on its own door is « could not be checked », never a wrong key', () => {
    for (const own of ['503', '500', '404', 'perdu']) {
      const j = sonder(own, '401');
      expect(j.code, own).toBe(1);
      expect(j.sortie, own).toContain('::error title=Cle Sera non verifiee::');
      expect(j.sortie, own).not.toContain('KEY OK');
      expect(j.sortie, own).not.toContain('Cle Sera refusee');
      rienDeSecret(j);
    }
  });

  it('400 on Boutik+\'s door too: the key opens both doors, said by name', () => {
    const j = sonder('400', '400');
    expect(j.code).toBe(1);
    expect(j.sortie).toContain('::error title=Cle Sera trop large::');
    rienDeSecret(j);
  });

  it('an outage or no answer on Boutik+\'s door is « could not be checked », never « too wide »', () => {
    for (const other of ['503', '500', '404', 'perdu']) {
      const j = sonder('400', other);
      expect(j.code, other).toBe(1);
      expect(j.sortie, other).toContain("::error title=Cle Sera non verifiee::Séra answered HTTP");
      expect(j.sortie, other).toContain("on Boutik+'s door");
      expect(j.sortie, other).not.toContain('trop large');
      expect(j.sortie, other).not.toContain('KEY OK');
      rienDeSecret(j);
    }
  });

  it('with no Séra address or no key, it warns, asks Séra nothing, and leaves the release green', () => {
    for (const sans of [{ base: true }, { cle: true }] as const) {
      const j = sonder('400', '401', sans);
      expect(j.code).toBe(0);
      expect(j.sortie).toContain('::warning title=Cle Sera non verifiee::');
      expect(j.journal).toEqual([]);
      rienDeSecret(j);
    }
  });
});

describe('sandbox-payment — the order id is read from the event file, checked whole, masked first', () => {
  const PAS = "Play the provider's confirmation for this order";
  // No SANDBOX_CONFIRM_SECRET: the step stops right after the mask, before it
  // would send anything, which is the part under test.
  const jouerId = (id: unknown): Jeu =>
    jouer(scriptDe(etape('sandbox-payment.yml', PAS).pas), { SANDBOX_CONFIRM_SECRET: '' }, { inputs: { order_id: id } });

  it('an order id or a grouped payment id is masked on the first line the step prints', () => {
    for (const [donne, lu] of [['ord-7Hk2_x', 'ord-7Hk2_x'], ['  grp-a1-b2  ', 'grp-a1-b2'], [`ord-${'a'.repeat(187)}`, `ord-${'a'.repeat(187)}`]] as const) {
      const j = jouerId(donne);
      const lignes = j.sortie.split('\n').filter(Boolean);
      expect(lignes[0], donne).toBe(`::add-mask::${lu}`);
      expect(lignes.slice(1).join('\n'), donne).not.toContain(lu);
      expect(j.sortie, donne).toContain('SANDBOX_CONFIRM_SECRET is unset');
    }
  });

  it('anything else is refused before it is printed, and a second line never gets out', () => {
    for (const donne of ['ord-abc\n::warning::sortie', 'ord-abc\nsecond', 'abc', 'ord-', `ord-${'a'.repeat(188)}`, 'ord-a b', 'pay-abc', '', 42]) {
      const j = jouerId(donne);
      expect(j.code, JSON.stringify(donne)).toBe(1);
      expect(j.sortie, JSON.stringify(donne)).toContain('::error::the id given is not an order id');
      expect(j.sortie, JSON.stringify(donne)).not.toContain('::add-mask::');
      expect(j.sortie, JSON.stringify(donne)).not.toContain('::warning');
      expect(j.sortie, JSON.stringify(donne)).not.toContain('second');
    }
  });

  // PORTE-D-ESSAI-1 — the door tick and the refund tick, from the form to the
  // tool: the step's own env lines are read for them, and the REAL tool says
  // what it was handed. A tick the form offers and the tool never hears would
  // confirm the first payment in its place, in green.
  it('each tick of the form reaches the tool under the name it reads, and both at once are refused by it', () => {
    const cocher = (...coches: string[]): Jeu => {
      const { pas } = etape('sandbox-payment.yml', PAS);
      const env: Record<string, string> = {};
      for (const l of pas) {
        const m = /^ {10}([A-Z_]+): \$\{\{ inputs\.([a-z_]+) \}\}$/.exec(l);
        if (m !== null) env[m[1]!] = String(coches.includes(m[2]!));
      }
      // Port 9 is one fetch refuses to open: nothing can be sent from here.
      return jouer(`cd '${RACINE}'\n${scriptDe(pas)}`, { ...env, STOREFRONT_BASE: 'http://127.0.0.1:9', SANDBOX_CONFIRM_SECRET: 'cle-d-essai' }, { inputs: { order_id: 'ord-abc' } });
    };
    const deux = cocher('paiement_porte', 'remboursement');
    expect(deux.code, deux.sortie).toBe(1);
    expect(deux.sortie).toContain('REFUSING: tick one box only');
    for (const seul of ['paiement_porte', 'remboursement']) expect(cocher(seul).sortie, seul).not.toContain('tick one box only');
    const form = lire('sandbox-payment.yml');
    for (const tick of ['paiement_porte', 'remboursement']) {
      const at = form.indexOf(`      ${tick}:`);
      expect(form.slice(at + 2, at + 5), tick).toEqual(['        required: false', '        type: boolean', '        default: false']);
    }
  });

  it('the id is never written as an expression anywhere in the file', () => {
    const tout = lire('sandbox-payment.yml').map((l) => l.replace(/(^|\s)#.*$/, '')).join('\n');
    expect(tout).not.toMatch(/\$\{\{[^}]*order_id/i);
  });

  // GARDE-MAIN-1 — its key can confirm any order: like rollback and
  // restauration, the one job runs from main only, whatever branch is picked.
  it('the job runs on main only (if: github.ref == refs/heads/main), behind the production environment', () => {
    const ls = lire('sandbox-payment.yml');
    const jobs = ls.findIndex((l) => /^jobs:\s*$/.test(l));
    const taches = ls.slice(jobs + 1).filter((l) => /^ {2}[\w-]+:\s*$/.test(l));
    expect(taches, 'one job').toEqual(['  confirm:']);
    const debut = ls.indexOf('  confirm:');
    const tete = ls.slice(debut + 1, ls.findIndex((l, i) => i > debut && /^ {4}steps:\s*$/.test(l)));
    expect(tete.filter((l) => /^ {4}if:/.test(l))).toEqual(["    if: github.ref == 'refs/heads/main'"]);
    expect(tete).toContain('    environment: production');
  });
});
