// node --test tests/v04_backends.mjs   The backend picker, offline: the cards (facts with sources), the order for the
// answers, the plans (a fake CLI answers), and env-from (values go into .env and nowhere else). No network, no real CLI.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const B = await import('../lib/backends.mjs');
const {RECORDS, FILE_STORES} = await import('../lib/storage.mjs');
const {listPending} = await import('../lib/gate.mjs');

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `caidev-v04b-${n}-`));
const fakeKey = (...p) => p.join('_'); // secrets are built at runtime so nothing key-shaped sits in the source
const CLEAN = (t) => !/[\u2014\u300c\u300d\u300e\u300f]|\p{Extended_Pictographic}/u.test(t);
const project = (n) => { const d = path.join(tmp(n), 'my-shop'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, '.env'), 'APP_NAME=My Shop\n'); return d; };

// a fake CLI: answers by the joined argv; every call is written down
function fakeCli(answers) {
  const calls = [];
  const spawn = (bin, args) => {
    const line = [bin, ...args].join(' ');
    calls.push(line);
    for (const [k, v] of Object.entries(answers)) if (line.includes(k)) return {status: 0, stdout: '', stderr: '', ...(typeof v === 'function' ? v(line) : v)};
    return {status: 1, stdout: '', stderr: 'not expected: ' + line};
  };
  return {spawn, calls};
}
const has = (...bins) => (names) => names.find((n) => bins.includes(n)) || null;

