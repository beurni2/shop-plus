import { describe, expect, it } from 'vitest';
import { composeQuote, ROBE } from '../src/cliente/seed';
import { referenceCourte, renderC8, renderC9, renderC10 } from '../src/cliente/screens';
import { CLIENTE_STYLES } from '../src/cliente/styles';

/**
 * ═══ REDESIGN-R4 B47 · B50 · B55 — HER DOOR, HER CODE, HER THANK-YOU ═══
 *
 * B47: what she checks is named, what a look at the door cannot prove is said
 * before she chooses, and « Le produit est conforme » and « Signaler un
 * problème » stand at equal weight — the same dress, one above the other.
 * B50: the code page says whose code it is. B55: the thank-you names the
 * order that ended, from this phone's own memory.
 *
 * These read the markup the renderers return; the size and ink of the two
 * door buttons stay with the browser walk (cliente.spec), which measures them.
 */

const Q = composeQuote(ROBE.priceFcfa);
const inspection = (): string => renderC8(ROBE, Q, { door: 'inspecting', pay: 'B', reason: null, duAlaPorte: 11_500 });

describe('B47 — the door check', () => {
  it('names what she checks, then says what it cannot prove, before the two ways', () => {
    const html = inspection();
    const titre = html.indexOf('Ce que vous vérifiez');
    const liste = html.indexOf('class="cl-checklist"');
    const garantie = html.indexOf('data-role="sans-garantie"');
    const chemins = html.indexOf('class="cl-door-paths"');
    expect(titre).toBeGreaterThan(-1);
    expect(titre).toBeLessThan(liste);
    expect(liste).toBeLessThan(garantie);
    expect(garantie).toBeLessThan(chemins);
    expect(html).toContain('Cela ne prouve pas que l’article est d’origine, ni qu’il marche bien.');
  });

  it('the two ways carry the pack’s words, and neither wears the primary dress', () => {
    const html = inspection();
    expect(html).toContain('data-action="porte-bon">Le produit est conforme</button>');
    expect(html).toContain('data-action="porte-probleme">Signaler un problème</button>');
    const chemins = /<div class="cl-door-paths">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
    expect(chemins.match(/<button /g)).toHaveLength(2);
    // The dress, as the stylesheet sets it: one column, and the accept way
    // white with the page's ink — no accent fill, no theme ink.
    const regle = (sel: string): string => new RegExp(`\\${sel} \\{([^}]*)\\}`).exec(CLIENTE_STYLES)?.[1] ?? '';
    expect(regle('.cl-door-paths')).toContain('grid-template-columns: 1fr;');
    expect(regle('.cl-door-good')).toContain('background: #FFFFFF;');
    expect(regle('.cl-door-good')).toContain('color: #1C1710;');
    expect(regle('.cl-door-good')).not.toContain('--vt-');
  });

  it('the category’s own checks and its refusal rule are kept', () => {
    const html = renderC8({ ...ROBE, category: 'shoes' }, Q, { door: 'inspecting', pay: 'B', reason: null });
    expect(html).toContain('La bonne pointure sur l’étiquette');
    expect(html).toContain('data-role="risque">Si vous les portez, elles sont à vous.');
  });
});

describe('B50 — her code page says whose code it is', () => {
  it('« Votre code de remise »', () => {
    expect(renderC9({ revealed: true })).toContain('Votre code de remise');
    expect(renderC9({ revealed: false })).toContain('Votre code de remise');
  });
  it('on the real road the title stands over the server’s code only — never the demo one', () => {
    const attente = renderC9({ revealed: true, reel: true });
    expect(attente).toContain('Votre code de remise');
    expect(attente).not.toContain('data-role="code-revele"');
    expect(attente).not.toContain('734');
    expect(renderC9({ revealed: true, reel: true, code: '424242' })).toMatch(/Votre code de remise[\s\S]*424/);
  });
});

describe('B55 — the thank-you names the order that ended', () => {
  it('the title, the article and its reference', () => {
    const html = renderC10({ produit: { nom: 'Robe brodée bogolan', variante: 'Taille M' }, commande: 'ord-quote-abc123' });
    expect(html).toContain('Merci pour votre achat !');
    expect(html).toMatch(/data-role="commande-suivie">[\s\S]*Robe brodée bogolan[\s\S]*Réf\./);
    // THIS order's reference, and no amount: nothing on it is computed here.
    expect(html).toContain(referenceCourte('ord-quote-abc123'));
    expect(html).not.toMatch(/FCFA|\d\s?\d{3}\b/);
    expect(html).toContain('data-action="suivi-terminer"');
  });
  it('nothing known ⇒ no card, and the page still ends', () => {
    const html = renderC10();
    expect(html).not.toContain('commande-suivie');
    expect(html).toContain('data-action="suivi-terminer"');
    expect(renderC10({ commande: '' })).not.toContain('commande-suivie');
  });
});
