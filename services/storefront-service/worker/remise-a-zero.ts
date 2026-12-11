/**
 * REMISE-A-ZERO — THE FRESH START (founder's card, 2026-12-10 16:43 UTC:
 * « All three apps and the fund desk »). Everything written while Shop+ was
 * being tested — shops, listings, quotes, orders, accounts, lists, photos —
 * is erased once, so the first real buyer lands in empty books.
 *
 * Two halves of one door, built like the rewind door beside it
 * (worker/restauration.ts):
 *
 *  · THE OBJECT SIDE — what an object answers under `/__remise-a-zero/`,
 *    checked first in its `fetch()`, before any route of its own, in all
 *    thirteen classes. `effacer` reads the object's bookmark (the moment just
 *    before), takes off its alarm and erases all of its storage; `redemarrer`
 *    restarts it, so nothing it still held in memory can be written back;
 *    `lire` changes nothing and says what the object holds now (its keys
 *    and whether a timer is set), because Cloudflare's own list kept
 *    marking emptied objects for hours (seen 2026-12-11) and only the
 *    object itself can say it is empty.
 *    Only the Worker's door builds these paths: the Worker answers 404 to
 *    every incoming path that holds the prefix.
 *  · THE WORKER SIDE — the check of every field against the fixed list of
 *    books the door may name (CLASSES_REMISE, in worker/index.ts). An object
 *    is named by its Cloudflare id (the remise-a-zero workflow lists them),
 *    never by a name, and the log line and every 2xx answer carry its
 *    fingerprint alone. The photo store is
 *    counted and emptied on the same door, one page at a time.
 *
 * It writes no money record, no custody fact and no event (Ten Laws #2 and
 * #3): it empties whole books, and only during the one run the founder
 * approved (its key lives for that run alone). Imports nothing, so the
 * attribution-lock bundle that also carries it stays exactly what it was
 * plus this file.
 */

export const REMISE_PREFIX = '/__remise-a-zero/';

const ACTIONS = ['effacer', 'redemarrer', 'lire'] as const;
/** `lire` reads at most this many keys: enough to tell an empty object from one still holding entries. */
export const LIRE_MAX = 1000;
const CHAMPS: ReadonlySet<string> = new Set(['classe', 'id', 'action']);
/** A Durable Object id as Cloudflare writes it: 64 lowercase hex. */
const ID = /^[0-9a-f]{64}$/;
/** The reason the object gives its own abort: the door reads it back to know the restart was this one. */
const RAISON_REDEMARRAGE = 'remise-a-zero';
/** R2 hands back at most 1000 keys a page, and deletes at most 1000 at once. */
export const PAGE_PHOTOS = 1000;
/** An R2 cursor is opaque; this only keeps a made-up one from being a megabyte. */
const CURSEUR_MAX = 1024;

const json = (body: unknown, status: number): Response => Response.json(body, { status });

// ── the object side ─────────────────────────────────────────────────────────

export function estRemise(request: Request): boolean {
  return new URL(request.url).pathname.startsWith(REMISE_PREFIX);
}

export async function remise(request: Request, state: DurableObjectState): Promise<Response> {
  const action = new URL(request.url).pathname.slice(REMISE_PREFIX.length);
  if (request.method !== 'POST') return json({ ok: false, raison: 'introuvable' }, 404);
  if (action === 'redemarrer') {
    state.abort(RAISON_REDEMARRAGE);
    // Never delivered while the abort works: an answer here means the object did not restart.
    return json({ ok: false, raison: 'redemarrage_absent' }, 500);
  }
  if (action === 'lire') {
    // This branch writes nothing. Waking an object runs its constructor, and the reseller feed's
    // then writes its own housekeeping receipts and arms its catch-up timer, as any visit does;
    // the Worker counts those as housekeeping. The names go back to the Worker alone, which answers counts.
    const cles = [...(await state.storage.list({ limit: LIRE_MAX + 1 })).keys()];
    const alarme = (await state.storage.getAlarm()) !== null;
    return json({ ok: true, cles, alarme }, 200);
  }
  if (action !== 'effacer') return json({ ok: false, raison: 'introuvable' }, 404);
  const storage = state.storage;
  // The moment just before, for the run's record. Local storage answers the zero bookmark.
  let avant: string | undefined;
  try {
    avant = await storage.getCurrentBookmark();
  } catch {
    avant = undefined;
  }
  await storage.deleteAlarm();
  await storage.deleteAll();
  return json({ ok: true, efface: true, ...(avant !== undefined ? { avant } : {}) }, 200);
}

// ── the Worker side ─────────────────────────────────────────────────────────

export type DemandeRemise =
  | { readonly action: 'effacer' | 'redemarrer' | 'lire'; readonly classe: string; readonly id: string }
  | { readonly action: 'compter-photos'; readonly curseur?: string }
  | { readonly action: 'vider-photos' };

export type RefusRemise =
  | { readonly raison: 'corps_invalide' }
  | { readonly raison: 'champ_invalide' | 'champ_inconnu'; readonly champ: string };

/** What the request line may name: only values found on their fixed lists,
 * and the object's fingerprint once the whole body passed. */
