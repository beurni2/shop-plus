import { afterEach, describe, expect, it, vi } from 'vitest';
import { BuyerAccountsDO } from '../worker/buyer-accounts-do.js';
import { ResellerAccountsDO } from '../worker/reseller-accounts-do.js';

/**
 * ═══ EVERY OTHER SESSION ENDS, HOWEVER MANY THERE ARE — on the REAL account
 * books, with only their storage doubled ═══
 *
 * A recovery, a password change and an account delete each end the account's
 * other sessions. One storage delete takes at most 128 keys and every session
 * is two (its row and its entry under the account's index), so the ends are
 * cut into deletes of at most 128 keys, whatever the count. And the act's own
 * lasting change — the recovery code spent, the new password saved — is
 * written AFTER the sessions are ended: an act that stops half-way has
 * changed nothing that keeps her from trying again.
 *
 * THE DOUBLE'S BOUND, stated: `get` / `put` (key or record) / `delete` (key or
 * keys) / `list({prefix, limit})` over a sorted map — the calls these objects
 * make — keeping ONE rule of the real storage: a `put` of more than 128
 * entries or a `delete` of more than 128 keys throws. `casserFinDeSession()`
 * makes the next delete that carries a session row throw once: the stand-in
 * for any throw while the sessions are being ended. `getAlarm` / `setAlarm`
 * hold one value that never fires. No transactions, no input gate — the
 * concurrency laws are NOT proven here, only the
 * size and the order of the writes. A throw out of `fetch` is what the
 * runtime answers with a 500, and `appel` reads it as one. Sessions are made
 * through the books' own logins, never planted. `pendantLeCalcul(acte)` places
 * one whole act inside the next password work, by hand: where the runtime may
 * let one in (`mot-de-passe-oublie.e2e.test.ts` lets the real one do it).
 */
const MAX_CLES = 128;

function memoire() {
  const m = new Map<string, unknown>();
  let casser = false;
  let alarme: number | null = null;
  const storage = {
    async get<T>(key: string): Promise<T | undefined> {
      return m.get(key) as T | undefined;
    },
    async put(keyOrEntries: string | Record<string, unknown>, value?: unknown): Promise<void> {
      if (typeof keyOrEntries === 'string') { m.set(keyOrEntries, value); return; }
      const entries = Object.entries(keyOrEntries);
      if (entries.length > MAX_CLES) throw new Error(`put of ${entries.length} entries: the storage takes at most ${MAX_CLES}`);
      for (const [k, v] of entries) m.set(k, v);
    },
    async delete(keyOrKeys: string | string[]): Promise<boolean | number> {
      const keys = typeof keyOrKeys === 'string' ? [keyOrKeys] : keyOrKeys;
      if (keys.length > MAX_CLES) throw new Error(`delete of ${keys.length} keys: the storage takes at most ${MAX_CLES}`);
      if (casser && keys.some((k) => k.startsWith('session:'))) {
        casser = false;
        throw new Error('the storage refused this delete');
      }
      let n = 0;
      for (const k of keys) if (m.delete(k)) n += 1;
      return typeof keyOrKeys === 'string' ? n === 1 : n;
    },
    async list<T>(opts: { prefix?: string; limit?: number } = {}): Promise<Map<string, T>> {
      const out = new Map<string, T>();
      for (const k of [...m.keys()].sort()) {
        if (opts.prefix !== undefined && !k.startsWith(opts.prefix)) continue;
        if (opts.limit !== undefined && out.size >= opts.limit) break;
        out.set(k, m.get(k) as T);
      }
      return out;
    },
    // The reseller book arms its alarm at each sign-up and code: held as one value, it never fires here.
    async getAlarm(): Promise<number | null> {
      return alarme;
    },
    async setAlarm(t: number | Date): Promise<void> {
      alarme = typeof t === 'number' ? t : t.getTime();
    },
  };
  return {
    m,
    state: { storage } as never,
    casserFinDeSession: () => { casser = true; },
    /** What the book itself holds, never what an answer says. */
    lignes: (prefixe: string) => [...m.keys()].filter((k) => k.startsWith(prefixe)).length,
  };
}

interface Livre { fetch(request: Request): Promise<Response> }

