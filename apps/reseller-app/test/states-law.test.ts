import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * WO-FP-SHOP · THE STATES-LAW LIST — every state the reseller surface renders
 * survives the Faso Premium reskin (honest states are designed states, §5). The
 * reskin changed the TOKEN layer, never the state logic, so each state below
 * must still render; this test is the enumerated proof (source-discipline — the
 * repo asserts the source, there being no RN renderer in the sandbox).
 *
 * NOT a state: the kit's <Skeleton> exists as a component but the demo world
 * loads synchronously, so no screen mounts a skeleton today — it is available,
 * not rendered. Listing it as a live state would be a lie (honest states law).
 */

const appDir = join(import.meta.dirname, '..');
const app = readFileSync(join(appDir, 'App.tsx'), 'utf8');
/** ACCUEIL-HONESTY-1 — the decisions moved here; the pins follow them. */
const feedScreen = readFileSync(join(appDir, 'src/sales/feed-screen.ts'), 'utf8');

describe('WO-FP-SHOP states-law — every existing rendered state survives the reskin', () => {
  it('EMPTY — the vitrine empty state (kit EmptyState + canon glyph + catalog copy)', () => {
    expect(app).toMatch(/<EmptyState\s+glyph=\{<IconVitrine/);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the empty vitrine says « Aucun produit ajouté » with its hint (R20) — same kit state, same catalog discipline.
    expect(app).toMatch(/title=\{t\('vitrine\.aucun_produit'\)\}/);
    expect(app).toMatch(/hint=\{t\('vitrine\.aucun_produit_aide'\)\}/);
  });

  /**
   * ACCUEIL-HONESTY-1 — THE CLAIM IS THE SAME, THE PIN MOVED WITH THE CODE.
   *
   * `ventes.vide_titre` and `ventes.vide_hint` used to be App.tsx literals, in
   * the ACCUEIL preview — the block that rendered `ventesListModel()` over
   * DEMO_SALES. That block is gone: accueil now paints her real feed and, when
   * there is no list, renders the FEED'S OWN sentence for whatever state it is
   * in. The empty state therefore lives in `feed-screen.ts`, which is where a
   * decision belongs; App.tsx only paints it.
   *
   * So the property is asserted in TWO places, exactly where each half now is,
   * and the state is still title + hint + a way forward.
   */
  it('EMPTY — the ventes empty state (title + hint + a way forward), decided in the model and painted by the screen', () => {
    expect(feedScreen).toMatch(/titreKey: 'ventes\.vide_titre'/);
    expect(feedScreen).toMatch(/hintKey: 'ventes\.vide_hint'/);
    // the way forward is an ACTION, so it stays in the screen. PIN EVOLVED
    // (REDESIGN-R4 R52): her first-sale card's two ways forward.
    expect(app).toMatch(/label=\{t\('ventes\.premiere_partager'\)\}/);
    expect(app).toMatch(/label=\{t\('ventes\.premiere_produits'\)\}/);
    // …and the screen must actually render whatever title/hint the model chose —
    // a model that decides an empty state nobody paints is not a state.
    expect(app).toMatch(/title=\{t\(e\.titreKey\)\}/);
    // PIN EVOLVED (REDESIGN-R4 phase 2): on the home the state is said inside
    // the « Ventes à suivre » card (a card inside a card would not read).
    expect(app).toMatch(/\{t\(accueil\.apercuEtatKey\)\}/);
  });

  /**
   * ACCUEIL-HONESTY-1 — the home screen's own honest states. Before this slice
   * it had none: it always had two FCFA figures to show, because both were
   * invented. Now the no-figure case is a designed state.
   */
  it('SILENCE — accueil shows a sentence instead of a figure when no honest number exists', () => {
    expect(app).toMatch(/accueil\.gains\.kind === 'chiffres' \? \(/);
    expect(app).toMatch(/styles\.ledgerSilence/);
    expect(app).toMatch(/\{t\(accueil\.gains\.titreKey\)\}/);
    expect(app).toMatch(/\{t\(accueil\.gains\.texteKey\)\}/);
    // AND THE DEMO SOURCES ARE NOT REACHABLE FROM THIS SCREEN AT ALL.
    // Asserted on the IMPORT, not on the word: a comment explaining why they
    // were removed is worth keeping, and a substring ban would forbid the
    // explanation while still permitting a re-import written differently.
    // Un-imported is the property — what cannot be named cannot be rendered.
    for (const demo of ['MONTHLY_NET_DEMO', 'enAttenteNet', 'ventesListModel']) {
      expect(app, `${demo} must not be imported by App.tsx`).not.toMatch(
        new RegExp(`^\\s*${demo},\\s*$`, 'm'),
      );
    }
  });

  it('PREVIEW/SANDBOX — the honest « aperçu » banner rides behind IS_PREVIEW', () => {
    expect(app).toMatch(/\{IS_PREVIEW && \(/);
    expect(app).toMatch(/styles\.previewBanner/);
    expect(app).toMatch(/t\('preview\.banner'\)/);
  });

  /**
   * RF-1c — THE RULING, recorded where the pin used to be.
   *
   * The « problème » encart was a DEMO state: `sales/ventes.ts` invented a
   * `probleme` status alongside `en_route` and `livrée`, none of which this
   * platform can prove. The ventes screen now reads the REAL feed, and the
   * real wire has no problem state — a `payment_failed` order never becomes a
   * sale at all, so there is nothing to render. Pinning a problem encart on
   * this screen would have forced a designed state for a condition that
   * cannot occur, which is the same lie in the other direction.
   *
   * The states-law property is UNCHANGED and better served: the screen now
   * carries MORE honest states than it did, and they are pinned below. When a
   * real failure path exists (E2–E3 refusal ladder / refunds), its designed
   * state comes back here with a wire behind it.
   */
  it('HONEST STATES — the real ventes screen designs every outcome it can reach', () => {
    // RESELLER-ACCOUNTS-1d — the entrance is the ACCOUNT (signup/login →
    // admission code → open). The pin follows the door: the account screens
    // mount inside the gate branch, and the legacy type-a-feed-code path has
    // NO SCREEN left anywhere. SESSION-VIE-1 — its one remaining call site is
    // not a screen: `adopterCompte` re-reads her feed with her ACTIVE session —
    // the one a LOGIN just minted, or (PORTE-VENTES-1) the one a signup wrote
    // to disk before the admission that made her active. Never a typed value
    // (the pin's exact shape lives in acces.test).
    expect(app).toMatch(/<EcranCompte/);
    expect(app).toMatch(/<EcranAdmission/);
    expect([...app.matchAll(/ventesReelles\.ouvrir\(([^)]*)\)/g)].map((m) => m[1])).toEqual(['sessionActive']);
    // offline gets a way forward, not an error wall
    expect(app).toMatch(/ecran\.kind === 'hors_ligne'/);
    expect(app).toMatch(/ventesReelles\.recharger\(\)/);
    // a partial read and a non-sale row are SHOWN, in the designed encart
    expect(app).toMatch(/ecran\.noticeKeys/);
    expect(app).toMatch(/styles\.problemeEncart/);
    // and the follow-up says plainly where it stops
    expect(app).toMatch(/t\('ventes\.reel_suite'\)/);
  });

  it('MARKUP — the per-product markup field is a designed interactive state (Ma Vitrine)', () => {
    // WO-VITRINE-FLOW (founder redirect): the ≤3 multi-select is dropped; the
    // designed interactive state is the per-product markup on Ma Vitrine.
    // MARGE-EXACTE (2026-08-15) — that state is a TYPABLE FIELD now, not a slider.
    // PIN EVOLVED (REDESIGN-R4 phase 3): the field is the amount sheet on her product's page (R23/R16), not an inline MarkupControl; the empty list is the FlatList's own ListEmptyComponent over every product her shop holds (R21/R22).
    const monProduit = app.slice(app.indexOf("{screen === 'mon-produit'"), app.indexOf("{screen === 'lien'"));
    expect(monProduit.length, 'the mon-produit block must be found').toBeGreaterThan(1_000);
    expect(monProduit).toMatch(/<FeuilleMarge/);
    expect(app).toMatch(/setMarkups\(\(prev\) =>/);
    // the empty vitrine surface is honest too — an EmptyState when her shop
    // holds nothing, never a blank screen.
    // PIN EVOLVED (R4-SUITE): a shop not read yet is not an empty
    // shop — the EmptyState waits for her shop's answer (read failed: the
    // « Réessayer » card says so; walked in rendu-r4-suite-revendeuse).
    expect(app).toMatch(/ListEmptyComponent=\{\s+produitsVitrine\.length === 0 && liveStorefront === undefined[^?]*\? \(/);
    expect(app).toMatch(/\) : produitsVitrine\.length === 0 \? \(\s+<EmptyState/);
  });

  // The S7 detail timeline pin (done · now · later) stood here. VENTE-DETAIL-RETIRÉ
  // (AUDIT-SHOP-2 F-42): the sale-detail screen was unreachable and rendered a demo
  // sale; it is gone with its timeline, and `test/rendu-ventes.test.tsx` pins that
  // neither comes back.

  it('DISABLED — the primary button carries a disabled state (kit buttonDisabled)', () => {
    const kit = readFileSync(join(appDir, 'src/ui/kit.tsx'), 'utf8');
    expect(kit).toMatch(/disabled === true && styles\.buttonDisabled/);
    expect(kit).toMatch(/buttonDisabled: \{ opacity: interaction\.disabledOpacity \}/);
  });
});
