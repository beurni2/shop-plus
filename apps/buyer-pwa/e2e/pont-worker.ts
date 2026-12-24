import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page, Route } from '@playwright/test';
import { offerDouble, type PorteBoutik } from '../../../services/storefront-service/test/regle-helpers';

/**
 * ═══ LE PONT — her REAL browser against the REAL storefront Worker ═══
 *
 * The real-ports builds (4175/4176) call `http://127.0.0.1:9099/api/…`. Every
 * other walk answers those calls with scripted bytes; this bridge forwards
 * them, unchanged, to the storefront service's own combined Worker running
 * under Miniflare — the bundle its deploy builds, its Durable Objects, its
 * certified sandbox payment provider. So a walk here drives screen → app port
 * → wire → Worker → ledger, and asks the LEDGER (the order's own audit read)
 * what happened, never the screen alone.
 *
 * NOTHING IS ADDED TO THIS APP'S DEPENDENCIES: Miniflare is loaded from the
 * storefront service's own install, exactly as that service's tests load it.
 * Boutik+ is its certified stand-in (`offerDouble`, regle-helpers.ts), and the
 * walk plays the provider (its signed webhooks), Boutik+'s preparation and
 * Séra's road through the Worker's own doors — never by writing storage.
 *
 * BOUND: the bridge never answers a call itself. It may HOLD an answer the
 * Worker already gave (a stalled socket: the Worker decided, the phone never
 * heard). It forwards the answer's type and cross-origin headers, and
 * translates ONE of them: the read routes allow exactly the published site,
 * and this page is served from 127.0.0.1, so an answer naming the published
 * site is given to the page's own origin. Whether the Worker's cross-origin
 * rule is right is the service's own tests' to prove, never this walk's.
 *
 * The sandbox provider's misbehaviour is reachable only through its own
 * certified knobs (`PAYMENT_SANDBOX_BEHAVIOR`, the same ones the service's e2e
 * tests set): between two steps a walk may change them, and the Worker starts
 * again with every stored object kept, as a release does.
 */

const SERVICE = fileURLToPath(new URL('../../../services/storefront-service/', import.meta.url));
const exiger = createRequire(`${SERVICE}package.json`);

const PREFIXE = 'http://127.0.0.1:9099/api';
/** The one origin the Worker's read routes allow (`CORS_READ_ORIGIN`, storefront-service src/index.ts). */
const SITE_PUBLIE = 'https://shop-plus.pages.dev';
const WEBHOOK = 'test-payment-webhook-secret-pont1';
const OPS = 'test-checkout-ops-secret-pont1';
const PROGRES = 'test-progress-write-secret-pont1';
const INTAKE = 'test-intake-secret-pont1';
const MDP = 'grain-de-nere-77';

interface ReponseMF {
  readonly status: number;
  readonly headers: { forEach(cb: (value: string, key: string) => void): void };
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}
interface MF {
  readonly ready: Promise<URL>;
  dispatchFetch(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array }): Promise<ReponseMF>;
  getDurableObjectNamespace(name: string): Promise<{
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(url: string): Promise<ReponseMF> };
  }>;
  setOptions(o: Record<string, unknown>): Promise<void>;
  dispose(): Promise<void>;
}

export interface Article {
  readonly pv: string;
  readonly nom: string;
  readonly prix: number;
  /** Articles naming the same supplier travel in one package (Boutik+'s grouping answer; ids only ever leave). */
  readonly fournisseur?: string;
}

/** What the order's own audit read says — the ledger a walk asks. */
export interface Registre {
  readonly state?: string;
  readonly doorLeg?: string;
  readonly doorAttempts?: unknown[];
  readonly legKeys?: Record<string, string>;
  readonly escrow?: unknown;
}

