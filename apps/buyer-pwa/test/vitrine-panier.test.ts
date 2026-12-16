// node env has no localStorage; the vitrine's panier needs the same fake the
// favourites tests pin.
const __m = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  getItem: (k: string) => __m.get(k) ?? null,
  setItem: (k: string, v: string) => void __m.set(k, v),
  removeItem: (k: string) => void __m.delete(k),
  clear: () => __m.clear(),
  key: (i: number) => [...__m.keys()][i] ?? null,
  get length() { return __m.size; },
} as Storage;
import { beforeEach, describe, expect, it } from 'vitest';
import { renderCouchePanier, renderVitrineReady } from '../src/vitrine/render';
import { applyPanierState } from '../src/vitrine/flows';
import { accepterPrix, panierOf, prixVu, resetPanierCache, togglePanier } from '../src/vitrine/panier';

/**
 * PANIER-VITRINE-1 — continuity without an account (founder order 2026-08-22):
 * « if a buyer does some activities (product like, product added to cart) on a
 * reseller's boutique, goes out and comes back in, be able to see it again
 * where he left off. » The heart already persists (NORTH-STAR-1); this pins
 * the panier: device-local, PER BOUTIQUE, rendered back from storage on a
 * fresh load — and NEVER a combined ORDER (§SP9: per-product truth, stock and
 * economics preserved). PAYER-TOUT-1 (founder ruling 2026-09-22): two or more
 * in-stock articles may be PAID at once from her panier — still one order per
 * article, and still no total there: the service states it at payment.
 */

const SF = {
  id: 'sf-p', resellerId: 'rs-p', slug: 'chez-awa-1',
  name: 'Chez Awa', zone: 'Dassasgho, Ouagadougou', category: 'Général',
  tagline: '', bio: '', theme: 'foret' as const,
  cover: { status: 'none' as const },
  avatar: { mode: 'monogram' as const },
  curatedItems: ['p1', 'p2', 'p3'], featuredItems: ['p1'], sections: [],
  discoverable: true, createdAt: 'T', updatedAt: 'T',
};
const TRUST = { deliveredCount: 3, rating: '', reviewCount: 0, demo: false };
const HERO = 'https://media.example/media/h.jpg';
const prods = (over: Partial<{ pid: string; inStock: boolean; priceFcfa: number }>[] = []) =>
  ['p1', 'p2', 'p3'].map((pid, i) => ({
    pid, name: `Article ${i + 1}`, priceFcfa: 1_000 * (i + 1),
    inStock: true, assetRefs: [HERO],
    ...(over.find((o) => o.pid === pid) ?? {}),
  }));
const html = (products = prods()): string =>
  renderVitrineReady(SF as never, TRUST as never, {} as never, {}, products as never, 'classique');

beforeEach(() => {
  resetPanierCache();
  localStorage.clear();
});

/**
 * PIN EVOLVED (REDESIGN-R4 B03/B14, 2026-12-15): the band above the showcase
 * became a compact « Mon panier » chip under her header (its count) and a
 * page laid over the boutique (B14, with B15 and B16 inline). The laws are
 * the same: her shelf comes back from storage on a fresh load, per boutique,
 * one price per article and NO TOTAL, one pay-together button for two to ten.
 */
const chip = (page: string): string =>
  page.split('data-role="vitrine-actions"')[1]!.split('</div>')[0]!;
const pagePanier = (products = prods(), incomplet = false): string =>
  renderCouchePanier(SF as never, products as never, incomplet);

