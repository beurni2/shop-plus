import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, seance, type Seance } from './seance';
import { DATES, DATES_ANNEE_DABORD, DEVENUS_SAINS, FIXES_EN_GROUPES, PAS_UN_FIXE, RESTENT_SAINS, SAISONS, TOUJOURS_REFUSES } from './textes-table';

/**
 * ═══ EVERY TEXT A BUYER READS ON HER SHOP KEEPS THE SHOP-NAME RULES ═══
 *
 * The rules a shop's name keeps (no platform name, no number or link, no
 * insult — `store-name-policy.ts`) now hold for every text of hers a buyer
 * reads: the short code that becomes her public address, the quartier and
 * category she gives at creation, and the tagline, presentation, quartier and
 * section names she saves later. A new shop keeps the same length bounds a
 * renamed one keeps. Invisible characters inside a word never hide it.
 *
 * On the REAL combined Worker. Every refusal is checked in the store itself:
 * the shop's own object, its address pointer and the founder's directory —
 * never the response alone.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'textes-boutique-'));

let mf: Miniflare;
beforeAll(() => {
  mf = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO' },
    durableObjectsPersist: persist,
    bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
  });
});
afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

const sur = (t: string): Record<string, unknown> => {
  try {
    return JSON.parse(t) as Record<string, unknown>;
  } catch {
    return {};
  }
};
async function appel(path: string, init: RequestInit = {}) {
  const res = await mf.dispatchFetch(`http://c${path}`, init as never);
  const text = await res.text();
  return { status: res.status, text, json: sur(text) };
}
const chiffres = (S: Seance): string => /^rs-(\d{4})$/.exec(S.accountId)![1]!;

let n = 0;
async function creer(S: Seance, shortCode: string, champs: { name?: string; zone?: string; category?: string } = {}) {
  n += 1;
  return appel('/storefronts', {
    method: 'POST',
    headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-textes-${n}`, id: `sf-${chiffres(S)}`, resellerId: S.accountId, shortCode,
      name: champs.name ?? 'Chez Awa', zone: champs.zone ?? 'Ouagadougou', category: champs.category ?? 'Général',
      correlationId: `corr-textes-${n}`,
    }),
  });
}
const enregistrer = (S: Seance, patch: Record<string, unknown>) =>
  appel(`/storefronts/sf-${chiffres(S)}/identity`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ patch }) });

/** The store's own answers: her shop's object, an address pointer, the directory. */
async function objet(id: string): Promise<{ status: number; sf: Record<string, unknown> }> {
  const ns = await mf.getDurableObjectNamespace('STOREFRONT');
  const res = await ns.get(ns.idFromName(id)).fetch('https://do/entry');
  return { status: res.status, sf: sur(await res.text()) };
}
async function pointeur(slug: string): Promise<number> {
  const ns = await mf.getDurableObjectNamespace('STOREFRONT');
  return (await ns.get(ns.idFromName(`slug:${slug}`)).fetch('https://do/pointer')).status;
}
async function annuaire(): Promise<{ id: string }[]> {
  const ns = await mf.getDurableObjectNamespace('STOREFRONT');
  return (await (await ns.get(ns.idFromName('index')).fetch('https://do/index')).json()) as { id: string }[];
}
async function rienDeCree(S: Seance, slug: string): Promise<void> {
  const id = `sf-${chiffres(S)}`;
  expect((await objet(id)).status, `no shop object under ${id}`).toBe(404);
  expect(await pointeur(slug), `no address pointer left for ${slug}`).toBe(404);
  expect((await annuaire()).some((r) => r.id === id), `no directory row for ${id}`).toBe(false);
}

