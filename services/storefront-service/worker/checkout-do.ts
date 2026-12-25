import { estRestauration, restauration } from './restauration.js';
import {
  RESERVATION_TTL_MS,
  decideReservation,
  zoneWithCity,
  type ReleaseCommand,
  type ReservationState,
  type ReserveCommand,
} from '@shop-plus/commerce-core';
import {
  decideIssueQuote,
  decideReserveForQuote,
  decideStoreQuote,
  readStoredQuote,
  toBuyerQuoteView,
  type QuoteRequest,
} from '../src/checkout-core.js';
import { PACKAGE_ORDERS_MAX, PACKAGE_ORDERS_MIN, splitPackageDeliveryFee } from '@platform/contracts';
import type { ColisGroupingPort } from '../src/colis-source.js';
import { quoteDeliveryFee } from '../src/delivery-source.js';
import type { ListingEntry } from '../src/listing-core.js';
import type { ProductDescription, SupplyPresence } from '../src/supply-source.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * CheckoutDO — THE DURABLE QUOTE AUTHORITY (SP3.2a).
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * One Durable Object instance PER QUOTE (`idFromName(quoteId)`), so every
 * command touching one quote — issue, read, reserve — serializes through one
 * workerd input gate. That is the real mechanism the storefront, listing and
 * reservation DOs already use, not a shim, and it is what makes « one
 * reservation per quote » and « one quote per id » structural rather than
 * enforced.
 *
 * A SECOND ROLE on the same class, addressed by `idFromName('key:'+requestKey)`:
 * the per-request-key POINTER — Shape C, the exact pattern the storefront slug
 * pointer already uses. It holds `{ quoteId }` and nothing else, is claimed
 * ONCE, and is the serialization point that makes the no-duplicate-charge
 * gate's foundation atomic: two concurrent requests carrying the same key reach
 * that one object one after the other, and the second is TOLD the first's quote
 * id rather than being allowed to mint a second quote.
 *
 * A THIRD ROLE, one instance for everybody (`idFromName(ARRET_NAME)`): the
 * founder's stop button for new prices (ARRET-COMMANDES-1) — one record, read
 * by every new price and written from his console alone.
 *
 * ═══ WHAT LIVES HERE AND WHAT DOES NOT ═══
 *
 * The DECISIONS are all in `../src/checkout-core.ts` (pure) and, behind it, the
 * FROZEN VAULT (`issueQuote`, `ImmutableQuoteStore`, `decideReservation`). This
 * file is storage plumbing and HTTP: it reads bytes, applies a decision, writes
 * bytes. It performs NO arithmetic on money — not one addition — and the only
 * amount that ever appears in it is the one the vault put on the Quote.
 *
 * ═══ THE ROUTER'S TWO LAWS ═══
 *
 *  1. NO AMOUNT MAY ARRIVE. The accepted body is an ALLOWLIST; any key outside
 *     it is REFUSED, never ignored. A buyer who sends `buyerTotal` is told no,
 *     and the shape it would have to land in does not exist (`QuoteRequest`).
 *  2. NO ECONOMICS MAY LEAVE. Every response is built by `toBuyerQuoteView` or
 *     by an explicit literal. The full Quote never crosses this boundary.
 */

const QUOTE_BYTES_KEY = 'quote-canonical-bytes';
/**
 * ORDER-PAID-WIRE-1b — the three facts `order.confirmed.v1` needs that the
 * canon Quote artifact does not carry: `productVersionId`, `zoneTo` (from the
 * VALIDATED request this object is issuing for) and `offerVersion` (from the
 * RESOLVED listing). Written in the SAME atomic batch as the bytes, so a quote
 * either carries its fulfillment facts or does not exist — there is no
 * interleaving in which the order later reads bytes without them. Internal
 * wire only; `toBuyerQuoteView` never sees this record.
 */
const QUOTE_FULFILLMENT_KEY = 'quote-fulfillment-facts';
/** The INTENT this quote answers, written beside its bytes (verifier BLOCKER,
 *  round 3): the one object that owns the quote also owns the question it was
 *  issued for, so the two can never be judged in separate, interleavable acts. */
const QUOTE_INTENT_KEY = 'quote-intent-fingerprint';
/**
 * COLIS-FOURNISSEUR-1 — the package this quote was priced in: its products,
 * in the package's own order, and the ONE delivery fee Séra stated for it
 * (this quote carries its share). Written in the same act as the bytes;
 * absent when the article travels alone.
 */
const QUOTE_COLIS_KEY = 'quote-colis';
/**
 * The gift list this quote was priced for (its token), when the friend asked
 * by naming the list. Written in the same act as the bytes; absent on an
 * ordinary price. The order door reads it to tell a gift price from an
 * ordinary one that names the same list.
 */
const QUOTE_LISTE_KEY = 'quote-liste';
const RESERVATION_KEY = 'reservation-state';
const KEY_POINTER_KEY = 'request-key-pointer';
/** ARRET-COMMANDES-1 — the one object holding the stop button, and its one record. */
export const ARRET_NAME = 'arret-commandes';
const ARRET_KEY = 'arret';
/** `since`: when the button last CHANGED side — a second tap on the same side keeps it. */
interface Arret {
  readonly stopped: boolean;
  readonly since: string;
}

/**
 * G4 CHECKOUT-KILL — the kill-switch snapshot the vault reads, now a REAL
 * SWITCH. It was a hardcoded empty literal (journalled): `checkout_killed`
 * existed and was tested, but nothing could trip it at runtime. The kills now
 * come from THIS WORKER'S ENV: `CHECKOUT_KILL` non-empty ⇒ the 'checkout' kill
 * is on and every new quote refuses `checkout_killed` (503). ANY non-empty
 * value arms — a typo'd value over-triggers rather than under-triggers, which
 * is the right failure direction for an emergency stop.
 *
 * DELIBERATELY env, not a fetched snapshot: an env read is atomic with the
 * request — no fetch, no cache, and no outage in which the switch could
 * silently disarm (flags-client's EMPTY_SNAPSHOT reads kills OFF on a fetch
 * failure; that caveat binds any future remote-snapshot slice, and cannot
 * occur here because there is nothing to fail). Armed and disarmed in seconds,
 * no code deploy: `wrangler secret put CHECKOUT_KILL` / `wrangler secret
 * delete CHECKOUT_KILL`. The shape stays the literal `flags-client` snapshot
 * (structural — that package is still not a dependency of this service); only
 * the 'checkout' kill has a call site (`issueQuote`), so only it is wired.
 *
 * ═══ ARRET-COMMANDES-1 — A SECOND STOP, THE FOUNDER'S OWN BUTTON ═══
 * The value above needs a computer and a command line; the button is pressed
 * from his console and kept in storage (`ARRET_NAME`). It IS fetched, so the
 * caveat binds it: the router reads « could not be read » as STOPPED
 * (`commandesArretees`). The two stand apart — either one stops new prices,
 * and lifting one never lifts the other.
 */
