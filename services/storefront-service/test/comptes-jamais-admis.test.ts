import { describe, expect, it } from 'vitest';
import { DELAI_EFFACEMENT_MS, ResellerAccountsDO } from '../worker/reseller-accounts-do.js';

/**
 * ═══ THE ERASE SWEEP AND THE BACKFILL, COUNTED — on the REAL account book with
 * only its storage doubled ═══
 *
 * The real Worker proves the rule end to end (`comptes-jamais-admis.e2e.test.ts`:
 * day 30, day 50, an admitted account kept, a record from before the rule).
 * What a seam test cannot afford to plant is the arithmetic at scale: sixty
 * accounts due at once, a hundred and twenty records from before the rule, a
 * bare session row from before SESSION-VIE-1. So this file drives the REAL
 * `ResellerAccountsDO` through its REAL `fetch` with ONE double: the storage.
 *
 * THE DOUBLE'S BOUND, stated: `get` / `put` (key or record) / `delete` (key or
 * keys) / `list({prefix, limit, startAfter})` over a sorted map, the calls this
 * object makes, and its alarm held as one value (`getAlarm` / `setAlarm`).
 * The alarm never fires by itself: `sonner()` runs `alarm()` the way the
 * runtime does — no alarm set while it runs (getAlarm() answers null inside
 * a running alarm under Miniflare 4.20260708.1), and what it sets stands.
 * `casserApresUnLot()` makes the delete after the next one throw once — the
 * stand-in for a run that stops between two deletes, copied from
 * `casserFinDeSession()` in `sessions-toutes-fermees.test.ts`.
 * No transactions, no input gate — the concurrency laws the real object
 * relies on are NOT proven here, only the counting.
 */
