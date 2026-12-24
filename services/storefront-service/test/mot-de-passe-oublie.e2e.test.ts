import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { compteCrypto, modulesAvecCrypto, pauseCrypto } from './crypto-compteur';
import { modulesAvecHorloge, reglerHorloge } from './horloge';
import { lireLivre } from './livre-disque';
import { MOT_DE_PASSE, OPS_SECRET, boutiqueDe, cleC, seance, type Seance } from './seance';

/**
 * ═══ MOT-DE-PASSE-OUBLIE-1 — A SELLER'S WAY BACK, ON THE REAL BUNDLE ═══
 *
 * The buyer's own way back (the founder's order of 2026-09-24), for the
 * seller: the founder mints a one-time code for HER ACCOUNT (key C) and gives
 * it by calling the number that account carries; she enters it with her
 * e-mail and a new password. Every phone she was signed in on is out, the old
 * password is dead, the code is spent, and a new session opens.
 *
 * What differs from the buyer's, and why: her account was admitted by the
 * founder and he calls the number written on it, so nothing starts « clean »
 * — her shop, her name, her rayons and her state are what they were. A pause
 * stays a pause.
 *
 * The real combined Worker under Miniflare, every Durable Object real; the
 * runtime's clock (`horloge.ts`) and, in one block, its password work
 * (`crypto-compteur.ts`) are the stated stand-ins. The outcome is asked of the
 * book — its own store on disk, the doors her session opens — and, at the end,
 * the seller app's OWN port drives the same road.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const NOUVEAU = 'karite-du-soir-8';
const HEURE_MS = 60 * 60 * 1000;
const FORME = /^SPM-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/;
const REFUS = { ok: false, reason: 'bad_code' };

const persist = mkdtempSync(join(tmpdir(), 'mot-de-passe-oublie-'));
const mf = new Miniflare({
  ...modulesAvecHorloge(SCRIPT),
  durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO' },
  durableObjectsPersist: persist,
  bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

interface Reponse { readonly status: number; readonly text: string; readonly json: Record<string, unknown>; readonly headers: Headers }
async function poste(chemin: string, corps: unknown, entetes: Record<string, string> = {}, ici: Miniflare = mf): Promise<Reponse> {
  const res = await ici.dispatchFetch(`http://c${chemin}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...entetes },
    body: typeof corps === 'string' ? corps : JSON.stringify(corps),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* the status says it */
  }
  return { status: res.status, text, json, headers: res.headers as unknown as Headers };
}
const porteur = (s: string): Record<string, string> => ({ Authorization: `Bearer ${s}` });
const hex = (s: string): string => createHash('sha256').update(s).digest('hex');

interface Compte extends Seance { readonly email: string; readonly nom: string; readonly telephone: string }
/** An admitted seller, and what the founder's roster says of her. */
async function admise(etiquette: string, ici: Miniflare = mf): Promise<Compte> {
  const s = await seance(ici, etiquette);
  const ligne = (await registre(ici)).find((l) => l.accountId === s.accountId)!;
  return { ...s, email: ligne.email, nom: ligne.name, telephone: ligne.phone };
}
interface Ligne { accountId: string; name: string; email: string; phone: string; state: string; categories?: string[]; accessCodePending: boolean }
async function registre(ici: Miniflare = mf): Promise<Ligne[]> {
  const res = await ici.dispatchFetch('http://c/reseller/accounts', { headers: cleC });
  return ((await res.json()) as { accounts: Ligne[] }).accounts;
}
const donner = (accountId: string, entetes: Record<string, string> = cleC, ici: Miniflare = mf) =>
  poste('/reseller/accounts/recovery-code', { accountId }, entetes, ici);
