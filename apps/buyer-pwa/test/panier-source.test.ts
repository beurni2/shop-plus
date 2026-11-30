import { beforeEach, describe, expect, it } from 'vitest';
import { creerSourcePanier } from '../src/cliente/panier-source';
import {
  demoPanierPort,
  garderPanierPaye,
  oublierPanierPaye,
  paniersPayes,
  PANIER_PAYE_CLE,
  PANIERS_PAYES_CLE,
  PANIERS_PAYES_MAX,
  httpPanierPort,
  panierPaye,
  pidsPayes,
  retirerArticlePaye,
  type GroupeOutcome,
  type PanierPort,
  type PrixOutcome,
} from '../src/cliente/panier-port';
import { requestKeyFor, type QuoteIntent, type QuoteOutcome, type ReserveOutcome } from '../src/cliente/quote-port';

/**
 * PAYER-TOUT-1 (founder ruling 2026-09-22) — the panier's price source and
 * port, driven with a SCRIPTED service: every article priced by its own quote,
 * the totals the SERVICE's, one holder for every hold, one collection, and
 * each article's own order kept for its tracking.
 */

function memoire(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  } as Storage;
}

const EXPIRY_LOIN = new Date(Date.now() + 15 * 60_000).toISOString();
const EXPIRY_PROCHE = new Date(Date.now() + 5 * 60_000).toISOString();

/** Article p1: 12 500 = 11 500 + 1 000 · article p2: 26 500 = 25 000 + 1 500. */
const FIG: Record<string, { produit: number; frais: number }> = {
  p1: { produit: 11_500, frais: 1_000 },
  p2: { produit: 25_000, frais: 1_500 },
  p3: { produit: 8_000, frais: 1_000 },
};

interface Journal {
  requests: { intent: QuoteIntent; key: string }[];
  reserves: { quoteId: string; commandId: string; holderRef: string }[];
  prix: string[][];
  payes: { quoteIds: readonly string[]; commandId: string; holderRef: string }[];
}

