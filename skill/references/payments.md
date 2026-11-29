# Payments in test mode

Every provider here has the same three parts in `lib/payments/index.mjs`: create a checkout (server sets the amount), the return page, and the webhook (signature checked, each event once, amount must match). `DEV providers` prints fees with their source pages.

## Connecting a provider, step by step

| Provider | Keys into `.env` | Webhook | Products |
|---|---|---|---|
| Toss Payments | `DEV connect toss keys` (console, read) | `DEV connect toss webhook` (console form, saved on yes; https `PUBLIC_URL`) | prices live in `lib/plans.mjs` |
| PortOne | `DEV connect portone keys` (store id, TEST channel key); `PORTONE_API_SECRET` is pasted by the person; `PORTONE_TEST=1` set by the person | console only (결제 연동, version 2024-04-25) | `lib/plans.mjs` |
| PayPal | `DEV connect paypal keys` (or `paypal app` for a new sandbox app) | `DEV connect paypal webhook` (sandbox API plan, writes `PAYPAL_WEBHOOK_ID`) | `lib/plans.mjs` |
| Polar | `DEV connect polar token` | `DEV connect polar webhook` (sandbox API plan, writes `POLAR_WEBHOOK_SECRET`) | `DEV connect polar products` (one product per plan) |
| Paddle | `DEV connect paddle key` | `DEV connect paddle webhook` (sandbox API plan, writes `PADDLE_WEBHOOK_SECRET`) | `DEV connect paddle products` (`--tax-category saas`, `--interval once|month|year`) |
| Stripe | `DEV connect stripe keys` | deployed: `DEV connect stripe webhook` (test-mode API plan); on this computer: `DEV connect stripe listen` prints the CLI line, and the CLI shows its `whsec_` to the person | Stripe Checkout uses `lib/plans.mjs` |

Console steps run in the person's browser (see connect.md); API steps call the provider's sandbox or test-mode API with the key already in `.env`, as a plan, after the yes. Every API step lists first and makes nothing when the same webhook address or product already exists. Webhooks need an https `PUBLIC_URL`: deploy first.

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

## PortOne (포트원, V2: many Korean payment companies through one integration)
- Console: admin.portone.io. 결제 연동 > 채널 관리: add a channel whose 환경 is 테스트 for the PG the person picks (PG choice and any contract are theirs). `.env`: `PORTONE_STORE_ID`, `PORTONE_CHANNEL_KEY`, `PORTONE_API_SECRET` (V2 API Secret, shown once), optional `PORTONE_WEBHOOK_SECRET`, and `PORTONE_TEST=1`, which the person sets after checking that the channel is a test channel. Without it the server does not start.
- Flow: `/pay/portone/<order>` opens the PortOne browser SDK with the server's amount; the buyer pays in the PG's window; the server looks the payment up with the API and checks status, amount and currency before it counts. A webhook (Transaction.Paid) is verified, then looked up the same way.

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
- Refunds: the admin page refunds through the provider's API in test mode (Toss cancel, PortOne cancel, PayPal capture refund, Polar refund, Paddle adjustment, Stripe refund). The same refund always carries the same key, sent as the idempotency key where the provider takes one, and an amount above what is left is refused. Where the kit has no call (Lemon Squeezy, a partial Paddle refund) it is marked manual. See legal.md.
