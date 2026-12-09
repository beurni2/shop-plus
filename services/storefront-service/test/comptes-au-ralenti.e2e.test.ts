import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compteCrypto, modulesAvecCrypto, pauseCrypto } from './crypto-compteur';
import { ecrireLivre, lireLivre } from './livre-disque';
import { cleC, MOT_DE_PASSE } from './seance';

/**
 * ═══ THE RESELLER ACCOUNTS BOOK, WATCHED AT ITS PASSWORD WORK ═══
 *
 * On the REAL shipped bundle under Miniflare, every Durable Object real; the
 * runtime's WebCrypto watched by the stated stand-in in `crypto-compteur.ts`
 * (it counts, and on demand pauses on a real timer; it never changes a
 * result). What is asked is the book: its roster, its audit rows, its own
 * answers to the next request — never only the answer of the act.
 *
 *   · A login does the same password work whether or not the e-mail has an
 *     account: one derivation each, the same refusal.
 *   · One e-mail, one account — even when the runtime pauses inside the
 *     password work of two sign-ups for the same e-mail at once.
 *   · An admission code admits once — even when the runtime pauses inside
 *     the work of two admissions with the same code at once: one is the
 *     admission, the other is told she is already in, and the book writes
 *     one admission row.
 *   · A code never undoes an admission: the founder's new code, given while
 *     her admission is inside its work, is refused as « not pending ».
 *   · A hundred sign-ups a UTC day: a full day refuses before any password
 *     work, and the day's last seat goes to ONE of two sign-ups paused inside
 *     their password work at once (its count planted on disk, as a day that
 *     already took ninety-nine).
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'comptes-au-ralenti-'));
/** The pause the stand-in takes when asked: long enough for two requests to cross. */
const PAUSE_MS = 300;
/** The second request of a pair leaves this long after the first, so their rows never share a millisecond. */
const DECALAGE_MS = 20;

let mf: Miniflare;

beforeAll(() => {
  mf = new Miniflare({
    ...modulesAvecCrypto(SCRIPT),
    durableObjects: { COMPTES: 'ResellerAccountsDO' },
    durableObjectsPersist: persist,
    bindings: { CHECKOUT_OPS_SECRET: cleC.Authorization.slice('Bearer '.length) },
  });
});
afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const JSON_TYPE = { 'Content-Type': 'application/json' } as const;
const poste = async (chemin: string, corps: unknown, entetes: Record<string, string> = JSON_TYPE): Promise<{ status: number; text: string; json: Record<string, unknown> }> => {
  const res = await mf.dispatchFetch(`http://c${chemin}`, { method: 'POST', headers: entetes, body: JSON.stringify(corps) });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
};
const inscription = (email: string, nom: string) =>
  poste('/reseller/signup', { name: nom, email, phone: '+226 70 11 22 33', password: MOT_DE_PASSE });
const connexion = (email: string, password: string) => poste('/reseller/login', { email, password });
const admission = (session: string, code: string) =>
  poste('/reseller/admission', { code }, { ...JSON_TYPE, Authorization: `Bearer ${session}` });
const apres = <T>(ms: number, acte: () => Promise<T>): Promise<T> => new Promise((ok, ko) => setTimeout(() => acte().then(ok, ko), ms));

interface Ligne { accountId: string; email: string; state: string; accessCodePending: boolean }
async function registre(): Promise<Ligne[]> {
  const res = await mf.dispatchFetch('http://c/reseller/accounts', { headers: cleC });
  return (safeJson(await res.text())['accounts'] as Ligne[] | undefined) ?? [];
}
async function journalDe(accountId: string): Promise<{ state: string; by: string }[]> {
  const ns = await mf.getDurableObjectNamespace('COMPTES');
  const res = await ns.get(ns.idFromName('reseller-accounts')).fetch(`https://do/audit/${encodeURIComponent(accountId)}`);
  return (safeJson(await res.text())['changes'] as { state: string; by: string }[] | undefined) ?? [];
}

