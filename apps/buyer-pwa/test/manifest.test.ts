import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { shopR4Colour } from '@platform/ui-tokens/shop-r4';
import { precacheEtVersion } from '../vite.config';

/**
 * INSTALLABLE-1 (AUDIT-SHOP-2 F-20) — the PWA is installable: the manifest
 * declares the 192/512 icon pair Chrome's install criteria need, the files
 * exist as real PNGs of the declared size, the page carries `theme-color`
 * and the iOS touch icon, and the SPA-fallback HEAD mirrors it. The live
 * proof (every icon served 200, and served offline after its first fetch)
 * is e2e/shell.spec.ts and e2e/hors-ligne.spec.ts.
 */

const appDir = join(import.meta.dirname, '..');
const manifest = JSON.parse(readFileSync(join(appDir, 'public/manifest.webmanifest'), 'utf8')) as {
  icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
};

/** PNG: 8-byte signature, then the IHDR chunk carries width and height. */
function dimensionsPng(chemin: string): { largeur: number; hauteur: number } {
  const octets = readFileSync(chemin);
  expect(octets.subarray(0, 8).toString('hex'), `${chemin} is not a PNG`).toBe('89504e470d0a1a0a');
  expect(octets.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return { largeur: octets.readUInt32BE(16), hauteur: octets.readUInt32BE(20) };
}

/** The colour of the top-left pixel: the first of the first row, which every PNG filter stores as it is. */
function couleurDuCoin(chemin: string): string {
  const octets = readFileSync(chemin);
  expect([octets[24], [2, 6].includes(octets[25]!)], `${chemin}: 8 bits a channel, red, green and blue`).toEqual([8, true]);
  const donnees: Buffer[] = [];
  for (let i = 8; i < octets.length; i += 12 + octets.readUInt32BE(i)) {
    if (octets.toString('latin1', i + 4, i + 8) === 'IDAT') donnees.push(octets.subarray(i + 8, i + 8 + octets.readUInt32BE(i)));
  }
  return `#${inflateSync(Buffer.concat(donnees)).subarray(1, 4).toString('hex').toUpperCase()}`;
}

describe('the manifest declares real icons', () => {
  it('the installed app\'s bar is Shop+\'s Modern Indigo too', () => {
    const brut = JSON.parse(readFileSync(join(appDir, 'public/manifest.webmanifest'), 'utf8')) as { theme_color: string };
    expect(brut.theme_color).toBe(shopR4Colour.primary);
  });

  it('192 and 512, PNG, any+maskable, relative to the manifest (one build serves any base)', () => {
    expect(manifest.icons.map((i) => i.sizes).sort()).toEqual(['192x192', '512x512']);
    for (const icone of manifest.icons) {
      expect(icone.type).toBe('image/png');
      expect(icone.purpose).toBe('any maskable');
      expect(icone.src.startsWith('/'), 'an absolute src would break one of the two hosts').toBe(false);
      const taille = Number(icone.sizes.split('x')[0]);
      const dims = dimensionsPng(join(appDir, 'public', icone.src));
      expect(dims).toEqual({ largeur: taille, hauteur: taille });
    }
  });

  // PIN EVOLVED (R4-SUITE): the browser bar is Shop+'s Modern Indigo, never the old orange (the legacy primary).
  it('the touch icon exists at 180 px and both HTML heads name it with theme-color = the primary token', () => {
    expect(dimensionsPng(join(appDir, 'public/icons/apple-touch-icon.png'))).toEqual({ largeur: 180, hauteur: 180 });
    const index = readFileSync(join(appDir, 'index.html'), 'utf8');
    const fallback = readFileSync(join(appDir, 'public/404.html'), 'utf8');
    for (const [nom, html, base] of [['index.html', index, '/'], ['404.html', fallback, '/']] as const) {
      expect(html, `${nom}: theme-color`).toContain(`<meta name="theme-color" content="${shopR4Colour.primary}" />`);
      expect(html, `${nom}: apple-touch-icon`).toContain(`<link rel="apple-touch-icon" href="${base}icons/apple-touch-icon.png" />`);
    }
  });

  // ICONES-INDIGO-1 — the bar had changed colour with the redesign, the picture on her home screen had not.
  it('the three pictures stand on that same Indigo', () => {
    for (const src of [...manifest.icons.map((i) => i.src), 'icons/apple-touch-icon.png']) {
      expect(couleurDuCoin(join(appDir, 'public', src)), src).toBe(shopR4Colour.primary);
    }
  });

  it('the icons are kept by the worker on their first fetch, never downloaded at install: the install list leaves every real icon out, and a changed icon still rolls the version', () => {
    const dist = mkdtempSync(join(tmpdir(), 'icones-'));
    for (const dossier of ['assets', 'fonts', 'icons']) mkdirSync(join(dist, dossier));
    writeFileSync(join(dist, 'index.html'), '<script type="module" crossorigin src="./assets/index-abc.js"></script>');
    writeFileSync(join(dist, 'manifest.webmanifest'), '{}');
    writeFileSync(join(dist, 'assets', 'index-abc.js'), 'entree');
    const icones = [...manifest.icons.map((i) => i.src), 'icons/apple-touch-icon.png'];
    for (const src of icones) copyFileSync(join(appDir, 'public', src), join(dist, src));
    const { fichiers, version } = precacheEtVersion(dist);
    expect(fichiers.filter((f) => f.startsWith('icons/')), 'no icon on the install list').toEqual([]);
    writeFileSync(join(dist, icones[0]!), 'autre');
    expect(precacheEtVersion(dist).version, 'a changed icon is a new worker version').not.toBe(version);
    rmSync(dist, { recursive: true, force: true });
  });
});
