import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockPaymentProvider } from '@shop-plus/commerce-core';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { boutiqueDe } from './seance';

/**
 * RESELLER-ACCOUNTS-1b — the founder's flow, END TO END on real workerd:
 * she signs up herself → the account exists, CLOSED (`pending_access`) → the
 * founder mints her one-time code on his console (key C) → she enters it once
 * → the app is open and nothing asks again → the founder can PAUSE her, and a
 * pause refuses every read BY NAME — never a hidden button.
 *
 * THE PROPERTY ABOVE ALL OTHERS: no credential ever leaves the account book.
 * Password, salt, hash, code hash — asserted absent on RAW RESPONSE BYTES of
 * every surface that answers, including the founder's own roster.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'accounts-'));
const T0 = '2026-08-04T08:00:00.000Z';

const WEBHOOK_SECRET = 'test-payment-webhook-secret-a001';
const OPS_SECRET = 'test-checkout-ops-secret-a001';
/** ACCES-ARME-2 — her shop and her listing ride HER session, never a shared key. */
const enTantQue = (session: string) => ({ Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' });
const signed = { 'X-Payment-Webhook-Key': WEBHOOK_SECRET, 'Content-Type': 'application/json' };
const cleC = { Authorization: `Bearer ${OPS_SECRET}` };

const MOT_DE_PASSE = 'grain-de-nere-77';

const SUPPLY = [
  {
    productVersionId: 'pv-acct-1',
    offerVersion: 'ov-acct-1',
    basePrice: 10_000,
    resellerCommission: 1_000,
    available: 9,
    productName: 'Bazin riche',
    assetRefs: [] as string[],
    category: 'fashion_bags_fabrics',
    sellerTier: 'verified',
  },
];

const mf = new Miniflare({
  modules: true,
  scriptPath: SCRIPT,
  durableObjects: {
    STOREFRONT: 'StorefrontDO',
    LISTING: 'ListingDO',
    CHECKOUT: 'CheckoutDO',
    ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO',
    LADDER: 'BuyerLadderDO',
    DISPATCH: 'DispatchIndexDO',
    RESELLER: 'ResellerFeedDO',
    COMPTES: 'ResellerAccountsDO',
  },
  durableObjectsPersist: persist,
  bindings: {
    PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
    CHECKOUT_OPS_SECRET: OPS_SECRET,
    // ACCES-ARME-2: no write key and no pilot ceiling — this suite admits many
    // accounts exactly as the deployed Worker now does.
  },
  serviceBindings: {
    OFFER: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'POST' && path === '/fulfillment/order-confirmed') {
        return Response.json({ ok: true, status: 'registered' });
      }
      const single = /^\/supply-projection\/([^/]+)$/.exec(path);
      if (single) {
        const pid = decodeURIComponent(single[1]!);
        const value = SUPPLY.find((v) => v.productVersionId === pid);
        if (value === undefined) return Response.json({ status: 'not_found' }, { status: 404 });
        return Response.json({ version: 1, asOf: new Date().toISOString(), value });
      }
      return Response.json({ status: 'not_found' }, { status: 404 });
    },
  },
});
afterAll(async () => {
  await mf.dispose();
  rmSync(persist, { recursive: true, force: true });
});

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

let n = 0;
const suivant = (): string => String((n += 1)).padStart(3, '0');

async function inscrire(over: Record<string, unknown> = {}) {
  const i = suivant();
  const res = await mf.dispatchFetch('http://c/reseller/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `Awa Traoré ${i}`,
      email: `awa${i}@example.bf`,
      phone: `+226 70 00 00 ${i}`,
      password: MOT_DE_PASSE,
      ...over,
    }),
  });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) as { accountId?: string; session?: string; state?: string; reason?: string } };
}

/** The founder mints her one-time code from his console (key C). */
async function minterCode(accountId: string) {
  const res = await mf.dispatchFetch('http://c/reseller/accounts/access-code', {
    method: 'POST',
    headers: { ...cleC, 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId }),
  });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) as { code?: string; reason?: string } };
}

async function admission(session: string, code: string) {
  const res = await mf.dispatchFetch('http://c/reseller/admission', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

async function ventes(bearer: string) {
  const res = await mf.dispatchFetch('http://c/reseller/ventes', { headers: { Authorization: `Bearer ${bearer}` } });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) };
}

async function roster() {
  const res = await mf.dispatchFetch('http://c/reseller/accounts', { headers: cleC });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) as { accounts?: Record<string, unknown>[] } };
}