export interface Pont {
  /** The shop the walk buys from, on the Worker. */
  readonly slug: string;
  /** Every call the browser made through the bridge, in order. */
  readonly appels: { method: string; path: string; status: number; json: Record<string, unknown>; corps: Record<string, unknown> }[];
  /** Route the page's service calls to the Worker. `retenir` holds the answer to matching calls (`corps`: what was posted). */
  brancher(page: Page, retenir?: (method: string, path: string, corps: Record<string, unknown>) => boolean): Promise<void>;
  /** Let every held answer go (a held answer otherwise waits for the end of the walk). */
  relacher(): void;
  /** The orders the browser created (single orders), in order. */
  commandes(): string[];
  /** The panier payments the browser created, in order. */
  paiements(): string[];
  registre(orderId: string): Promise<Registre>;
  /** The provider confirms a leg, through the Worker's own signed webhook door. */
  confirmer(orderId: string, leg: 'checkout' | 'door', montant: number): Promise<number>;
  /** The same, for a panier payment or a package's door collection: its key comes from the Worker's signed leg-key read. */
  confirmerCle(id: string, leg: 'checkout' | 'door', montant: number): Promise<number>;
  /** The rider records, through the Worker's progress door, that she gave this article back at the door. */
  rendre(orderId: string): Promise<void>;
  /** The provider confirms every refund the Worker asked for on this order (its signed refund-key read, then the refund webhook). */
  rembourser(orderId: string): Promise<void>;
  /** Boutik+ accepts and prepares, Séra leaves and arrives — through the Worker's own doors. */
  jusquALaPorteDe(orderId: string): Promise<void>;
  /** The sandbox provider behaves so from now on (its certified knobs; `{}` is the well-behaved provider). */
  paiement(comportement: Record<string, unknown>): Promise<void>;
  /** The shop's reseller reads her sales through the Worker's own door, under her own session: the order ids it lists. */
  ventes(): Promise<string[]>;
  /** The list of orders the founder's console reads and searches, through the Worker's own door, under his key. */
  bureau(): Promise<{ orderId: string; state: string; article: string }[]>;
  /** The shop's reseller changes her marge on this article, through the Worker's own door, as her app does: the same publish, under a command of its own. */
  changerLaMarge(pv: string, marge: number): Promise<void>;
  /** The founder presses (or lifts) his stop button for new orders, through the Worker's own door. */
  arreterLesCommandes(stopped: boolean): Promise<void>;
  /** The built site in `dossier` on an address of its own, its function (`_worker.js`) in front as on the host, joined to this Worker. */
  ouvrirLeSite(dossier: string): Promise<string>;
  fermer(): Promise<void>;
}

const sur = (t: string): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(t);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

