// Stateless Streamable HTTP MCP (JSON-RPC 2.0) protocol engine.
// Exposes 6 ultra-lean polymorphic tools (<1,000 schema tokens total), 4 resources, and 2 built-in prompts.

import {
  AGENCY_PROGRAM,
  ALLOWED_REVIEW_HOSTS,
  ALLOWED_SAME_AS_HOSTS,
  BUSINESS_SIZES,
  BUSINESS_TYPES,
  CAN_HELP_CHOICES,
  EDITORIAL_RULES,
  INDUSTRIES,
  MCP_ORIGIN,
  PLACEMENT_TIERS,
  PUBLIC_LOOKING_FOR,
  SERVER_NAME,
  SERVER_VERSION,
  SITE_ORIGIN,
} from './constants.mjs';
import {
  getComparisonData,
  getIndexInventory,
  getProfileDetail,
  matchIndexCategories,
  searchRemoteBuilders,
} from './data.mjs';
import { validateIndexFactSubmission } from './index-facts.mjs';
import { listPlacementInventory, quotePlacement, validatePlacementRequest } from './placements.mjs';
import {
  lookupDraftByToken,
  lookupPlacementByToken,
  persistIndexFactSubmission,
  persistPlacementInquiry,
  persistProfileDraft,
  resolveAgencyPartner,
  resolveDeviceToken,
  updateLiveMemberProfile,
} from './storage.mjs';
import { pingIndexNow } from './live-profile.mjs';
import { validateProfileDraft } from './validate.mjs';

export const MCP_PROTOCOL_LATEST = '2026-07-28';
export const SUPPORTED_PROTOCOL_VERSIONS = [MCP_PROTOCOL_LATEST, '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MCP_META_PREFIX = 'io.modelcontextprotocol/';

const READ_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const STAGE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const MANAGE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const PLACEMENT_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

// Compact schema with mandatory MCP tool titles and readOnlyHint/destructiveHint annotations (Claude Connectors ready).
export const MCP_TOOLS = [
  {
    name: 'rb_guide',
    title: 'Load Remote Builders schemas & policy',
    description: 'Get Remote Builders schemas, validation rules, and step-by-step playbooks for founder profiles, Index fact corrections, or paid sponsorships.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', enum: ['profile', 'correction', 'sponsor'], description: 'Playbook topic to load.' },
      },
      required: ['topic'],
    },
    annotations: READ_ANNOTATIONS,
  },
  {
    name: 'rb_search',
    title: 'Search directory, comparisons & inventory',
    description: 'Search Remote Builders directory profiles, Index comparison datasets (CC BY 4.0), startup perks, upcoming events, or sponsorship inventory.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['directory', 'comparisons', 'perks', 'events', 'inventory'] },
        q: { type: 'string', description: 'Keyword, category slug, or company name.' },
        city: { type: 'string', description: 'City filter for directory search.' },
        industry: { type: 'string', description: 'Industry filter for directory search.' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: ['scope'],
    },
    annotations: READ_ANNOTATIONS,
  },
  {
    name: 'rb_profile_draft',
    title: 'Validate or stage a founder profile',
    description: 'Validate (dry_run=true) or stage (dry_run=false) a rich founder directory profile with 0-100 score, JSON-LD, AEO comparison gap diagnostic, and 1-click claim URL.',
    inputSchema: {
      type: 'object',
      properties: {
        dry_run: { type: 'boolean', description: 'True validates and scores without staging; false stages a founder claim draft.' },
        verify_urls: { type: 'boolean', description: 'Check live HTTP reachability of website and key_links.' },
        profile: {
          type: 'object',
          description: 'Founder profile payload: company, website, founder, founder_email, tagline, who_its_for, about, about_you, city, industry, business_type, business_size, linkedin, can_help, looking_for, key_facts, best_for, faq, key_links (same root domain), cta, org_same_as, ratings, ratings_checked, quotes, quotes_source.',
          required: ['company', 'website'],
        },
      },
      required: ['profile'],
    },
    annotations: STAGE_ANNOTATIONS,
  },
  {
    name: 'rb_profile_manage',
    title: 'Lookup, check status, or update profile',
    description: 'Fetch a live profile by slug, check a staged draft by draft_token, or update your claimed profile with action="update" (requires Bearer device token).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'status', 'update'] },
        slug: { type: 'string', description: 'Live directory slug (e.g. lachlan-mcritchie).' },
        draft_token: { type: 'string', description: 'Claim token returned by rb_profile_draft.' },
        profile: { type: 'object', description: 'Updated profile payload when action="update".' },
        verify_urls: { type: 'boolean' },
      },
    },
    annotations: MANAGE_ANNOTATIONS,
  },
  {
    name: 'rb_index_fact',
    title: 'Submit a verifiable vendor fact update',
    description: 'Submit a free, verifiable vendor fact correction (with public source URL and verbatim quote <= 25 words) for a Remote Builders Index comparison page.',
    inputSchema: {
      type: 'object',
      properties: {
        category_slug: { type: 'string' },
        product_name: { type: 'string' },
        field_key: { type: 'string' },
        proposed_value: { type: 'string' },
        source_url: { type: 'string' },
        quote: { type: 'string', description: 'Verbatim quote (3 to 25 words) copied from source_url.' },
        submitter_email: { type: 'string' },
      },
      required: ['category_slug', 'product_name', 'field_key', 'proposed_value', 'source_url', 'quote', 'submitter_email'],
    },
    annotations: STAGE_ANNOTATIONS,
  },
  {
    name: 'rb_placement',
    title: 'Browse, quote, or request sponsorship',
    description: 'Discover Remote Builders Index sponsorship inventory, quote annual bundles, stage a commercial placement brief, or check booking status.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['inventory', 'quote', 'request', 'status'] },
        category: { type: 'string' },
        tier: { type: 'string', enum: ['fast_track', 'category_sponsor', 'commissioned_comparison', 'data_partner'] },
        company: { type: 'string' },
        website: { type: 'string' },
        contact_email: { type: 'string' },
        target_categories: { type: 'array', items: { type: 'string' } },
        proposed_honest_lane: { type: 'string' },
        perk_offer: { type: 'string' },
        is_agency: { type: 'boolean' },
        inquiry_token: { type: 'string' },
      },
      required: ['action'],
    },
    annotations: PLACEMENT_ANNOTATIONS,
  },
];

