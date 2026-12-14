import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { vueDesVentes, totalNet } from '../src/sales/feed-model';
import { ecranDesVentes, totalAffiche } from '../src/sales/feed-screen';
import type { FeedVente } from '../src/sales/feed-service';

/**
 * « Mes ventes » tells each sale as it stands, in the words « Mes gains » uses:
 *   · a sale whose commission the order HELD (§6.5) is not a paid sale of hers —
 *     it leaves the list and its total and is said on its own line, pointing to
 *     « Mes gains », where the hold and its way to contest live;
 *   · a sale Séra validated reads « LIVRÉE PAR SÉRA », never « PAYÉE »;
 *   · « La suite (route, livraison) arrive avec Séra » stands only while a
 *     listed sale is still on its way.
 * Nothing here computes a franc: totals are sums of the copied nets on screen.
 */

const row = (over: Partial<FeedVente> = {}): FeedVente => ({
  orderId: 'ord-1',
  state: 'confirmed',
  createdAt: '2026-11-26T09:00:00.000Z',
  resellerNet: 3_000,
  productVersionId: 'pv-1',
  ...over,
});

/** A held sale exactly as her wire carries one: delivered, with the order's §6.5 decision. */
const retenue = (over: Partial<FeedVente> = {}): FeedVente =>
  row({
    orderId: 'ord-r',
    createdAt: '2026-11-26T11:00:00.000Z',
    resellerNet: 2_500,
    livree: true,
    lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: false },
    ...over,
  });

const LIVREE = row({ orderId: 'ord-l', createdAt: '2026-11-26T10:00:00.000Z', resellerNet: 4_000, livree: true });

const catalogue = JSON.parse(readFileSync(new URL('../i18n/catalog.json', import.meta.url), 'utf8')) as {
  key: string;
  fr: string;
  register: string;
}[];

