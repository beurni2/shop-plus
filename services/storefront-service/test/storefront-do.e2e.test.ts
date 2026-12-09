import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { StorefrontSchema } from '@platform/contracts';
import type { StorefrontView } from '../src/customer-projection.js';
import { DurableStorefrontStore, type StorefrontFetcher } from '../src/storefront-store.js';

/**
 * STOREFRONT-READ-PATH-1 — the REAL durable read path on the Workers runtime
 * (workerd via Miniflare) with ON-DISK persistence. Create through the command →
 * read GET /s/{slug} → the buyer-safe StorefrontView, and every durability test
 * crosses a RESTART (the Miniflare instance disposed and re-created on the SAME
 * persist dir), so the storefront + its slug pointer (Shape C) are proven to
 * survive a process death — not merely a second request. CI reaches only this
 * temp dir, never real storage. Mirrors the attribution-lock DO e2e.
 */

const SCRIPT = 'dist/worker/storefront-worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'storefront-do-'));
const T0 = '2026-07-14T08:00:00.000Z';
const T1 = '2026-07-14T09:00:00.000Z';
/** This service's own media origin, as the deployed [vars] value carries it: the shop takes only addresses minted under it. */
const MEDIA_PUBLIC_BASE = 'https://storefront-service.example.workers.dev';
const propre = (id: string, kind: 'cover' | 'avatar' | 'voice', leaf: string): string => `${MEDIA_PUBLIC_BASE}/media/storefronts/${id}/${kind}/${leaf}`;

const SELLER_001 = {
  commandId: 'cmd-seller001-create',
  id: 'sf-seller-0001',
  resellerId: 'rs-seller-0001',
  shortCode: 'SELLER-0001',
  name: 'Boutique du fondateur',
  zone: 'Ouagadougou',
  category: 'Général',
  correlationId: 'corr-001',
  at: T0,
};

function makeMf(): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: { STOREFRONT: 'StorefrontDO' },
    durableObjectsPersist: persist,
    bindings: { MEDIA_PUBLIC_BASE },
  });
}
let mf = makeMf();
async function restart(): Promise<void> {
  await mf.dispose();
  mf = makeMf(); // same persist dir = a real restart
}
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

async function create(cmd: object): Promise<{ code: number; body: { status?: string; storefront?: { slug: string; id: string } } }> {
  const res = await mf.dispatchFetch('http://sf/storefronts', { method: 'POST', body: JSON.stringify(cmd) });
  return { code: res.status, body: (await res.json()) as { status?: string; storefront?: { slug: string; id: string } } };
}
async function readSlug(slug: string): Promise<{ code: number; view: StorefrontView | { error: string } }> {
  const res = await mf.dispatchFetch(`http://sf/s/${slug}`, { method: 'GET' });
  return { code: res.status, view: (await res.json()) as StorefrontView | { error: string } };
}

