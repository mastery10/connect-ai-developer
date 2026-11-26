// GitHub through git and the GitHub CLI (gh). Reading runs right away; every write is a plan for the gate.
// New repositories are private unless you ask for public. Nothing here adds an "AI co-author" or tool line to your
// commits, PRs or releases; the text is yours.
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {makePlan} from './gate.mjs';
import {checkOutgoing} from './check.mjs';
import {hideName, showAll} from './privacy.mjs';

const run = (cmd, args, cwd) => { const r = spawnSync(cmd, args, {cwd, encoding: 'utf8'}); return {ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), missing: r.error && r.error.code === 'ENOENT'}; };

export function status(dir) {
  const gh = run('gh', ['--version'], dir);
  const user = gh.missing ? null : run('gh', ['api', 'user', '--jq', '.login'], dir);
  const repo = run('git', ['rev-parse', '--is-inside-work-tree'], dir).out === 'true';
  const s = {gh: !gh.missing, login: user && user.ok ? user.out : null, repo};
  hideName(s.login);
  if (repo) {
    s.branch = run('git', ['branch', '--show-current'], dir).out;
    s.head = run('git', ['log', '-1', '--format=%h %s'], dir).out;
    s.remote = run('git', ['remote', 'get-url', 'origin'], dir).out || null;
    s.changed = run('git', ['status', '--porcelain'], dir).out.split('\n').filter(Boolean).length;
    const ab = s.remote ? run('git', ['rev-list', '--left-right', '--count', `@{u}...HEAD`], dir) : null;
    if (ab && ab.ok) { const [behind, ahead] = ab.out.split(/\s+/).map(Number); s.ahead = ahead; s.behind = behind; }
    if (s.gh && s.login && s.remote) {
      const prs = run('gh', ['pr', 'list', '--limit', '5', '--json', 'number,title,headRefName,isDraft'], dir);
      s.prs = prs.ok ? JSON.parse(prs.out || '[]') : [];
    }
  }
  return s;
}

export function printStatus(s, out = console.log) {
  out(`  gh       ${s.gh ? (s.login ? 'signed in' + (showAll() ? ' as ' + s.login : ' (account name hidden; --show to see it)') : 'installed, not logged in (you run: gh auth login)') : 'not installed (https://cli.github.com)'}`);
  if (!s.repo) { out('  git      this folder is not a git repository yet (git init, then commit)'); return; }
  out(`  branch   ${s.branch || '(detached)'}   ${s.head}`);
  out(`  remote   ${s.remote || 'none yet'}${s.ahead !== undefined ? `   ${s.ahead} to push, ${s.behind} behind` : ''}`);
  out(`  changed  ${s.changed} file${s.changed === 1 ? '' : 's'} not committed`);
  for (const p of s.prs || []) out(`  PR #${p.number} ${p.isDraft ? '(draft) ' : ''}${p.title}  [${p.headRefName}]`);
}

const need = (s, what) => { if (!s.repo) throw new Error('Not a git repository. git init and commit first.'); if (what !== 'local' && !s.gh) throw new Error('GitHub CLI (gh) is not installed: https://cli.github.com'); if (what === 'remote' && !s.remote) throw new Error('No remote "origin" yet. Plan one with: github repo-create <name>'); };

export function planRepoCreate(dir, name, {pub = false, description = ''} = {}) {
  const s = status(dir); need(s, 'gh');
  if (s.remote) throw new Error(`This folder already has origin: ${s.remote}`);
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(name || '')) throw new Error('Repository name: letters, numbers, - _ . (owner/name also works)');
  return makePlan(dir, {kind: 'repo', title: `new ${pub ? 'PUBLIC' : 'private'} GitHub repository ${name}`, where: `github.com/${name.includes('/') ? name : (s.login || '<you>') + '/' + name}`,
    lines: [pub ? 'PUBLIC: anyone can see the code and its whole history.' : 'private: only you (and people you add) can see it.', 'Nothing is pushed by this step. Push is its own plan.'],
    commands: [['gh', 'repo', 'create', name, pub ? '--public' : '--private', '--source', '.', '--remote', 'origin', ...(description ? ['--description', description] : [])]]});
}

