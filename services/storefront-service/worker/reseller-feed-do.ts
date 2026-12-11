/**
 * ═══════════════════════════════════════════════════════════════════════════
 * RF-1a — THE RESELLER'S OWN FEED: her sales, her net, her door.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * FOUNDER ORDER (2026-08-02): « the reseller gets the notification and the
 * follow-up until delivery », riding the same confirmed-payment event that
 * already feeds the founder's board.
 *
 * ═══ WHY THIS NEEDS A REAL CREDENTIAL, AND WHY THAT IS NOT OPTIONAL ═══
 *
 * A reseller's id is `rs-{4 digits}` (`identity/mint.ts`) — NINE THOUSAND
 * values. A feed gated by « send me your resellerId » would therefore hand
 * any reseller every other reseller's economics after a few thousand guesses:
 * her net plus her displayed price yields the supplier's base by subtraction,
 * which is the exact leak SP-I03 and the `/listings*` gate exist to prevent.
 *
 * So the identity is never claimed by a body: the ROUTER resolves HER ACCOUNT
 * SESSION (RESELLER-ACCOUNTS-1b) to her account id, refuses a paused or
 * pending account by name, and only then asks this object for her rows by id.
 *
 * CODES-RETIRES-1 (founder ruling 2026-09-30, « Retire them ») — this object
 * used to carry its own personal-code door (`SP-` codes the founder minted by
 * hand, `/code/*`, `/codes`, `/mine`). Accounts replaced them: the reseller
 * app had no field to type one, yet a code still read her sales, one minted
 * for a paused reseller included. The doors are gone.
 *
 * CODES-EFFACES-1 (founder order 2026-09-30: « erase the old codes still
 * stored on shop+ server ») — and so are the records a past mint left:
 * `codehash:*` (the hash door) and `resellercode:*` (the founder-side pointer,
 * which kept each code IN CLEAR). The object erases them itself the first
 * time it wakes after this deploy, before it answers anything, and writes one
 * receipt (`purge:codes-retires`: when, how many) so a later wake does not
 * list again. The sale rows (`row:*`) are her index and are never touched.
 *
 * ═══ WHAT THE FEED CAN HONESTLY SAY TODAY (and what it must not) ═══
 *
 * Shop+ can prove three states about an order — waiting for the operator
 * (`payment_pending`), confirmed (`confirmed`), or failed (`payment_failed`)
 * — and THIS WIRE CARRIES ONLY THE MIDDLE ONE, because a row enters the index
 * at the confirm transition and nowhere else (verifier M9: the first draft of
 * this comment claimed all three rode here, which was never true).
 * « En préparation » lives in Boutik+'s book (acceptedAt / readyAt) and no
 * wire carries it back here; « en route », « à la porte » and « livrée »
 * belong to Séra, which does not exist yet. This object therefore reports
 * only what it can prove — the missing steps are named as missing on her
 * screen rather than invented here. Closing that gap needs a
 * return event (`package.ready.v1`), which is a canon contracts change and
 * the founder's call, not mine.
 *
 * ═══ WHAT NEVER CROSSES ═══
 * No buyer contact (BC-1a is founder-only — a reseller surface has never
 * seen a buyer's number and does not start now), no supplier identity, no
 * base price, no commission, no gross earnings. Her NET, copied from the
 * frozen Quote, is the only franc figure on this wire (SP-I04/SP-I12: net
 * first, gross-first prohibited, commission unrepresentable).
 */

import { estRestauration, restauration } from './restauration.js';
import { estRemise, remise } from './remise-a-zero.js';

