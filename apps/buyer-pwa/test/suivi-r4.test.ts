import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCliente } from '../src/cliente/flow';
import type { QuoteFetch, OrderFetch, RemiseFetch } from '../src/cliente/quote-model';
import type { ServerOrder } from '../src/cliente/quote-port';
import { heureDuFait, heureLocale, renderC7, type ClienteProduit, type ClienteQuote } from '../src/cliente/screens';
import { t } from '../src/i18n';

/**
 * ═══ REDESIGN-R4 B43 · B44 · B46 · B53 · B54 · B57 — HER TRACKING PAGE ═══
 *
 * The page says where her parcel is in its TITLE, from the same proven step the
 * timeline shows; each proven step carries the time the SERVICE recorded it; the
 * page says when it last heard the service; what she still owes at her door is
 * the ORDER's own figure; and ONE action leads, chosen by the facts.
 *
 * The renderer half reads strings. The flow half drives the REAL flow
 * (`createCliente`, no app code stubbed) with the same doubles as
 * porte-vers-merci.test.ts — a DOM container that records `innerHTML` and
 * hands events to the flow's own listeners (it may NEVER claim anything about
 * appearance), and a scripted service at the flow's own port seam, bound to the
 * real one: an order read answers the order's marks, or nothing at all.
 */

const REEL = { step: 2, problem: false, demo: true, reel: true, commande: 'ord-abc-123' } as const;
const CTA = /class="cl-cta[^"]*"[^>]*data-action="([a-z-]+)"/g;
/** The actions that wear the primary dress — there must be exactly one. */
const primaires = (html: string): string[] => [...html.matchAll(CTA)].map((m) => m[1]!);
const titre = (html: string): string => /data-role="titre-suivi">([^<]*)</.exec(html)?.[1] ?? '';

describe('B43/B44/B46 — the title follows the proven step, never ahead of it', () => {
  it('step 1 « Suivre ma commande », 2 in preparation, 3 ready, 4 en route, 5 arrived', () => {
    expect(titre(renderC7({ ...REEL, step: 1 }))).toBe('Suivre ma commande');
    expect(titre(renderC7({ ...REEL, step: 2 }))).toBe('Votre colis est en préparation');
    expect(titre(renderC7({ ...REEL, step: 3 }))).toBe('Votre colis est prêt');
    expect(titre(renderC7({ ...REEL, step: 4 }))).toBe('Votre colis est en route');
    expect(titre(renderC7({ ...REEL, step: 5 }))).toBe('Votre livreur est arrivé');
  });
  it('over a refund the title is the refund’s own state (B53/B54)', () => {
    const r = (etat: 'en_cours' | 'fait' | 'rien'): string => titre(renderC7({ ...REEL, step: 5, remboursement: { etat, montant: etat === 'rien' ? 0 : 11_500 } }));
    expect(r('en_cours')).toBe('Remboursement en cours');
    expect(r('fait')).toBe('Remboursement confirmé');
    expect(r('rien')).toBe('Colis retourné');
  });
  it('the refund card no longer repeats the title over the amount', () => {
    const html = renderC7({ ...REEL, step: 5, remboursement: { etat: 'en_cours', montant: 11_500 } });
    expect(html).not.toContain('cl-rembourse-overline');
    expect(html).toContain('11 500 FCFA vous reviennent');
  });
});

