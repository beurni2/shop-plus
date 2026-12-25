import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — REDESIGN-R4 phase 3b, part 1: personalising her shop ═══
 *
 * The real App, mounted; only `fetch` is faked, to the storefront Worker's
 * own answers (`/storefronts/{id}/identity`: 200 `{status:'saved'}` · 422
 * `{status:'refused', reason}` · a thrown TypeError when there is no
 * network; `/media/upload`: 201 `{status:'live', url}`), and the walk asks
 * the LEDGER (`m.stocke`, what the fake service stored) for every outcome.
 *
 *   R26 her four rows, in the pack's order, each opening its screen and each
 *       saying its own state (stored · waiting on the phone · not online yet);
 *   R27 « Annuler » leaves the stored values; a refusal is told on the field
 *       it names, and what she typed stays;
 *   R28 each photo has « Choisir une photo » and « Ajuster le cadrage »;
 *   R29/R30 the framing sheet: « Annuler » keeps the saved framing, the move
 *       buttons move it, « Valider » saves the moved one;
 *   R35 two products at most, never a sold-out one, saved once;
 *   R36 « Monter » / « Descendre », the whole order saved once, « Annuler »
 *       saves nothing, and an order with no network says why.
 *
 * The walk claims nothing about appearance.
 */

const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const COVER = 'https://media.example.dev/media/storefronts/sf-0258/cover/c1.jpeg';
const AVATAR = 'https://media.example.dev/media/storefronts/sf-0258/avatar/a1.jpeg';
const A = 'pv-bazin';
const B = 'pv-wax';
const C = 'pv-sac';
const D = 'pv-collier';
const NOMS: Record<string, string> = { [A]: 'Bazin riche', [B]: 'Pagne wax', [C]: 'Sac en cuir', [D]: 'Collier de perles' };

const offer = (pid: string) => ({
  productVersionId: pid, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000,
  // the bag is sold out
  available: pid === C ? 0 : 5, productName: NOMS[pid]!, assetRefs: [] as string[], category: 'mode',
});

type Reponse = 'ok' | 'reseau' | 'retenue' | { refus: string };
type Porte = { reponse: Reponse; relacher?: () => void; envois: Record<string, unknown>[] };
type Sf = Record<string, unknown> & { name: string; tagline: string; curatedItems: string[]; featuredItems: string[]; cover: Record<string, unknown>; avatar: Record<string, unknown> };

function monde(porte: Porte, extra: Record<string, unknown> = {}): { routes: Route[]; stocke: { sf: Sf } } {
  const stocke: { sf: Sf } = {
    sf: {
      id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: true, curatedItems: [A, B, C, D],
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
    const { coverFocus, avatarFocus, ...reste } = patch;
    const sf = { ...stocke.sf, ...reste, updatedAt: `2026-08-15T08:00:${String(10 + n)}.000Z` } as Sf;
    if (coverFocus !== undefined) sf.cover = { ...sf.cover, focus: coverFocus };
    if (avatarFocus !== undefined) sf.avatar = { ...sf.avatar, focus: avatarFocus };
    stocke.sf = sf;
    return { status: 200, json: { status: 'saved' } as never };
  };
  const routes: Route[] = [
    (path) =>
      path === '/supply-projections'
        ? { status: 200, json: { offers: [A, B, C, D].map(offer), diagnostic: { status: 'ok', refusals: [] } } }
        : null,
    (path, body) => (path === '/storefronts' && body === null ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: 'Boutique test', discoverable: true }] as never } : null),
    (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: stocke.sf as never } : null),
    (path, _body, search) => {
      if (path !== '/media/upload') return null;
      const q = new URLSearchParams(search);
      if (q.get('petite') === '1') return { status: 201, json: { kind: q.get('kind'), petite: true } };
      stocke.sf = { ...stocke.sf, cover: { status: 'live', url: COVER }, updatedAt: '2026-08-15T08:00:05.000Z' };
      return { status: 201, json: { service: 'storefront-service', kind: 'cover', status: 'live', url: COVER } };
    },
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

async function laisser(screen: Ecran, n = 8): Promise<void> {
  for (let i = 0; i < n; i += 1) await screen.settle();
}

