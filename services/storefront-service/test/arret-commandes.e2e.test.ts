import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, cleC, seance } from './seance';

/**
 * ═══ ARRET-COMMANDES-1 — THE FOUNDER STOPS NEW ORDERS FROM HIS CONSOLE,
 * ON THE REAL BUNDLE ═══
 *
 * Contract §7.2 names the checkout among the kill switches. Until this slice
 * the only stop was a value typed at a command line (G4 CHECKOUT-KILL); this
 * suite drives the one he presses from his console, `/checkout/arret` on his
 * Shop+ checkout key:
 *
 *   · pressed, every new price is refused `checkout_killed` (503), whoever
 *     asks and however; her shop, a price already given, its hold and its
 *     order go on, exactly as under the command-line stop;
 *   · lifted, the very ask that was refused is answered, under its own key;
 *   · it is stored: it holds across a restart of the service;
 *   · the two stops stand apart: neither lifts the other, and the door says
 *     which one is on;
 *   · a stop that cannot be read counts as stopped (the G4 caveat binding any
 *     stop that is fetched), and the door then says it does not know.
 *
 * STATED STAND-IN — the unreadable stop: the shipped bundle is loaded AS IS
 * behind a thin entry module that re-exports every class, and one of them
 * (`CheckoutDO`) with a fault the test switches on for ONE internal path, the
 * stop's own. No app code is replaced: every other call reaches the real one.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'arret-commandes-'));
const CONSOLE = 'https://boutik-plus-web.pages.dev';
const PV = 'pv-arret-1';
const PORTE = 'DELIVERY_FEE_PREPAID_PRODUCT_AT_DOOR';

const ENTREE = `
import produit, { CheckoutDO as Vrai } from './worker.mjs';
export * from './worker.mjs';
const etat = { panne: 'aucune' };
export class CheckoutDO extends Vrai {
  async fetch(request) {
    if (new URL(request.url).pathname !== '/entry/arret' || etat.panne === 'aucune') return super.fetch(request);
    if (etat.panne === 'leve') throw new Error('panne');
    if (etat.panne === 'refuse') return Response.json({ error: 'not_found' }, { status: 404 });
    return new Response('<html>');
  }
}
export default {
  ...produit,
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/__panne') {
      etat.panne = await request.text();
      return new Response(etat.panne);
    }
    return produit.fetch(request, env, ctx);
  },
};
`;

/** The service's own log, as the runtime wrote it. */
const journal: string[] = [];

const ouvrir = (ligneDeCommande?: string): Miniflare => {
  const bundle = resolve(SCRIPT);
  const racine = dirname(bundle);
  return new Miniflare({
    modulesRoot: racine,
    modules: [
      { type: 'ESModule', path: join(racine, '__entree-arret.mjs'), contents: ENTREE },
      { type: 'ESModule', path: bundle, contents: readFileSync(bundle, 'utf8') },
    ],
    structuredWorkerdLogs: true,
    handleStructuredLogs: ({ message }) => {
      journal.push(message);
    },
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
      DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', WISHLIST: 'WishlistDO',
      COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persist,
    bindings: {
      CHECKOUT_OPS_SECRET: OPS_SECRET,
      ...(ligneDeCommande !== undefined ? { CHECKOUT_KILL: ligneDeCommande } : {}),
    },
    serviceBindings: {
      OFFER: async (request: Request) => {
        if (new URL(request.url).pathname !== `/supply-projection/${PV}`) return Response.json({ status: 'not_found' }, { status: 404 });
        return Response.json({
          version: 1, asOf: new Date().toISOString(),
          value: {
            productVersionId: PV, offerVersion: 'ov-arret-1', basePrice: 10_000, resellerCommission: 1_000, available: 9,
            productName: 'Bazin riche', assetRefs: [] as string[], category: 'fashion_bags_fabrics', sellerTier: 'verified',
          },
        });
      },
    },
  });
};

