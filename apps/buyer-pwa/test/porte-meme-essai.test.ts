import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCliente } from '../src/cliente/flow';
import { fetchClienteQuote } from '../src/cliente/quote-model';
import { commandIdFor, httpQuotePort, orderCommandIdFor, requestKeyFor } from '../src/cliente/quote-port';
import type { ClienteProduit } from '../src/cliente/screens';

/**
 * ═══ THE DOOR, ASKED AGAIN AT THE SAME ATTEMPT — one attempt, one command ═══
 *
 * THE RULE KEPT (SP-I13, « no duplicate charge on retry »; SP6 Option B, the
 * product « paid by MoMo at the door … provider-confirmed, then handoff »):
 * an attempt keeps ONE command id for the page's life. Her door payment was
 * accepted, then never confirmed; she steps back to the tracking and presses
 * « Je suis à la porte » and « Tout est bon » again instead of « Réessayer ».
 * That press is the SAME attempt: it sends the SAME command, the service
 * answers it as it stands, and she lands back on the failure card with
 * « Réessayer » under her thumb. Nothing on the way says she paid. Only
 * « Réessayer » — a deliberate new try — sends a NEW command.
 *
 * THE WALK DRIVES THE REAL FLOW — `createCliente`, the real quote model, the
 * real http port, the command ids on a session store as `main.ts` wires them.
 * Only the DOM container and `globalThis.fetch` are doubled.
 *
 * THE DOOR DOUBLE, certified to `services/storefront-service/worker/order-do.ts`
 * (the public `/door-charge` route and the object's `door-charge` entry): a
 * command whose ACCEPTED answer is stored replays that answer; a new command
 * is a new door attempt; a 200 is the order's view with the door leg STILL
 * `due` — only the provider's webhook moves it, and here it never comes. It
 * never answers `paid`. Nothing here claims anything about appearance.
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
const ISO = '2026-12-03T09:00:00.000Z';
const ORDER = 'ord-q-pagne-porte';

const reponse = (status: number, body: unknown): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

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

/** The door order, confirmed at checkout, the rider at her door — its door leg never confirmed. */
const VUE = {
  orderId: ORDER,
  state: 'confirmed',
  amountPaidAtCheckout: 1_000,
  amountDueAtDelivery: 11_500,
  doorLeg: 'due',
  acceptedAt: ISO,
  readyAt: ISO,
  departedAt: ISO,
  arrivedAt: ISO,
};

interface Porte {
  /** every door command, in the order it was sent */
  commandes: string[];
  /** the door attempts the order's book holds */
  tentatives: number;
  /** set: the service refuses every NEW door command by this name (the order stays owed) */
  refus?: string;
  /** set: the operator's confirmation has landed — her order reads the door leg `paid` */
  paye?: boolean;
}

function worker(porte: Porte): typeof fetch {
  const stockees = new Map<string, unknown>();
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = String(input).slice(BASE.length);
    const method = init?.method ?? 'GET';
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    if (path === '/checkout/quote') return reponse(200, devis(String(body['paymentMode'])));
    const reserve = /^\/checkout\/quote\/([^/]+)\/reserve$/.exec(path);
    if (reserve) {
      return reponse(200, { status: 'reserved', reservationId: `res-${reserve[1]}`, expiresAt: '2100-01-01T00:00:00.000Z', holdMs: 120_000 });
    }
    if (path === '/checkout/order' && method === 'POST') return reponse(200, { ...VUE, buyerRef: 'ref-elle' });
    if (path === `/checkout/order/${ORDER}/door-charge` && method === 'POST') {
      const cmd = String(body['commandId']);
      porte.commandes.push(cmd);
      const deja = stockees.get(cmd);
      if (deja !== undefined) return reponse(deja === VUE ? 200 : 422, deja);
      porte.tentatives += 1;
      if (porte.refus !== undefined) {
        const refusee = { ok: false, reason: porte.refus };
        stockees.set(cmd, refusee);
        return reponse(422, refusee);
      }
      stockees.set(cmd, VUE);
      return reponse(200, VUE);
    }
    if (path === `/checkout/order/${ORDER}` && method === 'GET') return reponse(200, porte.paye === true ? { ...VUE, doorLeg: 'paid' } : VUE);
    if (path === `/checkout/order/${ORDER}/remise`) return reponse(404, { ok: false });
    return reponse(404, { error: 'not_found' });
  }) as typeof fetch;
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

/** Nothing on her screen may say the door was paid: no code, no confirmation. */
function rienNeDitPaye(c: FauxConteneur): void {
  expect(c.innerHTML, 'no code before the door is paid').not.toContain('data-screen="C9"');
  expect(lisible(c.innerHTML)).not.toContain('confirmé par l’opérateur');
}

/** The door payment runs its whole watch without a confirmation: the operator's silence is not a refusal — she
 *  stays on the waiting screen, never « pas abouti », with « Vérifier à nouveau » and « Réessayer » pressable. */
