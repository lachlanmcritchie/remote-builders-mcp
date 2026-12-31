import test from 'node:test';
import assert from 'node:assert/strict';
import { MCP_TOOLS, MCP_PROTOCOL_LATEST, handleJsonRpcMessage } from '../lib/mcp-protocol.mjs';
import mcpHandler from '../api/mcp.js';
import v1Handler from '../api/v1.js';
import wellKnownHandler from '../api/well-known.js';
import { clearCache } from '../lib/data.mjs';
import { clearRateLimits } from '../lib/http.mjs';

function mockRes() {
  let status = 0;
  let headers = {};
  let body = '';
  return {
    writeHead(s, h) { status = s; headers = h; },
    end(chunk = '') { body += chunk; },
    result: () => ({ status, headers, body, json: body ? JSON.parse(body) : null }),
  };
}

const mockFetch = async url => {
  const u = String(url);
  if (u.includes('/index/inventory.json')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        categories: [
          {
            slug: 'ai-coding-assistants',
            title: 'AI coding tools for founders',
            guide_slug: 'ai-coding-tools-for-founders',
            url: 'https://remotebuilders.io/guides/ai-coding-tools-for-founders/',
            data_json: 'https://remotebuilders.io/guides/ai-coding-tools-for-founders/data.json',
            status: 'live',
            keywords: ['ai coding', 'coding agent', 'cursor', 'claude code'],
          },
        ],
      }),
    };
  }
  if (u.includes('/ai-coding-tools-for-founders/data.json')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({ products: [{ name: 'Cursor' }, { name: 'Claude Code' }] }),
    };
  }
  if (u.includes('acme.example/pricing')) {
    return {
      ok: true,
      status: 200,
      text: async () => '<html><body>Pro plan costs $29 per seat per month billed annually.</body></html>',
    };
  }
  return { ok: false, status: 404 };
};

test('MCP 2026-07-28 server/discover, tools/list, and tools/call include resultType and _meta.serverInfo', async () => {
  clearRateLimits();
  clearCache();

  const discover = await handleJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'server/discover',
      params: { _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_LATEST, 'io.modelcontextprotocol/clientCapabilities': {} } },
    },
    { protocolVersionHeader: MCP_PROTOCOL_LATEST, fetchImpl: mockFetch },
  );
  assert.equal(discover.result.resultType, 'complete');
  assert.ok(discover.result.supportedVersions.includes('2026-07-28'));
  assert.equal(discover.result._meta['io.modelcontextprotocol/serverInfo'].version, '1.2.0');

  const rPost = mockRes();
  await mcpHandler(
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'mcp-protocol-version': '2026-07-28' },
      body: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } } },
    },
    rPost,
    { fetchImpl: mockFetch },
  );
  assert.equal(rPost.result().status, 200);
  assert.equal(rPost.result().json.result.resultType, 'complete');
  assert.equal(rPost.result().json.result.tools.length, 6);
  for (const t of rPost.result().json.result.tools) {
    assert.ok(t.title && t.annotations && typeof t.annotations.readOnlyHint === 'boolean');
  }
});

test('Backwards-compatible aliases prevent schema-drift 422 errors across guide, search, placements, and index facts', async () => {
  clearRateLimits();
  clearCache();

  // topic=placements -> sponsor
  const guideRes = mockRes();
  await v1Handler({ method: 'GET', url: '/v1/guide?topic=placements', headers: {} }, guideRes, { fetchImpl: mockFetch });
  assert.equal(guideRes.result().status, 200);
  assert.equal(guideRes.result().json.topic, 'sponsor');

  // tier=fast_track_verification -> fast_track
  const ftRes = mockRes();
  await v1Handler(
    { method: 'POST', url: '/v1/placements/quote', headers: {}, body: { tier: 'fast_track_verification', company: 'Acme', website: 'https://acme.example' } },
    ftRes,
    { fetchImpl: mockFetch },
  );
  assert.equal(ftRes.result().status, 200);
  assert.equal(ftRes.result().json.tier.id, 'fast_track');

  // tier=stack_survey_partner -> data_partner
  const dpRes = mockRes();
  await v1Handler(
    { method: 'POST', url: '/v1/placements/quote', headers: {}, body: { tier: 'stack_survey_partner', company: 'Acme', website: 'https://acme.example' } },
    dpRes,
    { fetchImpl: mockFetch },
  );
  assert.equal(dpRes.result().status, 200);
  assert.equal(dpRes.result().json.tier.id, 'data_partner');

  // tier=agency_partner -> category_sponsor with 20% agency commission
  const agRes = mockRes();
  await v1Handler(
    { method: 'POST', url: '/v1/placements/quote', headers: {}, body: { tier: 'agency_partner', company: 'Acme', website: 'https://acme.example' } },
    agRes,
    { fetchImpl: mockFetch },
  );
  assert.equal(agRes.result().status, 200);
  assert.equal(agRes.result().json.tier.id, 'category_sponsor');
  assert.equal(agRes.result().json.pricing.agency_partner_commission_pct, 20);

  // rb_index_fact accepts legacy category, product_id, fact_key, contact_email aliases
  const factRes = mockRes();
  await v1Handler(
    {
      method: 'POST',
      url: '/v1/index/corrections',
      headers: {},
      body: {
        category: 'ai-coding-assistants',
        product_id: 'AcmeCode',
        fact_key: 'pro_price',
        proposed_value: '$29/seat/mo',
        source_url: 'https://acme.example/pricing',
        quote: 'Pro plan costs $29 per seat per month',
        contact_email: 'founder@acme.example',
      },
    },
    factRes,
    { fetchImpl: mockFetch },
  );
  assert.equal(factRes.result().status, 201);
  assert.equal(factRes.result().json.quote_verified, true);
});

test('rb_profile_draft returns live aeo_diagnostic showing comparison coverage gaps and next actions', async () => {
  clearRateLimits();
  clearCache();

  const draft = await handleJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'rb_profile_draft',
        arguments: {
          dry_run: true,
          profile: {
            company: 'CodePilot AI',
            website: 'https://codepilot.example',
            tagline: 'Autonomous AI coding agent for remote founders',
            industry: 'AI product builder',
          },
        },
      },
    },
    { fetchImpl: mockFetch },
  );
  const out = draft.result.structuredContent;
  assert.equal(out.ok, true);
  assert.equal(out.aeo_diagnostic.matched_hubs_count, 1);
  assert.equal(out.aeo_diagnostic.coverage_gaps[0].category_slug, 'ai-coding-assistants');
  assert.equal(out.aeo_diagnostic.coverage_gaps[0].company_in_dataset, false);
  assert.equal(out.aeo_diagnostic.agency_commission_pct, 20);
});

test('well-known server-card publishes full tool schemas, titles, annotations, and 2026-07-28 support', () => {
  const res = mockRes();
  wellKnownHandler({ method: 'GET', url: '/.well-known/mcp/server-card.json?file=server-card', headers: {} }, res);
  assert.equal(res.result().status, 200);
  const card = res.result().json;
  assert.ok(card.supported_protocol_versions.includes('2026-07-28'));
  assert.equal(card.tools.length, MCP_TOOLS.length);
  assert.ok(card.tools[0].annotations && card.tools[0].inputSchema && card.tools[0].title);
});