describe('B43 — each proven step carries the time the service recorded it', () => {
  const ici = new Date(2026, 11, 15, 10, 42);
  const a = (h: number, m: number, jour = 15): string => new Date(2026, 11, jour, h, m).toISOString();
  it('hh:mm today, « jj/mm hh:mm » another day', () => {
    expect(heureDuFait(a(10, 18), ici)).toBe('10:18');
    expect(heureDuFait(a(9, 5, 14), ici)).toBe('14/12 09:05');
    expect(heureLocale(new Date(2026, 0, 1, 7, 3))).toBe('07:03');
  });
  it('a time stands only beside a step the marks prove — never an estimate for one ahead', () => {
    const marques = { acceptedAt: a(10, 12), readyAt: a(10, 18), departedAt: a(10, 35) };
    const html = renderC7({ ...REEL, step: 4, marques });
    const heures = [...html.matchAll(/data-role="heure-etape">([^<]*)</g)].map((m) => m[1]);
    expect(heures).toEqual([heureDuFait(marques.acceptedAt), heureDuFait(marques.readyAt), heureDuFait(marques.departedAt)]);
    // step 1 has no mark of its own; steps 5-6 are not proven: no time
    expect(heures).toHaveLength(3);
    // no marks ⇒ no time anywhere (the harness and a first read that failed)
    expect(renderC7({ ...REEL, step: 4 })).not.toContain('heure-etape');
  });
  it('over a refund the step it stopped in keeps the time it began, never a tick, and none is « maintenant »', () => {
    const marques = { acceptedAt: a(10, 12), readyAt: a(10, 18), departedAt: a(10, 35), arrivedAt: a(10, 52) };
    const html = renderC7({ ...REEL, step: 5, marques, remboursement: { etat: 'en_cours', montant: 11_500 } });
    expect(html.match(/cl-tl-dot-done/g)).toHaveLength(4);
    expect(html.match(/data-role="heure-etape"/g)).toHaveLength(4);
    expect(html).not.toContain('cl-now-badge');
    // an article not available at step 2: « Préparée » was begun, never finished
    const indispo = renderC7({ ...REEL, step: 2, marques: { acceptedAt: a(10, 12) }, remboursement: { etat: 'en_cours', montant: 12_500, motif: 'indisponible' } });
    expect(indispo.match(/cl-tl-dot-done/g)).toHaveLength(1);
  });
});

describe('B43/B57 — how fresh the facts are', () => {
  afterEach(() => vi.useRealTimers());
  it('« Dernière actualisation » states the last answered read, and a failed read keeps it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 11, 0));
    const luA = new Date(2026, 11, 15, 10, 42).getTime();
    const html = renderC7({ ...REEL, luA });
    expect(html).toContain(`data-role="derniere-lecture">Dernière actualisation : 10:42<`);
    const panne = renderC7({ ...REEL, luA, horsPortee: true });
    expect(panne).toContain('data-role="suivi-hors-portee"');
    expect(panne).toContain('Dernière actualisation : 10:42');
    expect(renderC7(REEL)).not.toContain('derniere-lecture');
  });
  it('a last read from another day says its day: old facts never pass for fresh ones', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 16, 8, 5));
    const luA = new Date(2026, 11, 15, 23, 50).getTime();
    expect(renderC7({ ...REEL, luA, horsPortee: true })).toContain('Dernière actualisation : 15/12 23:50');
  });
  it('a read failed while the door leads: the refresh is offered at once, quietly (B57)', () => {
    const html = renderC7({ ...REEL, step: 5, voirCode: true, porte: true, horsPortee: true });
    expect(primaires(html)).toEqual(['porte']);
    expect(html).toContain('class="cl-c7-btn cl-c7-plus" data-action="verifier-suivi"');
  });
});

describe('B44 — what she still owes at her door', () => {
  it('the order’s own figure, B41’s sentence; none when nothing is owed or a refund stands', () => {
    expect(renderC7({ ...REEL, step: 4, reste: 11_500 })).toContain('data-role="reste-porte">À payer à la livraison : 11 500 FCFA<');
    expect(renderC7({ ...REEL, step: 4, reste: 0 })).not.toContain('reste-porte');
    expect(renderC7({ ...REEL, step: 4 })).not.toContain('reste-porte');
    expect(renderC7({ ...REEL, step: 5, reste: 11_500, remboursement: { etat: 'en_cours', montant: 1_000 } })).not.toContain('reste-porte');
  });
});

