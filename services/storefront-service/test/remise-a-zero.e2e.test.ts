import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Miniflare } from 'miniflare';
import { unstable_readConfig } from 'wrangler';
import { afterAll, describe, expect, it } from 'vitest';
import { MOT_DE_PASSE, OPS_SECRET, cleC, boutiqueDe, seance, type Seance } from './seance';
import { estEntretienDispatch } from '../worker/dispatch-index-do';
import { estEntretienFlux } from '../worker/reseller-feed-do';

/**
 * ═══ REMISE-A-ZERO — THE FRESH START (founder's card, 2026-12-10 16:43 UTC:
 *     « All three apps and the fund desk ») ═══
 *
 * The real combined Worker under Miniflare, every one of the thirteen books
 * bound as SQLite exactly as wrangler.toml declares it, and the R2 photo
 * store. Nothing of the Worker is stubbed; only Boutik+'s OFFER service is
 * stood in (the supply read and the fulfillment notices, the shapes
 * gains-verite.e2e certifies).
 *
 * « Gone » is asked of the ledger twice over: the service's own reads (her
 * shop's public page, the founder's dispatch and dead-letter reads, a list's
 * public page, a grouped payment, both account logins, the order's own
 * audit) and, for EVERY object of EVERY book, its own storage file on disk —
 * the same SQLite file the object reads and writes. MEASURED ON THIS
 * MINIFLARE: `deleteAll()` drops the object's tables, so an emptied object's
 * file holds no `_cf_KV` table at all; `getCurrentBookmark()` answers the
 * zero bookmark; `abort()` makes the caller's stub call reject with the
 * reason and `durableObjectReset`.
 *
 * Every book is written through the service's own routes: a reseller signs
 * up and is seated (COMPTES), opens and publishes her shop (STOREFRONT), puts
 * an article on it (LISTING), a buyer quotes, reserves, orders and pays
 * (CHECKOUT, ORDER, ATTRIBUTION_LOCK, DISPATCH, and RESELLER once confirmed),
 * a second buyer's order is refused at her door by Séra and recorded by the
 * founder (LADDER), a poison webhook body is parked (DLQ), a list is made
 * (WISHLIST), two articles are paid as one panier (PAYMENT_GROUP), and a
 * buyer opens her account (COMPTES_CLIENTES).
 */

const SCRIPT = 'dist/worker/worker.mjs';
const DRIVER = join(import.meta.dirname, '../../../scripts/remise-a-zero.mjs');
const WORKFLOW = join(import.meta.dirname, '../../../.github/workflows/remise-a-zero.yml');
const LIMITE = 120_000;
const T0 = '2026-12-10T08:00:00.000Z';
const ZERO = '00000000-00000000-00000000-00000000000000000000000000000000';

/** The door's one key of one run. Dashed, so no key-shaped literal is ever committed. */
const CLE = 'test-remise-a-zero-cle-rz01';
/** Every other key this Worker knows, each bound with its own value: none opens the door. */
const AUTRES_CLES: Record<string, string> = {
  REMISE_A_ZERO_CLE_NEXT: 'test-remise-a-zero-jumelle-rz01',
  RESTAURATION_CLE: 'test-restauration-cle-rz01',
  CHECKOUT_OPS_SECRET: OPS_SECRET,
  PAYMENT_WEBHOOK_SECRET: 'test-payment-webhook-secret-rz01',
  SANDBOX_CONFIRM_SECRET: 'test-sandbox-confirm-secret-rz01',
  PROGRESS_WRITE_SECRET: 'test-progress-write-secret-rz01',
  FULFILLMENT_WRITE_SECRET: 'test-fulfillment-write-secret-rz01',
};
const signe = { 'X-Payment-Webhook-Key': AUTRES_CLES['PAYMENT_WEBHOOK_SECRET']!, 'Content-Type': 'application/json' };
const progres = { Authorization: `Bearer ${AUTRES_CLES['PROGRESS_WRITE_SECRET']!}`, 'Content-Type': 'application/json' };
const empreinte = (classe: string, id: string): string => createHash('sha256').update(`${classe}:${id}`, 'utf8').digest('hex');

/* ─────────────────── what wrangler.toml declares, read from the file ─────────────────── */

const cfg = unstable_readConfig({ config: 'wrangler.toml' });
const SQLITE = new Set((cfg.migrations ?? []).flatMap((m) => m.new_sqlite_classes ?? []));
const LIAISONS = cfg.durable_objects.bindings.filter((b) => SQLITE.has(b.class_name));
const DECLARES: Record<string, string> = Object.fromEntries(LIAISONS.map((b) => [b.name, b.class_name]));
const DURABLES = Object.fromEntries(LIAISONS.map((b) => [b.name, { className: b.class_name, useSQLite: true }]));

/** Door-eligible (verified tier, inspectable category), as gains-verite.e2e. */
const PV = 'pv-rz-1';
const SUPPLY = {
  productVersionId: PV, offerVersion: 'ov-rz-1', basePrice: 10_000, resellerCommission: 1_000, available: 50,
  productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
};

/* ─────────────────────────────── the harness ─────────────────────────────── */

interface Monde {
  readonly mf: Miniflare;
  readonly dir: string;
}
const ouverts: Monde[] = [];
const serveurs: Server[] = [];
afterAll(async () => {
  for (const s of serveurs) s.close();
  for (const m of ouverts.splice(0)) {
    await m.mf.dispose().catch(() => undefined);
    rmSync(m.dir, { recursive: true, force: true });
  }
}, LIMITE);

