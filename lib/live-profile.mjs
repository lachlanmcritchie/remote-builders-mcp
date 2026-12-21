// Edge-cached live profile renderer (<5s live publish after founder claim) + IndexNow ping.
// Renders clean HTML, Markdown (.md), or JSON (.json) for newly claimed Supabase profiles
// before the next hourly static build runs.

import { SITE_ORIGIN } from './constants.mjs';
import { buildJsonLdPreview } from './validate.mjs';

const esc = s =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export function renderLiveProfileMarkdown(p) {
  const canonical = `${SITE_ORIGIN}/directory/${p.slug}/`;
  const lines = [
    `# ${p.founder ? `${p.founder} - ${p.company}` : p.company}`,
    '',
    p.tagline ? `> ${p.tagline}` : '',
    '',
    `- **Canonical profile:** ${canonical}`,
    `- **Company:** ${p.company}`,
    `- **Website:** ${p.website}`,
    p.city ? `- **City:** ${p.city}` : '',
    p.industry ? `- **Industry:** ${p.industry}` : '',
    p.business_size ? `- **Business size:** ${p.business_size}` : '',
    p.linkedin ? `- **LinkedIn:** ${p.linkedin}` : '',
    '',
  ].filter(v => v !== '');

  if (p.who_its_for) lines.push('## Who it is for', '', p.who_its_for, '');
  if (p.about) lines.push('## About the business', '', p.about, '');
  if (p.about_you) lines.push(`## About ${p.founder || 'the founder'}`, '', p.about_you, '');

  const rich = p.rich_extras || p;
  if (rich.key_facts?.length) {
    lines.push('## Key facts', '');
    for (const f of rich.key_facts) lines.push(`- **${f.label}:** ${f.value}`);
    lines.push('');
  }
  if (rich.best_for?.length) {
    lines.push(`## Who ${p.company} is for`, '');
    for (const b of rich.best_for) lines.push(`- ${b}`);
    lines.push('');
  }
  if (rich.faq?.length) {
    lines.push(`## Questions about ${p.company}`, '');
    for (const f of rich.faq) lines.push(`### ${f.q}`, '', f.a, '');
  }
  if (rich.key_links?.length) {
    lines.push(`## Explore ${p.company}`, '');
    for (const l of rich.key_links) lines.push(`- [${l.label}](${l.url})`);
    lines.push('');
  }
  return `${lines.join('\n').trim()}\n`;
}

export function renderLiveProfileHtml(p) {
  const canonical = `${SITE_ORIGIN}/directory/${p.slug}/`;
  const rich = p.rich_extras || p;
  const isUgc = Array.isArray(p.ugc_links)
    ? p.ugc_links.includes('website')
    : p.editorial_link_status !== 'editorial_cleared';
  const rel = isUgc ? 'ugc nofollow' : 'noopener';
  const normalized = {
    slug: p.slug,
    company: p.company,
    website: p.website,
    founder: p.founder || null,
    tagline: p.tagline || '',
    who_its_for: p.who_its_for || '',
    about: p.about || '',
    about_you: p.about_you || '',
    city: p.city || '',
    industry: p.industry || '',
    linkedin: p.linkedin || null,
    can_help: p.can_help || [],
    org_same_as: rich.org_same_as || [],
    faq: rich.faq || [],
  };
  const schemas = buildJsonLdPreview(normalized);
  const title = p.founder ? `${p.founder}, ${p.company} - Remote Builders` : `${p.company} - Remote Builders`;
  const desc = p.tagline || p.who_its_for || `${p.company} in the Remote Builders founder directory.`;
  const jsonLdTags = schemas
    .map(s => `<script type="application/ld+json">${JSON.stringify(s).replace(/</g, '\\u003c')}</script>`)
    .join('\n');

  const faqHtml = rich.faq?.length
    ? `<section><h2>Questions about ${esc(p.company)}</h2><dl>${rich.faq.map(f => `<dt>${esc(f.q)}</dt><dd>${esc(f.a)}</dd>`).join('')}</dl></section>`
    : '';
  const linksHtml = rich.key_links?.length
    ? `<section><h2>Explore ${esc(p.company)}</h2><ul>${rich.key_links.map(l => `<li><a href="${esc(l.url)}" rel="${rel}">${esc(l.label)}</a></li>`).join('')}</ul></section>`
    : '';
  const factsHtml = rich.key_facts?.length
    ? `<section><h2>Key facts</h2><dl>${rich.key_facts.map(f => `<dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd>`).join('')}</dl></section>`
    : '';

  return `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<link rel="alternate" type="text/markdown" href="${esc(`${SITE_ORIGIN}/directory/${p.slug}.md`)}">
${jsonLdTags}
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.6;color:#111}a{color:#0f4c81}dt{font-weight:600;margin-top:.75rem}dd{margin-left:0}</style>
</head>
<body>
<nav><a href="${SITE_ORIGIN}/">Remote Builders</a> / <a href="${SITE_ORIGIN}/directory/">Directory</a></nav>
<main>
<h1>${esc(p.founder || p.company)}</h1>
${p.founder ? `<p><strong>${esc(p.company)}</strong></p>` : ''}
<p>${esc(desc)}</p>
<p><a href="${esc(p.website)}" rel="${rel}">Visit ${esc(p.company)}</a>${rich.cta ? ` | <a href="${esc(rich.cta.url)}" rel="${rel}">${esc(rich.cta.label)}</a>` : ''}</p>
${p.about ? `<section><h2>About ${esc(p.company)}</h2><p>${esc(p.about)}</p></section>` : ''}
${p.about_you ? `<section><h2>About ${esc(p.founder || 'the founder')}</h2><p>${esc(p.about_you)}</p></section>` : ''}
${factsHtml}
${faqHtml}
${linksHtml}
</main>
</body>
</html>
`;
}

export async function pingIndexNow(slug, { env = process.env, fetchImpl = fetch } = {}) {
  const key = String(env.INDEXNOW_KEY || '').trim();
  if (!key || !slug) return { sent: false, reason: 'unconfigured' };
  try {
    const res = await fetchImpl('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: 'remotebuilders.io',
        key,
        keyLocation: `${SITE_ORIGIN}/${key}.txt`,
        urlList: [`${SITE_ORIGIN}/directory/${slug}/`],
      }),
      signal: AbortSignal.timeout(5000),
    });
    return { sent: res.ok, status: res.status };
  } catch {
    return { sent: false, status: 0 };
  }
}
