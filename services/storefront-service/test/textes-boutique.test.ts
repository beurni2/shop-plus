import { describe, expect, it } from 'vitest';
import { refuseStoreName, withoutFormatCharacters } from '@shop-plus/commerce-core';
import { decideCreate, decideSaveIdentity, StorefrontShortCodeError, type StorefrontEntry } from '../src/storefront-core.js';
import { AUTOUR_DU_NUMERO, DATES, DATES_ANNEE_DABORD, DEVENUS_SAINS, FIXE_A_COTE_DATE, FIXES_EN_GROUPES, PAS_UN_FIXE, RESTENT_SAINS, SAISONS, TOUJOURS_REFUSES } from './textes-table';

/**
 * THE SHOP-TEXT RULES IN THE CORE ITSELF — the router pre-checks a create
 * before the address is claimed, but the core is the authority both
 * substrates share, so each rule must hold here on its own. The doors are
 * proven on the real Worker in `textes-boutique.e2e.test.ts`.
 */

const T0 = '2026-12-08T08:00:00.000Z';
const T1 = '2026-12-08T09:00:00.000Z';
const cmd = {
  commandId: 'c-1', id: 'sf-0001', resellerId: 'rs-0001', shortCode: 'FATI-0001',
  name: 'Chez Fati', zone: 'Ouagadougou', category: 'mode', correlationId: 'corr-1', at: T0,
};

describe('an invisible character never hides a word from the name rules', () => {
  it('zero-width spaces and joiners are taken out before the rules read the name', () => {
    for (const [name, raison] of [
      ['Shop​plus', 'name_impersonates_platform'],
      ['Shop​ plus Awa', 'name_impersonates_platform'],
      ['Boutik⁠+ Fati', 'name_impersonates_platform'],
      ['S­h­o­pplus', 'name_impersonates_platform'],
      ['Mer​de Mode', 'name_offensive'],
      ['Wh‌atsapp Fati', 'name_carries_contact'],
      ['﻿fdp shop', 'name_offensive'],
    ] as const) {
      expect(refuseStoreName(name), JSON.stringify(name)).toBe(raison);
    }
    // CONTROL — an ordinary name with an invisible character still passes.
    expect(refuseStoreName('Chez​ Aïcha')).toBeUndefined();
  });

  it('the invisible characters taken out are exactly Unicode’s format characters, every code point checked', () => {
    const format = /\p{Cf}/u;
    const ecarts: string[] = [];
    for (let c = 0; c <= 0x10ffff; c += 1) {
      if (c >= 0xd800 && c <= 0xdfff) continue; // lone surrogates are not characters
      const ch = String.fromCodePoint(c);
      const retire = withoutFormatCharacters(`a${ch}b`) === 'ab';
      if (retire !== format.test(ch)) ecarts.push(c.toString(16));
    }
    expect(ecarts).toEqual([]);
  });
});

describe('the create, judged by the core on its own', () => {
  it('the letters of the short code keep the name rules; « BOUTIK » and « SERAPHINE » are fine codes; a malformed code still throws', () => {
    for (const [shortCode, raison] of [
      ['SHOPPLUS-0001', 'name_impersonates_platform'],
      ['BOUTIKPLUS-0001', 'name_impersonates_platform'],
      ['AWASHOPPLUS-0001', 'name_impersonates_platform'],
      ['SERA-0001', 'name_impersonates_platform'],
      ['MERDE-0001', 'name_offensive'],
    ] as const) {
      const r = decideCreate(undefined, { ...cmd, shortCode });
      expect(r.decision, shortCode).toEqual({ status: 'refused', reason: raison });
      expect(r.next, shortCode).toBeUndefined();
    }
    for (const shortCode of ['BOUTIK-0001', 'SERAPHINE-0001', 'FATI-0001']) {
      expect(decideCreate(undefined, { ...cmd, shortCode }).decision.status, shortCode).toBe('created');
    }
    expect(() => decideCreate(undefined, { ...cmd, shortCode: 'seller-1' })).toThrow(StorefrontShortCodeError);
  });

  it('the name and quartier bounds a rename keeps, and the rules on the quartier and the category', () => {
    for (const [champs, raison] of [
      [{ name: 'Ab' }, 'name_too_short'],
      [{ name: 'x'.repeat(25) }, 'name_too_long'],
      [{ zone: '' }, 'zone_required'],
      [{ zone: '  ' }, 'zone_required'],
      [{ zone: 'Q'.repeat(41) }, 'zone_too_long'],
      [{ category: 'C'.repeat(41) }, 'category_too_long'],
      [{ zone: 'Tampouy 70 12 34 56' }, 'text_carries_contact'],
      [{ zone: 'Séra Tampouy' }, 'text_impersonates_platform'],
      [{ category: 'Shop+ mode' }, 'text_impersonates_platform'],
      [{ category: 'Merde' }, 'text_offensive'],
    ] as const) {
      const r = decideCreate(undefined, { ...cmd, ...champs });
      expect(r.decision, JSON.stringify(champs)).toEqual({ status: 'refused', reason: raison });
      expect(r.next, JSON.stringify(champs)).toBeUndefined();
    }
  });

  it('a REPLAY of an existing shop stays idempotent — what it carries was judged when it was created', () => {
    const created = decideCreate(undefined, cmd);
    expect(decideCreate(created.next, { ...cmd, shortCode: 'SHOPPLUS-0001', zone: '' }).decision.status).toBe('idempotent');
  });
});

