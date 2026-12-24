import { describe, expect, it } from 'vitest';
import { renderC1, renderGalerie, renderSheet } from '../src/cliente/screens';
import { clienteProduit } from '../src/cliente/seed';
import { CLIENTE_STYLES } from '../src/cliente/styles';
import { renderArticleAbsent } from '../src/vitrine/render';

/**
 * REDESIGN-R4 phase 6b — the product page (B08), its photos (B09), her voice
 * note (B10), a product she cannot buy now (B11) and one no longer offered
 * (B12). The screens are walked in e2e/produit-r4.spec.ts; these pins hold the
 * markup those walks rely on.
 */

const visible = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const M = { ...clienteProduit({ name: 'Chez Aïcha Mode', slug: 'aicha-4821' }), assetRefs: ['https://svc.example/a', 'https://svc.example/a-haute', 'https://svc.example/b'] };

describe('B08 — the product page', () => {
  const html = renderC1(M, { epuise: false, sansVoix: false });

  it('makes no signature claim: no « PAGE SIGNÉE », no pill on the price', () => {
    expect(visible(html)).not.toMatch(/sign[ée]/i);
    expect(html).not.toContain('cl-pb-pill');
  });

  it('keeps the pack order: photo, price, her note, then Séra and the protection', () => {
    const at = (s: string) => html.indexOf(s);
    const ordre = [at('data-action="photo-galerie"'), at('data-role="price-band"'), at('data-role="voix"'), at('class="cl-trust"')];
    expect(ordre.every((i) => i >= 0)).toBe(true);
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
  });

  it('says only true things about delivery and payment', () => {
    const texte = visible(html);
    expect(texte).toContain('Livré par Séra, au repère choisi');
    expect(texte).toContain('Paiement protégé jusqu’à la livraison');
    expect(texte).not.toContain('inspectez');
  });

  it('« Vos protections » says nothing untrue for a buyer who paid everything first', () => {
    const texte = visible(renderSheet());
    expect(texte).toContain('Vous vérifiez à la porte');
    expect(texte).not.toContain('avant de payer');
    expect(texte).not.toContain('Payez seulement');
  });

  it('offers « Commander » enabled, and nothing to refresh', () => {
    expect(html).toMatch(/<button class="cl-cta cl-cta-c1" data-action="commander">/);
    expect(html).not.toContain('actualiser-offre');
  });
});

describe('B11 — épuisé: no « Commander », her boutique first, then « Actualiser »', () => {
  const html = renderC1(M, { epuise: true, sansVoix: false });

  it('has no « Commander », not even greyed', () => {
    expect(html).not.toContain('data-action="commander"');
    expect(html).not.toContain('cl-cta-off');
  });

  it('leads to HER boutique (her slug), then offers to read the offer again', () => {
    const voir = html.indexOf('class="cl-cta cl-cta-c1" data-action="voir-boutique" data-slug="aicha-4821"');
    const actualiser = html.indexOf('data-action="actualiser-offre"');
    expect(voir).toBeGreaterThan(-1);
    expect(actualiser).toBeGreaterThan(voir);
    const texte = visible(html);
    expect(texte).toContain('Achat impossible pour le moment.');
    // True even for a one-article boutique: no promise of « other articles ».
    expect(texte).toContain('Vous pouvez voir sa boutique.');
    expect(texte).not.toContain('autres articles');
  });
});

describe('B09 — the photos', () => {
  it('are a modal dialog with named controls', () => {
    const html = renderGalerie(M, 0);
    expect(html).toContain('role="dialog" aria-modal="true"');
    expect(html).toContain('data-action="galerie-fermer"');
    expect(html).toContain('1 sur 2');
  });

  it('form their column over the legacy « main.cl-root > div » rule (the .cl-root prefix)', () => {
    expect(CLIENTE_STYLES).toMatch(/\.cl-root \.cl-galerie \{[^}]*display: flex; flex-direction: column;/);
    expect(CLIENTE_STYLES).toContain('main.cl-root > div { display: block; }');
  });

  it('let a sideways swipe reach the gallery, and keep 48px controls', () => {
    expect(CLIENTE_STYLES).toMatch(/\.cl-galerie-scene \{[^}]*touch-action: pan-y pinch-zoom;/);
    // a mouse swipe must not select the photo: the next swipe would drag the
    // selection, the browser cancels the pointer, and the page does not turn
    expect(CLIENTE_STYLES).toMatch(/\.cl-galerie-scene \{[^}]*-webkit-user-select: none; user-select: none;/);
    expect(CLIENTE_STYLES).toMatch(/\.cl-galerie-fermer \{\s*min-height: 48px;/);
    expect(CLIENTE_STYLES).toMatch(/\.cl-galerie-nav \{\s*min-height: 48px;/);
    expect(CLIENTE_STYLES).toMatch(/\.cl-voix-play \{\s*width: 48px; height: 48px;/);
    expect(CLIENTE_STYLES).toMatch(/\.cl-c1-actualiser \{[^}]*min-height: 48px;/);
  });
});

describe('B12 — the shop link to an article no longer on sale (and its read-fault sibling)', () => {
  it('B12: the pack title, her name in the sentence, and only her boutique to go to', () => {
    const html = renderArticleAbsent('retire', 'Chez Aïcha Mode');
    expect(html).toContain('<h3>Ce produit n’est plus proposé.</h3>');
    expect(visible(html)).toContain('Chez Aïcha Mode ne vend plus cet article. Vous pouvez voir sa boutique.');
    expect(html.match(/data-action="/g)).toHaveLength(1);
    expect(html).toContain('class="vt-primbtn" data-action="voir-boutique"');
  });

  it('a read that failed just now (not B11): « Réessayer » first, as its sentence asks; her boutique second', () => {
    const html = renderArticleAbsent('indisponible', 'Chez Aïcha Mode');
    const reessayer = html.indexOf('class="vt-primbtn" data-action="reessayer"');
    const voir = html.indexOf('class="vt-ghostbtn" data-action="voir-boutique"');
    expect(reessayer).toBeGreaterThan(-1);
    expect(voir).toBeGreaterThan(reessayer);
    expect(visible(html)).toContain('Réessayez dans un instant.');
  });

  it('escapes the name it is given', () => {
    expect(renderArticleAbsent('retire', '<b>x</b>')).not.toContain('<b>x</b>');
  });
});
