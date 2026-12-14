/**
 * NOTES VOCALES (per-product) — the reducer + seam gates.
 *
 * The founder's rules as assertions: optional per product; record → recorded →
 * publish; re-record and delete both possible from any state; and the HONESTY
 * law — with no backend a published note is `pending`, NEVER `ready`/« en ligne ».
 * The reducer is pure and lives with no react-native import, so drift fails here
 * (Node), never on a device.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VOICE_NOTES, NONE_NOTE, cancelRecording, createDemoRecorder, deleteNote, dropTake, failPublish, fmtVoiceDuration, fusionnerNotesStockees, noteOf, noteStockee, publishNote, readyNote, startRecording, stopRecording, type ProductVoiceNotes, type ProductVoiceStatus } from '../src/vitrine/customize/voice';

const TAKE = { url: null, durationMs: 8_000 };

describe('the demo seed is empty — nothing is pre-published', () => {
  it('DEFAULT_VOICE_NOTES has no notes; an unknown pid resolves to NONE', () => {
    expect(Object.keys(DEFAULT_VOICE_NOTES)).toHaveLength(0);
    expect(noteOf(DEFAULT_VOICE_NOTES, 'p1')).toEqual(NONE_NOTE);
  });
});

describe('the record → recorded → publish cycle', () => {
  it('records, stops with the take, then publishes to PENDING (never ready)', () => {
    let n: ProductVoiceNotes = startRecording(DEFAULT_VOICE_NOTES, 'p1');
    expect(noteOf(n, 'p1').status).toBe('recording');
    n = stopRecording(n, 'p1', TAKE);
    expect(noteOf(n, 'p1')).toMatchObject({ status: 'recorded', durationMs: 8_000, url: null });
    n = publishNote(n, 'p1');
    expect(noteOf(n, 'p1').status).toBe('pending'); // HONESTY: pending, not « en ligne »
  });

  it('a note is per-product — publishing p1 never touches p2', () => {
    let n: ProductVoiceNotes = stopRecording(startRecording(DEFAULT_VOICE_NOTES, 'p1'), 'p1', TAKE);
    n = publishNote(n, 'p1');
    expect(noteOf(n, 'p2').status).toBe('none');
  });
});

describe('illegal transitions are no-ops (a stray tap never corrupts state)', () => {
  it('stop without recording, publish without a recorded take — both unchanged', () => {
    expect(stopRecording(DEFAULT_VOICE_NOTES, 'p1', TAKE)).toBe(DEFAULT_VOICE_NOTES);
    expect(publishNote(DEFAULT_VOICE_NOTES, 'p1')).toBe(DEFAULT_VOICE_NOTES);
    // publish is refused on a recording (only a `recorded` take publishes)
    const rec = startRecording(DEFAULT_VOICE_NOTES, 'p1');
    expect(publishNote(rec, 'p1')).toBe(rec);
    // starting a record while already recording is a no-op (same reference)
    expect(startRecording(rec, 'p1')).toBe(rec);
  });
});

describe('re-record and delete are possible from any kept state', () => {
  it('re-record (a start on an existing note) returns to recording', () => {
    const pending = publishNote(stopRecording(startRecording(DEFAULT_VOICE_NOTES, 'p1'), 'p1', TAKE), 'p1');
    expect(noteOf(pending, 'p1').status).toBe('pending');
    const again = startRecording(pending, 'p1');
    expect(noteOf(again, 'p1').status).toBe('recording');
  });

  it('delete removes the note from a recorded, a pending, and a recording state', () => {
    const recorded = stopRecording(startRecording(DEFAULT_VOICE_NOTES, 'p1'), 'p1', TAKE);
    expect('p1' in deleteNote(recorded, 'p1')).toBe(false);
    const pending = publishNote(recorded, 'p1');
    expect('p1' in deleteNote(pending, 'p1')).toBe(false);
    const recording = startRecording(DEFAULT_VOICE_NOTES, 'p1');
    expect('p1' in cancelRecording(recording, 'p1', {})).toBe(false); // cancel drops the in-progress take (the shop holds no note)
  });
});

describe('HONESTY — no LOCAL action reaches `ready`; only the service does', () => {
  /**
   * PIN EVOLVED (VOIX-PRODUIT, 2026-08-03). It used to read « the reducer never
   * emits `ready` », which was true when nothing could store a note. Now
   * `readyNote` exists, and leaving the old name would have been a test whose
   * title lied about what it protects.
   *
   * THE CLAIM THAT ACTUALLY MATTERS IS UNCHANGED and is what is asserted here:
   * SHE cannot publish herself into « en ligne ». `ready` is reachable only by
   * handing over a url the service minted — which no amount of tapping can
   * produce.
   */
  it('no sequence of record/stop/publish/re-record ever produces the buyer-only `ready` status', () => {
    const seen = new Set<ProductVoiceStatus>();
    let n: ProductVoiceNotes = DEFAULT_VOICE_NOTES;
    const record = (): void => { n = startRecording(n, 'p1'); seen.add(noteOf(n, 'p1').status); };
    const stop = (): void => { n = stopRecording(n, 'p1', TAKE); seen.add(noteOf(n, 'p1').status); };
    const publish = (): void => { n = publishNote(n, 'p1'); seen.add(noteOf(n, 'p1').status); };
    record(); stop(); publish(); record(); stop(); publish();
    expect(seen.has('ready')).toBe(false);
    expect([...seen].sort()).toEqual(['pending', 'recorded', 'recording']);
  });

  it('`readyNote` is the ONLY door to `ready`, and it cannot be opened without a service url', () => {
    let n = publishNote(stopRecording(startRecording(DEFAULT_VOICE_NOTES, 'p1'), 'p1', TAKE), 'p1');
    expect(noteOf(n, 'p1').status).toBe('pending');
    // A blank url changes NOTHING — « ready » with nothing to play is the exact
    // dead-button defect the buyer projection also refuses.
    expect(readyNote(n, 'p1', '')).toBe(n);
    n = readyNote(n, 'p1', 'https://media/notes/p1.m4a');
    expect(noteOf(n, 'p1').status).toBe('ready');
    // …and the url stored is the SERVICE's, never the local file the phone had.
    expect(noteOf(n, 'p1').url).toBe('https://media/notes/p1.m4a');
    expect(noteOf(n, 'p1').url).not.toBe(TAKE.url);
  });

  it('only a PENDING note can be confirmed — a recorded one was never published', () => {
    const recorded = stopRecording(startRecording(DEFAULT_VOICE_NOTES, 'p1'), 'p1', TAKE);
    expect(readyNote(recorded, 'p1', 'https://media/x.m4a')).toBe(recorded);
    // and confirming twice is a no-op, not a second write
    const ready = readyNote(publishNote(recorded, 'p1'), 'p1', 'https://media/x.m4a');
    expect(readyNote(ready, 'p1', 'https://media/y.m4a')).toBe(ready);
  });

  it('A FAILED UPLOAD GOES BACK TO `recorded` — never left pending forever', () => {
    // There is no retry queue in this app. A note stuck « publiée dès que le
    // réseau revient » that will never publish is the queued-means-done lie told
    // slowly; the take is still on the phone, so `recorded` is the true state
    // and « Publier » is right there to tap again.
    const pending = publishNote(stopRecording(startRecording(DEFAULT_VOICE_NOTES, 'p1'), 'p1', TAKE), 'p1');
    const back = failPublish(pending, 'p1');
    expect(noteOf(back, 'p1').status).toBe('recorded');
    expect(noteOf(back, 'p1').url).toBe(TAKE.url); // the take SURVIVED
    // it refuses from any other state, so it can never undo a confirmed note
    const ready = readyNote(pending, 'p1', 'https://media/x.m4a');
    expect(failPublish(ready, 'p1')).toBe(ready);
  });
});

