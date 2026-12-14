import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

// PIN EVOLVED (REDESIGN-R4 phase 5b, R60): « Annulé. Rien n’a été envoyé. » is « Annulé. Cet envoi ne partira pas. » — a send that timed out may have landed, so « nothing was sent » could be false.

/** The double as the App gets it: imported AFTER the module reset, so it is the same instance the App writes through. */
const appareil = () => import('./doubles/expo-file-system');
const refuserEcritures = async (n?: number): Promise<void> => (await appareil()).refuserEcritures(n);

/**
 * ═══ RENDU-RÉEL — ECRANS-REVENDEUSE-1: her waiting list on a phone that refuses to write ═══
 *
 * A full phone refuses every write (the expo-file-system double's full-disk
 * hold, bound at its definition). What her phone could not keep is SAID as
 * not kept, never shown as waiting, and never sent by itself later; what it
 * still holds is shown and said as it is. Walked on the REAL App, only
 * `globalThis.fetch` faked — the storefront stand-in is `rendu-file-attente`'s,
 * certified there to the real Worker — and the network cut by a switch around
 * it. The four questions: the tree survives each tap (and no promise is left
 * rejected with nobody to hear it); the primary action stays there and
 * pressable; an act that fires by itself leaves a way out; she reaches the
 * next step.
 *
 * NEVER CLAIMED: anything about appearance.
 */

const PV_A = 'pv-bazin';
const PV_B = 'pv-sac';
const NAMES: Record<string, string> = { [PV_A]: 'Bazin riche', [PV_B]: 'Sac en cuir' };

const PAS_GARDE_AJOUT = 'L’envoi n’a pas marché. Réessayez dans un moment.';
const PAS_GARDE_RETRAIT = "Ce produit n'a pas été retiré. Réessayez.";
const PAS_GARDE_BOUTIQUE = 'Pas enregistré. Réessayez dans un moment.';
const CHOIX_PAS_GARDE = 'Votre téléphone n’a pas pu garder ce choix. La liste reste comme avant : réessayez.';
// PIN EVOLVED (REDESIGN-R4 phase 3): « marge » never shows where she reads (his 2026-08-15 ruling).
const MARGE_PAS_GARDEE = 'Votre téléphone n’a pas pu garder ce montant. L’ajout attend toujours avec le montant d’avant.';
const ENVOYE_PAS_NOTE = 'C’est parti. Votre téléphone n’a pas pu le noter, alors il le renverra : rien ne sera fait deux fois.';
const ANCIENS_GARDES =
  'C’est enregistré. Votre téléphone garde encore d’anciens changements : ils repartiront tout seuls et remplaceront ceux-ci. Annulez-les dans « Boutique » si vous n’en voulez plus.';
const ANNULE_DEJA_PARTI = 'Retiré de la liste. Mais l’envoi était déjà arrivé : ce changement est fait.';
const RETRAIT_ENCORE =
  'Votre téléphone garde encore le retrait de Bazin riche : il repartira tout seul et l’enlèvera de votre boutique. Touchez « Annuler le retrait » si vous voulez le garder.';

const offer = (pv: string) => ({
  productVersionId: pv, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000, available: 5,
  productName: NAMES[pv] ?? pv, assetRefs: [] as string[], category: 'mode',
});

function storefront(curated: readonly string[], extra: Record<string, unknown> = {}) {
  return {
    id: 'SF', resellerId: 'RS', slug: 'boutique-0001', discoverable: true, curatedItems: [...curated],
    name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
    createdAt: '2026-09-12T08:00:00.000Z', updatedAt: '2026-09-12T08:00:00.000Z',
    tagline: 'Ancienne phrase', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
    sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
    ...extra,
  };
}

/**
 * THE STOREFRONT STAND-IN of `rendu-file-attente.test.tsx` (certified there to
 * `republish-idempotent.e2e`, `vitrine-retrait.e2e` and `file-attente.e2e`),
 * with the identity door of `rendu-revendeuse-vraie.test.tsx` beside it.
 */
