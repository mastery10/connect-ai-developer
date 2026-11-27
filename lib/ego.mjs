// The bridge to Ego Lite (ego-browser), the browser you are already signed in to GitHub with.
// Same idea as the other CONNECT AI LAB employees (writer, marketer, image): we write one short script and pipe it
// to `ego-browser nodejs`. Every run makes its OWN new task space (a unique name), works only there, and closes it
// at the end. It never lists, claims, takes over or closes a space it did not create.
// Signed out: the page is handed to you (task.handOff). You sign in yourself, hand it back, and the run goes on.
// The kit never types a password, a code or a token.
import {spawn, spawnSync} from 'node:child_process';
import crypto from 'node:crypto';

const MARK = '__CAIDEV_RESULT__';

let found = null;
export function egoCommand(platform = process.platform) {
  if (process.env.CONNECT_AI_EGO_BIN) return {file: process.env.CONNECT_AI_EGO_BIN, shell: false};
  if (platform !== 'win32') return {file: 'ego-browser', shell: false};
  if (found) return found;
  const hits = (spawnSync('where', ['ego-browser'], {encoding: 'utf8', windowsHide: true}).stdout || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const hit = hits.find((x) => /\.(exe|cmd|bat)$/i.test(x));
  if (hit && /\.exe$/i.test(hit)) return (found = {file: hit, shell: false});
  if (hit) return (found = {file: '"' + hit + '"', shell: true});
  return {file: 'ego-browser', shell: false};
}

// "ego-browser 0.6.3" or null when Ego Lite is not installed
export function egoReady() {
  const c = egoCommand();
  try {
    const r = spawnSync(c.file, ['--version'], {encoding: 'utf8', timeout: 15000, shell: c.shell, windowsHide: true});
    return !r.error && r.status === 0 ? ((r.stdout || '') + (r.stderr || '')).split('\n').map((l) => l.trim()).find((l) => /ego-browser/i.test(l)) || 'ego-browser' : null;
  } catch { return null; }
}

export const spaceName = (what) => `connect-ai-developer ${what} ${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${crypto.randomBytes(2).toString('hex')}`;

// The script that runs inside ego-browser's Node. `body` gets: task, page, P (params), say(...), done(value),
// R (the page readers from ghweb-read.mjs), signIn() (hands the page to you when GitHub shows the sign-in page).
// The space is always closed at the end, except while it is handed to you (then it is yours until you are done).
export function wrap(body, params, readers = '') {
  // a fresh nonce per run: only the line with it is the result (page text that happens to contain the marker is not)
  return `const P = ${JSON.stringify({...params, nonce: crypto.randomBytes(8).toString('hex')})};
let result = null, handedOff = false, clicked = null;
const done = (v) => { result = v; };
const say = (...a) => console.log('[dev]', ...a);
const R = ${readers || '{}'};
const task = await taskSpace(P.space);
say('Ego Lite task space', task.spaceId);
const page = task.page('p1');
const read = (name, arg) => page.evaluate('(' + R[name].toString() + ')(document, location.href, ' + JSON.stringify(arg === undefined ? null : arg) + ')');
// GitHub shows its sign-in page: hand the page to the person, wait for it back (they sign in themselves)
const signIn = async (url) => {
  const s = await read('login');
  // GitHub's "Confirm access" (sudo) page: a password or passkey, so it is yours too
  if (s.signedIn && !String(await page.url()).includes('/sessions/sudo')) return s;
  say('GitHub is signed out in Ego Lite. The page is yours now: sign in, then hand it back to the agent.');
  say('깃허브 로그인이 필요해요. Ego Lite 에서 직접 로그인하신 다음 에이전트에게 다시 넘겨 주세요.');
  await task.handOff(); handedOff = true;
  try { await task.waitForControl({timeout: P.loginWaitMs || 600000, interval: 2000}); } catch (e) { return {signedIn: false, waited: true}; }
  handedOff = false;
  if (url) { await page.goto(url, {timeout: 45000}); await page.waitForLoadState(); }
  return read('login');
};
try {
await (async () => {
${body}
})();
} catch (e) {
  result = {status: 'error', error: String(e && e.message || e).split('\\n')[0].slice(0, 400)};
  // after a click that changes GitHub, an error later on does not mean nothing happened
  if (clicked) { result.clicked = clicked; result.error = clicked + ' was clicked, then: ' + result.error + '. Look at GitHub before you try again.'; }
  try { if (P.shot) { const f = P.shot.replace(/\\.png$/, '-error.png'); await page.screenshot({path: f}); result.screenshot = f; } } catch {}
}
if (result && P.shot && !result.shot && ['dry', 'created', 'read'].includes(result.status)) result.shot = P.shot;
if (handedOff || (result && result.handedOff)) { if (result) result.space = task.spaceId; }
else {
  // closing the space must not hide what already happened on GitHub
  try { if (P.leaveOpen || (result && result.keepOpen)) { await task.finish({keep: ['p1']}); if (result) result.leftOpen = true; } else await task.finish({keep: []}); }
  catch (e) { if (result) result.closeError = String(e && e.message || e).slice(0, 200); }
}
console.log(${JSON.stringify(MARK)} + P.nonce + ' ' + JSON.stringify({...(result || {status: 'no-result'}), space: task.spaceId}));
`;
}

// Runs the script in ego-browser and returns the result. Every way it can go wrong becomes a plain error:
// not installed, the pipe closed early, it exited without a result, a result that is not JSON, or a timeout.
export function run(script, {timeoutMs = 900000, log = () => {}, command = egoCommand()} = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, v) => { if (!settled) { settled = true; clearTimeout(t); fn(v); } };
    let p;
    try { p = spawn(command.file, ['nodejs'], {stdio: ['pipe', 'pipe', 'pipe'], shell: command.shell, windowsHide: true}); } catch (e) { return reject(new Error('ego-browser could not start: ' + e.message)); }
    let out = '', err = '';
    const t = setTimeout(() => { try { p.kill(); } catch {} finish(reject, new Error('ego-browser timed out')); }, timeoutMs);
    // the script's console lines come on stdout or stderr depending on the ego-browser version: read both
    // whole lines only: a chunk can end in the middle of one
    const buf = {out: '', err: ''};
    const lines = (d, k) => { buf[k] += String(d); const parts = buf[k].split('\n'); buf[k] = parts.pop(); for (const l of parts) if (l.startsWith('[dev]')) log('    ' + l.slice(6)); };
    p.stdout.on('data', (d) => { out += d; lines(d, 'out'); });
    p.stderr.on('data', (d) => { err += d; lines(d, 'err'); });
    const nonce = (/"nonce":"([0-9a-f]{16})"/.exec(script) || [])[1] || '';
    const MARKN = MARK + nonce + ' ';
    p.stdin.on('error', (e) => { if (e.code !== 'EPIPE') err += '\n' + e.message; });
    p.on('error', () => finish(reject, new Error('Ego Lite (ego-browser) is not installed or not on PATH. Get it at https://lite.ego.app, or use the GitHub CLI route (--via gh).')));
    p.on('close', (code) => {
      const line = (out + '\n' + err).split('\n').reverse().map((l) => l.slice(Math.max(0, l.indexOf(MARKN)))).find((l) => l.startsWith(MARKN));
      if (line) {
        let v;
        try { v = JSON.parse(line.slice(MARKN.length)); } catch { return finish(reject, new Error('ego-browser sent a result that is not readable. Look at GitHub before you run this step again.')); }
        if (!v || typeof v !== 'object') return finish(reject, new Error('ego-browser sent an empty result.'));
        return finish(resolve, {...v, notice: (out + err).includes('[ego-browser:notice]')});
      }
      finish(reject, new Error(`ego-browser exited ${code} before it finished: ${(err || out).split('\n').filter((l) => l && !l.includes('[ego-browser:notice]')).slice(-4).join('\n') || 'no output'}`));
    });
    p.stdin.end(script);
  });
}
