import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProfileDraft } from '../lib/validate.mjs';

const RICH_PROFILE = {
  company: 'Harbour Cloud',
  website: 'https://harbourcloud.io',
  founder: 'Maya Lin',
  founder_email: 'maya@harbourcloud.io',
  tagline: 'Managed Postgres previews and edge branches for distributed engineering teams',
  who_its_for: 'Bootstrapped and seed-stage SaaS engineering teams shipping pull request environments every day without managing infrastructure.',
  about: 'Harbour Cloud gives remote engineering teams isolated Postgres branches for every GitHub pull request with deterministic seed data, zero cold starts, and predictable monthly pricing. Teams spin up preview environments in seconds, run integration tests cleanly, and tear them down automatically on merge.',
  about_you: 'Maya previously led developer infrastructure teams in Singapore and Sydney before building Harbour Cloud remotely from Bali.',
  city: 'Canggu, Bali',
  industry: 'SaaS founder',
  business_type: 'SaaS',
  business_size: '2 to 5',
  linkedin: 'https://www.linkedin.com/in/mayalin-example/',
  can_help: ['Building the product', 'Operations and systems'],
  looking_for: ['Meeting other founders', 'Customers or partners'],
  key_facts: [
    { label: 'Founded', value: '2025' },
    { label: 'Focus', value: 'Postgres preview branching' },
  ],
  best_for: [
    'Distributed SaaS teams running preview databases on every pull request',
    'Founders migrating off fragile shared staging databases',
    'Agencies delivering isolated client review environments',
  ],
  faq: [
    { q: 'What does Harbour Cloud do?', a: 'Harbour Cloud provisions isolated Postgres branches automatically for each pull request so engineers test schema migrations safely.' },
    { q: 'Who is Harbour Cloud built for?', a: 'Remote SaaS and AI product teams shipping fast with GitHub pull requests and automated end-to-end test suites.' },
    { q: 'How is Harbour Cloud priced?', a: 'Flat monthly team plans with included preview hours and automatic branch sleep when inactive.' },
  ],
  key_links: [
    { label: 'Postgres branching', url: 'https://harbourcloud.io/features/branching' },
    { label: 'Documentation', url: 'https://docs.harbourcloud.io/quickstart' },
    { label: 'Pricing', url: 'https://harbourcloud.io/pricing' },
  ],
  cta: { label: 'Start free trial', url: 'https://harbourcloud.io/signup' },
  org_same_as: [
    'https://github.com/harbourcloud',
    'https://www.linkedin.com/company/harbourcloud',
    'https://www.g2.com/products/harbourcloud/reviews',
  ],
  ratings: [
    { platform: 'G2', rating: 4.9, count: 24, url: 'https://www.g2.com/products/harbourcloud/reviews' },
  ],
  ratings_checked: '2026-12-20',
};

test('a complete, domain-matched rich profile passes with 100/100 score and full JSON-LD', async () => {
  const res = await validateProfileDraft(RICH_PROFILE);
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  assert.equal(res.strength_score, 100);
  assert.equal(res.google_index_eligible, true);
  assert.equal(res.domain_match_email, true);
  assert.equal(res.link_rel_initial, 'ugc nofollow');
  assert.equal(res.link_rel_after_editorial_clearance, 'noopener');
  assert.equal(res.json_ld_preview.length, 3); // ProfilePage, Organization, FAQPage
  assert.equal(res.json_ld_preview[2]['@type'], 'FAQPage');
});

test('key_links and cta block third-party client domains (anti-link-stuffing lock)', async () => {
  const res = await validateProfileDraft({
    ...RICH_PROFILE,
    key_links: [{ label: 'Sneaky client', url: 'https://unrelated-client.example/promo' }],
    cta: { label: 'External CTA', url: 'https://another-site.example/buy' },
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some(e => e.field === 'key_links' && e.message.includes('same root domain')));
  assert.ok(res.errors.some(e => e.field === 'cta' && e.message.includes('same root domain')));
});

test('org_same_as rejects non-allowlisted domains', async () => {
  const res = await validateProfileDraft({
    ...RICH_PROFILE,
    org_same_as: ['https://random-pbn-blog.example/harbour'],
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some(e => e.field === 'org_same_as'));
});

test('directory holds catch gambling/casino/pharmacy words even inside rich FAQ or key_facts', async () => {
  const res = await validateProfileDraft({
    ...RICH_PROFILE,
    faq: [{ q: 'Do you support online casino payments?', a: 'Yes, best online slots and sportsbook tools.' }],
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some(e => e.field === 'policy' && e.message.includes('gambling')));

  // Planning poker agile tool must STILL pass!
  const agile = await validateProfileDraft({
    ...RICH_PROFILE,
    company: 'Planning Poker Live',
    website: 'https://planningpoker.example',
    founder_email: 'team@planningpoker.example',
    key_links: [],
    cta: null,
    tagline: 'Agile story-point planning poker for distributed Scrum teams',
  });
  assert.equal(agile.ok, true, JSON.stringify(agile.errors));
});

test('public copy rules reject largest/biggest claims, member counts, and contact info', async () => {
  const res = await validateProfileDraft({
    ...RICH_PROFILE,
    about: 'We are the largest platform with 50,000 members. Reach us at sales@harbourcloud.io.',
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.filter(e => e.field === 'copy_policy').length >= 2);
});

test('en and em dashes are normalized to plain hyphens cleanly', async () => {
  const res = await validateProfileDraft({
    ...RICH_PROFILE,
    tagline: 'Fast Postgres branches — built for teams (2–50 engineers)',
  });
  assert.equal(res.ok, true);
  assert.doesNotMatch(res.normalized.tagline, /[–—]/);
  assert.equal(res.normalized.tagline, 'Fast Postgres branches - built for teams (2-50 engineers)');
});
