import { describe, expect, it, vi } from 'vitest';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { PaymentGroupDO } from '../worker/payment-group-do';

/**
 * A PACKAGE'S DOOR PAYMENT CONFIRMED WHILE ANOTHER PACKAGE OF THE SAME
 * PAYMENT IS BEING PAID AT ITS DOOR: the confirmation written on the first
 * stays written when the second payment's collection is stored.
 *
 * The real runtime cannot hold one article's door check open while the
 * provider's confirmation lands, so this is driven here: the grouped payment
 * object itself — its real routes, its real sandbox provider — over an
 * in-memory storage. The confirmation is the certified mock's own event.
 *
 * THE ONE STAND-IN, AND ITS BOUNDS: the ORDER namespace. It answers only
 *   POST /entry/porte-check   → 200 { ok: true, amount } (the article's own amount, given below),
 *   POST /entry/porte-enter   → 200 { ok: true },
 *   POST /entry/porte-webhook → 200 { ok: true, status: 'applied' },
 *   GET  /entry               → 200 { ok: true, view: { orderId } } (no other field);
 * any other call is recorded as out of bounds and fails the test. On demand
 * it holds one article's door check open until released. It judges nothing
 * an article judges.
 */

const T = '2026-12-06T08:00:00.000Z';
const A = 'ord-quote-00000000-0000-4000-8000-00000000000a';
const B = 'ord-quote-00000000-0000-4000-8000-00000000000b';
const MONTANTS: Record<string, number> = { [A]: 5_000, [B]: 3_000 };
const PREMIERE = {
  collectId: 'grp-1-porte-1', packageId: 'colis-1', orderIds: [A], parts: [{ orderId: A, amount: 5_000 }], total: 5_000,
  correlationId: 'corr-grp-1-porte-1', providerKey: 'pk-porte-1', charged: true,
  attempts: [{ attemptId: 'att-porte-1', requestedAt: T, outcome: 'accepted', collectRef: 'collect-pk-porte-1' }],
};

function monde() {
  const lignes = new Map<string, unknown>([
    ['groupe', {
      groupId: 'grp-1', correlationId: 'corr-grp-1', holderRef: 'holder-1', paymentMode: 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR',
      parts: [{ orderId: A, amount: 1_000 }, { orderId: B, amount: 1_000 }], total: 2_000, dueTotal: 8_000, deliveryTotal: 2_000, createdAt: T,
      colis: [{ packageId: 'colis-1', orderIds: [A] }, { packageId: 'colis-2', orderIds: [B] }],
    }],
    ['portes', { [PREMIERE.collectId]: PREMIERE }],
  ]);
  let alarme: number | null = null;
  const storage = {
    get: async (k: string) => structuredClone(lignes.get(k)),
    put: async (k: string | Record<string, unknown>, v?: unknown) => {
      if (typeof k === 'string') lignes.set(k, structuredClone(v));
      else for (const [cle, valeur] of Object.entries(k)) lignes.set(cle, structuredClone(valeur));
    },
    delete: async (k: string) => lignes.delete(k),
    getAlarm: async () => alarme,
    setAlarm: async (t: number) => {
      alarme = t;
    },
  };
  const horsBornes: string[] = [];
  const tenus = new Map<string, { arrive: () => void; porte: Promise<void> }>();
  const env = {
    ORDER: {
      idFromName: (n: string) => n,
      get: (id: string) => ({
        fetch: async (r: Request) => {
          const chemin = new URL(r.url).pathname;
          if (r.method === 'GET' && chemin === '/entry') return Response.json({ ok: true, view: { orderId: id } });
          if (r.method === 'POST' && chemin === '/entry/porte-check') {
            const tenu = tenus.get(id);
            if (tenu !== undefined) {
              tenus.delete(id);
              tenu.arrive();
              await tenu.porte;
            }
            return Response.json({ ok: true, amount: MONTANTS[id] });
          }
          if (r.method === 'POST' && chemin === '/entry/porte-enter') return Response.json({ ok: true });
          if (r.method === 'POST' && chemin === '/entry/porte-webhook') return Response.json({ ok: true, status: 'applied' });
          horsBornes.push(`${r.method} ${chemin}`);
          return new Response(null, { status: 500 });
        },
      }),
    },
  };
  const objet = new PaymentGroupDO({ storage } as never, env as never);
  const retenir = (id: string) => {
    let arrive!: () => void;
    let lacher!: () => void;
    const arrivee = new Promise<void>((r) => {
      arrive = r;
    });
    const porte = new Promise<void>((r) => {
      lacher = r;
    });
    tenus.set(id, { arrive, porte });
    return { arrivee, lacher };
  };
  const poste = (chemin: string, corps: unknown) =>
    objet.fetch(new Request(`https://do${chemin}`, { method: 'POST', body: JSON.stringify(corps) }));
  const portes = () => lignes.get('portes') as Record<string, { confirmee?: unknown; packageId: string; charged: boolean }>;
  return { poste, portes, horsBornes, retenir };
}

/** The certified mock's own confirmation of the first package's door payment. */
function confirmationPremiere(): unknown {
  const provider = new MockPaymentProvider({});
  provider.initiateCharge({
    orderId: PREMIERE.collectId, paymentAttemptId: PREMIERE.providerKey, amount: PREMIERE.total,
    correlationId: PREMIERE.correlationId, requestedAtIso: T, legType: 'door',
  });
  return provider.webhookDeliveryPlan().find((d) => d.event.name === 'payment.door_leg_confirmed.v1')!.event;
}

describe('two packages of one payment, each paid at its own door', () => {
  it('the first package\'s door confirmation stays written when the second package\'s payment is stored', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const m = monde();
    const tenu = m.retenir(B);
    const paiement = m.poste('/entry/porte', { packageId: 'colis-2', orderIds: [B], holderRef: 'holder-1', commandId: 'cmd-porte-2' });
    await tenu.arrivee;

    // While her second package's article is asked, the provider confirms the first package's door payment.
    const conf = await m.poste('/entry/porte-webhook', { event: confirmationPremiere() });
    expect(await conf.json()).toEqual({ ok: true, status: 'applied', doorLeg: 'paid' });
    const ecrite = m.portes()[PREMIERE.collectId]!.confirmee;
    expect(ecrite).toEqual({ commandId: expect.any(String), collectRef: 'collect-pk-porte-1' });

    tenu.lacher();
    const res = await paiement;
    expect({ status: res.status, montant: ((await res.json()) as { montant?: number }).montant }).toEqual({ status: 200, montant: 3_000 });
    const apres = m.portes();
    expect(Object.keys(apres).sort()).toEqual(['grp-1-porte-1', 'grp-1-porte-2']);
    expect(apres['grp-1-porte-2']).toMatchObject({ packageId: 'colis-2', charged: true });
    expect(apres[PREMIERE.collectId]!.confirmee, 'the first package\'s confirmation, still written').toEqual(ecrite);
    expect(m.horsBornes).toEqual([]);
  });
});