function monde(cles: Record<string, string> = { REMISE_A_ZERO_CLE: CLE, ...AUTRES_CLES }): Monde {
  const dir = mkdtempSync(join(tmpdir(), 'remise-a-zero-'));
  const mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: DURABLES,
    durableObjectsPersist: dir,
    r2Buckets: ['BUCKET'],
    r2Persist: join(dir, 'r2'),
    // This service's own media origin, as the deployed [vars] value carries it: an upload is pointed only at an absolute address.
    bindings: { ...cles, MEDIA_PUBLIC_BASE: 'https://storefront-service.example.workers.dev' },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path.startsWith('/fulfillment/')) return Response.json({ ok: true, status: 'registered' });
        const single = /^\/supply-projection\/([^/]+)$/.exec(path);
        if (single !== null && decodeURIComponent(single[1]!) === PV) return Response.json({ version: 1, asOf: new Date().toISOString(), value: SUPPLY });
        return Response.json({ status: 'not_found' }, { status: 404 });
      },
    },
  });
  const m = { mf, dir };
  ouverts.push(m);
  return m;
}

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}
interface Reponse { status: number; text: string; json: Record<string, unknown> }
async function appel(m: Monde, methode: string, chemin: string, entetes: Record<string, string> = {}, corps?: unknown): Promise<Reponse> {
  const res = await m.mf.dispatchFetch(`http://c${chemin}`, {
    method: methode,
    headers: entetes,
    ...(corps !== undefined ? { body: typeof corps === 'string' ? corps : JSON.stringify(corps) } : {}),
  });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
const poste = (m: Monde, chemin: string, corps: unknown, entetes: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  appel(m, 'POST', chemin, entetes, corps);
const porte = (m: Monde, corps: unknown, cle: string | null = CLE): Promise<Reponse> =>
  appel(m, 'POST', '/ops/remise-a-zero', { 'Content-Type': 'application/json', ...(cle !== null ? { Authorization: `Bearer ${cle}` } : {}) }, corps);
const vu = (r: Reponse): string => `${r.status} ${r.text}`;
const REFUS = '401 {"error":"unauthorized"}';
const INTROUVABLE = '404 {"ok":false,"raison":"introuvable"}';
const invalide = (champ: string): string => `400 ${JSON.stringify({ ok: false, raison: 'champ_invalide', champ })}`;

/* ─────────────────── the books on disk: the objects' own storage files ─────────────────── */

/** Every object of every book miniflare holds, by binding: its id and whether its storage holds a row. */
function objets(dir: string): Record<string, { id: string; tient: boolean }[]> {
  const out: Record<string, { id: string; tient: boolean }[]> = {};
  for (const [liaison, classe] of Object.entries(DECLARES)) {
    const d = join(dir, `-${classe}`);
    out[liaison] = [];
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)) {
      const m = /^([0-9a-f]{64})\.sqlite$/.exec(f);
      if (m === null) continue;
      const db = new DatabaseSync(join(d, f), { readOnly: true });
      try {
        const table = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = '_cf_KV'").get() as { n: number };
        const lignes = table.n === 0 ? 0 : (db.prepare('SELECT count(*) AS n FROM _cf_KV').get() as { n: number }).n;
        out[liaison]!.push({ id: m[1]!, tient: lignes > 0 });
      } finally {
        db.close();
      }
    }
  }
  return out;
}
const tenus = (dir: string): Record<string, number> =>
  Object.fromEntries(Object.entries(objets(dir)).map(([l, os]) => [l, os.filter((o) => o.tient).length]));

/* ─────────────────── every book written through the service's own routes ─────────────────── */

interface Peuple {
  readonly S: Seance;
  readonly slug: string;
  readonly orderId: string;
  readonly groupId: string;
  readonly liste: string;
  readonly telephoneCliente: string;
  readonly photo: string;
}

let rk = 0;
const freshKey = (): string => `rk-rz-${String((rk += 1)).padStart(4, '0')}-${'r'.repeat(10)}`;

