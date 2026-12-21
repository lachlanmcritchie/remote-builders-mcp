// Shared contract for Remote Builders MCP, REST API, and CLI.
// Enums stay in sync with remote-builders/scripts/directory.mjs.

export const SITE_ORIGIN = 'https://remotebuilders.io';
export const MCP_ORIGIN = 'https://mcp.remotebuilders.io';
export const MEMBERS_ORIGIN = 'https://members.remotebuilders.io';
export const CONTACT_EMAIL = 'hello@remotebuilders.io';
export const SERVER_NAME = 'io.remotebuilders/remote-builders';
export const SERVER_VERSION = '1.1.0';

export const BUSINESS_TYPES = [
  'SaaS',
  'E-commerce',
  'Agency or services',
  'AI product',
  'Content or media',
  'Marketplace',
  'Other',
];

export const INDUSTRIES = [
  'SaaS founder',
  'Agency or services founder',
  'E-commerce founder',
  'AI product builder',
  'Content creator or media',
  'Marketplace founder',
  'Freelancer or consultant',
  'Remote worker',
  'Investor',
  'Other',
];

export const BUSINESS_SIZES = ['Just me', '2 to 5', '6 to 20', '21 to 50', '51 to 200', '200+'];

export const CAN_HELP_CHOICES = [
  'Building the product',
  'Marketing and growth',
  'Sales',
  'Hiring and teams',
  'Raising money',
  'Operations and systems',
  'AI and automation',
  'Design',
  'Setting up a company overseas',
  'Living and working in Bali',
];

export const PUBLIC_LOOKING_FOR = [
  'Meeting other founders',
  'A co-founder',
  'People to hire',
  'Work or a new role',
  'Advice or a mentor',
  'Funding',
  'Startups to invest in',
  'Customers or partners',
];

export const RESERVED_SLUGS = new Set(['join', 'review', 'in', 'kind', 'page']);

// Canonical entity hosts allowed in Organization.sameAs (prevents multi-client link stuffing).
export const ALLOWED_SAME_AS_HOSTS = new Set([
  'linkedin.com',
  'github.com',
  'x.com',
  'twitter.com',
  'youtube.com',
  'facebook.com',
  'instagram.com',
  'threads.net',
  'g2.com',
  'capterra.com',
  'capterra.com.au',
  'trustpilot.com',
  'crunchbase.com',
  'producthunt.com',
  'trustmrr.com',
  'getapp.com',
  'softwareadvice.com',
  'apps.apple.com',
  'play.google.com',
  'chromewebstore.google.com',
  'apps.shopify.com',
  'wellfound.com',
  'indiehackers.com',
  'bsky.app',
]);

export const ALLOWED_REVIEW_HOSTS = new Set([
  'g2.com',
  'capterra.com',
  'capterra.com.au',
  'trustpilot.com',
  'getapp.com',
  'softwareadvice.com',
  'apps.apple.com',
  'play.google.com',
  'chromewebstore.google.com',
  'apps.shopify.com',
  'producthunt.com',
]);