export const RESELLER_FEED_NAME = 'reseller-feed';
const ROW_PREFIX = 'row:';
/** VITRINE-VRAIE-1 — one mark per delivered order (`livree:{reseller}:{order}`), and her count (`livrees:{reseller}`). */
const LIVREE_PREFIX = 'livree:';
const LIVREES_PREFIX = 'livrees:';
/**
 * VENTES-LIVREES-2 (founder « go », 2026-10-01: count every seller's older
 * deliveries once) — the receipt of the one-time catch-up. Deliveries Séra
 * validated BEFORE VITRINE-VRAIE-1 left no mark here, so her boutique read
 * « Nouvelle vendeuse » until she happened to open her sales. On its first
 * wake after this deploy the book walks EVERY sale row it holds, a batch per
 * alarm, asks each order the question her sales read asks (`/entry/reseller`
 * → `livree`), and marks what is delivered through the same one-mark-per-order
 * write — so nothing can count twice, whichever road marks first. The receipt
 * keeps the cursor (where the walk stopped) and, at the end, `fin`: a later
 * wake does nothing. An order whose answer cannot be read is counted in
 * `illisibles` and left to her sales read, which still re-marks what it sees.
 */
const RATTRAPAGE_RECU = 'rattrapage:livrees';
interface RecuRattrapage {
  readonly curseur?: string;
  readonly lignes: number;
  readonly marquees: number;
  readonly illisibles: number;
  readonly fin?: string;
}
/** Orders asked per alarm — the sales read's own fan-out bound. A test knob
 *  can only LOWER it (the `FEED_FANOUT_MAX` idiom). */
const MAX_RATTRAPAGE_LOT = 40;
function rattrapageLot(env: ResellerFeedEnv): number {
  const raw = Number(env.RATTRAPAGE_LOT);
  if (!Number.isInteger(raw) || raw < 1) return MAX_RATTRAPAGE_LOT;
  return Math.min(raw, MAX_RATTRAPAGE_LOT);
}

export interface ResellerFeedEnv {
  /** The order books the catch-up asks. Unbound ⇒ no catch-up is started. */
  readonly ORDER?: DurableObjectNamespace;
  readonly RATTRAPAGE_LOT?: string;
}

/**
 * THE ONE RULE every road that counts a « vente livrée » reads (founder's
 * ruling, safest default): a delivered sale counts unless a §6.5 hold stands
 * on it — not counted while held, counted once he clears it, never counted
 * on a violation. `lienProche` is the order's own wire field: present only
 * while a non-clear decision stands, with his ruling once there is one.
 */
export function compteCommeLivree(livree: boolean, lienProche: { readonly resolution?: unknown } | undefined): boolean {
  return livree && (lienProche === undefined || lienProche.resolution === 'clear');
}

/** ONE MARK PER ORDER; her count moves only by the marks that are new. */
async function marquerLivrees(storage: DurableObjectStorage, resellerId: string, orderIds: readonly string[]): Promise<number> {
  const qui = encodeURIComponent(resellerId);
  const cles = [...new Set(orderIds)].map((o) => `${LIVREE_PREFIX}${qui}:${o}`);
  const deja = await storage.get(cles);
  const nouvelles = cles.filter((c) => !deja.has(c));
  if (nouvelles.length > 0) {
    const compte = (await storage.get<number>(`${LIVREES_PREFIX}${qui}`)) ?? 0;
    const at = new Date().toISOString();
    const ecrire: Record<string, unknown> = { [`${LIVREES_PREFIX}${qui}`]: compte + nouvelles.length };
    for (const c of nouvelles) ecrire[c] = at;
    await storage.put(ecrire);
  }
  return nouvelles.length;
}

/** The marks of sales that no longer count; her count moves only by the marks that were there. */
async function retirerLivrees(storage: DurableObjectStorage, resellerId: string, orderIds: readonly string[]): Promise<number> {
  const qui = encodeURIComponent(resellerId);
  const cles = [...new Set(orderIds)].map((o) => `${LIVREE_PREFIX}${qui}:${o}`);
  const presentes = [...(await storage.get(cles)).keys()];
  if (presentes.length > 0) {
    const compte = (await storage.get<number>(`${LIVREES_PREFIX}${qui}`)) ?? 0;
    await storage.delete(presentes);
    await storage.put(`${LIVREES_PREFIX}${qui}`, Math.max(0, compte - presentes.length));
  }
  return presentes.length;
}

