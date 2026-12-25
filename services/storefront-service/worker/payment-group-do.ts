import { estRestauration, restauration } from './restauration.js';
import { timingSafeEqual } from './auth.js';
import { PlatformEventSchema, QuoteSchema } from '@platform/contracts';
import { decideBuyerRung } from '@shop-plus/commerce-core';
import { orderIdForQuote, type BuyerOrderView } from '../src/order-core.js';
import { readSandboxBehavior, sandboxPaymentProvider } from '../src/payment-port.js';
import { resolveProducerHold } from '../src/producer-hold.js';
import {
  colisIdFor,
  decideColis,
  decideGroupParts,
  groupIdFor,
  groupStateOf,
  isGroupId,
  jugerConfirmationPorte,
  jugerRemboursementPorte,
  retourBloque,
  toBuyerGroupView,
  GROUP_MAX,
  GROUP_MIN,
  type ColisEntry,
  type GroupEntry,
  type GroupPart,
  type RetourPorte,
} from '../src/payment-group-core.js';
import type { PorteDuGroupe } from '../src/histoire-core.js';
import { lireEligibilite } from './buyer-ladder-do.js';
import {
  DOOR_MODE,
  ID_ALPHABET,
  PORTE_ID,
  bounded,
  decodeId,
  doorAttemptsMax,
  mintCodeRemise,
  mintPaymentAttemptId,
  mintProviderLegKey,
  mintRefundKey,
  readBuyerContactWire,
  statusForRefusal,
  statusForWebhook,
  televerserNoteVocale,
  STUCK_SAGA_TTL_MS,
  idJournal,
  journalService,
  niveauPanne,
  nomErreur,
  type BuyerContact,
  type Panne,
} from './order-do.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * PaymentGroupDO — ONE PAYMENT FOR SEVERAL ARTICLES (PAYER-TOUT-1).
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Founder ruling 2026-09-22 (« 1 then 2 », option 1): the buyer pays her
 * boutique panier in ONE mobile-money confirmation, and each article stays its
 * OWN ORDER — its own quote, delivery fee, package, rider, custody, refund.
 *
 * One object per GROUP (`idFromName(groupId)`), and the group id is derived
 * from its set of quotes (`groupIdFor`), so the same panier asked twice
 * reaches the same object, the same key, and never a second collection.
 *
 * WHAT IT OWNS: the one collection — its provider key (minted once, durable
 * before any charge), its attempts, its failure notice. WHAT IT NEVER OWNS: a
 * money rule. Every amount is each order's own immutable Quote's, read by the
 * order itself; this object only adds them up (`decideGroupParts`), asks the
 * provider once for that sum, and hands the provider's answer back to every
 * order, which judges it in the vault against its own records.
 *
 * ═══ THE ORDER OF A PAYMENT, AND WHY IT IS THAT ORDER ═══
 *
 *  1. CHECK every order (its hold, its quote, its reseller) with nothing
 *     written — if one article is gone, she is told BEFORE a franc is asked.
 *  2. The attempt is durable as `creating` BEFORE any order is touched.
 *  3. CREATE every order to `payment_pending` (never charged by the order).
 *     One refusal ends the attempt for every order already moved.
 *  4. The attempt is durable as `charging` BEFORE the provider is called — so
 *     a death after this line can never lead to a second charge: a later ask
 *     answers the payment as it stands and waits for the webhook.
 *  5. CHARGE ONCE, for the sum, under the group's key.
 *  6. A charge that did not go through is a NOTICE to every order, durable
 *     first and carried by the alarm until each order has heard it.
 */

const GROUP_KEY = 'groupe';
/** Compared against when no holder is stored, so a missing hold costs the same compare as a wrong one. */
const TITULAIRE_LEURRE = 'titulaire-absent-decoy';
const KEY_KEY = 'provider-key';
const ATTEMPTS_KEY = 'attempts';
const RESULTS_KEY = 'command-results';
const NOTICE_KEY = 'failure-notice';
/** COLIS-FOURNISSEUR-1 — each package's one remise code, by packageId. */
const CODES_COLIS_KEY = 'codes-colis';
/** COLIS-FOURNISSEUR-1 — the packages' door collections, by collection id. */
const PORTES_KEY = 'portes';
const PORTE_RESULTS_KEY = 'porte-command-results';
/** REMBOURSEMENT-PORTE-FERMEE — the closed door payments confirmed after all, and their refunds, by collection id. */
const RETOURS_KEY = 'portes-fermees';

/**
 * COLIS-FOURNISSEUR-1 — ONE door payment for the articles she keeps from one
 * package (decision d). Its SET IS FIXED at its birth: a charge can end only
 * as accepted or unknown (a timeout may have moved money), so an article
 * charged once inside a collection never joins another — a retry of the same
 * set reuses the same key and amount, which the provider absorbs. A
 * collection whose charge was never asked frees its articles.
 */
interface PorteCollecte {
  readonly collectId: string;
  readonly packageId: string;
  /** Sorted — the set is what names the collection. */
  readonly orderIds: readonly string[];
  readonly parts: readonly { readonly orderId: string; readonly amount: number }[];
  readonly total: number;
  readonly correlationId: string;
  readonly providerKey: string;
  /** True from the moment the provider may have been called — never false again. */
  charged: boolean;
  /** An uncharged collection that could not be completed, or one the provider said took nothing: its articles are free. */
  abandonnee?: true;
  /**
   * REMBOURSEMENT-PORTE-FERMEE (verifier M1) — the provider's confirmation,
   * written here BEFORE any article hears it: from then on the collection is
   * the articles' payment and can never be closed.
   */
  confirmee?: { readonly commandId: string; readonly collectRef: string };
  /** The article she gave back when it was closed — the founder's one row for its refund. */
  renduPar?: string;
  attempts: { attemptId: string; requestedAt: string; outcome: string; collectRef?: string }[];
  /** PAIEMENT-GARDE-1 — the articles already told it was never confirmed past the stuck TTL (once each). */
  ditSansConfirmation?: readonly string[];
}

/**
 * PAIEMENT-GARDE-1 — since when a collection may have taken her money with no
 * confirmation: charged, its last ask accepted, left unanswered, or cut off
 * while the provider was asked, neither confirmed nor closed. Undefined when
 * nothing is open.
 */
function ouverteDepuis(c: PorteCollecte): string | undefined {
  if (!c.charged || c.abandonnee === true || c.confirmee !== undefined) return undefined;
  const last = c.attempts[c.attempts.length - 1];
  return last !== undefined && (last.outcome === 'accepted' || last.outcome === 'timeout' || last.outcome === 'pending')
    ? last.requestedAt
    : undefined;
}

interface PorteArgs {
  readonly packageId: string;
  readonly orderIds: readonly string[];
  readonly holderRef: string;
  readonly commandId: string;
}

interface StoredGroup {
  readonly groupId: string;
  readonly correlationId: string;
  /** The holder who first paid this panier — the only one it ever answers. */
  readonly holderRef: string;
  readonly paymentMode: string;
  /** Frozen at the group's birth; ordered by orderId. */
  readonly parts: readonly GroupPart[];
  readonly total: number;
  readonly dueTotal: number;
  readonly deliveryTotal: number;
  readonly createdAt: string;
  /**
   * COLIS-FOURNISSEUR-1 — the packages inside this payment, frozen at its
   * birth like its parts: each package's id and its orders, in its order.
   */
  readonly colis?: readonly ColisDuGroupe[];
}

/** COLIS-FOURNISSEUR-1 — one package of the payment, as its orders will carry it. */
interface ColisDuGroupe {
  readonly packageId: string;
  readonly orderIds: readonly string[];
}

type NoticeOutcome = 'timeout' | 'idempotency_key_amount_mismatch' | 'group_incomplete' | 'provider_amount_divergence' | 'out_of_stock';

interface GroupAttempt {
  readonly attemptId: string;
  readonly requestedAt: string;
  phase: 'creating' | 'charging' | 'accepted' | 'failed';
  /** True from the moment the provider may have been called — the sandbox's own count reads it. */
  charged: boolean;
  outcome?: NoticeOutcome;
  collectRef?: string;
  /**
   * PAIEMENT-GARDE-1 — the provider's confirmation reached this group while
   * this attempt's charge was still out. Written before any order is handed
   * it, so the charge's own late answer never ends an attempt the provider
   * confirmed: its redelivery finishes every order still waiting.
   */
  confirmationRecue?: boolean;
}

interface Notice {
  readonly attemptId: string;
  readonly outcome: NoticeOutcome;
  /**
   * Choice 15 — a 'timeout' of an attempt the provider ACCEPTED (it ended at
   * the usual time, never confirmed): each order ends it as « the confirmation
   * never arrived », not as an open charge. Absent for a charge cut off before
   * any answer, and on every notice an older release wrote; older releases
   * neither send nor read it.
   */
  readonly acceptee?: true;
  remaining: string[];
  attempts: number;
}

/** A quote as the router read it server-side: bytes absent only when it expired. */
interface QuoteRead {
  readonly quoteId: string;
  readonly quoteBytes?: string;
  readonly fulfillment?: unknown;
}

interface PayArgs {
  readonly groupId: string;
  readonly quotes: readonly QuoteRead[];
  /** COLIS-FOURNISSEUR-1 — decided by the router off the quotes' own records. */
  readonly colis?: readonly ColisDuGroupe[];
  readonly holderRef: string;
  readonly commandId: string;
  readonly contact: BuyerContact | null;
  readonly audioB64?: string;
  /** COMPTES-PORTE-1 — her phone, sent by the router on a door panier only: each order records it as its quote's one phone. */
  readonly telephonePorte?: string;
}

interface CheckAnswer {
  ok?: boolean;
  reason?: string;
  etat?: 'nouvelle' | 'echouee' | 'en_cours';
  /** The note this order already keeps (a retry of her panier). */
  noteRef?: string;
  orderId?: string;
  paymentMode?: string;
  attributionResellerId?: string;
  zoneTo?: string;
  amountPaidAtCheckout?: number;
  amountDueAtDelivery?: number;
  deliveryFee?: number;
  productSubtotal?: number;
}

export interface PaymentGroupDOEnv {
  readonly ORDER: DurableObjectNamespace;
  readonly PAYMENT_SANDBOX_BEHAVIOR?: string;
  /**
   * PAIEMENT-GARDE-1 — SANDBOX ONLY. The certified hand-off faults, as JSON
   * (`{ "noticePassesCutAfterFirstOrder": N, "confirmationPassesCutAfterFirstOrder": M, "endingPassesPausedAfterReads": P }`):
   * the first N failure-notice passes, and the first M confirmation passes,
   * reach only the first order; every other order's hand-off answers as one
   * whose object did not answer (503, no body). The first P usual-time
   * endings pause once, for `PAUSE_FIN_BAC_A_SABLE_MS`, between reading the
   * orders and ending the attempt — the window a confirmation can land in.
   * Deterministic (a durable count per group and per fault), UNSET on the
   * deploy (`reglages-bac-a-sable.test.ts`), and it touches nothing else.
   */
  readonly PAYMENT_GROUP_SANDBOX_BEHAVIOR?: string;
  /** F-30's test knob, lower-only (see `doorAttemptsMax`). */
  readonly DOOR_ATTEMPTS_MAX?: string;
  /** REMBOURSEMENT-PORTE-FERMEE — the stuck-refund TTL override, tests only; unset ⇒ the 15-minute default. */
  readonly STUCK_SAGA_TTL_MS?: string;
  readonly MEDIA?: { fetch(request: Request): Promise<Response> };
  /** SP6.3 — the §6.4 buyer ladder, read once the holder of every quote is proven (unbound ⇒ the door is refused). */
  readonly LADDER?: DurableObjectNamespace;
  /** PAYER-TIENT-1 — Boutik+'s offer door, asked to hold each article's unit before the charge (unbound ⇒ the hold is skipped). */
  readonly OFFER?: { fetch(request: Request): Promise<Response> };
  readonly FULFILLMENT_WRITE_SECRET?: string;
}

