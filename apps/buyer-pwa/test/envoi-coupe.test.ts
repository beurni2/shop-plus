import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCliente } from '../src/cliente/flow';
import { fetchClienteQuote, MODES_WIRE } from '../src/cliente/quote-model';
import { commandIdFor, forgetRequestKey, httpQuotePort, orderCommandIdFor, requestKeyFor } from '../src/cliente/quote-port';
import { httpPanierPort } from '../src/cliente/panier-port';
import { creerSourcePanier } from '../src/cliente/panier-source';
import type { ClienteProduit } from '../src/cliente/screens';

/**
 * ═══ ENVOI-COUPÉ — after « Payer », an answer that never arrives WAITS ═══
 *
 * THE RULE KEPT (SP-I13, « no duplicate charge on retry »; Ten Laws #2,
 * « provider webhooks are the only payment truth »): `POST /checkout/order`
 * starts the charge on the service. When its answer is lost on the way back —
 * a fetch that rejects after sending, a body that cannot be read, a reply with
 * no name — or names a fault the service only reaches AFTER the order is saved
 * (`leg_key_not_durable`, `provider_amount_divergence`) or names an order it
 * cannot show (`not_found`, `unknown_order`), the order may exist and the
 * operator's prompt may already be on her phone. She is never told « Rien n’a
 * été payé ». She is told the connection cut while sending, that a payment
 * prompt is for THIS order, and she is given ONE action: it sends the SAME
 * order again — the same command id, the same quote, the same holder — and
 * lands on « Nous attendons l’opérateur » or the order's real state. No new
 * price is offered before that answer. A refusal the service names BEFORE any
 * charge keeps its own card and its « Rien n’a été payé ».
 *
 * THE WALK DRIVES THE REAL FLOW: `createCliente`, the real quote model, the
 * real http port, `orderCommandIdFor` on a session store — the wiring
 * `main.ts` gives it. No app code is stubbed. Only the DOM container and
 * `globalThis.fetch` are doubled.
 *
 * ═══ THE FETCH DOUBLE, AND ITS BOUNDS ═══
 *
 * It answers what the Worker answers and keeps the order's book the way
 * `services/storefront-service/worker/order-do.ts` `create` keeps it:
 *  · a command whose ACCEPTED answer is stored replays it (the replay road),
 *    whatever the clock;
 *  · otherwise the hold is checked first (`decideCreateOrder`): it lasts two
 *    minutes from the reserve (`RESERVATION_TTL_MS`), and past it the answer
 *    is `reservation_expired`, nothing written;
 *  · an order that exists and has not failed answers as it stands, whatever
 *    the command id (« never a second order, never a second charge »);
 *  · an order at `payment_failed` takes a retry: a NEW attempt, under the
 *    order's ONE leg key, minted at its first attempt and reused after;
 *  · a refusal is never stored — it is decided again on every command;
 *  · a post-save stop (`leg_key_not_durable`, `provider_amount_divergence`, the
 *    producer's `out_of_stock`) leaves the order at `payment_failed` with its attempt.
 * The cut is applied to the ANSWER only: the book has already changed when
 * the phone loses the reply. The real Worker's side of this is walked in
 * `services/storefront-service/test/commande-perdue.e2e.test.ts`.
 * Nothing here claims anything about appearance.
 */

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

async function souffler(fois = 6): Promise<void> {
  for (let i = 0; i < fois; i += 1) await vi.advanceTimersByTimeAsync(0);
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

/* ─────────────────── the Worker, as `globalThis.fetch` answers ─────────────────── */

const BASE = 'https://svc.example';
const LISTE = 'L'.repeat(32);

/** What the phone gets back for one create — the book has already moved. */
type Coupe =
  | 'rien' // the answer arrives
  | 'jette' // the fetch rejects after the Worker acted
  | 'illisible' // a 200 whose body cannot be parsed
  | 'sans-nom' // a 500 with no name
  | 'pas-une-commande' // a 200 JSON that is not an order
  | { readonly nom: string; readonly status: number }; // a named answer, as the router frames it

/** Saved, then ended by name: the Worker wrote the order and its attempt, then stopped (`order-do.ts` `endAttemptOnFault`). */
const SAUVEGARDEE_PUIS_ARRETEE = new Set(['leg_key_not_durable', 'provider_amount_divergence', 'out_of_stock']);

interface Appel {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown>;
}

interface Livre {
  /** quoteId → the order as the Worker holds it: its state, and each attempt's leg key */
  commandes: Map<string, { state: string; attempts: string[] }>;
  /** commandId → the accepted answer the Worker stored */
  results: Map<string, Record<string, unknown>>;
  /** quoteId → when her hold runs out (ms) */
  tenues: Map<string, number>;
  /** leg keys minted so far — one per order, reused by every retry */
  clesMintees: number;
}

/** `RESERVATION_TTL_MS` (packages/commerce-core/src/reservation.ts): the hold lasts two minutes. */
const TENUE_MS = 2 * 60 * 1000;

const reponse = (status: number, body: unknown): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;
const illisible = (status: number): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => { throw new SyntaxError('Unexpected end of JSON input'); } }) as unknown as Response;

function devis(mode: string): Record<string, unknown> {
  const porte = mode === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
  return {
    quoteId: porte ? 'q-pagne-porte' : 'q-pagne-plein',
    paymentMode: mode,
    productSubtotal: 11_500,
    deliveryFee: 1_000,
    buyerTotal: 12_500,
    amountPaidAtCheckout: porte ? 1_000 : 12_500,
    amountDueAtDelivery: porte ? 11_500 : 0,
    expiry: '2100-01-01T00:00:00.000Z',
  };
}

