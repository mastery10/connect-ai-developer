// `new`, `add payments`, `add db`: make a service from the starter and change its settings.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {KIT} from './name.mjs';
import {PROVIDERS} from '../templates/service/lib/payments/index.mjs';
import {makePlan} from './gate.mjs';

export const TEMPLATE = path.join(KIT, 'templates', 'service');
export const DBS = ['json', 'sqlite', 'firestore', 'supabase'];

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

export function newService(dest, {name, db = 'json', payments = ['mock'], currency = 'KRW'} = {}) {
  dest = path.resolve(dest);
  if (fs.existsSync(dest) && fs.readdirSync(dest).length) throw new Error(`${dest} is not empty. Pick a new folder.`);
  if (!DBS.includes(db)) throw new Error(`DB: ${DBS.join(', ')}`);
  for (const p of payments) if (!PROVIDERS[p]) throw new Error(`payment: ${Object.keys(PROVIDERS).join(', ')}`);
  copyDir(TEMPLATE, dest);
  const app = name || path.basename(dest);
  const pkgFile = path.join(dest, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  pkg.name = app.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'my-service';
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
  fs.copyFileSync(path.join(dest, '.env.example'), path.join(dest, '.env'));
  setEnv(path.join(dest, '.env'), {APP_NAME: app, DB: db, PAYMENTS: payments.join(','), CURRENCY: currency, MOCK_WEBHOOK_SECRET: crypto.randomBytes(24).toString('base64url')});
  if (db !== 'firestore') fs.rmSync(path.join(dest, 'firestore.rules'), {force: true});
  if (db !== 'supabase') fs.rmSync(path.join(dest, 'supabase'), {recursive: true, force: true});
  if (db === 'firestore') writeFirebaseJson(dest);
  return {dir: dest, db, payments, missing: payments.flatMap((p) => PROVIDERS[p].needs.filter((k) => k !== 'MOCK_WEBHOOK_SECRET'))};
}

function writeFirebaseJson(dir) {
  const f = path.join(dir, 'firebase.json');
  if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify({firestore: {rules: 'firestore.rules'}, emulators: {firestore: {port: 8080}, ui: {enabled: true}}}, null, 2) + '\n');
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

export function addDb(dir, kind) {
  dir = path.resolve(dir);
  if (!DBS.includes(kind)) throw new Error(`DB: ${DBS.join(', ')}`);
  const env = path.join(dir, '.env');
  if (!fs.existsSync(env)) throw new Error('No .env here. Run this inside a service made with: new');
  const pairs = {DB: kind};
  if (kind === 'firestore') {
    if (!fs.existsSync(path.join(dir, 'firestore.rules'))) fs.copyFileSync(path.join(TEMPLATE, 'firestore.rules'), path.join(dir, 'firestore.rules'));
    writeFirebaseJson(dir);
    if (readEnvValue(env, 'FIRESTORE_EMULATOR_HOST') === null) pairs.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    if (readEnvValue(env, 'FIREBASE_PROJECT_ID') === null) pairs.FIREBASE_PROJECT_ID = 'demo-local';
  }
  if (kind === 'supabase') {
    const m = path.join(dir, 'supabase', 'migrations');
    if (!fs.existsSync(path.join(m, '0001_init.sql'))) { fs.mkdirSync(m, {recursive: true}); fs.copyFileSync(path.join(TEMPLATE, 'supabase', 'migrations', '0001_init.sql'), path.join(m, '0001_init.sql')); }
    if (readEnvValue(env, 'SUPABASE_URL') === null) pairs.SUPABASE_URL = 'http://127.0.0.1:54321';
    if (readEnvValue(env, 'SUPABASE_SERVICE_ROLE_KEY') === null) pairs.SUPABASE_SERVICE_ROLE_KEY = '';
  }
  setEnv(env, pairs);
  const next = {json: 'nothing to install', sqlite: 'Node 22.13 or newer', firestore: 'firebase emulators:start (Firebase CLI), then npm start', supabase: 'supabase start (Supabase CLI), copy its service_role key into .env, then npm start'}[kind];
  return {db: kind, next};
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
