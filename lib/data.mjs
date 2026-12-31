// Live cached reader for remotebuilders.io public JSON datasets.
// Keeps read latency fast while always reflecting the live static site.

import { SITE_ORIGIN, DEFAULT_INDEX_HUBS } from './constants.mjs';

const TTL_MS = 5 * 60 * 1000; // 5 minutes in-memory cache per warm lambda
const cache = new Map();

async function fetchJsonCached(key, url, fetchImpl = fetch, fallback = null) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'RemoteBuilders-MCP/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    cache.set(key, { at: Date.now(), data });
    return data;
  } catch {
    if (hit) return hit.data;
    return fallback;
  }
}

export function clearCache() {
  cache.clear();
}

export async function getDirectoryProfiles(fetchImpl = fetch) {
  const data = await fetchJsonCached(
    'profiles',
    `${SITE_ORIGIN}/directory/profiles.json`,
    fetchImpl,
    { source: `${SITE_ORIGIN}/directory/`, count: 0, profiles: [] },
  );
  return Array.isArray(data?.profiles) ? data.profiles : [];
}

export async function getProfileDetail(slug, fetchImpl = fetch) {
  const cleanSlug = String(slug ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!cleanSlug) return null;
  // Try rich per-profile JSON twin first (available once remote-builders discovery PR deploys).
  const twin = await fetchJsonCached(
    `profile:${cleanSlug}`,
    `${SITE_ORIGIN}/directory/${cleanSlug}.json`,
    fetchImpl,
    null,
  );
  if (twin && twin.slug) return twin;
  // Fall back to summary feed entry.
  const list = await getDirectoryProfiles(fetchImpl);
  return list.find(p => p.slug === cleanSlug) ?? null;
}

export async function getPerks(fetchImpl = fetch) {
  const data = await fetchJsonCached(
    'perks',
    `${SITE_ORIGIN}/perks/perks.json`,
    fetchImpl,
    { perks: [] },
  );
  return Array.isArray(data?.perks) ? data.perks : Array.isArray(data) ? data : [];
}

export async function getIndexInventory(fetchImpl = fetch) {
  const remote = await fetchJsonCached(
    'inventory',
    `${SITE_ORIGIN}/index/inventory.json`,
    fetchImpl,
    null,
  );
  if (remote && Array.isArray(remote.categories) && remote.categories.length) {
    return remote;
  }
  return {
    source: `${SITE_ORIGIN}/partners/`,
    editorial_policy: `${SITE_ORIGIN}/editorial-policy/`,
    methodology: `${SITE_ORIGIN}/methodology/`,
    categories: DEFAULT_INDEX_HUBS,
  };
}

export async function getComparisonData(categoryOrGuideSlug, fetchImpl = fetch) {
  const inv = await getIndexInventory(fetchImpl);
  const needle = String(categoryOrGuideSlug ?? '').toLowerCase().trim();
  const match = inv.categories.find(
    c =>
      c.slug === needle ||
      c.guide_slug === needle ||
      (c.url && c.url.includes(`/${needle}/`)),
  );
  if (!match || !match.data_json) return { found: false, match: match ?? null, data: null };
  const data = await fetchJsonCached(`comp:${match.slug}`, match.data_json, fetchImpl, null);
  return { found: Boolean(data), match, data };
}

export function matchIndexCategories(textParts, inventory) {
  const haystack = textParts.filter(Boolean).join(' ').toLowerCase();
  if (!haystack) return [];
  const cats = inventory?.categories ?? DEFAULT_INDEX_HUBS;
  const scored = [];
  for (const cat of cats) {
    const terms = [
      ...(Array.isArray(cat.keywords) ? cat.keywords : []),
      ...String(cat.title ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4),
    ];
    let hits = 0;
    for (const term of new Set(terms)) {
      if (term.length >= 3 && haystack.includes(term.toLowerCase())) hits += term.includes(' ') ? 2 : 1;
    }
    if (hits > 0) scored.push({ cat, hits });
  }
  return scored
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 3)
    .map(({ cat }) => ({
      slug: cat.slug,
      title: cat.title,
      url: cat.url,
      status: cat.status ?? 'live',
      actions: [
        'Free: submit verifiable public facts via rb_index_fact (editorial review, no rank guarantee).',
        'Paid: check Fast-Track Fact Verification or Category Sponsor slots via rb_placement.',
      ],
    }));
}