export const MCP_RESOURCES = [
  {
    uri: 'remotebuilders://directory/profiles',
    name: 'Remote Builders Founder Directory Feed',
    description: 'Public JSON feed of live Remote Builders founder profiles.',
    mimeType: 'application/json',
  },
  {
    uri: 'remotebuilders://index/editorial-policy',
    name: 'Remote Builders Editorial Policy & Methodology',
    description: 'Published rules on editorial independence, evidence standards, and sponsored disclosures.',
    mimeType: 'application/json',
  },
  {
    uri: 'remotebuilders://partners/inventory',
    name: 'Remote Builders Index Sponsorship Inventory',
    description: 'Live and planned comparison categories, tiers, and Agency Partner terms.',
    mimeType: 'application/json',
  },
  {
    uri: 'remotebuilders://guide/profile',
    name: '10/10 Founder Profile Schema & Scoring Guide',
    description: 'Fields, constraints, and anti-spam rules for Remote Builders directory profiles.',
    mimeType: 'application/json',
  },
];

export const MCP_PROMPTS = [
  {
    name: 'build-my-founder-profile',
    description: 'Inspect the user codebase and website, draft a 95+/100 Remote Builders founder directory profile, validate it, and produce a 1-click founder claim link.',
    arguments: [
      { name: 'website', description: 'Company HTTPS URL', required: true },
      { name: 'founder_email', description: 'Founder email address for claiming', required: false },
    ],
  },
  {
    name: 'audit-aeo-index-fit',
    description: 'Check which Remote Builders Index comparison pages cover the user product, audit factual accuracy, and inspect Fast-Track or Sponsored Spotlight options.',
    arguments: [
      { name: 'company', description: 'Product or company name', required: true },
      { name: 'category_keywords', description: 'Product category keywords', required: true },
    ],
  },
];

