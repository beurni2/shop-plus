import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boutiqueDe, cleC, OPS_SECRET, seance, type Boutique, type Seance } from './seance';
import type { StorefrontView } from '../src/customer-projection.js';

/**
 * STOREFRONT-DEPLOY-1 — the COMBINED Worker on the real workerd runtime
 * (Miniflare), with BOTH Durable Objects bound AND a real local R2 bucket. This
 * proves the composition-root wiring — the namespace→fetcher shim, so
 * `GET /s/{slug}` resolves through the DO — and the R2 media path: upload → store
 * in R2 → read back through `GET /media/{key}` with the immutable cache header.
 *
 * SERVICE-WRITE-AUTH-1 added the write-gate proof below; ACCES-ARME-2 (a2b phase
 * 2, founder « Seated » 2026-09-05) retired the shared key it proved, so the gate
 * proven here is the SESSION gate: every write and every reseller read is 401
 * without an ACTIVE session and succeeds with hers; every buyer read answers with
 * no credential; the 401 is not an existence oracle; a Worker with NO account book
 * bound can resolve no session and fails closed; the retired header opens nothing.
 * `S` is the ONE reseller this suite seats on the real doors (`test/seance.ts`)
 * — every shop below is hers, by the account id the book minted.
 *
 * WHAT THIS PROVES vs NOT: this exercises the real code paths (shim, R2 put/get,
 * the read route, the unguessable key, the auth gate). It does NOT prove the
 * wrangler.toml migration or a real Cloudflare deploy — Miniflare binds these by
 * its own config, not the wrangler file (founder's warning). Those stay unproven
 * until a deploy runs. The secret here is a TEST secret configured explicitly.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'combined-do-'));
const T0 = '2026-07-14T08:00:00.000Z';

/** The seated reseller (ACCES-ARME-2) and her bearer alone — the same header
 * set the retired key used to occupy, so every call below is otherwise
 * byte-identical to what it sent before. */
let S: Seance;
const bearerDe = (s: Seance): { Authorization: string } => ({ Authorization: s.bearer.Authorization });
const bearer = (): { Authorization: string } => bearerDe(S);

/** A shop carries its owner's digits (`boutiqueDe`), and an account has one
 * shop — so every shop this suite creates has its own seated owner, and every
 * call on a shop carries that owner's session. */
let A: Seance, D: Seance, I: Seance, C: Seance, L: Seance, T: Seance, R: Seance, P: Seance;
let shS: Boutique, shA: Boutique, shD: Boutique, shI: Boutique, shC: Boutique, shL: Boutique, shT: Boutique, shR: Boutique, shP: Boutique;

const SELLER_001 = () => ({
  commandId: 'cmd-seller001-create',
  id: shS.id,
  resellerId: S.accountId,
  shortCode: shS.shortCode,
  name: 'Boutique du fondateur',
  zone: 'Ouagadougou',
  category: 'Général',
  correlationId: 'corr-001',
  at: T0,
});

/** A minimal VALID PNG the media validator accepts: sig + IHDR 256×256. */
function tinyPng(): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0); // signature
  b.set([0x00, 0x00, 0x00, 0x0d], 8); // IHDR length 13
  b.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  b.set([0x00, 0x00, 0x01, 0x00], 16); // width 256
  b.set([0x00, 0x00, 0x01, 0x00], 20); // height 256
  return b;
}

/**
 * The producer's catalogue behind the OFFER binding. Canon v2.0.0 projection values
 * (exactly seven fields). Three products, each earning its place:
 *   · `pv-bazin-0001`  — the browse fixture, in stock, no photographs.
 *   · `pv-auth-1`      — carries RELATIVE assetRefs, so the media-base join is
 *                        observable end to end rather than asserted on a stub.
 *   · `pv-epuise-1`    — `available: 0`, which the producer still emits as a VALID
 *                        projection (there is no `available > 0` guard in
 *                        `buildSupplyProjection`). This is the product that proves
 *                        `inStock` is derived and not hardcoded true.
 */
const SUPPLY = [
  {
    productVersionId: 'pv-bazin-0001',
    offerVersion: 'ov-1',
    basePrice: 10_000,
    resellerCommission: 750,
    available: 10,
    productName: 'Bazin',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
  },
  {
    productVersionId: 'pv-auth-1',
    offerVersion: 'ov-auth-live',
    basePrice: 1_500,
    resellerCommission: 200,
    available: 4,
    productName: 'Pagne wax',
    assetRefs: ['media/hero-square/cap-1', 'media/hero-vertical/cap-1'],
    category: 'fashion_bags_fabrics',
  },
  {
    productVersionId: 'pv-epuise-1',
    offerVersion: 'ov-epuise',
    basePrice: 3_000,
    resellerCommission: 300,
    available: 0, // the producer emits this happily — the buyer surface must not lie about it
    productName: 'Sac cuir',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
  },
  {
    productVersionId: 'pv-a2-1',
    offerVersion: 'ov-a2-live',
    basePrice: 8_000,
    resellerCommission: 600,
    available: 7,
    productName: 'Bogolan',
    assetRefs: ['media/hero-square/cap-a2', 'media/proof/cap-a2'],
    category: 'fashion_bags_fabrics',
  },
];

/**
 * Product versions the producer has STOPPED serving — an offer that LAPSED after it
 * was published. Mutable on purpose: it is the only way to reach the state the buyer
 * join must handle honestly (membership stated, product undescribable), now that
 * publish itself refuses when supply cannot be read. Before PUBLISH-PRICE-1 this
 * state was reached by publishing a pid the producer never knew — which publish now
 * correctly rejects, so the scenario had to become the REALISTIC one it always
 * modelled: the offer was live when she published and is gone now.
 */
const LAPSED = new Set<string>();

/** PRODUCT-MEDIA-BASE-1 — boutik's media origin as the deployed [vars] value would
 *  carry it. Trailing slash on purpose: the join must normalise, not double it. */
const PRODUCT_MEDIA_BASE = 'https://media-service.example.workers.dev/media/';

/** MEDIA-2 — THIS SERVICE'S OWN origin, as the deployed [vars] value carries it.
 *  It shipped EMPTY, so every minted media url was the relative `/media/{key}` —
 *  unloadable by React Native's <Image> and 404 in a browser — and the e2e missed
 *  it because it compared the stored url to the returned url, both equally
 *  relative. The binding is set here so the harness exercises the real shape. */
const MEDIA_PUBLIC_BASE = 'https://storefront-service.example.workers.dev';

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO' },
  r2Buckets: ['BUCKET'],
  durableObjectsPersist: persist,
  bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET, PRODUCT_MEDIA_BASE, MEDIA_PUBLIC_BASE },
  // BROWSE-SUPPLY-BINDING-1 — a REAL service binding through workerd (miniflare's
  // serviceBindings), emulating boutik's collection producer: fresh asOf computed
  // AT REQUEST TIME so the 15-minute bound passes, one Bazin item, exact-path
  // routing (anything else 404s naming itself, like a real Worker would).
  serviceBindings: {
    OFFER: async (request: Request) => {
      const path = new URL(request.url).pathname;
      const asOf = new Date().toISOString();
      // The COLLECTION route (browse). One item, matching the original fixture.
      if (path === '/supply-projections') {
        return Response.json({ asOf, items: [{ version: 1, asOf, value: SUPPLY[0]! }] });
      }
      // PUBLISH-PRICE-1 — the SINGLE route the signing path reads. Producer shape
      // (`services/offer-service/src/supply-endpoint.ts`): the bare read-model
      // envelope `{version, asOf, value}`, GET only, 404 for an unknown pid.
      const single = /^\/supply-projection\/([^/]+)$/.exec(path);
      if (single) {
        const pid = decodeURIComponent(single[1]!);
        const value = LAPSED.has(pid) ? undefined : SUPPLY.find((v) => v.productVersionId === pid);
        if (value === undefined) {
          // THE PRODUCER'S EXACT DENIAL BYTES (supply-endpoint.ts:154) — mock
          // certification: the previous shape here put the marker in `status`
          // and carried no `reason`, which the real producer never emits; the
          // watcher's body check (AUTO-HIDE-WATCH-1) would have read that drift
          // as `unknown` and this suite would have proven nothing about hides.
          return Response.json(
            { service: 'offer-service', status: 'not_found', reason: 'unknown_product_version' },
            { status: 404 },
          );
        }
        return Response.json({ version: 1, asOf, value });
      }
      return Response.json({ service: 'offer-service', status: 'not_found' }, { status: 404 });
    },
  },
});

// A SECOND Worker with NO account book and no secret — to prove the gate fails
// CLOSED: no session can resolve, so a write with a bearer and one without both 401.
const persistNoSecret = mkdtempSync(join(tmpdir(), 'combined-nosecret-'));
const mfNoSecret = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO' },
  r2Buckets: ['BUCKET'],
  durableObjectsPersist: persistNoSecret,
  // deliberately NO `bindings` and NO COMPTES → nothing can authorise a write
});

// A THIRD Worker with the CUSTODY WIRES armed (audit E6) — to prove /health
// answers `custody` presence truthfully in BOTH directions. Values are fakes:
// health reports set/unset, never a value, so fakes prove exactly as much.
const persistArmed = mkdtempSync(join(tmpdir(), 'combined-armed-'));
const mfArmed = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO' },
  r2Buckets: ['BUCKET'],
  durableObjectsPersist: persistArmed,
  bindings: {
    SERA_INTAKE_BASE: 'https://sera-intake.example.workers.dev',
    SERA_INTAKE_SECRET: 'test-sera-intake-secret-e6',
    SHOP_ARM_SECRET: 'test-shop-arm-secret-e6',
    // DURCISSEMENT-SERVICE-2 (F-68) — the fourth wire, Séra's progress split.
    SERA_PROGRESS_SECRET: 'test-sera-progress-secret-f68',
  },
});

