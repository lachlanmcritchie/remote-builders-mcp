// Shared HTTP, CORS, body-reading, and lightweight sliding-window rate-limiting utilities.

const RATE_BUCKETS = new Map();

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version, X-RB-Agency-Key',
  'X-Content-Type-Options': 'nosniff',
};

export function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(`${body}\n`);
}

export function sendEmpty(res, status, extraHeaders = {}) {
  res.writeHead(status, { ...CORS_HEADERS, ...extraHeaders });
  res.end();
}

export function sendText(res, status, text, contentType = 'text/plain; charset=utf-8', extraHeaders = {}) {
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': contentType,
    ...extraHeaders,
  });
  res.end(String(text ?? ''));
}

export async function readRawBody(req, maxBytes = 256 * 1024) {
  if (Buffer.isBuffer(req.rawBody)) {
    if (req.rawBody.length > maxBytes) {
      const err = new Error('Request body too large.');
      err.status = 413;
      throw err;
    }
    return req.rawBody.toString('utf8');
  }
  if (typeof req.rawBody === 'string') {
    if (Buffer.byteLength(req.rawBody) > maxBytes) {
      const err = new Error('Request body too large.');
      err.status = 413;
      throw err;
    }
    return req.rawBody;
  }
  if (req && typeof req[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      total += buf.length;
      if (total > maxBytes) {
        const err = new Error('Request body too large.');
        err.status = 413;
        throw err;
      }
      chunks.push(buf);
    }
    if (chunks.length > 0) return Buffer.concat(chunks).toString('utf8');
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body) > maxBytes) {
      const err = new Error('Request body too large.');
      err.status = 413;
      throw err;
    }
    return req.body;
  }
  return '';
}

export async function readJsonBody(req, maxBytes = 128 * 1024) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body) > maxBytes) {
      const err = new Error('Request body too large.');
      err.status = 413;
      throw err;
    }
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Request body too large.');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON request body.');
    err.status = 400;
    throw err;
  }
}

export function clientIp(req) {
  const xff = String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim();
  return xff || req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(key, { limit = 60, windowMs = 60 * 60 * 1000 } = {}) {
  const now = Date.now();
  const bucket = (RATE_BUCKETS.get(key) ?? []).filter(ts => now - ts < windowMs);
  if (bucket.length >= limit) {
    RATE_BUCKETS.set(key, bucket);
    return { ok: false, remaining: 0, reset_seconds: Math.ceil((bucket[0] + windowMs - now) / 1000) };
  }
  bucket.push(now);
  RATE_BUCKETS.set(key, bucket);
  return { ok: true, remaining: limit - bucket.length };
}

export function clearRateLimits() {
  RATE_BUCKETS.clear();
}