function service(opts: { offers: readonly string[]; curated: readonly string[]; refuserMarge?: boolean }) {
  const state = {
    curated: [...opts.curated],
    publishes: [] as { pid: string; markup: number }[],
    removeCalls: 0,
    identites: [] as Record<string, unknown>[],
    extra: {} as Record<string, unknown>,
  };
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
      if (!replay) return { status: 200, json: { status: 'published' } };
      if (absent) return { status: 200, json: { status: 'idempotent', remise: true, storefront: storefront(state.curated, state.extra) as never } };
      return { status: 200, json: { status: 'idempotent' } };
    },
    (path, body) => {
      if (!/^\/storefronts\/[^/]+\/items\/remove$/.test(path)) return null;
      state.removeCalls += 1;
      const pid = typeof body?.['pid'] === 'string' ? (body['pid'] as string) : '';
      const present = state.curated.includes(pid);
      state.curated = state.curated.filter((p) => p !== pid);
      return { status: 200, json: { status: present ? 'removed' : 'not_present', storefront: storefront(state.curated, state.extra) as never } };
    },
    (path, body) => {
      if (!/^\/storefronts\/[^/]+\/identity$/.test(path)) return null;
      const patch = (body?.['patch'] ?? {}) as Record<string, unknown>;
      state.identites.push(patch);
      state.extra = { ...state.extra, ...patch, updatedAt: `2026-09-12T08:00:${String(10 + state.identites.length)}.000Z` };
      return { status: 200, json: { status: 'saved' } };
    },
    (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
    (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: storefront(state.curated, state.extra) as never } : null),
    (path) => (/^\/listings\/by-pid\//.test(path) ? { status: 404, json: { error: 'not_found' } } : null),
  ];
  return { routes, state };
}

/** The network switch: all of it, only the shop read, or only the removal. */
function reseau(): { mort: boolean; lectureMorte: boolean; retraitMort: boolean } {
  const etat = { mort: false, lectureMorte: false, retraitMort: false };
  const fil = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit): Promise<Response> => {
    const chemin = new URL(input, 'http://shop.test').pathname;
    const lecture = (init?.method ?? 'GET') === 'GET' && /^\/storefronts\/[^/]+$/.test(chemin);
    const retrait = /\/items\/remove$/.test(chemin);
    if (etat.mort || (etat.lectureMorte && lecture) || (etat.retraitMort && retrait)) throw new TypeError('Network request failed');
    return fil(input, init);
  }) as typeof fetch;
  return etat;
}

async function laisserPasser(screen: Screen, n = 10): Promise<void> {
  for (let i = 0; i < n; i++) await screen.settle();
}

/** The OS brings the app back to the front — the outbox's own replay signal. */
async function retourAuPremierPlan(screen: Screen): Promise<void> {
  const { AppState } = await import('./doubles/react-native');
  await act(async () => {
    AppState.simuler('active');
  });
  await laisserPasser(screen);
}

/** A promise rejected with nobody to hear it is a tap whose failure vanished. */
const rejets: unknown[] = [];
const surRejet = (r: unknown): void => {
  rejets.push(r);
};
async function aucunRejetPerdu(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  expect(rejets.map(String), 'no promise rejected with nobody to hear it').toEqual([]);
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  rejets.length = 0;
  process.on('unhandledRejection', surRejet);
});
afterEach(() => {
  process.off('unhandledRejection', surRejet);
  delete (globalThis as { fetch?: unknown }).fetch;
});

/**
 * PIN EVOLVED (REDESIGN-R4 R17/R18, founder card 2026-12-14 « Show "Produit
 * ajouté" »): an add leaves her ON the product, whose page says what happened;
 * Ma Vitrine — the waiting card, the outbox — is « Voir dans ma vitrine ».
 */
async function versVitrine(screen: Screen): Promise<void> {
  await screen.press('Voir dans ma boutique');
  await screen.settle();
}

/** An add kept while the phone could still write: the waiting card on Ma Vitrine. */
async function ajoutGarde(screen: Screen, net: ReturnType<typeof reseau>): Promise<void> {
  await screen.press('Opportunités');
  await screen.press('Bazin riche');
  net.mort = true;
  await screen.press('Ajouter à ma boutique');
  await laisserPasser(screen);
  await versVitrine(screen);
  expect(screen.shows('En attente d’envoi'), 'setup: the add is kept').toBe(true);
}