describe('the short code her address is made of keeps the name rules', () => {
  it('a code whose letters name the platform or carry an insult is refused with the name’s own reason, and leaves no shop and no address behind; « BOUTIK » alone is a fine code', async () => {
    const S = await seance(mf, 'code');
    const d = chiffres(S);
    for (const [lettres, raison] of [
      ['SHOPPLUS', 'name_impersonates_platform'],
      ['BOUTIKPLUS', 'name_impersonates_platform'],
      ['SERA', 'name_impersonates_platform'],
      ['AWASHOPPLUS', 'name_impersonates_platform'],
      ['MERDE', 'name_offensive'],
    ] as const) {
      const r = await creer(S, `${lettres}-${d}`);
      expect(r.status, `${lettres}: ${r.text}`).toBe(422);
      expect(r.json, lettres).toEqual({ status: 'refused', reason: raison });
      await rienDeCree(S, `${lettres.toLowerCase()}-${d}`);
    }
    const ok = await creer(S, `BOUTIK-${d}`);
    expect(ok.status, ok.text).toBe(200);
    expect(ok.json['status']).toBe('created');
    const tenue = await objet(`sf-${d}`);
    expect(tenue.status).toBe(200);
    expect(tenue.sf['slug']).toBe(`boutik-${d}`);
    expect(await pointeur(`boutik-${d}`)).toBe(200);
  });

  it('a fine name whose letters spell a reserved word: the code her own app builds is accepted, and the shop keeps the name she wrote', async () => {
    const { deriveShortCode } = await import('../../../apps/reseller-app/src/vitrine/service.js');
    for (const [i, nom] of (['Sera', 'Mer De', 'Ce sera chic', 'Séraphine'] as const).entries()) {
      const S = await seance(mf, `code-app-${i}`);
      const d = chiffres(S);
      const code = deriveShortCode(nom, d);
      const r = await creer(S, code, { name: nom });
      expect(r.status, `${nom} → ${code}: ${r.text}`).toBe(200);
      expect(r.json['status'], nom).toBe('created');
      expect((await objet(`sf-${d}`)).sf['name'], nom).toBe(nom);
    }
  });
});

describe('a new shop keeps the bounds and rules a renamed one keeps', () => {
  it('a name too short or too long, an empty or too long quartier: refused by name before anything is written', async () => {
    const S = await seance(mf, 'bornes');
    const d = chiffres(S);
    for (const [champs, raison] of [
      [{ name: 'Ab' }, 'name_too_short'],
      [{ name: 'Une boutique au nom bien trop long' }, 'name_too_long'],
      [{ zone: '' }, 'zone_required'],
      [{ zone: '   ' }, 'zone_required'],
      [{ zone: 'Q'.repeat(41) }, 'zone_too_long'],
      [{ category: 'C'.repeat(41) }, 'category_too_long'],
    ] as const) {
      const r = await creer(S, `AWA-${d}`, champs);
      expect(r.status, `${JSON.stringify(champs)}: ${r.text}`).toBe(422);
      expect(r.json, JSON.stringify(champs)).toEqual({ status: 'refused', reason: raison });
      await rienDeCree(S, `awa-${d}`);
    }
  });

  it('a quartier or a category that carries a number, a link, a platform name or an insult is refused at creation', async () => {
    const S = await seance(mf, 'creation');
    const d = chiffres(S);
    for (const [champs, raison] of [
      [{ zone: 'Gounghin 70 12 34 56' }, 'text_carries_contact'],
      [{ zone: 'Gounghin 7012 3456' }, 'text_carries_contact'],
      [{ category: 'Mode 70/12/34/56' }, 'text_carries_contact'],
      [{ zone: 'Séra Gounghin' }, 'text_impersonates_platform'],
      [{ zone: 'Merde' }, 'text_offensive'],
      [{ category: 'www.fati.com' }, 'text_carries_contact'],
      [{ category: 'Shop plus' }, 'text_impersonates_platform'],
      [{ category: 'Putain de mode' }, 'text_offensive'],
    ] as const) {
      const r = await creer(S, `AWA-${d}`, champs);
      expect(r.status, `${JSON.stringify(champs)}: ${r.text}`).toBe(422);
      expect(r.json, JSON.stringify(champs)).toEqual({ status: 'refused', reason: raison });
      await rienDeCree(S, `awa-${d}`);
    }
  });

  it('an invisible character inside a word never hides it — at creation and on a rename', async () => {
    const S = await seance(mf, 'invisible');
    const d = chiffres(S);
    for (const [name, raison] of [
      ['Shop​plus Awa', 'name_impersonates_platform'],
      ['Shop​ plus', 'name_impersonates_platform'],
      ['Boutik⁠+ Fati', 'name_impersonates_platform'],
      ['Mer​de Mode', 'name_offensive'],
      ['Chez Awa ‍70 12 34 56', 'name_carries_contact'],
      ['Fati 70 123 456', 'name_carries_contact'],
      ['Fati +226/70/12/34/56', 'name_carries_contact'],
    ] as const) {
      const r = await creer(S, `AWA-${d}`, { name });
      expect(r.status, `${JSON.stringify(name)}: ${r.text}`).toBe(422);
      expect(r.json, JSON.stringify(name)).toEqual({ status: 'refused', reason: raison });
      await rienDeCree(S, `awa-${d}`);
    }
    expect((await creer(S, `AWA-${d}`)).status).toBe(200);
    const renomme = await enregistrer(S, { name: 'Shop​plus Awa' });
    expect(renomme.status, renomme.text).toBe(422);
    expect(renomme.json).toEqual({ status: 'refused', reason: 'name_impersonates_platform' });
    expect((await objet(`sf-${d}`)).sf['name'], 'the stored name is untouched').toBe('Chez Awa');
  });
});