describe('ONE primary action, chosen by the facts', () => {
  it('on the road: « Actualiser le suivi » leads, her code stays a quiet second road', () => {
    const html = renderC7({ ...REEL, step: 3, voirCode: true });
    expect(primaires(html)).toEqual(['verifier-suivi']);
    expect(html).toContain(`>${t('cl.c7.actualiser')}</button>`);
    expect(html).toContain('class="cl-c7-btn cl-c7-plus" data-action="voir-code"');
  });
  it('the rider is at her door: « Vérifier mon produit » leads (B46), the code whispers', () => {
    const html = renderC7({ ...REEL, step: 5, voirCode: true, porte: true });
    expect(primaires(html)).toEqual(['porte']);
    expect(html).toContain('>Vérifier mon produit</button>');
    expect(html).toContain('class="cl-c7-btn cl-c7-plus" data-action="voir-code"');
    expect(html).not.toContain('Je suis à la porte');
  });
  it('at the door with no door to pay from this phone: her code leads', () => {
    expect(primaires(renderC7({ ...REEL, step: 5, voirCode: true, porte: false }))).toEqual(['voir-code']);
  });
  it('a refund moving: ask for it again; finished: « C’est terminé »', () => {
    const enCours = renderC7({ ...REEL, step: 5, voirCode: true, remboursement: { etat: 'en_cours', montant: 11_500 } });
    expect(primaires(enCours)).toEqual(['verifier-suivi']);
    expect(enCours).toContain(`>${t('cl.c7.actualiser_remboursement')}</button>`);
    expect(enCours).not.toContain('data-action="voir-code"');
    expect(enCours).not.toContain('data-action="porte"');
    const fait = renderC7({ ...REEL, step: 5, terminee: true, remboursement: { etat: 'fait', montant: 11_500 } });
    expect(primaires(fait)).toEqual(['suivi-terminer']);
  });
  it('her own read in flight: the button waits, disabled, and says so', () => {
    const html = renderC7({ ...REEL, lecture: true });
    expect(html).toContain('data-action="verifier-suivi" data-role="actualiser" disabled aria-busy="true">Actualisation…</button>');
  });
  it('the harness keeps its lever and has nothing to read', () => {
    const html = renderC7({ step: 2, problem: false, demo: true });
    expect(primaires(html)).toEqual([]);
    expect(html).toContain('data-action="simuler"');
    expect(html).not.toContain('data-action="verifier-suivi"');
  });
});

describe('B43 — the order she follows, first', () => {
  it('the article with its size, its photo, and the reference she can read out', () => {
    const html = renderC7({ ...REEL, produit: { nom: 'Robe <brodée>', variante: 'Taille M', photo: 'https://m/p.jpg' } });
    expect(html).toContain('<img class="cl-c7-photo" src="https://m/p.jpg"');
    expect(html).toContain('Robe &lt;brodée&gt;');
    expect(html).toContain('<span class="cl-cmd">Réf. ABC123</span>');
  });
  it('a re-entry knows no name: the reference alone; no order and no name: no card', () => {
    const html = renderC7(REEL);
    expect(html).toContain('data-role="commande-suivie"');
    expect(html).not.toContain('cl-c7-nom');
    expect(renderC7({ step: 2, problem: false, demo: true })).not.toContain('commande-suivie');
  });
});

/* ─────────────────────────── the DOM stand-ins ──────────────────────────── */

