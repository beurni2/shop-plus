import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { pagesDuWorker, ventes } from './ventes-du-worker';

/**
 * ═══ RENDU-RÉEL — REDESIGN-R4 phase 3b, part 3: going online, changes that
 * wait, and a shop that is offline ═══
 *
 * The real App, mounted; only `fetch` is faked, to the storefront Worker's
 * own answers: create `POST /storefronts` 200 `{status:'created', storefront}`
 * (storefront-do.ts: the entry's decision, 422 `{status:'refused', reason}`
 * for a refused name); publish `POST /storefronts/{id}/publish` 200
 * `{status:'changed', storefront}` (`decideToggle`); `/identity` 200 · a
 * thrown TypeError when there is no network; `/reseller/ventes` from the
 * certified stand-in. The walk asks the fake service's LEDGER (`m.sf`) and
 * the wire's calls for every outcome.
 *
 *   R37 the review before her first publish: four parts in order, no address
 *       before the service gives one, a blank name rests the primary, ONE
 *       create + ONE publish, « Envoi en cours… », online only on the yes,
 *       a refusal or no network said on the page;
 *   R38 a change waiting on the phone, then what her clients see — only
 *       while her shop is online;
 *   R39 her shop offline: the card, ONE publish to put it back, her sales.
 *
 * The walk claims nothing about appearance.
 */

const SF_ID = 'sf-0258';
// The service's slug, NOT the one her phone would derive from the name
// (`deriveShortCode` gives BOUTIQUETEST-…): the hub may only show this one.
const SLUG = 'boutique-0001';
const NOM = 'Boutique test';

const offres: Route = (path) =>
  path === '/supply-projections' ? { status: 200, json: { offers: [], diagnostic: { status: 'ok', refusals: [] } } } : null;

type Sf = Record<string, unknown> & { discoverable: boolean; name: string; zone: string; tagline: string; updatedAt: string };
const boutique = (over: Partial<Sf> = {}): Sf => ({
  id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: false, curatedItems: [], name: NOM, zone: 'Ouagadougou', category: 'mode',
  createdAt: '2026-12-14T08:00:00.000Z', updatedAt: '2026-12-14T08:00:00.000Z', tagline: 'Ancienne phrase', bio: '',
  cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  ...over,
});

type Reponse = 'oui' | 'tenue' | 'reseau' | { refus: number; corps: Record<string, unknown> };

/**
 * Her shop on the fake service. `creation` answers the create, `publication`
 * the publish; a held answer waits for `relacher()`. `m.sf` is what the
 * service stores (null = no shop).
 */
function monde(opts: { existe: boolean; enLigne?: boolean; creation?: Reponse; publication?: Reponse; identite?: 'oui' | 'reseau' | 'refus' | 'tenue'; relectureApres?: 'echec' }) {
  const m: { sf: Sf | null; relacher?: () => void; lectureCoupee?: boolean } = { sf: opts.existe ? boutique({ discoverable: opts.enLigne === true }) : null };
  let n = 0;
  const horloge = () => `2026-12-14T09:00:${String(10 + (n += 1))}.000Z`;
  const repondre = (r: Reponse, oui: () => { status: number; json: Record<string, unknown> }) => {
    if (r === 'reseau') throw new TypeError('Network request failed');
    if (typeof r === 'object') return { status: r.refus, json: r.corps };
    if (r === 'tenue') return new Promise<{ status: number; json: Record<string, unknown> }>((resolve) => { m.relacher = () => resolve(oui()); });
    return oui();
  };
  const routes: Route[] = [
    offres,
    pagesDuWorker(ventes(2)),
    (path, body) => {
      if (path !== '/storefronts') return null;
      if (body === null) return { status: 200, json: (m.sf === null ? [] : [{ id: SF_ID, slug: m.sf['slug'], name: m.sf.name, discoverable: m.sf.discoverable }]) as never };
      return repondre(opts.creation ?? 'oui', () => {
        m.sf = boutique({ name: String(body['name']), zone: String(body['zone']), tagline: '', updatedAt: horloge() });
        return { status: 200, json: { status: 'created', storefront: m.sf } };
      });
    },
    (path) => {
      if (path !== `/storefronts/${SF_ID}/publish`) return null;
      return repondre(opts.publication ?? 'oui', () => {
        m.sf = { ...m.sf!, discoverable: true, updatedAt: horloge() };
        return { status: 200, json: { status: 'changed', storefront: m.sf } };
      });
    },
    (path, body) => {
      if (path !== `/storefronts/${SF_ID}/identity`) return null;
      if (opts.identite === 'reseau') throw new TypeError('Network request failed');
      // storefront-core's refusal of a palette outside the canon set
      if (opts.identite === 'refus') return { status: 422, json: { status: 'refused', reason: 'unknown_theme' } };
      const garder = () => {
        m.sf = { ...m.sf!, ...((body?.['patch'] ?? {}) as Partial<Sf>), updatedAt: horloge() };
        if (opts.relectureApres === 'echec') m.lectureCoupee = true;
        return { status: 200, json: { status: 'saved' } as Record<string, unknown> };
      };
      if (opts.identite === 'tenue') return new Promise((resolve) => { m.relacher = () => resolve(garder()); }) as never;
      return garder();
    },
    (path) => (path === `/storefronts/${SF_ID}` ? (m.sf === null ? { status: 404, json: { error: 'not_found' } } : m.lectureCoupee === true ? { status: 503, json: { error: 'unavailable' } } : { status: 200, json: m.sf as never }) : null),
  ];
  return { m, routes };
}

