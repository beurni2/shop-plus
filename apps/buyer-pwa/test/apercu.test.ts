import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import site from '../apercu/worker';

/**
 * ═══ APERCU-DES-LIENS-1 — WHAT A CHAT SHOWS UNDER A SHARED LINK ═══
 *
 * The function that stands in front of `/v/*` and `/s/*` on the site's host,
 * driven through its one door. The host's page here is the real 404.html; the
 * shop's public read is played by hand (the real one answers in
 * services/storefront-service/test/apercu-des-liens.e2e.test.ts).
 */

const PAGE = readFileSync(join(import.meta.dirname, '../public/404.html'), 'utf8');
const SITE = 'https://shop-plus.pages.dev';
const ICONE = `${SITE}/icons/icon-512.png`;
const MEDIA = 'https://storefront-service.example.workers.dev/media/sf-0001';
const PHOTOS = 'https://media-service.example.workers.dev/media/hero';

const WHATSAPP = 'WhatsApp/2.22.20.72 A';
const ANDROID = 'Mozilla/5.0 (Linux; Android 13; TECNO BF7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

const BOUTIQUE = {
  id: 'sf-0001', resellerId: 'rs-0001', slug: 'aicha-0001', name: 'Aïcha Mode', zone: 'Gounghin', category: 'Mode',
  tagline: 'Le beau pagne à petit prix', bio: 'Une présentation.',
  cover: { status: 'ready', url: `${MEDIA}/cover-1` }, avatar: { mode: 'photo', url: `${MEDIA}/avatar-1` },
  products: [
    { pid: 'pv-1', name: 'Bazin riche', priceFcfa: 11_500, inStock: true, assetRefs: [`${PHOTOS}/bazin.jpg`, `${PHOTOS}/bazin-2.jpg`], category: '' },
    { pid: 'pv-2', name: 'Pagne wax', priceFcfa: 6_000, inStock: false, assetRefs: [`${PHOTOS}/wax.jpg`], category: '' },
  ],
};

interface Ouverture { statut: number; corps: string; apercu: string | null; cache: string | null; demandes: Request[] }

async function ouvrir(
  lien: string,
  reponse: unknown | ((r: Request) => Promise<Response>),
  { ua = WHATSAPP, methode = 'GET', adresse = '196.28.245.7' }: { ua?: string; methode?: string; adresse?: string | null } = {},
): Promise<Ouverture> {
  const demandes: Request[] = [];
  const env = {
    ASSETS: { fetch: async () => new Response(PAGE, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } }) },
    BOUTIQUE: {
      fetch: async (r: Request) => {
        demandes.push(r);
        return typeof reponse === 'function' ? (reponse as (r: Request) => Promise<Response>)(r) : Response.json(reponse);
      },
    },
  };
  const headers: Record<string, string> = { 'user-agent': ua, ...(adresse === null ? {} : { 'cf-connecting-ip': adresse }) };
  const res = await site.fetch(new Request(`${SITE}${lien}`, { method: methode, headers }), env);
  return { statut: res.status, corps: await res.text(), apercu: res.headers.get('x-apercu'), cache: res.headers.get('cache-control'), demandes };
}

