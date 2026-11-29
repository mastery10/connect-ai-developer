// `adopt`: add payments, login, legal pages or a database to an app you already have, without touching your files.
// detect() reads the project: framework, router, language, package manager, the auth / db / payments / hosting it already
// uses, and the NAMES of its .env files (never a value: no .env file is ever opened). planAdopt() then writes new files
// under connect-ai/ only: the kit's own libraries and connect-ai/INTEGRATE.md, the few lines that wire them into YOUR
// framework. On a clean git tree it first switches to a local branch connect-ai/add-<what>; with uncommitted changes it
// writes nothing and says why. A connect-ai/ folder the kit did not make is left alone, and links that lead out of the
// project are never followed.
//   adopt detect          adopt payments --pay toss,polar          adopt login --login kakao,naver
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {gold, dimmed, white, soft} from './banner.mjs';
import {redact} from './privacy.mjs';

const KIT = 'connect-ai-developer';
const KIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WHAT = ['payments', 'login', 'legal', 'db'];
export const OUT = 'connect-ai';
const MARKER = '.connect-ai-developer.json';
// the console step for a provider's test keys (ELDO opens the console, you sign in, the keys go into .env unseen)
// the console step for a provider (lib/recipes.mjs FIRST); a provider with none: its keys are pasted into .env by hand
export const connectCmd = (id) => { const w = {toss: 'keys', kakao: 'keys', naver: 'app', google: 'client', paypal: 'keys', polar: 'token', paddle: 'key', stripe: 'keys', portone: 'keys'}[id]; return w ? `npx ${KIT} connect ${id} ${w}` : `npx ${KIT} keys`; };

