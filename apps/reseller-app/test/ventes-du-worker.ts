import type { Route } from './rendu';

/**
 * ═══ `/reseller/ventes` AS THE REAL WORKER ANSWERS IT, page for page ═══
 *
 * The stand-in the walks use for her sales door. CERTIFIED against the real
 * Worker by `services/storefront-service/test/listes-pages.e2e.test.ts`
 * (« the walk's stand-in answers the shape the real Worker answers »), which
 * runs THIS module next to two real pages and holds both to the same shape:
 *   · the answer's keys: `ok`, `ventes`, `incomplet`, and `next` only while
 *     more remain;
 *   · pages of 40, newest first;
 *   · `next` = « clock|id » of the page's last row, each URI-escaped; the page
 *     after a cursor is every row strictly after that row (a comparison);
 *   · `suite=1` is a reader that follows `next`: its `incomplet` names only a
 *     row of THIS page that could not be read; without it, `incomplet` is
 *     true while more remain;
 *   · a cursor that is not « clock|id » is refused 400 `malformed`;
 *   · each row carries exactly the keys a paid sale carries on the wire;
 *     a sale whose article is still to be paid at the door (`aLaPorte`)
 *     carries those keys plus `porteDue: true` — a yes/no fact, never an
 *     amount.
 * Its bound: it holds no clock of its own — the clock in `next` is the row's
 * `createdAt`. Her app never reads that text; it only sends it back.
 */

export const PAGE = 40;

export interface Vente {
  readonly orderId: string;
  readonly state: 'confirmed';
  readonly createdAt: string;
  readonly resellerNet: number;
  readonly productVersionId: string;
  readonly zoneTo: '';
  readonly porteDue?: true;
}

/** `n` paid sales of 2 500 net each, newest first, one minute apart. */
export function ventes(n: number, productVersionId = 'pv-bazin'): Vente[] {
  const base = Date.parse('2026-12-02T18:00:00.000Z');
  return Array.from({ length: n }, (_, i) => ({
    orderId: `ord-lp-${String(n - i).padStart(5, '0')}`,
    state: 'confirmed' as const,
    createdAt: new Date(base - i * 60_000).toISOString(),
    resellerNet: 2_500,
    productVersionId,
    zoneTo: '' as const,
  }));
}

/** The same sale, paid at checkout on its delivery fee alone: the article is still to be paid at the door. */
export const aLaPorte = (v: Vente): Vente => ({ ...v, porteDue: true });

export const curseur = (v: Vente): string => `${encodeURIComponent(v.createdAt)}|${encodeURIComponent(v.orderId)}`;

export interface Monde {
  /** A page that answers as the network dropping it (fetch rejects), once per entry. */
  readonly perdues?: Set<number>;
  /** Order ids the Worker could not read: absent from their page, which says so. */
  readonly illisibles?: ReadonlySet<string>;
}

export function pagesDuWorker(toutes: readonly Vente[], monde: Monde = {}): Route {
  return (path, _body, search) => {
    if (path !== '/reseller/ventes') return null;
    const q = new URLSearchParams(search ?? '');
    const suite = q.get('suite') === '1';
    const brut = q.get('cursor');
    let restant = toutes;
    if (brut !== null) {
      const sep = brut.indexOf('|');
      let seen: string;
      let id: string;
      try {
        if (sep < 0) throw new Error('no separator');
        seen = decodeURIComponent(brut.slice(0, sep));
        id = decodeURIComponent(brut.slice(sep + 1));
      } catch {
        return { status: 400, json: { ok: false, reason: 'malformed' } };
      }
      restant = toutes.filter((v) => v.createdAt < seen || (v.createdAt === seen && v.orderId < id));
    }
    const numero = Math.floor((toutes.length - restant.length) / PAGE) + 1;
    if (monde.perdues?.has(numero) === true) {
      monde.perdues.delete(numero);
      throw new TypeError('Network request failed');
    }
    const page = restant.slice(0, PAGE);
    const lues = page.filter((v) => monde.illisibles?.has(v.orderId) !== true);
    const next = restant.length > PAGE ? curseur(page[page.length - 1]!) : undefined;
    const incomplet = lues.length < page.length || (!suite && next !== undefined);
    return { status: 200, json: { ok: true, ventes: lues, incomplet, ...(next !== undefined ? { next } : {}) } };
  };
}