let mf: Miniflare;
/** The service stops and starts again on the same storage, with or without the command-line stop. */
async function relancer(ligneDeCommande?: string): Promise<void> {
  await mf.dispose();
  mf = ouvrir(ligneDeCommande);
}

const sur = (t: string): Record<string, unknown> => {
  try {
    return JSON.parse(t) as Record<string, unknown>;
  } catch {
    return {};
  }
};
async function appel(path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  const res = await mf.dispatchFetch(`http://c${path}`, init);
  const text = await res.text();
  return { status: res.status, text, json: sur(text), headers: res.headers };
}
const poste = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  appel(path, { method: 'POST', headers, body: JSON.stringify(body) });

let seq = 0;
const cle = (): string => `rk-arret-${String((seq += 1)).padStart(4, '0')}-xxxxxxxxxx`;

let S: Awaited<ReturnType<typeof seance>>;
let slug = '';
/** A new price, as her phone asks it. */
const prix = (requestKey = cle(), champs: Record<string, unknown> = { zoneTo: 'Ouagadougou' }) =>
  poste('/checkout/quote', {
    slug, pid: PV, paymentMode: 'FULL_PREPAY', attributionResellerId: S.accountId, requestKey, ...champs,
  });
/** The founder's door. */
const lire = () => appel('/checkout/arret', { headers: cleC });
const presser = (stopped: boolean) => poste('/checkout/arret', { stopped }, cleC);

beforeAll(async () => {
  mf = ouvrir();
  S = await seance(mf, 'arret');
  const B = boutiqueDe(S, 'ARRET');
  slug = B.slug;
  const at = new Date().toISOString();
  const cree = await poste('/storefronts', {
    commandId: 'cmd-create-arret', id: B.id, resellerId: S.accountId, shortCode: B.shortCode,
    name: 'Boutique de Awa', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-arret', at,
  }, S.bearer);
  if (cree.status !== 200) throw new Error(`setup: storefront ${cree.text}`);
  await poste(`/storefronts/${encodeURIComponent(B.id)}/publish`, { correlationId: 'corr-en-ligne' }, S.bearer);
  const pub = await poste('/listings', {
    commandId: 'cmd-listing-arret', listingId: `lst-${B.id}-${PV}`, storefrontId: B.id, resellerId: S.accountId,
    productVersionId: PV, offerVersion: 'ov-arret-1', markup: 1_500, correlationId: 'corr-arret', at,
  }, S.bearer);
  if (pub.json['status'] !== 'published') throw new Error(`setup: listing ${pub.text}`);
}, 60_000);
afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

const JAMAIS = { ok: true, stopped: false, byButton: false, byCommandLine: false, since: null };

describe('the door, before anybody has pressed it', () => {
  it('opens to the founder’s Shop+ checkout key alone: every other caller gets the one refusal and changes nothing', async () => {
    const autres: Record<string, string>[] = [
      {}, { Authorization: 'Bearer autre-cle' }, { Authorization: `Basic ${OPS_SECRET}` }, { Authorization: S.bearer.Authorization },
    ];
    for (const headers of autres) {
      for (const method of ['GET', 'POST']) {
        const r = await appel('/checkout/arret', { method, headers, ...(method === 'POST' ? { body: '{"stopped":true}' } : {}) });
        expect([r.status, r.text], `${method} ${JSON.stringify(headers)}`).toEqual([401, '{"error":"unauthorized"}']);
        expect(r.headers.get('Access-Control-Allow-Origin'), 'the console can read the refusal').toBe(CONSOLE);
      }
    }
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      expect((await appel('/checkout/arret', { method, headers: cleC, body: '{"stopped":true}' })).status, method).toBe(401);
    }
    const lu = await lire();
    expect([lu.status, lu.json], 'never pressed').toEqual([200, JAMAIS]);
    expect((await prix()).status).toBe(200);
  });

  it('tells the console’s browser which methods it takes, for that one site', async () => {
    const r = await appel('/checkout/arret', { method: 'OPTIONS' });
    expect(r.status).toBe(204);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe(CONSOLE);
    expect(r.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST');
    expect((await lire()).headers.get('Access-Control-Allow-Origin')).toBe(CONSOLE);
  });

  it('a body that does not say yes or no is refused by name, and changes nothing', async () => {
    for (const body of ['', 'oui', 'null', '[]', '{}', '{"stopped":"true"}', '{"stopped":1}', '{"stopped":null}', '{"arret":true}']) {
      const r = await appel('/checkout/arret', { method: 'POST', headers: cleC, body });
      expect([r.status, r.json], body).toEqual([400, { ok: false, reason: 'malformed' }]);
    }
    expect((await lire()).json).toEqual(JAMAIS);
  });

  it('lifting a stop nobody put on changes nothing', async () => {
    const r = await presser(false);
    expect([r.status, r.json]).toEqual([200, JAMAIS]);
  });
});

