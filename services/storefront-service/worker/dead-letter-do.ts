import { estRestauration, restauration } from './restauration.js';
import { estRemise, remise } from './remise-a-zero.js';
import { DeadLetterQueue, type ParkedEntry } from '@shop-plus/commerce-core';
import type { PlatformEvent } from '@platform/contracts';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * DeadLetterDO — THE PARKED-POISON BOOK (RESERVATION-REGLE-1, AUDIT-SHOP-2 F-08).
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Contract E2 exit: « DLQ + stuck-saga detection live ». The vault's DLQ seed
 * (`DeadLetterQueue`, WO-2.3) parks a poison event with its ORIGINAL BYTES
 * preserved exactly and a `dlq.parked.v1`, so nothing the consumer refused
 * vanishes. Until this object, no deployed door called it: a webhook the
 * money route refused as poison was answered by name and its bytes were gone.
 *
 * ONE SINGLETON (`idFromName(DLQ_NAME)`) is the whole book: the webhook door
 * at the composition root hands it what it refused as POISON — a body that is
 * not JSON, not a canon PlatformEvent, names no routable order, or that the
 * order object refused as `malformed_payload` / `envelope_field_too_long` /
 * `not_a_platform_event`. VALID events the vault refuses by STATE
 * (`out_of_order`, `amount_mismatch`, `attempt_mismatch`…) are not poison and
 * are not parked; RAPPROCHEMENT-1's alerts own that class.
 *
 * WHAT IT HOLDS AND HOW MUCH: each parked entry under its own key (a Durable
 * Object value is capped at 128 KiB, so one body per key, never a list of
 * bodies), the index of ids beside them, the park events, and an honest
 * count of what the cap clipped — silence and saturation must stay
 * distinguishable (the recon sink's own law). A body past PARK_MAX_BYTES is
 * NOT kept byte-exact — the seed's law cannot be met inside one storage value
 * — so its digest, length and reason are recorded instead, under `oversize`,
 * and the answer says `kept: false`. The webhook door's own cap is 2 MiB (so
 * the vault's bounded-envelope refusal stays reachable); a real aggregator's
 * webhook is a few kilobytes, so an oversize body is an attack, not an event.
 *
 * INTERNAL WIRE ONLY: the ONE public reader is the founder's key-C road
 * `GET /checkout/dlq` at the composition root. Nothing here is money — bytes
 * the consumer REFUSED, by definition never applied to any order.
 */

export const DLQ_NAME = 'dlq';
/** One storage value holds one body; 96 KiB leaves headroom under the 128 KiB value cap. */
export const PARK_MAX_BYTES = 96 * 1024;
/**
 * The size at which a Durable Object value HOLDS a string: workerd's
 * serializer keeps a Latin-1 string at one byte per code unit and any other
 * at two — so `.length` under-measures a body with a single « ’ » in it by
 * half, and a 64K–96K-code-unit body would pass a `.length` ceiling and still
 * fail the 128 KiB `put` — swallowed, counted nowhere (verifier finding).
 * Every ceiling in the book, and the door's, measures this way.
 */
export const storedBytes = (s: string): number => (/[^\u0000-\u00ff]/.test(s) ? s.length * 2 : s.length);
const INDEX_KEY = 'parked-index';
const EVENTS_KEY = 'park-events';
const ENTRY_PREFIX = 'park:';
const PARKED_CAP = 50;

interface ParkedIndex {
  readonly ids: string[];
  readonly dropped: number;
  readonly oversize: { sha256Hex: string; bytes: number; reason: string; at: string }[];
  /**
   * RESERVATION-REGLE-2 — what the operator acknowledged: the entry leaves the
   * book, its digest and reason stay here (nothing vanishes unread). Absent
   * on an index written before this slice; read as empty.
   */
  readonly acknowledged?: { parkId: string; sha256Hex: string; reason: string; at: string }[];
  readonly acknowledgedClipped?: number;
  /** Everything ever KEPT, so ids keep counting past acknowledged entries; absent before this slice ⇒ `ids.length`. */
  readonly parkedTotal?: number;
}
const PARK_ID = /^dlq-\d{1,9}$/;

export interface ParkRequest {
  /** the body EXACTLY as the door received it (absent when oversize) */
  readonly raw?: string;
  /** the refusal's name — the door always classifies before it parks */
  readonly reason: string;
  readonly correlationId: string;
  /** hex sha256 of the bytes, computed by the door on Web Crypto */
  readonly sha256Hex: string;
  readonly oversize?: { readonly bytes: number };
}

export class DeadLetterDO {
  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    if (estRemise(request)) return remise(request, this.state);
    const { pathname } = new URL(request.url);

    if (request.method === 'POST' && pathname === '/entry/park') {
      let args: ParkRequest;
      try {
        args = (await request.json()) as ParkRequest;
      } catch {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      if (
        typeof args.correlationId !== 'string' || args.correlationId === '' ||
        typeof args.sha256Hex !== 'string' || !/^[0-9a-f]{64}$/.test(args.sha256Hex) ||
        typeof args.reason !== 'string' || args.reason === ''
      ) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const at = new Date().toISOString();
      const index = (await this.state.storage.get<ParkedIndex>(INDEX_KEY)) ?? { ids: [], dropped: 0, oversize: [] };

      if (args.oversize !== undefined) {
        if (!Number.isSafeInteger(args.oversize.bytes) || args.oversize.bytes <= PARK_MAX_BYTES) {
          return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
        }
        // Not kept byte-exact (one storage value cannot hold it): digest,
        // length and reason are the record, and the answer says so.
        const oversize = [...index.oversize, { sha256Hex: args.sha256Hex, bytes: args.oversize.bytes, reason: args.reason, at }].slice(-PARKED_CAP);
        await this.state.storage.put(INDEX_KEY, { ...index, oversize });
        return Response.json({ ok: true, kept: false, bytes: args.oversize.bytes });
      }

      if (typeof args.raw !== 'string' || storedBytes(args.raw) > PARK_MAX_BYTES) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      // Rehydrate the vault's queue from what is already parked, so park ids
      // and the event's aggregateVersion keep counting across requests.
      const seed: ParkedEntry[] = [];
      for (const id of index.ids) {
        const entry = await this.state.storage.get<ParkedEntry>(`${ENTRY_PREFIX}${id}`);
        if (entry !== undefined) seed.push(entry);
      }
      const parkedTotal = index.parkedTotal ?? index.ids.length;
      const queue = new DeadLetterQueue(seed, parkedTotal);
      const parked = queue.park(args.raw, { reason: args.reason, correlationId: args.correlationId, at, sha256Hex: args.sha256Hex });
      if (index.ids.length >= PARKED_CAP) {
        // The cap clips, and says so — never a silent drop.
        await this.state.storage.put(INDEX_KEY, { ...index, dropped: index.dropped + 1 });
        return Response.json({ ok: true, kept: false, dropped: index.dropped + 1 });
      }
      const events = ((await this.state.storage.get<PlatformEvent[]>(EVENTS_KEY)) ?? []).concat(parked.event).slice(-PARKED_CAP);
      await this.state.storage.put({
        [`${ENTRY_PREFIX}${parked.entry.parkId}`]: parked.entry,
        [INDEX_KEY]: { ...index, ids: [...index.ids, parked.entry.parkId], parkedTotal: parkedTotal + 1 },
        [EVENTS_KEY]: events,
      });
      return Response.json({ ok: true, kept: true, parkId: parked.entry.parkId, event: parked.event });
    }

    /**
     * RESERVATION-REGLE-2 — THE ACKNOWLEDGEMENT (verifier MAJOR: a full book
     * stayed full until a deploy). The operator has read the bytes: the entry
     * leaves the book and the slot frees; its digest, reason and the instant
     * stay under `acknowledged`, capped and counted like everything else here.
     * INTERNAL WIRE ONLY — the key-C road at the composition root is the caller.
     */
    if (request.method === 'POST' && pathname === '/entry/acknowledge') {
      let args: { parkId?: unknown };
      try {
        args = (await request.json()) as { parkId?: unknown };
      } catch {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      if (typeof args.parkId !== 'string' || !PARK_ID.test(args.parkId)) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const index = (await this.state.storage.get<ParkedIndex>(INDEX_KEY)) ?? { ids: [], dropped: 0, oversize: [] };
      if (!index.ids.includes(args.parkId)) {
        return Response.json({ ok: false, reason: 'unknown_park_id' }, { status: 404 });
      }
      const entry = await this.state.storage.get<ParkedEntry>(`${ENTRY_PREFIX}${args.parkId}`);
      const at = new Date().toISOString();
      if (entry === undefined) {
        // An acknowledgement that removed the entry stopped before the index
        // below was written: the slot is freed now. The digest left with the
        // entry, so this answer has none.
        await this.state.storage.put(INDEX_KEY, { ...index, ids: index.ids.filter((id) => id !== args.parkId) });
        return Response.json({ ok: true, acknowledged: args.parkId, at });
      }
      const acknowledged = [...(index.acknowledged ?? []), { parkId: entry.parkId, sha256Hex: entry.originalSha256, reason: entry.reason, at }];
      const acknowledgedClipped = (index.acknowledgedClipped ?? 0) + Math.max(0, acknowledged.length - PARKED_CAP);
      await this.state.storage.delete(`${ENTRY_PREFIX}${args.parkId}`);
      await this.state.storage.put(INDEX_KEY, {
        ...index,
        ids: index.ids.filter((id) => id !== args.parkId),
        acknowledged: acknowledged.slice(-PARKED_CAP),
        acknowledgedClipped,
      });
      return Response.json({ ok: true, acknowledged: entry.parkId, sha256Hex: entry.originalSha256, at });
    }

    /** The operator's read: every parked body, byte-exact, with its digest. INTERNAL WIRE ONLY. */
    if (request.method === 'GET' && pathname === '/entry/parked') {
      const index = (await this.state.storage.get<ParkedIndex>(INDEX_KEY)) ?? { ids: [], dropped: 0, oversize: [] };
      const entries: (ParkedEntry & { bytes: number })[] = [];
      for (const id of index.ids) {
        const entry = await this.state.storage.get<ParkedEntry>(`${ENTRY_PREFIX}${id}`);
        if (entry !== undefined) entries.push({ ...entry, bytes: storedBytes(entry.original) });
      }
      const events = (await this.state.storage.get<PlatformEvent[]>(EVENTS_KEY)) ?? [];
      return Response.json({
        ok: true,
        entries,
        events,
        // `held` is the INDEX's own count — the slots the cap sees. It equals
        // `entries.length` in a healthy book; an acknowledgement that freed the
        // key but not the slot would show here as a disagreement (mutation-found).
        held: index.ids.length,
        dropped: index.dropped,
        oversize: index.oversize,
        acknowledged: index.acknowledged ?? [],
        acknowledgedClipped: index.acknowledgedClipped ?? 0,
      });
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  }
}