async function attendre(cond: () => Promise<boolean>, quoi: string): Promise<void> {
  const fin = Date.now() + 30_000;
  while (!(await cond())) {
    if (Date.now() > fin) throw new Error(`setup: ${quoi} never came`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function peupler(m: Monde): Promise<Peuple> {
  const S = await seance(m.mf, 'rz');
  const B = boutiqueDe(S, 'REMISE');
  const ok = (r: Reponse, quoi: string, attendu = 200): Reponse => {
    if (r.status !== attendu) throw new Error(`setup: ${quoi} ${r.status} ${r.text}`);
    return r;
  };
  ok(await poste(m, '/storefronts', {
    commandId: 'cmd-rz-create', id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique Qxremise', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-rz', at: T0,
  }, S.bearer), 'storefront');
  ok(await poste(m, `/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-rz' }, S.bearer), 'publish');
  const pub = await poste(m, '/listings', {
    commandId: 'cmd-rz-listing', listingId: `lst-${B.id}-${PV}`, storefrontId: B.id, resellerId: S.accountId,
    productVersionId: PV, offerVersion: 'ov-rz-1', markup: 1_500, correlationId: 'corr-rz', at: T0,
  }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);

  const devis = async (): Promise<{ quoteId: string; amountPaidAtCheckout: number }> => {
    const q = await poste(m, '/checkout/quote', {
      slug: B.slug, pid: PV, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou', attributionResellerId: S.accountId, requestKey: freshKey(),
    });
    if (typeof q.json['quoteId'] !== 'string') throw new Error(`setup: quote ${q.status} ${q.text}`);
    return q.json as { quoteId: string; amountPaidAtCheckout: number };
  };
  const reserver = async (quoteId: string, holderRef: string, n: string) =>
    ok(await poste(m, `/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: `cmd-rz-reserve-${n}`, holderRef }), 'reserve');
  const contact = (phone: string) => ({ phone, quartier: 'Gounghin', repere: 'en face de la pharmacie' });
  const confirmation = (id: string, legKey: string, amount: number) => ({
    name: 'payment.checkout_leg_confirmed.v1',
    envelope: { command_id: `whk-${id}`, correlation_id: `corr-${id}`, aggregateVersion: 1, actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1' },
    payload: { provider: 'sandbox-provider', payment_attempt_id: legKey, collectRef: `collect-${id}`, amount, fee: 0, status: 'held', order_id: id, redelivery: false },
  });

  // A paid order: the quote, its reservation, the order, its lock, the dispatch row, her sale.
  const qa = await devis();
  await reserver(qa.quoteId, 'holder-rz-a', 'a');
  ok(await poste(m, '/checkout/order', { quoteId: qa.quoteId, holderRef: 'holder-rz-a', commandId: 'cmd-rz-order-a', contact: contact('76 00 99 88') }), 'order');
  const orderId = `ord-${qa.quoteId}`;
  const legA = await appel(m, 'GET', `/checkout/webhook/leg-key/${encodeURIComponent(orderId)}?leg=checkout`, signe);
  if (typeof legA.json['legKey'] !== 'string') throw new Error(`setup: leg key ${legA.status} ${legA.text}`);
  ok(await poste(m, '/checkout/webhook/payment', confirmation(orderId, legA.json['legKey'], qa.amountPaidAtCheckout), signe), 'webhook');
  await attendre(async () => {
    const r = await appel(m, 'GET', '/reseller/ventes', { Authorization: `Bearer ${S.session}` });
    return Array.isArray(r.json['ventes']) && (r.json['ventes'] as unknown[]).length > 0;
  }, 'her confirmed sale');

  // A second buyer's order, refused at her door by Séra, recorded by the founder: her ladder.
  const qb = await devis();
  await reserver(qb.quoteId, 'holder-rz-b', 'b');
  ok(await poste(m, '/checkout/order', { quoteId: qb.quoteId, holderRef: 'holder-rz-b', commandId: 'cmd-rz-order-b', contact: contact('70 31 00 05') }), 'order b');
  const orderB = `ord-${qb.quoteId}`;
  ok(await poste(m, '/fulfillment/progress', {
    name: 'delivery.refused.v1',
    envelope: { command_id: `refus-${orderB}`, correlation_id: `corr-${orderB}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1' },
    payload: { order_id: orderB, task_id: `task-${orderB}`, family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true },
  }, progres), 'refused fact');
  ok(await poste(m, `/checkout/dispatch/${encodeURIComponent(orderB)}/refusal`, { reason: 'change_of_mind' }, { ...cleC }), 'refusal');

  // A poison body, parked by the webhook door.
  ok(await poste(m, '/checkout/webhook/payment', '{"name":"payment.checkout_leg_conf', signe), 'poison', 400);

  // A list.
  const l = ok(await poste(m, '/listes', { slug: B.slug, nom: 'Awa', pids: [PV] }), 'liste');
  const liste = String(l.json['token']);

  // Two articles paid as one panier.
  const g1 = await devis();
  const g2 = await devis();
  await reserver(g1.quoteId, 'holder-rz-g', 'g1');
  await reserver(g2.quoteId, 'holder-rz-g', 'g2');
  const g = ok(await poste(m, '/checkout/group', { quoteIds: [g1.quoteId, g2.quoteId], holderRef: 'holder-rz-g', commandId: 'cmd-rz-grp', contact: contact('76 11 22 33') }), 'group');
  const groupId = String(g.json['groupId']);

  // A buyer's own account.
  const telephoneCliente = '70 44 55 66';
  ok(await poste(m, '/buyer/signup', { firstName: 'Awa', lastName: 'Ouédraogo', phone: telephoneCliente, password: MOT_DE_PASSE }), 'buyer signup');

  // Her cover photo, through the upload road.
  const png = new Uint8Array(64);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 1, 0], 0);
  const up = await m.mf.dispatchFetch(`http://c/media/upload?kind=cover&storefrontId=${B.id}`, { method: 'POST', headers: S.octets('image/png'), body: png });
  const photoText = await up.text();
  if (up.status !== 201) throw new Error(`setup: photo ${up.status} ${photoText}`);
  const photo = new URL(String(safeJson(photoText)['url']), 'http://c').pathname;

  return { S, slug: B.slug, orderId, groupId, liste, telephoneCliente, photo };
}

/** What the service's own reads say is there. */
async function lectures(m: Monde, p: Peuple): Promise<Record<string, unknown>> {
  const ordre = await m.mf.getDurableObjectNamespace('ORDER');
  const audit = safeJson(await (await ordre.get(ordre.idFromName(p.orderId)).fetch('https://do/entry/audit')).text());
  const dispatch = await appel(m, 'GET', '/checkout/dispatch', cleC);
  return {
    boutique: (await appel(m, 'GET', `/s/${p.slug}`)).status,
    commande: audit['exists'],
    dispatch: Array.isArray(dispatch.json['orders']) ? (dispatch.json['orders'] as unknown[]).length : dispatch.text,
    dlq: (await appel(m, 'GET', '/checkout/dlq?compte=1', cleC)).json['held'],
    liste: (await appel(m, 'GET', `/listes/${encodeURIComponent(p.liste)}`)).status,
    // The founder's sandbox read of a grouped payment, behind the webhook key.
    groupe: (await appel(m, 'GET', `/checkout/webhook/group/${encodeURIComponent(p.groupId)}`, signe)).status,
    // Her session lives in the account book: gone with it.
    revendeuse: (await poste(m, '/reseller/session', {}, p.S.bearer)).status,
    cliente: (await poste(m, '/buyer/login', { phone: p.telephoneCliente, password: MOT_DE_PASSE })).status,
    photo: (await appel(m, 'GET', p.photo)).status,
  };
}

/* ═══════════════════════════ the list of books ═══════════════════════════ */

describe('the door names exactly the thirteen SQLite books wrangler.toml declares, and so does the workflow', () => {
  it('worker/index.ts’s CLASSES_REMISE == wrangler.toml SQLite bindings == the workflow’s CLASSES', () => {
    expect(LIAISONS).toHaveLength(13);
    const src = readFileSync('worker/index.ts', 'utf8');
    const liste = /const CLASSES_REMISE\b[^=]*=\s*\[([^\]]*)\]/.exec(src);
    expect(liste, 'worker/index.ts declares CLASSES_REMISE').not.toBeNull();
    expect([...liste![1]!.matchAll(/'([A-Z_]+)'/g)].map((x) => x[1]!).sort()).toEqual(Object.keys(DECLARES).sort());
    const m = /CLASSES: '(\{[^']+\})'/.exec(readFileSync(WORKFLOW, 'utf8'));
    expect(m, 'the workflow names its classes').not.toBeNull();
    expect(JSON.parse(m![1]!)).toStrictEqual(DECLARES);
  });
});

/* ═══════════════════════════ the key, the guard, each 400 ═══════════════════════════ */

describe('the door opens only with its own key, and reaches nothing otherwise', () => {
  it('no key, a wrong one, an empty one, its _NEXT name and every other key of the Worker get the one 401; unset, nothing opens it', async () => {
    for (const cles of [{ REMISE_A_ZERO_CLE: CLE, ...AUTRES_CLES }, { ...AUTRES_CLES }, { REMISE_A_ZERO_CLE: '', ...AUTRES_CLES }]) {
      const m = monde(cles);
      const bucket = await m.mf.getR2Bucket('BUCKET');
      await bucket.put('storefronts/sf-0001/cover/photo-temoin.png', new Uint8Array([1, 2, 3]));
      const ns = await m.mf.getDurableObjectNamespace('STOREFRONT');
      const reel = ns.idFromName('sf-0001').toString();
      const presentees: (string | null)[] = [null, 'pas-la-cle', '', ...Object.values(AUTRES_CLES), ...(cles.REMISE_A_ZERO_CLE === CLE ? [] : [CLE])];
      for (const cle of presentees) {
        for (const corps of [
          { classe: 'STOREFRONT', id: reel, action: 'effacer' },
          { classe: 'STOREFRONT', id: reel, action: 'redemarrer' },
          { classe: 'STOREFRONT', id: reel, action: 'lire' },
          { action: 'vider-photos' },
          { action: 'compter-photos' },
        ]) {
          expect(vu(await porte(m, corps, cle)), `${JSON.stringify(Object.keys(cles))} ${String(cle)} ${corps.action}`).toBe(REFUS);
        }
      }
      // The key on another header, or with no Bearer, opens nothing either.
      expect(vu(await appel(m, 'POST', '/ops/remise-a-zero', { Authorization: CLE }, { action: 'vider-photos' }))).toBe(REFUS);
      expect(vu(await appel(m, 'POST', '/ops/remise-a-zero', { 'X-Payment-Webhook-Key': CLE }, { action: 'vider-photos' }))).toBe(REFUS);
      // Nothing was reached: no object was ever made, and the photo is still there.
      expect(Object.values(objets(m.dir)).flat()).toEqual([]);
      expect((await bucket.list()).objects.map((o) => o.key)).toEqual(['storefronts/sf-0001/cover/photo-temoin.png']);
    }
  }, LIMITE);

  it('from outside, any path holding /__remise-a-zero/ is a 404 before every key and route, and no object is reached', async () => {
    const m = monde();
    const S = await seance(m.mf, 'rzg');
    const avant = objets(m.dir);
    const vers = [
      '/__remise-a-zero/effacer',
      '/__remise-a-zero/redemarrer',
      '/storefronts/__remise-a-zero/effacer',
      `/storefronts/sf-${S.accountId.slice(3)}/__remise-a-zero/effacer`,
      '/storefronts/%2E%2E/__remise-a-zero/effacer',
      '/__remise-a-zero%2Feffacer',
      `/storefronts/${encodeURIComponent('/__remise-a-zero/effacer')}`,
      '/s/%FF/%2F__remise-a-zero%2Feffacer',
      '/checkout/order/__remise-a-zero/suivi',
      '/checkout/dlq/__remise-a-zero/effacer',
      '/listes/__remise-a-zero/effacer',
      '/buyer/__remise-a-zero/effacer',
      '/reseller/__remise-a-zero/effacer',
      '/ops/__remise-a-zero/effacer',
      '/ops/remise-a-zero/__remise-a-zero/effacer',
    ];
    const cles: Record<string, string>[] = [
      {},
      { Authorization: `Bearer ${CLE}` },
      { ...S.bearer },
      ...Object.values(AUTRES_CLES).map((c) => ({ Authorization: `Bearer ${c}` })),
      { 'X-Payment-Webhook-Key': AUTRES_CLES['PAYMENT_WEBHOOK_SECRET']! },
    ];
    for (const chemin of vers) {
      for (const entetes of cles) {
        expect(vu(await appel(m, 'POST', chemin, { 'Content-Type': 'application/json', ...entetes }, {})), `${chemin} ${JSON.stringify(entetes)}`).toBe(INTROUVABLE);
      }
    }
    expect(objets(m.dir)).toEqual(avant);
    // Her account book still answers her: nothing under the prefix reached it.
    expect((await poste(m, '/reseller/session', {}, S.bearer)).status).toBe(200);
  }, LIMITE);

  it('only POST is the door, and each wrong field is a 400 that names it before any object is touched', async () => {
    const m = monde();
    const ns = await m.mf.getDurableObjectNamespace('ORDER');
    const reel = ns.idFromName('ord-x').toString();
    for (const methode of ['GET', 'PUT', 'DELETE']) {
      const r = await appel(m, methode, '/ops/remise-a-zero', { Authorization: `Bearer ${CLE}` });
      expect(vu(r), methode).toBe('405 {"ok":false,"raison":"methode_refusee"}');
    }
    for (const corps of ['pas du json', '[]', 'null', '42', '']) {
      expect(vu(await porte(m, corps)), corps).toBe('400 {"ok":false,"raison":"corps_invalide"}');
    }
    expect(vu(await porte(m, {}))).toBe(invalide('classe'));
    for (const classe of ['order', 'BUCKET', 'OFFER', 'MEDIA', 'constructor', '__proto__', '', 42]) {
      expect(vu(await porte(m, { classe, id: reel, action: 'effacer' })), String(classe)).toBe(invalide('classe'));
    }
    for (const id of [undefined, '', 'ord-x', reel.toUpperCase(), `${reel}0`, reel.slice(1), 42]) {
      expect(vu(await porte(m, { classe: 'ORDER', id, action: 'effacer' })), String(id)).toBe(invalide('id'));
    }
    // 64 hex this namespace never made, and another book's id: the runtime refuses the id itself.
    expect(vu(await porte(m, { classe: 'ORDER', id: 'f'.repeat(64), action: 'effacer' }))).toBe(invalide('id'));
    const autre = (await m.mf.getDurableObjectNamespace('CHECKOUT')).idFromName('q-x').toString();
    expect(vu(await porte(m, { classe: 'ORDER', id: autre, action: 'effacer' }))).toBe(invalide('id'));
    for (const action of [undefined, '', 'restaurer', 'EFFACER', 'regarder', 42]) {
      expect(vu(await porte(m, { classe: 'ORDER', id: reel, action })), String(action)).toBe(invalide('action'));
    }
    expect(vu(await porte(m, { classe: 'ORDER', id: reel, action: 'effacer', nom: 'x' }))).toBe('400 {"ok":false,"raison":"champ_inconnu","champ":"nom"}');
    expect(vu(await porte(m, { action: 'vider-photos', curseur: 'x' }))).toBe('400 {"ok":false,"raison":"champ_inconnu","champ":"curseur"}');
    expect(vu(await porte(m, { action: 'compter-photos', classe: 'ORDER' }))).toBe('400 {"ok":false,"raison":"champ_inconnu","champ":"classe"}');
    for (const curseur of ['', 42, null, 'x'.repeat(1025)]) {
      expect(vu(await porte(m, { action: 'compter-photos', curseur })), String(curseur).slice(0, 8)).toBe(invalide('curseur'));
    }
    expect(Object.values(objets(m.dir)).flat(), 'no refused call reached an object').toEqual([]);
  }, LIMITE);
});

describe('the door writes one line: its route, its classe, its action, its fingerprint and its status — never the id, never the key', () => {
  it('an emptied object, a refused id, a refused key and a photo count each say what they may', async () => {
    const recus: string[] = [];
    const dir = mkdtempSync(join(tmpdir(), 'remise-a-zero-log-'));
    const mf = new Miniflare({
      modules: true, scriptPath: SCRIPT, durableObjects: DURABLES, durableObjectsPersist: dir, r2Buckets: ['BUCKET'],
      bindings: { REMISE_A_ZERO_CLE: CLE }, structuredWorkerdLogs: true,
      handleStructuredLogs: ({ message }: { message: string }) => { recus.push(message); },
    });
    ouverts.push({ mf, dir });
    const m = { mf, dir };
    const ns = await mf.getDurableObjectNamespace('DLQ');
    const id = ns.idFromName('dlq-log').toString();
    const ligne = async (corps: unknown, cle: string, cid: string): Promise<Record<string, unknown>> => {
      await appel(m, 'POST', '/ops/remise-a-zero', { 'Content-Type': 'application/json', Authorization: `Bearer ${cle}`, 'x-correlation-id': cid }, corps);
      const fin = Date.now() + 6_000;
      for (;;) {
        const l = recus.map(safeJson).find((x) => x['correlation_id'] === cid);
        if (l !== undefined) return l;
        if (Date.now() > fin) throw new Error(`no line for ${cid}`);
        await new Promise((r) => setTimeout(r, 25));
      }
    };
    const efface = await ligne({ classe: 'DLQ', id, action: 'effacer' }, CLE, 'corr-rz-log-0001');
    expect(efface).toMatchObject({ level: 'info', route: '/ops/remise-a-zero', method: 'POST', status: 200, classe: 'DLQ', action: 'effacer', empreinte: empreinte('DLQ', id) });
    const redemarre = await ligne({ classe: 'DLQ', id, action: 'redemarrer' }, CLE, 'corr-rz-log-0002');
    expect(redemarre).toMatchObject({ status: 202, classe: 'DLQ', action: 'redemarrer', empreinte: empreinte('DLQ', id) });
    const idRefuse = await ligne({ classe: 'DLQ', id: 'f'.repeat(64), action: 'effacer' }, CLE, 'corr-rz-log-0003');
    expect(idRefuse).toMatchObject({ status: 400, classe: 'DLQ' });
    expect(idRefuse).not.toHaveProperty('empreinte');
    const refus = await ligne({ classe: 'DLQ', id, action: 'effacer' }, 'pas-la-cle', 'corr-rz-log-0004');
    expect(refus).toMatchObject({ level: 'warn', status: 401 });
    for (const k of ['classe', 'action', 'empreinte']) expect(refus).not.toHaveProperty(k);
    const photos = await ligne({ action: 'compter-photos' }, CLE, 'corr-rz-log-0005');
    expect(photos).toMatchObject({ status: 200, action: 'compter-photos' });
    for (const l of [efface, redemarre, idRefuse, refus, photos]) {
      expect(Object.keys(l).filter((k) => !['ts', 'level', 'correlation_id', 'service', 'msg', 'route', 'method', 'status', 'durationMs', 'classe', 'action', 'empreinte'].includes(k))).toEqual([]);
    }
    expect(recus.filter((x) => x.includes(id))).toEqual([]);
    expect(recus.filter((x) => x.includes(CLE))).toEqual([]);
  }, LIMITE);
});

/* ═══════════════════════════ effacer + redemarrer, on every book ═══════════════════════════ */

describe('effacer then redemarrer empties a real, written object of EACH of the thirteen books', () => {
  it('every book holds data through its own routes; after the door, every object is empty and the service’s reads say so', async () => {
    const m = monde();
    const p = await peupler(m);
    // Let the paid order's wires settle before the books are emptied.
    await new Promise((r) => setTimeout(r, 1_500));
    const avant = tenus(m.dir);
    for (const liaison of Object.keys(DECLARES)) expect(avant[liaison], `${liaison} holds data before`).toBeGreaterThan(0);
    expect(await lectures(m, p)).toEqual({
      boutique: 200, commande: true, dispatch: 4, dlq: 1, liste: 200, groupe: 200, revendeuse: 200, cliente: 200, photo: 200,
    });

    for (const [liaison, os] of Object.entries(objets(m.dir))) {
      for (const { id } of os) {
        expect(vu(await porte(m, { classe: liaison, id, action: 'effacer' })), `${liaison} effacer`).toBe(
          `200 ${JSON.stringify({ ok: true, efface: true, avant: ZERO, empreinte: empreinte(liaison, id) })}`,
        );
        expect(vu(await porte(m, { classe: liaison, id, action: 'redemarrer' })), `${liaison} redemarrer`).toBe(
          `202 ${JSON.stringify({ ok: true, redemarre: true, empreinte: empreinte(liaison, id) })}`,
        );
      }
    }
    // The photo store, emptied on the same door.
    expect(vu(await porte(m, { action: 'vider-photos' }))).toBe('200 {"ok":true,"nombre":1,"reste":false}');

    // Asked of the books themselves: no object of any book holds a row.
    expect(tenus(m.dir)).toEqual(Object.fromEntries(Object.keys(DECLARES).map((l) => [l, 0])));
    // And of the service's own reads.
    expect(await lectures(m, p)).toEqual({
      boutique: 404, commande: false, dispatch: 0, dlq: 0, liste: 404, groupe: 404, revendeuse: 401, cliente: 401, photo: 404,
    });
    // A fresh book takes a new reseller as its first.
    const nouvelle = await seance(m.mf, 'rzn');
    expect(nouvelle.accountId).toMatch(/^rs-\d{4}$/);
  }, LIMITE);
});

describe('lire says, as counts only, what an object holds, and changes nothing', () => {
  it('every written book answers its entries; after the erase and the service’s own reads, every object holds nothing or only its own housekeeping', async () => {
    const m = monde();
    const p = await peupler(m);
    await new Promise((r) => setTimeout(r, 1_500));
    const avant = tenus(m.dir);
    const lireTout = async (): Promise<Record<string, { entrees: number; entretien: number; plus: boolean }>> => {
      const out: Record<string, { entrees: number; entretien: number; plus: boolean }> = {};
      for (const [liaison, os] of Object.entries(objets(m.dir))) {
        out[liaison] = { entrees: 0, entretien: 0, plus: false };
        for (const { id } of os) {
          const r = await porte(m, { classe: liaison, id, action: 'lire' });
          expect(r.status, `${liaison} lire ${r.text}`).toBe(200);
          expect(Object.keys(r.json).sort()).toEqual(['alarme', 'cles', 'empreinte', 'entretien', 'lu', 'ok', 'plus']);
          expect(r.json).toMatchObject({ ok: true, lu: true, empreinte: empreinte(liaison, id) });
          // Counts and the fingerprint only: no key name ever leaves the Worker.
          expect(Object.values(r.json).filter((v) => typeof v === 'string')).toEqual([empreinte(liaison, id)]);
          out[liaison]!.entrees += (r.json['cles'] as number) - (r.json['entretien'] as number);
          out[liaison]!.entretien += r.json['entretien'] as number;
          out[liaison]!.plus ||= r.json['plus'] === true;
        }
      }
      return out;
    };

    const plein = await lireTout();
    for (const liaison of Object.keys(DECLARES)) expect(plein[liaison]!.entrees, `${liaison} holds entries`).toBeGreaterThan(0);
    expect(tenus(m.dir), 'lire changed nothing').toEqual(avant);
    // Asked again, every book answers the same counts: the first read added and removed nothing.
    expect(await lireTout()).toEqual(plein);

    for (const [liaison, os] of Object.entries(objets(m.dir))) {
      for (const { id } of os) {
        expect((await porte(m, { classe: liaison, id, action: 'effacer' })).status).toBe(200);
        expect((await porte(m, { classe: liaison, id, action: 'redemarrer' })).status).toBe(202);
      }
    }
    expect((await porte(m, { action: 'vider-photos' })).status).toBe(200);
    // The live books were read after the erase (her app, the console, the buyer site): the same reads here.
    expect(await lectures(m, p)).toEqual({
      boutique: 404, commande: false, dispatch: 0, dlq: 0, liste: 404, groupe: 404, revendeuse: 401, cliente: 401, photo: 404,
    });
    const vide = await lireTout();
    for (const liaison of Object.keys(DECLARES)) {
      // One read writes, by design: a buyer's login try on the emptied book is counted against her number
      // (the wrong-try limit). That is the only entry the reads leave; every other book holds nothing or its housekeeping.
      const attendues = liaison === 'COMPTES_CLIENTES' ? 1 : 0;
      expect(vide[liaison], `${liaison}: nothing but its own housekeeping`).toEqual({ entrees: attendues, entretien: vide[liaison]!.entretien, plus: false });
    }
    // Waking the emptied reseller feed (the read wakes it too) lets it write its own notes again, as on the live list.
    expect(vide['RESELLER']!.entretien, 'the woken reseller feed wrote its housekeeping notes').toBeGreaterThan(0);
  }, LIMITE);

  it('the housekeeping rules name only the two indexes’ own notes, never an order, a sale or a code', () => {
    for (const cle of ['rangement:parDate', 'reveil-adresses', 'reveil-adresses-version']) expect(estEntretienDispatch(cle), cle).toBe(true);
    for (const cle of ['dispatch:ord-1', 'parDate:2026-12-11:ord-1', 'rangement:', 'reveil-adresses:x', 'row:x']) expect(estEntretienDispatch(cle), cle).toBe(false);
    for (const cle of ['purge:codes-retires', 'rattrapage:livrees', 'rangement:ventes']) expect(estEntretienFlux(cle), cle).toBe(true);
    for (const cle of ['row:x', 'livree:x', 'livrees:x', 'vente:x', 'codehash:x', 'resellercode:x', 'rangement:parDate', 'purge:', 'rattrapage:livrees:x'])
      expect(estEntretienFlux(cle), cle).toBe(false);
  });
});

/* ═══════════════════════════ the photo store ═══════════════════════════ */

describe('the photo store is counted and emptied over the whole bucket, one page of 1000 at a time', () => {
  it('compter pages with a cursor and changes nothing; vider deletes every key, whatever its prefix, and says when more remain', async () => {
    const m = monde();
    const bucket = await m.mf.getR2Bucket('BUCKET');
    const cles = [
      ...Array.from({ length: 1003 }, (_, i) => `storefronts/sf-${String(i).padStart(4, '0')}/cover/p.png`),
      'corbeille/storefronts/sf-0001/cover/ancienne.png',
      'voice/sf-0001/note.webm',
    ];
    for (const k of cles) await bucket.put(k, new Uint8Array([1]));

    // MEASURED ON THIS MINIFLARE: a list asked for 1000 keys hands back 100 and a
    // cursor. R2 may answer fewer than the limit too, so the door and the driver
    // follow `curseur` / `reste`, never a page size.
    let total = 0;
    let pages = 0;
    let curseur: unknown;
    do {
      const r = await porte(m, { action: 'compter-photos', ...(curseur !== undefined ? { curseur } : {}) });
      expect(r.status, r.text).toBe(200);
      expect(Object.keys(r.json).sort()).toEqual(r.json['curseur'] === undefined ? ['nombre', 'ok'] : ['curseur', 'nombre', 'ok']);
      expect(r.json['nombre'] as number).toBeLessThanOrEqual(1000);
      total += r.json['nombre'] as number;
      curseur = r.json['curseur'];
      pages += 1;
    } while (curseur !== undefined);
    expect(total).toBe(cles.length);
    expect(pages).toBeGreaterThan(1);
    expect((await bucket.list({ limit: 1000 })).truncated, 'compter changed nothing').toBe(true);

    let efface = 0;
    let reste = true;
    for (let tour = 0; reste; tour += 1) {
      expect(tour, 'the store empties in a bounded number of pages').toBeLessThan(50);
      const r = await porte(m, { action: 'vider-photos' });
      expect(r.status, r.text).toBe(200);
      expect(Object.keys(r.json).sort()).toEqual(['nombre', 'ok', 'reste']);
      efface += r.json['nombre'] as number;
      reste = r.json['reste'] === true;
    }
    expect(efface).toBe(cles.length);
    expect(vu(await porte(m, { action: 'vider-photos' })), 'emptying again is safe').toBe('200 {"ok":true,"nombre":0,"reste":false}');
    expect((await bucket.list()).objects).toEqual([]);
    expect(vu(await porte(m, { action: 'compter-photos' }))).toBe('200 {"ok":true,"nombre":0}');
  }, LIMITE);
});

/* ═══════════════════════════ end to end: the workflow's own driver ═══════════════════════════ */

/**
 * Cloudflare's three reads, played by a local stand-in. ITS BOUNDS: it answers
 * only the three reads the driver makes, in the shapes Cloudflare documents
 * (`success`, `result`, and `result_info.cursor` for the object list, paged one
 * object a page so the cursor road is walked), it lists exactly the objects
 * miniflare holds on disk for each class, and says an object « holds data »
 * exactly when its own storage file holds a row. It never claims anything
 * about Cloudflare's timing (its count can lag; the driver says so).
 */
async function standIn(m: Monde, figee = false): Promise<{ url: string; lectures: string[] }> {
  const etat = { url: '', lectures: [] as string[] };
  const NS = Object.entries(DECLARES).map(([liaison, classe]) => ({ liaison, classe, id: `ns-${liaison.toLowerCase()}` }));
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    etat.lectures.push(u.pathname);
    const envoyer = (b: unknown, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(b));
    };
    if (req.headers.authorization !== 'Bearer cf-token') return envoyer({ success: false, errors: [{ code: 10000 }] }, 403);
    if (u.pathname === '/accounts') return envoyer({ success: true, result: [{ id: 'acct0' }] });
    if (u.pathname === '/accounts/acct0/workers/durable_objects/namespaces') {
      return envoyer({
        success: true,
        result: [
          ...NS.map((n) => ({ id: n.id, name: `storefront-service_${n.classe}`, script: 'storefront-service', class: n.classe })),
          // Another Worker with a class of the same name: never this run's.
          { id: 'ns-autre', name: 'copie_OrderDO', script: 'storefront-service-exercice', class: 'OrderDO' },
        ],
      });
    }
    const liste = /^\/accounts\/acct0\/workers\/durable_objects\/namespaces\/([^/]+)\/objects$/.exec(u.pathname);
    const n = NS.find((x) => x.id === liste?.[1]);
    if (n !== undefined) {
      const tous = objets(m.dir)[n.liaison] ?? [];
      const at = Number(u.searchParams.get('cursor') ?? '0');
      // Frozen: as the live list behaved for hours on 2026-12-11, still marking every emptied object.
      const page = tous.slice(at, at + 1).map((o) => ({ id: o.id, hasStoredData: figee || o.tient }));
      return envoyer({ success: true, result: page, result_info: { count: page.length, cursor: at + 1 < tous.length ? String(at + 1) : '' } });
    }
    return envoyer({ success: false, errors: [{ code: 7003 }] }, 404);
  });
  serveurs.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  if (addr === null || typeof addr === 'string') throw new Error('no address');
  etat.url = `http://127.0.0.1:${addr.port}`;
  return etat;
}