describe('the row — « Mon panier » carries her real count, read back from storage on a FRESH load', () => {
  it('a stored article is counted when she comes back; the page lists it with its name', () => {
    togglePanier('chez-awa-1', 'p2');
    resetPanierCache(); // a new visit
    const row = chip(html());
    expect(row).toContain('data-action="ouvrir-panier"');
    // the digit beside the bag; the words AFTER the chip's word (« Mon panier, 1 article »)
    expect(row).toMatch(/data-action="ouvrir-panier"[^>]*>[\s\S]*?<span class="vt-action-n" aria-hidden="true"><v>1<\/v><\/span><\/span><span class="vt-action-mot">Mon panier<\/span><span class="vt-sr">, 1 article<\/span><\/button>/);
    const page = pagePanier();
    expect(page).toContain('Article 2');
    expect(page).not.toContain('Article 3'); // only what SHE saved
  });

  it('an empty panier ⇒ the chip carries no count, and the page says so with one way back (B16)', () => {
    const row = chip(html());
    expect(row.split('data-action="ouvrir-panier"')[1]).not.toContain('vt-action-n');
    const page = pagePanier();
    expect(page).toContain('data-role="panier-vide"');
    expect(page).toContain('Votre panier est vide');
    expect(page).not.toContain('data-role="panier-liste"');
    expect(page.match(/class="vt-primbtn"/g) ?? []).toHaveLength(1);
    expect(page).toContain('data-action="couche-fermer">Voir les produits');
  });

  it("ANOTHER boutique's panier never counts here — intent does not bleed across shops", () => {
    togglePanier('chez-binta-2', 'p2');
    expect(chip(html()).split('data-action="ouvrir-panier"')[1]).not.toContain('vt-action-n');
    expect(pagePanier()).toContain('data-role="panier-vide"');
  });

  it('the row is under her header and before her articles — never a tall band before the merchandise', () => {
    const page = html();
    expect(page).not.toContain('data-role="vitrine-panier"');
    const i = page.indexOf('data-role="vitrine-actions-slot"');
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(page.indexOf('data-role="vitrine-a-la-une"'));
  });

  it('« Mon compte » joins the row only where an account road exists; her name is escaped and spoken, its letter shown', () => {
    expect(html()).not.toContain('data-action="compte"');
    const avec = renderVitrineReady(SF as never, TRUST as never, { compte: { prenom: '<b>awa' } } as never, {}, prods() as never, 'classique');
    const compte = avec.split('data-action="compte"')[1]!.split('</button>')[0]!;
    expect(compte).toContain('data-role="mon-compte"');
    expect(compte).not.toContain('data-invitee');
    expect(compte).toContain('&lt;b&gt;awa');
    expect(compte).not.toContain('<b>');
    expect(compte).toContain('<span class="vt-action-mot">Mon compte</span>');
    const invitee = renderVitrineReady(SF as never, TRUST as never, { compte: {} } as never, {}, prods() as never, 'classique');
    expect(invitee.split('data-action="compte"')[1]!.split('</button>')[0]).toContain('data-invitee=""');
  });
});

describe('B14 « Mon panier » — her saved articles, one price each, NO TOTAL', () => {
  it('each saved article is a row in HER order, with its price and « Disponible »; nothing summed', () => {
    togglePanier('chez-awa-1', 'p2');
    togglePanier('chez-awa-1', 'p1');
    const page = pagePanier();
    const rows = page.match(/data-role="panier-article" data-pid="(p\d)"/g) ?? [];
    expect(rows).toEqual(['data-role="panier-article" data-pid="p2"', 'data-role="panier-article" data-pid="p1"']);
    expect((page.match(/FCFA/g) ?? []).length).toBe(2); // two articles, two prices, no sum
    expect(page.match(/data-etat="dispo"/g) ?? []).toHaveLength(2);
    expect(page).toContain('La livraison et le total s’affichent avant le paiement.');
  });

  it('every row opens its own page and carries a « retirer » naming the article', () => {
    togglePanier('chez-awa-1', 'p2');
    const page = pagePanier();
    expect(page).toMatch(/<button type="button" class="vt-ligne-vis" data-action="produit" data-pid="p2">/);
    expect(page).toContain('data-action="panier" data-pid="p2" aria-label="Retirer Article 2 du panier"');
  });

  it('B15 — an épuisé article STAYS, tagged, cannot be opened, and the page says the panier changed', () => {
    togglePanier('chez-awa-1', 'p1');
    togglePanier('chez-awa-1', 'p3');
    const page = pagePanier(prods([{ pid: 'p3', inStock: false }]));
    const p3 = page.split('data-pid="p3"')[1]!.split('</li>')[0]!;
    expect(p3).toContain('data-etat="epuise"');
    expect(p3).toContain('Épuisé pour le moment');
    expect(page).toMatch(/<button type="button" class="vt-ligne-vis" aria-disabled="true" disabled>/);
    expect(page).toContain('data-role="panier-change"');
    expect(page).toContain('Un article ne peut pas être acheté pour le moment.');
    expect(panierOf('chez-awa-1')).toEqual(['p1', 'p3']); // nothing leaves by itself
  });

  it('B15 — a saved pid the boutique no longer lists is ONE plain line she can remove — and storage is untouched', () => {
    togglePanier('chez-awa-1', 'p2');
    togglePanier('chez-awa-1', 'fantome');
    const page = pagePanier();
    expect(page).toContain('data-role="panier-absent" data-pid="fantome"');
    expect(page).toContain('Un article n’est plus proposé par cette boutique.');
    expect(page).toContain('data-action="panier" data-pid="fantome">Retirer');
    expect(page).toContain('data-role="panier-change"');
    expect(panierOf('chez-awa-1')).toEqual(['p2', 'fantome']);
  });

  it('on a read that could not describe everything, an unknown pid is « not loaded », never « plus proposé » (a failed read is not an absence)', () => {
    togglePanier('chez-awa-1', 'p2');
    togglePanier('chez-awa-1', 'fantome');
    const page = pagePanier(prods(), true);
    expect(page).not.toContain('data-role="panier-absent"');
    expect(page).not.toContain('data-role="panier-change"');
    expect(page).toContain('data-role="panier-non-charges"');
    expect(page).toContain('Ils restent dans votre panier.');
  });

  it('two changes are counted in words, never as a bare figure', () => {
    togglePanier('chez-awa-1', 'p3');
    togglePanier('chez-awa-1', 'fantome');
    const page = pagePanier(prods([{ pid: 'p3', inStock: false }]));
    expect(page).toContain('2 articles ne peuvent pas être achetés pour le moment.');
  });
});