const SANDBOX_NOTICE_CUTS_KEY = 'sandbox-notice-cuts';
const SANDBOX_CONFIRMATION_CUTS_KEY = 'sandbox-confirmation-cuts';
const SANDBOX_ENDING_PAUSES_KEY = 'sandbox-ending-pauses';
/** The sandbox pause's one length: a test value, never configurable. */
const PAUSE_FIN_BAC_A_SABLE_MS = 3_000;
type PassesCoupees = 'noticePassesCutAfterFirstOrder' | 'confirmationPassesCutAfterFirstOrder' | 'endingPassesPausedAfterReads';
function passesCoupees(raw: string | undefined, champ: PassesCoupees): number {
  if (raw === undefined || raw === '') return 0;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return 0;
    const n = (parsed as Partial<Record<PassesCoupees, unknown>>)[champ];
    return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/**
 * PAIEMENT-GARDE-1 — an article has heard of a door payment left open once it
 * has the alert (recorded now, or already), once its door leg is paid (nothing
 * left to tell), or when it does not know the collection. Any other answer is
 * told again on the group's next pass.
 */
export function aEntenduSansConfirmation(status: number, body: Record<string, unknown> | null): boolean {
  if (status === 404) return true;
  if (status !== 200 || body === null) return false;
  const dit = body['status'];
  return dit === 'recorded' || dit === 'duplicate' || (dit === 'nothing_open' && body['doorLeg'] === 'paid');
}

const refusal = (reason: string, extra: Record<string, unknown> = {}): Response =>
  Response.json({ ok: false, reason, ...extra }, { status: statusForRefusal(reason) });

export class PaymentGroupDO {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: PaymentGroupDOEnv,
  ) {}

  private order(orderId: string): DurableObjectStub {
    return this.env.ORDER.get(this.env.ORDER.idFromName(orderId));
  }

  private async post(orderId: string, path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> | null }> {
    try {
      const res = await this.order(orderId).fetch(
        new Request(`https://do${path}`, { method: 'POST', body: JSON.stringify(body) }),
      );
      return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
    } catch {
      return { status: 503, json: null };
    }
  }

  /** An order's own view, as it stands. */
  private async lire(orderId: string): Promise<{ status: number; json: Record<string, unknown> | null }> {
    try {
      const res = await this.order(orderId).fetch(new Request('https://do/entry'));
      return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
    } catch {
      return { status: 503, json: null };
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    const { pathname } = new URL(request.url);
    if (request.method === 'POST' && pathname === '/entry/pay') {
      const args = (await request.json().catch(() => null)) as PayArgs | null;
      if (args === null || typeof args.groupId !== 'string' || !Array.isArray(args.quotes)) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      return this.pay(args);
    }
    if (request.method === 'GET' && pathname === '/entry') {
      const view = await this.view();
      if (view === undefined) return Response.json({ ok: false, reason: 'unknown_order' }, { status: 404 });
      return Response.json({ ok: true, view });
    }
    /**
     * PANIER-PRIVE-1 — THE PAYMENT'S VIEW, FOR HER ALONE: it answers only a
     * bearer that is one of its own orders' buyer tokens, on her order view's
     * terms. Every refusal — no token, a wrong one, an unknown payment — is
     * the same nameless `{ok:false}` 404. `GET /entry` stays the internal read.
     */
    if (request.method === 'POST' && pathname === '/entry/vue-acheteuse') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const jeton = typeof body?.['jeton'] === 'string' ? (body['jeton'] as string) : '';
      const sienne = jeton !== '' && (await this.estSienne(jeton));
      const view = sienne ? await this.view() : undefined;
      if (view === undefined) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, view });
    }
    if (request.method === 'GET' && pathname === '/entry/parts') {
      const group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
      if (group === undefined) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, orderIds: group.parts.map((p) => p.orderId) });
    }
    if (request.method === 'POST' && pathname === '/entry/webhook') {
      const body = (await request.json().catch(() => null)) as { event?: unknown } | null;
      if (body === null) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      return this.onProviderEvent(body.event);
    }
    if (request.method === 'POST' && pathname === '/entry/porte') {
      const args = (await request.json().catch(() => null)) as PorteArgs | null;
      if (args === null || typeof args.packageId !== 'string' || !Array.isArray(args.orderIds)) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      return this.porte(args);
    }
    if (request.method === 'POST' && pathname === '/entry/porte-webhook') {
      const body = (await request.json().catch(() => null)) as { event?: unknown } | null;
      if (body === null) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      return this.onPorteEvent(body.event);
    }
    /** REMBOURSEMENT-PORTE-FERMEE — the provider's refund confirmation of a closed door payment. */
    if (request.method === 'POST' && pathname === '/entry/porte-refund-webhook') {
      const body = (await request.json().catch(() => null)) as { event?: unknown } | null;
      if (body === null) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      return this.onRetourEvent(body.event);
    }
    /** REMBOURSEMENT-PORTE-FERMEE — the stand-in's read of the refund it was asked for (webhook secret), as an order's. */
    if (request.method === 'GET' && pathname === '/entry/porte-refund-key') {
      const collectId = new URL(request.url).searchParams.get('collecte') ?? '';
      const retours = (await this.state.storage.get<Record<string, RetourPorte>>(RETOURS_KEY)) ?? {};
      const r = Object.prototype.hasOwnProperty.call(retours, collectId) ? retours[collectId] : undefined;
      if (r === undefined || r.etat !== 'demande') return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, remboursements: [{ legType: 'door', refundKey: r.refundKey, amount: r.total, collectRef: r.collectRef }] });
    }
    /** REMBOURSEMENT-PORTE-FERMEE — the founder's word for one article's row (its dispatch projection asks). */
    if (request.method === 'GET' && pathname === '/entry/porte-retour') {
      const orderId = new URL(request.url).searchParams.get('commande') ?? '';
      const retours = (await this.state.storage.get<Record<string, RetourPorte>>(RETOURS_KEY)) ?? {};
      const portes = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
      return Response.json({
        ok: true,
        remboursement: retourBloque(Object.values(retours), orderId),
        // PAIEMENT-GARDE-1 — a door payment holding this article may still take her money.
        paiementOuvert: Object.values(portes).some((c) => c.orderIds.includes(orderId) && ouverteDepuis(c) !== undefined),
      });
    }
    /** REMBOURSEMENT-PORTE-FERMEE — the records themselves, INTERNAL only (the seam's ledger), like an order's audit. */
    if (request.method === 'GET' && pathname === '/entry/retours') {
      return Response.json({
        ok: true,
        retours: (await this.state.storage.get<Record<string, RetourPorte>>(RETOURS_KEY)) ?? {},
        portes: (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {},
      });
    }
    /** COLIS-FOURNISSEUR-1 — the stand-in's key read for a door collection (webhook secret). */
    if (request.method === 'GET' && pathname === '/entry/porte-key') {
      const collectId = new URL(request.url).searchParams.get('collecte') ?? '';
      const portes = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
      const c = Object.prototype.hasOwnProperty.call(portes, collectId) ? portes[collectId] : undefined;
      if (c === undefined) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, legKey: c.providerKey, groupId: c.collectId });
    }
    /**
     * PORTE-D-ESSAI-1 — the stand-in's two facts of a door collection (webhook
     * secret): its one sum, and where it stands. PAID is the word of every
     * article's own record, never this object's: a confirmation that stopped
     * after the first article still reads `due`, and is sent again.
     */
    if (request.method === 'GET' && pathname === '/entry/porte-faits') {
      const collectId = new URL(request.url).searchParams.get('collecte') ?? '';
      const portes = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
      const c = Object.prototype.hasOwnProperty.call(portes, collectId) ? portes[collectId] : undefined;
      if (c === undefined) return Response.json({ ok: false }, { status: 404 });
      const vues = await Promise.all(c.orderIds.map((id) => this.lire(id)));
      const payee = vues.every((v) => (v.json?.['view'] as { doorLeg?: unknown } | undefined)?.doorLeg === 'paid');
      return Response.json({ ok: true, doorLeg: c.abandonnee === true ? 'closed' : payee ? 'paid' : 'due', amountDueAtDelivery: c.total });
    }
    /**
     * HISTOIRE-COMMANDE-1 — INTERNAL, asked by one of its orders for the
     * founder's story of it: each door payment that order was in, its own share
     * and how it was answered, and a closed payment's money going back.
     * Instants, sums and outcomes only: never a key, a reference or a holder.
     */
    if (request.method === 'GET' && pathname === '/entry/histoire') {
      const orderId = new URL(request.url).searchParams.get('commande') ?? '';
      const portes = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
      const retours = (await this.state.storage.get<Record<string, RetourPorte>>(RETOURS_KEY)) ?? {};
      const siennes = Object.values(portes).flatMap((c) => {
        const part = c.parts.find((p) => p.orderId === orderId);
        return part === undefined ? [] : [{ c, amount: part.amount }];
      });
      return Response.json({
        ok: true,
        tentatives: siennes.flatMap(({ c, amount }) => c.attempts.map((a) => ({ requestedAt: a.requestedAt, amount, outcome: a.outcome }))),
        retours: siennes.flatMap(({ c }) => {
          const r = retours[c.collectId];
          return r === undefined ? [] : [{ recuLe: r.recueLe, montant: r.total, ...(r.rembourse !== undefined ? { renduLe: r.rembourse.recuLe } : {}) }];
        }),
      } satisfies { ok: true } & PorteDuGroupe);
    }
    /** The sandbox stand-in's key read — reached only behind the webhook secret. */
    if (request.method === 'GET' && pathname === '/entry/leg-key') {
      const group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
      const legKey = await this.state.storage.get<string>(KEY_KEY);
      if (group === undefined || legKey === undefined) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, legKey, groupId: group.groupId });
    }
    return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
  }

  /* ─────────────────────────────── the pay ────────────────────────────────── */

  private async pay(args: PayArgs): Promise<Response> {
    let group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
    // The holder compare awaits before any other read, so nothing read below
    // can go stale across it (the input gate holds only across storage awaits).
    const titulaire = (await timingSafeEqual(args.holderRef, group?.holderRef ?? TITULAIRE_LEURRE)) && group !== undefined;
    const results = (await this.state.storage.get<Record<string, unknown>>(RESULTS_KEY)) ?? {};
    // THE REPLAY ROAD: a command that already moved something answers again,
    // to its own holder, whatever the clock says (COMMANDE-REJOUER-1's law).
    if (group !== undefined && titulaire && Object.prototype.hasOwnProperty.call(results, args.commandId)) {
      return Response.json(results[args.commandId]);
    }
    if (group !== undefined && !titulaire) return refusal('reservation_held_by_another');

    const attempts = (await this.state.storage.get<GroupAttempt[]>(ATTEMPTS_KEY)) ?? [];
    const last = attempts[attempts.length - 1];
    // A failure every order has not heard yet is finished first: a new
    // attempt must never start while one order still waits on the old one.
    if (last?.phase === 'failed' && !(await this.deliverNotice()).heard) return refusal('paiement_occupe');

    // 1. CHECK — every order, nothing written. The first refusal names its article.
    const entries: (GroupEntry & { etat: string })[] = [];
    let noteGardee: string | undefined;
    for (const q of args.quotes) {
      const checked = await this.post(orderIdForQuote(q.quoteId), '/entry/group-check', {
        quoteId: q.quoteId,
        holderRef: args.holderRef,
        groupId: args.groupId,
        ...(q.quoteBytes !== undefined ? { quoteBytes: q.quoteBytes } : {}),
        fulfillment: q.fulfillment ?? null,
        ...(args.telephonePorte !== undefined ? { telephone: args.telephonePorte } : {}),
      });
      const c = checked.json as CheckAnswer | null;
      if (c === null || c.ok !== true) return refusal(c?.reason ?? 'paiement_occupe', { quoteId: q.quoteId });
      if (typeof c.noteRef === 'string') noteGardee ??= c.noteRef;
      entries.push({
        quoteId: q.quoteId,
        orderId: String(c.orderId),
        paymentMode: String(c.paymentMode),
        attributionResellerId: String(c.attributionResellerId),
        zoneTo: typeof c.zoneTo === 'string' ? c.zoneTo : undefined,
        amountPaidAtCheckout: Number(c.amountPaidAtCheckout),
        amountDueAtDelivery: Number(c.amountDueAtDelivery),
        deliveryFee: Number(c.deliveryFee),
        productSubtotal: Number(c.productSubtotal),
        etat: String(c.etat),
      });
    }
    const decided = decideGroupParts(entries);
    if (!decided.ok) return refusal(decided.reason);
    if (group !== undefined && !memesParts(group.parts, decided.parts)) return refusal('group_share_mismatch');
    // SP6.3 — the §6.4 buyer rung, once for the whole panier (every article goes
    // to the same person), read only now that every quote's holder is proven.
    if (decided.paymentMode === DOOR_MODE) {
      const eligibility = args.contact === null ? undefined : await lireEligibilite(this.env, args.contact.phone);
      if (eligibility === undefined || !decideBuyerRung(eligibility, new Date().toISOString()).allowed) {
        return refusal('pay_at_door_not_eligible');
      }
    }

    const etats = entries.map((e) => e.etat);
    const resume = last?.phase === 'creating';
    if (!resume && etats.some((e) => e === 'en_cours')) {
      // Every order is on its way: the charge went out (or may have), and the
      // provider's webhook is the only thing that moves them now.
      if (group !== undefined && last !== undefined && etats.every((e) => e === 'en_cours')) {
        return this.commeIlEst(group, args);
      }
      return refusal('paiement_occupe');
    }

    // 2. THE ATTEMPT IS DURABLE BEFORE ANY ORDER IS TOUCHED.
    const now = new Date().toISOString();
    if (group === undefined) {
      group = {
        groupId: args.groupId,
        // Derived, like an order's: one constant chain for every event of this collection.
        correlationId: `corr-${args.groupId}`,
        holderRef: args.holderRef,
        paymentMode: decided.paymentMode,
        parts: decided.parts,
        total: decided.total,
        dueTotal: decided.dueTotal,
        deliveryTotal: decided.deliveryTotal,
        createdAt: now,
        ...(args.colis !== undefined && args.colis.length > 0 ? { colis: args.colis } : {}),
      };
    }
    const attempt: GroupAttempt = resume && last !== undefined
      ? last
      : { attemptId: mintPaymentAttemptId(), requestedAt: now, phase: 'creating', charged: false };
    const nextAttempts = resume ? attempts : [...attempts, attempt];
    await this.state.storage.put(GROUP_KEY, group);
    if ((await this.state.storage.get<string>(KEY_KEY)) === undefined) {
      await this.state.storage.put(KEY_KEY, mintProviderLegKey());
    }
    await this.state.storage.put(ATTEMPTS_KEY, nextAttempts);
    // STRUCTURAL: the key handed to every order and to the provider is the one
    // STORAGE answers with — a charge cannot go out under an uncommitted key.
    const providerKey = await this.state.storage.get<string>(KEY_KEY);
    if (providerKey === undefined) return refusal('paiement_occupe');

    // Her note is kept ONCE for the whole panier; every order stores the ref.
    // A retry of a panier whose orders already keep her note reuses it (a
    // note she changed is a new price, so a new panier — the app's rule).
    let contact = args.contact;
    let noteVocale: 'gardee' | 'perdue' | undefined;
    if (contact !== null && noteGardee !== undefined) {
      contact = { ...contact, audioRef: noteGardee };
      if (args.audioB64 !== undefined) noteVocale = 'gardee';
    } else if (contact !== null && args.audioB64 !== undefined) {
      const ref = await televerserNoteVocale(this.env, args.audioB64);
      if (ref !== null) {
        contact = { ...contact, audioRef: ref };
        noteVocale = 'gardee';
      } else {
        noteVocale = 'perdue';
      }
    }

    // 3. CREATE every order to payment_pending — never charged by the order.
    const groupe = {
      groupId: group.groupId,
      correlationId: group.correlationId,
      providerKey,
      parts: group.parts.map((p) => ({ orderId: p.orderId, amount: p.amount })),
    };
    const commandes: { orderId: string; view: BuyerOrderView; buyerRef: string }[] = [];
    const aTenir: { quoteId: string; orderId: string; reservationId: string; productVersionId: string }[] = [];
    for (const part of group.parts) {
      const q = args.quotes.find((x) => x.quoteId === part.quoteId);
      const colis = colisDe(group, part.orderId);
      const created = await this.post(part.orderId, '/entry/group-create', {
        quoteId: part.quoteId,
        holderRef: args.holderRef,
        // Verifier BLOCKER 1 — the order's command is THIS ATTEMPT's: her
        // command sent again after a refusal is a new attempt, and each order
        // it had moved is RETRIED, never answered from the old attempt's reply.
        commandId: attempt.attemptId,
        ...(q?.quoteBytes !== undefined ? { quoteBytes: q.quoteBytes } : {}),
        fulfillment: q?.fulfillment ?? null,
        contact,
        groupe,
        groupAttemptId: attempt.attemptId,
        ...(colis !== undefined ? { colis } : {}),
      });
      const c = created.json as
        | {
            ok?: boolean;
            reason?: string;
            view?: BuyerOrderView;
            buyerRef?: string;
            groupAttemptId?: string;
            reservationId?: string;
            productVersionId?: string;
          }
        | null;
      if (c === null || c.ok !== true || c.view === undefined || typeof c.buyerRef !== 'string') {
        await this.endAttempt(nextAttempts, attempt, 'group_incomplete');
        return refusal(c?.reason ?? 'paiement_occupe', { quoteId: part.quoteId });
      }
      // THE CHARGE WAITS ON THE LIVE TRUTH: every order waiting for payment,
      // in THIS attempt — or nothing is asked of the provider.
      if (c.view.state !== 'payment_pending' || c.groupAttemptId !== attempt.attemptId) {
        await this.endAttempt(nextAttempts, attempt, 'group_incomplete');
        return refusal('paiement_occupe', { quoteId: part.quoteId });
      }
      commandes.push({ orderId: part.orderId, view: c.view, buyerRef: c.buyerRef });
      if (typeof c.reservationId === 'string' && typeof c.productVersionId === 'string') {
        aTenir.push({
          quoteId: part.quoteId,
          orderId: part.orderId,
          reservationId: c.reservationId,
          productVersionId: c.productVersionId,
        });
      }
    }

    // 3b. PAYER-TIENT-1 — SP6: « Every article is held before the charge, and
    // an article that cannot be held is named to her before anything is
    // paid. » Every order exists and waits (with its watch) before Boutik+ is
    // asked, each under its own reservation id and order id. A refusal ends
    // the attempt before the provider is asked: every order fails through the
    // notice, and each gives back its slot and its unit. Silence is not a
    // refusal (the producer-hold port fails open).
    for (const t of aTenir) {
      const tenue = await resolveProducerHold(this.env).hold(t.productVersionId, t.reservationId, t.orderId);
      if (tenue.kind === 'refused') {
        await this.endAttempt(nextAttempts, attempt, 'out_of_stock');
        return refusal(tenue.motif === 'hors_vente' ? 'product_unavailable' : 'out_of_stock', { quoteId: t.quoteId });
      }
    }

    // 4. DURABLE AS `charging` BEFORE THE PROVIDER IS CALLED.
    const alreadyInitiated = nextAttempts.filter((a) => a !== attempt && a.charged).length;
    attempt.phase = 'charging';
    attempt.charged = true;
    await this.state.storage.put(ATTEMPTS_KEY, nextAttempts);
    // Choice 15 — watched from before the provider is asked: a charge never
    // confirmed ends at the usual time (`paiementSansConfirmation`).
    await this.armer(Date.parse(attempt.requestedAt) + this.stuckTtlMs() + 1);

    // 5. ONE CHARGE, FOR THE SUM, UNDER THE GROUP'S KEY. The merchant
    // reference the provider will echo is the GROUP's id.
    const provider = sandboxPaymentProvider(readSandboxBehavior(this.env.PAYMENT_SANDBOX_BEHAVIOR), alreadyInitiated);
    const charge = await provider.initiateCharge({
      orderId: group.groupId,
      paymentAttemptId: providerKey,
      amount: group.total,
      correlationId: group.correlationId,
      requestedAtIso: now,
      legType: 'checkout',
    });
    let views = commandes.map((c) => c.view);
    // PAIEMENT-GARDE-1 — the answer is written onto the attempts AS STORED:
    // the provider's confirmation may have reached the group while it was
    // asked. Only storage awaits run from this read to the writes below.
    const lues = (await this.state.storage.get<GroupAttempt[]>(ATTEMPTS_KEY)) ?? nextAttempts;
    const sienne = lues.find((a) => a.attemptId === attempt.attemptId)!;
    if (sienne.confirmationRecue === true) {
      // The provider confirmed while it was asked: whatever the call said,
      // this attempt is never ended here. Its redelivery finishes the orders
      // still waiting.
      sienne.phase = 'accepted';
      if (charge.accepted) sienne.collectRef = charge.collectRef;
      await this.state.storage.put(ATTEMPTS_KEY, lues);
    } else if (charge.chargedAmount !== group.total) {
      await this.endAttempt(lues, sienne, 'provider_amount_divergence', views);
      return refusal('provider_amount_divergence');
    } else if (charge.accepted) {
      sienne.phase = 'accepted';
      sienne.collectRef = charge.collectRef;
      await this.state.storage.put(ATTEMPTS_KEY, lues);
    } else {
      views = await this.endAttempt(lues, sienne, charge.reason, views);
    }

    const answer = {
      ok: true,
      view: this.vueDe(group, views),
      commandes: commandes.map((c) => ({ orderId: c.orderId, buyerRef: c.buyerRef })),
    };
    await this.state.storage.put(RESULTS_KEY, { ...results, [args.commandId]: answer });
    return Response.json(noteVocale === undefined ? answer : { ...answer, noteVocale });
  }

  /** Every order is on its way: the payment as it stands, with her read tokens. */
  private async commeIlEst(group: StoredGroup, args: PayArgs): Promise<Response> {
    const commandes: { orderId: string; buyerRef: string }[] = [];
    const views: BuyerOrderView[] = [];
    for (const part of group.parts) {
      const q = args.quotes.find((x) => x.quoteId === part.quoteId);
      // group-create on an order already on its way answers it as it stands:
      // no write, no charge — the create road's own lost-answer recovery.
      const res = await this.post(part.orderId, '/entry/group-create', {
        quoteId: part.quoteId,
        holderRef: args.holderRef,
        commandId: args.commandId,
        ...(q?.quoteBytes !== undefined ? { quoteBytes: q.quoteBytes } : {}),
        fulfillment: q?.fulfillment ?? null,
        contact: null,
        groupe: {
          groupId: group.groupId,
          correlationId: group.correlationId,
          providerKey: (await this.state.storage.get<string>(KEY_KEY)) ?? '',
          parts: group.parts.map((p) => ({ orderId: p.orderId, amount: p.amount })),
        },
        groupAttemptId: 'lecture',
      });
      const c = res.json as { ok?: boolean; reason?: string; view?: BuyerOrderView; buyerRef?: string } | null;
      if (c === null || c.ok !== true || c.view === undefined || typeof c.buyerRef !== 'string') {
        return refusal(c?.reason ?? 'paiement_occupe', { quoteId: part.quoteId });
      }
      commandes.push({ orderId: part.orderId, buyerRef: c.buyerRef });
      views.push(c.view);
    }
    return Response.json({ ok: true, view: this.vueDe(group, views), commandes });
  }

  /**
   * 6. THE CHARGE DID NOT GO THROUGH (or the group could not be completed):
   * the attempt is durable as failed, the notice is durable, then delivered.
   * Returns the orders' views as the notice left them.
   */
  private async endAttempt(
    attempts: GroupAttempt[],
    attempt: GroupAttempt,
    outcome: NoticeOutcome,
    views: BuyerOrderView[] = [],
  ): Promise<BuyerOrderView[]> {
    const group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
    const acceptee = outcome === 'timeout' && attempt.phase === 'accepted';
    attempt.phase = 'failed';
    attempt.outcome = outcome;
    const notice: Notice = {
      attemptId: attempt.attemptId,
      outcome,
      ...(acceptee ? { acceptee: true as const } : {}),
      remaining: group?.parts.map((p) => p.orderId) ?? [],
      attempts: 0,
    };
    await this.state.storage.put({ [ATTEMPTS_KEY]: attempts, [NOTICE_KEY]: notice });
    // The alarm is the net: armed before the first delivery, so a death
    // mid-delivery still reaches every order.
    await this.armer(Date.now() + 60_000);
    const delivered = await this.deliverNotice();
    // Each order answers the notice with its own view as it left it.
    return views.map((v) => delivered.views.get(v.orderId) ?? v);
  }

  /**
   * Carry the failure notice to every order that has not heard it. An order
   * never born in this attempt answers 404 — nothing to end, heard. True when
   * every order has heard it.
   */
  private async deliverNotice(): Promise<{ heard: boolean; views: Map<string, BuyerOrderView> }> {
    const views = new Map<string, BuyerOrderView>();
    const notice = await this.state.storage.get<Notice>(NOTICE_KEY);
    if (notice === undefined) return { heard: true, views };
    const group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
    if (group === undefined) return { heard: true, views };
    const still: string[] = [];
    // PAIEMENT-GARDE-1 — the certified fault (sandbox only, see the env).
    const coupe = notice.remaining.length > 1 && (await this.passeCoupee('noticePassesCutAfterFirstOrder', SANDBOX_NOTICE_CUTS_KEY));
    for (const [rang, orderId] of notice.remaining.entries()) {
      if (coupe && rang > 0) {
        still.push(orderId);
        continue;
      }
      const res = await this.post(orderId, '/entry/group-charged', {
        groupId: group.groupId,
        groupAttemptId: notice.attemptId,
        outcome: notice.outcome,
        ...(notice.acceptee === true ? { acceptee: true } : {}),
      });
      if (res.status !== 200 && res.status !== 404) still.push(orderId);
      const view = res.json?.['view'] as BuyerOrderView | undefined;
      if (res.status === 200 && view !== undefined) views.set(orderId, view);
    }
    // Another pass may have written while these were carried: a newer
    // attempt's notice is its own, and an order it reached stays reached.
    const actuel = await this.state.storage.get<Notice>(NOTICE_KEY);
    if (actuel === undefined) return { heard: true, views };
    if (actuel.attemptId !== notice.attemptId) return { heard: false, views };
    const reste = actuel.remaining.filter((orderId) => still.includes(orderId));
    if (reste.length === 0) {
      await this.state.storage.delete(NOTICE_KEY);
      return { heard: true, views };
    }
    const attempts = actuel.attempts + 1;
    await this.state.storage.put(NOTICE_KEY, { ...actuel, remaining: reste, attempts });
    await this.nonLivre(NOTICE_KEY, attempts, { remaining: reste.length });
    await this.armer(Date.now() + Math.min(3_600_000, 60_000 * 2 ** Math.min(attempts, 6)));
    return { heard: false, views };
  }

  /** PAIEMENT-GARDE-1 — the certified hand-off fault's durable count (sandbox only): true while this pass is one of the first N. */
  private async passeCoupee(champ: PassesCoupees, cle: string): Promise<boolean> {
    const coupes = passesCoupees(this.env.PAYMENT_GROUP_SANDBOX_BEHAVIOR, champ);
    if (coupes === 0) return false;
    const deja = (await this.state.storage.get<number>(cle)) ?? 0;
    if (deja >= coupes) return false;
    await this.state.storage.put(cle, deja + 1);
    return true;
  }

  /** The alarm at the EARLIER of what it holds and `t`: the notice and a door payment's refund share it (verifier m4). */
  private async armer(t: number): Promise<void> {
    const arme = await this.state.storage.getAlarm().catch(() => null);
    if (arme === null || t < arme) await this.state.storage.setAlarm(t).catch((e) => this.rearmeEchoue(e));
  }

  /**
   * THE SERVICE'S LOG — one line per try that did not deliver, on the group's
   * own chain: the row's fixed key, the attempt, and how many orders still
   * wait or why the try failed. Never the row; the row still decides the retry.
   */
  private async nonLivre(outbox: string, attempts: number, champs: Panne | { readonly remaining: number }): Promise<void> {
    const groupId = (await this.state.storage.get<StoredGroup>(GROUP_KEY).catch(() => undefined))?.groupId;
    const niveau = 'remaining' in champs ? 'warn' : niveauPanne(champs);
    journalService(groupId)[niveau]('outbox_undelivered', { outbox, ...idJournal(groupId), attempts, ...champs });
  }

  /** A re-arm that failed is said once, by name; the next alarm still carries the rows. */
  private async rearmeEchoue(e: unknown): Promise<void> {
    const groupId = (await this.state.storage.get<StoredGroup>(GROUP_KEY).catch(() => undefined))?.groupId;
    journalService(groupId).error('alarm_rearm_failed', { ...idJournal(groupId), error: nomErreur(e) });
  }

  async alarm(): Promise<void> {
    await this.deliverNotice();
    const attente = await this.paiementSansConfirmation();
    if (attente !== undefined) await this.armer(attente);
    // The notice re-arms itself; a closed payment's refund keeps the earlier of the two.
    const prochain = await this.retours();
    if (prochain !== undefined) await this.armer(prochain);
    const ouverte = await this.portesSansConfirmation();
    if (ouverte !== undefined) await this.armer(ouverte);
  }

  /**
   * Founder choice 15 — her panier's one payment, accepted (or cut off while
   * the provider was asked) and never confirmed: past the usual time its wait
   * has run out, and it ends as a timeout through the notice every failed
   * attempt uses, so each article's slot and unit go back and « Payer » makes
   * a new attempt. An accepted charge's notice says so (`acceptee`), so each
   * article ends it as « the confirmation never arrived », not as an open
   * charge. Only while every article still waits on it, and while no
   * confirmation has reached the attempt: once one has, the payment stands
   * and its redelivery finishes the others. Returns the next due time.
   */
  private async paiementSansConfirmation(): Promise<number | undefined> {
    const tentatives = (await this.state.storage.get<GroupAttempt[]>(ATTEMPTS_KEY)) ?? [];
    const derniere = tentatives[tentatives.length - 1];
    if (derniere === undefined || (derniere.phase !== 'charging' && derniere.phase !== 'accepted') || derniere.confirmationRecue === true) {
      return undefined;
    }
    const du = Date.parse(derniere.requestedAt) + this.stuckTtlMs() + 1;
    if (Date.now() < du) return du;
    const group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
    if (group === undefined) return undefined;
    for (const part of group.parts) {
      const lu = await this.lire(part.orderId);
      if (lu.status !== 200) return Date.now() + 60_000;
      if ((lu.json?.['view'] as { state?: unknown } | undefined)?.state !== 'payment_pending') return undefined;
    }
    // The certified pause (sandbox only, see the env).
    if (await this.passeCoupee('endingPassesPausedAfterReads', SANDBOX_ENDING_PAUSES_KEY)) {
      await new Promise((r) => setTimeout(r, PAUSE_FIN_BAC_A_SABLE_MS));
    }
    // The reads above let other requests in: a confirmation may have reached
    // this attempt meanwhile. Read again, and from here to the end only
    // storage is awaited, so nothing can land between this read and the write.
    const fraiches = (await this.state.storage.get<GroupAttempt[]>(ATTEMPTS_KEY)) ?? [];
    const actuelle = fraiches[fraiches.length - 1];
    if (
      actuelle === undefined ||
      actuelle.attemptId !== derniere.attemptId ||
      (actuelle.phase !== 'charging' && actuelle.phase !== 'accepted') ||
      actuelle.confirmationRecue === true
    ) {
      return undefined;
    }
    // 'timeout': its wait ran out — a value every release still running reads.
    await this.endAttempt(fraiches, actuelle, 'timeout');
    return undefined;
  }

  /**
   * PAIEMENT-GARDE-1 — A DOOR PAYMENT THAT MAY HAVE TAKEN HER MONEY, never
   * confirmed nor closed past the stuck TTL: each of its articles is told,
   * once, so the founder reads it on each article's « À vérifier » (the
   * article's vault decides the alert). An article that did not hear is told
   * again one TTL later. Returns the next due time.
   */
  private async portesSansConfirmation(): Promise<number | undefined> {
    const portes = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
    const ttl = this.stuckTtlMs();
    let prochain: number | undefined;
    const plusTot = (t: number) => {
      prochain = prochain === undefined ? t : Math.min(prochain, t);
    };
    for (const c of Object.values(portes)) {
      const depuis = ouverteDepuis(c);
      if (depuis === undefined) continue;
      const du = Date.parse(depuis) + ttl + 1;
      if (Date.now() < du) {
        plusTot(du);
        continue;
      }
      const reste = c.orderIds.filter((id) => !(c.ditSansConfirmation ?? []).includes(id));
      if (reste.length === 0) continue;
      const entendus: string[] = [];
      for (const orderId of reste) {
        const res = await this.post(orderId, '/entry/porte-sans-confirmation', { collectId: c.collectId, requestedAt: depuis });
        if (aEntenduSansConfirmation(res.status, res.json)) entendus.push(orderId);
      }
      if (entendus.length > 0) {
        const frais = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
        const vue = frais[c.collectId];
        if (vue !== undefined) {
          await this.state.storage.put(PORTES_KEY, {
            ...frais,
            [c.collectId]: { ...vue, ditSansConfirmation: [...(vue.ditSansConfirmation ?? []), ...entendus] },
          });
        }
      }
      if (entendus.length < reste.length) plusTot(Date.now() + ttl);
    }
    return prochain;
  }

  /* ─────────────────────────── the provider webhook ─────────────────────────── */

  /**
   * ONE WEBHOOK, EVERY ORDER. The event is handed VERBATIM to each order of
   * the group, and each judges it in the vault against its OWN records
   * (`onGroupProviderPaymentEvent`): the group's correlation and key, the sum
   * to the franc, its own share. Nothing here decides that money arrived.
   * EVERY order hears EVERY confirmation, even after one refuses: each order
   * keeps its own books and its own alerts (a rival confirmation is recorded
   * on each), and one order's transient refusal never keeps a genuine payment
   * from the others. The provider hears `applied` only when every order
   * applied (or had already); otherwise the first refusal, by its own name
   * and status, so it redelivers and the orders that applied absorb it.
   */
  private async onProviderEvent(event: unknown): Promise<Response> {
    const group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
    if (group === undefined) return Response.json({ ok: false, reason: 'unknown_order' }, { status: 404 });
    const probe = PlatformEventSchema.safeParse(event);
    if (!probe.success) return Response.json({ ok: false, reason: 'not_a_platform_event' }, { status: 422 });
    if (probe.data.envelope.command_id.length > 1024) {
      return Response.json({ ok: false, reason: 'envelope_field_too_long' }, { status: 422 });
    }
    // PAIEMENT-GARDE-1 — PAID WHOLE OR NOT AT ALL. A confirmation is never
    // handed to an order that has not yet heard this payment failed: the
    // notice still owed goes first, and while any order cannot hear it the
    // provider is answered 503 and no order is handed anything — its
    // redelivery finds every order on the same side.
    if (!(await this.deliverNotice()).heard) return refusal('paiement_occupe');
    // Nor while her next attempt is being built: its orders are not all on it
    // yet, so a confirmation handed now could leave them on two sides. The
    // provider redelivers once the attempt is decided.
    const tentatives = (await this.state.storage.get<GroupAttempt[]>(ATTEMPTS_KEY)) ?? [];
    const derniere = tentatives[tentatives.length - 1];
    if (derniere?.phase === 'creating') return refusal('paiement_occupe');
    // While its charge is still out, or accepted and not yet confirmed, this
    // payment's confirmation is KEPT on the attempt before any order is handed
    // it (`confirmationRecue`): the usual-time ending never ends it after that.
    if (
      (derniere?.phase === 'charging' || derniere?.phase === 'accepted') &&
      derniere.confirmationRecue !== true &&
      probe.data.name === 'payment.checkout_leg_confirmed.v1' &&
      probe.data.envelope.correlation_id === group.correlationId
    ) {
      await this.state.storage.put(
        ATTEMPTS_KEY,
        tentatives.map((a) => (a.attemptId === derniere.attemptId ? { ...a, confirmationRecue: true } : a)),
      );
    }
    /**
     * COLIS-FOURNISSEUR-1 — ONE code per package (founder ruling 2026-09-23):
     * minted here, at the payment's confirmation, once — durable BEFORE any
     * article hears it, so a redelivery hands every article the same six
     * digits. It lives only in these objects; each article keeps it as its
     * own remise code at its own confirmation, and custody is armed with it
     * for each of them. An article alone never receives one.
     */
    let codes = (await this.state.storage.get<Record<string, string>>(CODES_COLIS_KEY)) ?? {};
    if ((group.colis ?? []).some((c) => codes[c.packageId] === undefined)) {
      codes = { ...codes };
      for (const c of group.colis ?? []) codes[c.packageId] ??= mintCodeRemise();
      await this.state.storage.put(CODES_COLIS_KEY, codes);
      codes = (await this.state.storage.get<Record<string, string>>(CODES_COLIS_KEY)) ?? {};
    }
    const states: string[] = [];
    let allDuplicate = true;
    let firstRefusal: Response | undefined;
    // PAIEMENT-GARDE-1 — the certified fault (sandbox only, see the env).
    const coupe = group.parts.length > 1 && (await this.passeCoupee('confirmationPassesCutAfterFirstOrder', SANDBOX_CONFIRMATION_CUTS_KEY));
    for (const [rang, part] of group.parts.entries()) {
      const colis = colisDe(group, part.orderId);
      const codeColis = colis === undefined ? undefined : codes[colis.packageId];
      const res = coupe && rang > 0
        ? { status: 503, json: null }
        : await this.post(part.orderId, '/entry/webhook', { event, ...(codeColis !== undefined ? { codeColis } : {}) });
      const body = res.json as { ok?: boolean; reason?: string; status?: string; state?: string } | null;
      if (body === null || body.ok !== true) {
        firstRefusal ??= Response.json(
          { ok: false, reason: body?.reason ?? 'unknown_order' },
          { status: body === null ? 503 : res.status },
        );
        continue;
      }
      if (body.status !== 'duplicate') allDuplicate = false;
      states.push(String(body.state));
    }
    if (firstRefusal !== undefined) return firstRefusal;
    return Response.json({ ok: true, status: allDuplicate ? 'duplicate' : 'applied', state: groupStateOf(states) });
  }

  /* ─────────────── COLIS-FOURNISSEUR-1 — the package's one door payment ─────────────── */

  /**
   * ONE DOOR PAYMENT AT A TIME, per payment (verifier M5): this object awaits
   * the orders between its read of the collections and its write, and a
   * second request in that gap would name the same collection with another
   * provider key — two charges. The chain lives with the object; a restart
   * loses nothing, for every collection is durable before it is charged.
   */
  private porteFile: Promise<unknown> = Promise.resolve();

  private porte(args: PorteArgs): Promise<Response> {
    const tour = this.porteFile.then(() => this.porteSeule(args));
    this.porteFile = tour.catch(() => undefined);
    return tour;
  }

  private async porteSeule(args: PorteArgs): Promise<Response> {
    const group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
    const titulaire = (await timingSafeEqual(args.holderRef, group?.holderRef ?? TITULAIRE_LEURRE)) && group !== undefined;
    if (group === undefined) return refusal('unknown_order');
    if (!titulaire) return refusal('reservation_held_by_another');
    const colis = group.colis?.find((c) => c.packageId === args.packageId);
    if (colis === undefined) return refusal('unknown_order');
    const set = [...new Set(args.orderIds)].sort();
    if (set.length === 0 || set.length !== args.orderIds.length || !set.every((id) => colis.orderIds.includes(id))) {
      return refusal('malformed');
    }
    const results = (await this.state.storage.get<Record<string, unknown>>(PORTE_RESULTS_KEY)) ?? {};
    if (Object.prototype.hasOwnProperty.call(results, args.commandId)) return Response.json(results[args.commandId]);

    const portes = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
    const vivantes = Object.values(portes).filter((c) => c.packageId === colis.packageId && c.abandonnee !== true);
    const trouver = (ids: readonly string[]) => vivantes.find((c) => c.orderIds.length === ids.length && c.orderIds.every((id, i) => id === ids[i]));
    const enCours = (c: PorteCollecte): boolean => {
      const last = c.attempts[c.attempts.length - 1];
      // Asked and not failed: the provider's webhook is what moves it now —
      // until the usual time has passed (choice 15): then her « Payer » asks
      // the provider again, for the same collection under the same key.
      return (
        last !== undefined &&
        (last.outcome === 'accepted' || last.outcome === 'pending') &&
        Date.now() <= Date.parse(last.requestedAt) + this.stuckTtlMs()
      );
    };

    let collecte = trouver(set);
    if (collecte !== undefined && enCours(collecte)) return this.porteRepondue(colis, collecte);
    /**
     * A COLLECTION THE PROVIDER WAS ALREADY ASKED FOR, and did not accept, is
     * retried AS IT WAS — the same articles, the same key, the same sum — never
     * a second one beside it: a timed-out answer may have carried her money
     * (verifier M3). An article refused at the door since then is refunded
     * after, like any door payment confirmed after a refusal — unless the
     * provider says, below, that nothing was taken (COLIS-2).
     */
    const demandee = vivantes.find((c) => c.charged && c.orderIds.some((id) => set.includes(id)));
    if (demandee !== undefined) {
      if (enCours(demandee)) return this.porteRepondue(colis, demandee);
      collecte = demandee;
    }

    // 1. CHECK every article, nothing written. An article Séra refused at this
    //    door is no longer hers to pay for (decision c) — it leaves a NEW set;
    //    any other refusal names its article.
    const parts: { orderId: string; amount: number }[] = [];
    const rendus: string[] = [];
    for (const orderId of collecte?.orderIds ?? set) {
      const checked = await this.post(orderId, '/entry/porte-check', { holderRef: args.holderRef });
      const c = checked.json as { ok?: boolean; reason?: string; amount?: number } | null;
      if (c?.ok !== true && c?.reason === 'course_refusee') {
        const part = collecte?.parts.find((p) => p.orderId === orderId);
        if (part !== undefined) parts.push(part);
        rendus.push(orderId);
        continue;
      }
      if (c === null || c.ok !== true || typeof c.amount !== 'number') return refusal(c?.reason ?? 'paiement_occupe', { orderId });
      parts.push({ orderId, amount: c.amount });
    }
    /**
     * COLIS-2 (founder, 2026-09-23: « if her door payment's answer is lost and
     * she gives an article back before retrying, the retry still covers it
     * and it's refunded afterwards … it's not the kindest screen ») — the
     * unanswered payment covers an article she has given back since. Ask the
     * provider what became of it, under its own key:
     *   · it TOOK the money → that payment stands, answered as asked: the
     *     given-back article is refunded after, as before — never a second
     *     charge beside it;
     *   · it FINALLY took nothing → that payment is closed, its articles free,
     *     and she is asked for what she keeps, in a new payment;
     *   · it cannot say → retried as it was, the rule above.
     */
    if (collecte !== undefined && collecte === demandee && rendus.length > 0) {
      const statut = await this.fournisseurPorte(portes).chargeStatus({
        orderId: collecte.collectId,
        paymentAttemptId: collecte.providerKey,
        legType: 'door',
      });
      let prisePar = statut.status === 'collected' ? statut.collectRef : undefined;
      if (statut.status === 'not_collected') {
        // Closed — unless its confirmation reached its articles while the
        // provider was asked (verifier M1): then it took the money after all.
        const restee = await this.fermerPorte(collecte, rendus[0]);
        if (restee?.confirmee === undefined) return this.porteSeule(args);
        prisePar = restee.confirmee.collectRef;
      }
      if (prisePar !== undefined) {
        const derniere = collecte.attempts[collecte.attempts.length - 1]!;
        const prise = {
          ...collecte,
          attempts: collecte.attempts.map((a) => (a === derniere ? { ...a, outcome: 'accepted', collectRef: prisePar } : a)),
        };
        await this.majPorte(prise);
        const answer = await this.porteRepondue(colis, prise).then((r) => r.json());
        await this.state.storage.put(PORTE_RESULTS_KEY, { ...results, [args.commandId]: answer });
        return Response.json(answer);
      }
    }
    if (parts.length === 0) return refusal('course_refusee');
    const total = parts.reduce((t, p) => t + p.amount, 0);
    if (!Number.isSafeInteger(total) || total <= 0) return refusal('montant_illisible');
    if (collecte === undefined) {
      const garde = parts.map((p) => p.orderId);
      collecte = trouver(garde);
      if (collecte !== undefined && enCours(collecte)) return this.porteRepondue(colis, collecte);
      if (collecte === undefined) {
        // A NEW set: none of its articles may already be in a live collection.
        const prise = garde.find((id) => vivantes.some((c) => c.orderIds.includes(id)));
        if (prise !== undefined) return refusal('porte_deja_choisie', { orderId: prise });
        // …and it leaves out no article she keeps: one of this package in no
        // payment, not given back, still owed at her door is one she keeps,
        // and one payment pays every article she keeps.
        for (const autre of colis.orderIds) {
          if (set.includes(autre) || vivantes.some((c) => c.orderIds.includes(autre))) continue;
          const lu = await this.post(autre, '/entry/porte-check', { holderRef: args.holderRef });
          // An article that cannot be read may be one she keeps: nothing is asked for the rest until it reads.
          if (lu.json === null || lu.status >= 500) return refusal('paiement_occupe', { orderId: autre });
          if ((lu.json as { ok?: boolean }).ok === true) return refusal('article_garde_absent', { orderId: autre });
          // PORTE-ARRIVEE-1 — an article whose arrival Séra has not told yet
          // is still owed at her door: nothing is asked until it is there.
          if ((lu.json as { reason?: string }).reason === 'rider_not_arrived') return refusal('rider_not_arrived', { orderId: autre });
        }
      }
    }
    if (collecte !== undefined && !parts.every((p, i) => p.orderId === collecte!.parts[i]?.orderId && p.amount === collecte!.parts[i]?.amount)) {
      return refusal('group_share_mismatch');
    }

    // 2. THE COLLECTION AND ITS KEY ARE DURABLE BEFORE ANY ARTICLE ENTERS IT.
    if (collecte === undefined) {
      // Read again with nothing between it and the write: a confirmation that
      // landed on another collection while the articles were asked stays.
      const frais = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
      const collectId = `${group.groupId}-porte-${Object.keys(frais).length + 1}`;
      collecte = {
        collectId,
        packageId: colis.packageId,
        orderIds: parts.map((p) => p.orderId),
        parts,
        total,
        correlationId: `corr-${collectId}`,
        providerKey: mintProviderLegKey(),
        charged: false,
        attempts: [],
      };
      await this.state.storage.put(PORTES_KEY, { ...frais, [collectId]: collecte });
    }
    const stored = ((await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {})[collecte.collectId];
    if (stored === undefined) return refusal('paiement_occupe');
    collecte = stored;

    // THE CEILING (F-30), the single door's own: refused by name before
    // anything more is written; the webhook still confirms what was asked.
    if (collecte.attempts.length >= doorAttemptsMax(this.env)) return refusal('door_attempts_exhausted');

    // 3. ENTER every article: its record first-wins, BEFORE any charge.
    for (const orderId of collecte.orderIds) {
      const entered = await this.post(orderId, '/entry/porte-enter', {
        holderRef: args.holderRef,
        collectId: collecte.collectId,
        collecte: { correlationId: collecte.correlationId, providerKey: collecte.providerKey, parts: collecte.parts },
      });
      if (entered.json?.['ok'] !== true) {
        // Never charged ⇒ nothing can have moved: its articles are free again.
        if (!collecte.charged) await this.fermerPorte(collecte);
        return refusal(typeof entered.json?.['reason'] === 'string' ? entered.json['reason'] : 'paiement_occupe', { orderId });
      }
    }

    // 4. DURABLE AS CHARGED BEFORE THE PROVIDER IS CALLED.
    const now = new Date().toISOString();
    // The provider as it stands BEFORE this charge: every door charge asked so far.
    const provider = this.fournisseurPorte(portes);
    const attempt = { attemptId: mintPaymentAttemptId(), requestedAt: now, outcome: 'pending' };
    collecte = { ...collecte, charged: true, attempts: [...collecte.attempts, attempt] };
    await this.majPorte(collecte);
    // PAIEMENT-GARDE-1 — it may take her money from the moment it is asked:
    // watched from before the call, so a call cut off is watched too.
    await this.armer(Date.parse(now) + this.stuckTtlMs() + 1);

    // 5. ONE CHARGE, FOR THE SUM, UNDER THE COLLECTION'S KEY. Whose payment it
    //    is, custody already knows: each article declared the collection's
    //    reference to its own file when it entered (COLIS-2) — the provider
    //    need only confirm that reference and the sum, as every provider does.
    const charge = await provider.initiateCharge({
      orderId: collecte.collectId,
      paymentAttemptId: collecte.providerKey,
      amount: collecte.total,
      correlationId: collecte.correlationId,
      requestedAtIso: now,
      legType: 'door',
    });
    const outcome = charge.chargedAmount !== collecte.total ? 'provider_amount_divergence' : charge.accepted ? 'accepted' : charge.reason;
    collecte = {
      ...collecte,
      attempts: collecte.attempts.map((a) =>
        a.attemptId === attempt.attemptId ? { ...a, outcome, ...(charge.accepted ? { collectRef: charge.collectRef } : {}) } : a,
      ),
    };
    await this.majPorte(collecte);
    // Not accepted: nothing moved on her side; the same set retries under the same key.
    if (outcome !== 'accepted') return refusal(outcome);
    const answer = await this.porteRepondue(colis, collecte).then((r) => r.json());
    await this.state.storage.put(PORTE_RESULTS_KEY, { ...results, [args.commandId]: answer });
    return Response.json(answer);
  }

  /**
   * The ONE amount the provider was asked for — the server's sum, never her
   * phone's — and the articles it pays for, each as it stands.
   */
  private async porteRepondue(colis: ColisDuGroupe, collecte: PorteCollecte): Promise<Response> {
    const vue = await this.vueColis(colis);
    return Response.json({ ok: true, view: vue.filter((v) => collecte.orderIds.includes(v.orderId)), montant: collecte.total });
  }

  /**
   * COLIS-2 — the sandbox provider for this payment's door, handed every
   * charge its collections already asked, in order: its budgets are the
   * provider's (not one collection's), and its status answers are the
   * provider's memory replayed.
   */
  private fournisseurPorte(portes: Record<string, PorteCollecte>) {
    const historique = Object.values(portes)
      .flatMap((c) => c.attempts.map((a) => ({ c, a })))
      .sort((x, y) => (x.a.requestedAt < y.a.requestedAt ? -1 : x.a.requestedAt > y.a.requestedAt ? 1 : 0))
      .map(({ c, a }) => ({
        orderId: c.collectId,
        paymentAttemptId: c.providerKey,
        amount: c.total,
        correlationId: c.correlationId,
        requestedAtIso: a.requestedAt,
        legType: 'door' as const,
      }));
    return sandboxPaymentProvider(readSandboxBehavior(this.env.PAYMENT_SANDBOX_BEHAVIOR), historique.length, 0, historique);
  }

  private async majPorte(collecte: PorteCollecte): Promise<void> {
    const portes = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
    // A confirmation handed to the articles is never unwritten by a stale copy (verifier M1).
    const confirmee = portes[collecte.collectId]?.confirmee;
    await this.state.storage.put(PORTES_KEY, { ...portes, [collecte.collectId]: confirmee !== undefined ? { ...collecte, confirmee } : collecte });
  }

  /**
   * CLOSE a collection, its articles free — read and written with nothing
   * between, so a confirmation cannot slip in. A collection whose
   * confirmation already reached its articles is theirs and stays open
   * (verifier M1): it is answered as it stands.
   */
  private async fermerPorte(collecte: PorteCollecte, renduPar?: string): Promise<PorteCollecte | undefined> {
    const portes = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
    const vue = portes[collecte.collectId];
    if (vue?.confirmee !== undefined) return vue;
    await this.state.storage.put(PORTES_KEY, {
      ...portes,
      [collecte.collectId]: { ...collecte, abandonnee: true, ...(renduPar !== undefined ? { renduPar } : {}) },
    });
    await this.reveillerArticles(collecte.orderIds);
    return undefined;
  }

  /**
   * ADRESSE-30-JOURS — a door payment that no longer holds its articles may
   * leave one of them ended: each is asked to arm its own erase (an order not
   * ended arms nothing). A failed ask is said by name and never fails this answer.
   */
  private async reveillerArticles(orderIds: readonly string[]): Promise<void> {
    for (const orderId of orderIds) {
      const res = await this.post(orderId, '/entry/adresse-reveil', {});
      if (res.status < 200 || res.status >= 300) {
        journalService(orderId).error('adresse_reveil_failed', { ...idJournal(orderId), status: res.status });
      }
    }
  }

  /** The package's articles as they stand — each order's own projection. */
  private async vueColis(colis: ColisDuGroupe): Promise<BuyerOrderView[]> {
    const vues: BuyerOrderView[] = [];
    for (const orderId of colis.orderIds) {
      const res = await this.order(orderId).fetch(new Request('https://do/entry')).catch(() => null);
      const body = res === null ? null : ((await res.json().catch(() => null)) as { ok?: boolean; view?: BuyerOrderView } | null);
      if (body?.ok === true && body.view !== undefined) vues.push(body.view);
    }
    return vues;
  }

  /**
   * ONE DOOR CONFIRMATION, EVERY ARTICLE OF ITS COLLECTION — handed verbatim;
   * each judges it in the vault against the record it stored when it entered
   * (`onGroupDoorPaymentEvent`). The provider hears `applied` only when every
   * article applied (or had already), else the first refusal by its own name.
   */
  private async onPorteEvent(event: unknown): Promise<Response> {
    const probe = PlatformEventSchema.safeParse(event);
    if (!probe.success) return Response.json({ ok: false, reason: 'not_a_platform_event' }, { status: 422 });
    const ref = (probe.data.payload as Record<string, unknown>)['order_id'];
    const portes = (await this.state.storage.get<Record<string, PorteCollecte>>(PORTES_KEY)) ?? {};
    const collecte = typeof ref === 'string' && Object.prototype.hasOwnProperty.call(portes, ref) ? portes[ref] : undefined;
    if (collecte === undefined || !collecte.charged) return Response.json({ ok: false, reason: 'unknown_order' }, { status: 404 });
    // REMBOURSEMENT-PORTE-FERMEE — closed on the provider's « took nothing »: it pays for no article.
    if (collecte.abandonnee === true) return this.surPorteFermee(event, collecte);
    // verifier M1 — a genuine confirmation is written on the collection before
    // any article hears it (same read, nothing between): it can never be closed after.
    const juge = jugerConfirmationPorte(event, collecte);
    if (juge.ok && collecte.confirmee === undefined) {
      await this.state.storage.put(PORTES_KEY, {
        ...portes,
        [collecte.collectId]: { ...collecte, confirmee: { commandId: juge.commandId, collectRef: juge.collectRef } },
      });
    }
    let allDuplicate = true;
    let firstRefusal: Response | undefined;
    for (const orderId of collecte.orderIds) {
      const res = await this.post(orderId, '/entry/porte-webhook', { event, collectId: collecte.collectId });
      const body = res.json as { ok?: boolean; reason?: string; status?: string } | null;
      if (body === null || body.ok !== true) {
        firstRefusal ??= Response.json({ ok: false, reason: body?.reason ?? 'unknown_order' }, { status: body === null ? 503 : res.status });
        continue;
      }
      if (body.status !== 'duplicate') allDuplicate = false;
    }
    if (firstRefusal !== undefined) return firstRefusal;
    return Response.json({ ok: true, status: allDuplicate ? 'duplicate' : 'applied', doorLeg: 'paid' });
  }

  /* ─────────── REMBOURSEMENT-PORTE-FERMEE — a closed door payment, confirmed after all ─────────── */

  /**
   * The provider confirms a door payment it had said took nothing (founder,
   * 2026-09-23: « A »). Its articles were freed and she paid again for what
   * she keeps, so it is handed to NO article: judged here against the
   * collection's record, recorded with its refund key in the same write, and
   * the alarm asks the provider to give all of it back.
   */
  private async surPorteFermee(event: unknown, collecte: PorteCollecte): Promise<Response> {
    const juge = jugerConfirmationPorte(event, collecte);
    if (!juge.ok) return Response.json({ ok: false, reason: juge.reason }, { status: statusForWebhook(juge.reason) });
    const retours = (await this.state.storage.get<Record<string, RetourPorte>>(RETOURS_KEY)) ?? {};
    const deja = Object.prototype.hasOwnProperty.call(retours, collecte.collectId) ? retours[collecte.collectId] : undefined;
    if (deja !== undefined) {
      // One key takes money once: the same collection again is a redelivery; another one under it contradicts it.
      if (deja.collectRef !== juge.collectRef) return Response.json({ ok: false, reason: 'conflicting_escrow_for_order' }, { status: 409 });
      if (deja.etat === 'a_demander') await this.armer(Date.now());
      return Response.json({ ok: true, status: 'duplicate', doorLeg: 'closed' });
    }
    const retour: RetourPorte = {
      collectId: collecte.collectId,
      orderIds: collecte.orderIds,
      ligne: collecte.renduPar ?? collecte.orderIds[0]!,
      correlationId: collecte.correlationId,
      total: collecte.total,
      collectRef: juge.collectRef,
      fee: juge.fee,
      confirmation: juge.commandId,
      recueLe: new Date().toISOString(),
      refundKey: mintRefundKey(),
      etat: 'a_demander',
      essais: 0,
    };
    await this.state.storage.put(RETOURS_KEY, { ...retours, [collecte.collectId]: retour });
    await this.armer(Date.now());
    return Response.json({ ok: true, status: 'applied', doorLeg: 'closed' });
  }

  /** One record rewritten from storage as it stands NOW — a webhook may have landed while the provider was asked. */
  private async majRetour(collectId: string, f: (r: RetourPorte) => RetourPorte): Promise<RetourPorte | undefined> {
    const retours = (await this.state.storage.get<Record<string, RetourPorte>>(RETOURS_KEY)) ?? {};
    const r = retours[collectId];
    if (r === undefined) return undefined;
    const next = f(r);
    await this.state.storage.put(RETOURS_KEY, { ...retours, [collectId]: next });
    return next;
  }

  private stuckTtlMs(): number {
    const raw = Number(this.env.STUCK_SAGA_TTL_MS ?? '');
    return Number.isSafeInteger(raw) && raw > 0 ? raw : STUCK_SAGA_TTL_MS;
  }

  /**
   * ASK THE PROVIDER, under the refund's stored key, as an order's refund is
   * asked (REMBOURSEMENT-1): the attempt counted before the call, accepted is
   * `demande` and not refunded, a timeout asked again under the same key, a
   * refusal by name recorded — then THE STUCK WATCH: asked and never confirmed
   * past the TTL, the founder's row says so. Returns when the alarm is next owed.
   */
  private async retours(): Promise<number | undefined> {
    const retours = (await this.state.storage.get<Record<string, RetourPorte>>(RETOURS_KEY)) ?? {};
    let prochain: number | undefined;
    const plusTot = (t: number) => {
      prochain = prochain === undefined ? t : Math.min(prochain, t);
    };
    for (const collectId of Object.keys(retours).sort()) {
      let r: RetourPorte | undefined = retours[collectId]!;
      if (r.etat === 'a_demander' && r.rembourse === undefined) {
        const tous = (await this.state.storage.get<Record<string, RetourPorte>>(RETOURS_KEY)) ?? {};
        const dejaDemandes = Object.values(tous).reduce((somme, x) => somme + x.essais, 0);
        const demandeLe = r.demandeLe ?? new Date().toISOString();
        r = await this.majRetour(collectId, (x) => ({ ...x, essais: x.essais + 1, demandeLe }));
        if (r === undefined) continue;
        const reponse = await sandboxPaymentProvider(readSandboxBehavior(this.env.PAYMENT_SANDBOX_BEHAVIOR), 0, dejaDemandes).initiateRefund({
          orderId: r.collectId,
          refundKey: r.refundKey,
          collectRef: r.collectRef,
          amount: r.total,
          correlationId: r.correlationId,
          requestedAtIso: new Date().toISOString(),
          legType: 'door',
        });
        if (reponse.accepted) {
          r = await this.majRetour(collectId, (x) => ({ ...x, etat: 'demande', refundRef: reponse.refundRef }));
        } else if (reponse.reason === 'timeout') {
          plusTot(Date.now() + Math.min(3_600_000, 60_000 * 2 ** Math.min(r.essais, 6)));
          await this.nonLivre(RETOURS_KEY, r.essais, { reason: 'timeout' });
        } else {
          r = await this.majRetour(collectId, (x) => ({ ...x, etat: 'refuse', motifRefus: reponse.reason }));
          if (r !== undefined) await this.nonLivre(RETOURS_KEY, r.essais, { reason: 'refused' });
        }
        if (r === undefined) continue;
      }
      if (r.rembourse === undefined && r.etat !== 'refuse' && r.demandeLe !== undefined && r.alerteLe === undefined) {
        const du = Date.parse(r.demandeLe) + this.stuckTtlMs() + 1;
        if (Date.now() >= du) await this.majRetour(collectId, (x) => ({ ...x, alerteLe: new Date().toISOString() }));
        else plusTot(du);
      }
    }
    return prochain;
  }

  /**
   * THE PROVIDER'S REFUND TRUTH for a closed payment, judged against the refund
   * it was asked for: its key, the collection, the whole sum, a « refunded »
   * status. Recorded once; a redelivery is absorbed.
   */
  private async onRetourEvent(event: unknown): Promise<Response> {
    const probe = PlatformEventSchema.safeParse(event);
    if (!probe.success) return Response.json({ ok: false, reason: 'not_a_platform_event' }, { status: 400 });
    const ref = (probe.data.payload as Record<string, unknown>)['order_id'];
    const retours = (await this.state.storage.get<Record<string, RetourPorte>>(RETOURS_KEY)) ?? {};
    const r = typeof ref === 'string' && Object.prototype.hasOwnProperty.call(retours, ref) ? retours[ref] : undefined;
    if (r === undefined) return Response.json({ ok: false, reason: 'unknown_order' }, { status: 404 });
    const juge = jugerRemboursementPorte(event, r);
    if (!juge.ok) return Response.json({ ok: false, reason: juge.reason }, { status: statusForWebhook(juge.reason) });
    if (r.rembourse !== undefined) return Response.json({ ok: true, status: 'duplicate', state: 'refunded' });
    await this.majRetour(r.collectId, (x) => ({ ...x, rembourse: { confirmation: juge.commandId, fee: juge.fee, recuLe: new Date().toISOString() } }));
    await this.reveillerArticles(r.orderIds);
    return Response.json({ ok: true, status: 'applied', state: 'refunded' });
  }

  /* ──────────────────────────────── the read ────────────────────────────────── */

  private vueDe(group: StoredGroup, articles: readonly BuyerOrderView[]) {
    return toBuyerGroupView({
      groupId: group.groupId,
      paymentMode: group.paymentMode,
      total: group.total,
      dueTotal: group.dueTotal,
      deliveryTotal: group.deliveryTotal,
      articles,
      ...(group.colis !== undefined ? { colis: group.colis } : {}),
    });
  }

  private async view() {
    const group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
    if (group === undefined) return undefined;
    const articles: BuyerOrderView[] = [];
    for (const part of group.parts) {
      const res = await this.order(part.orderId).fetch(new Request('https://do/entry')).catch(() => null);
      const body = res === null ? null : ((await res.json().catch(() => null)) as { ok?: boolean; view?: BuyerOrderView } | null);
      // An article not born yet (a refused first attempt) is honestly absent.
      if (body?.ok === true && body.view !== undefined) articles.push(body.view);
    }
    if (articles.length === 0) return undefined;
    return this.vueDe(group, articles);
  }

  /**
   * PANIER-PRIVE-1 — is this one of the payment's own buyer tokens? Each
   * order compares it against its own token in constant time (a decoy when it
   * holds none), and EVERY order is asked, whichever one it is: neither the
   * answer nor the time it takes says which article matched. An unknown
   * payment still runs one compare.
   */
  private async estSienne(jeton: string): Promise<boolean> {
    const group = await this.state.storage.get<StoredGroup>(GROUP_KEY);
    if (group === undefined) {
      await timingSafeEqual(jeton, 'jeton-absent-decoy');
      return false;
    }
    const reponses = await Promise.all(group.parts.map((p) => this.post(p.orderId, '/entry/vue-acheteuse', { jeton })));
    return reponses.some((r) => r.status === 200 && r.json?.['ok'] === true);
  }
}

