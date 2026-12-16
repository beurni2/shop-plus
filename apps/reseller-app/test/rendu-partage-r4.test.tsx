import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactTestInstance } from 'react-test-renderer';
import { mountApp, wire, wiredEnv, type Route, type Wire } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { formatFcfa } from '../src/earnings';

/**
 * ═══ RENDU-RÉEL — MAKING HER SHOP KNOWN, REDESIGN-R4 PHASE 4 (R43 → R48), DRIVEN ═══
 *
 * Her shop's « Partager ma boutique » opens a page of its own (R43): her shop's
 * name and real link, ONE share, then a product to share (R44 → R45), her code
 * (R46) and her poster (R47). A sheet that cannot open says so on the page and
 * shows the same link to press and hold (R48). Each walk mounts the REAL App
 * and asks the four questions: did the tree survive the tap · is the act
 * present, pressable and wired · does an act that fails leave a way out · can
 * she reach the next step.
 *
 * CONTRACT-CERTIFIED to the storefront Worker, as `rendu-vitrine-r4` is:
 * `/supply-projections` answers `{ offers, diagnostic }` (a sold-out offer
 * stays at `available: 0`; one no longer offered is simply absent), `GET
 * /storefronts` a bare array of rows, `/storefronts/:id` the canon Storefront,
 * the by-pid economics read `listing-do.ts`'s answer, and a publish `{ status:
 * 'published' }`. Only `globalThis.fetch` and the native boundaries (Share,
 * Linking, AppState) are doubled; no app code is stubbed.
 *
 * NEVER CLAIMED: appearance — the double lays out nothing, so nothing here
 * says how big, where, or what colour.
 */

const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const CODE = 'BOUTIQUE-0001';
const NOM = 'Boutique test';
const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const PV_A = 'pv-bazin'; // in her shop, sold today, signed
const PV_B = 'pv-sac'; // in her shop, sold out
const PV_C = 'pv-pagne'; // in her shop, sold today, signed
const PV_D = 'pv-montre'; // in her shop, no longer offered
const PV_E = 'pv-chaussure'; // offered today, NOT in her shop
const NOMS: Record<string, string> = {
  [PV_A]: 'Bazin riche',
  [PV_B]: 'Sac en cuir',
  [PV_C]: 'Pagne tissé',
  [PV_D]: 'Montre classique',
  [PV_E]: 'Chaussures cuir',
};
const BASE = 10_000;
const LIEN_BOUTIQUE = `https://shop-plus.pages.dev/v/${SLUG}`;
const lienProduit = (pv: string): string => `https://shop-plus.pages.dev/s/${SLUG}?pid=${pv}`;

type Monde = {
  offres: Record<string, number>; // pid → available; absent = no longer offered
  curated: string[];
  enLigne: boolean;
  shop: boolean;
  /** The shop's `updatedAt` — the service's own clock, which the app's adopter compares. */
  maj: string;
  /** pid → the markup the service signed; absent = no listing (404). */
  signes: Record<string, number>;
  /** pids whose economics read fails (500) while listed here. */
  pannes: Set<string>;
  /** A pid whose read-back fails right after a re-sign (the unread-price state). */
  panneApresSignature: string | null;
  /** The publish write dies on the wire (the phone has no network for it). */
  publierMort: boolean;
  publies: Record<string, unknown>[];
};

