// Payment providers and storage: what each is good for, how its test mode works, and the public facts as published.
// Every number was read from the provider's own page on CHECKED (the page is in `links`). They change: open the page
// before you decide. Nothing here is an estimate; where a page could not be read, the entry says so.
export const CHECKED = '2026-11-27';

export const PROVIDERS_INFO = [
  {id: 'mock', name: 'Mock', region: 'test', fits: 'learning and tests on this computer; no account at all', fee: 'none', tax: '-', korea: '-', test: 'always (it is not a real provider)', links: {}},
  {id: 'toss', name: 'Toss Payments', region: 'korea', fits: 'Korean customers paying in 원 (cards, bank transfer, easy pay)',
    fee: '신용·체크카드 일반 3.4%, 계좌이체 2.0% (최저 건당 200원), 가상계좌 건당 400원, 부가세 10% 별도. 가입비 220,000원(최초 1회), 연관리비 110,000원(계약 형태에 따라 다름)',
    tax: 'you file it (you are the seller)', korea: 'yes: a Korean business, contract and review',
    test: 'test keys (test_ck_ / test_sk_) work before any contract',
    links: {fees: 'https://www.tosspayments.com/about/fee', docs: 'https://docs.tosspayments.com/guides/v2/get-started/payment-products', webhook: 'https://docs.tosspayments.com/guides/v2/webhook'}},
  {id: 'polar', name: 'Polar', region: 'world', mor: true, fits: 'digital products and subscriptions sold worldwide',
    fee: 'Starter 5% + 50¢ (no monthly fee), cards issued outside the US +1.5%; Pro $20/mo 3.8% + 40¢; payouts carry Stripe payout fees',
    tax: 'Polar handles it (merchant of record)', korea: 'yes: South Korea is on the payout country list (Stripe Connect Express)',
    test: 'separate sandbox at sandbox.polar.sh, API sandbox-api.polar.sh, its own token',
    links: {fees: 'https://polar.sh/docs/merchant-of-record/fees', countries: 'https://polar.sh/docs/merchant-of-record/supported-countries', docs: 'https://polar.sh/docs/integrate/sandbox'}},
  {id: 'paddle', name: 'Paddle', region: 'world', mor: true, fits: 'software and digital products sold worldwide',
    fee: '5% + 50¢ per checkout transaction, no monthly fee',
    tax: 'Paddle handles it (merchant of record)', korea: 'not on Paddle\'s unsupported country list (Korea is not named either way)',
    test: 'sandbox at sandbox-vendors.paddle.com, API sandbox-api.paddle.com, keys start pdl_sdbx_',
    links: {fees: 'https://www.paddle.com/pricing', countries: 'https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle', docs: 'https://developer.paddle.com/webhooks/signature-verification'}},
  {id: 'paypal', name: 'PayPal', region: 'world', fits: 'buyers abroad who already use PayPal',
    fee: 'paypal.com refused an automated read on 2026-11-27, so not re-checked today. Read on 2026-11-26: 4.40% + USD $0.30 for commercial payments from abroad (Korean business account). Toss Payments lists PayPal through Toss at 4.0% + 0.3 USD + conversion and withdrawal 2.5%',
    tax: 'you file it (you are the seller)', korea: 'yes: Korean business accounts exist',
    test: 'sandbox app plus sandbox buyer and seller accounts',
    links: {fees: 'https://www.paypal.com/kr/business/paypal-business-fees', docs: 'https://developer.paypal.com/api/rest/webhooks/'}},
  {id: 'stripe', name: 'Stripe', region: 'world', fits: 'a business registered in a Stripe country',
    fee: 'US: 2.9% + 30¢ domestic cards, +1.5% international cards, +1% currency conversion',
    tax: 'you file it (Stripe Tax is extra)', korea: 'no: South Korea is not on Stripe\'s sign-up country list',
    test: 'test mode keys (sk_test_) and test cards; webhooks with the Stripe CLI (stripe listen)',
    links: {fees: 'https://stripe.com/us/pricing', countries: 'https://stripe.com/global', docs: 'https://docs.stripe.com/testing'}},
  // added after the others (so the card numbers above stay the same); read on its own date
  {id: 'portone', name: 'PortOne', region: 'korea', checked: '2026-11-29', fits: 'Korean customers through the payment company (PG) you contract with; several PGs behind one integration',
    fee: 'PortOne\'s own fee (read 2026-11-29): Free 월 순거래액 5,000만원 미만 이용료 무료; Growth 1 100,000원/월 (5천만원 ~ 1억원 미만), Growth 2 300,000원/월 (1억원 ~ 5억원 미만), Growth 3 500,000원/월 (5억원 이상); 부가세 별도. The PG\'s own fee is not on this page: it comes from your PG contract',
    tax: 'you file it (you are the seller)', korea: 'yes: a Korean business and a contract with each PG for live payments',
    test: 'a channel whose 환경 is 테스트 (a test store id from the PG, or a shared public one), before any PG contract; test or live is the channel\'s setting, not the key\'s, so this kit asks you to set PORTONE_TEST=1 yourself',
    links: {fees: 'https://www.portone.io/pricing', docs: 'https://developers.portone.io/opi/ko/integration/start/v2/checkout?v=v2', test: 'https://developers.portone.io/opi/ko/integration/ready/readme?v=v2', webhook: 'https://developers.portone.io/opi/ko/integration/webhook/readme-v2?v=v2'}},
  {id: 'lemonsqueezy', name: 'Lemon Squeezy', region: 'world', mor: true, closed: true, fits: 'existing stores only',
    fee: '5% + 50¢; outside the US +1.5%, PayPal +1.5%, subscriptions +0.5%',
    tax: 'Lemon Squeezy (merchant of record)', korea: 'no new sign-ups: closed. It stops processing on 2027-03-31; stores move to Stripe Managed Payments',
    test: 'test mode in an existing store',
    links: {fees: 'https://docs.lemonsqueezy.com/help/getting-started/fees', end: 'https://docs.lemonsqueezy.com/migration/faq'}},
];

