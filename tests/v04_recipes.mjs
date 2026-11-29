// v0.4 console recipes: run the real scripts in a fake ELDO on model console pages (built from the menu names in the
// official docs) and on the sign-in pages recorded signed out on a test profile. Offline. Keys are made at run time.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {fakeBrowser, runScript, NO_DOM} from './fake-browser.mjs';
import * as R from '../lib/recipes.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(KIT, 'tests', 'fixtures', 'consoles');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'caidev-rcp-'));
const rand = (n, abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789') => Array.from({length: n}, () => abc[Math.floor(Math.random() * abc.length)]).join('');
const hex = (n) => rand(n, '0123456789abcdef');
const key = (...parts) => parts.join('_');
const envOf = (dir, f = '.env') => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
const page = (title, body) => `<html><head><title>${title}</title></head><body>${body}</body></html>`;

// run a recipe through the fake: the same script ELDO would get
function useFake(f) { R.browserRun.run = (script) => runScript(script, f); }
const clickTexts = (f) => f.calls.filter((c) => c[0] === 'click').map((c) => f.doc() && c[2]);

test('catalog: every recipe has an official source, a date, a start page, a guide; change recipes stop at a final button', () => {
  for (const r of Object.values(R.RECIPES)) {
    assert.match(r.doc, /^https:\/\//, r.id);
    assert.match(r.start.replace(/\{[^}]*\}/g, ''), /^https:\/\//, r.id);
    assert.equal(r.checked, R.CHECKED);
    assert.ok(r.guide.length && r.title && r.en, r.id);
    const finals = r.steps.filter((s) => s.final).length;
    if (r.kind === 'read') assert.equal(finals, 0, r.id + ' reads only');
    else assert.ok(finals === 1 || r.steps.some((s) => s.human), r.id + ' has one final button or ends with your step');
    for (const s of r.steps) for (const t of [...(s.ready || []), ...(s.reveal || []), ...((s.open || s.final || {}).text || []), ...((s.fill || s.check || s.pick || {}).label || [])]) new RegExp(t, 'i');
    for (const k of r.keys || []) { new RegExp(k.re); assert.match(k.env, /^[A-Z][A-Z0-9_]+$/); }
  }
  // never a live key pattern in what a recipe reads
  for (const r of Object.values(R.RECIPES)) for (const k of r.keys || []) assert.ok(!/live/.test(k.re), r.id);
});

test('arguments are checked: addresses, names, ids; nothing else gets through', () => {
  assert.deepEqual(R.checkArgs('toss-webhook', {url: 'https://shop.example.com/webhooks/toss', name: 'my shop'}), {url: 'https://shop.example.com/webhooks/toss', name: 'my shop'});
  assert.throws(() => R.checkArgs('toss-webhook', {url: 'http://shop.example.com/x', name: 'a'}), /https/);
  assert.throws(() => R.checkArgs('toss-webhook', {url: 'https://shop.example.com/a b', name: 'a'}), /https/);
  assert.throws(() => R.checkArgs('toss-webhook', {url: 'https://x.example.com', name: 'a"; rm -rf'}), /name/);
  assert.throws(() => R.checkArgs('toss-webhook', {url: 'https://x.example.com', name: 'a', extra: '1'}), /does not take/);
  assert.throws(() => R.checkArgs('kakao-redirect', {uri: 'javascript:alert(1)'}), /url/);
  assert.throws(() => R.checkArgs('kakao-redirect', {}), /needs --uri/);
  assert.throws(() => R.checkArgs('nope', {}), /No console recipe/);
  assert.equal(R.checkArgs('kakao-redirect', {uri: 'http://127.0.0.1:3000/auth/kakao/callback'}).uri, 'http://127.0.0.1:3000/auth/kakao/callback');
});

test('page readers: sign-in pages recorded signed out are recognised (or the bot check)', {skip: NO_DOM || (!fs.existsSync(path.join(FIX, 'signin-walls.json')) && 'recorded pages are not in the npm package')}, async () => {
  const {parseHTML} = await import('linkedom');
  const walls = JSON.parse(fs.readFileSync(path.join(FIX, 'signin-walls.json'), 'utf8')).walls;
  const byProvider = {'toss-keys': 'toss-keys', 'toss-webhooks': 'toss-webhook', kakao: 'kakao-keys', naver: 'naver-keys', google: 'google-client', paypal: 'paypal-keys', polar: 'polar-token', paddle: 'paddle-key', stripe: 'stripe-keys', cloudflare: 'cloudflare-token', portone: 'portone-keys'};
  let n = 0;
  for (const w of walls) {
    const doc = parseHTML(fs.readFileSync(path.join(FIX, w.file), 'utf8')).document;
    const r = R.RECIPES[byProvider[w.id]] || {};
    const s = R.READERS.state(doc, w.finalUrl, {signinHosts: r.signinHosts || [], consoleHosts: r.consoleHosts || []});
    assert.ok(s.signIn || s.blocked, `${w.id}: ${w.finalUrl} should be a sign-in page or a check`);
    if (w.blocked) assert.ok(s.blocked || s.signIn, w.id);
    n++;
  }
  assert.ok(n >= 10);
});

test('page readers: password, card and business fields are the person\'s; terms and live switches too', {skip: NO_DOM}, async () => {
  const {parseHTML} = await import('linkedom');
  const doc = parseHTML(page('x', `
    <label for=a>비밀번호</label><input id=a type=password>
    <div><span>카드 번호</span><input id=b></div>
    <div><span>사업자등록번호</span><input id=c></div>
    <label><input type=checkbox id=d> 이용약관에 동의합니다</label>
    <div><span>라이브 모드</span><button role=switch id=e>라이브 모드</button></div>
    <div><span>웹훅 URL</span><input id=f></div>`)).document;
  const f = (kind, text) => R.READERS.find(doc, 'https://x.example.com/', {kind, text, mark: 'm'});
  assert.equal(f('field', ['비밀번호']).sensitive, true);
  assert.equal(f('field', ['카드 번호']).sensitive, true);
  assert.equal(f('field', ['사업자등록번호']).sensitive, true);
  assert.equal(f('check', ['이용약관']).terms, true);
  assert.equal(f('button', ['라이브 모드']).live, true);
  const ok = f('field', ['웹훅 URL']);
  assert.equal(ok.sensitive, false); assert.equal(doc.getElementById('f').getAttribute('data-caidev'), 'm');
  // a console page with a masked secret in a password box is not a sign-in page
  const console1 = parseHTML(page('API 키', '<div>시크릿 키 <input type=password value="x"></div>')).document;
  assert.equal(R.READERS.state(console1, 'https://developers.tosspayments.com/my/api-keys', R.RECIPES['toss-keys']).signIn, false);
});

// ---------------------------------------------------------------- Toss: keys
const TOSS_KEYS = (k) => page('API 키 | 토스페이먼츠 개발자센터', `
  <h2>API 키</h2>
  <section><h3>결제위젯 연동 키</h3>
    <div class=row><span>클라이언트 키</span><code>${k.gck}</code><button>복사</button></div>
    <div class=row><span>시크릿 키</span><code>${k.gsk}</code><button>복사</button></div>
  </section>
  <section><h3>API 개별 연동 키</h3>
    <div class=row><span>클라이언트 키</span><code>${k.ck}</code></div>
    <div class=row><span>시크릿 키</span><code>${k.sk}</code></div>
  </section>`);
const tossKeys = () => ({gck: key('test', 'gck', rand(24)), gsk: key('test', 'gsk', rand(24)), ck: key('test', 'ck', rand(24)), sk: key('test', 'sk', rand(24))});

test('toss keys: the widget test keys go to .env (0600), never into the result, and are blurred before the picture', {skip: NO_DOM}, async () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, '.env'), '# TOSS_CLIENT_KEY=\n'); fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
  const k = tossKeys();
  const f = fakeBrowser({routes: {'https://developers.tosspayments.com/my/api-keys': TOSS_KEYS(k)}});
  useFake(f);
  const r = await R.readRecipe(dir, 'toss-keys', {}, {});
  assert.equal(r.status, 'read');
  const env = envOf(dir);
  assert.ok(env.includes('TOSS_CLIENT_KEY=' + k.gck) && env.includes('TOSS_SECRET_KEY=' + k.gsk));
  assert.ok(!env.includes(k.ck) && !env.includes(k.sk), 'the API-only keys are not the widget keys');
  assert.equal(fs.statSync(path.join(dir, '.env')).mode & 0o777, 0o600);
  assert.ok(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8').includes('.env'));
  const out = JSON.stringify(r) + JSON.stringify(f.calls);
  for (const v of Object.values(k)) assert.ok(!out.includes(v), 'no key in the result or the calls');
  assert.deepEqual(r.env.map((e) => e.name).sort(), ['TOSS_CLIENT_KEY', 'TOSS_SECRET_KEY']);
  assert.ok(r.env.every((e) => /^test_g(ck|sk)_•••\(\d+\)$/.test(e.mask)));
  // the picture came after the blur, and the keys are still blurred
  assert.ok(f.calls.some((c) => c[0] === 'shot'));
  const codes = [...f.doc().querySelectorAll('code')];
  assert.ok(codes.every((c) => /blur/.test(c.getAttribute('style') || '')), 'every key on the page is blurred');
  assert.ok(!f.calls.some((c) => c[0] === 'click'), 'reading keys clicks nothing');
});

