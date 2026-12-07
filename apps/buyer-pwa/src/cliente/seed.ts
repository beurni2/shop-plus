/**
 * PWA CLIENTE — the demo seed + the server-frozen quote.
 *
 * The demo article is the pixel prototype's exact one (Robe brodée bogolan ·
 * TAILLE M · Rood Woko · 11 500 · voix 0:12); `stockOut` flips the SAME robe
 * épuisée, band struck through, price still signed (§4 C1).
 *
 * `composeQuote` plays the QUOTE SERVICE (a contract-certified mock, the
 * TOTAUX precedent): it composes the §3.2 waterfall ONCE, server-side-shaped
 * — produit · frais (1 000 aujourd'hui / 800 demain) · totaux — and the flow
 * renders those frozen fields as-is. No renderer ever adds two amounts
 * (§0 « argent = render-only »). For the §3.2 demo article the composed bytes
 * ARE the decree's: 12 500 = 11 500 + 1 000 · 12 300 = 11 500 + 800.
 *
 * `clienteProduitReel` keeps the BUG 3 law: a real product link resolves the
 * pid against the RESELLER'S ACTUAL vitrine catalog, never a demo fallback.
 */

import type { ClienteProduit, ClienteQuote, LegSplits } from './screens';
import type { VitrineThemeKey } from '../vitrine/themes';
import type { VitrineProduct } from '../vitrine/catalog';
import type { ProductVoiceNote } from '../vitrine/profile';

/**
 * BUNDLE-SANS-ZOD-1 (AUDIT-SHOP-2 F-88) — the [DEMO] tone no longer rides the
 * entry bundle. The harness product SAYS it carries a note (this ref), and the
 * harness mount (`main.ts`, `?demo-cliente=`) swaps the ref for the lazily
 * imported `DEMO_VOICE_URL` before anything renders — a real buyer never
 * downloads the tone. Only tests ever see the ref itself; a player handed it
 * takes the same « missing url » road it takes for any unplayable note.
 */
export const DEMO_VOICE_REF = 'demo:note-vocale';

/** Séra's public fee card (§3.2 — the only two legs the buyer can choose). */
const FRAIS_TODAY = 1000;
const FRAIS_TOMORROW = 800;

/**
 * The mock quote service — composes once, server-shaped; the UI renders as-is.
 *
 * IT COMPOSES THE §6.1 SPLITS TOO (SP3.3b1), one pair per leg, because that is
 * what the real service answers: mode A pays the whole total at checkout and
 * nothing at the door; mode B pays that leg's delivery fee at checkout and the
 * product at the door. The arithmetic lives HERE, in the mock playing the
 * service, exactly as `totalToday` already did — never in a renderer.
 *
 * ITS ONE DELIBERATE OPTIMISM, restated: it always offers mode B, while the
 * live service refuses every pay-at-door request today (`quote-port.ts` names
 * this gap). A `B` split in the harness is never evidence that mode B works.
 *
 * `frais` OVERRIDES SÉRA'S DEMO TARIFF, for the gate only (`harnessFrancs`).
 * Absent — every real caller — the two demo legs stand exactly as they were.
 * Present, BOTH legs carry it, which is the shape the REAL path already has:
 * `clienteQuoteFromServer` fills `feeToday` and `feeTomorrow` from the one
 * `deliveryFee` the canon prices per zone pair. It is here, inside the mock
 * playing the service, because the fee is the service's number — a renderer
 * that could substitute one would be this app pricing its own delivery.
 */
export function composeQuote(produitFcfa: number, frais?: number): ClienteQuote {
  const today = frais ?? FRAIS_TODAY;
  const tomorrow = frais ?? FRAIS_TOMORROW;
  const splits = (fraisLeg: number, totalLeg: number): LegSplits => ({
    A: { paidNow: totalLeg, dueAtDelivery: 0 },
    B: { paidNow: fraisLeg, dueAtDelivery: produitFcfa },
  });
  return {
    produitFcfa,
    feeToday: today,
    feeTomorrow: tomorrow,
    totalToday: produitFcfa + today,
    totalTomorrow: produitFcfa + tomorrow,
    splitsToday: splits(today, produitFcfa + today),
    splitsTomorrow: splits(tomorrow, produitFcfa + tomorrow),
  };
}

/**
 * THE HARNESS'S FRANC PARAMS — `?demo-cliente=C5&prix=9876543&frais=9876543`.
 *
 * WHY THEY EXIST (round 5, fresh verifier). The C5 orphan sweep enumerated every
 * STATE the buyer can put the screen in, and always against ONE basket: the demo
 * robe's 11 500 at Séra's 1 000, where every money sentence happens to fit on
 * one line. A sweep that never varies its CONTENT is the same blind spot as one
 * that never varies its selectors or its states — and both of those had already
 * hidden a real defect on this screen. These two levers let the gate drive a
 * basket whose paylines, replay, option titles AND CTA all wrap, in one run.
 * (The CTA needs the FEE, not the price: « Payer {X} FCFA maintenant » is mode
 * B's label, and mode B pays the delivery fee at checkout.)
 *
 * THEY FEED `composeQuote`, THE CERTIFIED MOCK, AND NOTHING ELSE — the same
 * arguments the real signed path passes from HER frozen price. They change what
 * the mock service is asked to price; no screen gains the ability to compute or
 * show a franc the composed quote did not carry.
 *
 * THEY ARE HARNESS LEVERS, exactly like `?stock=out` and `?etat=loading`: read
 * ONLY inside the `?demo-cliente=` branch, so no `/s/{slug}` shared link can
 * reach one. An amount is a WHOLE, POSITIVE number of francs — the money
 * shape-check this app applies at every other boundary — and anything else
 * (« abc », « 12.5 », « -1 », « 1e9 », « 0 », empty) is ignored in favour of the
 * demo's own figure. `undefined` means « the harness said nothing », never
 * « zero »: a NaN or a fraction would reach `groupFr` and put « NaN FCFA » on a
 * money screen, which is the one thing a harness must never be able to do.
 */
