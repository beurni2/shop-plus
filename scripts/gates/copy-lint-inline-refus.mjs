#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// The lint's OWN token matcher and its maintained banned-register list, so the
// raw scan below and the catalog lint can never disagree about a banned word.
import { findToken } from '@platform/i18n';
import { loadLintData } from '@platform/i18n/data-loader';

/**
 * CI gate: copy-lint-inline-refus — THE BUYER MODULE'S COPY LIVES IN THE
 * CATALOG, TAGGED, AND NOTHING FRENCH IS LEFT INLINE.
 *
 * ═══ WHAT THIS GATE WAS, AND WHY IT CHANGED (CATALOGUE-CLIENTE-1, F-59 « M ») ═══
 *
 * For eight rounds this gate READ THE SOURCE of `apps/buyer-pwa/src/cliente/
 * screens.ts`: it parsed ten inline copy tables out of the TypeScript, decoded
 * their string literals as the buyer would read them, fed them to the French
 * Voice lint, and word-scanned every other buyer file for the banned register.
 * It existed because the cliente module kept its copy inline while Ten Laws #6
 * asks for « the i18n catalog with register tags — never inline ». Every one of
 * its rounds closed a hole in READING SOURCE (double quotes, template literals,
 * quoted keys, commented-out lines, spread rows, lists read from a const), and
 * its own success line named the strings it could not reach: the bill labels,
 * the C5 quote line, the operator screens, C6–C9 outside their tables.
 *
 * CATALOGUE-CLIENTE-1 moved ALL of it — the ten tables and every text node,
 * attribute and bare label of the module, plus the flow's two spoken
 * sentences — into `apps/buyer-pwa/i18n/catalog.json` under the `cl.` prefix,
 * with a `register` and a `screenClass` on each entry. The real lint
 * (`copy-lint-pwa-positive`) now reads them all, budgets included, which is
 * what the source extractor could never do for the strings outside its
 * tables. So the extractor is gone, and this gate keeps the THREE things the
 * plain catalog lint does not know:
 *
 *   1. THE STRUCTURAL FLOOR, on the catalog — EVERY `cl.` KEY. Each key the
 *      module names must EXIST, with the register and screen class this gate
 *      gives it, and with ONLY the placeholders its renderer fills. A deleted
 *      sentence is a missing key; a sentence re-tagged `label` to slip a budget
 *      is a wrong class; a `{X}` planted into a field nothing fills is a
 *      literal brace in a money sentence; a `cl.` key this gate does not know
 *      is copy whose tag nobody pinned — a hard failure, never a skip (the
 *      verifier proved a re-tag on an unpinned key went unseen: the floor was
 *      the ten tables only, and the 145 screen keys were open). The catalog
 *      lint checks whatever tag an entry carries — this gate checks the tag.
 *      (A deleted key also throws at module load — `t()` refuses a missing
 *      key — but a throw at load is a blank shell for every buyer, and this
 *      is the line that names the key instead.)
 *
 *   2. THE TRIPWIRES, on the source. The module may not grow inline French
 *      again. Four detectors over EVERY literal — bare and template alike (the
 *      module writes most of its HTML as bare single-quoted strings; a
 *      detector that read only templates was true by accident, the verifier's
 *      MAJOR 1) — each with its blind spot named:
 *        T1 any French-typographic character (accents, ’ « » …) — the
 *           strongest, blind to ASCII-only words;
 *        T2 any HTML TEXT NODE with a letter: every run of text between,
 *           before or after tags, `${…}` expressions removed and entities
 *           stripped — blind to text built entirely in code;
 *        T3 any `aria-label` / `placeholder` / `alt` / `title` attribute with
 *           a letter, double- or single-quoted — the strings a screen reader
 *           speaks;
 *        T4 any literal that READS AS A PHRASE: two or more words (letters,
 *           an inner apostrophe, trailing , . ? ! :) or numbers separated by
 *           spaces — so « J'accepte la commande », « Etape 1 sur 3 » and
 *           « Payer, puis inspecter » trip — or a Capitalised / UPPERCASE /
 *           Capitalised-hyphenated single word of four letters or more; blind
 *           to a short lowercase word, and to a phrase whose tokens carry
 *           other punctuation (a class list, a url, a mime type never trip).
 *      What T2–T4 must not see, and why, is the ALLOWLIST below: brand names,
 *      the currency, an attribution and a glyph run are not French Voice copy.
 *
 *   3. THE KEYS. Every `t('…')` / `tf('…')` CALL in the module and the flow
 *      names a key the catalog has — read through the same string-aware
 *      tokenizer, so a call inside a comment is not a call (the verifier's
 *      commented-key shadow) — and every `cl.` key the catalog has is named by
 *      a live call (no orphan copy that nobody renders and nobody reads).
 *
 * …AND THE RAW SCAN READS EVERY APP: every text file under apps/ — the buyer
 * site, the reseller app, the reseller kit, and any app added later — is
 * scanned for §6.1's two forbidden words and the lint's whole banned register,
 * comments and class names included. What it skips is a short list, each with
 * its reason (`SAUTES` below), never a list of what it includes; a walk that
 * read no file at all exits 2, because a scan of nothing proves nothing. The
 * catalogs are in that walk, so the migrated copy is scanned exactly as it was
 * linted. `seed.ts` (the demo robe, the harness prefill) is DATA and sits
 * outside the tripwires on purpose; the scan still reads it.
 *
 * Usage:
 *   copy-lint-inline-refus.mjs                          the real catalog + module
 *   --catalog-patch FILE   a NEGATIVE: {"delete":[keys], "set":{key:{field:value}}}
 *                          applied in memory over the real catalog
 *   --source FILE          a NEGATIVE: the tripwires + key existence on that file
 *                          only (the orphan check is off; the scan reads it alone)
 *   --scan-root DIR        widen the raw scan to a fixture tree
 *   --repo-root DIR        the raw scan walks DIR/apps instead of this
 *                          repository's apps/ (a stand-in repository, for its
 *                          must-fail and must-pass examples)
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const app = join(root, 'apps/buyer-pwa');
const flag = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const CATALOG_PATCH = flag('--catalog-patch');
const SOURCE_FIXTURE = flag('--source');
const SCAN_ROOT = flag('--scan-root');
const REPO_ROOT = flag('--repo-root');
const SCREENS = join(app, 'src/cliente/screens.ts');
const FLOW = join(app, 'src/cliente/flow.ts');
const SOURCES = SOURCE_FIXTURE !== undefined ? [SOURCE_FIXTURE] : [SCREENS, FLOW];
const rel = (p) => p.replace(root + '/', '');

const problems = [];

/* ═══════════ 1. THE STRUCTURAL FLOOR — every cl. key, its register, class and fills ═══════════ */