async function surPersonnaliser(porte: Porte, extra: Record<string, unknown> = {}) {
  const m = monde(porte, extra);
  wire(m.routes);
  const screen = await mountApp();
  await screen.press('Boutique');
  await laisser(screen);
  await screen.press('Personnaliser ma boutique');
  await laisser(screen);
  return { m, screen };
}

/** The K screen's own back: the last « Retour » drawn (the App chip is first). */
// PIN EVOLVED (R4-SUITE): the App's « ← Retour » chip is gone from
// Personnaliser, so the editor's own « Retour » is the one control left.
async function retour(screen: Ecran): Promise<void> {
  await screen.press('Retour');
  await laisser(screen);
}

const champ = (screen: Ecran, label: string) =>
  screen.tree.root.findAllByType('TextInput' as never).find((i) => i.props['accessibilityLabel'] === label)!;

type Noeud = { parent: Noeud | null; findAllByType: (t: never) => { props: Record<string, unknown> }[] };
const textesSous = (n: Noeud): string[] =>
  n.findAllByType('Text' as never).map((x) => {
    const c = x.props['children'];
    return Array.isArray(c) ? c.join('') : String(c ?? '');
  });
/** The words drawn WITH one field: its nearest container that also carries its label. */
const autourDuChamp = (screen: Ecran, label: string): string[] => {
  let n = champ(screen, label) as unknown as Noeud | null;
  while (n !== null && !textesSous(n).includes(label)) n = n.parent;
  if (n === null) throw new Error(`no container carries « ${label} »`);
  return textesSous(n);
};

const identites = (porte: Porte) => porte.envois;

/** The native size measurement answers for this walk (the double's opt-in):
 *  the framing then knows which ways the photo can move in its frame. */