beforeAll(async () => {
  S = await seance(mf, 'combined');
  A = await seance(mf, 'combined-auth');
  D = await seance(mf, 'combined-del');
  I = await seance(mf, 'combined-ident');
  C = await seance(mf, 'combined-cover');
  L = await seance(mf, 'combined-list');
  T = await seance(mf, 'combined-a2');
  R = await seance(mf, 'combined-remise');
  P = await seance(mf, 'combined-lapse');
  shS = boutiqueDe(S, 'SELLER');
  shA = boutiqueDe(A, 'AUTH');
  shD = boutiqueDe(D, 'SELLER');
  shI = boutiqueDe(I, 'SELLER');
  shC = boutiqueDe(C, 'SELLER');
  shL = boutiqueDe(L, 'LIST');
  shT = boutiqueDe(T, 'AATWO');
  shR = boutiqueDe(R, 'REMISE');
  shP = boutiqueDe(P, 'LAPSE');
}, 60_000);

afterAll(async () => {
  await mf.dispose();
  await mfNoSecret.dispose();
  await mfArmed.dispose();
  rmSync(persist, { recursive: true, force: true });
  rmSync(persistNoSecret, { recursive: true, force: true });
  rmSync(persistArmed, { recursive: true, force: true });
});

describe('combined Worker — the shim + the R2 media path, on real workerd', () => {
  it('COMPOSITION: POST /storefronts then GET /s/{slug} resolves through the shim to the StorefrontView', async () => {
    const created = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: bearer(),
      body: JSON.stringify(SELLER_001()),
    });
    expect(((await created.json()) as { status: string }).status).toBe('created');
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${shS.id}/publish`, { method: 'POST', headers: bearer(), body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });

    const read = await mf.dispatchFetch(`http://c/s/${shS.slug}`, { method: 'GET' });
    expect(read.status).toBe(200);
    const view = (await read.json()) as StorefrontView;
    expect(view.id).toBe(shS.id);
    expect(view.slug).toBe(shS.slug); // the DO answered via the fetcher shim
  });

  it('R2 WRITE→READ: an upload lands in R2 and reads back through GET /media/{key} with the immutable cache', async () => {
    const up = await mf.dispatchFetch(`http://c/media/upload?kind=cover&storefrontId=${shS.id}`, {
      method: 'POST',
      headers: bearer(),
      body: tinyPng(),
    });
    expect(up.status).toBe(201);
    const rec = (await up.json()) as { url: string; kind: string; status: string };
    expect(rec.kind).toBe('cover');
    // the read URL is the SERVICE route, never the bucket; the key is an unguessable
    // uuid, never a sequential media-${seq} (founder ruling).
    //
    // MEDIA-2: this used to pin the RELATIVE `/media/…` shape — i.e. it pinned the
    // bug. An absolute origin is what a phone and a browser can actually fetch, so
    // the origin is asserted too, and the path shape is asserted after stripping it.
    expect(rec.url.startsWith(`${MEDIA_PUBLIC_BASE}/`)).toBe(true);
    const recPath = rec.url.slice(MEDIA_PUBLIC_BASE.length);
    expect(recPath).toMatch(new RegExp(`^/media/storefronts/${shS.id}/cover/[0-9a-f-]{36}\\.png$`));
    expect(rec.url).not.toMatch(/media-\d+/);

    const read = await mf.dispatchFetch(`http://c${recPath}`, { method: 'GET' });
    expect(read.status).toBe(200);
    expect(read.headers.get('content-type')).toBe('image/png');
    expect(read.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    const bytes = new Uint8Array(await read.arrayBuffer());
    expect(bytes.length).toBe(64); // the exact bytes we uploaded, round-tripped through R2
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('an unknown media key → the honest 404, never a 500', async () => {
    const read = await mf.dispatchFetch('http://c/media/storefronts/sf-x/cover/nope.png', { method: 'GET' });
    expect(read.status).toBe(404);
  });

  /**
   * ═══ PORTÉE-MEDIA — THE iPHONE'S PLAYER ASKS IN RANGES (founder, 2026-08-13) ═══
   *
   * « for the audio i am getting the la note ne se lit pas and not hearing
   * anything … and the seconds are not counting » — from an iPhone. iOS
   * AVPlayer probes a media URL with `Range: bytes=0-1` and REFUSES the whole
   * resource when the server answers 200-full-body with no Accept-Ranges (the
   * exact response this route used to give — the same day's seam drive
   * recorded it). Android's player tolerates it, which is why every Android
   * road stayed green while every iPhone heard silence: the item never loads,
   * no status ever fires, and the app's watchdog (correctly) says « La note ne
   * se lit pas ». Safari's <audio> on the buyer page needs the same semantics.
   *
   * These tests were written RED against the 200-full behaviour, then the
   * route learned ranges (R2 serves them natively).
   */
  it('PORTÉE-MEDIA: the AVPlayer probe — Range: bytes=0-1 answers 206 with exactly two bytes and the total', async () => {
    const up = await mf.dispatchFetch(`http://c/media/upload?kind=cover&storefrontId=${shS.id}`, {
      method: 'POST',
      headers: bearer(),
      body: tinyPng(),
    });
    expect(up.status).toBe(201);
    const rec = (await up.json()) as { url: string };
    const recPath = rec.url.slice(MEDIA_PUBLIC_BASE.length);

    const probe = await mf.dispatchFetch(`http://c${recPath}`, {
      method: 'GET',
      headers: { Range: 'bytes=0-1' },
    });
    expect(probe.status, 'a ranged ask must be answered 206, never 200-full — iOS refuses the media otherwise').toBe(206);
    expect(probe.headers.get('content-range')).toBe('bytes 0-1/64');
    expect(probe.headers.get('accept-ranges')).toBe('bytes');
    expect(probe.headers.get('content-length')).toBe('2');
    const bytes = new Uint8Array(await probe.arrayBuffer());
    expect([...bytes]).toEqual([0x89, 0x50]); // the PNG signature's first two bytes — the range is REAL, not a re-labelled full body
  });

  it('PORTÉE-MEDIA: open-ended and suffix ranges serve the right slices; the full read advertises ranges', async () => {
    const up = await mf.dispatchFetch(`http://c/media/upload?kind=cover&storefrontId=${shS.id}`, {
      method: 'POST',
      headers: bearer(),
      body: tinyPng(),
    });
    const rec = (await up.json()) as { url: string };
    const recPath = rec.url.slice(MEDIA_PUBLIC_BASE.length);

    const tail = await mf.dispatchFetch(`http://c${recPath}`, { method: 'GET', headers: { Range: 'bytes=60-' } });
    expect(tail.status).toBe(206);
    expect(tail.headers.get('content-range')).toBe('bytes 60-63/64');
    expect(new Uint8Array(await tail.arrayBuffer()).length).toBe(4);

    const suffix = await mf.dispatchFetch(`http://c${recPath}`, { method: 'GET', headers: { Range: 'bytes=-8' } });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get('content-range')).toBe('bytes 56-63/64');
    expect(new Uint8Array(await suffix.arrayBuffer()).length).toBe(8);

    // The unranged read stays a 200 full body — and now SAYS ranges are
    // welcome, which is what lets a player ask for them at all.
    const full = await mf.dispatchFetch(`http://c${recPath}`, { method: 'GET' });
    expect(full.status).toBe(200);
    expect(full.headers.get('accept-ranges')).toBe('bytes');
    expect(new Uint8Array(await full.arrayBuffer()).length).toBe(64);
  });

  it('PORTÉE-MEDIA: a range past the end answers 416 with the total; a malformed Range is ignored, never a 500', async () => {
    const up = await mf.dispatchFetch(`http://c/media/upload?kind=cover&storefrontId=${shS.id}`, {
      method: 'POST',
      headers: bearer(),
      body: tinyPng(),
    });
    const rec = (await up.json()) as { url: string };
    const recPath = rec.url.slice(MEDIA_PUBLIC_BASE.length);

    const beyond = await mf.dispatchFetch(`http://c${recPath}`, { method: 'GET', headers: { Range: 'bytes=999-' } });
    expect(beyond.status).toBe(416);
    expect(beyond.headers.get('content-range')).toBe('bytes */64');

    const malformed = await mf.dispatchFetch(`http://c${recPath}`, { method: 'GET', headers: { Range: 'zorbles=nope' } });
    expect(malformed.status, 'an unparseable Range is IGNORED per RFC 7233 — the full body answers').toBe(200);
    expect(new Uint8Array(await malformed.arrayBuffer()).length).toBe(64);
  });
});

/**
 * SERVICE-WRITE-AUTH-1 — the write gate. Every write endpoint is 401 without the
 * shared key and processed with it; every read answers with no key; the 401 leaks
 * nothing about existence; and a Worker with no secret refuses all writes.
 */
