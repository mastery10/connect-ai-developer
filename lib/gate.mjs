// The approval gate. Anything that leaves this computer (push, new repo, PR, issue, release, merge, deploy)
// is first written down as a plan: what happens, where, which commit, the exact commands.
// It runs only on `approve <id>`, only if the project is still exactly as it was when the plan was shown,
// and only within 30 minutes. Commands run without a shell, one by one, and every run is logged.
//
// What this protects against: a step running before you saw it, or running on something that changed after you saw it.
// It is not a lock against a hostile program on your own computer; your GitHub / Vercel / Google logins stay yours.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {check} from './check.mjs';
import {gold, dimmed, white, soft, width, wrap} from './banner.mjs';
import {redact, showAll} from './privacy.mjs';

export const TTL_MIN = 30;
const NEVER = [
  [/^--force$|^-f$|^--force-with-lease|^--mirror$|^--delete$|^-d$/, 'force push, mirror and remote delete are never planned'],
  [/^\+/, 'a "+" refspec is a force push'],
  [/^--admin$/, 'merging past branch protection (--admin) is never planned'],
  [/^--no-verify$/, 'skipping hooks is never planned'],
];

const home = (dir) => path.join(dir, '.connect-ai-dev');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
// the exact plan you were shown: its commands, where, and the attached texts
export const planHash = (p) => sha(JSON.stringify([p.id, p.kind, p.title, p.where, p.lines, p.commands, p.attachments || {}, p.expires, p.fp]));
const sh = (cmd, args, cwd) => spawnSync(cmd, args, {cwd, encoding: 'utf8'});