function memesParts(a: readonly GroupPart[], b: readonly GroupPart[]): boolean {
  return a.length === b.length && a.every((p, i) => p.orderId === b[i]?.orderId && p.amount === b[i]?.amount && p.due === b[i]?.due);
}

/* ═══════════════════════════ the buyer's three doors ═══════════════════════════ */

/** The wire vocabulary of a grouped payment. No amount field, and no liste: a gift is paid on its own. */
const GROUP_FIELDS = ['quoteIds', 'holderRef', 'commandId', 'contact'];
const PRICE_FIELDS = ['quoteIds'];
/** COLIS-FOURNISSEUR-1 — the package door's vocabulary: which package, which articles she keeps. No amount. */
const PORTE_FIELDS = ['packageId', 'orderIds', 'holderRef', 'commandId'];

interface RouterEnv {
  readonly CHECKOUT: DurableObjectNamespace;
  readonly PAYMENT_GROUP: DurableObjectNamespace;
  readonly LADDER?: DurableObjectNamespace;
}

const badRequest = (error: string, field?: string): Response =>
  Response.json(field === undefined ? { error } : { error, field }, { status: 400 });
const refuse = (reason: string, quoteId?: string): Response =>
  Response.json(quoteId === undefined ? { error: reason } : { error: reason, quoteId }, { status: statusForRefusal(reason) });