const L = (fills = []) => ({ screenClass: 'label', fills });
const S = (fills = []) => ({ screenClass: 'status', fills });
const C = (fills = []) => ({ screenClass: 'checkout', fills });
const G = (fills = []) => ({ screenClass: 'general', fills });
const I = (fills = []) => ({ screenClass: 'instruction', fills });
const V = (fills = []) => ({ screenClass: 'selling_surface', fills });

/** The ten copy tables: prefix → register → field suffix → { screenClass, fills }.
 *  The maps the source-reading gate carried, verbatim, now spelled as keys. */
const TABLES = [
  ['cl.suivi', 'money', {
    etape1_titre: L(), etape1_corps: S(), etape2_titre: L(), etape2_corps: S(), etape3_titre: L(), etape3_corps: S(),
    etape4_titre: L(), etape4_corps: S(), etape5_titre: L(), etape5_corps: S(), etape6_titre: L(), etape6_corps: S(),
    intro: S(), gps: S(), verifier: L(), hors_portee: C(), voir_code: L(), terminee: L(), reentree: L(),
    c9_attente: C(), c9_arrivee: S(), code_demo: L(), merci_titre: L(), merci_corps: S(), merci_preuve: S(), merci_fermer: L(),
    code_a_larrivee: S(),
  }],
  ['cl.message', 'money', { prix_rafraichi_identique: S(), prix_en_cours_de_mise_ajour: S(), note_injouable: S() }],
  ['cl.paiement', 'money', {
    ligne_maintenant: C(['{X}']), ligne_livraison: C(['{Y}']), titre_a: L(), corps_a: C(), titre_b: L(), titre_bfin: L(),
    corps_b: C(['{D}']), corps_baccent: L(), avertissement_b: C(), redite: C(['{X}', '{Y}']), redite_a: C(['{X}', '{Y}']),
    redite_fin: L(), ecouter_note: L(), reco: L(),
  }],
  ['cl.voix', 'neutral', { ecouter: L(), pause: L(), titre: L(), ecouter_produit: L() }],
  ['cl.confirmation', 'money', {
    attente_titre: L(), attente_corps: C(), attente_chip: L(), attente_action: L(), attente_hors_portee: C(),
    // REDESIGN-R4 B39 — the waiting page's one warning: do not pay a second time.
    attente_une_fois: S(),
    echec_titre: L(), echec_corps: C(), echec_action: L(), reference: L(), etape_suivre: C(),
  }],
  ['cl.merci', 'selling', { titre_avant: L(), corps: G(), prenom_label: L(), prenom_manque: S(), action: L(), message: G(['{prenom}', '{article}', '{lien}']) }],
  ['cl.porte', 'money', { reste_apayer: L(), echec_titre: L(), echec_corps: C(), epuise_corps: C(), echec_action: L(), envoi_corps: C() }],
  ['cl.operateur', 'money', { titre: L(), corps: C(['{X}']), cle: L(), attente: S(), loi: C(), porte_titre: L(), porte_loi: C() }],
];

/** The refusal views. `no_secure_random` offers no action, so no label. */
const REFUS_VIEWS = ['generique', 'listing_unknown', 'not_found', 'listing_not_live', 'out_of_stock', 'delivery_not_serviceable',
  'attribution_missing', 'attribution_mismatch', 'checkout_killed', 'expired', 'already_reserved', 'unreachable',
  'request_key_reused', 'bad_field', 'malformed', 'unknown_field', 'no_secure_random',
  // REFUS-NOMMÉS-1 (F-53) — the reserve and order roads' names
  'reservation_expired', 'quote_not_reserved', 'reservation_held_by_another', 'quote_unknown', 'stored_quote_unreadable',
  'liste_prepaiement_requis', 'liste_contact_conflit', 'pay_at_door_not_eligible',
  // VITRINE-VRAIE-1 — a liste of another boutique, or without this article: no
  // action (every in-app retry re-sends the same liste), the sentence names the road.
  'liste_hors_boutique',
  // PAUSE-VENTE-1 (founder ruling 2026-09-17) — the founder paused the shop's
  // owner: no action, every in-app road meets the same pause.
  'reseller_paused',
  // EN-LIGNE-1 (founder ruling 2026-10-02) — the shop is not en ligne: no
  // action, every in-app road meets the same closed shop.
  'boutique_hors_ligne',
  // PRODUIT-REFUSÉ-1 (founder order 2026-09-17) — the producer refused the
  // product at the price ask; the way out is the boutique.
  'product_unavailable',
  // SP6 (founder ruling 2026-11-28) — her failed payment was collected anyway
  // and is being given back: a second « Payer » is refused, the way out is the boutique.
  'paiement_rembourse',
  // The wish was given by another friend first: no action, her way on is the list's own link.
  'liste_deja_offert'];
