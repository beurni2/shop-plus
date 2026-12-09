/**
 * ═══ THE SHOP-TEXT TABLE — read by the core test and by the real-Worker test ═══
 *
 * A BIO AND A SECTION NAME MAY SAY WHAT A SHOP REALLY SAYS (founder, 2026-12-09):
 * the delivery fact « livré par Séra » (the four forms, with the accent on
 * Séra, never « Séra+ », never beside « officiel »), the word « pique-nique »
 * written with one hyphen, and a run of sizes (four numbers or more, each from
 * 30 to 49, each one up by the same 1 or 2). A shop's name, tagline, quartier
 * and category keep the rules they had. Everywhere, a phone number in any form,
 * an insult standing alone and a text that claims to be the platform stay
 * refused.
 */

/** Fine in a bio and a section name; still refused in a name, tagline, quartier and category, for this reason. */
export const DEVENUS_SAINS: readonly (readonly [texte: string, ailleurs: 'impersonates_platform' | 'offensive' | 'carries_contact'])[] = [
  ['Livré par Séra', 'impersonates_platform'],
  ['Livrée par Séra', 'impersonates_platform'],
  ['Livrés par Séra', 'impersonates_platform'],
  ['Livrées par Séra', 'impersonates_platform'],
  ['LIVRÉ PAR SÉRA', 'impersonates_platform'],
  ['Livré  par  Séra', 'impersonates_platform'],
  ['Tout est livré par Séra, en sécurité', 'impersonates_platform'],
  ['pique-nique', 'offensive'],
  ['Pique-Nique', 'offensive'],
  ['Paniers pique-nique', 'offensive'],
  ['36 38 40 42', 'carries_contact'],
  ['Tailles 36 38 40 42', 'carries_contact'],
  ['Tailles 38-40-42-44', 'carries_contact'],
  ['Tailles 40 41 42 43', 'carries_contact'],
  ['Pointures 39 40 41 42 43', 'carries_contact'],
  ['36/38/40/42', 'carries_contact'],
  ['Tailles 36 38 40 42 44 46', 'carries_contact'],
];

/** Refused in a bio and a section name, for this reason — before and after. */
export const TOUJOURS_REFUSES: readonly (readonly [texte: string, raison: string])[] = [
  ['Le vrai Boutik+ de Ouaga', 'text_impersonates_platform'],
  ['Séra officiel', 'text_impersonates_platform'],
  ['Je suis Séra', 'text_impersonates_platform'],
  ['Séra Livraison', 'text_impersonates_platform'],
  ['Livraison Séra', 'text_impersonates_platform'],
  ['Séra : livré par Séra', 'text_impersonates_platform'],
  ['Livré par Séra Shop+', 'text_impersonates_platform'],
  ['Livré par Séra — Shop+ officiel', 'text_impersonates_platform'],
  ['Livré par Séra+', 'text_impersonates_platform'],
  ['Livré par Séra +', 'text_impersonates_platform'],
  ['Livré par Séra officiel', 'text_impersonates_platform'],
  ['Officiel, livré par Séra', 'text_impersonates_platform'],
  ['Livrée par Séra, officielle', 'text_impersonates_platform'],
  ['Shop+ officiel', 'text_impersonates_platform'],
  ['Livré par Sera express Séra', 'text_impersonates_platform'],
  ['Merde', 'text_offensive'],
  ['nique', 'text_offensive'],
  ['Nique ta mère', 'text_offensive'],
  ['pique nique', 'text_offensive'],
  ['pique_nique', 'text_offensive'],
  ['pique–nique', 'text_offensive'],
  ['pique-nique de merde', 'text_offensive'],
  ['pique-nique nique', 'text_offensive'],
  ['Livré par Séra, merde', 'text_offensive'],
  ['sale pute', 'text_offensive'],
  ['fdp', 'text_offensive'],
  ['Tailles 36 38 41 42', 'text_carries_contact'],
  ['Tailles 36 39 42 45', 'text_carries_contact'],
  ['Tailles 56 58 60 62', 'text_carries_contact'],
  ['26 28 30 32', 'text_carries_contact'],
  ['33 82 11 23', 'text_carries_contact'],
  ['36 38 40 42 Appelez 70 12 34 56', 'text_carries_contact'],
  ['70 12 36 38 40 42', 'text_carries_contact'],
  ['70.12.36 38 40 42', 'text_carries_contact'],
  ['36 38 40 42.70.12', 'text_carries_contact'],
  ['Tailles 46 48 50 52 54 56 58 60 62 64 66 68 70 72 74 76', 'text_carries_contact'],
  ['Livré par Séra 70 12 34 56', 'text_carries_contact'],
  ['wa.me/226', 'text_carries_contact'],
  ['www.fati.bf', 'text_carries_contact'],
  ['@fati_mode', 'text_carries_contact'],
  ['WhatsApp moi', 'text_carries_contact'],
];

