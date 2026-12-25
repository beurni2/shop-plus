import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ORDER_ID_PREFIX } from '../src/order-core';
import { ecrire, fichierDe, valeur } from './registre-stockage';
import { cleC, seance, boutiqueDe } from './seance';

/**
 * ═══ RELATED-PARTY-1 — SP6.3 (part 4), Build Spec §6.5 « Related-party
 * detection (tiered; OWNER: Risk) », on the REAL Worker (miniflare on the
 * shipped bundle; every Durable Object real; only the Boutik+ OFFER service
 * stood in, contract-certified to what `livraison-boutik.e2e` certifies). ═══
 *
 *   « Auto-void commission: same verified identity / phone / mobile-money
 *     account, or reseller buying through their own account. … During
 *     investigation commission is held, not returned; appeal path; on
 *     violation → returned to seller; on clear → paid. »
 *   (The spec's third word is the one Law 2's scan bans outright; canon
 *   3.6.0 says `mobile_money_account` — same meaning, and this file bends.)
 *
 * THE ONE SIGNAL this platform can read today is the PHONE: the buyer's own
 * dispatch contact (BC-1a, on the order) against the reseller's registered
 * number (the accounts book, PROFIL-REVENDEUR-1). No identity system, no
 * MoMo account on either side, no buyer account: the other identity signals
 * and every circumstantial one stay unproduced, and §6.5's own words say the
 * circumstantial family never auto-voids anyway.
 *
 * WHAT IS PROVEN HERE, by asking the LEDGER and the WIRES, never the response:
 *   · her own number on the buyer's contact ⇒ the decision is `auto_void`,
 *     recorded ONCE on the order, and her settlement line is HELD — never
 *     payable — while the supplier's is untouched and every amount is the
 *     quote's, unchanged;
 *   · a different number ⇒ clear: nothing held, nothing on her wire;
 *   · the appeal path: her one sentence rides HER session to the order,
 *     twice is once, another reseller cannot, the founder reads her words;
 *   · the founder's ruling: `clear` puts her line back, `violation` keeps it
 *     held and names the violation — and MOVES NO MONEY (« returned to
 *     seller » waits for the founder's §7 ruling on how it is represented);
 *   · Séra's redelivery of the delivery signal decides nothing twice.
 *   · her contest waits on the founder's orders list until he rules, and
 *     moves nothing else of the order.
 * The money-movement on violation is the one open ⏳ of this slice.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'related-party-'));
const T0 = '2026-09-17T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-rp001';
const PROGRESS_SECRET = 'test-progress-write-secret-rp001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-rp001';

const SUPPLY = [
  {
    productVersionId: 'pv-rp-1',
    offerVersion: 'ov-rp-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 50,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

const registered = new Set<string>();
let mf: Miniflare;

function makeMf(): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: cleC.Authorization.slice('Bearer '.length),
      PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
    },
    serviceBindings: {
      // Boutik+'s OFFER service, stood in to the bounds `livraison-boutik.e2e`
      // certifies: it registers a confirmed order, accepts one delivery
      // relay, and serves the supply projection.
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
          const body = (await request.json().catch(() => null)) as { payload?: { orderId?: string } } | null;
          if (typeof body?.payload?.orderId === 'string') registered.add(body.payload.orderId);
          return Response.json({ ok: true, status: 'registered' });
        }
        if (request.method === 'POST' && path === '/fulfillment/delivered') {
          return Response.json({ ok: true, status: 'delivered', deliveredAt: new Date().toISOString() });
        }
        if (request.method === 'POST' && path === '/fulfillment/delivery-refused') {
          // Boutik+ RETOUR-RAYON-1: a door refusal waits for the supplier's return code.
          return Response.json({ ok: true, status: 'restock_on_return' });
        }
        const single = /^\/supply-projection\/([^/]+)$/.exec(path);
        if (single) {
          const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
          if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
          return Response.json({ version: 1, asOf: new Date().toISOString(), value });
        }
        return Response.json({ status: 'not_found' }, { status: 404 });
      },
    },
  });
}

beforeAll(() => {
  mf = makeMf();
});
afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

type Seance = Awaited<ReturnType<typeof seance>>;

let keySeq = 0;
const freshKey = (): string => `rk-rp-${String((keySeq += 1)).padStart(4, '0')}-${'x'.repeat(10)}`;

/** Her registered number, as the accounts book holds it. */
async function sonNumero(S: Seance): Promise<string> {
  const res = await mf.dispatchFetch('http://c/reseller/profile', { method: 'POST', headers: S.bearer, body: JSON.stringify({}) });
  const body = safeJson(await res.text());
  if (res.status !== 200 || typeof body['phone'] !== 'string') throw new Error(`setup: profile ${res.status} ${JSON.stringify(body)}`);
  return body['phone'];
}

