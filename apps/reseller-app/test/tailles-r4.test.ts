import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * R4 SIZES (redesign phase 10b) — the app on small and edge-to-edge phones.
 *
 * WHAT THIS FILE CAN AND CANNOT SAY. Every fact below is about the SOURCE: which
 * view wraps which, which edges it keeps clear, which text may wrap. None of it
 * is a claim about where anything lands on a screen — this app has no layout
 * engine under test, the safe-area double pads nothing (its header says so),
 * and the walks may never claim appearance. Whether the tabs clear Android's
 * buttons bar is his eyes on a real phone; what is pinned here is that the
 * code asks for it, so a later edit cannot quietly undo it.
 *
 * The founder's card 2026-12-15 « Yes, add it » approved the library.
 */

const appDir = join(import.meta.dirname, '..');
const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const read = (rel: string): string => stripComments(readFileSync(join(appDir, rel), 'utf8'));
const LIB = /import\s*\{[^}]*\bSafeAreaView\b[^}]*\}\s*from\s*'react-native-safe-area-context';/;

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}
const fichiers = [...sources(join(appDir, 'src')), join(appDir, 'App.tsx')];

describe('R4 sizes — the app keeps clear of the phone bars (Android is edge to edge)', () => {
  it('no screen uses React Native\'s own SafeAreaView any more — it pads iOS only', () => {
    const rnImport = /import\s*\{([^}]*)\}\s*from\s*'react-native';/g;
    const coupables: string[] = [];
    for (const f of fichiers) {
      for (const m of readFileSync(f, 'utf8').matchAll(rnImport)) {
        if (/\bSafeAreaView\b/.test(m[1] ?? '')) coupables.push(f.replace(appDir, '.'));
      }
    }
    expect(coupables).toEqual([]);
  });

  it('the root carries the provider, and the shell and the access screens use the library\'s view', () => {
    const app = read('App.tsx');
    expect(app).toMatch(LIB);
    expect(app).toMatch(/import\s*\{[^}]*\bSafeAreaProvider\b[^}]*\}\s*from\s*'react-native-safe-area-context';/);
    // The provider wraps the whole app, above the session (one provider, at the top).
    expect(app).toMatch(/<SafeAreaProvider>\s*<AppSession /);
  });

  it('on a hub the bottom edge is the TAB BAR\'s; on every other screen the shell keeps it', () => {
    const app = read('App.tsx');
    const sansBas = /const BORDS_SANS_BAS = \[([^\]]*)\] as const;/.exec(app)?.[1] ?? 'ABSENT';
    const tous = /const BORDS_TOUS = \[([^\]]*)\] as const;/.exec(app)?.[1] ?? 'ABSENT';
    expect(sansBas.replace(/\s/g, '')).toBe("'top','left','right'");
    expect(tous.replace(/\s/g, '')).toBe("'top','left','right','bottom'");
    // The SAME condition decides both: the shell drops its bottom edge exactly
    // where the tab bar is drawn, never one without the other (a gap, or the
    // bar's inset counted twice).
    expect(app).toContain('<SafeAreaView edges={HUBS.includes(screen) ? BORDS_SANS_BAS : BORDS_TOUS} style={[styles.screen, surOpportunites && styles.screenBlanc]}>');
    expect(app).toMatch(/\{HUBS\.includes\(screen\) && \(\s*<TabBar/);
    const kit = read('src/ui/kit.tsx');
    expect(kit).toMatch(LIB);
    const tabBar = kit.slice(kit.indexOf('export function TabBar('), kit.indexOf('export function Card('));
    expect(tabBar).toContain('<SafeAreaView edges={BORD_BAS} style={styles.tabBar}>');
    expect(kit).toMatch(/const BORD_BAS = \['bottom'\] as const;/);
  });

  it('every full-screen sheet sits in the library\'s view; every see-through bottom sheet pads its card by the bottom bar', () => {
    let pleinEcran = 0;
    let fond = 0;
    for (const f of fichiers) {
      const src = read(f.replace(appDir + '/', ''));
      // EVERY <Modal> opening is classified — none may pass unread (verifier
      // MINOR, handled once). React Native's default is NOT transparent.
      const ouvertures = [...src.matchAll(/<Modal\b([^\n]*)$/gm)].map((m) => m[1] ?? '');
      if (ouvertures.length === 0) continue;
      const rel = f.replace(appDir, '.');
      let opaques = 0;
      let transparents = 0;
      for (const o of ouvertures) {
        if (/\btransparent=\{false\}/.test(o) || !/\btransparent\b/.test(o)) opaques += 1;
        else if (/\btransparent(?:=\{true\})?(?=[\s>])/.test(o)) transparents += 1;
        else throw new Error(`${rel}: a Modal this sweep cannot classify: ${o}`);
      }
      if (opaques > 0) {
        expect(src, `${rel} opens a full-screen sheet: it must import the library's view`).toMatch(LIB);
        // One page view per full-screen sheet (a dialogue or a page), counted —
        // a new sheet without one fails here, not on his phone.
        const pages = (src.match(/<SafeAreaView style=\{S\.\w+\}>/g) ?? []).length;
        expect(pages, `${rel}: ${opaques} full-screen sheet(s), ${pages} safe page view(s)`).toBe(opaques);
      }
      if (transparents > 0) {
        // A see-through sheet's card runs to the bottom edge: its padding grows
        // by the bottom bar, read from the root provider. (An empty safe view
        // inside such a Modal measures nothing on a phone — the verifier's
        // BLOCKER, read from the library's own source.)
        expect(src, `${rel}`).toMatch(/const basSur = useSafeAreaInsets\(\)\.bottom;/);
        const cartes = (src.match(/\{ paddingBottom: (?:K_RAW_STYLES|S)\.vSheetCard\.paddingBottom \+ basSur \}/g) ?? []).length;
        expect(cartes, `${rel}: ${transparents} bottom sheet(s), ${cartes} padded card(s)`).toBe(transparents);
        expect(src, `${rel}: no empty safe view left as a spacer`).not.toMatch(/<SafeAreaView edges=\{\['bottom'\]\} \/>/);
      }
      pleinEcran += opaques;
      fond += transparents;
    }
    // Read from the tree, so the sweep cannot pass by finding nothing.
    expect(pleinEcran).toBe(9);
    expect(fond).toBe(3);
  });

  it('the toast rises with the tab bar, so it never sits over the tabs', () => {
    const app = read('App.tsx');
    expect(app).toMatch(/const basSur = useSafeAreaInsets\(\)\.bottom;/);
    expect(app).toContain('<View style={[styles.toast, { bottom: styles.toast.bottom + basSur }]} pointerEvents="none">');
  });
});

