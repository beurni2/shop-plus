import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpComptePort, LECTURE_PROFIL_TIMEOUT_MS } from '../src/compte/port';
import { httpPanierPort } from '../src/cliente/panier-port';
import { borneEnvoi, httpQuotePort, httpSuiviCadeau, LECTURE_COMMANDE_TIMEOUT_MS } from '../src/cliente/quote-port';

/**
 * ═══ ENVOIS-BORNES-1 — EVERY CALL SHE WAITS ON ENDS, AND ITS CLOCK RUNS TO
 *     THE LAST BYTE OF THE ANSWER ═══
 *
 * Two ways a call can hang on the phones this app is built for, and both must
 * end on the card that has a button (« Réessayer », « Vérifier ma commande »,
 * « Actualiser »), never on a screen with nothing to press:
 *
 *  · NOTHING ANSWERS. The hold, the order, the basket's payment, the basket's
 *    payment read and her door code had no limit at all: a socket that never
 *    settled left « Envoi sécurisé » or « Je demande votre code » standing.
 *    They now end as `unreachable` at the order reads' limit — the order and
 *    the basket's payment at that limit plus one millisecond per byte sent, so
 *    a voice note on a slow line is never cut while it uploads.
 *
 *  · THE ANSWER STARTS, THEN STOPS. The bounded calls stopped their clock as
 *    soon as the first bytes came, then read the rest with no limit — the
 *    same stall, one step later. The clock now stops only once the whole
 *    answer is read; a cut there is `unreachable` too (nothing usable came).
 *
 * The one stand-in is `fetch`, and it behaves as a browser's does: it gives
 * up only when its signal is aborted, and an abort mid-answer breaks the
 * answer's stream. Nothing here claims anything about appearance.
 */

type Appel = { url: string; corps: string };

/** Nothing ever answers. */
function filMuet(): Appel[] {
  const appels: Appel[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    appels.push({ url, corps: typeof init?.body === 'string' ? init.body : '' });
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
    });
  });
  return appels;
}

/** The answer's head arrives at once (status 200), its body starts, then stops. */
function filEntame(): Appel[] {
  const appels: Appel[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    appels.push({ url, corps: typeof init?.body === 'string' ? init.body : '' });
    const corps = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"ok":true,"orderId":"ord-'));
        init?.signal?.addEventListener('abort', () => c.error(new DOMException('The operation was aborted.', 'AbortError')));
      },
    });
    return Promise.resolve(new Response(corps, { status: 200, headers: { 'Content-Type': 'application/json' } }));
  });
  return appels;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function suivre<T>(p: Promise<T>): () => T | 'en attente' {
  let fini: T | 'en attente' = 'en attente';
  void p.then((v) => { fini = v; });
  return () => fini;
}

/** Still waiting one millisecond before `limite`, ended with `attendu` at it. */
async function finitA<T>(p: Promise<T>, limite: number, attendu: unknown): Promise<void> {
  const lu = suivre(p);
  await vi.advanceTimersByTimeAsync(limite - 1);
  expect(lu()).toBe('en attente');
  await vi.advanceTimersByTimeAsync(1);
  expect(lu()).toEqual(attendu);
}

const BASE = 'http://svc/api';
const CONTACT = { phone: '70 00 00 01', quartier: 'Gounghin', repere: 'Près de la pharmacie' };
const INTENT = {
  slug: 'aicha-4821', pid: 'p1', paymentMode: 'FULL_PREPAY', zoneTo: 'Gounghin', attributionResellerId: 'rs-0001',
} as never;
const PERDU = { status: 'unreachable' };

describe('nothing answers: every send she waits on ends at its limit', () => {
  it('the hold of her price ends at the order reads\u2019 limit', async () => {
    vi.useFakeTimers();
    const appels = filMuet();
    await finitA(httpQuotePort(BASE).reserve('quote-1', 'cmd-1', 'holder-1'), LECTURE_COMMANDE_TIMEOUT_MS, PERDU);
    expect(appels.map((a) => a.url)).toEqual([`${BASE}/checkout/quote/quote-1/reserve`]);
  });

  it('her order ends at the limit plus one millisecond per byte sent', async () => {
    vi.useFakeTimers();
    const appels = filMuet();
    const lu = suivre(httpQuotePort(BASE).order('quote-1', 'cmd-1', 'holder-1', CONTACT));
    await vi.advanceTimersByTimeAsync(0);
    expect(appels).toHaveLength(1);
    const limite = borneEnvoi(appels[0]!.corps);
    expect(limite).toBe(LECTURE_COMMANDE_TIMEOUT_MS + appels[0]!.corps.length);
    await vi.advanceTimersByTimeAsync(limite - 1);
    expect(lu()).toBe('en attente');
    await vi.advanceTimersByTimeAsync(1);
    expect(lu()).toEqual(PERDU);
  });

  it('a long voice note is not cut while it uploads: 600 000 characters wait about ten minutes more', async () => {
    vi.useFakeTimers();
    const appels = filMuet();
    const note = { ...CONTACT, audioB64: 'A'.repeat(600_000) };
    const lu = suivre(httpQuotePort(BASE).order('quote-1', 'cmd-1', 'holder-1', note));
    await vi.advanceTimersByTimeAsync(LECTURE_COMMANDE_TIMEOUT_MS);
    expect(lu()).toBe('en attente');
    const limite = borneEnvoi(appels[0]!.corps);
    expect(limite).toBeGreaterThan(LECTURE_COMMANDE_TIMEOUT_MS + 600_000);
    await vi.advanceTimersByTimeAsync(limite - LECTURE_COMMANDE_TIMEOUT_MS - 1);
    expect(lu()).toBe('en attente');
    await vi.advanceTimersByTimeAsync(1);
    expect(lu()).toEqual(PERDU);
  });

  it('her basket\u2019s payment ends at the limit plus one millisecond per byte sent', async () => {
    vi.useFakeTimers();
    const appels = filMuet();
    const lu = suivre(httpPanierPort(BASE).payer(['quote-1', 'quote-2'], 'cmd-1', 'holder-1', CONTACT));
    await vi.advanceTimersByTimeAsync(0);
    expect(appels.map((a) => a.url)).toEqual([`${BASE}/checkout/group`]);
    const limite = borneEnvoi(appels[0]!.corps);
    await vi.advanceTimersByTimeAsync(limite - 1);
    expect(lu()).toBe('en attente');
    await vi.advanceTimersByTimeAsync(1);
    expect(lu()).toEqual(PERDU);
  });

  it('the read of her basket\u2019s payment ends at the order reads\u2019 limit', async () => {
    vi.useFakeTimers();
    const appels = filMuet();
    await finitA(httpPanierPort(BASE).etat('grp-1', 'ref-1'), LECTURE_COMMANDE_TIMEOUT_MS, PERDU);
    expect(appels.map((a) => a.url)).toEqual([`${BASE}/checkout/group/grp-1`]);
  });

  it('her door code ends at the order reads\u2019 limit', async () => {
    vi.useFakeTimers();
    const appels = filMuet();
    await finitA(httpQuotePort(BASE).remise('ord-1', 'ref-1'), LECTURE_COMMANDE_TIMEOUT_MS, PERDU);
    expect(appels.map((a) => a.url)).toEqual([`${BASE}/checkout/order/ord-1/remise`]);
  });
});