export function harnessFrancs(raw: string | null): number | undefined {
  if (raw === null || !/^[0-9]{1,9}$/u.test(raw)) return undefined;
  const n = Number.parseInt(raw, 10);
  return n > 0 ? n : undefined;
}

/** The §3.2 demo article — the pixel prototype's exact bytes. */
export const ROBE: ClienteProduit = {
  shopName: 'Chez Aïcha Mode',
  prenom: 'Aïcha',
  slug: 'aicha-4821',
  productName: 'Robe brodée bogolan',
  variant: 'TAILLE M',
  zone: 'Rood Woko · Ouagadougou',
  priceFcfa: 11_500,
  // The demo article has no real photograph — an honest empty array, never a
  // fabricated URL. C1 therefore renders the woven « SANS PHOTO » frame and does
  // NOT make the « photo réelle » promise (REAL-PRODUCT-RENDER-1).
  assetRefs: [],
  voiceDuree: '0:12',
  voiceUrl: DEMO_VOICE_REF,
  // The demo seller's boutique carries the demo's sixteen deliveries.
  verifiee: true,
  inStock: true,
};

/** The harness's prefilled destination for a direct `?demo-cliente=C4…` mount
 *  (the `jump()` prefill): a real Ouagadougou quartier and the pixel source's
 *  example landmark. DATA, not copy — it stands where a buyer's own words
 *  would, exactly as the robe stands for her product. Never on the pin road. */
export const DEMO_ADRESSE = { zone: 'Gounghin', repere: 'Face à la pharmacie du marché' } as const;

/** Build the harness product from the resolved demo storefront (no inline shop
 * identity in the shell) — the robe under HER name/slug. */
export function clienteProduit(storefront: { name: string; slug: string }): ClienteProduit {
  const prenom = storefront.name.replace(/^Chez\s+/i, '').split(' ')[0] ?? storefront.name;
  return { ...ROBE, shopName: storefront.name || ROBE.shopName, prenom: prenom || ROBE.prenom, slug: storefront.slug };
}

/** « 0:01 » from a note's durationMs (mm:ss). */
function dureeLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * BUG 3 law — a REAL product link (`/s/{slug}?pid={pid}`) resolves the pid
 * against the RESELLER'S ACTUAL vitrine catalog (`seedProduct`), NOT a demo
 * seed: name · HER price · stock · real voice note, mapped into the C1 model.
 */
export function clienteProduitReel(
  storefront: { name: string; slug: string; theme: VitrineThemeKey; zone: string; whatsapp?: string; verifiee?: boolean },
  product: VitrineProduct,
  note: ProductVoiceNote | undefined,
): { produit: ClienteProduit; theme: VitrineThemeKey } {
  const prenom = storefront.name.replace(/^Chez\s+/i, '').split(' ')[0] ?? storefront.name;
  const voiceDuree = note?.status === 'ready' ? dureeLabel(note.durationMs) : undefined;
  const voiceUrl = note?.status === 'ready' && note.url ? note.url : undefined;
  return {
    produit: {
      shopName: storefront.name,
      prenom,
      slug: storefront.slug,
      productName: product.name,
      zone: storefront.zone,
      priceFcfa: product.priceFcfa, // HER frozen price, carried verbatim
      assetRefs: product.assetRefs,
      inStock: product.inStock,
      // CATEGORY-WIRE-1 — the supplier's category reaches C8's §6.2 inspection
      // row here. SPREAD-CONDITIONALLY so an absent one stays ABSENT rather than
      // becoming an explicit `undefined`: `inspectionPour` treats both the same
      // today, but a key that exists with no value is the kind of thing a future
      // `'category' in produit` check reads as « we have one ».
      // VIDEO-PARTOUT — same conditional-spread rule as `category`: absent
      // stays ABSENT, never an explicit `undefined` a later check misreads.
      ...(product.videoRef !== undefined ? { videoRef: product.videoRef } : {}),
      ...(product.category !== undefined ? { category: product.category } : {}),
      ...(voiceDuree !== undefined ? { voiceDuree } : {}),
      ...(voiceUrl !== undefined ? { voiceUrl } : {}),
      // CONTACT-WHATSAPP-1 — same conditional-spread rule as `category`:
      // absent stays ABSENT, and C1 renders no contact row at all.
      ...(storefront.whatsapp !== undefined ? { whatsapp: storefront.whatsapp } : {}),
      // VERIFIEE-MERITEE-1 — the mention rides only when a delivery earned it.
      ...(storefront.verifiee === true ? { verifiee: true } : {}),
    },
    theme: storefront.theme,
  };
}
