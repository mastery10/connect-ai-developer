// Writes keys into a project's .env without ever showing them: every console recipe, API step and CLI read
// that gets a key ends here. What comes back is the name, a mask (prefix and length) and what happened; never a value.
// Live payment keys are refused (test mode only), the file stays owner-only (0600), and .env is kept out of git.
import fs from 'node:fs';
import path from 'node:path';
import {classifyKey, mask} from '../templates/service/lib/env.mjs';

const NAME = /^[A-Z][A-Z0-9_]{1,63}$/;

// a value as one .env line: plain when it is plain, double-quoted otherwise (no newlines at all)
const quote = (v) => (/^[\w@%+=:,./-]*$/.test(v) ? v : JSON.stringify(v));

// entries: {NAME: value}. opts.allowLive is never set by the kit itself; it exists for the owner's own scripts.
export function putEnv(file, entries, {allowLive = false} = {}) {
  file = path.resolve(file);
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const out = [];
  for (const [k, raw] of Object.entries(entries)) {
    const v = String(raw ?? '');
    if (!NAME.test(k)) { out.push({name: String(k).slice(0, 64), status: 'refused', why: 'not an env name'}); continue; }
    if (/[\r\n\0]/.test(v)) { out.push({name: k, status: 'refused', why: 'value has a line break'}); continue; }
    const c = classifyKey(v);
    if (c.mode === 'live' && !allowLive) { out.push({name: k, mask: mask(v), status: 'refused', why: `a LIVE ${c.provider} key: test mode only`}); continue; }
    const re = new RegExp(`^[ \\t]*(?:#[ \\t]*)?(?:export[ \\t]+)?${k}[ \\t]*=.*$`, 'm');
    const cur = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${k}[ \\t]*=(.*)$`, 'm').exec(text);
    const curV = cur ? cur[1].trim().replace(/^"(.*)"$/, '$1') : null;
    if (curV === v) { out.push({name: k, mask: mask(v), status: 'same'}); continue; }
    const line = `${k}=${quote(v)}`;
    text = re.test(text) ? text.replace(re, () => line) : text + (text && !text.endsWith('\n') ? '\n' : '') + line + '\n';
    out.push({name: k, mask: mask(v), status: curV ? 'replaced' : 'written'});
  }
  if (out.some((x) => x.status === 'written' || x.status === 'replaced')) {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, text, {mode: 0o600});
    fs.renameSync(tmp, file);
    try { fs.chmodSync(file, 0o600); } catch {}
    // the ops file lives in the kit's own folder: that whole folder stays out of git
    if (path.basename(path.dirname(file)) === '.connect-ai-dev') ignoreEnv(path.dirname(path.dirname(file)), '.connect-ai-dev/');
    else ignoreEnv(path.dirname(file), path.basename(file));
  }
  return out;
}

// which names a .env has a value for (names only)
export function envNames(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(\S.*)?$/.exec(l)).filter((m) => m && m[2] && !/^""$|^''$/.test(m[2].trim())).map((m) => m[1]);
}

// .env (and the ops file) never go to git: add the line when the project has a .gitignore or is a git repo
export function ignoreEnv(dir, name = '.env') {
  const gi = path.join(dir, '.gitignore');
  if (!fs.existsSync(gi) && !fs.existsSync(path.join(dir, '.git'))) return;
  const cur = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
  const lines = cur.split(/\r?\n/).map((l) => l.trim());
  const bare = name.replace(/\/$/, '');
  if ([name, '/' + name, bare, '/' + bare].some((x) => lines.includes(x)) || (name === '.env' && lines.includes('.env*'))) return;
  fs.writeFileSync(gi, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + name + '\n');
}

// one line for the screen: NAME sk_test_•••(107) written
export const envLine = (r) => `${r.name.padEnd(24)} ${r.mask || ''}  ${r.status}${r.why ? ': ' + r.why : ''}`;
