// Payment providers: what each is good for, how its test mode works, and the public fees as published.
// Fees were read from each provider's own pricing page on CHECKED. They change; open the page before you decide.
export const CHECKED = '2026-11-26';
export const PROVIDERS_INFO = [
  {id: 'mock', name: 'Mock', fits: 'learning and tests on this computer; no account at all', fee: 'none', test: 'always (it is not a real provider)', links: {}},
  {id: 'toss', name: 'Toss Payments', fits: 'Korean customers paying in KRW (cards, bank transfer, easy pay)',
    fee: '일반 신용·체크카드 3.4%, 계좌이체 2.0% (최저 200원), 부가세 별도. 계약에 따라 가입비·관리비 또는 우대 요율',
    test: 'test keys (test_ck_ / test_sk_) work before any contract; real payments need a contract and review',
    links: {fees: 'https://www.tosspayments.com/about/fee', docs: 'https://docs.tosspayments.com/guides/v2/get-started/payment-products'}},
  {id: 'polar', name: 'Polar', fits: 'digital products sold worldwide; Polar is the merchant of record (handles sales tax)',
    fee: 'Starter 5% + $0.50, non-US cards +1.5%; paid plans and payout fees separate',
    test: 'separate sandbox at sandbox.polar.sh with its own token',
    links: {fees: 'https://polar.sh/docs/merchant-of-record/fees', countries: 'https://polar.sh/docs/merchant-of-record/supported-countries', docs: 'https://polar.sh/docs/integrate/sandbox'}},
  {id: 'paypal', name: 'PayPal', fits: 'buyers abroad who already use PayPal',
    fee: 'Korean business account, commercial payments from abroad: 4.40% + fixed fee per currency (USD $0.30); conversion and withdrawal separate',
    test: 'sandbox app plus sandbox buyer and seller accounts',
    links: {fees: 'https://www.paypal.com/kr/business/paypal-business-fees', docs: 'https://developer.paypal.com/sandbox-testing/accounts'}},
  {id: 'stripe', name: 'Stripe', fits: 'businesses registered in a Stripe country (Korea is not on the direct sign-up list)',
    fee: 'US standard domestic cards 2.9% + $0.30; international cards and conversion extra',
    test: 'test mode keys (sk_test_) and test cards; webhooks with the Stripe CLI (stripe listen)',
    links: {fees: 'https://stripe.com/us/pricing', countries: 'https://stripe.com/global', docs: 'https://docs.stripe.com/testing'}},
  {id: 'lemonsqueezy', name: 'Lemon Squeezy', fits: 'existing stores only: new sign-ups are closed and the service is announced to end on 2027-03-31',
    fee: '5% + $0.50; international and PayPal +1.5% each, subscriptions +0.5%, payouts separate',
    test: 'test mode in an existing store',
    links: {fees: 'https://docs.lemonsqueezy.com/help/getting-started/fees', docs: 'https://docs.lemonsqueezy.com/help/getting-started/test-mode', end: 'https://docs.lemonsqueezy.com/migration/faq'}},
];
export const ADVICE = 'Korean cards in 원: Toss Payments first. Digital products to the world: Polar first. Real approval, payout and the fee you actually pay depend on your contract; check them with the provider.';
