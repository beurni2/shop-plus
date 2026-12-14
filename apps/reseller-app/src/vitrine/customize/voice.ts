/**
 * PERSONNALISATION — per-product VOICE NOTES (§ voice/audio are first-class UI).
 *
 * The reseller records an OPTIONAL short note about a product, then publishes
 * it. Pure state + pure §4.3-style actions (mirrors storefront.ts's shape); a
 * thin RecorderAdapter seam does the capture. This module has NO react-native
 * import so the state machine is tested Node-side (Metro-safe law) — drift fails
 * in vitest, never on a device.
 *
 * DATA MODEL (pid → note) is byte-identical to the buyer PWA's local shape
 * (src/vitrine/profile.ts) — ONE shape, two apps, so the eventual canon pin is a
 * SWAP not a rebuild. CANON WOULD NEED one additive, defaulted field on
 * StorefrontSchema: `productNotes?: Record<pid, { status; url; durationMs }>`.
 *
 * HONESTY LAW (queued = pending, never done): tapping « Publier » makes a note
 * `pending` (« En attente »). It becomes `ready` ONLY
 * when the SERVICE has stored the bytes and answered with the address it minted
 * — `readyNote` takes that url as an argument and cannot be called without one.
 * No local action reaches `ready`; a conformance test pins exactly that, and it
 * is the claim that matters: she cannot publish herself into « en ligne ».
 *
 * VOIX-PRODUIT (2026-08-03) — THIS BANNER USED TO SAY CAPTURE WAS DEMO-FED, AND
 * IT WAS STALE. `voice-capture.ts` (expo-audio) has been the screen's recorder
 * for some time; `createDemoRecorder` is a TEST double and nothing else imports
 * it. The stale sentence was read as current in a status report and made the
 * line sound less built than it was. A comment that describes a former state is
 * worse than no comment.
 *
 * WHAT WAS GENUINELY MISSING was the UPLOAD, and it is now here: the controller
 * hands the take's bytes to the service, which writes the note onto her shop.
 */

export type ProductVoiceStatus = 'none' | 'recording' | 'recorded' | 'pending' | 'ready';

export interface ProductVoiceNote {
  readonly status: ProductVoiceStatus;
  /** Captured take's source; null under the demo-fed seam and until captured. */
  readonly url: string | null;
  /** Real elapsed record time (« 0:08 »); 0 before a take exists. */
  readonly durationMs: number;
}

/** pid → note. An absent pid = no note (the buyer renders nothing). */
export type ProductVoiceNotes = Readonly<Record<string, ProductVoiceNote>>;

export const NONE_NOTE: ProductVoiceNote = { status: 'none', url: null, durationMs: 0 };

/** The demo seed is EMPTY — every product starts « sans note » (honest: nothing
 * is pre-published). The full cycle (record → recorded → pending) is reachable
 * live from the screen; nothing is faked as already « en ligne ». */
export const DEFAULT_VOICE_NOTES: ProductVoiceNotes = {};

export function noteOf(notes: ProductVoiceNotes, pid: string): ProductVoiceNote {
  return notes[pid] ?? NONE_NOTE;
}

/* ---------------------------------------------------- pure §4.3 actions -- */

/** « Enregistrer » / « Refaire » — both START a take (re-record is just a start
 * on an existing note). A no-op if already recording. */
export function startRecording(notes: ProductVoiceNotes, pid: string): ProductVoiceNotes {
  if (noteOf(notes, pid).status === 'recording') return notes;
  return { ...notes, [pid]: { status: 'recording', url: null, durationMs: 0 } };
}

/** « Arrêter » — a recording becomes a reviewable take. Ignored unless recording. */
export function stopRecording(
  notes: ProductVoiceNotes,
  pid: string,
  take: { url: string | null; durationMs: number },
): ProductVoiceNotes {
  if (noteOf(notes, pid).status !== 'recording') return notes;
  return { ...notes, [pid]: { status: 'recorded', url: take.url, durationMs: Math.max(0, take.durationMs) } };
}

/** « Publier » — a recorded take is queued. HONESTY: it lands on `pending`
 * (never `ready`/« en ligne ») because no backend persists it yet. */
export function publishNote(notes: ProductVoiceNotes, pid: string): ProductVoiceNotes {
  const n = noteOf(notes, pid);
  if (n.status !== 'recorded') return notes;
  return { ...notes, [pid]: { ...n, status: 'pending' } };
}

/**
 * THE SERVICE CONFIRMED IT — `pending` → `ready`, carrying the url the SERVICE
 * minted, never the local file path.
 *
 * `url` IS A REQUIRED ARGUMENT, and that is the whole design: `ready` is
 * unreachable without an address someone else authored, so no local sequence of
 * taps can produce it. Refuses from any other state — a `recorded` note that
 * somehow got a url was never published, and a second confirmation of an
 * already-`ready` note is a no-op rather than a duplicate write.
 */
export function readyNote(notes: ProductVoiceNotes, pid: string, url: string): ProductVoiceNotes {
  const n = noteOf(notes, pid);
  if (n.status !== 'pending' || url === '') return notes;
  return { ...notes, [pid]: { ...n, status: 'ready', url } };
}

