/**
 * PANIER — continuity without an account (founder order 2026-08-22: what she
 * does on a boutique — gardés, panier — is still there when she comes back).
 *
 * The favorites.ts law applies whole: device-local, no account needed —
 * « dans votre panier » means on HER phone, and, when she is signed in, in
 * her account too (MON-COMPTE-PLUS, observerPanier below). Guarded against
 * an absent or throwing localStorage; a failed persist degrades to
 * session-only, never to a crash or a lying chip.
 *
 * KEYED PER BOUTIQUE, unlike the heart, on purpose: the same product version
 * can be listed by two resellers, and the panier is INTENT bound to this
 * boutique's own signed checkout — it must never surface on another
 * reseller's vitrine or bleed attribution across shops. The heart stays a
 * global « gardé » (decoration of taste); the panier is a per-shop shelf.
 *
 * NO COMBINED ORDER (§SP9: « preserving per-product truth, stock, and
 * economics — no combined cart »; PAYER-TOUT-1, founder ruling 2026-09-22):
 * this is a saved LIST. She may pay two or more of its articles in ONE
 * payment, but each article is still its own Quote, its own order, its own
 * parcel — the panier holds pids and nothing else, and the only total that
 * exists is the one the SERVICE states on the payment screens.
 */
const KEY = 'shopplus.panier.v1';

let mem: Map<string, string[]> | null = null;

function load(): Map<string, string[]> {
  if (mem) return mem;
  mem = new Map<string, string[]>();
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, string[]>;
      for (const [slug, pids] of Object.entries(parsed)) {
        if (Array.isArray(pids)) mem.set(slug, [...new Set(pids.filter((p) => typeof p === 'string'))]);
      }
    }
  } catch {
    /* unreadable store → start empty; the map still works for this session */
  }
  return mem;
}

function persist(map: Map<string, string[]>): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(map)));
    }
  } catch {
    /* private mode / full disk → session-only; the UI state stays true */
  }
}

/** MON-COMPTE-PLUS (canon 3.24.0) — told of every article that enters or
 *  leaves a boutique's panier: her account's write-through. */
type Observateur = (slug: string, pid: string, present: boolean) => void;
let observateur: Observateur | null = null;
export function observerPanier(fn: Observateur | null): void {
  observateur = fn;
}

/** The boutique's saved list, in the order she added. */
export function panierOf(slug: string): readonly string[] {
  return load().get(slug) ?? [];
}

export function inPanier(slug: string, pid: string): boolean {
  return panierOf(slug).includes(pid);
}

/**
 * Toggle; returns the NEW state so the caller can flip the chip it tapped.
 * `prixFcfa` — the price the boutique showed her as she added it (R4-16): her
 * panier page can then name an article whose price changed since.
 */
export function togglePanier(slug: string, pid: string, prixFcfa?: number): boolean {
  const map = load();
  const list = map.get(slug) ?? [];
  const on = !list.includes(pid);
  const next = on ? [...list, pid] : list.filter((p) => p !== pid);
  if (next.length === 0) map.delete(slug);
  else map.set(slug, next);
  persist(map);
  if (on && prixFcfa !== undefined) ecrirePrix(slug, new Map([[pid, prixFcfa]]), false);
  if (!on) oublierPrix(slug, [pid]);
  observateur?.(slug, pid, on);
  return on;
}

/**
 * PAYER-TOUT-1 — the articles she PAID at once leave her panier, once the
 * operator has confirmed the payment (never before: a failed payment keeps
 * her panier as it was). A paid panier left standing would offer to pay it
 * again.
 */
export function retirerDuPanier(slug: string, pids: readonly string[]): void {
  const map = load();
  const avant = map.get(slug) ?? [];
  const next = avant.filter((p) => !pids.includes(p));
  if (next.length === 0) map.delete(slug);
  else map.set(slug, next);
  persist(map);
  oublierPrix(slug, pids);
  for (const pid of avant) if (pids.includes(pid)) observateur?.(slug, pid, false);
}

/**
 * R4-16 — THE PRICE SHE SAW, per article of her panier: the boutique's price
 * as it stood when she added the article, or when her panier page last showed
 * it, or when she accepted a new one. Her panier page compares it with today's
 * price, names an article whose price changed, and asks her to accept the new
 * price before paying. A price of the boutique's own page, never a total and
 * never a franc the payment uses: every franc paid is the service's, on the
 * payment screens. Its own key, so the panier's stored shape never changes.
 */
const PRIX_KEY = 'shopplus.panier.prix.v1';

let memPrix: Map<string, Map<string, number>> | null = null;

function loadPrix(): Map<string, Map<string, number>> {
  if (memPrix) return memPrix;
  memPrix = new Map();
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(PRIX_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Record<string, unknown>>;
      for (const [slug, prix] of Object.entries(parsed)) {
        if (prix === null || typeof prix !== 'object') continue;
        const m = new Map<string, number>();
        for (const [pid, f] of Object.entries(prix)) if (Number.isSafeInteger(f) && (f as number) >= 0) m.set(pid, f as number);
        if (m.size > 0) memPrix.set(slug, m);
      }
    }
  } catch {
    /* unreadable store → no price known; nothing is claimed as changed */
  }
  return memPrix;
}

function persistPrix(map: Map<string, Map<string, number>>): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PRIX_KEY, JSON.stringify(Object.fromEntries([...map].map(([slug, m]) => [slug, Object.fromEntries(m)]))));
    }
  } catch {
    /* session-only, like the panier itself */
  }
}

/** `inconnusSeulement` — keep a price already noted (what she saw stays what she saw). */
function ecrirePrix(slug: string, prix: ReadonlyMap<string, number>, inconnusSeulement: boolean): void {
  const map = loadPrix();
  const m = map.get(slug) ?? new Map<string, number>();
  let change = false;
  for (const [pid, f] of prix) {
    if (inconnusSeulement && m.has(pid)) continue;
    if (m.get(pid) !== f) {
      m.set(pid, f);
      change = true;
    }
  }
  if (!change) return;
  map.set(slug, m);
  persistPrix(map);
}

function oublierPrix(slug: string, pids: readonly string[]): void {
  const map = loadPrix();
  const m = map.get(slug);
  if (m === undefined || !pids.some((pid) => m.has(pid))) return;
  for (const pid of pids) m.delete(pid);
  if (m.size === 0) map.delete(slug);
  persistPrix(map);
}

/** The price she last saw for this article of this boutique's panier, if her phone noted one. */
export function prixVu(slug: string, pid: string): number | undefined {
  return loadPrix().get(slug)?.get(pid);
}

/** Her panier page showed these prices: noted for any article that had none
 *  (an article kept before prices were noted is never called changed). */
export function noterPrixMontres(slug: string, prix: ReadonlyMap<string, number>): void {
  ecrirePrix(slug, new Map([...prix].filter(([pid]) => inPanier(slug, pid))), true);
}

/** She accepted these new prices: they are now the prices she saw. */
export function accepterPrix(slug: string, prix: ReadonlyMap<string, number>): void {
  ecrirePrix(slug, new Map([...prix].filter(([pid]) => inPanier(slug, pid))), false);
}

/** Test seam: forget the cache so a fresh load re-reads storage. */
export function resetPanierCache(): void {
  mem = null;
  memPrix = null;
}
