// The backend picker: where a service keeps its records, files and (maybe) accounts, as cards with facts and sources,
// then the setup. Official CLI first: the kit checks the CLI is there and signed in (signing in is the person's step),
// then makes ONE plan of the real CLI commands. Anything that costs money, links billing, accepts terms or sets a
// database password is never in a plan: it is a line for the person, with the console page.
// Connection details come back through `dev-step env-from`: one whitelisted read command, its output parsed in memory
// and written to .env by putEnv. The value is never printed, logged, put in a result or in an error.
// The store facts themselves live in lib/storage.mjs (one place); this file adds what the picker needs beyond them.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {recordById, fileById} from './storage.mjs';
import {card} from './setup.mjs';
import {makePlan} from './gate.mjs';
import {putEnv, envLine} from './envfile.mjs';
import {scrub} from './privacy.mjs';
import {gold, dimmed, white, soft, para} from './banner.mjs';

export const CHECKED = '2026-11-29';
export const BACKEND_STEPS = ['env-from'];
const CMD = () => process.env.CONNECT_AI_CMD || 'npx connect-ai-developer';

// the official pages each fact below was read on (2026-11-29)
export const SRC = {
  firebasePricing: 'https://firebase.google.com/pricing',
  firebasePlans: 'https://firebase.google.com/docs/projects/billing/firebase-pricing-plans',
  firebaseCli: 'https://firebase.google.com/docs/cli',
  firestoreLocations: 'https://firebase.google.com/docs/firestore/locations',
  gcpFree: 'https://docs.cloud.google.com/free/docs/free-cloud-features',
  runLocations: 'https://docs.cloud.google.com/run/docs/locations',
  gcloudFirestore: 'https://docs.cloud.google.com/sdk/gcloud/reference/firestore/databases/create',
  gcloudProjects: 'https://docs.cloud.google.com/sdk/gcloud/reference/projects/create',
  gcloudBilling: 'https://docs.cloud.google.com/sdk/gcloud/reference/billing/projects/describe',
  gcloudInstall: 'https://cloud.google.com/sdk/docs/install',
  cloudSqlRun: 'https://cloud.google.com/sql/docs/postgres/connect-run',
  supabasePricing: 'https://supabase.com/pricing',
  supabaseRegions: 'https://supabase.com/docs/guides/platform/regions',
  supabaseCli: 'https://supabase.com/docs/reference/cli/supabase-projects-api-keys',
  supabaseInstall: 'https://supabase.com/docs/guides/local-development/cli/getting-started',
  neonPricing: 'https://neon.com/pricing',
  neonRegions: 'https://neon.com/docs/introduction/regions',
  neonCli: 'https://neon.com/docs/reference/cli-projects',
  neonInstall: 'https://neon.com/docs/reference/cli-install',
  tursoPricing: 'https://turso.tech/pricing',
  tursoCli: 'https://docs.turso.tech/cli/db/create',
  tursoInstall: 'https://docs.turso.tech/cli/installation',
  tursoGroups: 'https://docs.turso.tech/cli/group/create',
  d1Pricing: 'https://developers.cloudflare.com/d1/platform/pricing/',
  wranglerD1: 'https://developers.cloudflare.com/workers/wrangler/commands/d1/',
  wranglerGeneral: 'https://developers.cloudflare.com/workers/wrangler/commands/general/',
  r2Start: 'https://developers.cloudflare.com/r2/get-started/',
};

// a fact that already sits in lib/storage.mjs, by id (records or files)
const rec = (id) => { const e = recordById(id); return {text: e.facts, src: e.src}; };
const fil = (id) => { const e = fileById(id); return {text: e.facts, src: e.src}; };

const FS_REGIONS = ['asia-northeast3', 'asia-northeast1', 'asia-southeast1', 'us-central1', 'us-east1', 'europe-west1', 'nam5', 'eur3'];
const NEON_REGIONS = ['aws-us-east-1', 'aws-us-east-2', 'aws-us-west-2', 'aws-eu-central-1', 'aws-eu-west-2', 'aws-ap-southeast-1', 'aws-ap-southeast-2', 'aws-sa-east-1'];
const D1_REGIONS = ['apac', 'weur', 'eeur', 'wnam', 'enam', 'oc'];
const SUPABASE_REGIONS = ['us-west-1', 'us-west-2', 'us-east-1', 'us-east-2', 'ca-central-1', 'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-central-2', 'eu-north-1', 'ap-south-1', 'ap-southeast-1', 'ap-northeast-1', 'ap-northeast-2', 'ap-southeast-2', 'sa-east-1'];