const TOPIC_ALIASES = {
  overview: 'profile',
  profiles: 'profile',
  verification: 'profile',
  index: 'correction',
  facts: 'correction',
  corrections: 'correction',
  placements: 'sponsor',
  placement: 'sponsor',
  partners: 'sponsor',
  sponsorship: 'sponsor',
  sponsorships: 'sponsor',
};

export function buildGuide(topic = 'profile') {
  const canonicalTopic = TOPIC_ALIASES[String(topic ?? 'profile').trim().toLowerCase()] ?? String(topic ?? 'profile').trim().toLowerCase();
  if (canonicalTopic === 'correction') {
    return {
      topic: 'correction',
      title: 'Free Vendor Right-of-Reply (Remote Builders Index)',
      editorial_rules: EDITORIAL_RULES,
      requirements: [
        'Every correction requires a public https:// source_url and a verbatim quote of 3 to 25 words from that page.',
        'Vendors supply verifiable facts, never editorial prose or rank changes.',
        'Call rb_index_fact (or POST /v1/index/corrections) to verify the quote live and queue it for editorial review.',
      ],
    };
  }
  if (canonicalTopic === 'sponsor') {
    return {
      topic: 'sponsor',
      title: 'Remote Builders Paid AEO, Comparison & Index Sponsorships',
      partners_url: `${SITE_ORIGIN}/partners/`,
      editorial_rules: EDITORIAL_RULES,
      tiers: Object.values(PLACEMENT_TIERS),
      agency_partner_program: AGENCY_PROGRAM,
      workflow: [
        '1. Call rb_placement(action="inventory") to view live and planned comparison hubs.',
        '2. Call rb_placement(action="quote", tier=..., target_categories=[...], website=...) to estimate annual bundle pricing.',
        '3. Call rb_placement(action="request", ...) with proposed_honest_lane and contact_email to queue editorial review and Stripe Payment Link issuance.',
      ],
    };
  }
  return {
    topic: 'profile',
    title: 'Build a 10/10 Remote Builders Founder Directory Profile (Free)',
    directory_url: `${SITE_ORIGIN}/directory/`,
    mcp_endpoint: `${MCP_ORIGIN}/mcp`,
    rules: [
      'Free for real founders; optional member badges are never tied to listing, rank, or link attributes.',
      'Reach 80+/100 strength score and 120+ original words for Google indexation.',
      'key_links (up to 8) and cta MUST stay on the exact same root domain as website.',
      'org_same_as (up to 8) accepts only canonical public entity profiles (LinkedIn, GitHub, X, YouTube, G2, Capterra, Trustpilot, Crunchbase, Product Hunt, TrustMRR, etc.).',
      'No unverified member counts, no "largest/biggest" claims, no emails/phone numbers/chat invites inside public copy, and no en/em dashes.',
      'Publishing always requires 1-click founder verification via work email or /.well-known/remotebuilders.txt.',
    ],
    enums: {
      business_types: BUSINESS_TYPES,
      industries: INDUSTRIES,
      business_sizes: BUSINESS_SIZES,
      can_help_suggestions: CAN_HELP_CHOICES,
      looking_for_allowed: PUBLIC_LOOKING_FOR,
      allowed_same_as_hosts: [...ALLOWED_SAME_AS_HOSTS],
      allowed_review_hosts: [...ALLOWED_REVIEW_HOSTS],
    },
    workflow: [
      '1. Inspect the founder repo (README, package.json, docs) and live website to extract concrete facts, use cases, FAQs, deep links, and public review ratings.',
      '2. Call rb_profile_draft(dry_run=true, verify_urls=true, profile={...}) and fix every error or missing_for_100 item until score >= 90.',
      '3. Call rb_profile_draft(dry_run=false, profile={...}) to generate the 1-click founder claim_url and optional /.well-known/remotebuilders.txt domain proof token.',
      '4. Hand the claim_url to the founder so they verify, publish, and unlock Remote Builders chat, intros, and perks.',
    ],
  };
}

