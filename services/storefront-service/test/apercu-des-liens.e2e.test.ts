import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleC, OPS_SECRET, seance, type Seance, boutiqueDe } from './seance';

/**
 * ═══ APERCU-DES-LIENS-1 — the card a chat draws under her link, from the
 * site's own function to the REAL storefront Worker ═══
 *
 * The buyer site is BUILT here (`vite build`, as its publish does), and the
 * function that build writes runs on the real runtime in front of the REAL
 * storefront bundle, joined the way the site's own settings file joins them
 * (its name for the service is READ from that file and matched to this
 * service's own). Her shop, her photos and her articles are made through the
 * seller app's own port and the Worker's own doors.
 *
 * BOUND: the site's own files are served by a stand-in for Cloudflare Pages
 * (a file, else 404.html with a 404), and Boutik+'s offers by the certified one
 * of `en-ligne.e2e`. Whether WhatsApp draws the card is a phone's to prove.
 */

const SITE = fileURLToPath(new URL('../../../apps/buyer-pwa/', import.meta.url));
const ADRESSE = 'https://shop-plus.pages.dev';
const WHATSAPP = 'WhatsApp/2.22.20.72 A';
const PERSONNE = 'Mozilla/5.0 (Linux; Android 13; TECNO BF7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const MEDIA_PUBLIC_BASE = 'https://storefront-service.example.workers.dev';
const PRODUCT_MEDIA_BASE = 'https://media-service.example.workers.dev';

const dist = mkdtempSync(join(tmpdir(), 'apercu-site-'));
const persist = mkdtempSync(join(tmpdir(), 'apercu-service-'));

const reglage = (toml: string, cle: string): string => {
  const v = new RegExp(`^${cle} = "([^"]+)"$`, 'm').exec(toml)?.[1];
  if (v === undefined) throw new Error(`settings file: no ${cle}`);
  return v;
};