/** Fine everywhere, before and after. */
export const RESTENT_SAINS = ['Pique-niques en famille', 'Livré par Sera', 'Chez Séraphine', 'Ce sera chic', 'Tailles 36 38 40', 'Concorde', 'Niquette'] as const;

/** Around every phone form: each of these, in a bio, is still a number. */
export const AUTOUR_DU_NUMERO = (f: string): readonly string[] => [
  `Livré par Séra, appelez ${f}`,
  `Tailles 36 38 40 42, appelez ${f}`,
  `Paniers pique-nique au ${f}`,
];

/**
 * A Burkina landline (eight digits, starting with 2) in every grouping but the
 * two it shares with what a shop writes every day: two groups of four that
 * read as years (a season: each from 1900 to 2099, the second not before the
 * first) and a date (day, a month from 01 to 12, a year from 1900 to 2099,
 * one separator throughout). Written as a season or a date that is not one, it
 * is refused.
 */
export const FIXES_EN_GROUPES = [
  '25 304 050', '25 30 4050', '253 04 050', '25.304.050', '25-304-050', '25 30 40 5 0',
  '20 304 050', '24 30 4050', '2530 40 50', '25 3040 50', '2 530 40 50',
  '20 13 2024', '25/00/2024', '25 12 3456', '20.11.1850', '24-06-2150', '25/12-2024',
  '2530 4050', '2025-2024', '2000 1999', '2100 2101',
  '25 30 40 50', '2024-13-25', '2024-12-32', '2024-00-10', '2024-12-00', '2024 12 25', '2024-12/25', '2100-12-25',
] as const;

/**
 * Two groups of four that do not start with 2 are not a landline: fine texts,
 * as they were before the founder's landline rule (a mobile — 5, 6 or 7 —
 * stays refused by the mobile rule).
 */
export const PAS_UN_FIXE = ['3456 7890', '1899 1900'] as const;

/** Seasons and years — fine texts in every field, before and after. */
export const SAISONS = [
  'Collection 2025-2026', 'depuis 2010-2020', 'Saison 2024 2025', '2024/2025', '2025 2026 2027',
  'Collection 2024-2025', '2024 2024', '1999-2000',
] as const;

/** Dates whose day starts with 2 — fine texts in every field where they fit. */
export const DATES = ['Ouvert depuis le 25/12/2024', 'Soldes du 20.11.2025', 'le 21-03-2025', '29/02/2024'] as const;

/**
 * Dates written year first: a year from 1900 to 2099, a month from 01 to 12, a
 * day from 01 to 31, one separator throughout (« - », « / » or « . »). Fine
 * texts in every field where they fit, as they were before the landline rule.
 * Written year first but not a date (month 13, day 32, a space, two
 * separators, year 2100), it is a landline: those are in FIXES_EN_GROUPES.
 */
export const DATES_ANNEE_DABORD = ['Ouvert depuis 2024-12-25', 'Soldes du 2025/01/15', 'le 2025.03.21'] as const;

/** A landline beside a date written year first is still a number. */
export const FIXE_A_COTE_DATE = ['2024-12-25 tél 2530 4050', 'Le 2530 4050 depuis 2024-12-25', 'Soldes 2025/01/15 au 25 30 40 50'] as const;