// login: the CLI command the PERSON runs in their own terminal. whoami: a read-only check, its output never shown.
const CLI = {
  firebase: {name: 'Firebase CLI', bins: ['firebase'], install: 'npm install -g firebase-tools (Node 18 or newer)', login: 'firebase login', whoami: ['login:list'],
    signedIn: (r) => r.status === 0 && /Logged in as/.test(r.stdout || ''), src: SRC.firebaseCli},
  gcloud: {name: 'Google Cloud CLI (gcloud)', bins: ['gcloud'], install: 'the installer on ' + SRC.gcloudInstall, login: 'gcloud auth login', whoami: ['auth', 'list', '--filter=status:ACTIVE', '--format=value(account)'],
    signedIn: (r) => r.status === 0 && String(r.stdout || '').trim().length > 0, src: SRC.gcloudInstall},
  supabase: {name: 'Supabase CLI', bins: ['supabase'], install: 'brew install supabase/tap/supabase, or npm install supabase --save-dev and then npx supabase (Node 20 or newer)', login: 'supabase login', whoami: ['whoami'],
    signedIn: (r) => r.status === 0 && !/not logged in|access token not provided/i.test((r.stdout || '') + (r.stderr || '')), src: SRC.supabaseInstall},
  neon: {name: 'Neon CLI', bins: ['neon', 'neonctl'], install: 'npm i -g neon@latest (Node 20.19 or newer), or brew install neonctl', login: 'neon auth', whoami: ['me', '-o', 'json'],
    signedIn: (r) => r.status === 0, src: SRC.neonInstall},
  turso: {name: 'Turso CLI', bins: ['turso'], install: 'brew install tursodatabase/tap/turso (macOS); Linux and Windows (inside WSL): the install script on ' + SRC.tursoInstall, login: 'turso auth login', whoami: ['auth', 'whoami'],
    signedIn: (r) => r.status === 0 && !/not logged in|no user logged/i.test((r.stdout || '') + (r.stderr || '')), src: SRC.tursoInstall},
  wrangler: {name: 'Wrangler (Cloudflare)', bins: ['wrangler'], local: 'wrangler', install: 'npm i -D wrangler in the project, then npx wrangler', login: 'npx wrangler login', whoami: ['whoami'],
    signedIn: (r) => r.status === 0 && /You are logged in/i.test(r.stdout || '') && !/not authenticated/i.test((r.stdout || '') + (r.stderr || '')), src: SRC.wranglerGeneral},
};