describe('a login does the same password work for every e-mail', () => {
  it('one derivation for a known e-mail with a wrong password, one for an e-mail with no account, and the same refusal', async () => {
    const email = 'meme-travail-1@example.bf';
    const s = await inscription(email, 'Mariam Ouédraogo');
    expect(s.status, s.text).toBe(200);

    const c0 = await compteCrypto(mf);
    const connu = await connexion(email, 'pas-le-bon-mot');
    const c1 = await compteCrypto(mf);
    const inconnu = await connexion('personne-ici@example.bf', 'pas-le-bon-mot');
    const c2 = await compteCrypto(mf);

    expect(`${connu.status} ${connu.text}`).toBe('401 {"ok":false,"reason":"bad_credentials"}');
    expect(`${inconnu.status} ${inconnu.text}`).toBe('401 {"ok":false,"reason":"bad_credentials"}');
    expect(c1.deriveBits - c0.deriveBits, 'a known e-mail, a wrong password').toBe(1);
    expect(c2.deriveBits - c1.deriveBits, 'an e-mail with no account').toBe(1);
  });
});

describe('the book holds while the runtime pauses inside its password work', () => {
  it('ONE E-MAIL, ONE ACCOUNT: two sign-ups for the same e-mail at once ⇒ one account, the other told the e-mail is taken', async () => {
    const email = 'une-seule-fois@example.bf';
    await pauseCrypto(mf, PAUSE_MS);
    let reponses: Awaited<ReturnType<typeof inscription>>[];
    try {
      reponses = await Promise.all([
        inscription(email, 'Fatimata Sawadogo'),
        apres(DECALAGE_MS, () => inscription(email, 'Fatimata Sawadogo')),
      ]);
    } finally {
      await pauseCrypto(mf, 0);
    }

    const lignes = (await registre()).filter((l) => l.email === email);
    expect(lignes.map((l) => l.accountId), 'the roster holds one account for the e-mail').toHaveLength(1);
    expect(reponses.map((r) => r.status).sort()).toEqual([200, 409]);
    const gagnante = reponses.find((r) => r.status === 200)!;
    const perdante = reponses.find((r) => r.status === 409)!;
    expect(gagnante.json['accountId']).toBe(lignes[0]!.accountId);
    expect(perdante.text).toBe('{"ok":false,"reason":"email_taken"}');
    expect((await journalDe(lignes[0]!.accountId)).filter((r) => r.by === 'signup')).toHaveLength(1);
  });

  it('ONE CODE, ONE ADMISSION: the same code from two of her sessions at once ⇒ one admission and one « already in », one admission row in the book', async () => {
    const email = 'un-code-une-fois@example.bf';
    const s = await inscription(email, 'Rasmata Kaboré');
    expect(s.status, s.text).toBe(200);
    const accountId = s.json['accountId'] as string;
    const session1 = s.json['session'] as string;
    const l = await connexion(email, MOT_DE_PASSE);
    expect(l.status, l.text).toBe(200);
    const session2 = l.json['session'] as string;
    const m = await poste('/reseller/accounts/access-code', { accountId }, { ...cleC });
    expect(m.status, m.text).toBe(200);
    const code = m.json['code'] as string;

    await pauseCrypto(mf, PAUSE_MS);
    let reponses: Awaited<ReturnType<typeof admission>>[];
    try {
      reponses = await Promise.all([admission(session1, code), apres(DECALAGE_MS, () => admission(session2, code))]);
    } finally {
      await pauseCrypto(mf, 0);
    }

    const admissions = (await journalDe(accountId)).filter((r) => r.by === 'admission');
    expect(admissions, 'the book wrote one admission row').toHaveLength(1);
    expect(reponses.map((r) => `${r.status} ${r.text}`).sort()).toEqual([
      '200 {"ok":true,"state":"active","deja":true}',
      '200 {"ok":true,"state":"active"}',
    ]);
    const ligne = (await registre()).find((x) => x.accountId === accountId);
    expect(ligne?.state).toBe('active');
    expect(ligne?.accessCodePending).toBe(false);
  });

  it('A CODE NEVER UNDOES AN ADMISSION: the founder gives a new code while her admission is inside its work ⇒ she stays admitted, his code is refused as « not pending »', async () => {
    const s = await inscription('code-croise@example.bf', 'Awa Croisée');
    expect(s.status, s.text).toBe(200);
    const accountId = s.json['accountId'] as string;
    const m = await poste('/reseller/accounts/access-code', { accountId }, { ...cleC });
    expect(m.status, m.text).toBe(200);

    // Her admission takes two digests (her session, her code) and writes after
    // them; his second code leaves while she is between the two, so its own
    // digest ends after her write.
    await pauseCrypto(mf, PAUSE_MS);
    let admise: Awaited<ReturnType<typeof admission>>;
    let deuxieme: Awaited<ReturnType<typeof poste>>;
    try {
      [admise, deuxieme] = await Promise.all([
        admission(s.json['session'] as string, m.json['code'] as string),
        apres(PAUSE_MS + 100, () => poste('/reseller/accounts/access-code', { accountId }, { ...cleC })),
      ]);
    } finally {
      await pauseCrypto(mf, 0);
    }
    expect(admise.status, admise.text).toBe(200);
    expect(deuxieme.status, deuxieme.text).toBe(409);
    expect(deuxieme.json).toEqual({ ok: false, reason: 'not_pending' });
    const ligne = (await registre()).find((x) => x.accountId === accountId);
    expect(ligne?.state, 'still admitted — the code did not write her back to « pending »').toBe('active');
    expect(ligne?.accessCodePending).toBe(false);
  });
});

