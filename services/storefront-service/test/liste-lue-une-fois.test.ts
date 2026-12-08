import { describe, expect, it } from 'vitest';
import orderRoutes from '../worker/order-do';
import { WishlistDO } from '../worker/wishlist-do';
import type { ListeRecord } from '../src/wishlist-core';

/**
 * A GIFT ORDER READS HER LIST ONCE.
 *
 * An order that names a list asks the list two things: is this article one of
 * her wishes in this boutique (and not given yet), and where does it go. Both
 * answers must come from ONE read of the list, so the order never mixes a list
 * read before a change with an address read after it.
 *
 * The order route itself and the list object itself, run here: the list is the
 * real WishlistDO over an in-memory storage, and every call it receives is
 * written down. THE STAND-INS AND THEIR BOUNDS: the quote vault (CHECKOUT)
 * answers one fixed priced quote, as its `GET /entry` does; the order object
 * (ORDER) records the one internal create it is sent and answers a bare
 * accepted view. Neither decides anything the list decides.
 */

const LISTE = 'L'.repeat(32);
const PID = 'pv-l1-1';
const AUTRE_PID = 'pv-l1-2';
const SLUG = 'boutique-de-mariam';
const QUOTE = 'quote-00000000-0000-4000-8000-000000000001';
const LIVRAISON = { telephone: '70 31 00 09', quartier: 'Secteur 12', repere: 'Pharmacie verte', zone: 'Ouagadougou' };

function liste(articles: ListeRecord['articles'], livraison?: typeof LIVRAISON): ListeRecord {
  return { nom: 'Mariam', slug: SLUG, articles, editCleHash: 'a'.repeat(64), createdAt: '2026-12-01T08:00:00.000Z', ...(livraison !== undefined ? { livraison } : {}) };
}

function monde(record: ListeRecord | undefined, quoteListe: string | undefined) {
  const lignes = new Map<string, unknown>(record !== undefined ? [['liste-record', structuredClone(record)]] : []);
  const storage = {
    get: async (k: string) => structuredClone(lignes.get(k)),
    put: async (k: string, v: unknown) => void lignes.set(k, structuredClone(v)),
  };
  const objet = new WishlistDO({ storage } as never);
  const lectures: string[] = [];
  const creations: Record<string, unknown>[] = [];
  const env = {
    CHECKOUT: {
      idFromName: (n: string) => n,
      get: () => ({
        fetch: async () => Response.json({
          ok: true,
          canonicalBytes: '{"quoteId":"q"}',
          fulfillment: { slug: SLUG, productVersionId: PID, zoneTo: 'Ouagadougou' },
          quote: { paymentMode: 'FULL_PREPAY' },
          ...(quoteListe !== undefined ? { liste: quoteListe } : {}),
        }),
      }),
    },
    WISHLIST: {
      idFromName: (n: string) => n,
      get: (nom: string) => ({
        fetch: async (r: Request) => {
          lectures.push(`${nom} ${r.method} ${new URL(r.url).pathname}`);
          return objet.fetch(r);
        },
      }),
    },
    ORDER: {
      idFromName: (n: string) => n,
      get: () => ({
        fetch: async (r: Request) => {
          creations.push(JSON.parse(await r.text()) as Record<string, unknown>);
          return Response.json({ ok: true, view: { state: 'payment_pending' } });
        },
      }),
    },
  };
  const commander = async (contact?: Record<string, string>) => {
    const res = await orderRoutes.fetch(
      new Request('https://shop/checkout/order', {
        method: 'POST',
        body: JSON.stringify({ quoteId: QUOTE, holderRef: 'holder-l1', commandId: 'cmd-l1', listeRef: LISTE, ...(contact !== undefined ? { contact } : {}) }),
      }),
      env as never,
    );
    return { status: res.status, corps: (await res.json()) as Record<string, unknown> };
  };
  return { commander, lectures, creations };
}

/** One call to her list, whichever of its doors answers it. */
function uneLecture(lectures: string[]): void {
  expect(lectures.length, `the calls her list received: ${lectures.join(' · ')}`).toBe(1);
  expect(lectures[0]).toMatch(new RegExp(`^liste:${LISTE} GET /entry`));
}

describe('a gift order reads her list once', () => {
  it('her list with her address: one read, and her address rides the order', async () => {
    const m = monde(liste([{ pid: PID }], LIVRAISON), LISTE);
    const r = await m.commander();
    expect(r.status, JSON.stringify(r.corps)).toBe(200);
    uneLecture(m.lectures);
    expect(m.creations.map((c) => [c['contact'], c['listeRefus']])).toEqual([[{ phone: LIVRAISON.telephone, quartier: LIVRAISON.quartier, repere: LIVRAISON.repere }, undefined]]);
  });

  it('her list without an address: one read, and the friend\'s own delivery stands', async () => {
    const m = monde(liste([{ pid: PID }]), undefined);
    const propre = { phone: '70 31 00 10', quartier: 'Secteur 3', repere: 'Mosquée' };
    const r = await m.commander(propre);
    expect(r.status, JSON.stringify(r.corps)).toBe(200);
    uneLecture(m.lectures);
    expect(m.creations.map((c) => [c['contact'], c['listeRefus']])).toEqual([[propre, undefined]]);
  });

  it('a wish already given: one read, and the order carries « already given »', async () => {
    const m = monde(liste([{ pid: PID, offert: { orderId: 'ord-x', at: '2026-12-02T08:00:00.000Z' } }], LIVRAISON), LISTE);
    await m.commander();
    uneLecture(m.lectures);
    expect(m.creations.map((c) => c['listeRefus'])).toEqual(['liste_deja_offert']);
  });

  it('an article she never wished for: one read, refused by name, no order', async () => {
    const m = monde(liste([{ pid: AUTRE_PID }], LIVRAISON), LISTE);
    const r = await m.commander();
    expect(r.corps).toEqual({ error: 'liste_hors_boutique' });
    uneLecture(m.lectures);
    expect(m.creations).toEqual([]);
  });

  it('a list that is gone, on a price asked for it: one read, and the order carries « closed »', async () => {
    const m = monde(undefined, LISTE);
    await m.commander();
    uneLecture(m.lectures);
    expect(m.creations.map((c) => c['listeRefus'])).toEqual(['liste_hors_boutique']);
  });
});
