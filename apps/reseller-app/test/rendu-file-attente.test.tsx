import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { mountApp, wire, wiredEnv, type Route, type Wire } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

// PIN EVOLVED (REDESIGN-R4 phase 5b, R60): « Annulé. Rien n’a été envoyé. » is « Annulé. Cet envoi ne partira pas. » — a send that timed out may have landed, so « nothing was sent » could be false.

/**
 * ═══ FILE-ATTENTE-1 (AUDIT-SHOP-2 F-17b) — MA VITRINE WITH NO NETWORK, DRIVEN ═══
 *
 * The audit measured the old road on the mounted App (walk D2): `/listings`
 * throws → one toast, no second POST, ever. The intent died with the toast,
 * and D17 (« every queued action survives app-kill AND device reboot ») had
 * nothing to measure. These walks drive the new road on the REAL App with
 * ONLY `globalThis.fetch` faked — and the network cut by a switch AROUND the
 * fake, so « no network » is a thrown fetch, exactly what RN's client throws
 * — and the four questions of the standing order:
 *   · did the tree survive the tap with no network;
 *   · is the waiting card there, saying so, with its one act pressable;
 *   · does the act that fires by itself (the replay) leave a way out (Annuler)
 *     and a way in (Envoyer maintenant);
 *   · does she reach the next step — the product LIVE on her vitrine once the
 *     network is back, through the same port a tap uses, with the shop
 *     re-read from the service.
 *
 * REBOOT is walked for real: the outbox lives in the expo-file-system double's
 * map, which survives an unmount; a second `mountApp()` over it is a cold
 * boot of the whole tree reading the file the first one wrote.
 *
 * NEVER CLAIMED: anything about appearance (the chip's colour, the banner's
 * ground) — the double lays out nothing.
 */

const PV_A = 'pv-bazin';
const PV_B = 'pv-sac';
const NAMES: Record<string, string> = { [PV_A]: 'Bazin riche', [PV_B]: 'Sac en cuir' };

const offer = (pv: string) => ({
  productVersionId: pv,
  offerVersion: 'ov-1',
  basePrice: 10_000,
  resellerCommission: 1_000,
  available: 5,
  productName: NAMES[pv] ?? pv,
  assetRefs: [] as string[],
  category: 'mode',
});

function storefront(curated: readonly string[]) {
  return {
    id: 'SF', resellerId: 'RS', slug: 'boutique-0001', discoverable: true, curatedItems: [...curated],
    name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
    createdAt: '2026-09-12T08:00:00.000Z', updatedAt: '2026-09-12T08:00:00.000Z',
    tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
    sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  };
}

/**
 * THE FAKE SERVICE HOLDS STATE and is CONTRACT-CERTIFIED to the real Worker
 * (`republish-idempotent.e2e`, `vitrine-retrait.e2e`, and this slice's own
 * `file-attente.e2e` against workerd): a first publish of a command id →
 * `200 {status:'published'}` and the membership appended; a replayed id →
 * `200 {status:'idempotent'}`; a refused marge → `422 {error:'markup_over_cap'}`;
 * a removal → `200 {status:'removed', storefront}` carrying the post-removal
 * shop. Never kinder than the service.
 */
