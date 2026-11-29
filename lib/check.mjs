// `check`: read a project folder the way a careful reviewer would before anything leaves this computer.
// STOP = do not push or deploy until fixed.  LOOK = a person should look.  Values of secrets are never printed.
import {gold, red, soft, white, dimmed, para} from './banner.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {classifyKey, mask, readEnvFile} from './keys.mjs';
import {legalReport} from './legal.mjs';

const SKIP_DIRS = new Set(['node_modules', '.git', '.next', '.vercel', '.firebase', 'coverage', '.connect-ai-dev', '.turbo', '.cache']);
const TEXT_EXT = /\.(m?[jt]sx?|cjs|json|env.*|ya?ml|toml|rules|sql|html?|css|md|txt|py|go|rb|sh|ini|cfg|conf|example|tf)$/i;
const LIVE = /\b(sk_live_[0-9A-Za-z]{8,}|rk_live_[0-9A-Za-z]{8,}|live_g?sk_[0-9A-Za-z_]{8,})/;
const ANY_SECRET = /\b(sk_(?:live|test)_[0-9A-Za-z]{8,}|rk_(?:live|test)_[0-9A-Za-z]{8,}|(?:live|test)_g?sk_[0-9A-Za-z_]{8,}|whsec_[0-9A-Za-z+/=]{8,}|ghp_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|polar_(?:oat|pat)_[0-9A-Za-z]{8,})/;
const PUBLIC_DIRS = /(^|\/)(public|static|www|dist|build|out|client|app\/\(client\)|src\/client)\//;
const DEPLOY_CMD = /(vercel(@[\w.]+)?\s+(deploy|--prod)|gcloud\s+run\s+deploy|firebase\s+deploy|static-web-apps-deploy|swa\s+deploy|amondnet\/vercel-action|google-github-actions\/deploy-cloudrun|FirebaseExtended\/action-hosting-deploy|netlify(-cli)?(@[\w.]+)?\s+deploy|wrangler-action|wrangler\s+(pages\s+)?deploy|flyctl\s+deploy|railway\/cli|railway\s+up|webapps-deploy|dokku\/github-action|DEPLOY_HOOK|COOLIFY_WEBHOOK)/;

export function walk(dir, {max = 4000} = {}) {
  const out = [];
  const go = (d) => {
    let ents; try { ents = fs.readdirSync(d, {withFileTypes: true}); } catch { return; }
    for (const e of ents) {
      if (out.length >= max) return;
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) go(p); }
      else if (e.isFile()) out.push(p);
    }
  };
  go(dir);
  return out;
}
const read = (f) => { try { const st = fs.statSync(f); if (st.size > 1_000_000) return null; const b = fs.readFileSync(f); if (b.includes(0)) return null; return b.toString('utf8'); } catch { return null; } };
const isEnvFile = (rel) => /(^|\/)\.env(\.|$)/.test(rel) && !/\.example$|\.sample$|\.template$/.test(rel);
// the kit's own key file (DNS and mail tokens from `connect cloudflare token` / `connect resend key`)
const OPS_ENV = '.connect-ai-dev/ops.env';

export function gitInfo(dir) {
  const g = (...a) => spawnSync('git', a, {cwd: dir, encoding: 'utf8'});
  if (g('rev-parse', '--is-inside-work-tree').stdout.trim() !== 'true') return {repo: false, tracked: new Set(), ignored: () => false};
  const tracked = new Set(g('ls-files', '-z').stdout.split('\0').filter(Boolean)); // paths relative to dir
  const ignored = (rel) => g('check-ignore', '-q', rel).status === 0;
  return {repo: true, tracked, ignored};
}