test('toss keys: two different secret keys next to the same label: nothing is guessed', {skip: NO_DOM}, async () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, '.env'), '');
  const a = key('test', 'gsk', rand(24)), b = key('test', 'gsk', rand(24));
  const html = page('API 키', `<div><span>결제위젯 연동 키</span><div><span>시크릿 키</span><code>${a}</code></div><div><span>시크릿 키</span><code>${b}</code></div></div>`);
  const f = fakeBrowser({routes: {'https://developers.tosspayments.com/my/api-keys': html}});
  useFake(f);
  const r = await R.readRecipe(dir, 'toss-keys', {}, {humanWaitMs: 10});
  assert.ok(!envOf(dir).includes(a) && !envOf(dir).includes(b));
  assert.ok(r.env.some((e) => e.name === 'TOSS_SECRET_KEY' && e.status === 'missing' && /more than one/.test(e.why)));
});

test('toss keys: signed out goes to the sign-in page; the person signs in, the run goes on; nobody: it waits, types nothing', {skip: NO_DOM || (!fs.existsSync(path.join(FIX, 'recorded-kakao-signin.html')) && 'recorded pages are not in the npm package')}, async () => {
  const signin = fs.readFileSync(path.join(FIX, 'recorded-stripe-signin.html'), 'utf8');
  let signedIn = false;
  const k = tossKeys();
  const routes = {'https://developers.tosspayments.com/my/api-keys': () => (signedIn ? TOSS_KEYS(k) : {redirect: 'https://app.tosspayments.com/signin'}), 'https://app.tosspayments.com/signin': signin};
  // nobody comes: the space stays with the person, nothing typed
  let dir = tmp();
  let f = fakeBrowser({routes});
  useFake(f);
  let r = await R.readRecipe(dir, 'toss-keys', {}, {});
  assert.equal(r.status, 'waiting-sign-in');
  assert.ok(f.calls.some((c) => c[0] === 'handOff' && /로그인은 직접/.test(c[1])));
  assert.ok(!f.calls.some((c) => c[0] === 'fill' || c[0] === 'type' || c[0] === 'click'));
  // the person signs in
  dir = tmp();
  f = fakeBrowser({routes, human: () => { signedIn = true; }});
  useFake(f);
  r = await R.readRecipe(dir, 'toss-keys', {}, {});
  assert.equal(r.status, 'read');
  assert.ok(envOf(dir).includes(k.gsk));
});

