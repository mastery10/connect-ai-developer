// `demo`: everything on this computer, no account, no key, no network.
// 1 make a service  2 its own tests (sign up, mock payment, webhook rules)  3 check it  4 check a project with planted mistakes
// 5 the approval gate: a deploy plan, then a change, and the plan refuses to run
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {newService} from './scaffold.mjs';
import {check} from './check.mjs';
import {approve} from './gate.mjs';
import {planDeploy} from './deploy.mjs';
import {gold, red, soft, white, dimmed} from './banner.mjs';

const rel = (p) => path.relative(process.cwd(), p) || '.';
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=demo', '-c', 'user.email=demo@example.invalid', '-c', 'commit.gpgsign=false', ...a], {cwd, encoding: 'utf8'});

export function badProject(dir) {
  fs.mkdirSync(path.join(dir, 'public'), {recursive: true});
  fs.mkdirSync(path.join(dir, 'supabase', 'migrations'), {recursive: true});
  fs.mkdirSync(path.join(dir, '.github', 'workflows'), {recursive: true});
  const fakeLive = ['sk', 'live', 'DEMOonlyNotARealKey'].join('_'); // invented, built at runtime
  fs.writeFileSync(path.join(dir, '.env'), `STRIPE_SECRET_KEY=${fakeLive}\nNEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY=demo\n`);
  fs.writeFileSync(path.join(dir, 'public', 'app.js'), "document.querySelector('#buy').onclick = () => fetch('/api/checkout', {method: 'POST', body: JSON.stringify({plan: 'pro', amount: 100})});\n");
  fs.writeFileSync(path.join(dir, 'firestore.rules'), "rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    match /{document=**} {\n      allow read, write: if true;\n    }\n  }\n}\n");
  fs.writeFileSync(path.join(dir, 'supabase', 'migrations', '0001.sql'), 'create table orders (id text primary key, amount int);\n');
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'deploy.yml'), 'on:\n  push:\n    branches: [main]\njobs:\n  d:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npx vercel deploy --prod\n');
  fs.writeFileSync(path.join(dir, 'webhook.js'), ['app', "post('/webhook', (req, res) => { markPaid(req.body.order); res.send('ok'); });\n"].join('.'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({name: 'oops', version: '1.0.0'}, null, 2));
  git(dir, 'init', '-q'); git(dir, 'add', '.env');
  return dir;
}

export function demo({out = path.resolve('connect-ai-developer-demo'), log = console.log} = {}) {
  const MARK = '.connect-ai-developer-demo';
  if (fs.existsSync(out) && fs.readdirSync(out).length) {
    if (!fs.existsSync(path.join(out, MARK))) throw new Error(`${out} already exists and is not a demo folder made by this kit. Pick another --out.`);
    fs.rmSync(out, {recursive: true, force: true}); // our own earlier demo
  }
  fs.mkdirSync(out, {recursive: true});
  fs.writeFileSync(path.join(out, MARK), 'made by connect-ai-developer demo; safe to delete\n');
  const shop = path.join(out, 'my-shop');
  const made = newService(shop, {name: 'my-shop', payments: ['mock']});
  const envf = path.join(shop, '.env');
  fs.writeFileSync(envf, fs.readFileSync(envf, 'utf8').replace(/^HEADLINE=.*$/m, 'HEADLINE=테스트 주문을 만들어 보는 예제 가게').replace(/^SUBLINE=.*$/m, 'SUBLINE=가입하고, 요금제를 고르고, 테스트 결제까지. 실제 돈은 안 나가요.'));
  const t0 = Date.now();
  const step = (n, label, text) => log(`  ${gold(String(n))}  ${white(label.padEnd(18))}${text}`);
  const more = (text) => log(' '.repeat(23) + text);
  step(1, 'service made', rel(shop));
  const t = spawnSync(process.execPath, ['tests/smoke.mjs'], {cwd: shop, encoding: 'utf8'});
  const passed = /(\d+) passed/.exec(t.stdout || '');
  if (t.status === 0) { step(2, 'its own tests', `${gold('PASS ' + (passed ? passed[1] : '?'))}  ${dimmed('sign up, mock payment, forged / wrong-amount /')}`); more(dimmed('         duplicate webhooks, live keys refused')); }
  else step(2, 'its own tests', red('FAIL') + '\n' + t.stdout + t.stderr);
  const good = check(shop);
  step(3, 'check', `${good.stop ? red('STOP ' + good.stop) : gold('PASS')}${good.look ? `, ${good.look} to look at` : dimmed('     nothing to fix')}`);
  const bad = check(badProject(path.join(out, 'bad-example')));
  step(4, 'planted mistakes', `${red(bad.stop + ' STOP')}  ${soft(bad.look + ' LOOK')}  ${dimmed('in ' + rel(path.join(out, 'bad-example')))}`);
  for (const f of bad.findings) more(`${f.level === 'STOP' ? red('STOP') : soft('LOOK')}  ${f.code.padEnd(19)} ${dimmed(f.file)}`);
  git(shop, 'init', '-q', '-b', 'main'); git(shop, 'add', '-A'); git(shop, 'commit', '-q', '-m', 'first');
  const plan = planDeploy(shop, 'vercel');
  step(5, 'approval gate', `plan ${white(plan.id)}  ${plan.title}`);
  more(dimmed(`runs "${plan.commands[0].join(' ')}" only when you approve`));
  fs.appendFileSync(path.join(shop, 'server.mjs'), '\n// a change after the plan was shown\n');
  let refused = '';
  try { approve(shop, plan.id, {run: () => { throw new Error('must not run'); }, out: () => {}}); } catch (e) { refused = e.message; }
  more(`a file changed after the plan:  ${refused ? gold('refused, nothing ran') : red('RAN (bug)')}`);
  log('');
  log(dimmed(`  done in ${((Date.now() - t0) / 1000).toFixed(2)} s, on this computer, no account, no key, no network`));
  return {out, shop, made, smoke: t.status === 0, good, bad, plan, refused: !!refused};
}
