import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, cleC, seance, boutiqueDe } from './seance';
import { offerDouble, safeJson, sleep, type PorteBoutik } from './regle-helpers';

/**
 * ═══ ENVOI-COUPÉ — her « Payer » reached the Worker and the answer was lost:
 * the buyer site's OWN flow and ports, on the REAL combined Worker ═══
 *
 * THE RULE KEPT (SP-I13, « no duplicate charge on retry »; Ten Laws #2): a
 * create the Worker acted on — the order saved, the charge started — and whose
 * answer never reached her phone is NOT a refusal. Her screen says the
 * connection cut while sending, never « Rien n’a été payé », and its ONE
 * action sends the SAME command again. Asked of the ORDER'S BOOK: one order
 * and one charge attempt before the replay, still one and one after it, and
 * the replay lands on the operator step. A refusal the Worker names BEFORE any
 * charge still says « Rien n’a été payé » — and the book shows no order.
 *
 * THE WALK: `createCliente` (the buyer flow), `fetchClienteQuote`,
 * `httpQuotePort`, `creerSourcePanier`, `httpPanierPort` and the command ids
 * on a session store — imported from the buyer site, never re-implemented, and
 * wired the way its `main.ts` wires them. Only native boundaries are doubled:
 *  · the DOM container (records `innerHTML`, delivers events to the flow's own
 *    listeners — it may NEVER claim anything about appearance);
 *  · `globalThis.fetch`, which hands every request to the Worker. When a cut
 *    is armed, the create IS delivered and the Worker answers in full; only
 *    then is the answer lost (a rejection) or mangled (a body that cannot be
 *    read). It is never kinder than the Worker: it cannot invent an answer.
 * Boutik+ is the certified door double (`regle-helpers.ts` `offerDouble`).
 */

const SCRIPT = 'dist/worker/worker.mjs';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-cp01';
const T0 = '2026-12-03T08:00:00.000Z';
const JSON_H = { 'Content-Type': 'application/json' } as const;

const article = (pv: string, productName: string, basePrice: number) => ({
  productVersionId: pv,
  offerVersion: `ov-${pv.slice(3)}`,
  basePrice,
  resellerCommission: 1_000,
  available: 9,
  productName,
  assetRefs: [] as string[],
  category: 'fashion_bags_fabrics',
  sellerTier: 'verified',
});
const SUPPLY_CP = [
  article('pv-cp-s1', 'Bazin riche', 10_000),
  article('pv-cp-s2', 'Pagne tissé main', 8_000),
  article('pv-cp-r1', 'Robe bogolan', 10_000),
  article('pv-cp-p1', 'Sac en cuir', 12_000),
  article('pv-cp-p2', 'Chapeau de paille', 6_000),
  article('pv-cp-z1', 'Boubou brodé', 15_000),
  article('pv-cp-n1', 'Sandales en cuir', 7_000),
];

function offre(porte: PorteBoutik) {
  const certifiee = offerDouble(porte);
  return async (request: Request): Promise<Response> => {
    const single = /^\/supply-projection\/([^/]+)$/.exec(new URL(request.url).pathname);
    if (single) {
      const value = SUPPLY_CP.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
      if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
      return Response.json({ version: 1, asOf: new Date().toISOString(), value });
    }
    return certifiee(request);
  };
}

function ouvrir(persist: string, bindings: Record<string, string> = {}): Miniflare {
  const porte: PorteBoutik = { supplier: false, refusals: 0, stock: new Map(SUPPLY_CP.map((v) => [v.productVersionId, 9])) };
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
      DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
      PAYMENT_GROUP: 'PaymentGroupDO', DLQ: 'DeadLetterDO',
    },
    durableObjectsPersist: persist,
    bindings: { PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET, CHECKOUT_OPS_SECRET: OPS_SECRET, ...bindings },
    serviceBindings: { OFFER: offre(porte) },
  });
}

const persistMain = mkdtempSync(join(tmpdir(), 'commande-perdue-'));
const persistRetry = mkdtempSync(join(tmpdir(), 'commande-perdue-retry-'));
const mf = ouvrir(persistMain);
/** The same Worker whose certified sandbox lets her FIRST charge time out (nothing taken): her retry is a real second attempt. */
const mfRetry = ouvrir(persistRetry, { PAYMENT_SANDBOX_BEHAVIOR: JSON.stringify({ timeoutFirstNInitiates: 1 }) });

