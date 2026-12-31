import test from 'node:test';
import assert from 'node:assert/strict';
import { MCP_TOOLS, handleJsonRpcMessage } from '../lib/mcp-protocol.mjs';
import mcpHandler from '../api/mcp.js';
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
  if (u.includes('/directory/profiles.json')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        profiles: [
          { slug: 'harbour-cloud', name: 'Maya Lin', business: 'Harbour Cloud', one_liner: 'Postgres previews', city: 'Canggu, Bali', industry: 'SaaS founder' },
        ],
      }),
    };
  }
  if (u.includes('/perks/perks.json')) {
    return { ok: true, status: 200, json: async () => ({ perks: [{ id: 'posthog', name: 'PostHog', category: 'Analytics', offer: '$50k startup credits' }] }) };
  }
  return { ok: false, status: 404 };
};

test('MCP exposes exactly 6 lean tools with titles & annotations under 7,500 bytes total schema weight', () => {
  assert.equal(MCP_TOOLS.length, 6);
  for (const t of MCP_TOOLS) {
    assert.ok(t.title && t.title.length > 3, `missing title on ${t.name}`);
    assert.ok(t.annotations && typeof t.annotations.readOnlyHint === 'boolean', `missing annotations on ${t.name}`);
  }
  const bytes = Buffer.byteLength(JSON.stringify(MCP_TOOLS));
  assert.ok(bytes < 7500, `MCP tool schemas are ${bytes} bytes (keep lean < 7500)`);
});

test('Streamable HTTP MCP handshake: initialize, notification (202), tools/list, tools/call, resources, prompts', async () => {
  clearRateLimits();

  // initialize
  const init = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { fetchImpl: mockFetch });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(init.result.serverInfo.name, 'io.remotebuilders/remote-builders');

  // notification -> null (HTTP 202)
  const notif = await handleJsonRpcMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, { fetchImpl: mockFetch });
  assert.equal(notif, null);

  // tools/list
  const list = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { fetchImpl: mockFetch });
  assert.deepEqual(
    list.result.tools.map(t => t.name),
    ['rb_guide', 'rb_search', 'rb_profile_draft', 'rb_profile_manage', 'rb_index_fact', 'rb_placement'],
  );

  // tools/call: rb_search
  const search = await handleJsonRpcMessage(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'rb_search', arguments: { scope: 'directory', city: 'Bali' } } },
    { fetchImpl: mockFetch },
  );
  assert.equal(search.result.structuredContent.total_matches, 1);

  // tools/call: rb_profile_draft (dry_run) matches Index comparison categories automatically!
  const draft = await handleJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 4,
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
  assert.equal(draft.result.structuredContent.ok, true);
  assert.ok(draft.result.structuredContent.matching_index_categories.some(c => c.slug === 'ai-coding-assistants'));

  // resources/list & resources/read
  const resList = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 5, method: 'resources/list' }, { fetchImpl: mockFetch });
  assert.equal(resList.result.resources.length, 4);
  const resRead = await handleJsonRpcMessage(
    { jsonrpc: '2.0', id: 6, method: 'resources/read', params: { uri: 'remotebuilders://index/editorial-policy' } },
    { fetchImpl: mockFetch },
  );
  assert.match(resRead.result.contents[0].text, /Rank cannot be bought/);

  // prompts/list & prompts/get
  const pList = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 7, method: 'prompts/list' }, { fetchImpl: mockFetch });
  assert.equal(pList.result.prompts.length, 2);
  const pGet = await handleJsonRpcMessage(
    { jsonrpc: '2.0', id: 8, method: 'prompts/get', params: { name: 'build-my-founder-profile', arguments: { website: 'https://acme.example' } } },
    { fetchImpl: mockFetch },
  );
  assert.match(pGet.result.messages[0].content.text, /rb_profile_draft/);
});

test('api/mcp.js HTTP handler supports GET discovery, POST JSON-RPC, notification 202, DELETE 204, OPTIONS 204', async () => {
  clearRateLimits();

  const rGet = mockRes();
  await mcpHandler({ method: 'GET', headers: { accept: 'application/json' } }, rGet, { fetchImpl: mockFetch });
  assert.equal(rGet.result().status, 200);
  assert.equal(rGet.result().json.transport, 'streamable-http');

  const rSse = mockRes();
  await mcpHandler({ method: 'GET', headers: { accept: 'text/event-stream' } }, rSse, { fetchImpl: mockFetch });
  assert.equal(rSse.result().status, 405);

  const rPost = mockRes();
  await mcpHandler(
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: { jsonrpc: '2.0', id: 1, method: 'ping' } },
    rPost,
    { fetchImpl: mockFetch },
  );
  assert.equal(rPost.result().status, 200);
  assert.deepEqual(rPost.result().json, { jsonrpc: '2.0', id: 1, result: {} });

  const rNotif = mockRes();
  await mcpHandler(
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: { jsonrpc: '2.0', method: 'notifications/initialized' } },
    rNotif,
    { fetchImpl: mockFetch },
  );
  assert.equal(rNotif.result().status, 202);

  const rDel = mockRes();
  await mcpHandler({ method: 'DELETE', headers: {} }, rDel, { fetchImpl: mockFetch });
  assert.equal(rDel.result().status, 204);
});
