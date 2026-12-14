import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { installAnimationFrame } from './doubles/animation-frame';

// PIN EVOLVED (REDESIGN-R4 phase 5a, R49/R53): the « Gains » tab is « Ventes »; « Mes gains » is the switch on its screen.
/**
 * ═══ RENDU-RÉEL — her net comes first on the screens themselves ═══
 *
 * « The reseller MUST see resellerNet (not gross) before promoting; gross-first
 * UI is a CI-tested prohibition. » The board's net-first gate reads a
 * descriptor of each earnings surface; this walk reads the figures off the
 * MOUNTED App (no app code stubbed; only `fetch` faked), names each one, and
 * hands that order to the SAME gate — so a descriptor that drifted from the
 * screen, or a screen that put a bigger figure first, turns red here.
 *
 * The planted sale carries a fee: commission 1 000 + markup 1 500 = 2 500
 * before the fee, fee 500, net 2 000. Every figure is distinct, so a screen
 * that showed what she earns before the fee could not pass for her net.
 *
 * BOUNDS. The opportunity tile and card compute their net on the phone with the
 * fee rate at 0, so there the net equals commission plus markup and only the
 * ORDER is proven, not the subtraction. WHAT IT MAY NEVER CLAIM: appearance —
 * see `test/doubles/react-native.tsx`.
 */

const RACINE = join(import.meta.dirname, '../../..');
const PORTE = join(RACINE, 'scripts/gates/net-first-display.mjs');

const PV = 'pv-bazin';
const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const NOM = 'Boutique test';
const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const COMPTE = { accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } as const;

const B = 10_000;
const C = 1_000;
const M = 1_500;
const FRAIS = 500;
const VENTE = {
  state: 'confirmed', createdAt: '2026-11-26T09:00:00.000Z', productVersionId: PV, zoneTo: 'Ouagadougou',
  orderId: 'ord-nf-0001', resellerNet: C + M - FRAIS,
};

/** Every figure a sales screen could show for the planted sale, by what it is. */
const CHAMPS_VENTE: Record<number, string> = {
  0: 'resellerNet', // an empty rung of her own earnings ladder
  [C + M - FRAIS]: 'resellerNet',
  [C + M]: 'resellerGrossEarnings',
  [B]: 'basePrice',
  [B + M]: 'customerPrice',
};

/** The markup she types on the opened card: every figure there then differs. */
const M_FICHE = 1_200;
const CHAMPS_TUILE: Record<number, string> = { [C]: 'resellerNet', [B]: 'basePrice' };
// PIN EVOLVED (redesign R14, founder card 2026-12-14 « Keep her gain first »):
// the opened card now lists the pack's labelled lines UNDER her gain — base,
// commission, what she adds, cliente price; the limit lives in the sheet where
// she types the amount (R16), no longer on the card.
const CHAMPS_FICHE: Record<number, string> = {
  [C + M_FICHE]: 'resellerNet',
  [B]: 'basePrice',
  [C]: 'resellerCommission',
  [M_FICHE]: 'resellerMarkup',
  [B + M_FICHE]: 'customerPrice',
};

/** The base the supply read answers — moved by the R19 walk between her opening the page and her tap. */
let baseOffre = B;
const routes: Route[] = [
  (path) =>
    path === '/supply-projections'
      ? {
          status: 200,
          json: {
            offers: [
              { productVersionId: PV, offerVersion: 'ov-1', basePrice: baseOffre, resellerCommission: C, available: 5, productName: 'Bazin riche', assetRefs: [] as string[], category: 'mode' },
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
            id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: true, curatedItems: [], name: NOM, zone: 'Ouagadougou', category: 'mode',
            createdAt: '2026-08-15T08:00:00.000Z', updatedAt: '2026-08-15T08:00:00.000Z', tagline: '', bio: '',
            cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
          } as never,
        }
      : null,
  (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, ...COMPTE } } : null),
  (path) => (path === '/reseller/profile' ? { status: 200, json: { ok: true, ...COMPTE, email: 'awa@example.bf', phone: '70 11 22 33' } } : null),
  (path) => (path === '/reseller/ventes' ? { status: 200, json: { ok: true, ventes: [VENTE], incomplet: false } } : null),
];

