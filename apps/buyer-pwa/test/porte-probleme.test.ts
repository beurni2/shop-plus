import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCliente } from '../src/cliente/flow';
import { fetchClienteQuote } from '../src/cliente/quote-model';
import { commandIdFor, httpQuotePort, orderCommandIdFor, requestKeyFor } from '../src/cliente/quote-port';
import type { ClienteProduit, ModePaiement } from '../src/cliente/screens';

/**
 * ═══ « UN PROBLÈME » AT THE DOOR — the rider records it, and the screen says so ═══
 *
 * THE RULE KEPT (founder card 2026-12-02, « Tell her the rider records it »;
 * SP6 « at delivery inspect + accept/report (problem path equal) »): nothing
 * about her problem leaves her phone, so no screen says it was noted, sent or
 * that someone is handling it. She is told to show the rider, who records it
 * on his phone. The money line is true for HER mode, from SP6's refund rule:
 * paid in advance ⇒ her money comes back, all of it or all but the delivery,
 * according to what the rider records; paying at the door ⇒ she pays nothing
 * more if she does not take the article. « Retour » brings her back to the
 * inspection, where « Tout est bon » still stands; on the tracking, « Signaler
 * un problème » is information only and never takes « Je suis à la porte »
 * away from her.
 *
 * THE WALK DRIVES THE REAL FLOW — `createCliente`, the real quote model, the
 * real http port — wired as `main.ts` wires it. Only the DOM container and
 * `globalThis.fetch` are doubled; the fetch double COUNTS every request by
 * method and route, so « nothing leaves her phone » is asserted, not assumed.
 * Its answers are the Worker's shapes: an order confirmed and arrived at her
 * door, read back by the ordinary tracking watch. Nothing here claims
 * anything about appearance.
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

interface Appel {
  readonly method: string;
  readonly path: string;
}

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

/** The order confirmed and arrived at her door — the facts the tracking reads. */
function vue(quoteId: string): Record<string, unknown> {
  const porte = quoteId.endsWith('-porte');
  return {
    orderId: `ord-${quoteId}`,
    state: 'confirmed',
    amountPaidAtCheckout: porte ? 1_000 : 12_500,
    amountDueAtDelivery: porte ? 11_500 : 0,
    doorLeg: porte ? 'due' : 'none',
    acceptedAt: ISO,
    readyAt: ISO,
    departedAt: ISO,
    arrivedAt: ISO,
  };
}

function worker(): { appels: Appel[]; fetch: typeof fetch } {
  const appels: Appel[] = [];
  const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = String(input).slice(BASE.length);
    const method = init?.method ?? 'GET';
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    appels.push({ method, path });
    if (path === '/checkout/quote') return reponse(200, devis(String(body['paymentMode'])));
    const reserve = /^\/checkout\/quote\/([^/]+)\/reserve$/.exec(path);
    if (reserve) {
      return reponse(200, { status: 'reserved', reservationId: `res-${reserve[1]}`, expiresAt: '2100-01-01T00:00:00.000Z', holdMs: 120_000 });
    }
    if (path === '/checkout/order' && method === 'POST') {
      return reponse(200, { ...vue(String(body['quoteId'])), buyerRef: 'ref-elle' });
    }
    const lecture = /^\/checkout\/order\/ord-([^/]+)$/.exec(path);
    if (lecture && method === 'GET') return reponse(200, vue(lecture[1]!));
    // the remise route: the code only when nothing is owed at the door (§6.3)
    const remise = /^\/checkout\/order\/ord-([^/]+)\/remise$/.exec(path);
    if (remise) return remise[1]!.endsWith('-porte') ? reponse(404, { ok: false }) : reponse(200, { code: '654321' });
    return reponse(404, { error: 'not_found' });
  };
  return { appels, fetch: impl as typeof fetch };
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

/** C1 → … → « Payer » → C6 → « Suivre » → C7, the rider at her door. */
async function jusquAuSuivi(c: FauxConteneur, mode: ModePaiement): Promise<void> {
  presser(c, 'commander');
  presser(c, 'zone', { 'data-zone': 'Gounghin' });
  taper(c, 'phone', '70 12 34 56');
  taper(c, 'repere', 'Face à la pharmacie du marché');
  presser(c, 'continuer-c3');
  await souffler();
  presser(c, 'continuer-c4');
  presser(c, 'choix-paiement', { 'data-mode': mode });
  presser(c, 'payer');
  await souffler();
  expect(c.innerHTML).toContain('data-screen="C6"');
  presser(c, 'suivre');
  await souffler();
  expect(c.innerHTML).toContain('data-screen="C7"');
}

