// Content, vertical, dash, contact-detail, and domain safety checks.
// Mirrors remote-builders/scripts/directory.mjs and scripts/directory-holds.mjs.

const CONFIRMED_CLAIM = /southeast asia['\u2019]s largest tech community|largest in bali/gi;

export const PUBLIC_WORD_PATTERNS = {
  MEMBER_COUNT: /(?:\d[\d,.]*\s*k?\+?|\b(?:hundreds|thousands|millions))\s+(?:of\s+)?(?:[a-z-]+\s+)?(?:members?|connections?)\b/i,
  LARGEST: /\b(?:largest|biggest)\b/i,
  CONTACT: /[^\s@]+@[^\s@]+\.[a-z]{2,}|\+?\d(?:[ ()-]*\d){8,}|\b(?:t\.me|telegram\.me|wa\.me|chat\.whatsapp\.com)\//i,
};

export const HELD_KINDS = [
  ['tobacco or vaping', new RegExp([
    String.raw`\btobacc(o|onists?)\b(?![\s-]?free\b)`, String.raw`\bcigar(s|ettes?|illos?)?\b`, String.raw`\be-?cig(arettes?|s)?\b`,
    String.raw`\bvap(e|es|ers?|ing)\b`, String.raw`\bvapori[sz]ers?\b`, String.raw`\be-?(liquids?|juices?)\b`,
    String.raw`\bnicotine\b(?![\s-]?(free|replacement)\b)`, String.raw`\b(snus|shisha|hookahs?|kretek|rokok|iqos|juul)\b`,
    String.raw`\bsmoke ?shops?\b`,
  ].join('|'), 'i')],
  ['gambling', new RegExp([
    String.raw`\bgambl(e|es|ing|ers?)\b`, String.raw`\bcasinos?\b`, String.raw`\bbetting\b`, String.raw`\bsportsbooks?\b`,
    String.raw`\bbookmakers?\b`, String.raw`\bbookies?\b`, String.raw`(?<!(planning|scrum)[\s-]?)\bpoker\b`,
    String.raw`\b(roulette|blackjack|baccarat|togel|gacor|i-?gaming|wagering)\b`, String.raw`\blotter(y|ies)\b`, String.raw`\blotto\b`,
    String.raw`\bjackpots?\b`, String.raw`\bslot ?(machines?|games?|sites?|online|gacor)\b`, String.raw`\bonline slots?\b`,
    String.raw`\b(situs|game) ?slots?\b`, String.raw`\bjudi ?(online|bola|slots?)\b`, String.raw`\bsitus judi\b`,
  ].join('|'), 'i')],
  ['adult', new RegExp([
    String.raw`\bporn(o|ography|ographic)?\b`, String.raw`\b(xxx|nsfw|hentai|bokep|bdsm|fansly)\b`, String.raw`\bonly ?fans\b`,
    String.raw`\bescorts?\b`, String.raw`\b(web)?cam ?(girls?|boys?|models?|shows?|sites?)\b`, String.raw`\berotic(a|ism)?\b`,
    String.raw`\bsex ?(toys?|shops?|cams?|chat|dolls?|work(ers?)?)\b`,
    String.raw`\badult ?(content|entertainment|toys?|sites?|videos?|films?|industry|chat|stores?|shops?)\b`,
    String.raw`\bstrip ?clubs?\b`, String.raw`\bbrothels?\b`, String.raw`\bfetish(es)?\b`,
    String.raw`\bsugar ?(dadd(y|ies)|bab(y|ies)|momm(y|ies))\b`,
  ].join('|'), 'i')],
  ['cannabis or CBD', new RegExp([
    String.raw`\b(cannabis|marijuana|ganja|cannabidiol|thc)\b`, String.raw`\bdispensar(y|ies)\b`, String.raw`\bedibles\b`,
    String.raw`\bcbd ?(oils?|gumm(y|ies)|vapes?|edibles?|tinctures?|creams?|balms?|capsules?|flowers?|isolate|drops|skincare|for (pets|dogs|cats|sleep|anxiety|pain))\b`,
    String.raw`\bhemp ?(oils?|flowers?|buds?|extracts?|cbd|gumm(y|ies))\b`,
    String.raw`\bweed ?(delivery|shops?|stores?|strains?|seeds|edibles|gumm(y|ies)|pens?|dispensar(y|ies))\b`,
    String.raw`\bdelta[\s-]?(8|9|10)[\s-]?(thc|carts?|gumm(y|ies)|vapes?|flowers?|edibles?)\b`,
  ].join('|'), 'i')],
  ['kratom', new RegExp([String.raw`\bkratom\b`, String.raw`\bmitragyn(a|ine)\b`].join('|'), 'i')],
  ['weapons', new RegExp([
    String.raw`\bfirearms?\b`, String.raw`\bammunition\b`, String.raw`\bammo ?(shops?|stores?|sales|wholesale|for sale)\b`,
    String.raw`\bguns? ?(shops?|stores?|dealers?|sales|ranges?|parts|holsters?|for sale)\b`, String.raw`\b(hand|machine|stun|ghost) ?guns?\b`,
    String.raw`\bshotguns\b`, String.raw`\brifles?\b`, String.raw`\bpistols?\b`, String.raw`\b(switchblades?|crossbows?|tasers?|explosives)\b`,
    String.raw`\bbrass knuckles\b`, String.raw`\bpepper spray\b`, String.raw`\barms (dealers?|trade|trading|sales)\b`,
    String.raw`\bweapons? ?(dealers?|shops?|stores?|sales|trade|trading|suppliers?|manufactur(er|ers|ing))\b`,
  ].join('|'), 'i')],
  ['pharmacy', new RegExp([
    String.raw`\b(online|internet|mail[\s-]?order|discount|cheap|canadian|mexican|overseas|international|generic) ?pharmac(y|ies)\b`,
    String.raw`\bpharmac(y|ies) ?(online|deals|discounts?|for sale)\b`, String.raw`\bdrugstores?\b`, String.raw`\b(viagra|cialis|levitra|sildenafil|tadalafil|vardenafil)\b`,
    String.raw`\b(oxycodone|oxycontin|hydrocodone|fentanyl|tramadol|xanax|alprazolam|valium|diazepam|adderall|modafinil|codeine|percocet|vicodin)\b`,
    String.raw`\b(ozempic|wegovy|mounjaro|zepbound|semaglutide|tirzepatide)\b`, String.raw`\banabolic steroids?\b`,
    String.raw`\bsteroids? ?(for sale|shops?|stores?|cycles?|online)\b`, String.raw`\bsarms\b`, String.raw`\b(no|without( a)?) prescriptions?\b`,
  ].join('|'), 'i')],
  ['link farm or PBN', new RegExp([
    String.raw`\bbuy ?(dofollow|pbn|guest ?post|casino|gambling) ?backlinks?\b`,
    String.raw`\bpbn ?(links?|network|hosting)\b`,
    String.raw`\bessay ?(writing ?service|mill)\b`,
  ].join('|'), 'i')],
];

const HOST_WORDS = {
  'tobacco or vaping': ['cigar', 'tobacco', 'vape', 'vaping', 'eliquid', 'shisha', 'hookah'],
  gambling: ['casino', 'gambl', 'betting', 'sportsbook', 'poker', 'roulette', 'blackjack', 'baccarat', 'togel'],
  adult: ['porn', 'xxx', 'onlyfans', 'fansly', 'escort', 'hentai', 'camgirl', 'sextoy', 'bokep'],
  'cannabis or CBD': ['cannabis', 'marijuana', 'cbdoil', 'cbdgumm', 'dispensary', 'weedshop', 'weeddelivery'],
  kratom: ['kratom'],
  weapons: ['firearm', 'ammunition', 'gunshop', 'gunstore', 'handgun'],
  pharmacy: ['drugstore', 'viagra', 'sildenafil', 'tadalafil'],
};

const PLANNING_POKER = /(plan|planit|planning|pointing|scrum|agile|story|sprint)[a-z]*poker|poker(planning|plan|points?|estimat)/;

const MULTI_PART_TLDS = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'com.br',
  'com.sg', 'com.my', 'co.id', 'co.in', 'com.mx', 'com.tr', 'co.za', 'com.hk', 'com.tw',
]);

