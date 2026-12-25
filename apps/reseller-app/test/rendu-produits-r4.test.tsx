import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — REDESIGN-R4 phase 2b: her products, R11 to R19 ═══
 *
 * The pack's product screens, walked on the MOUNTED App with only `fetch`
 * faked: the list with its search and its filters sheet (R11, R12), the empty
 * states that say WHICH empty this is (R13), the product page with her gain
 * first and the labelled lines under it (R14, his card « Keep her gain
 * first »), the photos (R15), the « Ce que vous ajoutez » sheet (R16), the
 * receipt after an add (R17, his card « Show "Produit ajouté" »), the add that
 * waits for the network (R18) and the product that changed before her tap
 * (R19).
 *
 * THE FAKE SERVICE HOLDS STATE, on purpose: the walks change a product's base,
 * commission, stock or presence BETWEEN her opening the page and her tap, the
 * way a supplier in Boutik+ can, and then ask what reached `/listings`. Its
 * shapes are the ones the other walks certify against `storefront-service`
 * (`rendu-vitrine`, `rendu-partager`): publish answers `{status:'published'}`
 * and the shop read reflects it at once.
 *
 * WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const NOM = 'Boutique test';
const PV_A = 'pv-bazin';
const PV_B = 'pv-sac';
const PV_C = 'pv-pagne';

/** The money separator is U+202F on both sides (`src/money.ts`). */
const F = (n: string): string => n.replace(/ /g, ' ') + ' FCFA';

interface OffreEtat {
  productVersionId: string;
  offerVersion: string;
  basePrice: number;
  resellerCommission: number;
  available: number;
  productName: string;
  assetRefs: string[];
  category: string;
}

function offresDeBase(): OffreEtat[] {
  return [
    { productVersionId: PV_A, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000, available: 5, productName: 'Bazin riche', assetRefs: [], category: 'Mode femme' },
    { productVersionId: PV_B, offerVersion: 'ov-1', basePrice: 8_000, resellerCommission: 800, available: 0, productName: 'Sac en cuir', assetRefs: [], category: 'Sacs' },
    { productVersionId: PV_C, offerVersion: 'ov-1', basePrice: 6_000, resellerCommission: 600, available: 3, productName: 'Pagne tissé', assetRefs: [], category: 'Mode femme' },
  ];
}

function storefront(curated: readonly string[]) {
  return {
    id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: true, curatedItems: [...curated], name: NOM, zone: 'Ouagadougou', category: 'mode',
    createdAt: '2026-12-14T08:00:00.000Z', updatedAt: '2026-12-14T08:00:00.000Z', tagline: '', bio: '',
    cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  };
}

interface Etat {
  offres: OffreEtat[];
  curated: string[];
  /** The supply read answers 503: the read the app tells as « could not be read ». */
  lectureMorte: boolean;
  /** LECTURE-VRAIE-1 — the service answers 200 and says Boutik+ did not answer it. */
  boutikMuet: boolean;
  /** Every request throws, as a phone with no network sees it. */
  reseauMort: boolean;
  /** The supply read never answers. */
  lecturePendue: boolean;
  marges: Record<string, number>;
}

function service(opts: { curated?: readonly string[]; offres?: OffreEtat[] } = {}): { routes: Route[]; etat: Etat } {
  const etat: Etat = {
    offres: opts.offres ?? offresDeBase(),
    curated: [...(opts.curated ?? [])],
    lectureMorte: false,
    boutikMuet: false,
    reseauMort: false,
    lecturePendue: false,
    marges: {},
  };
  const routes: Route[] = [
    () => {
      if (etat.reseauMort) throw new TypeError('Network request failed');
      return null;
    },
    (path) => {
      if (path !== '/supply-projections') return null;
      if (etat.lecturePendue) return new Promise<never>(() => {});
      if (etat.lectureMorte) return { status: 503, json: {} };
      if (etat.boutikMuet) return { status: 200, json: { offers: [], diagnostic: { status: 'unreachable', refusals: [], target: { base: 'service-binding:OFFER' } } } };
      return { status: 200, json: { offers: etat.offres.map((o) => ({ ...o })), diagnostic: { status: 'ok', refusals: [] } } };
    },
    (path, body) => {
      if (path !== '/listings') return null;
      const pid = typeof body?.['productVersionId'] === 'string' ? (body['productVersionId'] as string) : '';
      const markup = typeof body?.['markup'] === 'number' ? (body['markup'] as number) : 0;
      if (!etat.curated.includes(pid)) etat.curated.push(pid);
      etat.marges[pid] = markup;
      return { status: 200, json: { status: 'published' } };
    },
    (path) => (path === '/storefronts' ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: NOM }] as never } : null),
    (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: storefront(etat.curated) as never } : null),
    (path) => {
      const m = /^\/listings\/by-pid\/[^/]+\/([^/]+)\/economics$/.exec(path);
      if (m === null) return null;
      const pid = decodeURIComponent(m[1]!);
      const o = etat.offres.find((x) => x.productVersionId === pid);
      const marge = etat.marges[pid];
      if (o === undefined || marge === undefined) return { status: 404, json: { error: 'listing_absent' } };
      return {
        status: 200,
        json: {
          listing: { id: `lst-${SF_ID}-${pid}`, productVersionId: pid, markup: marge, version: 1, status: 'published' },
          customerPriceFcfa: o.basePrice + marge,
          resellerCommission: o.resellerCommission,
        },
      };
    },
  ];
  return { routes, etat };
}

