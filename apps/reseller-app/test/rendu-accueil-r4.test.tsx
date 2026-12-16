import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatFcfa } from '../src/earnings';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { installAnimationFrame } from './doubles/animation-frame';
import { porteContester, porteVentes, type Livre } from './contestation-du-worker';

// PIN EVOLVED (REDESIGN-R4 phase 5a, R49/R53): the « Gains » tab is « Ventes »; « Mes gains » is the switch on its screen.
/**
 * ═══ RENDU-RÉEL — REDESIGN-R4 phase 2a: her home, three ways ═══
 *
 * The R4 pack's R08 « Bienvenue dans Shop+ », R09 « Bonjour, … » and R10
 * « Actualisons votre activité », driven on the mounted App (only `fetch`
 * faked, native stores doubled, no app code stubbed):
 *   · R08 — her first day (no product in her shop and a sales read that
 *     ANSWERED with nothing): what to do first, no money card, no invented
 *     sale; « Préparer ma boutique » opens her first-shop list (R07) and
 *     « Explorer les produits » the grid. An UNKNOWN read is never a first day.
 *   · R09 — her daily home: her name, her shop as it is, « Partager ma
 *     boutique » with no product to pick (her shop's own link), her sales to
 *     follow (net first), then her gains with the time they were read.
 *   · R10 — her own refresh: after a good read, a failed refresh keeps every
 *     figure on screen and says « Certaines données manquent » with the time
 *     they were read; the next refresh brings fresh ones. A first read the
 *     network lost offers the same refresh, never a zero.
 *
 * CONTRACT-CERTIFIED to `storefront-service` (same shapes as rendu-net-first
 * and rendu-ventes-porte): `/reseller/session` her compte; `/reseller/ventes`
 * `{ ok, ventes, incomplet }` or a 5xx when the book is down; the by-id shop
 * read the canon Storefront or a 404 before she has one.
 *
 * WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const COMPTE = { accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } as const;
const PV = 'pv-sac';
const SF = 'sf-7777';
const SLUG = 'boutique-7777';
const NOM = 'Chez Awa';
const NET = 2_000;
const VENTE = {
  state: 'confirmed', createdAt: '2026-12-13T09:00:00.000Z', productVersionId: PV, zoneTo: 'Ouagadougou',
  orderId: 'ord-r4-0001', resellerNet: NET,
};

const PREMIER_JOUR = 'Bienvenue dans Shop+';
const MANQUE = 'Certaines données manquent';
const ACTUALISER = 'Actualiser mon activité';
const LU_A = /^Mis à jour à \d{1,2} h \d{2}\.$/;
const MANQUE_A = /^Voici les derniers chiffres connus, lus à \d{1,2} h \d{2}\.$/;

function storefront(produits: readonly string[]) {
  return {
    id: SF, resellerId: 'rs-7777', slug: SLUG, discoverable: true, curatedItems: [...produits],
    name: NOM, zone: 'Ouagadougou', category: 'mode',
    createdAt: '2026-12-13T08:00:00.000Z', updatedAt: '2026-12-13T08:00:00.000Z',
    tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
    sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  };
}

/** The world, with switches the walk can turn: her shop (none, empty, with a
 *  product) and her sales book (down, or up with these rows). */
interface Monde {
  boutique: 'aucune' | 'vide' | 'avec_produit';
  livreDebout: boolean;
  ventes: readonly unknown[];
  /** Her session was ended on the book (revoked, expired): every read is 401. */
  sessionMorte?: boolean;
  /** The book could not read all her sales (R4-SUITE). */
  incomplet?: boolean;
}