type Ecran = Awaited<ReturnType<typeof mountApp>>;

async function laisser(screen: Ecran, n = 8): Promise<void> {
  for (let i = 0; i < n; i += 1) await screen.settle();
}

async function surPersonnaliser(routes: Route[]) {
  const w = wire(routes);
  const screen = await mountApp();
  await screen.press('Ma Vitrine');
  await laisser(screen);
  await screen.press('Personnaliser ma boutique');
  await laisser(screen);
  return { w, screen };
}

/** She names her shop the way a first run does: Identité, then her draft. */
async function nommer(screen: Ecran): Promise<void> {
  await screen.press('Identité');
  await screen.type(NOM, 'NOM DE LA BOUTIQUE');
  await screen.type('Ouagadougou', 'QUARTIER');
  await screen.press('Enregistrer l’identité');
  await laisser(screen);
}

/** The K screen's own back: the last « Retour » drawn (the App chip is first). */
const retourK = (screen: Ecran) => {
  const n = screen.tree.root.findAll((x) => x.props?.['accessibilityLabel'] === 'Retour' && typeof x.props['onPress'] === 'function').length;
  return screen.press('Retour', n - 1);
};

const creations = (w: { calls: { path: string; method: string }[] }) => w.calls.filter((c) => c.path === '/storefronts' && c.method === 'POST');
const publications = (w: { calls: { path: string; method: string }[] }) => w.calls.filter((c) => c.path === `/storefronts/${SF_ID}/publish`);
const identites = (w: { calls: { path: string; method: string; body?: unknown }[] }) => w.calls.filter((c) => c.path === `/storefronts/${SF_ID}/identity`);
const surLeHub = (screen: Ecran) => screen.shows('Photos de couverture et profil');
const surLaPage = (screen: Ecran) => screen.shows('Lien de boutique');

/** The words drawn inside the nearest container of `texte` that also holds `jusqua`. */
type Noeud = { parent: Noeud | null; props: Record<string, unknown>; findAllByType: (t: never) => { props: Record<string, unknown> }[]; findAll: (p: (n: { props: Record<string, unknown> }) => boolean) => unknown[] };
const texteDe = (x: { props: Record<string, unknown> }) => {
  const c = x.props['children'];
  return Array.isArray(c) ? c.join('') : String(c ?? '');
};
function bloc(screen: Ecran, texte: string, jusqua: string): Noeud {
  const trouve = screen.tree.root.findAllByType('Text' as never).find((x) => texteDe(x) === texte) as unknown as Noeud | undefined;
  if (trouve === undefined) throw new Error(`« ${texte} » is not on screen: ${JSON.stringify(screen.texts())}`);
  let n: Noeud | null = trouve;
  while (n !== null && !n.findAllByType('Text' as never).some((x) => texteDe(x) === jusqua)) n = n.parent;
  if (n === null) throw new Error(`no container holds « ${texte} » and « ${jusqua} »`);
  return n;
}
const textesDe = (n: Noeud) => n.findAllByType('Text' as never).map(texteDe).filter((x) => x !== '');

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

