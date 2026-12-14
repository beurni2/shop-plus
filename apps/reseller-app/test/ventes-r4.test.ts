import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FeedVente } from '../src/sales/feed-service';
import {
  comptesVentes,
  detailVente,
  filtrerVentes,
  incidentDe,
  venteR4Surface,
  ventesR4,
} from '../src/sales/ventes-r4';
import catalog from '../i18n/catalog.json';

/**
 * REDESIGN-R4 phase 5a (R49-R51) — her sales as rows she can filter and open.
 * The model decides which row sits under which filter, when counts may be
 * said, and what one sale's page may claim. Every case below is a row the
 * storefront's `/reseller/ventes` can serve (see `feed-service.ts`).
 */

const row = (over: Partial<FeedVente> = {}): FeedVente => ({
  orderId: 'ord-1',
  state: 'confirmed',
  createdAt: '2026-12-10T08:00:00.000Z',
  resellerNet: 2_000,
  productVersionId: 'pv-1',
  ...over,
});

const cles = new Set((catalog as { key: string }[]).map((e) => e.key));

describe('R49 — which row is in which filter', () => {
  it('a confirmed sale is « En cours » with her net; a delivered one is « Livrées »', () => {
    const [enCours, livree] = ventesR4([
      row({ orderId: 'a', createdAt: '2026-12-10T09:00:00.000Z', resellerNet: 2_000 }),
      row({ orderId: 'b', createdAt: '2026-12-10T08:00:00.000Z', resellerNet: 3_000, livree: true }),
    ]);
    expect(enCours).toMatchObject({ orderId: 'a', categorie: 'en_cours', netFcfa: 2_000, etatKey: 'ventes.etat_payee', ton: 'ink' });
    expect(livree).toMatchObject({ orderId: 'b', categorie: 'livrees', netFcfa: 3_000, etatKey: 'ventes.etat_livree', ton: 'ok' });
  });

  it('an ended, a refunded and a held sale are « Incidents », each with its own chip and NO figure', () => {
    const v = ventesR4([
      row({ orderId: 'arr', createdAt: '2026-12-10T09:00:00.000Z', refusee: true, resellerNet: 2_300 }),
      row({ orderId: 'remb', createdAt: '2026-12-10T08:00:00.000Z', state: 'refunded', resellerNet: 2_400 }),
      row({ orderId: 'ret', createdAt: '2026-12-10T07:00:00.000Z', resellerNet: 2_500, lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: false } }),
    ]);
    expect(v.map((x) => [x.orderId, x.categorie, x.incident, x.etatKey, x.ton, x.netFcfa])).toEqual([
      ['arr', 'incidents', 'arretee', 'ventes.etat_arretee', 'bad', null],
      ['remb', 'incidents', 'remboursee', 'ventes.etat_remboursee', 'bad', null],
      ['ret', 'incidents', 'retenue', 'ventes.etat_retenue', 'warn', null],
    ]);
  });

  it('a held sale whose check ended in a violation is « GAIN NON VERSÉ », never « en vérification », and carries no figure', () => {
    const [v] = ventesR4([row({ livree: true, lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: true, resolution: 'violation' } })]);
    expect(v).toMatchObject({ categorie: 'incidents', incident: 'non_versee', etatKey: 'ventes.etat_non_versee', ton: 'bad', netFcfa: null });
  });

  it('a delivered sale with a refusal on record is delivered, not stopped (delivery wins, as on « Mes gains »)', () => {
    const [v] = ventesR4([row({ livree: true, refusee: true })]);
    expect(v).toMatchObject({ categorie: 'livrees', netFcfa: 2_000 });
    expect(v?.incident).toBeUndefined();
  });

  it('a check cleared in her favour gives the sale back its net', () => {
    const [v] = ventesR4([row({ lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: true, resolution: 'clear' } })]);
    expect(v).toMatchObject({ categorie: 'en_cours', netFcfa: 2_000 });
  });

  it('a row that is not a sale yet (quote, payment pending, failed, cancelled) is no row', () => {
    const v = ventesR4([
      row({ orderId: 'q', state: 'quote_issued' }),
      row({ orderId: 'p', state: 'payment_pending' }),
      row({ orderId: 'f', state: 'payment_failed' }),
      row({ orderId: 'c', state: 'cancelled' }),
      row({ orderId: 'ok' }),
    ]);
    expect(v.map((x) => x.orderId)).toEqual(['ok']);
  });

  it('newest first, whatever order the wire served', () => {
    const v = ventesR4([
      row({ orderId: 'old', createdAt: '2026-12-01T08:00:00.000Z' }),
      row({ orderId: 'new', createdAt: '2026-12-12T08:00:00.000Z' }),
      row({ orderId: 'mid', createdAt: '2026-12-05T08:00:00.000Z', refusee: true }),
    ]);
    expect(v.map((x) => x.orderId)).toEqual(['new', 'mid', 'old']);
  });

  it('the filters keep only their own rows; « Toutes » keeps every row', () => {
    const v = ventesR4([row({ orderId: 'a' }), row({ orderId: 'b', livree: true }), row({ orderId: 'c', refusee: true })]);
    expect(filtrerVentes(v, 'toutes')).toHaveLength(3);
    expect(filtrerVentes(v, 'en_cours').map((x) => x.orderId)).toEqual(['a']);
    expect(filtrerVentes(v, 'livrees').map((x) => x.orderId)).toEqual(['b']);
    expect(filtrerVentes(v, 'incidents').map((x) => x.orderId)).toEqual(['c']);
  });

  it('the money on a row is her net copied from the wire, never a computed figure', () => {
    const [v] = ventesR4([row({ resellerNet: 7_315 })]);
    expect(v?.netFcfa).toBe(7_315);
  });
});