async function code(accountId: string, ici: Miniflare = mf): Promise<string> {
  const r = await donner(accountId, cleC, ici);
  expect(r.status, r.text).toBe(200);
  return String(r.json['code']);
}
const recuperer = (corps: Record<string, unknown>, ici: Miniflare = mf) => poste('/reseller/recover', corps, {}, ici);
const connexion = (email: string, password: string, ici: Miniflare = mf) => poste('/reseller/login', { email, password }, {}, ici);
/** What her session opens: the book's own word, and the guarded read of her shops. */
async function ouvre(session: string, ici: Miniflare = mf): Promise<{ livre: number; boutiques: number }> {
  const livre = (await poste('/reseller/session', {}, porteur(session), ici)).status;
  const res = await ici.dispatchFetch('http://c/storefronts', { headers: porteur(session) });
  await res.arrayBuffer();
  return { livre, boutiques: res.status };
}
const surDisque = (accountId: string): Record<string, unknown> => lireLivre(persist).get(`account:${accountId}`) as Record<string, unknown>;

describe('the founder\'s code', () => {
  it('is given only on his key, for one account, and answers the code and when it stops — nothing about her', async () => {
    const elle = await admise('porte');
    expect((await donner(elle.accountId, {})).status).toBe(401);
    expect((await donner(elle.accountId, porteur('pas-la-cle'))).status).toBe(401);
    expect((await donner(elle.accountId, porteur(elle.session))).status, 'her own session is not his key').toBe(401);
    expect(surDisque(elle.accountId)['recoveryHash'], 'a refused ask writes nothing').toBeUndefined();

    const avant = Date.now();
    const r = await donner(elle.accountId);
    expect(r.status, r.text).toBe(200);
    expect(Object.keys(r.json).sort()).toEqual(['accountId', 'code', 'expiresAt', 'ok']);
    expect(r.json['accountId']).toBe(elle.accountId);
    expect(r.json['code']).toMatch(FORME);
    const vie = Date.parse(String(r.json['expiresAt'])) - avant;
    expect(vie, 'it works for a day').toBeGreaterThanOrEqual(24 * HEURE_MS);
    expect(vie).toBeLessThan(24 * HEURE_MS + 60_000);
    for (const interdit of [elle.nom, elle.email, elle.telephone, 'session', 'Hash']) expect(r.text).not.toContain(interdit);
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    expect(r.headers.get('access-control-allow-origin'), 'the console reads it from its own address').not.toBeNull();

    const inconnu = await donner('rs-xxxx');
    expect(`${inconnu.status} ${inconnu.text}`).toBe('404 {"ok":false,"reason":"not_found"}');
    for (const corps of [{}, { accountId: '' }, { accountId: 7 }, { accountId: elle.accountId, state: 'active' }, 'pas du json']) {
      const m = await poste('/reseller/accounts/recovery-code', corps, cleC);
      expect(`${m.status} ${m.text}`, JSON.stringify(corps)).toBe('400 {"ok":false,"reason":"malformed"}');
    }
    const lu = await mf.dispatchFetch('http://c/reseller/accounts/recovery-code', { headers: cleC });
    expect(lu.status, 'it is never read').toBe(401);
    await lu.arrayBuffer();
    const avantVol = await mf.dispatchFetch('http://c/reseller/accounts/recovery-code', { method: 'OPTIONS' });
    expect(avantVol.status).toBe(204);
    expect(avantVol.headers.get('access-control-allow-methods')).toContain('POST');
  });

  it('is kept as a fingerprint only: neither the store nor the roster ever holds the code', async () => {
    const elle = await admise('empreinte');
    const c = await code(elle.accountId);
    const fiche = surDisque(elle.accountId);
    expect(fiche['recoveryHash']).toBe(hex(c));
    const tout = JSON.stringify([...lireLivre(persist).entries()]);
    expect(tout).not.toContain(c);
    expect(tout).not.toContain(c.slice(4));
    const liste = JSON.stringify(await registre());
    expect(liste).not.toContain(c);
    expect(liste).not.toContain(hex(c));
    expect(liste).not.toContain('recovery');
  });

  it('does not change what the console lists: her state, and the day an account never admitted is erased, stay as they were', async () => {
    const s = await poste('/reseller/signup', { name: 'Awa Attente', email: 'attente.oubli@example.bf', phone: '+226 70 11 22 33', password: MOT_DE_PASSE });
    expect(s.status, s.text).toBe(200);
    const accountId = String(s.json['accountId']);
    const avant = surDisque(accountId);
    await code(accountId);
    const { recoveryHash, recoveryExpiresAt, ...reste } = surDisque(accountId);
    expect(recoveryHash).toBeDefined();
    expect(recoveryExpiresAt).toBeDefined();
    expect(reste).toEqual(avant);
  });
});

