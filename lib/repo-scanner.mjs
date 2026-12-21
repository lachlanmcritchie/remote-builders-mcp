// Zero-dependency local repository scanner for `remotebuilders profile init`.
// Extracts public product metadata from package.json, README.md, index.html, and .git/config
// without reading secrets or .env files.

import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

async function readIfExists(filePath, maxChars = 16000) {
  try {
    const text = await readFile(filePath, 'utf8');
    return text.slice(0, maxChars);
  } catch {
    return null;
  }
}

function cleanLine(s) {
  return String(s || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeHttpsUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  try {
    const u = new URL(s.startsWith('http') ? s : `https://${s}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (/localhost|127\.0\.0\.1|example\.com$/i.test(u.hostname)) return null;
    u.protocol = 'https:';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function parseGitHubUrl(raw) {
  const s = String(raw || '').trim();
  const ssh = /^git@github\.com:([^/]+)\/([^/.]+)(?:\.git)?$/i.exec(s);
  if (ssh) return `https://github.com/${ssh[1]}/${ssh[2]}`;
  const https = /^https?:\/\/github\.com\/([^/]+)\/([^/.#\s]+)(?:\.git)?/i.exec(s);
  if (https) return `https://github.com/${https[1]}/${https[2]}`;
  return null;
}

function titleFromSlug(name) {
  return String(name || '')
    .replace(/^@[^/]+\//, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim();
}

function extractReadmeOverview(md) {
  if (!md) return { heading: null, paragraphs: [] };
  const lines = md.split(/\r?\n/);
  let heading = null;
  const paragraphs = [];
  let buf = [];
  let inCode = false;

  const flush = () => {
    const joined = cleanLine(buf.join(' '));
    buf = [];
    if (joined.length >= 30 && !joined.startsWith('![') && !joined.startsWith('[![')) {
      paragraphs.push(joined.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[`*_]/g, ''));
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    if (!heading && /^#\s+(.+)/.test(line)) {
      heading = cleanLine(line.replace(/^#\s+/, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'));
      continue;
    }
    if (/^#{1,6}\s/.test(line) || line === '' || line.startsWith('<img') || line.startsWith('[![') || line.startsWith('![')) {
      flush();
      continue;
    }
    if (/^[-*+]\s/.test(line)) continue;
    buf.push(line);
    if (paragraphs.length >= 3) break;
  }
  flush();
  return { heading, paragraphs };
}

function extractHtmlMeta(html) {
  if (!html) return {};
  const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
  const descMatch = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(html)
    || /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i.exec(html);
  return {
    title: titleMatch ? cleanLine(titleMatch[1]) : null,
    description: descMatch ? cleanLine(descMatch[1]) : null,
  };
}

export async function scanRepoForProfile(dir = process.cwd()) {
  const [pkgRaw, readmeRaw, htmlRaw, gitCfgRaw] = await Promise.all([
    readIfExists(join(dir, 'package.json')),
    readIfExists(join(dir, 'README.md')),
    readIfExists(join(dir, 'index.html')),
    readIfExists(join(dir, '.git', 'config')),
  ]);

  let pkg = null;
  if (pkgRaw) {
    try {
      pkg = JSON.parse(pkgRaw);
    } catch {
      pkg = null;
    }
  }

  const readme = extractReadmeOverview(readmeRaw);
  const html = extractHtmlMeta(htmlRaw);

  let githubUrl = null;
  if (pkg?.repository) {
    const repoStr = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository.url;
    githubUrl = parseGitHubUrl(repoStr);
  }
  if (!githubUrl && gitCfgRaw) {
    const m = /url\s*=\s*(.+)/i.exec(gitCfgRaw);
    if (m) githubUrl = parseGitHubUrl(m[1]);
  }

  const website = normalizeHttpsUrl(pkg?.homepage) || 'https://your-company-domain.com';
  const company = cleanLine(
    readme.heading || (pkg?.name ? titleFromSlug(pkg.name) : titleFromSlug(basename(dir))),
  ).slice(0, 80);

  const tagline = cleanLine(
    pkg?.description || html.description || readme.paragraphs[0] || '',
  ).slice(0, 120);

  const about = cleanLine(readme.paragraphs.slice(0, 2).join(' ') || pkg?.description || '').slice(0, 600);

  const keywordBlob = `${company} ${tagline} ${(pkg?.keywords || []).join(' ')}`.toLowerCase();
  const isAi = /\b(ai|llm|agent|mcp|model|gpt|claude)\b/.test(keywordBlob);
  const business_type = isAi ? 'AI product' : 'SaaS';
  const industry = isAi ? 'AI product builder' : 'SaaS founder';

  const authorName =
    typeof pkg?.author === 'string'
      ? cleanLine(pkg.author.replace(/<[^>]+>|\([^)]+\)/g, ''))
      : cleanLine(pkg?.author?.name || '');

  const org_same_as = [];
  if (githubUrl) org_same_as.push(githubUrl);

  const key_links = website.startsWith('https://your-company-domain.com')
    ? []
    : [{ label: `${company} homepage`, url: `${website}/` }];

  return {
    company,
    website,
    founder: authorName || 'Your Name',
    founder_email: 'founder@your-company-domain.com',
    tagline: tagline || 'Clear one-line summary of what your product does and who it helps',
    who_its_for: 'Describe the specific team or founder persona who gets the most value from this product.',
    about: about || 'Write 2-3 clear sentences explaining what your company builds, how it works, and what makes it different.',
    about_you: 'Share your founder background, where you are based, and what you are building next.',
    city: 'Your City',
    business_type,
    industry,
    business_size: 'Just me',
    can_help: ['Building the product'],
    looking_for: ['Meeting other founders', 'Customers or partners'],
    key_facts: [
      { label: 'Category', value: business_type },
      { label: 'Founded', value: String(new Date().getUTCFullYear()) },
    ],
    best_for: [
      'Replace with ideal customer use case #1',
      'Replace with ideal customer use case #2',
    ],
    faq: [
      {
        q: `What does ${company} do?`,
        a: tagline || `${company} helps teams solve a concrete workflow problem.`,
      },
      {
        q: `Who is ${company} built for?`,
        a: 'Explain who benefits most and when another tool might be a better fit.',
      },
    ],
    key_links,
    org_same_as,
    _sources_detected: {
      package_json: Boolean(pkg),
      readme_md: Boolean(readmeRaw),
      index_html: Boolean(htmlRaw),
      git_remote: Boolean(githubUrl),
    },
  };
}
