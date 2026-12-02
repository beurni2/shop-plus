import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { deserialize } from 'node:v8';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * ═══ THE SESSION DOORS HAVE A CEILING PER ADDRESS, ASKED BEFORE THE BOOK ═══
 *
 * Every door that carries a reseller's session (her session check, admission,
 * profile, logout, her sales, a contest, and every guarded write or read that
 * presents an `SPS-` session) and every door that carries a buyer's session
 * (profile, logout, orders, saved items, leaving) has one per-address budget
 * per family. Past it the door answers 429 `too_many_requests` with a
 * Retry-After, in the door's own shape — and the accounts book is never asked.
 * No binding (or a binding that throws) leaves the door open. Login, sign-up
 * and recovery keep their own budgets.
 *
 * « The book was never asked » is read from the book itself: a session record
 * is rewritten (`lastSeenAt`) when it is presented more than a quarter of its
 * idle life after the last time, so its stored bytes are read straight from
 * the store before and after the refused knocks. A control knock from another
 * address shows the same read DOES see a call.
 *
 * The real combined Worker under Miniflare, with Miniflare's own rate limiters.
 * Its window is fixed and aligned on the wall clock, so each test starts in a
 * window with room left.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const PLAFOND = 3;
const PERIODE_MS = 60_000;
/** idle 20 s ⇒ a session presented more than 5 s after its last use is rewritten */
const IDLE_MS = '20000';
const TOUCHE_MS = 5_500;
const MOT = 'grain-de-nere-77';

const DOS = {
  STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO',
  COMPTES_CLIENTES: 'BuyerAccountsDO', RESELLER: 'ResellerFeedDO',
} as const;

const persist = mkdtempSync(join(tmpdir(), 'plafond-sessions-'));
const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: DOS,
  durableObjectsPersist: persist,
  bindings: { SESSION_IDLE_MS: IDLE_MS },
  ratelimits: {
    LIMITE_SESSIONS: { namespace_id: '1008', simple: { limit: PLAFOND, period: 60 } },
    LIMITE_SESSIONS_CLIENTES: { namespace_id: '1009', simple: { limit: PLAFOND, period: 60 } },
    // the login doors are bound too, small, so « their own budget » is a
    // budget that can be spent — not a door open for want of a binding
    LIMITE_CONNEXIONS: { namespace_id: '1004', simple: { limit: PLAFOND, period: 60 } },
    LIMITE_CONNEXIONS_CLIENTES: { namespace_id: '1006', simple: { limit: PLAFOND, period: 60 } },
  },
});

const persistNu = mkdtempSync(join(tmpdir(), 'plafond-sessions-nu-'));
const nu = new Miniflare({ modules: true, scriptPath: SCRIPT, durableObjects: DOS, durableObjectsPersist: persistNu, bindings: {} });

beforeAll(async () => {
  await Promise.all([mf.ready, nu.ready]);
});
afterAll(async () => {
  await Promise.all([mf.dispose(), nu.dispose()]);
  rmSync(persist, { recursive: true, force: true });
  rmSync(persistNu, { recursive: true, force: true });
});

/** Start in a window with at least `marge` left, so no walk straddles a reset. */
async function fenetre(marge = 25_000): Promise<void> {
  const reste = PERIODE_MS - (Date.now() % PERIODE_MS);
  if (reste < marge) await new Promise((r) => setTimeout(r, reste + 50));
}
const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

let ip = 0;
/** A fresh address, so no test spends another's budget. */
const adresse = (): string => {
  ip += 1;
  return `10.${Math.floor(ip / 250)}.${ip % 250}.7`;
};

type Reponse = { status: number; text: string; json: Record<string, unknown>; headers: Headers };
async function frappe(ici: Miniflare, de: string, method: string, path: string, session?: string, body: unknown = {}): Promise<Reponse> {
  const headers: Record<string, string> = { 'CF-Connecting-IP': de };
  if (session !== undefined) headers['Authorization'] = `Bearer ${session}`;
  const init: RequestInit = { method, headers };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await ici.dispatchFetch(`https://svc${path}`, init);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* the status says it */
  }
  return { status: res.status, text, json, headers: res.headers };
}