describe('« Mes ventes » — a held sale is set aside and said', () => {
  it('a held sale leaves the list and its total, and is counted on its own line', () => {
    const vue = vueDesVentes([row(), retenue(), LIVREE], false, null);
    if (vue.kind !== 'ready') throw new Error(`expected ready, got ${vue.kind}`);
    expect(vue.ventes.map((v) => v.orderId), 'newest first, the held sale absent').toEqual(['ord-l', 'ord-1']);
    expect(vue.retenues).toBe(1);
    expect(totalNet(vue.ventes), 'the sum of what is on screen, without the held net').toBe(7_000);

    const ecran = ecranDesVentes(vue);
    expect(ecran.lignes.map((l) => l.orderId)).toEqual(['ord-l', 'ord-1']);
    expect(totalAffiche(ecran.lignes)).toBe(7_000);
    expect(ecran.noticeKeys).toEqual(['ventes.retenue_une']);
  });

  it('two held sales → the plural line; none → no count and no line', () => {
    const deux = vueDesVentes([row(), retenue(), retenue({ orderId: 'ord-r2' })], false, null);
    if (deux.kind !== 'ready') throw new Error(`expected ready, got ${deux.kind}`);
    expect(deux.retenues).toBe(2);
    expect(ecranDesVentes(deux).noticeKeys).toEqual(['ventes.retenues_plusieurs']);

    const aucune = vueDesVentes([row(), LIVREE], false, null);
    expect('retenues' in aucune, 'absent, never a zero standing in for nothing').toBe(false);
    expect(ecranDesVentes(aucune).noticeKeys).toEqual([]);
  });

  it('a sale held for review and a confirmed violation stay set aside; a cleared one is an ordinary sale again', () => {
    const vue = vueDesVentes(
      [
        row(),
        retenue({ orderId: 'ord-revue', lienProche: { outcome: 'held_for_review', signals: ['phone'], contestee: true } }),
        retenue({ orderId: 'ord-violation', lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: true, resolution: 'violation' } }),
        retenue({ orderId: 'ord-levee', lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: true, resolution: 'clear' } }),
      ],
      false,
      null,
    );
    if (vue.kind !== 'ready') throw new Error(`expected ready, got ${vue.kind}`);
    expect(vue.ventes.map((v) => v.orderId)).toEqual(['ord-levee', 'ord-1']);
    expect(vue.retenues).toBe(2);
    expect(vue.ventes[0]!.etatKey, 'cleared and delivered: it says delivered').toBe('ventes.etat_livree');
  });

  it('a confirmed violation counts with the held sales, never as « PAYÉE »', () => {
    const violation = row({
      orderId: 'ord-v',
      resellerNet: 2_500,
      lienProche: { outcome: 'auto_void', signals: ['phone'], contestee: true, resolution: 'violation' },
    });
    const vue = vueDesVentes([row(), violation], false, null);
    if (vue.kind !== 'ready') throw new Error(`expected ready, got ${vue.kind}`);
    expect(vue.retenues).toBe(1);
    const ecran = ecranDesVentes(vue);
    expect(ecran.lignes.map((l) => [l.orderId, l.etatKey]), 'the paid chip is the ordinary sale\'s only').toEqual([['ord-1', 'ventes.etat_payee']]);
    expect(ecran.noticeKeys).toEqual(['ventes.retenue_une']);
  });

  it('only held sales → the honest empty, with the held line still said', () => {
    const vue = vueDesVentes([retenue()], false, null);
    expect(vue).toEqual({ kind: 'empty', incomplet: false, nonConfirmees: 0, retenues: 1 });
    const ecran = ecranDesVentes(vue);
    expect(ecran.kind).toBe('vide');
    expect(ecran.noticeKeys).toEqual(['ventes.retenue_une']);
  });

  it('a held sale is not a « non-sale »: it never counts as not confirmed', () => {
    const vue = vueDesVentes([row(), retenue()], false, null);
    if (vue.kind !== 'ready') throw new Error(`expected ready, got ${vue.kind}`);
    expect(vue.nonConfirmees).toBe(0);
  });

  it('a refunded sale is said once, as refunded, even when the order held its commission', () => {
    const vue = vueDesVentes([row(), retenue({ state: 'refunded' })], false, null);
    if (vue.kind !== 'ready') throw new Error(`expected ready, got ${vue.kind}`);
    expect(vue.remboursees).toBe(1);
    expect('retenues' in vue).toBe(false);
  });

  it('the lines keep their fixed order: unread, non-sales, refused, refunded, then held', () => {
    const vue = vueDesVentes([row(), row({ orderId: 'ord-x', refusee: true }), retenue()], true, null);
    expect(ecranDesVentes(vue).noticeKeys).toEqual(['ventes.reel_incomplet', 'gains.refusees_une', 'ventes.retenue_une']);
  });
});

describe('« Mes ventes » — a sale Séra delivered says so', () => {
  it('validated by Séra → « LIVRÉE PAR SÉRA », above readiness; otherwise the furthest Boutik+ fact', () => {
    const cle = (r: FeedVente): string => {
      const vue = vueDesVentes([r], false, null);
      if (vue.kind !== 'ready') throw new Error(`expected ready, got ${vue.kind}`);
      return vue.ventes[0]!.etatKey;
    };
    expect(cle(row({ livree: true }))).toBe('ventes.etat_livree');
    expect(cle(row({ livree: true, acceptedAt: '2026-11-26T09:30:00.000Z', readyAt: '2026-11-26T10:00:00.000Z' }))).toBe('ventes.etat_livree');
    expect(cle(row({ readyAt: '2026-11-26T10:00:00.000Z' }))).toBe('ventes.etat_prete');
    expect(cle(row({ acceptedAt: '2026-11-26T09:30:00.000Z' }))).toBe('ventes.etat_preparation');
    expect(cle(row())).toBe('ventes.etat_payee');
  });

  it('the Séra line stands only while a listed sale is still on its way', () => {
    const suite = (rows: FeedVente[]): boolean => ecranDesVentes(vueDesVentes(rows, false, null)).suiteSera;
    expect(suite([row(), LIVREE]), 'one sale still on its way').toBe(true);
    expect(suite([row()])).toBe(true);
    expect(suite([LIVREE, row({ orderId: 'ord-l2', livree: true })]), 'every listed sale delivered').toBe(false);
    expect(suite([LIVREE, retenue()]), 'the held sale is not listed; the listed one is delivered').toBe(false);
    for (const vue of [{ kind: 'loading' } as const, { kind: 'unreachable' } as const, vueDesVentes([], false, null), vueDesVentes([retenue()], false, null)]) {
      expect(ecranDesVentes(vue).suiteSera, `${vue.kind}: no list, no line under it`).toBe(false);
    }
  });
});