function memoire() {
  const m = new Map<string, unknown>();
  let alarme: number | null = null;
  let arret: number | null = null;
  const storage = {
    async get<T>(key: string): Promise<T | undefined> {
      return m.get(key) as T | undefined;
    },
    async put(keyOrEntries: string | Record<string, unknown>, value?: unknown): Promise<void> {
      if (typeof keyOrEntries === 'string') m.set(keyOrEntries, value);
      else for (const [k, v] of Object.entries(keyOrEntries)) m.set(k, v);
    },
    async delete(keyOrKeys: string | string[]): Promise<boolean | number> {
      const keys = typeof keyOrKeys === 'string' ? [keyOrKeys] : keyOrKeys;
      if (keys.length > 128) throw new Error(`a delete takes at most 128 keys, asked ${keys.length}`);
      if (arret !== null) {
        if (arret === 0) {
          arret = null;
          throw new Error('the storage refused this delete');
        }
        arret -= 1;
      }
      let n = 0;
      for (const k of keys) if (m.delete(k)) n += 1;
      return typeof keyOrKeys === 'string' ? n === 1 : n;
    },
    async list<T>(opts: { prefix?: string; limit?: number; startAfter?: string } = {}): Promise<Map<string, T>> {
      const out = new Map<string, T>();
      for (const k of [...m.keys()].sort()) {
        if (opts.prefix !== undefined && !k.startsWith(opts.prefix)) continue;
        if (opts.startAfter !== undefined && k <= opts.startAfter) continue;
        if (opts.limit !== undefined && out.size >= opts.limit) break;
        out.set(k, m.get(k) as T);
      }
      return out;
    },
    async getAlarm(): Promise<number | null> {
      return alarme;
    },
    async setAlarm(t: number | Date): Promise<void> {
      alarme = typeof t === 'number' ? t : t.getTime();
    },
  };
  const livre = new ResellerAccountsDO({ storage } as unknown as ConstructorParameters<typeof ResellerAccountsDO>[0]);
  return {
    m,
    livre,
    alarme: () => alarme,
    reglerAlarme: (t: number | null): void => { alarme = t; },
    sonner: async (): Promise<void> => { alarme = null; await livre.alarm(); },
    casserApresUnLot: (): void => { arret = 1; },
  };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const MOT_DE_PASSE = 'grain-de-nere-77';
const JOUR_MS = 24 * 60 * 60 * 1000;
let suivant = 0;

async function appel(livre: ResellerAccountsDO, chemin: string, body: Record<string, unknown>) {
  const res = await livre.fetch(new Request(`https://do${chemin}`, { method: 'POST', body: JSON.stringify(body) }));
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}
async function inscrire(livre: ResellerAccountsDO): Promise<string> {
  suivant += 1;
  const r = await appel(livre, '/signup', { name: 'Declic', email: `declic${suivant}@example.bf`, phone: '+226 70 00 00 09', password: MOT_DE_PASSE });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return String(r.json['accountId']);
}

interface Plante { state?: 'pending_access' | 'active' | 'paused'; effaceApres?: string; cleAttente?: string; sessionNue?: boolean }
/** One account as the book keeps it — record, e-mail, a session and its index, a history row, and (if given) its erase key. */
async function planter(m: Map<string, unknown>, accountId: string, p: Plante = {}): Promise<{ email: string; hash: string }> {
  const email = `${accountId}@example.bf`;
  const hash = await sha256Hex(`SPS-${accountId}`);
  const now = new Date().toISOString();
  m.set(`account:${accountId}`, {
    accountId, name: 'Plantée', email, phone: '+226 70 00 00 01', state: p.state ?? 'pending_access', createdAt: now,
    passwordSaltHex: '00', passwordHashHex: '00', passwordIterations: 100_000,
    ...(p.effaceApres !== undefined ? { effaceApres: p.effaceApres } : {}),
  });
  m.set(`email:${await sha256Hex(email)}`, accountId);
  if (p.sessionNue === true) m.set(`session:${hash}`, accountId);
  else {
    m.set(`session:${hash}`, { accountId, issuedAt: now, lastSeenAt: now });
    m.set(`sessions-of:${accountId}:${hash}`, now);
  }
  m.set(`audit:${accountId}:${now}`, { accountId, state: 'pending_access', at: now, by: 'signup' });
  const cle = p.cleAttente ?? p.effaceApres;
  if (cle !== undefined) m.set(`attente:${cle}:${accountId}`, accountId);
  return { email, hash };
}
const ids = (de: number, n: number): string[] => Array.from({ length: n }, (_, i) => `rs-${String(de + i).padStart(4, '0')}`);
const passe = (i: number): string => new Date(Date.now() - JOUR_MS + i).toISOString();
/** Every key under her id but her history rows. */
const restes = (m: Map<string, unknown>, accountId: string): string[] =>
  [...m.keys()].filter((k) => !k.startsWith('audit:') && (k.includes(`:${accountId}`) || m.get(k) === accountId));

describe('the erase sweep — fifty at a time, only a still-pending account whose time is its key\'s own', () => {
  it('sixty accounts due: one sign-up erases fifty, the next the other ten; nothing of theirs is left but their history rows', async () => {
    const { m, livre } = memoire();
    const dus = ids(1000, 60);
    for (const [i, id] of dus.entries()) await planter(m, id, { effaceApres: passe(i) });
    // A freed id can be drawn again (one in 10 000 per id), so a sign-up here
    // may take one of theirs: what is left under it is HERS, not theirs.
    const plantee = (id: string): boolean => (m.get(`account:${id}`) as { name?: string } | undefined)?.name === 'Plantée';
    const premiere = await inscrire(livre);
    expect(dus.filter(plantee)).toEqual(dus.slice(50));
    for (const id of dus.slice(0, 50).filter((id) => id !== premiere)) expect(restes(m, id), id).toEqual([]);
    const seconde = await inscrire(livre);
    expect(dus.filter(plantee)).toEqual([]);
    for (const id of dus.filter((id) => id !== premiere && id !== seconde)) expect(restes(m, id), id).toEqual([]);
    expect(dus.every((id) => [...m.keys()].some((k) => k.startsWith(`audit:${id}:`))), 'every history row stays').toBe(true);
  });

  it('a key whose account was admitted, paused, given a later time, or already erased: the key goes, the account stays', async () => {
    const { m, livre } = memoire();
    const t = passe(0);
    await planter(m, 'rs-2000', { state: 'active', effaceApres: t });
    await planter(m, 'rs-2001', { state: 'paused', effaceApres: t });
    await planter(m, 'rs-2002', { effaceApres: new Date(Date.now() + JOUR_MS).toISOString(), cleAttente: t });
    m.set(`attente:${t}:rs-2003`, 'rs-2003');
    await inscrire(livre);
    expect([...m.keys()].filter((k) => k.startsWith(`attente:${t}:`))).toEqual([]);
    for (const id of ['rs-2000', 'rs-2001', 'rs-2002']) expect(m.has(`account:${id}`), id).toBe(true);
    expect((m.get('account:rs-2002') as { state: string }).state).toBe('pending_access');
  });

  it('a bare session row from before SESSION-VIE-1 goes with her — so a freed id can never open with it — and another account\'s bare row stays', async () => {
    const { m, livre } = memoire();
    const elle = await planter(m, 'rs-2100', { effaceApres: passe(0), sessionNue: true });
    const autre = await planter(m, 'rs-2101', { state: 'active', sessionNue: true });
    await inscrire(livre);
    expect(m.has(`session:${elle.hash}`)).toBe(false);
    expect(m.get(`session:${autre.hash}`)).toBe('rs-2101');
  });

  it('a code moves her time to now + thirty days and replaces her key — and never brings a later time earlier', async () => {
    const { m, livre } = memoire();
    const bientot = new Date(Date.now() + JOUR_MS).toISOString();
    await planter(m, 'rs-2200', { effaceApres: bientot });
    const avant = Date.now();
    expect((await appel(livre, '/access-code', { accountId: 'rs-2200' })).status).toBe(200);
    const apres = (m.get('account:rs-2200') as { effaceApres: string }).effaceApres;
    expect(Date.parse(apres) - avant).toBeGreaterThanOrEqual(DELAI_EFFACEMENT_MS);
    expect(Date.parse(apres) - avant).toBeLessThan(DELAI_EFFACEMENT_MS + 5_000);
    expect([...m.keys()].filter((k) => k.startsWith('attente:'))).toEqual([`attente:${apres}:rs-2200`]);

    const loin = new Date(Date.now() + 60 * JOUR_MS).toISOString();
    await planter(m, 'rs-2201', { effaceApres: loin });
    expect((await appel(livre, '/access-code', { accountId: 'rs-2201' })).status).toBe(200);
    expect((m.get('account:rs-2201') as { effaceApres: string }).effaceApres).toBe(loin);
    expect(m.has(`attente:${loin}:rs-2201`)).toBe(true);
  });
});

describe('a code sweeps too', () => {
  it('a due account goes when the founder gives another account its code', async () => {
    const { m, livre } = memoire();
    await planter(m, 'rs-2300', { effaceApres: passe(0) });
    await planter(m, 'rs-2301', { effaceApres: new Date(Date.now() + JOUR_MS).toISOString() });
    expect((await appel(livre, '/access-code', { accountId: 'rs-2301' })).status).toBe(200);
    expect(restes(m, 'rs-2300')).toEqual([]);
    expect(m.has('account:rs-2301')).toBe(true);
  });
});

describe('the backfill — fifty account records a sign-up, from a cursor that cycles', () => {
  it('a hundred and twenty pending records from before the rule: fifty more are read at each sign-up, each pending one gets now + thirty days, and the cycle ends with every one of them filled', async () => {
    const { m, livre } = memoire();
    const anciens = ids(3000, 120);
    for (const id of anciens) await planter(m, id);
    await planter(m, 'rs-2999', { state: 'active' });
    const avant = Date.now();
    await inscrire(livre);
    const remplis = () => anciens.filter((id) => (m.get(`account:${id}`) as { effaceApres?: string }).effaceApres !== undefined);
    // The first fifty records in key order: the active one, then forty-nine of hers.
    expect(remplis()).toEqual(anciens.slice(0, 49));
    expect(m.get('attente-curseur')).toBe('account:rs-3048');
    expect((m.get('account:rs-2999') as { effaceApres?: string }).effaceApres, 'an active account is never given a time').toBeUndefined();
    for (const id of remplis()) {
      const t = (m.get(`account:${id}`) as { effaceApres: string }).effaceApres;
      expect(Date.parse(t) - avant).toBeGreaterThanOrEqual(DELAI_EFFACEMENT_MS);
      expect(m.get(`attente:${t}:${id}`)).toBe(id);
    }
    // Each sign-up reads the next fifty records after the cursor (her own new
    // account among them when its id falls there), until the cycle ends.
    for (let tour = 0; tour < 5 && m.has('attente-curseur'); tour += 1) {
      const curseur = m.get('attente-curseur') as string;
      const lus = [...m.keys()].filter((k) => k.startsWith('account:') && k > curseur).sort().slice(0, 50);
      await inscrire(livre);
      const ensuite = m.get('attente-curseur') as string | undefined;
      if (ensuite !== undefined) expect(ensuite).toBe(lus.at(-1));
    }
    expect(m.has('attente-curseur'), 'the cycle ended').toBe(false);
    expect(remplis()).toEqual(anciens);
  });
});

describe('the book\'s one alarm — set at each sign-up and code, run on the day, only ever moved earlier', () => {
  const premiere = (m: Map<string, unknown>): number =>
    Math.min(...[...m.keys()].filter((k) => k.startsWith('attente:')).map((k) => Date.parse(k.split(':').slice(1, -1).join(':'))));

  it('a sign-up arms it at the first erase time waiting; an alarm waiting sooner is never pushed back, a later one is brought forward', async () => {
    const { m, livre, alarme, reglerAlarme } = memoire();
    const id = await inscrire(livre);
    const t = Date.parse((m.get(`account:${id}`) as { effaceApres: string }).effaceApres);
    expect(alarme(), 'the first sign-up arms it at her own day').toBe(t);
    const tot = Date.now() - 1_000; // a run waiting to go on at once
    reglerAlarme(tot);
    await inscrire(livre);
    expect(alarme(), 'never pushed back').toBe(tot);
    reglerAlarme(t + JOUR_MS);
    await inscrire(livre);
    expect(alarme(), 'brought forward to the first day waiting').toBe(t);
  });

  it('a sign-up refused after its backfill still arms it: the old record it gave a day is waited for', async () => {
    const { m, livre, alarme } = memoire();
    const ancienne = await planter(m, 'rs-4300');
    const r = await appel(livre, '/signup', { name: 'Declic', email: ancienne.email, phone: '+226 70 00 00 09', password: MOT_DE_PASSE });
    expect(r.json['reason']).toBe('email_taken');
    expect(alarme()).toBe(Date.parse((m.get('account:rs-4300') as { effaceApres: string }).effaceApres));
  });

  it('a code arms it when nothing else waits', async () => {
    const { m, livre, alarme } = memoire();
    await planter(m, 'rs-4200');
    expect((await appel(livre, '/access-code', { accountId: 'rs-4200' })).status).toBe(200);
    expect(alarme()).toBe(Date.parse((m.get('account:rs-4200') as { effaceApres: string }).effaceApres));
  });

  it('sixty due: the alarm erases fifty and runs again at once, then the other ten and waits for the next day; with nothing waiting it sets nothing', async () => {
    const { m, sonner, alarme } = memoire();
    const dus = ids(4000, 60);
    for (const [i, id] of dus.entries()) await planter(m, id, { effaceApres: passe(i) });
    const demain = new Date(Date.now() + JOUR_MS).toISOString();
    await planter(m, 'rs-4100', { effaceApres: demain });
    await sonner();
    expect(dus.filter((id) => m.has(`account:${id}`))).toEqual(dus.slice(50));
    expect(alarme(), 'it runs again').not.toBeNull();
    expect(alarme()!, 'at once').toBeLessThanOrEqual(Date.now());
    await sonner();
    for (const id of dus) expect(restes(m, id), id).toEqual([]);
    expect(alarme(), 'then it waits for the next day').toBe(Date.parse(demain));
    m.delete(`attente:${demain}:rs-4100`);
    await sonner();
    expect(alarme(), 'nothing waits, nothing is set').toBeNull();
  });

  it('a hundred and twenty records from before the rule: the alarm goes on with the backfill at once, with no sign-up, until every one has its day', async () => {
    const { m, sonner, alarme } = memoire();
    const anciens = ids(5000, 120);
    for (const id of anciens) await planter(m, id);
    await sonner();
    expect(m.get('attente-curseur'), 'mid-pass').toBeDefined();
    expect(alarme(), 'it goes on').not.toBeNull();
    expect(alarme()!, 'at once').toBeLessThanOrEqual(Date.now());
    await sonner();
    await sonner();
    expect(m.has('attente-curseur'), 'the pass ended').toBe(false);
    expect(anciens.filter((id) => (m.get(`account:${id}`) as { effaceApres?: string }).effaceApres === undefined)).toEqual([]);
    expect(alarme(), 'then it waits for the first day').toBe(premiere(m));
  });
});

describe('a run that stops between two deletes', () => {
  it('leaves every account it did not finish with its record AND its erase key, so the next run erases it whole', async () => {
    const { m, sonner, casserApresUnLot } = memoire();
    const [a, b] = ids(6000, 2) as [string, string];
    const quand = new Map([[a, passe(0)], [b, passe(1)]]);
    await planter(m, a, { effaceApres: quand.get(a)! });
    // Sixty-one more phones for the first account: its keys fill the first
    // delete of 128 but one, so the second account's keys fall across two.
    const now = new Date().toISOString();
    for (let i = 0; i < 61; i += 1) {
      const h = await sha256Hex(`${a}-telephone-${i}`);
      m.set(`session:${h}`, { accountId: a, issuedAt: now, lastSeenAt: now });
      m.set(`sessions-of:${a}:${h}`, now);
    }
    await planter(m, b, { effaceApres: quand.get(b)! });
    casserApresUnLot();
    await expect(sonner()).rejects.toThrow('the storage refused this delete');
    expect(m.has(`account:${b}`), 'the run stopped before the second account was erased').toBe(true);
    for (const id of [a, b]) {
      if (m.has(`account:${id}`)) expect(m.has(`attente:${quand.get(id)}:${id}`), `${id} is still keyed for the next run`).toBe(true);
    }
    await sonner();
    for (const id of [a, b]) expect(restes(m, id), id).toEqual([]);
  });
});
