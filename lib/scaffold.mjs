// `new`, `add payments`, `add db`: make a service from the starter and change its settings.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {KIT} from './name.mjs';
import {PROVIDERS} from '../templates/service/lib/payments/index.mjs';
import {makePlan} from './gate.mjs';
import {KV, sqlKind, depsFor, FILE_LIBS} from '../templates/service/lib/adapters.mjs';
import {migration} from '../templates/service/lib/store.mjs';
import {RECORDS, FILE_STORES} from './storage.mjs';
import {LOGIN_PROVIDERS, redirectUris} from '../templates/service/lib/oauth.mjs';
import {writeLegal} from './legal.mjs';

export const TEMPLATE = path.join(KIT, 'templates', 'service');
export const DBS = ['json', 'sqlite', 'firestore', 'supabase', 'sql', 'kv'];
export const FILES = ['local', 'firebase', 'supabase', 's3', 'gcs', 'azure'];
// what a person picks in setup: one place for records and files
export const STORAGES = {
  local: {db: 'sqlite', files: 'local'},
  firebase: {db: 'firestore', files: 'firebase'},
  supabase: {db: 'supabase', files: 'supabase'},
  r2: {db: 'sqlite', files: 's3'},
};

function copyDir(from, to) {
  fs.mkdirSync(to, {recursive: true});
  for (const e of fs.readdirSync(from, {withFileTypes: true})) {
    if (['node_modules', 'data', '.env'].includes(e.name)) continue;
    const a = path.join(from, e.name), b = path.join(to, e.name === 'gitignore.txt' ? '.gitignore' : e.name);
    if (e.isDirectory()) copyDir(a, b); else if (e.isFile()) fs.copyFileSync(a, b);
  }
}

function setEnv(file, pairs) {
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  for (const [k, v] of Object.entries(pairs)) {
    const re = new RegExp(`^\\s*#?\\s*${k}=.*$`, 'm');
    if (re.test(text)) text = text.replace(re, `${k}=${v}`); else text += (text.endsWith('\n') || !text ? '' : '\n') + `${k}=${v}\n`;
  }
  fs.writeFileSync(file, text, {mode: 0o600});
}
const readEnvValue = (file, k) => { const m = new RegExp(`^\\s*${k}=(.*)$`, 'm').exec(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''); return m ? m[1].trim() : null; };

export function newService(dest, {name, db = 'json', files = 'local', payments = ['mock'], currency = 'KRW', storage} = {}) {
  if (storage) { const e = storageEnv(resolveStorage(storage)); db = e.db; files = e.files; }
  dest = path.resolve(dest);
  if (fs.existsSync(dest) && fs.readdirSync(dest).length) throw new Error(`${dest} is not empty. Pick a new folder.`);
  if (!DBS.includes(db)) throw new Error(`DB: ${DBS.join(', ')}`);
  if (!FILES.includes(files)) throw new Error(`files: ${FILES.join(', ')}`);
  for (const p of payments) if (!PROVIDERS[p]) throw new Error(`payment: ${Object.keys(PROVIDERS).join(', ')}`);
  copyDir(TEMPLATE, dest);
  const app = name || path.basename(dest);
  const pkgFile = path.join(dest, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  pkg.name = app.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'my-service';
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
  fs.copyFileSync(path.join(dest, '.env.example'), path.join(dest, '.env'));
  setEnv(path.join(dest, '.env'), {APP_NAME: app, DB: db, FILES: files, PAYMENTS: payments.join(','), CURRENCY: currency, MOCK_WEBHOOK_SECRET: crypto.randomBytes(24).toString('base64url')});
  if (db !== 'firestore') fs.rmSync(path.join(dest, 'firestore.rules'), {force: true});
  if (files !== 'firebase') fs.rmSync(path.join(dest, 'storage.rules'), {force: true});
  if (db !== 'supabase' && files !== 'supabase') fs.rmSync(path.join(dest, 'supabase'), {recursive: true, force: true});
  else if (files !== 'supabase') fs.rmSync(path.join(dest, 'supabase', 'migrations', '0002_storage.sql'), {force: true});
  let extra = files === 's3' ? S3_KEYS : [];
  if (storage) extra = addStorage(dest, storage).empty;
  else { if (db !== 'json' && db !== 'sqlite') addDb(dest, db); if (files !== 'local') addFiles(dest, files); }
  return {dir: dest, db, files, payments, missing: [...new Set([...payments.flatMap((p) => PROVIDERS[p].needs.filter((k) => k !== 'MOCK_WEBHOOK_SECRET')), ...extra])]};
}
const S3_KEYS = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];

