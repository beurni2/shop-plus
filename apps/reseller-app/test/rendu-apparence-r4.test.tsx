import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — REDESIGN-R4 phase 3b, part 2: her shop's appearance ═══
 *
 * The real App, mounted; only `fetch` is faked, to the storefront Worker's
 * own answers (`/storefronts/{id}/identity`: 200 `{status:'saved'}` · 422
 * `{status:'refused', reason:'unknown_theme'}` — storefront-core's theme
 * refusal · a thrown TypeError when there is no network), and every outcome
 * is asked of the LEDGER (`m.stocke`, what the fake service stored).
 *
 *   R31 « Choisir une apparence »: the header designs before the colours, her
 *       stored header and colours named;
 *   R32 all 29 pickable headers, in the registry's order, each a card that
 *       opens its preview; no retired key offered;
 *   R33 the preview's one primary « Appliquer ce modèle » saves the header
 *       once, alone, and nothing is said applied before the yes;
 *   R34 « Les couleurs de ma boutique »: a tap only chooses, « Annuler » and
 *       Back send nothing, « Appliquer cette palette » sends ONE save carrying
 *       the palette and never the header; a refusal is said on the sheet with
 *       her choice kept; with no network the palette waits on the phone.
 *
 * The walk claims nothing about appearance (no colour, no layout): which
 * palette is current or chosen is asserted by the WORDS she reads.
 */

const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const A = 'pv-bazin';

type Reponse = 'ok' | 'reseau' | 'retenue' | { refus: string };
type Porte = { reponse: Reponse; relacher?: () => void; envois: Record<string, unknown>[] };
type Sf = Record<string, unknown> & { theme: string; headerStyle: string };

function monde(porte: Porte, extra: Record<string, unknown> = {}): { routes: Route[]; stocke: { sf: Sf } } {
  const stocke: { sf: Sf } = {
    sf: {
      id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: true, curatedItems: [A],
      name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
      createdAt: '2026-08-15T08:00:00.000Z', updatedAt: '2026-08-15T08:00:00.000Z',
      tagline: 'Ancienne phrase', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
      sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
      ...extra,
    } as Sf,
  };
  let n = 0;
  const accepter = (patch: Record<string, unknown>) => {
    n += 1;
    stocke.sf = { ...stocke.sf, ...patch, updatedAt: `2026-08-15T08:00:${String(10 + n)}.000Z` } as Sf;
    return { status: 200, json: { status: 'saved' } as never };
  };
  const routes: Route[] = [
    (path) =>
      path === '/supply-projections'
        ? { status: 200, json: { offers: [{ productVersionId: A, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000, available: 5, productName: 'Bazin riche', assetRefs: [], category: 'mode' }], diagnostic: { status: 'ok', refusals: [] } } }
        : null,
    (path, body) => (path === '/storefronts' && body === null ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: 'Boutique test', discoverable: true }] as never } : null),
    (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: stocke.sf as never } : null),
    (path, body) => {
      if (!/^\/storefronts\/[^/]+\/identity$/.test(path)) return null;
      const patch = (body?.['patch'] ?? {}) as Record<string, unknown>;
      porte.envois.push(patch);
      const r = porte.reponse;
      if (r === 'reseau') throw new TypeError('Network request failed');
      if (typeof r === 'object') return { status: 422, json: { status: 'refused', reason: r.refus } };
      if (r === 'retenue') {
        return new Promise((resolve) => {
          porte.relacher = () => resolve(accepter(patch));
        }) as never;
      }
      return accepter(patch);
    },
  ];
  return { routes, stocke };
}

type Ecran = Awaited<ReturnType<typeof mountApp>>;
type Noeud = {
  type: unknown;
  props: Record<string, unknown>;
  parent: Noeud | null;
  findAll: (p: (n: Noeud) => boolean) => Noeud[];
  findAllByType: (t: never) => Noeud[];
};

async function laisser(screen: Ecran, n = 8): Promise<void> {
  for (let i = 0; i < n; i += 1) await screen.settle();
}

