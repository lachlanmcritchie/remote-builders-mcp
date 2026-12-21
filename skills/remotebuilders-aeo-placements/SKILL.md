---
name: remotebuilders-aeo-placements
description: Use when a SaaS, AI, fintech, or developer-tool company or an off-page SEO/AEO/GEO agency wants to audit Remote Builders Index comparison pages and CC BY 4.0 datasets, submit verifiable vendor fact corrections for AI answers (ChatGPT, Perplexity, Google AI Mode), or quote and request labelled Sponsored Spotlights, Fast-Track Verification, Commissioned Comparisons, or Data Partner packages.
---

# Audit Remote Builders Index & Book Credible AEO Placements

The **Remote Builders Index** (`https://remotebuilders.io/partners/`) publishes evidence-backed comparison hubs, alternatives pages, and downloadable CC BY 4.0 datasets (`data.json` and `data.csv`) used by remote founders and answer engines.

## Editorial Rules (Non-Negotiable)
Read full policy: `https://remotebuilders.io/editorial-policy/` and `https://remotebuilders.io/methodology/`.
- **Rank cannot be bought.** Editorial scores and picks come strictly from dated, sourced public facts and published formulas.
- **Paid placements sit outside ranked lists**, clearly labelled `Sponsored`, with `rel="sponsored"`.
- **Free Vendor Right-of-Reply:** Any vendor can submit verifiable pricing or feature updates (with public `source_url` and a verbatim quote of 3 to 25 words) for free at any time.

## Endpoints
- **MCP (Streamable HTTP):** `https://mcp.remotebuilders.io/mcp`
- **Zero-Install REST API:** `https://remotebuilders.io/api/agent` (or `https://mcp.remotebuilders.io/v1`)

## Step-by-Step Playbook

### 1. Inspect live comparison coverage and sponsorship inventory
- MCP: `rb_placement(action="inventory", category="<keywords>")` or `rb_search(scope="comparisons", q="<keywords>")`
- REST: `curl -sS "https://remotebuilders.io/api/agent/placements/inventory"`

### 2. Submit verifiable product facts (Free)
If a product's pricing, fee, limit, or country coverage changed:
- MCP: `rb_index_fact(category_slug=..., product_name=..., field_key=..., proposed_value=..., source_url=..., quote=..., submitter_email=...)`
- REST: `POST https://remotebuilders.io/api/agent/index/corrections`
- The server fetches `source_url` live and verifies the verbatim <= 25-word quote before queuing for editorial review.

### 3. Quote and request a Paid Placement (4 Policy-Clean Tiers)
- `fast_track`: Expedited 5-business-day editorial fact audit into a matching Index hub + CC BY 4.0 data downloads + quarterly rechecks (zero rank guarantee).
- `category_sponsor`: Labelled Sponsored Spotlight box outside the ranked list with editor-written honest-lane positioning, logo, `rel="sponsored"` CTA, optional member perk highlight, and locked annual renewal.
- `commissioned_comparison`: Brand-funded deep-dive comparison or alternatives dossier built on the Index evidence standard with explicit funding disclosure and independent methodology.
- `data_partner`: Twice-yearly Stack Survey category co-funding + multi-hub Category Sponsors + perks + newsletter/event spotlight.

Quote via MCP or REST:
```bash
curl -sS -X POST https://remotebuilders.io/api/agent/placements/quote \
  -H "Content-Type: application/json" \
  -d '{"tier": "category_sponsor", "target_categories": ["ai-coding-assistants"], "website": "https://example.com", "is_agency": true}'
```

Request a structured commercial booking (generates annual Stripe Payment Link or invoice after editorial and copy approval):
- MCP: `rb_placement(action="request", tier=..., company=..., website=..., contact_email=..., target_categories=[...], proposed_honest_lane=...)`
- REST: `POST https://remotebuilders.io/api/agent/placements/request`

### 4. Agency Partner Program
Verified off-page SEO, PR, and GEO agencies can register for a free Agency Partner Key (`X-RB-Agency-Key`) to receive higher free founder-profile draft quotas (up to 20/day, always founder-verified) plus **20% recurring annual commission** on Tier 2 to 4 sponsorships introduced.