// one place for records (DB) and files (uploads)
export const STORAGE_INFO = [
  {id: 'local', name: 'This computer', fits: 'learning, a first version, one small server',
    what: 'records in SQLite (Node 22.13+, else a file), uploads in data/uploads', free: 'free, nothing to sign up for',
    local: 'runs as is', care: 'a server like Cloud Run forgets local files on restart: pick another one before you deploy', links: {}},
  {id: 'firebase', name: 'Firebase', fits: 'Google stack, real-time apps, mobile apps',
    what: 'Firestore + Cloud Storage, security rules (deny by default)', free: 'Spark: Firestore 1 GiB stored, 50K reads and 20K writes a day. Cloud Storage needs the Blaze plan since 2026-02-03 (no-cost up to 5 GB-months in us-central1, us-west1, us-east1)',
    local: 'Firebase emulators (Firebase CLI + Java 11 or newer)', care: 'Blaze is pay as you go: set a budget alert',
    links: {pricing: 'https://firebase.google.com/pricing', storage: 'https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024', emulators: 'https://firebase.google.com/docs/emulator-suite/install_and_configure'}},
  {id: 'supabase', name: 'Supabase', fits: 'SQL (Postgres), dashboards, reports',
    what: 'Postgres + Storage, Row Level Security on every table, a private bucket', free: 'Free: 500 MB database, 1 GB files, 2 active projects; paused after 1 week without activity',
    local: 'supabase start (needs Docker or a Docker-compatible runtime)', care: 'the service-role key stays on the server only',
    links: {pricing: 'https://supabase.com/pricing', local: 'https://supabase.com/docs/guides/local-development/cli/getting-started', storage: 'https://supabase.com/docs/guides/storage/security/access-control'}},
  {id: 'r2', name: 'Cloudflare R2', fits: 'many or large files (images, PDFs), downloads to the world',
    what: 'files in R2 (S3 API, region auto), records in SQLite', free: 'Free each month: 10 GB-month stored, 1M Class A and 10M Class B operations; egress free',
    local: 'any S3-compatible server; tested here against s3rver (MIT)', care: 'records stay in SQLite: for several servers, pair it with Supabase or Firebase',
    links: {pricing: 'https://developers.cloudflare.com/r2/pricing/', s3: 'https://developers.cloudflare.com/r2/api/s3/api/'}},
];

export const ADVICE = 'Korean cards in 원: Toss Payments. Digital products to the world: Polar or Paddle (they handle sales tax). You can pick both. Real approval, payout and the fee you actually pay depend on your contract; check them with the provider.';
