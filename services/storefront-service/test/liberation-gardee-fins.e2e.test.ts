import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, seance } from './seance';
import { SCRIPT, WEBHOOK_SECRET, offerDouble, porteRegle, regleWorker, safeJson, sleep, type Audit, type PorteBoutik } from './regle-helpers';

/**
 * ═══ AN ENDING THAT COMES LATE NEVER REPLACES A RELEASE ON ITS WAY — on the REAL Worker ═══
 *
 * An order keeps ONE unit-release row. When it is pending — Boutik+'s
 * release door is down — two later endings must leave it exactly as it is:
 *
 *  1. the answer to her unit's hold arrives AFTER the stuck-payment watch
 *     already ended her attempt and sent that unit's release on its way;
 *  2. a friend's confirmation for a gift another friend already paid ends
 *     her retry while her FIRST attempt's release still waits.
 *
 * In both, writing a fresh row would restart the release's count (and knock
 * on the closed door again at once), or put the wrong hold on it and leave
 * the first unit set aside forever.
 *
 * THE DOUBLE: Boutik+'s door from `regle-helpers.ts` (certified there), with
 * two switches added here, the shapes `liberation-gardee.e2e` already uses —
 * the RELEASE road answers 503 `{ok:false, reason:'unavailable'}` while
 * `releaseEnPanne` is set (every call still recorded), and the HOLD road
 * waits on `barriere` before answering as the door does. The proof is the
 * order's own rows, asked of its Durable Object, and the calls the door saw.
 */

const INTAKE_SECRET = 'test-intake-secret-lgf01';
const PV = 'pv-rr-1';

function porteNeuve(): PorteBoutik {
  return { supplier: false, refusals: 0, stock: new Map([[PV, 50]]), holds: new Map(), holdCalls: [], intakeSecret: INTAKE_SECRET };
}
let releaseEnPanne = false;
let barriere: Promise<void> | undefined;
/** The hold asks that reached the door, recorded on arrival — before the barrier holds them. */
const holdsArrives: Record<string, unknown>[] = [];

/** Boutik+'s door with the two switches: the release road down, the hold road held. */
function offerAvecSwitches(porte: PorteBoutik) {
  const boutik = offerDouble(porte);
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (releaseEnPanne && request.method === 'POST' && path === '/fulfillment/stock-hold/release') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      (porte.holdCalls ??= []).push({ road: 'release', auth: request.headers.get('Authorization'), body });
      return Response.json({ ok: false, reason: 'unavailable' }, { status: 503 });
    }
    if (barriere !== undefined && request.method === 'POST' && path === '/fulfillment/stock-hold') {
      holdsArrives.push((await request.clone().json().catch(() => ({}))) as Record<string, unknown>);
      await barriere;
    }
    return boutik(request);
  };
}

type AuditAttempts = Audit & { attempts?: { attemptId: string; outcome: string }[] };

/* ─────────────── 1. the hold's answer, after the stuck watch ended her attempt ─────────────── */

const porteTardive = porteNeuve();
const tardive = regleWorker({
  persistPrefix: 'liberation-gardee-fins-1-',
  bindings: { FULFILLMENT_WRITE_SECRET: INTAKE_SECRET, STUCK_SAGA_TTL_MS: '100' },
  offer: offerAvecSwitches(porteTardive),
});

/* ─────────────── 2. a gift already given, while her first release waits ─────────────── */

const porteCadeau = porteNeuve();
const persistCadeau = mkdtempSync(join(tmpdir(), 'liberation-gardee-fins-2-'));
const cadeau = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: {
    STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
    ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
    DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
    DLQ: 'DeadLetterDO', WISHLIST: 'WishlistDO',
  },
  durableObjectsPersist: persistCadeau,
  bindings: { PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET, CHECKOUT_OPS_SECRET: OPS_SECRET, FULFILLMENT_WRITE_SECRET: INTAKE_SECRET },
  serviceBindings: { OFFER: offerAvecSwitches(porteCadeau) },
});

afterAll(async () => {
  await tardive.mf.dispose();
  rmSync(tardive.persist, { recursive: true, force: true });
  await cadeau.dispose();
  rmSync(persistCadeau, { recursive: true, force: true });
});

const appelsRelease = (porte: PorteBoutik) => (porte.holdCalls ?? []).filter((c) => c.road === 'release').length;

