#!/usr/bin/env node
// Zero-dependency CLI & stdio MCP bridge for Remote Builders.
// Usage:
//   remotebuilders guide [profile|correction|sponsor]
//   remotebuilders search <directory|comparisons|perks|events|inventory> [query]
//   remotebuilders login
//   remotebuilders profile init [dir] [--out remotebuilders-profile.json] [--stdout]
//   remotebuilders profile validate <profile.json> [--verify-urls]
//   remotebuilders profile draft <profile.json> [--verify-urls]
//   remotebuilders profile update <slug> <profile.json> [--verify-urls]
//   remotebuilders profile status <slug> [--token <draft_token>]
//   remotebuilders inventory [category]
//   remotebuilders quote --tier category_sponsor --categories ai-coding-assistants --website https://acme.com
//   remotebuilders agency stats
//   remotebuilders mcp   (stdio-to-Streamable-HTTP bridge for stdio-only MCP clients)

import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { scanRepoForProfile } from '../lib/repo-scanner.mjs';

const BASE = (process.env.RB_MCP_BASE || 'https://mcp.remotebuilders.io').replace(/\/+$/, '');
const MEMBERS_BASE = (process.env.RB_MEMBERS_BASE || 'https://members.remotebuilders.io').replace(/\/+$/, '');
const AGENCY_KEY = process.env.RB_AGENCY_KEY || '';
const TOKEN_PATH = process.env.RB_TOKEN_PATH || join(homedir(), '.config', 'remotebuilders', 'token.json');

async function loadSavedToken() {
  if (process.env.RB_ACCESS_TOKEN) return process.env.RB_ACCESS_TOKEN.trim();
  try {
    const raw = await readFile(TOKEN_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed?.access_token || '';
  } catch {
    return '';
  }
}

async function saveToken(payload) {
  await mkdir(dirname(TOKEN_PATH), { recursive: true, mode: 0o700 });
  await writeFile(TOKEN_PATH, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  try {
    await chmod(TOKEN_PATH, 0o600);
  } catch {}
}

function buildHeaders(extra = {}, token = '') {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(AGENCY_KEY ? { 'X-RB-Agency-Key': AGENCY_KEY } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

async function api(path, { method = 'GET', body, base = BASE, token = '' } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: buildHeaders({}, token),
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
      else {
        flags[key] = next;
        i++;
      }
    } else {
      pos.push(a);
    }
  }
  return { flags, pos };
}

async function runDeviceLogin(clientName = 'remotebuilders-cli') {
  const started = await api('/api/v1/device/start', {
    base: MEMBERS_BASE,
    method: 'POST',
    body: { client_name: clientName, scope: 'profile:write' },
  });
  if (started.status >= 400 || !started.data?.device_code) {
    console.error('Could not start device login:', JSON.stringify(started.data));
    process.exit(1);
  }
  const { device_code, user_code, verification_uri, verification_uri_complete, interval = 5, expires_in = 900 } = started.data;
  console.log(`\nApprove this CLI in your browser:\n  URL:  ${verification_uri_complete || verification_uri}\n  Code: ${user_code}\n`);
  console.log('Waiting for approval...');

  const deadline = Date.now() + expires_in * 1000;
  const pollMs = Math.max(2, Number(interval) || 5) * 1000;

  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, pollMs));
    const poll = await api('/api/v1/device/poll', {
      base: MEMBERS_BASE,
      method: 'POST',
      body: { device_code },
    });
    if (poll.status === 200 && poll.data?.access_token) {
      await saveToken({
        access_token: poll.data.access_token,
        token_type: poll.data.token_type || 'Bearer',
        scope: poll.data.scope || 'profile:write',
        saved_at: new Date().toISOString(),
      });
      console.log(`Authorized and saved founder token to ${TOKEN_PATH} (mode 0600).`);
      return;
    }
    const err = poll.data?.error;
    if (err === 'authorization_pending' || err === 'slow_down') continue;
    console.error(`Device authorization failed: ${err || JSON.stringify(poll.data)}`);
    process.exit(1);
  }
  console.error('Device login timed out. Run `remotebuilders login` again.');
  process.exit(1);
}

