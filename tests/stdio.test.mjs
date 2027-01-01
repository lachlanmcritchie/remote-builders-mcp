import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import handler from '../api/mcp.js';

const root = new URL('../', import.meta.url);
const readJson = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));

test('the packaged plugin resolves the HTTP connection and all three skill paths from its root', async () => {
  const plugin = await readJson('.claude-plugin/plugin.json');
  const servers = await readJson(plugin.mcpServers);
  assert.equal(servers.mcpServers['remote-builders'].url, 'https://mcp.remotebuilders.io/mcp');
  assert.equal(plugin.version, (await readJson('package.json')).version);
  for (const skill of ['remotebuilders-founder-profile','remotebuilders-aeo-placements','startup-aeo-launch-check']) {
    const path = plugin.skills.find(p => p.endsWith('/' + skill));
    assert.ok(path, skill);
    assert.match(await readFile(new URL(path + '/SKILL.md', root), 'utf8'), new RegExp('name: ' + skill));
  }
});

test('stdio emits one JSON-RPC line per request, ignores notifications and recovers after a bad HTTP reply', {timeout: 10000}, async t => {
  const server = createServer((req, res) => {
    if (req.url !== '/mcp') return res.writeHead(404).end();
    if (++calls === 3) return res.writeHead(502).end('<html>Upstream unavailable</html>');
    return handler(req, res, {env: {}});
  });
  let calls = 0;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const cli = spawn(process.execPath, [fileURLToPath(new URL('bin/remotebuilders.mjs', root)), 'mcp'], {
    env: {RB_MCP_BASE: 'http://127.0.0.1:' + server.address().port, RB_TOKEN_PATH: '/dev/null'},
  });
  t.after(() => { if (cli.exitCode === null) cli.kill(); });
  let stdout = '', stderr = '';
  cli.stdout.on('data', chunk => { stdout += chunk; });
  cli.stderr.on('data', chunk => { stderr += chunk; });
  const closed = once(cli, 'close');
  for (const message of [
    {id: 0, method: 'initialize', params: {protocolVersion: '2025-11-25'}},
    {method: 'notifications/initialized'},
    {id: 'bad', method: 'ping'},
    {id: 2, method: 'tools/list'},
  ]) cli.stdin.write(JSON.stringify({jsonrpc: '2.0', ...message}) + '\n');
  const notice = {jsonrpc: '2.0', method: 'notifications/initialized'};
  const ping = id => ({jsonrpc: '2.0', id, method: 'ping'});
  cli.stdin.write(JSON.stringify([ping('a'), notice, ping(3)]) + '\n');
  cli.stdin.write(JSON.stringify([notice, notice]) + '\n');
  cli.stdin.end();
  assert.equal((await closed)[0], 0, stderr);
  const lines = stdout.trimEnd().split('\n');
  assert.equal(lines.length, 4);
  const [init, error, list, batch] = lines.map(line => JSON.parse(line));
  assert.equal(init.id, 0);
  assert.equal(init.result.serverInfo.name, 'io.remotebuilders/remote-builders');
  assert.equal(error.id, 'bad');
  assert.equal(error.error.code, -32603);
  assert.doesNotMatch(stdout, /<html>/);
  assert.deepEqual(batch.map(r => r.id), ['a', 3]);
  assert.ok(batch.every(r => r.jsonrpc === '2.0' && r.result));
  assert.equal(list.id, 2);
  assert.ok(list.result.tools.some(tool => tool.name === 'rb_profile_draft'));
});
