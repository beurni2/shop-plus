#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

/**
 * CI gate: deploy-chain-locked — THE RELEASE CHAIN STAYS LOCKED.
 *
 * Ported from Boutik+'s gate of the same name. The money Worker and the key
 * that guards the money route could go live from any branch before ci had
 * run; the buyer site and the reseller app published on every push while ci
 * was still running, the app from any branch too; nothing could roll a
 * service back; the board only ran when someone pushed. Each was fixed by
 * hand; this gate is what stops them coming back one edit at a time.
 *
 * Over every workflow file it refuses:
 *   1. a `uses:` that is not pinned to a full 40-hex commit SHA;
 *   2. any `npx` call — every tool the workflows run comes from the lockfile;
 *   3. a workflow with no top-level `permissions:` block;
 *   4. a `${{ secrets.… }}` written inside a `run:` script — a secret reaches
 *      a shell only through that step's `env:`, never pasted into its text;
 *   5. a workflow that names a DEPLOY KEY (CONFIG.deployKeys: the Cloudflare
 *      token, the provider's webhook keys) anywhere outside a comment — a
 *      name only in a comment is not a key the workflow holds — with a job
 *      whose FIRST STEP OF ANY KIND (`uses:` or `run:`) is not the guard —
 *      save ONE actions/checkout before it (pinned, rule 1), whose `with:` holds only
 *      fetch-depth and/or persist-credentials. The guard step carries no
 *      `if:` and no `continue-on-error:`, either of which lets a run skip or
 *      ignore it, no `shell:` and no `working-directory:`; its `run:` is one
 *      inline line that no deeper line goes on (a `|` or `>` block is
 *      refused); its job has no `container:`; no `defaults:` sits above it
 *      (workflow or job), and no env key but CONFIG.guardEnv reaches it from
 *      the step, the job or the workflow — each could run something else in
 *      the guard's place. After the guard, a step whose text names always(),
 *      failure(), cancelled() or success() (any letter case) can run even
 *      when the guard refuses, unless its `if:` is exactly success(), or
 *      success() && X with no other status call and no || in X (an `if:`
 *      naming none gets GitHub's success() and waits): it may only read or
 *      remove a key — no action, every `wrangler` call one
 *      CONFIG.afterRefusal names, and no curl, wget, gh, cf, package manager
 *      (save `pnpm exec wrangler`) or script file. BLIND TO: a write inside
 *      an inline node script, and a command assembled from pieces (a
 *      variable or eval as the command).
 *      The guard is `bash scripts/release-guard.sh`, and its
 *      `secours` form only in the files CONFIG.secours names (the data rewind
 *      and the payment-key rotation). Except an app publish (rule 7, which
 *      starts with its own decision) and the one rollback workflow (rule 8),
 *      by name; and an unnamed workflow that publishes an app (EXPO_TOKEN, a
 *      Pages upload): every publish is one of the files rule 7 names.
 * And the release rules on the files this repository names:
 *   6. SERVICE RELEASES (storefront-deploy, payment-webhook-secret): the guard first in every job
 *      (rule 5's reading), `environment: production` on every job,
 *      `actions: read` in the permissions (and `pull-requests: read`), never
 *      `cancel-in-progress: true`;
 *   7. APP PUBLISHES (expo-preview, pwa-preview): started by a finished `ci` run on
 *      main (`workflow_run`, types completed, branches main) or a dispatch,
 *      never by a push; the job runs only when that run concluded success
 *      and was a push run, or when dispatched on main — all three read in
 *      that job's own `if:`; its first `run:` step `bash scripts/publish-decision.sh`;
 *      everything that publishes obeys it (Expo: the step holding EXPO_TOKEN
 *      and every later one run only on the decision's yes, directly or through
 *      a token check that requires it; a site: every job but `decide` needs it
 *      and runs only on its yes); concurrency only on the publishing jobs,
 *      one group each, never cancelling — never for the whole workflow;
 *   8. ROLLBACK (rollback.yml): dispatch only, on main only,
 *      `environment: production` on every job, and it never builds,
 *      bundles or uploads code — it only points the service back at a
 *      version Cloudflare already holds. It runs only rollback and read
 *      commands (CONFIG.rollbackAllows): its actions are checkout, pnpm
 *      setup and node setup; every `wrangler` call is a list or a view
 *      (versions list, versions view, versions secret list, deployments
 *      list); every Cloudflare API path it names is the API itself, the
 *      account list, or the service's deployments (the one switch); a curl
 *      call written out sends nothing (no -X/--request but GET, no
 *      -d/--data…, -F/--form…, -T/--upload-file or --json, glued to the flag
 *      or apart, alone or after other short flags), and a `gh api` call
 *      writes nothing (no -X/--method but GET, no -f, -F, --field,
 *      --raw-field or --input). BLIND TO: a call made inside an inline node
 *      script; a command or URL assembled from pieces; an option handed to
 *      curl through a variable, an array or a config file (-K) — the one
 *      switch itself POSTs that way, so its URL is held by the path rule
 *      alone; any other tool that sends (wget, other gh commands);
 *  10. ci.yml re-runs the board on a `schedule:` three times a day (05:00,
 *      11:00 and 17:00 UTC), not only on a push; and the live watch
 *      (CONFIG.watch) runs half an hour after each of those runs, its first
 *      step printing how long ago the board and the watch last passed
 *      (scripts/watch-age.sh) — GitHub runs schedules late or not at all.
 * And over every workflow file again:
 *  11. KEYS STAY IN THEIR BOX: a job reads a secret only inside an
 *      environment that holds it. With no `environment:` (and anywhere outside
 *      a job) only the names in CONFIG.keyBoxes.none; in an environment, those
 *      plus that environment's own list (`*` holds any). Every `${{ }}` and
 *      every bare `if:` is read, in any letter case, over several lines, and
 *      inside a block's own comments. An environment this gate does not name
 *      is refused, and so are `toJSON(secrets)`, `secrets[…]` and
 *      `secrets: inherit`, which hand keys over unnamed, a YAML anchor or
 *      alias, and a jobs block in any form but each job id bare at two spaces;
 *  12. `pages: write`, `id-token: write` and `write-all` never in the
 *      top-level `permissions:` — only in the one job that uploads;
 *  13. a dispatch input named in CONFIG.hiddenInputs is never written inside
 *      `${{ }}`, by name or by index, nor — where the file declares it —
 *      inside the whole `inputs`, `github.event` or `github`: the runner
 *      prints a step's env in its log, so the step reads it from the event
 *      file and masks it first;
 *  14. ONE QUEUE PER SERVICE: every workflow that holds a deploy key (an app
 *      publish aside) waits in the one top-level concurrency group
 *      CONFIG.serviceQueue, never cancelling — a release, a rollback, a
 *      rewind and a key rotation of the same Worker never run at once.
 * Scanning `.github/workflows` (the default), every file rules 6–10 name must
 * exist. A fixture folder or file is scanned for what it holds.
 *
 * Usage: deploy-chain-locked.mjs [workflowsDirOrFile]   (default .github/workflows)
 */