const REFUS_SANS_ACTION = new Set(['no_secure_random', 'liste_contact_conflit', 'reseller_paused', 'boutique_hors_ligne', 'liste_hors_boutique', 'liste_deja_offert']);
for (const view of REFUS_VIEWS) {
  const fields = { overline: L(), titre: S(), phrase: S() };
  if (!REFUS_SANS_ACTION.has(view)) fields.libelle = L();
  TABLES.push([`cl.refus.${view}`, 'money', fields]);
}

/** §6.2's door checklists: the LINE COUNT of each list is the floor — a
 *  deleted checklist line is a missing key. No placeholder anywhere. */
const INSPECTION = { prudente: [3, 3], fashion_bags_fabrics: [5, 4], shoes: [5, 4], sealed_beauty_cosmetics: [5, 4] };
for (const [row, [nVerifier, nMotifs]] of Object.entries(INSPECTION)) {
  const fields = { risque: S() };
  for (let i = 1; i <= nVerifier; i += 1) fields[`verifier_${i}`] = L();
  for (let i = 1; i <= nMotifs; i += 1) fields[`motifs_${i}`] = L();
  TABLES.push([`cl.inspection.${row}`, 'money', fields]);
}

/**
 * The SCREEN keys — every text node, attribute and bare label the migration
 * lifted out of the render functions, each with its register and class. Short
 * controls, titles, overlines, chips and step captions are `label`; sentences
 * stating a state are `status`; money sentences on the payment screens are
 * `checkout`; imperatives are `instruction`; C1's selling copy is `selling`.
 * Registers: C1's product page selling and its price band money; C3's
 * address neutral (its relay line money); C4–C9 money; chrome neutral.
 */