describe('the button', () => {
  beforeEach(async () => {
    expect((await presser(false)).json['stopped'], 'every walk starts with nothing stopped').toBe(false);
  });

  it('pressed, every new price is refused — paid now, paid at the door, on a gift list — while her shop, a price already given, its hold and its order go on', async () => {
    const donne = cle();
    const avant = await prix(donne);
    expect(avant.status, avant.text).toBe(200);
    const liste = await poste('/listes', {
      slug, nom: 'Awa', pids: [PV],
      livraison: { telephone: '70123456', quartier: 'Dassasgho', repere: 'Portail bleu', zone: 'Dassasgho, Ouagadougou' },
    });
    expect(liste.status, liste.text).toBe(200);
    const cadeau = { listeRef: liste.json['token'] };
    // The three asks are good ones: each is answered while nothing is stopped.
    for (const champs of [{ zoneTo: 'Ouagadougou' }, { zoneTo: 'Ouagadougou', paymentMode: PORTE }, cadeau]) {
      const r = await prix(cle(), champs);
      expect(r.status, `${JSON.stringify(champs)} ${r.text}`).toBe(200);
    }

    const debut = Date.now();
    const arret = await presser(true);
    expect(arret.status, arret.text).toBe(200);
    expect(arret.json).toEqual({ ok: true, stopped: true, byButton: true, byCommandLine: false, since: expect.any(String) });
    const depuis = Date.parse(String(arret.json['since']));
    expect(depuis >= debut - 1_000 && depuis <= Date.now() + 1_000, String(arret.json['since'])).toBe(true);
    expect((await lire()).json, 'the door says the same when he only reads it').toEqual(arret.json);

    for (const champs of [{ zoneTo: 'Ouagadougou' }, { zoneTo: 'Ouagadougou', paymentMode: PORTE }, cadeau]) {
      const r = await prix(cle(), champs);
      expect([r.status, r.json], JSON.stringify(champs)).toEqual([503, { error: 'checkout_killed' }]);
    }
    // An ask for something nobody sells keeps its own answer: the stop is no way to learn what exists.
    expect((await prix(cle(), { zoneTo: 'Ouagadougou', pid: 'pv-inconnu' })).json).toEqual({ error: 'listing_unknown' });

    expect((await appel(`/s/${slug}`)).status, 'her shop still opens').toBe(200);
    const rejoue = await prix(donne);
    expect([rejoue.status, rejoue.text], 'the price she already has, unchanged').toEqual([200, avant.text]);
    const quoteId = String(avant.json['quoteId']);
    const tenu = await poste(`/checkout/quote/${encodeURIComponent(quoteId)}/reserve`, { commandId: 'cmd-tenir-arret', holderRef: 'holder-arret' });
    expect(tenu.status, tenu.text).toBe(200);
    const commande = await poste('/checkout/order', {
      quoteId, holderRef: 'holder-arret', commandId: 'cmd-order-arret',
      contact: { phone: '70 12 34 56', quartier: 'Gounghin', repere: 'Face à la pharmacie' },
    });
    expect(commande.status, commande.text).toBe(200);
    expect(commande.json['amountPaidAtCheckout']).toBe(avant.json['amountPaidAtCheckout']);
  }, 30_000);

  it('a second tap on the same side changes nothing, and « since » stays the moment it began', async () => {
    const un = await presser(true);
    await new Promise((r) => setTimeout(r, 20));
    const deux = await presser(true);
    expect(deux.json).toEqual(un.json);
    const leve = await presser(false);
    expect(leve.json).toEqual({ ok: true, stopped: false, byButton: false, byCommandLine: false, since: expect.any(String) });
    expect(String(leve.json['since']) > String(un.json['since']), 'lifted later than it was put on').toBe(true);
  });

  it('it holds across a restart of the service, and once lifted the very ask that was refused is answered', async () => {
    const refusee = cle();
    await presser(true);
    expect((await prix(refusee)).status).toBe(503);
    await relancer();
    expect((await lire()).json).toMatchObject({ stopped: true, byButton: true });
    expect((await prix(refusee)).status, 'still stopped after the restart').toBe(503);

    await presser(false);
    const r = await prix(refusee);
    expect(r.status, r.text).toBe(200);
    // 10 000 + 1 500, delivery apart: the price itself is untouched by the stop.
    expect(r.json['productSubtotal']).toBe(11_500);
  }, 30_000);

  it('the command-line stop stands on its own: the door says so, and the button cannot lift it', async () => {
    try {
      await relancer('1');
      expect((await lire()).json).toMatchObject({ ok: true, stopped: true, byButton: false, byCommandLine: true });
      expect((await prix()).json).toEqual({ error: 'checkout_killed' });
      expect((await presser(true)).json).toMatchObject({ stopped: true, byButton: true, byCommandLine: true });
      expect((await presser(false)).json, 'lifted here, still stopped there').toMatchObject({ stopped: true, byButton: false, byCommandLine: true });
      expect((await prix()).json).toEqual({ error: 'checkout_killed' });
      await presser(true);
    } finally {
      await relancer();
    }
    expect((await lire()).json, 'the command line’s stop is gone, his button’s is not').toMatchObject({ stopped: true, byButton: true, byCommandLine: false });
    expect((await prix()).status).toBe(503);
  }, 30_000);

  it('a stop that cannot be read counts as stopped, and the door says it does not know — never « nothing is stopped »', async () => {
    const refusee = cle();
    for (const panne of ['leve', 'refuse', 'illisible']) {
      await appel('/__panne', { method: 'POST', body: panne });
      try {
        const r = await prix(refusee);
        expect([r.status, r.json], panne).toEqual([503, { error: 'checkout_killed' }]);
        for (const lu of [await lire(), await presser(true)]) {
          expect([lu.status, lu.json], panne).toEqual([503, { ok: false, reason: 'arret_unavailable' }]);
        }
      } finally {
        await appel('/__panne', { method: 'POST', body: 'aucune' });
      }
    }
    expect((await lire()).json, 'nothing was pressed meanwhile').toMatchObject({ stopped: false });
    expect((await prix(refusee)).status, 'the trouble over, her ask is answered').toBe(200);
  }, 30_000);

  it('makes no buyer wait: it is read while her shop is, never before or after', async () => {
    const cid = 'corr-arret-ensemble';
    const r = await appel('/checkout/quote', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-correlation-id': cid },
      body: JSON.stringify({ slug, pid: PV, paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou', attributionResellerId: S.accountId, requestKey: cle() }),
    });
    expect(r.status, r.text).toBe(200);
    const ligne = () => journal.map(sur).find((l) => l['correlation_id'] === cid);
    const fin = Date.now() + 6_000;
    while (ligne() === undefined && Date.now() < fin) await new Promise((x) => setTimeout(x, 25));
    const l = ligne() as { route?: string; objectCalls?: number; objectTrips?: number } | undefined;
    expect(l).toMatchObject({ route: '/checkout/quote' });
    expect(l!.objectCalls! - l!.objectTrips!, 'one call rides along with another').toBe(1);
  });
});
