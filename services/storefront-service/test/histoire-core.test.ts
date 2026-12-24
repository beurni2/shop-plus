import { describe, expect, it } from 'vitest';
import { chargeFaultInput, type OrderInput } from '../src/order-core';
import { composerHistoire, rangDeLaNote, type SourcesHistoire } from '../src/histoire-core';
import { MOTS_HISTOIRE } from '../src/histoire-mots';

/**
 * HISTOIRE-COMMANDE-1 — one order's story, composed from what the order keeps
 * (Execution Contract §8, item 8). The walks on the real Worker are in
 * `histoire-commande.e2e.test.ts`; here is what a walk cannot reach in one
 * sitting: every fact the story can tell, records that no longer read, and
 * what must never come out whatever a record holds.
 */

const ORD = 'ord-q-1';
/** One instant per fact, a minute apart, so the order of the story is readable. */
const t = (minute: number): string => `2026-12-24T10:${String(minute).padStart(2, '0')}:00.000Z`;

const evenement = (name: string, minute: number, payload: Record<string, unknown>, correlation = `corr-${ORD}`) => ({
  name,
  envelope: { command_id: `cmd-${name}-${minute}`, correlation_id: correlation, aggregateVersion: 1, actor: 'payment-provider:sandbox', serverTime: t(minute), version: '1' },
  payload,
});
const recu = (name: string, minute: number, amount: number, order = ORD) =>
  evenement(name, minute, {
    provider: 'sandbox-provider', payment_attempt_id: 'cle-secrete-1', collectRef: 'collect-cle-secrete-1', amount, fee: 0, status: 'held', order_id: order, redelivery: false,
  });

const PARTS = { groupId: 'grp-1', correlationId: 'corr-grp-1', parts: [{ orderId: ORD, amount: 1_000 }, { orderId: 'ord-q-2', amount: 700 }] };

function sources(autres: Partial<SourcesHistoire> = {}): SourcesHistoire {
  return {
    origin: {
      orderId: ORD, quoteId: 'q-1', correlationId: `corr-${ORD}`, issueCommandId: 'issue-1', actor: 'storefront-service:order', createdAt: t(0), supplierRef: '',
    },
    etat: 'confirmed',
    porte: 'none',
    chaine: { quote_id: 'q-1', reservation_id: 'res-1', payment_attempt_id: 'pay-2' },
    tentativesFinies: [],
    journal: [],
    dus: [],
    tentatives: [],
    tentativesPorte: [],
    aVerifier: [],
    aVerifierCoupees: 0,
    messages: [],
    ...autres,
  };
}
const raconte = (autres: Partial<SourcesHistoire>) => composerHistoire(sources(autres)).faits;
/** The one fact these sources add to « created ». */
const seul = (autres: Partial<SourcesHistoire>) => {
  const faits = raconte(autres);
  expect(faits, JSON.stringify(faits)).toHaveLength(2);
  expect(faits[0]).toEqual({ le: t(0), fait: 'commande_creee' });
  return faits[1]!;
};
const log = (...entrees: OrderInput[]): Partial<SourcesHistoire> => ({ journal: entrees });