async function attendre(screen: Screen, ok: () => boolean, n = 30): Promise<void> {
  for (let i = 0; i < n && !ok(); i += 1) await screen.settle();
}

async function surOpportunites(routes: Route[]): Promise<{ screen: Screen; fils: ReturnType<typeof wire> }> {
  const fils = wire(routes);
  const screen = await mountApp();
  await screen.press('Opportunités');
  await attendre(screen, () => screen.shows('Bazin riche'));
  return { screen, fils };
}

/** R16 — open the sheet, type the way a thumb does, apply. */
async function ajouterMontant(screen: Screen, montant: string): Promise<void> {
  await screen.press('Changer le montant ajouté');
  await screen.type(montant, 'Vous ajoutez');
  await screen.press('Appliquer ce montant');
  await screen.settle();
}

/**
 * The index, among the controls answering to `label` (the harness's own order:
 * render order, innermost), of the one that SAYS it in words. The cover and
 * the thumbnails carry the label for screen readers only; this finds the
 * button a reading eye sees, so the walk proves that one is wired.
 */
function indexDuBoutonNomme(screen: Screen, label: string): number {
  const hits = screen.tree.root.findAll(
    (n) =>
      typeof n.type === 'string' &&
      typeof n.props?.['onPress'] === 'function' &&
      (String(n.props['accessibilityLabel'] ?? '').includes(label) || texteDe(n).includes(label)),
  );
  const interieurs = hits.filter((h) => !hits.some((o) => o !== h && h.findAll((n) => n === o).length > 0));
  return interieurs.findIndex((n) => texteDe(n).includes(label));
}

/** The words a node shows (its `Text` descendants), as the harness reads them. */
function texteDe(n: Screen['tree']['root']): string {
  return n
    .findAll((c) => (c.type as unknown) === 'Text')
    .flatMap((c) => c.children.filter((x): x is string => typeof x === 'string'))
    .join('');
}

const posts = (fils: ReturnType<typeof wire>) => fils.calls.filter((c) => c.path === '/listings' && c.method === 'POST');

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

