/**
 * WO-7.2b — THE CANON-FORM LAW for the QR's contents (Q2 ruling, ledger). The QR
 * encodes the CANON identity slug at the REAL deployed origin — never `/v/aicha`,
 * never a query form. A poster is the longest-lived link artifact in the product;
 * it never carries a divergent form (the origin is the buyer site's own address;
 * posters printed with the former project address forward from it, and the
 * no-scan fallback is the domain-independent code).
 *
 * METRO-SAFE: this module imports zero `@platform/contracts` values. The URL is a
 * FROZEN SNAPSHOT pinned in `test/qr-encoder.test.ts` to
 * `origin + base + shortCodeToSlug(shortCode)` (canon) — same derive-through-
 * snapshot law as the share hub's identity link.
 */

/** The buyer site's own address, at its root: an origin it shares with no other page. */
export const QR_ORIGIN = 'https://shop-plus.pages.dev';
export const QR_BASE = '';

/** The canon-form SAMPLE URL, pinned to canon shortCodeToSlug in test. Since
 *  PARTAGER-PRO the screen encodes HER live boutique URL — this constant's only
 *  consumers are the encoder/canon-form tests, which need one stable sample. */
export const DEMO_QR_URL = 'https://shop-plus.pages.dev/v/aicha-4821';

/**
 * The PRODUCT share URL — the real origin + base + the canon `/s/{slug}`
 * buyer route + `?pid={productId}` (BUG 3 fix: « the one she sends », opens THAT
 * offer on the buyer PWA). The slug is the STOREFRONT; the pid names the product.
 * Reuses the buyer's ONE `/s/{slug}?pid=` route form — no second scheme — and is
 * base-aware by construction (QR_BASE), so it lands wherever the site is served.
 */
export function productShareUrl(storeSlug: string, pid: string): string {
  // LIEN-PRODUIT-ENCODE-1 — both parts encoded, as the shop and poster links
  // below are: today's ids pass unchanged, and a space or « & » cannot break it.
  return `${QR_ORIGIN}${QR_BASE}/s/${encodeURIComponent(storeSlug)}?pid=${encodeURIComponent(pid)}`;
}

/**
 * APERÇU EN-TÊTE (founder flow 2026-08-03) — her OWN live page, drawn with one
 * header style, for the preview sheet.
 *
 * IT LIVES HERE, WITH THE OTHER URL BUILDERS, FOR A REASON THAT IS A LAW: the
 * sheet imports `react-native-webview`, so no vitest can load that module (the
 * Metro-safe law). A url builder that no test can reach is a url nobody checks
 * — and this one carries a slug straight into a path segment.
 *
 * `?entete=` is the buyer PWA's OWN override (`enteteOverride`, entetes.ts):
 * present ⇒ it wins over her stored `headerStyle` FOR THAT VIEW ONLY. Looking
 * persists nothing; « Appliquer » is what writes.
 */
export function apercuEnteteUrl(storeSlug: string, styleKey: string): string {
  // `apercu-nu` blanks the photo frames on the previewed page (founder,
  // 2026-08-04): he is comparing FRAMES, and his own cover filling each one is
  // the thing that hides the difference between them.
  return `${QR_ORIGIN}${QR_BASE}/v/${encodeURIComponent(storeSlug)}?entete=${encodeURIComponent(styleKey)}&apercu-nu=1`;
}

/**
 * PARTAGER-PRO (founder, 2026-08-15) — her BOUTIQUE link, the durable one. The
 * canon `/v/{slug}` page: every product, her name, her header — and it never
 * changes, which is why it is the one she prints and puts in a bio. Base-aware
 * by construction, exactly like the product URL above.
 */
export function boutiqueShareUrl(storeSlug: string): string {
  return `${QR_ORIGIN}${QR_BASE}/v/${encodeURIComponent(storeSlug)}`;
}

/**
 * The PRINTABLE QR poster — the boutique page in its `affiche=qr` dress, which
 * the buyer PWA renders as a print-ready sheet (big QR, her name, the link,
 * a print button). Printing goes through the BROWSER on purpose: a print shop
 * in Ouaga prints from a link or a browser tab, not from a phone's AirPrint —
 * and the browser's print dialog also saves a PDF she can send on WhatsApp.
 * Same query-param dress pattern as `apercu-nu` above.
 */
export function afficheQrUrl(storeSlug: string): string {
  return `${QR_ORIGIN}${QR_BASE}/v/${encodeURIComponent(storeSlug)}?affiche=qr`;
}

/**
 * The canon-form law: an identity URL the QR may encode is the real origin + base
 * + a canon `/v/{slug}` path — never the bare `/v/{prenom}` short form, never a
 * query string. This is the gate's discriminator (a planted `/v/aicha` fails).
 */
export function isCanonIdentityUrl(url: string): boolean {
  const prefix = `${QR_ORIGIN}${QR_BASE}/v/`;
  if (!url.startsWith(prefix)) return false;
  const slug = url.slice(prefix.length);
  // canon slug: PRENOM-NNNN → prenom-nnnn (lowercase letters + a 4-digit tail),
  // never a query, never a fragment, never a bare first-name form.
  return /^[a-z]{2,12}-[0-9]{4}$/.test(slug);
}
