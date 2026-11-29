// v0.4 payment API steps (lib/payapi.mjs): webhooks for PayPal, Polar, Paddle, Stripe and products for Polar and Paddle,
// against fake provider APIs (model answers from the API references in tests/fixtures/payapi). No network.
// Secrets are made at run time; every result, log line and error is scanned for them.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures', 'payapi');
const NO_FIX = fs.existsSync(FIX) ? false : 'the model API answers (tests/fixtures) are not in the npm package';
const A = await import('../lib/payapi.mjs');

const fk = (...p) => p.join('_'); // key-shaped values are built at run time
const rnd = (n = 18) => crypto.randomBytes(n).toString('hex');
const fixture = (name, vars = {}) => { let t = fs.readFileSync(path.join(FIX, name + '.json'), 'utf8'); for (const [k, v] of Object.entries(vars)) t = t.split(`{{${k}}}`).join(String(v)); return JSON.parse(t); };

// a fake fetch: [method, exact url or regex, ({url, init}) => [status, body]]; every call is written down
function fakeApi(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    const method = init.method || 'GET', u = String(url);
    calls.push({method, url: u, headers: init.headers || {}, body: init.body ? String(init.body) : ''});
    for (const [m, re, fn] of routes) if (m === method && (typeof re === 'string' ? u === re : re.test(u))) { const [status, body] = fn({url: u, init}); return {ok: status < 400, status, text: async () => JSON.stringify(body)}; }
    return {ok: false, status: 404, text: async () => JSON.stringify({error: 'not found'})};
  };
  return {f, calls};
}
const made = [];
after(() => { for (const d of made) fs.rmSync(d, {recursive: true, force: true}); });
const project = (extra = '') => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'payapi-'));
  made.push(d);
  fs.writeFileSync(path.join(d, '.env'), `APP_NAME=P\nPUBLIC_URL=https://shop.example.com\n${extra}`);
  fs.writeFileSync(path.join(d, '.gitignore'), '.env\n');
  return d;
};
const envText = (d) => fs.readFileSync(path.join(d, '.env'), 'utf8');
// run one step, keep everything it showed or returned (for the secret scan)
async function step(kind, args, {env, f, dir, dry}) {
  const lines = [];
  try {
    const r = await A.runApiStep(kind, args, {env, fetch: f, dir, dry, log: (l) => lines.push(l)});
    const shown = []; A.printApiResult(r, (l) => shown.push(l));
    return {r, out: JSON.stringify(r) + '\n' + lines.join('\n') + '\n' + shown.join('\n')};
  } catch (e) { return {err: e, out: e.message + '\n' + lines.join('\n')}; }
}
const noSecret = (out, ...secrets) => { for (const s of secrets) assert.ok(!out.includes(s), 'a secret was shown'); };

const URLS = {paypal: 'https://shop.example.com/webhooks/paypal', polar: 'https://shop.example.com/webhooks/polar', paddle: 'https://shop.example.com/webhooks/paddle', stripe: 'https://shop.example.com/webhooks/stripe'};
const keys = () => ({PAYPAL_CLIENT_ID: 'AbC' + rnd(), PAYPAL_CLIENT_SECRET: 'EfG' + rnd(), POLAR_ACCESS_TOKEN: fk('polar', 'oat', rnd()), PADDLE_API_KEY: fk('pdl', 'sdbx', 'apikey', rnd()), STRIPE_SECRET_KEY: fk('sk', 'test', rnd())});
const baseEnv = (k) => ({APP_NAME: 'P', PUBLIC_URL: 'https://shop.example.com', ...k});

test('API steps: the list, unknown steps and flags refused', {skip: NO_FIX}, async () => {
  assert.deepEqual(A.API_STEPS, ['paypal-webhook', 'polar-webhook', 'paddle-webhook', 'stripe-webhook', 'polar-products', 'paddle-products']);
  await assert.rejects(A.runApiStep('stripe-delete', {}, {env: {}}), /Unknown API step/);
  await assert.rejects(A.runApiStep('stripe-webhook', {force: 'yes'}, {env: {}}), /does not take --force/);
  await assert.rejects(A.runApiStep('stripe-webhook', ['--url', 'https://a.example.com/x\nGET /'], {env: {}}), /one plain value/);
});

