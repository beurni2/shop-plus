import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FAULT_CLASSES, ORDER_STATUSES, RelatedPartyDecisionSchema, SETTLEMENT_OBLIGATION_STATES } from '@platform/contracts';
import { RELATED_PARTY_HOLD } from '@shop-plus/commerce-core';
import { describe, expect, it } from 'vitest';
import * as fichier from '../src/histoire-mots';

/**
 * HISTOIRE-COMMANDE-1 — the closed words, held to the code that writes them.
 *
 * `histoire-core.test.ts` proves the story says nothing outside these lists.
 * This file proves the other half: they hold every word the order can write,
 * so `autre` is only ever another app's word, or a record nobody knows. A new
 * word anywhere below turns this red here, before the founder's console meets it.
 */
const { MOTS_HISTOIRE: MOTS, AUTRE } = fichier;
const lire = (f: string): string => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8');
const sansCommentaires = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const COMMANDE = sansCommentaires(lire('../worker/order-do.ts'));
const GROUPE = sansCommentaires(lire('../worker/payment-group-do.ts'));
const RECIT = sansCommentaires(lire('../src/order-core.ts'));
const HISTOIRE = sansCommentaires(lire('../src/histoire-core.ts'));
const EPINE = sansCommentaires(lire('../../../packages/commerce-core/src/order-spine.ts'));
const PASSE = sansCommentaires(lire('../../../packages/commerce-core/src/reconcile.ts'));