describe('every fact the story can tell, from the record that holds it', () => {
  /** One record per fact; the last test asks that the closed list and this table name the same facts. */
  const CAS: [string, Partial<SourcesHistoire>, Record<string, unknown>][] = [
    ['paiement_demande', { tentatives: [{ requestedAt: t(1), amount: 12_500, outcome: 'accepted' }] }, { le: t(1), montant: 12_500, issue: 'accepted' }],
    ['paiement_echoue', log({ kind: 'fail', command_id: 'f', actor: 'a', serverTime: t(2), reason: 'charge_timeout' }), { le: t(2), raison: 'charge_timeout' }],
    ['paiement_confirme', log({ kind: 'provider', event: recu('payment.checkout_leg_confirmed.v1', 3, 12_500) }), { le: t(3), montant: 12_500 }],
    ['commande_confirmee', log({ kind: 'confirm', command_id: 'c', actor: 'a', serverTime: t(4) }), { le: t(4) }],
    ['paiement_recu_apres_echec', log({ kind: 'provider_apres_echec', event: recu('payment.checkout_leg_confirmed.v1', 5, 12_500), expectedProviderKey: 'cle-secrete-1' }), { le: t(5), montant: 12_500 }],
    ['fournisseur_accepte', { preparation: { acceptedAt: t(6) } }, { le: t(6) }],
    ['colis_pret', { preparation: { readyAt: t(7) } }, { le: t(7) }],
    ['fournisseur_refuse', { refusFournisseurLe: t(8) }, { le: t(8) }],
    ['enlevement_refuse', { refusSera: evenement('delivery.refused.v1', 9, { order_id: ORD, task_id: 'task-1', rejection: 'pickup_refusal', fault_class: 'seller' }) }, { le: t(9), raison: 'refus_enlevement', faute: 'seller' }],
    ['livreur_parti', { trajet: { departedAt: t(10) } }, { le: t(10) }],
    ['livreur_arrive', { trajet: { arrivedAt: t(11) } }, { le: t(11) }],
    ['paiement_porte_demande', { tentativesPorte: [{ requestedAt: t(12), amount: 11_500, outcome: 'accepted' }] }, { le: t(12), montant: 11_500, issue: 'accepted' }],
    ['paiement_porte_confirme', log({ kind: 'door_provider', event: recu('payment.door_leg_confirmed.v1', 13, 11_500) }), { le: t(13), montant: 11_500 }],
    ['paiement_porte_ferme_recu', { porteDuGroupe: { tentatives: [], retours: [{ recuLe: t(13), montant: 17_500 }] } }, { le: t(13), montant: 17_500 }],
    ['livraison_validee', log({ kind: 'eligibility', event: evenement('delivery.validated.v1', 14, { order_id: ORD, task_id: 'task-1', validation_id: 'val-1', result: 'validated' }) }), { le: t(14) }],
    ['livraison_refusee', { refusSera: evenement('delivery.refused.v1', 15, { order_id: ORD, task_id: 'task-1', family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true }) }, { le: t(15), raison: 'refus_acheteur', faute: 'buyer' }],
    ['colis_perdu', { colisPerduLe: t(16) }, { le: t(16) }],
    ['remboursement_ouvert', { remboursement: { ouvertLe: t(17), decision: 'ouvert', refus: { nature: 'refus_acheteur', faultClass: 'buyer', fraisRetenus: true }, retenu: 1_000, lignes: [{ legType: 'checkout', amount: 1_500 }, { legType: 'door', amount: 10_000 }] } }, { le: t(17), montant: 11_500, retenu: 1_000, raison: 'refus_acheteur' }],
    ['remboursement_confirme', log({ kind: 'refund_provider', event: evenement('payment.refund_confirmed.v1', 18, { provider: 'sandbox-provider', refund_key: 'cle-retour-1', refundRef: 'refund-cle-retour-1', collectRef: 'collect-cle-secrete-1', amount: 11_500, fee: 0, status: 'refunded', order_id: ORD, redelivery: false }), attendus: [] }), { le: t(18), montant: 11_500 }],
    ['lien_proche_decide', log({ kind: 'related_party', decision: { orderId: ORD, outcome: 'held_for_review', signals: {}, policyVersion: 'v1', decidedAt: t(19) } as never }), { le: t(19), raison: 'held_for_review' }],
    ['lien_proche_conteste', log({ kind: 'related_party_appeal', appeal: { at: t(20), texte: 'C’est ma cousine, elle a payé elle-même.' } }), { le: t(20) }],
    ['lien_proche_tranche', log({ kind: 'related_party_resolution', resolution: { at: t(21), outcome: 'clear' } }), { le: t(21), raison: 'clear' }],
    ['a_verifier', { aVerifier: [{ classe: 'stuck_paiement', le: t(22) }] }, { le: t(22), raison: 'stuck_paiement' }],
    ['coordonnees_effacees', { effaceLe: t(23) }, { le: t(23) }],
  ];

  it.each(CAS)('%s', (nom, source, attendu) => {
    expect(seul(source)).toEqual({ fait: nom, ...attendu });
  });

  it('paiement_porte_ferme_rendu — never without the money first said received', () => {
    expect(raconte({ porteDuGroupe: { tentatives: [], retours: [{ recuLe: t(13), montant: 17_500, renduLe: t(15) }] } }).slice(1)).toEqual([
      { le: t(13), fait: 'paiement_porte_ferme_recu', montant: 17_500 },
      { le: t(15), fait: 'paiement_porte_ferme_rendu', montant: 17_500 },
    ]);
  });

  it('the closed list names these facts and the creation, and nothing else: the console can have one sentence for each', () => {
    expect([...MOTS_HISTOIRE.fait].sort()).toEqual(['commande_creee', 'paiement_porte_ferme_rendu', ...CAS.map(([nom]) => nom)].sort());
  });

  it('a package’s door payment is asked by the payment of its articles: each ask is told on the article, beside any of its own', () => {
    const demande = (minute: number, outcome: string) => ({ requestedAt: t(minute), amount: 11_500, outcome });
    expect(raconte({ porteDuGroupe: { tentatives: [demande(6, 'timeout'), demande(9, 'accepted')], retours: [] } }).slice(1)).toEqual([
      { le: t(6), fait: 'paiement_porte_demande', montant: 11_500, issue: 'timeout' },
      { le: t(9), fait: 'paiement_porte_demande', montant: 11_500, issue: 'accepted' },
    ]);
  });

  it('a package’s door payment that did not answer is said, so the story never looks whole when it is not', () => {
    expect(composerHistoire(sources()).porteNonLue, 'an order with no such payment lacks nothing').toBe(false);
    expect(composerHistoire(sources({ porteDuGroupe: { tentatives: [], retours: [] } })).porteNonLue).toBe(false);
    expect(composerHistoire(sources({ porteDuGroupe: null })).porteNonLue).toBe(true);
  });

  it('« pending » is said of the last ask alone, and only while its payment is still awaited: one that ended unanswered, or was paid, has no answer to show', () => {
    const demandes = (n: number) => [1, 2].slice(0, n).map((minute) => ({ requestedAt: t(minute), amount: 12_500, outcome: 'pending' }));
    const issues = (autres: Partial<SourcesHistoire>) => raconte(autres).slice(1).map((f) => f.issue);
    expect(issues({ etat: 'payment_pending', tentatives: demandes(1) })).toEqual(['pending']);
    expect(issues({ etat: 'payment_pending', tentatives: demandes(2) }), 'she asked again: the first is over').toEqual([undefined, 'pending']);
    for (const etat of ['payment_failed', 'confirmed', 'refunded']) expect(issues({ etat, tentatives: demandes(1) }), etat).toEqual([undefined]);
    for (const porte of [(n: number) => ({ tentativesPorte: demandes(n) }), (n: number) => ({ porteDuGroupe: { tentatives: demandes(n), retours: [] } })]) {
      expect(issues({ porte: 'due', ...porte(1) })).toEqual(['pending']);
      expect(issues({ porte: 'due', ...porte(2) })).toEqual([undefined, 'pending']);
      expect(issues({ porte: 'paid', ...porte(1) }), 'paid at her door').toEqual([undefined]);
    }
  });

  it('a payment the order ended itself says its true cause, never that the provider refused it', () => {
    const fin = (fault: 'out_of_stock' | 'liste_deja_offert') => seul(log(chargeFaultInput({ fault, attemptId: 'pay-1', actor: 'a', serverTime: t(2) })));
    expect(fin('out_of_stock')).toEqual({ le: t(2), fait: 'paiement_echoue', raison: 'out_of_stock' });
    expect(fin('liste_deja_offert')).toEqual({ le: t(2), fait: 'paiement_echoue', raison: 'liste_deja_offert' });
    // Paid with others: the one payment names an article with no unit left in its notice, and nothing else.
    const avis = (command_id: string) => seul(log({ kind: 'fail', command_id, actor: 'a', serverTime: t(2), reason: 'charge_rejected' })).raison;
    expect(avis('ord-grp-fail-out_of_stock-gatt-1')).toBe('out_of_stock');
    expect(avis('ord-grp-fail-gatt-1')).toBe('charge_rejected');
    // A buyer writes her own command id: it can never pass for a cause.
    expect(avis('ord-fail-out_of_stock-x')).toBe('charge_rejected');
  });

  it('paid with others, an order never hears « accepted »: its ask is told without an answer, never as still waiting; a failure it did hear is told', () => {
    const groupe = { etat: 'payment_pending', origin: { ...sources().origin, groupe: PARTS } };
    const demande = (outcome: string) => ({ tentatives: [{ requestedAt: t(1), amount: 1_000, outcome }] });
    expect(seul({ ...groupe, ...demande('pending') })).toEqual({ le: t(1), fait: 'paiement_demande', montant: 1_000 });
    expect(seul({ ...groupe, ...demande('timeout') })).toEqual({ le: t(1), fait: 'paiement_demande', montant: 1_000, issue: 'timeout' });
  });

  it('a payment made for several orders, at checkout, late or at the door: this order tells its own share, never the whole', () => {
    const paye = (kind: 'group_provider' | 'provider_apres_echec') => ({ kind, event: recu('payment.checkout_leg_confirmed.v1', 3, 1_700, 'grp-1'), expectedProviderKey: 'cle-secrete-1', groupe: PARTS }) as OrderInput;
    expect(seul(log(paye('group_provider')))).toEqual({ le: t(3), fait: 'paiement_confirme', montant: 1_000 });
    expect(seul(log(paye('provider_apres_echec')))).toEqual({ le: t(3), fait: 'paiement_recu_apres_echec', montant: 1_000 });
    const porte: OrderInput = { kind: 'door_group_provider', event: recu('payment.door_leg_confirmed.v1', 3, 1_700, 'grp-1-porte-1'), expectedProviderKey: 'cle-secrete-1', collecte: PARTS };
    expect(seul(log(porte))).toEqual({ le: t(3), fait: 'paiement_porte_confirme', montant: 1_000 });
  });

  it('the steps a payment ask already tells are not told twice', () => {
    expect(raconte(log(
      { kind: 'advance', to: 'reserved', command_id: 'r', actor: 'a', serverTime: t(1) },
      { kind: 'advance', to: 'payment_pending', command_id: 'p', actor: 'a', serverTime: t(1) },
      { kind: 'retry', command_id: 'x', actor: 'a', serverTime: t(2), newPaymentAttemptId: 'pay-2' },
    ))).toEqual([{ le: t(0), fait: 'commande_creee' }]);
  });

  it('« à vérifier » lines the order had no room to keep are counted, so the story never looks whole when it is not', () => {
    expect(composerHistoire(sources()).aVerifierCoupees).toBe(0);
    expect(composerHistoire(sources({ aVerifierCoupees: 3 })).aVerifierCoupees).toBe(3);
  });

  it('a payment at her door confirmed once the refund was open joins it then: each opening says only the money received before it', () => {
    const ouvert = { ouvertLe: t(20), decision: 'ouvert', refus: { nature: 'refus_justifie' }, retenu: 0, lignes: [{ legType: 'checkout', amount: 1_000 }, { legType: 'door', amount: 11_500 }] };
    const raconter = (minute: number, porte: 'door_provider' | 'door_group_provider', autres: object = {}) => raconte({
      ...log({ kind: porte, event: recu('payment.door_leg_confirmed.v1', minute, 11_500), expectedProviderKey: 'cle-secrete-1', collecte: { ...PARTS, parts: [{ orderId: ORD, amount: 11_500 }] } } as never),
      remboursement: { ...ouvert, ...autres } as never,
    }).slice(1);
    for (const porte of ['door_provider', 'door_group_provider'] as const) {
      expect(raconter(22, porte), `${porte}: confirmed after`).toEqual([
        { le: t(20), fait: 'remboursement_ouvert', montant: 1_000, raison: 'refus_justifie' },
        { le: t(22), fait: 'paiement_porte_confirme', montant: 11_500 },
        { le: t(22), fait: 'remboursement_ouvert', montant: 11_500, raison: 'refus_justifie' },
      ]);
      expect(raconter(18, porte), `${porte}: confirmed before`).toEqual([
        { le: t(18), fait: 'paiement_porte_confirme', montant: 11_500 },
        { le: t(20), fait: 'remboursement_ouvert', montant: 12_500, raison: 'refus_justifie' },
      ]);
    }
    // What is kept from her is said once, with the opening that kept it.
    expect(raconter(22, 'door_provider', { retenu: 1_000, lignes: [{ legType: 'door', amount: 11_500 }] }).filter((f) => f.fait === 'remboursement_ouvert')).toEqual([
      { le: t(20), fait: 'remboursement_ouvert', montant: 0, retenu: 1_000, raison: 'refus_justifie' },
      { le: t(22), fait: 'remboursement_ouvert', montant: 11_500, raison: 'refus_justifie' },
    ]);
  });

  it('a refund that was not decided says why, and gives back nothing', () => {
    const r = seul({ remboursement: { ouvertLe: t(5), decision: 'refus_illisible', refus: null, retenu: 0, lignes: [] } });
    expect(r).toEqual({ le: t(5), fait: 'remboursement_ouvert', montant: 0, raison: 'refus_illisible' });
  });
});

