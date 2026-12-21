import test from 'node:test';
import assert from 'node:assert/strict';
import v1Handler from '../api/v1.js';
import wellKnownHandler from '../api/well-known.js';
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

const mockFetch = async () => ({ ok: false, status: 404 });

test('REST /v1/health, /v1/guide, /v1/placements/inventory, /v1/placements/quote, and /v1/profiles/draft work cleanly', async () => {
  clearRateLimits();

  const rHealth = mockRes();
  await v1Handler({ method: 'GET', url: '/v1/health', headers: {} }, rHealth, { env: {}, fetchImpl: mockFetch });
  assert.equal(rHealth.result().status, 200);
  assert.equal(rHealth.result().json.ok, true);

  const rGuide = mockRes();
  await v1Handler({ method: 'GET', url: '/v1/guide?topic=profile', headers: {} }, rGuide, { env: {}, fetchImpl: mockFetch });
  assert.equal(rGuide.result().status, 200);
  assert.equal(rGuide.result().json.topic, 'profile');

  const rInv = mockRes();
  await v1Handler({ method: 'GET', url: '/v1/placements/inventory', headers: {} }, rInv, { env: {}, fetchImpl: mockFetch });
  assert.equal(rInv.result().status, 200);
  assert.ok(rInv.result().json.categories.length >= 6);

  const rQuote = mockRes();
  await v1Handler(
    {
      method: 'POST',
      url: '/v1/placements/quote',
      headers: { 'content-type': 'application/json' },
      body: { tier: 'fast_track', target_categories: ['ai-coding-assistants'], website: 'https://acme.example' },
    },
    rQuote,
    { env: {}, fetchImpl: mockFetch },
  );
  assert.equal(rQuote.result().status, 200);
  assert.equal(rQuote.result().json.pricing.estimated_annual_total_usd, 399);

  const rDraft = mockRes();
  await v1Handler(
    {
      method: 'POST',
      url: '/v1/profiles/draft',
      headers: { 'content-type': 'application/json' },
      body: {
        dry_run: false,
        profile: {
          company: 'Acme Cloud',
          website: 'https://acmecloud.example',
          tagline: 'Cloud backup automation for small engineering teams',
          industry: 'SaaS founder',
        },
      },
    },
    rDraft,
    { env: {}, fetchImpl: mockFetch },
  );
  assert.equal(rDraft.result().status, 201);
  assert.equal(rDraft.result().json.ok, true);
  assert.equal(rDraft.result().json.storage_mode, 'staging_handoff');
  assert.ok(rDraft.result().json.claim_url.startsWith('https://remotebuilders.io/directory/join/'));
});

test('well-known handler returns SEP-2127 server-card, RFC 9728 oauth metadata, and A2A agent-card', () => {
  for (const file of ['root', 'server-card', 'oauth-protected-resource', 'agent-card']) {
    const r = mockRes();
    wellKnownHandler({ method: 'GET', url: `/api/well-known?file=${file}`, headers: {} }, r);
    assert.equal(r.result().status, 200, file);
    assert.ok(r.result().json, file);
  }
});
