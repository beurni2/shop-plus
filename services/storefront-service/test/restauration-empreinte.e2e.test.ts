import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { unstable_readConfig } from 'wrangler';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * ═══ RESTAURATION-TRACE-2 — the rewind door names its object by a
 *     fingerprint, and says « restarted » only when the object restarted ═══
 *
 * The real combined Worker under Miniflare, every Durable Object bound as
 * SQLite exactly as wrangler.toml declares it.
 *
 * THE FINGERPRINT: `empreinte` = lowercase hex HMAC-SHA-256, keyed with the
 * service's own fingerprint key (`RESTAURATION_EMPREINTE`, set once and kept
 * on the Worker), of the UTF-8 string « classe:nom », the class as the door
 * names it and the name exactly as received. It is in every 2xx answer of the
 * door and in the door's one log line for every act that passed the body
 * check; a refusal before that carries none, and the name itself is never
 * written. EMPREINTE-CLE-1 (PIN EVOLVED: it was the plain sha-256): a plain
 * sha-256 could be undone by anyone trying every shop number (« sf- » and
 * four digits) against a public run page; the key makes that impossible
 * without the Worker. No key on the Worker ⇒ no
 * fingerprint at all (the act goes on; the run says it has none).
 *
 * THE RESTART, MEASURED ON THIS MINIFLARE (4.20260708.1) from a Worker's own
 * stub call (the door's position): when the object resets itself for the
 * rewind (`state.abort('restauration')`), the call rejects with an Error whose
 * message is the reason, « restauration », carrying `durableObjectReset: true`
 * and `remote: true`. An object that THROWS the same message carries no
 * `durableObjectReset`; an object that resets for another reason carries
 * another message. So 202 is answered only for that one rejection; any other
 * is 503 `redemarrage_non_confirme`. A `regarder` or `restaurer` call that
 * fails is 500 `appel_echoue`, its line still naming the book, the act and the
 * fingerprint.
 *
 * STATED STAND-INS: the « other rejections » are played by one stand-in
 * class, `Panne`, in a second Worker, bound in place of DLQ and of nothing
 * else; the door, the other twelve objects and the runtime are real. Its
 * bound, written here: it never answers, it only rejects, in the one way
 * its MODE names — `jette` throws Error('restauration'), `autre` resets for
 * the reason « autre ». The probe Worker that measures the real rejection
 * calls the REAL classes of the storefront Worker, never the stand-in.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const CLE = 'test-restauration-cle-t002-une-seule';
const MARQUE = '0000007b-0000b26e-00001538-0c3e87bb37b3db5cc52eedb93cd3b96b';
const NOM_SENTINELLE = 'qxnom-sentinelle-empreinte-t002';
const NEUF = ['STOREFRONT', 'LISTING', 'CHECKOUT', 'ORDER', 'DISPATCH', 'RESELLER', 'ATTRIBUTION_LOCK', 'DLQ', 'PAYMENT_GROUP'];

const CLE_EMPREINTE = 'test-empreinte-cle-t002-gardee-par-le-service';
const empreinte = (classe: string, nom: string, cle = CLE_EMPREINTE): string => createHmac('sha256', cle).update(`${classe}:${nom}`, 'utf8').digest('hex');

const cfg = unstable_readConfig({ config: 'wrangler.toml' });
const SQLITE = new Set((cfg.migrations ?? []).flatMap((m) => m.new_sqlite_classes ?? []));
const DURABLES: Record<string, { className: string; useSQLite: true; scriptName?: string }> = Object.fromEntries(
  cfg.durable_objects.bindings.filter((b) => SQLITE.has(b.class_name)).map((b) => [b.name, { className: b.class_name, useSQLite: true as const }]),
);

const PANNE = `
export class Panne {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch() {
    if (this.env.MODE === 'autre') { this.state.abort('autre'); return new Response('{}'); }
    throw new Error('restauration');
  }
}
export default { fetch: () => new Response('panne') };
`;

const SONDE = `
export default {
  async fetch(request, env) {
    const out = {};
    for (const nom of ['ORDER', 'DLQ', 'STOREFRONT']) {
      const ns = env[nom];
      try {
        const r = await ns.get(ns.idFromName('sonde-redemarrage')).fetch('https://do/__restauration/redemarrer', { method: 'POST', body: '{}' });
        out[nom] = { repondu: r.status };
      } catch (e) {
        out[nom] = { nom: e?.name, message: e?.message, durableObjectReset: e?.durableObjectReset === true, remote: e?.remote === true };
      }
    }
    return Response.json(out);
  }
};
`;

const ouverts: { mf: Miniflare; persist: string }[] = [];
const recus: string[] = [];

/** One world: the real Worker, its DLQ either real or the stated stand-in, the probe beside it. */
function ouvrir(dlq: 'reel' | 'jette' | 'autre' = 'reel', bindings: Record<string, string> = { RESTAURATION_CLE: CLE, RESTAURATION_EMPREINTE: CLE_EMPREINTE }): Miniflare {
  const persist = mkdtempSync(join(tmpdir(), 'restauration-empreinte-'));
  const durableObjects = { ...DURABLES, ...(dlq === 'reel' ? {} : { DLQ: { className: 'Panne', useSQLite: true as const, scriptName: 'panne' } }) };
  const mf = new Miniflare({
    durableObjectsPersist: persist,
    structuredWorkerdLogs: true,
    handleStructuredLogs: ({ message }: { message: string }) => {
      recus.push(message);
    },
    workers: [
      { name: 'storefront-service', modules: true, scriptPath: SCRIPT, durableObjects, bindings },
      {
        name: 'panne', modules: true, script: PANNE,
        bindings: { MODE: dlq },
        durableObjects: { PANNE: { className: 'Panne', useSQLite: true } },
      },
      {
        name: 'sonde', modules: true, script: SONDE,
        durableObjects: Object.fromEntries(['ORDER', 'DLQ', 'STOREFRONT'].map((n) => [n, { ...DURABLES[n]!, scriptName: 'storefront-service' }])),
      },
    ],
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

async function porte(mf: Miniflare, corps: unknown, cle: string | null = CLE, cid?: string): Promise<Reponse> {
  const entetes: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cle !== null) entetes['Authorization'] = `Bearer ${cle}`;
  if (cid !== undefined) entetes['x-correlation-id'] = cid;
  const res = await mf.dispatchFetch('http://c/ops/restauration', { method: 'POST', headers: entetes, body: typeof corps === 'string' ? corps : JSON.stringify(corps) });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
const vu = (r: Reponse): string => `${r.status} ${r.text}`;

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
async function ligneDe(cid: string): Promise<Ligne | undefined> {
  const fin = Date.now() + 6_000;
  while (!lignes().some((l) => l['correlation_id'] === cid) && Date.now() < fin) await new Promise((r) => setTimeout(r, 25));
  await new Promise((r) => setTimeout(r, 200));
  const toutes = lignes().filter((l) => l['correlation_id'] === cid);
  expect(toutes, cid).toHaveLength(1);
  return toutes[0];
}

describe('R1 — every 2xx answer of the door carries the fingerprint of « classe:nom », and nothing else names the object', () => {
  it('regarder and redemarrer, for each of the nine books: the answer is the object\'s plus `empreinte`, exactly', async () => {
    const mf = ouvrir();
    for (const classe of NEUF) {
      const nom = `empreinte-essai-${classe.toLowerCase()}`;
      const lu = await porte(mf, { classe, nom, action: 'regarder' });
      expect(lu.status, classe).toBe(200);
      expect(lu.json, classe).toEqual({ ok: true, maintenant: expect.stringMatching(/^[0-9a-f]{8}-/), empreinte: empreinte(classe, nom) });
      expect(vu(await porte(mf, { classe, nom, action: 'redemarrer' })), classe).toBe(
        `202 ${JSON.stringify({ ok: true, redemarre: true, empreinte: empreinte(classe, nom) })}`,
      );
    }
  });

  it('the fingerprint is of the class AND the name as received: one name in two books, or two spellings in one, are four fingerprints', async () => {
    const mf = ouvrir();
    const vus = new Set<unknown>();
    for (const [classe, nom] of [['ORDER', 'ord-essai-1'], ['CHECKOUT', 'ord-essai-1'], ['ORDER', 'ord-essai-1 '], ['ORDER', 'ORD-ESSAI-1']] as const) {
      const r = await porte(mf, { classe, nom, action: 'regarder' });
      expect(r.json['empreinte'], `${classe}:${nom}`).toBe(empreinte(classe, nom));
      vus.add(r.json['empreinte']);
    }
    expect(vus.size).toBe(4);
    expect(createHash('sha256').update('ORDER:ord-essai-1').digest('hex')).not.toBe(createHash('sha256').update('ord-essai-1').digest('hex'));
  });

  it('EMPREINTE-CLE-1 — the fingerprint cannot be worked out from a name: it is not the plain sha-256 of « classe:nom », and another key gives another one', async () => {
    const nom = 'sf-0042';
    const lu = await porte(ouvrir(), { classe: 'STOREFRONT', nom, action: 'regarder' });
    expect(lu.status).toBe(200);
    expect(lu.json['empreinte']).toBe(empreinte('STOREFRONT', nom));
    // Trying every shop number with the plain hash finds nothing.
    const essais = new Set(Array.from({ length: 10_000 }, (_, i) => createHash('sha256').update(`STOREFRONT:sf-${String(i).padStart(4, '0')}`).digest('hex')));
    expect(essais.has(String(lu.json['empreinte'])), 'the plain hash of a shop number').toBe(false);
    const autre = await porte(ouvrir('reel', { RESTAURATION_CLE: CLE, RESTAURATION_EMPREINTE: 'une-autre-cle-de-service' }), { classe: 'STOREFRONT', nom, action: 'regarder' });
    expect(autre.status).toBe(200);
    expect(autre.json['empreinte']).toBe(empreinte('STOREFRONT', nom, 'une-autre-cle-de-service'));
    expect(autre.json['empreinte']).not.toBe(lu.json['empreinte']);
  }, 60_000);

  it('EMPREINTE-CLE-1 — no fingerprint key on the Worker (or an empty one): the act goes on, its answer and its log line carry no fingerprint', async () => {
    for (const [cid, bindings] of [
      ['corr-t002-sans-cle', { RESTAURATION_CLE: CLE }],
      ['corr-t002-cle-vide', { RESTAURATION_CLE: CLE, RESTAURATION_EMPREINTE: '' }],
    ] as const) {
      const mf = ouvrir('reel', bindings);
      const lu = await porte(mf, { classe: 'ORDER', nom: 'ord-essai-sans-cle', action: 'regarder' }, CLE, cid);
      expect(lu.status, cid).toBe(200);
      expect(lu.json, cid).toEqual({ ok: true, maintenant: expect.stringMatching(/^[0-9a-f]{8}-/) });
      const l = await ligneDe(cid);
      expect(l, cid).toMatchObject({ status: 200, classe: 'ORDER', action: 'regarder' });
      expect(l, cid).not.toHaveProperty('empreinte');
      expect(vu(await porte(mf, { classe: 'ORDER', nom: 'ord-essai-sans-cle', action: 'redemarrer' })), cid).toBe(`202 ${JSON.stringify({ ok: true, redemarre: true })}`);
    }
  }, 60_000);

  it('a refusal carries none: the key, the body, each field, a refused restore and an absent book', async () => {
    const mf = ouvrir();
    const base = { classe: 'ORDER', nom: 'ord-essai-2', action: 'regarder' };
    for (const r of [
      await porte(mf, base, null),
      await porte(mf, base, 'pas-la-cle'),
      await porte(mf, 'pas du json'),
      await porte(mf, { ...base, autre: 1 }),
      await porte(mf, { ...base, classe: 'COMPTES' }),
      await porte(mf, { ...base, nom: '' }),
      await porte(mf, { ...base, action: 'supprimer' }),
      await porte(mf, { ...base, action: 'restaurer', marque: 'x' }),
      await porte(mf, { ...base, action: 'restaurer', marque: MARQUE }),
    ]) {
      expect(r.status, r.text).toBeGreaterThanOrEqual(400);
      expect(r.json, r.text).not.toHaveProperty('empreinte');
      expect(r.text).not.toContain(empreinte('ORDER', 'ord-essai-2'));
    }
  });
});

describe('R1 — the door\'s one log line carries the fingerprint for every act past the body check, never the name', () => {
  it('200, 202, 501 and an absent book each carry `empreinte` with the class and the act; a 401 and a 400 carry none', async () => {
    const mf = ouvrir();
    const cas: [string, unknown, string | null, Partial<Ligne>][] = [
      ['corr-t002-0001', { classe: 'STOREFRONT', nom: NOM_SENTINELLE, action: 'regarder' }, CLE, { status: 200, classe: 'STOREFRONT', action: 'regarder', empreinte: empreinte('STOREFRONT', NOM_SENTINELLE) }],
      ['corr-t002-0002', { classe: 'ORDER', nom: NOM_SENTINELLE, action: 'redemarrer' }, CLE, { status: 202, classe: 'ORDER', action: 'redemarrer', empreinte: empreinte('ORDER', NOM_SENTINELLE) }],
      ['corr-t002-0003', { classe: 'PAYMENT_GROUP', nom: NOM_SENTINELLE, action: 'restaurer', marque: MARQUE }, CLE, { status: 501, classe: 'PAYMENT_GROUP', action: 'restaurer', empreinte: empreinte('PAYMENT_GROUP', NOM_SENTINELLE) }],
    ];
    for (const [cid, corps, cle, attendu] of cas) {
      await porte(mf, corps, cle, cid);
      expect(await ligneDe(cid), cid).toMatchObject({ route: '/ops/restauration', ...attendu });
    }
    for (const [cid, corps, cle] of [
      ['corr-t002-0004', { classe: 'ORDER', nom: NOM_SENTINELLE, action: 'regarder' }, 'pas-la-cle'],
      ['corr-t002-0005', { classe: 'ORDER', nom: NOM_SENTINELLE, action: 'regarder', autre: 1 }, CLE],
    ] as const) {
      await porte(mf, corps, cle, cid);
      const l = await ligneDe(cid);
      expect(l, cid).not.toHaveProperty('empreinte');
      expect(l, cid).not.toHaveProperty('classe');
    }
    expect(recus.filter((m) => m.includes(NOM_SENTINELLE))).toEqual([]);
    expect(recus.filter((m) => m.includes(CLE))).toEqual([]);
  }, 60_000);

  it('a book whose binding is absent: the 503 line names the class, the act and the fingerprint', async () => {
    const persist = mkdtempSync(join(tmpdir(), 'restauration-empreinte-'));
    const { DLQ: _sans, ...sansDlq } = DURABLES;
    const mf = new Miniflare({
      modules: true, scriptPath: SCRIPT, durableObjects: sansDlq, durableObjectsPersist: persist, bindings: { RESTAURATION_CLE: CLE, RESTAURATION_EMPREINTE: CLE_EMPREINTE },
      structuredWorkerdLogs: true,
      handleStructuredLogs: ({ message }: { message: string }) => {
        recus.push(message);
      },
    });
    ouverts.push({ mf, persist });
    const r = await porte(mf, { classe: 'DLQ', nom: NOM_SENTINELLE, action: 'regarder' }, CLE, 'corr-t002-0006');
    expect(vu(r)).toBe('503 {"ok":false,"raison":"classe_indisponible"}');
    expect(await ligneDe('corr-t002-0006')).toMatchObject({ status: 503, classe: 'DLQ', action: 'regarder', empreinte: empreinte('DLQ', NOM_SENTINELLE) });
  }, 60_000);
});

describe('R2 — « restarted » only for the object\'s own reset for the rewind; any other rejection is said as not confirmed', () => {
  it('measured: a Worker\'s stub call to the real object\'s restart rejects with Error « restauration », durableObjectReset and remote', async () => {
    const mf = ouvrir();
    const res = await (await mf.getWorker('sonde')).fetch('http://sonde/');
    const mesure = safeJson(await res.text());
    for (const nom of ['ORDER', 'DLQ', 'STOREFRONT']) {
      expect(mesure[nom], nom).toEqual({ nom: 'Error', message: 'restauration', durableObjectReset: true, remote: true });
    }
  }, 60_000);

  it('a stand-in that throws the same message without resetting → 503 redemarrage_non_confirme, and its line carries the fingerprint', async () => {
    const mf = ouvrir('jette');
    const r = await porte(mf, { classe: 'DLQ', nom: NOM_SENTINELLE, action: 'redemarrer' }, CLE, 'corr-t002-0007');
    expect(vu(r)).toBe('503 {"ok":false,"raison":"redemarrage_non_confirme"}');
    expect(await ligneDe('corr-t002-0007')).toMatchObject({ level: 'error', status: 503, classe: 'DLQ', action: 'redemarrer', empreinte: empreinte('DLQ', NOM_SENTINELLE) });
    // The control: in the same world, a real book's restart is confirmed.
    expect(vu(await porte(mf, { classe: 'ORDER', nom: 'ord-essai-3', action: 'redemarrer' }))).toBe(
      `202 ${JSON.stringify({ ok: true, redemarre: true, empreinte: empreinte('ORDER', 'ord-essai-3') })}`,
    );
  }, 60_000);

  it('regarder and restaurer on a stand-in whose call fails → 500 appel_echoue, no fingerprint in the answer, and the one line names the class, the act and the fingerprint', async () => {
    const mf = ouvrir('jette');
    for (const [cid, corps] of [
      ['corr-t002-0008', { classe: 'DLQ', nom: NOM_SENTINELLE, action: 'regarder' }],
      ['corr-t002-0009', { classe: 'DLQ', nom: NOM_SENTINELLE, action: 'restaurer', marque: MARQUE }],
    ] as const) {
      expect(vu(await porte(mf, corps, CLE, cid)), cid).toBe('500 {"ok":false,"raison":"appel_echoue"}');
      expect(await ligneDe(cid), cid).toMatchObject({
        level: 'error', route: '/ops/restauration', status: 500, classe: 'DLQ', action: corps.action, empreinte: empreinte('DLQ', NOM_SENTINELLE),
      });
    }
    expect(recus.filter((m) => m.includes(NOM_SENTINELLE))).toEqual([]);
    // The control: in the same world, a real book's look answers as before.
    expect((await porte(mf, { classe: 'ORDER', nom: 'ord-essai-4', action: 'regarder' })).status).toBe(200);
  }, 60_000);

  it('a stand-in that resets for another reason → 503 redemarrage_non_confirme', async () => {
    const mf = ouvrir('autre');
    expect(vu(await porte(mf, { classe: 'DLQ', nom: 'dlq', action: 'redemarrer' }))).toBe('503 {"ok":false,"raison":"redemarrage_non_confirme"}');
  }, 60_000);
});