interface CheckoutKillEnv {
  readonly CHECKOUT_KILL?: string;
  /**
   * RESERVATION-REGLE-2 — SANDBOX ONLY. The certified fault on the release
   * wire, as JSON (`{ "refuseFirstNReleases": N }`): the first N release
   * commands this quote receives are answered 503 `sandbox_fault`, so a test
   * against the REAL Worker can prove the order object's reconciliation net
   * on a release that did not deliver. Deterministic (a durable count per
   * quote), UNSET on the deploy, and it touches nothing but that answer.
   */
  readonly CHECKOUT_SANDBOX_BEHAVIOR?: string;
}
const SANDBOX_RELEASE_FAULTS_KEY = 'sandbox-release-faults';
function refuseFirstNReleases(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 0;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return 0;
    const n = (parsed as { refuseFirstNReleases?: unknown }).refuseFirstNReleases;
    return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}
const parLigneDeCommande = (env: CheckoutKillEnv): boolean => (env.CHECKOUT_KILL ?? '') !== '';
function flagsFrom(env: CheckoutKillEnv, parBouton: boolean) {
  return {
    version: 'e1-sandbox',
    flags: {},
    kills: parLigneDeCommande(env) || parBouton ? (['checkout'] as const) : ([] as const),
    killedCategories: [],
  } as const;
}

interface IssueArgs {
  quoteId?: string;
  request?: QuoteRequest;
  /** The gift list's token when this price was asked by naming it. */
  liste?: string | null;
  /** `null` on the wire is the JSON spelling of « nothing resolved ». */
  entry?: ListingEntry | null;
  /** `null` when Séra's stand-in could not price the pair at all. */
  delivery?: ReturnType<typeof quoteDeliveryFee> | null;
  /**
   * SELLER-TIER-WIRE-1 — the supply projection behind this listing, read
   * SERVER-SIDE by the router. `null` is the JSON spelling of « supply could not
   * be described », and it is NOT an error: §6.1 simply cannot prove its
   * conditions, so Option B refuses and FULL_PREPAY is untouched.
   *
   * IT IS AN INTERNAL-WIRE FIELD, not a buyer-wire one. It reaches this object
   * from the router's own read, never from `args.request` — the whole point of
   * the slice is that the buyer stopped being asked these two facts.
   */
  supply?: ProductDescription | null;
  /** The INTENT this quote answers — stored beside the bytes, same act. */
  fingerprint?: string;
  /**
   * COLIS-FOURNISSEUR-1 — the package the router found this article in, and
   * its share of the package's one fee. Internal wire only, like `supply`.
   */
  colis?: { pids: string[]; packageFee: number; share: number } | null;
  /**
   * ARRET-COMMANDES-1 — the founder's button, as the router just read it.
   * Internal wire only, like `supply`. Absent only from a router older than
   * the button, alive a few seconds into a deploy: it issues as it always did.
   */
  arret?: boolean;
}