describe('her way back in', () => {
  it('a new password: every phone she was on is out, the old password is dead, the code is spent — and nothing else of hers moved', async () => {
    const elle = await admise('retour');
    const rayons = ['Maison', 'Mode & tissus'];
    expect((await poste('/reseller/profile', { categories: rayons }, porteur(elle.session))).status).toBe(200);
    const ailleurs = String((await connexion(elle.email, MOT_DE_PASSE)).json['session']);
    const avant = (await registre()).find((l) => l.accountId === elle.accountId);

    const c = await code(elle.accountId);
    const r = await recuperer({ email: ` ${elle.email.toUpperCase()} `, code: c, newPassword: NOUVEAU });
    expect(r.status, r.text).toBe(200);
    const { session, ...compte } = r.json;
    expect(compte).toEqual({ ok: true, accountId: elle.accountId, name: elle.nom, categories: rayons, state: 'active' });
    expect(session).toMatch(/^SPS-/);
    expect(await ouvre(String(session))).toEqual({ livre: 200, boutiques: 200 });

    for (const ancienne of [elle.session, ailleurs]) expect(await ouvre(ancienne)).toEqual({ livre: 401, boutiques: 401 });
    expect((await connexion(elle.email, MOT_DE_PASSE)).status, 'the old password').toBe(401);
    expect((await connexion(elle.email, NOUVEAU)).status, 'the new one').toBe(200);
    const encore = await recuperer({ email: elle.email, code: c, newPassword: 'autre-mot-long' });
    expect(`${encore.status} ${encore.text}`, 'the code, a second time').toBe(`401 ${JSON.stringify(REFUS)}`);
    expect((await connexion(elle.email, NOUVEAU)).status, 'the second try changed nothing').toBe(200);

    expect((await registre()).find((l) => l.accountId === elle.accountId)).toEqual(avant);
    const fiche = surDisque(elle.accountId);
    expect(fiche['recoveryHash']).toBeUndefined();
    expect(fiche['recoveryExpiresAt']).toBeUndefined();
  });

  it('the code is taken however she heard it: no dashes, spaces, small letters, with or without « SPM » — and one letter less or more is the one refusal', async () => {
    const elle = await admise('entendu');
    const formes: ((c: string) => string)[] = [
      (c) => c.slice(4).replace(/-/g, ''),
      (c) => `spm ${c.slice(4).replace(/-/g, ' ').toLowerCase()}`,
      (c) => c.slice(4),
      (c) => ` ${c.toLowerCase()} `,
    ];
    for (const [i, forme] of formes.entries()) {
      const c = await code(elle.accountId);
      const r = await recuperer({ email: elle.email, code: forme(c), newPassword: `${NOUVEAU}${i}` });
      expect(r.status, `form ${i}: ${forme(c)} — ${r.text}`).toBe(200);
    }
    const c = await code(elle.accountId);
    for (const faux of [c.slice(0, -1), `${c}A`, '', `SPR${c.slice(3)}`]) {
      expect((await recuperer({ email: elle.email, code: faux, newPassword: NOUVEAU })).json, faux).toEqual(REFUS);
    }
    expect((await recuperer({ email: elle.email, code: c, newPassword: NOUVEAU })).status, 'and the right one still opens').toBe(200);
  });

  it('every wrong way in is one refusal, letter for letter: a wrong code, another seller\'s code, no such e-mail, no e-mail, a replaced code', async () => {
    const elle = await admise('refus');
    const voisine = await admise('voisine');
    const replacee = await code(elle.accountId);
    const vive = await code(elle.accountId);
    const deLaVoisine = await code(voisine.accountId);
    expect(vive).not.toBe(replacee);
    const essais: [string, Record<string, unknown>][] = [
      ['a wrong code', { email: elle.email, code: 'SPM-AAAA-AAAA-AAAA-AAAA' }],
      ['another seller\'s code', { email: elle.email, code: deLaVoisine }],
      ['the code he replaced', { email: elle.email, code: replacee }],
      ['no such e-mail', { email: 'personne@example.bf', code: vive }],
      ['no e-mail', { code: vive }],
      ['no code', { email: elle.email }],
    ];
    for (const [nom, corps] of essais) {
      const r = await recuperer({ ...corps, newPassword: NOUVEAU });
      expect(`${r.status} ${r.text}`, nom).toBe(`401 ${JSON.stringify(REFUS)}`);
    }
    expect((await connexion(elle.email, MOT_DE_PASSE)).status, 'her password has not moved').toBe(200);
    expect(await ouvre(elle.session), 'nor has her phone').toEqual({ livre: 200, boutiques: 200 });
    // Ten wrong tries never hold the right code back.
    for (let i = 0; i < 10; i += 1) expect((await recuperer({ email: elle.email, code: `SPM-AAAA-AAAA-AAAA-AAA${'ABCDEFGHIJ'[i]}`, newPassword: NOUVEAU })).status).toBe(401);
    expect((await recuperer({ email: elle.email, code: vive, newPassword: NOUVEAU })).status).toBe(200);
    // …and the neighbour's code opened the neighbour's account only.
    expect((await recuperer({ email: voisine.email, code: deLaVoisine, newPassword: NOUVEAU })).json['accountId']).toBe(voisine.accountId);
  });

  it('refuses by name what she can put right, and spends nothing: a short or endless password, a field that is not the door\'s, a body that is none', async () => {
    const elle = await admise('champs');
    const c = await code(elle.accountId);
    for (const newPassword of ['sept-77', 'x'.repeat(192), undefined, 12345678]) {
      expect((await recuperer({ email: elle.email, code: c, newPassword })).json, String(newPassword)).toEqual({ ok: false, reason: 'bad_field', field: 'newPassword' });
    }
    const passager = await recuperer({ email: elle.email, code: c, newPassword: NOUVEAU, state: 'active' });
    expect(`${passager.status} ${passager.text}`).toBe('400 {"ok":false,"reason":"unknown_field","field":"state"}');
    for (const corps of ['pas du json', '[]', '7', 'null']) {
      const m = await poste('/reseller/recover', corps);
      expect(`${m.status} ${m.text}`, corps).toBe('400 {"ok":false,"reason":"malformed"}');
    }
    expect((await mf.dispatchFetch('http://c/reseller/recover')).status, 'never read').toBe(401);
    expect((await mf.dispatchFetch('http://c/reseller/recover', { method: 'OPTIONS' })).status).toBe(204);
    expect((await recuperer({ email: elle.email, code: c, newPassword: NOUVEAU })).status, 'the code is still good').toBe(200);
  });

  it('a pause stays a pause, and an account not yet admitted still waits for its admission code', async () => {
    const coupee = await admise('pause');
    expect((await poste('/reseller/accounts/pause', { accountId: coupee.accountId }, cleC)).status).toBe(200);
    const r = await recuperer({ email: coupee.email, code: await code(coupee.accountId), newPassword: NOUVEAU });
    expect(r.json).toMatchObject({ ok: true, accountId: coupee.accountId, state: 'paused' });
    const enPause = await poste('/reseller/profile', {}, porteur(String(r.json['session'])));
    expect(`${enPause.status} ${enPause.text}`).toBe('403 {"ok":false,"reason":"access_paused"}');
    expect((await registre()).find((l) => l.accountId === coupee.accountId)?.state).toBe('paused');

    const s = await poste('/reseller/signup', { name: 'Awa Attente', email: 'attente.retour@example.bf', phone: '+226 70 11 22 33', password: MOT_DE_PASSE });
    const accountId = String(s.json['accountId']);
    const admission = String((await poste('/reseller/accounts/access-code', { accountId }, cleC)).json['code']);
    const retour = await recuperer({ email: 'attente.retour@example.bf', code: await code(accountId), newPassword: NOUVEAU });
    expect(retour.json).toMatchObject({ ok: true, state: 'pending_access' });
    const session = String(retour.json['session']);
    expect((await poste('/reseller/profile', {}, porteur(session))).json).toEqual({ ok: false, reason: 'access_required' });
    // A password code never admits her; the admission code he had given still does.
    expect((await poste('/reseller/admission', { code: await code(accountId) }, porteur(session))).json).toEqual({ ok: false, reason: 'code_refused' });
    expect((await poste('/reseller/admission', { code: admission }, porteur(session))).json).toEqual({ ok: true, state: 'active' });
  });

  it('too many wrong passwords before she asked for help do not follow her: the counts of her e-mail and of her account are cleared', async () => {
    const elle = await admise('compteurs');
    for (let i = 0; i < 10; i += 1) expect((await connexion(elle.email, 'pas-le-bon-mot')).status).toBe(401);
    expect((await connexion(elle.email, MOT_DE_PASSE)).json).toEqual({ ok: false, reason: 'too_many_attempts' });
    for (let i = 0; i < 10; i += 1) {
      expect((await poste('/reseller/profile', { currentPassword: 'pas-le-bon-mot', newPassword: NOUVEAU }, porteur(elle.session))).status).toBe(401);
    }
    const r = await recuperer({ email: elle.email, code: await code(elle.accountId), newPassword: NOUVEAU });
    expect(r.status, r.text).toBe(200);
    expect([...lireLivre(persist).keys()].filter((k) => k.startsWith(`echecs:${hex(elle.email)}`) || k === `echecs:mdp:${elle.accountId}`)).toEqual([]);
    expect((await connexion(elle.email, NOUVEAU)).status).toBe(200);
    expect((await poste('/reseller/profile', { currentPassword: NOUVEAU, newPassword: 'encore-un-autre-9' }, porteur(String(r.json['session'])))).status).toBe(200);
  });

  it('she remembered after all: changing her password herself ends the code he gave her', async () => {
    const elle = await admise('souvenir');
    const c = await code(elle.accountId);
    expect((await poste('/reseller/profile', { name: 'Awa Souvenir' }, porteur(elle.session))).status).toBe(200);
    expect(surDisque(elle.accountId)['recoveryHash'], 'a new name leaves it').toBe(hex(c));
    expect((await poste('/reseller/profile', { currentPassword: MOT_DE_PASSE, newPassword: 'je-m-en-souviens-1' }, porteur(elle.session))).status).toBe(200);
    expect((await recuperer({ email: elle.email, code: c, newPassword: NOUVEAU })).json).toEqual(REFUS);
    expect((await connexion(elle.email, 'je-m-en-souviens-1')).status).toBe(200);
  });

  it('it stops after a day: good one minute before, refused one minute after', async () => {
    const a = await admise('jour-avant');
    const b = await admise('jour-apres');
    try {
      const T0 = Date.parse('2027-06-01T08:00:00.000Z');
      await reglerHorloge(mf, new Date(T0).toISOString());
      const [codeA, codeB] = [await code(a.accountId), await code(b.accountId)];
      await reglerHorloge(mf, new Date(T0 + 24 * HEURE_MS - 60_000).toISOString());
      expect((await recuperer({ email: a.email, code: codeA, newPassword: NOUVEAU })).status).toBe(200);
      await reglerHorloge(mf, new Date(T0 + 24 * HEURE_MS + 60_000).toISOString());
      expect((await recuperer({ email: b.email, code: codeB, newPassword: NOUVEAU })).json).toEqual(REFUS);
      expect((await recuperer({ email: b.email, code: await code(b.accountId), newPassword: NOUVEAU })).status, 'a fresh one opens').toBe(200);
    } finally {
      await reglerHorloge(mf, new Date().toISOString());
    }
  });
});