// ---------------------------------------------------------------- Toss: webhook (a change)
function tossWebhookSite(start = []) {
  const hooks = [...start];
  let dialog = false;
  const html = () => page('웹훅 | 토스페이먼츠 개발자센터', `
    <h2>웹훅</h2><ul id=list>${hooks.map((u) => `<li>${u}</li>`).join('')}</ul>
    <button type=button>웹훅 등록하기</button>
    ${dialog ? `<div role=dialog><div><label for=n>웹훅 이름</label><input id=n></div><div><label for=u>웹훅 URL</label><input id=u></div>
      <label><input type=checkbox id=e> PAYMENT_STATUS_CHANGED</label><button type=button>취소</button><button type=button>등록하기</button></div>` : ''}`);
  const clicks = {
    '웹훅 등록하기': (doc, load, url) => { dialog = true; load(url); },
    '등록하기': (doc, load, url) => { hooks.push(doc.getElementById('u').value || doc.getElementById('u').getAttribute('value')); dialog = false; load(url); },
  };
  return {routes: {'https://developers.tosspayments.com/my/webhooks': () => html()}, clicks, hooks};
}
const HOOK = {url: 'https://shop.example.com/webhooks/toss', name: 'shop'};

test('toss webhook: look fills the form and stops before 등록하기 (no plan click); approve presses it and checks the list', {skip: NO_DOM}, async () => {
  const dir = tmp();
  let site = tossWebhookSite();
  let f = fakeBrowser({routes: site.routes, clicks: site.clicks});
  useFake(f);
  let r = await R.runRecipe(dir, 'toss-webhook', HOOK, {apply: false});
  assert.equal(r.status, 'ready');
  assert.match(r.stoppedBefore, /등록하기/);
  assert.equal(site.hooks.length, 0, 'nothing registered while planning');
  assert.ok(f.calls.some((c) => c[0] === 'fill' && c[2] === HOOK.url));
  assert.ok(f.calls.some((c) => c[0] === 'shot'));
  // rehearsal: the same, nothing changes
  f = fakeBrowser({routes: site.routes, clicks: site.clicks}); useFake(f);
  r = await R.runRecipe(dir, 'toss-webhook', HOOK, {dry: true});
  assert.equal(r.status, 'dry'); assert.equal(site.hooks.length, 0);
  // approve
  f = fakeBrowser({routes: site.routes, clicks: site.clicks}); useFake(f);
  r = await R.runRecipe(dir, 'toss-webhook', HOOK, {apply: true});
  assert.equal(r.status, 'done');
  assert.deepEqual(site.hooks, [HOOK.url]);
  // again: already there, nothing pressed
  f = fakeBrowser({routes: site.routes, clicks: site.clicks}); useFake(f);
  r = await R.runRecipe(dir, 'toss-webhook', HOOK, {apply: true});
  assert.equal(r.status, 'already');
  assert.ok(!f.calls.some((c) => c[0] === 'click'));
});