describe('told in the order it happened', () => {
  it('by the instant of each fact, whatever record held it', () => {
    const faits = raconte({
      ...log({ kind: 'eligibility', event: evenement('delivery.validated.v1', 9, { order_id: ORD, task_id: 'task-1', validation_id: 'val-1' }) }, { kind: 'confirm', command_id: 'c', actor: 'a', serverTime: t(2) }),
      trajet: { departedAt: t(6), arrivedAt: t(8) },
      preparation: { acceptedAt: t(3), readyAt: t(5) },
      tentatives: [{ requestedAt: t(1), amount: 1, outcome: 'pending' }],
    });
    expect(faits.map((f) => f.fait)).toEqual([
      'commande_creee', 'paiement_demande', 'commande_confirmee', 'fournisseur_accepte', 'colis_pret', 'livreur_parti', 'livreur_arrive', 'livraison_validee',
    ]);
  });

  it('two facts of one instant keep the order they are told in: created, then asked to pay', () => {
    expect(raconte({ tentatives: [{ requestedAt: t(0), amount: 1, outcome: 'pending' }] }).map((f) => f.fait)).toEqual(['commande_creee', 'paiement_demande']);
  });

  /** Names and instants, in the order told; the creation, always first, left out. */
  const suite = (autres: Partial<SourcesHistoire>) => raconte(autres).slice(1).map((f) => [f.fait, f.le]);
  const demande = (minute: number, outcome = 'accepted') => ({ requestedAt: t(minute), amount: 12_500, outcome });
  const echec = (minute: number): OrderInput => ({ kind: 'fail', command_id: 'f', actor: 'a', serverTime: t(minute), reason: 'webhook_never_arrived' });
  const confirmee = (minute: number): OrderInput => ({ kind: 'confirm', command_id: 'c', actor: 'a', serverTime: t(minute) });
  const PART = { ...PARTS, parts: [{ orderId: ORD, amount: 12_500 }] };
  const paye = (minute: number): OrderInput => ({ kind: 'provider', event: recu('payment.checkout_leg_confirmed.v1', minute, 12_500) });
  const payeGroupe = (minute: number) => ({ ...paye(minute), kind: 'group_provider', expectedProviderKey: 'cle-secrete-1', groupe: PART }) as OrderInput;
  const payeApres = (minute: number): OrderInput => ({ kind: 'provider_apres_echec', event: recu('payment.checkout_leg_confirmed.v1', minute, 12_500), expectedProviderKey: 'cle-secrete-1' });
  const payePorte = (minute: number): OrderInput => ({ kind: 'door_provider', event: recu('payment.door_leg_confirmed.v1', minute, 11_500) });
  const payePorteGroupe = (minute: number) => ({ ...payePorte(minute), kind: 'door_group_provider', expectedProviderKey: 'cle-secrete-1', collecte: PART }) as OrderInput;
  const validee = (minute: number): OrderInput => ({ kind: 'eligibility', event: evenement('delivery.validated.v1', minute, { order_id: ORD, task_id: 'task-1', validation_id: 'val-1' }) });
  const rendu = (minute: number): OrderInput => ({ kind: 'refund_provider', event: evenement('payment.refund_confirmed.v1', minute, { amount: 12_500, order_id: ORD }), attendus: [] });
  const rembourse = (minute: number, nature: string) =>
    ({ remboursement: { ouvertLe: t(minute), decision: 'ouvert', refus: { nature }, retenu: 0, lignes: [{ legType: 'checkout', amount: 12_500 }] } }) as unknown as Partial<SourcesHistoire>;

  it('money the provider took before its attempt ended here, and said after: the end is told first, then the money, its alert and its refund, each with its own instant', () => {
    expect(suite({
      tentatives: [demande(1, 'timeout')],
      ...log(echec(16), payeApres(15)),
      aVerifier: [{ classe: 'genuine_webhook_after_local_failure', le: t(15) }],
      ...rembourse(17, 'paiement_apres_echec'),
    })).toEqual([
      ['paiement_demande', t(1)], ['paiement_echoue', t(16)], ['paiement_recu_apres_echec', t(15)], ['a_verifier', t(15)], ['remboursement_ouvert', t(17)],
    ]);
  });

  it('she asks again while the provider’s word on her first ask is on its way: both asks are told before the payment', () => {
    for (const recue of [paye, payeGroupe]) {
      expect(suite({
        tentatives: [demande(1, 'timeout'), demande(16)],
        ...log(echec(15), { kind: 'retry', command_id: 'x', actor: 'a', serverTime: t(16), newPaymentAttemptId: 'pay-2' }, recue(14), confirmee(17)),
      })).toEqual([
        ['paiement_demande', t(1)], ['paiement_echoue', t(15)], ['paiement_demande', t(16)], ['paiement_confirme', t(14)], ['commande_confirmee', t(17)],
      ]);
    }
  });

  it('the provider’s clock runs ahead: only its own lines are filed back where the order heard them, never another’s', () => {
    for (const recue of [paye, payeGroupe]) {
      expect(suite({ tentatives: [demande(1)], ...log(recue(50), confirmee(3)), preparation: { acceptedAt: t(5) } }), 'her first payment').toEqual([
        ['paiement_demande', t(1)], ['paiement_confirme', t(50)], ['commande_confirmee', t(3)], ['fournisseur_accepte', t(5)],
      ]);
    }
    expect(suite({ ...log(echec(16), payeApres(50)), ...rembourse(17, 'paiement_apres_echec') }), 'money after a failure, and the refund it opened').toEqual([
      ['paiement_echoue', t(16)], ['paiement_recu_apres_echec', t(50)], ['remboursement_ouvert', t(17)],
    ]);
    expect(suite({ tentativesPorte: [demande(20)], ...log(confirmee(3), payePorte(50), validee(24)) }), 'at her door').toEqual([
      ['commande_confirmee', t(3)], ['paiement_porte_demande', t(20)], ['paiement_porte_confirme', t(50)], ['livraison_validee', t(24)],
    ]);
  });

  it('the provider’s clock runs behind: its answer is never told before what it answers', () => {
    const attendu = (dit: number) => [['commande_confirmee', t(3)], ['paiement_porte_demande', t(20)], ['paiement_porte_demande', t(22)], ['paiement_porte_confirme', t(dit)], ['livraison_validee', t(24)]];
    for (const dit of [10, 21, 22]) {
      expect(suite({ tentativesPorte: [demande(20, 'timeout'), demande(22)], ...log(confirmee(3), payePorte(dit), validee(24)) }), `at her door, said at ${dit}`).toEqual(attendu(dit));
      expect(suite({ porteDuGroupe: { tentatives: [demande(20, 'timeout'), demande(22)], retours: [] }, ...log(confirmee(3), payePorteGroupe(dit), validee(24)) }), `a package’s, said at ${dit}`).toEqual(attendu(dit));
    }
    // Séra's own clock behind as well: the payment still stands after its ask.
    expect(suite({ tentativesPorte: [demande(20)], ...log(payePorte(21), validee(19)) })).toEqual([
      ['livraison_validee', t(19)], ['paiement_porte_demande', t(20)], ['paiement_porte_confirme', t(21)],
    ]);
    for (const dit of [29, 30]) {
      expect(suite({ ...log(confirmee(3), rendu(dit)), ...rembourse(30, 'refus_justifie') }), `her refund, said at ${dit}`).toEqual([
        ['commande_confirmee', t(3)], ['remboursement_ouvert', t(30)], ['remboursement_confirme', t(dit)],
      ]);
    }
  });

  it('one clock’s format or another’s, the same instant: « +00:00 » and « Z » sort together', () => {
    const faits = raconte({ trajet: { departedAt: '2026-12-24T11:06:00+01:00' }, preparation: { readyAt: t(5), acceptedAt: t(7) } });
    expect(faits.map((f) => [f.fait, f.le])).toEqual([['commande_creee', t(0)], ['colis_pret', t(5)], ['livreur_parti', t(6)], ['fournisseur_accepte', t(7)]]);
  });

  it('a record whose instant or event no longer reads is still told, last, without one', () => {
    const faits = raconte({
      refusFournisseurLe: 'hier',
      ...log({ kind: 'provider', event: { name: 'pas un message' } }),
      trajet: { arrivedAt: t(3) },
      refusSera: undefined,
    });
    expect(faits).toEqual([
      { le: t(0), fait: 'commande_creee' },
      { le: t(3), fait: 'livreur_arrive' },
      { le: null, fait: 'paiement_confirme' },
      { le: null, fait: 'fournisseur_refuse' },
    ]);
    expect(raconte({ refusSera: { quoi: 'inconnu' } })[1], 'a refusal of Séra’s that does not read is a refusal, with no reason made up').toEqual({ le: null, fait: 'livraison_refusee' });
  });
});

