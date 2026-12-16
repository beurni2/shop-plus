import { describe, expect, it } from 'vitest';
import { renderC3, renderC4, renderGeoCarte, type C3State } from '../src/cliente/screens';
import { composeQuote, ROBE } from '../src/cliente/seed';

/**
 * GEO-ACHAT-1 — the position block's four faces on C3. The render never sees
 * a coordinate (C3State carries only the face — the type is the proof), so
 * these tests hold the FACES to their words: the quiet offer, the search
 * under way, the kept pin with its consent sentence and its way out, and the
 * refusal that gates nothing. The driven proof on the live page — grant,
 * deny, retirer, and the pin's exact bytes on the order wire — is
 * e2e/checkout-real.spec.ts's GEO walk.
 */
const BASE: C3State = {
  zone: 'Gounghin', zoneFiltre: '', zoneEdition: false, repere: 'Face à la pharmacie',
  phone: '70 12 34 56', voice: 'idle', recTime: '0:00', geo: 'repos', carte: null, canContinue: true,
};

describe('renderC3 — the position block (GEO-ACHAT-1)', () => {
  it('repos: one quiet offer, pressable, below the voice road', () => {
    const html = renderC3(BASE);
    expect(html).toContain('data-action="geo-demander"');
    expect(html).toContain('Ajouter une position GPS');
    // TUILES-PRIVEES-1 (F-24) — consent is stated BEFORE the map opens, and it
    // names both roads: the point to the rider alone, the map from OpenStreetMap.
    expect(html).toContain('Le point exact va à l’équipe Séra et à votre livreur. Son appli de cartes peut s’en servir. La carte autour vient d’OpenStreetMap.');
    // It belongs to « où livrer ? »: after the voice block, before her number.
    const geoAt = html.indexOf('geo-demander');
    expect(geoAt).toBeGreaterThan(html.indexOf('voix-ouvrir'));
    expect(geoAt).toBeLessThan(html.indexOf('>Téléphone</label>'));
  });

  it('encours: the search is named, and the offer button is gone', () => {
    const html = renderC3({ ...BASE, geo: 'encours' });
    expect(html).toContain('data-role="geo-cours"');
    expect(html).toContain('Recherche de votre position…');
    expect(html).not.toContain('data-action="geo-demander"');
  });

  it('faite: the consent sentence rides the kept pin, and RETIRER is its way out', () => {
    const html = renderC3({ ...BASE, geo: 'faite' });
    expect(html).toContain('data-role="geo-done"');
    expect(html).toContain('Position ajoutée. Le point exact va à l’équipe Séra et à votre livreur. Son appli de cartes peut s’en servir.');
    expect(html).toContain('data-action="geo-retirer"');
  });

  it('refus: honest, calm, and NEVER a gate — the CTA stays live', () => {
    const html = renderC3({ ...BASE, geo: 'refus' });
    expect(html).toContain('data-role="geo-refus"');
    // REDESIGN-R4 B33 — what happened, the road that still works, and one
    // more try (the same one-tap act; no new permission is asked of her).
    expect(html).toContain('Position non disponible.');
    expect(html).toContain('Vous pouvez indiquer votre quartier et un repère.');
    const refus = html.slice(html.indexOf('data-role="geo-refus"'));
    expect(refus).toContain('<button class="cl-geo-retirer" data-action="geo-demander">Réessayer</button>');
    // The refusal face and a pressable « Continuer » coexist: the pin is
    // comfort, never a gate (the quartier-list law, applied to GPS).
    expect(html).toContain('data-action="continuer-c3"');
    // PIN EVOLVED (R4-SUITE): a grey « Vérifier la livraison » is aria-disabled now (it keeps the tap).
    expect(html).not.toContain('data-action="continuer-c3" aria-disabled');
    expect(html).not.toContain('data-action="continuer-c3" disabled');
  });
});