async function appel(livre: Livre, chemin: string, body: Record<string, unknown>) {
  try {
    const res = await livre.fetch(new Request(`https://do${chemin}`, { method: 'POST', body: JSON.stringify(body) }));
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  } catch {
    return { status: 500, json: {} as Record<string, unknown> };
  }
}

const MOT_DE_PASSE = 'grain-de-nere-77';
const NOUVEAU = 'toute-neuve-99';
const LENT = 120_000;

/** The next password work takes this long: `acte` begins and ends inside it. */
function pendantLeCalcul(acte: () => Promise<unknown>): void {
  const vrai = crypto.subtle.deriveBits.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, 'deriveBits').mockImplementationOnce(async (...a) => {
    const bits = await vrai(...a);
    await acte();
    return bits;
  });
}
afterEach(() => vi.restoreAllMocks());

/* ─── Shop+ buyer accounts ─── */

const TEL = '70 00 00 41';
const NOMS = { firstName: 'Awa', lastName: 'Ouédraogo' };

/** Her account, signed in on `n` phones: the signup's session and `n - 1` logins. */
async function acheteuse(n: number) {
  const mem = memoire();
  const livre = new BuyerAccountsDO(mem.state);
  const inscrite = await appel(livre, '/signup', { ...NOMS, phone: TEL, password: MOT_DE_PASSE });
  expect(inscrite.status, 'signup').toBe(200);
  const sessions = [inscrite.json['session'] as string];
  while (sessions.length < n) {
    const r = await appel(livre, '/login', { phone: TEL, password: MOT_DE_PASSE });
    expect(r.status, `login ${sessions.length + 1}`).toBe(200);
    sessions.push(r.json['session'] as string);
  }
  expect(mem.lignes('session:')).toBe(n);
  return { ...mem, livre, sessions };
}

async function ouvertes(livre: Livre, sessions: readonly string[]): Promise<number> {
  let n = 0;
  for (const s of sessions) if ((await appel(livre, '/profile', { session: s })).status === 200) n += 1;
  return n;
}