test('catalog: every backend has facts with sources, the checked date, and no number without a source', () => {
  assert.equal(B.CHECKED, '2026-11-29');
  const recIds = RECORDS.map((r) => r.id), fileIds = FILE_STORES.map((f) => f.id);
  assert.deepEqual(B.BACKENDS.map((b) => b.id), ['firebase', 'cloudrun-firestore', 'cloudrun-sql', 'supabase', 'neon', 'turso', 'cloudflare-d1', 'sqlite', 'pglite']);
  for (const b of B.BACKENDS) {
    assert.ok(recIds.includes(b.records), b.id + ' records');
    assert.ok(b.files === null || fileIds.includes(b.files), b.id + ' files');
    assert.ok(['managed', 'local'].includes(b.kind));
    assert.ok(b.free.length && b.paid.length, b.id);
    for (const f of [...b.free, ...b.paid]) {
      assert.ok(f.text && /^https:\/\//.test(f.src), `${b.id}: ${f.text}`);
      assert.ok(CLEAN(f.text), f.text);
    }
    if (b.kind === 'managed') {
      assert.ok(/^https:\/\//.test(b.region.src), b.id + ' region source');
      assert.ok(b.cli && b.env.length && /^https:\/\//.test(b.console), b.id);
    }
    // a number in a fact needs a source next to it
    for (const f of [...b.free, ...b.paid, b.region, b.auth]) if (/\d/.test(f.text.replace(/asia-northeast3|ap-northeast-2|aws-ap-southeast-1|Node 22\.13|0001|S3_|\/cloudsql/g, ''))) assert.ok(/^https:\/\//.test(f.src), `${b.id}: "${f.text}" has a number but no source`);
    for (const h of b.human) assert.ok(CLEAN(h), h);
  }
  // the store facts come from lib/storage.mjs, not a second copy
  assert.equal(B.backendById('neon').free[0].text, RECORDS.find((r) => r.id === 'neon').facts);
  assert.equal(B.backendById('cloudflare-d1').free[1].text, FILE_STORES.find((f) => f.id === 'r2').facts);
  // Cloud SQL is paid from the start: the card says so, with Google's free-tier page
  assert.match(B.backendById('cloudrun-sql').paid[0].text, /not in the Free Tier/);
  assert.equal(B.backendById('cloudrun-sql').paid[0].src, B.SRC.gcpFree);
});

test('recommend: local first here, Google picks for google, Cloud SQL never first on a free budget, Seoul and login wishes', () => {
  const ids = (a) => B.recommendBackend(a).map((r) => r.id);
  assert.deepEqual(ids({runs: 'here'}).slice(0, 2), ['sqlite', 'pglite']);
  const g = B.recommendBackend({runs: 'google', budget: 'free'});
  assert.equal(g[0].id, 'firebase');
  assert.ok(!g.slice(0, 3).some((r) => r.id === 'cloudrun-sql'));
  assert.ok(g.find((r) => r.id === 'cloudrun-sql').why.some((w) => /not in the Free Tier/.test(w)));
  assert.equal(ids({runs: 'google', budget: 'any'})[0], 'cloudrun-sql');
  assert.equal(ids({runs: 'cloudflare'})[0], 'turso'); // D1 is listed but this service does not read it yet
  assert.ok(ids({runs: 'cloudflare'}).slice(0, 3).includes('cloudflare-d1'));
  const k = B.recommendBackend({runs: 'vercel', buyers: 'korea'});
  assert.ok(k.find((r) => r.id === 'supabase').why.some((w) => /Seoul/.test(w)));
  assert.ok(k.find((r) => r.id === 'neon').why.some((w) => /no Korea region/.test(w)));
  assert.ok(!B.recommendBackend({runs: 'vercel', buyers: 'world'}).find((r) => r.id === 'neon').why.some((w) => /Korea/.test(w)));
  const m = ids({runs: 'any', login: 'managed'});
  assert.ok(m.indexOf('supabase') < m.indexOf('neon'));
  // Firestore through the emulator only, in this version: the reason is shown
  assert.ok(g.find((r) => r.id === 'firebase').why.some((w) => /emulator/.test(w)));
});

test('card: the top 3 with sources and the date; --all shows every backend', () => {
  const lines = [];
  const shown = B.backendCard({runs: 'here'}, (l) => lines.push(l));
  assert.deepEqual(shown, ['sqlite', 'pglite', 'supabase']);
  const t = lines.join('\n');
  assert.match(t, /BACKEND {2}top 3 for your answers/);
  assert.match(t, /read 2026-11-29/);
  assert.match(t, /https:\/\/supabase\.com\/pricing/);
  assert.match(t, /add storage sqlite/);
  const all = [];
  assert.equal(B.backendCard({}, (l) => all.push(l), {all: true}).length, 9);
  assert.match(all.join('\n'), /every option/);
  assert.match(all.join('\n'), /Cloud SQL is not in the Free Tier/);
});

test('plan: local needs nothing; a missing CLI says how to install; signed out hands the sign-in to the person', () => {
  const d = project('status');
  const l = B.planBackend(d, 'pglite');
  assert.equal(l.status, 'local'); assert.match(l.run, /add storage pglite$/);
  const i = B.planBackend(d, 'neon', {find: () => null, spawn: () => assert.fail('no CLI, no call')});
  assert.equal(i.status, 'install'); assert.match(i.how, /npm i -g neon@latest/); assert.equal(i.src, B.SRC.neonInstall);
  const out = fakeCli({'neon me': {status: 1, stderr: 'not authenticated'}});
  const s = B.planBackend(d, 'neon', {find: has('neon'), spawn: out.spawn});
  assert.equal(s.status, 'login'); assert.equal(s.run, 'neon auth');
  const fb = fakeCli({'login:list': {stdout: 'No authorized accounts, run "firebase login"'}});
  assert.equal(B.planBackend(d, 'firebase', {find: has('firebase'), spawn: fb.spawn}).status, 'login');
  const lines = []; B.printBackendPlan(s, (x) => lines.push(x));
  assert.match(lines.join('\n'), /neon auth/);
  assert.equal(listPending(d).length, 0);
  assert.throws(() => B.planBackend(d, 'mongo'), /backend: firebase/);
});

test('plan: signed in, the real CLI commands and env-from steps; the account e-mail never reaches the plan', () => {
  const d = project('plans');
  const email = ['someone', 'example.com'].join('@');
  const cli = fakeCli({
    'login:list': {stdout: `Logged in as ${email}`}, 'neon me': {stdout: JSON.stringify({email})}, 'turso auth whoami': {stdout: 'someone'},
    'wrangler whoami': {stdout: `You are logged in with an OAuth Token, associated with the email ${email}.`},
    'supabase whoami': {stdout: email}, 'auth list': {stdout: email + '\n'},
  });
  const o = {spawn: cli.spawn, find: has('firebase', 'neon', 'turso', 'npx', 'supabase', 'gcloud'), needsCheck: false};
  const neon = B.planBackend(d, 'neon', o);
  assert.equal(neon.status, 'plan');
  assert.deepEqual(neon.plan.commands, [['dev-step', 'env-from', '--backend', 'neon', '--what', 'create', '--name', 'my-shop', '--region', 'aws-ap-southeast-1']]);
  assert.ok(neon.plan.lines.some((l) => /cost: free tier as published on 2026-11-29/.test(l)));
  assert.ok(neon.plan.lines.some((l) => /no Korea region/.test(l)));
  assert.equal(B.planBackend(d, 'neon', {...o, project: 'odd-sea-1234'}).plan.commands[0].join(' '), 'dev-step env-from --backend neon --what url --project odd-sea-1234');
  const fbp = B.planBackend(d, 'firebase', {...o, name: 'my-shop-2611'});
  assert.deepEqual(fbp.plan.commands, [
    ['firebase', 'projects:create', 'my-shop-2611', '--display-name', 'my-shop-2611', '--non-interactive'],
    ['dev-step', 'env-from', '--backend', 'firebase', '--what', 'project', '--project', 'my-shop-2611'],
    ['firebase', 'firestore:databases:create', '(default)', '--location', 'asia-northeast3', '--project', 'my-shop-2611', '--non-interactive']]);
  assert.equal(B.planBackend(d, 'firebase', {...o, name: 'my-shop-2611', buyers: 'world'}).plan.commands[2][4], 'nam5');
  const tu = B.planBackend(d, 'turso', o);
  assert.deepEqual(tu.plan.commands.map((c) => c.join(' ')), ['turso db create my-shop', 'dev-step env-from --backend turso --what url --name my-shop', 'dev-step env-from --backend turso --what token --name my-shop']);
  // wrangler only in the project: npx --no (never downloads)
  fs.mkdirSync(path.join(d, 'node_modules', '.bin'), {recursive: true}); fs.writeFileSync(path.join(d, 'node_modules', '.bin', 'wrangler'), '');
  const cf = B.planBackend(d, 'cloudflare-d1', o);
  assert.deepEqual(cf.plan.commands[0], ['npx', '--no', 'wrangler', 'd1', 'create', 'my-shop', '--location', 'apac']);
  assert.ok(cf.human.some((h) => /R2 subscription checkout/.test(h)));
  assert.ok(cli.calls.includes('npx --no wrangler whoami'));
  // Supabase: the project and its password are the person's; with the ref, only the key read
  const sh = B.planBackend(d, 'supabase', o);
  assert.equal(sh.status, 'human'); assert.ok(sh.lines.some((l) => /database password are yours/.test(l)));
  const sp = B.planBackend(d, 'supabase', {...o, project: 'abcdefghijklmnopqrst'});
  assert.deepEqual(sp.plan.commands, [['dev-step', 'env-from', '--backend', 'supabase', '--what', 'keys', '--project', 'abcdefghijklmnopqrst']]);
  const saved = JSON.stringify(listPending(d));
  assert.ok(!saved.includes(email) && !saved.includes('someone@'));
  assert.ok(CLEAN(saved));
});

test('plan: Google Cloud, billing is the person\'s step; Cloud SQL is never created by a plan', () => {
  const d = project('gcp');
  let billing = 'False';
  const cli = fakeCli({'auth list': {stdout: 'x\n'}, 'billing projects describe': () => ({stdout: billing + '\n'})});
  const o = {spawn: cli.spawn, find: has('gcloud'), needsCheck: false};
  const fresh = B.planBackend(d, 'cloudrun-firestore', {...o, name: 'my-shop-2611'});
  assert.deepEqual(fresh.plan.commands, [['gcloud', 'projects', 'create', 'my-shop-2611', '--name=my-shop-2611']]);
  assert.ok(fresh.plan.lines.some((l) => /billing\/linkedaccount\?project=my-shop-2611/.test(l)));
  const nob = B.planBackend(d, 'cloudrun-firestore', {...o, project: 'my-shop-2611'});
  assert.equal(nob.status, 'human'); assert.ok(nob.lines.some((l) => /link it yourself/.test(l)));
  billing = 'True';
  const ok = B.planBackend(d, 'cloudrun-firestore', {...o, project: 'my-shop-2611'});
  assert.deepEqual(ok.plan.commands.map((c) => c.join(' ')), [
    'gcloud services enable run.googleapis.com firestore.googleapis.com --project=my-shop-2611',
    'dev-step env-from --backend cloudrun-firestore --what project --project my-shop-2611',
    'gcloud firestore databases create --location=asia-northeast3 --project=my-shop-2611']);
  const sql = B.planBackend(d, 'cloudrun-sql', {...o, project: 'my-shop-2611'});
  assert.deepEqual(sql.plan.commands.map((c) => c.join(' ')), ['gcloud services enable run.googleapis.com sqladmin.googleapis.com --project=my-shop-2611']);
  assert.ok(sql.plan.lines.some((l) => /instance is yours to create \(billed\)/.test(l)));
  const sql2 = B.planBackend(d, 'cloudrun-sql', {...o, project: 'my-shop-2611', instance: 'shop-db'});
  assert.equal(sql2.plan.commands[1].join(' '), 'dev-step env-from --backend cloudrun-sql --what instance --project my-shop-2611 --instance shop-db');
  // nothing that costs money, links billing or creates the paid instance is ever a command
  for (const p of listPending(d)) for (const c of p.commands) assert.ok(!/billing|sql instances create|upgrade|--tier/.test(c.join(' ')), c.join(' '));
});

test('plan: names, regions, project ids are checked before anything is planned', () => {
  const d = project('bad');
  const cli = fakeCli({'neon me': {stdout: '{}'}, 'auth list': {stdout: 'x'}, 'login:list': {stdout: 'Logged in as x'}, 'supabase whoami': {stdout: 'x'}});
  const o = {spawn: cli.spawn, find: has('neon', 'gcloud', 'firebase', 'supabase'), needsCheck: false};
  for (const name of ['a;rm -rf ~', 'My Shop', '--help', 'x', 'shop$(id)', '-shop']) assert.throws(() => B.planBackend(d, 'neon', {...o, name}), /not allowed/, name);
  assert.throws(() => B.planBackend(d, 'neon', {...o, region: 'aws-us-east-1;ls'}), /region/);
  assert.throws(() => B.planBackend(d, 'neon', {...o, region: 'ap-northeast-2'}), /region/);
  assert.throws(() => B.planBackend(d, 'firebase', {...o, name: 'shop'}), /6 to 30/); // GCP ids are 6 to 30
  assert.throws(() => B.planBackend(d, 'cloudrun-sql', {...o, project: 'Bad_Project'}), /not allowed/);
  assert.throws(() => B.planBackend(d, 'supabase', {...o, project: 'abc'}), /20-letter/);
  assert.equal(listPending(d).length, 0);
});

test('env-from: the value goes into .env (0600) and nowhere else: not the result, the log or an error', async () => {
  const d = project('env');
  const pw = fakeKey('pw', 'Zq9x7Lk2Vn4b');
  const uri = `postgresql://neondb_owner:${pw}@ep-odd-sea-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`;
  const logs = [];
  const cli = fakeCli({'projects create': {stdout: JSON.stringify({project: {id: 'odd-sea-123'}, connection_uris: [{connection_uri: uri}]})}});
  const r = await B.runBackendStep('env-from', ['--backend', 'neon', '--what', 'create', '--name', 'my-shop', '--region', 'aws-ap-southeast-1'], {dir: d, spawn: cli.spawn, find: has('neon'), log: (l) => logs.push(l)});
  assert.equal(r.status, 'written');
  assert.deepEqual(r.env.map((x) => [x.name, x.status]), [['DATABASE_URL', 'written'], ['NEON_PROJECT_ID', 'written']]);
  const env = fs.readFileSync(path.join(d, '.env'), 'utf8');
  assert.ok(env.includes(pw));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(d, '.env')).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(r).includes(pw) && !logs.join('\n').includes(pw));
  assert.deepEqual(cli.calls, ['neon projects create --name my-shop --region-id aws-ap-southeast-1 -o json']);

  // a failing CLI: its stdout is never shown, and a token in stderr is cut
  const tok = ['eyJ', 'hbGciOiJFZERTQSJ9', '.', 'eyJpYXQiOjE3MDAwMDAwMDB9', '.', 'c2lnbmF0dXJlLXNpZ25hdHVyZQ'].join('');
  const bad = fakeCli({});
  const badSpawn = () => ({status: 2, stdout: tok, stderr: `error: could not reach the server (token ${tok})`});
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'turso', '--what', 'token', '--name', 'my-shop'], {dir: d, spawn: badSpawn, find: has('turso')}), (e) => {
    assert.ok(!e.message.includes(tok), e.message); assert.match(e.message, /Nothing was written/); return true;
  });
  void bad;
  // Turso: URL, then token
  const t = fakeCli({'db show': {stdout: 'libsql://my-shop-someone.aws-ap-northeast-1.turso.io\n'}, 'tokens create': {stdout: tok + '\n'}});
  await B.runBackendStep('env-from', ['--backend', 'turso', '--what', 'url', '--name', 'my-shop'], {dir: d, spawn: t.spawn, find: has('turso')});
  const tr = await B.runBackendStep('env-from', ['--backend', 'turso', '--what', 'token', '--name', 'my-shop'], {dir: d, spawn: t.spawn, find: has('turso')});
  assert.ok(!JSON.stringify(tr).includes(tok));
  const env2 = fs.readFileSync(path.join(d, '.env'), 'utf8');
  assert.match(env2, /^DATABASE_URL=libsql:\/\/my-shop-someone/m);
  assert.ok(env2.includes(`DATABASE_AUTH_TOKEN=${tok}`));
});