/**
 * THE UPLOAD FAILED — `pending` → back to `recorded`, take intact.
 *
 * There is no retry queue in this app, so leaving her note « pending » forever
 * would be the queued-means-done lie in slow motion: a note that will never
 * publish, described as on its way. The local take still exists, so `recorded`
 * is the true state and « Publier » is right there to tap again.
 */
export function failPublish(notes: ProductVoiceNotes, pid: string): ProductVoiceNotes {
  const n = noteOf(notes, pid);
  if (n.status !== 'pending') return notes;
  return { ...notes, [pid]: { ...n, status: 'recorded' } };
}

/**
 * REDESIGN-R4 R41/R42 — A TAKE THAT ENDS WITHOUT THE SERVICE'S YES GIVES BACK
 * THE NOTE HER SHOP STILL SERVES. A replacement take overwrites her live note on
 * the phone (`startRecording`), while buyers keep hearing the old one until the
 * service accepts the new bytes. So every road that drops the take returns to
 * what the shop's latest read holds for this pid, and to « no note » only when
 * the shop holds none. `stockees` is required: a call site that forgot it would
 * erase her live note from her screen again.
 */
function rendreNoteEnLigne(notes: ProductVoiceNotes, pid: string, stockees: unknown): ProductVoiceNotes {
  const enLigne = noteStockee(stockees, pid);
  return enLigne === null ? deleteNote(notes, pid) : { ...notes, [pid]: enLigne };
}

/** « Annuler » a live recording, an interrupted take, a take with no file. */
export function cancelRecording(notes: ProductVoiceNotes, pid: string, stockees: unknown): ProductVoiceNotes {
  if (noteOf(notes, pid).status !== 'recording') return notes;
  return rendreNoteEnLigne(notes, pid, stockees);
}

/** « Annuler » on a recorded take — drops the TAKE only; nothing is sent. */
export function dropTake(notes: ProductVoiceNotes, pid: string, stockees: unknown): ProductVoiceNotes {
  if (noteOf(notes, pid).status !== 'recorded') return notes;
  return rendreNoteEnLigne(notes, pid, stockees);
}

/** « Supprimer » — remove the note entirely, from ANY state. */
export function deleteNote(notes: ProductVoiceNotes, pid: string): ProductVoiceNotes {
  if (!(pid in notes)) return notes;
  const next = { ...notes };
  delete (next as Record<string, ProductVoiceNote>)[pid];
  return next;
}

/* --------------------------------------------------- the capture seam ---- */

export type MicPermission = 'granted' | 'denied';

/** The capture seam — capture ONLY (no persistence; that stays mocked). The
 * REAL implementation is `useVoiceCapture()` (voice-capture.ts, expo-audio);
 * the demo double below is for the Node tests, which cannot load a native
 * module. A future storage backend is a SEPARATE swap (publish → upload), so
 * this seam does not change when persistence lands. */
export interface VoiceRecorderAdapter {
  /** Ask for the mic (native prompt). Denial is a designed state, never a wall. */
  requestPermission(): Promise<MicPermission>;
  start(): Promise<void>;
  /** Resolves with the finished take — a real local file `url` + elapsed ms. */
  stop(): Promise<{ url: string | null; durationMs: number }>;
  /**
   * Play a recorded take back (her own voice, local file) or a stored note
   * (the service's url).
   *
   * `onEnd` fires when the take FINISHES on its own. Without it the screen has
   * no way to learn that playback stopped, so the button stays « Pause » over
   * silence for ever — the state the founder reported.
   *
   * VOIX-ÉTAT-2 (founder 2026-08-09): « the seconds are not counting ». `onTick`
   * is why they can now — the screen was showing `durationMs`, the take's TOTAL,
   * frozen, for the whole of playback. It reports the position in whole seconds,
   * straight off the player's own status.
   *
   * VOIX-CARTE (founder 2026-08-13): `onEchec` fires ONCE when the source
   * fails to load — expo-audio surfaces no error to JS, so without this the
   * screen keeps saying « Pause » over permanent silence. `stage` names which
   * detector saw it ('idle' = the player's error terminal, 'delai' = the
   * watchdog); it is diagnostic, never product copy.
   */
  play(
    url: string,
    onEnd?: () => void,
    onTick?: (seconds: number) => void,
    onEchec?: (stage: 'idle' | 'delai') => void,
  ): Promise<void>;
  stopPlayback(): Promise<void>;
}

/**
 * DEMO-FED double — for the Node reducer tests ONLY (a native recorder cannot
 * run under vitest). Grants permission, captures nothing (url null) but measures
 * real elapsed time so durations are honest, and no-ops playback. The app uses
 * the real expo-audio adapter; this never ships in a screen. `now` is injectable
 * so the duration is deterministically testable.
 */