function vue(quoteId: string, state: string): Record<string, unknown> {
  return { orderId: `ord-${quoteId}`, state, amountPaidAtCheckout: 12_500, amountDueAtDelivery: 0, doorLeg: 'none' };
}

/**
 * The create, decided on the book exactly as `order-do.ts` `create` decides it
 * (cited above), then cut on the way back according to `coupe`.
 */
function creer(livre: Livre, body: Record<string, unknown>, coupe: Coupe, premiereCharge: 'accepte' | 'echoue'): Response {
  const quoteId = String(body['quoteId']);
  const cmd = String(body['commandId']);
  const decider = (): { status: number; body: Record<string, unknown> } => {
    const stocke = livre.results.get(cmd);
    if (stocke !== undefined) return { status: 200, body: stocke };
    const tenue = livre.tenues.get(quoteId);
    if (tenue === undefined) return { status: 422, body: { error: 'quote_not_reserved' } };
    if (Date.now() > tenue) return { status: 422, body: { error: 'reservation_expired' } };
    if (typeof coupe === 'object' && !SAUVEGARDEE_PUIS_ARRETEE.has(coupe.nom) && coupe.nom !== 'not_found' && coupe.nom !== 'unknown_order') {
      // a refusal named BEFORE any charge: nothing written, nothing stored
      return { status: coupe.status, body: { error: coupe.nom } };
    }
    const existante = livre.commandes.get(quoteId);
    if (existante !== undefined && existante.state !== 'payment_failed') {
      return { status: 200, body: { ...vue(quoteId, existante.state), buyerRef: 'ref-elle' } };
    }
    const cle = existante?.attempts[0] ?? `leg-${(livre.clesMintees += 1)}`;
    const tentatives = [...(existante?.attempts ?? []), cle];
    if (typeof coupe === 'object' && SAUVEGARDEE_PUIS_ARRETEE.has(coupe.nom)) {
      livre.commandes.set(quoteId, { state: 'payment_failed', attempts: tentatives });
      return { status: 422, body: { error: coupe.nom } };
    }
    const state = existante === undefined && premiereCharge === 'echoue' ? 'payment_failed' : 'payment_pending';
    livre.commandes.set(quoteId, { state, attempts: tentatives });
    const answer = { ...vue(quoteId, state), buyerRef: 'ref-elle' };
    livre.results.set(cmd, answer);
    return { status: 200, body: answer };
  };
  const d = decider();
  if (coupe === 'rien') return reponse(d.status, d.body);
  if (coupe === 'jette') throw new TypeError('Failed to fetch');
  if (coupe === 'illisible') return illisible(200);
  if (coupe === 'sans-nom') return reponse(500, { message: 'internal' });
  if (coupe === 'pas-une-commande') return reponse(200, { ok: true });
  // the ambiguous names: the router could not read the object's answer
  if (coupe.nom === 'not_found' || coupe.nom === 'unknown_order') return reponse(404, { error: coupe.nom });
  return reponse(d.status, d.body);
}

function worker(args: { coupes: Coupe[]; premiereCharge?: 'accepte' | 'echoue' }): { appels: Appel[]; livre: Livre; fetch: typeof fetch } {
  const appels: Appel[] = [];
  const livre: Livre = { commandes: new Map(), results: new Map(), tenues: new Map(), clesMintees: 0 };
  let creations = 0;
  const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = String(input).slice(BASE.length);
    const method = init?.method ?? 'GET';
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    appels.push({ method, path, body });
    if (path === '/checkout/quote') return reponse(200, devis(String(body['paymentMode'])));
    const reserve = /^\/checkout\/quote\/([^/]+)\/reserve$/.exec(path);
    if (reserve) {
      const expire = Date.now() + TENUE_MS;
      livre.tenues.set(reserve[1]!, expire);
      return reponse(200, { status: 'reserved', reservationId: `res-${reserve[1]}`, expiresAt: new Date(expire).toISOString(), holdMs: TENUE_MS });
    }
    if (path === '/checkout/order' && method === 'POST') {
      const coupe = args.coupes[creations] ?? 'rien';
      creations += 1;
      return creer(livre, body, coupe, args.premiereCharge ?? 'accepte');
    }
    const lecture = /^\/checkout\/order\/ord-([^/]+)$/.exec(path);
    if (lecture && method === 'GET') {
      const c = livre.commandes.get(lecture[1]!);
      return c === undefined ? reponse(404, { error: 'unknown_order' }) : reponse(200, vue(lecture[1]!, c.state));
    }
    return reponse(404, { error: 'not_found' });
  };
  return { appels, livre, fetch: impl as typeof fetch };
}

const PRODUIT: ClienteProduit = {
  shopName: 'Chez Awa',
  prenom: 'Awa',
  slug: 'chez-awa',
  productName: 'Pagne tissé main',
  zone: 'Gounghin',
  priceFcfa: 11_500,
  assetRefs: [],
  inStock: true,
};

/** C1 → C3 (where she lives) → C4 → C5 → « Payer », mode A. */
async function jusquAPayer(c: FauxConteneur): Promise<void> {
  expect(c.innerHTML).toContain('data-screen="C1"');
  presser(c, 'commander');
  presser(c, 'quartier-ouvrir');
  presser(c, 'zone', { 'data-zone': 'Gounghin' });
  presser(c, 'quartier-confirmer');
  taper(c, 'phone', '70 12 34 56');
  taper(c, 'repere', 'Face à la pharmacie du marché');
  presser(c, 'continuer-c3');
  await souffler();
  expect(c.innerHTML).toContain('data-screen="C4"');
  presser(c, 'continuer-c4');
  expect(c.innerHTML).toContain('data-screen="C5"');
  presser(c, 'choix-paiement', { 'data-mode': 'A' });
  presser(c, 'payer');
  await souffler();
}

