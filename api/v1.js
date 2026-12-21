// Vercel serverless router for /v1/* (proxied at https://remotebuilders.io/api/agent/*).
// 1-to-1 zero-install REST mirror of the 6 Remote Builders MCP tools.

import { MCP_ORIGIN, SERVER_NAME, SERVER_VERSION, SITE_ORIGIN } from '../lib/constants.mjs';
import { checkRateLimit, clientIp, readJsonBody, sendEmpty, sendJson } from '../lib/http.mjs';
import { executeTool } from '../lib/mcp-protocol.mjs';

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
    });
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
      const data = await executeTool('rb_profile_manage', { draft_token: url.searchParams.get('draft_token') || '' }, ctx);
      return sendJson(res, data.found ? 200 : 404, data);
    }

    // GET /v1/profiles/:slug
    if (req.method === 'GET' && route.startsWith('profiles/') && route.split('/').length === 2) {
      const slug = route.split('/')[1];
      const data = await executeTool('rb_profile_manage', { slug }, ctx);
      return sendJson(res, data.found ? 200 : 404, data);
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
        { action: 'status', inquiry_token: url.searchParams.get('inquiry_token') || '' },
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
        'GET /v1/profiles/status?draft_token=...',
        'POST /v1/index/corrections',
        'GET /v1/placements/inventory',
        'POST /v1/placements/quote',
        'POST /v1/placements/request',
        'GET /v1/placements/status?inquiry_token=...',
      ],
    });
  } catch (err) {
    return sendJson(res, err.status || 500, { ok: false, error: err.message || 'Internal error.' });
  }
}