describe('ECRANS-REVENDEUSE-1 R2 — no network AND a phone that cannot write: the act is said as not kept, and never sent behind her back', () => {
  it('« Ajouter à ma vitrine »: told it was not kept; still on the fiche with the button; Ma Vitrine shows no waiting card; nothing leaves once the network is back', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    net.mort = true;
    await refuserEcritures();
    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(screen.shows(PAS_GARDE_AJOUT), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Envoi en cours…'), 'the sending sentence never stays').toBe(false);
    expect(screen.shows('gardé sur votre téléphone'), 'never « kept »').toBe(false);
    expect(screen.canPress('Ajouter à ma boutique'), 'the next step: she can try again').toBe(true);

    await screen.press('← Retour');
    await screen.press('Boutique');
    await laisserPasser(screen);
    expect(screen.shows('En attente d’envoi'), 'no waiting card').toBe(false);
    expect(screen.shows('envoi attend sur votre téléphone'), 'no banner').toBe(false);

    net.mort = false;
    await refuserEcritures(0);
    await retourAuPremierPlan(screen);
    expect(w.calls.filter((c) => c.path === '/listings'), 'nothing she was not shown is sent').toHaveLength(0);
    expect(svc.state.curated).toEqual([]);
    screen.unmount();
  }, 20_000);

  it('« Retirer de ma vitrine »: told it was not removed; the card stays, never « Retrait en attente »; nothing leaves later', async () => {
    const svc = service({ offers: [PV_A, PV_B], curated: [PV_A, PV_B] });
    wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisserPasser(screen);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the removal is on the product page and confirmed in the question (R24); the same refusal is said, nothing is kept, the product stays and « Retirer » is pressable again.
    await screen.press('Ouvrir Bazin riche');
    net.mort = true;
    await refuserEcritures();
    await screen.press('Retirer de ma boutique');
    await screen.press('Retirer ce produit');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(screen.shows(PAS_GARDE_RETRAIT), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Retrait en attente')).toBe(false);
    expect(screen.shows('gardé sur votre téléphone')).toBe(false);
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.canPress('Retirer de ma boutique'), 'she can try again').toBe(true);

    net.mort = false;
    await refuserEcritures(0);
    await retourAuPremierPlan(screen);
    expect(svc.state.removeCalls, 'nothing she was not shown is sent').toBe(0);
    expect(svc.state.curated).toEqual([PV_A, PV_B]);
    screen.unmount();
  }, 20_000);

  it('« Personnaliser »: told it was not saved; no banner; nothing leaves later', async () => {
    const svc = service({ offers: [PV_A], curated: [PV_A] });
    wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisserPasser(screen);
    await screen.press('Personnaliser ma boutique');
    await laisserPasser(screen);
    net.mort = true;
    await refuserEcritures();
    await screen.press('Identité');
    await screen.settle();
    await screen.type('Phrase hors ligne', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(screen.shows(PAS_GARDE_BOUTIQUE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Enregistré — visible immédiatement')).toBe(false);
    expect(screen.texts().some((t) => t.includes('gardé') && t.includes('téléphone'))).toBe(false);
    expect(screen.shows('envoi attend sur votre téléphone')).toBe(false);
    expect(screen.canPress('Enregistrer'), 'she can try again').toBe(true);

    net.mort = false;
    await refuserEcritures(0);
    await retourAuPremierPlan(screen);
    expect(svc.state.identites, 'nothing she was not shown is sent').toEqual([]);
    screen.unmount();
  }, 20_000);

  it('the marge on a WAITING card: a change the phone could not keep is said, the card keeps the kept marge, and the replay signs what the card reads', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await ajoutGarde(screen, net);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the inline field is gone; she applies 500 from the sheet on the waiting product's page; the refusal is said there, the page keeps the kept amount, and the replay (sent from Ma Vitrine's banner) signs it.
    await screen.press('Ouvrir Bazin riche');
    await refuserEcritures();
    await screen.press('Changer le montant ajouté');
    await screen.type('500', 'Vous ajoutez, en FCFA');
    await screen.press('Appliquer ce montant');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(screen.shows(MARGE_PAS_GARDEE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('En attente d’envoi')).toBe(true);
    // PIN EVOLVED (REDESIGN-R4 phase 3, review): the sheet stays open on the refusal with what she typed, and she can try again or close it.
    const champ = screen.tree.root.findAllByType('TextInput' as never).find((i) => String(i.props['accessibilityLabel'] ?? '').includes('Vous ajoutez'));
    expect(champ?.props['value'], 'her figure is kept').toBe('500');
    expect(screen.canPress('Appliquer ce montant')).toBe(true);
    // « Annuler l’ajout » (the page, first) also carries the word; the sheet's own « Annuler » comes after it.
    await screen.press('Annuler', 1);
    expect(screen.shows('Ce que vous ajoutez'), 'the sheet closed').toBe(false);
    expect(screen.shows('En attente d’envoi'), 'the add still waits: only the sheet closed').toBe(true);
    // The sheet's preview of her typed figure left with the sheet; the page reads the kept amount.
    expect(screen.texts().join(' | '), 'the card never reads a price the replay will not sign').not.toMatch(/10[\s  ]500/);

    net.mort = false;
    await refuserEcritures(0);
    await screen.press('← Retour');
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    const pubs = w.calls.filter((c) => c.path === '/listings');
    expect(pubs).toHaveLength(1);
    expect(pubs[0]?.body?.['markup'], 'the kept marge, the one the card read').toBe(0);
    screen.unmount();
  }, 20_000);

  it('« Annuler l’ajout » the phone could not keep: said; the card still waits with its way out; it is what leaves once the network is back', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await ajoutGarde(screen, net);
    // PIN EVOLVED (REDESIGN-R4 phase 3): « Annuler l’ajout » is on the waiting product's page; a cancel the phone could not keep is said there, the page stays with its way out, and what leaves is sent from Ma Vitrine's banner.
    await screen.press('Ouvrir Bazin riche');
    await refuserEcritures();
    await screen.press('Annuler l’ajout');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(screen.shows(CHOIX_PAS_GARDE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Annulé. Cet envoi ne partira pas.')).toBe(false);
    expect(screen.shows('En attente d’envoi'), 'the list stays as it was').toBe(true);
    expect(screen.canPress('Annuler l’ajout'), 'the way out is still there').toBe(true);

    net.mort = false;
    await refuserEcritures(0);
    await screen.press('← Retour');
    expect(screen.shows('En attente d’envoi'), 'her list still shows it waiting').toBe(true);
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    expect(w.calls.filter((c) => c.path === '/listings'), 'the card she still saw waiting is what left').toHaveLength(1);
    expect(svc.state.curated).toEqual([PV_A]);
    screen.unmount();
  }, 20_000);

  it('« Retirer de la liste » on a failed line the phone could not keep: said; the line stays; nothing is sent', async () => {
    const svc = service({ offers: [PV_A], curated: [], refuserMarge: true });
    wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await ajoutGarde(screen, net);
    net.mort = false;
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    expect(screen.shows('N’a pas pu partir'), 'setup: the line failed').toBe(true);
    await refuserEcritures();
    await screen.press('Retirer de la liste');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(screen.shows(CHOIX_PAS_GARDE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('N’a pas pu partir'), 'the line stays as the phone holds it').toBe(true);
    expect(svc.state.publishes, 'nothing was sent again').toHaveLength(1);
    screen.unmount();
  }, 20_000);

  it('the replay: a send that landed but the phone could not note is said once a session; the card stays as the phone holds it; once the phone writes again it leaves, added once', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await ajoutGarde(screen, net);
    net.mort = false;
    await refuserEcritures();
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(w.calls.filter((c) => c.path === '/listings'), 'the send left').toHaveLength(1);
    expect(screen.shows(ENVOYE_PAS_NOTE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('En attente d’envoi'), 'as the phone holds it').toBe(true);
    expect(screen.shows('Envoyé. Votre boutique est à jour.')).toBe(false);

    // the sentence clears; a second pass on the same full phone does not say it again
    await new Promise((r) => setTimeout(r, 2_800));
    await laisserPasser(screen);
    expect(screen.shows(ENVOYE_PAS_NOTE), 'setup: the first sentence cleared').toBe(false);
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    await aucunRejetPerdu();
    expect(w.calls.filter((c) => c.path === '/listings')).toHaveLength(2);
    expect(screen.shows(ENVOYE_PAS_NOTE), 'said once a session').toBe(false);

    // the phone writes again: the next pass notes it, and it was added once
    await refuserEcritures(0);
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    expect(w.calls.filter((c) => c.path === '/listings')).toHaveLength(3);
    expect(svc.state.curated, 'nothing done twice').toEqual([PV_A]);
    expect(screen.shows('En attente d’envoi')).toBe(false);
    screen.unmount();
  }, 20_000);

  it('a save that LANDED while an older change still waits: « Enregistré » stands, and if the phone cannot drop the older one she is told it will still leave and replace hers', async () => {
    const svc = service({ offers: [PV_A], curated: [PV_A] });
    wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisserPasser(screen);
    await screen.press('Personnaliser ma boutique');
    await laisserPasser(screen);
    net.mort = true;
    await screen.press('Identité');
    await screen.settle();
    await screen.type('Phrase P1', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer');
    await laisserPasser(screen);
    expect(screen.shows('1 envoi attend sur votre téléphone'), 'setup: P1 is kept').toBe(true);

    net.mort = false;
    await refuserEcritures();
    await screen.press('Identité');
    await screen.settle();
    await screen.type('Phrase P2', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(svc.state.identites.at(-1)?.['tagline'], 'P2 landed').toBe('Phrase P2');
    expect(screen.shows('Enregistré — visible immédiatement'), 'the plain sentence never hides the older change: line 4 says both').toBe(false);
    expect(screen.shows(ANCIENS_GARDES), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('1 envoi attend sur votre téléphone'), 'the older change is shown, as the phone holds it').toBe(true);
    screen.unmount();
  }, 20_000);
});

describe('ECRANS-REVENDEUSE-1 — what her phone could not note is told as it is', () => {
  it('« Annuler l’ajout » after a send that LANDED but her phone could not note: she is told it already arrived, never « Rien n’a été envoyé »', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await ajoutGarde(screen, net);
    net.mort = false;
    await refuserEcritures();
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    expect(svc.state.curated, 'setup: the send landed').toEqual([PV_A]);
    expect(screen.shows('En attente d’envoi'), 'setup: not noted, so still waiting').toBe(true);

    await refuserEcritures(0);
    // PIN EVOLVED (REDESIGN-R4 phase 3): « Annuler l’ajout » is on the waiting product's page; the sentence and the list are the same assertions.
    await screen.press('Ouvrir Bazin riche');
    await screen.press('Annuler l’ajout');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(screen.shows(ANNULE_DEJA_PARTI), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Annulé. Cet envoi ne partira pas.'), 'never told nothing was sent').toBe(false);
    expect(screen.shows('En attente d’envoi'), 'it left the list').toBe(false);
    expect(w.calls.filter((c) => c.path === '/listings'), 'nothing sent again').toHaveLength(1);
    screen.unmount();
  }, 20_000);

  it('the replay: a send the service REFUSED that her phone could not note is never told « C’est parti »; the card still waits, as the phone holds it', async () => {
    const svc = service({ offers: [PV_A], curated: [], refuserMarge: true });
    wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await ajoutGarde(screen, net);
    net.mort = false;
    await refuserEcritures();
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    expect(svc.state.publishes, 'setup: the send left and was refused').toHaveLength(1);
    expect(screen.shows(ENVOYE_PAS_NOTE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(false);
    expect(screen.texts().some((x) => x.startsWith('C’est parti')), 'never « C’est parti » for a refusal').toBe(false);
    expect(screen.shows('En attente d’envoi'), 'as the phone holds it').toBe(true);
    expect(screen.shows('N’a pas pu partir'), 'never « failed » in memory alone').toBe(false);
    screen.unmount();
  }, 20_000);

  it('a save that LANDED shares no field with the older kept change: nothing is written to her phone and nothing more is said', async () => {
    const svc = service({ offers: [PV_A], curated: [PV_A] });
    wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisserPasser(screen);
    await screen.press('Personnaliser ma boutique');
    await laisserPasser(screen);
    net.mort = true;
    await screen.press('Identité');
    await screen.settle();
    await screen.type('Phrase P1', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer');
    await laisserPasser(screen);
    expect(screen.shows('1 envoi attend sur votre téléphone'), 'setup: P1 is kept').toBe(true);

    net.mort = false;
    await refuserEcritures();
    const ecritures = async (): Promise<number> =>
      (await appareil()).journalActes.filter((a) => a.acte === 'write' && a.cle.includes('file-attente')).length;
    const avant = await ecritures();
    // PIN EVOLVED (REDESIGN-R4 R26): the row reads « Apparence ».
    await screen.press('Apparence');
    await laisserPasser(screen);
    await screen.press('Royale');
    await laisserPasser(screen);
    // PIN EVOLVED (REDESIGN-R4 R33): the preview's one primary reads « Appliquer ce modèle ».
    await screen.press('Appliquer ce modèle');
    await laisserPasser(screen);

    await aucunRejetPerdu();
    await laisserPasser(screen);
    expect(svc.state.identites.at(-1), 'the header style landed, alone').toEqual({ headerStyle: 'royale' });
    expect(await ecritures(), 'nothing of the kept change was touched: no write').toBe(avant);
    expect(screen.shows(ANCIENS_GARDES), `on screen: ${JSON.stringify(screen.texts())}`).toBe(false);
    expect(screen.shows('Modèle Royale appliqué.'), 'her save is said').toBe(true);
    screen.unmount();
  }, 20_000);
});

describe('ECRANS-REVENDEUSE-1 — an add that landed while a removal of the same product still waits', () => {
  it('the phone cannot drop the waiting removal: she is told it will still leave and take the product out, and the card shows it with its way out', async () => {
    const svc = service({ offers: [PV_A], curated: [PV_A] });
    wire(svc.routes);
    const net = reseau();
    const premier = await mountApp();
    await premier.press('Boutique');
    await laisserPasser(premier);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the removal is kept from the product page after the question (R24); on the second boot the waiting removal is on her row, and its way out on the product page.
    await premier.press('Ouvrir Bazin riche');
    net.mort = true;
    await premier.press('Retirer de ma boutique');
    await premier.press('Retirer ce produit');
    await laisserPasser(premier);
    expect(premier.shows('Retrait en attente'), 'setup: the removal is kept').toBe(true);
    premier.unmount();

    // restart: the feed answers, her shop's read and the removal do not
    net.mort = false;
    net.lectureMorte = true;
    net.retraitMort = true;
    const screen = await mountApp();
    await laisserPasser(screen);
    expect(svc.state.removeCalls, 'setup: the removal still waits').toBe(0);
    await screen.press('Opportunités');
    await laisserPasser(screen);
    await screen.press('Bazin riche');
    await laisserPasser(screen);
    expect(screen.canPress('Ajouter à ma boutique'), 'setup: the fiche offers the add (the shop read is unknown)').toBe(true);
    await refuserEcritures();
    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);
    await versVitrine(screen);

    await aucunRejetPerdu();
    expect(svc.state.publishes, 'the add landed').toHaveLength(1);
    expect(screen.shows(RETRAIT_ENCORE), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Retrait en attente'), 'the waiting removal is on the card').toBe(true);
    await screen.press('Ouvrir Bazin riche');
    expect(screen.shows('Retrait en attente'), 'and on its page').toBe(true);
    expect(screen.canPress('Annuler le retrait'), 'with its way out').toBe(true);
    screen.unmount();
  }, 20_000);
});

describe('ECRANS-REVENDEUSE-1 R3 — refused on the first try, kept on the second', () => {
  it('the first tap is said as not kept; the second is kept and shown waiting ONCE; once the network is back it leaves ONCE', async () => {
    const svc = service({ offers: [PV_A], curated: [] });
    const w = wire(svc.routes);
    const net = reseau();
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    net.mort = true;
    await refuserEcritures(1);
    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);
    await aucunRejetPerdu();
    expect(screen.shows(PAS_GARDE_AJOUT), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.canPress('Ajouter à ma boutique')).toBe(true);

    await screen.press('Ajouter à ma boutique');
    await laisserPasser(screen);
    expect(screen.shows('Ajout en attente'), 'the product page says it is kept (R18)').toBe(true);

    await versVitrine(screen);
    expect(screen.texts().filter((t) => t === 'En attente d’envoi'), 'ONE waiting card').toHaveLength(1);
    expect(screen.shows('1 envoi attend sur votre téléphone.')).toBe(true);

    net.mort = false;
    await screen.press('Envoyer maintenant');
    await laisserPasser(screen);
    expect(w.calls.filter((c) => c.path === '/listings'), 'sent ONCE').toHaveLength(1);
    expect(svc.state.curated).toEqual([PV_A]);
    screen.unmount();
  }, 20_000);
});
