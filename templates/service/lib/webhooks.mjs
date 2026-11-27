// Webhook signatures, each the way the provider documents it. A webhook that fails here is ignored.
import crypto from 'node:crypto';

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const hmac = (key, data, enc = 'hex') => crypto.createHmac('sha256', key).update(data).digest(enc);

// Stripe: header "Stripe-Signature: t=<unix>,v1=<hex hmac of `${t}.${body}`>" with the endpoint secret (whsec_...)
export function verifyStripe(rawBody, header, secret, {tolerance = 300, now = Date.now() / 1000} = {}) {
  const parts = Object.fromEntries(String(header || '').split(',').map((kv) => kv.split('=')).filter((x) => x.length === 2).map(([k, v]) => [k.trim(), v.trim()]));
  const sigs = String(header || '').split(',').filter((kv) => kv.trim().startsWith('v1=')).map((kv) => kv.trim().slice(3));
  const t = Number(parts.t);
  if (!secret || !t || !sigs.length) return false;
  if (Math.abs(now - t) > tolerance) return false;
  const want = hmac(secret, `${t}.${rawBody}`);
  return sigs.some((s) => safeEq(s, want));
}
export function signStripe(rawBody, secret, t = Math.floor(Date.now() / 1000)) { return `t=${t},v1=${hmac(secret, `${t}.${rawBody}`)}`; }

// Standard Webhooks (used by Polar): headers webhook-id, webhook-timestamp, webhook-signature ("v1,<base64>" ...),
// signed content `${id}.${timestamp}.${body}`. The standard reads a "whsec_" secret as base64 after the prefix.
// Polar's own SDK uses the whole secret's UTF-8 bytes as the key, prefix or not: pass {utf8Key: true} for Polar.
export function verifyStandard(rawBody, headers, secret, {tolerance = 300, now = Date.now() / 1000, utf8Key = false} = {}) {
  const h = (k) => headers[k] ?? headers[k.toLowerCase()];
  const id = h('webhook-id'), ts = Number(h('webhook-timestamp')), sig = String(h('webhook-signature') || '');
  if (!secret || !id || !ts || !sig) return false;
  if (Math.abs(now - ts) > tolerance) return false;
  const key = !utf8Key && String(secret).startsWith('whsec_') ? Buffer.from(String(secret).slice(6), 'base64') : Buffer.from(String(secret), 'utf8');
  const want = hmac(key, `${id}.${ts}.${rawBody}`, 'base64');
  return sig.split(' ').some((p) => { const [v, s] = p.split(','); return v === 'v1' && s && safeEq(s, want); });
}
export function signStandard(rawBody, secret, id, ts = Math.floor(Date.now() / 1000), {utf8Key = false} = {}) {
  const key = !utf8Key && String(secret).startsWith('whsec_') ? Buffer.from(String(secret).slice(6), 'base64') : Buffer.from(String(secret), 'utf8');
  return {'webhook-id': id, 'webhook-timestamp': String(ts), 'webhook-signature': 'v1,' + hmac(key, `${id}.${ts}.${rawBody}`, 'base64')};
}

// Lemon Squeezy: header X-Signature = hex hmac of the raw body with the signing secret
export function verifyLemon(rawBody, header, secret) { return !!secret && !!header && safeEq(String(header), hmac(secret, rawBody)); }

// our local mock provider: same scheme as Stripe, own secret
export const verifyMock = verifyStripe;
export const signMock = signStripe;

// Paddle: header "Paddle-Signature: ts=<unix>;h1=<hex hmac of `${ts}:${body}`>" with the destination's secret key.
// Paddle's own SDK refuses a timestamp more than 5 seconds off; so do we.
export function verifyPaddle(rawBody, header, secret, {tolerance = 5, now = Date.now() / 1000} = {}) {
  const parts = Object.fromEntries(String(header || '').split(';').map((kv) => kv.split('=')).filter((x) => x.length === 2).map(([k, v]) => [k.trim(), v.trim()]));
  const sigs = String(header || '').split(';').filter((kv) => kv.trim().startsWith('h1=')).map((kv) => kv.trim().slice(3));
  const t = Number(parts.ts);
  if (!secret || !t || !sigs.length) return false;
  if (Math.abs(now - t) > tolerance) return false;
  const want = hmac(secret, `${t}:${rawBody}`);
  return sigs.some((s) => safeEq(s, want));
}
export function signPaddle(rawBody, secret, t = Math.floor(Date.now() / 1000)) { return `ts=${t};h1=${hmac(secret, `${t}:${rawBody}`)}`; }