/** Ma Vitrine → « Personnaliser ma boutique » → « Apparence ». */
async function surApparence(porte: Porte, extra: Record<string, unknown> = {}) {
  const m = monde(porte, extra);
  wire(m.routes);
  const screen = await mountApp();
  await screen.press('Ma Vitrine');
  await laisser(screen);
  await screen.press('Personnaliser ma boutique');
  await laisser(screen);
  await screen.press('Apparence');
  await laisser(screen, 2);
  return { m, screen };
}

const textes = (n: Noeud): string[] =>
  n.findAllByType('Text' as never).map((x) => {
    const c = x.props['children'];
    return Array.isArray(c) ? c.join('') : String(c ?? '');
  });

/** The colours' sheet, when it is on screen: the Modal that carries its primary. */
const feuille = (screen: Ecran): Noeud | null =>
  (screen.tree.root as unknown as Noeud).findAll((x) => x.type === 'Modal' && textes(x).some((t) => t === 'Appliquer cette palette' || t === 'Envoi en cours…'))[0] ?? null;

/** The words on one palette card of the sheet. */
const carte = (screen: Ecran, nom: string): string[] => {
  const f = feuille(screen);
  if (f === null) throw new Error('the colours’ sheet is not on screen');
  const c = f.findAll((x) => x.type === 'Pressable' && textes(x).includes(nom))[0];
  if (c === undefined) throw new Error(`no palette card « ${nom} »`);
  return textes(c);
};

/** The header cards of K4: each carries the action « Essayer ce modèle ». */
const cartesModeles = (screen: Ecran): Noeud[] =>
  (screen.tree.root as unknown as Noeud).findAll((x) => x.type === 'Pressable' && x.props['accessibilityHint'] === 'Essayer ce modèle');

/** The phone's Back on the colours' sheet (the Modal's own `onRequestClose`). */
async function retourTelephone(screen: Ecran): Promise<void> {
  const f = feuille(screen);
  if (f === null) throw new Error('the colours’ sheet is not on screen');
  const fermer = f.props['onRequestClose'];
  expect(typeof fermer, 'the sheet answers the phone’s Back').toBe('function');
  await act(async () => {
    (fermer as () => void)();
  });
  await laisser(screen, 2);
}