// the state a plan is tied to: commit, branch, every changed or new file (by content), and the remote
export function fingerprint(dir) {
  const head = sh('git', ['rev-parse', 'HEAD'], dir);
  if (head.status !== 0) {
    // not a git repo (or no commit yet): hash the files instead
    // (names, sizes and times; at most 20,000 entries so a big folder stays fast)
    const h = crypto.createHash('sha256');
    let n = 0;
    const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) { if (n++ > 20000 || ['node_modules', '.git', '.connect-ai-dev', 'data'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.isFile()) { const st = fs.statSync(p); h.update(`${path.relative(dir, p)}\0${st.size}\0${st.mtimeMs}\0`); } } };
    walk(dir);
    return {head: null, branch: null, remote: null, state: h.digest('hex')};
  }
  // paths from git status are relative to the repository root, so read files from there
  const top = sh('git', ['rev-parse', '--show-toplevel'], dir).stdout.trim() || dir;
  const own = path.relative(top, path.join(dir, '.connect-ai-dev')).split(path.sep).join('/') + '/';
  // the kit's own folder (.connect-ai-dev/: plans and the log) never counts as a change
  const entries = sh('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], top).stdout.split('\0').filter((e) => e && !e.slice(3).startsWith(own) && !e.slice(3).startsWith('.connect-ai-dev/'));
  const h = crypto.createHash('sha256').update(entries.join('\0'));
  for (const ent of entries) {
    const f = ent.slice(3);
    try { const p = path.join(top, f); if (fs.statSync(p).isFile()) h.update(f + '\0').update(fs.readFileSync(p)); } catch {}
  }
  // every local branch and tag, and where origin fetches and pushes: a plan for one branch notices a change to any
  h.update(sh('git', ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/tags'], top).stdout);
  return {
    head: head.stdout.trim(),
    branch: sh('git', ['branch', '--show-current'], dir).stdout.trim() || null,
    remote: [sh('git', ['remote', 'get-url', 'origin'], dir).stdout.trim(), sh('git', ['remote', 'get-url', '--push', 'origin'], dir).stdout.trim()].filter(Boolean).join(' | ') || null,
    state: h.digest('hex'),
  };
}

export function refuseArgs(commands) {
  for (const [bin, ...args] of commands) {
    if (bin === 'git' && args[0] === 'push') for (const a of args) for (const [re, why] of NEVER) if (re.test(a)) return why;
    if (bin === 'gh') for (const a of args) if (/^--admin$/.test(a)) return NEVER[2][1];
    for (const a of args) if (/^--no-verify$/.test(a)) return NEVER[3][1];
  }
  return null;
}

// make a plan. kind: push | repo-create | pr | issue | release | pr-merge | deploy | run
export function makePlan(dir, {kind, title, where, lines = [], commands, files = {}, needsCheck = true, now = Date.now()}) {
  dir = path.resolve(dir);
  const bad = refuseArgs(commands);
  if (bad) throw new Error(`Not planned: ${bad}.`);
  if (needsCheck) {
    const c = check(dir);
    if (c.stop) throw Object.assign(new Error(`Not planned: check found ${c.stop} thing${c.stop === 1 ? '' : 's'} to fix first (run: check).`), {check: c});
  }
  const id = kind.replace(/[^a-z]/g, '').slice(0, 8) + '-' + crypto.randomBytes(3).toString('hex');
  fs.mkdirSync(path.join(home(dir), 'pending'), {recursive: true});
  ensureIgnored(dir);
  // text the commands read from (PR body, release notes) is saved next to the plan, so what you read is what is sent
  const saved = {};
  for (const [name, text] of Object.entries(files)) { const f = path.join(home(dir), 'pending', `${id}.${name}`); fs.writeFileSync(f, text); saved[name] = f; }
  const cmds = commands.map((c) => c.map((a) => (typeof a === 'object' && a.file ? saved[a.file] : a)));
  const attachments = Object.fromEntries(Object.entries(saved).map(([k, f]) => [k, sha(fs.readFileSync(f))]));
  const plan = {id, kind, title, where, lines, commands: cmds, attachments, created: new Date(now).toISOString(), expires: new Date(now + TTL_MIN * 60000).toISOString(), fp: fingerprint(dir)};
  fs.writeFileSync(path.join(home(dir), 'pending', id + '.json'), JSON.stringify(plan, null, 2));
  log(dir, {at: plan.created, id, kind, event: 'planned', title, where, head: plan.fp.head});
  return plan;
}

export function ensureIgnored(dir) {
  const gi = path.join(dir, '.gitignore');
  const line = '.connect-ai-dev/';
  const cur = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
  if (!cur.split(/\r?\n/).some((l) => l.trim() === line || l.trim() === '.connect-ai-dev')) fs.writeFileSync(gi, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + line + '\n');
}

// the plan as a card: what happens, where, which commit, the exact commands, how long it stays valid.
// Made to be read on a screen (or on camera): your home folder, user name and GitHub account are hidden unless --show.
export function printPlan(p, out = console.log) {
  const cols = process.stdout.columns || +process.env.COLUMNS || 88;
  const W = Math.max(56, Math.min(cols - 6, 92)); // inside the frame
  const hide = (t) => (showAll() ? String(t) : redact(String(t)).replace(/(github\.com[/:])(?!•••)[\w.-]+(?=\/)/g, '$1•••'));
  const fr = (t) => gold(t);
  const rows = [];
  const put = (t = '') => rows.push(t);
  const field = (label, text, paint = (x) => x) => {
    const lines = wrap(hide(text), W - 12);
    lines.forEach((l, i) => put(`  ${i ? ' '.repeat(8) : dimmed(label.padEnd(8))}${paint(l)}`));
  };
  put();
  for (const l of wrap(hide(p.title), W - 4)) put('  ' + white(l));
  for (const l of wrap(hide(p.where), W - 4)) put('  ' + soft(l));
  put();
  p.lines.forEach((l, i) => field(i ? '' : 'what', l));
  if (p.fp.head) field('commit', `${p.fp.head.slice(0, 12)}${p.fp.branch ? '  on ' + p.fp.branch : ''}`);
  p.commands.forEach((c, i) => field(i ? '' : 'runs', c.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : JSON.stringify(a))).join(' '), white));
  const until = new Date(p.expires).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
  if (p.attachments && p.attachments['form.png']) field('look', `.connect-ai-dev/pending/${p.id}.form.png (the filled form)`);
  field('valid', `${TTL_MIN} min, until ${until}, and only if nothing in the project changes`);
  field('code', planHash(p).slice(0, 6), gold);
  put();
  const head = ` PLAN  ${p.id} `, tail = ' waiting for your OK ';
  out('  ' + fr('╭─') + white(head) + fr('─'.repeat(Math.max(2, W - width(head) - width(tail) - 2))) + dimmed(tail) + fr('─╮'));
  for (const r of rows) out('  ' + fr('│') + r + ' '.repeat(Math.max(0, W - width(r))) + fr('│'));
  out('  ' + fr('╰' + '─'.repeat(W) + '╯'));
}