describe('Shop+ buyer accounts — every other session ends, however many there are', () => {
  it('an account signed in on 65 phones is recovered: the new session opens and every earlier one is gone from the book', async () => {
    const { livre, sessions, lignes } = await acheteuse(65);
    const code = (await appel(livre, '/recovery-code', { phone: TEL })).json['code'] as string;
    const rec = await appel(livre, '/recover', { ...NOMS, phone: TEL, code, newPassword: NOUVEAU });
    expect(rec.status, 'the recovery').toBe(200);
    expect(await ouvertes(livre, sessions), 'earlier sessions still open').toBe(0);
    expect((await appel(livre, '/profile', { session: rec.json['session'] })).status).toBe(200);
    expect(lignes('session:'), 'session rows in the book').toBe(1);
    expect(lignes('sessions-of:'), 'index entries in the book').toBe(1);
  }, LENT);

  it('a recovery that stops while ending the sessions leaves the code good: the same code, tried again, opens', async () => {
    const { livre, sessions, casserFinDeSession } = await acheteuse(2);
    const code = (await appel(livre, '/recovery-code', { phone: TEL })).json['code'] as string;
    const essai = { ...NOMS, phone: TEL, code, newPassword: NOUVEAU };
    casserFinDeSession();
    expect((await appel(livre, '/recover', essai)).status, 'the stopped recovery').toBe(500);
    const encore = await appel(livre, '/recover', essai);
    expect(encore.status, 'the same code, again').toBe(200);
    expect(await ouvertes(livre, sessions), 'earlier sessions still open').toBe(0);
    expect((await appel(livre, '/login', { phone: TEL, password: NOUVEAU })).status).toBe(200);
  }, LENT);

  it('a password change on an account signed in on 66 phones: the phone in her hand stays in, the 65 others are out', async () => {
    const { livre, sessions, lignes } = await acheteuse(66);
    const [enMain, ...autres] = sessions;
    const change = await appel(livre, '/profile', { session: enMain, currentPassword: MOT_DE_PASSE, newPassword: NOUVEAU });
    expect(change.status, 'the change').toBe(200);
    expect(await ouvertes(livre, autres), 'other sessions still open').toBe(0);
    expect(await ouvertes(livre, [enMain!]), 'the phone in her hand').toBe(1);
    expect(lignes('session:'), 'session rows in the book').toBe(1);
    expect((await appel(livre, '/login', { phone: TEL, password: NOUVEAU })).status).toBe(200);
  }, LENT);

  it('a password change that stops while ending the sessions leaves her password as it was', async () => {
    const { livre, sessions, casserFinDeSession } = await acheteuse(2);
    casserFinDeSession();
    const change = await appel(livre, '/profile', { session: sessions[0], currentPassword: MOT_DE_PASSE, newPassword: NOUVEAU });
    expect(change.status, 'the stopped change').toBe(500);
    expect((await appel(livre, '/login', { phone: TEL, password: MOT_DE_PASSE })).status, 'the password she had').toBe(200);
    expect((await appel(livre, '/login', { phone: TEL, password: NOUVEAU })).status, 'the password she asked for').toBe(401);
  }, LENT);

  it('an account signed in on 65 phones is deleted: no session is left in the book and her number is free again', async () => {
    const { livre, sessions, lignes } = await acheteuse(65);
    const fin = await appel(livre, '/delete', { session: sessions[0], currentPassword: MOT_DE_PASSE });
    expect(fin.status, 'the delete').toBe(200);
    expect(await ouvertes(livre, sessions), 'sessions still open').toBe(0);
    expect(lignes('session:'), 'session rows in the book').toBe(0);
    expect(lignes('sessions-of:'), 'index entries in the book').toBe(0);
    expect((await appel(livre, '/signup', { ...NOMS, phone: TEL, password: NOUVEAU })).status, 'the number, signed up again').toBe(200);
  }, LENT);

  it.each(['her recovery', 'her own change'] as const)('the old password, still being checked on another phone when %s is saved, opens nothing', async (quoi) => {
    const { livre, sessions, lignes } = await acheteuse(1);
    const code = (await appel(livre, '/recovery-code', { phone: TEL })).json['code'] as string;
    let sauvee = 0;
    pendantLeCalcul(async () => {
      sauvee = (quoi === 'her recovery'
        ? await appel(livre, '/recover', { ...NOMS, phone: TEL, code, newPassword: NOUVEAU })
        : await appel(livre, '/profile', { session: sessions[0], currentPassword: MOT_DE_PASSE, newPassword: NOUVEAU })).status;
    });
    const autre = await appel(livre, '/login', { phone: TEL, password: MOT_DE_PASSE });
    expect(sauvee, 'the new password was saved meanwhile').toBe(200);
    expect(autre).toEqual({ status: 401, json: { ok: false, reason: 'bad_credentials' } });
    expect(lignes('session:'), 'the one phone that is in, in the book').toBe(1);
    expect((await appel(livre, '/login', { phone: TEL, password: NOUVEAU })).status).toBe(200);
  }, LENT);
});

/* ─── Shop+ reseller accounts ─── */

const EMAIL = 'awa@example.bf';

/** Her admitted account, signed in on `n` phones: the signup's session and `n - 1` logins. */
async function revendeuse(n: number) {
  const mem = memoire();
  const livre = new ResellerAccountsDO(mem.state);
  const inscrite = await appel(livre, '/signup', { name: 'Awa Traoré', email: EMAIL, phone: '+226 70 00 00 01', password: MOT_DE_PASSE });
  expect(inscrite.status, 'signup').toBe(200);
  const accountId = inscrite.json['accountId'] as string;
  const sessions = [inscrite.json['session'] as string];
  const code = (await appel(livre, '/access-code', { accountId })).json['code'] as string;
  expect((await appel(livre, '/admission', { session: sessions[0], code })).status, 'admission').toBe(200);
  while (sessions.length < n) {
    const r = await appel(livre, '/login', { email: EMAIL, password: MOT_DE_PASSE });
    expect(r.status, `login ${sessions.length + 1}`).toBe(200);
    sessions.push(r.json['session'] as string);
  }
  expect(mem.lignes('session:')).toBe(n);
  return { ...mem, livre, accountId, sessions };
}

async function ouvertesRevendeuse(livre: Livre, sessions: readonly string[]): Promise<number> {
  let n = 0;
  for (const s of sessions) if ((await appel(livre, '/session', { session: s })).status === 200) n += 1;
  return n;
}