describe('the answer to her unit’s hold arrives after the stuck watch already ended her attempt', () => {
  it('the release already waiting for that unit is left exactly as it was: same row, same count, no new knock', async () => {
    const { audit, creerCommande } = porteRegle(tardive.mf);
    releaseEnPanne = true;
    let ouvrir!: () => void;
    barriere = new Promise<void>((r) => (ouvrir = r));
    try {
      const enCours = creerCommande('lgf01');
      // Her order waits on Boutik+'s answer for her unit.
      const debut = Date.now();
      while (holdsArrives.length === 0 && Date.now() - debut < 15_000) await sleep(10);
      const demande = holdsArrives[0];
      expect(demande, 'her unit was asked of Boutik+').toBeDefined();
      const demandeeA = Date.now();
      const orderId = String(demande!['orderId']);
      const reservationId = String(demande!['reservationId']);

      // Meanwhile the stuck-payment watch ends her attempt and sends that unit's release, which waits on the closed door.
      let fin = (await audit(orderId)) as AuditAttempts;
      while (!(fin.state === 'payment_failed' && fin.holdRelease?.status === 'pending' && (fin.holdRelease?.attempts ?? 0) >= 1) && Date.now() - demandeeA < 1_500) {
        await sleep(25);
        fin = (await audit(orderId)) as AuditAttempts;
      }
      // The order gives up on Boutik+'s answer after its own 2 s limit: everything above must be seen before
      // then, or this walk would watch an ending that already happened and prove nothing.
      expect(Date.now() - demandeeA, 'seen while her unit’s answer is still awaited').toBeLessThan(1_500);
      const premier = fin.attempts?.[0]?.attemptId;
      expect(fin.state, JSON.stringify(fin)).toBe('payment_failed');
      expect(fin.holdRelease).toMatchObject({ status: 'pending', commandId: `hrel-${premier}`, reservationId, attempts: 1 });
      const ligne = fin.holdRelease;
      const knocks = appelsRelease(porteTardive);

      // Boutik+'s answer for her unit arrives now.
      ouvrir();
      const c = await enCours;
      expect(c.state, 'her order stays ended').toBe('payment_failed');
      await sleep(1_500);

      const apres = await audit(orderId);
      expect(apres.holdRelease, 'the waiting release is the same row, its count kept').toEqual(ligne);
      expect(appelsRelease(porteTardive), 'no new knock on the closed door').toBe(knocks);
    } finally {
      barriere = undefined;
      releaseEnPanne = false;
    }
  }, 60_000);
});