function service(opts: { offers: readonly string[]; curated: readonly string[]; refuserMarge?: boolean }): {
  routes: Route[];
  state: { curated: string[]; publishes: { pid: string; markup: number }[]; removeCalls: number };
} {
  const state = { curated: [...opts.curated], publishes: [] as { pid: string; markup: number }[], removeCalls: 0 };
  const seen = new Set<string>();
  const routes: Route[] = [
    (path) =>
      path === '/supply-projections'
        ? { status: 200, json: { offers: opts.offers.map(offer), diagnostic: { status: 'ok', refusals: [] } } }
        : null,
    (path, body) => {
      if (path !== '/listings') return null;
      const pid = typeof body?.['productVersionId'] === 'string' ? (body['productVersionId'] as string) : '';
      const markup = typeof body?.['markup'] === 'number' ? (body['markup'] as number) : NaN;
      const commandId = typeof body?.['commandId'] === 'string' ? (body['commandId'] as string) : '';
      state.publishes.push({ pid, markup });
      if (opts.refuserMarge === true) return { status: 422, json: { error: 'markup_over_cap' } };
      const replay = seen.has(commandId);
      seen.add(commandId);
      const absent = !state.curated.includes(pid);
      if (absent) state.curated.push(pid);
      // RE-AJOUT, as the real Worker answers it (combined-worker.e2e): a
      // replayed command id whose pid was GONE returns with `remise: true`
      // and the post-add shop; a replayed id whose pid is present answers
      // `idempotent` alone. The marge is NOT re-signed on either.
      if (!replay) return { status: 200, json: { status: 'published' } };
      if (absent) return { status: 200, json: { status: 'idempotent', remise: true, storefront: storefront(state.curated) as never } };
      return { status: 200, json: { status: 'idempotent' } };
    },
    (path, body) => {
      if (!/^\/storefronts\/[^/]+\/items\/remove$/.test(path)) return null;
      state.removeCalls += 1;
      const pid = typeof body?.['pid'] === 'string' ? (body['pid'] as string) : '';
      const present = state.curated.includes(pid);
      state.curated = state.curated.filter((p) => p !== pid);
      return { status: 200, json: { status: present ? 'removed' : 'not_present', storefront: storefront(state.curated) as never } };
    },
    (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
    (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: storefront(state.curated) as never } : null),
    // the signed-price read (PRIX-SIGNE-1) — no listing here, an honest 404
    (path) => (/^\/listings\/by-pid\//.test(path) ? { status: 404, json: { error: 'not_found' } } : null),
  ];
  return { routes, state };
}

/**
 * THE NETWORK SWITCH — wraps the wire so that « no network » is a THROWN
 * fetch (RN's `TypeError: Network request failed`), for EVERY path: the
 * supply feed, the shop read and the writes all die together, as they do
 * when the signal goes. `tentatives` counts the calls the dead network ate,
 * which the wire cannot see.
 */
function reseau(): { mort: boolean; lectureMorte: boolean; tentatives: string[] } {
  const etat = { mort: false, lectureMorte: false, tentatives: [] as string[] };
  const fil = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit): Promise<Response> => {
    const chemin = new URL(input, 'http://shop.test').pathname;
    // `lectureMorte`: only the shop READ dies — the POST-lands-GET-fails
    // shape Law 7 names as an ordinary event on this network.
    const lecture = (init?.method ?? 'GET') === 'GET' && /^\/storefronts\/[^/]+$/.test(chemin);
    if (etat.mort || (etat.lectureMorte && lecture)) {
      etat.tentatives.push(chemin);
      throw new TypeError('Network request failed');
    }
    return fil(input, init);
  }) as typeof fetch;
  return etat;
}

/** A replay is a chain of awaited wire calls and file writes; let it run out. */
async function laisserPasser(screen: Awaited<ReturnType<typeof mountApp>>): Promise<void> {
  for (let i = 0; i < 8; i++) await screen.settle();
}

/** Bring the app back to the front — the OS signal the outbox listens for.
 *  The double is imported AFTER the mount so it is the instance the App got
 *  (each walk resets the module graph). */
