import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Wire } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { formatFcfa } from '../src/earnings';

/**
 * ═══ RENDU-RÉEL — HER SHOP, REDESIGN-R4 PHASE 3 (R20 → R25), DRIVEN ═══
 *
 * Ma Vitrine became a list of her products she can filter (R21, R22), each row
 * opening the product's own page (R23); taking a product off asks once (R24);
 * a product she cannot sell today says so and offers what she can still do
 * (R25). Each walk mounts the REAL App and asks the four questions: did the
 * tree survive the tap · is the act present, pressable and wired · does an act
 * that fails leave a way out · can she reach the next step.
 *
 * CONTRACT-CERTIFIED to the real service, as `rendu-vitrine` is:
 * `/supply-projections` answers `{ offers, diagnostic }` (sold-out offers stay
 * in it at `available: 0`; one no longer offered is simply not there), `GET
 * /storefronts` is a bare array, `/storefronts/:id` the canon Storefront, and a
 * removal answers its decision with the shop after it.
 *
 * The amount sheet's refusals (no network, a held send, over the cap) are
 * walked in `rendu-changer-marge`; they are not repeated here.
 */

const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const PV_A = 'pv-bazin';
const PV_B = 'pv-sac';
const PV_C = 'pv-pagne';
const NOMS: Record<string, string> = { [PV_A]: 'Bazin riche', [PV_B]: 'Sac en cuir', [PV_C]: 'Pagne tissé' };

type Monde = {
  offres: Record<string, number>; // pid → available; a pid absent here is no longer offered
  curated: string[];
  enLigne: boolean;
  shop: boolean;
  supply: 'ok' | 'panne' | 'retenue' | 'muet';
  relacherSupply?: () => void;
  lectures: number;
  retraits: string[];
  /** The add's write dies on the wire (the phone has no network for it). */
  publierMort: boolean;
  /** Her signed amount per product; a pid absent here has no listing read back (404). */
  signes: Record<string, number>;
  /** The next N signed-price reads fail (a slow or dead round). */
  prixEnPanne: number;
  /** The removal's write dies on the wire. */
  retraitMort: boolean;
};