describe('the chain, the parcel, who is owed, and the messages', () => {
  it('Execution Contract §6, name for name; a number the order does not hold is null, and a payout is always null today', () => {
    expect(composerHistoire(sources({ chaine: { quote_id: 'q-1' } })).chaine).toEqual({
      correlation_id: `corr-${ORD}`, quote_id: 'q-1', reservation_id: null, payment_attempt_id: null, prior_payment_attempt_ids: [], order_id: ORD,
      package_id: null, delivery_task_id: null, validation_id: null, settlement_obligation_ids: [], provider_payout_id: null,
    });
    const colis = { packageId: 'pkg-1', orderIds: [ORD, 'ord-q-2'] };
    const h = composerHistoire(sources({
      origin: { ...sources().origin, colis, groupe: PARTS },
      tentativesFinies: ['pay-1'],
      dus: [
        { orderId: ORD, party: 'supplier:sup-1', amount: 9_000, state: 'Eligible', holds: [] },
        { orderId: ORD, party: 'reseller:rs-1', amount: 2_500, state: 'Held', holds: ['related_party:held_for_review'] },
      ],
      ...log({ kind: 'eligibility', event: evenement('delivery.validated.v1', 4, { order_id: ORD, task_id: 'task-1', validation_id: 'val-1' }) }),
    }));
    expect(h.chaine).toEqual({
      correlation_id: `corr-${ORD}`, quote_id: 'q-1', reservation_id: 'res-1', payment_attempt_id: 'pay-2', prior_payment_attempt_ids: ['pay-1'], order_id: ORD,
      package_id: 'pkg-1', delivery_task_id: 'task-1', validation_id: 'val-1',
      settlement_obligation_ids: [`${ORD}:supplier:sup-1`, `${ORD}:reseller:rs-1`], provider_payout_id: null,
    });
    expect(h.colis).toEqual(colis);
    expect(h.payeeAvec).toEqual({ groupId: 'grp-1', orderIds: [ORD, 'ord-q-2'], montant: 1_700 });
    expect(h.dus).toEqual([
      { pour: 'supplier:sup-1', montant: 9_000, etat: 'Eligible', retenues: [] },
      { pour: 'reseller:rs-1', montant: 2_500, etat: 'Held', retenues: ['related_party:held_for_review'] },
    ]);
  });

  it('a message says where it stands; one the order never had to send is not listed', () => {
    expect(composerHistoire(sources({
      messages: [
        ['boutik_commande', { status: 'delivered', attempts: 1, deliveredAt: t(2) }],
        ['sera_commande', { status: 'pending', attempts: 4 }],
        ['sera_code', { status: 'abandoned', attempts: 2, reason: 'fournisseur_refuse' }],
        ['sera_porte_reference', { status: 'delivered', attempts: 1, deliveredAt: t(3), outcome: 'refused', reason: 'door_leg_not_expected' }],
        ['boutik_livree', undefined],
        ['stock_rendu', {}],
      ],
    })).messages).toEqual([
      { message: 'boutik_commande', etat: 'delivered', essais: 1, livreLe: t(2) },
      { message: 'sera_commande', etat: 'pending', essais: 4 },
      { message: 'sera_code', etat: 'abandoned', essais: 2, raison: 'fournisseur_refuse' },
      { message: 'sera_porte_reference', etat: 'delivered', essais: 1, livreLe: t(3), reponse: 'refused', raison: 'door_leg_not_expected' },
      { message: 'stock_rendu', etat: 'autre', essais: 0 },
    ]);
  });
});