describe('StorefrontDO — the durable read path GET /s/{slug}, Shape C slug pointer', () => {
  it('create → GET /s/{slug} returns the buyer-safe StorefrontView (slug DERIVED, discoverable=false)', async () => {
    const created = await create(SELLER_001);
    expect(created.body.status).toBe('created');
    expect(created.body.storefront?.slug).toBe('seller-0001');

    const read = await readSlug('seller-0001');
    expect(read.code).toBe(200);
    const view = read.view as StorefrontView;
    expect(view.id).toBe('sf-seller-0001');
    expect(view.resellerId).toBe('rs-seller-0001'); // the reseller IS the relationship (SP-I03)
    expect(view.slug).toBe('seller-0001');
    expect(view.name).toBe('Boutique du fondateur');
    expect(view.discoverable).toBe(false); // created unpublished
    // the emitted view is parseable as a canon Storefront (superset of the fields)
    expect(() => StorefrontSchema.parse(view)).not.toThrow();
  });

  it('SP-I03: the emitted StorefrontView is EXACTLY the buyer-safe allowlist — no supplier/cost/margin/commission key can ride', async () => {
    await create({ ...SELLER_001, commandId: 'c-i03', id: 'sf-i03', shortCode: 'SELLER-0009' });
    const read = await readSlug('seller-0009');
    const view = read.view as StorefrontView;
    // the top-level keys ARE the allowlist and nothing else (a new canon field
    // cannot silently leak onto the customer surface through this projection).
    expect(Object.keys(view).sort()).toEqual(
      [
        'avatar', 'bio', 'category', 'cover', 'createdAt', 'curatedItems', 'discoverable',
        'featuredItems', 'headerStyle', // ENTETES-B — deliberately admitted: presentation, never economics
        'id', 'name', 'productNotes', // VOIX-PRODUIT — deliberately admitted: her recorded voice, ready-only, no economics
        'resellerId', 'sections', 'slug', 'tagline', 'theme', 'updatedAt', 'zone',
      ].sort(),
    );
  });

  it('UNKNOWN slug → the honest 404 not-found, never a 500, never a neighbouring store', async () => {
    const read = await readSlug('aucune-boutique-9999');
    expect(read.code).toBe(404);
    expect((read.view as { error: string }).error).toBe('not_found');
  });

  it('PUBLIC-DECODE-1 (AUDIT-SHOP-2 F-03, F-26): a segment that will not decode is nobody\'s on every router road — never a 500', async () => {
    const roads: Array<[string, string]> = [
      ['GET', '/s/%FF'], ['GET', '/storefronts/%FF'], ['POST', '/storefronts/%FF/publish'], ['POST', '/storefronts/%FF/unpublish'],
      ['POST', '/storefronts/%FF/identity'], ['POST', '/storefronts/%FF/media'], ['POST', '/storefronts/%FF/voice'],
      ['POST', '/storefronts/%FF/voice/remove'], ['POST', '/storefronts/%FF/items'], ['POST', '/storefronts/%FF/items/remove'],
      ['DELETE', '/storefronts/%FF'],
    ];
    for (const [method, path] of roads) {
      const res = await mf.dispatchFetch(`http://sf${path}`, { method, ...(method === 'POST' ? { body: '{}' } : {}) });
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(await res.json(), `${method} ${path}`).toEqual({ error: 'not_found' });
    }
  });

  it('DURABLE ACROSS RESTART: a storefront + its slug pointer read back after a process death', async () => {
    await create({ ...SELLER_001, commandId: 'c-survive', id: 'sf-survive', shortCode: 'SELLER-0002' });
    const before = await readSlug('seller-0002');
    expect(before.code).toBe(200);

    await restart();

    const after = await readSlug('seller-0002');
    expect(after.code).toBe(200); // pointer + storefront both survived
    expect((after.view as StorefrontView).id).toBe('sf-survive');
  });

  it('IDEMPOTENT ACROSS RESTART: the same create command after a crash returns idempotent, no re-create', async () => {
    const cmd = { ...SELLER_001, commandId: 'c-idem', id: 'sf-idem', shortCode: 'SELLER-0003' };
    const first = await create(cmd);
    expect(first.body.status).toBe('created');
    await restart();
    const replay = await create(cmd);
    expect(replay.body.status).toBe('idempotent');
  });

  it('COLLISION SURFACED: a different command_id on an existing id is refused, the existing name kept', async () => {
    const cmd = { ...SELLER_001, commandId: 'c-base', id: 'sf-collide', shortCode: 'SELLER-0004', name: 'Premier nom' };
    await create(cmd);
    const collision = await create({ ...cmd, commandId: 'c-other', name: 'Autre nom' });
    expect(collision.body.status).toBe('collision');
    const read = await readSlug('seller-0004');
    expect((read.view as StorefrontView).name).toBe('Premier nom'); // never overwritten
  });

  it('SLUG-UNIQUE-1 (AUDIT-SHOP-2 F-01): a DIFFERENT id naming an EXISTING short code is refused `slug_taken` — the pointer still names the first shop; a collision on her own id releases its fresh slug; the claim survives a restart; a DELETE frees the slug; a malformed short code is refused before any pointer exists', async () => {
    await create({ ...SELLER_001, commandId: 'c-slug-a', id: 'sf-slug-a', shortCode: 'SELLER-0031', name: 'La vraie' });
    const vol = await create({ ...SELLER_001, commandId: 'c-slug-b', id: 'sf-slug-b', resellerId: 'rs-rival-0001', shortCode: 'SELLER-0031', name: 'La fausse' });
    expect(vol.code).toBe(409);
    expect(vol.body).toEqual({ error: 'slug_taken' });
    const read = await readSlug('seller-0031');
    expect(read.code).toBe(200);
    expect((read.view as StorefrontView).id).toBe('sf-slug-a');
    expect((read.view as StorefrontView).name).toBe('La vraie');
    // nothing was created under the refused id, and the directory holds ONE row for the slug
    expect((await mf.dispatchFetch('http://sf/storefronts/sf-slug-b', { method: 'GET' })).status).toBe(404);
    const list = (await (await mf.dispatchFetch('http://sf/storefronts', { method: 'GET' })).json()) as { id: string; slug: string }[];
    expect(list.filter((r) => r.slug === 'seller-0031').map((r) => r.id)).toEqual(['sf-slug-a']);
    // a collision on the FIRST shop's own id under a NEW short code RELEASES the
    // fresh slug: another shop can take it (the pointer did not stay claimed by
    // a shop that was never created)
    const autre = await create({ ...SELLER_001, commandId: 'c-slug-autre', id: 'sf-slug-a', shortCode: 'SELLER-0032' });
    expect(autre.body.status).toBe('collision');
    const libre = await create({ ...SELLER_001, commandId: 'c-slug-c', id: 'sf-slug-c', shortCode: 'SELLER-0032' });
    expect(libre.body.status).toBe('created');
    expect(((await readSlug('seller-0032')).view as StorefrontView).id).toBe('sf-slug-c');
    // the claim is durable: after a process death the slug is still refused…
    await restart();
    expect((await create({ ...SELLER_001, commandId: 'c-slug-d', id: 'sf-slug-d', shortCode: 'SELLER-0031' })).code).toBe(409);
    // …and only a DELETE frees it for a new shop
    expect((await mf.dispatchFetch('http://sf/storefronts/sf-slug-a', { method: 'DELETE' })).status).toBe(200);
    const reprise = await create({ ...SELLER_001, commandId: 'c-slug-d', id: 'sf-slug-d', shortCode: 'SELLER-0031' });
    expect(reprise.body.status).toBe('created');
    expect(((await readSlug('seller-0031')).view as StorefrontView).id).toBe('sf-slug-d');
    // a malformed short code: refused by name, and no object was touched
    const mal = await create({ ...SELLER_001, commandId: 'c-slug-mal', id: 'sf-slug-mal', shortCode: 'x' });
    expect(mal.code).toBe(400);
    expect(mal.body).toEqual({ error: 'malformed' });
    expect((await mf.dispatchFetch('http://sf/storefronts/sf-slug-mal', { method: 'GET' })).status).toBe(404);
  });

  it('SLUG-UNIQUE-1 (verifier): two creates RACING for one short code — exactly one wins, the other is refused by name; a re-run DELETE of a shop whose freed slug ANOTHER shop has since claimed does NOT free that shop\'s slug', async () => {
    const [x, y] = await Promise.all([
      create({ ...SELLER_001, commandId: 'c-race-x', id: 'sf-race-x', shortCode: 'SELLER-0041' }),
      create({ ...SELLER_001, commandId: 'c-race-y', id: 'sf-race-y', resellerId: 'rs-rival-0002', shortCode: 'SELLER-0041' }),
    ]);
    const issues = [x, y].map((r) => (r.code === 409 ? 'slug_taken' : r.body.status)).sort();
    expect(issues).toEqual(['created', 'slug_taken']);
    const gagnant = x.code === 200 ? 'sf-race-x' : 'sf-race-y';
    expect(((await readSlug('seller-0041')).view as StorefrontView).id).toBe(gagnant);

    // THE RE-RUN DELETE (the verifier's road): X's cleanup interrupted AFTER its
    // pointer was freed but BEFORE its directory row went — fabricated directly
    // on the objects — then Y claims the freed slug, then the operator re-runs
    // DELETE X. Before the by-id release, the absent branch erased whatever
    // pointer X's ghost row named: Y's, leaving Y alive and invisible.
    await create({ ...SELLER_001, commandId: 'c-int-x', id: 'sf-int-x', shortCode: 'SELLER-0042' });
    const ns = await mf.getDurableObjectNamespace('STOREFRONT');
    await ns.get(ns.idFromName('sf-int-x')).fetch('https://do/entry/delete', { method: 'POST' });
    await ns.get(ns.idFromName('slug:seller-0042')).fetch('https://do/pointer/delete', {
      method: 'POST',
      body: JSON.stringify({ storefrontId: 'sf-int-x' }),
    });
    const y2 = await create({ ...SELLER_001, commandId: 'c-int-y', id: 'sf-int-y', resellerId: 'rs-rival-0003', shortCode: 'SELLER-0042' });
    expect(y2.body.status).toBe('created');
    const rerun = await mf.dispatchFetch('http://sf/storefronts/sf-int-x', { method: 'DELETE' });
    expect(rerun.status).toBe(404); // X is gone — the honest absent
    // Y's page still resolves to Y, and X's ghost row is gone
    expect(((await readSlug('seller-0042')).view as StorefrontView).id).toBe('sf-int-y');
    const list = (await (await mf.dispatchFetch('http://sf/storefronts', { method: 'GET' })).json()) as { id: string }[];
    expect(list.some((r) => r.id === 'sf-int-x')).toBe(false);
    expect(list.some((r) => r.id === 'sf-int-y')).toBe(true);
    // …and a release that names the wrong shop releases nothing
    const wrong = await ns.get(ns.idFromName('slug:seller-0042')).fetch('https://do/pointer/delete', {
      method: 'POST',
      body: JSON.stringify({ storefrontId: 'sf-int-x' }),
    });
    expect(await wrong.json()).toEqual({ ok: true, released: false });
    expect(((await readSlug('seller-0042')).view as StorefrontView).id).toBe('sf-int-y');
  });

  it('SLUG-UNIQUE-1 (verifier): a shop whose pointer went missing gets it BACK from a create under its OWN slug — a collision or a replay re-heals, never releases', async () => {
    await create({ ...SELLER_001, commandId: 'c-heal', id: 'sf-heal', shortCode: 'SELLER-0043' });
    const ns = await mf.getDurableObjectNamespace('STOREFRONT');
    // the pointer vanishes (an interrupted cleanup's other half) while the entry stands
    await ns.get(ns.idFromName('slug:seller-0043')).fetch('https://do/pointer/delete', {
      method: 'POST',
      body: JSON.stringify({ storefrontId: 'sf-heal' }),
    });
    expect((await readSlug('seller-0043')).code).toBe(404);
    // a COLLISION under the shop's own slug: the fresh claim names the shop
    // that exists, so it stays — the page resolves again
    const coll = await create({ ...SELLER_001, commandId: 'c-heal-autre', id: 'sf-heal', shortCode: 'SELLER-0043' });
    expect(coll.body.status).toBe('collision');
    expect(((await readSlug('seller-0043')).view as StorefrontView).id).toBe('sf-heal');
    // …and the same for the idempotent REPLAY under the own slug
    await ns.get(ns.idFromName('slug:seller-0043')).fetch('https://do/pointer/delete', {
      method: 'POST',
      body: JSON.stringify({ storefrontId: 'sf-heal' }),
    });
    expect((await readSlug('seller-0043')).code).toBe(404);
    const rejoue = await create({ ...SELLER_001, commandId: 'c-heal', id: 'sf-heal', shortCode: 'SELLER-0043' });
    expect(rejoue.body.status).toBe('idempotent');
    expect(((await readSlug('seller-0043')).view as StorefrontView).id).toBe('sf-heal');
  });

  it('PUBLISH toggle is durable: discoverable flips true and survives a restart', async () => {
    const cmd = { ...SELLER_001, commandId: 'c-pub', id: 'sf-pub', shortCode: 'SELLER-0005' };
    await create(cmd);
    const pub = await mf.dispatchFetch('http://sf/storefronts/sf-pub/publish', {
      method: 'POST',
      body: JSON.stringify({ correlationId: 'corr-001', at: T1 }),
    });
    expect(pub.status).toBe(200);
    expect(((await pub.json()) as { status: string }).status).toBe('changed');

    await restart();

    const read = await readSlug('seller-0005');
    expect((read.view as StorefrontView).discoverable).toBe(true); // toggle survived
  });

  it('STOREFRONT-DELETE-1: DELETE erases the shop — entry, slug pointer AND directory row, durably', async () => {
    const cmd = { ...SELLER_001, commandId: 'c-del', id: 'sf-del', shortCode: 'SELLER-0007' };
    await create(cmd);
    expect((await readSlug('seller-0007')).code).toBe(200); // alive before

    const del = await mf.dispatchFetch('http://sf/storefronts/sf-del', { method: 'DELETE' });
    expect(del.status).toBe(200);
    expect((await del.json()) as object).toEqual({ status: 'deleted', slug: 'seller-0007' });

    await restart(); // the erasure must be durable, not an in-memory illusion

    expect((await readSlug('seller-0007')).code).toBe(404); // buyer read: honest not-found
    const byId = await mf.dispatchFetch('http://sf/storefronts/sf-del', { method: 'GET' });
    expect(byId.status).toBe(404); // operator read: gone too
    const list = (await (await mf.dispatchFetch('http://sf/storefronts', { method: 'GET' })).json()) as { id: string }[];
    expect(list.some((r) => r.id === 'sf-del')).toBe(false); // directory forgot it
  });

  it('STOREFRONT-DELETE-1: an UNKNOWN id answers the honest 404 — never a phantom deletion', async () => {
    const del = await mf.dispatchFetch('http://sf/storefronts/sf-jamais-cree', { method: 'DELETE' });
    expect(del.status).toBe(404);
    expect(((await del.json()) as { status: string }).status).toBe('absent');
    // and a SECOND delete of an already-deleted shop is the same honest absent —
    // re-running a possibly interrupted cleanup is safe, not a new act.
    const again = await mf.dispatchFetch('http://sf/storefronts/sf-del', { method: 'DELETE' });
    expect(again.status).toBe(404);
  });

  it('STOREFRONT-DELETE-1: an INTERRUPTED cleanup CONVERGES on re-run — the index row recovers the slug', async () => {
    // Fabricate the exact mid-flight state a crash between steps leaves behind:
    // entry erased, slug pointer + directory row still standing. The public
    // surface cannot half-delete, so the entry is erased DIRECTLY on the DO
    // instance, bypassing the router's cleanup.
    const cmd = { ...SELLER_001, commandId: 'c-conv', id: 'sf-conv', shortCode: 'SELLER-0008' };
    await create(cmd);
    const ns = await mf.getDurableObjectNamespace('STOREFRONT');
    const stub = ns.get(ns.idFromName('sf-conv'));
    await stub.fetch('https://do/entry/delete', { method: 'POST' });

    // The interrupted state is buyer-safe already (orphaned-pointer rule)…
    expect((await readSlug('seller-0008')).code).toBe(404);
    // …but the directory still remembers the ghost:
    const before = (await (await mf.dispatchFetch('http://sf/storefronts', { method: 'GET' })).json()) as { id: string }[];
    expect(before.some((r) => r.id === 'sf-conv')).toBe(true);

    // Re-running the DELETE answers the honest absent AND finishes the cleanup.
    const rerun = await mf.dispatchFetch('http://sf/storefronts/sf-conv', { method: 'DELETE' });
    expect(rerun.status).toBe(404);
    const after = (await (await mf.dispatchFetch('http://sf/storefronts', { method: 'GET' })).json()) as { id: string }[];
    expect(after.some((r) => r.id === 'sf-conv')).toBe(false); // ghost row gone
    expect((await readSlug('seller-0008')).code).toBe(404); // pointer cleared, still honest
  });

  it('PERSONNALISER-REAL-1: a saved presentation is DURABLE and reaches the buyer read path', async () => {
    const cmd = { ...SELLER_001, commandId: 'c-ident', id: 'sf-ident', shortCode: 'SELLER-0021' };
    await create(cmd);
    // (a pin is kept only for a product the shop sells, so this shop sells pv-1)
    const prend = await mf.dispatchFetch('http://sf/storefronts/sf-ident/items', { method: 'POST', body: JSON.stringify({ pid: 'pv-1' }) });
    expect(prend.status).toBe(200);
    const save = await mf.dispatchFetch('http://sf/storefronts/sf-ident/identity', {
      method: 'POST',
      body: JSON.stringify({
        patch: { name: 'Chez Bernard', tagline: 'Le bon tissu', bio: 'Ouaga', theme: 'indigo', featuredItems: ['pv-1'] },
        at: T1,
      }),
    });
    expect(save.status).toBe(200);
    expect(((await save.json()) as { status: string }).status).toBe('saved');

    await restart(); // the save must survive a process death, not just a re-read

    // THE BUYER READ PATH sees it — the whole point: personnalisation that never
    // reaches `/s/{slug}` is a screen that lies to her.
    const read = await readSlug('seller-0021');
    expect(read.code).toBe(200);
    const view = read.view as StorefrontView;
    expect(view.name).toBe('Chez Bernard');
    expect(view.tagline).toBe('Le bon tissu');
    expect(view.bio).toBe('Ouaga');
    expect(view.theme).toBe('indigo');
    expect(view.featuredItems).toEqual(['pv-1']);
    expect(view.slug).toBe('seller-0021'); // the slug is NEVER regenerated on a rename
  });

  it('PERSONNALISER-REAL-1: an absent shop is 404 and a bad patch is a NAMED 422 — never a silent no-op', async () => {
    const absent = await mf.dispatchFetch('http://sf/storefronts/sf-jamais-ident/identity', {
      method: 'POST',
      body: JSON.stringify({ patch: { name: 'Chez Bernard' }, at: T1 }),
    });
    expect(absent.status).toBe(404);
    expect(((await absent.json()) as { status: string }).status).toBe('absent');

    const refused = await mf.dispatchFetch('http://sf/storefronts/sf-ident/identity', {
      method: 'POST',
      body: JSON.stringify({ patch: { name: 'ab' }, at: T1 }),
    });
    expect(refused.status).toBe(422);
    expect((await refused.json()) as object).toEqual({ status: 'refused', reason: 'name_too_short' });
    // …and the refusal wrote NOTHING: her previous name still stands
    const read = await readSlug('seller-0021');
    expect((read.view as StorefrontView).name).toBe('Chez Bernard');
  });

  it('NOM-BOUTIQUE-1 (SP5.2): a create whose name the policy refuses is a NAMED 422 that claims NO slug — the same short code then creates under a clean name', async () => {
    const refused = await mf.dispatchFetch('http://sf/storefronts', {
      method: 'POST',
      body: JSON.stringify({ ...SELLER_001, commandId: 'c-nom-1', id: 'sf-nom', shortCode: 'SELLER-0777', name: 'Shop+ Officiel' }),
    });
    expect(refused.status).toBe(422);
    expect((await refused.json()) as object).toEqual({ status: 'refused', reason: 'name_impersonates_platform' });
    // No pointer, no shop, no directory row: the refusal happened BEFORE the claim.
    expect((await readSlug('seller-0777')).code).toBe(404);
    const rows = (await (await mf.dispatchFetch('http://sf/storefronts', { method: 'GET' })).json()) as { id: string }[];
    expect(rows.some((r) => r.id === 'sf-nom'), 'a refused create must never reach the directory').toBe(false);
    // The slug was never claimed: the same short code creates under a clean name.
    const ok = await create({ ...SELLER_001, commandId: 'c-nom-2', id: 'sf-nom', shortCode: 'SELLER-0777', name: 'Chez Fati' });
    expect(ok.body.status).toBe('created');
    expect((await readSlug('seller-0777')).code).toBe(200);
  });

  it('NOM-BOUTIQUE-1 (SP5.2): a rename the policy refuses is a NAMED 422 — one reason per rule — and her name survives a restart unchanged', async () => {
    await create({ ...SELLER_001, commandId: 'c-nom-3', id: 'sf-nom-r', shortCode: 'SELLER-0778', name: 'Chez Awa' });
    for (const [name, reason] of [
      ['Awa 70 12 34 56', 'name_carries_contact'],
      ['Merde Mode', 'name_offensive'],
      ['Boutik Plus Awa', 'name_impersonates_platform'],
    ] as const) {
      const refused = await mf.dispatchFetch('http://sf/storefronts/sf-nom-r/identity', {
        method: 'POST',
        body: JSON.stringify({ patch: { name }, at: T1 }),
      });
      expect(refused.status, name).toBe(422);
      expect((await refused.json()) as object, name).toEqual({ status: 'refused', reason });
    }
    await restart(); // the refusals must have written nothing durable
    expect(((await readSlug('seller-0778')).view as StorefrontView).name).toBe('Chez Awa');
  });

  it('ENTETES-B: headerStyle saved via the identity route is DURABLE and rides the buyer read path', async () => {
    const cmd = { ...SELLER_001, commandId: 'c-entete', id: 'sf-entete', shortCode: 'SELLER-0022' };
    await create(cmd);
    // her page starts on the shipped default — the canon backfill, by value
    expect(((await readSlug('seller-0022')).view as StorefrontView).headerStyle).toBe('classique');

    const save = await mf.dispatchFetch('http://sf/storefronts/sf-entete/identity', {
      method: 'POST',
      body: JSON.stringify({ patch: { headerStyle: 'royale' }, at: T1 }),
    });
    expect(save.status).toBe(200);
    expect(((await save.json()) as { status: string }).status).toBe('saved');

    await restart(); // the header she chose must survive a process death

    const read = await readSlug('seller-0022');
    expect(read.code).toBe(200);
    expect((read.view as StorefrontView).headerStyle).toBe('royale');

    // …and an unknown key is the NAMED 422, with the stored value untouched
    const refused = await mf.dispatchFetch('http://sf/storefronts/sf-entete/identity', {
      method: 'POST',
      body: JSON.stringify({ patch: { headerStyle: 'baroque' }, at: T1 }),
    });
    expect(refused.status).toBe(422);
    expect((await refused.json()) as object).toEqual({ status: 'refused', reason: 'unknown_header_style' });
    expect(((await readSlug('seller-0022')).view as StorefrontView).headerStyle).toBe('royale');
  });

  it('ENTETES-L: EVERY newly-canon key SAVES through the real DO — the « Masque » failure, pinned', async () => {
    // THIS IS THE ASSERTION THAT WAS MISSING ON 2026-07-30. « Masque » shipped
    // in the seller's picker while the deployed Worker still held the previous
    // canon set, so `unknown_header_style` refused her save — a broken screen,
    // not a broken feature. The test above proves an UNKNOWN key is refused;
    // nothing proved a NEWLY-ADDED one is accepted, which is the half that
    // actually breaks a seller.
    //
    // Asserted as a SET over the six, and against the REAL Durable Object over
    // fetch, because that is the surface the deploy changes. It stays honest
    // for the next bump: add a key to canon without deploying and this is the
    // test that says so.
    const SIX = ['fildor', 'bazin', 'couverture', 'billet', 'enseigne', 'hologramme'] as const;
    const cmd = { ...SELLER_001, commandId: 'c-entl', id: 'sf-entl', shortCode: 'SELLER-0023' };
    await create(cmd);
    for (const key of SIX) {
      const save = await mf.dispatchFetch('http://sf/storefronts/sf-entl/identity', {
        method: 'POST',
        body: JSON.stringify({ patch: { headerStyle: key }, at: T1 }),
      });
      expect(save.status, `${key}: refused by the service`).toBe(200);
      expect(((await save.json()) as { status: string }).status, key).toBe('saved');
      expect(((await readSlug('seller-0023')).view as StorefrontView).headerStyle, `${key}: not on the buyer read path`).toBe(key);
    }
    // and it survives a process death on the last of them, as royale does above
    await restart();
    expect(((await readSlug('seller-0023')).view as StorefrontView).headerStyle).toBe('hologramme');
  });

  it('MOCK-CERTIFIED: DurableStorefrontStore forwards over fetch to the REAL DO — the adapter is not a lie', async () => {
    // the same StorefrontStore interface the route uses, wired to the workerd DO
    const worker: StorefrontFetcher = {
      async fetch(req: Request): Promise<Response> {
        const body = req.method === 'GET' ? undefined : await req.text();
        return (await mf.dispatchFetch(req.url, {
          method: req.method,
          ...(body !== undefined ? { body } : {}),
        })) as unknown as Response;
      },
    };
    const store = new DurableStorefrontStore(worker);
    const created = await store.create({ ...SELLER_001, commandId: 'c-adapter', id: 'sf-adapter', shortCode: 'SELLER-0006' });
    expect(created.status).toBe('created');
    expect(await store.getBySlug('seller-0006').then((s) => s?.id)).toBe('sf-adapter'); // read through the adapter
    expect(await store.getBySlug('nope-9999')).toBeUndefined(); // 404 → undefined, honest
  });
});

