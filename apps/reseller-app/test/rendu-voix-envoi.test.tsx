import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * HER VOICE NOTE: THE WORDS SAY WHAT IS TRUE WHILE IT TRAVELS.
 *
 * She records a note for an article and taps « Publier ». The note leaves at
 * once, from this app, while it is open; nothing keeps it and sends it later.
 * So the words while it travels say that it is being sent and to keep the app
 * open, and the line under it says her clients hear it once it has arrived.
 * A send that fails tells her so and leaves « Publier » for her to try again.
 *
 * Only `globalThis.fetch` is faked (`wire`); the App and the voice sheet are
 * the shipped files. The fake service is the vitrine walk's certified one: a
 * stored upload answers 201 `{kind:'voice', status:'live', url, durationMs}`
 * and points the shop at the note (`productNotes[pid] = {status:'ready', url,
 * durationMs}`), which the app reads back to confirm. Bound: no claim about
 * appearance.
 */

const PV = 'pv-bazin';
const offer = { productVersionId: PV, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000, available: 5, productName: 'Bazin riche', assetRefs: [], category: 'mode' };
const sf = {
  id: 'SF', resellerId: 'RS', slug: 'boutique-0001', discoverable: true, curatedItems: [PV], name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
  createdAt: '2026-08-11T08:00:00.000Z', updatedAt: '2026-08-11T08:00:00.000Z', tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' },
  theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
};

const EN_COURS = 'Note en cours d’envoi. Gardez l’appli ouverte.';
const LIGNE = 'Vos clientes l’écoutent sur la fiche de l’article, une fois la note envoyée.';
const ECHEC = 'Note pas envoyée. Réessayez dans un moment.';
const EN_LIGNE = 'Votre note est en ligne';
/** The words that promised a send nothing makes. */
const PROMESSES = ['publiée dès que le réseau revient', 'Rien n’est envoyé tant que le réseau n’est pas revenu'];

beforeEach(() => { vi.resetModules(); wiredEnv(); resetFiles(); });
afterEach(() => { delete (globalThis as { fetch?: unknown }).fetch; });