describe('her recording’s erase, asked of Boutik+ media, told as one more message', () => {
  const dite = (rang: Record<string, unknown>) => composerHistoire(sources({ messages: [['boutik_note_a_effacer', rangDeLaNote({ ref: 'media/secret', ...rang } as never)]] })).messages;

  it('waiting, erased, refused by media, or left to another order of her payment: never its reference, media’s own word, nor which order keeps it', () => {
    expect(dite({ status: 'pending', attempts: 2 })).toEqual([{ message: 'boutik_note_a_effacer', etat: 'pending', essais: 2 }]);
    expect(dite({ status: 'efface', attempts: 1, effaceLe: t(9) })).toEqual([{ message: 'boutik_note_a_effacer', etat: 'delivered', essais: 1, livreLe: t(9) }]);
    expect(dite({ status: 'refusee', attempts: 1, refus: 'not_a_voice_note' })).toEqual([{ message: 'boutik_note_a_effacer', etat: 'delivered', essais: 1, reponse: 'refused' }]);
    expect(dite({ status: 'au_dernier', attempts: 1, tenuePar: 'ord-q-2' })).toEqual([
      { message: 'boutik_note_a_effacer', etat: 'abandoned', essais: 1, raison: 'note_gardee_par_une_autre_commande' },
    ]);
  });

  it('an order with no recording to erase lists nothing', () => {
    expect(rangDeLaNote(undefined)).toBeUndefined();
  });
});