/** Cloudflare Pages' own asset server, stood in: a file, else the site's 404.html with a 404. */
async function hote(request: Request): Promise<Response> {
  const chemin = join(dist, decodeURIComponent(new URL(request.url).pathname));
  const trouve = chemin.startsWith(`${dist}/`) && existsSync(chemin) && !chemin.endsWith('/');
  return new Response(readFileSync(trouve ? chemin : join(dist, '404.html')), {
    status: trouve ? 200 : 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

const ARTICLES = [
  { pv: 'pv-ap-1', nom: 'Bazin riche « Aïcha »', refs: ['media/hero-bazin', 'media/verticale-bazin'] },
  { pv: 'pv-ap-2', nom: 'Pagne wax', refs: [] as string[] },
];

let mf: Miniflare;
/** The site's function in front of a shop service played by hand. */
const autour = (boutique: (r: Request) => Promise<Response>): Miniflare => new Miniflare({
  modules: true,
  modulesRoot: dist,
  scriptPath: join(dist, '_worker.js'),
  compatibilityDate: reglage(readFileSync(join(SITE, 'wrangler.toml'), 'utf8'), 'compatibility_date'),
  serviceBindings: { ASSETS: hote, [reglage(readFileSync(join(SITE, 'wrangler.toml'), 'utf8'), 'binding')]: boutique },
});

beforeAll(async () => {
  execFileSync('pnpm', ['exec', 'vite', 'build', '--outDir', dist, '--emptyOutDir'], { cwd: SITE, stdio: 'pipe' });
  const site = readFileSync(join(SITE, 'wrangler.toml'), 'utf8');
  mf = new Miniflare({
    durableObjectsPersist: persist,
    workers: [
      {
        name: reglage(readFileSync('wrangler.toml', 'utf8'), 'name'),
        modules: true,
        scriptPath: 'dist/worker/worker.mjs',
        durableObjects: {
          STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
          ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
          RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
        },
        r2Buckets: ['BUCKET'],
        bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET, MEDIA_PUBLIC_BASE, PRODUCT_MEDIA_BASE },
        serviceBindings: {
          OFFER: async (request: Request) => {
            const pv = /^\/supply-projection\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1];
            const a = ARTICLES.find((x) => x.pv === pv);
            if (a === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
            return Response.json({
              version: 1, asOf: new Date().toISOString(),
              value: {
                productVersionId: a.pv, offerVersion: `ov-${a.pv}`, basePrice: 10_000, resellerCommission: 1_000, available: 9,
                productName: a.nom, assetRefs: a.refs, category: 'fashion_bags_fabrics', sellerTier: 'verified',
              },
            });
          },
        },
      },
      {
        name: reglage(site, 'name'),
        modules: true,
        modulesRoot: dist,
        scriptPath: join(dist, '_worker.js'),
        compatibilityDate: reglage(site, 'compatibility_date'),
        serviceBindings: { ASSETS: hote, [reglage(site, 'binding')]: reglage(site, 'service') },
      },
    ],
  });
}, 120_000);
afterAll(async () => {
  await mf?.dispose();
  rmSync(dist, { recursive: true, force: true });
  rmSync(persist, { recursive: true, force: true });
});

interface Ouvert { statut: number; type: string | null; apercu: string | null; corps: string; carte: Record<string, string> }

/** Open a link of the site: what the host answers, and the card its head carries. */
async function ouvrir(lien: string, ua: string, sur?: Miniflare): Promise<Ouvert> {
  const init = { headers: { 'User-Agent': ua, 'CF-Connecting-IP': '196.28.245.7' } };
  const adresse = `${ADRESSE}${lien}`;
  const res = sur !== undefined
    ? await sur.dispatchFetch(adresse, init)
    : await (await mf.getWorker('shop-plus')).fetch(adresse, init);
  const corps = await res.text();
  const lire = (s: string): string => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const tete = corps.slice(0, corps.indexOf('</head>'));
  return {
    statut: res.status, type: res.headers.get('content-type'), apercu: res.headers.get('x-apercu'), corps,
    carte: Object.fromEntries([...tete.matchAll(/<meta property="og:([a-z_]+)" content="([^"]*)" \/>/g)].map((m) => [m[1]!, lire(m[2]!)])),
  };
}

/** A PNG the service accepts, of a size and a mark of its own (the `photos-legeres.e2e` recipe). */
function png(w: number, h: number, taille: number, marque: number): Uint8Array {
  const b = new Uint8Array(taille);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 0);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  b.fill(marque, 32);
  return b;
}

/** Her shop through the seller app's own port: online, with `articles` in her window. */
async function boutique(tag: string, stem: string, name: string, articles: readonly string[]) {
  const S: Seance = await seance(mf, tag);
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const { signal: _signal, ...reste } = init ?? {};
    return (await mf.dispatchFetch(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, reste as never)) as unknown as Response;
  }) as typeof fetch;
  const { HttpStorefrontService } = await import('../../../apps/reseller-app/src/vitrine/service.js');
  const port = new HttpStorefrontService('https://sf', async () => S.session);
  const { id, shortCode, slug } = boutiqueDe(S, stem);
  const cree = await port.create({
    commandId: `c-${id}`, id, resellerId: S.accountId, shortCode, name, zone: 'Gounghin', category: 'Mode', correlationId: `corr-${id}`,
  });
  expect(cree.ok, JSON.stringify(cree)).toBe(true);
  expect((await port.publish(id, `corr-en-ligne-${id}`)).ok).toBe(true);
  for (const pv of articles) {
    const pub = await mf.dispatchFetch('http://sf/listings', {
      method: 'POST', headers: S.bearer,
      body: JSON.stringify({
        commandId: `cmd-${id}-${pv}`, listingId: `lst-${id}-${pv}`, storefrontId: id, resellerId: S.accountId,
        productVersionId: pv, offerVersion: `ov-${pv}`, markup: 1_500, correlationId: `corr-${id}`, at: new Date().toISOString(),
      }),
    });
    expect(((await pub.json()) as { status?: string }).status).toBe('published');
  }
  return { S, port, id, slug };
}

