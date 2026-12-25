/**
 * ═══ LISTE-ENVIES-1 — THE WISHLIST OBJECT (founder order, 2026-08-25) ═══
 *
 * ONE INSTANCE PER LISTE, addressed by idFromName('liste:'+token) — the slug
 * pointer's Shape-C reasoning: no directory hotspot, no enumeration surface
 * (Durable Object namespaces cannot enumerate, which here is a FEATURE — a
 * liste is reachable only by its own 192-bit token).
 *
 * WHAT IT HOLDS — a name, a slug, up to twenty pids and their offert marks,
 * plus the sha256 of the creator's edit key. No money, no contact, no
 * supplier anything: the pure law (`src/wishlist-core.ts`) decides every
 * transition, this shell only stores and answers.
 *
 * THE TWO CREDENTIAL LAWS, both inherited:
 *  · the EDIT KEY is stored HASHED and compared by hash (the reseller-feed
 *    code law) — the plaintext leaves the service exactly once, on create;
 *  · both secrets are minted from the OS CSPRNG over the 64-symbol alphabet
 *    with `b & 63` (exact division, no modulo bias — the `mintBuyerRef` law).
 *    This file is on the mint-path-entropy gate's named list.
 *
 * « OFFERT » ARRIVES ONLY FROM INSIDE: /entry/offert is reached exclusively
 * by the OrderDO — on the provider's payment webhook, just before it confirms
 * (so the first payment wins the wish), and by its outbox wire at the
 * CONFIRMED transition. Provider webhook truth either way. No public route
 * maps to it — the /entry/* internal-only law every DO in this Worker keeps.
 * `absent`, `already` and `mine` answer 200 like `marked`,
 * deliberately: they are COMPLETE outcomes a retry cannot change, and a wire
 * that retried them forever would be a wire that never drains. The mark is
 * lifted the same way, from inside only: /entry/plus-offert, reached by the
 * same order's outbox once its refund is decided, and only by that order.
 */

import { outboxBackoffMs } from '../src/order-core.js';
import { effacerNoteChezMedia, journalService, niveauPanne, noteTenue, type Panne } from './order-do.js';
import { estRestauration, restauration } from './restauration.js';
import {
  applyListeUpdate,
  applyOffert,
  depassePlafond,
  pidsOfferts,
  listeCadeaux,
  projectListe,
  retirerOffert,
  validateListeCreate,
  validateListeUpdate,
  LISTE_TOKEN,
  type ListeRecord,
} from '../src/wishlist-core.js';
// DURCISSEMENT-SERVICE-2 (AUDIT-SHOP-2 F-67) — the edit key's hash is compared
// with the HOUSE constant-time compare, never `!==`: a byte-wise early exit
// leaks a hash-prefix fact through timing (hash vs hash, so not the key — but
// the remise door and the webhook gate already use this compare, and one
// hand-rolled `!==` beside them is the kind of exception that spreads).
import { timingSafeEqual } from './auth.js';

const LISTE_KEY = 'liste-record';

/** The one record key — the whole liste is one small value, read and written
 *  whole, so an update and an offert mark can never interleave into a torn
 *  state (DO input-gating serialises the object anyway; one key makes it
 *  structural). */

/**
 * ═══ LISTE-FERMEE-1 — A CLOSED LISTE KEEPS NOTHING ═══
 *
 * Her voice note is kept by Boutik+ media; the liste holds its ref, and so
 * does every gift order that read her address, for the rider. The name of each
 * such order is written down as it reads (`note-prise:<orderId>`).
 *
 * Closing wipes the liste at once. When it held a note, that ref and those
 * names stay, nothing else of hers, and the object's own alarm asks the orders
 * « do you still hold it? ». An order lets her details go 30 days after it
 * ends (ADRESSE-30-JOURS); while one holds the note, media is not called and
 * the orders are asked again the next day. Once none does, media erases it and
 * the object is empty.
 */
const NOTE_KEY = 'note-vocale-a-effacer';
const PRISE = 'note-prise:';
/** The orders asked in one wake. */
const PRISES_PAR_REVEIL = 50;
const UN_JOUR_MS = 24 * 60 * 60 * 1000;

interface NoteAEffacer {
  readonly attempts: number;
  readonly ref: string;
  /** Media's own word for refusing: said once, never asked again. */
  readonly refus?: string;
}

