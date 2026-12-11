/**
 * BC-1a — THE DISPATCH INDEX (founder-approved proposal, 2026-08-02): the one
 * list « which orders exist, newest first » that lets the founder's dispatch
 * view fan out to each order's own object. It exists because Durable Object
 * namespaces cannot enumerate: without a registry, a confirmed order with a
 * buyer's contact on it would be an object nobody can find.
 *
 * WHAT IT HOLDS — IDS AND CLOCKS, NOTHING ELSE. No contact, no state, no
 * money: those live on each OrderDO and are read through its own internal
 * dispatch projection at read time, so this index can never serve stale
 * contact or a stale state, and a leak of this object alone leaks a list of
 * opaque order ids.
 *
 * WRITE DISCIPLINE (journalled residue, stated not hidden): registration is
 * BEST-EFFORT from the composition root at TWO independent moments — after a
 * 200 order create, and again (idempotently) after a 200 payment webhook — so
 * a row is lost only if both writes fail. There is no outbox here: a missed
 * row means the dispatch list misses one order until any later webhook for it
 * lands, while the order itself, its money path, and the Boutik+ preparation
 * board are all untouched.
 *
 * FIRST-WINS on orderId: a replay never moves `firstSeenAt`, so the list's
 * order is stable under at-least-once registration.
 */

import { provenance } from '@shop-plus/observability';
import { estRestauration, restauration } from './restauration.js';
import { estRemise, remise } from './remise-a-zero.js';
import { journalService, nomErreur } from './order-do.js';

export const DISPATCH_INDEX_NAME = 'dispatch-orders';
/**
 * DISPATCH-PAGES-1 — the dispatch/gains page size AND its hard ceiling. One
 * request spends 1 subrequest on the index list plus one per row; the platform
 * budget is 50 per request on the plan this deploys to, so 40 rows leaves real
 * margin for the CORS answer and any retry the runtime makes. A caller may ask
 * for LESS, never more — a bigger page is the exact 500 this slice removes.
 */
export const PAGE_DISPATCH = 40;
const ROW_PREFIX = 'dispatch:';
/**
 * LISTES-PAGES-1 — the same row again, under a key in the list's own order:
 * `parDate:{firstSeenAt}|{orderId}`. `firstSeenAt` is always a 24-character
 * UTC instant and order ids are ASCII, so the stored key order IS the total
 * order (`firstSeenAt`, then `orderId`), and a page is one bounded read back
 * from the cursor instead of a sort of every row the index has ever held.
 */
const DATE_PREFIX = 'parDate:';
/** The length of every `firstSeenAt` this index writes (`toISOString`, years 0000–9999). */
const HORLOGE = 24;
/** The receipt of the one-time indexing of the rows stored by id only, before the date key existed. */
const RECU_RANGEMENT = 'rangement:parDate';
/** 127 rows and the receipt: one put of 128 keys, the most one storage write accepts. */
const LOT_RANGEMENT = 127;

interface DispatchRow {
  readonly orderId: string;
  readonly firstSeenAt: string;
}

interface RecuRangement {
  /** The last id key indexed; the next batch starts after it. */
  readonly curseur?: string;
  readonly lignes: number;
  readonly fin?: string;
}

/**
 * ADRESSE-30-JOURS — THE WALK THAT WAKES EVERY ORDER ONCE. An order stored
 * before her details had an end on record has no alarm of its own once it is
 * over, and nothing else would ever wake it. So the index walks its own book,
 * oldest first, PAGE_DISPATCH orders per wake (one subrequest each, the same
 * bound the founder's pages spend), and asks each order to arm its own erase
 * alarm. The record says where it stands: the last date key reached, how many
 * orders, in how many wakes, and when it reached the end of the book — after
 * which it never runs again (an order added since arms itself when it ends)
 * until another release runs: a release that did not finish the walk itself
 * walks the book again, so an order an older release left un-armed after a
 * rollback is reached by the next release forward (MARCHE_VERSION).
 */
const MARCHE = 'reveil-adresses';
/** The release that last reached the end of the book; older releases ignore it. */
const MARCHE_VERSION = 'reveil-adresses-version';

/**
 * The keys this book writes by itself when it wakes, never an order: the
 * tidy receipt and the address walk's progress. The fresh-start door's
 * `lire` counts them apart (an emptied book woken by any read writes them).
 */
export function estEntretienDispatch(cle: string): boolean {
  return cle === RECU_RANGEMENT || cle === MARCHE || cle === MARCHE_VERSION;
}

interface Marche {
  readonly curseur?: string;
  readonly lignes: number;
  readonly passages: number;
  readonly fin?: string;
}