describe('RESELLER-ACCOUNTS — signup mints the account server-side, closed', () => {
  it('the whole admission road: signup → pending & refused by name → founder mints → one code opens once → open forever', async () => {
    const s = await inscrire();
    expect(s.status, s.text).toBe(200);
    // THE ID IS MINTED HERE, in the shape the whole downstream world speaks —
    // never on a handset (the defect this slice exists to close).
    expect(s.json.accountId).toMatch(/^rs-\d{4}$/);
    expect(s.json.state).toBe('pending_access');
    const session = s.json.session!;
    expect(session.startsWith('SPS-')).toBe(true);

    // CLOSED means the money read says WHY: access_required, not a bare 401 —
    // the app must be able to route her to the admission screen, not a shrug.
    const avant = await ventes(session);
    expect(avant.status).toBe(403);
    expect(avant.json['reason']).toBe('access_required');

    // no code minted yet ⇒ admission refuses; nothing changed
    const trop_tot = await admission(session, 'SPA-AAAA-BBBB-CCCC-DDDD');
    expect(trop_tot.status).toBe(401);

    const mint = await minterCode(s.json.accountId!);
    expect(mint.status, mint.text).toBe(200);
    expect(mint.json.code).toMatch(/^SPA-/);

    const ok = await admission(session, mint.json.code!);
    expect(ok.status, ok.text).toBe(200);
    expect(ok.json['state']).toBe('active');

    // OPEN: the feed answers (empty is honest — she has no sales yet)
    const apres = await ventes(session);
    expect(apres.status, apres.text).toBe(200);
    expect(apres.json['ventes']).toEqual([]);

    // ONE-TIME: the code died with its use — a second signup cannot ride it
    const s2 = await inscrire();
    const rejoue = await admission(s2.json.session!, mint.json.code!);
    expect(rejoue.status).toBe(401);
    // …and even the SAME account cannot be re-admitted with it (idempotent ok, no code check needed)
    const encore = await admission(session, mint.json.code!);
    expect(encore.json['deja']).toBe(true);

    // THE SPENT HASH IS GONE FROM THE BOOK, not merely unreachable: the roster
    // must NOT claim a handout is still in flight for an admitted account —
    // that flag is how the founder sees who he still owes a code to, and a
    // lingering hash makes it lie about exactly the accounts that are done.
    const r = await roster();
    const admise = r.json.accounts!.find((a) => a['accountId'] === s.json.accountId)!;
    expect(admise['state']).toBe('active');
    expect(admise['accessCodePending']).toBe(false);
  });

  it('CODE-LU-1 — the code opens however she typed it: small letters, spaces or nothing for the dashes, with or without « SPA » — once, and one letter less or more is the one refusal', async () => {
    const formes: ((c: string) => string)[] = [
      (c) => c.toLowerCase(),
      (c) => c.slice(4),
      (c) => `spa ${c.slice(4).replace(/-/g, ' ').toLowerCase()}`,
      (c) => ` ${c.slice(4).replace(/-/g, '')} `,
    ];
    for (const forme of formes) {
      const s = await inscrire();
      const code = (await minterCode(s.json.accountId!)).json.code!;
      for (const faux of [code.slice(0, -1), `${code}A`, '', `SPM${code.slice(3)}`]) {
        const r = await admission(s.json.session!, faux);
        expect(r.status, faux).toBe(401);
        expect(r.json['reason'], faux).toBe('code_refused');
      }
      const ok = await admission(s.json.session!, forme(code));
      expect(ok.status, `${forme(code)} — ${ok.text}`).toBe(200);
      expect(ok.json['state']).toBe('active');
      expect((await ventes(s.json.session!)).status, 'and her shop is open').toBe(200);
      // Read the same way, it is the same code: it died with its one use.
      const autre = await inscrire();
      expect((await admission(autre.json.session!, forme(code))).status, 'never a second account').toBe(401);
    }
  });

  it('an admission code can be minted ONLY for a pending account — an active one has no use for it, a missing one is a 404', async () => {
    const s = await inscrire();
    const m1 = await minterCode(s.json.accountId!);
    await admission(s.json.session!, m1.json.code!);
    const surActive = await minterCode(s.json.accountId!);
    expect(surActive.status).toBe(409);
    expect(surActive.json.reason).toBe('not_pending');
    const fantome = await minterCode('rs-inexistant');
    expect(fantome.status).toBe(404);
  });

  it('signup refuses by NAME what it cannot accept — and a taken email is 409, not a second account', async () => {
    const bon = await inscrire();
    const dup = await inscrire({ email: `awa${String(n).padStart(3, '0')}@example.bf` });
    expect(bon.status).toBe(200);
    expect(dup.status).toBe(409);
    expect(dup.json.reason).toBe('email_taken');

    for (const [over, field] of [
      [{ password: 'court' }, 'password'],
      [{ email: 'pas-un-email' }, 'email'],
      [{ phone: '12' }, 'phone'],
      [{ name: '   ' }, 'name'],
    ] as const) {
      const bad = await inscrire(over);
      expect(bad.status, field).toBe(400);
      expect((bad.json as { field?: string }).field, JSON.stringify(over)).toBe(field);
    }
    // the allowlist is the shape: a smuggled field is refused BY NAME
    const smuggle = await inscrire({ role: 'admin' });
    expect(smuggle.status).toBe(400);
    expect((smuggle.json as { field?: string }).field).toBe('role');
  });

  it('login: right password opens; wrong password and unknown email answer the SAME sentence — the door is not an email oracle', async () => {
    const s = await inscrire();
    const email = `awa${String(n).padStart(3, '0')}@example.bf`;

    const bon = await mf.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: MOT_DE_PASSE }),
    });
    const bonJson = safeJson(await bon.text()) as { session?: string; accountId?: string };
    expect(bon.status).toBe(200);
    expect(bonJson.accountId).toBe(s.json.accountId);
    expect(bonJson.session?.startsWith('SPS-')).toBe(true);

    const mauvais = await mf.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'pas-le-bon-mot' }),
    });
    const inconnu = await mf.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'personne@example.bf', password: MOT_DE_PASSE }),
    });
    const mauvaisText = await mauvais.text();
    const inconnuText = await inconnu.text();
    expect(mauvais.status).toBe(401);
    expect(inconnu.status).toBe(401);
    expect(mauvaisText).toBe(inconnuText); // byte-identical: no oracle
  });
});

describe('RESELLER-ACCOUNTS — the pause is a server fact, and it reads as a pause', () => {
  it('pause refuses her money read BY NAME; resume restores it; pending cannot be paused', async () => {
    const s = await inscrire();
    const mint = await minterCode(s.json.accountId!);
    await admission(s.json.session!, mint.json.code!);

    const pause = await mf.dispatchFetch('http://c/reseller/accounts/pause', {
      method: 'POST', headers: { ...cleC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: s.json.accountId }),
    });
    expect(pause.status, await pause.clone().text()).toBe(200);

    const coupee = await ventes(s.json.session!);
    expect(coupee.status).toBe(403);
    expect(coupee.json['reason']).toBe('access_paused'); // by NAME — never a network fault, never a bad credential

    const resume = await mf.dispatchFetch('http://c/reseller/accounts/resume', {
      method: 'POST', headers: { ...cleC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: s.json.accountId }),
    });
    expect(resume.status).toBe(200);
    expect((await ventes(s.json.session!)).status).toBe(200);

    // a PENDING account cannot be paused — admission is the only road out of
    // pending, or the state machine grows a founder-shaped bypass
    const p = await inscrire();
    const surPending = await mf.dispatchFetch('http://c/reseller/accounts/pause', {
      method: 'POST', headers: { ...cleC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: p.json.accountId }),
    });
    expect(surPending.status).toBe(409);
  });

  it('every founder door refuses without key C — roster, mint, pause, resume, suivi — one uniform 401', async () => {
    for (const [path, method] of [
      ['/reseller/accounts', 'GET'],
      ['/reseller/accounts/access-code', 'POST'],
      ['/reseller/accounts/pause', 'POST'],
      ['/reseller/accounts/resume', 'POST'],
      ['/reseller/suivi', 'GET'],
    ] as const) {
      const res = await mf.dispatchFetch(`http://c${path}`, {
        method,
        ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{"accountId":"rs-0001"}' } : {}),
      });
      expect(res.status, path).toBe(401);
    }
  });
});

