/**
 * HISTOIRE-COMMANDE-1 — EVERY WORD ONE ORDER'S STORY CAN SAY, closed, and here
 * only. The founder's console (Boutik+) writes one French sentence for each;
 * its own test reads this file, so the day a word is added here is the day
 * that test asks for its sentence.
 *
 * NO IMPORT: that test reads it from a bare clone of this repository. Lists
 * another file already closes (the rule book's, the order's own types) are
 * written out here and held equal to them by `test/histoire-mots.test.ts`.
 */

/**
 * What the story says in place of a word that is in none of these lists — a
 * record's, or another app's: never the word itself, which nobody could read.
 */
export const AUTRE = 'autre';

export const MOTS_HISTOIRE = {
  /** Where the order stands. */
  etat: ['quote_issued', 'reserved', 'payment_pending', 'paid', 'confirmed', 'payment_failed', 'cancelled', 'refunded'],
  /** The payment at her door: nothing due there, due, or paid. */
  porte: ['none', 'due', 'paid'],
  fait: [
    'commande_creee',
    'paiement_demande',
    'paiement_echoue',
    'paiement_recu_apres_echec',
    'paiement_confirme',
    'commande_confirmee',
    'fournisseur_accepte',
    'fournisseur_refuse',
    'colis_pret',
    'enlevement_refuse',
    'livreur_parti',
    'livreur_arrive',
    'paiement_porte_demande',
    'paiement_porte_confirme',
    'paiement_porte_ferme_recu',
    'paiement_porte_ferme_rendu',
    'livraison_validee',
    'livraison_refusee',
    'colis_perdu',
    'remboursement_ouvert',
    'remboursement_confirme',
    'lien_proche_decide',
    'lien_proche_conteste',
    'lien_proche_tranche',
    'a_verifier',
    'coordonnees_effacees',
  ],
  /** How the provider answered a payment the order asked for (`paiement_demande`, `paiement_porte_demande`). */
  issue: ['pending', 'accepted', 'timeout', 'idempotency_key_amount_mismatch', 'provider_amount_divergence'],
  /** Why, by the fact that says it: a fact not named here never carries a reason. */
  raison: {
    paiement_echoue: ['charge_rejected', 'charge_timeout', 'webhook_never_arrived'],
    enlevement_refuse: ['refus_enlevement'],
    livraison_refusee: ['refus_justifie', 'refus_acheteur', 'livraison_rejetee'],
    remboursement_ouvert: [
      'refus_justifie',
      'refus_acheteur',
      'livraison_rejetee',
      'refus_fournisseur',
      'refus_enlevement',
      'colis_perdu',
      'paiement_apres_echec',
      // No refund was decided, and why.
      'pas_paye',
      'livraison_acceptee',
      'refus_illisible',
    ],
    lien_proche_decide: ['clear', 'held_for_review', 'auto_void'],
    lien_proche_tranche: ['clear', 'violation'],
    a_verifier: [
      'stuck_paiement',
      'stuck_fournisseur',
      'stuck_remboursement',
      'stuck_paiement_porte',
      'stuck_paiement_echoue',
      'stuck_financement_sera',
      'stuck_code_sera',
      'genuine_webhook_after_local_failure',
      'conflicting_provider_confirmation',
      'webhook_names_foreign_charge',
      'provider_amount_contradicts_quote',
      'door_confirmation_without_door_pending_order',
      'webhook_names_foreign_refund',
      'provider_refund_contradicts_request',
      'conflicting_provider_refund',
      'provider_refused_refund',
      'refusal_fact_unreadable',
      'eligibility_before_funded_legs',
      'eligibility_after_refund',
      'reservation_held_after_payment_failure',
      'confirmed_without_funded_checkout_leg',
      'escrow_without_paid_order',
      'door_projection_diverges_from_escrow',
      'obligations_on_refunded_order',
      'obligations_without_confirmed_order',
      'obligations_while_door_leg_due',
      'obligation_diverges_from_quote',
      'provider_charge_unmatched_in_ledger',
      'provider_amount_diverges_from_ledger',
      'ledger_leg_unmatched_at_provider',
      'refunded_order_leg_unrefunded',
    ],
  },
  /** Whose fault Séra recorded (`enlevement_refuse`, `livraison_refusee`). */
  faute: ['seller', 'sera', 'payment_provider', 'buyer', 'platform_system', 'unresolved'],
  /** What is owed to the supplier or the seller: where it stands, and why it is held. */
  du: {
    etat: ['Locked', 'Pending', 'Eligible', 'Payable', 'Processing', 'Paid', 'Held', 'Failed'],
    retenues: ['related_party:held_for_review', 'related_party:auto_void', 'related_party:violation'],
  },
  /** The messages this order sends to the other apps, and to its own shop's books. */
  message: {
    message: [
      'boutik_commande',
      'sera_commande',
      'revendeuse_vente',
      'liste_offert',
      'sera_code',
      'sera_porte_reference',
      'sera_porte_paiement',
      'boutik_livree',
      'boutik_refusee',
      'boutik_perdue',
      'sera_annulation',
      'liste_plus_offert',
      'reservation_rendue',
      'stock_rendu',
    ],
    etat: ['pending', 'delivered', 'abandoned', 'unsendable'],
    reponse: ['accepted', 'refused'],
    raison: [
      // It stopped: the order will not travel, or not any more.
      'fournisseur_refuse',
      'course_refusee',
      'colis_perdu',
      // It could never leave: what it had to say was not on the order.
      'missing_fulfillment_fields',
      'event_not_canonical',
      // Séra's seal book heard it and refused it.
      'producer_actor_mismatch',
      'door_signal_invalid',
      'door_signal_course_settled',
      'door_leg_not_expected',
      'door_references_full',
      'command_id_reused_with_other_content',
      // Why what was set aside for her goes back.
      'payment_failed',
    ],
  },
} as const;
