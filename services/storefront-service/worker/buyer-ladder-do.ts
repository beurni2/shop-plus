import { estRestauration, restauration } from './restauration.js';
import { estRemise, remise } from './remise-a-zero.js';
import {
  appliquerRefus,
  cleAcheteur,
  decideBuyerRung,
  eligibiliteInitiale,
  familleDuNumero,
  PREPAY_ONLY_WINDOW_DAYS,
  REFUSAL_REASONS,
  type RefusalReason,
} from '@shop-plus/commerce-core';

/**
 * SP6.3 — THE BUYER-REFUSAL LADDER BOOK (§6.4; OWNER: Risk).
 *
 * ONE DURABLE OBJECT PER BUYER, named by `cleAcheteur(phone)`. That naming is
 * the whole design: a Durable Object named by a key IS the per-buyer lock, so
 * two refusals reported for the same woman at the same moment serialize without
 * a transaction anywhere, and a refusal reported for a different woman cannot
 * touch her record.
 *
 * ═══ WHERE THE RUNG IS ENFORCED, AND WHY IT IS NOT AT QUOTE ═══
 *
 * Founder ruling, 2026-08-04. §6.1 says the Option-B gate is « evaluated at
 * quote » — but at quote time Shop+ knows no buyer: `QuoteRequest` carries slug,
 * pid, paymentMode, zoneTo, attributionResellerId and requestKey, and nothing
 * that identifies her. Her phone arrives one step later, with the dispatch
 * contact at ORDER CREATE (BC-1a). A ladder keyed to a buyer therefore has no
 * key at the moment the spec names.
 *
 * So the four conditions that ARE knowable at quote stay at quote (seller tier,
 * category, price cap, zone) and the buyer rung is evaluated the moment its
 * input exists — at order create, still **before any money moves and before any
 * custody**. The cost is honest and was stated to the founder before he ruled:
 * she chooses « payer à la livraison », fills in her details, and only then is
 * redirected to full prepayment. The alternative — asking her to type her phone
 * before she is shown a price so the check can run earlier — was rejected
 * because it is self-declared: one changed digit and she walks away from her own
 * history. This slice's sibling removed the last self-declared §6.1 input; it
 * would have been strange to add one back a slice later.
 *
 * ═══ WHAT THIS OBJECT DOES NOT DO ═══
 *
 * It holds no money, no order, no contact — only the canonical
 * `PayAtDoorEligibility` for one key. It never decides: `appliquerRefus`
 * (commerce-core, §6.4, pure and exhaustively tested) decides, and this object
 * stores what that returned. A rung rule must be readable in one file, not
 * spread between a decision and a database.
 */

const RECORD_KEY = 'eligibility';

/**
 * REFUS-IDEMPOTENCE-1 — ONE ORDER, ONE REFUSAL ON HER LADDER.
 *
 * FOUNDER RULING, 2026-08-04 (option A of three put to him): the idempotency
 * key is **derived from the order**, not supplied by the caller. `orderId` is
 * already in the route's path, so the wire does not change at all — no new
 * field on a body whose one-field shape is its safety property.
 *
 * ═══ WHY THIS ROUTE NEEDED A KEY AT ALL ═══
 *
 * Without one, a double-tap — or a retry after a dropped response on a Ouaga
 * connection — records TWO buyer-fault refusals for ONE doorstep. §6.4: « 1st
 * ordinary buyer-fault → next order requires higher delivery commitment or
 * small product deposit; 2nd → FULL_PREPAY for next 3 orders ». So one network
 * fault on the founder's phone cost a real buyer full prepayment on her next
 * three orders. `appliquerRefus` is already replay-safe for TERMINAL states
 * (suspended/restricted re-escalate to nothing); this closes the ordinary
 * middle, which is exactly where the punishment lands.
 *
 * ═══ THE KEY LIVES IN THE PER-BUYER OBJECT, WHICH IS ALSO THE LOCK ═══
 *
 * The DO named by her phone key already serialises everything written about
 * her, so two simultaneous taps queue here and the second one reads what the
 * first one wrote. A key held anywhere else would need a transaction to say
 * the same thing.
 *
 * ═══ A DIFFERENT REASON FOR THE SAME ORDER IS REFUSED, NOT SWALLOWED ═══
 *
 * Replaying the SAME reason returns the first answer byte-for-byte. Sending a
 * DIFFERENT one is not a retry — it is a correction, and answering it with the
 * old record would show « premier manquement noté » to an operator who just
 * pressed « Fraude » and let him believe it landed. It answers 409 naming what
 * IS recorded. Correcting a recorded refusal has no route in this slice, by
 * design: reversing a rung is its own decision, not a side effect of a retry.
 */