describe('a save judges the texts it changes, and only those', () => {
  const entry = decideCreate(undefined, cmd).next as StorefrontEntry;

  it('a changed tagline, presentation, quartier or section name is judged by the same rules', () => {
    for (const [patch, raison] of [
      [{ tagline: 'Appelez 70 12 34 56' }, 'text_carries_contact'],
      [{ bio: 'Le vrai Boutik+ de Ouaga' }, 'text_impersonates_platform'],
      [{ zone: 'Merde' }, 'text_offensive'],
      [{ sections: [{ id: 's-1', name: 'wa.me/226', pids: [] }] }, 'text_carries_contact'],
    ] as const) {
      const r = decideSaveIdentity(entry, patch, T1);
      expect(r.decision, JSON.stringify(patch)).toEqual({ status: 'refused', reason: raison });
      expect(r.next, JSON.stringify(patch)).toBeUndefined();
    }
  });

  it('texts already stored before these rules are not judged again when she saves something else', () => {
    // A shop written before the rules existed: its texts sit in storage as they were.
    const ancienne: StorefrontEntry = {
      ...entry,
      storefront: {
        ...entry.storefront,
        tagline: 'Appelez 70 12 34 56',
        bio: 'Le vrai Boutik+ de Ouaga',
        zone: 'Séra Tampouy',
        sections: [{ id: 's-1', name: 'Fdp', pids: [] }],
      },
    };
    const sf = ancienne.storefront;
    const r = decideSaveIdentity(ancienne, {
      name: 'Chez Fati Mode', tagline: sf.tagline, bio: sf.bio, zone: sf.zone, sections: sf.sections,
    }, T1);
    expect(r.decision.status).toBe('saved');
    expect(r.next?.storefront.name).toBe('Chez Fati Mode');
    expect(r.next?.storefront.tagline).toBe('Appelez 70 12 34 56');

    // Her name too: a stored name the rules would refuse today rides a save unchanged…
    const NOM = 'Le vrai Shop+ de Ouaga';
    const ancienNom: StorefrontEntry = { ...entry, storefront: { ...entry.storefront, name: NOM } };
    const r2 = decideSaveIdentity(ancienNom, { name: NOM, tagline: 'Bienvenue chez nous' }, T1);
    expect(r2.decision.status, 'her stored name, sent back as it is').toBe('saved');
    expect(r2.next?.storefront.tagline).toBe('Bienvenue chez nous');
    // …while the same name, sent as a change, is judged.
    expect(decideSaveIdentity(entry, { name: NOM }, T1).decision).toEqual({ status: 'refused', reason: 'name_impersonates_platform' });
  });
});

/**
 * A PHONE NUMBER AS IT IS WRITTEN HERE, IN EVERY FIELD SHE TYPES. The forms the
 * canon contact check was widened for: after a country code with or without a
 * 0, and a mobile number spaced, dotted, dashed or slashed in any grouping. The
 * name and every new field use one rule, so every table holds every form.
 * Seasons, years and dates stay fine texts: digits alone cannot tell a
 * landline from « 2024-2025 » or « 25/12/2024 », so a number starting with 2 is
 * caught in every grouping but a season (two groups of four that read as
 * years, the second not before the first) and a real date. Two groups of four
 * that do not start with 2 are not a landline, and stay fine.
 */
