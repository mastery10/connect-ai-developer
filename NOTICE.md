# NOTICE

connect-ai-developer is made by CONNECT AI LAB. Its own code (bin/, lib/, skill/, templates/, tests/) is under the licence in LICENSE (MIT + Commons Clause). The service you make with `new` is yours: the files copied into your project from `templates/service` may be used, changed and sold as part of your own product without restriction. It has **no npm dependencies**: the server, accounts, database adapters, payment calls and webhook checks are written here on Node's own modules.

## Open source it works with (MMA style: each one does what it is best at)

None of these are copied into this package. The kit calls their command-line tools on your computer if you have them (through the approval gate for anything that leaves the computer), or points the agent at them.

| Project | Licence | How it is used |
|---|---|---|
| [GitHub CLI](https://github.com/cli/cli) | MIT | repo, push, PR, issue, release, merge. Called by approved plans |
| [GitHub MCP Server](https://github.com/github/github-mcp-server) | MIT | optional, for reading issues and PRs in the agent. Not included |
| [Next.js](https://github.com/vercel/next.js) | MIT | the bigger starter (`new --stack next`), installed by an approved plan |
| [Better Auth](https://github.com/better-auth/better-auth) | MIT | accounts for the Next.js starter, installed by an approved plan |
| [Firebase CLI](https://github.com/firebase/firebase-tools) | MIT | Firestore emulator and publishing rules |
| [Supabase CLI](https://github.com/supabase/cli) | MIT | local Postgres, migrations, Row Level Security |
| [Vercel CLI](https://github.com/vercel/vercel) | Apache-2.0 | preview deploys |
| [Azure Static Web Apps CLI](https://github.com/Azure/static-web-apps-cli) | MIT | static deploys |
| [Stripe CLI](https://github.com/stripe/stripe-cli) | Apache-2.0 | test webhooks forwarded to this computer |
| [Stripe AI toolkit](https://github.com/stripe/ai) · [Vercel agent skills](https://github.com/vercel-labs/agent-skills) | MIT | references the skill points at. Not included |
| Google Cloud CLI (`gcloud`) | its own terms | Cloud Run deploys. Not included |

## Payment providers

Toss Payments, Polar, PayPal, Stripe and Lemon Squeezy are called through their public REST APIs in test mode (sandbox base URLs are fixed in the code). The Toss Payments browser SDK is loaded from js.tosspayments.com on the payment page under Toss Payments' own terms; it is not included here. Fees shown by `providers` were read from each provider's own pricing page on 2026-11-26 and link to it. Using any provider for real payments needs your own account, contract and review with that provider.

## Example data

Every e-mail, password, key and amount in the tests and the demo is invented. Key-shaped strings are assembled at runtime and are not real keys.