describe('APERCU-DES-LIENS-1 — a chat reads her link on the site, and the REAL shop answers', () => {
  it('the host is told to run the function in front of the two shop links, and of nothing else', () => {
    expect(JSON.parse(readFileSync(join(dist, '_routes.json'), 'utf8'))).toEqual({ version: 1, include: ['/v/*', '/s/*'], exclude: [] });
  });

  it('her shop’s link: her name, her slogan, and a photo the service really serves, light enough for a chat', async () => {
    const B = await boutique('ap', 'AP', 'Aïcha « Mode » & Cie', ['pv-ap-1', 'pv-ap-2']);
    expect((await B.port.saveIdentity(B.id, { tagline: 'Le beau pagne à petit prix' })).ok).toBe(true);
    const envoi = await B.port.uploadCover(B.id, png(2048, 1536, 700_000, 7), 'image/png');
    const photo = envoi.ok ? envoi.value.url : '';
    expect((await B.port.uploadPetite('cover', B.id, photo, png(640, 480, 40_000, 9))).ok).toBe(true);

    const r = await ouvrir(`/v/${B.slug}`, WHATSAPP);
    expect(r).toMatchObject({ statut: 200, type: 'text/html; charset=utf-8', apercu: 'boutique' });
    expect(r.carte).toEqual({
      site_name: 'Shop+', type: 'website', url: `${ADRESSE}/v/${B.slug}`,
      title: 'Aïcha « Mode » & Cie', description: 'Le beau pagne à petit prix · Livraison par Séra', image: `${photo}?v=petite`,
    });
    // The picture the card names, asked as the chat asks it: her small copy, never the 700 KB original.
    const image = await mf.dispatchFetch(r.carte['image']!);
    expect([image.status, image.headers.get('content-type'), (await image.arrayBuffer()).byteLength]).toEqual([200, 'image/png', 40_000]);

    // A product's link, as her share screen writes it.
    const p = await ouvrir(`/s/${B.slug}?pid=pv-ap-1`, WHATSAPP);
    expect(p.apercu).toBe('article');
    expect(p.carte).toEqual({
      site_name: 'Shop+', type: 'website', url: `${ADRESSE}/s/${B.slug}?pid=pv-ap-1`,
      title: 'Bazin riche « Aïcha »', description: 'Aïcha « Mode » & Cie · Livraison par Séra', image: `${PRODUCT_MEDIA_BASE}/media/hero-bazin`,
    });
    // One with no photo of its own stands on hers; the price of the day is nowhere.
    const nu = await ouvrir(`/s/${B.slug}?pid=pv-ap-2`, WHATSAPP);
    expect(nu.carte).toMatchObject({ title: 'Pagne wax', image: `${photo}?v=petite` });
    expect(p.corps + nu.corps + r.corps).not.toMatch(/11.?500|FCFA/);
  }, 60_000);

  it('a shop with no photo of hers: her first article’s; with nothing at all: Shop+’s own picture, which the site holds', async () => {
    const B = await boutique('ap-sans', 'APS', 'Chez Fatou', ['pv-ap-1']);
    expect((await ouvrir(`/v/${B.slug}`, WHATSAPP)).carte).toMatchObject({
      title: 'Chez Fatou', description: 'Les prix sont ceux de votre vendeuse. La livraison est faite par Séra.', image: `${PRODUCT_MEDIA_BASE}/media/hero-bazin`,
    });
    const V = await boutique('ap-vide', 'APV', 'Chez Salimata', []);
    const image = (await ouvrir(`/v/${V.slug}`, WHATSAPP)).carte['image']!;
    expect(image).toBe(`${ADRESSE}/icons/icon-512.png`);
    expect(existsSync(join(dist, new URL(image).pathname))).toBe(true);
  }, 60_000);

  it('closed, or put on pause by the founder: her name, and no word a chat would keep repeating once she is back', async () => {
    const B = await boutique('ap-pause', 'APP', 'Chez Mariam', ['pv-ap-1']);
    const compte = (acte: 'pause' | 'resume') => mf.dispatchFetch(`http://c/reseller/accounts/${acte}`, {
      method: 'POST', headers: cleC, body: JSON.stringify({ accountId: B.S.accountId }),
    });
    const attendu = { title: 'Chez Mariam', description: 'Ouvrez le lien de votre vendeuse', image: `${ADRESSE}/icons/icon-512.png` };
    expect((await compte('pause')).status).toBe(200);
    expect((await ouvrir(`/s/${B.slug}?pid=pv-ap-1`, WHATSAPP)).carte).toMatchObject(attendu);
    expect((await compte('resume')).status).toBe(200);
    expect((await B.port.unpublish(B.id, 'corr-hors-ligne')).ok).toBe(true);
    expect((await ouvrir(`/v/${B.slug}`, WHATSAPP)).carte).toMatchObject(attendu);
  }, 60_000);

  it('no such shop: the host’s own answer, and the header its publish reads to know the shop service was reached', async () => {
    const r = await ouvrir('/v/adresse-inconnue-du-controle', WHATSAPP);
    expect(r).toMatchObject({ statut: 404, apercu: 'inconnue', corps: readFileSync(join(dist, '404.html'), 'utf8') });
    // The same address, opened by a person: the same page, and nothing was asked.
    const personne = await ouvrir('/v/adresse-inconnue-du-controle', PERSONNE);
    expect(personne).toMatchObject({ statut: 404, apercu: null, corps: r.corps });
  });
});

