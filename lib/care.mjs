// `care`: the weekly check of a project, run on this computer.
//   runs     on this computer: git pull (fast-forward only), npm ci --ignore-scripts, npm test (your own tests,
//            so they run your code here), npm audit. Skip pull/install with --no-pull / --no-install.
//   reads    the kit's check, failed GitHub Actions runs and open issues (gh, read only), the deployed URL's /health
//   hides    keys, passwords and your folder names in logs before anything is printed or saved
//   writes   a report in .connect-ai-dev/care/<date>.md, and a list of fixes
//   fixes    `care fix <n>` makes the fix on a NEW local branch, runs the tests, commits, then ONE plan:
//            push that branch + a draft pull request. Merging stays yours (github pr-merge, its own plan).
//            A failing GitHub Actions run: its failed log is saved (keys hidden), `care fix <n>` opens a new branch for it,
//            your agent fixes the code there and commits, and `care pr` runs the tests and plans push + draft PR.
//   updates  no .github/dependabot.yml: a fix adds it; open Dependabot PRs are listed with their checks.
// Nothing here pushes, merges or deploys by itself. Every command runs without a shell.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {check} from './check.mjs';
import {makePlan} from './gate.mjs';
import {checkOutgoing} from './check.mjs';
import {scrub} from './privacy.mjs';
import {gold, dimmed, white, soft, red} from './banner.mjs';

const realRun = (cmd, args, cwd, {timeout = 300000} = {}) => {
  const r = spawnSync(cmd, args, {cwd, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024, env: {...process.env, NO_COLOR: '1', FORCE_COLOR: '0'}});
  return {status: r.status, out: r.stdout || '', err: r.stderr || '', missing: r.error?.code === 'ENOENT'};
};
const tail = (s, n = 30) => String(s).trim().split('\n').slice(-n).join('\n');
const careDir = (dir) => path.join(dir, '.connect-ai-dev', 'care');
const day = (t) => new Date(t).toLocaleDateString('sv-SE');
const slugOf = (s) => String(s || 'ci').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'ci';
// the same Dependabot file `github create` writes (templates/repo)
const DEPENDABOT = () => { try { return fs.readFileSync(new URL('../templates/repo/github/dependabot.yml', import.meta.url), 'utf8').replace(/\n$/, '').split('\n'); } catch { return ['version: 2', 'updates:', '  - package-ecosystem: npm', '    directory: /', '    schedule:', '      interval: weekly', '  - package-ecosystem: github-actions', '    directory: /', '    schedule:', '      interval: weekly']; } };
const branchesFile = (dir) => path.join(careDir(dir), 'branches.json');

// where the service runs, so care can open /health: care url https://... (kept in .connect-ai-dev/deploy.json)
export function setUrl(dir, url) {
  if (!/^https?:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(String(url))) throw new Error('care url https://your-service.example');
  const f = path.join(dir, '.connect-ai-dev', 'deploy.json');
  fs.mkdirSync(path.dirname(f), {recursive: true});
  const cur = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  fs.writeFileSync(f, JSON.stringify({...cur, url}, null, 2) + '\n');
  return url;
}