function hasWholeTerm(text, query) {
  const q = String(query ?? '').trim();
  if (!q) return false;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(String(text ?? ''));
}

async function buildAeoDiagnostic(normalized, matchingCategories, fetchImpl) {
  const companyName = String(normalized?.company ?? '').trim();
  const needle = companyName.toLowerCase();
  let host = '';
  try {
    host = new URL(normalized.website).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    host = '';
  }

  const coverageGaps = [];
  for (const cat of matchingCategories) {
    let companyInDataset = null;
    if (needle && cat.slug) {
      const comp = await getComparisonData(cat.slug, fetchImpl).catch(() => ({ found: false, data: null }));
      if (comp?.found && comp.data) {
        const hay = JSON.stringify(comp.data);
        companyInDataset = hasWholeTerm(hay, companyName) || (host ? hasWholeTerm(hay, host) : false);
      }
    }
    coverageGaps.push({
      category_slug: cat.slug,
      title: cat.title,
      comparison_url: cat.url,
      status: cat.status ?? 'live',
      company_in_dataset: companyInDataset,
      free_fact_action: {
        tool: 'rb_index_fact',
        rest: `${MCP_ORIGIN}/v1/index/corrections`,
        note: 'Submit verifiable public pricing or spec updates (public source_url + <= 25-word verbatim quote) for free.',
      },
      paid_options: [
        { tier: 'fast_track', annual_usd: PLACEMENT_TIERS.fast_track.indicative_annual_usd, label: 'Expedited 5-day fact audit + quarterly freshness SLA (no rank guarantee)' },
        { tier: 'category_sponsor', annual_usd: PLACEMENT_TIERS.category_sponsor.indicative_annual_usd, label: 'Labelled Sponsored Spotlight outside ranked list (rel="sponsored")' },
      ],
    });
  }

  return {
    matched_hubs_count: coverageGaps.length,
    coverage_gaps: coverageGaps,
    ...(coverageGaps.length === 0
      ? {
          custom_comparison_option: {
            tier: 'commissioned_comparison',
            annual_usd: PLACEMENT_TIERS.commissioned_comparison.indicative_annual_usd,
            note: 'No existing Index comparison hub matched this profile yet. Vendors can fund a new independent comparison dossier built on dated public sources and CC BY 4.0 datasets (verdict stays independent).',
          },
        }
      : {}),
    agency_commission_pct: AGENCY_PROGRAM.commission_pct,
    quote_tool: 'rb_placement',
    partners_url: `${SITE_ORIGIN}/partners/`,
    editorial_policy: EDITORIAL_RULES.policy_url,
  };
}

