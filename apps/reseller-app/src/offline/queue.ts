/**
 * FILE-ATTENTE-1 (AUDIT-SHOP-2 F-17b) — THE DURABLE OUTBOX FOR HER VITRINE.
 *
 * D17 (docs/PERF-BUDGETS.md): « every queued action survives app-kill AND
 * device reboot ». Until this slice nothing in this app queued anything — a
 * tap on « Ajouter à ma vitrine » with no network ended in a sentence and the
 * intent was gone with it (the audit measured it: `/listings` throws → one
 * toast, no second POST, ever). So the D17 row measured nothing.
 *
 * WHAT THIS IS: an OUTBOX of her intents for the two Ma Vitrine writes — put a
 * product in her shop, take one out — persisted to an injected store BEFORE
 * the caller is answered, restored on open, replayed in order. Boutik+'s
 * supplier app keeps the same shape (`apps/supplier-app/src/offline/queue.ts`,
 * WO-6.5 · B2.1); this one is written for what THIS app's wire actually does,
 * and differs in three stated ways:
 *
 *   1. ONE INTENT PER PRODUCT — her LAST word wins. « Ajouter » then
 *      « Retirer » on the same product while the network is down is not two
 *      commands to replay in order; it is a change of mind, and a pending
 *      intent was never sent, so dropping it loses nothing. `deposer` therefore
 *      REPLACES any entry for that pid (pending or failed). Boutik+'s
 *      dedupe-by-command-id is the right rule for a true replay of one command;
 *      here the pid is the key and the wire's own command id
 *      (`publish-${listingId}`, derived) already makes a replayed publish
 *      idempotent on the service side.
 *
 *   2. THE NETWORK NEVER EXPIRES AN INTENT. A queue that marked an entry
 *      « failed » after N tries would fail every intent she made on a market
 *      day with no signal — and « failed » must mean the SERVICE refused, never
 *      that the phone was out of reach. So `rejouer` HALTS on the first
 *      unreachable send (the network is down for everyone behind it) and
 *      counts nothing. Only a service FAULT (5xx, 408, 429 — an answer that
 *      decides nothing) counts an attempt, and only `MAX_FAUTES` of those turn
 *      an entry into a named failure; a NAMED refusal (« plafond », « pas de
 *      boutique ») fails it at once, with the reason kept for her screen.
 *
 *   3. DELIVERED ENTRIES LEAVE THE FILE. This is her outbox, not a ledger:
 *      what landed is on the service and is read back from there. Keeping
 *      every delivered intent would grow the file for the life of the phone.
 *      A FAILED entry stays until she drops it (`abandonner`) — nothing that
 *      did not land is ever silently forgotten.
 *
 * VERDICTS, NOT EXCEPTIONS: the app's service port speaks `ServiceResult`
 * (`{ok, reason}`, never a throw up the UI), so the replay callback answers a
 * `Verdict` in the same voice. The pure rule has no idea what a listing is —
 * the caller classifies the wire's reason and this file keeps the book.
 *
 * Storage is INJECTED (`QueueStore`) so the SAME logic runs on Expo's durable
 * document store (the app) and on a real on-disk file (the survival test):
 * durability is proven by execution across instances, never asserted.
 *
 * ONE PHONE, MORE THAN ONE RESELLER. Each entry carries the account it was
 * made under (`compte`), and the file shows and sends only its TITULAIRE's
 * entries: another reseller's stay on the phone, kept for her, and leave
 * under her own session when she is back. Entries written before the owner
 * was recorded carry none; the account the phone knows at launch adopts
 * them, and with no account they are held. A closed file (`fermer`, her
 * session ended) sends nothing more and writes nothing more.
 */

export interface QueueStore {
  /** The persisted blob, or null if nothing has been written yet. */
  read(): Promise<string | null>;
  /** Persist the blob (create-or-overwrite; durable across process death). */
  write(data: string): Promise<void>;
  /** Keep bytes that could not be read under a NEW name, beside the list — never
   *  deleted, never overwritten. Rejects if they could not be kept. */
  garder(data: string): Promise<void>;
}

/** The intents this outbox carries. Media bytes (a photo, a note) are NOT
 *  here — stated in the journal, not smuggled. REVENDEUSE-VRAIE-1 (AUDIT-3
 *  A-06): her Personnaliser patch is, under ONE key (`PID_BOUTIQUE`) — her
 *  last word per field wins, the pid rule applied to her shop's settings. */