function monde(init: Partial<Monde> & { offres: Record<string, number>; curated: string[] }): { routes: Route[]; m: Monde } {
  const m: Monde = {
    enLigne: true, shop: true, supply: 'ok', lectures: 0, retraits: [], publierMort: false, prixEnPanne: 0, retraitMort: false,
    signes: Object.fromEntries(init.curated.map((pid) => [pid, 2_000])),
    ...init,
  };
  const corps = () => ({
    offers: Object.entries(m.offres).map(([pv, available]) => ({
      productVersionId: pv, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000,
      available, productName: NOMS[pv] ?? pv, assetRefs: [] as string[], category: 'mode',
    })),
    diagnostic: { status: 'ok', refusals: [] },
  });
  const boutique = () => ({
    id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: m.enLigne, curatedItems: [...m.curated], name: 'Boutique test',
    zone: 'Ouagadougou', category: 'mode', createdAt: '2026-12-14T08:00:00.000Z', updatedAt: '2026-12-14T08:00:00.000Z',
    tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [],
    featuredItems: [], headerStyle: 'classique', productNotes: {},
  });
  const routes: Route[] = [
    (path) => {
      if (path !== '/supply-projections') return null;
      m.lectures += 1;
      if (m.supply === 'panne') return { status: 500, json: { error: 'internal' } };
      // LECTURE-VRAIE-1 — the service answers 200 and says Boutik+ did not answer it.
      if (m.supply === 'muet') return { status: 200, json: { offers: [], diagnostic: { status: 'unreachable', refusals: [] } } };
      if (m.supply === 'retenue') {
        return new Promise((resolve) => {
          m.relacherSupply = () => resolve({ status: 200, json: corps() as never });
        });
      }
      return { status: 200, json: corps() as never };
    },
    (path, body) => {
      if (!/^\/storefronts\/[^/]+\/items\/remove$/.test(path)) return null;
      if (m.retraitMort) throw new TypeError('Network request failed');
      const pid = String(body?.['pid'] ?? '');
      m.retraits.push(pid);
      m.curated = m.curated.filter((p) => p !== pid);
      return { status: 200, json: { status: 'removed', storefront: boutique() as never } };
    },
    (path) =>
      path === '/storefronts'
        ? { status: 200, json: (m.shop ? [{ id: SF_ID, slug: SLUG, name: 'Boutique test', discoverable: m.enLigne }] : []) as never }
        : null,
    (path) => {
      if (!/^\/storefronts\/[^/]+$/.test(path)) return null;
      return m.shop ? { status: 200, json: boutique() as never } : { status: 404, json: { error: 'not_found' } };
    },
    (path) => {
      if (path !== '/listings') return null;
      if (m.publierMort) throw new TypeError('Network request failed');
      return { status: 200, json: { status: 'published' } };
    },
    // The signed price, as the Worker's economics read answers it (B + M signed, commission frozen).
    (path) => {
      if (!/^\/listings\/by-pid\/[^/]+\/[^/]+\/economics$/.test(path)) return null;
      if (m.prixEnPanne > 0) {
        m.prixEnPanne -= 1;
        return { status: 500, json: { error: 'internal' } };
      }
      const pid = path.split('/')[4] ?? '';
      const marge = m.signes[pid];
      if (marge === undefined) return { status: 404, json: { error: 'not_found' } };
      return {
        status: 200,
        json: {
          listing: { id: `lst-${SF_ID}-${pid}`, resellerId: 'RS', productVersionId: pid, offerVersion: 'ov-1', markup: marge, version: 1, variants: [], status: 'published' },
          storefrontId: SF_ID, publishCommandId: 'publish-x', customerPriceFcfa: 10_000 + marge, resellerCommission: 1_000,
        } as never,
      };
    },
  ];
  return { routes, m };
}

type Ecran = Awaited<ReturnType<typeof mountApp>>;

async function laisser(screen: Ecran, n = 8): Promise<void> {
  for (let i = 0; i < n; i += 1) await screen.settle();
}

async function surVitrine(routes: Route[]): Promise<{ screen: Ecran; w: Wire }> {
  const w = wire(routes);
  const screen = await mountApp();
  // THE TAB « Boutique »; the screen title « Ma boutique » is inert text.
  await screen.press('Boutique');
  await laisser(screen, 10);
  return { screen, w };
}

/** Where `a` is read before `b` on the screen — the page's order is a claim of R23. */
function avant(screen: Ecran, a: string, b: string): boolean {
  const tx = screen.texts();
  const ia = tx.findIndex((x) => x.includes(a));
  const ib = tx.findIndex((x) => x.includes(b));
  return ia >= 0 && ib >= 0 && ia < ib;
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

describe('R20 — her shop with no product says so and offers the step that helps', () => {
  it('the empty state is there, and « Ajouter un produit » takes her to the products to sell', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [] });
    const { screen } = await surVitrine(routes);

    expect(screen.shows('Aucun produit ajouté')).toBe(true);
    expect(screen.shows('Choisissez des produits à vendre. Ils apparaîtront ici.')).toBe(true);
    // No filter row over nothing: « Tous (0) » would be a control with no use.
    expect(screen.shows('Tous (')).toBe(false);
    expect(screen.canPress('Ajouter un produit')).toBe(true);

    await screen.press('Ajouter un produit');
    await laisser(screen);
    expect(screen.shows('Les opportunités'), 'she reached the products she can add').toBe(true);
    expect(screen.canPress('Bazin riche')).toBe(true);
    screen.unmount();
  });
});

