// Rich founder profile validator, anti-spam guardrail engine, 0-100 scorer, and JSON-LD preview.
// Mirrors remote-builders/scripts/directory.mjs + profileExtras() with strict same-domain locks.

import {
  ALLOWED_REVIEW_HOSTS,
  ALLOWED_SAME_AS_HOSTS,
  BUSINESS_SIZES,
  BUSINESS_TYPES,
  CAN_HELP_CHOICES,
  INDUSTRIES,
  PUBLIC_LOOKING_FOR,
  RESERVED_SLUGS,
  SITE_ORIGIN,
} from './constants.mjs';
import {
  cleanText,
  cleanUrl,
  emailDomainMatchesWebsite,
  hostMatchesAllowlist,
  isValidEmail,
  isValidHttpsUrl,
  listingHeldKind,
  publicWordProblems,
  sameRootDomain,
  slugify,
} from './holds.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_GOOGLE_WORDS = 120; // Higher quality bar for agent-submitted profiles (classic form floor is 40)

function wordCount(parts) {
  return parts
    .filter(Boolean)
    .join(' ')
    .split(/\s+/)
    .filter(w => w.length > 1).length;
}

async function checkUrlReachable(url, fetchImpl = fetch) {
  try {
    let res = await fetchImpl(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'RemoteBuilders-Verifier/1.0' },
    });
    if (res.status === 405 || res.status === 403) {
      res = await fetchImpl(url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(6000),
        headers: { 'User-Agent': 'RemoteBuilders-Verifier/1.0' },
      });
    }
    const finalUrl = res.url || url;
    return { ok: res.status >= 200 && res.status < 400, status: res.status, final_url: finalUrl };
  } catch (err) {
    return { ok: false, status: 0, error: err?.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

export function buildJsonLdPreview(clean) {
  const pageUrl = `${SITE_ORIGIN}/directory/${clean.slug}/`;
  const org = {
    '@type': 'Organization',
    '@id': `${pageUrl}#org`,
    name: clean.company,
    url: clean.website,
    description: clean.about || clean.tagline || clean.who_its_for,
    ...(clean.org_same_as.length ? { sameAs: clean.org_same_as } : {}),
    ...(clean.city ? { address: { '@type': 'PostalAddress', addressLocality: clean.city } } : {}),
  };
  const person = clean.founder
    ? {
        '@type': 'Person',
        name: clean.founder,
        jobTitle: clean.industry === 'Remote worker' ? undefined : 'Founder',
        ...(clean.about_you ? { description: clean.about_you } : {}),
        ...(clean.can_help.length ? { knowsAbout: clean.can_help } : {}),
        ...(clean.linkedin ? { sameAs: [clean.linkedin] } : {}),
        worksFor: { '@type': 'Organization', '@id': `${pageUrl}#org`, name: clean.company, url: clean.website },
        memberOf: { '@id': `${SITE_ORIGIN}/#organization` },
        ...(clean.city ? { homeLocation: { '@type': 'Place', name: clean.city } } : {}),
      }
    : null;
  const schemas = [
    {
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      '@id': `${pageUrl}#webpage`,
      url: pageUrl,
      mainEntity: person ?? org,
    },
    ...(person ? [{ '@context': 'https://schema.org', ...org }] : []),
  ];
  if (clean.faq.length) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: clean.faq.map(f => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    });
  }
  return schemas;
}

