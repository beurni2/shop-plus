import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { cleC, seance, boutiqueDe } from './seance';
import { ecrire, fichierDe, valeur } from './registre-stockage';
import { JOUR, MINUTE, vieillir } from './vieillir';

/**
 * ═══ Build Spec §6.5 — THE ORDER MAKES ITS OWN RELATED-PARTY DECISION, on
 * the REAL Worker (miniflare on the shipped bundle; every Durable Object real;
 * only Boutik+'s OFFER service stood in, to the bounds `related-party.e2e`
 * uses). ═══
 *
 *   « Auto-void commission: same verified identity / phone / … During
 *     investigation commission is held, not returned »
 *
 * The decision is made when Séra's validated signal lands, from the buyer's
 * number and the reseller's number in the accounts book. When the book cannot
 * answer at that instant, the signal is still recorded and answered 200 — so
 * Séra, which marks its row delivered on that 200, never sends it again. The
 * order therefore keeps the decision to make on its own alarm and makes it the
 * first time the book answers, with no second signal from anyone.
 *
 * Three lives of one world, on one persist folder: the shop and the order are
 * made with the book bound; the payment and the delivery land on a deploy where
 * it is not; the world is then aged past every retry the order may have booked
 * (`vieillir`, certified in its own suite) and started again with the book
 * bound. The outcome is asked of the founder's key-C read and of the order's
 * own store with the world stopped — never of an answer alone.
 *
 * And the two cases nothing can ever be decided on — no admitted account
 * under her id, or the buyer's number already erased 30 days after the order
 * ended: the row ends with nothing decided, and one line of the service's log
 * says why, with no number in it.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'lien-proche-reprise-'));
const persistFin = mkdtempSync(join(tmpdir(), 'lien-proche-reprise-fin-'));
const persistDouble = mkdtempSync(join(tmpdir(), 'lien-proche-reprise-double-'));
const persistSignal = mkdtempSync(join(tmpdir(), 'lien-proche-reprise-signal-'));
const T0 = '2026-12-06T08:00:00.000Z';
const WEBHOOK_SECRET = 'test-payment-webhook-secret-lp001';
const PROGRESS_SECRET = 'test-progress-write-secret-lp001';
const FULFILL_SECRET = 'test-fulfillment-write-secret-lp001';
const A_DECIDER = 'lien-proche-a-decider';
const A_COMPARER = 'lien-proche-a-comparer';

const SUPPLY = [
  {
    productVersionId: 'pv-lp-1',
    offerVersion: 'ov-lp-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 50,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

const confirmees = new Set<string>();
const livrees = new Set<string>();
const recus: string[] = [];
let mf: Miniflare | undefined;

function monter(comptes: boolean, dossier = persist): Miniflare {
  return new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
      RESELLER: 'ResellerFeedDO',
      ...(comptes ? { COMPTES: 'ResellerAccountsDO' } : {}),
    },
    durableObjectsPersist: dossier,
    structuredWorkerdLogs: true,
    handleStructuredLogs: ({ message }) => {
      recus.push(message);
    },
    bindings: {
      PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
      CHECKOUT_OPS_SECRET: cleC.Authorization.slice('Bearer '.length),
      PROGRESS_WRITE_SECRET: PROGRESS_SECRET,
      FULFILLMENT_WRITE_SECRET: FULFILL_SECRET,
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
          const body = (await request.json().catch(() => null)) as { payload?: { orderId?: string } } | null;
          if (typeof body?.payload?.orderId === 'string') confirmees.add(body.payload.orderId);
          return Response.json({ ok: true, status: 'registered' });
        }
        if (request.method === 'POST' && path === '/fulfillment/delivered') {
          const body = (await request.json().catch(() => null)) as { payload?: { order_id?: string } } | null;
          if (typeof body?.payload?.order_id === 'string') livrees.add(body.payload.order_id);
          return Response.json({ ok: true, status: 'delivered', deliveredAt: new Date().toISOString() });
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

const monde = (): Miniflare => {
  if (mf === undefined) throw new Error('no world is running');
  return mf;
};

afterAll(async () => {
  await mf?.dispose().catch(() => undefined);
  rmSync(persist, { recursive: true, force: true });
  rmSync(persistFin, { recursive: true, force: true });
  rmSync(persistDouble, { recursive: true, force: true });
  rmSync(persistSignal, { recursive: true, force: true });
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Setup only: wait for a far side to have heard what it must, or say what is missing. */
async function attendre(ok: () => boolean, quoi: string, ms = 30_000): Promise<void> {
  const fin = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > fin) throw new Error(`setup: ${quoi} never happened`);
    await pause(100);
  }
}

