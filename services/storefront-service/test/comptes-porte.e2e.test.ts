import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { serialize } from 'node:v8';
import { cleAcheteur } from '@shop-plus/commerce-core';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * ═══ A STRANGER'S FAILURES NEVER CLOSE HER ACCOUNT ═══
 *
 * The buyer's and the reseller's login doors count failures per number (or
 * email) AND per caller address together — counted first, proved after, ten
 * per quarter hour, as before. So one caller guessing her password from one
 * address is still stopped at ten, and her own right password from her own
 * address still opens. The founder's recovery code is checked first and a
 * right code always opens: nothing a stranger types can hold the ruled road
 * back into her account shut. A recovery, and leaving, clear every count her
 * number carries — older ones included — so the number starts clean. The
 * reseller's door counts an IPv6 caller by its /48, the buyer's by its /64
 * (the founder's choice for the reseller's doors, 2026-12-09).
 *
 * The real combined Worker under Miniflare; the caller's address is the
 * `CF-Connecting-IP` the edge sets. Every outcome is asked of the book: a
 * session that reads, or the store's own keys.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const OPS = 'test-checkout-ops-secret-porte';
const X = '203.0.113.21';
const Y = '198.51.100.42';

const monter = (dossier: string): Miniflare =>
  new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO', COMPTES_CLIENTES: 'BuyerAccountsDO' },
    durableObjectsPersist: dossier,
    bindings: { CHECKOUT_OPS_SECRET: OPS },
  });

const persist = mkdtempSync(join(tmpdir(), 'comptes-porte-'));
const mf = monter(persist);
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

