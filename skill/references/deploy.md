# Deploy

All deploys are plans (`DEV deploy <target>`), preview first. Keys are not passed on the command line; the user sets them in the host's secret settings.

| Target | For | Plan runs |
|---|---|---|
| `cloudrun` | this starter (a Node server) | `gcloud run deploy <name> --source . --region asia-northeast3 --no-allow-unauthenticated --no-traffic --tag preview` (first deploy: `--prod`) |
| `vercel` | Next.js apps | `vercel deploy` (preview link); `--prod` for the real domain |
| `swa` | static pages | `swa deploy ./public --env preview` |
| `firebase` | Firestore rules | `firebase deploy --only firestore:rules` |

Before a deploy: `DEV check` PASS, `npm test` PASS, the user logged in to the host (`gcloud auth login`, `vercel login`, `swa login`, `firebase login`).

After: open the preview link, sign up, pay with mock or the provider's test checkout, see 결제 완료 on the dashboard. Set `PUBLIC_URL` to the https address so cookies are Secure and return URLs are right.

To undo: Cloud Run keeps old revisions (move traffic back in the console or `gcloud run services update-traffic`, as a plan); Vercel keeps old deployments (Instant Rollback in the dashboard). Tell the user how before the first production deploy.
