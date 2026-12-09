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
 * object makes. No transactions, no input gate — the concurrency laws the real
 * object relies on are NOT proven here, only the counting.
 */
function memoire() {
  const m = new Map<string, unknown>();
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
  };
  return { m, livre: new ResellerAccountsDO({ storage } as unknown as ConstructorParameters<typeof ResellerAccountsDO>[0]) };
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
    await inscrire(livre);
    expect(dus.filter((id) => m.has(`account:${id}`))).toEqual(dus.slice(50));
    for (const id of dus.slice(0, 50)) expect(restes(m, id), id).toEqual([]);
    await inscrire(livre);
    for (const id of dus) expect(restes(m, id), id).toEqual([]);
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
