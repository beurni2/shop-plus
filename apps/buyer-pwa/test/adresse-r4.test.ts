import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCliente } from '../src/cliente/flow';
import type { QuoteFetch, OrderFetch, RemiseFetch } from '../src/cliente/quote-model';
import type { ServerOrder } from '../src/cliente/quote-port';
import type { ClienteProduit, ClienteQuote } from '../src/cliente/screens';
import type { EnregistreurNote, NoteEnregistree } from '../src/cliente/voice-note';

/**
 * ═══ REDESIGN-R4 B29-B35 — « Où vous livrer ? », its two sheets, and « Votre
 * livraison », DRIVEN ═══
 *
 * The address page now asks with permanent labels and opens two sheets: the
 * quartier (B30) and her voice (B31). Each sheet has ONE promise — nothing in
 * it is hers until its confirm; « Annuler », the scrim and Échap give back
 * exactly what she had. These walks drive the real flow (createCliente — no
 * app code stubbed) and read what the page shows, what the URL registry
 * released, and what the order create was handed.
 *
 * ═══ THE DOUBLES, AND THEIR BOUNDS ═══
 *  · the DOM container and elements — record `innerHTML` verbatim and deliver
 *    events; they claim NOTHING about appearance, focus or layout (the
 *    Playwright walks in e2e/adresse-r4.spec.ts carry those).
 *  · the service — a scripted stand-in at the flow's own `quoteSource` seam;
 *    the create records the contact it was handed, verbatim.
 *  · the recorder — the flow's own `enregistreur` seam: each take is one
 *    base64 body and one fake blob URL, numbered; its permission answer can be
 *    held to stand for a prompt she has not answered yet.
 *  · `URL.revokeObjectURL` — spied, never replaced.
 */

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

function presser(c: FauxConteneur, action: string, attrs: Record<string, string> = {}): void {
  expect(c.innerHTML, `l'action « ${action} » doit être à l'écran avant d'être pressée`).toContain(
    `data-action="${action}"`,
  );
  c.dispatch('click', { target: new FauxElement({ 'data-action': action, ...attrs }) });
}

function taper(c: FauxConteneur, role: string, valeur: string): void {
  const el = new FauxElement({ 'data-role': role });
  el.value = valeur;
  el.selectionStart = valeur.length;
  c.dispatch('input', { target: el });
}

async function souffler(fois = 6): Promise<void> {
  for (let i = 0; i < fois; i += 1) await vi.advanceTimersByTimeAsync(0);
}

/* ───────────────────────── the storage stand-in ─────────────────────────── */

class FauxStorage implements Storage {
  private readonly m = new Map<string, string>();
  get length(): number {
    return this.m.size;
  }
  clear(): void {
    this.m.clear();
  }
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
  setItem(k: string, v: string): void {
    this.m.set(k, v);
  }
}

/* ──────────────────────── the recorder stand-in ─────────────────────────── */

interface Micro extends EnregistreurNote {
  /** How many times the microphone was asked for. */
  demarrages: number;
  /** How many times the microphone was stopped. */
  arrets: number;
  /** Hold the NEXT permission answer until `repondre` is called. */
  retenir: () => void;
  repondre: () => void;
  /** Hold the NEXT stop until `rendreArret` is called (a take still being put together). */
  retenirArret: () => void;
  rendreArret: () => void;
}

function fauxEnregistreur(): Micro {
  let prise = 0;
  let retenu = false;
  let enAttente: (() => void) | null = null;
  let arretRetenu = false;
  let arretEnAttente: (() => void) | null = null;
  const m: Micro = {
    demarrages: 0,
    arrets: 0,
    retenir: () => { retenu = true; },
    repondre: () => { enAttente?.(); enAttente = null; },
    retenirArret: () => { arretRetenu = true; },
    rendreArret: () => { arretEnAttente?.(); arretEnAttente = null; },
    demarrer: () => {
      m.demarrages += 1;
      if (!retenu) return Promise.resolve('recording' as const);
      retenu = false;
      return new Promise<'recording'>((ok) => { enAttente = () => ok('recording'); });
    },
    arreter: (): Promise<NoteEnregistree> => {
      m.arrets += 1;
      prise += 1;
      const note = { audioB64: `PRISE${prise}`, blobUrl: `blob:note-${prise}` };
      if (!arretRetenu) return Promise.resolve(note);
      arretRetenu = false;
      return new Promise<NoteEnregistree>((ok) => { arretEnAttente = () => ok(note); });
    },
  };
  return m;
}