const refusKey = (orderId: string): string => `refus:${orderId}`;

interface RefusApplique {
  readonly reason: RefusalReason;
  readonly record: unknown;
  readonly rung: string;
  readonly escalated: boolean;
  /** When it was recorded. Absent on entries an earlier release wrote. */
  readonly at?: string;
  /** « Annuler ce signalement »: when the founder took it back. It then counts for nothing. */
  readonly annuleLe?: string;
}

/** The DO name for a buyer, or `null` when her phone cannot be keyed. */
export function ladderName(phone: string): string | null {
  const key = cleAcheteur(phone);
  return key === null ? null : `ladder:${key}`;
}

/**
 * Every ladder her number can be stored under (`familleDuNumero`), the one
 * she typed first, or `null` when it cannot be keyed. A reader asks them all;
 * a writer keeps the one that already holds her record.
 */
export function ladderNames(phone: string): readonly string[] | null {
  const key = cleAcheteur(phone);
  return key === null ? null : familleDuNumero(key).map((k) => `ladder:${k}`);
}

const MAX_ID = 191;
const idsLus = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length > 0 && v.length <= 64 && v.every((x) => typeof x === 'string' && x !== '' && x.length <= MAX_ID)
    ? (v as string[])
    : null;

/**
 * The instant a fault is replayed at, for recomputing her record without one
 * taken back: its own instant; on an entry an earlier release wrote at the
 * second rung, the instant its window was opened from; otherwise the instant
 * the router read on the order's own stored Séra event (`instants`). Where it
 * stands in the order is a separate question (`ordreDe`).
 */
