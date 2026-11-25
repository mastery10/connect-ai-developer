# Payments in test mode

Every provider here has the same three parts in `lib/payments/index.mjs`: create a checkout (server sets the amount), the return page, and the webhook (signature checked, each event once, amount must match). `DEV providers` prints fees with their source pages.

## Toss Payments (원, Korean cards)
- Keys: developers.tosspayments.com → 내 개발정보 → test client key (`test_ck_` or `test_gck_`) and test secret key (`test_sk_` or `test_gsk_`). The user copies them into `.env` as `TOSS_CLIENT_KEY` and `TOSS_SECRET_KEY`.
- Flow: `/pay/toss/<order>` shows the Toss payment widget (SDK v2, client key). The buyer pays in Toss's window and comes back to `/pay/return/toss` with `paymentKey`, `orderId`, `amount`. The server checks order id and amount, then calls the confirm API with the secret key. Only `DONE` counts. A virtual account (가상계좌) stays pending until the deposit; check it in the Toss dashboard, or turn virtual accounts off in the widget for this starter.
- Real payments need a contract and review with Toss Payments. That is the user's step.

## Polar (dollars, digital products, merchant of record)
- Sandbox: sandbox.polar.sh (separate account and organization). Create one product per plan with the same price as `lib/plans.mjs` (`POLAR_PRODUCT_ID_STARTER`, `POLAR_PRODUCT_ID_PRO`; `POLAR_PRODUCT_ID` is the fallback), an access token, and a webhook endpoint pointing at `<your url>/webhooks/polar` with event `order.paid`. `.env`: `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, `POLAR_PRODUCT_ID`, `POLAR_SERVER=sandbox`.
- Webhooks follow Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature`), with the secret's own bytes as the key, the way Polar's SDK does it. The order's `subtotal_amount` must equal the plan price; a discount code shows up as amount_mismatch for the user to look at.
- Webhooks need a public URL. On this computer use a tunnel the user runs (for example `cloudflared tunnel --url http://127.0.0.1:3000`), or test after a preview deploy.

## PayPal (sandbox)
- developer.paypal.com → Apps & Credentials → Sandbox → create app → client id and secret into `.env` (`PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV=sandbox`). Sandbox buyer accounts are under Testing Tools → Sandbox Accounts.
- Flow: the server creates an order (Orders v2), the buyer approves on PayPal, comes back to `/pay/return/paypal`, the server captures and checks the captured amount. The base URL is the sandbox one in the code on purpose.

## Stripe (test mode)
- Korea is not on Stripe's direct sign-up list; this is for users with a business in a supported country.
- Dashboard in test mode → Developers → API keys → `sk_test_...` into `STRIPE_SECRET_KEY`. Webhooks on this computer: `stripe listen --forward-to 127.0.0.1:3000/webhooks/stripe` prints a `whsec_...` for `STRIPE_WEBHOOK_SECRET`. Test card 4242 4242 4242 4242, any future date, any CVC.

## Lemon Squeezy (existing stores only)
- New sign-ups are closed and the service is announced to end on 2027-03-31. Use it only to move an existing store. Test mode toggle in the dashboard; `LEMONSQUEEZY_TEST_MODE=1`. One variant per plan (`LEMONSQUEEZY_VARIANT_ID_PRO` ...). A checkout that does not come back with `test_mode: true` is not used, and a webhook without test mode is refused.

## Mock
- No account. `/mock-pay/<order>` and a signed webhook to itself, the same code path a real provider uses. `MOCK_WEBHOOK_SECRET` is made for you in `.env`.

## Rules the code already keeps (keep them when you change it)
- The page sends `plan` and `provider`, never an amount. `lib/plans.mjs` is the price list.
- `markPaid` checks `livemode` (refuses live events), the amount in major or minor units (KRW has no decimals), and the currency.
- `events` table: one row per provider event id, written after the event was handled; a repeat returns `duplicate`. Paid is final. One server process handles one order at a time; with several instances, move this into one database transaction.
- An order is handled only by its own provider, and a return link can confirm a payment but never fail one.
- Webhook routes read the raw body before any parsing; signatures are compared in constant time.