describe('APERCU-DES-LIENS-1 — on the real runtime, whatever the shop service does', () => {
  it('what crosses to the shop service: her slug, the product, the caller’s address; the list’s secret never', async () => {
    const vus: { url: string; methode: string; entetes: Record<string, string> }[] = [];
    const site = autour(async (r) => {
      vus.push({ url: r.url, methode: r.method, entetes: Object.fromEntries(r.headers) });
      return Response.json({ service: 'storefront-service', horsLigne: true, name: 'Chez Awa', slug: 'awa-0001' });
    });
    try {
      const r = await ouvrir('/s/awa-0001?pid=pv-1&liste=SECRET-DE-LA-LISTE', WHATSAPP, site);
      expect(r.carte['title']).toBe('Chez Awa');
      expect(vus).toHaveLength(1);
      expect(vus[0]).toMatchObject({ url: 'https://storefront-service/s/awa-0001?pid=pv-1', methode: 'GET', entetes: { 'cf-connecting-ip': '196.28.245.7' } });
      expect(JSON.stringify(vus)).not.toContain('SECRET-DE-LA-LISTE');
    } finally {
      await site.dispose();
    }
  }, 60_000);

  it.each([
    ['never answers', () => new Promise<Response>(() => undefined)],
    ['starts its answer and stops halfway', async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"name":"Chez')) }))],
  ])('it %s: a chat gets Shop+’s own card in about three seconds, and a person never waits', async (_quoi, boutiqueMuette) => {
    const site = autour(boutiqueMuette);
    try {
      const debut = Date.now();
      const robot = ouvrir('/v/awa-0001', WHATSAPP, site).then((r) => ({ r, duree: Date.now() - debut }));
      const personne = await ouvrir('/v/awa-0001', PERSONNE, site);
      expect(Date.now() - debut, 'the person was answered while the robot still waited').toBeLessThan(2_500);
      expect(personne).toMatchObject({ statut: 404, apercu: null });
      const { r, duree } = await robot;
      expect(r).toMatchObject({ statut: 200, apercu: 'muette', carte: { title: 'Shop+', image: `${ADRESSE}/icons/icon-512.png` } });
      expect(duree).toBeGreaterThan(2_500);
      expect(duree).toBeLessThan(8_000);
    } finally {
      await site.dispose();
    }
  }, 60_000);
});