function instantDe(orderId: string, e: RefusApplique, instants: Record<string, string>): string | undefined {
  if (e.at !== undefined) return e.at;
  const fin = (e.record as { prepayOnlyUntil?: unknown } | null)?.prepayOnlyUntil;
  if (e.rung === 'prepay_only_window' && typeof fin === 'string' && !Number.isNaN(Date.parse(fin))) {
    return new Date(Date.parse(fin) - PREPAY_ONLY_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  }
  return instants[orderId];
}

/**
 * Where a fault stands in the order they happened: its own instant, else the
 * instant Séra recorded the refusal. Every entry an earlier release wrote is
 * put on Séra's clock, the second rung's too, so that two of them are never
 * compared across two clocks.
 */
function ordreDe(orderId: string, e: RefusApplique, instants: Record<string, string>): string | undefined {
  return e.at ?? instants[orderId];
}

interface Env {
  readonly LADDER?: DurableObjectNamespace;
}

export class BuyerLadderDO {
  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    if (estRemise(request)) return remise(request, this.state);
    const { pathname } = new URL(request.url);

    /**
     * READ. A buyer with no record is not an error — she is a buyer who has
     * never refused anything, and the honest answer is the top of the ladder.
     * Synthesised rather than written on read, so a read never mutates.
     */
    if (request.method === 'GET' && pathname === '/entry') {
      const stored = await this.state.storage.get<unknown>(RECORD_KEY);
      const buyerRef = (await this.state.storage.get<string>('buyerRef')) ?? 'anonyme';
      return Response.json({
        ok: true,
        record: stored ?? eligibiliteInitiale(buyerRef),
        known: stored !== undefined,
      });
    }

    /**
     * RECORD ONE REFUSAL. The reason is the caller's; everything that follows
     * from it is §6.4's. The route is reachable only through a secret-gated
     * outer door (`index.ts`) — a buyer can never move her own rung, and a
     * reseller can never move her customer's.
     */
    if (request.method === 'POST' && pathname === '/entry/refusal') {
      const body = (await request.json().catch(() => null)) as
        | { buyerRef?: unknown; reason?: unknown; at?: unknown; orderId?: unknown; colis?: unknown }
        | null;
      if (body === null) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });

      const { buyerRef, reason, at, orderId } = body;
      if (typeof buyerRef !== 'string' || buyerRef === '' || buyerRef.length > 191) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'buyerRef' }, { status: 400 });
      }
      // REFUS-IDEMPOTENCE-1 — REQUIRED, and required rather than optional on
      // purpose: an internal caller that forgot it would silently get the old
      // count-every-tap behaviour back, which is the bug this slice exists to
      // remove. The router supplies it from the path it already matched.
      if (typeof orderId !== 'string' || orderId === '' || orderId.length > 191) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'orderId' }, { status: 400 });
      }
      // The vocabulary is CLOSED (§6.4). An unrecognised reason is refused by
      // name rather than treated as an ordinary fault — guessing which rung an
      // unknown word belongs on is exactly how a buyer gets punished for a typo.
      if (typeof reason !== 'string' || !(REFUSAL_REASONS as readonly string[]).includes(reason)) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'reason' }, { status: 400 });
      }
      if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'at' }, { status: 400 });
      }
      // The orders that left in one bag with this one: one refused doorstep.
      const colis = body.colis === undefined ? [orderId] : idsLus(body.colis);
      if (colis === null) return Response.json({ ok: false, reason: 'bad_field', field: 'colis' }, { status: 400 });

      // ═══ THE KEY IS CONSULTED BEFORE ANYTHING IS DECIDED ═══
      //
      // A replay must not even reach `appliquerRefus`: the answer it gets is
      // the one the FIRST call produced, read back from storage, so a rung
      // rule that changes between deploys can never make a retry disagree with
      // the note that is already on her record.
      const deja = await this.state.storage.get<RefusApplique>(refusKey(orderId));
      // A fault the founder took back counts for nothing: a new « Signaler » replaces it.
      if (deja !== undefined && deja.annuleLe === undefined) {
        if (deja.reason !== reason) {
          return Response.json(
            { ok: false, reason: 'already_recorded', recorded: deja.reason },
            { status: 409 },
          );
        }
        return Response.json({
          ok: true,
          record: deja.record,
          rung: deja.rung,
          escalated: deja.escalated,
          // The only way a caller can tell a retry from a first call. The
          // console needs it for nothing but the truth; the ladder needs it
          // for nothing at all.
          replay: true,
        });
      }
      // ONE DOORSTEP, ONE FAULT (founder choice 14): a fault standing on
      // another article of the same bag answers for the whole bag, and
      // nothing is recorded again.
      for (const autre of colis) {
        if (autre === orderId) continue;
        const surLeColis = await this.state.storage.get<RefusApplique>(refusKey(autre));
        if (surLeColis !== undefined && surLeColis.annuleLe === undefined) {
          return Response.json(
            { ok: false, reason: 'already_recorded_for_package', recorded: surLeColis.reason, orderId: autre },
            { status: 409 },
          );
        }
      }

      const stored = await this.state.storage.get<Parameters<typeof appliquerRefus>[0]>(RECORD_KEY);
      const current = stored ?? eligibiliteInitiale(buyerRef);
      const decision = appliquerRefus(current, reason as RefusalReason, at);
      // ONE WRITE FOR THE THREE FACTS. `put` with an object is a single atomic
      // write in Durable Object storage, so there is no window in which the
      // record advanced but the key that guards it did not — a crash between
      // two separate puts would have re-armed the double-count on the retry.
      await this.state.storage.put({
        [RECORD_KEY]: decision.record,
        buyerRef,
        [refusKey(orderId)]: {
          reason: reason as RefusalReason,
          record: decision.record,
          rung: decision.rung,
          escalated: decision.escalated,
          at,
        } satisfies RefusApplique,
      });
      return Response.json({ ok: true, record: decision.record, rung: decision.rung, escalated: decision.escalated });
    }

    /**
     * THE BAG'S FAULT IN FORCE, for the founder's dispatch rows: the order it
     * stands on and its reason, or null. INTERNAL ONLY.
     */
    if (request.method === 'POST' && pathname === '/entry/signalement') {
      const body = (await request.json().catch(() => null)) as { orderIds?: unknown } | null;
      const ids = idsLus(body?.orderIds);
      if (ids === null) return Response.json({ ok: false, reason: 'bad_field', field: 'orderIds' }, { status: 400 });
      for (const id of ids) {
        const e = await this.state.storage.get<RefusApplique>(refusKey(id));
        if (e !== undefined && e.annuleLe === undefined) {
          return Response.json({ ok: true, signalement: { orderId: id, reason: e.reason } });
        }
      }
      return Response.json({ ok: true, signalement: null });
    }

    /**
     * « ANNULER CE SIGNALEMENT » (founder choice 16) — the fault standing on
     * the named order, or else on its bag, is taken back: kept and marked,
     * never erased, and her record is worked out again by `appliquerRefus`
     * from the faults still standing, in the order they happened. A second
     * press answers the same, as a replay. INTERNAL ONLY: the founder's
     * key-C door names the bag from the order's own record.
     *
     * An entry an earlier release wrote carries no instant: each one's Séra
     * instant is asked of the router (`instants_needed`), which reads it on
     * that order's stored Séra event. They are put in order on that clock and
     * each is replayed at the instant its record was built on — the second
     * rung's own window, else Séra's.
     */
    if (request.method === 'POST' && pathname === '/entry/refusal/cancel') {
      const body = (await request.json().catch(() => null)) as { orderIds?: unknown; at?: unknown; instants?: unknown } | null;
      const ids = idsLus(body?.orderIds);
      if (ids === null) return Response.json({ ok: false, reason: 'bad_field', field: 'orderIds' }, { status: 400 });
      const at = body?.at;
      if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'at' }, { status: 400 });
      }
      const brut = body?.instants ?? {};
      if (brut === null || typeof brut !== 'object' || Array.isArray(brut) || Object.values(brut).some((v) => typeof v !== 'string' || Number.isNaN(Date.parse(v)))) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'instants' }, { status: 400 });
      }
      const instants = brut as Record<string, string>;

      let cible: { id: string; e: RefusApplique } | undefined;
      let dejaPris: { id: string; e: RefusApplique } | undefined;
      for (const id of ids) {
        const e = await this.state.storage.get<RefusApplique>(refusKey(id));
        if (e === undefined) continue;
        if (e.annuleLe === undefined) {
          cible = { id, e };
          break;
        }
        if (dejaPris === undefined || e.annuleLe > (dejaPris.e.annuleLe ?? '')) dejaPris = { id, e };
      }
      if (cible === undefined) {
        if (dejaPris === undefined) return Response.json({ ok: false, reason: 'nothing_recorded' }, { status: 404 });
        const record = await this.state.storage.get<unknown>(RECORD_KEY);
        return Response.json({ ok: true, cancelled: dejaPris.e.reason, orderId: dejaPris.id, record, replay: true });
      }

      const debout: { id: string; e: RefusApplique; ordre: string | undefined; instant: string | undefined }[] = [];
      for (const [cle, e] of await this.state.storage.list<RefusApplique>({ prefix: 'refus:' })) {
        const id = cle.slice('refus:'.length);
        if (id === cible.id || e.annuleLe !== undefined) continue;
        debout.push({ id, e, ordre: ordreDe(id, e, instants), instant: instantDe(id, e, instants) });
      }
      const manquants = debout.filter((d) => d.ordre === undefined).map((d) => d.id);
      if (manquants.length > 0) {
        return Response.json({ ok: false, reason: 'instants_needed', orderIds: manquants }, { status: 409 });
      }
      debout.sort((a, b) => (a.ordre! < b.ordre! ? -1 : a.ordre! > b.ordre! ? 1 : a.id < b.id ? -1 : 1));
      const buyerRef = (await this.state.storage.get<string>('buyerRef')) ?? 'anonyme';
      let record = eligibiliteInitiale(buyerRef);
      for (const d of debout) record = appliquerRefus(record, d.e.reason, d.instant!).record;
      await this.state.storage.put({
        [RECORD_KEY]: record,
        [refusKey(cible.id)]: { ...cible.e, annuleLe: at } satisfies RefusApplique,
      });
      return Response.json({ ok: true, cancelled: cible.e.reason, orderId: cible.id, record });
    }

    return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
  }
}