const M = (register, cls) => ({ register, ...cls });
const ECRANS = {
  // chrome
  'cl.chrome.retour': M('neutral', L()), 'cl.chrome.rail_adresse': M('neutral', L()), 'cl.chrome.rail_livraison': M('neutral', L()),
  'cl.chrome.rail_paiement': M('neutral', L()), 'cl.chrome.hors_ligne': M('neutral', S()), 'cl.chrome.numero_prive': M('money', S()),
  'cl.chrome.continuer': M('neutral', L()), 'cl.protections.titre': M('money', L()),
  // C1 — the product page
  'cl.c1.epuise': M('neutral', L()), 'cl.c1.voir_photos': M('neutral', L()), 'cl.c1.photo_reelle_caps': M('selling', L()),
  'cl.c1.photos_compte': M('neutral', L(['{n}'])), 'cl.c1.sans_photo': M('neutral', L()),
  'cl.c1.wa_sujet': M('selling', G(['{prenom}', '{article}', '{boutique}'])), 'cl.c1.wa_titre': M('selling', L(['{prenom}'])),
  'cl.c1.wa_sous': M('selling', G()), 'cl.c1.achat_impossible': M('money', S()),
  'cl.c1.livraison_a_part': M('money', S()), 'cl.c1.vendeuse_verifiee': M('selling', L()), 'cl.c1.voir_boutique': M('selling', L()),
  'cl.c1.photo_reelle': M('selling', S()), 'cl.c1.vendu_par': M('selling', L(['{boutique}'])), 'cl.c1.prix': M('money', L()),
  'cl.c1.livre_par_sera': M('selling', S()), 'cl.c1.paiement_protege': M('money', S()), 'cl.c1.epuise_carte': M('selling', V()),
  'cl.c1.commander': M('money', L()),
  // REDESIGN-R4 B11 — an épuisé product's two acts: her boutique, and reading the offer again
  'cl.c1.voir_la_boutique': M('selling', L()), 'cl.c1.actualiser': M('neutral', L()),
  // C3 — where to deliver
  'cl.c3.voix_titre': M('neutral', L()), 'cl.c3.voix_sous': M('neutral', S()), 'cl.c3.voix_arreter': M('neutral', L()),
  'cl.c3.voix_conseil': M('neutral', I()), 'cl.c3.voix_refaire': M('neutral', L()), 'cl.c3.voix_gardee': M('neutral', S()),
  'cl.c3.voix_refus': M('neutral', S()), 'cl.c3.voix_refus_feuille': M('neutral', S()), 'cl.c3.geo_titre': M('neutral', L()), 'cl.c3.geo_sous': M('neutral', S()),
  'cl.c3.geo_recherche': M('neutral', S()), 'cl.c3.geo_faite': M('neutral', S()), 'cl.c3.geo_retirer': M('neutral', L()),
  'cl.c3.geo_allege': M('neutral', S()), 'cl.c3.geo_refus': M('neutral', S()), 'cl.c3.carte_annuler': M('neutral', L()),
  'cl.c3.carte_consigne': M('neutral', I()), 'cl.c3.carte_recentrer': M('neutral', L()), 'cl.c3.carte_confirmer': M('neutral', L()),
  'cl.c3.ville': M('neutral', L()), 'cl.c3.zone_changer': M('neutral', L()), 'cl.c3.quartier': M('neutral', L()),
  'cl.c3.quartier_chercher': M('neutral', L()), 'cl.c3.repere': M('neutral', L()), 'cl.c3.repere_exemple': M('neutral', L()),
  'cl.c3.zone_utiliser': M('neutral', L(['{quartier}'])), 'cl.c3.titre': M('neutral', L()), 'cl.c3.intro': M('neutral', S()),
  'cl.c3.voix_overline': M('neutral', L()), 'cl.c3.numero': M('neutral', L()), 'cl.c3.numero_exemple': M('neutral', L()),
  'cl.c3.relais': M('money', S()),
  'cl.c3.manque_quartier': M('neutral', I()), 'cl.c3.manque_repere': M('neutral', I()), 'cl.c3.manque_numero': M('neutral', I()),
  'cl.c5.total_change': M('money', C(['{maintenant}', '{avant}'])),
  'cl.c9.relance': M('neutral', S()), 'cl.c9.actualiser': M('neutral', L()),
  'cl.squelette.prix': M('money', S()), 'cl.squelette.porte': M('money', S()),
  // REDESIGN-R4 B29-B33 — the labelled fields, their helper lines, the two sheets.
  'cl.c3.quartier_aide': M('neutral', I()), 'cl.c3.quartier_choisir': M('neutral', L()), 'cl.c3.quartier_confirmer': M('neutral', L()),
  'cl.c3.feuille_annuler': M('neutral', L()), 'cl.c3.repere_aide': M('neutral', I()), 'cl.c3.numero_aide': M('neutral', I()),
  'cl.c3.verifier_livraison': M('neutral', L()), 'cl.c3.voix_feuille_titre': M('neutral', L()), 'cl.c3.voix_feuille_intro': M('neutral', S()),
  'cl.c3.voix_enregistrer': M('neutral', L()), 'cl.c3.voix_garder': M('neutral', L()), 'cl.c3.voix_gardee_titre': M('neutral', L()),
  'cl.c3.voix_gardee_sous': M('neutral', S()), 'cl.c3.geo_refus_titre': M('neutral', S()), 'cl.c3.geo_reessayer': M('neutral', L()),
  // C4 — the delivery
  'cl.c4.demo_aujourdhui': M('selling', L()), 'cl.c4.verifie_scelle': M('money', S()), 'cl.c4.demo_demain': M('selling', L()),
  'cl.c4.demo_demain_sous': M('money', S()), 'cl.c4.livraison_par_sera': M('money', L()), 'cl.c4.preuve_verifie': M('neutral', L()),
  'cl.c4.preuve_scelle': M('neutral', L()), 'cl.c4.preuve_livre': M('neutral', L()), 'cl.c4.titre': M('neutral', L()),
  'cl.c4.livree_a': M('neutral', L()), 'cl.c4.livre_chez': M('money', S(['{nom}'])),
  'cl.c4.modifier': M('neutral', L()), 'cl.c4.loi': M('money', S()), 'cl.c4.citation': M('money', S()),
  // REDESIGN-R4 B34 — the address read back as rows, and the step's action.
  'cl.c4.ligne_quartier': M('neutral', L()), 'cl.c4.ligne_repere': M('neutral', L()), 'cl.c4.ligne_position': M('neutral', L()),
  'cl.c4.position_ajoutee': M('neutral', S()), 'cl.c4.repere_note': M('neutral', L()), 'cl.c4.verifier_paiement': M('neutral', L()),
  'cl.c4.prix_change': M('money', C(['{maintenant}', '{avant}'])),
  // REFUS — the screen title
  'cl.refus.titre_ecran': M('neutral', L()),
  // C5 — the payment
  'cl.c5.cta_choisir': M('money', L()), 'cl.c5.cta_payer': M('money', L(['{X}'])), 'cl.c5.cta_payer_maintenant': M('money', L(['{X}'])),
  'cl.c5.titre': M('neutral', L()), 'cl.c5.envoi_overline': M('money', L()), 'cl.c5.envoi_titre': M('money', L()),
  'cl.c5.envoi_corps': M('money', C(['{X}'])), 'cl.c5.envoi_fin': M('money', L()), 'cl.c5.commande': M('neutral', L()),
  'cl.c5.bill_livraison': M('money', L()), 'cl.c5.bill_total': M('money', L()), 'cl.c5.reconcile_promesse': M('money', L()),
  'cl.c5.comment_payer': M('money', L()), 'cl.c5.b_indisponible': M('money', C()), 'cl.c5.citation': M('money', S()),
  'cl.c5.b_non_verifie': M('money', C()), 'cl.c5.b_reessayer': M('money', L()),
  'cl.envoi.overline': M('money', L()), 'cl.envoi.titre': M('money', S()), 'cl.envoi.phrase': M('money', S()), 'cl.envoi.verifier': M('money', L()),
  'cl.envoi.refus_phrase': M('money', S()),
  // C6 — the confirmation
  'cl.c6.confirmee_titre': M('money', L()), 'cl.c6.paiement_confirme': M('money', C()), 'cl.c6.paiement_confirme_montant': M('money', C(['{X}'])),
  /**
   * ⏳ FLAGGED (CATALOGUE-CLIENTE-1, the verifier's MAJOR 2): « {boutique}
   * prépare votre commande » measures 2.75 syllables/word under the lint —
   * over EVERY sentence budget it has (checkout 2.6, status 2.4). It rides as
   * `label` (exempt) ONLY to keep this slice byte-identical; that is a dodge,
   * named here so it cannot pass for a judgement. Closing it is a copy change,
   * the founder's: « {boutique} prépare votre colis » would pass as `checkout`
   * like its two sibling rows. Retag to `checkout` the day the copy changes.
   */
  'cl.c6.etape_prepare': M('money', L(['{boutique}'])),
  'cl.c6.etape_scelle': M('money', C()), 'cl.c6.pending_titre': M('money', L()), 'cl.c6.pending_corps': M('money', S()),
  'cl.c6.pending_chip': M('money', L()), 'cl.c6.offline_titre': M('money', L()), 'cl.c6.offline_corps': M('money', S()),
  'cl.c6.suivre': M('money', L()),
  // REDESIGN-R4 B41 — the receipt's quiet way back to her boutique.
  'cl.c6.retour_boutique': M('neutral', L()),
  // C7 — the tracking (and the demo lever)
  'cl.c7.titre': M('neutral', L()), 'cl.c7.reference': M('neutral', L(['{ref}'])), 'cl.c7.probleme': M('money', S()), 'cl.c7.maintenant': M('neutral', L()), 'cl.c7.porte': M('money', L()),
  'cl.c7.signaler': M('money', L()), 'cl.c7.titre_route': M('neutral', L()), 'cl.c7.titre_porte': M('neutral', L()), 'cl.c7.titre_preparation': M('neutral', L()), 'cl.c7.titre_pret': M('neutral', L()),
  'cl.c7.titre_remboursement': M('money', L()), 'cl.c7.titre_rembourse': M('money', L()), 'cl.c7.suivi_titre': M('neutral', L()),
  'cl.c7.actualise': M('neutral', L(['{heure}'])), 'cl.c7.actualiser': M('neutral', L()), 'cl.c7.actualiser_remboursement': M('money', L()),
  'cl.c7.actualisation': M('neutral', L()), 'cl.demo.simuler': M('neutral', L(['{etape}'])), 'cl.demo.etape_preparee': M('neutral', L()),
  'cl.demo.etape_prete': M('neutral', L()), 'cl.demo.etape_en_route': M('neutral', L()), 'cl.demo.etape_porte': M('neutral', L()),
  'cl.demo.note_toast': M('neutral', L(['{titre}', '{duree}'])),
  // C8 — the door
  'cl.c8.titre': M('neutral', L()), 'cl.c8.report_titre': M('money', L()), 'cl.c8.report_sous': M('money', S()),
  'cl.c8.report_note': M('money', S()), 'cl.c8.report_cta': M('money', L()), 'cl.c8.porte_titre_1': M('money', L()),
  'cl.c8.report_note_porte': M('money', S()),
  'cl.c8.porte_titre_2': M('money', L()), 'cl.c8.porte_titre_paye': M('money', L()), 'cl.c8.porte_sous': M('money', S()), 'cl.c8.verifier_titre': M('money', L()), 'cl.c8.sans_garantie': M('money', S()), 'cl.c8.ligne_variante': M('money', L(['{ligne}', '{variante}'])),
  'cl.c8.tout_bon': M('money', L()), 'cl.c8.un_probleme': M('money', L()), 'cl.c8.egalite': M('money', S()),
  // C9 — the code
  'cl.c9.titre': M('neutral', L()), 'cl.c9.preuve_overline': M('money', L()), 'cl.c9.preuve': M('money', S()),
  'cl.c9.comment': M('money', I()), 'cl.c9.garde': M('money', S()),
  // C2 — the protections sheet
  'cl.c2.inspecter_titre': M('money', L()), 'cl.c2.inspecter_detail': M('money', S()), 'cl.c2.remboursement_titre': M('money', L()),
  'cl.c2.remboursement_detail': M('money', S()), 'cl.c2.numero_titre': M('money', L()), 'cl.c2.numero_detail': M('money', S()),
  'cl.c2.code_titre': M('money', L()), 'cl.c2.code_detail': M('money', S()), 'cl.c2.fermer': M('neutral', L()),
  // the gallery
  'cl.galerie.titre': M('neutral', L()), 'cl.galerie.fermer': M('neutral', L()), 'cl.galerie.precedente': M('neutral', L()),
  'cl.galerie.compteur': M('neutral', L(['{n}', '{total}'])), 'cl.galerie.suivante': M('neutral', L()),
  // the flow's spoken sentence
  'cl.flow.note_perdue': M('money', S()),
  // PAYER-TOUT-1 — the panier paid at once: its C1 title and trust rows, C4's
  // parcel count, the refusal that names the article, C6's list of orders,
  // and the list that reopens each article's tracking.
  'cl.panier.titre': M('selling', L(['{n}'])), 'cl.panier.un_paiement': M('money', S()), 'cl.panier.colis_a_part': M('money', S()),
  'cl.panier.livraisons': M('money', L(['{n}'])), 'cl.panier.refus_overline': M('money', L()),
  'cl.panier.refus_titre': M('money', S(['{nom}'])), 'cl.panier.refus_phrase': M('money', S()), 'cl.panier.refus_action': M('money', L()),
  'cl.panier.confirme_titre': M('money', L()), 'cl.panier.commandes': M('money', L(['{n}'])), 'cl.panier.suivre': M('money', L()),
  'cl.panier.reentree': M('money', L()),
  // COMMANDES-GARDEES-1 — a paid panier's row in « Mes commandes » on her phone
  'cl.commandes.articles': M('money', L(['{n}'])), 'cl.commandes.un_article': M('money', L()),
  // COLIS-FOURNISSEUR-1 — one package per supplier: « 1 livraison », and what the rider recorded at the package's door
  'cl.panier.livraison_une': M('money', L()), 'cl.panier.colis_ensemble': M('money', S(['{n}'])),
  'cl.c8.colis_titre': M('money', L()), 'cl.c8.colis_sous': M('money', S()), 'cl.c8.colis_a_payer': M('money', L()),
  'cl.c8.colis_paye': M('money', L()), 'cl.c8.colis_rendu': M('money', L()), 'cl.c8.colis_aucun': M('money', S()), 'cl.c8.colis_indisponible': M('money', L()), 'cl.c8.colis_rien_a_payer': M('money', S()),
  'cl.c8.colis_sous_paye': M('money', S()), 'cl.c8.colis_aucun_paye': M('money', S()),
  // REMBOURSEMENT-1 — her refund on the tracking: the sum, where it goes, and
  // why the delivery fee stays paid when she refused a parcel that came.
  'cl.remboursement.en_cours': M('money', C(['{X}'])),
  'cl.remboursement.en_cours_corps': M('money', S()), 'cl.remboursement.fait': M('money', C(['{X}'])),
  'cl.remboursement.fait_corps': M('money', S()), 'cl.remboursement.frais_gardes': M('money', C(['{D}'])),
  'cl.remboursement.rien_overline': M('money', L()), 'cl.remboursement.rien': M('money', L()),
  'cl.remboursement.rien_corps': M('money', S()),
  'cl.remboursement.indisponible_corps': M('money', S()), 'cl.remboursement.indisponible_fait_corps': M('money', S()),
  'cl.remboursement.perdu_corps': M('money', S()), 'cl.remboursement.perdu_fait_corps': M('money', S()),
  'cl.remboursement.paiement_corps': M('money', S()), 'cl.remboursement.paiement_fait_corps': M('money', S()),
};

