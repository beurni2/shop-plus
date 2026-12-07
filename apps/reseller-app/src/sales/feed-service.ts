/**
 * RF-1b — HER CLIENT TO HER OWN FEED (`GET /reseller/ventes` on Shop+).
 *
 * THE CREDENTIAL IS NOT IN THE BUNDLE, and that is the whole point. The one
 * outbound key this app ever shipped (the shared storefront write key) rode
 * inside the published EAS update — shared, readable, and unable to tell one
 * reseller from another; the repo's standing note called it « a scanner-
 * stopper, not a lock ». This seam was the first piece of real identity: the
 * code is TYPED BY HER, held on her device, sent as a Bearer, and never
 * compiled into anything. ACCES-ARME-2 finished the road — the write key is
 * retired and her session is the only credential the app holds. Only the BASE
 * URL comes from the environment.
 *
 * WHAT COMES BACK is the server's allowlist projection and nothing more — her
 * net (copied off the frozen Quote, never recomputed here), the order's own
 * state. No base price, no commission, no gross, no buyer area, no buyer
 * contact. This module RE-VALIDATES every row at the boundary and drops
 * a malformed one WHOLE rather than rendering half a sale.
 *
 * RN-safe (Metro law): zero `@platform/*` runtime imports — the row shape is
 * mirrored locally and the service is the authority that produced it.
 */
import { baseSure } from '../vitrine/fetch-borne';

/** A read that hangs forever is a screen that lies « chargement » forever
 *  (the law learned the hard way on the founder's console). Per page. */
export const FEED_TIMEOUT_MS = 12_000;
/** One budget for the whole walk: 25 pages of 12 s each would hold « Lecture de vos ventes… » for 5 minutes. */
export const FEED_TOTAL_MS = 30_000;

/**
 * LISTES-PAGES-1 — the most pages one read of her sales follows: 25 pages of
 * 40, the same honest ceiling as the founder's console (DISPATCH-PAGES-1:
 * « the honest ceiling is now 1 000 orders »). Past it her screens say they
 * show her most recent sales — never that something could not be read.
 */
export const PAGES_MAX = 25;

/** The order's own state, exactly as the order holds it: the canon order
 *  statuses, every one of which the service forwards verbatim. A reader that
 *  knew only some of them dropped the rest — a refunded sale vanished and her
 *  list was called incomplete. Preparation news arrives separately, on the
 *  return wire built in READINESS-RETURN-1c (`acceptedAt` / `readyAt`), and
 *  Séra's word on the delivery rides as `livree` / `refusee` below. */
export type FeedState =
  | 'quote_issued'
  | 'reserved'
  | 'payment_pending'
  | 'paid'
  | 'confirmed'
  | 'payment_failed'
  | 'cancelled'
  | 'refunded';

/**
 * RELATED-PARTY-1 — §6.5 on one of her sales, exactly as `/entry/reseller/{id}`
 * builds it and ONLY when a non-clear decision stands: the outcome, the signals
 * it rests on (the basis she can contest), whether she contested, and the
 * founder's ruling once there is one. Absent on an ordinary sale.
 */
export interface LienProche {
  readonly outcome: 'auto_void' | 'held_for_review';
  readonly signals: readonly string[];
  readonly contestee: boolean;
  readonly resolution?: 'clear' | 'violation';
}

/** One row exactly as `/entry/reseller/{id}` builds it, field for field. */
export interface FeedVente {
  readonly orderId: string;
  readonly state: FeedState;
  readonly createdAt: string;
  /** HER NET — the only franc figure on this wire. */
  readonly resellerNet: number;
  readonly productVersionId: string;
  /**
   * READINESS-RETURN-1c — Boutik+'s preparation news, present ONLY once the
   * supplier actually acted. OPTIONAL on purpose: absent means « not yet »,
   * never « no », and a default would turn a missing step into a claimed one.
   */
  readonly acceptedAt?: string;
  readonly readyAt?: string;
  readonly lienProche?: LienProche;
  /** Séra validated the delivery (the order's settlement lines exist). Present only when true. */
  readonly livree?: true;
  /** The order ended before delivery: a refusal is recorded, whatever is due back. Present only when true. */
  readonly refusee?: true;
  /** Paid at checkout on its delivery fee alone: the article is still to be paid at the door. Present only when true; never an amount. */
  readonly porteDue?: true;
}