async function jusquALaRelance(c: FauxConteneur): Promise<void> {
  await souffler();
  expect(c.innerHTML).toContain('data-etat="paiement-porte"');
  rienNeDitPaye(c);
  await vi.advanceTimersByTimeAsync(180_000);
  expect(c.innerHTML).toContain('data-etat="paiement-porte"');
  expect(c.innerHTML).not.toContain('data-etat="porte-echec"');
  expect(c.innerHTML).toContain('data-action="verifier-porte"');
  expect(c.innerHTML).toContain('data-action="reessayer-porte"');
  rienNeDitPaye(c);
}

describe('LA PORTE, MÊME ESSAI — the same attempt sends the same command; only « Réessayer » sends a new one', () => {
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

  it('accepted then never confirmed, she goes back and presses « Tout est bon » again: the same command, still waiting with « Réessayer », nothing says paid; « Réessayer » sends a new command, and only a refusal by name, her order still owed, brings the failure card', async () => {
    const porte: Porte = { commandes: [], tentatives: 0 };
    globalThis.fetch = worker(porte);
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
          ),
      }),
    );

    // C1 → … → « Payer » (mode B) → C6 → the tracking, the rider at her door
    presser(c, 'commander');
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'phone', '70 12 34 56');
    taper(c, 'repere', 'Face à la pharmacie du marché');
    presser(c, 'continuer-c3');
    await souffler();
    presser(c, 'continuer-c4');
    presser(c, 'choix-paiement', { 'data-mode': 'B' });
    presser(c, 'payer');
    await souffler();
    presser(c, 'suivre');
    await souffler();
    presser(c, 'porte');
    expect(c.innerHTML).toContain('data-etat="inspection"');

    // attempt 0: « Tout est bon » — accepted, never confirmed
    presser(c, 'porte-bon');
    await jusquALaRelance(c);
    // attempt 1: « Réessayer » — accepted, never confirmed
    presser(c, 'reessayer-porte');
    await jusquALaRelance(c);
    expect(porte.commandes).toHaveLength(2);
    expect(porte.commandes[1], 'a deliberate retry is a new command').not.toBe(porte.commandes[0]);

    // she steps back to the tracking, then to the door, and presses « Tout est bon » again
    presser(c, 'retour-c7');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C7"');
    presser(c, 'porte');
    expect(c.innerHTML).toContain('data-etat="inspection"');
    presser(c, 'porte-bon');
    await jusquALaRelance(c);
    expect(porte.commandes, 'one press, one request').toHaveLength(3);
    expect(porte.commandes[2], 'the same attempt: the same command').toBe(porte.commandes[1]);
    expect(porte.tentatives, 'the service answered it as it stands: no new attempt').toBe(2);

    // « Réessayer » — a deliberate new try — is a new command; the service
    // refuses it by name and her order still says owed: the failure card.
    porte.refus = 'provider_amount_divergence';
    presser(c, 'reessayer-porte');
    await souffler();
    expect(porte.commandes).toHaveLength(4);
    expect(porte.commandes[3]).not.toBe(porte.commandes[2]);
    expect(porte.commandes[3]).not.toBe(porte.commandes[0]);
    expect(porte.tentatives).toBe(3);
    expect(c.innerHTML).toContain('data-etat="porte-echec"');
    expect(c.innerHTML).toContain('data-action="reessayer-porte"');
    rienNeDitPaye(c);
  });

  it('every door try is used: she is told to speak to the rider, no « Réessayer » that would be refused again, and « Vérifier à nouveau » still takes her on when a late confirmation lands', async () => {
    const catalogue = JSON.parse(readFileSync(join(import.meta.dirname, '../i18n/catalog.json'), 'utf8')) as { key: string; fr: string }[];
    const mot = (key: string): string | undefined => catalogue.find((e) => e.key === key)?.fr;
    const porte: Porte = { commandes: [], tentatives: 0, refus: 'door_attempts_exhausted' };
    globalThis.fetch = worker(porte);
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
          ),
      }),
    );
    presser(c, 'commander');
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'phone', '70 12 34 56');
    taper(c, 'repere', 'Face à la pharmacie du marché');
    presser(c, 'continuer-c3');
    await souffler();
    presser(c, 'continuer-c4');
    presser(c, 'choix-paiement', { 'data-mode': 'B' });
    presser(c, 'payer');
    await souffler();
    presser(c, 'suivre');
    await souffler();
    presser(c, 'porte');
    presser(c, 'porte-bon');
    await souffler();
    expect(porte.commandes, 'one press, one request').toHaveLength(1);

    const texte = lisible(c.innerHTML);
    expect(texte, 'the title stays').toContain(mot('cl.porte.echec_titre'));
    expect(texte, 'no promise of a retry that will be refused').not.toContain('vous pouvez réessayer');
    expect(mot('cl.porte.epuise_corps'), 'the approved sentence is in the catalog').toBeDefined();
    expect(texte).toContain(mot('cl.porte.epuise_corps'));
    expect(c.innerHTML, 'no « Réessayer »').not.toContain('data-action="reessayer-porte"');
    expect(c.innerHTML, 'her way on').toContain('data-action="verifier-porte"');
    rienNeDitPaye(c);

    // The operator's confirmation lands late: « Vérifier à nouveau » reads it, and she reaches her code.
    porte.paye = true;
    presser(c, 'verifier-porte');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C9"');
    expect(porte.commandes, 'reading her order sends no door payment').toHaveLength(1);
  });
});