// firebase.json with the parts in use: Firestore rules, Storage rules, and the emulators for them
function writeFirebaseJson(dir, {firestore, storage}) {
  const f = path.join(dir, 'firebase.json');
  const j = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  j.emulators = j.emulators || {};
  if (firestore) { j.firestore = j.firestore || {rules: 'firestore.rules'}; j.emulators.firestore = j.emulators.firestore || {port: 8080}; }
  if (storage) { j.storage = j.storage || {rules: 'storage.rules'}; j.emulators.storage = j.emulators.storage || {port: 9199}; }
  j.emulators.ui = j.emulators.ui || {enabled: true, port: 4000};
  fs.writeFileSync(f, JSON.stringify(j, null, 2) + '\n');
}

export function addPayments(dir, ids) {
  dir = path.resolve(dir);
  const env = path.join(dir, '.env');
  if (!fs.existsSync(env)) throw new Error('No .env here. Run this inside a service made with: new');
  for (const p of ids) if (!PROVIDERS[p]) throw new Error(`payment: ${Object.keys(PROVIDERS).join(', ')}`);
  const cur = String(readEnvValue(env, 'PAYMENTS') || 'mock').split(',').map((s) => s.trim()).filter(Boolean);
  const next = [...new Set([...cur, ...ids])];
  const pairs = {PAYMENTS: next.join(',')};
  for (const p of ids) for (const k of PROVIDERS[p].needs) if (readEnvValue(env, k) === null) pairs[k] = '';
  if (ids.includes('paypal')) pairs.PAYPAL_ENV = 'sandbox';
  if (ids.includes('polar')) pairs.POLAR_SERVER = 'sandbox';
  if (ids.includes('lemonsqueezy')) pairs.LEMONSQUEEZY_TEST_MODE = '1';
  setEnv(env, pairs);
  const missing = ids.flatMap((p) => PROVIDERS[p].needs.filter((k) => !readEnvValue(env, k)));
  return {payments: next, missing};
}