/** What may leave her phone while she reports: only the tracking's own read of her order. */
function seulementLaLecture(appels: Appel[]): void {
  for (const a of appels) {
    expect(`${a.method} ${a.path}`, 'nothing about her problem leaves the phone').toMatch(/^GET \/checkout\/order\/ord-[^/]+$/);
  }
}

const MONTREZ = 'Montrez-le au livreur. Il le note sur son téléphone.';
const NOTE: Record<ModePaiement, string> = {
  A: 'Si vous ne prenez pas l’article, votre argent vous revient. Tout, ou tout sauf la livraison, selon ce que le livreur note.',
  B: 'Si vous ne prenez pas l’article, vous ne payez rien de plus.',
};
const JAMAIS = ['C’est noté', 'Une personne s’en occupe', 'Problème signalé', 'La commande reste protégée'];

describe('« UN PROBLÈME » — she shows the rider, who records it; nothing is sent', () => {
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

  function monter(w: { fetch: typeof fetch }): FauxConteneur {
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
          ),
      }),
    );
    return c;
  }

  for (const mode of ['A', 'B'] as const) {
    it(`mode ${mode} — at the door, « Un problème » → a reason: she is told to show the rider, the money line is true for her mode, « Retour » brings back « Tout est bon », and only the tracking read leaves the phone`, async () => {
      const w = worker();
      const c = monter(w);
      await jusquAuSuivi(c, mode);
      presser(c, 'porte');
      expect(c.innerHTML).toContain('data-screen="C8"');
      expect(c.innerHTML).toContain('data-etat="inspection"');

      const debut = w.appels.length;
      presser(c, 'porte-probleme');
      let lu = lisible(c.innerHTML);
      expect(lu).toContain('Qu’est-ce qui ne va pas ?');
      expect(lu).toContain(MONTREZ);
      presser(c, 'motif', { 'data-motif': 'Ce n’est pas le bon article' });
      lu = lisible(c.innerHTML);
      expect(c.innerHTML).toContain('data-role="report-note"');
      expect(lu).toContain(NOTE[mode]);
      expect(lu, 'the other mode’s money line is not hers').not.toContain(NOTE[mode === 'A' ? 'B' : 'A']);
      for (const faux of JAMAIS) expect(lu, `nothing was sent: never « ${faux} »`).not.toContain(faux);
      expect(c.innerHTML).not.toContain('data-action="confirmer-signalement"');

      const lectures = w.appels.length;
      presser(c, 'retour-inspection');
      expect(w.appels.length, '« Retour » does not restart the watch').toBe(lectures);
      expect(c.innerHTML).toContain('data-screen="C8"');
      expect(c.innerHTML).toContain('data-etat="inspection"');
      expect(c.innerHTML, 'the door step is hers again').toContain('data-action="porte-bon"');
      expect(c.innerHTML).toContain('data-action="porte-probleme"');

      await vi.advanceTimersByTimeAsync(60_000);
      seulementLaLecture(w.appels.slice(debut));
    });
  }

  it('on the tracking, « Signaler un problème » tells her to show the rider and never takes « Je suis à la porte » or « Voir mon code » away', async () => {
    const w = worker();
    const c = monter(w);
    await jusquAuSuivi(c, 'A');
    expect(c.innerHTML).toContain('data-action="porte"');
    const voirCode = c.innerHTML.includes('data-action="voir-code"');

    const debut = w.appels.length;
    presser(c, 'signaler-c7');
    expect(c.innerHTML).toContain('data-role="problem-banner"');
    const lu = lisible(c.innerHTML);
    // the words and the way on are separate promises: each is reported on its own
    expect.soft(lu).toContain('Un problème ? Montrez-le au livreur à votre porte. Il le note sur son téléphone.');
    for (const faux of JAMAIS) expect.soft(lu, `nothing was sent: never « ${faux} »`).not.toContain(faux);
    expect(c.innerHTML, '« Je suis à la porte » stays').toContain('data-action="porte"');
    expect(c.innerHTML.includes('data-action="voir-code"'), '« Voir mon code » stays as it was').toBe(voirCode);

    // the next step is reachable: the door, and « Tout est bon »
    presser(c, 'porte');
    expect(c.innerHTML).toContain('data-action="porte-bon"');
    await vi.advanceTimersByTimeAsync(60_000);
    seulementLaLecture(w.appels.slice(debut));
  });
});
