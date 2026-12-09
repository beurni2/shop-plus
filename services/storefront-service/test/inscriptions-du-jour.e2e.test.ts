import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modulesAvecHorloge, reglerHorloge } from './horloge';
import { lireLivre } from './livre-disque';
import { MOT_DE_PASSE, OPS_SECRET, cleC } from './seance';

/**
 * ═══ A HUNDRED NEW RESELLER ACCOUNTS A DAY, ALL CALLERS TOGETHER ═══
 *
 * The founder's ceiling (2026-12-09): at most a hundred sign-ups a UTC day,
 * whoever asks and from wherever. On the REAL shipped bundle under Miniflare,
 * the runtime's clock set by the stated stand-in in `horloge.ts` (it moves
 * the time the runtime reads, nothing else). Every outcome is asked of the
 * book — its roster and its own keys on disk — never only of the answer:
 *
 *   · the hundred sign-ups of one UTC day are in; the hundred-and-first is
 *     refused by name, `429 too_many_signups_today`, and leaves nothing behind;
 *   · the next UTC day opens again, and the day before is swept.
 *
 * That the count is read before the password work, and again before the
 * write when two sign-ups cross inside it, is proven where the password work
 * can be watched: `comptes-au-ralenti.e2e.test.ts`.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'inscriptions-du-jour-'));
const JOUR = '2027-03-01';
const LENDEMAIN = '2027-03-02';

let mf: Miniflare;

beforeAll(() => {
  mf = new Miniflare({
    ...modulesAvecHorloge(SCRIPT),
    durableObjects: { COMPTES: 'ResellerAccountsDO' },
    durableObjectsPersist: persist,
    bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
  });
});
afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

const inscription = async (email: string): Promise<{ status: number; text: string }> => {
  const res = await mf.dispatchFetch('http://c/reseller/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Awa Jour', email, phone: '+226 70 11 22 33', password: MOT_DE_PASSE }),
  });
  return { status: res.status, text: await res.text() };
};
async function registre(): Promise<{ email: string }[]> {
  const res = await mf.dispatchFetch('http://c/reseller/accounts', { headers: cleC });
  return ((await res.json()) as { accounts: { email: string }[] }).accounts;
}
const comptesDuLivre = (): string[] => [...lireLivre(persist).keys()].filter((k) => k.startsWith('account:'));

describe('a hundred new accounts a UTC day', () => {
  it('the hundred sign-ups of one UTC day are in; the hundred-and-first is refused by name and leaves nothing behind', async () => {
    await reglerHorloge(mf, `${JOUR}T08:00:00.000Z`);
    for (let i = 1; i <= 100; i += 1) {
      const r = await inscription(`jour${i}@example.bf`);
      expect(r.status, `sign-up ${i} of 100: ${r.text}`).toBe(200);
    }
    const centUn = await inscription('jour101@example.bf');
    expect(centUn.status, centUn.text).toBe(429);
    expect(JSON.parse(centUn.text)).toEqual({ ok: false, reason: 'too_many_signups_today' });

    const livre = lireLivre(persist);
    expect(livre.get(`inscriptions:${JOUR}`), 'the day counted every account it took').toBe(100);
    expect(comptesDuLivre().length, 'the book holds the hundred').toBe(100);
    const roster = await registre();
    expect(roster.length).toBe(100);
    expect(roster.some((a) => a.email === 'jour101@example.bf'), 'the refused one has no account').toBe(false);
  }, 120_000);

  it('the next UTC day opens again, and the day before is swept', async () => {
    await reglerHorloge(mf, `${LENDEMAIN}T00:00:01.000Z`);
    const r = await inscription('jour101@example.bf');
    expect(r.status, r.text).toBe(200);
    const livre = lireLivre(persist);
    expect(livre.get(`inscriptions:${LENDEMAIN}`)).toBe(1);
    expect(livre.has(`inscriptions:${JOUR}`), 'yesterday is swept').toBe(false);
    expect(comptesDuLivre().length).toBe(101);
    expect((await registre()).some((a) => a.email === 'jour101@example.bf')).toBe(true);
  });
});