describe('a friend’s payment for a gift already given ends her retry while her first release still waits', () => {
  const sur = (t: string) => safeJson(t);
  async function appel(path: string, init: RequestInit = {}) {
    const res = await cadeau.dispatchFetch(`http://c${path}`, init as never);
    const text = await res.text();
    return { status: res.status, text, json: sur(text) };
  }
  const poste = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
    appel(path, { method: 'POST', headers, body: JSON.stringify(body) });
  let seq = 0;
  const cle = (): string => `rk-lgf-${String((seq += 1)).padStart(4, '0')}-${'z'.repeat(10)}`;

  async function boutique(n: string): Promise<{ slug: string; resellerId: string }> {
    const S = await seance(cadeau, `lgf${n}`);
    const B = boutiqueDe(S, 'LGF');
    const T = new Date().toISOString();
    const cree = await poste('/storefronts', {
      commandId: `cmd-create-lgf-${n}`, id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: 'Boutique de Awa',
      zone: 'Ouagadougou', category: 'Général', correlationId: `corr-lgf-${n}`, at: T,
    }, S.bearer);
    if (cree.status !== 200) throw new Error(`setup: storefront ${cree.text}`);
    await poste(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
    const pub = await poste('/listings', {
      commandId: `cmd-listing-lgf-${n}`, listingId: `lst-${B.id}-${PV}`, storefrontId: B.id, resellerId: S.accountId,
      productVersionId: PV, offerVersion: 'ov-rr-1', markup: 1_500, correlationId: `corr-lgf-${n}`, at: T,
    }, S.bearer);
    if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
    return { slug: B.slug, resellerId: S.accountId };
  }

  async function registre(orderId: string): Promise<AuditAttempts> {
    const ns = await cadeau.getDurableObjectNamespace('ORDER');
    return sur(await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).text()) as AuditAttempts;
  }
  async function jusqua(orderId: string, pick: (a: AuditAttempts) => boolean): Promise<AuditAttempts> {
    const debut = Date.now();
    let a = await registre(orderId);
    while (!pick(a) && Date.now() - debut < 15_000) {
      await sleep(200);
      a = await registre(orderId);
    }
    return a;
  }
  const reserver = (quoteId: string, holderRef: string, commandId: string) =>
    poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId, holderRef });
  const commander = (quoteId: string, holderRef: string, commandId: string, token: string) =>
    poste('/checkout/order', { quoteId, holderRef, commandId, listeRef: token });
  async function payer(orderId: string, montant: number, etiquette: string) {
    const legKey = (await registre(orderId)).legKeys?.['checkout'];
    if (legKey === undefined) throw new Error(`no checkout key on ${orderId}`);
    return poste('/checkout/webhook/payment', {
      name: 'payment.checkout_leg_confirmed.v1',
      envelope: { command_id: `whk-${orderId}-${etiquette}`, correlation_id: `corr-${orderId}`, aggregateVersion: 1, actor: 'sandbox:founder', serverTime: new Date().toISOString(), version: '1' },
      payload: { provider: 'sandbox-provider', payment_attempt_id: legKey, collectRef: `collect-${orderId}`, amount: montant, fee: 0, status: 'held', order_id: orderId, redelivery: false },
    }, { 'Content-Type': 'application/json', 'X-Payment-Webhook-Key': WEBHOOK_SECRET });
  }
  /** One friend's price, hold and order on the list. */
  async function amie(b: { slug: string; resellerId: string }, token: string, n: string) {
    const q = await poste('/checkout/quote', { slug: b.slug, pid: PV, paymentMode: 'FULL_PREPAY', listeRef: token, attributionResellerId: b.resellerId, requestKey: cle() });
    if (q.status !== 200) throw new Error(`setup: quote ${q.text}`);
    const quoteId = String(q.json['quoteId']);
    const holderRef = `holder-lgf-${n}`;
    const r = await reserver(quoteId, holderRef, `cmd-reserve-lgf-${n}`);
    if (r.status !== 200) throw new Error(`setup: reserve ${r.text}`);
    const o = await commander(quoteId, holderRef, `cmd-order-lgf-${n}`, token);
    return { quoteId, holderRef, orderId: `ord-${quoteId}`, reservationId: String(r.json['reservationId']), montant: Number(q.json['amountPaidAtCheckout']), order: o };
  }

  it('her first attempt’s release still names her first hold, and no release of the retry is written over it; her money still comes back', async () => {
    const b = await boutique('0001');
    const liste = await poste('/listes', { slug: b.slug, nom: 'Awa', pids: [PV], livraison: { telephone: '70123456', quartier: 'Dassasgho', repere: 'Portail bleu', zone: 'Dassasgho, Ouagadougou' } });
    expect(liste.status, liste.text).toBe(200);
    const token = String(liste.json['token']);

    releaseEnPanne = true;
    try {
      // Her first attempt: Boutik+ refuses the unit by name; its release waits on the closed door.
      (porteCadeau.horsVente ??= new Map()).set(PV, 'product_not_active');
      let deux: Awaited<ReturnType<typeof amie>>;
      try {
        deux = await amie(b, token, '0001b');
      } finally {
        porteCadeau.horsVente.delete(PV);
      }
      expect({ status: deux.order.status, json: deux.order.json }, 'her first attempt ends by name').toEqual({ status: 422, json: { error: 'product_unavailable' } });
      const premierEchec = await jusqua(deux.orderId, (a) => a.release?.status === 'delivered' && (a.holdRelease?.attempts ?? 0) >= 1);
      const premier = premierEchec.attempts?.[0]?.attemptId;
      expect(premierEchec.state).toBe('payment_failed');
      expect(premierEchec.holdRelease, 'the first unit’s release waits').toMatchObject({ status: 'pending', commandId: `hrel-${premier}`, reservationId: deux.reservationId });

      // Her retry: a fresh hold, the charge goes out, her payment is awaited.
      const r2 = await reserver(deux.quoteId, deux.holderRef, 'cmd-reserve-lgf-0001b-2');
      expect(r2.status, r2.text).toBe(200);
      const retry = await commander(deux.quoteId, deux.holderRef, 'cmd-order-lgf-0001b-2', token);
      expect(retry.status, retry.text).toBe(200);
      const enAttente = await registre(deux.orderId);
      expect(enAttente.state).toBe('payment_pending');
      expect(enAttente.attempts?.length).toBe(2);
      const second = enAttente.attempts?.[1]?.attemptId;
      expect(second).not.toBe(premier);

      // Another friend pays the same wish first.
      const une = await amie(b, token, '0001a');
      expect(une.order.status, une.order.text).toBe(200);
      expect((await payer(une.orderId, une.montant, 'une')).status).toBe(200);
      expect((await registre(une.orderId)).state).toBe('confirmed');
      const avant = (await registre(deux.orderId)).release;

      // Her confirmation lands: the gift is already given, her retry ends by name.
      expect((await payer(deux.orderId, deux.montant, 'deux')).status).toBe(200);
      const apres = await registre(deux.orderId);
      expect(apres.state, 'her order is never sold').toBe('payment_failed');
      expect(apres.holdRelease, 'the waiting release still names her FIRST attempt and its hold').toMatchObject({
        status: 'pending',
        commandId: `hrel-${premier}`,
        reservationId: deux.reservationId,
      });
      expect(apres.release, 'and no slot release of the retry is written over the first').toEqual(avant);
      const vue = await appel(`/checkout/order/${encodeURIComponent(deux.orderId)}`, { headers: { Authorization: `Bearer ${String(retry.json['buyerRef'])}` } });
      expect(vue.json['remboursement'], 'her money comes back in full all the same').toEqual({ etat: 'en_cours', montant: deux.montant, motif: 'paiement' });
    } finally {
      releaseEnPanne = false;
    }
  }, 90_000);
});