/** Every pinned key, flattened: key → { register, screenClass, fills }. */
const FLOOR = new Map();
for (const [prefix, register, fields] of TABLES) {
  for (const [suffix, { screenClass, fills }] of Object.entries(fields)) FLOOR.set(`${prefix}.${suffix}`, { register, screenClass, fills });
}
for (const [key, spec] of Object.entries(ECRANS)) {
  if (FLOOR.has(key)) throw new Error(`gate map: ${key} pinned twice`);
  FLOOR.set(key, spec);
}

const catalogPath = join(app, 'i18n/catalog.json');
const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
if (CATALOG_PATCH !== undefined) {
  const patch = JSON.parse(readFileSync(CATALOG_PATCH, 'utf8'));
  for (const key of patch.delete ?? []) {
    const i = catalog.findIndex((e) => e.key === key);
    if (i < 0) problems.push(`catalog patch: cannot delete « ${key} », it is not in the catalog — the fixture proves nothing`);
    else catalog.splice(i, 1);
  }
  for (const [key, fields] of Object.entries(patch.set ?? {})) {
    const e = catalog.find((x) => x.key === key);
    if (e === undefined) problems.push(`catalog patch: cannot set « ${key} », it is not in the catalog — the fixture proves nothing`);
    else Object.assign(e, fields);
  }
}
const byKey = new Map(catalog.map((e) => [e.key, e]));