/**
 * R4-16 (pack B15 « Votre panier a changé ») — a price that changed since she
 * saw it is named on its row with the price she saw; the page says so in the
 * pack's order (what she cannot buy, then the prices, then that the others
 * stay); and her yes to the new price comes before any road to paying it.
 * Nothing leaves her panier by itself, and still no total.
 */
describe('R4-16 — a price that changed since she saw it: named, kept, and agreed to before paying', () => {
  const NNBSP = '\u202f';
  const rangee = (page: string, pid: string): string => page.split(`data-role="panier-article" data-pid="${pid}"`)[1]!.split('</li>')[0]!;
  it('the changed article is named on its row with the price she saw; today\'s price is the row\'s price; the pay road waits for her yes', () => {
    togglePanier('chez-awa-1', 'p1', 1_000);
    togglePanier('chez-awa-1', 'p2', 2_000);
    const page = pagePanier(prods([{ pid: 'p1', priceFcfa: 1_500 }]));
    const p1 = rangee(page, 'p1');
    expect(p1).toContain(`<span class="vt-ligne-prix"><v>1${NNBSP}500${NNBSP}FCFA</v></span>`);
    expect(p1).toContain(`data-etat="prix">Prix actualisé · avant <v>1${NNBSP}000${NNBSP}FCFA</v></span>`);
    expect(rangee(page, 'p2')).toContain('data-etat="dispo"');
    expect(page).toContain('data-role="panier-change"');
    expect(page).toContain('Le prix d’un article a changé. Vérifiez-le avant de payer.');
    expect(page).toContain('Vos autres articles restent dans votre panier.');
    expect(page).not.toContain('data-action="panier-payer"');
    expect(page).toContain('<button type="button" class="vt-primbtn" data-action="panier-accepter-prix" data-prix="p1:1500">Accepter le nouveau prix</button>');
    expect(page).toContain('Continuer mes achats');
    expect(page).not.toContain('Total');
    expect(panierOf('chez-awa-1')).toEqual(['p1', 'p2']); // nothing leaves by itself
  });

  it('once she accepts, the price she saw is today\'s: no tag, no alert, and the pay-together button is back', () => {
    togglePanier('chez-awa-1', 'p1', 1_000);
    togglePanier('chez-awa-1', 'p2', 2_000);
    accepterPrix('chez-awa-1', new Map([['p1', 1_500]]));
    const page = pagePanier(prods([{ pid: 'p1', priceFcfa: 1_500 }]));
    expect(page).not.toContain('data-etat="prix"');
    expect(page).not.toContain('data-role="panier-change"');
    expect(page).toContain('Payer les 2 articles ensemble');
  });

  it('a price that went DOWN is a change too, said the same calm way', () => {
    togglePanier('chez-awa-1', 'p1', 1_000);
    togglePanier('chez-awa-1', 'p2', 2_000);
    const page = pagePanier(prods([{ pid: 'p1', priceFcfa: 800 }]));
    expect(page).toContain(`data-etat="prix">Prix actualisé · avant <v>1${NNBSP}000${NNBSP}FCFA</v>`);
    expect(page).toContain('data-prix="p1:800"');
  });

  it('two changed prices: counted in words, one button for both, carrying exactly the prices the page showed', () => {
    togglePanier('chez-awa-1', 'p1', 1_000);
    togglePanier('chez-awa-1', 'p2', 2_000);
    togglePanier('chez-awa-1', 'p3', 3_000);
    const page = pagePanier(prods([{ pid: 'p1', priceFcfa: 1_200 }, { pid: 'p3', priceFcfa: 3_300 }]));
    expect(page).toContain('Le prix de 2 articles a changé. Vérifiez-les avant de payer.');
    expect(page).toContain('data-prix="p1:1200,p3:3300">Accepter les nouveaux prix</button>');
    expect(page.match(/data-etat="prix"/g) ?? []).toHaveLength(2);
  });

  it('in the pack\'s order: what she cannot buy, then the prices, then that the others stay', () => {
    togglePanier('chez-awa-1', 'p1', 1_000);
    togglePanier('chez-awa-1', 'p2', 2_000);
    togglePanier('chez-awa-1', 'p3', 3_000);
    const page = pagePanier(prods([{ pid: 'p1', priceFcfa: 1_100 }, { pid: 'p3', inStock: false }]));
    const alerte = page.split('data-role="panier-change"')[1]!.split('</div>')[0]!;
    const i = alerte.indexOf('Un article ne peut pas être acheté pour le moment.');
    const j = alerte.indexOf('Le prix d’un article a changé.');
    const k = alerte.indexOf('Vos autres articles restent dans votre panier.');
    expect(i).toBeGreaterThan(-1);
    expect(j).toBeGreaterThan(i);
    expect(k).toBeGreaterThan(j);
  });

  it('only an article she could pay now is called changed: never an épuisé one, never one already ordered', async () => {
    const { garderPanierPaye } = await import('../src/cliente/panier-port');
    togglePanier('chez-awa-1', 'p1', 1_000);
    togglePanier('chez-awa-1', 'p2', 2_000);
    togglePanier('chez-awa-1', 'p3', 3_000);
    garderPanierPaye(
      { groupId: 'grp-1', holderRef: 'h', at: '2026-12-16T00:00:00.000Z', slug: 'chez-awa-1', articles: [{ orderId: 'o-2', buyerRef: 'r', nom: 'Article 2', pid: 'p2' }] },
      localStorage,
    );
    const page = pagePanier(prods([{ pid: 'p2', priceFcfa: 2_500 }, { pid: 'p3', priceFcfa: 3_500, inStock: false }]));
    expect(page).not.toContain('data-etat="prix"');
    expect(page).not.toContain('data-action="panier-accepter-prix"');
    expect(rangee(page, 'p3')).toContain('data-etat="epuise"');
  });

  it('one article she can buy, its price changed: her yes before « Ouvrir l’article »', () => {
    togglePanier('chez-awa-1', 'p1', 1_000);
    const page = pagePanier(prods([{ pid: 'p1', priceFcfa: 1_250 }]));
    expect(page).toContain('data-action="panier-accepter-prix" data-prix="p1:1250"');
    expect(page).not.toContain('Ouvrir l’article</button>');
    expect(page).not.toContain('Vos autres articles restent'); // no others to keep
  });

  it('an article kept before prices were noted is never called changed (no price, no claim)', () => {
    togglePanier('chez-awa-1', 'p1');
    togglePanier('chez-awa-1', 'p2');
    expect(prixVu('chez-awa-1', 'p1')).toBeUndefined();
    const page = pagePanier(prods([{ pid: 'p1', priceFcfa: 9_999 }]));
    expect(page).not.toContain('data-etat="prix"');
    expect(page).toContain('Payer les 2 articles ensemble');
  });
});