describe('the demo double satisfies the full capture seam (Node — no native module)', () => {
  it('stop() returns the elapsed duration and a null url (demo captures nothing)', async () => {
    let clock = 1_000;
    const rec = createDemoRecorder(() => clock);
    await rec.start();
    clock = 9_500; // 8.5 s later
    const take = await rec.stop();
    expect(take).toEqual({ url: null, durationMs: 8_500 });
  });

  it('requestPermission resolves granted; play/stopPlayback are no-ops that resolve', async () => {
    const rec = createDemoRecorder();
    await expect(rec.requestPermission()).resolves.toBe('granted');
    await expect(rec.play('file:///take.m4a')).resolves.toBeUndefined();
    await expect(rec.stopPlayback()).resolves.toBeUndefined();
  });
});

describe('fmtVoiceDuration — m:ss, mirrors the buyer formatter', () => {
  it('formats short and long', () => {
    expect(fmtVoiceDuration(8_000)).toBe('0:08');
    expect(fmtVoiceDuration(1_100)).toBe('0:01');
    expect(fmtVoiceDuration(72_000)).toBe('1:12');
  });
});

/**
 * ═══ VOIX-ÉTAT-2 — HER OWN NOTE'S CLOCK (founder report 2026-08-09) ═══
 *
 * « the seconds are not counting ». On this screen the number was
 * `fmtVoiceDuration(n.durationMs)` — the take's TOTAL — printed identically
 * before, during and after playback, in BOTH controls.
 *
 * HONEST LIMIT, STATED RATHER THAN HIDDEN: the sheet is a React screen over
 * `expo-audio`, a NATIVE module — neither can be executed under vitest, so
 * unlike the buyer PWA (which gets a real-browser e2e for the same fix) this
 * one is pinned at its call sites. What is executable — the adapter contract
 * and the demo double — is executed.
 */