async function photoMesuree(w: number, h: number): Promise<void> {
  ((await import('react-native')) as unknown as { Image: { taille: { w: number; h: number } | null } }).Image.taille = { w, h };
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

describe('R26 — her four rows, in the pack’s order, each with its own state', () => {
  it('Identité → Photos → Apparence → Produits à la une; each opens its screen and comes back; all four say « Enregistré »', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen } = await surPersonnaliser(porte);
    const lu = screen.texts();
    const ordre = ['Identité', 'Photos de couverture et profil', 'Apparence', 'Produits à la une'].map((r) => lu.indexOf(r));
    expect(ordre.every((i) => i >= 0), `rows on screen: ${JSON.stringify(lu)}`).toBe(true);
    expect([...ordre].sort((x, y) => x - y), 'the pack’s order').toEqual(ordre);
    expect(lu.filter((t) => t === 'Enregistré'), 'each row says the service stores it').toHaveLength(4);
    // The retired in-app replica stays retired.
    expect(screen.shows('Voir l’aperçu'), 'no in-app replica door').toBe(false);
    // her shop has an address, so « Voir ma boutique en ligne » opens her page: the legend may say so
    expect(screen.shows('Votre vraie page s’ouvre avec « Voir ma boutique en ligne ».')).toBe(true);

    for (const [row, titre] of [
      ['Identité', 'Votre identité'],
      ['Photos de couverture et profil', 'Vos photos'],
      // PIN EVOLVED (REDESIGN-R4 R31): K4 is « Choisir une apparence »; the old brand caps are retired.
      ['Apparence', 'Choisir une apparence'],
      ['Produits à la une', 'Vos produits à la une'],
    ] as const) {
      await screen.press(row);
      await laisser(screen, 2);
      expect(screen.shows(titre), `« ${row} » opened its screen`).toBe(true);
      await retour(screen);
      expect(screen.shows('Personnaliser'), 'back on the hub').toBe(true);
    }
    expect(identites(porte), 'opening screens sends nothing').toHaveLength(0);
    screen.unmount();
  });

  it('a change kept on the phone is « En attente d’envoi » on ITS row only; the others stay « Enregistré »', async () => {
    const porte: Porte = { reponse: 'reseau', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Identité');
    await screen.type('Phrase hors ligne', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer l’identité');
    await laisser(screen, 12);
    expect(screen.shows('Personnaliser'), 'the kept change returns her to the hub').toBe(true);
    const lu = screen.texts();
    expect(lu.filter((t) => t === 'En attente d’envoi'), `rows: ${JSON.stringify(lu)}`).toHaveLength(1);
    expect(lu.indexOf('En attente d’envoi'), 'the waiting chip is the identity row’s').toBeLessThan(lu.indexOf('Photos de couverture et profil'));
    expect(lu.filter((t) => t === 'Enregistré'), 'the three other parts are as stored').toHaveLength(3);
    expect(m.stocke.sf.tagline, 'nothing reached the service').toBe('Ancienne phrase');
    screen.unmount();
  });
});

describe('R26 — the two states before her shop is read (review MINOR)', () => {
  const offres = (path: string) =>
    path === '/supply-projections' ? { status: 200, json: { offers: [A, B, C, D].map(offer), diagnostic: { status: 'ok', refusals: [] } } } : null;

  async function surLeHub(routes: Route[]): Promise<Ecran> {
    wire(routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen);
    await screen.press('Personnaliser ma boutique');
    await laisser(screen);
    return screen;
  }
  const etats = (screen: Ecran) => screen.texts().filter((x) => ['Enregistré', 'En attente d’envoi', 'Pas encore en ligne', 'Pas encore chargé'].includes(x));

  it('no shop on the service yet: every row says « Pas encore en ligne », none « Enregistré »', async () => {
    const screen = await surLeHub([
      offres,
      (path, body) => (path === '/storefronts' && body === null ? { status: 200, json: [] as never } : null),
      (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 404, json: { error: 'not_found' } } : null),
    ]);
    expect(etats(screen), `on screen: ${JSON.stringify(screen.texts().slice(0, 30))}`).toEqual(['Pas encore en ligne', 'Pas encore en ligne', 'Pas encore en ligne', 'Pas encore en ligne']);
    // before her shop exists, that button lists names: the legend does not send her to it (review MINOR)
    expect(screen.shows('Votre vraie page s’ouvre')).toBe(false);
    expect(screen.shows('Un aperçu simplifié de votre boutique.')).toBe(true);
    screen.unmount();
  });

  it('her shop exists but could not be read: every row says « Pas encore chargé », none « Enregistré »', async () => {
    const screen = await surLeHub([
      offres,
      (path, body) => (path === '/storefronts' && body === null ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: 'Boutique test', discoverable: true }] as never } : null),
      (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 503, json: { error: 'unavailable' } } : null),
    ]);
    expect(etats(screen), `on screen: ${JSON.stringify(screen.texts().slice(0, 30))}`).toEqual(['Pas encore chargé', 'Pas encore chargé', 'Pas encore chargé', 'Pas encore chargé']);
    screen.unmount();
  });
});

