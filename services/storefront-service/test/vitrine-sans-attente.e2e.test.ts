import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleC, MOT_DE_PASSE, seance, boutiqueDe } from './seance';

/**
 * ═══ A SHOP PAGE AND A PRICE NEVER WAIT LONG ON THE ACCOUNTS BOOK ═══
 *
 * Her page and a buyer's price ask the accounts book two small questions (is
 * she paused, what is her WhatsApp number). Both answers are optional: the
 * page and the price already go on without them when the book cannot answer.
 * They now also go on when the book is slow, after the same time a supply
 * read is given (2 s), instead of waiting as long as the book takes. The
 * order create still waits for its answer, as before.
 *
 * TWO WORLDS in one Miniflare, both the REAL shipped bundle:
 *   · `storefront-service` — every Durable Object real, the accounts book too;
 *     her account, her shop and her product are made here, on the real doors.
 *   · `vitrine` — the same bundle again, bound to the SAME objects of the
 *     first Worker, except the accounts book, played by `Muet`.
 *
 * STATED STAND-IN — `Muet`, in a third Worker, bound in place of the accounts
 * book in `vitrine` and of nothing else. Its bound, written here: it never
 * rejects and never answers within a test; a 60 s timer keeps each request
 * open (a promise with nothing pending would be cancelled by the runtime,
 * which is an answer, not silence). Boutik+'s supply door is stood in as
 * `pause-vente.e2e` stands it in.
 *
 * What is asked: the buyer's page and price on `vitrine` (a page with her
 * product, a quote kept in the checkout store), and in the real world, while
 * the book works through a flood of wrong-password logins, the same page and
 * price with the book's answers in them, and the book's own count of the
 * flood. Miniflare runs every object on ONE thread, so it cannot show the
 * flood itself slowing the page; what it shows is the time limit, and that
 * the time limit does not cut the book's answers under load.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'vitrine-sans-attente-'));
const T0 = '2026-12-09T08:00:00.000Z';
/** The longest the test waits for an answer before calling it « still waiting ». */
const PLAFOND_MS = 9_000;
const ENCORE = 'still waiting';