function routes(m: Monde): Route[] {
  return [
    (path) =>
      path === '/supply-projections'
        ? {
            status: 200,
            json: {
              offers: [{ productVersionId: PV, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000, available: 5, productName: 'Sac en cuir', assetRefs: [], category: 'mode' }],
              diagnostic: { status: 'ok', refusals: [] },
            },
          }
        : null,
    (path) =>
      path === '/reseller/session'
        ? m.sessionMorte === true
          ? { status: 401, json: { ok: false, reason: 'no_session' } }
          : { status: 200, json: { ok: true, ...COMPTE } }
        : null,
    (path) =>
      path === '/storefronts'
        ? { status: 200, json: (m.boutique === 'aucune' ? [] : [{ id: SF, slug: SLUG, name: NOM, discoverable: true }]) as never }
        : null,
    (path) => {
      if (!/^\/storefronts\/[^/]+$/.test(path)) return null;
      if (m.boutique === 'aucune') return { status: 404, json: { error: 'not_found' } };
      return { status: 200, json: storefront(m.boutique === 'avec_produit' ? [PV] : []) as never };
    },
    (path) =>
      /^\/listings\/by-pid\/[^/]+\/[^/]+\/economics$/.test(path)
        ? { status: 200, json: { listing: { id: `lst-${SF}-${PV}`, productVersionId: PV, markup: 1_000, version: 1, status: 'published' }, customerPriceFcfa: 11_000, resellerCommission: 1_000 } }
        : null,
    (path) =>
      path === '/reseller/ventes'
        ? m.sessionMorte === true
          ? { status: 401, json: { error: 'unauthorized' } }
          : m.livreDebout
          ? { status: 200, json: { ok: true, ventes: m.ventes, incomplet: m.incomplet === true } as never }
          : { status: 503, json: { ok: false, reason: 'down' } }
        : null,
  ];
}

/** An admitted phone: her compte and session on disk, her shop id 7777.
 *  `depart`: the first-shop record her admission on this phone wrote. */
async function seedAdmise(depart = false): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(COMPTE));
  await expoAccessCodeStore().write(SESSION);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7777' }));
  if (depart) {
    await expoAccessCodeStore('premiere-boutique.v1.txt').write(JSON.stringify({ accountId: COMPTE.accountId, partage: false, masque: false }));
  }
}