describe('R11 — the list: her search, in her words', () => {
  it('a search keeps only the products whose name carries it, accents and capitals aside; nothing found says so with « Effacer la recherche »', async () => {
    const svc = service();
    const { screen } = await surOpportunites(svc.routes);
    expect(screen.shows('Sac en cuir')).toBe(true);
    expect(screen.shows('Pagne tissé')).toBe(true);

    await screen.type('TISSE', 'Rechercher un produit');
    expect(screen.shows('Pagne tissé'), 'an accent she did not type still matches').toBe(true);
    expect(screen.shows('Bazin riche')).toBe(false);
    expect(screen.shows('Sac en cuir')).toBe(false);
    await screen.press('Pagne tissé');
    expect(screen.canPress('Ajouter à ma boutique'), 'a found product still opens and adds').toBe(true);
    await screen.press('← Retour');

    await screen.type('zzz', 'Rechercher un produit');
    expect(screen.shows('Aucun produit ne correspond à « zzz ».'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Aucun produit à afficher'), 'never told as an empty supply').toBe(false);
    await screen.press('Effacer la recherche');
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('Sac en cuir')).toBe(true);
    expect(screen.shows('Pagne tissé')).toBe(true);

    // With her keypad up, her next tap on the list acts (it does not only close the keypad).
    const champ = screen.tree.root
      .findAllByType('TextInput' as never)
      .find((i) => i.props['accessibilityLabel'] === 'Rechercher un produit');
    const liste = screen.tree.root
      .findAll((n) => String(n.type) === 'ScrollView' && champ !== undefined && n.findAll((x) => x === champ).length > 0, { deep: true })
      .at(-1);
    expect(liste?.props['keyboardShouldPersistTaps'], 'the first tap after typing is eaten').toBe('handled');
    screen.unmount();
  });

  it('a search that finds nothing because a FILTER hides the match says so, and offers to clear the filters too', async () => {
    const svc = service({ curated: [PV_A] });
    const { screen } = await surOpportunites(svc.routes);
    await attendre(screen, () => screen.shows('Déjà dans ma boutique'));
    await screen.press('Filtres');
    await screen.press('Cacher ceux de ma boutique');
    await screen.press('Appliquer les filtres');
    await screen.type('bazin', 'Rechercher un produit');
    expect(screen.shows('Aucun produit ne correspond à « bazin ».'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('La recherche porte sur cette liste, avec vos filtres.')).toBe(true);
    await screen.press('Réinitialiser');
    expect(screen.shows('Bazin riche'), 'the match was behind the filter').toBe(true);
    expect(screen.shows('Filtres (')).toBe(false);
    screen.unmount();
  });

  it('a product she already has, or one waiting for the network, says which on its tile', async () => {
    const svc = service({ curated: [PV_A] });
    const { screen } = await surOpportunites(svc.routes);
    await attendre(screen, () => screen.shows('Déjà dans ma boutique'));
    expect(screen.shows('Déjà dans ma boutique')).toBe(true);
    expect(screen.shows('Ajout en attente'), 'nothing waits yet').toBe(false);

    await screen.press('Pagne tissé');
    svc.etat.reseauMort = true;
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Continuer mes choix'));
    await screen.press('Continuer mes choix');
    await screen.settle();
    expect(screen.shows('Ajout en attente'), `the waiting tile; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Déjà dans ma boutique'), 'the product really in her shop keeps its own chip').toBe(true);
    screen.unmount();
  });
});

describe('R12 — « Filtrer les produits »: her choices wait for « Appliquer »', () => {
  it('« Cacher ceux de ma vitrine » and « Disponibles aujourd’hui » narrow the list once applied; the chip counts them; « Réinitialiser » then « Appliquer » brings everything back', async () => {
    const svc = service({ curated: [PV_A] });
    const { screen } = await surOpportunites(svc.routes);
    await attendre(screen, () => screen.shows('Déjà dans ma boutique'));

    await screen.press('Filtres');
    expect(screen.shows('Filtrer les produits')).toBe(true);
    await screen.press('Cacher ceux de ma boutique');
    await screen.press('Disponibles aujourd’hui');
    // Nothing moves behind the sheet before « Appliquer ».
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('Sac en cuir')).toBe(true);
    await screen.press('Appliquer les filtres');
    expect(screen.shows('Filtrer les produits'), 'the sheet closed').toBe(false);
    expect(screen.shows('Bazin riche'), 'the product in her shop is hidden').toBe(false);
    expect(screen.shows('Sac en cuir'), 'the product out of stock is hidden').toBe(false);
    expect(screen.shows('Pagne tissé')).toBe(true);
    expect(screen.canPress('Filtres (2)'), 'the chip says two filters are on').toBe(true);

    await screen.press('Filtres (2)');
    await screen.press('Réinitialiser');
    expect(screen.shows('Pagne tissé') && !screen.shows('Bazin riche'), 'reset waits for « Appliquer » too').toBe(true);
    await screen.press('Appliquer les filtres');
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('Sac en cuir')).toBe(true);
    expect(screen.canPress('Filtres')).toBe(true);
    expect(screen.shows('Filtres (')).toBe(false);
    screen.unmount();
  });

  it('« Annuler » leaves the list exactly as it was; each choice says its own state', async () => {
    const svc = service();
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Filtres');
    const coche = () =>
      screen.tree.root.findAll(
        (n) => typeof n.type === 'string' && n.props?.['accessibilityRole'] === 'checkbox' && typeof n.props['onPress'] === 'function',
      );
    expect(coche().map((n) => (n.props['accessibilityState'] as { checked?: boolean }).checked)).toEqual([false, false]);
    await screen.press('Disponibles aujourd’hui');
    expect(coche().map((n) => (n.props['accessibilityState'] as { checked?: boolean }).checked)).toEqual([true, false]);
    await screen.press('Annuler');
    expect(screen.shows('Filtrer les produits')).toBe(false);
    expect(screen.shows('Sac en cuir'), 'the out-of-stock product is still listed').toBe(true);
    expect(screen.shows('Filtres (')).toBe(false);
    // Reopened, the sheet starts from what is APPLIED, not from the draft she cancelled.
    await screen.press('Filtres');
    expect(coche().map((n) => (n.props['accessibilityState'] as { checked?: boolean }).checked)).toEqual([false, false]);
    screen.unmount();
  });

  it('a rayon chosen in the sheet is the rayon chip on the list; filters that leave nothing say so, with « Réinitialiser »', async () => {
    const svc = service({ curated: [PV_A] });
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Filtres');
    // The chips row stays behind the sheet: the sheet's own « Sacs » is the second.
    await screen.press('Sacs', 1);
    await screen.press('Appliquer les filtres');
    expect(screen.shows('Sac en cuir')).toBe(true);
    expect(screen.shows('Bazin riche')).toBe(false);
    const sacs = screen.tree.root.findAll(
      (n) =>
        typeof n.type === 'string' &&
        n.props?.['accessibilityRole'] === 'button' &&
        (n.props['accessibilityState'] as { selected?: boolean } | undefined)?.selected === true,
    );
    expect(sacs.map(texteDe), 'on the list, « Sacs » is the one chip selected').toEqual(['Sacs']);

    await screen.press('Filtres');
    await screen.press('Disponibles aujourd’hui');
    await screen.press('Appliquer les filtres');
    expect(screen.shows('Aucun produit avec ces filtres.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Réinitialiser');
    expect(screen.shows('Sac en cuir'), 'her way back').toBe(true);
    expect(screen.shows('Aucun produit avec ces filtres.')).toBe(false);
    screen.unmount();
  });
});

describe('R13 — each empty says which empty it is, with its one act', () => {
  it('a first read that fails is never told as « no products »: « Réessayer » reads again and the products come', async () => {
    const svc = service();
    svc.etat.lectureMorte = true;
    const fils = wire(svc.routes);
    const screen = await mountApp();
    await screen.press('Opportunités');
    await attendre(screen, () => screen.shows('Les produits n’ont pas pu être lus.'));
    expect(screen.shows('Les produits n’ont pas pu être lus.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Aucun produit à afficher')).toBe(false);
    const avant = fils.calls.filter((c) => c.path === '/supply-projections').length;
    svc.etat.lectureMorte = false;
    await screen.press('Réessayer');
    await attendre(screen, () => screen.shows('Bazin riche'));
    expect(fils.calls.filter((c) => c.path === '/supply-projections').length, '« Réessayer » reads again').toBeGreaterThan(avant);
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('Les produits n’ont pas pu être lus.')).toBe(false);
    screen.unmount();
  });

  it('a refresh that fails over a list she has keeps the list and says it was read earlier; « Réessayer » clears it', async () => {
    const svc = service();
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Accueil');
    svc.etat.lectureMorte = true;
    await screen.press('Opportunités');
    await attendre(screen, () => screen.shows('Ces produits ont été lus plus tôt.'));
    expect(screen.shows('Ces produits ont été lus plus tôt. La mise à jour n’a pas marché.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Bazin riche'), 'her list stays').toBe(true);
    svc.etat.lectureMorte = false;
    await screen.press('Réessayer');
    await attendre(screen, () => !screen.shows('Ces produits ont été lus plus tôt.'));
    expect(screen.shows('Ces produits ont été lus plus tôt.')).toBe(false);
    expect(screen.shows('Bazin riche')).toBe(true);
    screen.unmount();
  });

  it('LECTURE-VRAIE-1 — Boutik+ did not answer the service: never « no products »; « Réessayer » brings them', async () => {
    const svc = service();
    svc.etat.boutikMuet = true;
    wire(svc.routes);
    const screen = await mountApp();
    await screen.press('Opportunités');
    await attendre(screen, () => screen.shows('Les produits n’ont pas pu être lus.') || screen.shows('Aucun produit à afficher'));
    expect(screen.shows('Les produits n’ont pas pu être lus.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Aucun produit à afficher')).toBe(false);
    svc.etat.boutikMuet = false;
    await screen.press('Réessayer');
    await attendre(screen, () => screen.shows('Bazin riche'));
    expect(screen.shows('Bazin riche')).toBe(true);
    screen.unmount();
  });

  it('LECTURE-VRAIE-1 — Boutik+ goes quiet over a list she has: the list stays, told as older, and « Réessayer » clears it', async () => {
    const svc = service();
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Accueil');
    svc.etat.boutikMuet = true;
    await screen.press('Opportunités');
    await attendre(screen, () => screen.shows('Ces produits ont été lus plus tôt.') || !screen.shows('Bazin riche'));
    expect(screen.shows('Bazin riche'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Ces produits ont été lus plus tôt. La mise à jour n’a pas marché.')).toBe(true);
    svc.etat.boutikMuet = false;
    await screen.press('Réessayer');
    await attendre(screen, () => !screen.shows('Ces produits ont été lus plus tôt.'));
    expect(screen.shows('Ces produits ont été lus plus tôt.')).toBe(false);
    screen.unmount();
  });

  it('LECTURE-VRAIE-1 — a list read empty earlier is not kept over a read that failed: she is told it could not be read, with « Réessayer »', async () => {
    const svc = service({ offres: [] });
    wire(svc.routes);
    const screen = await mountApp();
    await screen.press('Opportunités');
    await attendre(screen, () => screen.shows('Aucun produit à afficher'));
    expect(screen.shows('Aucun produit à afficher'), 'Boutik+ answered with none').toBe(true);
    await screen.press('Accueil');
    svc.etat.boutikMuet = true;
    await screen.press('Opportunités');
    await attendre(screen, () => screen.shows('Les produits n’ont pas pu être lus.'));
    expect(screen.shows('Les produits n’ont pas pu être lus.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Aucun produit à afficher')).toBe(false);
    svc.etat.boutikMuet = false;
    svc.etat.offres = offresDeBase();
    await screen.press('Réessayer');
    await attendre(screen, () => screen.shows('Bazin riche'));
    expect(screen.shows('Bazin riche')).toBe(true);
    screen.unmount();
  });

  it('while the first read is on its way, she reads that the products are coming', async () => {
    const svc = service();
    svc.etat.lecturePendue = true;
    wire(svc.routes);
    const screen = await mountApp();
    await screen.press('Opportunités');
    expect(screen.shows('Les produits arrivent…'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Aucun produit à afficher')).toBe(false);
    screen.unmount();
  });

  it('a rayon with nothing today: « Voir tous les produits » brings the whole list back', async () => {
    const svc = service({
      offres: offresDeBase().filter((o) => o.productVersionId !== PV_B),
    });
    // Her rayons: « Mode femme » has products, « Sacs » has none today.
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    await expoAccessCodeStore('reseller-compte.v1.txt').write(
      JSON.stringify({ accountId: 'rs-7777', name: 'Awa', state: 'active', categories: ['Mode femme', 'Sacs'] }),
    );
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Sacs');
    expect(screen.shows('Rien dans « Sacs » pour l’instant.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Voir tous les produits');
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('Pagne tissé')).toBe(true);
    screen.unmount();
  });
});

describe('R14/R15 — the product page: her gain first, the lines under it, the photos', () => {
  it('her gain, then « Votre offre » with base, commission, what she adds and the cliente price; « Voir les photos » and « Photo suivante »', async () => {
    const offres = offresDeBase();
    // As Boutik+ sends it: the photo, the SAME picture cut tall, the proof.
    const HAUTE = 'https://media.test/a1-haute.jpg';
    offres[0]!.assetRefs = ['https://media.test/a1.jpg', HAUTE, 'https://media.test/a2.jpg'];
    const svc = service({ offres });
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    await ajouterMontant(screen, '1500');
    const tout = screen.texts().join(' | ');
    const gain = tout.indexOf(`Gagnez environ ${F('2 500')} net`);
    const lignes = ['Votre offre', 'Prix de base', F('10 000'), 'Commission incluse', F('1 000'), 'Vous ajoutez', F('1 500'), 'Prix cliente hors livraison', F('11 500')].map((s) => tout.indexOf(s, gain));
    expect(gain, `on screen: ${tout}`).toBeGreaterThanOrEqual(0);
    expect(lignes.every((i) => i > gain), 'every line comes AFTER her gain').toBe(true);
    expect([...lignes].sort((a, b) => a - b), 'and in the pack’s order').toEqual(lignes);
    expect(screen.shows('Gain estimé avec les conditions d’aujourd’hui. Ce n’est pas un paiement reçu.')).toBe(true);
    expect(screen.texts().join(' '), 'never « marge » where she reads (his 2026-08-15 word)').not.toMatch(/\bmarge\b/i);

    // The photos: the NAMED act (the button with words, not the cover or a
    // thumbnail, which answer to the same label) opens the viewer on the
    // first; « Photo suivante » turns it.
    const nomme = indexDuBoutonNomme(screen, 'Voir les photos');
    expect(nomme, 'the named act is on the page').toBeGreaterThanOrEqual(0);
    await screen.press('Voir les photos', nomme);
    expect(screen.shows('1 sur 2'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Photo suivante');
    expect(screen.shows('2 sur 2')).toBe(true);
    expect(screen.canPress('Photo suivante'), 'nothing after the last photo').toBe(false);
    expect(screen.images().filter((u) => u.startsWith(HAUTE)), 'one picture is never shown twice').toEqual([]);
    await screen.press('Fermer les photos');
    expect(screen.shows('2 sur 2')).toBe(false);
    expect(screen.canPress('Ajouter à ma boutique'), 'back on the page with her next step').toBe(true);
    screen.unmount();
  });
});

describe('R16 — « Ce que vous ajoutez »: nothing moves before « Appliquer »', () => {
  it('« Annuler » keeps the amount the page had; the sheet starts from it next time', async () => {
    const svc = service();
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    await ajouterMontant(screen, '1200');
    expect(screen.shows(F('11 200'))).toBe(true);
    await screen.press('Changer le montant ajouté');
    await screen.type('2000', 'Vous ajoutez');
    await screen.press('Annuler');
    expect(screen.shows('Ce que vous ajoutez'), 'the sheet closed').toBe(false);
    expect(screen.shows(F('11 200')), 'the page kept 1 200').toBe(true);
    expect(screen.shows(F('12 000'))).toBe(false);
    await screen.press('Changer le montant ajouté');
    const champ = screen.tree.root
      .findAllByType('TextInput' as never)
      .find((i) => String(i.props['accessibilityLabel'] ?? '') === 'Vous ajoutez, en FCFA');
    expect(champ?.props['value'], 'the field opens on what the page has').toBe('1200');
    screen.unmount();
  });
});

describe('R16 — the amount sleeps while an add is on its way', () => {
  it('« Changer le montant ajouté » cannot open while « Envoi en cours… »: the add carries the amount on screen', async () => {
    const svc = service();
    const routes: Route[] = [(path) => (path === '/listings' ? new Promise<never>(() => {}) : null), ...svc.routes];
    const { screen, fils } = await surOpportunites(routes);
    await screen.press('Bazin riche');
    await ajouterMontant(screen, '1500');
    expect(screen.canPress('Changer le montant ajouté')).toBe(true);
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => posts(fils).length > 0);
    expect(screen.shows('Envoi en cours…')).toBe(true);
    expect(screen.canPress('Changer le montant ajouté'), 'a change now would not ride the add in flight').toBe(false);
    expect(posts(fils)[0]?.body?.['markup']).toBe(1_500);
    screen.unmount();
  });
});

describe('R17 — « Produit ajouté »: she stays on the product, with her two next steps', () => {
  it('a confirmed add says so on the page; « Partager ce produit » reaches the share screen and shares this product', async () => {
    const svc = service();
    const { screen, fils } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    await ajouterMontant(screen, '1500');
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Produit ajouté'));
    expect(posts(fils)).toHaveLength(1);
    expect(posts(fils)[0]?.body?.['markup'], 'the amount she applied is the one sent').toBe(1_500);
    expect(screen.shows('Produit ajouté')).toBe(true);
    expect(screen.shows('C’est ajouté à votre boutique.')).toBe(true);
    expect(screen.canPress('Ajouter à ma boutique'), 'no second add').toBe(false);
    expect(screen.canPress('Voir dans ma boutique')).toBe(true);

    await screen.press('Partager ce produit');
    await attendre(screen, () => screen.shows(NOM) || screen.shows('Bazin riche'));
    const { Share } = (await import('react-native')) as unknown as { Share: { shared: { message?: string }[] } };
    const avant = Share.shared.length;
    // PIN EVOLVED (REDESIGN-R4 R45): the share page's one action reads « Partager le lien du produit » (the pack's words).
    await screen.press('Partager le lien du produit');
    const dernier = Share.shared[Share.shared.length - 1];
    expect(Share.shared.length, 'the share sheet opened').toBe(avant + 1);
    expect(dernier?.message).toContain('Bazin riche');
    expect(dernier?.message).toContain(`?pid=${PV_A}`);
    screen.unmount();
  });

  it('« Voir dans ma vitrine » reaches her shop with the product in it; back on the list its tile says it is hers', async () => {
    const svc = service();
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Produit ajouté'));
    await screen.press('Voir dans ma boutique');
    // PIN EVOLVED (REDESIGN-R4 phase 3): Ma Vitrine shows the product as a row (« Ouvrir {nom} », a control only her vitrine renders); « Retirer » is one tap deeper, on its page.
    await attendre(screen, () => screen.canPress('Ouvrir Bazin riche'));
    expect(screen.canPress('Ouvrir Bazin riche'), `her shop holds it: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Opportunités');
    await attendre(screen, () => screen.shows('Déjà dans ma boutique'));
    expect(screen.shows('Déjà dans ma boutique')).toBe(true);
    screen.unmount();
  });
});

describe('R18 — « Ajout en attente »: kept on her phone, said on the product', () => {
  it('no network: the page says it waits, names the product, her shop and the state; « Continuer mes choix » returns to the list', async () => {
    const svc = service();
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    svc.etat.reseauMort = true;
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Ajout en attente'));
    expect(screen.shows('Cet ajout attend le réseau. Il n’est pas encore en ligne et partira tout seul.')).toBe(true);
    // The three named lines: the product, its state, her shop.
    const tout = screen.texts().join(' | ');
    expect(tout, 'the product line').toContain('Produit | Bazin riche');
    expect(tout, 'the state line').toContain('État | En attente du réseau');
    expect(tout, 'the shop line').toContain(`Boutique | ${NOM}`);
    expect(screen.shows('Produit ajouté'), 'never claimed as added').toBe(false);
    expect(screen.canPress('Ajouter à ma boutique'), 'no second add while it waits').toBe(false);
    await screen.press('Continuer mes choix');
    await screen.settle();
    expect(screen.shows('Pagne tissé'), 'back on the list').toBe(true);
    screen.unmount();
  });
});

describe('R19 — the product changed after she opened it: shown, never signed unseen', () => {
  it('the base moved: no add leaves, the page says before and now with her amount kept; the next tap adds on the new terms', async () => {
    const svc = service();
    const { screen, fils } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    await ajouterMontant(screen, '1500');
    svc.etat.offres[0]!.basePrice = 12_000;
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Ce produit a changé'));
    expect(posts(fils), 'nothing was signed on terms she did not read').toHaveLength(0);
    expect(screen.shows(`Prix de base : ${F('10 000')} avant, ${F('12 000')} maintenant.`), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows(`Vous ajoutez toujours ${F('1 500')}.`)).toBe(true);
    expect(screen.shows(F('13 500')), 'the cliente price on the new base').toBe(true);
    expect(screen.shows('Produit ajouté')).toBe(false);

    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Produit ajouté'));
    expect(posts(fils)).toHaveLength(1);
    expect(posts(fils)[0]?.body?.['markup'], 'her amount, unchanged').toBe(1_500);
    expect(screen.shows('Ce produit a changé'), 'the notice leaves with the add').toBe(false);
    screen.unmount();
  });

  it('her commission moved, or the stock ran out: each is said, and no add leaves on that tap', async () => {
    const svc = service();
    const { screen, fils } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    svc.etat.offres[0]!.resellerCommission = 800;
    svc.etat.offres[0]!.available = 0;
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Ce produit a changé'));
    expect(screen.shows(`Votre commission : ${F('1 000')} avant, ${F('800')} maintenant.`), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Il est épuisé pour le moment.')).toBe(true);
    expect(screen.shows('Prix de base :'), 'an unchanged base is not named').toBe(false);
    expect(posts(fils)).toHaveLength(0);
    expect(screen.canPress('Retour aux produits'), 'her way back').toBe(true);
    await screen.press('Retour aux produits');
    expect(screen.shows('Pagne tissé')).toBe(true);
    screen.unmount();
  });

  it('a base that dropped under her amount: she is told to change it first, and the sheet refuses the old figure', async () => {
    const svc = service();
    const { screen } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    await ajouterMontant(screen, '2000');
    svc.etat.offres[0]!.basePrice = 4_000; // limit now 1 000
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Ce produit a changé'));
    expect(screen.shows('Ce montant dépasse la nouvelle limite. Changez-le d’abord.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Changer le montant ajouté');
    expect(screen.shows('C’est au-dessus de la limite. Baissez le montant.')).toBe(true);
    expect(screen.canPress('Appliquer ce montant')).toBe(false);
    screen.unmount();
  });

  it('the product left the list: the page says it is no longer offered, with the way back; nothing is sent', async () => {
    const svc = service();
    const { screen, fils } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    svc.etat.offres = svc.etat.offres.filter((o) => o.productVersionId !== PV_A);
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Ce produit n’est plus proposé.'));
    expect(screen.shows('Ce produit n’est plus proposé.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(posts(fils)).toHaveLength(0);
    await screen.press('Retour aux produits');
    expect(screen.shows('Pagne tissé')).toBe(true);
    expect(screen.shows('Bazin riche')).toBe(false);
    screen.unmount();
  });

  it('a new version with the same terms does not stop her; a re-read that fails does not either', async () => {
    const svc = service();
    const { screen, fils } = await surOpportunites(svc.routes);
    await screen.press('Bazin riche');
    svc.etat.offres[0]!.offerVersion = 'ov-2';
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Produit ajouté'));
    expect(screen.shows('Ce produit a changé')).toBe(false);
    expect(posts(fils)).toHaveLength(1);

    await screen.press('← Retour');
    await screen.press('Pagne tissé');
    svc.etat.lectureMorte = true;
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Produit ajouté'));
    expect(posts(fils), 'the add went on as before the re-read existed').toHaveLength(2);
    expect(posts(fils)[1]?.body?.['productVersionId']).toBe(PV_C);
    screen.unmount();
  });
});

/**
 * R4 SIZES (phase 10b, founder's card 2026-12-15 « Yes, add it ») — the views
 * that keep the app clear of Android's bars, walked with the controls inside
 * them. TREE FACTS ONLY: which view wraps which, and which edges it was ASKED
 * to keep. The double pads nothing, so nothing here says a button clears a bar
 * — that is his phone. What it proves is that the new views did not cost a
 * single control: every one inside them still mounts, presses and leads on.
 */
describe('R4 sizes — the safe views wrap the tabs, the pages and the sheets, and every control in them still works', () => {
  type Noeud = Screen['tree']['root'];
  const vuesSures = (screen: Screen): Noeud[] => screen.tree.root.findAll((n) => (n.type as unknown) === 'SafeAreaView');
  const racine = (screen: Screen): Noeud => vuesSures(screen)[0]!;
  const contient = (parent: Noeud, label: string): boolean =>
    parent.findAll((n) => typeof n.props?.['onPress'] === 'function' && texteDe(n).includes(label)).length > 0;

  it('on a hub the tabs sit in a bottom-edge view and the shell leaves that edge to them; a page with no tabs keeps it itself; the filters sheet is its own safe page', async () => {
    const svc = service();
    const { screen } = await surOpportunites(svc.routes);

    // A hub: the shell keeps top/left/right, the TAB BAR keeps the bottom.
    expect(racine(screen).props['edges']).toEqual(['top', 'left', 'right']);
    const barre = vuesSures(screen).filter((v) => JSON.stringify(v.props['edges']) === '["bottom"]');
    expect(barre.length, 'exactly one bottom-edge view: the tab bar').toBe(1);
    for (const onglet of ['Accueil', 'Opportunités', 'Boutique', 'Ventes', 'Profil']) {
      expect(contient(barre[0]!, onglet), `the « ${onglet} » tab lives in it`).toBe(true);
    }

    // A page with no tab bar: the shell takes the bottom edge back.
    await screen.press('Pagne tissé');
    expect(screen.canPress('Ajouter à ma boutique')).toBe(true);
    expect(racine(screen).props['edges']).toEqual(['top', 'left', 'right', 'bottom']);
    expect(vuesSures(screen).some((v) => JSON.stringify(v.props['edges']) === '["bottom"]'), 'no tab bar here').toBe(false);
    await screen.press('← Retour');
    expect(racine(screen).props['edges']).toEqual(['top', 'left', 'right']);

    // The filters sheet: its whole page is a safe view (every edge), and its
    // primary action inside it is still pressable and still closes the sheet.
    await screen.press('Filtres');
    const page = vuesSures(screen).find((v) => v.props['edges'] === undefined && v !== racine(screen) && texteDe(v).includes('Filtrer les produits'));
    expect(page, 'the sheet sits in its own safe page').toBeDefined();
    expect(contient(page!, 'Appliquer les filtres')).toBe(true);
    expect(contient(page!, 'Annuler')).toBe(true);
    await screen.press('Appliquer les filtres');
    expect(screen.shows('Filtrer les produits'), 'the sheet closed').toBe(false);
    // …and the tabs still lead on from the list behind it.
    await screen.press('Accueil');
    expect(screen.canPress('Opportunités')).toBe(true);
    screen.unmount();
  });
});