describe('RESELLER-ACCOUNTS — no credential ever leaves the book', () => {
  it('signup, login, roster and audit answers NEVER carry the password, a salt, a hash, or a code hash — raw bytes', async () => {
    const s = await inscrire();
    expect(s.text.includes(MOT_DE_PASSE)).toBe(false);
    expect(s.text).not.toMatch(/passwordHash|SaltHex|accessCodeHash/);

    const r = await roster();
    expect(r.status).toBe(200);
    expect(r.text.includes(MOT_DE_PASSE)).toBe(false);
    expect(r.text).not.toMatch(/passwordHash|SaltHex|accessCodeHash|password/);
    // …while the roster DOES tell him what he needs: who, reachable how, state
    const row = r.json.accounts!.find((a) => a['accountId'] === s.json.accountId)!;
    expect(row['name']).toContain('Awa');
    expect(row['state']).toBe('pending_access');
    expect(row['accessCodePending']).toBe(false);
    // the mint flips the roster signal so he can SEE a handout is in flight
    await minterCode(s.json.accountId!);
    const r2 = await roster();
    const row2 = r2.json.accounts!.find((a) => a['accountId'] === s.json.accountId)!;
    expect(row2['accessCodePending']).toBe(true);
  });
});

describe('RESELLER-ACCOUNTS — the session opens HER feed, and the suivi shows the founder her real numbers', () => {
  it('a confirmed sale attributed to her account reaches her session feed AND the suivi row, to the franc', async () => {
    const s = await inscrire();
    const mint = await minterCode(s.json.accountId!);
    await admission(s.json.session!, mint.json.code!);
    const rid = s.json.accountId!;

    // her storefront + listing ride HER server-minted id
    const i = `0${suivant()}`;
    const B = boutiqueDe({ accountId: rid }, 'ACCT');
    const sf = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST', headers: enTantQue(s.json.session!),
      body: JSON.stringify({
        commandId: `cmd-sf-${i}`, id: B.id, resellerId: rid, shortCode: B.shortCode,
        name: 'Chez Awa', zone: 'Gounghin, Ouagadougou', category: 'Général', correlationId: `corr-${i}`, at: T0,
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: enTantQue(s.json.session!), body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    expect(sf.status, await sf.clone().text()).toBe(200);
    const lst = await mf.dispatchFetch('http://c/listings', {
      method: 'POST', headers: enTantQue(s.json.session!),
      body: JSON.stringify({
        commandId: `cmd-lst-${i}`, listingId: `lst-${B.id}-pv-acct-1`, storefrontId: B.id,
        resellerId: rid, productVersionId: 'pv-acct-1', offerVersion: 'ov-acct-1',
        markup: 1_500, correlationId: `corr-${i}`, at: T0,
      }),
    });
    expect(((await lst.json()) as { status?: string }).status).toBe('published');

    // one buyer pays (sandbox webhook is the only word for « paid »)
    const q = await mf.dispatchFetch('http://c/checkout/quote', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: B.slug, pid: 'pv-acct-1', paymentMode: 'FULL_PREPAY', zoneTo: 'Ouagadougou',
        attributionResellerId: rid, requestKey: `rk-acct-${i}-${'x'.repeat(8)}`,
      }),
    });
    const qText = await q.text();
    const quote = safeJson(qText) as { quoteId?: string };
    if (q.status !== 200 || quote.quoteId === undefined) throw new Error(`quote ${q.status} ${qText}`);
    await mf.dispatchFetch(`http://c/checkout/quote/${quote.quoteId}/reserve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commandId: `cmd-res-${i}`, holderRef: `h-${i}` }),
    });
    const o = await mf.dispatchFetch('http://c/checkout/order', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quoteId: quote.quoteId, holderRef: `h-${i}`, commandId: `cmd-ord-${i}` }),
    });
    const oText = await o.text();
    if (o.status !== 200) throw new Error(`order ${o.status} ${oText}`);
    const order = safeJson(oText) as { amountPaidAtCheckout: number; paymentAttemptId?: string };
    const orderId = `ord-${quote.quoteId}`;
    // NB-3 — the webhook must name the LEG KEY the provider was charged with
    // (the vault refuses any other id): read off the order's own record.
    const ns = await mf.getDurableObjectNamespace('ORDER');
    const audit = (await (await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/audit')).json()) as {
      legKeys?: Record<string, string>;
    };
    const attemptId = audit.legKeys?.['checkout'];
    if (attemptId === undefined) throw new Error('no checkout leg key');
    const provider = new MockPaymentProvider({});
    provider.initiateCharge({
      orderId, paymentAttemptId: attemptId,
      amount: order.amountPaidAtCheckout, correlationId: `corr-${orderId}`, requestedAtIso: T0,
    });
    const hook = await mf.dispatchFetch('http://c/checkout/webhook/payment', {
      method: 'POST', headers: signed, body: JSON.stringify(provider.webhookDeliveryPlan()[0]!.event),
    });
    expect(hook.status, await hook.clone().text()).toBe(200);

    // HER feed, on the SESSION — no feed code exists anywhere in this test
    const mesVentes = await ventes(s.json.session!);
    expect(mesVentes.status, mesVentes.text).toBe(200);
    const rows = mesVentes.json['ventes'] as { state: string; resellerNet: number }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.state).toBe('confirmed');
    // her net to the franc: FRAIS-ZERO (founder 2026-08-25) — fee 0 ⇒ net = C+M = 2 500
    expect(rows[0]!.resellerNet).toBe(2_500);

    // and the founder's suivi shows the same woman, the same count, the same franc
    const suivi = await mf.dispatchFetch('http://c/reseller/suivi', { headers: cleC });
    const suiviJson = safeJson(await suivi.text()) as { lignes?: { accountId: string; ventes: number; netFcfa: number; name: string }[] };
    expect(suivi.status).toBe(200);
    const ligne = suiviJson.lignes!.find((l) => l.accountId === rid)!;
    expect(ligne.ventes).toBe(1);
    expect(ligne.netFcfa).toBe(2_500);
    expect(ligne.name).toContain('Awa');
  });
});

describe('CODE-REVU (founder ruling 2026-08-09) — the founder rereads an UNCONSUMED admission code; a spent one is gone', () => {
  const relire = async (accountId: string) => {
    const res = await mf.dispatchFetch('http://c/reseller/accounts/access-code/reveal', {
      method: 'POST',
      headers: { ...cleC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId }),
    });
    return { status: res.status, json: safeJson(await res.text()) as { code?: string; reason?: string } };
  };

  it('mint → reveal answers the SAME code; the roster says revelable; admission SPENDS the plaintext with the hash', async () => {
    const elle = await inscrire();
    const accountId = elle.json.accountId!;
    const session = elle.json.session!;
    const minted = await minterCode(accountId);
    expect(minted.status).toBe(200);

    // The reveal answers the very bytes he gave her.
    const revu = await relire(accountId);
    expect(revu.status).toBe(200);
    expect(revu.json.code).toBe(minted.json.code);

    // The roster carries the FLAG, never the code (the allowlist holds).
    const roster = await mf.dispatchFetch('http://c/reseller/accounts', { headers: cleC });
    const rosterText = await roster.text();
    const rows = (safeJson(rosterText) as { accounts: Record<string, unknown>[] }).accounts;
    const ligne = rows.find((r) => r['accountId'] === accountId)!;
    expect(ligne).toMatchObject({ accessCodePending: true, accessCodeRevelable: true });
    expect(rosterText.includes(minted.json.code!)).toBe(false);

    // She uses it — the plaintext dies IN THE SAME WRITE as the hash: a spent
    // admission code must never linger anywhere, even founder-side.
    expect((await admission(session, minted.json.code!)).status).toBe(200);
    const apres = await relire(accountId);
    expect(apres.status).toBe(404);
    expect(apres.json.reason).toBe('no_code');
    // ⚠ The reveal's no_code alone only proves the HASH died (it is checked
    // first). `accessCodeRevelable` is computed from the PLAINTEXT field
    // (`a.accessCode !== undefined`), so the roster going false is the strip
    // itself, pinned (CODE-REVU verifier MINOR-4).
    const rosterApres = await mf.dispatchFetch('http://c/reseller/accounts', { headers: cleC });
    const rowsApres = (safeJson(await rosterApres.text()) as { accounts: Record<string, unknown>[] }).accounts;
    expect(rowsApres.find((r) => r['accountId'] === accountId)).toMatchObject({
      accessCodePending: false,
      accessCodeRevelable: false,
    });
  });

  it('reveal refuses without key C, and an unknown account by name', async () => {
    const naked = await mf.dispatchFetch('http://c/reseller/accounts/access-code/reveal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: 'acc-nowhere' }),
    });
    expect(naked.status).toBe(401);
    const inconnu = await relire('acc-nowhere');
    expect(inconnu.status).toBe(404);
    expect(inconnu.json.reason).toBe('not_found');
  });
});

/**
 * ═══ CONTACT-WHATSAPP-1 (founder order 2026-08-23) — THE NUMBER REACHES HER
 * BOUTIQUE, and leaves it with her ═══
 *
 * « The reseller WhatsApp number will be the one he will put during the
 * registration » — the signup phone above IS that number. This walk drives
 * the whole road on the deployed bundle: signup → admission → her shop under
 * her OWN accountId → `GET /s/{slug}` carries `whatsapp` as wa.me-ready
 * digits — and a founder PAUSE takes it off the page with her. A shop whose
 * owner has no compte renders exactly as before this slice: no key, page
 * whole (the fail-open law).
 */
describe('CONTACT-WHATSAPP-1 — the registration number joins the boutique read, active accounts only', () => {
  /** Her shop, created AS HER (ACCES-ARME-2: the session is the only credential,
   *  and the shop's owner is the account the book minted, never a chosen id). */
  async function creerBoutique(compte: { accountId: string; session: string }, i: string): Promise<string> {
    const B = boutiqueDe(compte, 'WACT');
    const res = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: enTantQue(compte.session),
      body: JSON.stringify({
        commandId: `cmd-wa-${i}`, id: B.id, resellerId: compte.accountId,
        shortCode: B.shortCode, name: 'Boutique du fondateur', zone: 'Ouagadougou',
        category: 'Général', correlationId: `corr-wa-${i}`, at: '2026-08-23T08:00:00.000Z',
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent(B.id)}/publish`, { method: 'POST', headers: enTantQue(compte.session), body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    expect(res.status, 'setup: storefront create').toBe(200);
    // The slug is DERIVED from the short code (slugFromShortCode), the same
    // convention every sibling harness uses.
    return B.slug;
  }
  const lireBoutique = async (slug: string) => {
    const res = await mf.dispatchFetch(`http://c/s/${encodeURIComponent(slug)}`);
    return { status: res.status, json: safeJson(await res.text()) as { whatsapp?: unknown } };
  };

  it('ACTIVE: the signup phone rides /s/{slug} normalized to wa.me digits — then a PAUSE removes it, a RESUME restores it', async () => {
    const s = await inscrire({ phone: '+226 70 11 22 33' });
    expect(s.status).toBe(200);
    const accountId = s.json.accountId!;
    const mint = await minterCode(accountId);
    await admission(s.json.session!, mint.json.code!);
    const slug = await creerBoutique({ accountId, session: s.json.session! }, '0901');

    const avec = await lireBoutique(slug);
    expect(avec.status).toBe(200);
    // NORMALIZED, not echoed: `+` and spaces die server-side; wa.me digits ride.
    expect(avec.json.whatsapp).toBe('22670112233');

    // The founder pauses her → her number leaves her public page with her.
    const pause = await mf.dispatchFetch('http://c/reseller/accounts/pause', {
      method: 'POST', headers: { ...cleC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId }),
    });
    expect(pause.status).toBe(200);
    const pausee = await lireBoutique(slug);
    expect(pausee.status).toBe(200);
    expect('whatsapp' in pausee.json, 'a paused reseller must not be writable-to').toBe(false);

    const resume = await mf.dispatchFetch('http://c/reseller/accounts/resume', {
      method: 'POST', headers: { ...cleC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId }),
    });
    expect(resume.status).toBe(200);
    expect((await lireBoutique(slug)).json.whatsapp).toBe('22670112233');
  }, 60_000);

  // ACCES-ARME-2 retired the case « NO COMPTE: a shop whose owner never signed
  // up »: no road creates such a shop any more — a create is her session or 401,
  // and the shop's owner is the account the book minted. The read-side law it
  // proved (a shop whose owner answers no ACTIVE compte renders whole, without
  // a number) still governs the key-era shops that exist in production, and
  // the PAUSED case above drives the very same branch of the port (no active
  // compte ⇒ no number, page whole); only the API road to manufacture an
  // ownerless shop is gone, which is the point of the slice.

  it('PENDING: an account that signed up but was never admitted is NOBODY at the write gate — her shop cannot even be created', async () => {
    const s = await inscrire({ phone: '+226 70 44 55 66' });
    const res = await mf.dispatchFetch('http://c/storefronts', {
      method: 'POST',
      headers: enTantQue(s.json.session!),
      body: JSON.stringify({
        commandId: 'cmd-wa-0903', id: 'sf-wa-0903', resellerId: s.json.accountId!,
        shortCode: 'WACT-0903', name: 'Boutique en attente', zone: 'Ouagadougou',
        category: 'Général', correlationId: 'corr-wa-0903', at: '2026-08-23T08:00:00.000Z',
      }),
    });
    // EN-LIGNE-1 — her app puts the shop online in the same act as creating it.
    await mf.dispatchFetch(`http://c/storefronts/${encodeURIComponent('sf-wa-0903')}/publish`, { method: 'POST', headers: enTantQue(s.json.session!), body: JSON.stringify({ correlationId: 'corr-en-ligne' }) });
    expect(res.status).toBe(401);
    expect(safeJson(await res.text())).toEqual({ error: 'unauthorized' });
    // and no page came into being for it
    expect((await lireBoutique('wact-0903')).status).toBe(404);
  }, 60_000);

  it('⚠ the boutique read leaks NOTHING else from the account book — no email, no state, no credential material', async () => {
    const s = await inscrire({ phone: '+226 70 77 88 99' });
    await admission(s.json.session!, (await minterCode(s.json.accountId!)).json.code!);
    const slug = await creerBoutique({ accountId: s.json.accountId!, session: s.json.session! }, '0904');
    const bytes = JSON.stringify((await lireBoutique(slug)).json);
    for (const banned of ['example.bf', 'passwordHash', 'passwordSalt', 'accessCode', 'pending_access', '"state"', 'email']) {
      expect(bytes.includes(banned), `the boutique read must not carry ${banned}`).toBe(false);
    }
    // and the scan is not vacuous — the number itself IS there
    expect(bytes.includes('22670778899')).toBe(true);
  }, 60_000);
});