describe('the book holds while the runtime pauses inside its password work', () => {
  const PAUSE_MS = 300;
  const dossier = mkdtempSync(join(tmpdir(), 'mot-de-passe-oublie-lent-'));
  let lent: Miniflare;
  beforeAll(() => {
    lent = new Miniflare({
      ...modulesAvecCrypto(SCRIPT),
      durableObjects: { COMPTES: 'ResellerAccountsDO' },
      durableObjectsPersist: dossier,
      bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
    });
  });
  afterAll(async () => {
    await lent?.dispose();
    rmSync(dossier, { recursive: true, force: true });
  });
  const apres = <T>(ms: number, acte: () => Promise<T>): Promise<T> => new Promise((ok, ko) => setTimeout(() => acte().then(ok, ko), ms));

  it('ONE CODE, ONE WAY IN: the same code twice at once ⇒ one new password, the other refused', async () => {
    const elle = await admise('jumelles', lent);
    const c = await code(elle.accountId, lent);
    await pauseCrypto(lent, PAUSE_MS);
    let deux: Reponse[];
    try {
      deux = await Promise.all([
        recuperer({ email: elle.email, code: c, newPassword: 'premiere-main-1' }, lent),
        apres(20, () => recuperer({ email: elle.email, code: c, newPassword: 'deuxieme-main-2' }, lent)),
      ]);
    } finally {
      await pauseCrypto(lent, 0);
    }
    expect(deux.map((r) => r.status).sort()).toEqual([200, 401]);
    const ouverts = [await connexion(elle.email, 'premiere-main-1', lent), await connexion(elle.email, 'deuxieme-main-2', lent)].map((r) => r.status);
    expect(ouverts, 'the password that holds is the one that was answered yes').toEqual(deux.map((r) => r.status));
    const perdante = deux.find((r) => r.status === 401)!;
    expect(perdante.json).toEqual(REFUS);
  });

  it('A PAUSE NEVER COMES UNDONE: the founder pauses her while her new password is inside its work ⇒ she is paused', async () => {
    const elle = await admise('croisee', lent);
    const c = await code(elle.accountId, lent);
    await pauseCrypto(lent, PAUSE_MS);
    let r: Reponse;
    try {
      [r] = await Promise.all([
        recuperer({ email: elle.email, code: c, newPassword: NOUVEAU }, lent),
        apres(PAUSE_MS / 2, () => poste('/reseller/accounts/pause', { accountId: elle.accountId }, cleC, lent)),
      ]);
    } finally {
      await pauseCrypto(lent, 0);
    }
    expect(r.json).toMatchObject({ ok: true, state: 'paused' });
    expect((await registre(lent)).find((l) => l.accountId === elle.accountId)?.state).toBe('paused');
  });

  it('HER NEW PASSWORD IS THE ONLY WAY IN: the old one, still being checked on another phone when hers is saved, leaves no phone in but hers', async () => {
    const elle = await admise('ancien-mot', lent);
    const c = await code(elle.accountId, lent);
    // Both take four pauses. The sign-in starts one pause after her recovery, so
    // it reads her account before the new password is saved and ends after it.
    await pauseCrypto(lent, PAUSE_MS);
    let retour: Reponse;
    let autre: Reponse;
    try {
      [retour, autre] = await Promise.all([
        recuperer({ email: elle.email, code: c, newPassword: NOUVEAU }, lent),
        apres(PAUSE_MS, () => connexion(elle.email, MOT_DE_PASSE, lent)),
      ]);
    } finally {
      await pauseCrypto(lent, 0);
    }
    expect(retour.status, retour.text).toBe(200);
    const index = `sessions-of:${elle.accountId}:`;
    const ouvertes = [...lireLivre(dossier).keys()].filter((k) => k.startsWith(index)).map((k) => k.slice(index.length));
    expect(ouvertes, `in the book (the other phone was told ${autre.status})`).toEqual([hex(String(retour.json['session']))]);
  });

  it('a refusal does the same password work whether or not the e-mail has an account', async () => {
    const elle = await admise('meme-travail', lent);
    await code(elle.accountId, lent);
    const travail = async (email: string): Promise<number> => {
      const avant = (await compteCrypto(lent)).deriveBits;
      expect((await recuperer({ email, code: 'SPM-AAAA-AAAA-AAAA-AAAA', newPassword: NOUVEAU }, lent)).json).toEqual(REFUS);
      return (await compteCrypto(lent)).deriveBits - avant;
    };
    expect([await travail(elle.email), await travail('personne@example.bf')]).toEqual([1, 1]);
  });
});

