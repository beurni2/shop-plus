import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { unstable_readConfig } from 'wrangler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, cleC, seance, boutiqueDe, type Boutique, type Seance } from './seance';

/**
 * ═══ RESTAURATION-1 — every book of commerce can be brought back to an
 *     earlier moment, behind the founder's one-run key ═══
 *
 * Execution Contract §7.4 (l.144): « point-in-time recovery · … · restore
 * drills · Durable Object recovery · … A backup never restored in a drill does
 * not count. » §8 item 6 (l.155): « Restore has been tested in a drill. »
 *
 * The real combined Worker under Miniflare, every Durable Object bound as
 * SQLite exactly as wrangler.toml declares it (`new_sqlite_classes`). Nothing
 * is stubbed: the door, the 13 objects and the storage API are the runtime's
 * own. MEASURED ON THIS MINIFLARE (4.20260708.1): `getCurrentBookmark()`
 * answers the zero bookmark; `getBookmarkForTime` and
 * `onNextSessionRestoreBookmark` throw « This Durable Object's storage
 * back-end does not implement point-in-time recovery. »; `abort()` makes the
 * caller's stub call reject and leaves the stored data in place, and the
 * runtime writes no log line for it. The zero bookmark is an object's FIRST
 * read: Miniflare's bookmark then counts that object's reads (a restart does
 * not move it), so only first reads are pinned to zero. So locally a restore can only ever be
 * REFUSED (501) — a green here never claims a restore succeeded.
 *
 * « The object not reached » is read from the ledger twice over: a seeded
 * shop is read back through its own route, byte for byte, after every refused
 * call; and her shop's object is asked its bookmark from inside before and
 * after, which on this Miniflare counts that object's reads exactly, one per
 * `regarder`. So the bookmark after is pinned to exactly one read more than
 * the one before: any refused call that reached a read on her object, by any
 * road, shows as a second one.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const T0 = '2026-11-28T08:00:00.000Z';
/** The one key of one run. Dashed, so no key-shaped literal is ever committed. */
const CLE = 'test-restauration-cle-r001-une-seule';
/** Bound as RESTAURATION_CLE_NEXT: the door has no twin, so this opens nothing. */
const CLE_JUMELLE = 'test-restauration-cle-r001-jumelle-refusee';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-r001';
const ZERO = '00000000-00000000-00000000-00000000000000000000000000000000';
const MARQUE = '0000007b-0000b26e-00001538-0c3e87bb37b3db5cc52eedb93cd3b96b';
/** A name that must never reach a log line. */
const NOM_SENTINELLE = 'qxnom-sentinelle-restauration-r001';
/** The service's own fingerprint key (RESTAURATION_EMPREINTE), set once and kept. Dashed, like the run key. */
const CLE_EMPREINTE = 'test-restauration-empreinte-r001-gardee';
/** RESTAURATION-TRACE-2 — what a 2xx answer and the log line name the object by: since EMPREINTE-CLE-1, an
 *  HMAC-SHA-256 of « classe:nom » under the service's fingerprint key (PIN EVOLVED: it was a plain sha-256,
 *  which anyone could undo by trying every shop number). restauration-empreinte.e2e.test.ts holds the no-key case. */
const empreinte = (classe: string, nom: string): string => createHmac('sha256', CLE_EMPREINTE).update(`${classe}:${nom}`, 'utf8').digest('hex');

/* ─────────────────── what wrangler.toml declares, read from the file ─────────────────── */

const cfg = unstable_readConfig({ config: 'wrangler.toml' });
const SQLITE = new Set((cfg.migrations ?? []).flatMap((m) => m.new_sqlite_classes ?? []));
const LIAISONS = cfg.durable_objects.bindings.filter((b) => SQLITE.has(b.class_name));
const DURABLES = Object.fromEntries(LIAISONS.map((b) => [b.name, { className: b.class_name, useSQLite: true }]));

