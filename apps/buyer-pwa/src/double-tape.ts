/**
 * ═══ DOUBLE-TAPE-1 — A SECOND TAP NEVER ACTS ON THE NEXT SCREEN ═══
 *
 * Her « Continuer » changes the screen under her finger at once. On a phone
 * that answers late, or out of habit, she taps twice: the second tap landed on
 * whatever the next screen had put in that place — a way to pay chosen for her,
 * a sheet opened, « Le produit est conforme » said at her door. So a tap that
 * comes right after another, in the same place, once the face she tapped is
 * gone, is dropped. It was meant for what is no longer there.
 *
 * The face is gone when the marks of what stands have changed (the step, a
 * sheet over it), or when the control she tapped is no longer on the page: the
 * map over her address, the problem list at her door carry no mark of their
 * own, and each takes away the button that opened it.
 *
 * A second tap on the SAME face is hers (a stepper, a heart) and passes; so
 * does a key or a screen reader's own activation, which carries no tap count.
 * With a mouse the browser does the counting: only the second click of what IT
 * calls a double-click is measured. Phones do not all count a finger's taps, so
 * those are told by time and place.
 *
 * Its memory is the page's: a tap that opens another page starts anew there.
 */
/** The longest gap between two taps of one gesture. */
export const ECART_DOUBLE_TAPE_MS = 500;
/** How far a finger strays between the two (one touch target). */
export const RAYON_DOUBLE_TAPE_PX = 48;

interface Tape {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  /** What was on screen when the finger came down. */
  readonly face: string;
  /** The control it came down on, by the name every control here carries. */
  readonly action: string | undefined;
}

const memeGeste = (avant: Tape, tape: Tape): boolean =>
  tape.t - avant.t < ECART_DOUBLE_TAPE_MS && Math.hypot(tape.x - avant.x, tape.y - avant.y) <= RAYON_DOUBLE_TAPE_PX;

/** Every screen and sheet standing, by the marks that tell one from another. */
const MARQUES = ['data-screen', 'data-etat', 'data-motif', 'data-role', 'data-couche', 'data-feuille', 'data-face'] as const;
const faceDebout = (doc: Document): string =>
  [...doc.querySelectorAll('[data-screen], [role="dialog"]')]
    .map((el) => MARQUES.map((m) => el.getAttribute(m) ?? '').join('.'))
    .join('|');

/** Installed once, before any screen: its listener must be the first to see a tap. */
export function garderDoubleTape(win: Window): void {
  const doc = win.document;
  const partie = (avant: Tape, tape: Tape): boolean =>
    tape.face !== avant.face ||
    (avant.action !== undefined && ![...doc.querySelectorAll('[data-action]')].some((el) => el.getAttribute('data-action') === avant.action));
  let derniere: Tape | undefined;
  win.addEventListener(
    'click',
    (ev) => {
      if (ev.detail === 0) return;
      const tape: Tape = {
        t: ev.timeStamp,
        x: ev.clientX,
        y: ev.clientY,
        face: faceDebout(doc),
        action: (ev.target as Element).closest('[data-action]')?.getAttribute('data-action') ?? undefined,
      };
      const premierClic = (ev as PointerEvent).pointerType === 'mouse' && ev.detail === 1;
      if (!premierClic && derniere !== undefined && memeGeste(derniere, tape) && partie(derniere, tape)) {
        // A third tap of the same burst is measured from this one, but still
        // against the face the burst began on.
        derniere = { ...tape, face: derniere.face, action: derniere.action };
        ev.preventDefault();
        ev.stopImmediatePropagation();
        return;
      }
      derniere = tape;
    },
    true,
  );
}