// region: what the provider publishes about Seoul / Korea. seoul: true | false | null (not stated)
// limit: what this kit's service cannot do with it yet (it is still listed: the card says so)
export const BACKENDS = [
  {id: 'firebase', name: 'Firebase (Firestore, Authentication, Hosting)', kind: 'managed', records: 'firebase', files: 'firebase', runs: ['google', 'any'], store: 'firebase',
    auth: {text: 'Firebase Authentication: 50K monthly active users at no cost. This service keeps its own accounts (email, Kakao, Naver, Google)', src: SRC.firebasePricing}, managedAuth: true,
    free: [rec('firebase'), {text: 'Hosting: 10 GB stored and 360 MB a day of transfer at no cost', src: SRC.firebasePricing}, {text: 'Spark: no payment information needed for the no-cost products', src: SRC.firebasePlans}],
    paid: [{text: 'Blaze is pay as you go; upgrading links a Cloud Billing account. Cloud Storage for Firebase is not on Spark', src: SRC.firebasePlans}],
    region: {text: 'Firestore has a Seoul location (asia-northeast3); the location cannot be changed after the database is made', src: SRC.firestoreLocations, seoul: true},
    limit: recordById('firebase').limit, cli: 'firebase', regions: FS_REGIONS, defaultRegion: {korea: 'asia-northeast3', world: 'nam5', both: 'asia-northeast3'},
    env: ['FIREBASE_PROJECT_ID', 'GOOGLE_CLOUD_PROJECT'], console: 'https://console.firebase.google.com/',
    human: ['First time on Firebase: open the console once and accept the terms yourself.', 'Files on Firebase need Blaze: linking a billing account is yours, in the console.']},
  {id: 'cloudrun-firestore', name: 'Cloud Run + Firestore (Native mode)', kind: 'managed', records: 'firebase', files: 'gcs', runs: ['google'], store: 'firebase', billingFirst: true,
    auth: {text: 'the service\'s own accounts (email, Kakao, Naver, Google)', src: ''},
    free: [{text: 'Cloud Run free tier (request-based billing): 2 million requests, 360,000 GB-seconds of memory and 180,000 vCPU-seconds a month', src: SRC.gcpFree},
      {text: 'Firestore free tier: 1 GiB of storage per project; 50,000 reads, 20,000 writes and 20,000 deletes a day per project', src: SRC.gcpFree}],
    paid: [{text: 'A Google Cloud billing account is required to access the Free Tier', src: SRC.gcpFree}, {text: 'Seoul (asia-northeast3) is listed under Tier 2 Cloud Run pricing', src: SRC.runLocations}],
    region: {text: 'Cloud Run and Firestore both list Seoul (asia-northeast3)', src: SRC.runLocations, seoul: true},
    limit: recordById('firebase').limit, cli: 'gcloud', regions: FS_REGIONS, defaultRegion: {korea: 'asia-northeast3', world: 'nam5', both: 'asia-northeast3'},
    env: ['GOOGLE_CLOUD_PROJECT', 'FIREBASE_PROJECT_ID'], console: 'https://console.cloud.google.com/',
    human: ['Link a billing account to the project yourself (console, Billing).', 'First time on Google Cloud: accept the terms in the console yourself.']},
  {id: 'cloudrun-sql', name: 'Cloud Run + Cloud SQL for PostgreSQL', kind: 'managed', records: 'cloud-sql', files: 'gcs', runs: ['google'], store: 'cloud-sql', billingFirst: true, paidFirst: true,
    auth: {text: 'the service\'s own accounts (email, Kakao, Naver, Google)', src: ''},
    free: [rec('cloud-sql')],
    paid: [{text: 'Cloud SQL is not in the Free Tier list; Google offers a 30-day free trial instance', src: SRC.gcpFree}, {text: 'A Google Cloud billing account is required, also for the Cloud Run free tier', src: SRC.gcpFree}],
    region: {text: 'Cloud Run lists Seoul (asia-northeast3), Tier 2. Cloud SQL regions: not read on 2026-11-29, see the console when you create the instance', src: SRC.runLocations, seoul: true},
    cli: 'gcloud', env: ['CLOUD_SQL_CONNECTION_NAME', 'GOOGLE_CLOUD_PROJECT'], console: 'https://console.cloud.google.com/sql/instances',
    human: ['Create the Cloud SQL for PostgreSQL instance in the console yourself: it is billed (not in the Free Tier).', 'Set the database user password yourself and paste DATABASE_URL into .env. Cloud Run reaches the instance over a Unix socket at /cloudsql/<connection name>.', 'Link a billing account to the project yourself (console, Billing).']},
  {id: 'supabase', name: 'Supabase (Postgres, Storage, Auth)', kind: 'managed', records: 'supabase', files: 'supabase', runs: ['any', 'vercel', 'self'], store: 'supabase',
    auth: {text: 'Supabase Auth: 50,000 monthly active users on Free. This service keeps its own accounts and stores records in Supabase', src: SRC.supabasePricing}, managedAuth: true,
    free: [rec('supabase')],
    paid: [{text: 'Pro from $25/month', src: SRC.supabasePricing}],
    region: {text: 'Seoul region: ap-northeast-2', src: SRC.supabaseRegions, seoul: true},
    cli: 'supabase', regions: SUPABASE_REGIONS, defaultRegion: {korea: 'ap-northeast-2', world: 'us-east-1', both: 'ap-northeast-2'},
    env: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'], console: 'https://supabase.com/dashboard/projects',
    human: ['Create the organization and the project in the dashboard yourself: the database password is yours.']},
  {id: 'neon', name: 'Neon (serverless Postgres)', kind: 'managed', records: 'neon', files: null, runs: ['any', 'vercel'], store: 'neon',
    auth: {text: 'the service\'s own accounts (email, Kakao, Naver, Google)', src: ''},
    free: [rec('neon')],
    paid: [{text: 'Launch: pay for what you use (no fixed price on the page)', src: SRC.neonPricing}],
    region: {text: 'no Korea region listed; the nearest listed is Singapore (aws-ap-southeast-1)', src: SRC.neonRegions, seoul: false},
    cli: 'neon', regions: NEON_REGIONS, defaultRegion: {korea: 'aws-ap-southeast-1', world: 'aws-us-east-2', both: 'aws-ap-southeast-1'},
    env: ['DATABASE_URL', 'NEON_PROJECT_ID'], console: 'https://console.neon.tech/',
    human: []},
  {id: 'turso', name: 'Turso (libSQL, SQLite over HTTP)', kind: 'managed', records: 'turso', files: null, runs: ['any', 'vercel', 'cloudflare'], store: 'turso',
    auth: {text: 'the service\'s own accounts (email, Kakao, Naver, Google)', src: ''},
    free: [rec('turso')],
    paid: [{text: 'Developer: $4.99/month', src: SRC.tursoPricing}],
    region: {text: 'location codes are not listed on the group page; without --location Turso picks the nearest region', src: SRC.tursoGroups, seoul: null},
    cli: 'turso', env: ['DATABASE_URL', 'DATABASE_AUTH_TOKEN'], console: 'https://app.turso.tech/',
    human: []},
  {id: 'cloudflare-d1', name: 'Cloudflare D1 + R2', kind: 'managed', records: 'd1', files: 'r2', runs: ['cloudflare'], store: 'r2',
    auth: {text: 'the service\'s own accounts (email, Kakao, Naver, Google)', src: ''},
    free: [rec('d1'), fil('r2')],
    paid: [{text: 'Workers Paid removes the D1 Free limits', src: SRC.d1Pricing}, {text: 'R2 needs an R2 subscription, added through a checkout; free monthly usage is included', src: SRC.r2Start}],
    region: {text: 'D1 takes a location hint: apac for Asia Pacific (no city to choose)', src: SRC.wranglerD1, seoul: null},
    limit: 'this service does not read D1 yet: D1 is reached from inside a Worker. Records stay in the service store; R2 holds the files (add storage r2)',
    cli: 'wrangler', regions: D1_REGIONS, defaultRegion: {korea: 'apac', world: 'wnam', both: 'apac'},
    env: ['D1_DATABASE_ID'], console: 'https://dash.cloudflare.com/',
    human: ['R2: complete the R2 subscription checkout in the dashboard yourself.', 'R2 keys: create an R2 API token in the dashboard yourself and paste S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY into .env.']},
  {id: 'sqlite', name: 'SQLite on this computer', kind: 'local', records: 'sqlite', files: 'local', runs: ['here', 'self'], store: 'sqlite',
    auth: {text: 'the service\'s own accounts (email, Kakao, Naver, Google)', src: ''},
    free: [rec('sqlite')], paid: [{text: 'none: free software on your own computer or server', src: recordById('sqlite').src}],
    region: {text: 'wherever your computer or server is', src: '', seoul: null}, env: [], human: []},
  {id: 'pglite', name: 'Postgres on this computer (PGlite)', kind: 'local', records: 'pglite', files: 'local', runs: ['here'], store: 'pglite',
    auth: {text: 'the service\'s own accounts (email, Kakao, Naver, Google)', src: ''},
    free: [rec('pglite')], paid: [{text: 'none: open source, runs inside the service', src: recordById('pglite').src}],
    region: {text: 'wherever your computer or server is', src: '', seoul: null}, env: [], human: []},
];
export const backendById = (id) => BACKENDS.find((b) => b.id === id);

