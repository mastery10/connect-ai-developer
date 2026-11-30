// v0.2 tests: pick-then-connect storage, GitHub create against a local bare remote and a fake gh,
// deploy cards / workflows / plans against a fake CLI, and care with fixtures. No network, no accounts.
// Real on this computer: SQLite, Postgres (PGlite), unstorage on a folder, local files, git, npm test.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `caidev2-${n}-`));
const {RECORDS, FILE_STORES, topRecords, topFiles} = await import('../lib/storage.mjs');
const {TARGETS, topTargets} = await import('../lib/targets.mjs');
const {applySetup, recommend, pickOne} = await import('../lib/setup.mjs');
const {check} = await import('../lib/check.mjs');
const {prepareRepo, planCreate} = await import('../lib/repo.mjs');
const {approve} = await import('../lib/gate.mjs');
const dp = await import('../lib/deploy.mjs');
const care = await import('../lib/care.mjs');
const {openStore} = await import('../templates/service/lib/store.mjs');
const {s3Files, azureFiles} = await import('../templates/service/lib/files.mjs');
// optional libraries are dev dependencies: without `npm install` in the kit these tests skip with a reason instead of failing
const missing = async (...names) => { for (const n of names) { try { await import(n); } catch { return `${n} is a dev dependency (npm install in the kit)`; } } return false; };
const NO_PG = await missing('db0', '@electric-sql/pglite');
const NO_S3 = await missing('flydrive', '@aws-sdk/client-s3', 'unstorage');

