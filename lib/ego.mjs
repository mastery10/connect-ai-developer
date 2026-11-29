// The bridge to your browser, the one you are already signed in to GitHub with: ELDO (`cab`, ours) first,
// Ego Lite (`ego-browser`) when cab is not here. CONNECT_AI_BROWSER=cab|ego (or --via cab / --via ego) picks one (lib/browser.mjs).
// Same idea as the other CONNECT AI LAB agents (writer, marketer, image): we write one short script and pipe it
// to `cab nodejs` / `ego-browser nodejs`. Every run makes its OWN new task space (a unique name), works only there, and
// closes it at the end. It never lists, claims, takes over or closes a space it did not create.
// In ELDO the developer works as the agent "developer" and the plan panel shows the run's steps.
// Signed out: the page is handed to you (task.handOff). You sign in yourself, hand it back, and the run goes on.
// The kit never types a password, a code or a token.
import {spawn, spawnSync} from 'node:child_process';
import crypto from 'node:crypto';
import * as B from './browser.mjs';

const MARK = '__CAIDEV_RESULT__';
export const AGENT = 'developer';
const CAB_FIRST = '// connect-ai-developer on ELDO';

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

// which browser this run uses: CONNECT_AI_BROWSER, else ELDO when it is installed, else Ego Lite
let egoHere;
const egoInstalled = () => (egoHere === undefined ? (egoHere = !!egoReady()) : egoHere);
export const browser = () => B.choose({egoInstalled}).browser;
export const label = (which = browser()) => B.LABEL[which];
// "ELDO (how it was found)" / "ego-browser 0.6.3", or null when the chosen browser is not here
export function browserReady(which = browser()) {
  if (which === 'ego') return egoReady();
  const c = B.findCab();
  return c ? `ELDO (${c.how})` : null;
}

// the task space's name: in ELDO a short Korean job name (개발 AI 에이전트 저장소 읽기 16:20), in Ego Lite as before
const JOB = {'new-form': '새 저장소 양식', create: '저장소 만들기', read: '저장소 읽기', about: 'About 고치기', protect: '브랜치 보호', pages: 'Pages 설정', visibility: '공개 범위 바꾸기', secret: '시크릿 넣기', upload: '파일 올리기'};
export const spaceName = (what, which = browser()) => (which === 'cab'
  ? `개발 AI 에이전트 ${JOB[what] || what} ${new Date().toTimeString().slice(0, 5)}`
  : `connect-ai-developer ${what} ${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${crypto.randomBytes(2).toString('hex')}`);

// The script that runs inside ego-browser's Node. `body` gets: task, page, P (params), say(...), done(value),
// R (the page readers from ghweb-read.mjs), signIn() (hands the page to you when GitHub shows the sign-in page).
// The space is always closed at the end, except while it is handed to you (then it is yours until you are done).
// opts.plan: the steps the body marks with step(name), shown in ELDO's plan panel (Ego Lite ignores them).
export function wrap(body, params, readers = '', {plan = [], browser: which = browser()} = {}) {
  const cab = which === 'cab';
  // a fresh nonce per run: only the line with it is the result (page text that happens to contain the marker is not)
  return `${cab ? CAB_FIRST + '\n' : ''}const P = ${JSON.stringify({...params, nonce: crypto.randomBytes(8).toString('hex'), browserName: B.LABEL[which], ...(cab ? {__cab: {...B.cabStatus(), shot: B.shotFile('developer')}} : {})})};
${cab ? B.CAB_SHIM : ''}let result = null, handedOff = false, clicked = null;
const done = (v) => { result = v; };
const say = (...a) => console.log('[dev]', ...a);
const R = ${readers || '{}'};
const task = await ${cab ? 'newTaskSpace' : 'taskSpace'}(P.space);
say(P.browserName + ' task space', task.spaceId);
const page = ${cab ? "__fit(task.page('p1'))" : "task.page('p1')"};
const step = ${cab ? 'async (s) => { try { await task.step(s); } catch {} }' : 'async () => {}'};
${cab && plan.length ? `try { await task.plan(${JSON.stringify(plan)}); } catch {}\n` : ''}
// a site that redirects (a signed-out console going to its sign-in page) can replace the page while it is read: wait for the
// new page and read again (a few times), any other error is real
const evalPage = async (expr) => {
  for (let i = 0; ; i++) {
    try { return await page.evaluate(expr); } catch (e) {
      if (i >= 5 || !/context was destroyed|because of a navigation|Cannot find context|frame was detached/i.test(String(e && e.message || e))) throw e;
      try { await page.waitForLoadState(); } catch {}
      await page.waitForTimeout(800);
    }
  }
};
const read = (name, arg) => evalPage('(' + R[name].toString() + ')(document, location.href, ' + JSON.stringify(arg === undefined ? null : arg) + ')');
// the person's turn (a login, a code, a CAPTCHA, terms, business facts, a payment): the gold banner in ELDO, the hand-off in Ego Lite.
// Waits until they hand the space back (Done); false when they did not within the wait.
const askHuman = async (reason, {timeout = P.humanWaitMs || 600000} = {}) => {
  say(reason);
  await task.handOff(reason); handedOff = true;
  try { await task.waitForControl({timeout, interval: 2000}); } catch (e) { return false; }
  handedOff = false;
  return true;
};
// GitHub shows its sign-in page: hand the page to the person, wait for it back (they sign in themselves)
const signIn = async (url) => {
  const s = await read('login');
  // GitHub's "Confirm access" (sudo) page: a password or passkey, so it is yours too
  if (s.signedIn && !String(await page.url()).includes('/sessions/sudo')) return s;
  say('GitHub is signed out in ' + P.browserName + '. The page is yours now: sign in, then hand it back to the agent' + (P.__cab ? ' (Done in the gold banner).' : '.'));
  say('깃허브 로그인이 필요해요. ' + P.browserName + ' 에서 직접 로그인하신 다음 에이전트에게 다시 넘겨 주세요.');
  await task.handOff('깃허브 로그인은 직접 해 주세요. Please sign in to GitHub yourself.'); handedOff = true;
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
${cab ? "if (P.__cab.shot) try { await page.screenshot({path: P.__cab.shot}); say('last screen', P.__cab.shot); } catch {}\n" : ''}if (handedOff || (result && result.handedOff)) { if (result) result.space = task.spaceId; }
else {
  ${cab ? 'try { await task.done(); } catch {}' : ''}
  // closing the space must not hide what already happened on GitHub
  try { if (P.leaveOpen || (result && result.keepOpen)) { await task.finish({keep: ['p1']}); if (result) result.leftOpen = true; } else await task.finish({keep: []}); }
  catch (e) { if (result) result.closeError = String(e && e.message || e).slice(0, 200); }
}
${cab ? 'await __print' : 'console.log'}(${JSON.stringify(MARK)} + P.nonce + ' ' + JSON.stringify({...(result || {status: 'no-result'}), space: task.spaceId}));
`;
}

