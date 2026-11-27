// `github create <name> --private|--public`: get a project ready for GitHub, then ONE plan for the gate:
// make the repository and push main. Before anything is committed, the project is checked; a .env never goes in.
//   prepare (runs now, on this computer only): git init, README, .gitignore, CI, Dependabot, the weekly check, a commit
//   plan (runs on approve): gh repo create <name> --private|--public --source . --remote origin, then git push
// `github protect`: a plan that protects main (pull requests only, CI must pass, no force push, no deleting).
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {KIT} from './name.mjs';
import {makePlan} from './gate.mjs';
import {check, checkOutgoing} from './check.mjs';
import {status} from './github.mjs';

const REPO_T = path.join(KIT, 'templates', 'repo');
const git = (dir, ...a) => spawnSync('git', a, {cwd: dir, encoding: 'utf8'});
// lines every repository made here keeps in .gitignore: secrets and local data never go up
export const IGNORE = ['.env', '.env.*', '!.env.example', 'node_modules/', 'data/', '*.sqlite', '.connect-ai-dev/', '.DS_Store'];
const isEnvFile = (rel) => /(^|\/)\.env(\.|$)/.test(rel) && !/\.example$|\.sample$|\.template$/.test(rel);

export function repoFiles({codeql = false} = {}) {
  const f = {'.github/workflows/ci.yml': 'github/workflows/ci.yml', '.github/workflows/weekly-check.yml': 'github/workflows/weekly-check.yml', '.github/dependabot.yml': 'github/dependabot.yml'};
  if (codeql) f['.github/workflows/codeql.yml'] = 'github/workflows/codeql.yml';
  return f;
}

