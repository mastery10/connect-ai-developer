// What the terminal shows is often filmed or pasted into a chat. By default the kit hides who you are:
// your home folder becomes ~, your computer's user name and your GitHub account name become •••,
// and the name part of an e-mail address is hidden. `--show` (or CONNECT_AI_SHOW=1) prints everything as is.
import os from 'node:os';

const names = new Set();
let user = '';
try { user = os.userInfo().username || ''; } catch {}
const home = os.homedir();

export const showAll = () => process.argv.includes('--show') || process.env.CONNECT_AI_SHOW === '1';
// a name we learned at run time (the GitHub login) that should not appear on screen
export function hideName(n) { if (n && String(n).length >= 2) names.add(String(n)); }
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function redact(text) {
  let s = String(text);
  if (showAll()) return s;
  if (home && home.length > 1) s = s.split(home).join('~');
  // long names anywhere (also inside folder names), short ones only as a whole word
  for (const n of [...names, user].filter((x) => x && x.length >= 3)) s = s.replace(n.length >= 5 ? new RegExp(esc(n), 'gi') : new RegExp(`(?<![\\w-])${esc(n)}(?![\\w-])`, 'gi'), '•••');
  // e-mail addresses: keep the domain, hide the name
  s = s.replace(/(?<![\w.+-])[\w.+-]+@([\w-]+\.[\w.-]+)/g, '•••@$1');
  return s;
}

// keys and passwords that can show up in test output, CI logs or error text: cut before anything is saved or shown
const SECRET = [
  /\b(?:sk|rk|pk)_(?:test|live)_[A-Za-z0-9]{8,}/g, /\b(?:test|live)_(?:sk|ck|gsk)_[A-Za-z0-9]{8,}/g, /\bwhsec_[A-Za-z0-9+/=]{8,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g, /\bgithub_pat_[A-Za-z0-9_]{20,}/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, /\bpolar_(?:oat|pat|whs)_[A-Za-z0-9]{8,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];
export function scrub(text) {
  let s = redact(text);
  for (const re of SECRET) s = s.replace(re, '[hidden key]');
  // user:password@ inside connection strings
  s = s.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)([^\s:@/]+):([^\s@/]+)@/gi, '$1$2:[hidden]@');
  s = s.replace(/\b([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|API_KEY)[A-Z0-9_]*)=([^\s'"]{6,})/g, '$1=[hidden]');
  return s;
}