describe('renderC3 — the carte face (GEO-ACHAT-2)', () => {
  const CARTE: C3State = { ...BASE, geo: 'carte', carte: { lat: 12.371532, lng: -1.519931 } };

  it('the reference anatomy (GEO-CARTE-PRO): full-bleed view, fixed pin, the pill instruction, floating annuler + recentre, the live coordinates, one confirm', () => {
    // The face is a TOP layer the flow paints BESIDE the screen (inside
    // `.cl-screen` its entry animation's transform would capture the
    // position:fixed — driven red on the real build), so the walk composes
    // the two exactly as the flow does.
    const carte = renderGeoCarte(CARTE, CARTE.carte!);
    expect(renderC3(CARTE)).not.toContain('data-role="geo-carte"');
    expect(carte).toContain('data-role="geo-carte"');
    // The view she drags: the tile layer, the centre pin, the one instruction.
    expect(carte).toContain('data-role="geo-vue"');
    expect(carte).toContain('data-role="geo-tuiles"');
    expect(carte).toContain('cl-geo-epingle');
    expect(carte).toContain('Déplacez la carte pour placer le point');
    // Floating chrome: the × way out and the viseur back to her fix.
    expect(carte).toContain('data-action="geo-carte-annuler"');
    expect(carte).toContain('aria-label="Annuler"');
    expect(carte).toContain('data-action="geo-recentrer"');
    expect(carte).toContain('aria-label="Revenir à ma position"');
    // The sheet: the candidate's coordinates spoken (five decimals), one
    // primary confirm in the reference's own words.
    expect(carte).toContain('data-role="geo-coords"');
    expect(carte).toContain('12.37153, -1.51993');
    expect(carte).toContain('data-action="geo-confirmer"');
    expect(carte).toContain('Confirmer ce lieu');
    // The tiles are OSM's raster, never the retired embed; their credit rides.
    expect(carte).toContain('© OpenStreetMap');
    expect(carte).not.toContain('openstreetmap.org/export/embed.html');
    expect(carte).not.toContain('<iframe');
  });

  it('her quartier and repère live IN the sheet while the face stands — each role exactly once across screen + face, in BOTH quartier states', () => {
    // QUARTIER-CHOISI — with a zone chosen the sheet carries the FOLDED row,
    // not the picker; without one it carries the picker. Either way each
    // role exists exactly once, so the standing handlers never find a twin.
    const carteChoisi = renderGeoCarte(CARTE, CARTE.carte!);
    const choisi = renderC3(CARTE) + carteChoisi;
    expect(carteChoisi).toContain('data-role="zone-choisie"');
    expect(carteChoisi).toContain('data-role="repere"');
    for (const role of ['data-role="zone-choisie"', 'data-role="repere"']) {
      expect(choisi.split(role).length - 1).toBe(1);
    }
    expect(choisi).not.toContain('data-role="quartier-filtre"');

    const SANS_ZONE: C3State = { ...CARTE, zone: null };
    const carteSans = renderGeoCarte(SANS_ZONE, SANS_ZONE.carte!);
    const sans = renderC3(SANS_ZONE) + carteSans;
    expect(carteSans).toContain('data-role="quartier-filtre"');
    expect(carteSans).toContain('data-role="quartier-chips"');
    for (const role of ['data-role="quartier-filtre"', 'data-role="quartier-chips"', 'data-role="repere"']) {
      expect(sans.split(role).length - 1).toBe(1);
    }
    // And with the face down, the page's own fields stand in the body: the
    // quartier field that opens its sheet (REDESIGN-R4 B29), and the repère.
    const repos = renderC3({ ...BASE, zone: null });
    for (const role of ['data-action="quartier-ouvrir"', 'data-role="repere"']) {
      expect(repos.split(role).length - 1).toBe(1);
    }
    expect(repos).not.toContain('data-role="quartier-filtre"');
  });

  it('behind the overlay the block keeps the searching face — never a kept pin she has not confirmed', () => {
    const html = renderC3(CARTE);
    expect(html).toContain('data-role="geo-cours"');
    expect(html).not.toContain('data-role="geo-done"');
  });

  it('no candidate, no carte — and the address blocks stay in the BODY when the face has nothing to paint on', () => {
    // The flow's layer guard requires a candidate; renderC3's own duty here
    // is to keep her quartier/repère reachable when the overlay cannot open
    // (the folded row for her chosen zone, the picker without one).
    const html = renderC3({ ...BASE, geo: 'carte', carte: null });
    expect(html).not.toContain('data-role="geo-carte"');
    expect(html).toContain('data-role="zone-choisie"');
    expect(html).toContain('data-role="repere"');
    const sans = renderC3({ ...BASE, zone: null, geo: 'carte', carte: null });
    expect(sans).toContain('data-action="quartier-ouvrir"');
  });
});

describe('the phone-only road (GEO-ACHAT-2)', () => {
  it('faite says what-happens-next: the number is the only requirement now', () => {
    const html = renderC3({ ...BASE, geo: 'faite' });
    expect(html).toContain('data-role="geo-allege"');
    expect(html).toContain('Votre numéro suffit pour continuer.');
  });

  it('« Indication en plus » is GONE — completely (founder, 2026-08-31)', () => {
    const html = renderC3(BASE);
    expect(html).not.toContain('Indication en plus');
    expect(html).not.toContain('data-role="indic"');
  });

  it('TUILES-PRIVEES-1 (F-24) — the false clause is gone from every surface: nothing in src/ says the position is « partagée seulement » while OSM tiles are fetched', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = join(import.meta.dirname, '../src');
    const tous = (d: string): string[] =>
      readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? tous(join(d, n)) : n.endsWith('.ts') ? [join(d, n)] : []));
    for (const f of [...tous(src), join(import.meta.dirname, '../i18n/catalog.json')]) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/partagée seulement|Seul votre livreur la voit/i);
    }
    // TUILES-PROXY (F-24, the founder's choice of road) — the tiles are still
    // OpenStreetMap's, which is why the sentence and the attribution name it;
    // but her phone asks OUR Worker for them, and nothing in the buyer bundle
    // names the tile host any more: a direct ask is unsayable, not just unsaid.
    for (const f of tous(src)) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/tile\.openstreetmap\.org/);
    }
    expect(readFileSync(join(src, 'geo-carte.ts'), 'utf8')).toContain('/tiles/');
  });

  it('the C4 récap on the pin road says the truth, never a fabricated quartier', () => {
    const q = composeQuote(ROBE.priceFcfa);
    const html = renderC4(q, { zone: '', repereRecap: '', positionGps: true, delivery: 'today' });
    // REDESIGN-R4 B34 — read back as a row: « Position GPS · Ajoutée ».
    expect(html).toContain('<div class="cl-revue-ligne" data-role="recap-gps"><span class="cl-revue-l">Position GPS</span><span class="cl-revue-v">Ajoutée</span></div>');
    expect(html).not.toContain('data-role="recap-quartier"');
    expect(html).not.toContain('data-role="recap-repere"');
    expect(html).not.toMatch(/gounghin/i);
    // Changing her address stays one precise tap away.
    expect(html).toContain('<button class="cl-secondaire cl-secondaire-sous" data-action="retour-c3">Modifier mon adresse</button>');
  });
});