/** Close the header preview with the phone's Back (its Modal's own `onRequestClose`). */
async function fermerApercu(screen: Ecran): Promise<void> {
  const apercu = (screen.tree.root as unknown as Noeud).findAll((x) => x.type === 'Modal' && textes(x).includes('Appliquer ce modèle'))[0];
  if (apercu === undefined) throw new Error('the header preview is not on screen');
  const fermer = apercu.props['onRequestClose'];
  expect(typeof fermer, 'the preview answers the phone’s Back').toBe('function');
  await act(async () => {
    (fermer as () => void)();
  });
  await laisser(screen, 2);
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

describe('R31 — Choisir une apparence', () => {
  it('the header designs come before the colours; her stored header and colours are named', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen } = await surApparence(porte, { headerStyle: 'bazin', theme: 'lagune' });
    const lu = screen.texts();
    expect(screen.shows('Choisir une apparence'), `on screen: ${JSON.stringify(lu.slice(0, 12))}`).toBe(true);
    const ordre = ['MODÈLES D’EN-TÊTE', 'Votre modèle : Bazin', 'Classique', 'Guirlande', 'VOS COULEURS', 'Vos couleurs : Lagune', 'Changer les couleurs'].map((x) => lu.indexOf(x));
    expect(ordre.every((i) => i >= 0), `on screen: ${JSON.stringify(lu)}`).toBe(true);
    expect([...ordre].sort((x, y) => x - y), 'headers first, then her colours').toEqual(ordre);
    // The stored header is the one card drawn as hers.
    const siens = cartesModeles(screen).filter((c) => (c.props['accessibilityState'] as { selected?: boolean }).selected === true);
    expect(siens.map((c) => textes(c)[0])).toEqual(['Bazin']);
    // The old brand words are gone.
    expect(screen.shows('HABILLAGES'), 'the retired brand caps').toBe(false);
    expect(screen.shows('papier Faso')).toBe(false);
    expect(porte.envois, 'opening the screen sends nothing').toHaveLength(0);
    screen.unmount();
  });

  it('a shop holding a RETIRED header opens fine: it is named by the header her page draws, and no card claims it', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surApparence(porte, { headerStyle: 'masque' });
    expect(screen.shows('Votre modèle : Classique'), `on screen: ${JSON.stringify(screen.texts().slice(0, 8))}`).toBe(true);
    expect(cartesModeles(screen), 'the tree survived and drew the grid').toHaveLength(29);
    expect(cartesModeles(screen).some((c) => (c.props['accessibilityState'] as { selected?: boolean }).selected === true), 'no card is the retired one').toBe(false);
    expect(m.stocke.sf.headerStyle, 'her stored key is never rewritten').toBe('masque');
    expect(porte.envois).toHaveLength(0);
    screen.unmount();
  });

  it('her shop exists but was not read: the screen says her settings have not arrived, names nothing as hers and applies nothing (review MAJOR)', async () => {
    const envois: unknown[] = [];
    wire([
      (path, body) => (path === '/storefronts' && body === null ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: 'Boutique test', discoverable: true }] as never } : null),
      (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 503, json: { error: 'unavailable' } } : null),
      (path, body) => {
        if (!/^\/storefronts\/[^/]+\/identity$/.test(path)) return null;
        envois.push(body);
        return { status: 200, json: { status: 'saved' } as never };
      },
    ]);
    const screen = await mountApp();
    await screen.press('Ma Vitrine');
    await laisser(screen);
    await screen.press('Personnaliser ma boutique');
    await laisser(screen);
    await screen.press('Apparence');
    await laisser(screen, 2);
    expect(screen.shows('Choisir une apparence')).toBe(true);
    expect(screen.shows('Vos réglages ne sont pas encore arrivés. Revenez dans un moment.')).toBe(true);
    // The app's defaults are on this screen, not hers: nothing is named hers.
    expect(screen.shows('Votre modèle :'), 'no header named hers').toBe(false);
    expect(screen.shows('Vos couleurs :'), 'no colours named hers').toBe(false);
    expect(cartesModeles(screen), 'the grid is drawn').toHaveLength(29);
    expect(cartesModeles(screen).some((c) => (c.props['accessibilityState'] as { selected?: boolean }).selected === true), 'no card drawn as hers').toBe(false);
    // And nothing can be applied: no header opens its « Appliquer », no palette sheet opens.
    expect(cartesModeles(screen).every((c) => c.props['disabled'] === true), 'every header card rests').toBe(true);
    expect(screen.canPress('Royale'), 'a header card').toBe(false);
    expect(screen.shows('Changer les couleurs'), 'the colours button is drawn').toBe(true);
    expect(screen.canPress('Changer les couleurs'), 'it does not open the sheet').toBe(false);
    expect(feuille(screen)).toBeNull();
    expect(screen.shows('appliquées'), 'nothing said applied').toBe(false);
    expect(envois, 'nothing was sent').toHaveLength(0);
    screen.unmount();
  });
});

