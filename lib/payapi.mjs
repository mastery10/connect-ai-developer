// Payment console work done with each provider's own API, not by clicking: webhooks (PayPal, Polar, Paddle, Stripe)
// and products with prices (Polar, Paddle). Sandbox and test endpoints only; a live key is refused before any call.
// Each job is a plan first (planWebhook / planProducts); it runs as `dev-step <kind>` only inside approve.
// What a provider gives back that is secret (a webhook signing secret) goes straight into the project's .env
// through lib/envfile.mjs (0600, live keys refused). Results, log lines and errors carry names, ids and masks only.
// Toss Payments and PortOne have no API for this: their webhook is added in their console (TOSS_WEBHOOK_FACT, PORTONE_WEBHOOK_FACT).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {makePlan} from './gate.mjs';
import {putEnv} from './envfile.mjs';
import {classifyKey, mask, loadEnv} from '../templates/service/lib/env.mjs';
import {scrub} from './privacy.mjs';
import {gold, dimmed, white, soft, red} from './banner.mjs';

export const CHECKED = '2026-11-29';
const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'service');
const CMD = () => process.env.CONNECT_AI_CMD || 'npx connect-ai-developer';
const NAME = {paypal: 'PayPal', polar: 'Polar', paddle: 'Paddle', stripe: 'Stripe', toss: 'Toss Payments', portone: 'PortOne'};

// the events the service template acts on (templates/service/lib/payments/index.mjs, parseWebhook): nothing more is asked for
export const EVENTS = {
  paypal: ['PAYMENT.CAPTURE.COMPLETED'],
  polar: ['order.paid'],
  paddle: ['transaction.completed', 'transaction.paid'],
  stripe: ['checkout.session.completed', 'checkout.session.async_payment_succeeded'],
};

// where each request shape comes from (read on CHECKED)
export const SOURCES = {
  paypal: {token: 'https://developer.paypal.com/api/rest/authentication/', create: 'https://developer.paypal.com/api/webhooks/v1/webhooks-post', list: 'https://developer.paypal.com/api/webhooks/v1/webhooks-list'},
  polar: {create: 'https://polar.sh/docs/api-reference/webhooks/endpoints/create', list: 'https://polar.sh/docs/api-reference/webhooks/endpoints/list', products: 'https://polar.sh/docs/api-reference/products/create', productList: 'https://polar.sh/docs/api-reference/products/list'},
  paddle: {create: 'https://developer.paddle.com/api-reference/notification-settings/create-notification-setting', list: 'https://developer.paddle.com/api-reference/notification-settings/list-notification-settings', products: 'https://developer.paddle.com/api-reference/products/create-product', productList: 'https://developer.paddle.com/api-reference/products/list-products', prices: 'https://developer.paddle.com/api-reference/prices/create-price'},
  stripe: {create: 'https://docs.stripe.com/api/webhook_endpoints/create', list: 'https://docs.stripe.com/api/webhook_endpoints/list'},
};

export const TOSS_WEBHOOK_FACT = {
  provider: 'toss', checked: CHECKED, console: 'https://developers.tosspayments.com/my/webhooks', src: 'https://docs.tosspayments.com/guides/v2/webhook', event: 'PAYMENT_STATUS_CHANGED',
  text: 'Toss Payments has no API to add a webhook. It is added in the developer center (웹훅 menu): the address <PUBLIC_URL>/webhooks/toss and the event PAYMENT_STATUS_CHANGED. The console recipe opens that page and fills it; saving waits for your OK.',
  ko: '토스페이먼츠는 웹훅을 만드는 API가 없어요. 개발자센터 웹훅 메뉴에서 주소와 PAYMENT_STATUS_CHANGED 이벤트를 등록해요.',
};
export const PORTONE_WEBHOOK_FACT = {
  provider: 'portone', checked: CHECKED, src: 'https://developers.portone.io/opi/ko/integration/webhook/readme-v2?v=v2', event: 'Transaction.Paid', version: '2024-04-25',
  text: 'PortOne\'s webhook address and version are set in the PortOne console (결제 연동), not through an API: the address <PUBLIC_URL>/webhooks/portone, version 2024-04-25. Its secret goes into PORTONE_WEBHOOK_SECRET.',
  ko: '포트원 웹훅은 콘솔 결제 연동 메뉴에서 주소와 버전(2024-04-25)을 정해요. 웹훅 시크릿은 PORTONE_WEBHOOK_SECRET 에 넣어요.',
};
// on this computer Stripe reaches the service through its own CLI, which prints its own whsec_ secret in your terminal
export const STRIPE_LISTEN = {
  command: (port = 3000) => `stripe listen --forward-to localhost:${port}/webhooks/stripe`,
  note: 'The Stripe CLI shows its own signing secret (whsec_...) in your terminal: paste it into .env as STRIPE_WEBHOOK_SECRET yourself.',
  src: 'https://docs.stripe.com/webhooks#test-webhook',
};

