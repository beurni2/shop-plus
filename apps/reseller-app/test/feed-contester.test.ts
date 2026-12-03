import { afterEach, describe, expect, it } from 'vitest';
import { HttpResellerFeed } from '../src/sales/feed-service';

/**
 * ECRANS-REVENDEUSE-1 — what her contest port reads from each answer of
 * `POST /reseller/ventes/{orderId}/contester`. The bodies are the real
 * Worker's, byte for byte (`services/storefront-service/test/ecrans-revendeuse.e2e`
 * asks the Worker for each): her words already on the order are on record —
 * the same outcome as a first send that was answered — and every other named
 * refusal keeps its meaning.
 */

const fil = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fil;
});

function repond(status: number, corps: unknown): void {
  globalThis.fetch = (async () =>
    new Response(typeof corps === 'string' ? corps : JSON.stringify(corps), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;
}

const port = (): HttpResellerFeed => new HttpResellerFeed('https://shop.test');
const envoyer = () => port().contester('SPS-AAAA-BBBB-CCCC-DDDD', 'ord-1', 'Ma voisine.');

describe('ECRANS-REVENDEUSE-1 — the contest port, answer by answer', () => {
  it('her appeal already on the order (409 already_contested) is on record: the port says ok', async () => {
    repond(409, { ok: false, reason: 'already_contested' });
    expect(await envoyer()).toEqual({ ok: true });
  });

  it('a first send answered 200 is ok, as before', async () => {
    repond(200, { ok: true });
    expect(await envoyer()).toEqual({ ok: true });
  });

  it('every other named refusal keeps its meaning: refused', async () => {
    for (const [status, corps] of [
      [409, { ok: false, reason: 'nothing_to_contest' }],
      [409, { ok: false, reason: 'already_resolved' }],
      [400, { ok: false, reason: 'bad_field', field: 'texte' }],
      [404, { ok: false, reason: 'not_yours' }],
      [404, { ok: false, reason: 'unknown_order' }],
    ] as const) {
      repond(status, corps);
      expect(await envoyer(), `${status} ${JSON.stringify(corps)}`).toEqual({ ok: false, reason: 'refused' });
    }
  });

  it('a 409 whose body cannot be read is a refusal, never an appeal on record', async () => {
    repond(409, 'not json');
    expect(await envoyer()).toEqual({ ok: false, reason: 'refused' });
    repond(409, { ok: false });
    expect(await envoyer()).toEqual({ ok: false, reason: 'refused' });
    repond(409, { ok: true, reason: 'already_contested_later' });
    expect(await envoyer()).toEqual({ ok: false, reason: 'refused' });
  });

  it('401 stays unauthorized; a 5xx, a 403 and a dead network stay unreachable', async () => {
    repond(401, { ok: false });
    expect(await envoyer()).toEqual({ ok: false, reason: 'unauthorized' });
    repond(503, { ok: false });
    expect(await envoyer()).toEqual({ ok: false, reason: 'unreachable' });
    repond(403, { ok: false, reason: 'access_paused' });
    expect(await envoyer()).toEqual({ ok: false, reason: 'unreachable' });
    globalThis.fetch = (async () => {
      throw new TypeError('Network request failed');
    }) as typeof fetch;
    expect(await envoyer()).toEqual({ ok: false, reason: 'unreachable' });
  });
});
