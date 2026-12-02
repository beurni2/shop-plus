import { describe, expect, it } from 'vitest';
import type { CreateStorefrontCommand } from '@platform/contracts';
import { decideCreate, decideSetMedia, decideSetVoiceNote } from '../src/storefront-core.js';
import { toStorefrontView } from '../src/customer-projection.js';
import { R2MediaStore, type R2BucketLike } from '../src/media/media-store.js';
import { mediaKey } from '../src/media/service.js';

/**
 * ═══ A MEDIA ADDRESS ON HER SHOP IS ONE THIS SERVICE MINTED ═══
 *
 * The rule, at its three places: the one predicate, the two decisions that
 * write a cover, an avatar or a voice note, and the buyer projection that
 * reads them. « This service's own » is exactly what the upload road builds:
 * the R2 store's `${MEDIA_PUBLIC_BASE}/media/${encodeURI(key)}`, the key
 * `storefronts/{shop}/{kind}/{one segment}` — so the predicate is proven
 * against a URL the real store mints, never a hand-typed copy of its shape.
 */

const BASE = 'https://storefront-service.example.workers.dev';
const SHOP = 'sf-0042';
const AUTRE = 'sf-0043';
const T = '2026-12-02T09:00:00.000Z';

const COMMANDE: CreateStorefrontCommand = {
  commandId: 'cmd-mp-unit', id: SHOP, resellerId: 'rs-0042', shortCode: 'MP-0042',
  name: 'Boutique de Aïcha', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-mp-unit', at: T,
};
const entree = () => decideCreate(undefined, COMMANDE).next!;

/** The address the REAL upload road would store for this shop and kind. */
async function minted(shop: string, kind: 'cover' | 'avatar' | 'voice', type: string, pid?: string): Promise<string> {
  const bucket: R2BucketLike = { put: async () => undefined, get: async () => null };
  const store = new R2MediaStore(bucket, BASE);
  return (await store.put(mediaKey(shop, kind, crypto.randomUUID(), type, pid), new Uint8Array([1]), type)).url;
}

type Predicat = (url: string, mediaBase: string | undefined, storefrontId: string, kind: 'cover' | 'avatar' | 'voice') => boolean;
async function predicat(): Promise<Predicat> {
  const core = (await import('../src/storefront-core.js')) as Record<string, unknown>;
  const f = core['isOwnMediaUrl'];
  if (typeof f !== 'function') throw new Error('storefront-core exports no isOwnMediaUrl');
  return f as Predicat;
}

describe('the one rule: an address this service minted for this shop and this kind', () => {
  it('takes every address the real upload road mints — cover, avatar, and a voice note with its pid', async () => {
    const estPropre = await predicat();
    expect(estPropre(await minted(SHOP, 'cover', 'image/png'), BASE, SHOP, 'cover')).toBe(true);
    expect(estPropre(await minted(SHOP, 'avatar', 'image/jpeg'), BASE, SHOP, 'avatar')).toBe(true);
    expect(estPropre(await minted(SHOP, 'voice', 'audio/ogg', 'pv-bazin'), BASE, SHOP, 'voice')).toBe(true);
  });

  it('refuses another host, another shop, another kind, another route, a nested path, and any address when no base is set', async () => {
    const estPropre = await predicat();
    const cover = await minted(SHOP, 'cover', 'image/png');
    const leaf = cover.slice(cover.lastIndexOf('/') + 1);
    const refuses: [string, string | undefined, string, 'cover' | 'avatar' | 'voice', string][] = [
      [`https://ailleurs.example/media/storefronts/${SHOP}/cover/${leaf}`, BASE, SHOP, 'cover', 'another host'],
      [`${BASE}.ailleurs.example/media/storefronts/${SHOP}/cover/${leaf}`, BASE, SHOP, 'cover', 'a host that only starts like ours'],
      [await minted(AUTRE, 'cover', 'image/png'), BASE, SHOP, 'cover', 'another shop'],
      [cover, BASE, SHOP, 'avatar', 'another kind'],
      [cover, BASE, SHOP, 'voice', 'a photo for a note'],
      [`${BASE}/pixel/storefronts/${SHOP}/cover/${leaf}`, BASE, SHOP, 'cover', 'not the media route'],
      [`${BASE}/media/storefronts/${SHOP}/cover/x/${leaf}`, BASE, SHOP, 'cover', 'two segments'],
      [`${BASE}/media/storefronts/${SHOP}/cover/..`, BASE, SHOP, 'cover', 'a dot segment'],
      [`${BASE}/media/storefronts/${SHOP}/cover/`, BASE, SHOP, 'cover', 'no leaf'],
      [`${cover}?suivi=1`, BASE, SHOP, 'cover', 'a query'],
      [`${cover}#x`, BASE, SHOP, 'cover', 'a fragment'],
      [cover, undefined, SHOP, 'cover', 'no base set'],
      [cover, '', SHOP, 'cover', 'an empty base'],
      [`/media/storefronts/${SHOP}/cover/${leaf}`, '', SHOP, 'cover', 'relative, empty base'],
    ];
    for (const [url, base, shop, kind, pourquoi] of refuses) expect(estPropre(url, base, shop, kind), pourquoi).toBe(false);
  });
});

