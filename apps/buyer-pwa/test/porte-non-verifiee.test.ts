import { describe, expect, it } from 'vitest';
import { creerSourcePanier } from '../src/cliente/panier-source';
import type { PanierPort, PrixOutcome } from '../src/cliente/panier-port';
import { clienteQuoteFromServer, fetchClienteQuote, type QuoteBase, type QuoteFetch } from '../src/cliente/quote-model';
import type { QuoteIntent, QuoteOutcome, QuotePort, ServerQuote } from '../src/cliente/quote-port';
import { ROBE } from '../src/cliente/seed';
import { renderC5, type C5State } from '../src/cliente/screens';
import { t } from '../src/i18n';

/**
 * ═══ PORTE-NON-VERIFIEE-1 — « PAS DISPONIBLE » IS SAID ONLY WHEN THE SERVICE SAID SO ═══
 *
 * The door ask may come back late, not at all, unreadable, or refused about
 * something else (too many requests). None of these says that paying at the
 * door is impossible for her order, so the payment choice must not say it:
 * she is told it could not be checked, and may ask again.
 */

const FULL: ServerQuote = {
  quoteId: 'quote-full', paymentMode: 'FULL_PREPAY', productSubtotal: 11_500, deliveryFee: 1_000, buyerTotal: 12_500,
  amountPaidAtCheckout: 12_500, amountDueAtDelivery: 0, expiry: new Date(Date.now() + 15 * 60_000).toISOString(),
};
const DOOR: ServerQuote = {
  ...FULL, quoteId: 'quote-door', paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', amountPaidAtCheckout: 1_000, amountDueAtDelivery: 11_500,
};
const BASE: QuoteBase = { slug: 'chez-awa-1', pid: 'p1', zoneTo: 'Gounghin, Ouagadougou', attributionResellerId: 'rs-1' };
const cle = (i: QuoteIntent): string => `key-${i.pid}-${i.paymentMode}`;
const apres = <T>(ms: number, v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), ms));

/** The answers a phone can get to the door ask that leave the question open. */
const SANS_REPONSE: ReadonlyArray<readonly [string, () => Promise<QuoteOutcome>]> = [
  ['late', () => apres(400, { status: 'quote', quote: DOOR })],
  ['none', () => Promise.resolve({ status: 'unreachable' })],
  ['unreadable', () => Promise.resolve({ status: 'unreadable' })],
  ['the ask itself failing', () => Promise.reject(new Error('cut'))],
  ['too many requests', () => Promise.resolve({ status: 'refused', reason: 'too_many_requests' })],
  ['a name this page does not know', () => Promise.resolve({ status: 'refused', reason: 'un_nom_nouveau' })],
];

const mode = (r: QuoteFetch): { indisponible: boolean; nonVerifie: boolean } => {
  if (r.status !== 'ready') throw new Error(`no price: ${JSON.stringify(r)}`);
  return { indisponible: r.bIndisponible, nonVerifie: r.bNonVerifie === true };
};

function port(porte: () => Promise<QuoteOutcome>): QuotePort {
  const non = async (): Promise<never> => { throw new Error('not asked here'); };
  return {
    request: (i) => (i.paymentMode === 'FULL_PREPAY' ? Promise.resolve({ status: 'quote', quote: FULL }) : porte()),
    reserve: non, order: non, orderState: non, doorCharge: non, remise: non, listeMerci: non,
  };
}

describe('one article — the door ask, and what it lets the page say', () => {
  for (const [nom, porte] of SANS_REPONSE) {
    it(`${nom}: the price stands, the door is NOT offered, and the page knows it could not check`, async () => {
      expect(mode(await fetchClienteQuote(port(porte), BASE, cle, undefined, 40))).toEqual({ indisponible: true, nonVerifie: true });
    });
  }

  it('the service said no to paying at the door: « not available », nothing left to check', async () => {
    const non = port(() => Promise.resolve({ status: 'refused', reason: 'pay_at_door_not_eligible' }));
    expect(mode(await fetchClienteQuote(non, BASE, cle, undefined, 40))).toEqual({ indisponible: true, nonVerifie: false });
  });

  it('a gift is paid in full by rule: « not available », and never « could not check »', async () => {
    const cadeau = await fetchClienteQuote(port(() => Promise.resolve({ status: 'quote', quote: DOOR })), BASE, cle, undefined, 40, undefined, 'T'.repeat(32));
    expect(mode(cadeau)).toEqual({ indisponible: true, nonVerifie: false });
  });

  it('a door price that came is offered, with nothing left to check', async () => {
    expect(mode(await fetchClienteQuote(port(() => Promise.resolve({ status: 'quote', quote: DOOR })), BASE, cle, undefined, 40))).toEqual({ indisponible: false, nonVerifie: false });
  });

  it('two prices that contradict each other are still refused, never « could not check »', () => {
    expect(clienteQuoteFromServer(FULL, { status: 'quote', quote: { ...DOOR, deliveryFee: 900, buyerTotal: 12_400 } })).toEqual({ ok: false, reason: 'amounts_disagree' });
  });
});