const FORMES_TELEPHONE = [
  '+226 070 12 34 56', '00226 70123456', '+226 0 70 12 34 56', '226 70 12 34 56', '0 70 12 34 56',
  '00226 70 12 34 56', '70 12 34 56', '70.12.34.56', '70-12-34-56', '70123456', '25.30.40.50',
  '7012 3456', '70 123 456', '70 12 3456', '701 23 456', '7012.3456', '70.123.456', '7012-3456',
  '70-123-456', '70 12 34 5 6', '70/12/34/56', '+226/70/12/34/56',
  ...FIXES_EN_GROUPES,
] as const;
const TEXTES_SAINS = [...SAISONS, ...DATES, ...DATES_ANNEE_DABORD, ...PAS_UN_FIXE] as const;

describe('a phone number in any field she types, however it is grouped', () => {
  const entry = decideCreate(undefined, cmd).next as StorefrontEntry;

  it('the name: refused at create and on a rename, in every form', () => {
    for (const f of FORMES_TELEPHONE) {
      const name = `Fati ${f}`;
      expect(refuseStoreName(name), name).toBe('name_carries_contact');
      expect(decideCreate(undefined, { ...cmd, name }).decision, name).toEqual({ status: 'refused', reason: 'name_carries_contact' });
      expect(decideSaveIdentity(entry, { name }, T1).decision, name).toEqual({ status: 'refused', reason: 'name_carries_contact' });
    }
    // CONTROL — years and seasons stay fine names.
    for (const name of ['Collection 2024-2025', 'Boutique 2000', 'Collection 2025-2026']) {
      expect(refuseStoreName(name), name).toBeUndefined();
    }
  });

  it('the quartier and the category at create: refused in every form', () => {
    for (const f of FORMES_TELEPHONE) {
      for (const champs of [{ zone: `Tampouy ${f}` }, { category: `Mode ${f}` }]) {
        expect(decideCreate(undefined, { ...cmd, ...champs }).decision, JSON.stringify(champs)).toEqual({ status: 'refused', reason: 'text_carries_contact' });
      }
    }
    for (const t of TEXTES_SAINS) {
      for (const champs of [{ zone: t }, { category: t }]) {
        expect(decideCreate(undefined, { ...cmd, ...champs }).decision.status, JSON.stringify(champs)).toBe('created');
      }
    }
  });

  it('the tagline, the presentation, the quartier and a section name on a save: refused in every form', () => {
    for (const f of FORMES_TELEPHONE) {
      for (const patch of [
        { tagline: `Appelez ${f}` },
        { bio: `Écrivez-moi au ${f}, je réponds vite.` },
        { zone: `Tampouy ${f}` },
        { sections: [{ id: 's-1', name: f, pids: [] }] },
      ]) {
        expect(decideSaveIdentity(entry, patch, T1).decision, JSON.stringify(patch)).toEqual({ status: 'refused', reason: 'text_carries_contact' });
      }
    }
    for (const t of TEXTES_SAINS) {
      const section = t.length <= 20 ? [{ sections: [{ id: 's-1', name: t, pids: [] }] }] : [];
      for (const patch of [{ tagline: t }, { bio: t }, { zone: t }, ...section]) {
        expect(decideSaveIdentity(entry, patch, T1).decision.status, JSON.stringify(patch)).toBe('saved');
      }
    }
  });
});

