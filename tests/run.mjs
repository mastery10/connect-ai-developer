// node tests/run.mjs   Fast tests, no network, no accounts. Nothing here pushes, deploys or charges.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `caidev-${n}-`));
const cli = (args, cwd = KIT) => spawnSync(process.execPath, [path.join(KIT, 'bin', 'cli.mjs'), ...args], {cwd, encoding: 'utf8', env: {...process.env, NO_COLOR: '1'}});
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], {cwd, encoding: 'utf8'});
const {newService, addPayments, addDb} = await import('../lib/scaffold.mjs');
const {check} = await import('../lib/check.mjs');
const {keyReport} = await import('../lib/keys.mjs');
const {makePlan, approve, listPending, fingerprint, planHash} = await import('../lib/gate.mjs');
const {planPush} = await import('../lib/github.mjs');
const {planDeploy} = await import('../lib/deploy.mjs');
const {badProject} = await import('../lib/demo.mjs');
const {PROVIDERS_INFO} = await import('../lib/providers.mjs');
const {STACK} = await import('../lib/stack.mjs');
const {installSkill, removeSkill} = await import('../lib/install.mjs');
const {verifyStripe, signStripe, verifyStandard, signStandard, verifyLemon} = await import('../templates/service/lib/webhooks.mjs');
const {amountMatches, minor} = await import('../templates/service/lib/payments/index.mjs');
const {classifyKey, mask} = await import('../templates/service/lib/env.mjs');
const crypto = await import('node:crypto');

const fakeKey = (...p) => p.join('_'); // keys are built at runtime so no key-shaped text sits in the source

test('the starter service passes its own smoke test (sign up, mock payment, webhook rules)', () => {
  const r = spawnSync(process.execPath, ['tests/smoke.mjs'], {cwd: path.join(KIT, 'templates', 'service'), encoding: 'utf8'});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\d+ passed/);
});

test('new: a service folder with .gitignore, private package, random mock secret, only the chosen DB files', () => {
  const d = path.join(tmp('new'), 'shop');
  const r = newService(d, {payments: ['mock', 'toss'], db: 'supabase'});
  assert.ok(fs.existsSync(path.join(d, '.gitignore')) && !fs.existsSync(path.join(d, 'gitignore.txt')));
  assert.ok(fs.readFileSync(path.join(d, '.gitignore'), 'utf8').includes('.env'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).private, true);
  const env = fs.readFileSync(path.join(d, '.env'), 'utf8');
  assert.match(env, /^PAYMENTS=mock,toss$/m); assert.match(env, /^DB=supabase$/m);
  assert.ok(!/MOCK_WEBHOOK_SECRET=change-me/.test(env));
  assert.ok(fs.existsSync(path.join(d, 'supabase', 'migrations', '0001_init.sql')) && !fs.existsSync(path.join(d, 'firestore.rules')));
  assert.deepEqual(r.missing, ['TOSS_CLIENT_KEY', 'TOSS_SECRET_KEY']);
  assert.throws(() => newService(d), /not empty/);
});

test('add payments and add db change .env without losing what is there', () => {
  const d = path.join(tmp('add'), 'svc');
  newService(d);
  const r = addPayments(d, ['paypal', 'polar']);
  assert.deepEqual(r.payments, ['mock', 'paypal', 'polar']);
  const env = fs.readFileSync(path.join(d, '.env'), 'utf8');
  assert.match(env, /^PAYPAL_ENV=sandbox$/m); assert.match(env, /^POLAR_SERVER=sandbox$/m); assert.match(env, /^PAYPAL_CLIENT_ID=$/m);
  addDb(d, 'firestore');
  assert.ok(fs.existsSync(path.join(d, 'firestore.rules')) && fs.existsSync(path.join(d, 'firebase.json')));
  assert.match(fs.readFileSync(path.join(d, '.env'), 'utf8'), /^DB=firestore$/m);
  assert.throws(() => addPayments(d, ['bitcoin']), /payment:/);
});