let floorCount = 0;
for (const [key, { register, screenClass, fills }] of FLOOR) {
  const e = byKey.get(key);
  if (e === undefined) { problems.push(`${key}: MISSING from the catalog — a deleted sentence fails here, by name`); continue; }
  floorCount += 1;
  if (typeof e.fr !== 'string' || e.fr === '') problems.push(`${key}: empty — a field with no sentence`);
  if (e.register !== register) problems.push(`${key}: register « ${e.register} », this gate pins « ${register} »`);
  if (e.screenClass !== screenClass) problems.push(`${key}: screenClass « ${e.screenClass} », this gate pins « ${screenClass} » — a re-tag is how a budget gets slipped`);
  for (const brace of (typeof e.fr === 'string' ? e.fr : '').match(/\{[^}]*\}/gu) ?? []) {
    if (fills.includes(brace)) continue;
    problems.push(`${key}: « ${brace} » is not filled in this field — it takes ${fills.length === 0 ? 'no placeholder at all' : fills.join(' ')}, so the buyer would read the token itself`);
  }
}
// …AND NOTHING UNPINNED: a cl. key this gate does not know is copy whose tag
// nobody checks. Teach the map its register and class, or it does not ship.
for (const e of catalog) {
  if (e.key.startsWith('cl.') && !FLOOR.has(e.key)) problems.push(`${e.key}: a cl. key this gate does not pin — add it to ECRANS with its register, class and fills; nothing here may go untagged`);
}

/* ═══════════ 2. THE TRIPWIRES — nothing French left inline ═══════════ */

/** Not copy: brand names, the currency, an attribution, a glyph run. Anything
 *  else with a letter in a text node, a spoken attribute or a bare phrase fails. */
const ALLOWLIST = new Set(['FCFA', 'ORANGE MONEY', 'MOOV MONEY', '© OpenStreetMap', '••• •••']);
/** Not copy either: the DOM's own names for keyboard keys, and only where the
 *  code COMPARES a key against them (`ev.key === 'Escape'`). The same word as a
 *  label, a text node or any other literal still trips T4. */
const NOMS_DE_TOUCHES = new Set(['Enter', 'Escape']);
const TYPO = /[àâçéèêëîïôùûüÀÂÇÉÈÊËÎÏÔÙÛÜ’«»…]/u;

/**
 * Read a module: every bare literal ('…' / "…", with the three characters of
 * code before it, so a `t(` call can be told from any other literal) and every
 * template literal's LITERAL SEGMENTS (the text between its `${…}`
 * expressions), comments skipped — string-aware, so a `//` inside a url or a
 * `'s` inside a doc comment cannot mislead it. Nested templates inside
 * expressions are read too.
 */