test('toss webhook: a page that differs is handed over with the exact values; the kit presses nothing', {skip: NO_DOM}, async () => {
  const dir = tmp();
  const hooks = [];
  const routes = {'https://developers.tosspayments.com/my/webhooks': () => page('웹훅', `<h2>웹훅</h2><p>새 화면</p><ul>${hooks.map((u) => `<li>${u}</li>`).join('')}</ul>`)};
  const f = fakeBrowser({routes, human: () => { hooks.push(HOOK.url); }});
  useFake(f);
  const r = await R.runRecipe(dir, 'toss-webhook', HOOK, {apply: true});
  assert.equal(r.status, 'done-by-you');
  const ask = f.calls.find((c) => c[0] === 'handOff');
  assert.ok(ask && ask[1].includes(HOOK.url) && ask[1].includes('PAYMENT_STATUS_CHANGED'));
  assert.ok(!f.calls.some((c) => c[0] === 'click'));
});

// ---------------------------------------------------------------- Kakao: the right key, never the Admin key
function kakaoSite(k) {
  const uris = [];
  const app = '1234567';
  const list = page('내 애플리케이션', `<a href="/console/app/${app}">내 서비스</a>`);
  const keys = page('플랫폼 키', `<nav><a href="#">플랫폼 키</a><a href="#">카카오 로그인</a></nav>
    <table>
      <tr><td>REST API 키</td><td><a href="#rest">REST API 키</a></td><td>${k.rest}</td></tr>
      <tr><td>JavaScript 키</td><td>${k.js}</td></tr>
      <tr><td>Native 앱 키</td><td>${k.native}</td></tr>
      <tr><td>Admin 키</td><td>${k.admin}</td></tr>
    </table>
    <section><h3>클라이언트 시크릿</h3><div><span>코드</span><span>${k.secret}</span></div></section>
    <section><h3>리다이렉트 URI</h3><ul>${uris.map((u) => `<li>${u}</li>`).join('')}</ul><div><label for=r>리다이렉트 URI</label><input id=r></div><button type=button>저장</button></section>`);
  return {app, uris, routes: {'https://developers.kakao.com/console/app/': () => keysPage(), 'https://developers.kakao.com/console/app': list}, clicks: {'저장': (doc, load, url) => { uris.push(doc.getElementById('r').getAttribute('value')); load(url); }}};
  function keysPage() { return keys.replace('<ul></ul>', `<ul>${uris.map((u) => `<li>${u}</li>`).join('')}</ul>`); }
}

