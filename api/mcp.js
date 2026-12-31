// Vercel serverless handler for Streamable HTTP MCP at /mcp.

import { MCP_ORIGIN, SERVER_NAME, SERVER_VERSION, SITE_ORIGIN } from '../lib/constants.mjs';
import { checkRateLimit, clientIp, readJsonBody, sendEmpty, sendJson } from '../lib/http.mjs';
import { handleJsonRpcMessage, MCP_TOOLS } from '../lib/mcp-protocol.mjs';

export default async function handler(req, res, { env = process.env, fetchImpl = fetch } = {}) {
  if (req.method === 'OPTIONS') return sendEmpty(res, 204);
  if (req.method === 'DELETE') return sendEmpty(res, 204);

  if (req.method === 'GET') {
    const accept = String(req.headers?.accept ?? '');
    if (accept.includes('text/event-stream') && !accept.includes('application/json')) {
      return sendJson(
        res,
        405,
        { error: 'This stateless MCP endpoint does not open server-initiated SSE streams. Send JSON-RPC via POST /mcp.' },
        { Allow: 'POST, OPTIONS, DELETE' },
      );
    }
    return sendJson(res, 200, {
      name: SERVER_NAME,
      version: SERVER_VERSION,
      transport: 'streamable-http',
      endpoint: `${MCP_ORIGIN}/mcp`,
      docs: `${SITE_ORIGIN}/mcp/`,
      skill: `${SITE_ORIGIN}/SKILL.md`,
      openapi: `${SITE_ORIGIN}/openapi.json`,
      tools: MCP_TOOLS.map(t => t.name),
      auth: 'None required for read, dry-run validation, or staged profile drafts (1-click founder verification required to publish).',
    });
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed. Use POST /mcp.' }, { Allow: 'POST, GET, DELETE, OPTIONS' });
  }

  const rl = checkRateLimit(`mcp:${clientIp(req)}`, { limit: 120, windowMs: 60 * 60 * 1000 });
  if (!rl.ok) {
    return sendJson(res, 429, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message: `Rate limit exceeded. Retry in ${rl.reset_seconds}s.` },
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 128 * 1024);
  } catch (err) {
    return sendJson(res, err.status || 400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: err.message },
    });
  }

  const ctx = {
    agencyKey: req.headers?.['x-rb-agency-key'] || null,
    authHeader: req.headers?.authorization || null,
    protocolVersionHeader: req.headers?.['mcp-protocol-version'] || null,
    env,
    fetchImpl,
  };

  if (Array.isArray(body)) {
    const responses = (await Promise.all(body.map(item => handleJsonRpcMessage(item, ctx)))).filter(Boolean);
    if (!responses.length) return sendEmpty(res, 202);
    return sendJson(res, 200, responses);
  }

  const response = await handleJsonRpcMessage(body, ctx);
  if (!response) return sendEmpty(res, 202);
  return sendJson(res, 200, response);
}