/* ─────────────────────── the scripted service ───────────────────────────── */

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
  shopName: 'Chez Awa',
  prenom: 'Awa',
  slug: 'chez-awa',
  productName: 'Pagne tissé main',
  zone: 'Gounghin',
  priceFcfa: 11_500,
  assetRefs: [],
  inStock: true,
};

interface Script {
  /** The order's state AS THE SERVER HOLDS IT — moved only by the test. */
  state: 'payment_pending' | 'confirmed' | 'payment_failed';
  /** Every contact a create was handed, verbatim, in order. */
  creates: Array<Record<string, unknown> | undefined>;
  /** How the price ask answers: at once, refused (« Pas de connexion »), or never (still on the wire). */
  quote?: 'ready' | 'unreachable' | 'deferred';
}

function serviceScripte(script: Script): (quartier: string) => Promise<QuoteFetch> {
  const ordre = (): ServerOrder => ({
    orderId: 'ord-privee-1',
    state: script.state,
    amountPaidAtCheckout: 12_500,
    amountDueAtDelivery: 0,
    buyerRef: 'ref-privee-1',
    doorLeg: 'none',
    acceptedAt: ISO,
  });
  return async (): Promise<QuoteFetch> => {
    if (script.quote === 'unreachable') return { status: 'unreachable' };
    if (script.quote === 'deferred') return new Promise<QuoteFetch>(() => {});
    return {
    status: 'ready',
    quote: QUOTE,
    bIndisponible: false,
    ids: { fullQuoteId: 'q-full-1', commandId: 'cmd-1', doorQuoteId: 'q-door-1', doorCommandId: 'cmd-door-1' },
    expiry: '2100-01-01T00:00:00.000Z',
    reserve: async (): Promise<{ status: 'reserved' }> => ({ status: 'reserved' }),
    commander: async (_mode: unknown, _essai: unknown, contact?: unknown): Promise<OrderFetch> => {
      script.creates.push(contact as Record<string, unknown> | undefined);
      return { status: 'order', order: ordre() };
    },
    etatCommande: async (): Promise<OrderFetch> => ({ status: 'order', order: ordre() }),
    payerALaPorte: async (): Promise<OrderFetch> => ({ status: 'order', order: ordre() }),
    remise: async (): Promise<RemiseFetch> => ({ status: 'code', code: '654321' }),
    };
  };
}

/** The stage alone, without the sheet layer the flow paints beside it. */
function page(c: FauxConteneur): string {
  const html = c.innerHTML;
  const fin = html.indexOf('<div class="cl-scrim cl-scrim-feuille"');
  return fin === -1 ? html : html.slice(0, fin);
}

const LIEN = 'chez-awa#pagne-1';
const PHONE = '70 12 34 56';
const REPERE = 'Face au grand portail';

