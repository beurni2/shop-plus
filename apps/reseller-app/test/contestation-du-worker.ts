import type { Route } from './rendu';

/**
 * ═══ HER APPEAL AND HER HELD SALE, AS THE REAL WORKER ANSWERS THEM ═══
 *
 * The stand-in the walks use for `POST /reseller/ventes/{orderId}/contester`
 * and for the rows of `/reseller/ventes`. CERTIFIED against the real Worker by
 * `services/storefront-service/test/ecrans-revendeuse.e2e.test.ts`, which runs
 * THIS module beside real orders and holds both to the same status and the
 * same body for every answer below, and the same row:
 *   · the router's sentence check first: anything but `{ texte }`, or a
 *     sentence empty or longer than 200 once trimmed → 400 `bad_field`;
 *   · an order that does not exist → 404 `unknown_order`;
 *   · then the order's own book, in the order's own sequence: no decision, or a
 *     clear one → 409 `nothing_to_contest`; a ruling given → 409
 *     `already_resolved`; her words already there → 409 `already_contested`
 *     (her FIRST words stand); otherwise her trimmed sentence is recorded,
 *     → 200 `{ ok: true }`;
 *   · her row carries `lienProche` only while a non-clear decision stands, with
 *     `contestee` true once her words are recorded and the ruling once given.
 * Its bound: one page of sales (the paging is `ventes-du-worker.ts`'s, certified
 * apart), a held sale is a paid, delivered one, and the only signal is the phone.
 * A lost answer is lost AFTER the order recorded what it records — the order is
 * never kinder than the real one, and never told the phone did not hear.
 */

export interface VenteTenue {
  readonly orderId: string;
  readonly createdAt: string;
  readonly resellerNet: number;
  readonly productVersionId: string;
  /** The order's decision; absent = none yet. */
  decision?: 'auto_void' | 'held_for_review' | 'clear';
  /** Her words, once the order recorded them. */
  appel?: string;
  /** The founder's ruling, once given. */
  resolution?: 'clear' | 'violation';
}

/** The orders' own books: her sales, and every appeal any of them recorded. */
export interface Livre {
  readonly ventes: VenteTenue[];
  readonly appels: { orderId: string; texte: string }[];
}

export interface Monde {
  /** The NEXT answer of the door is lost on its way back (fetch rejects) — after the order did what it does. Once. */
  reponsePerdue?: boolean;
  /** Runs right after the order recorded her words (a walk cuts the network here). */
  apresAppel?: () => void;
}

/** Her row exactly as `/reseller/ventes` serves a paid, delivered sale. */
export function rangee(v: VenteTenue): Record<string, unknown> {
  const tenue = v.decision !== undefined && v.decision !== 'clear';
  return {
    orderId: v.orderId,
    state: 'confirmed',
    createdAt: v.createdAt,
    resellerNet: v.resellerNet,
    productVersionId: v.productVersionId,
    zoneTo: '',
    livree: true,
    ...(tenue
      ? {
          lienProche: {
            outcome: v.decision,
            signals: ['phone'],
            contestee: v.appel !== undefined,
            ...(v.resolution !== undefined ? { resolution: v.resolution } : {}),
          },
        }
      : {}),
  };
}

/** `/reseller/ventes`: one page, newest first, nothing left to read. */
export function porteVentes(livre: Livre): Route {
  return (path) =>
    path === '/reseller/ventes'
      ? {
          status: 200,
          json: {
            ok: true,
            ventes: [...livre.ventes].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).map(rangee),
            incomplet: false,
          },
        }
      : null;
}

/** What the door answers, before any loss on the way back. */
export function reponseContester(
  livre: Livre,
  orderId: string,
  body: Record<string, unknown> | null,
): { status: number; json: Record<string, unknown> } {
  const brut = body?.['texte'];
  const texte = typeof brut === 'string' ? brut.trim() : '';
  if (body === null || Object.keys(body).length !== 1 || texte === '' || texte.length > 200) {
    return { status: 400, json: { ok: false, reason: 'bad_field', field: 'texte' } };
  }
  const v = livre.ventes.find((x) => x.orderId === orderId);
  if (v === undefined) return { status: 404, json: { ok: false, reason: 'unknown_order' } };
  if (v.decision === undefined || v.decision === 'clear') return { status: 409, json: { ok: false, reason: 'nothing_to_contest' } };
  if (v.resolution !== undefined) return { status: 409, json: { ok: false, reason: 'already_resolved' } };
  if (v.appel !== undefined) return { status: 409, json: { ok: false, reason: 'already_contested' } };
  v.appel = texte;
  livre.appels.push({ orderId, texte });
  return { status: 200, json: { ok: true } };
}

/** `POST /reseller/ventes/{orderId}/contester`, with the world's losses. */
export function porteContester(livre: Livre, monde: Monde = {}): Route {
  return (path, body) => {
    const m = /^\/reseller\/ventes\/([^/]+)\/contester$/.exec(path);
    if (m === null) return null;
    const avant = livre.appels.length;
    const reponse = reponseContester(livre, decodeURIComponent(m[1]!), body);
    if (livre.appels.length > avant) monde.apresAppel?.();
    if (monde.reponsePerdue === true) {
      monde.reponsePerdue = false;
      throw new TypeError('Network request failed');
    }
    return reponse;
  };
}
