import type { Screen } from './rendu';

/**
 * REDESIGN-R4 phase 1 — the two screens that now follow an accepted access
 * code: « Qu'aimeriez-vous vendre ? » (R06, only for an account with no
 * rayons) and « Votre première boutique » (R07). Walks whose subject is the
 * door itself (a refusal, a late refresh, a ceiling) used to land straight on
 * the accueil after the code; they now pass these two the way she would —
 * « Plus tard », then « Passer pour le moment » — and go on asserting what
 * they always asserted. This presses REAL controls on the mounted App; it
 * stubs nothing. `rendu-depart` walks the two screens themselves.
 */
export async function passerLeDepart(screen: Screen, n = 12): Promise<void> {
  for (let i = 0; i < n && !screen.shows("Qu'aimeriez-vous vendre ?") && !screen.shows('Votre première boutique'); i += 1) {
    await screen.settle();
  }
  if (screen.shows("Qu'aimeriez-vous vendre ?")) {
    await screen.press('Plus tard');
    for (let i = 0; i < n && !screen.shows('Votre première boutique'); i += 1) await screen.settle();
  }
  if (screen.shows('Passer pour le moment')) {
    await screen.press('Passer pour le moment');
    await screen.settle();
  }
}