/** What the retired `SP-` mint wrote — erased, never written again. */
const RETIRED_PREFIXES = ['codehash:', 'resellercode:'] as const;
const PURGE_RECEIPT = 'purge:codes-retires';
/** The most keys one storage delete accepts. */
const DELETE_BATCH = 128;

async function effacerAnciensCodes(storage: DurableObjectStorage): Promise<void> {
  if ((await storage.get(PURGE_RECEIPT)) !== undefined) return;
  let erased = 0;
  for (const prefix of RETIRED_PREFIXES) {
    for (;;) {
      const keys = [...(await storage.list({ prefix, limit: DELETE_BATCH })).keys()];
      if (keys.length === 0) break;
      erased += await storage.delete(keys);
    }
  }
  await storage.put(PURGE_RECEIPT, { at: new Date().toISOString(), erased });
}

/**
 * LISTES-PAGES-1 — her rows again, under a key in her list's own order:
 * `vente:{reseller}:{at}|{orderId}`. `at` is always a 24-character UTC
 * instant and order ids are ASCII, so the stored key order IS her list's
 * order (newest first read backwards: `at`, then `orderId`), and one page is
 * one bounded read back from a cursor instead of a sort of every row of hers.
 */
const VENTE_PREFIX = 'vente:';
/** The length of every `at` this book writes (`toISOString`, years 0000–9999). */
const HORLOGE = 24;
/** Her page when none is asked: the sales read's own fan-out bound. */
const PAGE_VENTES = 40;
/** The receipt of the one-time indexing of the rows stored before the time key existed. */
const RECU_VENTES = 'rangement:ventes';

/**
 * The keys this feed writes by itself when it wakes, never a sale: the purge
 * receipt, the catch-up receipt and the tidy receipt. The fresh-start door's
 * `lire` counts them apart (an emptied feed woken by any call writes them).
 */
export function estEntretienFlux(cle: string): boolean {
  return cle === PURGE_RECEIPT || cle === RATTRAPAGE_RECU || cle === RECU_VENTES;
}
/** 127 rows and the receipt: one put of 128 keys, the most one storage write accepts. */
const LOT_RANGEMENT = 127;

/**
 * The time-ordered key of a row of hers (`qui` is her escaped id) — and, given
 * a cursor's clock and id, the first key past it. A clock of another length
 * names no stored row and compares the way the founder's index compares one:
 * against the clocks themselves when shorter, past every row on its first 24
 * characters when longer.
 */
function cleVente(qui: string, at: string, orderId: string): string {
  const sienne = `${VENTE_PREFIX}${qui}:`;
  if (at.length === HORLOGE) return `${sienne}${at}|${orderId}`;
  return at.length < HORLOGE ? `${sienne}${at}` : `${sienne}${at.slice(0, HORLOGE)}}`;
}

interface RecuRangement {
  /** The last `row:` key indexed; the next batch starts after it. */
  readonly curseur?: string;
  readonly lignes: number;
  readonly fin?: string;
}

/**
 * LISTES-PAGES-1 — index ONCE every row stored before the time key existed.
 * Each batch writes its time keys and the receipt in one put, so a wake that
 * stops between batches resumes after the last batch written, and a batch
 * written twice writes the same keys with the same values.
 */