async function jusqua<T>(lire: () => Promise<T>, ok: (v: T) => boolean, ms = 20_000): Promise<T> {
  const fin = Date.now() + ms;
  let v = await lire();
  while (!ok(v) && Date.now() < fin) {
    await pause(200);
    v = await lire();
  }
  return v;
}

type Seance = Awaited<ReturnType<typeof seance>>;

/** Her registered number, as the accounts book holds it. */
async function sonNumero(S: Seance): Promise<string> {
  const res = await monde().dispatchFetch('http://c/reseller/profile', { method: 'POST', headers: S.bearer, body: JSON.stringify({}) });
  const body = safeJson(await res.text());
  if (res.status !== 200 || typeof body['phone'] !== 'string') throw new Error(`setup: profile ${res.status}`);
  return body['phone'];
}

/** The buyer typed her number the way people do: no country code, spaces of her own. */
const commeTape = (registered: string): string => {
  const digits = registered.replace(/\D/g, '').replace(/^226(?=\d{8}$)/, '');
  return `${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 6)} ${digits.slice(6)}`;
};

/** Her shop, her listing, a FULL_PREPAY quote, its hold and the order with the buyer's contact — not yet paid. */
async function commande(S: Seance, n: string, phoneAcheteuse: string): Promise<{ orderId: string; paye: number }> {
  const B = boutiqueDe(S, 'LP');
  const created = await monde().dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique de Salimata', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-lp-${n}`, at: T0,
    }),
  });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${await created.text()}`);
  await monde().dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  const pub = await monde().dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-lp-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-lp-1', offerVersion: 'ov-lp-1',
      markup: 1_500, correlationId: `corr-lp-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const quoteRes = await monde().dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-lp-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
      attributionResellerId: S.accountId, requestKey: `rk-lp-${n}-${'x'.repeat(10)}`,
    }),
  });
  const quote = safeJson(await quoteRes.text()) as { quoteId?: string; amountPaidAtCheckout?: number };
  if (typeof quote.quoteId !== 'string') throw new Error(`setup: quote ${quoteRes.status} ${JSON.stringify(quote)}`);
  const held = await monde().dispatchFetch(`http://c/checkout/quote/${encodeURIComponent(quote.quoteId)}/reserve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commandId: `cmd-reserve-${n}`, holderRef: `holder-${n}` }),
  });
  if (held.status !== 200) throw new Error(`setup: reserve ${held.status}`);
  const ordered = await monde().dispatchFetch('http://c/checkout/order', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId, holderRef: `holder-${n}`, commandId: `cmd-order-${n}`,
      contact: { phone: phoneAcheteuse, quartier: 'Gounghin', repere: 'en face de la pharmacie' },
    }),
  });
  if (ordered.status !== 200) throw new Error(`setup: order ${ordered.status} ${await ordered.text()}`);
  return { orderId: `ord-${quote.quoteId}`, paye: Number(quote.amountPaidAtCheckout) };
}

/** The provider's confirmation of the checkout leg, under the key the order charged with. */
async function payer(orderId: string, paye: number): Promise<void> {
  const nsOrd = await monde().getDurableObjectNamespace('ORDER');
  const auditRec = (await (await nsOrd.get(nsOrd.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
    legKeys?: Record<string, string>;
  };
  const legKey = auditRec.legKeys?.['checkout'];
  if (legKey === undefined) throw new Error(`no checkout leg key on ${orderId}`);
  const paid = await monde().dispatchFetch('http://c/checkout/webhook/payment', {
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
        collectRef: `collect-${orderId}`, amount: paye,
        fee: 0, status: 'held', order_id: orderId, redelivery: false,
      },
    }),
  });
  if (paid.status !== 200) throw new Error(`setup: webhook ${paid.status} ${await paid.text()}`);
}

const livree = (orderId: string) =>
  monde().dispatchFetch('http://c/fulfillment/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROGRESS_SECRET}` },
    body: JSON.stringify({
      name: 'delivery.validated.v1',
      envelope: {
        command_id: `eligibility-${orderId}`, correlation_id: `corr-${orderId}`,
        aggregateVersion: 9, actor: 'custody-service:e1', serverTime: new Date().toISOString(), version: '1',
      },
      payload: {
        order_id: orderId, task_id: `task-${orderId}`, validation_id: `val-${orderId}`,
        result: 'validated', settlement_eligibility: true, supplier_ref: 'supplier-lp-001',
      },
    }),
  });

