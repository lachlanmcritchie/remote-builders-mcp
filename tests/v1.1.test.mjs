import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import v1Handler from '../api/v1.js';
import { clearRateLimits } from '../lib/http.mjs';
import { handleJsonRpcMessage } from '../lib/mcp-protocol.mjs';
import { scanRepoForProfile } from '../lib/repo-scanner.mjs';
import { persistProfileDraft, sha256Hex } from '../lib/storage.mjs';
import { extractStripePaymentRef, verifyStripeSignature } from '../lib/stripe.mjs';
import { validateProfileDraft } from '../lib/validate.mjs';

function mockRes() {
  let status = 0;
  let headers = {};
  let body = '';
  return {
    writeHead(s, h) {
      status = s;
      headers = h;
    },
    end(chunk = '') {
      body += chunk;
    },
    result: () => ({
      status,
      headers,
      body,
      json: body && String(headers['Content-Type'] || '').includes('json') ? JSON.parse(body) : null,
    }),
  };
}

function signStripe(rawBody, secret, ts = Math.floor(Date.now() / 1000)) {
  const sig = createHmac('sha256', secret).update(`${ts}.${rawBody}`, 'utf8').digest('hex');
  return `t=${ts},v1=${sig}`;
}

test('Stripe HMAC verification validates signatures, rejects tampering and stale timestamps', () => {
  const secret = 'whsec_test_1234567890';
  const payload = JSON.stringify({
    id: 'evt_1',
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_123', payment_status: 'paid', metadata: { rb_inquiry_id: 'inq_99' } } },
  });
  const now = 1_760_000_000;
  const header = signStripe(payload, secret, now);

  assert.equal(verifyStripeSignature(payload, header, secret, { nowSec: now + 30 }).ok, true);
  assert.equal(verifyStripeSignature(`${payload} `, header, secret, { nowSec: now + 30 }).ok, false);
  assert.equal(verifyStripeSignature(payload, header, secret, { nowSec: now + 600 }).ok, false);

  const ref = extractStripePaymentRef(JSON.parse(payload));
  assert.equal(ref.inquiry_id, 'inq_99');
  assert.equal(ref.checkout_session_id, 'cs_123');
});

test('POST /v1/webhooks/stripe returns 503 unconfigured, 400 bad HMAC, and 200 idempotent update on valid payment', async () => {
  clearRateLimits();
  const secret = 'whsec_live_sim_abc';
  const payload = JSON.stringify({
    id: 'evt_paid',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_777',
        payment_status: 'paid',
        metadata: { rb_inquiry_id: '11111111-1111-4111-8111-111111111111' },
      },
    },
  });

  // 503 when secret unset
  const r503 = mockRes();
  await v1Handler(
    { method: 'POST', url: '/v1/webhooks/stripe', headers: {}, rawBody: payload },
    r503,
    { env: {} },
  );
  assert.equal(r503.result().status, 503);

  // 400 when HMAC invalid
  const r400 = mockRes();
  await v1Handler(
    { method: 'POST', url: '/v1/webhooks/stripe', headers: { 'stripe-signature': 't=1,v1=deadbeef' }, rawBody: payload },
    r400,
    { env: { STRIPE_WEBHOOK_SECRET: secret } },
  );
  assert.equal(r400.result().status, 400);

  // 200 when valid and updates Supabase placement_inquiries
  let patchedUrl = '';
  let patchedBody = null;
  const mockFetch = async (url, init) => {
    patchedUrl = String(url);
    patchedBody = JSON.parse(init.body);
    return { ok: true, status: 200, text: async () => JSON.stringify([{ id: '11111111-1111-4111-8111-111111111111', status: 'paid_copy_review' }]) };
  };
  const r200 = mockRes();
  await v1Handler(
    {
      method: 'POST',
      url: '/v1/webhooks/stripe',
      headers: { 'stripe-signature': signStripe(payload, secret) },
      rawBody: payload,
    },
    r200,
    {
      env: {
        STRIPE_WEBHOOK_SECRET: secret,
        SUPABASE_URL: 'https://proj.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'srv_key',
      },
      fetchImpl: mockFetch,
    },
  );
  assert.equal(r200.result().status, 200);
  assert.equal(r200.result().json.updated, true);
  assert.match(patchedUrl, /placement_inquiries\?id=eq\.11111111/);
  assert.equal(patchedBody.status, 'paid_copy_review');
});