const cleDate = (r: DispatchRow): string => `${DATE_PREFIX}${r.firstSeenAt}|${r.orderId}`;

/**
 * The first key NOT on the page that follows `apres`: the rows strictly after
 * it in the list's order are exactly the date keys below it. A clock of
 * another length names no stored row; it compares the way the page function
 * before this slice compared it (`firstSeenAt < seen`) — against the clocks
 * themselves when shorter, against every row on its first 24 characters when longer.
 */
function borneApres(apres: { seen: string; id: string }): string {
  if (apres.seen.length === HORLOGE) return `${DATE_PREFIX}${apres.seen}|${apres.id}`;
  if (apres.seen.length < HORLOGE) return `${DATE_PREFIX}${apres.seen}`;
  return `${DATE_PREFIX}${apres.seen.slice(0, HORLOGE)}}`;
}

/**
 * LISTES-PAGES-1 — index ONCE the rows stored by id only. Each batch writes
 * its date keys and the receipt in one put, so a wake that stops between
 * batches resumes after the last batch written, and a batch written twice
 * writes the same keys with the same values.
 */
async function rangerUneFois(storage: DurableObjectStorage): Promise<void> {
  let recu = (await storage.get<RecuRangement>(RECU_RANGEMENT)) ?? { lignes: 0 };
  while (recu.fin === undefined) {
    const lot = await storage.list<DispatchRow>({
      prefix: ROW_PREFIX,
      limit: LOT_RANGEMENT,
      ...(recu.curseur !== undefined ? { startAfter: recu.curseur } : {}),
    });
    const cles = [...lot.keys()];
    const curseur = cles.length > 0 ? cles[cles.length - 1] : recu.curseur;
    recu = {
      lignes: recu.lignes + cles.length,
      ...(curseur !== undefined ? { curseur } : {}),
      ...(cles.length < LOT_RANGEMENT ? { fin: new Date().toISOString() } : {}),
    };
    const entrees: Record<string, unknown> = { [RECU_RANGEMENT]: recu };
    for (const r of lot.values()) entrees[cleDate(r)] = { orderId: r.orderId, firstSeenAt: r.firstSeenAt } satisfies DispatchRow;
    await storage.put(entrees);
  }
}