describe('the new strings live in the catalog with their register', () => {
  it('the delivered chip, and the held lines in the money register', () => {
    const entree = (key: string) => catalogue.find((e) => e.key === key);
    expect(entree('ventes.etat_livree')).toMatchObject({ fr: 'LIVRÉE PAR SÉRA', register: 'neutral' });
    expect(entree('ventes.retenue_une')).toMatchObject({
      fr: '1 vente liée à une vérification : son gain n\'est pas compté ici. Voyez « Mes gains ».',
      register: 'money',
    });
    expect(entree('ventes.retenues_plusieurs')).toMatchObject({
      fr: 'Des ventes liées à une vérification : leurs gains ne sont pas comptés ici. Voyez « Mes gains ».',
      register: 'money',
    });
    // A door sale's state speaks of what is paid and what is still owed: money.
    expect(entree('ventes.etat_livraison_payee')).toMatchObject({
      fr: "Livraison payée — l'article se paie à la porte",
      register: 'money',
    });
  });
});

describe('her net keeps its room: on both sale rows the state sits under it', () => {
  // An anatomy check, not a walk (a walk never claims appearance): WHERE the
  // chip sits decides whether a long state can take the net's width. Beside
  // the net, « Livraison payée — l'article se paie à la porte » left her net
  // no room at all on a 360 dp phone.
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  // PIN EVOLVED (REDESIGN-R4 phase 5a, R49): the « Mes ventes » row is now its
  // own component (src/ui/ventes-r4.tsx); the same anatomy is asserted there.
  const rangee = readFileSync(new URL('../src/ui/ventes-r4.tsx', import.meta.url), 'utf8');
  for (const [nom, src, chipSrc, corpsSrc, net] of [
    ['home', app, '<StatusChip tone="ink" label={t(ligne.etatKey)} />', '<View style={styles.homeSaleBody}>', 'styles.homeSaleTitle'],
    ['« Mes ventes »', rangee, '<StatusChip tone={vente.ton} label={t(vente.etatKey)} />', '<View style={S.texte}>', 'S.gain'],
  ] as const) {
    it(`the ${nom} row draws its chip inside the row body, after the net`, () => {
      const chip = src.indexOf(chipSrc);
      expect(chip, 'the chip is drawn').toBeGreaterThan(-1);
      const corps = src.lastIndexOf(corpsSrc, chip);
      expect(corps, 'the row body precedes the chip').toBeGreaterThan(-1);
      const entre = src.slice(corps, chip);
      const ouvertes = (entre.match(/<View\b[^>]*[^/]>/g) ?? []).length;
      const fermees = (entre.match(/<\/View>/g) ?? []).length;
      expect(ouvertes - fermees, 'the row body is still open where the chip is drawn').toBeGreaterThan(0);
      expect(entre.includes(net), 'the net is drawn before the chip, in the same body').toBe(true);
    });
  }
  it('a chip label wraps inside its chip instead of running past it', () => {
    const kit = readFileSync(new URL('../src/ui/kit.tsx', import.meta.url), 'utf8');
    expect(kit).toMatch(/chipText: \{[^}]*flexShrink: 1/);
  });
});
