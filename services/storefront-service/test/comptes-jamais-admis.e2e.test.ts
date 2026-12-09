import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { modulesAvecHorloge, reglerHorloge } from './horloge';
import { ecrireLivre, lireLivre } from './livre-disque';
import { MOT_DE_PASSE, OPS_SECRET, cleC } from './seance';

/**
 * ═══ AN ACCOUNT NEVER ADMITTED IS ERASED AFTER THIRTY DAYS ═══
 *
 * The founder's rule (2026-12-09): thirty days after her sign-up, or after his
 * last code for her, whichever is later, an account that was never admitted
 * is erased — the account, its e-mail, its sessions — and its history line
 * stays. An admitted account is never erased. On the REAL shipped bundle under
 * Miniflare, the runtime's clock set by the stated stand-in in `horloge.ts`;
 * every outcome asked of the book: its roster, its own keys on disk, its
 * history rows — and, for a record from before the rule or a bare session row
 * from before SESSION-VIE-1, a row planted on disk in the shape that release
 * wrote.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'comptes-jamais-admis-'));
const JOUR_MS = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2027-06-01T08:00:00.000Z');
const jour = (n: number, plusMs = 0): string => new Date(T0 + n * JOUR_MS + plusMs).toISOString();

const monter = (): Miniflare =>
  new Miniflare({
    ...modulesAvecHorloge(SCRIPT),
    durableObjects: { COMPTES: 'ResellerAccountsDO' },
    durableObjectsPersist: persist,
    bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
  });
let mf = monter();
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

const hex = (s: string): string => createHash('sha256').update(s).digest('hex');
const poste = async (chemin: string, corps: unknown, entetes: Record<string, string> = {}): Promise<{ status: number; json: Record<string, unknown> }> => {
  const res = await mf.dispatchFetch(`http://c${chemin}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...entetes }, body: JSON.stringify(corps) });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
};
interface Elle { readonly email: string; readonly accountId: string; readonly session: string; readonly createdAt: string }
async function inscrire(email: string): Promise<Elle> {
  const r = await poste('/reseller/signup', { name: 'Awa Attente', email, phone: '+226 70 11 22 33', password: MOT_DE_PASSE });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  const accountId = String(r.json['accountId']);
  const record = lireLivre(persist).get(`account:${accountId}`) as { createdAt: string };
  return { email, accountId, session: String(r.json['session']), createdAt: record.createdAt };
}
const donnerCode = async (accountId: string): Promise<string> => {
  const r = await poste('/reseller/accounts/access-code', { accountId }, cleC);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return String(r.json['code']);
};
const roster = async (): Promise<{ accountId: string; state: string }[]> =>
  ((await (await mf.dispatchFetch('http://c/reseller/accounts', { headers: cleC })).json()) as { accounts: { accountId: string; state: string }[] }).accounts;
async function histoire(accountId: string): Promise<{ state: string; by: string; at: string }[]> {
  const ns = await mf.getDurableObjectNamespace('COMPTES');
  const res = await ns.get(ns.idFromName('reseller-accounts')).fetch(`https://do/audit/${encodeURIComponent(accountId)}`);
  return ((await res.json()) as { changes: { state: string; by: string; at: string }[] }).changes;
}
const effaceApresDe = (accountId: string): string | undefined => (lireLivre(persist).get(`account:${accountId}`) as { effaceApres?: string } | undefined)?.effaceApres;
const attentesDe = (accountId: string): string[] => [...lireLivre(persist).keys()].filter((k) => k.startsWith('attente:') && k.endsWith(`:${accountId}`));
/**
 * Every key that is hers in the book: her account, her e-mail, her session
 * and its index entry, her erase key — five while she is there. Her history
 * rows are asked apart. An id is drawn again once freed (one chance in
 * 10 000), so a key under her id counts as hers only while the account under
 * that id is still the one she created.
 */
