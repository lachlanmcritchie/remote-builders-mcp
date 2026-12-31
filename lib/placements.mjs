// Commercial AEO / Index placement inventory, quoting, and booking validator.
// 100% aligned with remotebuilders.io/editorial-policy/ (Rank cannot be bought, rel="sponsored").

import {
  AGENCY_PROGRAM,
  CONTACT_EMAIL,
  EDITORIAL_RULES,
  PLACEMENT_TIERS,
  SITE_ORIGIN,
} from './constants.mjs';
import { getIndexInventory } from './data.mjs';
import {
  cleanText,
  cleanUrl,
  isValidEmail,
  isValidHttpsUrl,
  listingHeldKind,
  publicWordProblems,
} from './holds.mjs';

export async function listPlacementInventory({ category = '' } = {}, fetchImpl = fetch) {
  const inv = await getIndexInventory(fetchImpl);
  const needle = String(category ?? '').trim().toLowerCase();
  const categories = (inv.categories ?? []).filter(c => {
    if (!needle) return true;
    const hay = [c.slug, c.title, ...(c.keywords ?? [])].join(' ').toLowerCase();
    return hay.includes(needle);
  });

  return {
    editorial_policy: EDITORIAL_RULES,
    partners_page: `${SITE_ORIGIN}/partners/`,
    contact_email: CONTACT_EMAIL,
    tiers: Object.values(PLACEMENT_TIERS),
    agency_partner_program: AGENCY_PROGRAM,
    categories: categories.map(c => ({
      slug: c.slug,
      title: c.title,
      url: c.url,
      status: c.status ?? 'live',
      data_json: c.data_json ?? null,
      available_tiers: ['fast_track', 'category_sponsor', 'commissioned_comparison', 'data_partner'],
    })),
    custom_category_note:
      'If your product category is not listed yet, you can still request a Commissioned Comparison or Stack Survey Data Partner package covering your exact category.',
  };
}

const TIER_ALIASES = {
  fast_track_verification: 'fast_track',
  stack_survey_partner: 'data_partner',
  agency_partner: 'category_sponsor',
};

function normalizeTier(raw) {
  const key = String(raw ?? '').trim().toLowerCase();
  return TIER_ALIASES[key] ?? key;
}

export async function quotePlacement(input = {}, fetchImpl = fetch) {
  const errors = [];
  const rawTier = String(input.tier ?? 'category_sponsor').trim().toLowerCase();
  const tierId = normalizeTier(rawTier);
  const tier = PLACEMENT_TIERS[tierId];
  if (!tier) {
    return {
      ok: false,
      errors: [{ field: 'tier', message: `tier must be one of: ${Object.keys(PLACEMENT_TIERS).join(', ')}` }],
    };
  }

  const website = cleanUrl(input.website || input.product_url, 200);
  const company = cleanText(input.company || input.product_name, 80);
  if (website && !isValidHttpsUrl(website)) {
    errors.push({ field: 'website', message: 'website must be a valid https:// URL' });
  }
  const held = listingHeldKind({ company, website, tagline: input.proposed_honest_lane });
  if (held) {
    errors.push({
      field: 'policy',
      message: `Remote Builders does not accept commercial placements for ${held} verticals.`,
    });
  }

  const rawCategories = Array.isArray(input.target_categories)
    ? input.target_categories
    : input.category
      ? [input.category]
      : [];
  const categories = [...new Set(rawCategories.map(c => cleanText(c, 80).toLowerCase()).filter(Boolean))].slice(0, 10);
  const quantity = Math.max(1, categories.length || Number(input.quantity) || 1);

  if (errors.length) return { ok: false, errors };

  const inv = await getIndexInventory(fetchImpl);
  const matched = categories.map(slug => {
    const found = (inv.categories ?? []).find(c => c.slug === slug || c.guide_slug === slug);
    return found
      ? { slug: found.slug, title: found.title, url: found.url, status: found.status ?? 'live' }
      : { slug, title: slug, url: null, status: 'proposed_new_category' };
  });

  const unitUsd = tier.indicative_annual_usd;
  const subtotalUsd = unitUsd * quantity;
  const bundleDiscountPct = quantity >= 2 ? tier.bundle_discount_pct : 0;
  const afterBundleUsd = Math.round(subtotalUsd * (1 - bundleDiscountPct / 100));

  const isAgency = Boolean(input.is_agency || input.agency_partner_id || rawTier === 'agency_partner');
  const agencyCommissionUsd = isAgency && tierId !== 'fast_track'
    ? Math.round(afterBundleUsd * (AGENCY_PROGRAM.commission_pct / 100))
    : 0;

  return {
    ok: true,
    tier: {
      id: tier.id,
      name: tier.name,
      billing: tier.billing,
      rank_guarantee: false,
      link_rel: 'sponsored',
      inclusions: tier.inclusions,
    },
    target_categories: matched,
    pricing: {
      currency: 'USD',
      interval: 'annual',
      unit_annual_usd: unitUsd,
      quantity,
      bundle_discount_pct: bundleDiscountPct,
      estimated_annual_total_usd: afterBundleUsd,
      ...(isAgency
        ? {
            agency_partner_commission_pct: tierId === 'fast_track' ? 0 : AGENCY_PROGRAM.commission_pct,
            estimated_recurring_agency_commission_usd: agencyCommissionUsd,
          }
        : {}),
      payment_method: 'Annual Stripe Payment Link or invoice after editorial review and buyer copy sign-off',
      cancellation: 'Cancel any time before annual renewal',
    },
    editorial_guardrails: EDITORIAL_RULES,
    next_step: 'Submit a structured booking brief via rb_placement(action="request") or POST /v1/placements/request.',
  };
}