// which .env names each step writes (values never shown)
export const STEP_ENV = {
  'paypal-webhook': ['PAYPAL_WEBHOOK_ID'],
  'polar-webhook': ['POLAR_WEBHOOK_SECRET'],
  'paddle-webhook': ['PADDLE_WEBHOOK_SECRET'],
  'stripe-webhook': ['STRIPE_WEBHOOK_SECRET'],
  'polar-products': ['POLAR_PRODUCT_ID', 'POLAR_PRODUCT_ID_<PLAN>'],
  'paddle-products': ['PADDLE_PRICE_ID', 'PADDLE_PRICE_ID_<PLAN>'],
};
const KEYS = {paypal: ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET'], polar: ['POLAR_ACCESS_TOKEN'], paddle: ['PADDLE_API_KEY'], stripe: ['STRIPE_SECRET_KEY']};
const BASE = {paypal: 'https://api-m.sandbox.paypal.com', polar: 'https://sandbox-api.polar.sh/v1', paddle: 'https://sandbox-api.paddle.com', stripe: 'https://api.stripe.com/v1'};
const PADDLE_TAX = ['standard', 'saas', 'digital-goods', 'ebooks', 'implementation-services', 'professional-services', 'software-programming-services', 'training-services', 'website-hosting'];
const INTERVALS = ['once', 'month', 'year'];

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const envFile = (dir) => path.join(dir, '.env');
const appName = (env) => String(env.APP_NAME || 'My Service').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40) || 'My Service';

// every secret value we know of becomes its mask in any text that leaves this module; then the generic scrub
function hider(env) {
  const known = new Set();
  for (const [k, v] of Object.entries(env || {})) if (v && String(v).length >= 10 && /KEY|SECRET|TOKEN|PASSWORD|CLIENT_ID/i.test(k)) known.add(String(v));
  const hide = (t) => { let s = String(t ?? ''); for (const v of [...known].sort((a, b) => b.length - a.length)) s = s.split(v).join(mask(v)); return scrub(s); };
  hide.add = (v) => { if (v && String(v).length >= 6) known.add(String(v)); };
  return hide;
}

// a provider must be able to reach the address: https, not this computer, not a private network
const privateHost = (host) => {
  const h = String(host).replace(/^\[|\]$/g, '').toLowerCase();
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h === '0.0.0.0' || h === '::' || h === '::1') return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) { const a = +m[1], b = +m[2]; return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127); }
  if (h.includes(':')) return /^(fc|fd|fe80|::ffff:)/.test(h);
  return !h.includes('.');
};
export function webhookUrl(env, provider, override) {
  const raw = override || (env.PUBLIC_URL ? `${String(env.PUBLIC_URL).replace(/\/+$/, '')}/webhooks/${provider}` : '');
  const local = provider === 'stripe' ? ` On this computer: ${STRIPE_LISTEN.command()}.` : ' On this computer the mock payment shows the whole flow.';
  if (!raw) throw new Error(`PUBLIC_URL is not in .env. ${NAME[provider]} has to reach your service on the internet: deploy it first, put PUBLIC_URL=https://... in .env, then plan this again.${local}`);
  let u; try { u = new URL(raw); } catch { throw new Error(`${raw.slice(0, 80)} is not a web address.`); }
  if (u.protocol !== 'https:') throw new Error(`${NAME[provider]} webhooks need an https address (got ${u.protocol.replace(':', '')}).${local}`);
  if (u.username || u.password) throw new Error('The webhook address must not carry a user name or password.');
  if (privateHost(u.hostname)) throw new Error(`${u.hostname} is this computer or a private network: ${NAME[provider]} cannot reach it.${local}`);
  if (raw.length > 2048) throw new Error('The webhook address is too long.');
  u.hash = '';
  return u.toString();
}
const sameUrl = (a, b) => { try { const x = new URL(a), y = new URL(b); return x.protocol === y.protocol && x.host.toLowerCase() === y.host.toLowerCase() && x.pathname.replace(/\/+$/, '') === y.pathname.replace(/\/+$/, '') && x.search === y.search; } catch { return false; } };

// the keys must be there, and must be sandbox / test keys
function keysFor(provider, env) {
  const miss = KEYS[provider].filter((k) => !env[k]);
  if (miss.length) throw new Error(`${miss.join(' and ')} ${miss.length > 1 ? 'are' : 'is'} not in .env yet. Put the ${NAME[provider]} ${provider === 'stripe' ? 'test' : 'sandbox'} keys in first: ${CMD()} connect ${provider} ${{polar: 'token', paddle: 'key'}[provider] || 'keys'} (or paste them into .env yourself).`);
  for (const k of KEYS[provider]) { const c = classifyKey(env[k]); if (c.mode === 'live') throw new Error(`${k} is a LIVE ${c.provider} key (${mask(env[k])}). This kit works in test mode only.`); }
  if (provider === 'paypal' && env.PAYPAL_ENV && env.PAYPAL_ENV !== 'sandbox') throw new Error('PAYPAL_ENV must be sandbox. This kit talks to the PayPal sandbox only.');
  if (provider === 'polar' && env.POLAR_SERVER && env.POLAR_SERVER !== 'sandbox') throw new Error('POLAR_SERVER must be sandbox. This kit talks to sandbox-api.polar.sh only.');
  if (provider === 'paddle' && !/^pdl_sdbx_/.test(env.PADDLE_API_KEY)) throw new Error(`PADDLE_API_KEY is not a sandbox key (${mask(env.PADDLE_API_KEY)}). Sandbox keys start pdl_sdbx_.`);
  if (provider === 'stripe' && !/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY)) throw new Error(`STRIPE_SECRET_KEY is not a test key (${mask(env.STRIPE_SECRET_KEY)}). Test keys start sk_test_ or rk_test_.`);
}

