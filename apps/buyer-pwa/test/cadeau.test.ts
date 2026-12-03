import { describe, expect, it } from 'vitest';
import { etatDeLecture, ligneCadeau, renderCadeau } from '../src/cadeau';
import type { ServerOrder } from '../src/cliente/quote-port';

/**
 * LISTE-MERCI — the gift-tracking page (?cadeau={orderId}): the creator's
 * read-only view over the public order projection. The laws asserted here:
 * the sentence follows the RECORDED facts (marks outrank the state string,
 * absence = « pas encore »), no amount and no code can appear (the renderer
 * simply never reads those fields), and every non-answer is a designed state
 * with its way out.
 */

const commande = (over: Partial<ServerOrder> = {}): ServerOrder => ({
  orderId: 'ord-1',
  state: 'confirmed',
  amountPaidAtCheckout: 12_500,
  amountDueAtDelivery: 0,
  ...over,
});

describe('ligneCadeau — the sentence follows the recorded facts', () => {
  it('walks the ladder: confirmed → préparation → prêt → en route → arrivé → livré', () => {
    expect(ligneCadeau(commande())).toBe('En préparation');
    expect(ligneCadeau(commande({ acceptedAt: 'T' }))).toBe('En préparation');
    expect(ligneCadeau(commande({ acceptedAt: 'T', readyAt: 'T' }))).toBe('Prêt — Séra passe le chercher');
    expect(ligneCadeau(commande({ readyAt: 'T', departedAt: 'T' }))).toBe('En route');
    expect(ligneCadeau(commande({ departedAt: 'T', arrivedAt: 'T' }))).toBe('Arrivé — remise en cours');
    expect(ligneCadeau(commande({ arrivedAt: 'T', livree: true }))).toBe('Livré');
  });

  it('an order the provider has not confirmed says so — never a préparation that has not begun', () => {
    expect(ligneCadeau(commande({ state: 'payment_pending' }))).toBe("La commande n'est pas encore confirmée.");
  });
});

describe('renderCadeau — the four screens', () => {
  it('the tracking card carries the state line, the four marks, and the refresh — and NO amount', () => {
    const page = renderCadeau({ etape: 'suivi', commande: commande({ acceptedAt: 'T', readyAt: 'T' }) });
    expect(page).toContain('data-role="cadeau-suivi"');
    expect(page).toContain('Prêt — Séra passe le chercher');
    expect(page).toContain('data-action="cadeau-actualiser"');
    // a gift's price on the recipient's screen would be poor craft — the
    // renderer never reads the wire's figures
    expect(page).not.toMatch(/12[  ]?500|FCFA/);
    // two marks done, two pending
    expect((page.match(/cd-marque-faite/g) ?? []).length).toBe(2);
  });

  it('introuvable and hors-ligne both keep their way out: « Actualiser » asks again', () => {
    const perdu = renderCadeau({ etape: 'introuvable' });
    expect(perdu).toContain('Nous ne trouvons pas cette commande.');
    expect(perdu).toContain('data-action="cadeau-actualiser"');
    const hl = renderCadeau({ etape: 'hors-ligne' });
    // a read that did not land is not a diagnosis of her network
    expect(hl).toContain('Le suivi ne s’affiche pas pour le moment. Réessayez.');
    expect(hl).not.toContain('Pas de connexion');
    expect(hl).toContain('data-action="cadeau-actualiser"');
  });
});

describe('etatDeLecture — the gift read becomes a screen honestly', () => {
  it('suivi → suivi; unreachable → hors-ligne; introuvable → introuvable', () => {
    expect(etatDeLecture({ status: 'suivi', suivi: { state: 'confirmed' } }).etape).toBe('suivi');
    expect(etatDeLecture({ status: 'unreachable' }).etape).toBe('hors-ligne');
    expect(etatDeLecture({ status: 'introuvable' }).etape).toBe('introuvable');
  });
});

describe('AUDIT-4 A-04 — the gift read asks /suivi and keeps only where the parcel is', () => {
  it('asks the amount-free route, keeps the steps, drops anything else the wire carried', async () => {
    const vus: string[] = [];
    const avant = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      vus.push(String(input));
      return new Response(JSON.stringify({ state: 'confirmed', acceptedAt: '2026-08-26T10:00:00Z', readyAt: 'pas-une-date', amountPaidAtCheckout: 12_500, livree: 'true' }), { status: 200 });
    }) as typeof fetch;
    try {
      const { httpSuiviCadeau } = await import('../src/cliente/quote-port');
      const r = await httpSuiviCadeau('https://svc.example/')('ord-1');
      expect(vus).toEqual(['https://svc.example/checkout/order/ord-1/suivi']);
      expect(r).toEqual({ status: 'suivi', suivi: { state: 'confirmed', acceptedAt: '2026-08-26T10:00:00Z' } });
    } finally {
      globalThis.fetch = avant;
    }
  });
});

describe('httpSuiviCadeau — only the Worker’s own « unknown order » is « introuvable »', () => {
  const avant = globalThis.fetch;
  async function lire(reponse: () => Response): Promise<unknown> {
    globalThis.fetch = (async () => reponse()) as typeof fetch;
    try {
      const { httpSuiviCadeau } = await import('../src/cliente/quote-port');
      return await httpSuiviCadeau('https://svc.example')('ord-1');
    } finally {
      globalThis.fetch = avant;
    }
  }
  const json = (status: number, body: unknown) => () =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const page = (status: number) => () =>
    new Response('<html><body>Votre forfait est épuisé.</body></html>', { status, headers: { 'Content-Type': 'text/html' } });

  it('a 404 carrying the Worker’s {"error":"unknown_order"} → introuvable', async () => {
    expect(await lire(json(404, { error: 'unknown_order' }))).toEqual({ status: 'introuvable' });
  });

  const PAS_LUES: Array<[string, () => Response]> = [
    ['a 500', json(500, { error: 'internal' })],
    ['a 503 page', page(503)],
    ['a 429', json(429, { error: 'too_many_requests' })],
    ['a 400', json(400, { error: 'bad_field', field: 'orderId' })],
    ['a 404 that is not the Worker’s JSON (an operator page)', page(404)],
    ['a 404 naming something else', json(404, { error: 'not_found' })],
    ['a 200 operator page', page(200)],
    ['a 200 JSON that is not the steps', json(200, { foo: 1 })],
    ['a 200 with an empty state', json(200, { state: '' })],
    ['a 200 null', json(200, null)],
  ];
  for (const [quoi, reponse] of PAS_LUES) {
    it(`${quoi} → unreachable (« Actualiser »), never introuvable`, async () => {
      expect(await lire(reponse)).toEqual({ status: 'unreachable' });
    });
  }

  it('a fetch that rejects → unreachable', async () => {
    expect(await lire(() => { throw new TypeError('Failed to fetch'); })).toEqual({ status: 'unreachable' });
  });
});
