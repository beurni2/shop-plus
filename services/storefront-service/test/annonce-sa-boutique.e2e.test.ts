import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, seance, type Seance } from './seance';

/**
 * ═══ A LISTING ID IS HER OWN SHOP'S ═══
 *
 * Her app names every listing `lst-{her shop}-{the product}` (`listingIdFor`,
 * apps/reseller-app/src/vitrine/service.ts), and so does every other
 * reseller's. With a session, a publish whose `listingId` is anything else is
 * refused `403 not_owner`, decided from the command alone — so no reseller can
 * sit, in her own shop, on the id another reseller's app will use for its own
 * product, and the refusal tells nobody whether any shop or listing exists.
 * Her own id is unchanged: it publishes, and the same command replays.
 *
 * The real combined Worker under Miniflare. Every outcome is asked of the
 * listing book afterwards, never of the answer alone.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'annonce-sa-boutique-'));
const T0 = '2026-12-02T08:00:00.000Z';
const PV = 'pv-as-1';
const PV2 = 'pv-as-2';

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO' },
  durableObjectsPersist: persist,
  bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
  serviceBindings: {
    OFFER: async (request: Request) => {
      const m = /^\/supply-projection\/([^/]+)$/.exec(new URL(request.url).pathname);
      if (m !== null) {
        return Response.json({
          version: 1,
          asOf: new Date().toISOString(),
          value: {
            productVersionId: decodeURIComponent(m[1]!), offerVersion: 'ov-as-1', basePrice: 10_000, resellerCommission: 1_000, available: 9,
            productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
          },
        });
      }
      return Response.json({ status: 'not_found' }, { status: 404 });
    },
  },
});

afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}
async function appel(path: string, init: RequestInit = {}): Promise<{ status: number; text: string; json: Record<string, unknown> }> {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}
const publier = (s: Seance, corps: { commandId: string; listingId: string; storefrontId: string; productVersionId?: string; resellerId?: string }) =>
  appel('/listings', {
    method: 'POST', headers: s.bearer,
    body: JSON.stringify({
      resellerId: s.accountId, productVersionId: PV, offerVersion: 'ov-as-1', markup: 1_500,
      correlationId: `corr-${corps.commandId}`, at: T0, ...corps,
    }),
  });

/** THE LISTING BOOK under an id: the stored canon listing's bytes, or null when nothing is there. */
async function livre(listingId: string): Promise<string | null> {
  const ns = await mf.getDurableObjectNamespace('LISTING');
  const res = await ns.get(ns.idFromName(listingId)).fetch('https://do/entry');
  const text = await res.text();
  return res.status === 404 ? null : text;
}
/** Which listing the shop's pid pointer names, or null. */
async function pointeur(storefrontId: string, pid: string): Promise<string | null> {
  const ns = await mf.getDurableObjectNamespace('LISTING');
  const res = await ns.get(ns.idFromName(`pid:${storefrontId}:${pid}`)).fetch('https://do/pid-pointer');
  return res.status === 200 ? (((await res.json()) as { listingId?: string }).listingId ?? null) : null;
}
async function enLigne(s: Seance, stem: string): Promise<string> {
  const B = boutiqueDe(s, stem);
  const cree = await appel('/storefronts', {
    method: 'POST', headers: s.bearer,
    body: JSON.stringify({ commandId: `cmd-create-${B.id}`, id: B.id, resellerId: s.accountId, shortCode: B.shortCode, name: `Boutique ${stem}`, zone: 'Ouagadougou', category: 'Général', correlationId: `corr-${stem}`, at: T0 }),
  });
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.status} ${cree.text}`);
  await appel(`/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: s.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  return B.id;
}

let A!: Seance;
let B!: Seance;
let SF_A = '';
let SF_B = '';

beforeAll(async () => {
  A = await seance(mf, 'asa');
  B = await seance(mf, 'asb');
  SF_A = await enLigne(A, 'ASA');
  SF_B = await enLigne(B, 'ASB');
}, 120_000);

