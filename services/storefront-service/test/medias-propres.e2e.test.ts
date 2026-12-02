import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, seance, type Boutique, type Seance } from './seance';

/**
 * ═══ HER SHOP'S PICTURES AND VOICE COME ONLY FROM SHOP+'S OWN STORE ═══
 *
 * JOURNAL MEDIA-1: « the SERVICE writes the media URL onto her storefront …
 * so the app can never author a media address ». A buyer's phone fetches
 * every cover, avatar and voice note `/s/{slug}` names, so each one must be
 * an address this service minted, for THIS shop and THIS kind, after its own
 * size and format checks — never one a person typed.
 *
 * The real combined Worker under Miniflare, with the R2 bucket the upload
 * stores into and this service's own media origin (MEDIA_PUBLIC_BASE, the
 * deployed [vars] value's shape). Every outcome is asked of the shop's own
 * record, of R2 and of the buyer's read, never of an answer alone:
 *
 *   · from outside the service, her own session cannot post a media or voice
 *     address at all: the same mute 404 a shop that is not hers answers;
 *   · the shop's decision takes only this service's own key for that shop
 *     and kind, whatever road reaches it;
 *   · a foreign address already sitting in a stored shop (written into the
 *     stopped store by this test) is not served: the shop shows its designed
 *     no-photo state;
 *   · the upload road still puts her cover and her note on her page, served
 *     from Shop+'s own store.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const T0 = '2026-12-02T08:00:00.000Z';
/** This service's own origin, as the deployed [vars] value carries it. */
const BASE = 'https://storefront-service.example.workers.dev';
/** A host that is not this service, of the same length, for the stopped-store rewrite. */
const HOTE_PROPRE = 'storefront-service.example.workers.dev';
const HOTE_ETRANGER = 'pisteur-des-photos.example.workers.net';
const ETRANGER = 'https://pisteur-des-photos.example.workers.net';
const PID = 'pv-mp-1';

const dossiers: string[] = [];
const vivants = new Set<Miniflare>();
let dir = '';
let mf!: Miniflare;
let S!: Seance;
let B!: Boutique;
let Autre!: Seance;
let BAutre!: Boutique;

function monde(d: string): Miniflare {
  const m = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO' },
    r2Buckets: ['BUCKET'],
    durableObjectsPersist: d,
    r2Persist: join(d, 'r2'),
    bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET, MEDIA_PUBLIC_BASE: BASE },
  });
  vivants.add(m);
  return m;
}
async function arreter(m: Miniflare): Promise<void> {
  vivants.delete(m);
  await m.dispose();
}