describe('REDESIGN-R4 B29-B35 — the address page, its sheets, and the delivery review', () => {
  const vraiHTMLElement = globalThis.HTMLElement as unknown;
  let arrets: Array<() => void> = [];
  let revoques: string[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as Record<string, unknown>)['HTMLElement'] = FauxElement;
    revoques = [];
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
      revoques.push(url);
    });
  });

  afterEach(() => {
    for (const arreter of arrets) arreter();
    arrets = [];
    (globalThis as Record<string, unknown>)['HTMLElement'] = vraiHTMLElement;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function monter(script: Script): { c: FauxConteneur; micro: Micro } {
    const c = fauxConteneur();
    const micro = fauxEnregistreur();
    const arreter = createCliente(c as unknown as HTMLElement, {
      produit: PRODUIT,
      quoteSource: serviceScripte(script),
      enregistreur: micro,
    });
    arrets.push(arreter);
    presser(c, 'commander');
    expect(c.innerHTML).toContain('data-screen="C3"');
    return { c, micro };
  }

  async function payer(c: FauxConteneur): Promise<void> {
    presser(c, 'continuer-c3');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C4"');
    presser(c, 'continuer-c4');
    presser(c, 'choix-paiement', { 'data-mode': 'A' });
    presser(c, 'payer');
    await souffler();
  }

  it('B29 — the page asks with labels and its own actions: « Vérifier la livraison », then « Vérifier le paiement »', async () => {
    const script: Script = { state: 'payment_pending', creates: [] };
    const { c } = monter(script);
    // PIN EVOLVED (R4-SUITE): the step title is now the page's one h1 (was a div).
    expect(c.innerHTML).toContain('<h1 class="cl-steptitle">Où vous livrer ?</h1>');
    // PIN EVOLVED (R4-SUITE): the grey button still takes the tap (aria-disabled, not disabled), so it can say what is missing.
    expect(c.innerHTML).toContain('data-action="continuer-c3" aria-disabled="true">Vérifier la livraison</button>');
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'repere', REPERE);
    taper(c, 'phone', PHONE);
    presser(c, 'continuer-c3');
    await souffler();
    expect(c.innerHTML).toContain('<h1 class="cl-steptitle">Votre livraison</h1>');
    expect(c.innerHTML).toContain('data-action="continuer-c4">Vérifier le paiement</button>');
  });

  it('R4-SUITE — « Vérifier la livraison » on an unfinished page names the first thing missing, in page order (quartier, then repère or note, then numéro), and asks nothing of the service', async () => {
    const script: Script = { state: 'payment_pending', creates: [] };
    const { c } = monter(script);
    const manque = (): string => /data-role="c3-manque"[^>]*>([^<]*)</.exec(c.innerHTML)?.[1] ?? '';
    presser(c, 'continuer-c3');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C3"');
    expect(manque()).toBe('Choisissez d’abord votre quartier.');
    expect(c.innerHTML).toContain('aria-describedby="cl-c3-quartier-aide cl-c3-manque"');

    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    expect(c.innerHTML, 'given, the line about it goes').not.toContain('data-role="c3-manque"');

    presser(c, 'continuer-c3');
    expect(manque()).toBe('Écrivez un repère, ou laissez une note vocale.');
    expect(c.innerHTML).toContain('data-role="repere" aria-describedby="cl-c3-repere-aide cl-c3-manque" aria-invalid="true"');

    taper(c, 'repere', REPERE);
    presser(c, 'continuer-c3');
    expect(manque()).toBe('Écrivez votre numéro de 8 chiffres.');
    expect(c.innerHTML).toContain('aria-invalid="true" type="tel"');

    taper(c, 'phone', PHONE);
    presser(c, 'continuer-c3');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C4"');
    expect(script.creates, 'nothing was ordered on the way').toEqual([]);
  });

  it('B30 — a pressed chip is only a candidate: « Annuler » keeps the page as it was; « Confirmer ce quartier » makes it hers, and that is the quartier the order carries', async () => {
    const script: Script = { state: 'payment_pending', creates: [] };
    const { c } = monter(script);
    presser(c, 'quartier-ouvrir');
    expect(c.innerHTML).toContain('data-feuille="quartier"');
    presser(c, 'zone', { 'data-zone': 'Pissy' });
    presser(c, 'feuille-annuler');
    expect(c.innerHTML).not.toContain('data-feuille="quartier"');
    expect(page(c), 'Annuler must not have chosen Pissy').toContain('data-action="quartier-ouvrir"');
    expect(page(c)).not.toContain('data-role="zone-choisie"');

    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    expect(c.innerHTML).not.toContain('data-feuille="quartier"');
    expect(page(c)).toContain('data-role="zone-choisie"');
    expect(page(c)).toContain('<span class="cl-zone-choisie-nom">Gounghin</span>');

    // « Changer » reopens it with her quartier held; Échap is « Annuler ».
    presser(c, 'zone-changer');
    expect(c.innerHTML).toContain('cl-chip cl-chip-on" data-action="zone" data-zone="Gounghin" aria-pressed="true"');
    presser(c, 'zone', { 'data-zone': 'Pissy' });
    c.dispatch('keydown', { key: 'Escape', preventDefault: () => {} });
    expect(c.innerHTML).not.toContain('data-feuille="quartier"');
    expect(page(c)).toContain('<span class="cl-zone-choisie-nom">Gounghin</span>');

    // The scrim is « Annuler » too.
    presser(c, 'zone-changer');
    presser(c, 'zone', { 'data-zone': 'Pissy' });
    presser(c, 'feuille-annuler');
    expect(page(c)).toContain('<span class="cl-zone-choisie-nom">Gounghin</span>');

    // A confirmed change rides the wire.
    presser(c, 'zone-changer');
    presser(c, 'zone', { 'data-zone': 'Pissy' });
    presser(c, 'quartier-confirmer');
    taper(c, 'repere', REPERE);
    taper(c, 'phone', PHONE);
    await payer(c);
    expect(script.creates[0]?.['quartier']).toBe('Pissy');
  });

  it('B30 — her own word, when the list does not know it, is offered and confirmed like any quartier', () => {
    const { c } = monter({ state: 'payment_pending', creates: [] });
    presser(c, 'quartier-ouvrir');
    taper(c, 'quartier-filtre', 'Tanghin-Dassouri');
    presser(c, 'zone', { 'data-zone': 'Tanghin-Dassouri' });
    presser(c, 'quartier-confirmer');
    expect(page(c)).toContain('<span class="cl-zone-choisie-nom">Tanghin-Dassouri</span>');
  });

  it('B31 — a take is hers only once kept; « Annuler » releases the new take and gives back the kept one, which is the note the order carries', async () => {
    const script: Script = { state: 'payment_pending', creates: [] };
    const { c } = monter(script);
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'phone', PHONE);

    // First take, kept.
    presser(c, 'voix-ouvrir');
    expect(c.innerHTML).toContain('data-feuille="voix"');
    expect(c.innerHTML).toContain('data-action="voix-garder" disabled');
    presser(c, 'voix-demarrer');
    await souffler();
    presser(c, 'voix-arreter');
    await souffler();
    expect(c.innerHTML).toContain('data-role="voice-recorded"');
    presser(c, 'voix-garder');
    expect(c.innerHTML).not.toContain('data-feuille="voix"');
    expect(page(c)).toContain('data-role="voice-gardee" data-etat="recorded"');
    expect(revoques).toEqual([]);
    // With a kept note and no written repère, she can go on (her voice IS the repère).
    expect(page(c)).toContain('data-action="continuer-c3">Vérifier la livraison</button>');

    // She opens it again and records over it — then changes her mind.
    presser(c, 'voix-ouvrir');
    presser(c, 'voix-refaire');
    await souffler();
    expect(revoques, 'the kept take is NOT released while « Annuler » can still give it back').toEqual([]);
    expect(page(c), 'the page keeps showing her kept note while the sheet stands').toContain('data-role="voice-gardee"');
    presser(c, 'voix-arreter');
    await souffler();
    presser(c, 'feuille-annuler');
    expect(revoques, 'the take she did not keep is released at once').toEqual(['blob:note-2']);
    expect(page(c)).toContain('data-role="voice-gardee" data-etat="recorded"');

    await payer(c);
    expect(script.creates[0]?.['audioB64'], 'the KEPT note rides, never the cancelled one').toBe('PRISE1');
    // Her repère was her VOICE: the rider must never be handed a written one
    // she did not give (the demo « pharmacie » once rode here).
    expect(script.creates[0]?.['repere']).toBe('');
  });

  it('B31 — a take still being put together when she cancels is released when it lands, and her kept note stays the one that rides', async () => {
    const script: Script = { state: 'payment_pending', creates: [] };
    const { c, micro } = monter(script);
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'phone', PHONE);
    presser(c, 'voix-ouvrir');
    presser(c, 'voix-demarrer');
    await souffler();
    presser(c, 'voix-arreter');
    await souffler();
    presser(c, 'voix-garder');

    // A new take; she taps « Arrêter » and, before the take is ready, « Annuler ».
    presser(c, 'voix-ouvrir');
    presser(c, 'voix-refaire');
    await souffler();
    micro.retenirArret();
    presser(c, 'voix-arreter');
    presser(c, 'feuille-annuler');
    expect(page(c)).toContain('data-role="voice-gardee" data-etat="recorded"');
    micro.rendreArret();
    await souffler();
    expect(revoques, 'the take that landed after she left is released').toEqual(['blob:note-2']);
    expect(page(c), 'and it never replaces the kept one').toContain('data-role="voice-gardee" data-etat="recorded"');

    await payer(c);
    expect(script.creates[0]?.['audioB64']).toBe('PRISE1');
  });

  it('B31 — while the microphone is still being asked for, there is nothing to keep: « Garder » sleeps and does nothing, and her kept note stays hers', async () => {
    const script: Script = { state: 'payment_pending', creates: [] };
    const { c, micro } = monter(script);
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'phone', PHONE);
    presser(c, 'voix-ouvrir');
    presser(c, 'voix-demarrer');
    await souffler();
    presser(c, 'voix-arreter');
    await souffler();
    presser(c, 'voix-garder');

    // « Recommencer », and the phone is slow to open its microphone.
    presser(c, 'voix-ouvrir');
    micro.retenir();
    presser(c, 'voix-refaire');
    expect(c.innerHTML, 'no take is on screen while the microphone is asked for').not.toContain('data-role="voice-recorded"');
    expect(c.innerHTML).toContain('data-action="voix-garder" disabled');
    presser(c, 'voix-garder');
    expect(c.innerHTML, 'a tap on « Garder » keeps nothing and leaves the sheet open').toContain('data-feuille="voix"');
    expect(revoques, 'her kept note is not released').toEqual([]);
    expect(page(c)).toContain('data-role="voice-gardee" data-etat="recorded"');

    // The microphone opens: she records in the sheet, as always.
    micro.repondre();
    await souffler();
    expect(c.innerHTML).toContain('data-role="voice-recording"');
    presser(c, 'feuille-annuler');
    await souffler();
    expect(page(c)).toContain('data-role="voice-gardee" data-etat="recorded"');
    await payer(c);
    expect(script.creates[0]?.['audioB64']).toBe('PRISE1');
  });

  it('B31 — a second tap while the microphone is still being asked for asks nothing more: one prompt, one take', async () => {
    const { c, micro } = monter({ state: 'payment_pending', creates: [] });
    presser(c, 'voix-ouvrir');
    micro.retenir();
    presser(c, 'voix-demarrer');
    presser(c, 'voix-demarrer');
    expect(micro.demarrages, 'the microphone is asked for once').toBe(1);
    micro.repondre();
    await souffler();
    expect(c.innerHTML).toContain('data-role="voice-recording"');
    presser(c, 'voix-arreter');
    await souffler();
    expect(micro.arrets).toBe(1);
    expect(c.innerHTML).toContain('data-role="voice-recorded"');
  });

  it('B31 — keeping a new take releases the one it replaces, and the new one rides', async () => {
    const script: Script = { state: 'payment_pending', creates: [] };
    const { c } = monter(script);
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'phone', PHONE);
    presser(c, 'voix-ouvrir');
    presser(c, 'voix-demarrer');
    await souffler();
    presser(c, 'voix-arreter');
    await souffler();
    presser(c, 'voix-garder');
    presser(c, 'voix-ouvrir');
    presser(c, 'voix-refaire');
    await souffler();
    presser(c, 'voix-arreter');
    await souffler();
    expect(revoques).toEqual([]);
    presser(c, 'voix-garder');
    expect(revoques, 'the replaced take is released when the new one is kept').toEqual(['blob:note-1']);
    await payer(c);
    expect(script.creates[0]?.['audioB64']).toBe('PRISE2');
  });

  it('B31 — « Annuler » while she is recording stops the microphone and keeps nothing; a permission that answers after she left is stopped too', async () => {
    const { c, micro } = monter({ state: 'payment_pending', creates: [] });
    presser(c, 'voix-ouvrir');
    presser(c, 'voix-demarrer');
    await souffler();
    expect(c.innerHTML).toContain('data-role="voice-recording"');
    presser(c, 'feuille-annuler');
    await souffler();
    expect(micro.arrets, 'the microphone is stopped').toBe(1);
    expect(revoques).toEqual(['blob:note-1']);
    expect(page(c)).toContain('data-action="voix-ouvrir"');
    expect(page(c)).not.toContain('data-role="voice-gardee"');
    // The cap's tick does nothing once she has left.
    await vi.advanceTimersByTimeAsync(31_000);
    expect(micro.arrets).toBe(1);

    // The prompt is still open when she leaves; it answers « yes » later.
    presser(c, 'voix-ouvrir');
    micro.retenir();
    presser(c, 'voix-demarrer');
    presser(c, 'feuille-annuler');
    micro.repondre();
    await souffler();
    expect(micro.arrets, 'a microphone that opened after she left is closed at once').toBe(2);
    expect(revoques).toEqual(['blob:note-1', 'blob:note-2']);
    expect(c.innerHTML).not.toContain('data-role="voice-recording"');
    expect(page(c)).not.toContain('data-role="voice-gardee"');
  });

  it('B34 — the review reads back what she gave: her quartier, her written repère; a voice-only repère is named as her note, never an invented one', async () => {
    const { c } = monter({ state: 'payment_pending', creates: [] });
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'phone', PHONE);
    presser(c, 'voix-ouvrir');
    presser(c, 'voix-demarrer');
    await souffler();
    presser(c, 'voix-arreter');
    await souffler();
    presser(c, 'voix-garder');
    expect(page(c)).toContain('data-role="voice-gardee" data-etat="recorded"');
    presser(c, 'continuer-c3');
    await souffler();
    expect(c.innerHTML).toContain('<div class="cl-revue-ligne" data-role="recap-quartier"><span class="cl-revue-l">Quartier</span><span class="cl-revue-v">Gounghin</span></div>');
    expect(c.innerHTML).toContain('<div class="cl-revue-ligne" data-role="recap-repere"><span class="cl-revue-l">Repère</span><span class="cl-revue-v">Note vocale privée</span></div>');
    expect(c.innerHTML, 'the demo repère must never stand in for her voice').not.toContain('pharmacie');
    // « Modifier mon adresse » takes her back to the page, her answers intact.
    presser(c, 'retour-c3');
    expect(page(c)).toContain('<span class="cl-zone-choisie-nom">Gounghin</span>');
    expect(page(c)).toContain('data-role="voice-gardee"');

    // With a written repère, that is what reads back.
    taper(c, 'repere', REPERE);
    presser(c, 'continuer-c3');
    await souffler();
    expect(c.innerHTML).toContain(`<span class="cl-revue-v">${REPERE}</span>`);
  });

  it('B34 — after a reload on « Votre livraison », the review shows only what her order carries: never the demo landmark', async () => {
    const storage = new FauxStorage();
    const script: Script = { state: 'payment_pending', creates: [] };
    const ordre = async (): Promise<OrderFetch> => ({ status: 'order', order: { orderId: 'ord-1', state: 'payment_pending', amountPaidAtCheckout: 0, amountDueAtDelivery: 0, buyerRef: 'ref-1', doorLeg: 'none', acceptedAt: ISO } });
    const recharger = (): FauxConteneur => {
      const c = fauxConteneur();
      arrets.push(createCliente(c as unknown as HTMLElement, {
        produit: PRODUIT,
        quoteSource: serviceScripte(script),
        enregistreur: fauxEnregistreur(),
        reprise: { lien: LIEN, storage, etatCommande: ordre, remise: async (): Promise<RemiseFetch> => ({ status: 'code', code: '654321' }) },
      }));
      return c;
    };

    // Her landmark was her VOICE; a reload keeps no voice note.
    const c = recharger();
    presser(c, 'commander');
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'phone', PHONE);
    presser(c, 'voix-ouvrir');
    presser(c, 'voix-demarrer');
    await souffler();
    presser(c, 'voix-arreter');
    await souffler();
    presser(c, 'voix-garder');
    presser(c, 'continuer-c3');
    await souffler();
    expect(c.innerHTML).toContain('data-screen="C4"');
    const apres = recharger();
    await souffler();
    expect(apres.innerHTML, 'the reload lands on her review').toContain('data-screen="C4"');
    expect(apres.innerHTML).toContain('<span class="cl-revue-v">Gounghin</span>');
    expect(apres.innerHTML, 'no landmark she never gave').not.toContain('pharmacie');
    expect(apres.innerHTML).not.toContain('data-role="recap-repere"');

  });

  it('B33 — a position that did not come says so, keeps « Vérifier la livraison » live, and offers one more try', () => {
    const { c } = monter({ state: 'payment_pending', creates: [] });
    presser(c, 'quartier-ouvrir');
    presser(c, 'zone', { 'data-zone': 'Gounghin' });
    presser(c, 'quartier-confirmer');
    taper(c, 'repere', REPERE);
    taper(c, 'phone', PHONE);
    // No geolocation in this world: the one-tap act lands on the honest face.
    presser(c, 'geo-demander');
    const html = page(c);
    expect(html).toContain('data-role="geo-refus"');
    expect(html).toContain('Position non disponible.');
    expect(html).toContain('Vous pouvez indiquer votre quartier et un repère.');
    expect(html.slice(html.indexOf('data-role="geo-refus"'))).toContain('data-action="geo-demander">Réessayer</button>');
    expect(html).toContain('data-action="continuer-c3">Vérifier la livraison</button>');
  });
});
