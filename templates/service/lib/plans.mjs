// Prices live here, on the server. The page only sends a plan id, never an amount.
// Polar, Paddle and Lemon Squeezy keep the price on their product: make it the same number as here,
// or the webhook amount will not match and the order stays unpaid (that is the point).
export const PLANS = [
  {id: 'starter', name: 'Starter', blurb: '혼자 시작할 때', price: {KRW: 9900, USD: 9}},
  {id: 'pro', name: 'Pro', blurb: '매일 쓰는 분', price: {KRW: 29000, USD: 25}},
];

// which currency each provider charges in this starter
export function currencyFor(providerId, env = process.env) {
  if (providerId === 'toss') return 'KRW';
  if (['paypal', 'polar', 'paddle', 'lemonsqueezy'].includes(providerId)) return 'USD';
  return (env.CURRENCY || 'KRW').toUpperCase();
}

export function priceOf(planId, currency) {
  const p = PLANS.find((x) => x.id === planId);
  if (!p) throw new Error('unknown plan');
  const amount = p.price[currency];
  if (amount === undefined) throw new Error(`plan ${planId} has no ${currency} price`);
  return {plan: p, amount, currency};
}