test('persistProfileDraft embeds rich_extras inside payload for 0051 claim_agent_draft RPC', async () => {
  const val = await validateProfileDraft({
    company: 'Harbour Cloud',
    website: 'https://harbourcloud.io',
    founder: 'Maya Lin',
    industry: 'SaaS founder',
    tagline: 'Instant Postgres preview branches for remote dev teams',
    key_facts: [{ label: 'Founded', value: '2025' }],
    key_links: [{ label: 'Pricing', url: 'https://harbourcloud.io/pricing' }],
  });
  let postedBody = null;
  const mockFetch = async (url, init) => {
    postedBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 201,
      text: async () => JSON.stringify([{ id: 'draft-1', expires_at: '2027-01-01T00:00:00Z' }]),
    };
  };
  const saved = await persistProfileDraft(val, {
    env: { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv' },
    fetchImpl: mockFetch,
  });
  assert.equal(saved.persisted, true);
  assert.equal(postedBody.payload.rich_extras.key_facts[0].label, 'Founded');
  assert.equal(postedBody.payload.rich_extras.key_links[0].url, 'https://harbourcloud.io/pricing');
});

test('PATCH /v1/profiles/:slug and MCP rb_profile_manage(action="update") require valid device token and write exact profiles columns', async () => {
  clearRateLimits();
  const token = 'rb_dev_valid_device_token_1234567890';
  const tokenHash = sha256Hex(token);
  const env = {
    SUPABASE_URL: 'https://proj.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'srv',
    INDEXNOW_KEY: 'testindexnowkey',
  };

  let patchPayload = null;
  let indexNowCalled = false;
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('device_auth_codes') && u.includes(tokenHash)) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify([{ id: 'dev-1', member_id: 'mem-42', scope: 'profile:write', status: 'consumed' }]),
      };
    }
    if (u.includes('profiles?member_id=eq.mem-42') && init.method === 'PATCH') {
      patchPayload = JSON.parse(init.body);
      return { ok: true, status: 200, text: async () => JSON.stringify([{ slug: 'harbour-cloud' }]) };
    }
    if (u.includes('api.indexnow.org')) {
      indexNowCalled = true;
      return { ok: true, status: 200, text: async () => '' };
    }
    return { ok: false, status: 404, text: async () => '[]' };
  };

  // Unauthenticated -> 401
  const r401 = mockRes();
  await v1Handler(
    {
      method: 'PATCH',
      url: '/v1/profiles/harbour-cloud',
      headers: {},
      body: { company: 'Harbour Cloud', website: 'https://harbourcloud.io' },
    },
    r401,
    { env, fetchImpl: mockFetch },
  );
  assert.equal(r401.result().status, 401);
  assert.match(r401.result().headers['WWW-Authenticate'], /Bearer/);

  // Authenticated REST PATCH -> 200 + exact column names + IndexNow ping
  const r200 = mockRes();
  await v1Handler(
    {
      method: 'PATCH',
      url: '/v1/profiles/harbour-cloud',
      headers: { authorization: `Bearer ${token}` },
      body: {
        profile: {
          company: 'Harbour Cloud',
          website: 'https://harbourcloud.io',
          founder: 'Maya Lin',
          industry: 'SaaS founder',
          tagline: 'Instant Postgres preview branches',
          about: 'Harbour Cloud automates ephemeral Postgres databases on every pull request.',
          key_links: [{ label: 'Docs', url: 'https://harbourcloud.io/docs' }],
        },
      },
    },
    r200,
    { env, fetchImpl: mockFetch },
  );
  assert.equal(r200.result().status, 200);
  assert.equal(r200.result().json.updated, true);
  assert.equal(patchPayload.business_name, 'Harbour Cloud');
  assert.match(patchPayload.overview, /ephemeral Postgres/);
  assert.equal(patchPayload.rich_extras.key_links[0].label, 'Docs');
  assert.equal(indexNowCalled, true);

  // Authenticated MCP tool call
  const rpc = await handleJsonRpcMessage(
    {
      jsonrpc: '2.0',
      id: 99,
      method: 'tools/call',
      params: {
        name: 'rb_profile_manage',
        arguments: {
          action: 'update',
          slug: 'harbour-cloud',
          profile: {
            company: 'Harbour Cloud',
            website: 'https://harbourcloud.io',
            industry: 'SaaS founder',
            tagline: 'Updated via MCP',
          },
        },
      },
    },
    { authHeader: `Bearer ${token}`, env, fetchImpl: mockFetch },
  );
  assert.equal(rpc.result.structuredContent.updated, true);
});