test('PayPal webhook: made with the sandbox token, id into .env; already there: kept; rehearsal: reads only', {skip: NO_FIX}, async () => {
  const k = keys(), tok = 'A21AA' + rnd(), d = project();
  let listed = [];
  const api = fakeApi([
    ['POST', 'https://api-m.sandbox.paypal.com/v1/oauth2/token', () => [200, fixture('model-paypal-token', {TOKEN: tok})]],
    ['GET', 'https://api-m.sandbox.paypal.com/v1/notifications/webhooks', () => [200, {webhooks: listed}]],
    ['POST', 'https://api-m.sandbox.paypal.com/v1/notifications/webhooks', ({init}) => [201, fixture('model-paypal-webhook-create', {URL: JSON.parse(init.body).url})]],
  ]);
  let {r, out} = await step('paypal-webhook', {url: URLS.paypal}, {env: baseEnv(k), f: api.f, dir: d});
  assert.equal(r.status, 'created'); assert.equal(r.id, '0EH40505U7160970P');
  const post = api.calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/notifications/webhooks'));
  assert.deepEqual(JSON.parse(post.body), {url: URLS.paypal, event_types: [{name: 'PAYMENT.CAPTURE.COMPLETED'}]});
  assert.equal(post.headers.Authorization, 'Bearer ' + tok); assert.match(post.headers['PayPal-Request-Id'], /^caidev-[0-9a-f]{40}$/);
  assert.equal(api.calls[0].headers.Authorization, 'Basic ' + Buffer.from(`${k.PAYPAL_CLIENT_ID}:${k.PAYPAL_CLIENT_SECRET}`).toString('base64'));
  assert.match(envText(d), /^PAYPAL_WEBHOOK_ID=0EH40505U7160970P$/m); assert.equal(fs.statSync(path.join(d, '.env')).mode & 0o777, 0o600);
  noSecret(out, tok, k.PAYPAL_CLIENT_ID, k.PAYPAL_CLIENT_SECRET);
  listed = fixture('model-paypal-webhooks-list', {URL: URLS.paypal + '/'}).webhooks;
  const n = api.calls.length;
  ({r} = await step('paypal-webhook', {url: URLS.paypal}, {env: baseEnv(k), f: api.f, dir: d}));
  assert.equal(r.status, 'already'); assert.equal(r.id, '40Y916089Y8324740'); assert.ok(!api.calls.slice(n).some((c) => c.method === 'POST' && c.url.endsWith('/webhooks')));
  assert.match(envText(d), /^PAYPAL_WEBHOOK_ID=40Y916089Y8324740$/m);
  listed = [];
  const d2 = project();
  ({r} = await step('paypal-webhook', {url: URLS.paypal}, {env: baseEnv(k), f: api.f, dir: d2, dry: true}));
  assert.equal(r.status, 'dry'); assert.equal(r.would.method, 'POST'); assert.ok(!/PAYPAL_WEBHOOK_ID/.test(envText(d2)));
});

test('Polar webhook: raw format and order.paid, the secret straight into .env; an endpoint already there gives its secret, nothing reset', {skip: NO_FIX}, async () => {
  const k = keys(), secret = fk('polar', 'whs', rnd()), d = project();
  let items = [];
  const api = fakeApi([
    ['GET', 'https://sandbox-api.polar.sh/v1/webhooks/endpoints?limit=100', () => [200, {items, pagination: {total_count: items.length, max_page: 1}}]],
    ['POST', 'https://sandbox-api.polar.sh/v1/webhooks/endpoints', ({init}) => [201, fixture('model-polar-endpoint-create', {URL: JSON.parse(init.body).url, SECRET: secret})]],
  ]);
  let {r, out} = await step('polar-webhook', {url: URLS.polar}, {env: baseEnv(k), f: api.f, dir: d});
  assert.equal(r.status, 'created');
  const post = api.calls.find((c) => c.method === 'POST');
  assert.deepEqual(JSON.parse(post.body), {url: URLS.polar, format: 'raw', events: ['order.paid']}); assert.equal(post.headers.Authorization, 'Bearer ' + k.POLAR_ACCESS_TOKEN);
  assert.ok(envText(d).includes('POLAR_WEBHOOK_SECRET=' + secret)); assert.deepEqual(r.env.map((e) => [e.name, e.status]), [['POLAR_WEBHOOK_SECRET', 'written']]);
  noSecret(out, secret, k.POLAR_ACCESS_TOKEN);
  const secret2 = fk('polar', 'whs', rnd());
  items = fixture('model-polar-endpoints-list', {URL: URLS.polar, SECRET: secret2}).items;
  const n = api.calls.length;
  ({r, out} = await step('polar-webhook', {url: URLS.polar}, {env: baseEnv(k), f: api.f, dir: d}));
  assert.equal(r.status, 'already'); assert.equal(api.calls.slice(n).filter((c) => c.method === 'POST').length, 0);
  assert.ok(envText(d).includes('POLAR_WEBHOOK_SECRET=' + secret2)); noSecret(out, secret2);
});

