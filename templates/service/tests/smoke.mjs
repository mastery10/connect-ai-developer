// Offline smoke test: sign up, buy with the mock provider, the webhook rules (signature, amount, duplicate, live key),
// Paddle / Toss / PayPal webhooks against fake APIs, file uploads (owner only, type by first bytes, size limit),
// social login (Kakao, Naver, Google) against fake provider APIs, refunds (request, admin, every provider's sandbox call)
// and the legal pages with the business footer.
// No network: Stripe is checked with a fake fetch and a self-signed webhook.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import http from 'node:http';
import {startServer} from '../server.mjs';
import {signStripe, signMock, signPaddle, signStandard} from '../lib/webhooks.mjs';
import {guardTestMode} from '../lib/env.mjs';
import {redirectUris} from '../lib/oauth.mjs';
import {checkPassword} from '../lib/auth.mjs';
import {PROVIDERS} from '../lib/payments/index.mjs';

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

  // ---- social login, refunds, legal pages (v0.4) ----
  const fk = (...p) => p.join('_'); // key-like values are built at runtime, never written out whole
  // a browser of its own: its own cookies (a cookie set to Max-Age=0 is dropped)
  const client = (base) => {
    const jar = new Map();
    const go = async (p, {method = 'GET', form, headers = {}} = {}) => {
      const r = await fetch(base + p, {method, redirect: 'manual', headers: {cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(form ? {'content-type': 'application/x-www-form-urlencoded'} : {}), ...headers}, body: form ? new URLSearchParams(form).toString() : undefined});
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (!v || /Max-Age=0/.test(c)) jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), v); }
      const loc = r.headers.get('location');
      return {status: r.status, loc: loc && loc.startsWith(base) ? loc.slice(base.length) : loc, text: await r.text()};
    };
    const csrfOf = (html) => (/name="csrf" value="([^"]+)"/.exec(html) || [])[1];
    const signUp = async (email) => { const pg = await go('/signup'); const pre = /name="pre" value="([^"]+)"/.exec(pg.text)[1]; return go('/signup', {method: 'POST', form: {pre, email, password: 'correct horse battery'}}); };
    return {go, jar, csrfOf, signUp};
  };
  const who = {kakao: {id: 1001, kakao_account: {email: 'kim@example.com', is_email_verified: true, is_email_valid: true}}, naver: {resultcode: '00', message: 'success', response: {id: 'nv-1', email: 'lee@example.com'}}, google: {sub: 'g-lee', email: 'lee@example.com', email_verified: true}};
  const calls5 = [];
  const fake5 = async (url, init = {}) => {
    const u = String(url); calls5.push({method: init.method || 'GET', url: u, headers: init.headers || {}, body: init.body ? String(init.body) : ''});
    const J = (o, status = 200) => ({ok: status < 400, status, text: async () => JSON.stringify(o)});
    if (u === 'https://kauth.kakao.com/oauth/token') return J({access_token: 'kat'});
    if (u === 'https://kapi.kakao.com/v2/user/me') return J(who.kakao);
    if (u === 'https://nid.naver.com/oauth2.0/token') return J({access_token: 'nat'});
    if (u === 'https://openapi.naver.com/v1/nid/me') return J(who.naver);
    if (u === 'https://oauth2.googleapis.com/token') return J({access_token: 'gat'});
    if (u === 'https://openidconnect.googleapis.com/v1/userinfo') return J(who.google);
    if (u === 'https://api.tosspayments.com/v1/payments/pk_fail/cancel') return J({code: 'NOT_CANCELABLE_PAYMENT', message: '취소할 수 없는 결제예요'}, 400);
    if (u.startsWith('https://api.tosspayments.com/v1/payments/') && u.endsWith('/cancel')) { const b = JSON.parse(init.body); return J({paymentKey: 'pk_r1', status: b.cancelAmount ? 'PARTIAL_CANCELED' : 'CANCELED', cancels: [{transactionKey: 'tx_1', cancelAmount: b.cancelAmount || 9900}]}); }
    if (u === 'https://api-m.sandbox.paypal.com/v1/oauth2/token') return J({access_token: 'ppt'});
    if (u === 'https://api-m.sandbox.paypal.com/v2/payments/captures/CAP9/refund') return J({id: 'RF1', status: 'COMPLETED', amount: {value: '9.00', currency_code: 'USD'}});
    if (u === 'https://api.stripe.com/v1/refunds') return J({id: 're_1', status: 'succeeded', amount: Number(new URLSearchParams(init.body).get('amount') || 9900)});
    if (u === 'https://sandbox-api.polar.sh/v1/refunds/') return J({id: 'polar_rf_1', status: 'pending', amount: JSON.parse(init.body).amount});
    if (u === 'https://sandbox-api.paddle.com/adjustments') return J({data: {id: 'adj_1', status: 'pending_approval'}});
    return J({}, 404);
  };
  const t5 = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-v04-'));
  const env5 = {DB: 'json', PAYMENTS: 'mock', MOCK_WEBHOOK_SECRET: 'local-secret', APP_NAME: 'V04', ADMIN_EMAILS: ' Boss@Example.com ,',
    KAKAO_CLIENT_ID: 'kakao-rest-key', KAKAO_CLIENT_SECRET: fk('kakao', 'secret'), NAVER_CLIENT_ID: 'naver-id', NAVER_CLIENT_SECRET: fk('naver', 'secret'), GOOGLE_CLIENT_ID: 'google-id.apps', GOOGLE_CLIENT_SECRET: fk('google', 'secret'),
    TOSS_CLIENT_KEY: fk('test', 'ck', 'x'), TOSS_SECRET_KEY: fk('test', 'sk', 'x'), PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 'sec', STRIPE_SECRET_KEY: fk('sk', 'test', 'x'), POLAR_ACCESS_TOKEN: 'polar-token', PADDLE_API_KEY: fk('pdl', 'sdbx', 'apikey', 'x')};
  const s5 = await startServer({dir: DIR, dataDir: t5, env: env5, port: 0, fetch: fake5, log: () => {}});
  try {
    const cb = (id) => `${s5.url}/auth/${id}/callback`;
    const A = client(s5.url);
    r = await A.go('/login');
    for (const t of ['카카오로 계속하기', '네이버로 계속하기', 'Google로 계속하기']) assert.ok(r.text.includes(t), t);
    ok('login page shows the Kakao, Naver and Google buttons (keys in .env)');
    // start: to the provider with a state, the redirect_uri from this server's own address, the state in an HttpOnly cookie
    r = await A.go('/auth/kakao/start?next=/pricing');
    let au = new URL(r.loc);
    assert.equal(r.status, 303); assert.equal(au.origin + au.pathname, 'https://kauth.kakao.com/oauth/authorize');
    assert.equal(au.searchParams.get('client_id'), 'kakao-rest-key'); assert.equal(au.searchParams.get('redirect_uri'), cb('kakao')); assert.equal(au.searchParams.get('response_type'), 'code');
    assert.ok(au.searchParams.get('state').length >= 30); assert.equal(A.jar.get('oa_state'), au.searchParams.get('state'));
    const hostTry = await new Promise((ok2) => http.get({host: '127.0.0.1', port: new URL(s5.url).port, path: '/auth/kakao/start', headers: {Host: 'evil.example'}}, (x) => { x.resume(); ok2(x.headers.location); }));
    assert.ok(!hostTry.includes('evil.example') && hostTry.includes(encodeURIComponent(cb('kakao'))));
    assert.equal(redirectUris({PUBLIC_URL: 'https://shop.example/'}, 'http://127.0.0.1:3000').google, 'https://shop.example/auth/google/callback');
    ok('kakao start: state + redirect_uri from PUBLIC_URL or this address, never the request Host');
    r = await A.go('/auth/kakao/callback?code=c1&state=wrong'); assert.equal(r.status, 400); assert.ok(!A.jar.get('sid'));
    r = await A.go('/auth/kakao/start?next=/pricing'); const st2 = new URL(r.loc).searchParams.get('state');
    r = await client(s5.url).go(`/auth/kakao/callback?code=c1&state=${st2}`); assert.equal(r.status, 400);
    r = await A.go(`/auth/kakao/callback?code=c1`); assert.equal(r.status, 400);
    ok('wrong state, no state, or a browser without the state cookie: refused');
    r = await A.go('/auth/kakao/start?next=/pricing'); const st3 = new URL(r.loc).searchParams.get('state');
    r = await A.go(`/auth/kakao/callback?code=c1&state=${st3}`); assert.equal(r.status, 303); assert.equal(r.loc, '/pricing'); assert.ok(A.jar.get('sid')); assert.ok(!A.jar.get('oa_state'));
    const tokenCall = calls5.filter((c) => c.url === 'https://kauth.kakao.com/oauth/token').pop();
    const tb = new URLSearchParams(tokenCall.body); assert.equal(tb.get('client_secret'), fk('kakao', 'secret')); assert.equal(tb.get('redirect_uri'), cb('kakao')); assert.equal(tb.get('code'), 'c1');
    const kim = (await s5.store.find('users', 'email', 'kim@example.com'))[0]; assert.ok(kim && kim.password === null && kim.via === 'kakao');
    assert.equal((await s5.store.get('identities', 'kakao:1001')).user, kim.id);
    r = await A.go('/dashboard'); assert.match(r.text, /kim@example\.com/);
    ok('kakao callback: code traded on the server (client_secret_post), signed in, new account with the verified email');
    A.jar.set('oa_state', st3); r = await A.go(`/auth/kakao/callback?code=c1&state=${st3}`); assert.equal(r.status, 400); ok('a state works once');
    r = await A.go('/auth/kakao/start'); const st4 = new URL(r.loc).searchParams.get('state');
    r = await A.go(`/auth/kakao/callback?error=access_denied&state=${st4}`); assert.equal(r.status, 400); assert.match(r.text, /카카오 로그인을 취소했어요/); ok('the provider says access_denied: a plain message');
    assert.equal(checkPassword('anything at all', null), false); assert.equal(checkPassword('anything at all', undefined), false);
    { const pg = await client(s5.url).go('/login'); const pre = /name="pre" value="([^"]+)"/.exec(pg.text)[1]; const L = client(s5.url); L.jar.set('pre', pre); r = await L.go('/login', {method: 'POST', form: {pre, email: 'kim@example.com', password: 'anything at all'}}); assert.match(r.loc, /^\/login\?e=/); }
    ok('an account made by a social login has no password to sign in with');

    // a verified email that already has an account: never joined on its own
    const D = client(s5.url); r = await D.signUp('lee@example.com'); assert.equal(r.loc, '/dashboard');
    const lee = (await s5.store.find('users', 'email', 'lee@example.com'))[0];
    const E = client(s5.url);
    r = await E.go('/auth/google/start'); au = new URL(r.loc);
    assert.equal(au.origin + au.pathname, 'https://accounts.google.com/o/oauth2/v2/auth'); assert.equal(au.searchParams.get('scope'), 'openid email profile');
    assert.equal(au.searchParams.get('code_challenge_method'), 'S256'); assert.match(au.searchParams.get('code_challenge'), /^[\w-]{43}$/);
    r = await E.go(`/auth/google/callback?code=g1&state=${au.searchParams.get('state')}`);
    assert.equal(r.status, 409); assert.match(r.text, /이미 가입된 이메일이에요/); assert.ok(!E.jar.get('sid')); assert.equal(await s5.store.get('identities', 'google:g-lee'), null);
    const gt = new URLSearchParams(calls5.filter((c) => c.url === 'https://oauth2.googleapis.com/token').pop().body); assert.match(gt.get('code_verifier'), /^[\w-]{64}$/);
    ok('google: PKCE S256; a verified email of an existing account is not linked automatically');
    // the owner signs in with the password, then connects Google from 내 계정
    r = await D.go('/dashboard'); assert.match(r.text, /Google 연결하기/);
    r = await D.go('/auth/google/start?link=1'); au = new URL(r.loc);
    r = await D.go(`/auth/google/callback?code=g2&state=${au.searchParams.get('state')}`); assert.equal(r.loc, '/dashboard');
    assert.equal((await s5.store.get('identities', 'google:g-lee')).user, lee.id);
    r = await D.go('/dashboard'); assert.match(r.text, /Google 연결됨/);
    r = await E.go('/auth/google/start'); r = await E.go(`/auth/google/callback?code=g3&state=${new URL(r.loc).searchParams.get('state')}`); assert.equal(r.loc, '/dashboard');
    r = await E.go('/dashboard'); assert.match(r.text, /lee@example\.com/);
    ok('link from 내 계정, then that Google login signs in to the same account');
    r = await A.go('/auth/google/start?link=1'); r = await A.go(`/auth/google/callback?code=g4&state=${new URL(r.loc).searchParams.get('state')}`);
    assert.equal(r.status, 409); assert.match(r.text, /다른 계정에 연결돼 있어요/); assert.equal((await s5.store.get('identities', 'google:g-lee')).user, lee.id);
    r = await client(s5.url).go('/auth/google/start?link=1'); assert.equal(r.loc, '/login?next=/dashboard');
    ok('a login already linked to another account is refused; linking needs a signed-in account');
    // Naver does not say the email is verified: a new account with no email, even though that email exists here
    const N = client(s5.url);
    r = await N.go('/auth/naver/start'); au = new URL(r.loc); assert.equal(au.origin + au.pathname, 'https://nid.naver.com/oauth2.0/authorize');
    r = await N.go(`/auth/naver/callback?code=n1&state=${au.searchParams.get('state')}`); assert.equal(r.loc, '/dashboard');
    const nv = await s5.store.get('users', (await s5.store.get('identities', 'naver:nv-1')).user); assert.equal(nv.email, null); assert.notEqual(nv.id, lee.id);
    assert.equal(new URLSearchParams(calls5.filter((c) => c.url === 'https://nid.naver.com/oauth2.0/token').pop().body).get('state'), au.searchParams.get('state'));
    r = await N.go('/dashboard'); assert.match(r.text, /네이버 로그인 계정/);
    ok('naver: email not verified, so an account with no email (the provider name shows instead)');
    r = await go('/auth/kakao/start'); assert.equal(r.status, 404); r = await go('/login'); assert.ok(!r.text.includes('카카오로 계속하기'));
    ok('no login keys: no buttons and no routes');

    // refunds: the buyer asks, the admin (ADMIN_EMAILS) refunds through the provider
    const ADM = client(s5.url); await ADM.signUp('boss@example.com');
    r = await A.go('/admin'); assert.equal(r.status, 404); r = await client(s5.url).go('/admin'); assert.equal(r.status, 404);
    r = await A.go('/admin/orders/ord_x/refund', {method: 'POST', form: {csrf: A.csrfOf((await A.go('/dashboard')).text)}}); assert.equal(r.status, 404);
    ok('/admin and its refund are 404 for anyone not in ADMIN_EMAILS');
    const ac = A.csrfOf((await A.go('/pricing')).text);
    r = await A.go('/checkout', {method: 'POST', form: {plan: 'starter', provider: 'mock', csrf: ac}}); const mo = r.loc.split('/')[2];
    r = await A.go(r.loc, {method: 'POST', form: {csrf: ac, do: 'pay'}}); assert.equal((await s5.store.get('orders', mo)).status, 'paid');
    assert.equal((await s5.store.get('orders', mo)).paymentRef, 'mock_' + mo);
    r = await A.go('/dashboard'); assert.match(r.text, /환불 요청/);
    r = await A.go(`/orders/${mo}/refund-request`, {method: 'POST', form: {reason: '마음이 바뀌었어요'}}); assert.equal(r.status, 403);
    r = await A.go(`/orders/${mo}/refund-request`, {method: 'POST', form: {csrf: ac, reason: '마음이 바뀌었어요'}}); assert.equal(r.loc, '/dashboard');
    assert.equal((await s5.store.get('orders', mo)).refundState, 'requested'); r = await A.go('/dashboard'); assert.match(r.text, /환불 요청됨/);
    r = await D.go(`/orders/${mo}/refund-request`, {method: 'POST', form: {csrf: D.csrfOf((await D.go('/dashboard')).text)}}); assert.equal(r.status, 404);
    const admCsrf = ADM.csrfOf((await ADM.go('/admin')).text);
    r = await ADM.go('/admin'); assert.equal(r.status, 200); assert.match(r.text, /마음이 바뀌었어요/); assert.ok(r.text.includes(mo));
    r = await ADM.go(`/admin/orders/${mo}/refund`, {method: 'POST', form: {}}); assert.equal(r.status, 403);
    r = await ADM.go(`/admin/orders/${mo}/refund`, {method: 'POST', form: {csrf: admCsrf}}); assert.equal(r.loc, '/admin');
    let ro = await s5.store.get('orders', mo); assert.equal(ro.status, 'refunded'); assert.equal(ro.refunds[0].amountMinor, 9900); assert.equal(ro.refunds[0].status, 'refunded'); assert.ok(!ro.refundState);
    r = await A.go('/dashboard'); assert.match(r.text, /환불 완료 \(테스트\)/);
    ok('mock: the buyer asks (CSRF, own order only), the admin refunds in full, 환불 완료');
    const ev5 = JSON.stringify({id: 'evt_late', order_id: mo, status: 'paid', amount: 9900, currency: 'KRW'});
    await s5.webhook('mock', ev5, {'x-mock-signature': signMock(ev5, 'local-secret')}); assert.equal((await s5.store.get('orders', mo)).status, 'refunded');
    ok('a late paid event never undoes a refund');

    const paidOrder = (id, o) => s5.store.put('orders', id, {id, user: kim.id, plan: 'starter', planName: 'Starter', status: 'paid', paidAt: new Date().toISOString(), created: new Date().toISOString(), ...o});
    await paidOrder('ord_m2', {provider: 'mock', amount: 9900, currency: 'KRW', amountMinor: 9900, paymentRef: 'mock_ord_m2'});
    r = await ADM.go('/admin/orders/ord_m2/refund', {method: 'POST', form: {csrf: admCsrf, amount: '5,000'}}); assert.equal(r.loc, '/admin');
    assert.equal((await s5.store.get('orders', 'ord_m2')).status, 'partially_refunded');
    for (const bad of ['5000', '0', '-1', '12.5', 'abc']) { r = await ADM.go('/admin/orders/ord_m2/refund', {method: 'POST', form: {csrf: admCsrf, amount: bad}}); assert.equal(r.status, 400, bad); }
    assert.match(r.text, /4,900원까지예요/); assert.equal((await s5.store.get('orders', 'ord_m2')).refunds.length, 1);
    r = await ADM.go('/admin/orders/ord_m2/refund', {method: 'POST', form: {csrf: admCsrf, amount: '4900'}}); ro = await s5.store.get('orders', 'ord_m2');
    assert.equal(ro.status, 'refunded'); assert.deepEqual(ro.refunds.map((x) => x.amountMinor), [5000, 4900]);
    r = await ADM.go('/admin/orders/ord_m2/refund', {method: 'POST', form: {csrf: admCsrf}}); assert.equal(r.status, 400);
    ok('partial refund (부분 환불), then more than what is left is refused, then the rest');

    const at = (u) => calls5.filter((c) => c.url === u).pop();
    await paidOrder('ord_t1', {provider: 'toss', amount: 9900, currency: 'KRW', paymentRef: 'pk_r1'});
    r = await ADM.go('/admin/orders/ord_t1/refund', {method: 'POST', form: {csrf: admCsrf, amount: '1000', reason: '일부 환불'}}); assert.equal(r.loc, '/admin');
    let c5 = at('https://api.tosspayments.com/v1/payments/pk_r1/cancel'); assert.equal(c5.method, 'POST'); assert.deepEqual(JSON.parse(c5.body), {cancelReason: '일부 환불', cancelAmount: 1000});
    assert.ok(c5.headers['Idempotency-Key']); assert.equal(c5.headers.Authorization, 'Basic ' + Buffer.from(fk('test', 'sk', 'x') + ':').toString('base64'));
    assert.equal((await s5.store.get('orders', 'ord_t1')).status, 'partially_refunded');
    await paidOrder('ord_pp9', {provider: 'paypal', amount: 9, currency: 'USD', paymentRef: 'CAP9'});
    r = await ADM.go('/admin/orders/ord_pp9/refund', {method: 'POST', form: {csrf: admCsrf}}); c5 = at('https://api-m.sandbox.paypal.com/v2/payments/captures/CAP9/refund');
    assert.ok(c5 && c5.headers['PayPal-Request-Id']); assert.equal(JSON.parse(c5.body).amount, undefined); assert.equal((await s5.store.get('orders', 'ord_pp9')).status, 'refunded');
    await paidOrder('ord_st1', {provider: 'stripe', amount: 9900, currency: 'KRW', paymentRef: 'pi_1'});
    r = await ADM.go('/admin/orders/ord_st1/refund', {method: 'POST', form: {csrf: admCsrf, amount: '900'}}); c5 = at('https://api.stripe.com/v1/refunds');
    const sb = new URLSearchParams(c5.body); assert.equal(sb.get('payment_intent'), 'pi_1'); assert.equal(sb.get('amount'), '900'); assert.equal(c5.headers['Idempotency-Key'], 'ord_st1_rf1_900');
    await paidOrder('ord_po1', {provider: 'polar', amount: 9, currency: 'USD', paymentRef: 'polar_order_1'});
    r = await ADM.go('/admin/orders/ord_po1/refund', {method: 'POST', form: {csrf: admCsrf}}); c5 = at('https://sandbox-api.polar.sh/v1/refunds/');
    assert.deepEqual(JSON.parse(c5.body), {order_id: 'polar_order_1', reason: 'customer_request', amount: 900});
    ro = await s5.store.get('orders', 'ord_po1'); assert.equal(ro.refundState, 'pending'); assert.equal(ro.status, 'paid');
    await paidOrder('ord_pd1', {provider: 'paddle', amount: 9, currency: 'USD', paymentRef: 'txn_9'});
    r = await ADM.go('/admin/orders/ord_pd1/refund', {method: 'POST', form: {csrf: admCsrf}}); c5 = at('https://sandbox-api.paddle.com/adjustments');
    assert.deepEqual(JSON.parse(c5.body), {action: 'refund', transaction_id: 'txn_9', reason: 'customer request', type: 'full'}); assert.equal((await s5.store.get('orders', 'ord_pd1')).refundState, 'pending');
    await paidOrder('ord_pd2', {provider: 'paddle', amount: 9, currency: 'USD', paymentRef: 'txn_8'}); const before = calls5.length;
    r = await ADM.go('/admin/orders/ord_pd2/refund', {method: 'POST', form: {csrf: admCsrf, amount: '4.50'}}); assert.equal(calls5.length, before); assert.equal((await s5.store.get('orders', 'ord_pd2')).refundState, 'manual');
    await paidOrder('ord_ls1', {provider: 'lemonsqueezy', amount: 9, currency: 'USD'});
    r = await ADM.go('/admin/orders/ord_ls1/refund', {method: 'POST', form: {csrf: admCsrf}}); assert.equal((await s5.store.get('orders', 'ord_ls1')).refundState, 'manual');
    r = await ADM.go('/admin'); assert.match(r.text, /환불 처리 중/); assert.match(r.text, /대시보드에서 직접 환불/);
    for (const u of calls5.filter((c) => /refund|cancel|adjustments/.test(c.url)).map((c) => c.url)) assert.match(u, /^https:\/\/(api\.tosspayments\.com|api-m\.sandbox\.paypal\.com|api\.stripe\.com|sandbox-api\.polar\.sh|sandbox-api\.paddle\.com)\//);
    ok('Toss, PayPal, Stripe, Polar, Paddle: the sandbox refund call with the right ids; Paddle partial and Lemon Squeezy: 대시보드에서 직접 환불');
    await paidOrder('ord_tf', {provider: 'toss', amount: 9900, currency: 'KRW', paymentRef: 'pk_fail'});
    r = await ADM.go('/admin/orders/ord_tf/refund', {method: 'POST', form: {csrf: admCsrf}}); assert.equal(r.status, 502); assert.match(r.text, /환불이 되지 않았어요/);
    ro = await s5.store.get('orders', 'ord_tf'); assert.equal(ro.status, 'paid'); assert.equal(ro.refunds, undefined);
    await assert.rejects(PROVIDERS.stripe.refund({id: 'o', currency: 'KRW', paymentRef: 'pi_1'}, {amountMinor: 1, full: true, key: 'k'}, {env: {STRIPE_SECRET_KEY: fk('sk', 'live', 'x')}, fetch: fake5}), /test keys only/);
    ok('a provider error leaves the order as it was; a live key never refunds');
  } finally { await s5.close(); fs.rmSync(t5, {recursive: true, force: true}); }

  // legal pages: legal/*.md and business.json, blanks marked, https links only, no raw HTML, footer on every page
  const t6 = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-legal-'));
  fs.mkdirSync(path.join(t6, 'legal'));
  fs.writeFileSync(path.join(t6, 'legal', 'business.json'), JSON.stringify({fields: {company_name: {ko: '상호', en: 'Legal name', value: ''}, phone: {ko: '전화번호', en: 'Phone', value: 'Test Line 1'}}}));
  fs.writeFileSync(path.join(t6, 'legal', 'terms.ko.md'), '> 초안 틀이에요.\n<!-- owner only note -->\n# 이용약관\n근거: [전자상거래법 제10조](https://www.law.go.kr/법령/전자상거래등에서의소비자보호에관한법률/제10조)\n\n- 상호: {{company_name}}\n- 보유 기간: [[채워 주세요: 보유 기간]]\n\n[bad](javascript:alert(1)) <script>x</script> [환불정책](/refund-policy)\n');
  fs.writeFileSync(path.join(t6, 'legal', 'terms.en.md'), '# Terms of Service\n\n- Legal name: {{company_name}}\n');
  fs.writeFileSync(path.join(t6, 'legal', 'privacy.ko.md'), '# 개인정보처리방침\n\n- 처리 목적: [[채워 주세요: 처리 목적]]\n');
  const s6 = await startServer({dir: t6, dataDir: t6, env: {DB: 'json', PAYMENTS: 'mock', APP_NAME: 'Legal'}, port: 0, log: () => {}});
  try {
    assert.ok(s6.notes.some((x) => /빈칸이 3개/.test(x)));
    const G = client(s6.url);
    r = await G.go('/terms'); assert.equal(r.status, 200);
    assert.ok(r.text.includes('<mark class="blank">[채워 주세요: 보유 기간]</mark>') && r.text.includes('<mark class="blank">[채워 주세요: 상호]</mark>'));
    assert.match(r.text, /<a href="https:\/\/www\.law\.go\.kr\/[^"]+" rel="noopener noreferrer">전자상거래법 제10조<\/a>/); assert.ok(r.text.includes('<a href="/refund-policy">'));
    assert.ok(!r.text.includes('javascript:') && !r.text.includes('<script>x') && r.text.includes('&lt;script&gt;') && !r.text.includes('owner only note'));
    assert.match(r.text, /<blockquote class="note">초안 틀이에요/);
    ok('legal page: blanks marked, https and same-site links only, HTML shown as text, owner notes hidden');
    r = await G.go('/terms?lang=en'); assert.match(r.text, /<html lang="en"/); assert.ok(r.text.includes('[Fill in: Legal name]'));
    r = await G.go('/refund-policy'); assert.equal(r.status, 404);
    r = await G.go('/'); assert.ok(r.text.includes('상호 <mark class="blank">[채워 주세요: 상호]</mark>') && r.text.includes('Test Line 1'));
    assert.ok(r.text.includes('<a href="/terms">이용약관</a>') && r.text.includes('<a href="/privacy">개인정보처리방침</a>') && !r.text.includes('href="/refund-policy"'));
    ok('footer on every page: business facts (blanks as blanks), links to the pages that exist; English with ?lang=en');
    r = await go('/terms'); assert.equal(r.status, 404); r = await go('/'); assert.ok(!r.text.includes('href="/terms"'));
    ok('no legal/ folder: no pages and no links');
  } finally { await s6.close(); fs.rmSync(t6, {recursive: true, force: true}); }
  // PortOne V2: the page, the lookup after the return, amount and LIVE channel refused, the webhook, refunds (fake API)
  const pay7 = {};
  const calls7 = [];
  const fake7 = async (url, init = {}) => {
    const u = String(url); calls7.push({method: init.method || 'GET', url: u, headers: init.headers || {}, body: init.body ? String(init.body) : ''});
    const J = (o, status = 200) => ({ok: status < 400, status, text: async () => JSON.stringify(o)});
    const m = /^https:\/\/api\.portone\.io\/payments\/([^/]+)(\/cancel)?$/.exec(u);
    if (m && m[2]) { const b = JSON.parse(init.body); return J({cancellation: {status: 'SUCCEEDED', id: 'cancel-1', totalAmount: b.amount ?? b.currentCancellableAmount}}); }
    if (m && pay7[decodeURIComponent(m[1])]) return J(pay7[decodeURIComponent(m[1])]);
    return J({type: 'PAYMENT_NOT_FOUND', message: 'no payment'}, 404);
  };
  const whsec7 = crypto.randomBytes(24).toString('base64'); // PortOne's secret is base64; here without the whsec_ prefix
  const t7 = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-portone-'));
  const env7 = {DB: 'json', PAYMENTS: 'portone', APP_NAME: 'P1', PORTONE_STORE_ID: 'store-test-1', PORTONE_CHANNEL_KEY: 'channel-key-test-1', PORTONE_API_SECRET: fk('portone', 'api', 'secret'), PORTONE_WEBHOOK_SECRET: whsec7, PORTONE_TEST: '1'};
  const s7 = await startServer({dir: DIR, dataDir: t7, env: env7, port: 0, fetch: fake7, log: () => {}});
  try {
    const P = client(s7.url);
    await P.signUp('po@example.com');
    const pc = P.csrfOf((await P.go('/pricing')).text);
    const buy = async () => { const x = await P.go('/checkout', {method: 'POST', form: {plan: 'starter', provider: 'portone', csrf: pc}}); assert.match(x.loc, /^\/pay\/portone\/ord_/); return x.loc.split('/')[3]; };
    const o1 = await buy();
    const pg = await fetch(`${s7.url}/pay/portone/${o1}`, {headers: {cookie: [...P.jar].map(([k, v]) => `${k}=${v}`).join('; ')}});
    const html = await pg.text();
    assert.equal(pg.status, 200); assert.ok(html.includes('https://cdn.portone.io/v2/browser-sdk.js') && html.includes('/portone.js') && html.includes(`data-payment="${o1}"`) && html.includes('data-amount="9900"'));
    assert.ok(!html.includes(env7.PORTONE_API_SECRET)); assert.match(pg.headers.get('content-security-policy'), /cdn\.portone\.io/);
    ok('PortOne: checkout opens our page with the SDK, store and channel key; the API secret never reaches the page');
    pay7[o1] = {id: o1, storeId: 'store-test-1', status: 'PAID', amount: {total: 9900, paid: 9900, cancelled: 0}, currency: 'KRW', channel: {type: 'TEST'}};
    let rr = await P.go(`/pay/return/portone?order=${o1}&paymentId=${o1}`); assert.equal(rr.loc, '/dashboard');
    let po = await s7.store.get('orders', o1); assert.equal(po.status, 'paid'); assert.equal(po.paymentRef, o1);
    const look = calls7.find((c) => c.url === `https://api.portone.io/payments/${o1}`); assert.equal(look.headers.Authorization, 'PortOne ' + env7.PORTONE_API_SECRET);
    const o2 = await buy(); pay7[o2] = {...pay7[o1], id: o2, amount: {total: 100}};
    await P.go(`/pay/return/portone?order=${o2}&paymentId=${o2}`); assert.equal((await s7.store.get('orders', o2)).status, 'amount_mismatch');
    const o3 = await buy(); pay7[o3] = {...pay7[o1], id: o3, channel: {type: 'LIVE'}};
    await P.go(`/pay/return/portone?order=${o3}&paymentId=${o3}`); assert.equal((await s7.store.get('orders', o3)).status, 'refused_live');
    const o4 = await buy(); pay7[o4] = {...pay7[o1], id: o4, storeId: 'someone-else'};
    await P.go(`/pay/return/portone?order=${o4}&paymentId=${o4}&code=FAILURE_TYPE_PG`); await P.go(`/pay/return/portone?order=${o4}&paymentId=${o4}`);
    assert.equal((await s7.store.get('orders', o4)).status, 'pending');
    ok('PortOne return: PortOne is asked (PAID, amount, store, channel); a wrong amount, a LIVE channel, another store or an error code never marks it paid');
    const o5 = await buy(); pay7[o5] = {...pay7[o1], id: o5};
    const ev7 = JSON.stringify({type: 'Transaction.Paid', timestamp: new Date().toISOString(), data: {paymentId: o5, storeId: 'store-test-1', transactionId: 'tx-1'}});
    assert.equal((await s7.webhook('portone', ev7, {'webhook-id': 'msg_1', 'webhook-timestamp': String(Math.floor(Date.now() / 1000)), 'webhook-signature': 'v1,AAAA'}))[0], 400);
    assert.equal((await s7.webhook('portone', ev7, signStandard(ev7, 'whsec_' + crypto.randomBytes(24).toString('base64'), 'msg_1')))[0], 400);
    assert.equal((await s7.webhook('portone', ev7, signStandard(ev7, 'whsec_' + whsec7, 'msg_1')))[0], 200);
    assert.equal((await s7.store.get('orders', o5)).status, 'paid');
    assert.equal((await s7.webhook('portone', ev7, signStandard(ev7, 'whsec_' + whsec7, 'msg_1')))[1], 'duplicate');
    ok('PortOne webhook: Standard Webhooks signature (forged and wrong secret refused), then the payment is looked up; the same message twice is a duplicate');
    const {portone} = PROVIDERS;
    await assert.rejects(portone.createCheckout({id: 'x', currency: 'KRW'}, {env: {...env7, PORTONE_TEST: ''}, baseUrl: 'http://127.0.0.1'}), /PORTONE_TEST=1/);
    await assert.rejects(portone.refund({id: o1, currency: 'KRW', amountMinor: 9900, paymentRef: o1}, {amountMinor: 9900, full: true}, {env: {...env7, PORTONE_TEST: '0'}, fetch: fake7}), /PORTONE_TEST=1/);
    let rf = await portone.refund({id: o1, currency: 'KRW', amount: 9900, amountMinor: 9900, paymentRef: o1}, {amountMinor: 1000, full: false, reason: '일부 환불'}, {env: env7, fetch: fake7});
    let cc = calls7.filter((c) => c.url === `https://api.portone.io/payments/${o1}/cancel`).pop();
    assert.equal(cc.method, 'POST'); assert.deepEqual(JSON.parse(cc.body), {reason: '일부 환불', currentCancellableAmount: 9900, amount: 1000}); assert.equal(rf.status, 'refunded'); assert.equal(rf.amount, 1000);
    rf = await portone.refund({id: o1, currency: 'KRW', amount: 9900, amountMinor: 9900, paymentRef: o1, refunds: [{status: 'refunded', amountMinor: 1000}]}, {amountMinor: 8900, full: false}, {env: env7, fetch: fake7});
    cc = calls7.filter((c) => c.url === `https://api.portone.io/payments/${o1}/cancel`).pop(); assert.equal(JSON.parse(cc.body).currentCancellableAmount, 8900);
    ok('PortOne refund: POST /payments/{id}/cancel with currentCancellableAmount from our records (a repeat cannot refund twice); test channel only');
  } finally { await s7.close(); fs.rmSync(t7, {recursive: true, force: true}); }
  console.log(`\n${n} passed`);
} finally { await s.close(); fs.rmSync(tmp, {recursive: true, force: true}); }
