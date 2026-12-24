/**
 * ═══ APERCU-DES-LIENS-1 — WHAT A CHAT SHOWS UNDER A SHARED LINK ═══
 *
 * WHY: every buyer arrives by a link sent in a chat. The chat reads that link
 * once, with a robot that runs no script, and draws a card from the tags in the
 * page's head. The site answers every shop link with one same page (404.html,
 * which sends the browser on to the shop), so no card could ever name her shop.
 *
 * WHAT: Cloudflare Pages runs this in front of `/v/*` and `/s/*` and nothing
 * else (`_routes.json`, written by vite.config.ts).
 *   · A PERSON gets the host's own answer, exactly as before, and waits for no
 *     read: only a robot named below takes the other road.
 *   · A CHAT'S ROBOT gets the SAME page, with the shop's (or the product's) name
 *     and photo in its head. The page keeps its script, so a person ever taken
 *     for a robot still reaches the shop.
 *
 * WHERE THE NAMES COME FROM: the shop's public read (`GET /s/{slug}`), over a
 * service binding (wrangler.toml), never the service's public address. It is
 * asked the slug and the product, nothing else: the secret of a shared list
 * (`?liste=`) stays on the link. It is bounded in time, and any failure ends on
 * Shop+'s own card or on the host's answer, never on an error.
 *
 * WHAT THE CARD NEVER SAYS: a price, a stock, « en pause ». A chat keeps the card
 * as it was drawn, for as long as the message lives. The supplier has no field
 * here, as on the read itself (SP-I03).
 */

interface Service {
  fetch(request: Request): Promise<Response>;
}
interface Env {
  /** The site's own files, as the host serves them (404.html on any shop link). */
  readonly ASSETS: Service;
  /** The storefront service. */
  readonly BOUTIQUE: Service;
}

/** The site's own words, put here by the build from i18n/catalog.json. */
declare const __APERCU__: { readonly site: string; readonly ouvrir: string; readonly prix: string; readonly sera: string };

/** WhatsApp; Facebook, Messenger, Instagram and iMessage; Telegram; X. */
const ROBOT = /^WhatsApp\/|facebookexternalhit|TelegramBot|Twitterbot/;

/** The two shop links, their slug in any case (src/vitrine-link.ts reads them so). */
const LIEN = /^\/([vs])\/([a-zA-Z0-9-]+)\/?$/;

/** How long a chat's robot waits for the shop: past it, Shop+'s own card. */
const DELAI_MS = 3_000;

type Lu = Record<string, unknown>;
const objet = (v: unknown): Lu => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Lu) : {});
const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Her shop's public answer; `inconnue` when there is no such shop, `muette` when it cannot be known. */
async function lireBoutique(env: Env, slug: string, pid: string | null, appelant: string | null): Promise<Lu | 'inconnue' | 'muette'> {
  try {
    const demande = new URL(`https://storefront-service/s/${slug}`);
    if (pid !== null) demande.searchParams.set('pid', pid);
    const reponse = await env.BOUTIQUE.fetch(new Request(demande, {
      // The service's ceiling counts callers by address: this one is the robot's.
      headers: appelant === null ? {} : { 'CF-Connecting-IP': appelant },
      signal: AbortSignal.timeout(DELAI_MS),
    }));
    if (reponse.status === 404) return 'inconnue';
    const lu = objet(await reponse.json());
    return texte(lu['name']) === '' ? 'muette' : lu;
  } catch {
    return 'muette';
  }
}

interface Carte {
  readonly titre: string;
  readonly phrase: string;
  /** Empty when there is none to show. */
  readonly image: string;
}

/** The small copy of her photo her phone made (PHOTOS-LEGERES-1), or the photo while there is none. */
const petite = (url: string): string => (url === '' ? '' : `${url}?v=petite`);
const premierePhoto = (produit: Lu): string => texte((Array.isArray(produit['assetRefs']) ? produit['assetRefs'] : [])[0]);

/** SP-I19: the product, then the reseller, then Séra, then Shop+ (the site's name). */
function carteDe(boutique: Lu, pid: string | null): { carte: Carte; quoi: 'article' | 'boutique' } {
  const nom = texte(boutique['name']);
  const produits = (Array.isArray(boutique['products']) ? boutique['products'] : []).map(objet);
  const imageBoutique = petite(texte(objet(boutique['cover'])['url'])) || petite(texte(objet(boutique['avatar'])['url']));
  const produit = pid === null ? undefined : produits.find((p) => p['pid'] === pid && texte(p['name']) !== '');
  if (produit !== undefined) {
    return {
      quoi: 'article',
      carte: { titre: texte(produit['name']), phrase: `${nom} · ${__APERCU__.sera}`, image: premierePhoto(produit) || imageBoutique },
    };
  }
  const slogan = texte(boutique['tagline']).replace(/[.\s]+$/, '');
  // A closed or resting shop answers its name alone (no `products`).
  const ouverte = Array.isArray(boutique['products']);
  return {
    quoi: 'boutique',
    carte: {
      titre: nom,
      phrase: !ouverte ? __APERCU__.ouvrir : slogan === '' ? __APERCU__.prix : `${slogan} · ${__APERCU__.sera}`,
      image: imageBoutique || (produits.map(premierePhoto).find((p) => p !== '') ?? ''),
    },
  };
}

/** Escaped for an HTML attribute. */
const echapper = (t: string): string =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function balises(carte: Carte, lien: URL): string {
  return Object.entries({
    site_name: __APERCU__.site,
    type: 'website',
    // The link itself, whole: a chat that opens the card's address lands where the link leads.
    // A list's secret stays between the chat that just asked with it and this one answer, never kept (`no-store`).
    url: lien.href,
    title: carte.titre,
    description: carte.phrase,
    image: carte.image || new URL('/icons/icon-512.png', lien).href,
  }).map(([nom, valeur]) => `    <meta property="og:${nom}" content="${echapper(valeur)}" />\n`).join('');
}

/** The host's page with the card in its head, or `undefined` when this link names no shop. */
async function apercu(request: Request, env: Env): Promise<Response | undefined> {
  const lien = new URL(request.url);
  const m = LIEN.exec(lien.pathname);
  if (m === null) return undefined;
  const pid = m[1] === 's' ? lien.searchParams.get('pid') : null;
  const boutique = await lireBoutique(env, m[2]!.toLowerCase(), pid, request.headers.get('CF-Connecting-IP'));
  // Asked anew, by its address alone: a robot may ask for a part of a page.
  const page = await env.ASSETS.fetch(new Request(lien));
  // `X-Apercu` names the outcome and no shop: the publish reads it to know the shop was really asked.
  if (boutique === 'inconnue') {
    const reponse = new Response(page.body, page);
    reponse.headers.set('X-Apercu', 'inconnue');
    return reponse;
  }
  const { carte, quoi } = boutique === 'muette'
    ? { carte: { titre: __APERCU__.site, phrase: __APERCU__.ouvrir, image: '' }, quoi: 'muette' }
    : carteDe(boutique, pid);
  // A function, not a string: a « $ » in a name is never read as a pattern.
  const html = (await page.text()).replace('  </head>', (fin) => balises(carte, lien) + fin);
  return new Response(html, {
    // 200, or the chat draws no card. Never kept: this copy is for the robot alone.
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Apercu': quoi },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const robot = request.method === 'GET' && ROBOT.test(request.headers.get('User-Agent') ?? '');
    return (robot ? await apercu(request, env) : undefined) ?? env.ASSETS.fetch(request);
  },
};