describe('a date written year first is not a landline; a landline beside it still is', () => {
  const entry = decideCreate(undefined, cmd).next as StorefrontEntry;

  it('« Ouvert depuis 2024-12-25 » and « Soldes du 2025/01/15 »: fine as a name, a tagline and a bio', () => {
    for (const t of DATES_ANNEE_DABORD) {
      expect(refuseStoreName(t), t).toBeUndefined();
      expect(decideCreate(undefined, { ...cmd, name: t }).decision.status, t).toBe('created');
      for (const patch of [{ name: t }, { tagline: t }, { bio: t }]) {
        expect(decideSaveIdentity(entry, patch, T1).decision.status, JSON.stringify(patch)).toBe('saved');
      }
    }
  });

  it('a landline beside such a date, « 2530 4050 » and « 25 30 40 50 » stay refused as a name, a tagline and a bio', () => {
    for (const t of [...FIXE_A_COTE_DATE, '2530 4050', '25 30 40 50']) {
      expect(refuseStoreName(t), t).toBe('name_carries_contact');
      if (t.length <= 24) expect(decideSaveIdentity(entry, { name: t }, T1).decision, t).toEqual({ status: 'refused', reason: 'name_carries_contact' });
      for (const patch of [{ tagline: t }, { bio: t }]) {
        expect(decideSaveIdentity(entry, patch, T1).decision, JSON.stringify(patch)).toEqual({ status: 'refused', reason: 'text_carries_contact' });
      }
    }
  });
});

describe('a bio and a section name may say « livré par Séra », « pique-nique » and a run of sizes; nothing else moves', () => {
  const entry = decideCreate(undefined, cmd).next as StorefrontEntry;
  const section = (name: string) => ({ sections: [{ id: 's-1', name, pids: [] }] });
  const tient = (max: number) => (t: string): boolean => t.length <= max;

  it('fine in a bio and, where it fits, in a section name — and what the shop then holds', () => {
    for (const t of [...DEVENUS_SAINS.map(([x]: readonly [string, string]) => x), ...RESTENT_SAINS]) {
      const bio = decideSaveIdentity(entry, { bio: t }, T1);
      expect(bio.decision.status, `bio ${JSON.stringify(t)}: ${JSON.stringify(bio.decision)}`).toBe('saved');
      expect(bio.next?.storefront.bio).toBe(t);
      if (!tient(20)(t)) continue;
      const sec = decideSaveIdentity(entry, section(t), T1);
      expect(sec.decision.status, `section ${JSON.stringify(t)}: ${JSON.stringify(sec.decision)}`).toBe('saved');
      expect(sec.next?.storefront.sections?.[0]?.name).toBe(t);
    }
  });

  it('still refused in a bio and a section name, each for its reason', () => {
    for (const [t, raison] of TOUJOURS_REFUSES) {
      expect(decideSaveIdentity(entry, { bio: t }, T1).decision, `bio ${JSON.stringify(t)}`).toEqual({ status: 'refused', reason: raison });
      if (tient(20)(t)) {
        expect(decideSaveIdentity(entry, section(t), T1).decision, `section ${JSON.stringify(t)}`).toEqual({ status: 'refused', reason: raison });
      }
    }
  });

  it('a phone number beside the delivery fact, a run of sizes or a picnic is still a number, in every form', () => {
    for (const f of FORMES_TELEPHONE) {
      for (const t of AUTOUR_DU_NUMERO(f)) {
        expect(decideSaveIdentity(entry, { bio: t }, T1).decision, t).toEqual({ status: 'refused', reason: 'text_carries_contact' });
      }
    }
  });

  it('the name, the tagline, the quartier and the category keep the rules they had', () => {
    for (const [t, ailleurs] of DEVENUS_SAINS) {
      const texte = { status: 'refused', reason: `text_${ailleurs}` };
      if (tient(40)(t)) {
        expect(decideSaveIdentity(entry, { tagline: t }, T1).decision, `tagline ${JSON.stringify(t)}`).toEqual(texte);
        expect(decideSaveIdentity(entry, { zone: t }, T1).decision, `quartier ${JSON.stringify(t)}`).toEqual(texte);
        expect(decideCreate(undefined, { ...cmd, zone: t }).decision, `quartier at create ${JSON.stringify(t)}`).toEqual(texte);
        expect(decideCreate(undefined, { ...cmd, category: t }).decision, `category ${JSON.stringify(t)}`).toEqual(texte);
      }
      if (tient(24)(t)) {
        const nom = { status: 'refused', reason: `name_${ailleurs}` };
        expect(refuseStoreName(t), `name ${JSON.stringify(t)}`).toBe(`name_${ailleurs}`);
        expect(decideCreate(undefined, { ...cmd, name: t }).decision, `name at create ${JSON.stringify(t)}`).toEqual(nom);
        expect(decideSaveIdentity(entry, { name: t }, T1).decision, `rename ${JSON.stringify(t)}`).toEqual(nom);
      }
    }
  });
});