function service(over: {
  refuseFull?: string;
  refuseDoor?: boolean;
  prix?: (ids: readonly string[]) => PrixOutcome;
  reserve?: (quoteId: string) => ReserveOutcome;
  payer?: GroupeOutcome;
  /** The real service's law: a fresh request key is a fresh quote. */
  cleDansId?: boolean;
} = {}): { port: PanierPort; j: Journal } {
  const j: Journal = { requests: [], reserves: [], prix: [], payes: [] };
  const port: PanierPort = {
    async request(intent, key): Promise<QuoteOutcome> {
      j.requests.push({ intent, key });
      const door = intent.paymentMode !== 'FULL_PREPAY';
      if (!door && over.refuseFull === intent.pid) return { status: 'refused', reason: 'out_of_stock' };
      if (door && over.refuseDoor === true) return { status: 'refused', reason: 'pay_at_door_not_eligible' };
      const f = FIG[intent.pid]!;
      return {
        status: 'quote',
        quote: {
          quoteId: `q-${intent.pid}-${door ? 'B' : 'A'}${over.cleDansId === true ? `-${key.slice(-8)}` : ''}`,
          paymentMode: intent.paymentMode,
          productSubtotal: f.produit,
          deliveryFee: f.frais,
          buyerTotal: f.produit + f.frais,
          amountPaidAtCheckout: door ? f.frais : f.produit + f.frais,
          amountDueAtDelivery: door ? f.produit : 0,
          expiry: intent.pid === 'p2' ? EXPIRY_PROCHE : EXPIRY_LOIN,
        },
      };
    },
    async reserve(quoteId, commandId, holderRef) {
      j.reserves.push({ quoteId, commandId, holderRef });
      return over.reserve?.(quoteId) ?? { status: 'reserved' };
    },
    async prix(ids) {
      j.prix.push([...ids]);
      if (over.prix !== undefined) return over.prix(ids);
      const door = ids[0]!.split('-')[2] === 'B';
      const figs = ids.map((id) => FIG[id.split('-')[1]!]!);
      const produit = figs.reduce((n, f) => n + f.produit, 0);
      const frais = figs.reduce((n, f) => n + f.frais, 0);
      return {
        status: 'prix',
        prix: door
          ? { paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', articles: ids.length, amountPaidAtCheckout: frais, amountDueAtDelivery: produit, deliveryTotal: frais, productTotal: produit }
          : { paymentMode: 'FULL_PREPAY', articles: ids.length, amountPaidAtCheckout: produit + frais, amountDueAtDelivery: 0, deliveryTotal: frais, productTotal: produit },
      };
    },
    async payer(quoteIds, commandId, holderRef) {
      j.payes.push({ quoteIds, commandId, holderRef });
      return (
        over.payer ?? {
          status: 'groupe',
          groupe: {
            groupId: 'grp-abc',
            state: 'payment_pending',
            amountPaidAtCheckout: 39_000,
            amountDueAtDelivery: 0,
            articles: [],
            commandes: [
              { orderId: 'ord-q-p1-A', buyerRef: 'ref-1' },
              { orderId: 'ord-q-p2-A', buyerRef: 'ref-2' },
            ],
          },
        }
      );
    },
    async etat() {
      return { status: 'refused', reason: 'unknown_order' };
    },
    async porte() {
      return { status: 'refused', reason: 'mode_indisponible' };
    },
  };
  return { port, j };
}

const ARTICLES = [
  { pid: 'p1', nom: 'Robe bogolan' },
  { pid: 'p2', nom: 'Sac en cuir' },
];

function source(port: PanierPort, session = memoire(), garde = memoire()) {
  return {
    s: creerSourcePanier({ port, slug: 'aicha-4821', ville: 'Ouagadougou', resellerId: 'rs-1', articles: ARTICLES, session, garde, doorGraceMs: 50 }),
    session,
    garde,
  };
}

describe('PAYER-TOUT-1 — the panier\'s price, spoken as one quote', () => {
  let svc: ReturnType<typeof service>;
  beforeEach(() => {
    svc = service();
  });

  it('prices EACH article, then renders the SERVICE\'s totals — never a sum of its own', async () => {
    const { s } = source(svc.port);
    const r = await s.quoteSource('Gounghin');
    expect(r.status).toBe('ready');
    if (r.status !== 'ready') return;
    // Every article asked for both modes, each with its own key, for her destination.
    expect(svc.j.requests.map((x) => `${x.intent.pid}:${x.intent.paymentMode}`).sort()).toEqual([
      'p1:DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', 'p1:FULL_PREPAY', 'p2:DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', 'p2:FULL_PREPAY',
    ]);
    for (const x of svc.j.requests) expect(x.intent.zoneTo).toBe('Gounghin, Ouagadougou');
    expect(svc.j.prix).toEqual([['q-p1-A', 'q-p2-A'], ['q-p1-B', 'q-p2-B']]);
    expect(r.quote.totalToday).toBe(39_000);
    expect(r.quote.produitFcfa).toBe(36_500);
    expect(r.quote.feeToday).toBe(2_500);
    expect(r.quote.splitsToday.A).toEqual({ paidNow: 39_000, dueAtDelivery: 0 });
    expect(r.quote.splitsToday.B).toEqual({ paidNow: 2_500, dueAtDelivery: 36_500 });
    expect(r.bIndisponible).toBe(false);
    // The récap lines are each article's own quote, and the panier lives as long as its shortest quote.
    expect(s.lignes()).toEqual([{ nom: 'Robe bogolan', produitFcfa: 11_500 }, { nom: 'Sac en cuir', produitFcfa: 25_000 }]);
    expect(r.expiry).toBe(EXPIRY_PROCHE);
  });

  it('the screen shows the SERVICE\'s total even where it differs from the phone\'s arithmetic (the service decides, the phone checks equalities)', async () => {
    const svc2 = service({
      prix: () => ({ status: 'prix', prix: { paymentMode: 'FULL_PREPAY', articles: 2, amountPaidAtCheckout: 40_000, amountDueAtDelivery: 0, deliveryTotal: 3_500, productTotal: 36_500 } }),
      refuseDoor: true,
    });
    const { s } = source(svc2.port);
    const r = await s.quoteSource('Gounghin');
    expect(r.status === 'ready' && r.quote.totalToday).toBe(40_000);
  });

  it('totals that do not reconcile are refused — no figure reaches the screen', async () => {
    const svc2 = service({
      prix: () => ({ status: 'prix', prix: { paymentMode: 'FULL_PREPAY', articles: 2, amountPaidAtCheckout: 39_001, amountDueAtDelivery: 0, deliveryTotal: 2_500, productTotal: 36_500 } }),
    });
    const r = await source(svc2.port).s.quoteSource('Gounghin');
    expect(r).toEqual({ status: 'refused', reason: 'amounts_disagree' });
  });

  it('one article that cannot be priced is NAMED, before anything is held', async () => {
    const svc2 = service({ refuseFull: 'p2' });
    const r = await source(svc2.port).s.quoteSource('Gounghin');
    expect(r).toEqual({ status: 'refused', reason: 'out_of_stock', article: 'Sac en cuir' });
    expect(svc2.j.reserves).toHaveLength(0);
    expect(svc2.j.prix).toHaveLength(0);
  });

  it('a door refused on any article ⇒ no door mode for the panier (and no door total asked)', async () => {
    const svc2 = service({ refuseDoor: true });
    const r = await source(svc2.port).s.quoteSource('Gounghin');
    expect(r.status === 'ready' && r.bIndisponible).toBe(true);
    if (r.status === 'ready') expect(r.quote.splitsToday.B).toBeUndefined();
    expect(svc2.j.prix).toEqual([['q-p1-A', 'q-p2-A']]);
  });

  it('holds EVERY article under ONE holder, each with its own command; a refusal names the article and stops', async () => {
    const svc2 = service({ reserve: (q) => (q === 'q-p2-A' ? { status: 'refused', reason: 'already_reserved' } : { status: 'reserved' }) });
    const r = await source(svc2.port).s.quoteSource('Gounghin');
    if (r.status !== 'ready') throw new Error('not ready');
    const held = await r.reserve('A');
    expect(held).toEqual({ status: 'refused', reason: 'already_reserved', article: 'Sac en cuir' });
    expect(svc2.j.reserves.map((x) => x.quoteId)).toEqual(['q-p1-A', 'q-p2-A']);
    expect(new Set(svc2.j.reserves.map((x) => x.holderRef)).size).toBe(1);
    expect(new Set(svc2.j.reserves.map((x) => x.commandId)).size).toBe(2);
  });

  it('mode B holds and pays the DOOR quotes', async () => {
    const r = await source(svc.port).s.quoteSource('Gounghin');
    if (r.status !== 'ready') throw new Error('not ready');
    await r.reserve('B');
    expect(svc.j.reserves.map((x) => x.quoteId)).toEqual(['q-p1-B', 'q-p2-B']);
    await r.commander('B', 0);
    expect(svc.j.payes[0]!.quoteIds).toEqual(['q-p1-B', 'q-p2-B']);
  });

  it('pays ONCE for the panier, under the SAME holder; a replayed attempt reuses its command, a retry mints a new one', async () => {
    const { s, garde } = source(svc.port);
    const r = await s.quoteSource('Gounghin');
    if (r.status !== 'ready') throw new Error('not ready');
    await r.reserve('A');
    const o = await r.commander('A', 0, { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'près du marché' });
    expect(o.status === 'order' && o.order.orderId).toBe('grp-abc');
    await r.commander('A', 0);
    await r.commander('A', 1);
    expect(svc.j.payes[0]!.holderRef).toBe(svc.j.reserves[0]!.holderRef);
    expect(svc.j.payes[0]!.commandId).toBe(svc.j.payes[1]!.commandId);
    expect(svc.j.payes[2]!.commandId).not.toBe(svc.j.payes[0]!.commandId);
    // Each article's own order, named, kept on the phone with the holder — for its tracking and its door.
    expect(s.payes()).toEqual([
      { orderId: 'ord-q-p1-A', buyerRef: 'ref-1', nom: 'Robe bogolan', pid: 'p1' },
      { orderId: 'ord-q-p2-A', buyerRef: 'ref-2', nom: 'Sac en cuir', pid: 'p2' },
    ]);
    const kept = panierPaye('grp-abc', garde);
    expect(kept?.groupId).toBe('grp-abc');
    expect(kept?.holderRef).toBe(svc.j.reserves[0]!.holderRef);
    expect(kept?.articles.map((a) => a.nom)).toEqual(['Robe bogolan', 'Sac en cuir']);
    // Her boutique and each product ride the record, so the boutique never offers them again.
    expect(kept?.slug).toBe('aicha-4821');
    expect([...pidsPayes('aicha-4821', garde)].sort()).toEqual(['p1', 'p2']);
    expect(pidsPayes('une-autre-1234', garde).size).toBe(0);
  });

  it('the panier\'s quotes live in their OWN key slots — never the key the same article gets bought alone', async () => {
    const session = memoire();
    await source(svc.port, session).s.quoteSource('Gounghin');
    const panierKey = svc.j.requests.find((x) => x.intent.pid === 'p1' && x.intent.paymentMode === 'FULL_PREPAY')!.key;
    const seule = requestKeyFor(
      { slug: 'aicha-4821', pid: 'p1', zoneTo: 'Gounghin, Ouagadougou', attributionResellerId: 'rs-1', paymentMode: 'FULL_PREPAY' },
      session,
    );
    expect(seule).not.toBe(panierKey);
    // …and the same panier asked again replays its own keys.
    const avant = svc.j.requests.map((x) => x.key);
    svc.j.requests.length = 0;
    await source(svc.port, session).s.quoteSource('Gounghin');
    expect(svc.j.requests.map((x) => x.key).sort()).toEqual([...avant].sort());
  });

  it('the paid articles leave her boutique\'s panier ONLY once the operator confirmed — a pending payment keeps it', async () => {
    const { panierOf, resetPanierCache, togglePanier } = await import('../src/vitrine/panier');
    resetPanierCache();
    togglePanier('aicha-4821', 'p1');
    togglePanier('aicha-4821', 'p2');
    togglePanier('aicha-4821', 'p5');
    let etat = 'payment_pending';
    const svc2 = service();
    const lus: { groupId: string; buyerRef: string }[] = [];
    svc2.port.etat = async (groupId, buyerRef) => {
      lus.push({ groupId, buyerRef });
      return {
        status: 'groupe',
        groupe: { groupId: 'grp-abc', state: etat, amountPaidAtCheckout: 39_000, amountDueAtDelivery: 0, articles: [] },
      };
    };
    const r = await source(svc2.port).s.quoteSource('Gounghin');
    if (r.status !== 'ready') throw new Error('not ready');
    await r.commander('A', 0);
    // The flow hands a basket no token of its own: the source reads the payment with her first article's.
    await r.etatCommande('grp-abc', '');
    expect(panierOf('aicha-4821')).toEqual(['p1', 'p2', 'p5']);
    etat = 'confirmed';
    await r.etatCommande('grp-abc', '');
    expect(panierOf('aicha-4821')).toEqual(['p5']);
    expect(lus).toEqual([
      { groupId: 'grp-abc', buyerRef: 'ref-1' },
      { groupId: 'grp-abc', buyerRef: 'ref-1' },
    ]);
  });

  it('a group refusal naming a quote names its article', async () => {
    const svc2 = service({ payer: { status: 'refused', reason: 'reservation_expired', quoteId: 'q-p1-A' } });
    const r = await source(svc2.port).s.quoteSource('Gounghin');
    if (r.status !== 'ready') throw new Error('not ready');
    expect(await r.commander('A', 0)).toEqual({ status: 'refused', reason: 'reservation_expired', article: 'Robe bogolan' });
  });

  it('an article taken off after its refusal: the others keep their quotes and replay HER OWN holds (verifier MAJOR 1)', async () => {
    const session = memoire();
    const svc3 = service({
      cleDansId: true,
      reserve: (q) => (q.startsWith('q-p3-') ? { status: 'refused', reason: 'out_of_stock' } : { status: 'reserved' }),
    });
    const panier = (articles: readonly { pid: string; nom: string }[]) =>
      creerSourcePanier({ port: svc3.port, slug: 'aicha-4821', ville: 'Ouagadougou', resellerId: 'rs-1', articles, session, garde: memoire(), doorGraceMs: 50 });
    const trois = await panier([...ARTICLES, { pid: 'p3', nom: 'Pagne tissé' }]).quoteSource('Gounghin');
    if (trois.status !== 'ready') throw new Error('not ready');
    expect(await trois.reserve('A')).toEqual({ status: 'refused', reason: 'out_of_stock', article: 'Pagne tissé' });
    const avant = svc3.j.reserves.filter((x) => !x.quoteId.startsWith('q-p3-'));
    expect(avant).toHaveLength(2);

    // She takes it off and pays the rest: the SAME quotes, hold commands and holder —
    // her own holds replayed, never a fresh hold meeting hers on a one-unit stock.
    const deux = await panier(ARTICLES).quoteSource('Gounghin');
    if (deux.status !== 'ready') throw new Error('not ready');
    expect(await deux.reserve('A')).toEqual({ status: 'reserved' });
    expect(svc3.j.reserves.slice(-2)).toEqual(avant);
  });

  it('a quote a payment was SENT for stays that payment\'s: the same panier reuses it, a CHANGED panier takes fresh quotes', async () => {
    const session = memoire();
    const svcK = service({ cleDansId: true });
    const panier = (articles: readonly { pid: string; nom: string }[]) =>
      creerSourcePanier({ port: svcK.port, slug: 'aicha-4821', ville: 'Ouagadougou', resellerId: 'rs-1', articles, session, garde: memoire(), doorGraceMs: 50 });
    const r = await panier(ARTICLES).quoteSource('Gounghin');
    if (r.status !== 'ready') throw new Error('not ready');
    await r.reserve('A');
    await r.commander('A', 0);
    const envoyes = svcK.j.payes[0]!.quoteIds;

    // The same panier again (a reload): the SAME quotes — the payment already sent, never a second.
    const memes = await panier(ARTICLES).quoteSource('Gounghin');
    expect(memes.status === 'ready' && memes.ids.fullQuoteId).toBe(envoyes[0]);

    // She adds an article: the two already sent for are priced afresh (an order never joins another payment).
    const change = await panier([...ARTICLES, { pid: 'p3', nom: 'Pagne tissé' }]).quoteSource('Gounghin');
    if (change.status !== 'ready') throw new Error('not ready');
    const prixDuChange = svcK.j.prix.at(-2)!;
    expect(prixDuChange).toHaveLength(3);
    expect(prixDuChange.some((id) => envoyes.includes(id))).toBe(false);
  });

  it('a FAILED payment is not kept as hers to follow; a pending one is, until it fails (verifier minor 2)', async () => {
    const garde = memoire();
    const failed: GroupeOutcome = {
      status: 'groupe',
      groupe: {
        groupId: 'grp-abc',
        state: 'payment_failed',
        amountPaidAtCheckout: 39_000,
        amountDueAtDelivery: 0,
        articles: [],
        commandes: [
          { orderId: 'ord-q-p1-A', buyerRef: 'ref-1' },
          { orderId: 'ord-q-p2-A', buyerRef: 'ref-2' },
        ],
      },
    };
    const echec = await source(service({ payer: failed }).port, memoire(), garde).s.quoteSource('Gounghin');
    if (echec.status !== 'ready') throw new Error('not ready');
    await echec.commander('A', 0);
    expect(panierPaye('grp-abc', garde)).toBeUndefined();

    const svcP = service();
    const attente = await source(svcP.port, memoire(), garde).s.quoteSource('Gounghin');
    if (attente.status !== 'ready') throw new Error('not ready');
    await attente.commander('A', 0);
    expect(panierPaye('grp-abc', garde)?.groupId).toBe('grp-abc');
    svcP.port.etat = async () => failed;
    await attente.etatCommande('grp-abc', 'ref-1');
    expect(panierPaye('grp-abc', garde)).toBeUndefined();
  });
});

describe('PAYER-TOUT-1 — the port: what crosses the wire, and what the phone keeps', () => {
  it('the HTTP port sends quote ids and a holder — never an amount — and reads the refusal\'s article', async () => {
    const vus: { url: string; body: string }[] = [];
    const avant = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      vus.push({ url, body: String(init?.body ?? '') });
      if (url.endsWith('/checkout/group/price')) {
        return new Response(JSON.stringify({ error: 'out_of_stock', quoteId: 'q-2' }), { status: 422 });
      }
      return new Response(
        JSON.stringify({
          groupId: 'grp-x', state: 'payment_pending', paymentMode: 'FULL_PREPAY', amountPaidAtCheckout: 3, amountDueAtDelivery: 0, deliveryTotal: 1,
          articles: [{ orderId: 'ord-1', state: 'payment_pending', amountPaidAtCheckout: 1, amountDueAtDelivery: 0, sellerNet: 99 }],
          commandes: [{ orderId: 'ord-1', buyerRef: 'r1' }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    try {
      const port = httpPanierPort('https://svc.example/');
      expect(await port.prix(['q-1', 'q-2'])).toEqual({ status: 'refused', reason: 'out_of_stock', quoteId: 'q-2' });
      const paid = await port.payer(['q-1', 'q-2'], 'cmd-1', 'holder-1', { phone: '70', quartier: 'G', repere: 'r' });
      expect(paid.status).toBe('groupe');
      if (paid.status === 'groupe') {
        // Field by field: a key the server grows never reaches the phone's memory.
        expect(JSON.stringify(paid.groupe)).not.toContain('sellerNet');
        expect(paid.groupe.commandes).toEqual([{ orderId: 'ord-1', buyerRef: 'r1' }]);
      }
      expect(JSON.parse(vus[0]!.body)).toEqual({ quoteIds: ['q-1', 'q-2'] });
      expect(Object.keys(JSON.parse(vus[1]!.body)).sort()).toEqual(['commandId', 'contact', 'holderRef', 'quoteIds']);
      expect(vus[1]!.url).toBe('https://svc.example/checkout/group');
    } finally {
      globalThis.fetch = avant;
    }
  });

  it('the HTTP port reads the payment with her own token, and nothing else on the wire', async () => {
    const vus: { url: string; init: RequestInit | undefined }[] = [];
    const avant = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      vus.push({ url, init });
      return new Response(
        JSON.stringify({
          groupId: 'grp-x', state: 'confirmed', paymentMode: 'FULL_PREPAY', amountPaidAtCheckout: 3, amountDueAtDelivery: 0, deliveryTotal: 1,
          articles: [{ orderId: 'ord-1', state: 'confirmed', amountPaidAtCheckout: 1, amountDueAtDelivery: 0 }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    try {
      const lu = await httpPanierPort('https://svc.example/').etat('grp-x', 'r1');
      expect(lu.status).toBe('groupe');
      expect(vus).toHaveLength(1);
      expect(vus[0]!.url).toBe('https://svc.example/checkout/group/grp-x');
      expect(vus[0]!.init?.method).toBe('GET');
      expect(new Headers(vus[0]!.init?.headers).get('Authorization')).toBe('Bearer r1');
      expect(vus[0]!.init?.body).toBeUndefined();
    } finally {
      globalThis.fetch = avant;
    }
  });

  it('the demo port states the composed totals, and confirms after its reads — the certified shape', async () => {
    const port = demoPanierPort(new Map([['p1', 11_500], ['p2', 20_000]]), 1);
    const a = await port.request({ slug: 's', pid: 'p1', zoneTo: 'z', attributionResellerId: 'r', paymentMode: 'FULL_PREPAY' }, 'k1');
    const b = await port.request({ slug: 's', pid: 'p2', zoneTo: 'z', attributionResellerId: 'r', paymentMode: 'FULL_PREPAY' }, 'k2');
    if (a.status !== 'quote' || b.status !== 'quote') throw new Error('no quote');
    const prix = await port.prix([a.quote.quoteId, b.quote.quoteId]);
    expect(prix.status === 'prix' && prix.prix.amountPaidAtCheckout).toBe(a.quote.buyerTotal + b.quote.buyerTotal);
    const paid = await port.payer([a.quote.quoteId, b.quote.quoteId], 'c', 'h');
    if (paid.status !== 'groupe') throw new Error('not paid');
    expect(paid.groupe.state).toBe('payment_pending');
    // The service's rule, certified: a read without one of the payment's own tokens is refused.
    const jeton = paid.groupe.commandes![1]!.buyerRef;
    expect(await port.etat(paid.groupe.groupId, '')).toEqual({ status: 'unreadable' });
    expect(await port.etat(paid.groupe.groupId, 'ref-demo-pas-le-sien')).toEqual({ status: 'unreadable' });
    expect((await port.etat(paid.groupe.groupId, jeton)).status === 'groupe').toBe(true);
    const deux = await port.etat(paid.groupe.groupId, jeton);
    expect(deux.status === 'groupe' && deux.groupe.state).toBe('confirmed');
  });

  it('« C\'est terminé » on one article forgets its line; the last one takes the record with it', () => {
    const garde = memoire();
    garderPanierPaye(
      { groupId: 'grp-1', holderRef: 'h', at: 'T', articles: [{ orderId: 'o1', buyerRef: 'r1', nom: 'A' }, { orderId: 'o2', buyerRef: 'r2', nom: 'B' }] },
      garde,
    );
    retirerArticlePaye('o1', garde);
    expect(panierPaye('grp-1', garde)?.articles.map((a) => a.orderId)).toEqual(['o2']);
    retirerArticlePaye('o2', garde);
    expect(panierPaye('grp-1', garde)).toBeUndefined();
  });

  it('BANDE-PAYEE — the record remembers « paid », and keeps remembering after one article is done', () => {
    const garde = memoire();
    garderPanierPaye(
      { groupId: 'grp-1', holderRef: 'h', at: 'T', payee: true, articles: [{ orderId: 'o1', buyerRef: 'r1', nom: 'A' }, { orderId: 'o2', buyerRef: 'r2', nom: 'B' }] },
      garde,
    );
    expect(panierPaye('grp-1', garde)?.payee).toBe(true);
    retirerArticlePaye('o1', garde);
    expect(panierPaye('grp-1', garde)?.payee).toBe(true);
    garderPanierPaye({ groupId: 'grp-2', holderRef: 'h', at: 'T', articles: [{ orderId: 'o3', buyerRef: 'r3', nom: 'C' }] }, garde);
    expect(panierPaye('grp-2', garde)?.payee).toBeUndefined();
    // COMMANDES-GARDEES-1 — a second panier never takes the first with it.
    expect(panierPaye('grp-1', garde)?.payee).toBe(true);
  });
});

/**
 * COLIS-FOURNISSEUR-1 (founder rulings 2026-09-23) — the panier's quotes name
 * the panier, so the service can price a package's ONE delivery; and an
 * article keeps its price (same ask, same key, same quote, same hold) while
 * nothing was added and its package is still whole.
 */
describe('COLIS-FOURNISSEUR-1 — a price kept while its package stays whole', () => {
  /** p1 and p2 leave from the same supplier; p3 alone. The fake answers like the service: the package's ids on the quote. */
  function colisService() {
    const asks: { pid: string; panier: readonly string[] | undefined; key: string }[] = [];
    const svc = service({ cleDansId: true });
    const port: PanierPort = {
      ...svc.port,
      async request(intent, key) {
        asks.push({ pid: intent.pid, panier: intent.panier, key });
        const r = await svc.port.request(intent, key);
        const membres = ['p1', 'p2'].filter((p) => intent.panier?.includes(p));
        return r.status === 'quote' && membres.length === 2 && membres.includes(intent.pid) ? { status: 'quote', quote: { ...r.quote, colis: membres } } : r;
      },
    };
    return { port, asks };
  }
  const P3 = { pid: 'p3', nom: 'Pagne tissé' };
  const full = (asks: ReturnType<typeof colisService>['asks'], pid: string) => asks.filter((a) => a.pid === pid);

  it('every ask names the whole panier', async () => {
    const { port, asks } = colisService();
    const r = await creerSourcePanier({ port, slug: 'aicha-4821', ville: 'Ouagadougou', resellerId: 'rs-1', articles: [...ARTICLES, P3], session: memoire(), garde: memoire(), doorGraceMs: 50 }).quoteSource('Gounghin');
    expect(r.status).toBe('ready');
    for (const a of asks) expect([...(a.panier ?? [])].sort()).toEqual(['p1', 'p2', 'p3']);
  });

  it('an article outside the package leaves: the package keeps its asks (same panier, same keys)', async () => {
    const { port, asks } = colisService();
    const session = memoire();
    const src = (articles: readonly { pid: string; nom: string }[]) =>
      creerSourcePanier({ port, slug: 'aicha-4821', ville: 'Ouagadougou', resellerId: 'rs-1', articles, session, garde: memoire(), doorGraceMs: 50 });
    await src([...ARTICLES, P3]).quoteSource('Gounghin');
    const avant = full(asks, 'p1');
    asks.length = 0;
    await src(ARTICLES).quoteSource('Gounghin');
    const apres = full(asks, 'p1');
    expect(apres.map((a) => a.key)).toEqual(avant.map((a) => a.key));
    expect([...(apres[0]!.panier ?? [])].sort()).toEqual(['p1', 'p2', 'p3']);
  });

  it('a package-mate leaves, or an article is added: the article is priced afresh, in the panier she has now', async () => {
    const { port, asks } = colisService();
    const session = memoire();
    const src = (articles: readonly { pid: string; nom: string }[]) =>
      creerSourcePanier({ port, slug: 'aicha-4821', ville: 'Ouagadougou', resellerId: 'rs-1', articles, session, garde: memoire(), doorGraceMs: 50 });
    await src([...ARTICLES, P3]).quoteSource('Gounghin');
    const avant = full(asks, 'p1').map((a) => a.key);
    // p2 — its package-mate — leaves: p1's share is no longer true.
    asks.length = 0;
    await src([ARTICLES[0]!, P3]).quoteSource('Gounghin');
    const sansP2 = full(asks, 'p1');
    expect(sansP2.map((a) => a.key)).not.toEqual(avant);
    expect([...(sansP2[0]!.panier ?? [])].sort()).toEqual(['p1', 'p3']);
    // An article is added: it may join a package, so everything is priced afresh.
    asks.length = 0;
    await src([ARTICLES[0]!, P3, { pid: 'p2', nom: 'Sac en cuir' }]).quoteSource('Gounghin');
    for (const a of asks) expect([...(a.panier ?? [])].sort()).toEqual(['p1', 'p2', 'p3']);
  });

  it('verifier M2 — a package priced half in, half alone is let go: fresh quotes at once, and a « Réessayer » after a second miss starts fresh too', async () => {
    const svc = service({ cleDansId: true });
    let incomplets = 1;
    const port: PanierPort = {
      ...svc.port,
      async prix(ids) {
        // The service's own refusal while the quotes disagree about their package.
        if (incomplets > 0 && ids.every((id) => id.includes('-A-'))) {
          incomplets -= 1;
          return { status: 'refused', reason: 'colis_incomplet' };
        }
        return svc.port.prix(ids);
      },
    };
    const session = memoire();
    const src = creerSourcePanier({ port, slug: 'aicha-4821', ville: 'Ouagadougou', resellerId: 'rs-1', articles: ARTICLES, session, garde: memoire(), doorGraceMs: 50 });
    const r = await src.quoteSource('Gounghin');
    expect(r.status, JSON.stringify(r)).toBe('ready');
    const cles = svc.j.requests.filter((x) => x.intent.pid === 'p1' && x.intent.paymentMode === 'FULL_PREPAY').map((x) => x.key);
    expect(cles, 'the same keys would re-serve the same quotes').toHaveLength(2);
    expect(cles[0]).not.toBe(cles[1]);

    // Twice in a row: refused by name — and the next ask takes fresh keys again.
    incomplets = 2;
    svc.j.requests.length = 0;
    const deux = await src.quoteSource('Gounghin');
    expect(deux).toMatchObject({ status: 'refused', reason: 'colis_incomplet' });
    svc.j.requests.length = 0;
    const encore = await src.quoteSource('Gounghin');
    expect(encore.status).toBe('ready');
    const avant = cles[1];
    expect(svc.j.requests.filter((x) => x.intent.pid === 'p1' && x.intent.paymentMode === 'FULL_PREPAY').every((x) => x.key !== avant)).toBe(true);
  });
});

/**
 * COMMANDES-GARDEES-1 (AUDIT-4 A-02) — the phone keeps every paid panier, ten
 * at most, not only the newest: a second panier never takes the first one's
 * tracking with it.
 */
describe('sp-paniers-payes:v1 — every paid panier this phone keeps', () => {
  const panier = (groupId: string, slug: string, ...orderIds: string[]) => ({
    groupId,
    holderRef: `h-${groupId}`,
    at: 'T',
    slug,
    articles: orderIds.map((o) => ({ orderId: o, buyerRef: `r-${o}`, nom: o, pid: `p-${o}` })),
  });

  it('a second panier keeps the first; newest first; each read by its own payment', () => {
    const garde = memoire();
    garderPanierPaye(panier('grp-1', 'aicha-4821', 'o1', 'o2'), garde);
    garderPanierPaye(panier('grp-2', 'mariam-1203', 'o3', 'o4'), garde);
    expect(paniersPayes(garde).map((p) => p.groupId)).toEqual(['grp-2', 'grp-1']);
    expect(panierPaye('grp-1', garde)?.holderRef).toBe('h-grp-1');
    expect([...pidsPayes('aicha-4821', garde)].sort()).toEqual(['p-o1', 'p-o2']);
    expect([...pidsPayes('mariam-1203', garde)].sort()).toEqual(['p-o3', 'p-o4']);
  });

  it('« C’est terminé » on an article touches only ITS panier; a failed payment forgets only its own', () => {
    const garde = memoire();
    garderPanierPaye(panier('grp-1', 'aicha-4821', 'o1', 'o2'), garde);
    garderPanierPaye(panier('grp-2', 'aicha-4821', 'o3', 'o4'), garde);
    retirerArticlePaye('o1', garde);
    expect(panierPaye('grp-1', garde)?.articles.map((a) => a.orderId)).toEqual(['o2']);
    expect(panierPaye('grp-2', garde)?.articles.map((a) => a.orderId)).toEqual(['o3', 'o4']);
    oublierPanierPaye('grp-2', garde);
    expect(paniersPayes(garde).map((p) => p.groupId)).toEqual(['grp-1']);
    retirerArticlePaye('o2', garde);
    expect(paniersPayes(garde)).toEqual([]);
    expect(garde.getItem(PANIERS_PAYES_CLE)).toBeNull();
  });

  it(`at most ${PANIERS_PAYES_MAX}: the oldest leaves first; the same payment kept again is updated in place`, () => {
    const garde = memoire();
    for (let i = 0; i <= PANIERS_PAYES_MAX; i++) garderPanierPaye(panier(`grp-${i}`, 's', `o${i}a`, `o${i}b`), garde);
    expect(paniersPayes(garde)).toHaveLength(PANIERS_PAYES_MAX);
    expect(panierPaye('grp-0', garde)).toBeUndefined();
    garderPanierPaye({ ...panier('grp-5', 's', 'o5a', 'o5b'), payee: true }, garde);
    expect(paniersPayes(garde)).toHaveLength(PANIERS_PAYES_MAX);
    expect(panierPaye('grp-5', garde)?.payee).toBe(true);
    expect(paniersPayes(garde).findIndex((p) => p.groupId === 'grp-5')).toBe(PANIERS_PAYES_MAX - 5);
  });

  it('the one-slot record of earlier builds is still hers — read as the oldest, folded in on the next write', () => {
    const garde = memoire();
    garde.setItem(PANIER_PAYE_CLE, JSON.stringify({ ...panier('grp-ancien', 's', 'oa', 'ob'), payee: true }));
    expect(panierPaye('grp-ancien', garde)?.payee).toBe(true);
    garderPanierPaye(panier('grp-neuf', 's', 'on', 'om'), garde);
    expect(paniersPayes(garde).map((p) => p.groupId)).toEqual(['grp-neuf', 'grp-ancien']);
    expect(garde.getItem(PANIER_PAYE_CLE)).toBeNull();
  });

  it('a malformed entry is nothing and its neighbours survive; a dead storage never crashes', () => {
    const garde = memoire();
    garde.setItem(PANIERS_PAYES_CLE, JSON.stringify([{ groupId: 'x' }, panier('grp-1', 's', 'o1', 'o2')]));
    expect(paniersPayes(garde).map((p) => p.groupId)).toEqual(['grp-1']);
    garde.setItem(PANIERS_PAYES_CLE, 'not json');
    expect(paniersPayes(garde)).toEqual([]);
    const dead = {
      getItem: () => { throw new Error('quota'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('quota'); },
    } as unknown as Storage;
    expect(() => garderPanierPaye(panier('g', 's', 'o1', 'o2'), dead)).not.toThrow();
    expect(paniersPayes(dead)).toEqual([]);
    expect(() => retirerArticlePaye('o1', dead)).not.toThrow();
    expect(() => oublierPanierPaye('g', dead)).not.toThrow();
  });
});

describe('PORTE-AUTRE-TELEPHONE-1 — a panier paid at the door tells her account the key of each article it can open', () => {
  it('a door panier: each single article carries the panier key; an article inside a package does not; a prepaid panier carries none', async () => {
    const run = async (mode: 'A' | 'B', colis: readonly { packageId: string; orderIds: readonly string[] }[] = []) => {
      const svc = service({
        payer: {
          status: 'groupe',
          groupe: {
            groupId: 'grp-abc', state: 'payment_pending', amountPaidAtCheckout: 2_500, amountDueAtDelivery: 36_500, articles: [],
            commandes: [{ orderId: `ord-q-p1-${mode}`, buyerRef: 'ref-1' }, { orderId: `ord-q-p2-${mode}`, buyerRef: 'ref-2' }],
            ...(colis.length > 0 ? { colis } : {}),
          },
        } as never,
      });
      const dits: { orderId: string; porte?: string; payee?: true }[] = [];
      const s = creerSourcePanier({
        port: svc.port, slug: 'aicha-4821', ville: 'Ouagadougou', resellerId: 'rs-1', articles: ARTICLES,
        session: memoire(), garde: memoire(), doorGraceMs: 50, rattacher: (c) => { dits.push(c); },
      });
      const r = await s.quoteSource('Gounghin');
      if (r.status !== 'ready') throw new Error('price');
      expect((await r.reserve(mode)).status).toBe('reserved');
      await r.commander(mode, 0);
      return { dits, titulaire: svc.j.payes[0]!.holderRef };
    };
    const porte = await run('B');
    expect(porte.dits.map((d) => [d.orderId, d.porte])).toEqual([['ord-q-p1-B', porte.titulaire], ['ord-q-p2-B', porte.titulaire]]);
    const colis = await run('B', [{ packageId: 'pk-1', orderIds: ['ord-q-p2-B'] }]);
    expect(colis.dits.map((d) => [d.orderId, d.porte])).toEqual([['ord-q-p1-B', colis.titulaire], ['ord-q-p2-B', undefined]]);
    const prepaye = await run('A');
    expect(prepaye.dits.every((d) => d.porte === undefined)).toBe(true);
  });
});