export async function validateProfileDraft(raw = {}, { verifyUrls = false, fetchImpl = fetch } = {}) {
  const errors = [];
  const warnings = [];
  const missingFor100 = [];

  const company = cleanText(raw.company, 80);
  const slug = slugify(raw.slug || company);
  const website = cleanUrl(raw.website, 200);
  const founder = cleanText(raw.founder ?? raw.name, 120) || null;
  const founderEmail = String(raw.founder_email ?? raw.email ?? '').trim().toLowerCase();
  const tagline = cleanText(raw.tagline, 120);
  const who_its_for = cleanText(raw.who_its_for, 300);
  const about = cleanText(raw.about, 600);
  const about_you = cleanText(raw.about_you, 600);
  const city = cleanText(raw.city, 60);
  const business_type = BUSINESS_TYPES.includes(raw.business_type) ? raw.business_type : '';
  const industry = INDUSTRIES.includes(raw.industry) ? raw.industry : '';
  const business_size = BUSINESS_SIZES.includes(raw.business_size) ? raw.business_size : '';
  const linkedin = cleanUrl(raw.linkedin, 200) || null;

  // Core required checks.
  if (!company) errors.push({ field: 'company', message: 'company name is required (up to 80 chars)' });
  if (!slug || RESERVED_SLUGS.has(slug)) {
    errors.push({ field: 'slug', message: `slug "${slug || ''}" is invalid or reserved` });
  }
  if (!isValidHttpsUrl(website)) {
    errors.push({ field: 'website', message: 'website must be a valid public https:// URL' });
  }
  if (founderEmail && !isValidEmail(founderEmail)) {
    errors.push({ field: 'founder_email', message: 'founder_email must be a valid email address' });
  }
  if (!tagline && !who_its_for) {
    errors.push({ field: 'tagline', message: 'tagline or who_its_for is required' });
  }
  if (raw.business_type && !business_type) {
    errors.push({ field: 'business_type', message: `business_type must be one of: ${BUSINESS_TYPES.join(', ')}` });
  }
  if (raw.industry && !industry) {
    errors.push({ field: 'industry', message: `industry must be one of: ${INDUSTRIES.join(', ')}` });
  }
  if (!business_type && !industry) {
    errors.push({ field: 'industry', message: `provide industry (${INDUSTRIES.join(', ')}) or business_type (${BUSINESS_TYPES.join(', ')})` });
  }
  if (raw.business_size && !business_size) {
    errors.push({ field: 'business_size', message: `business_size must be one of: ${BUSINESS_SIZES.join(', ')}` });
  }
  if (linkedin && !/^https:\/\/(www\.)?linkedin\.com\/(in|company)\//.test(linkedin)) {
    errors.push({ field: 'linkedin', message: 'linkedin must be an https://linkedin.com/in/... or /company/... URL' });
  }

  // Community matching lists (can_help, looking_for).
  const can_help = (Array.isArray(raw.can_help) ? raw.can_help : [])
    .map(v => cleanText(v, 40))
    .filter(Boolean)
    .slice(0, 3);
  const looking_for = [];
  for (const item of Array.isArray(raw.looking_for) ? raw.looking_for : []) {
    const t = cleanText(item, 60);
    if (!t) continue;
    if (!PUBLIC_LOOKING_FOR.includes(t)) {
      errors.push({ field: 'looking_for', message: `"${t}" is not in allowed looking_for list: ${PUBLIC_LOOKING_FOR.join(', ')}` });
    } else if (!looking_for.includes(t) && looking_for.length < 3) {
      looking_for.push(t);
    }
  }

  // Rich proof fields (parity with manual.json + strict anti-spam locks).
  const key_facts = (Array.isArray(raw.key_facts) ? raw.key_facts : [])
    .slice(0, 6)
    .map(f => ({ label: cleanText(f?.label, 40), value: cleanText(f?.value, 80) }))
    .filter(f => f.label && f.value);

  const best_for = (Array.isArray(raw.best_for) ? raw.best_for : [])
    .slice(0, 8)
    .map(b => cleanText(b, 160))
    .filter(Boolean);

  const faq = (Array.isArray(raw.faq) ? raw.faq : [])
    .slice(0, 8)
    .map(f => ({ q: cleanText(f?.q, 160), a: cleanText(f?.a, 600) }))
    .filter(f => f.q && f.a);

  // HARD SECURITY RULE: key_links & cta MUST share the exact root domain as website!
  const key_links = [];
  for (const item of (Array.isArray(raw.key_links) ? raw.key_links : []).slice(0, 8)) {
    const label = cleanText(item?.label, 80);
    const url = cleanUrl(item?.url, 300);
    if (!label || !url) continue;
    if (!isValidHttpsUrl(url)) {
      errors.push({ field: 'key_links', message: `key_link "${label}" must be a valid https:// URL` });
    } else if (isValidHttpsUrl(website) && !sameRootDomain(url, website)) {
      errors.push({
        field: 'key_links',
        message: `key_link "${url}" must stay on the same root domain as website (${website})`,
      });
    } else {
      key_links.push({ label, url });
    }
  }

  let cta = null;
  if (raw.cta) {
    const label = cleanText(raw.cta.label, 60);
    const url = cleanUrl(raw.cta.url, 300);
    if (!label || !isValidHttpsUrl(url)) {
      errors.push({ field: 'cta', message: 'cta requires label and a valid https:// url' });
    } else if (isValidHttpsUrl(website) && !sameRootDomain(url, website)) {
      errors.push({ field: 'cta', message: `cta url must stay on the same root domain as website (${website})` });
    } else {
      cta = { label, url };
    }
  }

  // HARD SECURITY RULE: org_same_as restricted to canonical entity allowlist!
  const org_same_as = [];
  for (const u of (Array.isArray(raw.org_same_as) ? raw.org_same_as : []).slice(0, 8)) {
    const url = cleanUrl(u, 200);
    if (!url) continue;
    if (!hostMatchesAllowlist(url, ALLOWED_SAME_AS_HOSTS)) {
      errors.push({
        field: 'org_same_as',
        message: `org_same_as "${url}" must be a recognized public entity profile (LinkedIn, GitHub, X, YouTube, G2, Capterra, Trustpilot, Crunchbase, Product Hunt, TrustMRR, etc.)`,
      });
    } else if (!org_same_as.includes(url)) {
      org_same_as.push(url);
    }
  }

  // Verified third-party ratings (restricted to known review hosts).
  const ratings = [];
  for (const r of (Array.isArray(raw.ratings) ? raw.ratings : []).slice(0, 4)) {
    const platform = cleanText(r?.platform, 40);
    const rating = Number(r?.rating);
    const count = Number(r?.count);
    const url = cleanUrl(r?.url, 200);
    if (!platform || !(rating > 0 && rating <= 5) || !(Number.isInteger(count) && count > 0) || !hostMatchesAllowlist(url, ALLOWED_REVIEW_HOSTS)) {
      errors.push({ field: 'ratings', message: `rating "${platform || '?'}" needs rating (0-5), integer count > 0, and a live review URL on G2/Capterra/Trustpilot/App Store/Play Store/Product Hunt` });
    } else {
      ratings.push({ platform, rating, count, url });
    }
  }
  const ratings_checked = cleanUrl(raw.ratings_checked, 10);
  if (ratings.length && !DATE_RE.test(ratings_checked)) {
    errors.push({ field: 'ratings_checked', message: 'ratings_checked (YYYY-MM-DD) is required when ratings are supplied' });
  }

  // Published customer quotes (source URL must be on company domain or an allowed review host).
  const quotes = (Array.isArray(raw.quotes) ? raw.quotes : [])
    .slice(0, 4)
    .map(q => ({
      text: cleanText(q?.text, 280),
      name: cleanText(q?.name, 80),
      role: cleanText(q?.role, 80),
      company: cleanText(q?.company, 80),
    }))
    .filter(q => q.text && q.name && q.company);
  const quotes_source = cleanUrl(raw.quotes_source, 200);
  if (quotes.length) {
    const validSource =
      isValidHttpsUrl(quotes_source) &&
      (sameRootDomain(quotes_source, website) || hostMatchesAllowlist(quotes_source, ALLOWED_REVIEW_HOSTS));
    if (!validSource) {
      errors.push({ field: 'quotes_source', message: 'quotes_source must be a public https:// URL on your own domain or a verified review platform' });
    }
  }

  const clean = {
    slug,
    company,
    website,
    founder,
    founder_email: founderEmail || null,
    tagline,
    who_its_for,
    about,
    about_you,
    city,
    business_type,
    industry,
    business_size,
    linkedin,
    can_help,
    looking_for,
    key_facts,
    best_for,
    faq,
    key_links,
    cta,
    org_same_as,
    ratings,
    ratings_checked: ratings.length ? ratings_checked : '',
    quotes,
    quotes_source: quotes.length ? quotes_source : '',
  };

  // Vertical holds (tobacco, gambling, adult, CBD, kratom, weapons, pharmacy, PBNs) across ALL fields.
  const held = listingHeldKind(clean);
  if (held) {
    errors.push({
      field: 'policy',
      message: `Listing triggers Remote Builders directory hold (${held}). Profiles in held verticals cannot be auto-published.`,
    });
  }

  // Public word checks (no unverified member counts, no "largest/biggest", no email/phone/invite links in copy).
  const textFields = [
    company,
    tagline,
    who_its_for,
    about,
    about_you,
    ...can_help,
    ...key_facts.map(f => `${f.label}: ${f.value}`),
    ...best_for,
    ...faq.flatMap(f => [f.q, f.a]),
    ...quotes.map(q => q.text),
  ];
  for (const why of publicWordProblems(textFields)) {
    errors.push({ field: 'copy_policy', message: why });
  }

  // Optional live URL checks (website + up to 4 key_links).
  const url_checks = {};
  if (verifyUrls && isValidHttpsUrl(website) && !held) {
    const mainCheck = await checkUrlReachable(website, fetchImpl);
    url_checks.website = mainCheck;
    if (!mainCheck.ok) {
      errors.push({ field: 'website', message: `website did not return HTTP 2xx/3xx (status ${mainCheck.status || mainCheck.error})` });
    } else if (mainCheck.final_url && listingHeldKind({ website: mainCheck.final_url })) {
      errors.push({ field: 'website', message: 'website redirects to a held domain' });
    }
    for (const l of key_links.slice(0, 4)) {
      const check = await checkUrlReachable(l.url, fetchImpl);
      url_checks[l.url] = check;
      if (!check.ok) {
        warnings.push(`key_link "${l.label}" (${l.url}) returned status ${check.status || check.error}`);
      }
    }
  }

  // Compute 0-100 Profile Strength Score & actionable guidance.
  const words = wordCount([tagline, who_its_for, about, about_you, ...best_for, ...faq.map(f => `${f.q} ${f.a}`)]);
  let score = 0;

  if (company && isValidHttpsUrl(website) && (tagline || who_its_for)) score += 15;
  if (founder && about_you.length >= 40) score += 10;
  else missingFor100.push('Add founder name and a 40+ character about_you bio (+10 pts)');

  if (about.length >= 120) score += 10;
  else missingFor100.push('Expand about to 120+ characters explaining what the product does concretely (+10 pts)');

  if (words >= MIN_GOOGLE_WORDS) score += 15;
  else missingFor100.push(`Reach ${MIN_GOOGLE_WORDS}+ total original words for Google indexation (currently ${words} words, +15 pts)`);

  if (city) score += 5;
  else missingFor100.push('Add city so local founders and chapter hubs can discover you (+5 pts)');

  if (can_help.length >= 1 && looking_for.length >= 1) score += 10;
  else missingFor100.push(`Add can_help (e.g. ${CAN_HELP_CHOICES.slice(0, 3).join(', ')}) and looking_for tags for founder intro matching (+10 pts)`);

  if (key_facts.length >= 2) score += 5;
  else missingFor100.push('Add 2-6 verifiable key_facts (Founded, Headquarters, Pricing model, Focus) (+5 pts)');

  if (best_for.length >= 3) score += 5;
  else missingFor100.push('Add 3-8 best_for bullet points describing ideal use cases (+5 pts)');

  if (faq.length >= 3) score += 10;
  else missingFor100.push('Add 3-8 faq Q&As to emit FAQPage JSON-LD for search and AI answers (+10 pts)');

  if (key_links.length >= 3) score += 5;
  else missingFor100.push('Add 3-8 same-domain key_links (features, docs, pricing, case studies) (+5 pts)');

  if (org_same_as.length >= 2 || linkedin) score += 5;
  else missingFor100.push('Add linkedin and 2+ org_same_as entity URLs (GitHub, LinkedIn, G2, X, YouTube) (+5 pts)');

  if (ratings.length >= 1 || quotes.length >= 1) score += 5;
  else missingFor100.push('Add verified third-party ratings (G2/Capterra/Trustpilot) or sourced customer quotes (+5 pts)');

  const emailMatchesDomain = emailDomainMatchesWebsite(founderEmail, website);
  if (founderEmail && !emailMatchesDomain) {
    warnings.push(
      'founder_email does not match website root domain. Editorial followed links unlock automatically once you verify ownership via work email or /.well-known/remotebuilders.txt.',
    );
  }

  return {
    ok: errors.length === 0,
    strength_score: Math.min(100, score),
    word_count: words,
    google_index_eligible: errors.length === 0 && score >= 80 && words >= MIN_GOOGLE_WORDS,
    link_rel_initial: 'ugc nofollow',
    link_rel_after_editorial_clearance: 'noopener',
    domain_match_email: emailMatchesDomain,
    errors,
    warnings,
    missing_for_100: missingFor100,
    ...(Object.keys(url_checks).length ? { url_checks } : {}),
    normalized: clean,
    json_ld_preview: errors.length === 0 ? buildJsonLdPreview(clean) : null,
  };
}