const HINT = {
  paypal: 'the sandbox app keys (developer.paypal.com, Apps & Credentials, Sandbox)',
  polar: 'a sandbox organization access token with the needed scopes (sandbox.polar.sh, Settings, Access Tokens)',
  paddle: 'a sandbox API key with the needed permissions (sandbox-vendors.paddle.com, Developer tools, Authentication)',
  stripe: 'a test secret key (Stripe dashboard in test mode, Developers, API keys)',
};
// one HTTP call: JSON back, or an error with the provider's code and message only (no body, keys hidden)
async function api(c, provider, url, init, what) {
  let r;
  try { r = await c.f(url, init); } catch (e) { throw new Error(`${what}: could not reach ${new URL(url).host} (${String(e && e.message || e).slice(0, 120)})`); }
  const text = await r.text();
  let b; try { b = text ? JSON.parse(text) : {}; } catch { b = {}; }
  if (!r.ok) {
    const e = b.error && typeof b.error === 'object' ? b.error : {};
    const code = [b.name, e.code, e.type, b.type, typeof b.error === 'string' ? b.error : ''].find((x) => typeof x === 'string' && x) || '';
    const msg = [b.message, e.message, e.detail, b.error_description, typeof b.detail === 'string' ? b.detail : Array.isArray(b.detail) ? b.detail.map((d) => d && d.msg).filter(Boolean).join('; ') : ''].find((x) => typeof x === 'string' && x) || '';
    const why = r.status === 401 || r.status === 403 ? ` Check ${HINT[provider]}.` : '';
    throw Object.assign(new Error(`${what}: HTTP ${r.status}${code ? ' ' + code : ''}${msg ? ': ' + String(msg).slice(0, 200) : ''}.${why}`), {status: r.status, code});
  }
  return b;
}
// a retry of the same plan step sends the same key, so a provider that keeps idempotency keys does not make a second one
const runKey = (c, kind, url) => 'caidev-' + sha(`${c.env.CONNECT_AI_PLAN || new Date().toISOString().slice(0, 13)}|${kind}|${url}`).slice(0, 40);
const missingEvents = (provider, have) => EVENTS[provider].filter((e) => !have.includes(e) && !have.includes('*'));
const result = (c, kind, provider, rest) => ({kind, provider, sandbox: true, checked: CHECKED, ...rest, ...(c.dry ? {dry: true} : {})});
const write = (c, pairs) => (c.dry ? [] : putEnv(envFile(c.dir), pairs));

// ---- webhooks ----