const CONFIG = {
  "guard": "bash scripts/release-guard.sh",
  "secours": [
    "restauration.yml",
    "payment-webhook-secret.yml"
  ],
  "deployKeys": [
    "CLOUDFLARE_API_TOKEN",
    "PAYMENT_WEBHOOK_SECRET",
    "PAYMENT_WEBHOOK_SECRET_NEXT"
  ],
  "serviceQueue": "storefront-service",
  "guardEnv": [
    "GH_TOKEN"
  ],
  "afterRefusal": [
    "secret list",
    "versions secret list",
    "secret delete"
  ],
  "rollbackAllows": {
    "uses": [
      "actions/checkout",
      "pnpm/action-setup",
      "actions/setup-node"
    ],
    "wrangler": [
      "versions list",
      "versions view",
      "versions secret list",
      "deployments list"
    ],
    "paths": [
      "",
      "/accounts",
      "/accounts/$ACCOUNT/workers/scripts/$SERVICE/deployments"
    ]
  },
  "services": [
    "storefront-deploy.yml",
    "payment-webhook-secret.yml"
  ],
  "publishes": [
    "expo-preview.yml",
    "pwa-preview.yml"
  ],
  "servicePermissions": [
    "contents",
    "actions",
    "pull-requests"
  ],
  "requireEnvironment": true,
  "npxAllowed": {},
  "keyWrite": null,
  "ciSchedule": true,
  "watch": "service-canon-drift.yml",
  "pins": [
    [
      "services/storefront-service/package.json",
      "wrangler"
    ],
    [
      "apps/reseller-app/package.json",
      "eas-cli"
    ]
  ],
  "keyBoxes": {
    "none": [
      "PLATFORM_CONTRACTS_READ_TOKEN",
      "GITHUB_TOKEN",
      "EXPO_PUBLIC_*"
    ],
    "publication": [
      "EXPO_TOKEN",
      "CLOUDFLARE_PAGES_TOKEN",
      "CLOUDFLARE_ACCOUNT_ID"
    ],
    "github-pages": [],
    "production": [
      "*"
    ]
  },
  "hiddenInputs": [
    "order_id"
  ]
};

const arg = process.argv[2];
const dir = arg ?? '.github/workflows';
const repoMode = arg === undefined;
let files;
try {
  files = statSync(dir).isDirectory()
    ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => join(dir, f))
    : [dir];
} catch (err) {
  console.error(`deploy-chain-locked ERROR — cannot read ${dir}: ${String(err)}`);
  process.exit(2);
}
if (files.length === 0) {
  console.error(`deploy-chain-locked ERROR — no workflow file under ${dir}; refusing to pass on silence`);
  process.exit(2);
}

