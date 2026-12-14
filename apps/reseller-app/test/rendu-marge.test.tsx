import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — MARGE-EXACTE: she types the figure she meant, and it stays ═══
 *
 * FOUNDER, 2026-08-15, on the Opportunité screen: « remove the slide where
 * resellers use to add their margin and just let it be typable, make sure i can
 * type any number without rounding it up, cause right now if i type 750, the
 * system rounds it to 800 ».
 *
 * 750 IS THE WHOLE TEST. The field committed through `snapMarkup(raw, cap)`,
 * whose default step is 100 — so every figure she typed was rounded to the
 * nearest hundred, silently, on blur. She types her price; the app quietly
 * charges her cliente a different one. That is a money bug wearing a UI
 * costume, and it is asserted here on the REAL screens by the number he named.
 *
 * AND THE ARITHMETIC IS ASSERTED, NOT THE FIELD. « the field shows 750 » is
 * satisfied by a field that keeps her text and commits something else — the
 * exact shape of the bug. So each walk reads PRIX CLIENTE back: base 10 000 +
 * 750 must be 10 750 FCFA, never 10 800.
 *
 * The bound holds as everywhere: nothing here claims appearance. « The slider is
 * gone » is asked as « no node reports itself adjustable », which is the
 * accessibility ROLE the app assigned, not a pixel.
 */

const PV = 'pv-bazin';
const BASE = 10_000;

const offer = () => ({
  productVersionId: PV,
  offerVersion: 'ov-1',
  basePrice: BASE,
  resellerCommission: 1_000,
  available: 5,
  productName: 'Bazin riche',
  assetRefs: [] as string[],
  category: 'mode',
});

function storefront(curated: readonly string[]) {
  return {
    id: 'SF',
    resellerId: 'RS',
    slug: 'boutique-0001',
    discoverable: true,
    curatedItems: [...curated],
    name: 'Boutique test',
    zone: 'Ouagadougou',
    category: 'mode',
    createdAt: '2026-08-15T08:00:00.000Z',
    updatedAt: '2026-08-15T08:00:00.000Z',
    tagline: '',
    bio: '',
    cover: { status: 'none' },
    avatar: { mode: 'monogram' },
    theme: 'laterite',
    sections: [],
    featuredItems: [],
    headerStyle: 'classique',
    productNotes: {},
  };
}

/** CONTRACT-CERTIFIED to the shapes `storefront-service/src/index.ts` returns. */
function service(curated: readonly string[]): Route[] {
  return [
    (path) =>
      path === '/supply-projections'
        ? { status: 200, json: { offers: [offer()], diagnostic: { status: 'ok', refusals: [] } } }
        : null,
    (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
    (path) =>
      /^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: storefront(curated) as never } : null,
  ];
}

/**
 * REDESIGN-R4 phase 3 — HER SHOP HOLDS THE PRODUCT AND THE SERVICE SIGNED ITS
 * PRICE. On her product's page (R23) the amount moves only on a price the
 * service signed: « Appliquer ce montant » re-signs it (CHANGER-MARGE-1) and
 * the page reads back what was signed. CONTRACT-CERTIFIED to the same Worker
 * answers `rendu-changer-marge` walks: `GET /listings/by-pid/{sf}/{pid}/economics`
 * → the stored listing; `POST /listings` → `{ status: 'published' }`, a new
 * version at the markup sent, priced base + markup.
 */
function serviceSigne(): { routes: Route[]; signes: number[] } {
  const etat = { markup: 0, version: 1 };
  const signes: number[] = [];
  const routes: Route[] = [
    (path) => {
      if (!/^\/listings\/by-pid\/[^/]+\/[^/]+\/economics$/.test(path)) return null;
      return {
        status: 200,
        json: {
          listing: { id: `lst-SF-${PV}`, resellerId: 'RS', productVersionId: PV, offerVersion: 'ov-1', markup: etat.markup, version: etat.version, variants: [], status: 'published' },
          storefrontId: 'SF', publishCommandId: 'publish-x', customerPriceFcfa: BASE + etat.markup, resellerCommission: 1_000,
        } as never,
      };
    },
    (path, body) => {
      if (path !== '/listings') return null;
      const m = Number(body?.['markup']);
      signes.push(m);
      etat.markup = m;
      etat.version += 1;
      return { status: 200, json: { status: 'published' } };
    },
    ...service([PV]),
  ];
  return { routes, signes };
}

