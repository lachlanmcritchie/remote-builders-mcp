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

function extractRichExtras(c) {
  const rich = {
    ...(c.key_facts?.length ? { key_facts: c.key_facts } : {}),
    ...(c.best_for?.length ? { best_for: c.best_for } : {}),
    ...(c.ratings?.length ? { ratings: c.ratings, ratings_checked: c.ratings_checked } : {}),
    ...(c.quotes?.length ? { quotes: c.quotes, quotes_source: c.quotes_source } : {}),
    ...(c.faq?.length ? { faq: c.faq } : {}),
    ...(c.key_links?.length ? { key_links: c.key_links } : {}),
    ...(c.cta ? { cta: c.cta } : {}),
    ...(c.org_same_as?.length ? { org_same_as: c.org_same_as } : {}),
  };
  return Object.keys(rich).length ? rich : null;
}

export async function persistProfileDraft(validation, { agencyPartner = null, env = process.env, fetchImpl = fetch } = {}) {
  const clean = validation.normalized;
  const richExtras = extractRichExtras(clean);
  const payloadForDb = richExtras ? { ...clean, rich_extras: richExtras } : clean;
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
        payload: payloadForDb,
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

export async function resolveDeviceToken(authHeader, { env = process.env, fetchImpl = fetch } = {}) {
  const m = /^Bearer\s+(rb_dev_[A-Za-z0-9._-]{16,200})$/.exec(String(authHeader || '').trim());
  if (!m) return null;
  const cfg = supabaseConfig(env);
  if (!cfg.ready) return null;
  const hash = sha256Hex(m[1]);
  const r = await sbRequest(
    cfg,
    `device_auth_codes?select=id,member_id,scope,status,expires_at&access_token_hash=eq.${hash}&status=eq.consumed&limit=1`,
    { fetchImpl },
  );
  if (!r.ok || !Array.isArray(r.data) || !r.data[0]) return null;
  return r.data[0];
}

export async function updateLiveMemberProfile(memberId, slug, validated, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = supabaseConfig(env);
  if (!cfg.ready) {
    return { updated: false, storage_mode: 'unconfigured', error: 'Database credentials are not wired yet.' };
  }
  const c = validated.normalized;
  const rich_extras = extractRichExtras(c);
  const patchBody = {
    ...(c.founder ? { display_name: c.founder } : {}),
    business_name: c.company,
    website: c.website,
    tagline: c.tagline || c.who_its_for || null,
    who_its_for: c.who_its_for || null,
    overview: c.about || null,
    about_me: c.about_you || null,
    ...(c.business_type ? { business_type: c.business_type } : {}),
    ...(c.industry ? { industry: c.industry } : {}),
    ...(c.business_size ? { business_size: c.business_size } : {}),
    ...(c.city ? { city: c.city } : {}),
    ...(c.linkedin ? { linkedin: c.linkedin } : {}),
    rich_extras,
    updated_at: new Date().toISOString(),
  };
  const r = await sbRequest(
    cfg,
    `profiles?member_id=eq.${encodeURIComponent(memberId)}`,
    {
      method: 'PATCH',
      body: patchBody,
      fetchImpl,
    },
  );
  if (!r.ok || !Array.isArray(r.data) || !r.data[0]) {
    return { updated: false, status: r.status, error: 'Profile update rejected or profile not found for this member.' };
  }
  const resolvedSlug = r.data[0].slug || slug || c.slug;
  return {
    updated: true,
    slug: resolvedSlug,
    profile_url: `${SITE_ORIGIN}/directory/${resolvedSlug}/`,
    strength_score: validated.strength_score,
  };
}

export async function fetchLiveSupabaseProfile(slug, { env = process.env, fetchImpl = fetch } = {}) {
  const cleanSlug = String(slug ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  const cfg = supabaseConfig(env);
  if (!cfg.ready || !cleanSlug) return null;
  const r = await sbRequest(
    cfg,
    `directory_listings?select=*&slug=eq.${encodeURIComponent(cleanSlug)}&limit=1`,
    { fetchImpl },
  );
  if (!r.ok || !Array.isArray(r.data) || !r.data[0]) return null;
  return r.data[0];
}

export async function getAgencyPartnerStats(agencyPartner, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = supabaseConfig(env);
  if (!cfg.ready || !agencyPartner?.id) return null;
  const id = encodeURIComponent(agencyPartner.id);
  const [draftsRes, placementsRes] = await Promise.all([
    sbRequest(cfg, `agent_drafts?select=status,strength_score,created_at&agency_partner_id=eq.${id}&limit=500`, { fetchImpl }),
    sbRequest(cfg, `placement_inquiries?select=id,tier,company,quoted_annual_usd,status,created_at&agency_partner_id=eq.${id}&limit=200`, { fetchImpl }),
  ]);
  const drafts = Array.isArray(draftsRes.data) ? draftsRes.data : [];
  const placements = Array.isArray(placementsRes.data) ? placementsRes.data : [];
  const claimedCount = drafts.filter(d => d.status === 'claimed').length;
  const claimRatePct = drafts.length ? Math.round((claimedCount / drafts.length) * 100) : null;
  const liveAnnualUsd = placements
    .filter(p => p.status === 'live' || p.status === 'paid_copy_review')
    .reduce((sum, p) => sum + (Number(p.quoted_annual_usd) || 0), 0);
  const commissionBps = Number(agencyPartner.commission_bps ?? 2000);

  return {
    agency_partner: {
      id: agencyPartner.id,
      name: agencyPartner.name,
      status: agencyPartner.status,
      daily_draft_limit: agencyPartner.daily_draft_limit,
      commission_pct: commissionBps / 100,
    },
    directory_drafts: {
      total: drafts.length,
      claimed_by_founders: claimedCount,
      pending_claim: drafts.filter(d => d.status === 'pending_claim').length,
      founder_claim_rate_pct: claimRatePct,
    },
    placements: {
      total_inquiries: placements.length,
      paid_or_live_annual_usd: liveAnnualUsd,
      estimated_recurring_annual_commission_usd: Math.round((liveAnnualUsd * commissionBps) / 10000),
      items: placements,
    },
  };
}

export async function markPlacementPaid(paymentRef, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = supabaseConfig(env);
  if (!cfg.ready || !paymentRef) return { updated: false, reason: 'unconfigured' };
  let filter = '';
  if (paymentRef.inquiry_id) filter = `id=eq.${encodeURIComponent(paymentRef.inquiry_id)}`;
  else if (paymentRef.checkout_session_id) filter = `stripe_checkout_session_id=eq.${encodeURIComponent(paymentRef.checkout_session_id)}`;
  else if (paymentRef.payment_link_id) filter = `stripe_payment_link_id=eq.${encodeURIComponent(paymentRef.payment_link_id)}`;
  else return { updated: false, reason: 'no_matching_identifier' };

  const r = await sbRequest(cfg, `placement_inquiries?${filter}&status=eq.approved_awaiting_payment`, {
    method: 'PATCH',
    body: {
      status: 'paid_copy_review',
      ...(paymentRef.checkout_session_id ? { stripe_checkout_session_id: paymentRef.checkout_session_id } : {}),
      updated_at: new Date().toISOString(),
    },
    fetchImpl,
  });
  return {
    updated: Boolean(r.ok && Array.isArray(r.data) && r.data.length > 0),
    matched_rows: Array.isArray(r.data) ? r.data.length : 0,
  };
}
