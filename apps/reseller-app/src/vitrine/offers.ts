/**
 * BROWSE-SUPPLY-1 — the reseller's LIVE offer feed, replacing the frozen demo seed.
 *
 * ═══ THE DEMO OPPORTUNITIES ARE GONE, NOT FILTERED (founder ruling) ═══
 *
 * Opportunités showed seven seeded products, each suffixed « (démo) ». They do not
 * move behind a flag and they are not a fallback: if the wire is unconfigured or
 * fails, the screen shows NOTHING and says so honestly. The founder's reasoning is
 * the sharpest version of the populated-fallback argument in this project:
 * « (démo) » is a LABEL A RESELLER WOULD LEARN TO IGNORE rather than a state she
 * would notice — so a demo fallback here is worse than most, not better.
 *
 * ═══ THROUGH STOREFRONT-SERVICE, NEVER DIRECT TO BOUTIK ═══
 *
 * The supply hop lives entirely server-side and is never readable from a phone: the
 * Worker reaches boutik through a SERVICE BINDING (`env.OFFER`, declared in
 * `wrangler.toml`) and presents `SUPPLY_READ_SECRET`, a Worker secret. `SUPPLY_BASE`
 * NO LONGER EXISTS — it was removed in BROWSE-SUPPLY-BINDING-1, after a
 * write-only secret nobody could read back burned three founder round-trips.
 * Calling boutik directly would need boutik credentials inside the EAS
 * bundle — a weakness this app no longer carries for anything (ACCES-ARME-2
 * retired the last bundled key). So this asks the Worker, which holds the
 * service-to-service bearer, and presents HER SESSION — the credential the
 * account book minted for her device and nothing a bundle could leak.
 *
 * RN-safe: no `@platform/*` runtime import (Metro law). The shape is mirrored here
 * and the SERVICE is what validates — every offer this receives has already been
 * through the certified consumer, the 15-minute freshness bound and the identity
 * sweep, server-side.
 */

import { DELAI_LECTURE_MS, fetchBorne, baseSure } from './fetch-borne';

/** One offer as the browse card needs it. Mirrors the service's `SupplyOffer`. */
export interface Offer {
  readonly productVersionId: string;
  readonly offerVersion: string;
  readonly basePrice: number;
  readonly resellerCommission: number;
  readonly available: number;
  readonly productName: string;
  readonly assetRefs: readonly string[];
  /**
   * CATEGORIES-OPPORTUNITES-1 — the service has sent this since
   * CATEGORY-WIRE-1 (WHAT is sold, never WHO sells it) and this mirror
   * dropped it. OPTIONAL, defensively: an older service omits it, and the
   * chips row simply does not build from what is not there.
   */
  readonly category?: string;
  /**
   * VIDEO-PARTOUT (founder order 2026-08-03) — the ≤ 6 s clip's ABSOLUTE url,
   * absolutized by the wire through the same base as `assetRefs`. Optional:
   * most products have none, and an older service sends nothing. Display data
   * only, exactly like the photographs — it carries nothing about WHO supplies.
   */
  readonly videoRef?: string;
}

/**
 * The place of the tall cut in the list Boutik+ sends (`wireAssetRefs`): the
 * square photo, THE SAME PICTURE CUT TALL, the proof, then the details. All
 * four roles are required there, so the second place is never another photo.
 */
const PLACE_COUPE_HAUTE = 1;

/**
 * THE PHOTOS SHE IS SHOWN. One picture listed twice reads as a duplicate,
 * because it is one: the founder ordered the same rule for Boutik+'s own
 * photos (2026-08-03: « there is 2 hero cards on photos […] remove one »).
 * A listing rule only: the list itself keeps every address, main photo first.
 */
export function photosMontrees(assetRefs: readonly string[]): readonly string[] {
  return assetRefs.filter((_, i) => i !== PLACE_COUPE_HAUTE);
}

/**
 * What the screen renders. `offers` empty with `ok` is the honest « nothing
 * published yet »; every failure is `unavailable`, never an empty list. The WHY
 * of a failure stays operator-facing, on the service's `diagnostic`: she reads
 * that the products could not be read, never a diagnosis.
 */
export type OfferFeed =
  | { readonly status: 'ok'; readonly offers: readonly Offer[] }
  | { readonly status: 'unconfigured' }
  // SESSION-LECTURES-1 — `refuse`: the service answered « not signed in »
  // (401), a reason for the app to ask whether her session ended.
  | { readonly status: 'unavailable'; readonly refuse?: true };

export interface OfferSourcePort {
  list(): Promise<OfferFeed>;
}

/** The route the Worker serves — PLURAL, and the app must not prefix-match it either. */
export const OFFERS_ROUTE = '/supply-projections';

export class HttpOfferSource implements OfferSourcePort {
  private readonly base: string;
  /** RESELLER-AUTH-1 — the session rides the supply read too (see
   *  `HttpStorefrontService`): with one, the Worker admits her by account;
   *  ACCES-ARME-2 — it is the only credential the read has. */
  constructor(
    base: string,
    private readonly lireBearer: () => Promise<string | null> = async () => null,
  ) {
    this.base = base.replace(/\/+$/, '');
  }

  async list(): Promise<OfferFeed> {
    let res: Response;
    const bearer = await this.lireBearer().catch(() => null);
    try {
      res = await fetchBorne(`${this.base}${OFFERS_ROUTE}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...(bearer !== null && bearer.startsWith('SPS-') ? { Authorization: `Bearer ${bearer}` } : {}),
        },
      }, DELAI_LECTURE_MS);
    } catch {
      return { status: 'unavailable' }; // offline or unreachable — never invented products
    }
    if (res.status === 401) return { status: 'unavailable', refuse: true };
    if (!res.ok) return { status: 'unavailable' };
    const body = (await res.json().catch(() => null)) as { offers?: unknown; diagnostic?: { status?: unknown } | null } | null;
    if (body === null || !Array.isArray(body.offers)) return { status: 'unavailable' };
    // LECTURE-VRAIE-1 — the service answers 200 with an empty list also when
    // Boutik+ did not answer IT; its `diagnostic.status` is the only word that
    // tells « none » from « not read ». An answer with no diagnostic is its list.
    const lu = body.diagnostic?.status;
    if (lu !== undefined && lu !== 'ok') return { status: 'unavailable' };
    return { status: 'ok', offers: body.offers as readonly Offer[] };
  }
}

/**
 * Resolve the offer source. `null` when the app is not connected — the SAME
 * env-gating and the same honest-null discipline as `resolveStorefrontService`
 * (RESELLER-SEAM-HONESTY-1). There is deliberately NO demo branch: a populated
 * fallback on a browse surface is the hazard this slice removes.
 */
export function resolveOfferSource(
  lireBearer: () => Promise<string | null> = async () => null,
): OfferSourcePort | null {
  const base = baseSure(process.env.EXPO_PUBLIC_STOREFRONT_BASE);
  if (base !== null) return new HttpOfferSource(base, lireBearer);
  return null;
}