/**
 * ENTETES-C — her framing rides the DURABLE path: set via the identity route,
 * carried INSIDE `cover`/`avatar` on the buyer read (NO new StorefrontView
 * field — proven on the emitted keys), survives a restart, and a NEW media
 * write for that kind starts UNFRAMED while the other kind keeps its framing.
 */
describe('StorefrontDO — ENTETES-C: photo focus is durable and a new photo starts unframed', () => {
  const media = (id: string, kind: 'cover' | 'avatar', url: string) =>
    mf.dispatchFetch(`http://sf/storefronts/${id}/media`, {
      method: 'POST',
      body: JSON.stringify({ kind, url, at: T1 }),
    });
  const identity = (id: string, patch: object) =>
    mf.dispatchFetch(`http://sf/storefronts/${id}/identity`, {
      method: 'POST',
      body: JSON.stringify({ patch, at: T1 }),
    });

  it('focus set via /identity reaches GET /s/{slug} inside cover/avatar, survives restart, clears on a NEW photo', async () => {
    // SLUG-UNIQUE-1: this case once reused `SELLER-0023` (sf-entl's code above) and
    // silently re-pointed that slug to sf-focus — the exact hijack the law now
    // refuses. Its own code, and the create asserted, so a refusal can never
    // hide behind a 404 further down.
    const cmd = { ...SELLER_001, commandId: 'c-focus', id: 'sf-focus', shortCode: 'SELLER-0025' };
    expect((await create(cmd)).body.status).toBe('created');
    expect((await media('sf-focus', 'cover', propre('sf-focus', 'cover', 'cover-1.jpg'))).status).toBe(200);
    expect((await media('sf-focus', 'avatar', propre('sf-focus', 'avatar', 'avatar-1.jpg'))).status).toBe(200);

    const save = await identity('sf-focus', { coverFocus: { x: 10, y: 90 }, avatarFocus: { x: 40, y: 20 } });
    expect(save.status).toBe(200);
    expect(((await save.json()) as { status: string }).status).toBe('saved');

    // THE BUYER READ PATH carries the framing INSIDE the existing sub-objects…
    const read = await readSlug('seller-0025');
    expect(read.code).toBe(200);
    const view = read.view as StorefrontView;
    expect(view.cover).toEqual({ status: 'live', url: propre('sf-focus', 'cover', 'cover-1.jpg'), focus: { x: 10, y: 90 } });
    expect(view.avatar).toEqual({ mode: 'photo', url: propre('sf-focus', 'avatar', 'avatar-1.jpg'), focus: { x: 40, y: 20 } });
    // …and the view grew NO new top-level field for it (the SP-I03 allowlist is unchanged)
    expect(Object.keys(view).some((k) => /focus/i.test(k))).toBe(false);

    await restart(); // her framing must survive a process death

    const after = (await readSlug('seller-0025')).view as StorefrontView;
    expect(after.cover.focus).toEqual({ x: 10, y: 90 });
    expect(after.avatar.focus).toEqual({ x: 40, y: 20 });

    // A NEW cover upload starts UNFRAMED — proven on the READ path — while the
    // avatar keeps the framing she chose for the portrait she still has.
    expect((await media('sf-focus', 'cover', propre('sf-focus', 'cover', 'cover-2.jpg'))).status).toBe(200);
    const fresh = (await readSlug('seller-0025')).view as StorefrontView;
    expect(fresh.cover.url).toBe(propre('sf-focus', 'cover', 'cover-2.jpg'));
    expect(fresh.cover.focus).toBeUndefined(); // stale framing never crops a new photo
    expect(fresh.avatar.focus).toEqual({ x: 40, y: 20 }); // the other kind survives
  });

  it('a malformed pair is the NAMED 422 `bad_focus`; framing a photo-less kind is `no_photo_to_frame`', async () => {
    const cmd = { ...SELLER_001, commandId: 'c-focus-r', id: 'sf-focus-r', shortCode: 'SELLER-0024' };
    await create(cmd);
    // no photo at all yet → no_photo_to_frame
    const noPhoto = await identity('sf-focus-r', { coverFocus: { x: 50, y: 50 } });
    expect(noPhoto.status).toBe(422);
    expect((await noPhoto.json()) as object).toEqual({ status: 'refused', reason: 'no_photo_to_frame' });
    // a real photo, then a malformed pair → bad_focus, and the store is untouched
    await media('sf-focus-r', 'cover', propre('sf-focus-r', 'cover', 'cover.jpg'));
    const bad = await identity('sf-focus-r', { coverFocus: { x: 1.5, y: 2 } });
    expect(bad.status).toBe(422);
    expect((await bad.json()) as object).toEqual({ status: 'refused', reason: 'bad_focus' });
    expect(((await readSlug('seller-0024')).view as StorefrontView).cover.focus).toBeUndefined();
  });
});


