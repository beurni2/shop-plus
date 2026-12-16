import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCliente, RENDUS_INTERVALLE_MS } from '../src/cliente/flow';
import { httpPanierPort } from '../src/cliente/panier-port';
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

/** The order confirmed and arrived at her door — the facts the tracking reads
 *  (`arrivee: false`: still on the road, Séra has not recorded the arrival). */
function vue(quoteId: string, arrivee = true): Record<string, unknown> {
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
    ...(arrivee ? { arrivedAt: ISO } : {}),
  };
}

/** `rendus`: the articles the rider re-sealed for home — their order carries its refund (the certified package view, e2e/colis.spec.ts). */
function worker(opts: { readonly rendus?: ReadonlySet<string>; readonly porte?: { readonly status: number; readonly body: unknown }; readonly arrivee?: () => boolean } = {}): { appels: Appel[]; fetch: typeof fetch } {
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
    if (lecture && method === 'GET') {
      const rendu = opts.rendus?.has(lecture[1]!) === true;
      return reponse(200, { ...vue(lecture[1]!, opts.arrivee?.() ?? true), ...(rendu ? { remboursement: { etat: 'en_cours', montant: 1_000, motif: 'retour' } } : {}) });
    }
    // the door charge, when a walk scripts it: the Worker's own `{ error }` frame
    if (opts.porte !== undefined && /^\/checkout\/order\/ord-[^/]+\/door-charge$/.test(path) && method === 'POST') {
      return reponse(opts.porte.status, opts.porte.body);
    }
    // the remise route: the code only when nothing is owed at the door (§6.3)
    const remise = /^\/checkout\/order\/ord-([^/]+)\/remise$/.exec(path);
    if (remise) return remise[1]!.endsWith('-porte') ? reponse(404, { ok: false }) : reponse(200, { ok: true, code: '654321' });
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
  presser(c, 'quartier-ouvrir');
  presser(c, 'zone', { 'data-zone': 'Gounghin' });
  presser(c, 'quartier-confirmer');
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

  it('a panier paid in full, opened from its tracking: the money line comes from what her order still owes — nothing at the door ⇒ her money comes back', async () => {
    const w = worker();
    globalThis.fetch = w.fetch;
    const session = memoire();
    const port = httpQuotePort(BASE);
    const c = fauxConteneur();
    // as panier-montage mounts a paid panier article: no quote, no chosen mode
    arrets.push(
      createCliente(c as unknown as HTMLElement, {
        produit: PRODUIT,
        ecran: 'C7',
        suivi: {
          orderId: 'ord-q-robe-plein',
          buyerRef: 'ref-robe',
          etatCommande: (id, ref) => port.orderState(id, ref),
          remise: (id, ref) => port.remise(id, ref),
          payerALaPorte: (id, essai) => {
            const cmd = orderCommandIdFor(`${id}#porte`, essai, session);
            return cmd === undefined ? Promise.resolve({ status: 'refused', reason: 'no_secure_random' }) : port.doorCharge(id, cmd, 'tit-panier');
          },
        },
      }),
    );
    await souffler();
    presser(c, 'porte');
    expect(c.innerHTML).toContain('data-etat="inspection"');
    presser(c, 'porte-probleme');
    presser(c, 'motif', { 'data-motif': 'Ce n’est pas le bon article' });
    const lu = lisible(c.innerHTML);
    expect(lu, 'paid in full: her money comes back').toContain(NOTE.A);
    expect(lu, 'nothing is owed at her door').not.toContain(NOTE.B);
  });

  it('R4-SUITE — an order paid in full, reopened later on a phone with no door holder: at arrival « Vérifier mon produit » leads, « Signaler un problème » stands as visible beside it, the inspection opens with no « reste à payer », and « Tout est bon » leads to her code', async () => {
    const w = worker();
    globalThis.fetch = w.fetch;
    const port = httpQuotePort(BASE);
    const c = fauxConteneur();
    // as « Ma commande » reopens it: no quote, no chosen mode, no door holder
    arrets.push(
      createCliente(c as unknown as HTMLElement, {
        produit: PRODUIT,
        ecran: 'C7',
        suivi: {
          orderId: 'ord-q-pagne-plein',
          buyerRef: 'ref-elle',
          etatCommande: (id, ref) => port.orderState(id, ref),
          remise: (id, ref) => port.remise(id, ref),
        },
      }),
    );
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C7"');
    expect(c.innerHTML).toContain('class="cl-cta cl-cta-door" data-action="porte"');
    expect(c.innerHTML, 'the problem button is as visible as the check').toContain('class="cl-door-bad cl-c7-signaler" data-action="signaler-c7"');
    presser(c, 'porte');
    expect(c.innerHTML).toContain('data-etat="inspection"');
    expect(lisible(c.innerHTML), 'nothing is owed at her door').not.toMatch(/Reste à payer/i);
    presser(c, 'porte-bon');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C9"');
  });

  it('R4-SUITE — paid in full, she opens her code while the rider is still on the road: no « Signaler » on it until Séra records him at her door', async () => {
    let arrive = false;
    const w = worker({ arrivee: () => arrive });
    globalThis.fetch = w.fetch;
    const port = httpQuotePort(BASE);
    const c = fauxConteneur();
    arrets.push(
      createCliente(c as unknown as HTMLElement, {
        produit: PRODUIT,
        ecran: 'C7',
        suivi: {
          orderId: 'ord-q-pagne-plein',
          buyerRef: 'ref-elle',
          etatCommande: (id, ref) => port.orderState(id, ref),
          remise: (id, ref) => port.remise(id, ref),
        },
      }),
    );
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C7"');
    presser(c, 'voir-code');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C9"');
    expect(c.innerHTML, 'nothing in her hands to report yet').not.toContain('data-action="signaler-c9"');
    arrive = true;
    await vi.advanceTimersByTimeAsync(60_000);
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C9"');
    presser(c, 'signaler-c9');
    expect(c.innerHTML).toContain('data-screen="C8"');
    expect(c.innerHTML).toContain('data-etat="signalement"');
  });

  it('R4-SUITE — her code page: « Signaler un problème » is there and opens the problem choices; when the automatic checks stop, the page says so and « Actualiser la remise » asks once', async () => {
    const w = worker();
    let panne = false;
    const appels: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      appels.push(`${init?.method ?? 'GET'} ${String(input).slice(BASE.length)}`);
      if (panne && /^\/checkout\/order\/ord-[^/]+$/.test(String(input).slice(BASE.length))) throw new TypeError('Failed to fetch');
      return w.fetch(input, init);
    }) as typeof fetch;
    const port = httpQuotePort(BASE);
    const c = fauxConteneur();
    arrets.push(
      createCliente(c as unknown as HTMLElement, {
        produit: PRODUIT,
        ecran: 'C7',
        suivi: {
          orderId: 'ord-q-pagne-plein',
          buyerRef: 'ref-elle',
          etatCommande: (id, ref) => port.orderState(id, ref),
          remise: (id, ref) => port.remise(id, ref),
        },
      }),
    );
    await souffler();
    presser(c, 'porte');
    presser(c, 'porte-bon');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C9"');
    expect(c.innerHTML).toContain('data-role="code-revele"');
    expect(c.innerHTML, 'no refresh while the page still updates by itself').not.toContain('data-action="verifier-suivi"');

    // the network goes: the automatic checks stop after a run of failures
    panne = true;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(c.innerHTML).toContain('data-screen="C9"');
    expect(c.innerHTML, 'the page says it no longer updates by itself').toContain('data-role="c9-relance"');
    expect(lisible(c.innerHTML)).toContain('Actualiser la remise');
    const avant = appels.length;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(appels.length, 'stopped means stopped: no read in the background').toBe(avant);

    panne = false;
    presser(c, 'verifier-suivi');
    await souffler();
    expect(appels.slice(avant).filter((a) => a.startsWith('GET /checkout/order/')).length, 'one read, on her tap').toBe(1);
    expect(c.innerHTML, 'the read answered: the page follows again').not.toContain('data-role="c9-relance"');

    // the problem road from her code (pack B50 → B51)
    presser(c, 'signaler-c9');
    expect(c.innerHTML).toContain('data-screen="C8"');
    expect(c.innerHTML).toContain('data-etat="signalement"');
    expect(lisible(c.innerHTML)).toContain(MONTREZ);
  });

  it('a package: « Un problème » → « Retour », then the rider records a return — the inspection shows it', async () => {
    const rendus = new Set<string>();
    const w = worker({ rendus });
    globalThis.fetch = w.fetch;
    const session = memoire();
    const port = httpQuotePort(BASE);
    const panier = httpPanierPort(BASE);
    const articles = [
      { orderId: 'ord-q-robe-porte', nom: 'Robe wax', buyerRef: 'ref-robe' },
      { orderId: 'ord-q-sac-porte', nom: 'Sac tressé', buyerRef: 'ref-sac' },
    ];
    const c = fauxConteneur();
    arrets.push(
      createCliente(c as unknown as HTMLElement, {
        produit: PRODUIT,
        ecran: 'C7',
        suivi: {
          orderId: 'ord-q-robe-porte',
          buyerRef: 'ref-robe',
          etatCommande: (id, ref) => port.orderState(id, ref),
          remise: (id, ref) => port.remise(id, ref),
          payerALaPorte: (id, essai) => {
            const cmd = orderCommandIdFor(`${id}#porte`, essai, session);
            return cmd === undefined ? Promise.resolve({ status: 'refused', reason: 'no_secure_random' }) : port.doorCharge(id, cmd, 'tit-panier');
          },
          colis: {
            articles,
            payer: (gardes, essai) => {
              const cmd = orderCommandIdFor(`colis-1#porte#${[...gardes].sort().join(',')}`, essai, session);
              return cmd === undefined
                ? Promise.resolve({ status: 'refused', reason: 'no_secure_random' })
                : panier.porte(`grp-${'a'.repeat(40)}`, 'colis-1', gardes, cmd, 'tit-panier');
            },
          },
        },
      }),
    );
    await souffler();
    presser(c, 'porte');
    await souffler();
    expect(c.innerHTML.match(/data-etat="a-payer"/g) ?? []).toHaveLength(2);

    presser(c, 'porte-probleme');
    presser(c, 'motif', { 'data-motif': 'Ce n’est pas le bon article' });
    await vi.advanceTimersByTimeAsync(RENDUS_INTERVALLE_MS + 1_000);
    presser(c, 'retour-inspection');
    expect(c.innerHTML).toContain('data-etat="inspection"');

    rendus.add('q-sac-porte');
    await vi.advanceTimersByTimeAsync(RENDUS_INTERVALLE_MS + 1_000);
    expect(c.innerHTML).toContain('data-etat="inspection"');
    expect(c.innerHTML.match(/data-etat="rendu"/g) ?? [], 'what the rider recorded reaches her screen').toHaveLength(1);
    expect(c.innerHTML.match(/data-etat="a-payer"/g) ?? []).toHaveLength(1);
  });

  it('mode B — « Tout est bon », and the door answers that a payment is still finishing (`paiement_occupe`, 503): she is never told it failed; the watch reads her order, then leaves « Vérifier à nouveau » and « Réessayer le paiement »', async () => {
    const w = worker({ porte: { status: 503, body: { error: 'paiement_occupe' } } });
    const c = monter(w);
    await jusquAuSuivi(c, 'B');
    presser(c, 'porte');
    const debut = w.appels.length;
    presser(c, 'porte-bon');
    await souffler();
    expect(w.appels.slice(debut).map((a) => `${a.method} ${a.path}`), 'the door charge was asked').toContain('POST /checkout/order/ord-q-pagne-porte/door-charge');
    expect(c.innerHTML).toContain('data-etat="paiement-porte"');

    // her order keeps saying the door is owed — the whole scheduled watch runs
    const lectures = (): number => w.appels.filter((a) => a.method === 'GET' && a.path === '/checkout/order/ord-q-pagne-porte').length;
    const avant = lectures();
    for (let i = 0; i < 12; i += 1) {
      await vi.advanceTimersByTimeAsync(5_000);
      expect(c.innerHTML, 'a payment still finishing is never « pas abouti »').not.toContain('data-etat="porte-echec"');
    }
    expect(lectures() - avant, 'her order was read, more than once').toBeGreaterThan(1);
    expect(c.innerHTML).toContain('data-etat="paiement-porte"');
    expect(c.innerHTML, 'she can ask again').toContain('data-action="verifier-porte"');
    expect(c.innerHTML, 'or try the payment again').toContain('data-action="reessayer-porte"');
  });

  it('R4-SUITE — mode B at her door: « envoi » stands until the service answers the door payment, and with no network the wait says so, as the tracking does', async () => {
    const w = worker();
    let tenir: (() => void) | null = null;
    let horsLigne = false;
    const monde = w.fetch;
    const c = monter({
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const chemin = String(input).slice(BASE.length);
        if (horsLigne) throw new TypeError('Failed to fetch');
        if (/\/door-charge$/.test(chemin)) {
          await new Promise<void>((r) => { tenir = r; });
          if (horsLigne) throw new TypeError('Failed to fetch');
        }
        return monde(input, init);
      }) as typeof fetch,
    });
    await jusquAuSuivi(c, 'B');
    presser(c, 'porte');
    presser(c, 'porte-bon');
    await souffler();
    expect(c.innerHTML, 'the request is on its way: « envoi »').toContain('data-etat="envoi-porte"');
    expect(c.innerHTML, 'no operator sentence before the service has started the request').not.toContain('data-etat="paiement-porte"');

    // the network goes while it is on the wire: no answer, then her order cannot be read
    horsLigne = true;
    tenir!();
    await souffler();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(c.innerHTML).toContain('data-etat="paiement-porte"');
    expect(c.innerHTML, 'the same line as the tracking').toContain('data-role="porte-hors-portee"');
    expect(lisible(c.innerHTML)).toContain('Nous n’arrivons pas à joindre le service pour l’instant.');

    // the network is back: the next read answers, and the line goes
    horsLigne = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(c.innerHTML).not.toContain('data-role="porte-hors-portee"');
  });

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