export function prepareRepo(dir, {codeql = false, name} = {}) {
  dir = path.resolve(dir);
  const wrote = [];
  let fresh = false;
  if (git(dir, 'rev-parse', '--is-inside-work-tree').stdout.trim() !== 'true') { const r = git(dir, 'init', '-q', '-b', 'main'); if (r.status !== 0) throw new Error('git init failed: ' + r.stderr.trim()); wrote.push('git init (branch main)'); fresh = true; }
  else if (path.resolve(git(dir, 'rev-parse', '--show-toplevel').stdout.trim()) !== fs.realpathSync(dir)) throw new Error('This folder is inside another git repository. Run github create in the repository\'s top folder, or in a folder of its own.');
  // .gitignore: add what is missing, keep what is there
  const gi = path.join(dir, '.gitignore');
  const cur = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
  const have = new Set(cur.split(/\r?\n/).map((l) => l.trim()));
  const add = IGNORE.filter((l) => !have.has(l) && !(l === 'node_modules/' && have.has('node_modules')));
  if (add.length) { fs.writeFileSync(gi, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n'); wrote.push(`.gitignore (+ ${add.join(' ')})`); }
  if (!fs.existsSync(path.join(dir, 'README.md'))) { fs.writeFileSync(path.join(dir, 'README.md'), `# ${name || path.basename(dir)}\n\nWhat it does, in one line.\n\n\`\`\`bash\nnpm start\nnpm test\n\`\`\`\n`); wrote.push('README.md'); }
  const ours = [];
  for (const [to, from] of Object.entries(repoFiles({codeql}))) {
    const p = path.join(dir, to);
    ours.push(to);
    if (fs.existsSync(p)) continue;
    fs.mkdirSync(path.dirname(p), {recursive: true});
    fs.copyFileSync(path.join(REPO_T, from), p);
    wrote.push(to);
  }
  // nothing is committed while check has a STOP (a live key, an open database, a secret in the code ...)
  const c = check(dir);
  if (c.stop) throw Object.assign(new Error(`Not committed: check found ${c.stop} thing${c.stop === 1 ? '' : 's'} to fix first (run: check).`), {check: c});
  const hasCommit = git(dir, 'rev-parse', '--verify', '--quiet', 'HEAD').status === 0;
  // first commit: the whole project. Later: only the files written here; your other changes stay yours to commit
  const paths = hasCommit ? [...ours.filter((p) => fs.existsSync(path.join(dir, p))), '.gitignore', ...(wrote.includes('README.md') ? ['README.md'] : [])] : ['-A'];
  const r = git(dir, 'add', ...(paths[0] === '-A' ? ['-A'] : ['--', ...paths]));
  if (r.status !== 0) throw new Error('git add failed: ' + r.stderr.trim());
  const staged = hasCommit ? git(dir, 'diff', '--cached', '--name-only', '-z', '--', ...paths).stdout.split('\0').filter(Boolean) : git(dir, 'diff', '--cached', '--name-only', '-z').stdout.split('\0').filter(Boolean);
  const env = staged.filter(isEnvFile);
  if (env.length) { git(dir, 'reset', '-q', '--', ...env); throw new Error(`Not committed: ${env.join(', ')} was about to go in. It is out again; check .gitignore.`); }
  let commit = null;
  if (staged.length) {
    const msg = hasCommit ? 'Add CI, Dependabot and the weekly check' : 'First commit';
    // later commits take only the kit's own files (--only), so anything you had staged stays staged and yours
    const cm = hasCommit ? git(dir, 'commit', '-q', '-m', msg, '--only', '--', ...staged) : git(dir, 'commit', '-q', '-m', msg);
    if (cm.status !== 0) {
      git(dir, 'reset', '-q', '--', ...staged);
      if (/user\.(name|email)|identity/i.test(cm.stderr)) throw new Error('git needs your name and e-mail once (they go on your commits):\n  git config --global user.name "Your Name"\n  git config --global user.email "you@example.com"');
      throw new Error('git commit failed: ' + cm.stderr.trim());
    }
    commit = `${git(dir, 'rev-parse', '--short=12', 'HEAD').stdout.trim()} ${msg} (${staged.length} file${staged.length === 1 ? '' : 's'})`;
  }
  return {dir, wrote, commit, fresh};
}

export function planCreate(dir, name, {pub = false, description = ''} = {}) {
  dir = path.resolve(dir);
  const s = status(dir);
  if (!s.gh) throw new Error('GitHub CLI (gh) is not installed: https://cli.github.com  (then you run: gh auth login)');
  if (!s.login) throw new Error('gh is not logged in. You run: gh auth login   (the login stays yours; the kit never types it)');
  if (s.remote) throw new Error(`This folder already has origin: ${s.remote}. To push to it: github push`);
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(name || '')) throw new Error('Repository name: letters, numbers, - _ . (owner/name also works)');
  const b = s.branch || 'main';
  const out = checkOutgoing(dir, `refs/heads/${b}`);
  if (out.length) throw Object.assign(new Error(`Not planned: the commits that would go out contain ${out.map((x) => x.code + ' ' + x.file).join(', ')}.`), {check: {findings: out}});
  const log = git(dir, 'log', '--oneline', '-n', '5', `refs/heads/${b}`).stdout.split('\n').filter(Boolean);
  const total = Number(git(dir, 'rev-list', '--count', `refs/heads/${b}`).stdout.trim() || 0);
  const files = git(dir, 'ls-files').stdout.split('\n').filter(Boolean);
  const extras = ['.github/workflows/ci.yml', '.github/workflows/weekly-check.yml', '.github/dependabot.yml', '.github/workflows/codeql.yml'].filter((f) => files.includes(f)).map((f) => path.basename(f, '.yml'));
  const lines = [
    pub ? 'PUBLIC: anyone can see the code and its whole history.' : 'private: only you, and people you add, can see it.',
    `then pushes ${b}: ${total} commit${total === 1 ? '' : 's'}, ${files.length} files`,
    ...log.map((l) => '  ' + l),
    `in it: ${extras.join(', ') || 'no workflows'}. .env stays on this computer (.gitignore)`,
  ];
  if (s.changed) lines.push(`${s.changed} changed file(s) are not committed and do not go up.`);
  lines.push('next, if you want: github protect (main only through pull requests)');
  return makePlan(dir, {kind: 'repo', title: `new ${pub ? 'PUBLIC' : 'private'} GitHub repository ${name} + push ${b}`,
    where: `github.com/${name.includes('/') ? name : (s.login || '<you>') + '/' + name}`, lines,
    commands: [['gh', 'repo', 'create', name, pub ? '--public' : '--private', '--source', '.', '--remote', 'origin', ...(description ? ['--description', description] : [])], ['git', 'push', '-u', 'origin', `refs/heads/${b}:refs/heads/${b}`]]});
}

// owner/name from a GitHub remote URL
export function slug(remote) { const m = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(String(remote || '')); return m ? `${m[1]}/${m[2]}` : null; }

export function planProtect(dir, {branch = 'main'} = {}) {
  dir = path.resolve(dir);
  const s = status(dir);
  if (!s.remote) throw new Error('No GitHub remote yet. First: github create <name> --private');
  const repo = slug(s.remote);
  if (!repo) throw new Error(`origin is not a GitHub repository: ${s.remote}`);
  if (!/^[\w./-]+$/.test(branch)) throw new Error('branch name');
  const ci = fs.existsSync(path.join(dir, '.github', 'workflows', 'ci.yml'));
  const rules = {required_status_checks: ci ? {strict: true, contexts: ['ci-ok']} : null, enforce_admins: false, required_pull_request_reviews: {required_approving_review_count: 0}, restrictions: null, allow_force_pushes: false, allow_deletions: false};
  return makePlan(dir, {kind: 'protect', title: `protect ${branch}`, where: `github.com/${repo}`, needsCheck: false,
    lines: ['changes go in through pull requests (you can merge your own)', ci ? 'CI (ci-ok) must pass before a merge' : 'no CI workflow found, so no required check', 'no force push, no deleting the branch', 'GitHub decides by plan: a private repository on a free personal account may answer 403 (needs Pro). Then nothing changes.'],
    files: {rules: JSON.stringify(rules, null, 2)},
    commands: [['gh', 'api', '-X', 'PUT', `repos/${repo}/branches/${branch}/protection`, '--input', {file: 'rules'}]]});
}