export type IntentName = 'listing.publish' | 'listing.remove' | 'storefront.identity';

/** The one key her shop's settings wait under (no product carries it). */
export const PID_BOUTIQUE = '__boutique__';

export type EntryStatus = 'pending' | 'failed';

export interface QueueEntry {
  readonly name: IntentName;
  /** The product this intent is about — the ONE key (her last word per pid wins). */
  readonly pid: string;
  /** The intent's OWN facts (JSON-serializable): the marge she chose, the
   *  product's name for the banner. The replay ADDRESSES her shop from the
   *  device's identity at replay time — nothing here names a shop. */
  readonly payload: Readonly<Record<string, unknown>>;
  readonly status: EntryStatus;
  /** Service FAULTS seen so far (never the network — see the header). */
  readonly attempts: number;
  readonly enqueuedAt: number;
  /** The service's NAMED reason once `status` is 'failed' — never a silent drop. */
  readonly failureReason?: string;
  /** The account this intent was made under. Absent on the no-account road,
   *  and on entries written before the owner was recorded. */
  readonly compte?: string;
}

/**
 * Whose entries the file shows and sends:
 *   { compte }  — that account's entries only
 *   'telephone' — the phone has no accounts (the access gate disarmed): the
 *                 entries no account owns
 *   'personne'  — nobody: no account signed in, or the file closed —
 *                 everything is held
 */
export type Titulaire = { readonly compte: string } | 'telephone' | 'personne';

/**
 * What ONE send came to, in the port's own vocabulary:
 *   delivered   — the service DECIDED (published, idempotent, removed, not_present…)
 *   refused     — a NAMED, permanent refusal: the entry fails now, reason kept
 *   fault       — the service answered without deciding (5xx/408/429): one
 *                 attempt counted, the replay HALTS (the service is unwell for
 *                 everyone behind); MAX_FAUTES of these fail the entry
 *   unreachable — no network / timed out: nothing counted, the replay HALTS
 *   session     — the book says her session is gone: nothing counted, the
 *                 replay HALTS; the caller walks the session road
 */
export type Verdict =
  | { readonly kind: 'delivered' }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'fault'; readonly reason: string }
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'session' };

/** `stockage` — a send that came back could not be NOTED: her phone refused the
 *  write. The pass stops there, and the list stays as the phone holds it. */
export type Arret = 'aucun' | 'reseau' | 'service' | 'session' | 'stockage';

export interface Bilan {
  readonly livres: number;
  readonly refuses: number;
  readonly restants: number;
  readonly arret: Arret;
  /** Only when `arret` is `stockage`: what the outcome the phone could not note was. */
  readonly nonNote?: 'delivered' | 'refused' | 'fault';
}

interface Persisted {
  version: 1;
  entries: QueueEntry[];
}

const SCHEMA_VERSION = 1 as const;
/** Service faults tolerated on one entry before it is named failed. */
export const MAX_FAUTES = 5;

export class FileAttente {
  private constructor(
    private readonly store: QueueStore,
    private entries: QueueEntry[],
    private readonly now: () => number,
    /** False when bytes existed and could not be read: her list was lost, and she must be told. */
    readonly restauree: boolean,
    private titulaire: Titulaire,
  ) {}

  /** Closed: her session ended — nothing more is sent or written from here. */
  private ferme = false;

  private estSienne(e: QueueEntry): boolean {
    const t = this.titulaire;
    return t === 'telephone' ? e.compte === undefined : t !== 'personne' && e.compte === t.compte;
  }

  private siennes(): QueueEntry[] {
    return this.entries.filter((e) => this.estSienne(e));
  }

  /**
   * ONE CHANGE AT A TIME. Every change to the list waits for the one before it
   * to settle, so a slow write can never land after a newer one and put back a
   * list her later tap already replaced. Sends to the network never wait here.
   */
  private chaine: Promise<void> = Promise.resolve();

  /** Entries whose send LANDED but could not be noted — known to this session
   *  only, and forgotten once the entry leaves the list or is replaced. */
  private readonly partis = new Set<QueueEntry>();