/* ------------------------------------------------------------------ R37 -- */

describe('R37 — « Mettre ma boutique en ligne » opens a review before anything is sent', () => {
  it('the four parts in order; no address before the service gives one; products said truthfully; « Continuer à modifier » sends nothing', async () => {
    const { m, routes } = monde({ existe: false });
    const { w, screen } = await surPersonnaliser(routes);
    await nommer(screen);
    await screen.press('Mettre ma boutique en ligne');
    await laisser(screen);
    expect(creations(w), 'the hub’s button only opens the page').toHaveLength(0);
    const lu = screen.texts();
    const ordre = ['Identité', 'Aperçu', 'Produits disponibles', 'Lien de boutique', 'Publier ma boutique'].map((x) => lu.indexOf(x));
    expect(ordre.every((i) => i >= 0), `on screen: ${JSON.stringify(lu)}`).toBe(true);
    expect([...ordre].sort((a, b) => a - b), 'the pack’s order, the primary last').toEqual(ordre);
    // her identity as it stands, and the same summary card as the hub
    expect(lu.indexOf(NOM)).toBeGreaterThan(lu.indexOf('Identité'));
    expect(lu.indexOf('Ouagadougou')).toBeLessThan(lu.indexOf('Aperçu'));
    expect(lu.lastIndexOf(NOM), 'the summary card draws her name').toBeGreaterThan(lu.indexOf('Aperçu'));
    expect(lu).toContain('Vous ajouterez vos produits une fois votre boutique en ligne.');
    expect(lu).toContain('Votre lien vous sera donné une fois votre boutique en ligne.');
    for (const adresse of ['/v/', SLUG, 'boutiquetest']) {
      expect(lu.join(' | ').toLowerCase(), `no address before the service gives one (« ${adresse} »)`).not.toContain(adresse);
    }
    expect(screen.canPress('Publier ma boutique')).toBe(true);

    await screen.press('Continuer à modifier');
    await laisser(screen);
    expect(surLeHub(screen), 'back on the hub').toBe(true);
    expect(w.calls.filter((c) => c.method === 'POST' && c.path.startsWith('/storefronts')), 'nothing was sent').toHaveLength(0);
    expect(m.sf, 'no shop on the service').toBeNull();
    // the page's own back sends nothing either
    await screen.press('Mettre ma boutique en ligne');
    await retourK(screen);
    await laisser(screen);
    expect(surLeHub(screen)).toBe(true);
    expect(creations(w)).toHaveLength(0);
    screen.unmount();
  });

  it('a blank name or quartier rests « Publier ma boutique » and says so; « Compléter mon identité » reaches the identity screen and comes back', async () => {
    const { routes } = monde({ existe: false });
    const { w, screen } = await surPersonnaliser(routes);
    await screen.press('Mettre ma boutique en ligne');
    await laisser(screen);
    expect(screen.texts().filter((x) => x === 'À compléter'), 'name and quartier both missing').toHaveLength(2);
    expect(screen.shows('Pour publier, votre boutique a besoin d’un nom et d’un quartier.')).toBe(true);
    expect(screen.canPress('Publier ma boutique'), 'the primary rests').toBe(false);

    await screen.press('Compléter mon identité');
    await laisser(screen);
    expect(screen.shows('Votre identité'), 'the identity screen').toBe(true);
    await screen.type(NOM, 'NOM DE LA BOUTIQUE');
    await screen.type('Ouagadougou', 'QUARTIER');
    await screen.press('Enregistrer l’identité');
    await laisser(screen);
    expect(surLaPage(screen), 'back on the review').toBe(true);
    expect(screen.shows('À compléter')).toBe(false);
    expect(screen.canPress('Publier ma boutique'), 'complete: the primary is pressable').toBe(true);
    expect(creations(w), 'nothing sent').toHaveLength(0);
    screen.unmount();
  });

  it('ONE create and ONE publish; « Envoi en cours… » and nothing leaves while out; online only on the service’s yes; back on the hub with the service’s slug', async () => {
    const { m, routes } = monde({ existe: false, creation: 'tenue' });
    const { w, screen } = await surPersonnaliser(routes);
    await nommer(screen);
    await screen.press('Mettre ma boutique en ligne');
    await laisser(screen);
    await screen.press('Publier ma boutique');
    await laisser(screen, 2);

    expect(creations(w), 'the create went out once').toHaveLength(1);
    // the App's toast says « Envoi en cours… » too: the PRIMARY itself must say it, and rest
    const primaire = screen.tree.root.findAll((x) => typeof x.props?.['onPress'] === 'function' && x.findAllByType('Text' as never).some((t) => texteDe(t) === 'Envoi en cours…'));
    expect(primaire.length, 'the primary says « Envoi en cours… »').toBeGreaterThan(0);
    expect(screen.canPress('Publier ma boutique')).toBe(false);
    expect(screen.canPress('Envoi en cours…'), 'the primary rests while out').toBe(false);
    expect(screen.canPress('Continuer à modifier'), '« Continuer à modifier » does nothing while out').toBe(false);
    // a second tap racing the first (before the button rests) is not sent
    (primaire[0]!.props['onPress'] as () => void)();
    await retourK(screen).catch(() => undefined);
    await laisser(screen, 2);
    expect(surLaPage(screen), 'the page’s back does nothing while out').toBe(true);
    expect(creations(w), 'still one create').toHaveLength(1);
    expect(screen.shows('En ligne'), 'nothing says online before the service').toBe(false);

    m.relacher?.();
    await laisser(screen, 14);
    expect(creations(w)).toHaveLength(1);
    expect(publications(w), 'ONE publish, after the create').toHaveLength(1);
    expect(m.sf?.discoverable, 'the service holds her shop online').toBe(true);
    expect(surLeHub(screen), 'she is back on the hub').toBe(true);
    expect(screen.texts()).toContain('En ligne');
    expect(screen.canPress('Voir ma boutique en ligne')).toBe(true);
    const lu = screen.texts().join(' | ');
    expect(lu, 'the slug the service returned').toContain(`/v/${SLUG}`);
    expect(lu.toLowerCase(), 'never one computed on the phone').not.toContain('boutiquetest');
    expect(screen.canPress('Mettre ma boutique en ligne'), 'the first-time action retires').toBe(false);
    expect(identites(w), 'nothing prepared beyond her name and quartier: no second save').toHaveLength(0);
    screen.unmount();
  });

  it('a refused create is said ON the page, in the App’s sentence; her identity stays; no publish; she can send again', async () => {
    const { m, routes } = monde({ existe: false, creation: { refus: 422, corps: { status: 'refused', reason: 'name_carries_contact' } } });
    const { w, screen } = await surPersonnaliser(routes);
    await nommer(screen);
    await screen.press('Mettre ma boutique en ligne');
    await screen.press('Publier ma boutique');
    await laisser(screen, 10);
    const phrase = 'Pas de numéro ni de lien dans le nom. Vos clientes ont déjà votre lien.';
    const lu = screen.texts();
    // the toast says it for a few seconds; the page's own line sits between its last part and the button
    const ici = lu.findIndex((x, i) => x === phrase && i > lu.indexOf('Lien de boutique') && i < lu.indexOf('Publier ma boutique'));
    expect(ici, `the refusal on the page: ${JSON.stringify(lu)}`).toBeGreaterThan(0);
    expect(surLaPage(screen), 'she stays on the page').toBe(true);
    expect(lu, 'her identity is untouched').toContain(NOM);
    expect(publications(w), 'a refused create is never followed by a publish').toHaveLength(0);
    expect(m.sf).toBeNull();
    expect(screen.canPress('Publier ma boutique'), 'she can send again').toBe(true);
    screen.unmount();
  });

  it('no network: said on the page, nothing created, the button pressable again', async () => {
    const { m, routes } = monde({ existe: false, creation: 'reseau' });
    const { w, screen } = await surPersonnaliser(routes);
    await nommer(screen);
    await screen.press('Mettre ma boutique en ligne');
    await screen.press('Publier ma boutique');
    await laisser(screen, 10);
    const phrase = 'L’envoi n’a pas marché. Réessayez dans un moment.';
    const lu = screen.texts();
    const ici = lu.findIndex((x, i) => x === phrase && i > lu.indexOf('Lien de boutique') && i < lu.indexOf('Publier ma boutique'));
    expect(ici, `the failure on the page: ${JSON.stringify(lu)}`).toBeGreaterThan(0);
    expect(creations(w)).toHaveLength(1);
    expect(publications(w)).toHaveLength(0);
    expect(m.sf).toBeNull();
    expect(screen.canPress('Publier ma boutique')).toBe(true);
    expect(screen.canPress('Continuer à modifier')).toBe(true);
    screen.unmount();
  });
});

