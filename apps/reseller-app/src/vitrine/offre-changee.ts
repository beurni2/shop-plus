/**
 * REDESIGN-R4 R14/R19 — did this product's terms move since she read them?
 *
 * The add sends only her marge; the service signs the cliente price on the
 * LIVE base. So a base that moved between her reading the page and her tap
 * would be signed without her ever seeing it. Before the one add command the
 * app reads the products again and compares the money terms she is looking at
 * with the fresh ones: a change stops the add and shows her the new terms,
 * and her next tap is her consent to them.
 *
 * Only what changes her money or her ability to sell counts: the base, her
 * commission, the product going out of stock, the product leaving the list.
 * A new photo or name moves `offerVersion` too and is not a reason to stop her.
 */

import type { Offer } from './offers';

export interface ChangementOffre {
  readonly base?: { readonly avant: number; readonly apres: number };
  readonly commission?: { readonly avant: number; readonly apres: number };
  readonly epuise?: true;
  readonly retire?: true;
}

export function changementOffre(vue: Offer, frais: Offer | undefined): ChangementOffre | null {
  if (frais === undefined) return { retire: true };
  const c: { -readonly [K in keyof ChangementOffre]: ChangementOffre[K] } = {};
  if (frais.basePrice !== vue.basePrice) c.base = { avant: vue.basePrice, apres: frais.basePrice };
  if (frais.resellerCommission !== vue.resellerCommission) {
    c.commission = { avant: vue.resellerCommission, apres: frais.resellerCommission };
  }
  if (vue.available > 0 && frais.available === 0) c.epuise = true;
  return Object.keys(c).length === 0 ? null : c;
}