describe('R32/R33 — the header designs and their preview', () => {
  it('all 29 pickable headers, in the registry’s order; each card opens its preview, which closes sending nothing', async () => {
    const { PICKABLE_HEADER_STYLES } = await import('../src/vitrine/customize/storefront');
    const { t } = await import('../src/i18n');
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen } = await surApparence(porte);
    const cartes = cartesModeles(screen);
    const attendus = PICKABLE_HEADER_STYLES.map((k) => t(`k.entete.nom_${k}`));
    expect(cartes.map((c) => textes(c)[0]), 'every pickable header, in order').toEqual(attendus);
    expect(attendus).toHaveLength(29);
    // No retired style is offered, by the name she would read.
    for (const nom of ['Safran', 'Chrome', 'Artisan', 'Fil d’or']) expect(screen.shows(nom), nom).toBe(false);
    // « Tissage » is a display name (cauris), never a key of its own.
    expect(cartes.filter((c) => textes(c)[0] === 'Tissage')).toHaveLength(1);
    // Each card is a live control that reaches the next step: its preview.
    for (const nom of attendus) {
      await screen.press(nom, 0);
      expect(screen.texts().filter((x) => x === nom).length, `« ${nom} »’s preview did not open`).toBe(2);
      expect(screen.canPress('Appliquer ce modèle'), nom).toBe(true);
      await fermerApercu(screen);
      // exact words: the help line above the grid quotes the button's name
      expect(screen.texts().includes('Appliquer ce modèle'), `« ${nom} »’s preview did not close`).toBe(false);
    }
    expect(porte.envois, 'looking at 29 previews sends nothing').toHaveLength(0);
    screen.unmount();
  });

  it('« Appliquer ce modèle » — the one action of the preview — saves the header once, alone, and says it only after the yes', async () => {
    const porte: Porte = { reponse: 'retenue', envois: [] };
    const { screen, m } = await surApparence(porte, { theme: 'foret' });
    await screen.press('Royale');
    // The founder's rulings on this sheet hold: one primary, no « Annuler »
    // beside it, no photos toggle.
    expect(screen.canPress('Appliquer ce modèle')).toBe(true);
    expect(screen.shows('Annuler'), 'no « Annuler » beside « Appliquer »').toBe(false);
    expect(screen.shows('Avec photos'), 'no photos toggle').toBe(false);
    await screen.press('Appliquer ce modèle');
    expect(porte.envois, 'one save').toHaveLength(1);
    expect(porte.envois[0], 'the header rides alone').toEqual({ headerStyle: 'royale' });
    expect(screen.shows('Enregistrement…'), 'the card says the save is out').toBe(true);
    expect(screen.shows('Modèle Royale appliqué.'), 'said before any answer').toBe(false);
    expect(screen.shows('Votre modèle : Classique'), 'the stored header stays named until the yes').toBe(true);
    // ONE header save at a time (review MINOR): the cards rest while it is out.
    expect(screen.canPress('Bazin'), 'another header cannot be sent meanwhile').toBe(false);
    expect(screen.canPress('Changer les couleurs'), 'nor a palette').toBe(false);
    porte.relacher!();
    await laisser(screen);
    expect(screen.shows('Modèle Royale appliqué.')).toBe(true);
    expect(screen.shows('Votre modèle : Royale')).toBe(true);
    expect(m.stocke.sf.headerStyle).toBe('royale');
    expect(m.stocke.sf.theme, 'her colours were not touched').toBe('foret');
    expect(porte.envois).toHaveLength(1);
    expect(screen.canPress('Bazin'), 'the cards answer again after the yes').toBe(true);
    expect(screen.canPress('Changer les couleurs')).toBe(true);
    screen.unmount();
  });

  it('no network: the App keeps the header on the phone — its card and her hub row say it waits, never applied (review MINOR)', async () => {
    const porte: Porte = { reponse: 'reseau', envois: [] };
    const { screen, m } = await surApparence(porte);
    await screen.press('Royale');
    await screen.press('Appliquer ce modèle');
    await laisser(screen, 12);
    expect(screen.texts().some((x) => x.includes('gardés sur votre téléphone')), `on screen: ${JSON.stringify(screen.texts().slice(-6))}`).toBe(true);
    expect(screen.shows('Modèle Royale appliqué.'), 'never « appliqué » for a kept change').toBe(false);
    expect(screen.shows('Votre modèle : Royale')).toBe(true);
    const royale = cartesModeles(screen).find((c) => textes(c)[0] === 'Royale');
    expect(royale, 'the Royale card').toBeDefined();
    expect(textes(royale!), 'its card says it waits').toContain('En attente d’envoi');
    expect(screen.texts().filter((x) => x === 'En attente d’envoi'), 'the line and the card').toHaveLength(2);
    expect(m.stocke.sf.headerStyle, 'nothing reached the service').toBe('classique');
    expect(porte.envois).toEqual([{ headerStyle: 'royale' }]);
    // Back on the hub, the « Apparence » row waits too.
    const n = screen.tree.root.findAll((x) => x.props?.['accessibilityLabel'] === 'Retour' && typeof x.props['onPress'] === 'function').length;
    await screen.press('Retour', n - 1);
    await laisser(screen);
    const lu = screen.texts();
    expect(lu.filter((x) => x === 'En attente d’envoi'), `rows: ${JSON.stringify(lu)}`).toHaveLength(1);
    expect(lu.indexOf('En attente d’envoi'), 'the waiting chip is the appearance row’s').toBeGreaterThan(lu.indexOf('Apparence'));
    expect(lu.indexOf('En attente d’envoi')).toBeLessThan(lu.indexOf('Produits à la une'));
    screen.unmount();
  });

  it('a refused header is never said chosen: the reason is said, her stored header stays named', async () => {
    const porte: Porte = { reponse: { refus: 'unknown_header_style' }, envois: [] };
    const { screen, m } = await surApparence(porte);
    await screen.press('Royale');
    await screen.press('Appliquer ce modèle');
    await laisser(screen);
    expect(porte.envois).toEqual([{ headerStyle: 'royale' }]);
    expect(screen.shows('Cet en-tête n’est pas encore disponible'), 'the refusal is said').toBe(true);
    expect(screen.shows('Modèle Royale appliqué.'), 'never said chosen on a no').toBe(false);
    expect(screen.shows('Votre modèle : Classique')).toBe(true);
    expect(m.stocke.sf.headerStyle ?? 'classique').toBe('classique');
    screen.unmount();
  });
});