describe('the seller app\'s own port, on the same Worker', () => {
  const reel = globalThis.fetch;
  const base = process.env['EXPO_PUBLIC_STOREFRONT_BASE'];
  const app = async () => {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const { signal: _signal, ...reste } = init ?? {};
      return (await mf.dispatchFetch(url, reste as never)) as unknown as Response;
    }) as typeof fetch;
    process.env['EXPO_PUBLIC_STOREFRONT_BASE'] = 'https://c';
    const { resolveCompteService } = await import('../../../apps/reseller-app/src/access/compte-service.js');
    return resolveCompteService()!;
  };
  afterEach(() => {
    globalThis.fetch = reel;
    if (base === undefined) delete process.env['EXPO_PUBLIC_STOREFRONT_BASE'];
    else process.env['EXPO_PUBLIC_STOREFRONT_BASE'] = base;
  });

  it('she cannot sign in; the code he gives her opens; her shop is still hers; the phone she lost is out', async () => {
    const elle = await admise('couture');
    const B = boutiqueDe(elle, 'COUTURE');
    const creee = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: elle.bearer,
      body: JSON.stringify({
        commandId: 'cmd-oubli-1', id: B.id, resellerId: elle.accountId, shortCode: B.shortCode, name: 'Chez Awa', zone: 'Ouagadougou',
        category: 'Général', correlationId: 'corr-oubli-1', at: '2026-12-24T08:00:00.000Z',
      }),
    });
    expect(creee.status, await creee.text()).toBe(200);

    const port = await app();
    expect(await port.connecter(elle.email, 'je-ne-sais-plus')).toEqual({ ok: false, reason: 'refuse' });
    const c = await code(elle.accountId);
    expect(await port.recuperer(elle.email, 'SPM-AAAA-AAAA-AAAA-AAAA', NOUVEAU)).toEqual({ ok: false, reason: 'refuse' });
    expect(await port.recuperer(elle.email, c, 'court')).toEqual({ ok: false, reason: 'champ_invalide', field: 'newPassword' });

    const r = await port.recuperer(elle.email, c.toLowerCase().replace(/-/g, ' '), NOUVEAU);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.compte).toEqual({ accountId: elle.accountId, name: elle.nom, state: 'active' });
    expect(await port.session(r.session)).toEqual({ ok: true, compte: r.compte });
    expect(await port.session(elle.session), 'the phone she lost').toEqual({ ok: false, reason: 'invalide' });

    const siennes = await mf.dispatchFetch('http://c/storefronts', { headers: porteur(r.session) });
    expect(JSON.stringify(await siennes.json()), 'her shop, read with the new session').toContain(B.id);
    expect((await port.connecter(elle.email, NOUVEAU)).ok).toBe(true);
  });
});