describe('R27 — Votre identité', () => {
  it('the fields read in the pack’s order: name, welcome line, presentation, quartier', async () => {
    const { screen } = await surPersonnaliser({ reponse: 'ok', envois: [] });
    await screen.press('Identité');
    const labels = screen.tree.root
      .findAllByType('TextInput' as never)
      .map((i) => String(i.props['accessibilityLabel'] ?? ''))
      .filter((l) => l !== '');
    expect(labels).toEqual(['NOM DE LA BOUTIQUE', 'PHRASE D’ACCUEIL (FACULTATIVE)', 'PRÉSENTATION (FACULTATIVE)', 'QUARTIER']);
    screen.unmount();
  });

  it('« Annuler » leaves without sending: the stored name stays, on the hub and when she comes back', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Identité');
    await screen.type('Chez Awa', 'NOM DE LA BOUTIQUE');
    await screen.press('Annuler');
    await laisser(screen);
    expect(screen.shows('Personnaliser'), 'back on the hub').toBe(true);
    expect(identites(porte), 'nothing was sent').toHaveLength(0);
    expect(m.stocke.sf.name).toBe('Boutique test');
    expect(screen.shows('Chez Awa'), 'the hub shows what is stored, not what she cancelled').toBe(false);
    await screen.press('Identité');
    expect(champ(screen, 'NOM DE LA BOUTIQUE').props['value']).toBe('Boutique test');
    screen.unmount();
  });

  it('a refusal of the NAME is told on the name field, in the service’s sentence, and what she typed stays', async () => {
    const porte: Porte = { reponse: { refus: 'name_impersonates_platform' }, envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Identité');
    await screen.type('Shop+ Officiel', 'NOM DE LA BOUTIQUE');
    await screen.press('Enregistrer l’identité');
    await laisser(screen);
    const phrase = 'Ce nom fait penser à Shop+, Boutik+ ou Séra. Choisissez un nom à vous.';
    const nom = champ(screen, 'NOM DE LA BOUTIQUE');
    expect(nom.props['value'], 'her typed name stays').toBe('Shop+ Officiel');
    expect(autourDuChamp(screen, 'NOM DE LA BOUTIQUE'), 'the sentence sits on the name field').toContain(phrase);
    expect(screen.shows('Votre identité'), 'she stays on the form').toBe(true);
    expect(m.stocke.sf.name, 'the stored name is unchanged').toBe('Boutique test');
    expect(screen.canPress('Enregistrer l’identité'), 'she can send again').toBe(true);
    screen.unmount();
  });

  it('a refusal that names no field is told above the button; every field keeps what she typed', async () => {
    const porte: Porte = { reponse: { refus: 'text_carries_contact' }, envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Identité');
    await screen.type('Appelez le 70 00 00 00', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer l’identité');
    await laisser(screen);
    const phrase = 'Pas de numéro ni de lien dans vos textes. Vos clientes ont déjà votre lien.';
    // the App's toast says it too, for a few seconds: the FORM's own line is the second copy, and it stays (review MAJOR 2)
    expect(screen.texts().filter((t) => t === phrase).length, 'the sentence is on the form, beside the passing toast').toBeGreaterThanOrEqual(2);
    expect(autourDuChamp(screen, 'NOM DE LA BOUTIQUE'), 'not on the name field').not.toContain(phrase);
    expect(champ(screen, 'PHRASE D’ACCUEIL (FACULTATIVE)').props['value']).toBe('Appelez le 70 00 00 00');
    expect(m.stocke.sf.tagline).toBe('Ancienne phrase');
    screen.unmount();
  });

  it('while the service answers, the button says « Envoi en cours… » and cannot be pressed; the yes lands in the ledger', async () => {
    const porte: Porte = { reponse: 'retenue', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Identité');
    await screen.type('Nouvelle phrase', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer l’identité');
    expect(screen.shows('Envoi en cours…')).toBe(true);
    expect(screen.canPress('Envoi en cours…'), 'one send at a time').toBe(false);
    expect(screen.canPress('Annuler'), 'she cannot leave while the service answers (review MINOR)').toBe(false);
    porte.relacher?.();
    await laisser(screen, 12);
    expect(m.stocke.sf.tagline).toBe('Nouvelle phrase');
    expect(screen.shows('Personnaliser'), 'back on the hub').toBe(true);
    screen.unmount();
  });
});

/**
 * QUARTIER-SEUL-1 — a quartier alone is a complete answer: the service writes
 * its city where a buyer reads it (services/storefront-service/test/
 * quartier-seul.e2e.test.ts drives that side). Here, her half: the form shows
 * her what buyers will read, and tells her when she names a place without
 * deliveries. Neither line ever holds her save back.
 */
describe('QUARTIER-SEUL-1 — her quartier and its city', () => {
  const LUE = 'Vos clientes liront : Dassasgo, Ouagadougou';
  const SANS_LIVRAISON =
    'Séra livre seulement à Ouagadougou pour le moment. Si votre boutique est à Ouagadougou, ajoutez « Ouagadougou » à la fin. Sinon, vos clientes ne peuvent pas encore commander.';

  it('« Dassasgo » alone: she reads what her buyers will read, and exactly what she typed is saved', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Identité');
    expect(screen.texts().some((x) => x.startsWith('Vos clientes liront')), 'a complete area needs no line').toBe(false);
    await screen.type('Dassasgo', 'QUARTIER');
    const lu = screen.texts();
    expect(lu.indexOf(LUE), `read right after the quartier: ${JSON.stringify(lu)}`).toBeGreaterThan(lu.indexOf('QUARTIER'));
    expect(lu.indexOf(LUE)).toBeLessThan(lu.findIndex((x) => x.startsWith('Votre lien ')));
    expect(screen.shows(SANS_LIVRAISON)).toBe(false);
    await screen.press('Enregistrer l’identité');
    await laisser(screen);
    expect(identites(porte).map((p) => p['zone'])).toEqual(['Dassasgo']);
    expect(m.stocke.sf['zone']).toBe('Dassasgo');
    expect(screen.shows('Personnaliser'), 'back on the hub').toBe(true);

    // A shop already saved this way says it as soon as she opens the form.
    await screen.press('Identité');
    expect(champ(screen, 'QUARTIER').props['value']).toBe('Dassasgo');
    expect(screen.shows(LUE)).toBe(true);
    // The line is the service's own reading, not her text with a city glued on.
    await screen.type('Dassasgo, Ouaga', 'QUARTIER');
    expect(screen.shows(LUE)).toBe(true);
    screen.unmount();
  });

  it('another town: she reads that nobody can order there yet, writes « Ouagadougou » at the end, and the line goes', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Identité');
    await screen.type('Secteur 22, Bobo-Dioulasso', 'QUARTIER');
    expect(screen.shows(SANS_LIVRAISON)).toBe(true);
    expect(screen.texts().some((x) => x.startsWith('Vos clientes liront')), 'one line at a time').toBe(false);
    expect(screen.canPress('Enregistrer l’identité'), 'the line informs, it never holds her save back').toBe(true);

    // She does what the line says, the way it is typed on a phone.
    await screen.type('Secteur 43, Dassasgo', 'QUARTIER');
    expect(screen.shows(SANS_LIVRAISON)).toBe(true);
    await screen.type('Secteur 43, Dassasgo Ouagadougou', 'QUARTIER');
    expect(screen.shows(SANS_LIVRAISON)).toBe(false);
    expect(screen.shows('Vos clientes liront : Secteur 43, Dassasgo, Ouagadougou')).toBe(true);

    await screen.type('Secteur 22, Ouagadougou', 'QUARTIER');
    expect(screen.shows(SANS_LIVRAISON)).toBe(false);
    expect(screen.texts().some((x) => x.startsWith('Vos clientes liront')), 'nothing left to tell her').toBe(false);
    await screen.press('Enregistrer l’identité');
    await laisser(screen);
    expect(m.stocke.sf['zone']).toBe('Secteur 22, Ouagadougou');
    screen.unmount();
  });

  it('an empty quartier keeps its own sentence, alone', async () => {
    const { screen } = await surPersonnaliser({ reponse: 'ok', envois: [] });
    await screen.press('Identité');
    await screen.type('   ', 'QUARTIER');
    expect(screen.shows('Votre boutique doit garder un quartier.')).toBe(true);
    expect(screen.shows(SANS_LIVRAISON)).toBe(false);
    expect(screen.texts().some((x) => x.startsWith('Vos clientes liront'))).toBe(false);
    expect(screen.canPress('Enregistrer l’identité')).toBe(false);
    screen.unmount();
  });
});

describe('R28–R30 — Vos photos and the framing sheet', () => {
  it('each photo offers « Choisir une photo », and « Ajuster le cadrage » once it is live', async () => {
    const { screen } = await surPersonnaliser({ reponse: 'ok', envois: [] }, {
      cover: { status: 'live', url: COVER },
      avatar: { mode: 'photo', url: AVATAR },
    });
    await screen.press('Photos de couverture et profil');
    await laisser(screen, 2);
    expect(screen.shows('Vos photos')).toBe(true);
    expect(screen.canPress('Choisir une photo de couverture')).toBe(true);
    expect(screen.canPress('Ajuster le cadrage de la couverture')).toBe(true);
    // her portrait is a photo, so its photo segment is already the one shown
    expect(screen.canPress('Choisir une photo de portrait')).toBe(true);
    expect(screen.canPress('Ajuster le cadrage du portrait')).toBe(true);
    await screen.press('Ajuster le cadrage du portrait');
    await laisser(screen, 2);
    expect(screen.shows('Cadrer votre portrait')).toBe(true);
    expect(screen.canPress('Valider le portrait')).toBe(true);
    screen.unmount();
  });

  it('« Choisir une photo » sends the photo, it goes live, and the sheet « Cadrer la couverture » opens', async () => {
    const { screen, m } = await surPersonnaliser({ reponse: 'ok', envois: [] });
    await screen.press('Photos de couverture et profil');
    (await import('./doubles/expo-simple')).prochainePhoto();
    await screen.press('Choisir une photo de couverture');
    await laisser(screen, 10);
    expect(m.stocke.sf.cover, 'the photo is live on her shop').toMatchObject({ status: 'live', url: COVER });
    expect(screen.shows('Cadrer la couverture'), 'the framing sheet opened').toBe(true);
    expect(screen.canPress('Valider le cadrage')).toBe(true);
    screen.unmount();
  });

  it('the move buttons move the framing; « Annuler » keeps the saved one and sends nothing', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surPersonnaliser(porte, { cover: { status: 'live', url: COVER, focus: { x: 50, y: 50 } } });
    await photoMesuree(800, 1600);
    await screen.press('Photos de couverture et profil');
    await screen.press('Ajuster le cadrage de la couverture');
    await laisser(screen, 2);
    await screen.press('Vers le haut');
    await screen.press('Vers le bas');
    await screen.press('Vers le bas');
    await screen.press('Annuler');
    await laisser(screen);
    expect(screen.shows('Cadrer la couverture'), 'the sheet closed').toBe(false);
    expect(identites(porte), 'nothing was sent').toHaveLength(0);
    expect(m.stocke.sf.cover['focus']).toEqual({ x: 50, y: 50 });
    screen.unmount();
  });

  it('« Valider le cadrage » saves the MOVED framing, alone on the wire', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surPersonnaliser(porte, { cover: { status: 'live', url: COVER, focus: { x: 50, y: 50 } } });
    await photoMesuree(800, 1600);
    await screen.press('Photos de couverture et profil');
    await screen.press('Ajuster le cadrage de la couverture');
    await laisser(screen, 2);
    // a tall photo in the wide cover frame can only move up and down
    expect(screen.canPress('Vers la droite'), 'no button for an axis the photo cannot move on').toBe(false);
    expect(screen.canPress('Vers la gauche')).toBe(false);
    await screen.press('Vers le haut');
    await screen.press('Vers le haut');
    await screen.press('Valider le cadrage');
    await laisser(screen);
    expect(identites(porte), 'one save').toHaveLength(1);
    expect(Object.keys(identites(porte)[0]!), 'the framing rides alone').toEqual(['coverFocus']);
    // up shows more of the photo's lower part (y rises) — the drag's own math; x never moved
    expect(m.stocke.sf.cover['focus']).toEqual({ x: 50, y: 60 });
    expect(screen.shows('Cadrer la couverture'), 'the sheet closed on the yes').toBe(false);
    screen.unmount();
  });

  it('a photo that could not be measured offers no move button, and the hint says to drag (review MAJOR 1)', async () => {
    const { screen } = await surPersonnaliser({ reponse: 'ok', envois: [] }, { cover: { status: 'live', url: COVER, focus: { x: 50, y: 50 } } });
    await screen.press('Photos de couverture et profil');
    await screen.press('Ajuster le cadrage de la couverture');
    await laisser(screen, 2);
    expect(screen.shows('Cadrer la couverture')).toBe(true);
    for (const b of ['Vers le haut', 'Vers le bas', 'Vers la gauche', 'Vers la droite']) expect(screen.canPress(b), b).toBe(false);
    expect(screen.shows('Glissez la photo pour bien la placer.')).toBe(true);
    expect(screen.canPress('Valider le cadrage')).toBe(true);
    screen.unmount();
  });
});

