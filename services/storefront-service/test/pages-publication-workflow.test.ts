import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The buyer site's publish step (pwa-preview), run under bash as the runner
 * would run it. Only `pnpm` is stood in (it would run wrangler against
 * Cloudflare); bash and node are the real ones, and the script is read from
 * the workflow file inside each test, so a missing step is a red test.
 *
 * What it must prove:
 * - the account the key belongs to is handed to wrangler from « publication »,
 *   so wrangler never has to look the account up by itself;
 * - when Cloudflare refuses the listing, the creation or the upload, the log
 *   says why in a plain sentence and with Cloudflare's error numbers, and
 *   NEVER with Cloudflare's own text: that text can name the account (often
 *   after its owner's email) and the account id, and this log is public. On a
 *   refusal real wrangler also writes the account's name to its normal output
 *   (its « who am I » table); the stand-in does the same;
 * - the pinned address and the first-publish path behave as before;
 * - the build goes to the rehearsal copy first, and to the site only once the
 *   copy answers as it should (APERCU-DES-LIENS-1). The check itself
 *   (scripts/site-answers.sh) is stood in here by its verdict, at the path the
 *   step calls; `site-answers.test.ts` runs the real one.
 */

const RACINE = join(import.meta.dirname, '../../..');
const lire = (f: string): string[] => readFileSync(join(RACINE, '.github/workflows', f), 'utf8').split('\n');