const mots = (s: string): string[] => [...s.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
/** Every first group `motif` finds, each once; a motif that finds nothing proves nothing. */
const trouves = (s: string, motif: RegExp): string[] => {
  const v = [...s.matchAll(motif)].map((m) => m[1]!);
  expect(v.length, String(motif)).toBeGreaterThan(0);
  return [...new Set(v)];
};
/** The literal words of the one union `motif` captures. */
const union = (s: string, motif: RegExp): string[] => mots(trouves(s, motif).join(' '));
const memes = (liste: readonly string[], attendus: readonly string[]): void => {
  expect([...liste].sort()).toEqual([...new Set(attendus)].sort());
};

describe('one place, and nothing else in it', () => {
  it('the file imports nothing: the console’s own test reads it from a bare clone', () => {
    expect(lire('../src/histoire-mots.ts')).not.toMatch(/^\s*(import|export .* from)\b|\brequire\(/m);
    expect(Object.keys(fichier).sort()).toEqual(['AUTRE', 'MOTS_HISTOIRE']);
  });

  it('each list names a word once, and none of them is « autre »', () => {
    const listes: (readonly string[])[] = [];
    const parcourir = (v: unknown): void => {
      if (Array.isArray(v)) listes.push(v as string[]);
      else for (const w of Object.values(v as object)) parcourir(w);
    };
    parcourir(MOTS);
    expect(listes).toHaveLength(18);
    for (const l of listes) {
      expect(new Set(l).size, l.join(' ')).toBe(l.length);
      expect(l).not.toContain(AUTRE);
    }
  });
});

describe('the lists the rule book closes are the rule book’s', () => {
  it('where an order stands, whose fault, where money owed stands', () => {
    expect(MOTS.etat).toEqual(ORDER_STATUSES);
    expect(MOTS.faute).toEqual(FAULT_CLASSES);
    expect(MOTS.du.etat).toEqual(SETTLEMENT_OBLIGATION_STATES);
  });

  it('the family-link check, and what it holds back: every outcome but « clear », then the ruling against her', () => {
    expect(MOTS.raison.lien_proche_decide).toEqual(RelatedPartyDecisionSchema.shape.outcome.options);
    memes(MOTS.raison.lien_proche_tranche, union(EPINE, /interface RelatedPartyResolution \{[^}]*outcome: ([^;]+);/g));
    memes(MOTS.du.retenues, [
      ...RelatedPartyDecisionSchema.shape.outcome.options.filter((o) => o !== 'clear').map((o) => `${RELATED_PARTY_HOLD}${o}`),
      `${RELATED_PARTY_HOLD}violation`,
    ]);
    expect(trouves(EPINE, /holdObligation\([^`]*`\$\{RELATED_PARTY_HOLD\}([^`]+)`\)/g)).toEqual(['${decision.outcome}', 'violation']);
    expect(EPINE.match(/holdObligation\(/g), 'no other hold exists').toHaveLength(2);
  });
});

describe('the lists the order closes are the order’s', () => {
  it('the payment at her door', () => {
    memes(MOTS.porte, union(EPINE, /type DoorLegState = ([^;]+);/g));
  });

  it('how the provider answered: an order’s own tries, and a package’s at her door', () => {
    const siennes = union(COMMANDE, /interface AttemptRecord \{[\s\S]*?\n {2}outcome: ([^;]+);/g);
    const duColis = union(GROUPE, /const outcome = charge\.chargedAmount[^;]*\? ('provider_amount_divergence') :/g);
    memes(MOTS.issue, [...siennes, ...duColis]);
  });

  it('why a payment failed: the rule book’s words, and the causes the order writes when it ends an attempt itself', () => {
    const causes = union(RECIT, /const CHARGE_FAULTS = \[([^\]]+)\] as const;/g);
    memes(MOTS.raison.paiement_echoue, [...union(EPINE, /type PaymentFailureReason = ([^;]+);/g), ...causes]);
    // The one cause a payment made for several names in its notice.
    for (const cause of trouves(COMMANDE, /`ord-grp-fail-([a-z_]+)-\$\{/g)) expect(causes).toContain(cause);
  });

  it('why it was refused, and why money goes back, or was not decided', () => {
    const natures = trouves(EPINE, /readonly nature: '([a-z_]+)'/g);
    const lues = trouves(EPINE, /return \{ nature: '([a-z_]+)'/g);
    memes([...MOTS.raison.enlevement_refuse, ...MOTS.raison.livraison_refusee], lues);
    const decisions = union(COMMANDE, /interface RemboursementStocke \{[\s\S]*?decision: ([^;]+);/g);
    memes(MOTS.raison.remboursement_ouvert, [...natures, ...decisions.filter((d) => d !== 'ouvert')]);
  });

  it('every line « à vérifier » the order can raise', () => {
    memes(MOTS.raison.a_verifier, [
      ...trouves(EPINE, /(?:reconAlert|alerteEligibilite)\(\s*'([a-z_]+)'/g),
      ...trouves(EPINE, /alert: '([a-z_]+)'/g),
      ...trouves(PASSE, /mint\(\s*'([a-z_]+)'/g),
      ...trouves(COMMANDE, /(?:alerteEligibilite|alerteRemboursement)\(\s*'([a-z_]+)'/g),
      ...trouves(COMMANDE, /return '(stuck_[a-z_]+)'/g),
      // Her contest is said by his orders list alone: the story tells it as the fact it is (`lien_proche_conteste`).
      ...trouves(COMMANDE, /classe: '([a-z_]+)'/g).filter((c) => c !== 'commission_contestee'),
    ]);
  });

  it('every message it sends: each wire its alarm works is told, or is a payment told as facts', () => {
    const alarme = COMMANDE.slice(COMMANDE.indexOf('async alarm()'));
    /** The alarm's wires, and what the story calls each. */
    const FILS: Record<string, string | null> = {
      'flushLienAComparer()': 'comptes_lien_au_paiement',
      'flushLienADecider()': 'comptes_lien_a_la_livraison',
      'flushBoutikOutbox()': 'boutik_commande',
      'flushInscriptionRevendeuse()': 'revendeuse_vente',
      'flushSeraOutbox()': 'sera_commande',
      'flushSeraOutbox(SERA_ANNULATION_KEY)': 'sera_annulation',
      'flushBoutikDeliveredOutbox()': 'boutik_livree',
      'flushCustodyArmOutbox()': 'sera_code',
      'flushDoorReferenceOutbox()': 'sera_porte_reference',
      'flushDoorSignalOutbox()': 'sera_porte_paiement',
      'flushBoutikRefusedOutbox()': 'boutik_refusee',
      // Her refund, asked of the provider: opened, confirmed, or « à vérifier ».
      'flushRemboursement()': null,
      'flushBoutikLostOutbox()': 'boutik_perdue',
      'flushListeOffertOutbox()': 'liste_offert',
      'flushListePlusOffertOutbox()': 'liste_plus_offert',
      'flushReleaseOutbox()': 'reservation_rendue',
      'flushHoldReleaseOutbox()': 'stock_rendu',
      'flushNoteVocaleOutbox()': 'boutik_note_a_effacer',
    };
    memes(Object.keys(FILS), trouves(alarme.slice(0, alarme.indexOf('\n  }\n')), /this\.(flush\w+\([A-Z_]*\))/g));
    memes(MOTS.message.message, Object.values(FILS).filter((m) => m !== null));
    memes(MOTS.message.message, trouves(COMMANDE, /\['([a-z_]+)', (?:await rang\(|refusSera\]|r\]|rangDeLaNote\()/g));
  });

  it('where a message can stand, and what the far side can answer', () => {
    memes(MOTS.message.etat, union(COMMANDE, /status: ('pending' \| [^;]+);/g));
    memes(MOTS.message.reponse, union(COMMANDE, /outcome\?: ([^;]+);/g));
  });

  it('why a message stopped, could not leave, was refused, or carries a release', () => {
    const composition = RECIT.slice(RECIT.indexOf('export function composeOrderConfirmedEvent('));
    const corps = composition.slice(0, composition.indexOf('\n}\n'));
    const siennes = [
      ...union(COMMANDE, /type RaisonAbandon = ([^;]+);/g),
      ...trouves(corps, /reason: '([a-z_]+)'/g),
      ...union(COMMANDE, /DOOR_SIGNAL_VERDICTS: ReadonlySet<string> = new Set\(\[([^\]]+)\]\)/g),
      ...union(COMMANDE, /interface (?:HoldReleaseRow|ReleaseRow) \{[\s\S]*?\n {2}reason: ([^;]+);/g),
    ];
    // The rest is what Séra's seal book answers when a payment's reference is declared to it.
    const deSera = ['door_leg_not_expected', 'door_references_full', 'command_id_reused_with_other_content'];
    const deLaNote = trouves(HISTOIRE, /reason: '([a-z_]+)'/g);
    memes(MOTS.message.raison, [...siennes, ...deSera, ...deLaNote]);
  });
});