export type FeedResult =
  | {
      readonly ok: true;
      readonly ventes: readonly FeedVente[];
      /** TRUE when the server could not read a row it holds for her (a
       *  failed order read, on any page). Her screen must SAY SO — a short
       *  list served as a complete one is the same lie as a fake count. */
      readonly incomplet: boolean;
      /** LISTES-PAGES-1 — present only when the read stopped at `PAGES_MAX` or
       *  at `FEED_TOTAL_MS` with more sales after it: how many sales it holds,
       *  her most recent. */
      readonly plafond?: number;
    }
  | { readonly ok: false; readonly reason: 'unauthorized' | 'unreachable' | 'malformed' };

type FeedPage =
  | { readonly ok: true; readonly ventes: readonly FeedVente[]; readonly incomplet: boolean; readonly next?: string }
  | { readonly ok: false; readonly reason: 'unauthorized' | 'unreachable' | 'malformed' };

export interface ResellerFeedPort {
  /** `code` is her account session (`SPS-…`). It is a PARAMETER, never a
   *  field of this object, so it cannot be captured at construction and
   *  logged. */
  mesVentes(code: string): Promise<FeedResult>;
  /** RELATED-PARTY-1 — her one sentence on one held sale, riding the same code. */
  contester(code: string, orderId: string, texte: string): Promise<ContestResult>;
}

const STATES: readonly string[] = [
  'quote_issued',
  'reserved',
  'payment_pending',
  'paid',
  'confirmed',
  'payment_failed',
  'cancelled',
  'refunded',
] satisfies readonly FeedState[];

/** STRICT boundary reader: every field checked, a bad row dropped WHOLE.
 *  A row that is missing its net, or carries a net that is not a franc
 *  integer, is not rendered as a sale with a blank amount — it is not
 *  rendered at all. */
export function readFeedVente(raw: unknown): FeedVente | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const { orderId, state, createdAt, resellerNet, productVersionId } = r;
  if (typeof orderId !== 'string' || orderId === '') return null;
  if (typeof state !== 'string' || !STATES.includes(state)) return null;
  if (typeof createdAt !== 'string' || createdAt === '') return null;
  if (typeof resellerNet !== 'number' || !Number.isInteger(resellerNet) || resellerNet < 0) return null;
  if (typeof productVersionId !== 'string') return null;
  // No buyer area is read or kept: the server sends an empty one for now so
  // apps already installed (which drop a row without it) keep her sales.
  const { acceptedAt, readyAt } = r;
  // Each instant is carried only when it is a non-empty string. A malformed
  // one is DROPPED rather than failing the whole row: a real confirmed sale
  // must not vanish from her feed because a preparation clock was garbled.
  return {
    orderId,
    state: state as FeedState,
    createdAt,
    resellerNet,
    productVersionId,
    ...(typeof acceptedAt === 'string' && acceptedAt !== '' ? { acceptedAt } : {}),
    ...(typeof readyAt === 'string' && readyAt !== '' ? { readyAt } : {}),
    // Like the instants: only a literal `true` is a fact; anything else is
    // « not known » and the row stays whole.
    ...(r['livree'] === true ? { livree: true as const } : {}),
    ...(r['refusee'] === true ? { refusee: true as const } : {}),
    ...(r['porteDue'] === true ? { porteDue: true as const } : {}),
    ...(() => {
      const lien = readLienProche(r['lienProche']);
      return lien !== undefined ? { lienProche: lien } : {};
    })(),
  };
}

/** RELATED-PARTY-1 — the field in the shape the order builds, or nothing (a malformed one is not a row we drop, only a field we ignore). */
function readLienProche(raw: unknown): LienProche | undefined {
  if (raw === null || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const { outcome, signals, contestee, resolution } = r;
  if (outcome !== 'auto_void' && outcome !== 'held_for_review') return undefined;
  if (!Array.isArray(signals) || !signals.every((s) => typeof s === 'string')) return undefined;
  if (typeof contestee !== 'boolean') return undefined;
  if (resolution !== undefined && resolution !== 'clear' && resolution !== 'violation') return undefined;
  return { outcome, signals: signals as string[], contestee, ...(resolution !== undefined ? { resolution } : {}) };
}

export type ContestResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'unauthorized' | 'refused' | 'unreachable' };

export class HttpResellerFeed implements ResellerFeedPort {
  constructor(private readonly base: string) {}

