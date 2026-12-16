import { describe, expect, it } from 'vitest';
import { clienteQuoteFromServer } from '../src/cliente/quote-model';
import type { ServerQuote } from '../src/cliente/quote-port';
import { CONFIRMATION, renderC5, renderC6, renderC8, renderSkeleton, type C5State, type ClienteQuote } from '../src/cliente/screens';
import { ROBE } from '../src/cliente/seed';
import { t } from '../src/i18n';

/**
 * REDESIGN-R4 B36-B42 — the payment pages. Presentation only: every figure
 * asserted here is a field the caller handed in, never one the page made.
 */

const N = ' ';

const FULL: ServerQuote = {
  quoteId: 'quote-full',
  paymentMode: 'FULL_PREPAY',
  productSubtotal: 11_500,
  deliveryFee: 1_000,
  buyerTotal: 12_500,
  amountPaidAtCheckout: 12_500,
  amountDueAtDelivery: 0,
  expiry: '2026-12-15T10:00:00.000Z',
};
const DOOR: ServerQuote = { ...FULL, quoteId: 'quote-door', paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', amountPaidAtCheckout: 1_000, amountDueAtDelivery: 11_500 };

function modele(door: ServerQuote | undefined): ClienteQuote {
  const got = clienteQuoteFromServer(FULL, door === undefined ? { status: 'unreachable' } : { status: 'quote', quote: door });
  if (!got.ok) throw new Error(got.reason);
  return got.quote;
}
const Q = modele(DOOR);
const C5: C5State = { delivery: 'today', pay: null, paying: 'idle', bInel: false };
const visible = (html: string): string => html.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, '');
/** The opening tag of a payment option, by mode. */
const option = (html: string, mode: 'A' | 'B'): string => new RegExp(`<button[^>]*data-mode="${mode}"[^>]*>`).exec(html)?.[0] ?? '';

describe('B36 — the two options are a real radio choice', () => {
  it('the page asks its question as its title, and the group is named by it', () => {
    const html = renderC5(ROBE, Q, C5);
    // PIN EVOLVED (R4-SUITE): the step title is now the page's one h1 (was a div).
    expect(html).toContain(`<h1 class="cl-steptitle" id="cl-c5-titre">${t('cl.c5.comment_payer')}</h1>`);
    expect(html).toContain('role="radiogroup" aria-labelledby="cl-c5-titre"');
    // The heading it replaced is not said twice.
    expect(html.split(t('cl.c5.comment_payer'))).toHaveLength(2);
  });

  it('before she chooses: two radios, neither checked, A alone in the Tab order', () => {
    const html = renderC5(ROBE, Q, C5);
    expect(option(html, 'A')).toContain('role="radio" aria-checked="false" tabindex="0"');
    expect(option(html, 'B')).toContain('role="radio" aria-checked="false" tabindex="-1"');
    expect(html.match(/class="cl-radio"/g) ?? []).toHaveLength(2);
  });

  it('each radio is NAMED by its title and DESCRIBED by its amounts (and B by its warning) — every id it points at exists', () => {
    const html = renderC5(ROBE, Q, C5);
    expect(option(html, 'A')).toContain('aria-labelledby="cl-mode-A-titre" aria-describedby="cl-mode-A-maintenant cl-mode-A-livraison"');
    expect(option(html, 'B')).toContain('aria-labelledby="cl-mode-B-titre" aria-describedby="cl-mode-B-maintenant cl-mode-B-livraison cl-mode-B-avertissement"');
    for (const id of ['cl-mode-A-titre', 'cl-mode-A-maintenant', 'cl-mode-A-livraison', 'cl-mode-B-titre', 'cl-mode-B-maintenant', 'cl-mode-B-livraison', 'cl-mode-B-avertissement']) {
      expect(html.split(`id="${id}"`), id).toHaveLength(2);
    }
  });

  it('once she chooses B: B is checked and is the one in the Tab order', () => {
    const html = renderC5(ROBE, Q, { ...C5, pay: 'B' });
    expect(option(html, 'B')).toContain('role="radio" aria-checked="true" tabindex="0"');
    expect(option(html, 'A')).toContain('role="radio" aria-checked="false" tabindex="-1"');
  });

  it('a mode B the service did not price stays SHOWN (§6.1) but is no radio — there is nothing to choose', () => {
    for (const html of [renderC5(ROBE, modele(undefined), C5), renderC5(ROBE, Q, { ...C5, bInel: true })]) {
      expect(html.match(/role="radio"/g) ?? []).toHaveLength(1);
      expect(option(html, 'A')).toContain('tabindex="0"');
      expect(html).toContain('data-role="pay-inel"');
    }
    // …and a stale « B » choice cannot take A out of the Tab order.
    expect(option(renderC5(ROBE, Q, { ...C5, pay: 'B', bInel: true }), 'A')).toContain('tabindex="0"');
  });
});