export function createDemoRecorder(now: () => number = () => Date.now()): VoiceRecorderAdapter {
  let startedAt: number | null = null;
  return {
    requestPermission() {
      return Promise.resolve('granted');
    },
    start() {
      startedAt = now();
      return Promise.resolve();
    },
    stop() {
      const elapsed = startedAt === null ? 0 : Math.max(0, now() - startedAt);
      startedAt = null;
      return Promise.resolve({ url: null, durationMs: elapsed });
    },
    play(_url: string, _onEnd?: () => void, _onTick?: (seconds: number) => void) {
      return Promise.resolve();
    },
    stopPlayback() {
      return Promise.resolve();
    },
  };
}

/** « m:ss » — a short note reads « 0:08 »; never a bare number (mirrors buyer). */
export function fmtVoiceDuration(durationMs: number): string {
  const total = Math.max(0, Math.round(durationMs / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * ═══ WHAT THE SHOP ALREADY HOLDS, BROUGHT ONTO THE SCREEN ═══
 *
 * Founder, 2026-08-12: « when I record an audio and tap publier it does not show
 * on the product as a recorded audio and when I tap to listen I am not hearing
 * anything. »
 *
 * THE CAUSE: the controller's notes are React state seeded {@link DEFAULT_VOICE_NOTES}
 * — empty — and moved only by this session's record/publish flow. The service
 * stores the note on her shop (`Storefront.productNotes`, the same
 * `{status, url, durationMs}` shape) and nothing ever read it back onto the
 * screen. So the bytes were on the server and the card did not know: after any
 * relaunch every note read « Ajouter une note vocale » and there was no url for
 * the player to open, which is the silence he heard.
 *
 * THE RULE, and the only interesting part: A TAKE IN HER HANDS ALWAYS WINS. If
 * she is recording, reviewing or publishing this pid right now, the stored note
 * is ignored — a read landing mid-take must never overwrite the take. Anything
 * else (`none`, or an older `ready`) adopts what the shop holds.
 *
 * IT RETURNS `local` UNCHANGED WHEN NOTHING MOVES, by identity. The caller
 * runs this in an effect and stores the result; a fresh object every pass would
 * re-render forever.
 *
 * A MALFORMED STORED ROW IS DROPPED, never rendered half-formed: a note with no
 * usable url is a play button over silence, which is the bug this closes.
 */
const EN_COURS: readonly ProductVoiceStatus[] = ['recording', 'recorded', 'pending'];

/** One stored row, read WHOLE OR NOTHING. `ready` is the only status a shop can
 *  hold — the others are in-session steps — and it is worth nothing without an
 *  address. Shared by the merge and by {@link noteStockee}, so the two can never
 *  disagree about what counts as a live note. */
function rangeeValide(brut: unknown): ProductVoiceNote | null {
  if (brut === null || typeof brut !== 'object') return null;
  const r = brut as Record<string, unknown>;
  const status = r['status'];
  const url = r['url'];
  const durationMs = r['durationMs'];
  if (status !== 'ready' || typeof url !== 'string' || url === '') return null;
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) return null;
  return { status: 'ready', url, durationMs };
}

/** REDESIGN-R4 R41/R42 — the live note her shop holds for `pid` (its latest
 *  read), or null when it holds none or the row is not playable. */
export function noteStockee(stockees: unknown, pid: string): ProductVoiceNote | null {
  if (pid === '' || stockees === null || typeof stockees !== 'object' || !Object.hasOwn(stockees, pid)) return null;
  return rangeeValide((stockees as Record<string, unknown>)[pid]);
}

export function fusionnerNotesStockees(
  local: ProductVoiceNotes,
  stockees: unknown,
): ProductVoiceNotes {
  if (stockees === null || typeof stockees !== 'object') return local;
  // Mutable inside, Readonly out — the map's own type forbids assignment.
  let suivant: Record<string, ProductVoiceNote> | null = null;
  for (const [pid, brut] of Object.entries(stockees as Record<string, unknown>)) {
    if (pid === '') continue;
    const stockee = rangeeValide(brut);
    if (stockee === null) continue;
    const courant = noteOf(local, pid);
    if (EN_COURS.includes(courant.status)) continue; // her take wins, always
    if (courant.status === 'ready' && courant.url === stockee.url && courant.durationMs === stockee.durationMs) continue;
    suivant ??= { ...local };
    suivant[pid] = stockee;
  }
  return suivant ?? local;
}

/**
 * VOIX-LIMITE-1 (AUDIT-SHOP-2 F-48) — THE PHONE'S CAP IS THE SERVICE'S CAP.
 *
 * The service refuses a note past one minute (`AUDIO_MAX_DURATION_MS`,
 * media/service.ts) — and the phone had no cap of its own, so she could talk
 * for three minutes and only learn at Publier, as « réessayez ». The take now
 * stops by itself here; the value is pinned equal to the service's by test
 * (`test/voice.test.ts`), never a second copy that drifts.
 */
export const VOIX_MAX_MS = 60_000;

/**
 * A refused publish, named. `too_large` and `bad_duration` are the service
 * saying the take can NEVER be accepted as it is — a retry sentence would be
 * a lie told politely; she is told to redo it shorter. Everything else keeps
 * the transient sentence (a hiccup, a dead network).
 */
export function voixRefusToastKey(reason: string): string {
  return reason === 'too_large' || reason === 'bad_duration' ? 'k.voix.toast_trop_longue' : 'k.voix.toast_echec';
}
