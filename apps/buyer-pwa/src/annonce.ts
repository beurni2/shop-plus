/**
 * ═══ ANNONCES-1 — A SHORT NOTE IS SAID OUT LOUD ═══
 *
 * The short notes (« Dans votre panier, sur ce téléphone », « Votre note
 * vocale n'a pas pu être gardée ») show for a few seconds and go, and a blind
 * buyer's screen reader never read them: nothing marked them as news. A
 * status line that arrives together with its words is not read by every
 * screen reader, so ONE line is put on the page first, empty and out of
 * sight, and each note is written into it; it is emptied when the note goes.
 * The note she sees is hidden from the screen reader by its caller, so she
 * never hears it twice.
 */
const ID = 'sp-annonce';

function ligne(): HTMLElement | null {
  if (typeof document === 'undefined' || document.body === null) return null;
  const deja = document.getElementById(ID);
  if (deja !== null) return deja;
  const el = document.createElement('div');
  el.id = ID;
  el.setAttribute('role', 'status');
  // Out of sight, still read: its box is in the order sheet, which is on every page.
  el.className = ID;
  document.body.appendChild(el);
  return el;
}

/** Puts the empty line on the page before any note is written in it. */
export function preparerAnnonces(): void {
  ligne();
}

let ecrire: ReturnType<typeof setTimeout> | null = null;
let effacer: ReturnType<typeof setTimeout> | null = null;

/** Says `message` once, and empties the line after `dureeMs` (the note's own time on screen). */
export function annoncer(message: string, dureeMs: number): void {
  const el = ligne();
  if (el === null) return;
  if (ecrire !== null) clearTimeout(ecrire);
  if (effacer !== null) clearTimeout(effacer);
  // Emptied, then written a moment later: the same note twice is read twice.
  el.textContent = '';
  ecrire = setTimeout(() => {
    ecrire = null;
    el.textContent = message;
  }, 50);
  effacer = setTimeout(() => {
    effacer = null;
    el.textContent = '';
  }, dureeMs);
}