describe('PAYER-TOUT-1 — « Payer les N articles ensemble »: one button, only when there are two to ten to pay', () => {
  it('two in-stock articles ⇒ the page carries ONE pay-together button naming the count, and no amount', () => {
    togglePanier('chez-awa-1', 'p1');
    togglePanier('chez-awa-1', 'p2');
    const page = pagePanier();
    expect(page.match(/data-action="panier-payer"/g) ?? []).toHaveLength(1);
    expect(page).toContain('Payer les 2 articles ensemble');
    expect(page).toContain('Continuer mes achats');
    expect((page.match(/FCFA/g) ?? []).length).toBe(2);
    // the boutique itself never carries the pay button — it lives on her panier page
    expect(html()).not.toContain('data-action="panier-payer"');
  });

  it('one in-stock article (the other épuisé) ⇒ NO pay button: « Ouvrir l’article » opens its own page', () => {
    togglePanier('chez-awa-1', 'p1');
    togglePanier('chez-awa-1', 'p3');
    const page = pagePanier(prods([{ pid: 'p3', inStock: false }]));
    expect(page).not.toContain('data-action="panier-payer"');
    expect(page).toContain('<button type="button" class="vt-primbtn" data-action="produit" data-pid="p1">Ouvrir l’article</button>');
  });

  it('nothing she can buy now ⇒ « Voir les produits » back to the boutique', () => {
    togglePanier('chez-awa-1', 'p3');
    const page = pagePanier(prods([{ pid: 'p3', inStock: false }]));
    expect(page).not.toContain('data-action="panier-payer"');
    expect(page).toContain('<button type="button" class="vt-primbtn" data-action="couche-fermer">Voir les produits</button>');
  });

  it('more than ten ⇒ the bound said plainly and no button the service would refuse', async () => {
    const { PANIER_PAYER_MAX } = await import('../src/vitrine/render');
    const many = Array.from({ length: PANIER_PAYER_MAX + 1 }, (_, i) => ({
      pid: `q${i}`, name: `Q ${i}`, priceFcfa: 500, inStock: true, assetRefs: [HERO],
    }));
    const sf = { ...SF, curatedItems: many.map((m) => m.pid), featuredItems: [] };
    for (const m of many) togglePanier('chez-awa-1', m.pid);
    const page = renderCouchePanier(sf as never, many as never);
    expect(page).not.toContain('data-action="panier-payer"');
    expect(page).toContain('data-role="panier-trop"');
    expect(page).toContain(`Vous pouvez payer ${PANIER_PAYER_MAX} articles au plus en une fois.`);
    togglePanier('chez-awa-1', 'q0');
    expect(renderCouchePanier(sf as never, many as never)).toContain(`Payer les ${PANIER_PAYER_MAX} articles ensemble`);
  });

  it('the pids it sends are her kept, IN-STOCK articles, in her order — never an épuisé one', async () => {
    const { pidsAPayer } = await import('../src/vitrine/render');
    togglePanier('chez-awa-1', 'p3');
    togglePanier('chez-awa-1', 'p1');
    togglePanier('chez-awa-1', 'p2');
    expect(pidsAPayer(SF as never, prods([{ pid: 'p2', inStock: false }]) as never)).toEqual(['p3', 'p1']);
  });

  it('never offers to pay again what her phone records as already ordered in THIS boutique (verifier minor 1)', async () => {
    const { pidsAPayer } = await import('../src/vitrine/render');
    const { garderPanierPaye } = await import('../src/cliente/panier-port');
    togglePanier('chez-awa-1', 'p1');
    togglePanier('chez-awa-1', 'p2');
    togglePanier('chez-awa-1', 'p3');
    garderPanierPaye(
      {
        groupId: 'grp-1',
        holderRef: 'h',
        at: 'T',
        slug: 'chez-awa-1',
        articles: [
          { orderId: 'o1', buyerRef: 'r1', nom: 'Article 1', pid: 'p1' },
          { orderId: 'o2', buyerRef: 'r2', nom: 'Article 2', pid: 'p2' },
        ],
      },
      localStorage,
    );
    expect(pidsAPayer(SF as never, prods() as never)).toEqual(['p3']);
    const page = pagePanier();
    expect(page).not.toContain('data-action="panier-payer"');
    expect(page.match(/data-etat="commande"/g) ?? []).toHaveLength(2); // « Déjà commandé », said
    // …and its row does not open the purchase page again (verifier 7a minor)
    expect(page).not.toContain('data-action="produit" data-pid="p1"');
    expect(page).not.toContain('data-action="produit" data-pid="p2"');
    // an ordered article that now reads épuisé is not « a change »: no alarm while her money moves (verifier 7a major)
    const epuiseApres = pagePanier(prods([{ pid: 'p1', inStock: false }]));
    expect(epuiseApres).not.toContain('data-role="panier-change"');
    // COMMANDES-GARDEES-1 — a later panier in ANOTHER boutique keeps this one's record…
    garderPanierPaye(
      { groupId: 'grp-2', holderRef: 'h', at: 'T', slug: 'une-autre-9999', articles: [{ orderId: 'o9', buyerRef: 'r9', nom: 'X', pid: 'p1' }] },
      localStorage,
    );
    expect(pidsAPayer(SF as never, prods() as never)).toEqual(['p3']);
    // …and that other boutique's record never hides this one's articles.
    localStorage.removeItem('sp-paniers-payes:v1');
    garderPanierPaye(
      { groupId: 'grp-2', holderRef: 'h', at: 'T', slug: 'une-autre-9999', articles: [{ orderId: 'o9', buyerRef: 'r9', nom: 'X', pid: 'p1' }] },
      localStorage,
    );
    expect(pidsAPayer(SF as never, prods() as never)).toEqual(['p1', 'p2', 'p3']);
  });
});