describe('a listing id is her own shop\'s: `lst-{her shop}-{the product}`, and nothing else', () => {
  it('her rival\'s id, in her own shop, as her own payee: 403 not_owner, nothing in the listing book; the rival then publishes her own product', async () => {
    const celuiDeB = `lst-${SF_B}-${PV}`;
    const r = await publier(A, { commandId: 'cmd-as-pris', listingId: celuiDeB, storefrontId: SF_A });
    expect(r.status, r.text).toBe(403);
    expect(r.json).toEqual({ error: 'not_owner' });
    // THE BOOK: nothing under the id, no pointer in her shop, no membership.
    expect(await livre(celuiDeB), 'nothing was written under the refused id').toBeNull();
    expect(await pointeur(SF_A, PV)).toBeNull();
    expect(((await appel(`/storefronts/${SF_A}`, { headers: A.bearer })).json['curatedItems'])).toEqual([]);

    // …and the rival's own publish of the product, with the id her app derives, lands.
    const sienne = await publier(B, { commandId: `publish-${celuiDeB}`, listingId: celuiDeB, storefrontId: SF_B });
    expect(sienne.status, sienne.text).toBe(200);
    expect(sienne.json['status']).toBe('published');
    expect(safeJson((await livre(celuiDeB)) ?? '')['resellerId'], 'the listing is the rival\'s, paid to her').toBe(B.accountId);
    expect(await pointeur(SF_B, PV)).toBe(celuiDeB);
  });

  it('any other id on her own shop is refused the same way, and nothing is born under it', async () => {
    for (const faux of [
      'lst-de-mon-choix',
      `lst-${SF_A}-${PV2}`, // her shop, but another product than the one she publishes
      `lst-${SF_A}-${PV}-bis`,
      `lst-${SF_A}`,
      `${SF_A}-${PV}`,
    ]) {
      const r = await publier(A, { commandId: `cmd-as-${faux}`, listingId: faux, storefrontId: SF_A });
      expect(r.status, `${faux}: ${r.text}`).toBe(403);
      expect(r.json, faux).toEqual({ error: 'not_owner' });
      expect(await livre(faux), `${faux}: nothing was written`).toBeNull();
    }
    expect(await pointeur(SF_A, PV)).toBeNull();
  });

  it('control · her own derived id publishes, and the same command replays idempotent: the book holds version 1, unchanged', async () => {
    const sienne = `lst-${SF_A}-${PV}`;
    const premier = await publier(A, { commandId: `publish-${sienne}`, listingId: sienne, storefrontId: SF_A });
    expect(premier.status, premier.text).toBe(200);
    expect(premier.json['status']).toBe('published');
    const apres = await livre(sienne);
    expect(safeJson(apres ?? '')).toMatchObject({ resellerId: A.accountId, version: 1 });
    const rejeu = await publier(A, { commandId: `publish-${sienne}`, listingId: sienne, storefrontId: SF_A });
    expect(rejeu.status, rejeu.text).toBe(200);
    expect(rejeu.json['status']).toBe('idempotent');
    expect(await livre(sienne), 'a replay writes nothing').toBe(apres);
    expect(await pointeur(SF_A, PV)).toBe(sienne);
  });

  it('control · a listing written under a shop\'s id before this rule, by someone else, stays theirs: the shop\'s owner meets the one mute not-found and it is byte-identical', async () => {
    const C = await seance(mf, 'asc');
    const SF_C = await enLigne(C, 'ASC');
    const sonId = `lst-${SF_C}-${PV}`;
    // Data from before the rule: A's listing, sitting under C's derived id,
    // written straight into the listing object as it was then.
    const ns = await mf.getDurableObjectNamespace('LISTING');
    const ancien = await ns.get(ns.idFromName(sonId)).fetch('https://do/entry/publish', {
      method: 'POST',
      body: JSON.stringify({
        commandId: 'cmd-avant-la-regle', listingId: sonId, storefrontId: SF_A, resellerId: A.accountId,
        productVersionId: PV, offerVersion: 'ov-as-1', markup: 1_500, customerPriceFcfa: 11_500, resellerCommission: 1_000,
        correlationId: 'corr-avant', at: T0,
      }),
    });
    expect(((await ancien.json()) as { status?: string }).status).toBe('published');
    const avant = await livre(sonId);
    expect(safeJson(avant ?? '')['resellerId']).toBe(A.accountId);

    const r = await publier(C, { commandId: `publish-${sonId}`, listingId: sonId, storefrontId: SF_C });
    expect(r.status, r.text).toBe(404);
    expect(r.json).toEqual({ error: 'not_found' });
    expect(await livre(sonId), 'A\'s listing is byte-identical').toBe(avant);
    expect(await pointeur(SF_C, PV)).toBeNull();
  });
});