/** A paid order under HER attribution (FULL_PREPAY unless another mode is named), with the buyer's own contact. */
async function commandePayee(S: Seance, n: string, phoneAcheteuse: string, paymentMode = 'FULL_PREPAY'): Promise<string> {
  const B = boutiqueDe(S, 'RP');
  const created = await mf.dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique de Salimata', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-rp-${n}`, at: T0,
    }),
  });
  // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
  await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${await created.text()}`);
  const pub = await mf.dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-rp-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-rp-1', offerVersion: 'ov-rp-1',
      markup: 1_500, correlationId: `corr-rp-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await mf.dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-rp-1', paymentMode, zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: freshKey(),
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string };
  if (typeof quote.quoteId !== 'string') throw new Error(`setup: quote ${quoteRes.status} ${JSON.stringify(quote)}`);
  const held = await mf.dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` }),
  });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
  const ordered = await mf.dispatchFetch('http://c/checkout/order', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
      contact: { phone: phoneAcheteuse, quartier: 'Gounghin', repere: 'en face de la pharmacie' },
    }),
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${await ordered.text()}`);
  // The order view answers only its buyer: she reads it with the token her create gave her.
  const jeton = String(safeJson(await ordered.text())['buyerRef']);
  const orderId = `ord-${quote.quoteId}`;
  const vue = safeJson(await (await mf.dispatchFetch(`http://c/checkout/order/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${jeton}` } })).text());
  const nsOrd = await mf.getDurableObjectNamespace('ORDER');
  const auditRec = (await (await nsOrd.get(nsOrd.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
    legKeys?: Record<string, string>;
  };
  const legKey = auditRec.legKeys?.['checkout'];
  if (legKey === undefined) throw new Error(`no checkout leg key on ${orderId}`);
  const paid = await mf.dispatchFetch('http://c/checkout/webhook/payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET },
    body: JSON.stringify({
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: {
        command_id: `whk-${orderId}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1,
        actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1',
      },
      payload: {
        provider: 'sandbox-provider', payment_attempt_id: legKey,
        collectRef: `collect-${orderId}`, amount: Number(vue['amountPaidAtCheckout']),
        fee: 0, status: 'held', order_id: orderId, redelivery: false,
      },
    }),
  });
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${await paid.text()}`);
  return orderId;
}

const validatedEvent = (orderId: string, serverTime: string, suffix = '') => ({
  name: 'delivery.validated.v1',
  envelope: {
    command_id: `eligibility-${orderId}${suffix}`, correlation_id: `corr-${orderId}`,
    aggregateVersion: 9, actor: 'custody-service:e1', serverTime, version: '1',
  },
  payload: {
    order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`,
    result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-rp-001',
  },
});

const livree = (orderId: string, at = '2026-09-17T14:30:00.000Z') =>
  mf.dispatchFetch('http://c/fulfillment/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
    body: JSON.stringify(validatedEvent(orderId, at)),
  });

interface Obligation { party: string; amount: number; state: string; holds: string[] }

/** THE LEDGER, asked through the founder's key-C read (served as stored, never recomputed) — never the buyer's public view, which carries no settlement line. */
async function obligations(orderId: string): Promise<Obligation[]> {
  const lu = await lectureFondateur(orderId);
  if (lu.status !== 200) throw new Error(`founder read ${lu.status} ${JSON.stringify(lu.body)}`);
  return (lu.body['obligations'] as Obligation[] | undefined) ?? [];
}
const ligne = (rows: Obligation[], prefix: string): Obligation | undefined => rows.find((o) => o.party.startsWith(prefix));

/** HER wire: the row `/reseller/ventes` serves for this order, riding her session. */
async function saLigne(S: Seance, orderId: string): Promise<Record<string, unknown> | undefined> {
  const res = await mf.dispatchFetch('http://c/reseller/ventes', { headers: { Authorization: S.bearer.Authorization } });
  const body = safeJson(await res.text());
  const ventes = (body['ventes'] as Record<string, unknown>[] | undefined) ?? [];
  return ventes.find((v) => v['orderId'] === orderId);
}

/** THE FOUNDER'S read, on key C. */
async function lectureFondateur(orderId: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await mf.dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party`, { headers: cleC });
  return { status: res.status, body: safeJson(await res.text()) };
}

const contester = (S: Seance, orderId: string, texte: unknown) =>
  mf.dispatchFetch(`http://c/reseller/ventes/${encodeURIComponent(orderId)}/contester`, {
    method: 'POST', headers: S.bearer, body: JSON.stringify({ texte }),
  });

const trancher = (orderId: string, outcome: unknown, headers: Record<string, string> = cleC) =>
  mf.dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party/resolve`, {
    method: 'POST', headers, body: JSON.stringify({ outcome }),
  });

/** The buyer typed her number the way people do: no country code, spaces of her own. */
const commeTape = (registered: string): string => {
  const digits = registered.replace(/\D/g, '').replace(/^226(?=\d{8}$)/, '');
  return `${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 6)} ${digits.slice(6)}`;
};

describe('RELATED-PARTY-1 — §6.5 on the real Worker: her own number voids the commission, the line is held, the appeal and the ruling ride the order', () => {
  it('HER OWN NUMBER on the buyer\'s contact ⇒ auto-void: her settlement line is HELD (never payable), the supplier\'s untouched, every amount the quote\'s; her row and the founder\'s read both say so', async () => {
    const S = await seance(mf, 'rp1');
    const numero = await sonNumero(S);
    expect(numero.replace(/\D/g, '').length, 'the book holds a real number').toBeGreaterThanOrEqual(8);
    const orderId = await commandePayee(S, '0001', commeTape(numero));

    const res = await livree(orderId);
    expect(`${res.status} ${await res.text()}`).toBe('200 {"ok":true,"status":"recorded","obligations":2}');

    const rows = await obligations(orderId);
    expect(rows.length).toBe(2);
    const sienne = ligne(rows, 'reseller:');
    const fournisseur = ligne(rows, 'supplier:');
    expect(sienne?.state, 'her commission is HELD — §6.5, never paid while it stands').toBe('Held');
    expect(sienne?.holds).toEqual(['related_party:auto_void']);
    expect(fournisseur?.state, 'the supplier\'s line is untouched').toBe('Eligible');
    expect(fournisseur?.holds).toEqual([]);

    const ligneApp = await saLigne(S, orderId);
    expect(ligneApp, 'her feed carries the order').toBeDefined();
    expect(ligneApp?.['lienProche']).toEqual({ outcome: 'auto_void', signals: ['phone'], contestee: false });
    // NO MONEY MOVED: her line carries the quote's resellerNet — the same figure
    // her wire shows — and the supplier's line a positive net of its own.
    expect(sienne?.amount).toBe(ligneApp?.['resellerNet']);
    expect(Number.isInteger(fournisseur?.amount) && (fournisseur?.amount ?? 0) > 0).toBe(true);

    const lu = await lectureFondateur(orderId);
    expect(lu.status).toBe(200);
    const decision = lu.body['decision'] as Record<string, unknown>;
    expect(decision['outcome']).toBe('auto_void');
    expect(decision['signals']).toEqual({ identity: ['phone'], circumstantial: [] });
    expect(decision['policyVersion']).toBe('related-party.v1');
    expect(decision['orderId']).toBe(orderId);
    expect(lu.body['appeal']).toBeNull();
    expect(lu.body['resolution']).toBeNull();
    expect((lu.body['obligations'] as Obligation[]).find((o) => o.party.startsWith('reseller:'))?.state).toBe('Held');
  });

  for (const [n, nom, ecrire] of [
    ['0011', 'with the trunk 0 the buyer site keeps', (d: string) => `0${d.slice(0, 1)} ${d.slice(1, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7)}`],
    ['0012', '« +226 (0) … »', (d: string) => `+226 (0) ${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 6)} ${d.slice(6)}`],
  ] as const) {
    it(`HER OWN NUMBER written ${nom} is still her own number ⇒ auto-void, her line held`, async () => {
      const S = await seance(mf, `rp${n}`);
      const huit = (await sonNumero(S)).replace(/\D/g, '').replace(/^226(?=\d{8}$)/, '');
      expect(huit).toMatch(/^\d{8}$/);
      const orderId = await commandePayee(S, n, ecrire(huit));
      const res = await livree(orderId);
      expect(res.status, await res.text()).toBe(200);
      const lu = await lectureFondateur(orderId);
      expect((lu.body['decision'] as Record<string, unknown>)['outcome']).toBe('auto_void');
      expect(ligne(await obligations(orderId), 'reseller:')?.state, 'her commission is HELD').toBe('Held');
    });
  }

  it('A DIFFERENT number ⇒ clear: nothing held, nothing on her wire, and there is nothing to contest', async () => {
    const S = await seance(mf, 'rp2');
    const orderId = await commandePayee(S, '0002', '76 00 99 88');
    expect((await livree(orderId)).status).toBe(200);

    const rows = await obligations(orderId);
    expect(rows.map((o) => [o.state, o.holds])).toEqual([['Eligible', []], ['Eligible', []]]);
    expect((await saLigne(S, orderId))?.['lienProche']).toBeUndefined();

    const lu = await lectureFondateur(orderId);
    expect((lu.body['decision'] as Record<string, unknown>)['outcome']).toBe('clear');

    const c = await contester(S, orderId, 'Ma cliente est ma voisine.');
    expect(c.status).toBe(409);
    expect(safeJson(await c.text())['reason']).toBe('nothing_to_contest');
  });

  it('THE APPEAL PATH: her one sentence rides HER session to the order; twice is once; another reseller cannot; the founder reads her words', async () => {
    const S = await seance(mf, 'rp3');
    const orderId = await commandePayee(S, '0003', commeTape(await sonNumero(S)));
    expect((await livree(orderId)).status).toBe(200);

    const vide = await contester(S, orderId, '   ');
    expect(vide.status, 'an empty sentence is refused by name').toBe(400);
    const trop = await contester(S, orderId, 'x'.repeat(201));
    expect(trop.status, 'more than 200 characters is refused by name').toBe(400);

    const c = await contester(S, orderId, 'C’est mon propre numéro : ma cliente a commandé avec mon téléphone.');
    expect(`${c.status} ${await c.text()}`).toBe('200 {"ok":true}');
    expect((await saLigne(S, orderId))?.['lienProche']).toEqual({ outcome: 'auto_void', signals: ['phone'], contestee: true });

    const encore = await contester(S, orderId, 'Encore.');
    expect(encore.status).toBe(409);
    expect(safeJson(await encore.text())['reason']).toBe('already_contested');

    const autre = await seance(mf, 'rp3b');
    const pasElle = await contester(autre, orderId, 'Je conteste pour elle.');
    expect(pasElle.status, 'another reseller cannot contest her sale').toBe(404);

    const lu = await lectureFondateur(orderId);
    const appeal = lu.body['appeal'] as Record<string, unknown>;
    expect(appeal['texte']).toBe('C’est mon propre numéro : ma cliente a commandé avec mon téléphone.');
    expect(typeof appeal['at']).toBe('string');
    // The line is STILL held while she contests — « held, not returned ».
    expect(ligne(await obligations(orderId), 'reseller:')?.state).toBe('Held');
  });

  it('THE FOUNDER CLEARS: her line goes back to Eligible with no hold, her row says cleared; a second, different ruling is refused; key C is the only key', async () => {
    const S = await seance(mf, 'rp4');
    const orderId = await commandePayee(S, '0004', commeTape(await sonNumero(S)));
    expect((await livree(orderId)).status).toBe(200);
    expect((await contester(S, orderId, 'Ma cliente a pris mon téléphone pour commander.')).status).toBe(200);

    const sansCle = await trancher(orderId, 'clear', { 'Content-Type': 'application/json' });
    expect(sansCle.status).toBe(401);
    const mauvaise = await trancher(orderId, 'clear', { 'Content-Type': 'application/json', Authorization: 'Bearer nope' });
    expect(mauvaise.status).toBe(401);
    const bidon = await trancher(orderId, 'maybe');
    expect(bidon.status, 'an outcome §6.5 does not name is refused').toBe(400);

    const avant = await obligations(orderId);
    const ok = await trancher(orderId, 'clear');
    expect(ok.status).toBe(200);
    const sienne = ligne(await obligations(orderId), 'reseller:');
    expect(sienne?.state, '« on clear → paid »: the line is payable again on the same road as any other').toBe('Eligible');
    expect(sienne?.holds).toEqual([]);
    expect(sienne?.amount, 'the ruling moves no franc').toBe(ligne(avant, 'reseller:')?.amount);
    expect((await saLigne(S, orderId))?.['lienProche']).toEqual({ outcome: 'auto_void', signals: ['phone'], contestee: true, resolution: 'clear' });

    const encore = await trancher(orderId, 'clear');
    expect(encore.status, 'the same ruling twice is once').toBe(200);
    const contraire = await trancher(orderId, 'violation');
    expect(contraire.status).toBe(409);
    expect(safeJson(await contraire.text())['reason']).toBe('already_resolved');
    expect(ligne(await obligations(orderId), 'reseller:')?.state, 'a refused ruling changes nothing').toBe('Eligible');

    const lu = await lectureFondateur(orderId);
    expect((lu.body['resolution'] as Record<string, unknown>)['outcome']).toBe('clear');
  });

  it('THE FOUNDER CONFIRMS THE VIOLATION: the line stays Held and names it, and NO money moves — « returned to seller » waits for his ruling on its shape', async () => {
    const S = await seance(mf, 'rp5');
    const orderId = await commandePayee(S, '0005', commeTape(await sonNumero(S)));
    expect((await livree(orderId)).status).toBe(200);

    const avant = await obligations(orderId);
    const ok = await trancher(orderId, 'violation');
    expect(ok.status).toBe(200);
    const rows = await obligations(orderId);
    const sienne = ligne(rows, 'reseller:');
    expect(sienne?.state).toBe('Held');
    expect(sienne?.holds).toEqual(['related_party:auto_void', 'related_party:violation']);
    expect(sienne?.amount, 'her line still carries the quote\'s amount: nothing was moved by this slice').toBe(ligne(avant, 'reseller:')?.amount);
    expect(ligne(rows, 'supplier:')?.amount, 'the supplier\'s line did not grow: the move is the founder\'s call (§7)').toBe(ligne(avant, 'supplier:')?.amount);
    expect((await saLigne(S, orderId))?.['lienProche']).toEqual({ outcome: 'auto_void', signals: ['phone'], contestee: false, resolution: 'violation' });

    const tard = await contester(S, orderId, 'Trop tard ?');
    expect(tard.status, 'no appeal after the ruling').toBe(409);
    expect(safeJson(await tard.text())['reason']).toBe('already_resolved');
  });

  it('LE SUIVI (Boutik+ AUDIT-B+2 F-71): the founder\'s board applies HER book\'s rule — a held commission is neither a sale nor a net, it is counted apart (`misesDeCote`), and a violation keeps it there', async () => {
    const S = await seance(mf, 'rp7');
    const miseDeCote = await commandePayee(S, '0007', commeTape(await sonNumero(S)));
    const propre = await commandePayee(S, '0008', '70 99 88 77');
    expect((await livree(miseDeCote)).status).toBe(200);
    expect((await livree(propre)).status).toBe(200);
    const netMisDeCote = Number((await saLigne(S, miseDeCote))?.['resellerNet']);
    const netPropre = Number((await saLigne(S, propre))?.['resellerNet']);
    expect(netMisDeCote > 0 && netPropre > 0).toBe(true);

    /** Her row on the paged board, its parts summed across pages as the console sums them. */
    const saRangee = async (): Promise<{ ventes: number; netFcfa: number; misesDeCote: { n: number; netFcfa: number } | undefined }> => {
      let cursor: string | undefined;
      let ventes = 0;
      let net = 0;
      let misesDeCote: { n: number; netFcfa: number } | undefined;
      for (let page = 0; page < 20; page += 1) {
        const res = await mf.dispatchFetch(`http://c/reseller/suivi?paged=1${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`, { headers: cleC });
        expect(res.status).toBe(200);
        const body = safeJson(await res.text()) as { lignes?: Record<string, unknown>[]; next?: string };
        for (const l of body.lignes ?? []) {
          if (l['accountId'] !== S.accountId) continue;
          ventes += Number(l['ventes']);
          net += Number(l['netFcfa']);
          const r = l['misesDeCote'] as { n: number; netFcfa: number } | undefined;
          if (r !== undefined) misesDeCote = { n: (misesDeCote?.n ?? 0) + r.n, netFcfa: (misesDeCote?.netFcfa ?? 0) + r.netFcfa };
        }
        if (body.next === undefined) break;
        cursor = body.next;
      }
      return { ventes, netFcfa: net, misesDeCote };
    };

    // Her gains book: one sale Held, one Locked. The board says the same.
    expect(await saRangee()).toEqual({ ventes: 1, netFcfa: netPropre, misesDeCote: { n: 1, netFcfa: netMisDeCote } });

    // « on violation → the commission stays with the platform »: still apart.
    expect((await trancher(miseDeCote, 'violation')).status).toBe(200);
    expect(await saRangee()).toEqual({ ventes: 1, netFcfa: netPropre, misesDeCote: { n: 1, netFcfa: netMisDeCote } });
  });

  it('LE SUIVI (F-71): a CLEARED hold is ordinary money again — a sale and a net, nothing apart', async () => {
    const S = await seance(mf, 'rp8');
    const orderId = await commandePayee(S, '0009', commeTape(await sonNumero(S)));
    expect((await livree(orderId)).status).toBe(200);
    expect((await trancher(orderId, 'clear')).status).toBe(200);
    const net = Number((await saLigne(S, orderId))?.['resellerNet']);
    const res = await mf.dispatchFetch('http://c/reseller/suivi?paged=1', { headers: cleC });
    const body = safeJson(await res.text()) as { lignes?: Record<string, unknown>[] };
    const sienne = (body.lignes ?? []).find((l) => l['accountId'] === S.accountId);
    expect(sienne?.['ventes']).toBe(1);
    expect(sienne?.['netFcfa']).toBe(net);
    expect(sienne !== undefined && 'misesDeCote' in sienne, 'no held part: the key is absent, never zero').toBe(false);
  });

  it('SÉRA\'S REDELIVERY of the delivery signal is a duplicate and decides nothing twice', async () => {
    const S = await seance(mf, 'rp6');
    const orderId = await commandePayee(S, '0006', commeTape(await sonNumero(S)));
    expect((await livree(orderId)).status).toBe(200);
    const avant = await obligations(orderId);
    const encore = await livree(orderId);
    expect(`${encore.status} ${await encore.text()}`).toBe('200 {"ok":true,"status":"duplicate"}');
    expect(await obligations(orderId)).toEqual(avant);
    expect(ligne(avant, 'reseller:')?.holds, 'one hold, not two').toEqual(['related_party:auto_void']);
    const lu = await lectureFondateur(orderId);
    expect((lu.body['decision'] as Record<string, unknown>)['outcome']).toBe('auto_void');
  });
});