/* ───── the day's ceiling, watched at the password work (a second book, its count planted on disk) ───── */

describe('a hundred sign-ups a UTC day: the count is read before the password work, and again before the write', () => {
  const dossier = mkdtempSync(join(tmpdir(), 'comptes-au-ralenti-jour-'));
  const monterJour = (): Miniflare =>
    new Miniflare({
      ...modulesAvecCrypto(SCRIPT),
      durableObjects: { COMPTES: 'ResellerAccountsDO' },
      durableObjectsPersist: dossier,
      bindings: { CHECKOUT_OPS_SECRET: cleC.Authorization.slice('Bearer '.length) },
    });
  let livre: Miniflare;
  afterAll(async () => {
    await livre?.dispose();
    rmSync(dossier, { recursive: true, force: true });
  });
  const inscrireIci = async (email: string): Promise<number> =>
    (await livre.dispatchFetch('http://c/reseller/signup', {
      method: 'POST',
      headers: JSON_TYPE,
      body: JSON.stringify({ name: 'Awa Jour', email, phone: '+226 70 11 22 33', password: MOT_DE_PASSE }),
    })).status;

  it('the day\'s last seat, two sign-ups paused inside their password work at once: one is in, one is refused, and the day counts a hundred', async () => {
    // Never straddle a UTC midnight: the walk is a few seconds.
    const resteDuJour = 86_400_000 - (Date.now() % 86_400_000);
    if (resteDuJour < 30_000) await new Promise((ok) => setTimeout(ok, resteDuJour + 1_000));
    const jour = new Date().toISOString().slice(0, 10);
    livre = monterJour();
    expect(await inscrireIci('premiere.jour@example.bf')).toBe(200);
    await livre.dispose();
    ecrireLivre(dossier, { [`inscriptions:${jour}`]: 99 });
    livre = monterJour();

    await pauseCrypto(livre, PAUSE_MS);
    const [a, b] = await Promise.all([inscrireIci('jumelle.a@example.bf'), apres(DECALAGE_MS, () => inscrireIci('jumelle.b@example.bf'))]);
    await pauseCrypto(livre, 0);
    expect([a, b].sort()).toEqual([200, 429]);
    const cles = lireLivre(dossier);
    expect(cles.get(`inscriptions:${jour}`)).toBe(100);
    expect([...cles.keys()].filter((k) => k.startsWith('account:')).length, 'the first account and ONE of the two').toBe(2);
  }, 30_000);

  it('on a full day a sign-up is refused before any password work: no derivation is spent on it', async () => {
    const avant = (await compteCrypto(livre)).deriveBits;
    expect(await inscrireIci('trop.tard@example.bf')).toBe(429);
    expect((await compteCrypto(livre)).deriveBits).toBe(avant);
  });
});