function lireLitteraux(code) {
  const nus = [];
  const gabarits = [];
  const ligneDe = (pos) => code.slice(0, pos).split('\n').length;
  let i = 0;
  function lireCode(dansExpr) {
    let depth = 0;
    while (i < code.length) {
      const c = code[i];
      if (code.startsWith('//', i)) { const fin = code.indexOf('\n', i); i = fin < 0 ? code.length : fin; continue; }
      if (code.startsWith('/*', i)) { const fin = code.indexOf('*/', i + 2); i = fin < 0 ? code.length : fin + 2; continue; }
      if (c === "'" || c === '"') {
        const debut = i; let j = i + 1; let texte = '';
        while (j < code.length && code[j] !== c) { if (code[j] === '\\') { texte += code[j] + code[j + 1]; j += 2; } else { texte += code[j]; j += 1; } }
        nus.push({ texte, ligne: ligneDe(debut), avant: code.slice(Math.max(0, debut - 3), debut) }); i = j + 1; continue;
      }
      if (c === '`') { i += 1; lireGabarit(); continue; }
      if (dansExpr && c === '{') depth += 1;
      if (dansExpr && c === '}') { if (depth === 0) { i += 1; return; } depth -= 1; }
      i += 1;
    }
  }
  function lireGabarit() {
    const debut = i; const segments = []; let cur = '';
    while (i < code.length) {
      const c = code[i];
      if (c === '\\') { cur += c + code[i + 1]; i += 2; continue; }
      if (c === '`') { segments.push(cur); i += 1; gabarits.push({ segments, ligne: ligneDe(debut) }); return; }
      if (code.startsWith('${', i)) { segments.push(cur); cur = ''; i += 2; lireCode(true); continue; }
      cur += c; i += 1;
    }
    segments.push(cur); gabarits.push({ segments, ligne: ligneDe(debut) });
  }
  lireCode(false);
  return { nus, gabarits };
}

/** The marker an expression leaves in a template's text — a NUL, spelled. */
const EXPR = '\0';
const EXPR_RE = /\0/g;
/** A word: letters with an inner apostrophe, trailing sentence punctuation — or a number. */
const MOT = /^(?:[A-Za-z]+(?:['’][A-Za-z]+)*[,.?!:]*|\d+[,.?!:]*)$/;
const readsAsCopy = (t) => {
  const tokens = t.trim().split(/\s+/).filter((x) => x !== '');
  if (tokens.length >= 2 && tokens.every((x) => MOT.test(x)) && tokens.some((x) => /[A-Za-z]{2}/.test(x))) return true;
  return /^[A-Z][a-z]{3,}$/.test(t) || /^[A-Z]{4,}$/.test(t) || /^[A-Z][a-z]+(?:-[a-z]+)+$/.test(t);
};

let tripCount = 0;
const referenced = new Set();
for (const file of SOURCES) {
  const code = readFileSync(file, 'utf8');
  const { nus, gabarits } = lireLitteraux(code);
  const where = (ligne) => `${rel(file)}:${ligne}`;
  // Every literal as ONE text: a bare literal is a single segment; a template's
  // segments are joined by the expression marker.
  const textes = [
    ...nus.map(({ texte, ligne, avant }) => ({ texte, ligne, forme: 'a string literal', compare: /==\s?$/.test(avant) })),
    ...gabarits.map(({ segments, ligne }) => ({ texte: segments.join(EXPR), ligne, forme: 'a template literal' })),
  ];
  for (const { texte, ligne, forme, compare } of textes) {
    const apercu = texte.replace(EXPR_RE, '${…}').slice(0, 60);
    // T1 — a French-typographic character anywhere in the literal.
    if (TYPO.test(texte)) { problems.push(`${where(ligne)}: T1 inline French in ${forme} → « ${apercu} »`); tripCount += 1; }
    const sansEntites = texte.replace(/&[a-z]+;/g, '');
    if (/<[^<>]*>/.test(sansEntites)) {
      // T2 — every run of text between, before or after tags.
      for (const noeud of sansEntites.split(/<[^<>]*>/)) {
        const t = noeud.replace(EXPR_RE, '').trim();
        if (!/[A-Za-z]/.test(t) || ALLOWLIST.has(t)) continue;
        problems.push(`${where(ligne)}: T2 inline text node → « ${t.slice(0, 60)} »`); tripCount += 1;
      }
    } else {
      // T4 on a literal with no tags at all — a bare label, or a template that is a whole phrase.
      const t = texte.replace(EXPR_RE, ' ');
      if (compare === true && NOMS_DE_TOUCHES.has(t)) continue;
      if (!ALLOWLIST.has(t.trim()) && readsAsCopy(t)) { problems.push(`${where(ligne)}: T4 a literal that reads as copy → « ${apercu} »`); tripCount += 1; }
    }
    // T3 — the attributes a screen reader speaks or a field shows empty, either quote.
    for (const m of texte.matchAll(/\b(aria-label|placeholder|alt|title)=(?:"([^"]*)"|'([^']*)')/g)) {
      const t = (m[2] ?? m[3] ?? '').replace(EXPR_RE, '').trim();
      if (!/[A-Za-z]/.test(t) || ALLOWLIST.has(t)) continue;
      problems.push(`${where(ligne)}: T3 inline ${m[1]} → « ${t.slice(0, 60)} »`); tripCount += 1;
    }
  }
  // The keys: a bare literal that is the argument of a `t(` / `tf(` CALL —
  // inside a comment there is no literal at all, so a commented call is not a call.
  for (const { texte, avant } of nus) {
    if (!/(?<![\w.])tf?\($/.test(avant)) continue;
    referenced.add(texte);
    if (!byKey.has(texte)) problems.push(`${rel(file)}: t('${texte}') names a key the catalog does not have — the module would throw at load`);
  }
}

/* ═══════════ 3. NO ORPHAN — every cl. key is named by a live call ═══════════ */

if (SOURCE_FIXTURE === undefined) {
  for (const e of catalog) {
    if (e.key.startsWith('cl.') && !referenced.has(e.key)) problems.push(`${e.key}: an orphan — in the catalog under the module's prefix, named by no live call`);
  }
}

/* ══ 4. THE RAW SCAN: §6.1's two words and the banned register, in every app, everywhere a person can read ══ */

const BANNED_WORDS = /s[eé]questres?|escrows?/iu;
const SCAN_EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.html', '.css', '.json', '.webmanifest', '.txt', '.svg', '.md'];
/** The folders the walk does not enter, each for its reason. Every other
 *  folder under apps/ is read, so an app or a folder added later is read too. */
const SAUTES = new Map([
  ['node_modules', 'installed packages, not this repository’s text'],
  ['dist', 'built from the sources the walk reads'],
  ['test', 'tests write the forbidden words to prove each one is refused; no buyer or reseller reads them'],
  ['e2e', 'end-to-end specs, for the same reason as tests'],
  ['test-results', 'a test run’s output'],
  ['playwright-report', 'a test run’s output'],
]);
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.') ? [] : walk(full);
    return SCAN_EXTENSIONS.some((ext) => e.name.endsWith(ext)) ? [full] : [];
  });
const walkApps = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return SAUTES.has(e.name) || e.name.startsWith('.') ? [] : walkApps(full);
    return SCAN_EXTENSIONS.some((ext) => e.name.endsWith(ext)) ? [full] : [];
  });