describe('the button — every in-stock article can be put in the panier from the ONE disc beside its price, and a kept one shows it', () => {
  // PANIER-BOUTON-1 (founder 2026-09-20): the white chip on the art is gone;
  // the deep-ink disc in the price row IS the add-to-panier button.
  it('in-stock tiles carry the panier button IN THE PRICE ROW; a stored pid renders it pressed', () => {
    togglePanier('chez-awa-1', 'p3');
    const page = html();
    // The TILE button (<button> class vt-tile-pan… — a real button since
    // AUDIT-4 B-06), not her panier page's « retirer » —
    // both carry the same action, only the button shows the pressed state.
    expect(page).toMatch(/<div class="vt-tile-price"[^>]*><v>[^<]*<\/v><\/div><button type="button" class="vt-tile-pan vt-pan-on"[^>]*data-action="panier" data-pid="p3"[^>]*aria-pressed="true"/);
    expect(page).toMatch(/<div class="vt-tile-price"[^>]*><v>[^<]*<\/v><\/div><button type="button" class="vt-tile-pan"[^>]*data-action="panier" data-pid="p2"[^>]*aria-pressed="false"/);
    // The featured card (p1) carries the same button beside ITS price.
    expect(page).toMatch(/<div class="vt-featured-pricerow"><b class="vt-featured-price"[^>]*><v>[^<]*<\/v><\/b><button type="button" class="vt-tile-pan"[^>]*data-action="panier" data-pid="p1"/);
  });

  it('the art carries the heart alone — no white chip, no WhatsApp tap, no decorative « go » disc left behind', () => {
    const page = html();
    expect(page).not.toContain('class="vt-pan"');
    expect(page).not.toContain('class="vt-pan vt-pan-on"');
    expect(page).not.toContain('vt-wa');
    expect(page).not.toContain('vt-tile-go');
    // every panier action on the page is a button in a price row, never on the
    // art — and the art wraps must actually be FOUND (verifier MINOR: a loop
    // over zero matches would pass while a chip crept back onto the photo)
    const arts = page.match(/<div class="vt-artwrap">[\s\S]*?<\/div><div class="vt-tile-body">/g) ?? [];
    expect(arts.length).toBeGreaterThanOrEqual(2); // at least p2 and p3 in the grid
    for (const art of arts) expect(art).not.toContain('data-action="panier"');
    const featuredArts = page.match(/<div class="vt-featured-artwrap">[\s\S]*?<\/div><div class="vt-featured-body">/g) ?? [];
    expect(featuredArts.length).toBe(1);
    for (const art of featuredArts) expect(art).not.toContain('data-action="panier"');
  });

  it('an épuisé tile carries NO panier button — a dead add would lie', () => {
    const page = html(prods([{ pid: 'p3', inStock: false }]));
    expect(page).not.toContain('data-action="panier" data-pid="p3"');
  });
});