describe('B37 — a panier names each article on the bill', () => {
  // As the panier mounts it: a stub with no variant (panier-montage.ts).
  const { variant: _sansTaille, ...sansTaille } = ROBE;
  const PANIER = { ...sansTaille, productName: 'Votre panier · 2 articles' };
  const panier = { lignes: [{ nom: 'Pagne wax', produitFcfa: 7_000 }, { nom: 'Coffret karité', produitFcfa: 4_500 }], livraisons: 2 };

  it('the panier keeps its own line and the service’s sum, each article under it at its own price, the deliveries as the service counted them', () => {
    const html = renderC5(PANIER, Q, { ...C5, panier });
    const lignes = html.match(/data-role="panier-bill-ligne"/g) ?? [];
    expect(lignes).toHaveLength(2);
    const text = visible(html);
    expect(text).toContain(`Votre panier · 2 articles11${N}500${N}FCFA`);
    expect(text).toContain(`Pagne wax7${N}000${N}FCFA`);
    expect(text).toContain(`Coffret karité4${N}500${N}FCFA`);
    expect(text).toContain('2 livraisons par Séra');
    expect(text).not.toContain(t('cl.c5.bill_livraison'));
  });

  it('no count from the service ⇒ no count on the money page — never the number of articles taken for one', () => {
    const text = visible(renderC5(ROBE, Q, { ...C5, panier: { lignes: panier.lignes } }));
    expect(text).toContain(t('cl.c5.bill_livraison'));
    expect(text).not.toContain('livraisons par Séra');
  });

  it('a single article keeps its own line and the Séra delivery line', () => {
    const text = visible(renderC5(ROBE, Q, C5));
    expect(text).toContain(t('cl.c5.bill_livraison'));
    expect(renderC5(ROBE, Q, C5)).not.toContain('panier-bill-ligne');
  });
});

describe('B41 — the receipt says what is still owed at her door', () => {
  it('the door line is the SAME split the sentence reads — whatever figure it carries', () => {
    const html = renderC6(ROBE, { confirmState: 'confirmed', paid: { paidNow: 1_000, dueAtDelivery: 11_400 } });
    const text = visible(html);
    expect(text).toContain(t('cl.c6.confirmee_titre'));
    expect(text).toContain(`Paiement de 1${N}000${N}FCFA confirmé`);
    expect(text).toContain(`À payer à la livraison : 11${N}400${N}FCFA`);
  });

  it('mode A says the true nothing: 0 FCFA at the door', () => {
    const text = visible(renderC6(ROBE, { confirmState: 'confirmed', paid: { paidNow: 12_500, dueAtDelivery: 0 } }));
    expect(text).toContain(`À payer à la livraison : 0${N}FCFA`);
  });

  it('no split, no line — an amount nobody carried is never shown', () => {
    expect(renderC6(ROBE, { confirmState: 'confirmed', paid: undefined })).not.toContain('reste-livraison');
  });

  it('the panier receipt carries the same line', () => {
    const html = renderC6(ROBE, {
      confirmState: 'confirmed',
      paid: { paidNow: 2_000, dueAtDelivery: 11_500 },
      panier: { articles: [{ orderId: 'o1', nom: 'Pagne wax' }, { orderId: 'o2', nom: 'Coffret karité' }] },
    });
    expect(visible(html)).toContain(`À payer à la livraison : 11${N}500${N}FCFA`);
  });

  it('« Retour à la boutique » only on a confirmed receipt — never while she waits or after a failure', () => {
    const retour = 'data-action="voir-boutique"';
    expect(renderC6(ROBE, { confirmState: 'confirmed', paid: undefined })).toContain(retour);
    expect(renderC6(ROBE, { confirmState: 'confirmed', paid: undefined, panier: { articles: [{ orderId: 'o1', nom: 'x' }] } })).toContain(retour);
    for (const confirmState of ['attente', 'echec', 'pending', 'offline'] as const) {
      expect(renderC6(ROBE, { confirmState, paid: undefined }), confirmState).not.toContain(retour);
    }
  });

  it('the line never appears on a page that is not a confirmed payment', () => {
    for (const confirmState of ['attente', 'echec', 'pending', 'offline'] as const) {
      expect(renderC6(ROBE, { confirmState, paid: { paidNow: 1_000, dueAtDelivery: 11_500 } }), confirmState).not.toContain('reste-livraison');
    }
  });
});

describe('B39 — while she waits on the operator', () => {
  it('she is told not to pay a second time — on the waiting page only', () => {
    expect(visible(renderC6(ROBE, { confirmState: 'attente', paid: undefined }))).toContain(CONFIRMATION.attenteUneFois);
    for (const confirmState of ['confirmed', 'echec', 'pending', 'offline'] as const) {
      expect(renderC6(ROBE, { confirmState, paid: undefined }), confirmState).not.toContain('data-role="une-fois"');
    }
  });

  it('once the checks stop, « Vérifier à nouveau » is the page’s one big button; before, there is none', () => {
    expect(renderC6(ROBE, { confirmState: 'attente', paid: undefined, relance: true })).toContain(
      `<button class="cl-cta cl-cta-relance" data-action="verifier-paiement">${CONFIRMATION.attenteAction}</button>`,
    );
    expect(renderC6(ROBE, { confirmState: 'attente', paid: undefined, relance: false })).not.toContain('verifier-paiement');
  });
});

describe('R4-SUITE — the placeholder while her price is asked', () => {
  it('is announced (a status, busy, with its sentence) and has the shape of a step, not of the product page', () => {
    const html = renderSkeleton();
    expect(html).toMatch(/data-screen="squelette" role="status" aria-busy="true"/);
    expect(html).toContain(t('cl.squelette.prix'));
    expect(html.match(/cl-skel-carte/g)?.length).toBe(2);
    expect(html).not.toContain('cl-skel-photo');
    expect(html).not.toContain('cl-skel-band');
  });
});

describe('R4-SUITE — one main heading per page', () => {
  it('the door payment that did not go through keeps the step title as its one h1; the card titles under it', () => {
    for (const epuisee of [false, true]) {
      const html = renderC8(ROBE, null, { door: 'echec', pay: 'B', reason: null, duAlaPorte: 11_500, epuisee });
      expect(html.match(/<h1\b/g)?.length, 'one h1').toBe(1);
      expect(html).toMatch(/<h2 class="cl-conf-title[^"]*">/);
    }
  });
});