describe('VOIX-ÉTAT-2 — the reseller’s note counts while it plays', () => {
  const dir = join(import.meta.dirname, '..', 'src', 'vitrine', 'customize');
  const sheet = readFileSync(join(dir, 'voice-sheet.tsx'), 'utf8');
  const capture = readFileSync(join(dir, 'voice-capture.ts'), 'utf8');

  it('the adapter seam CARRIES a position, not just an end', () => {
    // The demo double must accept it too, or the real adapter is the only
    // implementation of an interface the tests cannot hold.
    const rec = createDemoRecorder();
    expect(rec.play.length, 'play(url, onEnd, onTick)').toBe(3);
  });

  it('the real adapter reports the position off the SAME status event', () => {
    expect(capture).toContain("p.addListener('playbackStatusUpdate'");
    expect(capture).toContain('onTick?.(Math.max(0, Math.floor(st.currentTime)))');
    // …and the end still short-circuits, so a finished take reports rest, not 0:00 forever.
    expect(capture).toContain('if (st.didJustFinish) { onEnd?.(); return; }');
  });

  it('the controller passes a tick, and guards it against the take she left', () => {
    expect(sheet).toContain('(sec) => { if (playingPidRef.current === pid) setPlayingSec(sec); }');
    expect(sheet).toContain('playingPidRef.current = pid;');
  });

  it('BOTH controls read the live clock — the frozen total is gone from each', () => {
    expect(sheet).toContain('const horloge = fmtVoiceDuration(playing ? ctl.playingSec * 1000 : n.durationMs);');
    expect(sheet).toContain('<Text style={S.vEcouteDur}>{horloge}</Text>');
    expect(sheet).toContain('<Text style={S.vDur}>{horloge}</Text>');
    expect(sheet, 'a control still printing the static total').not.toContain('fmtVoiceDuration(n.durationMs)}<');
  });

  it('every path that ends playback also clears the clock — NAMED, not counted', () => {
    // The first cut of this test counted `setPlayingSec(0)` occurrences and
    // demanded four. There are exactly four and ONE OF THEM IS THE START PATH,
    // so the count was satisfiable without a single end path clearing anything
    // (verifier, 2026-08-09 — project failure mode #7). Each end path is now
    // named and matched with its own trigger.
    const bloc = (depuis: string, taille = 260): string =>
      sheet.slice(sheet.indexOf(depuis), sheet.indexOf(depuis) + taille);
    expect(sheet.indexOf('if (playingPid === pid) {'), 'the stop-toggle anchor').toBeGreaterThan(-1);
    expect(bloc('if (playingPid === pid) {'), 'stop-toggle').toContain('setPlayingSec(0)');
    expect(bloc('() => {\n          if (playingPidRef.current === pid) playingPidRef.current = null;'), 'natural end')
      .toContain('setPlayingSec(0)');
    expect(bloc('deleteRec: (pid) => {'), 'delete').toContain('setPlayingSec(0)');
  });

  it('the controller memo DEPENDS on the clock — the whole fix died without it', () => {
    // What this replaces: the deps list omitted `playingSec`, nothing else in
    // it changed during a take, and the memo handed back a CACHED controller —
    // so both controls read « 0:00 » for the entire note, worse than the frozen
    // total they replaced. 18 source-scan tests passed over it. There is no
    // eslint in this workspace, so exhaustive-deps never ran; this is the pin
    // that stands in its place.
    const deps = /}, \[([^\]]*)\]\);/.exec(sheet.slice(sheet.indexOf('return useMemo<VoiceNotesController>')));
    expect(deps, 'the controller memo deps array must be findable').not.toBeNull();
    expect(deps![1]).toContain('playingSec');
  });
});

