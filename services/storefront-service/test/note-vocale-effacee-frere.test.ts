import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrderDO } from '../worker/order-do';

/**
 * NOTE-VOCALE-EFFACEE-1 — another article of her payment that does not answer
 * « do you still hold it? »: media is never called, the row waits, and its line
 * says why, in one exact form for each way of not answering.
 *
 * The real runtime gives one of them in the e2e world (a sibling whose record
 * cannot be read: the call is rejected, « no answer »). A sibling that answers
 * 500 cannot be made there without replacing app code, so it is driven here:
 * the order object itself, over an in-memory storage, with the namespace and
 * the media link as the only stand-ins — the platform's boundaries, never the
 * object's code.
 */

const NOTE = 'note-vocale-a-effacer';
const ORIGINE = 'order-origin';
const REF = 'media/00000000-0000-4000-8000-000000000001';
/** Ids of the real shape: the log names only those. */
const A = 'ord-quote-00000000-0000-4000-8000-00000000000a';
const B = 'ord-quote-00000000-0000-4000-8000-00000000000b';

function objet(
  frere: () => Promise<Response>,
  o: { media?: () => Response; seul?: boolean; sansOrdres?: boolean } = {},
) {
  const lignes = new Map<string, unknown>([
    [NOTE, { status: 'pending', attempts: 0, ref: REF }],
    [ORIGINE, {
      orderId: A,
      ...(o.seul === true ? {} : {
        groupe: { groupId: 'grp-1', correlationId: 'corr-grp-1', providerKey: 'cle-1', parts: [{ orderId: A, amount: 1 }, { orderId: B, amount: 1 }] },
      }),
    }],
  ]);
  const storage = {
    get: async (k: string) => structuredClone(lignes.get(k)),
    put: async (k: string, v: unknown) => {
      lignes.set(k, structuredClone(v));
    },
  };
  const appelsMedia: string[] = [];
  const demandes: { id: string; url: string; corps: string }[] = [];
  const env = {
    MEDIA_EFFACEMENT: {
      fetch: async (r: Request) => {
        appelsMedia.push(`${r.method} ${new URL(r.url).pathname} ${await r.text()}`);
        return o.media?.() ?? Response.json({ status: 'efface', ref: REF });
      },
    },
    ...(o.sansOrdres === true ? {} : { ORDER: {
      idFromName: (n: string) => n,
      get: (id: string) => ({
        fetch: async (r: Request) => {
          demandes.push({ id, url: r.url, corps: await r.text() });
          return frere();
        },
      }),
    } }),
  };
  const objetDO = new OrderDO({ storage } as never, env as never) as unknown as { flushNoteVocaleOutbox(): Promise<number> };
  return { essai: () => objetDO.flushNoteVocaleOutbox(), lignes, appelsMedia, demandes };
}

const ecrites: unknown[] = [];
function capter(): void {
  ecrites.length = 0;
  vi.spyOn(console, 'log').mockImplementation((m: unknown) => {
    ecrites.push(JSON.parse(String(m)));
  });
}
afterEach(() => vi.restoreAllMocks());

const ligne = (panne: Record<string, unknown>) => ({
  ts: expect.any(String), level: 'warn', correlation_id: `corr-${A}`, service: 'storefront-service',
  msg: 'outbox_undelivered', outbox: NOTE, orderId: A, attempts: 1, ...panne,
});