// Runs the script in the browser its first line names (wrap writes it) and returns the result. Every way it can go wrong
// becomes a plain error: not installed, the pipe closed early, it exited without a result, a result that is not JSON, or a timeout.
// command = {file, shell} replaces the program (tests).
export function run(script, {timeoutMs = 900000, log = () => {}, command = null} = {}) {
  const which = script.startsWith(CAB_FIRST) ? 'cab' : 'ego';
  const c = command ? {...command, args: ['nodejs']} : B.command(which, {agent: AGENT, ego: egoCommand()});
  const name = which === 'cab' ? 'cab' : 'ego-browser';
  return new Promise((resolve, reject) => {
    if (!c.file) return reject(new Error(c.missing + ' Or use the GitHub CLI route (--via gh).'));
    let settled = false;
    const finish = (fn, v) => { if (!settled) { settled = true; clearTimeout(t); fn(v); } };
    let p;
    try { p = spawn(c.file, c.args, {stdio: ['pipe', 'pipe', 'pipe'], shell: c.shell, windowsHide: true, env: c.env || process.env}); } catch (e) { return reject(new Error(name + ' could not start: ' + e.message)); }
    let out = '', err = '';
    const t = setTimeout(() => { try { p.kill(); } catch {} finish(reject, new Error(name + ' timed out')); }, timeoutMs);
    // the script's console lines come on stdout or stderr depending on the ego-browser version: read both
    // whole lines only: a chunk can end in the middle of one
    const buf = {out: '', err: ''};
    const lines = (d, k) => { buf[k] += String(d); const parts = buf[k].split('\n'); buf[k] = parts.pop(); for (const l of parts) if (l.startsWith('[dev]')) log('    ' + l.slice(6)); };
    p.stdout.on('data', (d) => { out += d; lines(d, 'out'); });
    p.stderr.on('data', (d) => { err += d; lines(d, 'err'); });
    const nonce = (/"nonce":"([0-9a-f]{16})"/.exec(script) || [])[1] || '';
    const MARKN = MARK + nonce + ' ';
    p.stdin.on('error', (e) => { if (e.code !== 'EPIPE') err += '\n' + e.message; });
    p.on('error', () => finish(reject, new Error(which === 'cab' ? `ELDO could not start (${c.file}). Install it once: ${B.INSTALL_CAB}, or use the GitHub CLI route (--via gh).` : 'Ego Lite (ego-browser) is not installed or not on PATH. Get it at https://lite.ego.app, or use the GitHub CLI route (--via gh).')));
    p.on('close', (code) => {
      const line = (out + '\n' + err).split('\n').reverse().map((l) => l.slice(Math.max(0, l.indexOf(MARKN)))).find((l) => l.startsWith(MARKN));
      if (line) {
        let v;
        try { v = JSON.parse(line.slice(MARKN.length)); } catch { return finish(reject, new Error(name + ' sent a result that is not readable. Look at GitHub before you run this step again.')); }
        if (!v || typeof v !== 'object') return finish(reject, new Error(name + ' sent an empty result.'));
        return finish(resolve, {...v, notice: (out + err).includes('[ego-browser:notice]')});
      }
      const plain = which === 'cab' && B.cabError(err);
      if (plain) return finish(reject, new Error('ELDO: ' + plain));
      finish(reject, new Error(`${name} exited ${code} before it finished: ${(err || out).split('\n').filter((l) => l && !l.includes('[ego-browser:notice]')).slice(-4).join('\n') || 'no output'}`));
    });
    p.stdin.end(script);
  });
}