describe('a panier — one word for all its articles', () => {
  const prix: PrixOutcome = { status: 'prix', prix: { paymentMode: 'FULL_PREPAY', articles: 2, amountPaidAtCheckout: 25_000, amountDueAtDelivery: 0, deliveryTotal: 2_000, productTotal: 23_000 } };
  const prixPorte: PrixOutcome = { status: 'prix', prix: { paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', articles: 2, amountPaidAtCheckout: 2_000, amountDueAtDelivery: 23_000, deliveryTotal: 2_000, productTotal: 23_000 } };

  function panier(portes: Record<string, () => Promise<QuoteOutcome>>, totalPorte: PrixOutcome | (() => Promise<PrixOutcome>) = prixPorte) {
    const demandes: string[] = [];
    const non = async (): Promise<never> => { throw new Error('not asked here'); };
    const p: PanierPort = {
      request: (i, k) => {
        demandes.push(k);
        const q = i.paymentMode === 'FULL_PREPAY' ? FULL : DOOR;
        return i.paymentMode === 'FULL_PREPAY' ? Promise.resolve({ status: 'quote', quote: { ...q, quoteId: `${q.quoteId}-${i.pid}` } }) : portes[i.pid]!();
      },
      prix: (ids) => (!ids[0]!.startsWith('quote-door') ? Promise.resolve(prix) : typeof totalPorte === 'function' ? totalPorte() : Promise.resolve(totalPorte)),
      reserve: non, payer: non, etat: non, porte: non,
    };
    const s = creerSourcePanier({
      port: p, slug: 'chez-awa-1', ville: 'Ouagadougou', resellerId: 'rs-1',
      articles: [{ pid: 'p1', nom: 'Robe' }, { pid: 'p2', nom: 'Sac' }], session: undefined, garde: undefined, doorGraceMs: 40,
    });
    return { s, demandes };
  }
  const offerte = (pid: string) => (): Promise<QuoteOutcome> => Promise.resolve({ status: 'quote', quote: { ...DOOR, quoteId: `quote-door-${pid}` } });

  for (const [nom, porte] of SANS_REPONSE) {
    it(`${nom}, for one of the articles: it could not be checked for the whole panier`, async () => {
      expect(mode(await panier({ p1: offerte('p1'), p2: porte }).s.quoteSource('Gounghin'))).toEqual({ indisponible: true, nonVerifie: true });
    });
  }

  it('one article the service refuses at the door settles it: « not available », even with another one unanswered', async () => {
    const non = (): Promise<QuoteOutcome> => Promise.resolve({ status: 'refused', reason: 'pay_at_door_not_eligible' });
    expect(mode(await panier({ p1: non, p2: () => Promise.resolve({ status: 'unreachable' }) }).s.quoteSource('Gounghin'))).toEqual({ indisponible: true, nonVerifie: false });
  });

  it('every article offered but the panier’s own door total unread: it could not be checked', async () => {
    for (const total of [{ status: 'unreachable' }, { status: 'unreadable' }, { status: 'refused', reason: 'too_many_requests' }] as PrixOutcome[]) {
      expect(mode(await panier({ p1: offerte('p1'), p2: offerte('p2') }, total).s.quoteSource('Gounghin')), JSON.stringify(total)).toEqual({ indisponible: true, nonVerifie: true });
    }
  });

  it('the panier’s door total late: the bill waits no longer for it than for a door price, and it could not be checked', async () => {
    const depart = Date.now();
    const lent = panier({ p1: offerte('p1'), p2: offerte('p2') }, () => apres(2_000, prixPorte));
    expect(mode(await lent.s.quoteSource('Gounghin'))).toEqual({ indisponible: true, nonVerifie: true });
    expect(Date.now() - depart).toBeLessThan(1_000);
  });

  it('a door total that disagrees with the bill is never offered, and nobody said no: it could not be checked', async () => {
    const autre: PrixOutcome = { status: 'prix', prix: { paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', articles: 2, amountPaidAtCheckout: 2_000, amountDueAtDelivery: 22_500, deliveryTotal: 2_000, productTotal: 22_500 } };
    expect(mode(await panier({ p1: offerte('p1'), p2: offerte('p2') }, autre).s.quoteSource('Gounghin'))).toEqual({ indisponible: true, nonVerifie: true });
  });

  it('the service says no on the total itself: « not available », nothing left to check', async () => {
    expect(mode(await panier({ p1: offerte('p1'), p2: offerte('p2') }, { status: 'refused', reason: 'pay_at_door_not_eligible' }).s.quoteSource('Gounghin'))).toEqual({ indisponible: true, nonVerifie: false });
  });

  it('she asks again: the door total is waited for like the door prices', async () => {
    const lent = panier({ p1: offerte('p1'), p2: offerte('p2') }, () => apres(300, prixPorte));
    expect(mode(await lent.s.quoteSource('Gounghin', false, true))).toEqual({ indisponible: false, nonVerifie: false });
  });

  it('every article and the total offered: the door is hers', async () => {
    expect(mode(await panier({ p1: offerte('p1'), p2: offerte('p2') }).s.quoteSource('Gounghin'))).toEqual({ indisponible: false, nonVerifie: false });
  });
});

describe('when SHE asks again, the door ask is what she waits for', () => {
  it('an answer slower than the bill’s grace is offered on her « Réessayer »', async () => {
    const lente = port(() => apres(300, { status: 'quote', quote: DOOR }));
    const { DOOR_GRACE_DEMANDEE_MS } = await import('../src/cliente/quote-model');
    expect(DOOR_GRACE_DEMANDEE_MS).toBeGreaterThanOrEqual(12_000);
    expect(mode(await fetchClienteQuote(lente, BASE, cle, undefined, DOOR_GRACE_DEMANDEE_MS))).toEqual({ indisponible: false, nonVerifie: false });
  });

  it('a panier waits the same way on her « Réessayer », under the same keys', async () => {
    const demandes: string[] = [];
    let tour = 0;
    const session = (() => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage; })();
    const non = async (): Promise<never> => { throw new Error('not asked here'); };
    const s = creerSourcePanier({
      port: {
        request: (i, k) => {
          demandes.push(k);
          if (i.paymentMode === 'FULL_PREPAY') return Promise.resolve({ status: 'quote', quote: { ...FULL, quoteId: `quote-full-${i.pid}` } });
          return apres(300, { status: 'quote', quote: { ...DOOR, quoteId: `quote-door-${i.pid}` } });
        },
        prix: (ids) => {
          tour += 1;
          return Promise.resolve(ids[0]!.startsWith('quote-door')
            ? { status: 'prix', prix: { paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', articles: 2, amountPaidAtCheckout: 2_000, amountDueAtDelivery: 23_000, deliveryTotal: 2_000, productTotal: 23_000 } }
            : { status: 'prix', prix: { paymentMode: 'FULL_PREPAY', articles: 2, amountPaidAtCheckout: 25_000, amountDueAtDelivery: 0, deliveryTotal: 2_000, productTotal: 23_000 } });
        },
        reserve: non, payer: non, etat: non, porte: non,
      },
      slug: 'chez-awa-1', ville: 'Ouagadougou', resellerId: 'rs-1',
      articles: [{ pid: 'p1', nom: 'Robe' }, { pid: 'p2', nom: 'Sac' }], session, garde: undefined, doorGraceMs: 40,
    });
    expect(mode(await s.quoteSource('Gounghin'))).toEqual({ indisponible: true, nonVerifie: true });
    const premieres = [...demandes].sort();
    demandes.length = 0;
    expect(mode(await s.quoteSource('Gounghin', false, true))).toEqual({ indisponible: false, nonVerifie: false });
    expect([...demandes].sort(), 'the same prices asked again, never new ones').toEqual(premieres);
    expect(tour).toBe(3);
  });

  it('a panier whose prices the service wants afresh on that same tap still waits for the door', async () => {
    const non = async (): Promise<never> => { throw new Error('not asked here'); };
    let pleins = 0;
    const s = creerSourcePanier({
      port: {
        request: (i) => (i.paymentMode === 'FULL_PREPAY'
          ? Promise.resolve({ status: 'quote', quote: { ...FULL, quoteId: `quote-full-${i.pid}` } })
          : apres(300, { status: 'quote', quote: { ...DOOR, quoteId: `quote-door-${i.pid}` } })),
        prix: (ids) => {
          if (ids[0]!.startsWith('quote-door')) return Promise.resolve({ status: 'prix', prix: { paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR', articles: 2, amountPaidAtCheckout: 2_000, amountDueAtDelivery: 23_000, deliveryTotal: 2_000, productTotal: 23_000 } });
          pleins += 1;
          if (pleins === 1) return Promise.resolve({ status: 'refused', reason: 'colis_incomplet' });
          return Promise.resolve({ status: 'prix', prix: { paymentMode: 'FULL_PREPAY', articles: 2, amountPaidAtCheckout: 25_000, amountDueAtDelivery: 0, deliveryTotal: 2_000, productTotal: 23_000 } });
        },
        reserve: non, payer: non, etat: non, porte: non,
      },
      slug: 'chez-awa-1', ville: 'Ouagadougou', resellerId: 'rs-1',
      articles: [{ pid: 'p1', nom: 'Robe' }, { pid: 'p2', nom: 'Sac' }], session: undefined, garde: undefined, doorGraceMs: 40,
    });
    expect(mode(await s.quoteSource('Gounghin', false, true))).toEqual({ indisponible: false, nonVerifie: false });
    expect(pleins, 'the fresh prices were asked once').toBe(2);
  });
});

describe('C5 — what she reads', () => {
  const visible = (html: string): string => html.replace(/<[^>]+>/g, '');
  const C5: C5State = { delivery: 'today', pay: null, paying: 'idle', bInel: true };
  const modele = clienteQuoteFromServer(FULL, { status: 'unreachable' });
  if (!modele.ok) throw new Error('fixture');

  it('could not check: said as such, with « Réessayer » described by the sentence, and never « Pas disponible »', () => {
    const html = renderC5(ROBE, modele.quote, { ...C5, bNonVerifie: true });
    expect(visible(html)).toContain(t('cl.c5.b_non_verifie'));
    expect(visible(html)).not.toContain('Pas disponible');
    const bouton = /<button[^>]*data-action="verifier-choix-porte"[^>]*>([^<]*)<\/button>/.exec(html);
    expect(bouton?.[1]).toBe(t('cl.c5.b_reessayer'));
    // Its description names the choice and says what happened to it.
    const decrit = /aria-describedby="([^"]+)"/.exec(bouton![0])![1]!.split(' ');
    expect(decrit).toHaveLength(2);
    for (const id of decrit) expect(html).toContain(`id="${id}"`);
    // Nothing to choose there, and nothing priced.
    expect(html).not.toContain('data-mode="B"');
    expect(html.match(/role="radio"/g)).toHaveLength(1);
    expect(html.match(/data-role="payline-maintenant"/g)).toHaveLength(1);
  });

  it('« Réessayer » is a button beside the choice, never inside the group of radios', () => {
    const html = renderC5(ROBE, modele.quote, { ...C5, bNonVerifie: true });
    const groupe = /<div class="cl-payradio"[^>]*>([\s\S]*?)<\/button><\/div>/.exec(html);
    expect(groupe, 'the radio group closes after option A').not.toBeNull();
    expect(groupe![1]).not.toContain('verifier-choix-porte');
  });

  it('she can pay everything now all the same', () => {
    const html = renderC5(ROBE, modele.quote, { ...C5, bNonVerifie: true, pay: 'A' });
    expect(html).toMatch(/data-action="payer">/);
  });

  it('the service said no: « Pas disponible », and nothing to press', () => {
    const html = renderC5(ROBE, modele.quote, C5);
    expect(visible(html)).toContain('Pas disponible pour cette commande.');
    expect(html).not.toContain('verifier-choix-porte');
  });
});