describe('a sibling that does not answer never lets media be called', () => {
  it('it answers 500: the row waits, media is not called, one warn line with the status', async () => {
    capter();
    const o = objet(async () => Response.json({ ok: false }, { status: 500 }));
    expect(await o.essai()).toBe(1);
    expect(o.demandes).toEqual([{ id: B, url: 'https://do/entry/note-tenue', corps: JSON.stringify({ ref: REF }) }]);
    expect(o.appelsMedia).toEqual([]);
    expect(o.lignes.get(NOTE)).toEqual({ status: 'pending', attempts: 1, ref: REF });
    expect(ecrites).toEqual([ligne({ status: 500 })]);
  });

  it('its call is rejected: the row waits, media is not called, one warn line saying no answer', async () => {
    capter();
    const o = objet(async () => {
      throw new Error('sibling unreachable');
    });
    expect(await o.essai()).toBe(1);
    expect(o.appelsMedia).toEqual([]);
    expect(o.lignes.get(NOTE)).toEqual({ status: 'pending', attempts: 1, ref: REF });
    expect(ecrites).toEqual([ligne({ reason: 'no_answer' })]);
  });

  it('control: it answers that it no longer holds it — media is called once, and its 200 marks the row erased', async () => {
    capter();
    const o = objet(async () => Response.json({ ok: true, tient: false }));
    expect(await o.essai()).toBe(0);
    expect(o.appelsMedia).toEqual([`POST /audio/efface ${JSON.stringify({ ref: REF })}`]);
    expect(o.lignes.get(NOTE)).toEqual({ status: 'efface', attempts: 1, ref: REF, effaceLe: expect.any(String) });
    expect(ecrites).toEqual([]);
  });
});

const tient = async (): Promise<Response> => Response.json({ ok: true, tient: false });

describe('its other articles unreachable, and a refusal with no word in it', () => {
  it('the Worker’s order namespace not bound: media is not called, the row waits, said as not configured', async () => {
    capter();
    const o = objet(tient, { sansOrdres: true });
    expect(await o.essai()).toBe(1);
    expect(o.appelsMedia).toEqual([]);
    expect(o.lignes.get(NOTE)).toEqual({ status: 'pending', attempts: 1, ref: REF });
    expect(ecrites).toEqual([{ ...ligne({ reason: 'not_configured' }), level: 'error' }]);
  });

  // EFFACEMENT-VOIX-1 always names its refusal (400 `error`, 409 `reason`); one without a word is no refusal by name.
  for (const [status, corps] of [[409, { error: 'rejected' }], [400, { param: 'ref' }]] as const) {
    it(`media answers ${status} with no word: no refusal is recorded, the row waits and is tried again, its line carries the status`, async () => {
      capter();
      const o = objet(tient, { seul: true, media: () => Response.json(corps, { status }) });
      expect(await o.essai()).toBe(1);
      expect(o.appelsMedia).toHaveLength(1);
      expect(o.lignes.get(NOTE)).toEqual({ status: 'pending', attempts: 1, ref: REF });
      expect(ecrites).toEqual([ligne({ status })]);
    });
  }

  it('control: media names its refusal — the row records that word, one error line', async () => {
    capter();
    const o = objet(tient, { seul: true, media: () => Response.json({ error: 'rejected', reason: 'not_audio' }, { status: 409 }) });
    expect(await o.essai()).toBe(0);
    expect(o.lignes.get(NOTE)).toEqual({ status: 'refusee', attempts: 1, ref: REF, refus: 'not_audio' });
    expect(ecrites).toEqual([{ ...ligne({ reason: 'refused' }), level: 'error' }]);
  });
});

describe('a row that has ended is never asked again, whatever wakes its order', () => {
  for (const fin of [
    { status: 'efface', attempts: 1, ref: REF, effaceLe: '2026-12-03T10:00:00.000Z' },
    { status: 'refusee', attempts: 2, ref: REF, refus: 'not_audio' },
    { status: 'au_dernier', attempts: 1, ref: REF, tenuePar: B },
  ]) {
    it(`${fin.status}: no other order and no media asked, the row as it was, no line`, async () => {
      capter();
      const o = objet(tient);
      o.lignes.set(NOTE, structuredClone(fin));
      expect(await o.essai()).toBe(0);
      expect(o.demandes).toEqual([]);
      expect(o.appelsMedia).toEqual([]);
      expect(o.lignes.get(NOTE)).toEqual(fin);
      expect(ecrites).toEqual([]);
    });
  }
});