test('Paddle webhook: a url destination for transaction.completed and .paid, its secret into .env; already there: kept', {skip: NO_FIX}, async () => {
  const k = keys(), secret = fk('pdl', 'ntfset', rnd()), d = project();
  let data = [];
  const api = fakeApi([
    ['GET', 'https://sandbox-api.paddle.com/notification-settings?per_page=200', () => [200, {data, meta: {}}]],
    ['POST', 'https://sandbox-api.paddle.com/notification-settings', ({init}) => [201, fixture('model-paddle-setting-create', {URL: JSON.parse(init.body).destination, SECRET: secret})]],
  ]);
  let {r, out} = await step('paddle-webhook', {url: URLS.paddle}, {env: baseEnv(k), f: api.f, dir: d});
  assert.equal(r.status, 'created');
  const b = JSON.parse(api.calls.find((c) => c.method === 'POST').body);
  assert.deepEqual(b, {description: 'P webhooks (connect-ai-developer)', destination: URLS.paddle, subscribed_events: ['transaction.completed', 'transaction.paid'], type: 'url', traffic_source: 'all'});
  assert.ok(envText(d).includes('PADDLE_WEBHOOK_SECRET=' + secret)); noSecret(out, secret, k.PADDLE_API_KEY);
  const secret2 = fk('pdl', 'ntfset', rnd());
  data = fixture('model-paddle-settings-list', {URL: URLS.paddle, SECRET: secret2}).data;
  const n = api.calls.length;
  ({r, out} = await step('paddle-webhook', {url: URLS.paddle}, {env: baseEnv(k), f: api.f, dir: d}));
  assert.equal(r.status, 'already'); assert.equal(api.calls.slice(n).filter((c) => c.method === 'POST').length, 0); assert.ok(envText(d).includes('PADDLE_WEBHOOK_SECRET=' + secret2)); noSecret(out, secret2);
  ({r} = await step('paddle-webhook', {url: 'https://other.example.com/webhooks/paddle'}, {env: baseEnv(k), f: api.f, dir: project(), dry: true}));
  assert.equal(r.status, 'dry'); assert.equal(r.would.url, 'https://sandbox-api.paddle.com/notification-settings');
});