describe('R21 — the shop\'s own acts sit at the top: share it, see it, add to it', () => {
  it('online: « Partager ma boutique » opens the share sheet with her link, « Voir ma boutique en ligne » opens her page', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surVitrine(routes);
    const { Share, Linking } = (await import('react-native')) as unknown as {
      Share: { shared: { message?: string }[] };
      Linking: { opened: string[] };
    };

    expect(screen.shows('En ligne')).toBe(true);
    // PIN EVOLVED (REDESIGN-R4 R43): her shop's « Partager ma boutique » opens its sharing page
    // first (no sheet yet); that page's « Partager ma boutique » opens the sheet with her link.
    // « Retour » brings her back to her shop, where « Voir ma boutique en ligne » still waits.
    const partages = Share.shared.length;
    await screen.press('Partager ma boutique');
    expect(Share.shared.length, 'the hub opens a page, not the sheet').toBe(partages);
    expect(screen.shows('Faites connaître votre boutique'), 'her shop’s sharing page').toBe(true);
    await screen.press('Partager ma boutique');
    expect(Share.shared.length, 'the share sheet opened').toBe(partages + 1);
    expect(Share.shared[Share.shared.length - 1]?.message ?? '').toContain(SLUG);
    await screen.press('Retour');
    await laisser(screen);

    const ouverts = Linking.opened.length;
    await screen.press('Voir ma boutique en ligne');
    expect(Linking.opened.length, 'her page opened').toBe(ouverts + 1);
    expect(Linking.opened[Linking.opened.length - 1]).toContain(SLUG);
    // The tree survived both taps; her list is still there.
    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);
    screen.unmount();
  });

  it('not online: it says « Pas en ligne », and offers neither sharing nor seeing a page no cliente can open', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], enLigne: false });
    const { screen } = await surVitrine(routes);

    expect(screen.shows('Pas en ligne')).toBe(true);
    expect(screen.shows('Partager ma boutique')).toBe(false);
    expect(screen.shows('Voir ma boutique en ligne')).toBe(false);
    expect(screen.canPress('Ajouter un produit')).toBe(true);
    expect(screen.canPress('Personnaliser ma boutique')).toBe(true);
    screen.unmount();
  });

  it('no shop yet: creating it is the first act, finding products the second; nothing is claimed in a shop that is not there', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [], shop: false });
    const { screen } = await surVitrine(routes);

    expect(screen.canPress('Personnaliser ma boutique')).toBe(true);
    expect(screen.canPress('Trouver des produits à vendre')).toBe(true);
    expect(screen.shows('Ajouter un produit')).toBe(false);
    expect(screen.shows('Partager ma boutique')).toBe(false);
    screen.unmount();
  });
});