async function attendre(screen: Screen, ok: () => boolean, quoi: string, n = 25): Promise<void> {
  for (let i = 0; i < n && !ok(); i += 1) await screen.settle();
  expect(ok(), `${quoi}; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
}

const lecturesVentes = (fils: { calls: { path: string }[] }): number => fils.calls.filter((c) => c.path === '/reseller/ventes').length;
const montre = (screen: Screen, motif: RegExp): boolean => screen.texts().some((x) => motif.test(x));

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
});

describe('R08 — her first day says what to do first, and invents nothing', () => {
  it('no shop and no sale: three cards in the pack order, no money card, no figure; « Préparer ma boutique » opens her list and « Retour » comes home; « Explorer les produits » reaches the grid', async () => {
    await seedAdmise();
    const fils = wire(routes({ boutique: 'aucune', livreDebout: true, ventes: [] }));
    const screen = await mountApp();
    await attendre(screen, () => screen.shows(PREMIER_JOUR), 'her first-day home');
    const lu = screen.texts();
    const ordre = ['Ma boutique à préparer', 'Premiers produits', 'Comment vendre'].map((t) => lu.indexOf(t));
    expect(ordre.every((i) => i >= 0), `the three cards: ${JSON.stringify(lu)}`).toBe(true);
    expect([...ordre].sort((a, b) => a - b), 'in the pack order').toEqual(ordre);
    // No shop yet: the sentence points where the card's button goes (the
    // steps), not to another tab.
    expect(lu).toContain('Votre boutique n’est pas encore créée. Suivez les étapes, une à une.');
    expect(lu).not.toContain('Créez votre boutique : touchez « Boutique », en bas.');
    const tout = lu.join(' | ');
    expect(tout, 'no figure on a first day').not.toContain('FCFA');
    expect(tout, 'no money card').not.toContain('Mes gains');
    expect(tout, 'no sales card').not.toContain('Ventes à suivre');
    expect(lecturesVentes(fils), 'the first day was decided on a read that answered').toBeGreaterThan(0);

    await screen.press('Préparer ma boutique');
    await attendre(screen, () => screen.shows('Les étapes de votre boutique'), 'her first-shop list (R07)');
    await screen.press('Retour', 0);
    await attendre(screen, () => screen.shows(PREMIER_JOUR), 'back on her first-day home');

    await screen.press('Explorer les produits');
    await attendre(screen, () => screen.shows('Sac en cuir'), 'the product grid');
    screen.unmount();
  });

  it('a shop with no product yet: the card names HER shop, and the list says sharing is « À vérifier » when this phone holds no record of hers', async () => {
    await seedAdmise();
    wire(routes({ boutique: 'vide', livreDebout: true, ventes: [] }));
    const screen = await mountApp();
    await attendre(screen, () => screen.shows(`${NOM} attend ses premiers produits.`), 'her shop named on the first day');
    expect(screen.shows('Créez votre boutique : touchez « Boutique », en bas.')).toBe(false);
    await screen.press('Préparer ma boutique');
    await attendre(screen, () => screen.shows('Les étapes de votre boutique'), 'her first-shop list (R07)');
    expect(screen.texts().filter((x) => x === 'À vérifier'), 'only sharing is unknown here').toHaveLength(1);
    screen.unmount();
  });

  it('HISTORY IS NOT A FIRST DAY: no product, and her only sale is held (an empty list with its own line) → the daily home', async () => {
    await seedAdmise();
    const retenue = { ...VENTE, livree: true, lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: false } };
    wire(routes({ boutique: 'vide', livreDebout: true, ventes: [retenue] }));
    const screen = await mountApp();
    await attendre(screen, () => screen.shows('Ventes à suivre'), 'the daily home');
    expect(screen.shows(PREMIER_JOUR)).toBe(false);
    expect(screen.shows('Aucune vente en cours.'), 'the feed’s own sentence').toBe(true);
    screen.unmount();
  });

  it('UNKNOWN IS NOT A FIRST DAY: no product and the sales book down → the daily home with its refresh, never « Bienvenue » over sales she may have', async () => {
    await seedAdmise();
    const monde: Monde = { boutique: 'vide', livreDebout: false, ventes: [VENTE] };
    const fils = wire(routes(monde));
    const screen = await mountApp();
    await attendre(screen, () => screen.canPress(ACTUALISER), 'the refresh on a lost first read');
    expect(screen.shows(PREMIER_JOUR)).toBe(false);
    expect(screen.texts().join(' | '), 'a lost read is a sentence, never a figure').not.toContain('FCFA');
    // R10 on a first read: the book comes back, she asks, her sale arrives.
    monde.livreDebout = true;
    await screen.press(ACTUALISER);
    await attendre(screen, () => screen.shows(`+ ${formatFcfa(NET)} net`), 'her sale after the refresh');
    expect(lecturesVentes(fils)).toBe(2);
    expect(montre(screen, LU_A), 'the time her figures were read').toBe(true);
    expect(screen.shows(PREMIER_JOUR), 'a sale is never a first day').toBe(false);
    screen.unmount();
  });
});

describe('R09 — her daily home: her shop, her sales, then her gains', () => {
  it('her name, her shop as it is, her sale net first, her gain with its time; « Toutes mes ventes » opens the list', async () => {
    await seedAdmise();
    wire(routes({ boutique: 'avec_produit', livreDebout: true, ventes: [VENTE] }));
    const screen = await mountApp();
    await attendre(screen, () => screen.shows(`+ ${formatFcfa(NET)} net`), 'her sale on the home');
    const lu = screen.texts();
    expect(lu, 'her own name greets her').toContain('Bonjour, Awa Traoré.');
    expect(lu).toContain('Votre activité, au même endroit.');
    expect(lu).toContain(NOM);
    expect(lu, 'her shop says its real state').toContain('En ligne');
    expect(lu).toContain('Ouagadougou');
    // The pack's order: shop, then sales to follow, then gains.
    const i = (t: string) => lu.indexOf(t);
    expect(i(NOM)).toBeLessThan(i('Ventes à suivre'));
    expect(i('Ventes à suivre')).toBeLessThan(i('Mes gains'));
    // Her gain is in the gains card, from her real ladder, with its time.
    const apresGains = lu.slice(i('Mes gains'));
    expect(apresGains, 'her gain from the ladder').toContain(formatFcfa(NET));
    expect(montre(screen, LU_A), 'the time her figures were read').toBe(true);
    expect(screen.shows(PREMIER_JOUR)).toBe(false);
    expect(screen.shows(MANQUE)).toBe(false);

    await screen.press('Toutes mes ventes');
    await attendre(screen, () => screen.shows('La suite (route, livraison) arrive avec Séra.'), '« Mes ventes » opened');
    screen.unmount();
  });

  it('R4-SUITE — a read the book says is incomplete: her money card says so under her figures, as « Mes gains » does; a whole read says nothing', async () => {
    const INCOMPLET = "Nous n'avons pas pu tout lire. Cette liste n'est pas complète.";
    await seedAdmise();
    const monde: Monde = { boutique: 'avec_produit', livreDebout: true, ventes: [VENTE], incomplet: true };
    wire(routes(monde));
    const screen = await mountApp();
    await attendre(screen, () => screen.shows(`+ ${formatFcfa(NET)} net`), 'her sale on the home');
    const lu = screen.texts();
    const i = (t: string) => lu.indexOf(t);
    expect(i(INCOMPLET), JSON.stringify(lu)).toBeGreaterThan(i('Mes gains'));
    expect(lu.slice(i('Mes gains')), 'her figure stays').toContain(formatFcfa(NET));
    // Control: « Mes gains » says the same sentence.
    await screen.press('Ventes'); await screen.press('Mes gains');
    await attendre(screen, () => screen.shows(INCOMPLET) && !screen.shows('Ventes à suivre'), '« Mes gains » says it too');
    screen.unmount();

    resetFiles();
    vi.resetModules();
    wiredEnv();
    await seedAdmise();
    wire(routes({ ...monde, incomplet: false }));
    const entier = await mountApp();
    await attendre(entier, () => entier.shows(`+ ${formatFcfa(NET)} net`), 'her sale on the home');
    expect(entier.shows(INCOMPLET), 'a whole read says nothing').toBe(false);
    entier.unmount();
  });

  it('« Partager ma boutique »: the share sheet opens on her shop link, no product to pick, she stays home — and her first-shop list counts the share', async () => {
    await seedAdmise(true);
    wire(routes({ boutique: 'avec_produit', livreDebout: true, ventes: [VENTE] }));
    const screen = await mountApp();
    // The SAME module instance the mounted app holds (vi.resetModules above).
    const rn = (await import('react-native')) as unknown as { Share: { shared: { message?: string }[] } };
    rn.Share.shared.length = 0;
    await attendre(screen, () => screen.canPress('Partager ma boutique'), 'the share button on her shop card');
    // Before: her list has one step left (sharing), so the home offers it back.
    expect(screen.canPress('Reprendre'), 'the « Reprendre » card before she shares').toBe(true);
    expect(screen.shows('4 étapes sur 5')).toBe(true);
    await screen.press('Partager ma boutique');
    await screen.settle();
    expect(rn.Share.shared, 'one share sheet').toHaveLength(1);
    const message = String(rn.Share.shared[0]?.message ?? '');
    expect(message, 'her shop link, not a product link').toMatch(new RegExp(`/v/${SLUG}\\b`));
    expect(screen.shows('Bonjour, Awa Traoré.'), 'she stays on her home').toBe(true);
    // The intent is kept on this phone: her five steps are done, so the
    // « Reprendre » card leaves, and the record says she launched a share.
    expect(screen.canPress('Reprendre'), 'no step left to resume').toBe(false);
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    expect(JSON.parse((await expoAccessCodeStore('premiere-boutique.v1.txt').read()) ?? '{}')).toMatchObject({ partage: true });
    screen.unmount();
  });

  it('a shop that is closed to buyers has no share button: the closed card speaks first', async () => {
    await seedAdmise();
    const monde = routes({ boutique: 'avec_produit', livreDebout: true, ventes: [VENTE] });
    const ferme: Route[] = [
      (path) => (path === '/storefronts' ? { status: 200, json: [{ id: SF, slug: SLUG, name: NOM, discoverable: false }] as never } : null),
      (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: { ...storefront([PV]), discoverable: false } as never } : null),
      ...monde,
    ];
    wire(ferme);
    const screen = await mountApp();
    await attendre(screen, () => screen.shows('Votre boutique n’est pas en ligne'), 'the closed card');
    expect(screen.canPress('Partager ma boutique'), 'no share for a closed shop').toBe(false);
    expect(screen.shows('En ligne')).toBe(false);
    screen.unmount();
  });
});

describe('R10 — her refresh keeps what she knows', () => {
  it('a failed refresh keeps every figure and says what is missing, with the time; the next one brings fresh figures', async () => {
    await seedAdmise();
    const monde: Monde = { boutique: 'avec_produit', livreDebout: true, ventes: [VENTE] };
    const fils = wire(routes(monde));
    const screen = await mountApp();
    await attendre(screen, () => screen.shows(`+ ${formatFcfa(NET)} net`), 'her sale on the home');
    expect(screen.canPress(ACTUALISER), 'her refresh is offered once her sales were read').toBe(true);
    const chiffres = (): string[] => screen.texts().filter((x) => x.includes('FCFA'));
    const avant = chiffres();
    expect(avant, 'her figures before the refresh').toContain(formatFcfa(NET));

    // The book goes down; she asks for fresh figures.
    monde.livreDebout = false;
    await screen.press(ACTUALISER);
    await attendre(screen, () => screen.shows(MANQUE), 'the « missing » note');
    expect(lecturesVentes(fils)).toBe(2);
    expect(montre(screen, MANQUE_A), 'the time of the figures she still sees').toBe(true);
    expect(chiffres(), 'every figure she saw stayed, none turned into a zero').toEqual(avant);
    expect(screen.shows("Vos ventes n'ont pas pu être lues."), 'the quiet refresh never blanks the cards').toBe(false);
    expect(montre(screen, LU_A), 'the « updated » line steps aside for the note').toBe(false);

    // The book is back: a second refresh, a new sale arrives.
    monde.livreDebout = true;
    monde.ventes = [VENTE, { ...VENTE, orderId: 'ord-r4-0002', createdAt: '2026-12-14T09:00:00.000Z', resellerNet: 3_000 }];
    expect(screen.canPress(ACTUALISER), 'the refresh is still offered').toBe(true);
    await screen.press(ACTUALISER);
    await attendre(screen, () => screen.shows(`+ ${formatFcfa(3_000)} net`), 'the new sale after the refresh');
    expect(lecturesVentes(fils)).toBe(3);
    expect(screen.shows(MANQUE), 'fresh figures end the note').toBe(false);
    expect(montre(screen, LU_A)).toBe(true);
    screen.unmount();
  });

  it('a good read from ANOTHER road ends the note too: after a failed refresh, her contest on « Gains » re-reads her sales, and home no longer says anything is missing', async () => {
    const desinstaller = installAnimationFrame();
    try {
      await seedAdmise();
      const rn = await import('react-native');
      rn.AccessibilityInfo.isReduceMotionEnabled = async () => true;
      const livre: Livre = {
        ventes: [
          { orderId: 'ord-r4-0007', createdAt: '2026-12-13T09:00:00.000Z', resellerNet: 2_500, productVersionId: PV, decision: 'auto_void' },
          { orderId: 'ord-r4-0008', createdAt: '2026-12-13T08:00:00.000Z', resellerNet: 3_000, productVersionId: PV },
        ],
        appels: [],
      };
      const monde: Monde = { boutique: 'avec_produit', livreDebout: true, ventes: [] };
      const ventes = porteVentes(livre);
      wire([
        (path, body) => (path === '/reseller/ventes' && !monde.livreDebout ? { status: 503, json: { ok: false, reason: 'down' } } : ventes(path, body)),
        porteContester(livre),
        ...routes(monde),
      ]);
      const screen = await mountApp();
      await attendre(screen, () => screen.shows(`+ ${formatFcfa(3_000)} net`), 'her sale on the home');
      monde.livreDebout = false;
      await screen.press(ACTUALISER);
      await attendre(screen, () => screen.shows(MANQUE), 'the « missing » note');

      monde.livreDebout = true;
      await screen.press('Ventes'); await screen.press('Mes gains');
      // PIN EVOLVED (redesign R4 phase 5a, R54): « Contester » lives on the held sale's own page.
      await attendre(screen, () => screen.canPress('Voir pourquoi'), 'her held sale on « Mes gains »');
      await screen.press('Voir pourquoi');
      await attendre(screen, () => screen.canPress('Contester'), 'her held sale, its page');
      await screen.press('Contester');
      await screen.settle();
      await screen.type('Ma cliente a commandé avec mon téléphone.', 'Dites-nous en une phrase pourquoi cette vente est normale.');
      await screen.press('Envoyer');
      await attendre(screen, () => screen.shows('Contestation notée.'), 'her contest noted');
      expect(livre.appels).toHaveLength(1);

      // PIN EVOLVED (redesign R4 phase 5a, R54): the held sale's page has no dock; « Retour » leads back to « Mes gains ».
      await screen.press('Retour');
      await screen.press('Accueil');
      await attendre(screen, () => montre(screen, LU_A), 'the « updated » line is back');
      expect(screen.shows(MANQUE), 'fresh figures from any road end the note').toBe(false);
      screen.unmount();
    } finally {
      desinstaller();
    }
  }, 20_000);

  it('a refresh her book REFUSES is not « missing data »: the session question is asked, and a session that ended takes her to the entrance with its sentence', async () => {
    await seedAdmise();
    const monde: Monde = { boutique: 'avec_produit', livreDebout: true, ventes: [VENTE] };
    const fils = wire(routes(monde));
    const screen = await mountApp();
    await attendre(screen, () => screen.shows(`+ ${formatFcfa(NET)} net`), 'her sale on the home');
    const questions = (): number => fils.calls.filter((c) => c.path === '/reseller/session').length;
    const avant = questions();
    monde.sessionMorte = true;
    await screen.press(ACTUALISER);
    await attendre(screen, () => screen.shows('Votre session est finie. Connectez-vous à nouveau pour continuer.'), 'the entrance, with why');
    expect(questions(), 'the session road was asked').toBeGreaterThan(avant);
    expect(screen.shows(MANQUE), 'a refusal is never told as missing data').toBe(false);
    screen.unmount();
  });

  it('a time is only said beside figures on screen: when a later read fails and the cards show a sentence, no « Mis à jour », and a failed refresh claims no « derniers chiffres »', async () => {
    const desinstaller = installAnimationFrame();
    try {
      await seedAdmise();
      const rn = await import('react-native');
      rn.AccessibilityInfo.isReduceMotionEnabled = async () => true;
      const monde: Monde = { boutique: 'avec_produit', livreDebout: true, ventes: [] };
      const livre: Livre = {
        ventes: [
          { orderId: 'ord-r4-0007', createdAt: '2026-12-13T09:00:00.000Z', resellerNet: 2_500, productVersionId: PV, decision: 'auto_void' },
          { orderId: 'ord-r4-0008', createdAt: '2026-12-13T08:00:00.000Z', resellerNet: 3_000, productVersionId: PV },
        ],
        appels: [],
      };
      const ventes = porteVentes(livre);
      wire([
        (path, body) => (path === '/reseller/ventes' && !monde.livreDebout ? { status: 503, json: { ok: false, reason: 'down' } } : ventes(path, body)),
        // The book records her appeal, then goes down before her sales are read again.
        porteContester(livre, { apresAppel: () => { monde.livreDebout = false; } }),
        ...routes(monde),
      ]);
      const screen = await mountApp();
      await attendre(screen, () => montre(screen, LU_A), 'her figures with their time');
      await screen.press('Ventes'); await screen.press('Mes gains');
      // PIN EVOLVED (redesign R4 phase 5a, R54): « Contester » lives on the held sale's own page.
      await attendre(screen, () => screen.canPress('Voir pourquoi'), 'her held sale on « Mes gains »');
      await screen.press('Voir pourquoi');
      await attendre(screen, () => screen.canPress('Contester'), 'her held sale, its page');
      await screen.press('Contester');
      await screen.settle();
      await screen.type('Ma cliente a commandé avec mon téléphone.', 'Dites-nous en une phrase pourquoi cette vente est normale.');
      await screen.press('Envoyer');
      for (let i = 0; i < 10; i += 1) await screen.settle();
      expect(livre.appels).toHaveLength(1);
      // PIN EVOLVED (redesign R4 phase 5a, R54): the failed re-read leaves the held sale's page with the sentence and a reload, never an old figure.
      expect(screen.shows("Vos ventes n'ont pas pu être lues."), 'the page says the read failed').toBe(true);
      expect(screen.canPress('Lecture de vos ventes'), 'and offers the reload').toBe(true);
      expect(screen.shows(formatFcfa(2_500)), 'no held figure stands over a failed read').toBe(false);

      await screen.press('Retour');
      await screen.press('Accueil');
      await attendre(screen, () => screen.shows("Vos ventes n'ont pas pu être lues."), 'the cards say the read failed');
      expect(montre(screen, LU_A), 'no time beside a sentence').toBe(false);
      await screen.press(ACTUALISER);
      for (let i = 0; i < 6; i += 1) await screen.settle();
      expect(montre(screen, MANQUE_A), 'no « derniers chiffres » when none are shown').toBe(false);
      expect(screen.canPress(ACTUALISER), 'the refresh is still there').toBe(true);
      screen.unmount();
    } finally {
      desinstaller();
    }
  }, 20_000);

  it('figures read yesterday say their day: a phone left open overnight never passes them off as today’s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-13T20:00:00.000Z'));
      await seedAdmise();
      const monde: Monde = { boutique: 'avec_produit', livreDebout: true, ventes: [VENTE] };
      wire(routes(monde));
      const screen = await mountApp();
      await attendre(screen, () => screen.shows(`+ ${formatFcfa(NET)} net`), 'her sale on the home');
      expect(screen.texts(), 'read today: the hour alone').toContain('Mis à jour à 20 h 00.');

      // The next morning, the book is down and she asks.
      vi.setSystemTime(new Date('2026-12-14T08:00:00.000Z'));
      monde.livreDebout = false;
      await screen.press(ACTUALISER);
      await attendre(screen, () => screen.shows(MANQUE), 'the « missing » note');
      expect(screen.texts()).toContain('Voici les derniers chiffres connus, lus le 13 décembre à 20 h 00.');

      monde.livreDebout = true;
      await screen.press(ACTUALISER);
      await attendre(screen, () => screen.shows('Mis à jour à 8 h 00.'), 'fresh figures, today');
      screen.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