describe('the texts she saves later keep the same rules', () => {
  it('tagline, presentation, quartier and a section name: each refused text is named, and the stored shop is untouched', async () => {
    const S = await seance(mf, 'identite');
    const d = chiffres(S);
    expect((await creer(S, `AWA-${d}`)).status).toBe(200);
    const avant = (await objet(`sf-${d}`)).sf;
    for (const [patch, raison] of [
      [{ tagline: 'Appelez 70 12 34 56' }, 'text_carries_contact'],
      [{ tagline: 'Le vrai Shop+ de Ouaga' }, 'text_impersonates_platform'],
      [{ bio: 'Tout est sur wa.me/22670123456' }, 'text_carries_contact'],
      [{ bio: 'Écrivez à @fati_mode' }, 'text_carries_contact'],
      [{ bio: 'Boutik plus officiel' }, 'text_impersonates_platform'],
      [{ bio: 'Pas de merde ici' }, 'text_offensive'],
      [{ zone: 'Séra Tampouy' }, 'text_impersonates_platform'],
      [{ zone: 'Tampouy +226 70123456' }, 'text_carries_contact'],
      [{ sections: [{ id: 'sec-1', name: 'Shop plus', pids: [] }] }, 'text_impersonates_platform'],
      [{ sections: [{ id: 'sec-1', name: 'Fdp', pids: [] }] }, 'text_offensive'],
      [{ tagline: 'Wh​atsapp me' }, 'text_carries_contact'],
      [{ tagline: 'Appelez 7012-3456' }, 'text_carries_contact'],
      [{ bio: 'Mon numéro : 00226 70123456' }, 'text_carries_contact'],
      [{ sections: [{ id: 'sec-1', name: '70.123.456', pids: [] }] }, 'text_carries_contact'],
    ] as const) {
      const r = await enregistrer(S, patch);
      expect(r.status, `${JSON.stringify(patch)}: ${r.text}`).toBe(422);
      expect(r.json, JSON.stringify(patch)).toEqual({ status: 'refused', reason: raison });
      expect((await objet(`sf-${d}`)).sf, `${JSON.stringify(patch)} left the stored shop as it was`).toEqual(avant);
    }
    // CONTROL — ordinary texts pass, and are what the store then holds.
    const ok = await enregistrer(S, {
      tagline: 'Collection 2025-2026',
      bio: 'Depuis 2015 à Gounghin, 7 jours sur 7, depuis 2010-2020 au marché.',
      zone: 'Gounghin, Ouagadougou',
      sections: [{ id: 'sec-1', name: 'Pagnes', pids: [] }],
    });
    expect(ok.status, ok.text).toBe(200);
    const apres = (await objet(`sf-${d}`)).sf;
    expect(apres['tagline']).toBe('Collection 2025-2026');
    expect(apres['zone']).toBe('Gounghin, Ouagadougou');
  });
});