test('kakao keys: the REST API key and the client secret go to .env; the Admin, JavaScript and Native keys never do', {skip: NO_DOM}, async () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, '.env'), '');
  const k = {rest: hex(32), js: hex(32), native: hex(32), admin: hex(32), secret: rand(32)};
  const s = kakaoSite(k);
  const f = fakeBrowser({routes: s.routes, clicks: s.clicks});
  useFake(f);
  const r = await R.readRecipe(dir, 'kakao-keys', {}, {});
  assert.equal(r.status, 'read');
  const env = envOf(dir);
  assert.ok(env.includes('KAKAO_CLIENT_ID=' + k.rest));
  assert.ok(env.includes('KAKAO_CLIENT_SECRET=' + k.secret));
  for (const no of [k.admin, k.js, k.native]) assert.ok(!env.includes(no));
  assert.ok(!JSON.stringify(r).includes(k.rest));
});

test('kakao redirect: one app is picked by itself; the URI is typed, 저장 waits for approve; two apps: pick one', {skip: NO_DOM}, async () => {
  const dir = tmp();
  const k = {rest: hex(32), js: hex(32), native: hex(32), admin: hex(32), secret: rand(32)};
  const s = kakaoSite(k);
  const uri = 'http://127.0.0.1:3000/auth/kakao/callback';
  let f = fakeBrowser({routes: s.routes, clicks: s.clicks}); useFake(f);
  let r = await R.runRecipe(dir, 'kakao-redirect', {uri}, {apply: false});
  assert.equal(r.status, 'ready'); assert.equal(s.uris.length, 0);
  f = fakeBrowser({routes: s.routes, clicks: s.clicks}); useFake(f);
  r = await R.runRecipe(dir, 'kakao-redirect', {uri}, {apply: true});
  assert.equal(r.status, 'done'); assert.deepEqual(s.uris, [uri]);
  // two apps and no --app
  const two = {...s.routes, 'https://developers.kakao.com/console/app': page('내 애플리케이션', '<a href="/console/app/111">a</a><a href="/console/app/222">b</a>')};
  f = fakeBrowser({routes: two}); useFake(f);
  r = await R.runRecipe(dir, 'kakao-redirect', {uri}, {apply: false});
  assert.equal(r.status, 'pick-app'); assert.deepEqual(r.apps.map((a) => a.id), ['111', '222']);
});