function readQuoteIds(value: unknown): string[] | Response {
  if (!Array.isArray(value) || value.length < GROUP_MIN || value.length > GROUP_MAX) return badRequest('bad_field', 'quoteIds');
  const ids: string[] = [];
  for (const id of value as unknown[]) {
    if (!bounded(id, 191) || !ID_ALPHABET.test(id)) return badRequest('bad_field', 'quoteIds');
    ids.push(id);
  }
  if (new Set(ids).size !== ids.length) return badRequest('bad_field', 'quoteIds');
  return ids;
}

interface QuoteBody {
  ok?: boolean;
  reason?: string;
  canonicalBytes?: string;
  fulfillment?: { zoneTo?: unknown; productVersionId?: unknown } | null;
  quote?: { paymentMode?: unknown; deliveryFee?: unknown };
  /** COLIS-FOURNISSEUR-1 — the package the quote was priced in, when it was. */
  colis?: { pids?: unknown; packageFee?: unknown };
}

/** COLIS-FOURNISSEUR-1 — what one article's record says about its package, read strictly. */
function colisEntryDe(quoteId: string, lu: QuoteBody, deliveryFee: number): ColisEntry {
  const pid = lu.fulfillment?.productVersionId;
  const c = lu.colis;
  const lisible =
    c !== undefined &&
    Array.isArray(c.pids) &&
    c.pids.every((x) => typeof x === 'string' && x !== '') &&
    typeof c.packageFee === 'number';
  return {
    quoteId,
    orderId: orderIdForQuote(quoteId),
    pid: typeof pid === 'string' && pid !== '' ? pid : undefined,
    deliveryFee,
    // A record that is there but unreadable is a package nobody can check:
    // it is kept as one (so it can only refuse), never read as « alone ».
    colis: c === undefined ? undefined : lisible ? { pids: c.pids as string[], packageFee: c.packageFee as number } : { pids: [], packageFee: -1 },
  };
}