describe('a bio and a section name may say « livré par Séra », « pique-nique » and a run of sizes; nothing else moves', () => {
  const section = (name: string) => ({ sections: [{ id: 'sec-1', name, pids: [] }] });

  it('saved in a bio and, where it fits, in a section name — and the store then holds exactly that', async () => {
    const S = await seance(mf, 'prose');
    const d = chiffres(S);
    expect((await creer(S, `AWA-${d}`)).status).toBe(200);
    for (const t of [...DEVENUS_SAINS.map(([x]: readonly [string, string]) => x), ...RESTENT_SAINS]) {
      const bio = await enregistrer(S, { bio: t });
      expect(bio.status, `bio ${JSON.stringify(t)}: ${bio.text}`).toBe(200);
      expect((await objet(`sf-${d}`)).sf['bio'], `the store holds the bio ${JSON.stringify(t)}`).toBe(t);
      if (t.length > 20) continue;
      const sec = await enregistrer(S, section(t));
      expect(sec.status, `section ${JSON.stringify(t)}: ${sec.text}`).toBe(200);
      expect(((await objet(`sf-${d}`)).sf['sections'] as { name: string }[])[0]?.name).toBe(t);
    }
  });

  it('still refused in a bio and a section name, by name, and the store untouched; the tagline and quartier keep their rules', async () => {
    const S = await seance(mf, 'prose-refus');
    const d = chiffres(S);
    expect((await creer(S, `AWA-${d}`)).status).toBe(200);
    const avant = (await objet(`sf-${d}`)).sf;
    const refus = async (patch: Record<string, unknown>, raison: string): Promise<void> => {
      const r = await enregistrer(S, patch);
      expect(`${r.status} ${JSON.stringify(r.json)}`, JSON.stringify(patch)).toBe(`422 ${JSON.stringify({ status: 'refused', reason: raison })}`);
      expect((await objet(`sf-${d}`)).sf, `${JSON.stringify(patch)} left the stored shop as it was`).toEqual(avant);
    };
    for (const [t, raison] of TOUJOURS_REFUSES) {
      await refus({ bio: t }, raison);
      if (t.length <= 20) await refus(section(t), raison);
    }
    for (const [t, ailleurs] of DEVENUS_SAINS) {
      await refus({ tagline: t }, `text_${ailleurs}`);
      await refus({ zone: t }, `text_${ailleurs}`);
    }
  });
});

describe('a landline in a shop text, in every grouping but a season and a real date', () => {
  it('refused by name in a bio and a section name, the store untouched; seasons, years, dates and two groups of four not starting with 2 are saved', async () => {
    const S = await seance(mf, 'fixe');
    const d = chiffres(S);
    expect((await creer(S, `AWA-${d}`)).status).toBe(200);
    const avant = (await objet(`sf-${d}`)).sf;
    for (const f of FIXES_EN_GROUPES) {
      for (const patch of [{ bio: `Boutique : ${f}` }, { sections: [{ id: 'sec-1', name: f, pids: [] }] }]) {
        const r = await enregistrer(S, patch);
        expect(`${r.status} ${JSON.stringify(r.json)}`, JSON.stringify(patch)).toBe('422 {"status":"refused","reason":"text_carries_contact"}');
        expect((await objet(`sf-${d}`)).sf, `${JSON.stringify(patch)} left the stored shop as it was`).toEqual(avant);
      }
    }
    for (const t of [...SAISONS, ...DATES, ...DATES_ANNEE_DABORD, ...PAS_UN_FIXE]) {
      const r = await enregistrer(S, { bio: t, ...(t.length <= 20 ? { sections: [{ id: 'sec-1', name: t, pids: [] }] } : {}) });
      expect(r.status, `${t}: ${r.text}`).toBe(200);
      expect((await objet(`sf-${d}`)).sf['bio']).toBe(t);
    }
  });
});