function sesCles(elle: Elle): string[] {
  const livre = lireLivre(persist);
  const hash = hex(elle.session);
  const compte = livre.get(`account:${elle.accountId}`) as { createdAt?: string } | undefined;
  const encoreElle = compte === undefined || compte.createdAt === elle.createdAt;
  return [...livre.entries()]
    .filter(([k, v]) =>
      (k === `account:${elle.accountId}` && compte?.createdAt === elle.createdAt) ||
      (k === `email:${hex(elle.email)}` && v === elle.accountId) ||
      k === `session:${hash}` ||
      k === `sessions-of:${elle.accountId}:${hash}` ||
      (encoreElle && k.startsWith('attente:') && k.endsWith(`:${elle.accountId}`)))
    .map(([k]) => k);
}

let awa: Elle; // never given a code
let bintou: Elle; // given a code on day 20
let clarisse: Elle; // admitted on day 1

describe('an account never admitted is erased after thirty days; an admitted one never is', () => {
  it('sign-up writes when she is erased after — thirty days on — and a code on day 20 moves it to day 50', async () => {
    await reglerHorloge(mf, jour(0));
    awa = await inscrire('awa.attente@example.bf');
    bintou = await inscrire('bintou.attente@example.bf');
    clarisse = await inscrire('clarisse.attente@example.bf');
    for (const elle of [awa, bintou, clarisse]) {
      const apres = new Date(Date.parse(elle.createdAt) + 30 * JOUR_MS).toISOString();
      expect(effaceApresDe(elle.accountId)).toBe(apres);
      expect(attentesDe(elle.accountId)).toEqual([`attente:${apres}:${elle.accountId}`]);
    }

    await reglerHorloge(mf, jour(1));
    const code = await donnerCode(clarisse.accountId);
    const admise = await poste('/reseller/admission', { code }, { Authorization: `Bearer ${clarisse.session}` });
    expect(admise.status, JSON.stringify(admise.json)).toBe(200);

    const avant = await reglerHorloge(mf, jour(20));
    await donnerCode(bintou.accountId);
    const apres = effaceApresDe(bintou.accountId)!;
    expect(Date.parse(apres) - Date.parse(avant)).toBeGreaterThanOrEqual(30 * JOUR_MS);
    expect(Date.parse(apres) - Date.parse(avant)).toBeLessThan(30 * JOUR_MS + 5_000);
    expect(attentesDe(bintou.accountId), 'the day-30 key is replaced by the day-50 one').toEqual([`attente:${apres}:${bintou.accountId}`]);
  });

  it('on day 30 she is gone — her account, her e-mail, her sessions — her e-mail signs up again, and her history line stays', async () => {
    expect(sesCles(awa), 'before: every key of hers is in the book').toHaveLength(5);
    await reglerHorloge(mf, jour(30, 60_000));
    // The first sign-up after her time is her own e-mail again: free.
    const encore = await inscrire(awa.email);
    expect(sesCles(awa), 'after: no key of hers is left').toEqual([]);
    expect(lireLivre(persist).get(`email:${hex(awa.email)}`), 'her e-mail now names the new account').toBe(encore.accountId);
    expect((await poste('/reseller/session', {}, { Authorization: `Bearer ${awa.session}` })).status, 'her old session opens nothing').toBe(401);
    const lignes = await histoire(awa.accountId);
    const ecart = (l: { at: string }): number => Date.parse(l.at) - Date.parse(awa.createdAt);
    expect(lignes.some((l) => l.state === 'pending_access' && l.by === 'signup' && ecart(l) >= 0 && ecart(l) < 5_000), JSON.stringify(lignes)).toBe(true);
    const ids = (await roster()).map((a) => a.accountId);
    expect(ids).toContain(bintou.accountId);
    expect(ids).toContain(clarisse.accountId);
  });

  it('the code given on day 20 keeps her until day 50, not a minute more; the admitted account stays, on day 50 and on day 400', async () => {
    const apres = Date.parse(effaceApresDe(bintou.accountId)!);
    await reglerHorloge(mf, new Date(apres - 5 * 60_000).toISOString());
    await inscrire('declic.49@example.bf');
    expect(sesCles(bintou), 'still hers on day 50, five minutes before').toHaveLength(5);
    await reglerHorloge(mf, new Date(apres + 5 * 60_000).toISOString());
    await inscrire('declic.50@example.bf');
    expect(sesCles(bintou), 'gone five minutes after').toEqual([]);
    expect((await histoire(bintou.accountId)).some((l) => l.by === 'signup')).toBe(true);

    await reglerHorloge(mf, jour(400));
    await inscrire('declic.400@example.bf');
    const elle = (await roster()).find((a) => a.accountId === clarisse.accountId);
    expect(elle?.state).toBe('active');
    // Her day-1 session has outlived its idle life; her account has not: she logs in.
    const retour = await poste('/reseller/login', { email: clarisse.email, password: MOT_DE_PASSE });
    expect(retour.status, JSON.stringify(retour.json)).toBe(200);
    expect(retour.json['state']).toBe('active');
    expect(attentesDe(clarisse.accountId), 'the stale key of an admitted account is swept, the account is not').toEqual([]);
  });

  it('a pending account from before the rule is given the backfill time plus thirty days, and is erased then', async () => {
    await reglerHorloge(mf, jour(410));
    const ancienne = await inscrire('ancienne.forme@example.bf');
    // Her record as the release before the rule wrote it: no effaceApres, no erase key.
    await mf.dispose();
    const livre = lireLivre(persist);
    const { effaceApres: _retire, ...avantLaRegle } = livre.get(`account:${ancienne.accountId}`) as Record<string, unknown>;
    ecrireLivre(persist, { [`account:${ancienne.accountId}`]: avantLaRegle }, attentesDe(ancienne.accountId));
    expect(effaceApresDe(ancienne.accountId)).toBeUndefined();
    mf = monter();

    const remplie = await reglerHorloge(mf, jour(411));
    await inscrire('declic.411@example.bf');
    const apres = effaceApresDe(ancienne.accountId);
    expect(apres, 'the backfill gave her a time').toBeDefined();
    expect(Date.parse(apres!) - Date.parse(remplie)).toBeGreaterThanOrEqual(30 * JOUR_MS);
    expect(Date.parse(apres!) - Date.parse(remplie)).toBeLessThan(30 * JOUR_MS + 5_000);
    expect(attentesDe(ancienne.accountId)).toEqual([`attente:${apres}:${ancienne.accountId}`]);

    await reglerHorloge(mf, new Date(Date.parse(apres!) + 60_000).toISOString());
    await inscrire('declic.441@example.bf');
    expect(sesCles(ancienne)).toEqual([]);
  });

  it('a bare session row from before SESSION-VIE-1 goes with the account it names; a bare row naming an account that stays, stays', async () => {
    await reglerHorloge(mf, jour(450));
    const dorcas = await inscrire('dorcas.nue@example.bf');
    // Two rows as the release before SESSION-VIE-1 wrote them: `session:{hash}` → the bare id.
    const nueDorcas = `session:${hex('nue-dorcas')}`;
    const nueClarisse = `session:${hex('nue-clarisse')}`;
    await mf.dispose();
    ecrireLivre(persist, { [nueDorcas]: dorcas.accountId, [nueClarisse]: clarisse.accountId });
    expect(lireLivre(persist).get(nueDorcas)).toBe(dorcas.accountId);
    mf = monter();

    await reglerHorloge(mf, new Date(Date.parse(effaceApresDe(dorcas.accountId)!) + 60_000).toISOString());
    await inscrire('declic.481@example.bf');
    expect(sesCles(dorcas), 'her account, her e-mail, her session and her erase key are gone').toEqual([]);
    const livre = lireLivre(persist);
    expect(livre.has(nueDorcas), 'the bare row naming her is gone — a new account drawing her id can never open with it').toBe(false);
    expect(livre.get(nueClarisse), 'the bare row naming an admitted account is kept').toBe(clarisse.accountId);
  });
});