/** The card a chat draws: the page's own tags, read back as a reader would. */
function carte(html: string): Record<string, string> {
  const tete = html.slice(0, html.indexOf('</head>'));
  const lire = (s: string): string =>
    s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return Object.fromEntries([...tete.matchAll(/<meta property="og:([a-z_]+)" content="([^"]*)" \/>/g)].map((m) => [m[1]!, lire(m[2]!)]));
}

describe('a person who opens a link gets the host’s own answer, and waits for nothing', () => {
  it.each([
    ['a phone’s browser', ANDROID],
    ['a browser that opens inside a chat app', `${ANDROID} WhatsApp/2.24.1`],
    ['Facebook’s own browser', `${ANDROID} [FBAN/FB4A;FBAV/460.0.0.0]`],
    ['no name given', ''],
  ])('%s', async (_qui, ua) => {
    const r = await ouvrir('/v/aicha-0001', BOUTIQUE, { ua });
    expect(r).toEqual({ statut: 404, corps: PAGE, apercu: null, cache: null, demandes: [] });
  });

  it('a robot that does not GET, and a link that names no shop: the host answers, the shop is not asked', async () => {
    for (const [lien, methode] of [['/v/aicha-0001', 'POST'], ['/v/', 'GET'], ['/v/aicha-0001/autre', 'GET'], ['/s/a_b', 'GET']] as const) {
      const r = await ouvrir(lien, BOUTIQUE, { methode });
      expect(r, `${methode} ${lien}`).toEqual({ statut: 404, corps: PAGE, apercu: null, cache: null, demandes: [] });
    }
  });
});

describe('a chat’s robot gets the same page, with her shop in its head', () => {
  it.each([
    ['WhatsApp on Android', WHATSAPP],
    ['WhatsApp on iPhone', 'WhatsApp/2.23.10.76 I'],
    ['WhatsApp on the web', 'WhatsApp/2.2412.54 N'],
    ['Facebook, Messenger, Instagram', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'],
    ['iMessage', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0'],
    ['Telegram', 'TelegramBot (like TwitterBot)'],
    ['X', 'Twitterbot/1.0'],
  ])('%s', async (_qui, ua) => {
    const r = await ouvrir('/v/aicha-0001', BOUTIQUE, { ua });
    expect(r.statut).toBe(200);
    expect(carte(r.corps)).toEqual({
      site_name: 'Shop+', type: 'website', url: `${SITE}/v/aicha-0001`,
      title: 'Aïcha Mode', description: 'Le beau pagne à petit prix · Livraison par Séra', image: `${MEDIA}/cover-1?v=petite`,
    });
    // The page itself is untouched: a person taken for a robot still reaches the shop by its script.
    expect(r.corps.replace(/ *<meta property="og:[^\n]*\n/g, '')).toBe(PAGE);
    expect(r.cache, 'never kept: a person must never be handed this copy').toBe('no-store');
    expect(r.apercu).toBe('boutique');
  });

  it('a link in capitals names the same shop, and the shop is asked nothing but its public read', async () => {
    const r = await ouvrir('/V/AICHA-0001/?liste=SECRET-DE-LA-LISTE&affiche=qr', BOUTIQUE);
    expect(r.apercu).toBeNull(); // the host only sends `/v/*` and `/s/*` here, in small letters
    const s = await ouvrir('/v/AICHA-0001/?liste=SECRET-DE-LA-LISTE&affiche=qr', BOUTIQUE);
    expect(s.demandes).toHaveLength(1);
    const [d] = s.demandes;
    expect(d!.method).toBe('GET');
    expect(new URL(d!.url).pathname + new URL(d!.url).search, 'her list’s secret stays on the link').toBe('/s/aicha-0001');
    expect(d!.headers.get('cf-connecting-ip'), 'the ceiling counts the caller, not us').toBe('196.28.245.7');
    // The card’s address is the link itself, whole: a chat that opens it lands where the link leads.
    expect(carte(s.corps)['url']).toBe(`${SITE}/v/AICHA-0001/?liste=SECRET-DE-LA-LISTE&affiche=qr`);
  });

  it('no address on the request: the shop is still asked, with none', async () => {
    const r = await ouvrir('/v/aicha-0001', BOUTIQUE, { adresse: null });
    expect(r.demandes[0]!.headers.get('cf-connecting-ip')).toBeNull();
    expect(r.apercu).toBe('boutique');
  });
});

describe('the picture and the words, for every shop there is', () => {
  const sans = { cover: { status: 'none' }, avatar: { mode: 'monogram' } };

  it('her cover, else her portrait, else her first product photo, else Shop+’s own picture', async () => {
    const image = async (b: unknown): Promise<string | undefined> => carte((await ouvrir('/v/aicha-0001', b)).corps)['image'];
    expect(await image(BOUTIQUE)).toBe(`${MEDIA}/cover-1?v=petite`);
    expect(await image({ ...BOUTIQUE, cover: { status: 'none' } })).toBe(`${MEDIA}/avatar-1?v=petite`);
    expect(await image({ ...BOUTIQUE, ...sans })).toBe(`${PHOTOS}/bazin.jpg`);
    const [premier, second] = BOUTIQUE.products;
    expect(await image({ ...BOUTIQUE, ...sans, products: [{ ...premier, assetRefs: [] }, second] })).toBe(`${PHOTOS}/wax.jpg`);
    expect(await image({ ...BOUTIQUE, ...sans, products: [] })).toBe(ICONE);
    // A cover on its way has no address yet.
    expect(await image({ ...BOUTIQUE, cover: { status: 'uploading' } })).toBe(`${MEDIA}/avatar-1?v=petite`);
  });

  it('no slogan: the site’s own sentence; a slogan that ends on a full stop reads on cleanly', async () => {
    const phrase = async (tagline: string): Promise<string | undefined> => carte((await ouvrir('/v/aicha-0001', { ...BOUTIQUE, tagline })).corps)['description'];
    expect(await phrase('')).toBe('Les prix sont ceux de votre vendeuse. La livraison est faite par Séra.');
    expect(await phrase('Le beau pagne. ')).toBe('Le beau pagne · Livraison par Séra');
    expect(await phrase('Venez voir !')).toBe('Venez voir ! · Livraison par Séra');
  });

  it('a product link: the product, then her, then Séra; never a price, never a word on stock', async () => {
    const r = await ouvrir('/s/aicha-0001?pid=pv-2', BOUTIQUE);
    expect(new URL(r.demandes[0]!.url).search).toBe('?pid=pv-2');
    expect(r.apercu).toBe('article');
    expect(carte(r.corps)).toEqual({
      site_name: 'Shop+', type: 'website', url: `${SITE}/s/aicha-0001?pid=pv-2`,
      title: 'Pagne wax', description: 'Aïcha Mode · Livraison par Séra', image: `${PHOTOS}/wax.jpg`,
    });
    expect(r.corps).not.toMatch(/6.?000|FCFA|puis/i);
  });

  it('a product with no photo shows her shop’s picture; one she no longer sells shows her shop', async () => {
    const [premier] = BOUTIQUE.products;
    const nu = await ouvrir('/s/aicha-0001?pid=pv-1', { ...BOUTIQUE, products: [{ ...premier, assetRefs: [] }] });
    expect(carte(nu.corps)).toMatchObject({ title: 'Bazin riche', image: `${MEDIA}/cover-1?v=petite` });
    const parti = await ouvrir('/s/aicha-0001?pid=pv-9', BOUTIQUE);
    expect(parti.apercu).toBe('boutique');
    expect(carte(parti.corps)).toMatchObject({ title: 'Aïcha Mode', image: `${MEDIA}/cover-1?v=petite` });
  });

  it('a product id is asked as one id, whatever it holds, and only on a product link', async () => {
    const r = await ouvrir('/s/aicha-0001?pid=pv%261%3D2%23x&panier=a,b', BOUTIQUE);
    expect(new URL(r.demandes[0]!.url).searchParams.get('pid')).toBe('pv&1=2#x');
    expect([...new URL(r.demandes[0]!.url).searchParams.keys()]).toEqual(['pid']);
    const v = await ouvrir('/v/aicha-0001?pid=pv-2', BOUTIQUE);
    expect(new URL(v.demandes[0]!.url).search).toBe('');
    expect(carte(v.corps)['title']).toBe('Aïcha Mode');
  });

  it('a shop that is closed or resting: her name, and nothing the card would still say when she is back', async () => {
    for (const etat of [{ horsLigne: true }, { enPause: true }]) {
      const r = await ouvrir('/v/aicha-0001', { service: 'storefront-service', ...etat, name: 'Aïcha Mode', slug: 'aicha-0001' });
      expect(r.statut).toBe(200);
      expect(carte(r.corps)).toMatchObject({ title: 'Aïcha Mode', description: 'Ouvrez le lien de votre vendeuse', image: ICONE });
      expect(r.corps).not.toMatch(/pause|ferm|hors ligne/i);
    }
  });

  it('a field of another shape than expected leaves its place empty, never the page', async () => {
    const r = await ouvrir('/v/aicha-0001', { name: 'Aïcha Mode', tagline: 3, cover: 'x', avatar: null, products: [null, 'x', { pid: 'pv-1', name: null, assetRefs: 'x' }, { assetRefs: [4] }] });
    expect(carte(r.corps)).toMatchObject({ title: 'Aïcha Mode', description: 'Les prix sont ceux de votre vendeuse. La livraison est faite par Séra.', image: ICONE });
    expect((await ouvrir('/s/aicha-0001?pid=pv-1', { name: 'Aïcha Mode', products: [{ pid: 'pv-1', name: null }] })).apercu).toBe('boutique');
  });

  it('a name can never step out of its tag, nor rewrite the page', async () => {
    const pire = `"><script>alert(1)</script> $& $' $\` L'atelier & Cie &quot;`;
    const r = await ouvrir('/s/aicha-0001?pid=pv-1', {
      ...BOUTIQUE, name: pire, products: [{ ...BOUTIQUE.products[0], name: pire, assetRefs: [`${PHOTOS}/"><img src=x onerror=1>.jpg`] }],
    });
    expect(r.corps).not.toContain('<script>alert');
    expect(r.corps).not.toContain('<img');
    expect(carte(r.corps)).toMatchObject({ title: pire, description: `${pire} · Livraison par Séra` });
    expect(r.corps.replace(/ *<meta property="og:[^\n]*\n/g, '')).toBe(PAGE);
  });
});

describe('when the shop cannot be named', () => {
  it('no such shop: the host’s own answer, as today, and the header that says the shop’s service was reached', async () => {
    const r = await ouvrir('/v/adresse-inconnue-du-controle', async () => Response.json({ service: 'storefront-service', error: 'not_found' }, { status: 404 }));
    expect(r).toMatchObject({ statut: 404, corps: PAGE, apercu: 'inconnue' });
  });

  it.each([
    ['it cannot be reached', async () => { throw new Error('réseau'); }],
    ['it answers an error', async () => Response.json({ error: 'internal' }, { status: 500 })],
    ['it has had too many asks', async () => Response.json({ error: 'too_many_requests' }, { status: 429 })],
    ['its answer is not readable', async () => new Response('<html>', { status: 200 })],
    ['its answer names no shop', async () => Response.json({ service: 'storefront-service' })],
    ['its answer is no object', async () => Response.json(null)],
    ['its answer is a list', async () => Response.json([{ name: 'Aïcha Mode' }])],
    ['its name is no text', async () => Response.json({ name: 7, products: 'none' })],
  ])('%s: Shop+’s own card, never an error and never a wrong name', async (_quand, reponse) => {
    const r = await ouvrir('/s/aicha-0001?pid=pv-1', reponse);
    expect(r.statut).toBe(200);
    expect(r.apercu).toBe('muette');
    expect(carte(r.corps)).toEqual({
      site_name: 'Shop+', type: 'website', url: `${SITE}/s/aicha-0001?pid=pv-1`,
      title: 'Shop+', description: 'Ouvrez le lien de votre vendeuse', image: ICONE,
    });
  });
});
