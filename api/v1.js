// Vercel serverless router for /v1/* (proxied at https://remotebuilders.io/api/agent/*).
// 1-to-1 zero-install REST mirror of the 6 Remote Builders MCP tools plus live profile, agency stats, and Stripe webhook.

import { MCP_ORIGIN, SERVER_NAME, SERVER_VERSION, SITE_ORIGIN } from '../lib/constants.mjs';
import { getProfileDetail } from '../lib/data.mjs';
import {
  checkRateLimit,
  clientIp,
  readJsonBody,
  readRawBody,
  sendEmpty,
  sendJson,
  sendText,
} from '../lib/http.mjs';
import { renderLiveProfileHtml, renderLiveProfileMarkdown } from '../lib/live-profile.mjs';
import { executeTool } from '../lib/mcp-protocol.mjs';
import {
  fetchLiveSupabaseProfile,
  getAgencyPartnerStats,
  markPlacementPaid,
  resolveAgencyPartner,
} from '../lib/storage.mjs';
import { extractStripePaymentRef, verifyStripeSignature } from '../lib/stripe.mjs';

function normalizeLiveProfileRow(row) {
  if (!row) return null;
  return {
    slug: row.slug,
    company: row.company || row.business || row.business_name || '',
    website: row.website || '',
    founder: row.founder || row.name || row.display_name || null,
    tagline: row.tagline || row.one_liner || '',
    who_its_for: row.who_its_for || '',
    about: row.about || row.overview || '',
    about_you: row.about_you || row.about_me || '',
    city: row.city || '',
    industry: row.industry || '',
    business_size: row.business_size || '',
    linkedin: row.linkedin || null,
    can_help: row.can_help || [],
    ugc_links: row.ugc_links ?? null,
    editorial_link_status: row.editorial_link_status || null,
    rich_extras: row.rich_extras || null,
  };
}