  /** Open the outbox, RESTORING what was persisted (the reboot road). A corrupt
   *  or wrong-version blob opens EMPTY rather than crashing — the file is
   *  never trusted blindly — and the loss is the caller's to say, not to hide:
   *  `restauree` is false when bytes existed and could not be read. Those bytes
   *  are KEPT ASIDE first (`store.garder`), and only then is a fresh list
   *  written over them, so the next boot is quiet; if they cannot be kept,
   *  this rejects and nothing is overwritten. */
  static async ouvrir(store: QueueStore, opts: { now?: () => number; titulaire?: Titulaire } = {}): Promise<FileAttente> {
    const raw = await store.read();
    let entries: QueueEntry[] = [];
    let lisible = true;
    // An EXISTING file of zero bytes is unreadable too: it is what a write that
    // died right after the native truncation leaves, never « nothing waiting ».
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw) as Persisted;
        lisible = parsed.version === SCHEMA_VERSION && Array.isArray(parsed.entries);
        if (lisible) {
          entries = parsed.entries.filter(
            (e) =>
              (e.name === 'listing.publish' || e.name === 'listing.remove' || e.name === 'storefront.identity') &&
              typeof e.pid === 'string' &&
              (e.status === 'pending' || e.status === 'failed') &&
              typeof e.payload === 'object' && e.payload !== null &&
              (e.compte === undefined || typeof e.compte === 'string'),
          );
        }
      } catch {
        lisible = false;
      }
    }
    const titulaire = opts.titulaire ?? 'telephone';
    const file = new FileAttente(store, entries, opts.now ?? Date.now, lisible, titulaire);
    if (!lisible) {
      await store.garder(raw as string);
      await file.ecrire([]);
    }
    // The account the phone knows at launch adopts the entries no account
    // owns. If the phone refuses that write they stay unowned — held, never
    // sent — and the next launch adopts them again.
    if (typeof titulaire === 'object' && entries.some((e) => e.compte === undefined)) {
      await file
        .ecrire(entries.map((e) => (e.compte === undefined ? { ...e, compte: titulaire.compte } : e)))
        .catch(() => undefined);
    }
    return file;
  }

  /** The account she signed in to while the app runs. Entries no account
   *  owns are NOT adopted here: they belong to whoever was in at launch. */
  pour(titulaire: Titulaire): void {
    if (!this.ferme) this.titulaire = titulaire;
  }

  /** Her session ended: nothing more leaves or is written from this file,
   *  even a pass already under way. Resolves once a change already being
   *  written has landed, so the next file opened reads the last word. */
  fermer(): Promise<void> {
    this.ferme = true;
    this.titulaire = 'personne';
    return this.chaine;
  }

  private enChaine<T>(changement: () => Promise<T>): Promise<T> {
    const suite = this.chaine.then(changement);
    this.chaine = suite.then(
      () => undefined,
      () => undefined,
    );
    return suite;
  }

  /** The phone writes the next list FIRST; only then is it the list. What the
   *  phone refused never reaches memory, so it is never shown and never sent. */
  private async ecrire(next: QueueEntry[]): Promise<void> {
    if (this.ferme) throw new Error('file fermée');
    const blob: Persisted = { version: SCHEMA_VERSION, entries: next };
    await this.store.write(JSON.stringify(blob));
    this.entries = next;
    for (const e of this.partis) if (!next.includes(e)) this.partis.delete(e);
  }

  /** Did a send of this product's waiting entry already land, though the phone could not note it? */
  dejaParti(pid: string): boolean {
    return this.siennes().some((e) => e.pid === pid && this.partis.has(e));
  }

  /**
   * Keep an intent. ONE PER PRODUCT — any earlier entry for this pid (pending
   * or failed) is REPLACED, because a pending intent was never sent and her
   * last word is the true one. Persisted BEFORE returning, so an app-kill the
   * instant after cannot lose it (D17). Rejects, the list unchanged, when the
   * phone refused the write.
   */
  async deposer(name: IntentName, pid: string, payload: Readonly<Record<string, unknown>>): Promise<QueueEntry> {
    const t = this.titulaire;
    if (t === 'personne') throw new Error('aucun compte');
    const entry: QueueEntry = {
      name, pid, payload, status: 'pending', attempts: 0, enqueuedAt: this.now(),
      ...(t === 'telephone' ? {} : { compte: t.compte }),
    };
    return this.enChaine(async () => {
      // Another reseller's word on this product is hers, and stays.
      await this.ecrire([...this.entries.filter((e) => !(e.pid === pid && e.compte === entry.compte)), entry]);
      return entry;
    });
  }

  /** Her call: drop the intent for this product — a pending one she changed
   *  her mind about, or a failed one she has read. Persisted; rejects, the
   *  list unchanged, when the phone refused the write. */
  async abandonner(pid: string): Promise<void> {
    return this.enChaine(async () => {
      const next = this.entries.filter((e) => !(e.pid === pid && this.estSienne(e)));
      if (next.length !== this.entries.length) await this.ecrire(next);
    });
  }

  /** Pending intents, in the order she made them. */
  enAttente(): readonly QueueEntry[] {
    return this.siennes().filter((e) => e.status === 'pending');
  }

  /** Intents the SERVICE refused, with their reasons — shown until she drops them. */
  echecs(): readonly QueueEntry[] {
    return this.siennes().filter((e) => e.status === 'failed');
  }

  /** Everything the file holds for her, in order — nothing of hers hidden. */
  tout(): readonly QueueEntry[] {
    return this.siennes();
  }

  /**
   * Replay the pending intents IN ORDER through `envoyer`. A delivered entry
   * LEAVES the file (its outcome now lives on the service); a refused one is
   * named failed and stays; a fault counts one attempt and HALTS the pass;
   * an unreachable network or a dead session HALTS the pass and counts
   * nothing. Each outcome that changes the list is persisted before the next
   * send — durable mid-replay; one that changes nothing writes nothing. An
   * outcome the phone could not note HALTS the pass (`stockage`), never
   * throws, and is not counted: the entry stays as the phone holds it, and
   * the next pass sends it again (every send the wire carries is idempotent).
   */
  async rejouer(envoyer: (entry: QueueEntry) => Promise<Verdict>): Promise<Bilan> {
    let livres = 0;
    let refuses = 0;
    let arret: Arret = 'aucun';
    let nonNote: Bilan['nonNote'];
    for (const entry of this.siennes()) {
      if (entry.status !== 'pending') continue;
      // A change of hers still being written goes first: what she cancelled
      // or replaced meanwhile is never sent — nor anything once her session
      // ended mid-pass.
      await this.chaine;
      if (!this.entries.includes(entry) || !this.estSienne(entry)) continue;
      const verdict = await envoyer(entry);
      // undefined: nothing changes · null: the entry leaves · else: it becomes this
      let suite: QueueEntry | null | undefined;
      let compte: 'livre' | 'refuse' | undefined;
      let arretIci: Arret = 'aucun';
      if (verdict.kind === 'delivered') {
        suite = null;
        compte = 'livre';
      } else if (verdict.kind === 'refused') {
        suite = { ...entry, status: 'failed', failureReason: verdict.reason };
        compte = 'refuse';
      } else if (verdict.kind === 'fault') {
        const attempts = entry.attempts + 1;
        if (attempts >= MAX_FAUTES) {
          suite = { ...entry, attempts, status: 'failed', failureReason: verdict.reason };
          compte = 'refuse';
        } else {
          suite = { ...entry, attempts };
        }
        arretIci = 'service';
      } else {
        arretIci = verdict.kind === 'session' ? 'session' : 'reseau';
      }
      if (suite !== undefined) {
        const remplace = suite;
        try {
          // She may have replaced or dropped this entry while it was on its
          // way: then her newer word stands and there is nothing to note.
          await this.enChaine(async () => {
            if (!this.entries.includes(entry)) return;
            await this.ecrire(
              remplace === null ? this.entries.filter((e) => e !== entry) : this.entries.map((e) => (e === entry ? remplace : e)),
            );
          });
        } catch {
          arret = 'stockage';
          nonNote = verdict.kind === 'delivered' ? 'delivered' : verdict.kind === 'refused' ? 'refused' : 'fault';
          if (verdict.kind === 'delivered') this.partis.add(entry);
          break;
        }
      }
      if (compte === 'livre') livres++;
      else if (compte === 'refuse') refuses++;
      arret = arretIci;
      if (arret !== 'aucun') break;
    }
    return { livres, refuses, restants: this.enAttente().length, arret, ...(nonNote !== undefined ? { nonNote } : {}) };
  }
}
