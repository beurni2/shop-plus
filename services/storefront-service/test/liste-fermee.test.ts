import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WishlistDO } from '../worker/wishlist-do';

/**
 * LISTE-FERMEE-1 — a closed gift list and her voice note: who is asked, in
 * which order, and what is kept while it waits.
 *
 * The end-to-end world (note-vocale-effacee, world C) drives closing, the
 * orders and the real media Worker. Here, the answers no real order or media
 * gives on demand: an order that does not answer, a refusal by name, more
 * orders than one wake asks. The list object itself runs over an in-memory
 * storage, with the orders and media as the only stand-ins — the platform's
 * boundaries, never the object's code.
 */

const NOTE = 'note-vocale-a-effacer';
const LISTE = 'liste-record';
const PRISE = 'note-prise:';
const REF = 'media/00000000-0000-4000-8000-000000000001';
const CLE = 'e'.repeat(32);
const MAINTENANT = Date.parse('2026-12-24T10:00:00.000Z');
const MINUTE = 60_000;
const JOUR = 86_400_000;
const ordre = (n: number): string => `ord-quote-00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

interface Monde {
  /** What an order answers when asked « do you still hold it? ». */
  readonly tient?: (orderId: string) => Response | Promise<Response>;
  readonly media?: () => Response | Promise<Response>;
  readonly sansLien?: boolean;
  readonly sansOrdres?: boolean;
}

function liste(rangs: [string, unknown][], o: Monde = {}) {
  const lignes = new Map<string, unknown>(rangs);
  let alarme: number | null = null;
  const storage = {
    get: async (k: string) => structuredClone(lignes.get(k)),
    put: async (k: string | Record<string, unknown>, v?: unknown) => {
      for (const [cle, valeur] of typeof k === 'string' ? [[k, v] as const] : Object.entries(k)) lignes.set(cle, structuredClone(valeur));
    },
    delete: async (k: string) => lignes.delete(k),
    deleteAll: async () => lignes.clear(),
    list: async ({ prefix, limit }: { prefix: string; limit?: number }) =>
      new Map([...lignes].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, limit)),
    setAlarm: async (t: number) => void (alarme = t),
    deleteAlarm: async () => void (alarme = null),
    transaction: async (f: (t: unknown) => Promise<void>) => f(storage),
  };
  const demandes: string[] = [];
  const appelsMedia: string[] = [];
  const env = {
    ...(o.sansLien === true ? {} : { MEDIA_EFFACEMENT: {
      fetch: async (r: Request) => {
        appelsMedia.push(`${r.method} ${new URL(r.url).pathname} ${await r.text()}`);
        return o.media?.() ?? Response.json({ status: 'efface', ref: REF });
      },
    } }),
    ...(o.sansOrdres === true ? {} : { ORDER: {
      idFromName: (n: string) => n,
      get: (id: string) => ({
        fetch: async (r: Request) => {
          demandes.push(id);
          expect([r.method, new URL(r.url).pathname, await r.text()]).toEqual(['POST', '/entry/note-tenue', JSON.stringify({ ref: REF })]);
          return o.tient?.(id) ?? Response.json({ ok: true, tient: false });
        },
      }),
    } }),
  };
  const objet = new WishlistDO({ storage } as never, env as never);
  return { objet, reveil: () => objet.alarm(), demandes, appelsMedia, magasin: () => Object.fromEntries(lignes), alarme: () => alarme };
}
const fermee = (n: number, attempts = 0): [string, unknown][] => [
  [NOTE, { attempts, ref: REF }],
  ...Array.from({ length: n }, (_, i): [string, unknown] => [`${PRISE}${ordre(i + 1)}`, true]),
];

const ecrites: Record<string, unknown>[] = [];
beforeEach(() => {
  ecrites.length = 0;
  vi.spyOn(console, 'log').mockImplementation((m: unknown) => void ecrites.push(JSON.parse(String(m)) as Record<string, unknown>));
  vi.spyOn(Date, 'now').mockReturnValue(MAINTENANT);
});
afterEach(() => vi.restoreAllMocks());
const ligne = (level: string, attempts: number, panne: Record<string, unknown>) => ({
  ts: expect.any(String), level, correlation_id: expect.any(String), service: 'storefront-service',
  msg: 'outbox_undelivered', outbox: NOTE, attempts, ...panne,
});

describe('a closed list asks its orders before media, every time', () => {
  it('no order holds it: each is asked, media erases it, and the object is empty', async () => {
    const l = liste(fermee(2));
    await l.reveil();
    expect(l.demandes).toEqual([ordre(1), ordre(2)]);
    expect(l.appelsMedia).toEqual([`POST /audio/efface ${JSON.stringify({ ref: REF })}`]);
    expect([l.magasin(), l.alarme()]).toEqual([{}, null]);
    expect(ecrites).toEqual([]);
  });

  it('one still holds it: media is not called, nothing is counted, and the orders are asked again the next day', async () => {
    const l = liste(fermee(2), { tient: (id) => Response.json({ ok: true, tient: id === ordre(2) }) });
    await l.reveil();
    expect(l.appelsMedia).toEqual([]);
    expect(l.magasin(), 'the order that let it go is not asked again').toEqual({ [NOTE]: { attempts: 0, ref: REF }, [`${PRISE}${ordre(2)}`]: true });
    expect(l.alarme()).toBe(MAINTENANT + JOUR);
    expect(ecrites).toEqual([]);
  });

  it.each([
    ['answers 500', () => new Response(null, { status: 500 }), { status: 500 }],
    ['answers 200 with no yes or no', () => Response.json({ ok: true }), { status: 200 }],
    ['cannot be reached', () => Promise.reject(new Error('down')), { reason: 'no_answer' }],
  ])('an order that %s: media is not called, it waits, said once, and is tried again on the shared backoff', async (_cas, tient, panne) => {
    const l = liste(fermee(1, 2), { tient });
    await l.reveil();
    expect(l.appelsMedia).toEqual([]);
    expect(l.magasin()).toEqual({ [NOTE]: { attempts: 3, ref: REF }, [`${PRISE}${ordre(1)}`]: true });
    expect(l.alarme()).toBe(MAINTENANT + 8 * MINUTE);
    expect(ecrites).toEqual([ligne('warn', 3, panne)]);
  });

  it.each([['the link to media', { sansLien: true }], ['the orders', { sansOrdres: true }]])('%s not configured: nobody is asked, it waits, said by name', async (_cas, monde) => {
    const l = liste(fermee(1), monde);
    await l.reveil();
    expect([l.demandes, l.appelsMedia]).toEqual([[], []]);
    expect(l.magasin()).toEqual({ [NOTE]: { attempts: 1, ref: REF }, [`${PRISE}${ordre(1)}`]: true });
    expect(l.alarme()).toBe(MAINTENANT + 2 * MINUTE);
    expect(ecrites).toEqual([ligne('error', 1, { reason: 'not_configured' })]);
  });

  it('more orders than one wake asks: the rest a minute later, and media only once all have answered no', async () => {
    const l = liste(fermee(53));
    await l.reveil();
    expect([l.demandes.length, l.appelsMedia.length, l.alarme()]).toEqual([50, 0, MAINTENANT + MINUTE]);
    await l.reveil();
    expect([l.demandes.length, l.appelsMedia.length]).toEqual([53, 1]);
    expect(new Set(l.demandes).size).toBe(53);
    expect([l.magasin(), l.alarme()]).toEqual([{}, null]);
  });
});

describe('what media answers', () => {
  it.each([
    ['409 and its reason', () => Response.json({ reason: 'not_audio' }, { status: 409 }), 'not_audio'],
    ['400 and its error', () => Response.json({ error: 'malformed' }, { status: 400 }), 'malformed'],
  ])('%s: kept with media’s own word, said once, and never asked again', async (_cas, media, refus) => {
    const l = liste(fermee(0), { media });
    await l.reveil();
    expect(l.magasin()).toEqual({ [NOTE]: { attempts: 1, ref: REF, refus } });
    expect(l.alarme()).toBeNull();
    await l.reveil();
    expect(l.appelsMedia).toHaveLength(1);
    expect(ecrites).toEqual([ligne('error', 1, { reason: 'refused' })]);
  });

  it.each([
    ['a refusal with no word in it', () => new Response(null, { status: 409 }), { status: 409 }],
    ['media down', () => new Response(null, { status: 503 }), { status: 503 }],
    ['no answer', () => Promise.reject(new Error('down')), { reason: 'no_answer' }],
  ])('%s: it waits and is tried again', async (_cas, media, panne) => {
    const l = liste(fermee(0), { media });
    await l.reveil();
    expect(l.magasin()).toEqual({ [NOTE]: { attempts: 1, ref: REF } });
    expect(l.alarme()).toBe(MAINTENANT + 2 * MINUTE);
    expect(ecrites).toEqual([ligne('warn', 1, panne)]);
  });
});

describe('the orders whose names a list keeps', () => {
  const sha256 = async (v: string): Promise<string> =>
    [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const vivante = async (audioRef?: string): Promise<[string, unknown]> => [LISTE, {
    nom: 'Mariam', slug: 'boutique-de-mariam', editCleHash: await sha256(CLE), createdAt: '2026-12-01T08:00:00.000Z',
    articles: [{ pid: 'pv-1' }, { pid: 'pv-2', offert: { orderId: ordre(9), at: '2026-12-02T08:00:00.000Z' } }],
    livraison: { telephone: '70 31 00 09', quartier: 'Secteur 12', repere: 'Pharmacie verte', zone: 'Ouagadougou', ...(audioRef !== undefined ? { audioRef } : {}) },
  }];
  const demander = async (l: ReturnType<typeof liste>, chemin: string, corps?: unknown): Promise<unknown> =>
    (await l.objet.fetch(new Request(`https://do${chemin}`, corps === undefined ? {} : { method: 'POST', body: JSON.stringify(corps) }))).json();

  it('an order reading her address is written down, once however often it reads; the price’s own read is not', async () => {
    const l = liste([await vivante(REF)]);
    await demander(l, '/entry/livraison');
    expect(Object.keys(l.magasin())).toEqual([LISTE]);
    for (let i = 0; i < 2; i += 1) expect(await demander(l, `/entry/livraison?pour=${ordre(3)}`)).toMatchObject({ ok: true, livraison: { audioRef: REF } });
    expect(Object.keys(l.magasin())).toEqual([LISTE, `${PRISE}${ordre(3)}`]);
  });

  it('a list with no voice note writes no name down, and closing it leaves nothing at all', async () => {
    const l = liste([await vivante()]);
    await demander(l, `/entry/livraison?pour=${ordre(3)}`);
    expect(Object.keys(l.magasin())).toEqual([LISTE]);
    expect(await demander(l, '/entry/delete', { editCle: CLE })).toEqual({ ok: true });
    expect([l.magasin(), l.alarme()]).toEqual([{}, null]);
  });

  it('closing keeps the ref, the names written down, and a gift known only by its mark; the first wake is a minute away', async () => {
    const l = liste([await vivante(REF)]);
    await demander(l, `/entry/livraison?pour=${ordre(3)}`);
    expect(await demander(l, '/entry/delete', { editCle: 'x'.repeat(32) }), 'a wrong key closes nothing').toEqual({ ok: false, reason: 'not_found' });
    expect(Object.keys(l.magasin())).toContain(LISTE);
    expect(await demander(l, '/entry/delete', { editCle: CLE })).toEqual({ ok: true });
    expect(l.magasin()).toEqual({ [NOTE]: { attempts: 0, ref: REF }, [`${PRISE}${ordre(3)}`]: true, [`${PRISE}${ordre(9)}`]: true });
    expect(l.alarme()).toBe(MAINTENANT + MINUTE);
  });
});