test('GET /v1/live-profile/:slug serves HTML, .md, and .json with edge Cache-Control and UGC rel', async () => {
  clearRateLimits();
  const mockFetch = async url => {
    if (String(url).includes('directory_listings?select=*&slug=eq.harbour-cloud')) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify([
            {
              slug: 'harbour-cloud',
              company: 'Harbour Cloud',
              website: 'https://harbourcloud.io',
              founder: 'Maya Lin',
              tagline: 'Instant Postgres previews',
              ugc_links: ['website'],
              rich_extras: {
                key_links: [{ label: 'Docs', url: 'https://harbourcloud.io/docs' }],
                faq: [{ q: 'How fast is provisioning?', a: 'Under 5 seconds per PR.' }],
              },
            },
          ]),
      };
    }
    return { ok: false, status: 404, text: async () => '[]' };
  };
  const env = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv' };

  const rHtml = mockRes();
  await v1Handler({ method: 'GET', url: '/v1/live-profile/harbour-cloud', headers: {} }, rHtml, { env, fetchImpl: mockFetch });
  assert.equal(rHtml.result().status, 200);
  assert.match(rHtml.result().headers['Cache-Control'], /s-maxage=300/);
  assert.match(rHtml.result().body, /rel="ugc nofollow"/);
  assert.match(rHtml.result().body, /FAQPage/);

  const rMd = mockRes();
  await v1Handler({ method: 'GET', url: '/v1/live-profile/harbour-cloud.md', headers: {} }, rMd, { env, fetchImpl: mockFetch });
  assert.equal(rMd.result().status, 200);
  assert.match(rMd.result().headers['Content-Type'], /text\/markdown/);
  assert.match(rMd.result().body, /# Maya Lin - Harbour Cloud/);

  const rJson = mockRes();
  await v1Handler({ method: 'GET', url: '/v1/live-profile/harbour-cloud.json', headers: {} }, rJson, { env, fetchImpl: mockFetch });
  assert.equal(rJson.result().status, 200);
  assert.equal(rJson.result().json.profile.company, 'Harbour Cloud');
});

test('GET /v1/agency/stats authenticates X-RB-Agency-Key and computes claim rate + recurring commission', async () => {
  clearRateLimits();
  const key = 'rb_ag_test_partner_key';
  const hash = sha256Hex(key);
  const env = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv' };
  const mockFetch = async url => {
    const u = String(url);
    if (u.includes(`agency_partners?`) && u.includes(hash)) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify([{ id: 'ag-1', name: 'GeoLabs Agency', status: 'active', daily_draft_limit: 20, commission_bps: 2000 }]),
      };
    }
    if (u.includes('agent_drafts?')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify([{ status: 'claimed', strength_score: 95 }, { status: 'pending_claim', strength_score: 88 }]),
      };
    }
    if (u.includes('placement_inquiries?')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify([{ id: 'p1', tier: 'category_sponsor', company: 'Acme', quoted_annual_usd: 1500, status: 'live' }]),
      };
    }
    return { ok: false, status: 404, text: async () => '[]' };
  };

  const r401 = mockRes();
  await v1Handler({ method: 'GET', url: '/v1/agency/stats', headers: {} }, r401, { env, fetchImpl: mockFetch });
  assert.equal(r401.result().status, 401);

  const r200 = mockRes();
  await v1Handler({ method: 'GET', url: '/v1/agency/stats', headers: { 'x-rb-agency-key': key } }, r200, { env, fetchImpl: mockFetch });
  assert.equal(r200.result().status, 200);
  assert.equal(r200.result().json.directory_drafts.founder_claim_rate_pct, 50);
  assert.equal(r200.result().json.placements.estimated_recurring_annual_commission_usd, 300);
});

test('scanRepoForProfile extracts metadata from package.json and README.md safely', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rb-scan-'));
  try {
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({
        name: '@acme/cloud-sync',
        description: 'Fast zero-config AI agent workspace sync for distributed teams',
        homepage: 'https://cloudsync.io',
        repository: 'https://github.com/acme/cloud-sync.git',
        author: 'Alex Rivera <alex@cloudsync.io>',
        keywords: ['ai', 'sync'],
      }),
    );
    await writeFile(
      join(dir, 'README.md'),
      '# CloudSync\n\nCloudSync keeps engineering workspaces synchronized across laptops and cloud sandboxes in milliseconds.\n',
    );
    const out = await scanRepoForProfile(dir);
    assert.equal(out.company, 'CloudSync');
    assert.equal(out.website, 'https://cloudsync.io');
    assert.equal(out.founder, 'Alex Rivera');
    assert.equal(out.business_type, 'AI product');
    assert.deepEqual(out.org_same_as, ['https://github.com/acme/cloud-sync']);
    assert.equal(out.key_links[0].url, 'https://cloudsync.io/');
    assert.equal(out._sources_detected.package_json, true);
    assert.equal(out._sources_detected.readme_md, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