  /**
   * LISTES-PAGES-1 — every page of her sales, following each page's `next`,
   * WHOLE OR NOTHING: a page that fails fails the read, so a short list is
   * never shown as if it were all of them (and a 401 on any page is the one
   * refusal). `incomplet` is true when any page could not read a row.
   */
  async mesVentes(code: string): Promise<FeedResult> {
    const ventes: FeedVente[] = [];
    let incomplet = false;
    let cursor: string | undefined;
    const debut = Date.now();
    for (let pages = 0; pages < PAGES_MAX; pages += 1) {
      // Pages come newest first, so what she holds at the budget IS her most recent sales.
      if (pages > 0 && Date.now() - debut >= FEED_TOTAL_MS) return { ok: true, ventes, incomplet, plafond: ventes.length };
      const page = await this.unePage(code, cursor);
      if (!page.ok) return page;
      ventes.push(...page.ventes);
      incomplet = incomplet || page.incomplet;
      if (page.next === undefined) return { ok: true, ventes, incomplet };
      cursor = page.next;
    }
    return { ok: true, ventes, incomplet, plafond: ventes.length };
  }

  /** One page, as a reader that follows `next` (`suite=1`). */
  private async unePage(code: string, cursor: string | undefined): Promise<FeedPage> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
    try {
      const apres = cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`;
      const res = await fetch(`${this.base.replace(/\/$/, '')}/reseller/ventes?suite=1${apres}`, {
        headers: { Authorization: `Bearer ${code}` },
        signal: controller.signal,
      });
      // ONE refusal, whatever the server's reason — the door never tells a
      // guesser whether a code exists.
      if (res.status === 401) return { ok: false, reason: 'unauthorized' };
      if (!res.ok) return { ok: false, reason: 'unreachable' };
      const body = (await res.json()) as unknown;
      if (typeof body !== 'object' || body === null) return { ok: false, reason: 'malformed' };
      const rows = (body as Record<string, unknown>)['ventes'];
      if (!Array.isArray(rows)) return { ok: false, reason: 'malformed' };
      const ventes: FeedVente[] = [];
      let dropped = 0;
      for (const row of rows) {
        const parsed = readFeedVente(row);
        if (parsed === null) dropped += 1;
        else ventes.push(parsed);
      }
      // Incomplete if the SERVER said so, or if this reader itself had to drop
      // a row — either way she is not looking at all of her sales.
      const declared = (body as Record<string, unknown>)['incomplet'] === true;
      const next = (body as Record<string, unknown>)['next'];
      if (next !== undefined && (typeof next !== 'string' || next === '')) return { ok: false, reason: 'malformed' };
      return { ok: true, ventes, incomplet: declared || dropped > 0, ...(next !== undefined ? { next } : {}) };
    } catch {
      // an abort and a dead network are the same thing to her: not reached
      return { ok: false, reason: 'unreachable' };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * RELATED-PARTY-1 — `POST /reseller/ventes/{orderId}/contester { texte }`,
   * riding her session. 401 → unauthorized; her words already on the order
   * (`already_contested`) → ok; any other named refusal (the order's own:
   * nothing to contest, already resolved, not hers, a bad sentence) →
   * refused; anything else → unreachable. The text is the
   * screen's to bound; the service bounds it again.
   */
  async contester(code: string, orderId: string, texte: string): Promise<ContestResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
    try {
      const res = await fetch(`${this.base.replace(/\/$/, '')}/reseller/ventes/${encodeURIComponent(orderId)}/contester`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${code}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ texte }),
        signal: controller.signal,
      });
      if (res.status === 401) return { ok: false, reason: 'unauthorized' };
      // ECRANS-REVENDEUSE-1 — her words already on the order are on record: a
      // retry after an answer lost on its way back meets them (her FIRST words
      // stand), and that is the outcome of a first send that was answered.
      // Only the order's own reason says so; any other 409 stays a refusal.
      if (res.status === 409) {
        const corps = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (corps?.['ok'] === false && corps['reason'] === 'already_contested') return { ok: true };
        return { ok: false, reason: 'refused' };
      }
      if (res.status === 400 || res.status === 404) return { ok: false, reason: 'refused' };
      if (!res.ok) return { ok: false, reason: 'unreachable' };
      return { ok: true };
    } catch {
      return { ok: false, reason: 'unreachable' };
    } finally {
      clearTimeout(timer);
    }
  }
}

/** NULL when the base is unset — never a demo adapter that cannot fail
 *  (RESELLER-SEAM-HONESTY-1: an unset env must not look like a working feed).
 *  Note there is NO key here: her code is typed, never bundled. */
export function resolveResellerFeed(): ResellerFeedPort | null {
  const base = baseSure(process.env.EXPO_PUBLIC_STOREFRONT_BASE);
  if (base !== null) return new HttpResellerFeed(base);
  return null;
}
