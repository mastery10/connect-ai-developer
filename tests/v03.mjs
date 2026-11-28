// v0.3 tests: GitHub through Ego Lite. No network, no account, no browser.
// The page readers run on recorded GitHub pages (tests/fixtures/github, made anonymous). The browser scripts
// themselves run in a fake Ego Lite (fake task space + page over those recordings), so their text is really
// executed: fill, verify, stop before the click, click only on approve. Nothing here talks to GitHub.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(KIT, 'tests', 'fixtures', 'github');
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `caidev3-${n}-`));
let parseHTML = null;
try { ({parseHTML} = await import('linkedom')); } catch {}
const NO_DOM = !fs.existsSync(FIX) ? 'the recorded GitHub pages live in the git repository, not in the npm package' : parseHTML ? false : 'linkedom is a dev dependency (npm install in the kit) - recorded pages are not read without it';
const web = await import('../lib/ghweb.mjs');
const {READERS, readersSource} = await import('../lib/ghweb-read.mjs');
const {approve, realRun, planHash} = await import('../lib/gate.mjs');
const care = await import('../lib/care.mjs');
const {redact, hideName} = await import('../lib/privacy.mjs');

const GITCFG = path.join(tmp('gitcfg'), 'config');
fs.writeFileSync(GITCFG, '[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n');
Object.assign(process.env, {GIT_CONFIG_GLOBAL: GITCFG, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid'});
const git = (cwd, ...a) => spawnSync('git', a, {cwd, encoding: 'utf8'});
const page = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');
const doc = (html) => parseHTML(html).document;

// ---- a fake Ego Lite: taskSpace() -> {page('p1')} over recorded pages; every click is written down
function fakeEgo({routes, clicks = {}, signedOut = false}) {
  const calls = [];
  let cur = null, curUrl = 'about:blank', handed = false;
  const load = (url) => {
    const key = Object.keys(routes).sort((a, b) => b.length - a.length).find((k) => url === k || url.startsWith(k));
    let html = key ? routes[key] : '<html><head><title>Page not found</title></head><body>404</body></html>';
    if (signedOut) html = html.replace(/<meta name="user-login" content="[^"]*">/, '<meta name="user-login" content="">');
    cur = doc(html); curUrl = url;
  };
  const el = (sel) => { try { return cur.querySelector(sel.replace(/^loc=css:/, '')); } catch { return null; } };
  const ev = (fnOrStr, arg) => { const src = typeof fnOrStr === 'string' ? fnOrStr : `(${fnOrStr.toString()})(${JSON.stringify(arg === undefined ? null : arg)})`; return new Function('document', 'location', 'return ' + src)(cur, {href: curUrl}); };
  const p = {
    label: 'p1',
    goto: async (u) => { calls.push(['goto', u]); load(u); },
    reload: async () => load(curUrl), url: async () => curUrl, title: async () => (cur.querySelector('title')?.textContent || ''),
    waitForLoadState: async () => {}, waitForTimeout: async () => {}, waitForSelector: async () => {}, waitForFunction: async () => true,
    waitForURL: async (u) => { calls.push(['waitForURL', u]); if (clicks.__nav) { load(clicks.__nav); } },
    evaluate: async (f, a) => ev(f, a),
    fill: async (sel, v) => { calls.push(['fill', sel, v]); const e = el(sel); if (!e) throw new Error('fill: no ' + sel); e.setAttribute('value', v); e.value = v;
      // like GitHub: typing a free name shows "<name> is available." under the box
      if (sel === '#repository-name-input' && !cur.getElementById('RepoNameInput-is-available')) { const m = cur.createElement('span'); m.id = 'RepoNameInput-is-available'; m.textContent = v + ' is available.'; cur.body.appendChild(m); } },
    press: async (sel, k) => calls.push(['press', sel, k]), focus: async (sel) => calls.push(['focus', sel]),
    click: async (sel, o) => { calls.push(['click', sel, o && o.label]); const h = Object.keys(clicks).find((k) => sel.includes(k)); if (h) clicks[h](cur, load); },
    setInputFiles: async (sel, files) => calls.push(['files', sel, files.length]),
    screenshot: async ({path: f}) => { fs.writeFileSync(f, 'png'); return f; },
  };
  const task = {spaceId: 999, page: () => p, plan: async (l) => calls.push(['plan', l.length]), step: async (t) => calls.push(['step', t]), done: async () => calls.push(['done']), handOff: async () => { handed = true; calls.push(['handOff']); }, waitForControl: async () => { calls.push(['waitForControl']); throw new Error('timeout'); }, finish: async (o) => calls.push(['finish', JSON.stringify(o)])};
  return {calls, taskSpace: async () => task, newTaskSpace: async () => task, handed: () => handed};
}
async function runFake(script, f) {
  const AF = Object.getPrototypeOf(async function () {}).constructor;
  let line = null;
  const con = {log: (...a) => { const s = a.join(' '); if (s.includes('__CAIDEV_RESULT__')) line = s.slice(s.indexOf('__CAIDEV_RESULT__') + 17).replace(/^[0-9a-f]{16} /, ''); }};
  // a ELDO script prints its result with process.stdout.write; an Ego Lite one with console.log
  const proc = {stdout: {write: (t, cb) => { con.log(String(t).replace(/\n$/, '')); if (cb) cb(); return true; }}};
  await new AF('taskSpace', 'newTaskSpace', 'console', 'process', script)(f.taskSpace, f.newTaskSpace, con, proc);
  return JSON.parse(line);
}
const useFake = (f) => { web.browser.run = (kind, params) => runFake(web.egoScript(kind, params), f); };

const ROUTES = () => ({
  'https://github.com/new': page('new.html'),
  'https://github.com/octo-owner/demo-service/settings/branches': page('branches.html'),
  'https://github.com/octo-owner/demo-service/settings/branch_protection_rules/new': page('protect-new.html'),
  'https://github.com/octo-owner/demo-service/settings/pages': page('pages-live.html'),
  'https://github.com/octo-owner/demo-service/settings/secrets/actions/new': page('secret-new.html'),
  'https://github.com/octo-owner/demo-service/settings/secrets/actions': page('secrets.html'),
  'https://github.com/octo-owner/demo-service/settings': page('settings-public.html'),
  'https://github.com/octo-owner/demo-service/actions': page('actions.html'),
  'https://github.com/octo-owner/demo-service/issues': page('issues.html'),
  'https://github.com/octo-owner/demo-service/pulls': page('pulls-none.html'),
  'https://github.com/octo-owner/demo-service/security/dependabot': page('dependabot-off.html'),
  'https://github.com/octo-owner/demo-service/upload/main': page('upload.html'),
  'https://github.com/octo-owner/demo-service': page('home.html'),
});

function project(name = 'shop') {
  const d = path.join(tmp('proj'), name);
  fs.mkdirSync(d, {recursive: true});
  fs.writeFileSync(path.join(d, 'README.md'), '# shop\n');
  fs.writeFileSync(path.join(d, 'index.html'), '<p>Hello</p>\n');
  fs.writeFileSync(path.join(d, '.gitignore'), '.env\n.connect-ai-dev/\n');
  fs.mkdirSync(path.join(d, 'lib'));
  fs.writeFileSync(path.join(d, 'lib', 'a.mjs'), 'export const a = 1;\n');
  git(d, 'init', '-q', '-b', 'main'); git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', 'First commit');
  return d;
}

test('page readers on recorded GitHub pages: new form, owners, About, settings, rules, Actions, issues, PRs, Dependabot, Pages, secrets, upload', {skip: NO_DOM}, () => {
  const R = new Function('return ' + readersSource())(); // the same text the browser gets
  const u = 'https://github.com/octo-owner/demo-service';
  assert.deepEqual(R.login(doc(page('new.html')), 'https://github.com/new'), {signedIn: true, login: 'octo-owner'});
  assert.equal(R.login(doc(page('new.html').replace('content="octo-owner"', 'content=""')), 'https://github.com/login?return_to=%2Fnew').signedIn, false);
  const empty = R.newForm(doc(page('new.html')));
  assert.equal(empty.found, true); assert.equal(empty.visibility, 'public'); assert.equal(empty.template, 'No template'); assert.equal(empty.readme, false); assert.equal(empty.gitignore, 'No .gitignore'); assert.equal(empty.license, 'No license');
  const filled = R.newForm(doc(page('new-filled.html')));
  assert.deepEqual([filled.owner, filled.name, filled.visibility, filled.nameOk], ['octo-owner', 'connect-ai-dev-dryrun-1127', 'private', true]);
  assert.ok(R.owners(doc(page('owner-menu.html'))).some((o) => o.name === 'octo-owner' && o.checked));
  const about = R.about(doc(page('home.html')));
  assert.ok(about.description.includes('writing employee')); assert.ok(about.topics.includes('connect-ai-lab')); assert.equal(about.visibility, 'public'); assert.equal(about.empty, false);
  assert.equal(R.settings(doc(page('settings-public.html'))).visibility, 'public');
  assert.equal(R.settings(doc(page('settings-private.html'))).visibility, 'private');
  assert.deepEqual(R.branches(doc(page('branches.html')), u).classic, []);
  const pf = R.protectForm(doc(page('protect-new.html')));
  assert.deepEqual([pf.found, pf.pullRequest, pf.approvals, pf.approvalCount, pf.forcePush, pf.deletions, pf.create], [true, false, true, 1, false, false, true]);
  const runs = R.runs(doc(page('actions-busy.html'))).runs;
  assert.ok(runs.length >= 10 && runs.every((x) => /\/actions\/runs\/\d+$/.test(x.url)));
  assert.ok(runs.some((x) => x.conclusion === 'success'));
  const issues = R.items(doc(page('issues.html')), u, 'issues').items;
  assert.ok(issues.length >= 10 && issues.every((x) => Number.isInteger(x.number) && x.title));
  assert.equal(R.items(doc(page('pulls.html')), u, 'pulls').items.every((x) => /\/pull\/\d+$/.test(x.url)), true);
  assert.deepEqual(R.items(doc(page('pulls-none.html')), u, 'pulls'), {items: [], none: true});
  assert.deepEqual(R.dependabot(doc(page('dependabot-off.html'))), {enabled: false, open: null, alerts: []});
  const pg = R.pages(doc(page('pages-live.html')));
  assert.deepEqual([pg.enabled, pg.branch, pg.folder, pg.canUnpublish], [true, 'main', '/docs', true]);
  assert.deepEqual(R.secrets(doc(page('secrets.html'))), {names: [], none: true});
  assert.deepEqual(R.secretForm(doc(page('secret-new.html'))), {found: true, name: ''});
  const up = R.upload(doc(page('upload.html')));
  assert.deepEqual([up.found, up.direct, up.maxFiles, up.branch], [true, true, 100, 'main']);
});

test('ELDO: a new space as the agent developer, the plan panel, the result printed in full', async () => {
  const E = await import('../lib/ego.mjs');
  const s = E.wrap('await step("읽기: about"); done({status: "read"});', {space: E.spaceName('read', 'cab')}, '', {browser: 'cab', plan: web.stepPlan('read', {what: ['about']})});
  assert.ok(s.startsWith('// connect-ai-developer on ELDO'));
  assert.match(s, /await newTaskSpace\(P\.space\)/);
  assert.match(s, /task\.plan\(\["저장소 열기","읽기: about"\]\)/);
  assert.match(s, /await __print\(/);
  assert.match(JSON.parse(/const P = (.*);/.exec(s)[1]).space, /^AI 개발 에이전트 저장소 읽기 \d\d:\d\d$/);
  assert.ok(!/claimTaskSpace|takeOverTaskSpace|listTaskSpaces|\btaskSpace\(/.test(s));
  const f = fakeEgo({routes: {}});
  const r = await runFake(s, f);
  assert.equal(r.status, 'read');
  assert.deepEqual(f.calls.filter((c) => ['plan', 'step', 'done'].includes(c[0])).map((c) => c[0]), ['plan', 'step', 'done']);
  assert.ok(f.calls.some((c) => c[0] === 'finish' && c[1] === '{"keep":[]}'));
  // the fake cab: the agent name and `nodejs` reach it
  const bin = tmp('fakecab');
  const got = path.join(bin, 'argv.txt');
  fs.writeFileSync(path.join(bin, 'cab'), `#!/bin/sh\necho "$CAB_AGENT $*" > "${got}"\ncat >/dev/null\nexit 0\n`, {mode: 0o755});
  const keep = process.env.CONNECT_AI_CAB; process.env.CONNECT_AI_CAB = path.join(bin, 'cab');
  try { await assert.rejects(() => E.run(s, {timeoutMs: 20000}), /cab exited 0 before it finished/); } finally { if (keep === undefined) delete process.env.CONNECT_AI_CAB; else process.env.CONNECT_AI_CAB = keep; }
  assert.equal(fs.readFileSync(got, 'utf8').trim(), 'developer nodejs');
});

test('every browser script is valid JavaScript, closes its own space, and never names another space', () => {
  const AF = Object.getPrototypeOf(async function () {}).constructor;
  for (const k of Object.keys(web.BODIES)) {
    const s = web.egoScript(k, {repo: 'a/b'});
    assert.doesNotThrow(() => new AF(s), k);
    assert.match(s, /await (taskSpace|newTaskSpace)\(P\.space\)/);
    assert.ok(!/claimTaskSpace|takeOverTaskSpace|listTaskSpaces/.test(s), k);
    assert.match(JSON.parse(/const P = (.*);/.exec(s)[1]).space, /^(connect-ai-developer |AI 개발 에이전트 )/);
  }
});

test('github create --via ego: the plan fills github.com/new and keeps its picture; Create is clicked only on approve, after the form is checked again', {skip: NO_DOM}, async () => {
  const d = project('connect-ai-dev-dryrun-1127');
  // plan: the empty form; owner, name, description and visibility are filled in by the script
  const f1 = fakeEgo({routes: ROUTES(), clicks: {'menuitemradio"]:has-text("Private")': (c) => c.querySelector('#visibility-anchor-button').setAttribute('aria-label', 'Choose visibility: Private')}});
  useFake(f1);
  const r = await web.planCreateWeb(d, 'connect-ai-dev-dryrun-1127', {description: 'Dry run by connect-ai-developer v0.3 (not created)'});
  assert.ok(!f1.calls.some((c) => c[0] === 'click' && /Create repository/.test(c[1])), 'the plan never clicks Create');
  assert.ok(f1.calls.some((c) => c[0] === 'fill' && c[2] === 'connect-ai-dev-dryrun-1127'));
  assert.ok(f1.calls.some((c) => c[0] === 'finish' && c[1] === '{"keep":[]}'), 'the space is closed');
  assert.equal(r.plan.commands[0][0], 'ego-step');
  assert.deepEqual(r.plan.commands[1].slice(0, 4), ['git', 'remote', 'add', 'origin']);
  assert.ok(r.plan.attachments['form.png'], 'the filled form picture is part of the plan');
  assert.ok(r.plan.lines.some((l) => /private/.test(l)));
  // approve, rehearsal: fills and checks, stops before Create
  const created = {'Create repository': (c, load) => {}, __nav: 'https://github.com/octo-owner/connect-ai-dev-dryrun-1127'};
  const routes = {...ROUTES(), 'https://github.com/new': page('new-filled.html'), 'https://github.com/octo-owner/connect-ai-dev-dryrun-1127': page('home.html')};
  const f2 = fakeEgo({routes, clicks: created}); useFake(f2);
  const args = {owner: 'octo-owner', name: 'connect-ai-dev-dryrun-1127', visibility: 'private', description: 'Dry run by connect-ai-developer v0.3 (not created)'};
  const dry = await web.runStep('create', {...args, dry: true}, {dir: d, log: () => {}});
  assert.equal(dry.status, 'dry'); assert.ok(!f2.calls.some((c) => c[0] === 'click' && /Create repository/.test(c[1])));
  // approve for real (in the fake): the click happens, and the new repository's page is checked
  const f3 = fakeEgo({routes, clicks: created}); useFake(f3);
  const ok = await web.runStep('create', args, {dir: d, log: () => {}});
  assert.equal(ok.status, 'created'); assert.equal(ok.url, 'https://github.com/octo-owner/connect-ai-dev-dryrun-1127');
  assert.equal(f3.calls.filter((c) => c[0] === 'click' && /Create repository/.test(c[1])).length, 1);
  // an owner this account cannot use: no click
  const f4 = fakeEgo({routes, clicks: created}); useFake(f4);
  await assert.rejects(web.runStep('create', {...args, owner: 'org-nine'}, {dir: d, log: () => {}}), /cannot make repositories under org-nine/);
  assert.ok(!f4.calls.some((c) => c[0] === 'click' && /Create repository/.test(c[1])));
  // the gate runs the steps in order: ego-step, then git (a fake runner here), and a changed file voids the plan
  const ran = [];
  approve(d, r.plan.id, {run: (bin, a) => { ran.push([bin, ...a].join(' ')); return {status: 0}; }, out: () => {}, expect: planHash(r.plan)});
  assert.match(ran[0], /^ego-step create --owner octo-owner --name connect-ai-dev-dryrun-1127 --visibility private/);
  assert.match(ran[1], /^git remote add origin https:\/\/github\.com\/octo-owner\/connect-ai-dev-dryrun-1127\.git$/);
});

test('signed out in the browser: the page is handed to the person, nothing is typed, the run stops with a plain message', {skip: NO_DOM}, async () => {
  const d = project();
  const f = fakeEgo({routes: ROUTES(), signedOut: true}); useFake(f);
  await assert.rejects(web.planCreateWeb(d, 'x-repo', {}), /signed out in (ELDO|Ego Lite)/);
  assert.ok(f.handed(), 'handOff was called');
  assert.ok(!f.calls.some((c) => c[0] === 'fill'), 'nothing typed on the sign-in page');
  assert.ok(!f.calls.some((c) => c[0] === 'finish'), 'a space handed to the person is not closed under them');
});

test('github web: reads every page into one report, care uses it without gh (failed run with its link, Dependabot off)', {skip: NO_DOM}, async () => {
  const d = project();
  git(d, 'remote', 'add', 'origin', 'https://github.com/octo-owner/demo-service.git');
  const routes = ROUTES();
  routes['https://github.com/octo-owner/demo-service/actions'] = page('actions-busy.html').replace('WORKFLOW_RUN_CONCLUSION_SUCCESS', 'WORKFLOW_RUN_CONCLUSION_FAILURE');
  const f = fakeEgo({routes}); useFake(f);
  const r = await web.readWeb(d, {});
  assert.deepEqual(Object.keys(r.data).sort(), [...web.READ_ALL].sort());
  assert.equal(r.data.settings.visibility, 'public'); assert.equal(r.data.dependabot.enabled, false); assert.ok(r.data.issues.items.length >= 10);
  assert.ok(!f.calls.some((c) => c[0] === 'click' || c[0] === 'fill'), 'reading clicks nothing');
  assert.ok(fs.existsSync(path.join(d, '.connect-ai-dev', 'github-web.json')));
  const c = await care.care(d, {pull: false, install: false, web: async () => web.forCare(r), run: (bin, a, cwd) => { const x = spawnSync(bin, a, {cwd, encoding: 'utf8'}); return bin === 'gh' ? {status: 1, out: '', err: '', missing: true} : {status: x.status, out: x.stdout || '', err: x.stderr || ''}; }});
  const act = c.findings.find((x) => x.code === 'ACTIONS');
  assert.ok(act, 'the failed workflow is a STOP'); assert.match(act.detail, /\/actions\/runs\/\d+/);
  assert.ok(c.findings.some((x) => x.code === 'DEPENDABOT_OFF'));
  assert.match(c.steps.find((s) => s.name === 'github').detail, /ELDO|Ego Lite/);
  // later, no browser at hand: the saved read of today is used
  const c2 = await care.care(d, {pull: false, install: false, run: (bin, a, cwd) => { if (bin === 'gh') return {status: 1, out: '', err: '', missing: true}; const x = spawnSync(bin, a, {cwd, encoding: 'utf8'}); return {status: x.status, out: x.stdout || '', err: x.stderr || ''}; }});
  assert.ok(c2.findings.some((x) => x.code === 'ACTIONS'), JSON.stringify(c2.steps));
});

test('manage plans: About, protect, Pages, visibility (loud), secret (name only, handed over), upload (limits)', {skip: NO_DOM}, async () => {
  const d = project();
  git(d, 'remote', 'add', 'origin', 'https://github.com/octo-owner/demo-service.git');
  let f = fakeEgo({routes: ROUTES()}); useFake(f);
  const about = await web.planAboutWeb(d, {topics: ['developer-tools', 'connect-ai-lab']});
  assert.equal(about.commands[0][about.commands[0].indexOf('--add') + 1], 'developer-tools', 'only new topics are added');
  const prot = await web.planProtectWeb(d, {});
  assert.deepEqual(prot.commands[0].slice(0, 3), ['ego-step', 'protect', '--repo']);
  await assert.rejects(web.planPagesWeb(d, {on: true}), /already on/);
  const off = await web.planPagesWeb(d, {on: false});
  assert.ok(off.lines.some((l) => /unpublish/.test(l)));
  const vis = await web.planVisibilityWeb(d, {to: 'private'});
  assert.ok(vis.lines.filter((l) => l.startsWith('!!!')).length >= 2, 'a loud warning');
  await assert.rejects(web.planVisibilityWeb(d, {to: 'public'}), /already public/);
  // protect in the fake browser: ticks the boxes, unticks approvals, stops before Create in a rehearsal
  f = fakeEgo({routes: ROUTES(), clicks: {'has_required_reviews"]': (c) => { const e = c.querySelector('input[name="has_required_reviews"]'); e.setAttribute('checked', ''); }, 'has_required_reviews_reviews"]': (c) => c.querySelector('input[name="has_required_reviews_reviews"]').removeAttribute('checked')}}); useFake(f);
  const pr = await web.runStep('protect', {repo: 'octo-owner/demo-service', branch: 'main', dry: true}, {dir: d, log: () => {}});
  assert.equal(pr.status, 'dry'); assert.equal(pr.form.pullRequest, true); assert.equal(pr.form.approvals, false);
  assert.ok(!f.calls.some((c) => c[0] === 'click' && /branch_protection_rules"\] button/.test(c[1])));
  // secret: fills the NAME, focuses the value box, hands over; never fills the value
  f = fakeEgo({routes: ROUTES()}); useFake(f);
  const s = await web.openSecretWeb(d, {name: 'vercel_token'});
  assert.equal(s.status, 'handed-off');
  assert.deepEqual(f.calls.filter((c) => c[0] === 'fill'), [['fill', 'input[name="secret_name"]', 'VERCEL_TOKEN']]);
  assert.ok(f.handed());
  await assert.rejects(web.openSecretWeb(d, {name: 'GITHUB_TOKEN'}), /Secret name/);
  // upload: exactly the committed files, one commit per folder; refused above the browser limits
  const u = web.uploadSet(d);
  assert.deepEqual(u.groups.map((g) => g.dir), ['', 'lib']);
  assert.ok(!u.files.includes('.env'));
  const big = project('big');
  for (let i = 0; i < 101; i++) fs.writeFileSync(path.join(big, `f${i}.txt`), 'x');
  git(big, 'add', '-A'); git(big, 'commit', '-q', '-m', 'many');
  assert.match(web.uploadSet(big).why.join(' '), /101 files|102 files|10\d files/);
  const fat = project('fat');
  fs.writeFileSync(path.join(fat, 'video.bin'), Buffer.alloc(26 * 1024 * 1024));
  git(fat, 'add', '-A'); git(fat, 'commit', '-q', '-m', 'fat');
  assert.match(web.uploadSet(fat).why.join(' '), /over 25 MB/);
  await assert.rejects(web.planUploadWeb(fat, {repo: 'octo-owner/demo-service'}), /Not planned for the browser/);
  f = fakeEgo({routes: ROUTES()}); useFake(f);
  // files in folders go with git push: the browser cannot make a folder that is not on GitHub yet
  assert.match(web.uploadSet(d).why.join(' '), /in folders/);
  const flat = tmp('flat'); git(flat, 'init', '-q'); fs.writeFileSync(path.join(flat, 'index.html'), '<h1>hi</h1>'); fs.writeFileSync(path.join(flat, 'README.md'), '# hi'); git(flat, 'add', '-A'); git(flat, 'commit', '-qm', 'flat');
  git(flat, 'remote', 'add', 'origin', 'https://github.com/octo-owner/demo-service.git');
  const up = await web.planUploadWeb(flat, {});
  assert.ok(up.lines.some((l) => /1 commit on GitHub/.test(l)), up.lines.join('|'));
  const rh = await web.runStep('upload', {repo: 'octo-owner/demo-service', branch: 'main', head: git(flat, 'rev-parse', 'HEAD').stdout.trim(), dry: true}, {dir: flat, log: () => {}});
  assert.equal(rh.status, 'dry');
  assert.ok(!f.calls.some((c) => c[0] === 'files'), 'a rehearsal never chooses files (nothing leaves the computer)');
});

test('route: gh when it is signed in, your browser otherwise (--via cab / ego picks one); how git push signs in, from helper names only', () => {
  assert.equal(web.chooseRoute('auto', {gh: () => ({installed: true, login: 'x'}), ego: () => 'ego'}).via, 'gh');
  assert.equal(web.chooseRoute('auto', {gh: () => ({installed: true, login: null}), ego: () => 'ego'}).via, 'ego');
  assert.equal(web.chooseRoute('auto', {gh: () => ({installed: false}), ego: () => 'ego'}).via, 'ego');
  assert.throws(() => web.chooseRoute('auto', {gh: () => ({installed: false}), ego: () => null}), /Neither/);
  const keep = process.env.CONNECT_AI_BROWSER;
  assert.throws(() => web.chooseRoute('ego', {ego: () => null}), /lite\.ego\.app/);
  assert.equal(process.env.CONNECT_AI_BROWSER, 'ego', '--via ego picks Ego Lite for this run');
  assert.throws(() => web.chooseRoute('cab', {ego: () => null, name: () => 'ELDO'}), /eldobrowser\.com/);
  assert.equal(process.env.CONNECT_AI_BROWSER, 'cab', '--via cab picks ELDO for this run');
  assert.throws(() => web.chooseRoute('eldo', {ego: () => null, name: () => 'ELDO'}), /eldobrowser\.com/);
  assert.equal(process.env.CONNECT_AI_BROWSER, 'cab', '--via eldo picks ELDO for this run');
  assert.equal(web.chooseRoute('browser', {ego: () => 'x', name: () => 'ELDO'}).via, 'ego', 'the browser route is still called ego inside (ego-step)');
  if (keep === undefined) delete process.env.CONNECT_AI_BROWSER; else process.env.CONNECT_AI_BROWSER = keep;
  const d = tmp('route'); git(d, 'init', '-q');
  const route = (helper) => { git(d, 'config', '--unset-all', 'credential.helper'); if (helper) git(d, 'config', '--add', 'credential.helper', helper); return web.pushRoute({cwd: d}).route; };
  const saved = fs.readFileSync(GITCFG, 'utf8');
  assert.equal(route('manager'), 'gcm');
  assert.equal(route('/usr/local/share/gcm-core/git-credential-manager'), 'gcm');
  // gh counts only when gh is signed in on this computer (else git would fail later)
  assert.ok(['gh', 'none'].includes(route('!/opt/homebrew/bin/gh auth git-credential')));
  assert.ok(web.pushRoute({cwd: d}).helpers.every((h) => !h.includes('/')), 'helper names only');
  assert.equal(route('osxkeychain'), 'keychain');
  assert.equal(route(null), 'none');
  fs.writeFileSync(GITCFG, saved);
  // the gate runs ego-step with this kit's own bin, without a shell
  const r = realRun('ego-step', ['nope'], d);
  assert.notEqual(r.status, 0);
});

test('approve shows the account hidden; ego-step output is hidden too', () => {
  hideName('octo-secret-owner');
  assert.ok(!redact('ego-step create --owner octo-secret-owner').includes('octo-secret-owner'));
});

test('after the critique: ego-step changes GitHub only inside approve, the code is exactly 6 letters, upload refuses links, an unread page is not "all clear"', () => {
  const d = tmp('gate3');
  // ego-step called directly (no running plan): refused before any browser starts
  const r = spawnSync(process.execPath, [path.join(KIT, 'bin', 'ego-step.mjs'), 'create', '--owner', 'octo-owner', '--name', 'x', '--visibility', 'private'], {cwd: d, encoding: 'utf8', env: {...process.env, CONNECT_AI_EGO_BIN: '/nonexistent/ego', CONNECT_AI_PLAN: 'repo-abcdef'}});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /runs only from approve/);
  // a one-letter code is not a code
  git(d, 'init', '-q'); fs.writeFileSync(path.join(d, 'a.txt'), 'a'); git(d, 'add', '.'); git(d, 'commit', '-qm', 'a');
  const c = spawnSync(process.execPath, [path.join(KIT, 'bin', 'cli.mjs'), 'approve', 'repo-abcdef', '--yes', '--code', 'a'], {cwd: d, encoding: 'utf8'});
  assert.notEqual(c.status, 0);
  // symlinks are not uploaded through the browser
  fs.symlinkSync('/etc/hosts', path.join(d, 'link')); git(d, 'add', '.'); git(d, 'commit', '-qm', 'link');
  assert.ok(web.uploadSet(d).why.some((w) => /symlink/.test(w)));
  // a section the browser could not read stays "not checked"
  const w = web.forCare({at: new Date().toISOString(), repo: 'o/r', data: {actions: {error: 'timeout'}, issues: {items: []}}});
  assert.deepEqual(w.unavailable, ['actions']);
});

test('banner: black x gold only (no rainbow); one plain line with NO_COLOR or when not a terminal', () => {
  const cli = path.join(KIT, 'bin', 'cli.mjs');
  const env = {...process.env}; delete env.NO_COLOR; delete env.FORCE_COLOR;
  const g = spawnSync(process.execPath, [cli, 'help'], {encoding: 'utf8', env: {...env, FORCE_COLOR: '1', COLUMNS: '120'}}).stdout;
  assert.ok(g.replace(/\x1b\[[0-9;]*m/g, '').includes('██') && g.includes('38;2;214;137;42m') && g.includes('38;2;242;180;90m'));
  for (const rainbow of ['214;92;230', '110;140;255', '70;215;255']) assert.ok(!g.includes(rainbow), rainbow);
  for (const e of [{...env, NO_COLOR: '1'}, env]) { const t = spawnSync(process.execPath, [cli, 'help'], {encoding: 'utf8', env: e}).stdout; assert.ok(!t.includes('██') && !t.includes('\x1b[') && t.includes('CONNECT AI LAB')); }
});
