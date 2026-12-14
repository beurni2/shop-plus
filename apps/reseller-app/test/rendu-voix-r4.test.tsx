import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Wire } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — REDESIGN-R4 R41/R42: her product's voice presentation ═══
 *
 * R41 « Présenter ce produit »: she records, listens, and keeps it — it is
 * « en ligne » only on the service's answer. Dropping a take never sends a
 * delete. R42 « Votre présentation vocale »: a live note can be listened to,
 * replaced or deleted, and the delete asks first.
 *
 * THE FIX THESE STAND ON: a replacement take that ends without the service's
 * yes (« Annuler », a refused upload, a refused microphone) leaves her live
 * note on her screen — the note buyers still hear — instead of « no note ».
 *
 * Only `globalThis.fetch` is faked (`wire`) and the native doubles stand in for
 * the phone; the App and the sheet are the shipped files. The fake service is
 * STATEFUL like the Worker: an accepted upload points the shop at the note
 * (`productNotes[pid] = {status:'ready', url, durationMs}`) and answers 201
 * `{kind:'voice', status:'live', url}`; the remove route clears it and answers
 * the shop. Bound: no claim about appearance, and none that sound was heard.
 */

const PV = 'pv-bazin';
const URL_LIVE = 'https://media.test/voice/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.m4a';
const URL_NEUVE = 'https://media.test/voice/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.m4a';
const offer = { productVersionId: PV, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000, available: 5, productName: 'Bazin riche', assetRefs: [], category: 'mode' };
const sf = (notes: Record<string, unknown>) => ({
  id: 'SF', resellerId: 'RS', slug: 'boutique-0001', discoverable: true, curatedItems: [PV], name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
  createdAt: '2026-08-11T08:00:00.000Z', updatedAt: '2026-08-11T08:00:00.000Z', tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' },
  theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: notes,
});

const R41 = 'Présenter ce produit';
const R42 = 'Votre présentation vocale';
const GARDER_PRISE = 'Garder cette présentation';
const RESTE = 'Tant que la nouvelle n’est pas en ligne, vos clientes entendent l’ancienne.';
const QUESTION = 'Supprimer cette présentation ? Vos clientes ne l’entendront plus sur la page du produit.';
const ECHEC = 'Note pas envoyée. Réessayez dans un moment.';
const MICRO = 'Micro refusé. Autorisez le micro pour enregistrer une note.';