let k = 0;
async function revendeuse(ici: Miniflare = mf): Promise<string> {
  k += 1;
  const email = `plafond${k}@example.bf`;
  const de = adresse();
  const s = await frappe(ici, de, 'POST', '/reseller/signup', undefined, { name: `Awa Plafond ${k}`, email, phone: `+226 72 00 ${String(k).padStart(2, '0')} 00`, password: MOT });
  expect(s.status, s.text).toBe(200);
  const l = await frappe(ici, de, 'POST', '/reseller/login', undefined, { email, password: MOT });
  expect(l.status, l.text).toBe(200);
  return String(l.json['session']);
}
let n = 0;
async function cliente(ici: Miniflare = mf): Promise<{ phone: string; session: string }> {
  n += 1;
  const d = String(76_500_000 + n);
  const phone = `${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 6)} ${d.slice(6, 8)}`;
  const r = await frappe(ici, adresse(), 'POST', '/buyer/signup', undefined, { firstName: 'Awa', lastName: 'Ouédraogo', phone, password: MOT });
  expect(r.status, r.text).toBe(200);
  return { phone, session: String(r.json['session']) };
}

/** Every door of the reseller's session family, as she would knock. */
const portesRevendeuse: [string, string, unknown][] = [
  ['POST', '/reseller/session', {}],
  ['POST', '/reseller/admission', { code: 'SPA-AAAA-AAAA' }],
  ['POST', '/reseller/profile', {}],
  ['GET', '/reseller/ventes', undefined],
  ['POST', '/reseller/ventes/ord-inconnue/contester', { texte: 'pas ma vente' }],
  ['POST', '/reseller/logout', {}],
];
/** The guarded routes that present her session to the book. */
const portesGardees: [string, string, unknown][] = [
  ['POST', '/listings', {}],
  ['GET', '/storefronts/sf-plafond', undefined],
];
/** Every door of the buyer's session family. */
const portesCliente: [string, string, unknown][] = [
  ['POST', '/buyer/profile', {}],
  ['POST', '/buyer/orders', {}],
  ['POST', '/buyer/articles', {}],
  ['POST', '/buyer/delete', { currentPassword: MOT }],
  ['POST', '/buyer/logout', {}],
];

/* ─────────── the store's own bytes: did the book see a call? ─────────── */

const fichiers = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? fichiers(join(d, f)) : [join(d, f)]));
/** The stored bytes of this session's record, read straight from the book's store while it
 *  runs — compared byte for byte, shown decoded beside them so a difference reads plainly. */
function octetsSession(session: string): string {
  const cle = `session:${createHash('sha256').update(session).digest('hex')}`;
  const trouves: string[] = [];
  for (const f of fichiers(persist).filter((x) => x.endsWith('.sqlite') && !x.includes('metadata'))) {
    const db = new DatabaseSync(f, { readOnly: true });
    try {
      if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_cf_KV'").all().length === 0) continue;
      const r = db.prepare('SELECT key, value FROM _cf_KV').all().find((x) => Buffer.from((x as { key: Uint8Array }).key).toString('latin1') === cle) as { value: Uint8Array } | undefined;
      if (r !== undefined) trouves.push(`${JSON.stringify(deserialize(Buffer.from(r.value)))} ${Buffer.from(r.value).toString('hex')}`);
    } finally {
      db.close();
    }
  }
  if (trouves.length > 1) throw new Error(`expected one session record, found ${trouves.length}`);
  if (trouves.length === 0) return 'record gone';
  return trouves[0]!;
}