async function rangerVentesUneFois(storage: DurableObjectStorage): Promise<void> {
  let recu = (await storage.get<RecuRangement>(RECU_VENTES)) ?? { lignes: 0 };
  while (recu.fin === undefined) {
    const lot = await storage.list<FeedRow>({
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
    const entrees: Record<string, unknown> = { [RECU_VENTES]: recu };
    for (const [cle, r] of lot) {
      // `row:{escaped reseller}:{order}` — the escaped id holds no `:`, so the first one is the boundary.
      const corps = cle.slice(ROW_PREFIX.length);
      entrees[cleVente(corps.slice(0, corps.indexOf(':')), r.at, r.orderId)] = { orderId: r.orderId, at: r.at } satisfies FeedRow;
    }
    await storage.put(entrees);
  }
}

/** One confirmed sale, as the INDEX holds it: ids and a clock, nothing more.
 *  Every fact the reseller reads is fetched from the order's own object at
 *  read time, so this index can never serve a stale state or a stale franc. */
interface FeedRow {
  readonly orderId: string;
  readonly at: string;
}

export class ResellerFeedDO {
  /** The rows stored before the time key are indexed on this instance's first request that is not a restore call. */
  private range = false;

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: ResellerFeedEnv,
  ) {
    // Before the first request is served (blockConcurrencyWhile holds them).
    void state.blockConcurrencyWhile(async () => {
      await effacerAnciensCodes(state.storage);
      // VENTES-LIVREES-2 — the catch-up starts on the first wake and runs by alarm, never inside a request.
      if (env.ORDER === undefined) return;
      if ((await state.storage.get<RecuRattrapage>(RATTRAPAGE_RECU))?.fin !== undefined) return;
      if ((await state.storage.getAlarm()) === null) await state.storage.setAlarm(Date.now());
    });
  }

  /** VENTES-LIVREES-2 — one batch of the catch-up, then the next alarm until every row was asked. */
  async alarm(): Promise<void> {
    const ns = this.env.ORDER;
    if (ns === undefined) return;
    const avant = (await this.state.storage.get<RecuRattrapage>(RATTRAPAGE_RECU)) ?? { lignes: 0, marquees: 0, illisibles: 0 };
    if (avant.fin !== undefined) return;
    const lot = rattrapageLot(this.env);
    const lignes = await this.state.storage.list<FeedRow>({
      prefix: ROW_PREFIX,
      limit: lot,
      ...(avant.curseur !== undefined ? { startAfter: avant.curseur } : {}),
    });
    const cles = [...lignes.keys()];
    // `row:{reseller}:{order}` ↔ `livree:{reseller}:{order}` — a row already marked is not asked again.
    const marques = await this.state.storage.get(cles.map((c) => `${LIVREE_PREFIX}${c.slice(ROW_PREFIX.length)}`));
    const parRevendeuse = new Map<string, string[]>();
    let illisibles = 0;
    for (const [cle, ligne] of lignes) {
      const corps = cle.slice(ROW_PREFIX.length);
      if (marques.has(`${LIVREE_PREFIX}${corps}`)) continue;
      try {
        // The reseller id is escaped into the key, so the first `:` is the
        // boundary; a key that does not decode counts as unreadable, never a stalled walk.
        const resellerId = decodeURIComponent(corps.slice(0, corps.indexOf(':')));
        const res = await ns.get(ns.idFromName(ligne.orderId)).fetch(
          new Request(`https://do/entry/reseller/${encodeURIComponent(resellerId)}`),
        );
        const v = (await res.json().catch(() => null)) as { ok?: unknown; exists?: unknown; livree?: unknown; lienProche?: { resolution?: unknown } } | null;
        // Read exactly as her sales read reads it: anything but an existing order of hers is unreadable.
        if (v === null || res.status >= 500 || v.ok !== true || v.exists !== true) illisibles += 1;
        else if (compteCommeLivree(v.livree === true, v.lienProche)) parRevendeuse.set(resellerId, [...(parRevendeuse.get(resellerId) ?? []), ligne.orderId]);
      } catch {
        illisibles += 1;
      }
    }
    let marquees = 0;
    for (const [resellerId, ids] of parRevendeuse) marquees += await marquerLivrees(this.state.storage, resellerId, ids);
    const fini = cles.length < lot;
    const curseur = cles.length > 0 ? cles[cles.length - 1] : avant.curseur;
    await this.state.storage.put(RATTRAPAGE_RECU, {
      lignes: avant.lignes + cles.length,
      marquees: avant.marquees + marquees,
      illisibles: avant.illisibles + illisibles,
      ...(curseur !== undefined ? { curseur } : {}),
      ...(fini ? { fin: new Date().toISOString() } : {}),
    } satisfies RecuRattrapage);
    if (!fini) await this.state.storage.setAlarm(Date.now());
  }

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    if (estRemise(request)) return remise(request, this.state);
    if (!this.range) {
      await this.state.blockConcurrencyWhile(async () => {
        await rangerVentesUneFois(this.state.storage);
        this.range = true;
      });
    }
    const { pathname } = new URL(request.url);

    /** REGISTER a confirmed sale into ITS reseller's index. Written by the
     *  OrderDO at the confirm transition — the same instant the outbox is
     *  armed — so a sale reaches her feed exactly when it becomes true, and
     *  never before. FIRST-WINS on (reseller, order): a redelivered webhook
     *  cannot move the row's clock or double it. */
    if (request.method === 'POST' && pathname === '/register') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const resellerId = body?.['resellerId'];
      const orderId = body?.['orderId'];
      if (
        typeof resellerId !== 'string' || resellerId === '' || resellerId.length > 128 ||
        typeof orderId !== 'string' || orderId === '' || orderId.length > 191
      ) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      // VERIFIER M1 — the id is ESCAPED into the key. Unescaped, the pair
      // (`rs-AAA`, `BBB:ord-x`) built the same key as (`rs-AAA:BBB`, `ord-x`),
      // so a list asked for `rs-AAA:BBB` held another reseller's row — a
      // real breach of the first lock, contained end-to-end only by the
      // order's second check. `encodeURIComponent` makes the boundary exact.
      const key = `${ROW_PREFIX}${encodeURIComponent(resellerId)}:${orderId}`;
      const existing = await this.state.storage.get<FeedRow>(key);
      if (existing !== undefined) return Response.json({ ok: true, status: 'already_registered' });
      const row = { orderId, at: new Date().toISOString() } satisfies FeedRow;
      // LISTES-PAGES-1 — the time key in the same write: the row is never on one key and missing from the other.
      await this.state.storage.put({ [key]: row, [cleVente(encodeURIComponent(resellerId), row.at, orderId)]: row });
      return Response.json({ ok: true, status: 'registered' });
    }

    /**
     * RESELLER-ACCOUNTS-1b — HER LIST, keyed by id, for callers the ROUTER
     * has already authenticated: a session resolved to this accountId
     * (accounts are minted in the rs-{4 digits} shape the feed already
     * speaks), or the founder's key-C suivi read. INTERNAL ONLY — a DO fetch
     * is reachable solely from the composition root, exactly like /register;
     * no external path leads here. Newest first.
     *
     * LISTES-PAGES-1 — ONE PAGE, never her whole list: `limit` rows (40 when
     * none is asked) after `cursor` (the `next` a previous page answered),
     * read in her list's order from the time keys — `at` desc, then `orderId`
     * desc — limit + 1 rows back from the cursor. The cursor is a COMPARISON
     * (« clock|id », each URI-escaped), the rule the founder's index uses: a
     * sale registered while she pages lands before it and nothing she is
     * walking shifts. `X-Lignes-Lues` says how many rows the read returned.
     */
    if (request.method === 'POST' && pathname === '/rows') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const resellerId = body?.['resellerId'];
      const limit = body?.['limit'] ?? PAGE_VENTES;
      const cursor = body?.['cursor'];
      if (
        typeof resellerId !== 'string' || resellerId === '' || resellerId.length > 128 ||
        typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 ||
        (cursor !== undefined && typeof cursor !== 'string')
      ) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const qui = encodeURIComponent(resellerId);
      let fin = `${VENTE_PREFIX}${qui};`;
      if (cursor !== undefined) {
        const sep = cursor.indexOf('|');
        if (sep < 0) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
        try {
          fin = cleVente(qui, decodeURIComponent(cursor.slice(0, sep)), decodeURIComponent(cursor.slice(sep + 1)));
        } catch {
          return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
        }
      }
      const lus = await this.state.storage.list<FeedRow>({ start: `${VENTE_PREFIX}${qui}:`, end: fin, reverse: true, limit: limit + 1 });
      const page = [...lus.values()].slice(0, limit);
      const dernier = page[page.length - 1];
      const next =
        lus.size > limit && dernier !== undefined ? `${encodeURIComponent(dernier.at)}|${encodeURIComponent(dernier.orderId)}` : undefined;
      const answer = Response.json({
        ok: true,
        resellerId,
        orders: page.map((r) => ({ orderId: r.orderId, at: r.at })),
        ...(next !== undefined ? { next } : {}),
      });
      answer.headers.set('X-Lignes-Lues', String(lus.size));
      return answer;
    }

    /**
     * DURCISSEMENT-SERVICE-1 (AUDIT-SHOP-2 F-28) — the SAME projection for MANY
     * ids in ONE read, for the founder's suivi: one subrequest for the whole
     * board instead of one per account, so the board's declared budget can
     * cover everything it spends. Same validation per id as `/rows`; at most
     * 50 ids (the roster's own page); an id with no row is present and EMPTY,
     * never missing — absence must never read as « unreadable » upstream.
     */
    if (request.method === 'POST' && pathname === '/rows-for-many') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const ids = body?.['resellerIds'];
      if (
        !Array.isArray(ids) || ids.length > 50 ||
        !ids.every((id) => typeof id === 'string' && id !== '' && id.length <= 128)
      ) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const rows: Record<string, { orderId: string; at: string }[]> = {};
      for (const resellerId of ids as string[]) {
        const listed = await this.state.storage.list<FeedRow>({ prefix: `${ROW_PREFIX}${encodeURIComponent(resellerId)}:` });
        rows[resellerId] = [...listed.values()]
          .sort((a, b) => (a.at < b.at ? 1 : -1))
          .map((r) => ({ orderId: r.orderId, at: r.at }));
      }
      return Response.json({ ok: true, rows });
    }

    /**
     * ═══ VITRINE-VRAIE-1 — « N VENTES LIVRÉES » (SP8) ═══
     *
     * SP8: « la réputation d'une revendeuse EST le nombre de ventes livrées »,
     * sourced from `delivery.validated.v1` through the locked
     * `Order.resellerId`. Nothing produced that number, so every boutique
     * said « Nouvelle vendeuse » for ever. The OrderDO marks an order here
     * when Séra's validation lands (and her sales read re-marks what it sees
     * delivered, which carries the orders validated before this existed).
     * ONE MARK PER ORDER, so a redelivered signal never counts twice; the
     * count moves only when a mark is new. INTERNAL ONLY, like /register.
     */
    if (request.method === 'POST' && pathname === '/livrees/marquer') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const resellerId = body?.['resellerId'];
      const orderIds = body?.['orderIds'];
      if (
        typeof resellerId !== 'string' || resellerId === '' || resellerId.length > 128 ||
        !Array.isArray(orderIds) || orderIds.length === 0 || orderIds.length > 50 ||
        !orderIds.every((o) => typeof o === 'string' && o !== '' && o.length <= 191)
      ) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const nouvelles = await marquerLivrees(this.state.storage, resellerId, orderIds as string[]);
      return Response.json({ ok: true, nouvelles });
    }

    /** The other way: a delivered sale a §6.5 hold or a violation ruling no
     *  longer lets count (`compteCommeLivree`). Same bounds, INTERNAL ONLY. */
    if (request.method === 'POST' && pathname === '/livrees/retirer') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const resellerId = body?.['resellerId'];
      const orderIds = body?.['orderIds'];
      if (
        typeof resellerId !== 'string' || resellerId === '' || resellerId.length > 128 ||
        !Array.isArray(orderIds) || orderIds.length === 0 || orderIds.length > 50 ||
        !orderIds.every((o) => typeof o === 'string' && o !== '' && o.length <= 191)
      ) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const retirees = await retirerLivrees(this.state.storage, resellerId, orderIds as string[]);
      return Response.json({ ok: true, retirees });
    }

    if (request.method === 'POST' && pathname === '/livrees') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const resellerId = body?.['resellerId'];
      if (typeof resellerId !== 'string' || resellerId === '' || resellerId.length > 128) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const compte = (await this.state.storage.get<number>(`${LIVREES_PREFIX}${encodeURIComponent(resellerId)}`)) ?? 0;
      return Response.json({ ok: true, compte });
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  }
}
