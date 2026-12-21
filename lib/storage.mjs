// Supabase persistence adapter for agent_drafts, index_fact_submissions, placement_inquiries, and agency_partners.
// Gracefully and transparently degrades when Supabase env vars or migration 0051 are not yet active.

import { createHash, randomBytes } from 'node:crypto';
import { CONTACT_EMAIL, MEMBERS_ORIGIN, SITE_ORIGIN } from './constants.mjs';

export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

export function randomToken(bytes = 24) {
  return randomBytes(bytes).toString('base64url');
}

export function verificationTokenFor(slug) {
  return `rb-verify-${slug.slice(0, 20)}-${randomBytes(8).toString('hex')}`;
}

function supabaseConfig(env = process.env) {
  const url = String(env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  return { ready: Boolean(url && key), url, key };
}

async function sbRequest(cfg, path, { method = 'GET', body, headers = {}, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`${cfg.url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(8000),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { ok: res.ok, status: res.status, data };
}

export async function resolveAgencyPartner(apiKey, { env = process.env, fetchImpl = fetch } = {}) {
  if (!apiKey) return null;
  const cfg = supabaseConfig(env);
  if (!cfg.ready) return null;
  const hash = sha256Hex(apiKey.trim());
  const r = await sbRequest(
    cfg,
    `agency_partners?select=id,name,status,daily_draft_limit,commission_bps&key_hash=eq.${hash}&limit=1`,
    { fetchImpl },
  );
  if (!r.ok || !Array.isArray(r.data) || !r.data[0]) return null;
  return r.data[0];
}

export async function persistProfileDraft(validation, { agencyPartner = null, env = process.env, fetchImpl = fetch } = {}) {
  const clean = validation.normalized;
  const claimToken = randomToken(24);
  const claimTokenHash = sha256Hex(claimToken);
  const verifyToken = verificationTokenFor(clean.slug);
  const cfg = supabaseConfig(env);

  const domainVerificationOptions = {
    option_1_work_email: `Verify using an email address on ${clean.website.replace(/^https?:\/\//, '').split('/')[0]} during 1-click claim.`,
    option_2_well_known_file: {
      path: `${clean.website.replace(/\/+$/, '')}/.well-known/remotebuilders.txt`,
      content: verifyToken,
      instruction: 'Add this file to your site (e.g. public/.well-known/remotebuilders.txt) to prove domain ownership directly from your repo.',
    },
  };

  if (cfg.ready) {
    const r = await sbRequest(cfg, 'agent_drafts', {
      method: 'POST',
      body: {
        claim_token_hash: claimTokenHash,
        verify_token: verifyToken,
        slug: clean.slug,
        founder_email: clean.founder_email,
        website: clean.website,
        payload: clean,
        strength_score: validation.strength_score,
        agency_partner_id: agencyPartner?.id ?? null,
      },
      fetchImpl,
    });
    if (r.ok && Array.isArray(r.data) && r.data[0]) {
      const row = r.data[0];
      return {
        persisted: true,
        storage_mode: 'supabase',
        draft_id: row.id,
        draft_token: claimToken,
        claim_url: `${MEMBERS_ORIGIN}/app/claim?token=${encodeURIComponent(claimToken)}`,
        expires_at: row.expires_at,
        domain_verification: domainVerificationOptions,
        email_sent: false,
        email_note: 'No unsolicited email was sent. Share the claim_url directly with the founder to verify and activate in 1 click.',
      };
    }
  }

  // Honest fallback before migration 0051 / Supabase credentials are switched on.
  const prefillParams = new URLSearchParams({
    company: clean.company,
    website: clean.website,
    src: agencyPartner ? `agent-agency-${agencyPartner.id.slice(0, 8)}` : 'agent-mcp',
  });
  return {
    persisted: false,
    storage_mode: 'staging_handoff',
    verify_token: verifyToken,
    claim_url: `${SITE_ORIGIN}/directory/join/?${prefillParams.toString()}`,
    domain_verification: domainVerificationOptions,
    email_sent: false,
    handoff_note:
      'Draft validated cleanly. Direct database staging opens once migration 0051 is switched on; until then, complete instant signup via claim_url or email your validated JSON payload to hello@remotebuilders.io.',
  };
}

export async function lookupDraftByToken(draftToken, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = supabaseConfig(env);
  if (!cfg.ready || !draftToken) return null;
  const hash = sha256Hex(draftToken);
  const r = await sbRequest(
    cfg,
    `agent_drafts?select=id,slug,website,strength_score,status,domain_verified_at,domain_verification_method,expires_at,claimed_at&claim_token_hash=eq.${hash}&limit=1`,
    { fetchImpl },
  );
  if (!r.ok || !Array.isArray(r.data) || !r.data[0]) return null;
  return r.data[0];
}

export async function persistIndexFactSubmission(submission, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = supabaseConfig(env);
  if (cfg.ready) {
    const r = await sbRequest(cfg, 'index_fact_submissions', {
      method: 'POST',
      body: submission.normalized,
      fetchImpl,
    });
    if (r.ok && Array.isArray(r.data) && r.data[0]) {
      return {
        persisted: true,
        storage_mode: 'supabase',
        submission_id: r.data[0].id,
        status: r.data[0].status,
      };
    }
  }
  const subject = encodeURIComponent(`Index correction: ${submission.normalized.product_name} (${submission.normalized.category_slug})`);
  return {
    persisted: false,
    storage_mode: 'mailto_handoff',
    status: 'validated_ready',
    mailto_url: `mailto:${CONTACT_EMAIL}?subject=${subject}`,
    handoff_note: `Validated fact submission ready. Direct queue writes open once migration 0051 is active; until then send to ${CONTACT_EMAIL}.`,
  };
}

export async function persistPlacementInquiry(validated, { agencyPartner = null, env = process.env, fetchImpl = fetch } = {}) {
  const inquiryToken = randomToken(20);
  const inquiryTokenHash = sha256Hex(inquiryToken);
  const cfg = supabaseConfig(env);

  if (cfg.ready) {
    const r = await sbRequest(cfg, 'placement_inquiries', {
      method: 'POST',
      body: {
        inquiry_token_hash: inquiryTokenHash,
        ...validated.normalized,
        agency_partner_id: agencyPartner?.id ?? null,
      },
      fetchImpl,
    });
    if (r.ok && Array.isArray(r.data) && r.data[0]) {
      return {
        persisted: true,
        storage_mode: 'supabase',
        inquiry_id: r.data[0].id,
        inquiry_token: inquiryToken,
        status: r.data[0].status,
        next_step: 'Queued for editorial and inventory review. Approved sponsorships receive an annual Stripe Payment Link or invoice; nothing goes live before payment settles.',
      };
    }
  }
  const subject = encodeURIComponent(`Remote Builders Partner Inquiry: ${validated.normalized.company} (${validated.normalized.tier})`);
  return {
    persisted: false,
    storage_mode: 'mailto_handoff',
    status: 'validated_ready',
    mailto_url: `mailto:${CONTACT_EMAIL}?subject=${subject}`,
    partners_url: `${SITE_ORIGIN}/partners/`,
    handoff_note: `Validated placement brief ready. Direct booking storage opens once migration 0051 is active; send this brief to ${CONTACT_EMAIL} to receive your Stripe Payment Link after approval.`,
  };
}

export async function lookupPlacementByToken(inquiryToken, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = supabaseConfig(env);
  if (!cfg.ready || !inquiryToken) return null;
  const hash = sha256Hex(inquiryToken);
  const r = await sbRequest(
    cfg,
    `placement_inquiries?select=id,tier,company,website,target_categories,quoted_annual_usd,status,stripe_payment_link_id,created_at,updated_at&inquiry_token_hash=eq.${hash}&limit=1`,
    { fetchImpl },
  );
  if (!r.ok || !Array.isArray(r.data) || !r.data[0]) return null;
  return r.data[0];
}
