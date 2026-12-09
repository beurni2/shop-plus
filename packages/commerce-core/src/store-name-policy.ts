/**
 * NOM-BOUTIQUE-1 (Building Plan SP5.2 « Store-name moderation on create/rename »).
 *
 * THE ONE RULE SET for a shop's name, applied at the AUTHORITY — the storefront
 * service — on the create command and on the rename patch, never only in the
 * app (an app is one client of many; its limits stop existing the moment a
 * second caller shows up — the MONEY-SHAPE-1 lesson, applied to names).
 *
 * DETERMINISTIC AND EXPLAINABLE (law 5, SP-I18): three named refusals, each a
 * plain rule she can read on her screen, no scoring, no model:
 *
 *   · `name_impersonates_platform` — the name carries a platform name (Shop+,
 *     Boutik+, Séra). SP-I19: the identity hierarchy is Product → Reseller →
 *     Séra → Shop+, never inverted; a shop that calls itself the platform
 *     inverts it. Matched on the accent-stripped, case-folded form so
 *     « SHOP PLUS » and « shop+ » are the same word; « Séra » is matched WITH
 *     its accent only — « sera » is the verb (« Ce sera chic » is a fine name).
 *   · `name_carries_contact` — a phone number, a link, an @handle or a
 *     WhatsApp mention in the name. The name is the one text every customer
 *     surface carries; a number in it is an invitation to pay off the link
 *     (law 2: no personal-account payments, ever) and a channel the signed
 *     link already provides. Her contact has its own field (CONTACT-WHATSAPP-1).
 *   · `name_offensive` — a short list of unambiguous French insults, matched
 *     as WHOLE words on the stripped form (« con » is not listed: « Concorde »,
 *     « confiance »). A SAFEST DEFAULT the founder extends; it is data here,
 *     not a rule, so growing it changes no logic.
 *
 * Order is fixed (platform → contact → words) so the same name always earns the
 * same reason. `undefined` = the name passes this policy (bounds are the
 * core's own checks, before this one).
 *
 * THE SAME THREE RULES hold for every other text of her shop a buyer reads —
 * the quartier, the category, the phrase d'accueil, the presentation, a
 * section's name — under their own `text_*` reasons, so her screen can say
 * « ce texte » rather than « ce nom ». And for the letters of her short code,
 * which become her public address: those answer with the name's reasons.
 *
 * It lives in commerce-core so the service and the reseller app read ONE list:
 * the app builds her short code from her name and must never build one the
 * service refuses.
 */

export type StoreNameRefusal = 'name_impersonates_platform' | 'name_carries_contact' | 'name_offensive';
export type ShopTextRefusal = 'text_impersonates_platform' | 'text_carries_contact' | 'text_offensive';

/**
 * Unicode's format characters (category Cf): zero-width spaces and joiners,
 * the soft hyphen, the byte-order mark, direction marks. Invisible on her
 * screen, they would otherwise split a word the rules look for (« Shop​plus »).
 * Written out rather than as `\p{Cf}` so the phone's engine reads it too (no
 * `u` flag: the code points past U+FFFF are their surrogate pairs). A test
 * holds it equal to `\p{Cf}` over every code point.
 */
const FORMAT =
  /[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB]|\uD804[\uDCBD\uDCCD]|\uD80D[\uDC30-\uDC3F]|\uD82F[\uDCA0-\uDCA3]|\uD834[\uDD73-\uDD7A]|\uDB40[\uDC01\uDC20-\uDC7F]/g;

export function withoutFormatCharacters(text: string): string {
  return text.replace(FORMAT, '');
}