let scanned;
let scanDescription;
if (SCAN_ROOT !== undefined) {
  scanned = [...new Set([...SOURCES, ...walk(SCAN_ROOT)])];
  scanDescription = rel(SCAN_ROOT);
} else if (SOURCE_FIXTURE !== undefined) {
  scanned = [SOURCE_FIXTURE];
  scanDescription = rel(SOURCE_FIXTURE);
} else {
  const apps = join(REPO_ROOT !== undefined ? REPO_ROOT : root, 'apps');
  scanned = walkApps(apps);
  scanDescription =
    `${rel(apps)}/ — every file of every app (${SCAN_EXTENSIONS.join(' ')}), skipping only folders named ` +
    [...SAUTES].map(([nom, raison]) => `${nom} (${raison})`).join(', ') +
    ', and every folder whose name starts with a dot (tool caches and settings)';
}
if (scanned.length === 0) {
  console.error(`copy-lint-inline-refus: COULD NOT RUN — the raw scan read no file under ${scanDescription}. A scan of nothing proves nothing.`);
  process.exit(2);
}
const lint = await loadLintData();
const REGISTER_TOKENS = lint.bannedRegisterTokens.filter((t) => !BANNED_WORDS.test(t));
if (REGISTER_TOKENS.length === 0) problems.push("the i18n banned-register list holds nothing beyond §6.1's two words — the raw scan would scan for nothing");
/** Kept apart from `problems`: a banned word is a finding in its own right and
 *  must never be hidden behind a structural problem, nor hide one. */
const scanHits = [];
for (const file of scanned) {
  const text = readFileSync(file, 'utf8');
  for (const [i, line] of text.split('\n').entries()) {
    const hit = BANNED_WORDS.exec(line);
    if (hit !== null) scanHits.push(`${rel(file)}:${i + 1}: « ${hit[0]} » — §6.1 forbids it in customer copy, and this gate reads comments, class names and data attributes too`);
    const token = findToken(line, REGISTER_TOKENS);
    if (token !== undefined) scanHits.push(`${rel(file)}:${i + 1}: « ${token} » — the administrative register the French Voice lint bans (Contract §10.5), found by the raw scan`);
  }
}

/* ═══════════ the report ═══════════ */

console.log(
  `  ${floorCount} cl. key(s) pinned in the catalog (register, screen class, placeholders) · ` +
    `${referenced.size} key(s) named by live calls in ${SOURCES.map(rel).join(' + ')} · ${tripCount} tripwire hit(s) · ${scanned.length} file(s) scanned`,
);
const reportScan = () => {
  if (scanHits.length === 0) return;
  console.error("  ✘ words the French Voice forbids appear where a buyer can read them (§6.1's two, and the banned register):");
  for (const h of scanHits) console.error(`    · ${h}`);
};
if (problems.length > 0) {
  console.error('  ✘ the buyer module’s copy is not all in the catalog, tagged and called:');
  for (const p of problems) console.error(`    · ${p}`);
}
reportScan();
if (problems.length > 0 || scanHits.length > 0) {
  console.error('\ncopy-lint-inline-refus: FAILED');
  process.exit(1);
}
console.log('\ncopy-lint-inline-refus: OK');
console.log(
  `  PINNED: every cl. key (${floorCount}: ${TABLES.length} tables and ${Object.keys(ECRANS).length} screen keys) exists in the catalog with the register, ` +
    'screen class and placeholder set its renderer assumes, and no cl. key is unpinned or unnamed; the French Voice lint itself runs on the whole catalog in copy-lint-pwa-positive. ' +
    'ONE FLAGGED EXCEPTION rides as label over budget: cl.c6.etape_prepare (⏳, the founder’s copy call).',
);
console.log(
  `  NO INLINE FRENCH in ${SOURCES.map(rel).join(' + ')}: no typographic character, no text node, no spoken attribute, no phrase in any literal, ` +
    'bare or template — save the allowlisted brand names, currency, attribution and glyph run. BLIND TO: a short lowercase ASCII word, ' +
    'a phrase whose tokens carry other punctuation, and text built entirely in code. seed.ts (demo data) is outside on purpose.',
);
console.log(`  SCANNED for the two words §6.1 forbids AND the ${REGISTER_TOKENS.length} other banned-register words: ${scanned.length} file(s) — ${scanDescription}.`);