interface Obligation { party: string; amount: number; state: string; holds: string[] }

/** THE FOUNDER'S read, on key C: the decision and the ledger's lines as stored. */
async function lectureFondateur(orderId: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await monde().dispatchFetch(`http://c/orders/${encodeURIComponent(orderId)}/related-party`, { headers: cleC });
  return { status: res.status, body: safeJson(await res.text()) };
}

/** What the order's story says of its questions to the accounts book: each with how it stands and how often it was asked. */
async function questionsAuCarnet(orderId: string): Promise<{ faits: string[]; questions: Record<string, unknown>[] }> {
  const res = await monde().dispatchFetch(`http://c/checkout/dispatch/${encodeURIComponent(orderId)}/histoire`, { headers: cleC });
  const lu = safeJson(await res.text());
  if (res.status !== 200) throw new Error(`setup: histoire ${res.status}`);
  return {
    faits: (lu['faits'] as { fait: string }[]).map((f) => f.fait),
    questions: (lu['messages'] as Record<string, unknown>[]).filter((m) => String(m['message']).startsWith('comptes_')),
  };
}

/** The order's own internal read of the buyer's number: null once it is erased. */
async function sonTelephone(orderId: string): Promise<unknown> {
  const ns = await monde().getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/telephone-echelle');
  return safeJson(await res.text())['phone'];
}

/** The service's lines that end a row to decide. */
const lignesFin = (): Record<string, unknown>[] =>
  recus.map(safeJson).filter((l) => l['msg'] === 'related_party_row_ended');