async function paypalWebhook(a, c) {
  keysFor('paypal', c.env);
  const url = webhookUrl(c.env, 'paypal', a.url);
  const B = BASE.paypal;
  const t = await api(c, 'paypal', B + '/v1/oauth2/token', {method: 'POST', headers: {Authorization: 'Basic ' + Buffer.from(`${c.env.PAYPAL_CLIENT_ID}:${c.env.PAYPAL_CLIENT_SECRET}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded'}, body: 'grant_type=client_credentials'}, 'PayPal sign-in (sandbox app keys)');
  c.hide.add(t.access_token);
  const H = {Authorization: `Bearer ${t.access_token}`, 'Content-Type': 'application/json'};
  const find = async () => ((await api(c, 'paypal', B + '/v1/notifications/webhooks', {headers: H}, 'PayPal webhook list')).webhooks || []).find((w) => sameUrl(w.url, url));
  let same = await find();
  const body = {url, event_types: EVENTS.paypal.map((name) => ({name}))};
  if (!same && c.dry) return result(c, 'paypal-webhook', 'paypal', {status: 'dry', url, would: {method: 'POST', url: B + '/v1/notifications/webhooks', body}});
  let made = false;
  if (!same) {
    try { same = await api(c, 'paypal', B + '/v1/notifications/webhooks', {method: 'POST', headers: {...H, 'PayPal-Request-Id': runKey(c, 'paypal-webhook', url)}, body: JSON.stringify(body)}, 'PayPal webhook'); made = true; }
    catch (e) { if (e.code !== 'WEBHOOK_URL_ALREADY_EXISTS') throw e; same = await find(); if (!same) throw e; }
  }
  const miss = missingEvents('paypal', (same.event_types || []).map((x) => x.name));
  const notes = miss.length ? [`That webhook does not send ${miss.join(', ')}. Add it in the PayPal developer dashboard (your sandbox app, Webhooks).`] : [];
  return result(c, 'paypal-webhook', 'paypal', {status: c.dry ? 'dry' : made ? 'created' : 'already', url, id: same.id, env: write(c, {PAYPAL_WEBHOOK_ID: same.id}), notes});
}

async function polarWebhook(a, c) {
  keysFor('polar', c.env);
  const url = webhookUrl(c.env, 'polar', a.url);
  const B = BASE.polar;
  const H = {Authorization: `Bearer ${c.env.POLAR_ACCESS_TOKEN}`, 'Content-Type': 'application/json'};
  const list = await api(c, 'polar', B + '/webhooks/endpoints?limit=100', {headers: H}, 'Polar webhook list');
  const same = (list.items || []).find((w) => sameUrl(w.url, url));
  const body = {url, format: 'raw', events: EVENTS.polar};
  if (same) {
    if (same.secret) c.hide.add(same.secret);
    const notes = [];
    const miss = missingEvents('polar', same.events || []);
    if (miss.length) notes.push(`That endpoint does not send ${miss.join(', ')}. Add it in Polar (sandbox, Settings, Webhooks).`);
    if (same.format && same.format !== 'raw') notes.push(`That endpoint's format is ${same.format}; the service reads raw JSON.`);
    if (same.enabled === false) notes.push('That endpoint is turned off in Polar.');
    if (!same.secret) notes.push('Polar did not show its secret here: copy it from Polar (sandbox, Settings, Webhooks) into POLAR_WEBHOOK_SECRET yourself. It was not reset.');
    return result(c, 'polar-webhook', 'polar', {status: c.dry ? 'dry' : 'already', url, id: same.id, env: same.secret ? write(c, {POLAR_WEBHOOK_SECRET: same.secret}) : [], notes});
  }
  if (c.dry) return result(c, 'polar-webhook', 'polar', {status: 'dry', url, would: {method: 'POST', url: B + '/webhooks/endpoints', body}});
  const w = await api(c, 'polar', B + '/webhooks/endpoints', {method: 'POST', headers: H, body: JSON.stringify(body)}, 'Polar webhook');
  c.hide.add(w.secret);
  if (!w.secret) return result(c, 'polar-webhook', 'polar', {status: 'created', url, id: w.id, env: [], notes: ['Polar did not return the secret: copy it from Polar (sandbox, Settings, Webhooks) into POLAR_WEBHOOK_SECRET yourself.']});
  return result(c, 'polar-webhook', 'polar', {status: 'created', url, id: w.id, env: write(c, {POLAR_WEBHOOK_SECRET: w.secret}), notes: []});
}

async function paddleWebhook(a, c) {
  keysFor('paddle', c.env);
  const url = webhookUrl(c.env, 'paddle', a.url);
  const B = BASE.paddle;
  const H = {Authorization: `Bearer ${c.env.PADDLE_API_KEY}`, 'Content-Type': 'application/json'};
  const list = await api(c, 'paddle', B + '/notification-settings?per_page=200', {headers: H}, 'Paddle notification list');
  const same = (list.data || []).find((n) => n.type === 'url' && sameUrl(n.destination, url));
  // traffic_source all: real sandbox events and the ones Paddle's webhook simulator sends
  const body = {description: `${appName(c.env)} webhooks (connect-ai-developer)`.slice(0, 256), destination: url, subscribed_events: EVENTS.paddle, type: 'url', traffic_source: 'all'};
  if (same) {
    if (same.endpoint_secret_key) c.hide.add(same.endpoint_secret_key);
    const notes = [];
    const miss = missingEvents('paddle', (same.subscribed_events || []).map((x) => (typeof x === 'string' ? x : x.name)));
    if (miss.length) notes.push(`That destination does not send ${miss.join(', ')}. Add it in Paddle (sandbox, Developer tools, Notifications).`);
    if (same.active === false) notes.push('That destination is turned off in Paddle.');
    return result(c, 'paddle-webhook', 'paddle', {status: c.dry ? 'dry' : 'already', url, id: same.id, env: same.endpoint_secret_key ? write(c, {PADDLE_WEBHOOK_SECRET: same.endpoint_secret_key}) : [], notes});
  }
  if (c.dry) return result(c, 'paddle-webhook', 'paddle', {status: 'dry', url, would: {method: 'POST', url: B + '/notification-settings', body}});
  const n = (await api(c, 'paddle', B + '/notification-settings', {method: 'POST', headers: H, body: JSON.stringify(body)}, 'Paddle notification destination')).data || {};
  c.hide.add(n.endpoint_secret_key);
  return result(c, 'paddle-webhook', 'paddle', {status: 'created', url, id: n.id, env: n.endpoint_secret_key ? write(c, {PADDLE_WEBHOOK_SECRET: n.endpoint_secret_key}) : [], notes: n.endpoint_secret_key ? [] : ['Paddle did not return the secret key: copy it from Paddle (Notifications, the destination) into PADDLE_WEBHOOK_SECRET yourself.']});
}

async function stripeWebhook(a, c) {
  keysFor('stripe', c.env);
  const url = webhookUrl(c.env, 'stripe', a.url);
  const B = BASE.stripe;
  const H = {Authorization: `Bearer ${c.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded'};
  const list = await api(c, 'stripe', B + '/webhook_endpoints?limit=100', {headers: H}, 'Stripe webhook list');
  const same = (list.data || []).find((w) => sameUrl(w.url, url));
  const form = new URLSearchParams();
  form.append('url', url);
  for (const e of EVENTS.stripe) form.append('enabled_events[]', e);
  form.append('description', `${appName(c.env)} (connect-ai-developer)`);
  if (same) {
    const notes = [];
    const miss = missingEvents('stripe', same.enabled_events || []);
    if (miss.length) notes.push(`That endpoint does not send ${miss.join(', ')}. Add it in the Stripe dashboard (test mode, Webhooks).`);
    if (same.status === 'disabled') notes.push('That endpoint is disabled in Stripe.');
    // Stripe shows the signing secret only when the endpoint is made
    if (!c.env.STRIPE_WEBHOOK_SECRET) notes.push('Stripe returns the signing secret only when an endpoint is made. Reveal it in the Stripe dashboard (test mode, Webhooks, this endpoint) and paste it into .env as STRIPE_WEBHOOK_SECRET yourself.');
    return result(c, 'stripe-webhook', 'stripe', {status: c.dry ? 'dry' : 'already', url, id: same.id, env: [], notes});
  }
  if (c.dry) return result(c, 'stripe-webhook', 'stripe', {status: 'dry', url, would: {method: 'POST', url: B + '/webhook_endpoints', body: Object.fromEntries([...new Set(form.keys())].map((k) => [k, form.getAll(k).length > 1 ? form.getAll(k) : form.get(k)]))}});
  const w = await api(c, 'stripe', B + '/webhook_endpoints', {method: 'POST', headers: {...H, 'Idempotency-Key': runKey(c, 'stripe-webhook', url)}, body: form.toString()}, 'Stripe webhook endpoint');
  c.hide.add(w.secret);
  if (w.livemode) throw new Error('Stripe made a LIVE endpoint. Nothing was written. Delete it in the Stripe dashboard and use a test key.');
  return result(c, 'stripe-webhook', 'stripe', {status: 'created', url, id: w.id, env: w.secret ? write(c, {STRIPE_WEBHOOK_SECRET: w.secret}) : [], notes: w.secret ? [] : ['Stripe did not return the signing secret: reveal it in the dashboard and paste it into STRIPE_WEBHOOK_SECRET yourself.']});
}

// ---- products and prices, from the service's own plans ----

// the project's lib/plans.mjs (the one place a price lives), else the template's
export async function loadPlans(dir, only) {
  const own = path.join(path.resolve(dir), 'lib', 'plans.mjs');
  const file = fs.existsSync(own) ? own : path.join(TEMPLATE, 'lib', 'plans.mjs');
  const {PLANS} = await import(pathToFileURL(file).href);
  if (!Array.isArray(PLANS) || !PLANS.length) throw new Error(`No plans in ${path.relative(process.cwd(), file) || file}.`);
  const want = only ? String(only).split(',').map((s) => s.trim()).filter(Boolean) : null;
  const plans = PLANS.filter((p) => p && /^[a-z0-9_-]{1,32}$/i.test(String(p.id)) && (!want || want.includes(p.id)));
  if (want) for (const w of want) if (!plans.some((p) => p.id === w)) throw new Error(`No plan "${w}" in lib/plans.mjs.`);
  return {file, plans};
}
const cents = (usd) => Math.round(Number(usd) * 100);
const productName = (env, plan) => { const n = `${appName(env)} ${plan.name || plan.id}`.slice(0, 64); return n.length >= 3 ? n : (n + '   ').slice(0, 3); };
const planEnv = (prefix, plan) => `${prefix}_${String(plan.id).toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
const intervalOf = (a) => { const v = String(a.interval || 'once'); if (!INTERVALS.includes(v)) throw new Error(`--interval once|month|year (got ${v.slice(0, 20)})`); return v; };
const usd = (n) => `$${(n / 100).toFixed(2)}`;

async function polarProducts(a, c) {
  keysFor('polar', c.env);
  const interval = intervalOf(a);
  const {plans} = await loadPlans(c.dir, a.plans);
  const B = BASE.polar;
  const H = {Authorization: `Bearer ${c.env.POLAR_ACCESS_TOKEN}`, 'Content-Type': 'application/json'};
  const rows = [], pairs = {};
  for (const plan of plans) {
    const usdPrice = plan.price && plan.price.USD;
    if (usdPrice === undefined) { rows.push({plan: plan.id, status: 'skipped', note: 'no USD price in lib/plans.mjs (Polar sells in USD here)'}); continue; }
    const amount = cents(usdPrice), name = productName(c.env, plan);
    const found = ((await api(c, 'polar', `${B}/products/?query=${encodeURIComponent(name)}&is_archived=false&limit=100`, {headers: H}, 'Polar product list')).items || []).find((p) => p.name === name);
    if (found) {
      const price = (found.prices || []).find((pr) => !pr.is_archived && pr.amount_type === 'fixed');
      const same = price && price.price_amount === amount && String(price.price_currency || 'usd').toLowerCase() === 'usd' && (found.recurring_interval || 'once') === interval;
      if (same) { rows.push({plan: plan.id, status: 'already', id: found.id, amount: usd(amount), interval}); pairs[planEnv('POLAR_PRODUCT_ID', plan)] = found.id; }
      else rows.push({plan: plan.id, status: 'different', id: found.id, amount: usd(amount), interval, note: `"${name}" is in Polar with another price or interval. Change it there (or the plan in lib/plans.mjs) so they match; it was not touched.`});
      continue;
    }
    const body = {name, description: plan.blurb ? String(plan.blurb).slice(0, 300) : undefined, prices: [{amount_type: 'fixed', price_amount: amount, price_currency: 'usd'}], ...(interval === 'once' ? {} : {recurring_interval: interval})};
    if (c.dry) { rows.push({plan: plan.id, status: 'dry', amount: usd(amount), interval, would: {method: 'POST', url: B + '/products/', body}}); continue; }
    const p = await api(c, 'polar', B + '/products/', {method: 'POST', headers: H, body: JSON.stringify(body)}, `Polar product ${plan.id}`);
    rows.push({plan: plan.id, status: 'created', id: p.id, amount: usd(amount), interval});
    pairs[planEnv('POLAR_PRODUCT_ID', plan)] = p.id;
  }
  // the shared name is the first plan's, as the template reads it (POLAR_PRODUCT_ID_<PLAN>, then POLAR_PRODUCT_ID)
  const first = plans[0] && pairs[planEnv('POLAR_PRODUCT_ID', plans[0])];
  if (first) pairs.POLAR_PRODUCT_ID = first;
  return result(c, 'polar-products', 'polar', {status: overall(c, rows), rows, env: write(c, pairs), notes: notesFor(rows)});
}

async function paddleProducts(a, c) {
  keysFor('paddle', c.env);
  const interval = intervalOf(a);
  const tax = String(a['tax-category'] || 'standard');
  if (!PADDLE_TAX.includes(tax)) throw new Error(`--tax-category ${PADDLE_TAX.join('|')}`);
  const {plans} = await loadPlans(c.dir, a.plans);
  const B = BASE.paddle;
  const H = {Authorization: `Bearer ${c.env.PADDLE_API_KEY}`, 'Content-Type': 'application/json'};
  const list = (await api(c, 'paddle', B + '/products?include=prices&status=active&per_page=200', {headers: H}, 'Paddle product list')).data || [];
  const cycle = interval === 'once' ? null : {interval, frequency: 1};
  const sameCycle = (bc) => (cycle ? !!bc && bc.interval === cycle.interval && Number(bc.frequency) === 1 : !bc);
  const rows = [], pairs = {};
  for (const plan of plans) {
    const usdPrice = plan.price && plan.price.USD;
    if (usdPrice === undefined) { rows.push({plan: plan.id, status: 'skipped', note: 'no USD price in lib/plans.mjs (Paddle sells in USD here)'}); continue; }
    const amount = cents(usdPrice), name = productName(c.env, plan);
    const prod = list.find((p) => p.name === name);
    const price = prod && (prod.prices || []).find((pr) => pr.status !== 'archived' && pr.unit_price && pr.unit_price.currency_code === 'USD' && String(pr.unit_price.amount) === String(amount) && sameCycle(pr.billing_cycle));
    if (price) { rows.push({plan: plan.id, status: 'already', id: price.id, product: prod.id, amount: usd(amount), interval}); pairs[planEnv('PADDLE_PRICE_ID', plan)] = price.id; continue; }
    const productBody = {name, tax_category: tax, description: plan.blurb ? String(plan.blurb).slice(0, 300) : undefined};
    const priceBody = (productId) => ({product_id: productId, description: `${plan.name || plan.id} ${interval === 'once' ? 'one-time' : 'every ' + interval} (connect-ai-developer)`.slice(0, 500), name: String(plan.name || plan.id).slice(0, 150), unit_price: {amount: String(amount), currency_code: 'USD'}, billing_cycle: cycle});
    if (c.dry) { rows.push({plan: plan.id, status: 'dry', amount: usd(amount), interval, would: prod ? {method: 'POST', url: B + '/prices', body: priceBody(prod.id)} : [{method: 'POST', url: B + '/products', body: productBody}, {method: 'POST', url: B + '/prices', body: priceBody('<new product>')}]}); continue; }
    const productId = prod ? prod.id : ((await api(c, 'paddle', B + '/products', {method: 'POST', headers: H, body: JSON.stringify(productBody)}, `Paddle product ${plan.id}`)).data || {}).id;
    if (!productId) throw new Error(`Paddle product ${plan.id}: no id came back.`);
    const pr = (await api(c, 'paddle', B + '/prices', {method: 'POST', headers: H, body: JSON.stringify(priceBody(productId))}, `Paddle price ${plan.id}`)).data || {};
    rows.push({plan: plan.id, status: 'created', id: pr.id, product: productId, amount: usd(amount), interval});
    pairs[planEnv('PADDLE_PRICE_ID', plan)] = pr.id;
  }
  const first = plans[0] && pairs[planEnv('PADDLE_PRICE_ID', plans[0])];
  if (first) pairs.PADDLE_PRICE_ID = first;
  return result(c, 'paddle-products', 'paddle', {status: overall(c, rows), rows, env: write(c, pairs), notes: notesFor(rows)});
}
const overall = (c, rows) => (c.dry ? 'dry' : rows.some((r) => r.status === 'different') ? 'partial' : rows.some((r) => r.status === 'created') ? 'created' : rows.length && rows.every((r) => r.status === 'already' || r.status === 'skipped') ? 'already' : 'nothing');
const notesFor = (rows) => rows.filter((r) => r.note).map((r) => `${r.plan}: ${r.note}`);

// ---- the step runner's entry ----

const STEPS = {'paypal-webhook': paypalWebhook, 'polar-webhook': polarWebhook, 'paddle-webhook': paddleWebhook, 'stripe-webhook': stripeWebhook, 'polar-products': polarProducts, 'paddle-products': paddleProducts};
export const API_STEPS = Object.keys(STEPS);
const FLAGS = {'paypal-webhook': ['url'], 'polar-webhook': ['url'], 'paddle-webhook': ['url'], 'stripe-webhook': ['url'], 'polar-products': ['interval', 'plans'], 'paddle-products': ['interval', 'plans', 'tax-category']};
const parseArgs = (list) => { const o = {}; for (let i = 0; i < list.length; i++) { const k = String(list[i]); if (!k.startsWith('--')) throw new Error(`unexpected word ${k.slice(0, 30)}`); const v = list[i + 1]; if (v === undefined || String(v).startsWith('--')) o[k.slice(2)] = true; else { o[k.slice(2)] = String(v); i++; } } return o; };

// args: the step's flags ({url, interval, plans, 'tax-category'}, or the raw ['--url', ...] list). env: process.env with the project's .env.
export async function runApiStep(kind, args = {}, {env = process.env, fetch: f = globalThis.fetch, log = () => {}, dir = process.cwd(), dry = false} = {}) {
  if (!STEPS[kind]) throw new Error(`Unknown API step ${String(kind).slice(0, 40)}. Known: ${API_STEPS.join(', ')}`);
  const a = Array.isArray(args) ? parseArgs(args) : {...args};
  if (a.dry === true || a.dry === 'true') dry = true;
  delete a.dry;
  for (const k of Object.keys(a)) if (!FLAGS[kind].includes(k)) throw new Error(`${kind} does not take --${String(k).slice(0, 30)}`);
  for (const [k, v] of Object.entries(a)) if (typeof v !== 'string' || /[\r\n\0]/.test(v) || v.length > 2048) throw new Error(`--${k} needs one plain value`);
  const c = {env, f, log, dir: path.resolve(dir), dry, hide: hider(env)};
  const provider = kind.split('-')[0];
  log(`  api      ${NAME[provider]} ${provider === 'stripe' ? 'test mode' : 'sandbox'}: ${kind.endsWith('webhook') ? 'webhook' : 'products and prices'}${dry ? ' (rehearsal: reads only)' : ''}`);
  try { return hideDeep(await STEPS[kind](a, c), c.hide); }
  catch (e) { throw new Error(c.hide(e && e.message || e)); }
}
// the last guard: no known secret in anything returned
const hideDeep = (v, hide) => (typeof v === 'string' ? hide(v) : Array.isArray(v) ? v.map((x) => hideDeep(x, hide)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hideDeep(x, hide)])) : v);

// ---- plans ----

// the project's settings as the step will see them: this shell's environment first, then .env
const projectEnv = (dir) => loadEnv(path.resolve(dir), {...process.env});

export function planWebhook(dir, provider, {url} = {}) {
  const p = String(provider || '').toLowerCase();
  if (p === 'toss') throw Object.assign(new Error(TOSS_WEBHOOK_FACT.text), {fact: TOSS_WEBHOOK_FACT});
  if (p === 'portone') throw Object.assign(new Error(PORTONE_WEBHOOK_FACT.text), {fact: PORTONE_WEBHOOK_FACT});
  if (!EVENTS[p]) throw new Error(`webhook: paypal, polar, paddle or stripe. Toss Payments and PortOne: in their own console.`);
  const env = projectEnv(dir);
  keysFor(p, env);
  const target = webhookUrl(env, p, url);
  const kind = `${p}-webhook`;
  return makePlan(dir, {
    kind: 'run', title: `${NAME[p]} ${p === 'stripe' ? 'test mode' : 'sandbox'}: a webhook to ${target}`,
    where: `${NAME[p]} API (${new URL(BASE[p]).host}) and this project's .env`,
    lines: [
      `Makes a webhook in ${NAME[p]} (${p === 'stripe' ? 'test mode' : 'sandbox'}) that sends ${EVENTS[p].join(', ')} to this address. One with the same address already there is kept as it is and only read.`,
      `Writes ${STEP_ENV[kind].join(', ')} into .env; the value is never shown. Live keys are refused.`,
      `${NAME[p]} 웹훅을 테스트 환경에 만들고, 받은 값은 화면에 보이지 않게 .env 에 바로 넣어요.`,
    ],
    commands: [['dev-step', kind, '--url', target]],
  });
}

export async function planProducts(dir, provider, {interval = 'once', plans, taxCategory} = {}) {
  const p = String(provider || '').toLowerCase();
  if (['stripe', 'toss', 'paypal', 'portone', 'mock'].includes(p)) throw new Error(`${NAME[p] || p} needs no product: this service sends the amount from lib/plans.mjs at checkout.`);
  if (p === 'lemonsqueezy') throw new Error('Lemon Squeezy is closed to new sign-ups: variants stay in its own dashboard.');
  if (!['polar', 'paddle'].includes(p)) throw new Error('products: polar or paddle');
  const env = projectEnv(dir);
  keysFor(p, env);
  const iv = intervalOf({interval});
  const tax = taxCategory || 'standard';
  if (p === 'paddle' && !PADDLE_TAX.includes(tax)) throw new Error(`--tax-category ${PADDLE_TAX.join('|')}`);
  const {plans: list} = await loadPlans(dir, plans);
  const kind = `${p}-products`;
  const each = list.map((x) => (x.price && x.price.USD !== undefined ? `${productName(env, x)} ${usd(cents(x.price.USD))}${iv === 'once' ? ' one-time' : ' every ' + iv}` : `${x.id}: no USD price, skipped`));
  return makePlan(dir, {
    kind: 'run', title: `${NAME[p]} sandbox: ${p === 'polar' ? 'products' : 'products and prices'} for your plans`,
    where: `${NAME[p]} API (${new URL(BASE[p]).host}) and this project's .env`,
    lines: [
      `From lib/plans.mjs: ${each.join('; ')}.`,
      `A product with the same name and price is kept as it is; one with the same name and another price is not touched (you fix it).${p === 'paddle' ? ` Tax category ${tax} (it must be on in your Paddle account).` : ''}`,
      `Writes ${p === 'polar' ? 'POLAR_PRODUCT_ID and POLAR_PRODUCT_ID_<PLAN>' : 'PADDLE_PRICE_ID and PADDLE_PRICE_ID_<PLAN>'} into .env. Sandbox only.`,
      `${NAME[p]} 테스트 환경에 요금제 상품을 만들고, 그 ID를 .env 에 넣어요.`,
    ],
    commands: [['dev-step', kind, '--interval', iv, ...(plans ? ['--plans', list.map((x) => x.id).join(',')] : []), ...(p === 'paddle' ? ['--tax-category', tax] : [])]],
  });
}

// ---- screen ----

export function printApiResult(r, log = console.log) {
  const word = {created: gold('made'), already: white('already there, kept'), dry: soft('rehearsal: nothing made'), partial: red('partly: look at the notes'), nothing: dimmed('nothing to do')}[r.status] || r.status;
  log(`  ${dimmed('api'.padEnd(8))} ${NAME[r.provider]} ${r.provider === 'stripe' ? 'test mode' : 'sandbox'}  ${word}${r.id ? dimmed('  ' + r.id) : ''}`);
  if (r.url) log(`  ${dimmed('to'.padEnd(8))} ${r.url}`);
  for (const x of r.rows || []) log(`  ${dimmed(String(x.plan).padEnd(8))} ${x.amount || ''}${x.interval ? (x.interval === 'once' ? ' one-time' : ' every ' + x.interval) : ''}  ${x.status === 'different' ? red(x.status) : x.status}${x.id ? dimmed('  ' + x.id) : ''}`);
  for (const e of r.env || []) log(`  ${dimmed('.env'.padEnd(8))} ${e.name} ${dimmed(e.mask || '')} ${e.status}${e.why ? ': ' + e.why : ''}`);
  if (r.would) for (const w of [].concat(r.would)) log(`  ${dimmed('would'.padEnd(8))} ${w.method} ${w.url}`);
  for (const x of r.rows || []) if (x.would) for (const w of [].concat(x.would)) log(`  ${dimmed('would'.padEnd(8))} ${w.method} ${w.url}`);
  for (const n of r.notes || []) log(`  ${soft('note'.padEnd(8))} ${n}`);
}
