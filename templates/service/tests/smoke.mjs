// Offline smoke test: sign up, buy with the mock provider, and the webhook rules (signature, amount, duplicate, live key).
// No network: Stripe is checked with a fake fetch and a self-signed webhook.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startServer} from '../server.mjs';
import {signStripe, signMock} from '../lib/webhooks.mjs';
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
  console.log(`\n${n} passed`);
} finally { await s.close(); fs.rmSync(tmp, {recursive: true, force: true}); }
