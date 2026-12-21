// Zero-dependency Stripe webhook signature verification (HMAC-SHA256) and idempotent placement status transition.
// Never charges anyone; only transitions an already-approved placement_inquiries row once Stripe confirms payment.

import { createHmac, timingSafeEqual } from 'node:crypto';

const DEFAULT_TOLERANCE_SEC = 300;

export function verifyStripeSignature(rawBody, signatureHeader, secret, { nowSec = Math.floor(Date.now() / 1000), toleranceSec = DEFAULT_TOLERANCE_SEC } = {}) {
  if (!secret || typeof secret !== 'string') {
    return { ok: false, error: 'Stripe webhook secret is not configured.' };
  }
  if (!signatureHeader || typeof signatureHeader !== 'string') {
    return { ok: false, error: 'Missing Stripe-Signature header.' };
  }

  let timestamp = null;
  const signatures = [];
  for (const part of signatureHeader.split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 't' && /^\d+$/.test(v || '')) timestamp = Number(v);
    if (k === 'v1' && /^[a-f0-9]{64}$/i.test(v || '')) signatures.push(v.toLowerCase());
  }
  if (!timestamp || !signatures.length) {
    return { ok: false, error: 'Malformed Stripe-Signature header.' };
  }
  if (Math.abs(nowSec - timestamp) > toleranceSec) {
    return { ok: false, error: 'Stripe webhook timestamp outside tolerance window.' };
  }

  const expected = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');

  const matched = signatures.some(sig => {
    const buf = Buffer.from(sig, 'hex');
    return buf.length === expectedBuf.length && timingSafeEqual(buf, expectedBuf);
  });
  if (!matched) {
    return { ok: false, error: 'Invalid Stripe-Signature HMAC.' };
  }
  return { ok: true, timestamp };
}

export function extractStripePaymentRef(event) {
  if (!event || typeof event !== 'object') return null;
  const type = event.type;
  const obj = event.data?.object;
  if (!obj) return null;

  if (type === 'checkout.session.completed' && obj.payment_status === 'paid') {
    return {
      event_id: event.id || null,
      event_type: type,
      checkout_session_id: obj.id || null,
      payment_link_id: obj.payment_link || null,
      inquiry_id: obj.metadata?.rb_inquiry_id || obj.client_reference_id || null,
      amount_total: obj.amount_total ?? null,
      currency: obj.currency ?? null,
    };
  }
  if (type === 'invoice.paid' && obj.status === 'paid') {
    return {
      event_id: event.id || null,
      event_type: type,
      checkout_session_id: null,
      payment_link_id: obj.subscription_details?.metadata?.rb_payment_link_id || null,
      inquiry_id: obj.metadata?.rb_inquiry_id || obj.subscription_details?.metadata?.rb_inquiry_id || null,
      amount_total: obj.amount_paid ?? null,
      currency: obj.currency ?? null,
    };
  }
  return null;
}