afterAll(async () => {
  await Promise.all([...vivants].map((m) => arreter(m)));
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}
async function appel(path: string, init: RequestInit = {}): Promise<{ status: number; text: string; json: Record<string, unknown> }> {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
/** The buyer's read of the shop. */
const page = (b: Boutique) => appel(`/s/${b.slug}`);
/** THE SHOP'S OWN RECORD, read inside its object: what is stored, not what any road answered. */
async function livre(id: string): Promise<string> {
  const ns = await mf.getDurableObjectNamespace('STOREFRONT');
  return (await ns.get(ns.idFromName(id)).fetch('https://do/entry')).text();
}
/** The object's own media door — the one the upload road writes through. */
async function porteInterne(id: string, path: '/entry/media' | '/entry/voice', body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const ns = await mf.getDurableObjectNamespace('STOREFRONT');
  const res = await ns.get(ns.idFromName(id)).fetch(`https://do${path}`, { method: 'POST', body: JSON.stringify(body) });
  return { status: res.status, json: safeJson(await res.text()) };
}
async function cles(): Promise<string[]> {
  const bucket = await mf.getR2Bucket('BUCKET');
  return (await bucket.list()).objects.map((o) => o.key).sort();
}

/** A minimal valid PNG the media validator accepts: signature + IHDR 256×256. */
function petitPng(): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  b.set([0x00, 0x00, 0x00, 0x0d], 8);
  b.set([0x49, 0x48, 0x44, 0x52], 12);
  b.set([0x00, 0x00, 0x01, 0x00], 16);
  b.set([0x00, 0x00, 0x01, 0x00], 20);
  return b;
}

async function ouvrirBoutique(s: Seance, b: Boutique, n: string): Promise<void> {
  const cree = await appel('/storefronts', {
    method: 'POST', headers: s.bearer,
    body: JSON.stringify({ commandId: `cmd-mp-${n}`, id: b.id, resellerId: s.accountId, shortCode: b.shortCode, name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-mp-${n}`, at: T0 }),
  });
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.status} ${cree.text}`);
  await appel(`/storefronts/${encodeURIComponent(b.id)}/publish`, { method: 'POST', headers: s.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
}

/** Her cover, avatar and voice note through the REAL upload road: the bytes go to R2 and the service points her shop at them. */
async function televerser(s: Seance, b: Boutique): Promise<{ cover: string; avatar: string; voix: string }> {
  const url = async (q: string, type: string, body: Uint8Array | string): Promise<string> => {
    const up = await appel(`/media/upload?${q}&storefrontId=${encodeURIComponent(b.id)}`, { method: 'POST', headers: s.octets(type), body });
    if (up.status !== 201 || typeof up.json['url'] !== 'string') throw new Error(`setup: upload ${q} ${up.status} ${up.text}`);
    return up.json['url'] as string;
  };
  return {
    cover: await url('kind=cover', 'image/png', petitPng()),
    avatar: await url('kind=avatar', 'image/png', petitPng()),
    voix: await url(`kind=voice&pid=${PID}&durationMs=4000`, 'audio/ogg', 'OggSMEDIASPROPRES'),
  };
}

function fichiers(d: string): string[] {
  return readdirSync(d).flatMap((nom) => {
    const p = join(d, nom);
    return statSync(p).isDirectory() ? fichiers(p) : [p];
  });
}
/**
 * In a STOPPED store, rewrite `de` to `vers` (same length, so the stored value
 * stays valid) in every storage row whose bytes hold `nomme`. Returns how many
 * anchors were found and how many the rows hold once read back.
 */
function reecrire(d: string, nomme: string, de: string, vers: string): { trouve: number; pose: number } {
  if (de.length !== vers.length) throw new Error('a rewrite must not change length');
  const compte = (t: string, s: string): number => t.split(s).length - 1;
  let trouve = 0;
  let pose = 0;
  for (const f of fichiers(d).filter((x) => x.endsWith('.sqlite') && !x.includes('metadata'))) {
    const db = new DatabaseSync(f);
    try {
      if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_cf_KV'").all().length === 0) continue;
      const rangs = db.prepare('SELECT key, value FROM _cf_KV').all() as unknown as { key: Uint8Array; value: Uint8Array }[];
      for (const r of rangs) {
        const t = Buffer.from(r.value).toString('latin1');
        if (!t.includes(nomme) || !t.includes(de)) continue;
        trouve += compte(t, de);
        db.prepare('UPDATE _cf_KV SET value = ? WHERE key = ?').run(Buffer.from(t.split(de).join(vers), 'latin1'), r.key);
        const relu = db.prepare('SELECT value FROM _cf_KV WHERE key = ?').get(r.key) as unknown as { value: Uint8Array };
        pose += compte(Buffer.from(relu.value).toString('latin1'), vers);
      }
    } finally {
      db.close();
    }
  }
  return { trouve, pose };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'medias-propres-'));
  dossiers.push(dir);
  mf = monde(dir);
  S = await seance(mf, 'mp');
  B = boutiqueDe(S, 'MP');
  await ouvrirBoutique(S, B, '1');
  Autre = await seance(mf, 'mpautre');
  BAutre = boutiqueDe(Autre, 'MPAUTRE');
  await ouvrirBoutique(Autre, BAutre, '2');
}, 120_000);

describe('her shop\'s pictures and voice are addresses only Shop+ writes', () => {
  it('her own session cannot post a cover, an avatar or a voice note address: the shop\'s record, R2 and her page are unchanged', async () => {
    const avant = await livre(B.id);
    const r2Avant = await cles();
    const ecrits: [string, Record<string, unknown>][] = [
      ['media', { kind: 'cover', url: `${ETRANGER}/c.jpg`, at: T0 }],
      ['media', { kind: 'avatar', url: `${ETRANGER}/a.jpg`, at: T0 }],
      ['voice', { pid: PID, url: `${ETRANGER}/n.ogg`, durationMs: 4000, at: T0 }],
      // An address shaped like the service's own is still not hers to write.
      ['media', { kind: 'cover', url: `${BASE}/media/storefronts/${B.id}/cover/faite-a-la-main.png`, at: T0 }],
    ];
    for (const [route, corps] of ecrits) {
      const r = await appel(`/storefronts/${encodeURIComponent(B.id)}/${route}`, { method: 'POST', headers: S.bearer, body: JSON.stringify(corps) });
      expect(r.status, `${route} ${JSON.stringify(corps)}: ${r.text}`).toBe(404);
      expect(r.json, 'the same mute answer as a shop that is not hers').toEqual({ error: 'not_found' });
    }
    expect(await livre(B.id), 'the shop\'s own record is byte-identical').toBe(avant);
    expect(await cles(), 'R2 holds nothing new').toEqual(r2Avant);
    const vue = await page(B);
    expect(vue.status).toBe(200);
    expect(vue.text).not.toContain('pisteur');
    expect(vue.text).not.toContain('faite-a-la-main');
  });

  it('control · no session is still 401, and another reseller\'s shop still the mute 404, on both roads', async () => {
    for (const route of ['media', 'voice']) {
      const sans = await appel(`/storefronts/${encodeURIComponent(B.id)}/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'cover', pid: PID, url: `${ETRANGER}/x.jpg`, durationMs: 1, at: T0 }) });
      expect(sans.status, sans.text).toBe(401);
      const autre = await appel(`/storefronts/${encodeURIComponent(BAutre.id)}/${route}`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ kind: 'cover', pid: PID, url: `${ETRANGER}/x.jpg`, durationMs: 1, at: T0 }) });
      expect(autre.status, autre.text).toBe(404);
      expect(autre.json).toEqual({ error: 'not_found' });
    }
  });

  it('the shop\'s own decision takes only this service\'s key for THIS shop and THIS kind, on the road the upload uses', async () => {
    const avant = await livre(B.id);
    const refuses: [ '/entry/media' | '/entry/voice', Record<string, unknown>, string][] = [
      ['/entry/media', { kind: 'cover', url: `${ETRANGER}/c.jpg`, at: T0 }, 'another host'],
      ['/entry/media', { kind: 'avatar', url: `${ETRANGER}/a.jpg`, at: T0 }, 'another host'],
      ['/entry/voice', { pid: PID, url: `${ETRANGER}/n.ogg`, durationMs: 4000, at: T0 }, 'another host'],
      ['/entry/media', { kind: 'cover', url: `${BASE}/media/storefronts/${BAutre.id}/cover/0f8fad5b.png`, at: T0 }, 'another shop\'s key'],
      ['/entry/media', { kind: 'cover', url: `${BASE}/media/storefronts/${B.id}/avatar/0f8fad5b.png`, at: T0 }, 'the other kind\'s key'],
      ['/entry/voice', { pid: PID, url: `${BASE}/media/storefronts/${B.id}/cover/0f8fad5b.ogg`, durationMs: 4000, at: T0 }, 'a photo key for a note'],
      ['/entry/media', { kind: 'cover', url: `${BASE}/pixel/storefronts/${B.id}/cover/0f8fad5b.png`, at: T0 }, 'not the media route'],
      ['/entry/media', { kind: 'cover', url: `${BASE}/media/storefronts/${B.id}/cover/a/b.png`, at: T0 }, 'more than one segment'],
    ];
    for (const [path, corps, pourquoi] of refuses) {
      const r = await porteInterne(B.id, path, corps);
      expect(r.status, `${pourquoi}: ${JSON.stringify(r.json)}`).toBe(422);
      expect(r.json['status'], pourquoi).toBe('refused');
    }
    expect(await livre(B.id), 'nothing was stored').toBe(avant);
    // control · a relative address keeps its own refusal
    const relatif = await porteInterne(B.id, '/entry/media', { kind: 'cover', url: `/media/storefronts/${B.id}/cover/x.png`, at: T0 });
    expect(relatif.status).toBe(422);
    expect(relatif.json).toEqual({ status: 'refused', reason: 'url_not_absolute' });
  });

  it('control · the upload road still puts her cover, avatar and voice note on her page, served from Shop+\'s own store', async () => {
    const r2Avant = await cles();
    const u = await televerser(S, B);
    for (const [kind, url] of [['cover', u.cover], ['avatar', u.avatar], ['voice', u.voix]] as const) {
      expect(url.startsWith(`${BASE}/media/storefronts/${B.id}/${kind}/`), `${kind}: ${url}`).toBe(true);
    }
    const vue = (await page(B)).json as { cover: { status: string; url?: string }; avatar: { mode: string; url?: string }; productNotes: Record<string, { url: string }> };
    expect(vue.cover).toMatchObject({ status: 'live', url: u.cover });
    expect(vue.avatar).toMatchObject({ mode: 'photo', url: u.avatar });
    expect(vue.productNotes[PID]?.url).toBe(u.voix);
    // R2 holds the three new objects, under the keys the page names
    const nouvelles = (await cles()).filter((k) => !r2Avant.includes(k));
    expect(nouvelles.sort()).toEqual([u.cover, u.avatar, u.voix].map((x) => decodeURI(x.slice(`${BASE}/media/`.length))).sort());
    // and the address the page names is one this service serves
    const photo = await mf.dispatchFetch(u.cover);
    expect(photo.status).toBe(200);
    expect(new Uint8Array(await photo.arrayBuffer()).slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  });

  it('a foreign address already in a stored shop is not served: the page shows its no-photo state and the note is gone', async () => {
    // Her shop holds the three uploads from the test above; the stopped store is
    // then rewritten so all three name another host, as a shop stored before
    // this rule could.
    const avant = (await page(B)).json as { cover: { status: string } };
    expect(avant.cover.status, 'setup: the cover uploaded above').toBe('live');
    await arreter(mf);
    const r = reecrire(dir, B.id, HOTE_PROPRE, HOTE_ETRANGER);
    expect(r.trouve, 'setup: the cover, the avatar and the note named this service').toBeGreaterThanOrEqual(3);
    expect(r.pose, 'setup: the rewrite is in the store').toBe(r.trouve);
    mf = monde(dir);

    const lu = await livre(B.id);
    expect(lu, 'setup: the stored shop now names another host').toContain(ETRANGER);
    const vue = await page(B);
    expect(vue.status).toBe(200);
    expect(vue.text, 'no buyer phone is sent to another host').not.toContain(HOTE_ETRANGER);
    const v = vue.json as { cover: unknown; avatar: unknown; productNotes: Record<string, unknown> };
    expect(v.cover).toEqual({ status: 'none' });
    expect(v.avatar).toEqual({ mode: 'monogram' });
    expect(v.productNotes).toEqual({});
  }, 60_000);
});