/** The packages of a payment, with their derived ids — or the one refusal. */
async function colisDuPanier(entries: readonly ColisEntry[]): Promise<{ colis: ColisDuGroupe[]; livraisons: number } | null> {
  const decided = decideColis(entries);
  if (!decided.ok) return null;
  const colis: ColisDuGroupe[] = [];
  for (const c of decided.colis) colis.push({ packageId: await colisIdFor(c.quoteIds), orderIds: [...c.orderIds] });
  return { colis, livraisons: decided.livraisons };
}

function colisDe(group: StoredGroup, orderId: string): ColisDuGroupe | undefined {
  return group.colis?.find((c) => c.orderIds.includes(orderId));
}

async function lireQuote(env: RouterEnv, quoteId: string): Promise<QuoteBody | null> {
  const res = await env.CHECKOUT.get(env.CHECKOUT.idFromName(quoteId)).fetch(new Request('https://do/entry'));
  return (await res.json().catch(() => null)) as QuoteBody | null;
}

/**
 * Router — the grouped payment's public surface (PAYER-TOUT-1):
 *   POST /checkout/group/price   the panier's one total, stated by the server
 *   POST /checkout/group         pay the panier in one collection
 *   GET  /checkout/group/:id     the payment and each of its orders, as they stand
 * No amount can arrive (allowlists with no money field). The read answers her
 * alone: only a bearer that is one of the payment's own orders' buyer tokens
 * (PANIER-PRIVE-1, her order view's rule). And, reached only behind the
 * webhook secret at the composition root:
 *   GET  /checkout/webhook/group/:id   the founder's sandbox tool's read
 */
