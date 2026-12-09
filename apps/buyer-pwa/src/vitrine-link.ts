// BUNDLE-SANS-ZOD-1 (AUDIT-SHOP-2 F-21) — TYPE-ONLY. This was the buyer
// bundle's one runtime import of `@platform/contracts`, and it dragged the
// whole barrel — zod and every canon schema — into the entry (24.8 KB gzip,
// 19 % of first-load JS) for `shortCodeToSlug`, a one-line rule whose only
// callers were two helpers no app code used. The helpers are gone; the app
// only PARSES the canon `/v/{slug}` form (below) and never emits one — the
// reseller app does. `scripts/gates/pwa-payload-budget.mjs` now refuses a
// buyer bundle that names `ZodError`.
import type { AttributionArrival } from '@platform/contracts';
import { countDeliveredSales, resolvePublishedStore } from '@shop-plus/store-projection';
import type { VitrineReputation, VitrineViewModel } from './vitrine-view';
import { DEMO_STORES, demoDeliveredSaleEvents, demoStoreEvents } from './demo-stores';

/**
 * WO-7.1 — the ONE LINK-FORMAT LAW, in code. The identity link the system
 * emits is canon's `shortCodeToSlug` form (`/v/aicha-4821`) — never a
 * query-string. The vitrine is reached by that path; a `?demo-vitrine=<slug>`
 * param is a LOCAL/GATE harness only (like the retired Grand Teint demo
 * params), never the shared link.
 */

/**
 * Parse a vitrine slug from a pathname, tolerant of the deployed base path
 * (the 404.html SPA-fallback restores the original `/…/v/{slug}` path before
 * the app boots). Returns the slug (`aicha-4821`) or undefined.
 */
export function vitrineSlugFromPath(pathname: string): string | undefined {
  // AUDIT-4 B-05 — the poster prints her code in capitals and people type it
  // that way; §4.1 « insensible à la casse … slug d'URL en minuscules ».
  const m = /\/v\/([a-z0-9-]+)\/?$/i.exec(pathname);
  return m ? m[1]!.toLowerCase() : undefined;
}

/**
 * The deploy base path, derived from the CURRENT route. The buyer site is served
 * at the root of its own address (`/…`); a sub-path host would add a prefix. The
 * INBOUND routing already tolerates the base (it reads `window.location.pathname`
 * and matches the `/v/` · `/s/` suffix regardless of prefix). OUTBOUND navigation
 * must do the same: a hardcoded `/v/{slug}` resolves off the ORIGIN root and 404s
 * on the sub-path deploy. This strips the known app-route suffix off the current
 * pathname to recover the base, so an outbound vitrine link lands under the SAME
 * base the inbound routing (and the 404.html SPA-fallback) reads — never root.
 */
export function deployBaseFromPath(pathname: string): string {
  return pathname
    // A path opening on « // » is not a base: every link built from it would
    // be read as another site's address. Its leading slashes collapse to one.
    .replace(/^\/{2,}/, '/')
    // a `/s/{slug}` or `/v/{slug}` route — in capitals too (AUDIT-4 B-05), or
    // every link built from a capitals address would nest under it
    .replace(/\/(?:s|v)\/[a-z0-9-]+\/?$/i, '')
    .replace(/\/boutiques\/?$/, '') // the retired directory path (RACINE-HONNETE-1)
    .replace(/\/index\.html$/, '')
    .replace(/\/$/, '');
}

/**
 * The base-aware `/v/{slug}` vitrine URL for OUTBOUND navigation (the C-ENT
 * « Voir la boutique » entries). Built against the deploy base the current route
 * carries, so it lands via the 404.html SPA-fallback on Pages instead of 404ing
 * off the origin root. Reuses the ONE `/v/{slug}` link form (no second scheme).
 */
export function vitrineHref(pathname: string, slug: string): string {
  return `${deployBaseFromPath(pathname)}/v/${slug}`;
}

/**
 * The base-aware `/s/{slug}?pid={pid}` SIGNED-OFFER URL — the vitrine tile-tap
 * opens THAT product's pixel PARCOURS D'ACHAT S1. Reuses the ONE `/s/{slug}`
 * route form the reseller shares (no second scheme); the pid resolves against
 * her real catalog on land (BUG 3 fix). Base-aware so it lands via 404.html.
 */
export function signedHref(pathname: string, slug: string, pid: string): string {
  const base = `${deployBaseFromPath(pathname)}/s/${slug}`;
  return pid ? `${base}?pid=${encodeURIComponent(pid)}` : base;
}

