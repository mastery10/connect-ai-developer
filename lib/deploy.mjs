// Deploy: pick a host from cards, then a plan that runs the host's own CLI only on approve.
//   deploy                       cards: the top 3 hosts for this project (deploy --all: all 13), with facts and sources
//   deploy <target>              writes what the host needs (Dockerfile, a GitHub Actions deploy workflow), then a PREVIEW plan
//   deploy <target> --prod       the same, for production
//   deploy rollback <target>     a plan (or the dashboard steps) to go back to the version before
// Keys are never put on a command line or in the repository: the person sets them in the host, by name.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {makePlan} from './gate.mjs';
import {checkOutgoing} from './check.mjs';
import {readEnvFile} from './keys.mjs';
import {TARGETS, target, projectKind, topTargets, CHECKED} from './targets.mjs';
import {PROVIDERS} from '../templates/service/lib/payments/index.mjs';

export {TARGETS, CHECKED};
const has = (bin) => !!bin && spawnSync(bin, ['--version'], {encoding: 'utf8'}).status === 0;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 49) || 'app';
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function inspect(dir) {
  dir = path.resolve(dir);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const pkg = readJson(path.join(dir, 'package.json'));
  const setup = readJson(path.join(dir, '.connect-ai-dev', 'setup.json'));
  const env = {...readEnvFile(path.join(dir, '.env')), ...readEnvFile(path.join(dir, '.env.local'))};
  return {dir, files, pkg, kind: projectKind(files, pkg), answers: setup?.answers || {}, env, name: slug(pkg?.name || path.basename(dir))};
}

// the names of the secrets this project uses (never the values)
export function secretNames(env) {
  return Object.keys(env).filter((k) => env[k] && /KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL|_URI$|CLIENT_ID/.test(k) && !/^(S3_REGION|PADDLE_PRICE_ID.*|POLAR_PRODUCT_ID.*|LEMONSQUEEZY_.*_ID)$/.test(k) && !/^(pglite:|file:)/.test(env[k]));
}

// ---- files the host needs, written into the project (they get committed with it) ----
const DOCKERFILE = `# Made by connect-ai-developer. One small image: Node 22, production packages only, not run as root.
FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --ignore-scripts; else npm install --omit=dev --ignore-scripts; fi
COPY --chown=node:node . .
RUN mkdir -p /app/data && chown node:node /app/data
ENV NODE_ENV=production HOST=0.0.0.0
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
`;
const DOCKERIGNORE = '.env\n.env.*\n!.env.example\nnode_modules\ndata\n.git\n.connect-ai-dev\ngha-creds-*.json\n*.pem\n*.key\n';
// what `gcloud run deploy --source .` and `vercel` upload: never .env, local data, or the GitHub Actions Google credentials file
const GCLOUDIGNORE = '.gcloudignore\n.git\n.gitignore\n' + DOCKERIGNORE;
const CONTAINER = ['cloudrun', 'fly', 'railway', 'render', 'coolify', 'dokku'];

// pinned to a commit, like ci.yml; Dependabot (github-actions) keeps them current
const A = {
  checkout: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
  node: 'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0',
  gauth: 'google-github-actions/auth@7c6bc770dae815cd3e89ee6cdf493a5fab2cc093 # v3.0.0',
  run: 'google-github-actions/deploy-cloudrun@2028e2d7d30a78c6910e0632e48dd561b064884d # v3.0.1',
  wrangler: 'cloudflare/wrangler-action@953926a2e2182532811c01a25e53647d93bf07c0 # v4.1.3',
  swa: 'Azure/static-web-apps-deploy@1a947af9992250f3bc2e68ad0754c0b0c11566c9 # v1',
  webapp: 'azure/webapps-deploy@02a81bead70021f5284939794bcec79c271ab383 # v3.0.8',
  fly: 'superfly/flyctl-actions/setup-flyctl@dfdfedc86b296f5e5384f755a18bf400409a15d0 # v1.4',
  firebase: 'FirebaseExtended/action-hosting-deploy@500ac625ca2dd40cbd15f7659af953801858032a # v0.11.0',
  dokku: 'dokku/github-action@cc7dec1d2b9fed249a14ae462bc953bba436f78c # v1.10.0',
};