export class DispatchIndexDO {
  /** The rows stored by id only are indexed on this instance's first request that is not a restore call. */
  private range = false;

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: { readonly ORDER?: DurableObjectNamespace } = {},
  ) {}

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    if (estRemise(request)) return remise(request, this.state);
    if (!this.range) {
      await this.state.blockConcurrencyWhile(async () => {
        await rangerUneFois(this.state.storage);
        // ADRESSE-30-JOURS — the walk starts here, on every instance, until this release has reached the end of the book.
        if ((await this.aMarcher()) && (await this.state.storage.getAlarm()) === null) {
          await this.state.storage.setAlarm(Date.now()).catch((e) => this.rearmeEchoue(e));
        }
        this.range = true;
      });
    }
    const { pathname } = new URL(request.url);

    if (request.method === 'POST' && pathname === '/register') {
      const body = (await request.json().catch(() => null)) as { orderId?: unknown } | null;
      const orderId = body?.orderId;
      if (typeof orderId !== 'string' || orderId === '' || orderId.length > 191) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const key = `${ROW_PREFIX}${orderId}`;
      const existing = await this.state.storage.get<DispatchRow>(key);
      if (existing !== undefined) return Response.json({ ok: true, status: 'already_registered' });
      const row = { orderId, firstSeenAt: new Date().toISOString() } satisfies DispatchRow;
      // Both keys in one write: the row is never on one and missing from the other.
      await this.state.storage.put({ [key]: row, [cleDate(row)]: row });
      return Response.json({ ok: true, status: 'registered' });
    }

    /**
     * The list — ids and first-seen clocks only, newest first.
     *
     * DISPATCH-PAGES-1 (AUDIT-SHOP-1 slice b): PAGED on request. The index
     * itself is one object's storage — listing it costs no subrequest — but
     * every caller of this list fans out ONE subrequest per row to the
     * order's own DO, and the platform caps subrequests per request. So a
     * caller asks for a page: `?limit=` rows after `?cursor=` (the `next`
     * a previous page answered, echoed verbatim). LISTES-PAGES-1: a read with
     * NO limit is refused by name — it would be the whole book, and every
     * caller asks for a page.
     *
     * THE ORDER IS TOTAL — `firstSeenAt` desc, then `orderId` desc — because
     * a cursor over a sort with ties is a cursor that can skip or repeat rows
     * whose clocks collide. And the cursor is a COMPARISON, not an index:
     * rows registered while the founder pages land BEFORE his cursor (newer)
     * and are simply absent from this sweep — no row he is walking ever
     * shifts, duplicates, or disappears.
     *
     * LISTES-PAGES-1 — the page is READ in that order from the date keys,
     * limit + 1 rows back from the cursor, never sorted from every row; the
     * answer and its `next` text are the ones the sort gave. `X-Lignes-Lues`
     * says how many rows the read returned — on this internal answer only.
     */
    if (request.method === 'GET' && pathname === '/list') {
      const params = new URL(request.url).searchParams;
      const limitRaw = params.get('limit');
      const limit = limitRaw === null ? NaN : Number(limitRaw);
      if (!Number.isInteger(limit) || limit < 1) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const cursorRaw = params.get('cursor');
      let apres: { seen: string; id: string } | undefined;
      if (cursorRaw !== null) {
        const sep = cursorRaw.indexOf('|');
        if (sep < 0) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
        try {
          apres = { seen: decodeURIComponent(cursorRaw.slice(0, sep)), id: decodeURIComponent(cursorRaw.slice(sep + 1)) };
        } catch {
          return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
        }
      }
      const lus = await this.state.storage.list<DispatchRow>({
        start: DATE_PREFIX,
        end: apres === undefined ? `${DATE_PREFIX.slice(0, -1)};` : borneApres(apres),
        reverse: true,
        limit: limit + 1,
      });
      const page = [...lus.values()].slice(0, limit);
      const dernier = page[page.length - 1];
      const next =
        lus.size > limit && dernier !== undefined
          ? `${encodeURIComponent(dernier.firstSeenAt)}|${encodeURIComponent(dernier.orderId)}`
          : undefined;
      const orders = page.map((r) => ({ orderId: r.orderId, firstSeenAt: r.firstSeenAt }));
      const answer = Response.json({ ok: true, orders, ...(next !== undefined ? { next } : {}) });
      answer.headers.set('X-Lignes-Lues', String(lus.size));
      return answer;
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  }

  /** The walk's first arm that failed is said once, by name; the next instance's first request arms it again. */
  private rearmeEchoue(e: unknown): void {
    journalService().error('alarm_rearm_failed', { index: DISPATCH_INDEX_NAME, error: nomErreur(e) });
  }

  /**
   * ADRESSE-30-JOURS — one step of the walk (see MARCHE): the next
   * PAGE_DISPATCH orders after the cursor, each asked to arm its own erase
   * alarm. An order that cannot be asked, or answers anything but a 2xx, fails
   * the wake before the cursor moves, so the platform's retry of the alarm
   * asks this step again; asking an order twice arms the same alarm. Its last
   * act, the next step's arm, throws the same way: the retry is the platform's.
   */
  /** The book still to walk: never finished, or finished by another release. */
  private async aMarcher(): Promise<boolean> {
    if ((await this.state.storage.get<Marche>(MARCHE))?.fin === undefined) return true;
    return (await this.state.storage.get<string>(MARCHE_VERSION)) !== provenance().release;
  }

  async alarm(): Promise<void> {
    const ns = this.env.ORDER;
    if (ns === undefined || !(await this.aMarcher())) return;
    const lue = await this.state.storage.get<Marche>(MARCHE);
    // Finished by another release: walked again from the start.
    const marche: Marche = lue === undefined || lue.fin !== undefined ? { lignes: 0, passages: 0 } : lue;
    const lot = await this.state.storage.list<DispatchRow>({
      prefix: DATE_PREFIX,
      limit: PAGE_DISPATCH,
      ...(marche.curseur !== undefined ? { startAfter: marche.curseur } : {}),
    });
    for (const r of lot.values()) {
      const res = await ns.get(ns.idFromName(r.orderId)).fetch(new Request('https://do/entry/adresse-reveil', { method: 'POST' }));
      if (!res.ok) throw new Error(`adresse_reveil_${res.status}`);
    }
    const cles = [...lot.keys()];
    const curseur = cles.length > 0 ? cles[cles.length - 1] : marche.curseur;
    const fini = cles.length < PAGE_DISPATCH;
    await this.state.storage.put({
      [MARCHE]: {
        ...(curseur !== undefined ? { curseur } : {}),
        lignes: marche.lignes + cles.length,
        passages: marche.passages + 1,
        ...(fini ? { fin: new Date().toISOString() } : {}),
      } satisfies Marche,
      ...(fini ? { [MARCHE_VERSION]: provenance().release } : {}),
    });
    if (!fini) await this.state.storage.setAlarm(Date.now());
  }
}