const SUPPLY = [
  {
    productVersionId: 'pv-vsa-1',
    offerVersion: 'ov-vsa-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 50,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

const OFFER = async (request: Request): Promise<Response> => {
  const path = new URL(request.url).pathname;
  const single = /^\/supply-projection\/([^/]+)$/.exec(path);
  if (single) {
    const value = SUPPLY.find((v) => v.productVersionId === decodeURIComponent(single[1]!));
    if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
    return Response.json({ version: 1, asOf: new Date().toISOString(), value });
  }
  return Response.json({ status: 'not_found' }, { status: 404 });
};

const MUET = `
export class Muet {
  async fetch() {
    await new Promise((r) => setTimeout(r, 60_000));
    return new Response('{}');
  }
}
export default { fetch: () => new Response('muet') };
`;

const REELS = {
  STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
  ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO', DISPATCH: 'DispatchIndexDO',
  RESELLER: 'ResellerFeedDO',
} as const;
const bindings = { CHECKOUT_OPS_SECRET: cleC.Authorization.slice('Bearer '.length) };

let mf: Miniflare;

beforeAll(() => {
  mf = new Miniflare({
    durableObjectsPersist: persist,
    workers: [
      {
        name: 'storefront-service', modules: true, scriptPath: SCRIPT,
        durableObjects: { ...REELS, COMPTES: 'ResellerAccountsDO' },
        bindings, serviceBindings: { OFFER },
      },
      {
        name: 'vitrine', modules: true, scriptPath: SCRIPT,
        durableObjects: {
          ...Object.fromEntries(Object.entries(REELS).map(([n, className]) => [n, { className, scriptName: 'storefront-service' }])),
          COMPTES: { className: 'Muet', scriptName: 'muet' },
        },
        bindings, serviceBindings: { OFFER },
      },
      { name: 'muet', modules: true, script: MUET, durableObjects: { MUET: 'Muet' } },
    ],
  });
});
afterAll(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
});

type Seance = Awaited<ReturnType<typeof seance>>;
type Monde = 'storefront-service' | 'vitrine';
interface Reponse { status: number; body: Record<string, unknown>; ms: number }

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** One request to a world, or `still waiting` once the test's ceiling passes. */
async function demander(monde: Monde, chemin: string, init?: RequestInit): Promise<Reponse | typeof ENCORE> {
  const t = performance.now();
  const worker = await mf.getWorker(monde);
  const reponse = (async (): Promise<Reponse> => {
    const res = await worker.fetch(`http://c${chemin}`, init as never);
    const text = await res.text();
    return { status: res.status, body: safeJson(text), ms: Math.round(performance.now() - t) };
  })();
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const plafond = new Promise<typeof ENCORE>((ok) => {
    minuterie = setTimeout(() => ok(ENCORE), PLAFOND_MS);
  });
  const premier = await Promise.race([reponse, plafond]);
  clearTimeout(minuterie);
  return premier;
}

/** Her shop with one product, made on the REAL world's doors with her session. */
async function boutique(S: Seance, n: string): Promise<{ slug: string; telephone: string }> {
  const B = boutiqueDe(S, 'VSA');
  const created = await mf.dispatchFetch('http://c/storefronts', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-create-${B.id}`, id: B.id, resellerId: S.accountId,
      shortCode: B.shortCode, name: 'Boutique de Salimata', zone: 'Ouagadougou',
      category: 'Général', correlationId: `corr-vsa-${n}`, at: T0,
    }),
  });
  if (created.status !== 200) throw new Error(`setup: storefront ${created.status} ${await created.text()}`);
  await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: S.bearer, body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
  const pub = await mf.dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `cmd-listing-${n}`, listingId: `lst-${B.id}-pv-vsa-1`, storefrontId: B.id,
      resellerId: S.accountId, productVersionId: 'pv-vsa-1', offerVersion: 'ov-vsa-1',
      markup: 1_500, correlationId: `corr-vsa-${n}`, at: T0,
    }),
  });
  if (((await pub.json()) as { status?: string }).status !== 'published') throw new Error('setup: listing');
  const profil = safeJson(await (await mf.dispatchFetch('http://c/reseller/profile', { method: 'POST', headers: S.bearer, body: '{}' })).text());
  if (typeof profil['phone'] !== 'string') throw new Error('setup: profile');
  return { slug: B.slug, telephone: profil['phone'] };
}

const prix = (monde: Monde, S: Seance, slug: string, requestKey: string) =>
  demander(monde, '/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug, pid: 'pv-vsa-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou', attributionResellerId: S.accountId, requestKey }),
  });

/** The checkout store's own copy of a quote — the ledger, not the door's answer. */
async function quoteGardee(quoteId: string): Promise<Record<string, unknown>> {
  const ns = await mf.getDurableObjectNamespace('CHECKOUT', 'storefront-service');
  const res = await ns.get(ns.idFromName(quoteId)).fetch('https://do/entry');
  return safeJson(await res.text());
}

const chiffres = (telephone: string): string => telephone.replace(/\D/g, '');

describe('a shop page and a price never wait long on the accounts book', () => {
  it('HER PAGE answers with her product while the accounts book does not answer', async () => {
    const S = await seance(mf, 'vsa1');
    const { slug } = await boutique(S, '0001');

    const page = await demander('vitrine', `/s/${slug}`);
    expect(page, `the page is ${ENCORE} after ${PLAFOND_MS} ms`).not.toBe(ENCORE);
    if (page === ENCORE) return;
    expect(page.status).toBe(200);
    expect(page.body['curatedItems']).toEqual(['pv-vsa-1']);
    expect(page.body['enPause']).toBeUndefined();
    // the number is the book's answer: none came, none is shown
    expect(page.body['whatsapp']).toBeUndefined();
  }, 30_000);

  it('A PRICE is given and kept while the accounts book does not answer', async () => {
    const S = await seance(mf, 'vsa2');
    const { slug } = await boutique(S, '0002');

    const q = await prix('vitrine', S, slug, `rk-vsa-0002-${'x'.repeat(10)}`);
    expect(q, `the price is ${ENCORE} after ${PLAFOND_MS} ms`).not.toBe(ENCORE);
    if (q === ENCORE) return;
    expect(q.status, JSON.stringify(q.body)).toBe(200);
    const quoteId = q.body['quoteId'];
    expect(typeof quoteId).toBe('string');
    const gardee = await quoteGardee(quoteId as string);
    expect(gardee['ok'], 'the checkout store holds the quote').toBe(true);
    expect((gardee['quote'] as Record<string, unknown>)['attributionResellerId']).toBe(S.accountId);
  }, 30_000);

  it('UNDER A LOGIN FLOOD the real book still answers inside the limit: her page shows her number, a price is kept, and the book counted every attempt', async () => {
    const S = await seance(mf, 'vsa3');
    const { slug, telephone } = await boutique(S, '0003');
    const autres = [await seance(mf, 'vsa4'), await seance(mf, 'vsa5')];
    // their e-mails, as the founder's roster reads them from the book
    const roster = safeJson(await (await mf.dispatchFetch('http://c/reseller/accounts', { headers: cleC })).text());
    const emails = (roster['accounts'] as { accountId: string; email?: string }[])
      .filter((a) => [S, ...autres].some((s) => s.accountId === a.accountId))
      .map((a) => a.email);
    expect(emails.every((e) => typeof e === 'string'), `roster emails ${JSON.stringify(emails)}`).toBe(true);

    const FAUX = 10;
    const flot = (emails as string[]).flatMap((email) =>
      Array.from({ length: FAUX }, () =>
        mf.dispatchFetch('http://c/reseller/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password: 'pas-le-bon-mot-de-passe' }),
        }).then((r) => r.status),
      ),
    );
    await new Promise((r) => setTimeout(r, 10));
    const [page, q] = await Promise.all([demander('storefront-service', `/s/${slug}`), prix('storefront-service', S, slug, `rk-vsa-0003-${'x'.repeat(10)}`)]);
    const statuts = await Promise.all(flot);

    expect(page).not.toBe(ENCORE);
    expect(q).not.toBe(ENCORE);
    if (page === ENCORE || q === ENCORE) return;
    expect(page.status).toBe(200);
    expect(page.body['curatedItems']).toEqual(['pv-vsa-1']);
    expect(page.body['whatsapp'], `the book's number reached the page (page took ${page.ms} ms)`).toBe(chiffres(telephone));
    expect(q.status, JSON.stringify(q.body)).toBe(200);
    expect(((await quoteGardee(q.body['quoteId'] as string))['ok'])).toBe(true);

    expect(statuts).toEqual(Array.from({ length: FAUX * emails.length }, () => 401));
    // the book counted all ten: the right password is now refused for the quarter hour
    for (const email of emails as string[]) {
      const res = await mf.dispatchFetch('http://c/reseller/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: MOT_DE_PASSE }),
      });
      expect(`${res.status} ${await res.text()}`).toBe('429 {"ok":false,"reason":"too_many_attempts"}');
    }
  }, 60_000);
});