/** Accent-stripped, case-folded, whitespace-collapsed — the comparison form. */
function stripped(name: string): string {
  return withoutFormatCharacters(name)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const PLATFORM_WORDS = /\bshop\s*(?:\+|plus)|\bshopplus\b|\bboutik\s*(?:\+|plus)|\bboutikplus\b/;
/** « Séra » as a WHOLE word on the NFC, case-folded raw form (verifier finding:
 *  « Séraphine » and « Séraphin » are first names, not the platform). */
const SERA_WORD = /(?<![a-zà-ÿ])séra(?![a-zà-ÿ])/;

/**
 * A phone number as it is written here: eight or more digits in a row, four
 * groups of two (« 70 12 34 56 »), an international prefix (« +226 … »), or a
 * mobile number — eight digits starting with 5, 6 or 7 — grouped any way by
 * single spaces, dots, dashes or slashes (« 7012 3456 », « 70/12/34/56 »), the
 * spellings the canon contact check counts. NOT two years with a dash
 * (« Collection 2024-2025 » is a name — verifier finding): a number starting
 * with 2 is therefore caught only in pairs or written whole, and « 2530 4050 »
 * passes — digits alone cannot tell a landline from a season. The rule is a
 * deterrent against off-link payment, not a wall, and that gap is journalled.
 */
const PHONE = /\d{8,}|(?:\d{2}[\s.\-/]){3,}\d{2}|\+\s?\d{3}[\s.\-/]?\d|(?<!\d[\s.\-/]?)[567](?:[\s.\-/]?\d){7}(?![\s.\-/]?\d)/;
const LINK = /https?:\/\/|www\.|\.(?:com|bf|net|org|fr|io|co|app|shop)\b/;
const HANDLE = /@[a-z0-9_.]{2,}/;
/** Whole words: « Le Télégramme » is a name (verifier finding). */
const MESSAGING = /\bwhatsapp\b|\bwa\.me\b|\btelegram\b/;

/**
 * FOUNDER-EXTENDABLE safest default — whole words, stripped form. Kept to the
 * UNAMBIGUOUS: « bâtard » (the loaf) and « bite » (the English word, « Quick
 * Bite ») were removed on the verifier's finding — a list that refuses a bakery
 * is a list nobody trusts. He may add or remove; it is data.
 */
const OFFENSIVE_WORDS: ReadonlySet<string> = new Set([
  'merde', 'putain', 'pute', 'putes', 'salope', 'salopes', 'salaud', 'salauds',
  'connard', 'connards', 'connasse', 'connasses', 'encule', 'encules', 'enculee', 'enculees',
  'nique', 'niquer', 'niquez', 'niquee', 'couille', 'couilles', 'chier', 'fdp', 'ntm',
]);

/** Which of the three rules a text breaks, first one wins. */
function ruleBroken(text: string): 'platform' | 'contact' | 'offensive' | undefined {
  const s = stripped(text);
  if (PLATFORM_WORDS.test(s) || SERA_WORD.test(withoutFormatCharacters(text).normalize('NFC').toLowerCase())) {
    return 'platform';
  }
  if (PHONE.test(s) || LINK.test(s) || HANDLE.test(s) || MESSAGING.test(s)) return 'contact';
  for (const word of s.split(/[^a-z]+/)) {
    if (word !== '' && OFFENSIVE_WORDS.has(word)) return 'offensive';
  }
  return undefined;
}

export function refuseStoreName(name: string): StoreNameRefusal | undefined {
  const r = ruleBroken(name);
  if (r === undefined) return undefined;
  return r === 'platform' ? 'name_impersonates_platform' : r === 'contact' ? 'name_carries_contact' : 'name_offensive';
}

export function refuseShopText(text: string): ShopTextRefusal | undefined {
  const r = ruleBroken(text);
  if (r === undefined) return undefined;
  return r === 'platform' ? 'text_impersonates_platform' : r === 'contact' ? 'text_carries_contact' : 'text_offensive';
}

/**
 * The letters of her short code (`AWA` in `AWA-4821`) become her public
 * address, for good. They keep the name's rules, judged as one word, and two
 * more that only letters glued together can break: a platform name anywhere in
 * them (« AWASHOPPLUS »), and « SERA » alone — her address has no accent to
 * tell the verb from the platform. « BOUTIK » alone is the app's own fallback
 * and stays fine; « SERAPHINE » is a first name.
 */
export function refuseShortCodeLetters(letters: string): StoreNameRefusal | undefined {
  const l = letters.toLowerCase();
  if (l.includes('shopplus') || l.includes('boutikplus') || l === 'sera') return 'name_impersonates_platform';
  return refuseStoreName(letters);
}