describe('R22 — her products as rows, with counts she can filter by', () => {
  it('in stock, sold out and no longer offered each read as what they are; the counts match the rows', async () => {
    // C left the supply before this app opened: the phone never knew its name.
    const { routes } = monde({ offres: { [PV_A]: 5, [PV_B]: 0 }, curated: [PV_A, PV_B, PV_C] });
    const { screen } = await surVitrine(routes);

    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);
    expect(screen.canPress('Ouvrir Sac en cuir')).toBe(true);
    expect(screen.canPress('Ouvrir Un de vos produits')).toBe(true);
    expect(screen.shows('Disponible')).toBe(true);
    expect(screen.shows('Épuisé')).toBe(true);
    expect(screen.shows('Pas proposé en ce moment')).toBe(true);
    // Her signed gain on the row she can sell (commission 1 000 + her 2 000) — and on no row she cannot.
    const gains = screen.texts().filter((x) => x.startsWith('Votre gain : '));
    expect(gains).toEqual([`Votre gain : ${formatFcfa(3_000)}`]);

    for (const chip of ['Tous (3)', 'Disponibles (1)', 'Indisponibles (2)', 'En attente (0)']) {
      expect(screen.canPress(chip), chip).toBe(true);
    }

    await screen.press('Indisponibles (2)');
    expect(screen.shows('Ouvrir Bazin riche') || screen.canPress('Ouvrir Bazin riche')).toBe(false);
    expect(screen.canPress('Ouvrir Sac en cuir')).toBe(true);
    expect(screen.canPress('Ouvrir Un de vos produits')).toBe(true);

    await screen.press('Disponibles (1)');
    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);
    expect(screen.canPress('Ouvrir Sac en cuir')).toBe(false);

    // A choice with nothing in it says so and gives the way back.
    await screen.press('En attente (0)');
    expect(screen.shows('Aucun produit dans ce choix.')).toBe(true);
    expect(screen.shows('Aucun produit ajouté'), 'her shop is not empty, only this choice').toBe(false);
    await screen.press('Voir tous mes produits');
    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);
    expect(screen.canPress('Ouvrir Sac en cuir')).toBe(true);
    expect(screen.canPress('Ouvrir Un de vos produits')).toBe(true);
    screen.unmount();
  });

  it.each(['panne', 'muet'] as const)('a supply that cannot be read (%s): her products stay listed as « Pas encore lu », counted and said, never called unavailable; « Réessayer » asks again', async (supply) => {
    const { routes, m } = monde({ offres: { [PV_A]: 5, [PV_B]: 0 }, curated: [PV_A, PV_B], supply });
    const { screen } = await surVitrine(routes);

    expect(screen.shows('2 produits n’ont pas pu être lus. Réessayez.')).toBe(true);
    // R22: an unresolved product is never dropped from her list. This phone
    // never read their names, so each row says « Un de vos produits ».
    expect(screen.texts().filter((x) => x === 'Pas encore lu')).toHaveLength(2);
    expect(screen.canPress('Ouvrir Un de vos produits')).toBe(true);
    for (const chip of ['Tous (2)', 'Disponibles (0)', 'Indisponibles (0)', 'En attente (0)']) {
      expect(screen.canPress(chip), chip).toBe(true);
    }
    expect(screen.shows('Épuisé'), 'no stock claim on a read that did not answer').toBe(false);
    expect(screen.shows('Pas proposé en ce moment')).toBe(false);
    expect(screen.shows('Aucun produit ajouté'), 'her shop is not empty').toBe(false);

    m.supply = 'ok';
    const lectures = m.lectures;
    await screen.press('Réessayer');
    await laisser(screen);
    expect(m.lectures).toBeGreaterThan(lectures);
    expect(screen.shows('n’ont pas pu être lus')).toBe(false);
    expect(screen.shows('Pas encore lu')).toBe(false);
    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);
    expect(screen.shows('Épuisé')).toBe(true);
    screen.unmount();
  });

  it('an unread product\'s page says the read did not answer, keeps « Retirer », and « Actualiser » brings the product back', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], supply: 'panne' });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Un de vos produits');
    await laisser(screen);

    expect(screen.shows('Ce produit n’a pas pu être lu pour le moment. On ne sait pas encore s’il est disponible.')).toBe(true);
    expect(screen.shows('pas proposé en ce moment'), '« not offered » is not said on a guess').toBe(false);
    expect(screen.shows('Partager ce produit')).toBe(false);
    expect(screen.canPress('Retirer de ma boutique')).toBe(true);

    m.supply = 'ok';
    await screen.press('Actualiser la disponibilité');
    await laisser(screen);
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('Votre gain net')).toBe(true);
    expect(screen.canPress('Partager ce produit')).toBe(true);
    screen.unmount();
  });

  it('while the first read is on its way, nothing is said to have failed', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], supply: 'retenue' });
    const { screen } = await surVitrine(routes);

    expect(screen.shows('n’a pas pu être lu'), 'a read still on its way has not failed').toBe(false);
    m.relacherSupply?.();
    await laisser(screen);
    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);
    screen.unmount();
  });
});

