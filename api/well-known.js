// Serves /.well-known/* discovery manifests on mcp.remotebuilders.io.

import { createHash } from 'node:crypto';
import {
  MCP_ORIGIN,
  MEMBERS_ORIGIN,
  SERVER_NAME,
  SERVER_VERSION,
  SITE_ORIGIN,
} from '../lib/constants.mjs';
import { sendEmpty, sendJson } from '../lib/http.mjs';
import { MCP_TOOLS, SUPPORTED_PROTOCOL_VERSIONS } from '../lib/mcp-protocol.mjs';

const discoveryCors = {
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
};

function sendDiscovery(req, res, type, document) {
  const tag = '"' + createHash('sha256').update(JSON.stringify(document)).digest('hex') + '"';
  const headers = { ...discoveryCors, 'Cache-Control': 'public, max-age=300', ETag: tag };
  const matches = String(req.headers?.['if-none-match'] || '').split(',')
    .some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === tag);
  if (matches && ['GET', 'HEAD'].includes(req.method)) return sendEmpty(res, 304, headers);
  return sendJson(res, 200, document, { ...headers, 'Content-Type': type + '; charset=utf-8' });
}

export default function handler(req, res) {
  const url = new URL(req.url, MCP_ORIGIN);
  const file = url.searchParams.get('file') || 'root';

  if (req.method === 'OPTIONS') {
    return sendEmpty(res, 204, ['ai-catalog', 'discovery-card'].includes(file) ? discoveryCors : {});
  }

  // Public v1 discovery. Retain the legacy tool-rich documents below for older clients.
  if (file === 'ai-catalog') {
    return sendDiscovery(req, res, 'application/ai-catalog+json', {
      specVersion: '1.0',
      host: { identifier: MCP_ORIGIN, displayName: 'Remote Builders', documentationUrl: `${SITE_ORIGIN}/mcp/` },
      entries: [{
        identifier: 'urn:air:remotebuilders.io:mcp:remote-builders',
        type: 'application/mcp-server-card+json',
        url: `${MCP_ORIGIN}/mcp/server-card`,
      }],
    });
  }
  if (file === 'discovery-card') {
    const endpoint = `${MCP_ORIGIN}/mcp`;
    return sendDiscovery(req, res, 'application/mcp-server-card+json', {
      $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: SERVER_NAME,
      title: 'Remote Builders',
      version: SERVER_VERSION,
      description: 'Draft a free founder profile, search the directory and check comparison facts and sponsorships.',
      websiteUrl: `${SITE_ORIGIN}/mcp/`,
      repository: { url: 'https://github.com/lachlanmcritchie/remote-builders-mcp', source: 'github' },
      remotes: [{ type: 'streamable-http', url: endpoint, supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS }],
      _meta: { 'com.pulsemcp/remotes': [{ url: endpoint, authentication: 'open' }] },
    });
  }

  if (file === 'server-card') {
    return sendJson(res, 200, {
      schema_version: '2026-01',
      name: SERVER_NAME,
      title: 'Remote Builders MCP',
      version: SERVER_VERSION,
      supported_protocol_versions: SUPPORTED_PROTOCOL_VERSIONS,
      description:
        'Build verified founder directory profiles with JSON-LD & llms.txt, search Remote Builders directory/perks/events/Index datasets, submit verifiable vendor facts, and quote or request labelled AEO/Index sponsorships.',
      website: `${SITE_ORIGIN}/mcp/`,
      documentation: `${SITE_ORIGIN}/SKILL.md`,
      openapi: `${SITE_ORIGIN}/openapi.json`,
      transports: [
        {
          type: 'streamable-http',
          url: `${MCP_ORIGIN}/mcp`,
        },
      ],
      authentication: {
        required: false,
        optional_schemes: ['oauth2-device', 'agency-api-key'],
      },
      tools: MCP_TOOLS.map(t => ({
        name: t.name,
        title: t.title,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: t.annotations,
      })),
    }, { 'Cache-Control': 'public, max-age=300' });
  }

  if (file === 'oauth-protected-resource') {
    return sendJson(res, 200, {
      resource: `${MCP_ORIGIN}/mcp`,
      authorization_servers: [MEMBERS_ORIGIN],
      bearer_methods_supported: ['header'],
      scopes_supported: ['profile:write', 'agency:draft'],
      resource_documentation: `${SITE_ORIGIN}/mcp/`,
    }, { 'Cache-Control': 'public, max-age=300' });
  }

  if (file === 'agent-card') {
    return sendJson(res, 200, {
      name: 'Remote Builders',
      description:
        'Global community for remote and AI founders. Agents can build rich verified directory profiles (free), query CC BY 4.0 comparison datasets, submit vendor fact corrections, and book labelled Index sponsorships.',
      url: MCP_ORIGIN,
      version: SERVER_VERSION,
      documentationUrl: `${SITE_ORIGIN}/mcp/`,
      provider: {
        organization: 'Remote Builders',
        url: SITE_ORIGIN,
      },
      capabilities: {
        mcp: `${MCP_ORIGIN}/mcp`,
        rest: `${MCP_ORIGIN}/v1`,
        openapi: `${SITE_ORIGIN}/openapi.json`,
        skill: `${SITE_ORIGIN}/SKILL.md`,
      },
      skills: [
        {
          id: 'remotebuilders-founder-profile',
          name: 'Build Verified Founder Directory Profile',
          description: 'Validate and stage a 10/10 founder profile with JSON-LD, FAQPage, sameAs, and same-domain key_links.',
          tags: ['founder', 'directory', 'startup', 'seo', 'aeo', 'backlinks'],
        },
        {
          id: 'remotebuilders-aeo-placements',
          name: 'Audit & Book Remote Builders Index Placements',
          description: 'Query live comparison datasets, submit verifiable vendor facts, and quote or book labelled Index sponsorships.',
          tags: ['aeo', 'geo', 'comparisons', 'sponsorship', 'saas', 'listicles'],
        },
      ],
    }, { 'Cache-Control': 'public, max-age=300' });
  }

  return sendJson(res, 200, {
    service: SERVER_NAME,
    version: SERVER_VERSION,
    status: 'ok',
    mcp: `${MCP_ORIGIN}/mcp`,
    rest: `${MCP_ORIGIN}/v1`,
    proxy_rest: `${SITE_ORIGIN}/api/agent`,
    docs: `${SITE_ORIGIN}/mcp/`,
    partners: `${SITE_ORIGIN}/partners/`,
    skill: `${SITE_ORIGIN}/SKILL.md`,
    openapi: `${SITE_ORIGIN}/openapi.json`,
    ai_catalog: `${MCP_ORIGIN}/.well-known/ai-catalog.json`,
    discovery_card: `${MCP_ORIGIN}/mcp/server-card`,
    server_card: `${MCP_ORIGIN}/.well-known/mcp/server-card.json`,
  }, { 'Cache-Control': 'public, max-age=300' });
}