export async function executeTool(name, args = {}, { agencyKey = null, authHeader = null, env = process.env, fetchImpl = fetch } = {}) {
  if (name === 'rb_guide') {
    return buildGuide(args.topic || 'profile');
  }

  if (name === 'rb_search') {
    if (args.scope === 'inventory') {
      return await listPlacementInventory({ category: args.q || '' }, fetchImpl);
    }
    return await searchRemoteBuilders(
      {
        scope: args.scope || 'directory',
        q: args.q || '',
        city: args.city || '',
        industry: args.industry || '',
        limit: args.limit || 15,
      },
      fetchImpl,
    );
  }

  if (name === 'rb_profile_draft') {
    const dryRun = args.dry_run !== false; // default safe dry_run=true unless explicitly false
    const verifyUrls = Boolean(args.verify_urls);
    const validation = await validateProfileDraft(args.profile ?? args, { verifyUrls, fetchImpl });
    const inv = await getIndexInventory(fetchImpl);
    const matching_index_categories = matchIndexCategories(
      [
        validation.normalized.company,
        validation.normalized.tagline,
        validation.normalized.who_its_for,
        validation.normalized.about,
        ...(validation.normalized.best_for ?? []),
      ],
      inv,
    );
    const aeo_diagnostic = await buildAeoDiagnostic(validation.normalized, matching_index_categories, fetchImpl);

    if (dryRun || !validation.ok) {
      return {
        mode: 'dry_run',
        ...validation,
        matching_index_categories,
        aeo_diagnostic,
      };
    }

    const agencyPartner = await resolveAgencyPartner(agencyKey, { env, fetchImpl });
    const staged = await persistProfileDraft(validation, { agencyPartner, env, fetchImpl });
    return {
      mode: 'staged',
      ...validation,
      ...staged,
      matching_index_categories,
      aeo_diagnostic,
    };
  }

  if (name === 'rb_profile_manage') {
    const updatePayload = args.profile ?? args.updates;
    if (args.action === 'update' || updatePayload) {
      const device = await resolveDeviceToken(authHeader, { env, fetchImpl });
      if (!device) {
        return {
          ok: false,
          status: 401,
          error: 'Valid founder Bearer token required to update a live profile. Use the CLI login command in https://remotebuilders.io/mcp/ to authorise this device.',
        };
      }
      const validation = await validateProfileDraft(updatePayload ?? {}, {
        verifyUrls: Boolean(args.verify_urls),
        fetchImpl,
      });
      if (!validation.ok) {
        return { ok: false, status: 422, ...validation };
      }
      const updated = await updateLiveMemberProfile(
        device.member_id,
        args.slug || validation.normalized.slug,
        validation,
        { env, fetchImpl },
      );
      if (!updated.updated) {
        return { ok: false, status: updated.status || 400, ...updated };
      }
      const indexnow = await pingIndexNow(updated.slug, { env, fetchImpl });
      return { ok: true, ...updated, indexnow };
    }
    const draftToken = args.draft_token || args.token;
    if (draftToken) {
      const draft = await lookupDraftByToken(draftToken, { env, fetchImpl });
      if (!draft) {
        return {
          found: false,
          message: 'No staged draft found for that draft_token (it may have expired, or database staging 0051 is not yet enabled).',
        };
      }
      return {
        found: true,
        draft,
        live_profile_url: draft.status === 'claimed' ? `${SITE_ORIGIN}/directory/${draft.slug}/` : null,
      };
    }
    if (args.slug) {
      const profile = await getProfileDetail(args.slug, fetchImpl);
      if (!profile) {
        return { found: false, slug: args.slug, directory_url: `${SITE_ORIGIN}/directory/` };
      }
      return {
        found: true,
        profile,
        profile_url: `${SITE_ORIGIN}/directory/${profile.slug}/`,
        markdown_url: `${SITE_ORIGIN}/directory/${profile.slug}.md`,
        optional_member_badge: `<a href="${SITE_ORIGIN}/directory/${profile.slug}/"><img src="${SITE_ORIGIN}/assets/member-badge.svg" alt="Member of Remote Builders" width="180" height="48"></a>`,
        badge_note: 'Optional only; nothing on Remote Builders depends on adding the badge.',
      };
    }
    return { error: 'Provide either slug (live profile lookup) or draft_token (staged draft status).' };
  }

  if (name === 'rb_index_fact') {
    const checked = await validateIndexFactSubmission(args, { verifyQuote: true, fetchImpl });
    if (!checked.ok) return checked;
    const saved = await persistIndexFactSubmission(checked, { env, fetchImpl });
    return { ...checked, ...saved };
  }

  if (name === 'rb_placement') {
    const action = args.action || 'inventory';
    if (action === 'inventory') {
      return await listPlacementInventory({ category: args.category || '' }, fetchImpl);
    }
    if (action === 'quote') {
      return await quotePlacement(args, fetchImpl);
    }
    if (action === 'request') {
      const agencyPartner = await resolveAgencyPartner(agencyKey, { env, fetchImpl });
      const validated = await validatePlacementRequest(
        { ...args, agency_partner_id: agencyPartner?.id ?? null },
        fetchImpl,
      );
      if (!validated.ok) return validated;
      const saved = await persistPlacementInquiry(validated, { agencyPartner, env, fetchImpl });
      return { ok: true, ...validated, ...saved };
    }
    if (action === 'status') {
      const token = args.inquiry_token || args.request_id || '';
      const row = await lookupPlacementByToken(token, { env, fetchImpl });
      if (!row) {
        return { found: false, message: 'No placement inquiry found for that inquiry_token.' };
      }
      return { found: true, inquiry: row };
    }
    return { error: `Unknown rb_placement action "${action}". Use inventory, quote, request, or status.` };
  }

  throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
}

