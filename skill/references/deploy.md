# Deploy

`DEV deploy` shows the top 3 hosts for this project (`--all`: all 13) from facts read on each host's own page (date on the card). The user picks. `DEV deploy <host>` then writes what the host needs and prints a PREVIEW plan; `--prod` for production. Plan, yes, `DEV approve <id> --yes --code <code>` (the 6 letters on the plan card: they tie the yes to the plan the user saw).

| Host | Runs | Plan runs (preview) | Region | Back |
|---|---|---|---|---|
| `cloudrun` | this starter (server), Next.js, static | `gcloud run deploy <name> --source . --region asia-northeast3 --no-traffic --tag preview --update-env-vars <settings> --update-secrets NAME=NAME:latest` (first deploy: `--prod`, private unless `--public`; webhooks need `--public`) | Seoul | `deploy rollback cloudrun --to <revision>` |
| `azure-app` | server, Next.js | `az webapp up --sku F1 --location koreacentral` (F1: no preview slot) | Seoul | revert + push |
| `fly` | server (Dockerfile), Next.js | `fly deploy --app <name>-preview` | Tokyo nrt | `deploy rollback fly --to <image>` |
| `railway` | server | `railway up --ci --environment preview` | Singapore | dashboard |
| `render` | server | Git-connected; the workflow calls the deploy hook | Singapore | dashboard |
| `vercel` | Next.js, static | `vercel deploy` (`--prod`) | icn1 Seoul (functions) | `deploy rollback vercel` (Hobby: previous only) |
| `netlify` | static, Next.js | `netlify deploy --dir public` (`--prod`) | not stated | dashboard: Publish deploy |
| `cloudflare` | static | `wrangler pages deploy public --project-name=<name> --branch=preview` | edge | `wrangler rollback` / dashboard |
| `firebase` | static | `firebase hosting:channel:deploy preview` | CDN | `firebase hosting:clone` / console |
| `swa` | static | `swa deploy ./public --env preview` | global | revert + push |
| `amplify` | static, Next.js | connect the repo in the console; `--app-id --prod` starts a build | Seoul | console |
| `coolify` | anything (your server) | the workflow calls your Coolify webhook | your server | dashboard |
| `dokku` | anything (your server) | `git push dokku main` with `--prod` (add the remote yourself; outgoing commits are checked first) | your server | revert + push |
| `firebase-rules` | Firestore rules | `firebase deploy --only firestore:rules` | | |

## Files it writes (once; existing files are kept)
- `Dockerfile` + `.dockerignore` (container hosts): Node 22, production packages, runs as `node` (owns /app/data), `.env`, `data/` and `gha-creds-*.json` never in the image. `.gcloudignore` (Cloud Run), `.vercelignore` (Vercel), a `hosting` block in `firebase.json` (Firebase).
- `.github/workflows/deploy-<host>.yml`: tests first, then deploy on a push to main (no pull_request trigger, so no secrets reach PR code). The deploy job uses the `production` environment: in GitHub Settings, Environments, add the user as a required reviewer so each deploy waits for them. Tokens go through env, never on a command line. Actions pinned to a commit. Secrets by NAME only; the user adds each with `gh secret set NAME` (it asks for the value). For Cloud Run it uses Workload Identity Federation, no key file.
- `fly.toml` for Fly.io (region nrt).

## Secrets
Never on a command line you run, never in the repo. The user sets them in the host: `vercel env add NAME production --sensitive`, `gcloud secrets create NAME --data-file=-` then `--update-secrets`, `wrangler secret put NAME`, `fly secrets import`, or the dashboard. The plan lists the names.

## Before and after
`azure-app`, `dokku` and `amplify` have no separate preview here: plans need `--prod`.

Before: `DEV check` PASS, `npm test` PASS, the user logged in to the host (`gcloud auth login`, `vercel login`, `fly auth login` ...). A server with records in a local file (DB=json/sqlite) forgets them on restart on most hosts: pick a database first (`setup --records neon`, `supabase`, `firebase` ...).
After: open the preview link with the user, sign up, pay with mock or the provider's test checkout, see 결제 완료. Set `PUBLIC_URL` to the https address. Record it: `DEV care url https://...`.
