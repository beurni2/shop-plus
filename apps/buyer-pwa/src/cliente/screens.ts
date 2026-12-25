/**
 * PWA CLIENTE — §4 écrans C1–C9, pixel-for-pixel to `docs/PWA Cliente -
 * Redesign.dc.html`. This module emits structure + copy only; θ lives in the
 * stylesheet (var(--vt-*) set by applyTheme on the container).
 *
 * Copy is the pixel source's, verbatim — typographic apostrophes (U+2019),
 * guillemets, the C4 en dash. Amounts pass through `fmtFCFA`/`groupFr` (the
 * byte-controlled NNBSP, one escaped constant) — never Intl, never a bare
 * « F ». Money is RENDER-ONLY: every fee/total/reconciliation figure is read
 * from the server-frozen ClienteQuote — no renderer ever adds two amounts.
 * Model-derived strings pass through `esc`. No purchase-side economics field
 * exists here — the §0 wall: the four banned buyer-facing terms grep to 0
 * across this module, sources included.
 *
 * CATALOGUE-CLIENTE-1 (AUDIT-SHOP-2 F-59 « M »): every sentence a buyer reads
 * here is a CATALOG KEY under `cl.` (apps/buyer-pwa/i18n/catalog.json, with a
 * register and a screen class the French Voice lint budgets) — this module
 * only NAMES keys through `t()`/`tf()`. The copy tables keep their shapes, so
 * their consumers and the gate's structural floor are unchanged; the gate
 * (`scripts/gates/copy-lint-inline-refus.mjs`) pins each table key's tags and
 * placeholders and trips on any French typed back inline. Brand names, the
 * currency, the map attribution and glyph runs stay inline: they are not copy.
 *
 * The photo placeholder draws the CANON SVG product glyph (vitrine set) — the
 * pixel prototype's emoji is forbidden by the no-emoji-in-chrome gate (the
 * achat precedent). Glyph color on the sable frame is undefined in the
 * handoff → ink, with the pixel drop-shadow (flagged §8-style).
 */

import { esc } from '../format';
import { t, tf } from '../i18n';
import { epingleSvg, fmtCoords, viseurSvg } from '../geo-carte';
import { filtrerQuartiers, QUARTIERS_OUAGADOUGOU } from './quartiers-ouagadougou';
import { productGlyph } from '../vitrine/icons';
import { lectureRetenue } from '../vitrine/video-scroll';
import { fmtFCFA, groupFr, NNBSP } from './money';
import {
  RECORDED_WAVE_SVG, VOICE_WAVE_HEIGHTS,
  iconBack, iconCheck, iconCheckSquare, iconChevron, iconClock, iconEye, iconFlag,
  iconKey, iconLock, iconLockDot, iconMic, iconMicOff, iconPhone, iconPlay,
  iconPlaySmall, iconScooter, iconShieldCheck, iconWhatsApp, iconWifiOff,
} from './icons';

/** The offered product (the signed page's `prixClient` is `priceFcfa`). */
export interface ClienteProduit {
  readonly shopName: string;
  readonly prenom: string;
  readonly slug: string;
  readonly productName: string;
  /** e.g. « TAILLE M » — absent on real products without a variant. */
  readonly variant?: string;
  /**
   * §6.2's inspection row for this product — one of the three MVP identifiers
   * (`fashion_bags_fabrics` · `shoes` · `sealed_beauty_cosmetics`).
   *
   * OPTIONAL, AND ABSENT ON EVERY PRODUCT TODAY: the service HAS a per-product
   * `category` (`CustomerProductView`) but that projection has no route and no
   * consumer, so nothing carries it to the buyer yet. Absent ⇒ the conservative
   * row (`inspectionPour`), which claims nothing category-specific. Journalled.
   */
  readonly category?: string;
  readonly zone: string;
  readonly priceFcfa: number;
  /** Bare display refs (canon `assetRefs`, v2.0.0); `[0]` is the hero. EMPTY is
   * the honest normal case → the woven « SANS PHOTO » frame, and the « photo
   * réelle » promise is NOT made (REAL-PRODUCT-RENDER-1). */
  readonly assetRefs: readonly string[];
  /**
   * VIDEO-PARTOUT (founder order 2026-08-03: the clip shows « on the buyer's
   * pwa as well ») — the ≤ 6 s clip's ABSOLUTE url, absolutized server-side
   * through the same base as `assetRefs`. Optional: most products have none.
   */
  readonly videoRef?: string;
  readonly voiceDuree?: string;
  /** Playable note url (ready notes only) — tap plays, never autoplay. */
  readonly voiceUrl?: string;
  /** CONTACT-WHATSAPP-1 — the reseller's wa.me-ready digits (server-vouched,
   * active account only). Absent = no contact row renders. */
  readonly whatsapp?: string;
  /** VERIFIEE-MERITEE-1 (canon 3.27.0 §4.1) — true only once Séra has delivered
   *  one of her sales. Absent = not earned or not known: C1 claims nothing. */
  readonly verifiee?: boolean;
  readonly inStock: boolean;
}

/**
 * WHAT ONE PAYMENT MODE'S SERVER QUOTE SAYS IS PAID **WHEN** — its own two
 * bytes, `amountPaidAtCheckout` and `amountDueAtDelivery`, carried verbatim
 * (SP3.3b1 · §6.1 · SP-I13 « Checkout MUST show exactly what is paid now vs due
 * at delivery »).
 *
 * CARRIED, NEVER DERIVED — and the claim is deliberately small. The screen used
 * to pick mode A's « paid now » as the total and mode B's as the delivery fee: a
 * client-side rule about what a payment mode MEANS. The cross-check in
 * `quote-model.ts` forces the two to be the same francs, so carrying them can
 * never make a different number appear and no test can show that it does. What
 * it changes is WHERE the figure comes from — the server's own field for the
 * mode she is looking at — and it deletes a rule this app had no business
 * holding. That is the whole of it.
 */
export interface ModeSplit {
  readonly paidNow: number;
  readonly dueAtDelivery: number;
}

/**
 * The §6.1 split for ONE delivery leg, per payment mode.
 *
 * `B` is ABSENT — not zero, not a dash — whenever the server did not price
 * pay-at-door for this basket. « Never print a figure for a mode the server did
 * not price »: an absent split is why the « Pas disponible pour cette
 * commande » block draws instead of a card, and it is unrepresentable as a
 * misleading 0.
 */
export interface LegSplits {
  readonly A: ModeSplit;
  readonly B?: ModeSplit | undefined;
}

/**
 * The SERVER-FROZEN quote (§3.2 · §0 « argent = render-only »). Composed once
 * by the seed layer (the contract-certified mock of the quote service — the
 * TOTAUX precedent), rendered as-is: no screen ever recomputes a total.
 *
 * `splitsToday`/`splitsTomorrow` are doubled for exactly the reason
 * `feeToday`/`feeTomorrow` are (see `quote-model.ts`): the canon prices ONE fee
 * per zone pair, so the real path fills both slots with the same server answer,
 * while the `?demo-cliente=` harness still drives two legs and each leg's mock
 * split must match the leg's mock fee.
 */
export interface ClienteQuote {
  readonly produitFcfa: number;
  readonly feeToday: number;
  readonly feeTomorrow: number;
  readonly totalToday: number;
  readonly totalTomorrow: number;
  readonly splitsToday: LegSplits;
  readonly splitsTomorrow: LegSplits;
}

export type Livraison = 'today' | 'tomorrow';
export type ModePaiement = 'A' | 'B';
export type VoiceEtat = 'idle' | 'recording' | 'recorded' | 'queued' | 'refused';
/**
 * SP4.2b — the door's states. `accepted` is « she said it's good and the
 * product charge is on its way to the operator »; `echec` is « the operator did
 * not take it ». Neither ever means paid — only the ORDER's `doorLeg` does.
 */
export type DoorEtat = 'inspecting' | 'accepted' | 'echec' | 'report';
/**
 * WHAT C6 IS ALLOWED TO SAY — and after SP3.3c, all five come from somewhere
 * real rather than from a clock.
 *
 *  · `confirmed`  — the ORDER's own state said `confirmed`, which only a signed
 *                   provider webhook validated to the franc can produce. This is
 *                   the ONLY value that may print « confirmé par l'opérateur ».
 *  · `attente`    — the order EXISTS on the service and the operator has not
 *                   answered yet. NOT « en attente du réseau »: her request
 *                   landed, so her network is not the story, and saying it was
 *                   would be the same lie the unreachable/unreadable split
 *                   exists to remove one screen earlier.
 *  · `echec`      — the order's state said `payment_failed`. Nothing was
 *                   collected; the retry is hers to make.
 *  · `pending`    — the request is QUEUED ON THIS PHONE and has not left it.
 *                   The offline-first state (Ten Laws #7: queued = pending,
 *                   never done). Kept distinct from `attente` because the two
 *                   need opposite sentences about whose problem this is.
 *  · `offline`    — she was offline when she tapped Payer.
 */
export type ConfirmEtat = 'confirmed' | 'attente' | 'echec' | 'pending' | 'offline';

/** Les 8 zones (§4 C3 — l'ensemble exact du pixel source). */
/**
 * QUARTIERS-OUAGA-1 (founder order 2026-08-22) — the eight hand-picked zones
 * are retired: the picker now carries the OFFICIAL répartition of Ouagadougou
 * (12 arrondissements, 55 secteurs — the founder’s 2026-08-28 répartition,
 * quartiers-ouagadougou.ts), with a filter on top because 101 chips need a
 * way in. No list can gate her: a quartier the doc does not know (villages
 * rattachés, new lotissements) is offered back as her own typed text.
 */
export const ZONES: readonly string[] = QUARTIERS_OUAGADOUGOU;

/** How many characters the wire accepts for a quartier (order-do's bound). */
const QUARTIER_MAX = 120;

/** The chip cloud alone — exported so the flow can patch it in place while
 *  she types (a full re-render would steal the filter field's focus). */
export function renderQuartierChips(zone: string | null, filtre: string): string {
  const texte = filtre.trim().slice(0, QUARTIER_MAX);
  const noms = filtrerQuartiers(texte);
  // REDESIGN-R4 B30 — each chip SAYS whether it is the one held (a pressed
  // look alone tells a screen reader nothing).
  const puce = (nom: string, classes: string, libelle: string): string =>
    `<button class="${classes}${zone === nom ? ' cl-chip-on' : ''}" data-action="zone" data-zone="${esc(nom)}" aria-pressed="${zone === nom ? 'true' : 'false'}">${libelle}</button>`;
  if (noms.length === 0 && texte !== '') {
    // HER word beats our list — never a dead end (the wire takes any
    // bounded string; the répertoire is comfort, not a gate). An earlier
    // choice stays visible beside the offer — a selection never looks lost
    // (the walk caught exactly that disappearance).
    const garde = zone !== null && zone !== texte ? puce(zone, 'cl-chip', esc(zone)) : '';
    return `${garde}${puce(texte, 'cl-chip cl-chip-libre', tf('cl.c3.zone_utiliser', { quartier: esc(texte) }))}`;
  }
  // The chosen quartier stays visible even when the filter no longer
  // matches it — a selection must never look lost.
  const choisi = zone !== null && !noms.includes(zone) ? puce(zone, 'cl-chip', esc(zone)) : '';
  return choisi + noms.map((z) => puce(z, 'cl-chip', esc(z))).join('');
}

/**
 * ═══ VRAI-SUIVI — C7/C9's COPY TABLE — its keys pinned by `copy-lint-inline-refus` ═══
 *
 * The tracking became REAL (founder, 2026-08-10): the six steps derive from the
 * order's own recorded facts, so every sentence here had to become one a fact
 * can keep. Three lies died in this table's making, named so they stay dead:
 *
 *  · « Vérifiée et scellée par Séra » CLAIMED THE SEAL FROM `readyAt`. That
 *    fact proves the SELLER says the parcel is ready — the custody seal is
 *    Séra's own act at pickup verification, a different fact this wire does not
 *    carry. The step now says what `readyAt` proves: prête chez la vendeuse.
 *    (Ten Laws #3 — the seal is sacred precisely because nobody claims it
 *    on someone else's behalf.)
 *  · « Nous vous prévenons à chaque étape » PROMISED A PUSH THAT DOES NOT
 *    EXIST. Nothing notifies anyone. What is true: she can come back to this
 *    page whenever she wants and it tells the truth when she does.
 *  · « Aïcha prépare votre colis » NAMED THE DEMO SELLER on every real order.
 *    The step speaks of « la vendeuse », which is true whoever she is.
 *
 * Absence of a fact = « pas encore », never done (Ten Laws #7). No field here
 * takes a placeholder: a tracking sentence carries no amount, and the order id
 * beside the title is a server byte the renderer appends — never interpolated.
 */
export const SUIVI = {
  etape1Titre: t('cl.suivi.etape1_titre'),
  etape1Corps: t('cl.suivi.etape1_corps'),
  etape2Titre: t('cl.suivi.etape2_titre'),
  etape2Corps: t('cl.suivi.etape2_corps'),
  etape3Titre: t('cl.suivi.etape3_titre'),
  etape3Corps: t('cl.suivi.etape3_corps'),
  etape4Titre: t('cl.suivi.etape4_titre'),
  etape4Corps: t('cl.suivi.etape4_corps'),
  etape5Titre: t('cl.suivi.etape5_titre'),
  etape5Corps: t('cl.suivi.etape5_corps'),
  etape6Titre: t('cl.suivi.etape6_titre'),
  etape6Corps: t('cl.suivi.etape6_corps'),
  /** The honest intro — she may leave; the page tells the truth on return. */
  intro: t('cl.suivi.intro'),
  /** The honest footnote — no GPS point exists and none is promised. */
  gps: t('cl.suivi.gps'),
  /** One more read, on her word, after the automatic checks stopped. */
  verifier: t('cl.suivi.verifier'),
  /** The last read did not arrive. Says nothing about the delivery. */
  horsPortee: t('cl.suivi.hors_portee'),
  /** Her code road on the tracking — open for the whole live delivery
   *  (CODE-VISIBLE, 2026-08-13: the arrival gate blocked her at the door). */
  voirCode: t('cl.suivi.voir_code'),
  /** livree — she dismisses the finished order and the phone forgets it. */
  terminee: t('cl.suivi.terminee'),
  /** The re-entry affordance on the shell — her way back to a live order. */
  reentree: t('cl.suivi.reentree'),
  /** C9 before the rider arrives — the code appears at arrival, per the
   *  founder's 2026-08-10 ruling, and never before. */
  c9Attente: t('cl.suivi.c9_attente'),
  /** C9 once the arrival fact exists but the code has not landed yet. */
  c9Arrivee: t('cl.suivi.c9_arrivee'),
  /** The demo C9's code is a demonstration, and says so. */
  codeDemo: t('cl.suivi.code_demo'),
  /* ── C10 « merci », the end of a delivery (founder, 2026-08-12) ───────── */
  /** The title. Warm and short — she has her parcel and is done reading. */
  merciTitre: t('cl.suivi.merci_titre'),
  /** WHAT HAPPENED, stated as fact, because a thank-you that does not say what
   *  it is thanking her for is decoration. */
  merciCorps: t('cl.suivi.merci_corps'),
  /** The reassurance she may need tomorrow: the proof is not lost with this
   *  screen — it stays with the order on the service. */
  merciPreuve: t('cl.suivi.merci_preuve'),
  /** The ONE action. It closes the order and gives the shop back. */
  merciFermer: t('cl.suivi.merci_fermer'),
} as const;

/** Les 6 étapes du suivi (§4 C7) — DERIVED from the linted SUIVI table, so the
 *  demo timeline and the real one can never say two different things. */
export const SUIVI_STEPS: ReadonlyArray<{ t: string; d: string }> = [
  { t: SUIVI.etape1Titre, d: SUIVI.etape1Corps },
  { t: SUIVI.etape2Titre, d: SUIVI.etape2Corps },
  { t: SUIVI.etape3Titre, d: SUIVI.etape3Corps },
  { t: SUIVI.etape4Titre, d: SUIVI.etape4Corps },
  { t: SUIVI.etape5Titre, d: SUIVI.etape5Corps },
  { t: SUIVI.etape6Titre, d: SUIVI.etape6Corps },
];

/** [DEMO] le libellé de l'étape suivante (index = step courant 1–4). */
export const SIM_LABELS: readonly string[] = ['', t('cl.demo.etape_preparee'), t('cl.demo.etape_prete'), t('cl.demo.etape_en_route'), t('cl.demo.etape_porte')];

/**
 * ═══ VRAI-SUIVI — WHICH STEP THE FACTS PROVE ═══
 *
 * The CURRENT step is the FURTHEST PROVEN FACT, checked from the end: `livree`
 * ⇒ 6, `arrivedAt` ⇒ 5, `departedAt` ⇒ 4, `readyAt` ⇒ 3, `acceptedAt` ⇒ 2 —
 * and an order with no marks at all stands at 1, because the one fact every
 * C7-real mount carries is the order's own existence (`POST /checkout/order`
 * answered 200, which is exactly what « Commande enregistrée — nous avons bien
 * reçu votre commande » claims and nothing more).
 *
 * ABSENCE = « pas encore », NEVER DONE — a missing `departedAt` under a
 * present `arrivedAt` still yields 5 (the furthest PROVEN fact), because the
 * later fact is proven and the earlier one's absence must not subtract from
 * it; but no absent fact ever ADVANCES anything. There is no clock in this
 * function and no branch that can invent progress.
 */
export interface MarquesSuivi {
  readonly acceptedAt?: string | undefined;
  readonly readyAt?: string | undefined;
  readonly departedAt?: string | undefined;
  readonly arrivedAt?: string | undefined;
  readonly livree?: boolean | undefined;
}

export function etapeDeSuivi(m: MarquesSuivi): number {
  if (m.livree === true) return 6;
  if (m.arrivedAt !== undefined) return 5;
  if (m.departedAt !== undefined) return 4;
  if (m.readyAt !== undefined) return 3;
  if (m.acceptedAt !== undefined) return 2;
  return 1;
}

/**
 * The REAL code, displayed the way the pixel design displays its demo one:
 * « 123 456 » — a plain space, because it is a code and not an amount. Any
 * shape the service sends that is not six digits passes through untouched:
 * reformatting an unknown code is inventing one.
 */