/** The four books the door never reaches, each with its reason (the founder's ruling, batch 9). */
const HORS_PORTE: Record<string, string> = {
  LADDER: "named by the buyer's phone: a phone is never typed into a run",
  WISHLIST: "named by the list's bearer secret, and the list holds a phone and an address",
  COMPTES: 'a rewind would bring back erased accounts and ended sessions',
  COMPTES_CLIENTES: 'a rewind would bring back erased accounts and ended sessions',
};
/** The nine books of commerce the door reaches. */
const NEUF = ['STOREFRONT', 'LISTING', 'CHECKOUT', 'ORDER', 'DISPATCH', 'RESELLER', 'ATTRIBUTION_LOCK', 'DLQ', 'PAYMENT_GROUP'];
/** Every binding of this Worker that is not a Durable Object. */
const AUTRES_LIAISONS = [
  ...(cfg.services ?? []).map((s) => s.binding),
  ...(cfg.r2_buckets ?? []).map((r) => r.binding),
  ...(cfg.ratelimits ?? []).map((r) => r.name),
  ...Object.keys(cfg.vars ?? {}),
];

/* ─────────────────────────────── the harness ─────────────────────────────── */

const ouverts: { mf: Miniflare; persist: string }[] = [];
const recus: string[] = [];

function ouvrir(bindings: Record<string, string>, sans: string[] = [], capter = false): Miniflare {
  const persist = mkdtempSync(join(tmpdir(), 'restauration-'));
  const durableObjects = Object.fromEntries(Object.entries(DURABLES).filter(([n]) => !sans.includes(n)));
  const mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects,
    durableObjectsPersist: persist,
    bindings,
    ...(capter
      ? {
          structuredWorkerdLogs: true,
          handleStructuredLogs: ({ message }: { message: string }) => {
            recus.push(message);
          },
        }
      : {}),
  });
  ouverts.push({ mf, persist });
  return mf;
}
afterAll(async () => {
  for (const o of ouverts.splice(0)) {
    await o.mf.dispose();
    rmSync(o.persist, { recursive: true, force: true });
  }
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}
interface Reponse { status: number; text: string; json: Record<string, unknown> }

async function appel(mf: Miniflare, methode: string, chemin: string, entetes: Record<string, string> = {}, corps?: string): Promise<Reponse> {
  const res = await mf.dispatchFetch(`http://c${chemin}`, { method: methode, headers: entetes, ...(corps !== undefined ? { body: corps } : {}) });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

/** The door, as the founder's run calls it. */
function porte(mf: Miniflare, corps: unknown, cle: string | null = CLE, cid?: string): Promise<Reponse> {
  const entetes: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cle !== null) entetes['Authorization'] = `Bearer ${cle}`;
  if (cid !== undefined) entetes['x-correlation-id'] = cid;
  return appel(mf, 'POST', '/ops/restauration', entetes, typeof corps === 'string' ? corps : JSON.stringify(corps));
}

/** The object side, called from inside the runtime (the positive control). */
async function interieur(mf: Miniflare, liaison: string, nom: string, action: string, corps: unknown = {}, methode = 'POST'): Promise<Reponse> {
  const ns = await mf.getDurableObjectNamespace(liaison);
  const res = await ns.get(ns.idFromName(nom)).fetch(`https://do/__restauration/${action}`, {
    method: methode,
    ...(methode === 'POST' ? { body: JSON.stringify(corps) } : {}),
  });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

const REFUS = '401 {"error":"unauthorized"}';
const INTROUVABLE = '404 {"ok":false,"raison":"introuvable"}';
const INDISPONIBLE = '501 {"ok":false,"raison":"restauration_indisponible"}';
const vu = (r: Reponse): string => `${r.status} ${r.text}`;
const invalide = (champ: string): string => `400 ${JSON.stringify({ ok: false, raison: 'champ_invalide', champ })}`;

/** An object's bookmark, read from inside (one read more on its count). */
async function lecture(m: Miniflare, liaison: string, nom: string): Promise<string> {
  const r = await interieur(m, liaison, nom, 'regarder');
  expect(r.status, r.text).toBe(200);
  return String(r.json['maintenant']);
}
/** The bookmark one read later: Miniflare's second field counts the object's reads (measured). */
function apresUneLecture(marque: string): string {
  const [a, b, ...reste] = marque.split('-');
  return [a, (parseInt(b!, 16) + 1).toString(16).padStart(8, '0'), ...reste].join('-');
}

/* ─────────────────────────── the main Worker and its ledger ─────────────────────────── */

let mf: Miniflare;
let S: Seance;
let B: Boutique;
/** Her shop as its own route answers it, read once seeded: the ledger every refusal is checked against. */
let boutiqueAvant = '';

async function laBoutique(): Promise<string> {
  const r = await appel(mf, 'GET', `/storefronts/${encodeURIComponent(B.id)}`, S.bearer);
  expect(r.status, r.text).toBe(200);
  return r.text;
}

beforeAll(async () => {
  mf = ouvrir(
    { RESTAURATION_CLE: CLE, RESTAURATION_CLE_NEXT: CLE_JUMELLE, RESTAURATION_EMPREINTE: CLE_EMPREINTE, CHECKOUT_OPS_SECRET: OPS_SECRET, PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET },
    [],
    true,
  );
  S = await seance(mf, 'rst');
  B = boutiqueDe(S, 'RST');
  const cree = await appel(mf, 'POST', '/storefronts', S.bearer, JSON.stringify({
    commandId: 'cmd-rst-create', id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique Qxrestauration', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-rst-shop', at: T0,
  }));
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.status} ${cree.text}`);
  boutiqueAvant = await laBoutique();
}, 60_000);

/* ═══════════════════════════ the class list ═══════════════════════════ */

describe('the door reaches the nine books of commerce, and wrangler.toml is the list', () => {
  it('the list in index.ts and the four named exceptions are exactly the 13 SQLite bindings of wrangler.toml', () => {
    expect(LIAISONS).toHaveLength(13);
    const src = readFileSync('worker/index.ts', 'utf8');
    const m = /const CLASSES_RESTAURATION\b[^=]*=\s*\[([^\]]*)\]/.exec(src);
    expect(m, 'worker/index.ts declares CLASSES_RESTAURATION').not.toBeNull();
    const liste = [...m![1]!.matchAll(/'([A-Z_]+)'/g)].map((x) => x[1]!);
    expect(liste).toEqual(NEUF);
    for (const exception of Object.keys(HORS_PORTE)) expect(liste, exception).not.toContain(exception);
    expect([...liste, ...Object.keys(HORS_PORTE)].sort()).toEqual(LIAISONS.map((b) => b.name).sort());
  });

  it('each of the four exceptions, every other binding and every inherited name is refused 400 classe', async () => {
    const refusees = [...Object.keys(HORS_PORTE), ...AUTRES_LIAISONS, 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'storefront', 'RESTAURATION_CLE', ''];
    expect(AUTRES_LIAISONS.length).toBeGreaterThanOrEqual(12);
    for (const classe of refusees) {
      expect(vu(await porte(mf, { classe, nom: 'sf-0001', action: 'regarder' })), classe).toBe(invalide('classe'));
    }
    expect(vu(await porte(mf, { classe: 42, nom: 'sf-0001', action: 'regarder' }))).toBe(invalide('classe'));
    expect(vu(await porte(mf, { nom: 'sf-0001', action: 'regarder' }))).toBe(invalide('classe'));
  });
});

/* ═══════════════════════════ (1) the key ═══════════════════════════ */

describe('401 — the one key of the run, closed when unset, never a twin', () => {
  it('no key, a wrong key, an empty one, the next-key name and another header are all refused, and nothing is reached', async () => {
    const avant = await lecture(mf, 'STOREFRONT', B.id);
    const corps = { classe: 'STOREFRONT', nom: B.id, action: 'redemarrer' };
    // A read refused: had any of these reached her object, its count would show it.
    const lire = { classe: 'STOREFRONT', nom: B.id, action: 'regarder' };
    for (const cle of [null, 'pas-la-cle', '', CLE_JUMELLE]) expect(vu(await porte(mf, lire, cle)), String(cle)).toBe(REFUS);
    expect(vu(await appel(mf, 'POST', '/ops/restauration', { Authorization: CLE }, JSON.stringify(lire)))).toBe(REFUS);
    expect(vu(await porte(mf, corps, null))).toBe(REFUS);
    expect(vu(await porte(mf, corps, 'pas-la-cle'))).toBe(REFUS);
    expect(vu(await porte(mf, corps, ''))).toBe(REFUS);
    expect(vu(await porte(mf, corps, CLE_JUMELLE)), 'RESTAURATION_CLE_NEXT opens nothing').toBe(REFUS);
    expect(vu(await appel(mf, 'POST', '/ops/restauration', { 'X-Payment-Webhook-Key': CLE }, JSON.stringify(corps)))).toBe(REFUS);
    expect(vu(await appel(mf, 'POST', '/ops/restauration', { Authorization: CLE }, JSON.stringify(corps)))).toBe(REFUS);
    expect(vu(await appel(mf, 'GET', '/ops/restauration', { Authorization: `Bearer ${CLE}` }))).toBe(REFUS);
    expect(vu(await porte(mf, { classe: 'STOREFRONT', nom: B.id, action: 'restaurer', marque: MARQUE }, 'pas-la-cle'))).toBe(REFUS);
    // The ledger: her shop is exactly as it was, and her object had no read but ours.
    expect(await laBoutique()).toBe(boutiqueAvant);
    const apres = await lecture(mf, 'STOREFRONT', B.id);
    expect(apres).toBe(apresUneLecture(avant));
    // The control: the right key reaches the same object, as its next read.
    const ouverte = await porte(mf, lire);
    const attendu = { ok: true, maintenant: apresUneLecture(apres), empreinte: empreinte('STOREFRONT', B.id) };
    expect(ouverte).toEqual({ status: 200, text: JSON.stringify(attendu), json: attendu });
  });

  it('with RESTAURATION_CLE unset, every call is 401 — even with the next-key name set — while the object side stands', async () => {
    const sansCle = ouvrir({ RESTAURATION_CLE_NEXT: CLE_JUMELLE });
    const corps = { classe: 'STOREFRONT', nom: 'sf-0001', action: 'regarder' };
    for (const cle of [null, '', 'undefined', 'null', CLE, CLE_JUMELLE]) {
      expect(vu(await porte(sansCle, corps, cle)), String(cle)).toBe(REFUS);
    }
    expect(vu(await appel(sansCle, 'POST', '/ops/restauration', { Authorization: 'Bearer' }, JSON.stringify(corps)))).toBe(REFUS);
    // The control: the refusal is the door's — the object side is there to be reached.
    expect(vu(await interieur(sansCle, 'STOREFRONT', 'sf-0001', 'regarder'))).toBe(`200 ${JSON.stringify({ ok: true, maintenant: ZERO })}`);
  });
});

/* ═══════════════════════════ (2) each 400 ═══════════════════════════ */

describe('400 — every field is checked, by name, before any object is touched', () => {
  const base = { classe: 'STOREFRONT', nom: 'sf-0001', action: 'regarder' } as const;
  const jours = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();
  const secondes = (n: number): string => new Date(Date.now() + n * 1000).toISOString();

  it('a body that is not a JSON object', async () => {
    for (const corps of ['pas du json', '[]', 'null', '"regarder"', '42', '']) {
      expect(vu(await porte(mf, corps)), corps).toBe('400 {"ok":false,"raison":"corps_invalide"}');
    }
  });

  it('a field not in the list', async () => {
    expect(vu(await porte(mf, { ...base, cle: CLE }))).toBe('400 {"ok":false,"raison":"champ_inconnu","champ":"cle"}');
    expect(vu(await porte(mf, { ...base, worker: 'storefront-service' }))).toBe('400 {"ok":false,"raison":"champ_inconnu","champ":"worker"}');
  });

  it('nom: a non-empty string of at most 200 characters', async () => {
    for (const nom of [undefined, '', 42, null, ['sf-0001'], 'x'.repeat(201)]) {
      expect(vu(await porte(mf, { ...base, nom })), String(nom).slice(0, 12)).toBe(invalide('nom'));
    }
    expect((await porte(mf, { ...base, nom: 'x'.repeat(200) })).status).toBe(200);
  });

  it('action: regarder, restaurer or redemarrer', async () => {
    for (const action of [undefined, '', 'supprimer', 'REGARDER', 'regarder ', 42]) {
      expect(vu(await porte(mf, { ...base, action })), String(action)).toBe(invalide('action'));
    }
  });

  it('instant: only with regarder, a full UTC instant, at most 60 s ahead and at most 30 days back', async () => {
    for (const instant of ['hier', '2026-11-27', '2026-11-27T10:00:00', '2026-13-40T00:00:00Z', 42, '', secondes(120), jours(31)]) {
      expect(vu(await porte(mf, { ...base, instant })), String(instant)).toBe(invalide('instant'));
    }
    expect(vu(await porte(mf, { ...base, action: 'restaurer', marque: MARQUE, instant: jours(1) }))).toBe(invalide('instant'));
    expect(vu(await porte(mf, { ...base, action: 'redemarrer', instant: jours(1) }))).toBe(invalide('instant'));
    // Inside both bounds the instant reaches the real API — which, locally, refuses honestly.
    expect(vu(await porte(mf, { ...base, instant: secondes(30) }))).toBe(INDISPONIBLE);
    expect(vu(await porte(mf, { ...base, instant: jours(29) }))).toBe(INDISPONIBLE);
  });

  it('marque: required with restaurer, in the bookmark shape, refused with the two others', async () => {
    for (const marque of [undefined, '', 'X000007b-0000b26e-00001538-0c3e87bb37b3db5cc52eedb93cd3b96b', MARQUE.toUpperCase(), `${MARQUE}0`, MARQUE.slice(1), 42]) {
      expect(vu(await porte(mf, { ...base, action: 'restaurer', marque })), String(marque).slice(0, 10)).toBe(invalide('marque'));
    }
    expect(vu(await porte(mf, { ...base, marque: MARQUE }))).toBe(invalide('marque'));
    expect(vu(await porte(mf, { ...base, action: 'redemarrer', marque: MARQUE }))).toBe(invalide('marque'));
  });
});

/* ═══════════════════════════ (3) every object is really wired ═══════════════════════════ */

describe('every book answers its own bookmark, through the door for the nine and from inside for all thirteen', () => {
  it('regarder with no instant → 200 and the zero bookmark, for each of the nine, through the door', async () => {
    for (const classe of NEUF) {
      const nom = `restauration-essai-${classe.toLowerCase()}`;
      const r = await porte(mf, { classe, nom, action: 'regarder' });
      expect(vu(r), classe).toBe(`200 ${JSON.stringify({ ok: true, maintenant: ZERO, empreinte: empreinte(classe, nom) })}`);
    }
  });

  it('regarder with an instant, and restaurer → 501 restauration_indisponible: the real API was reached and refused', async () => {
    const hier = new Date(Date.now() - 86_400_000).toISOString();
    for (const classe of NEUF) {
      const nom = `restauration-essai-${classe.toLowerCase()}`;
      expect(vu(await porte(mf, { classe, nom, action: 'regarder', instant: hier })), classe).toBe(INDISPONIBLE);
      expect(vu(await porte(mf, { classe, nom, action: 'restaurer', marque: MARQUE })), classe).toBe(INDISPONIBLE);
    }
  });

  it('redemarrer → 202 for each of the nine, and her shop is still there afterwards', async () => {
    const redemarre = (classe: string, nom: string): string => `202 ${JSON.stringify({ ok: true, redemarre: true, empreinte: empreinte(classe, nom) })}`;
    for (const classe of NEUF) {
      const nom = `restauration-essai-${classe.toLowerCase()}`;
      expect(vu(await porte(mf, { classe, nom, action: 'redemarrer' })), classe).toBe(redemarre(classe, nom));
    }
    expect(vu(await porte(mf, { classe: 'STOREFRONT', nom: B.id, action: 'redemarrer' }))).toBe(redemarre('STOREFRONT', B.id));
    expect(vu(await porte(mf, { classe: 'STOREFRONT', nom: `slug:${B.slug}`, action: 'redemarrer' }))).toBe(redemarre('STOREFRONT', `slug:${B.slug}`));
    // The ledger, through her own routes: the shop and its public page are as they were.
    expect(await laBoutique()).toBe(boutiqueAvant);
    expect((await appel(mf, 'GET', `/s/${B.slug}`)).text).toContain('Boutique Qxrestauration');
  });

  it('all thirteen classes carry the object side: regarder, the honest refusals, the restart, and nothing else under the prefix', async () => {
    expect(LIAISONS.map((b) => b.name).sort()).toEqual([...NEUF, ...Object.keys(HORS_PORTE)].sort());
    for (const { name } of LIAISONS) {
      const nom = `restauration-interieur-${name.toLowerCase()}`;
      expect(vu(await interieur(mf, name, nom, 'regarder')), name).toBe(`200 ${JSON.stringify({ ok: true, maintenant: ZERO })}`);
      expect(vu(await interieur(mf, name, nom, 'regarder', { instant: T0 })), name).toBe(INDISPONIBLE);
      expect(vu(await interieur(mf, name, nom, 'restaurer', { marque: MARQUE })), name).toBe(INDISPONIBLE);
      expect(vu(await interieur(mf, name, nom, 'autre')), name).toBe(INTROUVABLE);
      expect(vu(await interieur(mf, name, nom, 'regarder', {}, 'GET')), name).toBe(INTROUVABLE);
      const ns = await mf.getDurableObjectNamespace(name);
      await expect(
        ns.get(ns.idFromName(nom)).fetch('https://do/__restauration/redemarrer', { method: 'POST', body: '{}' }),
        `${name} redemarrer never answers normally`,
      ).rejects.toThrow();
    }
  });

  it('a book whose binding is absent on this Worker is named unavailable, never thrown', async () => {
    const sansDlq = ouvrir({ RESTAURATION_CLE: CLE, RESTAURATION_EMPREINTE: CLE_EMPREINTE }, ['DLQ']);
    expect(vu(await porte(sansDlq, { classe: 'DLQ', nom: 'dlq', action: 'regarder' }))).toBe('503 {"ok":false,"raison":"classe_indisponible"}');
    expect(vu(await porte(sansDlq, { classe: 'ORDER', nom: 'ord-x', action: 'regarder' }))).toBe(
      `200 ${JSON.stringify({ ok: true, maintenant: ZERO, empreinte: empreinte('ORDER', 'ord-x') })}`,
    );
  });
});

/* ═══════════════════════════ (4) no road from outside to the object side ═══════════════════════════ */

describe('a path holding /__restauration/ anywhere is 404 before auth and routing, through every family', () => {
  it('direct, dot-segment, encoded, and through each route family that forwards to an object — 404, and the object is not reached', async () => {
    const elle = (): Record<string, string> => ({ ...S.bearer });
    const webhook = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET };
    const porteCle = { Authorization: `Bearer ${CLE}`, 'Content-Type': 'application/json' };
    const vers: [string, string, Record<string, string>, unknown?][] = [
      // direct
      ['POST', '/__restauration/regarder', {}, {}],
      ['POST', '/__restauration/redemarrer', porteCle, {}],
      ['POST', '/__restauration/restaurer', porteCle, { marque: MARQUE }],
      ['GET', '/__restauration/regarder', {}],
      // dot-segment and encoded
      ['POST', '/storefronts/../__restauration/redemarrer', elle()],
      ['POST', '/storefronts/%2E%2E/__restauration/redemarrer', elle()],
      ['POST', '/%5F%5Frestauration/redemarrer', {}, {}],
      ['POST', '/__restauration%2Fredemarrer', {}, {}],
      ['POST', `/storefronts/${encodeURIComponent('/__restauration/redemarrer')}`, elle(), {}],
      ['GET', `/storefronts/${encodeURIComponent(B.id)}%2F__restauration%2Fregarder`, elle()],
      // one escape that will not decode must not hide the prefix in another segment
      ['GET', '/listings/by-pid/%FF/%2F__restauration%2Fregarder', elle()],
      ['GET', '/s/%FF/%2F__restauration%2Fregarder', {}],
      ['GET', '/checkout/order/%FF/%2F__restauration%2Fsuivi', {}],
      ['POST', `/storefronts/%FF/${encodeURIComponent(B.id)}%2F__restauration%2Fregarder`, elle(), {}],
      // the storefront books and their public read
      ['POST', '/storefronts/__restauration/redemarrer', elle(), {}],
      ['GET', `/storefronts/${encodeURIComponent(B.id)}/__restauration/regarder`, elle()],
      ['POST', `/storefronts/${encodeURIComponent(B.id)}/__restauration/redemarrer`, elle(), {}],
      ['POST', `/storefronts/${encodeURIComponent(B.id)}/__restauration/regarder`, elle(), {}],
      ['GET', '/s/__restauration/regarder', {}],
      // listings
      ['GET', '/listings/by-pid/__restauration/regarder', elle()],
      ['POST', '/listings/__restauration/hide', elle(), {}],
      // checkout: quote, order, group, the webhook reads, the founder's roads
      ['POST', '/checkout/quote/__restauration/reserve', { 'Content-Type': 'application/json' }, {}],
      ['GET', '/checkout/quote/x/__restauration/regarder', {}],
      ['GET', '/checkout/order/__restauration/suivi', {}],
      ['POST', '/checkout/order/__restauration/door-charge', { 'Content-Type': 'application/json' }, {}],
      ['POST', '/checkout/group/__restauration/porte', { 'Content-Type': 'application/json' }, {}],
      ['GET', '/checkout/webhook/order/__restauration/regarder', webhook],
      ['GET', '/checkout/webhook/leg-key/__restauration/regarder', webhook],
      ['POST', '/checkout/dispatch/__restauration/refusal', { ...cleC }, { reason: 'absent' }],
      ['GET', '/checkout/dlq/__restauration/regarder', { ...cleC }],
      ['GET', '/orders/__restauration/related-party', { ...cleC }],
      // the lists, the buyer and reseller pass-throughs, the intakes
      ['GET', '/listes/__restauration/regarder', {}],
      ['POST', '/listes/__restauration/fermer', { 'Content-Type': 'application/json' }, {}],
      ['POST', '/buyer/__restauration/regarder', { 'Content-Type': 'application/json' }, {}],
      ['POST', '/reseller/__restauration/regarder', elle(), {}],
      ['POST', '/reseller/accounts/__restauration/regarder', { ...cleC }, {}],
      ['POST', '/reseller/ventes/__restauration/contester', elle(), { texte: 'x' }],
      ['POST', '/fulfillment/__restauration/regarder', {}, {}],
      ['GET', '/media/__restauration/regarder', {}],
      ['GET', '/tiles/__restauration/regarder', {}],
      // the door's own prefix, which a door that strips it would forward
      ['POST', '/ops/__restauration/redemarrer', porteCle, {}],
      ['POST', '/ops/restauration/__restauration/redemarrer', porteCle, {}],
    ];
    const avant = await lecture(mf, 'STOREFRONT', B.id);
    for (const [methode, chemin, entetes, corps] of vers) {
      const r = await appel(mf, methode, chemin, entetes, corps === undefined ? undefined : JSON.stringify(corps));
      expect(vu(r), `${methode} ${chemin}`).toBe(INTROUVABLE);
    }
    // The ledger: her shop, read through its own route, did not move.
    expect(await laBoutique()).toBe(boutiqueAvant);
    // And her object had exactly one read since `avant`: this one. A road that
    // reached it with any of the paths above, whatever it then answered, adds one.
    expect(vu(await interieur(mf, 'STOREFRONT', B.id, 'regarder'))).toBe(`200 ${JSON.stringify({ ok: true, maintenant: apresUneLecture(avant) })}`);
  }, 60_000);
});

describe('a path with a bad escape and no /__restauration/ keeps the answer it had before the guard', () => {
  it('each is answered by its own route, exactly as measured on the Worker before this fix', async () => {
    const attendus: [string, string, string][] = [
      ['GET', '/listings/by-pid/%FF/x', '401 {"error":"unauthorized"}'],
      ['GET', '/listings/by-pid/%FF/x/economics', '401 {"error":"unauthorized"}'],
      ['GET', '/s/%FF', '404 {"service":"storefront-service","error":"not_found"}'],
      ['GET', '/checkout/order/%FF/suivi', '400 {"error":"bad_field","field":"orderId"}'],
      ['GET', '/storefronts/%FF', '401 {"error":"unauthorized"}'],
      ['POST', '/listes/%FF/fermer', '404 {"ok":false,"reason":"not_found"}'],
    ];
    for (const [methode, chemin, attendu] of attendus) {
      const r = await appel(mf, methode, chemin, methode === 'POST' ? { 'Content-Type': 'application/json' } : {}, methode === 'POST' ? '{}' : undefined);
      expect(vu(r), `${methode} ${chemin}`).toBe(attendu);
    }
  });
});

/* ═══════════════════════════ (5) the log line ═══════════════════════════ */

type Ligne = Record<string, unknown>;
function lignes(): Ligne[] {
  return recus.flatMap((m) => {
    try {
      const v = JSON.parse(m) as unknown;
      return v !== null && typeof v === 'object' && !Array.isArray(v) ? [v as Ligne] : [];
    } catch {
      return [];
    }
  });
}
async function lignesDe(cid: string): Promise<Ligne[]> {
  const fin = Date.now() + 6_000;
  while (!lignes().some((l) => l['correlation_id'] === cid) && Date.now() < fin) await new Promise((r) => setTimeout(r, 25));
  await new Promise((r) => setTimeout(r, 200));
  return lignes().filter((l) => l['correlation_id'] === cid);
}

describe('the door writes one line: its route, its classe, its action, its fingerprint and its status — never the name, never the key', () => {
  it('a reached book, a refused restore, a refused key and a refused field each say what they may', async () => {
    await porte(mf, { classe: 'STOREFRONT', nom: NOM_SENTINELLE, action: 'regarder' }, CLE, 'corr-rst-log-0001');
    const [vue] = await lignesDe('corr-rst-log-0001');
    expect(vue).toMatchObject({ level: 'info', route: '/ops/restauration', method: 'POST', status: 200, classe: 'STOREFRONT', action: 'regarder', empreinte: empreinte('STOREFRONT', NOM_SENTINELLE) });

    await porte(mf, { classe: 'ORDER', nom: NOM_SENTINELLE, action: 'restaurer', marque: MARQUE }, CLE, 'corr-rst-log-0002');
    const [indispo] = await lignesDe('corr-rst-log-0002');
    expect(indispo).toMatchObject({ level: 'error', route: '/ops/restauration', status: 501, classe: 'ORDER', action: 'restaurer', empreinte: empreinte('ORDER', NOM_SENTINELLE) });

    await porte(mf, { classe: 'DLQ', nom: NOM_SENTINELLE, action: 'redemarrer' }, CLE, 'corr-rst-log-0003');
    const [redemarre] = await lignesDe('corr-rst-log-0003');
    expect(redemarre).toMatchObject({ level: 'info', route: '/ops/restauration', status: 202, classe: 'DLQ', action: 'redemarrer', empreinte: empreinte('DLQ', NOM_SENTINELLE) });

    await porte(mf, { classe: 'STOREFRONT', nom: NOM_SENTINELLE, action: 'regarder' }, 'pas-la-cle', 'corr-rst-log-0004');
    const [refus] = await lignesDe('corr-rst-log-0004');
    expect(refus).toMatchObject({ level: 'warn', route: '/ops/restauration', status: 401 });
    expect(refus).not.toHaveProperty('classe');
    expect(refus).not.toHaveProperty('action');
    expect(refus).not.toHaveProperty('empreinte');

    await porte(mf, { classe: 'STOREFRONT', nom: '', action: 'regarder' }, CLE, 'corr-rst-log-0005');
    const [champ] = await lignesDe('corr-rst-log-0005');
    expect(champ).toMatchObject({ route: '/ops/restauration', status: 400 });
    expect(champ).not.toHaveProperty('classe');
    expect(champ).not.toHaveProperty('empreinte');

    for (const l of [vue, indispo, redemarre, refus, champ]) {
      expect(l).not.toHaveProperty('nom');
      expect(Object.keys(l!).sort()).toEqual(
        Object.keys(l!).filter((k) => ['ts', 'level', 'correlation_id', 'service', 'msg', 'route', 'method', 'status', 'durationMs', 'classe', 'action', 'empreinte',
          // PIN EVOLVED (TRAJETS-1): the data centre and what the trips to the records took.
          'colo', 'objectCalls', 'objectTrips', 'objectMinMs', 'objectMaxMs', 'objectWaitMs'].includes(k)).sort(),
      );
    }
    // Nothing the runtime wrote, on any line, carries the name, the run key or the fingerprint key.
    expect(recus.length).toBeGreaterThan(0);
    expect(recus.filter((m) => m.includes(NOM_SENTINELLE))).toEqual([]);
    expect(recus.filter((m) => m.includes(CLE))).toEqual([]);
    expect(recus.filter((m) => m.includes(CLE_EMPREINTE))).toEqual([]);
  }, 60_000);
});
