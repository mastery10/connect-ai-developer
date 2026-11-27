// Where a service can be deployed, with the facts read on each host's own page on CHECKED (`src`).
// fits: which projects it can run. static = files only; server = a long-running Node server (this starter);
// next = Next.js. A plan never carries a secret value: the person sets secrets in the host, by name, with the line in `secret`.
export const CHECKED = '2026-11-27';

export const TARGETS = [
  {id: 'cloudrun', name: 'Google Cloud Run', fits: ['server', 'next', 'static'], runs: 'google', cli: 'gcloud', login: 'gcloud auth login', free: 'ongoing', seoul: true,
    facts: 'each month at no cost: 2M requests, 180,000 vCPU-seconds, 360,000 GB-seconds (request-based billing); a build also uses Cloud Build and image storage',
    region: 'asia-northeast3 (Seoul)', secret: 'gcloud secrets create NAME --data-file=-   then deploy with --update-secrets NAME=NAME:latest',
    rollback: 'gcloud run services update-traffic SERVICE --to-revisions REVISION=100 --region REGION',
    src: 'https://docs.cloud.google.com/free/docs/free-cloud-features', docs: 'https://docs.cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration'},
  {id: 'vercel', name: 'Vercel', fits: ['next', 'static'], runs: 'vercel', cli: 'vercel', login: 'vercel login', free: 'ongoing', seoul: true,
    facts: 'Hobby ($0): 100 GB transfer, 1M function invocations, 100 deployments a day; over the limit you wait 30 days. Read the terms before you sell on Hobby',
    region: 'icn1 (Seoul) for functions; set it, the default is iad1', secret: 'vercel env add NAME production --sensitive   (it asks for the value)',
    rollback: 'vercel rollback   (Hobby: only to the previous production deploy)   vercel promote <url> undoes it',
    src: 'https://vercel.com/docs/plans/hobby', docs: 'https://vercel.com/docs/cli/rollback'},
  {id: 'netlify', name: 'Netlify', fits: ['static', 'next'], runs: 'any', cli: 'netlify', login: 'netlify login', free: 'ongoing', seoul: false,
    facts: 'Free: 300 credits a month (a production deploy is 15 credits, 1 GB bandwidth 20); unlimited deploy previews',
    region: 'not stated on the pages read', secret: 'netlify env:set NAME --secret --context production   (in the Netlify UI is safer: the value stays out of shell history)',
    rollback: 'dashboard: Deploys, open an earlier deploy, Publish deploy (no CLI command)',
    src: 'https://www.netlify.com/pricing/', docs: 'https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/'},
  {id: 'cloudflare', name: 'Cloudflare Pages', fits: ['static'], runs: 'cloudflare', cli: 'wrangler', login: 'wrangler login', free: 'ongoing', seoul: false,
    facts: 'Pages Free: 500 builds a month; Workers Free: 100,000 requests a day, 10 ms CPU each',
    region: 'global edge (no region to pick)', secret: 'wrangler secret put NAME   (it asks for the value)',
    rollback: 'wrangler rollback (Workers), or the Pages dashboard: Deployments, Rollback',
    src: 'https://developers.cloudflare.com/pages/platform/limits/', docs: 'https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/'},
  {id: 'firebase', name: 'Firebase Hosting', fits: ['static'], runs: 'google', cli: 'firebase', login: 'firebase login', free: 'ongoing', seoul: false,
    facts: 'Spark (free): 10 GB stored, 360 MB a day transfer',
    region: 'global CDN', secret: 'static files have no server secrets; keys stay in the server you call',
    rollback: 'console: Hosting, Release history, Roll back; or firebase hosting:clone SITE:VERSION_ID SITE:live',
    src: 'https://firebase.google.com/pricing', docs: 'https://firebase.google.com/docs/hosting/test-preview-deploy'},
  {id: 'swa', name: 'Azure Static Web Apps', fits: ['static'], runs: 'azure', cli: 'swa', login: 'swa login', free: 'ongoing', seoul: false,
    facts: 'Free (personal projects): 100 GB bandwidth a month, then the site stops being served; 3 preview environments, 500 MB',
    region: 'global static content', secret: 'Azure portal: the app, Environment variables',
    rollback: 'redeploy an earlier commit (git revert, then push)',
    src: 'https://learn.microsoft.com/en-us/azure/static-web-apps/plans', docs: 'https://learn.microsoft.com/en-us/azure/static-web-apps/static-web-apps-cli-deploy'},
  {id: 'azure-app', name: 'Azure App Service', fits: ['server', 'next'], runs: 'azure', cli: 'az', login: 'az login', free: 'ongoing', seoul: true,
    facts: 'F1 (free): 60 CPU minutes a day, 1 GB RAM, 1 GB storage; Azure says the free plan is not for production',
    region: 'koreacentral (Seoul)', secret: 'Azure portal: the app, Environment variables (App settings)',
    rollback: 'redeploy an earlier commit (git revert, then push); slots need a paid plan',
    src: 'https://azure.microsoft.com/en-us/pricing/details/app-service/linux/', docs: 'https://learn.microsoft.com/en-us/azure/app-service/quickstart-nodejs'},
  {id: 'amplify', name: 'AWS Amplify Hosting', fits: ['static', 'next'], runs: 'aws', cli: 'aws', login: 'aws configure sso', free: 'trial', seoul: true,
    facts: 'free tier for 12 months: 1,000 build minutes, 5 GB stored and 15 GB out a month, 500,000 SSR requests',
    region: 'ap-northeast-2 (Seoul)', secret: 'Amplify console: App settings, Environment variables (or Secrets)',
    rollback: 'Amplify console: redeploy an earlier build',
    src: 'https://aws.amazon.com/amplify/pricing/', docs: 'https://docs.aws.amazon.com/amplify/latest/userguide/getting-started.html'},
  {id: 'fly', name: 'Fly.io', fits: ['server', 'next', 'static'], runs: 'any', cli: 'fly', login: 'fly auth login', free: 'trial', seoul: false,
    facts: 'new accounts start on a Free plan with a small credit; after adding a card, $5 of usage a month. Read the page for today\'s numbers',
    region: 'no Seoul region; nearest nrt (Tokyo)', secret: 'fly secrets set NAME=...   (or fly secrets import < file, so the value stays out of shell history)',
    rollback: 'fly releases --image   then   fly deploy --image <an earlier image>',
    src: 'https://fly.io/docs/about/pricing/', docs: 'https://fly.io/docs/flyctl/releases/'},
  {id: 'railway', name: 'Railway', fits: ['server', 'next', 'static'], runs: 'any', cli: 'railway', login: 'railway login', free: 'trial', seoul: false,
    facts: 'Trial: $5 credit for 30 days, no card; Hobby $5 a month including $5 of usage',
    region: 'no Seoul; nearest Southeast Asia (Singapore)', secret: 'dashboard: the service, Variables',
    rollback: 'dashboard: Deployments, an earlier one, Redeploy',
    src: 'https://railway.com/pricing', docs: 'https://docs.railway.com/reference/deployment-regions'},
  {id: 'render', name: 'Render', fits: ['server', 'next', 'static'], runs: 'any', cli: 'render', login: 'render login', free: 'ongoing', seoul: false,
    facts: 'free web service: 512 MB, sleeps after 15 min without traffic (about 1 min to wake), 750 hours a month; not for production',
    region: 'no Seoul; nearest Singapore', secret: 'dashboard: the service, Environment',
    rollback: 'dashboard: Deploys, Rollback (it turns auto-deploy off)',
    src: 'https://render.com/docs/free', docs: 'https://render.com/docs/rollbacks'},
  {id: 'coolify', name: 'Coolify (your own server)', fits: ['server', 'next', 'static'], runs: 'self', cli: null, login: 'your Coolify dashboard', free: 'own', seoul: true,
    facts: 'open source (Apache-2.0), v4.7.9 on 2026-11-26; free software, you pay for the server',
    region: 'wherever your server is (a Seoul VPS works)', secret: 'Coolify dashboard: the app, Environment Variables',
    rollback: 'Coolify dashboard: Deployments, an earlier one, Redeploy',
    src: 'https://github.com/coollabsio/coolify', docs: 'https://coolify.io/docs/'},
  {id: 'dokku', name: 'Dokku (your own server)', fits: ['server', 'next', 'static'], runs: 'self', cli: 'git', login: 'ssh key on your server', free: 'own', seoul: true,
    facts: 'open source (MIT), v0.38.34 on 2026-10-30; git push to deploy; you pay for the server',
    region: 'wherever your server is', secret: 'on the server: dokku config:set APP NAME=...',
    rollback: 'git revert the bad commit, then push again (never a force push)',
    src: 'https://github.com/dokku/dokku', docs: 'https://dokku.com/docs/deployment/application-deployment/'},
];
export const target = (id) => TARGETS.find((t) => t.id === id);

// what is in the folder: a long-running server, Next.js, or only files
export function projectKind(files, pkg) {
  const deps = {...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {})};
  if (deps.next) return 'next';
  if (files.includes('server.mjs') || files.includes('server.js') || pkg?.scripts?.start) return 'server';
  return 'static';
}

export function topTargets({kind = 'server', runs = 'here', buyers = 'korea', budget = 'free'} = {}, n = 3) {
  const sc = (t) => {
    if (!t.fits.includes(kind)) return -99;
    let s = t.fits[0] === kind ? 2 : 0;
    if (t.runs === runs) s += 5;
    if ((buyers === 'korea' || buyers === 'both') && t.seoul) s += 2;
    if (budget === 'free') s += {ongoing: 2, own: 0, trial: -1}[t.free];
    if (runs !== 'self' && t.runs === 'self') s -= 2;
    return s;
  };
  return TARGETS.map((t, i) => [sc(t), i, t]).filter((x) => x[0] > -99).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, n).map((x) => x[2]);
}