// ordered ids with the reasons (facts only) for the answers: sell, buyers, budget, runs, login (own | managed)
export function recommendBackend({buyers = 'korea', budget = 'free', runs = 'here', login = 'own'} = {}) {
  const rows = BACKENDS.map((b, i) => {
    let s = 0; const why = [];
    if (b.runs.includes(runs)) { s += b.runs[0] === runs ? 6 : 5; why.push(runs === 'here' ? 'runs on this computer, no account needed' : `runs on ${runs}`); }
    else if (b.runs.includes('any')) { s += 2; why.push('works from any host'); }
    if (runs === 'here' && b.kind === 'local') s += 3;
    if (budget === 'free') {
      if (b.paidFirst) { s -= 6; why.push(b.paid[0].text); }
      else if (b.billingFirst) { s -= 1; why.push('needs a billing account even for the free tier'); }
    }
    if (budget === 'small' && b.paidFirst) s -= 2;
    if (buyers !== 'world' && b.region.seoul === true) { s += 1; why.push(b.region.text); }
    if (buyers !== 'world' && b.region.seoul === false) why.push(b.region.text);
    if (login === 'managed' && b.managedAuth) { s += 2; why.push(b.auth.text); }
    if (b.limit) { s -= 3; why.push('limit: ' + b.limit); }
    return {id: b.id, score: s, why, i};
  });
  return rows.sort((a, b) => b.score - a.score || a.i - b.i).map(({id, score, why}) => ({id, score, why}));
}

// the gold card: the top 3 for the answers, or every backend with --all
export function backendCard(answers = {}, out = console.log, {all = false} = {}) {
  const ranked = recommendBackend(answers);
  const list = all ? BACKENDS.map((b) => ({id: b.id, why: (ranked.find((r) => r.id === b.id) || {}).why || []})) : ranked.slice(0, 3);
  const blocks = [];
  list.forEach((r, i) => {
    const b = backendById(r.id);
    blocks.push(['', `${i + 1}  ${b.name}   ${dimmed(b.id)}`, i === 0 && !all ? gold : white]);
    b.free.forEach((f, j) => blocks.push([j ? '' : 'free', f.text, (x) => x, 5]));
    b.paid.forEach((f, j) => blocks.push([j ? '' : 'money', f.text, soft, 5]));
    blocks.push(['region', b.region.text, dimmed, 5]);
    blocks.push(['login', b.auth.text, dimmed, 5]);
    if (b.limit) blocks.push(['note', b.limit, soft, 5]);
    if (b.cli) blocks.push(['setup', `${CLI[b.cli].name}; signing in is yours (${CLI[b.cli].login})`, dimmed, 5]);
    else blocks.push(['setup', `nothing to sign up for: ${CMD()} add storage ${b.store}`, dimmed, 5]);
    b.human.forEach((h, j) => blocks.push([j ? '' : 'you', h, dimmed, 5]));
    const srcs = [...new Set([...b.free, ...b.paid, b.region].map((f) => f.src).filter(Boolean))];
    srcs.forEach((u, j) => blocks.push([j ? '' : 'read', u, dimmed, 5]));
    if (i < list.length - 1) blocks.push(null);
  });
  card(`BACKEND  ${all ? 'every option' : 'top 3 for your answers'}`, `read ${CHECKED}`, blocks, out);
  return list.map((r) => r.id);
}

// ---- names and values that end up in commands: checked strictly ----
const NAME_RE = /^[a-z][a-z0-9-]{1,38}[a-z0-9]$/;             // 3 to 40
const GCP_ID_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;           // 6 to 30, as gcloud projects create says
const SUPABASE_REF_RE = /^[a-z]{20}$/;                         // 20 lowercase letters
const NEON_ID_RE = /^[a-z0-9][a-z0-9-]{2,62}$/;
export function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '').replace(/-+/g, '-').replace(/-+$/, '').slice(0, 40); }
function need(v, re, what) {
  if (typeof v !== 'string' || !re.test(v)) throw new Error(`${what}: ${JSON.stringify(String(v ?? '')).slice(0, 60)} is not allowed (${re === NAME_RE ? 'lowercase letters, digits and -, 3 to 40, starting with a letter' : re === GCP_ID_RE ? '6 to 30 lowercase letters, digits and -, starting with a letter' : re === SUPABASE_REF_RE ? 'the 20-letter project ref' : 'letters, digits and -'}).`);
  return v;
}
function region(b, r, buyers) {
  const v = r || (b.defaultRegion ? b.defaultRegion[buyers] || b.defaultRegion.korea : null);
  if (b.regions && !b.regions.includes(v)) throw new Error(`${b.name} region: ${String(v).slice(0, 40)} is not one of ${b.regions.join(', ')}.`);
  return v;
}