export async function validatePlacementRequest(input = {}, fetchImpl = fetch) {
  const errors = [];
  const rawTier = String(input.tier ?? '').trim().toLowerCase();
  const tierId = normalizeTier(rawTier);
  if (!PLACEMENT_TIERS[tierId]) {
    errors.push({ field: 'tier', message: `tier must be one of: ${Object.keys(PLACEMENT_TIERS).join(', ')}` });
  }
  const company = cleanText(input.company || input.product_name, 80);
  const website = cleanUrl(input.website || input.product_url, 200);
  const contact_email = String(input.contact_email ?? input.email ?? '').trim().toLowerCase();
  const proposed_honest_lane = cleanText(input.proposed_honest_lane || input.notes, 400);
  const perk_offer = cleanText(input.perk_offer, 240);
  const rawTargets = Array.isArray(input.target_categories)
    ? input.target_categories
    : input.category
      ? [input.category]
      : [];
  const target_categories = rawTargets
    .map(c => cleanText(c, 80).toLowerCase())
    .filter(Boolean)
    .slice(0, 10);

  if (!company) errors.push({ field: 'company', message: 'company name is required' });
  if (!isValidHttpsUrl(website)) errors.push({ field: 'website', message: 'website must be a valid https:// URL' });
  if (!isValidEmail(contact_email)) errors.push({ field: 'contact_email', message: 'contact_email must be a valid email' });
  if (!target_categories.length) {
    errors.push({ field: 'target_categories', message: 'provide at least one target_categories slug from inventory' });
  }
  if (tierId === 'category_sponsor' && proposed_honest_lane.length < 20) {
    errors.push({
      field: 'proposed_honest_lane',
      message: 'provide a concrete proposed_honest_lane (20+ chars): the specific buyer segment where your product genuinely excels',
    });
  }

  const held = listingHeldKind({ company, website, tagline: proposed_honest_lane });
  if (held) {
    errors.push({ field: 'policy', message: `Remote Builders does not accept commercial placements for ${held} verticals.` });
  }
  for (const why of publicWordProblems([company, proposed_honest_lane, perk_offer])) {
    errors.push({ field: 'copy_policy', message: why });
  }

  if (errors.length) return { ok: false, errors };

  const quote = await quotePlacement(
    {
      tier: tierId,
      company,
      website,
      target_categories,
      proposed_honest_lane,
      is_agency: Boolean(input.is_agency || input.agency_partner_id),
      agency_partner_id: input.agency_partner_id,
    },
    fetchImpl,
  );

  return {
    ok: true,
    normalized: {
      tier: tierId,
      company,
      website,
      contact_email,
      target_categories,
      proposed_honest_lane,
      perk_offer: perk_offer || null,
      quoted_annual_usd: quote.pricing?.estimated_annual_total_usd ?? PLACEMENT_TIERS[tierId].indicative_annual_usd,
    },
    quote,
  };
}