/**
 * LE SUIVI — A SALE THAT ENDED BEFORE DELIVERY IS COUNTED NOWHERE on the
 * founder's board: given back at her door with the fee kept, or refused with
 * her refund opened, it is neither a sale nor a net, nor counted apart. Her
 * own book already reads it so (the `refusee` mark on her row).
 */
describe('LE SUIVI — a sale that ended before delivery is counted nowhere', () => {
  const refus = (orderId: string, payload: Record<string, unknown>) =>
    mf.dispatchFetch('http://c/fulfillment/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
      body: JSON.stringify({
        name: 'delivery.refused.v1',
        envelope: {
          command_id: `refus-${orderId}`, correlation_id: `corr-${orderId}`,
          aggregateVersion: 9, actor: 'custody-service:e1', serverTime: '2026-09-17T15:00:00.000Z', version: '1',
        },
        payload: { order_id: orderId, task_id: `task-${orderId}`, ...payload },
      }),
    });

  it('a door sale given back with the fee kept and a prepaid sale refused are neither a sale nor a net, whole and page by page; her delivered sale still is', async () => {
    const S = await seance(mf, 'rp9');
    const porte = await commandePayee(S, '0010', '70 99 88 10', 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR');
    const refusee = await commandePayee(S, '0011', '70 99 88 11');
    const vendue = await commandePayee(S, '0012', '70 99 88 12');
    expect((await refus(porte, { family: 'return', reason_code: 'change_of_mind', fault_class: 'buyer', fee_retained: true })).status).toBe(200);
    expect((await refus(refusee, { rejection: 'valid_rejection', fault_class: 'seller' })).status).toBe(200);
    expect((await livree(vendue)).status).toBe(200);
    // Her own book already counts neither: both rows carry the mark.
    expect((await saLigne(S, porte))?.['refusee']).toBe(true);
    expect((await saLigne(S, refusee))?.['refusee']).toBe(true);
    const net = Number((await saLigne(S, vendue))?.['resellerNet']);
    expect(net > 0).toBe(true);

    // The whole board, in one read.
    const entiere = safeJson(await (await mf.dispatchFetch('http://c/reseller/suivi', { headers: cleC })).text()) as { lignes?: Record<string, unknown>[] };
    const sienne = (entiere.lignes ?? []).find((l) => l['accountId'] === S.accountId);
    expect(sienne).toMatchObject({ ventes: 1, netFcfa: net, incomplet: false });
    expect(sienne !== undefined && 'misesDeCote' in sienne, 'nothing counted apart either').toBe(false);

    // The board a page at a time, her parts summed as the console sums them.
    let cursor: string | undefined;
    const parPages = { ventes: 0, netFcfa: 0, apart: false };
    for (let page = 0; page < 20; page += 1) {
      const res = await mf.dispatchFetch(`http://c/reseller/suivi?paged=1${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`, { headers: cleC });
      expect(res.status).toBe(200);
      const body = safeJson(await res.text()) as { lignes?: Record<string, unknown>[]; next?: string };
      for (const l of body.lignes ?? []) {
        if (l['accountId'] !== S.accountId) continue;
        parPages.ventes += Number(l['ventes']);
        parPages.netFcfa += Number(l['netFcfa']);
        parPages.apart ||= 'misesDeCote' in l;
      }
      if (body.next === undefined) break;
      cursor = body.next;
    }
    expect(parPages).toEqual({ ventes: 1, netFcfa: net, apart: false });
  });
});