/**
 * THE MONEY SEPARATOR IS U+202F, NOT A SPACE. `formatFcfa` groups with the
 * canon narrow no-break space, so an expectation written with an ASCII space
 * matches NOTHING — and its `not.toContain` twin would pass vacuously, which is
 * the worse half. It groups thousands with it AND suffixes « [NNBSP]FCFA »
 * (`src/money.ts`), so BOTH separators are escaped below.
 */
const F = (n: string): string => n.replace(/ /g, '\u202f') + '\u202fFCFA';

/**
 * REDESIGN-R4 R16 — ON THE PRODUCT PAGE the figure is typed in its own sheet
 * and applied: open « Changer le montant ajouté », type the way a thumb does
 * (`onChangeText` only — no blur, no submit), press « Appliquer ce montant ».
 * Since phase 3 the same sheet is the one place Ma Vitrine's product page sets
 * it too: the inline field — and `saisir()`, which committed it on « go » —
 * left with the card that carried it.
 */
async function saisirFiche(screen: Awaited<ReturnType<typeof mountApp>>, montant: string): Promise<void> {
  await screen.press('Changer le montant ajouté');
  await screen.type(montant, 'Vous ajoutez');
  await screen.press('Appliquer ce montant');
  await screen.settle();
}

/** No node may report itself adjustable — that role is the slider's signature. */
function curseurs(screen: Awaited<ReturnType<typeof mountApp>>): number {
  return screen.tree.root.findAll(
    (n) => n.props !== undefined && n.props['accessibilityRole'] === 'adjustable',
    { deep: true },
  ).length;
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  vi.useRealTimers();
});

