import { describe, expect, it } from 'vitest';
import { renderC3, renderQuartierChips, renderQuartierFeuille } from '../src/cliente/screens';
import { QUARTIERS_OUAGADOUGOU } from '../src/cliente/quartiers-ouagadougou';

/**
 * QUARTIERS-OUAGA-1 — the C3 picker over the official list: complete when
 * untouched, narrowed as she types, and NEVER a dead end (her typed text
 * becomes choosable when the répertoire has no match). The driven proof of
 * the same behavior on the live page is e2e/checkout-real.spec.ts.
 */
const BASE = {
  zone: null, zoneFiltre: '', zoneEdition: false, repere: '', phone: '',
  voice: 'idle' as const, recTime: '0:00', geo: 'repos' as const, carte: null, canContinue: false,
};

describe('renderC3 — the quartier block', () => {
  it('REDESIGN-R4 B29 — the page asks « Quartier » with a permanent label, a helper line and ONE field that opens the sheet; no chip cloud on the page', () => {
    const html = renderC3(BASE);
    expect(html).toContain('<label class="cl-champ-label" id="cl-c3-quartier-label" for="cl-c3-quartier">Quartier</label>');
    expect(html).toMatch(/<button class="cl-field cl-field-choix" id="cl-c3-quartier" data-action="quartier-ouvrir" aria-haspopup="dialog" aria-describedby="cl-c3-quartier-aide">/);
    expect(html).toContain('<div class="cl-champ-aide" id="cl-c3-quartier-aide">Choisissez dans la liste, ou écrivez le vôtre.</div>');
    expect(html).not.toContain('data-role="quartier-filtre"');
    expect(html).not.toContain('data-action="zone"');
  });

  it('REDESIGN-R4 B30 — the sheet carries the search field and the FULL official list, nothing pressed, « Confirmer ce quartier » asleep until a chip is pressed', () => {
    const html = renderQuartierFeuille({ candidat: null, filtre: '' });
    expect(html).toContain('role="dialog" aria-modal="true" aria-labelledby="cl-feuille-titre"');
    expect(html).toContain('<h2 class="cl-sheet-title" id="cl-feuille-titre" tabindex="-1">Choisir votre quartier</h2>');
    expect(html).toContain('<label class="cl-champ-label" for="cl-quartier-filtre">Rechercher un quartier</label>');
    expect(html).toContain('id="cl-quartier-filtre" data-role="quartier-filtre"');
    for (const q of ['Rimkiéta', 'Ouaga 2000', 'Bissighin', 'Kossyam', 'Gounghin']) {
      expect(html).toContain(`data-zone="${q}"`);
    }
    expect((html.match(/data-action="zone"/g) ?? []).length).toBe(QUARTIERS_OUAGADOUGOU.length);
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).toMatch(/<button class="cl-sheet-cta cl-cta-off" data-action="quartier-confirmer" disabled>Confirmer ce quartier<\/button>/);
    expect(html).toContain('<button class="cl-feuille-annuler" data-action="feuille-annuler">Annuler</button>');
    // The scrim is « Annuler » too — never a silent keep.
    expect(html).toMatch(/^<div class="cl-scrim cl-scrim-feuille" data-action="feuille-annuler">/);
  });

  it('REDESIGN-R4 B30 — a pressed candidate SAYS it is pressed, and wakes « Confirmer ce quartier »', () => {
    const html = renderQuartierFeuille({ candidat: 'Rimkiéta', filtre: '' });
    expect(html).toContain('cl-chip cl-chip-on" data-action="zone" data-zone="Rimkiéta" aria-pressed="true"');
    expect((html.match(/aria-pressed="true"/g) ?? []).length).toBe(1);
    expect(html).toMatch(/<button class="cl-sheet-cta" data-action="quartier-confirmer">Confirmer ce quartier<\/button>/);
  });

  it('the selected quartier renders pressed, and survives a filter that no longer matches it', () => {
    const html = renderQuartierChips('Somgandé', 'pissy');
    expect(html).toContain('cl-chip-on');
    expect(html).toContain('data-zone="Somgandé"'); // the choice stays visible
    expect(html).toContain('data-zone="Pissy"');
  });

  it('typing narrows accent- and case-insensitively', () => {
    const html = renderQuartierChips(null, 'rimkieta');
    expect(html).toContain('data-zone="Rimkiéta"');
    expect((html.match(/data-action="zone"/g) ?? []).length).toBe(1);
  });

  it('QUARTIER-CHOISI — a chosen quartier FOLDS into one row, her name, « Changer » (which opens the sheet) — no field, no cloud', () => {
    const html = renderC3({ ...BASE, zone: 'Rimkiéta' });
    expect(html).toContain('data-role="zone-choisie" role="group" aria-labelledby="cl-c3-quartier-label"');
    expect(html).toContain('Rimkiéta');
    expect(html).toContain('<button class="cl-zone-changer" data-action="zone-changer">Changer</button>');
    // The section disappears, as ordered: no search field, no chip cloud, no empty field.
    expect(html).not.toContain('data-role="quartier-filtre"');
    expect(html).not.toContain('data-role="quartier-chips"');
    expect(html).not.toContain('data-action="quartier-ouvrir"');
    // The label stays — the row still answers « Quartier ».
    expect(html).toContain('>Quartier</label>');
    // Her name is escaped in the row like everywhere else.
    const hostile = renderC3({ ...BASE, zone: '<img src=x>' });
    expect(hostile).not.toContain('<img src=x>');
  });

  it('QUARTIER-CHOISI — « Changer » opens the sheet with her chip still pressed (the flow seeds the candidate with her quartier)', () => {
    const html = renderQuartierFeuille({ candidat: 'Rimkiéta', filtre: '' });
    expect(html).toContain('data-role="quartier-filtre"');
    expect(html).toContain('data-role="quartier-chips"');
    // The choice already made is never lost: her chip renders pressed.
    expect(html).toContain(`cl-chip cl-chip-on" data-action="zone" data-zone="Rimkiéta"`);
  });

  it('NO MATCH is never a dead end: her typed text is offered as the chip, escaped', () => {
    const html = renderQuartierChips(null, 'Tanghin-Dassouri');
    expect(html).toContain('Utiliser « Tanghin-Dassouri »');
    expect(html).toContain('data-zone="Tanghin-Dassouri"');
    const hostile = renderQuartierChips(null, '<img src=x onerror=alert(1)>');
    expect(hostile).not.toContain('<img');
    // ATTRIBUTE context too (verifier note): her text also lands inside
    // data-zone="…", so a raw double quote must never survive to break out.
    const guillemet = renderQuartierChips(null, '" onmouseover="alert(1)');
    expect(guillemet).not.toContain('"" onmouseover=');
    expect(guillemet).toContain('&quot;');
  });
});