// ---- finding the CLI and asking it, read only ----
export function findOnPath(names, {env = process.env, platform = process.platform} = {}) {
  const exts = platform === 'win32' ? (env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean) : [''];
  for (const n of names) for (const d of String(env.PATH || '').split(path.delimiter).filter(Boolean)) for (const x of exts) {
    const f = path.join(d, n + x);
    try { fs.accessSync(f, fs.constants.X_OK); if (fs.statSync(f).isFile()) return n; } catch {}
  }
  return null;
}
const run = (bin, args, {cwd, timeout = 20000} = {}) => spawnSync(bin, args, {cwd, encoding: 'utf8', timeout, shell: false, windowsHide: true, maxBuffer: 8 * 1024 * 1024});

// the command prefix for a CLI: ['firebase'], or ['npx', '--no', 'wrangler'] when wrangler is in the project only (never downloads)
function cliPrefix(c, dir, find) {
  const bin = find(c.bins);
  if (bin) return [bin];
  if (c.local && dir && fs.existsSync(path.join(dir, 'node_modules', '.bin', c.local)) && find(['npx'])) return ['npx', '--no', c.local];
  return null;
}

// ---- the plan for one backend ----
// status: local | install | login | human | plan. opts: name, region, project (existing project id or ref), instance, buyers,
// spawn and find (tests), cwd for the CLI
export function planBackend(dir, id, opts = {}) {
  dir = path.resolve(dir);
  const b = backendById(id);
  if (!b) throw new Error(`backend: ${BACKENDS.map((x) => x.id).join(', ')}`);
  const spawn = opts.spawn || run, find = opts.find || ((n) => findOnPath(n));
  const buyers = opts.buyers || 'korea';
  const hint = `${CMD()} add storage ${b.store}`;
  if (b.kind === 'local') return {status: 'local', id, name: b.name, run: hint, lines: [b.free[0].text]};
  const c = CLI[b.cli];
  const pre = cliPrefix(c, dir, find);
  if (!pre) return {status: 'install', id, name: b.name, cli: c.name, how: c.install, src: c.src, login: c.login};
  // signed in? read only, the output stays here (it carries the account's e-mail)
  const w = spawn(pre[0], [...pre.slice(1), ...c.whoami], {cwd: dir, timeout: 20000});
  if (w.error || !c.signedIn(w)) return {status: 'login', id, name: b.name, cli: c.name, run: c.login, note: w.error && w.error.code === 'ETIMEDOUT' ? 'the sign-in check timed out' : undefined};
  const name = need(opts.name || slug(path.basename(dir)), NAME_RE, 'name');
  const step = (what, more = []) => ['dev-step', 'env-from', '--backend', b.id, '--what', what, ...more];
  const cost = (b.paidFirst || b.billingFirst) ? `cost: ${b.paid[0].text} (${b.paid[0].src})` : `cost: free tier as published on ${CHECKED} (${b.free[0].src})`;
  const out = {id, name: b.name, human: [...b.human], console: b.console};
  let commands = [], lines = [], where = '';

  if (b.id === 'firebase') {
    const P = need(opts.project || name, GCP_ID_RE, 'project id'), R = region(b, opts.region, buyers);
    where = `Firebase project ${P}, Firestore in ${R}`;
    if (!opts.project) commands.push([...pre, 'projects:create', P, '--display-name', P, '--non-interactive']);
    commands.push(step('project', ['--project', P]));
    commands.push([...pre, 'firestore:databases:create', '(default)', '--location', R, '--project', P, '--non-interactive']);
    lines = [opts.project ? `uses your project ${P}` : `makes the Firebase project ${P} (project ids are global: if it is taken, run again with --name)`,
      `writes FIREBASE_PROJECT_ID and GOOGLE_CLOUD_PROJECT into .env, then makes the Firestore database (default) in ${R} (the location cannot change later)`];
  } else if (b.id === 'cloudrun-firestore' || b.id === 'cloudrun-sql') {
    if (!opts.project) {
      const P = need(name, GCP_ID_RE, 'project id');
      where = `Google Cloud project ${P} (new)`;
      commands.push([...pre, 'projects', 'create', P, `--name=${P}`]);
      lines = [`makes the Google Cloud project ${P} (project ids are global: if it is taken, run again with --name)`,
        `then link a billing account to it yourself (https://console.cloud.google.com/billing/linkedaccount?project=${P}) and run: ${CMD()} backend setup ${b.id} --project ${P}`];
    } else {
      const P = need(opts.project, GCP_ID_RE, 'project id');
      const bill = spawn(pre[0], [...pre.slice(1), 'billing', 'projects', 'describe', P, '--format=value(billingEnabled)'], {cwd: dir, timeout: 30000});
      if (bill.error || bill.status !== 0 || String(bill.stdout || '').trim() !== 'True') {
        return {...out, status: 'human', lines: [`billing is not linked to ${P}${bill.status !== 0 ? ' (or the kit could not read it)' : ''}. Cloud Run needs it, also for the free tier.`, `link it yourself: https://console.cloud.google.com/billing/linkedaccount?project=${P}`, `then run again: ${CMD()} backend setup ${b.id} --project ${P}`], src: SRC.gcpFree};
      }
      if (b.id === 'cloudrun-firestore') {
        const R = region(b, opts.region, buyers);
        where = `Google Cloud project ${P}, Firestore in ${R}`;
        commands.push([...pre, 'services', 'enable', 'run.googleapis.com', 'firestore.googleapis.com', `--project=${P}`]);
        commands.push(step('project', ['--project', P]));
        commands.push([...pre, 'firestore', 'databases', 'create', `--location=${R}`, `--project=${P}`]);
        lines = [`turns on the Cloud Run and Firestore APIs in ${P}`, `writes GOOGLE_CLOUD_PROJECT and FIREBASE_PROJECT_ID into .env, then makes the Firestore database (default) in Native mode in ${R} (the location cannot change later)`];
      } else {
        where = `Google Cloud project ${P}, Cloud SQL for PostgreSQL`;
        commands.push([...pre, 'services', 'enable', 'run.googleapis.com', 'sqladmin.googleapis.com', `--project=${P}`]);
        lines = [`turns on the Cloud Run and Cloud SQL Admin APIs in ${P}`];
        if (opts.instance) {
          const I = need(opts.instance, NAME_RE, 'instance');
          commands.push(step('instance', ['--project', P, '--instance', I]));
          lines.push(`reads the connection name of instance ${I} into .env (CLOUD_SQL_CONNECTION_NAME); the password stays yours`);
        } else {
          lines.push(`the instance is yours to create (billed): https://console.cloud.google.com/sql/instances?project=${P}; then run again with --instance <name>`);
        }
        out.human.push(`Cloud Run and Cloud SQL: ${SRC.cloudSqlRun}`);
      }
    }
  } else if (b.id === 'supabase') {
    if (!opts.project) {
      return {...out, status: 'human', lines: [`make the project in the dashboard yourself (${b.console}); for buyers in Korea pick Seoul (${b.defaultRegion.korea})`, 'the organization and the database password are yours',
        `then run: ${CMD()} backend setup supabase --project <the 20-letter project ref>`], src: SRC.supabasePricing};
    }
    const ref = need(opts.project, SUPABASE_REF_RE, 'project ref');
    where = `Supabase project ${ref}`;
    commands.push(step('keys', ['--project', ref]));
    lines = [`reads the project's server key into .env (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY): ${pre.join(' ')} projects api-keys --remote=${ref} --reveal -o json, kept off the screen`];
  } else if (b.id === 'neon') {
    if (opts.project) {
      const pid = need(opts.project, NEON_ID_RE, 'project id');
      where = `Neon project ${pid}`;
      commands.push(step('url', ['--project', pid]));
      lines = [`reads the connection string of ${pid} into .env (DATABASE_URL): ${pre.join(' ')} connection-string --project-id ${pid}, kept off the screen (it carries the password)`];
    } else {
      const R = region(b, opts.region, buyers);
      where = `Neon, new project ${name} in ${R}`;
      commands.push(step('create', ['--name', name, '--region', R]));
      lines = [`makes the Neon project ${name} in ${R}: ${pre.join(' ')} projects create --name ${name} --region-id ${R} -o json`, 'its output carries the password, so the kit reads it into .env (DATABASE_URL, NEON_PROJECT_ID) and shows only the names'];
      if (buyers !== 'world') lines.push(b.region.text);
    }
  } else if (b.id === 'turso') {
    const db = opts.project ? need(opts.project, NAME_RE, 'database') : name;
    where = `Turso database ${db}`;
    if (!opts.project) commands.push([...pre, 'db', 'create', db]);
    commands.push(step('url', ['--name', db]));
    commands.push(step('token', ['--name', db]));
    lines = [opts.project ? `uses your database ${db}` : `makes the Turso database ${db} (in your default group)`, 'reads its URL and a new access token into .env (DATABASE_URL, DATABASE_AUTH_TOKEN); the token is never shown'];
  } else if (b.id === 'cloudflare-d1') {
    const R = region(b, opts.region, buyers);
    where = `Cloudflare D1 database ${name} (${R})`;
    commands.push([...pre, 'd1', 'create', name, '--location', R]);
    commands.push(step('id', ['--name', name]));
    lines = [`makes the D1 database ${name} with the location hint ${R}`, 'writes its id into .env (D1_DATABASE_ID)', b.limit];
  }
  lines.push(cost);
  lines.push(`after it: ${hint}`);
  const plan = makePlan(dir, {kind: 'run', title: `Set up ${b.name}`, where, lines: [...lines, ...out.human.map((h) => 'yours: ' + h)], commands, needsCheck: opts.needsCheck !== false});
  return {...out, status: 'plan', plan, hint};
}

