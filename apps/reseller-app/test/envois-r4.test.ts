import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { actionEnvoi, envoisR4, resultatVerification, resumeEnvois } from '../src/offline/envois-r4';
import { PID_BOUTIQUE, type QueueEntry } from '../src/offline/queue';

/**
 * REDESIGN-R4 phase 5b (R59) — the rules that sort her outbox into the page's
 * order and pick its words. Pure: no screen here (the walk is
 * rendu-profil-r4). Every key these rules name must stand in the catalog.
 */

const e = (o: Partial<QueueEntry> & Pick<QueueEntry, 'name' | 'pid'>): QueueEntry => ({
  payload: {}, status: 'pending', attempts: 0, enqueuedAt: 1, compte: 'rs-7777', ...o,
});

describe('envoisR4 — her entries, sorted the pack\'s way', () => {
  it('adds, removals, her shop\'s changes, and what was refused; « waiting » counts only what still leaves', () => {
    const v = envoisR4([
      e({ name: 'listing.remove', pid: 'pv-b' }),
      e({ name: 'listing.publish', pid: 'pv-a' }),
      e({ name: 'storefront.identity', pid: PID_BOUTIQUE }),
      e({ name: 'listing.publish', pid: 'pv-c', status: 'failed', failureReason: 'markup_over_cap' }),
      e({ name: 'listing.publish', pid: 'pv-d' }),
    ]);
    expect(v.ajouts.map((x) => x.pid)).toEqual(['pv-a', 'pv-d']);
    expect(v.retraits.map((x) => x.pid)).toEqual(['pv-b']);
    expect(v.boutique?.pid).toBe(PID_BOUTIQUE);
    expect(v.echecs.map((x) => x.pid)).toEqual(['pv-c']);
    expect(v.nAttente).toBe(4);
  });

  it('a refused entry is never counted as waiting, nor shown as an add', () => {
    const v = envoisR4([e({ name: 'listing.publish', pid: 'pv-c', status: 'failed' }), e({ name: 'storefront.identity', pid: PID_BOUTIQUE, status: 'failed' })]);
    expect(v.nAttente).toBe(0);
    expect(v.ajouts).toEqual([]);
    expect(v.boutique).toBeNull();
    expect(v.echecs).toHaveLength(2);
  });

  it('empty is empty', () => {
    expect(envoisR4([])).toEqual({ ajouts: [], retraits: [], boutique: null, echecs: [], nAttente: 0 });
  });
});

describe('resumeEnvois — the hub row\'s one line', () => {
  it('nothing: says nothing waits', () => {
    expect(resumeEnvois(envoisR4([]))).toEqual([{ key: 'profil.envois_rien' }]);
  });
  it('one waiting, then n waiting; failures after', () => {
    expect(resumeEnvois(envoisR4([e({ name: 'listing.publish', pid: 'a' })]))).toEqual([{ key: 'profil.envois_un' }]);
    expect(
      resumeEnvois(envoisR4([
        e({ name: 'listing.publish', pid: 'a' }),
        e({ name: 'listing.remove', pid: 'b' }),
        e({ name: 'listing.publish', pid: 'c', status: 'failed' }),
      ])),
    ).toEqual([{ key: 'profil.envois_n', n: 2 }, { key: 'profil.envois_echec_un' }]);
    expect(
      resumeEnvois(envoisR4([e({ name: 'listing.publish', pid: 'c', status: 'failed' }), e({ name: 'listing.remove', pid: 'd', status: 'failed' })])),
    ).toEqual([{ key: 'profil.envois_echec_n', n: 2 }]);
  });
});

describe('actionEnvoi — the send in her words', () => {
  const nomDe = (pid: string) => (pid === 'pv-a' ? 'Bazin riche' : 'Ce produit');
  it('an add, a removal, her shop', () => {
    expect(actionEnvoi(e({ name: 'listing.publish', pid: 'pv-a' }), nomDe)).toEqual({ key: 'envois.action_ajout', nom: 'Bazin riche' });
    expect(actionEnvoi(e({ name: 'listing.remove', pid: 'pv-a' }), nomDe)).toEqual({ key: 'envois.action_retrait', nom: 'Bazin riche' });
    expect(actionEnvoi(e({ name: 'storefront.identity', pid: PID_BOUTIQUE }), nomDe)).toEqual({ key: 'attente.boutique_nom', nom: '' });
  });
});

describe('resultatVerification — what a check she asked for came to, when no toast says it', () => {
  it('the network and the service speak; everything else is said elsewhere', () => {
    expect(resultatVerification(null)).toBeNull();
    expect(resultatVerification({ livres: 0, refuses: 0, restants: 2, arret: 'reseau' })).toBe('envois.resultat_reseau');
    expect(resultatVerification({ livres: 0, refuses: 0, restants: 2, arret: 'service' })).toBe('envois.resultat_service');
    expect(resultatVerification({ livres: 2, refuses: 0, restants: 0, arret: 'aucun' })).toBeNull();
    expect(resultatVerification({ livres: 0, refuses: 1, restants: 0, arret: 'aucun' })).toBeNull();
    expect(resultatVerification({ livres: 0, refuses: 0, restants: 1, arret: 'session' })).toBeNull();
    expect(resultatVerification({ livres: 0, refuses: 0, restants: 1, arret: 'stockage', nonNote: 'delivered' })).toBeNull();
    // An answer the phone could not note that was not a landing: no toast says it, so the page does.
    expect(resultatVerification({ livres: 0, refuses: 0, restants: 1, arret: 'stockage', nonNote: 'refused' })).toBe('envois.resultat_telephone');
    expect(resultatVerification({ livres: 0, refuses: 0, restants: 1, arret: 'stockage', nonNote: 'fault' })).toBe('envois.resultat_telephone');
  });
});

describe('every key phase 5b names stands in the catalog', () => {
  it('rules, page, questions, paused door', () => {
    const cat = JSON.parse(readFileSync(join(__dirname, '..', 'i18n', 'catalog.json'), 'utf8')) as { key: string }[];
    const cles = new Set(cat.map((x) => x.key));
    const voulues = [
      'profil.envois_titre', 'profil.envois_rien', 'profil.envois_un', 'profil.envois_n', 'profil.envois_echec_un', 'profil.envois_echec_n',
      'profil.annuler', 'profil.mdp_confirmer', 'profil.mdp_pas_pareils',
      'envois.note', 'envois.carte_titre', 'envois.vide', 'envois.section_ajouts', 'envois.section_retraits', 'envois.section_boutique',
      'envois.section_echecs', 'envois.action_ajout', 'envois.action_retrait', 'envois.etat_attente', 'envois.etat_deja_parti',
      'envois.abandonner', 'envois.abandonner_a11y', 'envois.retirer_a11y', 'envois.verifier', 'envois.resultat_reseau', 'envois.resultat_service',
      'envois.abandon_titre', 'envois.abandon_texte', 'envois.abandon_deja_parti', 'envois.abandon_pendant_envoi', 'envois.abandon_confirmer',
      'envois.abandon_garder', 'deconnexion.titre', 'deconnexion.session', 'deconnexion.attente_un', 'deconnexion.attente_n', 'deconnexion.rester',
      'profil.envois_lecture', 'profil.envois_perdue', 'envois.etat_service', 'envois.echec_service', 'envois.resultat_pas_maintenant', 'envois.resultat_telephone',
      'coupe.nouvelles_ventes', 'coupe.ventes_avant', 'coupe.rien_efface', 'coupe.actualiser', 'coupe.verification', 'attente.boutique_nom',
    ];
    expect(voulues.filter((k) => !cles.has(k))).toEqual([]);
  });
});