export const groupRouter = {
  async fetch(request: Request, env: RouterEnv): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (request.method === 'POST' && pathname === '/checkout/group/price') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return badRequest('malformed');
      for (const key of Object.keys(body)) if (!PRICE_FIELDS.includes(key)) return badRequest('unknown_field', key);
      const ids = readQuoteIds(body['quoteIds']);
      if (ids instanceof Response) return ids;
      const entries: GroupEntry[] = [];
      const colisEntries: ColisEntry[] = [];
      for (const quoteId of ids) {
        const lu = await lireQuote(env, quoteId);
        if (lu === null || lu.ok !== true || typeof lu.canonicalBytes !== 'string') {
          return refuse(lu?.reason === 'not_found' || lu === null ? 'quote_unknown' : (lu.reason ?? 'quote_unknown'), quoteId);
        }
        const parsed = QuoteSchema.safeParse(JSON.parse(lu.canonicalBytes));
        if (!parsed.success) return refuse('quote_unknown', quoteId);
        const q = parsed.data;
        const zone = lu.fulfillment?.zoneTo;
        entries.push({
          quoteId,
          orderId: orderIdForQuote(quoteId),
          paymentMode: q.paymentMode,
          attributionResellerId: q.attributionResellerId,
          zoneTo: typeof zone === 'string' && zone !== '' ? zone : undefined,
          amountPaidAtCheckout: q.amountPaidAtCheckout,
          amountDueAtDelivery: q.amountDueAtDelivery,
          deliveryFee: q.deliveryFee,
          productSubtotal: q.productSubtotal,
        });
        colisEntries.push(colisEntryDe(quoteId, lu, q.deliveryFee));
      }
      const decided = decideGroupParts(entries);
      if (!decided.ok) return refuse(decided.reason);
      const colis = await colisDuPanier(colisEntries);
      if (colis === null) return refuse('colis_incomplet');
      return Response.json(
        {
          paymentMode: decided.paymentMode,
          articles: decided.parts.length,
          // COLIS-FOURNISSEUR-1 — how many deliveries she pays for: one per
          // package, one per article travelling alone.
          livraisons: colis.livraisons,
          amountPaidAtCheckout: decided.total,
          amountDueAtDelivery: decided.dueTotal,
          deliveryTotal: decided.deliveryTotal,
          productTotal: decided.productTotal,
        },
        { status: 200 },
      );
    }

    if (request.method === 'POST' && pathname === '/checkout/group') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return badRequest('malformed');
      for (const key of Object.keys(body)) if (!GROUP_FIELDS.includes(key)) return badRequest('unknown_field', key);
      const ids = readQuoteIds(body['quoteIds']);
      if (ids instanceof Response) return ids;
      if (!bounded(body['holderRef'], 128)) return badRequest('bad_field', 'holderRef');
      if (!bounded(body['commandId'], 128) || !ID_ALPHABET.test(body['commandId'])) return badRequest('bad_field', 'commandId');
      let contact: BuyerContact | null = null;
      let audioB64: string | undefined;
      if (body['contact'] !== undefined && body['contact'] !== null) {
        const wire = readBuyerContactWire(body['contact']);
        if (wire === null) return badRequest('bad_field', 'contact');
        contact = wire.contact;
        audioB64 = wire.audioB64;
      }

      // Each quote's OWN bytes, server-side. An expired quote travels without
      // bytes: only the replay road can succeed on it (COMMANDE-REJOUER-1).
      const quotes: QuoteRead[] = [];
      const colisEntries: ColisEntry[] = [];
      let doorMode = false;
      let uneExpiree = false;
      for (const quoteId of ids) {
        const lu = await lireQuote(env, quoteId);
        if (lu === null) return refuse('quote_unknown', quoteId);
        const expiree = lu.ok !== true && lu.reason === 'expired';
        if (!expiree && (lu.ok !== true || typeof lu.canonicalBytes !== 'string')) {
          return refuse(lu.reason === 'not_found' ? 'quote_unknown' : (lu.reason ?? 'quote_unknown'), quoteId);
        }
        if (lu.quote?.paymentMode === DOOR_MODE) doorMode = true;
        if (expiree) uneExpiree = true;
        colisEntries.push(colisEntryDe(quoteId, lu, typeof lu.quote?.deliveryFee === 'number' ? lu.quote.deliveryFee : -1));
        quotes.push({
          quoteId,
          ...(expiree ? {} : { quoteBytes: lu.canonicalBytes as string }),
          fulfillment: lu.fulfillment ?? null,
        });
      }
      // A door panier needs her phone. Her §6.4 rung is read by the group's own
      // pay, once every quote's holder is proven (COMPTES-PORTE-1).
      if (doorMode) {
        if (contact === null) return refuse('contact_required_for_door');
      }

      // COLIS-FOURNISSEUR-1 — a package is paid whole or not at all. Judged
      // on live quotes only: an expired one carries no record to judge, and
      // only the replay road can succeed on it — over a group whose packages
      // were frozen at its birth (a new group on an expired quote is refused
      // by the order's own check).
      const colis = uneExpiree ? { colis: [] as ColisDuGroupe[], livraisons: 0 } : await colisDuPanier(colisEntries);
      if (colis === null) return refuse('colis_incomplet');

      const groupId = await groupIdFor(ids);
      const res = await env.PAYMENT_GROUP.get(env.PAYMENT_GROUP.idFromName(groupId)).fetch(
        new Request('https://do/entry/pay', {
          method: 'POST',
          body: JSON.stringify({
            groupId,
            quotes,
            holderRef: body['holderRef'],
            commandId: body['commandId'],
            contact,
            ...(doorMode && contact !== null ? { telephonePorte: contact.phone } : {}),
            ...(contact !== null && audioB64 !== undefined ? { audioB64 } : {}),
            ...(colis.colis.length > 0 ? { colis: colis.colis } : {}),
          }),
        }),
      );
      const decided = (await res.json().catch(() => null)) as
        | { ok?: boolean; reason?: string; quoteId?: string; view?: Record<string, unknown>; commandes?: unknown; noteVocale?: unknown }
        | null;
      if (decided === null) return refuse('paiement_occupe');
      if (decided.ok !== true || decided.view === undefined) {
        return refuse(decided.reason ?? 'refused', typeof decided.quoteId === 'string' ? decided.quoteId : undefined);
      }
      // THE BOUNDARY: the group's view (each order's own projection inside),
      // plus the create-only facts — her read token per order, her note's fate.
      return Response.json(
        {
          ...decided.view,
          commandes: decided.commandes,
          ...(decided.noteVocale === 'gardee' || decided.noteVocale === 'perdue' ? { noteVocale: decided.noteVocale } : {}),
        },
        { status: 200 },
      );
    }

    /**
     * COLIS-FOURNISSEUR-1 — ONE payment at the door for the articles she
     * keeps from one package (decision d). Public on the single door's exact
     * terms: no amount can arrive (an allowlist of ids), none can leave but
     * each article's own projection, and it cannot declare money received —
     * it asks the provider once; only the secret-gated door webhook confirms.
     */
    const porte = /^\/checkout\/group\/([^/]+)\/porte$/.exec(pathname);
    if (porte && request.method === 'POST') {
      const groupId = decodeId(porte[1]!);
      if (groupId === undefined || !ID_ALPHABET.test(groupId) || !isGroupId(groupId)) return badRequest('bad_field', 'groupId');
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return badRequest('malformed');
      for (const key of Object.keys(body)) if (!PORTE_FIELDS.includes(key)) return badRequest('unknown_field', key);
      if (!bounded(body['packageId'], 191) || !ID_ALPHABET.test(body['packageId'])) return badRequest('bad_field', 'packageId');
      const ids = body['orderIds'];
      if (
        !Array.isArray(ids) || ids.length === 0 || ids.length > GROUP_MAX ||
        !ids.every((id) => bounded(id, 191) && ID_ALPHABET.test(id)) || new Set(ids).size !== ids.length
      ) {
        return badRequest('bad_field', 'orderIds');
      }
      if (!bounded(body['holderRef'], 128)) return badRequest('bad_field', 'holderRef');
      if (!bounded(body['commandId'], 128) || !ID_ALPHABET.test(body['commandId'])) return badRequest('bad_field', 'commandId');
      const res = await env.PAYMENT_GROUP.get(env.PAYMENT_GROUP.idFromName(groupId)).fetch(
        new Request('https://do/entry/porte', {
          method: 'POST',
          body: JSON.stringify({ packageId: body['packageId'], orderIds: ids, holderRef: body['holderRef'], commandId: body['commandId'] }),
        }),
      );
      const decided = (await res.json().catch(() => null)) as { ok?: boolean; reason?: string; orderId?: unknown; view?: unknown; montant?: unknown } | null;
      if (decided === null) return refuse('paiement_occupe');
      if (decided.ok !== true || !Array.isArray(decided.view)) {
        const reason = decided.reason ?? 'refused';
        return Response.json(
          typeof decided.orderId === 'string' ? { error: reason, orderId: decided.orderId } : { error: reason },
          { status: statusForRefusal(reason) },
        );
      }
      // Each kept article's own projection, as it stands (« accepted is not
      // paid »), and the one amount the operator will ask her for.
      return Response.json({ articles: decided.view, montant: decided.montant }, { status: 200 });
    }

    /**
     * PANIER-PRIVE-1 — HER PAYMENT'S VIEW. PUBLIC PATH, PRIVATE ANSWER, her
     * order view's exact rule: the answer exists only for the bearer of one
     * of this payment's own orders' buyer tokens, and every refusal is the
     * same `{ok:false}` 404, decided inside the object. Stamped never-cache:
     * what she paid must not survive in any intermediary.
     */
    const byId = /^\/checkout\/group\/([^/]+)$/.exec(pathname);
    if (byId && request.method === 'GET') {
      const groupId = decodeId(byId[1]!);
      // A segment that is not an id says nothing about any payment: the named 400 it always was.
      if (groupId === undefined || !ID_ALPHABET.test(groupId) || !isGroupId(groupId)) return badRequest('bad_field', 'groupId');
      const auth = request.headers.get('Authorization') ?? '';
      const jeton = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : '';
      if (jeton === '') return Response.json({ ok: false }, { status: 404 });
      const res = await env.PAYMENT_GROUP.get(env.PAYMENT_GROUP.idFromName(groupId)).fetch(
        new Request('https://do/entry/vue-acheteuse', { method: 'POST', body: JSON.stringify({ jeton }) }),
      );
      const body = (await res.json().catch(() => null)) as { ok?: boolean; view?: unknown } | null;
      if (body?.ok !== true || body.view === undefined) return Response.json({ ok: false }, { status: 404 });
      const answer = Response.json(body.view, { status: 200 });
      answer.headers.set('Cache-Control', 'private, no-store');
      return answer;
    }

    /**
     * PANIER-PRIVE-1 — the founder's sandbox tool's read of the payment it
     * confirms, behind the webhook secret (checked at the composition root,
     * like its order read). An ALLOWLIST of the two facts the tool checks: a
     * field added to the payment's view later stays out of it.
     * PORTE-D-ESSAI-1 — a package's door collection is read from its group's
     * object: where it stands and the one sum asked for.
     */
    const outil = /^\/checkout\/webhook\/group\/([^/]+)$/.exec(pathname);
    if (outil && request.method === 'GET') {
      const groupId = decodeId(outil[1]!);
      if (groupId === undefined || !ID_ALPHABET.test(groupId) || !isGroupId(groupId)) return badRequest('bad_field', 'groupId');
      const collecte = PORTE_ID.exec(groupId);
      if (collecte !== null) {
        const res = await env.PAYMENT_GROUP.get(env.PAYMENT_GROUP.idFromName(collecte[1]!)).fetch(
          new Request(`https://do/entry/porte-faits?collecte=${encodeURIComponent(groupId)}`),
        );
        const lu = (await res.json().catch(() => null)) as { ok?: boolean; doorLeg?: unknown; amountDueAtDelivery?: unknown } | null;
        if (lu?.ok !== true) return Response.json({ ok: false }, { status: 404 });
        return Response.json({ doorLeg: lu.doorLeg, amountDueAtDelivery: lu.amountDueAtDelivery }, { status: 200 });
      }
      const res = await env.PAYMENT_GROUP.get(env.PAYMENT_GROUP.idFromName(groupId)).fetch(new Request('https://do/entry'));
      const body = (await res.json().catch(() => null)) as { ok?: boolean; view?: Record<string, unknown> } | null;
      if (body?.ok !== true || body.view === undefined) return Response.json({ ok: false }, { status: 404 });
      const faits: Record<string, unknown> = {};
      for (const cle of ['state', 'amountPaidAtCheckout'] as const) {
        if (body.view[cle] !== undefined) faits[cle] = body.view[cle];
      }
      return Response.json(faits, { status: 200 });
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  },
};