export async function ouvrirPont(articles: readonly Article[]): Promise<Pont> {
  execFileSync('pnpm', ['run', 'bundle:worker:combined'], { cwd: SERVICE, stdio: 'ignore' });
  const { Miniflare } = exiger('miniflare') as { Miniflare: new (o: Record<string, unknown>) => MF };
  const porte: PorteBoutik = {
    supplier: false, refusals: 0, holds: new Map(), holdCalls: [], intakeSecret: INTAKE,
    stock: new Map(articles.map((a): [string, number] => [a.pv, 9])),
  };
  const certifiee = offerDouble(porte);
  const offre = async (request: Request): Promise<Response> => {
    const single = /^\/supply-projection\/([^/]+)$/.exec(new URL(request.url).pathname);
    if (single) {
      const a = articles.find((x) => x.pv === decodeURIComponent(single[1]!));
      if (a === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
      return Response.json({
        version: 1, asOf: new Date().toISOString(),
        value: {
          productVersionId: a.pv, offerVersion: `ov-${a.pv}`, basePrice: a.prix, resellerCommission: 1_000, available: 9,
          productName: a.nom, assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
        },
      });
    }
    if (new URL(request.url).pathname === '/supply-grouping' && request.method === 'POST') {
      const ids = ((await request.json().catch(() => null)) as { productVersionIds?: string[] } | null)?.productVersionIds ?? [];
      const groupes = new Map<string, string[]>();
      for (const pv of ids) {
        const f = articles.find((a) => a.pv === pv)?.fournisseur ?? `seul-${pv}`;
        groupes.set(f, [...(groupes.get(f) ?? []), pv]);
      }
      return Response.json({ groups: [...groupes.values()] });
    }
    return certifiee(request);
  };
  const options = {
    modules: true,
    // Module names are relative to this root; from this app's folder they would climb out with `..`, which workerd refuses.
    modulesRoot: SERVICE,
    scriptPath: `${SERVICE}dist/worker/worker.mjs`,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
      DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
      PAYMENT_GROUP: 'PaymentGroupDO', DLQ: 'DeadLetterDO',
    },
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK, CHECKOUT_OPS_SECRET: OPS,
      PROGRESS_WRITE_SECRET: PROGRES, FULFILLMENT_WRITE_SECRET: INTAKE,
    },
    serviceBindings: { OFFER: offre },
  };
  const mf = new Miniflare(options);

  const poste = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await mf.dispatchFetch(`http://c${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, json: sur(text) };
  };

  // Her shop, as a reseller makes it: signup → the founder's code → admission → shop → online → listings.
  const signup = await poste('/reseller/signup', { name: 'Awa Traoré pont', email: 'pont@example.bf', phone: '+226 70 99 88 00', password: MDP });
  const accountId = String(signup.json['accountId'] ?? '');
  const bearer = { Authorization: `Bearer ${String(signup.json['session'] ?? '')}` };
  const code = await poste('/reseller/accounts/access-code', { accountId }, { Authorization: `Bearer ${OPS}` });
  const admis = await poste('/reseller/admission', { code: code.json['code'] }, bearer);
  const d = /^rs-(\d{4})$/.exec(accountId)?.[1];
  if (admis.status !== 200 || d === undefined) throw new Error(`pont: reseller setup ${signup.text} ${code.text} ${admis.text}`);
  const shortCode = `PONT-${d}`;
  const id = `sf-${d}`;
  const cree = await poste('/storefronts', {
    commandId: 'cmd-create-pont', id, resellerId: accountId, shortCode, name: 'Boutique de Awa',
    zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-pont', at: new Date().toISOString(),
  }, bearer);
  if (cree.status !== 200) throw new Error(`pont: storefront ${cree.text}`);
  await poste(`/storefronts/${encodeURIComponent(id)}/publish`, { correlationId: 'corr-pont-en-ligne' }, bearer);
  const publier = async (pv: string, markup: number): Promise<void> => {
    const pub = await poste('/listings', {
      commandId: `cmd-listing-pont-${pv}-m${markup}`, listingId: `lst-${id}-${pv}`, storefrontId: id, resellerId: accountId,
      productVersionId: pv, offerVersion: `ov-${pv}`, markup, correlationId: 'corr-pont', at: new Date().toISOString(),
    }, bearer);
    if (pub.json['status'] !== 'published') throw new Error(`pont: listing ${pub.text}`);
  };
  for (const a of articles) await publier(a.pv, 1_500);

  const appels: Pont['appels'] = [];
  const retenues: (() => void)[] = [];
  const sites: MF[] = [];
  const registre = async (orderId: string): Promise<Registre> => {
    const ns = await mf.getDurableObjectNamespace('ORDER');
    return sur(await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).text()) as Registre;
  };
  const evenement = (orderId: string, leg: 'checkout' | 'door', cle: string, montant: number) => ({
    name: leg === 'door' ? 'payment.door_leg_confirmed.v1' : 'payment.checkout_leg_confirmed.v1',
    envelope: {
      command_id: `whk-collect-${cle}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1,
      actor: 'payment-provider:sandbox', serverTime: new Date().toISOString(), version: '1',
    },
    payload: {
      provider: 'sandbox-provider', payment_attempt_id: cle, collectRef: `collect-${cle}`,
      amount: montant, fee: 0, status: 'held', order_id: orderId, redelivery: false,
    },
  });

  return {
    slug: shortCode.toLowerCase(),
    appels,
    async brancher(page, retenir) {
      await page.route((url) => url.href.startsWith(`${PREFIXE}/`), async (route: Route) => {
        const req = route.request();
        const u = new URL(req.url());
        const path = u.pathname.slice('/api'.length) + u.search;
        const entetes: Record<string, string> = {};
        for (const [k, v] of Object.entries(req.headers())) if (k === 'authorization' || k === 'content-type') entetes[k] = v;
        const corps = req.postDataBuffer();
        const res = await mf.dispatchFetch(`http://c${path}`, {
          method: req.method(), headers: entetes, ...(corps !== null ? { body: new Uint8Array(corps) } : {}),
        });
        const octets = Buffer.from(await res.arrayBuffer());
        const headers: Record<string, string> = {};
        // The answer's own type and cross-origin headers; transport headers describe bytes this bridge has already decoded.
        res.headers.forEach((v, k) => { if (k === 'content-type' || k.startsWith('access-control-')) headers[k] = v; });
        // The read routes allow exactly the published site; this page is served from 127.0.0.1.
        const origine = req.headers()['origin'];
        if (headers['access-control-allow-origin'] === SITE_PUBLIE && origine !== undefined) headers['access-control-allow-origin'] = origine;
        const poste = sur(corps !== null ? corps.toString('utf8') : '');
        appels.push({ method: req.method(), path: u.pathname.slice('/api'.length), status: res.status, json: sur(octets.toString('utf8')), corps: poste });
        if (retenir?.(req.method(), u.pathname.slice('/api'.length), poste) === true) {
          await new Promise<void>((r) => { retenues.push(r); page.once('close', () => r()); });
          return route.abort('timedout').catch(() => undefined);
        }
        await route.fulfill({ status: res.status, headers, body: octets }).catch(() => undefined);
      });
    },
    relacher() {
      for (const r of retenues.splice(0)) r();
    },
    commandes() {
      return appels.filter((a) => a.method === 'POST' && a.path === '/checkout/order' && typeof a.json['orderId'] === 'string').map((a) => String(a.json['orderId']));
    },
    paiements() {
      return appels.filter((a) => a.method === 'POST' && a.path === '/checkout/group' && typeof a.json['groupId'] === 'string').map((a) => String(a.json['groupId']));
    },
    registre,
    async confirmerCle(id, leg, montant) {
      const res = await mf.dispatchFetch(`http://c/checkout/webhook/leg-key/${encodeURIComponent(id)}?leg=${leg}`, { headers: { 'X-Payment-Webhook-Key': WEBHOOK } });
      const cle = sur(await res.text())['legKey'];
      if (typeof cle !== 'string') throw new Error(`pont: no ${leg} key on ${id} (${res.status})`);
      const r = await poste(leg === 'door' ? '/checkout/webhook/door' : '/checkout/webhook/payment', evenement(id, leg, cle, montant), { 'X-Payment-Webhook-Key': WEBHOOK });
      return r.status;
    },
    async rendre(orderId) {
      const r = await poste('/fulfillment/progress', {
        name: 'delivery.refused.v1',
        envelope: { command_id: `refus-pont-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 9, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1' },
        payload: { order_id: orderId, task_id: `task-${orderId}`, rejection: 'valid_rejection', fault_class: 'seller' },
      }, { Authorization: `Bearer ${PROGRES}` });
      if (r.status !== 200) throw new Error(`pont: given back ${r.status} ${r.text}`);
    },
    async rembourser(orderId) {
      let lignes: { refundKey: string; collectRef: string; amount: number }[] = [];
      for (let i = 0; i < 50 && lignes.length === 0; i += 1) {
        if (i > 0) await new Promise((r) => setTimeout(r, 200));
        const res = await mf.dispatchFetch(`http://c/checkout/webhook/refund-key/${encodeURIComponent(orderId)}`, { headers: { 'X-Payment-Webhook-Key': WEBHOOK } });
        const corps = sur(await res.text());
        if (res.status === 200 && Array.isArray(corps['remboursements'])) lignes = corps['remboursements'] as typeof lignes;
      }
      if (lignes.length === 0) throw new Error(`pont: no refund asked on ${orderId}`);
      for (const l of lignes) {
        const r = await poste('/checkout/webhook/refund', {
          name: 'payment.refund_confirmed.v1',
          envelope: { command_id: `whk-refund-${l.refundKey}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1, actor: 'payment-provider:sandbox', serverTime: new Date().toISOString(), version: '1' },
          payload: {
            provider: 'sandbox-provider', refund_key: l.refundKey, refundRef: `refund-${l.refundKey}`, collectRef: l.collectRef,
            amount: l.amount, fee: 0, status: 'refunded', order_id: orderId, redelivery: false,
          },
        }, { 'X-Payment-Webhook-Key': WEBHOOK });
        if (r.status !== 200) throw new Error(`pont: refund ${r.status} ${r.text}`);
      }
    },
    async confirmer(orderId, leg, montant) {
      const cle = (await registre(orderId)).legKeys?.[leg];
      if (cle === undefined) throw new Error(`pont: no ${leg} key on ${orderId}`);
      const r = await poste(leg === 'door' ? '/checkout/webhook/door' : '/checkout/webhook/payment', evenement(orderId, leg, cle, montant), { 'X-Payment-Webhook-Key': WEBHOOK });
      return r.status;
    },
    async jusquALaPorteDe(orderId) {
      const env = (n: string) => ({
        command_id: `ful-pont-${n}-${orderId}`, correlation_id: `corr-pont-${n}`, aggregateVersion: 1,
        actor: 'offer-service:fulfillment', serverTime: new Date().toISOString(), version: 'v1',
      });
      const cle = { Authorization: `Bearer ${PROGRES}` };
      const etapes = [
        await poste('/fulfillment/progress', { name: 'fulfillment.accepted.v1', envelope: env('a'), payload: { orderId, at: new Date().toISOString() } }, cle),
        await poste('/fulfillment/progress', { name: 'fulfillment.ready.v1', envelope: env('r'), payload: { orderId, at: new Date().toISOString() } }, cle),
        await poste('/fulfillment/transit', { orderId, stage: 'en_route', asOf: new Date().toISOString() }, cle),
        await poste('/fulfillment/transit', { orderId, stage: 'arrivee', asOf: new Date().toISOString() }, cle),
      ];
      if (etapes.some((e) => e.status !== 200)) throw new Error(`pont: road ${etapes.map((e) => `${e.status} ${e.text}`).join(' | ')}`);
    },
    async paiement(comportement) {
      await mf.setOptions({ ...options, bindings: { ...options.bindings, PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify(comportement) } });
    },
    async ventes() {
      const res = await mf.dispatchFetch('http://c/reseller/ventes', { headers: bearer });
      const corps = sur(await res.text());
      if (res.status !== 200 || !Array.isArray(corps['ventes'])) throw new Error(`pont: sales read ${res.status}`);
      return (corps['ventes'] as { orderId?: unknown }[]).map((v) => String(v.orderId));
    },
    async bureau() {
      const res = await mf.dispatchFetch('http://c/checkout/dispatch', { headers: { Authorization: `Bearer ${OPS}` } });
      const corps = sur(await res.text());
      if (res.status !== 200 || !Array.isArray(corps['orders']) || corps['next'] !== undefined) throw new Error(`pont: console list ${res.status}`);
      return (corps['orders'] as Record<string, unknown>[]).map((o) => ({ orderId: String(o['orderId']), state: String(o['state']), article: String(o['productVersionId']) }));
    },
    changerLaMarge: publier,
    async arreterLesCommandes(stopped) {
      const r = await poste('/checkout/arret', { stopped }, { Authorization: `Bearer ${OPS}` });
      if (r.status !== 200 || r.json['stopped'] !== stopped) throw new Error(`pont: stop button ${r.status} ${r.text}`);
    },
    async ouvrirLeSite(dossier) {
      // The host's own files, stood in as scripts/pages-racine.mjs does: a file, else 404.html with a 404.
      const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2', png: 'image/png' };
      const fichiers = async (request: Request): Promise<Response> => {
        const chemin = join(dossier, decodeURIComponent(new URL(request.url).pathname));
        const voulu = chemin === `${dossier}/` ? join(dossier, 'index.html') : chemin;
        const trouve = voulu.startsWith(`${dossier}/`) && existsSync(voulu) && statSync(voulu).isFile();
        const servi = trouve ? voulu : join(dossier, '404.html');
        return new Response(readFileSync(servi), { status: trouve ? 200 : 404, headers: { 'Content-Type': TYPES[servi.split('.').pop()!] ?? 'application/octet-stream' } });
      };
      const service = async (request: Request): Promise<Response> => {
        const res = await mf.dispatchFetch(request.url, { method: request.method, headers: Object.fromEntries(request.headers) });
        return new Response(await res.arrayBuffer(), { status: res.status, headers: { 'Content-Type': 'application/json' } });
      };
      const site = new Miniflare({
        modules: true, modulesRoot: dossier, scriptPath: join(dossier, '_worker.js'), host: '127.0.0.1', port: 0,
        serviceBindings: { ASSETS: fichiers, BOUTIQUE: service },
      });
      sites.push(site);
      return (await site.ready).origin;
    },
    async fermer() {
      for (const r of retenues.splice(0)) r();
      await Promise.all([mf, ...sites].map((m) => m.dispose()));
    },
  };
}