/**
 * Parse a PRODUCT slug from a `/s/{slug}` pathname — the reseller's
 * « the one she sends » link (§6.2.1 Arrival: it opens the offer and names the
 * shop it was opened from; that attribution is not signed today). Same
 * tolerance for the deployed base path as `vitrineSlugFromPath` (the 404.html
 * SPA-fallback restores the original
 * `/…/s/{slug}` before the app boots). Returns the slug (`aicha-4821`) or
 * undefined. The slug is the reseller's storefront slug — the SAME scheme as
 * `/v/{slug}`, resolved by the SAME port (no second scheme); the offer's product
 * rides a `?pid=` alongside it.
 */
export function signedProductSlugFromPath(pathname: string): string | undefined {
  const m = /\/s\/([a-z0-9-]+)\/?$/i.exec(pathname);
  return m ? m[1]!.toLowerCase() : undefined;
}

/**
 * A reseller vitrine identity. The short code is ASCII per
 * ResellerShortCodeSchema (`AICHA-4821`); the DISPLAY name carries the diacritic
 * (« Aïcha »). Prices are HER prices (productSubtotal = B + M) — no supplier, no
 * commission (SP-I03, enforced structurally by the view model).
 */
export interface VitrineIdentity {
  readonly resellerId: string;
  readonly shortCode: string;
  readonly slug: string;
  readonly view: VitrineViewModel;
  /** S8 réputation — « N ventes livrées » on the trust chrome; count 0 hides it. */
  readonly reputation: VitrineReputation;
}

/**
 * SP#001-B — vitrine resolution goes REAL. The 1-of-5 hack (only `aicha-4821`
 * resolved) is gone: a slug resolves iff THE PRODUCER
 * (`@shop-plus/store-projection`) reports that storefront PUBLISHED — any
 * published store resolves, an unknown OR unpublished slug resolves to
 * `undefined` (honest not-found). The vitrine's product rows come from the same
 * demo catalog that seeds the event log; in production the storefront-service
 * serves this, unchanged callers.
 */
export function resolveVitrineSlug(slug: string): VitrineIdentity | undefined {
  const published = resolvePublishedStore(demoStoreEvents(), slug);
  if (!published) return undefined; // unknown or not discoverable → not-found
  const store = DEMO_STORES.find((s) => s.slug === slug);
  if (!store) return undefined;
  return {
    resellerId: store.resellerId,
    shortCode: store.shortCode,
    slug: store.slug,
    view: { resellerName: store.resellerName, zone: store.vitrineZone, products: store.products },
    // S8 réputation — folded from the delivery-validated events, marked « démo » (test data).
    reputation: { count: countDeliveredSales(demoDeliveredSaleEvents(), store.resellerId), demo: true },
  };
}

/**
 * Record an IDENTITY-scope arrival (A8, last-touch) when the buyer lands on the
 * vitrine. Client-only demo: arrivals live in sessionStorage so the checkout
 * seam (resolveCheckoutAttribution) can read them; the checkout itself is never
 * modified. The scope is `identity` — a vitrine touch names no specific offer,
 * so the arrival carries no offerId (canon `AttributionRefSchema` forbids offerId
 * on the `identity` variant; the flat `AttributionArrivalSchema` leaves it
 * optional, so we simply never set it here).
 */
const ARRIVALS_KEY = 'shop-plus.arrivals.v1';

export function recordVitrineArrival(
  identity: VitrineIdentity,
  nowIso: string,
  correlationId: string,
  store: Pick<Storage, 'getItem' | 'setItem'>,
): AttributionArrival {
  const arrival: AttributionArrival = {
    resellerId: identity.resellerId,
    scope: 'identity',
    arrivedAt: nowIso,
    correlationId,
  };
  let existing: AttributionArrival[] = [];
  try {
    const raw = store.getItem(ARRIVALS_KEY);
    if (raw) existing = JSON.parse(raw) as AttributionArrival[];
  } catch {
    existing = [];
  }
  existing.push(arrival);
  store.setItem(ARRIVALS_KEY, JSON.stringify(existing));
  return arrival;
}

export function readArrivals(store: Pick<Storage, 'getItem'>): AttributionArrival[] {
  try {
    const raw = store.getItem(ARRIVALS_KEY);
    return raw ? (JSON.parse(raw) as AttributionArrival[]) : [];
  } catch {
    return [];
  }
}