const cleC = { Authorization: `Bearer ${OPS}` };
const bearer = (s: string) => ({ Authorization: `Bearer ${s}` });
const poste = async (path: string, body: unknown, headers: Record<string, string> = {}, ip = X, ici: Miniflare = mf) => {
  const res = await ici.dispatchFetch(`https://svc${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* the status says it */
  }
  return { status: res.status, text, json };
};

let n = 0;
const numero = (): string => {
  n += 1;
  const d = String(76_400_000 + n);
  return `${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 6)} ${d.slice(6, 8)}`;
};
const MOT = 'grain-de-nere-77';
const FAUX = 'pas-le-bon-mot';
const NOMS = { firstName: 'Awa', lastName: 'Ouédraogo' };

async function cliente(ici: Miniflare = mf): Promise<{ phone: string; session: string }> {
  const phone = numero();
  const r = await poste('/buyer/signup', { ...NOMS, phone, password: MOT }, {}, X, ici);
  expect(r.status, r.text).toBe(200);
  return { phone, session: String(r.json['session']) };
}
/** Her session works: the book reads her profile with it. */
async function ouvre(session: string, ici: Miniflare = mf): Promise<boolean> {
  return (await poste('/buyer/profile', {}, bearer(session), X, ici)).status === 200;
}
async function dixEchecs(path: string, corps: Record<string, unknown>, ip: string): Promise<void> {
  for (let i = 1; i <= 10; i += 1) {
    const r = await poste(path, corps, {}, ip);
    expect(r.status, `wrong try ${i} of 10 from ${ip}: ${r.text}`).toBe(401);
  }
}

describe('the buyer\'s login: ten failures from one address never refuse her right password from hers', () => {
  it('ten wrong passwords from a stranger\'s address, then her right password from her own: 200, and the session reads her profile', async () => {
    const { phone } = await cliente();
    await dixEchecs('/buyer/login', { phone, password: FAUX }, X);
    const elle = await poste('/buyer/login', { phone, password: MOT }, {}, Y);
    expect(elle.status, elle.text).toBe(200);
    expect(await ouvre(String(elle.json['session']))).toBe(true);
  });

  it('control · from ONE address the eleventh try is refused as before — her right password too: one caller still gets ten guesses', async () => {
    const { phone } = await cliente();
    await dixEchecs('/buyer/login', { phone, password: FAUX }, X);
    const onzieme = await poste('/buyer/login', { phone, password: FAUX }, {}, X);
    expect(onzieme.status).toBe(429);
    expect(onzieme.json).toEqual({ ok: false, reason: 'too_many_attempts' });
    const juste = await poste('/buyer/login', { phone, password: MOT }, {}, X);
    expect(juste.status).toBe(429);
    expect(juste.text).toBe(onzieme.text);
  });

  it('her success clears HER count only: the stranger\'s address stays shut, hers starts again at zero', async () => {
    const { phone } = await cliente();
    await dixEchecs('/buyer/login', { phone, password: FAUX }, X);
    // nine of her own slips, then her right password: open, and her count is spent
    for (let i = 1; i <= 9; i += 1) expect((await poste('/buyer/login', { phone, password: FAUX }, {}, Y)).status).toBe(401);
    expect((await poste('/buyer/login', { phone, password: MOT }, {}, Y)).status).toBe(200);
    await dixEchecs('/buyer/login', { phone, password: FAUX }, Y);
    // …and the stranger's address is still at its ten
    expect((await poste('/buyer/login', { phone, password: MOT }, {}, X)).status).toBe(429);
  });
});

describe('the founder\'s recovery code: checked first, and a right code always opens', () => {
  it('ten wrong codes for her number, then the code the founder gave her: 200, a session that reads, her old sessions ended, the code spent', async () => {
    const { phone, session: ancienne } = await cliente();
    const code = String((await poste('/buyer/accounts/recovery-code', { phone }, cleC)).json['code']);
    for (let i = 0; i < 10; i += 1) {
      const r = await poste('/buyer/recover', { ...NOMS, phone, code: `SPR-AAAA-AAAA-AAAA-AAA${'ABCDEFGHIJ'[i]}`, newPassword: 'karite-du-soir-8' }, {}, X);
      expect(r.status, `wrong code ${i + 1}`).toBe(401);
      expect(r.json).toEqual({ ok: false, reason: 'bad_code' });
    }
    const juste = await poste('/buyer/recover', { ...NOMS, phone, code, newPassword: 'karite-du-soir-8' }, {}, X);
    expect(juste.status, juste.text).toBe(200);
    expect(await ouvre(String(juste.json['session']))).toBe(true);
    expect(await ouvre(ancienne), 'her old session ended').toBe(false);
    const encore = await poste('/buyer/recover', { ...NOMS, phone, code, newPassword: 'autre-mot-long' }, {}, Y);
    expect(encore.json, 'the code is spent').toEqual({ ok: false, reason: 'bad_code' });
  });

  it('control · a wrong code is still the one refusal for any number, known or not', async () => {
    const { phone } = await cliente();
    const faux = await poste('/buyer/recover', { ...NOMS, phone, code: 'SPR-AAAA-AAAA-AAAA-AAAA', newPassword: 'nouveau-mot-long' });
    const inconnu = await poste('/buyer/recover', { ...NOMS, phone: numero(), code: 'SPR-AAAA-AAAA-AAAA-AAAA', newPassword: 'nouveau-mot-long' });
    expect(faux.status).toBe(401);
    expect(faux.text).toBe(inconnu.text);
  });
});

describe('the reseller\'s login: the same rule on her email', () => {
  let k = 0;
  async function revendeuse(): Promise<string> {
    k += 1;
    const email = `porte${k}@example.bf`;
    const r = await poste('/reseller/signup', { name: `Awa Porte ${k}`, email, phone: `+226 71 00 ${String(k).padStart(2, '0')} 00`, password: MOT });
    expect(r.status, r.text).toBe(200);
    return email;
  }

  it('ten wrong passwords from a stranger\'s address, then hers from her own: 200, and the book resolves the session', async () => {
    const email = await revendeuse();
    await dixEchecs('/reseller/login', { email, password: FAUX }, X);
    const elle = await poste('/reseller/login', { email, password: MOT }, {}, Y);
    expect(elle.status, elle.text).toBe(200);
    const s = await poste('/reseller/session', {}, bearer(String(elle.json['session'])), Y);
    expect(s.status, s.text).toBe(200);
    expect(s.json['ok']).toBe(true);
  });

  it('control · from ONE address the eleventh try is refused, her right password too; her success elsewhere does not open it', async () => {
    const email = await revendeuse();
    await dixEchecs('/reseller/login', { email, password: FAUX }, X);
    const onzieme = await poste('/reseller/login', { email, password: FAUX }, {}, X);
    expect(onzieme.status).toBe(429);
    expect(onzieme.json).toEqual({ ok: false, reason: 'too_many_attempts' });
    expect((await poste('/reseller/login', { email, password: MOT }, {}, X)).status).toBe(429);
    expect((await poste('/reseller/login', { email, password: MOT }, {}, Y)).status).toBe(200);
    expect((await poste('/reseller/login', { email, password: MOT }, {}, X)).status, 'her success from Y clears Y only').toBe(429);
  });
});

/* ─────────────── the store's own keys: older counts, leaving, recovering ─────────────── */

const fichiers = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? fichiers(join(d, f)) : [join(d, f)]));
const hex = (s: string): string => createHash('sha256').update(s).digest('hex');
/** The buyer book's store: the one sqlite file holding this number's `tel:` key. */
function sonLivre(dossier: string, hashTel: string): string {
  const trouves = fichiers(dossier).filter((f) => f.endsWith('.sqlite') && !f.includes('metadata')).filter((f) => {
    const db = new DatabaseSync(f, { readOnly: true });
    try {
      if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_cf_KV'").all().length === 0) return false;
      return db.prepare('SELECT key FROM _cf_KV').all().some((r) => Buffer.from((r as { key: Uint8Array }).key).toString('latin1') === `tel:${hashTel}`);
    } finally {
      db.close();
    }
  });
  if (trouves.length !== 1) throw new Error(`expected one buyer book, found ${trouves.length}`);
  return trouves[0]!;
}
const cles = (fichier: string): string[] => {
  const db = new DatabaseSync(fichier, { readOnly: true });
  try {
    return db.prepare('SELECT key FROM _cf_KV').all().map((r) => Buffer.from((r as { key: Uint8Array }).key).toString('latin1'));
  } finally {
    db.close();
  }
};
/** Counts written by a book from before this rule: per number, and the old recovery count. */
function anciensComptes(fichier: string, hashTel: string): void {
  const db = new DatabaseSync(fichier);
  try {
    const plein = serialize({ n: 10, depuis: new Date().toISOString() });
    for (const k of [`echecs:${hashTel}`, `echecs:rec:${hashTel}`]) {
      // the store keeps its keys as text, as the book itself wrote them
      db.prepare('INSERT OR REPLACE INTO _cf_KV (key, value) VALUES (?, ?)').run(k, plein);
    }
  } finally {
    db.close();
  }
}

describe('her number starts clean: older counts and every address\'s count go with a recovery or with her account', () => {
  it('« Supprimer mon compte » leaves no key of her number in the store — older counts included', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'comptes-porte-efface-'));
    let ici = monter(dossier);
    try {
      const { phone, session } = await cliente(ici);
      const hashTel = hex(cleAcheteur(phone)!);
      await poste('/buyer/login', { phone, password: FAUX }, {}, X, ici);
      await poste('/buyer/login', { phone, password: FAUX }, {}, Y, ici);
      await ici.dispose();
      const livre = sonLivre(dossier, hashTel);
      anciensComptes(livre, hashTel);
      // control: the store read sees the older counts and the two addresses' counts
      const avant = cles(livre).filter((c) => c.includes(hashTel));
      expect(avant).toEqual(expect.arrayContaining([`tel:${hashTel}`, `echecs:${hashTel}`, `echecs:rec:${hashTel}`]));
      expect(avant.filter((c) => c.startsWith('echecs:')).length, `older counts and per-address counts: ${avant.join(' ')}`).toBeGreaterThanOrEqual(4);
      ici = monter(dossier);
      expect((await poste('/buyer/delete', { currentPassword: MOT }, bearer(session), X, ici)).status).toBe(200);
      await ici.dispose();
      expect(cles(livre).filter((c) => c.includes(hashTel)), 'nothing of her number is left').toEqual([]);
    } finally {
      await ici.dispose().catch(() => undefined);
      rmSync(dossier, { recursive: true, force: true });
    }
  });

  it('a recovery clears every count of her number: the stranger\'s address opens with the new password, and no older count is left', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'comptes-porte-recupere-'));
    let ici = monter(dossier);
    try {
      const { phone } = await cliente(ici);
      const hashTel = hex(cleAcheteur(phone)!);
      for (let i = 0; i < 10; i += 1) await poste('/buyer/login', { phone, password: FAUX }, {}, X, ici);
      expect((await poste('/buyer/login', { phone, password: MOT }, {}, X, ici)).status).toBe(429);
      await ici.dispose();
      const livre = sonLivre(dossier, hashTel);
      anciensComptes(livre, hashTel);
      ici = monter(dossier);
      const code = String((await poste('/buyer/accounts/recovery-code', { phone }, cleC, X, ici)).json['code']);
      const r = await poste('/buyer/recover', { ...NOMS, phone, code, newPassword: 'karite-du-soir-8' }, {}, Y, ici);
      expect(r.status, r.text).toBe(200);
      // the address that had spent its ten opens with her new password
      expect((await poste('/buyer/login', { phone, password: 'karite-du-soir-8' }, {}, X, ici)).status).toBe(200);
      await ici.dispose();
      expect(cles(livre).filter((c) => c.startsWith('echecs:') && c.includes(hashTel)), 'no count of her number is left').toEqual([]);
    } finally {
      await ici.dispose().catch(() => undefined);
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});

describe('the caller a login is counted under is the edge\'s address, never a header the client sends', () => {
  const sesEchecs = async (path: string, corps: Record<string, unknown>): Promise<void> => {
    for (let i = 1; i <= 10; i += 1) {
      const r = await poste(path, corps, { 'X-Appelant': Y }, X);
      expect(r.status, `wrong try ${i} of 10 from ${X} naming ${Y}: ${r.text}`).toBe(401);
    }
  };

  it('the buyer\'s login: ten failures from X that name Y as the caller, then her right password from Y: 200, and the session reads her profile', async () => {
    const { phone } = await cliente();
    await sesEchecs('/buyer/login', { phone, password: FAUX });
    const elle = await poste('/buyer/login', { phone, password: MOT }, {}, Y);
    expect(elle.status, elle.text).toBe(200);
    expect(await ouvre(String(elle.json['session']))).toBe(true);
    // control: the ten were counted — under X, the address they came from
    expect((await poste('/buyer/login', { phone, password: MOT }, {}, X)).status).toBe(429);
  });

  it('the reseller\'s login: ten failures from X that name Y as the caller, then her right password from Y: 200, and the book resolves the session', async () => {
    const email = `porte-appelant@example.bf`;
    const r = await poste('/reseller/signup', { name: 'Awa Porte Appelant', email, phone: '+226 71 00 99 00', password: MOT });
    expect(r.status, r.text).toBe(200);
    await sesEchecs('/reseller/login', { email, password: FAUX });
    const elle = await poste('/reseller/login', { email, password: MOT }, {}, Y);
    expect(elle.status, elle.text).toBe(200);
    const s = await poste('/reseller/session', {}, bearer(String(elle.json['session'])), Y);
    expect(s.json['ok']).toBe(true);
    // control: the ten were counted — under X, the address they came from
    expect((await poste('/reseller/login', { email, password: MOT }, {}, X)).status).toBe(429);
  });
});

describe('the reseller\'s login counts an IPv6 caller by its /48 — the buyer\'s keeps the /64', () => {
  /** Two /64s of one /48 — one site — and a /48 elsewhere. */
  const SITE_UN = '2001:db8:aa:1::5';
  const SITE_DEUX = '2001:db8:aa:2::5';
  const AILLEURS = '2001:db8:ab:1::5';

  it('the reseller\'s login: ten failures from one /64, then her right password from another /64 of the same site: refused — one caller there; from another /48 it opens', async () => {
    const email = 'porte-site@example.bf';
    const r = await poste('/reseller/signup', { name: 'Awa Porte Site', email, phone: '+226 71 00 98 00', password: MOT });
    expect(r.status, r.text).toBe(200);
    await dixEchecs('/reseller/login', { email, password: FAUX }, SITE_UN);
    const voisine = await poste('/reseller/login', { email, password: MOT }, {}, SITE_DEUX);
    expect(voisine.status, voisine.text).toBe(429);
    expect(voisine.json).toEqual({ ok: false, reason: 'too_many_attempts' });
    const elle = await poste('/reseller/login', { email, password: MOT }, {}, AILLEURS);
    expect(elle.status, elle.text).toBe(200);
  });

  it('control · the buyer\'s login: ten failures from one /64, then her right password from another /64 of the same site: 200 — the /64 is still the caller there', async () => {
    const { phone } = await cliente();
    await dixEchecs('/buyer/login', { phone, password: FAUX }, SITE_UN);
    const elle = await poste('/buyer/login', { phone, password: MOT }, {}, SITE_DEUX);
    expect(elle.status, elle.text).toBe(200);
  });
});