test('keys: test / live told apart by prefix, values never shown', () => {
  assert.equal(classifyKey(fakeKey('sk', 'live', 'abcdefgh')).mode, 'live');
  assert.equal(classifyKey(fakeKey('test', 'gsk', 'abcdefgh')).mode, 'test');
  assert.equal(classifyKey(fakeKey('live', 'gck', 'abcdefgh')).provider, 'toss');
  const secret = fakeKey('sk', 'test', 'SuperSecretValue123');
  assert.ok(!mask(secret).includes('SuperSecret'));
  const d = path.join(tmp('keys'), 'svc'); newService(d, {payments: ['mock', 'stripe']});
  fs.appendFileSync(path.join(d, '.env'), `STRIPE_SECRET_KEY=${secret}\n`);
  const r = keyReport(d);
  assert.ok(r.rows.some((x) => x.name === 'STRIPE_SECRET_KEY' && x.mode === 'test'));
  assert.ok(r.missing.includes('stripe: STRIPE_WEBHOOK_SECRET'));
  const out = cli(['keys', '--dir', d]);
  assert.ok(!out.stdout.includes('SuperSecretValue123'));
});

test('check: a fresh service is PASS; the planted-mistakes project is caught', () => {
  const d = path.join(tmp('chk'), 'svc'); newService(d, {db: 'supabase'}); git(d, 'init', '-q');
  const good = check(d);
  assert.equal(good.stop, 0, JSON.stringify(good.findings));
  const bad = check(badProject(path.join(tmp('bad'), 'bad')));
  const codes = new Set(bad.findings.map((f) => f.code));
  for (const c of ['LIVE_KEY', 'ENV_TRACKED', 'PUBLIC_ENV_SECRET', 'FIRESTORE_OPEN', 'RLS_MISSING', 'AUTO_DEPLOY', 'CLIENT_AMOUNT', 'WEBHOOK_NO_VERIFY', 'PKG_NOT_PRIVATE']) assert.ok(codes.has(c), c);
  const msg = bad.findings.map((f) => f.msg).join('\n');
  assert.ok(!msg.includes('DEMOonlyNotARealKey'), 'the key itself is never printed');
});

test('check: a secret written into code, a key file, and an unignored .env', () => {
  const d = tmp('chk2'); git(d, 'init', '-q');
  fs.writeFileSync(path.join(d, 'pay.js'), `const key = '${fakeKey('sk', 'test', 'abcdefghijkl')}';\n`);
  fs.writeFileSync(path.join(d, 'sa.json'), JSON.stringify({type: 'service_account', private_key: 'x'}));
  fs.writeFileSync(path.join(d, '.env'), 'A=1\n');
  const codes = check(d).findings.map((f) => f.code);
  for (const c of ['SECRET_IN_CODE', 'SERVICE_ACCOUNT', 'ENV_NOT_IGNORED']) assert.ok(codes.includes(c), c);
});

test('webhook signatures: Stripe, Standard Webhooks (Polar), Lemon Squeezy; tampering and old timestamps fail', () => {
  const body = '{"id":"evt_1"}';
  const sec = fakeKey('whsec', 'test');
  assert.ok(verifyStripe(body, signStripe(body, sec), sec));
  assert.ok(!verifyStripe(body + ' ', signStripe(body, sec), sec));
  assert.ok(!verifyStripe(body, signStripe(body, sec, 1000), sec));
  const b64 = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
  assert.ok(verifyStandard(body, signStandard(body, b64, 'msg_1'), b64));
  assert.ok(verifyStandard(body, signStandard(body, 'plain-secret', 'msg_2'), 'plain-secret'));
  // Polar: the whole secret's bytes are the key, even with a whsec_ prefix
  assert.ok(verifyStandard(body, signStandard(body, 'whsec_polar', 'msg_3', undefined, {utf8Key: true}), 'whsec_polar', {utf8Key: true}));
  assert.ok(!verifyStandard(body, signStandard(body, 'whsec_polar', 'msg_3', undefined, {utf8Key: true}), 'whsec_polar'));
  assert.ok(!verifyStandard(body, signStandard(body, b64, 'msg_1'), 'other'));
  const lsig = crypto.createHmac('sha256', 'ls').update(body).digest('hex');
  assert.ok(verifyLemon(body, lsig, 'ls')); assert.ok(!verifyLemon(body, lsig, 'nope'));
});