/* ------------------------------------------------------------------ R38 -- */

describe('R37 — what she prepared before her shop existed goes online with it (review: the screens promised it)', () => {
  /** Her draft before the first publish: phrase, presentation, colours and header. */
  async function preparer(screen: Ecran): Promise<void> {
    await screen.press('Identité');
    await screen.type(NOM, 'NOM DE LA BOUTIQUE');
    await screen.type('Ouagadougou', 'QUARTIER');
    await screen.type('Bazin du marché', 'PHRASE D’ACCUEIL');
    await screen.type('Je vends depuis dix ans.', 'PRÉSENTATION');
    await screen.press('Enregistrer l’identité');
    await laisser(screen);
    await screen.press('Apparence');
    await laisser(screen, 2);
    await screen.press('Changer les couleurs');
    await screen.press('Dan Fani');
    await screen.press('Appliquer cette palette');
    await laisser(screen, 2);
    await screen.press('Royale');
    await screen.press('Appliquer ce modèle');
    await laisser(screen, 2);
    expect(screen.shows('Votre modèle : Royale'), 'the header is her draft too').toBe(true);
    await retourK(screen);
    await laisser(screen);
  }

  it('ONE create, ONE publish, then ONE save of the rest of her draft; the service holds all of it; « En ligne » only after', async () => {
    const { m, routes } = monde({ existe: false });
    const { w, screen } = await surPersonnaliser(routes);
    await preparer(screen);
    expect(w.calls.filter((c) => c.method === 'POST' && c.path.startsWith('/storefronts')), 'a draft sends nothing').toHaveLength(0);
    await screen.press('Mettre ma boutique en ligne');
    await laisser(screen);
    expect(screen.texts(), 'the page shows the phrase that will go out').toContain('Bazin du marché');
    await screen.press('Publier ma boutique');
    await laisser(screen, 16);
    expect(creations(w)).toHaveLength(1);
    expect(publications(w)).toHaveLength(1);
    expect(identites(w), 'the rest of her draft, once').toHaveLength(1);
    expect(m.sf, 'the ledger: her whole draft is stored').toMatchObject({
      name: NOM, zone: 'Ouagadougou', tagline: 'Bazin du marché', bio: 'Je vends depuis dix ans.', theme: 'danfani', headerStyle: 'royale', discoverable: true,
    });
    expect(surLeHub(screen)).toBe(true);
    expect(screen.shows(`En ligne : ${SLUG}`), 'said online with the service’s slug').toBe(true);
    // her screen holds what the service holds (the read-back), not a lost draft
    await screen.press('Apparence');
    await laisser(screen, 2);
    expect(screen.shows('Votre modèle : Royale')).toBe(true);
    expect(screen.shows('Vos couleurs : Dan Fani')).toBe(true);
    screen.unmount();
  });

  it('while the rest of her draft is being saved, the page holds her: her phrase stays, nothing says online, nothing else can be sent (review MAJOR)', async () => {
    const { m, routes } = monde({ existe: false, identite: 'tenue' });
    const { w, screen } = await surPersonnaliser(routes);
    await preparer(screen);
    await screen.press('Mettre ma boutique en ligne');
    await laisser(screen);
    await screen.press('Publier ma boutique');
    await laisser(screen, 12);
    expect(publications(w), 'her shop is published').toHaveLength(1);
    expect(identites(w), 'the draft save is out').toHaveLength(1);
    expect(surLaPage(screen), 'she is still on the page').toBe(true);
    expect(screen.texts(), 'her phrase is still shown, never the bare shop').toContain('Bazin du marché');
    expect(screen.canPress('Envoi en cours…'), 'nothing can be pressed while it is out').toBe(false);
    expect(screen.canPress('Continuer à modifier')).toBe(false);
    expect(screen.shows(`En ligne : ${SLUG}`), 'not said online before the draft is answered').toBe(false);
    m.relacher?.();
    await laisser(screen, 14);
    expect(surLeHub(screen)).toBe(true);
    expect(m.sf).toMatchObject({ tagline: 'Bazin du marché', theme: 'danfani', headerStyle: 'royale', discoverable: true });
    expect(screen.shows(`En ligne : ${SLUG}`)).toBe(true);
    expect(identites(w), 'one draft save').toHaveLength(1);
    screen.unmount();
  });

  it('the draft is saved but its read-back is lost: her screens keep what she prepared, never the bare shop (review MAJOR)', async () => {
    const { m, routes } = monde({ existe: false, relectureApres: 'echec' });
    const { screen } = await surPersonnaliser(routes);
    await preparer(screen);
    await screen.press('Mettre ma boutique en ligne');
    await laisser(screen);
    await screen.press('Publier ma boutique');
    await laisser(screen, 16);
    expect(m.sf).toMatchObject({ tagline: 'Bazin du marché', theme: 'danfani', headerStyle: 'royale', discoverable: true });
    expect(surLeHub(screen)).toBe(true);
    await screen.press('Identité');
    await laisser(screen, 2);
    expect(screen.tree.root.findAll((x) => x.props?.['value'] === 'Bazin du marché').length, 'her phrase is in its field').toBeGreaterThan(0);
    screen.unmount();
  });

  it('no network for the rest of her draft: her shop is online, the draft is KEPT on the phone and shown waiting, never said saved (review MINOR, Law 7)', async () => {
    const { m, routes } = monde({ existe: false, identite: 'reseau' });
    const { w, screen } = await surPersonnaliser(routes);
    await preparer(screen);
    await screen.press('Mettre ma boutique en ligne');
    await laisser(screen);
    await screen.press('Publier ma boutique');
    await laisser(screen, 16);
    expect(identites(w)).toHaveLength(1);
    expect(m.sf?.discoverable, 'her shop is online').toBe(true);
    expect(m.sf?.tagline, 'the phrase has not reached the service').toBe('');
    expect(surLeHub(screen)).toBe(true);
    expect(
      screen.shows(`En ligne : ${SLUG}. Les réglages préparés avant sont gardés sur votre téléphone. Ils partiront tout seuls dès que ça passe.`),
      `on screen: ${JSON.stringify(screen.texts().slice(-6))}`,
    ).toBe(true);
    expect(screen.texts().includes(`En ligne : ${SLUG}`), 'never the plain success sentence').toBe(false);
    expect(screen.shows('Vos modifications sont en attente'), 'the hub says they wait').toBe(true);
    expect(screen.texts().filter((x) => x === 'En attente d’envoi').length, 'their rows wait').toBeGreaterThan(0);
    screen.unmount();
  });

  it('the service refuses the rest of her draft: her shop is online and she is told what did not pass — never a plain « En ligne »', async () => {
    const { m, routes } = monde({ existe: false, identite: 'refus' });
    const { w, screen } = await surPersonnaliser(routes);
    await preparer(screen);
    await screen.press('Mettre ma boutique en ligne');
    await laisser(screen);
    await screen.press('Publier ma boutique');
    await laisser(screen, 16);
    expect(identites(w)).toHaveLength(1);
    expect(m.sf?.discoverable, 'her shop is online').toBe(true);
    expect(m.sf?.tagline, 'the phrase was not stored').toBe('');
    expect(surLeHub(screen), 'she is on the hub of a shop that is online').toBe(true);
    expect(
      screen.shows(`En ligne : ${SLUG}. Les réglages préparés avant ne sont pas passés : refaites-les dans Personnaliser.`),
      `on screen: ${JSON.stringify(screen.texts().slice(-6))}`,
    ).toBe(true);
    expect(screen.texts().includes(`En ligne : ${SLUG}`), 'never the plain success sentence').toBe(false);
    screen.unmount();
  });
});

