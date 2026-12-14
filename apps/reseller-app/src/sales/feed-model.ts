/**
 * RF-1b — WHAT HER SCREEN IS ALLOWED TO SAY.
 *
 * ═══ THE HONESTY PROBLEM THIS MODULE EXISTS TO SOLVE ═══
 *
 * `sales/ventes.ts` (the demo model that shipped first) names SIX states:
 * probleme · a_la_porte · en_route · en_preparation · payee · livree. Shop+ can
 * prove exactly ONE of them about a real order: `confirmed` — the operator saw
 * the provider confirm the money. « En préparation » lives in Boutik+'s book
 * (acceptedAt / readyAt) and no wire carries it back here. « En route », « à la
 * porte » and « livrée » belong to Séra, which does not exist yet.
 *
 * So this model maps ONLY what is proven and REFUSES to fill the rest. A real
 * sale renders « PAYÉE » and the screen states plainly that the next news does
 * not exist yet — because a « en route » chip drawn from nothing is not a
 * design flourish, it is a lie told to someone deciding whether to trust this
 * app with her livelihood. Queued is pending, never done (Ten Laws #7).
 *
 * READINESS-RETURN-1c (founder order 2026-08-02, canon v3.3.0): the return
 * wire now exists, so the follow-up continues two real steps further —
 * « en préparation » when the supplier accepted, « prête » when he confirmed
 * package-ready. IT STOPS THERE, and that is not a gap to be filled: « en
 * route » and « livrée » are Séra's facts and Séra does not exist. B+I-06
 * makes readiness the PRECONDITION for a pickup being requested, so a
 * « prête » chip is emphatically not a delivery claim.
 *
 * Séra's validated delivery now rides the wire too (`livree`: the order's
 * settlement lines exist), so a delivered sale reads « livrée par Séra » —
 * that fact and no softer one. « En route » and « à la porte » stay
 * unreachable. A sale whose commission the order HELD (§6.5) is not a paid
 * sale of hers: it leaves the list and is counted on its own line.
 *
 * ═══ THE MONEY ═══
 * `netFcfa` is COPIED from the wire, which copied it from the frozen Quote.
 * Nothing here recomputes a franc (Ten Laws #1/#2), and no gross figure and no
 * commission is representable in these types at all — the shape itself is the
 * guarantee, not the discipline of whoever edits the screen next.
 */

import type { FeedVente } from './feed-service';
import { finSansGain, lienRetenu } from './gains-model';

/** What she can be shown about one real sale. Note what is ABSENT and cannot
 *  be added by accident: no gross, no commission, no base, no buyer contact. */
export interface VenteReelle {
  readonly orderId: string;
  /** The chip key in the i18n catalog — never an inline string (Ten Laws #6). */
  readonly etatKey: string;
  /** HER NET, copied. The only franc on this surface. */
  readonly netFcfa: number;
  readonly createdAt: string;
  /** Present only when Boutik+ has actually said so — the screen shows the
   *  step as not-yet-happened when absent, never as done. */
  readonly acceptedAt?: string;
  readonly readyAt?: string;
}

export type FeedVue =
  /** The base URL is unset — the app cannot reach any feed. Never a fake list. */
  | { readonly kind: 'not_configured' }
  /** She has not opened the door yet (no code entered on this device). */
  | { readonly kind: 'locked' }
  | { readonly kind: 'loading' }
  /** The code was refused. ONE message — the door is not an oracle. */
  | { readonly kind: 'refused' }
  | { readonly kind: 'unreachable' }
  /** The door opened and she has no confirmed sale yet. An HONEST empty,
   *  designed as a real state, never an error wall and never a fake count.
   *
   *  It CARRIES `nonConfirmees` too (verifier round 2): the first cut dropped
   *  the count here — the one place it matters most, since rows that are all
   *  unconfirmed produce an empty view — and the comment below claimed it was
   *  surfaced. That was the same failure as B2: an assertion in prose that the
   *  code did not keep. Her screen must be able to tell « the server sent
   *  nothing » from « the server sent rows and none of them is a sale », the
   *  second being a wire bug that would otherwise be invisible. */
  | ({ readonly kind: 'empty'; readonly incomplet: boolean; readonly nonConfirmees: number } & FinsSansGain & VentesRetenues & Plafond)
  | ({
      readonly kind: 'ready';
      readonly ventes: readonly VenteReelle[];
      /** The server could not read everything it holds for her. The screen
       *  states it plainly instead of presenting a short list as the whole
       *  truth (Ten Laws #7: honest states are designed states). */
      readonly incomplet: boolean;
      /** Rows the server sent that are NOT confirmed sales. Registration only
       *  happens at the confirm transition, so this should always be 0; it is
       *  surfaced rather than silently dropped, because a silent drop is how a
       *  wire bug becomes invisible. */
      readonly nonConfirmees: number;
    } & FinsSansGain & VentesRetenues & Plafond);