/**
 * The FCFA figures she can read, in render order. A hero may split the figure
 * and its « FCFA » into two texts, so texts are joined with a marker the
 * pattern also accepts as the separator.
 */
function chiffres(textes: readonly string[]): number[] {
  const tout = textes.join(' | ');
  const vus: number[] = [];
  for (const m of tout.matchAll(/(\d{1,3}(?:[\s  ]\d{3})*)(?:[\s  ]| \| )FCFA/g)) {
    vus.push(Number(m[1]!.replace(/[\s  ]/g, '')));
  }
  return vus;
}

/** Each figure named; a figure the map does not know is named as unknown, never dropped. */
function champs(textes: readonly string[], carte: Record<number, string>): string[] {
  return chiffres(textes).map((n) => carte[n] ?? `inconnu:${String(n)}`);
}

/** Runs the board's own gate over an order of fields read off a screen. */
function porte(surface: string, ordre: readonly string[]): { code: number; sortie: string } {
  const dossier = mkdtempSync(join(tmpdir(), 'net-first-'));
  const fichier = join(dossier, `${surface}.json`);
  writeFileSync(fichier, JSON.stringify({ surface, moneyFieldsInRenderOrder: ordre }));
  try {
    const sortie = execFileSync(process.execPath, [PORTE, fichier], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, sortie };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? -1, sortie: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

function descripteur(surface: string): string[] {
  const d = JSON.parse(readFileSync(join(RACINE, 'gates/fixtures/surfaces', `${surface}.json`), 'utf8')) as {
    moneyFieldsInRenderOrder: string[];
  };
  return d.moneyFieldsInRenderOrder;
}

/** Does `petit` appear inside `grand`, in the same order? */
function dansCetOrdre(petit: readonly string[], grand: readonly string[]): boolean {
  let i = 0;
  for (const g of grand) if (i < petit.length && g === petit[i]) i += 1;
  return i === petit.length;
}

async function seedAdmise(): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  const { expoIdentityStore } = await import('../src/identity/expoStore');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify(COMPTE));
  await expoAccessCodeStore().write(SESSION);
  await expoIdentityStore().write(JSON.stringify({ version: 1, digits: '7777' }));
}

async function attendre(screen: Screen, ok: () => boolean, n = 40): Promise<void> {
  for (let i = 0; i < n && !ok(); i += 1) await screen.settle();
}

/**
 * Type the markup and apply it. PIN EVOLVED (redesign R16): on the opened card
 * the amount is typed in its own sheet and applied with « Appliquer ce
 * montant », no longer committed by the keyboard's « go » on the card.
 */
async function saisir(screen: Screen, montant: string): Promise<void> {
  await screen.press('Changer le montant ajouté');
  await screen.type(montant, 'Vous ajoutez');
  const champ = screen.tree.root
    .findAllByType('TextInput' as never)
    .filter((i) => String(i.props['accessibilityLabel'] ?? '').includes('Vous ajoutez'));
  expect(champ, 'exactly one markup field on screen').toHaveLength(1);
  await screen.press('Appliquer ce montant');
  await screen.settle();
}

