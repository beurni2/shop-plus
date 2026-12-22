import { describe, expect, it } from 'vitest';
import { ECART_DOUBLE_TAPE_MS, garderDoubleTape, RAYON_DOUBLE_TAPE_PX } from '../src/double-tape';

/**
 * DOUBLE-TAPE-1 — the guard's rule, on a stand-in window that only holds the
 * one listener, the marks of the screen standing and the names of its controls.
 * The real screens, under real touch taps, are in e2e/double-tape.spec.ts.
 */
function fenetre() {
  let ecoute: ((ev: MouseEvent) => void) | undefined;
  let capture: unknown;
  let marques: Record<string, string>[] = [];
  let actions: string[] = [];
  const el = (m: Record<string, string>) => ({ getAttribute: (k: string) => m[k] ?? null });
  const win = {
    addEventListener: (type: string, f: (ev: MouseEvent) => void, c: unknown) => {
      if (type === 'click') { ecoute = f; capture = c; }
    },
    document: {
      querySelectorAll: (sel: string) =>
        sel === '[data-action]' ? actions.map((a) => el({ 'data-action': a })) : marques.map(el),
    },
  };
  garderDoubleTape(win as unknown as Window);
  return {
    capture: () => capture,
    montrer: (...m: Record<string, string>[]) => { marques = m; },
    /** The controls on the page now. */
    commandes: (...a: string[]) => { actions = a; },
    /** true = the tap reached the page. */
    taper: (t: number, x = 100, y = 600, detail = 1, pointerType = 'touch', action?: string): boolean => {
      let passe = true;
      let bloque = false;
      const target = { closest: () => (action === undefined ? null : el({ 'data-action': action })) };
      ecoute!({ target, detail, pointerType, timeStamp: t, clientX: x, clientY: y, preventDefault: () => { bloque = true; }, stopImmediatePropagation: () => { passe = false; } } as unknown as MouseEvent);
      expect(bloque, 'a dropped tap is dropped whole: no listener, no link').toBe(!passe);
      return passe;
    },
  };
}
const C4 = { 'data-screen': 'C4' };
const C5 = { 'data-screen': 'C5', 'data-etat': 'choix' };

describe('DOUBLE-TAPE-1 — a tap meant for the screen that is gone', () => {
  it('is dropped when it follows in the same place while the screen changed, and the next deliberate one passes', () => {
    const f = fenetre();
    expect(f.capture(), 'seen before any screen’s own listener').toBe(true);
    f.montrer(C4);
    expect(f.taper(1_000)).toBe(true);
    f.montrer(C5);
    expect(f.taper(1_120)).toBe(false);
    expect(f.taper(1_120 + ECART_DOUBLE_TAPE_MS)).toBe(true);
  });

  it('a burst is dropped to its end: each tap counts from the one before', () => {
    const f = fenetre();
    f.montrer(C4);
    f.taper(1_000);
    f.montrer(C5);
    for (const t of [1_300, 1_600, 1_900, 2_200]) expect(f.taper(t), String(t)).toBe(false);
    expect(f.taper(2_700)).toBe(true);
  });

  it('the same screen keeps every tap: a stepper pressed fast counts each press', () => {
    const f = fenetre();
    f.montrer(C5);
    for (const t of [1_000, 1_080, 1_160, 1_240]) expect(f.taper(t)).toBe(true);
  });

  it('a tap elsewhere on the new screen is hers', () => {
    const f = fenetre();
    f.montrer(C4);
    f.taper(1_000, 100, 600);
    f.montrer(C5);
    expect(f.taper(1_200, 100, 600 - RAYON_DOUBLE_TAPE_PX - 1)).toBe(true);
  });

  it('a mouse: the second click of the browser’s own double-click is dropped, a click it counts as single is hers', () => {
    for (const [detail, passe] of [[2, false], [1, true]] as const) {
      const f = fenetre();
      f.montrer(C4);
      f.taper(1_000, 100, 600, 1, 'mouse');
      f.montrer(C5);
      expect(f.taper(1_100, 100, 600, detail, 'mouse'), `count ${detail}`).toBe(passe);
    }
  });

  it('a browser that does not say what pressed is read like a finger', () => {
    const f = fenetre();
    f.montrer(C4);
    f.taper(1_000, 100, 600, 1, '');
    f.montrer(C5);
    expect(f.taper(1_100, 100, 600, 1, '')).toBe(false);
  });

  it('a key or a screen reader’s activation (no tap count) is never dropped', () => {
    const f = fenetre();
    f.montrer(C4);
    f.taper(1_000);
    f.montrer(C5);
    expect(f.taper(1_050, 100, 600, 0)).toBe(true);
  });

  it('a face with no mark of its own: gone once the control she tapped is no longer on the page, standing while it is', () => {
    for (const [apres, passe] of [[['motif'], false], [['porte-bon', 'porte-probleme'], true]] as const) {
      const f = fenetre();
      f.montrer({ 'data-screen': 'C8' });
      f.commandes('porte-bon', 'porte-probleme');
      expect(f.taper(1_000, 100, 600, 1, 'touch', 'porte-probleme')).toBe(true);
      f.commandes(...apres);
      expect(f.taper(1_100, 100, 600, 1, 'touch', apres[0]), apres.join()).toBe(passe);
      expect(f.taper(1_200, 100, 600, 1, 'touch', apres[0]), 'and to the end of the burst').toBe(passe);
    }
  });

  it('each mark tells a screen from the next: the step, its state, a sheet over it and the sheet’s own face', () => {
    const paires: [Record<string, string>[], Record<string, string>[]][] = [
      [[{ 'data-screen': 'C3' }], [C4]],
      [[C5], [{ 'data-screen': 'C5', 'data-etat': 'envoi' }]],
      [[{ 'data-screen': 'REFUS', 'data-motif': 'a' }], [{ 'data-screen': 'REFUS', 'data-motif': 'b' }]],
      [[C4], [C4, { 'data-role': 'feuille', 'data-feuille': 'voix' }]],
      [[{ 'data-feuille': 'voix' }], [{ 'data-feuille': 'quartier' }]],
      [[{ 'data-couche': 'a' }], [{ 'data-couche': 'b' }]],
      [[{ 'data-role': 'liste-sheet', 'data-face': 'gestion' }], [{ 'data-role': 'liste-sheet', 'data-face': 'fermer' }]],
      [[{ 'data-role': 'galerie' }], [{ 'data-role': 'liste-sheet' }]],
    ];
    for (const [avant, apres] of paires) {
      const f = fenetre();
      f.montrer(...avant);
      f.taper(1_000);
      f.montrer(...apres);
      expect(f.taper(1_100), JSON.stringify(apres)).toBe(false);
    }
  });
});