function monde(init: Partial<Monde> & { offres: Record<string, number>; curated: string[] }): { routes: Route[]; m: Monde } {
  const m: Monde = {
    enLigne: true, shop: true, maj: '2026-12-14T08:00:00.000Z', pannes: new Set(), panneApresSignature: null,
    publierMort: false, publies: [],
    signes: Object.fromEntries(init.curated.map((pid) => [pid, 2_500])),
    ...init,
  };
  const boutique = () => ({
    id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: m.enLigne, curatedItems: [...m.curated], name: NOM,
    zone: 'Ouagadougou', category: 'mode', createdAt: '2026-12-14T08:00:00.000Z', updatedAt: m.maj,
    tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [],
    featuredItems: [], headerStyle: 'classique', productNotes: {},
  });
  const routes: Route[] = [
    (path) =>
      path === '/supply-projections'
        ? {
            status: 200,
            json: {
              offers: Object.entries(m.offres).map(([pv, available]) => ({
                productVersionId: pv, offerVersion: 'ov-1', basePrice: BASE, resellerCommission: 1_000,
                available, productName: NOMS[pv] ?? pv, assetRefs: [] as string[], category: 'mode',
              })),
              diagnostic: { status: 'ok', refusals: [] },
            } as never,
          }
        : null,
    (path) =>
      path === '/storefronts'
        ? { status: 200, json: (m.shop ? [{ id: SF_ID, slug: SLUG, name: NOM, discoverable: m.enLigne }] : []) as never }
        : null,
    (path) => {
      if (!/^\/storefronts\/[^/]+$/.test(path)) return null;
      return m.shop ? { status: 200, json: boutique() as never } : { status: 404, json: { error: 'not_found' } };
    },
    (path) => {
      if (!/^\/listings\/by-pid\/[^/]+\/[^/]+\/economics$/.test(path)) return null;
      const pid = path.split('/')[4] ?? '';
      if (m.pannes.has(pid)) return { status: 500, json: { error: 'internal' } };
      const marge = m.signes[pid];
      if (marge === undefined) return { status: 404, json: { error: 'not_found' } };
      return {
        status: 200,
        json: {
          listing: { id: `lst-${SF_ID}-${pid}`, resellerId: 'RS', productVersionId: pid, offerVersion: 'ov-1', markup: marge, version: 1, variants: [], status: 'published' },
          storefrontId: SF_ID, publishCommandId: 'publish-x', customerPriceFcfa: BASE + marge, resellerCommission: 1_000,
        } as never,
      };
    },
    (path, body) => {
      if (path !== '/listings') return null;
      if (m.publierMort) throw new TypeError('Network request failed');
      m.publies.push(body ?? {});
      const pid = String(body?.['productVersionId'] ?? '');
      if (!m.curated.includes(pid)) m.curated.push(pid);
      m.signes[pid] = Number(body?.['markup']);
      if (m.panneApresSignature === pid) m.pannes.add(pid);
      return { status: 200, json: { status: 'published' } };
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
  await screen.press('Boutique');
  await laisser(screen, 10);
  return { screen, w };
}

/** Her shop → « Partager ma boutique » → R43. */
async function surPage(routes: Route[]): Promise<{ screen: Ecran; w: Wire }> {
  const { screen, w } = await surVitrine(routes);
  await screen.press('Partager ma boutique');
  await laisser(screen);
  expect(screen.shows('Faites connaître votre boutique'), `her shop's sharing page; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
  return { screen, w };
}

/** The double's records, fetched AFTER the mount: each walk resets the module graph. */
async function natifs() {
  return (await import('./doubles/react-native')) as unknown as {
    Share: { shared: { message?: string }[]; share: (c: Record<string, unknown>) => Promise<{ action: string }> };
    Linking: { opened: string[] };
    AppState: { simuler: (etat: string) => void };
  };
}

/** Where `a` is read before `b` on the screen — a page's order is one of its claims. */
function avant(screen: Ecran, a: string, b: string): boolean {
  const tx = screen.texts();
  const ia = tx.findIndex((x) => x.includes(a));
  const ib = tx.findIndex((x) => x.includes(b));
  return ia >= 0 && ib >= 0 && ia < ib;
}

const texteDe = (n: ReactTestInstance): string =>
  n.children.map((c) => (typeof c === 'string' ? c : texteDe(c))).join('');

/** The controls of R44's list — one per product row, named « Choisir {nom} ». */
function lignes(screen: Ecran): ReactTestInstance[] {
  return screen.tree.root.findAll(
    (n) => typeof n.type === 'string' && typeof n.props['onPress'] === 'function' && String(n.props['accessibilityLabel'] ?? '').startsWith('Choisir '),
  );
}

/** What one row says, text node by text node. */
function ligne(screen: Ecran, nom: string): string {
  const l = lignes(screen).filter((n) => n.props['accessibilityLabel'] === `Choisir ${nom}`);
  expect(l, `one row for « ${nom} »`).toHaveLength(1);
  return l[0]!.findAllByType('Text' as never).map(texteDe).join(' | ');
}

const appelsPrix = (w: Wire, pid: string): number =>
  w.calls.filter((c) => c.path === `/listings/by-pid/${SF_ID}/${pid}/economics`).length;

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

describe('R43 — « Faites connaître votre boutique »: her shop, its link, one share', () => {
  it('reached from her shop with no product chosen; name and online mark, her link, then the share; the sheet gets her shop’s link and message only', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surVitrine(routes);
    const { Share } = await natifs();

    const partages = Share.shared.length;
    await screen.press('Partager ma boutique');
    await laisser(screen);
    expect(Share.shared.length, 'her shop opens the page, not the sheet').toBe(partages);
    expect(screen.shows('Faites connaître votre boutique')).toBe(true);
    expect(screen.shows('Bazin riche'), 'no product is asked for on this page').toBe(false);

    // Content order: her shop's name with its online mark → « Lien de boutique » → the link → the acts.
    expect(avant(screen, NOM, 'En ligne'), JSON.stringify(screen.texts())).toBe(true);
    expect(avant(screen, 'En ligne', 'Lien de boutique')).toBe(true);
    expect(avant(screen, 'Lien de boutique', LIEN_BOUTIQUE)).toBe(true);
    expect(avant(screen, LIEN_BOUTIQUE, 'Partager ma boutique')).toBe(true);
    expect(avant(screen, 'Partager ma boutique', 'Partager un produit')).toBe(true);
    expect(avant(screen, 'Partager un produit', 'Mon code QR')).toBe(true);
    expect(avant(screen, 'Mon code QR', 'Imprimer mon affiche')).toBe(true);
    for (const jamais of ['Copier le lien', 'Lien copié', 'Envoyé']) {
      expect(screen.shows(jamais), `« ${jamais} » is on the page`).toBe(false);
    }

    await screen.press('Partager ma boutique');
    expect(Share.shared.length, 'the share sheet opened').toBe(partages + 1);
    expect(Share.shared[Share.shared.length - 1]?.message, 'her shop’s message and link, nothing else').toBe(
      `Ma boutique sur Shop+ : ${LIEN_BOUTIQUE}`,
    );
    expect(screen.shows('Faites connaître votre boutique'), 'the tree survived the share').toBe(true);
    expect(screen.shows('Envoyé'), 'a sheet that opened proves no delivery').toBe(false);
    screen.unmount();
  });

  it('no shop yet, or not online: her shop offers no road to a share at all', async () => {
    const pasCreee = monde({ offres: { [PV_A]: 5 }, curated: [], shop: false });
    const a = await surVitrine(pasCreee.routes);
    expect(a.screen.canPress('Partager ma boutique'), 'no shop: nothing to share').toBe(false);
    a.screen.unmount();

    vi.resetModules();
    const horsLigne = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], enLigne: false });
    const b = await surVitrine(horsLigne.routes);
    expect(b.screen.shows('Pas en ligne'), JSON.stringify(b.screen.texts())).toBe(true);
    expect(b.screen.canPress('Partager ma boutique'), 'an offline shop’s link shows a cliente nothing').toBe(false);
    b.screen.unmount();
  });

  it('her shop goes offline while she is on the page: the freshest read says so, and the share, the code and the poster go', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5, [PV_C]: 5 }, curated: [PV_A] });
    const w = wire(routes);
    const screen = await mountApp();
    const { Share, AppState } = await natifs();

    // An add kept on her phone (no network for it) — the replay that later
    // re-reads her shop is the app's own road, not a test lever.
    await screen.press('Opportunités');
    await laisser(screen);
    await screen.press('Pagne tissé');
    await laisser(screen);
    m.publierMort = true;
    await screen.press('Ajouter à ma boutique');
    await laisser(screen);
    expect(screen.shows('Ajout en attente'), JSON.stringify(screen.texts())).toBe(true);
    await screen.press('Voir dans ma boutique');
    await laisser(screen, 10);
    await screen.press('Partager ma boutique');
    await laisser(screen);
    expect(screen.canPress('Partager ma boutique'), 'online when she arrived').toBe(true);

    // Meanwhile her shop was taken offline; the network returns; the app comes back to the front.
    m.publierMort = false;
    m.enLigne = false;
    m.maj = '2026-12-14T09:00:00.000Z';
    const avantRejeu = w.calls.length;
    await act(async () => {
      AppState.simuler('active');
    });
    await laisser(screen, 12);
    const apres = w.calls.slice(avantRejeu);
    expect(apres.some((c) => c.path === '/listings' && c.method === 'POST'), 'the kept add was sent').toBe(true);
    expect(apres.some((c) => c.path === `/storefronts/${SF_ID}`), 'her shop was read again').toBe(true);

    expect(screen.shows('Faites connaître votre boutique'), 'she is still on the page').toBe(true);
    expect(screen.shows('Votre boutique n’est pas en ligne'), JSON.stringify(screen.texts())).toBe(true);
    const partages = Share.shared.length;
    for (const parti of ['Partager ma boutique', 'Partager un produit', 'Mon code QR', 'Imprimer mon affiche']) {
      expect(screen.canPress(parti), `« ${parti} » is still offered for an offline shop`).toBe(false);
    }
    expect(screen.shows(LIEN_BOUTIQUE), 'no link for a shop no cliente can open').toBe(false);
    expect(Share.shared.length).toBe(partages);
    // and a way out: « Retour » brings her to her shop.
    await screen.press('Retour');
    await laisser(screen);
    expect(screen.shows('Pas en ligne'), JSON.stringify(screen.texts())).toBe(true);
    screen.unmount();
  });
});

describe('R44 — « Quel produit partager ? »: only what she can share today', () => {
  it('lists her shop’s products sold today with nothing waiting; her client price only once read; a tap opens THAT product and reads its price', async () => {
    const { routes, m } = monde({
      offres: { [PV_A]: 5, [PV_B]: 0, [PV_C]: 5, [PV_E]: 5 },
      curated: [PV_A, PV_B, PV_C, PV_D],
      signes: { [PV_A]: 2_500, [PV_B]: 2_500, [PV_C]: 1_500, [PV_D]: 2_500 },
      // her Pagne's signed price has not been read yet (the reads failed)
      pannes: new Set([PV_C]),
    });
    const { screen, w } = await surPage(routes);
    await screen.press('Partager un produit');
    expect(screen.shows('Quel produit partager ?')).toBe(true);
    expect(screen.shows('Produits en ligne')).toBe(true);

    const noms = lignes(screen).map((n) => String(n.props['accessibilityLabel']));
    expect(noms, 'sold out, no longer offered and not in her shop are not offered').toEqual(['Choisir Bazin riche', 'Choisir Pagne tissé']);
    expect(ligne(screen, 'Bazin riche'), 'her signed client price').toContain(`Prix : ${formatFcfa(BASE + 2_500)}`);
    expect(ligne(screen, 'Pagne tissé'), 'no figure before her price is read').not.toMatch(/FCFA/);

    // The service answers now; her tap reads the price again before she shares it.
    m.pannes.delete(PV_C);
    const lus = appelsPrix(w, PV_C);
    await screen.press('Choisir Pagne tissé');
    await laisser(screen);
    expect(appelsPrix(w, PV_C), 'the tap read its signed price').toBeGreaterThan(lus);
    expect(screen.shows('Quel produit partager ?'), 'the sheet closed').toBe(false);
    const page = screen.texts().join(' | ');
    expect(page, 'THAT product').toContain('Pagne tissé');
    expect(page).not.toContain('Bazin riche');
    expect(page, 'its price, as just read').toContain(`Prix actuel | ${formatFcfa(BASE + 1_500)}`);
    expect(page).toContain(lienProduit(PV_C));
    expect(screen.canPress('Partager le lien du produit')).toBe(true);

    // Back on her shop's page, the other product opens its own page.
    await screen.press('Retour');
    await laisser(screen);
    expect(screen.shows('Faites connaître votre boutique')).toBe(true);
    await screen.press('Partager un produit');
    await screen.press('Choisir Bazin riche');
    await laisser(screen);
    expect(screen.texts().join(' | ')).toContain(`Prix actuel | ${formatFcfa(BASE + 2_500)}`);
    expect(screen.shows(lienProduit(PV_A))).toBe(true);
    screen.unmount();
  });

  it('nothing she can share today: one honest line and the way to add a product; « Retour » closes the sheet', async () => {
    const { routes } = monde({ offres: { [PV_A]: 0 }, curated: [PV_A] });
    const { screen } = await surPage(routes);
    await screen.press('Partager un produit');
    expect(screen.shows('Aucun produit prêt à partager pour le moment.')).toBe(true);
    expect(lignes(screen), 'a sold-out product is not offered').toHaveLength(0);

    // The page's own « ← Retour » renders first; the sheet's « Retour » is the second.
    await screen.press('Retour', 1);
    expect(screen.shows('Quel produit partager ?'), 'the sheet closed').toBe(false);
    expect(screen.shows('Faites connaître votre boutique'), 'she is still on her shop’s page').toBe(true);

    await screen.press('Partager un produit');
    await screen.press('Ajouter un produit');
    await laisser(screen);
    expect(screen.shows('Les opportunités'), 'she reached the products she can add').toBe(true);
    screen.unmount();
  });
});

describe('R45 — « Partager ce produit »: her price and her link go out, her gain stays', () => {
  it('in order; the message carries the name, her client price, today’s date and the link — never her gain', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surVitrine(routes);
    const { Share } = await natifs();
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);
    await screen.press('Partager ce produit');
    await laisser(screen);

    const lien = lienProduit(PV_A);
    expect(avant(screen, 'Bazin riche', 'Prix actuel'), JSON.stringify(screen.texts())).toBe(true);
    expect(avant(screen, 'Prix actuel', 'Lien produit')).toBe(true);
    expect(avant(screen, 'Lien produit', lien)).toBe(true);
    expect(avant(screen, lien, 'Votre gain net sur ce produit')).toBe(true);
    expect(avant(screen, 'Votre gain net sur ce produit', 'Partager le lien du produit')).toBe(true);
    expect(screen.shows('Pour vous seulement'), 'the gain line says it is hers alone').toBe(true);
    for (const parti of [LIEN_BOUTIQUE, 'Mon code QR', 'Imprimer', 'Partager ma boutique']) {
      expect(screen.shows(parti), `« ${parti} » belongs to her shop's pages now`).toBe(false);
    }

    const lu = screen.texts().join(' | ');
    const gain = /Votre gain net sur ce produit : ([^.]+)\./.exec(lu)?.[1];
    expect(gain, `her gain line: ${lu}`).toBeDefined();
    const prix = formatFcfa(BASE + 2_500);
    expect(prix, 'fixture: the gain must not hide inside the price, or the leak check is blind').not.toContain(gain!);

    await screen.press('Partager le lien du produit');
    const message = Share.shared[Share.shared.length - 1]?.message ?? '';
    const { frenchDate } = await import('../src/share/hub');
    expect(message).toContain('Bazin riche');
    expect(message, 'her client price').toContain(`Prix : ${prix}`);
    expect(message, 'today’s date').toContain(`au ${frenchDate(new Date().toISOString())}`);
    expect(message).toContain(lien);
    expect(message, 'her gain left the phone').not.toContain(gain!);
    expect(message, 'the supplier’s base left the phone').not.toContain(formatFcfa(BASE));
    expect(message).not.toMatch(/gain|commission|marge/i);
    expect(screen.shows('Partager ce produit'), 'the tree survived the share').toBe(true);
    screen.unmount();
  });

  it('her new price is not read back yet: R44 shows no figure, and the page and the message carry none', async () => {
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    await expoAccessCodeStore().write(SESSION);
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], signes: { [PV_A]: 2_000 } });
    m.panneApresSignature = PV_A;
    const { screen } = await surVitrine(routes);
    const { Share } = await natifs();
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);
    await screen.press('Changer le montant ajouté');
    await screen.type('2400', 'Vous ajoutez, en FCFA');
    await screen.press('Appliquer ce montant');
    await laisser(screen);
    expect(m.signes[PV_A], 'the service signed the new amount').toBe(2_400);

    await screen.press('Retour');
    await laisser(screen, 10);
    await screen.press('Partager ma boutique');
    await laisser(screen);
    await screen.press('Partager un produit');
    expect(ligne(screen, 'Bazin riche'), 'no figure while her price waits to be read').not.toMatch(/FCFA/);
    await screen.press('Choisir Bazin riche');
    await laisser(screen);

    const page = screen.texts().join(' | ');
    expect(page).toContain('Prix actuel | Nouveau prix envoyé. Rouvrez « Boutique » pour le voir.');
    expect(page, 'no figure anywhere on the page').not.toMatch(/\d FCFA/);
    await screen.press('Partager le lien du produit');
    expect(Share.shared[Share.shared.length - 1]?.message, 'the product and her link, no price').toBe(
      `Regardez « Bazin riche » dans ma boutique : ${lienProduit(PV_A)}`,
    );
    screen.unmount();
  });
});