export function addDb(dir, kind, {url, kv} = {}) {
  dir = path.resolve(dir);
  if (!DBS.includes(kind)) throw new Error(`DB: ${DBS.join(', ')}`);
  const env = path.join(dir, '.env');
  if (!fs.existsSync(env)) throw new Error('No .env here. Run this inside a service made with: new');
  const pairs = {DB: kind};
  if (kind === 'firestore') {
    if (!fs.existsSync(path.join(dir, 'firestore.rules'))) fs.copyFileSync(path.join(TEMPLATE, 'firestore.rules'), path.join(dir, 'firestore.rules'));
    writeFirebaseJson(dir, {firestore: true});
    if (readEnvValue(env, 'FIRESTORE_EMULATOR_HOST') === null) pairs.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    if (readEnvValue(env, 'FIREBASE_PROJECT_ID') === null) pairs.FIREBASE_PROJECT_ID = 'demo-local';
  }
  if (kind === 'supabase') {
    const m = path.join(dir, 'supabase', 'migrations');
    if (!fs.existsSync(path.join(m, '0001_init.sql'))) { fs.mkdirSync(m, {recursive: true}); fs.copyFileSync(path.join(TEMPLATE, 'supabase', 'migrations', '0001_init.sql'), path.join(m, '0001_init.sql')); }
    if (readEnvValue(env, 'SUPABASE_URL') === null) pairs.SUPABASE_URL = 'http://127.0.0.1:54321';
    if (readEnvValue(env, 'SUPABASE_SERVICE_ROLE_KEY') === null) pairs.SUPABASE_SERVICE_ROLE_KEY = '';
  }
  if (kind === 'sql') {
    // DATABASE_URL: a full pglite: path works as is; a bare scheme (postgres://) is a hint, you paste the real one
    const full = url && !/^[a-z]+:\/\/$/.test(url);
    if (full || readEnvValue(env, 'DATABASE_URL') === null || !readEnvValue(env, 'DATABASE_URL')) pairs.DATABASE_URL = full ? url : '';
    const k = sqlKind(full ? url : (url || 'pglite:'));
    const dialect = k ? k.dialect : 'postgresql';
    const m = path.join(dir, 'migrations');
    fs.mkdirSync(m, {recursive: true});
    fs.writeFileSync(path.join(m, `0001_init.${dialect}.sql`), migration(dialect));
    if (k?.id === 'libsql' && readEnvValue(env, 'DATABASE_AUTH_TOKEN') === null) pairs.DATABASE_AUTH_TOKEN = '';
    addDeps(dir, depsFor({db: 'sql', url: full ? url : (url || 'pglite:')}));
  }
  if (kind === 'kv') {
    const d = KV[kv || 'fs'];
    if (!d) throw new Error(`KV_DRIVER: ${Object.keys(KV).join(', ')}`);
    pairs.KV_DRIVER = kv || 'fs';
    for (const n of d.need) if (readEnvValue(env, n) === null) pairs[n] = '';
    addDeps(dir, depsFor({db: 'kv', kv: kv || 'fs'}));
  }
  setEnv(env, pairs);
  const empty = Object.entries(pairs).filter(([k, v]) => v === '' && k !== 'SUPABASE_SERVICE_ROLE_KEY').map(([k]) => k);
  if (kind === 'sql' || kind === 'kv') return {db: kind, next: (empty.length ? `paste ${empty.join(', ')} into .env, then ` : '') + 'npm install (adds only what this pick needs), then npm start', empty};
  const next = {json: 'nothing to install', sqlite: 'Node 22.13 or newer', firestore: 'firebase emulators:start (Firebase CLI), then npm start', supabase: 'supabase start (Supabase CLI), copy its service_role key into .env, then npm start'}[kind];
  return {db: kind, next};
}

// where uploaded files go
export function addFiles(dir, kind, opts = {}) {
  dir = path.resolve(dir);
  if (!FILES.includes(kind)) throw new Error(`files: ${FILES.join(', ')}`);
  const env = path.join(dir, '.env');
  if (!fs.existsSync(env)) throw new Error('No .env here. Run this inside a service made with: new');
  const pairs = {FILES: kind};
  if (kind === 'firebase') {
    if (!fs.existsSync(path.join(dir, 'storage.rules'))) fs.copyFileSync(path.join(TEMPLATE, 'storage.rules'), path.join(dir, 'storage.rules'));
    writeFirebaseJson(dir, {storage: true});
    if (readEnvValue(env, 'FIREBASE_STORAGE_EMULATOR_HOST') === null) pairs.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199';
    if (readEnvValue(env, 'FIREBASE_PROJECT_ID') === null) pairs.FIREBASE_PROJECT_ID = 'demo-local';
  }
  if (kind === 'supabase') {
    const m = path.join(dir, 'supabase', 'migrations');
    fs.mkdirSync(m, {recursive: true});
    for (const f of ['0001_init.sql', '0002_storage.sql']) if (!fs.existsSync(path.join(m, f))) fs.copyFileSync(path.join(TEMPLATE, 'supabase', 'migrations', f), path.join(m, f));
    if (readEnvValue(env, 'SUPABASE_URL') === null) pairs.SUPABASE_URL = 'http://127.0.0.1:54321';
    if (readEnvValue(env, 'SUPABASE_SERVICE_ROLE_KEY') === null) pairs.SUPABASE_SERVICE_ROLE_KEY = '';
  }
  if (kind === 's3') {
    if (readEnvValue(env, 'S3_REGION') === null || opts.region) pairs.S3_REGION = opts.region ? (opts.region.includes('<') ? '' : opts.region) : 'auto';
    for (const k of S3_KEYS) if (readEnvValue(env, k) === null) pairs[k] = '';
    if (opts.endpoint !== undefined && !readEnvValue(env, 'S3_ENDPOINT')) pairs.S3_ENDPOINT = opts.endpoint.includes('<') ? '' : opts.endpoint;
  }
  if (kind === 'gcs' && readEnvValue(env, 'GCS_BUCKET') === null) pairs.GCS_BUCKET = '';
  if (kind === 'azure') for (const k of ['AZURE_STORAGE_ACCOUNT', 'AZURE_STORAGE_KEY']) if (readEnvValue(env, k) === null) pairs[k] = '';
  if (FILE_LIBS[kind]) addDeps(dir, FILE_LIBS[kind].deps);
  setEnv(env, pairs);
  const empty = Object.entries(pairs).filter(([k, v]) => v === '' && k !== 'SUPABASE_SERVICE_ROLE_KEY').map(([k]) => k);
  const next = {local: 'nothing to install (data/uploads)', firebase: 'firebase emulators:start (needs Java 11+), then npm start. Real projects: Cloud Storage needs the Blaze plan', supabase: 'supabase start (needs Docker), then npm start. The bucket "uploads" is private', s3: 'paste S3_ENDPOINT, S3_BUCKET and the access key pair into .env (R2: Cloudflare dashboard, R2, Manage API tokens), then npm install', gcs: 'paste GCS_BUCKET; the server signs in with its Google identity (no key file in .env), then npm install', azure: 'paste AZURE_STORAGE_ACCOUNT and AZURE_STORAGE_KEY, then npm install'}[kind];
  return {files: kind, next, empty};
}