/**
 * ═══ FUSIONNER — the shop's stored notes, and the one thing that outranks them ═══
 *
 * Founder, 2026-08-12: a note recorded and published did not show on the card
 * and played nothing. The controller only ever knew this session's takes; the
 * shop's `productNotes` was never read back onto the screen.
 *
 * The merge itself is trivial. What these pin is the JUDGEMENT around it: a take
 * in her hands is never overwritten by a read that lands mid-record, a stored
 * row without a usable url is dropped rather than rendered as a play button over
 * silence, and nothing-moved returns the SAME OBJECT — because the caller runs
 * this in an effect and a fresh object every pass would re-render forever.
 */
describe('fusionnerNotesStockees — what the shop holds, safely', () => {
  const URL_A = 'https://media.test/voice/a.m4a';
  const PRETE = { status: 'ready', url: URL_A, durationMs: 8_000 } as const;

  it('adopts a stored note for a product the session knows nothing about', () => {
    const out = fusionnerNotesStockees({}, { 'pv-1': PRETE });
    expect(out['pv-1']).toEqual({ status: 'ready', url: URL_A, durationMs: 8_000 });
  });

  it('NEVER overwrites a take she is holding — recording, reviewing or publishing', () => {
    for (const status of ['recording', 'recorded', 'pending'] as const) {
      const local = { 'pv-1': { status, url: 'file:///take.m4a', durationMs: 3_000 } };
      const out = fusionnerNotesStockees(local, { 'pv-1': PRETE });
      expect(out['pv-1'], `a ${status} take is hers until it settles`).toEqual(local['pv-1']);
      expect(out, 'and nothing moved, so the same object comes back').toBe(local);
    }
  });

  it('replaces an OLDER ready note when the shop holds a different one', () => {
    const local = { 'pv-1': { status: 'ready' as const, url: 'https://media.test/voice/old.m4a', durationMs: 2_000 } };
    const out = fusionnerNotesStockees(local, { 'pv-1': PRETE });
    expect(out['pv-1']?.url).toBe(URL_A);
  });

  it('returns the SAME OBJECT when nothing moves — or the effect loops forever', () => {
    const local = { 'pv-1': { ...PRETE } };
    expect(fusionnerNotesStockees(local, { 'pv-1': PRETE })).toBe(local);
    expect(fusionnerNotesStockees(local, {})).toBe(local);
    expect(fusionnerNotesStockees(local, null)).toBe(local);
    expect(fusionnerNotesStockees(local, 'nonsense')).toBe(local);
  });

  it('DROPS a malformed row rather than rendering a play button over silence', () => {
    const bad: Record<string, unknown> = {
      'pv-no-url': { status: 'ready', url: '', durationMs: 8_000 },
      'pv-null-url': { status: 'ready', url: null, durationMs: 8_000 },
      'pv-bad-duration': { status: 'ready', url: URL_A, durationMs: 'huit' },
      'pv-negative': { status: 'ready', url: URL_A, durationMs: -1 },
      'pv-not-ready': { status: 'pending', url: URL_A, durationMs: 8_000 },
      'pv-not-object': 'nope',
    };
    const out = fusionnerNotesStockees({}, bad);
    expect(Object.keys(out), 'not one of these is playable').toEqual([]);
  });
});

/**
 * VOIX-LIMITE-1 (AUDIT-SHOP-2 F-48) — the phone's cap IS the service's cap,
 * and a refusal maps to its own sentence.
 */
describe('VOIX-LIMITE-1 — the cap and the named refusal', () => {
  it('VOIX_MAX_MS equals the service\'s AUDIO_MAX_DURATION_MS — one minute, read off the service source, never a second copy that drifts', async () => {
    const { VOIX_MAX_MS } = await import('../src/vitrine/customize/voice');
    const svc = readFileSync(join(import.meta.dirname, '../../../services/storefront-service/src/media/service.ts'), 'utf8');
    const m = /export const AUDIO_MAX_DURATION_MS = ([\d_]+);/.exec(svc);
    expect(m, 'the service constant must be found').not.toBeNull();
    expect(VOIX_MAX_MS).toBe(Number(m![1]!.replace(/_/g, '')));
  });

  it('too_large and bad_duration name the length; everything else keeps the transient sentence', async () => {
    const { voixRefusToastKey } = await import('../src/vitrine/customize/voice');
    expect(voixRefusToastKey('too_large')).toBe('k.voix.toast_trop_longue');
    expect(voixRefusToastKey('bad_duration')).toBe('k.voix.toast_trop_longue');
    for (const r of ['offline', 'http_502', 'not_confirmed', 'storefront_absent', 'unsupported_type', '']) {
      expect(voixRefusToastKey(r), r).toBe('k.voix.toast_echec');
    }
  });
});