test('amounts: KRW has no minor unit, USD has cents, currency must match', () => {
  assert.equal(minor(9900, 'KRW'), 9900); assert.equal(minor(9, 'USD'), 900);
  const o = {amount: 9900, currency: 'KRW'};
  assert.ok(amountMatches(o, {amountMinor: 9900, currency: 'KRW'}));
  assert.ok(!amountMatches(o, {amountMinor: 990000, currency: 'KRW'}));
  assert.ok(!amountMatches(o, {amountMinor: 9900, currency: 'USD'}));
  assert.ok(amountMatches({amount: 25, currency: 'USD'}, {amount: 25.0, currency: 'USD'}));
  assert.ok(!amountMatches(o, {}));
  assert.ok(!amountMatches(o, {amountMinor: 9900}), 'no currency, no match');
  assert.ok(!amountMatches({amount: 25, currency: 'USD'}, {amount: 25.004, currency: 'USD'}), 'fractions of a cent do not match');
});

test('gate: a plan runs only on approve, only if nothing changed, never after 30 min', () => {
  const d = path.join(tmp('gate'), 'svc'); newService(d); git(d, 'init', '-q', '-b', 'main'); git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', 'one');
  const ran = [];
  const run = (bin, args) => { ran.push([bin, ...args].join(' ')); return {status: 0}; };
  const p = makePlan(d, {kind: 'run', title: 't', where: 'here', commands: [['echo', 'hi']]});
  assert.equal(listPending(d).length, 1);
  assert.equal(ran.length, 0, 'making a plan runs nothing');
  approve(d, p.id, {run, out: () => {}});
  assert.deepEqual(ran, ['echo hi']);
  assert.equal(listPending(d).length, 0);
  // changed after the plan
  const p2 = makePlan(d, {kind: 'run', title: 't', where: 'here', commands: [['echo', 'two']]});
  fs.appendFileSync(path.join(d, 'server.mjs'), '\n// edit\n');
  assert.throws(() => approve(d, p2.id, {run, out: () => {}}), /changed/);
  assert.equal(ran.length, 1);
  // expired
  const p3 = makePlan(d, {kind: 'run', title: 't', where: 'here', commands: [['echo', 'three']]});
  assert.throws(() => approve(d, p3.id, {run, out: () => {}, now: Date.now() + 31 * 60000}), /expired/);
  // log
  const log = fs.readFileSync(path.join(d, '.connect-ai-dev', 'log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(log.map((e) => e.event), ['planned', 'approved', 'ran', 'planned', 'refused', 'planned', 'expired']);
  assert.ok(fs.readFileSync(path.join(d, '.gitignore'), 'utf8').includes('.connect-ai-dev/'));
});

test('gate: never plans a force push or --admin merge; refuses while check has a STOP', () => {
  const d = path.join(tmp('gate2'), 'svc'); newService(d); git(d, 'init', '-q');
  assert.throws(() => makePlan(d, {kind: 'push', title: 'x', where: 'x', commands: [['git', 'push', '--force', 'origin', 'main']]}), /force/);
  assert.throws(() => makePlan(d, {kind: 'push', title: 'x', where: 'x', commands: [['git', 'push', 'origin', '+main']]}), /force/);
  assert.throws(() => makePlan(d, {kind: 'merge', title: 'x', where: 'x', commands: [['gh', 'pr', 'merge', '1', '--admin']]}), /admin/);
  fs.writeFileSync(path.join(d, 'firestore.rules'), 'allow read, write: if true;\n');
  assert.throws(() => planDeploy(d, 'vercel'), /check found/);
});

test('deploy plans: preview by default, private Cloud Run, keys named not sent', () => {
  const d = path.join(tmp('dep'), 'svc'); newService(d, {payments: ['mock', 'toss']}); git(d, 'init', '-q');
  fs.appendFileSync(path.join(d, '.env'), `TOSS_SECRET_KEY=${fakeKey('test', 'sk', 'abcdefgh')}\n`);
  const v = planDeploy(d, 'vercel');
  assert.deepEqual(v.commands, [['vercel', 'deploy']]);
  const c = planDeploy(d, 'cloudrun', {project: 'demo-proj'});
  const cmd = c.commands[0].join(' ');
  assert.match(cmd, /--no-traffic/); assert.ok(!/allow-unauthenticated/.test(cmd), 'a preview keeps the current access setting');
  assert.match(planDeploy(d, 'cloudrun', {project: 'demo-proj', prod: true}).commands[0].join(' '), /--no-allow-unauthenticated/);
  assert.ok(!cmd.includes('abcdefgh'));
  assert.ok(c.lines.some((l) => l.includes('TOSS_SECRET_KEY')));
  assert.ok(!JSON.stringify(c).includes(fakeKey('test', 'sk', 'abcdefgh')));
});

test('fingerprint ignores the kit\'s own folder but sees every other change, new files too', () => {
  const d = path.join(tmp('fp'), 'svc'); newService(d); git(d, 'init', '-q', '-b', 'main'); git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', 'one');
  const a = fingerprint(d);
  fs.mkdirSync(path.join(d, '.connect-ai-dev'), {recursive: true}); fs.writeFileSync(path.join(d, '.connect-ai-dev', 'x'), '1');
  fs.appendFileSync(path.join(d, '.gitignore'), '');
  assert.equal(fingerprint(d).state, a.state);
  fs.writeFileSync(path.join(d, 'new.txt'), 'n');
  assert.notEqual(fingerprint(d).state, a.state);
});

test('providers and stack: every fee has a source link and the date; every tool has a license', () => {
  for (const p of PROVIDERS_INFO.filter((x) => x.id !== 'mock')) { assert.ok(p.links.fees && p.links.fees.startsWith('https://'), p.id); assert.ok(p.test, p.id); }
  // what the kit uses is MIT or Apache-2.0; GPL/AGPL/unclear licences are ideas or left out
  // Ego Lite is a free app the person installs themselves (not bundled, not open source): the only non-GitHub row
  for (const s of STACK) { assert.ok(s.url.startsWith(s.use === 'browser' ? 'https://' : 'https://github.com/'), s.name); if (!['idea', 'not used', 'compare only', 'browser'].includes(s.use)) assert.ok(/^((MIT|Apache-2\.0|ISC)( \(\w+\))?)( \/ (MIT|Apache-2\.0|ISC)( \(\w+\))?)*$/.test(s.license), s.name); }
  assert.ok(STACK.filter((s) => /AGPL|GPL/.test(s.license)).every((s) => s.use === 'idea' || s.use === 'not used'));
  const r = cli(['providers']); assert.equal(r.status, 0); assert.match(r.stdout, /2026-11-27/);
});

test('demo runs end to end on this computer', () => {
  const out = path.join(tmp('demo'), 'demo');
  const r = cli(['demo', '--out', out], tmp('cwd'));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /its own tests\s+PASS/);
  assert.match(r.stdout, /refused, nothing ran/);
});

test('help and version', () => {
  const r = cli(['help']);
  for (const c of ['demo', 'new', 'add payments', 'check', 'github push', 'deploy', 'approve', 'install-skill']) assert.ok(r.stdout.includes(c), c);
  assert.equal(cli(['--version']).stdout.trim(), JSON.parse(fs.readFileSync(path.join(KIT, 'package.json'), 'utf8')).version);
});

test('approve without a terminal runs nothing; --yes needs the code on the plan card', () => {
  const d = path.join(tmp('noyes'), 'svc'); newService(d); git(d, 'init', '-q', '-b', 'main'); git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', 'one');
  const p = makePlan(d, {kind: 'run', title: 't', where: 'here', commands: [[process.execPath, '-e', "require('fs').writeFileSync('ran.txt','1')"]]});
  const r = spawnSync(process.execPath, [path.join(KIT, 'bin', 'cli.mjs'), 'approve', p.id, '--dir', d], {encoding: 'utf8', input: ''});
  assert.equal(r.status, 1);
  assert.ok(!fs.existsSync(path.join(d, 'ran.txt')));
  const cli = (...a) => spawnSync(process.execPath, [path.join(KIT, 'bin', 'cli.mjs'), 'approve', p.id, '--dir', d, ...a], {encoding: 'utf8'});
  assert.equal(cli('--yes').status, 1, '--yes alone is not enough');
  assert.equal(cli('--yes', '--code', 'zzzzzz').status, 1, 'a wrong code runs nothing');
  assert.ok(!fs.existsSync(path.join(d, 'ran.txt')));
  const r2 = cli('--yes', '--code', planHash(p).slice(0, 6));
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.ok(fs.existsSync(path.join(d, 'ran.txt')));
});

test('install-skill into a temporary home, then remove it', () => {
  const home = tmp('home');
  fs.mkdirSync(path.join(home, '.claude'), {recursive: true});
  const list = installSkill({agent: 'claude', home, env: {}, runtime: false, log: () => {}});
  const dest = path.join(home, '.claude', 'skills', 'connect-ai-developer');
  assert.ok(list[0].done);
  assert.ok(fs.existsSync(path.join(dest, 'references', 'payments.md')));
  assert.match(fs.readFileSync(path.join(dest, 'SKILL.md'), 'utf8'), /On this computer the kit runs as: `node /);
  removeSkill({agent: 'claude', home, env: {}, log: () => {}});
  assert.ok(!fs.existsSync(dest));
});

test('review fixes: demo never deletes a folder it did not make; plan text and commands cannot change after you saw them', () => {
  const mine = tmp('keep'); fs.writeFileSync(path.join(mine, 'important.txt'), 'x');
  const r = cli(['demo', '--out', mine]);
  assert.notEqual(r.status, 0); assert.ok(fs.existsSync(path.join(mine, 'important.txt')));
  const d = path.join(tmp('tamper'), 'svc'); newService(d); git(d, 'init', '-q', '-b', 'main'); git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', 'one');
  const p = makePlan(d, {kind: 'run', title: 't', where: 'here', files: {body: 'hello'}, commands: [['echo', {file: 'body'}]]});
  const shown = planHash(p);
  fs.writeFileSync(path.join(d, '.connect-ai-dev', 'pending', p.id + '.body'), 'something else');
  assert.throws(() => approve(d, p.id, {run: () => ({status: 0}), out: () => {}, expect: shown}), /changed after the plan/);
  const p2 = makePlan(d, {kind: 'run', title: 't', where: 'here', commands: [['echo', 'a']]});
  const shown2 = planHash(p2);
  const f = path.join(d, '.connect-ai-dev', 'pending', p2.id + '.json'); const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.commands = [['echo', 'b']]; fs.writeFileSync(f, JSON.stringify(j));
  assert.throws(() => approve(d, p2.id, {run: () => ({status: 0}), out: () => {}, expect: shown2}), /not the one you were shown/);
});

test('review fixes: push refuses odd branch names and a .env anywhere in the outgoing history', () => {
  const d = path.join(tmp('push'), 'svc'); newService(d); git(d, 'init', '-q', '-b', 'main');
  git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', 'one');
  git(d, 'remote', 'add', 'origin', path.join(tmp('remote'), 'none.git'));
  assert.throws(() => planPush(d, {branch: '-fmain'}), /not a local branch/);
  assert.throws(() => planPush(d, {branch: 'main:other'}), /not a local branch/);
  const ok = planPush(d, {branch: 'main'});
  assert.deepEqual(ok.commands, [['git', 'push', '-u', 'origin', 'refs/heads/main:refs/heads/main']]);
  git(d, 'add', '-f', '.env'); git(d, 'commit', '-q', '-m', 'oops'); git(d, 'rm', '-q', '--cached', '.env'); git(d, 'commit', '-q', '-m', 'remove it');
  assert.throws(() => planPush(d, {branch: 'main'}), /ENV_IN_HISTORY/);
});

test('review fixes: granular open Firestore rules, RLS turned off later, a .env value copied into code', () => {
  const d = tmp('chk3'); git(d, 'init', '-q');
  fs.writeFileSync(path.join(d, 'firestore.rules'), "match /x/{id} { allow get: if true; }\n");
  fs.mkdirSync(path.join(d, 'supabase', 'migrations'), {recursive: true});
  fs.writeFileSync(path.join(d, 'supabase', 'migrations', '0001.sql'), 'create table notes (id int);\nalter table notes enable row level security;\n');
  fs.writeFileSync(path.join(d, 'supabase', 'migrations', '0002.sql'), '-- alter table notes enable row level security;\nalter table notes disable row level security;\n');
  fs.writeFileSync(path.join(d, '.gitignore'), '.env\n');
  fs.writeFileSync(path.join(d, '.env'), 'MY_API_TOKEN=abcdefghijklmnop1234\n');
  fs.writeFileSync(path.join(d, 'app.js'), "const t = 'abcdefghijklmnop1234';\n");
  const codes = check(d).findings.map((f) => f.code);
  for (const c of ['FIRESTORE_OPEN', 'RLS_MISSING', 'SECRET_IN_CODE']) assert.ok(codes.includes(c), c);
});

test('on screen: home folder, user name, GitHub account and e-mail names are hidden unless --show', async () => {
  const {redact, hideName} = await import('../lib/privacy.mjs');
  const home = os.homedir(), user = os.userInfo().username;
  hideName('octo-someone');
  const r = redact(`${home}/work/shop  ${user}  https://github.com/octo-someone/shop.git  jay@example.com`);
  assert.ok(!r.includes(home) && r.includes('~/work/shop'));
  if (user.length >= 3) assert.ok(!r.includes(user));
  assert.ok(!r.includes('octo-someone') && r.includes('github.com/•••/shop.git'));
  assert.ok(!r.includes('jay@') && r.includes('@example.com'));
  const d = path.join(tmp('show'), 'svc'); newService(d);
  const out = cli(['new', path.join(tmp('show2'), 'svc2')]).stdout + cli(['doctor']).stdout;
  assert.ok(!out.includes(home), 'no home path in output');
});

test('plan card: every row the same width, account hidden, Korean counted as two columns', async () => {
  const {printPlan} = await import('../lib/gate.mjs');
  const {width, strip} = await import('../lib/banner.mjs');
  const lines = [];
  const p = {id: 'repo-abc123', title: 'new private GitHub repository my-shop', where: 'https://github.com/octo-someone/my-shop.git', lines: ['private: only you can see it.', '한글 설명 줄도 폭이 맞아야 해요'], commands: [['gh', 'repo', 'create', 'my-shop', '--private', '--source', '.', '--remote', 'origin']], expires: new Date().toISOString(), fp: {head: 'a'.repeat(40), branch: 'main'}};
  printPlan(p, (l) => lines.push(strip(l)));
  const ws = new Set(lines.map((l) => width(l)));
  assert.equal(ws.size, 1, lines.join('\n'));
  assert.ok(!lines.join('\n').includes('octo-someone'));
  assert.ok(lines.some((l) => l.includes('gh repo create my-shop --private')));
});
import './v02.mjs';
import './v03.mjs';
import './v04_service.mjs';
import './v04_domain.mjs';
import './v04_research.mjs';
import './v04_backends.mjs';
import './v04_payapi.mjs';
import './v04_recipes.mjs';
import './v04_care.mjs';
