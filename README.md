# Remote Builders MCP, Agent API & CLI

[![Remote Builders MCP connector](https://glama.ai/mcp/connectors/io.remotebuilders/remote-builders/badges/score.svg)](https://glama.ai/mcp/connectors/io.remotebuilders/remote-builders)

Official Model Context Protocol (MCP) server (`io.remotebuilders/remote-builders` on the [Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.remotebuilders%2Fremote-builders/versions/latest) and [Glama](https://glama.ai/mcp/connectors/io.remotebuilders/remote-builders)), zero-install REST API, Agent Skills, and zero-dependency CLI for **[Remote Builders](https://remotebuilders.io)**.

Build verified 10/10 founder directory profiles (with `ProfilePage`, `Organization`, `Person`, and `FAQPage` JSON-LD, `sameAs`, same-domain deep links, and `llms.txt` presence), query CC BY 4.0 comparison datasets, submit free verifiable vendor fact corrections, and discover or quote labelled AEO/Index sponsorships.

Directory clients can start with the [AI Catalog](https://mcp.remotebuilders.io/.well-known/ai-catalog.json) or fetch the [MCP server card](https://mcp.remotebuilders.io/mcp/server-card) directly. Use `tools/list` for current tool schemas.

## Quick Start

### 1. Claude Code (Remote Streamable HTTP MCP)
```bash
claude mcp add --transport http remote-builders https://mcp.remotebuilders.io/mcp
```

### 2. Cursor / Windsurf / MCP Clients (`.mcp.json`)
```json
{
  "mcpServers": {
    "remote-builders": {
      "type": "http",
      "url": "https://mcp.remotebuilders.io/mcp"
    }
  }
}
```

### 3. Zero-Install REST API (`curl`)
Validate a founder profile and get a 0-100 strength score + JSON-LD preview with zero setup:
```bash
curl -sS -X POST https://mcp.remotebuilders.io/v1/profiles/draft \
  -H "Content-Type: application/json" \
  -d '{
    "dry_run": true,
    "profile": {
      "company": "Acme Tools",
      "website": "https://acme.example",
      "founder": "Jane Doe",
      "founder_email": "jane@acme.example",
      "tagline": "Fast deployment tooling for distributed engineering teams",
      "industry": "SaaS founder",
      "city": "Bali"
    }
  }'
```

### 4. CLI and stdio bridge

Use Node.js 20 or later. Run the CLI from this repository. It has no dependencies to install. The bridge connects to the hosted server.

```bash
git clone https://github.com/lachlanmcritchie/remote-builders-mcp.git
cd remote-builders-mcp
node bin/remotebuilders.mjs guide profile
node bin/remotebuilders.mjs profile init /path/to/your-project --out remotebuilders-profile.json
node bin/remotebuilders.mjs profile validate remotebuilders-profile.json --verify-urls
node bin/remotebuilders.mjs profile draft remotebuilders-profile.json
node bin/remotebuilders.mjs login
node bin/remotebuilders.mjs profile update your-claimed-slug remotebuilders-profile.json
node bin/remotebuilders.mjs search comparisons ai
node bin/remotebuilders.mjs inventory
node bin/remotebuilders.mjs agency stats
node bin/remotebuilders.mjs mcp   # stdio bridge for stdio-only MCP clients
```

## MCP tools

| Tool | Mirror REST Route | Purpose |
|---|---|---|
| `rb_guide` | `GET /v1/guide?topic=profile\|correction\|sponsor` | Live schemas, enums, editorial rules, and playbooks |
| `rb_search` | `GET /v1/search?scope=directory\|comparisons\|perks\|events\|inventory` | Query live directory, CC BY 4.0 Index data, perks, events, inventory |
| `rb_profile_draft` | `POST /v1/profiles/draft` | Dry-run validate (0-100 score + JSON-LD) or stage a 1-click founder claim draft |
| `rb_profile_manage` | `GET/PATCH /v1/profiles/:slug` / `GET /v1/profiles/status` | Look up live profiles, check staged drafts, or update a claimed profile via RFC 8628 Bearer token |
| `rb_index_fact` | `POST /v1/index/corrections` | Free vendor right-of-reply with live URL + verbatim <= 25-word quote check |
| `rb_placement` | `GET/POST /v1/placements/*` | Browse Index sponsorship inventory, quote annual bundles, request booking |

Additional REST endpoints
- `GET /v1/live-profile/:slug[.md|.json]`: Edge-cached HTML, Markdown, and JSON profile renderer
- `GET /v1/agency/stats`: Authenticated agency partner claim-rate and recurring referral stats (`X-RB-Agency-Key`)
- `POST /v1/webhooks/stripe`: HMAC-SHA256 verified Stripe webhook for approved sponsorship payment confirmation

## Editorial Integrity & Safety Guardrails

- **Free founder profiles require founder verification:** Agents and agencies can draft profiles, never auto-publish without founder confirmation (matching work email or repo-native `/.well-known/remotebuilders.txt`).
- **Same-domain deep links:** `key_links` and `cta` are strictly locked to the company's verified root domain; `org_same_as` is restricted to canonical entity hosts.
- **Rank cannot be bought:** Paid Index sponsorships sit outside ranked lists, carry `rel="sponsored"`, and are explicitly labelled per [remotebuilders.io/editorial-policy/](https://remotebuilders.io/editorial-policy/).
- **Badges are 100% optional:** No listing, ranking, or link attribute ever depends on embedding a badge.

## Local Testing
```bash
npm test
```