describe('VOIX-SUPPRIMER-1 — the remove route on the REAL worker, over HTTP', () => {
  /**
   * The route shipped with zero service-side tests: the reseller walk proves the
   * APP posts to /voice/remove, and nothing proved the worker answers. This
   * drives the shipped bundle: set a note through the real voice route, remove
   * it, read the shop back, and ask again.
   */
  const VS = {
    commandId: 'cmd-vs-create',
    id: 'sf-vs-0001',
    resellerId: 'rs-vs-0001',
    shortCode: 'VOIXSUP-0001',
    name: 'Boutique du fondateur',
    zone: 'Ouagadougou',
    category: 'Général',
    correlationId: 'corr-vs',
    at: T0,
  };
  const voix = (id: string, body: object) =>
    mf.dispatchFetch(`http://sf/storefronts/${id}/voice`, { method: 'POST', body: JSON.stringify(body) });
  const retirer = (id: string, body: object) =>
    mf.dispatchFetch(`http://sf/storefronts/${id}/voice/remove`, { method: 'POST', body: JSON.stringify(body) });

  it('set → remove → the note is GONE from the answer AND from a fresh read; asking again is no_note', async () => {
    expect((await create(VS)).body.status).toBe('created');
    const set = await voix('sf-vs-0001', { pid: 'pv-vs-1', url: propre('sf-vs-0001', 'voice', 'pv-vs-1-a.m4a'), durationMs: 8_000, at: T0 });
    expect(set.status).toBe(200);

    const rem = await retirer('sf-vs-0001', { pid: 'pv-vs-1', at: '2026-08-12T13:00:00.000Z' });
    expect(rem.status).toBe(200);
    const remBody = (await rem.json()) as { status: string; storefront?: { productNotes: Record<string, unknown> } };
    expect(remBody.status).toBe('removed');
    // the shop rides back on the answer, and the key is ABSENT from it
    expect(Object.hasOwn(remBody.storefront!.productNotes, 'pv-vs-1')).toBe(false);

    // the DURABLE truth agrees — a fresh read, not the response\'s echo
    const read = await mf.dispatchFetch('http://sf/storefronts/sf-vs-0001', { method: 'GET' });
    const shop = (await read.json()) as { productNotes: Record<string, unknown> };
    expect(Object.hasOwn(shop.productNotes, 'pv-vs-1')).toBe(false);

    // repeat: no_note, 200 — the act is safe to arrive twice
    const again = await retirer('sf-vs-0001', { pid: 'pv-vs-1', at: T0 });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { status: string }).status).toBe('no_note');
  });

  it('an absent shop is 404, a bodyless or pid-less ask is 400 — never a phantom success', async () => {
    const absent = await retirer('sf-vs-jamais', { pid: 'pv-x', at: T0 });
    expect(absent.status).toBe(404);
    const malforme = await mf.dispatchFetch('http://sf/storefronts/sf-vs-0001/voice/remove', {
      method: 'POST',
      body: 'pas du json',
    });
    expect(malforme.status).toBe(400);
    const sansPid = await retirer('sf-vs-0001', { at: T0 });
    expect(sansPid.status).toBe(400);
  });

  it('the removal SURVIVES a restart — durable, not in-memory', async () => {
    await restart();
    const read = await mf.dispatchFetch('http://sf/storefronts/sf-vs-0001', { method: 'GET' });
    expect(read.status).toBe(200);
    const shop = (await read.json()) as { productNotes: Record<string, unknown> };
    expect(Object.hasOwn(shop.productNotes, 'pv-vs-1')).toBe(false);
  });
});

