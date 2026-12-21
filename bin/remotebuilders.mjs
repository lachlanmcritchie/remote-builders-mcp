#!/usr/bin/env node
// Zero-dependency CLI & stdio MCP bridge for Remote Builders.
// Usage:
//   npx -y @remotebuilders/cli guide [profile|correction|sponsor]
//   npx -y @remotebuilders/cli search <directory|comparisons|perks|events|inventory> [query]
//   npx -y @remotebuilders/cli profile validate <profile.json> [--verify-urls]
//   npx -y @remotebuilders/cli profile draft <profile.json> [--verify-urls]
//   npx -y @remotebuilders/cli profile status <slug-or-token>
//   npx -y @remotebuilders/cli inventory [category]
//   npx -y @remotebuilders/cli quote --tier category_sponsor --categories ai-coding-assistants --website https://acme.com
//   npx -y @remotebuilders/cli mcp   (stdio-to-Streamable-HTTP bridge for stdio-only MCP clients)

import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

const BASE = (process.env.RB_MCP_BASE || 'https://mcp.remotebuilders.io').replace(/\/+$/, '');
const AGENCY_KEY = process.env.RB_AGENCY_KEY || '';

function headers(extra = {}) {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(AGENCY_KEY ? { 'X-RB-Agency-Key': AGENCY_KEY } : {}),
    ...extra,
  };
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: headers(),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  try {
    return { status: res.status, data: JSON.parse(text) };
  } catch {
    return { status: res.status, data: { raw: text } };
  }
}

function parseFlags(args) {
  const flags = {};
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i++; }
    } else {
      pos.push(a);
    }
  }
  return { flags, pos };
}

async function runStdioBridge() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const res = await fetch(`${BASE}/mcp`, {
        method: 'POST',
        headers: headers(),
        body: trimmed,
      });
      if (res.status === 202 || res.status === 204) continue;
      const out = (await res.text()).trim();
      if (out) process.stdout.write(`${out}\n`);
    } catch (err) {
      let id = null;
      try { id = JSON.parse(trimmed).id ?? null; } catch {}
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32603, message: err.message } })}\n`);
    }
  }
}

async function main() {
  const [, , cmd, sub, ...rest] = process.argv;
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    console.log(`Remote Builders CLI (${BASE})

Commands:
  guide [profile|correction|sponsor]       Print schemas, rules, and playbooks
  search <scope> [query]                   Search directory, comparisons, perks, events, inventory
  profile validate <file.json>             Validate and score (0-100) a founder profile (dry run)
  profile draft <file.json>                Stage a founder profile and get a 1-click claim URL
  profile status <slug>                    Look up a live directory profile
  inventory [category]                     List open Index comparison sponsorship inventory
  quote --tier <t> --categories <c1,c2>    Estimate annual sponsorship bundle pricing
  mcp                                      Run a local stdio bridge to ${BASE}/mcp
`);
    return;
  }

  if (cmd === 'mcp') return runStdioBridge();

  if (cmd === 'guide') {
    const topic = sub || 'profile';
    const r = await api(`/v1/guide?topic=${encodeURIComponent(topic)}`);
    console.log(JSON.stringify(r.data, null, 2));
    return;
  }

  if (cmd === 'search') {
    const scope = sub || 'directory';
    const q = rest.join(' ');
    const r = await api(`/v1/search?scope=${encodeURIComponent(scope)}&q=${encodeURIComponent(q)}`);
    console.log(JSON.stringify(r.data, null, 2));
    return;
  }

  if (cmd === 'inventory') {
    const q = sub ? `?category=${encodeURIComponent(sub)}` : '';
    const r = await api(`/v1/placements/inventory${q}`);
    console.log(JSON.stringify(r.data, null, 2));
    return;
  }

  if (cmd === 'quote') {
    const { flags } = parseFlags([sub, ...rest].filter(Boolean));
    const cats = String(flags.categories || flags.category || '').split(',').map(s => s.trim()).filter(Boolean);
    const r = await api('/v1/placements/quote', {
      method: 'POST',
      body: {
        tier: flags.tier || 'category_sponsor',
        target_categories: cats,
        website: flags.website || '',
        company: flags.company || '',
        is_agency: Boolean(flags.agency),
      },
    });
    console.log(JSON.stringify(r.data, null, 2));
    process.exitCode = r.status >= 400 ? 1 : 0;
    return;
  }

  if (cmd === 'profile') {
    const { flags, pos } = parseFlags(rest);
    if (sub === 'validate' || sub === 'draft') {
      const file = pos[0];
      if (!file) {
        console.error(`Usage: remotebuilders profile ${sub} <profile.json> [--verify-urls]`);
        process.exit(1);
      }
      const profile = JSON.parse(await readFile(file, 'utf8'));
      const r = await api('/v1/profiles/draft', {
        method: 'POST',
        body: {
          profile,
          dry_run: sub === 'validate',
          verify_urls: Boolean(flags['verify-urls']),
        },
      });
      console.log(JSON.stringify(r.data, null, 2));
      process.exitCode = r.status >= 400 ? 1 : 0;
      return;
    }
    if (sub === 'status') {
      const target = pos[0];
      if (!target) {
        console.error('Usage: remotebuilders profile status <slug> [--token <draft_token>]');
        process.exit(1);
      }
      const path = flags.token
        ? `/v1/profiles/status?draft_token=${encodeURIComponent(flags.token)}`
        : `/v1/profiles/${encodeURIComponent(target)}`;
      const r = await api(path);
      console.log(JSON.stringify(r.data, null, 2));
      process.exitCode = r.status >= 400 ? 1 : 0;
      return;
    }
  }

  console.error(`Unknown command: ${cmd}. Run with --help.`);
  process.exit(1);
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