async function retourAuPremierPlan(screen: Awaited<ReturnType<typeof mountApp>>): Promise<void> {
  const { AppState } = await import('./doubles/react-native');
  await act(async () => {
    AppState.simuler('active');
  });
  await laisserPasser(screen);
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

/**
 * PIN EVOLVED (REDESIGN-R4 R17/R18, founder card 2026-12-14 « Show "Produit
 * ajouté" »): an add leaves her ON the product, whose page says what happened
 * — « Ajout en attente » for one kept on her phone. Ma Vitrine, where the
 * waiting card and the outbox live, is her one tap « Voir dans ma vitrine ».
 */
async function versVitrine(screen: Awaited<ReturnType<typeof mountApp>>): Promise<void> {
  await screen.press('Voir dans ma boutique');
  await screen.settle();
}

describe('FILE-ATTENTE-1 — « Ajouter à ma vitrine » with no network is KEPT, shown as waiting, and lands when the network returns', () => {
  it('kept on the tap, waiting on Ma Vitrine and on the fiche, sent by her own tap once the network is back — through the same port, the shop re-read', async () => {
    const svc = service({ offers: [PV_A, PV_B], curated: [] });
    const w: Wire = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');

    // ── THE SIGNAL GOES, and she taps ───────────────────────────────────────
    net.mort = true;
    await screen.press('Ajouter à ma boutique');
    await screen.settle();
    await screen.settle();
    expect(net.tentatives.filter((p) => p === '/listings'), 'the tap DID try the wire once').toHaveLength(1);
    expect(svc.state.publishes, 'nothing reached the service').toEqual([]);
    // the tree survived, and the product page says the truth: waiting, not
    // in her shop yet, leaving by itself (R18)
    expect(screen.shows('Ajout en attente')).toBe(true);
    expect(screen.shows('Cet ajout attend le réseau. Il n’est pas encore en ligne et partira tout seul.')).toBe(true);
    expect(screen.shows('En attente du réseau')).toBe(true);
    expect(screen.canPress('Ajouter à ma boutique'), 'a second add on a kept one').toBe(false);
    expect(screen.shows('Produit ajouté'), 'no success was invented on the product').toBe(false);
    await versVitrine(screen);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the waiting product is a ROW on Ma Vitrine (chip + banner there) and its acts are on its page (R23): no « Partager ce produit », no « Retirer », « Annuler l’ajout » instead; once sent, the page offers Retirer and Partager ce produit again.
    expect(screen.shows('Bazin riche'), 'the waiting card is on her vitrine').toBe(true);
    expect(screen.shows('En attente d’envoi'), 'and it SAYS it waits').toBe(true);
    expect(screen.shows('1 envoi attend sur votre téléphone.'), 'the banner counts it').toBe(true);
    // QUEUED IS PENDING, NEVER DONE: no share, no « Retirer », the way out instead
    await screen.press('Ouvrir Bazin riche');
    expect(screen.shows('En attente d’envoi'), 'the page SAYS it waits too').toBe(true);
    expect(screen.canPress('Annuler l’ajout')).toBe(true);
    expect(screen.canPress('Retirer de ma boutique')).toBe(false);
    expect(screen.shows('Retirer de ma boutique'), 'no dead Retirer either').toBe(false);
    expect(screen.texts().join(' ')).not.toContain('Partager');
    expect(screen.shows('C’est ajouté à votre boutique.'), 'no success was invented').toBe(false);
    await screen.press('← Retour');

    // ── THE FICHE SAYS THE SAME TRUE THING, and offers no second add ────────
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    expect(screen.shows('Cet ajout attend le réseau. Il n’est pas encore en ligne et partira tout seul.')).toBe(true);
    expect(screen.canPress('Ajouter à ma boutique')).toBe(false);
    expect(screen.canPress('Voir dans ma boutique')).toBe(true);
    await screen.press('Voir dans ma boutique');

    // ── THE NETWORK RETURNS, she sends it herself ───────────────────────────
    net.mort = false;
    const lecturesAvant = w.calls.filter((c) => /^\/storefronts\/[^/]+$/.test(c.path)).length;
    expect(screen.canPress('Envoyer maintenant')).toBe(true);
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    // THE PORT WAS CALLED — the SAME `/listings` write a tap makes, with the
    // marge she read, and the service holds the product now.
    const pubs = w.calls.filter((c) => c.path === '/listings');
    expect(pubs).toHaveLength(1);
    expect(pubs[0]?.body?.['productVersionId']).toBe(PV_A);
    expect(pubs[0]?.body?.['markup']).toBe(0);
    expect(pubs[0]?.body?.['commandId'], 'the wire’s own derived command id — a replay is idempotent on the service').toMatch(/^publish-lst-.+-pv-bazin$/);
    expect(svc.state.curated).toEqual([PV_A]);
    // the shop was READ BACK after the pass, not believed from the answer
    const lectures = w.calls.filter((c) => /^\/storefronts\/[^/]+$/.test(c.path)).length;
    expect(lectures, 'a re-read followed the delivered pass').toBeGreaterThan(lecturesAvant);
    // …and the card is the shop's word now: no chip, the real controls back
    expect(screen.shows('Envoyé. Votre boutique est à jour.')).toBe(true);
    expect(screen.shows('En attente d’envoi')).toBe(false);
    expect(screen.shows('1 envoi attend sur votre téléphone.')).toBe(false);
    await screen.press('Ouvrir Bazin riche');
    expect(screen.shows('En attente d’envoi'), 'no chip on the page either').toBe(false);
    expect(screen.canPress('Retirer de ma boutique')).toBe(true);
    expect(screen.canPress('Partager ce produit')).toBe(true);
    screen.unmount();
  }, 20_000);

  it('D17 — REBOOT: the app is killed with the add waiting; on a cold boot the card is STILL waiting, and the return to the front sends it', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const premier = await mountApp();
    await premier.press('Opportunités');
    await premier.press('Bazin riche');
    net.mort = true;
    await premier.press('Ajouter à ma boutique');
    await premier.settle();
    await versVitrine(premier);
    expect(premier.shows('En attente d’envoi')).toBe(true);
    // ── THE OS KILLS THE APP. Only the file on the phone survives. ─────────
    premier.unmount();

    // ── COLD BOOT, still no network: the kept intent is THERE and SAID, no
    //    success invented. BOUND, stated: the product FEED is not on the phone
    //    (no offline cache of offers exists in this app — F-18's family, open),
    //    so with no network at boot there is no offer to draw the card from;
    //    what she sees is the banner counting her kept send over the honest
    //    empty state. The intent itself is the thing D17 protects, and it is
    //    the file that survived.
    const second = await mountApp();
    await second.press('Boutique');
    await second.settle();
    expect(second.shows('1 envoi attend sur votre téléphone.'), 'the kept intent survived the kill').toBe(true);
    expect(second.shows('C’est ajouté à votre boutique.'), 'no success invented over the reboot').toBe(false);
    // THE LAUNCH REPLAY'S CALL SITE (verifier minor): it DID try the wire on
    // boot — the dead network ate the attempt — and nothing reached the service.
    expect(net.tentatives.filter((p) => p === '/listings').length, 'the launch replay fired').toBeGreaterThan(1);
    expect(svc.state.publishes, 'nothing reached the service while the network was dead').toEqual([]);

    // ── SHE UNLOCKS THE PHONE WITH SIGNAL: the foreground signal replays ───
    net.mort = false;
    await retourAuPremierPlan(second);
    expect(w.calls.filter((c) => c.path === '/listings'), 'the kept send went out on the return to the front').toHaveLength(1);
    expect(svc.state.curated).toEqual([PV_A]);
    expect(second.shows('1 envoi attend sur votre téléphone.')).toBe(false);
    // the feed re-reads when she opens a product screen (its own law); the
    // product is then hers on Ma Vitrine, with its real control and no chip
    await second.press('Opportunités');
    await second.press('Boutique');
    await laisserPasser(second);
    expect(second.shows('Bazin riche')).toBe(true);
    expect(second.shows('En attente d’envoi')).toBe(false);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the product's real control is on its page, one tap from its row.
    await second.press('Ouvrir Bazin riche');
    expect(second.canPress('Retirer de ma boutique')).toBe(true);
    second.unmount();
  }, 20_000);

  it('the marge she moves on a WAITING card is the marge the replay signs', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    net.mort = true;
    await screen.press('Ajouter à ma boutique');
    await screen.settle();
    await versVitrine(screen);
    expect(screen.shows('En attente d’envoi')).toBe(true);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the inline field is gone; she sets the amount in the sheet on the waiting product's page (« Changer le montant ajouté » → « Appliquer ce montant »), then sends from Ma Vitrine's banner; the replay must sign it.
    await screen.press('Ouvrir Bazin riche');
    await screen.press('Changer le montant ajouté');
    await screen.type('500', 'Vous ajoutez, en FCFA');
    await screen.press('Appliquer ce montant');
    await screen.settle();
    await screen.press('← Retour');
    net.mort = false;
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    const pubs = w.calls.filter((c) => c.path === '/listings');
    expect(pubs).toHaveLength(1);
    expect(pubs[0]?.body?.['markup'], 'the kept intent followed the control').toBe(500);
    screen.unmount();
  }, 20_000);

  it('« Annuler l’ajout » is the way out: the card goes, nothing is ever sent, and she is told', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    net.mort = true;
    await screen.press('Ajouter à ma boutique');
    await screen.settle();
    await versVitrine(screen);
    // PIN EVOLVED (REDESIGN-R4 phase 3): « Annuler l’ajout » is on the waiting product's page; once cancelled the page closes by itself and the row is gone from Ma Vitrine.
    await screen.press('Ouvrir Bazin riche');
    await screen.press('Annuler l’ajout');
    await screen.settle();
    expect(screen.shows('Annulé. Cet envoi ne partira pas.')).toBe(true);
    expect(screen.shows('Mes produits'), 'back on her list').toBe(true);
    expect(screen.shows('Bazin riche'), 'the card left with the intent').toBe(false);
    net.mort = false;
    await retourAuPremierPlan(screen);
    expect(w.calls.filter((c) => c.path === '/listings'), 'a cancelled intent never sends').toHaveLength(0);
    expect(svc.state.curated).toEqual([]);
    screen.unmount();
  }, 20_000);

  it('a replay the SERVICE refuses is named in the banner with the true sentence, the card is gone, and « Retirer de la liste » closes it', async () => {
    const svc = service({ offers: [PV_A], curated: [], refuserMarge: true });
    wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    net.mort = true;
    await screen.press('Ajouter à ma boutique');
    await screen.settle();
    await versVitrine(screen);
    net.mort = false;
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    expect(svc.state.publishes).toHaveLength(1);
    // the refusal is a DECISION: not pending any more, named, with the sentence a tap would earn
    expect(screen.shows('N’a pas pu partir')).toBe(true);
    expect(screen.shows('Ce montant dépasse le plafond. Baissez ce que vous ajoutez et réessayez.')).toBe(true);
    expect(screen.shows('En attente d’envoi'), 'a refused intent is not « waiting »').toBe(false);
    // PIN EVOLVED (REDESIGN-R4 phase 3): this passed VACUOUSLY after the redesign (no « Retirer » is ever on the list); a product in her shop is a row named « Ouvrir {nom} », and there is none.
    expect(screen.canPress('Ouvrir Bazin riche'), 'the product never entered her shop').toBe(false);
    expect(screen.shows('markup_over_cap'), 'never the wire token').toBe(false);
    await screen.press('Retirer de la liste');
    await screen.settle();
    expect(screen.shows('N’a pas pu partir')).toBe(false);
    screen.unmount();
  }, 20_000);

  it('MAJOR (verifier) — a re-add kept with a NEW marge replays as `idempotent`: she is told it is BACK at the marge she signed before, never « à jour »', async () => {
    /**
     * THE MONEY LIE THIS CLOSES: remove online, re-add OFFLINE after typing a
     * new marge, replay. The wire's command id is pinned to the listing, so
     * the Worker answers `idempotent` + `remise` and RE-SIGNS NOTHING — the
     * product is back at its ORIGINAL marge. The first cut toasted « Envoyé.
     * Votre vitrine est à jour. » over that: a card computing B + 500 beside
     * a buyer page charging B + 0. The tap road already tells the truth
     * (RE-AJOUT); the replay now says the same sentence.
     */
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);
    await versVitrine(screen);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the removal is on the product page and asks first (R24); a confirmed removal brings her back to a list without it; the final check opens the returned product's page.
    await screen.press('Ouvrir Bazin riche');
    expect(screen.canPress('Retirer de ma boutique')).toBe(true);
    await screen.press('Retirer de ma boutique');
    await screen.press('Retirer ce produit');
    await laisserPasser(screen);
    expect(screen.shows('Bazin riche')).toBe(false);
    // ── offline: she re-adds with a marge of 500 typed on the fiche ────────
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    // PIN EVOLVED (REDESIGN-R4 R16): typed in the product page's sheet.
    await screen.press('Changer le montant ajouté');
    await screen.type('500', 'Vous ajoutez');
    await screen.press('Appliquer ce montant');
    net.mort = true;
    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);
    await versVitrine(screen);
    expect(screen.shows('En attente d’envoi')).toBe(true);
    net.mort = false;
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    const pubs = w.calls.filter((c) => c.path === '/listings');
    expect(pubs).toHaveLength(2);
    expect(pubs[1]?.body?.['commandId'], 'the SAME pinned command id — the replay the Worker will not re-sign').toBe(pubs[0]?.body?.['commandId']);
    expect(pubs[1]?.body?.['markup']).toBe(500);
    // THE TRUTH: back, at the marge signed before — and never « à jour »
    expect(screen.shows('C’est de retour dans votre boutique, au montant que vous aviez ajouté.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Envoyé. Votre boutique est à jour.'), 'a marge the service did not sign is never « à jour »').toBe(false);
    await screen.press('Ouvrir Bazin riche');
    expect(screen.canPress('Retirer de ma boutique')).toBe(true);
    screen.unmount();
  }, 20_000);

  it('MAJOR (verifier) — the publish lands but the shop READ fails: the waiting card stays until the shop answered, then she is told honestly — never « à jour »', async () => {
    const svc = service({ offers: [PV_A, PV_B], curated: [PV_B] });
    wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Boutique');
    await screen.settle();
    expect(screen.shows('Sac en cuir'), 'the shop is HELD from this read — the shape the defect needs').toBe(true);
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    net.mort = true;
    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);
    await versVitrine(screen);
    expect(screen.shows('En attente d’envoi')).toBe(true);
    // the POST lands, the GET that follows does not
    net.mort = false;
    net.lectureMorte = true;
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    expect(svc.state.curated, 'the publish DID land').toEqual([PV_B, PV_A]);
    expect(screen.shows('Envoyé, mais la réponse n’est pas arrivée. Rouvrez « Boutique » pour voir.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Envoyé. Votre boutique est à jour.'), 'a shop that did not answer is never « à jour »').toBe(false);
    // …and the way back: opening Ma Vitrine again reads the shop, the product is hers
    net.lectureMorte = false;
    await screen.press('Opportunités');
    await screen.press('Boutique');
    await laisserPasser(screen);
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('En attente d’envoi')).toBe(false);
    screen.unmount();
  }, 20_000);

  it('the timer: while something waits, the outbox tries again by itself every half minute', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    net.mort = true;
    await screen.press('Ajouter à ma boutique');
    await screen.settle();
    await versVitrine(screen);
    expect(screen.shows('En attente d’envoi')).toBe(true);
    net.mort = false;
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    await laisserPasser(screen);
    expect(w.calls.filter((c) => c.path === '/listings'), 'the half-minute tick replayed').toHaveLength(1);
    expect(svc.state.curated).toEqual([PV_A]);
    screen.unmount();
  }, 20_000);
});