async function runStdioBridge() {
  const token = await loadSavedToken();
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let request;
    try {
      request = JSON.parse(trimmed);
    } catch {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON' } }) + '\n');
      continue;
    }
    // The March 2025 protocol allows a batch in one frame. Never answer a notification.
    const batch = Array.isArray(request);
    const requests = batch ? request : [request];
    const pending = requests.filter(item => !(item?.method && item.id === undefined));
    const notification = requests.length > 0 && pending.length === 0;
    try {
      const res = await fetch(`${BASE}/mcp`, {
        method: 'POST',
        headers: buildHeaders({ Accept: 'application/json, text/event-stream' }, token),
        body: trimmed,
      });
      if (notification || res.status === 202 || res.status === 204) {
        await res.body?.cancel();
        continue;
      }
      // HTTP responses may be indented. Each stdio frame must be a single line.
      const reply = await res.json();
      const replies = Array.isArray(reply) ? reply : [reply];
      if (batch !== Array.isArray(reply) || !replies.length ||
          !replies.every(item => item?.jsonrpc === '2.0' && ('result' in item || 'error' in item))) {
        throw new Error('Unexpected MCP reply');
      }
      if (reply.id === null && reply.error) reply.id = request?.id ?? null;
      process.stdout.write(JSON.stringify(reply) + '\n');
    } catch {
      if (notification) continue;
      const error = { code: -32603, message: 'Could not get a valid reply from the Remote Builders MCP endpoint.' };
      const errors = pending.map(item => ({ jsonrpc: '2.0', id: item?.id ?? null, error }));
      process.stdout.write(JSON.stringify(batch ? errors : errors[0]) + '\n');
    }
  }
}

async function main() {
  const [, , cmd, sub, ...rest] = process.argv;
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    console.log(`Remote Builders CLI (${BASE})

Commands:
  guide [profile|correction|sponsor]             Print schemas, rules, and playbooks
  search <scope> [query]                         Search directory, comparisons, perks, events, inventory
  login [--client <name>]                        Authorize this device via RFC 8628 browser approval
  profile init [dir] [--out <file>] [--stdout]   Scan local repo and scaffold a starter profile JSON
  profile validate <file.json> [--verify-urls]   Validate and score (0-100) a founder profile (dry run)
  profile draft <file.json> [--verify-urls]      Stage a founder profile and get a 1-click claim URL
  profile update <slug> <file.json>              Update your claimed live profile (requires login)
  profile status <slug> [--token <draft_token>]  Look up a live profile or staged draft status
  inventory [category]                           List open Index comparison sponsorship inventory
  quote --tier <t> --categories <c1,c2>          Estimate annual sponsorship bundle pricing
  agency stats                                   View agency partner claim-rate and referral stats
  mcp                                            Run a local stdio bridge to ${BASE}/mcp
`);
    return;
  }

  if (cmd === 'mcp') return runStdioBridge();

  if (cmd === 'login') {
    const { flags } = parseFlags([sub, ...rest].filter(Boolean));
    return runDeviceLogin(flags.client || 'remotebuilders-cli');
  }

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
    const cats = String(flags.categories || flags.category || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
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

  if (cmd === 'agency' && sub === 'stats') {
    const r = await api('/v1/agency/stats');
    console.log(JSON.stringify(r.data, null, 2));
    process.exitCode = r.status >= 400 ? 1 : 0;
    return;
  }

  if (cmd === 'profile') {
    const { flags, pos } = parseFlags(rest);
    if (sub === 'init') {
      const targetDir = resolve(pos[0] || process.cwd());
      const draft = await scanRepoForProfile(targetDir);
      if (flags.stdout) {
        console.log(JSON.stringify(draft, null, 2));
        return;
      }
      const outPath = resolve(flags.out || join(targetDir, 'remotebuilders-profile.json'));
      await writeFile(outPath, `${JSON.stringify(draft, null, 2)}\n`, 'utf8');
      console.log(`Wrote starter profile to ${outPath}`);
      console.log('Edit your founder details, then run:');
      console.log(`  node ${JSON.stringify(process.argv[1])} profile validate ${JSON.stringify(outPath)} --verify-urls`);
      return;
    }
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
    if (sub === 'update') {
      const [slug, file] = pos;
      if (!slug || !file) {
        console.error('Usage: remotebuilders profile update <slug> <profile.json> [--verify-urls]');
        process.exit(1);
      }
      const token = await loadSavedToken();
      if (!token) {
        console.error('No saved founder token found. Run `remotebuilders login` first.');
        process.exit(1);
      }
      const profile = JSON.parse(await readFile(file, 'utf8'));
      const r = await api(`/v1/profiles/${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        token,
        body: {
          profile,
          verify_urls: Boolean(flags['verify-urls']),
        },
      });
      console.log(JSON.stringify(r.data, null, 2));
      process.exitCode = r.status >= 400 ? 1 : 0;
      return;
    }
    if (sub === 'status') {
      const target = pos[0];
      if (!target && !flags.token) {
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
