import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCliente } from '../src/cliente/flow';
import { fetchClienteQuote } from '../src/cliente/quote-model';
import { httpQuotePort } from '../src/cliente/quote-port';
import { httpPanierPort } from '../src/cliente/panier-port';
import { creerSourcePanier } from '../src/cliente/panier-source';
import { refusVue } from '../src/cliente/screens';
import type { ClienteProduit } from '../src/cliente/screens';

/**
 * ═══ B5.1 (RESERVATION-FOURNISSEUR-1) and PAYER-TIENT-1 — the buyer's side ═══
 *
 * THE RULE KEPT (founder card 2026-12-02, « Hold it when payment starts »):
 * the service asks Boutik+ for the unit when her ORDER starts her payment,
 * never at a reserve. When the producer answers « nobody's unit left », the
 * reserve has already answered `reserved` and it is the ORDER that refuses
 * `out_of_stock` (422 `{error}`), nothing charged — and in a panier the ONE
 * payment refuses it naming the article (422 `{error, quoteId}`). Both are
 * names this surface already speaks: « Cet article vient d’être épuisé.
 * Quelqu’un a pris le dernier. Rien n’a été payé. », and for a panier « {nom}
 * n’est plus disponible. » — each with the boutique as the one way out and
 * the back arrow standing.
 *
 * THE WALK DRIVES THE REAL FLOW: `createCliente`, the real quote model, the
 * real http ports, the real panier source — no app code stubbed. Only the
 * DOM and `globalThis.fetch` are doubled. The fetch double answers what the
 * Worker answers, CONTRACT-CERTIFIED to `services/storefront-service/test/
 * payer-tient.e2e.test.ts`, which observes on the real Worker the order's
 * `{ error: 'out_of_stock' }` and the panier's `{ error: 'out_of_stock',
 * quoteId }`; the quote, reserve and price bodies are the Worker's own
 * shapes. Nothing here claims anything about appearance.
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

const visible = (html: string): string => html.replace(/<[^>]+>/g, ' ');

/* ─────────────────── the Worker, as `globalThis.fetch` answers ─────────────────── */

const BASE = 'https://svc.example';

interface Appel {
  readonly path: string;
  readonly body: Record<string, unknown>;
}

/** A body as the Worker frames it (the `buyer-real-honesty` idiom). */
const reponse = (status: number, body: unknown): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

/** The §5.4 buyer quote view, one per (product, mode). */
function devis(pid: string, mode: string, produit: number, livraison: number): Record<string, unknown> {
  const porte = mode === 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
  return {
    quoteId: `q-${pid}-${porte ? 'porte' : 'plein'}`,
    paymentMode: mode,
    productSubtotal: produit,
    deliveryFee: livraison,
    buyerTotal: produit + livraison,
    amountPaidAtCheckout: porte ? livraison : produit + livraison,
    amountDueAtDelivery: porte ? produit : 0,
    expiry: '2100-01-01T00:00:00.000Z',
  };
}