/**
 * ═══ RAYONS-REVENDEUR-1 (founder, 2026-08-23) — « choose up to 5 categories
 * products he wants to resell » AT SIGNUP, on the deployed bundle ═══
 */
describe('RAYONS-REVENDEUR-1 — the signup carries her rayons; every account answer gives them back', () => {
  it('signup stores up to five (deduped after trim); signup, session, login and the roster all answer them', async () => {
    const s = await inscrire({ categories: ['Mode femme', ' Sacs ', 'Sacs', 'Poussette'] });
    expect(s.status, s.text).toBe(200);
    const surSignup = (s.json as { categories?: unknown }).categories;
    expect(surSignup).toEqual(['Mode femme', 'Sacs', 'Poussette']);

    const viaSession = await mf.dispatchFetch('http://c/reseller/session', {
      method: 'POST', headers: { Authorization: `Bearer ${s.json.session!}`, 'Content-Type': 'application/json' }, body: '{}',
    });
    expect((safeJson(await viaSession.text()) as { categories?: unknown }).categories).toEqual(['Mode femme', 'Sacs', 'Poussette']);

    const rows = (await roster()).json.accounts ?? [];
    const mienne = rows.find((r) => r['accountId'] === s.json.accountId) as { categories?: unknown } | undefined;
    expect(mienne?.categories).toEqual(['Mode femme', 'Sacs', 'Poussette']);

    // …and LOGIN gives them back too (verifier: this spread was unpinned).
    const viaLogin = await mf.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `awa${String(n).padStart(3, '0')}@example.bf`, password: MOT_DE_PASSE }),
    });
    expect((safeJson(await viaLogin.text()) as { categories?: unknown }).categories).toEqual(['Mode femme', 'Sacs', 'Poussette']);
  }, 60_000);

  it('SIX categories refuse BY NAME; a non-string entry refuses; nothing is stored on a refusal', async () => {
    const six = await inscrire({ categories: ['a', 'b', 'c', 'd', 'e', 'f'] });
    expect(six.status).toBe(400);
    expect(six.json.reason).toBe('bad_field');
    expect((six.json as { field?: string }).field).toBe('categories');
    const mauvais = await inscrire({ categories: ['a', 7] });
    expect(mauvais.status).toBe(400);
    expect((mauvais.json as { field?: string }).field).toBe('categories');
  }, 60_000);

  it('no categories = the pre-slice signup, byte-compatible: no field anywhere', async () => {
    const s = await inscrire();
    expect(s.status).toBe(200);
    expect('categories' in (s.json as Record<string, unknown>)).toBe(false);
    const viaSession = await mf.dispatchFetch('http://c/reseller/session', {
      method: 'POST', headers: { Authorization: `Bearer ${s.json.session!}`, 'Content-Type': 'application/json' }, body: '{}',
    });
    expect('categories' in (safeJson(await viaSession.text()) as Record<string, unknown>)).toBe(false);
  }, 60_000);
});

