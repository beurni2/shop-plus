import { beforeEach, describe, expect, it } from 'vitest';
import { accepterPrix, inPanier, noterPrixMontres, panierOf, prixVu, resetPanierCache, retirerDuPanier, togglePanier } from '../src/vitrine/panier';

// Same node-environment Storage fake as favorites.test.ts — the module's real
// surface, Map-backed.
function makeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  } as Storage;
}
(globalThis as { localStorage?: Storage }).localStorage = makeStorage();

/**
 * PANIER-VITRINE-1 — continuity without an account (founder order 2026-08-22):
 * what she puts in her panier on a boutique is still there when she comes
 * back. Device-local like the heart (NORTH-STAR-1 precedent): no account, no
 * backend, no sync claim. KEYED PER BOUTIQUE — her intent on one reseller's
 * vitrine must never surface on another's (the same product version can be
 * listed by two resellers; the panier is intent bound to THIS boutique's own
 * checkout, so it never bleeds attribution across shops).
 */
describe('panier — a device-local, per-boutique saved list', () => {
  beforeEach(() => {
    resetPanierCache();
    localStorage.clear();
  });

  it('TOGGLE ON, TOGGLE OFF — and the answer is the state it just became', () => {
    expect(inPanier('aicha-4821', 'pv-1')).toBe(false);
    expect(togglePanier('aicha-4821', 'pv-1')).toBe(true);
    expect(inPanier('aicha-4821', 'pv-1')).toBe(true);
    expect(togglePanier('aicha-4821', 'pv-1')).toBe(false);
    expect(inPanier('aicha-4821', 'pv-1')).toBe(false);
  });

  it('IT PERSISTS — a fresh load re-reads what the last visit kept, in the order she added', () => {
    togglePanier('aicha-4821', 'pv-2');
    togglePanier('aicha-4821', 'pv-1');
    resetPanierCache(); // a new page load
    expect(panierOf('aicha-4821')).toEqual(['pv-2', 'pv-1']);
  });

  it('PER BOUTIQUE — one vitrine\'s panier never appears on another, even for the same pid', () => {
    togglePanier('aicha-4821', 'pv-1');
    expect(inPanier('binta-7305', 'pv-1')).toBe(false);
    expect(panierOf('binta-7305')).toEqual([]);
    togglePanier('binta-7305', 'pv-9');
    resetPanierCache();
    expect(panierOf('aicha-4821')).toEqual(['pv-1']);
    expect(panierOf('binta-7305')).toEqual(['pv-9']);
  });

  it('an emptied panier leaves no residue for its boutique', () => {
    togglePanier('aicha-4821', 'pv-1');
    togglePanier('aicha-4821', 'pv-1');
    resetPanierCache();
    expect(panierOf('aicha-4821')).toEqual([]);
  });

  it('A BROKEN STORE DEGRADES TO SESSION-ONLY, never to a crash', () => {
    const original = localStorage.setItem.bind(localStorage);
    // eslint-disable-next-line no-global-assign
    localStorage.setItem = () => { throw new Error('quota'); };
    try {
      expect(togglePanier('aicha-4821', 'pv-9')).toBe(true); // no throw
      expect(inPanier('aicha-4821', 'pv-9')).toBe(true); // the session still works
    } finally {
      localStorage.setItem = original;
    }
  });

  it('an unreadable stored value starts empty instead of crashing the page', () => {
    localStorage.setItem('shopplus.panier.v1', '{not json');
    resetPanierCache();
    expect(panierOf('aicha-4821')).toEqual([]);
  });
});

/**
 * R4-16 — THE PRICE SHE SAW, kept beside her panier so her panier page can name
 * an article whose price changed since. Its own key: the panier's stored shape
 * (pids, nothing else) never changes, so an older page, her account's copy and
 * the checkout read it exactly as before.
 */
