// Payments in test mode: one shape for every provider.
//   createCheckout(order)  -> {url, ref}          where to send the buyer
//   handleReturn(query, order) -> {status, ...}  when the buyer comes back (Toss confirms, PayPal captures here)
//   parseWebhook(raw, headers, {env, fetch}) -> {ok, eventId, orderId, status, amount, currency}   (may be async)
//   refund(order, {amount, amountMinor, full, reason, key}, {env, fetch}) -> {status: 'refunded'|'pending'|'manual', ref, amount}
// paymentRef (from handleReturn or the webhook) is what a refund needs later: Toss paymentKey, PayPal capture id,
// Stripe payment_intent, Polar order id, Paddle transaction id, PortOne paymentId. Refunds go to the same test / sandbox endpoints only.
// Toss, PayPal and PortOne webhooks are not trusted by their body: the server asks the provider's own API about the payment.
// The server decides the price (lib/plans.mjs). The amount the provider reports must equal the order, or nothing is marked paid.
import crypto from 'node:crypto';
import {verifyStripe, verifyStandard, verifyLemon, verifyMock, verifyPaddle} from '../webhooks.mjs';

// a per-plan setting wins over the shared one: POLAR_PRODUCT_ID_PRO, then POLAR_PRODUCT_ID
const perPlan = (env, key, plan) => env[`${key}_${String(plan || '').toUpperCase()}`] || env[key];

const ZERO_DECIMAL = new Set(['KRW', 'JPY', 'VND']);
export const minor = (amount, currency) => (ZERO_DECIMAL.has(currency) ? Math.round(amount) : Math.round(amount * 100));
const form = (obj, prefix = '', out = new URLSearchParams()) => {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v && typeof v === 'object') form(v, key, out); else if (v !== undefined) out.append(key, String(v));
  }
  return out;
};
async function call(fetchFn, url, init, what) {
  const r = await fetchFn(url, init);
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = {raw: text.slice(0, 300)}; }
  if (!r.ok) throw new Error(`${what}: HTTP ${r.status} ${(body.error && (body.error.message || body.error)) || body.message || body.detail || ''}`.trim());
  return body;
}

// a refund never runs on a live key, even if the start-up guard was skipped
const testKey = (v, re, name) => { if (!re.test(String(v || ''))) throw new Error(`${name} refunds: test keys only`); return v; };
export const major = (amountMinor, currency) => (ZERO_DECIMAL.has(currency) ? amountMinor : amountMinor / 100);
// what the provider said, in the three states the admin page knows
const refundState = (s, done, wait, what) => { if (done.includes(s)) return 'refunded'; if (wait.includes(s)) return 'pending'; throw new Error(`${what}: refund ${s || 'not made'}`); };

