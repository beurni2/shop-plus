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
    await screen.press('Ma Vitrine');
    await screen.press('Note vocale');
    await screen.press('Enregistrer une note');
    await screen.press('Arrêter');
    const lu: string[] = [];
    await screen.press('Publier');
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
    expect(screen.canPress('Publier'), 'she can send it again').toBe(true);
    expect(lu.filter((t) => PROMESSES.some((p) => t.includes(p)))).toEqual([]);
    // Q4: with the network back, her own tap sends it and it is online.
    reseau = true;
    await screen.press('Publier');
    for (let i = 0; i < 6; i++) await screen.settle();
    expect(fils.calls.filter((c) => c.path === '/media/upload').length).toBe(2);
    expect(screen.shows(EN_LIGNE)).toBe(true);
    screen.unmount();
  });
});
