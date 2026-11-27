// Payments in test mode: one shape for every provider.
//   createCheckout(order)  -> {url, ref}          where to send the buyer
//   handleReturn(query, order) -> {status, ...}  when the buyer comes back (Toss confirms, PayPal captures here)
//   parseWebhook(raw, headers, {env, fetch}) -> {ok, eventId, orderId, status, amount, currency}   (may be async)
// Toss and PayPal webhooks are not trusted by their body: the server asks the provider's own API about the payment.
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

export const PROVIDERS = {
  mock: {
    short: 'mock', label: 'Mock (this computer only)', currencies: ['KRW', 'USD'], needs: ['MOCK_WEBHOOK_SECRET'],
    async createCheckout(order, {baseUrl}) { return {url: `${baseUrl}/mock-pay/${order.id}`, ref: 'mock_' + order.id}; },
    async handleReturn() { return {status: 'pending'}; },
    parseWebhook(raw, headers, {env}) {
      if (!verifyMock(raw, headers['x-mock-signature'], env.MOCK_WEBHOOK_SECRET)) return {ok: false};
      const e = JSON.parse(raw);
      return {ok: true, eventId: e.id, orderId: e.order_id, status: e.status, amount: e.amount, currency: e.currency};
    },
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
      return {ok: true, eventId: e.id, orderId: o.client_reference_id || o.metadata?.order_id, ref: o.id, status: o.payment_status === 'paid' ? 'paid' : 'pending', amountMinor: o.amount_total, currency: cur, livemode: !!e.livemode};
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
      return {status: c.status === 'COMPLETED' && cap?.status === 'COMPLETED' ? 'paid' : 'pending', amount: Number(cap?.amount?.value), currency: cap?.amount?.currency_code, ref: cap?.id};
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
      return {ok: true, eventId: event.id, orderId: r.custom_id, status: r.status === 'COMPLETED' ? 'paid' : 'pending', amount: Number(r.amount?.value), currency: r.amount?.currency_code};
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
      return {ok: true, eventId: headers['webhook-id'], orderId: d.metadata?.order_id, ref: d.checkout_id || undefined, status: 'paid', amountMinor: d.subtotal_amount ?? d.amount, currency: String(d.currency || '').toUpperCase()};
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
      return {status: p.status === 'DONE' && p.orderId === order.id ? 'paid' : 'pending', amount: p.totalAmount, currency: p.currency || 'KRW', ref: p.paymentKey};
    },
    // optional: PAYMENT_STATUS_CHANGED webhook (a buyer who paid but closed the window, a virtual account deposit).
    // The body is only a hint: we look the payment up with the Toss API (secret key) and use what Toss says.
    async parseWebhook(raw, headers, {env, fetch: f = fetch}) {
      let e; try { e = JSON.parse(raw); } catch { return {ok: false}; }
      if (e.eventType !== 'PAYMENT_STATUS_CHANGED') return {ok: true, eventId: 'toss_' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24), ignore: true};
      const key = e.data && e.data.paymentKey;
      if (!key || !/^[\w-]{6,200}$/.test(key)) return {ok: false};
      const p = await call(f, `https://api.tosspayments.com/v1/payments/${encodeURIComponent(key)}`, {headers: {Authorization: 'Basic ' + Buffer.from(`${env.TOSS_SECRET_KEY}:`).toString('base64')}}, 'Toss lookup');
      return {ok: true, eventId: `toss_${p.paymentKey}_${p.status}`, orderId: p.orderId, ref: p.paymentKey, status: p.status === 'DONE' ? 'paid' : 'pending', amount: p.totalAmount, currency: p.currency || 'KRW'};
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
      return {ok: true, eventId: e.event_id, orderId: d.custom_data?.order_id, ref: d.id, status: ['paid', 'completed'].includes(d.status) ? 'paid' : 'pending', amountMinor: d.details?.totals?.subtotal, currency: String(d.currency_code || '').toUpperCase()};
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
      return {ok: true, eventId: 'ls_' + e.data?.id, orderId: e.meta?.custom_data?.order_id, status: a.status === 'paid' ? 'paid' : 'pending', amountMinor: a.subtotal ?? a.total, currency: String(a.currency || '').toUpperCase(), livemode: !(e.meta?.test_mode === true || a.test_mode === true)};
    },
  },
};

export function provider(id) {
  const p = PROVIDERS[id];
  if (!p) throw new Error(`unknown payment provider "${id}". Use ${Object.keys(PROVIDERS).join(', ')}`);
  return p;
}
export const missingEnv = (id, env) => provider(id).needs.filter((k) => !env[k]);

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