export function planPush(dir, {branch} = {}) {
  const s = status(dir); need(s, 'remote');
  const b = branch || s.branch;
  if (!b) throw new Error('No branch checked out.');
  // a real local branch name only: nothing that git could read as an option or a refspec
  if (b.startsWith('-') || /[:+\s~^?*[\\]/.test(b) || run('git', ['check-ref-format', '--branch', b], dir).out !== b || !run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`], dir).ok) throw new Error(`"${b}" is not a local branch here.`);
  const sha = run('git', ['rev-parse', `refs/heads/${b}`], dir).out;
  const hasRemote = run('git', ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${b}`], dir).ok;
  const range = hasRemote ? `refs/remotes/origin/${b}..refs/heads/${b}` : `refs/heads/${b}`;
  const out = checkOutgoing(dir, range);
  if (out.length) throw Object.assign(new Error(`Not planned: the commits that would go out contain ${out.map((x) => x.code + ' ' + x.file).join(', ')}. Removing the file in a new commit is not enough; the history still has it.`), {check: {findings: out}});
  const log = run('git', ['log', '--oneline', '-n', '10', range], dir).out.split('\n').filter(Boolean);
  const lines = [`branch ${b} at ${sha.slice(0, 12)}${hasRemote ? '' : ' (new on GitHub: its whole history goes)'}`, `${log.length ? log.length + (log.length === 10 ? '+' : '') : 'no new'} commit${log.length === 1 ? '' : 's'}:`, ...log.map((l) => '  ' + l)];
  if (s.changed) lines.push(`${s.changed} changed file(s) are NOT committed and will not be pushed.`);
  if (['main', 'master'].includes(b)) lines.push(`straight to ${b}. If a push to ${b} deploys your site, that happens too.`);
  return makePlan(dir, {kind: 'push', title: `push ${b} to origin`, where: s.remote, lines, commands: [['git', 'push', '-u', 'origin', `refs/heads/${b}:refs/heads/${b}`]]});
}

export function planPr(dir, {title, body = '', base = 'main', draft = true} = {}) {
  const s = status(dir); need(s, 'remote');
  if (!title) throw new Error('PR title: --title "..."');
  return makePlan(dir, {kind: 'pr', title: `${draft ? 'draft ' : ''}pull request "${title}"`, where: `${s.remote}  ${s.branch} -> ${base}`, lines: body ? ['body:', ...body.split('\n').slice(0, 12).map((l) => '  ' + l)] : ['(no body)'],
    files: {body: body || ' '}, commands: [['gh', 'pr', 'create', '--title', title, '--body-file', {file: 'body'}, '--base', base, '--head', s.branch, ...(draft ? ['--draft'] : [])]]});
}

export function planIssue(dir, {title, body = '', labels = []} = {}) {
  const s = status(dir); need(s, 'remote');
  if (!title) throw new Error('Issue title: --title "..."');
  return makePlan(dir, {kind: 'issue', title: `issue "${title}"`, where: s.remote, needsCheck: false, lines: body ? body.split('\n').slice(0, 12) : [], files: {body: body || ' '},
    commands: [['gh', 'issue', 'create', '--title', title, '--body-file', {file: 'body'}, ...labels.flatMap((l) => ['--label', l])]]});
}

export function planRelease(dir, {tag, notes = '', title} = {}) {
  const s = status(dir); need(s, 'remote');
  if (!/^v?\d+\.\d+\.\d+([-.][\w.]+)?$/.test(tag || '')) throw new Error('Release tag like v0.1.0: --tag v0.1.0');
  const head = run('git', ['rev-parse', 'HEAD'], dir).out;
  if (s.ahead) throw new Error(`${s.ahead} commit(s) are not pushed yet. Push first, so the release points at what is on GitHub.`);
  return makePlan(dir, {kind: 'release', title: `release ${tag}`, where: s.remote, lines: [`tag ${tag} on ${head.slice(0, 12)}`, 'published (not a draft), visible to everyone who can see the repo', ...(notes ? ['notes:', ...notes.split('\n').slice(0, 12).map((l) => '  ' + l)] : ['notes: generated by GitHub from merged PRs'])],
    files: notes ? {notes} : {}, commands: [['gh', 'release', 'create', tag, '--target', head, '--title', title || tag, ...(notes ? ['--notes-file', {file: 'notes'}] : ['--generate-notes'])]]});
}

export function planMerge(dir, number, {method = 'squash'} = {}) {
  const s = status(dir); need(s, 'remote');
  if (!['squash', 'merge', 'rebase'].includes(method)) throw new Error('--method squash, merge or rebase');
  if (!/^\d+$/.test(String(number))) throw new Error('PR number: github pr-merge 12');
  const pr = run('gh', ['pr', 'view', String(number), '--json', 'title,headRefOid,baseRefName,mergeable,statusCheckRollup'], dir);
  const info = pr.ok ? JSON.parse(pr.out) : null;
  if (!info || !info.headRefOid) throw new Error(`Could not read PR #${number} (gh pr view). Nothing planned: a merge is only planned for a PR head you can see.`);
  const checks = info ? (info.statusCheckRollup || []).map((c) => c.conclusion || c.state).filter(Boolean) : [];
  return makePlan(dir, {kind: 'merge', title: `merge PR #${number}${info ? ' "' + info.title + '"' : ''}`, where: `${s.remote} into ${info ? info.baseRefName : 'base'}`, needsCheck: false,
    lines: [info ? `head ${info.headRefOid.slice(0, 12)}, mergeable: ${info.mergeable}` : 'PR details could not be read', `checks: ${checks.length ? checks.join(', ') : 'none'}`, `method: ${method}`],
    commands: [['gh', 'pr', 'merge', String(number), `--${method}`, '--match-head-commit', info.headRefOid]]});
}

export const repoName = (dir) => path.basename(path.resolve(dir)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