describe('R38 — a change waiting on the phone, then what her clients see', () => {
  async function changementGarde(enLigne: boolean) {
    const { m, routes } = monde({ existe: true, enLigne, identite: 'reseau' });
    const { screen } = await surPersonnaliser(routes);
    await screen.press('Identité');
    await screen.type('Phrase hors réseau', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer l’identité');
    await laisser(screen, 12);
    expect(surLeHub(screen), 'the kept change returns her to the hub').toBe(true);
    expect(m.sf?.tagline, 'nothing reached the service').toBe('Ancienne phrase');
    return screen;
  }

  it('online: « Vos modifications sont en attente » first, then « Dernière version en ligne »; « Voir ma boutique en ligne » stays the way to check; no send button', async () => {
    const screen = await changementGarde(true);
    const note = textesDe(bloc(screen, 'Vos modifications sont en attente', 'Dernière version en ligne'));
    expect(note).toEqual([
      'Vos modifications sont en attente',
      '1 envoi attend sur votre téléphone. Il repartira tout seul dès que ça passe.',
      'Dernière version en ligne',
      'Vos clientes voient votre boutique telle qu’elle était avant ces modifications.',
    ]);
    expect(bloc(screen, 'Vos modifications sont en attente', 'Dernière version en ligne').findAll((x) => typeof x.props['onPress'] === 'function'), 'no send or retry button: kept changes leave by themselves').toHaveLength(0);
    expect(screen.canPress('Voir ma boutique en ligne')).toBe(true);
    screen.unmount();
  });

  it('offline: the waiting fact alone — nothing about clients seeing her shop', async () => {
    const screen = await changementGarde(false);
    expect(screen.shows('Vos modifications sont en attente')).toBe(true);
    expect(screen.shows('1 envoi attend sur votre téléphone.')).toBe(true);
    expect(screen.shows('Dernière version en ligne')).toBe(false);
    expect(screen.shows('Vos clientes voient votre boutique')).toBe(false);
    screen.unmount();
  });

  it('CONTROL — nothing waits: no note', async () => {
    const { routes } = monde({ existe: true, enLigne: true });
    const { screen } = await surPersonnaliser(routes);
    expect(screen.shows('Vos modifications sont en attente')).toBe(false);
    expect(screen.shows('Dernière version en ligne')).toBe(false);
    screen.unmount();
  });
});

/* ------------------------------------------------------------------ R39 -- */

describe('R39 — « Votre boutique est hors ligne »', () => {
  it('the card above the rows, in order, naming no one; « Remettre » rests while out, ONE publish, and the card leaves only on the service’s yes', async () => {
    const { m, routes } = monde({ existe: true, enLigne: false, publication: 'tenue' });
    const { w, screen } = await surPersonnaliser(routes);
    const carte = bloc(screen, 'Votre boutique est hors ligne', 'Voir mes ventes');
    expect(textesDe(carte)).toEqual([
      'Votre boutique est hors ligne',
      'Nouvelles ventes indisponibles',
      'Vos clientes voient seulement son nom. Elles ne peuvent rien commander.',
      'Les ventes en cours continuent',
      'Les commandes déjà passées suivent leur route : paiement, livraison par Séra et votre gain.',
      'Remettre ma boutique en ligne',
      'Voir mes ventes',
    ]);
    const lu = screen.texts();
    expect(lu.indexOf('Votre boutique est hors ligne'), 'above the rows').toBeLessThan(lu.indexOf('Identité'));
    // one way back, in the card: the harness refuses an ambiguous label, so this press proves there is one
    await screen.press('Remettre ma boutique en ligne');
    await laisser(screen, 2);
    expect(publications(w)).toHaveLength(1);
    expect(textesDe(bloc(screen, 'Votre boutique est hors ligne', 'Voir mes ventes')), 'the card’s primary says « Envoi en cours… »').toContain('Envoi en cours…');
    expect(screen.canPress('Envoi en cours…'), 'it rests while out').toBe(false);
    expect(screen.shows('Votre boutique est hors ligne'), 'the card stays until the service answers').toBe(true);

    m.relacher?.();
    await laisser(screen, 12);
    expect(publications(w), 'ONE publish').toHaveLength(1);
    expect(m.sf?.discoverable).toBe(true);
    expect(screen.shows('Votre boutique est hors ligne'), 'the card left on the yes').toBe(false);
    expect(screen.texts()).toContain('En ligne');
    expect(screen.canPress('Remettre ma boutique en ligne')).toBe(false);
    screen.unmount();
  });

  it('a refused republish says why on the card; the card stays and she can try again', async () => {
    const { m, routes } = monde({ existe: true, enLigne: false, publication: { refus: 503, corps: { error: 'unavailable' } } });
    const { w, screen } = await surPersonnaliser(routes);
    await screen.press('Remettre ma boutique en ligne');
    await laisser(screen, 10);
    const phrase = 'Ce n’est pas enregistré. Rien n’a changé.';
    expect(textesDe(bloc(screen, 'Votre boutique est hors ligne', 'Voir mes ventes')), 'the sentence is on the card').toContain(phrase);
    expect(publications(w)).toHaveLength(1);
    expect(m.sf?.discoverable).toBe(false);
    expect(screen.shows('Votre boutique est hors ligne')).toBe(true);
    expect(screen.canPress('Remettre ma boutique en ligne'), 'she can try again').toBe(true);
    screen.unmount();
  });

  it('« Voir mes ventes » reaches her sales screen, where her orders are listed', async () => {
    // Her sales are read under her session: an admitted reseller whose account is this shop's (rs-0258 → sf-0258).
    const compte = { accountId: 'rs-0258', name: 'Awa Traoré', state: 'active' } as const;
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    const { expoIdentityStore } = await import('../src/identity/expoStore');
    await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(compte));
    await expoAccessCodeStore().write('SPS-AAAA-BBBB-CCCC-DDDD');
    await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '0258' }));
    const { routes } = monde({ existe: true, enLigne: false });
    const { w, screen } = await surPersonnaliser([
      (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, ...compte } } : null),
      (path) => (path === '/reseller/profile' ? { status: 200, json: { ok: true, ...compte, email: 'awa@example.bf', phone: '70 11 22 33' } } : null),
      ...routes,
    ]);
    expect(screen.shows('Votre boutique est hors ligne'), 'the walk starts from the card').toBe(true);
    await screen.press('Voir mes ventes');
    await laisser(screen, 10);
    expect(screen.shows('Mes ventes'), `on screen: ${JSON.stringify(screen.texts().slice(0, 20))}`).toBe(true);
    expect(surLeHub(screen), 'Personnaliser is left').toBe(false);
    expect(w.calls.some((c) => c.path === '/reseller/ventes'), 'her sales were read').toBe(true);
    expect(screen.tree.root.findAll((x) => x.props?.['keyExtractor'] !== undefined && Array.isArray(x.props?.['data']) && (x.props['data'] as unknown[]).length === 2), 'her two sales listed').not.toHaveLength(0);
    screen.unmount();
  });

  it('CONTROL — an online shop has no card', async () => {
    const { routes } = monde({ existe: true, enLigne: true });
    const { screen } = await surPersonnaliser(routes);
    expect(screen.shows('Votre boutique est hors ligne')).toBe(false);
    expect(screen.canPress('Remettre ma boutique en ligne')).toBe(false);
    screen.unmount();
  });
});
