import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeWaterfall, type Storefront } from '@platform/contracts';
import { toCustomerProductView, toStorefrontView } from '../src/customer-projection.js';
import { decideCreate } from '../src/storefront-core.js';

// CI gate: no-supplier-contact (SP-I03) — the customer surface never carries
// supplier identity/contact, commission, or seller economics.

const money = computeWaterfall({
  sellerBasePrice: 10_000,
  sellerFundedCommission: 1_000,
  resellerMarkup: 1_500,
  deliveryFee: 1_000,
  paymentMode: 'FULL_PREPAY',
});

const view = toCustomerProductView({
  listingId: 'l_1',
  productVersionId: 'pv_1',
  productName: 'Pagne tissé',
  category: 'fashion',
  resellerId: 'res_1',
  storeName: 'Boutique Mariam',
  money,
  assetRefs: ['asset_hero_1'],
});

const BANNED_KEY = /supplier|commission|sellernet|baseprice|pickup/i;

describe('no-supplier-contact', () => {
  it('the customer view carries the reseller as the relationship and no banned key', () => {
    expect(view.resellerId).toBe('res_1');
    for (const key of Object.keys(view)) {
      expect(key).not.toMatch(BANNED_KEY);
    }
  });

  it('the buyer price is the subtotal — commission is never in the buyer price (§5.4)', () => {
    expect(view.customerPriceFcfa).toBe(11_500);
    expect(view.buyerTotalFcfa).toBe(12_500);
    // and the waterfall itself proves commission is not added on top:
    expect(money.productSubtotal).toBe(10_000 + 1_500);
  });

  it('the checked-in gate fixture matches this projection (pinning)', () => {
    const fixture = JSON.parse(
      readFileSync(
        join(import.meta.dirname, '../../../gates/fixtures/customer-surfaces/product-view.json'),
        'utf8',
      ),
    );
    expect(view).toEqual(fixture);
  });
});

/**
 * DURCISSEMENT-SERVICE-1 (AUDIT-SHOP-2 F-31) — A RAW PRE-CANON ENTRY STILL
 * PROJECTS. A storefront written before `featuredItems` / `sections` existed
 * sits in DO storage as a plain object that never re-parses on read (canon
 * defaults apply on PARSE only — the `productNotes ?? {}` precedent in the
 * same function). `[...undefined]` THROWS, and a throw on the public read is a
 * 500 for that shop's every buyer. The projection defaults the two fields the
 * way it already defaults the notes.
 */
describe('DURCISSEMENT-SERVICE-1 (F-31) — the buyer projection survives an entry from before featuredItems/sections', () => {
  it('a canon storefront with those fields stripped (the stored pre-canon shape) projects to empty arrays, never a throw', () => {
    const { decision } = decideCreate(undefined, {
      commandId: 'cmd-precanon', id: 'sf-precanon', resellerId: 'rs-precanon', shortCode: 'PRECANON-0001',
      name: 'Boutique d’avant', zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-precanon', at: '2026-07-01T08:00:00.000Z',
    });
    if (decision.status !== 'created') throw new Error('fixture: create');
    const stocke = JSON.parse(JSON.stringify(decision.storefront)) as Record<string, unknown>;
    delete stocke['featuredItems'];
    delete stocke['sections'];
    delete stocke['productNotes'];
    const view = toStorefrontView(stocke as unknown as Storefront);
    expect(view.featuredItems).toEqual([]);
    expect(view.sections).toEqual([]);
    expect(view.productNotes).toEqual({});
    expect(view.id).toBe('sf-precanon');
  });
});

/**
 * THE GATE'S NUMBER SWEEP, RUN AS CI RUNS IT — the real script on a payload,
 * judged by its exit code (0 passes, 1 fails). A Burkina number typed into a
 * description must fail it in every spelling the shared canon pattern knows
 * (a slash between the pairs included) AND every spelling the gate's own digit
 * run already caught (the trunk 0 included): the sweep is never narrower than
 * either. An ISO date/time is still the one value it excuses.
 */
describe('no-supplier-contact — the number sweep covers the canon spellings and keeps its own', () => {
  const GATE = join(import.meta.dirname, '../../../scripts/gates/no-supplier-contact.mjs');
  const surface = (description: string) => ({
    listingId: 'l_9', productVersionId: 'pv_9', productName: 'Sac cuir', category: 'bags',
    resellerId: 'res_9', storeName: 'Chez Awa', customerPriceFcfa: 9000, deliveryFeeFcfa: 1000,
    buyerTotalFcfa: 10000, publishedAt: '2026-09-09T03:33:55Z', description,
  });
  function juger(description: string): number | null {
    const dir = mkdtempSync(join(tmpdir(), 'gate-contact-'));
    try {
      const file = join(dir, 'surface.json');
      writeFileSync(file, JSON.stringify(surface(description)));
      return spawnSync(process.execPath, [GATE, file], { encoding: 'utf8' }).status;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it.each([
    'Pour commander, écrivez au 76/10/20/30.',
    'Appelez le +226/76/10/20/30.',
    'Appelez le 0 76 10 20 30.',
    'Appelez le 076102030.',
    'Appelez le 70 12 34 56.',
  ])('fails on « %s »', (description) => {
    expect(juger(description)).toBe(1);
  });

  it('passes a clean description beside an ISO date/time', () => {
    expect(juger('Cuir tanné à la main, cousu à Ouagadougou.')).toBe(0);
  });
});