/**
 * ═══ PROFIL-REVENDEUR-1 (founder, 2026-08-25) — « view and modify their
 * registration data and their rayons as well » ═══
 *
 * One route, session-authenticated, ACTIVE only. An empty patch READS the
 * full profile (the one answer that carries email and phone back); present
 * fields patch per-section with the signup validators; `categories: []`
 * clears her rayons. Driven against the DEPLOYED bundle, and every claim is
 * re-asked of the book (login roads, roster, re-reads) — never believed from
 * the patch response alone.
 */

async function profil(bearer: string | null, patch: Record<string, unknown> = {}) {
  const res = await mf.dispatchFetch('http://c/reseller/profile', {
    method: 'POST',
    headers: { ...(bearer === null ? {} : { Authorization: `Bearer ${bearer}` }), 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const text = await res.text();
  return { status: res.status, text, json: safeJson(text) as Record<string, unknown> };
}

/** Signup → founder mints → admission: an ACTIVE account with its session. */
async function activer(over: Record<string, unknown> = {}) {
  const s = await inscrire(over);
  expect(s.status).toBe(200);
  const code = await minterCode(s.json.accountId!);
  expect(code.status).toBe(200);
  const adm = await admission(s.json.session!, code.json.code!);
  expect(adm.status).toBe(200);
  const email = `awa${String(n).padStart(3, '0')}@example.bf`;
  return { accountId: s.json.accountId!, session: s.json.session!, email };
}

describe('PROFIL-REVENDEUR-1 — she reads her registration data, whole and hers alone', () => {
  it('an empty patch answers name, email, phone, state and rayons — and never a salt, a hash or a code', async () => {
    const elle = await activer({ categories: ['Mode femme', 'Sacs'] });
    const lu = await profil(elle.session);
    expect(lu.status).toBe(200);
    expect(lu.json['accountId']).toBe(elle.accountId);
    expect(lu.json['email']).toBe(elle.email);
    expect(String(lu.json['name'])).toContain('Awa Traoré');
    expect(String(lu.json['phone'])).toContain('+226 70 00 00');
    expect(lu.json['state']).toBe('active');
    expect(lu.json['categories']).toEqual(['Mode femme', 'Sacs']);
    // CREDENTIALS NEVER LEAVE THIS OBJECT — the profile answer included.
    expect(lu.text).not.toMatch(/passwordSaltHex|passwordHashHex|accessCode|SPA-/);
  }, 60_000);

  it('no session refuses 401; a pending account 403 access_required; a paused one 403 access_paused', async () => {
    expect((await profil(null)).status).toBe(401);
    expect((await profil('SPS-FAUX-FAUX-FAUX-FAUX')).status).toBe(401);

    const pending = await inscrire();
    const refusPending = await profil(pending.json.session!);
    expect(refusPending.status).toBe(403);
    expect(refusPending.json['reason']).toBe('access_required');

    const elle = await activer();
    await mf.dispatchFetch('http://c/reseller/accounts/pause', {
      method: 'POST', headers: { ...cleC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: elle.accountId }),
    });
    const refusPause = await profil(elle.session);
    expect(refusPause.status).toBe(403);
    expect(refusPause.json['reason']).toBe('access_paused');
  }, 60_000);
});

describe('PROFIL-REVENDEUR-1 — each section patches alone, and the BOOK answers the question, not the response', () => {
  it('name and phone save together; the roster (the founder\'s read of the record) shows both at once', async () => {
    const elle = await activer();
    const sauve = await profil(elle.session, { name: 'Awa Ouédraogo', phone: '76 55 44 33', currentPassword: MOT_DE_PASSE });
    expect(sauve.status).toBe(200);
    // Ask the record, twice over: a fresh profile read AND the founder roster.
    const relu = await profil(elle.session);
    expect(relu.json['name']).toBe('Awa Ouédraogo');
    expect(relu.json['phone']).toBe('76 55 44 33');
    expect(relu.json['email']).toBe(elle.email); // untouched — absent means untouched
    const r = await roster();
    const ligne = r.json.accounts?.find((a) => a['accountId'] === elle.accountId);
    expect(ligne?.['name']).toBe('Awa Ouédraogo');
    expect(ligne?.['phone']).toBe('76 55 44 33'); // the number /contact-of hands her boutique
  }, 60_000);

  it('an email change re-indexes the login door: the new email opens, the old is free again', async () => {
    const elle = await activer();
    const neuf = `neuve${String(n).padStart(3, '0')}@example.bf`;
    expect((await profil(elle.session, { email: neuf, currentPassword: MOT_DE_PASSE })).status).toBe(200);

    const parNeuf = await mf.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: neuf, password: MOT_DE_PASSE }),
    });
    expect(parNeuf.status).toBe(200);
    const parAncien = await mf.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: elle.email, password: MOT_DE_PASSE }),
    });
    expect(parAncien.status).toBe(401); // the old key is DELETED, not orphaned
    // …and the old address can register a fresh account — the index truly moved.
    const reprise = await inscrire({ email: elle.email });
    expect(reprise.status).toBe(200);
  }, 60_000);

  it('an email already in the book refuses 409 email_taken and changes NOTHING', async () => {
    const a = await activer();
    const b = await activer();
    const refus = await profil(b.session, { email: a.email, currentPassword: MOT_DE_PASSE });
    expect(refus.status).toBe(409);
    expect(refus.json['reason']).toBe('email_taken');
    expect((await profil(b.session)).json['email']).toBe(b.email);
  }, 60_000);

  it('the password changes only past the CURRENT one: wrong refuses 401 and the old still opens; right retires the old', async () => {
    const elle = await activer();
    const refus = await profil(elle.session, { currentPassword: 'pas-le-bon-8', newPassword: 'toute-neuve-99' });
    expect(refus.status).toBe(401);
    expect(refus.json['reason']).toBe('bad_password');
    const encore = await mf.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: elle.email, password: MOT_DE_PASSE }),
    });
    expect(encore.status).toBe(200); // a refused change changed nothing

    expect((await profil(elle.session, { currentPassword: MOT_DE_PASSE, newPassword: 'toute-neuve-99' })).status).toBe(200);
    const ancienne = await mf.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: elle.email, password: MOT_DE_PASSE }),
    });
    expect(ancienne.status).toBe(401);
    const nouvelle = await mf.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: elle.email, password: 'toute-neuve-99' }),
    });
    expect(nouvelle.status).toBe(200);
  }, 60_000);

  it('rayons: trimmed and deduped on save, answered by /session; [] CLEARS them (the edit-screen asymmetry)', async () => {
    const elle = await activer();
    const sauve = await profil(elle.session, { categories: ['Mode femme', ' Sacs ', 'Sacs', 'Poussette'] });
    expect(sauve.status).toBe(200);
    expect(sauve.json['categories']).toEqual(['Mode femme', 'Sacs', 'Poussette']);
    const viaSession = await mf.dispatchFetch('http://c/reseller/session', {
      method: 'POST', headers: { Authorization: `Bearer ${elle.session}`, 'Content-Type': 'application/json' }, body: '{}',
    });
    expect((safeJson(await viaSession.text()) as { categories?: unknown }).categories).toEqual(['Mode femme', 'Sacs', 'Poussette']);

    const vide = await profil(elle.session, { categories: [] });
    expect(vide.status).toBe(200);
    expect('categories' in vide.json).toBe(false);
    const relu = await profil(elle.session);
    expect('categories' in relu.json).toBe(false);
  }, 60_000);

  it('refusals name their field: unknown key, bad phone, six rayons, short new password, missing current', async () => {
    const elle = await activer();
    const inconnu = await profil(elle.session, { role: 'admin' });
    expect(inconnu.status).toBe(400);
    expect(inconnu.json['reason']).toBe('unknown_field');
    expect(inconnu.json['field']).toBe('role');
    const tel = await profil(elle.session, { phone: '12' });
    expect(tel.status).toBe(400);
    expect(tel.json['field']).toBe('phone');
    const six = await profil(elle.session, { categories: ['a', 'b', 'c', 'd', 'e', 'f'] });
    expect(six.status).toBe(400);
    expect(six.json['field']).toBe('categories');
    const court = await profil(elle.session, { currentPassword: MOT_DE_PASSE, newPassword: 'court' });
    expect(court.status).toBe(400);
    expect(court.json['field']).toBe('newPassword');
    const sansActuel = await profil(elle.session, { newPassword: 'toute-neuve-99' });
    expect(sansActuel.status).toBe(400);
    expect(sansActuel.json['field']).toBe('currentPassword');
    // NOTHING moved on any of these refusals.
    const relu = await profil(elle.session);
    expect(relu.json['email']).toBe(elle.email);
    expect('categories' in relu.json).toBe(false);
  }, 60_000);

  /**
   * RAYONS-CANON-1 (founder, 2026-09-12) — THE SEAM: the app's OWN account
   * port (`resolveCompteService`, imported from the app, never re-implemented)
   * against the built Worker on workerd, carrying Boutik+'s taxonomy labels
   * that leave Shop+ for the first time — an `&` and a straight apostrophe
   * among them. The LEDGER decides: the roster (key C) and a fresh read, never
   * the save's own answer. The account book bounds only shape (a trimmed
   * string ≤ 64 chars, at most five), so the bytes must come back untouched.
   */
  it('RAYONS-CANON-1 seam — through the app’s port: « Maison », « Assiettes & couverts enfant », « Jeux d’extérieur » save, read back and roster byte-identical; [] clears', async () => {
    const elle = await activer();
    const fetchAvant = globalThis.fetch;
    const baseAvant = process.env['EXPO_PUBLIC_STOREFRONT_BASE'];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      // workerd's dispatch takes the same init the app builds; the abort signal
      // of the app's ceiling is not part of workerd's Request, so it is dropped
      // here and the ceiling itself is proved in the app's own unit tests.
      const { signal: _signal, ...reste } = init ?? {};
      return (await mf.dispatchFetch(url, reste as never)) as unknown as Response;
    }) as typeof fetch;
    process.env['EXPO_PUBLIC_STOREFRONT_BASE'] = 'https://c';
    try {
      const app = await import('../../../apps/reseller-app/src/access/compte-service.js');
      const port = app.resolveCompteService();
      expect(port, 'the app resolves its port from the base').not.toBeNull();
      const RAYONS = ['Maison', 'Assiettes & couverts enfant', "Jeux d'extérieur"] as const;

      const sauve = await port!.profil(elle.session, { categories: [...RAYONS] });
      expect(sauve.ok, JSON.stringify(sauve)).toBe(true);
      if (sauve.ok) expect(sauve.profil.categories).toEqual([...RAYONS]);

      // THE LEDGER, twice: the app's own read with the empty patch…
      const relu = await port!.profil(elle.session);
      expect(relu.ok).toBe(true);
      if (relu.ok) expect(relu.profil.categories).toEqual([...RAYONS]);
      // …and the founder's roster, outside the app entirely.
      const rows = (await roster()).json.accounts ?? [];
      const mienne = rows.find((r) => r['accountId'] === elle.accountId) as { categories?: unknown } | undefined;
      expect(mienne?.categories).toEqual([...RAYONS]);

      // The explicit clear, through the same port, and the book carries no key.
      const vide = await port!.profil(elle.session, { categories: [] });
      expect(vide.ok).toBe(true);
      if (vide.ok) expect('categories' in vide.profil).toBe(false);
      const apres = await profil(elle.session);
      expect('categories' in apres.json).toBe(false);
    } finally {
      globalThis.fetch = fetchAvant;
      if (baseAvant === undefined) delete process.env['EXPO_PUBLIC_STOREFRONT_BASE'];
      else process.env['EXPO_PUBLIC_STOREFRONT_BASE'] = baseAvant;
    }
  }, 60_000);
});