/**
 * DURCISSEMENT-SERVICE-1 (AUDIT-SHOP-2 F-65) — THE SERVER STAMPS THE CLOCK.
 *
 * Every storefront write used to carry the CLIENT's `at` into `createdAt` /
 * `updatedAt` and the event's `serverTime` — a reseller could set her shop's
 * clock to 2099 and sit on top of the directory's ordering truth. The router
 * now stamps `at` itself on every write road; whatever a body says is ignored.
 * Not a money field, not a canon shape change: who sets the field, not what
 * the field is.
 */
describe('DURCISSEMENT-SERVICE-1 (F-65) — a client at = 2099 never becomes the shop\'s clock', () => {
  const FUTUR = '2099-01-01T00:00:00.000Z';
  const entre = (stamp: string, avant: number, etiquette: string): void => {
    expect(stamp, etiquette).not.toBe(FUTUR);
    expect(Date.parse(stamp), etiquette).toBeGreaterThanOrEqual(avant);
    expect(Date.parse(stamp), etiquette).toBeLessThanOrEqual(Date.now() + 1_000);
  };

  it('create · publish · identity · items — createdAt, updatedAt and serverTime are the router\'s own instants', async () => {
    const avant = Date.now() - 1_000;
    const created = await create({ ...SELLER_001, commandId: 'c-f65', id: 'sf-f65', shortCode: 'SELLER-0065', at: FUTUR });
    expect(created.body.status).toBe('created');
    const lu1 = (await readSlug('seller-0065')).view as StorefrontView;
    entre(lu1.createdAt, avant, 'createdAt at create');
    entre(lu1.updatedAt, avant, 'updatedAt at create');

    const pub = await mf.dispatchFetch('http://sf/storefronts/sf-f65/publish', {
      method: 'POST',
      body: JSON.stringify({ correlationId: 'corr-f65', at: FUTUR }),
    });
    const pubBody = (await pub.json()) as { status: string; storefront: { updatedAt: string }; event: { envelope: { serverTime: string } } };
    expect(pubBody.status).toBe('changed');
    entre(pubBody.storefront.updatedAt, avant, 'updatedAt at publish');
    entre(pubBody.event.envelope.serverTime, avant, 'serverTime on the published event');

    const save = await mf.dispatchFetch('http://sf/storefronts/sf-f65/identity', {
      method: 'POST',
      body: JSON.stringify({ patch: { name: 'Chez F65' }, at: FUTUR }),
    });
    expect(save.status).toBe(200);
    entre(((await readSlug('seller-0065')).view as StorefrontView).updatedAt, avant, 'updatedAt at identity');

    const add = await mf.dispatchFetch('http://sf/storefronts/sf-f65/items', {
      method: 'POST',
      body: JSON.stringify({ pid: 'pv-f65', at: FUTUR }),
    });
    expect(add.status).toBe(200);
    entre(((await readSlug('seller-0065')).view as StorefrontView).updatedAt, avant, 'updatedAt at items/add');
  });

  it('media · voice · voice/remove · items/remove · unpublish — every remaining write road, each a REAL change, each stamped at ITS call site (verifier MINOR 1: call sites, not the helper)', async () => {
    const avant = Date.now() - 1_000;
    const created = await create({ ...SELLER_001, commandId: 'c-f65b', id: 'sf-f65b', shortCode: 'SELLER-0066', at: FUTUR });
    expect(created.body.status).toBe('created');
    const poste = (path: string, body: object) =>
      mf.dispatchFetch(`http://sf/storefronts/sf-f65b/${path}`, { method: 'POST', body: JSON.stringify(body) });
    const luApres = async (etiquette: string): Promise<void> => {
      const raw = (await (await mf.dispatchFetch('http://sf/storefronts/sf-f65b', { method: 'GET' })).json()) as { updatedAt: string };
      entre(raw.updatedAt, avant, etiquette);
    };
    // each road is a real change so `updatedAt` MOVES — to the router's instant, never 2099
    expect((await poste('items', { pid: 'pv-f65b', at: FUTUR })).status).toBe(200);
    expect((await poste('media', { kind: 'cover', url: propre('sf-f65b', 'cover', 'f65b.jpg'), at: FUTUR })).status).toBe(200);
    await luApres('updatedAt at media');
    expect((await poste('voice', { pid: 'pv-f65b', url: propre('sf-f65b', 'voice', 'pv-f65b-a.m4a'), durationMs: 8_000, at: FUTUR })).status).toBe(200);
    await luApres('updatedAt at voice');
    expect((await poste('voice/remove', { pid: 'pv-f65b', at: FUTUR })).status).toBe(200);
    await luApres('updatedAt at voice/remove');
    expect((await poste('items/remove', { pid: 'pv-f65b', at: FUTUR })).status).toBe(200);
    await luApres('updatedAt at items/remove');
    expect((await poste('publish', { correlationId: 'corr-f65b', at: FUTUR })).status).toBe(200);
    const unpub = await poste('unpublish', { correlationId: 'corr-f65b', at: FUTUR });
    const body = (await unpub.json()) as { status: string; storefront: { updatedAt: string }; event: { envelope: { serverTime: string } } };
    expect(body.status).toBe('changed');
    entre(body.storefront.updatedAt, avant, 'updatedAt at unpublish');
    entre(body.event.envelope.serverTime, avant, 'serverTime on the unpublished event');
  });
});
