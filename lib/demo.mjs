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
  log(`  1  service made         ${shop}`);
  const t = spawnSync(process.execPath, ['tests/smoke.mjs'], {cwd: shop, encoding: 'utf8'});
  const passed = /(\d+) passed/.exec(t.stdout || '');
  log(`  2  its own tests        ${t.status === 0 ? `PASS (${passed ? passed[1] : '?'}: sign up, mock payment, forged / wrong-amount / duplicate webhooks, live keys refused)` : 'FAIL\n' + t.stdout + t.stderr}`);
  const good = check(shop);
  log(`  3  check                ${good.stop ? 'STOP ' + good.stop : 'PASS'}${good.look ? `, ${good.look} to look at` : ''}`);
  const bad = check(badProject(path.join(out, 'bad-example')));
  log(`  4  planted mistakes     ${bad.stop} STOP, ${bad.look} LOOK in ${path.join(out, 'bad-example')}`);
  for (const f of bad.findings) log(`       ${f.level.padEnd(4)} ${f.code.padEnd(18)} ${f.file}`);
  git(shop, 'init', '-q', '-b', 'main'); git(shop, 'add', '-A'); git(shop, 'commit', '-q', '-m', 'first');
  const plan = planDeploy(shop, 'vercel');
  log(`  5  gate                 plan ${plan.id}: ${plan.title}, runs "${plan.commands[0].join(' ')}" only on approve`);
  fs.appendFileSync(path.join(shop, 'server.mjs'), '\n// a change after the plan was shown\n');
  let refused = '';
  try { approve(shop, plan.id, {run: () => { throw new Error('must not run'); }, out: () => {}}); } catch (e) { refused = e.message; }
  log(`                          after a change: ${refused ? 'refused, nothing ran' : 'RAN (bug)'}`);
  return {out, shop, made, smoke: t.status === 0, good, bad, plan, refused: !!refused};
}