describe('R23 — her product\'s own page: her gain first, then the price, then what she can do', () => {
  it('the page reads in that order and its acts are wired', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);

    expect(screen.shows('Mon produit')).toBe(true);
    expect(avant(screen, 'Bazin riche', 'Votre gain net')).toBe(true);
    expect(avant(screen, 'Votre gain net', 'Prix cliente'), 'her gain is the first figure').toBe(true);
    expect(avant(screen, 'Prix cliente', 'Partager ce produit')).toBe(true);
    expect(avant(screen, 'Partager ce produit', 'Changer le montant ajouté')).toBe(true);
    expect(avant(screen, 'Changer le montant ajouté', 'Retirer de ma boutique')).toBe(true);
    expect(screen.shows('Disponibilité')).toBe(true);

    // « Partager ce produit » reaches the share screen for THIS product.
    await screen.press('Partager ce produit');
    await laisser(screen);
    expect(screen.shows('Mon produit'), 'she left the product page').toBe(false);
    expect(screen.shows('Bazin riche'), 'the share screen carries this product').toBe(true);
    screen.unmount();
  });

  it('a price this phone has not read signed keeps the amount still, and says why', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], signes: {} });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);

    expect(screen.shows('Changer le montant ajouté')).toBe(true);
    expect(screen.canPress('Changer le montant ajouté')).toBe(false);
    expect(screen.shows('Le prix signé de ce produit n’est pas connu ici, alors ce montant ne peut pas changer.')).toBe(true);
    screen.unmount();
  });
});

describe('R22/R23 — an add still waiting on her phone', () => {
  it('is counted under « En attente », and its page offers no link a cliente could not open yet', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [], publierMort: true });
    wire(routes);
    const screen = await mountApp();
    await screen.press('Opportunités');
    await screen.press('Bazin riche');
    await screen.press('Ajouter à ma boutique');
    await laisser(screen);
    expect(screen.shows('Ajout en attente')).toBe(true);
    await screen.press('Voir dans ma boutique');
    await laisser(screen, 10);

    // Two facts, two counts (R22): in stock AND still on her phone.
    expect(screen.canPress('En attente (1)')).toBe(true);
    expect(screen.canPress('Disponibles (1)')).toBe(true);
    expect(screen.shows('Disponible')).toBe(true);
    expect(screen.shows('En attente d’envoi')).toBe(true);
    await screen.press('En attente (1)');
    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);
    expect(screen.shows('Votre gain net'), 'her gain is still first').toBe(true);
    expect(screen.shows('Partager ce produit'), 'not in her shop yet: no link to send').toBe(false);
    expect(screen.shows('Retirer de ma boutique'), 'nothing to remove: the way out is cancelling the add').toBe(false);
    expect(m.retraits).toEqual([]);
    screen.unmount();
  });
});

describe('R24 — taking a product off asks once', () => {
  it('« Garder le produit » sends nothing and leaves her on the page; « Retirer ce produit » removes it and returns her to the list', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5, [PV_B]: 5 }, curated: [PV_A, PV_B] });
    const { screen, w } = await surVitrine(routes);
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);

    await screen.press('Retirer de ma boutique');
    expect(screen.shows('Retirer ce produit ?')).toBe(true);
    expect(screen.shows('Il ne sera plus proposé à vos clientes.')).toBe(true);
    expect(screen.shows('Les commandes déjà passées continuent.')).toBe(true);
    await screen.press('Garder le produit');
    expect(screen.shows('Retirer ce produit ?')).toBe(false);
    expect(w.calls.filter((c) => c.path.endsWith('/items/remove')), 'keeping it sends nothing').toHaveLength(0);
    expect(screen.shows('Votre gain net'), 'she is still on her product').toBe(true);

    await screen.press('Retirer de ma boutique');
    await screen.press('Retirer ce produit');
    await laisser(screen);
    expect(m.retraits).toEqual([PV_A]);
    expect(screen.shows('Retirer ce produit ?')).toBe(false);
    expect(screen.shows('Mes produits'), 'back on her list').toBe(true);
    expect(screen.canPress('Ouvrir Bazin riche'), 'the product left her list').toBe(false);
    expect(screen.canPress('Ouvrir Sac en cuir')).toBe(true);
    expect(screen.shows('Retiré de votre boutique.')).toBe(true);
    screen.unmount();
  });
});

