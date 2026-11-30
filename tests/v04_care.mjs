// v0.4 care: a failing GitHub Actions run becomes a branch for the fix and, after the tests pass there, ONE plan (push + draft PR).
// Dependabot: a missing config is a fix; its open PRs are listed with their checks. gh is faked; git and npm are real. Offline.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import * as care from '../lib/care.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'caidev-care-'));
const git = (d, ...a) => spawnSync('git', a, {cwd: d, encoding: 'utf8'});
const leak = ['test', 'sk', 'zz' + Math.random().toString(36).slice(2, 10)].join('_');

function project() {
  const d = tmp();
  git(d, 'init', '-q', '-b', 'main'); git(d, 'config', 'user.email', 't@example.com'); git(d, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({name: 'shop', scripts: {test: 'node t.mjs'}}));
  fs.writeFileSync(path.join(d, 't.mjs'), "import fs from 'node:fs'; if (!fs.existsSync('fixed.txt')) { console.error('not ok 1 - price check'); process.exit(1); }\n");
  fs.writeFileSync(path.join(d, '.gitignore'), '.env\n.env.*\n!.env.example\nnode_modules/\ndata/\n.connect-ai-dev/\n');
  git(d, 'add', '.'); git(d, 'commit', '-qm', 'init');
  const bare = path.join(tmp(), 'shop.git'); spawnSync('git', ['init', '-q', '--bare', bare]);
  git(d, 'remote', 'add', 'origin', bare); git(d, 'push', '-q', '-u', 'origin', 'refs/heads/main:refs/heads/main');
  return d;
}
// gh answers from fixtures; everything else is the real program
const runWith = (gh) => (bin, args, cwd) => {
  if (bin === 'gh') { const k = args.slice(0, 2).join(' '); return k in gh ? {status: 0, out: gh[k], err: ''} : {status: 1, out: '', err: 'no fixture'}; }
  const r = spawnSync(bin, args, {cwd, encoding: 'utf8'});
  return {status: r.status, out: r.stdout || '', err: r.stderr || ''};
};
const GH = {
  'run list': JSON.stringify([{databaseId: 77, conclusion: 'failure', status: 'completed', workflowName: 'CI', headBranch: 'main', createdAt: '2026-11-28T01:00:00Z', url: 'https://github.com/someone/shop/actions/runs/77', event: 'push'}]),
  'run view': `test\tRun npm test\tnot ok 1 - price check\ntest\tRun npm test\tError: expected 403, got 200\ntest\tRun npm test\tTOSS_SECRET_KEY=${leak}\n`,
  'issue list': '[]',
  'pr list': JSON.stringify([{number: 9, title: 'Bump undici from 6.1 to 6.2', url: 'https://github.com/someone/shop/pull/9', statusCheckRollup: [{conclusion: 'SUCCESS'}]}, {number: 10, title: 'Bump x', url: 'u', statusCheckRollup: [{conclusion: 'FAILURE'}]}]),
};

test('care: a failing CI run is saved (keys hidden) and offered as a fix; Dependabot config missing and its PRs are listed', async () => {
  const d = project();
  const r = await care.care(d, {pull: false, install: false, run: runWith(GH), fetch: async () => ({status: 200})});
  const ci = r.fixes.find((x) => x.kind === 'ci');
  assert.ok(ci, 'a CI fix'); assert.equal(ci.branch, 'care/ci-ci');
  const log = fs.readFileSync(path.join(d, ci.log), 'utf8');
  assert.match(log, /price check/); assert.ok(!log.includes(leak), 'the key in the CI log is hidden');
  assert.ok(r.findings.some((x) => x.code === 'NO_DEPENDABOT')); assert.ok(r.fixes.some((x) => x.id === 'dependabot'));
  const prs = r.findings.filter((x) => x.code === 'DEPENDABOT_PR');
  assert.equal(prs.length, 2); assert.match(prs[0].title, /checks pass/); assert.match(prs[0].detail, /github pr-merge 9/); assert.match(prs[1].title, /checks fail/);
  assert.match(fs.readFileSync(path.join(d, r.file), 'utf8'), /care pr/);
});

test('care fix (ci) opens the branch only; care pr needs a commit and passing tests, then plans push + draft PR, never a merge', async () => {
  const d = project();
  const r = await care.care(d, {pull: false, install: false, run: runWith(GH), fetch: async () => ({status: 200})});
  const n = r.fixes.findIndex((x) => x.kind === 'ci') + 1;
  const f = care.fix(d, n, {});
  assert.match(f.branch, /^care\/ci-ci-\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(f.plans, []); assert.match(f.next, /care pr/);
  assert.equal(git(d, 'branch', '--show-current').stdout.trim(), f.branch);
  assert.throws(() => care.pr(d, {}), /No commit/);
  // a commit that does not fix it: no plan
  fs.writeFileSync(path.join(d, 'notes.txt'), 'x\n'); git(d, 'add', 'notes.txt'); git(d, 'commit', '-qm', 'try');
  assert.throws(() => care.pr(d, {}), /Tests still fail/);
  // the real fix
  fs.writeFileSync(path.join(d, 'fixed.txt'), 'ok\n'); git(d, 'add', 'fixed.txt'); git(d, 'commit', '-qm', 'fix the price check');
  const p = care.pr(d, {});
  assert.equal(p.plans.length, 1);
  const cmds = p.plans[0].commands;
  assert.deepEqual(cmds[0].slice(0, 3), ['git', 'push', '-u']);
  assert.ok(cmds[1].includes('--draft')); assert.ok(!cmds.flat().some((a) => /merge/.test(String(a))));
  const body = fs.readFileSync(path.join(d, '.connect-ai-dev', 'pending', `${p.plans[0].id}.body`), 'utf8');
  assert.match(body, /actions\/runs\/77/); assert.match(body, /fix the price check/); assert.ok(!body.includes(leak));
  // on a branch care did not open
  git(d, 'switch', '-q', 'main');
  assert.throws(() => care.pr(d, {}), /not opened by care fix/);
});
