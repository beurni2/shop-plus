import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { installAnimationFrame } from './doubles/animation-frame';
import { formatFcfa } from '../src/earnings';

/**
 * ═══ RENDU-RÉEL — REDESIGN-R4 phase 5a: « Mes ventes » (R49-R52) and the
 * held gain's own page (R54) ═══
 *
 * Walked on the MOUNTED App (no app code stubbed; only `fetch` faked). The
 * rows are the shapes `storefront-service`'s `/reseller/ventes` serves (see
 * `src/sales/feed-service.ts`; the roads are certified on the real Worker by
 * `gains-vrais.e2e`, `livraison-payee.e2e` and the related-party e2e). Each
 * test answers the four questions: the tree survives the tap, the primary
 * action is there and wired, an act that may fail leaves a way out, and she
 * reaches the next screen.
 *
 * WHAT IT MAY NEVER CLAIM: appearance — see `test/doubles/react-native.tsx`.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0301';
const SLUG = 'boutique-0301';
const NOM = 'Boutique test';
const SESSION = 'SPS-AAAA-BBBB-CCCC-R4VV';
const COMPTE = { accountId: 'rs-7790', name: 'Awa Traoré', state: 'active' } as const;

const BASE = { state: 'confirmed', productVersionId: PV, zoneTo: '' } as const;
/** Paid, the supplier started it. */
const EN_COURS = { ...BASE, orderId: 'ord-r4v-0001', createdAt: '2026-12-12T11:00:00.000Z', resellerNet: 2_000, acceptedAt: '2026-12-12T11:20:00.000Z' };
/** Delivered and validated by Séra. */
const LIVREE = { ...BASE, orderId: 'ord-r4v-0002', createdAt: '2026-12-12T10:00:00.000Z', resellerNet: 3_000, livree: true };
/** Stopped before delivery. */
const ARRETEE = { ...BASE, orderId: 'ord-r4v-0003', createdAt: '2026-12-12T09:00:00.000Z', resellerNet: 2_300, refusee: true };
/** Refunded to the buyer. */
const REMBOURSEE = { ...BASE, orderId: 'ord-r4v-0004', createdAt: '2026-12-12T08:00:00.000Z', resellerNet: 2_400, state: 'refunded' };
/** Held for a check (§6.5). */
const RETENUE = {
  ...BASE, orderId: 'ord-r4v-0005', createdAt: '2026-12-12T07:00:00.000Z', resellerNet: 2_500, livree: true,
  lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: false },
};
/** Held, and the check ended in a violation (§6.5): the gain will not be paid. */
const NON_VERSEE = {
  ...BASE, orderId: 'ord-r4v-0007', createdAt: '2026-12-12T05:00:00.000Z', resellerNet: 2_600, livree: true,
  lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: true, resolution: 'violation' },
};
/** A sale of a product her app no longer knows. */
const INCONNUE = { ...BASE, orderId: 'ord-r4v-0006', createdAt: '2026-12-12T06:00:00.000Z', resellerNet: 1_800, productVersionId: 'pv-disparu' };

interface Monde {
  ventes: unknown[];
  incomplet: boolean;
  livreDebout: boolean;
}

const routesCommunes: Route[] = [
  (path) =>
    path === '/supply-projections'
      ? {
          status: 200,
          json: {
            offers: [
              { productVersionId: PV, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000, available: 5, productName: 'Bazin riche', assetRefs: [] as string[], category: 'mode' },
            ],
            diagnostic: { status: 'ok', refusals: [] },
          },
        }
      : null,
  (path) => (path === '/storefronts' ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: NOM, discoverable: true }] as never } : null),
  (path) =>
    /^\/storefronts\/[^/]+$/.test(path)
      ? {
          status: 200,
          json: {
            id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: true, curatedItems: [PV], name: NOM, zone: 'Ouagadougou', category: 'mode',
            createdAt: '2026-08-15T08:00:00.000Z', updatedAt: '2026-08-15T08:00:00.000Z', tagline: '', bio: '',
            cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
          } as never,
        }
      : null,
  (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, ...COMPTE } } : null),
  (path) => (path === '/reseller/profile' ? { status: 200, json: { ok: true, ...COMPTE, email: 'awa@example.bf', phone: '70 11 22 33' } } : null),
];