describe('R4 sizes — the keyboard, the cut amounts, the short phone', () => {
  it('the account and admission forms yield to the keyboard like the rest of the app', () => {
    const app = read('App.tsx');
    // The access gate's own branch: from its band to its closing view.
    const debut = app.indexOf("const acces = decideAcces(");
    const porte = app.slice(debut, app.indexOf('</SafeAreaView>', debut));
    expect(porte.length).toBeGreaterThan(0);
    // Android: the view's height; iOS: the scroll's own insets (never both on iOS).
    expect(porte).toContain("<KeyboardAvoidingView style={styles.content} behavior={Platform.OS === 'ios' ? undefined : 'height'}>");
    expect(porte).toContain('</KeyboardAvoidingView>');
    for (const ecran of ['function EcranCompte(', 'function EcranAdmission(']) {
      const i = app.indexOf(ecran);
      const corps = app.slice(i, app.indexOf('\nfunction ', i + 10));
      expect(corps, ecran).toContain('keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets');
    }
  });

  it('a money figure is never cut: the net line wraps, the big amount shrinks to fit in one piece', () => {
    const app = read('App.tsx');
    // The accueil's « Net : X FCFA » line carries no line cap any more.
    expect(app).toMatch(/<Text style=\{styles\.homeSaleTitle\}>\s*\{tf\('ventes\.net_ligne'/);
    expect(app).not.toMatch(/homeSaleTitle\} numberOfLines/);
    const kit = read('src/ui/kit.tsx');
    expect(kit).toContain('<Text style={onAccent === true ? styles.amountHeroAccent : styles.amountHero} numberOfLines={1} adjustsFontSizeToFit>{amount}</Text>');
    // The tile's base price: one unbreakable figure in a half tile — fitted too.
    expect(app).toContain('<Text style={styles.oppTileBase} numberOfLines={1} adjustsFontSizeToFit>{formatFcfa(item.basePrice)}</Text>');
  });

  it('the base price drops under its label in a narrow tile instead of running out of it', () => {
    const app = read('App.tsx');
    const row = /margeHeadRow: \{([^}]*)\}/.exec(app)?.[1] ?? 'ABSENT';
    expect(row).toContain("flexWrap: 'wrap'");
  });

  it('the header preview gives way on a short phone, so « Appliquer » stays in the sheet', () => {
    const styles = read('src/vitrine/customize/k-styles.ts');
    const scene = /entScene: \{([^}]*)\}/.exec(styles)?.[1] ?? 'ABSENT';
    expect(scene).toContain('height: 430');
    expect(scene).toContain('flexShrink: 1');
    // The button is the card's LAST control, under the stage: if the stage
    // cannot shrink, the 86 % ceiling cuts the button, not the picture.
    const sheet = read('src/vitrine/customize/entete-sheet.tsx');
    const scenePos = sheet.indexOf('style={S.entScene}');
    const boutonPos = sheet.indexOf("t('k.entete.appliquer')");
    expect(scenePos, 'the stage must be found').toBeGreaterThan(-1);
    expect(boutonPos, 'the button must be found').toBeGreaterThan(-1);
    expect(boutonPos).toBeGreaterThan(scenePos);
  });
});