class FauxElement {
  attrs: Record<string, string>;
  value = '';
  selectionStart: number | null = null;
  constructor(attrs: Record<string, string>) {
    this.attrs = attrs;
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  /** Real-DOM semantics for the one selector the flow uses on a tap target:
   *  an element that carries `data-action` is its own closest match. */
  closest(selector: string): FauxElement | null {
    return selector === '[data-action]' && this.attrs['data-action'] !== undefined ? this : null;
  }
  querySelector(): null {
    return null;
  }
  setSelectionRange(): void {}
}

interface FauxConteneur {
  innerHTML: string;
  classList: { add: () => void; remove: () => void; toggle: () => void };
  style: { setProperty: () => void };
  addEventListener: (type: string, h: (ev: unknown) => void) => void;
  removeEventListener: () => void;
  querySelector: () => null;
  dispatch: (type: string, ev: unknown) => void;
}

function fauxConteneur(): FauxConteneur {
  const handlers: Record<string, Array<(ev: unknown) => void>> = {};
  return {
    innerHTML: '',
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    style: { setProperty: () => {} },
    addEventListener(type, h) {
      (handlers[type] ??= []).push(h);
    },
    removeEventListener: () => {},
    querySelector: () => null,
    dispatch(type, ev) {
      for (const h of handlers[type] ?? []) h(ev);
    },
  };
}

/** Press a control — and FIRST prove it is on the screen. A tap on a control
 *  the renderer did not emit would be the test lying about reachability. */
function presser(c: FauxConteneur, action: string, attrs: Record<string, string> = {}): void {
  expect(c.innerHTML, `l'action « ${action} » doit être à l'écran avant d'être pressée`).toContain(
    `data-action="${action}"`,
  );
  c.dispatch('click', { target: new FauxElement({ 'data-action': action, ...attrs }) });
}

/** Type into one of C3's fields through the flow's own input listener. */
function taper(c: FauxConteneur, role: string, valeur: string): void {
  const el = new FauxElement({ 'data-role': role });
  el.value = valeur;
  el.selectionStart = valeur.length;
  c.dispatch('input', { target: el });
}

/** Drain the microtask/timer seam without advancing past any real rung. */
async function souffler(fois = 6): Promise<void> {
  for (let i = 0; i < fois; i += 1) await vi.advanceTimersByTimeAsync(0);
}


/* ─────────────────────── the scripted tracking service ──────────────────── */

const ISO = '2026-08-13T09:00:00.000Z';
const QUOTE: ClienteQuote = {
  produitFcfa: 11_500,
  feeToday: 1_000,
  feeTomorrow: 1_000,
  totalToday: 12_500,
  totalTomorrow: 12_500,
  splitsToday: { A: { paidNow: 12_500, dueAtDelivery: 0 }, B: { paidNow: 1_000, dueAtDelivery: 11_500 } },
  splitsTomorrow: { A: { paidNow: 12_500, dueAtDelivery: 0 }, B: { paidNow: 1_000, dueAtDelivery: 11_500 } },
};
const PRODUIT: ClienteProduit = {
  shopName: 'Chez Awa', prenom: 'Awa', slug: 'chez-awa', productName: 'Pagne tissé main', zone: 'Gounghin',
  priceFcfa: 11_500, assetRefs: [], inStock: true,
};

interface ScriptSuivi {
  doorLeg: 'none' | 'due' | 'paid';
  /** The marks the service holds — moved only by the test. */
  marques: Partial<Pick<ServerOrder, 'acceptedAt' | 'readyAt' | 'departedAt' | 'arrivedAt'>>;
  /** Every order read the flow makes — the watch's pulse. */
  etatReads: number;
  /** The service cannot be reached: every read answers `unreachable`. */
  injoignable: boolean;
  /** Present ⇒ the NEXT read waits on this gate (a read held in flight). */
  retenue: Promise<void> | null;
  /** Every read from now on stays in flight for good (a network that went quiet). */
  gele: boolean;
}

function serviceScripte(script: ScriptSuivi): (quartier: string) => Promise<QuoteFetch> {
  const ordre = (): ServerOrder => ({
    orderId: 'ord-suivi-1',
    state: 'confirmed',
    amountPaidAtCheckout: script.doorLeg === 'none' ? 12_500 : 1_000,
    // The ORDER's own figure, on purpose not the quote's (11 500): what her
    // tracking states at the door must be the one the service recorded.
    amountDueAtDelivery: script.doorLeg === 'none' ? 0 : 11_350,
    buyerRef: 'ref-suivi-1',
    doorLeg: script.doorLeg,
    ...script.marques,
  });
  return async (): Promise<QuoteFetch> => ({
    status: 'ready',
    quote: QUOTE,
    bIndisponible: false,
    ids: { fullQuoteId: 'q-full-1', commandId: 'cmd-1', doorQuoteId: 'q-door-1', doorCommandId: 'cmd-door-1' },
    expiry: '2100-01-01T00:00:00.000Z',
    reserve: async (): Promise<{ status: 'reserved' }> => ({ status: 'reserved' }),
    commander: async (): Promise<OrderFetch> => ({ status: 'order', order: ordre() }),
    etatCommande: async (): Promise<OrderFetch> => {
      script.etatReads += 1;
      const retenue = script.retenue;
      if (retenue !== null) {
        script.retenue = null;
        await retenue;
      }
      if (script.gele) await new Promise<void>(() => {});
      return script.injoignable ? { status: 'unreachable' } : { status: 'order', order: ordre() };
    },
    payerALaPorte: async (): Promise<OrderFetch> => ({ status: 'order', order: ordre() }),
    // BOUND: the remise route answers nothing before arrival — no code here.
    remise: async (): Promise<RemiseFetch> => ({ status: 'refused' }),
  });
}

/** C1 → C3 → C4 → C5 (mode) → confirmed C6 → C7, the first read landed. */
async function jusquAuSuivi(c: FauxConteneur, mode: 'A' | 'B'): Promise<void> {
  presser(c, 'commander');
  presser(c, 'quartier-ouvrir');
  presser(c, 'zone', { 'data-zone': 'Gounghin' });
  presser(c, 'quartier-confirmer');
  taper(c, 'phone', '70 12 34 56');
  taper(c, 'repere', 'Face à la pharmacie du marché');
  presser(c, 'continuer-c3');
  await souffler();
  presser(c, 'continuer-c4');
  presser(c, 'choix-paiement', { 'data-mode': mode });
  presser(c, 'payer');
  await souffler();
  expect(c.innerHTML).toContain('data-screen="C6"');
  presser(c, 'suivre');
  await souffler();
  expect(c.innerHTML).toContain('data-screen="C7"');
}

const fraicheur = (c: FauxConteneur): string => /data-role="derniere-lecture">([^<]*)</.exec(c.innerHTML)?.[1] ?? '';

describe('B43/B44/B57 — the tracking page, driven on the real flow', () => {
  const vraiHTMLElement = globalThis.HTMLElement as unknown;
  let arrets: Array<() => void> = [];
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 0));
    (globalThis as Record<string, unknown>)['HTMLElement'] = FauxElement;
  });
  afterEach(() => {
    for (const arreter of arrets) arreter();
    arrets = [];
    (globalThis as Record<string, unknown>)['HTMLElement'] = vraiHTMLElement;
    vi.useRealTimers();
  });
  function monter(script: ScriptSuivi): FauxConteneur {
    const c = fauxConteneur();
    arrets.push(createCliente(c as unknown as HTMLElement, { produit: PRODUIT, quoteSource: serviceScripte(script) }));
    return c;
  }
  const nouveau = (doorLeg: ScriptSuivi['doorLeg'] = 'none'): ScriptSuivi => ({
    doorLeg, marques: { acceptedAt: ISO, readyAt: ISO, departedAt: ISO }, etatReads: 0, injoignable: false, retenue: null, gele: false,
  });

  it('the title, the times and the freshness come off the order her service answered', async () => {
    const script = nouveau();
    const c = monter(script);
    await jusquAuSuivi(c, 'A');
    expect(c.innerHTML).toContain('data-role="titre-suivi">Votre colis est en route<');
    expect(c.innerHTML.match(/data-role="heure-etape"/g)).toHaveLength(3);
    expect(fraicheur(c)).toBe('Dernière actualisation : 10:00');
    expect(c.innerHTML).toContain('>Pagne tissé main<');
    // the rider records his arrival: the next read moves the title, never sooner
    script.marques = { ...script.marques, arrivedAt: ISO };
    await vi.advanceTimersByTimeAsync(2_500);
    expect(c.innerHTML).toContain('data-role="titre-suivi">Votre livreur est arrivé<');
  });

  it('« Actualiser le suivi » takes ONE read now and the watch carries on — never two watches side by side', async () => {
    const script = nouveau();
    const c = monter(script);
    await jusquAuSuivi(c, 'A');
    // let the ladder reach its held rung, then measure its pulse
    await vi.advanceTimersByTimeAsync(120_000);
    let avant = script.etatReads;
    await vi.advanceTimersByTimeAsync(200_000);
    const pouls = script.etatReads - avant;
    expect(pouls).toBeGreaterThan(0);
    // her tap: one read at once, and the time on screen moves with it
    vi.setSystemTime(new Date(2026, 11, 15, 10, 30));
    avant = script.etatReads;
    presser(c, 'verifier-suivi');
    await souffler();
    expect(script.etatReads - avant).toBe(1);
    expect(fraicheur(c)).toBe('Dernière actualisation : 10:30');
    // …and afterwards the same pulse as before, not twice it
    avant = script.etatReads;
    await vi.advanceTimersByTimeAsync(200_000);
    expect(script.etatReads - avant).toBeLessThanOrEqual(pouls);
  });

  it('while her read is out, the button waits and a second tap asks nothing more', async () => {
    const script = nouveau();
    const c = monter(script);
    await jusquAuSuivi(c, 'A');
    let lacher: () => void = () => {};
    script.retenue = new Promise<void>((r) => { lacher = r; });
    const avant = script.etatReads;
    presser(c, 'verifier-suivi');
    await souffler();
    expect(c.innerHTML).toContain('aria-busy="true">Actualisation…</button>');
    presser(c, 'verifier-suivi');
    await souffler();
    expect(script.etatReads - avant).toBe(1);
    lacher();
    await souffler();
    expect(c.innerHTML).not.toContain('aria-busy');
    expect(c.innerHTML).toContain('data-action="verifier-suivi" data-role="actualiser">Actualiser le suivi</button>');
  });

  it('a read she asked for dies with the screen that asked: back on her tracking, the button is hers again', async () => {
    const script = nouveau();
    const c = monter(script);
    await jusquAuSuivi(c, 'A');
    script.gele = true;
    presser(c, 'verifier-suivi');
    await souffler();
    expect(c.innerHTML).toContain('aria-busy="true"');
    presser(c, 'voir-code');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C9"');
    // Every read stays in flight, the watch's own on her return too: only HER
    // tap may make the button wait, never a read the screen started by itself.
    presser(c, 'retour-c7');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C7"');
    expect(c.innerHTML).not.toContain('aria-busy');
    expect(c.innerHTML).toContain('<button class="cl-cta" data-action="verifier-suivi" data-role="actualiser">Actualiser le suivi<');
  });

  it('B57 — the service out of reach: the facts and their time stay, and the page says it could not ask', async () => {
    const script = nouveau();
    const c = monter(script);
    await jusquAuSuivi(c, 'A');
    expect(fraicheur(c)).toBe('Dernière actualisation : 10:00');
    script.injoignable = true;
    vi.setSystemTime(new Date(2026, 11, 15, 10, 20));
    presser(c, 'verifier-suivi');
    await souffler();
    expect(c.innerHTML).toContain('data-role="suivi-hors-portee"');
    expect(fraicheur(c)).toBe('Dernière actualisation : 10:00');
    expect(c.innerHTML).toContain('data-role="titre-suivi">Votre colis est en route<');
    expect(c.innerHTML.match(/data-role="heure-etape"/g)).toHaveLength(3);
  });

  it('B44 — pay at the door: the ORDER’s own figure on her tracking, gone once the door leg is paid', async () => {
    const script = nouveau('due');
    const c = monter(script);
    await jusquAuSuivi(c, 'B');
    expect(c.innerHTML).toContain('data-role="reste-porte">À payer à la livraison : 11 350 FCFA<');
    script.doorLeg = 'paid';
    await vi.advanceTimersByTimeAsync(2_500);
    expect(c.innerHTML).not.toContain('reste-porte');
  });
});