/** The shop's note and the upload's answer, as the Worker holds them. */
function service(depart: Record<string, unknown> | null): { routes: Route[]; etat: { note: Record<string, unknown> | null; accepte: boolean } } {
  const etat = { note: depart, accepte: true };
  const routes: Route[] = [
    (p) => (p === '/supply-projections' ? { status: 200, json: { offers: [offer], diagnostic: { status: 'ok', refusals: [] } } } : null),
    (p) => (p === '/storefronts' ? { status: 200, json: [] as never } : null),
    (p) => (/^\/storefronts\/[^/]+$/.test(p) ? { status: 200, json: sf(etat.note === null ? {} : { [PV]: etat.note }) as never } : null),
    (p) => (/^\/listings\/by-pid\//.test(p) ? { status: 404, json: {} } : null),
    (p) => {
      if (p !== '/media/upload') return null;
      if (!etat.accepte) return { status: 503, json: { service: 'storefront-service', error: 'unavailable' } };
      etat.note = { status: 'ready', url: URL_NEUVE, durationMs: 0 };
      return { status: 201, json: { service: 'storefront-service', kind: 'voice', status: 'live', url: URL_NEUVE, durationMs: 0 } };
    },
    (p, body) => {
      if (!/^\/storefronts\/[^/]+\/voice\/remove$/.test(p) || body === null) return null;
      etat.note = null;
      return { status: 200, json: { status: 'removed', storefront: sf({}) } as never };
    },
  ];
  return { routes, etat };
}

const suppressions = (fils: Wire) => fils.calls.filter((c) => /\/voice\/remove$/.test(c.path));
const envois = (fils: Wire) => fils.calls.filter((c) => c.path === '/media/upload');

async function ouvrirLaNote(depart: Record<string, unknown> | null) {
  const svc = service(depart);
  const fils = wire(svc.routes);
  const screen = await mountApp();
  await screen.press('Boutique');
  await screen.press('Ouvrir Bazin riche');
  await screen.press('Note vocale');
  await screen.settle();
  return { screen, fils, etat: svc.etat };
}

async function laisser(screen: Awaited<ReturnType<typeof mountApp>>, n = 4): Promise<void> {
  for (let i = 0; i < n; i++) await screen.settle();
}

beforeEach(() => { vi.resetModules(); wiredEnv(); resetFiles(); });
afterEach(() => { delete (globalThis as { fetch?: unknown }).fetch; });

describe('R41 — Présenter ce produit', () => {
  it('no note → Enregistrer → Arrêter → Écouter + « Garder cette présentation » → the upload reaches the wire → « En ligne » on the R42 face', async () => {
    const { screen, fils } = await ouvrirLaNote(null);
    expect(screen.shows(R41), `on screen: ${JSON.stringify(screen.texts().slice(-10))}`).toBe(true);
    expect(screen.shows('Bazin riche'), 'the product she presents is named').toBe(true);
    await screen.press('Enregistrer une note');
    expect(screen.shows('Enregistrement…')).toBe(true);
    await screen.press('Arrêter');
    // The take: listen first, then keep it. Nothing on it can delete anything.
    expect(screen.canPress(GARDER_PRISE)).toBe(true);
    expect(screen.canPress('Supprimer'), 'a take in her hands offers no delete').toBe(false);
    expect(screen.shows(RESTE), 'there is no old note to speak of').toBe(false);
    await screen.press('Écouter', 1);
    const audio = await import('./doubles/expo-audio');
    expect(audio.journalLecteur, 'Écouter on the take reached the player').toContain(`play:${audio.PRISE_URI}`);
    // No sound is assumed to have been heard, and nothing autoplays: the only play is hers.
    expect(audio.journalLecteur.filter((e) => e.startsWith('play:'))).toEqual([`play:${audio.PRISE_URI}`]);

    await screen.press(GARDER_PRISE);
    await laisser(screen, 6);
    const ups = envois(fils);
    expect(ups, 'the take never reached the service').toHaveLength(1);
    expect(ups[0]!.search).toContain(`pid=${PV}`);
    expect(ups[0]!.bytes).toBeGreaterThan(0);
    // Live only on the service's answer — and the sheet becomes R42.
    expect(screen.shows('En ligne')).toBe(true);
    expect(screen.shows(R42)).toBe(true);
    expect(screen.canPress('Remplacer')).toBe(true);
    expect(suppressions(fils)).toEqual([]);
    screen.unmount();
  });

  it('« Annuler » on a recorded FIRST take sends no delete and gives « Enregistrer » back', async () => {
    const { screen, fils } = await ouvrirLaNote(null);
    await screen.press('Enregistrer une note');
    await screen.press('Arrêter');
    expect(screen.canPress(GARDER_PRISE), 'CONTROL — the take is in her hands').toBe(true);
    await screen.press('Annuler');
    await laisser(screen);
    expect(suppressions(fils), 'dropping a take must never send a delete').toEqual([]);
    expect(envois(fils)).toEqual([]);
    expect(screen.canPress('Enregistrer une note'), 'she can record again').toBe(true);
    expect(screen.shows(R41)).toBe(true);
    expect(screen.canPress(GARDER_PRISE)).toBe(false);
    screen.unmount();
  });
});

describe('R42 — Votre présentation vocale: the live note is kept until a new one is accepted', () => {
  const LIVE = { status: 'ready', url: URL_LIVE, durationMs: 8_000 };

  it('« Remplacer » → recording → « Annuler »: the R42 face again, the SAME live note playable, no delete on the wire', async () => {
    const { screen, fils } = await ouvrirLaNote(LIVE);
    expect(screen.shows(R42), `on screen: ${JSON.stringify(screen.texts().slice(-10))}`).toBe(true);
    expect(screen.shows('En ligne')).toBe(true);
    expect(screen.shows('Vos clientes l’écoutent sur la fiche de l’article.'), 'the public nature is said').toBe(true);
    await screen.press('Remplacer');
    expect(screen.shows('Enregistrement…'), 'the new take is running').toBe(true);
    expect(screen.shows(RESTE), 'she is told her clientes still hear the old one').toBe(true);
    await screen.press('Annuler');
    await laisser(screen);
    expect(screen.shows(R42), 'back on her live note, not « no note »').toBe(true);
    expect(screen.shows('En ligne')).toBe(true);
    expect(screen.shows('0:08'), 'the live note’s own length is back').toBe(true);
    // The card renders first, the sheet last: index 1 is the sheet's Écouter.
    await screen.press('Écouter', 1);
    const audio = await import('./doubles/expo-audio');
    expect(audio.journalLecteur, 'the SAME live note must be playable').toContain(`play:${URL_LIVE}`);
    expect(suppressions(fils)).toEqual([]);
    expect(envois(fils)).toEqual([]);
    screen.unmount();
  });

  it('the phone’s Back during a replacement take closes the sheet and keeps the live note', async () => {
    const { screen, fils } = await ouvrirLaNote(LIVE);
    await screen.press('Remplacer');
    const feuille = screen.tree.root.findAll((x) => (x.type as unknown) === 'Modal' && x.findAll((y) => typeof y.props['children'] === 'string' && y.props['children'] === 'Enregistrement…').length > 0)[0];
    expect(feuille, 'the sheet is on screen').toBeDefined();
    await act(async () => {
      (feuille!.props['onRequestClose'] as () => void)();
    });
    await laisser(screen);
    expect(screen.shows('Note vocale en ligne'), 'her product page still says the note is online').toBe(true);
    await screen.press('Note vocale');
    expect(screen.shows(R42)).toBe(true);
    expect(suppressions(fils)).toEqual([]);
    screen.unmount();
  });

  it('the phone’s Back over a STOPPED replacement take gives the live note back: her card says « en ligne » and plays what her clientes hear', async () => {
    const { screen, fils } = await ouvrirLaNote(LIVE);
    await screen.press('Remplacer');
    await screen.press('Arrêter');
    await laisser(screen);
    expect(screen.canPress(GARDER_PRISE), 'CONTROL — a stopped take is in her hands').toBe(true);
    const feuille = screen.tree.root.findAll((x) => (x.type as unknown) === 'Modal' && x.findAll((y) => typeof y.props['children'] === 'string' && y.props['children'] === GARDER_PRISE).length > 0)[0];
    expect(feuille, 'the sheet is on screen').toBeDefined();
    await act(async () => {
      (feuille!.props['onRequestClose'] as () => void)();
    });
    await laisser(screen);
    expect(screen.shows('Note vocale en ligne'), `her product page says the note is online: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Note vocale à publier'), 'no take is left behind the closed sheet').toBe(false);
    await screen.press('Note vocale');
    expect(screen.shows(R42)).toBe(true);
    expect(suppressions(fils)).toEqual([]);
    expect(envois(fils)).toEqual([]);
    screen.unmount();
  });

  it('« Remplacer » → stop → the upload is refused: the take is kept, the « stays online » line is shown, no delete', async () => {
    const { screen, fils, etat } = await ouvrirLaNote(LIVE);
    etat.accepte = false;
    await screen.press('Remplacer');
    await screen.press('Arrêter');
    await screen.press(GARDER_PRISE);
    await laisser(screen, 6);
    expect(envois(fils), 'the upload was attempted').toHaveLength(1);
    expect(screen.shows(ECHEC)).toBe(true);
    expect(screen.canPress(GARDER_PRISE), 'her take is still hers to send again').toBe(true);
    expect(screen.shows(RESTE), 'she is told her current presentation stays online').toBe(true);
    expect(suppressions(fils)).toEqual([]);
    expect(etat.note, 'the shop still serves the old note').toEqual(LIVE);
    screen.unmount();
  });

  it('« Supprimer » asks first; « Garder » sends nothing; « Oui, supprimer » sends the delete and the sheet comes back to R41', async () => {
    const { screen, fils, etat } = await ouvrirLaNote(LIVE);
    await screen.press('Supprimer');
    await laisser(screen);
    expect(screen.shows(QUESTION), 'the delete must ask first').toBe(true);
    expect(suppressions(fils), 'asking sends nothing').toEqual([]);
    await screen.press('Garder');
    expect(screen.shows(QUESTION)).toBe(false);
    expect(screen.canPress('Supprimer')).toBe(true);
    expect(suppressions(fils), '« Garder » sends nothing').toEqual([]);

    await screen.press('Supprimer');
    await screen.press('Oui, supprimer');
    await laisser(screen);
    const rm = suppressions(fils);
    expect(rm, 'the confirmed delete reaches the service').toHaveLength(1);
    expect(rm[0]!.body?.['pid']).toBe(PV);
    expect(etat.note).toBeNull();
    expect(screen.shows('Note supprimée.')).toBe(true);
    expect(screen.shows(R41), 'the sheet is back to presenting the product').toBe(true);
    expect(screen.canPress('Enregistrer une note')).toBe(true);
    screen.unmount();
  });

  it('the microphone is refused on « Remplacer »: the designed refused state, and the live note untouched', async () => {
    const { screen, fils } = await ouvrirLaNote(LIVE);
    const audio = await import('./doubles/expo-audio');
    audio.prochainMicroRefuse();
    await screen.press('Remplacer');
    await laisser(screen);
    expect(screen.shows(MICRO)).toBe(true);
    expect(screen.canPress('Réessayer'), 'her way to ask again').toBe(true);
    expect(screen.shows('Enregistrement…'), 'nothing records without the microphone').toBe(false);
    expect(screen.shows(R42)).toBe(true);
    expect(screen.shows('En ligne')).toBe(true);
    await screen.press('Écouter', 1);
    expect(audio.journalLecteur).toContain(`play:${URL_LIVE}`);
    expect(suppressions(fils)).toEqual([]);
    expect(envois(fils)).toEqual([]);
    screen.unmount();
  });
});