// Known live Index comparison hubs (used as fallback if remote /index/inventory.json is unavailable).
export const DEFAULT_INDEX_HUBS = [
  {
    slug: 'merchant-of-record-platforms',
    title: 'Merchant of record platforms vs Stripe',
    guide_slug: 'merchant-of-record-vs-stripe',
    url: `${SITE_ORIGIN}/guides/merchant-of-record-vs-stripe/`,
    data_json: `${SITE_ORIGIN}/guides/merchant-of-record-vs-stripe/data.json`,
    data_csv: `${SITE_ORIGIN}/guides/merchant-of-record-vs-stripe/data.csv`,
    status: 'live',
    keywords: ['merchant of record', 'mor', 'paddle', 'stripe', 'fastspring', 'whop', 'gumroad', 'checkout', 'saas billing', 'tax', 'vat', 'payments'],
  },
  {
    slug: 'payment-processors-where-stripe-is-not-available',
    title: 'Payment processors where Stripe is not available',
    guide_slug: 'stripe-not-available-in-my-country',
    url: `${SITE_ORIGIN}/guides/stripe-not-available-in-my-country/`,
    data_json: `${SITE_ORIGIN}/guides/stripe-not-available-in-my-country/data.json`,
    data_csv: `${SITE_ORIGIN}/guides/stripe-not-available-in-my-country/data.csv`,
    status: 'live',
    keywords: ['payments', 'stripe alternative', 'international payments', 'paypal', 'payoneer', 'dlocal', 'razorpay', 'xendit', 'emerging markets'],
  },
  {
    slug: 'ai-coding-assistants',
    title: 'AI coding tools for founders',
    guide_slug: 'ai-coding-tools-for-founders',
    url: `${SITE_ORIGIN}/guides/ai-coding-tools-for-founders/`,
    data_json: `${SITE_ORIGIN}/guides/ai-coding-tools-for-founders/data.json`,
    data_csv: `${SITE_ORIGIN}/guides/ai-coding-tools-for-founders/data.csv`,
    status: 'live',
    keywords: ['ai coding', 'coding agent', 'ide', 'cursor', 'claude code', 'copilot', 'windsurf', 'dev tools', 'developer tools', 'code generation', 'vibecoding'],
  },
  {
    slug: 'business-accounts-for-non-resident-founders',
    title: 'Business accounts for non-resident founders',
    guide_slug: 'business-account-for-remote-founders',
    url: `${SITE_ORIGIN}/guides/business-account-for-remote-founders/`,
    data_json: `${SITE_ORIGIN}/guides/business-account-for-remote-founders/data.json`,
    data_csv: `${SITE_ORIGIN}/guides/business-account-for-remote-founders/data.csv`,
    status: 'live',
    keywords: ['banking', 'business account', 'mercury', 'wise', 'airwallex', 'relay', 'payoneer', 'revolut', 'brex', 'fintech', 'treasury', 'usd account'],
  },
  {
    slug: 'community-platforms',
    title: 'Community platforms compared (Skool vs Circle vs Discord)',
    guide_slug: 'skool-vs-circle-vs-discord',
    url: `${SITE_ORIGIN}/guides/skool-vs-circle-vs-discord/`,
    data_json: `${SITE_ORIGIN}/guides/skool-vs-circle-vs-discord/data.json`,
    data_csv: `${SITE_ORIGIN}/guides/skool-vs-circle-vs-discord/data.csv`,
    status: 'live',
    keywords: ['community', 'skool', 'circle', 'discord', 'mighty networks', 'telegram', 'slack', 'membership', 'courses', 'creator'],
  },
  {
    slug: 'newsletter-and-email-marketing-platforms',
    title: 'Newsletter and email marketing platforms compared',
    guide_slug: 'newsletter-platforms-compared',
    url: `${SITE_ORIGIN}/guides/newsletter-platforms-compared/`,
    data_json: `${SITE_ORIGIN}/guides/newsletter-platforms-compared/data.json`,
    data_csv: `${SITE_ORIGIN}/guides/newsletter-platforms-compared/data.csv`,
    status: 'live',
    keywords: ['newsletter', 'email marketing', 'kit', 'convertkit', 'beehiiv', 'substack', 'ghost', 'mailchimp', 'brevo', 'resend', 'audience'],
  },
];