describe('the reseller\'s session doors: one budget per address, asked before the book', () => {
  it('past the ceiling every door of the family — her own doors and the guarded routes — answers 429 by name with Retry-After; another address is untouched', async () => {
    await fenetre();
    const session = await revendeuse();
    const A = adresse();
    // within the ceiling, three asks on three different doors all reach the book
    for (const [m, p, b] of portesRevendeuse.slice(0, PLAFOND)) {
      expect((await frappe(mf, A, m, p, session, b)).status, `${m} ${p} within the ceiling`).not.toBe(429);
    }
    for (const [m, p, b] of portesRevendeuse) {
      const r = await frappe(mf, A, m, p, session, b);
      expect(r.status, `${m} ${p} past the ceiling: ${r.text}`).toBe(429);
      expect(r.json).toEqual({ ok: false, reason: 'too_many_requests' });
      expect(r.headers.get('retry-after')).toBe('60');
      expect(r.headers.get('access-control-allow-origin')).toBe('*');
    }
    for (const [m, p, b] of portesGardees) {
      const r = await frappe(mf, A, m, p, session, b);
      expect(r.status, `${m} ${p} past the ceiling: ${r.text}`).toBe(429);
      expect(r.json).toEqual({ error: 'too_many_requests' });
      expect(r.headers.get('retry-after')).toBe('60');
    }
    // a preflight is never refused
    expect((await frappe(mf, A, 'OPTIONS', '/reseller/session')).status).toBe(204);
    // another address has its own budget
    const ailleurs = await frappe(mf, adresse(), 'POST', '/reseller/session', session);
    expect(ailleurs.status, ailleurs.text).toBe(200);
  }, 90_000);

  it('the refused knocks never reach the book: her session record\'s stored bytes are the same before and after; a knock from another address changes them', async () => {
    await fenetre(40_000);
    const session = await revendeuse();
    const C = adresse();
    // the ceiling is spent with sessions that are nobody's — her record is not presented
    for (let i = 0; i < PLAFOND; i += 1) expect((await frappe(mf, C, 'POST', '/reseller/session', `SPS-personne-${i}`)).status).not.toBe(429);
    await attendre(TOUCHE_MS);
    const avant = octetsSession(session);
    expect(avant, 'her record is in the store before the knocks').not.toBe('record gone');
    const refus: string[] = [];
    // the doors that read her session first, then the one that would end it
    const lecture = [...portesRevendeuse, ...portesGardees].filter(([, p]) => p !== '/reseller/logout');
    const fin = portesRevendeuse.filter(([, p]) => p === '/reseller/logout');
    for (const [m, p, b] of lecture) {
      const r = await frappe(mf, C, m, p, session, b);
      refus.push(`${m} ${p} ${r.status}`);
    }
    expect(octetsSession(session), `the book saw none of: ${refus.join(' · ')}`).toBe(avant);
    for (const [m, p, b] of fin) {
      const r = await frappe(mf, C, m, p, session, b);
      refus.push(`${m} ${p} ${r.status}`);
    }
    expect(octetsSession(session), `the book saw none of: ${refus.join(' · ')}`).toBe(avant);
    expect(refus.every((r) => r.endsWith(' 429')), refus.join(' · ')).toBe(true);
    // control: the same read sees a call that does reach the book
    expect((await frappe(mf, adresse(), 'POST', '/reseller/session', session)).status).toBe(200);
    expect(octetsSession(session), 'a call that reaches the book rewrites the record').not.toBe(avant);
  }, 90_000);
});

describe('the buyer\'s session doors: one budget per address, asked before the book', () => {
  it('past the ceiling every door answers 429 by name with Retry-After and the buyer site\'s CORS; the reseller\'s family is a separate budget; another address is untouched', async () => {
    await fenetre();
    const { session } = await cliente();
    const B = adresse();
    const temoin = await frappe(mf, adresse(), 'POST', '/buyer/profile', session);
    expect(temoin.status, temoin.text).toBe(200);
    for (const [m, p, b] of portesCliente.slice(0, PLAFOND)) {
      expect((await frappe(mf, B, m, p, session, b)).status, `${m} ${p} within the ceiling`).not.toBe(429);
    }
    for (const [m, p, b] of portesCliente) {
      const r = await frappe(mf, B, m, p, session, b);
      expect(r.status, `${m} ${p} past the ceiling: ${r.text}`).toBe(429);
      expect(r.json).toEqual({ ok: false, reason: 'too_many_requests' });
      expect(r.headers.get('retry-after')).toBe('60');
      expect(r.headers.get('access-control-allow-origin')).toBe(temoin.headers.get('access-control-allow-origin'));
    }
    // the reseller's family is its own budget at the same address
    const sienne = await revendeuse();
    expect((await frappe(mf, B, 'POST', '/reseller/session', sienne)).status).toBe(200);
    expect((await frappe(mf, adresse(), 'POST', '/buyer/profile', session)).status).toBe(200);
  }, 90_000);

  it('the refused knocks never reach the book: her session record\'s stored bytes are the same before and after; a knock from another address changes them', async () => {
    await fenetre(40_000);
    const { session } = await cliente();
    const D = adresse();
    for (let i = 0; i < PLAFOND; i += 1) expect((await frappe(mf, D, 'POST', '/buyer/profile', `SPC-personne-${i}`)).status).not.toBe(429);
    await attendre(TOUCHE_MS);
    const avant = octetsSession(session);
    expect(avant, 'her record is in the store before the knocks').not.toBe('record gone');
    const refus: string[] = [];
    // the doors that read her session first, then the two that would end it
    const fin = (p: string) => p === '/buyer/delete' || p === '/buyer/logout';
    for (const [m, p, b] of portesCliente.filter(([, x]) => !fin(x))) {
      const r = await frappe(mf, D, m, p, session, b);
      refus.push(`${m} ${p} ${r.status}`);
    }
    expect(octetsSession(session), `the book saw none of: ${refus.join(' · ')}`).toBe(avant);
    for (const [m, p, b] of portesCliente.filter(([, x]) => fin(x))) {
      const r = await frappe(mf, D, m, p, session, b);
      refus.push(`${m} ${p} ${r.status}`);
    }
    expect(octetsSession(session), `the book saw none of: ${refus.join(' · ')}`).toBe(avant);
    expect(refus.every((r) => r.endsWith(' 429')), refus.join(' · ')).toBe(true);
    expect((await frappe(mf, adresse(), 'POST', '/buyer/profile', session)).status).toBe(200);
    expect(octetsSession(session), 'a call that reaches the book rewrites the record').not.toBe(avant);
  }, 90_000);
});