describe('R46 — « Mon code boutique »: the code she can say, her QR, her link', () => {
  it('shows the spoken code, the QR of her real link and the link; shares the code and the link only; leads to her poster', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surPage(routes);
    const { Share } = await natifs();
    await screen.press('Mon code QR');
    await laisser(screen);

    expect(screen.shows('Mon code boutique')).toBe(true);
    expect(avant(screen, CODE, 'Lien public'), JSON.stringify(screen.texts())).toBe(true);
    expect(avant(screen, 'Lien public', LIEN_BOUTIQUE)).toBe(true);
    const { QrCode } = await import('../src/qr/QrCode');
    const qrs = screen.tree.root.findAllByType(QrCode);
    expect(qrs, 'one QR').toHaveLength(1);
    expect(qrs[0]!.props['url'], 'the QR carries her real link').toBe(LIEN_BOUTIQUE);

    await screen.press('Partager le code boutique');
    expect(Share.shared[Share.shared.length - 1]?.message, 'her link and her code, nothing else').toBe(
      `Ma boutique sur Shop+ : ${LIEN_BOUTIQUE}. Son code : ${CODE}.`,
    );

    await screen.press('Imprimer mon affiche');
    await laisser(screen);
    expect(screen.shows('L’affiche s’ouvre dans le navigateur.'), 'she reached her poster').toBe(true);
    screen.unmount();
  });
});