// git that never reads the person's own config, and a fake gh / gcloud on PATH
const GITCFG = path.join(tmp('gitcfg'), 'config'); fs.writeFileSync(GITCFG, '[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n');
Object.assign(process.env, {GIT_CONFIG_GLOBAL: GITCFG, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid'});
const FAKE = tmp('fakebin');
const FAKELOG = path.join(FAKE, 'calls.jsonl');
const fake = (name, body) => { fs.writeFileSync(path.join(FAKE, name), `#!${process.execPath}\n` + body, {mode: 0o755}); };
fake('gh', `
const fs = require('fs'), {execFileSync} = require('child_process'), path = require('path');
const a = process.argv.slice(2), F = process.env.FAKE_GH_FIXTURES || '';
fs.appendFileSync(${JSON.stringify(FAKELOG)}, JSON.stringify(['gh', ...a]) + '\\n');
const read = (f, d) => { try { return fs.readFileSync(path.join(F, f), 'utf8'); } catch { return d; } };
if (a[0] === '--version') { console.log('gh version 9.9.9 (fake)'); process.exit(0); }
if (a[0] === 'api' && a[1] === 'user') { console.log('fake-user'); process.exit(0); }
if (a[0] === 'repo' && a[1] === 'create') { const bare = process.env.FAKE_GH_BARE; execFileSync('git', ['init', '-q', '--bare', bare]); execFileSync('git', ['remote', 'add', 'origin', bare]); console.log('https://github.com/fake-user/' + a[2]); process.exit(0); }
if (a[0] === 'pr' && a[1] === 'list') { console.log('[]'); process.exit(0); }
if (a[0] === 'pr' && a[1] === 'create') { console.log('https://github.com/fake-user/x/pull/7'); process.exit(0); }
if (a[0] === 'run' && a[1] === 'list') { console.log(read('runs.json', '[]')); process.exit(0); }
if (a[0] === 'run' && a[1] === 'view') { console.log(read('log.txt', '')); process.exit(0); }
if (a[0] === 'issue' && a[1] === 'list') { console.log(read('issues.json', '[]')); process.exit(0); }
process.exit(0);
`);
fake('gcloud', `require('fs').appendFileSync(${JSON.stringify(FAKELOG)}, JSON.stringify(['gcloud', ...process.argv.slice(2)]) + '\\n'); if (process.argv[2] !== '--version') console.log('Service URL: https://shop-fake.a.run.app');`);
process.env.PATH = FAKE + path.delimiter + process.env.PATH;
const calls = () => (fs.existsSync(FAKELOG) ? fs.readFileSync(FAKELOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const quiet = (bin, args, cwd) => spawnSync(bin, args, {cwd, encoding: 'utf8'});
const git = (cwd, ...a) => spawnSync('git', a, {cwd, encoding: 'utf8'});

test('storage catalog: every option has a standard, a fact line and its source; the top 3 follow the answers', () => {
  assert.ok(RECORDS.length >= 20 && FILE_STORES.length >= 8);
  for (const e of [...RECORDS, ...FILE_STORES]) { assert.ok(e.std && e.facts && e.lock && e.local, e.id); if (e.id !== 'local') assert.match(e.src, /^https:\/\//, e.id); }
  // groups: switching inside a group is one .env line
  assert.deepEqual(RECORDS.filter((r) => r.std === 'postgres' && r.wired).map((r) => r.use.db), Array(RECORDS.filter((r) => r.std === 'postgres' && r.wired).length).fill('sql'));
  assert.ok(FILE_STORES.filter((f) => f.std === 's3').every((f) => f.use.files === 's3'));
  assert.deepEqual(topRecords({budget: 'free', runs: 'here'}).map((r) => r.id), ['sqlite', 'pglite', 'postgres']);
  { const g = topRecords({budget: 'free', runs: 'google'}).map((r) => r.id); assert.ok(g.includes('firebase') && g[0] !== 'firebase', 'Firestore is shown for Google, but not starred while it is emulator-only'); }
  assert.equal(topRecords({budget: 'any', runs: 'azure'})[0].id, 'cosmos');
  assert.equal(topFiles({budget: 'free', runs: 'cloudflare'})[0].id, 'r2');
  assert.ok(topRecords({budget: 'free', runs: 'aws'}).every((r) => r.free !== 'trial'), 'free budget: no trial-only pick in the top 3');
  for (const runs of ['here', 'google', 'azure', 'aws', 'cloudflare', 'vercel', 'self']) assert.ok(topRecords({runs}).every((r) => r.wired), runs);
  const rec = recommend({sell: 'digital', buyers: 'both', budget: 'free', runs: 'vercel'});
  assert.deepEqual(rec.pay, ['toss', 'polar'], 'one merchant of record starred, not two'); assert.equal(rec.records.length, 3); assert.equal(rec.files.length, 3);
  assert.equal(pickOne('2', ['a', 'b'], []), 'b'); assert.equal(pickOne('neon', [], ['neon']), 'neon'); assert.equal(pickOne('dynamodb', [], ['neon']), null);
});

test('setup: picks become .env lines, exact package versions, a migration with RLS, and nothing secret; check is clean', () => {
  const d = path.join(tmp('setup'), 'shop');
  const r = applySetup(d, {pay: ['toss', 'polar'], storage: {records: 'neon', files: 'r2'}, answers: {sell: 'digital', buyers: 'both', budget: 'free', runs: 'vercel'}});
  assert.equal(r.made, true); assert.equal(r.records, 'neon'); assert.equal(r.filesAt, 'r2');
  const env = fs.readFileSync(path.join(d, '.env'), 'utf8');
  assert.match(env, /^DB=sql$/m); assert.match(env, /^DATABASE_URL=$/m); assert.match(env, /^FILES=s3$/m); assert.match(env, /^S3_REGION=auto$/m); assert.match(env, /^PAYMENTS=mock,toss,polar$/m);
  for (const k of ['DATABASE_URL', 'S3_BUCKET', 'TOSS_SECRET_KEY', 'POLAR_ACCESS_TOKEN']) assert.ok(r.missing.includes(k), k);
  const deps = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).dependencies;
  for (const [k, v] of Object.entries(deps)) assert.match(v, /^\d+\.\d+\.\d+$/, `${k} pinned`);
  assert.ok(deps.db0 && deps.pg && deps.flydrive && deps['@aws-sdk/client-s3']);
  const sql = fs.readFileSync(path.join(d, 'migrations', '0001_init.postgresql.sql'), 'utf8');
  assert.equal((sql.match(/ENABLE ROW LEVEL SECURITY/g) || []).length, 5);
  const saved = JSON.parse(fs.readFileSync(path.join(d, '.connect-ai-dev', 'setup.json'), 'utf8'));
  assert.equal(saved.records, 'neon'); assert.equal(saved.answers.runs, 'vercel');
  assert.equal(check(d).stop, 0);
  assert.throws(() => applySetup(path.join(tmp('setup'), 'x'), {storage: {records: 'dynamodb'}}), /not connected by this kit yet/);
  // change an existing service: shortcut names still work
  const r2 = applySetup(d, {pay: [], storage: 'local'}); assert.equal(r2.made, false); assert.match(fs.readFileSync(path.join(d, '.env'), 'utf8'), /^DB=sqlite$/m);
});

test('real Postgres on this computer (PGlite): tables, Row Level Security on, upsert, find, list', {skip: NO_PG}, async () => {
  const d = tmp('pg');
  const st = await openStore('sql', {dir: d, env: {DATABASE_URL: 'pglite:./data/pg'}});
  try {
    await st.put('users', 'u1', {email: 'a@example.com', created: '1'}); await st.put('users', 'u2', {email: 'b@example.com', created: '2'}); await st.put('users', 'u1', {email: 'a2@example.com', created: '1'});
    assert.equal((await st.get('users', 'u1')).email, 'a2@example.com');
    assert.equal((await st.find('users', 'email', 'b@example.com'))[0].id, 'u2');
    assert.deepEqual((await st.list('users')).map((x) => x.id), ['u2', 'u1']);
    assert.equal((await st.db.prepare("SELECT relrowsecurity FROM pg_class WHERE relname = 'app_users'").get()).relrowsecurity, true);
    await assert.rejects(st.find('users', "email' OR 1=1 --", 'x'), /bad field/);
  } finally { await st.close(); }
  assert.ok(fs.existsSync(path.join(d, 'data', 'pg')));
});

test('the service runs on Postgres (PGlite) and on unstorage, unchanged', async () => {
  const {startServer} = await import('../templates/service/server.mjs');
  for (const env of [{DB: 'sql', DATABASE_URL: 'pglite:memory'}, {DB: 'kv', KV_DRIVER: 'fs'}]) {
    const d = tmp('svc');
    const s = await startServer({dir: path.join(KIT, 'templates', 'service'), dataDir: d, env: {...env, PAYMENTS: 'mock', MOCK_WEBHOOK_SECRET: 'local', APP_NAME: 'T'}, port: 0, log: () => {}});
    try {
      assert.equal((await fetch(s.url + '/health')).status, 200);
      await s.store.put('orders', 'o1', {amount: 9900, created: 'x'});
      assert.equal((await s.store.get('orders', 'o1')).amount, 9900, env.DB);
    } finally { await s.close(); }
  }
  // picked Neon + R2 but no keys yet: here it opens on local files and says so; deployed it stops
  const base = {DB: 'sql', DATABASE_URL: '', FILES: 's3', PAYMENTS: 'mock', MOCK_WEBHOOK_SECRET: 'local', APP_NAME: 'T'};
  const s = await startServer({dir: path.join(KIT, 'templates', 'service'), dataDir: tmp('svc'), env: {...base}, port: 0, log: () => {}});
  try {
    assert.equal(s.store.kind, 'json'); assert.equal(s.files.kind, 'local');
    assert.ok(s.notes.some((n) => n.includes('DB=sql')) && s.notes.some((n) => n.includes('FILES=s3')));
  } finally { await s.close(); }
  await assert.rejects(startServer({dir: path.join(KIT, 'templates', 'service'), dataDir: tmp('svc'), env: {...base, STRICT_KEYS: '1'}, port: 0, log: () => {}}), /DATABASE_URL/);
});

test('S3-compatible files through FlyDrive (fake S3 client), a signed link made offline, Azure Blob through unstorage (memory)', {skip: NO_S3}, async () => {
  const objs = new Map();
  const client = {async send(cmd) {
    const n = cmd.constructor.name, {Key, Body, ContentType} = cmd.input;
    if (n === 'PutObjectCommand') { objs.set(Key, {Body: Buffer.from(Body), ContentType}); return {$metadata: {httpStatusCode: 200}}; }
    const o = objs.get(Key);
    if (!o && n !== 'DeleteObjectCommand') throw Object.assign(new Error('NotFound'), {name: 'NotFound', $metadata: {httpStatusCode: 404}});
    if (n === 'HeadObjectCommand') return {ContentType: o.ContentType, ContentLength: o.Body.length, ETag: '"e"', LastModified: new Date(), $metadata: {httpStatusCode: 200}};
    if (n === 'GetObjectCommand') return {Body: {transformToByteArray: async () => new Uint8Array(o.Body)}, ContentType: o.ContentType, $metadata: {httpStatusCode: 200}};
    if (n === 'DeleteObjectCommand') { objs.delete(Key); return {$metadata: {httpStatusCode: 204}}; }
    throw new Error('unexpected ' + n);
  }};
  const s3 = await s3Files({S3_BUCKET: 'b'}, {client});
  await s3.put('uploads/u1/a.txt', Buffer.from('hello'), 'text/plain');
  assert.deepEqual(await s3.get('uploads/u1/a.txt'), {bytes: Buffer.from('hello'), type: 'text/plain'});
  await s3.del('uploads/u1/a.txt'); assert.equal(await s3.get('uploads/u1/a.txt'), null);
  await assert.rejects(s3.put('../etc/x', Buffer.from('x'), 'text/plain'), /bad file key/);
  // presigning is local maths: no request leaves the computer
  const r2 = await s3Files({S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'AKIAFAKEFAKEFAKE', S3_SECRET_ACCESS_KEY: 'fake-secret-for-signing-only', S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.invalid', S3_REGION: 'auto'});
  const link = await r2.link('uploads/u1/a.txt');
  assert.match(link, /X-Amz-Signature=/); assert.match(link, /X-Amz-Expires=300/); assert.ok(!link.includes('fake-secret'));
  const {default: memory} = await import('unstorage/drivers/memory');
  const az = await azureFiles({}, {driver: memory()});
  await az.put('uploads/u1/b.png', Buffer.from([1, 2, 3]), 'image/png');
  assert.deepEqual(await az.get('uploads/u1/b.png'), {bytes: Buffer.from([1, 2, 3]), type: 'image/png'});
});

test('github create --private: README, .gitignore, CI, Dependabot, weekly check, one commit without .env; the plan pushes to a (local bare) remote only on approve', () => {
  const d = path.join(tmp('gh'), 'shop'); applySetup(d, {pay: ['toss'], storage: 'local'});
  fs.writeFileSync(path.join(d, '.env'), fs.readFileSync(path.join(d, '.env'), 'utf8') + 'TOSS_SECRET_KEY=' + ['test', 'sk', 'zzzzzzzz'].join('_') + '\n');
  const prep = prepareRepo(d, {codeql: true});
  assert.ok(prep.fresh); assert.match(prep.commit, /First commit/);
  const tracked = git(d, 'ls-files').stdout.split('\n');
  for (const f of ['.github/workflows/ci.yml', '.github/workflows/weekly-check.yml', '.github/workflows/codeql.yml', '.github/dependabot.yml', 'README.md', '.gitignore']) assert.ok(tracked.includes(f), f);
  assert.ok(!tracked.some((f) => /(^|\/)\.env$/.test(f)), '.env never committed');
  const bare = path.join(tmp('bare'), 'shop.git'); process.env.FAKE_GH_BARE = bare;
  const before = calls().length;
  const plan = planCreate(d, 'shop', {pub: false});
  assert.equal(calls().slice(before).filter((c) => c[1] === 'repo').length, 0, 'planning creates nothing');
  assert.deepEqual(plan.commands[0].slice(0, 5), ['gh', 'repo', 'create', 'shop', '--private']);
  assert.match(plan.lines[0], /private/);
  approve(d, plan.id, {run: quiet});
  assert.equal(git(bare, 'rev-parse', 'refs/heads/main').stdout.trim(), git(d, 'rev-parse', 'HEAD').stdout.trim());
  const pushed = git(bare, 'log', '--all', '--name-only', '--format=').stdout;
  assert.ok(!/(^|\/)\.env$/m.test(pushed) && !pushed.includes('zzzzzzzz'));
  assert.throws(() => planCreate(d, 'shop2'), /already has origin/);
  // public needs the word
  const p2 = path.join(tmp('gh'), 'pub'); applySetup(p2, {pay: [], storage: 'local'}); prepareRepo(p2);
  const pp = planCreate(p2, 'pub', {pub: true}); assert.match(pp.lines[0], /^PUBLIC/); assert.ok(pp.commands[0].includes('--public'));
});

test('deploy: top 3 by project kind and answers, a workflow per host (tests first, secrets by name), preview by default, rollback, fake CLI on approve', () => {
  assert.equal(TARGETS.length, 13);
  for (const t of TARGETS) assert.ok(t.facts && t.region && t.rollback && /^https:\/\//.test(t.src), t.id);
  const server = topTargets({kind: 'server', runs: 'here', buyers: 'korea', budget: 'free'}).map((t) => t.id);
  assert.equal(server[0], 'cloudrun'); assert.ok(!server.includes('vercel'), 'Vercel does not run a long-lived Node server');
  assert.equal(topTargets({kind: 'static', runs: 'cloudflare'})[0].id, 'cloudflare');
  assert.equal(topTargets({kind: 'next', runs: 'vercel'})[0].id, 'vercel');
  for (const t of TARGETS) {
    const w = dp.workflow(t.id, {name: 'shop'});
    if (t.id === 'amplify') { assert.equal(w, null); continue; }
    assert.match(w, /needs: test/, t.id); assert.match(w, /npm test/); assert.match(w, /branches: \[main\]/);
    assert.ok(!/@(main|master)\b/.test(w), `${t.id}: actions pinned`);
    for (const m of w.matchAll(/uses: ([^\s]+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, `${t.id} ${m[1]}`);
    assert.ok(!/(sk|whsec|test_sk)_[A-Za-z0-9]{6,}/.test(w));
  }
  const d = path.join(tmp('dep2'), 'shop'); applySetup(d, {pay: ['toss'], storage: 'local'}); prepareRepo(d);
  fs.appendFileSync(path.join(d, '.env'), 'TOSS_SECRET_KEY=' + ['test', 'sk', 'yyyyyyyy'].join('_') + '\n');
  const prep = dp.prepareDeploy(d, 'cloudrun');
  assert.deepEqual(prep.wrote.sort(), ['.dockerignore', '.gcloudignore', '.github/workflows/deploy-cloudrun.yml', 'Dockerfile']);
  assert.match(fs.readFileSync(path.join(d, '.dockerignore'), 'utf8'), /^\.env$/m);
  assert.match(fs.readFileSync(path.join(d, 'Dockerfile'), 'utf8'), /USER node/);
  const c = check(d); assert.equal(c.stop, 0); assert.ok(c.findings.some((f) => f.code === 'AUTO_DEPLOY' && /your pick/.test(f.msg)));
  git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', 'deploy files');
  const pv = dp.planDeploy(d, 'cloudrun');
  assert.ok(pv.commands[0].includes('--no-traffic') && !pv.commands[0].some((a) => /allow-unauthenticated/.test(a)));
  assert.ok(pv.commands[0].includes('--update-secrets') && pv.commands[0].join(' ').includes('TOSS_SECRET_KEY=TOSS_SECRET_KEY:latest'));
  assert.ok(pv.lines.some((l) => /TOSS_SECRET_KEY/.test(l) && /never sent/.test(l)));
  assert.ok(pv.lines.some((l) => /forget them on restart/.test(l)), 'local records warned');
  assert.ok(!JSON.stringify(pv).includes('yyyyyyyy'));
  const before = calls().length;
  const prod = dp.planDeploy(d, 'cloudrun', {prod: true});
  assert.ok(prod.commands[0].includes('--no-allow-unauthenticated')); assert.ok(prod.lines.some((l) => /webhooks/.test(l)));
  assert.throws(() => dp.planDeploy(d, 'azure-app'), /--prod/);
  approve(d, prod.id, {run: quiet});
  const ran = calls().slice(before).filter((x) => x[0] === 'gcloud' && x[1] === 'run');
  assert.deepEqual(ran[0].slice(0, 4), ['gcloud', 'run', 'deploy', 'shop']); assert.ok(ran[0].includes('asia-northeast3'));
  assert.throws(() => dp.planRollback(d, 'cloudrun'), /Which revision/);
  const rb = dp.planRollback(d, 'cloudrun', {to: 'shop-00002-abc'});
  assert.deepEqual(rb.commands[0].slice(0, 6), ['gcloud', 'run', 'services', 'update-traffic', 'shop', '--to-revisions']);
  assert.ok(dp.planRollback(d, 'render').manual);
  assert.ok(dp.planDeploy(d, 'vercel').lines[0].startsWith('does not fit'));
  assert.equal(dp.planDeploy(d, 'render').manual, true);
  assert.throws(() => dp.planDeploy(d, 'dokku'), /--prod/); assert.throws(() => dp.planDeploy(d, 'dokku', {prod: true}), /git remote "dokku"/);
});

test('care: tests, check, failed Actions and issues (fixtures), health; a fix goes on a new branch and becomes ONE push + draft PR plan', async () => {
  const d = path.join(tmp('care'), 'shop'); applySetup(d, {pay: [], storage: 'local'}); prepareRepo(d);
  const bare = path.join(tmp('care-bare'), 'shop.git'); spawnSync('git', ['init', '-q', '--bare', bare]);
  git(d, 'remote', 'add', 'origin', bare); git(d, 'push', '-q', '-u', 'origin', 'refs/heads/main:refs/heads/main');
  const fx = tmp('fx'); process.env.FAKE_GH_FIXTURES = fx;
  fs.writeFileSync(path.join(fx, 'runs.json'), JSON.stringify([
    {databaseId: 22, conclusion: 'failure', status: 'completed', workflowName: 'CI', headBranch: 'main', createdAt: '2026-11-26T01:00:00Z', url: 'https://github.com/fake-user/shop/actions/runs/22', event: 'push'},
    {databaseId: 21, conclusion: 'success', status: 'completed', workflowName: 'CI', headBranch: 'main', createdAt: '2026-11-25T01:00:00Z', url: 'u', event: 'push'},
    {databaseId: 20, conclusion: 'failure', status: 'completed', workflowName: 'Deploy (Google Cloud Run)', headBranch: 'main', createdAt: '2026-11-20T01:00:00Z', url: 'u', event: 'push'},
    {databaseId: 19, conclusion: 'success', status: 'completed', workflowName: 'Deploy (Google Cloud Run)', headBranch: 'main', createdAt: '2026-11-21T01:00:00Z', url: 'u', event: 'push'}]));
  fs.writeFileSync(path.join(fx, 'log.txt'), 'test\tRun npm test\tnot ok 3 - checkout refuses a forged amount\ntest\tRun npm test\tError: expected 403, got 200\ntest\tRun npm test\tTOSS_SECRET_KEY=' + ['test', 'sk', 'leakleak99'].join('_') + ' postgres://app:hunter2pass@db.example/x\n');
  fs.writeFileSync(path.join(fx, 'issues.json'), JSON.stringify([{number: 4, title: 'Login page is slow', labels: [], createdAt: '2026-11-25T00:00:00Z', url: 'https://github.com/fake-user/shop/issues/4'}, {number: 5, title: 'Weekly check', labels: [{name: 'weekly-check'}], url: 'x'}]));
  // the .env falls out of .gitignore: care must catch it and offer the fix
  fs.writeFileSync(path.join(d, '.gitignore'), fs.readFileSync(path.join(d, '.gitignore'), 'utf8').split('\n').filter((l) => !l.startsWith('.env') && l !== '!.env.example').join('\n'));
  git(d, 'commit', '-qam', 'oops'); git(d, 'push', '-q');
  let health = 0;
  care.setUrl(d, 'https://shop-fake.a.run.app');
  const r = await care.care(d, {install: false, fetch: async (u) => { health++; assert.equal(u, 'https://shop-fake.a.run.app/health'); return {status: 503}; }});
  const codes = r.findings.map((x) => x.code);
  assert.ok(codes.includes('ACTIONS')); assert.ok(codes.includes('ENV_NOT_IGNORED')); assert.ok(codes.includes('HEALTH')); assert.ok(codes.includes('ISSUE'));
  assert.equal(r.findings.filter((x) => x.code === 'ACTIONS').length, 1, 'only the workflow that is broken NOW (Deploy recovered later)');
  assert.match(r.findings.find((x) => x.code === 'ACTIONS').detail, /forged amount/);
  const saved = fs.readFileSync(path.join(d, r.file), 'utf8');
  assert.ok(!saved.includes('leakleak99') && !saved.includes('hunter2pass'), 'keys and passwords in CI logs are hidden in the report');
  assert.ok(!r.findings.some((x) => /Weekly check/.test(x.title)), 'the report issue itself is not a finding');
  assert.equal(health, 1); assert.ok(r.stop >= 3);
  assert.equal(r.steps.find((s) => s.name === 'test').ok, true);
  const md = fs.readFileSync(path.join(d, r.file), 'utf8'); assert.match(md, /# Weekly check/); assert.match(md, /care fix 1/);
  assert.equal(r.fixes[0].id, 'gitignore');
  const head = git(d, 'rev-parse', 'HEAD').stdout.trim();
  const before = calls().length;
  const f = care.fix(d, 1, {});
  assert.match(f.branch, /^care\/gitignore-\d{4}-\d{2}-\d{2}$/);
  assert.equal(git(d, 'rev-parse', 'HEAD~1').stdout.trim(), head, 'one commit on top');
  assert.match(fs.readFileSync(path.join(d, '.gitignore'), 'utf8'), /^\.env$/m);
  const p = f.plans[0]; assert.equal(p.commands.length, 2);
  assert.deepEqual(p.commands[0].slice(0, 3), ['git', 'push', '-u']); assert.ok(p.commands[1].includes('--draft'));
  assert.ok(!p.commands.flat().some((a) => /merge/.test(a)), 'never merges');
  assert.equal(calls().slice(before).filter((c) => c[1] === 'pr').length, 0, 'nothing sent before approve');
  approve(d, p.id, {run: quiet});
  assert.ok(git(bare, 'rev-parse', '--verify', `refs/heads/${f.branch}`).status === 0);
  assert.equal(git(bare, 'rev-parse', 'refs/heads/main').stdout.trim(), head, 'main on the remote untouched');
  assert.ok(calls().slice(before).some((c) => c[1] === 'pr' && c[2] === 'create'));
});

test('setup interview: four answers, three cards, picks by number or name; Enter takes the starred one', async () => {
  const {interview} = await import('../lib/setup.mjs');
  const run = async (answers) => { const q = [...answers], shown = []; const r = await interview({ask: async (p) => { shown.push(p); return q.shift() ?? ''; }, out: (l) => shown.push(l)}); return {r, shown: shown.join('\n')}; };
  // digital, both, free, this computer; payments 1,2; records 2 (pglite); files Enter
  let {r, shown} = await run(['1', '3', '1', '1', '1,2', '2', '']);
  assert.deepEqual(r.pay, ['toss', 'polar']); assert.deepEqual(r.storage, {records: 'pglite', files: 'local'});
  assert.match(shown, /PAYMENTS/); assert.match(shown, /RECORDS/); assert.match(shown, /FILES/); assert.match(shown, /2026-11-27/);
  // all Enter: the starred picks; a name not on the short list still works if the kit knows it
  ({r} = await run(['2', '2', '2', '6', '', 'neon', 'b2']));
  assert.equal(r.sell, 'subscription'); assert.equal(r.runs, 'vercel'); assert.deepEqual(r.pay, ['polar']); assert.deepEqual(r.storage, {records: 'neon', files: 'b2'});
  ({r} = await run(['', '', '', '', '', 'dynamodb', '']));
  assert.equal(r.storage.records, 'sqlite', 'a store that is not connected yet is not taken');
});