describe('a publish is judged on the command first: no product, or an id that is not hers, is refused before any shop or listing is read', () => {
  it('no product, her own shop, the id a rival\'s listing already lives under: 400 malformed — the same bytes as for an id nobody holds; nothing written', async () => {
    const PV_B = 'pv-as-b1';
    const sienneDeB = `lst-${SF_B}-${PV_B}`;
    const pose = await publier(B, { commandId: `publish-${sienneDeB}`, listingId: sienneDeB, storefrontId: SF_B, productVersionId: PV_B });
    expect(pose.status, pose.text).toBe(200);
    const avant = await livre(sienneDeB);
    expect(safeJson(avant ?? '')['resellerId'], 'control: the rival\'s listing exists').toBe(B.accountId);

    const personne = `lst-${SF_B}-pv-as-personne`;
    expect(await livre(personne), 'control: nobody holds this id').toBeNull();
    for (const sansProduit of [undefined, '']) {
      const surLaSienne = await publier(A, { commandId: 'cmd-as-sans-produit-1', listingId: sienneDeB, storefrontId: SF_A, productVersionId: sansProduit });
      const surPersonne = await publier(A, { commandId: 'cmd-as-sans-produit-2', listingId: personne, storefrontId: SF_A, productVersionId: sansProduit });
      expect(surLaSienne.status, `${String(sansProduit)}: ${surLaSienne.text}`).toBe(400);
      expect(surLaSienne.json).toEqual({ error: 'malformed' });
      expect(surPersonne.status).toBe(400);
      expect(surLaSienne.text, 'the answer is the same whether a listing lives under the id or not').toBe(surPersonne.text);
    }
    expect(await livre(sienneDeB), 'the rival\'s listing is byte-identical').toBe(avant);
    expect(await livre(personne)).toBeNull();
  });

  it('an id that is not derived, naming a rival\'s shop or a shop that does not exist: 403 not_owner either way, nothing written anywhere', async () => {
    const PV3 = 'pv-as-3';
    const avantB = (await appel(`/storefronts/${SF_B}`, { headers: B.bearer })).json['curatedItems'];
    for (const [nom, storefrontId] of [['a rival\'s shop', SF_B], ['a shop that does not exist', 'sf-personne']] as const) {
      const faux = 'lst-de-mon-choix-3';
      const r = await publier(A, { commandId: `cmd-as-ailleurs-${storefrontId}`, listingId: faux, storefrontId, productVersionId: PV3 });
      expect(r.status, `${nom}: ${r.text}`).toBe(403);
      expect(r.json, nom).toEqual({ error: 'not_owner' });
      expect(await livre(faux), `${nom}: nothing was written`).toBeNull();
      expect(await pointeur(storefrontId, PV3), `${nom}: no pointer`).toBeNull();
    }
    expect((await appel(`/storefronts/${SF_B}`, { headers: B.bearer })).json['curatedItems'], 'the rival\'s shop is unchanged').toEqual(avantB);
  });
});