test('Stripe webhook: form body with the two checkout events and an Idempotency-Key, whsec into .env; already there: a note (Stripe shows the secret once)', {skip: NO_FIX}, async () => {
  const k = keys(), secret = fk('whsec', rnd()), d = project();
  let data = [];
  const api = fakeApi([
    ['GET', 'https://api.stripe.com/v1/webhook_endpoints?limit=100', () => [200, {object: 'list', data}]],
    ['POST', 'https://api.stripe.com/v1/webhook_endpoints', ({init}) => [200, fixture('model-stripe-endpoint-create', {URL: new URLSearchParams(init.body).get('url'), SECRET: secret})]],
  ]);
  let {r, out} = await step('stripe-webhook', {url: URLS.stripe}, {env: baseEnv(k), f: api.f, dir: d});
  assert.equal(r.status, 'created'); assert.equal(r.id, 'we_1Mr5jULkdIwHu7ix1ibLTM0y');
  const post = api.calls.find((c) => c.method === 'POST'); const form = new URLSearchParams(post.body);
  assert.equal(form.get('url'), URLS.stripe); assert.deepEqual(form.getAll('enabled_events[]'), ['checkout.session.completed', 'checkout.session.async_payment_succeeded']);
  assert.match(post.headers['Idempotency-Key'], /^caidev-/); assert.equal(post.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.ok(envText(d).includes('STRIPE_WEBHOOK_SECRET=' + secret)); noSecret(out, secret, k.STRIPE_SECRET_KEY);
  data = fixture('model-stripe-endpoints-list', {URL: URLS.stripe}).data;
  ({r} = await step('stripe-webhook', {url: URLS.stripe}, {env: baseEnv(k), f: api.f, dir: project()}));
  assert.equal(r.status, 'already'); assert.deepEqual(r.env, []); assert.match(r.notes.join(' '), /only when an endpoint is made/);
  assert.match(A.STRIPE_LISTEN.command(3000), /^stripe listen --forward-to localhost:3000\/webhooks\/stripe$/);
});

test('live keys and non-sandbox settings are refused before any call', {skip: NO_FIX}, async () => {
  const k = keys();
  const api = fakeApi([]);
  const cases = [
    ['stripe-webhook', {STRIPE_SECRET_KEY: fk('sk', 'live', rnd())}, /LIVE|not a test key/],
    ['stripe-webhook', {STRIPE_SECRET_KEY: fk('pk', 'test', rnd())}, /not a test key/],
    ['paddle-webhook', {PADDLE_API_KEY: fk('pdl', 'live', 'apikey', rnd())}, /LIVE|not a sandbox key/],
    ['paypal-webhook', {PAYPAL_ENV: 'live'}, /PAYPAL_ENV must be sandbox/],
    ['polar-webhook', {POLAR_SERVER: 'production'}, /POLAR_SERVER must be sandbox/],
    ['polar-products', {POLAR_SERVER: 'production'}, /POLAR_SERVER must be sandbox/],
  ];
  for (const [kind, over, re] of cases) {
    const {err, out} = await step(kind, {}, {env: {...baseEnv(k), ...over}, f: api.f, dir: project()});
    assert.match(err.message, re, kind); for (const v of Object.values(over)) if (v.length > 12) noSecret(out, v);
  }
  const {err} = await step('stripe-webhook', {}, {env: {APP_NAME: 'P', PUBLIC_URL: 'https://shop.example.com'}, f: api.f, dir: project()});
  assert.match(err.message, /STRIPE_SECRET_KEY is not in \.env yet/);
  assert.equal(api.calls.length, 0);
});

test('the webhook address: https and reachable from the internet, else a plain message and no call', {skip: NO_FIX}, async () => {
  const k = keys(), api = fakeApi([]);
  for (const [pub, re] of [[undefined, /PUBLIC_URL is not in \.env/], ['http://shop.example.com', /need an https address/], ['https://localhost:3000', /this computer or a private network/], ['https://127.0.0.1', /private network/],
    ['https://192.168.0.10', /private network/], ['https://10.1.2.3', /private network/], ['https://[::1]:8443', /private network/], ['https://shop.local', /private network/], ['https://user:pw@shop.example.com', /user name or password/]]) {
    const env = {...k, APP_NAME: 'P', ...(pub ? {PUBLIC_URL: pub} : {})};
    const {err} = await step('stripe-webhook', {}, {env, f: api.f, dir: project()});
    assert.match(err.message, re, String(pub));
  }
  const {err} = await step('stripe-webhook', {}, {env: {...k, APP_NAME: 'P'}, f: api.f, dir: project()});
  assert.match(err.message, /stripe listen --forward-to localhost:3000\/webhooks\/stripe/);
  assert.equal(api.calls.length, 0);
  assert.equal(A.webhookUrl({PUBLIC_URL: 'https://shop.example.com/'}, 'polar'), 'https://shop.example.com/webhooks/polar');
});

test('an API error says the provider code and message, never the key, even when the API echoes it', {skip: NO_FIX}, async () => {
  const k = keys();
  const api = fakeApi([['GET', /webhook_endpoints/, () => [401, {error: {type: 'invalid_request_error', message: `Invalid API Key provided: ${k.STRIPE_SECRET_KEY}`}}]]]);
  const {err, out} = await step('stripe-webhook', {}, {env: baseEnv(k), f: api.f, dir: project()});
  assert.match(err.message, /Stripe webhook list: HTTP 401 invalid_request_error: Invalid API Key provided/); assert.match(err.message, /Check a test secret key/);
  noSecret(out, k.STRIPE_SECRET_KEY);
  const api2 = fakeApi([['GET', /notification-settings/, () => [403, {error: {type: 'request_error', code: 'forbidden', detail: `key ${k.PADDLE_API_KEY} lacks notification_setting.read`}}]]]);
  const r2 = await step('paddle-webhook', {}, {env: baseEnv(k), f: api2.f, dir: project()});
  assert.match(r2.err.message, /HTTP 403 forbidden/); noSecret(r2.out, k.PADDLE_API_KEY);
});

test('Polar products from lib/plans.mjs: the same name and price is kept, a new one is made (USD cents, one-time or monthly), a different price is not touched', {skip: NO_FIX}, async () => {
  const k = keys(), d = project();
  let existing = {'P Starter': 900};
  const posted = [];
  const api = fakeApi([
    ['GET', /^https:\/\/sandbox-api\.polar\.sh\/v1\/products\/\?query=/, ({url}) => { const q = new URL(url).searchParams.get('query'); return [200, q in existing ? fixture('model-polar-products-list', {NAME: q, AMOUNT: existing[q]}) : {items: [], pagination: {total_count: 0, max_page: 1}}]; }],
    ['POST', 'https://sandbox-api.polar.sh/v1/products/', ({init}) => { const b = JSON.parse(init.body); posted.push(b); return [201, fixture('model-polar-product-create', {ID: 'prod-' + posted.length, NAME: b.name})]; }],
  ]);
  let {r, out} = await step('polar-products', {}, {env: baseEnv(k), f: api.f, dir: d});
  assert.equal(r.status, 'created'); assert.deepEqual(r.rows.map((x) => [x.plan, x.status]), [['starter', 'already'], ['pro', 'created']]);
  assert.deepEqual(posted[0], {name: 'P Pro', description: '매일 쓰는 분', prices: [{amount_type: 'fixed', price_amount: 2500, price_currency: 'usd'}]});
  const e = envText(d);
  assert.match(e, /^POLAR_PRODUCT_ID_STARTER=1c2d3e4f-5061-7283-94a5-b6c7d8e9f001$/m); assert.match(e, /^POLAR_PRODUCT_ID_PRO=prod-1$/m); assert.match(e, /^POLAR_PRODUCT_ID=1c2d3e4f-5061-7283-94a5-b6c7d8e9f001$/m);
  noSecret(out, k.POLAR_ACCESS_TOKEN);
  existing = {'P Starter': 500};
  ({r} = await step('polar-products', {interval: 'month', plans: 'starter,pro'}, {env: baseEnv(k), f: api.f, dir: project()}));
  assert.equal(r.status, 'partial'); assert.equal(r.rows[0].status, 'different'); assert.ok(!r.env.some((x) => x.name === 'POLAR_PRODUCT_ID_STARTER' || x.name === 'POLAR_PRODUCT_ID'));
  assert.equal(posted[1].recurring_interval, 'month');
  ({r} = await step('polar-products', {plans: 'pro'}, {env: baseEnv(k), f: api.f, dir: project(), dry: true}));
  assert.equal(r.status, 'dry'); assert.equal(r.rows[0].would.url, 'https://sandbox-api.polar.sh/v1/products/'); assert.equal(posted.length, 2);
  await assert.rejects(A.runApiStep('polar-products', {plans: 'enterprise'}, {env: baseEnv(k), fetch: api.f, dir: project()}), /No plan "enterprise"/);
  await assert.rejects(A.runApiStep('polar-products', {interval: 'weekly'}, {env: baseEnv(k), fetch: api.f, dir: project()}), /--interval once\|month\|year/);
});

test('Paddle products: product then price (amount as a string in cents, USD, billing cycle for monthly); a matching price is kept', {skip: NO_FIX}, async () => {
  const k = keys(), d = project();
  let list = {data: [], meta: {}};
  const posts = [];
  const api = fakeApi([
    ['GET', 'https://sandbox-api.paddle.com/products?include=prices&status=active&per_page=200', () => [200, list]],
    ['POST', 'https://sandbox-api.paddle.com/products', ({init}) => { const b = JSON.parse(init.body); posts.push(['product', b]); return [201, fixture('model-paddle-product-create', {ID: 'pro_' + posts.length, NAME: b.name})]; }],
    ['POST', 'https://sandbox-api.paddle.com/prices', ({init}) => { const b = JSON.parse(init.body); posts.push(['price', b]); return [201, fixture('model-paddle-price-create', {ID: 'pri_' + posts.length, PRODUCT: b.product_id, AMOUNT: b.unit_price.amount})]; }],
  ]);
  let {r} = await step('paddle-products', {interval: 'month'}, {env: baseEnv(k), f: api.f, dir: d});
  assert.equal(r.status, 'created');
  assert.deepEqual(posts[0], ['product', {name: 'P Starter', tax_category: 'standard', description: '혼자 시작할 때'}]);
  assert.deepEqual(posts[1][1].unit_price, {amount: '900', currency_code: 'USD'}); assert.deepEqual(posts[1][1].billing_cycle, {interval: 'month', frequency: 1}); assert.equal(posts[1][1].product_id, 'pro_1');
  const e = envText(d); assert.match(e, /^PADDLE_PRICE_ID_STARTER=pri_2$/m); assert.match(e, /^PADDLE_PRICE_ID_PRO=pri_4$/m); assert.match(e, /^PADDLE_PRICE_ID=pri_2$/m);
  list = fixture('model-paddle-products-list', {NAME: 'P Starter', AMOUNT: '900'});
  const n = posts.length;
  ({r} = await step('paddle-products', {plans: 'starter'}, {env: baseEnv(k), f: api.f, dir: project()}));
  assert.equal(r.status, 'already'); assert.equal(posts.length, n); assert.equal(r.rows[0].id, 'pri_01gsz8x8sawmvhz1pv30nge1ke');
  ({r} = await step('paddle-products', {plans: 'starter', interval: 'month'}, {env: baseEnv(k), f: api.f, dir: project()}));
  assert.deepEqual(posts.slice(n).map((p) => p[0]), ['price'], 'the product is there: only a monthly price is added');
  await assert.rejects(A.runApiStep('paddle-products', {'tax-category': 'food'}, {env: baseEnv(k), fetch: api.f, dir: project()}), /--tax-category/);
});

test('plans: the exact dev-step command, .env names (no values), and Toss / PortOne / Stripe products pointed elsewhere', {skip: NO_FIX}, async () => {
  const k = keys();
  const d = project(Object.entries(k).map(([a, b]) => `${a}=${b}`).join('\n') + '\n');
  const p = A.planWebhook(d, 'stripe');
  assert.deepEqual(p.commands, [['dev-step', 'stripe-webhook', '--url', 'https://shop.example.com/webhooks/stripe']]);
  assert.match(p.lines.join(' '), /STRIPE_WEBHOOK_SECRET/); assert.ok(!JSON.stringify(p).includes(k.STRIPE_SECRET_KEY));
  const q = await A.planProducts(d, 'paddle', {interval: 'month', plans: 'pro'});
  assert.deepEqual(q.commands, [['dev-step', 'paddle-products', '--interval', 'month', '--plans', 'pro', '--tax-category', 'standard']]);
  assert.match(q.lines[0], /P Pro \$25\.00 every month/);
  const q2 = await A.planProducts(d, 'polar');
  assert.deepEqual(q2.commands, [['dev-step', 'polar-products', '--interval', 'once']]);
  assert.throws(() => A.planWebhook(d, 'toss'), (e) => e.fact && e.fact.console === 'https://developers.tosspayments.com/my/webhooks');
  assert.throws(() => A.planWebhook(d, 'portone'), (e) => e.fact && /2024-04-25/.test(e.message));
  await assert.rejects(A.planProducts(d, 'stripe'), /needs no product/);
  assert.throws(() => A.planWebhook(project(), 'paypal'), /PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET are not in \.env yet/);
  assert.ok(fs.readFileSync(path.join(d, '.gitignore'), 'utf8').includes('.connect-ai-dev/'));
});