describe('panier — the price she saw, per article', () => {
  beforeEach(() => {
    resetPanierCache();
    localStorage.clear();
  });

  it('an add notes the price her tile showed; the panier itself still stores pids only', () => {
    togglePanier('aicha-4821', 'pv-1', 11_500);
    expect(prixVu('aicha-4821', 'pv-1')).toBe(11_500);
    expect(JSON.parse(localStorage.getItem('shopplus.panier.v1')!)).toEqual({ 'aicha-4821': ['pv-1'] });
    resetPanierCache(); // a fresh load
    expect(prixVu('aicha-4821', 'pv-1')).toBe(11_500);
  });

  it('taking an article off forgets its price, and adding it back notes today\'s', () => {
    togglePanier('aicha-4821', 'pv-1', 11_500);
    togglePanier('aicha-4821', 'pv-1');
    expect(prixVu('aicha-4821', 'pv-1')).toBeUndefined();
    expect(localStorage.getItem('shopplus.panier.prix.v1')).toBe('{}');
    togglePanier('aicha-4821', 'pv-1', 12_500);
    expect(prixVu('aicha-4821', 'pv-1')).toBe(12_500);
  });

  it('paid articles leave with their prices; the others keep theirs', () => {
    togglePanier('aicha-4821', 'pv-1', 1_000);
    togglePanier('aicha-4821', 'pv-2', 2_000);
    retirerDuPanier('aicha-4821', ['pv-1']);
    expect(prixVu('aicha-4821', 'pv-1')).toBeUndefined();
    expect(prixVu('aicha-4821', 'pv-2')).toBe(2_000);
  });

  it('a price the page showed is noted only where none was: what she saw stays what she saw', () => {
    togglePanier('aicha-4821', 'pv-1', 1_000);
    togglePanier('aicha-4821', 'pv-2'); // kept before prices were noted
    noterPrixMontres('aicha-4821', new Map([['pv-1', 1_500], ['pv-2', 2_500], ['pv-hors', 9_000]]));
    expect(prixVu('aicha-4821', 'pv-1')).toBe(1_000);
    expect(prixVu('aicha-4821', 'pv-2')).toBe(2_500);
    expect(prixVu('aicha-4821', 'pv-hors')).toBeUndefined(); // not in her panier
  });

  it('her yes makes the new price the one she saw — only for articles in her panier, only in this boutique', () => {
    togglePanier('aicha-4821', 'pv-1', 1_000);
    togglePanier('binta-7305', 'pv-1', 1_000);
    accepterPrix('aicha-4821', new Map([['pv-1', 1_500], ['pv-hors', 9_000]]));
    expect(prixVu('aicha-4821', 'pv-1')).toBe(1_500);
    expect(prixVu('aicha-4821', 'pv-hors')).toBeUndefined();
    expect(prixVu('binta-7305', 'pv-1')).toBe(1_000);
  });

  it('an unreadable or odd price store claims nothing, and a broken store never crashes the add', () => {
    localStorage.setItem('shopplus.panier.prix.v1', '{not json');
    resetPanierCache();
    expect(prixVu('aicha-4821', 'pv-1')).toBeUndefined();
    localStorage.setItem('shopplus.panier.prix.v1', JSON.stringify({ 'aicha-4821': { 'pv-1': '1000', 'pv-2': -5, 'pv-3': 2.5, 'pv-4': 4_000 } }));
    resetPanierCache();
    expect(prixVu('aicha-4821', 'pv-1')).toBeUndefined();
    expect(prixVu('aicha-4821', 'pv-2')).toBeUndefined();
    expect(prixVu('aicha-4821', 'pv-3')).toBeUndefined();
    expect(prixVu('aicha-4821', 'pv-4')).toBe(4_000);
    const original = localStorage.setItem.bind(localStorage);
    localStorage.setItem = () => { throw new Error('quota'); };
    try {
      expect(togglePanier('aicha-4821', 'pv-9', 3_000)).toBe(true);
      expect(prixVu('aicha-4821', 'pv-9')).toBe(3_000); // this visit still knows
    } finally {
      localStorage.setItem = original;
    }
  });
});