export function plainDashes(s) {
  return String(s ?? '')
    .replace(/\s*\u2014\s*/g, ' - ')
    .replace(/(\s*)\u2013(\s*)/g, (_, a, b) => (a || b ? ' - ' : '-'));
}

export function cleanText(value, max = 600) {
  return plainDashes(String(value ?? ''))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function cleanUrl(value, max = 300) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

export function slugify(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function publicWordProblems(fields) {
  const { MEMBER_COUNT, LARGEST, CONTACT } = PUBLIC_WORD_PATTERNS;
  const list = fields.map(f => String(f ?? ''));
  return [
    [MEMBER_COUNT, 'no unverified count of members or connections'],
    [LARGEST, 'no "largest" or "biggest" claim in profile copy'],
    [CONTACT, 'no email address, phone number, or chat invite link in public copy'],
  ]
    .filter(([pattern]) => list.some(field => pattern.test(field.replace(CONFIRMED_CLAIM, ''))))
    .map(([, why]) => why);
}

export function heldKind(text) {
  const s = String(text ?? '');
  return HELD_KINDS.find(([, pattern]) => pattern.test(s))?.[0] ?? '';
}

export function heldHostKind(url) {
  let host;
  try {
    host = new URL(String(url ?? '')).hostname.toLowerCase();
  } catch {
    return '';
  }
  const planning = PLANNING_POKER.test(host.replace(/[^a-z\d]/g, ''));
  const labels = host.split(/[.-]/).filter(Boolean);
  const said = w => labels.some(l => l.includes(w)) && !(planning && w === 'poker');
  return Object.entries(HOST_WORDS).find(([, words]) => words.some(said))?.[0] ?? '';
}

export function listingHeldKind(m) {
  const richParts = [
    ...(Array.isArray(m.key_facts) ? m.key_facts.flatMap(f => [f?.label, f?.value]) : []),
    ...(Array.isArray(m.best_for) ? m.best_for : []),
    ...(Array.isArray(m.faq) ? m.faq.flatMap(f => [f?.q, f?.a]) : []),
    ...(Array.isArray(m.quotes) ? m.quotes.map(q => q?.text) : []),
    ...(Array.isArray(m.key_links) ? m.key_links.map(l => l?.label) : []),
    m.cta?.label,
  ];
  const said = [
    m.company,
    m.tagline,
    m.about,
    m.who_its_for,
    ...(Array.isArray(m.can_help) ? m.can_help : []),
    ...richParts,
  ]
    .map(v => String(v ?? ''))
    .join(' | ');
  const splitCamel = said.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  const urlChecks = [
    m.website,
    ...(Array.isArray(m.key_links) ? m.key_links.map(l => l?.url) : []),
    m.cta?.url,
  ];
  return (
    heldKind(said) ||
    heldKind(splitCamel) ||
    urlChecks.map(heldHostKind).find(Boolean) ||
    ''
  );
}

export function rootDomain(urlOrHost) {
  let host;
  try {
    host = urlOrHost.includes('://') ? new URL(urlOrHost).hostname : String(urlOrHost);
  } catch {
    return '';
  }
  host = host.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  const parts = host.split('.').filter(Boolean);
  if (parts.length < 2) return '';
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

export function sameRootDomain(urlA, urlB) {
  const a = rootDomain(urlA);
  const b = rootDomain(urlB);
  return Boolean(a && b && a === b);
}

export function hostMatchesAllowlist(url, allowlist) {
  let host;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    host = u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return false;
  }
  if (allowlist.has(host)) return true;
  const root = rootDomain(host);
  return allowlist.has(root);
}

export function isValidHttpsUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:') return false;
    if (!u.hostname || !u.hostname.includes('.')) return false;
    if (u.username || u.password) return false;
    // Block localhost and raw IP addresses.
    if (u.hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname) || u.hostname.endsWith('.local')) return false;
    return true;
  } catch {
    return false;
  }
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(value ?? '').trim());
}

export function emailDomainMatchesWebsite(email, website) {
  if (!isValidEmail(email) || !isValidHttpsUrl(website)) return false;
  const emailHost = String(email).trim().toLowerCase().split('@')[1];
  return sameRootDomain(emailHost, website);
}