// ---------------------------------------------------------------------------------------------------------------
// detect

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const ver = (v) => (v ? String(v).replace(/^[\^~>=<v\s]+/, '').split(/\s/)[0] : null);
const AUTH_JS = [['next-auth', 'next-auth'], [/^@auth\/core$/, 'auth.js'], ['better-auth', 'better-auth'], [/^@clerk\//, 'clerk'], ['lucia', 'lucia'],
  [/^@supabase\/(ssr|auth-helpers)/, 'supabase-auth'], ['firebase', 'firebase'], ['firebase-admin', 'firebase-admin'], [/^passport$|^@nestjs\/passport$/, 'passport'],
  [/^@auth0\//, 'auth0'], [/^@kinde-oss\//, 'kinde'], ['iron-session', 'iron-session']];
const DB_JS = [[/^(prisma|@prisma\/client)$/, 'prisma'], ['drizzle-orm', 'drizzle'], ['mongoose', 'mongoose'], ['mongodb', 'mongodb'], ['pg', 'postgres (pg)'], ['postgres', 'postgres.js'],
  ['mysql2', 'mysql2'], ['better-sqlite3', 'sqlite'], ['sqlite3', 'sqlite'], ['@supabase/supabase-js', 'supabase'], [/^firebase(-admin)?$/, 'firestore'], ['typeorm', 'typeorm'],
  ['sequelize', 'sequelize'], ['knex', 'knex'], ['kysely', 'kysely'], ['@neondatabase/serverless', 'neon'], ['@libsql/client', 'libsql'], ['@planetscale/database', 'planetscale'],
  [/^(redis|ioredis)$/, 'redis'], ['@upstash/redis', 'upstash']];
const PAY_JS = [[/^(stripe|@stripe\/.+)$/, 'stripe'], [/^@tosspayments\//, 'toss'], [/^@paypal\//, 'paypal'], [/^@paddle\//, 'paddle'], [/^@polar-sh\//, 'polar'],
  [/^@lemonsqueezy\//, 'lemonsqueezy'], [/^(@portone\/.+|iamport.*)$/, 'portone']];
const PY = {auth: [['django-allauth', 'allauth'], ['flask-login', 'flask-login'], ['authlib', 'authlib']], db: [['psycopg', 'postgres'], ['psycopg2', 'postgres'], ['psycopg2-binary', 'postgres'], ['sqlalchemy', 'sqlalchemy'], ['pymongo', 'mongodb']], pay: [['stripe', 'stripe']]};
const RB = {auth: [['devise', 'devise'], ['omniauth', 'omniauth']], db: [['pg', 'postgres'], ['mysql2', 'mysql'], ['sqlite3', 'sqlite']], pay: [['stripe', 'stripe'], ['pay', 'pay (gem)']]};
const PHP = {auth: [['laravel/breeze', 'breeze'], ['laravel/jetstream', 'jetstream'], ['laravel/fortify', 'fortify'], ['laravel/sanctum', 'sanctum'], ['laravel/socialite', 'socialite']], pay: [['stripe/stripe-php', 'stripe'], ['laravel/cashier', 'stripe (cashier)'], ['laravel/cashier-paddle', 'paddle (cashier)']]};
const HOSTING = [['vercel.json', 'vercel'], ['.vercel', 'vercel'], ['firebase.json', 'firebase'], ['.firebaserc', 'firebase'], ['wrangler.toml', 'cloudflare'], ['wrangler.json', 'cloudflare'], ['wrangler.jsonc', 'cloudflare'],
  ['netlify.toml', 'netlify'], ['Dockerfile', 'docker'], ['fly.toml', 'fly'], ['render.yaml', 'render'], ['app.yaml', 'google-app-engine'], ['Procfile', 'procfile'], ['amplify.yml', 'aws-amplify']];

// a path inside the project, or null. A link is followed only when it stays inside the project.
function inside(root, rel, notes) {
  const p = path.join(root, rel);
  let st;
  try { st = fs.lstatSync(p); } catch { return null; }
  if (!st.isSymbolicLink()) return p;
  let real;
  try { real = fs.realpathSync(p); } catch { return null; }
  if (real === root || real.startsWith(root + path.sep)) return real;
  if (notes && !notes.includes(`${rel} links outside the project: not read`)) notes.push(`${rel} links outside the project: not read`);
  return null;
}

export function detect(dir = process.cwd()) {
  const root = fs.realpathSync(dir);
  const notes = [];
  const at = (rel) => inside(root, rel, notes);
  const isDir = (rel) => { const p = at(rel); try { return !!p && fs.statSync(p).isDirectory(); } catch { return false; } };
  const read = (rel, max = 512000) => {
    if (/^\.env/i.test(path.basename(rel))) throw new Error('adopt never opens .env files'); // names only, never values
    const p = at(rel);
    try { return p && fs.statSync(p).isFile() ? fs.readFileSync(p, 'utf8').slice(0, max) : null; } catch { return null; }
  };
  const json = (rel) => { const t = read(rel); if (t === null) return null; try { return JSON.parse(t); } catch { notes.push(`${rel} is not valid JSON`); return null; } };
  const cfg = (base) => ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((e) => `${base}.${e}`).find((f) => at(f));

  const pkg = json('package.json');
  const deps = pkg ? {...pkg.peerDependencies, ...pkg.devDependencies, ...pkg.dependencies} : {};
  const names = Object.keys(deps);
  const dv = (n) => (has(deps, n) ? ver(deps[n]) : null);
  const py = [read('requirements.txt'), read('pyproject.toml'), read('Pipfile')].filter(Boolean).join('\n');
  const pyHas = (n) => new RegExp(`(^|[\\s"'\\[,])${n.replace(/[-_]/g, '[-_]')}(?=[\\s=<>~!\\[;,"']|$)`, 'im').test(py);
  const pyVer = (n) => (new RegExp(`${n}\\s*(?:==|>=|~=)\\s*([\\d.]+)`, 'i').exec(py) || [])[1] || null;
  const gem = read('Gemfile') || '';
  const gemHas = (n) => new RegExp(`^\\s*gem\\s+['"]${n}['"]`, 'm').test(gem);
  const composer = json('composer.json');
  const phpDeps = composer ? {...composer['require-dev'], ...composer.require} : {};

  let framework = 'unknown', version = null;
  const set = (f, v) => { framework = f; version = v || null; };
  if (has(deps, 'next') || cfg('next.config')) set('next', dv('next'));
  else if (has(deps, 'nuxt') || cfg('nuxt.config')) set('nuxt', dv('nuxt'));
  else if (has(deps, '@sveltejs/kit') || (cfg('svelte.config') && isDir('src/routes'))) set('sveltekit', dv('@sveltejs/kit'));
  else if (names.some((n) => n.startsWith('@remix-run/'))) set('remix', dv('@remix-run/react') || dv('@remix-run/node'));
  else if (has(deps, 'astro') || cfg('astro.config')) set('astro', dv('astro'));
  else if (has(deps, '@nestjs/core')) set('nestjs', dv('@nestjs/core'));
  else if (has(deps, 'fastify')) set('fastify', dv('fastify'));
  else if (has(deps, 'hono')) set('hono', dv('hono'));
  else if (has(deps, 'koa')) set('koa', dv('koa'));
  else if (has(deps, 'express')) set('express', dv('express'));
  else if (has(deps, 'vite') && (has(deps, 'react') || has(deps, 'react-dom'))) set('vite-react', dv('vite'));
  else if (has(deps, 'vite') && has(deps, 'vue')) set('vite-vue', dv('vite'));
  else if (at('manage.py') || pyHas('django')) set('django', pyVer('django'));
  else if (pyHas('flask')) set('flask', pyVer('flask'));
  else if (gemHas('rails') || at('config/application.rb')) set('rails', ver((/gem\s+['"]rails['"]\s*,\s*['"]([^'"]+)['"]/.exec(gem) || [])[1]));
  else if (has(phpDeps, 'laravel/framework') || at('artisan')) set('laravel', ver(phpDeps['laravel/framework']));
  else if (at('index.html') || at('public/index.html')) set('static');

  let router = null, srcDir = false;
  if (framework === 'next') {
    const app = isDir('app') || isDir('src/app'), pages = isDir('pages') || isDir('src/pages');
    srcDir = !isDir('app') && !isDir('pages') && (isDir('src/app') || isDir('src/pages'));
    router = app ? 'app' : pages ? 'pages' : 'app';
    if (app && pages) notes.push('next: app/ and pages/ both exist; the new routes go in app/');
    if (!app && !pages) notes.push('next: no app/ or pages/ folder found; the app router is assumed');
  }

  const language = at('tsconfig.json') || has(deps, 'typescript') ? 'ts' : pkg ? 'js'
    : ['django', 'flask'].includes(framework) || py ? 'py' : framework === 'rails' || gem ? 'rb' : framework === 'laravel' || composer ? 'php' : null;

  let packageManager = null;
  const pm = pkg && typeof pkg.packageManager === 'string' ? /^(npm|pnpm|yarn|bun)@/.exec(pkg.packageManager) : null;
  if (pm) packageManager = pm[1];
  else if (at('pnpm-lock.yaml')) packageManager = 'pnpm';
  else if (at('yarn.lock')) packageManager = 'yarn';
  else if (at('bun.lockb') || at('bun.lock')) packageManager = 'bun';
  else if (at('package-lock.json') || at('npm-shrinkwrap.json')) packageManager = 'npm';
  else if (pkg) { packageManager = 'npm'; notes.push('no lockfile: npm assumed'); }
  else if (at('uv.lock')) packageManager = 'uv';
  else if (at('poetry.lock')) packageManager = 'poetry';
  else if (at('Pipfile.lock') || at('Pipfile')) packageManager = 'pipenv';
  else if (at('requirements.txt')) packageManager = 'pip';
  else if (gem) packageManager = 'bundler';
  else if (composer) packageManager = 'composer';

  const pick = (list, test) => [...new Set(list.filter(([k]) => test(k)).map(([, v]) => v))];
  const jsHits = (list) => [...new Set(list.flatMap(([k, v]) => (names.some((n) => (k instanceof RegExp ? k.test(n) : n === k)) ? [v] : [])))];
  const auth = [...jsHits(AUTH_JS), ...pick(PY.auth, pyHas), ...pick(RB.auth, gemHas), ...pick(PHP.auth, (k) => has(phpDeps, k))];
  const db = [...jsHits(DB_JS), ...pick(PY.db, pyHas), ...pick(RB.db, gemHas)];
  if (at('prisma/schema.prisma') && !db.includes('prisma')) db.push('prisma');
  if (framework === 'django') db.push('django-orm');
  if (framework === 'rails') db.push('activerecord');
  if (framework === 'laravel') db.push('eloquent');
  const payments = [...jsHits(PAY_JS), ...pick(PY.pay, pyHas), ...pick(RB.pay, gemHas), ...pick(PHP.pay, (k) => has(phpDeps, k))];
  const hosting = [...new Set(HOSTING.filter(([f]) => at(f)).map(([, h]) => h))];

  // .env files: names only. The files are never opened.
  let envFiles = [];
  try { envFiles = fs.readdirSync(root).filter((n) => /^\.env/i.test(n)).sort(); } catch {}

  const testScript = pkg && pkg.scripts && pkg.scripts.test && !/no test specified/.test(pkg.scripts.test);
  const hasTests = !!(testScript || ['test', 'tests', '__tests__', 'spec', 'e2e', 'cypress'].some(isDir) || cfg('playwright.config') || cfg('vitest.config') || cfg('jest.config') || at('pytest.ini'));

  return {dir: root, framework, version, router, srcDir, language, packageManager, auth: [...new Set(auth)], db: [...new Set(db)], payments: [...new Set(payments)], hosting, envFiles, hasTests, git: gitState(root), notes};
}

const git = (cwd, ...a) => spawnSync('git', a, {cwd, encoding: 'utf8', windowsHide: true});
function gitState(root) {
  const r = git(root, 'rev-parse', '--is-inside-work-tree');
  if (r.error || r.status !== 0 || r.stdout.trim() !== 'true') return {repo: false, branch: null, clean: null};
  const branch = git(root, 'branch', '--show-current').stdout.trim() || null;
  const st = git(root, 'status', '--porcelain');
  return {repo: true, branch, clean: st.status === 0 && st.stdout.trim() === '', changed: st.stdout.split('\n').filter(Boolean).length};
}

// ---------------------------------------------------------------------------------------------------------------
// what gets copied, and how it is wired per framework

// the files each kind needs, from templates/service/lib (their own relative imports come along)
const FILES = {
  payments: [['lib/payments/index.mjs', 'payments/index.mjs'], ['lib/env.mjs', 'env.mjs'], ['lib/plans.example.mjs', 'plans.mjs']],
  login: [['lib/oauth.mjs', 'oauth.mjs'], ['lib/env.mjs', 'env.mjs']],
  db: [['lib/store.mjs', 'store.mjs'], ['lib/env.mjs', 'env.mjs']],
  legal: [],
};
const posix = (p) => p.split(path.sep).join('/');
const relImport = (fromFile, target) => { const r = posix(path.relative(path.dirname(fromFile), target)); return r.startsWith('.') ? r : './' + r; };

// route files for each framework. `base` is where the routes live; ext is the project's language
function routes(d, what) {
  const ts = d.language === 'ts', ext = ts ? 'ts' : 'js';
  const src = d.srcDir ? 'src/' : '';
  const api = what === 'login' ? ['login/[provider]', 'login/[provider]/callback'] : ['checkout', 'webhooks/[provider]'];
  switch (d.framework) {
    case 'next': return d.router === 'pages'
      ? api.map((a) => `${src}pages/api/${a}.${ext}`)
      : api.map((a) => `${src}app/api/${a}/route.${ext}`);
    case 'sveltekit': return api.map((a) => `src/routes/api/${a}/+server.${ext}`);
    case 'nuxt': return what === 'login' ? api.map((a) => `server/api/${a}.get.${ext}`) : api.map((a) => `server/api/${a}.post.${ext}`);
    case 'remix': return api.map((a) => `app/routes/api.${a.replace(/\[(\w+)\]/g, '$$$1').replace(/\//g, '.')}.${ext}`);
    case 'astro': return api.map((a) => `src/pages/api/${a}.${ext}`);
    default: return [];
  }
}

const SERVERS = ['express', 'koa', 'hono', 'fastify', 'nestjs'];
const BACKENDS = ['django', 'flask', 'rails', 'laravel'];
const RAW = {
  next: 'request.text() gives the raw body (app router). Pages router: export const config = {api: {bodyParser: false}} and read the stream.',
  sveltekit: 'await request.text() gives the raw body.',
  nuxt: 'await readRawBody(event, "utf8") gives the raw body.',
  remix: 'await request.text() in the action gives the raw body.',
  astro: 'await request.text() gives the raw body. The route needs server output (an adapter) and export const prerender = false.',
  express: 'register the webhook route BEFORE app.use(express.json()), with express.raw({type: "*/*"}): req.body is then a Buffer.',
  koa: 'koa-bodyparser keeps the raw text in ctx.request.rawBody; without a body parser, read ctx.req as a stream.',
  hono: 'await c.req.text() gives the raw body.',
  fastify: 'in a plugin for the webhook route only: fastify.addContentTypeParser("application/json", {parseAs: "string"}, (req, body, done) => done(null, body)).',
  nestjs: 'NestFactory.create(AppModule, {rawBody: true}), then req.rawBody (RawBodyRequest) in the controller.',
  django: 'request.body (bytes) in a view marked @csrf_exempt (the provider signs the request; it has no CSRF token).',
  flask: 'request.get_data(as_text=True) gives the raw body.',
  rails: 'request.raw_post gives the raw body; skip_forgery_protection for the webhook action.',
  laravel: '$request->getContent() gives the raw body; leave the webhook path out of CSRF checks.',
};

function snippet(d, what, file, root) {
  const lib = (f) => relImport(path.join(root, file), path.join(root, OUT, 'lib', f));
  const ts = d.language === 'ts';
  const fw = d.framework;
  if (what === 'payments' && file.includes('webhooks')) {
    const handle = `  const got = await provider(id).parseWebhook(raw, headers, {env: process.env});
  if (!got.ok) return BAD; // the signature did not match: nothing changes
  if (got.ignore) return OK;
  // yours: find the order by got.orderId, check amountMatches(order, got), mark it paid once (got.eventId)`;
    const imp = `import {provider, amountMatches} from '${lib('payments/index.mjs')}';`;
    if (fw === 'next' && d.router === 'pages') return `${imp}\n\nexport const config = {api: {bodyParser: false}}; // the signature is checked on the exact bytes\n\nexport default async function handler(req${ts ? ': any' : ''}, res${ts ? ': any' : ''}) {\n  const chunks${ts ? ': Buffer[]' : ''} = [];\n  for await (const c of req) chunks.push(c);\n  const raw = Buffer.concat(chunks).toString('utf8');\n  const id = String(req.query.provider), headers = req.headers;\n${handle.replace('return BAD', 'return res.status(400).end()').replace('return OK', 'return res.status(200).end()')}\n  res.status(200).end();\n}\n`;
    if (fw === 'next') return `${imp}\n\nexport const runtime = 'nodejs';\n\nexport async function POST(request${ts ? ': Request' : ''}, {params}${ts ? ': {params: Promise<{provider: string}>}' : ''}) {\n  const {provider: id} = await params;\n  const raw = await request.text(); // the signature is checked on the exact bytes\n  const headers = Object.fromEntries(request.headers);\n${handle.replace('return BAD', "return new Response('bad signature', {status: 400})").replace('return OK', "return new Response('ok')")}\n  return new Response('ok');\n}\n`;
    if (fw === 'sveltekit' || fw === 'astro') return `${imp}\n${fw === 'astro' ? '\nexport const prerender = false;\n' : ''}\nexport async function POST({request, params}${ts ? ': any' : ''}) {\n  const id = params.provider;\n  const raw = await request.text();\n  const headers = Object.fromEntries(request.headers);\n${handle.replace('return BAD', "return new Response('bad signature', {status: 400})").replace('return OK', "return new Response('ok')")}\n  return new Response('ok');\n}\n`;
    if (fw === 'remix') return `${imp}\n\nexport async function action({request, params}${ts ? ': any' : ''}) {\n  const id = params.provider;\n  const raw = await request.text();\n  const headers = Object.fromEntries(request.headers);\n${handle.replace('return BAD', "return new Response('bad signature', {status: 400})").replace('return OK', "return new Response('ok')")}\n  return new Response('ok');\n}\n`;
    if (fw === 'nuxt') return `${imp}\n\nexport default defineEventHandler(async (event) => {\n  const id = getRouterParam(event, 'provider');\n  const raw = (await readRawBody(event, 'utf8')) || '';\n  const headers = getHeaders(event);\n${handle.replace('return BAD', "{ setResponseStatus(event, 400); return 'bad signature'; }").replace('return OK', "return 'ok'")}\n  return 'ok';\n});\n`;
  }
  if (what === 'payments') {
    const imp = `import {provider} from '${lib('payments/index.mjs')}';\n// prices stay on the server: connect-ai/lib/plans.example.mjs shows the shape. The page only sends a plan id`;
    const body = `  // yours: make the order from YOUR price list (never an amount from the page) and save it as pending
  const order = await createOrder(plan); // {id, plan, planName, amount, currency}
  const {url} = await provider(id).createCheckout(order, {env: process.env, baseUrl: process.env.PUBLIC_URL});`;
    if (fw === 'next' && d.router === 'pages') return `${imp}\n\nexport default async function handler(req${ts ? ': any' : ''}, res${ts ? ': any' : ''}) {\n  const {plan, provider: id} = req.body;\n${body}\n  res.json({url});\n}\n`;
    if (fw === 'next') return `${imp}\n\nexport const runtime = 'nodejs';\n\nexport async function POST(request${ts ? ': Request' : ''}) {\n  const {plan, provider: id} = await request.json();\n${body}\n  return Response.json({url});\n}\n`;
    if (fw === 'nuxt') return `${imp}\n\nexport default defineEventHandler(async (event) => {\n  const {plan, provider: id} = await readBody(event);\n${body}\n  return {url};\n});\n`;
    return `${imp}\n\nexport async function ${fw === 'remix' ? 'action' : 'POST'}({request}${ts ? ': any' : ''}) {\n  const {plan, provider: id} = await request.json();\n${body}\n  return new Response(JSON.stringify({url}), {headers: {'content-type': 'application/json'}});\n}\n`;
  }
  if (what === 'login') {
    const cb = file.includes('callback');
    const imp = `import {startLogin, finishLogin, sameState} from '${lib('oauth.mjs')}';`;
    const redirect = "const redirectUri = `${process.env.PUBLIC_URL}/api/login/${id}/callback`; // the same address you register in the console";
    if (!cb) return `${imp}\n\n// GET /api/login/<provider>: send the person to Kakao / Naver / Google\n// ${redirect}\n// const {url, state, verifier} = startLogin(id, {env: process.env, redirectUri});\n// keep state and verifier in an httpOnly cookie, then redirect to url\n`;
    return `${imp}\n\n// GET /api/login/<provider>/callback?code=&state=\n// if (!sameState(stateFromCookie, query.state)) refuse\n// const me = await finishLogin(id, {code, state, verifier, redirectUri, env: process.env});\n// me = {subject, email, verified}: find or make YOUR user by (provider, subject), then start YOUR session\n`;
  }
  return '';
}

// the HTTP calls a provider makes, read from the copied file itself (for Django, Flask, Rails, Laravel: the .mjs does not run there)
function httpCalls(src, id) {
  const m = new RegExp(`^  ${id}: \\{([\\s\\S]*?)^  \\},?$`, 'm').exec(src);
  if (!m) return [];
  const block = m[1];
  const base = (/base:\s*\(\)\s*=>\s*'([^']+)'/.exec(block) || [])[1] || '';
  const out = new Set();
  for (const u of block.matchAll(/'(https:\/\/[^'$]+)'|`(https:\/\/[^`]+)`|this\.base\(\)\s*\+\s*'([^']+)'/g)) out.add(u[1] || (u[2] || '').replace(/\$\{[^}]+\}/g, '{id}') || base + u[3]);
  return [...out];
}

function existingNotes(d, what, ids) {
  const out = [];
  if (what === 'payments') {
    if (d.payments.includes('stripe')) out.push(`You already have Stripe: keep it. Stripe's sign-up country list has no South Korea (https://stripe.com/global); for Korean cards in 원 add Toss Payments next to it${ids.includes('toss') ? ' (that is what this adds)' : ' (--pay toss)'}.`);
    for (const p of d.payments.filter((x) => x !== 'stripe')) out.push(`You already have ${p}: keep it. Add only what it does not cover; one webhook route per provider is enough.`);
  }
  if (what === 'login') {
    if (d.auth.includes('next-auth') || d.auth.includes('auth.js')) out.push('You already have next-auth (Auth.js): add Kakao and Naver as providers there instead of a second login system. connect-ai/lib/oauth.mjs shows the endpoints and the profile fields to compare.');
    else if (d.auth.includes('better-auth')) out.push('You already have Better Auth: it has Kakao, Naver and Google providers; turn them on there. connect-ai/lib/oauth.mjs is a reference.');
    else if (d.auth.length) out.push(`You already have ${d.auth.join(', ')}: keep one login system. Add Kakao / Naver there if it can; use connect-ai/lib/oauth.mjs only for what it cannot.`);
  }
  if (what === 'db' || what === 'payments') {
    if (d.db.length) out.push(`You already have ${d.db.join(', ')}: keep your database. Store orders and webhook events there (order: id, provider, plan, amount, currency, status, providerRef, paymentRef, createdAt; event id for "once only").${what === 'db' ? ' connect-ai/lib/store.mjs is then a reference.' : ''}`);
  }
  return out;
}

async function envNames(what, ids, kit) {
  const lines = [];
  if (what === 'payments') {
    let P = {};
    try { ({PROVIDERS: P} = await import(pathToFileURL(path.join(kit, 'templates', 'service', 'lib', 'payments', 'index.mjs')).href)); } catch {}
    lines.push(`PAYMENTS=${ids.join(',')}`, 'PUBLIC_URL=');
    for (const id of ids) for (const k of (P[id] && P[id].needs) || []) lines.push(`${k}=`);
  }
  if (what === 'login') {
    let L = {};
    try { ({LOGIN_PROVIDERS: L} = await import(pathToFileURL(path.join(kit, 'templates', 'service', 'lib', 'oauth.mjs')).href)); } catch {}
    lines.push(`LOGINS=${ids.join(',')}`, 'PUBLIC_URL=');
    for (const id of ids) for (const k of (L[id] && L[id].needs) || []) lines.push(`${k}=`);
  }
  if (what === 'db') lines.push(`DB=${ids[0] || 'json'}`, ...(['sql'].includes(ids[0]) ? ['DATABASE_URL='] : []), ...(['kv'].includes(ids[0]) ? ['KV_DRIVER='] : []));
  return [...new Set(lines)];
}

function integrateMd(d, what, ids, {root, routeFiles, envLines, calls, notes, legal}) {
  const L = [];
  const fwName = d.framework + (d.version ? ' ' + d.version : '') + (d.router ? ` (${d.router} router)` : '');
  L.push(`# Add ${what} to this app`, '', `connect-ai-developer wrote the files in connect-ai/ only. Nothing of yours was changed. Read this, then wire it in yourself (or ask your agent to).`, '');
  L.push('## What was found', '', `- framework: ${fwName}`, `- language: ${d.language || 'unknown'}, package manager: ${d.packageManager || 'unknown'}`);
  L.push(`- login: ${d.auth.join(', ') || 'none found'}; database: ${d.db.join(', ') || 'none found'}; payments: ${d.payments.join(', ') || 'none found'}; hosting: ${d.hosting.join(', ') || 'none found'}`);
  L.push(`- .env files (names only, never opened): ${d.envFiles.join(', ') || 'none'}`, '');
  if (notes.length) { L.push('## What you already have', ''); for (const n of notes) L.push(`- ${n}`); L.push(''); }

  if (what === 'legal') {
    L.push('## Legal pages', '');
    if (legal.length) L.push(`The frames are in connect-ai/legal/ (${legal.length} files). Every business fact is left blank for you to fill (business.json and the blanks in the pages); then link the pages in your footer and your menu (Paddle's domain review looks for Terms, Refund Policy and Privacy in the navigation).`);
    else L.push(`This kit version has no legal page writer yet. Run \`npx ${KIT} legal\` when it does, then link the pages in your footer and your menu.`);
    L.push('');
  }
  const fw = d.framework;
  if (what === 'payments' || what === 'login') {
    L.push('## Routes to add', '');
    if (routeFiles.length) {
      for (const f of routeFiles) L.push(`### ${f}`, '', '```' + (d.language === 'ts' ? 'ts' : 'js'), snippet(d, what, f, root).trimEnd(), '```', '');
      if (what === 'payments') L.push(`Webhooks: ${RAW[fw]}`, '');
    } else if (SERVERS.includes(fw)) {
      const p = what === 'login' ? ['GET /api/login/:provider', 'GET /api/login/:provider/callback'] : ['POST /api/checkout', 'POST /api/webhooks/:provider'];
      L.push(`Add ${p.join(' and ')} to your ${fw} server, with the code in connect-ai/lib (import it by its path).`, '');
      if (what === 'payments') L.push(`Webhooks need the raw body: ${RAW[fw]}`, '');
      if (what === 'payments' && fw === 'express') L.push('```js', `import {provider, amountMatches} from './${OUT}/lib/payments/index.mjs';`, '', "app.post('/api/webhooks/:provider', express.raw({type: '*/*'}), async (req, res) => {", "  const got = await provider(req.params.provider).parseWebhook(req.body.toString('utf8'), req.headers, {env: process.env});", '  if (!got.ok) return res.status(400).end(); // the signature did not match: nothing changes', '  // yours: find the order (got.orderId), check amountMatches(order, got), mark it paid once (got.eventId)', '  res.status(200).end();', '});', '```', '');
    } else if (BACKENDS.includes(fw)) {
      L.push(`The files in connect-ai/lib are JavaScript: they do not run in ${fw}. They are the reference for the calls your server makes:`, '');
      for (const [id, list] of calls) { L.push(`- ${id}:`); for (const u of list) L.push(`  - ${u}`); }
      if (what === 'payments') L.push('', `Webhooks: ${RAW[fw]}`);
      L.push('');
    } else if (fw === 'unknown') {
      L.push(`No framework was found here. Tell your agent which one this is, or start a service that already has these routes: \`npx ${KIT} new\`.`, '');
    } else {
      L.push(`This looks like a browser-only app (${fw}). Payment and login secrets must stay on a server: put these routes in a small server (\`npx ${KIT} new\`) or in your host's functions, never in the page.`, '');
    }
    if (what === 'payments' && ids.includes('toss')) L.push('### Toss Payments: two more pieces', '', 'createCheckout for toss returns PUBLIC_URL/pay/toss/<order id>: the buyer pays in Toss\'s own window on that page of yours.', '', '- the page: an element id="toss" with data-client-key (TOSS_CLIENT_KEY), data-order, data-amount, data-name, data-customer, data-success (PUBLIC_URL/pay/return/toss?order=<order id>) and data-fail; empty #payment-method and #agreement; a button #pay; then https://js.tosspayments.com/v2/standard and connect-ai/public/toss.js (the starter\'s widget script, SDK v2)', '- the return route (GET /pay/return/toss): `await provider(\'toss\').handleReturn(Object.fromEntries(url.searchParams), order, {env: process.env})` confirms the payment with the secret key after checking the order id and amount; status paid or pending', '');
    if (d.language === 'ts' && routeFiles.length) L.push('TypeScript: importing .mjs needs "allowJs": true in tsconfig.json (create-next-app sets it).', '');
  }
  if (what === 'db') {
    L.push('## Records', '', '```js', `import {openStore} from './${OUT}/lib/store.mjs';`, '', `const store = await openStore(process.env.DB || '${ids[0] || 'json'}', {dir: process.cwd()});`, "await store.put('orders', order.id, order);   // get(table, id), find(table, field, value), list(table), del(table, id)", '```', '', 'Tables the starter uses: users, sessions, orders, events, files. DB=sql and DB=kv need the packages named at the top of connect-ai/lib/adapters.mjs.', '');
  }

  if (envLines.length) L.push('## .env.example (names only)', '', 'Add these names to your .env.example; the values go in .env, which stays out of git. Test keys only.', '', '```', ...envLines, '```', '');
  const steps = what === 'payments' || what === 'login' ? ids.filter((id) => id !== 'mock') : [];
  L.push('## Next', '');
  for (const id of steps) L.push(`- \`${connectCmd(id)}\`  ${what === 'login' ? 'make the app in the console and put its keys in .env' : 'test keys from the console into .env'} (you sign in; values are never shown)`);
  if (what === 'login') L.push('- register this callback in each console: PUBLIC_URL + /api/login/<provider>/callback');
  L.push(`- \`npx ${KIT} keys\`  which keys are set, test or live (values never shown)`, `- \`npx ${KIT} check\`  live keys, .env in git, secrets in the page`, d.git.repo ? '- commit connect-ai/ on its branch, review it, then merge it yourself' : '- git init, so the next run lands on its own branch', '');
  return L.join('\n');
}

// is connect-ai/ ours? (a marker file the kit writes on its first run)
function ours(out) {
  try { const m = JSON.parse(fs.readFileSync(path.join(out, MARKER), 'utf8')); return m && m.by === KIT; } catch { return false; }
}
// every existing part of the way from connect-ai/ to the file must be a real folder (no link out)
function safeDest(out, rel) {
  const parts = rel.split('/');
  let p = out;
  for (const part of parts.slice(0, -1)) {
    p = path.join(p, part);
    try { const st = fs.lstatSync(p); if (st.isSymbolicLink() || !st.isDirectory()) return null; } catch { break; }
  }
  const f = path.join(out, ...parts);
  try { if (fs.lstatSync(f).isSymbolicLink()) return null; } catch {}
  return f;
}

// real files under a folder (links are not followed)
const walkFiles = (p) => fs.readdirSync(p, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? walkFiles(path.join(p, e.name)) : e.isFile() ? [path.join(p, e.name)] : []));

const DEFAULT_IDS = {payments: ['mock'], login: ['kakao', 'naver', 'google'], db: ['json'], legal: []};

// Writes new files under connect-ai/ (never anything else). Returns {status, branch, wrote, skipped, detect, next, why}.
// status: written | dirty (uncommitted changes: nothing written) | refused (connect-ai/ is not ours, a link, or git said no)
export async function planAdopt(dir, what, ids = [], {kit = KIT_DIR, market, sells, log = () => {}} = {}) {
  if (!WHAT.includes(what)) throw new Error(`adopt what? ${WHAT.join(', ')}`);
  const root = fs.realpathSync(dir);
  const d = detect(root);
  const out = path.join(root, OUT);
  ids = [].concat(ids || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  if (!ids.length) ids = DEFAULT_IDS[what];
  const res = {status: null, what, ids, branch: null, wrote: [], skipped: [], detect: d, next: [], why: null};
  const stop = (status, why) => Object.assign(res, {status, why, next: status === 'dirty' ? ['git add -A && git commit -m "..."   (or git stash)', `npx ${KIT} adopt ${what}   again`] : []});

  const check = () => {
    let st = null;
    try { st = fs.lstatSync(out); } catch {}
    if (!st) return null;
    if (st.isSymbolicLink() || !st.isDirectory()) return `${OUT} is a link or a file, not a folder this kit made: nothing written.`;
    if (!ours(out)) return `${OUT}/ already exists and this kit did not make it (no ${MARKER} in it): nothing written. Rename it, then run adopt again.`;
    return null;
  };
  let no = check();
  if (no) return stop('refused', no);

  if (d.git.repo) {
    if (!d.git.clean) return stop('dirty', `There are uncommitted changes (${d.git.changed} ${d.git.changed === 1 ? 'path' : 'paths'}). Commit or stash them first, so the new files land on their own branch: nothing written.`);
    const branch = `${OUT}/add-${what}`;
    if (d.git.branch !== branch) {
      const exists = git(root, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + branch).status === 0;
      const r = git(root, 'switch', ...(exists ? [branch] : ['-c', branch]));
      if (r.status !== 0) return stop('refused', `git could not switch to ${branch}: ${(r.stderr || '').split('\n')[0].slice(0, 200)}. Nothing written.`);
      log(`  branch  ${branch}${exists ? '' : ' (new, local only)'}`);
    }
    res.branch = branch;
    no = check(); // that branch may carry its own connect-ai/
    if (no) return stop('refused', no);
  } else d.notes.push('not a git repository: the files are written without a branch (git init first to keep them apart)');

  const T = path.join(kit, 'templates', 'service', 'lib');
  // the files and, following their relative imports, what they need
  const want = new Map(FILES[what].map(([to, from]) => [to, path.join(T, from)]));
  for (let queue = [...want.values()]; queue.length;) {
    const from = queue.shift();
    let src = '';
    try { src = fs.readFileSync(from, 'utf8'); } catch { continue; }
    for (const m of src.matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const abs = path.resolve(path.dirname(from), m[1]);
      const rel = 'lib/' + posix(path.relative(T, abs));
      if (!rel.startsWith('lib/..') && !want.has(rel)) { want.set(rel, abs); queue.push(abs); }
    }
  }
  if (what === 'payments' && ids.includes('toss')) want.set('public/toss.js', path.join(kit, 'templates', 'service', 'public', 'toss.js'));

  // ids the kit knows
  if (what === 'payments' || what === 'login') {
    let known = [];
    try {
      known = what === 'payments'
        ? Object.keys((await import(pathToFileURL(path.join(T, 'payments', 'index.mjs')).href)).PROVIDERS)
        : Object.keys((await import(pathToFileURL(path.join(T, 'oauth.mjs')).href)).LOGIN_PROVIDERS);
    } catch {}
    const bad = ids.filter((id) => known.length && !known.includes(id));
    for (const id of bad) res.skipped.push({file: id, why: `unknown ${what === 'payments' ? 'payment provider' : 'login'}: ${known.join(', ')}`});
    ids = ids.filter((id) => !bad.includes(id));
    res.ids = ids;
  }

  fs.mkdirSync(out, {recursive: true});
  const write = (rel, content) => {
    const f = safeDest(out, rel);
    if (!f) { res.skipped.push({file: `${OUT}/${rel}`, why: 'a link on the way: not written'}); return; }
    if (fs.existsSync(f)) {
      const same = fs.readFileSync(f, 'utf8') === content;
      res.skipped.push({file: `${OUT}/${rel}`, why: same ? 'already there, the same' : 'already there and changed: yours is kept'});
      return;
    }
    fs.mkdirSync(path.dirname(f), {recursive: true});
    fs.writeFileSync(f, content);
    res.wrote.push(`${OUT}/${rel}`);
  };
  // the marker first: from now on connect-ai/ is ours
  const markerFile = path.join(out, MARKER);
  let mark = {by: KIT, what: [], ids: {}, hashes: {}};
  try { mark = {...mark, ...JSON.parse(fs.readFileSync(markerFile, 'utf8'))}; } catch {}
  mark.what = WHAT.filter((w) => w === what || (mark.what || []).includes(w));
  mark.ids = {...mark.ids, [what]: ids};
  const saveMark = () => { if (!fs.existsSync(markerFile) || !fs.lstatSync(markerFile).isSymbolicLink()) fs.writeFileSync(markerFile, JSON.stringify(mark, null, 2) + '\n'); };
  saveMark();

  for (const [rel, from] of want) {
    let content;
    try { content = fs.readFileSync(from, 'utf8'); } catch { res.skipped.push({file: `${OUT}/${rel}`, why: 'not in this kit version yet'}); continue; }
    write(rel, content);
  }

  // legal: the kit's own writer, when this version has one
  const legal = [];
  if (what === 'legal') {
    const lf = path.join(kit, 'lib', 'legal.mjs');
    if (fs.existsSync(lf)) {
      try {
        const m = await import(pathToFileURL(lf).href);
        if (typeof m.writeLegal !== 'function') throw new Error('lib/legal.mjs has no writeLegal');
        const target = path.join(out, 'legal');
        if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw new Error('connect-ai/legal is a link');
        // writeLegal(dir) writes dir/legal/ and keeps a page that is already there
        const lr = await m.writeLegal(out, {market, sells});
        for (const f of (lr && lr.written) || []) { legal.push(f); res.wrote.push(`${OUT}/${f}`); }
        for (const f of (lr && lr.kept) || []) res.skipped.push({file: `${OUT}/${f}`, why: 'already there: yours is kept'});
      } catch (e) { res.skipped.push({file: `${OUT}/legal`, why: `legal pages not written: ${String(e && e.message || e).slice(0, 160)}`}); }
    } else res.skipped.push({file: `${OUT}/legal`, why: 'this kit version has no legal page writer yet'});
  }

  // INTEGRATE.md: one part for each thing adopted so far. Rewritten only while it is still exactly what the kit wrote;
  // once you have edited it, it is yours and this part goes to INTEGRATE-<what>.md instead
  const partFor = async (w, wIds) => {
    const calls = [];
    if (BACKENDS.includes(d.framework) && (w === 'payments' || w === 'login')) {
      let src = '';
      try { src = fs.readFileSync(path.join(T, w === 'login' ? 'oauth.mjs' : 'payments/index.mjs'), 'utf8'); } catch {}
      for (const id of wIds) calls.push([id, httpCalls(src, id)]);
    }
    const legalFiles = [];
    const ld = path.join(out, 'legal');
    if (w === 'legal' && fs.existsSync(ld) && !fs.lstatSync(ld).isSymbolicLink()) legalFiles.push(...walkFiles(ld));
    return integrateMd(d, w, wIds, {root, routeFiles: w === 'payments' || w === 'login' ? routes(d, w) : [], envLines: await envNames(w, wIds, kit), calls, notes: existingNotes(d, w, wIds), legal: legalFiles});
  };
  const parts = [];
  for (const w of mark.what) parts.push(await partFor(w, w === what ? ids : (mark.ids[w] || DEFAULT_IDS[w])));
  const doc = parts.join('\n---\n\n');
  const integ = path.join(out, 'INTEGRATE.md');
  const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
  if (!fs.existsSync(integ)) write('INTEGRATE.md', doc);
  else {
    const cur = fs.readFileSync(integ, 'utf8');
    if (cur === doc) res.skipped.push({file: `${OUT}/INTEGRATE.md`, why: 'already there, the same'});
    else if (!fs.lstatSync(integ).isSymbolicLink() && mark.hashes['INTEGRATE.md'] === sha(cur)) { fs.writeFileSync(integ, doc); res.wrote.push(`${OUT}/INTEGRATE.md`); }
    else { res.skipped.push({file: `${OUT}/INTEGRATE.md`, why: `changed by you: kept; this part is in INTEGRATE-${what}.md`}); write(`INTEGRATE-${what}.md`, parts[mark.what.indexOf(what)]); }
  }
  try { if (!fs.lstatSync(integ).isSymbolicLink()) mark.hashes = {...mark.hashes, 'INTEGRATE.md': sha(fs.readFileSync(integ, 'utf8'))}; } catch {}
  const envLines = await envNames(what, ids, kit);
  if (envLines.length) write(`${what}.env.example`, `# Names only. Add them to your .env.example; the values go in .env (not in git). Test keys only.\n${envLines.join('\n')}\n`);
  saveMark();

  const routeFiles = what === 'payments' || what === 'login' ? routes(d, what) : [];
  res.status = 'written';
  res.routes = routeFiles;
  res.next = [...(what === 'payments' || what === 'login' ? ids.filter((id) => id !== 'mock').map(connectCmd) : []),
    ...(what === 'payments' && ids.every((id) => id === 'mock') ? [`npx ${KIT} setup   (pick real providers, then adopt payments --pay <ids>)`] : []),
    `open ${OUT}/INTEGRATE.md and wire it in`, `npx ${KIT} check`,
    res.branch ? `git add ${OUT} && git commit -m "Add ${what} (connect-ai)"   on ${res.branch}; merge it into ${d.git.branch || 'your branch'} yourself` : 'git init, so the next run lands on its own branch'];
  return res;
}

// ---------------------------------------------------------------------------------------------------------------
// screen

export function printDetect(d, log = console.log) {
  const row = (k, v, paint = (x) => x) => log(`  ${dimmed(k.padEnd(10))}${paint(v)}`);
  log('');
  log('  ' + gold('이 앱') + dimmed('  what is here') + '   ' + dimmed(redact(d.dir)));
  log('');
  row('framework', `${d.framework}${d.version ? ' ' + d.version : ''}${d.router ? ` (${d.router} router)` : ''}`, white);
  row('language', `${d.language || 'unknown'}   ${dimmed('package manager')} ${d.packageManager || 'unknown'}`);
  row('login', d.auth.join(', ') || dimmed('none found'));
  row('database', d.db.join(', ') || dimmed('none found'));
  row('payments', d.payments.join(', ') || dimmed('none found'));
  row('hosting', d.hosting.join(', ') || dimmed('none found'));
  row('.env', d.envFiles.length ? d.envFiles.join(', ') + dimmed('   (names only, never opened)') : dimmed('none'));
  row('tests', d.hasTests ? 'yes' : 'none found');
  row('git', d.git.repo ? `${d.git.branch || 'detached'}, ${d.git.clean ? 'clean' : `${d.git.changed} uncommitted`}` : 'not a repository', d.git.repo && !d.git.clean ? soft : (x) => x);
  for (const n of d.notes) row('', n, dimmed);
  log('');
}

export function printAdopt(r, log = console.log) {
  printDetect(r.detect, log);
  if (r.status !== 'written') { log('  ' + soft(r.why)); log(''); for (const n of r.next) log(`  ${gold('›')} ${white(n)}`); log(''); return; }
  log('  ' + gold(`adopt ${r.what}`) + (r.branch ? dimmed(`   on branch ${r.branch}`) : ''));
  for (const f of r.wrote) log(`  ${gold('+')} ${f}`);
  for (const s of r.skipped) log(`  ${dimmed('·')} ${dimmed(s.file + ': ' + s.why)}`);
  log('');
  for (const n of r.next) log(`  ${gold('›')} ${white(n)}`);
  log('');
}