export default async function handler(req, res, { env = process.env, fetchImpl = fetch } = {}) {
  if (req.method === 'OPTIONS') return sendEmpty(res, 204);

  const url = new URL(req.url, MCP_ORIGIN);
  const routeParam = url.searchParams.get('route');
  const route = (routeParam ?? url.pathname.replace(/^\/(v1|api\/v1|api\/agent)\//, '')).replace(/^\/+|\/+$/g, '');

  const ctx = {
    agencyKey: req.headers?.['x-rb-agency-key'] || null,
    authHeader: req.headers?.authorization || null,
    env,
    fetchImpl,
  };

  // Health probe
  if (req.method === 'GET' && (route === '' || route === 'health')) {
    return sendJson(res, 200, {
      ok: true,
      service: SERVER_NAME,
      version: SERVER_VERSION,
      mcp_endpoint: `${MCP_ORIGIN}/mcp`,
      docs: `${SITE_ORIGIN}/mcp/`,
      partners: `${SITE_ORIGIN}/partners/`,
      storage_ready: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY),
      stripe_webhook_ready: Boolean(env.STRIPE_WEBHOOK_SECRET),
    });
  }

  // POST /v1/webhooks/stripe: server-to-server signed webhook; reads exact raw body before JSON parsing.
  if (req.method === 'POST' && route === 'webhooks/stripe') {
    try {
      if (!env.STRIPE_WEBHOOK_SECRET) {
        return sendJson(res, 503, { ok: false, error: 'Stripe webhook secret is not configured.' });
      }
      const rawBody = await readRawBody(req, 256 * 1024);
      const sig = verifyStripeSignature(rawBody, req.headers?.['stripe-signature'], env.STRIPE_WEBHOOK_SECRET);
      if (!sig.ok) {
        return sendJson(res, 400, { ok: false, error: sig.error });
      }
      let event;
      try {
        event = JSON.parse(rawBody);
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON webhook payload.' });
      }
      const paymentRef = extractStripePaymentRef(event);
      if (!paymentRef) {
        return sendJson(res, 200, { ok: true, ignored: true, event_type: event?.type || null });
      }
      const result = await markPlacementPaid(paymentRef, { env, fetchImpl });
      return sendJson(res, 200, { ok: true, event_type: paymentRef.event_type, ...result });
    } catch (err) {
      return sendJson(res, err.status || 500, { ok: false, error: err.message || 'Webhook processing error.' });
    }
  }

  // Rate limit write routes more strictly than reads.
  const isWrite = req.method === 'POST' || req.method === 'PATCH';
  const rl = checkRateLimit(`rest:${isWrite ? 'w' : 'r'}:${clientIp(req)}`, {
    limit: isWrite ? (ctx.agencyKey ? 60 : 20) : 120,
    windowMs: 60 * 60 * 1000,
  });
  if (!rl.ok) {
    return sendJson(res, 429, { ok: false, error: `Rate limit exceeded. Retry in ${rl.reset_seconds}s.` });
  }

  try {
    // GET /v1/guide?topic=profile|correction|sponsor
    if (req.method === 'GET' && route === 'guide') {
      const data = await executeTool('rb_guide', { topic: url.searchParams.get('topic') || 'profile' }, ctx);
      return sendJson(res, 200, data);
    }

    // GET /v1/search?scope=directory|comparisons|perks|events|inventory&q=...
    if (req.method === 'GET' && route === 'search') {
      const data = await executeTool(
        'rb_search',
        {
          scope: url.searchParams.get('scope') || 'directory',
          q: url.searchParams.get('q') || '',
          city: url.searchParams.get('city') || '',
          industry: url.searchParams.get('industry') || '',
          limit: Number(url.searchParams.get('limit')) || 15,
        },
        ctx,
      );
      return sendJson(res, data.error ? 400 : 200, data);
    }

    // POST /v1/profiles/draft
    if (req.method === 'POST' && route === 'profiles/draft') {
      const body = await readJsonBody(req, 128 * 1024);
      const profile = body.profile ?? body;
      const dry_run = body.dry_run !== undefined ? Boolean(body.dry_run) : body.dryRun !== undefined ? Boolean(body.dryRun) : false;
      const verify_urls = Boolean(body.verify_urls ?? body.verifyUrls ?? false);
      const data = await executeTool('rb_profile_draft', { profile, dry_run, verify_urls }, ctx);
      return sendJson(res, data.ok ? (dry_run ? 200 : 201) : 422, data);
    }

    // GET /v1/profiles/status?draft_token=...
    if (req.method === 'GET' && route === 'profiles/status') {
      const data = await executeTool(
        'rb_profile_manage',
        { draft_token: url.searchParams.get('draft_token') || url.searchParams.get('token') || '' },
        ctx,
      );
      return sendJson(res, data.found ? 200 : 404, data);
    }

    // GET /v1/profiles/:slug
    if (req.method === 'GET' && route.startsWith('profiles/') && route.split('/').length === 2) {
      const slug = route.split('/')[1];
      const data = await executeTool('rb_profile_manage', { slug }, ctx);
      return sendJson(res, data.found ? 200 : 404, data);
    }

    // PATCH /v1/profiles/:slug (requires RFC 8628 founder Bearer token)
    if (req.method === 'PATCH' && route.startsWith('profiles/') && route.split('/').length === 2) {
      const slug = route.split('/')[1];
      const body = await readJsonBody(req, 128 * 1024);
      const data = await executeTool(
        'rb_profile_manage',
        {
          action: 'update',
          slug,
          profile: body.profile ?? body,
          verify_urls: Boolean(body.verify_urls ?? body.verifyUrls ?? false),
        },
        ctx,
      );
      const extraHeaders =
        data.status === 401 ? { 'WWW-Authenticate': 'Bearer realm="remote-builders", error="invalid_token"' } : {};
      return sendJson(res, data.ok ? 200 : data.status || 422, data, extraHeaders);
    }

    // GET /v1/live-profile/:slug[.md|.json]: edge-cached instant profile renderer
    if (req.method === 'GET' && route.startsWith('live-profile/') && route.split('/').length === 2) {
      const rawSeg = route.split('/')[1];
      const match = /^([a-z0-9-]+?)(?:\.(md|json))?$/i.exec(rawSeg);
      if (!match) return sendJson(res, 400, { ok: false, error: 'Invalid profile slug.' });
      const slug = match[1].toLowerCase();
      const format = (match[2] || url.searchParams.get('format') || 'html').toLowerCase();

      const liveRow = (await fetchLiveSupabaseProfile(slug, { env, fetchImpl })) || (await getProfileDetail(slug, fetchImpl));
      const profile = normalizeLiveProfileRow(liveRow);
      if (!profile) return sendJson(res, 404, { ok: false, error: `Profile not found: ${slug}` });

      const cacheHeaders = { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=86400' };
      if (format === 'json') {
        return sendJson(res, 200, { ok: true, profile }, cacheHeaders);
      }
      if (format === 'md' || format === 'markdown') {
        return sendText(res, 200, renderLiveProfileMarkdown(profile), 'text/markdown; charset=utf-8', cacheHeaders);
      }
      return sendText(res, 200, renderLiveProfileHtml(profile), 'text/html; charset=utf-8', cacheHeaders);
    }

    // GET /v1/agency/stats: authenticated agency partner scorecard
    if (req.method === 'GET' && route === 'agency/stats') {
      if (!ctx.agencyKey) {
        return sendJson(res, 401, { ok: false, error: 'Missing X-RB-Agency-Key header.' });
      }
      if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
        return sendJson(res, 503, { ok: false, error: 'Agency partner storage is not enabled yet.' });
      }
      const partner = await resolveAgencyPartner(ctx.agencyKey, { env, fetchImpl });
      if (!partner || partner.status !== 'active') {
        return sendJson(res, 403, { ok: false, error: 'Invalid or inactive agency API key.' });
      }
      const stats = await getAgencyPartnerStats(partner, { env, fetchImpl });
      return sendJson(res, 200, { ok: true, ...stats });
    }

    // POST /v1/index/corrections
    if (req.method === 'POST' && route === 'index/corrections') {
      const body = await readJsonBody(req, 64 * 1024);
      const data = await executeTool('rb_index_fact', body, ctx);
      return sendJson(res, data.ok ? 201 : 422, data);
    }

    // GET /v1/placements/inventory
    if (req.method === 'GET' && route === 'placements/inventory') {
      const data = await executeTool('rb_placement', { action: 'inventory', category: url.searchParams.get('category') || '' }, ctx);
      return sendJson(res, 200, data);
    }

    // POST /v1/placements/quote
    if (req.method === 'POST' && route === 'placements/quote') {
      const body = await readJsonBody(req, 64 * 1024);
      const data = await executeTool('rb_placement', { action: 'quote', ...body }, ctx);
      return sendJson(res, data.ok ? 200 : 422, data);
    }

    // POST /v1/placements/request
    if (req.method === 'POST' && route === 'placements/request') {
      const body = await readJsonBody(req, 64 * 1024);
      const data = await executeTool('rb_placement', { action: 'request', ...body }, ctx);
      return sendJson(res, data.ok ? 201 : 422, data);
    }

    // GET /v1/placements/status?inquiry_token=...
    if (req.method === 'GET' && route === 'placements/status') {
      const data = await executeTool(
        'rb_placement',
        { action: 'status', inquiry_token: url.searchParams.get('inquiry_token') || url.searchParams.get('request_id') || '' },
        ctx,
      );
      return sendJson(res, data.found ? 200 : 404, data);
    }

    return sendJson(res, 404, {
      ok: false,
      error: `Route not found: ${req.method} /v1/${route}`,
      available_routes: [
        'GET /v1/health',
        'GET /v1/guide?topic=profile|correction|sponsor',
        'GET /v1/search?scope=directory|comparisons|perks|events|inventory&q=...',
        'POST /v1/profiles/draft',
        'GET /v1/profiles/:slug',
        'PATCH /v1/profiles/:slug',
        'GET /v1/profiles/status?draft_token=...',
        'GET /v1/live-profile/:slug[.md|.json]',
        'GET /v1/agency/stats',
        'POST /v1/index/corrections',
        'GET /v1/placements/inventory',
        'POST /v1/placements/quote',
        'POST /v1/placements/request',
        'GET /v1/placements/status?inquiry_token=...',
        'POST /v1/webhooks/stripe',
      ],
    });
  } catch (err) {
    return sendJson(res, err.status || 500, { ok: false, error: err.message || 'Internal error.' });
  }
}