// Commercial tiers aligned 100% with remotebuilders.io/editorial-policy/.
export const PLACEMENT_TIERS = {
  fast_track: {
    id: 'fast_track',
    name: 'Index Fast-Track & Verified Vendor Fact Sheet',
    billing: 'annual',
    indicative_annual_usd: 399,
    bundle_discount_pct: 15,
    rank_guarantee: false,
    link_rel: 'sponsored',
    summary: 'Expedited 5-business-day editorial audit of verifiable public facts into a matching Remote Builders Index hub, CC BY 4.0 data.json/data.csv downloads, and quarterly fact rechecks. Zero effect on editorial rank or picks.',
    inclusions: [
      'Priority 5-business-day fact verification from published vendor URLs',
      'Inclusion in CC BY 4.0 data.json, data.csv, and /llms/guides/<slug>.txt',
      '"Facts confirmed by vendor, <date>" verification stamp',
      'Quarterly recheck priority so prices and limits stay fresh',
    ],
  },
  category_sponsor: {
    id: 'category_sponsor',
    name: 'Category Sponsor (Honest-Lane Spotlight)',
    billing: 'annual',
    indicative_annual_usd: 1500,
    bundle_discount_pct: 20,
    rank_guarantee: false,
    link_rel: 'sponsored',
    summary: 'Labelled "Sponsored Spotlight" box positioned outside the ranked list on a targeted Index comparison hub, with logo, editor-written honest-lane positioning, rel="sponsored" CTA, optional member perk callout, and copy refreshes any time.',
    inclusions: [
      'Labelled Sponsored Spotlight block outside the editorial ranking',
      'Honest-lane positioning drafted by Remote Builders editors and approved by buyer',
      'Logo and rel="sponsored" CTA link with copy refreshes any time',
      'Optional member perk highlight linked from the comparison page',
      'Locked annual renewal price (cancel any time before renewal)',
    ],
  },
  commissioned_comparison: {
    id: 'commissioned_comparison',
    name: 'Commissioned Head-to-Head or Alternatives Dossier',
    billing: 'annual',
    indicative_annual_usd: 3500,
    bundle_discount_pct: 15,
    rank_guarantee: false,
    link_rel: 'sponsored',
    summary: 'Vendor-funded deep-dive comparison or alternatives page built on the Remote Builders Index evidence standard (dated sources, worked costs, quotes, FAQPage schema, CSV/JSON downloads, /llms/ twin) with explicit funding disclosure and independent methodology.',
    inclusions: [
      'Dedicated comparison or alternatives page built on the Index evidence schema',
      'Downloadable CC BY 4.0 data.json and data.csv + /llms/ plain-text twin',
      'Quarterly fact rechecks so dates and prices stay current',
      'Explicit funding disclosure; methodology and verdict remain editorially independent',
    ],
  },
  data_partner: {
    id: 'data_partner',
    name: 'Stack Survey & Community Data Partner',
    billing: 'annual',
    indicative_annual_usd: 7500,
    bundle_discount_pct: 10,
    rank_guarantee: false,
    link_rel: 'sponsored',
    summary: 'Co-fund a category in the twice-yearly Remote Builders Stack Survey plus multi-hub Category Sponsor placements, member perk distribution, newsletter feature, and Bali or online founder sessions.',
    inclusions: [
      'Named data partner credit on a Stack Survey category report (methodology stays independent)',
      'Up to 3 Category Sponsor Honest-Lane Spotlights across a topic cluster',
      'Featured member perk and newsletter / portal spotlight',
      'Optional founder workshop or Bali chapter co-host slot',
    ],
  },
};

export const AGENCY_PROGRAM = {
  commission_pct: 20,
  commission_recurring: true,
  free_draft_daily_limit: 20,
  rules: [
    'Agencies can stage rich free directory profiles for founder clients via API or MCP.',
    'Every free directory profile still requires 1-click verification by the actual founder (domain email or /.well-known/remotebuilders.txt) before publishing.',
    'Deep key_links are strictly locked to the founder company verified root domain.',
    'Verified agency partners earn 20% recurring annual referral commission (or wholesale discount) on Tier 2 to 4 Index sponsorships they introduce.',
  ],
};

export const EDITORIAL_RULES = {
  policy_url: `${SITE_ORIGIN}/editorial-policy/`,
  methodology_url: `${SITE_ORIGIN}/methodology/`,
  summary: [
    'Rank cannot be bought: scores and picks come solely from dated, sourced facts and published rules.',
    'Paid placements sit outside ranked lists, clearly labelled Sponsored, with rel="sponsored".',
    'Vendors can submit verifiable public facts (with source URL and quote <= 25 words) for free any time; editors control all wording.',
    'Directory badges are 100% optional and never required for listing, ranking, or link attributes.',
  ],
};
