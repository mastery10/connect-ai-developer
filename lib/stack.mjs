// Open source this employee is built on (MMA style: each one does what it is best at). The kit calls their CLIs,
// installs their libraries into YOUR service when you pick them (exact versions), or writes workflows that use them.
// No code is copied from them. Licenses as GitHub shows them, stars on 2026-11-27. `use` = how; `role` = what for.
export const STACK = [
  // records and files: one interface each, many back ends
  {name: 'unstorage (unjs)', url: 'https://github.com/unjs/unstorage', license: 'MIT', stars: 2665, use: 'library', role: 'DB=kv: Redis, Upstash, MongoDB, Cosmos DB, Azure Table, Cloudflare KV, a folder; FILES=azure (Blob)'},
  {name: 'db0 (unjs)', url: 'https://github.com/unjs/db0', license: 'MIT', stars: 365, use: 'library', role: 'DB=sql: one SQL interface over Postgres, MySQL, libSQL/Turso and PGlite'},
  {name: 'FlyDrive', url: 'https://github.com/flydrive-js/core', license: 'MIT', stars: 183, use: 'library', role: 'FILES=s3 (R2, S3, B2, Supabase S3) and FILES=gcs; signed download links'},
  {name: 'PGlite (ElectricSQL)', url: 'https://github.com/electric-sql/pglite', license: 'Apache-2.0', stars: 16380, use: 'library', role: 'real Postgres inside Node (WebAssembly): Postgres on this computer with no server'},
  {name: 'node-postgres, mysql2, libsql-client, mongodb, ioredis, @upstash/redis', url: 'https://github.com/brianc/node-postgres', license: 'MIT / Apache-2.0 (mongodb)', stars: 13243, use: 'library', role: 'the drivers db0 and unstorage use, added only for the store you pick'},
  {name: 'AWS SDK v3, Google Cloud Storage, Azure SDK', url: 'https://github.com/aws/aws-sdk-js-v3', license: 'Apache-2.0 / Apache-2.0 / MIT', stars: 3688, use: 'library', role: 'the cloud clients under FlyDrive and unstorage'},
  {name: 'Supabase CLI', url: 'https://github.com/supabase/cli', license: 'MIT', stars: 2473, use: 'CLI', role: 'local Postgres, migrations, Row Level Security'},
  {name: 'Firebase CLI (firebase-tools)', url: 'https://github.com/firebase/firebase-tools', license: 'MIT', stars: 4493, use: 'CLI', role: 'Firestore + Storage emulators, rules, Hosting deploys'},
  // GitHub and repository care
  {name: 'CONNECT AI Browser (cab)', url: 'https://github.com/wonseokjung/connect-ai-browser', license: 'MIT (not bundled)', stars: 0, use: 'browser', role: 'GitHub without the CLI: your own signed-in browser fills github.com/new, reads Actions, issues, Dependabot and settings; changes only after your yes. Works as the agent developer, in its own space'},
  {name: 'Ego Lite (ego-browser)', url: 'https://lite.ego.app', license: 'free app (not bundled)', stars: 0, use: 'browser', role: 'the same browser route when CONNECT AI Browser is not installed'},
  {name: 'Git Credential Manager', url: 'https://github.com/git-ecosystem/git-credential-manager', license: 'MIT', stars: 0, use: 'CLI (yours)', role: 'git push signs in through your browser; the kit never sees a token'},
  {name: 'linkedom', url: 'https://github.com/WebReflection/linkedom', license: 'ISC', stars: 0, use: 'test only', role: 'reads the recorded GitHub pages in the tests'},
  {name: 'GitHub CLI (gh)', url: 'https://github.com/cli/cli', license: 'MIT', stars: 47234, use: 'CLI', role: 'repo create, push, PR, issue, release, merge (every write through the gate); care reads Actions and issues'},
  {name: 'Dependabot', url: 'https://github.com/dependabot/dependabot-core', license: 'MIT', stars: 5871, use: 'config', role: 'weekly update PRs for npm packages and Actions (.github/dependabot.yml)'},
  {name: 'CodeQL Action', url: 'https://github.com/github/codeql-action', license: 'MIT', stars: 1677, use: 'workflow', role: 'optional code scanning (github create --codeql)'},
  // deploy: each host's own CLI and Action
  {name: 'Google Cloud CLI + deploy-cloudrun, auth Actions', url: 'https://github.com/google-github-actions/deploy-cloudrun', license: 'Apache-2.0 (Actions)', stars: 614, use: 'CLI + workflow', role: 'Cloud Run, Seoul region'},
  {name: 'Vercel CLI', url: 'https://github.com/vercel/vercel', license: 'Apache-2.0', stars: 16677, use: 'CLI', role: 'Next.js and static deploys, rollback'},
  {name: 'Netlify CLI', url: 'https://github.com/netlify/cli', license: 'MIT', stars: 1937, use: 'CLI', role: 'static deploys, draft links'},
  {name: 'Wrangler + wrangler-action', url: 'https://github.com/cloudflare/workers-sdk', license: 'Apache-2.0', stars: 4752, use: 'CLI + workflow', role: 'Cloudflare Pages / Workers, rollback'},
  {name: 'Azure SWA CLI, Azure CLI, webapps-deploy', url: 'https://github.com/Azure/static-web-apps-cli', license: 'MIT', stars: 668, use: 'CLI + workflow', role: 'Static Web Apps, App Service (koreacentral)'},
  {name: 'flyctl + flyctl-actions', url: 'https://github.com/superfly/flyctl', license: 'Apache-2.0', stars: 1726, use: 'CLI + workflow', role: 'Fly.io deploys and releases'},
  {name: 'Railway CLI', url: 'https://github.com/railwayapp/cli', license: 'MIT', stars: 635, use: 'CLI', role: 'Railway deploys'},
  {name: 'action-hosting-deploy', url: 'https://github.com/FirebaseExtended/action-hosting-deploy', license: 'Apache-2.0', stars: 816, use: 'workflow', role: 'Firebase Hosting preview channels per PR'},
  {name: 'Coolify', url: 'https://github.com/coollabsio/coolify', license: 'Apache-2.0', stars: 66589, use: 'self-host', role: 'your own server, deploys by webhook from the workflow'},
  {name: 'Dokku + dokku/github-action', url: 'https://github.com/dokku/dokku', license: 'MIT', stars: 32239, use: 'self-host', role: 'your own server, git push to deploy'},
  // the bigger starter
  {name: 'Next.js', url: 'https://github.com/vercel/next.js', license: 'MIT', use: 'plan', role: 'the bigger starter (new --stack next)'},
  {name: 'Better Auth', url: 'https://github.com/better-auth/better-auth', license: 'MIT', use: 'plan', role: 'accounts for the Next.js starter'},
  {name: 'Stripe CLI', url: 'https://github.com/stripe/stripe-cli', license: 'Apache-2.0', use: 'CLI', role: 'test webhooks to this computer (stripe listen)'},
  // looked at, not used (and why)
  {name: 'Hyperswitch (Juspay)', url: 'https://github.com/juspay/hyperswitch', license: 'Apache-2.0', stars: 45926, use: 'not used', role: 'a payments switch you host yourself (Rust + Postgres + Redis): too heavy for one person\'s first service; a later option for routing between many providers'},
  {name: 'Open SaaS (Wasp)', url: 'https://github.com/wasp-lang/open-saas', license: 'MIT', stars: 16447, use: 'idea', role: 'how it lets you pick Stripe / Polar / Lemon Squeezy behind one interface; we do the same in plain Node'},
  {name: 'Drizzle ORM, Prisma, Kysely', url: 'https://github.com/drizzle-team/drizzle-orm', license: 'Apache-2.0 / Apache-2.0 / MIT', stars: 36399, use: 'not used', role: 'typed schemas: good for the Next.js starter; the small starter keeps (id, data) tables, so db0 is enough'},
  {name: 'PocketBase, Appwrite', url: 'https://github.com/pocketbase/pocketbase', license: 'MIT / BSD-3-Clause', stars: 61577, use: 'compare only', role: 'all-in-one backends on the storage card; not wired yet (PocketBase\'s repo says it has moved)'},
  {name: 'Renovate', url: 'https://github.com/renovatebot/renovate', license: 'AGPL-3.0', stars: 23278, use: 'idea', role: 'grouped update PRs: idea only (AGPL), Dependabot does the work'},
  {name: 'CapRover', url: 'https://github.com/caprover/caprover', license: 'not classified by GitHub', stars: 15210, use: 'not used', role: 'licence not clear from GitHub, so left out'},
  {name: 'MinIO, s3rver', url: 'https://github.com/minio/minio', license: 'AGPL-3.0 / MIT', use: 'not used', role: 'both repositories are archived; S3 code is tested with a fake client instead'},
];
