# my-service

Made with [connect-ai-developer](https://github.com/wonseokjung/connect-ai-developer). Sign-up, pricing, dashboard, a database and payments in test mode. No npm packages.

```bash
npm start        # http://127.0.0.1:3000
npm test         # sign up, mock payment, forged / wrong-amount / duplicate webhooks, live keys refused
```

| File | What |
|---|---|
| `server.mjs` | pages and routes: `/`, `/pricing`, `/signup`, `/login`, `/dashboard`, `/checkout`, `/pay/return/<provider>`, `/webhooks/<provider>` |
| `lib/plans.mjs` | your plans and prices (the only place a price lives) |
| `lib/payments/index.mjs` | mock, Toss Payments, Polar, PayPal, Stripe, Lemon Squeezy, all in test mode |
| `lib/webhooks.mjs` | signature checks |
| `lib/auth.mjs` | accounts and sessions |
| `lib/store.mjs` | json, sqlite, firestore (emulator), supabase |
| `.env` | settings and TEST keys. Never commit it |

## Going live

This starter refuses live keys on purpose. Going live is your own step: finish the provider's review or contract, set live keys in your host's secret settings (not in this folder), remove the test-mode guard in `lib/env.mjs` knowingly, and test one real small payment yourself.
