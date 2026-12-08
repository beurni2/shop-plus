import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeWaterfall,
  makeReadModelSchema,
  consumeReadModel,
  SupplyProjectionSchema,
  type WaterfallInput,
  type WaterfallResult,
} from '@platform/contracts';
import { IDENTITY_LEAK } from '../src/read-model.js';
import {
  MockSupplyProjectionSource,
  SUPPLY_PROJECTION_MAX_AGE_MS,
  SupplyProjectionCache,
  SupplyReadModelSchema,
  canBackAgreement,
  consumeSupplyProjection,
  opportunityMoneyFromSupply,
} from '../src/index.js';

/**
 * SW-2 — the four RED-first fixtures: stale-blocks-agreement ·
 * live-equals-seed-reconciliation · leak-key-swept · fresh-pull-unblocks. The
 * freshness threshold is the founder's 15 minutes.
 */

const NOW = '2026-07-14T12:00:00.000Z';
const minutesAgo = (m: number, extraMs = 0): string => new Date(Date.parse(NOW) - m * 60_000 - extraMs).toISOString();

function freshSource(): MockSupplyProjectionSource {
  const src = new MockSupplyProjectionSource();
  src.set({ productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(5), version: 2 });
  return src;
}

describe('consumeSupplyProjection — pull, parse, sweep, freshness', () => {
  it('FRESH-PULL-UNBLOCKS: a projection within 15 min is fresh and CAN back an agreement', () => {
    const verdict = consumeSupplyProjection(freshSource(), 'pv_1', NOW);
    expect(verdict.status).toBe('fresh');
    if (verdict.status === 'fresh') {
      expect(verdict.projection.basePrice).toBe(8_000);
      expect(verdict.projection.resellerCommission).toBe(800);
      // the two display fields survive the REAL parse path (SUPPLY-DISPLAY-CONSUMER-1);
      // an EMPTY assetRefs is the honest normal case and still parses fresh.
      expect(verdict.projection.productName).toBe('Pagne wax (démo)');
      expect(verdict.projection.assetRefs).toEqual([]);
    }
    expect(canBackAgreement(verdict)).toBe(true);
  });

  it('DISPLAY-FIELDS-CARRY: a non-empty assetRefs projection is fresh and passes its refs through the real parse', () => {
    const src = new MockSupplyProjectionSource();
    src.set({ productVersionId: 'pv_img', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Sac tressé (démo)', assetRefs: ['asset/pv_img/cover', 'asset/pv_img/1'], category: 'fashion_bags_fabrics', asOf: minutesAgo(2), version: 1 });
    const verdict = consumeSupplyProjection(src, 'pv_img', NOW);
    expect(verdict.status).toBe('fresh');
    if (verdict.status === 'fresh') {
      expect(verdict.projection.productName).toBe('Sac tressé (démo)');
      expect(verdict.projection.assetRefs).toEqual(['asset/pv_img/cover', 'asset/pv_img/1']);
    }
  });

  it('the freshness boundary is exact: age == 15 min is fresh; one ms past is stale', () => {
    const atBoundary = new MockSupplyProjectionSource();
    atBoundary.set({ productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(15), version: 1 });
    expect(consumeSupplyProjection(atBoundary, 'pv_1', NOW).status).toBe('fresh'); // == threshold, not over

    const justPast = new MockSupplyProjectionSource();
    justPast.set({ productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(15, 1), version: 1 });
    expect(consumeSupplyProjection(justPast, 'pv_1', NOW).status).toBe('stale');
    expect(SUPPLY_PROJECTION_MAX_AGE_MS).toBe(15 * 60 * 1000); // founder ruling, pinned
  });

  it('STALE-BLOCKS-AGREEMENT: a projection older than 15 min is stale and CANNOT back an agreement', () => {
    const stale = new MockSupplyProjectionSource();
    stale.set({ productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(16), version: 1 });
    const verdict = consumeSupplyProjection(stale, 'pv_1', NOW);
    expect(verdict.status).toBe('stale');
    expect(canBackAgreement(verdict)).toBe(false); // the block — never a silent pass
  });

  it('LEAK-KEY-SWEPT: a projection carrying a planted supplierPhone is REFUSED closed at the consumer (SP-I03)', () => {
    const leaky = new MockSupplyProjectionSource();
    leaky.set({ productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(1), version: 2, plantLeakKey: 'supplierPhone' });
    const verdict = consumeSupplyProjection(leaky, 'pv_1', NOW);
    expect(verdict.status).toBe('rejected');
    if (verdict.status === 'rejected') expect(verdict.reason).toBe('identity_material_refused');
    expect(canBackAgreement(verdict)).toBe(false);
    // the strict envelope ALSO rejects the extra key — with all EIGHT required
    // fields present (canon v3.0.0 added `category`), the ONLY reason this fails
    // is the planted supplierPhone (the named second line). Without `category`
    // below, it would fail for a MISSING required field instead, and this
    // assertion would quietly stop testing what it says it tests.
    expect(SupplyReadModelSchema.safeParse({ version: 2, asOf: minutesAgo(1), value: { productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics', supplierPhone: 'x' } }).success).toBe(false);
  });

  it('LEAK-VALUE-SWEPT (audit D3): a phone number in the productName is REFUSED; a phone-CASE product is not', () => {
    // The key sweep misses a supplier number smuggled into the one free-text
    // field a supplier authors — « appelez 70 12 34 56 » in productName passes
    // the strict schema and the key regex. A phone-SHAPED value pattern catches
    // it; the word « téléphone » (a real product) must NOT trip it.
    const leaky = new MockSupplyProjectionSource();
    leaky.set({ productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Belle robe, appelez 70 12 34 56', assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(1), version: 2 });
    const verdict = consumeSupplyProjection(leaky, 'pv_1', NOW);
    expect(verdict.status).toBe('rejected');
    if (verdict.status === 'rejected') expect(verdict.reason).toBe('identity_material_refused');

    // THE FALSE-POSITIVE CONTROL: a phone case is a real product, not a leak.
    const bien = new MockSupplyProjectionSource();
    bien.set({ productVersionId: 'pv_2', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Coque téléphone Samsung A12', assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(1), version: 2 });
    expect(consumeSupplyProjection(bien, 'pv_2', NOW).status).toBe('fresh');
  });

  it('DURCISSEMENT-SERVICE-2 (F-93) — the sweep is bound to BURKINA shapes: digit-heavy product names pass, every Burkina number form is refused', () => {
    const verdict = (name: string): string => {
      const src = new MockSupplyProjectionSource();
      src.set({ productVersionId: 'pv_x', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: name, assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(1), version: 2 });
      return consumeSupplyProjection(src, 'pv_x', NOW).status;
    };
    // Before: « ≥ 8 grouped digits » refused these honest names in silence.
    expect(verdict('Réf 2024-0001-77'), 'a reference').toBe('fresh');
    expect(verdict('Lot 12345678'), 'a lot number (starts with 1 — no Burkina number does)').toBe('fresh');
    expect(verdict('Code-barres 6111234567890'), 'a bar code').toBe('fresh');
    // a number-shaped group INSIDE a longer grouped run is part of that run,
    // not a phone (verifier, handled once: the lookbehind looks one separator back)
    expect(verdict('Série 2024-7012-3456'), 'a grouped series').toBe('fresh');
    // …and every shape a Burkina number takes is still caught.
    for (const leak of ['appelez 70 12 34 56', '+226 70123456', '00226 70 12 34 56', 'Tel: 25.30.40.50', 'wa 76-54-32-10', '+226 5 6 1 2 3 4 5 6', 'joindre 70/12/34/56', '(+226) 70 12 34 56']) {
      expect(verdict(leak), leak).toBe('rejected');
    }
  });

  it('STATED BOUND (F-93) — a date written 2026-09-12 has a landline’s exact shape and is refused; the sweep errs closed', () => {
    const src = new MockSupplyProjectionSource();
    src.set({ productVersionId: 'pv_d', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Lot 2026-09-12', assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(1), version: 2 });
    expect(consumeSupplyProjection(src, 'pv_d', NOW).status).toBe('rejected');
  });

  it('a non-contract payload and an absent product are both refused / absent (never a silent pass)', () => {
    const src = new MockSupplyProjectionSource();
    expect(consumeSupplyProjection(src, 'pv_unknown', NOW).status).toBe('absent');
    const bad: { readProjection: () => unknown } = { readProjection: () => ({ nope: true }) };
    expect(consumeSupplyProjection(bad, 'pv_1', NOW).status).toBe('rejected');
  });
});

describe('DRIFT-GUARD (canon verifier N2 carry-forward) — supply-consumer consumes the CANON read-model kit, enforced by CI', () => {
  it('read-model.ts builds the canon envelope; consumer.ts consumes the canon kit and re-inlines nothing (source-bound)', () => {
    const rmSrc = readFileSync(join(import.meta.dirname, '../src/read-model.ts'), 'utf8');
    const consumerSrc = readFileSync(join(import.meta.dirname, '../src/consumer.ts'), 'utf8');
    // the envelope is the canon kit's, applied to the canon value — not re-defined
    expect(rmSrc).toMatch(/export const SupplyReadModelSchema = makeReadModelSchema\(SupplyProjectionSchema\)/);
    expect(rmSrc).toMatch(/from ['"]@platform\/contracts['"]/);
    // the consumer routes through the canon consume pipeline
    expect(consumerSrc).toMatch(/import \{ consumeReadModel \} from ['"]@platform\/contracts['"]/);
    expect(consumerSrc).toMatch(/\bconsumeReadModel\(raw, \{/);
    // and it must NOT hand-roll the pipeline it delegated (no re-inlined envelope parse)
    expect(consumerSrc).not.toMatch(/SupplyReadModelSchema\.safeParse/);
  });

  it('the phone-shape sweep is the canon\'s one check, the same one Boutik+ warns with — never a copy that can drift', () => {
    const consumerSrc = readFileSync(join(import.meta.dirname, '../src/consumer.ts'), 'utf8');
    const code = consumerSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).toMatch(/import \{[^}]*\blooksLikeContactNumber\b[^}]*\} from ['"]@platform\/contracts['"]/);
    expect(code).toMatch(/\blooksLikeContactNumber\(v\)/);
    // No regular expression of its own for digits: the only one is the canon's.
    expect(code).not.toMatch(/\[2567\]|\\d\)\{7\}|\(\?:\\d/);
  });

  it('the local envelope IS the canon envelope — identical accept/reject across the battery', () => {
    const canon = makeReadModelSchema(SupplyProjectionSchema);
    const value = { productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics' };
    const battery: unknown[] = [
      { version: 2, asOf: minutesAgo(1), value }, // valid
      { version: 2, asOf: minutesAgo(1), value: { ...value, supplierPhone: 'x' } }, // extra value key → strict reject
      { version: 0, asOf: minutesAgo(1), value }, // version < 1
      { version: 2, asOf: minutesAgo(1), value, extra: 1 }, // extra envelope key → strict reject
      { nope: true },
      null,
    ];
    for (const input of battery) {
      expect(SupplyReadModelSchema.safeParse(input).success).toBe(canon.safeParse(input).success);
    }
  });

  it('consumeSupplyProjection returns exactly the canon kit verdict on the same input (routes through it, no drift)', () => {
    const sweep = (raw: unknown): boolean => {
      const v = (raw as { value?: unknown } | null)?.value;
      return v !== null && typeof v === 'object' && Object.keys(v).some((k) => IDENTITY_LEAK.test(k));
    };
    const value = { productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics' };
    const cases: unknown[] = [
      { version: 2, asOf: minutesAgo(5), value }, // fresh
      { version: 1, asOf: minutesAgo(16), value }, // stale
      { version: 2, asOf: minutesAgo(1), value: { ...value, supplierPhone: 'x' } }, // leak → rejected
      { version: 2, asOf: minutesAgo(1), value: { nope: true } }, // envelope ok, value not contract → payload_not_contract_shaped
      { nope: true }, // not_a_read_model
      undefined, // absent
    ];
    for (const raw of cases) {
      const consumerVerdict = consumeSupplyProjection({ readProjection: () => raw }, 'pv_1', NOW);
      const kitVerdict = consumeReadModel(raw, { schema: makeReadModelSchema(SupplyProjectionSchema), maxAgeMs: SUPPLY_PROJECTION_MAX_AGE_MS, now: NOW, leakSweep: sweep });
      // `fresh` maps value→projection; every other verdict is byte-identical to the kit's
      const expected = kitVerdict.status === 'fresh'
        ? { status: 'fresh', projection: kitVerdict.value, asOf: kitVerdict.asOf, version: kitVerdict.version }
        : kitVerdict;
      expect(consumerVerdict).toEqual(expected);
    }
  });
});

describe('SupplyProjectionCache — versioned, keeps the newest', () => {
  it('a re-pull of an older/equal version never overwrites a newer one', () => {
    const cache = new SupplyProjectionCache();
    const v2 = SupplyReadModelSchema.parse({ version: 2, asOf: minutesAgo(1), value: { productVersionId: 'pv_1', offerVersion: '1', basePrice: 8_000, resellerCommission: 800, available: 4, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics' } });
    const v1 = SupplyReadModelSchema.parse({ version: 1, asOf: minutesAgo(30), value: { productVersionId: 'pv_1', offerVersion: '1', basePrice: 9_999, resellerCommission: 999, available: 9, productName: 'Pagne wax (démo)', assetRefs: [], category: 'fashion_bags_fabrics' } });
    expect(cache.put(v2)).toBe(true);
    expect(cache.put(v1)).toBe(false); // older version does not advance
    expect(cache.get('pv_1')?.version).toBe(2);
    expect(cache.get('pv_1')?.value.basePrice).toBe(8_000);
  });
});

describe('LIVE-EQUALS-SEED-RECONCILIATION — the seed retires without money drift', () => {
  interface SeedOpp { readonly id: string; readonly input: WaterfallInput; readonly money: WaterfallResult }
  const seed = JSON.parse(
    readFileSync(join(import.meta.dirname, '../../../apps/reseller-app/src/demo/seed.json'), 'utf8'),
  ) as { opportunities: readonly SeedOpp[] };

  it('every seed opportunity is reproduced BYTE-FOR-BYTE from a live projection carrying the same B, C', () => {
    expect(seed.opportunities.length).toBeGreaterThan(0);
    for (const opp of seed.opportunities) {
      // a live read-model carrying the seed's B (basePrice) and C (resellerCommission)
      const src = new MockSupplyProjectionSource();
      src.set({
        productVersionId: `pv_${opp.id}`,
        offerVersion: '1',
        basePrice: opp.input.sellerBasePrice,
        resellerCommission: opp.input.sellerFundedCommission,
        available: 4,
        productName: `Produit ${opp.id} (démo)`,
        assetRefs: [],
        category: 'fashion_bags_fabrics',
        asOf: minutesAgo(1),
        version: 1,
      });
      const verdict = consumeSupplyProjection(src, `pv_${opp.id}`, NOW);
      expect(verdict.status).toBe('fresh');
      if (verdict.status !== 'fresh') continue;
      // the reseller's M and Séra's D are the same as the seed's — same waterfall lines
      const money = opportunityMoneyFromSupply(verdict.projection, {
        resellerMarkup: opp.input.resellerMarkup,
        deliveryFee: opp.input.deliveryFee,
        paymentMode: opp.input.paymentMode,
      });
      // byte-for-byte identical to the seed's money (which the demo-store test proves is waterfall-derived)
      expect(money).toEqual(opp.money);
      // and identical to a direct recompute of the seed input (the reconciliation anchor)
      expect(money).toEqual(computeWaterfall(opp.input));
    }
  });
});

/**
 * SUPPLY-ID-MATCH-1 — THE ANSWER MUST BE ABOUT THE PRODUCT THAT WAS ASKED FOR.
 *
 * Before this check, `productVersionId` was handed to the port and never compared to
 * what came back, so a producer answering `/supply-projection/X` with product Y was
 * accepted as `fresh`. On the buyer surface the PRICE comes from the listing and the
 * NAME and PHOTOGRAPHS come from supply — so a mis-routed answer showed Y's product at
 * X's price with nothing reporting a fault. These assert the refusal, not the
 * happy path.
 */
describe('consumeSupplyProjection — a substituted product is REFUSED, never described', () => {
  /** A source that answers EVERY request with the same wrong product — a mis-routed
   *  producer, a pointer bug, a cache collision, a path-encoding slip. */
  function substitutingSource(): MockSupplyProjectionSource {
    const src = new MockSupplyProjectionSource();
    src.set({ productVersionId: 'pv_WRONG', offerVersion: '1', basePrice: 5_000, resellerCommission: 500, available: 3, productName: 'Un autre produit', assetRefs: [], category: 'fashion_bags_fabrics', asOf: minutesAgo(1), version: 1 });
    return src;
  }

  it('asking for pv_1 and receiving pv_WRONG is rejected as product_mismatch', () => {
    const src = substitutingSource();
    // The mock is keyed by id, so ask it for the id it actually holds to obtain the
    // envelope, then present that same envelope as the answer to a DIFFERENT request.
    const answer = src.readProjection('pv_WRONG');
    const verdict = consumeSupplyProjection({ readProjection: () => answer }, 'pv_1', NOW);
    expect(verdict).toEqual({ status: 'rejected', reason: 'product_mismatch' });
  });

  it('the substituted product can NEVER back an agreement or a listing publish', () => {
    const answer = substitutingSource().readProjection('pv_WRONG');
    const verdict = consumeSupplyProjection({ readProjection: () => answer }, 'pv_1', NOW);
    expect(canBackAgreement(verdict)).toBe(false);
    // and the wrong product's NAME is not reachable from the verdict at all
    expect(JSON.stringify(verdict)).not.toContain('Un autre produit');
  });

  it('a FRESH, well-formed, non-leaking answer is STILL refused when the id differs — freshness is not identity', () => {
    const answer = substitutingSource().readProjection('pv_WRONG');
    // Prove the payload is otherwise impeccable: asked for its OWN id, it is fresh.
    expect(consumeSupplyProjection({ readProjection: () => answer }, 'pv_WRONG', NOW).status).toBe('fresh');
    // Same bytes, different question — refused.
    expect(consumeSupplyProjection({ readProjection: () => answer }, 'pv_1', NOW).status).toBe('rejected');
  });

  it('the matching case is untouched — this check refuses substitutions, not correct answers', () => {
    expect(consumeSupplyProjection(freshSource(), 'pv_1', NOW).status).toBe('fresh');
  });
});