describe('R25 — a product she cannot sell today', () => {
  it('sold out: it says so, offers no share, and « Actualiser la disponibilité » asks again and brings it back when stock returns', async () => {
    const { routes, m } = monde({ offres: { [PV_B]: 0 }, curated: [PV_B], signes: {} });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Sac en cuir');
    await laisser(screen);

    expect(screen.shows('Ce produit est épuisé pour le moment. Aucune nouvelle commande ne peut partir de lui.')).toBe(true);
    expect(screen.shows('Les commandes déjà passées continuent.')).toBe(true);
    expect(screen.shows('Partager ce produit'), 'no new sale may start from it').toBe(false);
    expect(screen.shows('Votre gain net'), 'no gain promised on a sale that cannot happen').toBe(false);
    // No signed price on this phone: no « last price » is invented.
    expect(screen.shows('Dernier prix connu')).toBe(false);
    expect(screen.canPress('Retirer de ma boutique')).toBe(true);

    m.offres[PV_B] = 4;
    const lectures = m.lectures;
    await screen.press('Actualiser la disponibilité');
    await laisser(screen);
    expect(m.lectures, 'the press asked the supply again, from the product page').toBeGreaterThan(lectures);
    expect(screen.shows('épuisé pour le moment')).toBe(false);
    expect(screen.canPress('Partager ce produit')).toBe(true);
    expect(screen.shows('Votre gain net')).toBe(true);
    screen.unmount();
  });

  it('no longer offered: it says so and keeps her way to take it off her shop, through the same question', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A, PV_C] });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Un de vos produits');
    await laisser(screen);

    expect(screen.shows('Ce produit n’est pas proposé en ce moment. Aucune nouvelle commande ne peut partir de lui.')).toBe(true);
    expect(screen.shows('Partager ce produit')).toBe(false);
    await screen.press('Retirer de ma boutique');
    expect(screen.shows('Retirer ce produit ?')).toBe(true);
    await screen.press('Retirer ce produit');
    await laisser(screen);
    expect(m.retraits).toEqual([PV_C]);
    expect(screen.shows('Mes produits')).toBe(true);
    expect(screen.canPress('Ouvrir Un de vos produits')).toBe(false);
    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);
    screen.unmount();
  });

  it('a name the phone saw this session stays on its row after the supplier stops offering it', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surVitrine(routes);
    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);

    delete m.offres[PV_A];
    await screen.press('Opportunités');
    await screen.press('Boutique');
    await laisser(screen, 10);
    expect(screen.canPress('Ouvrir Bazin riche')).toBe(true);
    expect(screen.shows('Pas proposé en ce moment')).toBe(true);
    expect(screen.texts().some((x) => x.startsWith('Votre gain : ')), 'no gain on a product she cannot sell').toBe(false);
    screen.unmount();
  });
});