test('env-from: Supabase (older CLI flag fallback, the service_role key first), Cloud SQL, D1, Firebase', async () => {
  const d = project('more');
  const jwt = ['eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJyb2xlIjoic2VydmljZV9yb2xlIn0', '.', 'c2lnbmF0dXJlLXNpZ25hdHVyZQ'].join('');
  const nu = fakeKey('sb', 'secret', 'Q1w2E3r4T5y6U7i8');
  const rows = [{name: 'anon', api_key: 'anon-not-this'}, {name: 'default', type: 'secret', api_key: nu}, {name: 'service_role', api_key: jwt}];
  const sb = fakeCli({'--remote=': {status: 1, stderr: 'Error: unknown flag: --remote'}, '--project-ref': {stdout: JSON.stringify(rows)}});
  const r = await B.runBackendStep('env-from', ['--backend', 'supabase', '--what', 'keys', '--project', 'abcdefghijklmnopqrst'], {dir: d, spawn: sb.spawn, find: has('supabase')});
  assert.equal(sb.calls.length, 2);
  const env = fs.readFileSync(path.join(d, '.env'), 'utf8');
  assert.match(env, /^SUPABASE_URL=https:\/\/abcdefghijklmnopqrst\.supabase\.co$/m);
  assert.ok(env.includes(`SUPABASE_SERVICE_ROLE_KEY=${jwt}`));
  assert.ok(!JSON.stringify(r).includes(jwt));
  // only the new secret key: that one
  const d2 = project('more2');
  const sb2 = fakeCli({'api-keys': {stdout: JSON.stringify(rows.slice(0, 2))}});
  await B.runBackendStep('env-from', ['--backend', 'supabase', '--what', 'keys', '--project', 'abcdefghijklmnopqrst'], {dir: d2, spawn: sb2.spawn, find: has('supabase')});
  assert.ok(fs.readFileSync(path.join(d2, '.env'), 'utf8').includes(`SUPABASE_SERVICE_ROLE_KEY=${nu}`));
  // Cloud SQL connection name
  const g = fakeCli({'sql instances describe shop-db --project=my-shop-2611 --format=value(connectionName)': {stdout: 'my-shop-2611:asia-northeast3:shop-db\n'}});
  await B.runBackendStep('env-from', ['--backend', 'cloudrun-sql', '--what', 'instance', '--project', 'my-shop-2611', '--instance', 'shop-db'], {dir: d, spawn: g.spawn, find: has('gcloud')});
  assert.match(fs.readFileSync(path.join(d, '.env'), 'utf8'), /^CLOUD_SQL_CONNECTION_NAME=my-shop-2611:asia-northeast3:shop-db$/m);
  // D1 id from the list
  const w = fakeCli({'d1 list --json': {stdout: JSON.stringify([{uuid: '0f2c1b9e-1234-4a5b-9c8d-0123456789ab', name: 'my-shop'}])}});
  await B.runBackendStep('env-from', ['--backend', 'cloudflare-d1', '--what', 'id', '--name', 'my-shop'], {dir: d, spawn: w.spawn, find: has('wrangler')});
  assert.match(fs.readFileSync(path.join(d, '.env'), 'utf8'), /^D1_DATABASE_ID=0f2c1b9e-1234-4a5b-9c8d-0123456789ab$/m);
  // Firebase: the project must be in the account's list, else nothing is written
  const f = fakeCli({'projects:list --json': {stdout: JSON.stringify({status: 'success', result: [{projectId: 'other-proj-1'}]})}});
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'firebase', '--what', 'project', '--project', 'my-shop-2611'], {dir: d, spawn: f.spawn, find: has('firebase')}), /not in the output\. Nothing was written/);
  assert.ok(!/FIREBASE_PROJECT_ID/.test(fs.readFileSync(path.join(d, '.env'), 'utf8')));
});