describe('MARGE-EXACTE — the Opportunité fiche', () => {
  it('750 stays 750: the cliente price is 10 750, never 10 800', async () => {
    wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');

    await saisirFiche(screen, '750');

    expect(
      screen.shows(F('10 750')),
      `750 was rounded — on screen: ${JSON.stringify(screen.texts())}`,
    ).toBe(true);
    expect(screen.shows(F('10 800')), 'the old step-100 snap is still rounding her figure').toBe(false);
    screen.unmount();
  }, 20_000); // the file's first test pays the whole app's cold mount — the house budget for a full-app walk (rendu-file-attente)

  it('the slider is gone, and the field alone still works', async () => {
    wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');

    expect(curseurs(screen), 'a slider is still on the fiche').toBe(0);
    // …and removing it did not take the control with it: an odd figure lands.
    await saisirFiche(screen, '1250');
    expect(screen.shows(F('11 250')), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  });

  it('the CAP still holds on the screen: an over-cap figure is never applied, and the ceiling is named', async () => {
    /**
     * Removing the STEP must not have removed the BOUND. `snapMarkup(_, cap, 1)`
     * still clamps to [0, cap], and this is the only place that fact is driven
     * through the real field — the unit tests hold the function, not the screen.
     * MARGE-PLAFOND-25 (founder, 2026-08-25): cap = 25 % of base (10 000) =
     * 2 500, so 99 999 must land at exactly 2 500 and the cliente price at
     * 12 500, never at 109 999 — and the ceiling sentence names the bound.
     */
    wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');

    // PIN EVOLVED (REDESIGN-R4 R16): in the sheet an over-cap figure is SAID
    // and cannot be applied — the bound now refuses instead of clamping
    // silently, and the page keeps the price she had. At the ceiling it lands.
    await screen.press('Changer le montant ajouté');
    await screen.type('99999', 'Vous ajoutez');
    expect(screen.shows('C’est au-dessus de la limite. Baissez le montant.')).toBe(true);
    expect(screen.shows(`Vous pouvez ajouter jusqu'à ${F('2 500')}`)).toBe(true);
    expect(screen.shows(F('109 999')), 'a price she cannot apply is shown as if she could').toBe(false);
    expect(screen.canPress('Appliquer ce montant'), 'an over-cap figure can still be applied').toBe(false);
    await screen.type('2500', 'Vous ajoutez');
    await screen.press('Appliquer ce montant');
    await screen.settle();
    expect(screen.shows(F('12 500')), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  });

  it('what she typed is what the WIRE publishes — 750, not 800', async () => {
    /**
     * The screen reading « 10 750 FCFA » and the app PUBLISHING 750 are two
     * different facts, and his complaint was about the second one: « the system
     * rounds it ». A markup re-derived or re-snapped on the publish path would
     * leave every assertion above green and still quote her cliente a price she
     * never chose. So this reads the request body the app actually sent.
     */
    const w = wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    await saisirFiche(screen, '750');
    await screen.press('Ajouter à ma vitrine');

    const publie = w.calls.filter((c) => c.method !== 'GET' && c.body !== null && 'markup' in (c.body ?? {}));
    expect(publie.length, `no publish carried a markup. Calls: ${JSON.stringify(w.calls.map((c) => c.path))}`)
      .toBeGreaterThan(0);
    expect(publie[publie.length - 1]!.body!['markup'], 'the wire carried a rounded markup').toBe(750);
    screen.unmount();
  });

  it('the label reads « Vous ajoutez » — not « marge »', async () => {
    wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');

    const lu = screen.texts().join(' | ');
    expect(lu).toContain('Vous ajoutez');
    expect(lu.toLowerCase(), 'the word he asked to retire is still on the screen').not.toContain('marge');
    // REDESIGN-R4 R16 — the sheet keeps his word too (the pack's « Votre
    // marge » is not taken: his 2026-08-15 ruling stands).
    await screen.press('Changer le montant ajouté');
    const feuille = screen.texts().join(' | ');
    expect(feuille).toContain('Ce que vous ajoutez');
    expect(feuille.toLowerCase(), 'the sheet brought « marge » back').not.toContain('marge');
    screen.unmount();
  });
});

describe('MARGE-EXACTE — Ma Vitrine', () => {
  /**
   * Her shop already holds the product and the service signed its price, so
   * her product's page (one tap from its row) renders its money rows and its
   * amount sheet — the one place Ma Vitrine sets the figure since phase 3.
   */
  async function surSonProduit(routes: Route[]) {
    wire(routes);
    const screen = await mountApp();
    await screen.press('Ma Vitrine');
    expect(screen.shows('Bazin riche'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Ouvrir Bazin riche');
    for (let i = 0; i < 4; i += 1) await screen.settle();
    return screen;
  }

  it('the markup is TYPABLE here too, and 750 stays 750', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 3): Ma Vitrine's inline field is gone; on her product page she types 750 in the sheet and applies it — the re-sign carries 750 and the price read back is 10 750, never 10 800.
    const svc = serviceSigne();
    const screen = await surSonProduit(svc.routes);

    await saisirFiche(screen, '750');
    for (let i = 0; i < 4; i += 1) await screen.settle();

    expect(svc.signes, 'the wire carried a rounded markup').toEqual([750]);
    expect(
      screen.shows(F('10 750')),
      `750 was rounded on Ma Vitrine — on screen: ${JSON.stringify(screen.texts())}`,
    ).toBe(true);
    expect(screen.shows(F('10 800'))).toBe(false);
    screen.unmount();
  });

  it('the slider is gone from Ma Vitrine, and the word « marge » with it', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 3): Ma Vitrine's list carries no amount at all now; the figure lives on her product page and its sheet, so both are read: no adjustable node, « Vous ajoutez », never « marge ».
    const screen = await surSonProduit(serviceSigne().routes);
    await screen.press('← Retour');
    expect(curseurs(screen), 'a slider is still on Ma Vitrine').toBe(0);
    expect(screen.texts().join(' | ').toLowerCase()).not.toContain('marge');

    await screen.press('Ouvrir Bazin riche');
    expect(curseurs(screen), 'a slider is on her product page').toBe(0);
    const lu = screen.texts().join(' | ');
    expect(lu).toContain('Vous ajoutez');
    expect(lu.toLowerCase()).not.toContain('marge');
    await screen.press('Changer le montant ajouté');
    expect(curseurs(screen), 'a slider is in the sheet').toBe(0);
    expect(screen.texts().join(' | ').toLowerCase(), 'the sheet brought « marge » back').not.toContain('marge');
    screen.unmount();
  });

  it('MARGE-PLAFOND-25 — the 25 % ceiling holds HERE too: an over-cap figure lands ON it, and the sentence names it', async () => {
    /**
     * The founder's order names BOTH screens (« On opportunités and on ma
     * vitrine ») and Ma Vitrine's card is its own render site — a bound proven
     * only on the fiche would be a bound assumed here. Base 10 000 → cap 2 500.
     */
    // PIN EVOLVED (REDESIGN-R4 phase 3): set in the sheet on her product page, an over-cap figure is SAID and cannot be applied (the fiche's R16 rule); the ceiling is named, nothing over it is shown or signed, and at the ceiling it lands — 12 500.
    const svc = serviceSigne();
    const screen = await surSonProduit(svc.routes);

    await screen.press('Changer le montant ajouté');
    await screen.type('99999', 'Vous ajoutez');
    expect(screen.shows('C’est au-dessus de la limite. Baissez le montant.')).toBe(true);
    expect(screen.shows(`Vous pouvez ajouter jusqu'à ${F('2 500')}`)).toBe(true);
    expect(screen.shows(F('109 999'))).toBe(false);
    expect(screen.canPress('Appliquer ce montant'), 'an over-cap figure can still be applied').toBe(false);
    await screen.type('2500', 'Vous ajoutez');
    await screen.press('Appliquer ce montant');
    for (let i = 0; i < 4; i += 1) await screen.settle();
    expect(svc.signes, 'only the ceiling was ever signed').toEqual([2_500]);
    expect(screen.shows(F('12 500')), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  });
});

/**
 * ═══ CLAVIER-MARGE — the keypad must not sit on the money card ═══
 *
 * FOUNDER, 2026-08-15, with a screenshot of the Opportunité fiche mid-typing:
 * « When I tap to add the number the keypad is hiding the section ». The numeric
 * keypad covers « Prix de base / Vous ajoutez / Prix cliente » — the three rows
 * the figure he is typing is FOR. He is typing blind into the one card whose
 * whole job is to show him the arithmetic.
 *
 * WHAT THIS WALK MAY AND MAY NOT SAY. Occlusion is layout, and the harness bound
 * is absolute: nothing here can assert that the card is visible above a keypad.
 * What it CAN ask are the tree facts underneath it — is the field inside the
 * container that yields to the keyboard, and does its scroll surface carry the
 * two props that make a focused field reachable and its neighbours tappable
 * while the keypad is up. A source scan proves neither: `KeyboardAvoidingView`
 * in the file says nothing about WHICH subtree it wraps, and this app renders a
 * separate ScrollView per screen, so « the fiche's one » is the only one that
 * matters here. His phone remains the last check.
 */
describe('CLAVIER-MARGE — the field is inside the keyboard-aware shell, on both screens', () => {
  /**
   * CONTAINMENT, NOT THE PARENT CHAIN. `.parent` stops at a component boundary
   * on the vitrine card, so walking upward found the field's own control and
   * nothing above it — a walk that would have reported « no scroll surface »
   * for a field plainly sitting on one. Asking which ancestor CONTAINS the
   * field answers the real question on both screens.
   */
  async function conteneurs(screen: Awaited<ReturnType<typeof mountApp>>) {
    const champs = screen.tree.root
      .findAllByType('TextInput' as never)
      .filter((i) => String(i.props['accessibilityLabel'] ?? '').includes('Vous ajoutez'));
    expect(champs, 'exactly one markup field on screen').toHaveLength(1);
    const champ = champs[0]!;
    const contient = (kind: string) =>
      screen.tree.root
        .findAll((n) => String(n.type) === kind, { deep: true })
        .filter((n) => n.findAll((x) => x === champ).length > 0);
    return { champ, contient };
  }

  it('the fiche: the field sits INSIDE the keyboard-aware view, on a scroll that yields to the keypad', async () => {
    wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    // PIN EVOLVED (REDESIGN-R4 R16): the product page's field is in its sheet,
    // which yields to the keypad by itself — its buttons at the end of that
    // same scroll, never in a bar the keypad covers.
    await screen.press('Changer le montant ajouté');

    const { champ, contient } = await conteneurs(screen);
    // The SHEET's own keyboard-aware view, not the app-wide one around the
    // page: on a phone the sheet is its own window, which the page's view does
    // not reach (the Modal double renders inline, so « some ancestor » would
    // be satisfied by the page's — verifier minor).
    const feuille = contient('Modal').at(-1);
    expect(feuille, 'the field is not in the sheet').toBeDefined();
    const kavDansFeuille = feuille!.findAll(
      (n) => String(n.type) === 'KeyboardAvoidingView' && n.findAll((x) => x === champ).length > 0,
      { deep: true },
    );
    expect(kavDansFeuille.length, 'the sheet has no keyboard-aware view of its own around the field').toBeGreaterThan(0);

    const scrolls = contient('ScrollView');
    expect(scrolls.length, 'the field is not on a scroll surface — it cannot be scrolled clear of the keypad')
      .toBeGreaterThan(0);
    const scroll = scrolls[scrolls.length - 1]!; // the innermost surface holding it
    // iOS insets the scroll by the keyboard AND brings the focused field into
    // view; without this the fiche's card stays exactly where the keypad is.
    expect(scroll.props['automaticallyAdjustKeyboardInsets'], 'the scroll does not yield to the keypad').toBe(true);
    // …and her NEXT tap must land on the button, not merely dismiss the keypad.
    expect(scroll.props['keyboardShouldPersistTaps'], 'the first tap after typing is eaten').toBe('handled');

    screen.unmount();
  });

  it('Ma Vitrine: the same, on the card that carries the same control', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 3): the card's inline field (and the list's keypad lift for it) is gone; Ma Vitrine's product page sets the amount ONLY in the sheet, so the walk asks the fiche's question there — the field inside the sheet's own keyboard-aware view, on a scroll that yields to the keypad and lets the next tap through.
    wire(serviceSigne().routes);
    const screen = await mountApp();
    await screen.press('Ma Vitrine');
    expect(
      screen.tree.root.findAllByType('TextInput' as never).filter((i) => String(i.props['accessibilityLabel'] ?? '').includes('Vous ajoutez')),
      'no amount field on Ma Vitrine itself',
    ).toHaveLength(0);
    await screen.press('Ouvrir Bazin riche');
    for (let i = 0; i < 4; i += 1) await screen.settle();
    await screen.press('Changer le montant ajouté');

    const { champ, contient } = await conteneurs(screen);
    const feuille = contient('Modal').at(-1);
    expect(feuille, 'the field is not in the sheet').toBeDefined();
    const kavDansFeuille = feuille!.findAll(
      (n) => String(n.type) === 'KeyboardAvoidingView' && n.findAll((x) => x === champ).length > 0,
      { deep: true },
    );
    expect(kavDansFeuille.length, 'the sheet has no keyboard-aware view of its own around the field').toBeGreaterThan(0);
    const scrolls = contient('ScrollView');
    expect(scrolls.length, 'the field is not on a scroll surface').toBeGreaterThan(0);
    const scroll = scrolls[scrolls.length - 1]!;
    expect(scroll.props['automaticallyAdjustKeyboardInsets'], 'the scroll does not yield to the keypad').toBe(true);
    expect(scroll.props['keyboardShouldPersistTaps'], 'the first tap after typing is eaten').toBe('handled');

    screen.unmount();
  });



  it('focusing the field ASKS its surface to lift the whole card, not just the caret', async () => {
    /**
     * `automaticallyAdjustKeyboardInsets` scrolls the CARET to the keyboard's
     * top edge, so the ceiling note and « Prix cliente » — the figure she is
     * typing this number FOR — stay underneath it; and when the field already
     * sits above the keypad it scrolls nothing at all. The screen therefore
     * asks its own surface to lift the field WITH SLACK BELOW IT on focus.
     *
     * What is asserted is the wiring, which is all a tree can answer: the field
     * reports its focus, and doing so does not throw. How far it actually moves
     * is layout, and layout is his phone's answer, not this harness's.
     */
    wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    await screen.press('Changer le montant ajouté'); // PIN EVOLVED (R16): the sheet's field

    const { champ } = await conteneurs(screen);
    const onFocus = champ.props['onFocus'] as (() => void) | undefined;
    expect(typeof onFocus, 'the field does not tell the screen it was focused — nothing can lift it').toBe('function');
    onFocus!();
    expect(screen.texts().length, 'the tree died on focus').toBeGreaterThan(0);
    screen.unmount();
  });

  it('ONE TAP, NO BLUR — what she typed still reaches the wire (verifier BLOCKER)', async () => {
    /**
     * THE BUG THE KEYBOARD FIX ITSELF INTRODUCED, and it moved money.
     *
     * `keyboardShouldPersistTaps="handled"` is what lets her FIRST tap reach the
     * button instead of being spent dismissing the keypad. But the field used to
     * commit only in `onBlur` / `onSubmitEditing`, and dismissing the keypad IS
     * what blurred it. With the tap no longer dismissing anything, the button
     * fires while the field is still first responder — so `commit()` never ran
     * and the app published markup 0. On iOS a `number-pad` has NO return key,
     * so `onSubmitEditing` cannot rescue it there: blur was the only path.
     *
     * She types 750, taps once, and her cliente is quoted the base price.
     *
     * This walk types the way a thumb does — `onChangeText` only, no blur, no
     * submit — which is why every earlier walk here missed it: `saisir()` fires
     * `onSubmitEditing` before it presses.
     */
    const w = wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');

    // PIN EVOLVED (REDESIGN-R4 R16): the thumb types in the sheet and presses
    // « Appliquer » with the keypad still up — still no blur, no submit.
    await screen.press('Changer le montant ajouté');
    await screen.type('750', 'Vous ajoutez');
    await screen.press('Appliquer ce montant');
    await screen.press('Ajouter à ma vitrine');

    const publie = w.calls.filter((c) => c.method !== 'GET' && c.body !== null && 'markup' in (c.body ?? {}));
    expect(publie.length, 'nothing was published').toBeGreaterThan(0);
    expect(
      publie[publie.length - 1]!.body!['markup'],
      'the typed figure never committed — the wire carried a markup she did not choose',
    ).toBe(750);
    screen.unmount();
  });

  it('typing then confirming still works — the shell did not cost her the primary action', async () => {
    /**
     * The four questions, on the road he actually walks: type the figure, then
     * reach the next step. A keyboard-aware wrapper that broke the tree or
     * swallowed the tap would be a worse bug than the one it fixes.
     */
    const w = wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    await saisirFiche(screen, '750');

    expect(screen.texts().length, 'the tree died under the keyboard-aware shell').toBeGreaterThan(0);
    expect(screen.canPress('Ajouter à ma vitrine'), 'the primary action is not reachable after typing').toBe(true);
    await screen.press('Ajouter à ma vitrine');

    const publie = w.calls.filter((c) => c.method !== 'GET' && c.body !== null && 'markup' in (c.body ?? {}));
    expect(publie.length, 'nothing was published after typing under the keypad').toBeGreaterThan(0);
    expect(publie[publie.length - 1]!.body!['markup']).toBe(750);
    screen.unmount();
  });
});

