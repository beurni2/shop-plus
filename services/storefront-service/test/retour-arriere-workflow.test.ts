import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { QuoteSchema } from '@platform/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, BASE, MARQUE, COURRIEL, RACINE, V, bascules, etapeRetour, etapes, lire, ouvrirBanc, propre, rollback, type Banc, type Jeu } from './banc-retour';

/**
 * GOING BACK, ONLY TO A RELEASE THAT CAN READ WHAT THE SERVICE STORED.
 *
 * A rollback points the live storefront Worker back at a version Cloudflare
 * still holds. Before anything changes, the shared decision
 * (scripts/rollback/decide.mjs, the same bytes in the three repositories)
 * says whether that version may be used: a release of main, at or above the
 * written floor, not the one already live, the last version of its release.
 * Then the switch is one call, without force; when Cloudflare answers that the
 * keys changed since that version (10220), nothing changes unless the founder
 * ticked « keys_go_back ».
 *
 * Here: the floor and the known releases as written; every code upload
 * stamped with its commit, workflow and run; and the rollback step itself,
 * read from rollback.yml and run on the bench (test/banc-retour.ts, its
 * stand-ins and their bounds written there): only `pnpm`, `curl` and `sleep`
 * are stood in; bash, node, git, the decision and the step's own script are
 * the real ones.
 */

/** The founder's floor for this service, and the releases deployed before the stamp existed. */
const PLANCHER = { sha: '85ce216a5c31fa7f43a1b21b7de7935d6ad3a695', label: 'storefront-deploy 147' };
const CONNUES = [
  { id: 'c5844651-55ed-419f-907e-d4d3958b8043', sha: '85ce216a5c31fa7f43a1b21b7de7935d6ad3a695', label: 'storefront-deploy 147' },
  { id: 'd20c62b0-45ae-490c-b4dd-23172057545e', sha: '0e14ebc940cc2476369a64e52213be588ac7c095', label: 'storefront-deploy 148' },
];
const KIT = {
  'decide.mjs': 'd02d89f6c90822b26ec97db103aac9f268a2630c2610dc446f18bc3b7bc32758',
  'decide.test.mjs': 'b374ea35e122f0b6f033dd15604cc8910ffeac26263a16366ab857b77be970a7',
} as const;
const TAMPON = '--message "${{ github.sha }} storefront-deploy ${{ github.run_number }}"';

/* ─────────────────────────── the written parts ─────────────────────────── */