/* ─────────────────────────── the wire, doubled ──────────────────────────── */

const BASE = 'http://sf';
const BASE_RETRY = 'http://sf-retry';

interface Appel {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown>;
}

const fil: { appels: Appel[]; coupes: Array<'jette' | 'illisible'> } = { appels: [], coupes: [] };
const estUneCreation = (a: { method: string; path: string }) =>
  a.method === 'POST' && (a.path === '/checkout/order' || a.path === '/checkout/group');

const vraiFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const cible = url.startsWith(BASE_RETRY) ? mfRetry : mf;
    const path = new URL(url).pathname;
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? safeJson(init.body) : {};
    fil.appels.push({ method, path, body });
    const { signal: _signal, ...reste } = init ?? {};
    const res = (await cible.dispatchFetch(url, reste as never)) as unknown as Response;
    if (!estUneCreation({ method, path })) return res;
    const coupe = fil.coupes.shift();
    if (coupe === undefined) return res;
    // The Worker has answered in full — its book has moved. Only now is the answer lost.
    await res.text();
    if (coupe === 'jette') throw new TypeError('Failed to fetch');
    return new Response('{"orderId":"ord-', { status: 200, headers: JSON_H });
  }) as typeof fetch;
});
afterAll(async () => {
  globalThis.fetch = vraiFetch;
  await mf.dispose();
  await mfRetry.dispose();
  rmSync(persistMain, { recursive: true, force: true });
  rmSync(persistRetry, { recursive: true, force: true });
});

/* ─────────────────────────── the DOM stand-ins ──────────────────────────── */

class FauxElement {
  attrs: Record<string, string>;
  value = '';
  selectionStart: number | null = null;
  constructor(attrs: Record<string, string>) {
    this.attrs = attrs;
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  closest(selector: string): FauxElement | null {
    return selector === '[data-action]' && this.attrs['data-action'] !== undefined ? this : null;
  }
  querySelector(): null {
    return null;
  }
  setSelectionRange(): void {}
}

interface FauxConteneur {
  innerHTML: string;
  classList: { add: () => void; remove: () => void; toggle: () => void };
  style: { setProperty: () => void };
  addEventListener: (type: string, h: (ev: unknown) => void) => void;
  removeEventListener: () => void;
  querySelector: () => null;
  dispatch: (type: string, ev: unknown) => void;
}

function fauxConteneur(): FauxConteneur {
  const handlers: Record<string, Array<(ev: unknown) => void>> = {};
  return {
    innerHTML: '',
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    style: { setProperty: () => {} },
    addEventListener(type, h) {
      (handlers[type] ??= []).push(h);
    },
    removeEventListener: () => {},
    querySelector: () => null,
    dispatch(type, ev) {
      for (const h of handlers[type] ?? []) h(ev);
    },
  };
}

function presser(c: FauxConteneur, action: string, attrs: Record<string, string> = {}): void {
  expect(c.innerHTML, `l'action « ${action} » doit être à l'écran avant d'être pressée`).toContain(`data-action="${action}"`);
  c.dispatch('click', { target: new FauxElement({ 'data-action': action, ...attrs }) });
}

function taper(c: FauxConteneur, role: string, valeur: string): void {
  const el = new FauxElement({ 'data-role': role });
  el.value = valeur;
  el.selectionStart = valeur.length;
  c.dispatch('input', { target: el });
}

/** Real timers, a real Worker: wait for the screen the flow reaches, and name what it showed instead. */
async function jusqua(c: FauxConteneur, marques: string[], ms = 30_000): Promise<string> {
  const t0 = Date.now();
  for (;;) {
    const trouve = marques.find((m) => c.innerHTML.includes(m));
    if (trouve !== undefined) return trouve;
    if (Date.now() - t0 > ms) throw new Error(`none of ${marques.join(' | ')} on screen: ${c.innerHTML.slice(0, 400)}`);
    await sleep(25);
  }
}

const lisible = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

function memoire(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
  };
}

