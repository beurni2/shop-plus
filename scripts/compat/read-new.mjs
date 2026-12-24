// Full read pass with the CURRENT checkout's build over a seeded persist dir.
// Covers: vitrine read, the directory (key C) and her own read, publish of a new
// pid AS HER, order create against the OLD stored quote,
// and a fresh quote issuance. ACCES-ARME-2: every reseller act rides the seat the
// seed saved in `seance.json`; without it there is no shop to read, and it says so.
import { makeMf, lireSeance, saBoutique, show, cleC } from './compat-lib.mjs';

const persist = process.argv[2];
const label = process.argv[3] ?? 'NEW';
const oldQuoteId = process.argv[4];
const mf = makeMf(persist);

const S = lireSeance(persist);
if (S === null) throw new Error('no seance.json beside the storage: run seed-old.mjs on this folder first');
const B = saBoutique(S.accountId);

await show(`GET /s/${B.slug} [${label}]`, await mf.dispatchFetch(`http://c/s/${B.slug}`));
await show(`GET /storefronts (directory, key C) [${label}]`, await mf.dispatchFetch('http://c/storefronts', { headers: cleC }));
await show(`GET /storefronts/${B.id} (as her) [${label}]`, await mf.dispatchFetch(`http://c/storefronts/${B.id}`, { headers: S.bearer }));

await show(
  `POST /listings NEW pid pv-bazin-0001 (as her) [${label}]`,
  await mf.dispatchFetch('http://c/listings', {
    method: 'POST', headers: S.bearer,
    body: JSON.stringify({
      commandId: `publish-lst-${B.id}-pv-bazin-0001-${label}`,
      listingId: `lst-${B.id}-pv-bazin-0001`,
      storefrontId: B.id,
      resellerId: S.accountId,
      productVersionId: 'pv-bazin-0001',
      offerVersion: 'ov-1',
      markup: 500,
      correlationId: 'corr-repro-b',
      at: new Date().toISOString(),
    }),
  }),
);

if (oldQuoteId) {
  await show(
    `POST /checkout/order (old quote) [${label}]`,
    await mf.dispatchFetch('http://c/checkout/order', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quoteId: oldQuoteId, phone: '+22670000001', requestKey: 'rq-order-old-quote' }),
    }),
  );
}

await show(
  `POST /checkout/quote FRESH [${label}]`,
  await mf.dispatchFetch('http://c/checkout/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: B.slug, pid: 'pv-a2-1', paymentMode: 'FULL_PREPAY',
      zoneTo: 'Gounghin, Ouagadougou', attributionResellerId: S.accountId,
      requestKey: `rq-fresh-compat-${label.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    }),
  }),
);

await mf.dispose();
console.log(`\nFULL READ PASS DONE [${label}]`);
