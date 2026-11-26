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