describe('the ceiling fails open, and login keeps its own budget', () => {
  it('with no binding the doors stay open: ten knocks from one address all reach the book', async () => {
    const sienne = await revendeuse(nu);
    const { session } = await cliente(nu);
    const E = adresse();
    for (let i = 1; i <= 10; i += 1) {
      expect((await frappe(nu, E, 'POST', '/reseller/session', sienne)).status, `reseller knock ${i}`).toBe(200);
      expect((await frappe(nu, E, 'POST', '/buyer/profile', session)).status, `buyer knock ${i}`).toBe(200);
      expect((await frappe(nu, E, 'POST', '/listings', sienne, {})).status, `guarded knock ${i}`).not.toBe(429);
    }
  }, 90_000);

  it('a spent session budget leaves login open at the same address, and a spent login budget leaves the session doors open', async () => {
    await fenetre();
    k += 1;
    const email = `plafond${k}@example.bf`;
    expect((await frappe(mf, adresse(), 'POST', '/reseller/signup', undefined, { name: `Awa Plafond ${k}`, email, phone: `+226 72 00 ${String(k).padStart(2, '0')} 00`, password: MOT })).status).toBe(200);
    const { phone, session: sa } = await cliente();
    const F = adresse();
    const elle = String((await frappe(mf, adresse(), 'POST', '/reseller/login', undefined, { email, password: MOT })).json['session']);
    for (let i = 0; i <= PLAFOND; i += 1) await frappe(mf, F, 'POST', '/reseller/session', elle);
    for (let i = 0; i <= PLAFOND; i += 1) await frappe(mf, F, 'POST', '/buyer/profile', sa);
    expect((await frappe(mf, F, 'POST', '/reseller/session', elle)).status, 'her session budget is spent').toBe(429);
    expect((await frappe(mf, F, 'POST', '/buyer/profile', sa)).status, 'her session budget is spent').toBe(429);
    expect((await frappe(mf, F, 'POST', '/reseller/login', undefined, { email, password: MOT })).status, 'login keeps its own budget').toBe(200);
    expect((await frappe(mf, F, 'POST', '/buyer/login', undefined, { phone, password: MOT })).status, 'login keeps its own budget').toBe(200);
    // and the other way: a spent login budget leaves the session doors open
    const G = adresse();
    for (let i = 0; i < PLAFOND; i += 1) expect((await frappe(mf, G, 'POST', '/reseller/login', undefined, { email, password: 'pas-le-bon' })).status).toBe(401);
    expect((await frappe(mf, G, 'POST', '/reseller/login', undefined, { email, password: MOT })).status, 'login budget spent').toBe(429);
    expect((await frappe(mf, G, 'POST', '/reseller/session', elle)).status, 'the session doors are a separate budget').toBe(200);
  }, 90_000);
});