const refused = [];
const strip = (line) => line.replace(/(^|\s)#.*$/, '');
const indentOf = (line) => line.search(/\S/);

/**
 * What GitHub reads on each line. A full-line comment outside a block is
 * nothing; a value loses its trailing comment only where the `#` stands
 * outside quotes; a block's lines (`run: |`, `script: |`) are kept whole,
 * because GitHub fills every `${{ }}` in them, shell comments included.
 */
function evaluated(raw) {
  const out = [];
  let block = -1;
  for (const line of raw) {
    const ind = indentOf(line);
    if (block >= 0 && (line.trim() === '' || ind > block)) { out.push({ text: line, inBlock: true }); continue; }
    block = -1;
    if (line.trim().startsWith('#')) { out.push({ text: '', inBlock: false }); continue; }
    let quote = null;
    let cut = line.length;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quote === '"') { if (c === '\\') i++; else if (c === '"') quote = null; continue; }
      if (quote === "'") { if (c === "'") quote = null; continue; }
      if ((c === '"' || c === "'") && (i === 0 || /[\s:[{,-]/.test(line[i - 1]))) { quote = c; continue; }
      if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) { cut = i; break; }
    }
    const text = line.slice(0, cut);
    out.push({ text, inBlock: false });
    if (/^\s*(?:-\s+)?(?:[^\s#'"][^#]*?:\s+)?[|>][-+]?[1-9]?[-+]?\s*$/.test(text)) block = ind;
  }
  return out;
}

/** Every `${{ }}` in a span of evaluated lines, with the line it starts on;
 *  and every bare `if:`, which GitHub reads as an expression too. */
function expressionsOf(ev, from, to) {
  const out = [];
  const text = ev.slice(from, to).map((l) => l.text).join('\n');
  for (const m of text.matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
    out.push({ body: m[1], line: from + text.slice(0, m.index).split('\n').length });
  }
  for (let i = from; i < to; i++) {
    const m = ev[i].text.match(/^\s*(?:-\s+)?if:\s*(.+)$/);
    if (m && !m[1].includes('${{')) out.push({ body: m[1], line: i + 1 });
  }
  return out;
}

/** The keys an expression names (names are not case-sensitive), and whether
 *  it reaches `secrets` any other way (`secrets.*`, `secrets[…]`, whole). */
function keysIn(body) {
  const names = [];
  let unnamed = false;
  for (const m of body.matchAll(/\bsecrets\b(\s*\.\s*([A-Za-z_][A-Za-z0-9_]*))?/gi)) {
    if (m[2] === undefined) unnamed = true;
    else names.push(m[2].toUpperCase());
  }
  return { names, unnamed };
}

/** Lines of a top-level key's block (e.g. `on:`), comments stripped. */
function topBlock(lines, key) {
  const start = lines.findIndex((l) => new RegExp(`^${key}:`).test(l));
  if (start < 0) return null;
  const out = [strip(lines[start])];
  for (const l of lines.slice(start + 1)) {
    if (l.trim() !== '' && indentOf(l) === 0 && !l.startsWith('#')) break;
    out.push(strip(l));
  }
  return out;
}

/** The jobs: name and lines (comments stripped) of each. */
function jobsOf(lines) {
  const block = topBlock(lines, 'jobs') ?? [];
  const jobs = [];
  for (const l of block.slice(1)) {
    const m = l.match(/^ {2}([\w-]+):\s*$/);
    if (m) jobs.push({ name: m[1], lines: [] });
    else if (jobs.length > 0) jobs[jobs.length - 1].lines.push(l);
  }
  return jobs;
}

/** The steps of a job: each the lines of one `- ` item under `steps:`. */
function stepsOf(job) {
  const at = job.lines.findIndex((l) => /^\s+steps:\s*$/.test(l));
  if (at < 0) return [];
  const steps = [];
  let item = -1;
  for (const l of job.lines.slice(at + 1)) {
    if (l.trim() === '') { if (steps.length) steps[steps.length - 1].push(l); continue; }
    const ind = indentOf(l);
    if (item < 0 && /^\s*- /.test(l)) item = ind;
    if (ind < item) break;
    if (ind === item && /^\s*- /.test(l)) steps.push([l]);
    else if (steps.length) steps[steps.length - 1].push(l);
  }
  return steps;
}

/** The first `run:` command of a job (the first line of a block). */
function firstRunOf(job) {
  for (const [i, l] of job.lines.entries()) {
    const m = l.match(/^\s*(?:-\s+)?run:\s*(.*)$/);
    if (!m) continue;
    const v = m[1].trim();
    if (/^[|>][-+]?$/.test(v)) return job.lines.slice(i + 1).find((x) => x.trim() !== '')?.trim() ?? '';
    return v;
  }
  return null;
}

/** A job's own key (`    if:`, `    needs:`), value and block. */
function jobBlock(job, key) {
  const at = job.lines.findIndex((l) => new RegExp(`^ {4}${key}:`).test(l));
  if (at < 0) return null;
  const out = [job.lines[at]];
  for (const l of job.lines.slice(at + 1)) {
    if (l.trim() !== '' && indentOf(l) <= 4) break;
    out.push(l);
  }
  return out;
}
const jobKey = (job, key) => jobBlock(job, key)?.[0].replace(new RegExp(`^ {4}${key}:`), '').trim() ?? null;
function needsOf(job) {
  const block = jobBlock(job, 'needs');
  if (block === null) return [];
  const v = block[0].replace(/^ {4}needs:/, '').trim();
  if (v !== '') return v.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean);
  return block.slice(1).map((l) => l.match(/^\s+-\s+(\S+)/)?.[1]).filter(Boolean);
}

/** A step's own key (`if`, `id`, `name`), never one nested under env:/with:. */
function stepKey(step, key) {
  const item = indentOf(step[0]);
  const first = step[0].match(new RegExp(`^\\s*-\\s+${key}:\\s*(.*)$`));
  if (first) return first[1].trim();
  for (const l of step.slice(1)) {
    if (indentOf(l) !== item + 2) continue;
    const m = l.match(new RegExp(`^\\s*${key}:\\s*(.*)$`));
    if (m) return m[1].trim();
  }
  return null;
}
/** An `if:` expression without its optional `${{ }}`. */
const bare = (expr) => (expr ?? '').trim().replace(/^\$\{\{\s*([\s\S]*?)\s*\}\}$/, '$1').trim();

/** A step's own `run:` command (the first line of a block), or null. */
function runOf(step) {
  const item = indentOf(step[0]);
  for (const [i, l] of step.entries()) {
    if (i > 0 && indentOf(l) !== item + 2) continue;
    const m = l.match(/^\s*(?:-\s+)?run:\s*(.*)$/);
    if (!m) continue;
    const v = m[1].trim();
    if (/^[|>][-+]?$/.test(v)) return step.slice(i + 1).find((x) => x.trim() !== '')?.trim() ?? '';
    return v;
  }
  return null;
}

/** The keys under a step's own `with:` (an inline value counts as one unread key). */
function withKeysOf(step) {
  const item = indentOf(step[0]);
  const at = step.findIndex((l, i) => (i === 0 ? /^\s*-\s+with:/.test(l) : indentOf(l) === item + 2 && /^\s*with:/.test(l)));
  if (at < 0) return [];
  const inline = step[at].replace(/^\s*(?:-\s+)?with:/, '').trim();
  if (inline !== '') return [inline];
  const keys = [];
  let deep = -1;
  for (const l of step.slice(at + 1)) {
    if (l.trim() === '') continue;
    const ind = indentOf(l);
    if (ind <= item + 2) break;
    if (deep < 0) deep = ind;
    if (ind === deep) keys.push(l.match(/^\s*([\w-]+):/)?.[1] ?? l.trim());
  }
  return keys;
}

/** A step's own key with the lines under it, or null. */
function stepBlock(step, key) {
  const item = indentOf(step[0]);
  const at = step.findIndex((l, i) => (i === 0 ? new RegExp(`^\\s*-\\s+${key}:`).test(l) : indentOf(l) === item + 2 && new RegExp(`^\\s*${key}:`).test(l)));
  if (at < 0) return null;
  const out = [step[at]];
  for (const l of step.slice(at + 1)) {
    if (l.trim() !== '' && indentOf(l) <= item + 2) break;
    out.push(l);
  }
  return out;
}

/** The keys right under a block's first line (an inline value counts as one unread key). */
function blockKeys(block) {
  if (block === null) return [];
  const inline = block[0].replace(/^\s*(?:-\s+)?[\w-]+:/, '').trim();
  if (inline !== '') return [inline];
  const keys = [];
  let deep = -1;
  for (const l of block.slice(1)) {
    if (l.trim() === '') continue;
    if (deep < 0) deep = indentOf(l);
    if (indentOf(l) === deep) keys.push(l.match(/^\s*([\w-]+):/)?.[1] ?? l.trim());
  }
  return keys;
}

/**
 * What a step that runs even after the guard refused does beyond reading or
 * removing a key, or null. An action cannot be read here; every `wrangler`
 * call must be one CONFIG.afterRefusal names; and no other tool that could
 * deploy or write is called: curl, wget, gh, cf, a package manager (save
 * `pnpm exec wrangler`) or a script file. The step's whole text is read, so
 * a step written on one line in braces is read like any other.
 */
function afterRefusalProblem(step) {
  const action = stepKey(step, 'uses') ?? step.join('\n').match(/(?:^|[\s{,])uses\s*:\s*([^\s,}]+)/)?.[1] ?? null;
  if (action !== null) return `runs the action ${action.replace(/@.*$/, '')}`;
  const run = step.join('\n');
  for (const m of run.matchAll(/(?<![\w-])wrangler(?![\w-])(?![ \t]*\])[ \t]*((?:[a-z][a-z-]*[ \t]*){0,3})/g)) {
    const words = m[1].trim().split(/\s+/).filter(Boolean).join(' ');
    if (!CONFIG.afterRefusal.some((a) => words === a || words.startsWith(`${a} `))) return `calls wrangler ${words || 'with no command it names'}`;
  }
  const tool = run.match(/(?<![\w-])(?:curl|wget|gh|cf)(?![\w-])|(?<![\w-])(?:pnpm|npm|npx|yarn|bun)(?![\w-])(?![ \t]+exec[ \t]+wrangler(?![\w-]))|(?<![\w./-])(?:bash|sh|source|node|python3?)[ \t]+(?!-)\S+|(?:^|[;|&(`])[ \t]*\.{1,2}\/\S+/m);
  if (tool !== null) return `runs ${tool[0].trim()}`;
  return null;
}

/**
 * Rule 5's reading of a job that holds a deploy key: what is wrong with its
 * guard, or null. One checkout may come first (rule 1 holds it to a pinned
 * commit), setting only how much history it fetches and whether it keeps its
 * credentials; the very next step is the guard, with nothing that lets a run
 * skip or ignore it, or run something else in its place: its run: one whole
 * line, no shell, no working directory, no container on the job, no default
 * from above, no env key but CONFIG.guardEnv from the step, the job or the
 * workflow (`top`: the workflow's env keys and defaults). After it, a step
 * that can run whatever the guard said only reads or removes a key.
 */
const CHECKOUT = /^actions\/checkout@\S+$/;
const CHECKOUT_WITH = ['fetch-depth', 'persist-credentials'];
const STATUS = /(?<![\w.])(always|failure|cancelled|success)\s*\(\s*\)/i;

/** A step's if: as one line, without its quotes or ${{ }}; or null. */
function ifOf(step) {
  const block = stepBlock(step, 'if');
  if (block === null) return null;
  const text = block.join(' ').replace(/^\s*(?:-\s+)?if:\s*/, '').replace(/^[|>][-+0-9]*\s+/, '').replace(/\s+/g, ' ').trim();
  return bare(text.replace(/^(['"])([\s\S]*)\1$/, '$2'));
}

/** An if: that still waits for every step before it: success() alone, or
 *  success() && X with no other status call and no || in X. */
function waitsForGuard(cond) {
  const m = cond.match(/^success\(\)(?:\s*&&\s*([\s\S]+))?$/i);
  return m !== null && (m[1] === undefined || (!STATUS.test(m[1]) && !m[1].includes('||')));
}
function guardProblem(job, expected, top) {
  const steps = stepsOf(job);
  let i = 0;
  if (steps[0] !== undefined && CHECKOUT.test(stepKey(steps[0], 'uses') ?? '')) {
    const extra = withKeysOf(steps[0]).filter((k) => !CHECKOUT_WITH.includes(k));
    if (extra.length > 0) return `its checkout before the guard sets ${extra.join(', ')} (only ${CHECKOUT_WITH.join(' and ')} may come before the guard)`;
    i = 1;
  }
  const step = steps[i];
  const run = step === undefined ? null : runOf(step);
  if (run !== expected) {
    const found = step === undefined ? 'no step' : run !== null ? `run: ${run}` : `uses: ${stepKey(step, 'uses') ?? step[0].trim()}`;
    return `its first step (after one checkout) is not \`${expected}\` (found ${found})`;
  }
  if (stepKey(step, 'if') !== null) return 'its guard step carries an if: (a run could skip the guard)';
  if (stepKey(step, 'continue-on-error') !== null) return 'its guard step carries continue-on-error: (a run could go on past a refusal)';
  if (stepKey(step, 'shell') !== null) return 'its guard step carries shell: (a shell of its own may never run the guard)';
  if (stepKey(step, 'working-directory') !== null) return 'its guard step carries working-directory: (it could run another release-guard.sh)';
  if ((stepBlock(step, 'run') ?? []).slice(1).some((l) => l.trim() !== '')) return "its guard step's run: is not one whole line (a block, or a line the next one goes on, could run more than the guard)";
  if (jobBlock(job, 'container') !== null) return "its job runs in a container: (the image's shell and the container's env would reach the guard)";
  if (top.defaults || jobBlock(job, 'defaults') !== null) return `its guard step takes defaults: from the ${top.defaults ? 'workflow' : 'job'} (a default shell may never run the guard)`;
  const env = [
    ...top.env.map((k) => [k, 'the workflow']),
    ...blockKeys(jobBlock(job, 'env')).map((k) => [k, 'the job']),
    ...blockKeys(stepBlock(step, 'env')).map((k) => [k, 'its own env:']),
  ].filter(([k]) => !CONFIG.guardEnv.includes(k));
  if (env.length > 0) return `its guard step is given ${env.map(([k, from]) => `${k} (from ${from})`).join(', ')} (only ${CONFIG.guardEnv.join(', ')} may reach the guard)`;
  // A step whose text names a status function can run past a refusal,
  // unless its if: still waits for the guard; an if: naming none gets
  // GitHub's success() and waits.
  for (const later of steps.slice(i + 1)) {
    const cond = ifOf(later);
    if (cond !== null && !STATUS.test(cond)) continue;
    const named = later.join('\n').match(STATUS);
    if (named === null || (cond !== null && waitsForGuard(cond))) continue;
    const problem = afterRefusalProblem(later);
    if (problem !== null) return `its step « ${stepKey(later, 'name') ?? stepKey(later, 'uses') ?? later[0].trim()} » runs even when the guard refuses (${cond !== null ? `its if: calls ${cond}` : `it names ${named[0]}`}) and ${problem} (such a step may only read or remove a key: ${CONFIG.afterRefusal.map((a) => `wrangler ${a}`).join(', ')})`;
  }
  return null;
}

/**
 * Each call of a tool written in a span of shell: its words, quotes taken
 * off, up to the end of its command (a line end, or `|`, `;`, `&`, `)`
 * outside quotes; a line ending in `\` goes on). Only words written on the
 * call itself are read: what a variable, an array or a config file holds is not.
 */
function callsOf(text, tool) {
  const flat = text.replace(/\\\n/g, ' ');
  const calls = [];
  for (const m of flat.matchAll(new RegExp(`(?<![\\w-])${tool}(?![\\w-])`, 'g'))) {
    const words = [];
    let word = null;
    let quote = null;
    for (let i = m.index + m[0].length; i < flat.length; i++) {
      const c = flat[i];
      if (quote !== null) {
        if (c === quote) quote = null;
        else word += c;
        continue;
      }
      if (c === '"' || c === "'") { quote = c; word ??= ''; continue; }
      if (/[\s|;&)]/.test(c)) {
        if (word !== null) { words.push(word); word = null; }
        if (c === ' ' || c === '\t') continue;
        break;
      }
      word = (word ?? '') + c;
    }
    if (word !== null) words.push(word);
    calls.push(words);
  }
  return calls;
}

/** The first option of a curl call that sends or changes something, or null.
 *  A short option takes its value glued (`-XDELETE`, `-dX`) or apart, and may
 *  follow other short options in one word (`-sSXPOST`). */
function curlWrite(words) {
  for (const [i, w] of words.entries()) {
    if (/^--(?:data(?:-[a-z]+)?|form(?:-string)?|upload-file|json)(?:=|$)/.test(w)) return w;
    const request = w.match(/^--request(?:=(.*))?$/);
    const short = w.match(/^-[A-Za-z]*?([XdFT])(.*)$/);
    if (request === null && short === null) continue;
    if (short !== null && short[1] !== 'X') return w;
    const method = (request !== null ? request[1] : short[2]) || words[i + 1] || '';
    if (method !== 'GET') return `${w}${(request?.[1] ?? short?.[2]) ? '' : ` ${method}`}`.trim();
  }
  return null;
}

/** The first option of a `gh api` call that writes, or null. */
function ghApiWrite(words) {
  for (const [i, w] of words.entries()) {
    if (/^--(?:field|raw-field|input)(?:=|$)/.test(w)) return w;
    const method = w.match(/^--method(?:=(.*))?$/);
    const short = w.match(/^-[A-Za-z]*?([XfF])(.*)$/);
    if (method === null && short === null) continue;
    if (short !== null && short[1] !== 'X') return w;
    const verb = (method !== null ? method[1] : short[2]) || words[i + 1] || '';
    if (verb !== 'GET') return `${w}${(method?.[1] ?? short?.[2]) ? '' : ` ${verb}`}`.trim();
  }
  return null;
}

const hasLine = (block, re) => (block ?? []).some((l) => re.test(l));
const has = (lines, re) => lines.some((l) => re.test(strip(l)));

for (const file of files) {
  const name = basename(file);
  const raw = readFileSync(file, 'utf8').split('\n');
  const allowedNpx = CONFIG.npxAllowed[name] ?? [];
  let hasPermissions = false;
  let runIndent = -1; // >= 0 while inside a `run: |` block
  const deployKeysHeld = new Set();
  const npxOk = (text) => {
    const calls = text.match(/(^|[\s;|&(])npx\s+\S+/g) ?? [];
    return calls.every((c) => allowedNpx.includes(c.trim().replace(/^[;|&(]/, '').trim()));
  };
  raw.forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    const code = strip(line);
    if (runIndent >= 0) {
      const indent = indentOf(line);
      if (line.trim() === '' || indent > runIndent) {
        if (/\$\{\{\s*secrets\s*[.[]/i.test(line)) refused.push(`${at} a secret is pasted into a run: script (pass it through env:)`);
        if (!npxOk(code)) refused.push(`${at} npx in a run: script (use the lockfile's tool)`);
        return;
      }
      runIndent = -1;
    }
    if (/^permissions:/.test(line)) hasPermissions = true;
    // `code` has its comment cut off: a key named only in a comment is not held.
    for (const k of CONFIG.deployKeys) if (new RegExp(`\\b${k}\\b`).test(code)) deployKeysHeld.add(k);
    const uses = code.match(/^\s*(?:-\s+)?uses:\s*(\S+)/);
    if (uses && !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(uses[1])) {
      refused.push(`${at} action not pinned to a commit SHA: ${uses[1]}`);
    }
    const run = code.match(/^(\s*)(?:-\s+)?run:\s*(.*)$/);
    if (run) {
      const value = run[2].trim();
      if (/^[|>][-+]?$/.test(value)) {
        runIndent = run[1].length;
      } else {
        if (/\$\{\{\s*secrets\s*[.[]/i.test(value)) refused.push(`${at} a secret is pasted into a run: script (pass it through env:)`);
        if (!npxOk(value)) refused.push(`${at} npx in a run: script (use the lockfile's tool)`);
      }
    }
  });
  if (!hasPermissions) refused.push(`${file} has no top-level permissions: block`);

  const isService = CONFIG.services.includes(name);
  const isPublish = CONFIG.publishes.includes(name);
  const isRollback = name === 'rollback.yml';
  const publishesApp = has(raw, /EXPO_TOKEN|actions\/deploy-pages@|pages deploy/);
  const on = topBlock(raw, 'on');
  const perms = topBlock(raw, 'permissions');
  const conc = topBlock(raw, 'concurrency');
  const jobs = jobsOf(raw);
  const holdsDeployKey = deployKeysHeld.size > 0;
  const guard = CONFIG.secours.includes(name) ? `${CONFIG.guard} secours` : CONFIG.guard;
  const top = { env: blockKeys(topBlock(raw, 'env')), defaults: topBlock(raw, 'defaults') !== null };

  if (holdsDeployKey && !isPublish && !isRollback && !isService) {
    for (const job of jobs) {
      const problem = guardProblem(job, guard, top);
      if (problem !== null) refused.push(`${file} job ${job.name} holds a deploy key (${[...deployKeysHeld].join(', ')}): ${problem}`);
    }
  }
  // 14. ONE QUEUE PER SERVICE.
  if (holdsDeployKey && !isPublish && (!hasLine(conc, new RegExp(`^\\s+group:\\s*${CONFIG.serviceQueue}\\s*$`)) || !hasLine(conc, /^\s+cancel-in-progress:\s*false\s*$/))) {
    refused.push(`${file} holds a deploy key (${[...deployKeysHeld].join(', ')}) but does not wait in the service's one queue (top-level concurrency: group: ${CONFIG.serviceQueue}, cancel-in-progress: false)`);
  }
  if (publishesApp && !isPublish && !isRollback && !isService) {
    refused.push(`${file} publishes an app but is not one of the app publishes this gate knows (${CONFIG.publishes.join(', ') || 'none'})`);
  }
  if (has(raw, /cancel-in-progress:\s*true/) && (isService || isPublish || isRollback)) {
    refused.push(`${file} may cancel a release or publish in flight (cancel-in-progress: true)`);
  }

  if (isService) {
    for (const job of jobs) {
      const problem = guardProblem(job, guard, top);
      if (problem !== null) refused.push(`${file} job ${job.name} is a service release: ${problem}`);
    }
    for (const need of CONFIG.servicePermissions) {
      if (!hasLine(perms, new RegExp(`^\\s+${need}:\\s*read\\s*$`))) refused.push(`${file} is a service release without \`${need}: read\` (its guard reads ci through the job's own token)`);
    }
    if (CONFIG.requireEnvironment) {
      for (const job of jobs) {
        if (!hasLine(job.lines, /^ {4}environment:\s*production\s*$/)) refused.push(`${file} job ${job.name} releases a service without \`environment: production\``);
      }
    }
  }

  if (isPublish) {
    if (!hasLine(on, /^ {2}workflow_run:\s*$/) || !hasLine(on, /^\s+workflows:\s*\[\s*ci\s*\]\s*$/) || !hasLine(on, /^\s+types:\s*\[\s*completed\s*\]\s*$/) || !hasLine(on, /^\s+branches:\s*\[\s*main\s*\]\s*$/)) {
      refused.push(`${file} is an app publish not started by a finished ci run on main (on: workflow_run: workflows: [ci], types: [completed], branches: [main])`);
    }
    if (hasLine(on, /^ {2}push:/)) refused.push(`${file} is an app publish started by a push, before ci has finished`);
    if (!hasLine(perms, /^\s+actions:\s*read\s*$/)) refused.push(`${file} is an app publish without \`actions: read\` (its decision reads ci through the job's own token)`);
    // A workflow-level group is joined when the run is created, before any
    // job's if: is read: a run whose jobs all skip would still take the one
    // waiting place and cancel the waiting good publish. Job-level groups are
    // joined only by a job that runs.
    if (conc !== null) refused.push(`${file} is an app publish with a workflow-level concurrency: group (a run that skips would still take the one waiting place); put it on the publishing jobs`);
    const decideJob = jobs.find((j) => j.name === 'decide');
    const entry = decideJob ?? jobs[0];
    if (entry === undefined) refused.push(`${file} is an app publish with no job`);
    else {
      const gate = bare(jobKey(entry, 'if'));
      if (!/github\.event\.workflow_run\.conclusion\s*==\s*'success'/.test(gate)) refused.push(`${file} is an app publish whose job ${entry.name} if: does not require the ci run to have succeeded (github.event.workflow_run.conclusion == 'success')`);
      if (!/github\.event\.workflow_run\.event\s*==\s*'push'/.test(gate)) refused.push(`${file} is an app publish whose job ${entry.name} if: does not require main's own push run (github.event.workflow_run.event == 'push')`);
      if (!/github\.ref\s*==\s*'refs\/heads\/main'/.test(gate)) refused.push(`${file} is an app publish whose job ${entry.name} if: does not hold a dispatch to main (github.ref == 'refs/heads/main')`);
      const first = firstRunOf(entry);
      if (first !== 'bash scripts/publish-decision.sh') refused.push(`${file} is an app publish whose job ${entry.name} first run: step is not \`bash scripts/publish-decision.sh\` (found: ${first ?? 'none'})`);
    }
    const publishing = decideJob ? jobs.filter((j) => j !== decideJob) : jobs;
    if (decideJob && jobBlock(decideJob, 'concurrency') !== null) refused.push(`${file} job decide sits in a concurrency group (only the publishing jobs queue)`);
    const groups = new Map();
    for (const job of publishing) {
      const c = jobBlock(job, 'concurrency');
      if (c === null || !hasLine(c, /^\s+cancel-in-progress:\s*false\s*$/)) refused.push(`${file} job ${job.name} publishes without its own concurrency group that never cancels (job-level concurrency:, cancel-in-progress: false)`);
      const g = c?.map((l) => l.match(/^\s+group:\s*(\S.*)$/)?.[1].trim()).find(Boolean);
      if (g !== undefined) {
        if (groups.has(g)) refused.push(`${file} jobs ${groups.get(g)} and ${job.name} share the concurrency group ${g} (a later run's waiting job would cancel this run's waiting one)`);
        else groups.set(g, job.name);
      }
    }
    if (decideJob) {
      // Every job but decide needs decide and runs only on its yes: directly,
      // or with no if: of its own behind jobs that do (a skipped need skips it).
      const D = "needs.decide.outputs.publish == 'true'";
      const obeys = (job, seen) => {
        if (seen.includes(job.name)) return false;
        const needs = needsOf(job);
        const own = jobKey(job, 'if');
        if (own !== null) return bare(own) === D && needs.includes('decide');
        return needs.length > 0 && needs.every((n) => {
          const dep = jobs.find((j) => j.name === n);
          return dep !== undefined && dep !== decideJob && obeys(dep, [...seen, job.name]);
        });
      };
      for (const job of publishing) {
        if (!obeys(job, [])) refused.push(`${file} job ${job.name} does not sit behind the decision (needs: decide and if: ${D}, directly or through the jobs it needs)`);
      }
    } else {
      // From the first step that holds EXPO_TOKEN on, every step runs only on
      // the decision's yes: directly, or through the token check that itself
      // requires it.
      const D = "steps.decide.outputs.publish == 'true'";
      const T = "steps.token.outputs.present == 'true'";
      for (const job of publishing) {
        const steps = stepsOf(job);
        const tokenStep = steps.find((s) => stepKey(s, 'id') === 'token');
        const tokenObeys = tokenStep !== undefined && bare(stepKey(tokenStep, 'if')) === D;
        const from = steps.findIndex((s) => has(s, /secrets\.EXPO_TOKEN\b/));
        if (from < 0) { refused.push(`${file} job ${job.name} is an app publish with no step holding secrets.EXPO_TOKEN`); continue; }
        for (const s of steps.slice(from)) {
          const c = bare(stepKey(s, 'if'));
          if (c !== D && !(c === T && tokenObeys)) {
            const label = stepKey(s, 'name') ?? stepKey(s, 'uses') ?? s[0].trim();
            refused.push(`${file} job ${job.name} step « ${label} » runs without the decision (if: ${D}, or ${T} on a token check that itself requires it)`);
          }
        }
      }
    }
  }

  if (isRollback) {
    if (!hasLine(on, /^ {2}workflow_dispatch:/) || hasLine(on, /^ {2}(push|pull_request|schedule|workflow_run):/)) refused.push(`${file} is the rollback and must start only by a dispatch`);
    for (const job of jobs) {
      if (!hasLine(job.lines, /^ {4}if:\s*github\.ref\s*==\s*'refs\/heads\/main'\s*$/)) refused.push(`${file} job ${job.name} can roll back from a branch (if: github.ref == 'refs/heads/main')`);
      if (CONFIG.requireEnvironment && !hasLine(job.lines, /^ {4}environment:\s*production\s*$/)) refused.push(`${file} job ${job.name} rolls back without \`environment: production\``);
    }
    if (has(raw, /pnpm build|bundle:worker|wrangler(\s+\S+)*\s+deploy\b|pages deploy|eas update|esbuild/)) refused.push(`${file} is the rollback but builds or uploads code (it may only point a service back at a version Cloudflare holds)`);
    const allows = CONFIG.rollbackAllows;
    for (const job of jobs) {
      for (const step of stepsOf(job)) {
        const action = stepKey(step, 'uses')?.replace(/@.*$/, '');
        if (action !== undefined && !allows.uses.includes(action)) refused.push(`${file} job ${job.name} is the rollback but runs the action ${action} (it runs only ${allows.uses.join(', ')})`);
      }
      const text = job.lines.join('\n');
      for (const m of text.matchAll(/(?<![\w-])wrangler[ \t]+(?!\])((?:[a-z][a-z-]*[ \t]*){0,3})/g)) {
        const words = m[1].trim().split(/\s+/).filter(Boolean).join(' ');
        if (!allows.wrangler.some((a) => words === a || words.startsWith(`${a} `))) refused.push(`${file} job ${job.name} is the rollback but calls wrangler ${words || m[0].trim()} (it may only read: ${allows.wrangler.map((a) => `wrangler ${a}`).join(', ')})`);
      }
      for (const m of text.matchAll(/(?:https:\/\/api\.cloudflare\.com\/client\/v4|\$\{?API\}?)([^\s"'?)`;|&]*)/g)) {
        const path = m[1].replace(/\$\{(\w+)\}/g, '$$$1');
        if (!allows.paths.includes(path)) refused.push(`${file} job ${job.name} is the rollback but calls Cloudflare's API at ${path} (it may call only ${allows.paths.map((p) => p || 'the API itself').join(', ')})`);
      }
      for (const words of callsOf(text, 'curl')) {
        const write = curlWrite(words);
        if (write !== null) refused.push(`${file} job ${job.name} is the rollback but writes with curl (${write}) (here curl only reads: no -X or --request but GET, no -d/--data…, -F/--form…, -T/--upload-file or --json, glued to the flag or apart)`);
      }
      for (const words of callsOf(text, 'gh').filter((w) => w[0] === 'api')) {
        const write = ghApiWrite(words.slice(1));
        if (write !== null) refused.push(`${file} job ${job.name} is the rollback but writes with gh api (${write}) (here gh api only reads: no -X or --method but GET, no -f, -F, --field, --raw-field or --input)`);
      }
    }
  }

  if (CONFIG.keyWrite && name === CONFIG.keyWrite.file) {
    const { secret, input } = CONFIG.keyWrite;
    const onText = (on ?? []).join('\n');
    if (!new RegExp(`\\n\\s+${input}:\\s*\\n(\\s+[^\\n]*\\n){0,6}?\\s+type:\\s*boolean`).test(`${onText}\n`) || !new RegExp(`\\n\\s+${input}:\\s*\\n(\\s+[^\\n]*\\n){0,6}?\\s+default:\\s*false`).test(`${onText}\n`)) {
      refused.push(`${file} has no dispatch input ${input} (boolean, default false) for the step that writes ${secret}`);
    }
    const guardIf = new RegExp(`^\\s+if:\\s*(\\$\\{\\{\\s*)?inputs\\.${input}(\\s*==\\s*true)?(\\s*\\}\\})?\\s*$`);
    for (const job of jobs) {
      for (const step of stepsOf(job)) {
        if (has(step, new RegExp(`secret put ${secret}\\b`)) && !step.some((l) => guardIf.test(strip(l)))) {
          refused.push(`${file} writes ${secret} onto the live Worker without the dispatcher asking for it (if: inputs.${input})`);
        }
      }
    }
  }

  if (name === 'ci.yml' && CONFIG.ciSchedule) {
    if (!hasLine(on, /^ {2}schedule:\s*$/) || !hasLine(on, /^\s+- cron:\s*'[^']+'/)) refused.push(`${file} runs the board only when someone pushes (no daily schedule:)`);
    else if (!hasLine(on, /^\s+- cron:\s*'0 5,11,17 \* \* \*'\s*$/)) refused.push(`${file} does not run the board at 05:00, 11:00 and 17:00 UTC (want cron '0 5,11,17 * * *')`);
  }
  if (CONFIG.watch && name === CONFIG.watch) {
    if (!hasLine(on, /^\s+- cron:\s*'30 5,11,17 \* \* \*'\s*$/)) refused.push(`${file} does not watch half an hour after each board run (want cron '30 5,11,17 * * *')`);
    const ages = jobs.flatMap((job) => stepsOf(job)).filter((step) => has(step, /^\s*(?:-\s+)?run:\s*bash scripts\/watch-age\.sh /));
    if (ages.length === 0) refused.push(`${file} never prints how long ago the board and this watch last passed (bash scripts/watch-age.sh)`);
  }

  // 11. KEYS STAY IN THEIR BOX.
  const ev = evaluated(raw);
  if (CONFIG.keyBoxes) {
    const boxes = CONFIG.keyBoxes;
    const allows = (list, s) => list.some((n) => n === '*' || n === s || (n.endsWith('*') && s.startsWith(n.slice(0, -1))));
    const handedOver = new Set();
    const handOver = (line) => {
      if (handedOver.has(line)) return;
      handedOver.add(line);
      refused.push(`${file}:${line} hands keys over without naming them (toJSON(secrets), secrets[…] or secrets: inherit)`);
    };
    /** The keys a span names; a span that hands keys over unnamed is refused. */
    const namedIn = (from, to) => {
      const names = new Set();
      for (const { body, line } of expressionsOf(ev, from, to)) {
        const k = keysIn(body);
        if (k.unnamed) handOver(line);
        k.names.forEach((n) => names.add(n));
      }
      for (let i = from; i < to; i++) {
        if (/^\s*secrets:\s*["']?inherit["']?\s*$/i.test(ev[i].text)) handOver(i + 1);
      }
      return [...names];
    };
    // An anchor or alias copies a block this gate would then read in one place only.
    const anchorAt = ev.findIndex((l) => !l.inBlock && (/^\s*(?:-\s+)?(?:[^\s#'"][^#]*?:\s+)?[&*][A-Za-z0-9_-]+/.test(l.text) || /^\s*(?:-\s+)?<<\s*:/.test(l.text)));
    if (anchorAt >= 0) refused.push(`${file}:${anchorAt + 1} uses a YAML anchor or alias (write the block out where it is used)`);
    const jobsAt = raw.findIndex((l) => /^jobs:/.test(l));
    let jobsEnd = raw.length;
    if (jobsAt >= 0) {
      for (let i = jobsAt + 1; i < raw.length; i++) {
        if (raw[i].trim() !== '' && indentOf(raw[i]) === 0 && !raw[i].startsWith('#')) { jobsEnd = i; break; }
      }
    }
    // The jobs block, read the one way this gate reads it: each job id bare, at two spaces.
    const starts = [];
    if (jobsAt >= 0) {
      if (ev[jobsAt].text.trim() !== 'jobs:') refused.push(`${file}:${jobsAt + 1} writes jobs: in a form this gate cannot read (each job on its own line under it)`);
      for (let i = jobsAt + 1; i < jobsEnd; i++) {
        if (ev[i].inBlock || ev[i].text.trim() === '') continue;
        const ind = indentOf(ev[i].text);
        const id = ev[i].text.match(/^ {2}([\w-]+):\s*$/);
        if (id) { starts.push({ name: id[1], at: i }); continue; }
        if (ind <= 2 || starts.length === 0) {
          refused.push(`${file}:${i + 1} writes a job this gate cannot read (a job id bare and at two spaces, its keys deeper)`);
          break;
        }
      }
    }
    const outside = jobsAt < 0 ? namedIn(0, raw.length) : [...namedIn(0, jobsAt), ...namedIn(jobsEnd, raw.length)];
    for (const s of new Set(outside)) {
      if (!allows(boxes.none, s)) refused.push(`${file} reads ${s} outside any job's environment (there only ${boxes.none.join(', ')})`);
    }
    starts.forEach(({ name: jobName, at }, n) => {
      const job = jobs.find((j) => j.name === jobName);
      let env = job === undefined ? null : jobKey(job, 'environment');
      if (env === '') env = jobBlock(job, 'environment')?.slice(1).map((l) => l.match(/^\s+name:\s*(\S+)\s*$/)?.[1]).find(Boolean) ?? '';
      if (env !== null) env = env.replace(/^['"]|['"]$/g, '');
      const own = env === null ? [] : Object.hasOwn(boxes, env) && env !== 'none' ? boxes[env] : null;
      if (own === null) { refused.push(`${file} job ${jobName} runs in an environment this gate does not name (${env}); name it in keyBoxes with the keys it holds`); return; }
      const box = [...boxes.none, ...own];
      for (const s of namedIn(at + 1, starts[n + 1]?.at ?? jobsEnd)) {
        if (!allows(box, s)) refused.push(`${file} job ${jobName} reads ${s} ${env === null ? 'with no environment' : `in the « ${env} » environment`}, which does not hold it`);
      }
    });
  }

  // 12. Page and identity rights belong to the one job that uploads.
  if (hasLine(perms, /^\s+(pages|id-token):\s*write\s*$/) || /\b(pages|id-token)\s*:\s*write\b/.test(perms?.[0] ?? '')) refused.push(`${file} grants pages: write or id-token: write in its top-level permissions (give them to the one job that uploads)`);
  if (/^permissions:\s*write-all\s*$/.test(perms?.[0] ?? '')) refused.push(`${file} grants write-all in its top-level permissions (name each right, in the job that needs it)`);

  // 13. A hidden dispatch input never passes through ${{ }}: not by name,
  // not by index, and — where the file declares it — not inside the whole
  // `inputs`, `github.event` or `github` handed to a function.
  for (const input of CONFIG.hiddenInputs ?? []) {
    const declares = hasLine(on, new RegExp(`^\\s+${input}:\\s*$`));
    const byName = new RegExp(`\\b(?:inputs|github\\s*\\.\\s*event\\s*\\.\\s*inputs)\\s*(?:\\.\\s*${input}\\b|\\[\\s*['"]${input}['"]\\s*\\])`, 'i');
    const whole = [/\binputs\s*\[/i, /\binputs\b(?!\s*\.)/i, /\bgithub\s*\.\s*event\s*\.\s*inputs\b(?!\s*\.)/i, /\bgithub\s*\.\s*event\b(?!\s*\.)/i, /\bgithub\b(?!\s*\.)/i];
    const seen = new Set();
    for (const { body, line } of expressionsOf(ev, 0, raw.length)) {
      if (seen.has(line)) continue;
      if (byName.test(body) || (declares && whole.some((re) => re.test(body)))) {
        seen.add(line);
        refused.push(`${file}:${line} writes the dispatch input ${input} inside \${{ }} (the runner prints it in the log); read it from the event file and mask it`);
      }
    }
  }
}

if (repoMode) {
  const named = [...CONFIG.services, ...CONFIG.publishes, 'rollback.yml', ...(CONFIG.ciSchedule ? ['ci.yml'] : []), ...(CONFIG.watch ? [CONFIG.watch] : []), ...(CONFIG.keyWrite ? [CONFIG.keyWrite.file] : [])];
  for (const n of new Set(named)) {
    if (!existsSync(join(dir, n))) refused.push(`${join(dir, n)} is missing (this gate names it)`);
  }
}

const exact = /^\d+\.\d+\.\d+$/;
const wranglers = new Set();
{
  for (const [manifest, pkgName] of CONFIG.pins) {
    let spec;
    try {
      const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
      spec = pkg.devDependencies?.[pkgName] ?? pkg.dependencies?.[pkgName];
    } catch (err) {
      console.error(`deploy-chain-locked ERROR — cannot read ${manifest}: ${String(err)}`);
      process.exit(2);
    }
    if (spec === undefined) refused.push(`${manifest} does not pin ${pkgName} (the workflows call it from the lockfile)`);
    else if (!exact.test(spec)) refused.push(`${manifest} pins ${pkgName} to a range (${spec}), not one exact version`);
    if (pkgName === 'wrangler' && spec !== undefined) wranglers.add(spec);
  }
  if (wranglers.size > 1) refused.push(`wrangler is pinned to ${wranglers.size} different versions: ${[...wranglers].join(', ')}`);
}

if (refused.length > 0) {
  console.error(`deploy-chain-locked FAILED — ${refused.length} violation(s):`);
  for (const r of refused) console.error(`  - ${r}`);
  process.exit(1);
}
console.log(`deploy-chain-locked OK — ${files.length} workflow(s): actions SHA-pinned, no npx beyond the named exact one, permissions declared, no secret in a script, every job holding a deploy key (${CONFIG.deployKeys.join(', ')}) starts with its guard (one checkout before it at most; its run: one whole line; no if:, no continue-on-error:, no shell:, no working-directory:, no container: on its job, no defaults: above it, no env key but ${CONFIG.guardEnv.join(', ')}; the secours form only in ${CONFIG.secours.join(' and ')}; a step that can run after a refusal only reads or removes a key) and waits in the one queue ${CONFIG.serviceQueue}, every app publish follows a green ci on main, obeys its decision and never cancels, the rollback only rolls back and reads, its curl and gh api calls written out sending nothing (blind to calls inside inline node scripts, to commands or URLs assembled from pieces, to curl options handed through a variable, an array or a config file, and to other tools that send), every key read inside its environment${CONFIG.keyWrite ? ', the delivery key is written only when asked' : ''}${CONFIG.ciSchedule ? ', the board runs three times a day' : ''}${CONFIG.watch ? ', the live watch follows each board and prints the age of the last passes' : ''}${wranglers.size ? `; wrangler ${[...wranglers][0]} pinned exactly` : ''}`);