export async function readResource(uri, { fetchImpl = fetch } = {}) {
  if (uri === 'remotebuilders://directory/profiles') {
    const items = await searchRemoteBuilders({ scope: 'directory', limit: 50 }, fetchImpl);
    return { uri, mimeType: 'application/json', text: JSON.stringify(items, null, 2) };
  }
  if (uri === 'remotebuilders://index/editorial-policy') {
    return { uri, mimeType: 'application/json', text: JSON.stringify(EDITORIAL_RULES, null, 2) };
  }
  if (uri === 'remotebuilders://partners/inventory') {
    const inv = await listPlacementInventory({}, fetchImpl);
    return { uri, mimeType: 'application/json', text: JSON.stringify(inv, null, 2) };
  }
  if (uri === 'remotebuilders://guide/profile') {
    return { uri, mimeType: 'application/json', text: JSON.stringify(buildGuide('profile'), null, 2) };
  }
  if (uri.startsWith('remotebuilders://comparisons/')) {
    const slug = uri.slice('remotebuilders://comparisons/'.length);
    const comp = await getComparisonData(slug, fetchImpl);
    return { uri, mimeType: 'application/json', text: JSON.stringify(comp, null, 2) };
  }
  throw Object.assign(new Error(`Resource not found: ${uri}`), { code: -32002 });
}