let desinstaller: () => void = () => {};
beforeEach(() => {
  baseOffre = B;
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

async function ouvrir(): Promise<Screen> {
  await seedAdmise();
  const rn = await import('react-native');
  rn.AccessibilityInfo.isReduceMotionEnabled = async () => true;
  wire(routes);
  const screen = await mountApp();
  await attendre(screen, () => screen.canPress('Toutes mes ventes'));
  return screen;
}

describe('the walk reads what it claims to read', () => {
  it('a split figure is read once, a gross-first order fails the gate, an unknown figure first fails it, a reversed order is caught', () => {
    expect(chiffres(['Gains', '2 000', 'FCFA', 'Prix', '10 000 FCFA'])).toEqual([2_000, 10_000]);
    expect(champs(['+ 2 500 FCFA', '2 000 FCFA net'], CHAMPS_VENTE)).toEqual(['resellerGrossEarnings', 'resellerNet']);

    const brut = porte('essai', ['resellerGrossEarnings', 'resellerNet']);
    expect(brut.code).toBe(1);
    expect(brut.sortie).toContain('gross-first UI is prohibited');
    expect(porte('essai', ['inconnu:2500', 'resellerNet']).code).toBe(1);
    expect(porte('essai', ['resellerNet', 'customerPrice']).code).toBe(0);

    expect(dansCetOrdre(['resellerNet', 'customerPrice'], ['resellerNet', 'basePrice', 'customerPrice'])).toBe(true);
    expect(dansCetOrdre(['resellerNet', 'customerPrice'], ['customerPrice', 'resellerNet'])).toBe(false);
  });
});

describe('her net comes first where she reads her money', () => {
  it('« Mes ventes »: the sale shows her net after the fee, and only that', async () => {
    const screen = await ouvrir();
    const accueil = champs(screen.texts(), CHAMPS_VENTE);
    expect(chiffres(screen.texts()), 'home never shows what she earns before the fee').not.toContain(C + M);
    expect(accueil, JSON.stringify(screen.texts())).toContain('resellerNet');
    expect(new Set(accueil), 'every figure on home is her net').toEqual(new Set(['resellerNet']));

    await screen.press('Toutes mes ventes');
    await attendre(screen, () => chiffres(screen.texts()).length > 0);
    const ordre = champs(screen.texts(), CHAMPS_VENTE);
    expect(ordre, JSON.stringify(screen.texts())).toEqual(['resellerNet']);
    expect(chiffres(screen.texts())).toEqual([C + M - FRAIS]);
    const gate = porte('ventes-row', ordre);
    expect(gate.code, gate.sortie).toBe(0);
    expect(dansCetOrdre(descripteur('ventes-row'), ordre), 'the board descriptor is what the screen shows').toBe(true);

    expect(screen.canPress('← Retour'), 'she can leave the list').toBe(true);
    await screen.press('← Retour');
    await attendre(screen, () => screen.canPress('Toutes mes ventes'));
    expect(screen.canPress('Toutes mes ventes'), 'back on home').toBe(true);
    screen.unmount();
  });

  it('« Mes gains »: every figure is her net', async () => {
    const screen = await ouvrir();
    await screen.press('Ventes'); await screen.press('Mes gains');
    await attendre(screen, () => chiffres(screen.texts()).includes(C + M - FRAIS));
    const ordre = champs(screen.texts(), CHAMPS_VENTE);
    expect(chiffres(screen.texts()), JSON.stringify(screen.texts())).toContain(C + M - FRAIS);
    expect(new Set(ordre), JSON.stringify(screen.texts())).toEqual(new Set(['resellerNet']));
    const gate = porte('gains-echelle', ordre);
    expect(gate.code, gate.sortie).toBe(0);
    expect(dansCetOrdre(descripteur('gains-echelle'), ordre)).toBe(true);
    expect(screen.canPress('Accueil'), 'she can leave her gains').toBe(true);
    screen.unmount();
  });

  it('« Opportunités »: the tile and the opened card say her net before any price', async () => {
    const screen = await ouvrir();
    await screen.press('Opportunités');
    await attendre(screen, () => screen.canPress('Bazin riche'));
    const tuile = champs(screen.texts(), CHAMPS_TUILE);
    expect(tuile, JSON.stringify(screen.texts())).toEqual(['resellerNet', 'basePrice']);
    const gateTuile = porte('opportunity-tile', tuile);
    expect(gateTuile.code, gateTuile.sortie).toBe(0);

    await screen.press('Bazin riche');
    await attendre(screen, () => screen.canPress('Ajouter à ma boutique'));
    await saisir(screen, String(M_FICHE));
    await attendre(screen, () => chiffres(screen.texts()).includes(B + M_FICHE));
    const fiche = champs(screen.texts(), CHAMPS_FICHE);
    expect(fiche, JSON.stringify(screen.texts())).toEqual(['resellerNet', 'basePrice', 'resellerCommission', 'resellerMarkup', 'customerPrice']);
    const gateFiche = porte('opportunity-card', fiche);
    expect(gateFiche.code, gateFiche.sortie).toBe(0);
    expect(dansCetOrdre(descripteur('opportunity-card'), fiche), 'the board descriptor is what the card shows').toBe(true);
    expect(screen.canPress('Ajouter à ma boutique'), 'her next step is there').toBe(true);
    screen.unmount();
  });

  it('« Opportunités »: the product changed under her tap (R19) — her net still comes before every figure, the before/now included', async () => {
    const B_NOUVELLE = 12_000;
    const CHAMPS_R19: Record<number, string> = {
      [C + M_FICHE]: 'resellerNet',
      [B]: 'basePrice',
      [B_NOUVELLE]: 'basePrice',
      [C]: 'resellerCommission',
      [M_FICHE]: 'resellerMarkup',
      [B_NOUVELLE + M_FICHE]: 'customerPrice',
    };
    const screen = await ouvrir();
    await screen.press('Opportunités');
    await attendre(screen, () => screen.canPress('Bazin riche'));
    await screen.press('Bazin riche');
    await attendre(screen, () => screen.canPress('Ajouter à ma boutique'));
    await saisir(screen, String(M_FICHE));
    baseOffre = B_NOUVELLE;
    await screen.press('Ajouter à ma boutique');
    await attendre(screen, () => screen.shows('Ce produit a changé'));
    const fiche = champs(screen.texts(), CHAMPS_R19);
    expect(fiche, JSON.stringify(screen.texts())).toEqual([
      'resellerNet', // her gain, first
      'basePrice', 'basePrice', 'resellerMarkup', // the notice: before, now, what she still adds
      'basePrice', 'resellerCommission', 'resellerMarkup', 'customerPrice', // « Votre offre » on the new base
    ]);
    const gate = porte('opportunity-card', fiche);
    expect(gate.code, gate.sortie).toBe(0);
    screen.unmount();
  });
});

describe('« Ma Vitrine »: her card says her net before any price', () => {
  /** Signed at marge 2 000 with the commission 1 200 frozen in it: every figure differs. */
  const M_SIGNEE = 2_000;
  const C_SIGNEE = 1_200;
  const CHAMPS_VITRINE: Record<number, string> = {
    [C_SIGNEE + M_SIGNEE]: 'resellerNet',
    [B]: 'basePrice',
    [M_SIGNEE]: 'resellerMarkup',
    [B + M_SIGNEE]: 'customerPrice',
  };
  const vitrine: Route[] = [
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
    (path) =>
      /^\/listings\/by-pid\/[^/]+\/[^/]+\/economics$/.test(path)
        ? {
            status: 200,
            json: {
              listing: { id: `lst-${SF_ID}-${PV}`, resellerId: 'RS', productVersionId: PV, offerVersion: 'ov-1', markup: M_SIGNEE, version: 1, variants: [], status: 'published' },
              storefrontId: SF_ID, publishCommandId: 'publish-x', customerPriceFcfa: B + M_SIGNEE, resellerCommission: C_SIGNEE,
            } as never,
          }
        : null,
  ];

  it('the card on « Ma Vitrine » reads her net first, then the prices', async () => {
    await seedAdmise();
    const rn = await import('react-native');
    rn.AccessibilityInfo.isReduceMotionEnabled = async () => true;
    wire([...vitrine, ...routes]);
    const screen = await mountApp();
    await attendre(screen, () => screen.canPress('Boutique'));
    await screen.press('Boutique');
    // PIN EVOLVED (REDESIGN-R4 phase 3): Ma Vitrine's row carries ONE figure, her gain (« Votre gain : … »), and the card is her product's page (R23), whose money card reads net → cliente price → base → what she adds (his card « Keep her gain first »); net is first on both, through the board's own gate, and her next step is « Partager ce produit ».
    await attendre(screen, () => chiffres(screen.texts()).includes(C_SIGNEE + M_SIGNEE));
    const ligne = champs(screen.texts(), CHAMPS_VITRINE);
    expect(ligne, JSON.stringify(screen.texts())).toEqual(['resellerNet']);
    const gateLigne = porte('vitrine-row', ligne);
    expect(gateLigne.code, gateLigne.sortie).toBe(0);
    await screen.press('Ouvrir Bazin riche');
    await attendre(screen, () => chiffres(screen.texts()).includes(B + M_SIGNEE));
    const carte = champs(screen.texts(), CHAMPS_VITRINE);
    expect(carte, JSON.stringify(screen.texts())).toEqual(['resellerNet', 'customerPrice', 'basePrice', 'resellerMarkup']);
    const gate = porte('vitrine-card', carte);
    expect(gate.code, gate.sortie).toBe(0);
    expect(screen.canPress('Partager ce produit'), 'her next step is there').toBe(true);
    screen.unmount();
  });
});