describe('R35 — Vos produits à la une', () => {
  it('two at most, never a sold-out one; nothing leaves until « Enregistrer la sélection », then ONE save', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Produits à la une');
    await laisser(screen, 2);
    expect(screen.shows('Produits choisis : 0 sur 2')).toBe(true);
    expect(screen.canPress('Enregistrer la sélection'), 'nothing to save yet').toBe(false);

    await screen.press('Sac en cuir');
    expect(screen.shows('Un article épuisé ne peut pas être à la une'), 'a sold-out pick is refused, with why').toBe(true);
    expect(screen.shows('Produits choisis : 0 sur 2')).toBe(true);

    await screen.press('Bazin riche');
    await screen.press('Pagne wax');
    expect(screen.shows('Produits choisis : 2 sur 2')).toBe(true);
    await screen.press('Collier de perles');
    expect(screen.shows('2 articles à la une maximum — retirez-en un d’abord'), 'a third pick is refused, with why').toBe(true);
    expect(screen.shows('Produits choisis : 2 sur 2')).toBe(true);
    expect(identites(porte), 'choosing sends nothing').toHaveLength(0);

    await screen.press('Enregistrer la sélection');
    await laisser(screen);
    expect(identites(porte), 'saved once').toHaveLength(1);
    expect(identites(porte)[0]!['featuredItems']).toEqual([A, B]);
    expect('curatedItems' in identites(porte)[0]!, 'the order does not ride a selection save').toBe(false);
    expect(m.stocke.sf.featuredItems).toEqual([A, B]);
    expect(screen.shows('Personnaliser'), 'back on the hub').toBe(true);
    screen.unmount();
  });

  it('a chosen product that sold out says both « À la une » and « Épuisé » (review MINOR)', async () => {
    const { screen } = await surPersonnaliser({ reponse: 'ok', envois: [] }, { featuredItems: [C] });
    await screen.press('Produits à la une');
    await laisser(screen, 2);
    // the row: the nearest pressable that carries the product's name
    const nom = screen.tree.root.findAll((x) => x.type === ('Text' as never) && x.props['children'] === 'Sac en cuir');
    let n = nom[nom.length - 1] as unknown as { parent: unknown; props: Record<string, unknown> } | null;
    while (n !== null && typeof n.props['onPress'] !== 'function') n = n.parent as typeof n;
    expect(n, 'the product row').not.toBeNull();
    const dedans = textesSous(n as unknown as Noeud);
    expect(dedans).toContain('À la une');
    expect(dedans).toContain('Épuisé');
    screen.unmount();
  });

  it('« Retour » leaves without saving, and the selection opens again on what is stored', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Produits à la une');
    await screen.press('Bazin riche');
    expect(screen.shows('Produits choisis : 1 sur 2')).toBe(true);
    await retour(screen);
    expect(identites(porte)).toHaveLength(0);
    expect(m.stocke.sf.featuredItems).toEqual([]);
    await screen.press('Produits à la une');
    expect(screen.shows('Produits choisis : 0 sur 2')).toBe(true);
    screen.unmount();
  });

  it('a refused save keeps her on the screen with her choice, and says the service’s sentence', async () => {
    const porte: Porte = { reponse: { refus: 'featured_over_cap' }, envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Produits à la une');
    await screen.press('Bazin riche');
    await screen.press('Pagne wax');
    await screen.press('Enregistrer la sélection');
    await laisser(screen);
    expect(identites(porte)).toHaveLength(1);
    expect(screen.shows('Vos produits à la une'), 'still on the selection').toBe(true);
    expect(screen.shows('Produits choisis : 2 sur 2'), 'her choice is kept').toBe(true);
    // the toast says it for a few seconds; the screen's own line is the second copy (review MAJOR 2)
    expect(screen.texts().filter((t) => t === '2 articles à la une maximum — retirez-en un d’abord').length, 'the sentence is on the screen, beside the passing toast').toBeGreaterThanOrEqual(2);
    expect(m.stocke.sf.featuredItems).toEqual([]);
    expect(screen.canPress('Enregistrer la sélection'), 'she can send again').toBe(true);
    screen.unmount();
  });
});