export const PROVIDERS = {
  mock: {
    short: 'mock', label: 'Mock (this computer only)', currencies: ['KRW', 'USD'], needs: ['MOCK_WEBHOOK_SECRET'],
    async createCheckout(order, {baseUrl}) { return {url: `${baseUrl}/mock-pay/${order.id}`, ref: 'mock_' + order.id}; },
    async handleReturn() { return {status: 'pending'}; },
    parseWebhook(raw, headers, {env}) {
      if (!verifyMock(raw, headers['x-mock-signature'], env.MOCK_WEBHOOK_SECRET)) return {ok: false};
      const e = JSON.parse(raw);
      return {ok: true, eventId: e.id, orderId: e.order_id, status: e.status, amount: e.amount, currency: e.currency, paymentRef: e.order_id && 'mock_' + e.order_id};
    },
    // nothing leaves this computer: done at once
    async refund(order, {amountMinor}) { return {status: 'refunded', ref: 'mock_rf_' + crypto.randomBytes(6).toString('hex'), amount: major(amountMinor, order.currency)}; },
  },

  stripe: {
    short: 'Stripe', label: 'Stripe Checkout (test mode)', currencies: ['KRW', 'USD'], needs: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
    async createCheckout(order, {env, baseUrl, fetch: f = fetch}) {
      const body = form({mode: 'payment', client_reference_id: order.id, success_url: `${baseUrl}/pay/return/stripe?order=${order.id}`, cancel_url: `${baseUrl}/pricing`,
        'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': order.currency.toLowerCase(), 'line_items[0][price_data][unit_amount]': minor(order.amount, order.currency), 'line_items[0][price_data][product_data][name]': order.planName, 'metadata[order_id]': order.id});
      const s = await call(f, 'https://api.stripe.com/v1/checkout/sessions', {method: 'POST', headers: {Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': order.id}, body}, 'Stripe checkout');
      return {url: s.url, ref: s.id};
    },
    async handleReturn() { return {status: 'pending'}; }, // the webhook is the truth
    parseWebhook(raw, headers, {env}) {
      if (!verifyStripe(raw, headers['stripe-signature'], env.STRIPE_WEBHOOK_SECRET)) return {ok: false};
      const e = JSON.parse(raw);
      const o = e.data && e.data.object || {};
      // completed (card: paid now) and async_payment_succeeded (bank debits and the like: paid later)
      if (e.type !== 'checkout.session.completed' && e.type !== 'checkout.session.async_payment_succeeded') return {ok: true, eventId: e.id, ignore: true};
      const cur = String(o.currency || '').toUpperCase();
      return {ok: true, eventId: e.id, orderId: o.client_reference_id || o.metadata?.order_id, ref: o.id, paymentRef: o.payment_intent || undefined, status: o.payment_status === 'paid' ? 'paid' : 'pending', amountMinor: o.amount_total, currency: cur, livemode: !!e.livemode};
    },
    // POST /v1/refunds on the payment_intent (read from the checkout session when the order does not have it yet)
    async refund(order, {amountMinor, full, reason, key}, {env, fetch: f = fetch}) {
      const sk = testKey(env.STRIPE_SECRET_KEY, /^(sk|rk)_test_/, 'Stripe');
      const H = {Authorization: `Bearer ${sk}`, 'Content-Type': 'application/x-www-form-urlencoded'};
      let pi = order.paymentRef;
      if (!pi && order.providerRef) pi = (await call(f, `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(order.providerRef)}`, {headers: H}, 'Stripe session')).payment_intent;
      if (!pi) throw new Error('Stripe refund: this order has no payment_intent');
      const body = form({payment_intent: pi, amount: full ? undefined : amountMinor, 'metadata[order_id]': order.id, 'metadata[reason]': reason ? String(reason).slice(0, 400) : undefined});
      const r = await call(f, 'https://api.stripe.com/v1/refunds', {method: 'POST', headers: {...H, 'Idempotency-Key': key}, body}, 'Stripe refund');
      return {status: refundState(r.status, ['succeeded'], ['pending', 'requires_action'], 'Stripe'), ref: r.id, amount: major(r.amount ?? amountMinor, order.currency)};
    },
  },

  paypal: {
    short: 'PayPal', label: 'PayPal Checkout (sandbox)', currencies: ['USD'], needs: ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET'],
    base: () => 'https://api-m.sandbox.paypal.com', // sandbox only, on purpose
    async token(env, f) {
      const t = await call(f, this.base() + '/v1/oauth2/token', {method: 'POST', headers: {Authorization: 'Basic ' + Buffer.from(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded'}, body: 'grant_type=client_credentials'}, 'PayPal token');
      return t.access_token;
    },
    async createCheckout(order, {env, baseUrl, fetch: f = fetch}) {
      const tok = await this.token(env, f);
      const o = await call(f, this.base() + '/v2/checkout/orders', {method: 'POST', headers: {Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', 'PayPal-Request-Id': order.id},
        body: JSON.stringify({intent: 'CAPTURE', purchase_units: [{reference_id: order.id, custom_id: order.id, description: order.planName, amount: {currency_code: order.currency, value: order.amount.toFixed(2)}}],
          payment_source: {paypal: {experience_context: {return_url: `${baseUrl}/pay/return/paypal?order=${order.id}`, cancel_url: `${baseUrl}/pricing`, user_action: 'PAY_NOW'}}}})}, 'PayPal order');
      const link = (o.links || []).find((l) => l.rel === 'payer-action' || l.rel === 'approve');
      return {url: link && link.href, ref: o.id};
    },
    // the buyer approved: capture on the server, then check what was captured
    async handleReturn(query, order, {env, fetch: f = fetch}) {
      if (!order.providerRef || query.token !== order.providerRef) return {status: 'pending', reason: 'PayPal order id does not match'};
      const tok = await this.token(env, f);
      const H = {Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json'};
      let c;
      try { c = await call(f, `${this.base()}/v2/checkout/orders/${encodeURIComponent(order.providerRef)}/capture`, {method: 'POST', headers: {...H, 'PayPal-Request-Id': 'cap_' + order.id}}, 'PayPal capture'); }
      catch { c = await call(f, `${this.base()}/v2/checkout/orders/${encodeURIComponent(order.providerRef)}`, {headers: H}, 'PayPal order'); } // already captured, or a timeout after success: read the order
      const cap = c.purchase_units?.[0]?.payments?.captures?.[0];
      if (c.purchase_units?.[0]?.custom_id && c.purchase_units[0].custom_id !== order.id) return {status: 'pending', reason: 'PayPal order belongs to another order'};
      return {status: c.status === 'COMPLETED' && cap?.status === 'COMPLETED' ? 'paid' : 'pending', amount: Number(cap?.amount?.value), currency: cap?.amount?.currency_code, ref: cap?.id, paymentRef: cap?.id};
    },
    // optional: a webhook (PAYMENT.CAPTURE.COMPLETED) catches a buyer who paid but never came back.
    // PayPal checks its own signature for us (verify-webhook-signature); without PAYPAL_WEBHOOK_ID nothing is accepted.
    async parseWebhook(raw, headers, {env, fetch: f = fetch}) {
      if (!env.PAYPAL_WEBHOOK_ID) return {ok: false, reason: 'set PAYPAL_WEBHOOK_ID to accept PayPal webhooks'};
      const h = (k) => headers[k] ?? headers[k.toLowerCase()];
      let event; try { event = JSON.parse(raw); } catch { return {ok: false}; }
      const tok = await this.token(env, f);
      const v = await call(f, this.base() + '/v1/notifications/verify-webhook-signature', {method: 'POST', headers: {Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({auth_algo: h('paypal-auth-algo'), cert_url: h('paypal-cert-url'), transmission_id: h('paypal-transmission-id'), transmission_sig: h('paypal-transmission-sig'), transmission_time: h('paypal-transmission-time'), webhook_id: env.PAYPAL_WEBHOOK_ID, webhook_event: event})}, 'PayPal verify');
      if (v.verification_status !== 'SUCCESS') return {ok: false};
      if (event.event_type !== 'PAYMENT.CAPTURE.COMPLETED') return {ok: true, eventId: event.id, ignore: true};
      const r = event.resource || {};
      return {ok: true, eventId: event.id, orderId: r.custom_id, paymentRef: r.id, status: r.status === 'COMPLETED' ? 'paid' : 'pending', amount: Number(r.amount?.value), currency: r.amount?.currency_code};
    },
    // POST /v2/payments/captures/{capture_id}/refund; no amount = the whole capture
    async refund(order, {amountMinor, full, reason, key}, {env, fetch: f = fetch}) {
      if (!order.paymentRef) throw new Error('PayPal refund: this order has no capture id');
      const tok = await this.token(env, f);
      const body = full ? {note_to_payer: reason ? String(reason).slice(0, 255) : undefined} : {amount: {value: major(amountMinor, order.currency).toFixed(2), currency_code: order.currency}, note_to_payer: reason ? String(reason).slice(0, 255) : undefined};
      const r = await call(f, `${this.base()}/v2/payments/captures/${encodeURIComponent(order.paymentRef)}/refund`, {method: 'POST', headers: {Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', 'PayPal-Request-Id': key}, body: JSON.stringify(body)}, 'PayPal refund');
      return {status: refundState(r.status, ['COMPLETED'], ['PENDING'], 'PayPal'), ref: r.id, amount: r.amount?.value !== undefined ? Number(r.amount.value) : major(amountMinor, order.currency)};
    },
  },

  polar: {
    short: 'Polar', label: 'Polar (sandbox)', currencies: ['USD'], needs: ['POLAR_ACCESS_TOKEN', 'POLAR_WEBHOOK_SECRET', 'POLAR_PRODUCT_ID'], // or POLAR_PRODUCT_ID_<PLAN> per plan
    base: () => 'https://sandbox-api.polar.sh/v1', // sandbox only, on purpose
    async createCheckout(order, {env, baseUrl, fetch: f = fetch}) {
      const c = await call(f, this.base() + '/checkouts/', {method: 'POST', headers: {Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({products: [perPlan(env, 'POLAR_PRODUCT_ID', order.plan)], success_url: `${baseUrl}/pay/return/polar?order=${order.id}`, metadata: {order_id: order.id}})}, 'Polar checkout');
      return {url: c.url, ref: c.id};
    },
    async handleReturn() { return {status: 'pending'}; },
    parseWebhook(raw, headers, {env}) {
      if (!verifyStandard(raw, headers, env.POLAR_WEBHOOK_SECRET, {utf8Key: true})) return {ok: false}; // Polar's SDK signs with the secret's own bytes
      const e = JSON.parse(raw);
      if (e.type !== 'order.paid') return {ok: true, eventId: headers['webhook-id'], ignore: true};
      const d = e.data || {};
      // the product price before tax and discounts; a discount shows up as amount_mismatch for you to look at
      return {ok: true, eventId: headers['webhook-id'], orderId: d.metadata?.order_id, ref: d.checkout_id || undefined, paymentRef: d.id, status: 'paid', amountMinor: d.subtotal_amount ?? d.amount, currency: String(d.currency || '').toUpperCase()};
    },
    // POST /v1/refunds/ for the Polar order (in cents, before tax). Polar keeps its fee on a refund.
    async refund(order, {amountMinor}, {env, fetch: f = fetch}) {
      if (!order.paymentRef) throw new Error('Polar refund: this order has no Polar order id');
      const r = await call(f, this.base() + '/refunds/', {method: 'POST', headers: {Authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({order_id: order.paymentRef, reason: 'customer_request', amount: amountMinor})}, 'Polar refund');
      return {status: refundState(r.status, ['succeeded'], ['pending'], 'Polar'), ref: r.id, amount: major(r.amount ?? amountMinor, order.currency)};
    },
  },

  toss: {
    short: '토스', label: 'Toss Payments (test keys)', currencies: ['KRW'], needs: ['TOSS_CLIENT_KEY', 'TOSS_SECRET_KEY'],
    // the buyer pays in Toss's own window on our /pay/toss page (client key), then comes back with paymentKey
    async createCheckout(order, {baseUrl}) { return {url: `${baseUrl}/pay/toss/${order.id}`, ref: null}; },
    async handleReturn(query, order, {env, fetch: f = fetch}) {
      if (query.orderId !== order.id || Number(query.amount) !== order.amount || !query.paymentKey) return {status: 'pending', reason: 'amount or order does not match'};
      const p = await call(f, 'https://api.tosspayments.com/v1/payments/confirm', {method: 'POST', headers: {Authorization: 'Basic ' + Buffer.from(`${env.TOSS_SECRET_KEY}:`).toString('base64'), 'Content-Type': 'application/json', 'Idempotency-Key': order.id},
        body: JSON.stringify({paymentKey: query.paymentKey, orderId: order.id, amount: order.amount})}, 'Toss confirm');
      // DONE only. A virtual account (WAITING_FOR_DEPOSIT) stays pending until you check it in the Toss dashboard
      return {status: p.status === 'DONE' && p.orderId === order.id ? 'paid' : 'pending', amount: p.totalAmount, currency: p.currency || 'KRW', ref: p.paymentKey, paymentRef: p.paymentKey};
    },
    // optional: PAYMENT_STATUS_CHANGED webhook (a buyer who paid but closed the window, a virtual account deposit).
    // The body is only a hint: we look the payment up with the Toss API (secret key) and use what Toss says.
    async parseWebhook(raw, headers, {env, fetch: f = fetch}) {
      let e; try { e = JSON.parse(raw); } catch { return {ok: false}; }
      if (e.eventType !== 'PAYMENT_STATUS_CHANGED') return {ok: true, eventId: 'toss_' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24), ignore: true};
      const key = e.data && e.data.paymentKey;
      if (!key || !/^[\w-]{6,200}$/.test(key)) return {ok: false};
      const p = await call(f, `https://api.tosspayments.com/v1/payments/${encodeURIComponent(key)}`, {headers: {Authorization: 'Basic ' + Buffer.from(`${env.TOSS_SECRET_KEY}:`).toString('base64')}}, 'Toss lookup');
      return {ok: true, eventId: `toss_${p.paymentKey}_${p.status}`, orderId: p.orderId, ref: p.paymentKey, paymentRef: p.paymentKey, status: p.status === 'DONE' ? 'paid' : 'pending', amount: p.totalAmount, currency: p.currency || 'KRW'};
    },
    // POST /v1/payments/{paymentKey}/cancel; no cancelAmount = the whole payment
    async refund(order, {amountMinor, full, reason, key}, {env, fetch: f = fetch}) {
      const sk = testKey(env.TOSS_SECRET_KEY, /^test_g?sk_/, 'Toss');
      if (!order.paymentRef) throw new Error('Toss refund: this order has no paymentKey');
      const body = {cancelReason: String(reason || '고객 요청').slice(0, 200), ...(full ? {} : {cancelAmount: amountMinor})};
      const p = await call(f, `https://api.tosspayments.com/v1/payments/${encodeURIComponent(order.paymentRef)}/cancel`, {method: 'POST', headers: {Authorization: 'Basic ' + Buffer.from(`${sk}:`).toString('base64'), 'Content-Type': 'application/json', 'Idempotency-Key': key}, body: JSON.stringify(body)}, 'Toss cancel');
      const last = (p.cancels || []).slice(-1)[0] || {};
      return {status: refundState(p.status, ['CANCELED', 'PARTIAL_CANCELED'], [], 'Toss'), ref: last.transactionKey || p.paymentKey, amount: last.cancelAmount ?? amountMinor};
    },
  },

  // PortOne V2: many Korean payment companies (PG) through one integration. The buyer pays in PortOne's window on our
  // /pay/portone page; the server then asks PortOne's API about the payment (status PAID, amount, store) and trusts only that.
  // Test or live is the channel's own setting, not the key's shape: PORTONE_TEST=1 is your word that PORTONE_CHANNEL_KEY is a
  // channel whose 환경 is 테스트, and a payment PortOne reports from a LIVE channel is refused anyway.
  portone: {
    short: '포트원', label: 'PortOne V2 (test channel)', currencies: ['KRW'], needs: ['PORTONE_STORE_ID', 'PORTONE_CHANNEL_KEY', 'PORTONE_API_SECRET', 'PORTONE_TEST'],
    base: () => 'https://api.portone.io',
    testOnly(env) { if (String(env.PORTONE_TEST || '') !== '1') throw new Error('PortOne: PORTONE_TEST=1 only after you checked that PORTONE_CHANNEL_KEY is a test channel (콘솔 결제 연동, 채널 관리, 환경 테스트)'); },
    head: (env) => ({Authorization: `PortOne ${env.PORTONE_API_SECRET}`, 'Content-Type': 'application/json'}),
    async lookup(paymentId, env, f) { return call(f, `${this.base()}/payments/${encodeURIComponent(paymentId)}`, {headers: this.head(env)}, 'PortOne lookup'); },
    // what PortOne says about a payment, in the shape the server checks (amount and currency against the order)
    state(p, env) {
      const cur = String(p.currency || '').replace(/^CURRENCY_/, '').toUpperCase();
      const sameStore = !p.storeId || !env.PORTONE_STORE_ID || p.storeId === env.PORTONE_STORE_ID;
      return {status: p.status === 'PAID' && sameStore ? 'paid' : 'pending', amount: p.amount?.total, currency: cur, ref: p.id, paymentRef: p.id, orderId: p.id, livemode: p.channel?.type === 'LIVE'};
    },
    async createCheckout(order, {env, baseUrl}) {
      this.testOnly(env);
      if (order.currency !== 'KRW') throw new Error('PortOne in this starter: KRW only');
      return {url: `${baseUrl}/pay/portone/${order.id}`, ref: order.id}; // our order id is PortOne's paymentId
    },
    // the buyer is back (or PortOne redirected on mobile with paymentId, code, message): ask PortOne, never the query
    async handleReturn(query, order, {env, fetch: f = fetch}) {
      this.testOnly(env);
      if (query.code) return {status: 'pending', reason: 'PortOne reported an error'};
      if (query.paymentId && query.paymentId !== order.id) return {status: 'pending', reason: 'PortOne paymentId does not match'};
      const p = await this.lookup(order.id, env, f);
      if (p.id && p.id !== order.id) return {status: 'pending', reason: 'PortOne payment belongs to another order'};
      return this.state(p, env);
    },
    // Transaction.Paid (webhook version 2024-04-25): the Standard Webhooks signature first, then the payment is looked up.
    // PortOne's secret is base64 with or without the whsec_ prefix, so it is read as base64 either way.
    async parseWebhook(raw, headers, {env, fetch: f = fetch}) {
      if (!env.PORTONE_WEBHOOK_SECRET) return {ok: false, reason: 'set PORTONE_WEBHOOK_SECRET to accept PortOne webhooks'};
      const secret = String(env.PORTONE_WEBHOOK_SECRET).startsWith('whsec_') ? env.PORTONE_WEBHOOK_SECRET : 'whsec_' + env.PORTONE_WEBHOOK_SECRET;
      if (!verifyStandard(raw, headers, secret)) return {ok: false};
      let e; try { e = JSON.parse(raw); } catch { return {ok: false}; }
      const eventId = 'portone_' + (headers['webhook-id'] || crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24));
      if (e.type !== 'Transaction.Paid') return {ok: true, eventId, ignore: true};
      const id = e.data && e.data.paymentId;
      if (!id || !/^[\w.-]{1,200}$/.test(id)) return {ok: false};
      if (String(env.PORTONE_TEST || '') !== '1') return {ok: false, reason: 'PORTONE_TEST is not 1'};
      const p = await this.lookup(id, env, f);
      return {ok: true, eventId, ...this.state(p, env)};
    },
    // POST /payments/{paymentId}/cancel. PortOne has no idempotency header; currentCancellableAmount (what is left by our own
    // records) makes a repeated request fail instead of refunding twice. No amount = the rest of the payment.
    async refund(order, {amountMinor, full, reason}, {env, fetch: f = fetch}) {
      this.testOnly(env);
      const id = order.paymentRef || order.providerRef || order.id;
      const paid = order.amountMinor ?? minor(order.amount, order.currency);
      const left = paid - (order.refunds || []).filter((r) => ['refunded', 'pending'].includes(r.status)).reduce((a, r) => a + (r.amountMinor || 0), 0);
      const body = {reason: String(reason || '고객 요청').slice(0, 200), currentCancellableAmount: left, ...(full ? {} : {amount: amountMinor})};
      const r = await call(f, `${this.base()}/payments/${encodeURIComponent(id)}/cancel`, {method: 'POST', headers: this.head(env), body: JSON.stringify(body)}, 'PortOne cancel');
      const c = r.cancellation || {};
      return {status: refundState(c.status, ['SUCCEEDED'], ['REQUESTED'], 'PortOne'), ref: c.id || null, amount: major(c.totalAmount ?? amountMinor, order.currency)};
    },
  },

  paddle: {
    short: 'Paddle', label: 'Paddle Billing (sandbox)', currencies: ['USD'], needs: ['PADDLE_API_KEY', 'PADDLE_WEBHOOK_SECRET', 'PADDLE_PRICE_ID'], // or PADDLE_PRICE_ID_<PLAN>
    base: () => 'https://sandbox-api.paddle.com', // sandbox only, on purpose
    // a transaction for the plan's Paddle price; Paddle returns its checkout link (set a default payment link in the sandbox dashboard first)
    async createCheckout(order, {env, fetch: f = fetch}) {
      const t = await call(f, this.base() + '/transactions', {method: 'POST', headers: {Authorization: `Bearer ${env.PADDLE_API_KEY}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({items: [{price_id: perPlan(env, 'PADDLE_PRICE_ID', order.plan), quantity: 1}], custom_data: {order_id: order.id}})}, 'Paddle transaction');
      const url = t.data?.checkout?.url;
      if (!url) throw new Error('Paddle did not return a checkout link. Set a default payment link in the Paddle sandbox (Checkout settings).');
      return {url, ref: t.data.id};
    },
    async handleReturn() { return {status: 'pending'}; }, // the webhook is the truth
    parseWebhook(raw, headers, {env}) {
      if (!verifyPaddle(raw, headers['paddle-signature'], env.PADDLE_WEBHOOK_SECRET)) return {ok: false};
      const e = JSON.parse(raw);
      if (e.event_type !== 'transaction.completed' && e.event_type !== 'transaction.paid') return {ok: true, eventId: e.event_id, ignore: true};
      const d = e.data || {};
      // before tax: Paddle is the merchant of record and adds tax on its own checkout
      return {ok: true, eventId: e.event_id, orderId: d.custom_data?.order_id, ref: d.id, paymentRef: d.id, status: ['paid', 'completed'].includes(d.status) ? 'paid' : 'pending', amountMinor: d.details?.totals?.subtotal, currency: String(d.currency_code || '').toUpperCase()};
    },
    // POST /adjustments (action refund, type full). Paddle reviews a refund first, so it starts as pending.
    // A part of a payment needs line items: that one you do in the Paddle dashboard.
    async refund(order, {amountMinor, full, reason}, {env, fetch: f = fetch}) {
      if (!full) return {status: 'manual', ref: null, amount: major(amountMinor, order.currency), note: 'Paddle 부분 환불은 Paddle 대시보드에서 항목별로 해 주세요'};
      const txn = order.paymentRef || order.providerRef;
      if (!txn) throw new Error('Paddle refund: this order has no transaction id');
      const r = await call(f, this.base() + '/adjustments', {method: 'POST', headers: {Authorization: `Bearer ${env.PADDLE_API_KEY}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'refund', transaction_id: txn, reason: String(reason || 'customer request').slice(0, 300), type: 'full'})}, 'Paddle refund');
      if (r.data?.status === 'rejected') throw new Error('Paddle refund: rejected');
      return {status: r.data?.status === 'approved' ? 'refunded' : 'pending', ref: r.data?.id || null, amount: major(amountMinor, order.currency)};
    },
  },

  lemonsqueezy: {
    short: 'Lemon Squeezy', label: 'Lemon Squeezy (test mode, existing stores only, ends 2027-03-31)', currencies: ['USD'], needs: ['LEMONSQUEEZY_API_KEY', 'LEMONSQUEEZY_STORE_ID', 'LEMONSQUEEZY_VARIANT_ID', 'LEMONSQUEEZY_WEBHOOK_SECRET'],
    async createCheckout(order, {env, baseUrl, fetch: f = fetch}) {
      const body = {data: {type: 'checkouts', attributes: {test_mode: true, checkout_data: {custom: {order_id: order.id}}, product_options: {redirect_url: `${baseUrl}/pay/return/lemonsqueezy?order=${order.id}`}},
        relationships: {store: {data: {type: 'stores', id: String(env.LEMONSQUEEZY_STORE_ID)}}, variant: {data: {type: 'variants', id: String(perPlan(env, 'LEMONSQUEEZY_VARIANT_ID', order.plan))}}}}};
      const c = await call(f, 'https://api.lemonsqueezy.com/v1/checkouts', {method: 'POST', headers: {Authorization: `Bearer ${env.LEMONSQUEEZY_API_KEY}`, Accept: 'application/vnd.api+json', 'Content-Type': 'application/vnd.api+json'}, body: JSON.stringify(body)}, 'Lemon Squeezy checkout');
      if (c.data?.attributes?.test_mode !== true) throw new Error('Lemon Squeezy did not confirm test mode for this checkout. Not sending the buyer there.');
      return {url: c.data?.attributes?.url, ref: c.data?.id};
    },
    async handleReturn() { return {status: 'pending'}; },
    parseWebhook(raw, headers, {env}) {
      if (!verifyLemon(raw, headers['x-signature'], env.LEMONSQUEEZY_WEBHOOK_SECRET)) return {ok: false};
      const e = JSON.parse(raw);
      if (e.meta?.event_name !== 'order_created') return {ok: true, eventId: crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24), ignore: true};
      const a = e.data?.attributes || {};
      if (String(a.store_id) !== String(env.LEMONSQUEEZY_STORE_ID)) return {ok: true, eventId: 'ls_' + e.data?.id, ignore: true};
      // anything not marked test mode is treated as live and refused
      return {ok: true, eventId: 'ls_' + e.data?.id, orderId: e.meta?.custom_data?.order_id, paymentRef: e.data?.id ? String(e.data.id) : undefined, status: a.status === 'paid' ? 'paid' : 'pending', amountMinor: a.subtotal ?? a.total, currency: String(a.currency || '').toUpperCase(), livemode: !(e.meta?.test_mode === true || a.test_mode === true)};
    },
    // this starter does not call a refund here: you refund in the Lemon Squeezy dashboard
    async refund(order, {amountMinor}) { return {status: 'manual', ref: null, amount: major(amountMinor, order.currency), note: 'Lemon Squeezy 대시보드에서 직접 환불해 주세요'}; },
  },
};

export function provider(id) {
  const p = PROVIDERS[id];
  if (!p) throw new Error(`unknown payment provider "${id}". Use ${Object.keys(PROVIDERS).join(', ')}`);
  return p;
}
export const missingEnv = (id, env) => provider(id).needs.filter((k) => !env[k]);
// a provider without a refund call: the owner refunds in that provider's own dashboard
export async function refundOrder(order, opts, ctx) {
  const p = provider(order.provider);
  if (typeof p.refund !== 'function') return {status: 'manual', ref: null, amount: major(opts.amountMinor, order.currency)};
  return p.refund(order, opts, ctx);
}

// does what the provider says match our order? (amount in major units or minor units)
export function amountMatches(order, got) {
  if (!got.currency || String(got.currency).toUpperCase() !== order.currency) return false; // currency must be there and equal
  const want = minor(order.amount, order.currency);
  if (got.amountMinor !== undefined && got.amountMinor !== null && got.amountMinor !== '') return Number.isInteger(Number(got.amountMinor)) && Number(got.amountMinor) === want;
  if (got.amount !== undefined && got.amount !== null && got.amount !== '' && Number.isFinite(Number(got.amount))) {
    const m = ZERO_DECIMAL.has(order.currency) ? Number(got.amount) : Number(got.amount) * 100;
    return Math.abs(m - Math.round(m)) < 1e-6 && Math.round(m) === want; // whole minor units only
  }
  return false;
}
