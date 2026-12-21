import test from 'node:test';
import assert from 'node:assert/strict';
import { listPlacementInventory, quotePlacement, validatePlacementRequest } from '../lib/placements.mjs';
import { validateIndexFactSubmission } from '../lib/index-facts.mjs';

const mockFetch = async url => {
  if (String(url).includes('/index/inventory.json')) return { ok: false, status: 404 };
  if (String(url).includes('vendor.example/pricing')) {
    return {
      ok: true,
      status: 200,
      text: async () => '<html><body><h1>Pricing</h1><p>Pro plan starts at $29 per user per month billed monthly.</p></body></html>',
    };
  }
  return { ok: false, status: 404 };
};

test('inventory exposes editorial policy, 4 paid tiers, agency program, and live Index hubs', async () => {
  const inv = await listPlacementInventory({}, mockFetch);
  assert.equal(inv.editorial_policy.policy_url, 'https://remotebuilders.io/editorial-policy/');
  assert.equal(inv.tiers.length, 4);
  assert.equal(inv.agency_partner_program.commission_pct, 20);
  assert.ok(inv.categories.length >= 6);
  assert.ok(inv.tiers.every(t => t.rank_guarantee === false && t.link_rel === 'sponsored'));
});

test('quotePlacement computes multi-hub bundle discount and 20% recurring agency commission', async () => {
  const q = await quotePlacement(
    {
      tier: 'category_sponsor',
      target_categories: ['ai-coding-assistants', 'merchant-of-record-platforms'],
      website: 'https://acme.example',
      is_agency: true,
    },
    mockFetch,
  );
  assert.equal(q.ok, true);
  assert.equal(q.pricing.quantity, 2);
  assert.equal(q.pricing.bundle_discount_pct, 20);
  assert.equal(q.pricing.estimated_annual_total_usd, 2400); // 1500 * 2 * 0.8
  assert.equal(q.pricing.estimated_recurring_agency_commission_usd, 480); // 20% of 2400
});

test('quotePlacement blocks held verticals (gambling/vaping/pharmacy)', async () => {
  const q = await quotePlacement(
    { tier: 'category_sponsor', company: 'Lucky Slots Casino', website: 'https://luckyslots.example' },
    mockFetch,
  );
  assert.equal(q.ok, false);
  assert.ok(q.errors.some(e => e.field === 'policy'));
});

test('category_sponsor request requires a concrete proposed_honest_lane', async () => {
  const bad = await validatePlacementRequest(
    {
      tier: 'category_sponsor',
      company: 'Acme Dev',
      website: 'https://acmedev.example',
      contact_email: 'partners@acmedev.example',
      target_categories: ['ai-coding-assistants'],
      proposed_honest_lane: 'Good tool',
    },
    mockFetch,
  );
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some(e => e.field === 'proposed_honest_lane'));

  const good = await validatePlacementRequest(
    {
      tier: 'category_sponsor',
      company: 'Acme Dev',
      website: 'https://acmedev.example',
      contact_email: 'partners@acmedev.example',
      target_categories: ['ai-coding-assistants'],
      proposed_honest_lane: 'Best suited for enterprise monorepo teams requiring self-hosted VPC deployment and SOC 2 audit trails.',
    },
    mockFetch,
  );
  assert.equal(good.ok, true, JSON.stringify(good.errors));
  assert.equal(good.normalized.quoted_annual_usd, 1500);
});

test('validateIndexFactSubmission enforces <= 25-word quote and verifies verbatim match on live source_url', async () => {
  const tooLong = await validateIndexFactSubmission(
    {
      category_slug: 'ai-coding-assistants',
      product_name: 'VendorX',
      field_key: 'price-individual-monthly',
      proposed_value: '$29/month',
      source_url: 'https://vendor.example/pricing',
      quote: Array.from({ length: 28 }, (_, i) => `word${i}`).join(' '),
      submitter_email: 'ops@vendor.example',
    },
    { verifyQuote: true, fetchImpl: mockFetch },
  );
  assert.equal(tooLong.ok, false);
  assert.ok(tooLong.errors.some(e => e.field === 'quote'));

  const matched = await validateIndexFactSubmission(
    {
      category_slug: 'ai-coding-assistants',
      product_name: 'VendorX',
      field_key: 'price-individual-monthly',
      proposed_value: '$29/month',
      source_url: 'https://vendor.example/pricing',
      quote: 'Pro plan starts at $29 per user per month billed monthly.',
      submitter_email: 'ops@vendor.example',
    },
    { verifyQuote: true, fetchImpl: mockFetch },
  );
  assert.equal(matched.ok, true);
  assert.equal(matched.quote_verified, true);
  assert.equal(matched.source_status, 200);
});