describe('R36 — Organiser mes produits', () => {
  const ordreLu = (screen: Ecran): string[] =>
    screen.texts().filter((t) => Object.values(NOMS).includes(t));

  it('« Monter » / « Descendre » move on the phone; « Enregistrer l’ordre » sends the WHOLE order once', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Produits à la une');
    await screen.press('Organiser mes produits');
    await laisser(screen, 2);
    expect(ordreLu(screen)).toEqual(['Bazin riche', 'Pagne wax', 'Sac en cuir', 'Collier de perles']);
    expect(screen.canPress('Monter'), 'the first cannot go up').toBe(false);
    expect(screen.canPress('Enregistrer l’ordre'), 'nothing to save yet').toBe(false);

    await screen.press('Descendre', 0);
    await screen.press('Monter', 3);
    expect(ordreLu(screen)).toEqual(['Pagne wax', 'Bazin riche', 'Collier de perles', 'Sac en cuir']);
    expect(identites(porte), 'moving sends nothing').toHaveLength(0);

    await screen.press('Enregistrer l’ordre');
    await laisser(screen);
    expect(identites(porte), 'saved once').toHaveLength(1);
    expect(identites(porte)[0]!['curatedItems']).toEqual([B, A, D, C]);
    expect(m.stocke.sf.curatedItems, 'the same products, in her order').toEqual([B, A, D, C]);
    expect(screen.shows('Vos produits à la une'), 'back on the selection').toBe(true);
    screen.unmount();
  });

  it('« Annuler » saves nothing, and the order opens again as stored', async () => {
    const porte: Porte = { reponse: 'ok', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Produits à la une');
    await screen.press('Organiser mes produits');
    await screen.press('Descendre', 0);
    await screen.press('Annuler');
    await laisser(screen);
    expect(screen.shows('Vos produits à la une'), 'back on the selection').toBe(true);
    expect(identites(porte)).toHaveLength(0);
    expect(m.stocke.sf.curatedItems).toEqual([A, B, C, D]);
    await screen.press('Organiser mes produits');
    expect(ordreLu(screen)).toEqual(['Bazin riche', 'Pagne wax', 'Sac en cuir', 'Collier de perles']);
    screen.unmount();
  });

  it('with no network the order is not kept: she is told why, stays with her order, and nothing waits on the phone', async () => {
    const porte: Porte = { reponse: 'reseau', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    await screen.press('Produits à la une');
    await screen.press('Organiser mes produits');
    await screen.press('Descendre', 0);
    await screen.press('Enregistrer l’ordre');
    await laisser(screen);
    expect(screen.shows('Pas enregistré. Réessayez dans un moment.')).toBe(true);
    expect(screen.shows('Un nouvel ordre n’attend pas sur le téléphone : il faut le renvoyer.'), 'the rule, in plain words').toBe(true);
    expect(screen.shows('Organiser mes produits'), 'still on the order').toBe(true);
    expect(ordreLu(screen), 'her order stays on screen').toEqual(['Pagne wax', 'Bazin riche', 'Sac en cuir', 'Collier de perles']);
    expect(m.stocke.sf.curatedItems).toEqual([A, B, C, D]);
    await retour(screen);
    await retour(screen);
    expect(screen.shows('En attente d’envoi'), 'no row waits: the order was never kept').toBe(false);
    screen.unmount();
  });
});

describe('R4-SUITE — Personnaliser has ONE back, its own, and it waits for a save (Android Back included)', () => {
  it('while the identity save is held, neither the phone’s Back nor a « ← Retour » leaves; after the yes she is on the hub; Back from a page goes to the hub, not out', async () => {
    const porte: Porte = { reponse: 'retenue', envois: [] };
    const { screen, m } = await surPersonnaliser(porte);
    expect(screen.canPress('← Retour'), 'one named back on the editor: its own').toBe(false);
    await screen.press('Identité');
    await screen.type('Nouvelle phrase', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer l’identité');
    expect(screen.shows('Envoi en cours…')).toBe(true);
    const { BackHandler } = await import('./doubles/react-native');
    BackHandler.quitte = false;
    await act(async () => {
      BackHandler.simuler();
    });
    await laisser(screen);
    expect(screen.shows('Envoi en cours…'), 'she stays on her form while it sends').toBe(true);
    porte.relacher?.();
    await laisser(screen, 12);
    expect(m.stocke.sf.tagline).toBe('Nouvelle phrase');
    expect(screen.canPress('Identité'), 'the yes brings her to the editor’s hub').toBe(true);
    await screen.press('Identité');
    await act(async () => {
      BackHandler.simuler();
    });
    await laisser(screen);
    expect(screen.canPress('Enregistrer l’identité'), 'the page closed').toBe(false);
    expect(screen.canPress('Identité'), 'she is on the editor’s hub, not out of it').toBe(true);
    expect(BackHandler.quitte).toBe(false);
    screen.unmount();
  });
});