// web: an async function that reads GitHub in the browser (ELDO or Ego Lite) and returns {runs, issues, pulls, dependabot, read},
// used when gh is not installed or not signed in (or with care --via ego). Without it, a saved read
// (.connect-ai-dev/github-web.json, from `github web`) of the last 24 hours is used.
export async function care(dir, {run = realRun, fetch: f = globalThis.fetch, now = Date.now(), pull = true, install = true, gh = true, web = null, preferWeb = false, log = () => {}} = {}) {
  dir = path.resolve(dir);
  const steps = [], findings = [], fixes = [];
  const step = (name, ok, detail = '') => { detail = scrub(detail); steps.push({name, ok, detail}); log(`  ${ok === true ? gold('ok  ') : ok === false ? red('FAIL') : dimmed('--  ')}  ${white(name.padEnd(10))} ${detail}`); };
  const isGit = run('git', ['rev-parse', '--is-inside-work-tree'], dir).out.trim() === 'true';
  const pkgFile = path.join(dir, 'package.json');
  const pkg = fs.existsSync(pkgFile) ? JSON.parse(fs.readFileSync(pkgFile, 'utf8')) : null;
  const lock = fs.existsSync(path.join(dir, 'package-lock.json'));
  let branch = null, remote = null;

  // 1 git: where we are, and the latest from GitHub (fast-forward only: never a merge commit, never your work touched)
  if (isGit) {
    branch = run('git', ['branch', '--show-current'], dir).out.trim() || null;
    remote = run('git', ['remote', 'get-url', 'origin'], dir).out.trim() || null;
    const dirty = run('git', ['status', '--porcelain'], dir).out.split('\n').filter(Boolean).length;
    if (!pull) step('pull', null, 'skipped (--no-pull)');
    else if (!remote) step('pull', null, 'no origin yet');
    else if (dirty) step('pull', null, `${dirty} uncommitted file(s): not pulling over your work`);
    else { const r = run('git', ['pull', '--ff-only', '--quiet'], dir); step('pull', r.status === 0, r.status === 0 ? `${branch} is up to date with origin` : 'could not fast-forward: ' + tail(r.err, 2)); if (r.status !== 0) findings.push({level: 'LOOK', code: 'PULL', title: 'main moved on GitHub and here: merge or rebase yourself', detail: tail(r.err, 4)}); }
  } else step('git', null, 'not a git repository (github create makes one)');

  // 2 install
  const hasDeps = pkg && Object.keys({...(pkg.dependencies || {}), ...(pkg.devDependencies || {})}).length > 0;
  if (!pkg) step('install', null, 'no package.json');
  else if (!install) step('install', null, 'skipped (--no-install)');
  else if (!hasDeps) step('install', true, 'no packages to install');
  else { const r = run('npm', lock ? ['ci', '--ignore-scripts', '--no-audit', '--no-fund'] : ['install', '--ignore-scripts', '--no-audit', '--no-fund'], dir); step('install', r.status === 0, r.status === 0 ? (lock ? 'npm ci' : 'npm install') : tail(r.err, 2)); if (r.status !== 0) findings.push({level: 'STOP', code: 'INSTALL', title: 'npm install fails', detail: tail(r.err + r.out, 12)}); }

  // 3 tests
  if (pkg?.scripts?.test) {
    const t0 = Date.now();
    const r = run('npm', ['test'], dir);
    const sum = /(\d+)\s+passed|#\s*pass\s+(\d+)/.exec(r.out);
    step('test', r.status === 0, r.status === 0 ? `npm test passed${sum ? ` (${sum[1] || sum[2]})` : ''}, ${((Date.now() - t0) / 1000).toFixed(1)} s` : `npm test failed (exit ${r.status})`);
    if (r.status !== 0) findings.push({level: 'STOP', code: 'TEST', title: 'tests fail on this computer', detail: tail(r.out + '\n' + r.err, 20)});
  } else step('test', null, 'no test script (add one: npm test)');

  // 4 npm audit (needs the network; reads the lock file)
  if (lock) {
    const r = run('npm', ['audit', '--json'], dir);
    let v = null;
    try { v = JSON.parse(r.out).metadata?.vulnerabilities; } catch {}
    if (!v) step('audit', null, 'npm audit could not run (offline?)');
    else {
      const bad = (v.critical || 0) + (v.high || 0);
      step('audit', bad === 0, `critical ${v.critical || 0}, high ${v.high || 0}, moderate ${v.moderate || 0}, low ${v.low || 0}`);
      if (bad) {
        findings.push({level: 'LOOK', code: 'AUDIT', title: `${bad} high or critical advisories in packages`, detail: 'npm audit fix updates within the allowed versions.'});
        fixes.push({id: 'audit-fix', title: 'npm audit fix (packages within their allowed versions)', commands: [['npm', 'audit', 'fix', '--ignore-scripts']], branch: 'care/audit-fix'});
      }
    }
  } else step('audit', null, 'no package-lock.json to audit');

  // 5 the kit's own check: live keys, .env in git, open rules ...
  const c = check(dir);
  const stops = c.findings.filter((x) => x.level === 'STOP'), looks = c.findings.filter((x) => x.level === 'LOOK');
  step('check', stops.length === 0, `${stops.length} STOP, ${looks.length} LOOK`);
  for (const x of stops) findings.push({level: 'STOP', code: x.code, title: x.msg || x.code, detail: x.file});
  if (c.findings.some((x) => x.code === 'ENV_NOT_IGNORED' || x.code === 'NO_GITIGNORE')) fixes.push({id: 'gitignore', title: 'keep .env and local data out of git (.gitignore)', write: {'.gitignore': ['.env', '.env.*', '!.env.example', 'node_modules/', 'data/', '.connect-ai-dev/']}, branch: 'care/gitignore'});

  // 6 GitHub: failed Actions runs and open issues (read only): through gh, or through your browser (ELDO or Ego Lite)
  let runs = [], issues = [];
  let src = null;
  const fromWeb = async (why) => {
    let w = null;
    if (web) { try { w = await web(); } catch (e) { step('github', null, `${why}; the browser read did not work: ${String(e.message).split('\n')[0]}`); return null; } }
    else {
      const saved = path.join(dir, '.connect-ai-dev', 'github-web.json');
      if (fs.existsSync(saved)) { const j = JSON.parse(fs.readFileSync(saved, 'utf8')); const same = !j.repo || !remote || new RegExp('github\\.com[/:]' + j.repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^•••\//, '[^/]+/') + '(\\.git)?/?$', 'i').test(remote);
        if (same && now - Date.parse(j.at) < 24 * 3600e3) { const {forCare} = await import('./ghweb.mjs'); w = forCare(j); } }
      if (!w) { step('github', null, `${why} (github web reads it in your browser; care --via ego)`); return null; }
    }
    return w;
  };
  if (!gh) step('github', null, 'skipped (--no-gh)');
  else if (!remote) step('github', null, 'no GitHub remote yet');
  else {
    const r = preferWeb ? {missing: true} : run('gh', ['run', 'list', '--limit', '20', '--json', 'databaseId,conclusion,status,workflowName,headBranch,createdAt,url,event'], dir);
    let w = null;
    if (r.missing || r.status !== 0) w = await fromWeb(preferWeb ? 'read in the browser' : r.missing ? 'gh is not installed' : 'gh could not read Actions (not signed in)');
    if (w && w.unavailable && w.unavailable.length) { step('github', null, `the browser could not read ${w.unavailable.join(' and ')} (signed out, no access, or GitHub changed the page): not checked`); w = null; }
    if (w) { src = `${w.browser || 'your browser'}, read ${w.read ? new Date(w.read).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'}) : 'now'}`; r.status = 0; r.out = JSON.stringify(w.runs); r.missing = false; r.web = w; }
    if (r.missing || r.status !== 0) { /* reported above */ }
    else {
      runs = JSON.parse(r.out || '[]').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const failed = runs.filter((x) => x.conclusion === 'failure');
      // the newest run of each workflow decides whether it is broken now
      const latest = new Map(); for (const x of runs) if (!latest.has(x.workflowName)) latest.set(x.workflowName, x);
      const broken = [...latest.values()].filter((x) => x.conclusion === 'failure');
      if (r.web) issues = r.web.issues || [];
      else { const i = run('gh', ['issue', 'list', '--state', 'open', '--limit', '30', '--json', 'number,title,labels,createdAt,url'], dir); issues = i.status === 0 ? JSON.parse(i.out || '[]') : []; }
      step('github', broken.length === 0, `${runs.length} recent runs, ${failed.length} failed, broken now: ${broken.map((x) => x.workflowName).join(', ') || 'none'}; ${issues.length} open issue(s)${src ? ` (${src})` : ''}`);
      const dep = r.web?.dependabot;
      if (dep && dep.enabled === false) findings.push({level: 'LOOK', code: 'DEPENDABOT_OFF', title: 'Dependabot alerts are off on GitHub', detail: 'Settings > Advanced Security > Dependabot alerts: Enable (one click, yours)'});
      if (dep && dep.open) findings.push({level: 'LOOK', code: 'DEPENDABOT', title: `${dep.open} open Dependabot alert(s)`, detail: (dep.alerts || []).slice(0, 5).map((x) => `${x.severity || '?'}  ${x.title}  ${x.url}`).join('\n')});
      for (const b of broken) {
        const lg = r.web ? {out: ''} : run('gh', ['run', 'view', String(b.databaseId), '--log-failed'], dir);
        const lines = lg.out.split('\n').filter((l) => /error|fail|✖|not ok|Error:/i.test(l)).slice(-8).map((l) => l.replace(/^.*?\t.*?\t/, '').slice(0, 160));
        findings.push({level: 'STOP', code: 'ACTIONS', title: `${b.workflowName} is failing on ${b.headBranch} (${day(b.createdAt)})`, detail: lines.join('\n') || b.url, url: b.url});
        // the whole failed log (keys hidden) for whoever fixes it: your agent reads it on the fix branch
        let log = null;
        if (lg.out.trim() && /^\d+$/.test(String(b.databaseId))) {
          log = path.join('.connect-ai-dev', 'care', `ci-${b.databaseId}.log`);
          fs.mkdirSync(careDir(dir), {recursive: true});
          fs.writeFileSync(path.join(dir, log), scrub(lg.out.split('\n').slice(-400).map((l) => l.replace(/^.*?\t.*?\t/, '')).join('\n')) + '\n');
        }
        fixes.push({id: 'ci', kind: 'ci', title: `fix CI: ${b.workflowName} failing on ${b.headBranch}`, run: b.databaseId, url: b.url, log, branch: `care/ci-${slugOf(b.workflowName)}`, summary: lines.join('\n')});
      }
      // Dependabot: its config in the repository, and its open pull requests with their checks
      if (!fs.existsSync(path.join(dir, '.github', 'dependabot.yml'))) {
        findings.push({level: 'LOOK', code: 'NO_DEPENDABOT', title: 'no .github/dependabot.yml: package and Actions updates are not proposed', detail: 'care fix adds it (weekly npm and GitHub Actions updates)'});
        fixes.push({id: 'dependabot', title: 'add Dependabot (weekly npm and GitHub Actions updates)', write: {'.github/dependabot.yml': DEPENDABOT()}, branch: 'care/dependabot'});
      }
      if (!r.web) {
        const d = run('gh', ['pr', 'list', '--author', 'app/dependabot', '--state', 'open', '--limit', '20', '--json', 'number,title,url,statusCheckRollup'], dir);
        let prs = []; try { prs = d.status === 0 ? JSON.parse(d.out || '[]') : []; } catch {}
        for (const pr of prs) {
          const checks = (pr.statusCheckRollup || []).map((c) => c.conclusion || c.state || c.status);
          const state = !checks.length ? 'no checks' : checks.some((c) => /FAIL|ERROR|CANCEL/i.test(c)) ? 'checks fail' : checks.every((c) => /SUCCESS|NEUTRAL|SKIPPED/i.test(c)) ? 'checks pass' : 'checks running';
          findings.push({level: 'INFO', code: 'DEPENDABOT_PR', title: `Dependabot #${pr.number} ${pr.title} (${state})`, detail: state === 'checks pass' ? `plan the merge: github pr-merge ${pr.number}` : pr.url});
        }
      }
      for (const is of issues.filter((x) => !(x.labels || []).some((l) => l.name === 'weekly-check'))) findings.push({level: 'INFO', code: 'ISSUE', title: `#${is.number} ${is.title}`, detail: is.url});
    }
  }

  // 7 the deployed service answers?
  const dep = path.join(dir, '.connect-ai-dev', 'deploy.json');
  const url = fs.existsSync(dep) ? JSON.parse(fs.readFileSync(dep, 'utf8')).url : null;
  if (!url) step('health', null, 'no deployed URL recorded (care url https://...)');
  else {
    const t0 = Date.now();
    try {
      const r = await f(url.replace(/\/$/, '') + '/health', {signal: AbortSignal.timeout(10000), redirect: 'manual'});
      const ms = Date.now() - t0;
      step('health', r.status === 200, `${url}/health ${r.status} in ${ms} ms`);
      if (r.status !== 200) findings.push({level: 'STOP', code: 'HEALTH', title: `the deployed service answers ${r.status}`, detail: url});
    } catch (e) { step('health', false, `${url}/health did not answer (${e.name === 'TimeoutError' ? '10 s timeout' : e.message})`); findings.push({level: 'STOP', code: 'HEALTH', title: 'the deployed service does not answer', detail: url}); }
  }

  // logs and test output can carry keys or your folder names: scrub before the report is saved or printed
  for (const x of [...steps, ...findings]) { if (x.detail) x.detail = scrub(x.detail); if (x.title) x.title = scrub(x.title); }
  const report = {at: new Date(now).toISOString(), branch, steps, findings, fixes, stop: findings.filter((x) => x.level === 'STOP').length};
  fs.mkdirSync(careDir(dir), {recursive: true});
  fs.writeFileSync(path.join(careDir(dir), 'latest.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(careDir(dir), `${day(now)}.md`), toMarkdown(report));
  report.file = path.join('.connect-ai-dev', 'care', `${day(now)}.md`);
  return report;
}

export function toMarkdown(r) {
  const L = [`# Weekly check ${day(r.at)}`, '', `${r.stop ? `**${r.stop} thing(s) to fix**` : 'All clear'}${r.branch ? ` on ${r.branch}` : ''}.`, '', '| step | | |', '|---|---|---|'];
  for (const s of r.steps) L.push(`| ${s.name} | ${s.ok === true ? 'ok' : s.ok === false ? 'FAIL' : '-'} | ${String(s.detail).replace(/\|/g, '/')} |`);
  if (r.findings.length) { L.push('', '## Found'); for (const x of r.findings) { L.push(`- **${x.level}** ${x.title}`); if (x.detail) L.push('  ```', ...String(x.detail).split('\n').map((l) => '  ' + l), '  ```'); } }
  if (r.fixes.length) { L.push('', '## Fixes (each on its own branch, as a draft PR you merge)'); r.fixes.forEach((x, i) => L.push(`${i + 1}. ${x.title}: \`care fix ${i + 1}\`${x.kind === 'ci' ? ` (opens the branch; fix the code with the log${x.log ? ' in ' + x.log : ''}, commit, then \`care pr\`)` : ''}`)); }
  return L.join('\n') + '\n';
}

export function printCare(r, out = console.log) {
  out('');
  if (!r.findings.length) out(`  ${gold('All clear.')} ${dimmed('report: ' + r.file)}`);
  else {
    for (const x of r.findings) { out(`  ${x.level === 'STOP' ? red('STOP') : x.level === 'LOOK' ? soft('LOOK') : dimmed('INFO')}  ${white(x.title)}`); if (x.level !== 'INFO' && x.detail) for (const l of String(x.detail).split('\n').slice(0, 6)) out(dimmed('        ' + l)); }
    out(dimmed(`\n  report: ${r.file}`));
  }
  if (r.fixes.length) {
    out('');
    r.fixes.forEach((x, i) => { out(`  fix ${i + 1}  ${x.title}   ${gold(`care fix ${i + 1}`)}`); if (x.kind === 'ci') out(dimmed(`         opens a branch; your agent fixes the code${x.log ? ' from ' + x.log : ''}, commits, then care pr`)); });
    out(dimmed('  A fix goes on a new branch with its tests run, then one plan: push + draft PR. You merge.'));
  }
}

// make fix n on a new branch, test it, commit, and plan push + draft PR
export function fix(dir, n, {run = realRun, now = Date.now(), log = () => {}} = {}) {
  dir = path.resolve(dir);
  const f = path.join(careDir(dir), 'latest.json');
  if (!fs.existsSync(f)) throw new Error('Run care first.');
  const r = JSON.parse(fs.readFileSync(f, 'utf8'));
  const x = r.fixes[Number(n) - 1];
  if (!x) throw new Error(`No fix ${n}. care lists ${r.fixes.length} fix(es).`);
  // untracked files (a .env among them) stay out of the fix; changed tracked files must be committed first
  if (run('git', ['status', '--porcelain', '--untracked-files=no'], dir).out.trim()) throw new Error('Commit or stash your changes first: a fix starts from a clean tree.');
  const base = run('git', ['branch', '--show-current'], dir).out.trim() || 'main';
  const b = `${x.branch}-${day(now)}`;
  if (run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`], dir).status === 0) throw new Error(`Branch ${b} already exists.`);
  const sw = run('git', ['switch', '-q', '-c', b], dir);
  if (sw.status !== 0) throw new Error('git switch failed: ' + tail(sw.err, 2));
  // a failing CI run: the branch is for the code fix your agent makes from the saved log; care pr plans it after the tests pass
  if (x.kind === 'ci') {
    const all = fs.existsSync(branchesFile(dir)) ? JSON.parse(fs.readFileSync(branchesFile(dir), 'utf8')) : {};
    all[b] = {base, title: x.title, url: x.url, log: x.log, summary: x.summary, at: new Date(now).toISOString()};
    fs.writeFileSync(branchesFile(dir), JSON.stringify(all, null, 2));
    log(`  branch ${b} is ready for the fix`);
    return {branch: b, plans: [], ci: {log: x.log, url: x.url, summary: x.summary}, next: 'fix the code on this branch (read the log), commit, then: care pr'};
  }
  const back = () => { run('git', ['checkout', '-q', '--', '.'], dir); for (const file of Object.keys(x.write || {})) if (run('git', ['ls-files', '--error-unmatch', file], dir).status !== 0) fs.rmSync(path.join(dir, file), {force: true}); run('git', ['switch', '-q', base], dir); run('git', ['branch', '-q', '-D', b], dir); };
  try {
    for (const c of x.commands || []) { log(`  > ${c.join(' ')}`); const o = run(c[0], c.slice(1), dir); if (o.status !== 0 && !(c[1] === 'audit' && o.status === 1)) throw new Error(`${c.join(' ')} failed: ${tail(o.err, 3)}`); }
    for (const [file, lines] of Object.entries(x.write || {})) { const p = path.join(dir, file); const cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''; const have = new Set(cur.split(/\r?\n/).map((l) => l.trim())); const add = lines.filter((l) => !have.has(l)); if (add.length) fs.writeFileSync(p, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n'); }
    const changed = run('git', ['status', '--porcelain', '--untracked-files=no'], dir).out.trim() || Object.keys(x.write || {}).some((file) => run('git', ['ls-files', '--error-unmatch', file], dir).status !== 0);
    if (!changed) throw new Error('The fix changed nothing. No branch kept.');
    const pkg = fs.existsSync(path.join(dir, 'package.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) : {};
    let tested = 'no test script';
    if (pkg.scripts?.test) { const t = run('npm', ['test'], dir); if (t.status !== 0) throw new Error('Tests fail with the fix, so it is not proposed:\n' + tail(t.out + t.err, 12)); tested = 'npm test passed'; }
    // only what the fix touched: tracked changes and the files it wrote. Never git add -A (a .env could be lying there)
    run('git', ['add', '-u'], dir);
    for (const file of Object.keys(x.write || {})) run('git', ['add', '--', file], dir);
    const cm = run('git', ['commit', '-q', '-m', x.title], dir);
    if (cm.status !== 0) throw new Error('git commit failed: ' + tail(cm.err, 3));
    log(`  committed on ${b} (${tested})`);
  } catch (e) { back(); throw e; }
  const remote = run('git', ['remote', 'get-url', 'origin'], dir).out.trim();
  if (!remote) return {branch: b, plans: []};
  const out = checkOutgoing(dir, `refs/heads/${base}..refs/heads/${b}`);
  if (out.length) throw new Error(`Not planned: the fix commit contains ${out.map((o) => o.code).join(', ')}.`);
  const body = `${x.title}\n\nFound by the weekly check (care) on ${day(r.at)}. Tests ran on the branch before this PR.\nMerge only if CI passes and the change looks right.`;
  const plan = makePlan(dir, {kind: 'pr', title: `fix: ${x.title}`, where: `${remote}  ${b} -> ${base}`, lines: [`push the new branch ${b} (one commit)`, `then a DRAFT pull request into ${base}; nothing is merged`],
    files: {body}, commands: [['git', 'push', '-u', 'origin', `refs/heads/${b}:refs/heads/${b}`], ['gh', 'pr', 'create', '--draft', '--base', base, '--head', b, '--title', `fix: ${x.title}`, '--body-file', {file: 'body'}]]});
  return {branch: b, plans: [plan]};
}

// after the CI fix is committed on its care/ci-* branch: the tests again, the outgoing check, then ONE plan: push + draft PR
export function pr(dir, {run = realRun, log = () => {}} = {}) {
  dir = path.resolve(dir);
  const b = run('git', ['branch', '--show-current'], dir).out.trim();
  const all = fs.existsSync(branchesFile(dir)) ? JSON.parse(fs.readFileSync(branchesFile(dir), 'utf8')) : {};
  const x = all[b];
  if (!x) throw new Error(`This branch (${b || 'none'}) was not opened by care fix. care pr works on a care/ci-* branch.`);
  if (run('git', ['status', '--porcelain', '--untracked-files=no'], dir).out.trim()) throw new Error('Commit the fix first (git add <files> && git commit), then care pr.');
  const ahead = Number(run('git', ['rev-list', '--count', `refs/heads/${x.base}..refs/heads/${b}`], dir).out.trim() || 0);
  if (!ahead) throw new Error(`No commit on ${b} yet: fix the code, commit, then care pr.`);
  const pkg = fs.existsSync(path.join(dir, 'package.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) : {};
  let tested = 'no test script';
  if (pkg.scripts?.test) { const t = run('npm', ['test'], dir); if (t.status !== 0) throw new Error('Tests still fail on this branch, so no PR is planned:\n' + scrub(tail(t.out + t.err, 12))); tested = 'npm test passed here'; }
  log(`  ${tested}`);
  const remote = run('git', ['remote', 'get-url', 'origin'], dir).out.trim();
  if (!remote) return {branch: b, plans: []};
  const out = checkOutgoing(dir, `refs/heads/${x.base}..refs/heads/${b}`);
  if (out.length) throw new Error(`Not planned: the fix contains ${out.map((o) => o.code).join(', ')}.`);
  const commits = run('git', ['log', '--format=- %s', `refs/heads/${x.base}..refs/heads/${b}`], dir).out.trim();
  const body = scrub(`${x.title}\n\nThe failing run: ${x.url || '(see Actions)'}\n${x.summary ? '\nWhat failed:\n```\n' + x.summary + '\n```\n' : ''}\nCommits:\n${commits}\n\n${tested}. Merge only if CI passes on this PR and the change looks right.`);
  const plan = makePlan(dir, {kind: 'pr', title: x.title, where: `${remote}  ${b} -> ${x.base}`, lines: [`push ${b} (${ahead} commit${ahead === 1 ? '' : 's'})`, `then a DRAFT pull request into ${x.base}; nothing is merged`],
    files: {body}, commands: [['git', 'push', '-u', 'origin', `refs/heads/${b}:refs/heads/${b}`], ['gh', 'pr', 'create', '--draft', '--base', x.base, '--head', b, '--title', x.title, '--body-file', {file: 'body'}]]});
  return {branch: b, plans: [plan]};
}