export interface WishlistDOEnv {
  /** Each gift order, asked whether it still holds her note. */
  readonly ORDER?: DurableObjectNamespace;
  /** Boutik+ media's private erase door (NOTE-VOCALE-EFFACEE-1). */
  readonly MEDIA_EFFACEMENT?: { fetch(request: Request): Promise<Response> };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 32 chars over a 64-symbol URL-safe alphabet (192 bits) from the OS CSPRNG.
 *  `b & 63` over a 256-value byte divides exactly — no symbol is likelier
 *  than another. Server-minted, never a caller's value: a token a creator
 *  could choose is a token a stranger could choose first. Used for BOTH the
 *  share token and the edit key — same entropy, different doors. */
const REF_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
export function mintListeToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let out = '';
  for (const b of bytes) out += REF_ALPHABET[b & 63];
  return out;
}

export class WishlistDO {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: WishlistDOEnv,
  ) {}

  /** LISTE-FERMEE-1 — a closed liste's one task: her voice note, erased once no order holds it. */
  async alarm(): Promise<void> {
    const { storage } = this.state;
    const note = await storage.get<NoteAEffacer>(NOTE_KEY);
    if (note === undefined || note.refus !== undefined) return;
    // The next day's wake is booked first: no fault below can be the last wake.
    await storage.setAlarm(Date.now() + UN_JOUR_MS);
    const attempts = note.attempts + 1;
    const attend = async (panne: Panne): Promise<void> => {
      await storage.put(NOTE_KEY, { ...note, attempts } satisfies NoteAEffacer);
      this.nonLivre(attempts, panne);
      await storage.setAlarm(Date.now() + outboxBackoffMs(attempts));
    };
    const media = this.env.MEDIA_EFFACEMENT;
    const ordres = this.env.ORDER;
    if (media === undefined || ordres === undefined) return attend({ reason: 'not_configured' });

    const prises = await storage.list({ prefix: PRISE, limit: PRISES_PAR_REVEIL });
    for (const cle of prises.keys()) {
      const tient = await noteTenue(ordres, cle.slice(PRISE.length), note.ref);
      if (typeof tient !== 'boolean') return attend(tient);
      if (tient) return;
      // An order that let it go never holds it again.
      await storage.delete(cle);
    }
    if (prises.size === PRISES_PAR_REVEIL) return storage.setAlarm(Date.now() + outboxBackoffMs(0));

    const issue = await effacerNoteChezMedia(media, note.ref);
    if (issue === 'efface') {
      await storage.deleteAlarm();
      return storage.deleteAll();
    }
    if (!('refus' in issue)) return attend(issue);
    await storage.put(NOTE_KEY, { attempts, ref: note.ref, refus: issue.refus } satisfies NoteAEffacer);
    this.nonLivre(attempts, { reason: 'refused' });
    await storage.deleteAlarm();
  }

  /** THE SERVICE'S LOG — one line per try that did not end it, naming neither her liste (its token is its link) nor the ref. */
  private nonLivre(attempts: number, panne: Panne): void {
    journalService()[niveauPanne(panne)]('outbox_undelivered', { outbox: NOTE_KEY, attempts, ...panne });
  }

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    const { pathname, searchParams } = new URL(request.url);

    if (request.method === 'POST' && pathname === '/entry/create') {
      const body = (await request.json().catch(() => null)) as { liste?: unknown; editCle?: unknown } | null;
      const asked = validateListeCreate(body?.liste);
      if (!asked.ok || typeof body?.editCle !== 'string' || !LISTE_TOKEN.test(body.editCle)) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      // FIRST-WINS on the token's name: a 192-bit collision is not a real
      // event, so an existing record here means a replayed create — answered
      // as the refusal it is rather than silently overwriting someone's liste.
      const existing = await this.state.storage.get<ListeRecord>(LISTE_KEY);
      if (existing !== undefined) return Response.json({ ok: false, reason: 'already_exists' }, { status: 409 });
      const record: ListeRecord = {
        nom: asked.value.nom,
        slug: asked.value.slug,
        articles: asked.value.pids.map((pid) => ({ pid })),
        editCleHash: await sha256Hex(body.editCle),
        createdAt: new Date().toISOString(),
        // LISTE-MERCI — the opt-in, already in wa.me digit form (validated
        // and normalised by the pure law). Never on projectListe.
        ...(asked.value.telephone !== undefined ? { notification: { telephone: asked.value.telephone } } : {}),
        // LISTE-ADRESSE — her private delivery info, validated by the pure
        // law. projectListe reduces it to a bare boolean.
        ...(asked.value.livraison !== undefined ? { livraison: asked.value.livraison } : {}),
      };
      await this.state.storage.put(LISTE_KEY, record);
      return Response.json({ ok: true, liste: projectListe(record) });
    }

    /**
     * LISTE-MERCI — the notify facts, INTERNAL WIRE ONLY (the router maps no
     * public path here; the one caller is OrderDO's buyer-token-gated merci
     * read). No opt-in and no liste answer the SAME 404 — a caller that
     * somehow reached this door still cannot tell the two apart.
     */
    if (request.method === 'GET' && pathname === '/entry/notification') {
      const record = await this.state.storage.get<ListeRecord>(LISTE_KEY);
      if (record?.notification === undefined) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, nom: record.nom, telephone: record.notification.telephone });
    }

    /**
     * LISTE-ADRESSE — her delivery info, INTERNAL WIRE ONLY (the router maps
     * no public path here). Two callers, both inside the Worker: the quote
     * router reads the ZONE to price a gift's delivery, and the order door
     * reads the whole to attach her contact — in ONE read, so the order never
     * mixes a list read before a change with an address read after it. No
     * liste answers 404; a liste without an address answers without one. The
     * order says its name (`pour`): it is written down when her address holds
     * a voice note (LISTE-FERMEE-1).
     */
    if (request.method === 'GET' && pathname === '/entry/livraison') {
      const record = await this.state.storage.get<ListeRecord>(LISTE_KEY);
      if (record === undefined) return Response.json({ ok: false }, { status: 404 });
      const pour = searchParams.get('pour');
      if (pour !== null && record.livraison?.audioRef !== undefined) await this.state.storage.put(`${PRISE}${pour}`, true);
      // VITRINE-VRAIE-1 — WHERE the wishes live rides with the address: the
      // two readers (the quote and the order) refuse a gift asked on another
      // boutique, or for an article she never wished for. And which wishes
      // are already given, so a gift is never priced twice — pids only, the
      // orders that gave them stay here.
      return Response.json({
        ok: true,
        nom: record.nom,
        ...(record.livraison !== undefined ? { livraison: record.livraison } : {}),
        slug: record.slug,
        pids: record.articles.map((a) => a.pid),
        offerts: record.articles.filter((a) => a.offert !== undefined).map((a) => a.pid),
      });
    }

    /** THE READ — already projected: the hash and every orderId stay here. */
    if (request.method === 'GET' && pathname === '/entry') {
      const record = await this.state.storage.get<ListeRecord>(LISTE_KEY);
      if (record === undefined) return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      return Response.json({ ok: true, liste: projectListe(record) });
    }

    if (request.method === 'POST' && pathname === '/entry/update') {
      const body = (await request.json().catch(() => null)) as unknown;
      const asked = validateListeUpdate(body);
      if (!asked.ok) return Response.json({ ok: false, reason: asked.error, ...(asked.field !== undefined ? { field: asked.field } : {}) }, { status: 400 });
      const record = await this.state.storage.get<ListeRecord>(LISTE_KEY);
      // An absent liste and a wrong edit key are the SAME refusal, decided
      // here so no upstream branch can become an existence oracle for tokens.
      if (record === undefined || !(await timingSafeEqual(await sha256Hex(asked.value.editCle), record.editCleHash))) {
        return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      }
      if (depassePlafond(asked.value.pids, pidsOfferts(record))) {
        return Response.json({ ok: false, reason: 'trop_d_articles', field: 'pids' }, { status: 400 });
      }
      const next = applyListeUpdate(record, {
        ...(asked.value.nom !== undefined ? { nom: asked.value.nom } : {}),
        pids: asked.value.pids,
      });
      await this.state.storage.put(LISTE_KEY, next);
      return Response.json({ ok: true, liste: projectListe(next) });
    }

    /**
     * ═══ LISTE-CADEAUX — HER GIFTS' DOOR (founder order, 2026-08-27) ═══
     *
     * The EDIT KEY is the credential — the same hash compare as the update
     * door, and the same anti-oracle: an absent liste and a wrong key are ONE
     * uniform 404. What it answers is exactly what `projectListe` withholds
     * from the shared link: which order granted each wish, so the composition
     * root can ask each order for its journey and — under the remise door's
     * own revelation conditions, decided in the OrderDO, never here — the
     * code. This object holds no journey and no code; it names orders, only
     * to the person whose key made the liste.
     */
    if (request.method === 'POST' && pathname === '/entry/cadeaux') {
      const body = (await request.json().catch(() => null)) as { editCle?: unknown } | null;
      if (typeof body?.editCle !== 'string' || !LISTE_TOKEN.test(body.editCle)) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const record = await this.state.storage.get<ListeRecord>(LISTE_KEY);
      if (record === undefined || !(await timingSafeEqual(await sha256Hex(body.editCle), record.editCleHash))) {
        return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      }
      return Response.json({ ok: true, nom: record.nom, cadeaux: listeCadeaux(record) });
    }

    /**
     * ═══ LISTE-FERMER — REMOVING EVERYTHING IS CLOSING THE LISTE (founder
     * order, 2026-08-27: « allow the wishlist creator to remove all his items
     * to terminate the wishlist ») ═══
     *
     * The update door's empty-pids refusal STANDS — a liste that exists keeps
     * at least one article. Termination is this SEPARATE act, same credential
     * law (wrong key ≡ absent liste, one uniform 404), and it is TOTAL: her
     * record goes (LISTE-FERMEE-1 says what waits on her voice note), so the
     * shared link answers not_found, the update door
     * answers not_found, and the money roads fail closed (a gift quote on a
     * closed liste meets `liste_sans_adresse`; a late offert wire meets the
     * `ignored` complete-outcome — nothing wedges). Deliberately NOT
     * idempotent at this door: a replay is indistinguishable from a wrong key
     * (the anti-oracle), so the CLIENT re-reads the public entry to tell
     * « already closed » from « refused » — its 404 here stays uniform.
     */
    if (request.method === 'POST' && pathname === '/entry/delete') {
      const body = (await request.json().catch(() => null)) as { editCle?: unknown } | null;
      if (typeof body?.editCle !== 'string' || !LISTE_TOKEN.test(body.editCle)) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const record = await this.state.storage.get<ListeRecord>(LISTE_KEY);
      if (record === undefined || !(await timingSafeEqual(await sha256Hex(body.editCle), record.editCleHash))) {
        return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      }
      const ref = record.livraison?.audioRef;
      if (ref === undefined) {
        await this.state.storage.deleteAll();
        return Response.json({ ok: true });
      }
      // A gift given before the orders' names were written down is known by its mark.
      const offerts = record.articles.flatMap((a) => (a.offert === undefined ? [] : [[`${PRISE}${a.offert.orderId}`, true] as const]));
      await this.state.storage.transaction(async (txn) => {
        await txn.delete(LISTE_KEY);
        await txn.put({ ...Object.fromEntries(offerts), [NOTE_KEY]: { attempts: 0, ref } satisfies NoteAEffacer });
        // A minute from now: an order reading her address at this very moment is born by then.
        await txn.setAlarm(Date.now() + outboxBackoffMs(0));
      });
      return Response.json({ ok: true });
    }

    /** INTERNAL WIRE ONLY — the OrderDO's offert outbox, and its payment
     *  step, which asks first so the first payment wins (`already` = another
     *  order holds the wish). Every outcome is a 200 the wire may mark
     *  delivered; only an unreadable body is a 400. */
    if (request.method === 'POST' && pathname === '/entry/offert') {
      const body = (await request.json().catch(() => null)) as { pid?: unknown; orderId?: unknown } | null;
      const pid = body?.pid;
      const orderId = body?.orderId;
      if (typeof pid !== 'string' || pid === '' || pid.length > 191 || typeof orderId !== 'string' || orderId === '' || orderId.length > 191) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const record = await this.state.storage.get<ListeRecord>(LISTE_KEY);
      // An unknown liste is a COMPLETE outcome for the wire: the order named
      // a token this service never minted (or a liste that was never
      // created); no retry can make it exist, and the sale itself is
      // untouched either way.
      if (record === undefined) return Response.json({ ok: true, status: 'ignored' });
      const applied = applyOffert(record, pid, orderId, new Date().toISOString());
      if (applied.status === 'marked') await this.state.storage.put(LISTE_KEY, applied.record);
      return Response.json({ ok: true, status: applied.status });
    }

    /** INTERNAL WIRE ONLY — the OrderDO's « plus offert » outbox, once that
     *  order's refund is decided. The same answers as /entry/offert: every
     *  outcome is a 200 the wire may mark delivered. */
    if (request.method === 'POST' && pathname === '/entry/plus-offert') {
      const body = (await request.json().catch(() => null)) as { pid?: unknown; orderId?: unknown } | null;
      const pid = body?.pid;
      const orderId = body?.orderId;
      if (typeof pid !== 'string' || pid === '' || pid.length > 191 || typeof orderId !== 'string' || orderId === '' || orderId.length > 191) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const record = await this.state.storage.get<ListeRecord>(LISTE_KEY);
      if (record === undefined) return Response.json({ ok: true, status: 'ignored' });
      const retire = retirerOffert(record, pid, orderId);
      if (retire.status === 'cleared') await this.state.storage.put(LISTE_KEY, retire.record);
      return Response.json({ ok: true, status: retire.status });
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  }
}