describe('the floor, the shared decision and the stamp, as written', () => {
  it('the floor is the release the founder approved; the releases before the stamp are known by version id', () => {
    const f = JSON.parse(lire('docs/runbooks/rollback-floors.json')) as Record<string, unknown>;
    expect(Object.keys(f)).toEqual(['version', 'services']);
    expect(f['version']).toBe(1);
    const services = f['services'] as Record<string, { kind: string; floor: { sha: string; label: string; why: unknown }; known: unknown }>;
    expect(Object.keys(services)).toEqual(['storefront-service']);
    const s = services['storefront-service']!;
    expect(s.kind).toBe('worker');
    expect({ sha: s.floor.sha, label: s.floor.label }).toEqual(PLANCHER);
    expect(typeof s.floor.why === 'string' && s.floor.why.trim().length > 0, 'the floor says why').toBe(true);
    expect(s.known).toEqual(CONNUES);
  });

  it('the decision and its own test are the shared bytes, and the board runs them', () => {
    for (const [f, h] of Object.entries(KIT)) {
      expect(createHash('sha256').update(readFileSync(join(RACINE, 'scripts/rollback', f))).digest('hex'), f).toBe(h);
    }
    const lignes = lire('scripts/run-gates.sh').split('\n').filter((l) => !/^\s*#/.test(l) && /\bnode --test\b/.test(l) && l.includes('scripts/rollback/'));
    expect(lignes).toEqual([expect.stringMatching(/^capture \S+ pass node --test 'scripts\/rollback\/\*\.test\.mjs'$/)]);
  });

  it('every code upload of the storefront deploy carries its commit, its workflow and its run, in a form the decision places', async () => {
    const envois = lire('.github/workflows/storefront-deploy.yml')
      .split('\n')
      .map((l) => l.replace(/(^|\s)#.*$/, ''))
      .filter((l) => /\bwrangler\s+deploy\b/.test(l));
    expect(envois.length, 'the deploy lines were found').toBeGreaterThan(0);
    for (const l of envois) expect(l).toContain(TAMPON);
    const { placeVersions } = (await import(pathToFileURL(join(RACINE, 'scripts/rollback/decide.mjs')).href)) as {
      placeVersions: (v: { id: string; createdOn: string; message?: string }[], k: unknown[]) => Map<string, { sha: string; label: string } | null>;
    };
    const sha = 'f'.repeat(40);
    const message = TAMPON.slice('--message "'.length, -1).replace('${{ github.sha }}', sha).replace('${{ github.run_number }}', '999999');
    expect(message.length, 'within the 100 characters Cloudflare keeps').toBeLessThanOrEqual(100);
    expect(placeVersions([{ id: 'v', createdOn: '2026-12-08T00:00:00Z', message }], []).get('v')).toEqual({ sha, label: 'storefront-deploy 999999' });
  });
});

describe('the page the founder reads before a rollback', () => {
  it('says the floor and why, what pauses there, that nothing goes below it, the keys rule and the reader-first rule', () => {
    const page = lire('docs/runbooks/ROLLBACK.md');
    expect(page).toContain('storefront-deploy 147');
    expect(page).toContain('85ce216');
    expect(page).toMatch(/never below the floor/i);
    expect(page).toMatch(/only the founder raises it/i);
    expect(page).toMatch(/keys_go_back/);
    expect(page).toMatch(/reader first/i);
    expect(page, 'how far back it reaches').toMatch(/the rollback reaches only the newest ten versions Cloudflare lists; an older one is refused/i);
    expect(page, 'the old road is gone').not.toMatch(/leave \*\*version\*\* empty to go back/i);
  });

  it('the stored price keeps today\'s fields: a new one ships in two releases, the reader first (docs/runbooks/ROLLBACK.md)', () => {
    // A Worker one release older refuses a stored price with a field it does not know,
    // and every order priced since would refuse its payment confirmation and its delivery.
    const champs = Object.keys((QuoteSchema as unknown as { shape: Record<string, unknown> }).shape).sort();
    expect(champs, 'a new field in the stored price: ship the release that reads it first, then the one that writes it (ROLLBACK.md, « reader first »)').toEqual([
      'amountDueAtDelivery', 'amountPaidAtCheckout', 'attributionResellerId', 'buyerTotal', 'campaignBenefit', 'campaignId', 'deliveryFee',
      'expiry', 'id', 'paymentMode', 'paymentProcessingFeeEstimate', 'platformProductFeeRevenue', 'policyVersions', 'productSubtotal',
      'resellerGrossEarnings', 'resellerMarkup', 'resellerNet', 'resellerPlatformFee', 'sellerBasePrice', 'sellerFundedCommission',
      'sellerNet', 'sellerPlatformFee', 'taxFields',
    ]);
  });
});

/* ─────────────────────────── rollback.yml, read ─────────────────────────── */

const sansCommentaires = (s: string): string => s.split('\n').map((l) => l.replace(/(^|\s)#.*$/, '')).join('\n');

describe('rollback.yml, as written', () => {
  it('asks the four things, and « keys_go_back » is off unless ticked', () => {
    expect(rollback()).toContain(
      [
        '      keys_go_back:',
        '        description: "Tick only if you accept that the keys go back to what that version had"',
        '        required: false',
        '        type: boolean',
        '        default: false',
      ].join('\n'),
    );
    for (const nom of ['service', 'rollback', 'version']) expect(rollback()).toMatch(new RegExp(`\\n {6}${nom}:\\n`));
  });

  it('checks out main with its whole history, so git answers « on main? » and « above the floor? »', () => {
    const checkout = etapes(rollback().split('\n')).find((p) => /actions\/checkout@/.test(p[0]!));
    expect(checkout?.join('\n')).toMatch(/\n {8}with:\n {10}fetch-depth: 0(\n|$)/);
  });

  it('decides before any switch, never calls the old rollback command, and forces only where the founder ticked', () => {
    const s = sansCommentaires(etapeRetour());
    const decision = s.indexOf('scripts/rollback/decide.mjs" decide');
    expect(decision, 'the decision is asked').toBeGreaterThanOrEqual(0);
    expect(s.match(/cf "\$URL" "\$W\/body\.json"/g), 'one switch call').toHaveLength(1);
    expect(s.indexOf('cf "$URL" "$W/body.json"'), 'the switch comes after the decision').toBeGreaterThan(decision);
    expect(s).not.toMatch(/wrangler\s+rollback|wrangler\s+versions\s+deploy|--yes\b/);
    expect(s.match(/force=true/g), 'one forced call').toHaveLength(1);
    // Today's keys come back only by moving forward: the run never puts a key on rolled-back code.
    expect(s).not.toMatch(/secret\s+(put|bulk|delete)|rearm/);
  });

  it('after any mention of the tool, never the bare word the release-chain gate reads as an upload', () => {
    const texte = rollback();
    const apres = texte.slice(texte.indexOf('wrangler'));
    expect(apres).not.toMatch(/\sdeploy\b/);
  });
});

/* ─────────────────────────── rollback.yml, run ─────────────────────────── */

const MOTS = {
  liste: 'List only: nothing was changed.',
  partage: 'a split deployment is live: finish it first',
  comptes: 'this key reaches more than one account',
  aucunCompte: 'this key reaches no account',
  compteTrouve: 'account found: yes',
  cles10220: 'Nothing was changed: the keys changed since that version. Going back would put back the keys that version had; tick « keys_go_back » only if you accept that.',
  clesRevenues: "The keys are back to what that version had. Today's values return only by moving forward again (a release from main), never by a key put on rolled-back code.",
};

let banc!: Banc;
beforeAll(() => { banc = ouvrirBanc(); });
afterAll(() => banc.fermer());
const jouer: Banc['jouer'] = (o) => banc.jouer(o);

const refusAvant = (j: Jeu) => {
  expect(j.code, j.sortie).toBe(1);
  expect(bascules(j)).toEqual([]);
  propre(j);
};

describe('the rollback step, run', () => {
  it('unticked: it lists the releases (live, below the floor) and reads /health, and changes nothing', () => {
    const j = jouer({ rollback: false });
    expect(j.code, j.sortie).toBe(0);
    const ligne = (label: string) => j.sortie.split('\n').find((l) => l.includes(label)) ?? '';
    expect(ligne('storefront-deploy 151')).toContain(V['v9']);
    expect(ligne('storefront-deploy 151')).toContain('live now');
    expect(ligne('storefront-deploy 149')).toContain(V['v6']);
    expect(ligne('storefront-deploy 147')).toContain(V['v4']);
    expect(ligne('storefront-deploy 140')).toContain('below the floor');
    expect(ligne('storefront-deploy 149')).not.toMatch(/live now|below the floor/);
    expect(j.sortie).toContain(MOTS.liste);
    expect(j.sortie).toMatch(/HTTP 200 · release=abc1234 · canon=3\.37\.0/);
    expect(bascules(j)).toEqual([]);
    // One read-only look at Cloudflare: the account this key reaches.
    expect(j.curl.filter((c) => c.url.startsWith(API)).map((c) => `${c.method} ${c.url}`)).toEqual([`GET ${API}/accounts`]);
    expect(j.sortie).toContain(MOTS.compteTrouve);
    propre(j);
  });

  it.each([
    [0, MOTS.aucunCompte],
    [1, MOTS.compteTrouve],
    [2, MOTS.comptes],
  ] as const)('unticked, a key that reaches %i account(s): it says only whether it found the one account, never its id, and changes nothing', (comptes, mots) => {
    const j = jouer({ rollback: false, comptes });
    expect(j.code, j.sortie).toBe(comptes === 1 ? 0 : 1);
    expect(j.sortie).toContain(mots);
    expect(j.sortie.includes(MOTS.liste), 'the list-only end is reached only when the account is found').toBe(comptes === 1);
    expect(j.curl.filter((c) => c.url.startsWith(API)).map((c) => `${c.method} ${c.url}`)).toEqual([`GET ${API}/accounts`]);
    expect(bascules(j)).toEqual([]);
    propre(j);
  });

  it.each([
    ['', 'Give the version to go back to'],
    ['0a1b2c3d-0000-4000-8000-0000000000ff', 'That version is not in the list Cloudflare gave'],
    [V['v10']!, 'That version is not a release'],
    [V['v7']!, 'That version was built from code that is not on main'],
    [V['v2']!, "That release is below this service's floor: it would misread what the service stored. Pick a release at or above the floor. (floor: storefront-deploy 147)"],
    [V['v9']!, 'That version is the release already live'],
    [V['v5']!, `Use the last version of that release, so its keys come back as the release left them: ${V['v6']}`],
  ])('ticked, version « %s »: the decision refuses in its own words, and nothing is switched', (version, mots) => {
    const j = jouer({ rollback: true, version });
    refusAvant(j);
    expect(j.sortie).toContain(mots);
    expect(j.curl.filter((c) => c.url.startsWith(API))).toEqual([]);
  });

  it('a split deployment live: refused before anything is decided or switched', () => {
    const j = jouer({ rollback: true, version: V['v6']!, live: [{ version_id: V['v9']!, percentage: 70 }, { version_id: V['v6']!, percentage: 30 }] });
    refusAvant(j);
    expect(j.sortie).toContain(MOTS.partage);
  });

  it('a key that reaches two accounts: refused, nothing switched', () => {
    const j = jouer({ rollback: true, version: V['v6']!, comptes: 2 });
    refusAvant(j);
    expect(j.sortie).toContain(MOTS.comptes);
  });

  it('a release the decision accepts: one switch, without force, to that version alone, then /health', () => {
    const j = jouer({ rollback: true, version: V['v6']! });
    expect(j.code, j.sortie).toBe(0);
    expect(bascules(j)).toEqual(['(sans force)']);
    expect(j.curl.find((c) => c.method === 'POST')!.body).toEqual({
      strategy: 'percentage',
      versions: [{ version_id: V['v6'], percentage: 100 }],
      annotations: { 'workers/message': 'rollback from GitHub run 4242' },
    });
    expect(j.curl.filter((c) => c.url === `${BASE}/health`).length).toBeGreaterThan(1);
    propre(j);
  });

  it('a release known only by its id, reached through its last key put (same code): accepted', () => {
    const j = jouer({ rollback: true, version: V['v4']! });
    expect(j.code, j.sortie).toBe(0);
    expect(bascules(j)).toEqual(['(sans force)']);
    propre(j);
  });

  it('keys changed since that version (10220), « keys_go_back » unticked: nothing changed, the consequence is said, the run is red', () => {
    const j = jouer({ rollback: true, version: V['v6']!, bascule: [{ status: 400, body: { success: false, errors: [{ code: 10220, message: `${MARQUE} The following secrets have changed: SHOP_ARM_SECRET` }] } }] });
    expect(j.code, j.sortie).toBe(1);
    expect(bascules(j)).toEqual(['(sans force)']);
    expect(j.sortie).toContain(MOTS.cles10220);
    expect(j.sortie).not.toContain(MOTS.clesRevenues);
    propre(j);
  });

  it('keys changed (10220), « keys_go_back » ticked: the same switch with force, and the keys rule is said', () => {
    const j = jouer({ rollback: true, version: V['v6']!, cles: true, bascule: [{ status: 400, body: { success: false, errors: [{ code: 10220, message: `${MARQUE} The following secrets have changed: SHOP_ARM_SECRET` }] } }] });
    expect(j.code, j.sortie).toBe(0);
    expect(bascules(j)).toEqual(['(sans force)', '?force=true']);
    expect(j.sortie).toContain(MOTS.clesRevenues);
    propre(j);
  });

  it('« keys_go_back » ticked but no key changed: no force is ever used', () => {
    const j = jouer({ rollback: true, version: V['v6']!, cles: true });
    expect(j.code, j.sortie).toBe(0);
    expect(bascules(j)).toEqual(['(sans force)']);
    propre(j);
  });

  it('any other refusal from Cloudflare: its code only, nothing changed, red', () => {
    const j = jouer({ rollback: true, version: V['v6']!, cles: true, bascule: [{ status: 400, body: { success: false, errors: [{ code: 10007, message: `${MARQUE} ${COURRIEL}` }] } }] });
    expect(j.code, j.sortie).toBe(1);
    expect(bascules(j)).toEqual(['(sans force)']);
    expect(j.sortie).toContain('code 10007');
    propre(j);
  });

  it('reads what it needs and nothing else: the list, the deployments, each version once', () => {
    const j = jouer({ rollback: false });
    expect([...j.pnpm].sort()).toEqual(
      ['pnpm exec wrangler versions list --json', 'pnpm exec wrangler deployments list --json', ...Object.values(V).map((id) => `pnpm exec wrangler versions view ${id} --json`)].sort(),
    );
  });
});