/* ─────────────────────────── the order's book ──────────────────────────── */

interface Livre {
  ok?: boolean;
  exists?: boolean;
  state?: string | null;
  attempts?: { attemptId: string; outcome: string }[];
}

async function livre(m: Miniflare, orderId: string): Promise<Livre> {
  const ns = await m.getDurableObjectNamespace('ORDER');
  return (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as Livre;
}

/** A published shop with these products, on this Worker. */
async function boutique(m: Miniflare, n: string, pvs: string[]): Promise<{ slug: string; resellerId: string }> {
  const S = await seance(m, `cp${n}`);
  const B = boutiqueDe(S, 'PERDUE');
  const post = (path: string, body: unknown) =>
    m.dispatchFetch(`http://c${path}`, { method: 'POST', headers: S.bearer, body: JSON.stringify(body) });
  const cree = await post('/storefronts', {
    commandId: `cmd-create-cp-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique de Awa', zone: 'Ouagadougou', category: 'Général', correlationId: `corr-cp-${n}`, at: T0,
  });
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.status} ${await cree.text()}`);
  await post(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' });
  for (const pv of pvs) {
    const pub = await post('/listings', {
      commandId: `cmd-listing-cp-${n}-${pv}`, listingId: `lst-${B.id}-${pv}`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: pv, offerVersion: `ov-${pv.slice(3)}`,
      markup: 1_500, correlationId: `corr-cp-${n}`, at: T0,
    });
    const t = await pub.text();
    if (!t.includes('"published"')) throw new Error(`setup: listing ${pub.status} ${t}`);
  }
  return { slug: B.slug, resellerId: S.accountId };
}

/* ───────────────────────────── the buyer site ──────────────────────────── */

type Flux = typeof import('../../../apps/buyer-pwa/src/cliente/flow.js');
type Port = typeof import('../../../apps/buyer-pwa/src/cliente/quote-port.js');
type Modele = typeof import('../../../apps/buyer-pwa/src/cliente/quote-model.js');
type PortPanier = typeof import('../../../apps/buyer-pwa/src/cliente/panier-port.js');
type SourcePanier = typeof import('../../../apps/buyer-pwa/src/cliente/panier-source.js');

let flux: Flux;
let port: Port;
let modele: Modele;
let portPanier: PortPanier;
let sourcePanier: SourcePanier;
const vraiHTMLElement = (globalThis as Record<string, unknown>)['HTMLElement'];
let arrets: Array<() => void> = [];

beforeAll(async () => {
  flux = await import('../../../apps/buyer-pwa/src/cliente/flow.js');
  port = await import('../../../apps/buyer-pwa/src/cliente/quote-port.js');
  modele = await import('../../../apps/buyer-pwa/src/cliente/quote-model.js');
  portPanier = await import('../../../apps/buyer-pwa/src/cliente/panier-port.js');
  sourcePanier = await import('../../../apps/buyer-pwa/src/cliente/panier-source.js');
  // The flow's tap dispatch checks `instanceof HTMLElement`; node has no such class.
  (globalThis as Record<string, unknown>)['HTMLElement'] = FauxElement;
}, 60_000);
afterAll(() => {
  (globalThis as Record<string, unknown>)['HTMLElement'] = vraiHTMLElement;
});
afterEach(() => {
  for (const arreter of arrets) arreter();
  arrets = [];
  fil.coupes = [];
});

const produit = (slug: string, productName: string) => ({
  shopName: 'Boutique de Awa', prenom: 'Awa', slug, productName, zone: 'Gounghin', priceFcfa: 11_500, assetRefs: [] as string[], inStock: true,
});

/** One article, wired as `main.ts` wires it: request keys, command ids and order ids on her tab's session. */
function monterArticle(base: string, shop: { slug: string; resellerId: string }, pid: string): FauxConteneur {
  const session = memoire();
  const p = port.httpQuotePort(base);
  const c = fauxConteneur();
  arrets.push(
    flux.createCliente(c as unknown as HTMLElement, {
      produit: produit(shop.slug, 'Bazin riche'),
      quoteSource: (quartier: string) =>
        modele.fetchClienteQuote(
          p,
          { slug: shop.slug, pid, zoneTo: `${quartier}, Ouagadougou`, attributionResellerId: shop.resellerId },
          (intent) => port.requestKeyFor(intent, session),
          (quoteId) => port.commandIdFor(quoteId, session),
          1_000,
          (quoteId, essai) => port.orderCommandIdFor(quoteId, essai, session),
        ),
    }),
  );
  return c;
}

/** Her road to « Payer », mode A: C1 → C3 → C4 → C5. */
async function jusquAPayer(c: FauxConteneur): Promise<void> {
  await jusqua(c, ['data-screen="C1"']);
  presser(c, 'commander');
  // REDESIGN-R4 B30 — her quartier is chosen in its own sheet and kept on « Confirmer ».
  presser(c, 'quartier-ouvrir');
  presser(c, 'zone', { 'data-zone': 'Gounghin' });
  presser(c, 'quartier-confirmer');
  taper(c, 'phone', '70 12 34 56');
  taper(c, 'repere', 'Face à la pharmacie du marché');
  presser(c, 'continuer-c3');
  await jusqua(c, ['data-screen="C4"']);
  presser(c, 'continuer-c4');
  await jusqua(c, ['data-screen="C5"']);
  presser(c, 'choix-paiement', { 'data-mode': 'A' });
}

const creations = () => fil.appels.filter(estUneCreation);
const FIN = ['data-screen="ENVOI-COUPE"', 'data-screen="REFUS"', 'data-screen="C6"'];

/** What she reads, and the one way on: the waiting card, never a refusal. */
function carteDAttente(c: FauxConteneur): void {
  const ecran = /data-screen="([^"]+)"(?: data-motif="([^"]+)")?/.exec(c.innerHTML);
  const corps = /cl-sub-body">([^<]*)/.exec(c.innerHTML)?.[1] ?? '';
  expect(c.innerHTML, `the waiting card, not ${ecran?.[1] ?? '?'} ${ecran?.[2] ?? ''} « ${corps} »`).toContain('data-screen="ENVOI-COUPE"');
  const lu = lisible(c.innerHTML);
  expect(lu).toContain('Nous n’avons pas reçu la réponse pour votre commande.');
  expect(lu).toContain('Si votre téléphone vous demande de payer, c’est pour cette commande.');
  expect(lu, 'the Worker charged: never the no-money sentence').not.toContain('Rien n’a été payé');
  expect(c.innerHTML.match(/class="cl-cta[ "]/g) ?? [], 'ONE action').toHaveLength(1);
  for (const action of ['retour-c3', 'reessayer-prix', 'prix-a-jour', 'payer']) {
    expect(c.innerHTML, `no new price before the answer: ${action}`).not.toContain(`data-action="${action}"`);
  }
}

describe('ENVOI-COUPÉ — her « Payer » reached the Worker, the answer did not reach her', () => {
  for (const coupe of ['jette', 'illisible'] as const) {
    it(`one article, the answer ${coupe === 'jette' ? 'lost after the Worker acted' : 'unreadable'}: the book holds one order and one attempt; « Vérifier ma commande » replays the SAME command and the book still holds one and one`, async () => {
      const n = coupe === 'jette' ? '0001' : '0002';
      const pv = coupe === 'jette' ? 'pv-cp-s1' : 'pv-cp-s2';
      const shop = await boutique(mf, n, [pv]);
      const c = monterArticle(BASE, shop, pv);
      await jusquAPayer(c);
      const avant = creations().length;
      fil.coupes = [coupe];
      presser(c, 'payer');
      await jusqua(c, FIN);

      const envois = creations().slice(avant);
      expect(envois, 'her order was sent once').toHaveLength(1);
      const quoteId = String(envois[0]!.body['quoteId']);
      const orderId = `ord-${quoteId}`;
      // THE WORKER ACTED: the order exists and its charge was started.
      const l1 = await livre(mf, orderId);
      expect(l1.exists, JSON.stringify(l1)).toBe(true);
      expect(l1.state).toBe('payment_pending');
      expect(l1.attempts, 'one charge attempt').toHaveLength(1);

      carteDAttente(c);
      presser(c, 'verifier-commande');
      await jusqua(c, ['data-screen="C6"', 'data-screen="REFUS"']);

      const apres = creations().slice(avant);
      expect(apres, 'one press, one request').toHaveLength(2);
      expect(apres[1]!.body['commandId'], 'the SAME command').toBe(apres[0]!.body['commandId']);
      expect(apres[1]!.body['quoteId']).toBe(quoteId);
      const l2 = await livre(mf, orderId);
      expect(l2.attempts, 'still ONE attempt: nothing charged twice').toHaveLength(1);
      expect(l2.attempts![0]!.attemptId).toBe(l1.attempts![0]!.attemptId);
      expect(c.innerHTML).toContain('data-screen="C6"');
      expect(c.innerHTML).toContain('data-etat="attente-operateur"');
    }, 120_000);
  }

  it('on her RETRY after a failed payment, the lost answer waits on the retry’s own command: the book holds two attempts (two deliberate tries) before and after the replay', async () => {
    const shop = await boutique(mfRetry, '0003', ['pv-cp-r1']);
    const c = monterArticle(BASE_RETRY, shop, 'pv-cp-r1');
    await jusquAPayer(c);
    const avant = creations().length;
    presser(c, 'payer');
    await jusqua(c, ['data-etat="echec"', 'data-screen="REFUS"']);
    expect(c.innerHTML, 'her first charge timed out: the failed-payment step').toContain('data-etat="echec"');
    fil.coupes = ['jette'];
    presser(c, 'reessayer-paiement');
    await jusqua(c, FIN);

    const envois = creations().slice(avant);
    expect(envois).toHaveLength(2);
    expect(envois[1]!.body['commandId'], 'a deliberate retry is a new command').not.toBe(envois[0]!.body['commandId']);
    const orderId = `ord-${String(envois[0]!.body['quoteId'])}`;
    const l1 = await livre(mfRetry, orderId);
    expect(l1.state).toBe('payment_pending');
    expect(l1.attempts, 'two deliberate tries').toHaveLength(2);

    carteDAttente(c);
    presser(c, 'verifier-commande');
    await jusqua(c, ['data-screen="C6"', 'data-screen="REFUS"']);
    const apres = creations().slice(avant);
    expect(apres).toHaveLength(3);
    expect(apres[2]!.body['commandId'], 'the replay is the retry’s own command').toBe(apres[1]!.body['commandId']);
    expect((await livre(mfRetry, orderId)).attempts, 'still two: nothing charged a third time').toHaveLength(2);
    expect(c.innerHTML).toContain('data-etat="attente-operateur"');
  }, 120_000);

  it('a panier of two, its ONE payment lost after the Worker acted: each article one order, one attempt; the replay is the same command and changes nothing in the book', async () => {
    const shop = await boutique(mf, '0004', ['pv-cp-p1', 'pv-cp-p2']);
    const session = memoire();
    const source = sourcePanier.creerSourcePanier({
      port: portPanier.httpPanierPort(BASE),
      slug: shop.slug,
      ville: 'Ouagadougou',
      resellerId: shop.resellerId,
      articles: [
        { pid: 'pv-cp-p1', nom: 'Sac en cuir' },
        { pid: 'pv-cp-p2', nom: 'Chapeau de paille' },
      ],
      session,
      garde: undefined,
      doorGraceMs: 1_000,
    });
    const c = fauxConteneur();
    arrets.push(
      flux.createCliente(c as unknown as HTMLElement, {
        produit: { ...produit(shop.slug, 'Votre panier · 2 articles'), priceFcfa: 0 },
        quoteSource: source.quoteSource,
        panier: {
          articles: [
            { nom: 'Sac en cuir', prixFcfa: 13_500 },
            { nom: 'Chapeau de paille', prixFcfa: 7_500 },
          ],
          lignes: source.lignes,
          payes: source.payes,
          livraisons: source.livraisons,
          colis: source.colis,
          onSuivre: () => {},
        },
      }),
    );
    await jusquAPayer(c);
    const avant = creations().length;
    fil.coupes = ['jette'];
    presser(c, 'payer');
    await jusqua(c, FIN);

    const envois = creations().slice(avant);
    expect(envois.map((a) => a.path), 'ONE payment for the panier').toEqual(['/checkout/group']);
    const ids = (envois[0]!.body['quoteIds'] as string[]).map((q) => `ord-${q}`);
    expect(ids).toHaveLength(2);
    const l1 = await Promise.all(ids.map((id) => livre(mf, id)));
    for (const l of l1) {
      expect(l.exists, JSON.stringify(l)).toBe(true);
      expect(l.attempts, 'one attempt per article').toHaveLength(1);
    }

    carteDAttente(c);
    presser(c, 'verifier-commande');
    await jusqua(c, ['data-screen="C6"', 'data-screen="REFUS"']);
    const apres = creations().slice(avant);
    expect(apres).toHaveLength(2);
    expect(apres[1]!.body['commandId'], 'the SAME payment command').toBe(apres[0]!.body['commandId']);
    const l2 = await Promise.all(ids.map((id) => livre(mf, id)));
    for (const [i, l] of l2.entries()) {
      expect(l.attempts, 'still one attempt per article').toHaveLength(1);
      expect(l.attempts![0]!.attemptId).toBe(l1[i]!.attempts![0]!.attemptId);
    }
    expect(c.innerHTML).toContain('data-screen="C6"');
  }, 120_000);

  it('a refusal the Worker names BEFORE any charge (her shop paused by the founder before she paid) keeps its card and « Rien n’a été payé »; the book holds no order', async () => {
    const shop = await boutique(mf, '0005', ['pv-cp-z1']);
    const c = monterArticle(BASE, shop, 'pv-cp-z1');
    await jusquAPayer(c);
    // The founder's act, on his own door, while her price is on screen.
    const pause = await mf.dispatchFetch('http://c/reseller/accounts/pause', { method: 'POST', headers: cleC, body: JSON.stringify({ accountId: shop.resellerId }) });
    expect(pause.status, await pause.clone().text()).toBe(200);
    const avant = creations().length;
    presser(c, 'payer');
    await jusqua(c, FIN);
    const envois = creations().slice(avant);
    expect(envois).toHaveLength(1);
    expect(c.innerHTML).toContain('data-screen="REFUS"');
    expect(c.innerHTML).toContain('data-motif="reseller_paused"');
    const lu = lisible(c.innerHTML);
    expect(lu).toContain('La vendeuse ne prend pas de commandes pour le moment.');
    expect(lu).toContain('Rien n’a été payé');
    const l = await livre(mf, `ord-${String(envois[0]!.body['quoteId'])}`);
    expect(l.exists, JSON.stringify(l)).not.toBe(true);
    expect(l.attempts ?? []).toHaveLength(0);
  }, 120_000);

  it('quote_not_reserved is named by the Worker before any charge: the app’s own port reads it as that refusal, and the book holds no order', async () => {
    const shop = await boutique(mf, '0006', ['pv-cp-n1']);
    const session = memoire();
    const pret = await modele.fetchClienteQuote(
      port.httpQuotePort(BASE),
      { slug: shop.slug, pid: 'pv-cp-n1', zoneTo: 'Gounghin, Ouagadougou', attributionResellerId: shop.resellerId },
      (intent) => port.requestKeyFor(intent, session),
      (quoteId) => port.commandIdFor(quoteId, session),
      1_000,
      (quoteId, essai) => port.orderCommandIdFor(quoteId, essai, session),
    );
    if (pret.status !== 'ready') throw new Error(`price: ${JSON.stringify(pret)}`);
    const avant = creations().length;
    // her order, without the hold her « Payer » always takes first
    const r = await pret.commander('A', 0, { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'Face à la pharmacie du marché' });
    expect(r).toEqual({ status: 'refused', reason: 'quote_not_reserved' });
    const envoi = creations().slice(avant)[0]!;
    const brut = await mf.dispatchFetch(`${BASE}/checkout/order`, { method: 'POST', headers: JSON_H, body: JSON.stringify(envoi.body) });
    expect(brut.status).toBe(422);
    expect(safeJson(await brut.text())).toEqual({ error: 'quote_not_reserved' });
    const l = await livre(mf, `ord-${String(envoi.body['quoteId'])}`);
    expect(l.exists, JSON.stringify(l)).not.toBe(true);
    expect(l.attempts ?? []).toHaveLength(0);
  }, 120_000);
});