describe('the review\'s points, walked', () => {
  it('a price not read yet: the row names no gain, the page says « Pas encore lu », and opening the page reads it', async () => {
    // Every read of the hub's rounds fails; the page's own read (on opening) answers.
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], prixEnPanne: 99 });
    const { screen, w } = await surVitrine(routes);
    expect(screen.texts().some((x) => x.startsWith('Votre gain : ')), 'no gain the phone cannot vouch for').toBe(false);
    expect(screen.shows('Disponible'), 'the row still says what the supply says').toBe(true);
    const lectures = w.calls.filter((c) => c.path.endsWith('/economics')).length;
    m.prixEnPanne = 0;

    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);
    expect(w.calls.filter((c) => c.path.endsWith('/economics')).length, 'opening the page asked for its signed price').toBeGreaterThan(lectures);
    expect(screen.shows(formatFcfa(3_000)), 'her signed gain leads the page').toBe(true);
    expect(avant(screen, 'Votre gain net', 'Prix cliente')).toBe(true);
    expect(screen.shows('Pas encore lu')).toBe(false);
    screen.unmount();
  });

  it('a product with no signed price read back: the page shows no made-up gain or price', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], signes: {} });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);
    expect(screen.shows('Votre gain net')).toBe(true);
    expect(screen.shows('Pas encore lu')).toBe(true);
    expect(screen.shows('Prix cliente'), 'no cliente price the service did not sign').toBe(false);
    expect(screen.shows(formatFcfa(1_000)), 'the old arithmetic (commission + 0) is not shown').toBe(false);
    expect(screen.shows('Prix de base')).toBe(true);
    screen.unmount();
  });

  it('sold out with a signed price: her last gain comes first, then the last price, both said to be able to change', async () => {
    const { routes } = monde({ offres: { [PV_B]: 0 }, curated: [PV_B] });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Sac en cuir');
    await laisser(screen);
    expect(screen.shows(`Dernier gain connu : ${formatFcfa(3_000)}. Ce gain peut changer.`)).toBe(true);
    expect(screen.shows(`Dernier prix connu : ${formatFcfa(12_000)}. Ce prix peut changer.`)).toBe(true);
    expect(avant(screen, 'Dernier gain connu', 'Dernier prix connu'), 'her gain first').toBe(true);
    screen.unmount();
  });

  it('« Actualiser » says it is reading while asked, and a re-read that fails says her figures are the older ones', async () => {
    const { routes, m } = monde({ offres: { [PV_B]: 0 }, curated: [PV_B] });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Sac en cuir');
    await laisser(screen);

    m.supply = 'retenue';
    await screen.press('Actualiser la disponibilité');
    expect(screen.shows('Lecture en cours…')).toBe(true);
    expect(screen.canPress('Lecture en cours…'), 'one read at a time').toBe(false);
    m.supply = 'panne';
    m.relacherSupply?.();
    await laisser(screen);
    // A held read answered OK; the next press meets a dead supply.
    await screen.press('Actualiser la disponibilité');
    await laisser(screen);
    expect(screen.shows('Ce produit a été lu plus tôt. La mise à jour n’a pas marché.')).toBe(true);
    expect(screen.canPress('Actualiser la disponibilité'), 'she can ask again').toBe(true);
    screen.unmount();
  });

  it('a page opened while the first read is on its way says it is reading, not that the read failed', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], supply: 'retenue' });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Un de vos produits');
    await laisser(screen);
    expect(screen.shows('On lit ce produit en ce moment.')).toBe(true);
    expect(screen.shows('n’a pas pu être lu')).toBe(false);
    m.relacherSupply?.();
    await laisser(screen);
    expect(screen.shows('Votre gain net')).toBe(true);
    screen.unmount();
  });

  it('a removal kept on her phone for a product the supply no longer sends keeps « Annuler le retrait », and cancelling sends nothing', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A, PV_C], retraitMort: true });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Un de vos produits');
    await laisser(screen);
    await screen.press('Retirer de ma boutique');
    await screen.press('Retirer ce produit');
    await laisser(screen);
    expect(screen.shows('Retrait en attente'), 'kept on her phone, said as waiting').toBe(true);
    expect(m.curated).toContain(PV_C);
    expect(screen.canPress('Annuler le retrait'), 'its way out is on the page').toBe(true);
    await screen.press('Annuler le retrait');
    await laisser(screen);
    expect(screen.shows('Retrait en attente')).toBe(false);
    expect(m.retraits, 'nothing reached the shop').toEqual([]);
    screen.unmount();
  });

  it('an empty shop offers neither sharing nor seeing it (R20)', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [] });
    const { screen } = await surVitrine(routes);
    expect(screen.shows('Partager ma boutique')).toBe(false);
    expect(screen.shows('Voir ma boutique en ligne')).toBe(false);
    expect(screen.canPress('Ajouter un produit')).toBe(true);
    screen.unmount();
  });
});