function worker(args: {
  produits: Record<string, number>;
  commande?: (body: Record<string, unknown>) => Response;
  paiement?: (body: Record<string, unknown>) => Response;
}): { appels: Appel[]; fetch: typeof fetch } {
  const appels: Appel[] = [];
  const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = String(input).slice(BASE.length);
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    appels.push({ path, body });
    if (path === '/checkout/quote') {
      const pid = String(body['pid']);
      const prix = args.produits[pid];
      if (prix === undefined) return reponse(404, { error: 'listing_unknown' });
      return reponse(200, devis(pid, String(body['paymentMode']), prix, 1_000));
    }
    const reserve = /^\/checkout\/quote\/([^/]+)\/reserve$/.exec(path);
    if (reserve) {
      return reponse(200, { status: 'reserved', reservationId: `res-${reserve[1]}`, expiresAt: '2100-01-01T00:00:00.000Z', holdMs: 120_000 });
    }
    if (path === '/checkout/group/price') {
      const ids = body['quoteIds'] as string[];
      const porte = ids.every((id) => id.endsWith('-porte'));
      const produit = ids.reduce((n, id) => n + (args.produits[id.slice(2).replace(/-(porte|plein)$/, '')] ?? 0), 0);
      const livraison = 1_000 * ids.length;
      return reponse(200, {
        paymentMode: porte ? 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR' : 'FULL_PREPAY',
        articles: ids.length,
        livraisons: ids.length,
        amountPaidAtCheckout: porte ? livraison : produit + livraison,
        amountDueAtDelivery: porte ? produit : 0,
        deliveryTotal: livraison,
        productTotal: produit,
      });
    }
    if (path === '/checkout/order' && args.commande !== undefined) return args.commande(body);
    if (path === '/checkout/group' && args.paiement !== undefined) return args.paiement(body);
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

/** Her road to « Payer »: C1 → C3 (where she lives) → C4 → C5, mode A. */
async function jusquAPayer(c: FauxConteneur): Promise<void> {
  expect(c.innerHTML).toContain('data-screen="C1"');
  presser(c, 'commander');
  expect(c.innerHTML).toContain('data-screen="C3"');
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

const lisible = (html: string): string => visible(html).replace(/\s+/g, ' ');

describe('PAYER-TIENT-1 — her order (or her panier’s payment) refused out_of_stock is the épuisé card, with the boutique as the way out', () => {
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

  it('the table already names it, with the boutique as its one action', () => {
    const vue = refusVue('out_of_stock');
    expect(vue.action).toBe('voir-boutique');
    expect(vue.titre).toBe('Cet article vient d’être épuisé.');
  });

  it('C1 → C3 → C4 → C5 → Payer: the reserve answers reserved, the ORDER is refused out_of_stock ⇒ the honest surface says épuisé; « Voir la boutique » is wired; the back arrow lands her on C3', async () => {
    const w = worker({
      produits: { 'pv-pagne': 11_500 },
      commande: () => reponse(422, { error: 'out_of_stock' }),
    });
    globalThis.fetch = w.fetch;
    const port = httpQuotePort(BASE);
    const vitrines: string[] = [];
    const c = fauxConteneur();
    arrets.push(
      createCliente(c as unknown as HTMLElement, {
        produit: PRODUIT,
        quoteSource: (quartier) =>
          fetchClienteQuote(port, { slug: 'chez-awa', pid: 'pv-pagne', zoneTo: `${quartier}, Ouagadougou`, attributionResellerId: 'rs-0001' }, () => 'rk-0001'),
        onVitrine: (slug) => vitrines.push(slug),
      }),
    );

    await jusquAPayer(c);

    // the reserve held her slot, and her ORDER asked once — that is where the unit was refused
    expect(w.appels.filter((a) => a.path.endsWith('/reserve')).map((a) => a.path)).toEqual(['/checkout/quote/q-pv-pagne-plein/reserve']);
    expect(w.appels.filter((a) => a.path === '/checkout/order').map((a) => a.body['quoteId'])).toEqual(['q-pv-pagne-plein']);
    // the tree survived, on the honest surface, under the service's own name
    expect(c.innerHTML).toContain('data-screen="REFUS"');
    expect(c.innerHTML).toContain('data-motif="out_of_stock"');
    const lu = lisible(c.innerHTML);
    expect(lu).toContain('Cet article vient d’être épuisé.');
    expect(lu).toContain('Quelqu’un a pris le dernier.');
    expect(lu).toContain('Rien n’a été payé');
    expect(lu, 'the raw name never reaches her').not.toContain('out_of_stock');
    // ONE primary action — the boutique — wired to the flow's own exit
    expect(c.innerHTML.match(/class="cl-cta /g) ?? []).toHaveLength(1);
    presser(c, 'voir-boutique');
    await souffler();
    expect(vitrines).toEqual(['chez-awa']);
    // …and she is never trapped
    presser(c, 'retour-c3');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C3"');
  });

  it('a panier: every article reserved, the ONE payment refused out_of_stock naming « Sac en cuir » ⇒ the card names it, says nothing was paid, and the way on stays', async () => {
    const w = worker({
      produits: { 'pv-robe': 11_500, 'pv-sac': 18_500 },
      paiement: () => reponse(422, { error: 'out_of_stock', quoteId: 'q-pv-sac-plein' }),
    });
    globalThis.fetch = w.fetch;
    const source = creerSourcePanier({
      port: httpPanierPort(BASE),
      slug: 'chez-awa',
      ville: 'Ouagadougou',
      resellerId: 'rs-0001',
      articles: [
        { pid: 'pv-robe', nom: 'Robe bogolan' },
        { pid: 'pv-sac', nom: 'Sac en cuir' },
      ],
      session: undefined,
      garde: undefined,
      doorGraceMs: 1_000,
    });
    const vitrines: string[] = [];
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
        onVitrine: (slug) => vitrines.push(slug),
      }),
    );

    await jusquAPayer(c);

    expect(w.appels.filter((a) => a.path.endsWith('/reserve')).map((a) => a.path).sort()).toEqual([
      '/checkout/quote/q-pv-robe-plein/reserve',
      '/checkout/quote/q-pv-sac-plein/reserve',
    ]);
    expect(w.appels.filter((a) => a.path === '/checkout/group'), 'one payment asked').toHaveLength(1);
    expect(c.innerHTML).toContain('data-screen="REFUS"');
    expect(c.innerHTML).toContain('data-motif="out_of_stock"');
    const lu = lisible(c.innerHTML);
    expect(lu).toContain('Sac en cuir n’est plus disponible.');
    expect(lu).toContain('Rien n’a été payé');
    expect(lu, 'the raw name never reaches her').not.toContain('out_of_stock');
    expect(c.innerHTML.match(/class="cl-cta /g) ?? []).toHaveLength(1);
    presser(c, 'voir-boutique');
    await souffler();
    expect(vitrines).toEqual(['chez-awa']);
    presser(c, 'retour-c3');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C3"');
  });
});