const creations = (appels: Appel[]): Appel[] => appels.filter((a) => a.method === 'POST' && a.path === '/checkout/order');

const TITRE = 'Nous n’avons pas reçu la réponse pour votre commande.';
const REFUS_APRES_RENVOI = 'Si votre téléphone vous a quand même fait payer, votre argent vous revient.';
const PHRASE = 'Si votre téléphone vous demande de payer, c’est pour cette commande.';
const BOUTON = 'Vérifier ma commande';

/** The waiting card, as she must find it: its words, ONE action, and no road to a new price. */
function carteDAttente(c: FauxConteneur): void {
  const ecran = /data-screen="([^"]+)"(?: data-motif="([^"]+)")?/.exec(c.innerHTML);
  const corps = /cl-sub-body">([^<]*)/.exec(c.innerHTML)?.[1] ?? '';
  expect(c.innerHTML, `the waiting card, not ${ecran?.[1] ?? '?'} ${ecran?.[2] ?? ''} « ${corps} »`).toContain('data-screen="ENVOI-COUPE"');
  const lu = lisible(c.innerHTML);
  expect(lu).toContain(TITRE);
  expect(lu).toContain(PHRASE);
  expect(lu).toContain(BOUTON);
  expect(lu, 'the service may have charged: never the no-money sentence').not.toContain('Rien n’a été payé');
  expect(c.innerHTML.match(/class="cl-cta[ "]/g) ?? [], 'ONE action').toHaveLength(1);
  expect(c.innerHTML).toContain('data-action="verifier-commande"');
  for (const action of ['retour-c3', 'retour-c4', 'reessayer-prix', 'prix-a-jour', 'payer', 'voir-boutique']) {
    expect(c.innerHTML, `no road to a new price before the answer: ${action}`).not.toContain(`data-action="${action}"`);
  }
}

describe('ENVOI-COUPÉ — one attempt, one command id, for the page’s life', () => {
  it('a retry attempt asked twice gives the same id; a new attempt or another order gives a new one', () => {
    const session = memoire();
    const premier = orderCommandIdFor('q-memo-1', 1, session);
    expect(premier).toBeDefined();
    expect(orderCommandIdFor('q-memo-1', 1, session), 'the same attempt, asked again').toBe(premier);
    expect(orderCommandIdFor('q-memo-1', 2, session), 'a deliberate new try').not.toBe(premier);
    expect(orderCommandIdFor('q-memo-2', 1, session), 'another order').not.toBe(premier);
    expect(orderCommandIdFor('q-memo-1', 0, session), 'attempt 0 keeps its own slot').not.toBe(premier);
    // attempt 0 stays where it was: the session slot that survives a reload
    expect(session.getItem('sp-quote-cmd:q-memo-1#order#0')).toBe(orderCommandIdFor('q-memo-1', 0, session));
    // a retry is never written to the session: a reload starts it fresh
    expect([...Array(session.length).keys()].map((i) => session.key(i))).toEqual(['sp-quote-cmd:q-memo-1#order#0']);
  });

  it('with no storage at all, attempt 0 asked twice still gives the same id', () => {
    const premier = orderCommandIdFor('q-memo-3', 0);
    expect(premier).toBeDefined();
    expect(orderCommandIdFor('q-memo-3', 0), 'the same attempt, asked again, no storage').toBe(premier);
    expect(orderCommandIdFor('q-memo-3', 1), 'a deliberate new try').not.toBe(premier);
  });

  it('with a storage that refuses to write, attempt 0 asked twice still gives the same id', () => {
    const refuse = memoire();
    refuse.setItem = () => { throw new Error('QuotaExceededError'); };
    const premier = orderCommandIdFor('q-memo-4', 0, refuse);
    expect(premier).toBeDefined();
    expect(orderCommandIdFor('q-memo-4', 0, refuse), 'the same attempt, asked again').toBe(premier);
  });
});

