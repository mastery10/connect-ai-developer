# my-service

Made with [connect-ai-developer](https://github.com/wonseokjung/connect-ai-developer). Sign-up (email, or Kakao, Naver, Google), pricing, dashboard, a database, payments and refunds in test mode, and legal page frames with a business footer. No npm packages.

```bash
npm start        # http://127.0.0.1:3000
npm test         # sign up, mock payment, webhooks, social login, refunds, legal pages, all offline
```

| File | What |
|---|---|
| `server.mjs` | pages and routes: `/`, `/pricing`, `/signup`, `/login`, `/dashboard`, `/checkout`, `/pay/toss/<order>`, `/pay/portone/<order>`, `/pay/return/<provider>`, `/webhooks/<provider>`, `/auth/<kakao\|naver\|google>/start` and `/callback`, `/orders/<id>/refund-request`, `/admin`, `/terms`, `/privacy`, `/refund-policy` |
| `lib/plans.mjs` | your plans and prices (the only place a price lives) |
| `lib/payments/index.mjs` | mock, Toss Payments, PortOne, Polar, Paddle, PayPal, Stripe, Lemon Squeezy, all in test mode, with refunds |
| `lib/webhooks.mjs` | signature checks |
| `lib/auth.mjs` | accounts and sessions |
| `lib/oauth.mjs` | Kakao, Naver and Google login (OAuth 2.0 code flow, state, PKCE for Google) |
| `lib/legal-pages.mjs` | the legal pages and the footer, from `legal/` |
| `lib/store.mjs` | json, sqlite, firestore (emulator), supabase, sql, kv |
| `legal/` | `business.json` and the page frames (when you add them: `connect-ai-developer` writes them, you fill them) |
| `.env` | settings and TEST keys. Never commit it |

## PortOne (포트원)

One integration for many Korean payment companies (PG). The buyer pays in PortOne's window on `/pay/portone/<order>`; then the server asks PortOne (`GET https://api.portone.io/payments/{paymentId}`, header `Authorization: PortOne <V2 API Secret>`) and marks the order paid only when PortOne says `PAID`, the store is yours and `amount.total` equals the order. A `Transaction.Paid` webhook (`PORTONE_WEBHOOK_SECRET`, Standard Webhooks) is checked the same way: signature first, then the lookup.

Test or live is a setting of the channel, not of the key, so the keys cannot show it. Add a channel with 환경 테스트 in the PortOne console (결제 연동, 채널 관리), put its channel key in `PORTONE_CHANNEL_KEY`, and only then set `PORTONE_TEST=1` yourself. A payment PortOne reports from a LIVE channel is refused anyway. Source: https://developers.portone.io/opi/ko/integration/ready/readme?v=v2 and https://developers.portone.io/opi/ko/integration/start/v2/checkout?v=v2

## Social login

A button shows once both keys of a provider are in `.env`. `LOGINS=kakao,google` keeps only the ones you name. A missing key never stops the server; that button just is not there.

| Provider | Keys | Where | Callback to register |
|---|---|---|---|
| Kakao | `KAKAO_CLIENT_ID` (the REST API key), `KAKAO_CLIENT_SECRET` | Kakao Developers, your app, platform keys. Turn Kakao Login on | `<address>/auth/kakao/callback` |
| Naver | `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET` | Naver Developers, application, Naver Login, PC web | `<address>/auth/naver/callback` |
| Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Auth Platform, Clients, Web application (scopes openid email profile) | `<address>/auth/google/callback` |

`<address>` is `PUBLIC_URL` when set, else `http://127.0.0.1:3000` on this computer. It is never taken from the request.

How accounts are matched:

- A login seen before signs in to its account.
- A new login with an email the provider says is verified (Google `email_verified`; Kakao `is_email_verified` and `is_email_valid`) makes an account with that email. Naver does not say, so its email is not used.
- If that verified email already has an account, nothing is joined on its own: the person signs in the way they did before, then connects the login from 내 계정.
- An account made by a social login has no password; it signs in only through that login.

Before launch, replace the plain buttons with each provider's official button design (Naver asks that its button design not be changed). Until then: Naver lets only the app's admins and testers sign in before it reviews the app, a Google client in Testing lets only its test users in, and Kakao gives the email only to a business app (without it, a Kakao account here has no email).

## Refunds

The buyer presses 환불 요청 on a paid order in 내 계정. An admin (an email in `ADMIN_EMAILS`) refunds on `/admin`, in full or in part; never more than what was paid minus what is already refunded. For everyone else `/admin` does not exist (404).

| Provider | Refund call (test / sandbox only) | Result |
|---|---|---|
| mock | none | 환불 완료 (테스트) at once |
| Toss Payments | `POST /v1/payments/{paymentKey}/cancel`, Idempotency-Key | done |
| PayPal | `POST /v2/payments/captures/{capture_id}/refund` (sandbox), PayPal-Request-Id | done or 환불 처리 중 |
| Stripe | `POST /v1/refunds` on the payment_intent, Idempotency-Key, test keys only | done or 환불 처리 중 |
| PortOne | `POST /payments/{paymentId}/cancel` with `currentCancellableAmount` (what is left by this service's records), test channel only | done or 환불 처리 중 |
| Polar | `POST /v1/refunds/` (sandbox); Polar keeps its fee | 환불 처리 중 until Polar finishes |
| Paddle | `POST /adjustments` (sandbox), full refunds; Paddle may review a refund first | 환불 처리 중; a partial refund is 대시보드에서 직접 환불 |
| Lemon Squeezy | none | 대시보드에서 직접 환불 |

A refund the provider refuses leaves the order as it was, and `/admin` shows why. A pending refund still counts against what is left, so it cannot be refunded twice; check its end in the provider's dashboard.

## Legal pages

`connect-ai-developer` can write `legal/`: `business.json` (상호, 대표자 성명, 사업자등록번호, 통신판매업 신고번호 and 신고기관, 영업소 주소, 전화번호, 전자우편주소, 호스팅서비스 제공자, 개인정보 보호책임자) and the frames of 이용약관, 개인정보처리방침, 환불정책 (`.en.md` too for buyers abroad). Each section names the article of law it comes from, with a law.go.kr link. Every fact about your business is a blank you fill: it shows on the page as a marked `[채워 주세요: ...]` until you do, and the server says how many are left when it starts. `{{company_name}}` in a page takes its value from `business.json`. A line inside `<!-- -->` is a note for you and never shows on the page.

These are frames, not legal advice. Read every line, fill every blank, delete the draft line at the top, and ask a lawyer where you need one. Paddle reviews your domain before you can sell: the three pages must be reachable from the site and the terms must name your legal business name.

## Going live

This starter refuses live keys on purpose. Going live is your own step: finish the provider's review or contract, set live keys in your host's secret settings (not in this folder), remove the test-mode guard in `lib/env.mjs` knowingly, and test one real small payment yourself. The refund calls point at the test and sandbox addresses on purpose too.