export const pendingDir = (dir) => path.join(home(path.resolve(dir)), 'pending');
export function listPending(dir) {
  const d = pendingDir(dir);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))).sort((a, b) => a.created.localeCompare(b.created));
}
function load(dir, id) {
  if (!/^[a-z]{1,8}-[0-9a-f]{6}$/.test(String(id))) throw new Error('No such plan id.');
  const f = path.join(pendingDir(dir), id + '.json');
  if (!fs.existsSync(f)) throw new Error(`No pending plan ${id}. See: pending`);
  return {f, plan: JSON.parse(fs.readFileSync(f, 'utf8'))};
}
function done(dir, id, status) {
  const d = pendingDir(dir);
  const to = path.join(home(path.resolve(dir)), 'done');
  fs.mkdirSync(to, {recursive: true});
  for (const f of fs.readdirSync(d).filter((x) => x.startsWith(id + '.'))) fs.renameSync(path.join(d, f), path.join(to, f.replace(id, `${id}.${status}`).replace(/\.running$/, '.json')));
}
function log(dir, entry) { fs.mkdirSync(home(dir), {recursive: true}); fs.appendFileSync(path.join(home(dir), 'log.jsonl'), JSON.stringify(entry) + '\n'); }

export function reject(dir, id) { dir = path.resolve(dir); load(dir, id); done(dir, id, 'rejected'); log(dir, {at: new Date().toISOString(), id, event: 'rejected'}); }

// run an approved plan. `run` is injectable for tests.
// `ego-step` is the kit's own browser step (bin/ego-step.mjs, through your browser: ELDO or Ego Lite); everything else is the named program
const EGO_STEP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'ego-step.mjs');
// `dev-step` is the kit's own step for everything that is not git or gh: console recipes, payment APIs, DNS, mail, CLI reads
const DEV_STEP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'dev-step.mjs');
export const KIT_STEPS = ['ego-step', 'dev-step'];
// ego-step gets the id of the plan being run: it refuses to change GitHub for a plan that is not running right now.
// git's own output (it prints the remote address) goes through the same name hiding as the plan card.
export const realRun = (bin, args, cwd, {plan} = {}) => {
  if (bin === 'ego-step' || bin === 'dev-step') return spawnSync(process.execPath, [bin === 'ego-step' ? EGO_STEP : DEV_STEP, ...args], {cwd, stdio: 'inherit', shell: false, env: {...process.env, CONNECT_AI_PLAN: plan || ''}});
  if (bin !== 'git') return spawnSync(bin, args, {cwd, stdio: 'inherit', shell: false});
  const r = spawnSync(bin, args, {cwd, stdio: ['inherit', 'pipe', 'pipe'], encoding: 'utf8', shell: false});
  const hide = (t) => (showAll() ? t : redact(t).replace(/(github\.com[/:])(?!•••)[\w.-]+(?=\/)/g, '$1•••'));
  if (r.stdout) process.stdout.write(hide(r.stdout));
  if (r.stderr) process.stderr.write(hide(r.stderr));
  return r;
};

// the exact command line of a running plan (for ego-step's own check)
export function runningPlanHas(dir, id, argv) {
  if (!/^[a-z]{1,8}-[0-9a-f]{6}$/.test(String(id || ''))) return false;
  const f = path.join(pendingDir(dir), id + '.running');
  if (!fs.existsSync(f)) return false;
  try { const p = JSON.parse(fs.readFileSync(f, 'utf8')); return p.commands.some((c) => JSON.stringify(c) === JSON.stringify(argv)); } catch { return false; }
}