describe('the answer starts, then stops: the clock runs until the whole answer is read', () => {
  const C = LECTURE_COMMANDE_TIMEOUT_MS;
  const cas: [string, () => Promise<unknown>, number | ((corps: string) => number), unknown][] = [
    ['her price', () => httpQuotePort(BASE).request(INTENT, 'rk-entame-0001-xxxxxxx'), C, PERDU],
    ['the hold of her price', () => httpQuotePort(BASE).reserve('quote-1', 'cmd-1', 'holder-1'), C, PERDU],
    ['her order', () => httpQuotePort(BASE).order('quote-1', 'cmd-1', 'holder-1', CONTACT), borneEnvoi, PERDU],
    ['her payment at the door', () => httpQuotePort(BASE).doorCharge('ord-1', 'cmd-1', 'holder-1'), C, PERDU],
    ['the read of her order', () => httpQuotePort(BASE).orderState('ord-1', 'ref-1'), C, PERDU],
    ['her door code', () => httpQuotePort(BASE).remise('ord-1', 'ref-1'), C, PERDU],
    ['her basket\u2019s price', () => httpPanierPort(BASE).prix(['quote-1', 'quote-2']), C, PERDU],
    ['her basket\u2019s payment', () => httpPanierPort(BASE).payer(['quote-1'], 'cmd-1', 'holder-1', CONTACT), borneEnvoi, PERDU],
    ['her package door', () => httpPanierPort(BASE).porte('grp-1', 'pkg-1', ['ord-1'], 'cmd-1', 'holder-1'), C, PERDU],
    ['the read of her basket\u2019s payment', () => httpPanierPort(BASE).etat('grp-1', 'ref-1'), C, PERDU],
    ['a gift\u2019s tracking', () => httpSuiviCadeau(BASE)('ord-1'), C, PERDU],
    ['her profile', () => httpComptePort(BASE).lireProfil('sess-1'), LECTURE_PROFIL_TIMEOUT_MS, { kind: 'hors_ligne' }],
    ['her account\u2019s orders', () => httpComptePort(BASE).commandes('sess-1'), LECTURE_PROFIL_TIMEOUT_MS, { kind: 'hors_ligne' }],
    ['her account\u2019s basket and favourites', () => httpComptePort(BASE).articles('sess-1'), LECTURE_PROFIL_TIMEOUT_MS, { kind: 'hors_ligne' }],
  ];
  for (const [nom, appel, borne, attendu] of cas) {
    it(`${nom}: a stalled answer ends at the limit`, async () => {
      vi.useFakeTimers();
      const appels = filEntame();
      const lu = suivre(appel());
      await vi.advanceTimersByTimeAsync(0);
      expect(appels).toHaveLength(1);
      const limite = typeof borne === 'number' ? borne : borne(appels[0]!.corps);
      await vi.advanceTimersByTimeAsync(limite - 1);
      expect(lu()).toBe('en attente');
      await vi.advanceTimersByTimeAsync(1);
      expect(lu()).toEqual(attendu);
    });
  }

  it('a slow answer that arrives whole before the limit is read, not thrown away', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      const corps = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode('{"orderId":"ord-1","state":"payment_pending",'));
          init?.signal?.addEventListener('abort', () => c.error(new DOMException('The operation was aborted.', 'AbortError')));
          setTimeout(() => {
            c.enqueue(new TextEncoder().encode('"amountPaidAtCheckout":12500,"amountDueAtDelivery":0}'));
            c.close();
          }, LECTURE_COMMANDE_TIMEOUT_MS - 1);
        },
      });
      return Promise.resolve(new Response(corps, { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });
    const lu = suivre(httpQuotePort(BASE).orderState('ord-1', 'ref-1'));
    await vi.advanceTimersByTimeAsync(LECTURE_COMMANDE_TIMEOUT_MS + 5);
    expect(lu()).toMatchObject({ status: 'order', order: { orderId: 'ord-1', state: 'payment_pending', amountPaidAtCheckout: 12500 } });
  });
});
