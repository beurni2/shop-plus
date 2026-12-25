import { describe, expect, it } from 'vitest';
import { OrderDO } from '../worker/order-do';
import { PaymentGroupDO } from '../worker/payment-group-do';

/**
 * HISTOIRE-COMMANDE-1 — the door payment of a package, told on each of its
 * articles. The walks on the real Worker are in `histoire-commande.e2e` and
 * `colis.e2e`; here is what they cannot set up: a payment holding several
 * packages, and one that does not answer. Both objects are the real ones, over
 * an in-memory storage; the namespace between them is the only stand-in.
 */

const [A, B, C] = ['ord-a', 'ord-b', 'ord-c'];
/** A payment's id, of the shape the shop mints. */
const G = `grp-${'0a'.repeat(20)}`;
const SECRET = 'NE-DOIT-JAMAIS-SORTIR';
const t = (minute: number): string => `2026-12-24T10:${String(minute).padStart(2, '0')}:00.000Z`;
const memoire = (lignes: Record<string, unknown>) => ({ storage: { get: async (k: string) => structuredClone(lignes[k]) } }) as never;

const collecte = (n: number, packageId: string, parts: { orderId: string; amount: number }[], attempts: { minute: number; outcome: string }[]) => ({
  collectId: `${G}-porte-${n}`, packageId, orderIds: parts.map((p) => p.orderId), parts, total: parts.reduce((s, p) => s + p.amount, 0),
  correlationId: `corr-${G}-porte-${n}`, providerKey: SECRET, charged: true,
  attempts: attempts.map((a) => ({ attemptId: `att-${n}`, requestedAt: t(a.minute), outcome: a.outcome, collectRef: SECRET })),
});

describe('what a payment made for several says of one of its articles at the door', () => {
  const groupe = new PaymentGroupDO(memoire({
    portes: {
      [`${G}-porte-1`]: { ...collecte(1, 'colis-1', [{ orderId: A, amount: 5_000 }, { orderId: B, amount: 3_000 }], [{ minute: 1, outcome: 'timeout' }]), abandonnee: true, renduPar: B },
      [`${G}-porte-2`]: collecte(2, 'colis-1', [{ orderId: A, amount: 5_000 }], [{ minute: 4, outcome: 'timeout' }, { minute: 5, outcome: 'accepted' }]),
      [`${G}-porte-3`]: collecte(3, 'colis-2', [{ orderId: C, amount: 900 }], [{ minute: 2, outcome: 'accepted' }]),
    },
    'portes-fermees': {
      [`${G}-porte-1`]: { collectId: `${G}-porte-1`, orderIds: [A, B], ligne: B, total: 8_000, collectRef: SECRET, refundKey: SECRET, recueLe: t(6), etat: 'demande', rembourse: { confirmation: SECRET, fee: 0, recuLe: t(9) } },
    },
  }), {} as never);
  const dit = async (orderId: string) => (await groupe.fetch(new Request(`https://do/entry/histoire?commande=${orderId}`))).json();

  it('its own share of each payment it was in, and the closed one’s whole money received then given back', async () => {
    const rendu = [{ recuLe: t(6), montant: 8_000, renduLe: t(9) }];
    expect(await dit(A)).toEqual({
      ok: true,
      tentatives: [
        { requestedAt: t(1), amount: 5_000, outcome: 'timeout' },
        { requestedAt: t(4), amount: 5_000, outcome: 'timeout' },
        { requestedAt: t(5), amount: 5_000, outcome: 'accepted' },
      ],
      retours: rendu,
    });
    expect(await dit(B)).toEqual({ ok: true, tentatives: [{ requestedAt: t(1), amount: 3_000, outcome: 'timeout' }], retours: rendu });
  });

  it('an article of another package, or of no door payment, hears nothing of these', async () => {
    expect(await dit(C)).toEqual({ ok: true, tentatives: [{ requestedAt: t(2), amount: 900, outcome: 'accepted' }], retours: [] });
    expect(await dit('ord-ailleurs')).toEqual({ ok: true, tentatives: [], retours: [] });
  });

  it('never a key or a reference', async () => {
    for (const id of [A, B, C]) expect(JSON.stringify(await dit(id))).not.toContain(SECRET);
  });
});

describe('the order asks that payment, and says when it did not answer', () => {
  function commande(repond: () => Promise<Response>, portes: Record<string, unknown> = { [`${G}-porte-1`]: {}, [`${G}-porte-2`]: {} }) {
    const demandes: string[] = [];
    const env = {
      PAYMENT_GROUP: {
        idFromName: (n: string) => n,
        get: (id: string) => ({ fetch: async (r: Request) => (demandes.push(`${id} ${r.method} ${r.url}`), repond()) }),
      },
    };
    const o = new OrderDO(memoire({ 'portes-colis': portes }), env as never) as unknown as { porteDuGroupe(id: string): Promise<unknown> };
    return { lit: () => o.porteDuGroupe(A), demandes };
  }
  const lu = { ok: true, tentatives: [], retours: [] };

  it('asked once, of the payment that opened her door payments, for this order alone', async () => {
    const o = commande(async () => Response.json(lu));
    expect(await o.lit()).toEqual(lu);
    expect(o.demandes).toEqual([`${G} GET https://do/entry/histoire?commande=${A}`]);
  });

  it('an order that never entered one asks nothing', async () => {
    const o = commande(async () => Response.json(lu), {});
    expect(await o.lit()).toBeUndefined();
    expect(o.demandes).toEqual([]);
  });

  it.each([
    ['its call is rejected', async (): Promise<Response> => { throw new Error('unreachable'); }],
    ['it answers 500 with nothing readable', async () => new Response('panne', { status: 500 })],
    ['an older release answers that it knows no such read', async () => Response.json({ ok: false, reason: 'not_found' }, { status: 404 })],
  ])('%s: said as not read, never as « no door payment »', async (_cas, repond) => {
    expect(await commande(repond).lit()).toBeNull();
  });
});
