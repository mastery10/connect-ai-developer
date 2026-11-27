// GitHub through your browser (CONNECT AI Browser, or Ego Lite): the browser you are already signed in to. For people who never set up the GitHub CLI.
// Same pattern as everything else in the kit: read first, then a plan, then your yes with the 6-letter code, then it runs.
//
//   reads (run now, change nothing)   github.com/new filled in (stops before Create), repo home, settings,
//                                     branch rules, Actions runs, issues, pull requests, Dependabot, Pages, secret names
//   plans (run on approve)            create the repo (Create clicked only then) + git push, About text and topics,
//                                     a rule that protects main, Pages on or off, upload files in the browser
//   handed to you                     a visibility change (GitHub asks YOU to confirm), a secret's value (you paste it),
//                                     signing in (you type it), Git Credential Manager's browser sign-in for push
// One new task space per run, closed at the end. Nothing here types a password, a code or a token.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {makePlan} from './gate.mjs';
import {check, checkOutgoing} from './check.mjs';
import {readersSource} from './ghweb-read.mjs';
import {wrap, run as egoRun, browserReady, spaceName, label as browserLabel} from './ego.mjs';
import {INSTALL_CAB} from './browser.mjs';
import {hideName, scrub} from './privacy.mjs';

const GH = 'https://github.com';
const git = (dir, ...a) => spawnSync('git', a, {cwd: dir, encoding: 'utf8'});
const sh = (bin, args, o = {}) => { const r = spawnSync(bin, args, {encoding: 'utf8', timeout: 15000, ...o}); return {ok: r.status === 0, status: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), missing: r.error?.code === 'ENOENT'}; };
export const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
export const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const SECRET_RE = /^(?!GITHUB_)[A-Za-z_][A-Za-z0-9_]{0,254}$/;
// branch and check names go into the browser script as data: plain characters only, no quotes, no ".."
export const BRANCH_RE = /^(?!.*\.\.)(?!\/)[A-Za-z0-9._/-]{1,100}$/;
export const CHECK_RE = /^[A-Za-z0-9 ._:/()-]{1,100}$/;
const okRepo = (r) => { const [o, n, x] = String(r || '').split('/'); return x === undefined && OWNER_RE.test(o || '') && NAME_RE.test(n || '') && n !== '.' && n !== '..'; };
// GitHub text (issue titles, descriptions) is data: control characters out, names hidden, only in string values
const clean = (v) => (typeof v === 'string' ? scrub(v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')) : Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v);
// GitHub's own limits for files added in the browser (docs.github.com, "Adding a file to a repository")
export const WEB_LIMITS = {files: 100, fileBytes: 25 * 1024 * 1024, totalBytes: 25 * 1024 * 1024};

// ---------------------------------------------------------------- which way to GitHub
// gh when it is installed and signed in (v0.2 route), else your browser, else say what is missing.
// The browser route is called 'ego' inside (ego-step, --via ego, as before); which browser runs it: lib/browser.mjs.
// --via cab and --via ego also pick that browser for this run.
export function ghState() {
  const v = sh('gh', ['--version']);
  if (v.missing) return {installed: false, login: null};
  const u = sh('gh', ['api', 'user', '--jq', '.login']);
  if (u.ok) hideName(u.out);
  return {installed: true, login: u.ok ? u.out : null};
}
export function chooseRoute(via, {gh = ghState, ego = browserReady, name = browserLabel} = {}) {
  if (via && !['gh', 'ego', 'cab', 'browser', 'auto'].includes(via)) throw new Error('--via gh, --via cab (CONNECT AI Browser) or --via ego (Ego Lite)');
  if (via === 'gh') return {via: 'gh', why: 'you asked for the GitHub CLI'};
  if (via === 'cab' || via === 'ego') process.env.CONNECT_AI_BROWSER = via;
  if (via === 'cab' || via === 'ego' || via === 'browser') {
    if (!ego()) throw new Error(via === 'ego' || name() === 'Ego Lite' ? 'Ego Lite (ego-browser) is not installed. Get it at https://lite.ego.app, or use --via gh.' : `CONNECT AI Browser is not installed. Install it once: ${INSTALL_CAB}, or use --via gh.`);
    return {via: 'ego', why: 'you asked for ' + name()};
  }
  const g = gh();
  if (g.installed && g.login) return {via: 'gh', why: 'the GitHub CLI is signed in'};
  if (ego()) return {via: 'ego', why: g.installed ? `gh is installed but not signed in, so your browser (${name()}) does it` : `no GitHub CLI here, so your browser (${name()}) does it`};
  throw new Error(`Neither the GitHub CLI nor a browser is ready.\n  Browser route: install CONNECT AI Browser (${INSTALL_CAB}) or Ego Lite (https://lite.ego.app), and sign in to GitHub there.\n  CLI route: install gh (https://cli.github.com), then you run: gh auth login`);
}

// How `git push` will sign in, without the kit ever seeing a token. Read from git's own settings (helper NAMES only).
//   gh         gh is git's helper for github.com
//   gcm        Git Credential Manager: git opens GitHub in your browser the first time, you sign in there
//   keychain   a saved login (macOS Keychain, Windows, libsecret): works if you signed in before, else git push fails
//   ssh        your SSH key already works with GitHub (only used when the remote is an SSH address)
//   none       nothing set up: install Git Credential Manager, or (tiny projects) upload in the browser
export function pushRoute({cwd = process.cwd(), probeSsh = false} = {}) {
  const helpers = [];
  // an empty value resets the list: only what comes after the last reset counts
  const vals = (k) => { const r = spawnSync('git', ['config', '--get-all', k], {cwd, encoding: 'utf8'}); return r.status === 0 ? (r.stdout || '').replace(/\n$/, '').split('\n').map((x) => x.trim()) : []; };
  const raw = [...vals('credential.helper'), ...vals(`credential.${GH}.helper`)];
  const live = raw.slice(raw.lastIndexOf('') + 1).filter(Boolean);
  // names only: an inline helper (!f() { ... }) can hold a token, so its body is never kept or shown
  helpers.length = 0; helpers.push(...live.map((h) => (h.startsWith('!') ? (/\bgh(\.exe)?['"]? auth git-credential/.test(h) ? 'gh auth git-credential' : '(inline helper)') : h.split(/\s+/)[0].split(/[\\/]/).pop())));
  const has = (re) => helpers.some((h) => re.test(h));
  if (has(/^gh(\.exe)?$|gh auth git-credential/) && sh('gh', ['auth', 'status'], {cwd}).ok) return {route: 'gh', helpers, say: 'git signs in through the GitHub CLI (already set up).'};
  if (has(/^(git-credential-)?(manager|manager-core|git-credential-manager)(\.exe)?$/)) return {route: 'gcm', helpers, say: 'Git Credential Manager: the first push opens GitHub in your browser; you sign in there, the kit never sees it.'};
  if (has(/osxkeychain|wincred|libsecret|gnome-keyring|^store\b|^cache\b/)) return {route: 'keychain', helpers, say: 'a saved GitHub login (keychain). If there is none yet, the push stops and nothing goes out; then install Git Credential Manager.'};
  if (probeSsh) { const s = sh('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', 'git@github.com'], {timeout: 12000}); if (/successfully authenticated/i.test(s.err + s.out)) return {route: 'ssh', helpers, say: 'your SSH key already works with GitHub.'}; }
  return {route: 'none', helpers, say: 'git has no way to sign in to GitHub yet.'};
}
export const GCM_HELP = [
  'Install Git Credential Manager once (it is from GitHub, free):',
  '  macOS    brew install --cask git-credential-manager',
  '  Windows  it comes with Git for Windows',
  '  Linux    https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/install.md',
  'The first git push then opens GitHub in your browser. You sign in there; the kit never sees a password or a token.',
];

// ---------------------------------------------------------------- the browser scripts (they run inside CONNECT AI Browser or Ego Lite)
const FILL_NEW = String.raw`
const fillNew = async () => {
  await step('github.com/new 열기');
  await page.goto('https://github.com/new', {timeout: 45000});
  await page.waitForLoadState();
  const s = await signIn('https://github.com/new');
  if (!s.signedIn) return {status: 'logged-out'};
  await page.waitForSelector('#repository-name-input', {state: 'visible', timeout: 20000});
  let f = await read('newForm');
  if (!f.found) return {status: 'error', error: 'github.com/new did not show the form this kit knows. GitHub may have changed the page; nothing was created.'};
  if (P.owner && f.owner !== P.owner) {
    await page.click('#owner-dropdown-header-button', {label: 'Open the owner list'});
    await page.waitForSelector('[role="menuitemradio"]', {state: 'visible', timeout: 10000});
    const owners = await read('owners');
    if (!owners.some((o) => o.name === P.owner)) { await page.press('body', 'Escape'); return {status: 'error', error: 'You cannot make repositories under ' + P.owner + ' with this GitHub account.', owners: owners.map((o) => o.name)}; }
    await page.click('loc=role:menuitemradio[name="' + P.owner + '"]', {label: 'Choose the owner'});
  }
  await step('양식 채우기');
  await page.fill('#repository-name-input', P.name);
  await page.fill('input[name="Description"]', P.description || '');
  f = await read('newForm');
  if (f.visibility !== P.visibility) {
    await page.click('#visibility-anchor-button', {label: 'Open the visibility menu'});
    await page.waitForSelector('[role="menuitemradio"]', {state: 'visible', timeout: 10000});
    await page.click('[role="menuitemradio"]:has-text("' + (P.visibility === 'private' ? 'Private' : 'Public') + '")', {label: 'Choose ' + P.visibility});
  }
  await page.waitForFunction((n) => { const a = document.getElementById('RepoNameInput-is-available'); const b = document.getElementById('RepoNameInput-message'); return [a, b].some((e) => e && e.textContent.indexOf(n) >= 0); }, P.name, {timeout: 15000}).catch(() => null);
  return {status: 'filled', form: await read('newForm')};
};`;

export const BODIES = {
  // plan: fill github.com/new and take a picture of it. Create is NOT clicked.
  'new-form': FILL_NEW + String.raw`
const r = await fillNew();
await step('화면 찍기 (Create 안 누름)');
if (r.status === 'filled' && P.shot) { await page.screenshot({path: P.shot}); r.shot = P.shot; }
say(r.status === 'filled' ? 'form filled, Create NOT clicked' : r.status);
done(r);`,

  // approve: fill the same form again, check it equals the plan, then click Create repository
  create: FILL_NEW + String.raw`
const r = await fillNew();
if (r.status !== 'filled') done(r);
else {
  await step('계획과 같은지 확인');
  const f = r.form;
  const want = {owner: P.owner, name: P.name, visibility: P.visibility, description: P.description || ''};
  const diff = Object.keys(want).filter((k) => (f[k] || '') !== want[k]);
  if (diff.length) done({status: 'error', error: 'the form is not what the plan showed (' + diff.join(', ') + '). Nothing was created.', form: f});
  else if (f.nameOk !== true) done({status: 'error', error: (f.nameMessage || 'GitHub did not say the name is free') + '. Nothing was created.', form: f});
  else if (f.template !== 'No template' || f.readme || f.gitignore !== 'No .gitignore' || f.license !== 'No license') done({status: 'error', error: 'the form would add files (template, README, .gitignore or license), and the first push would be refused. Nothing was created.', form: f});
  else if (P.dry) { if (P.shot) await page.screenshot({path: P.shot}); done({status: 'dry', stoppedBefore: 'Create repository', form: f}); }
  else {
    await step('Create repository');
    say('clicking Create repository');
    clicked = 'Create repository';
    await page.click('button[type="submit"]:has-text("Create repository")', {label: 'Create repository'});
    const dest = 'https://github.com/' + P.owner + '/' + P.name;
    try { await page.waitForURL(dest, {timeout: 30000}); } catch (e) {}
    const url = (await page.url()).replace(/[?#].*$/, '').replace(/\/$/, '');
    if (url.toLowerCase() !== dest.toLowerCase()) done({status: 'error', error: 'GitHub did not open the new repository (' + url + '). Check github.com before trying again.'});
    else { if (P.shot) await page.screenshot({path: P.shot}); done({status: 'created', url: dest, about: await read('about')}); }
  }
}`,

  // read a repository's pages (nothing is clicked except links)
  read: String.raw`
const out = {};
const go = async (key, p, reader, arg) => {
  await page.goto('https://github.com/' + P.repo + p, {timeout: 45000});
  await page.waitForLoadState();
  if (reader === 'items') await page.waitForSelector('a[data-testid$="title-link"]', {timeout: 6000}).catch(() => null);
  else await page.waitForTimeout(800);
  const title = await page.title();
  if (/Page not found/i.test(title)) { out[key] = {missing: true}; return; }
  const u = await page.url();
  if (u.includes('/sessions/sudo')) { out[key] = {sudo: true}; return; }
  if (p.startsWith('/settings') && !u.includes('/settings')) { out[key] = {noAccess: true}; return; }
  out[key] = await read(reader, arg);
};
await step('저장소 열기');
await page.goto('https://github.com/' + P.repo, {timeout: 45000});
await page.waitForLoadState();
const s = await signIn('https://github.com/' + P.repo);
if (!s.signedIn) done({status: 'logged-out'});
else {
  const want = new Set(P.what);
  const plan = [['about', '', 'about'], ['settings', '/settings', 'settings'], ['branches', '/settings/branches', 'branches'], ['actions', '/actions', 'runs'], ['issues', '/issues', 'items', 'issues'], ['pulls', '/pulls', 'items', 'pulls'], ['dependabot', '/security/dependabot', 'dependabot'], ['pages', '/settings/pages', 'pages'], ['secrets', '/settings/secrets/actions', 'secrets']];
  for (const [k, p, rd, arg] of plan) if (want.has(k)) { await step('읽기: ' + k); say('reading', k); try { await go(k, p, rd, arg); } catch (e) { out[k] = {error: String(e.message || e).split('\n')[0].slice(0, 160)}; } }
  if (P.shot) { await page.goto('https://github.com/' + P.repo + (want.has('actions') ? '/actions' : ''), {timeout: 45000}); await page.screenshot({path: P.shot}); }
  done({status: 'read', login: s.login, data: out});
}`,

  // approve: About text and topics. Topics are only added here; removing one stays yours (one click on its x).
  about: String.raw`
await step('저장소 열기');
await page.goto('https://github.com/' + P.repo, {timeout: 45000});
await page.waitForLoadState();
const s = await signIn('https://github.com/' + P.repo);
if (!s.signedIn) done({status: 'logged-out'});
else {
  const before = await read('about');
  if (P.expect && (before.description || '') !== (P.expect.description || '')) done({status: 'error', error: 'the description changed on GitHub after the plan. Nothing was saved.'});
  else {
    await step('About 채우기');
    await page.click('[aria-label="Edit repository metadata"]', {label: 'Edit the About box'});
    await page.waitForSelector('input[placeholder="Short description of this repository"]', {state: 'visible', timeout: 10000});
    if (P.description !== null) await page.fill('input[placeholder="Short description of this repository"]', P.description);
    for (const t of P.dry ? [] : P.add || []) { await page.fill('input[aria-label="Add topics"]', t); await page.press('input[aria-label="Add topics"]', 'Enter'); await page.waitForTimeout(300); }
    if (P.dry) { if (P.shot) await page.screenshot({path: P.shot}); done({status: 'dry', stoppedBefore: 'Save changes', saveButton: await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => (b.textContent || '').trim() === 'Save changes'))}); }
    else {
    await step('저장');
    await page.click('button:has-text("Save changes")', {label: 'Save the About box'});
    await page.waitForTimeout(2000);
    await page.reload(); await page.waitForLoadState();
    const after = await read('about');
    const ok = (P.description === null || after.description === P.description) && (P.add || []).every((t) => after.topics.includes(t));
    done(ok ? {status: 'saved', before, after} : {status: 'error', error: 'GitHub does not show the new About text yet. Look at the page.', before, after});
    }
  }
}`,

  // approve: a classic rule for one branch: pull requests only (you can merge your own), CI must pass when it has run,
  // no force push, no deleting. Private repositories on a free personal plan cannot have rules: then nothing changes.
  protect: String.raw`
await step('브랜치 설정 열기');
await page.goto('https://github.com/' + P.repo + '/settings/branches', {timeout: 45000});
await page.waitForLoadState();
const s = await signIn('https://github.com/' + P.repo + '/settings/branches');
if (!s.signedIn) done({status: 'logged-out'});
else {
  const b = await read('branches');
  if (!Array.isArray(b.classic)) done({status: 'error', error: 'Settings > Branches did not open (no admin access?). Nothing changed.'});
  else if (b.classic.includes(P.branch)) done({status: 'already', branches: b});
  else if (b.needsUpgrade) done({status: 'error', error: 'GitHub needs a paid plan (Pro) for rules on this private repository. Nothing changed.'});
  else {
    await step('규칙 채우기');
    await page.goto('https://github.com/' + P.repo + '/settings/branch_protection_rules/new', {timeout: 45000});
    await page.waitForSelector('input[name="rule"]', {state: 'visible', timeout: 15000});
    await page.fill('input[name="rule"]', P.branch);
    const tick = async (name, on) => { const f = await read('protectForm'); const key = {has_required_reviews: 'pullRequest', has_required_reviews_reviews: 'approvals', has_required_statuses: 'statusChecks', strict_required_status_checks_policy: 'strict', allows_force_pushes: 'forcePush', allows_deletions: 'deletions'}[name]; if (typeof f[key] !== 'boolean') throw new Error('the rule form has no ' + name + ' box the kit knows. Nothing was saved.'); if (f[key] !== on) await page.click('input[name="' + name + '"]', {label: (on ? 'Tick ' : 'Untick ') + name.replace(/_/g, ' ')}); };
    await tick('has_required_reviews', true);
    await tick('has_required_reviews_reviews', false);
    let checks = 'none';
    if (P.check) {
      await tick('has_required_statuses', true);
      await tick('strict_required_status_checks_policy', true);
      const box = 'input[aria-label="Search for status checks in the last week for this repository"], input[placeholder*="Search for status checks"]';
      const have = await page.evaluate((sel) => !!document.querySelector(sel), box);
      if (have) { await page.fill(box, P.check); await page.waitForTimeout(1500); const hit = await page.evaluate((n) => [...document.querySelectorAll('[role="option"], .select-menu-item, button')].some((e) => (e.textContent || '').trim() === n), P.check); if (hit) { const ok = await page.click('[role="option"]:text-is("' + P.check + '")', {label: 'Require ' + P.check}).then(() => true, () => false); if (ok) checks = P.check; } }
      if (checks === 'none') { await tick('has_required_statuses', false); say('the check ' + P.check + ' has not run in the last week, so it is not required yet'); }
    }
    await tick('allows_force_pushes', false);
    await tick('allows_deletions', false);
    const f = await read('protectForm');
    if (f.pattern !== P.branch || f.pullRequest !== true || f.approvals !== false || f.forcePush !== false || f.deletions !== false) done({status: 'error', error: 'the rule form is not what the plan showed. Nothing was saved.', form: f});
    else if (P.dry) { if (P.shot) await page.screenshot({path: P.shot}); done({status: 'dry', stoppedBefore: 'Create', form: f, checks}); }
    else {
      await step('규칙 만들기');
      clicked = 'Create the rule';
      await page.click('form[action$="/settings/branch_protection_rules"] button[type="submit"]', {label: 'Create the rule'});
      await page.waitForTimeout(2500);
      await page.goto('https://github.com/' + P.repo + '/settings/branches', {timeout: 45000});
      const after = await read('branches');
      done(after.classic.includes(P.branch) ? {status: 'protected', checks, after} : {status: 'error', error: 'GitHub does not list the rule. Look at Settings > Branches.', after});
    }
  }
}`,

  // approve: Pages on (from a branch and folder) or off (GitHub's own Unpublish button)
  pages: String.raw`
const url = 'https://github.com/' + P.repo + '/settings/pages';
await step('Pages 설정 열기');
await page.goto(url, {timeout: 45000});
await page.waitForLoadState();
const s = await signIn(url);
if (!s.signedIn) done({status: 'logged-out'});
else {
  const before = await read('pages');
  if (P.on && before.enabled) done({status: 'already', before});
  else if (!P.on && !before.live && !before.canUnpublish) done({status: 'already', before});
  else if (!P.on) {
    await step('Pages 바꾸기');
    await page.click('button[data-show-dialog-id="pages-unpublish-site-dialog"]', {label: 'Unpublish site'});
    await page.waitForSelector('#pages-unpublish-site-dialog input[type="submit"]', {state: 'visible', timeout: 10000});
    if (P.dry) { if (P.shot) await page.screenshot({path: P.shot}); done({status: 'dry', stoppedBefore: 'Unpublish site (confirm)', before}); return; }
    await step('저장');
    clicked = 'Unpublish site';
    await page.click('#pages-unpublish-site-dialog input[type="submit"]', {label: 'Confirm unpublish'});
    await page.waitForTimeout(3000); await page.goto(url, {timeout: 45000});
    const after = await read('pages');
    done(!after.live ? {status: 'off', before, after, note: 'GitHub can build it again on the next push to ' + (before.branch || 'its branch') + ' unless Source is set to None'} : {status: 'error', error: 'GitHub still shows the site live. Look at Settings > Pages.', before, after});
  } else {
    await step('Pages 바꾸기');
    await page.click('#pages_select_branch-button', {label: 'Choose the branch'});
    await page.waitForTimeout(800);
    const opt = await page.evaluate((b) => { const o = [...document.querySelectorAll('#pages_select_branch-dialog [role="option"]')].findIndex((e) => (e.textContent || '').trim() === b); return o; }, P.branch);
    if (opt < 0) { done({status: 'error', error: 'GitHub does not offer the branch ' + P.branch + ' for Pages. Nothing changed.', before}); return; }
    await page.click('#pages_select_branch-dialog [role="option"] >> nth=' + opt, {label: 'Choose ' + P.branch});
    await page.waitForTimeout(500);
    await page.click('#pages_select_dir-button', {label: 'Choose the folder'});
    await page.waitForTimeout(800);
    await page.click('#pages_select_dir-dialog [role="option"]:has-text("' + (P.folder === '/docs' ? '/docs' : '/ (root)') + '")', {label: 'Choose ' + P.folder});
    await page.waitForTimeout(500);
    const picked = await page.evaluate(() => [(document.querySelector('#pages_select_branch-button') || {}).textContent || '', (document.querySelector('#pages_select_dir-button') || {}).textContent || ''].map((x) => x.trim()));
    if (picked[0] !== P.branch || !picked[1].startsWith(P.folder === '/docs' ? '/docs' : '/')) { done({status: 'error', error: 'the Pages form shows ' + picked.join(' ') + ', not ' + P.branch + ' ' + P.folder + '. Nothing was saved.', before}); return; }
    if (P.dry) { if (P.shot) await page.screenshot({path: P.shot}); done({status: 'dry', stoppedBefore: 'Save', before}); return; }
    await step('저장');
    clicked = 'Save Pages';
    await page.click('button[data-target="pages-jekyll-config.submitButton"]', {label: 'Save Pages'});
    await page.waitForTimeout(3000); await page.goto(url, {timeout: 45000});
    const after = await read('pages');
    done(after.enabled && (!after.branch || after.branch === P.branch) ? {status: 'on', before, after} : {status: 'error', error: 'GitHub does not show Pages on yet. Look at Settings > Pages.', before, after});
  }
}`,

  // handed to you: GitHub asks a person to confirm a visibility change. The kit opens it; you read and confirm.
  visibility: String.raw`
const url = 'https://github.com/' + P.repo + '/settings';
await step('설정 열기');
await page.goto(url, {timeout: 45000});
await page.waitForLoadState();
const s = await signIn(url);
if (!s.signedIn) done({status: 'logged-out'});
else {
  const before = await read('settings');
  if (before.visibility === P.to) done({status: 'already', before});
  else if (!before.canAdmin) done({status: 'error', error: 'This account cannot change settings of ' + P.repo + '.'});
  else {
    await step('공개 범위 메뉴 열기');
    await page.click('button:has-text("Change visibility")', {label: 'Open Change visibility'});
    await page.waitForTimeout(800);
    if (P.dry) { if (P.shot) await page.screenshot({path: P.shot}); await page.press('body', 'Escape'); done({status: 'dry', stoppedBefore: 'Change to ' + P.to, before}); return; }
    const menu = await page.click('[role="menuitem"]:has-text("Change to ' + P.to + '")', {label: 'Choose ' + P.to}).then(() => true, () => false);
    if (!menu) { await page.press('body', 'Escape').catch(() => null); done({status: 'error', error: 'the Change to ' + P.to + ' item was not found. Nothing changed.', before}); return; }
    await step('확인은 직접 (넘겨 드림)');
    say('GitHub now asks YOU to confirm. Read it in ' + P.browserName + ' and confirm there yourself.');
    say('깃허브가 직접 확인을 요청해요. ' + P.browserName + ' 에서 읽어 보시고 직접 눌러 주세요.');
    await task.handOff('공개 범위 확인은 직접 해 주세요. Please confirm on GitHub yourself.');
    done({status: 'handed-off', handedOff: true, before});
  }
}`,

  // handed to you: open "New repository secret", fill the NAME, put the cursor in the value box. You paste the value
  // and click Add secret. The kit never reads or types a secret's value.
  secret: String.raw`
const url = 'https://github.com/' + P.repo + '/settings/secrets/actions/new';
await step('새 시크릿 양식 열기');
await page.goto(url, {timeout: 45000});
await page.waitForLoadState();
const s = await signIn(url);
if (!s.signedIn) done({status: 'logged-out'});
else {
  const f = await read('secretForm');
  if (!f.found) done({status: 'error', error: 'The new secret form is not there (no admin access, or GitHub changed the page).'});
  else {
    await step('이름 넣기');
    await page.fill('input[name="secret_name"]', P.name);
    await page.focus('textarea[name="secret_value"]');
    say('Paste the value of ' + P.name + ' into Secret, then click Add secret. The kit does not see it.');
    say(P.name + ' 값은 직접 붙여 넣고 Add secret 을 눌러 주세요. 키트는 값을 보지 않아요.');
    await step('값은 직접 (넘겨 드림)');
    await task.handOff('시크릿 값은 직접 붙여 넣어 주세요. Please paste the value yourself.');
    done({status: 'handed-off', handedOff: true});
  }
}`,

  // approve: Add file > Upload files, top-folder files in one commit (folders that are not on GitHub yet cannot be made here)
  upload: String.raw`
await step('저장소 열기');
await page.goto('https://github.com/' + P.repo, {timeout: 45000});
await page.waitForLoadState();
const s = await signIn('https://github.com/' + P.repo);
if (!s.signedIn) done({status: 'logged-out'});
else {
  const commits = [];
  let failed = null;
  for (const g of P.groups) {
    const url = 'https://github.com/' + P.repo + '/upload/' + encodeURIComponent(P.branch) + (g.dir ? '/' + g.dir.split('/').map(encodeURIComponent).join('/') : '');
    await step('올리기: ' + (g.dir || '맨 위 폴더'));
    say('uploading', g.files.length, 'file(s) to', g.dir || '(top folder)');
    await page.goto(url, {timeout: 45000});
    await page.waitForLoadState();
    let f = await read('upload');
    if (!f.found && !g.dir) { await page.goto('https://github.com/' + P.repo + '/upload', {timeout: 45000}); await page.waitForLoadState(); f = await read('upload'); }
    if (!f.found) { failed = 'the upload page did not open for ' + (g.dir || 'the top folder'); break; }
    if (P.dry) { commits.push({dir: g.dir || '.', files: g.files.length, dry: true, form: f}); continue; }
    await page.setInputFiles('#upload-manifest-files-input', g.files);
    try { await page.waitForFunction(() => { const m = document.querySelector('input[name="manifest_id"]'); const b = document.querySelector('button.js-blob-submit'); return m && m.value && b && !b.disabled && !document.querySelector('.is-uploading, .js-upload-progress:not(.d-none)'); }, undefined, {timeout: 180000}); }
    catch (e) { failed = 'GitHub did not finish taking the files for ' + (g.dir || 'the top folder'); break; }
    await page.fill('#commit-summary-input', P.message + (g.dir ? ' (' + g.dir + ')' : ''));
    const direct = await read('upload');
    if (direct.direct === false) await page.click('input[name="commit-choice"][value="direct"]', {label: 'Commit straight to ' + P.branch});
    clicked = 'Commit changes';
    await page.click('button.js-blob-submit', {label: 'Commit changes'});
    try { await page.waitForURL((u) => !String(u).includes('/upload/'), {timeout: 30000}); } catch (e) {}
    const after = await page.url();
    if (after.includes('/upload/')) { failed = 'GitHub stayed on the upload page for ' + (g.dir || 'the top folder') + ' (it may have refused the commit)'; break; }
    commits.push({dir: g.dir || '.', files: g.files.length, url: after});
  }
  done(failed ? {status: 'error', error: failed + '. Commits made before it: ' + commits.filter((c) => !c.dry).length + '.', commits} : {status: P.dry ? 'dry' : 'uploaded', stoppedBefore: P.dry ? 'choosing the files' : undefined, commits});
}`,
};

// the steps the plan panel shows in CONNECT AI Browser, the same names the bodies mark with step()
export function stepPlan(kind, p = {}) {
  const open = {'new-form': 'github.com/new 열기', create: 'github.com/new 열기', read: '저장소 열기', about: '저장소 열기', protect: '브랜치 설정 열기', pages: 'Pages 설정 열기', visibility: '설정 열기', secret: '새 시크릿 양식 열기', upload: '저장소 열기'}[kind];
  const rest = {
    'new-form': ['양식 채우기', '화면 찍기 (Create 안 누름)'],
    create: ['양식 채우기', '계획과 같은지 확인', 'Create repository'],
    read: (p.what || []).map((k) => '읽기: ' + k),
    about: ['About 채우기', '저장'],
    protect: ['규칙 채우기', '규칙 만들기'],
    pages: ['Pages 바꾸기', '저장'],
    visibility: ['공개 범위 메뉴 열기', '확인은 직접 (넘겨 드림)'],
    secret: ['이름 넣기', '값은 직접 (넘겨 드림)'],
    upload: (p.groups || []).map((g) => '올리기: ' + (g.dir || '맨 위 폴더')),
  }[kind] || [];
  return open ? [open, ...rest] : rest;
}
export function egoScript(kind, params) {
  if (!BODIES[kind]) throw new Error('no such browser step: ' + kind);
  return wrap(BODIES[kind], {space: spaceName(kind), ...params}, readersSource(), {plan: stepPlan(kind, params)});
}
// tests swap this for a fake browser
export const browser = {run: (kind, params, {log} = {}) => egoRun(egoScript(kind, params), {log})};

// ---------------------------------------------------------------- repo id helpers
export function repoOf(dir, repo) {
  if (repo) { if (!okRepo(repo)) throw new Error('--repo owner/name'); return repo; }
  const remote = (git(dir, 'remote', 'get-url', 'origin').stdout || '').trim();
  const m = /^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(remote);
  if (!m || !okRepo(`${m[1]}/${m[2]}`)) throw new Error('Which repository? --repo owner/name (this folder has no GitHub origin yet)');
  return `${m[1]}/${m[2]}`;
}
// a page the browser could not read (missing, no admin access, GitHub asked to confirm access, error): no plan on a guess
const usable = (rep) => {
  const d = rep.data || {};
  for (const [k, v] of Object.entries(d)) if (v && (v.missing || v.noAccess || v.error || v.sudo)) throw new Error(`The browser could not read ${k} of ${rep.repo.replace(/^[^/]+/, '•••')} (${v.missing ? 'not found' : v.noAccess ? 'no admin access' : v.sudo ? 'GitHub asks you to confirm access: do it in Ego Lite, then run again' : v.error}). Nothing planned.`);
  return d;
};
const tmpShot = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'caidev-shot-')), name + '.png');
const loggedOut = (r) => { if (r.status === 'logged-out') throw new Error(`GitHub is signed out in ${browserLabel()} and the sign-in was not finished. Sign in to GitHub in ${browserLabel()} yourself, then run the same command again.`); };
const fail = (r) => { if (r.status === 'error') { (r.owners || []).forEach((o) => hideName(o)); } if (r.status === 'error') throw new Error(r.error + (r.owners ? `\n  Owners you can use: ${r.owners.join(', ')}` : '')); };

// ---------------------------------------------------------------- create (plan: filled form; approve: Create + push)
export async function planCreateWeb(dir, name, {pub = false, description = '', owner = null, log = () => {}, leaveOpen = false} = {}) {
  dir = path.resolve(dir);
  if (!NAME_RE.test(name || '')) throw new Error('Repository name: letters, numbers, - _ . (up to 100)');
  if (owner && !OWNER_RE.test(owner)) throw new Error('--owner: a GitHub user or organization name');
  if (String(description).length > 350) throw new Error('Description: 350 characters at most (GitHub\'s limit)');
  if (/[\r\n]/.test(description)) throw new Error('Description: one line');
  if (git(dir, 'remote', 'get-url', 'origin').status === 0) throw new Error(`This folder already has origin: ${git(dir, 'remote', 'get-url', 'origin').stdout.trim()}. To push to it: github push`);
  const b = (git(dir, 'branch', '--show-current').stdout || '').trim();
  if (!b || git(dir, 'rev-parse', '--verify', '-q', `refs/heads/${b}`).status !== 0) throw new Error('No branch with a commit here (detached, or nothing committed yet). Commit on a branch first.');
  const out = checkOutgoing(dir, `refs/heads/${b}`);
  if (out.length) throw Object.assign(new Error(`Not planned: the commits that would go out contain ${out.map((x) => x.code + ' ' + x.file).join(', ')}.`), {check: {findings: out}});
  const c = check(dir);
  if (c.stop) throw Object.assign(new Error(`Not planned: check found ${c.stop} thing(s) to fix first (run: check).`), {check: c});
  const visibility = pub ? 'public' : 'private';
  const shot = tmpShot('new-form');
  log(`  ${browserLabel()}   filling github.com/new (Create is not clicked)`);
  const r = await browser.run('new-form', {owner, name, description, visibility, shot, leaveOpen}, {log});
  loggedOut(r); fail(r);
  const f = r.form;
  hideName(f.owner);
  if (f.nameOk === false) throw new Error(`GitHub says: ${f.nameMessage}. Pick another name.`);
  if (f.nameOk !== true) throw new Error('GitHub did not say yet whether the name is free (slow page). Run the same command again.');
  if (f.visibility !== visibility) throw new Error(`The form shows ${f.visibility}, not ${visibility}. Nothing planned.`);
  hideName(f.owner);
  const push = pushRoute({cwd: dir});
  const url = `${GH}/${f.owner}/${name}`;
  const total = Number(git(dir, 'rev-list', '--count', `refs/heads/${b}`).stdout.trim() || 0);
  const files = git(dir, 'ls-files').stdout.split('\n').filter(Boolean);
  const lines = [
    pub ? 'PUBLIC: anyone can see the code and its whole history.' : 'private: only you, and people you add, can see it.',
    `the form in ${browserLabel()}: owner ${f.owner}, name ${f.name}, ${f.visibility}, ${f.template}, README off, ${f.gitignore}, ${f.license}${f.description ? ', description set' : ''}`,
    `GitHub says: ${f.nameMessage || 'name not checked yet'}`,
    `on approve: ${browserLabel()} fills the same form, checks it is still this, and only then clicks Create repository`,
    push.route === 'none' ? `then nothing is pushed: git cannot sign in to GitHub yet (see below)` : `then git push ${b}: ${total} commit${total === 1 ? '' : 's'}, ${files.length} files. Sign-in: ${push.say}`,
    '.env stays on this computer (.gitignore)',
  ];
  if (push.route === 'none') lines.push(...GCM_HELP, `Or, for a tiny project: github upload --via ego (${WEB_LIMITS.files} files, 25 MB at most)`);
  const commands = [['ego-step', 'create', '--owner', f.owner, '--name', name, '--visibility', visibility, ...(description ? ['--description', description] : [])], ['git', 'remote', 'add', 'origin', `${url}.git`]];
  if (push.route !== 'none') commands.push(['git', 'push', '-u', 'origin', `refs/heads/${b}:refs/heads/${b}`]);
  const plan = makePlan(dir, {kind: 'repo', title: `new ${pub ? 'PUBLIC' : 'private'} GitHub repository ${name}${push.route === 'none' ? '' : ' + push ' + b} (in your browser)`, where: `${GH}/${f.owner}/${name}`, lines, commands,
    files: fs.existsSync(shot) ? {'form.png': fs.readFileSync(shot)} : {}});
  return {plan, form: f, push, shot: fs.existsSync(shot) ? shot : null};
}

// ---------------------------------------------------------------- read (Actions, issues, PRs, Dependabot, settings ...)
export const READ_ALL = ['about', 'settings', 'branches', 'actions', 'issues', 'pulls', 'dependabot', 'pages', 'secrets'];
export async function readWeb(dir, {repo, what = READ_ALL, log = () => {}, shot = false} = {}) {
  dir = path.resolve(dir);
  repo = repoOf(dir, repo);
  const r = await browser.run('read', {repo, what, shot: shot ? tmpShot('read') : null}, {log});
  loggedOut(r); fail(r);
  if (r.login) hideName(r.login);
  const report = {at: new Date().toISOString(), repo, via: 'ego', browser: browserLabel(), data: clean(r.data)};
  const f = path.join(dir, '.connect-ai-dev', 'github-web.json');
  if (fs.existsSync(path.join(dir, '.git')) || fs.existsSync(path.join(dir, '.connect-ai-dev'))) { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, JSON.stringify(report, null, 2) + '\n'); report.file = path.join('.connect-ai-dev', 'github-web.json'); }
  report.shot = r.shot || null;
  return report;
}

// the read, in the shape `care` already uses for gh (runs, issues), so care works without gh
export function forCare(report) {
  const d = report.data || {};
  const runs = (d.actions?.runs || []).map((x, i) => ({databaseId: Number(/runs\/(\d+)/.exec(x.url)?.[1] || i), conclusion: x.conclusion, status: x.status, workflowName: x.workflowName || x.title || 'workflow', headBranch: x.headBranch || '?', createdAt: x.createdAt || '', url: x.url}));
  const issues = (d.issues?.items || []).map((x) => ({number: x.number, title: x.title, labels: [], url: x.url}));
  // a page that could not be read is not "nothing wrong": care says it could not see it
  const unavailable = ['actions', 'issues'].filter((k) => !d[k] || d[k].error || d[k].missing || d[k].noAccess);
  return {runs, issues, pulls: d.pulls?.items || [], dependabot: d.dependabot || null, read: report.at, repo: report.repo, unavailable, browser: report.browser};
}

// ---------------------------------------------------------------- change plans (each runs only on approve)
const step = (kind, args) => ['ego-step', kind, ...args];
export async function planAboutWeb(dir, {repo, description = null, topics = [], log = () => {}} = {}) {
  repo = repoOf(dir, repo);
  if (description !== null && (description.length > 350 || /[\r\n]/.test(description))) throw new Error('Description: one line, 350 characters at most');
  const bad = topics.filter((t) => !/^[a-z0-9][a-z0-9-]{0,49}$/.test(t));
  if (bad.length) throw new Error(`Topics are lowercase letters, numbers and -, up to 50: ${bad.join(', ')}`);
  if (description === null && !topics.length) throw new Error('--description "..." and/or --topics a,b');
  const now = usable(await readWeb(dir, {repo, what: ['about'], log})).about || {};
  const add = topics.filter((t) => !(now.topics || []).includes(t));
  if ((description === null || description === now.description) && !add.length) throw new Error('GitHub already shows exactly that. Nothing to plan.');
  return makePlan(dir, {kind: 'about', title: `About box of ${repo} (in your browser)`, where: `${GH}/${repo}`, needsCheck: false,
    lines: [...(description !== null ? [`description now: ${now.description || '(empty)'}`, `description new: ${description || '(empty)'}`] : []), ...(add.length ? [`topics add: ${add.join(', ')}  (now: ${(now.topics || []).join(', ') || 'none'})`] : []), 'topics are only added; removing one stays yours'],
    commands: [step('about', ['--repo', repo, ...(description !== null ? ['--description', description] : []), ...(add.length ? ['--add', add.join(',')] : []), '--expect-description', now.description || ''])]});
}

export async function planProtectWeb(dir, {repo, branch = 'main', log = () => {}} = {}) {
  repo = repoOf(dir, repo);
  if (!BRANCH_RE.test(branch)) throw new Error('branch name');
  const now = usable(await readWeb(dir, {repo, what: ['settings', 'branches'], log}));
  if (now.branches?.classic?.includes(branch)) throw new Error(`${branch} is already protected by a rule. Nothing to plan.`);
  const ci = fs.existsSync(path.join(dir, '.github', 'workflows', 'ci.yml'));
  return makePlan(dir, {kind: 'protect', title: `protect ${branch} of ${repo} (in your browser)`, where: `${GH}/${repo}/settings/branches`, needsCheck: false,
    lines: ['changes go in through pull requests; you can merge your own (no approvals needed)', ci ? 'the CI check ci-ok must pass, once it has run on GitHub in the last week (else it is added later)' : 'no CI workflow here, so no required check', 'no force push, no deleting the branch',
      now.branches?.needsUpgrade ? 'GitHub says this private repository needs a paid plan for rules: the step will stop and change nothing' : now.settings?.visibility === 'private' ? 'a private repository on a free personal plan may not allow rules; then nothing changes' : 'GitHub Settings > Branches > Add classic branch protection rule'],
    commands: [step('protect', ['--repo', repo, '--branch', branch, ...(ci ? ['--check', 'ci-ok'] : [])])]});
}

export async function planPagesWeb(dir, {repo, on = true, branch = 'main', folder = '/', log = () => {}} = {}) {
  repo = repoOf(dir, repo);
  if (!['/', '/docs'].includes(folder)) throw new Error('--folder / or /docs');
  if (!BRANCH_RE.test(branch)) throw new Error('branch name');
  const now = usable(await readWeb(dir, {repo, what: ['settings', 'pages'], log}));
  const p = now.pages || {};
  if (on && p.enabled) throw new Error(`Pages is already on${p.live ? ': ' + p.live : ''}. Nothing to plan.`);
  if (!on && !p.live && !p.canUnpublish) throw new Error('Pages is already off. Nothing to plan.');
  return makePlan(dir, {kind: 'pages', title: `GitHub Pages ${on ? 'ON' : 'OFF'} for ${repo} (in your browser)`, where: `${GH}/${repo}/settings/pages`, needsCheck: on,
    lines: on ? [`publish ${branch} ${folder} as a website`, now.settings?.visibility === 'private' ? 'private repository: Pages needs a paid plan on a personal account, and the SITE is public even when the code is not' : 'the site is public: everything in that folder can be read by anyone', 'check runs first: no keys in what gets published'] : [`unpublish ${p.live || 'the site'} (GitHub's Unpublish site button)`, 'the code stays; only the website goes down'],
    commands: [step('pages', ['--repo', repo, on ? '--on' : '--off', ...(on ? ['--branch', branch, '--folder', folder] : [])])]});
}

export async function planVisibilityWeb(dir, {repo, to, log = () => {}} = {}) {
  repo = repoOf(dir, repo);
  if (!['public', 'private'].includes(to)) throw new Error('github web visibility public|private');
  const now = usable(await readWeb(dir, {repo, what: ['settings'], log})).settings || {};
  if (now.visibility === to) throw new Error(`${repo} is already ${to}. Nothing to plan.`);
  let other = false;
  try { other = repoOf(dir).toLowerCase() !== repo.toLowerCase(); } catch { other = true; }
  if (to === 'public' && other) throw new Error(`This folder is not ${repo}, so the kit cannot look through its history for keys. Run it inside that repository's folder.`);
  if (to === 'public') { const out = checkOutgoing(dir, 'HEAD'); if (out.length) throw Object.assign(new Error(`Not planned: the history that would become public contains ${out.map((x) => x.code).join(', ')}. Rotate that key first; the history keeps it.`), {check: {findings: out}}); }
  const loud = to === 'public'
    ? ['!!! PUBLIC: anyone on the internet can read ALL the code and ALL of its history, every old commit included.', '!!! A key that was EVER committed becomes public too, even if a later commit removed it.', '!!! Stars, watchers and forks start from here; making it private again later does not take back copies.']
    : ['!!! PRIVATE: people lose access; stars and watchers can be lost; forks of a public repo stay public.', '!!! GitHub Pages on a free personal plan goes down when the repo turns private.'];
  return makePlan(dir, {kind: 'visibility', title: `make ${repo} ${to.toUpperCase()} (you confirm in the browser)`, where: `${GH}/${repo}/settings`, needsCheck: to === 'public',
    lines: [...loud, `now: ${now.visibility || 'unknown'}`, `on approve: ${browserLabel()} opens Settings > Change visibility and hands the page to you; GitHub asks YOU to confirm, the kit never confirms it`],
    commands: [step('visibility', ['--repo', repo, '--to', to])]});
}

// not a plan: the kit fills only the NAME and hands the page to you. The value goes from your clipboard to GitHub.
export async function openSecretWeb(dir, {repo, name, log = () => {}} = {}) {
  repo = repoOf(dir, repo);
  name = String(name || '').toUpperCase();
  if (!SECRET_RE.test(name)) throw new Error('Secret name: letters, numbers and _, not starting with a number or GITHUB_ (for example VERCEL_TOKEN)');
  const r = await browser.run('secret', {repo, name: name.toUpperCase()}, {log});
  loggedOut(r); fail(r);
  return r;
}

// ---------------------------------------------------------------- web upload, the fallback for tiny projects with no git sign-in
export function uploadSet(dir) {
  dir = path.resolve(dir);
  const head = git(dir, 'rev-parse', 'HEAD').stdout.trim();
  if (!head) throw new Error('Nothing committed yet. github create makes the first commit.');
  const files = git(dir, 'ls-files', '-z').stdout.split('\0').filter(Boolean);
  const sized = files.map((f) => ({f, n: fs.existsSync(path.join(dir, f)) ? fs.statSync(path.join(dir, f)).size : -1}));
  const why = [];
  if (!files.length) why.push('no files in the commit');
  // the browser upload cannot make folders that are not on GitHub yet: top-folder files only, folders go with git push
  const nested = files.filter((f) => f.includes('/'));
  if (nested.length) why.push(`${nested.length} file(s) in folders (${nested.slice(0, 3).join(', ')}${nested.length > 3 ? ' ...' : ''}): the browser upload only does top-folder files here. Use git push (Git Credential Manager).`);
  if (sized.some((x) => x.n < 0)) why.push('some committed files are missing on disk (commit or restore them first)');
  if (files.length > WEB_LIMITS.files) why.push(`${files.length} files: the browser takes ${WEB_LIMITS.files} at most per upload. Use git push (Git Credential Manager).`);
  const big = sized.filter((x) => x.n > WEB_LIMITS.fileBytes);
  if (big.length) why.push(`${big.map((x) => x.f).join(', ')} over 25 MB: GitHub refuses files that big in the browser`);
  const total = sized.reduce((a, x) => a + Math.max(0, x.n), 0);
  if (total > WEB_LIMITS.totalBytes) why.push(`${(total / 1048576).toFixed(1)} MB in all: over the 25 MB the kit sends through the browser. Use git push.`);
  // a link can point outside the project and a submodule is another repository: the browser would send something else
  const odd = git(dir, 'ls-files', '-s', '-z').stdout.split('\0').filter((l) => /^(120000|160000) /.test(l)).map((l) => l.split('\t')[1]);
  if (odd.length) why.push(`${odd.join(', ')}: a symlink or submodule; the browser would send the file it points to. Use git push.`);
  if (git(dir, 'status', '--porcelain', '--untracked-files=no').stdout.trim()) why.push('changed files are not committed: commit first, so what goes up is exactly a commit');
  const groups = new Map();
  for (const f of files) { const d = path.posix.dirname(f) === '.' ? '' : path.posix.dirname(f); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(f); }
  const order = [...groups.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
  return {head, files, total, why, groups: order.map((d) => ({dir: d, files: groups.get(d)}))};
}

export async function planUploadWeb(dir, {repo, branch = 'main', log = () => {}} = {}) {
  dir = path.resolve(dir);
  repo = repoOf(dir, repo);
  const u = uploadSet(dir);
  if (u.why.length) throw new Error('Not planned for the browser:\n  ' + u.why.join('\n  '));
  const c = check(dir);
  if (c.stop) throw Object.assign(new Error(`Not planned: check found ${c.stop} thing(s) to fix first (run: check).`), {check: c});
  const out = checkOutgoing(dir, 'HEAD');
  if (out.length) throw Object.assign(new Error(`Not planned: the commits contain ${out.map((x) => x.code + ' ' + x.file).join(', ')}.`), {check: {findings: out}});
  if (u.files.some((f) => /(^|\/)\.env(\.|$)/.test(f) && !/\.example$/.test(f))) throw new Error('A .env file is committed. Take it out of git first.');
  return makePlan(dir, {kind: 'upload', title: `upload ${u.files.length} files to ${repo} ${branch} (in your browser)`, where: `${GH}/${repo}/tree/${branch}`,
    lines: [`exactly the files of commit ${u.head.slice(0, 12)} (git ls-files): ${(u.total / 1024).toFixed(0)} kB, .gitignore respected, .env never`, `1 commit on GitHub (top folder only; files in folders go with git push)`,
      'GitHub makes NEW commits: your local history and GitHub\'s differ afterwards. From then on, git push needs a git sign-in (Git Credential Manager).', `browser limits: ${WEB_LIMITS.files} files, 25 MB per file`],
    commands: [step('upload', ['--repo', repo, '--branch', branch, '--head', u.head])]});
}

// ---------------------------------------------------------------- the approve side: `ego-step <kind> ...` (bin/ego-step.mjs)
export async function runStep(kind, a, {dir = process.cwd(), log = console.log} = {}) {
  // --dry (approve --rehearse): everything up to the click that would change GitHub, then stop
  const B = (k, p) => browser.run(k, {...p, dry: !!a.dry, shot: a.dry ? tmpShot('rehearse-' + k) : p.shot}, {log});
  const need = (k) => { if (!a[k] || a[k] === true) throw new Error(`ego-step ${kind}: --${k} missing`); return a[k]; };
  // every value is checked again here, not only when the plan was made
  if (a.repo !== undefined && !okRepo(a.repo)) throw new Error('ego-step: --repo owner/name');
  if (a.owner !== undefined && !OWNER_RE.test(String(a.owner))) throw new Error('ego-step: --owner');
  if (a.name !== undefined && !NAME_RE.test(String(a.name))) throw new Error('ego-step: --name');
  if (a.visibility !== undefined && !['private', 'public'].includes(a.visibility)) throw new Error('ego-step: --visibility private|public');
  if (a.to !== undefined && !['private', 'public'].includes(a.to)) throw new Error('ego-step: --to private|public');
  if (a.branch !== undefined && !BRANCH_RE.test(String(a.branch))) throw new Error('ego-step: --branch');
  if (a.check !== undefined && !CHECK_RE.test(String(a.check))) throw new Error('ego-step: --check');
  if (a.folder !== undefined && !['/', '/docs'].includes(a.folder)) throw new Error('ego-step: --folder / or /docs');
  if (kind === 'pages' && !!a.on === !!a.off) throw new Error('ego-step pages: --on or --off');
  if (a.add !== undefined && (a.add === true || !String(a.add).split(',').every((t) => /^[a-z0-9][a-z0-9-]{0,49}$/.test(t)))) throw new Error('ego-step: --add topics');
  let r;
  if (kind === 'create') r = await B('create', {owner: need('owner'), name: need('name'), visibility: need('visibility'), description: a.description || '', shot: tmpShot('created')});
  else if (kind === 'about') r = await B('about', {repo: need('repo'), description: a.description ?? null, add: a.add ? String(a.add).split(',') : [], expect: {description: a['expect-description'] || ''}});
  else if (kind === 'protect') r = await B('protect', {repo: need('repo'), branch: a.branch || 'main', check: a.check || null});
  else if (kind === 'pages') r = await B('pages', {repo: need('repo'), on: !!a.on, branch: a.branch || 'main', folder: a.folder || '/'});
  else if (kind === 'visibility') r = await B('visibility', {repo: need('repo'), to: need('to')});
  else if (kind === 'upload') {
    const u = uploadSet(dir);
    if (u.head !== need('head')) throw new Error('HEAD moved after the plan. Nothing uploaded.');
    if (u.why.length) throw new Error(u.why.join('; '));
    r = await B('upload', {repo: need('repo'), branch: a.branch || 'main', message: `Upload from ${u.head.slice(0, 7)}`, groups: u.groups.map((g) => ({dir: g.dir, files: g.files.map((f) => path.join(path.resolve(dir), f))}))});
  } else throw new Error('ego-step: create | about | protect | pages | visibility | upload');
  loggedOut(r); fail(r);
  return r;
}