describe('said in closed words: the console has a sentence for every one, and for « autre »', () => {
  const mot = 'un-mot-que-personne-ne-connait';
  const du = (state: string, holds: string[]) => composerHistoire(sources({ dus: [{ orderId: ORD, party: 'reseller:rs-1', amount: 1, state, holds }] as never })).dus[0]!;
  const message = (rang: Record<string, unknown>) => composerHistoire(sources({ messages: [['sera_code', { status: 'pending', attempts: 1, ...rang }]] })).messages[0]!;
  const rembourse = (r: Record<string, unknown>) => seul({ remboursement: { ouvertLe: t(5), decision: 'ouvert', refus: null, retenu: 0, lignes: [], ...r } as never }).raison;
  const pasDecide = ['pas_paye', 'livraison_acceptee', 'refus_illisible'];
  /** The causes the order writes itself when it ends an attempt. */
  const PAR_LA_COMMANDE = ['out_of_stock', 'liste_deja_offert', 'leg_key_not_durable', 'provider_amount_divergence'];
  const R = MOTS_HISTOIRE.raison;
  /** Every place the story takes a word from a record: its list, and what the story says when the record holds that word. */
  const LIEUX: [string, readonly string[], (v: string) => unknown][] = [
    ['where the order stands', MOTS_HISTOIRE.etat, (v) => composerHistoire(sources({ etat: v })).etat],
    ['the answer to a first payment', MOTS_HISTOIRE.issue, (v) => seul({ etat: 'payment_pending', tentatives: [{ requestedAt: t(1), amount: 1, outcome: v }] }).issue],
    ['the answer to a payment at her door', MOTS_HISTOIRE.issue, (v) => seul({ porte: 'due', tentativesPorte: [{ requestedAt: t(1), amount: 1, outcome: v }] }).issue],
    ['the answer to a package’s payment at her door', MOTS_HISTOIRE.issue, (v) => seul({ porte: 'due', porteDuGroupe: { tentatives: [{ requestedAt: t(1), amount: 1, outcome: v }], retours: [] } }).issue],
    ['why a payment failed', R.paiement_echoue, (v) =>
      seul(log(PAR_LA_COMMANDE.includes(v)
        ? chargeFaultInput({ fault: v as never, attemptId: 'pay-1', actor: 'a', serverTime: t(2) })
        : ({ kind: 'fail', command_id: 'f', actor: 'a', serverTime: t(2), reason: v } as never))).raison],
    ['whose fault, at the supplier’s', MOTS_HISTOIRE.faute, (v) => seul({ refusSera: evenement('delivery.refused.v1', 9, { rejection: 'pickup_refusal', fault_class: v }) }).faute],
    ['whose fault, at her door', MOTS_HISTOIRE.faute, (v) => seul({ refusSera: evenement('delivery.refused.v1', 9, { rejection: 'valid_rejection', fault_class: v }) }).faute],
    ['why money goes back', R.remboursement_ouvert, (v) => rembourse(pasDecide.includes(v) ? { decision: v } : { refus: { nature: v } })],
    ['the family-link check', R.lien_proche_decide, (v) => seul(log({ kind: 'related_party', decision: { decidedAt: t(3), outcome: v } } as never)).raison],
    ['the founder’s ruling on it', R.lien_proche_tranche, (v) => seul(log({ kind: 'related_party_resolution', resolution: { at: t(3), outcome: v } } as never)).raison],
    ['a line « à vérifier »', R.a_verifier, (v) => seul({ aVerifier: [{ classe: v, le: t(3) }] }).raison],
    ['where money owed stands', MOTS_HISTOIRE.du.etat, (v) => du(v, []).etat],
    ['why money owed is held', MOTS_HISTOIRE.du.retenues, (v) => du('Held', [v]).retenues[0]],
    ['where a message stands', MOTS_HISTOIRE.message.etat, (v) => message({ status: v }).etat],
    ['what the far side answered', MOTS_HISTOIRE.message.reponse, (v) => message({ outcome: v }).reponse],
    ['why a message stopped or was refused', MOTS_HISTOIRE.message.raison, (v) => message({ reason: v }).raison],
  ];

  it.each(LIEUX)('%s: each word of its list comes out as itself, any other as « autre »', (_lieu, liste, dit) => {
    for (const v of liste) expect(dit(v), v).toBe(v);
    expect(dit(mot)).toBe('autre');
  });

  it('a refusal of Séra’s is named by its own kind, at the supplier’s or at her door', () => {
    const refus = (payload: Record<string, unknown>) => {
      const f = seul({ refusSera: evenement('delivery.refused.v1', 9, payload) });
      return [f.fait, f.raison];
    };
    const dits = [
      refus({ rejection: 'pickup_refusal', fault_class: 'seller' }),
      refus({ rejection: 'valid_rejection', fault_class: 'seller' }),
      refus({ family: 'return', fault_class: 'buyer', fee_retained: true }),
      refus({ result: 'rejected' }),
    ];
    expect(dits).toEqual([['enlevement_refuse', R.enlevement_refuse[0]], ...R.livraison_refusee.map((r) => ['livraison_refusee', r])]);
  });
});