export interface VuRemise {
  classe?: string;
  action?: string;
  empreinte?: string;
}

/**
 * Every field, in order, before any object or photo is touched. `classes` is
 * the Worker's fixed list of books (worker/index.ts), so this file never names
 * a book: the buyers' account book is named in index.ts and its own file only.
 */
export function lireDemandeRemise(body: unknown, classes: readonly string[], vu: VuRemise): { demande: DemandeRemise } | { refus: RefusRemise } {
  const invalide = (champ: string) => ({ refus: { raison: 'champ_invalide', champ } }) as const;
  const inconnuParmi = (b: Record<string, unknown>, champs: ReadonlySet<string>) => {
    const inconnu = Object.keys(b).find((k) => !champs.has(k));
    return inconnu === undefined ? undefined : ({ refus: { raison: 'champ_inconnu', champ: inconnu } } as const);
  };
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { refus: { raison: 'corps_invalide' } };
  const b = body as Record<string, unknown>;

  // The photo store: no book, no id.
  if (b.action === 'compter-photos') {
    vu.action = b.action;
    const inconnu = inconnuParmi(b, new Set(['action', 'curseur']));
    if (inconnu !== undefined) return inconnu;
    const { curseur } = b;
    if (curseur !== undefined && (typeof curseur !== 'string' || curseur.length === 0 || curseur.length > CURSEUR_MAX)) return invalide('curseur');
    return { demande: { action: 'compter-photos', ...(curseur !== undefined ? { curseur } : {}) } };
  }
  if (b.action === 'vider-photos') {
    vu.action = b.action;
    // Always from the first page: what was deleted is no longer listed.
    const inconnu = inconnuParmi(b, new Set(['action']));
    if (inconnu !== undefined) return inconnu;
    return { demande: { action: 'vider-photos' } };
  }

  const { classe, id, action } = b;
  if (typeof classe !== 'string' || !classes.includes(classe)) return invalide('classe');
  vu.classe = classe;
  if (typeof id !== 'string' || !ID.test(id)) return invalide('id');
  if (typeof action !== 'string' || !(ACTIONS as readonly string[]).includes(action)) return invalide('action');
  vu.action = action;
  const inconnu = inconnuParmi(b, CHAMPS);
  if (inconnu !== undefined) return inconnu;
  return { demande: { classe, id, action: action as 'effacer' | 'redemarrer' | 'lire' } };
}

/**
 * What `lire` found, as counts: never a key's name. `entretien` counts the
 * keys the object writes by itself on waking (its own housekeeping, never a
 * person's record): the Worker names them per book, beside each book's keys.
 * Undefined when the object's answer is not one `lire` gives.
 */
export function resumerLecture(
  corps: unknown,
  estEntretien: (cle: string) => boolean,
): { cles: number; entretien: number; plus: boolean; alarme: boolean } | undefined {
  if (typeof corps !== 'object' || corps === null) return undefined;
  const { cles, alarme } = corps as { cles?: unknown; alarme?: unknown };
  if (!Array.isArray(cles) || !cles.every((k) => typeof k === 'string') || typeof alarme !== 'boolean') return undefined;
  const vus = (cles as string[]).slice(0, LIRE_MAX);
  return { cles: vus.length, entretien: vus.filter(estEntretien).length, plus: cles.length > LIRE_MAX, alarme };
}

/** The stub call failing because the object aborted itself for this door. */
export function redemarrageRemiseConfirme(e: unknown): boolean {
  return e instanceof Error && e.message === RAISON_REDEMARRAGE && (e as { durableObjectReset?: unknown }).durableObjectReset === true;
}

/**
 * The two calls of the R2 binding the photo actions make. The service's own
 * `R2BucketLike` (src/media) names only put and get, which is all the media
 * road needs; the native binding has these two as well.
 */
export interface SeauRemise {
  list(options: { limit: number; cursor?: string }): Promise<{ objects: readonly { key: string }[]; truncated: boolean; cursor?: string }>;
  delete(keys: string[]): Promise<void>;
}

/** One page of the whole bucket, counted. `curseur` only when there is more. */
export async function compterPhotos(seau: SeauRemise, curseur: string | undefined): Promise<{ ok: true; nombre: number; curseur?: string }> {
  const page = await seau.list({ limit: PAGE_PHOTOS, ...(curseur !== undefined ? { cursor: curseur } : {}) });
  const suite = page.truncated && typeof page.cursor === 'string' && page.cursor !== '' ? page.cursor : undefined;
  return { ok: true, nombre: page.objects.length, ...(suite !== undefined ? { curseur: suite } : {}) };
}

/** The first page of the whole bucket, deleted in one call. `reste`: the page was not the last. */
export async function viderPhotos(seau: SeauRemise): Promise<{ ok: true; nombre: number; reste: boolean }> {
  const page = await seau.list({ limit: PAGE_PHOTOS });
  const cles = page.objects.map((o) => o.key);
  if (cles.length > 0) await seau.delete(cles);
  return { ok: true, nombre: cles.length, reste: page.truncated };
}