describe('the decisions store only this service\'s own address', () => {
  it('decideSetMedia: a cover or avatar from elsewhere is refused by name and nothing is stored; its own key lands', async () => {
    for (const kind of ['cover', 'avatar'] as const) {
      const r = decideSetMedia(entree(), kind, `https://ailleurs.example/${kind}.jpg`, T, BASE);
      expect(r.decision, kind).toEqual({ status: 'refused', reason: 'url_not_own' });
      expect(r.next, kind).toBeUndefined();
      const autre = decideSetMedia(entree(), kind, await minted(AUTRE, kind, 'image/png'), T, BASE);
      expect(autre.decision.status, `${kind} of another shop`).toBe('refused');
      const propre = await minted(SHOP, kind, 'image/png');
      expect(decideSetMedia(entree(), kind, propre, T, BASE).decision.status, kind).toBe('set');
    }
  });

  it('decideSetVoiceNote: a note from elsewhere is refused by name and nothing is stored; its own key lands', async () => {
    const r = decideSetVoiceNote(entree(), 'pv-bazin', 'https://ailleurs.example/n.ogg', 4_000, T, BASE);
    expect(r.decision).toEqual({ status: 'refused', reason: 'url_not_own' });
    expect(r.next).toBeUndefined();
    const photo = decideSetVoiceNote(entree(), 'pv-bazin', await minted(SHOP, 'cover', 'image/png'), 4_000, T, BASE);
    expect(photo.decision.status, 'a photo key is not a note').toBe('refused');
    const propre = await minted(SHOP, 'voice', 'audio/ogg', 'pv-bazin');
    const ok = decideSetVoiceNote(entree(), 'pv-bazin', propre, 4_000, T, BASE);
    expect(ok.decision.status).toBe('set');
    expect(ok.next?.storefront.productNotes['pv-bazin']?.url).toBe(propre);
  });

  it('control · a relative address keeps its own refusal on both decisions', () => {
    expect(decideSetMedia(entree(), 'cover', `/media/storefronts/${SHOP}/cover/a.png`, T, BASE).decision).toEqual({ status: 'refused', reason: 'url_not_absolute' });
    expect(decideSetVoiceNote(entree(), 'p', `/media/storefronts/${SHOP}/voice/a.ogg`, 1, T, BASE).decision).toEqual({ status: 'refused', reason: 'url_not_absolute' });
  });
});

describe('the buyer projection serves only this service\'s own address', () => {
  /** A shop as it may sit in storage: addresses written before this rule, never re-checked. */
  const stockee = (cover: string, avatar: string, notes: Record<string, string>) => {
    const sf = entree().storefront;
    return {
      ...sf,
      cover: { status: 'live' as const, url: cover },
      avatar: { mode: 'photo' as const, url: avatar },
      productNotes: Object.fromEntries(Object.entries(notes).map(([pid, url]) => [pid, { status: 'ready' as const, url, durationMs: 3_000 }])),
    };
  };

  it('a stored foreign cover, avatar or note is not served: the designed no-photo state, and the note is dropped', () => {
    const vue = toStorefrontView(stockee('https://ailleurs.example/c.jpg', 'https://ailleurs.example/a.jpg', { 'pv-1': 'https://ailleurs.example/n.ogg' }), BASE);
    expect(vue.cover).toEqual({ status: 'none' });
    expect(vue.avatar).toEqual({ mode: 'monogram' });
    expect(vue.productNotes).toEqual({});
  });

  it('its own addresses are served as stored, beside a foreign note that is dropped', async () => {
    const [c, a, n] = [await minted(SHOP, 'cover', 'image/png'), await minted(SHOP, 'avatar', 'image/png'), await minted(SHOP, 'voice', 'audio/ogg', 'pv-1')];
    const vue = toStorefrontView(stockee(c, a, { 'pv-1': n, 'pv-2': 'https://ailleurs.example/n.ogg' }), BASE);
    expect(vue.cover).toEqual({ status: 'live', url: c });
    expect(vue.avatar).toEqual({ mode: 'photo', url: a });
    expect(vue.productNotes).toEqual({ 'pv-1': { url: n, durationMs: 3_000 } });
  });

  it('with no base set, no address is anyone\'s own: none is served', async () => {
    const vue = toStorefrontView(stockee(await minted(SHOP, 'cover', 'image/png'), await minted(SHOP, 'avatar', 'image/png'), { 'pv-1': await minted(SHOP, 'voice', 'audio/ogg', 'pv-1') }));
    expect(vue.cover).toEqual({ status: 'none' });
    expect(vue.avatar).toEqual({ mode: 'monogram' });
    expect(vue.productNotes).toEqual({});
  });
});