export function check(dir) {
  dir = path.resolve(dir);
  const found = [];
  const add = (level, code, file, msg) => found.push({level, code, file, msg});
  const git = gitInfo(dir);
  const files = walk(dir);
  const sql = [];
  // the values of secrets in .env (never printed), to find them copied into code
  const secretValues = [];
  for (const n of ['.env', '.env.local', '.env.production']) {
    const f = path.join(dir, n); if (!fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = /^\s*(?:export\s+)?([A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD)[A-Z0-9_]*)\s*=\s*["']?([^"'\s#]{12,})/.exec(line); if (m && !/^(change-me|your-|xxx)/i.test(m[2])) secretValues.push([m[1], m[2]]); }
  }
  // Firestore rules files named in firebase.json
  const rulesFiles = new Set();
  const storageRules = new Set();
  try { const fb = JSON.parse(fs.readFileSync(path.join(dir, 'firebase.json'), 'utf8')); [].concat(fb.storage || []).map((x) => x && x.rules).filter(Boolean).forEach((x) => storageRules.add(String(x).replace(/^\.\//, ''))); } catch {}
  try { const fb = JSON.parse(fs.readFileSync(path.join(dir, 'firebase.json'), 'utf8')); const r = fb.firestore && (fb.firestore.rules || (Array.isArray(fb.firestore) && fb.firestore.map((x) => x.rules))); [].concat(r || []).filter(Boolean).forEach((x) => rulesFiles.add(String(x).replace(/^\.\//, ''))); } catch {}
  for (const f of files) {
    const rel = path.relative(dir, f).split(path.sep).join('/');
    const base = path.basename(f);
    if (!(TEXT_EXT.test(base) || base.startsWith('.env') || base === 'Dockerfile')) continue;
    const text = read(f);
    if (text === null) continue;
    const env = isEnvFile(rel);

    // live keys anywhere
    const live = LIVE.exec(text);
    if (live) add('STOP', 'LIVE_KEY', rel, `a LIVE payment key (${mask(live[1])}). Take it out. This starter takes test keys only; going live is your own step, outside this kit.`);
    // secrets in source files (not .env)
    if (!env) {
      const s = ANY_SECRET.exec(text);
      if (s && !live) add('STOP', 'SECRET_IN_CODE', rel, `a secret written into a file (${mask(s[1])}). Move it to .env (not committed) and read it with process.env.`);
      if (/-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/.test(text)) add('STOP', 'PRIVATE_KEY', rel, 'a private key in the project. Keep it outside the folder.');
      if (/"type"\s*:\s*"service_account"/.test(text) && /"private_key"/.test(text)) add('STOP', 'SERVICE_ACCOUNT', rel, 'a Google service account key file. Keep it outside the folder; on Cloud Run use the service identity instead.');
      if (PUBLIC_DIRS.test(rel) && /(SERVICE_ROLE|service_role|STRIPE_SECRET|TOSS_SECRET|PAYPAL_CLIENT_SECRET|WEBHOOK_SECRET|KAKAO_CLIENT_SECRET|NAVER_CLIENT_SECRET|GOOGLE_CLIENT_SECRET)/.test(text)) add('STOP', 'SECRET_IN_PUBLIC', rel, 'a server-only secret name in a file the browser can download.');
      if (/(process\.env|import\.meta\.env)\.(NEXT_PUBLIC_|VITE_|PUBLIC_)[A-Z0-9_]*(SECRET|SERVICE_ROLE|PRIVATE)/.test(text)) add('STOP', 'PUBLIC_ENV_SECRET', rel, 'a secret behind a NEXT_PUBLIC_ / VITE_ / PUBLIC_ name ends up in the browser bundle.');
    } else {
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*(?:export\s+)?((?:NEXT_PUBLIC_|VITE_|PUBLIC_)[A-Z0-9_]*)\s*=\s*(.+)$/.exec(line);
        if (m && (/(SECRET|SERVICE_ROLE|PRIVATE)/.test(m[1]) || classifyKey(m[2].replace(/^["']|["']$/g, '')).kind === 'secret')) add('STOP', 'PUBLIC_ENV_SECRET', rel, `${m[1]} would be sent to the browser, and it holds a secret.`);
      }
      if (git.repo && git.tracked.has(rel)) add('STOP', 'ENV_TRACKED', rel, 'this .env file is in git. Remove it from git (git rm --cached), add it to .gitignore, and change every key in it.');
      else if (git.repo && !git.ignored(rel)) add('STOP', 'ENV_NOT_IGNORED', rel, 'this .env file is not in .gitignore; the next commit could take it.');
    }

    if (base === 'firestore.rules' || rulesFiles.has(rel)) {
      const code = text.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      if (/allow\s+[a-z ,]+:\s*if\s+true\s*;?/.test(code) || /allow\s+[a-z ,]+\s*;/.test(code)) add('STOP', 'FIRESTORE_OPEN', rel, 'a rule allows access with no condition ("if true"): anyone on the internet can use that data.');
      if (/request\.time\s*<\s*timestamp\.date/.test(text)) add('STOP', 'FIRESTORE_TEST_RULES', rel, 'Firestore test-mode rules (open to everyone until a date).');
    }
    if (base === 'storage.rules' || storageRules.has(rel)) {
      const code = text.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      if (/allow\s+[a-z ,]+:\s*if\s+true\s*;?/.test(code) || /allow\s+[a-z ,]+\s*;/.test(code)) add('STOP', 'STORAGE_OPEN', rel, 'a Storage rule lets anyone read or write files ("if true").');
      else if (/allow\s+[a-z ,]*(write|create)[a-z ,]*:\s*if\s+request\.auth\s*!=\s*null\s*;/.test(code)) add('LOOK', 'STORAGE_ANY_USER', rel, 'any signed-in user can write any file. Usually only the owner\'s own folder should be writable.');
      if (/request\.time\s*<\s*timestamp\.date/.test(text)) add('STOP', 'STORAGE_TEST_RULES', rel, 'Storage test-mode rules (open to everyone until a date).');
    }
    if (/\.sql$/i.test(base) && /supabase|migrations/.test(rel)) sql.push([rel, text.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')]);
    if (/\.sql$/i.test(base) && /insert\s+into\s+storage\.buckets[\s\S]*?\btrue\b/i.test(text.replace(/--.*$/gm, ''))) add('LOOK', 'BUCKET_PUBLIC', rel, 'a public Storage bucket: anyone with a file\'s link can download it. Keep uploads private.');
    if (env && PUBLIC_DIRS.test(rel)) add('STOP', 'ENV_IN_PUBLIC', rel, 'a .env file in a folder the browser can download.');
    if (!env && secretValues.length) { const hit = secretValues.find(([, v]) => text.includes(v)); if (hit) add('STOP', 'SECRET_IN_CODE', rel, `the value of ${hit[0]} from .env is written into this file.`); }
    if (/(^|\/)\.github\/workflows\//.test(rel) && /^\s*on\s*:[\s\S]*?\bpush\b/m.test(text) && DEPLOY_CMD.test(text)) add('LOOK', 'AUTO_DEPLOY', rel, /Made by connect-ai-developer/.test(text) && /needs:\s*test/.test(text) ? 'a push to main deploys after the tests pass (added by deploy <target>, your pick). Remove the push: lines to deploy by hand only.' : 'a push starts a deploy. Here every deploy is approved by you; turn this off or make it manual (workflow_dispatch).');
    if (/Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*['"]/.test(text) && /Access-Control-Allow-Credentials['"]?\s*[:,]\s*['"]?true/.test(text)) add('STOP', 'CORS_CREDENTIALS', rel, 'CORS allows every site with cookies.');
    if (!env && /\.m?[jt]sx?$/.test(base) && PUBLIC_DIRS.test(rel) && /(amount|price)\s*[:=]/.test(text) && /checkout|payment|order/i.test(text) && /fetch\(|axios|XMLHttpRequest/.test(text)) add('LOOK', 'CLIENT_AMOUNT', rel, 'the page seems to send a price. The server must decide the amount from the plan id.');
    if (!env && /\.m?[jt]sx?$/.test(base) && !PUBLIC_DIRS.test(rel) && /webhook/i.test(text) && /(app|router|server)\.(post|all)\(|req\.method\s*===\s*['"]POST|export\s+async\s+function\s+POST/.test(text) && !/(verify|constructEvent|signature|hmac|timingSafeEqual|validateEvent)/i.test(text)) add('LOOK', 'WEBHOOK_NO_VERIFY', rel, 'a webhook route that does not seem to check the signature.');
  }

  // Row Level Security over all migrations in order: a later migration can turn it on, or off
  sql.sort((a, b) => a[0].localeCompare(b[0]));
  const rls = new Map();
  // Row Level Security is a Postgres feature: MySQL and SQLite migrations (*.mysql.sql, *.sqlite.sql) are not asked for it
  for (const [rel, text] of sql.filter(([r]) => !/\.(mysql|sqlite)\.sql$/i.test(r))) {
    for (const m of text.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/gi)) if (!rls.has(m[1].toLowerCase())) rls.set(m[1].toLowerCase(), {on: false, rel});
    for (const m of text.matchAll(/alter\s+table\s+(?:only\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s+(enable|disable)\s+row\s+level\s+security/gi)) { const t = rls.get(m[1].toLowerCase()) || {rel}; t.on = m[2].toLowerCase() === 'enable'; t.rel = rel; rls.set(m[1].toLowerCase(), t); }
  }
  for (const [t, v] of rls) if (!v.on) add('STOP', 'RLS_MISSING', v.rel, `table ${t} has no Row Level Security after all migrations. With the anon key in the browser, anyone could read it.`);
  // .env files that git tracks even if they are gone from the folder
  for (const t of git.tracked) if ((isEnvFile(t) || t === OPS_ENV || t.endsWith('/' + OPS_ENV)) && !found.some((x) => x.code === 'ENV_TRACKED' && x.file === t)) add('STOP', 'ENV_TRACKED', t, 'this .env file is in git. Remove it from git (git rm --cached), add it to .gitignore, and change every key in it.');
  // the walk skips .connect-ai-dev/, so its key file is checked on its own
  if (git.repo && fs.existsSync(path.join(dir, OPS_ENV)) && !git.tracked.has(OPS_ENV) && !git.ignored(OPS_ENV)) add('STOP', 'ENV_NOT_IGNORED', OPS_ENV, 'the kit\'s key file is not in .gitignore; the next commit could take it. Add .connect-ai-dev/ to .gitignore.');
  const pkgFile = path.join(dir, 'package.json');
  if (fs.existsSync(pkgFile)) {
    try { const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')); if (!pkg.private && !pkg.publishConfig && !(pkg.files && pkg.bin)) add('LOOK', 'PKG_NOT_PRIVATE', 'package.json', 'no "private": true. One npm publish would put this app on npm.'); } catch { add('LOOK', 'PKG_BROKEN', 'package.json', 'package.json does not parse.'); }
  }
  if (git.repo && !fs.existsSync(path.join(dir, '.gitignore'))) add('LOOK', 'NO_GITIGNORE', '.', 'no .gitignore.');
  // legal/ with blank business facts on a public https address: every page footer shows those blanks
  const pub = String({...readEnvFile(path.join(dir, '.env')), ...readEnvFile(path.join(dir, '.env.local'))}.PUBLIC_URL || '');
  if (pub.startsWith('https://') && fs.existsSync(path.join(dir, 'legal', 'business.json'))) {
    const lr = legalReport(dir);
    const names = lr.blanks.filter((b) => b.file === 'legal/business.json').map((b) => b.field);
    if (names.length) add('LOOK', 'LEGAL_BLANK', 'legal/business.json', `${names.length} business facts are still blank (${names.slice(0, 4).join(', ')}${names.length > 4 ? ', ...' : ''}) and PUBLIC_URL is https. Fill them in yourself; every page footer shows the blanks. This kit writes frames, not legal advice.`);
  }
  const stop = found.filter((x) => x.level === 'STOP').length;
  return {dir, findings: found, stop, look: found.length - stop, ok: stop === 0};
}

export function printCheck(r, log = console.log) {
  if (!r.findings.length) { log(`  ${gold('PASS')}  nothing to fix`); return; }
  for (const x of [...r.findings].sort((a, b) => (a.level === b.level ? 0 : a.level === 'STOP' ? -1 : 1))) {
    log(`  ${x.level === 'STOP' ? red('STOP') : soft('LOOK')}  ${white(x.code.padEnd(20))} ${dimmed(x.file)}`);
    log(para('        ', x.msg, 8, dimmed));
  }
  log(`\n  ${r.stop ? red('STOP') : gold('PASS')}  ${r.stop} to fix, ${r.look} to look at` + dimmed(r.stop ? '   STOP부터 고치고 다시 check' : ''));
}

// what a push would send: every commit in the range, not the files on disk. Values are never returned, only names.
export function checkOutgoing(dir, range) {
  const g = (...a) => spawnSync('git', a, {cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  const out = [];
  const nm = g('log', '-m', '--format=', '--name-only', range);
  // fail closed: if git cannot list what would go out, nothing is planned
  if (nm.status !== 0) return [{level: 'STOP', code: 'OUTGOING_UNREAD', file: range, msg: 'git could not list the commits that would be pushed: ' + (nm.stderr || '').trim().slice(0, 120)}];
  const names = nm.stdout.split('\n').filter(Boolean);
  for (const n of new Set(names)) if (isEnvFile(n)) out.push({level: 'STOP', code: 'ENV_IN_HISTORY', file: n, msg: 'a .env file is in the commits that would be pushed.'});
  const pr = g('log', '-p', '-m', '--format=commit %H', range);
  if (pr.status !== 0 || pr.error) return [...out, {level: 'STOP', code: 'OUTGOING_UNREAD', file: range, msg: 'the commits that would be pushed could not be read in full (too large?). Nothing planned.'}];
  const patch = pr.stdout;
  {
    const live = LIVE.exec(patch), any = ANY_SECRET.exec(patch);
    if (live) out.push({level: 'STOP', code: 'LIVE_KEY_IN_HISTORY', file: range, msg: `a live key (${mask(live[1])}) is in the commits that would be pushed.`});
    else if (any) out.push({level: 'STOP', code: 'SECRET_IN_HISTORY', file: range, msg: `a secret (${mask(any[1])}) is in the commits that would be pushed.`});
    if (/-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/.test(patch)) out.push({level: 'STOP', code: 'PRIVATE_KEY_IN_HISTORY', file: range, msg: 'a private key is in the commits that would be pushed.'});
  }
  return out;
}