export function codeAffiche(code: string): string {
  return /^\d{6}$/.test(code) ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/** Les 3 motifs de signalement (§4 C8). */
/**
 * ═══════════════════════════════════════════════════════════════════════════
 * §6.2 — THE CATEGORY INSPECTION MATRIX, ON THE SCREEN WHERE SHE DECIDES
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Build-Spec §6.2 gives three MVP rows, and each one allows DIFFERENT checks at
 * the door, admits DIFFERENT valid rejections, and leaves DIFFERENT things at
 * her own risk. Until now C8 showed all three the same hardcoded lines — « le
 * bon article · la bonne taille · en bon état » — whatever she had bought.
 *
 * ═══ THE THIRD COLUMN IS THE ONE THAT PROTECTS HER, AND IT IS THE HARDEST ═══
 *
 * §6.2's « Buyer-risk (not valid) » names what a refusal will NOT be honoured
 * for: fit dissatisfaction on clothes, fit on shoes (« wearing = buyer risk »),
 * opening the inner seal on cosmetics. Telling her that AT THE DOOR, before she
 * decides, is the difference between a rule and a trap — and it is why every
 * row carries a `risque` line that the screen shows in the same breath as the
 * checklist. « Opened-then-refused … without seller fault → buyer-fault » is
 * the rule this sentence exists to keep out of her way.
 *
 * ═══ THE IDENTIFIERS ARE NOT INVENTED ═══
 *
 * They are the three already committed in `PAY_AT_DOOR_POLICY_DEFAULTS.
 * inspectableCategories` — themselves taken from §6.2's own rows. **The wider
 * category taxonomy is an open FOUNDER DECISION** (`category: z.ZodString` in
 * canon, « the category-floor taxonomy are FOUNDER DECISIONS »), so nothing
 * here invents a fourth name or a mapping from one.
 *
 * ELECTRONICS IS ABSENT BECAUSE §6.2 EXCLUDES IT FROM THE MVP — not overlooked.
 * An unknown or excluded category therefore gets `INSPECTION_PRUDENTE`, which
 * claims nothing category-specific. Fail-closed on a screen means promising
 * LESS, never guessing.
 */
export interface RangeeInspection {
  /** What she may check at the door, in her own words. */
  readonly verifier: readonly string[];
  /** What a refusal WILL be honoured for — §6.2's « valid rejection » column. */
  readonly motifs: readonly string[];
  /** What stays at her own risk — §6.2's « Buyer-risk (not valid) » column. */
  readonly risque: string;
}

/** The conservative row: no category known, or one §6.2 does not cover. */
export const INSPECTION_PRUDENTE: RangeeInspection = {
  verifier: [t('cl.inspection.prudente.verifier_1'), t('cl.inspection.prudente.verifier_2'), t('cl.inspection.prudente.verifier_3')],
  motifs: [t('cl.inspection.prudente.motifs_1'), t('cl.inspection.prudente.motifs_2'), t('cl.inspection.prudente.motifs_3')],
  risque: t('cl.inspection.prudente.risque'),
};

export const INSPECTION: Readonly<Record<string, RangeeInspection>> = {
  /** §6.2 row 1 — « visual: correct item, colour, size label, quantity,
   *  condition, missing parts » · rejection « wrong/mismatch/damage/short » ·
   *  buyer-risk « no try-on; fit dissatisfaction ». */
  fashion_bags_fabrics: {
    verifier: [

      t('cl.inspection.fashion_bags_fabrics.verifier_1'),

      t('cl.inspection.fashion_bags_fabrics.verifier_2'),

      t('cl.inspection.fashion_bags_fabrics.verifier_3'),

      t('cl.inspection.fashion_bags_fabrics.verifier_4'),

      t('cl.inspection.fashion_bags_fabrics.verifier_5'),

    ],
    motifs: [t('cl.inspection.fashion_bags_fabrics.motifs_1'), t('cl.inspection.fashion_bags_fabrics.motifs_2'), t('cl.inspection.fashion_bags_fabrics.motifs_3'), t('cl.inspection.fashion_bags_fabrics.motifs_4')],
    risque: t('cl.inspection.fashion_bags_fabrics.risque'),
  },
  /** §6.2 row 2 — « box-open, model, size label, pair, condition » ·
   *  rejection « wrong size-label/model/damage » · buyer-risk « fit (wearing =
   *  buyer risk) ». */
  shoes: {
    verifier: [

      t('cl.inspection.shoes.verifier_1'),

      t('cl.inspection.shoes.verifier_2'),

      t('cl.inspection.shoes.verifier_3'),

      t('cl.inspection.shoes.verifier_4'),

      t('cl.inspection.shoes.verifier_5'),

    ],
    motifs: [t('cl.inspection.shoes.motifs_1'), t('cl.inspection.shoes.motifs_2'), t('cl.inspection.shoes.motifs_3'), t('cl.inspection.shoes.motifs_4')],
    risque: t('cl.inspection.shoes.risque'),
  },
  /** §6.2 row 3 — « outer only; mfr seal intact; name, variant, quantity,
   *  expiry, damage » · rejection « broken seal/wrong variant/expired/damage » ·
   *  buyer-risk « opening the inner seal ». */
  sealed_beauty_cosmetics: {
    verifier: [

      t('cl.inspection.sealed_beauty_cosmetics.verifier_1'),

      t('cl.inspection.sealed_beauty_cosmetics.verifier_2'),

      t('cl.inspection.sealed_beauty_cosmetics.verifier_3'),

      t('cl.inspection.sealed_beauty_cosmetics.verifier_4'),

      t('cl.inspection.sealed_beauty_cosmetics.verifier_5'),

    ],
    motifs: [t('cl.inspection.sealed_beauty_cosmetics.motifs_1'), t('cl.inspection.sealed_beauty_cosmetics.motifs_2'), t('cl.inspection.sealed_beauty_cosmetics.motifs_3'), t('cl.inspection.sealed_beauty_cosmetics.motifs_4')],
    risque: t('cl.inspection.sealed_beauty_cosmetics.risque'),
  },
};

/**
 * THE ROW FOR THIS PRODUCT — §6.2's, or the conservative one.
 *
 * `undefined` (no category on the wire — which is every product today, see the
 * JOURNAL) lands on `INSPECTION_PRUDENTE` exactly as an unknown name does. One
 * branch, so « we do not know » and « we do not cover it » cannot drift apart.
 */
export function inspectionPour(category?: string): RangeeInspection {
  if (category === undefined) return INSPECTION_PRUDENTE;
  // ═══ `Object.hasOwn`, NOT `?? ` — AND THE DIFFERENCE WAS A STUCK BUYER ═══
  //
  // This read `INSPECTION[category] ?? INSPECTION_PRUDENTE`, which is safe for
  // every ORDINARY unknown name and wrong for five: `__proto__`, `constructor`,
  // `toString`, `valueOf`, `hasOwnProperty` all resolve on the prototype chain
  // of an object literal, so they are never nullish and `??` never fires.
  // `inspectionPour('constructor')` returned `Object`, and C8 then called
  // `.motifs.map` on it and THREW.
  //
  // The throw is what made it serious rather than ugly: the flow builds the
  // whole screen string BEFORE assigning `innerHTML`, so nothing replaces the
  // previous screen. A buyer at her door would tap « J'accepte » and watch the
  // screen not change — unable to accept, unable to report a problem, on a
  // product she has already paid the delivery on. Every later render throws too.
  //
  // The category is a FREE-TEXT field a supplier types (boutik validates only
  // non-emptiness), so this is reachable without anyone being hostile.
  // `Object.hasOwn` asks the only question that was ever meant: did WE put this
  // row in the table? Anything else — unknown, inherited, or adversarial — is
  // one branch, the conservative row. The same law this repo already applies to
  // command ids (« a commandId that names an Object.prototype member behaves
  // like any other »).
  return Object.hasOwn(INSPECTION, category) ? INSPECTION[category]! : INSPECTION_PRUDENTE;
}

/** The default refusal reasons — kept as the conservative row's, so any caller
 *  that has no category still offers something true. */
export const MOTIFS: readonly string[] = INSPECTION_PRUDENTE.motifs;

/** Le code de remise du prototype (§4 C9 — espace simple, ce n'est pas un montant). */
export const CODE_REMISE = '734 921';

/** « TAILLE M » → « M » (la ligne récap C5 et la checklist C8 du pixel source). */
export function varianteCourte(variant: string): string {
  return variant.replace(/^TAILLE\s+/i, '');
}

const fee = (q: ClienteQuote, d: Livraison): number => (d === 'tomorrow' ? q.feeTomorrow : q.feeToday);
const total = (q: ClienteQuote, d: Livraison): number => (d === 'tomorrow' ? q.totalTomorrow : q.totalToday);
/**
 * The SERVER'S OWN SPLIT for one mode on one leg — `undefined` for mode B
 * whenever the server did not price it. The caller must render nothing rather
 * than substitute a figure: that `undefined` is the whole of « never print a
 * figure for a mode the server did not price ».
 *
 * The overload says the asymmetry out loud in the type: mode A always has a
 * split (there is no bill without a full-prepay price), mode B may not. A
 * caller that forgets the second case does not compile.
 */
export function splitFor(q: ClienteQuote, d: Livraison, mode: 'A'): ModeSplit;
export function splitFor(q: ClienteQuote, d: Livraison, mode: ModePaiement): ModeSplit | undefined;
export function splitFor(q: ClienteQuote, d: Livraison, mode: ModePaiement): ModeSplit | undefined {
  const legs = d === 'tomorrow' ? q.splitsTomorrow : q.splitsToday;
  return mode === 'A' ? legs.A : legs.B;
}
/**
 * SP3.3b2 — `payezMaintenant` IS GONE, and with it the last place in this
 * module that applied the CLIENT'S OWN RULE about what a payment mode means
 * (« A pays the total, B pays the fee »).
 *
 * SP3.3b1 re-pointed C5's CTA, its operator screens and its two §6.1 lines at
 * the SERVER'S carried split (`splitFor`) and left exactly one caller behind:
 * C6, which states the CONFIRMED amount. C6 now reads the same split, so every
 * franc the buyer sees between choosing and confirming comes from one byte.
 *
 * WHY THE RULE HAD TO DIE RATHER THAN BE KEPT AS A CROSS-CHECK: `flow.ts`
 * called it as `fmtPayezMaintenant(q, delivery, state.pay ?? 'B')`. On any C6
 * mount where she had not chosen — a direct mount is the reachable one — that
 * `?? 'B'` INVENTED a mode and then stated its fee as a confirmed payment. A
 * fallback amount on a confirmation screen is not a smaller bug than a wrong
 * one: it says the operator confirmed a figure she never agreed to.
 */

/* ------------------------------------------------------------- chrome ---- */

function backBtn(action: string): string {
  return `<button class="cl-round-btn" data-action="${action}" aria-label="${t('cl.chrome.retour')}">${iconBack(17)}</button>`;
}

// R4-SUITE — each page's title is its one main heading (h1).
function stepHead(action: string, title: string, titreId?: string): string {
  return `<div class="cl-stephead">${backBtn(action)}<h1 class="cl-steptitle"${titreId !== undefined ? ` id="${titreId}"` : ''}>${title}</h1></div>`;
}

/**
 * R4-SUITE — the step's title with NO way back: while her request
 * is on its way (the hold, then the order), stepping back opened the other
 * mode and a second order beside the first. She leaves this screen only on
 * the service's answer.
 */
function stepHeadSansRetour(title: string): string {
  return `<div class="cl-stephead"><h1 class="cl-steptitle">${title}</h1></div>`;
}

/**
 * CHECKOUT-POLI-1 — the three-step rail (founder-approved canvas, 2026-09-02):
 * she always knows where she is. Colour is state, not decoration — θ = here,
 * green = done, sand = ahead. The labels never wrap (three short words at
 * 10px in thirds of the narrowest phone).
 */
const RAIL_ETAPES = [t('cl.chrome.rail_adresse'), t('cl.chrome.rail_livraison'), t('cl.chrome.rail_paiement')] as const;
function stepRail(etape: 1 | 2 | 3): string {
  const segs = RAIL_ETAPES.map(
    (_, i) => `<div class="cl-rail-seg${i + 1 < etape ? ' cl-rail-done' : i + 1 === etape ? ' cl-rail-on' : ''}"></div>`,
  ).join('');
  const labs = RAIL_ETAPES.map(
    (nom, i) => `<span${i + 1 < etape ? ' class="cl-rail-fait"' : i + 1 === etape ? ' class="cl-rail-ici"' : ''}>${nom}</span>`,
  ).join('');
  return `<div class="cl-rail">${segs}</div><div class="cl-rail-lab">${labs}</div>`;
}

export function renderOffline(): string {
  return `<div class="cl-offline" data-role="offline-banner">${iconWifiOff(14)}${t('cl.chrome.hors_ligne')}</div>`;
}

export function renderSkeleton(porte = false): string {
  // R4-SUITE — the price is asked after her address: the placeholder has the
  // shape of a step (title, two cards, the button), never the product page,
  // and says out loud what is happening.
  return [
    '<div class="cl-skel" data-screen="squelette" role="status" aria-busy="true">',
    `<p class="cl-skel-mot">${porte ? t('cl.squelette.porte') : t('cl.squelette.prix')}</p>`,
    '<div class="cl-skel-title" aria-hidden="true"></div><div class="cl-skel-carte" aria-hidden="true"></div><div class="cl-skel-carte" aria-hidden="true"></div><div class="cl-skel-cta" aria-hidden="true"></div>',
    '</div>',
  ].join('');
}

/* ----------------------------------------------------------------- C1 ---- */

/**
 * The place of the tall cut in the list Boutik+ sends (`wireAssetRefs`): the
 * square photo, THE SAME PICTURE CUT TALL, the proof, then the details. All
 * four roles are required there, so the second place is never another photo.
 */
const PLACE_COUPE_HAUTE = 1;

/**
 * THE PHOTOS SHE IS SHOWN: one picture listed twice told her « 4 photos » for
 * three, and turned the page onto the same picture. The founder ordered the
 * same rule for Boutik+'s own photos (2026-08-03: « there is 2 hero cards on
 * photos […] remove one »).
 */
function photosMontrees(m: ClienteProduit): readonly string[] {
  return m.assetRefs.filter((ref, i) => i !== PLACE_COUPE_HAUTE && ref !== '');
}

/** The hero image ref, or `undefined` when this product has none. */
function hero(m: ClienteProduit): string | undefined {
  const first = m.assetRefs[0];
  return first !== undefined && first !== '' ? first : undefined;
}

/**
 * The frame's two elements, ONE source of truth for the render and for the
 * flow's in-place swap (DIAPO-VIDEO-1: the show walks from the clip to the
 * photographs and back, replacing the element itself, never the screen).
 * The clip's markup is VIDEO-PARTOUT's, unchanged — see `photoFrame` for why
 * every attribute is there. `fondu` carries the slideshow's fade class, only
 * when there is a show to fade in.
 */
export function heroClip(clip: string, poster: string): string {
  // VITRINE-VRAIE-1 (AUDIT-3 B-14, verifier M1) — she asked for less (reduced
  // motion, data saver, 2G): the poster stands and no clip byte is fetched.
  // The element stays a <video> so the frame's swap and gallery keep their shape.
  if (lectureRetenue()) {
    return `<video class="cl-photo-img" data-role="video-hero" src="${esc(clip)}" poster="${esc(poster)}" muted playsinline loop preload="none"></video>`;
  }
  return `<video class="cl-photo-img" data-role="video-hero" src="${esc(clip)}" poster="${esc(poster)}" autoplay muted playsinline loop preload="metadata"></video>`;
}
export function heroPhoto(src: string, idx: number, fondu: boolean): string {
  return `<img class="cl-photo-img${fondu ? ' cl-diapo' : ''}" data-diapo="${idx}" src="${esc(src)}" alt="" decoding="async">`;
}

/**
 * C1's PHOTO FRAME — the FIFTH STATE (REAL-PRODUCT-RENDER-1, founder-deferred
 * from BUYER-REAL-HONESTY-1 because C1 carried the SAME seed dependency the
 * vitrine did: the frame drew a `VITRINE_SEED` glyph, which a real product does
 * not have).
 *
 * WITH a hero ref: the real photograph fills the frame, and « PHOTO RÉELLE DE
 * L'ARTICLE » + « Photo réelle de l'article » are TRUE — the promise is
 * kept, not made on credit.
 * WITHOUT one: the same woven, theme-derived ornament the tiles use, labelled
 * « SANS PHOTO », and the « photo réelle » sentence is NOT rendered. Promising a
 * real photo over an ornament was the lie this state removes; « sans photo »
 * describes what is true and promises nothing.
 */
function photoFrame(m: ClienteProduit, out: boolean, diapo = 0): string {
  const src = hero(m);
  const ticks =
    '<div class="cl-tick cl-tick-tl"></div><div class="cl-tick cl-tick-tr"></div><div class="cl-tick cl-tick-bl"></div><div class="cl-tick cl-tick-br"></div>';
  const veil = out ? `<div class="cl-photo-veil"><span class="cl-epuise-stamp">${t('cl.c1.epuise')}</span></div>` : '';
  if (src !== undefined) {
    // RESELLER-UX-2 item 4 (founder order — his own C1, his own lift): WITH a
    // photo the frame is a TAP TARGET onto the full gallery, because the wire
    // carries EVERY capture (hero + the proof shot) and only [0] rendered here.
    // The photo count rides the corner when there is more than one, so a second
    // photo is discoverable rather than secret. Sans photo: no affordance.
    const count = photosMontrees(m).length;
    // VIDEO-PARTOUT — a product with a clip plays it IN the frame, with the
    // photograph as poster so a slow connection still sees the product at once.
    //
    // `autoplay` IS LOAD-BEARING HERE, and its absence was a real founder-
    // reported bug (2026-08-03: « the video is not playing » on this screen).
    // The vitrine's clips are started by `mountVideoScroll`'s observer — but
    // that observer is mounted by the VITRINE flow only, and this is the
    // CLIENTE flow. With no autoplay and no observer the element rendered
    // perfectly and simply never played, showing its poster: the hero
    // photograph, visually identical to the old <img>. A silent no-op is the
    // worst kind of failure, and only a live device could show it.
    //
    // `muted` + `playsinline` are what make autoplay PERMITTED (iOS refuses
    // both unmuted and fullscreen-implying inline video). This page holds ONE
    // clip, above the fold, on the product the buyer chose to open — so it
    // plays on arrival rather than waiting for a scroll that may never come.
    // The `data-role` stays: if this screen ever mounts the observer, the
    // element is already a legitimate target.
    // The frame stays the SAME tap target onto the gallery — the clip does not
    // steal the photographs' affordance; « PHOTO RÉELLE » still describes them.
    // DIAPO-C1 (SP2.3) + DIAPO-VIDEO-1 — the frame shows the show's CURRENT
    // slide, in the gallery's own order (the clip first when there is one, then
    // every photograph): `diapo` is the flow's index into that list, clamped,
    // so a re-render (a toast, a chip) never snaps her back to slide one.
    // `data-diapo` is what the walk reads; the `cl-diapo` class is the WHOLE
    // motion — a short fade on each swap, and nothing when she prefers reduced
    // motion. The clip's markup keeps `loop`: the flow turns it off only while
    // the show is on (the show, not the loop, decides what follows the clip).
    // This render only obeys the index; the flow decides whether there is a show.
    const slides = galerieSlides(m);
    const idx = Math.min(Math.max(diapo, 0), Math.max(0, slides.length - 1));
    const slide = slides[idx] ?? { kind: 'photo' as const, src };
    const art = slide.kind === 'clip' ? heroClip(slide.src, src) : heroPhoto(slide.src, idx, slides.length > 1);
    return [
      `<div class="cl-photo" data-role="photo-reelle" data-action="photo-galerie" role="button" tabindex="0" aria-label="${t('cl.c1.voir_photos')}">`,
      art,
      ticks,
      `<div class="cl-photo-caps">${t('cl.c1.photo_reelle_caps')}</div>`,
      count > 1 ? `<div class="cl-photo-count">${tf('cl.c1.photos_compte', { n: String(count) })}</div>` : '',
      veil,
      '</div>',
    ].join('');
  }
  return [
    '<div class="cl-photo cl-photo-sansphoto" data-role="photo-sans">',
    '<div class="cl-weave"></div>',
    ticks,
    `<div class="cl-photo-caps">${t('cl.c1.sans_photo')}</div>`,
    veil,
    '</div>',
  ].join('');
}

export function renderC1(m: ClienteProduit, o: { epuise: boolean; sansVoix: boolean; diapo?: number }): string {
  const out = o.epuise;
  /**
   * CONTACT-WHATSAPP-1 (founder order 2026-08-23) — « on each product an
   * option where buyers can tap and send a private WhatsApp message or audio
   * to the reseller about that specific product ». An ANCHOR, not a button:
   * the OS hands the tap to WhatsApp with the product already named in the
   * draft, and message vs note vocale is WhatsApp's own mic — nothing here
   * records or relays anything. Absent number ⇒ no row at all (the honest
   * no-contact state); the row renders on an épuisé product too — « quand
   * est-ce qu'il revient ? » is exactly a WhatsApp question.
   */
  const waSujet = tf('cl.c1.wa_sujet', { prenom: m.prenom, article: `${m.productName}${m.variant ? ` — ${m.variant}` : ''}`, boutique: m.shopName });
  const waRow = m.whatsapp
    ? [
        `<a class="cl-wa" data-role="whatsapp" href="${esc(`https://wa.me/${m.whatsapp}?text=${encodeURIComponent(waSujet)}`)}" target="_blank" rel="noopener noreferrer">`,
        `<span class="cl-wa-ic">${iconWhatsApp(18, 1.7)}</span>`,
        `<span class="cl-wa-txt">${tf('cl.c1.wa_titre', { prenom: esc(m.prenom) })}<span class="cl-wa-sub">${t('cl.c1.wa_sous')}</span></span>`,
        `<span class="cl-wa-chev">${iconChevron(14)}</span>`,
        '</a>',
      ].join('')
    : '';
  // REDESIGN-R4 B08 — « no technical signature claim before launch gate »:
  // the price is labelled « PRIX » and nothing more; only the true épuisé
  // state wears a pill.
  const pbPill = out ? `<span class="cl-pb-pill">${t('cl.c1.epuise')}</span>` : '';
  const pbFoot = out
    ? t('cl.c1.achat_impossible')
    : t('cl.c1.livraison_a_part');
  const voix = !o.sansVoix && m.voiceDuree
    ? [
        '<div class="cl-voix" data-role="voix">',
        `<button class="cl-voix-play" data-action="voix-lire"${m.voiceUrl ? ` data-voix-url="${esc(m.voiceUrl)}"` : ''} aria-label="${VOIX.ecouterProduit}">${iconPlay(16)}</button>`,
        '<div class="cl-voix-col"><div class="cl-voix-top">',
        `<span class="cl-voix-title">${VOIX.titre}</span><span class="cl-voix-dur">${esc(m.voiceDuree)}</span>`,
        '</div><div class="cl-wave">',
        VOICE_WAVE_HEIGHTS.map((h) => `<span class="cl-wavebar" style="height:${h}px;"></span>`).join(''),
        '</div></div></div>',
      ].join('')
    : '';
  return [
    '<div class="cl-screen" data-screen="C1">',
    '<div class="cl-head">',
    `<div class="cl-avatar">${esc(m.prenom.charAt(0).toUpperCase())}</div>`,
    `<div class="cl-idcol"><div class="cl-shopname">${esc(m.shopName)}</div>`,
    `<div class="cl-verirow">${m.verifiee === true ? `<span class="cl-veri"><span class="cl-veri-txt">${t('cl.c1.vendeuse_verifiee')}</span><span class="cl-veri-check">${iconCheck(13, 2.6)}</span></span>` : ''}<button class="cl-voir" data-action="voir-boutique" data-slug="${esc(m.slug)}">${t('cl.c1.voir_boutique')}</button></div></div>`,
    `<button class="cl-shield" data-action="ouvrir-protections" aria-label="${t('cl.protections.titre')}">${iconShieldCheck(18, 1.9)}</button>`,
    '</div>',
    // On a laptop the photo stands on the left and the purchase facts beside it
    // (pack ch. 3); on a phone the two blocks simply follow each other.
    '<div class="cl-c1-media">',
    photoFrame(m, out, o.diapo ?? 0),
    `<div class="cl-caption-row">${hero(m) !== undefined ? `<span>${t('cl.c1.photo_reelle')}</span>` : '<span></span>'}<span class="cl-vendu">${tf('cl.c1.vendu_par', { boutique: esc(m.shopName) })}</span></div>`,
    '</div><div class="cl-c1-faits">',
    `<h1 class="cl-prodtitle">${esc(m.productName)}</h1>`,
    `<div class="cl-chiprow">${m.variant ? `<span class="cl-variant">${esc(m.variant)}</span>` : ''}<span class="cl-prod-zone">${esc(m.zone)}</span></div>`,
    // REDESIGN-R4 B08 content order: the photo, the price and what it does
    // not include, THEN her voice note, then the delivery and protection rows.
    `<div class="cl-pb${out ? ' cl-pb-epuise' : ''}" data-role="price-band">`,
    '<div class="cl-pb-fil"></div><div class="cl-pb-tex"></div><div class="cl-pb-inner">',
    `<div class="cl-pb-top"><span class="cl-pb-overline">${t('cl.c1.prix')}</span>${pbPill}</div>`,
    `<div class="cl-pb-amount"><span class="cl-pb-hero">${groupFr(m.priceFcfa)}</span><span class="cl-pb-suffix">${NNBSP}FCFA</span></div>`,
    `<div class="cl-pb-foot">${pbFoot}</div>`,
    '</div></div>',
    voix,
    '<div class="cl-trust">',
    `<div class="cl-trust-row"><span class="cl-trust-ic">${iconScooter(17, 1.8)}</span><span class="cl-trust-txt">${t('cl.c1.livre_par_sera')}</span></div>`,
    `<div class="cl-trust-row"><span class="cl-trust-ic">${iconShieldCheck(17, 1.8)}</span><span class="cl-trust-txt">${t('cl.c1.paiement_protege')}</span></div>`,
    `<button class="cl-trust-link" data-action="ouvrir-protections"><span class="cl-trust-ic">${iconLock(16, 1.9)}</span><span class="cl-trust-link-txt">${t('cl.protections.titre')}</span><span class="cl-trust-chev">${iconChevron(14)}</span></button>`,
    '</div>',
    waRow,
    out ? `<div class="cl-epuise-card">${t('cl.c1.epuise_carte')}</div>` : '',
    // REDESIGN-R4 B11 — an épuisé product never offers « Commander », not even
    // greyed: her boutique is the one act, and « Actualiser » reads the offer
    // again (stock may be back). Same boutique, never another seller's link.
    out
      ? `<button class="cl-cta cl-cta-c1" data-action="voir-boutique" data-slug="${esc(m.slug)}">${t('cl.c1.voir_la_boutique')}</button>` +
        `<button class="cl-conf-relance cl-c1-actualiser" data-action="actualiser-offre">${t('cl.c1.actualiser')}</button>`
      : `<button class="cl-cta cl-cta-c1" data-action="commander">${t('cl.c1.commander')}</button>`,
    `<div class="cl-footnote">${t('cl.chrome.numero_prive')}</div>`,
    '</div></div>',
  ].join('');
}

/* ----------------------------------------------------------------- C3 ---- */

/** GEO-ACHAT-1/2 — the position block's five faces: the quiet offer, the
 *  capture under way, the map asking her to confirm (GEO-ACHAT-2), the kept
 *  pin (with its way out), and the honest refusal that gates nothing. */
export type GeoEtat = 'repos' | 'encours' | 'carte' | 'faite' | 'refus';

/** The three things « Vérifier la livraison » waits for, in page order. */
export type ManqueC3 = 'quartier' | 'repere' | 'numero';

const MANQUE_C3: Record<ManqueC3, string> = {
  quartier: t('cl.c3.manque_quartier'),
  repere: t('cl.c3.manque_repere'),
  numero: t('cl.c3.manque_numero'),
};
/** The line under a field that is still missing — what it needs, in her words. */
function ligneManque(s: { readonly manque?: ManqueC3 | undefined }, champ: ManqueC3): string {
  return s.manque === champ ? `<div class="cl-champ-erreur" id="cl-c3-manque" data-role="c3-manque" role="alert">${MANQUE_C3[champ]}</div>` : '';
}
/** The field's description ids, with the missing line's when it stands. */
const decritPar = (s: { readonly manque?: ManqueC3 | undefined }, champ: ManqueC3, aide: string): string =>
  s.manque === champ ? `${aide} cl-c3-manque` : aide;

export interface C3State {
  readonly zone: string | null;
  /** What she typed in the quartier filter — UI state, never persisted. */
  readonly zoneFiltre: string;
  /** QUARTIER-CHOISI — CHANGER reopened the folded picker. UI state, like
   *  the filter: never persisted, false again the moment she picks. */
  readonly zoneEdition: boolean;
  readonly repere: string;
  /** BC-1b — her number, for the delivery and for nothing else. */
  readonly phone: string;
  readonly voice: VoiceEtat;
  readonly recTime: string;
  /** GEO-ACHAT-1 — the render never sees coordinates; only the face. ONE
   *  exception (GEO-ACHAT-2): the CANDIDATE's lat/lng below, because the map
   *  she is asked to confirm must be centred on the fix itself. */
  readonly geo: GeoEtat;
  /** GEO-ACHAT-2 — the unconfirmed fix the carte face shows. Present iff
   *  geo === 'carte'; never the kept pin, never persisted. */
  readonly carte: { readonly lat: number; readonly lng: number } | null;
  readonly canContinue: boolean;
  /** « Vérifier la livraison » was tapped too early: the first field still missing. */
  readonly manque?: ManqueC3 | undefined;
  /** REDESIGN-R4 B31 — what the PAGE shows of her voice note. The recorder
   *  itself lives in its sheet (`voice`/`recTime` above); while that sheet
   *  stands, the page keeps showing what she had before opening it, because
   *  nothing is hers until « Garder cette note privée ». Absent = `voice`. */
  readonly voixPage?: VoiceEtat | undefined;
  /** The kept note's length, for the page row. Absent = `recTime`. */
  readonly recTimePage?: string | undefined;
}

/**
 * REDESIGN-R4 B29 — the page's voice row. The recorder moved into its own
 * sheet (B31); the page offers it, shows a KEPT note in one calm row, or says
 * the microphone is not there. Recording never happens on the page itself.
 */
function renderVoixPage(s: C3State): string {
  const face = s.voixPage ?? s.voice;
  const duree = s.recTimePage ?? s.recTime;
  if (face === 'recorded' || face === 'queued') {
    // Her kept note: what it is, how long, and the one way to change it. The
    // replay lives in the sheet, where « Recommencer » sits beside it.
    return [
      // A group named by its title: the page has two « Changer », and each
      // says what it changes.
      `<div class="cl-voix-gardee" data-role="voice-gardee" data-etat="${face}" role="group" aria-labelledby="cl-c3-voix-gardee-t">`,
      `<span class="cl-ligne-ic cl-ligne-ic-voix">${iconMic(17)}</span>`,
      '<span class="cl-ligne-col">',
      `<span class="cl-ligne-t" id="cl-c3-voix-gardee-t">${t('cl.c3.voix_gardee_titre')}</span>`,
      `<span class="cl-ligne-s"><span class="cl-voix-gardee-duree">${esc(duree)}</span> · ${face === 'queued' ? t('cl.c3.voix_gardee') : t('cl.c3.voix_gardee_sous')}</span>`,
      // Under the words, not beside them: beside, the narrowest phone left
      // the title three lines tall.
      `<button class="cl-zone-changer" data-action="voix-ouvrir">${t('cl.c3.zone_changer')}</button>`,
      '</span>',
      '</div>',
    ].join('');
  }
  if (face === 'refused') {
    return `<div class="cl-voice-note cl-voice-refused" data-role="voice-refused">${iconMicOff(16)}${t('cl.c3.voix_refus')}</div>`;
  }
  // CHECKOUT-POLI-1 — a calm row, not a second button: terracotta chip
  // (the buyer's own colour — her voice), title, one warm line, chevron.
  return [
    '<button class="cl-ligne" data-action="voix-ouvrir">',
    `<span class="cl-ligne-ic cl-ligne-ic-voix">${iconMic(17)}</span>`,
    `<span class="cl-ligne-col"><span class="cl-ligne-t">${t('cl.c3.voix_titre')}</span><span class="cl-ligne-s">${t('cl.c3.voix_sous')}</span></span>`,
    `<span class="cl-ligne-chev">${iconChevron(16)}</span>`,
    '</button>',
  ].join('');
}

/** REDESIGN-R4 B31 — the recorder's faces, inside « Expliquer avec votre voix ». */
function renderVoiceBlock(s: C3State): string {
  switch (s.voice) {
    case 'idle':
      return [
        '<button class="cl-voix-enregistrer" data-action="voix-demarrer">',
        `<span class="cl-voix-enregistrer-ic">${iconMic(20)}</span>`,
        `<span>${t('cl.c3.voix_enregistrer')}</span>`,
        '</button>',
        `<div class="cl-rec-hint">${t('cl.c3.voix_conseil')}</div>`,
      ].join('');
    case 'recording':
      return [
        '<div class="cl-voice-rec" data-role="voice-recording">',
        '<span class="cl-rec-dot"></span>',
        `<span class="cl-rec-time" data-role="rec-time">${esc(s.recTime)}</span>`,
        `<button class="cl-rec-stop" data-action="voix-arreter">${t('cl.c3.voix_arreter')}</button>`,
        '</div>',
        `<div class="cl-rec-hint">${t('cl.c3.voix_conseil')}</div>`,
      ].join('');
    case 'recorded':
      // VOIX-ÉTAT-2 — the two nodes the player drives carry ROLE hooks, so the
      // handler finds them by intent rather than by a styling class that a
      // redesign could rename out from under it. The block is re-rendered on
      // every state change, so a stale « pause » cannot survive: the nodes it
      // touched are gone.
      return [
        '<div class="cl-voice-done" data-role="voice-recorded">',
        `<button class="cl-voice-done-play" data-role="note-play" data-action="voix-lire-note" aria-label="${VOIX.ecouter}">${iconPlaySmall(13, 14)}</button>`,
        `<span class="cl-voice-done-wave">${RECORDED_WAVE_SVG}</span>`,
        `<span class="cl-voice-done-time" data-role="note-time">${esc(s.recTime)}</span>`,
        `<button class="cl-refaire" data-action="voix-refaire">${t('cl.c3.voix_refaire')}</button>`,
        '</div>',
      ].join('');
    case 'queued':
      return [
        `<div class="cl-voice-note cl-voice-queued" data-role="voice-queued">${iconClock(16)}${t('cl.c3.voix_gardee')}</div>`,
        `<button class="cl-refaire cl-refaire-seul" data-action="voix-refaire">${t('cl.c3.voix_refaire')}</button>`,
      ].join('');
    case 'refused':
      return `<div class="cl-voice-note cl-voice-refused" data-role="voice-refused">${iconMicOff(16)}${t('cl.c3.voix_refus_feuille')}</div>`;
  }
}

/**
 * REDESIGN-R4 B31 — « Expliquer avec votre voix », a sheet over the page.
 * Nothing recorded here is hers until « Garder cette note privée »; « Annuler »
 * (and the scrim, Échap, the phone's Back) gives back exactly what she had.
 */
export function renderVoixFeuille(s: C3State): string {
  const garder = s.voice === 'recorded' || s.voice === 'queued';
  return [
    '<div class="cl-scrim cl-scrim-feuille" data-action="feuille-annuler">',
    '<div class="cl-sheet cl-feuille" role="dialog" aria-modal="true" aria-labelledby="cl-feuille-titre" data-role="feuille" data-feuille="voix" data-action="sheet-noop">',
    '<div class="cl-grabber"></div>',
    `<h2 class="cl-sheet-title" id="cl-feuille-titre" tabindex="-1">${t('cl.c3.voix_feuille_titre')}</h2>`,
    `<div class="cl-feuille-intro">${t('cl.c3.voix_feuille_intro')}</div>`,
    renderVoiceBlock(s),
    `<button class="cl-sheet-cta${garder ? '' : ' cl-cta-off'}" data-action="voix-garder"${garder ? '' : ' disabled'}>${t('cl.c3.voix_garder')}</button>`,
    `<button class="cl-feuille-annuler" data-action="feuille-annuler">${t('cl.c3.feuille_annuler')}</button>`,
    '</div></div>',
  ].join('');
}

/**
 * REDESIGN-R4 B30 — « Choisir votre quartier », a sheet over the page. The
 * chip she taps is a CANDIDATE (pressed, nothing else changes); only
 * « Confirmer ce quartier » makes it her quartier, and « Annuler » leaves the
 * page exactly as it was. Her own typed word stays offered (QUARTIERS-OUAGA-1).
 */
export function renderQuartierFeuille(o: { readonly candidat: string | null; readonly filtre: string }): string {
  const ok = o.candidat !== null;
  return [
    '<div class="cl-scrim cl-scrim-feuille" data-action="feuille-annuler">',
    '<div class="cl-sheet cl-feuille" role="dialog" aria-modal="true" aria-labelledby="cl-feuille-titre" data-role="feuille" data-feuille="quartier" data-action="sheet-noop">',
    '<div class="cl-grabber"></div>',
    `<h2 class="cl-sheet-title" id="cl-feuille-titre" tabindex="-1">${t('cl.c3.quartier_choisir')}</h2>`,
    `<label class="cl-champ-label" for="cl-quartier-filtre">${t('cl.c3.quartier_chercher')}</label>`,
    `<input class="cl-field" id="cl-quartier-filtre" data-role="quartier-filtre" value="${esc(o.filtre)}" autocomplete="off" enterkeyhint="search">`,
    `<div class="cl-chips cl-chips-quartiers cl-chips-feuille" data-role="quartier-chips">${renderQuartierChips(o.candidat, o.filtre)}</div>`,
    `<button class="cl-sheet-cta${ok ? '' : ' cl-cta-off'}" data-action="quartier-confirmer"${ok ? '' : ' disabled'}>${t('cl.c3.quartier_confirmer')}</button>`,
    `<button class="cl-feuille-annuler" data-action="feuille-annuler">${t('cl.c3.feuille_annuler')}</button>`,
    '</div></div>',
  ].join('');
}

/**
 * GEO-ACHAT-1 — HER POSITION, ONE OPTIONAL TAP (founder: « GO », 2026-08-28).
 * The pin helps the rider find the door; it is SUPPORTING EVIDENCE and never
 * proof (SE-I07) — the written quartier + repère stay the whole road, so the
 * refusal face gates nothing and apologises for nothing. The consent sentence
 * rides the kept face because that is the moment the sharing becomes real:
 * the pin goes to her livreur through the founder's dispatch read and
 * appears on no public page — the same law as her number.
 */
function renderGeoBlock(s: C3State): string {
  switch (s.geo) {
    case 'repos':
      // CHECKOUT-POLI-1 — same row anatomy as the voice offer; θ chip (the
      // position is an action she may take). The privacy clause rides the sub
      // so consent is stated where the offer is made.
      // TUILES-PRIVEES-1 (AUDIT-SHOP-2 F-24) — the clause tells the TRUTH: the
      // exact point goes only to her rider, and the map she moves is drawn
      // from OpenStreetMap tiles — since TUILES-PROXY (his choice of road)
      // asked of OUR Worker, which asks the host as itself: her phone never
      // speaks to the host, and neither her address nor her cookies reach it.
      // The sentence names the map's source because that stays true; the
      // privacy it implies is now true as well.
      return [
        '<button class="cl-ligne" data-action="geo-demander">',
        `<span class="cl-ligne-ic cl-ligne-ic-pos">${iconFlag(16)}</span>`,
        `<span class="cl-ligne-col"><span class="cl-ligne-t">${t('cl.c3.geo_titre')}</span><span class="cl-ligne-s">${t('cl.c3.geo_sous')}</span></span>`,
        `<span class="cl-ligne-chev">${iconChevron(16)}</span>`,
        '</button>',
      ].join('');
    case 'encours':
    // GEO-ACHAT-2 — while the carte overlay stands, the block behind it keeps
    // the searching face: the capture is not KEPT yet, and painting the kept
    // face under an unanswered question would be the consent law inverted.
    case 'carte':
      return `<div class="cl-geo-cours" data-role="geo-cours"><span class="cl-geo-dot"></span>${t('cl.c3.geo_recherche')}</div>`;
    case 'faite':
      return [
        '<div class="cl-geo-done" data-role="geo-done">',
        `<span class="cl-geo-done-ic">${iconCheck(15)}</span>`,
        `<span class="cl-geo-done-txt">${t('cl.c3.geo_faite')}</span>`,
        `<button class="cl-geo-retirer" data-action="geo-retirer">${t('cl.c3.geo_retirer')}</button>`,
        '</div>',
        // GEO-ACHAT-2 — what-happens-next, stated (founder: with a confirmed
        // position the number is the only requirement; quartier and repère
        // help the rider but gate nothing any more).
        `<div class="cl-geo-note cl-geo-allege" data-role="geo-allege">${t('cl.c3.geo_allege')}</div>`,
      ].join('');
    case 'refus':
      // REDESIGN-R4 B33 — the position did not come: say so, point at the
      // road that still works (her quartier and repère), and let her try
      // once more. Nothing here asks for a permission she has not given.
      return [
        '<div class="cl-geo-note cl-geo-refus" data-role="geo-refus">',
        `<span class="cl-geo-refus-col"><span class="cl-geo-refus-t">${t('cl.c3.geo_refus_titre')}</span><span>${t('cl.c3.geo_refus')}</span></span>`,
        `<button class="cl-geo-retirer" data-action="geo-demander">${t('cl.c3.geo_reessayer')}</button>`,
        '</div>',
      ].join('');
  }
}

/**
 * GEO-CARTE-PRO — THE MAP SHE MOVES (founder, 2026-08-31, with the
 * reference screen: « Make the webview look like this »). The face is now
 * the reference's own anatomy: the map FULL-BLEED with the pin held at the
 * centre, a floating close and one floating instruction (« Déplacez la
 * carte pour placer le point »), the recentre act, and a bottom sheet
 * carrying the live coordinates, her quartier, her repère, and ONE primary
 * « Confirmer ce lieu ». This supersedes the framed-card look of the
 * 2026-08-31 morning amendment — his later order, his screenshot.
 *
 *  · ONE static fix SEEDS the view (SE-I08); what moves after that is her
 *    HAND on the map, never a sensor. No watchPosition exists anywhere.
 *  · The tiles are OpenStreetMap's own, asked of OUR Worker for the area she
 *    is looking at (TUILES-PROXY, F-24 — her phone never speaks to the tile
 *    host), with the attribution spoken by us since the frame is ours
 *    (src/geo-carte.ts).
 *  · OFFLINE IS HONEST: no tiles is a calm ground — the pin, the
 *    coordinates and the confirm all still stand. Her position is the FIX,
 *    not the tiles.
 *  · The quartier and repère blocks are C3's OWN, moved into the sheet
 *    while the face stands (the face covers the screen, so each data-role
 *    exists exactly once and every standing handler keeps working).
 *  · Nothing is kept until « Confirmer ce lieu » — Annuler drops the
 *    candidate and the block returns to the quiet offer.
 */
export function renderGeoCarte(s: C3State, c: { lat: number; lng: number }): string {
  return [
    '<div class="cl-geo-carte" data-role="geo-carte">',
    '<div class="cl-geo-vue" data-role="geo-vue">',
    '<div class="cl-geo-tuiles" data-role="geo-tuiles"></div>',
    `<span class="cl-geo-epingle">${epingleSvg(40)}</span>`,
    '<div class="cl-geo-haut">',
    `<button class="cl-geo-flot" data-action="geo-carte-annuler" aria-label="${t('cl.c3.carte_annuler')}">×</button>`,
    `<div class="cl-geo-pill">${t('cl.c3.carte_consigne')}</div>`,
    '</div>',
    `<button class="cl-geo-flot cl-geo-recentrer" data-action="geo-recentrer" aria-label="${t('cl.c3.carte_recentrer')}">${viseurSvg(20)}</button>`,
    '<div class="cl-geo-attrib">© OpenStreetMap</div>',
    '</div>',
    '<div class="cl-geo-sheet">',
    '<div class="cl-geo-poignee"></div>',
    `<div class="cl-geo-coords"><span class="cl-geo-coords-ic">${epingleSvg(16)}</span><span data-role="geo-coords">${fmtCoords(c)}</span></div>`,
    renderAdresseBlocs(s),
    `<button class="cl-cta cl-geo-carte-ok" data-action="geo-confirmer">${t('cl.c3.carte_confirmer')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/** C3's quartier + repère — ONE rendering, placed in the body normally and
 *  inside the carte sheet while that face stands, so each role exists once.
 *
 *  QUARTIER-CHOISI (founder, 2026-08-31: « once the quartier has been
 *  selected make that section disappear and show only the quartier selected
 *  with the option change it again ») — a chosen quartier FOLDS the search
 *  field and the chip cloud away into one calm row: the name she picked and
 *  CHANGER, which reopens the picker with her chip still pressed. The row
 *  wears the kept-state anatomy her position row already taught her. */
function renderAdresseBlocs(s: C3State): string {
  const quartier = s.zone !== null && !s.zoneEdition
    ? [
        // CHECKOUT-POLI-1 — the kept row wears the confirmed colour: green
        // check chip, her quartier over its city, CHANGER as a θ-soft pill.
        // (Every quartier on the official list is Ouagadougou's — the sub
        // states the city, it never invents an address.)
        '<div class="cl-zone-choisie" data-role="zone-choisie">',
        `<span class="cl-zc-puce">${iconCheck(15, 2.6)}</span>`,
        `<span class="cl-zone-choisie-col"><span class="cl-zone-choisie-nom">${esc(s.zone)}</span><span class="cl-zone-choisie-ville">${t('cl.c3.ville')}</span></span>`,
        `<button class="cl-zone-changer" data-action="zone-changer">${t('cl.c3.zone_changer')}</button>`,
        '</div>',
      ].join('')
    : [
        `<input class="cl-field" data-role="quartier-filtre" aria-label="${t('cl.c3.quartier')}" value="${esc(s.zoneFiltre)}" placeholder="${t('cl.c3.quartier_chercher')}" autocomplete="off">`,
        `<div class="cl-chips cl-chips-quartiers" data-role="quartier-chips">${renderQuartierChips(s.zone, s.zoneFiltre)}</div>`,
      ].join('');
  return [
    `<div class="cl-overline">${t('cl.c3.quartier')}</div>`,
    quartier,
    `<div class="cl-overline">${t('cl.c3.repere')}</div>`,
    // REPERE-200-1 — the field stops where the rider's copy stops (200).
    `<input class="cl-field" data-role="repere" aria-label="${t('cl.c3.repere')}" value="${esc(s.repere)}" placeholder="${t('cl.c3.repere_exemple')}" maxlength="200">`,
  ].join('');
}

/**
 * REDESIGN-R4 B29 — « Où vous livrer ? »: three permanent labels, each with
 * its helper line, in the pack's order (quartier, repère, the two optional
 * aids, the number). The quartier is chosen in its own sheet (B30); once
 * chosen it folds into one calm row with « Changer » (QUARTIER-CHOISI).
 */
function renderAdresseChamps(s: C3State): string {
  // An empty name is no choice (the flow's own gate reads `!!zone` the same way).
  const choisi = s.zone !== null && s.zone !== '';
  const quartier = choisi
    ? [
        '<div class="cl-zone-choisie" data-role="zone-choisie" role="group" aria-labelledby="cl-c3-quartier-label">',
        `<span class="cl-zc-puce">${iconCheck(15, 2.6)}</span>`,
        `<span class="cl-zone-choisie-col"><span class="cl-zone-choisie-nom">${esc(s.zone)}</span><span class="cl-zone-choisie-ville">${t('cl.c3.ville')}</span></span>`,
        `<button class="cl-zone-changer" data-action="zone-changer">${t('cl.c3.zone_changer')}</button>`,
        '</div>',
      ].join('')
    : [
        `<button class="cl-field cl-field-choix" id="cl-c3-quartier" data-action="quartier-ouvrir" aria-haspopup="dialog" aria-describedby="${decritPar(s, 'quartier', 'cl-c3-quartier-aide')}">`,
        `<span class="cl-field-choix-txt">${t('cl.c3.quartier_choisir')}</span>`,
        `<span class="cl-ligne-chev">${iconChevron(16)}</span>`,
        '</button>',
      ].join('');
  return [
    `<label class="cl-champ-label" id="cl-c3-quartier-label" for="cl-c3-quartier">${t('cl.c3.quartier')}</label>`,
    quartier,
    // The helper explains the empty field; a chosen quartier needs none.
    choisi ? '' : `<div class="cl-champ-aide" id="cl-c3-quartier-aide">${t('cl.c3.quartier_aide')}</div>`,
    ligneManque(s, 'quartier'),
    `<label class="cl-champ-label" for="cl-c3-repere">${t('cl.c3.repere')}</label>`,
    // REPERE-200-1 — the field stops where the rider's copy stops (200).
    `<input class="cl-field" id="cl-c3-repere" data-role="repere" aria-describedby="${decritPar(s, 'repere', 'cl-c3-repere-aide')}"${s.manque === 'repere' ? ' aria-invalid="true"' : ''} value="${esc(s.repere)}" placeholder="${t('cl.c3.repere_exemple')}" maxlength="200">`,
    `<div class="cl-champ-aide" id="cl-c3-repere-aide">${t('cl.c3.repere_aide')}</div>`,
    ligneManque(s, 'repere'),
  ].join('');
}

export function renderC3(s: C3State): string {
  const carteFace = s.geo === 'carte' && s.carte !== null;
  return [
    '<div class="cl-screen cl-etape" data-screen="C3">',
    stepHead('retour-c1', t('cl.c3.titre')),
    stepRail(1),
    `<div class="cl-intro">${t('cl.c3.intro')}</div>`,
    carteFace ? '' : renderAdresseChamps(s),
    `<div class="cl-overline">${t('cl.c3.voix_overline')}</div>`,
    renderVoixPage(s),
    renderGeoBlock(s),
    /**
     * BC-1b — HER NUMBER, WITH ITS CAUSE STATED (founder-approved dispatch
     * contact). It sits AFTER the address block because it belongs to the
     * same question — « où livrer ? » — and BEFORE the privacy line, which
     * now covers it: the number goes to the delivery organiser and nowhere
     * else, never to the seller, never on any public page. That is what
     * keeps every « Votre numéro reste privé » in this app a true sentence.
     */
    `<label class="cl-champ-label" for="cl-c3-tel">${t('cl.c3.numero')}</label>`,
    `<input class="cl-field" id="cl-c3-tel" data-role="phone" aria-describedby="${decritPar(s, 'numero', 'cl-c3-tel-aide')}"${s.manque === 'numero' ? ' aria-invalid="true"' : ''} type="tel" inputmode="tel" autocomplete="tel" value="${esc(s.phone)}" placeholder="${t('cl.c3.numero_exemple')}">`,
    `<div class="cl-champ-aide" id="cl-c3-tel-aide">${t('cl.c3.numero_aide')}</div>`,
    ligneManque(s, 'numero'),
    `<div class="cl-privline">${iconLock(14)}${t('cl.c3.relais')}</div>`,
    // R4-SUITE — grey, never dead: `aria-disabled` keeps the tap, and the tap
    // names the first field still missing.
    `<button class="cl-cta cl-cta-c3${s.canContinue ? '' : ' cl-cta-off'}" data-action="continuer-c3"${s.canContinue ? '' : ' aria-disabled="true"'}>${t('cl.c3.verifier_livraison')}</button>`,
    // GEO-CARTE-PRO — the carte face is NOT rendered here: `.cl-screen`'s
    // entry animation animates a transform, which would capture the face's
    // position:fixed and pin it to the scrolled screen box (driven red on
    // the real build). The flow paints it as a TOP layer beside the galerie;
    // this render only VACATES the address blocks into it (above). The two
    // sheets (B30, B31) are top layers for the same reason.
    '</div>',
  ].join('');
}

/* ----------------------------------------------------------------- C4 ---- */

export interface C4State {
  readonly zone: string;
  readonly repereRecap: string;
  /** GEO-ACHAT-2 — she confirmed a GPS position and named no quartier: the
   *  récap says the truth (« VOTRE POSITION GPS ») instead of a fabricated
   *  zone. The coordinates themselves never reach this render. */
  readonly positionGps?: boolean | undefined;
  /** REDESIGN-R4 B34 — she kept a voice note. With no written repère, the
   *  review names the note instead of a repère she never typed. */
  readonly noteVocale?: boolean | undefined;
  /** LISTE-ADRESSE — the liste creator's first name. Present ⇒ the récap is
   *  the ONE sentence « Livré chez {nom}, à son adresse. » (founder's exact
   *  copy) with NO modifier — the address is not the friend's to see or
   *  change, and no fallback zone may ever paint on this road. */
  readonly livreChez?: string;
  readonly delivery: Livraison | null;
  /**
   * TRUE when the SERVER priced this delivery (SP3.2b). Canon prices ONE fee per
   * zone pair — `DeliveryFeeQuote{zoneFrom, zoneTo, fee, serviceable, version}`
   * carries no delivery-speed dimension — so there is nothing to choose between:
   * one line, no cards, no time-window promise, and the CTA live on arrival. A
   * second « demain, un peu moins chère » card at the same fee would be a tariff
   * nobody has promised and a delivery window nobody has committed to.
   *
   * ABSENT ⇒ the two-card render, byte-for-byte as it was, which is what the
   * `?demo-cliente=` harness still drives off the composed mock quote.
   */
  readonly ligneUnique?: boolean | undefined;
  /**
   * PAYER-TOUT-1 — the panier's récap: each article with its own product
   * price (read off ITS quote), and the delivery line counts the parcels —
   * one per article — at the service's summed fee.
   */
  readonly panier?: {
    readonly lignes: readonly { readonly nom: string; readonly produitFcfa: number }[];
    /** COLIS-FOURNISSEUR-1 — the deliveries the SERVICE counted (one per package). Absent ⇒ no number is named. */
    readonly livraisons?: number | undefined;
  } | undefined;
  /**
   * AUDIT-4 A-03 — the price the service just quoted is not the one her page
   * showed (she changed her price, or the supplier's moved, while the page was
   * open). Said here, in plain figures, before she chooses how to pay.
   */
  readonly prixChange?: { readonly avant: number; readonly maintenant: number } | undefined;
}

/** COLIS-FOURNISSEUR-1 — « 1 livraison » or « N livraisons », counted by the service. */
function livraisonsPanier(n: number): string {
  return n === 1 ? t('cl.panier.livraison_une') : tf('cl.panier.livraisons', { n: String(n) });
}

export function renderC4(q: ClienteQuote, s: C4State): string {
  const options: ReadonlyArray<{ k: Livraison; title: string; feeF: string; sub: string }> = [
    { k: 'today', title: t('cl.c4.demo_aujourdhui'), feeF: fmtFCFA(q.feeToday), sub: t('cl.c4.verifie_scelle') },
    { k: 'tomorrow', title: t('cl.c4.demo_demain'), feeF: fmtFCFA(q.feeTomorrow), sub: t('cl.c4.demo_demain_sous') },
  ];
  // The one server-priced line: her destination, Séra's fee, the custody
  // sentence. Not a button — there is no second thing to pick.
  const ligne = [
    // A PLAIN card, deliberately NOT `cl-opt-on`: the accent border and the
    // check mark mean « you chose this », and she chose nothing. It states a
    // fact. The one primary action on this screen stays the CTA.
    // CHECKOUT-POLI-1 — the fact is now the screen's hero: Séra's amber wash,
    // the golden scooter chip, the fee large in the deep amber, and the
    // ecosystem's badge language (vérifié · scellé · livré) as green proofs.
    '<div class="cl-opt cl-course" data-role="livraison-unique">',
    '<div class="cl-course-fil"></div>',
    '<div class="cl-course-corps">',
    `<div class="cl-opt-row"><span class="cl-course-ic">${iconScooter(20, 1.8)}</span><span class="cl-course-col"><span class="cl-opt-title">${s.panier?.livraisons !== undefined ? livraisonsPanier(s.panier.livraisons) : t('cl.c4.livraison_par_sera')}</span><span class="cl-opt-fee">${fmtFCFA(q.feeToday)}</span></span></div>`,
    `<div class="cl-opt-sub">${t('cl.c4.verifie_scelle')}</div>`,
    `<div class="cl-course-preuves"><span class="cl-preuve">${iconCheck(12, 3)}${t('cl.c4.preuve_verifie')}</span><span class="cl-preuve">${iconCheck(12, 3)}${t('cl.c4.preuve_scelle')}</span><span class="cl-preuve">${iconCheck(12, 3)}${t('cl.c4.preuve_livre')}</span></div>`,
    '</div>',
    '</div>',
  ].join('');
  const can = s.ligneUnique === true || s.delivery !== null;
  // REDESIGN-R4 B34 — the address she gave, read back as label/value rows,
  // with ONE precise way to change it. Nothing here is invented: the repère
  // row names her voice note when that is all she gave, and the GPS row
  // appears only when she confirmed a point on the map.
  const rangee = (libelle: string, valeur: string, role: string): string =>
    `<div class="cl-revue-ligne" data-role="${role}"><span class="cl-revue-l">${libelle}</span><span class="cl-revue-v">${valeur}</span></div>`;
  const repere = s.repereRecap !== ''
    ? esc(s.repereRecap)
    : s.noteVocale === true ? t('cl.c4.repere_note') : '';
  const revue = s.livreChez !== undefined
    ? [
        // LISTE-ADRESSE — one sentence, no modifier: the address is not the
        // friend's to see or change.
        '<div class="cl-recap" data-role="livre-chez-carte">',
        `<span class="cl-recap-flag">${iconFlag(18)}</span>`,
        `<div class="cl-recap-col" data-role="livre-chez"><div class="cl-recap-zone">${tf('cl.c4.livre_chez', { nom: `<v>${esc(s.livreChez)}</v>` })}</div></div>`,
        '</div>',
      ].join('')
    : [
        '<div class="cl-revue" data-role="recap-adresse">',
        s.positionGps === true && s.zone === ''
          // GEO-ACHAT-2 — the phone-only road: her position IS the
          // destination; a fabricated quartier here would be a lie on the
          // money path.
          ? rangee(t('cl.c4.ligne_position'), t('cl.c4.position_ajoutee'), 'recap-gps')
          : s.zone !== '' ? rangee(t('cl.c4.ligne_quartier'), esc(s.zone), 'recap-quartier') : '',
        repere !== '' ? rangee(t('cl.c4.ligne_repere'), repere, 'recap-repere') : '',
        s.positionGps === true && s.zone !== '' ? rangee(t('cl.c4.ligne_position'), t('cl.c4.position_ajoutee'), 'recap-gps') : '',
        '</div>',
      ].join('');
  return [
    '<div class="cl-screen cl-etape cl-etape-sera" data-screen="C4">',
    stepHead('retour-c3', t('cl.c4.titre')),
    stepRail(2),
    `<div class="cl-overline">${t('cl.c4.livree_a')}</div>`,
    revue,
    `<div class="cl-law">${t('cl.c4.loi')}</div>`,
    s.prixChange !== undefined
      ? `<div class="cl-prix-change" data-role="prix-change">${tf('cl.c4.prix_change', { maintenant: `<v>${fmtFCFA(s.prixChange.maintenant)}</v>`, avant: `<v>${fmtFCFA(s.prixChange.avant)}</v>` })}</div>`
      : '',
    s.panier !== undefined ? renderLignesPanier(s.panier.lignes) : '',
    s.ligneUnique === true ? ligne : options.map((o) => {
      const on = s.delivery === o.k;
      return [
        `<button class="cl-opt${on ? ' cl-opt-on' : ''}" data-action="choix-livraison" data-choix="${o.k}">`,
        on ? `<span class="cl-opt-mark">${iconCheck(14, 3)}</span>` : '',
        `<div class="cl-opt-row"><span class="cl-opt-title">${o.title}</span><span class="cl-opt-fee">${o.feeF}</span></div>`,
        `<div class="cl-opt-sub">${o.sub}</div>`,
        '</button>',
      ].join('');
    }).join(''),
    `<div class="cl-quote cl-quote-sera">${t('cl.c4.citation')}</div>`,
    `<button class="cl-cta cl-cta-step${can ? '' : ' cl-cta-off'}" data-action="continuer-c4"${can ? '' : ' disabled'}>${t('cl.c4.verifier_paiement')}</button>`,
    // The pack's order: her address, Séra, the fee, then « Modifier » — under
    // the one primary, as the secondary road (never on the friend's road).
    s.livreChez !== undefined ? '' : `<button class="cl-secondaire cl-secondaire-sous" data-action="retour-c3">${t('cl.c4.modifier')}</button>`,
    '</div>',
  ].join('');
}

/* --------------------------------------------------------------- REFUS ---- */

/**
 * THE HONEST REFUSAL SURFACE (SP3.2b · French Voice Standard §10.5).
 *
 * The service answers a NAME, never a wall: `listing_unknown`, `listing_not_live`,
 * `delivery_not_serviceable`, `attribution_missing`, `attribution_mismatch`,
 * `checkout_killed`, `expired`, `already_reserved`, `request_key_reused`,
 * `quote_not_issuable`, `stored_*`. This is where each name becomes one true
 * French sentence a buyer can act on.
 *
 * THE RULES THIS SURFACE KEEPS, and why each one is here:
 *   · ONE cause, ONE consequence, ONE action. « Le refus est aussi digne que
 *     l'achat » — the refusal path gets the same hierarchy as the purchase path,
 *     not an error wall with an OK button.
 *   · « Rien n'a été payé. » on every money refusal. That is the sentence that
 *     makes someone calmer, and it is TRUE at every point this surface is
 *     reachable: no leg exists until the provider confirms one (SP3.3).
 *   · NEVER « en attente », NEVER « c'est noté » here. A price we could not get
 *     is not a queued action; queued = pending, never done (Ten Laws #7), and
 *     nothing at all is queued on this screen.
 *   · An UNKNOWN name gets the generic sentence, never the raw name. A server
 *     word on a buyer's screen is a leak and an insult at the same time.
 *   · No blame, no « erreur », no code number, none of the administrative
 *     register the French Voice lint bans (the gate now scans this file for
 *     that list, comments included — so the words are not quoted here).
 */
interface RefusVue {
  readonly overline: string;
  readonly titre: string;
  readonly phrase: string;
  /**
   * `null` = NO primary action, deliberately. Used only where every in-app
   * action provably fails, so a button would be a false affordance; the
   * `stepHead` back arrow still means she is never trapped.
   */
  readonly action: string | null;
  readonly libelle: string;
}

const REFUS_GENERIQUE: RefusVue = {
  overline: t('cl.refus.generique.overline'),
  titre: t('cl.refus.generique.titre'),
  phrase: t('cl.refus.generique.phrase'),
  action: 'reessayer-prix',
  libelle: t('cl.refus.generique.libelle'),
};

const REFUS: Readonly<Record<string, RefusVue>> = {
  listing_unknown: {
    overline: t('cl.refus.listing_unknown.overline'),
    titre: t('cl.refus.listing_unknown.titre'),
    phrase: t('cl.refus.listing_unknown.phrase'),
    action: 'voir-boutique',
    libelle: t('cl.refus.listing_unknown.libelle'),
  },
  not_found: {
    overline: t('cl.refus.not_found.overline'),
    titre: t('cl.refus.not_found.titre'),
    phrase: t('cl.refus.not_found.phrase'),
    action: 'voir-boutique',
    libelle: t('cl.refus.not_found.libelle'),
  },
  listing_not_live: {
    overline: t('cl.refus.listing_not_live.overline'),
    titre: t('cl.refus.listing_not_live.titre'),
    phrase: t('cl.refus.listing_not_live.phrase'),
    action: 'voir-boutique',
    libelle: t('cl.refus.listing_not_live.libelle'),
  },
  out_of_stock: {
    overline: t('cl.refus.out_of_stock.overline'),
    titre: t('cl.refus.out_of_stock.titre'),
    phrase: t('cl.refus.out_of_stock.phrase'),
    action: 'voir-boutique',
    libelle: t('cl.refus.out_of_stock.libelle'),
  },
  // PRODUIT-REFUSÉ-1 (founder order 2026-09-17) — the producer refused the
  // product at the price ask (stock unconfirmed, offer expired, product
  // retired) or positively denies it: not « épuisé » (nobody took the last
  // one), not « inconnu » (her page was real). Same way out as épuisé: the
  // boutique, where the product is simply not on sale right now.
  product_unavailable: {
    overline: t('cl.refus.product_unavailable.overline'),
    titre: t('cl.refus.product_unavailable.titre'),
    phrase: t('cl.refus.product_unavailable.phrase'),
    action: 'voir-boutique',
    libelle: t('cl.refus.product_unavailable.libelle'),
  },
  delivery_not_serviceable: {
    overline: t('cl.refus.delivery_not_serviceable.overline'),
    titre: t('cl.refus.delivery_not_serviceable.titre'),
    phrase: t('cl.refus.delivery_not_serviceable.phrase'),
    action: 'retour-c3',
    libelle: t('cl.refus.delivery_not_serviceable.libelle'),
  },
  attribution_missing: {
    overline: t('cl.refus.attribution_missing.overline'),
    titre: t('cl.refus.attribution_missing.titre'),
    phrase: t('cl.refus.attribution_missing.phrase'),
    action: 'voir-boutique',
    libelle: t('cl.refus.attribution_missing.libelle'),
  },
  attribution_mismatch: {
    overline: t('cl.refus.attribution_mismatch.overline'),
    titre: t('cl.refus.attribution_mismatch.titre'),
    phrase: t('cl.refus.attribution_mismatch.phrase'),
    action: 'voir-boutique',
    libelle: t('cl.refus.attribution_mismatch.libelle'),
  },
  checkout_killed: {
    overline: t('cl.refus.checkout_killed.overline'),
    titre: t('cl.refus.checkout_killed.titre'),
    // The sentence and the button now say the SAME thing (verifier copy note):
    // « Revenez dans un moment » under a button labelled « Réessayer » told her
    // to do two different things at once.
    phrase: t('cl.refus.checkout_killed.phrase'),
    action: 'reessayer-prix',
    libelle: t('cl.refus.checkout_killed.libelle'),
  },
  expired: {
    overline: t('cl.refus.expired.overline'),
    titre: t('cl.refus.expired.titre'),
    phrase: t('cl.refus.expired.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.expired.libelle'),
  },
  already_reserved: {
    overline: t('cl.refus.already_reserved.overline'),
    titre: t('cl.refus.already_reserved.titre'),
    phrase: t('cl.refus.already_reserved.phrase'),
    action: 'reessayer-prix',
    libelle: t('cl.refus.already_reserved.libelle'),
  },
  unreachable: {
    overline: t('cl.refus.unreachable.overline'),
    titre: t('cl.refus.unreachable.titre'),
    phrase: t('cl.refus.unreachable.phrase'),
    action: 'reessayer-prix',
    libelle: t('cl.refus.unreachable.libelle'),
  },
  /**
   * ═══ THE REFUSALS WHOSE ONLY CURE IS A NEW KEY (verifier BLOCKER 6) ═══
   *
   * « Réessayez dans un instant » + « Réessayer » re-sends the IDENTICAL body
   * under the IDENTICAL stored request key. For these four names that is the
   * one thing guaranteed to fail forever — the verifier watched the same uuid
   * go out four times against a 409 `request_key_reused`. Telling someone to
   * retry into a wall we built is worse than saying nothing.
   *
   * They get the KEY-MINTING action instead (`prix-a-jour` → `forgetRequestKey`
   * → a new key on the wire), under a label that says what will happen.
   *
   * `amounts_disagree` is a fifth: the same key brings the same two stored
   * quotes back, so the same disagreement. The generic words, a new key.
   */
  request_key_reused: {
    overline: t('cl.refus.request_key_reused.overline'),
    titre: t('cl.refus.request_key_reused.titre'),
    phrase: t('cl.refus.request_key_reused.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.request_key_reused.libelle'),
  },
  bad_field: {
    overline: t('cl.refus.bad_field.overline'),
    titre: t('cl.refus.bad_field.titre'),
    phrase: t('cl.refus.bad_field.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.bad_field.libelle'),
  },
  malformed: {
    overline: t('cl.refus.malformed.overline'),
    titre: t('cl.refus.malformed.titre'),
    phrase: t('cl.refus.malformed.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.malformed.libelle'),
  },
  unknown_field: {
    overline: t('cl.refus.unknown_field.overline'),
    titre: t('cl.refus.unknown_field.titre'),
    phrase: t('cl.refus.unknown_field.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.unknown_field.libelle'),
  },
  amounts_disagree: { ...REFUS_GENERIQUE, action: 'prix-a-jour' },
  /**
   * No CSPRNG on this device — `mintUuid` found neither API.
   *
   * NO PRIMARY ACTION, on purpose (verifier ITEM 4). It used to offer
   * « Réessayer », which re-enters the same mint and refuses again,
   * deterministically — the verifier watched four identical refusals and zero
   * HTTP asks, the same false affordance the round-3 finding removed from the
   * other four names. The remedy is OUTSIDE this app and the sentence already
   * says so; every in-app button would be a lie about what tapping it does.
   * « Voir la boutique » was the other option and was rejected: browsing leads
   * to the same wall at the same mint, so it merely postpones the dead end.
   * The `stepHead` back arrow remains, so she is not trapped.
   */
  no_secure_random: {
    overline: t('cl.refus.no_secure_random.overline'),
    titre: t('cl.refus.no_secure_random.titre'),
    phrase: t('cl.refus.no_secure_random.phrase'),
    action: null,
    libelle: '',
  },
  /**
   * PAUSE-VENTE-1 (founder ruling 2026-09-17) — the founder paused the shop's
   * owner: she sells nothing until he reactivates her. Reached only from a
   * stale page (the boutique and the product link both draw the pause card
   * before any price is asked). NO PRIMARY ACTION, like `no_secure_random`:
   * every in-app road — a new price, her boutique — meets the same pause, so
   * a button would promise what tapping it cannot do. The sentence says when
   * to come back; the `stepHead` back arrow stands.
   */
  reseller_paused: {
    overline: t('cl.refus.reseller_paused.overline'),
    titre: t('cl.refus.reseller_paused.titre'),
    phrase: t('cl.refus.reseller_paused.phrase'),
    action: null,
    libelle: '',
  },
  /**
   * EN-LIGNE-1 (founder ruling 2026-10-02) — the shop is not en ligne: no quote
   * is minted for it. Reached only from a page opened before it closed (the
   * boutique and the product link both draw the closed card first). No action,
   * like the pause: every in-app road meets the same closed shop.
   */
  boutique_hors_ligne: {
    overline: t('cl.refus.boutique_hors_ligne.overline'),
    titre: t('cl.refus.boutique_hors_ligne.titre'),
    phrase: t('cl.refus.boutique_hors_ligne.phrase'),
    action: null,
    libelle: '',
  },
  /**
   * ═══ REFUS-NOMMÉS-1 (AUDIT-SHOP-2 F-53) — THE RESERVE AND ORDER ROADS ═══
   *
   * This table knew the QUOTE road's names and nothing past it: a hold that
   * ran out, a hold that vanished, a hold someone else has, a quote the
   * service no longer knows or cannot read back, a gift paid at the door, a
   * second address on a liste, and the buyer the door ladder turns away
   * (§6.3 — a road DESIGNED to end here) all read « Nous ne pouvons pas
   * afficher le prix » with a « Réessayer » that re-asked a price she already
   * had; for the two door refusals that button led back into the same wall.
   *
   * Two roads out, and each name takes the one that is true for it:
   *   · `prix-a-jour` — a NEW key, a NEW price: the hold is gone or is not
   *     hers, or the quote itself is; retrying the same key cannot succeed.
   *   · `payer-tout` — back to the payment choice with « Tout payer
   *     maintenant » already chosen: the only mode the service will take
   *     for a gift, or for a buyer the door ladder refuses. Her hold on the
   *     FULL quote is taken fresh when she pays.
   *   · NO action for `liste_contact_conflit` (verifier, handled once): its
   *     one reachable road is a stale fiche — the liste's address was stored
   *     after her page loaded, so the address form mounted and her contact
   *     rode the create. Every in-app button would re-send that contact into
   *     the same refusal; the true road is the liste's link, reopened, which
   *     loads the stored address and never mounts the form. The back arrow
   *     stands, as on `no_secure_random`.
   *
   * `charge_rejected` is deliberately absent: it never crosses as a refusal
   * name — a rejected charge comes back as an ORDER at `payment_failed`, and
   * the confirmation screen's own échec sentence speaks it.
   */
  reservation_expired: {
    overline: t('cl.refus.reservation_expired.overline'),
    titre: t('cl.refus.reservation_expired.titre'),
    phrase: t('cl.refus.reservation_expired.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.reservation_expired.libelle'),
  },
  quote_not_reserved: {
    overline: t('cl.refus.quote_not_reserved.overline'),
    titre: t('cl.refus.quote_not_reserved.titre'),
    phrase: t('cl.refus.quote_not_reserved.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.quote_not_reserved.libelle'),
  },
  reservation_held_by_another: {
    overline: t('cl.refus.reservation_held_by_another.overline'),
    titre: t('cl.refus.reservation_held_by_another.titre'),
    phrase: t('cl.refus.reservation_held_by_another.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.reservation_held_by_another.libelle'),
  },
  quote_unknown: {
    overline: t('cl.refus.quote_unknown.overline'),
    titre: t('cl.refus.quote_unknown.titre'),
    phrase: t('cl.refus.quote_unknown.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.quote_unknown.libelle'),
  },
  stored_quote_unreadable: {
    overline: t('cl.refus.stored_quote_unreadable.overline'),
    titre: t('cl.refus.stored_quote_unreadable.titre'),
    phrase: t('cl.refus.stored_quote_unreadable.phrase'),
    action: 'prix-a-jour',
    libelle: t('cl.refus.stored_quote_unreadable.libelle'),
  },
  liste_prepaiement_requis: {
    overline: t('cl.refus.liste_prepaiement_requis.overline'),
    titre: t('cl.refus.liste_prepaiement_requis.titre'),
    phrase: t('cl.refus.liste_prepaiement_requis.phrase'),
    action: 'payer-tout',
    libelle: t('cl.refus.liste_prepaiement_requis.libelle'),
  },
  liste_contact_conflit: {
    overline: t('cl.refus.liste_contact_conflit.overline'),
    titre: t('cl.refus.liste_contact_conflit.titre'),
    phrase: t('cl.refus.liste_contact_conflit.phrase'),
    action: null,
    libelle: '',
  },
  // VITRINE-VRAIE-1 (verifier m2) — the liste is another boutique's, or no
  // longer wishes for this article (read missed, or edited after the page
  // loaded). Every in-app retry re-sends the same liste: no action; the
  // sentence names the true road, the liste's own link.
  liste_hors_boutique: {
    overline: t('cl.refus.liste_hors_boutique.overline'),
    titre: t('cl.refus.liste_hors_boutique.titre'),
    phrase: t('cl.refus.liste_hors_boutique.phrase'),
    action: null,
    libelle: '',
  },
  // The wish was given by another friend while she looked or paid: no
  // retry can give it twice, so no action; her way on is the list's own
  // link, where she can choose another gift.
  liste_deja_offert: {
    overline: t('cl.refus.liste_deja_offert.overline'),
    titre: t('cl.refus.liste_deja_offert.titre'),
    phrase: t('cl.refus.liste_deja_offert.phrase'),
    action: null,
    libelle: '',
  },
  pay_at_door_not_eligible: {
    overline: t('cl.refus.pay_at_door_not_eligible.overline'),
    titre: t('cl.refus.pay_at_door_not_eligible.titre'),
    phrase: t('cl.refus.pay_at_door_not_eligible.phrase'),
    action: 'payer-tout',
    libelle: t('cl.refus.pay_at_door_not_eligible.libelle'),
  },
  // SP6 — the one refusal where money DID move: the provider collected a
  // payment that had failed, and it is being given back. So not « Rien n'a été
  // payé » but where her money goes, and that nothing more will be taken; no
  // pay action (paying again is exactly what the service refuses), the way
  // out is the boutique. Her refund card follows it from « Ma commande ».
  paiement_rembourse: {
    overline: t('cl.refus.paiement_rembourse.overline'),
    titre: t('cl.refus.paiement_rembourse.titre'),
    phrase: t('cl.refus.paiement_rembourse.phrase'),
    action: 'voir-boutique',
    libelle: t('cl.refus.paiement_rembourse.libelle'),
  },
};

/* ═══════════════════ COPY-LINT REGION · messages ═════════════════════════ */

/**
 * The short spoken messages the flow raises as toasts. They live here, beside
 * the refusal copy, as catalog keys the `copy-lint-inline-refus` gate pins — a
 * user-facing money sentence typed inline in `flow.ts` trips its tripwires.
 */
export const MESSAGES = {
  /** The price was re-asked automatically because the old one had run out. */
  prixRafraichiIdentique: t('cl.message.prix_rafraichi_identique'),
  /** While the new price is on its way. */
  prixEnCoursDeMiseAJour: t('cl.message.prix_en_cours_de_mise_ajour'),
  /**
   * THE PAYMENT SCREEN'S « Écouter la note » WOULD NOT PLAY (founder ruling
   * 2026-07-30). The note EXISTS — C5 renders no control otherwise — and this
   * browser refused to start it: an autoplay policy, a codec it cannot decode,
   * a media element the OS took away.
   *
   * IT SAYS ONLY WHAT IS TRUE, and in particular it is NOT C1's « (démo) »
   * toast. That fallback claims she heard a demonstration; here she heard
   * nothing, and a sentence about a demo on the screen where she commits her
   * money is the mock-impersonating-a-feature this project keeps out (Ten Laws
   * #5 · Execution Contract §3). No blame, no code, nothing about her network —
   * the note is on this page, so the network is not the story.
   */
  noteInjouable: t('cl.message.note_injouable'),
} as const;

/**
 * ═══ THE §6.1 TWO-OPTION CHECKOUT COPY (SP3.3b1) ═══
 *
 * `docs/Shop-Plus-Build-Spec.md` §6.1, VERBATIM. Not paraphrased, not
 * softened, not re-registered — the spec wrote these sentences and this table
 * names their catalog keys, whose register, class and placeholders the
 * `copy-lint-inline-refus` gate pins exactly as the refusal table's. They are `register: money`, `screenClass:
 * checkout` — the reading budget the i18n data says is « seeded to accept the
 * canonical Shop+ §6.1 checkout copy ».
 *
 * TWO DEPARTURES FROM THE MARKDOWN'S BYTES, both typographic, neither a
 * paraphrase: the module's apostrophe is U+2019 throughout (its header decrees
 * it), and the narrow no-break space before FCFA is the `\u202f` escape, never
 * a raw byte (`money.ts`'s décret; the source scan locks it).
 *
 * THE PLACEHOLDERS `{X}` `{Y}` `{D}` are the spec's own notation and are filled
 * with `groupFr(…)` of a SERVER byte at render time — never with anything this
 * app computed, and never with prose. The gate allows exactly these three and
 * fails on any other `{…}`: a money sentence assembled at runtime out of
 * unknown parts cannot be linted as the buyer reads it.
 *
 * THE TWO WORDS §6.1 FORBIDS BY NAME — the custody-of-funds pair, French and
 * English — appear nowhere here and nowhere else in this app. The gate scans
 * the whole buyer source for them, comments, class names and data attributes
 * included, which is why this comment names them by description and not by
 * spelling: a gate that its own subject can talk its way around is not a gate.
 */
export const PAIEMENT = {
  /** §6.1's first bold line — X is the chosen mode's `amountPaidAtCheckout`. */
  ligneMaintenant: t('cl.paiement.ligne_maintenant'),
  /** …and the second — Y is that same mode's `amountDueAtDelivery`. */
  ligneLivraison: t('cl.paiement.ligne_livraison'),
  /** Option A's label. « recommandé » IS the label, per §6.1. */
  titreA: t('cl.paiement.titre_a'),
  corpsA: t('cl.paiement.corps_a'),
  /** Option B's label — the spec's full name, so the unavailable block and the
   *  card call the same option the same thing. */
  titreB: t('cl.paiement.titre_b'),
  /**
   * OPTION B'S TAIL, HELD TOGETHER (round 5, founder reversal of « leave it »).
   *
   * Round 4 measured this title at 0.362 against the 0.35 orphan bar and left
   * it, calling the margin a founder decision. The founder reversed that, and
   * the reasoning belongs here rather than in a commit message:
   *   · IT IS NOT PASSING BECAUSE IT IS WELL SET. It clears the bar by 1.2% on
   *     the accident that « livraison » is nine letters long. A margin that thin
   *     means the next person to trip the guard is someone making a routine copy
   *     tweak, not the person who caused the defect — and that is how a guard
   *     dies: not by being deleted, but by being resented.
   *   · WHAT IT STRANDS IS THE OPTION'S IDENTITY WORD. The title broke as
   *     « Payer le produit à la / livraison », leaving the one word that says
   *     WHICH option this is alone on its own line.
   *   · THE ALTERNATIVE WAS AN EXEMPTION FOR TITLES, and that would have been
   *     the FOURTH narrowing of this sweep in a row (by selector, by state, by
   *     computed display). Each of the previous three hid a real defect.
   *
   * Same device as `rediteFin` and `cl-reconcile-promesse`, for the third time
   * on this screen: the tail is one no-wrap unit, so the break falls before it
   * and reads « Payer le produit / à la livraison ». It carries no amount, so it
   * cannot grow with the basket and cannot force a horizontal scroll. It is a
   * SUBSTRING of `titreB` — pinned as one by test, because a `.replace` that
   * stops matching is a silent no-op.
   */
  titreBFin: t('cl.paiement.titre_bfin'),
  corpsB: t('cl.paiement.corps_b'),
  /** The clause §6.1 sets in bold inside `corpsB`. Held apart so the emphasis
   *  is markup the renderer adds, and the copy stays copy. */
  corpsBAccent: t('cl.paiement.corps_baccent'),
  avertissementB: t('cl.paiement.avertissement_b'),
  /** The one-line replay before payment (§6.1), mode B — both legs are real. */
  redite: t('cl.paiement.redite'),
  /**
   * …and mode A's, which is THE SAME NORMATIVE SENTENCE.
   *
   * FOUNDER RULING (2026-07-30). This field used to read « … maintenant, et
   * rien à la livraison — d'accord ? ». It now uses §6.1's form in BOTH modes,
   * so « Tout payer maintenant » replays as « … et 0 FCFA à la livraison —
   * d'accord ? ». Recorded here as DECIDED, not assumed, with the reasoning:
   *   · §6.1 is NORMATIVE and gives ONE sentence, not two. Writing a second one
   *     is interpreting a money sentence, and that is not ours to do.
   *   · The mode A CARD already renders « À payer à la livraison : 0 FCFA », so
   *     the screen was taking both positions at once — a zero on the card and
   *     « rien » in the replay, a few lines apart.
   *   · A VISIBLE ZERO is what makes the two options comparable at a glance,
   *     and that comparison is the entire reason §6.1 puts both lines in front
   *     of her BEFORE she chooses.
   *
   * It stays its own field, byte-identical to `redite`, so both sentences a
   * buyer can read are catalog keys linted BY NAME and a deletion still fails
   * the gate's structural floor. The test pinning the two equal is what stops
   * one from being edited without the other.
   */
  rediteA: t('cl.paiement.redite_a'),
  /**
   * THE CLOSING CLAUSE, HELD TOGETHER (round 4, founder review).
   *
   * At 360px the replay wrapped « … à la livraison — » / « d'accord ? », leaving
   * the QUESTION SHE IS BEING ASKED alone on a third line at 28.6% of the block
   * — under the 0.35 orphan threshold this screen already enforces on the
   * honesty line, and §6.1 calls this « a one-line replay », not a three-line
   * one. Same cure as `cl-reconcile-promesse`: the tail is one no-wrap unit, so
   * the break falls BEFORE it and the sentence can only ever end on a full
   * line. It is a SUBSTRING of both replay fields, so one rule covers both
   * modes, and it never grows with the amount — the francs are all upstream of
   * it, which is why gluing here cannot overflow a 360px card.
   */
  rediteFin: t('cl.paiement.redite_fin'),
  /**
   * « ÉCOUTER LA NOTE » — THE RESELLER'S OWN RECORDED NOTE, ON THE PAYMENT
   * SCREEN (FOUNDER RULING 2026-07-30; the reversal it carries is recorded at
   * the C5 header).
   *
   * IT NAMES WHOSE VOICE IT IS, and that is the whole reason for this wording
   * rather than a bare « Écouter la note ». §6.1 also asks for a PER-OPTION
   * audio note — a recorded explanation of options A and B — which does not
   * exist and is not built. A label that did not say whose voice this is would
   * sit just above the payment options and read as that missing
   * explanation, which would be a promise this screen cannot keep. « de la
   * vendeuse » is the word this app already uses for her everywhere else
   * (« Vendeuse vérifiée », « Préparée par la vendeuse »).
   */
  ecouterNote: t('cl.paiement.ecouter_note'),
  /** The word §6.1 sets as option A's own label, held apart so the golden pill
   *  is markup the renderer adds (the `titreBFin` device): a SUBSTRING of
   *  `titreA`, pinned by test, because a `.replace` that stops matching is a
   *  silent no-op. */
  reco: t('cl.paiement.reco'),
} as const;

/**
 * ═══ C6'S POST-PAYMENT COPY (SP3.3c) — THE TWO STATES THAT USED NOT TO EXIST ═══
 *
 * Until this slice, C6 had one ending: 2 400 ms after she tapped Payer, a
 * `setTimeout` rendered « Paiement de 12 500 FCFA confirmé par l'opérateur. »
 * No operator had answered. No webhook had arrived. On the deployed preview —
 * which is built WITH a service base — that sentence sat in front of a REAL
 * reservation held on a REAL quote, and it was false every time.
 *
 * The confirmation now comes from the order's own state, and the states the
 * server can actually be in needed sentences. These are those sentences.
 *
 * ═══ WHY « attente » IS NOT « pending » ═══
 *
 * `pending` already exists and says « En attente du réseau. Votre commande est
 * gardée sur ce téléphone. » That is TRUE when the request never left. It is a
 * LIE when the service answered, holds her order, and is itself waiting on the
 * operator — she is told her phone is the problem while standing on full 4G.
 * It is the identical distinction the quote port draws between `unreachable`
 * and `unreadable`, one screen later and with more at stake.
 *
 * ═══ WHAT `echec` MAY NOT PROMISE ═══
 *
 * It does NOT say « rien ne vous a été prélevé ». `payment_failed` is reached
 * by the ordinary provider refusal AND by the `provider_amount_divergence`
 * fault, and `order-do.ts` says plainly of the latter that the provider may
 * have collected the amount it echoed. « Rien n'a été confirmé » is true on
 * every path here; « rien n'a été prélevé » is not, and the difference is a
 * buyer being told her money is safe when nobody knows that yet.
 *
 * Pinned by `copy-lint-inline-refus.mjs` exactly as `REFUS` and `PAIEMENT` are,
 * on the same structural floor: a DELETED key fails as loudly as a violated
 * sentence fails the catalog lint.
 */
/**
 * ═══ C3 — THE VOICE CONTROL'S OWN NAME (journalled debt, closed 2026-08-09) ═══
 *
 * The labels on the control that plays back the repère she just recorded. They
 * were INLINE `aria-label` attributes — user-facing by any honest reading, since
 * a screen reader speaks them and for a buyer who navigates that way they ARE
 * the control's name — and read by NO gate: `copy-lint` walks the i18n catalogs,
 * and this module's inline-copy gate did not know these two existed.
 *
 * They live here for the same reason `PAIEMENT.ecouterNote` does: THIS TABLE IS
 * WHAT THE GATE PINS. Naming a key in it makes it structurally required
 * (deleting one fails as loudly as violating one) and single-sourced
 * between the markup that renders it at rest and the handler that swaps it
 * during playback — which is also how the two can no longer drift apart.
 *
 * The full catalog migration Ten Laws #6 asks of the cliente module came with
 * CATALOGUE-CLIENTE-1; these were the two strings carried ahead of it.
 */
export const VOIX = {
  /** At rest: the control offers to play her note back. */
  ecouter: t('cl.voix.ecouter'),
  /** While it plays: what the next tap actually does. */
  pause: t('cl.voix.pause'),
  /**
   * NOTE-VOCALE (founder, 2026-08-14) — the C1 card title. It replaced
   * « La voix d’{prénom} », whose hardcoded elision broke on every
   * consonant-initial name (« La voix d’Maman ») — and it is the SAME word
   * Ma Vitrine already uses for the same object, so the reseller and her
   * buyer read one vocabulary.
   */
  titre: t('cl.voix.titre'),
  /** The C1 play control's at-rest announcement (same order, same reason). */
  ecouterProduit: t('cl.voix.ecouter_produit'),
} as const;

export const CONFIRMATION = {
  /** The order exists on the service; the operator has not answered. */
  attenteTitre: t('cl.confirmation.attente_titre'),
  attenteCorps: t('cl.confirmation.attente_corps'),
  attenteChip: t('cl.confirmation.attente_chip'),
  /** …and her way to ask again once the automatic checks have stopped. */
  attenteAction: t('cl.confirmation.attente_action'),
  /** REDESIGN-R4 B39 — the payment is on its way: she must not start another. */
  attenteUneFois: t('cl.confirmation.attente_une_fois'),
  /**
   * THE READ DID NOT REACH THE SERVICE (verifier BLOCKER 2).
   *
   * Without this line « Vérifier à nouveau » was a silent no-op on a dead
   * link: she tapped, eight reads failed at the transport, and the screen was
   * byte-identical before and after. The one action she had acknowledged
   * nothing.
   *
   * IT SAYS WHAT FAILED AND WHAT DID NOT. The READ failed; the ORDER did not —
   * it exists because the service answered 200 when it was created, and no
   * unreachable read can undo that. So this adds a fact and takes none away,
   * which is exactly the line between « we learned nothing » and « something
   * went wrong with your payment ».
   */
  attenteHorsPortee: t('cl.confirmation.attente_hors_portee'),
  /** The order's state came back `payment_failed`. No blame, no code, no wall. */
  echecTitre: t('cl.confirmation.echec_titre'),
  echecCorps: t('cl.confirmation.echec_corps'),
  echecAction: t('cl.confirmation.echec_action'),
  /**
   * SANDBOX-PAY-1 (founder, 2026-08-08, from a live buy): the waiting screen
   * named no order, so the one value that lets anyone act on the order — the
   * founder confirming it in the sandbox era, a buyer reading it to a person
   * who helps her later — existed only on the ops console. The ID ITSELF is
   * appended by the renderer from the server's own byte (the same rule as
   * PORTE.resteAPayer's figure) — never interpolated into this sentence.
   */
  reference: t('cl.confirmation.reference'),
  /**
   * VRAI-SUIVI — the third « what happens next » row. It read « Nous vous
   * prévenons à chaque étape » — a push notification this app does not send.
   * What is true, and now said: the tracking page exists and she follows the
   * steps there herself.
   */
  etapeSuivre: t('cl.confirmation.etape_suivre'),
} as const;

/**
 * ═══ LISTE-MERCI — « PRÉVENIR {nom} » (founder order, 2026-08-26) ═══
 *
 * The purchaser bought a wish off someone's liste and the payment is
 * provider-confirmed. The message leaves from THE PURCHASER'S OWN WhatsApp
 * (the wa.me law — no server sends messages until the founder opens a
 * Business API account), which is also the warmer message: it arrives from
 * a friend's number, not a robot's. `{prenom}`, `{article}` and `{lien}`
 * are filled by the flow at tap time; the creator's number never enters the
 * DOM — it stays in state and becomes the wa.me address only.
 */
export const MERCI = {
  titreAvant: t('cl.merci.titre_avant'),
  corps: t('cl.merci.corps'),
  prenomLabel: t('cl.merci.prenom_label'),
  prenomManque: t('cl.merci.prenom_manque'),
  action: t('cl.merci.action'),
  message: t('cl.merci.message'),
} as const;

/** The view a refusal name renders as — the generic one for every name this
 *  table does not know (`quote_not_issuable`, `stored_*`, and anything the
 *  service grows next). */
export function refusVue(reason: string): RefusVue {
  return REFUS[reason] ?? REFUS_GENERIQUE;
}

/**
 * PAYER-TOUT-1 — the refusals that mean « this ARTICLE cannot be bought now »:
 * in a panier they name it, and the way out is to take it off the panier and
 * pay the rest. Every other refusal keeps its own sentence.
 */
const REFUS_ARTICLE = new Set([
  'out_of_stock',
  'product_unavailable',
  'listing_unknown',
  'listing_not_live',
  'not_found',
  'already_reserved',
  'reservation_held_by_another',
  'attribution_locked_elsewhere',
]);

export function refusVuePanier(reason: string, article: string | undefined): RefusVue {
  if (article === undefined || !REFUS_ARTICLE.has(reason)) return refusVue(reason);
  return {
    overline: t('cl.panier.refus_overline'),
    titre: tf('cl.panier.refus_titre', { nom: `<v>${esc(article)}</v>` }),
    phrase: t('cl.panier.refus_phrase'),
    action: 'voir-boutique',
    libelle: t('cl.panier.refus_action'),
  };
}

/**
 * ECRANS-CLIENTE-1 — HER « PAYER » LEFT, AND NO READABLE ANSWER CAME BACK.
 * The order may exist and her phone may be asked to pay, so this card never
 * says « Rien n'a été payé » and offers no road back to a new price: one
 * action, the same attempt sent again. It never opens a second order: at
 * most a new attempt under the same leg key, which cannot collect twice.
 */
export function renderEnvoiCoupe(): string {
  return [
    '<div class="cl-screen" data-screen="ENVOI-COUPE">',
    '<div class="cl-sub">',
    `<div class="cl-sub-overline">${t('cl.envoi.overline')}</div>`,
    `<div class="cl-sub-title">${t('cl.envoi.titre')}</div>`,
    `<div class="cl-sub-body">${t('cl.envoi.phrase')}</div>`,
    '</div>',
    `<button class="cl-cta cl-cta-step" data-action="verifier-commande">${t('cl.envoi.verifier')}</button>`,
    '</div>',
  ].join('');
}

/**
 * ENVOIS-BORNES-1 — « Vérifier ma commande » after a reload, on its way. The
 * page holds no price then (her payment is the one it kept), so this is C5's
 * « envoi » face without the amount: never a figure the page cannot vouch for.
 */
export function renderEnvoiSansMontant(): string {
  return [
    '<div class="cl-screen" data-screen="C5" data-etat="envoi">',
    stepHeadSansRetour(t('cl.c5.titre')),
    '<div class="cl-sub">',
    `<div class="cl-sub-overline">${t('cl.c5.envoi_overline')}</div>`,
    `<div class="cl-sub-title">${t('cl.c5.envoi_titre')}</div>`,
    '<div class="cl-bar-track"><div class="cl-bar-fill"></div></div>',
    '</div></div>',
  ].join('');
}

/**
 * `apresRenvoi` — this refusal answers « Vérifier ma commande »: an earlier
 * attempt may have charged, so the card keeps its title and way on, and its
 * sentence says her money comes back instead of « Rien n'a été payé ».
 */
export function renderRefus(reason: string, article?: string, apresRenvoi = false): string {
  const v = refusVuePanier(reason, article);
  return [
    `<div class="cl-screen" data-screen="REFUS" data-motif="${esc(reason)}">`,
    stepHead('retour-c3', t('cl.refus.titre_ecran')),
    '<div class="cl-sub">',
    `<div class="cl-sub-overline">${v.overline}</div>`,
    `<div class="cl-sub-title">${v.titre}</div>`,
    `<div class="cl-sub-body">${apresRenvoi ? t('cl.envoi.refus_phrase') : v.phrase}</div>`,
    '</div>',
    v.action === null ? '' : `<button class="cl-cta cl-cta-step" data-action="${v.action}">${v.libelle}</button>`,
    '</div>',
  ].join('');
}

/* ----------------------------------------------------------------- C5 ---- */

export interface C5State {
  readonly delivery: Livraison;
  readonly pay: ModePaiement | null;
  readonly paying: 'idle' | 'submitting' | 'provider';
  readonly bInel: boolean;
  /** PORTE-NON-VERIFIEE-1 — mode B is off because its answer never came, not because the service refused it. */
  readonly bNonVerifie?: boolean | undefined;
  /** The price was asked again at « Payer » and her total moved (the server's two figures). */
  readonly totalChange?: { readonly avant: number; readonly maintenant: number } | undefined;
  /**
   * REDESIGN-R4 B37 — the panier paid at once: each article with its own
   * product price from its own quote, and the deliveries counted, exactly as
   * C4's récap reads them. No figure is made here.
   */
  readonly panier?: {
    readonly lignes: readonly { readonly nom: string; readonly produitFcfa: number }[];
    readonly livraisons?: number | undefined;
  } | undefined;
}

/**
 * ═══ « ÉCOUTER LA NOTE » ON THIS SCREEN — THE FOUR RULINGS ═══
 *
 * READ THIS BEFORE CHANGING ANYTHING HERE: the RESELLER'S OWN recorded note and
 * §6.1's PER-OPTION EXPLANATION are two different things, and taking one ruling
 * about one of them as a ruling about the other is what produced the churn
 * below.
 *
 * All four states are recorded because a reader who sees only the last one
 * cannot tell a settled decision from an unexamined default. His words:
 *
 *   · 2026-07-22 — REMOVED by founder override of HANDOFF §2/acceptance 4.
 *     Listening lives on the C1 player.
 *   · 2026-07-30 — REINSTATED: « I did not mean to remove the Écouter la note,
 *     reimplement it correctly so if a reseller adds a note the buyer will be
 *     able to listen it. »
 *   · 2026-07-30 — REMOVED AGAIN: « for ecouter notes on price leave removed do
 *     not change it. »
 *   · 2026-07-30 — RESTORED, and THIS IS THE OPERATIVE ONE. The founder
 *     clarified that the third ruling was aimed at §6.1's PER-OPTION
 *     EXPLANATION, not at the reseller's note: « i meant the per option
 *     explanation should stay unbuilt. »
 *
 * WHAT IT IS: the RESELLER'S OWN recorded note, played through the C1 player —
 * one audio element, one play call (`flow.ts` `jouerLaNote`). Never a second
 * audio implementation.
 *
 * WHEN IT APPEARS: exactly when `voiceUrl` exists, and never otherwise. No
 * note ⇒ NO control — not disabled, not greyed, not a toast. A control that
 * plays nothing is a promise this screen cannot keep, and this is the screen
 * where she decides to part with money. On the REAL path that is the common
 * case today: `profile.ts`'s real adapter returns no notes at all
 * (BUYER-REAL-HONESTY-1), and `clienteProduitReel` fills `voiceUrl` only from a
 * note that is `ready` AND has a url — so the honest outcome is no control.
 *
 * AND C1'S DEMO FALLBACK MUST NOT REACH HERE. C1 answers a missing url with a
 * « (démo) » toast; on this screen there is no missing-url branch to answer,
 * because there is no button without a url. The play FAILURE is handled by
 * `MESSAGES.noteInjouable`, which claims nothing about what she would have
 * heard (Ten Laws #5, Execution Contract §3).
 *
 * WHAT THIS IS *NOT*: §6.1's PER-OPTION AUDIO NOTE — a recorded explanation of
 * payment options A and B. That is platform copy read aloud, it needs the
 * founder's own two recordings, and it STAYS UNBUILT AND FLAGGED. A player
 * wired to a generated tone would be a mock impersonating a voice on the money
 * screen; absent and journalled beats present and untrue. The label says whose
 * voice this is precisely so the two can never be confused.
 *
 * THE HARNESS GAP, NAMED: under `?demo-cliente=` the seed's `voiceUrl` is
 * `DEMO_VOICE_URL`, a synthetic TONE flagged STOREFRONT-MEDIA-BACKING — the
 * same asset C1's player has always used there. The demo therefore plays a tone
 * where production will play a voice, and that is never evidence that recorded
 * voice works.
 */

/**
 * FILL §6.1's placeholders with SERVER BYTES.
 *
 * `groupFr` — never a second amount, never a sum: the copy carries the
 * NNBSP-FCFA suffix itself, and every value handed in here is one field of one
 * server quote. There is no `+` on this path and there must never be: « total =
 * X+Y » in §6.1 describes what the server's numbers mean, not an instruction to
 * add them, and the total the buyer reads is `buyerTotal`.
 */
function fillMontants(copy: string, montants: Readonly<Record<string, number>>): string {
  let out = copy;
  for (const [token, value] of Object.entries(montants)) out = out.split(`{${token}}`).join(groupFr(value));
  return out;
}

/** R4 sizes — the empty break-point marker: no character, only a place where big text may break. */
const MARQUE_NB = '<span class="cl-nb"></span>';

/**
 * R4 sizes (200 % text) — a weld that gives way only when it must.
 *
 * The no-break spaces in these sentences stop a lone word or a lone amount
 * from being stranded on a phone at its normal text size, and they still do.
 * Under very large text the welded run itself can be wider than the screen
 * (« maintenant : 11 500 FCFA » ran past the edge of a 360 px phone). So each
 * weld carries an empty marker that the big-text rule alone turns into a break
 * point (styles.ts, « cl-ecran »). No character is added: what she reads, and
 * what every test reads, is the same text. The no-break space before « : »,
 * « ; », « ! », « ? », « » » and after « « » is French typography, never a
 * weld, and is left alone.
 */
function soudures(html: string): string {
  return html.replace(/([^\u00ab])\u00a0(?![:;!?\u00bb])/g, '$1\u00a0' + MARQUE_NB);
}

/**
 * R4 sizes — an amount's « FCFA » may go under its figure, in big-text mode
 * only (the same marker as above), rather than run past the screen; the
 * figure itself never splits. The marker sits BEFORE the narrow space, so
 * « FCFA » keeps its U+202F in the markup too and the amount's text is unchanged.
 */
function uniteSecable(montant: string): string {
  return montant.replace(NNBSP + 'FCFA', `${MARQUE_NB}${NNBSP}FCFA`);
}

/**
 * OPTION B'S TITLE, with its tail as one no-wrap unit (see `PAIEMENT.titreBFin`).
 *
 * BOTH places that name option B read this: the payable card and the « Pas
 * disponible pour cette commande » head. One string, one rule, both sites — the
 * same reason `rediteFin` is a substring of both replay fields. The rendered
 * TEXT is byte-identical to `PAIEMENT.titreB`; only the break point changes.
 */
const TITRE_B = PAIEMENT.titreB.replace(
  PAIEMENT.titreBFin,
  `<span class="cl-titre-fin">${PAIEMENT.titreBFin}</span>`,
);

/**
 * OPTION A'S TITLE with « recommandé » as the golden pill (CHECKOUT-POLI-1).
 * Same device as TITRE_B: the rendered TEXT is byte-identical to
 * `PAIEMENT.titreA` — §6.1's label, dash included — only markup is added. The
 * pill's uppercase is a CSS transform; the byte under it stays the spec's
 * lowercase word, so `visible()`-style reads and the copy gate see §6.1
 * exactly. Pinned by the glued-tail test in cliente-paiement-61 (substring in
 * titreA + pill present in the markup): a `.replace` that stops matching is a
 * silent no-op.
 */
const TITRE_A = PAIEMENT.titreA.replace(` — ${PAIEMENT.reco}`, ` — <span class="cl-reco">${PAIEMENT.reco}</span>`);

/** §6.1's two bold lines for ONE mode, from that mode's own server split.
 *  Their ids let the option's radio be DESCRIBED by its two amounts. */
function lignesSplit(split: ModeSplit, mode: ModePaiement): string {
  return [
    `<div class="cl-payline" data-role="payline-maintenant" id="cl-mode-${mode}-maintenant">${soudures(fillMontants(PAIEMENT.ligneMaintenant, { X: split.paidNow }))}</div>`,
    `<div class="cl-payline" data-role="payline-livraison" id="cl-mode-${mode}-livraison">${fillMontants(PAIEMENT.ligneLivraison, { Y: split.dueAtDelivery })}</div>`,
  ].join('');
}

export function renderC5(m: ClienteProduit, q: ClienteQuote, s: C5State): string {
  const feeStr = fmtFCFA(fee(q, s.delivery));
  const totalStr = fmtFCFA(total(q, s.delivery));
  const produitStr = fmtFCFA(q.produitFcfa);
  /**
   * THE HONESTY LINE, IN TWO UNBREAKABLE HALVES (SP3.3b1, founder finding).
   *
   * At 360px the sentence needs 422px and the column is 273px, so it MUST wrap.
   * Wrapping it as one run left « sa place. » stranded alone on the second
   * line — the screen's own promise, rendered as a layout accident. The promise
   * clause is therefore its own element and its own no-wrap unit: the break can
   * only ever fall AT the em dash, so the identity reads on one line and the
   * promise on the next, on every engine, with no modern-CSS dependency (Ten
   * Laws #7 — the oldest WebView gets the same result as Chromium).
   *
   * The rendered TEXT is byte-identical to before: the tests below and the e2e
   * read it through `textContent`, which is what the buyer reads.
   */
  const reconcileIdentite = `${groupFr(total(q, s.delivery))} = ${groupFr(q.produitFcfa)} + ${groupFr(fee(q, s.delivery))} — `;
  const reconcile = `${reconcileIdentite}<span class="cl-reconcile-promesse">${t('cl.c5.reconcile_promesse')}</span>`;
  // ANTI-ORPHAN (CI-caught 2026-07-30, latent since §6.1): « Robe brodée
  // bogolan · M » wraps here, and with a NARROWER face than Instrument Sans —
  // any phone whose fallback wins the font-display:optional race — the line
  // broke at the spaces around « · » and left the variant ALONE on line two
  // (8 % of the block). The separator's two spaces become non-breaking, so the
  // variant always travels with the word before it. The rendered TEXT is
  // unchanged; only where the browser may break is. `overflow-wrap: anywhere`
  // stays the safety valve, so a truly narrow box still breaks rather than
  // overflows.
  const ligneProduit = `${esc(m.productName)}${m.variant ? `&nbsp;·&nbsp;${esc(varianteCourte(m.variant))}` : ''}`;

  /**
   * HER VOICE, WHEN THERE IS ONE (founder ruling 2026-07-30 — see the header).
   *
   * THE CONDITION IS THE FEATURE: a url, or nothing at all. There is no empty
   * state, no disabled twin and no explanatory line, because every one of those
   * would be this screen mentioning a note that does not exist.
   *
   * WHERE IT SITS, AND WHY (5-second test). Below the bill and its honesty
   * line — which is where the ARTICLE is named and priced — and ABOVE the
   * payment options' radio group, outside it entirely.
   * Read top to bottom the screen says: what you are buying · her words about
   * it · how to pay. Put inside or beside an option card it would read as the
   * per-option explanation §6.1 asks for and this app does not have.
   *
   * IT WHISPERS. One primary action per screen (§5): the CTA is the only thing
   * on this screen that looks like a button. This is a small underlined link
   * with the play glyph, icon paired with text.
   *
   * ITS OWN ACTION NAME, not C1's. `voix-lire` carries C1's « (démo) » toast
   * fallback; naming this handler separately is what keeps that fallback off
   * the money screen structurally rather than by care.
   */
  const ecouterNote =
    m.voiceUrl === undefined || m.voiceUrl === ''
      ? ''
      // VOIX-ÉTAT-2 — the clock node. It starts EMPTY on purpose: this screen
      // never knew the note's length, and printing a total we do not have would
      // be an invention. It fills with the live position while the note plays
      // and empties again at rest, which is the whole of what she asked of it.
      : `<button class="cl-ecouter" data-role="ecouter-note" data-action="voix-lire-paiement" data-voix-url="${esc(m.voiceUrl)}">${iconPlaySmall(13, 14)}${PAIEMENT.ecouterNote}<span class="cl-voix-dur"></span></button>`;

  /* ═══ §6.1 — ONE AVAILABILITY DECISION, AND EVERY PART OF THE SCREEN OBEYS IT ═══
   *
   * THE DEFECT THIS CLOSES (fresh verifier, round 2). The CARD consulted two
   * signals — `s.bInel` and an absent split — but the REPLAY consulted only the
   * split and the CTA consulted neither. With `bInel: true` and a door split
   * still in hand, ONE screen rendered « Pas disponible pour cette commande »
   * beside « Vous payez … et … à la livraison — d'accord ? » under an ENABLED
   * Payer button. Not reachable through `flow.ts` today, which resets the mode;
   * but the comment here claimed render-level fail-closure, and a claim the code
   * does not keep is the species of lie this project exists not to ship.
   *
   * So availability is decided ONCE, and every consumer reads the SAME value:
   * `splitBPayable` is the door split ONLY when both signals agree. From it the
   * card, the replay, the CTA and the operator screens all follow. Fail-closed
   * is now structural — there is no second expression to drift.
   */
  const splitA = splitFor(q, s.delivery, 'A');
  /** The door split, or `undefined` when EITHER signal says mode B is off:
   *  the flow's flag, or a server that never priced the mode. */
  const splitBPayable = s.bInel ? undefined : splitFor(q, s.delivery, 'B');
  const nonVerifie = splitBPayable === undefined && s.bNonVerifie === true;
  /**
   * THE SPLIT THE BUYER'S CHOSEN MODE IS PRICED BY — the one source for every
   * figure that follows her choice. `undefined` means « nothing is payable
   * here », which is a state with no amount, not a state with a fallback
   * amount: no mode chosen, or a chosen mode that is not payable on this
   * screen. The CTA is then disabled and carries no figure at all.
   */
  const chosen: ModeSplit | undefined = s.pay === 'A' ? splitA : s.pay === 'B' ? splitBPayable : undefined;
  /**
   * EVERY FRANC BELOW IS THE SERVER'S BYTE FOR THE MODE SHE CHOSE.
   *
   * This used to read `payezMaintenant`, i.e. « mode A pays the total, mode B
   * pays the fee » — the client re-encoding what a payment mode MEANS, which is
   * exactly what carrying the split removed from the two bold lines. The CTA
   * and the operator screens now read the same carried field the lines do, so
   * no two figures on this screen can come from two different rules.
   */
  const payNowStr = chosen === undefined ? '' : fmtFCFA(chosen.paidNow);
  const ctaLabel =
    chosen === undefined
      ? t('cl.c5.cta_choisir')
      : s.pay === 'A'
        ? tf('cl.c5.cta_payer', { X: payNowStr })
        : tf('cl.c5.cta_payer_maintenant', { X: payNowStr });
  const can = chosen !== undefined;
  // THE ONE-LINE REPLAY (§6.1), after she has chosen and before the payment
  // leaves. ONE SENTENCE, BOTH MODES, BOTH LEGS FILLED (founder ruling
  // 2026-07-30 — see `PAIEMENT.rediteA`): mode A's Y is the server's own 0, and
  // it is SHOWN, because the card above already shows it and because a visible
  // zero is what makes the two options comparable. Both fields are filled from
  // the SAME chosen split, so the replay can never quote a leg the card does
  // not.
  const redite =
    chosen === undefined
      ? ''
      : fillMontants(s.pay === 'A' ? PAIEMENT.rediteA : PAIEMENT.redite, {
          X: chosen.paidNow,
          Y: chosen.dueAtDelivery,
        }).replace(PAIEMENT.rediteFin, `<span class="cl-redite-fin">${PAIEMENT.rediteFin}</span>`);

  if (s.paying === 'submitting') {
    return [
      '<div class="cl-screen" data-screen="C5" data-etat="envoi">',
      stepHeadSansRetour(t('cl.c5.titre')),
      '<div class="cl-sub">',
      `<div class="cl-sub-overline">${t('cl.c5.envoi_overline')}</div>`,
      `<div class="cl-sub-title">${t('cl.c5.envoi_titre')}</div>`,
      `<div class="cl-sub-body">${tf('cl.c5.envoi_corps', { X: `<b>${payNowStr}</b>` }).replace(t('cl.c5.envoi_fin'), `<span class="cl-envoi-fin">${t('cl.c5.envoi_fin')}</span>`)}</div>`,
      '<div class="cl-bar-track"><div class="cl-bar-fill"></div></div>',
      '</div></div>',
    ].join('');
  }
  if (s.paying === 'provider') {
    return [
      '<div class="cl-screen" data-screen="C5" data-etat="operateur">',
      stepHeadSansRetour(t('cl.c5.titre')),
      '<div class="cl-prov">',
      `<div class="cl-prov-phone">${iconPhone(30)}</div>`,
      `<div class="cl-prov-title">${OPERATEUR.titre}</div>`,
      `<div class="cl-prov-body">${phraseOperateur(payNowStr)}</div>`,
      `<div class="cl-prov-wait"><span class="cl-prov-dots"><span class="cl-prov-dot"></span><span class="cl-prov-dot"></span><span class="cl-prov-dot"></span></span><span>${OPERATEUR.attente}</span></div>`,
      `<div class="cl-prov-law">${soudures(OPERATEUR.loi)}</div>`,
      '</div></div>',
    ].join('');
  }
  /**
   * REDESIGN-R4 B36 — THE TWO OPTIONS ARE A REAL RADIO CHOICE. Each payable
   * option is a radio: an empty ring before she chooses, a filled one after,
   * `aria-checked` saying the same to a screen reader, and ONE of them in the
   * Tab order (the chosen one, else A — always payable) so the arrow keys move
   * between them the way a radio group does. Mode B, when the service did not
   * price it, stays shown (§6.1: « both options shown ») and is no radio: there
   * is nothing to choose there.
   */
  // A radio's name is its option's title, and its description the two amounts
  // (and B's warning) — not the whole card read out on every arrow press.
  const radio = (mode: ModePaiement): string => {
    const tabulable = s.pay === 'B' && splitBPayable !== undefined ? mode === 'B' : mode === 'A';
    const decrit = `cl-mode-${mode}-maintenant cl-mode-${mode}-livraison${mode === 'B' ? ' cl-mode-B-avertissement' : ''}`;
    return ` role="radio" aria-checked="${s.pay === mode ? 'true' : 'false'}" tabindex="${tabulable ? '0' : '-1'}" aria-labelledby="cl-mode-${mode}-titre" aria-describedby="${decrit}"`;
  };
  const rond = '<span class="cl-radio" aria-hidden="true"></span>';
  // REDESIGN-R4 B37 — a panier keeps its own line and the service's sum for
  // it, and names each article under it at its own quote's product price.
  // Its deliveries are named only when the SERVICE counted them: a count made
  // from the number of articles would be a guess on the money page.
  const lignesProduit = [
    `<div class="cl-bill-row"><span class="cl-fil-art">${ligneProduit}</span><b>${uniteSecable(produitStr)}</b></div>`,
    s.panier !== undefined
      ? s.panier.lignes
          .map((l) => `<div class="cl-bill-row cl-bill-article" data-role="panier-bill-ligne"><span><v>${esc(l.nom)}</v></span><b>${uniteSecable(fmtFCFA(l.produitFcfa))}</b></div>`)
          .join('')
      : '',
  ].join('');
  const libelleLivraison = s.panier?.livraisons !== undefined ? livraisonsPanier(s.panier.livraisons) : t('cl.c5.bill_livraison');
  return [
    '<div class="cl-screen cl-etape" data-screen="C5" data-etat="choix">',
    // REDESIGN-R4 B36 — the page asks its one question at the top, in the
    // words that used to head the options.
    stepHead('retour-c4', t('cl.c5.comment_payer'), 'cl-c5-titre'),
    stepRail(3),
    s.totalChange !== undefined
      ? `<div class="cl-prix-change" data-role="total-change" role="status">${tf('cl.c5.total_change', { maintenant: `<v>${fmtFCFA(s.totalChange.maintenant)}</v>`, avant: `<v>${fmtFCFA(s.totalChange.avant)}</v>` })}</div>`
      : '',
    `<div class="cl-overline">${t('cl.c5.commande')}</div>`,
    '<div class="cl-bill">',
    lignesProduit,
    `<div class="cl-bill-row cl-bill-liv"><span class="cl-fil-sera">${soudures(libelleLivraison)}</span><b>${uniteSecable(feeStr)}</b></div>`,
    `<div class="cl-bill-total"><span>${t('cl.c5.bill_total')}</span><b>${uniteSecable(totalStr)}</b></div>`,
    '</div>',
    `<div class="cl-reconcile" data-role="reconcile">${reconcile}</div>`,
    ecouterNote,
    '<div class="cl-payradio" role="radiogroup" aria-labelledby="cl-c5-titre" data-role="modes">',
    `<button class="cl-opt cl-payopt${s.pay === 'A' ? ' cl-opt-on' : ''}" data-action="choix-paiement" data-mode="A"${radio('A')}>`,
    `<div class="cl-opt-row"><span class="cl-payopt-ic">${iconLockDot(17)}</span><span class="cl-opt-title" id="cl-mode-A-titre">${TITRE_A}</span>${rond}</div>`,
    lignesSplit(splitA, 'A'),
    `<div class="cl-payopt-body">${PAIEMENT.corpsA}</div>`,
    '</button>',
    nonVerifie ? '' : splitBPayable === undefined
      ? [
          '<div class="cl-payinel" data-role="pay-inel" tabindex="-1">',
          `<div class="cl-payinel-head">${iconScooter(18)}<span>${TITRE_B}</span></div>`,
          `<div class="cl-payinel-body">${t('cl.c5.b_indisponible')}</div>`,
          '</div>',
        ].join('')
      : [
          `<button class="cl-opt cl-payopt${s.pay === 'B' ? ' cl-opt-on' : ''}" data-action="choix-paiement" data-mode="B"${radio('B')}>`,
          `<div class="cl-opt-row"><span class="cl-payopt-ic">${iconScooter(18)}</span><span class="cl-opt-title" id="cl-mode-B-titre">${TITRE_B}</span>${rond}</div>`,
          lignesSplit(splitBPayable, 'B'),
          `<div class="cl-payopt-body">${fillMontants(PAIEMENT.corpsB, { D: fee(q, s.delivery) }).replace(
            PAIEMENT.corpsBAccent,
            `<b>${PAIEMENT.corpsBAccent}</b>`,
          )}</div>`,
          `<div class="cl-payopt-warn" data-role="frais-non-remboursables" id="cl-mode-B-avertissement">${soudures(PAIEMENT.avertissementB)}</div>`,
          '</button>',
        ].join(''),
    '</div>',
    // PORTE-NON-VERIFIEE-1 — after the group, not in it: « Réessayer » is a
    // button, and there is no B to choose while nobody has answered.
    nonVerifie
      ? [
          '<div class="cl-payinel cl-payinel-nv" data-role="pay-non-verifie">',
          `<div class="cl-payinel-head">${iconScooter(18)}<span id="cl-porte-nv-titre">${TITRE_B}</span></div>`,
          `<div class="cl-payinel-body" id="cl-porte-nv">${t('cl.c5.b_non_verifie')}</div>`,
          `<button class="cl-secondaire" data-action="verifier-choix-porte" aria-describedby="cl-porte-nv-titre cl-porte-nv">${t('cl.c5.b_reessayer')}</button>`,
          '</div>',
        ].join('')
      : '',
    // GLUED AS ONE CLAUSE. Set in Instrument Sans at 360px this sentence needs
    // 301px of a 299px box, so « reste. » — the word that says what she still
    // owes — dropped alone onto a second line at 0.137 of the block. It only
    // ever showed up in CI when the face WON its `font-display: optional`
    // window; every run that fell back to the wider system face measured 0.426
    // and passed, which is why it read as a flake for three runs. Welding the
    // whole clause moves the only break point to after « colis », measured at
    // 0.553 (real face) and 0.700 (fallback) at 360px, 0.639 / 0.808 at 320px.
    `<div class="cl-quote">${soudures(t('cl.c5.citation'))}</div>`,
    redite === '' ? '' : `<div class="cl-redite" data-role="redite">${redite}</div>`,
    `<button class="cl-cta cl-cta-c5${can ? '' : ' cl-cta-off'}" data-action="payer"${can ? '' : ' disabled'}>${ctaLabel}</button>`,
    // CHECKOUT-POLI-1 — each operator gets its own colour point (::before, so
    // the line stays one all-inline text block). The sentence she reads is
    // byte-identical: « ORANGE MONEY · MOOV MONEY ». The separator travels
    // with the second operator as one amount-free no-wrap unit: the points
    // cost 26px, and at 320px under the fallback face the line then wraps —
    // this makes it wrap as « ORANGE MONEY / · MOOV MONEY », never a strand.
    '<div class="cl-providers"><span class="cl-prov-om">ORANGE MONEY</span> <span class="cl-prov-fin">· <span class="cl-prov-moov">MOOV MONEY</span></span></div>',
    `<div class="cl-footnote cl-footnote-c5">${t('cl.chrome.numero_prive')}</div>`,
    '</div>',
  ].join('');
}

/**
 * ═══ SP4.2b — THE DOOR'S COPY: SHE PAYS THE PRODUCT, THEN GETS HER CODE ═══
 *
 * §5.5: « product paid by MoMo **at the door before custody transfer**; **not
 * COD** ». §6.3: « the buyer enters the drop code **last, after** any door
 * payment is provider-confirmed ».
 *
 * `echecCorps` DOES NOT SAY « rien n'a été prélevé », for the same reason C6's
 * failure does not: the amount-divergence fault reaches this state with the
 * provider possibly having collected. « Rien n'a été confirmé » is true on
 * every path here; the stronger sentence is not.
 *
 * Pinned by `copy-lint-inline-refus.mjs` on the same terms as REFUS, PAIEMENT
 * and CONFIRMATION — structural floor, and NO placeholders: the one amount on
 * this screen is rendered by the caller from a
 * server byte, never interpolated into a sentence.
 */
export const PORTE = {
  /** The row above the two door buttons — what is still owed, with the figure
   *  appended by the renderer from the server's own split. */
  resteAPayer: t('cl.porte.reste_apayer'),
  echecTitre: t('cl.porte.echec_titre'),
  echecCorps: t('cl.porte.echec_corps'),
  epuiseCorps: t('cl.porte.epuise_corps'),
  echecAction: t('cl.porte.echec_action'),
} as const;

/**
 * OPERATEUR-VRAI-1 (AUDIT-SHOP-2 F-60) — THE OPERATOR WAIT SCREENS SAY WHAT THE
 * APP KNOWS, AND NOTHING IT DOES NOT.
 *
 * Both screens that ask her for her code — C5's wait after « Payer » and C8's
 * door leg in front of the rider — read « Composez votre code secret Orange
 * Money » for EVERY buyer, while the checkout above lists « ORANGE MONEY ·
 * MOOV MONEY » as accepted and nothing in the flow, the quote or the
 * contracts carries which operator she uses (there is no provider choice; the
 * live provider is the sandbox mock). A Moov buyer was told to type an Orange
 * Money code at the exact moment her money moves — the trust test failed on
 * the one screen it matters most (§5; Contract §10.5: cause and effect stated
 * plainly, no fiction).
 *
 * The sentence now names HER operator, whoever it is: it is her operator that
 * asks for her secret code, and the figure is the server's own for that leg.
 * `cle` is the credential phrase the renderer glues as one no-wrap unit
 * (`.cl-prov-cle`); it is a SUBSTRING of `corps`, pinned by test, because a
 * `.replace` that stops matching is a silent no-op. Pinned by
 * `copy-lint-inline-refus.mjs` as money copy: `corps` takes exactly `{X}`,
 * nothing else takes a placeholder, and a deleted sentence fails the floor.
 */
export const OPERATEUR = {
  titre: t('cl.operateur.titre'),
  corps: t('cl.operateur.corps'),
  cle: t('cl.operateur.cle'),
  attente: t('cl.operateur.attente'),
  loi: t('cl.operateur.loi'),
  porteTitre: t('cl.operateur.porte_titre'),
  porteLoi: t('cl.operateur.porte_loi'),
} as const;

/**
 * The credential sentence with the server's figure in bold and the credential
 * phrase as one no-wrap unit. `montant` arrives ALREADY FORMATTED by the caller
 * from its own server byte — C5's paid-now leg, C8's door leg — so this takes
 * the figure whole and never re-formats or re-derives a number.
 */
function phraseOperateur(montant: string): string {
  return OPERATEUR.corps
    .replace('{X}', `<b>${montant}</b>`)
    .replace(OPERATEUR.cle, `<span class="cl-prov-cle">${OPERATEUR.cle}</span>`);
}

/* ----------------------------------------------------------------- C6 ---- */

/**
 * SP3.3b2 — C6 TAKES THE SERVER'S SPLIT, NOT A PRE-FORMATTED FIGURE.
 *
 * `paid` is the `ModeSplit` her chosen mode is priced by — the SAME object C5's
 * CTA and its §6.1 replay read — or `undefined` when there is no split to
 * speak for: she reached this screen without a chosen, payable mode.
 *
 * `undefined` IS A STATE WITH NO AMOUNT, NOT A STATE WITH A FALLBACK AMOUNT.
 * That rule is not new here; it is SP3.3b1's, written for this exact shape one
 * screen earlier, where a missing split disables the CTA and it « carries no
 * figure at all ». C6 now obeys the same rule: the confirmation keeps its
 * sentence and loses its amount clause, because « Paiement confirmé par
 * l'opérateur » is true without a figure, while any figure we supplied would be
 * one the operator never confirmed.
 */
export function renderC6(
  m: ClienteProduit,
  o: {
    confirmState: ConfirmEtat;
    paid: ModeSplit | undefined;
    /**
     * SP3.3c — the automatic checks have STOPPED, so she gets a way to ask
     * again. Absent while they are still running: a « Vérifier à nouveau »
     * button beside a check that is already running invites her to spend data
     * on an answer already on its way.
     */
    relance?: boolean | undefined;
    /**
     * SP3.3c — the LAST read of the order did not reach the service. It says
     * nothing about the payment and is never allowed to: it only stops
     * « Vérifier à nouveau » from being a tap that answers nothing.
     */
    horsPortee?: boolean | undefined;
    /**
     * SANDBOX-PAY-1 — the order's own id, when the SERVER has named one. The
     * offline/outbox states have no server order yet and pass nothing: an id
     * this screen invented would name a commande that does not exist.
     */
    commande?: string | undefined;
    /**
     * LISTE-MERCI — the creator's FIRST NAME, present only when this order
     * came through a liste, the payment is confirmed, and she opted in (the
     * flow read it through the buyer-token-gated merci route). The NUMBER is
     * deliberately not here: it stays in flow state and never enters the DOM.
     */
    merci?: { nom: string } | undefined;
    /**
     * PAYER-TOUT-1 — the panier paid at once: each article is its own order,
     * so the confirmation lists them, each with its own « Suivre ».
     */
    panier?: {
      articles: readonly { readonly orderId: string; readonly nom: string }[];
      /** COLIS-FOURNISSEUR-1 — which of them travel together. */
      colis?: readonly { readonly orderIds: readonly string[] }[] | undefined;
    } | undefined;
  },
): string {
  /**
   * REDESIGN-R4 B41 — WHAT IS STILL OWED AT HER DOOR, SAID ON THE RECEIPT.
   * The confirmation named only what the operator took. A mode-B buyer who
   * paid the delivery now read « Paiement de 1 000 FCFA confirmé » and nothing
   * about the product she still pays at the door. The line is §6.1's own
   * second bold line, filled from the SAME server split as the sentence above
   * it — 0 FCFA for mode A, which is the true « nothing more to pay ». No
   * split, no line: an amount nobody carried is never invented.
   */
  const reste = o.paid === undefined
    ? ''
    : `<div class="cl-payline cl-conf-reste" data-role="reste-livraison">${fillMontants(PAIEMENT.ligneLivraison, { Y: o.paid.dueAtDelivery })}</div>`;
  /** REDESIGN-R4 B41 — the quiet way back to her boutique, under the receipt. */
  const retourBoutique = `<button class="cl-secondaire cl-secondaire-sous" data-action="voir-boutique">${t('cl.c6.retour_boutique')}</button>`;
  let body: string;
  if (o.confirmState === 'confirmed' && o.panier !== undefined) {
    body = [
      '<div class="cl-conf" data-etat="confirmee">',
      `<div class="cl-conf-disc">${iconCheck(36, 2.6)}</div>`,
      `<h1 class="cl-conf-title">${t('cl.panier.confirme_titre')}</h1>`,
      `<div class="cl-conf-body">${o.paid === undefined ? t('cl.c6.paiement_confirme') : tf('cl.c6.paiement_confirme_montant', { X: `<b>${fmtFCFA(o.paid.paidNow)}</b>` })}</div>`,
      reste,
      '</div>',
      renderSuiviPanier(o.panier.articles, o.panier.colis),
    ].join('');
  } else if (o.confirmState === 'confirmed') {
    // ONE BYTE, ONE SENTENCE. The amount clause exists only when the server
    // carried an amount for the mode she chose.
    body = [
      '<div class="cl-conf" data-etat="confirmee">',
      `<div class="cl-conf-disc">${iconCheck(36, 2.6)}</div>`,
      `<h1 class="cl-conf-title">${t('cl.c6.confirmee_titre')}</h1>`,
      `<div class="cl-conf-body">${o.paid === undefined ? t('cl.c6.paiement_confirme') : tf('cl.c6.paiement_confirme_montant', { X: `<b>${fmtFCFA(o.paid.paidNow)}</b>` })}</div>`,
      reste,
      '</div>',
      '<div class="cl-steps">',
      // VENDU-PAR (verifier, 2026-08-14): the FULL boutique name here too —
      // the first-word cut read « La prépare votre commande » for a boutique
      // named « La … », the same root the founder reported on C1.
      `<div class="cl-step-row"><span class="cl-step-num">1</span><span class="cl-step-txt">${tf('cl.c6.etape_prepare', { boutique: esc(m.shopName) })}</span></div>`,
      `<div class="cl-step-row"><span class="cl-step-num">2</span><span class="cl-step-txt">${t('cl.c6.etape_scelle')}</span></div>`,
      // VRAI-SUIVI — the honest third row, from the linted table: no push
      // exists, so none is promised; the « Suivre ma commande » CTA below is
      // the road this sentence points at.
      `<div class="cl-step-row"><span class="cl-step-num">3</span><span class="cl-step-txt">${CONFIRMATION.etapeSuivre}</span></div>`,
      '</div>',
      /**
       * LISTE-MERCI — the gift block, ONLY on the confirmed body: an unpaid
       * gift announced would be this screen inventing a payment outcome. The
       * prénom input + one action; the refusal (no prénom) is inline and
       * actionable, never a wall on a money screen.
       */
      o.merci !== undefined
        ? [
            '<div class="cl-merci" data-role="liste-merci">',
            `<div class="cl-merci-titre">${MERCI.titreAvant} <v>${esc(o.merci.nom)}</v></div>`,
            `<div class="cl-merci-corps">${MERCI.corps}</div>`,
            `<label class="cl-merci-label">${MERCI.prenomLabel}`,
            '<input type="text" class="cl-merci-input" data-role="merci-prenom" maxlength="24" autocomplete="given-name">',
            '</label>',
            '<div class="cl-merci-alerte" data-role="merci-alerte" role="alert" hidden></div>',
            `<button class="cl-cta cl-merci-cta" data-action="merci-whatsapp">${MERCI.action}</button>`,
            '</div>',
          ].join('')
        : '',
    ].join('');
  } else if (o.confirmState === 'attente') {
    // THE ORDER EXISTS AND NOBODY HAS PAID YET. No amount is printed here on
    // purpose: an amount belongs to a payment, and there is no payment. What
    // she gets instead is the one thing that is true and the one action she has.
    body = [
      '<div class="cl-conf" data-etat="attente-operateur">',
      `<div class="cl-conf-ring">${iconClock(34)}</div>`,
      `<h1 class="cl-conf-title cl-conf-title-pending">${CONFIRMATION.attenteTitre}</h1>`,
      `<div class="cl-conf-body cl-conf-body-max">${CONFIRMATION.attenteCorps}</div>`,
      // THE LAST READ DID NOT ARRIVE — said plainly, so the manual check always
      // answers her (verifier BLOCKER 2). It ADDS a fact about the network and
      // takes none away about the order.
      o.horsPortee === true
        ? `<div class="cl-conf-horsportee" data-role="hors-portee">${CONFIRMATION.attenteHorsPortee}</div>`
        : '',
      // REDESIGN-R4 B39 — the one thing she must not do while the answer is
      // on its way, said once, plainly: a second order would be a second charge.
      `<div class="cl-conf-une-fois" data-role="une-fois">${CONFIRMATION.attenteUneFois}</div>`,
      `<div class="cl-conf-chip">${CONFIRMATION.attenteChip}</div>`,
      // REDESIGN-R4 B39 — once the automatic checks have stopped, asking again
      // is the page's one action, so it is the page's one big button.
      o.relance === true
        ? `<button class="cl-cta cl-cta-relance" data-action="verifier-paiement">${CONFIRMATION.attenteAction}</button>`
        : '',
      '</div>',
    ].join('');
  } else if (o.confirmState === 'echec') {
    body = [
      '<div class="cl-conf" data-etat="echec">',
      // A FLAG, NOT A CLOCK (verifier NOTE 11). The waiting state and this one
      // shared an icon, so in sunlight on a low-end screen the only difference
      // between « we are waiting » and « it did not go through » was a border
      // colour — and a clock beside « Le paiement n'a pas abouti » contradicts
      // the sentence it sits next to. The 5-second test decides this.
      `<div class="cl-conf-ring cl-conf-ring-echec">${iconFlag(32)}</div>`,
      `<h1 class="cl-conf-title cl-conf-title-pending">${CONFIRMATION.echecTitre}</h1>`,
      `<div class="cl-conf-body cl-conf-body-max">${CONFIRMATION.echecCorps}</div>`,
      `<button class="cl-cta cl-cta-echec" data-action="reessayer-paiement">${CONFIRMATION.echecAction}</button>`,
      // R4-SUITE — B40's « Retour »: her order is known failed, so
      // the way back to the payment choice is safe here (and only here: there
      // is none while a payment is on its way).
      `<button class="cl-conf-relance" data-action="retour-echec">${t('cl.chrome.retour')}</button>`,
      '</div>',
    ].join('');
  } else if (o.confirmState === 'pending') {
    body = [
      '<div class="cl-conf" data-etat="attente">',
      `<div class="cl-conf-ring">${iconClock(34)}</div>`,
      `<h1 class="cl-conf-title cl-conf-title-pending">${t('cl.c6.pending_titre')}</h1>`,
      `<div class="cl-conf-body cl-conf-body-max">${t('cl.c6.pending_corps')}</div>`,
      `<div class="cl-conf-chip">${t('cl.c6.pending_chip')}</div>`,
      '</div>',
    ].join('');
  } else {
    body = [
      '<div class="cl-conf" data-etat="hors-ligne">',
      `<div class="cl-conf-ring">${iconWifiOff(32)}</div>`,
      `<h1 class="cl-conf-title cl-conf-title-offline">${t('cl.c6.offline_titre')}</h1>`,
      `<div class="cl-conf-body cl-conf-body-max">${t('cl.c6.offline_corps')}</div>`,
      '</div>',
    ].join('');
  }
  return [
    '<div class="cl-screen" data-screen="C6">',
    body,
    // The reference WHISPERS (sub colour, small, selectable) — it must never
    // compete with the state sentence above it. GUARDED BY STATE here, not
    // only by the caller: `pending`/`offline` are the outbox states whose own
    // sentence is « votre commande attend sur ce téléphone » — a server id
    // beside that sentence would claim an existence the screen just denied.
    typeof o.commande === 'string' &&
    o.commande !== '' &&
    (o.confirmState === 'attente' || o.confirmState === 'confirmed' || o.confirmState === 'echec')
      ? o.panier === undefined
        ? `<div class="cl-conf-ref">${CONFIRMATION.reference}&nbsp;: <span class="cl-conf-ref-id">${esc(referenceCourte(o.commande))}</span></div>`
        : // Confirmed, each article's line in the list above already says its own.
          o.confirmState === 'confirmed' ? '' : renderReferencesPanier(o.panier.articles)
      : '',
    /**
     * ═══ « SUIVRE MA COMMANDE » EXISTS ONLY ONCE THE PAYMENT IS CONFIRMED ═══
     *
     * THE DEFECT THIS CLOSES (fresh-context verifier, BLOCKER 1 — reproduced in
     * a real browser against the real bundle, and created by SP3.3c itself).
     * With the order honestly held at `payment_pending`, this CTA was still the
     * screen's primary action. Six taps later — C7's simulated steps, « Je suis
     * à la porte », « Tout est bon » — C9 revealed the drop code, under its own
     * caption « Votre code apparaîtra ici dès que le paiement sera confirmé par
     * l'opérateur. Jamais avant. » The app broke that promise on screen, and
     * with it Ten Laws #3 and §6.3 (« the buyer enters the drop code last,
     * after any door payment is provider-confirmed »).
     *
     * BEFORE THIS SLICE THE WALK WAS AT LEAST SELF-CONSISTENT, because C6 always
     * claimed `confirmed`. Making C6 honest is what exposed the contradiction,
     * so closing it belongs here and not to a later slice.
     *
     * ON `attente` THERE IS NO PRIMARY ACTION, and that is the honest answer:
     * she is waiting. « Vérifier à nouveau » appears in the body once the
     * automatic checks stop, and that is the only thing there is to offer.
     */
    o.confirmState === 'confirmed' && o.panier === undefined
      ? `<button class="cl-cta cl-cta-c6" data-action="suivre">${t('cl.c6.suivre')}</button>`
      : '',
    o.confirmState === 'confirmed' ? retourBoutique : '',
    `<div class="cl-footnote">${t('cl.chrome.numero_prive')}</div>`,
    '</div>',
  ].join('');
}

/* ------------------------------------------ PAYER-TOUT-1 — the panier ---- */

/** One article of the panier, as the boutique showed it (name, signed price, photo). */
export interface ArticlePanierVue {
  readonly nom: string;
  readonly prixFcfa: number;
  /** The article's photo, already absolute; absent ⇒ the woven « sans photo ». */
  readonly photo?: string | undefined;
}

/**
 * THE PANIER'S FIRST SCREEN — what she is about to pay for, in one look: each
 * article, and the two promises that make one payment calm (one payment, and
 * each article still its own parcel, verified and sealed by Séra). One
 * primary action. No total here: the service states it once the destination
 * is known, like the single road's price.
 */
export function renderC1Panier(o: { readonly shopName: string; readonly articles: readonly ArticlePanierVue[] }): string {
  return [
    '<div class="cl-screen cl-etape" data-screen="C1" data-panier="">',
    stepHead('voir-boutique', tf('cl.panier.titre', { n: String(o.articles.length) })),
    `<div class="cl-panier-boutique">${tf('cl.c1.vendu_par', { boutique: esc(o.shopName) })}</div>`,
    '<div class="cl-panier-liste" data-role="panier-liste">',
    o.articles
      .map((a) =>
        [
          '<div class="cl-panier-ligne" data-role="panier-article">',
          a.photo !== undefined && a.photo !== ''
            ? `<img class="cl-panier-img" src="${esc(a.photo)}" alt="" loading="lazy" decoding="async">`
            : '<div class="cl-panier-img cl-weave"></div>',
          `<div class="cl-panier-nom"><v>${esc(a.nom)}</v></div>`,
          `<div class="cl-panier-prix">${fmtFCFA(a.prixFcfa)}</div>`,
          '</div>',
        ].join(''),
      )
      .join(''),
    '</div>',
    '<div class="cl-trust">',
    `<div class="cl-trust-row"><span class="cl-trust-ic">${iconShieldCheck(17, 1.8)}</span><span class="cl-trust-txt">${t('cl.panier.un_paiement')}</span></div>`,
    `<div class="cl-trust-row"><span class="cl-trust-ic">${iconScooter(17, 1.8)}</span><span class="cl-trust-txt">${t('cl.panier.colis_a_part')}</span></div>`,
    '</div>',
    `<button class="cl-cta cl-cta-c1" data-action="commander">${t('cl.chrome.continuer')}</button>`,
    `<div class="cl-footnote">${t('cl.chrome.numero_prive')}</div>`,
    '</div>',
  ].join('');
}

/** The récap's article lines: each article's own product price, from its own quote. */
function renderLignesPanier(lignes: readonly { readonly nom: string; readonly produitFcfa: number }[]): string {
  return [
    '<div class="cl-panier-recap" data-role="panier-recap">',
    lignes
      .map(
        (l) =>
          `<div class="cl-panier-recap-ligne"><span class="cl-panier-nom"><v>${esc(l.nom)}</v></span><span class="cl-panier-prix">${fmtFCFA(l.produitFcfa)}</span></div>`,
      )
      .join(''),
    '</div>',
  ].join('');
}

/**
 * REFERENCE-PANIER-1 — a panier's `commande` is its PAYMENT's id, and no order
 * carries that number: whoever helps her finds an order by the order's own.
 * So each article says its own.
 */
function renderReferencesPanier(articles: readonly { readonly orderId: string; readonly nom: string }[]): string {
  return [
    '<div class="cl-conf-ref">',
    articles
      .map((a) => `<div><v>${esc(a.nom)}</v> · ${tf('cl.c7.reference', { ref: `<span class="cl-conf-ref-id">${esc(referenceCourte(a.orderId))}</span>` })}</div>`)
      .join(''),
    '</div>',
  ].join('');
}

/**
 * EACH ARTICLE'S OWN ORDER, EACH WITH ITS OWN « SUIVRE » — on the panier's
 * confirmation and on « Mes articles » after a reload: one list, two places.
 * Only the order id rides the button; her read token stays in memory.
 * REFERENCE-PANIER-1 — each line also says its order's reference, the one its
 * tracking says.
 */
export function renderSuiviPanier(
  articles: readonly { readonly orderId: string; readonly nom: string }[],
  /** COLIS-FOURNISSEUR-1 — the articles that travel together are listed together, under one line. */
  colis: readonly { readonly orderIds: readonly string[] }[] = [],
): string {
  const ligne = (a: { readonly orderId: string; readonly nom: string }): string =>
    [
      '<div class="cl-panier-ligne" data-role="panier-commande">',
      `<div class="cl-panier-nom"><div><v>${esc(a.nom)}</v></div><span class="cl-cmd">${esc(tf('cl.c7.reference', { ref: referenceCourte(a.orderId) }))}</span></div>`,
      `<button class="cl-panier-suivre" data-action="suivre-article" data-order="${esc(a.orderId)}">${t('cl.panier.suivre')}</button>`,
      '</div>',
    ].join('');
  const dansUnColis = new Set(colis.flatMap((c) => c.orderIds));
  const blocs = colis.flatMap((c) => {
    const membres = articles.filter((a) => c.orderIds.includes(a.orderId));
    if (membres.length === 0) return [];
    return [
      [
        '<div class="cl-panier-colis" data-role="panier-colis">',
        `<div class="cl-panier-suivi-note">${tf('cl.panier.colis_ensemble', { n: String(membres.length) })}</div>`,
        membres.map(ligne).join(''),
        '</div>',
      ].join(''),
    ];
  });
  return [
    '<div class="cl-panier-suivi" data-role="panier-suivi">',
    `<div class="cl-panier-suivi-titre">${tf('cl.panier.commandes', { n: String(articles.length) })}</div>`,
    ...blocs,
    articles.filter((a) => !dansUnColis.has(a.orderId)).map(ligne).join(''),
    `<div class="cl-panier-suivi-note">${t('cl.panier.colis_a_part')}</div>`,
    '</div>',
  ].join('');
}

/**
 * « MES ARTICLES PAYÉS ENSEMBLE » — the way back to each article's tracking
 * after the tab died: the same list the confirmation shows, nothing more.
 */
export function renderMesArticles(
  articles: readonly { readonly orderId: string; readonly nom: string }[],
  colis: readonly { readonly orderIds: readonly string[] }[] = [],
): string {
  return [
    '<div class="cl-screen" data-screen="MES-ARTICLES">',
    `<div class="cl-stephead"><div class="cl-steptitle">${t('cl.panier.reentree')}</div></div>`,
    renderSuiviPanier(articles, colis),
    `<div class="cl-footnote">${t('cl.chrome.numero_prive')}</div>`,
    '</div>',
  ].join('');
}

/** jj/mm/aaaa, digits only — no month name to translate. */
export function dateCourte(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/**
 * COMMANDES-GARDEES-1 (AUDIT-4 A-02) — « MES COMMANDES » ON HER PHONE: every
 * order and every paid panier this phone keeps, newest first, each with its
 * own way to its tracking. The day she ordered and the order's short
 * reference — what she can read out to a rider — never an amount, never her
 * read token.
 */
export function renderMesCommandes(
  commandes: readonly { readonly orderId: string; readonly at: string }[],
  paniers: readonly { readonly groupId: string; readonly at: string; readonly articles: readonly unknown[] }[],
): string {
  const lignes = [
    ...commandes.map((c) => ({
      at: c.at,
      html: [
        '<div class="cl-panier-ligne" data-role="commande-gardee">',
        `<div class="cl-panier-nom"><v>${esc(tf('compte.commandes.ligne', { date: dateCourte(c.at) }))}</v> · ${esc(tf('cl.c7.reference', { ref: referenceCourte(c.orderId) }))}</div>`,
        `<button class="cl-panier-suivre" data-action="ouvrir-commande" data-order="${esc(c.orderId)}">${t('cl.panier.suivre')}</button>`,
        '</div>',
      ].join(''),
    })),
    ...paniers.map((p) => ({
      at: p.at,
      html: [
        '<div class="cl-panier-ligne" data-role="panier-garde">',
        `<div class="cl-panier-nom"><v>${esc(tf('compte.commandes.ligne', { date: dateCourte(p.at) }))}</v> · ${esc(p.articles.length === 1 ? t('cl.commandes.un_article') : tf('cl.commandes.articles', { n: String(p.articles.length) }))}</div>`,
        `<button class="cl-panier-suivre" data-action="ouvrir-panier" data-groupe="${esc(p.groupId)}">${t('cl.panier.suivre')}</button>`,
        '</div>',
      ].join(''),
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return [
    '<div class="cl-screen" data-screen="MES-COMMANDES">',
    `<div class="cl-stephead"><div class="cl-steptitle">${t('compte.commandes.titre')}</div></div>`,
    `<div class="cl-panier-suivi" data-role="mes-commandes-liste">${lignes.map((l) => l.html).join('')}</div>`,
    `<div class="cl-footnote">${t('cl.chrome.numero_prive')}</div>`,
    '</div>',
  ].join('');
}

/* ----------------------------------------------------------------- C7 ---- */

export interface C7State {
  readonly step: number;
  readonly problem: boolean;
  readonly demo: boolean;
  /**
   * VRAI-SUIVI — the REAL path. `reel: true` kills the simulation lever
   * unconditionally (a real buyer must never see « Simuler », whatever the
   * `demo` flag says) and turns the screen's facts server-fed: the order
   * reference, the derived step, the code affordance, the refresh.
   */
  readonly reel?: boolean | undefined;
  /** The order's own id, when a server has named one — « Réf. » on the order
   *  card. No id ⇒ no reference: nothing invents a number. */
  readonly commande?: string | undefined;
  /** The order is not yet `livree` ⇒ « Voir mon code » (CODE-VISIBLE,
   *  2026-08-13 — the flow no longer waits on the arrival fact; the remise
   *  route stays the only authority on whether a code is answered). */
  readonly voirCode?: boolean | undefined;
  /**
   * May « Vérifier mon produit » be offered at step 5? `false` when no door
   * charge can be started (a re-entry on a phone that kept no holder for this
   * order) — a button whose action cannot complete is a false affordance.
   * Absent ⇒ offered (the demo and the in-flow real path, as before).
   */
  readonly porte?: boolean | undefined;
  /** The automatic reads stopped ⇒ the refresh stays offered, if quietly. */
  readonly relance?: boolean | undefined;
  /** PORTE-ARRIVEE-1 — she asked for her door before the rider was there. */
  readonly codeALArrivee?: boolean | undefined;
  /** The LAST read did not reach the service — said, never swallowed. */
  readonly horsPortee?: boolean | undefined;
  /** livree ⇒ « C'est terminé » — dismissing clears the phone's memory of it. */
  readonly terminee?: boolean | undefined;
  /**
   * REDESIGN-R4 B43 — the article she is following, as THIS phone knows it: a
   * name (and a photo for an article opened in this tab). A re-entry knows
   * none (the kept record holds no name), and then only the reference shows.
   */
  readonly produit?: { readonly nom: string; readonly variante?: string | undefined; readonly photo?: string | undefined } | undefined;
  /** B43 — the marks the SERVER recorded, for the time beside each step it proves. */
  readonly marques?: MarquesSuivi | undefined;
  /** B43/B57 — when this phone last heard the service answer for this order
   *  (epoch ms, its own clock). Absent ⇒ no read has answered yet. */
  readonly luA?: number | undefined;
  /** B44 — what is still owed at her door, as the ORDER (or, in the harness,
   *  the quote's split) states it. Absent or 0 ⇒ no line. */
  readonly reste?: number | undefined;
  /** B43 — her own « Actualiser » is out: the button waits for the answer. */
  readonly lecture?: boolean | undefined;
  /**
   * REMBOURSEMENT-1 — her refund, as the server carried it. Present ⇒ the
   * delivery is over: the card says what comes back and why, and the door and
   * code roads close (there is no parcel left to pay for or to open).
   */
  readonly remboursement?:
    | {
        readonly etat: 'en_cours' | 'fait' | 'rien';
        readonly montant: number;
        readonly fraisGardes?: number | undefined;
        readonly motif?: 'retour' | 'indisponible' | 'perdu' | 'paiement' | undefined;
      }
    | undefined;
}

/** REMBOURSEMENT-1 — the refund card's copy (money register, §10.5). */
const REMBOURSEMENT = {
  rienOverline: t('cl.remboursement.rien_overline'),
  rien: t('cl.remboursement.rien'),
  rienCorps: t('cl.remboursement.rien_corps'),
  enCours: t('cl.remboursement.en_cours'),
  enCoursCorps: t('cl.remboursement.en_cours_corps'),
  fait: t('cl.remboursement.fait'),
  faitCorps: t('cl.remboursement.fait_corps'),
  fraisGardes: t('cl.remboursement.frais_gardes'),
  indisponibleCorps: t('cl.remboursement.indisponible_corps'),
  indisponibleFaitCorps: t('cl.remboursement.indisponible_fait_corps'),
  perduCorps: t('cl.remboursement.perdu_corps'),
  perduFaitCorps: t('cl.remboursement.perdu_fait_corps'),
  paiementCorps: t('cl.remboursement.paiement_corps'),
  paiementFaitCorps: t('cl.remboursement.paiement_fait_corps'),
};

/**
 * HER REFUND, in the server's own francs — the sum and the kept fee are each
 * one server field, filled as they came, never added or subtracted here.
 */
function renderRemboursement(r: NonNullable<C7State['remboursement']>): string {
  const fait = r.etat === 'fait';
  // `rien` — her refusal left nothing to give back: the card says the parcel
  // is going back and that she owes nothing more; the kept fee says why.
  const rien = r.etat === 'rien';
  // REMBOURSEMENT-2 — the article was not available: no parcel is coming
  // back, so the card says why instead.
  const indisponible = r.motif === 'indisponible';
  // COLIS-PERDU-1 — lost on the road: nothing is coming back to the seller,
  // and every franc, the delivery included, comes back to her.
  const perdu = r.motif === 'perdu';
  // SP6 — her payment failed and was collected anyway: no parcel ever left.
  const paiement = r.motif === 'paiement';
  const corps = rien
    ? REMBOURSEMENT.rienCorps
    : fait
      ? indisponible ? REMBOURSEMENT.indisponibleFaitCorps : perdu ? REMBOURSEMENT.perduFaitCorps : paiement ? REMBOURSEMENT.paiementFaitCorps : REMBOURSEMENT.faitCorps
      : indisponible ? REMBOURSEMENT.indisponibleCorps : perdu ? REMBOURSEMENT.perduCorps : paiement ? REMBOURSEMENT.paiementCorps : REMBOURSEMENT.enCoursCorps;
  return [
    // REDESIGN-R4 B53/B54 — the page title now says where the refund stands
    // (« Remboursement en cours » · « Remboursement confirmé » · « Colis
    // retourné »), so the card no longer repeats it over the amount.
    `<div class="cl-rembourse" data-role="remboursement" data-etat="${rien ? 'rien' : fait ? 'fait' : 'en-cours'}">`,
    `<div class="cl-rembourse-montant">${rien ? REMBOURSEMENT.rien : fillMontants(fait ? REMBOURSEMENT.fait : REMBOURSEMENT.enCours, { X: r.montant })}</div>`,
    `<div class="cl-rembourse-corps">${corps}</div>`,
    r.fraisGardes !== undefined
      ? `<div class="cl-rembourse-frais" data-role="frais-gardes">${fillMontants(REMBOURSEMENT.fraisGardes, { D: r.fraisGardes })}</div>`
      : '',
    '</div>',
  ].join('');
}

/**
 * SUIVI-REFERENCE (founder report, 2026-09-24: the tracking opened from
 * « Suivre » with « ord-quote-8ef5bb44-41fd-4f73-b751-92db27a7f877 » in a pill
 * that ran off his phone) — the order as a person can read it out: its last
 * six letters or digits, in capitals (« A7F877 »). Only how it is SHOWN — on
 * the confirmation, the tracking and « Mes commandes » alike, so she only
 * ever sees ONE number for one order; the full id stays the order's key
 * everywhere. DISPLAY ONLY: six characters are not unique across the whole
 * platform, so this must never become a lookup key — the founder finds an
 * order by her number and this reference together, on the full ids.
 */
export function referenceCourte(orderId: string): string {
  return orderId.replace(/[^A-Za-z0-9]/g, '').slice(-6).toUpperCase();
}

/**
 * REDESIGN-R4 B43 — the time a mark was RECORDED, as she reads a clock: « 10:18 »
 * today, « 14/12 10:18 » another day. The instant is the server's; only how
 * it is shown is the phone's (the port keeps only marks that parse).
 */
export function heureDuFait(iso: string, maintenant: Date = new Date()): string {
  const d = new Date(iso);
  const hm = heureLocale(d);
  const memeJour = d.getFullYear() === maintenant.getFullYear() && d.getMonth() === maintenant.getMonth() && d.getDate() === maintenant.getDate();
  return memeJour ? hm : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${hm}`;
}

/** hh:mm on the phone's own clock — what « Dernière actualisation » states. */
export function heureLocale(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** B43 — which recorded mark proves which step: 2 accepted · 3 ready · 4 departed · 5 arrived. */
const MARQUE_DE_L_ETAPE: readonly (keyof MarquesSuivi | null)[] = [null, null, 'acceptedAt', 'readyAt', 'departedAt', 'arrivedAt', null];

/**
 * REDESIGN-R4 B43/B44/B46 — THE TITLE SAYS WHERE HER PARCEL IS, from the same
 * proven step the timeline shows: never ahead of it. Over a refund the title is
 * the refund's own state (B53/B54).
 */
function titreC7(s: C7State): string {
  const r = s.remboursement;
  if (r !== undefined) return r.etat === 'fait' ? t('cl.c7.titre_rembourse') : r.etat === 'rien' ? REMBOURSEMENT.rienOverline : t('cl.c7.titre_remboursement');
  if (s.step === 5) return t('cl.c7.titre_porte');
  if (s.step === 4) return t('cl.c7.titre_route');
  if (s.step === 3) return t('cl.c7.titre_pret');
  if (s.step === 2) return t('cl.c7.titre_preparation');
  return t('cl.c7.titre');
}

/**
 * B43/B55 — the order she follows, as THIS phone knows it: the article and the
 * reference she can read out. Nothing known ⇒ nothing drawn.
 */
function carteCommande(produit: C7State['produit'], ref: string | undefined): string {
  if (produit === undefined && ref === undefined) return '';
  return [
    '<div class="cl-c7-commande" data-role="commande-suivie">',
    produit?.photo !== undefined ? `<img class="cl-c7-photo" src="${esc(produit.photo)}" alt="" decoding="async">` : '',
    '<div class="cl-c7-commande-txt">',
    produit !== undefined ? `<div class="cl-c7-nom">${esc(produit.nom)}${produit.variante !== undefined ? `&nbsp;·&nbsp;${esc(varianteCourte(produit.variante))}` : ''}</div>` : '',
    ref !== undefined ? `<span class="cl-cmd">${esc(tf('cl.c7.reference', { ref: referenceCourte(ref) }))}</span>` : '',
    '</div></div>',
  ].join('');
}

export function renderC7(s: C7State): string {
  const rembourse = s.remboursement !== undefined;
  // The problem banner is information only: the rider records the problem
  // at her door, so the door and her code stay in reach (ECRANS-CLIENTE-1).
  const atDoor = s.step >= 5 && s.step < 6 && s.porte !== false && !rembourse;
  // THE SIMULATION EXISTS ONLY OFF THE REAL PATH. `!s.reel` is structural, not
  // a preference: `demo` defaults true on every mount that never says
  // otherwise, and that default put « Simuler » under a real buyer's thumb.
  const canSim = s.demo && !(s.reel === true) && s.step < 5 && !s.problem;
  const reel = s.reel === true;
  const code = s.voirCode === true && !rembourse;
  /**
   * ═══ REDESIGN-R4 — ONE PRIMARY ACTION, CHOSEN BY THE FACTS ═══
   *
   * The finished order: « C'est terminé ». A refund still moving: ask for it
   * again. The rider is at her door: check the product (B46). At the door with
   * no door to pay from this phone: her code. Otherwise, on the real road:
   * « Actualiser le suivi » (B43/B44) — one read now, never a second watch.
   * Everything else whispers below it; « Voir mon code » stays offered for the
   * whole live delivery (CODE-VISIBLE, 2026-08-13), quietly.
   */
  const actualiser = (libelle: string): string =>
    s.lecture === true
      ? `<button class="cl-cta cl-cta-off" data-action="verifier-suivi" data-role="actualiser" disabled aria-busy="true">${t('cl.c7.actualisation')}</button>`
      : `<button class="cl-cta" data-action="verifier-suivi" data-role="actualiser">${libelle}</button>`;
  const primaire = s.terminee === true
    ? `<button class="cl-cta" data-role="suivi-terminer" data-action="suivi-terminer">${SUIVI.terminee}</button>`
    : rembourse
      ? (reel ? actualiser(t('cl.c7.actualiser_remboursement')) : '')
      : atDoor
        ? `<button class="cl-cta cl-cta-door" data-action="porte">${t('cl.c7.porte')}</button>`
        : s.step >= 5 && code
          ? `<button class="cl-cta cl-cta-door" data-action="voir-code">${SUIVI.voirCode}</button>`
          : reel ? actualiser(t('cl.c7.actualiser')) : '';
  const codeCalme = code && !primaire.includes('data-action="voir-code"');
  // A read failed, or the automatic reads stopped, while another action
  // leads: asking again stays one quiet tap away (B57, never lost).
  const relanceCalme = reel && (s.relance === true || s.horsPortee === true) && !primaire.includes('data-action="verifier-suivi"');
  const produit = s.produit;
  const ref = s.commande !== undefined && s.commande !== '' ? s.commande : undefined;
  const maintenant = new Date();
  return [
    '<div class="cl-screen" data-screen="C7">',
    `<div class="cl-stephead"><div class="cl-steptitle" data-role="titre-suivi">${titreC7(s)}</div></div>`,
    `<div class="cl-c7-intro">${SUIVI.intro}</div>`,
    // B43 — the order she is following, first: the article this phone knows
    // and the reference she can read out (one number for one order).
    carteCommande(produit, ref),
    s.problem ? `<div class="cl-problem" data-role="problem-banner">${t('cl.c7.probleme')}</div>` : '',
    s.remboursement !== undefined ? renderRemboursement(s.remboursement) : '',
    // The last read did not land — one added fact about the network, zero
    // removed facts about the delivery (the C6 hors-portee law, one screen on).
    s.horsPortee === true
      ? `<div class="cl-conf-horsportee" data-role="suivi-hors-portee">${SUIVI.horsPortee}</div>`
      : '',
    '<div class="cl-tl">',
    `<div class="cl-tl-titre">${t('cl.c7.suivi_titre')}</div>`,
    SUIVI_STEPS.map((st, i) => {
      const n = i + 1;
      const done = n < s.step;
      // REMBOURSEMENT-2 (verifier MAJOR) — over a refund the delivery is over:
      // the steps it truly passed stay ticked, and none is « maintenant ». The
      // step it stopped in was begun, never finished: no tick, only the time
      // it began (B43).
      const current = n === s.step && !rembourse;
      const dot = done
        ? `<div class="cl-tl-dot cl-tl-dot-done">${iconCheck(11, 3.4)}</div>`
        : current
          ? '<div class="cl-tl-dot cl-tl-dot-now"><span class="cl-tl-heart"></span></div>'
          : '<div class="cl-tl-dot"></div>';
      const bar = n < 6 ? `<div class="cl-tl-bar${done ? ' cl-tl-bar-done' : ''}"></div>` : '';
      const tClass = current ? 'cl-tl-t-now' : done ? 'cl-tl-t-done' : 'cl-tl-t-future';
      // B43 — the time the SERVER recorded the fact that proves this step;
      // a step not yet proven has no mark, so no time, and none is estimated.
      const marque = MARQUE_DE_L_ETAPE[n];
      const iso = marque !== null && marque !== undefined ? s.marques?.[marque] : undefined;
      const heure = typeof iso === 'string' ? heureDuFait(iso, maintenant) : '';
      return [
        '<div class="cl-tl-row">',
        `<div class="cl-tl-rail">${dot}${bar}</div>`,
        '<div class="cl-tl-body"><div class="cl-tl-toprow">',
        `<span class="cl-tl-t ${tClass}">${st.t}</span>`,
        current ? `<span class="cl-now-badge">${t('cl.c7.maintenant')}</span>` : '',
        heure !== '' ? `<span class="cl-tl-heure" data-role="heure-etape">${heure}</span>` : '',
        `</div><div class="cl-tl-d">${st.d}</div></div>`,
        '</div>',
      ].join('');
    }).join(''),
    '</div>',
    // B43/B57 — how fresh these facts are: the last time the service answered,
    // kept as it was when a read fails, so a stale screen says it is one.
    s.luA !== undefined
      ? `<div class="cl-c7-frais" data-role="derniere-lecture">${tf('cl.c7.actualise', { heure: heureDuFait(new Date(s.luA).toISOString(), maintenant) })}</div>`
      : '',
    // B44 — what is still owed at her door, the order's own figure (B41's line).
    s.reste !== undefined && s.reste > 0 && !rembourse
      ? `<div class="cl-payline cl-conf-reste" data-role="reste-porte">${fillMontants(PAIEMENT.ligneLivraison, { Y: s.reste })}</div>`
      : '',
    primaire,
    // R4-SUITE — at her door, a problem is as easy to say as the check is to start.
    atDoor ? `<button class="cl-door-bad cl-c7-signaler" data-action="signaler-c7">${t('cl.c7.signaler')}</button>` : '',
    s.codeALArrivee === true && !atDoor
      ? `<div class="cl-c7-frais" data-role="code-a-larrivee" role="status">${t('cl.suivi.code_a_larrivee')}</div>`
      : '',
    codeCalme ? `<button class="cl-c7-btn cl-c7-plus" data-action="voir-code">${SUIVI.voirCode}</button>` : '',
    relanceCalme ? `<button class="cl-c7-btn cl-c7-plus" data-action="verifier-suivi">${t('cl.c7.actualiser')}</button>` : '',
    canSim ? `<button class="cl-sim" data-action="simuler">▶ ${tf('cl.demo.simuler', { etape: SIM_LABELS[s.step] ?? '' })}</button>` : '',
    '<div class="cl-c7-actions">',
    `<button class="cl-c7-btn" data-action="ouvrir-protections">${t('cl.protections.titre')}</button>`,
    atDoor ? '' : `<button class="cl-c7-btn cl-c7-report" data-action="signaler-c7">${t('cl.c7.signaler')}</button>`,
    '</div>',
    `<div class="cl-footnote">${SUIVI.gps}</div>`,
    '</div>',
  ].join('');
}

/* ----------------------------------------------------------------- C8 ---- */

export interface C8State {
  readonly door: DoorEtat;
  readonly pay: ModePaiement;
  readonly reason: string | null;
  /**
   * SP4.2b — what she still owes at the door, as the SERVER split it for her
   * mode. `undefined` ⇒ no split to speak for, and the screen shows no figure
   * rather than a guessed one (SP3.3b1's rule, third screen to obey it).
   * `0` ⇒ everything is paid, and nothing on this page asks her to pay.
   */
  readonly duAlaPorte?: number | undefined;
  /**
   * COLIS-FOURNISSEUR-1 — this article travels in a package: its articles,
   * and the ones the rider recorded as given back. She pays ONCE, for the rest.
   */
  readonly colis?: {
    readonly articles: readonly { readonly orderId: string; readonly nom: string }[];
    readonly rendus: readonly string[];
    readonly indisponibles: readonly string[];
  } | undefined;
  /** COLIS-FOURNISSEUR-1 — the one amount the service asked the operator for, once it answered. */
  readonly montantPorte?: number | undefined;
  /** The automatic checks have stopped with the door still owed: she may ask again, or retry. */
  readonly relance?: boolean | undefined;
  /** Every door try is used: the failure card offers only « Vérifier à nouveau ». */
  readonly epuisee?: boolean | undefined;
  /** The door payment is on its way to the service, unanswered. */
  readonly envoi?: boolean | undefined;
  /** Her order could not be read just now (the tracking's offline line). */
  readonly horsPortee?: boolean | undefined;
}

export function renderC8(m: ClienteProduit, _q: ClienteQuote | null, s: C8State): string {
  // THE SERVER'S OWN BYTE for what is owed at the door, never `produitFcfa`
  // re-read as if the two were the same thing. They are equal by §5.5 today;
  // the day a mode splits differently, this screen must follow the split.
  const produitStr = s.duAlaPorte === undefined ? '' : fmtFCFA(s.duAlaPorte);
  // COLIS-FOURNISSEUR-1 — a package's payment is its own figure, stated by the
  // service once it answered; before that, no figure at all (never one article's).
  const montantStr = s.colis !== undefined ? (s.montantPorte === undefined ? '' : fmtFCFA(s.montantPorte)) : produitStr;
  let body: string;
  if (s.door === 'accepted' && s.envoi === true) {
    // « Envoi » until the service answers — the operator sentence waits for a
    // request that exists (C5's sending screen, at her door).
    body = [
      '<div class="cl-sub" data-etat="envoi-porte">',
      `<div class="cl-sub-overline">${t('cl.c5.envoi_overline')}</div>`,
      `<div class="cl-sub-title">${t('cl.c5.envoi_titre')}</div>`,
      `<div class="cl-sub-body">${montantStr === '' ? t('cl.porte.envoi_corps') : tf('cl.c5.envoi_corps', { X: `<b>${montantStr}</b>` })}</div>`,
      '<div class="cl-bar-track"><div class="cl-bar-fill"></div></div>',
      '</div>',
    ].join('');
  } else if (s.door === 'accepted') {
    body = [
      '<div class="cl-door-pay" data-etat="paiement-porte">',
      `<div class="cl-prov-phone">${iconPhone(30)}</div>`,
      `<div class="cl-prov-title">${OPERATEUR.porteTitre}</div>`,
      s.colis !== undefined && montantStr === '' ? '' : `<div class="cl-prov-body">${phraseOperateur(montantStr)}</div>`,
      s.horsPortee === true ? `<div class="cl-conf-horsportee" data-role="porte-hors-portee">${SUIVI.horsPortee}</div>` : '',
      `<div class="cl-prov-wait"><span class="cl-prov-dots"><span class="cl-prov-dot"></span><span class="cl-prov-dot"></span><span class="cl-prov-dot"></span></span><span>${OPERATEUR.attente}</span></div>`,
      `<div class="cl-prov-law">${OPERATEUR.porteLoi}</div>`,
      // THE OPERATOR IS SILENT, NOT REFUSING: the waiting screen stays, and
      // she gets the two ways on — ask again, or try the payment again.
      s.relance === true
        ? `<button class="cl-conf-relance" data-action="verifier-porte">${CONFIRMATION.attenteAction}</button>` +
          `<button class="cl-conf-relance" data-action="reessayer-porte">${PORTE.echecAction}</button>`
        : '',
      '</div>',
    ].join('');
  } else if (s.door === 'echec') {
    // THE OPERATOR DID NOT TAKE IT. No blame, no code, and — as on C6's own
    // failure — NO claim that nothing was debited: the amount-divergence fault
    // reaches this state with the money possibly already collected.
    body = [
      '<div class="cl-door-echec" data-etat="porte-echec">',
      `<div class="cl-conf-ring cl-conf-ring-echec">${iconFlag(32)}</div>`,
      // The page keeps ONE main heading (its step title): this card titles under it.
      `<h2 class="cl-conf-title cl-conf-title-pending">${PORTE.echecTitre}</h2>`,
      // Every try used: a retry would be refused again, so she is sent to the
      // rider, and her order can still be read in case the payment landed.
      `<div class="cl-conf-body cl-conf-body-max">${s.epuisee === true ? PORTE.epuiseCorps : PORTE.echecCorps}</div>`,
      s.epuisee === true
        ? `<button class="cl-cta cl-cta-echec" data-action="verifier-porte">${CONFIRMATION.attenteAction}</button>`
        : `<button class="cl-cta cl-cta-echec" data-action="reessayer-porte">${PORTE.echecAction}</button>`,
      '</div>',
    ].join('');
  } else if (s.door === 'report') {
    body = [
      '<div data-etat="signalement">',
      `<div class="cl-report-title">${t('cl.c8.report_titre')}</div>`,
      `<div class="cl-report-sub">${t('cl.c8.report_sous')}</div>`,
      '<div class="cl-reasons">',
      inspectionPour(m.category).motifs
        .map((r) => `<button class="cl-reason${s.reason === r ? ' cl-reason-on' : ''}" data-action="motif" data-motif="${esc(r)}">${r}</button>`)
        .join(''),
      '</div>',
      s.reason
        ? [
            // Her phone records nothing: she shows the rider, who notes it. The
            // money line follows the server's split, not a mode the screen
            // defaulted (a panier article's tracking has none): nothing owed
            // at the door ⇒ her prepaid money comes back; owed, or not yet
            // read ⇒ she pays nothing more, true either way.
            `<div class="cl-report-note" data-role="report-note">${s.duAlaPorte === 0 ? t('cl.c8.report_note') : t('cl.c8.report_note_porte')}</div>`,
            `<button class="cl-report-cta" data-action="retour-inspection">${t('cl.c8.report_cta')}</button>`,
          ].join('')
        : '',
      '</div>',
    ].join('');
  } else {
    // §6.2's row for THIS product — or the conservative one when we do not know.
    const rangee = inspectionPour(m.category);
    // The variant she actually bought, appended to whichever size/pointure line
    // the row carries, so « la bonne taille » names the size on her order.
    const variante = m.variant;
    const checklist = variante === undefined
      ? rangee.verifier
      : rangee.verifier.map((c) =>
          /taille|pointure/i.test(c) ? tf('cl.c8.ligne_variante', { ligne: c, variante: esc(varianteCourte(variante)) }) : c,
        );
    body = [
      '<div data-etat="inspection">',
      `<div class="cl-door-title">${t('cl.c8.porte_titre_1')}<br>${s.duAlaPorte === 0 ? t('cl.c8.porte_titre_paye') : t('cl.c8.porte_titre_2')}</div>`,
      `<div class="cl-door-sub">${t('cl.c8.porte_sous')}</div>`,
      // REDESIGN-R4 B47 — what she checks, named; and what a look at the door
      // can never prove, said before she chooses (no authenticity or
      // performance promise).
      `<div class="cl-check-titre">${t('cl.c8.verifier_titre')}</div>`,
      '<div class="cl-checklist">',
      checklist.map((c) => `<div class="cl-check-row">${iconCheckSquare(17)}<span>${c}</span></div>`).join(''),
      '</div>',
      `<div class="cl-door-garantie" data-role="sans-garantie">${t('cl.c8.sans_garantie')}</div>`,
      s.colis !== undefined
        ? renderColisPorte(s.colis, s.duAlaPorte === 0)
        : s.pay !== 'A' && s.duAlaPorte !== undefined && s.duAlaPorte > 0
          ? `<div class="cl-owing" data-role="owing"><span>${PORTE.resteAPayer}</span><b>${uniteSecable(produitStr)}</b></div>`
          : '',
      '<div class="cl-door-paths">',
      `<button class="cl-door-good" data-action="porte-bon"${s.colis !== undefined && s.colis.articles.every((a) => s.colis!.rendus.includes(a.orderId)) ? ' disabled' : ''}>${t('cl.c8.tout_bon')}</button>`,
      `<button class="cl-door-bad" data-action="porte-probleme">${t('cl.c8.un_probleme')}</button>`,
      '</div>',
      // §6.2's THIRD column, said before she chooses — what a refusal will NOT
      // be honoured for. « Opened-then-refused … without seller fault →
      // buyer-fault » is the rule this line exists to keep out of her way.
      `<div class="cl-door-risque" data-role="risque">${rangee.risque}</div>`,
      `<div class="cl-door-equal">${t('cl.c8.egalite')}</div>`,
      '</div>',
    ].join('');
  }
  return [
    '<div class="cl-screen" data-screen="C8">',
    stepHead('retour-c7', t('cl.c8.titre')),
    body,
    '</div>',
  ].join('');
}

/**
 * COLIS-FOURNISSEUR-1 — « Dans ce colis »: each article, and what the RIDER
 * recorded for it — she tells him what she gives back, and his record is the
 * only one (verifier M3/M4: a second choice on her phone could only disagree
 * with his). She pays once, for what she keeps (decision d); once it is paid,
 * what she gives back comes back to her instead. No franc is added here: the
 * one amount is the service's, said on the operator screen.
 */
function renderColisPorte(c: {
  readonly articles: readonly { readonly orderId: string; readonly nom: string }[];
  readonly rendus: readonly string[];
  readonly indisponibles: readonly string[];
}, paye: boolean): string {
  const tousRendus = c.articles.every((a) => c.rendus.includes(a.orderId));
  // An article the supplier did not have was never in her hands: « tout rendu » would not be true.
  const aucunIndisponible = c.articles.every((a) => !c.indisponibles.includes(a.orderId));
  return [
    '<div class="cl-panier-colis" data-role="colis-porte">',
    `<div class="cl-door-sub">${t('cl.c8.colis_titre')}</div>`,
    `<div class="cl-panier-suivi-note">${paye ? t('cl.c8.colis_sous_paye') : t('cl.c8.colis_sous')}</div>`,
    c.articles
      .map((a) => {
        const rendu = c.rendus.includes(a.orderId);
        const indisponible = c.indisponibles.includes(a.orderId);
        return [
          `<div class="cl-panier-ligne" data-role="colis-article" data-etat="${indisponible ? 'indisponible' : rendu ? 'rendu' : paye ? 'paye' : 'a-payer'}">`,
          `<div class="cl-panier-nom"><v>${esc(a.nom)}</v></div>`,
          `<span class="cl-panier-suivi-note">${indisponible ? t('cl.c8.colis_indisponible') : rendu ? t('cl.c8.colis_rendu') : paye ? t('cl.c8.colis_paye') : t('cl.c8.colis_a_payer')}</span>`,
          '</div>',
        ].join('');
      })
      .join(''),
    tousRendus
      ? `<div class="cl-panier-suivi-note" data-role="colis-aucun">${paye ? t('cl.c8.colis_aucun_paye') : aucunIndisponible ? t('cl.c8.colis_aucun') : t('cl.c8.colis_rien_a_payer')}</div>`
      : '',
    '</div>',
  ].join('');
}

/* ----------------------------------------------------------------- C9 ---- */

/**
 * ═══ VRAI-SUIVI — C9 SPEAKS FOR A REAL CODE, OR HONESTLY WAITS ═══
 *
 * REAL PATH (`reel: true`): the figure is the SERVICE'S OWN code, fetched from
 * the remise route with her bearer ref — the `CODE_REMISE` demo constant is
 * unrenderable here by construction (this branch never reads it). No code yet
 * ⇒ the honest waiting card: before the rider arrives it says WHEN the code
 * will exist (at arrival — the founder's 2026-08-10 ruling; the old caption
 * tied it to payment confirmation, which was never the fact that reveals it);
 * once arrived but not yet fetched, it says the rider is there and offers one
 * manual retry.
 *
 * DEMO PATH: the pixel behaviour, plus the label that says the code is a
 * demonstration — a demo figure with no label is a mock impersonating proof.
 */
export function renderC9(o: {
  revealed: boolean;
  reel?: boolean | undefined;
  code?: string | undefined;
  arrivee?: boolean | undefined;
  /** The automatic reads stopped after a run of failures (B50 « Actualiser la remise »). */
  relance?: boolean | undefined;
  /** Her one read is on the wire. */
  lecture?: boolean | undefined;
  /** The problem choices can open from here (B51). */
  signaler?: boolean | undefined;
}): string {
  const reel = o.reel === true;
  const figure = reel ? (o.code !== undefined ? codeAffiche(o.code) : undefined) : o.revealed ? CODE_REMISE : undefined;
  const body = figure !== undefined
    ? [
        '<div class="cl-code-revealed" data-role="code-revele">',
        `<div class="cl-code-overline">${t('cl.c9.preuve_overline')}</div>`,
        '<div class="cl-code-card">',
        '<div class="cl-code-tick cl-code-tick-tl"></div><div class="cl-code-tick cl-code-tick-tr"></div><div class="cl-code-tick cl-code-tick-bl"></div><div class="cl-code-tick cl-code-tick-br"></div>',
        `<div class="cl-code-figure">${esc(figure)}</div>`,
        '</div>',
        `<div class="cl-code-proof">${t('cl.c9.preuve')}</div>`,
        `<div class="cl-code-how">${t('cl.c9.comment')}</div>`,
        reel ? '' : `<div class="cl-code-how" data-role="code-demo">${SUIVI.codeDemo}</div>`,
        // REPRISE-PWA (verifier MINOR, 2026-08-13): the old sentence promised
        // « même sans réseau » — but the code is DELIBERATELY never stored on
        // the phone, so a refresh without network cannot bring it back. The
        // sentence now says the true bound: it stays as long as this screen
        // does.
        `<div class="cl-code-kept">${iconShieldCheck(15, 1.9)}${t('cl.c9.garde')}</div>`,
        '</div>',
      ].join('')
    : [
        '<div class="cl-code-hidden" data-role="code-cache">',
        iconLock(34, 1.7),
        '<div class="cl-code-dots">••• •••</div>',
        `<div class="cl-code-hidden-body">${reel && o.arrivee === true ? SUIVI.c9Arrivee : SUIVI.c9Attente}</div>`,
        // Arrived and still no code — the fetch may have missed once; one
        // manual ask, on her word, exactly the C6 relance shape.
        reel && o.arrivee === true
          ? `<button class="cl-conf-relance" data-action="verifier-code">${SUIVI.verifier}</button>`
          : '',
        '</div>',
      ].join('');
  // B50 — after the code: the page says when it stopped following the handover
  // and offers one read; then the problem road (B51), as on every door step.
  const relance = reel && o.relance === true
    ? [
        `<div class="cl-c7-frais" data-role="c9-relance" role="status">${t('cl.c9.relance')}</div>`,
        o.lecture === true
          ? `<button class="cl-cta cl-cta-off" data-action="verifier-suivi" disabled aria-busy="true">${t('cl.c7.actualisation')}</button>`
          : `<button class="cl-cta" data-action="verifier-suivi">${t('cl.c9.actualiser')}</button>`,
      ].join('')
    : '';
  return [
    '<div class="cl-screen" data-screen="C9">',
    stepHead('retour-c7', t('cl.c9.titre')),
    body,
    relance,
    o.signaler === true ? `<button class="cl-door-bad cl-c7-signaler" data-action="signaler-c9">${t('cl.c7.signaler')}</button>` : '',
    '</div>',
  ].join('');
}

/**
 * ═══ C10 — MERCI. The delivery is finished, and the screen says so and stops ═══
 *
 * Founder, 2026-08-12: « once delivery and everything is confirmé on the buyer's
 * payment pwa … make it close nicely and return to the initial state … and a
 * thank you screen for buyer's pwa. »
 *
 * WHAT IT REPLACES: C7 grew a « C'est terminé » button when `livree` landed, on
 * a screen still laid out as a six-step timeline. The order was over and the
 * screen still read as waiting. This is the ending it never had.
 *
 * §5, and the restraint is the point: ONE primary action, the fact stated
 * plainly before any warmth, and NO confetti — « celebration with dignity ».
 * The proof line is here because the question this screen provokes is « and if
 * something is wrong tomorrow? »; the answer is that the order and its evidence
 * live on the service, not in this screen she is about to close.
 */
export function renderC10(o: { produit?: C7State['produit']; commande?: string | undefined } = {}): string {
  return [
    '<div class="cl-screen" data-screen="C10">',
    '<div class="cl-merci">',
    `<div class="cl-merci-sceau">${iconShieldCheck(34, 1.8)}</div>`,
    `<div class="cl-merci-titre">${SUIVI.merciTitre}</div>`,
    `<div class="cl-merci-corps">${SUIVI.merciCorps}</div>`,
    // REDESIGN-R4 B55 — which order ended: the phone's own memory of it, never
    // a read (a finished order must not depend on one).
    carteCommande(o.produit, o.commande !== undefined && o.commande !== '' ? o.commande : undefined),
    `<div class="cl-merci-preuve">${SUIVI.merciPreuve}</div>`,
    `<button class="cl-cta" data-role="merci-fermer" data-action="suivi-terminer">${SUIVI.merciFermer}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/* ------------------------------------------------------------ C2 sheet --- */

export function renderSheet(): string {
  const row = (icon: string, titre: string, detail: string): string =>
    `<div class="cl-prot-row"><span class="cl-prot-ic">${icon}</span><div><div class="cl-prot-t">${titre}</div><div class="cl-prot-d">${detail}</div></div></div>`;
  return [
    '<div class="cl-scrim" data-action="fermer-protections">',
    '<div class="cl-sheet" data-screen="C2" data-role="sheet" data-action="sheet-noop">',
    '<div class="cl-grabber"></div>',
    `<div class="cl-sheet-title">${t('cl.protections.titre')}</div>`,
    row(iconEye(19), t('cl.c2.inspecter_titre'), t('cl.c2.inspecter_detail')),
    row(iconShieldCheck(19, 1.8), t('cl.c2.remboursement_titre'), t('cl.c2.remboursement_detail')),
    row(iconLock(18, 1.8), t('cl.c2.numero_titre'), t('cl.c2.numero_detail')),
    row(iconKey(18), t('cl.c2.code_titre'), t('cl.c2.code_detail')),
    `<button class="cl-sheet-cta" data-action="fermer-protections-cta">${t('cl.c2.fermer')}</button>`,
    '</div></div>',
  ].join('');
}

/* ------------------------------------------------------------- galerie --- */

/**
 * RESELLER-UX-2 item 4 — the FULL photo gallery, opened from C1's photo frame.
 * Every capture on the wire (hero + proof), one at a time over solid ink, with
 * « Précédente / Suivante » at the ends disabled (no wrap — she always knows
 * where she is) and the « {n} sur {N} » counter. One close action.
 */
/**
 * THE SLIDES, in order — the CLIP FIRST when there is one, then every capture.
 *
 * FOUNDER REPORT 2026-08-03: « the video is previewing but when I tap to view
 * entirely it becomes a photo and I do not see the video. » Exactly right, and
 * the cause was here: this gallery was built from `assetRefs` alone, so tapping
 * the PLAYING clip opened a viewer that had never heard of it and landed on the
 * hero photograph. The clip was the one thing the tap promised and the one
 * thing the gallery could not show.
 *
 * THE CLIP LEADS because it is what the buyer just tapped — arriving on slide 2
 * to hunt for it would be its own small betrayal. The photographs keep their
 * order behind it, so « n sur N » still counts the same captures plus the clip,
 * and no new word appears on screen: the counter already says everything.
 *
 * Exported for the pins: a viewer's slide list is worth asserting directly.
 */
export function galerieSlides(m: ClienteProduit): readonly { readonly kind: 'clip' | 'photo'; readonly src: string }[] {
  const refs = photosMontrees(m);
  const clip = m.videoRef !== undefined && m.videoRef !== '' ? m.videoRef : undefined;
  return [
    ...(clip !== undefined ? [{ kind: 'clip' as const, src: clip }] : []),
    ...refs.map((src) => ({ kind: 'photo' as const, src })),
  ];
}

export function renderGalerie(m: ClienteProduit, idx: number): string {
  const slides = galerieSlides(m);
  const shown = Math.min(Math.max(idx, 0), Math.max(0, slides.length - 1));
  const slide = slides[shown];
  if (slide === undefined) return '';
  // The clip gets CONTROLS here and nowhere else: this is the full view the
  // buyer asked for by tapping, so she may scrub, pause, and unmute — the card
  // preview stays a silent, controlless loop. Still muted on arrival, because
  // that is what lets it start playing at all, and sound in a market should be
  // her decision rather than a surprise.
  const scene =
    slide.kind === 'clip'
      ? `<video class="cl-galerie-img" data-role="galerie-video" src="${esc(slide.src)}" controls autoplay muted playsinline loop preload="metadata"></video>`
      : `<img class="cl-galerie-img" src="${esc(slide.src)}" alt="" decoding="async" draggable="false">`;
  return [
    `<div class="cl-galerie" data-role="galerie" role="dialog" aria-modal="true" aria-label="${t('cl.galerie.titre')}">`,
    '<div class="cl-galerie-top">',
    `<span class="cl-galerie-titre">${esc(m.productName)}</span>`,
    `<button class="cl-galerie-fermer" data-action="galerie-fermer">${t('cl.galerie.fermer')}</button>`,
    '</div>',
    `<div class="cl-galerie-scene">${scene}</div>`,
    '<div class="cl-galerie-bas">',
    `<button class="cl-galerie-nav" data-action="galerie-precedente"${shown === 0 ? ' disabled' : ''}>${t('cl.galerie.precedente')}</button>`,
    `<span class="cl-galerie-compteur" data-role="galerie-compteur">${tf('cl.galerie.compteur', { n: String(shown + 1), total: String(slides.length) })}</span>`,
    `<button class="cl-galerie-nav" data-action="galerie-suivante"${shown === slides.length - 1 ? ' disabled' : ''}>${t('cl.galerie.suivante')}</button>`,
    '</div>',
    '</div>',
  ].join('');
}

/* -------------------------------------------------------------- toasts --- */

export function renderToasts(toasts: ReadonlyArray<{ id: number; m: string }>): string {
  if (toasts.length === 0) return '';
  // ANNONCES-1 — the screen reader hears the note once, from the status line.
  return `<div class="cl-toasts" aria-hidden="true">${toasts.map((t) => `<div class="cl-toast">${esc(t.m)}</div>`).join('')}</div>`;
}