export async function searchRemoteBuilders({ scope = 'directory', q = '', city = '', industry = '', limit = 15 } = {}, fetchImpl = fetch) {
  const cap = Math.min(Math.max(Number(limit) || 15, 1), 50);
  const needle = String(q ?? '').trim().toLowerCase();
  const cityNeedle = String(city ?? '').trim().toLowerCase();
  const indNeedle = String(industry ?? '').trim().toLowerCase();

  if (scope === 'directory' || scope === 'communities') {
    const profiles = await getDirectoryProfiles(fetchImpl);
    const filtered = profiles.filter(p => {
      if (cityNeedle && !String(p.city ?? '').toLowerCase().includes(cityNeedle)) return false;
      if (indNeedle && !String(p.industry ?? '').toLowerCase().includes(indNeedle)) return false;
      if (needle) {
        const hay = [p.name, p.business, p.one_liner, p.city, p.industry, p.slug].join(' ').toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    return {
      scope: 'directory',
      total_matches: filtered.length,
      items: filtered.slice(0, cap),
      directory_url: `${SITE_ORIGIN}/directory/`,
    };
  }

  if (scope === 'perks') {
    const perks = await getPerks(fetchImpl);
    const filtered = perks.filter(p => {
      if (!needle) return true;
      const hay = [p.name, p.vendor, p.category, p.offer, p.summary, p.description].join(' ').toLowerCase();
      return hay.includes(needle);
    });
    return {
      scope: 'perks',
      total_matches: filtered.length,
      items: filtered.slice(0, cap).map(p => ({
        id: p.id ?? p.slug,
        name: p.name ?? p.vendor,
        category: p.category ?? null,
        offer: p.offer ?? p.summary ?? null,
        url: p.id || p.slug ? `${SITE_ORIGIN}/perks/${p.id ?? p.slug}/` : `${SITE_ORIGIN}/perks/`,
      })),
      perks_url: `${SITE_ORIGIN}/perks/`,
    };
  }

  if (scope === 'comparisons' || scope === 'inventory' || scope === 'index' || scope === 'guides' || scope === 'all') {
    const inv = await getIndexInventory(fetchImpl);
    const filtered = inv.categories.filter(c => {
      if (!needle) return true;
      const hay = [c.slug, c.title, ...(c.keywords ?? [])].join(' ').toLowerCase();
      return hay.includes(needle);
    });
    // If the caller queried one exact comparison slug, attach the CC BY 4.0 data.json summary too.
    let dataset = null;
    if (scope === 'comparisons' && filtered.length === 1 && filtered[0].data_json) {
      const comp = await getComparisonData(filtered[0].slug, fetchImpl);
      if (comp.found) dataset = comp.data;
    }
    return {
      scope,
      total_matches: filtered.length,
      editorial_policy: `${SITE_ORIGIN}/editorial-policy/`,
      partners_url: `${SITE_ORIGIN}/partners/`,
      items: filtered.slice(0, cap),
      ...(dataset ? { dataset_preview: dataset } : {}),
    };
  }

  if (scope === 'events') {
    return {
      scope: 'events',
      events_url: `${SITE_ORIGIN}/events/`,
      feed_url: `${SITE_ORIGIN}/events/feed.xml`,
      bali_chapter_url: 'https://www.balistartupandtech.com',
      note: 'Upcoming Bali Startup & Tech and Remote Builders nights are listed live on /events/ and syndicated in /events/feed.xml.',
    };
  }

  return { error: `Unknown scope "${scope}". Use directory, comparisons, perks, events, or inventory.` };
}