function routes(m: Monde): Route[] {
  return [
    ...routesCommunes,
    (path) =>
      path === '/reseller/ventes'
        ? m.livreDebout
          ? { status: 200, json: { ok: true, ventes: m.ventes, incomplet: m.incomplet } }
          : { status: 503, json: { ok: false, reason: 'down' } }
        : null,
  ];
}

async function seedAdmise(): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(COMPTE));
  await expoAccessCodeStore().write(SESSION);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7790' }));
}

async function moinsDeMouvement(): Promise<void> {
  const rn = await import('react-native');
  rn.AccessibilityInfo.isReduceMotionEnabled = async () => true;
}

const lu = (screen: Screen): string => screen.texts().join(' | ');

async function attendre(screen: Screen, ok: () => boolean, quoi: string): Promise<void> {
  for (let i = 0; i < 25 && !ok(); i += 1) await screen.settle();
  expect(ok(), `${quoi}; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
}

/** A franc figure as the screen prints it, whatever space it groups with. */
const fcfa = (n: number): RegExp =>
  new RegExp(String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s\\u202f\\u00a0]') + '[\\s\\u00a0]FCFA');
const net = (n: number): RegExp => new RegExp(`\\+[\\s\\u202f\\u00a0]${fcfa(n).source}[\\s\\u202f\\u00a0]net`);

/** From home, the « Ventes » tab: « Mes ventes » first, its rows painted. */
async function surMesVentes(screen: Screen, pret: () => boolean): Promise<void> {
  await attendre(screen, () => screen.canPress('Ventes'), 'the « Ventes » tab');
  await screen.press('Ventes');
  await attendre(screen, () => screen.canPress('Mes gains') && pret(), '« Mes ventes », painted');
}

const lectures = (fils: { calls: { path: string }[] }): number => fils.calls.filter((c) => c.path === '/reseller/ventes').length;

let desinstaller: () => void = () => {};
beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
  desinstaller = installAnimationFrame();
});
afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
  desinstaller();
});

describe('R49 — « Mes ventes »: every sale a row, filtered, counted only from a whole read', () => {
  it('five sales: counts on each filter; each filter keeps its own rows; incidents carry words, never a figure', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [EN_COURS, LIVREE, ARRETEE, REMBOURSEE, RETENUE], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.canPress('Toutes (5)'));

    for (const f of ['Toutes (5)', 'En cours (1)', 'Livrées (1)', 'Incidents (3)']) expect(screen.canPress(f), f).toBe(true);
    const tout = lu(screen);
    expect(tout).toMatch(net(2_000));
    expect(tout).toMatch(net(3_000));
    for (const n of [2_300, 2_400, 2_500]) expect(tout, `no figure for an incident (${n})`).not.toMatch(fcfa(n));
    expect(tout).toContain('ARRÊTÉE AVANT LA LIVRAISON');
    expect(tout).toContain('REMBOURSÉE');
    expect(tout).toContain('EN VÉRIFICATION');
    // Spoken label: her gain first, then the product and what the row says (screen readers read this, not the row).
    expect(screen.canPress(`+ ${formatFcfa(2_000)} net, Bazin riche, EN PRÉPARATION. Ouvrir la vente.`), 'a sale with her gain').toBe(true);
    expect(screen.canPress('Pas de gain sur cette vente, Bazin riche, ARRÊTÉE AVANT LA LIVRAISON. Ouvrir la vente.'), 'an ended sale, no figure').toBe(true);
    expect(screen.canPress('Gain mis de côté pour une vérification, Bazin riche, EN VÉRIFICATION. Ouvrir la vente.'), 'a held sale, no figure').toBe(true);

    await screen.press('Incidents (3)');
    await screen.settle();
    const incidents = lu(screen);
    expect(incidents).not.toMatch(net(2_000));
    expect(incidents).not.toMatch(net(3_000));
    expect(incidents.split('Pas de gain sur cette vente').length - 1, 'the stopped and the refunded sale').toBe(2);
    expect(incidents).toContain('Gain mis de côté pour une vérification');

    await screen.press('Livrées (1)');
    await screen.settle();
    const livrees = lu(screen);
    expect(livrees).toMatch(net(3_000));
    expect(livrees, 'the held delivered sale is an incident, not a delivered gain').not.toContain('EN VÉRIFICATION');
    expect(livrees).not.toMatch(net(2_000));

    await screen.press('En cours (1)');
    await screen.settle();
    expect(lu(screen)).toMatch(net(2_000));
    expect(lu(screen)).not.toMatch(net(3_000));

    await screen.press('Toutes (5)');
    await screen.settle();
    expect(lu(screen)).toMatch(net(3_000));
    expect(lu(screen)).toContain('REMBOURSÉE');
    screen.unmount();
  });

  it('a filter with no row says so and offers « Toutes », which brings every row back', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [EN_COURS], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.canPress('Livrées (0)'));
    await screen.press('Livrées (0)');
    await attendre(screen, () => screen.shows('Aucune vente ici pour le moment.'), 'the empty filter');
    expect(lu(screen)).not.toMatch(net(2_000));
    expect(screen.shows('Pas encore de vente'), 'she has a sale: never her first-sale page').toBe(false);
    await screen.press('Toutes', 1);
    await attendre(screen, () => net(2_000).test(lu(screen)), 'every row back');
    screen.unmount();
  });

  it('a partial read: the rows it read, the note that the list is not whole, and NO count on any filter', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [EN_COURS, ARRETEE], incomplet: true, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => net(2_000).test(lu(screen)));
    expect(screen.shows("Cette liste n'est pas complète."), 'the note says the list is not whole').toBe(true);
    expect(lu(screen), 'no count from a partial read').not.toMatch(/(Toutes|En cours|Livrées|Incidents) \(\d+\)/);
    for (const f of ['Toutes', 'En cours', 'Livrées', 'Incidents']) expect(screen.canPress(f), f).toBe(true);
    screen.unmount();
  });

  it('a partial read with no row is never « Pas encore de vente »', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [], incomplet: true, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows("Cette liste n'est pas complète."));
    expect(screen.shows('Pas encore de vente'), 'a list nobody read whole is not « no sale »').toBe(false);
    screen.unmount();
  });

  it('a partial read: an empty filter says « in what we could read », never that there are none', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [EN_COURS], incomplet: true, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => net(2_000).test(lu(screen)));
    await screen.press('Livrées');
    await attendre(screen, () => screen.shows('Aucune vente ici dans ce que nous avons pu lire.'), 'the empty filter, said of the read');
    expect(screen.shows('Aucune vente ici pour le moment.')).toBe(false);
    screen.unmount();
  });

  it('a whole read whose only rows are not sales yet is never « Pas encore de vente »', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [{ ...EN_COURS, state: 'paid' }], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows('Des lignes reçues ne sont pas des ventes.'));
    expect(screen.shows('Pas encore de vente'), 'a row is waiting: not her first-sale page').toBe(false);
    screen.unmount();
  });

  it('a sale of a product her app does not know reads « Produit vendu », never a guessed name', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [INCONNUE], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => net(1_800).test(lu(screen)));
    expect(screen.canPress(`+ ${formatFcfa(1_800)} net, Produit vendu, PAYÉE. Ouvrir la vente.`)).toBe(true);
    expect(screen.shows('Bazin riche')).toBe(false);
    screen.unmount();
  });

  it('the switch: « Mes gains » and back to « Mes ventes », on the same tab', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [EN_COURS, LIVREE], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.canPress('Toutes (2)'));
    await screen.press('Mes gains');
    await attendre(screen, () => screen.shows('Vos gains selon leur étape'), '« Mes gains »');
    expect(screen.canPress('Toutes (2)'), 'the sales filters are gone').toBe(false);
    await screen.press('Mes ventes');
    await attendre(screen, () => screen.canPress('Toutes (2)'), '« Mes ventes » again');
    screen.unmount();
  });
});

describe('R50/R51 — one sale, its own page', () => {
  it('a sale on its way: her net first, its step, the facts proven and nothing more; « Voir mes gains » leads on, « Retour » back', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [EN_COURS], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => net(2_000).test(lu(screen)));
    await screen.press('Ouvrir la vente');
    await attendre(screen, () => screen.shows('Faits de cette vente'), 'her sale’s page');

    const page = lu(screen);
    expect(page).toContain('Détails de la vente');
    expect(page).toMatch(/Votre gain sur cette vente \| 2[\s  ]000[\s ]FCFA \| Gain réservé pour vous/);
    expect(page).toContain('Paiement | Confirmé');
    expect(page).toContain('Préparation | Commencée par le fournisseur');
    expect(page).toContain('Livraison | Pas encore');
    expect(page).toContain('Versement | Les versements ne sont pas encore en place.');
    expect(screen.canPress('Actualiser la vente'), 'nothing needs her attention: no attention card').toBe(false);

    await screen.press('Voir mes gains');
    await attendre(screen, () => screen.shows('Vos gains selon leur étape'), '« Mes gains »');
    await screen.press('Retour');
    await attendre(screen, () => screen.shows('Faits de cette vente'), 'back on her sale');
    await screen.press('Retour');
    await attendre(screen, () => screen.canPress('Toutes (1)'), 'back on her list');
    screen.unmount();
  });

  it('a stopped sale: no gain, the attention card, no payout line; « Actualiser la vente » reads again, and a sale gone from the read says so', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const monde: Monde = { ventes: [EN_COURS, ARRETEE], incomplet: false, livreDebout: true };
    const fils = wire(routes(monde));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows('ARRÊTÉE AVANT LA LIVRAISON'));
    await screen.press('Ouvrir la vente', 1);
    await attendre(screen, () => screen.shows('Cette vente s’est arrêtée'), 'the stopped sale’s page');

    const page = lu(screen);
    expect(page).toContain('Pas de gain sur cette vente.');
    expect(page, 'no figure for a sale with no gain').not.toMatch(fcfa(2_300));
    expect(page).toContain('Livraison | Arrêtée avant la livraison');
    expect(page, 'no payout line where no gain stands').not.toContain('Versement');

    // The read fails: she is told, the button stays, the page keeps its facts.
    monde.livreDebout = false;
    const avant = lectures(fils);
    await screen.press('Actualiser la vente');
    await attendre(screen, () => screen.shows('Certaines données manquent'), 'the failed read, said');
    expect(lectures(fils), 'the button read the book again').toBeGreaterThan(avant);
    expect(screen.shows('Cette vente s’est arrêtée'), 'what she knew stays').toBe(true);
    expect(screen.canPress('Actualiser la vente'), 'a way to try again').toBe(true);

    // The book answers, and the sale is no longer in it.
    monde.livreDebout = true;
    monde.ventes = [EN_COURS];
    await screen.press('Actualiser la vente');
    await attendre(screen, () => screen.shows('Cette vente n’est plus dans ce que nous avons lu.'), 'the sale gone from the read');
    expect(screen.canPress('Retour')).toBe(true);
    await screen.press('Retour');
    await attendre(screen, () => screen.canPress('Toutes (1)'), 'her list, read again');
    screen.unmount();
  });

  it('a refunded sale: refunded to the buyer, no delivery promised, no gain', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [REMBOURSEE], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows('REMBOURSÉE'));
    await screen.press('Ouvrir la vente');
    await attendre(screen, () => screen.shows('Cette vente a été remboursée'), 'the refunded sale’s page');
    const page = lu(screen);
    expect(page).toContain('Paiement | Remboursé à la cliente');
    expect(page).toContain('Livraison | Pas de livraison confirmée');
    expect(page).not.toMatch(fcfa(2_400));
    screen.unmount();
  });

  it('a held sale: the amount set aside under the hold’s words; « Voir pourquoi » opens R54, whose « Voir la vente concernée » comes back', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [RETENUE], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows('EN VÉRIFICATION'));
    await screen.press('Ouvrir la vente');
    await attendre(screen, () => screen.shows('Ce gain est en vérification'), 'the held sale’s page');
    const page = lu(screen);
    // A held amount is headed by the hold, never « Votre gain » (verifier, §6.5).
    expect(page).toMatch(/Gain mis de côté pour une vérification \| 2[\s  ]500[\s ]FCFA \| En attente d'un contrôle/);
    expect(page, 'never « Votre gain » over a held amount').not.toContain('Votre gain sur cette vente');
    expect(page).not.toMatch(net(2_500));
    expect(page, 'no payout line on a held gain').not.toContain('Versement');

    await screen.press('Voir pourquoi');
    await attendre(screen, () => screen.shows('Vente concernée'), 'R54');
    const r54 = lu(screen);
    expect(r54).toContain('Un gain est retenu');
    expect(r54).toContain('Bazin riche');
    expect(r54).toContain('Commande du 12 décembre');
    expect(r54).toContain('Ce gain est mis de côté le temps d’une vérification.');
    for (let i = 0; i < 25 && !screen.canPress('Contester'); i += 1) await screen.settle();
    expect(screen.canPress('Contester'), 'her one way to contest it').toBe(true);

    await screen.press('Voir la vente concernée');
    await attendre(screen, () => screen.shows('Faits de cette vente'), 'back to the sale');
    screen.unmount();
  });
});

describe('a held sale whose check ended in a violation', () => {
  it('is never « en vérification »: its row, its page and its held page say the gain will not be paid, with no promise of an end', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [NON_VERSEE], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows('GAIN NON VERSÉ'));
    const liste = lu(screen);
    expect(liste).toMatch(/Pas de gain sur cette vente \| Bazin riche \| Commande du [^|]+ \| GAIN NON VERSÉ/);
    expect(liste).not.toContain('EN VÉRIFICATION');
    expect(liste).not.toMatch(fcfa(2_600));
    expect(screen.canPress('Incidents (1)')).toBe(true);

    await screen.press('Ouvrir la vente');
    await attendre(screen, () => screen.shows('Vérification terminée'), 'its page');
    const page = lu(screen);
    expect(page).toContain('Pas de gain sur cette vente.');
    expect(page).toContain('Vérification terminée : ce gain ne sera pas versé.');
    expect(page, 'no figure for a gain that will not be paid').not.toMatch(fcfa(2_600));
    for (const mot of ['en vérification', "En attente d'un contrôle", 'tant qu’elle dure', 'le temps d’une vérification']) expect(page, mot).not.toContain(mot);
    expect(page, 'no payout line').not.toContain('Versement');

    await screen.press('Voir pourquoi');
    await attendre(screen, () => screen.shows('Vente concernée'), 'its held page');
    const r54 = lu(screen);
    expect(r54).toContain('Gain non versé');
    expect(r54).not.toContain("En attente d'un contrôle");
    expect(r54).not.toContain('La vérification est en cours.');
    expect(screen.canPress('Contester'), 'a ruled sale offers no contest').toBe(false);
    screen.unmount();
  });
});

describe('R52 — her first sale has not come yet', () => {
  it('no sale at all: the page says so, « Partager ma boutique » opens the share page, « Voir mes produits » opens her products', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    wire(routes({ ventes: [], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows('Pas encore de vente'));
    expect(screen.shows('Vos ventes apparaîtront ici après confirmation.')).toBe(true);
    expect(lu(screen), 'no count, no filter, on a page with no sale').not.toMatch(/Toutes/);

    await screen.press('Partager ma boutique');
    await attendre(screen, () => screen.shows('Faites connaître votre boutique'), 'the share page');
    await screen.press('Retour');
    await attendre(screen, () => screen.shows('Pas encore de vente'), 'back on the first-sale page');

    await screen.press('Voir mes produits');
    await attendre(screen, () => screen.shows('Ma boutique') && !screen.shows('Pas encore de vente'), 'her products');
    screen.unmount();
  });

  it('the book down: never « Pas encore de vente », and the reload is there', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const monde: Monde = { ventes: [], incomplet: false, livreDebout: false };
    wire(routes(monde));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.canPress('Actualiser mes ventes'));
    expect(screen.shows('Pas encore de vente'), 'a book that did not answer is not « no sale »').toBe(false);
    monde.livreDebout = true;
    await screen.press('Actualiser mes ventes');
    await attendre(screen, () => screen.shows('Pas encore de vente'), 'read, and truly empty');
    screen.unmount();
  });
});

describe('VENTES-RELUES-1 — a sale that came in while her app was open', () => {
  const NOUVELLE = { ...EN_COURS, orderId: 'ord-r4v-0009', createdAt: '2026-12-12T12:00:00.000Z', resellerNet: 4_100 };
  const ACTUALISER = 'Actualiser mes ventes';

  it('her first sale, confirmed after she opened the app: « Ventes » reads again when she opens it, and the sale is there', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const monde: Monde = { ventes: [], incomplet: false, livreDebout: true };
    const fils = wire(routes(monde));
    const screen = await mountApp();
    await attendre(screen, () => screen.canPress('Ventes') && screen.shows('Aucune vente en cours.'), 'her home, read empty');
    expect(lectures(fils)).toBe(1);
    monde.ventes = [NOUVELLE];
    await screen.press('Ventes');
    await attendre(screen, () => net(4_100).test(lu(screen)), 'the sale, with her net');
    expect(screen.shows('Pas encore de vente')).toBe(false);
    expect(lectures(fils), 'one more read, no other').toBe(2);
    screen.unmount();
  });

  it('she is already on the empty page when the sale comes: « Actualiser mes ventes » brings it', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const monde: Monde = { ventes: [], incomplet: false, livreDebout: true };
    wire(routes(monde));
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows('Pas encore de vente'));
    await attendre(screen, () => screen.canPress(ACTUALISER), 'her refresh');
    expect(lu(screen), 'when this page was read').toMatch(/Mis à jour à \d{1,2} h \d{2}\./);
    monde.ventes = [NOUVELLE];
    await screen.press(ACTUALISER);
    await attendre(screen, () => net(4_100).test(lu(screen)), 'the sale');
    expect(screen.shows('Pas encore de vente')).toBe(false);
    screen.unmount();
  });

  it('a refresh that does not answer keeps her sales and says so, with the time; the next one ends the note', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const monde: Monde = { ventes: [LIVREE], incomplet: false, livreDebout: true };
    wire(routes(monde));
    const screen = await mountApp();
    await attendre(screen, () => screen.canPress('Ventes') && net(3_000).test(lu(screen)), 'her sale on the home');
    monde.livreDebout = false;
    await surMesVentes(screen, () => screen.shows('Certaines données manquent'));
    expect(lu(screen), 'the sale she knew is still there').toMatch(net(3_000));
    expect(lu(screen)).toMatch(/lus à \d{1,2} h \d{2}\./);
    expect(screen.canPress(ACTUALISER), 'a way out').toBe(true);
    monde.livreDebout = true;
    monde.ventes = [LIVREE, NOUVELLE];
    await screen.press(ACTUALISER);
    await attendre(screen, () => net(4_100).test(lu(screen)), 'the new sale');
    expect(screen.shows('Certaines données manquent')).toBe(false);
    screen.unmount();
  });

  it('it reads when she arrives, not at each step inside: « Mes gains », a sale’s page and back ask nothing more', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const fils = wire(routes({ ventes: [EN_COURS, LIVREE], incomplet: false, livreDebout: true }));
    const screen = await mountApp();
    await surMesVentes(screen, () => net(3_000).test(lu(screen)));
    await attendre(screen, () => screen.canPress(ACTUALISER), 'read');
    expect(lectures(fils), 'the launch, then her arrival').toBe(2);
    await screen.press('Mes gains');
    await attendre(screen, () => screen.canPress('Mes ventes'), '« Mes gains »');
    await screen.press('Mes ventes');
    await attendre(screen, () => screen.canPress('Mes gains'), 'back');
    await screen.press('Ouvrir la vente', 0);
    await attendre(screen, () => screen.canPress('Voir mes gains'), 'the sale’s page');
    await screen.press('Retour');
    await attendre(screen, () => screen.canPress('Mes gains'), 'the list again');
    expect(lectures(fils)).toBe(2);
    screen.unmount();
  });

  it('opened while the launch read is still on its way: that answer is the fresh one, nothing is asked twice', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    let repondre: () => void = () => undefined;
    const attente = new Promise<void>((r) => { repondre = r; });
    const fils = wire([
      (path) => (path === '/reseller/ventes' ? attente.then(() => ({ status: 200, json: { ok: true, ventes: [NOUVELLE], incomplet: false } })) : null),
      ...routesCommunes,
    ]);
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows('Lecture de vos ventes'));
    repondre();
    await attendre(screen, () => net(4_100).test(lu(screen)), 'the sale');
    expect(lectures(fils)).toBe(1);
    screen.unmount();
  });

  it('the launch read did not answer and the network is back: opening « Ventes » reads again by itself, no button to find', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const monde: Monde = { ventes: [NOUVELLE], incomplet: false, livreDebout: false };
    const fils = wire(routes(monde));
    const screen = await mountApp();
    await attendre(screen, () => screen.canPress('Ventes') && lectures(fils) === 1, 'her home, the read refused');
    monde.livreDebout = true;
    await screen.press('Ventes');
    await attendre(screen, () => net(4_100).test(lu(screen)), 'the sale');
    expect(lectures(fils)).toBe(2);
    screen.unmount();
  });

  /**
   * Saving her profile reads her sales again and puts « Lecture de vos
   * ventes… » on screen until that answer. A quiet reading asked meanwhile is
   * the newer one, so the first answer is set aside; when the quiet one then
   * fails, it is the one that must take « Lecture… » off, with a way out.
   */
  async function nomEnregistre(monde: Monde): Promise<{ screen: Screen; fils: { calls: { path: string }[] }; repondre: () => void }> {
    await seedAdmise();
    await moinsDeMouvement();
    let repondre: () => void = () => undefined;
    const attente = new Promise<void>((r) => { repondre = r; });
    let demandes = 0;
    const fils = wire([
      (path) => {
        if (path !== '/reseller/ventes') return null;
        demandes += 1;
        const bonne = { status: 200, json: { ok: true, ventes: monde.ventes, incomplet: false } };
        if (demandes === 2) return attente.then(() => bonne);
        return monde.livreDebout ? bonne : { status: 503, json: { ok: false, reason: 'down' } };
      },
      ...routesCommunes,
    ]);
    const screen = await mountApp();
    await attendre(screen, () => screen.canPress('Ventes') && net(3_000).test(lu(screen)), 'her home, her sale read');
    await screen.press('Profil');
    await attendre(screen, () => screen.canPress('Mes informations'), 'her profile');
    await screen.press('Mes informations');
    await screen.type('Awa Ouédraogo', 'Votre nom');
    await screen.press('Enregistrer');
    await attendre(screen, () => screen.shows('Mon profil') && lectures(fils) === 2, 'saved, and her sales asked again');
    return { screen, fils, repondre };
  }

  it('she saved her name, opens « Ventes » at once, and the network drops: never « Lecture… » for good; « Actualiser » is there and brings her list', async () => {
    const monde: Monde = { ventes: [LIVREE], incomplet: false, livreDebout: true };
    const { screen, fils, repondre } = await nomEnregistre(monde);
    monde.livreDebout = false;
    await screen.press('Ventes');
    await attendre(screen, () => lectures(fils) === 3, 'her arrival reads too');
    repondre();
    await attendre(screen, () => screen.canPress(ACTUALISER), 'a way out');
    expect(screen.shows('Lecture de vos ventes')).toBe(false);
    expect(screen.shows('pas pu être lues'), 'and it says why').toBe(true);
    await screen.press('Mes gains');
    await attendre(screen, () => screen.canPress(ACTUALISER), 'the same way out on « Mes gains »');
    monde.livreDebout = true;
    await screen.press(ACTUALISER);
    await attendre(screen, () => screen.canPress('Mes ventes') && !screen.shows('pas pu être lues') && !screen.shows('Lecture de vos ventes'), 'her gains');
    await screen.press('Mes ventes');
    await attendre(screen, () => net(3_000).test(lu(screen)), 'her sale again');
    screen.unmount();
  });

  it('the same from the home: « Actualiser mon activité » during that reading, no answer: the button comes back and her sale with it', async () => {
    const monde: Monde = { ventes: [LIVREE], incomplet: false, livreDebout: true };
    const { screen, fils, repondre } = await nomEnregistre(monde);
    await screen.press('Accueil');
    await attendre(screen, () => screen.canPress('Actualiser mon activité'), 'her home');
    monde.livreDebout = false;
    await screen.press('Actualiser mon activité');
    await attendre(screen, () => lectures(fils) === 3, 'her refresh');
    repondre();
    await attendre(screen, () => screen.shows('pas pu être lues'), 'said, never a reading that goes on for ever');
    expect(screen.shows('Lecture de vos ventes')).toBe(false);
    monde.livreDebout = true;
    await screen.press('Actualiser mon activité');
    await attendre(screen, () => net(3_000).test(lu(screen)), 'her sale again');
    screen.unmount();
  });

  it('the reading she asked for meanwhile answers: her list, whatever the first one says after it', async () => {
    const monde: Monde = { ventes: [LIVREE], incomplet: false, livreDebout: true };
    const { screen, fils, repondre } = await nomEnregistre(monde);
    monde.ventes = [LIVREE, NOUVELLE];
    await screen.press('Ventes');
    await attendre(screen, () => net(4_100).test(lu(screen)), 'the newer answer');
    monde.ventes = [];
    repondre();
    for (let i = 0; i < 5; i += 1) await screen.settle();
    expect(lu(screen), 'an older answer never takes its place').toMatch(net(4_100));
    expect(lectures(fils)).toBe(3);
    screen.unmount();
  });
});

describe('R4-SUITE — after the book ends her session, she comes back to the tab, not to a page that needs its item', () => {
  it('on a sale’s page the session ends; once she signs in again she is on « Mes ventes », never on an empty sale page', async () => {
    await seedAdmise();
    await moinsDeMouvement();
    const monde: Monde = { ventes: [EN_COURS, ARRETEE], incomplet: false, livreDebout: true };
    let finie = false;
    const fin: Route[] = [
      (path) => (finie && (path === '/reseller/ventes' || path === '/reseller/session') ? { status: 401, json: { ok: false, reason: 'no_session' } } : null),
      (path) => (path === '/reseller/login' ? { status: 200, json: { ok: true, ...COMPTE, session: 'SPS-NEUF-NEUF-NEUF-R4VV' } } : null),
    ];
    wire([...fin, ...routes(monde)]);
    const screen = await mountApp();
    await surMesVentes(screen, () => screen.shows('ARRÊTÉE AVANT LA LIVRAISON'));
    await screen.press('Ouvrir la vente', 1);
    await attendre(screen, () => screen.shows('Cette vente s’est arrêtée'), 'the stopped sale’s page');

    finie = true;
    await screen.press('Actualiser la vente');
    await attendre(screen, () => screen.shows('Votre session est finie. Connectez-vous à nouveau pour continuer.'), 'the entrance, saying why');
    finie = false;
    await screen.type('awa@example.bf', 'Votre email');
    await screen.type('grain-de-nere-77', 'Votre mot de passe');
    await screen.press('Me connecter');
    await attendre(screen, () => screen.canPress('Ventes'), 'back in the app');
    await attendre(screen, () => screen.canPress('Mes gains'), '« Mes ventes », her list');
    expect(screen.shows('Cette vente n’est plus dans ce que nous avons lu.'), 'never a sale page with no sale').toBe(false);
    expect(screen.canPress('Actualiser la vente')).toBe(false);
    screen.unmount();
  });
});