describe('SERVICE-WRITE-AUTH-1 → ACCES-ARME-2 — the session write gate', () => {
  const AUTH_SF = () => ({
    commandId: 'cmd-auth-create',
    id: shA.id,
    resellerId: A.accountId,
    shortCode: shA.shortCode,
    name: 'Boutique gate',
    zone: 'Ouagadougou',
    category: 'Général',
    correlationId: 'corr-auth',
    at: T0,
  });

  it('POST /storefronts is gated: 401 without a session, created with hers', async () => {
    const noKey = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      body: JSON.stringify(AUTH_SF()),
    });
    expect(noKey.status).toBe(401);
    expect((await noKey.json()) as unknown).toEqual({ error: 'unauthorized' });

    const withKey = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: bearerDe(A),
      body: JSON.stringify(AUTH_SF()),
    });
    expect(withKey.status).toBe(200);
    expect(((await withKey.json()) as { status: string }).status).toBe('created');
  });

  it('POST /storefronts/:id/voice/remove is gated — 401 without a session, processed with hers (VOIX-SUPPRIMER-1)', async () => {
    // This write ERASES a note from her public shop. An open route here would let
    // anyone who guessed a storefront id silence a seller\'s voice — so the
    // refusal is proven on the real composed worker, not assumed from the
    // write-gate\'s prefix match.
    const body = JSON.stringify({ pid: 'pv-quelconque', at: T0 });
    const noKey = await mf.dispatchFetch(`http://c/storefronts/${shA.id}/voice/remove`, { method: 'POST', body });
    expect(noKey.status).toBe(401);
    expect((await noKey.json()) as unknown).toEqual({ error: 'unauthorized' });

    // with the key it is PROCESSED: this shop holds no note, so the true answer
    // is no_note — reaching the decision at all is what proves the gate passed it.
    const withKey = await mf.dispatchFetch(`http://c/storefronts/${shA.id}/voice/remove`, {
      method: 'POST',
      headers: bearerDe(A),
      body,
    });
    expect(withKey.status).toBe(200);
    expect(((await withKey.json()) as { status: string }).status).toBe('no_note');
  });

  it('POST /storefronts/:id/publish and /unpublish are gated', async () => {
    const toggleBody = JSON.stringify({ id: shA.id, correlationId: 'corr-auth', at: T0 });

    const pubNoKey = await mf.dispatchFetch(`http://c/storefronts/${shA.id}/publish`, { method: 'POST', body: toggleBody });
    expect(pubNoKey.status).toBe(401);
    const pubOk = await mf.dispatchFetch(`http://c/storefronts/${shA.id}/publish`, {
      method: 'POST',
      headers: bearerDe(A),
      body: toggleBody,
    });
    expect(pubOk.status).toBe(200);

    const unpubNoKey = await mf.dispatchFetch(`http://c/storefronts/${shA.id}/unpublish`, { method: 'POST', body: toggleBody });
    expect(unpubNoKey.status).toBe(401);
    const unpubOk = await mf.dispatchFetch(`http://c/storefronts/${shA.id}/unpublish`, {
      method: 'POST',
      headers: bearerDe(A),
      body: toggleBody,
    });
    expect(unpubOk.status).toBe(200);
  });

  it('POST /listings and /listings/:id/hide are gated', async () => {
    const publishCmd = JSON.stringify({
      commandId: 'cmd-auth-listing-1',
      listingId: `lst-${shA.id}-pv-auth-1`,
      storefrontId: shA.id,
      resellerId: A.accountId,
      productVersionId: 'pv-auth-1',
      offerVersion: 'ov-auth-1',
      markup: 300, // within the 25 % cap of base 1 500 (MARGE-PLAFOND-25: cap 375)
      // MONEY-SHAPE-1 — no `customerPriceFcfa`: the boundary now REFUSES a supplied
      // price rather than discarding it, so sending one is a 400 by design.
      stockAssurance: { source: 'hub' },
      correlationId: 'corr-auth-lst',
      at: T0,
    });

    const pubNoKey = await mf.dispatchFetch('http://c/listings', { method: 'POST', body: publishCmd });
    expect(pubNoKey.status).toBe(401);
    const pubOk = await mf.dispatchFetch('http://c/listings', { method: 'POST', headers: bearerDe(A), body: publishCmd });
    expect(pubOk.status).toBe(200);
    expect(((await pubOk.json()) as { status: string }).status).toBe('published');

    const hideBody = JSON.stringify({ correlationId: 'corr-auth-hide', at: T0 });
    const hideNoKey = await mf.dispatchFetch(`http://c/listings/lst-${shA.id}-pv-auth-1/hide`, { method: 'POST', body: hideBody });
    expect(hideNoKey.status).toBe(401);
    const hideOk = await mf.dispatchFetch(`http://c/listings/lst-${shA.id}-pv-auth-1/hide`, {
      method: 'POST',
      headers: bearerDe(A),
      body: hideBody,
    });
    expect(hideOk.status).toBe(200);
    expect(((await hideOk.json()) as { status: string }).status).toBe('hidden');
  });

  it('LISTING-READ-GATE-1 — GET /listings/:id is SESSION-GATED: her markup is never readable without a session', async () => {
    // THE LEAK THIS CLOSES: the canon ResellerListing carries `markup` (M). With her
    // displayed price (B + M), M yields the SUPPLIER'S BASE PRICE B by subtraction —
    // the exact economics leak SP-I03 exists to prevent (it was live on the deployed
    // Worker, harmless only because no listing existed yet).
    const noKey = await mf.dispatchFetch(`http://c/listings/lst-${shA.id}-pv-auth-1`, { method: 'GET' });
    expect(noKey.status).toBe(401);
    expect((await noKey.json()) as unknown).toEqual({ error: 'unauthorized' }); // same non-oracle 401

    const withKey = await mf.dispatchFetch(`http://c/listings/lst-${shA.id}-pv-auth-1`, { method: 'GET', headers: bearerDe(A) });
    expect(withKey.status).toBe(200);
    const listing = (await withKey.json()) as { markup?: number };
    expect(listing.markup).toBe(300); // her own read still works, unchanged
  });

  it('/health is uncacheable THROUGH THE REAL BUNDLED WORKER — a cached release is indistinguishable from a stale deploy', async () => {
    const res = await mf.dispatchFetch('http://c/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('BROWSE-SUPPLY-1 — GET /supply-projections is SESSION-GATED, and the gate is an EXACT match not a prefix', async () => {
    // WHY THIS ROUTE IS GATED: it returns basePrice and resellerCommission for every
    // offer — the same economics the listings gate protects. Open would be the exact
    // fail-open leak APPS caught on boutik's side, where a prefix check written for
    // `/supply-projection/` did not cover `/supply-projections`.
    const noKey = await mf.dispatchFetch('http://c/supply-projections', { method: 'GET' });
    expect(noKey.status).toBe(401);
    expect((await noKey.json()) as unknown).toEqual({ error: 'unauthorized' }); // the same non-oracle 401

    // With her session it answers 200 THROUGH THE REAL SERVICE BINDING: the bound
    // producer serves one fresh Bazin, and the whole chain — binding fetch, canon
    // envelope, freshness bound, identity sweep — runs inside workerd, the same
    // runtime production uses. This is the hop that had NEVER succeeded over a
    // public URL; here it is exercised the way it will actually run.
    const withKey = await mf.dispatchFetch('http://c/supply-projections', { method: 'GET', headers: bearerDe(A) });
    expect(withKey.status).toBe(200);
    const body = (await withKey.json()) as {
      offers?: { productName?: string; basePrice?: number }[];
      diagnostic?: { status?: string; target?: { base?: string } };
    };
    expect(body.offers).toHaveLength(1);
    expect(body.offers?.[0]?.productName).toBe('Bazin');
    expect(body.offers?.[0]?.basePrice).toBe(10_000);
    expect(body.diagnostic?.status).toBe('ok');
    // The diagnostic names its target: the binding name, readable in wrangler.toml.
    expect(body.diagnostic?.target?.base).toBe('service-binding:OFFER');
  });

  it('LISTING-READ-GATE-1 — an UNKNOWN listing id is the SAME 401 without a session (never an existence oracle)', async () => {
    const unknown = await mf.dispatchFetch('http://c/listings/lst-does-not-exist', { method: 'GET' });
    expect(unknown.status).toBe(401);
    expect((await unknown.json()) as unknown).toEqual({ error: 'unauthorized' });
    // with her session it is an honest 404 — so the gate, not existence, drives the 401
    const authedUnknown = await mf.dispatchFetch('http://c/listings/lst-does-not-exist', { method: 'GET', headers: bearerDe(A) });
    expect(authedUnknown.status).toBe(404);
  });

  it('LISTING-READ-GATE-1 — the buyer read path is UNAFFECTED: GET /s/{slug} still answers with no credential', async () => {
    // Gating the whole listings surface must cost the buyer nothing: her storefront
    // page is a different, stripped projection and carries no credential.
    const sf = await mf.dispatchFetch(`http://c/s/${shA.slug}`, { method: 'GET' });
    expect([200, 404]).toContain(sf.status); // resolves or honest not-found — never 401
    expect(sf.status).not.toBe(401);
  });

  it('STOREFRONT-DELETE-1 — DELETE /storefronts/:id is gated BY METHOD: 401 without a session, real act with hers', async () => {
    // DELETE is not a safe method, so the composition root refuses it before
    // any dispatch — the new route needed NO new gate code, and this pins that the
    // method actually rides the write gate rather than slipping around it.
    const noKey = await mf.dispatchFetch(`http://c/storefronts/${shA.id}`, { method: 'DELETE' });
    expect(noKey.status).toBe(401);
    expect((await noKey.json()) as unknown).toEqual({ error: 'unauthorized' });

    // with her session, an unknown id is the honest 404 (gate ≠ existence oracle), and
    // a real shop deletes: entry, slug pointer and directory row all gone.
    const unknown = await mf.dispatchFetch('http://c/storefronts/sf-jamais-9999', { method: 'DELETE', headers: bearerDe(D) });
    expect(unknown.status).toBe(404);

    const created = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: bearerDe(D),
      body: JSON.stringify({
        commandId: 'cmd-del-e2e',
        id: shD.id,
        resellerId: D.accountId,
        shortCode: shD.shortCode,
        name: 'Boutique à retirer',
        zone: 'Ouagadougou',
        category: 'Général',
        correlationId: 'corr-del',
        at: '2026-07-26T08:00:00.000Z',
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(shD.id)}/publish`, { method: 'POST', headers: bearerDe(D), body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    expect(((await created.json()) as { status: string }).status).toBe('created');
    const del = await mf.dispatchFetch(`http://c/storefronts/${shD.id}`, { method: 'DELETE', headers: bearerDe(D) });
    expect(del.status).toBe(200);
    expect((await del.json()) as unknown).toEqual({ status: 'deleted', slug: shD.slug });
    const gone = await mf.dispatchFetch(`http://c/s/${shD.slug}`, { method: 'GET' });
    expect(gone.status).toBe(404); // the buyer read is the honest not-found
    const list = (await (
      await mf.dispatchFetch('http://c/storefronts', { method: 'GET', headers: bearerDe(D) })
    ).json()) as { id: string }[];
    expect(list.some((r) => r.id === shD.id)).toBe(false); // the admin list forgot it
  });

  it('STOREFRONT-READ-GATE-1 — GET /storefronts/{id} is SESSION-GATED (founder order); /s/{slug} stays open', async () => {
    // The hole this closes: the admin LIST was gated, the by-id READ was not, so
    // a guessed id read a shop's curation, name and zone uncredentialled.
    const noKey = await mf.dispatchFetch(`http://c/storefronts/${shA.id}`, { method: 'GET' });
    expect(noKey.status).toBe(401);
    expect((await noKey.json()) as unknown).toEqual({ error: 'unauthorized' });
    // …and the 401 is NOT an existence oracle: an id that never existed answers
    // exactly the same without a session, and the honest 404 only WITH hers.
    const ghost = await mf.dispatchFetch('http://c/storefronts/sf-never-existed', { method: 'GET' });
    expect(ghost.status).toBe(401);
    expect((await mf.dispatchFetch('http://c/storefronts/sf-never-existed', { method: 'GET', headers: bearerDe(A) })).status).toBe(404);
    // with her session the real read works, so the app is not broken by the gate
    const keyed = await mf.dispatchFetch(`http://c/storefronts/${shA.id}`, { method: 'GET', headers: bearerDe(A) });
    expect(keyed.status).toBe(200);
    // THE BUYER PAYS NOTHING: her public page is a different, stripped projection
    const buyer = await mf.dispatchFetch(`http://c/s/${shA.slug}`, { method: 'GET' });
    expect(buyer.status).not.toBe(401);
  });

  it('PERSONNALISER-REAL-1 — POST /storefronts/:id/identity rides the write gate: 401 without a session', async () => {
    // A POST, so the composition root refuses it before any dispatch — the
    // new route needed NO new gate code, and this pins that it actually rides it.
    const noKey = await mf.dispatchFetch(`http://c/storefronts/${shA.id}/identity`, {
      method: 'POST',
      body: JSON.stringify({ patch: { name: 'Chez Bernard' } }),
    });
    expect(noKey.status).toBe(401);
    expect((await noKey.json()) as unknown).toEqual({ error: 'unauthorized' });

    // with her session it is a real act, and the buyer read reflects it
    const created = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: bearerDe(I),
      body: JSON.stringify({
        commandId: 'cmd-ident-e2e',
        id: shI.id,
        resellerId: I.accountId,
        shortCode: shI.shortCode,
        name: 'Boutique à renommer',
        zone: 'Ouagadougou',
        category: 'Général',
        correlationId: 'corr-ident',
        at: T0,
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(shI.id)}/publish`, { method: 'POST', headers: bearerDe(I), body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    expect(((await created.json()) as { status: string }).status).toBe('created');
    const saved = await mf.dispatchFetch(`http://c/storefronts/${shI.id}/identity`, {
      method: 'POST',
      headers: bearerDe(I),
      body: JSON.stringify({ patch: { name: 'Chez Bernard', theme: 'foret' }, at: T0 }),
    });
    expect(saved.status).toBe(200);
    const view = (await (await mf.dispatchFetch(`http://c/s/${shI.slug}`, { method: 'GET' })).json()) as StorefrontView;
    expect(view.name).toBe('Chez Bernard'); // the cliente sees her real name
    expect(view.theme).toBe('foret');
  });

  it('PERSONNALISER-MEDIA-1 — an uploaded cover REACHES THE CLIENTE PAGE (the write that was missing)', async () => {
    // The upload used to end at the response: bytes in the bucket, a URL nobody
    // stored, and /s/{slug} still bare. The service now writes the URL onto her
    // storefront itself — the app never gets to author a media address.
    await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: bearerDe(C),
      body: JSON.stringify({
        commandId: 'cmd-cover-e2e',
        id: shC.id,
        resellerId: C.accountId,
        shortCode: shC.shortCode,
        name: 'Boutique à photo',
        zone: 'Ouagadougou',
        category: 'Général',
        correlationId: 'corr-cover',
        at: T0,
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(shC.id)}/publish`, { method: 'POST', headers: bearerDe(C), body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    const up = await mf.dispatchFetch(`http://c/media/upload?kind=cover&storefrontId=${shC.id}`, {
      method: 'POST',
      headers: bearerDe(C),
      body: tinyPng(),
    });
    expect(up.status).toBe(201);
    const uploaded = (await up.json()) as { status: string; url: string };
    expect(uploaded.status).toBe('live'); // founder ruling: live on upload

    const view = (await (await mf.dispatchFetch(`http://c/s/${shC.slug}`, { method: 'GET' })).json()) as {
      cover: { status: string; url?: string };
    };
    expect(view.cover.status).toBe('live');
    expect(view.cover.url).toBe(uploaded.url); // the SAME url, carried by the service
    // …and it is an address a client can actually FETCH. Comparing the stored url
    // to the returned url proves they agree, not that either one works: both were
    // `/media/…` and the cliente's browser resolved that against her own origin.
    expect(view.cover.url).toMatch(/^https:\/\//);
    expect(view.cover.url.startsWith(`${MEDIA_PUBLIC_BASE}/media/`)).toBe(true);
  });

  /**
   * MEDIA-2 — STORED-BUT-UNPOINTED IS A FAILED UPLOAD, and must be reported as one.
   *
   * The pointer write was `.catch(() => undefined)` with the response DISCARDED.
   * `.catch` traps a thrown rejection, not a 404 Response — so uploading against a
   * storefront that does not exist answered `201 live` while the DO had answered
   * 404. In the app that became a success toast over a slot spinning « ENVOI… »
   * forever, and a shop with no cover.
   */
  it('AN UPLOAD THAT NEVER REACHES A STOREFRONT FAILS LOUDLY — never a 201 over a 404', async () => {
    const up = await mf.dispatchFetch('http://c/media/upload?kind=cover&storefrontId=sf-does-not-exist-0001', {
      method: 'POST',
      headers: bearerDe(A),
      body: tinyPng(),
    });
    // ACCES-ARME-2: on the session road the ownership check meets the absent
    // shop FIRST — a shop that does not exist is nobody's, so the upload is
    // refused as the one mute not-found before any byte reaches R2 (the
    // handler's own `storefront_absent` 502 stays behind it as depth). What
    // the law forbids is unchanged: never a 201 over a shop that is not there.
    expect(up.status).toBe(404);
    const body = (await up.json()) as { error?: string };
    expect(body.error).toBe('not_found');
  });

  it('POST /media/upload is gated: 401 without a session, 201 with hers', async () => {
    const noKey = await mf.dispatchFetch(`http://c/media/upload?kind=avatar&storefrontId=${shA.id}`, {
      method: 'POST',
      body: tinyPng(),
    });
    expect(noKey.status).toBe(401);

    const withKey = await mf.dispatchFetch(`http://c/media/upload?kind=avatar&storefrontId=${shA.id}`, {
      method: 'POST',
      headers: bearerDe(A),
      body: tinyPng(),
    });
    expect(withKey.status).toBe(201);
  });

  it('the read routes answer with NO credential at all', async () => {
    const health = await mf.dispatchFetch('http://c/health', { method: 'GET' });
    expect(health.status).toBe(200);
    expect(((await health.json()) as { status: string }).status).toBe('ok');

    const slug = await mf.dispatchFetch('http://c/s/nope-does-not-exist', { method: 'GET' });
    expect(slug.status).toBe(404); // honest not-found, NOT 401

    const media = await mf.dispatchFetch('http://c/media/storefronts/x/cover/nope.png', { method: 'GET' });
    expect(media.status).toBe(404); // honest not-found, NOT 401
  });

  it('a bearer that is no session is rejected just like a missing one — and so is the retired key header (ACCES-ARME-2)', async () => {
    const faux = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: { Authorization: 'Bearer SPS-0000-0000-0000-0000' },
      body: JSON.stringify(AUTH_SF()),
    });
    expect(faux.status).toBe(401);
    expect((await faux.json()) as unknown).toEqual({ error: 'unauthorized' });
    // The header the app used to ship opens NOTHING any more — a create, a read,
    // the listings read and the supply read all answer the same 401 to it.
    for (const [method, path] of [['POST', '/storefronts'], ['GET', '/storefronts'], ['GET', `/storefronts/${shA.id}`], ['GET', `/listings/lst-${shA.id}-pv-auth-1`], ['GET', '/supply-projections']] as const) {
      const cle = await mf.dispatchFetch(`http://c${path}`, { method, headers: { 'X-Write-Key': 'test-write-secret-0001' }, body: method === 'POST' ? JSON.stringify(AUTH_SF()) : undefined });
      expect(cle.status, `${method} ${path} on the retired key`).toBe(401);
      expect((await cle.json()) as unknown).toEqual({ error: 'unauthorized' });
    }
  });

  it('the 401 is NOT an existence oracle: same response whether the target exists or not', async () => {
    // sf-auth-0001 exists (created above); sf-ghost-9999 never has.
    const onExisting = await mf.dispatchFetch(`http://c/storefronts/${shA.id}/publish`, {
      method: 'POST',
      body: JSON.stringify({ id: shA.id, correlationId: 'c', at: T0 }),
    });
    const onAbsent = await mf.dispatchFetch('http://c/storefronts/sf-ghost-9999/publish', {
      method: 'POST',
      body: JSON.stringify({ id: 'sf-ghost-9999', correlationId: 'c', at: T0 }),
    });
    expect(onExisting.status).toBe(401);
    expect(onAbsent.status).toBe(401);
    expect(await onExisting.text()).toBe(await onAbsent.text()); // byte-identical body
  });

  it('FAIL CLOSED: a Worker with no account book bound can resolve no session — a write WITH a bearer is 401 like one without', async () => {
    const withHeader = await mfNoSecret.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: bearerDe(A),
      body: JSON.stringify(AUTH_SF()),
    });
    expect(withHeader.status).toBe(401);

    const withoutHeader = await mfNoSecret.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      body: JSON.stringify(AUTH_SF()),
    });
    expect(withoutHeader.status).toBe(401);

    // …and the key-C roads are CLOSED too when CHECKOUT_OPS_SECRET is unset
    // (verifier, ACCES-ARME-2): an empty bearer and any bearer both 401 on the
    // directory read — the `secret.length > 0` guard, not a lucky mismatch.
    for (const auth of ['Bearer ', 'Bearer anything', 'Bearer SPS-0000-0000-0000-0000']) {
      const dir = await mfNoSecret.dispatchFetch('http://c/storefronts', { method: 'GET', headers: { Authorization: auth } });
      expect(dir.status, auth).toBe(401);
      expect((await dir.json()) as unknown).toEqual({ error: 'unauthorized' });
      const prise = await mfNoSecret.dispatchFetch(`http://c/storefronts/${shA.id}/unpublish`, {
        method: 'POST',
        headers: { Authorization: auth },
        body: JSON.stringify({ id: shA.id, correlationId: 'c', at: T0 }),
      });
      expect(prise.status, auth).toBe(401);
      expect((await mfNoSecret.dispatchFetch(`http://c/storefronts/${shA.id}`, { method: 'DELETE', headers: { Authorization: auth } })).status, auth).toBe(401);
    }

    // and a buyer read still works with nothing configured
    const health = await mfNoSecret.dispatchFetch('http://c/health', { method: 'GET' });
    expect(health.status).toBe(200);
  });
});

