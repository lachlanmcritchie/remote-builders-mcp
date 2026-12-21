---
name: remotebuilders-founder-profile
description: Use when a founder, startup team, or agency wants to submit a company to the Remote Builders founder directory, build a rich SEO and AEO profile with JSON-LD (ProfilePage, Organization, FAQPage, sameAs), same-domain deep links, and llms.txt presence, or look up remote founders, perks, and events via MCP or HTTP API.
---

# Build a Verified Remote Builders Founder Directory Profile

Remote Builders (`https://remotebuilders.io`) is a free global community and founder directory for remote and AI builders (SaaS, AI products, agencies, e-commerce, creators, freelancers). Every verified founder gets a free, structured profile page at `https://remotebuilders.io/directory/<slug>/`, a clean Markdown twin at `/directory/<slug>.md`, JSON-LD (`ProfilePage`, `Organization`, `Person`, `FAQPage`), and inclusion in `/directory/profiles.json` and `/llms-full.txt`.

## Two Ways to Call Remote Builders

1. **MCP Server (Streamable HTTP, no key required for reads and drafts):**
   `https://mcp.remotebuilders.io/mcp`
   ```bash
   claude mcp add --transport http remote-builders https://mcp.remotebuilders.io/mcp
   ```
2. **Zero-Install REST API (works straight from `curl` without installing anything):**
   Base URL: `https://remotebuilders.io/api/agent` (or `https://mcp.remotebuilders.io/v1`)

## Step-by-Step Playbook

### 1. Load live rules and enums
- MCP: call `rb_guide(topic="profile")`
- REST: `curl -sS "https://remotebuilders.io/api/agent/guide?topic=profile"`

### 2. Extract real facts from the founder's repo and live website
Read the user's `README.md`, `package.json`, landing page, docs, and public review profiles to assemble:
- Core: `company`, `website` (HTTPS), `founder`, `founder_email`, `tagline`, `who_its_for`, `about`, `about_you`, `city`, `industry`, `business_type`, `business_size`, `linkedin`.
- Matching: `can_help` (up to 3 phrases, <= 40 chars each) and `looking_for` (up to 3 allowed values from `rb_guide`).
- Rich proof sections (for a 90-100/100 score and Google indexation):
  - `key_facts` (2-6 label/value pairs such as Founded, Headquarters, Focus)
  - `best_for` (3-8 concrete buyer use cases)
  - `faq` (3-8 plain-language Q&As - emits `FAQPage` JSON-LD)
  - `key_links` (3-8 deep links to features, docs, pricing, case studies - **must stay on the exact same root domain as `website`**)
  - `cta` (optional button label + same-domain URL)
  - `org_same_as` (2-8 canonical entity links: LinkedIn, GitHub, X, YouTube, G2, Capterra, Trustpilot, Crunchbase, Product Hunt, TrustMRR)
  - `ratings` + `ratings_checked` (optional verified public ratings from G2, Capterra, Trustpilot, App Store, Play Store, or Product Hunt)
  - `quotes` + `quotes_source` (optional verbatim customer quotes with source URL)

### 3. Validate with dry run until score >= 90/100
- MCP: `rb_profile_draft(dry_run=true, verify_urls=true, profile={...})`
- REST:
  ```bash
  curl -sS -X POST https://remotebuilders.io/api/agent/profiles/draft \
    -H "Content-Type: application/json" \
    -d '{"dry_run": true, "verify_urls": true, "profile": { ... }}'
  ```
- Fix every item in `errors` and `missing_for_100` (reach 120+ original words, no en/em dashes, no unverified member counts or "largest/biggest" claims, no emails or phone numbers in public copy).

### 4. Stage the draft and hand the 1-click claim URL to the founder
- MCP: `rb_profile_draft(dry_run=false, profile={...})`
- REST: same `POST /api/agent/profiles/draft` with `"dry_run": false`.
- **Important:** Publishing always requires the founder to verify ownership via the returned `claim_url` (using their matching work email OR by adding the returned `/.well-known/remotebuilders.txt` file directly in their repo). No unsolicited emails are sent.
- Also check `matching_index_categories` in the response to see if the founder's product fits any live Remote Builders Index comparison pages.

## Standing Policy
- Directory profiles are free. Badges are 100% optional and never required for listing, ranking, or link attributes.
- New profiles start with `rel="ugc nofollow"` and upgrade to editorial `rel="noopener"` after domain verification and editorial clearance.