/**
 * LE DEVIS RANGÉ — a stored quote has no read door of its own: the request that
 * issued it reads it again by its replay, and a GET by its id answers as for a
 * quote never issued.
 */
describe('LE DEVIS RANGÉ — no door reads a stored quote by its id', () => {
  it('a GET of an issued quote id answers exactly as a quote never issued: 404, no price, no quote', async () => {
    const S = await seance(mf, 'rp10');
    const orderId = await commandePayee(S, '0013', '70 99 88 13');
    const ligne = await saLigne(S, orderId);
    const idVente = String(ligne?.['orderId']);
    expect(idVente).toBe(orderId);
    const quoteId = idVente.slice(ORDER_ID_PREFIX.length);

    const lire = async (id: string) => {
      const res = await mf.dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(id)}`);
      return { status: res.status, body: await res.text() };
    };
    const emis = await lire(quoteId);
    const jamais = await lire('quote-00000000-0000-4000-8000-000000000000');

    expect(emis.status).toBe(404);
    expect(safeJson(emis.body)).toEqual({ error: 'not_found' });
    const champs = Object.keys(safeJson(emis.body));
    expect(champs.filter((k) => /total|amount|subtotal|fee|quote|price|prix|montant/i.test(k)), 'no price field and no quote object').toEqual([]);
    expect(emis, 'indistinguishable from a quote never issued').toEqual(jamais);
  });
});

/**
 * CONTESTATION-VUE-1 — §6.5 « appeal path »: her app tells her « Nous revenons
 * vers vous », so her contest has to reach the founder. His orders list says it,
 * as one more line « à vérifier », until he has ruled.
 */
describe('CONTESTATION-VUE-1 — her contest waits on the founder\'s orders list until he rules', () => {
  type Rangee = Record<string, unknown> & { aVerifier: { elements: { classe: string; le: string | null }[]; coupees: number } | null };

  /** The order's row on his list, read page after page as his console reads it. */
  async function saRangee(orderId: string): Promise<Rangee> {
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const res = await mf.dispatchFetch(`http://c/checkout/dispatch${cursor === undefined ? '' : `?cursor=${encodeURIComponent(cursor)}`}`, { headers: cleC });
      expect(res.status).toBe(200);
      const body = safeJson(await res.text()) as { orders?: Rangee[]; next?: string };
      const r = (body.orders ?? []).find((o) => o['orderId'] === orderId);
      if (r !== undefined) return r;
      if (body.next === undefined) break;
      cursor = body.next;
    }
    throw new Error(`${orderId} is not on his list`);
  }

  /** A delivered order whose commission is held: the buyer's number is the seller's own. */
  async function commissionRetenue(n: string): Promise<{ S: Seance; orderId: string; livreeLe: string }> {
    const S = await seance(mf, `rp${n}`);
    const orderId = await commandePayee(S, n, commeTape(await sonNumero(S)));
    const livreeLe = new Date().toISOString();
    expect((await livree(orderId, livreeLe)).status).toBe(200);
    expect(ligne(await obligations(orderId), 'reseller:')?.state).toBe('Held');
    return { S, orderId, livreeLe };
  }

  for (const [n, ruling] of [['0021', 'clear'], ['0022', 'violation']] as const) {
    it(`held and not contested: nothing to check; contested: one line with its time, and none of her words; ruled « ${ruling} »: the line is gone`, async () => {
      const { S, orderId } = await commissionRetenue(n);
      const avant = await saRangee(orderId);
      expect(avant.aVerifier, 'a held commission is not a question to him until she contests it').toBeNull();

      const SES_MOTS = 'Ma cliente a pris mon téléphone pour commander.';
      expect((await contester(S, orderId, SES_MOTS)).status).toBe(200);
      const saContestation = (await lectureFondateur(orderId)).body['appeal'] as { at: string; texte: string };
      expect(saContestation.texte).toBe(SES_MOTS);

      const contestee = await saRangee(orderId);
      expect(contestee, 'one line more, and every other field as it was').toEqual({
        ...avant,
        aVerifier: { elements: [{ classe: 'commission_contestee', le: saContestation.at }], coupees: 0 },
      });
      expect(JSON.stringify(contestee), 'her sentence is read on the order itself, never on the list').not.toContain(SES_MOTS);

      expect((await contester(S, orderId, 'Encore.')).status, 'a second sentence is refused').toBe(409);
      expect((await saRangee(orderId)).aVerifier, 'and adds no second line').toEqual(contestee.aVerifier);

      expect((await trancher(orderId, ruling)).status).toBe(200);
      expect(await saRangee(orderId), 'ruled: the row is what it was before she wrote').toEqual(avant);
    });
  }

  it('the order stays finished while she contests: the buyer\'s contact stays held back, and the day it ended, from which her details are erased 30 days on, does not move', async () => {
    const { S, orderId, livreeLe } = await commissionRetenue('0023');
    const id = (await mf.getDurableObjectNamespace('ORDER')).idFromName(orderId);
    /** The order reads its end again, as the walk of his list makes it do; then its own store is asked. */
    const finRelue = async (): Promise<unknown> => {
      const reveil = await (await mf.getDurableObjectNamespace('ORDER')).get(id).fetch('https://do/entry/adresse-reveil', { method: 'POST' });
      expect(reveil.status).toBe(200);
      return valeur(fichierDe(persist, 'OrderDO', id.toString()), 'adresse-fin');
    };
    expect(await finRelue(), 'ended the day it was delivered').toEqual({ fin: livreeLe });

    expect((await contester(S, orderId, 'C’est mon numéro, elle a commandé chez moi.')).status).toBe(200);
    const r = await saRangee(orderId);
    expect(r.aVerifier?.elements.map((e) => e.classe)).toEqual(['commission_contestee']);
    expect(r['contact']).toBeNull();
    expect(r['contactMasque']).toBe(true);
    expect(await finRelue()).toEqual({ fin: livreeLe });
  });

  it('a contest stored without a time anyone can read: his list still answers whole, and her line says no time', async () => {
    const sansHeure = await commissionRetenue('0026');
    const unMot = await commissionRetenue('0027');
    for (const c of [sansHeure, unMot]) expect((await contester(c.S, c.orderId, 'Je conteste.')).status).toBe(200);
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const fichiers = [sansHeure, unMot].map((c) => fichierDe(persist, 'OrderDO', ns.idFromName(c.orderId).toString()));
    await mf.dispose();
    for (const [i, at] of [undefined, 'hier'].entries()) {
      const log = valeur<{ kind: string; appeal?: { at: string; texte: string } }[]>(fichiers[i]!, 'order-input-log')!;
      ecrire(fichiers[i]!, [['order-input-log', log.map((e) => (e.kind === 'related_party_appeal' ? { ...e, appeal: { ...e.appeal, at } } : e))]]);
    }
    mf = makeMf();
    for (const c of [sansHeure, unMot]) {
      expect((await saRangee(c.orderId)).aVerifier).toEqual({ elements: [{ classe: 'commission_contestee', le: null }], coupees: 0 });
    }
  });

  it('the two doors he rules from, answer by answer: nothing decided yet, held, contested, ruled; a second ruling, nothing to rule on, and each refusal by its name', async () => {
    const S = await seance(mf, 'rp0024');
    const orderId = await commandePayee(S, '0024', commeTape(await sonNumero(S)));
    const dit = async (r: Awaited<ReturnType<typeof trancher>>) => ({ status: r.status, body: safeJson(await r.text()) });
    const refus = (status: number, reason: string) => ({ status, body: { ok: false, reason } });
    const vue = (v: Record<string, unknown>) => ({ status: 200, body: { ok: true, orderId, decision: null, appeal: null, resolution: null, obligations: [], ...v } });

    // Paid, not delivered: no commission is owed yet, so nothing is decided and there is nothing to rule on.
    expect(await lectureFondateur(orderId)).toEqual(vue({}));
    expect(await dit(await trancher(orderId, 'clear'))).toEqual(refus(409, 'nothing_to_resolve'));

    expect((await livree(orderId)).status).toBe(200);
    const decision = {
      orderId, outcome: 'auto_void', signals: { identity: ['phone'], circumstantial: [] },
      policyVersion: 'related-party.v1', decidedAt: expect.stringMatching(/Z$/),
    };
    const lignes = (state: string, holds: string[]) => [
      { party: expect.stringMatching(/^supplier:/), amount: 9_000, state: 'Eligible', holds: [] },
      { party: `reseller:${S.accountId}`, amount: 2_500, state, holds },
    ];
    expect(await lectureFondateur(orderId)).toEqual(vue({ decision, obligations: lignes('Held', ['related_party:auto_void']) }));

    const texte = 'Ma sœur a commandé avec mon téléphone.';
    expect((await contester(S, orderId, texte)).status).toBe(200);
    const appeal = { at: expect.stringMatching(/Z$/), texte };
    expect(await lectureFondateur(orderId)).toEqual(vue({ decision, appeal, obligations: lignes('Held', ['related_party:auto_void']) }));

    const jugee = vue({
      decision, appeal, resolution: { at: expect.stringMatching(/Z$/), outcome: 'violation' },
      obligations: lignes('Held', ['related_party:auto_void', 'related_party:violation']),
    });
    expect(await dit(await trancher(orderId, 'violation')), 'the ruling answers the order as it now stands').toEqual(jugee);
    expect(await lectureFondateur(orderId)).toEqual(jugee);
    expect(await dit(await trancher(orderId, 'violation')), 'the same ruling sent again is once').toEqual(jugee);
    expect(await dit(await trancher(orderId, 'clear'))).toEqual(refus(409, 'already_resolved'));

    // Another buyer's own number: the check was clear, so there is nothing to rule on either.
    const claire = await commandePayee(S, '0025', '70 99 88 25');
    expect((await livree(claire)).status).toBe(200);
    expect(await dit(await trancher(claire, 'violation'))).toEqual(refus(409, 'nothing_to_resolve'));

    for (const outcome of ['maybe', null, undefined]) {
      expect(await dit(await trancher(orderId, outcome)), String(outcome)).toEqual(refus(400, 'malformed'));
    }
    const deTrop = await mf.dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party/resolve`, {
      method: 'POST', headers: cleC, body: JSON.stringify({ outcome: 'clear', note: 'en plus' }),
    });
    expect(await dit(deTrop), 'his ruling and nothing beside it').toEqual(refus(400, 'malformed'));
    expect(await lectureFondateur('ord-inconnue')).toEqual(refus(404, 'unknown_order'));
    expect(await dit(await trancher('ord-inconnue', 'clear'))).toEqual(refus(404, 'unknown_order'));

    const sansCle = { status: 401, body: { error: 'unauthorized' } };
    expect(await dit(await mf.dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party`))).toEqual(sansCle);
    expect(await dit(await trancher(orderId, 'clear', { 'Content-Type': 'application/json' }))).toEqual(sansCle);
    expect(await lectureFondateur(orderId), 'no refusal moved anything').toEqual(jugee);
  });
});