test('env-from: only whitelisted reads with checked values; a rehearsal runs nothing', async () => {
  const d = project('refuse');
  const never = () => assert.fail('must not run');
  const o = {dir: d, spawn: never, find: has('neon', 'turso', 'gcloud')};
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'neon', '--what', 'delete', '--project', 'odd-sea-123'], o), /nothing to read/);
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'neon', '--what', '__proto__'], o), /nothing to read/);
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'neon', '--what', 'constructor'], o), /nothing to read/);
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'turso', '--what', 'url', '--name', 'x;id'], o), /not allowed/);
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'turso', '--what', 'url', '--name', 'my-shop', '--name', 'other'], o), /twice/);
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'turso', '--what', 'url', '--name', 'my-shop', '--shell', 'x'], o), /unknown flag/);
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'turso', '--what', 'url'], o), /--name is needed/);
  await assert.rejects(B.runBackendStep('env-from', ['--backend', 'neon', '--what', 'create', '--name', 'my-shop', '--region', 'mars-1'], o), /region/);
  await assert.rejects(B.runBackendStep('dns-create', [], o), /not one of env-from/);
  const r = await B.runBackendStep('env-from', ['--backend', 'neon', '--what', 'create', '--name', 'my-shop', '--region', 'aws-ap-southeast-1', '--dry'], o);
  assert.equal(r.status, 'dry');
  assert.deepEqual(r.would, ['neon', 'projects', 'create', '--name', 'my-shop', '--region-id', 'aws-ap-southeast-1', '-o', 'json']);
  assert.equal(fs.readFileSync(path.join(d, '.env'), 'utf8'), 'APP_NAME=My Shop\n');
  assert.deepEqual(B.BACKEND_STEPS, ['env-from']);
});