export function getPrompt(name, args = {}) {
  if (name === 'build-my-founder-profile') {
    const site = args.website || '<founder-website>';
    const email = args.founder_email ? `Founder email: ${args.founder_email}.` : 'Ask the founder for their work email before final staging.';
    return {
      description: 'Build a verified 10/10 Remote Builders founder directory profile.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Build a complete, accurate Remote Builders founder directory profile for ${site}. ${email}\n1. Call rb_guide(topic="profile") first.\n2. Inspect the local codebase (README, package.json, landing copy) and ${site} for real facts, ideal users, 4-6 FAQs, 4-6 same-domain key_links, and public social/review org_same_as links.\n3. Call rb_profile_draft(dry_run=true, verify_urls=true, profile={...}) and refine until strength_score >= 90 with zero errors.\n4. Once the founder confirms, call rb_profile_draft(dry_run=false, profile={...}) and present the 1-click claim_url and /.well-known/remotebuilders.txt verification token.`,
          },
        },
      ],
    };
  }
  if (name === 'audit-aeo-index-fit') {
    return {
      description: 'Audit Remote Builders Index comparison coverage and sponsorship options.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Audit Remote Builders Index coverage for ${args.company || 'our product'} (${args.category_keywords || 'category'}).\n1. Call rb_search(scope="comparisons", q="${args.category_keywords || ''}") and rb_placement(action="inventory", category="${args.category_keywords || ''}").\n2. Check if ${args.company || 'the product'} is listed and whether any pricing/feature facts need a free rb_index_fact correction.\n3. Run rb_placement(action="quote", ...) across relevant categories to compare Fast-Track Fact Verification and Category Sponsor options, respecting Remote Builders' editorial policy (rank cannot be bought, paid links use rel="sponsored").`,
          },
        },
      ],
    };
  }
  throw Object.assign(new Error(`Prompt not found: ${name}`), { code: -32602 });
}

const SERVER_INFO = {
  name: SERVER_NAME,
  version: SERVER_VERSION,
  title: 'Remote Builders MCP',
  websiteUrl: `${SITE_ORIGIN}/mcp/`,
};

const SERVER_CAPABILITIES = {
  tools: { listChanged: false },
  resources: { listChanged: false },
  prompts: { listChanged: false },
};

const SERVER_INSTRUCTIONS =
  'Remote Builders MCP connects founders, developers, and agencies to the Remote Builders founder directory (free rich profiles with JSON-LD & llms.txt + AEO comparison gap diagnostic) and Remote Builders Index comparisons (free vendor fact corrections + labelled paid sponsorships). Start with rb_guide or rb_search.';

const CACHE_HINT = { ttlMs: 3600 * 1000, cacheScope: 'public' };
const LEGACY_VERSIONS = SUPPORTED_PROTOCOL_VERSIONS.filter(v => v !== MCP_PROTOCOL_LATEST);

export async function handleJsonRpcMessage(msg, ctx = {}) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: msg?.id ?? null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' },
    };
  }

  const isNotification = msg.id === undefined || msg.id === null;
  if (msg.method.startsWith('notifications/')) {
    return null; // MCP Streamable HTTP returns 202 Accepted for notifications
  }

  const params = msg.params ?? {};
  const meta = params._meta ?? {};
  const metaVersion = meta[`${MCP_META_PREFIX}protocolVersion`];
  const headerVersion = ctx.protocolVersionHeader || null;
  const isV2026 =
    msg.method === 'server/discover' ||
    metaVersion === MCP_PROTOCOL_LATEST ||
    (metaVersion !== undefined && !LEGACY_VERSIONS.includes(metaVersion)) ||
    (headerVersion === MCP_PROTOCOL_LATEST);

  if (isV2026 && metaVersion !== undefined && metaVersion !== MCP_PROTOCOL_LATEST) {
    return isNotification
      ? null
      : {
          jsonrpc: '2.0',
          id: msg.id,
          error: {
            code: -32022,
            message: 'Unsupported protocol version',
            data: { supported: SUPPORTED_PROTOCOL_VERSIONS, requested: metaVersion },
          },
        };
  }

  const wrapResult = res =>
    isV2026
      ? { resultType: 'complete', ...res, _meta: { [`${MCP_META_PREFIX}serverInfo`]: SERVER_INFO } }
      : res;

  try {
    let result;
    if (msg.method === 'server/discover') {
      result = {
        supportedVersions: SUPPORTED_PROTOCOL_VERSIONS,
        capabilities: SERVER_CAPABILITIES,
        instructions: SERVER_INSTRUCTIONS,
        ...CACHE_HINT,
      };
    } else if (msg.method === 'initialize') {
      const requested = params.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : '2025-11-25';
      result = {
        protocolVersion,
        capabilities: SERVER_CAPABILITIES,
        serverInfo: SERVER_INFO,
        instructions: SERVER_INSTRUCTIONS,
      };
    } else if (msg.method === 'ping') {
      result = {};
    } else if (msg.method === 'tools/list') {
      result = { tools: MCP_TOOLS, ...(isV2026 ? CACHE_HINT : {}) };
    } else if (msg.method === 'tools/call') {
      const toolName = params.name;
      const toolArgs = params.arguments ?? {};
      const data = await executeTool(toolName, toolArgs, ctx);
      const isError = Boolean(data?.error) || data?.ok === false;
      result = {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        structuredContent: data,
        ...(isError ? { isError: true } : {}),
      };
    } else if (msg.method === 'resources/list') {
      result = { resources: MCP_RESOURCES, ...(isV2026 ? CACHE_HINT : {}) };
    } else if (msg.method === 'resources/read') {
      const content = await readResource(params.uri ?? '', ctx);
      result = { contents: [content] };
    } else if (msg.method === 'prompts/list') {
      result = { prompts: MCP_PROMPTS, ...(isV2026 ? CACHE_HINT : {}) };
    } else if (msg.method === 'prompts/get') {
      result = getPrompt(params.name ?? '', params.arguments ?? {});
    } else {
      return isNotification
        ? null
        : { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
    }

    return isNotification ? null : { jsonrpc: '2.0', id: msg.id, result: wrapResult(result) };
  } catch (err) {
    return isNotification
      ? null
      : {
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: err?.code ?? -32603, message: err?.message ?? 'Internal server error' },
        };
  }
}
