import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentGroupDO } from '../worker/payment-group-do';

/**
 * A GROUPED PAYMENT'S FAILURE NOTICE, carried to its orders by more than one
 * pass at once: a pass still carrying an older notice never erases or
 * rewrites a newer one, and an order another pass reached is never put back.
 *
 * The real runtime cannot hold one order's answer open while the grouped
 * payment writes its next notice, so this is driven here: the grouped payment
 * object itself — its real alarm and its real end of an attempt — over an
 * in-memory storage.
 *
 * THE ONE STAND-IN, AND ITS BOUNDS: the ORDER namespace. It answers only
 * `POST /entry/group-charged`, with 200 `{ ok: true }` and no view; any other
 * path is recorded as out of bounds and fails the test. On demand it holds
 * one named answer open until released, or answers one named call 503 with no
 * body, once — what an order object that did not answer looks like to this
 * caller. It decides nothing an order decides.
 */

const NOTICE = 'failure-notice';
const T = '2026-12-06T08:00:00.000Z';
/** Ids of the real shape: the log names only those. */
const A = 'ord-quote-00000000-0000-4000-8000-00000000000a';
const B = 'ord-quote-00000000-0000-4000-8000-00000000000b';

interface Appel { readonly id: string; readonly tentative: string; readonly status: number }
interface Tentative { attemptId: string; requestedAt: string; phase: string; charged: boolean; outcome?: string }

const tentative = (attemptId: string, phase: string): Tentative => ({ attemptId, requestedAt: T, phase, charged: true });
const avis = (attemptId: string, remaining: string[], attempts = 0) => ({ attemptId, outcome: 'timeout', remaining, attempts });

function monde() {
  const lignes = new Map<string, unknown>([
    ['groupe', {
      groupId: 'grp-1', correlationId: 'corr-grp-1', holderRef: 'holder-1', paymentMode: 'FULL_PREPAY',
      parts: [{ orderId: A, amount: 1 }, { orderId: B, amount: 1 }], total: 2, dueTotal: 0, deliveryTotal: 0, createdAt: T,
    }],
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
  const appels: Appel[] = [];
  const horsBornes: string[] = [];
  const tenus = new Map<string, { arrive: () => void; porte: Promise<void> }>();
  const pannes = new Set<string>();
  const env = {
    ORDER: {
      idFromName: (n: string) => n,
      get: (id: string) => ({
        fetch: async (r: Request) => {
          const chemin = new URL(r.url).pathname;
          if (r.method !== 'POST' || chemin !== '/entry/group-charged') {
            horsBornes.push(`${r.method} ${chemin}`);
            return new Response(null, { status: 500 });
          }
          const corps = JSON.parse(await r.text()) as { groupAttemptId: string };
          const cle = `${id} ${corps.groupAttemptId}`;
          const tenu = tenus.get(cle);
          if (tenu !== undefined) {
            tenus.delete(cle);
            tenu.arrive();
            await tenu.porte;
          }
          const status = pannes.delete(cle) ? 503 : 200;
          appels.push({ id, tentative: corps.groupAttemptId, status });
          return status === 200 ? Response.json({ ok: true }) : new Response(null, { status: 503 });
        },
      }),
    },
  };
  const objet = new PaymentGroupDO({ storage } as never, env as never) as unknown as {
    alarm(): Promise<void>;
    endAttempt(attempts: Tentative[], attempt: Tentative, outcome: string): Promise<unknown>;
  };
  /** Holds this order's answer to this attempt's notice open: resolves when the call arrives, and `lacher` lets it answer. */
  const retenir = (id: string, attemptId: string) => {
    let arrive!: () => void;
    let lacher!: () => void;
    const arrivee = new Promise<void>((r) => {
      arrive = r;
    });
    const porte = new Promise<void>((r) => {
      lacher = r;
    });
    tenus.set(`${id} ${attemptId}`, { arrive, porte });
    return { arrivee, lacher };
  };
  const echouerUneFois = (id: string, attemptId: string) => pannes.add(`${id} ${attemptId}`);
  return { objet, lignes, appels, horsBornes, retenir, echouerUneFois };
}

afterEach(() => vi.restoreAllMocks());
const silence = () => vi.spyOn(console, 'log').mockImplementation(() => undefined);

describe('a grouped payment\'s failure notice carried by two passes at once', () => {
  it('a pass carrying the older notice never erases the newer one: every order hears the newer attempt failed', async () => {
    silence();
    const m = monde();
    m.lignes.set('attempts', [tentative('tent-1', 'failed')]);
    m.lignes.set(NOTICE, avis('tent-1', [A, B]));
    const tenu = m.retenir(A, 'tent-1');
    const premiere = m.objet.alarm();
    await tenu.arrivee;

    // Meanwhile her next attempt fails too, and B does not answer that notice this time.
    m.echouerUneFois(B, 'tent-2');
    const t2 = tentative('tent-2', 'charging');
    await m.objet.endAttempt([tentative('tent-1', 'failed'), t2], t2, 'timeout');
    expect(m.lignes.get(NOTICE)).toEqual(avis('tent-2', [B], 1));

    tenu.lacher();
    await premiere;
    expect(m.lignes.get(NOTICE), 'the newer notice, untouched').toEqual(avis('tent-2', [B], 1));

    await m.objet.alarm();
    expect(m.lignes.has(NOTICE)).toBe(false);
    expect(m.appels.filter((a) => a.tentative === 'tent-2').map((a) => [a.id, a.status])).toEqual([[A, 200], [B, 503], [B, 200]]);
    expect(m.horsBornes).toEqual([]);
  });

  it('a pass carrying the older notice never rewrites the newer one with its own leftovers', async () => {
    silence();
    const m = monde();
    m.lignes.set('attempts', [tentative('tent-1', 'failed')]);
    m.lignes.set(NOTICE, avis('tent-1', [A, B]));
    const tenu = m.retenir(A, 'tent-1');
    m.echouerUneFois(B, 'tent-1');
    const premiere = m.objet.alarm();
    await tenu.arrivee;

    m.echouerUneFois(B, 'tent-2');
    const t2 = tentative('tent-2', 'charging');
    await m.objet.endAttempt([tentative('tent-1', 'failed'), t2], t2, 'timeout');

    tenu.lacher();
    await premiere;
    expect(m.lignes.get(NOTICE), 'the newer notice, untouched').toEqual(avis('tent-2', [B], 1));
    expect(m.horsBornes).toEqual([]);
  });

  it('the same notice carried by two passes: an order the other pass reached is never put back', async () => {
    silence();
    const m = monde();
    m.lignes.set('attempts', [tentative('tent-1', 'failed')]);
    m.lignes.set(NOTICE, avis('tent-1', [A, B]));
    const tenu = m.retenir(A, 'tent-1');
    const premiere = m.objet.alarm();
    await tenu.arrivee;

    // A second pass of the same notice: A does not answer it, B hears it.
    m.echouerUneFois(A, 'tent-1');
    await m.objet.alarm();
    expect(m.lignes.get(NOTICE)).toEqual(avis('tent-1', [A], 1));

    // The first pass then reaches A, and B does not answer it.
    m.echouerUneFois(B, 'tent-1');
    tenu.lacher();
    await premiere;
    expect(m.appels.map((a) => [a.id, a.status])).toEqual([[A, 503], [B, 200], [A, 200], [B, 503]]);
    expect(m.lignes.has(NOTICE), 'each order heard it once: nothing left to carry').toBe(false);
    expect(m.horsBornes).toEqual([]);
  });
});