/**
 * REDESIGN-R4 R41/R42 — A TAKE THAT ENDS WITHOUT THE SERVICE'S YES GIVES BACK
 * THE NOTE HER SHOP STILL SERVES.
 *
 * Before: a replacement take overwrote her live note on the phone, and
 * « Annuler » (or an interrupted take, or a take with no file) deleted the pid —
 * her screen said « no note » while buyers still heard the old one. These pin
 * the pure half: every road that drops a take returns to the shop's latest
 * read for that pid, validated exactly as the merge validates, and to « none »
 * only when the shop holds nothing playable.
 */
describe('R41/R42 — dropping a take returns to what the shop serves', () => {
  const URL_LIVE = 'https://media.test/voice/live.m4a';
  const LIVE = { status: 'ready', url: URL_LIVE, durationMs: 8_000 } as const;
  const PRISE = { url: 'file:///take.m4a', durationMs: 5_000 };
  const live = (): ProductVoiceNotes => fusionnerNotesStockees({}, { p1: LIVE });

  it('CONTROL — the replacement take really did overwrite the live note on the phone', () => {
    const rec = startRecording(live(), 'p1');
    expect(noteOf(rec, 'p1')).toEqual({ status: 'recording', url: null, durationMs: 0 });
  });

  it('cancel while recording, WITH a live note: the same live note comes back', () => {
    const rec = startRecording(live(), 'p1');
    expect(noteOf(cancelRecording(rec, 'p1', { p1: LIVE }), 'p1')).toEqual(LIVE);
  });

  it('cancel while recording, WITHOUT a live note: no note (an empty read, no read, a malformed row)', () => {
    const rec = startRecording(DEFAULT_VOICE_NOTES, 'p1');
    for (const stockees of [{}, undefined, null, { p1: { status: 'ready', url: '', durationMs: 1 } }, { p1: { status: 'pending', url: URL_LIVE, durationMs: 1 } }, { p2: LIVE }]) {
      expect('p1' in cancelRecording(rec, 'p1', stockees), JSON.stringify(stockees)).toBe(false);
    }
  });

  it('drop a RECORDED take, with and without a live note — the take goes, the shop’s note stays', () => {
    const avec = stopRecording(startRecording(live(), 'p1'), 'p1', PRISE);
    expect(noteOf(avec, 'p1').status).toBe('recorded');
    expect(noteOf(dropTake(avec, 'p1', { p1: LIVE }), 'p1')).toEqual(LIVE);
    const sans = stopRecording(startRecording(DEFAULT_VOICE_NOTES, 'p1'), 'p1', PRISE);
    expect('p1' in dropTake(sans, 'p1', {})).toBe(false);
  });

  it('drop is ONLY for a recorded take — any other state is untouched, by identity', () => {
    const rec = startRecording(DEFAULT_VOICE_NOTES, 'p1');
    expect(dropTake(rec, 'p1', { p1: LIVE })).toBe(rec);
    const pending = publishNote(stopRecording(rec, 'p1', PRISE), 'p1');
    expect(dropTake(pending, 'p1', { p1: LIVE })).toBe(pending);
    const pret = live();
    expect(dropTake(pret, 'p1', {})).toBe(pret);
    expect(cancelRecording(pret, 'p1', {})).toBe(pret);
  });

  it('only the asked pid moves — another product’s live note is never touched', () => {
    const deux = startRecording(fusionnerNotesStockees({}, { p1: LIVE, p2: LIVE }), 'p1');
    const apres = cancelRecording(deux, 'p1', { p1: LIVE, p2: LIVE });
    expect(apres['p2']).toBe(deux['p2']);
  });

  it('a FAILED upload of a replacement keeps the take (`recorded`), never the old note and never none', () => {
    const pending = publishNote(stopRecording(startRecording(live(), 'p1'), 'p1', PRISE), 'p1');
    expect(noteOf(failPublish(pending, 'p1'), 'p1')).toEqual({ status: 'recorded', ...PRISE });
  });

  it('noteStockee reads one pid with the merge’s own rule — and never an inherited key', () => {
    expect(noteStockee({ p1: LIVE }, 'p1')).toEqual(LIVE);
    expect(noteStockee({ p1: LIVE }, 'p2')).toBeNull();
    expect(noteStockee({ p1: { ...LIVE, durationMs: -1 } }, 'p1')).toBeNull();
    expect(noteStockee({ p1: LIVE }, '')).toBeNull();
    expect(noteStockee({}, 'constructor')).toBeNull();
    expect(noteStockee('nonsense', 'p1')).toBeNull();
  });
});