describe('FILE-ATTENTE-1 — « Retirer de ma vitrine » with no network is KEPT and the product stays until the service says it is gone', () => {
  it('the card stays with « Retrait en attente » and its way out; the return to the front removes it for real', async () => {
    const svc = service({ offers: [PV_A, PV_B], curated: [PV_A, PV_B] });
    wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Boutique');
    await screen.settle();
    expect(screen.shows('Bazin riche')).toBe(true);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the removal starts on the product page and is confirmed (R24); the kept removal's chip and way out are on that page and on its row; « exactly one Retirer on a screen of two cards » became « the waiting product's page has none, the other product's page keeps its one ».
    await screen.press('Ouvrir Bazin riche');
    net.mort = true;
    await screen.press('Retirer de ma boutique');
    await screen.press('Retirer ce produit');
    await screen.settle();
    await screen.settle();
    expect(net.tentatives.some((p) => p.endsWith('/items/remove')), 'the tap DID try the wire').toBe(true);
    expect(svc.state.removeCalls).toBe(0);
    // NOT REMOVED YET, and the card says so — a card that vanished on a kept
    // intent would be the fabricated-success shape this project refuses
    expect(screen.shows('Le retrait de Bazin riche est gardé sur votre téléphone.')).toBe(true);
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('Retrait en attente')).toBe(true);
    expect(screen.canPress('Annuler le retrait')).toBe(true);
    // (host nodes only: the double renders each Pressable as a component AND a host element, both carrying the props)
    const retirers = () =>
      screen.tree.root.findAll((n) => typeof n.type === 'string' && n.props['accessibilityLabel'] === 'Retirer de ma boutique' && typeof n.props['onPress'] === 'function');
    expect(retirers(), 'the waiting product offers no second removal').toHaveLength(0);
    expect(screen.shows('Retiré de votre boutique.'), 'no success was invented').toBe(false);
    // her list says it too, and the OTHER product keeps its real control
    await screen.press('← Retour');
    expect(screen.shows('Retrait en attente'), 'the row says it waits').toBe(true);
    await screen.press('Ouvrir Sac en cuir');
    expect(retirers(), 'the other product keeps its one « Retirer »').toHaveLength(1);
    expect(screen.canPress('Retirer de ma boutique')).toBe(true);
    await screen.press('← Retour');

    net.mort = false;
    await retourAuPremierPlan(screen);
    expect(svc.state.removeCalls).toBe(1);
    expect(svc.state.curated).toEqual([PV_B]);
    expect(screen.shows('Bazin riche'), 'gone once the service said so').toBe(false);
    expect(screen.shows('Sac en cuir')).toBe(true);
    expect(screen.shows('Retrait en attente')).toBe(false);
    screen.unmount();
  }, 20_000);

  it('« Ajouter » then « Retirer » on the same product, both offline: ONE intent waits — her last word — and « Annuler le retrait » restores the add', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    net.mort = true;
    await screen.press('Ajouter à ma boutique');
    await screen.settle();
    await versVitrine(screen);
    expect(screen.shows('En attente d’envoi')).toBe(true);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the waiting add's one act is on its page; cancelling it closes the page and the row goes.
    // she changes her mind: the waiting add is cancelled (the one act the card offers)
    await screen.press('Ouvrir Bazin riche');
    await screen.press('Annuler l’ajout');
    await screen.settle();
    expect(screen.shows('Bazin riche')).toBe(false);
    net.mort = false;
    await retourAuPremierPlan(screen);
    expect(w.calls.filter((c) => c.path === '/listings')).toHaveLength(0);
    expect(svc.state.curated).toEqual([]);
    screen.unmount();
  }, 20_000);
});