export class CheckoutDO {
  // The runtime always passes (state, env); env carries the kill switch. The
  // default keeps any env-less construction honest: no value ⇒ nothing killed.
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: CheckoutKillEnv = {},
  ) {}

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    const { pathname } = new URL(request.url);

    // ── quote-instance ops (idFromName(quoteId)) ─────────────────────────────

    /**
     * ISSUE. The immutable put, durable. The occupancy check reads DO STORAGE —
     * the durable extension of the vault's Map lookup — and the vault's own
     * `put` then decides whether the bytes may be stored at all. Nothing is
     * written on any refusal, so a refused issue leaves the id free for the
     * retry the buyer can make with the same request key.
     */
    if (request.method === 'POST' && pathname === '/entry/issue') {
      let args: IssueArgs;
      try {
        args = (await request.json()) as IssueArgs;
      } catch {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      if (typeof args.quoteId !== 'string' || args.quoteId === '' || args.request === undefined) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const quoteId = args.quoteId;
      const outcome = decideIssueQuote(
        {
          flags: flagsFrom(this.env, args.arret === true),
          now: () => new Date(),
          // The id is the DO's own address, minted by the router before it could
          // address this object. One variable, so the quote's id and the object
          // holding it cannot diverge.
          newId: () => quoteId,
        },
        {
          request: args.request,
          entry: args.entry ?? undefined,
          delivery: args.delivery ?? undefined,
          supply: args.supply ?? undefined,
          ...(args.colis != null ? { packageFeeShare: args.colis.share } : {}),
        },
      );
      if (!outcome.ok) {
        // Passed through by NAME only. The §6.1 ops detail (`refusal`,
        // `policyVersion`) and the reconciliation `failures` stop here — the
        // buyer is owed one honest line, never the risk model's internals.
        return Response.json({ ok: false, reason: outcome.reason }, { status: 422 });
      }
      const existing = await this.state.storage.get<string>(QUOTE_BYTES_KEY);
      const stored = decideStoreQuote(existing, outcome.quote, outcome.canonicalBytes);
      if (!stored.ok) {
        return Response.json({ ok: false, reason: stored.reason }, { status: 409 });
      }
      // THE QUOTE CARRIES ITS OWN INTENT, WRITTEN IN THE SAME ACT AS ITS BYTES.
      // (Verifier BLOCKER, round 3.) The intent used to live on the key POINTER
      // — a different Durable Object — so the router had to read one object and
      // then write the other, and two concurrent requests could interleave
      // between those steps: one buyer was served another shop's price, at 200,
      // durably, surviving a restart. A check in object A can never guard a
      // write in object B. Here the fingerprint lands beside the bytes inside
      // the one object that owns them, so « which intent does this quote
      // answer » is settled by a single-object read that cannot interleave.
      //
      // ORDER-PAID-WIRE-1b — the FULFILLMENT FACTS land in the same batch, for
      // the same reason: `pid` and `zoneTo` come off the request THIS object
      // just issued for, `offerVersion` off the listing it priced against, and
      // the order that later reads the bytes must find these or nothing.
      const batch: Record<string, unknown> = { [QUOTE_BYTES_KEY]: outcome.canonicalBytes };
      if (typeof args.fingerprint === 'string' && args.fingerprint !== '') {
        batch[QUOTE_INTENT_KEY] = args.fingerprint;
      }
      if (args.entry != null) {
        batch[QUOTE_FULFILLMENT_KEY] = {
          productVersionId: args.request.pid,
          zoneTo: args.request.zoneTo,
          // VITRINE-VRAIE-1 — the boutique this quote was asked on, so the
          // order can refuse a liste that belongs to another one.
          slug: args.request.slug,
          offerVersion: args.entry.listing.offerVersion,
        };
      }
      if (args.colis != null) {
        batch[QUOTE_COLIS_KEY] = { pids: args.colis.pids, packageFee: args.colis.packageFee };
      }
      if (typeof args.liste === 'string' && args.liste !== '') {
        batch[QUOTE_LISTE_KEY] = args.liste;
      }
      await this.state.storage.put(batch);
      return Response.json({ ok: true, quote: outcome.quote });
    }

    /** READ. Absent → not_found; past its expiry → `expired`, never revived.
     *  Carries the stored INTENT so the caller can compare in this ONE read,
     *  and (ORDER-PAID-WIRE-1b) the FULFILLMENT FACTS so the order can carry
     *  them from birth. Internal wire only — never the buyer's. */
    if (request.method === 'GET' && pathname === '/entry') {
      const bytes = await this.state.storage.get<string>(QUOTE_BYTES_KEY);
      const read = readStoredQuote(bytes, new Date());
      const intent = (await this.state.storage.get<string>(QUOTE_INTENT_KEY)) ?? '';
      if (!read.ok) {
        return Response.json(
          { ok: false, reason: read.reason, intent },
          { status: read.reason === 'not_found' ? 404 : 422 },
        );
      }
      const fulfillment = await this.state.storage.get<Record<string, string>>(QUOTE_FULFILLMENT_KEY);
      const colis = await this.state.storage.get<{ pids: string[]; packageFee: number }>(QUOTE_COLIS_KEY);
      const liste = await this.state.storage.get<string>(QUOTE_LISTE_KEY);
      // The stored BYTES ride along so the caller can prove byte-stability
      // without re-serializing (internal wire only — never the buyer's).
      return Response.json({
        ok: true,
        quote: read.quote,
        canonicalBytes: bytes,
        intent,
        ...(fulfillment !== undefined ? { fulfillment } : {}),
        ...(colis !== undefined ? { colis } : {}),
        ...(liste !== undefined ? { liste } : {}),
      });
    }

    /**
     * RESERVATION-REGLE-2 — THE LIVE HOLD, for the order object's
     * reconciliation net when a release could not deliver. INTERNAL WIRE
     * ONLY: a reservation state carries ids and an expiry, never an amount.
     */
    if (request.method === 'GET' && pathname === '/entry/reservation') {
      const current = (await this.state.storage.get<ReservationState>(RESERVATION_KEY)) ?? { status: 'none' as const };
      return Response.json({ ok: true, state: current });
    }

    /**
     * RESERVE. Atomic by construction: this object IS the quote, so two
     * concurrent reserves arrive one after the other and exactly one creates
     * the reservation. A reservation against a quote that does not exist, or
     * whose price has expired, is refused — a hold on a dead price is a lie.
     */
    if (request.method === 'POST' && pathname === '/entry/reserve') {
      let args: { commandId?: string; holderRef?: string; newReservationId?: string };
      try {
        args = (await request.json()) as { commandId?: string; holderRef?: string; newReservationId?: string };
      } catch {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      if (
        typeof args.commandId !== 'string' ||
        args.commandId === '' ||
        typeof args.holderRef !== 'string' ||
        args.holderRef === '' ||
        typeof args.newReservationId !== 'string' ||
        args.newReservationId === ''
      ) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const bytes = await this.state.storage.get<string>(QUOTE_BYTES_KEY);
      const read = readStoredQuote(bytes, new Date());
      if (!read.ok) {
        return Response.json({ ok: false, reason: read.reason }, { status: read.reason === 'not_found' ? 404 : 422 });
      }
      const current = (await this.state.storage.get<ReservationState>(RESERVATION_KEY)) ?? { status: 'none' as const };
      const cmd: ReserveCommand = {
        kind: 'reserve',
        command_id: args.commandId,
        quoteId: read.quote.id,
        holderRef: args.holderRef,
        nowIso: new Date().toISOString(), // server clock; the core never reads one
        newReservationId: args.newReservationId,
      };
      const decision = decideReserveForQuote(current, cmd);
      if (decision.ok && !decision.idempotentReplay) {
        await this.state.storage.put(RESERVATION_KEY, decision.state);
      }
      return Response.json(decision, { status: decision.ok ? 200 : 409 });
    }

    /**
     * RESERVATION-REGLE-1 (AUDIT-SHOP-2 F-08) — RELEASE. « The release is the
     * rule » (WO-2.3, Contract E2 scenario #1): a HELD reservation whose
     * payment failed is freed NOW, with its reason, instead of dying by the
     * 2-minute TTL. The vault's own `release` command decides — idempotent on
     * `commandId`, only a held reservation releases, a confirmed one refuses
     * `already_confirmed` (un-confirming is E3's), an absent one answers
     * `no_reservation`. INTERNAL WIRE ONLY: no public route reaches this; the
     * order object's release outbox is its one caller. The decision's `state`
     * rides the answer so the caller can run the reconciliation net on the
     * SAME read (`reservationReconciliationAlert`) — a reservation that is
     * somehow still held after this answer is the Contract-§6 alert class.
     */
    if (request.method === 'POST' && pathname === '/entry/release') {
      let args: { commandId?: string; reason?: string; reservationId?: string };
      try {
        args = (await request.json()) as { commandId?: string; reason?: string; reservationId?: string };
      } catch {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      if (
        typeof args.commandId !== 'string' ||
        args.commandId === '' ||
        (args.reason !== 'payment_failed' && args.reason !== 'cancelled') ||
        (args.reservationId !== undefined && (typeof args.reservationId !== 'string' || args.reservationId === ''))
      ) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      // RESERVATION-REGLE-2 — the certified fault (sandbox only, see the env):
      // a 503 is NOT an answer, so the caller's row stays pending and retries.
      const faults = refuseFirstNReleases(this.env.CHECKOUT_SANDBOX_BEHAVIOR);
      if (faults > 0) {
        const refused = (await this.state.storage.get<number>(SANDBOX_RELEASE_FAULTS_KEY)) ?? 0;
        if (refused < faults) {
          await this.state.storage.put(SANDBOX_RELEASE_FAULTS_KEY, refused + 1);
          return Response.json({ ok: false, reason: 'sandbox_fault' }, { status: 503 });
        }
      }
      const current = (await this.state.storage.get<ReservationState>(RESERVATION_KEY)) ?? { status: 'none' as const };
      // RESERVATION-REGLE-2 — a release names the hold it is for. A DIFFERENT
      // hold under this quote is the buyer's fresh one (a row that could not
      // deliver, then her retry): not this order's to free. Answered by name,
      // 200, so the row records it as delivered — nothing to release.
      if (args.reservationId !== undefined && current.status === 'reserved' && current.reservationId !== args.reservationId) {
        return Response.json({ ok: false, reason: 'reservation_mismatch' }, { status: 200 });
      }
      const quoteId = current.status === 'none' ? '' : current.quoteId;
      const cmd: ReleaseCommand = {
        kind: 'release',
        command_id: args.commandId,
        quoteId,
        nowIso: new Date().toISOString(),
        reason: args.reason,
      };
      const decision = decideReservation(current, cmd);
      if (decision.ok && !decision.idempotentReplay) {
        await this.state.storage.put(RESERVATION_KEY, decision.state);
      }
      // 200 whatever the vault decided: a refusal by name is an ANSWER the
      // outbox must record as delivered (nothing to release is not a retry).
      return Response.json(decision, { status: 200 });
    }

    // ── request-key-pointer ops (idFromName('key:'+requestKey)) — Shape C ────

    /**
     * CLAIM-OR-TELL. Write-once, and the write and the read are one act inside
     * one object — that indivisibility is the whole reason this is a DO and not
     * a lookup table. The claimer learns which id won; a later caller with the
     * same key is told that same id forever, across restarts.
     */
    if (request.method === 'POST' && pathname === '/key/claim') {
      let body: { candidateQuoteId?: string };
      try {
        body = (await request.json()) as { candidateQuoteId?: string };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (typeof body.candidateQuoteId !== 'string' || body.candidateQuoteId === '') {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const existing = await this.state.storage.get<{ quoteId: string }>(KEY_POINTER_KEY);
      if (existing !== undefined) {
        // The pointer's ONLY job is « which id does this key name » — minted
        // once, then constant forever. It deliberately holds NO opinion about
        // intent: that lives beside the quote's bytes, in the object that owns
        // them, so the comparison is a single-object read. A pointer left by a
        // REFUSED attempt therefore locks nothing — the buyer corrects her zone
        // and retries under the same id, and that retry simply issues.
        return Response.json({ quoteId: existing.quoteId, claimed: false });
      }
      await this.state.storage.put(KEY_POINTER_KEY, { quoteId: body.candidateQuoteId });
      return Response.json({ quoteId: body.candidateQuoteId, claimed: true });
    }

    // ── the stop button (idFromName(ARRET_NAME)) ─────────────────────────────

    /**
     * ARRET-COMMANDES-1 — READ (GET) and PRESS (POST `{ stopped }`, already
     * checked at the founder's door). Both answer what buyers meet now and
     * which of the two stops is on. « Never pressed » is « not stopped ».
     */
    if (pathname === '/entry/arret') {
      let arret = await this.state.storage.get<Arret>(ARRET_KEY);
      if (request.method === 'POST') {
        const { stopped } = (await request.json()) as { stopped: boolean };
        if (stopped !== (arret?.stopped ?? false)) {
          arret = { stopped, since: new Date().toISOString() };
          await this.state.storage.put(ARRET_KEY, arret);
        }
      }
      const byButton = arret?.stopped ?? false;
      const byCommandLine = parLigneDeCommande(this.env);
      return Response.json({ ok: true, stopped: byButton || byCommandLine, byButton, byCommandLine, since: arret?.since ?? null });
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  }
}

/**
 * Serve a stored quote ONLY to the intent it was issued for. The intent is read
 * from the same object that holds the bytes, so this is one atomic read — no
 * check-then-act across two Durable Objects (the shape that produced the
 * round-3 blocker).
 */
async function projectIfIntentMatches(env: Env, quoteId: string, fingerprint: string): Promise<Response> {
  const res = await quoteStub(env, quoteId).fetch(new Request('https://do/entry'));
  const body = (await res.json().catch(() => null)) as { ok?: boolean; intent?: string } | null;
  if (body?.ok !== true) return refuse('not_found');
  if ((body.intent ?? '') !== fingerprint) {
    return Response.json({ error: 'request_key_reused' }, { status: 409 });
  }
  return readAndProject(env, quoteId);
}

/* ───────────────────────────────── the router ────────────────────────────── */

interface Env {
  CHECKOUT: DurableObjectNamespace;
  /** The storefront DO router, reached through the composition root's shim. */
  STOREFRONT_DO: { fetch(request: Request): Promise<Response> };
  /** The listing DO router, same shim. Internal: `/listings*` stays key-gated. */
  LISTING_DO: { fetch(request: Request): Promise<Response> };
  /**
   * SELLER-TIER-WIRE-1 — the supply read, narrowed to the ONE method this router
   * needs. The composition root hands in `resolveSupplySource(env)`, which is
   * `AbsentSupplySource` when no `OFFER` binding exists — so the mock stays
   * unreachable from here by construction, exactly as it is from `src/index.ts`.
   *
   * OPTIONAL, and absence is fail-closed, not a fault: no supply source ⇒ no
   * description ⇒ §6.1 cannot prove « seller tier ≥ verified » or « category
   * inspectable » ⇒ Option B refuses.
   *
   * PRODUIT-REFUSÉ-1 — narrowed to `presence`, not `describe`: the quote needs
   * to tell the producer's ANSWER (`refused` · `gone`) from its SILENCE
   * (`unknown`), and `describe` collapses both into `undefined`.
   */
  SUPPLY?: { presence(productVersionId: string): Promise<SupplyPresence> };
  /**
   * PAUSE-VENTE-1 (founder ruling 2026-09-17) — the access port over the
   * accounts book: TRUE only on a POSITIVE `paused` for the shop's owner. The
   * composition root hands it in when the book is bound; absent, or on any
   * hiccup, the quote issues as before (fail-open — the founder's cut is never
   * forged by an outage, and her own app refuses her by name regardless).
   */
  ACCES?: { enPause(resellerId: string): Promise<boolean> };
  /**
   * COLIS-FOURNISSEUR-1 — which of her panier's products leave from the same
   * supplier (Boutik+'s grouping door). Absent, or silent, ⇒ every article is
   * priced alone, as before.
   */
  COLIS?: ColisGroupingPort;
  /**
   * A GIFT PRICE — the list token the composition root resolved this price
   * for (it priced her zone without telling the friend). Its request keys
   * live in the list's OWN space: a list price and an ordinary price never
   * share a key, so neither can replay or refuse the other. Absent ⇒ an
   * ordinary price, as before.
   */
  LISTE?: string;
}

const quoteStub = (env: Env, quoteId: string): DurableObjectStub =>
  env.CHECKOUT.get(env.CHECKOUT.idFromName(quoteId));
const keyStub = (env: Env, requestKey: string): DurableObjectStub =>
  env.CHECKOUT.get(env.CHECKOUT.idFromName(env.LISTE !== undefined ? `liste-cle:${env.LISTE}:${requestKey}` : `key:${requestKey}`));

/**
 * The wire vocabulary a caller may send. Anything else is REFUSED, not ignored.
 *
 * ═══ OPTION-B-REACHABLE-1 — `payAtDoorContext` LEFT THIS LIST ENTIRELY ═══
 *
 * SELLER-TIER-WIRE-1 had already taken `sellerTier` and `category` off it, on
 * the law that « a caller who could answer a §6.1 condition could measure
 * themselves against it ». `eligibility` was the last one left, and it is gone
 * for the same reason — `checkout-core.ts` now supplies §6.4's record from the
 * server. With nothing left inside it, the container field goes too.
 *
 * REFUSED, NOT IGNORED, and that is deliberate: a client still sending it gets
 * `unknown_field · payAtDoorContext` rather than a quote issued on a body the
 * server silently disagreed with. The deployed buyer PWA never sent it, so
 * nothing in production breaks — but the next client to try learns immediately.
 */
const REQUEST_FIELDS = ['slug', 'pid', 'paymentMode', 'zoneTo', 'attributionResellerId', 'requestKey', 'panier'];

/**
 * The one payment mode whose quote consults §6.1 — and therefore the only mode
 * that may cause this Worker to read supply. Spelled here rather than inline so
 * the amplification guard below and the vault agree on one string; the vault
 * remains the authority on what the mode MEANS (an unknown mode still refuses
 * `payment_mode_unknown` there, never here).
 */
const DOOR_PAYMENT_MODE = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';
const RESERVE_FIELDS = ['commandId', 'holderRef'];

/**
 * Refusal → HTTP. Absent things are 404, refusals are 422, a killed checkout is
 * 503 (« come back », not « you did something wrong »). Nothing else exists:
 * there is no generic 500 path, because a money refusal that reads as a server
 * fault teaches a buyer to retry into the same wall.
 */
function statusFor(reason: string): number {
  if (reason === 'checkout_killed') return 503;
  if (reason === 'listing_unknown' || reason === 'not_found') return 404;
  return 422;
}

const refuse = (reason: string): Response => Response.json({ error: reason }, { status: statusFor(reason) });
const badRequest = (error: string, field?: string): Response =>
  Response.json(field === undefined ? { error } : { error, field }, { status: 400 });

/**
 * DECODE A PATH SEGMENT WITHOUT A 500 (verifier finding, SP3.2a).
 *
 * `decodeURIComponent` THROWS a `URIError` on a lone escape (`%FF`), and an
 * uncaught throw on a public money route answers 500 — the one shape the DoD
 * bans (« every failure is a named refusal »). A malformed id is simply not an
 * id: it decodes to `undefined` and refuses by name.
 */
function decodeId(raw: string): string | undefined {
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

function bounded(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

type Validated = { ok: true; request: QuoteRequest } | { ok: false; response: Response };

/**
 * SHAPE FIRST, AND THE ALLOWLIST IS THE SHAPE. An unknown key is a caller with a
 * wrong model of who owns what — most dangerously a caller sending an AMOUNT —
 * and telling them so is the only way they find out. Silently dropping it is how
 * `customerPriceFcfa` was once accepted-and-ignored on the publish path
 * (MONEY-SHAPE-1); the same mistake is not repeated on the buyer's side.
 *
 * `attributionResellerId` is deliberately allowed to be ABSENT here and refused
 * downstream as the NAMED `attribution_missing`: « no locked reseller » is a
 * commerce refusal the buyer's screen must speak to (SP-I09, CI gate « every
 * order has a locked reseller_id »), not a malformed-body error.
 */
function validateQuoteRequest(body: unknown): Validated {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, response: badRequest('malformed') };
  }
  const raw = body as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!REQUEST_FIELDS.includes(key)) return { ok: false, response: badRequest('unknown_field', key) };
  }
  for (const key of ['slug', 'pid', 'paymentMode', 'zoneTo']) {
    if (!bounded(raw[key], 128)) return { ok: false, response: badRequest('bad_field', key) };
  }
  // CTO REVIEW (SP3.2a) — `slug` and `pid` are the ONLY buyer-supplied values
  // that reach a URL PATH (the internal authority reads below). They are
  // charset-pinned to the id alphabet every real slug and productVersionId
  // already uses, so a dot-segment is UNREPRESENTABLE rather than merely
  // unreachable. `encodeURIComponent` already escapes a slash, and the internal
  // reads are GET-only, so traversal cannot reach a mutating route today — but
  // that safety rests on the CURRENT router shape, and a money path must not
  // rest on another file staying the way it is. `zoneTo` is deliberately NOT
  // pinned: it is a table key, never a path segment, and real zone names carry
  // spaces and accents (« Gounghin, Ouagadougou »).
  const ID_ALPHABET = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
  for (const key of ['slug', 'pid']) {
    if (!ID_ALPHABET.test(raw[key] as string)) return { ok: false, response: badRequest('bad_field', key) };
  }
  // The buyer's idempotency token. Bounded and charset-checked so it can be a DO
  // name safely; entropy is the caller's to supply (the PWA mints a uuid).
  if (typeof raw['requestKey'] !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(raw['requestKey'])) {
    return { ok: false, response: badRequest('bad_field', 'requestKey') };
  }
  const attribution = raw['attributionResellerId'];
  // An EMPTY string means the same thing as an omitted field — « no locked
  // reseller » — and must reach the NAMED `attribution_missing` downstream
  // rather than a shape error (verifier finding: the comment above promised
  // that, but `bounded()` rejected '' first, so only omission ever got there).
  // A non-string, or one over the bound, is still a malformed body.
  if (attribution !== undefined && attribution !== '' && !bounded(attribution, 128)) {
    return { ok: false, response: badRequest('bad_field', 'attributionResellerId') };
  }
  /* The `payAtDoorContext` block that stood here is gone (OPTION-B-REACHABLE-1).
     It parsed one field, `eligibility`, which the server now decides for itself;
     `payAtDoorContext` is absent from REQUEST_FIELDS, so a body still carrying it
     is refused `unknown_field` by the loop above — one rule, one place. */
  /**
   * COLIS-FOURNISSEUR-1 — the panier this article is priced in: product ids
   * only, 2 to 10, each once, this `pid` among them, each on the id alphabet
   * (they travel to Boutik+'s grouping door). Kept SORTED, so the package's
   * order — and which article carries a leftover franc — never depends on
   * the order her phone listed them in.
   */
  let panier: string[] | undefined;
  if (raw['panier'] !== undefined) {
    const p = raw['panier'];
    if (
      !Array.isArray(p) ||
      p.length < PACKAGE_ORDERS_MIN ||
      p.length > PACKAGE_ORDERS_MAX ||
      !p.every((id) => typeof id === 'string' && ID_ALPHABET.test(id)) ||
      new Set(p).size !== p.length ||
      !p.includes(raw['pid'])
    ) {
      return { ok: false, response: badRequest('bad_field', 'panier') };
    }
    panier = [...(p as string[])].sort();
  }
  return {
    ok: true,
    request: {
      slug: raw['slug'] as string,
      pid: raw['pid'] as string,
      paymentMode: raw['paymentMode'] as string,
      zoneTo: raw['zoneTo'] as string,
      attributionResellerId: typeof attribution === 'string' ? attribution : '',
      requestKey: raw['requestKey'],
      ...(panier !== undefined ? { panier } : {}),
    },
  };
}

/**
 * THE AUTHORITY READS. Her shop by slug (which also supplies `zoneFrom` — the
 * delivery origin is HER zone, never a value a buyer names), then the listing
 * that sells this pid IN THAT SHOP. Every failure yields `undefined`, which
 * `decideIssueQuote` turns into the NAMED `listing_unknown` — the same answer
 * for an unknown shop and an unknown product, so this surface is not an
 * existence oracle for either.
 */
async function readAuthority(
  env: Env,
  slug: string,
  pid: string,
): Promise<{ entry: ListingEntry | undefined; zoneFrom: string; resellerId?: string; curated?: readonly string[]; storefrontId?: string; horsLigne?: true }> {
  const sfRes = await env.STOREFRONT_DO.fetch(new Request(`https://do/s/${encodeURIComponent(slug)}`)).catch(() => undefined);
  if (sfRes === undefined || sfRes.status !== 200) return { entry: undefined, zoneFrom: '' };
  const sf = (await sfRes.json().catch(() => null)) as
    | { id?: string; zone?: string; curatedItems?: unknown; resellerId?: unknown; discoverable?: unknown }
    | null;
  if (sf === null || typeof sf.id !== 'string' || typeof sf.zone !== 'string') return { entry: undefined, zoneFrom: '' };
  // QUARTIER-SEUL-1 — this read is her record, as she typed it: the city comes
  // from the rule her page is shown with, or the price would refuse the very
  // address that page gave the buyer.
  const zoneFrom = zoneWithCity(sf.zone);
  // PAUSE-VENTE-1 — the shop's OWNER, for the access gate below: the record's
  // own `resellerId`, never the caller's `attributionResellerId` (a body field).
  const resellerId = typeof sf.resellerId === 'string' ? sf.resellerId : undefined;
  // EN-LIGNE-1 — the shop's own en-ligne fact, for the gate below. Only an
  // explicit `false` closes: a record written before the field existed stays open.
  const horsLigne = sf.discoverable === false ? ({ horsLigne: true } as const) : {};
  /**
   * VITRINE-RETRAIT (founder ruling 2026-08-11) — A PRODUCT SHE HAS TAKEN OUT
   * OF HER SHOP CANNOT BE QUOTED.
   *
   * The listing survives a removal (it is her signed price, and nothing here
   * unsigns it), and the pid-pointer with it — so before this guard a buyer
   * holding a link shared BEFORE the removal could still be quoted, and then
   * order, a product that is no longer in her boutique. `curatedItems` is the
   * canon MEMBERSHIP statement and it is authoritative for the buyer, so the
   * quote must obey it too, not only the page.
   *
   * IT COSTS NO EXTRA REQUEST: the buyer-safe view this function already reads
   * carries `curatedItems` in its allowlist.
   *
   * AND IT REFUSES THROUGH THE EXISTING DOOR — `entry: undefined`, which
   * `decideIssueQuote` turns into the NAMED `listing_unknown`, the same answer
   * an unknown shop and an unknown product already get. A distinct reason here
   * would make this surface an existence oracle for « was this ever sold »,
   * which the header above exists to prevent.
   *
   * A view that carries no `curatedItems` (an older Worker) is NOT treated as
   * « empty »: absence is unknown, and refusing every quote on an unreadable
   * field would take the whole shop down for a nicety.
   */
  if (Array.isArray(sf.curatedItems) && !sf.curatedItems.includes(pid)) {
    return { entry: undefined, zoneFrom };
  }
  // COLIS-FOURNISSEUR-1 (verifier m2) — what this boutique sells, so a
  // panier's grouping is only ever asked about her own boutique's products.
  const curated = Array.isArray(sf.curatedItems) ? sf.curatedItems.filter((x): x is string => typeof x === 'string') : undefined;
  const lstRes = await env.LISTING_DO.fetch(
    new Request(`https://do/listings/by-pid/${encodeURIComponent(sf.id)}/${encodeURIComponent(pid)}/economics`),
  ).catch(() => undefined);
  if (lstRes === undefined || lstRes.status !== 200) return { entry: undefined, zoneFrom };
  const entry = (await lstRes.json().catch(() => null)) as ListingEntry | null;
  return {
    entry: entry ?? undefined,
    zoneFrom,
    ...(resellerId !== undefined ? { resellerId } : {}),
    ...(curated !== undefined ? { curated } : {}),
    storefrontId: sf.id,
    ...horsLigne,
  };
}

/**
 * ARRET-COMMANDES-1 — is the founder's stop button on? Anything but his
 * record's own readable « no » is a yes: a stop that could not be read must
 * never read as lifted (the G4 caveat on `flagsFrom`).
 */
async function commandesArretees(env: Env): Promise<boolean> {
  const res = await env.CHECKOUT.get(env.CHECKOUT.idFromName(ARRET_NAME)).fetch(new Request('https://do/entry/arret')).catch(() => undefined);
  const lu = (await res?.json().catch(() => null)) as { byButton?: unknown } | null | undefined;
  return lu?.byButton !== false;
}

/** Read a stored quote through its DO and project it for the buyer. */
async function readAndProject(env: Env, quoteId: string): Promise<Response> {
  const res = await quoteStub(env, quoteId).fetch(new Request('https://do/entry'));
  const body = (await res.json().catch(() => null)) as { ok?: boolean; quote?: unknown; reason?: string; colis?: { pids?: unknown } } | null;
  if (body === null) return refuse('not_found');
  if (body.ok !== true || body.quote === undefined) return refuse(body.reason ?? 'not_found');
  // THE BOUNDARY. Only this projection ever reaches a buyer — and, when the
  // article was priced in a package (COLIS-FOURNISSEUR-1), the products of HER
  // OWN panier it travels with: ids she sent, never who prepares them. Her
  // phone keeps this price while that package stays whole.
  const pids = body.colis?.pids;
  return Response.json(
    {
      ...toBuyerQuoteView(body.quote as Parameters<typeof toBuyerQuoteView>[0]),
      ...(Array.isArray(pids) && pids.every((x) => typeof x === 'string') ? { colis: [...(pids as string[])] } : {}),
    },
    { status: 200 },
  );
}

/**
 * Router — the buyer-facing checkout surface:
 *   POST /checkout/quote                  issue (idempotent on requestKey)
 *   POST /checkout/quote/:id/reserve      the short atomic hold
 * No GET of a stored quote by its id: nothing called it, and a replay of the
 * issuing request with its own key reads the stored record.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (request.method === 'POST' && pathname === '/checkout/quote') {
      const parsed = validateQuoteRequest(await request.json().catch(() => null));
      if (!parsed.ok) return parsed.response;
      const req = parsed.request;

      // 1. CLAIM THE KEY FIRST — atomically, inside one object. The quote id
      //    becomes a function of the request key, so a concurrent twin cannot
      //    mint a second one, and a retry after a refusal reuses the SAME id
      //    (the immutable store then guarantees at most one quote under it).
      const candidateQuoteId = `quote-${crypto.randomUUID()}`;
      // WHAT THE KEY IS BOUND TO: the request's identity, not its bytes. The
      // five values that decide an amount — shop, product, mode, destination,
      // payee. A retry of the SAME intent matches and is idempotent; a
      // different intent under a reused key is refused by name.
      // COLIS-FOURNISSEUR-1 — a panier's quote names its panier too: the same
      // key asked for another panier is another intent (its share differs).
      const fingerprint = [
        req.slug, req.pid, req.paymentMode, req.zoneTo, req.attributionResellerId,
        ...(req.panier !== undefined ? [req.panier.join(',')] : []),
      ].join('\u0000');
      const claimRes = await keyStub(env, req.requestKey).fetch(
        new Request('https://do/key/claim', { method: 'POST', body: JSON.stringify({ candidateQuoteId }) }),
      );
      const claim = (await claimRes.json().catch(() => null)) as { quoteId?: string } | null;
      if (claim === null || typeof claim.quoteId !== 'string') return refuse('not_found');
      const quoteId = claim.quoteId;

      // 2. ALREADY ISSUED UNDER THIS KEY? Then that quote is the answer —
      //    byte-identical, and never a second one. An expired one is refused,
      //    not silently replaced: a new price needs a new key.
      const existingRes = await quoteStub(env, quoteId).fetch(new Request('https://do/entry'));
      const existing = (await existingRes.json().catch(() => null)) as
        | { ok?: boolean; reason?: string; intent?: string }
        | null;
      if (existing?.ok === true) {
        // A QUOTE EXISTS UNDER THIS KEY, and the quote itself says which intent
        // it answers. A key replayed with a different shop, product, mode,
        // destination or payee is REFUSED BY NAME rather than served the first
        // quote's amount — the buyer view carries no product reference, so a
        // silent mismatch is undetectable by the client.
        if ((existing.intent ?? '') !== fingerprint) {
          return Response.json({ error: 'request_key_reused' }, { status: 409 });
        }
        return readAndProject(env, quoteId);
      }
      // NOTHING WAS ISSUED under this key (a previous attempt refused). The key
      // is NOT spent and nothing needs re-pointing: the intent is written with
      // the quote, so a buyer who corrects her delivery zone and retries simply
      // issues now, under the same id, with her corrected intent.
      if (existing !== null && existing.ok === false && existing.reason !== 'not_found') {
        return refuse(existing.reason ?? 'not_found');
      }

      // 3. THE AUTHORITY READS, then the delivery price — both server-side. The
      //    stop button is read while her shop is, so no buyer waits for it; the
      //    vault refuses on it (step 4), after an ask for nothing on sale has
      //    had its own answer.
      const [{ entry, zoneFrom, resellerId, curated, storefrontId, horsLigne }, arret] = await Promise.all([
        readAuthority(env, req.slug, req.pid),
        commandesArretees(env),
      ]);
      /**
       * ═══ EN-LIGNE-1 (founder ruling 2026-10-02, canon 3.27.0 §4.1) — A
       * BOUTIQUE THAT IS NOT EN LIGNE SELLS NOTHING: no quote is minted. ═══
       *
       * The same place and the same discipline as the pause below: asked only
       * once the listing RESOLVED (never a second existence oracle), refused
       * BEFORE the issue, so her key is not spent and the same ask issues once
       * she puts the shop back online. A quote issued before she was closed
       * keeps its fifteen minutes (the order door does not re-ask) — journalled.
       */
      if (entry !== undefined && horsLigne === true) {
        return refuse('boutique_hors_ligne');
      }
      /**
       * ═══ PAUSE-VENTE-1 (founder ruling 2026-09-17) — A PAUSED RESELLER
       * SELLS NOTHING: no quote is minted for her shop. ═══
       *
       * Asked only once the listing RESOLVED (an unknown shop or product is
       * already `listing_unknown`, and this must not become a second oracle
       * for either), and only when the book is bound and the record names its
       * owner (an older view without `resellerId` gates nothing — a young
       * field must never close a shop). Refused BEFORE the issue, so no quote
       * object exists under her key: the key is not spent, and the same ask
       * issues normally once the founder reactivates her.
       */
      if (entry !== undefined && env.ACCES !== undefined && resellerId !== undefined && (await env.ACCES.enPause(resellerId))) {
        return refuse('reseller_paused');
      }
      const delivery = quoteDeliveryFee(zoneFrom, req.zoneTo);

      // ═══ SELLER-TIER-WIRE-1 — THE §6.1 FACTS, READ BY THE SERVER ═══
      //
      // THREE CONDITIONS, AND EACH ONE EARNS ITS PLACE. An earlier cut of this
      // gated on `payAtDoorContext !== undefined` alone, and a verifier showed
      // what that costs: `payAtDoorContext` was a field ANY caller could add to
      // ANY request, so an anonymous `POST /checkout/quote` carrying
      // `{paymentMode:'FULL_PREPAY', payAtDoorContext:{}}` and an INVENTED `pid`
      // forced this Worker to fetch boutik — with `SUPPLY_READ_SECRET` on the
      // request — for a product nobody sells, before refusing `listing_unknown`.
      // An unauthenticated route that makes another service work is an
      // amplifier, and this one reached across a trust boundary.
      //
      //  · `paymentMode` IS the door mode — the vault consults these facts for
      //    no other mode, so no other mode may pay for the fetch. This is also
      //    what makes the sentence « only for an Option-B request » TRUE rather
      //    than merely intended.
      //  · `entry !== undefined` — the listing RESOLVED. An unknown listing
      //    already refuses `listing_unknown` before supply is consulted, so this
      //    read can no longer be aimed at an arbitrary productVersionId; the pid
      //    must be one a real published listing in a real shop actually sells.
      //  · `env.SUPPLY` is configured.
      //
      // The safety property is unchanged and still the reason for the whole
      // shape: a supply hiccup — unreachable producer, stale projection,
      // unconfigured binding — must never be able to refuse an ORDINARY
      // FULL_PREPAY checkout, which does not consult this value at all. The cost
      // argument stands too: a cross-Worker fetch charged to every buyer to
      // serve the minority who choose the door is a latency tax on the majority,
      // on the low-end networks Law #7 designs for.
      //
      // ⚠ THE `.catch()` BELOW IS DEAD DEFENCE, AND SAYING SO IS THE POINT.
      // A verifier mutated it to fail OPEN — fabricating a `verified` supplier
      // out of a failed read — and the ENTIRE suite stayed green, including the
      // three broken-producer e2e cases. Not a gap in those tests: BOTH shipped
      // ports resolve for every hostile input (`BoundSupplySource` catches its
      // own fetch and both `json()` calls; `AbsentSupplySource` cannot fail), so
      // nothing can reach this catch and no behavioural test can tell its bodies
      // apart. It stays because an uncaught rejection on this route answers 500
      // and the DoD bans that — insurance against a FUTURE port, not the
      // mechanism protecting today's. The premise that makes it dead is asserted
      // directly in `test/supply-source.test.ts` (« THE SUPPLY PORT NEVER
      // REJECTS »), so the day a port starts rejecting, that test says so.
      // **This branch is deliberately NOT claimed as mutation-covered.**
      //
      // The real fail-closed mechanism is the line below and the two after it:
      // `undefined` is not repaired and not substituted — it travels as `null`
      // and `checkout-core.ts` omits the whole block, which the vault refuses
      // `context_missing`. THAT path is covered, three ways, over HTTP.
      let supply: ProductDescription | undefined;
      // STOCK-VENDU-1b — resolved for BOTH modes now (it was door-only when
      // §6.1 was its sole reader): the out-of-stock gate refuses a quote on a
      // counter supply POSITIVELY says is empty, prepay included — a stale
      // page must not start a payment for an épuisé product. The fail-open
      // discipline is unchanged: a hiccup resolves `undefined`, which refuses
      // NOTHING here (§6.1 keeps refusing door mode on it, as before).
      //
      // ═══ PRODUIT-REFUSÉ-1 (founder order 2026-09-17: « fix the 5 that is
      // still open ») — THE PRODUCER'S ANSWER BLOCKS; ITS SILENCE DOES NOT. ═══
      //
      // Before this, `describe` folded the producer's « no » (409 with its
      // ladder's reason: stock frozen, offer expired, product retired) into the
      // same `undefined` as an outage, so a buyer holding a page opened before
      // the freeze could still start a payment for it — and the sale landed on
      // Boutik+'s board as an oversold line nobody could fulfil. Now the read
      // is `presence`, which keeps the two apart:
      //   · `refused` (the ladder said no) · `gone` (the producer positively
      //     denies the product) ⇒ REFUSED BY NAME, before the issue, so no
      //     quote object exists and the key is NOT spent — the same ask issues
      //     normally the moment the product is back (the PAUSE-VENTE-1 shape).
      //   · `unknown` (unreachable · 5xx · stale · a reason-less 409) ⇒ exactly
      //     today's behaviour: `undefined`, the prepay quote issues, door mode
      //     refuses `context_missing`. An outage never forges a refusal.
      // The reserve-time re-check belongs to B5.1 (the supplier-side
      // reservation), where the hold itself will be placed with the producer.
      if (entry !== undefined && env.SUPPLY !== undefined) {
        const seen = await env.SUPPLY.presence(req.pid).catch((): SupplyPresence => ({ kind: 'unknown' }));
        if (seen.kind === 'refused' || seen.kind === 'gone') return refuse('product_unavailable');
        if (seen.kind === 'present') supply = seen.description;
      }

      /**
       * ═══ COLIS-FOURNISSEUR-1 — ONE DELIVERY PER SUPPLIER (founder rulings
       *     2026-09-23, decisions a–b) ═══
       * A panier's article asks Boutik+ which of the panier's products leave
       * from its supplier. When it leaves with others, the package's ONE fee
       * — Séra's figure for this very trip, `delivery.fee` — is split evenly
       * to the franc, the leftover on the package's first article, and this
       * quote carries its share as its D. Asked only once the article could
       * be priced at all (resolved listing, serviceable trip), so the ask can
       * never be aimed at a product nobody sells — and only when every product
       * of the panier is one THIS boutique sells (verifier m2: never a probe of
       * which products elsewhere share a supplier). No answer ⇒ it travels
       * alone at the full fee: an outage never blocks a sale.
       */
      let colis: { pids: string[]; packageFee: number; share: number } | undefined;
      const panierDeLaBoutique = req.panier !== undefined && (curated === undefined || req.panier.every((id) => curated.includes(id)));
      if (req.panier !== undefined && panierDeLaBoutique && entry !== undefined && delivery?.serviceable === true && env.COLIS !== undefined) {
        // COLIS-2 — named by her shop, whose memory answers when Boutik+ cannot.
        const groups = await env.COLIS.grouper(req.panier, storefrontId).catch(() => undefined);
        const mine = groups?.find((g) => g.includes(req.pid));
        if (mine !== undefined && mine.length >= PACKAGE_ORDERS_MIN) {
          const shares = splitPackageDeliveryFee(delivery.fee, mine.length);
          colis = { pids: [...mine], packageFee: delivery.fee, share: shares[mine.indexOf(req.pid)]! };
        }
      }

      // 4. ISSUE INSIDE THE OBJECT, so the immutable put is serialized with it.
      const issueRes = await quoteStub(env, quoteId).fetch(
        new Request('https://do/entry/issue', {
          method: 'POST',
          body: JSON.stringify({
            quoteId,
            request: req,
            entry: entry ?? null,
            delivery: delivery ?? null,
            supply: supply ?? null,
            fingerprint,
            colis: colis ?? null,
            liste: env.LISTE ?? null,
            arret,
          }),
        }),
      );
      const issued = (await issueRes.json().catch(() => null)) as
        | { ok?: boolean; reason?: string; quote?: { id?: string } }
        | null;
      if (issued === null) return refuse('not_found');
      if (issued.ok !== true) {
        // A concurrent twin won the race INSIDE the object: exactly one quote
        // exists. It is the answer ONLY if it answers this same intent — the
        // loser of a race between two DIFFERENT intents must be refused, never
        // handed the winner's price (verifier BLOCKER, round 3: this branch is
        // where the wrong shop's total reached a buyer at HTTP 200).
        if (issued.reason === 'quote_id_exists') return projectIfIntentMatches(env, quoteId, fingerprint);
        return refuse(issued.reason ?? 'not_found');
      }
      // The quote must be the one this object is named for. A divergence would
      // mean a stored quote unreachable by its own id; refuse rather than serve.
      if (issued.quote?.id !== quoteId) return refuse('stored_quote_unreadable');
      return readAndProject(env, quoteId);
    }

    let m = /^\/checkout\/quote\/([^/]+)\/reserve$/.exec(pathname);
    if (m && request.method === 'POST') {
      const quoteId = decodeId(m[1]!);
      if (quoteId === undefined) return badRequest('bad_field', 'quoteId');
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return badRequest('malformed');
      for (const key of Object.keys(body)) {
        if (!RESERVE_FIELDS.includes(key)) return badRequest('unknown_field', key);
      }
      if (!bounded(body['commandId'], 128)) return badRequest('bad_field', 'commandId');
      if (!bounded(body['holderRef'], 128)) return badRequest('bad_field', 'holderRef');
      const res = await quoteStub(env, quoteId).fetch(
        new Request('https://do/entry/reserve', {
          method: 'POST',
          body: JSON.stringify({
            commandId: body['commandId'],
            holderRef: body['holderRef'],
            // MINTED SERVER-SIDE, from the OS CSPRNG — never a caller's value.
            newReservationId: `res-${crypto.randomUUID()}`,
          }),
        }),
      );
      const decision = (await res.json().catch(() => null)) as
        | {
            ok?: boolean;
            reason?: string;
            reservationId?: string;
            state?: { status?: string; expiresAt?: string };
          }
        | null;
      if (decision === null) return refuse('not_found');
      if (decision.ok !== true) {
        if (res.status === 404 || res.status === 422) return refuse(decision.reason ?? 'not_found');
        // A reservation refusal is a STATE, spoken plainly: someone already holds
        // this quote. 409, with the name, and no money on the wire.
        return Response.json({ error: decision.reason ?? 'already_reserved' }, { status: 409 });
      }
      // PAYER-TIENT-1 (founder card 2026-12-02, « Hold it when payment starts »)
      // — a reserve asks the producer for nothing: her order asks for the unit
      // when her payment starts (OrderDO.create, PaymentGroupDO.pay).
      // The state only — an explicit literal, never the decision object spread.
      const status = decision.state?.status ?? 'reserved';
      return Response.json(
        {
          status,
          reservationId: decision.reservationId,
          ...(status === 'reserved' && decision.state?.expiresAt !== undefined
            ? { expiresAt: decision.state.expiresAt, holdMs: RESERVATION_TTL_MS }
            : {}),
        },
        { status: 200 },
      );
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  },
};
