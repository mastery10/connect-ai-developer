// Offline smoke test: sign up, buy with the mock provider, the webhook rules (signature, amount, duplicate, live key),
// Paddle / Toss / PayPal webhooks against fake APIs, and file uploads (owner only, type by first bytes, size limit).
// No network: Stripe is checked with a fake fetch and a self-signed webhook.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startServer} from '../server.mjs';
import {signStripe, signMock, signPaddle} from '../lib/webhooks.mjs';
import {guardTestMode} from '../lib/env.mjs';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-smoke-'));
const fakeFetch = async (url) => ({ok: true, status: 200, text: async () => JSON.stringify(String(url).includes('stripe.com') ? {id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1'} : {})});
const env = {DB: 'json', PAYMENTS: 'mock,stripe', CURRENCY: 'KRW', MOCK_WEBHOOK_SECRET: 'local-secret', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test_x', APP_NAME: 'Smoke'};
const s = await startServer({dir: DIR, dataDir: tmp, env, port: 0, fetch: fakeFetch, log: () => {}});
const jar = new Map();
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
const go = async (p, {method = 'GET', form, headers = {}, raw} = {}) => {
  const r = await fetch(s.url + p, {method, redirect: 'manual', headers: {cookie: cookieHeader(), ...(form ? {'content-type': 'application/x-www-form-urlencoded'} : {}), ...headers}, body: form ? new URLSearchParams(form).toString() : raw});
  for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  const loc = r.headers.get('location');
  return {status: r.status, loc: loc && loc.startsWith(s.url) ? loc.slice(s.url.length) : loc, text: await r.text()};
};
let n = 0; const ok = (name) => { n++; console.log('  ok  ' + name); };
try {
  assert.equal((await go('/health')).status, 200); ok('health');
  let r = await go('/signup', {method: 'POST', form: {email: 'a@example.com', password: 'correct horse battery'}});
  assert.match(r.loc, /^\/signup\?e=/); ok('sign-up form without its token refused');
  r = await go('/signup?next=//evil.example');
  assert.ok(!r.text.includes('evil.example')); const pre = /name="pre" value="([^"]+)"/.exec(r.text)[1];
  r = await go('/signup?next=//evil.example', {method: 'POST', form: {pre, email: 'a@example.com', password: 'correct horse battery'}});
  assert.equal(r.loc, '/dashboard'); assert.ok(jar.get('sid')); ok('sign up + session cookie, no redirect to another site');
  r = await go('/pricing'); const csrf = /name="csrf" value="([^"]+)"/.exec(r.text)[1]; assert.match(r.text, /9,900원/); ok('pricing from the server');
  r = await go('/checkout', {method: 'POST', form: {plan: 'starter', provider: 'mock'}}); assert.equal(r.status, 403); ok('checkout without CSRF refused');
  r = await go('/checkout', {method: 'POST', form: {plan: 'starter', provider: 'mock', csrf, amount: '1'}}); assert.match(r.loc, /^\/mock-pay\/ord_/);
  const id = r.loc.split('/')[2];
  r = await go(r.loc, {method: 'POST', form: {csrf, do: 'pay'}}); assert.equal(r.loc, '/dashboard');
  let o = await s.store.get('orders', id); assert.equal(o.status, 'paid'); assert.equal(o.amount, 9900); ok('mock checkout paid, client amount ignored');
  r = await go('/dashboard'); assert.match(r.text, /결제 완료/); ok('dashboard shows the order');

  // webhook: forged, wrong amount, duplicate
  r = await go('/checkout', {method: 'POST', form: {plan: 'pro', provider: 'mock', csrf}}); const id2 = r.loc.split('/')[2];
  let ev = JSON.stringify({id: 'evt_1', order_id: id2, status: 'paid', amount: 1, currency: 'KRW'});
  r = await go('/webhooks/mock', {method: 'POST', raw: ev, headers: {'x-mock-signature': 't=1,v1=00'}}); assert.equal(r.status, 400); ok('forged signature refused');
  r = await go('/webhooks/mock', {method: 'POST', raw: ev, headers: {'x-mock-signature': signMock(ev, 'local-secret')}}); assert.equal(r.status, 200);
  o = await s.store.get('orders', id2); assert.equal(o.status, 'amount_mismatch'); ok('wrong amount never marked paid');
  r = await go('/webhooks/mock', {method: 'POST', raw: ev, headers: {'x-mock-signature': signMock(ev, 'local-secret')}}); assert.equal(r.text, 'duplicate'); ok('same event twice is ignored');

  // Stripe path with a fake API and a self-signed event
  r = await go('/checkout', {method: 'POST', form: {plan: 'starter', provider: 'stripe', csrf}}); assert.match(r.loc, /checkout\.stripe\.com/);
  const orders = await s.store.find('orders', 'provider', 'stripe'); const so = orders[0];
  ev = JSON.stringify({id: 'evt_s1', type: 'checkout.session.completed', livemode: false, data: {object: {client_reference_id: so.id, payment_status: 'paid', amount_total: 9900, currency: 'krw'}}});
  r = await go('/webhooks/stripe', {method: 'POST', raw: ev, headers: {'stripe-signature': signStripe(ev, 'whsec_test_x')}}); assert.equal(r.status, 200);
  assert.equal((await s.store.get('orders', so.id)).status, 'paid'); ok('stripe webhook (test mode) marks paid');
  const ev2 = JSON.stringify({id: 'evt_s2', type: 'checkout.session.completed', livemode: true, data: {object: {client_reference_id: so.id + 'x', payment_status: 'paid', amount_total: 9900, currency: 'krw'}}});
  r = await go('/webhooks/stripe', {method: 'POST', raw: ev2, headers: {'stripe-signature': signStripe(ev2, 'whsec_test_x', 1000)}}); assert.equal(r.status, 400); ok('old timestamp refused');

  r = await go('/checkout', {method: 'POST', form: {plan: 'starter', provider: 'mock', csrf}, headers: {origin: 'https://evil.example'}}); assert.equal(r.status, 403); ok('cross-site POST refused');
  r = await go(`/pay/return/mock?order=${so.id}`); assert.equal((await s.store.get('orders', so.id)).status, 'paid');
  r = await go(`/mock-pay/${so.id}`); assert.equal(r.status, 404); ok('an order is only handled by its own provider');
  assert.throws(() => guardTestMode({STRIPE_SECRET_KEY: 'sk_live_abc'}, ['stripe']), /LIVE/); assert.throws(() => guardTestMode({PAYPAL_ENV: 'live'}, ['paypal']), /sandbox/); assert.throws(() => guardTestMode({STRIPE_SECRET_KEY: 'unknown-format'}, ['stripe']), /not a test key/); ok('live keys stop the server');

  // no Toss test key yet: on this computer the service still opens with mock, says why, and shows where Toss will appear
  const t2 = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-wait-'));
  const s2 = await startServer({dir: DIR, dataDir: t2, env: {DB: 'json', PAYMENTS: 'toss', APP_NAME: 'Wait'}, port: 0, log: () => {}});
  try {
    assert.deepEqual(s2.providers, ['mock']); assert.equal(s2.waiting[0].id, 'toss'); assert.match(s2.notes[0], /TOSS_CLIENT_KEY, TOSS_SECRET_KEY/);
    const pr = await (await fetch(s2.url + '/pricing')).text(); assert.match(pr, /테스트 키를 넣으면/);
  } finally { await s2.close(); fs.rmSync(t2, {recursive: true, force: true}); }
  await assert.rejects(startServer({dir: DIR, dataDir: os.tmpdir(), env: {DB: 'json', PAYMENTS: 'toss', K_SERVICE: 'x'}, port: 0, log: () => {}}), /toss needs TOSS_CLIENT_KEY/);
  ok('no test key yet: opens with mock and says why; deployed, it stops');

  // DB=sqlite: real SQLite on Node 22.13+, a file store with a clear note on older Node (deployed: stops)
  const t3 = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-sql-'));
  try {
    const {openStore, hasSqlite} = await import('../lib/store.mjs');
    if (await hasSqlite()) {
      fs.mkdirSync(path.join(t3, 'data')); fs.writeFileSync(path.join(t3, 'data', 'db.json'), JSON.stringify({users: {u1: {id: 'u1', email: 'a@example.com'}}}));
      const st = await openStore('sqlite', {dir: t3}); assert.equal(st.kind, 'sqlite'); assert.equal((await st.get('users', 'u1')).email, 'a@example.com');
    } else {
      const st = await openStore('sqlite', {dir: t3}); assert.equal(st.kind, 'json'); assert.match(st.note, /Node 22\.13/);
      await assert.rejects(openStore('sqlite', {dir: t3, strict: true}), /22\.13/);
    }
  } finally { fs.rmSync(t3, {recursive: true, force: true}); }
  ok('DB=sqlite works on every Node: SQLite when built in, else a file and a note');

  // file uploads: owner only, type from the first bytes, size limit, CSRF
  const part = (fields, file) => {
    const b = 'xBOUNDARYx'; const chunks = [];
    for (const [k, v] of Object.entries(fields)) chunks.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    if (file) chunks.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`), file.bytes, Buffer.from('\r\n'));
    chunks.push(Buffer.from(`--${b}--\r\n`));
    return {raw: Buffer.concat(chunks), headers: {'content-type': `multipart/form-data; boundary=${b}`}};
  };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake image body')]);
  r = await go('/files', {method: 'POST', ...part({csrf}, {name: '영수증.png', type: 'image/png', bytes: png})}); assert.equal(r.loc, '/dashboard');
  const fl = await s.store.find('files', 'type', 'image/png'); assert.equal(fl.length, 1); assert.match(fl[0].key, /^uploads\/u_[\w-]+\/f_[\w-]+\.png$/);
  r = await go('/dashboard'); assert.match(r.text, /영수증\.png/);
  let dl = await fetch(s.url + '/files/' + fl[0].id, {headers: {cookie: cookieHeader()}}); assert.equal(dl.status, 200); assert.match(dl.headers.get('content-disposition'), /^attachment/);
  assert.ok(Buffer.from(await dl.arrayBuffer()).equals(png)); ok('upload a file, only its owner downloads it, always as a download');
  dl = await fetch(s.url + '/files/' + fl[0].id); assert.equal(dl.status, 404); ok('someone else (not logged in) gets 404');
  r = await go('/files', {method: 'POST', ...part({csrf: 'nope'}, {name: 'a.png', type: 'image/png', bytes: png})}); assert.equal(r.status, 403);
  r = await go('/files', {method: 'POST', ...part({csrf}, {name: 'run.png', type: 'image/png', bytes: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00])})}); assert.equal(r.status, 415);
  r = await go('/files', {method: 'POST', ...part({csrf}, {name: 'big.txt', type: 'text/plain', bytes: Buffer.alloc(5 * 1024 * 1024 + 10, 97)})}); assert.equal(r.status, 413);
  ok('upload without the token, a renamed program, a file over 5 MB: refused');
  r = await go('/files/' + fl[0].id + '/delete', {method: 'POST', form: {csrf}}); assert.equal(r.loc, '/dashboard'); assert.equal(await s.store.get('files', fl[0].id), null); ok('delete a file');

  // Paddle, Toss and PayPal webhooks, against fake provider APIs (no network)
  const calls = [];
  const fake2 = async (url, init = {}) => {
    const u = String(url); calls.push([init.method || 'GET', u]);
    const J = (o, status = 200) => ({ok: status < 400, status, text: async () => JSON.stringify(o)});
    if (u.endsWith('/transactions')) return J({data: {id: 'txn_1', checkout: {url: 'https://sandbox-checkout.example/?_ptxn=txn_1'}}});
    if (u.includes('/v1/payments/pk_done')) return J({paymentKey: 'pk_done', orderId: 'ord_toss1', status: 'DONE', totalAmount: 9900, currency: 'KRW'});
    if (u.includes('/v1/payments/pk_wait')) return J({paymentKey: 'pk_wait', orderId: 'ord_toss2', status: 'WAITING_FOR_DEPOSIT', totalAmount: 9900, currency: 'KRW'});
    if (u.endsWith('/v1/oauth2/token')) return J({access_token: 'tok'});
    if (u.endsWith('/v1/notifications/verify-webhook-signature')) return J({verification_status: JSON.parse(init.body).transmission_sig === 'good' ? 'SUCCESS' : 'FAILURE'});
    return J({}, 404);
  };
  const t4 = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-pay-'));
  const env4 = {DB: 'json', PAYMENTS: 'paddle,toss,paypal', PADDLE_API_KEY: ['pdl', 'sdbx', 'apikey', 'x'].join('_'), PADDLE_WEBHOOK_SECRET: 'pdl_ntfset_x', PADDLE_PRICE_ID: 'pri_x', TOSS_CLIENT_KEY: ['test', 'ck', 'x'].join('_'), TOSS_SECRET_KEY: ['test', 'sk', 'x'].join('_'), PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 'sec', PAYPAL_WEBHOOK_ID: 'WH-1'};
  const s4 = await startServer({dir: DIR, dataDir: t4, env: env4, port: 0, fetch: fake2, log: () => {}});
  try {
    const put = (id, o) => s4.store.put('orders', id, {id, user: 'u', plan: 'starter', planName: 'Starter', status: 'pending', created: new Date().toISOString(), ...o});
    const {createCheckout} = (await import('../lib/payments/index.mjs')).PROVIDERS.paddle;
    const c = await createCheckout.call((await import('../lib/payments/index.mjs')).PROVIDERS.paddle, {id: 'ord_p1', plan: 'starter'}, {env: env4, fetch: fake2});
    assert.equal(c.ref, 'txn_1'); assert.match(c.url, /_ptxn=txn_1/);
    await put('ord_p1', {amount: 9, currency: 'USD', provider: 'paddle', providerRef: 'txn_1'});
    const pe = JSON.stringify({event_id: 'evt_p1', event_type: 'transaction.completed', data: {id: 'txn_1', status: 'completed', currency_code: 'USD', custom_data: {order_id: 'ord_p1'}, details: {totals: {subtotal: '900', total: '990'}}}});
    assert.equal((await s4.webhook('paddle', pe, {'paddle-signature': 'ts=1;h1=00'}))[0], 400);
    assert.equal((await s4.webhook('paddle', pe, {'paddle-signature': signPaddle(pe, 'pdl_ntfset_x', Math.floor(Date.now() / 1000) - 60)}))[0], 400);
    assert.equal((await s4.webhook('paddle', pe, {'paddle-signature': signPaddle(pe, 'pdl_ntfset_x')}))[0], 200);
    assert.equal((await s4.store.get('orders', 'ord_p1')).status, 'paid'); ok('Paddle: checkout link, signature (forged and 60 s old refused), paid on the subtotal');
    await put('ord_toss1', {amount: 9900, currency: 'KRW', provider: 'toss'}); await put('ord_toss2', {amount: 9900, currency: 'KRW', provider: 'toss'});
    // the body says DONE and a huge amount: we do not believe the body, we ask Toss
    await s4.webhook('toss', JSON.stringify({eventType: 'PAYMENT_STATUS_CHANGED', data: {paymentKey: 'pk_done', orderId: 'ord_toss1', status: 'DONE', totalAmount: 1}}), {});
    await s4.webhook('toss', JSON.stringify({eventType: 'PAYMENT_STATUS_CHANGED', data: {paymentKey: 'pk_wait', orderId: 'ord_toss2', status: 'DONE', totalAmount: 9900}}), {});
    assert.equal((await s4.store.get('orders', 'ord_toss1')).status, 'paid'); assert.equal((await s4.store.get('orders', 'ord_toss2')).status, 'pending');
    assert.ok(calls.some(([m, u]) => m === 'GET' && u === 'https://api.tosspayments.com/v1/payments/pk_done')); ok('Toss webhook: the payment is looked up with the Toss API, the body is only a hint');
    await put('ord_pp1', {amount: 9, currency: 'USD', provider: 'paypal'});
    const ppe = JSON.stringify({id: 'WH-EVT-1', event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: {id: 'CAP1', status: 'COMPLETED', custom_id: 'ord_pp1', amount: {value: '9.00', currency_code: 'USD'}}});
    const hdr = (sig) => ({'paypal-auth-algo': 'SHA256withRSA', 'paypal-cert-url': 'https://api-m.sandbox.paypal.com/cert', 'paypal-transmission-id': 't1', 'paypal-transmission-sig': sig, 'paypal-transmission-time': new Date().toISOString()});
    assert.equal((await s4.webhook('paypal', ppe, hdr('bad')))[0], 400);
    assert.equal((await s4.webhook('paypal', ppe, hdr('good')))[0], 200);
    assert.equal((await s4.store.get('orders', 'ord_pp1')).status, 'paid'); ok('PayPal webhook: PayPal verifies its own signature, then the capture amount must match');
    assert.throws(() => guardTestMode({PADDLE_API_KEY: ['pdl', 'live', 'apikey', 'x'].join('_')}, ['paddle']), /LIVE|sandbox/); ok('a live Paddle key stops the server');
  } finally { await s4.close(); fs.rmSync(t4, {recursive: true, force: true}); }
  console.log(`\n${n} passed`);
} finally { await s.close(); fs.rmSync(tmp, {recursive: true, force: true}); }