// one pick for records and files together (setup uses this).
// kind: a shortcut (local, firebase, supabase, r2), or {records: <catalog id>, files: <catalog id>} from lib/storage.mjs
export function resolveStorage(kind) {
  if (typeof kind === 'string' && STORAGES[kind]) {
    const s = STORAGES[kind];
    return {records: {local: 'sqlite', firebase: 'firebase', supabase: 'supabase', r2: 'sqlite'}[kind], files: {local: 'local', firebase: 'firebase', supabase: 'supabase', r2: 'r2'}[kind], db: s.db};
  }
  if (typeof kind === 'string') kind = {records: kind};
  const r = RECORDS.find((x) => x.id === kind?.records), f = FILE_STORES.find((x) => x.id === (kind?.files || r?.files || 'local'));
  if (!r) throw new Error(`records: ${RECORDS.filter((x) => x.wired).map((x) => x.id).join(', ')}`);
  if (!r.wired) throw new Error(`${r.name} is in the comparison but not connected by this kit yet. Pick another, or connect it yourself (the card shows its page).`);
  if (!f) throw new Error(`files: ${FILE_STORES.map((x) => x.id).join(', ')}`);
  return {records: r.id, files: f.id, db: r.use.db};
}
export function storageEnv(sel) {
  const r = RECORDS.find((x) => x.id === sel.records), f = FILE_STORES.find((x) => x.id === sel.files);
  return {db: r.use.db, url: r.use.url, kv: r.use.kv, files: f.use.files, endpoint: f.use.endpoint, region: f.use.region};
}
export function addStorage(dir, kind, {reset = false} = {}) {
  const sel = resolveStorage(kind), e = storageEnv(sel);
  // a different place: the old address must not stay behind under the new name
  if (reset) setEnv(path.join(path.resolve(dir), '.env'), {DATABASE_URL: '', S3_ENDPOINT: ''});
  const a = addDb(dir, e.db, {url: e.url, kv: e.kv}), b = addFiles(dir, e.files, {endpoint: e.endpoint, region: e.region});
  return {storage: sel, db: a.db, files: b.files, empty: [...(a.empty || []), ...(b.empty || [])], next: [a.next, b.next].filter((x) => !/^nothing|^Node 22/.test(x)).join('; ') || 'nothing to install'};
}