export function approve(dir, id, {now = Date.now(), run = realRun, out = console.log, expect} = {}) {
  dir = path.resolve(dir);
  const {f, plan} = load(dir, id);
  const stamp = new Date(now).toISOString();
  // the plan that runs must be byte for byte the plan that was shown
  if (expect && expect !== planHash(plan)) throw new Error(`Plan ${id} is not the one you were shown. Nothing ran.`);
  for (const [k, h] of Object.entries(plan.attachments || {})) { const af = path.join(pendingDir(dir), `${id}.${k}`); if (!fs.existsSync(af) || sha(fs.readFileSync(af)) !== h) throw new Error(`The ${k} text of plan ${id} changed after the plan was made. Nothing ran.`); }
  if (!Array.isArray(plan.commands) || !plan.commands.every((c) => Array.isArray(c) && c.every((a) => typeof a === 'string'))) throw new Error('Plan file is damaged. Nothing ran.');
  const exp = Date.parse(plan.expires), made = Date.parse(plan.created);
  if (!Number.isFinite(exp) || !Number.isFinite(made) || exp - made > TTL_MIN * 60000 || now > exp) { done(dir, id, 'expired'); log(dir, {at: stamp, id, event: 'expired'}); throw new Error(`Plan ${id} expired (${TTL_MIN} min). Make it again so you see it fresh.`); }
  const fp = fingerprint(dir);
  const diff = ['head', 'branch', 'remote', 'state'].filter((k) => fp[k] !== plan.fp[k]);
  if (diff.length) { done(dir, id, 'stale'); log(dir, {at: stamp, id, event: 'refused', changed: diff}); throw new Error(`The project changed after you saw plan ${id} (${diff.join(', ')}). Nothing ran. Make the plan again.`); }
  const bad = refuseArgs(plan.commands);
  if (bad) throw new Error(`Refused: ${bad}.`);
  if (!['issue', 'pr-merge'].includes(plan.kind)) { const c = check(dir); if (c.stop) throw new Error(`Refused: check found ${c.stop} thing(s) to fix. Nothing ran.`); }
  // claim it: only one approve can move the file, a second one finds nothing
  const running = f.replace(/\.json$/, '.running');
  try { fs.renameSync(f, running); } catch { throw new Error(`Plan ${id} is already running or gone.`); }
  log(dir, {at: stamp, id, event: 'approved', kind: plan.kind, title: plan.title, head: plan.fp.head});
  const results = [];
  let afterBrowser = false;
  for (const [bin, ...args] of plan.commands) {
    // a browser step can wait minutes for a sign-in: before git runs after it, the commit and files must still be the ones shown
    if (afterBrowser && bin === 'git') {
      const now2 = fingerprint(dir);
      const moved = ['head', 'branch', 'state'].filter((k) => now2[k] !== plan.fp[k]);
      if (moved.length) { log(dir, {at: new Date().toISOString(), id, event: 'failed', cmd: 'changed during the run', changed: moved}); done(dir, id, 'failed'); throw Object.assign(new Error(`The project changed while the browser step ran (${moved.join(', ')}). ${bin} ${args[0]} did not run.`), {failed: `${bin} ${args[0]}`, done: results.length}); }
    }
    if (KIT_STEPS.includes(bin)) afterBrowser = true;
    out(`  > ${bin} ${args.join(' ')}`);
    const r = run(bin, args, dir, {plan: id});
    results.push({cmd: [bin, ...args].join(' '), status: r.status});
    if (r.error || r.status !== 0) { log(dir, {at: new Date().toISOString(), id, event: 'failed', cmd: bin + ' ' + args[0], status: r.status ?? String(r.error)}); done(dir, id, 'failed'); throw Object.assign(new Error(`${bin} ${args[0]} failed (exit ${r.status ?? r.error?.code}). Later steps did not run.`), {failed: `${bin} ${args[0]}`, done: results.length - 1}); }
  }
  log(dir, {at: new Date().toISOString(), id, event: 'ran', results});
  done(dir, id, 'ran');
  return results;
}