function conduire(action: string, env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const enfant = spawn(process.execPath, [DRIVER, action], { env: { PATH: process.env.PATH ?? '', ...env } });
    let out = '';
    enfant.stdout.on('data', (c: Buffer) => (out += c.toString()));
    enfant.stderr.on('data', (c: Buffer) => (out += c.toString()));
    enfant.on('close', (code) => resolve({ code: code ?? -1, out }));
  });
}

describe('end to end: the workflow’s driver empties every live book and the photo store through the door', () => {
  it('compter changes nothing; effacer empties every book and every photo and counts them empty; a second effacer is safe', async () => {
    const m = monde();
    const p = await peupler(m);
    await new Promise((r) => setTimeout(r, 1_500));
    const stand = await standIn(m);
    const url = (await m.mf.ready).toString().replace(/\/$/, '');
    const classes = /CLASSES: '(\{[^']+\})'/.exec(readFileSync(WORKFLOW, 'utf8'))![1]!;
    const env = { CLOUDFLARE_API_TOKEN: 'cf-token', CF_API_BASE: stand.url, WORKER_SCRIPT: 'storefront-service', CLASSES: classes, PHOTOS: '1', BASE: url, CLE };
    const avant = tenus(m.dir);

    const compter = await conduire('compter', env);
    expect(compter.code, compter.out).toBe(0);
    for (const liaison of Object.keys(DECLARES)) {
      expect(compter.out).toMatch(new RegExp(`storefront-service · ${liaison} before: \\d+ objects, ${avant[liaison]} holding data`));
      expect(avant[liaison]).toBeGreaterThan(0);
    }
    expect(compter.out).toContain('storefront-service · photos before: 1');
    expect(tenus(m.dir), 'compter changed nothing').toEqual(avant);
    expect((await appel(m, 'GET', p.photo)).status).toBe(200);

    const effacer = await conduire('effacer', env);
    expect(effacer.code, effacer.out).toBe(0);
    for (const liaison of Object.keys(DECLARES)) {
      expect(effacer.out).toMatch(new RegExp(`storefront-service · ${liaison}: (\\d+) of \\1 objects emptied and restarted`));
      expect(effacer.out).toMatch(new RegExp(`storefront-service · ${liaison} after: \\d+ objects, 0 holding data`));
    }
    expect(effacer.out).toContain('storefront-service · photos erased: 1');
    expect(effacer.out).toContain('storefront-service · photos after: 0');
    expect(effacer.out).toContain('storefront-service: empty.');
    for (const os of Object.values(objets(m.dir))) for (const o of os) expect(effacer.out, 'no object id is printed').not.toContain(o.id);
    // Asked of the books and the service, not of the driver.
    expect(tenus(m.dir)).toEqual(Object.fromEntries(Object.keys(DECLARES).map((l) => [l, 0])));
    expect(await lectures(m, p)).toEqual({
      boutique: 404, commande: false, dispatch: 0, dlq: 0, liste: 404, groupe: 404, revendeuse: 401, cliente: 401, photo: 404,
    });
    expect(stand.lectures.some((x) => x.includes('ns-autre')), 'the other Worker’s objects were never listed').toBe(false);

    const encore = await conduire('effacer', env);
    expect(encore.code, encore.out).toBe(0);
    expect(tenus(m.dir)).toEqual(Object.fromEntries(Object.keys(DECLARES).map((l) => [l, 0])));
  }, LIMITE);

  it('compter with the run’s key asks every object the list marks: before the erase it says which hold entries and changes nothing; after it, under a list still marking them all, none does', async () => {
    const m = monde();
    const p = await peupler(m);
    await new Promise((r) => setTimeout(r, 1_500));
    const stand = await standIn(m, true);
    const url = (await m.mf.ready).toString().replace(/\/$/, '');
    const classes = /CLASSES: '(\{[^']+\})'/.exec(readFileSync(WORKFLOW, 'utf8'))![1]!;
    const env = { CLOUDFLARE_API_TOKEN: 'cf-token', CF_API_BASE: stand.url, WORKER_SCRIPT: 'storefront-service', CLASSES: classes, PHOTOS: '1', BASE: url, CLE };
    const avant = tenus(m.dir);

    const plein = await conduire('compter', env);
    expect(plein.code, plein.out).toBe(0);
    for (const liaison of Object.keys(DECLARES)) {
      expect(plein.out).toMatch(new RegExp(`storefront-service · ${liaison} asked one by one: of (\\d+) marked, \\d+ hold nothing, \\d+ hold only their own housekeeping, [1-9]\\d* hold entries \\([1-9]\\d* in all\\)`));
    }
    expect(plein.out).toContain('the list marks still hold entries');
    expect(tenus(m.dir), 'compter changed nothing').toEqual(avant);
    for (const os of Object.values(objets(m.dir))) for (const o of os) expect(plein.out, 'no object id is printed').not.toContain(o.id);

    expect((await conduire('effacer', env)).code).toBe(0);
    const vide = await conduire('compter', env);
    expect(vide.code, vide.out).toBe(0);
    for (const liaison of Object.keys(DECLARES)) {
      expect(vide.out).toMatch(new RegExp(`storefront-service · ${liaison} asked one by one: of (\\d+) marked, \\d+ hold nothing, \\d+ hold only their own housekeeping, 0 hold entries \\(0 in all\\)`));
    }
    expect(vide.out).not.toContain('still hold entries');

    // Then a buyer tries to log in on the emptied book: her try is counted, and the next count says so.
    await lectures(m, p);
    const apres = await conduire('compter', env);
    expect(apres.code, apres.out).toBe(0);
    expect(apres.out).toMatch(/storefront-service · COMPTES_CLIENTES asked one by one: of 1 marked, 0 hold nothing, 0 hold only their own housekeeping, 1 hold entries \(1 in all\)/);
    expect(apres.out).toContain('1 object(s) the list marks still hold entries');
  }, LIMITE);

  it('a wrong door key, or a Worker with no such book, stops the run before anything is emptied', async () => {
    const m = monde();
    const S = await seance(m.mf, 'rzs');
    const stand = await standIn(m);
    const url = (await m.mf.ready).toString().replace(/\/$/, '');
    const classes = /CLASSES: '(\{[^']+\})'/.exec(readFileSync(WORKFLOW, 'utf8'))![1]!;
    const env = { CLOUDFLARE_API_TOKEN: 'cf-token', CF_API_BASE: stand.url, WORKER_SCRIPT: 'storefront-service', CLASSES: classes, PHOTOS: '1', BASE: url };

    const mauvaise = await conduire('effacer', { ...env, CLE: AUTRES_CLES['RESTAURATION_CLE']!, ATTENTE_PORTE_MS: '0' });
    expect(mauvaise.code).toBe(1);
    expect(mauvaise.out).toContain('the door still answers 401');

    const absente = await conduire('effacer', { ...env, CLE, WORKER_SCRIPT: 'autre-service' });
    expect(absente.code).toBe(1);
    expect(absente.out).toContain('was found 0 times');

    // Her account is still there: nothing was emptied.
    expect((await poste(m, '/reseller/session', {}, S.bearer)).status).toBe(200);
  }, LIMITE);
});