describe('what never comes out, whatever a record holds', () => {
  it('no key or reference of the provider, no word of an appeal, no cargo of a message, nothing the order holds about her', () => {
    const secret = 'NE-DOIT-JAMAIS-SORTIR';
    const texte = JSON.stringify(composerHistoire(sources({
      origin: { ...sources().origin, contact: { phone: secret, quartier: secret }, noteVocale: secret, listeRef: secret } as never,
      ...log(
        { kind: 'provider', event: recu('payment.checkout_leg_confirmed.v1', 3, 12_500), expectedProviderKey: secret },
        { kind: 'related_party_appeal', appeal: { at: t(4), texte: secret } },
        { kind: 'refund_provider', event: evenement('payment.refund_confirmed.v1', 5, { refund_key: secret, refundRef: secret, collectRef: secret, amount: 1, status: 'refunded', order_id: ORD }), attendus: [] },
      ),
      tentatives: [{ requestedAt: t(1), amount: 12_500, outcome: 'pending', providerKey: secret, attemptId: 'pay-1' } as never],
      remboursement: { ouvertLe: t(6), decision: 'ouvert', refus: { nature: 'refus_fournisseur' }, retenu: 0, lignes: [{ legType: 'checkout', amount: 1, refundKey: secret, collectRef: secret } as never] },
      trajet: { departedAt: t(2), pin: secret } as never,
      messages: [['sera_code', { status: 'pending', attempts: 1, secret, event: { payload: secret }, body: secret } as never]],
    })));
    expect(texte).not.toContain(secret);
    expect(texte).not.toContain('cle-secrete-1');
    expect(texte).not.toMatch(/collect|refundRef|refund_key/);
  });
});