// ---------------------------------------------------------------- Google: the client is made only inside approve; the secret goes to .env
test('google client: consent screen missing is the person\'s; then type, pick web application, add the URI, stop before Create', {skip: NO_DOM}, async () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, '.env'), '');
  const id = '123456789012-' + hex(32) + '.apps.googleusercontent.com', secret = 'GOCSPX-' + rand(28);
  let branded = false, created = false, picked = '';
  const form = () => page('Create OAuth client ID', `
    <div><label for=t>Application type</label><div id=t role=combobox aria-haspopup=listbox>Select</div></div>
    <ul role=listbox><li role=option>Android</li><li role=option>Web application</li></ul>
    <div><label for=nm>Name</label><input id=nm></div>
    <section><h3>Authorized redirect URIs</h3><button type=button>+ Add URI</button><div><label for=u1>URIs 1</label><input id=u1></div></section>
    <button type=button>Create</button>
    ${created ? `<div role=dialog><h2>OAuth client created</h2><div>Client ID <span>${id}</span></div><div>Client secret <span>${secret}</span></div></div>` : ''}`);
  const routes = {'https://console.cloud.google.com/auth/clients/create': () => (branded ? form() : page('Google Auth Platform', '<h2>Google Auth Platform not configured yet</h2><button>Get started</button>'))};
  const clicks = {'Web application': () => { picked = 'web'; }, 'Create': (doc, load, url) => { created = true; load(url); }};
  let f = fakeBrowser({routes, clicks, human: () => { branded = true; }}); useFake(f);
  const args = {name: 'my shop', uri: 'https://shop.example.com/auth/google/callback'};
  let r = await R.runRecipe(dir, 'google-client', args, {apply: false});
  assert.equal(r.status, 'ready');
  assert.ok(f.calls.some((c) => c[0] === 'handOff' && /동의 화면/.test(c[1])), 'the consent screen is handed over');
  assert.equal(picked, 'web'); assert.equal(created, false);
  f = fakeBrowser({routes, clicks}); useFake(f);
  r = await R.runRecipe(dir, 'google-client', args, {apply: true});
  assert.equal(created, true);
  assert.ok(envOf(dir).includes('GOOGLE_CLIENT_ID=' + id) && envOf(dir).includes('GOOGLE_CLIENT_SECRET=' + secret));
  assert.ok(!JSON.stringify(r).includes(secret));
});

// ---------------------------------------------------------------- the gate: plans, dev-step, approve
const git = (dir, ...a) => spawnSync('git', a, {cwd: dir, encoding: 'utf8'});
function repo() {
  const dir = tmp();
  git(dir, 'init', '-q'); git(dir, 'config', 'user.email', 't@example.com'); git(dir, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'README.md'), '# t\n'); fs.writeFileSync(path.join(dir, '.gitignore'), '.env\n.connect-ai-dev/\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'init');
  return dir;
}

test('plan: a change recipe becomes one plan with the picture; the command is dev-step console with checked values', {skip: NO_DOM}, async () => {
  const dir = repo();
  const site = tossWebhookSite();
  const f = fakeBrowser({routes: site.routes, clicks: site.clicks}); useFake(f);
  const p = await R.planRecipe(dir, 'toss-webhook', HOOK, {});
  assert.equal(p.status, 'planned');
  assert.deepEqual(p.plan.commands, [['dev-step', 'console', 'toss-webhook', '--url', HOOK.url, '--name', HOOK.name]]);
  assert.ok(p.plan.attachments['form.png']);
  assert.ok(p.plan.lines.some((l) => /approve presses it/.test(l)));
  assert.equal(site.hooks.length, 0);
  // an already registered URL: no plan at all
  const site2 = tossWebhookSite([HOOK.url]);
  useFake(fakeBrowser({routes: site2.routes, clicks: site2.clicks}));
  const p2 = await R.planRecipe(dir, 'toss-webhook', HOOK, {});
  assert.equal(p2.status, 'already'); assert.equal(p2.plan, undefined);
});

test('dev-step: outside a running plan it refuses; approve runs it with the plan id', async () => {
  const dir = repo();
  const step = path.join(KIT, 'bin', 'dev-step.mjs');
  const r = spawnSync(process.execPath, [step, 'console', 'toss-webhook', '--url', HOOK.url, '--name', HOOK.name], {cwd: dir, encoding: 'utf8', env: {...process.env, CONNECT_AI_PLAN: ''}});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /runs only from approve/);
  const r2 = spawnSync(process.execPath, [step, 'paypal-webhook', '--url', 'https://shop.example.com/webhooks/paypal'], {cwd: dir, encoding: 'utf8', env: {...process.env, CONNECT_AI_PLAN: 'console-abcdef'}});
  assert.equal(r2.status, 1, 'a plan id that is not running does not count');
  // approve passes the plan id to dev-step and nothing else runs it
  const g = await import('../lib/gate.mjs');
  const plan = g.makePlan(dir, {kind: 'console', title: 't', where: 'w', lines: [], commands: [['dev-step', 'console', 'toss-webhook', '--url', HOOK.url, '--name', HOOK.name]]});
  const seen = [];
  g.approve(dir, plan.id, {out: () => {}, run: (bin, args, cwd, o) => { seen.push([bin, args, o.plan]); return {status: 0}; }, expect: g.planHash(plan)});
  assert.deepEqual(seen, [['dev-step', ['console', 'toss-webhook', '--url', HOOK.url, '--name', HOOK.name], plan.id]]);
  assert.ok(g.KIT_STEPS.includes('dev-step'));
});