describe('R47 — « Mon affiche Shop+ »: the existing poster, opened to print', () => {
  it('her name, her QR and code, the browser line; « Imprimer l’affiche » opens her real poster page', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surPage(routes);
    const { Linking, Share } = await natifs();
    await screen.press('Imprimer mon affiche');
    await laisser(screen);

    expect(screen.shows('Mon affiche Shop+')).toBe(true);
    expect(avant(screen, NOM, `Pas de scan ? Le code suffit — ${CODE}.`), JSON.stringify(screen.texts())).toBe(true);
    expect(avant(screen, `Le code suffit — ${CODE}.`, 'L’affiche s’ouvre dans le navigateur.')).toBe(true);
    const { QrCode } = await import('../src/qr/QrCode');
    expect(screen.tree.root.findAllByType(QrCode).map((q) => q.props['url'])).toEqual([LIEN_BOUTIQUE]);

    const partages = Share.shared.length;
    const ouverts = Linking.opened.length;
    await screen.press('Imprimer l’affiche');
    expect(Linking.opened.length, 'the poster page opened').toBe(ouverts + 1);
    expect(Linking.opened[Linking.opened.length - 1]).toBe(`${LIEN_BOUTIQUE}?affiche=qr`);
    expect(Share.shared.length, 'printing is not sharing').toBe(partages);
    expect(screen.shows('Mon affiche Shop+'), 'the tree survived').toBe(true);
    screen.unmount();
  });
});