/** The steps of one job's steps: list, each as its lines (indent 6 items). */
function etapesDuJob(ls: string[], job: string): string[][] {
  const debut = ls.findIndex((l) => l === `  ${job}:`);
  expect(debut, `job ${job}`).toBeGreaterThanOrEqual(0);
  const fin = ls.findIndex((l, i) => i > debut && /^ {2}[A-Za-z0-9_-]+:\s*$/.test(l));
  const corps = ls.slice(debut + 1, fin < 0 ? undefined : fin);
  const at = corps.findIndex((l) => /^ {4}steps:\s*$/.test(l));
  expect(at, `steps: in ${job}`).toBeGreaterThanOrEqual(0);
  const out: string[][] = [];
  for (const l of corps.slice(at + 1)) {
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

const PUBLIER = 'Publish the site to its pinned address on Cloudflare Pages';
const etapePublier = (): string[] => {
  const pas = etapesDuJob(lire('pwa-preview.yml'), 'build').find((p) => nomDe(p) === PUBLIER);
  expect(pas, PUBLIER).toBeDefined();
  return pas!;
};

// Cloudflare's own words, as wrangler prints them, carrying what must never
// reach a public log: an account named after its owner's email, and ids.
const COURRIEL = 'fondateur@exemple.invalid';
const ID_COMPTE = '0123abcd0123abcd0123abcd0123abcd';
const ID_AUTRE = '4567ef4567ef4567ef4567ef4567ef45';
const ERREURS: Record<string, string> = {
  auth: `✘ [ERROR] A request to the Cloudflare API (/accounts/${ID_COMPTE}/pages/projects) failed.\n  Authentication error [code: 10000]\n📎 It looks like you are authenticating Wrangler via a custom API token set in an environment variable.\nPlease ensure it has the correct permissions for this operation.\n`,
  plusieurs: `✘ [ERROR] More than one account available but unable to select one in non-interactive mode.\nPlease set the appropriate \`account_id\` in your Wrangler configuration file or assign it to the \`CLOUDFLARE_ACCOUNT_ID\` environment variable.\nAvailable accounts are (\`<name>\`: \`<account_id>\`):\n  \`${COURRIEL}'s Account\`: \`${ID_COMPTE}\`\n  \`Autre\`: \`${ID_AUTRE}\`\n`,
  membres: `✘ [ERROR] Failed to automatically retrieve account IDs for the logged in user.\nIn a non-interactive environment, it is mandatory to specify an account ID, either by assigning its value to CLOUDFLARE_ACCOUNT_ID, or as \`account_id\` in your Wrangler configuration file.\n`,
  'auth-et-membres': `✘ [ERROR] A request to the Cloudflare API (/accounts/${ID_COMPTE}/pages/projects) failed.\n  Authentication error [code: 10000]\n(error handler also failed: Failed to automatically retrieve account IDs for the logged in user.)\n`,
  autre: `✘ [ERROR] A request to the Cloudflare API (/accounts/${ID_COMPTE}/pages/projects) failed.\n  Could not route to /client/v4/accounts/${ID_COMPTE}/pages/projects, perhaps your object identifier is invalid? [code: 7003]\n`,
};

// What real wrangler writes to its NORMAL output after a refusal: the
// account's name and id, a name that may hold brackets.
const QUI = `Getting User settings...\n👋 You are logged in with an User API Token, associated with the account [B+] ${COURRIEL}'s Account.\n│ Account Name │ Account ID │\n│ [B+] ${COURRIEL}'s Account │ ${ID_COMPTE} │\n🔓 To see token permissions visit https://dash.cloudflare.com/${ID_COMPTE}/api-tokens.\n`;

// wrangler's stand-in. `pages project list --json` answers from the state
// file: the project with the address the test gives, no project, or one of
// Cloudflare's refusals on stderr. Every call is written down with whether an
// account id came with it.
const FAUX_PNPM = `#!/usr/bin/env bash
set -u
[ "$1 $2" = "exec wrangler" ] || { echo "unexpected pnpm $*" >&2; exit 97; }
shift 2
compte="sans-compte"; [ -n "\${CLOUDFLARE_ACCOUNT_ID:-}" ] && compte="compte=\${CLOUDFLARE_ACCOUNT_ID}"
echo "$* | $compte" >> "$FAUX_JOURNAL"
etat="$(cat "$FAUX_ETAT")"
case "$1 $2 \${3:-}" in
  "pages project list")
    case "$etat" in
      present) printf '%s' '[{"Project Name":"shop-plus","Project Domains":"shop-plus.pages.dev, achat.exemple.invalid"},{"Project Name":"autre","Project Domains":"autre.pages.dev"}]' ;;
      ailleurs) printf '%s' '[{"Project Name":"shop-plus","Project Domains":"shop-plus-7x2.pages.dev"}]' ;;
      absent) printf '%s' '[]' ;;
      *) printf '%s' "$(cat "$FAUX_QUI")"; printf '%s' "$(cat "$FAUX_ERREUR")" >&2; exit 1 ;;
    esac ;;
  "pages project create")
    if [ "$FAUX_CREATION" = "refus" ]; then printf '%s' "$(cat "$FAUX_QUI")"; printf '%s' "$(cat "$FAUX_ERREUR_AUTH")" >&2; exit 1; fi
    echo present > "$FAUX_ETAT"; echo "✨ Successfully created the 'shop-plus' project." ;;
  "pages deploy "*)
    if [[ "$*" == *"--branch $FAUX_DEPLOI "* ]]; then printf '%s' "$(cat "$FAUX_QUI")"; printf '%s' "$(cat "$FAUX_ERREUR_AUTH")" >&2; exit 1; fi
    echo "✨ Deployment complete! Take a peek over at https://abc123.shop-plus.pages.dev" ;;
  *) echo "unexpected wrangler $*" >&2; exit 98 ;;
esac
`;

/** The check's stand-in: writes down what it was asked, and gives the verdict the test chose. */
const FAUX_CONTROLE = `#!/usr/bin/env bash
echo "site-answers $* | tries=\${TRIES:-24}" >> "$FAUX_JOURNAL"
[ "$FAUX_COPIE" = "bonne" ] || { echo "attempt 1: asked as WhatsApp asks it answered HTTP 200, x-apercu muette"; exit 1; }
`;

interface Jeu { code: number; sortie: string; journal: string[] }

function publier(etat: string, compte: string, refus: { creation?: true; deploi?: 'controle' | 'main'; copie?: true } = {}): Jeu {
  const ici = mkdtempSync(join(tmpdir(), 'pages-jeu-'));
  try {
    const bin = join(ici, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'pnpm'), FAUX_PNPM, { mode: 0o755 });
    // The step runs in the service's folder and calls the check from there.
    const service = join(ici, 'services/storefront-service');
    mkdirSync(service, { recursive: true });
    mkdirSync(join(ici, 'scripts'));
    writeFileSync(join(ici, 'scripts/site-answers.sh'), FAUX_CONTROLE);
    const fichier = (nom: string, contenu: string): string => {
      const p = join(ici, nom);
      writeFileSync(p, contenu);
      return p;
    };
    const journal = fichier('journal', '');
    let code = 0;
    let sortie = '';
    try {
      sortie = execFileSync('bash', ['-c', scriptDe(etapePublier())], {
        cwd: service,
        env: {
          PATH: `${bin}:${process.env['PATH'] ?? ''}`,
          HOME: ici,
          FAUX_JOURNAL: journal,
          FAUX_ETAT: fichier('etat', etat),
          FAUX_ERREUR: fichier('erreur', ERREURS[etat] ?? ''),
          FAUX_ERREUR_AUTH: fichier('erreur-auth', ERREURS['auth']!),
          FAUX_QUI: fichier('qui', QUI),
          FAUX_CREATION: refus.creation ? 'refus' : 'ok',
          FAUX_DEPLOI: refus.deploi ?? 'aucun',
          FAUX_COPIE: refus.copie ? 'mauvaise' : 'bonne',
          CLOUDFLARE_API_TOKEN: 'cle-pages-de-test',
          CLOUDFLARE_ACCOUNT_ID: compte,
          PAGES_PROJECT: 'shop-plus',
          SITE_ADDRESS: 'https://shop-plus.pages.dev',
          REHEARSAL_ADDRESS: 'https://controle.shop-plus.pages.dev',
          PUBLISHED_SHA: 'abc1234',
        },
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

/** Nothing of Cloudflare's own text, and none of what it carries, reaches the log. */
function rienDeCloudflare(j: Jeu): void {
  for (const secret of [COURRIEL, ID_COMPTE, ID_AUTRE, '[ERROR]', '[B+]', 'Account', 'Available accounts', '/client/v4', 'logged in', 'SyntaxError']) {
    expect(j.sortie, secret).not.toContain(secret);
  }
}

describe('pwa-preview — the buyer site goes to its pinned address, and a refusal is told plainly', () => {
  it('the account comes from « publication », beside the Pages key, in the job that publishes', () => {
    const pas = etapePublier();
    expect(pas).toContain('          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}');
    expect(pas).toContain('          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_PAGES_TOKEN }}');
    const ls = lire('pwa-preview.yml');
    const debut = ls.findIndex((l) => l === '  build:');
    const fin = ls.findIndex((l, i) => i > debut && /^ {2}[A-Za-z0-9_-]+:\s*$/.test(l));
    expect(ls.slice(debut, fin)).toContain('    environment: publication');
  });

  // From the site's own folder, where the settings that link its function to the shop service are.
  const envoi = (branche: string): string =>
    `pages deploy dist --cwd ../../apps/buyer-pwa --project-name shop-plus --branch ${branche} --commit-hash abc1234 --commit-message main@abc1234 | compte=${ID_COMPTE}`;
  const controle = 'site-answers https://controle.shop-plus.pages.dev ../../apps/buyer-pwa/dist | tries=60';

  it('the project at its pinned address: listed once, rehearsed on its copy, then published, with the account handed over', () => {
    const j = publier('present', ID_COMPTE);
    expect(j.code, j.sortie).toBe(0);
    expect(j.journal).toEqual([`pages project list --json | compte=${ID_COMPTE}`, envoi('controle'), controle, envoi('main')]);
    expect(j.sortie).toContain('UPLOADED — Cloudflare accepted this build for shop-plus');
    // The address the copy is asked at is the workflow's own, never this test's.
    expect(etapePublier()).toContain('          REHEARSAL_ADDRESS: https://controle.shop-plus.pages.dev');
  });

  it('the copy does not answer as it should: the site is not touched, and the log says so', () => {
    const j = publier('present', ID_COMPTE, { copie: true });
    expect(j.code).toBe(1);
    expect(j.journal).toEqual([`pages project list --json | compte=${ID_COMPTE}`, envoi('controle'), controle]);
    expect(j.sortie).toContain('x-apercu muette');
    expect(j.sortie).toContain('::error title=Site not published::the rehearsal copy did not answer as this build should');
    expect(j.sortie).toContain('it still serves the previous build');
    expect(j.sortie).not.toContain('UPLOADED');
  });

  it('with no account set, wrangler is still asked (it may find the account by itself), as before', () => {
    const j = publier('present', '');
    expect(j.code, j.sortie).toBe(0);
    expect(j.journal[0]).toBe('pages project list --json | sans-compte');
  });

  it('no project yet: created, read again, then published', () => {
    const j = publier('absent', ID_COMPTE);
    expect(j.code, j.sortie).toBe(0);
    expect(j.sortie).toContain('first publish: creating the Pages project shop-plus');
    expect(j.journal.map((l) => l.split(' | ')[0]!.split(' ').slice(0, 3).join(' '))).toEqual([
      'pages project list', 'pages project create', 'pages project list',
      'pages deploy dist', 'site-answers https://controle.shop-plus.pages.dev ../../apps/buyer-pwa/dist', 'pages deploy dist',
    ]);
  });

  it('a project at another address: nothing is uploaded', () => {
    const j = publier('ailleurs', ID_COMPTE);
    expect(j.code).toBe(1);
    expect(j.sortie).toContain("::error title=Site not published::Cloudflare gave the project the address 'https://shop-plus-7x2.pages.dev'");
    expect(j.journal.some((l) => l.startsWith('pages deploy'))).toBe(false);
  });

  it('a key Cloudflare does not accept: said plainly, with its number, and nothing else of its text', () => {
    const j = publier('auth', ID_COMPTE);
    expect(j.code).toBe(1);
    expect(j.sortie).toContain('::error title=Site not published::could not list the Pages projects: Cloudflare did not accept this key for Pages');
    expect(j.sortie).toContain("Cloudflare's error numbers: 10000.");
    expect(j.journal).toEqual([`pages project list --json | compte=${ID_COMPTE}`]);
    rienDeCloudflare(j);
  });

  it('a key that reaches more than one account: names the setting, never the accounts', () => {
    const j = publier('plusieurs', '');
    expect(j.code).toBe(1);
    expect(j.sortie).toContain('this key reaches more than one Cloudflare account: set CLOUDFLARE_ACCOUNT_ID in « publication »');
    expect(j.sortie).toContain("Cloudflare's error numbers: none.");
    rienDeCloudflare(j);
  });

  it('wrangler cannot find the account by itself: names the setting', () => {
    const j = publier('membres', '');
    expect(j.code).toBe(1);
    expect(j.sortie).toContain('wrangler could not find the account: set or correct CLOUDFLARE_ACCOUNT_ID in « publication »');
    rienDeCloudflare(j);
  });

  it('any other refusal: its numbers only (a wrong account id here)', () => {
    const j = publier('autre', 'pas-le-bon');
    expect(j.code).toBe(1);
    expect(j.sortie).toContain("::error title=Site not published::could not list the Pages projects: Cloudflare refused it. Cloudflare's error numbers: 7003.");
    rienDeCloudflare(j);
  });

  it('a refused key whose own account lookup then fails too: still read as the key, not the account', () => {
    const j = publier('auth-et-membres', ID_COMPTE);
    expect(j.code).toBe(1);
    expect(j.sortie).toContain('could not list the Pages projects: Cloudflare did not accept this key for Pages');
    expect(j.sortie).toContain("Cloudflare's error numbers: 10000.");
    rienDeCloudflare(j);
  });

  it.each([
    ['controle', 2],
    ['main', 4],
  ] as const)('the upload to %s refused: said plainly, nothing of Cloudflare\'s text, and never « UPLOADED »', (branche, appels) => {
    const j = publier('present', ID_COMPTE, { deploi: branche });
    expect(j.code).toBe(1);
    expect(j.journal).toHaveLength(appels);
    expect(j.sortie).toContain("::error title=Site not published::Cloudflare refused the upload: Cloudflare did not accept this key for Pages");
    expect(j.sortie).toContain("Cloudflare's error numbers: 10000.");
    expect(j.sortie).not.toContain('UPLOADED');
    rienDeCloudflare(j);
  });

  it('the first publish\'s creation refused: said plainly, nothing uploaded, nothing of Cloudflare\'s text', () => {
    const j = publier('absent', ID_COMPTE, { creation: true });
    expect(j.code).toBe(1);
    expect(j.sortie).toContain('::error title=Site not published::could not create the Pages project: Cloudflare did not accept this key for Pages');
    expect(j.journal.some((l) => l.startsWith('pages deploy'))).toBe(false);
    rienDeCloudflare(j);
  });
});