test('connect map: every provider command names a known recipe; read recipes run without a plan, change recipes refuse to', async () => {
  for (const [p, m] of Object.entries(R.CONNECT)) for (const [w, id] of Object.entries(m)) assert.ok(R.RECIPES[id], `${p} ${w}`);
  await assert.rejects(() => R.readRecipe(tmp(), 'toss-webhook', HOOK), /goes through a plan/);
  await assert.rejects(() => R.planRecipe(tmp(), 'toss-keys', {}), /only reads/);
  assert.match(R.sayResult({status: 'waiting-sign-in'}), /sign in yourself/);
});

test('ops.env: the DNS and mail tokens stay out of git (the folder is ignored), and check stops when git would take it', async () => {
  const {putEnv} = await import('../lib/envfile.mjs');
  const {check: runCheck} = await import('../lib/check.mjs');
  const dir = tmp();
  const git = (...a) => spawnSync('git', a, {cwd: dir, encoding: 'utf8'});
  git('init', '-q');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n');
  const out = putEnv(path.join(dir, '.connect-ai-dev', 'ops.env'), {CLOUDFLARE_API_TOKEN: rand(40)});
  assert.equal(out[0].status, 'written');
  assert.match(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), /^\.connect-ai-dev\/$/m);
  assert.equal(git('check-ignore', '-q', '.connect-ai-dev/ops.env').status, 0);
  // a project that took the line out again: check says STOP before anything is committed
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n');
  const r = runCheck(dir);
  assert.ok(r.findings.some((f) => f.code === 'ENV_NOT_IGNORED' && f.file === '.connect-ai-dev/ops.env'), 'not ignored is a STOP');
  git('add', '-f', '.connect-ai-dev/ops.env');
  assert.ok(runCheck(dir).findings.some((f) => f.code === 'ENV_TRACKED' && f.file === '.connect-ai-dev/ops.env'), 'tracked is a STOP');
});

test('a page that redirects while it is read, or never finishes loading (both seen live): read again, not an error', {skip: NO_DOM}, async () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
  const k = tossKeys();
  const f = fakeBrowser({routes: {'https://developers.tosspayments.com/my/api-keys': TOSS_KEYS(k)}, navigating: 3});
  useFake(f);
  const r = await R.readRecipe(dir, 'toss-keys', {}, {});
  assert.equal(r.status, 'read');
  assert.ok(f.calls.filter((c) => c[0] === 'navigating').length === 3);
  assert.ok(envOf(dir).includes('TOSS_SECRET_KEY=' + k.gsk));
  // a console that never finishes loading (seen live on Stripe): read as it is
  const dir3 = tmp();
  useFake(fakeBrowser({routes: {'https://developers.tosspayments.com/my/api-keys': TOSS_KEYS(k)}, slow: ['https://developers.tosspayments.com/']}));
  assert.equal((await R.readRecipe(dir3, 'toss-keys', {}, {})).status, 'read');
  assert.ok(envOf(dir3).includes('TOSS_CLIENT_KEY=' + k.gck));
  // a page that never settles still ends as an error, after a few tries, with nothing written
  const dir2 = tmp();
  useFake(fakeBrowser({routes: {'https://developers.tosspayments.com/my/api-keys': TOSS_KEYS(k)}, navigating: 1000}));
  await assert.rejects(() => R.readRecipe(dir2, 'toss-keys', {}, {}), /navigation/);
  assert.equal(envOf(dir2), '');
});