/**
 * ═══ MARGE-EFFACÉE — an emptied field means ZERO, not the last figure ═══
 *
 * FOUNDER, 2026-08-26: « On opportunités and on ma vitrine when I add a mark
 * up amount like 5 fcfa and remove it, on the gain net it still show the 5
 * fcfa added ».
 *
 * THE BUG WAS A DESIGN DECISION HIS REPORT OVERRULES. `MarkupControl` parsed
 * a cleared field to NaN and committed NOTHING — « falls back to the last
 * real value on blur » — so erasing the 5 left markup 5 committed: the net
 * and the cliente price kept a figure the field no longer showed. Boutik+'s
 * money boxes already carry the opposite law (« an EMPTY box is zero, not
 * NaN »); this aligns her field with it. Erasing a figure is a decision.
 *
 * Both screens are walked because he named both, and each is its own render
 * site. The committed state is read back through the MONEY — the net row and
 * the cliente price — never through the field's own text, which is exactly
 * the surface that kept lying to him.
 */
describe('MARGE-EFFACÉE — removing the figure removes it from the money', () => {
  it('the fiche: add 5, erase it — the net and the cliente price drop the 5', async () => {
    wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');

    await saisirFiche(screen, '5');
    // committed: net 1 005 (C 1 000 + M 5) · cliente 10 005
    expect(screen.shows(F('10 005')), `the 5 never landed — on screen: ${JSON.stringify(screen.texts())}`).toBe(true);

    await saisirFiche(screen, ''); // she selects the 5 and deletes it
    expect(
      screen.shows(F('10 005')),
      `the erased 5 is still in the cliente price — on screen: ${JSON.stringify(screen.texts())}`,
    ).toBe(false);
    expect(screen.shows(F('1 005')), 'the erased 5 is still in her net').toBe(false);
    expect(screen.shows(F('10 000')), 'the cliente price did not return to the base').toBe(true);
    screen.unmount();
  });

  it('Ma Vitrine: the same gesture on the card — erased means erased', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 3): the gesture is made in the sheet on her product page; the erase applies as zero, is what the service re-signs, and the money read back drops the 5.
    const svc = serviceSigne();
    wire(svc.routes);
    const screen = await mountApp();
    await screen.press('Ma Vitrine');
    expect(screen.shows('Bazin riche'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Ouvrir Bazin riche');
    for (let i = 0; i < 4; i += 1) await screen.settle();

    await saisirFiche(screen, '5');
    for (let i = 0; i < 4; i += 1) await screen.settle();
    expect(screen.shows(F('10 005')), `the 5 never landed — on screen: ${JSON.stringify(screen.texts())}`).toBe(true);

    await saisirFiche(screen, '');
    for (let i = 0; i < 4; i += 1) await screen.settle();
    expect(svc.signes, 'the erase was signed as zero').toEqual([5, 0]);
    expect(
      screen.shows(F('10 005')),
      `the erased 5 is still in the cliente price — on screen: ${JSON.stringify(screen.texts())}`,
    ).toBe(false);
    expect(screen.shows(F('1 005')), 'the erased 5 is still in her net').toBe(false);
    expect(screen.shows(F('10 000')), 'the cliente price did not return to the base').toBe(true);
    screen.unmount();
  });

  it('erasing commits LIVE, before any blur — the correction the keypad demands', async () => {
    /**
     * The commit-as-she-types law exists because `keyboardShouldPersistTaps`
     * lets a button fire while the field is still first responder. An erase
     * that only committed on blur would re-open that exact hole in reverse:
     * she clears the field, taps « Ajouter à ma vitrine », and publishes the
     * 5 she just deleted. So the zero must be committed by onChangeText('')
     * alone — this walk types the erase and reads the money WITHOUT blurring.
     */
    wire(service([]));
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');

    // PIN EVOLVED (REDESIGN-R4 R16): in the sheet the preview follows each
    // keystroke, and « Appliquer » pressed with the keypad up applies the
    // erase — the 5 never rides along.
    await saisirFiche(screen, '5');
    await screen.press('Changer le montant ajouté');
    await screen.type('', 'Vous ajoutez'); // erase only — no submit, no blur
    // The sheet's preview (the page behind still holds the applied 5, as it
    // must until « Appliquer »): read between its title and its button.
    const lu = screen.texts();
    const apercu = lu.slice(lu.indexOf('Aperçu de votre choix'), lu.indexOf('Appliquer ce montant'));
    expect(apercu.length, `no preview on screen: ${JSON.stringify(lu)}`).toBeGreaterThan(2);
    expect(apercu, 'the preview kept the erased 5').not.toContain(F('10 005'));
    expect(apercu, 'the preview kept the erased 5 in her gain').not.toContain(F('1 005'));
    expect(apercu).toContain(F('1 000'));
    await screen.press('Appliquer ce montant');
    await screen.settle();
    expect(
      screen.shows(F('10 005')),
      `an un-blurred erase left the 5 committed — on screen: ${JSON.stringify(screen.texts())}`,
    ).toBe(false);
    expect(screen.shows(F('10 000'))).toBe(true);
    screen.unmount();
  });
});