describe('the geometry laws the verifier held this slice to, pinned at the source', () => {
  it('the row\'s « retirer » and the three chips honor the 48px touch floor; the retired band left no rule behind', async () => {
    const { VITRINE_STYLES } = await import('../src/vitrine/styles');
    // its own rule, not the button reset that lists it last
    const retirer = /\n {2}\.vt-ligne-retirer \{[^}]*\}/.exec(VITRINE_STYLES)?.[0] ?? '';
    expect(retirer).toContain('width: 48px');
    expect(retirer).toContain('min-height: 48px');
    const action = /\.vt-action \{[^}]*\}/.exec(VITRINE_STYLES)?.[0] ?? '';
    expect(action).toContain('min-height: 48px');
    expect(action).toContain('box-sizing: border-box');
    const retour = /\.vt-couche-retour \{[^}]*\}/.exec(VITRINE_STYLES)?.[0] ?? '';
    expect(retour).toContain('min-height: 48px');
    // the « Retirer » of a line the boutique no longer lists, too (verifier 7a minor)
    const absente = /\.vt-couche \.vt-ligne-absente-retirer \{[^}]*\}/.exec(VITRINE_STYLES)?.[0] ?? '';
    expect(absente).toContain('height: 48px');
    expect(VITRINE_STYLES).not.toMatch(/\.vt-pan-retirer/);
    expect(VITRINE_STYLES).not.toMatch(/\.vt-panier \{/);
  });

  it('PANIER-BOUTON-1 — the price-row BUTTON honors the 44px touch floor — the 34px deep-ink disc is only the drawing; on = white disc, accent ring', async () => {
    const { VITRINE_STYLES } = await import('../src/vitrine/styles');
    const rule = /\.vt-tile-pan \{[^}]*\}/.exec(VITRINE_STYLES)?.[0] ?? '';
    expect(rule).toContain('width: 44px');
    expect(rule).toContain('height: 44px');
    const disc = /\.vt-tile-pan::before \{[^}]*\}/.exec(VITRINE_STYLES)?.[0] ?? '';
    expect(disc).toContain('width: 34px');
    expect(disc).toContain('background: var(--vt-deep)');
    const on = /\.vt-tile-pan\.vt-pan-on::before \{[^}]*\}/.exec(VITRINE_STYLES)?.[0] ?? '';
    expect(on).toContain('background: #FFFFFF');
    expect(on).toContain('var(--vt-accent)');
    // the retired chips left no rule behind — dead CSS is part of the removal
    expect(VITRINE_STYLES).not.toMatch(/\.vt-pan \{/);
    expect(VITRINE_STYLES).not.toMatch(/\.vt-wa \{/);
    expect(VITRINE_STYLES).not.toMatch(/\.vt-tile-go \{/);
  });

  it('a store holding the same pid twice renders it once (dedupe on load)', () => {
    localStorage.setItem('shopplus.panier.v1', JSON.stringify({ 'chez-awa-1': ['p2', 'p2'] }));
    resetPanierCache();
    expect(panierOf('chez-awa-1')).toEqual(['p2']);
  });
});

describe('applyPanierState — every chip carrying the pid flips (the favourites twin-sync law)', () => {
  it('flips class and aria-pressed on all matching chips, and only those', () => {
    const made: { classes: Set<string>; attrs: Map<string, string> }[] = [];
    const el = () => {
      const e = {
        classes: new Set<string>(),
        attrs: new Map<string, string>(),
        classList: { toggle: (c: string, on: boolean) => void (on ? e.classes.add(c) : e.classes.delete(c)) },
        setAttribute: (k: string, v: string) => void e.attrs.set(k, v),
      };
      made.push(e);
      return e;
    };
    const twins = [el(), el()];
    const scope = {
      querySelectorAll: (sel: string) =>
        sel.includes('data-pid="p2"') ? (twins as never) : ([] as never),
    };
    applyPanierState(scope as never, 'p2', true);
    for (const e of made) {
      expect(e.classes.has('vt-pan-on')).toBe(true);
      expect(e.attrs.get('aria-pressed')).toBe('true');
    }
  });
});