describe('R34 — Les couleurs de ma boutique', () => {
  it('the eight palettes, hers said « Actuelle »; a tap only chooses; « Annuler » and Back send nothing', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surApparence(porte);
    await screen.press('Changer les couleurs');
    expect(feuille(screen), 'the sheet opened').not.toBeNull();
    expect(screen.shows('Les couleurs de ma boutique')).toBe(true);
    const noms = ['Latérite', 'Dan Fani', 'Indigo', 'Forêt', 'Frangipanier', 'Lagune', 'Aubergine', 'Brique'];
    const dansFeuille = textes(feuille(screen)!);
    expect(noms.map((x) => dansFeuille.indexOf(x)).every((i, j, all) => i >= 0 && (j === 0 || i > all[j - 1]!)), `sheet: ${JSON.stringify(dansFeuille)}`).toBe(true);
    // Hers, in words.
    expect(carte(screen, 'Latérite')).toContain('Actuelle');
    expect(carte(screen, 'Dan Fani')).not.toContain('Actuelle');
    // exact words: the sheet's help line quotes the button's name
    expect(screen.texts().includes('Appliquer cette palette'), 'the primary is drawn').toBe(true);
    expect(screen.canPress('Appliquer cette palette'), 'nothing to apply while her own is chosen').toBe(false);

    await screen.press('Dan Fani');
    expect(carte(screen, 'Dan Fani'), 'the chosen one, in words').toContain('Choisie');
    expect(carte(screen, 'Latérite'), 'hers is still hers').toContain('Actuelle');
    expect(screen.shows('Vous avez choisi : Dan Fani')).toBe(true);
    expect(screen.canPress('Appliquer cette palette')).toBe(true);
    expect(porte.envois, 'a tap saves nothing').toHaveLength(0);
    expect(m.stocke.sf.theme).toBe('laterite');

    await screen.press('Annuler');
    expect(feuille(screen), '« Annuler » closed the sheet').toBeNull();
    expect(screen.shows('Vos couleurs : Latérite')).toBe(true);
    expect(porte.envois, '« Annuler » sends nothing').toHaveLength(0);

    // Opened again, it starts on hers — the cancelled choice is gone.
    await screen.press('Changer les couleurs');
    expect(screen.shows('Vous avez choisi')).toBe(false);
    expect(carte(screen, 'Latérite')).toContain('Actuelle');
    await screen.press('Lagune');
    await retourTelephone(screen);
    expect(feuille(screen), 'Back closed the sheet').toBeNull();
    expect(porte.envois, 'Back sends nothing').toHaveLength(0);
    expect(m.stocke.sf.theme).toBe('laterite');
    screen.unmount();
  });

  it('« Appliquer cette palette » sends ONE save carrying the palette and never the header; « appliquées » only after the yes', async () => {
    const porte: Porte = { reponse: 'retenue', envois: [] };
    const { screen, m } = await surApparence(porte, { headerStyle: 'bazin' });
    await screen.press('Changer les couleurs');
    await screen.press('Dan Fani');
    await screen.press('Appliquer cette palette');
    expect(porte.envois, 'one save').toHaveLength(1);
    expect(porte.envois[0]!['theme']).toBe('danfani');
    expect('headerStyle' in porte.envois[0]!, 'the header never rides a palette save').toBe(false);
    expect(screen.shows('Couleurs Dan Fani appliquées.'), 'said before any answer').toBe(false);
    expect(screen.shows('Envoi en cours…')).toBe(true);
    expect(screen.shows('Annuler'), 'no way out that would lose the answer').toBe(false);
    // Back while the save is out leaves her on the sheet: the answer comes here.
    await retourTelephone(screen);
    expect(feuille(screen), 'Back does not close a sheet whose save is out').not.toBeNull();
    porte.relacher!();
    await laisser(screen);
    expect(feuille(screen), 'the yes closes the sheet').toBeNull();
    expect(screen.shows('Couleurs Dan Fani appliquées.')).toBe(true);
    expect(screen.shows('Vos couleurs : Dan Fani')).toBe(true);
    expect(screen.shows('Votre modèle : Bazin'), 'her header is unchanged').toBe(true);
    expect(m.stocke.sf.theme).toBe('danfani');
    expect(m.stocke.sf.headerStyle).toBe('bazin');
    expect(porte.envois).toHaveLength(1);
    screen.unmount();
  });

  it('a refusal keeps her choice and says why ON THE SHEET; nothing is stored', async () => {
    const porte: Porte = { reponse: { refus: 'unknown_theme' }, envois: [] };
    const { screen, m } = await surApparence(porte);
    await screen.press('Changer les couleurs');
    await screen.press('Dan Fani');
    await screen.press('Appliquer cette palette');
    await laisser(screen);
    expect(feuille(screen), 'she stays on the sheet').not.toBeNull();
    // The sheet covers the App's toast on a phone: the sentence must be ON it.
    expect(textes(feuille(screen)!), 'the service’s refusal, said on the sheet').toContain('Pas enregistré. Ce changement n’a pas été accepté.');
    expect(screen.shows('Vous avez choisi : Dan Fani'), 'her choice is kept').toBe(true);
    expect(carte(screen, 'Dan Fani')).toContain('Choisie');
    expect(carte(screen, 'Latérite'), 'hers is still hers').toContain('Actuelle');
    expect(screen.canPress('Appliquer cette palette'), 'she can send again').toBe(true);
    expect(screen.shows('Couleurs Dan Fani appliquées.')).toBe(false);
    expect(m.stocke.sf.theme).toBe('laterite');
    expect(porte.envois).toHaveLength(1);
    screen.unmount();
  });

  it('no network: the App keeps the palette on the phone — said as waiting, never as applied', async () => {
    const porte: Porte = { reponse: 'reseau', envois: [] };
    const { screen, m } = await surApparence(porte);
    await screen.press('Changer les couleurs');
    await screen.press('Dan Fani');
    await screen.press('Appliquer cette palette');
    await laisser(screen, 12);
    expect(feuille(screen), 'the kept change closes the sheet').toBeNull();
    expect(screen.texts().some((x) => x.includes('gardés sur votre téléphone')), `on screen: ${JSON.stringify(screen.texts().slice(-6))}`).toBe(true);
    expect(screen.shows('Couleurs Dan Fani appliquées.'), 'never « appliquées » for a kept change').toBe(false);
    expect(screen.shows('Vos couleurs : Dan Fani')).toBe(true);
    expect(screen.shows('En attente d’envoi'), 'K4 says the palette waits').toBe(true);
    expect(m.stocke.sf.theme, 'nothing reached the service').toBe('laterite');
    expect(porte.envois.map((e) => 'headerStyle' in e), 'the header never rode').toEqual([false]);
    // Opened again, the waiting palette is not called « Actuelle ».
    await screen.press('Changer les couleurs');
    expect(carte(screen, 'Dan Fani')).toContain('En attente d’envoi');
    expect(carte(screen, 'Dan Fani')).not.toContain('Actuelle');
    screen.unmount();
  });
});
