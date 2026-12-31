// Free Vendor Right-of-Reply for Remote Builders Index pages.
// Vendors supply verifiable public facts with <= 25-word verbatim quotes, never editorial prose or rank.

import { CONTACT_EMAIL, EDITORIAL_RULES } from './constants.mjs';
import { getIndexInventory } from './data.mjs';
import { cleanText, cleanUrl, isValidEmail, isValidHttpsUrl, listingHeldKind } from './holds.mjs';

function stripHtmlToText(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export async function validateIndexFactSubmission(input = {}, { verifyQuote = true, fetchImpl = fetch } = {}) {
  const errors = [];
  const category_slug = cleanText(input.category_slug || input.category, 80).toLowerCase();
  const product_name = cleanText(input.product_name || input.product_id || input.product, 80);
  const field_key = cleanText(input.field_key || input.fact_key || input.field, 80);
  const proposed_value = cleanText(input.proposed_value || input.value, 200);
  const source_url = cleanUrl(input.source_url, 300);
  const quote = cleanText(input.quote, 300);
  const submitter_email = String(input.submitter_email ?? input.contact_email ?? input.email ?? '').trim().toLowerCase();

  if (!category_slug) errors.push({ field: 'category_slug', message: 'category_slug is required' });
  if (!product_name) errors.push({ field: 'product_name', message: 'product_name is required' });
  if (!field_key) errors.push({ field: 'field_key', message: 'field_key (e.g. headline-fee-percent, pricing) is required' });
  if (!proposed_value) errors.push({ field: 'proposed_value', message: 'proposed_value is required' });
  if (!isValidHttpsUrl(source_url)) errors.push({ field: 'source_url', message: 'source_url must be a public https:// URL' });
  if (!isValidEmail(submitter_email)) errors.push({ field: 'submitter_email', message: 'submitter_email must be a valid email' });

  const quoteWords = quote ? quote.split(/\s+/).filter(Boolean) : [];
  if (!quote || quoteWords.length < 3) {
    errors.push({ field: 'quote', message: 'quote must be a verbatim snippet (3 to 25 words) from source_url' });
  } else if (quoteWords.length > 25) {
    errors.push({ field: 'quote', message: `quote is ${quoteWords.length} words; Remote Builders Index caps quotes at 25 words` });
  }

  const held = listingHeldKind({ company: product_name, website: source_url, tagline: proposed_value });
  if (held) {
    errors.push({ field: 'policy', message: `Submission falls in a held vertical (${held}).` });
  }

  if (errors.length) return { ok: false, errors };

  const inv = await getIndexInventory(fetchImpl);
  const matchedCategory = (inv.categories ?? []).find(
    c => c.slug === category_slug || c.guide_slug === category_slug,
  );

  let quote_verified = false;
  let source_status = null;
  if (verifyQuote) {
    try {
      const res = await fetchImpl(source_url, {
        headers: { 'User-Agent': 'RemoteBuilders-FactChecker/1.0', Accept: 'text/html,text/plain,*/*' },
        redirect: 'follow',
        signal: AbortSignal.timeout(7000),
      });
      source_status = res.status;
      if (res.ok) {
        const body = stripHtmlToText(await res.text()).toLowerCase();
        const normQuote = quote.toLowerCase().replace(/\s+/g, ' ').trim();
        quote_verified = body.includes(normQuote);
      }
    } catch {
      source_status = 0;
    }
  }

  return {
    ok: true,
    category_matched: Boolean(matchedCategory),
    category_url: matchedCategory?.url ?? null,
    source_status,
    quote_verified,
    note: quote_verified
      ? 'Source URL loaded and verbatim quote matched on the live page.'
      : 'Source URL could not be automatically matched to the quote (may require JS rendering or an updated snippet); editors will re-check manually.',
    editorial_policy: EDITORIAL_RULES.policy_url,
    fallback_email: CONTACT_EMAIL,
    normalized: {
      category_slug: matchedCategory?.slug ?? category_slug,
      product_name,
      field_key,
      proposed_value,
      source_url,
      quote,
      submitter_email,
      quote_verified,
    },
  };
}
