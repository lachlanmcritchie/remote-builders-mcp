# Remote Builders MCP, Agent API & CLI

Official Model Context Protocol (MCP) server, zero-install REST API, Agent Skills, and zero-dependency CLI for **[Remote Builders](https://remotebuilders.io)**.

Build verified 10/10 founder directory profiles (with `ProfilePage`, `Organization`, `Person`, and `FAQPage` JSON-LD, `sameAs`, same-domain deep links, and `llms.txt` presence), query CC BY 4.0 comparison datasets, submit free verifiable vendor fact corrections, and discover or quote labelled AEO/Index sponsorships.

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
curl -sS -X POST https://remotebuilders.io/api/agent/profiles/draft \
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

### 4. Zero-Dependency CLI / Stdio Bridge
```bash
npx -y @remotebuilders/cli guide profile
npx -y @remotebuilders/cli search comparisons ai
npx -y @remotebuilders/cli inventory
npx -y @remotebuilders/cli mcp   # stdio bridge for stdio-only MCP clients
```

## Tools (6 Lean Tools, <1,000 Schema Tokens)

| Tool | Mirror REST Route | Purpose |
|---|---|---|
| `rb_guide` | `GET /v1/guide?topic=profile\|correction\|sponsor` | Live schemas, enums, editorial rules, and playbooks |
| `rb_search` | `GET /v1/search?scope=directory\|comparisons\|perks\|events\|inventory` | Query live directory, CC BY 4.0 Index data, perks, events, inventory |
| `rb_profile_draft` | `POST /v1/profiles/draft` | Dry-run validate (0-100 score + JSON-LD) or stage a 1-click founder claim draft |
| `rb_profile_manage` | `GET /v1/profiles/:slug` / `GET /v1/profiles/status` | Look up live profiles or check staged draft status |
| `rb_index_fact` | `POST /v1/index/corrections` | Free vendor right-of-reply with live URL + verbatim <= 25-word quote check |
| `rb_placement` | `GET/POST /v1/placements/*` | Browse Index sponsorship inventory, quote annual bundles, request booking |

## Editorial Integrity & Safety Guardrails

- **Free founder profiles require founder verification:** Agents and agencies can draft profiles, never auto-publish without founder confirmation (matching work email or repo-native `/.well-known/remotebuilders.txt`).
- **Same-domain deep links:** `key_links` and `cta` are strictly locked to the company's verified root domain; `org_same_as` is restricted to canonical entity hosts.
- **Rank cannot be bought:** Paid Index sponsorships sit outside ranked lists, carry `rel="sponsored"`, and are explicitly labelled per [remotebuilders.io/editorial-policy/](https://remotebuilders.io/editorial-policy/).
- **Badges are 100% optional:** No listing, ranking, or link attribute ever depends on embedding a badge.

## Local Testing
```bash
npm test
```
