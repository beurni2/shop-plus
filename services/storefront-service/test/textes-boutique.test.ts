import { describe, expect, it } from 'vitest';
import { refuseStoreName } from '../src/store-name-policy.js';
import { decideCreate, decideSaveIdentity, StorefrontShortCodeError, type StorefrontEntry } from '../src/storefront-core.js';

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
  });
});