/**
 * RESELLER-STOREFRONT-WRITE-1 — CORS on the buyer read routes (the browser
 * boundary the miniflare e2e otherwise never crosses) and the session-gated list.
 */
const ORIGIN = 'https://shop-plus.pages.dev';
describe('RESELLER-STOREFRONT-WRITE-1 — CORS on reads + the admin list', () => {
  it('the READ routes carry the exact-origin CORS header (never a wildcard)', async () => {
    // sf-seller-0001 exists from the composition test above.
    const slug = await mf.dispatchFetch(`http://c/s/${shS.slug}`, { method: 'GET', headers: { Origin: ORIGIN } });
    expect(slug.status).toBe(200);
    expect(slug.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(slug.headers.get('access-control-allow-origin')).not.toBe('*');

    const health = await mf.dispatchFetch('http://c/health', { method: 'GET', headers: { Origin: ORIGIN } });
    expect(health.headers.get('access-control-allow-origin')).toBe(ORIGIN);

    const media = await mf.dispatchFetch('http://c/media/nope.png', { method: 'GET', headers: { Origin: ORIGIN } });
    expect(media.status).toBe(404); // honest not-found still carries CORS so the browser can read it
    expect(media.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('a preflight OPTIONS on a read route answers 204 + CORS with NO credential (never hits the write gate)', async () => {
    const pre = await mf.dispatchFetch(`http://c/s/${shS.slug}`, {
      method: 'OPTIONS',
      headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'GET' },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(pre.headers.get('access-control-allow-methods')).toContain('GET');
  });

  it('the WRITE route carries NO CORS header (browser origins must never write)', async () => {
    const up = await mf.dispatchFetch(`http://c/media/upload?kind=cover&storefrontId=${shS.id}`, {
      method: 'POST',
      headers: { ...bearer(), Origin: ORIGIN },
      body: tinyPng(),
    });
    expect(up.status).toBe(201);
    expect(up.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('GET /storefronts is session-gated and lists HER created storefronts with live discoverable', async () => {
    // create a fresh storefront, publish it, and assert the list reflects it.
    const create = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: bearerDe(L),
      body: JSON.stringify({
        commandId: 'cmd-list-create',
        id: shL.id,
        resellerId: L.accountId,
        shortCode: shL.shortCode,
        name: 'Boutique liste',
        zone: 'Ouagadougou',
        category: 'Général',
        correlationId: 'corr-list',
        at: T0,
      }),
    });
    expect(((await create.json()) as { status: string }).status).toBe('created');

    const noKey = await mf.dispatchFetch('http://c/storefronts', { method: 'GET' });
    expect(noKey.status).toBe(401); // GET, but the list is explicitly gated

    const listed = await mf.dispatchFetch('http://c/storefronts', { method: 'GET', headers: bearerDe(L) });
    expect(listed.status).toBe(200);
    const rows = (await listed.json()) as { id: string; slug: string; name: string; discoverable: boolean }[];
    const mine = rows.find((r) => r.id === shL.id);
    // RESELLER-AUTH-1 — the row now names its OWNER, so a session-narrowed list
    // is computed at the composition root; the founder's key-C list keeps every row.
    expect(mine).toEqual({ id: shL.id, slug: shL.slug, name: 'Boutique liste', discoverable: false, resellerId: L.accountId });
    // …and the founder's key-C read is the WHOLE directory (ACCES-ARME-2's operator road)
    const tout = await mf.dispatchFetch('http://c/storefronts', { method: 'GET', headers: { Authorization: `Bearer ${OPS_SECRET}` } });
    expect(tout.status).toBe(200);
    expect(((await tout.json()) as { id: string }[]).some((r) => r.id === shL.id)).toBe(true);

    // publish it → the list must reflect the LIVE discoverable, not a stale snapshot.
    const pub = await mf.dispatchFetch(`http://c/storefronts/${shL.id}/publish`, {
      method: 'POST',
      headers: bearerDe(L),
      body: JSON.stringify({ id: shL.id, correlationId: 'corr-list', at: T0 }),
    });
    expect(pub.status).toBe(200);
    const after = (await (await mf.dispatchFetch('http://c/storefronts', { method: 'GET', headers: bearerDe(L) })).json()) as {
      id: string;
      discoverable: boolean;
    }[];
    expect(after.find((r) => r.id === shL.id)?.discoverable).toBe(true);
  });
});

/**
 * REAL-PRODUCT-RENDER-1 (a2) — MEMBERSHIP + THE JOIN, on real workerd.
 *
 * Publish states membership (the pid lands in her canon `curatedItems`) and writes
 * the pid→listing lookup; `GET /s/{slug}` then carries per-product records built
 * server-side. With NO supply source configured — the default, and the truth today
 * — every product is UNDESCRIBABLE and therefore OMITTED, never invented.
 */
describe('REAL-PRODUCT-RENDER-1 (a2) — publish states membership; the read path joins', () => {
  const SF_A2 = () => ({
    commandId: 'cmd-a2-create',
    id: shT.id,
    resellerId: T.accountId,
    shortCode: shT.shortCode,
    name: 'Boutique jointure',
    zone: 'Ouagadougou',
    category: 'Général',
    correlationId: 'corr-a2',
    at: T0,
  });
  const publishCmd = (over: Partial<Record<string, unknown>> = {}): string =>
    JSON.stringify({
      commandId: 'cmd-a2-listing-1',
      listingId: `lst-${shT.id}-pv-a2-1`,
      storefrontId: shT.id,
      resellerId: T.accountId,
      productVersionId: 'pv-a2-1',
      offerVersion: 'ov-a2-1',
      markup: 1_200,
      stockAssurance: { source: 'hub' },
      correlationId: 'corr-a2-lst',
      at: T0,
      ...over,
    });

  it('PUBLISH APPENDS THE PID to her canon curatedItems (membership), and republish does not append twice', async () => {
    await mf.dispatchFetch('http://c/storefronts', { method: 'POST', headers: bearerDe(T), body: JSON.stringify(SF_A2()) });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${shT.id}/publish`, { method: 'POST', headers: bearerDe(T), body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    const pub = await mf.dispatchFetch('http://c/listings', { method: 'POST', headers: bearerDe(T), body: publishCmd() });
    expect(((await pub.json()) as { status: string }).status).toBe('published');

    const read = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    expect(read.status).toBe(200);
    const view = (await read.json()) as StorefrontView & { products: unknown[] };
    expect(view.curatedItems).toEqual(['pv-a2-1']); // membership stated by the publish

    // REPUBLISH (new commandId, same pid) — position preserved, never duplicated
    const re = await mf.dispatchFetch('http://c/listings', {
      method: 'POST',
      headers: bearerDe(T),
      body: publishCmd({ commandId: 'cmd-a2-listing-1-again' }),
    });
    expect(((await re.json()) as { status: string }).status).toBe('published');
    const read2 = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    const view2 = (await read2.json()) as StorefrontView;
    expect(view2.curatedItems).toEqual(['pv-a2-1']); // appended ONCE, not reordered
  });

  it('RE-AJOUT — a REMOVED product returns on the idempotent republish the app actually sends', async () => {
    /**
     * FOUNDER BUG (2026-08-13, screenshot): « When I add a product to ma
     * vitrine, remove it and trying t re-add it, it says the product exist
     * already » — his vitrine showed the EMPTY state under the « déjà » toast.
     *
     * THE APP PINS THE COMMAND ID (`publish-${listingId}`,
     * apps/reseller-app/src/vitrine/service.ts) — deliberate, and untouched:
     * a re-tap stays idempotent, and the deferred re-price road stays closed.
     * So a re-add after a removal replays `idempotent`, and the composition
     * root's membership append used to run only on `published` — the product
     * could never return. « Publish states membership » is this root's own
     * documented law; an idempotent publish must state it too.
     *
     * ONE command id for ALL THREE publishes below, exactly as the app sends it.
     */
    const SF_RM = {
      commandId: 'cmd-remise-create',
      id: shR.id,
      resellerId: R.accountId,
      shortCode: shR.shortCode,
      name: 'Boutique remise',
      zone: 'Ouagadougou',
      category: 'Général',
      correlationId: 'corr-remise',
      at: T0,
    };
    await mf.dispatchFetch('http://c/storefronts', { method: 'POST', headers: bearerDe(R), body: JSON.stringify(SF_RM) });
    const publish = (): Promise<Response> =>
      mf.dispatchFetch('http://c/listings', {
        method: 'POST',
        headers: bearerDe(R),
        body: publishCmd({
          commandId: 'cmd-remise-pinned', // the SAME id every time — the app derives it
          listingId: `lst-${shR.id}-pv-a2-1`,
          storefrontId: shR.id,
          resellerId: R.accountId,
        }),
      });

    // ADD — publish states membership.
    const first = await publish();
    expect(((await first.json()) as { status: string }).status).toBe('published');

    // RETIRER — on the exact route the app's removeItem calls.
    const removed = await mf.dispatchFetch(`http://c/storefronts/${shR.id}/items/remove`, {
      method: 'POST',
      headers: bearerDe(R),
      body: JSON.stringify({ pid: 'pv-a2-1', at: '2026-08-13T09:00:00.000Z' }),
    });
    expect(((await removed.json()) as { status: string }).status).toBe('removed');

    // RE-ADD — the same pinned command replays `idempotent`, AND the membership
    // returns: `remise: true`, with the post-add shop riding on the write (the
    // removeItem precedent — the shop comes off the write).
    const re = await publish();
    expect(re.status).toBe(200);
    const body = (await re.json()) as {
      status: string;
      remise?: boolean;
      storefront?: { curatedItems: string[] };
    };
    expect(body.status).toBe('idempotent'); // the listing is a REPLAY — no new version, her original marge stands
    expect(body.remise, 'an idempotent re-add after removal must SAY the product came back').toBe(true);
    expect(body.storefront?.curatedItems).toContain('pv-a2-1');
    // …and a FRESH read agrees — the append landed in the ledger, not only in the answer.
    const fresh = await mf.dispatchFetch(`http://c/storefronts/${shR.id}`, { method: 'GET', headers: bearerDe(R) });
    expect(((await fresh.json()) as { curatedItems: string[] }).curatedItems).toContain('pv-a2-1');

    // A THIRD publish (same command, product now PRESENT): idempotent, and the
    // body is EXACTLY today's — `remise` appears only when something actually returned.
    const third = await publish();
    expect(third.status).toBe(200);
    const thirdBody = (await third.json()) as Record<string, unknown>;
    expect(thirdBody['status']).toBe('idempotent');
    expect('remise' in thirdBody, '`remise` on a no-op would make every re-tap claim a return').toBe(false);
    expect('storefront' in thirdBody).toBe(false);
  });

  it('PUBLISH-PRICE-1 — THE SERVICE SIGNS THE PRICE; an app-supplied customerPriceFcfa is DISCARDED', async () => {
    // The command below sends `customerPriceFcfa: 9_200` and `offerVersion: ov-a2-1`.
    // The LIVE projection says basePrice 8 000, offerVersion `ov-a2-live`, and the
    // markup she chose is 1 200 — so the signed price must be 9 200 by DERIVATION
    // (8 000 + 1 200), and the offer version must be the live one, not the sent one.
    const read = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    const view = (await read.json()) as StorefrontView & { products: { pid: string; priceFcfa: number }[] };
    expect(view.products.find((p) => p.pid === 'pv-a2-1')!.priceFcfa).toBe(9_200);

    // NOW THE PROOF THAT IT IS DERIVED AND NOT ECHOED: republish the same product at
    // a DIFFERENT markup and the price must follow the MARKUP, not any stored value —
    // 8 000 + 1 800 = 9 800 (within the 25 % cap of 2 000 — MARGE-PLAFOND-25). (MONEY-SHAPE-1: sending a contradicting price is no
    // longer a way to test this, because the boundary now refuses one outright; that
    // refusal has its own test below.)
    const re = await mf.dispatchFetch('http://c/listings', {
      method: 'POST',
      headers: bearerDe(T),
      body: publishCmd({ commandId: 'cmd-a2-resign', markup: 1_800 }),
    });
    expect(((await re.json()) as { status: string }).status).toBe('published');
    const read2 = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    const view2 = (await read2.json()) as StorefrontView & { products: { pid: string; priceFcfa: number }[] };
    expect(view2.products.find((p) => p.pid === 'pv-a2-1')!.priceFcfa).toBe(9_800);
  });

  it('PUBLISH REFUSES when supply cannot be read — never signs against an assumed base', async () => {
    LAPSED.add('pv-a2-1');
    try {
      const res = await mf.dispatchFetch('http://c/listings', {
        method: 'POST',
        headers: bearerDe(T),
        body: publishCmd({ commandId: 'cmd-a2-nosupply', listingId: `lst-${shT.id}-pv-a2-1` }),
      });
      // 409, and the reason is NAMED rather than collapsed into a generic failure.
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: string }).error).toBe('supply_unavailable');
    } finally {
      LAPSED.clear();
    }
    // AND NOTHING WAS WRITTEN: the refusal must not half-publish. The pid never
    // reaches her curatedItems, so a retry is clean rather than a repair.
    const read = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    const view = (await read.json()) as StorefrontView;
    expect(view.curatedItems).not.toContain('pv-nosupply-x');
  });

  it('MONEY-SHAPE-1 — A SUPPLIED customerPriceFcfa IS REFUSED, not silently discarded', async () => {
    const res = await mf.dispatchFetch('http://c/listings', {
      method: 'POST',
      headers: bearerDe(T),
      body: publishCmd({ commandId: 'cmd-a2-price', listingId: `lst-${shT.id}-pv-a2-1`, customerPriceFcfa: 999 }),
    });
    // A caller who sends a money value and is ignored never learns it was ignored.
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('price_not_accepted');
    // AND NOTHING WAS WRITTEN — the refusal is total, not a partial publish.
    const read = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    expect(((await read.json()) as StorefrontView).curatedItems).not.toContain('lst-a2-price');
  });

  it('MONEY-SHAPE-1 — A MARKUP OVER THE CEILING IS REFUSED, with the cap named', async () => {
    // pv-a2-1 has basePrice 8 000, so the ceiling is 2 000 (25 % of base — MARGE-PLAFOND-25).
    const res = await mf.dispatchFetch('http://c/listings', {
      method: 'POST',
      headers: bearerDe(T),
      body: publishCmd({ commandId: 'cmd-a2-cap', listingId: `lst-${shT.id}-pv-a2-1`, markup: 2_001 }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; cap: number };
    expect(body.error).toBe('markup_over_cap');
    expect(body.cap).toBe(2_000);
    // …and exactly at the cap it signs, so the bound is a ceiling and not a wall.
    const ok = await mf.dispatchFetch('http://c/listings', {
      method: 'POST',
      headers: bearerDe(T),
      body: publishCmd({ commandId: 'cmd-a2-atcap', listingId: `lst-${shT.id}-pv-a2-1`, markup: 2_000 }),
    });
    expect(((await ok.json()) as { status: string }).status).toBe('published');
  });

  it('PUBLISH REFUSES a markup that is not a usable amount (shape validation at the boundary)', async () => {
    for (const markup of [-100, 1.5, 'beaucoup', null]) {
      const res = await mf.dispatchFetch('http://c/listings', {
        method: 'POST',
        headers: bearerDe(T),
        body: publishCmd({ commandId: `cmd-a2-bad-${String(markup)}`, listingId: `lst-${shT.id}-pv-a2-1`, markup }),
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe('markup_invalid');
    }
  });

  it('PRODUCT-MEDIA-BASE-1 — the buyer record carries ABSOLUTE urls built from the base, never the bare relative ref', async () => {
    const read = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    const view = (await read.json()) as StorefrontView & { products: { pid: string; assetRefs: string[]; inStock: boolean }[] };
    const product = view.products.find((p) => p.pid === 'pv-a2-1');
    expect(product).toBeDefined();
    // The producer's refs are RELATIVE (`media/hero-square/cap-a2`). What reaches the
    // buyer must be absolute against the PRODUCT media origin — and the base's
    // trailing slash must be normalised, never doubled.
    expect(product!.assetRefs).toEqual([
      'https://media-service.example.workers.dev/media/media/hero-square/cap-a2',
      'https://media-service.example.workers.dev/media/media/proof/cap-a2',
    ]);
    // THE FAILURE THIS FORBIDS: a bare relative ref would resolve against the buyer
    // PWA's own origin and render a BROKEN IMAGE inside an otherwise-correct tile.
    for (const ref of product!.assetRefs) expect(ref.startsWith('https://')).toBe(true);
  });

  it('VIGNETTE — the app\u2019s OWN helper, over the url this REAL service emits, still addresses the media worker', async () => {
    // THE SEAM, end to end: this service absolutizes a relative ref against
    // PRODUCT_MEDIA_BASE; the reseller app then appends the vignette query at
    // the render site. Two repos, one url — and nothing until now asserted that
    // the second step leaves the first step's url ADDRESSABLE.
    //
    // The helper is IMPORTED from the app, never re-implemented here. A copy
    // would pass while the shipped one was broken, which is §9.7 exactly.
    const { vignette } = await import('../../../apps/reseller-app/src/vitrine/vignette.js');
    const read = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    const view = (await read.json()) as StorefrontView & { products: { pid: string; assetRefs: string[] }[] };
    const reel = view.products.find((p) => p.pid === 'pv-a2-1')!.assetRefs[0]!;

    const petite = new URL(vignette(reel));
    // THE PATH IS UNTOUCHED — the media worker parses its key off the path, and
    // a query that disturbed it would 404 every thumbnail in the app.
    expect(petite.pathname).toBe(new URL(reel).pathname);
    expect(petite.origin).toBe(new URL(reel).origin);
    // ONE query, spelled the way the deployed worker reads it: it answers the
    // small copy on `v=thumb` and falls back to the full photograph otherwise.
    expect(petite.searchParams.get('v')).toBe('thumb');
    expect(vignette(reel).split('?')).toHaveLength(2);
  });

  it('inStock is DERIVED FROM LIVE STOCK — a zero-stock offer is never an in-stock tile', async () => {
    await mf.dispatchFetch('http://c/listings', {
      method: 'POST',
      headers: bearerDe(T),
      // base 3 000 → 25 % cap 750, so the shared default 1 200 would refuse
      body: publishCmd({ commandId: 'cmd-a2-epuise', listingId: `lst-${shT.id}-pv-epuise-1`, productVersionId: 'pv-epuise-1', markup: 600 }),
    });
    const read = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    const view = (await read.json()) as StorefrontView & { products: { pid: string; inStock: boolean }[] };
    const epuise = view.products.find((p) => p.pid === 'pv-epuise-1');
    expect(epuise).toBeDefined();
    // `buildSupplyProjection` has NO `available > 0` guard, so the producer served
    // this happily. Hardcoding `inStock: true` made it a lie on the buyer wire.
    expect(epuise!.inStock).toBe(false);
    // …and the in-stock product beside it is still true, so this asserts a DERIVATION
    // and not a blanket flip to false.
    expect(view.products.find((p) => p.pid === 'pv-a2-1')!.inStock).toBe(true);
  });

  it('A LAPSED OFFER ⇒ OMITTED, and the WATCHER durably hides — ONE-WAY, proven through the composition root', async () => {
    // ═══ AUTO-HIDE-WATCH-1, end-to-end — ON ITS OWN SHOP (verifier finding) ═══
    //
    // The first cut ran this scenario on the SHARED sf-a2-0001, and the watcher —
    // being real now — durably hid that shop's listings mid-suite, silently
    // emptying the payload the SP-I03 scan below scans (failure mode #7: a
    // passing test asserting nothing). A ONE-WAY act gets an ISOLATED shop.
    await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: bearerDe(P),
      body: JSON.stringify({
        commandId: 'cmd-lapse-create',
        id: shP.id,
        resellerId: P.accountId,
        shortCode: shP.shortCode,
        name: 'Boutique offre échue',
        zone: 'Ouagadougou',
        category: 'Général',
        correlationId: 'corr-lapse',
        at: T0,
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(shP.id)}/publish`, { method: 'POST', headers: bearerDe(P), body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    const pub = await mf.dispatchFetch('http://c/listings', {
      method: 'POST',
      headers: bearerDe(P),
      body: publishCmd({
        commandId: 'cmd-lapse-listing',
        listingId: `lst-${shP.id}-pv-a2-1`,
        storefrontId: shP.id,
        resellerId: P.accountId,
      }),
    });
    expect(((await pub.json()) as { status: string }).status).toBe('published'); // live at publish — that is why it signed

    LAPSED.add('pv-a2-1'); // …and the producer has since stopped serving it
    try {
      const read = await mf.dispatchFetch(`http://c/s/${shP.slug}`, { method: 'GET' });
      const view = (await read.json()) as StorefrontView & { products: unknown[] };
      // her membership is still stated — curatedItems is canon and does not retract…
      expect(view.curatedItems).toEqual(['pv-a2-1']);
      // …but nothing can describe it, so the buyer payload carries NO product record
      expect(view.products).toEqual([]);
      // and absolutely no fabricated name or ref leaked in
      expect(JSON.stringify(view)).not.toMatch(/Pagne|Produit |démo/i);
    } finally {
      LAPSED.clear();
    }
    // THE FLIP IS DURABLE AND ONE-WAY: supply serves the offer again, and the
    // listing STAYS auto_hidden — visibility returns only through a deliberate
    // republish (a new version), never by drift.
    const after = await mf.dispatchFetch(`http://c/s/${shP.slug}`, { method: 'GET' });
    expect(((await after.json()) as { products: unknown[] }).products).toEqual([]);
    const listing = await mf.dispatchFetch(`http://c/listings/lst-${shP.id}-pv-a2-1`, { method: 'GET', headers: bearerDe(P) });
    expect(((await listing.json()) as { status: string }).status).toBe('auto_hidden');
    // …and the NEIGHBOURING shop's listings were untouched by this shop's lapse.
    const neighbour = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    expect(((await neighbour.json()) as { products: unknown[] }).products).toHaveLength(2);
  });

  it('THE BUYER PAYLOAD CARRIES NO LISTING ID and no supplier economics (standing law + SP-I03)', async () => {
    const read = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    const view = (await read.json()) as StorefrontView & { products: unknown[] };
    // THE SCAN MUST NEVER GO VACUOUS (verifier finding): scanning an EMPTY payload
    // proves nothing — this pins that the scanned payload actually carries the
    // shop's two records, so the assertions below assert over real bytes.
    expect(view.products).toHaveLength(2);
    const body = JSON.stringify(view);
    expect(body).not.toContain(`lst-${shT.id}-pv-a2-1`); // the listing id never reaches the wire
    expect(body).not.toMatch(/lst[-_]/i);
    expect(body).not.toMatch(/markup|basePrice|resellerCommission|supplier/i);
  });

  it('the READ PATH stays open to the buyer while /listings* stays gated (both true at once)', async () => {
    const buyer = await mf.dispatchFetch(`http://c/s/${shT.slug}`, { method: 'GET' });
    expect(buyer.status).toBe(200); // no credential
    const listing = await mf.dispatchFetch(`http://c/listings/lst-${shT.id}-pv-a2-1`, { method: 'GET' });
    expect(listing.status).toBe(401); // still gated
  });
});

/**
 * SERVICE-PROVENANCE-1 — the deploy-freshness stamp, proven ON THE BUNDLE.
 *
 * The point of the stamp is that the DEPLOYED ARTIFACT can answer which build it
 * is and which wire shape it speaks. So this asserts it through the real bundled
 * Worker on workerd — a unit test of `provenance()` would prove the function, not
 * the artifact, and it is the artifact that was wrong four times this session.
 */
describe('SERVICE-PROVENANCE-1 — /health answers which build is live', () => {
  it('the 200 carries release + canon, from the BUNDLE (unstamped ⇒ the honest "dev")', async () => {
    const res = await mf.dispatchFetch('http://c/health', { method: 'GET' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { service: string; status: string; release?: string; canon?: string };
    expect(body.status).toBe('ok');
    // Both fields are PRESENT on every build — the CI bundle is unstamped, so both
    // read `dev`, which is the honest answer for a build the deploy did not stamp.
    // A deployed build carries the sha and the pinned contracts version instead.
    expect(body.release).toBeDefined();
    expect(body.canon).toBeDefined();
    expect(typeof body.release).toBe('string');
    expect(typeof body.canon).toBe('string');
  });

  it('the 404 is UNCHANGED — the stamp rides the health answer only', async () => {
    const res = await mf.dispatchFetch('http://c/nope-not-a-route', { method: 'GET' });
    expect(res.status).toBe(404);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['status']).toBe('not_found');
    expect(body['release']).toBeUndefined();
    expect(body['canon']).toBeUndefined();
    expect(body['custody']).toBeUndefined();
  });

  /**
   * CUSTODY-ARMED-SIGNAL (audit E6) — a deploy stays green when the custody
   * secrets are unset (the deploy-order law: the arm outbox holds and retries,
   * nothing is dropped), but until now NOTHING SURFACED the stalled state: an
   * operator found it only by manual inspection. /health now answers presence
   * booleans for the three custody wires — set or unset, NEVER a value — so the
   * deploy's own readiness probe (and the founder's phone) can read « not armed »
   * off the live Worker instead of trusting a warning that scrolled by.
   */
  it('CUSTODY-ARMED-SIGNAL (audit E6) — /health answers false for every unarmed custody wire', async () => {
    const res = await mf.dispatchFetch('http://c/health', { method: 'GET' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { custody?: Record<string, boolean> };
    // This instance binds none of the three — the honest answer is three falses,
    // PRESENT (an absent field would be indistinguishable from an old bundle).
    expect(body.custody).toEqual({ seraIntakeBase: false, seraIntakeSecret: false, shopArmSecret: false, seraProgressSecret: false });
  });

  it('CUSTODY-ARMED-SIGNAL (audit E6) — /health answers true when the custody wires are bound, and never leaks a value', async () => {
    const res = await mfArmed.dispatchFetch('http://c/health', { method: 'GET' });
    expect(res.status).toBe(200);
    const raw = await res.text();
    const body = JSON.parse(raw) as { custody?: Record<string, boolean> };
    expect(body.custody).toEqual({ seraIntakeBase: true, seraIntakeSecret: true, shopArmSecret: true, seraProgressSecret: true });
    // Presence only, never the value: the bound fakes must not appear anywhere
    // in the body. (The base is a public URL, but the same law keeps it out.)
    expect(raw).not.toContain('test-sera-intake-secret-e6');
    expect(raw).not.toContain('test-shop-arm-secret-e6');
    expect(raw).not.toContain('test-sera-progress-secret-f68');
    expect(raw).not.toContain('sera-intake.example');
  });

  it('the DEFINES are wired into the deployed bundle script, and canon is read from the INSTALLED package', () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    const combined = pkg.scripts['bundle:worker:combined']!;
    expect(combined).toContain('--define:__SHOP_RELEASE__');
    expect(combined).toContain('--define:__SHOP_CANON__');
    // the deploy workflow supplies them; canon comes from node_modules, never a constant
    const wf = readFileSync(join(import.meta.dirname, '../../../.github/workflows/storefront-deploy.yml'), 'utf8');
    expect(wf).toContain('SHOP_RELEASE=${{ github.sha }}');
    expect(wf).toContain("require('./node_modules/@platform/contracts/package.json').version");
    // …and the stamp is resolved BEFORE the bundle step, or it would define nothing
    expect(wf.indexOf('Resolve the provenance stamp')).toBeLessThan(wf.indexOf('bundle:worker:combined'));
  });
});

/**
 * ═══ SWEEP-CLIP-1 + DIAGNOSTIC-OFFRE-1 (founder, 2026-09-16: « fix the 3 that
 * is still open ») — THE VIDEO PRODUCT THAT NEVER REACHED THE FEED, AND THE
 * DOOR HE HAD NO WAY TO ASK ═══
 *
 * A SEPARATE Worker with its own producer, so the fixture is the whole story:
 * one product whose clip key opens on a phone-shaped run (served now — a media
 * reference is not free text), one product whose NAME carries a phone number
 * (refused, closed — the sweep is still honest). The LEDGER decides twice: the
 * browse read her app makes, and the founder's diagnostic on key C.
 *
 * SWEEP-ID-1 (founder report 2026-09-16, with the clip skip already live: « the
 * product with the video is still not showing »): a third product carrying the
 * founder's REAL id shape — `b7875351-6d7…`, whose « 7875351-6 » the pattern
 * read as the mobile 78 75 35 16 — is served now: a producer-minted id is a
 * reference, never text. Boutik+'s live list said this product was live all
 * along; the refusal was this Worker's, by the product's own name.
 */
describe('SWEEP-CLIP-1 + DIAGNOSTIC-OFFRE-1 — the clip key is served; the founder reads what was refused and why', () => {
  const CLE_MALCHANCEUSE = 'media/70123456-c9e2-4a1b-8d3f-0a1b2c3d4e5f';
  const VIDEO = {
    productVersionId: 'pv-video-1', offerVersion: 'ov-video', basePrice: 8_000, resellerCommission: 600, available: 3,
    productName: 'Coiffeuse dorée', assetRefs: [] as string[], category: 'Maison', videoRef: CLE_MALCHANCEUSE,
  };
  const FUITE = {
    productVersionId: 'pv-fuite-1', offerVersion: 'ov-fuite', basePrice: 5_000, resellerCommission: 400, available: 2,
    productName: 'Sac cuir 70123456', assetRefs: [] as string[], category: 'Sacs',
  };
  const ID_DU_FONDATEUR = 'b7875351-6d7f-4a2b-8c3d-e5f6a7b8c9d0';
  const FONDATEUR = {
    productVersionId: ID_DU_FONDATEUR, offerVersion: '1', basePrice: 12_000, resellerCommission: 900, available: 5,
    productName: 'Lampe de chevet', assetRefs: [] as string[], category: 'Maison', videoRef: 'media/7c3d5a1e-2b4f-4c6e-9a8b-1d2e3f4a5b6c',
  };
  const persistSweep = mkdtempSync(join(tmpdir(), 'combined-sweep-'));
  const mfSweep = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO' },
    r2Buckets: ['BUCKET'],
    durableObjectsPersist: persistSweep,
    bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET, PRODUCT_MEDIA_BASE, MEDIA_PUBLIC_BASE },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const asOf = new Date().toISOString();
        if (new URL(request.url).pathname === '/supply-projections') {
          return Response.json({ asOf, items: [{ version: 1, asOf, value: VIDEO }, { version: 1, asOf, value: FONDATEUR }, { version: 1, asOf, value: FUITE }] });
        }
        return Response.json({ service: 'offer-service', status: 'not_found' }, { status: 404 });
      },
    },
  });
  let elle: Seance;
  beforeAll(async () => {
    elle = await seance(mfSweep, 'sweep');
  });
  afterAll(async () => {
    await mfSweep.dispose();
    rmSync(persistSweep, { recursive: true, force: true });
  });

  it('her browse read SERVES the product whose clip key reads like a phone number (clip made absolute) AND the founder’s product whose ID does (SWEEP-ID-1); the product whose NAME carries one is refused, closed', async () => {
    const res = await mfSweep.dispatchFetch('http://c/supply-projections', { method: 'GET', headers: elle.bearer });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      offers: { productVersionId: string; productName: string; videoRef?: string }[];
      diagnostic: { status: string; refusals: { productVersionId?: string; reason: string }[] };
    };
    expect(body.offers.map((o) => o.productVersionId)).toEqual(['pv-video-1', ID_DU_FONDATEUR]);
    expect(body.offers[0]!.productName).toBe('Coiffeuse dorée');
    expect(body.offers[1]!.productName).toBe('Lampe de chevet');
    expect(body.offers[1]!.videoRef, 'the founder’s clip rides with it, absolutized').toBe(`${PRODUCT_MEDIA_BASE.replace(/\/+$/, '')}/${FONDATEUR.videoRef}`);
    expect(body.offers[0]!.videoRef).toBe(`${PRODUCT_MEDIA_BASE.replace(/\/+$/, '')}/${CLE_MALCHANCEUSE}`);
    expect(body.diagnostic.status).toBe('ok');
    expect(body.diagnostic.refusals).toEqual([{ productVersionId: 'pv-fuite-1', reason: 'identity_material_refused' }]);
  });

  it('GET /supply-projections/diagnostic is KEY C ALONE: no credential → 401, her session → 401 (the same non-oracle 401), key C → the diagnosis WITHOUT the economics', async () => {
    const ouvert = await mfSweep.dispatchFetch('http://c/supply-projections/diagnostic', { method: 'GET' });
    expect(ouvert.status).toBe(401);
    expect((await ouvert.json()) as unknown).toEqual({ error: 'unauthorized' });
    const session = await mfSweep.dispatchFetch('http://c/supply-projections/diagnostic', { method: 'GET', headers: elle.bearer });
    expect(session.status).toBe(401);
    expect((await session.json()) as unknown).toEqual({ error: 'unauthorized' });

    const res = await mfSweep.dispatchFetch('http://c/supply-projections/diagnostic', { method: 'GET', headers: cleC });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const text = await res.text();
    const body = JSON.parse(text) as {
      status: string;
      served: { productVersionId: string; productName: string }[];
      refusals: { productVersionId?: string; reason: string }[];
      httpStatus?: number;
      target?: { base?: string };
    };
    expect(body.status).toBe('ok');
    expect(body.httpStatus, 'the producer’s own status — an operator’s first clue').toBe(200);
    expect(body.served).toEqual([
      { productVersionId: 'pv-video-1', productName: 'Coiffeuse dorée' },
      { productVersionId: ID_DU_FONDATEUR, productName: 'Lampe de chevet' },
    ]);
    expect(body.refusals).toEqual([{ productVersionId: 'pv-fuite-1', reason: 'identity_material_refused' }]);
    expect(body.target?.base).toBe('service-binding:OFFER');
    // A diagnosis, never a payload mirror: no price, no commission, no offers.
    for (const banned of ['basePrice', 'resellerCommission', '"offers"', '8000', '5000', '12000']) {
      expect(text.includes(banned), `the diagnostic must not carry ${banned}`).toBe(false);
    }
  });

  it('on a Worker with NO key C set, the door is CLOSED even to a bearer — fail closed, one identical 401', async () => {
    const res = await mfNoSecret.dispatchFetch('http://c/supply-projections/diagnostic', { method: 'GET', headers: { Authorization: 'Bearer anything' } });
    expect(res.status).toBe(401);
    expect((await res.json()) as unknown).toEqual({ error: 'unauthorized' });
  });
});
