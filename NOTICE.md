# NOTICE

connect-ai-developer is made by CONNECT AI LAB. Its own code (bin/, lib/, skill/, templates/, tests/) is under the licence in LICENSE (MIT + Commons Clause). The service you make with `new` is yours: the files copied into your project from `templates/service` may be used, changed and sold as part of your own product without restriction. The kit itself has **no runtime npm dependencies** (its devDependencies are only for its own tests). The small starter runs on Node's own modules; when you pick a cloud database or file store, the kit adds only that library to YOUR service's package.json, at an exact version, and `npm install` fetches it from npm under its own licence.

## Open source it works with (MMA style: each one does what it is best at)

None of these are copied into this package. The kit calls their command-line tools on your computer if you have them (through the approval gate for anything that leaves the computer), adds their libraries to the service you make when you pick them, writes GitHub Actions workflows that use their Actions (pinned to a commit), or points the agent at them.

| Project | Licence | How it is used |
|---|---|---|
| [unstorage](https://github.com/unjs/unstorage) (unjs) | MIT | `DB=kv` (Redis, Upstash, MongoDB, Cosmos DB, Azure Table, Cloudflare KV, a folder) and `FILES=azure`. Added to your service when picked |
| [db0](https://github.com/unjs/db0) (unjs) | MIT | `DB=sql`: one SQL interface over Postgres, MySQL, libSQL/Turso and PGlite. Added when picked |
| [FlyDrive](https://github.com/flydrive-js/core) | MIT | `FILES=s3` (R2, S3, B2, Supabase S3) and `FILES=gcs`. Added when picked |
| [PGlite](https://github.com/electric-sql/pglite) (ElectricSQL) | Apache-2.0 | Postgres inside Node for local work. Added when picked |
| [node-postgres](https://github.com/brianc/node-postgres), [mysql2](https://github.com/sidorares/node-mysql2), [libsql-client](https://github.com/tursodatabase/libsql-client-ts), [ioredis](https://github.com/redis/ioredis), [@upstash/redis](https://github.com/upstash/redis-js) | MIT | drivers under db0 / unstorage, added only for your pick |
| [MongoDB Node driver](https://github.com/mongodb/node-mongodb-native), [AWS SDK v3](https://github.com/aws/aws-sdk-js-v3), [Google Cloud Storage](https://github.com/googleapis/google-cloud-node) | Apache-2.0 | cloud clients, added only for your pick |
| [Azure SDK for JS](https://github.com/Azure/azure-sdk-for-js) | MIT | Cosmos DB, Table, Blob clients, added only for your pick |
| [Dependabot](https://github.com/dependabot/dependabot-core), [CodeQL Action](https://github.com/github/codeql-action) | MIT | config and an optional workflow written into the repository |
| [Netlify CLI](https://github.com/netlify/cli), [Railway CLI](https://github.com/railwayapp/cli), [Azure CLI](https://github.com/Azure/azure-cli) | MIT | deploy plans |
| [Wrangler](https://github.com/cloudflare/workers-sdk), [flyctl](https://github.com/superfly/flyctl) | Apache-2.0 | deploy plans |
| [google-github-actions](https://github.com/google-github-actions/deploy-cloudrun), [wrangler-action](https://github.com/cloudflare/wrangler-action), [flyctl-actions](https://github.com/superfly/flyctl-actions), [action-hosting-deploy](https://github.com/FirebaseExtended/action-hosting-deploy) | Apache-2.0 | used by the generated deploy workflows |
| [static-web-apps-deploy](https://github.com/Azure/static-web-apps-deploy), [webapps-deploy](https://github.com/Azure/webapps-deploy), [dokku/github-action](https://github.com/dokku/github-action) | MIT | used by the generated deploy workflows |
| [Coolify](https://github.com/coollabsio/coolify) | Apache-2.0 | self-host target (your server), deployed by webhook |
| [Dokku](https://github.com/dokku/dokku) | MIT | self-host target (your server), git push |
| [GitHub CLI](https://github.com/cli/cli) | MIT | repo, push, PR, issue, release, merge. Called by approved plans |
| [Neon CLI](https://github.com/neondatabase/neonctl), [Turso CLI](https://github.com/tursodatabase/turso-cli), and the Firebase CLI, Google Cloud CLI and Wrangler listed here | see each project | `backend setup`: create a project or database and read its connection info into `.env`, after your yes. Not bundled |
| [ELDO](https://eldobrowser.com) (cab) | MIT, not bundled | the browser route, first choice: GitHub, the console recipes (`connect`), competitor pages (`research`), registrar pages (`domain`). Your own signed-in browser, driven through `cab nodejs` as the agent `developer`, one new space per run; sign-ins and payments are handed to you with its gold banner |
| [Ego Lite](https://lite.ego.app) (ego-browser) | free app, not bundled | the browser route to GitHub (v0.3): your own signed-in browser, driven through `ego-browser nodejs`, one task space per run |
| [Git Credential Manager](https://github.com/git-ecosystem/git-credential-manager) | MIT | recommended for `git push`: sign-in happens in your browser. Not bundled; you install it |
| [linkedom](https://github.com/WebReflection/linkedom) | ISC | dev dependency: the tests read recorded GitHub pages with it. Not shipped to your service |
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

## Public services it calls (no SDK, plain HTTPS)

RDAP through the IANA bootstrap list (data.iana.org) for domain search; Porkbun's public pricing API, and its DNS API with your keys; the Cloudflare API with your DNS token; the Resend API with your key; Google and Cloudflare DNS over HTTPS to check records. The PortOne browser SDK is loaded from cdn.portone.io on the PortOne payment page under PortOne's own terms; it is not included here.

## Read for ideas, no code taken (v0.4)

[Open SaaS](https://github.com/wasp-lang/open-saas) (MIT): one interface for several payment providers. [create-t3-app](https://github.com/t3-oss/create-t3-app) (MIT): one installer per feature, the shape of `add` and `adopt`. [Next.js SaaS Starter](https://github.com/nextjs/saas-starter) (MIT): a short `.env`. [Better Auth](https://github.com/better-auth/better-auth) (MIT) and [Auth.js](https://github.com/nextauthjs/next-auth) (ISC): their Kakao and Naver endpoints, checked against the official docs. [portone-sample](https://github.com/portone-io/portone-sample): the return page and the webhook end in the same server lookup. [tosspayments-sample](https://github.com/tosspayments/tosspayments-sample) (MIT): the amount is compared before confirm. [Polar](https://github.com/polarsource/polar) (Apache-2.0): refunds checked against what is left, several partial refunds. [SaaS Boilerplate](https://github.com/apptension/saas-boilerplate) (MIT): an admin refund screen. Repositories without a licence were read for ideas only.

## Looked at, not used

[Renovate](https://github.com/renovatebot/renovate) (AGPL-3.0): ideas only. [Hyperswitch](https://github.com/juspay/hyperswitch) (Apache-2.0): a payments switch you host yourself, too heavy for a first service. [Open SaaS](https://github.com/wasp-lang/open-saas) (MIT): the idea of several payment providers behind one interface, done here in plain Node, no code taken. [Drizzle](https://github.com/drizzle-team/drizzle-orm), [Prisma](https://github.com/prisma/prisma), [Kysely](https://github.com/kysely-org/kysely): typed ORMs, a fit for the Next.js starter later. [PocketBase](https://github.com/pocketbase/pocketbase) (MIT), [Appwrite](https://github.com/appwrite/appwrite) (BSD-3-Clause): on the storage card for comparison, not connected yet. [CapRover](https://github.com/caprover/caprover): licence not classified by GitHub, left out. [MinIO](https://github.com/minio/minio) (AGPL-3.0) and s3rver: archived.

## Payment providers

Toss Payments, PortOne, Polar, Paddle, PayPal, Stripe and Lemon Squeezy are called through their public REST APIs in test mode (sandbox base URLs are fixed in the code; PortOne runs only with a test channel and `PORTONE_TEST=1`). The Toss Payments browser SDK is loaded from js.tosspayments.com on the payment page under Toss Payments' own terms; it is not included here. Fees, free tiers and regions shown by `providers`, `compare` and `deploy` were read from each provider's own page on 2026-11-27 (PayPal: 2026-11-26, its site refused an automated read on 2026-11-27) and link to it. The v0.4 facts (backends, payment console menus, registrars, DNS presets, legal articles) were read on 2026-11-29 and carry their links. Where a page could not be read, the card says so instead of a number. Using any provider for real payments needs your own account, contract and review with that provider.

## Example data

Every e-mail, password, key and amount in the tests and the demo is invented. Key-shaped strings are assembled at runtime and are not real keys.
