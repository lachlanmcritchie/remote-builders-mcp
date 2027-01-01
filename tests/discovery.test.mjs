import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import handler from '../api/well-known.js';

const load = async file => JSON.parse(await readFile(new URL('../' + file, import.meta.url), 'utf8'));
const routes = (await load('vercel.json')).rewrites;
const registry = await load('server.json');

function get(url, type) {
  const route = routes.find(({source}) => source === new URL(url).pathname);
  assert.ok(route, 'unroutable: ' + url);
  let result;
  handler({method: 'GET', url: route.destination}, {
    writeHead(status, headers) {
      assert.equal(status, 200);
      assert.equal(headers['Content-Type'].split(';')[0], type);
      assert.equal(headers['Access-Control-Allow-Origin'], '*');
    },
    end(content) { result = JSON.parse(content); },
  });
  return result;
}

test('domain discovery leads to a same-origin server card matching the published MCP identity', () => {
  const endpoint = registry.remotes[0].url;
  const catalog = get(new URL('/.well-known/ai-catalog.json', endpoint), 'application/ai-catalog+json');
  assert.equal(catalog.specVersion, '1.0');
  const entry = catalog.entries.find(e => e.type === 'application/mcp-server-card+json');
  assert.equal(entry.identifier, 'urn:air:remotebuilders.io:mcp:remote-builders');
  assert.equal(entry.url, endpoint + '/server-card');
  const card = get(entry.url, entry.type);
  assert.equal(card.$schema, 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json');
  assert.equal(card.name, registry.name);
  assert.equal(card.version, registry.version);
  assert.equal(card.websiteUrl, registry.websiteUrl);
  assert.deepEqual(card.repository, registry.repository);
  assert.ok(card.description.length > 0 && card.description.length <= 100);
  assert.equal(card.remotes[0].type, 'streamable-http');
  assert.equal(card.remotes[0].url, endpoint);
  assert.ok(card.remotes[0].supportedProtocolVersions.includes('2025-11-25'));
  assert.deepEqual(card._meta['com.pulsemcp/remotes'], [{url: endpoint, authentication: 'open'}]);
  assert.equal(card.tools, undefined);
});

test('existing tool-rich discovery routes remain available', () => {
  const root = new URL(registry.remotes[0].url);
  for (const path of ['/.well-known/mcp.json', '/.well-known/mcp/server-card.json']) {
    const card = get(new URL(path, root), 'application/json');
    assert.ok(card.tools.some(t => t.name === 'rb_profile_draft'));
  }
});

test('browser clients can preflight and revalidate the discovery documents', () => {
  for (const path of ['/.well-known/ai-catalog.json', '/mcp/server-card']) {
    const url = routes.find(route => route.source === path).destination;
    function request(method, headers = {}) {
      const response = {};
      handler({method, url, headers}, {
        writeHead(status, fields) { Object.assign(response, {status, fields}); },
        end(body) { response.body = body; },
      });
      return response;
    }
    const preflight = request('OPTIONS');
    assert.equal(preflight.status, 204);
    assert.match(preflight.fields['Access-Control-Allow-Headers'], /If-None-Match/i);
    const first = request('GET');
    assert.match(first.fields['Access-Control-Expose-Headers'], /ETag/i);
    assert.match(first.fields.ETag, /^".+"$/);
    const repeat = request('GET', {'if-none-match': '"older", W/' + first.fields.ETag});
    assert.equal(repeat.status, 304);
    assert.equal(repeat.fields.ETag, first.fields.ETag);
    assert.equal(repeat.body, undefined);
    assert.equal(request('GET', {'if-none-match': '"older"'}).status, 200);
  }
});