/**
 * LISTES-PAGES-1 — the read stopped at its ceiling with more sales after it:
 * this is how many it holds, her most recent. Said as what it is, never as a
 * read that failed. ABSENT when she holds all of them.
 */
interface Plafond {
  readonly plafond?: number;
}

/**
 * Sales that ended before delivery — refused, or refunded — are neither a paid
 * sale nor « not a sale »: they leave the list and its total (a « PAYÉE » chip
 * on a refused parcel says money is coming that is not) and are SAID on their
 * own line, in the words « Mes gains » uses. Each key is ABSENT when there is
 * none, never a zero standing in for nothing.
 */
interface FinsSansGain {
  readonly refusees?: number;
  readonly remboursees?: number;
}

/**
 * Sales whose commission the order HELD (§6.5) and the founder has not
 * cleared: no « PAYÉE » with a net (that net is not hers while held), counted
 * on their own line that sends her to « Mes gains », where the hold and her
 * way to contest it live. ABSENT when there is none.
 */
interface VentesRetenues {
  readonly retenues?: number;
}

/**
 * THE FOUR STATES SHOP+ CAN NOW PROVE, in the order they occur, each a key in
 * the i18n catalog with its register tag (Ten Laws #6 — never inline). No
 * route or door key is reachable from this module at all.
 */
const ETAT_PAYEE_KEY = 'ventes.etat_payee';
const ETAT_PREPARATION_KEY = 'ventes.etat_preparation';
const ETAT_PRETE_KEY = 'ventes.etat_prete';
export const ETAT_LIVREE_KEY = 'ventes.etat_livree';
const ETAT_LIVRAISON_PAYEE_KEY = 'ventes.etat_livraison_payee';

/** The furthest fact proven, and nothing beyond it. Read newest first: Séra's
 *  validated delivery outranks Boutik+'s news, and readiness implies
 *  acceptance, so `readyAt` wins over `acceptedAt`. */
export function etatKeyPour(r: FeedVente): string {
  if (r.livree === true) return ETAT_LIVREE_KEY;
  if (r.readyAt !== undefined) return ETAT_PRETE_KEY;
  if (r.acceptedAt !== undefined) return ETAT_PREPARATION_KEY;
  // Only the delivery fee is paid: « PAYÉE » would say the article is too.
  return r.porteDue === true ? ETAT_LIVRAISON_PAYEE_KEY : ETAT_PAYEE_KEY;
}

/**
 * Newest first. The comparator is on the server's `createdAt` — her order of
 * events, not the order the fan-out happened to return.
 */
/**
 * `incomplet` is REQUIRED, with no default (verifier round 2 minor). A default
 * of `false` would let a screen written as `vueDesVentes(res.ventes)` report a
 * partial feed as the whole truth, with no type error to catch it — the exact
 * lie B3 was fixed to prevent. Making it required moves that from a discipline
 * to a compile error. `plafond` is required for the same reason (`null` when
 * the read holds all her sales).
 */
export function vueDesVentes(rows: readonly FeedVente[], incomplet: boolean, plafond: number | null): FeedVue {
  const refusees = rows.filter((r) => finSansGain(r) === 'refusee').length;
  const remboursees = rows.filter((r) => finSansGain(r) === 'remboursee').length;
  const vivantes = rows.filter((r) => finSansGain(r) === null);
  // Held is read only among sales that did not end: an ended sale is said
  // once, as ended — the order « Mes gains » reads them in.
  const retenues = vivantes.filter((r) => lienRetenu(r)).length;
  const fins: FinsSansGain & VentesRetenues = {
    ...(refusees > 0 ? { refusees } : {}),
    ...(remboursees > 0 ? { remboursees } : {}),
    ...(retenues > 0 ? { retenues } : {}),
    ...(plafond !== null ? { plafond } : {}),
  };
  const comptees = vivantes.filter((r) => !lienRetenu(r));
  const confirmees = comptees.filter((r) => r.state === 'confirmed');
  const nonConfirmees = comptees.length - confirmees.length;
  if (confirmees.length === 0) return { kind: 'empty', incomplet, nonConfirmees, ...fins };
  const ventes = [...confirmees]
    .sort((a, b) => (a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1))
    .map(
      (r): VenteReelle => ({
        orderId: r.orderId,
        etatKey: etatKeyPour(r),
        netFcfa: r.resellerNet,
        createdAt: r.createdAt,
        ...(r.acceptedAt !== undefined ? { acceptedAt: r.acceptedAt } : {}),
        ...(r.readyAt !== undefined ? { readyAt: r.readyAt } : {}),
      }),
    );
  return { kind: 'ready', ventes, nonConfirmees, incomplet, ...fins };
}

/** Her total, from rows already on screen — a sum of copied nets, never a
 *  recomputation from a base and a rate. */
export function totalNet(ventes: readonly VenteReelle[]): number {
  return ventes.reduce((sum, v) => sum + v.netFcfa, 0);
}