describe('Review fixes — no figure it cannot vouch for, no share into a closed shop, no silent poster', () => {
  it('her signed price is never read on this phone (the read keeps failing): R44 shows no figure, R45 shows none and its message carries none — never the supplier’s base price', async () => {
    const { routes, m } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    m.pannes.add(PV_A);
    const { screen } = await surPage(routes);
    const { Share } = await natifs();
    await screen.press('Partager un produit');
    await laisser(screen);
    expect(screen.shows('Bazin riche'), 'CONTROL — the product is offered').toBe(true);
    expect(screen.shows(formatFcfa(BASE)), 'R44: no base price on the row').toBe(false);
    await screen.press('Choisir Bazin riche');
    await laisser(screen);
    expect(screen.shows('Partager le lien du produit'), 'CONTROL — on R45').toBe(true);
    const lu = screen.texts().join(' | ');
    expect(lu, 'R45: no base price').not.toContain(formatFcfa(BASE));
    expect(lu, 'R45: no client price either').not.toContain(formatFcfa(BASE + 2_500));
    await screen.press('Partager le lien du produit');
    await laisser(screen);
    expect(Share.shared[Share.shared.length - 1]?.message, 'the product and her link, no figure').toBe(
      `Regardez « Bazin riche » dans ma boutique : ${lienProduit(PV_A)}`,
    );
    screen.unmount();
  });

  it('her shop is not online: her product’s « Partager ce produit » page says so and offers no share', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A], enLigne: false });
    const { screen } = await surVitrine(routes);
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);
    expect(screen.canPress('Partager ce produit'), `CONTROL — the product page offers it: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Partager ce produit');
    await laisser(screen);
    expect(screen.shows('Votre boutique n’est pas en ligne'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.canPress('Partager le lien du produit'), 'no share into a closed shop').toBe(false);
    expect(screen.shows(lienProduit(PV_A))).toBe(false);
    screen.unmount();
  });

  // PIN EVOLVED (R4-SUITE): this walk pinned « Lecture en cours… »
  // after the read had already FAILED, with no way to ask again. A failed read
  // now says so and offers « Réessayer »; « Lecture en cours… » is for a read
  // that is really on its way.
  it('her products’ supply could not be read: the sheet says so and asks again on her press, never « Aucun produit » nor a reading that never ends', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    let panne = true;
    const enPanne: Route = (path) => (panne && path === '/supply-projections' ? { status: 500, json: { error: 'internal' } as never } : null);
    const { screen, w } = await surPage([enPanne, ...routes]);
    await screen.press('Partager un produit');
    await laisser(screen);
    expect(screen.shows('Quel produit partager ?'), 'CONTROL — the sheet is open').toBe(true);
    expect(screen.shows('1 produit n’a pas pu être lu. Réessayez.'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.shows('Lecture en cours…'), 'no reading is on its way').toBe(false);
    expect(screen.shows('Aucun produit prêt à partager pour le moment.')).toBe(false);
    // The supply answers again; her press reads it and the product is offered.
    panne = false;
    const lectures = w.calls.filter((c) => c.path === '/supply-projections').length;
    await screen.press('Réessayer');
    await laisser(screen, 10);
    expect(w.calls.filter((c) => c.path === '/supply-projections').length, 'her press asked again').toBeGreaterThan(lectures);
    expect(screen.shows('Quel produit partager ?'), 'the sheet stays open').toBe(true);
    expect(lignes(screen).map((n) => String(n.props['accessibilityLabel']))).toEqual(['Choisir Bazin riche']);
    screen.unmount();
  });

  it('R47 — the browser does not open: the page says so and shows the poster’s own link to press and hold', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surPage(routes);
    const n = (await natifs()) as unknown as { Linking: { opened: string[]; openURL: (u: string) => Promise<void> } };
    n.Linking.openURL = async () => {
      throw new Error('No browser on this phone');
    };
    await screen.press('Imprimer mon affiche');
    await laisser(screen);
    expect(screen.shows('Le navigateur ne s’est pas ouvert'), 'nothing before she tries').toBe(false);
    await screen.press('Imprimer l’affiche');
    await laisser(screen);
    expect(screen.shows('Le navigateur ne s’est pas ouvert'), JSON.stringify(screen.texts())).toBe(true);
    const liens = screen.tree.root.findAllByType('Text' as never).filter((x) => x.props['selectable'] === true).map(texteDe);
    expect(liens, 'the poster link, selectable').toHaveLength(1);
    expect(liens[0]).toContain(SLUG);
    expect(screen.texts().join(' | ')).not.toMatch(/Envoyé|copié/i);
    expect(screen.canPress('Imprimer l’affiche'), 'she can try again').toBe(true);
    screen.unmount();
  });
});

describe('R48 — the sheet cannot open: the page says so and shows the same link', () => {
  /** The selectable link texts on screen — React Native's own press-and-hold copy. */
  const liensSelectionnables = (screen: Ecran): string[] =>
    screen.tree.root
      .findAllByType('Text' as never)
      .filter((n) => n.props['selectable'] === true)
      .map(texteDe);

  it('on her shop’s page, her code page and a product page: the line, the same real link to press and hold, never « Envoyé » or « copié »', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surPage(routes);
    const { Share } = await natifs();
    Share.share = async () => {
      throw new Error('Share is not available on this phone');
    };
    const sansCopie = (): void => {
      const lu = screen.texts().join(' | ');
      expect(lu).not.toMatch(/Envoyé/);
      expect(lu).not.toMatch(/copié/i);
    };

    expect(screen.shows('Le partage direct n’est pas disponible'), 'nothing before she tries').toBe(false);
    await screen.press('Partager ma boutique');
    await laisser(screen);
    expect(screen.shows('Le partage direct n’est pas disponible'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.shows('Appuyez longtemps sur le lien pour le copier')).toBe(true);
    expect(liensSelectionnables(screen), 'her shop link, selectable').toEqual([LIEN_BOUTIQUE]);
    sansCopie();
    expect(screen.canPress('Partager ma boutique'), 'she can try again').toBe(true);

    await screen.press('Mon code QR');
    await laisser(screen);
    expect(screen.shows('Le partage direct n’est pas disponible'), 'another page starts clean').toBe(false);
    await screen.press('Partager le code boutique');
    await laisser(screen);
    expect(screen.shows('Le partage direct n’est pas disponible')).toBe(true);
    expect(liensSelectionnables(screen)).toEqual([LIEN_BOUTIQUE]);
    sansCopie();

    await screen.press('Retour');
    await laisser(screen);
    await screen.press('Partager un produit');
    await screen.press('Choisir Bazin riche');
    await laisser(screen);
    expect(screen.shows('Le partage direct n’est pas disponible')).toBe(false);
    await screen.press('Partager le lien du produit');
    await laisser(screen);
    expect(screen.shows('Le partage direct n’est pas disponible')).toBe(true);
    expect(liensSelectionnables(screen), 'the product link, selectable').toEqual([lienProduit(PV_A)]);
    sansCopie();
    screen.unmount();
  });

  it('on the accueil too: « Partager ma boutique » that cannot open shows the line and her shop link under it; leaving forgets it', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const w = wire(routes);
    const screen = await mountApp();
    await laisser(screen, 10);
    expect(screen.canPress('Partager ma boutique'), `the accueil's share; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    const { Share } = await natifs();
    Share.share = async () => {
      throw new Error('Share is not available on this phone');
    };
    await screen.press('Partager ma boutique');
    await laisser(screen);
    expect(screen.shows('Le partage direct n’est pas disponible'), JSON.stringify(screen.texts())).toBe(true);
    expect(liensSelectionnables(screen), 'her shop link, selectable').toEqual([LIEN_BOUTIQUE]);
    expect(screen.texts().join(' | ')).not.toMatch(/Envoyé|copié/i);
    expect(screen.canPress('Partager ma boutique'), 'she can try again').toBe(true);
    await screen.press('Boutique');
    await laisser(screen);
    expect(screen.shows('Le partage direct n’est pas disponible'), 'another page starts clean').toBe(false);
    void w;
    screen.unmount();
  });

  it('a sheet she closes is no failure: nothing is shown', async () => {
    const { routes } = monde({ offres: { [PV_A]: 5 }, curated: [PV_A] });
    const { screen } = await surPage(routes);
    const { Share } = await natifs();
    Share.share = async (c) => {
      Share.shared.push(c as { message?: string });
      return { action: 'dismissedAction' };
    };
    await screen.press('Partager ma boutique');
    await laisser(screen);
    expect(Share.shared.length, 'the sheet was asked').toBeGreaterThan(0);
    expect(screen.shows('Le partage direct n’est pas disponible')).toBe(false);
    expect(screen.texts().join(' | ')).not.toMatch(/Envoyé|copié/i);
    expect(screen.canPress('Partager ma boutique')).toBe(true);
    screen.unmount();
  });
});