describe('ENVOI-COUPÉ — after « Payer », a lost or unreadable answer waits on the SAME order', () => {
  const vraiHTMLElement = globalThis.HTMLElement as unknown;
  const vraiFetch = globalThis.fetch;
  let arrets: Array<() => void> = [];

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as Record<string, unknown>)['HTMLElement'] = FauxElement;
  });

  afterEach(() => {
    for (const arreter of arrets) arreter();
    arrets = [];
    (globalThis as Record<string, unknown>)['HTMLElement'] = vraiHTMLElement;
    globalThis.fetch = vraiFetch;
    vi.useRealTimers();
  });

  /** The flow, wired the way `main.ts` wires it: request keys, command ids and order ids on a session store. */
  function monter(w: { fetch: typeof fetch }, listeRef?: string): FauxConteneur {
    globalThis.fetch = w.fetch;
    const session = memoire();
    const port = httpQuotePort(BASE);
    const c = fauxConteneur();
    arrets.push(
      createCliente(c as unknown as HTMLElement, {
        produit: PRODUIT,
        quoteSource: (quartier) =>
          fetchClienteQuote(
            port,
            { slug: 'chez-awa', pid: 'pv-pagne', zoneTo: `${quartier}, Ouagadougou`, attributionResellerId: 'rs-0001' },
            (intent) => requestKeyFor(intent, session),
            (quoteId) => commandIdFor(quoteId, session),
            1_000,
            (quoteId, essai) => orderCommandIdFor(quoteId, essai, session),
            listeRef,
          ),
      }),
    );
    return c;
  }

  const PERDUES: Array<[string, Coupe]> = [
    ['the fetch rejects after the Worker acted', 'jette'],
    ['a 200 whose body cannot be read', 'illisible'],
    ['a 500 with no name', 'sans-nom'],
    ['a 200 that is not an order', 'pas-une-commande'],
    ['the post-save fault leg_key_not_durable', { nom: 'leg_key_not_durable', status: 422 }],
    ['the post-charge fault provider_amount_divergence', { nom: 'provider_amount_divergence', status: 422 }],
    ['the router could not read the order’s answer (not_found)', { nom: 'not_found', status: 404 }],
    ['the order exists but cannot be shown (unknown_order)', { nom: 'unknown_order', status: 404 }],
  ];

  for (const [quoi, coupe] of PERDUES) {
    it(`${quoi} ⇒ the waiting card; « ${BOUTON} » sends the SAME order and lands on C6`, async () => {
      const w = worker({ coupes: [coupe] });
      const c = monter(w);
      await jusquAPayer(c);

      expect(creations(w.appels), 'the order was asked once').toHaveLength(1);
      carteDAttente(c);

      presser(c, 'verifier-commande');
      // while it is on the wire: the sending screen, never the card with a live button
      expect(c.innerHTML, 'in flight: not the waiting card').not.toContain('data-screen="ENVOI-COUPE"');
      expect(c.innerHTML).not.toContain('data-action="verifier-commande"');
      // PIN EVOLVED (R4-SUITE): « envoi » until the service answers — the
      // operator sentence is said only once there is an order to say it about.
      expect(c.innerHTML).toContain('data-etat="envoi"');
      expect(c.innerHTML).not.toContain('data-etat="operateur"');
      await souffler();

      const envois = creations(w.appels);
      expect(envois, 'one press, one request').toHaveLength(2);
      expect(envois[1]!.body['commandId'], 'the SAME command id').toBe(envois[0]!.body['commandId']);
      expect(envois[1]!.body['quoteId']).toBe(envois[0]!.body['quoteId']);
      expect(envois[1]!.body['holderRef']).toBe(envois[0]!.body['holderRef']);
      expect(w.livre.commandes.size, 'one order').toBe(1);
      const tentatives = w.livre.commandes.get('q-pagne-plein')!.attempts;
      if (typeof coupe === 'object' && SAUVEGARDEE_PUIS_ARRETEE.has(coupe.nom)) {
        // the fault ended the first attempt; the re-send is the service's own retry
        expect(tentatives, 'two attempts: the one the fault ended, and the retry').toHaveLength(2);
        expect(new Set(tentatives).size, 'under the SAME leg key: it cannot collect twice').toBe(1);
      } else {
        expect(tentatives, 'the re-send moved nothing in the book').toHaveLength(1);
      }
      expect(w.livre.clesMintees, 'one leg key for the order').toBe(1);
      expect(c.innerHTML, 'she reaches the operator step').toContain('data-screen="C6"');
      expect(c.innerHTML).toContain('data-etat="attente-operateur"');
      expect(lisible(c.innerHTML)).not.toContain('Rien n’a été payé');
    });
  }

  it('R4-SUITE — the page reloads while her order is unanswered: it comes back on the waiting card, never on the payment choice, and its button sends THAT order again', async () => {
    const w = worker({ coupes: ['jette'] });
    globalThis.fetch = w.fetch;
    const session = memoire();
    const port = httpQuotePort(BASE);
    const ouvrir = (): FauxConteneur => {
      const c = fauxConteneur();
      arrets.push(
        createCliente(c as unknown as HTMLElement, {
          produit: PRODUIT,
          quoteSource: (quartier) =>
            fetchClienteQuote(
              port,
              { slug: 'chez-awa', pid: 'pv-pagne', zoneTo: `${quartier}, Ouagadougou`, attributionResellerId: 'rs-0001' },
              (intent) => requestKeyFor(intent, session),
              (quoteId) => commandIdFor(quoteId, session),
              1_000,
              (quoteId, essai) => orderCommandIdFor(quoteId, essai, session),
            ),
          reprise: {
            lien: 'chez-awa#pv-pagne',
            storage: session,
            etatCommande: async () => ({ status: 'unreachable' }),
            remise: async () => ({ status: 'unreachable' }),
          },
        }),
      );
      return c;
    };
    const avant = ouvrir();
    await jusquAPayer(avant);
    carteDAttente(avant);
    for (const arreter of arrets.splice(0)) arreter();

    // The same tab, reloaded: what she left was a sent order with no answer.
    const apres = ouvrir();
    await souffler();
    carteDAttente(apres);
    expect(apres.innerHTML, 'no payment choice to start another order from').not.toContain('data-action="choix-paiement"');
    expect(apres.innerHTML).not.toContain('data-action="payer"');
    expect(apres.innerHTML).not.toContain('data-action="retour-c4"');
    presser(apres, 'verifier-commande');
    await souffler();
    const envois = creations(w.appels);
    expect(envois, 'the lost one, and the one her button sent').toHaveLength(2);
    expect(envois[1]!.body['commandId'], 'the SAME command').toBe(envois[0]!.body['commandId']);
    expect(envois[1]!.body['quoteId'], 'on the SAME price').toBe(envois[0]!.body['quoteId']);
    expect(w.livre.commandes.size, 'one order').toBe(1);
    expect(apres.innerHTML).toContain('data-screen="C6"');
  });

  it('a second lost answer keeps her on the waiting card, the button still there; each press is ONE request', async () => {
    const w = worker({ coupes: ['jette', 'jette'] });
    const c = monter(w);
    await jusquAPayer(c);
    carteDAttente(c);
    presser(c, 'verifier-commande');
    await souffler();
    carteDAttente(c);
    expect(creations(w.appels)).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(creations(w.appels), 'nothing fires by itself').toHaveLength(2);
    presser(c, 'verifier-commande');
    await souffler();
    expect(creations(w.appels)).toHaveLength(3);
    expect(new Set(creations(w.appels).map((a) => a.body['commandId'])).size, 'one command id throughout').toBe(1);
    expect(c.innerHTML).toContain('data-screen="C6"');
  });

  it('on a RETRY after a failed payment, the waiting card replays the retry’s own command id — never a third one', async () => {
    const w = worker({ coupes: ['rien', 'jette'], premiereCharge: 'echoue' });
    const c = monter(w);
    await jusquAPayer(c);
    // her first payment failed: C6 says so and offers the retry
    expect(c.innerHTML).toContain('data-etat="echec"');
    presser(c, 'reessayer-paiement');
    await souffler();
    carteDAttente(c);
    presser(c, 'verifier-commande');
    await souffler();

    const ids = creations(w.appels).map((a) => String(a.body['commandId']));
    expect(ids).toHaveLength(3);
    expect(ids[1], 'a deliberate retry is a new command').not.toBe(ids[0]);
    expect(ids[2], 'the replay is the retry’s own command').toBe(ids[1]);
    expect(w.livre.commandes.size).toBe(1);
    expect(w.livre.commandes.get('q-pagne-plein')!.attempts, 'two deliberate tries, two attempts').toHaveLength(2);
    expect(c.innerHTML).toContain('data-etat="attente-operateur"');
  });

  /**
   * R4-SUITE — with no way back while a payment is on its way,
   * the failed-payment screen keeps the pack's « Retour » (B40): her order is
   * KNOWN failed, so she may go back to the payment choice and change her
   * mind. A payment from there is a new attempt on that order, as
   * « Réessayer » is — never a replay of the failed one.
   */
  it('after a payment that failed, « Retour » takes her back to the payment choice; paying again is a new attempt on the same order', async () => {
    const w = worker({ coupes: [], premiereCharge: 'echoue' });
    const c = monter(w);
    await jusquAPayer(c);
    expect(c.innerHTML).toContain('data-etat="echec"');
    presser(c, 'retour-echec');
    expect(c.innerHTML, 'back on the payment choice').toContain('data-screen="C5"');
    expect(c.innerHTML).toContain('data-action="payer"');
    expect(c.innerHTML, 'and from there, back to the delivery choice').toContain('data-action="retour-c4"');
    presser(c, 'payer');
    await souffler();
    const ids = creations(w.appels).map((a) => String(a.body['commandId']));
    expect(ids).toHaveLength(2);
    expect(ids[1], 'a new attempt, never the failed answer replayed').not.toBe(ids[0]);
    expect(w.livre.commandes.size, 'the same order').toBe(1);
    expect(w.livre.commandes.get('q-pagne-plein')!.attempts).toHaveLength(2);
    expect(c.innerHTML).toContain('data-etat="attente-operateur"');
  });

  it('the gift-list road: the lost create waits too, and the replay carries the same liste and command', async () => {
    const w = worker({ coupes: ['jette'] });
    const c = monter(w, LISTE);
    await jusquAPayer(c);
    carteDAttente(c);
    presser(c, 'verifier-commande');
    await souffler();
    const envois = creations(w.appels);
    expect(envois).toHaveLength(2);
    expect(envois[0]!.body['listeRef']).toBe(LISTE);
    expect(envois[1]!.body['listeRef']).toBe(LISTE);
    expect(envois[1]!.body['commandId']).toBe(envois[0]!.body['commandId']);
    expect(c.innerHTML).toContain('data-screen="C6"');
  });

  for (const faute of ['leg_key_not_durable', 'provider_amount_divergence']) {
    it(`a fault (${faute}), then her hold runs out before she presses: the service names reservation_expired, and the card keeps its title and way on but never says « Rien n’a été payé »`, async () => {
      const w = worker({ coupes: [{ nom: faute, status: 422 }] });
      const c = monter(w);
      await jusquAPayer(c);
      carteDAttente(c);

      await vi.advanceTimersByTimeAsync(TENUE_MS + 1_000);
      expect(creations(w.appels), 'nothing fires by itself').toHaveLength(1);
      presser(c, 'verifier-commande');
      await souffler();

      expect(creations(w.appels)).toHaveLength(2);
      expect(c.innerHTML).toContain('data-screen="REFUS"');
      expect(c.innerHTML).toContain('data-motif="reservation_expired"');
      const lu = lisible(c.innerHTML);
      expect(lu, 'its own title').toContain('Le temps de garde est passé.');
      expect(c.innerHTML, 'its own way on').toContain('data-action="prix-a-jour"');
      expect(lu, 'the sentence for a re-send').toContain(REFUS_APRES_RENVOI);
      expect(lu, 'her phone may have been asked: never the no-money sentence').not.toContain('Rien n’a été payé');
      expect(w.livre.commandes.get('q-pagne-plein')!.attempts, 'refused before anything was written').toHaveLength(1);
    });
  }

  it('a panier: its ONE payment named a fault after the charge, then the service is still finishing that attempt (paiement_occupe) — she stays on the waiting card, never told nothing was paid', async () => {
    // `payment-group-do.ts`: a divergence ends the group's attempt and is
    // refused by name (422); a re-send while every order has not yet heard
    // that end is `paiement_occupe` (503). The router frames both `{ error }`.
    const PRIX_PANIER: Record<string, number> = { 'pv-robe': 11_500, 'pv-sac': 18_500 };
    const paiements: Array<Record<string, unknown>> = [];
    const reponses = [reponse(422, { error: 'provider_amount_divergence' }), reponse(503, { error: 'paiement_occupe' })];
    const appels: Appel[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const path = String(input).slice(BASE.length);
      const method = init?.method ?? 'GET';
      const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
      appels.push({ method, path, body });
      if (path === '/checkout/quote') {
        const pid = String(body['pid']);
        const mode = String(body['paymentMode']);
        const porte = mode === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
        const prix = PRIX_PANIER[pid] ?? 0;
        return reponse(200, {
          quoteId: `q-${pid}-${porte ? 'porte' : 'plein'}`, paymentMode: mode, productSubtotal: prix, deliveryFee: 1_000,
          buyerTotal: prix + 1_000, amountPaidAtCheckout: porte ? 1_000 : prix + 1_000, amountDueAtDelivery: porte ? prix : 0,
          expiry: '2100-01-01T00:00:00.000Z',
        });
      }
      const reserve = /^\/checkout\/quote\/([^/]+)\/reserve$/.exec(path);
      if (reserve) {
        return reponse(200, { status: 'reserved', reservationId: `res-${reserve[1]}`, expiresAt: new Date(Date.now() + TENUE_MS).toISOString(), holdMs: TENUE_MS });
      }
      if (path === '/checkout/group/price') {
        const ids = body['quoteIds'] as string[];
        const porte = ids.every((id) => id.endsWith('-porte'));
        const produit = ids.reduce((n, id) => n + (PRIX_PANIER[id.slice(2).replace(/-(porte|plein)$/, '')] ?? 0), 0);
        const livraison = 1_000 * ids.length;
        return reponse(200, {
          paymentMode: porte ? 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR' : 'FULL_PREPAY', articles: ids.length, livraisons: ids.length,
          amountPaidAtCheckout: porte ? livraison : produit + livraison, amountDueAtDelivery: porte ? produit : 0,
          deliveryTotal: livraison, productTotal: produit,
        });
      }
      if (path === '/checkout/group' && method === 'POST') {
        paiements.push(body);
        return reponses[paiements.length - 1] ?? reponse(503, { error: 'paiement_occupe' });
      }
      return reponse(404, { error: 'not_found' });
    }) as typeof fetch;
    const session = memoire();
    const source = creerSourcePanier({
      port: httpPanierPort(BASE),
      slug: 'chez-awa',
      ville: 'Ouagadougou',
      resellerId: 'rs-0001',
      articles: [
        { pid: 'pv-robe', nom: 'Robe bogolan' },
        { pid: 'pv-sac', nom: 'Sac en cuir' },
      ],
      session,
      garde: undefined,
      doorGraceMs: 1_000,
    });
    const c = fauxConteneur();
    arrets.push(
      createCliente(c as unknown as HTMLElement, {
        produit: { ...PRODUIT, productName: 'Votre panier · 2 articles', priceFcfa: 0 },
        quoteSource: source.quoteSource,
        panier: {
          articles: [
            { nom: 'Robe bogolan', prixFcfa: 11_500 },
            { nom: 'Sac en cuir', prixFcfa: 18_500 },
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
    expect(paiements, 'one payment asked').toHaveLength(1);
    carteDAttente(c);

    presser(c, 'verifier-commande');
    await souffler();
    expect(paiements, 'one press, one request').toHaveLength(2);
    expect(paiements[1]!['commandId'], 'the SAME payment command').toBe(paiements[0]!['commandId']);
    expect(paiements[1]!['quoteIds']).toEqual(paiements[0]!['quoteIds']);
    carteDAttente(c);
  });

  const AVANT_LA_CHARGE: Array<[string, number, string]> = [
    ['quote_not_reserved', 422, 'Demandez un prix à jour, puis payez.'],
    ['reservation_expired', 422, 'Nous gardons une commande un court moment.'],
    ['reseller_paused', 422, 'La vendeuse ne prend pas de commandes pour le moment.'],
    ['out_of_stock', 422, 'Quelqu’un a pris le dernier.'],
  ];
  for (const [nom, status, phrase] of AVANT_LA_CHARGE) {
    it(`a refusal named before any charge (${nom}) keeps its own card and « Rien n’a été payé »`, async () => {
      const w = worker({ coupes: [{ nom, status }] });
      const c = monter(w);
      await jusquAPayer(c);
      expect(c.innerHTML).toContain('data-screen="REFUS"');
      expect(c.innerHTML).toContain(`data-motif="${nom}"`);
      expect(c.innerHTML).not.toContain('data-screen="ENVOI-COUPE"');
      const lu = lisible(c.innerHTML);
      expect(lu).toContain(phrase);
      expect(lu).toContain('Rien n’a été payé');
    });
  }
});

/**
 * ═══ A PRICE THAT RAN OUT NEVER STARTS A SECOND ORDER WHILE THE FIRST MAY BE PAID ═══
 *
 * The rule batch 22 kept for a changed voice note, on the two roads that ask
 * for a NEW price: « Payer » on a price her phone reads as run out, and
 * « Voir le prix à jour » after the service says it ran out. Her first order
 * was sent and its answer has not come back: the operator's prompt may be on
 * her phone. A new price is a new order, so neither road may make one.
 *
 * THIS DOUBLE keeps the quote road too, as the Worker keeps it: one request key
 * is one quote (asked again, the same quote and the same expiry), a NEW key is
 * a new quote; a hold on a price past its expiry is refused `expired` (the
 * vault, `checkout-do.ts` /entry/reserve, 422); the order road as `worker`
 * above. The service's clock can run ahead of her phone's (`avance`). A create
 * can be HELD: the book has moved, her phone has no answer yet.
 */
function mondePrix(args: { vieMs: number; retenir: boolean }): {
  appels: Appel[];
  commandes: Map<string, string>;
  fetch: typeof fetch;
  avance: { ms: number };
  lacher: () => void;
} {
  const appels: Appel[] = [];
  const devisParCle = new Map<string, { quoteId: string; expiry: number }>();
  const nParMode = new Map<string, number>();
  const commandes = new Map<string, string>();
  const results = new Map<string, Record<string, unknown>>();
  const avance = { ms: 0 };
  let lacher: () => void = () => {};
  let retenue = args.retenir;
  const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = String(input).slice(BASE.length);
    const method = init?.method ?? 'GET';
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    appels.push({ method, path, body });
    const maintenant = Date.now() + avance.ms;
    if (path === '/checkout/quote') {
      const mode = String(body['paymentMode']);
      const cle = `${mode}|${String(body['requestKey'])}`;
      let d = devisParCle.get(cle);
      if (d === undefined) {
        const n = (nParMode.get(mode) ?? 0) + 1;
        nParMode.set(mode, n);
        d = { quoteId: `${String(devis(mode)['quoteId'])}-${n}`, expiry: maintenant + args.vieMs };
        devisParCle.set(cle, d);
      }
      return reponse(200, { ...devis(mode), quoteId: d.quoteId, expiry: new Date(d.expiry).toISOString() });
    }
    const reserve = /^\/checkout\/quote\/([^/]+)\/reserve$/.exec(path);
    if (reserve) {
      const d = [...devisParCle.values()].find((x) => x.quoteId === reserve[1]);
      if (d === undefined) return reponse(404, { ok: false, reason: 'not_found' });
      if (maintenant > d.expiry) return reponse(422, { ok: false, reason: 'expired' });
      return reponse(200, { status: 'reserved', reservationId: `res-${reserve[1]}`, expiresAt: new Date(maintenant + TENUE_MS).toISOString(), holdMs: TENUE_MS });
    }
    if (path === '/checkout/order' && method === 'POST') {
      const quoteId = String(body['quoteId']);
      const cmd = String(body['commandId']);
      let answer = results.get(cmd);
      if (answer === undefined) {
        const state = commandes.get(quoteId) ?? 'payment_pending';
        commandes.set(quoteId, state);
        answer = { ...vue(quoteId, state), buyerRef: 'ref-elle' };
        results.set(cmd, answer);
      }
      const a = answer;
      if (retenue) {
        retenue = false;
        return new Promise<Response>((resolve) => { lacher = () => resolve(reponse(200, a)); });
      }
      return reponse(200, a);
    }
    const lecture = /^\/checkout\/order\/ord-([^/]+)$/.exec(path);
    if (lecture && method === 'GET') {
      const state = commandes.get(lecture[1]!);
      return state === undefined ? reponse(404, { error: 'unknown_order' }) : reponse(200, vue(lecture[1]!, state));
    }
    return reponse(404, { error: 'not_found' });
  };
  return { appels, commandes, fetch: impl as typeof fetch, avance, lacher: () => lacher() };
}

describe('A PRICE THAT RAN OUT — never a second order while her first may still be paid', () => {
  const vraiHTMLElement = globalThis.HTMLElement as unknown;
  const vraiFetch = globalThis.fetch;
  let arrets: Array<() => void> = [];

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as Record<string, unknown>)['HTMLElement'] = FauxElement;
  });

  afterEach(() => {
    for (const arreter of arrets) arreter();
    arrets = [];
    (globalThis as Record<string, unknown>)['HTMLElement'] = vraiHTMLElement;
    globalThis.fetch = vraiFetch;
    vi.useRealTimers();
  });

  /** Wired as `main.ts` wires it — « a fresh price » forgets both modes' request keys first. */
  function monter(f: typeof fetch): FauxConteneur {
    globalThis.fetch = f;
    const session = memoire();
    const port = httpQuotePort(BASE);
    const c = fauxConteneur();
    arrets.push(
      createCliente(c as unknown as HTMLElement, {
        produit: PRODUIT,
        quoteSource: (quartier, renouveler) => {
          const base = { slug: 'chez-awa', pid: 'pv-pagne', zoneTo: `${quartier}, Ouagadougou`, attributionResellerId: 'rs-0001' };
          if (renouveler === true) {
            for (const paymentMode of MODES_WIRE) forgetRequestKey({ ...base, paymentMode }, session);
          }
          return fetchClienteQuote(
            port,
            base,
            (intent) => requestKeyFor(intent, session),
            (quoteId) => commandIdFor(quoteId, session),
            1_000,
            (quoteId, essai) => orderCommandIdFor(quoteId, essai, session),
          );
        },
      }),
    );
    return c;
  }

  /**
   * Her first order is on the wire, no answer yet. PIN EVOLVED (R4-SUITE):
   * this used to press the operator screen's back arrow and land on C4. That
   * arrow is gone — the road it opened was the double order — so the walk now
   * proves there is no way back, and that a stale tap on it (a button drawn
   * before the screen changed) leaves her on the operator screen.
   */
  async function premiereCommandeSansReponse(w: ReturnType<typeof mondePrix>): Promise<FauxConteneur> {
    const c = monter(w.fetch);
    await jusquAPayer(c);
    expect(creations(w.appels), 'her first order was sent').toHaveLength(1);
    // PIN EVOLVED (R4-SUITE): the sending screen, until the service answers.
    expect(c.innerHTML, 'the sending screen, waiting').toContain('data-etat="envoi"');
    expect(c.innerHTML, 'no way back while her first order is unanswered').not.toContain('data-action="retour-c4"');
    c.dispatch('click', { target: new FauxElement({ 'data-action': 'retour-c4' }) });
    await souffler();
    expect(c.innerHTML, 'a stale back tap leaves her where she is').toContain('data-etat="envoi"');
    return c;
  }

  /** She goes on to « Payer » again, as many times as the screen offers it (at most three). */
  async function payerEncore(c: FauxConteneur): Promise<void> {
    for (let i = 0; i < 3; i += 1) {
      if (c.innerHTML.includes('data-action="continuer-c4"')) { presser(c, 'continuer-c4'); await souffler(); }
      if (!c.innerHTML.includes('data-action="payer"')) return;
      presser(c, 'choix-paiement', { 'data-mode': 'A' });
      presser(c, 'payer');
      await souffler();
    }
  }

  it('her phone reads the price as run out: « Payer » does not start a new order beside the one on its way', async () => {
    const w = mondePrix({ vieMs: 10 * 60_000, retenir: true });
    const c = await premiereCommandeSansReponse(w);
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    await payerEncore(c);
    const quotes = creations(w.appels).map((a) => a.body['quoteId']);
    expect([...w.commandes.keys()], `one order on the book; creates named ${JSON.stringify(quotes)}`).toHaveLength(1);
    expect(new Set(quotes).size, 'every create names her first order’s price').toBe(1);
    w.lacher();
    await souffler();
  });

  it('the service says the price ran out (its clock is ahead of hers): « Voir le prix à jour » does not start a new order beside the one on its way', async () => {
    const w = mondePrix({ vieMs: 10 * 60_000, retenir: true });
    const c = await premiereCommandeSansReponse(w);
    w.avance.ms = 11 * 60_000;
    await payerEncore(c);
    // PIN EVOLVED (R4-SUITE): with no way back from the operator screen she
    // can no longer reach a second hold, so the service's « expired » card is
    // never drawn while her first order is unanswered. A stale tap on its
    // « Voir le prix à jour » still starts no second order.
    expect(c.innerHTML, 'no road to a second hold').not.toContain('data-action="prix-a-jour"');
    c.dispatch('click', { target: new FauxElement({ 'data-action': 'prix-a-jour' }) });
    await souffler();
    await payerEncore(c);
    const quotes = creations(w.appels).map((a) => a.body['quoteId']);
    expect([...w.commandes.keys()], `one order on the book; creates named ${JSON.stringify(quotes)}`).toHaveLength(1);
    expect(new Set(quotes).size, 'every create names her first order’s price').toBe(1);
    w.lacher();
    await souffler();
  });

  /**
   * R4-SUITE — A BUYER COULD START PAYING TWICE. On the operator screen her
   * first order is on its way and its answer has not come back. A back arrow
   * there opened C4, the other mode, and a second « Payer »: a second order
   * and a second payment request beside the first, and the first order's
   * answer — arriving in a generation she had left — was dropped, so « Ma
   * commande » never knew it. Now: no way back until the answer is known, and
   * no new order in either mode before it.
   */
  it('while her first order is unanswered: no way back, and neither a stale back tap nor the other mode starts a second order', async () => {
    const w = mondePrix({ vieMs: 10 * 60_000, retenir: true });
    const c = monter(w.fetch);
    await jusquAPayer(c);
    expect(c.innerHTML).toContain('data-etat="envoi"');
    expect(c.innerHTML, 'no back arrow while it is sent').not.toContain('data-action="retour-c4"');

    // stale taps, as a button drawn a moment earlier would send them
    for (const [action, attrs] of [['retour-c4', {}], ['choix-paiement', { 'data-mode': 'B' }], ['payer', {}]] as const) {
      c.dispatch('click', { target: new FauxElement({ 'data-action': action, ...attrs }) });
      await souffler();
    }
    expect(c.innerHTML, 'still waiting on her first order').toContain('data-etat="envoi"');
    expect(creations(w.appels), 'one order asked, in one mode').toHaveLength(1);
    expect(w.appels.filter((a) => a.path.endsWith('/reserve')), 'no hold taken for another order').toHaveLength(1);

    w.lacher();
    await souffler();
    expect(c.innerHTML, 'her first order’s answer is kept: she reaches the operator step').toContain('data-screen="C6"');
    expect([...w.commandes.keys()]).toHaveLength(1);
  });

  it('while her hold is being taken (« Envoi sécurisé »): no way back either, and a stale back tap does not drop it', async () => {
    const w = mondePrix({ vieMs: 10 * 60_000, retenir: false });
    let lacherTenue: () => void = () => {};
    const f = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (/\/reserve$/.test(String(input))) {
        const suite = w.fetch(input, init);
        return new Promise<Response>((resolve) => { lacherTenue = () => resolve(suite); });
      }
      return w.fetch(input, init);
    }) as typeof fetch;
    const c = monter(f);
    await jusquAPayer(c);
    expect(c.innerHTML).toContain('data-etat="envoi"');
    expect(c.innerHTML, 'no back arrow while the hold is asked').not.toContain('data-action="retour-c4"');
    c.dispatch('click', { target: new FauxElement({ 'data-action': 'retour-c4' }) });
    await souffler();
    expect(c.innerHTML).toContain('data-etat="envoi"');
    lacherTenue();
    await souffler();
    expect(creations(w.appels), 'the hold went on to her one order').toHaveLength(1);
    expect(c.innerHTML).toContain('data-screen="C6"');
  });
});