describe('R49 — counts only from a whole read', () => {
  const v = ventesR4([row({ orderId: 'a' }), row({ orderId: 'b', livree: true }), row({ orderId: 'c', refusee: true }), row({ orderId: 'd' })]);

  it('a whole read gives each filter its count', () => {
    expect(comptesVentes(v, true)).toEqual({ toutes: 4, en_cours: 2, livrees: 1, incidents: 1 });
  });

  it('a partial read gives no count at all', () => {
    expect(comptesVentes(v, false)).toBeNull();
  });
});

describe('R50/R51 — what one sale’s page may say', () => {
  it('a confirmed sale: her net on « Gain réservé pour vous », the payment confirmed, nothing prepared yet, no delivery yet, no payout yet', () => {
    const d = detailVente(row({ resellerNet: 2_000 }));
    expect(d.gain).toEqual({ kind: 'net', netFcfa: 2_000, etapeKey: 'gains.locked_titre' });
    expect(d.faits).toEqual([
      { libelleKey: 'ventes.fait_paiement', valeurKey: 'ventes.fait_paiement_confirme' },
      { libelleKey: 'ventes.fait_preparation', valeurKey: 'ventes.fait_preparation_rien' },
      { libelleKey: 'ventes.fait_livraison', valeurKey: 'ventes.fait_livraison_pas_encore' },
      { libelleKey: 'ventes.fait_versement', valeurKey: 'ventes.fait_versement_absent' },
    ]);
    expect(d.attention).toBeUndefined();
  });

  it('the supplier’s steps are said only once they happened', () => {
    expect(detailVente(row({ acceptedAt: '2026-12-10T09:00:00.000Z' })).faits[1]?.valeurKey).toBe('ventes.fait_preparation_en_cours');
    expect(detailVente(row({ acceptedAt: '2026-12-10T09:00:00.000Z', readyAt: '2026-12-10T10:00:00.000Z' })).faits[1]?.valeurKey).toBe('ventes.fait_preparation_prete');
  });

  it('delivered: « Prêt à être versé », delivered by Séra', () => {
    const d = detailVente(row({ livree: true }));
    expect(d.gain).toEqual({ kind: 'net', netFcfa: 2_000, etapeKey: 'gains.eligible_titre' });
    expect(d.faits[2]?.valeurKey).toBe('ventes.fait_livraison_livree');
  });

  it('pay at the door, only the delivery fee paid: said as such, and her gain waits on « En attente de paiement »', () => {
    const d = detailVente(row({ porteDue: true }));
    expect(d.faits[0]?.valeurKey).toBe('ventes.etat_livraison_payee');
    expect(d.gain).toEqual({ kind: 'net', netFcfa: 2_000, etapeKey: 'gains.projected_titre' });
  });

  it('stopped before delivery: no gain, the attention card, no payout line, and the delivery said stopped', () => {
    const d = detailVente(row({ refusee: true }));
    expect(d.gain).toEqual({ kind: 'aucun' });
    expect(d.attention).toEqual({ titreKey: 'ventes.attention_arretee_titre', texteKey: 'ventes.attention_arretee_texte', retenue: false });
    expect(d.faits.map((f) => f.libelleKey)).not.toContain('ventes.fait_versement');
    expect(d.faits[2]?.valeurKey).toBe('ventes.fait_livraison_arretee');
  });

  it('ended: the supplier\u2019s news is not promised either, unless it came', () => {
    expect(detailVente(row({ refusee: true })).faits[1]?.valeurKey).toBe('ventes.fait_preparation_aucune');
    expect(detailVente(row({ state: 'refunded' })).faits[1]?.valeurKey).toBe('ventes.fait_preparation_aucune');
    expect(detailVente(row({ refusee: true, acceptedAt: 'x' })).faits[1]?.valeurKey).toBe('ventes.fait_preparation_en_cours');
  });

  it('a check that ended in a violation: no gain, the ruling\u2019s words, its held page, no payout line', () => {
    const d = detailVente(row({ resellerNet: 2_600, livree: true, lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: true, resolution: 'violation' } }));
    expect(d.gain).toEqual({ kind: 'aucun' });
    expect(d.attention).toEqual({ titreKey: 'ventes.attention_non_versee_titre', texteKey: 'gains.lien_proche_refusee', retenue: true });
    expect(d.faits.map((f) => f.libelleKey)).not.toContain('ventes.fait_versement');
  });

  it('refunded: no gain, the payment said refunded, and no « pas encore » promising a delivery', () => {
    const d = detailVente(row({ state: 'refunded' }));
    expect(d.gain).toEqual({ kind: 'aucun' });
    expect(d.faits[0]?.valeurKey).toBe('ventes.fait_paiement_rembourse');
    expect(d.faits[2]?.valeurKey).toBe('ventes.fait_livraison_aucune');
    expect(d.attention?.titreKey).toBe('ventes.attention_remboursee_titre');
    expect(d.faits.map((f) => f.libelleKey)).not.toContain('ventes.fait_versement');
  });

  it('held for a check: the amount set aside (never « net »), the hold’s own words, the way to its page, no payout line', () => {
    const d = detailVente(row({ resellerNet: 2_500, livree: true, lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: false } }));
    expect(d.gain).toEqual({ kind: 'retenu', netFcfa: 2_500 });
    expect(d.attention).toEqual({ titreKey: 'ventes.attention_retenue_titre', texteKey: 'gains.lien_proche_texte', retenue: true });
    expect(d.faits.map((f) => f.libelleKey)).not.toContain('ventes.fait_versement');
  });

  it('every key the model can name is in the catalog', () => {
    const v = ventesR4([row(), row({ livree: true }), row({ refusee: true }), row({ state: 'refunded' }), row({ lienProche: { outcome: 'held_for_review', signals: [], contestee: false } }), row({ lienProche: { outcome: 'auto_void', signals: [], contestee: false, resolution: 'violation' } })]);
    const viol = { outcome: 'auto_void', signals: [], contestee: true, resolution: 'violation' } as const;
    const lignes = [row(), row({ livree: true }), row({ refusee: true }), row({ state: 'refunded' }), row({ porteDue: true }), row({ acceptedAt: 'x' }), row({ acceptedAt: 'x', readyAt: 'y' }), row({ lienProche: { outcome: 'auto_void', signals: [], contestee: false } }), row({ lienProche: viol })];
    const keys = [
      ...v.map((x) => x.etatKey),
      ...lignes.flatMap((r) => {
        const d = detailVente(r);
        return [
          ...d.faits.flatMap((f) => [f.libelleKey, f.valeurKey]),
          ...(d.gain.kind === 'net' ? [d.gain.etapeKey] : []),
          ...(d.attention === undefined ? [] : [d.attention.titreKey, d.attention.texteKey]),
        ];
      }),
    ];
    for (const k of keys) expect(cles.has(k), `missing catalog key ${k}`).toBe(true);
  });

  it('incidentDe names the four reasons and nothing else', () => {
    expect(incidentDe(row())).toBeNull();
    expect(incidentDe(row({ refusee: true }))).toBe('arretee');
    expect(incidentDe(row({ state: 'refunded' }))).toBe('remboursee');
    expect(incidentDe(row({ lienProche: { outcome: 'auto_void', signals: [], contestee: false } }))).toBe('retenue');
    expect(incidentDe(row({ lienProche: { outcome: 'auto_void', signals: [], contestee: false, resolution: 'violation' } }))).toBe('non_versee');
    expect(incidentDe(row({ lienProche: { outcome: 'auto_void', signals: [], contestee: true, resolution: 'clear' } }))).toBeNull();
  });
});

describe('the net-first gate reads the REAL R49 row, pinned to this model', () => {
  it('the ventes-r4-row fixture is byte-equal to the model’s own descriptor (net, and nothing else)', () => {
    const fixture = JSON.parse(readFileSync(new URL('../../../gates/fixtures/surfaces/ventes-r4-row.json', import.meta.url), 'utf8')) as unknown;
    expect(fixture).toEqual(venteR4Surface());
    expect(venteR4Surface().moneyFieldsInRenderOrder).toEqual(['resellerNet']);
  });
});