describe('Shop+ reseller accounts — every other session ends, however many there are', () => {
  it('a forgotten password on an account signed in on 65 phones: the new session opens and every earlier one is gone from the book', async () => {
    const { livre, accountId, sessions, lignes } = await revendeuse(65);
    const code = (await appel(livre, '/recovery-code', { accountId })).json['code'] as string;
    const rec = await appel(livre, '/recover', { email: EMAIL, code, newPassword: NOUVEAU });
    expect(rec.status, 'the recovery').toBe(200);
    expect(await ouvertesRevendeuse(livre, sessions), 'earlier sessions still open').toBe(0);
    expect(await ouvertesRevendeuse(livre, [rec.json['session'] as string])).toBe(1);
    expect(lignes('session:'), 'session rows in the book').toBe(1);
    expect(lignes('sessions-of:'), 'index entries in the book').toBe(1);
  }, LENT);

  it('a recovery that stops while ending the sessions leaves the code good and her password as it was: the same code, tried again, opens', async () => {
    const { livre, accountId, sessions, casserFinDeSession } = await revendeuse(2);
    const code = (await appel(livre, '/recovery-code', { accountId })).json['code'] as string;
    const essai = { email: EMAIL, code, newPassword: NOUVEAU };
    casserFinDeSession();
    expect((await appel(livre, '/recover', essai)).status, 'the stopped recovery').toBe(500);
    expect((await appel(livre, '/login', { email: EMAIL, password: NOUVEAU })).status, 'the password she asked for').toBe(401);
    const encore = await appel(livre, '/recover', essai);
    expect(encore.status, 'the same code, again').toBe(200);
    expect(await ouvertesRevendeuse(livre, sessions), 'earlier sessions still open').toBe(0);
    expect((await appel(livre, '/login', { email: EMAIL, password: NOUVEAU })).status).toBe(200);
  }, LENT);

  it('a password change on an account signed in on 66 phones: the phone in her hand stays in, the lost ones are out', async () => {
    const { livre, sessions, lignes } = await revendeuse(66);
    const [enMain, ...autres] = sessions;
    const change = await appel(livre, '/profile', { session: enMain, currentPassword: MOT_DE_PASSE, newPassword: NOUVEAU });
    expect(change.status, 'the change').toBe(200);
    expect(await ouvertesRevendeuse(livre, autres), 'other sessions still open').toBe(0);
    expect(await ouvertesRevendeuse(livre, [enMain!]), 'the phone in her hand').toBe(1);
    expect(lignes('session:'), 'session rows in the book').toBe(1);
    expect((await appel(livre, '/login', { email: EMAIL, password: NOUVEAU })).status).toBe(200);
  }, LENT);

  it('a password change that stops while ending the sessions leaves her password as it was', async () => {
    const { livre, sessions, casserFinDeSession } = await revendeuse(2);
    casserFinDeSession();
    const change = await appel(livre, '/profile', { session: sessions[0], currentPassword: MOT_DE_PASSE, newPassword: NOUVEAU });
    expect(change.status, 'the stopped change').toBe(500);
    expect((await appel(livre, '/login', { email: EMAIL, password: MOT_DE_PASSE })).status, 'the password she had').toBe(200);
    expect((await appel(livre, '/login', { email: EMAIL, password: NOUVEAU })).status, 'the password she asked for').toBe(401);
  }, LENT);

  it.each(['her recovery', 'her own change'] as const)('the old password, still being checked on another phone when %s is saved, opens nothing', async (quoi) => {
    const { livre, accountId, sessions, lignes } = await revendeuse(1);
    const code = (await appel(livre, '/recovery-code', { accountId })).json['code'] as string;
    let sauvee = 0;
    pendantLeCalcul(async () => {
      sauvee = (quoi === 'her recovery'
        ? await appel(livre, '/recover', { email: EMAIL, code, newPassword: NOUVEAU })
        : await appel(livre, '/profile', { session: sessions[0], currentPassword: MOT_DE_PASSE, newPassword: NOUVEAU })).status;
    });
    const autre = await appel(livre, '/login', { email: EMAIL, password: MOT_DE_PASSE });
    expect(sauvee, 'the new password was saved meanwhile').toBe(200);
    expect(autre).toEqual({ status: 401, json: { ok: false, reason: 'bad_credentials' } });
    expect(lignes('session:'), 'the one phone that is in, in the book').toBe(1);
    expect((await appel(livre, '/login', { email: EMAIL, password: NOUVEAU })).status).toBe(200);
  }, LENT);
});