describe('§6.5 — the order makes its own related-party decision once the accounts book answers again', () => {
  it('her own number, delivered while the book cannot answer: with the book back and no second signal from Séra, the decision is auto-void and her line is held', async () => {
    mf = monter(true);
    const S = await seance(monde(), 'lp1');
    const numero = await sonNumero(S);
    const { orderId, paye } = await commande(S, '0001', commeTape(numero));
    const hex = (await monde().getDurableObjectNamespace('ORDER')).idFromName(orderId).toString();
    await mf.dispose();

    // A deploy where the accounts book cannot be asked: paid, then delivered.
    mf = monter(false);
    await payer(orderId, paye);
    await attendre(() => confirmees.has(orderId), 'the confirmed sale at Boutik+');
    expect((await questionsAuCarnet(orderId)).questions, 'paid: the first question alone waits').toEqual([
      { message: 'comptes_lien_au_paiement', etat: 'pending', essais: expect.any(Number) },
    ]);
    const res = await livree(orderId);
    expect(`${res.status} ${await res.text()}`, 'Séra hears 200 and never sends it again').toBe('200 {"ok":true,"status":"recorded","obligations":2}');
    await attendre(() => livrees.has(orderId), 'the delivered fact at Boutik+');
    const pendant = await lectureFondateur(orderId);
    expect(pendant.body['decision'], 'nothing can be decided while the book cannot answer').toBeNull();
    // The founder reads what holds it: both questions to the accounts book, asked and still waiting.
    const enAttente = await jusqua(() => questionsAuCarnet(orderId), (l) => l.questions.length === 2 && l.questions.every((q) => Number(q['essais']) > 0));
    expect(enAttente.faits).not.toContain('lien_proche_decide');
    expect(enAttente.questions).toEqual([
      { message: 'comptes_lien_au_paiement', etat: 'pending', essais: expect.any(Number) },
      { message: 'comptes_lien_a_la_livraison', etat: 'pending', essais: expect.any(Number) },
    ]);
    await pause(1500);
    await mf.dispose();

    // An hour later — past any retry the order booked — the book is bound again.
    vieillir(persist, 61 * MINUTE);
    mf = monter(true);
    const lu = await jusqua(() => lectureFondateur(orderId), (l) => l.body['decision'] !== null);
    expect(lu.status).toBe(200);
    const decision = lu.body['decision'] as Record<string, unknown> | null;
    expect(decision?.['outcome'], 'decided by the order itself, from the book once it answered').toBe('auto_void');
    expect(decision?.['signals']).toEqual({ identity: ['phone'], circumstantial: [] });
    const rows = (lu.body['obligations'] as Obligation[] | undefined) ?? [];
    const sienne = rows.find((o) => o.party.startsWith('reseller:'));
    const fournisseur = rows.find((o) => o.party.startsWith('supplier:'));
    expect(sienne?.state, 'her commission is held, never payable').toBe('Held');
    expect(sienne?.holds).toEqual(['related_party:auto_void']);
    expect(fournisseur?.state).toBe('Eligible');
    expect(fournisseur?.holds).toEqual([]);
    const repondu = await jusqua(() => questionsAuCarnet(orderId), (l) => l.questions.length === 0);
    expect(repondu, 'answered: the decision is told, and nothing waits on the book').toEqual({ faits: expect.arrayContaining(['lien_proche_decide']), questions: [] });
    await pause(500);
    await mf.dispose();
    mf = undefined;

    // The order's own store: the decision is on its log once, and nothing is left to decide.
    const f = fichierDe(persist, 'OrderDO', hex);
    const log = valeur<{ kind: string }[]>(f, 'order-input-log') ?? [];
    expect(log.filter((e) => e.kind === 'related_party').length).toBe(1);
    expect(valeur(f, A_DECIDER), 'the row to decide is gone with the decision').toBeUndefined();
  });
  it('nothing can ever be decided — no admitted account under her id, or the buyer\'s number already erased: the row ends, nothing is decided, and one line says why with no number in it', async () => {
    mf = monter(true, persistFin);
    const S1 = await seance(monde(), 'lp2');
    const S2 = await seance(monde(), 'lp3');
    const a = await commande(S1, '0002', commeTape(await sonNumero(S1)));
    const b = await commande(S2, '0003', commeTape(await sonNumero(S2)));
    const nsOrd = await monde().getDurableObjectNamespace('ORDER');
    const hexA = nsOrd.idFromName(a.orderId).toString();
    const hexB = nsOrd.idFromName(b.orderId).toString();
    const hexComptes = (await monde().getDurableObjectNamespace('COMPTES')).idFromName('reseller-accounts').toString();
    await mf.dispose();

    // Paid and delivered where the book cannot be asked: each order keeps its row.
    mf = monter(false, persistFin);
    for (const c of [a, b]) await payer(c.orderId, c.paye);
    await attendre(() => confirmees.has(a.orderId) && confirmees.has(b.orderId), 'the confirmed sales at Boutik+');
    for (const c of [a, b]) expect((await livree(c.orderId)).status).toBe(200);
    await attendre(() => livrees.has(a.orderId) && livrees.has(b.orderId), 'the delivered facts at Boutik+');
    await pause(1500);
    await mf.dispose();

    // The first reseller's account is no longer admitted: her record back to pending, a state no door gives a seller.
    const fComptes = fichierDe(persistFin, 'ResellerAccountsDO', hexComptes);
    const compte = valeur<Record<string, unknown>>(fComptes, `account:${S1.accountId}`);
    if (compte === undefined) throw new Error('setup: no account record');
    ecrire(fComptes, [[`account:${S1.accountId}`, { ...compte, state: 'pending_access' }]]);

    // 31 days on, the book still unbound: each order's own alarm erases the buyer's details; each row still waits.
    vieillir(persistFin, 31 * JOUR);
    mf = monter(false, persistFin);
    for (const c of [a, b]) expect(await jusqua(() => sonTelephone(c.orderId), (v) => v === null), 'her number is erased').toBeNull();
    await pause(1000);
    await mf.dispose();
    for (const hex of [hexA, hexB]) expect(valeur(fichierDe(persistFin, 'OrderDO', hex), A_DECIDER)).toMatchObject({ status: 'pending' });

    // An hour later, with the book bound.
    vieillir(persistFin, 61 * MINUTE);
    recus.length = 0;
    mf = monter(true, persistFin);
    await jusqua(async () => lignesFin(), (l) => l.length >= 4);
    for (const c of [a, b]) {
      const lu = await lectureFondateur(c.orderId);
      expect(lu.body['decision'], 'nothing is decided').toBeNull();
      const rows = (lu.body['obligations'] as Obligation[] | undefined) ?? [];
      expect(rows.map((o) => [o.party.split(':')[0], o.state, o.holds])).toEqual([['supplier', 'Eligible', []], ['reseller', 'Eligible', []]]);
    }
    await pause(1500);
    await mf.dispose();
    mf = undefined;

    const cles = ['correlation_id', 'level', 'msg', 'orderId', 'reason', 'row', 'service', 'ts'];
    expect(
      lignesFin()
        .map((l) => ({ cles: Object.keys(l).sort(), level: l['level'], orderId: l['orderId'], row: l['row'], reason: l['reason'] }))
        .sort((x, y) => `${String(x.reason)} ${String(x.row)}`.localeCompare(`${String(y.reason)} ${String(y.row)}`)),
      'one line per row, once, with its reason and nothing else',
    ).toEqual([
      // Paid while the book was unbound too: the comparison asked at payment ends the same way.
      { cles, level: 'warn', orderId: b.orderId, row: A_COMPARER, reason: 'contact_erased' },
      { cles, level: 'warn', orderId: b.orderId, row: A_DECIDER, reason: 'contact_erased' },
      { cles, level: 'warn', orderId: a.orderId, row: A_COMPARER, reason: 'no_admitted_account' },
      { cles, level: 'warn', orderId: a.orderId, row: A_DECIDER, reason: 'no_admitted_account' },
    ]);
    for (const hex of [hexA, hexB]) {
      const f = fichierDe(persistFin, 'OrderDO', hex);
      expect(valeur(f, A_DECIDER), 'the row has ended').toBeUndefined();
      expect(valeur(f, A_COMPARER), 'the comparison row has ended').toBeUndefined();
      expect(valeur(f, 'lien-proche-au-paiement'), 'nothing kept from a comparison never made').toBeUndefined();
      expect((valeur<{ kind: string }[]>(f, 'order-input-log') ?? []).map((e) => e.kind)).not.toContain('related_party');
    }
  });

  it('Séra sends the signal again once the book is back, before the order\'s own retry: the decision is on the log once, never twice', async () => {
    mf = monter(true, persistDouble);
    const S = await seance(monde(), 'lp4');
    const { orderId, paye } = await commande(S, '0004', commeTape(await sonNumero(S)));
    const hex = (await monde().getDurableObjectNamespace('ORDER')).idFromName(orderId).toString();
    await mf.dispose();

    // Paid and delivered where the book cannot be asked: the order keeps its row and books a retry.
    mf = monter(false, persistDouble);
    await payer(orderId, paye);
    await attendre(() => confirmees.has(orderId), 'the confirmed sale at Boutik+');
    expect((await livree(orderId)).status).toBe(200);
    await attendre(() => livrees.has(orderId), 'the delivered fact at Boutik+');
    await pause(1500);
    await mf.dispose();
    expect(valeur(fichierDe(persistDouble, 'OrderDO', hex), A_DECIDER), 'setup: the row waits').toMatchObject({ status: 'pending' });

    // The book is back, the retry not yet due, and Séra sends the same signal again.
    mf = monter(true, persistDouble);
    const res = await livree(orderId);
    expect(`${res.status} ${await res.text()}`).toBe('200 {"ok":true,"status":"duplicate"}');
    await pause(3000);
    await mf.dispose();

    // An hour on, so every retry the order booked has run.
    vieillir(persistDouble, 61 * MINUTE);
    mf = monter(true, persistDouble);
    const lu = await jusqua(() => lectureFondateur(orderId), (l) => l.body['decision'] !== null);
    expect((lu.body['decision'] as Record<string, unknown> | null)?.['outcome']).toBe('auto_void');
    await pause(1500);
    await mf.dispose();
    mf = undefined;

    const f = fichierDe(persistDouble, 'OrderDO', hex);
    const log = valeur<{ kind: string; decision?: { outcome?: string } }[]>(f, 'order-input-log') ?? [];
    expect(log.filter((e) => e.kind === 'related_party').map((e) => e.decision?.outcome), 'one decision, once').toEqual(['auto_void']);
    expect(valeur(f, A_DECIDER), 'nothing is left to decide').toBeUndefined();
  });

  it('nothing can be decided when Séra\'s signal lands — her account no longer admitted: nothing is decided, and each signal says why in one line with no number in it', async () => {
    mf = monter(true, persistSignal);
    const S = await seance(monde(), 'lp5');
    // Someone else's number: the comparison made at payment says no.
    const { orderId, paye } = await commande(S, '0005', '76 54 32 11');
    const hex = (await monde().getDurableObjectNamespace('ORDER')).idFromName(orderId).toString();
    const hexComptes = (await monde().getDurableObjectNamespace('COMPTES')).idFromName('reseller-accounts').toString();
    await payer(orderId, paye);
    await attendre(() => confirmees.has(orderId), 'the confirmed sale at Boutik+');
    await pause(1000);
    await mf.dispose();
    expect(valeur(fichierDe(persistSignal, 'OrderDO', hex), 'lien-proche-au-paiement'), 'setup: compared at payment').toBe(false);

    // Her account is no longer admitted: her record back to pending, a state no door gives a seller.
    const fComptes = fichierDe(persistSignal, 'ResellerAccountsDO', hexComptes);
    const compte = valeur<Record<string, unknown>>(fComptes, `account:${S.accountId}`);
    if (compte === undefined) throw new Error('setup: no account record');
    ecrire(fComptes, [[`account:${S.accountId}`, { ...compte, state: 'pending_access' }]]);

    // With the book bound, Séra's signal lands, then lands again.
    recus.length = 0;
    mf = monter(true, persistSignal);
    const res = await livree(orderId);
    expect(`${res.status} ${await res.text()}`).toBe('200 {"ok":true,"status":"recorded","obligations":2}');
    await jusqua(async () => lignesFin(), (l) => l.length >= 1, 5_000);
    expect((await livree(orderId)).status).toBe(200);
    await jusqua(async () => lignesFin(), (l) => l.length >= 2, 5_000);
    const lu = await lectureFondateur(orderId);
    expect(lu.body['decision'], 'nothing is decided').toBeNull();
    const rows = (lu.body['obligations'] as Obligation[] | undefined) ?? [];
    expect(rows.map((o) => [o.party.split(':')[0], o.state, o.holds])).toEqual([['supplier', 'Eligible', []], ['reseller', 'Eligible', []]]);
    await pause(1500);
    await mf.dispose();
    mf = undefined;

    const cles = ['correlation_id', 'level', 'msg', 'orderId', 'reason', 'row', 'service', 'ts'];
    const ligne = { cles, level: 'warn', orderId, row: A_DECIDER, reason: 'no_admitted_account' };
    expect(
      lignesFin().map((l) => ({ cles: Object.keys(l).sort(), level: l['level'], orderId: l['orderId'], row: l['row'], reason: l['reason'] })),
      'one line per signal that could not decide, with its reason and nothing else',
    ).toEqual([ligne, ligne]);
    const f = fichierDe(persistSignal, 'OrderDO', hex);
    expect(valeur(f, A_DECIDER), 'no row is left waiting').toBeUndefined();
    expect((valeur<{ kind: string }[]>(f, 'order-input-log') ?? []).map((e) => e.kind)).not.toContain('related_party');
  });
});