// ---- dev-step env-from: one whitelisted read, values straight into .env ----
const FLAGS = ['backend', 'what', 'name', 'region', 'project', 'instance'];
export function parseStepArgs(args) {
  if (!Array.isArray(args)) return {...args};
  const a = {};
  for (let i = 0; i < args.length; i++) {
    const k = args[i];
    if (!/^--[a-z]+$/.test(k) || !FLAGS.includes(k.slice(2))) { if (k === '--dry') { a.dry = true; continue; } throw new Error(`env-from: unknown flag ${String(k).slice(0, 30)}`); }
    if (a[k.slice(2)] !== undefined) throw new Error(`env-from: ${k} given twice`);
    const v = args[++i];
    if (v === undefined || String(v).startsWith('--')) throw new Error(`env-from: ${k} needs a value`);
    a[k.slice(2)] = v;
  }
  return a;
}
const lastLine = (s) => String(s || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() || '';
const json = (s) => { try { return JSON.parse(String(s || '').trim()); } catch { const m = /[[{][\s\S]*[\]}]/.exec(String(s || '')); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } } };

// what each backend may read: argv variants (the next one is tried only when the CLI says a flag is unknown) and the parser
const READS = {
  firebase: {project: {cli: 'firebase', args: (a) => [['projects:list', '--json']], need: ['project'],
    parse: (o, a) => { const j = json(o); const ids = (j && Array.isArray(j.result) ? j.result : []).map((p) => p.projectId); return ids.includes(a.project) ? {FIREBASE_PROJECT_ID: a.project, GOOGLE_CLOUD_PROJECT: a.project} : null; }}},
  'cloudrun-firestore': {project: {cli: 'gcloud', args: (a) => [['projects', 'describe', a.project, '--format=value(projectId)']], need: ['project'],
    parse: (o, a) => (lastLine(o) === a.project ? {GOOGLE_CLOUD_PROJECT: a.project, FIREBASE_PROJECT_ID: a.project} : null)}},
  'cloudrun-sql': {instance: {cli: 'gcloud', args: (a) => [['sql', 'instances', 'describe', a.instance, `--project=${a.project}`, '--format=value(connectionName)']], need: ['project', 'instance'],
    parse: (o, a) => { const v = lastLine(o); return /^[a-z][a-z0-9-]*:[a-z0-9-]+:[a-z0-9-]+$/.test(v) && v.startsWith(a.project + ':') ? {CLOUD_SQL_CONNECTION_NAME: v, GOOGLE_CLOUD_PROJECT: a.project} : null; }}},
  supabase: {keys: {cli: 'supabase', args: (a) => [['projects', 'api-keys', `--remote=${a.project}`, '--reveal', '-o', 'json'], ['projects', 'api-keys', '--project-ref', a.project, '-o', 'json']], need: ['project'],
    parse: (o, a) => {
      const j = json(o);
      const rows = Array.isArray(j) ? j : [];
      // the legacy service_role key (a JWT) first: the service sends it as apikey and as the Bearer token; else the new secret key
      let key = (rows.find((r) => r && r.name === 'service_role' && /^eyJ/.test(r.api_key || '')) || {}).api_key
        || (rows.find((r) => r && (r.type === 'secret' || /^sb_secret_/.test(r.api_key || ''))) || {}).api_key;
      if (!key) { const m = /service_role\S*\s*[|=:]\s*"?(eyJ[\w.-]+)/.exec(o) || /(sb_secret_[\w-]+)/.exec(o); key = m && m[1]; }
      return key ? {SUPABASE_URL: `https://${a.project}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: key} : null;
    }}},
  neon: {
    create: {cli: 'neon', args: (a) => [['projects', 'create', '--name', a.name, '--region-id', a.region, '-o', 'json']], need: ['name', 'region'],
      parse: (o) => {
        const j = json(o) || {};
        const uri = (j.connection_uris && j.connection_uris[0] && j.connection_uris[0].connection_uri) || (/postgres(?:ql)?:\/\/[^\s"'\\]+/.exec(o) || [])[0];
        const pid = j.project && j.project.id;
        return uri ? {DATABASE_URL: uri, ...(pid && NEON_ID_RE.test(pid) ? {NEON_PROJECT_ID: pid} : {})} : null;
      }},
    url: {cli: 'neon', args: (a) => [['connection-string', '--project-id', a.project]], need: ['project'],
      parse: (o) => { const m = /postgres(?:ql)?:\/\/[^\s"'\\]+/.exec(o); return m ? {DATABASE_URL: m[0]} : null; }},
  },
  turso: {
    url: {cli: 'turso', args: (a) => [['db', 'show', a.name, '--url']], need: ['name'],
      parse: (o) => { const m = /libsql:\/\/[\w.-]+/.exec(o); return m ? {DATABASE_URL: m[0]} : null; }},
    token: {cli: 'turso', args: (a) => [['db', 'tokens', 'create', a.name]], need: ['name'],
      parse: (o) => { const t = lastLine(o); return /^[A-Za-z0-9._-]{20,}$/.test(t) ? {DATABASE_AUTH_TOKEN: t} : null; }},
  },
  'cloudflare-d1': {id: {cli: 'wrangler', args: () => [['d1', 'list', '--json']], need: ['name'],
    parse: (o, a) => { const j = json(o); const row = Array.isArray(j) ? j.find((d) => d && d.name === a.name) : null; return row && /^[0-9a-f-]{36}$/.test(row.uuid || '') ? {D1_DATABASE_ID: row.uuid} : null; }}},
};
const CHECK = {project: (v, b) => need(v, b === 'supabase' ? SUPABASE_REF_RE : b === 'neon' ? NEON_ID_RE : GCP_ID_RE, 'project'), instance: (v) => need(v, NAME_RE, 'instance'), name: (v) => need(v, NAME_RE, 'name'),
  region: (v, b) => { const x = backendById(b); if (!x.regions || !x.regions.includes(v)) throw new Error('region: not one of ' + (x.regions || []).join(', ')); return v; }};

// a CLI's error text, without its output and without any value we know (keys, URLs with passwords)
function cleanErr(text, hide = []) {
  let s = String(text || '');
  for (const v of hide) if (v && v.length >= 6) s = s.split(v).join('[hidden]');
  return scrub(s).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-3).join(' / ').slice(0, 300);
}

export async function runBackendStep(kind, args, {log = () => {}, dir = process.cwd(), dry = false, spawn = null, find = null} = {}) {
  if (!BACKEND_STEPS.includes(kind)) throw new Error(`backend step: ${kind} is not one of ${BACKEND_STEPS.join(', ')}`);
  const a = parseStepArgs(args);
  dry = dry || !!a.dry;
  const b = backendById(a.backend);
  const read = b && READS[b.id] && Object.prototype.hasOwnProperty.call(READS[b.id], a.what) ? READS[b.id][a.what] : null;
  if (!read) throw new Error(`env-from: nothing to read for ${String(a.backend).slice(0, 30)} ${String(a.what).slice(0, 30)}`);
  for (const k of ['name', 'region', 'project', 'instance']) if (a[k] !== undefined) CHECK[k](a[k], b.id);
  for (const k of read.need) if (a[k] === undefined) throw new Error(`env-from: --${k} is needed`);
  dir = path.resolve(dir);
  const pre = cliPrefix(CLI[read.cli], dir, find || ((n) => findOnPath(n)));
  if (!pre) throw new Error(`${CLI[read.cli].name} is not installed: ${CLI[read.cli].install}`);
  const variants = read.args(a);
  if (dry) { log(`  env-from  rehearsal: would run ${[...pre, ...variants[0]].join(' ')} and write ${b.env.join(', ')} into .env`); return {status: 'dry', backend: b.id, what: a.what, would: [...pre, ...variants[0]]}; }
  const sp = spawn || ((bin, xs, o) => run(bin, xs, o));
  let r = null;
  for (const v of variants) {
    r = sp(pre[0], [...pre.slice(1), ...v], {cwd: dir, timeout: 180000});
    const err = String(r.stderr || '');
    if (!r.error && r.status === 0) break;
    if (!/unknown (flag|shorthand)|flag provided but not defined|unrecognized (option|argument)/i.test(err)) break;
  }
  if (r.error || r.status !== 0) {
    // the CLI's stdout is never shown: it can carry the very value we came for
    throw new Error(`${CLI[read.cli].name} ${variants[0].slice(0, 2).join(' ')} failed${r.error ? ` (${r.error.code || 'error'})` : ` (exit ${r.status})`}: ${cleanErr(r.stderr) || 'no error text'}. Nothing was written.`);
  }
  let values = null;
  try { values = read.parse(String(r.stdout || ''), a); } catch { values = null; }
  if (!values) throw new Error(`${CLI[read.cli].name}: the expected value was not in the output. Nothing was written.`);
  let res;
  try { res = putEnv(path.join(dir, '.env'), values); }
  catch (e) { throw new Error(`.env could not be written: ${cleanErr(e.message, Object.values(values))}`); }
  for (const x of res) log(`  .env  ${envLine(x)}`);
  const refused = res.filter((x) => x.status === 'refused');
  if (refused.length) throw new Error(`.env: ${refused.map((x) => x.name + ' ' + x.why).join('; ')}`);
  return {status: 'written', backend: b.id, what: a.what, env: res.map(({name, mask, status}) => ({name, mask, status}))};
}

// the statuses that are not a plan (install, sign in, the person's part, local)
export function printBackendPlan(r, out = console.log) {
  if (r.status === 'local') {
    out(`  ${white(r.name)}  ${dimmed('no account, nothing to sign up for')}`);
    out(`  next     ${gold(r.run)}`);
    return;
  }
  if (r.status === 'install') {
    out(`  ${white(r.name)}  ${dimmed(r.cli + ' is not installed')}`);
    out(para('  install  ', r.how, 11));
    out(dimmed(`  read     ${r.src}`));
    out(`  then     ${gold(r.login)} ${dimmed('(the sign-in is yours)')} and run this again`);
    return;
  }
  if (r.status === 'login') {
    out(`  ${white(r.name)}  ${dimmed(r.cli + ' is not signed in' + (r.note ? ' (' + r.note + ')' : ''))}`);
    out(`  sign in  ${gold(r.run)}   ${dimmed('in your own terminal: the sign-in is yours, the kit never sees it')}`);
    out(dimmed('           then run this again. 로그인은 직접 해 주세요. 끝나면 다시 실행하면 돼요.'));
    return;
  }
  if (r.status === 'human') {
    out(`  ${white(r.name)}  ${soft('your turn')}`);
    for (const l of r.lines || []) out(para('  ', l, 2));
    if (r.console) out(dimmed(`  console  ${r.console}`));
    if (r.src) out(dimmed(`  read     ${r.src}`));
  }
}
