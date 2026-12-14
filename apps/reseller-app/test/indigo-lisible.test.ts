import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sharedColour, shopColour } from '../src/ui/couleurs';
import { K_RAW_STYLES, K_SANS_JETON } from '../src/vitrine/customize/k-styles';

/**
 * MODERN INDIGO, READ IN THE SUN (founder's card 2026-12-13). The palette moved
 * in one place (src/ui/couleurs.ts); these are the text/ground pairs the
 * screens actually paint, measured against WCAG's 4.5:1 for text and 3:1 for a
 * field's boundary. The pack's plain muted (#64748B) holds 4.5:1 only on white
 * and canvas, which is why secondary text reads the strong muted: the pills sit
 * on the neutral ground and Personnaliser still has its sand grounds.
 */

const lum = (hex: string): number => {
  const lin = (i: number): number => {
    const x = parseInt(hex.slice(i, i + 2), 16) / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5);
};
const ratio = (a: string, b: string): number => {
  const [la, lb] = [lum(a), lum(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

describe('MODERN INDIGO — every text the app paints keeps 4.5:1 on its ground', () => {
  const texte: Array<[string, string, string]> = [
    ['sub on paper', sharedColour.sub, sharedColour.paper],
    ['sub on card', sharedColour.sub, sharedColour.card],
    ['sub on the neutral ground (preview banner)', sharedColour.sub, sharedColour.dim],
    ['sub on the sand track (Personnaliser segments)', sharedColour.sub, K_SANS_JETON.piste],
    ['sub on the listen block', sharedColour.sub, K_SANS_JETON.ecoute],
    ['sub on the record sheet', sharedColour.sub, K_SANS_JETON.feuille],
    ['sub on the empty slot', sharedColour.sub, K_SANS_JETON.creme],
    ['muted pill text on its pill', sharedColour.mutedFg, sharedColour.mutedBg],
    ['muted chip text on the chip ground', sharedColour.mutedFg, sharedColour.dim],
    ['body on paper', sharedColour.body, sharedColour.paper],
    ['ink on paper', sharedColour.ink, sharedColour.paper],
    ['ok on its ground', sharedColour.okFg, sharedColour.okBg],
    ['waiting on its ground', sharedColour.warnFgAlt, sharedColour.warnBg],
    ['waiting (deep) on its ground', sharedColour.warnFg, sharedColour.warnBg],
    ['danger on its ground', sharedColour.dangerFg, sharedColour.dangerBg],
    ['button word on the accent', shopColour.onPrimary, shopColour.primary],
    ['deep accent on the soft accent', shopColour.deep, shopColour.soft],
  ];
  for (const [nom, fg, bg] of texte) {
    it(nom, () => {
      expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe('MODERN INDIGO — a field she types in has a boundary she can see (3:1)', () => {
  it('the field boundary role holds 3:1 on the card and on the paper', () => {
    expect(ratio(sharedColour.hairlineInput, sharedColour.card)).toBeGreaterThanOrEqual(3);
    expect(ratio(sharedColour.hairlineInput, sharedColour.paper)).toBeGreaterThanOrEqual(3);
  });

  it('the price, profile and Personnaliser fields read that role — not the decorative border', () => {
    const app = readFileSync(join(import.meta.dirname, '..', 'App.tsx'), 'utf8');
    // PIN EVOLVED (REDESIGN-R4 phase 3): the price field left App.tsx with Ma
    // Vitrine's cards; the one she types her amount in is the amount sheet's.
    const feuille = readFileSync(join(import.meta.dirname, '..', 'src', 'ui', 'feuille-marge.tsx'), 'utf8');
    for (const [source, style] of [[feuille, 'champ'], [app, 'profilInput']] as const) {
      const corps = new RegExp(`  ${style}: \\{([\\s\\S]*?)\\n  \\}`).exec(source)?.[1] ?? 'STYLE NOT FOUND';
      expect(corps, style).toContain('borderColor: sharedColour.hairlineInput');
    }
    expect((K_RAW_STYLES.fieldInput as { borderColor: string }).borderColor).toBe(sharedColour.hairlineInput);
  });
});