// social login (kakao, naver, google): the empty key lines in .env, LOGINS, and the callback addresses to register in each
// provider's console. The keys themselves are yours to paste (each console shows its secret to you, never to the kit).
export function addLogin(dir, ids) {
  dir = path.resolve(dir);
  const env = path.join(dir, '.env');
  if (!fs.existsSync(env)) throw new Error('No .env here. Run this inside a service made with: new');
  ids = [...new Set([].concat(ids || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
  if (!ids.length) throw new Error(`login: ${Object.keys(LOGIN_PROVIDERS).join(', ')}`);
  for (const id of ids) if (!LOGIN_PROVIDERS[id]) throw new Error(`login: ${Object.keys(LOGIN_PROVIDERS).join(', ')}`);
  const cur = String(readEnvValue(env, 'LOGINS') || '').split(',').map((s) => s.trim()).filter((s) => LOGIN_PROVIDERS[s]);
  const logins = [...new Set([...cur, ...ids])];
  const pairs = {LOGINS: logins.join(',')};
  for (const id of ids) for (const k of LOGIN_PROVIDERS[id].needs) if (readEnvValue(env, k) === null) pairs[k] = '';
  setEnv(env, pairs);
  // Supabase keeps one table per kind of record: the logins get theirs (Row Level Security on)
  const mig = path.join(dir, 'supabase', 'migrations');
  if (fs.existsSync(mig) && !fs.existsSync(path.join(mig, '0003_identities.sql'))) fs.copyFileSync(path.join(TEMPLATE, 'supabase', 'migrations', '0003_identities.sql'), path.join(mig, '0003_identities.sql'));
  const missing = logins.flatMap((id) => LOGIN_PROVIDERS[id].needs.filter((k) => !readEnvValue(env, k)));
  const base = `http://127.0.0.1:${readEnvValue(env, 'PORT') || 3000}`;
  // served: false for a service made before v0.4 (no lib/oauth.mjs): the settings are there, the routes are not
  return {logins, missing, redirectUris: redirectUris({PUBLIC_URL: readEnvValue(env, 'PUBLIC_URL') || ''}, base, logins), served: fs.existsSync(path.join(dir, 'lib', 'oauth.mjs'))};
}

// the legal page frames (legal/): what is already there is kept, never written over
export function addLegal(dir, opts = {}) {
  dir = path.resolve(dir);
  const env = path.join(dir, '.env');
  let answers = {};
  try { answers = JSON.parse(fs.readFileSync(path.join(dir, '.connect-ai-dev', 'setup.json'), 'utf8')).answers || {}; } catch {}
  const market = opts.market || answers.buyers || 'korea';
  const sells = opts.sells || answers.sell || 'digital';
  const service = opts.service || readEnvValue(env, 'APP_NAME') || path.basename(dir);
  // served: false for a service made before v0.4 (no lib/legal-pages.mjs): the files are written, no page shows them yet
  return {...writeLegal(dir, {market, sells, service}), served: fs.existsSync(path.join(dir, 'lib', 'legal-pages.mjs'))};
}

// the libraries a pick needs, at exact versions, into the service's package.json
function addDeps(dir, deps) {
  if (!Object.keys(deps).length) return;
  const f = path.join(dir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(f, 'utf8'));
  pkg.dependencies = {...(pkg.dependencies || {}), ...deps};
  pkg.dependencies = Object.fromEntries(Object.entries(pkg.dependencies).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(f, JSON.stringify(pkg, null, 2) + '\n');
}

// the bigger starter: Next.js + Better Auth. It downloads packages from npm, so it is a plan you approve.
export function planNext(parent, name) {
  parent = path.resolve(parent);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name || '')) throw new Error('App name: lowercase letters, numbers and -');
  if (fs.existsSync(path.join(parent, name))) throw new Error(`${name} already exists here.`);
  return makePlan(parent, {kind: 'run', title: `new Next.js app ${name} with Better Auth`, where: path.join(parent, name), needsCheck: false,
    lines: ['downloads packages from npm (create-next-app, better-auth, better-sqlite3)', 'then: add payments the same way as the small starter (see the skill reference payments.md)'],
    commands: [['npx', '--yes', 'create-next-app@latest', name, '--ts', '--app', '--eslint', '--use-npm', '--no-src-dir', '--import-alias', '@/*', '--tailwind', '--turbopack'], ['npm', '--prefix', name, 'install', 'better-auth', 'better-sqlite3']]});
}