// one workflow per host. Tests run first; a deploy needs them green. Secrets come from the repository's
// Actions secrets (the person adds them with gh secret set NAME, which asks for the value).
export function workflow(id, {name = 'app', region = 'asia-northeast3', outDir = 'public'} = {}) {
  const head = (secrets) => `# Deploys to ${target(id).name} after the tests pass. Made by connect-ai-developer.
# One-time: add these repository secrets yourself (gh secret set NAME asks for the value): ${secrets.join(', ') || 'none'}
name: Deploy (${target(id).name})
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
concurrency:
  group: deploy-\${{ github.ref }}
  cancel-in-progress: false
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: ${A.checkout}
        with:
          persist-credentials: false
      - uses: ${A.node}
        with:
          node-version: 22
      - run: if [ -f package-lock.json ]; then npm ci --ignore-scripts; else npm install --ignore-scripts; fi
      - run: npm test
  deploy:
    needs: test
    runs-on: ubuntu-latest
    # GitHub, Settings, Environments, production: add yourself as a required reviewer to approve each deploy there too
    environment: production
`;
  const co = `      - uses: ${A.checkout}\n        with:\n          persist-credentials: false\n`;
  const W = {
    cloudrun: () => head(['GCP_WORKLOAD_IDENTITY_PROVIDER', 'GCP_SERVICE_ACCOUNT', 'GCP_PROJECT']) + `    permissions:
      contents: read
      id-token: write
    steps:
${co}      - uses: ${A.gauth}
        with:
          workload_identity_provider: \${{ secrets.GCP_WORKLOAD_IDENTITY_PROVIDER }}
          service_account: \${{ secrets.GCP_SERVICE_ACCOUNT }}
      - uses: ${A.run}
        with:
          service: ${name}
          region: ${region}
          project_id: \${{ secrets.GCP_PROJECT }}
          source: ./
`,
    vercel: () => head(['VERCEL_TOKEN', 'VERCEL_ORG_ID', 'VERCEL_PROJECT_ID']) + `    env:
      VERCEL_ORG_ID: \${{ secrets.VERCEL_ORG_ID }}
      VERCEL_PROJECT_ID: \${{ secrets.VERCEL_PROJECT_ID }}
      VERCEL_TOKEN: \${{ secrets.VERCEL_TOKEN }}
    steps:
${co}      - uses: ${A.node}
        with:
          node-version: 22
      # the token comes from the environment, not the command line
      - run: npx --yes vercel@latest pull --yes --environment=production
      - run: npx --yes vercel@latest build --prod
      - run: npx --yes vercel@latest deploy --prebuilt --prod
`,
    netlify: () => head(['NETLIFY_AUTH_TOKEN', 'NETLIFY_SITE_ID']) + `    steps:
${co}      - uses: ${A.node}
        with:
          node-version: 22
      - run: npx --yes netlify-cli@latest deploy --dir ${outDir} --prod
        env:
          NETLIFY_AUTH_TOKEN: \${{ secrets.NETLIFY_AUTH_TOKEN }}
          NETLIFY_SITE_ID: \${{ secrets.NETLIFY_SITE_ID }}
`,
    cloudflare: () => head(['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) + `    steps:
${co}      - uses: ${A.wrangler}
        with:
          apiToken: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: pages deploy ${outDir} --project-name=${name} --branch=main
`,
    firebase: () => head(['FIREBASE_SERVICE_ACCOUNT', 'FIREBASE_PROJECT_ID']) + `    steps:
${co}      - uses: ${A.firebase}
        with:
          repoToken: \${{ secrets.GITHUB_TOKEN }}
          firebaseServiceAccount: \${{ secrets.FIREBASE_SERVICE_ACCOUNT }}
          projectId: \${{ secrets.FIREBASE_PROJECT_ID }}
          channelId: \${{ github.event_name == 'push' && 'live' || '' }}
`,
    swa: () => head(['AZURE_STATIC_WEB_APPS_API_TOKEN']) + `    steps:
${co}      - uses: ${A.swa}
        with:
          azure_static_web_apps_api_token: \${{ secrets.AZURE_STATIC_WEB_APPS_API_TOKEN }}
          action: upload
          app_location: ${outDir}
          skip_app_build: true
`,
    'azure-app': () => head(['AZURE_WEBAPP_PUBLISH_PROFILE']) + `    steps:
${co}      - uses: ${A.webapp}
        with:
          app-name: ${name}
          publish-profile: \${{ secrets.AZURE_WEBAPP_PUBLISH_PROFILE }}
          package: .
`,
    amplify: () => null, // Amplify builds on push by itself once the repository is connected in its console
    fly: () => head(['FLY_API_TOKEN']) + `    steps:
${co}      - uses: ${A.fly}
      - run: flyctl deploy --remote-only
        env:
          FLY_API_TOKEN: \${{ secrets.FLY_API_TOKEN }}
`,
    railway: () => head(['RAILWAY_TOKEN']) + `    steps:
${co}      - uses: ${A.node}
        with:
          node-version: 22
      - run: npx --yes @railway/cli@latest up --ci --service ${name}
        env:
          RAILWAY_TOKEN: \${{ secrets.RAILWAY_TOKEN }}
`,
    render: () => head(['RENDER_DEPLOY_HOOK_URL']) + `    steps:
      # the deploy hook URL is a secret: Render, the service, Settings, Deploy Hook
      # the hook URL is read from stdin (-K -), so it never appears in a process list
      - run: |
          printf 'url = "%s"\\n' "$HOOK" | curl -fsS -X POST -K -
        env:
          HOOK: \${{ secrets.RENDER_DEPLOY_HOOK_URL }}
`,
    coolify: () => head(['COOLIFY_WEBHOOK', 'COOLIFY_TOKEN']) + `    steps:
      # Coolify: the app, Webhooks, Deploy Webhook; the token from Keys & Tokens, API tokens (deploy only)
      - run: |
          printf 'url = "%s"\\nheader = "Authorization: Bearer %s"\\n' "$HOOK" "$TOKEN" | curl -fsS -K -
        env:
          HOOK: \${{ secrets.COOLIFY_WEBHOOK }}
          TOKEN: \${{ secrets.COOLIFY_TOKEN }}
`,
    dokku: () => head(['DOKKU_GIT_REMOTE_URL', 'DOKKU_SSH_PRIVATE_KEY']) + `    steps:
      - uses: ${A.checkout}
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: ${A.dokku}
        with:
          git_remote_url: \${{ secrets.DOKKU_GIT_REMOTE_URL }}
          ssh_private_key: \${{ secrets.DOKKU_SSH_PRIVATE_KEY }}
`,
  };
  return W[id] ? W[id]() : null;
}

// write what the host needs. Returns the files written (existing ones are kept as they are).
export function prepareDeploy(dir, id, {region} = {}) {
  const p = inspect(dir), t = target(id);
  if (!t) throw new Error(`Deploy target: ${TARGETS.map((x) => x.id).join(', ')}`);
  const wrote = [];
  const put = (rel, text) => { const f = path.join(p.dir, rel); if (fs.existsSync(f) || text == null) return; fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, text); wrote.push(rel); };
  if (CONTAINER.includes(id) && p.kind === 'server' && fs.existsSync(path.join(p.dir, 'server.mjs'))) { put('Dockerfile', DOCKERFILE); put('.dockerignore', DOCKERIGNORE); }
  if (id === 'cloudrun') put('.gcloudignore', GCLOUDIGNORE);
  if (id === 'vercel') put('.vercelignore', DOCKERIGNORE);
  if (id === 'firebase') {
    const fj = path.join(p.dir, 'firebase.json');
    const j = fs.existsSync(fj) ? JSON.parse(fs.readFileSync(fj, 'utf8')) : {};
    if (!j.hosting) { j.hosting = {public: fs.existsSync(path.join(p.dir, 'public')) ? 'public' : '.', ignore: ['firebase.json', '**/.*', '**/node_modules/**', 'data/**']}; fs.writeFileSync(fj, JSON.stringify(j, null, 2) + '\n'); wrote.push('firebase.json (hosting)'); }
  }
  const outDir = fs.existsSync(path.join(p.dir, 'public')) ? 'public' : '.';
  put(`.github/workflows/deploy-${id}.yml`, workflow(id, {name: p.name, region: region || (id === 'cloudrun' ? 'asia-northeast3' : undefined), outDir}));
  if (id === 'fly' && !fs.existsSync(path.join(p.dir, 'fly.toml'))) put('fly.toml', `# fly.toml: nrt = Tokyo (no Seoul region). Made by connect-ai-developer.\napp = "${p.name}"\nprimary_region = "nrt"\n\n[http_service]\n  internal_port = 3000\n  force_https = true\n  auto_stop_machines = "stop"\n  auto_start_machines = true\n  min_machines_running = 0\n`);
  return {wrote, kind: p.kind};
}

// the plan: commands of the host's own CLI, preview unless --prod. Nothing runs until approve.
export function planDeploy(dir, id, {prod = false, pub = false, service, region, project, appId, branch = 'main'} = {}) {
  dir = path.resolve(dir);
  const t = target(id) || (id === 'firebase-rules' ? {id, name: 'Firestore rules', cli: 'firebase', login: 'firebase login', fits: ['server', 'static', 'next']} : null);
  if (!t) throw new Error(`Deploy target: ${TARGETS.map((x) => x.id).join(', ')}, firebase-rules`);
  const p = inspect(dir);
  const name = slug(service || p.name);
  const lines = [];
  // no separate preview on these: say so, and plan it only as production
  if (!prod && ['azure-app', 'dokku', 'amplify'].includes(id)) throw new Error(`${t.name} has no separate preview here: this deploy changes the live app. Plan it with --prod if that is what you want.`);
  if (!t.fits.includes(p.kind)) lines.push(`does not fit as is: this project is ${p.kind === 'server' ? 'a long-running Node server' : p.kind}; ${t.name} runs ${t.fits.join(' / ')}. ${p.kind === 'server' ? 'For this starter: cloudrun, fly, render, railway, azure-app, coolify or dokku.' : ''}`.trim());
  if (t.facts) lines.push(`free: ${t.facts} (read ${CHECKED}: ${t.src})`);
  if (t.region) lines.push(`region: ${t.region}`);
  if (t.cli && t.cli !== 'git' && !has(t.cli)) lines.push(`${t.cli} is not installed here. You install it and log in yourself (${t.login}) before approving.`);
  const secrets = secretNames(p.env);
  if (secrets.length && t.secret) lines.push(`secrets, set by you in the host, never sent by this plan: ${secrets.join(', ')}. How: ${t.secret}`);
  const pays = String(p.env.PAYMENTS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const empty = pays.flatMap((x) => (PROVIDERS[x]?.needs || []).filter((k) => !p.env[k]));
  if (empty.length) lines.push(`still empty in .env: ${empty.join(', ')}. Deployed, the service will not start until you set these TEST keys in the host.`);
  const localDb = /^(json|sqlite)$/.test(p.env.DB || 'json') || (p.env.DB === 'sql' && /^pglite:/.test(p.env.DATABASE_URL || '')) || (p.env.DB === 'kv' && (p.env.KV_DRIVER || 'fs') === 'fs');
  if (p.kind === 'server' && localDb && !['dokku', 'coolify'].includes(id)) lines.push(`records are in a local folder (${p.env.DB === 'sql' ? 'PGlite' : 'DB=' + (p.env.DB || 'json')}): this host can forget them on restart. Pick a database first: setup --records neon (or supabase, firebase ...)`);
  if (p.kind === 'server' && (p.env.FILES || 'local') === 'local' && !['dokku', 'coolify'].includes(id)) lines.push('uploads are in data/uploads on the server: pick a file store first (setup --records ... --files r2).');
  let commands, where;
  switch (id) {
    case 'cloudrun': {
      const r = region || 'asia-northeast3';
      // settings that are not secret go as env vars; secrets by NAME from Secret Manager (you create them: gcloud secrets create NAME --data-file=-)
      const conf = ['APP_NAME', 'DB', 'FILES', 'PAYMENTS', 'CURRENCY', 'KV_DRIVER', 'S3_REGION', 'S3_BUCKET', 'S3_ENDPOINT', 'GCS_BUCKET', 'SUPABASE_URL', 'POLAR_SERVER', 'PAYPAL_ENV', 'LEMONSQUEEZY_TEST_MODE', 'TIME_ZONE'].filter((k) => p.env[k] && !/[,=\n]/.test(p.env[k]));
      const sec = secretNames(p.env);
      // a preview keeps the service's current access setting; only a production plan sets it
      commands = [['gcloud', 'run', 'deploy', name, '--source', '.', '--region', r, ...(project ? ['--project', project] : []), ...(prod ? [pub ? '--allow-unauthenticated' : '--no-allow-unauthenticated'] : ['--no-traffic', '--tag', 'preview']), ...(conf.length ? ['--update-env-vars', conf.map((k) => `${k}=${p.env[k]}`).join(',')] : []), ...(sec.length ? ['--update-secrets', sec.map((k) => `${k}=${k}:latest`).join(',')] : [])]];
      if (prod && !pub) lines.push('private: payment providers cannot reach /webhooks/* on a private service. For real test checkouts plan it with --public.');
      where = `Cloud Run service ${name} in ${r}${project ? ' (project ' + project + ')' : ''}, ${!prod ? 'access unchanged' : pub ? 'open to everyone' : 'only signed-in Google accounts you allow'}, ${prod ? 'this version gets all of its traffic' : 'tagged preview, no traffic moved'}`;
      if (!prod) lines.push('a brand-new service cannot start with no traffic: for the very first deploy, plan it with --prod (it stays private unless you add --public).');
      break;
    }
    case 'vercel': commands = [['vercel', 'deploy', ...(prod ? ['--prod'] : [])]]; where = `Vercel ${prod ? 'PRODUCTION (your real domain)' : 'preview (a separate link, your live site is untouched)'}`; break;
    case 'netlify': { const d = fs.existsSync(path.join(dir, 'public')) ? 'public' : '.'; commands = [['netlify', 'deploy', '--dir', d, ...(prod ? ['--prod'] : [])]]; where = `Netlify ${prod ? 'production' : 'draft link (production untouched)'}`; break; }
    case 'cloudflare': { const d = fs.existsSync(path.join(dir, 'public')) ? 'public' : '.'; commands = [['wrangler', 'pages', 'deploy', d, `--project-name=${name}`, `--branch=${prod ? branch : 'preview'}`]]; where = `Cloudflare Pages project ${name}, ${prod ? 'production branch ' + branch : 'preview branch'}`; break; }
    case 'firebase': commands = [prod ? ['firebase', 'deploy', '--only', 'hosting', ...(project ? ['--project', project] : [])] : ['firebase', 'hosting:channel:deploy', 'preview', ...(project ? ['--project', project] : [])]]; where = `Firebase Hosting ${prod ? 'live site' : 'preview channel (its own link)'}`; break;
    case 'firebase-rules':
      if (!fs.existsSync(path.join(dir, 'firestore.rules'))) throw new Error('No firestore.rules in this folder.');
      commands = [['firebase', 'deploy', '--only', 'firestore:rules', ...(project ? ['--project', project] : [])]];
      where = `Firestore rules of ${project || 'the Firebase project linked to this folder'}`;
      lines.push('rules take effect for every user of that database at once.');
      break;
    case 'swa': { const d = fs.existsSync(path.join(dir, 'public')) ? './public' : '.'; commands = [['swa', 'deploy', d, '--env', prod ? 'production' : 'preview']]; where = `Azure Static Web Apps, ${prod ? 'production' : 'preview environment'} (${d})`; break; }
    case 'azure-app': commands = [['az', 'webapp', 'up', '--name', name, '--runtime', 'NODE:22-lts', '--sku', 'F1', '--location', region || 'koreacentral']]; where = `Azure App Service ${name} in ${region || 'koreacentral'} (F1 free plan; no preview slot on F1)`; if (!prod) lines.push('F1 has no preview slots: this deploy is the live app.'); break;
    case 'amplify':
      if (!appId) { commands = []; where = 'AWS Amplify: connect the GitHub repository once in the Amplify console (it builds every push to main). Then: deploy amplify --app-id <id> to start a build from here.'; break; }
      commands = [['aws', 'amplify', 'start-job', '--app-id', appId, '--branch-name', branch, '--job-type', 'RELEASE', '--region', region || 'ap-northeast-2']]; where = `AWS Amplify app ${appId}, branch ${branch}`; break;
    case 'fly': commands = [['fly', 'deploy', ...(prod ? [] : ['--app', `${name}-preview`])]]; where = `Fly.io ${prod ? 'app ' + name : 'a separate preview app ' + name + '-preview (create it once: fly apps create ' + name + '-preview)'}, region nrt (Tokyo)`; break;
    case 'railway': commands = [['railway', 'up', '--ci', ...(prod ? [] : ['--environment', 'preview'])]]; where = `Railway, ${prod ? 'production environment' : 'environment "preview" (make it once in the dashboard)'}`; break;
    case 'render': commands = []; where = 'Render deploys from GitHub: connect the repository once in the dashboard (New, Web Service). Every push to main deploys; pull requests can get preview instances. The workflow file added here calls the deploy hook after tests pass.'; break;
    case 'coolify': commands = []; where = 'Coolify (your server): add the GitHub repository as an application once in your Coolify dashboard. The workflow file added here deploys after tests pass on main.'; break;
    case 'dokku': {
      const rem = spawnSync('git', ['remote', 'get-url', 'dokku'], {cwd: dir, encoding: 'utf8'});
      if (rem.status !== 0) throw new Error('No git remote "dokku". Add it once yourself: git remote add dokku dokku@<your-server>:' + name);
      const out = checkOutgoing(dir, `refs/heads/${branch}`);
      if (out.length) throw Object.assign(new Error(`Not planned: the commits that would go to Dokku contain ${out.map((x) => x.code + ' ' + x.file).join(', ')}.`), {check: {findings: out}});
      commands = [['git', 'push', 'dokku', `refs/heads/${branch}:refs/heads/main`]]; where = `Dokku on your server (${rem.stdout.trim().replace(/@.*:/, '@•••:')}), app ${name}`; break;
    }
    default: throw new Error('unknown target');
  }
  if (!commands.length) {
    return {id: null, kind: 'deploy', title: `deploy to ${t.name}`, where, lines, commands: [], manual: true};
  }
  lines.push(`go back: ${t.rollback || 'deploy rollback ' + id}`);
  return makePlan(dir, {kind: 'deploy', title: `deploy to ${t.name}${prod ? ' (production)' : ' (preview)'}`, where, lines, commands});
}

// back to the version before. A plan where the host has a CLI for it; the dashboard steps where it does not.
export function planRollback(dir, id, {to, service, region, project} = {}) {
  dir = path.resolve(dir);
  const t = target(id);
  if (!t) throw new Error(`Deploy target: ${TARGETS.map((x) => x.id).join(', ')}`);
  const p = inspect(dir), name = slug(service || p.name);
  let commands = [];
  if (id === 'vercel') commands = [['vercel', 'rollback', ...(to ? [to] : [])]];
  if (id === 'cloudrun') { if (!to) throw new Error('Which revision? deploy rollback cloudrun --to <revision>   (list: gcloud run revisions list --service ' + name + ')'); commands = [['gcloud', 'run', 'services', 'update-traffic', name, '--to-revisions', `${to}=100`, '--region', region || 'asia-northeast3', ...(project ? ['--project', project] : [])]]; }
  if (id === 'cloudflare' && to) commands = [['wrangler', 'rollback', to]];
  if (id === 'fly') { if (!to) throw new Error('Which image? deploy rollback fly --to <image>   (list: fly releases --image)'); commands = [['fly', 'deploy', '--image', to]]; }
  if (id === 'firebase' && to) commands = [['firebase', 'hosting:clone', to, `${to.split(':')[0]}:live`]];
  if (!commands.length) return {id: null, manual: true, title: `go back on ${t.name}`, where: t.rollback, lines: [], commands: []};
  return makePlan(dir, {kind: 'deploy', title: `roll back ${t.name}`, where: t.rollback, lines: ['moves traffic back; nothing is deleted'], commands, needsCheck: false});
}

export {topTargets, target, inspect as project};