describe('her voice note, while it travels', () => {
  it('« Publier »: the words say it is being sent and to keep the app open; a failed send says so and « Publier » is there again; the next send puts it online', async () => {
    let reseau = false;
    let lacher: () => void = () => {};
    const URL_NOTE = 'https://media.test/voice/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.m4a';
    let rangee: Record<string, unknown> | null = null;
    const routes: Route[] = [
      (p) => (p === '/supply-projections' ? { status: 200, json: { offers: [offer], diagnostic: { status: 'ok', refusals: [] } } } : null),
      (p) => (p === '/storefronts' ? { status: 200, json: [] as never } : null),
      (p) => (/^\/storefronts\/[^/]+$/.test(p) ? { status: 200, json: { ...sf, productNotes: rangee === null ? {} : { [PV]: rangee } } as never } : null),
      (p) => (/^\/listings\/by-pid\//.test(p) ? { status: 404, json: {} } : null),
      (p) => {
        if (p !== '/media/upload') return null;
        if (!reseau) return new Promise((_, reject) => { lacher = () => reject(new TypeError('Network request failed')); });
        rangee = { status: 'ready', url: URL_NOTE, durationMs: 0 };
        return { status: 201, json: { service: 'storefront-service', kind: 'voice', status: 'live', url: URL_NOTE, durationMs: 0 } };
      },
    ];
    const fils = wire(routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    // PIN EVOLVED (REDESIGN-R4 phase 3): the voice block is on her product's page (R23), one tap from its row; the same sheet and send are walked.
    await screen.press('Ouvrir Bazin riche');
    await screen.press('Note vocale');
    await screen.press('Enregistrer une note');
    await screen.press('Arrêter');
    const lu: string[] = [];
    // PIN EVOLVED (REDESIGN-R4 R41): the take's principal is now « Garder cette présentation » — the same publish, pending first, live only on the service's url.
    await screen.press('Garder cette présentation');
    for (let i = 0; i < 3; i++) await screen.settle();
    lu.push(...screen.texts());
    // While it travels: what is true, and nothing it cannot keep.
    expect(screen.shows(EN_COURS), JSON.stringify(screen.texts().filter((t) => t.includes('ote')))).toBe(true);
    expect(screen.shows(LIGNE), JSON.stringify(screen.texts().filter((t) => t.includes('ote')))).toBe(true);
    await act(async () => { lacher(); await Promise.resolve(); });
    for (let i = 0; i < 6; i++) await screen.settle();
    lu.push(...screen.texts());
    // Q3: the send failed by itself, and the way out is there.
    expect(screen.shows(ECHEC)).toBe(true);
    expect(screen.canPress('Garder cette présentation'), 'she can send it again').toBe(true);
    expect(lu.filter((t) => PROMESSES.some((p) => t.includes(p)))).toEqual([]);
    // Q4: with the network back, her own tap sends it and it is online.
    reseau = true;
    await screen.press('Garder cette présentation');
    for (let i = 0; i < 6; i++) await screen.settle();
    expect(fils.calls.filter((c) => c.path === '/media/upload').length).toBe(2);
    expect(screen.shows(EN_LIGNE)).toBe(true);
    screen.unmount();
  });

  it('while the phone is still reading her take, nothing is said to be on its way; a take it cannot read is told as not sent, and « Publier » sends it once it is there', async () => {
    const URL_NOTE = 'https://media.test/voice/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.m4a';
    let rangee: Record<string, unknown> | null = null;
    let lacherLecture: () => void = () => {};
    const routes: Route[] = [
      (p) => (p === '/supply-projections' ? { status: 200, json: { offers: [offer], diagnostic: { status: 'ok', refusals: [] } } } : null),
      (p) => (p === '/storefronts' ? { status: 200, json: [] as never } : null),
      (p) => (/^\/storefronts\/[^/]+$/.test(p) ? { status: 200, json: { ...sf, productNotes: rangee === null ? {} : { [PV]: rangee } } as never } : null),
      (p) => (/^\/listings\/by-pid\//.test(p) ? { status: 404, json: {} } : null),
      // The app's second road to her take's bytes, held: the step she waits on is the phone's own read.
      (p) => (p === '/rendu-cache/prise-rendu.m4a'
        ? new Promise((_, reject) => { lacherLecture = () => reject(new TypeError('file:// refused')); })
        : null),
      (p) => {
        if (p !== '/media/upload') return null;
        rangee = { status: 'ready', url: URL_NOTE, durationMs: 0 };
        return { status: 201, json: { service: 'storefront-service', kind: 'voice', status: 'live', url: URL_NOTE, durationMs: 0 } };
      },
    ];
    const fils = wire(routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    // PIN EVOLVED (REDESIGN-R4 phase 3): the voice block is on her product's page (R23), one tap from its row; the same sheet and send are walked.
    await screen.press('Ouvrir Bazin riche');
    await screen.press('Note vocale');
    await screen.press('Enregistrer une note');
    await screen.press('Arrêter');
    // Her take is no longer where the phone keeps it: the first read fails, the second is held.
    const appareil = await import('./doubles/expo-file-system');
    const { PRISE_URI } = await import('./doubles/expo-audio');
    new appareil.File(PRISE_URI).delete();
    const lu: string[] = [];
    // PIN EVOLVED (REDESIGN-R4 R41): the take's principal is now « Garder cette présentation » — the same publish, pending first, live only on the service's url.
    await screen.press('Garder cette présentation');
    for (let i = 0; i < 3; i++) await screen.settle();
    lu.push(...screen.texts());
    expect(fils.calls.some((c) => c.path === '/rendu-cache/prise-rendu.m4a'), 'the phone is reading her take').toBe(true);
    await act(async () => { lacherLecture(); await Promise.resolve(); });
    for (let i = 0; i < 6; i++) await screen.settle();
    lu.push(...screen.texts());
    // Nothing left the phone, and no word said it was leaving.
    expect(fils.calls.filter((c) => c.path === '/media/upload')).toEqual([]);
    expect(lu.filter((t) => t.includes(EN_COURS)), JSON.stringify(lu.filter((t) => t.includes('ote')))).toEqual([]);
    // Q3: told it was not sent, and the way out is there.
    expect(screen.shows(ECHEC)).toBe(true);
    expect(screen.canPress('Garder cette présentation'), 'she can send it again').toBe(true);
    // Q4: her take back on the phone, her own tap sends it — and THEN the words say it is on its way.
    appareil.poserFichier(PRISE_URI, 'prise-rendu — aucun octet audio');
    await screen.press('Garder cette présentation');
    for (let i = 0; i < 6; i++) await screen.settle();
    expect(fils.calls.filter((c) => c.path === '/media/upload').length).toBe(1);
    expect(screen.shows(EN_LIGNE)).toBe(true);
    screen.unmount();
  });
});
