import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { fichierDuLivre, lireLivre } from './livre-disque';
import { MOT_DE_PASSE, OPS_SECRET, cleC } from './seance';
import { JOUR, alarmeMs, vieillir } from './vieillir';

/**
 * ═══ ERASED ON HER DAY — NO SIGN-UP, NO CODE ═══
 *
 * The founder's rule: an account never admitted « is erased » thirty days
 * after her sign-up or his last code — on that day, not whenever a later
 * sign-up or code happens to come. On the REAL shipped bundle under
 * Miniflare, on the machine's clock: the runtime fires an alarm by that
 * clock, which the stand-in in `horloge.ts` does not move, so the world is
 * made older on disk by `vieillir.ts` — every stored instant AND the alarm
 * itself, by the same days — and woken by the founder's roster read, which
 * signs nobody up and gives no code. Every outcome is asked of the book on
 * disk:
 *
 *   · fifty-two accounts past their day — more than one sweep takes — are
 *     gone, each with its e-mail index and its sessions: the alarm ran, and
 *     ran again by itself for the two left; their history lines stay;
 *   · an account still short of its day, and an admitted one, stay;
 *   · the alarm then waits for the next day an account is due.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'effacement-a-l-heure-'));
const monter = (): Miniflare =>
  new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    cf: false,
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
interface Elle { readonly email: string; readonly accountId: string; readonly session: string }
async function inscrire(email: string): Promise<Elle> {
  const r = await poste('/reseller/signup', { name: 'Awa Heure', email, phone: '+226 70 11 22 33', password: MOT_DE_PASSE });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return { email, accountId: String(r.json['accountId']), session: String(r.json['session']) };
}
/** Every key that is hers: her account, her e-mail, her session and its index entry, her erase key. */
const sesCles = (livre: Map<string, unknown>, elle: Elle): string[] => {
  const hash = hex(elle.session);
  return [...livre.entries()]
    .filter(([k, v]) =>
      k === `account:${elle.accountId}` ||
      (k === `email:${hex(elle.email)}` && v === elle.accountId) ||
      k === `session:${hash}` ||
      k === `sessions-of:${elle.accountId}:${hash}` ||
      (k.startsWith('attente:') && k.endsWith(`:${elle.accountId}`)))
    .map(([k]) => k);
};
async function histoire(accountId: string): Promise<{ by: string }[]> {
  const ns = await mf.getDurableObjectNamespace('COMPTES');
  const res = await ns.get(ns.idFromName('reseller-accounts')).fetch(`https://do/audit/${encodeURIComponent(accountId)}`);
  return ((await res.json()) as { changes: { by: string }[] }).changes;
}

const DUES = 52;

describe('the erase comes on its day by the book\'s own alarm', () => {
  it('fifty-two accounts past their day are gone with no sign-up and no code — two runs of the alarm; one short of its day and one admitted stay; the alarm then waits for the next day', async () => {
    const dues: Elle[] = [];
    for (let i = 0; i < DUES; i += 1) dues.push(await inscrire(`due.${i}@example.bf`));
    const clarisse = await inscrire('clarisse.heure@example.bf');
    const code = await poste('/reseller/accounts/access-code', { accountId: clarisse.accountId }, cleC);
    expect(code.status, JSON.stringify(code.json)).toBe(200);
    expect((await poste('/reseller/admission', { code: code.json['code'] }, { Authorization: `Bearer ${clarisse.session}` })).status).toBe(200);

    // Twenty days on, Fanta signs up: her day comes twenty days after theirs.
    await mf.dispose();
    vieillir(persist, 20 * JOUR);
    mf = monter();
    const fanta = await inscrire('fanta.heure@example.bf');

    // Eleven days more, and nobody comes: their day passed a day ago; Fanta's is nineteen days off.
    await mf.dispose();
    vieillir(persist, 11 * JOUR);
    const avant = lireLivre(persist);
    for (const d of dues) expect(sesCles(avant, d), `before: ${d.email}`).toHaveLength(5);
    const tempsFanta = Date.parse((avant.get(`account:${fanta.accountId}`) as { effaceApres: string }).effaceApres);

    // The founder opens his list: no sign-up, no code. The book wakes; the alarm that came due runs.
    mf = monter();
    expect((await mf.dispatchFetch('http://c/reseller/accounts', { headers: cleC })).status).toBe(200);
    const fini = (): boolean => {
      const livre = lireLivre(persist);
      return dues.every((d) => sesCles(livre, d).length === 0) && alarmeMs(fichierDuLivre(persist)) === tempsFanta;
    };
    for (const limite = Date.now() + 15_000; !fini() && Date.now() < limite; ) await new Promise((r) => setTimeout(r, 200));

    const apres = lireLivre(persist);
    expect(dues.filter((d) => sesCles(apres, d).length > 0).map((d) => d.email), 'every account past its day: account, e-mail, sessions, erase key — gone').toEqual([]);
    expect(sesCles(apres, fanta), 'Fanta, short of her day, is all there').toHaveLength(5);
    expect((apres.get(`account:${clarisse.accountId}`) as { state: string }).state, 'the admitted account stays').toBe('active');
    expect(apres.get(`email:${hex(clarisse.email)}`)).toBe(clarisse.accountId);
    expect(apres.has(`session:${hex(clarisse.session)}`)).toBe(true);
    expect(alarmeMs(fichierDuLivre(persist)), 'the alarm now waits for Fanta\'s day').toBe(tempsFanta);
    expect((await histoire(dues[0]!.accountId)).some((l) => l.by === 'signup'), 'her history line stays').toBe(true);
  });
});