/**
 * ═══ SESSION-VIE-1 (AUDIT-SHOP-2 F-07, F-32) — A SESSION HAS A LIFE, on the
 * deployed bundle ═══
 *
 * The audit MEASURED, on this bundle: two live sessions for one account; a
 * password change with session 1 → 200; afterwards BOTH still answered
 * `active` and session 2 still opened `GET /storefronts`. Every claim below is
 * re-asked of the doors the session opens — /session, /profile, /reseller/
 * ventes and the storefront gate — never believed from the act's own answer.
 */
async function sessionLue(bearer: string) {
  const res = await mf.dispatchFetch('http://c/reseller/session', {
    method: 'POST', headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' }, body: '{}',
  });
  return res.status;
}
async function deconnexion(bearer: string | null) {
  const res = await mf.dispatchFetch('http://c/reseller/logout', {
    method: 'POST',
    headers: { ...(bearer === null ? {} : { Authorization: `Bearer ${bearer}` }), 'Content-Type': 'application/json' },
    body: '{}',
  });
  const text = await res.text();
  return { status: res.status, json: safeJson(text) };
}
async function connexion(email: string, password: string) {
  const res = await mf.dispatchFetch('http://c/reseller/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const text = await res.text();
  return { status: res.status, json: safeJson(text) as { session?: string; reason?: string } };
}
/** The storefront gate — the door the audit's probe found still open. */
async function porteBoutiques(bearer: string) {
  const res = await mf.dispatchFetch('http://c/storefronts', { headers: enTantQue(bearer) });
  return res.status;
}

describe('SESSION-VIE-1 — logout ends the session everywhere it opened, and is idempotent', () => {
  it('after /reseller/logout the SAME bearer is refused by /session, /profile, /reseller/ventes and the storefront gate; a second logout and an unknown bearer answer ok', async () => {
    const elle = await activer();
    expect(await sessionLue(elle.session)).toBe(200);
    expect(await porteBoutiques(elle.session)).toBe(200);

    const sortie = await deconnexion(elle.session);
    expect(sortie.status).toBe(200);
    expect(sortie.json['ok']).toBe(true);

    expect(await sessionLue(elle.session)).toBe(401);
    expect((await profil(elle.session)).status).toBe(401);
    expect((await ventes(elle.session)).status).toBe(401);
    expect(await porteBoutiques(elle.session)).toBe(401);
    // idempotent, and never an oracle: gone and never-existed answer alike
    expect((await deconnexion(elle.session)).status).toBe(200);
    expect((await deconnexion('SPS-JAMA-ISVU-JAMA-ISVU')).status).toBe(200);
    expect((await deconnexion(null)).status).toBe(200);
    // …and her account is intact: the new login opens as before
    const retour = await connexion(elle.email, MOT_DE_PASSE);
    expect(retour.status).toBe(200);
    expect(await sessionLue(retour.json.session!)).toBe(200);
  }, 60_000);
});

describe('SESSION-VIE-1 — a password change cuts off every OTHER session, and spares the one that proved it', () => {
  it('two phones in; the change made from phone 1 → phone 2 is out at every door, phone 1 still in, and the new password mints a third', async () => {
    const elle = await activer();
    const phone1 = elle.session;
    const phone2 = (await connexion(elle.email, MOT_DE_PASSE)).json.session!;
    expect(await sessionLue(phone1)).toBe(200);
    expect(await sessionLue(phone2)).toBe(200);
    expect(await porteBoutiques(phone2)).toBe(200);

    expect((await profil(phone1, { currentPassword: MOT_DE_PASSE, newPassword: 'toute-neuve-99' })).status).toBe(200);

    // The audit's exact probe, now closed at every door phone 2 could open.
    expect(await sessionLue(phone2)).toBe(401);
    expect(await porteBoutiques(phone2)).toBe(401);
    expect((await profil(phone2)).status).toBe(401);
    expect((await ventes(phone2)).status).toBe(401);
    // The phone in her hand stays in.
    expect(await sessionLue(phone1)).toBe(200);
    expect(await porteBoutiques(phone1)).toBe(200);
    // The new password opens a fresh session; the old one refuses.
    expect((await connexion(elle.email, MOT_DE_PASSE)).status).toBe(401);
    const phone3 = await connexion(elle.email, 'toute-neuve-99');
    expect(phone3.status).toBe(200);
    expect(await sessionLue(phone3.json.session!)).toBe(200);
  }, 60_000);

  it('a change of name or phone (no password) revokes NOTHING — only the password is the cut', async () => {
    const elle = await activer();
    const phone2 = (await connexion(elle.email, MOT_DE_PASSE)).json.session!;
    expect((await profil(elle.session, { name: 'Awa Ouédraogo' })).status).toBe(200);
    expect(await sessionLue(phone2)).toBe(200);
  }, 60_000);
});

describe('SESSION-VIE-1 — the login door counts refusals per email, existing or not, and never becomes an oracle', () => {
  it('ten wrong passwords → the eleventh try is 429 even with the RIGHT password; an unknown email hits the same 429; a success resets the count', async () => {
    const elle = await activer();
    for (let i = 0; i < 10; i += 1) {
      expect((await connexion(elle.email, 'pas-le-bon-8')).status).toBe(401);
    }
    const bloque = await connexion(elle.email, MOT_DE_PASSE);
    expect(bloque.status).toBe(429);
    expect(bloque.json.reason).toBe('too_many_attempts');
    // …the refusal carries nothing about the account
    expect('session' in bloque.json).toBe(false);

    // An email the book has never seen counts and refuses IDENTICALLY.
    const fantome = `personne${String(n).padStart(3, '0')}@example.bf`;
    for (let i = 0; i < 10; i += 1) {
      expect((await connexion(fantome, 'pas-le-bon-8')).status).toBe(401);
    }
    expect((await connexion(fantome, 'pas-le-bon-8')).status).toBe(429);

    // The reset: nine failures, one success, nine failures → still open.
    const autre = await activer();
    for (let i = 0; i < 9; i += 1) expect((await connexion(autre.email, 'pas-le-bon-8')).status).toBe(401);
    expect((await connexion(autre.email, MOT_DE_PASSE)).status).toBe(200);
    for (let i = 0; i < 9; i += 1) expect((await connexion(autre.email, 'pas-le-bon-8')).status).toBe(401);
    expect((await connexion(autre.email, MOT_DE_PASSE)).status, 'the success must have reset the count').toBe(200);
  }, 120_000);
});

describe('SESSION-VIE-1 — a session unused for the idle life is refused; use keeps it alive', () => {
  /** Its own Worker with the idle life SHORTENED to 1.5 s (the env may only
   *  shorten, never lengthen); everything else identical to the deploy. */
  const persistCourt = mkdtempSync(join(tmpdir(), 'accounts-idle-'));
  const court = new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: {
      STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', CHECKOUT: 'CheckoutDO',
      ORDER: 'OrderDO', ATTRIBUTION_LOCK: 'AttributionLockDO', LADDER: 'BuyerLadderDO',
      DISPATCH: 'DispatchIndexDO', RESELLER: 'ResellerFeedDO', COMPTES: 'ResellerAccountsDO',
    },
    durableObjectsPersist: persistCourt,
    bindings: { PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET, CHECKOUT_OPS_SECRET: OPS_SECRET, SESSION_IDLE_MS: '1500' },
  });
  afterAll(async () => {
    await court.dispose();
    rmSync(persistCourt, { recursive: true, force: true });
  });
  const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  async function sessionSur(mfx: Miniflare, bearer: string) {
    const res = await mfx.dispatchFetch('http://c/reseller/session', {
      method: 'POST', headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' }, body: '{}',
    });
    return res.status;
  }

  it('silent for longer than the life → 401 and swept; used every half-life → still in past twice the life; a fresh login opens again', async () => {
    const s = await (async () => {
      const res = await court.dispatchFetch('http://c/reseller/signup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Awa Dormeuse', email: 'dormeuse@example.bf', phone: '+226 70 00 00 99', password: MOT_DE_PASSE }),
      });
      return safeJson(await res.text()) as { session?: string };
    })();
    expect(await sessionSur(court, s.session!)).toBe(200);
    await dormir(1_700);
    expect(await sessionSur(court, s.session!), 'unused past the idle life').toBe(401);
    // …and once refused it stays refused (swept, not merely late)
    expect(await sessionSur(court, s.session!)).toBe(401);

    const vive = await court.dispatchFetch('http://c/reseller/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dormeuse@example.bf', password: MOT_DE_PASSE }),
    });
    const bearer = (safeJson(await vive.text()) as { session?: string }).session!;
    // Used every 600 ms for 3 s — four times the 1.5 s life — the session lives:
    // the clock is IDLE time, not age. (Touches are written at most every
    // life/4 = 375 ms, so every read here refreshes the row.)
    for (let i = 0; i < 5; i += 1) {
      await dormir(600);
      expect(await sessionSur(court, bearer), `alive at read ${String(i + 1)}`).toBe(200);
    }
    await dormir(1_700);
    expect(await sessionSur(court, bearer), 'then silent past the life').toBe(401);
  }, 60_000);
});