/**
 * THE READ THE ORDER-CREATE PATH MAKES.
 *
 * `undefined` when there is no ladder binding at all (an unconfigured Worker) —
 * the caller decides what that means, and it decides FAIL-CLOSED for the door
 * mode, the same way an unreadable supply projection does.
 */
export async function lireEligibilite(env: Env, phone: string): Promise<unknown | undefined> {
  const names = ladderNames(phone);
  if (names === null || env.LADDER === undefined) return undefined;
  // ONE NUMBER, ANY SPELLING: every ladder it can be stored under is read,
  // and the first one whose rung refuses the door is the answer; otherwise
  // the one she typed. One that cannot be read refuses, as it always has.
  const records: unknown[] = [];
  for (const name of names) {
    const res = await env.LADDER.get(env.LADDER.idFromName(name))
      .fetch(new Request('https://do/entry'))
      .catch(() => null);
    if (res === null) return undefined;
    const body = (await res.json().catch(() => null)) as { ok?: boolean; record?: unknown } | null;
    if (body?.ok !== true) return undefined;
    records.push(body.record);
  }
  const now = new Date().toISOString();
  return records.find((r) => !decideBuyerRung(r, now).allowed) ?? records[0];
}

/**
 * THE LADDER A NEW FAULT IS WRITTEN ON: of every ladder her number can be
 * stored under, the first that already holds a record; otherwise the one she
 * typed. `undefined` when one cannot be read.
 */
export async function ladderTenu(ladder: DurableObjectNamespace, names: readonly string[]): Promise<string | undefined> {
  for (const name of names) {
    const res = await ladder.get(ladder.idFromName(name)).fetch(new Request('https://do/entry')).catch(() => null);
    const body = res === null ? null : ((await res.json().catch(() => null)) as { ok?: boolean; known?: boolean } | null);
    if (body?.ok !== true) return undefined;
    if (body.known === true) return name;
  }
  return names[0];
}
