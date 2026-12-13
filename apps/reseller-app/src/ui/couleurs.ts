/**
 * The reseller app's colours — Shop+ « Modern Indigo » (founder's card
 * 2026-12-13, « Yes, Modern Indigo »; Shop+ refinement pack R4).
 *
 * Every screen still asks for the colour by the ROLE it already used
 * (`sharedColour.ink`, `shopColour.primary`…), so the whole app moves to the
 * pack's palette in one place, before each screen's own layout slice. Every
 * value is a token of `@platform/ui-tokens/shop-r4`; nothing here is a new
 * colour. Where the pack has no exact role, the nearest pack role is named
 * beside the mapping, never an invented hex.
 *
 * Out of reach by design: the eight boutique palettes and the header styles a
 * reseller chose (customize/storefront.ts) stay exactly as stored — the pack
 * forbids recolouring them — and the poster/QR renderer keeps its own canon
 * set until the sharing slice.
 */
import { shopR4Colour as r4 } from '@platform/ui-tokens/shop-r4';

export const sharedColour = {
  paper: r4.canvas,
  paperSera: r4.canvas, // no Séra surface in this app; kept for the role's shape
  card: r4.surface,
  ink: r4.ink,
  body: r4.mutedOnSoft, // running text under a title: the pack's strong muted
  // The pack's plain muted holds 4.5:1 only on white and canvas; secondary text
  // here also sits on neutral pills and the Personnaliser sand grounds, so it
  // takes the strong muted everywhere rather than fall under 4.5:1 on those.
  sub: r4.mutedOnSoft,
  hairline: r4.border,
  hairlineStrong: r4.border,
  hairlineInput: r4.controlBorder, // the pack requires a visible field boundary
  dim: r4.commerceNeutral,
  disabledCta: r4.border,
  disabledCtaFg: r4.muted,
  okFg: r4.success,
  okBg: r4.successBg,
  warnFg: r4.warningText,
  warnFgAlt: r4.warning,
  warnBg: r4.warningBg,
  dangerFg: r4.danger,
  dangerBg: r4.dangerBg,
  dangerBorder: r4.danger,
  mutedFg: r4.mutedOnSoft, // always on the neutral pill ground
  mutedBg: r4.commerceNeutral,
} as const;

export const shopColour = {
  primary: r4.primary,
  deep: r4.primaryPressed,
  soft: r4.soft,
  onPrimary: r4.surface,
  gold: r4.accent, // the pack's decorative highlight; no gold in Modern Indigo
} as const;
