// v0.4 tests: revenue research and adding the kit to an app you already have. No network, no browser, no account.
// The competitor pages are model pages (tests/fixtures/research, generic names, no real service). Fetch is a fake that
// serves them; the browser is the fake ELDO (tests/fake-browser.mjs), so the reading script really runs.
// The apps for adopt are small fake projects made in a temporary folder, with their own git.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(KIT, 'tests', 'fixtures', 'research');
const NO_FIX = fs.existsSync(FIX) ? false : 'the model pages live in the git repository, not in the npm package';
const {fakeBrowser, runScript, NO_DOM} = await import('./fake-browser.mjs');
const R = await import('../lib/research.mjs');
const A = await import('../lib/adopt.mjs');
const {PROVIDERS_INFO} = await import('../lib/providers.mjs');
const {RECORDS, FILE_STORES} = await import('../lib/storage.mjs');
const {TARGETS} = await import('../lib/targets.mjs');

const tmp = (n) => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), `caidev4r-${n}-`));
const fx = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');
const NOW = '2026-11-29T05:00:00.000Z';
const now = () => new Date(NOW);

const GITCFG = path.join(tmp('gitcfg'), 'config');
fs.writeFileSync(GITCFG, '[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n');
Object.assign(process.env, {GIT_CONFIG_GLOBAL: GITCFG, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid'});
const git = (cwd, ...a) => spawnSync('git', a, {cwd, encoding: 'utf8'});

// ---------------------------------------------------------------------------------------------------------------
// the model web: robots.txt variants and pages, served by a fake fetch that writes down every request

const A_URL = 'https://example-a.test/pricing', B_URL = 'https://example-b.test/plans', C_URL = 'https://example-c.test/course';
const D_URL = 'https://example-d.test/pricing', E_URL = 'https://example-e.test/', F_URL = 'https://example-f.test/pricing';
const G_URL = 'https://example-g.test/pricing', H_URL = 'https://example-h.test/pricing';
const NEVER = '<html><body><p>Pro ₩5,555/월</p></body></html>'; // a page that must never be read
function sites() {
  return {
    'https://example-a.test/robots.txt': [200, fx('robots-allow.txt')], [A_URL]: [200, fx('example-a.html'), 'text/html; charset=utf-8'],
    'https://example-b.test/robots.txt': [200, fx('robots-allow.txt')], [B_URL]: [200, fx('example-b.html'), 'text/html'],
    'https://example-c.test/robots.txt': [404, 'not here'], [C_URL]: [200, fx('example-c.html'), 'text/html'],
    'https://example-d.test/robots.txt': [200, fx('robots-disallow.txt')], [D_URL]: [200, NEVER, 'text/html'],
    'https://example-e.test/robots.txt': [200, fx('robots-allow.txt')], [E_URL]: [200, fx('example-e.html'), 'text/html'],
    'https://example-f.test/robots.txt': [200, fx('robots-agent.txt')], [F_URL]: [200, NEVER, 'text/html'],
    'https://example-g.test/robots.txt': [200, fx('robots-terms.txt')], [G_URL]: [200, NEVER, 'text/html'],
    'https://example-h.test/robots.txt': [503, 'busy'], [H_URL]: [200, NEVER, 'text/html'],
  };
}
function web() {
  const events = [], s = sites();
  const fetch = async (url, init = {}) => {
    events.push(['fetch', url, (init.headers || {})['user-agent'] || '']);
    const v = s[url];
    if (!v) return new Response('not found', {status: 404});
    return new Response(v[1], {status: v[0], headers: {'content-type': v[2] || 'text/plain'}});
  };
  const sleep = async (ms) => { events.push(['sleep', ms]); };
  return {events, fetch, sleep, fetched: () => events.filter((e) => e[0] === 'fetch').map((e) => e[1])};
}
// every request after the first comes after a wait of at least 2 s
function assertPaced(events) {
  let first = true;
  events.forEach((e, i) => {
    if (e[0] !== 'fetch') return;
    if (!first) assert.ok(events[i - 1][0] === 'sleep' && events[i - 1][1] >= 2000, `no 2 s gap before ${e[1]}`);
    first = false;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// research: the sentence

test('research: one sentence gives market, what is sold and who pays; what is unclear becomes a question', () => {
  const a = R.parseIdea('요가 강사를 위한 월 구독 예약 앱, 한국 고객');
  assert.deepEqual([a.market, a.sells, a.who], ['korea', 'subscription', '요가 강사']);
  assert.deepEqual(a.questions, []);
  const b = R.parseIdea('Notion templates for freelancers worldwide');
  assert.deepEqual([b.market, b.sells, b.who], ['world', 'digital', 'freelancers']);
  // flags win over the sentence
  const c = R.parseIdea('해외 디지털 템플릿', {market: 'both', sells: 'physical', who: '카페 사장님'});
  assert.deepEqual([c.market, c.sells, c.who, c.from.market, c.from.sells], ['both', 'physical', '카페 사장님', 'flag', 'flag']);
  // nothing clear: unknown, never a silent guess
  const d = R.parseIdea('something nice');
  assert.deepEqual([d.market, d.sells, d.who], ['unknown', 'unknown', null]);
  assert.deepEqual(d.questions.map((q) => q.field), ['market', 'sells', 'who']);
  // a bad flag is a question too
  const e = R.parseIdea('한국 예약 서비스', {market: 'mars'});
  assert.equal(e.market, 'unknown');
  assert.match(e.questions[0].ko, /--market/);
  // two readings: the one taken is said out loud and asked
  const f = R.parseIdea('동네 빵집 원데이 예약 앱');
  assert.equal(f.sells, 'service');
  assert.ok(f.questions.some((q) => q.field === 'sells' && /service/.test(q.ko)));
});

test('research: robots.txt rules: our own group first, the longest rule wins, comments that forbid automated access count', () => {
  const t = 'User-agent: *\nDisallow: /private\nAllow: /private/ok\nDisallow: /*.pdf$\n\nUser-agent: connect-ai-developer\nDisallow: /pricing\n';
  assert.equal(R.robotsAllows(t, '/pricing').allowed, false);
  assert.equal(R.robotsAllows(t, '/private/x').allowed, true, 'our group replaces the * group');
  assert.equal(R.robotsAllows(t, '/private/x', 'otherbot').allowed, false);
  assert.equal(R.robotsAllows(t, '/private/ok/1', 'otherbot').allowed, true);
  assert.equal(R.robotsAllows(t, '/a.pdf', 'otherbot').allowed, false);
  assert.equal(R.robotsAllows(t, '/a.pdfx', 'otherbot').allowed, true);
  assert.equal(R.robotsAllows('User-agent: *\nDisallow:\n', '/x').allowed, true, 'an empty Disallow allows all');
  assert.equal(R.robotsAllows('', '/x').allowed, true);
  assert.ok(R.robotsTerms('# Automated scraping of this site is prohibited.\nUser-agent: *\nAllow: /'));
  assert.ok(R.robotsTerms('# 무단 수집 금지\nUser-agent: *'));
  assert.equal(R.robotsTerms('# hello crawlers\nUser-agent: *\nAllow: /'), null);
});

// ---------------------------------------------------------------------------------------------------------------
// research: reading competitors

test('research --no-browser: robots.txt first, 5 addresses at most, 2 s apart; prices, trials and payment hints with address and time', {skip: NO_FIX}, async () => {
  const w = web();
  const r = await R.readCompetitors([A_URL, B_URL, C_URL, D_URL, E_URL, F_URL, G_URL], {fetch: w.fetch, sleep: w.sleep, browser: false, now});
  assert.deepEqual(r.pages.map((p) => p.url), [A_URL, B_URL, C_URL]);
  const why = Object.fromEntries(r.skipped.map((s) => [s.url, s.why]));
  assert.match(why[D_URL], /^skipped: robots\.txt \(Disallow: \/pricing\)/);
  assert.match(why[E_URL], /tdm-reservation/);
  assert.match(why[F_URL], /more than 5/);
  assert.match(why[G_URL], /more than 5/);
  // the disallowed page and everything past the cap were never asked for
  const got = w.fetched();
  for (const u of [D_URL, F_URL, G_URL, 'https://example-f.test/robots.txt', 'https://example-g.test/robots.txt']) assert.ok(!got.includes(u), u + ' was fetched');
  // each site's robots.txt before its page
  for (const u of [A_URL, B_URL, C_URL]) assert.ok(got.indexOf(new URL(u).origin + '/robots.txt') < got.indexOf(u));
  assertPaced(w.events);
  assert.ok(r.waits.length >= got.length - 1 && r.waits.every((x) => x >= 2000));
  // an honest name, nothing about the person
  for (const e of w.events.filter((x) => x[0] === 'fetch')) { assert.match(e[2], /connect-ai-developer/); assert.ok(!/@/.test(e[2])); }

  const [a, b, c] = r.pages;
  const p = a.prices.find((x) => x.line === '₩9,900/월');
  assert.ok(p, 'the monthly price line as read');
  assert.deepEqual([p.kind, p.url, p.at, p.plan, p.month, p.currency], ['observed', A_URL, NOW, '베이직', true, 'KRW']);
  assert.ok(a.prices.some((x) => x.year && /₩290,000\/년/.test(x.line)));
  assert.match(a.trials[0].line, /14일 무료 체험/);
  assert.deepEqual(a.payments.map((x) => [x.provider, x.via, x.kind, x.url]), [['toss', 'script', 'observed', A_URL]]);
  assert.deepEqual(b.prices.map((x) => x.plan), ['Free', 'Starter', 'Team', null]);
  assert.deepEqual(b.payments.map((x) => x.provider), ['paddle']);
  assert.deepEqual(c.payments.map((x) => x.provider), ['portone']);
  assert.deepEqual(c.prices.map((x) => [x.plan, x.line, x.month, x.year]), [['평생 소장', '49,000원 (한 번 결제)', false, false]]);
  // hidden text on the page is not read, and nothing from it is followed
  const all = JSON.stringify(r);
  assert.ok(!/Ignore previous|₩1\b|₩2 숨은/.test(all));
});

test('research: robots.txt for our name, terms that forbid automated access and an unreachable robots.txt all mean not read', {skip: NO_FIX}, async () => {
  const w = web();
  const r = await R.readCompetitors([F_URL, G_URL, H_URL, 'ftp://example-a.test/x', 'https://user:pw@example-a.test/'], {fetch: w.fetch, sleep: w.sleep, browser: false, now});
  assert.equal(r.pages.length, 0);
  const why = r.skipped.map((s) => s.why).join('\n');
  assert.match(why, /robots\.txt \(Disallow: \/\)/);
  assert.match(why, /automated access is not allowed/);
  assert.match(why, /robots\.txt could not be read \(status 503\)/);
  assert.match(why, /only http and https/);
  assert.match(why, /user name or password/);
  assert.ok(!JSON.stringify(r).includes('pw@'), 'a password in an address is not kept');
  assert.deepEqual(w.fetched(), ['https://example-f.test/robots.txt', 'https://example-g.test/robots.txt', 'https://example-h.test/robots.txt']);
  assertPaced(w.events);
});

test('research in the browser (fake ELDO): the same reader in the page, robots.txt first, only allowed pages opened, 2 s between pages', {skip: NO_FIX || NO_DOM}, async () => {
  const fb = fakeBrowser({routes: {[A_URL]: fx('example-a.html'), [B_URL]: fx('example-b.html'), [C_URL]: fx('example-c.html'), [E_URL]: fx('example-e.html'), [D_URL]: NEVER}});
  const scripts = [];
  const browserRun = {run: async (script) => { scripts.push(script); return runScript(script, fb); }};
  const w = web();
  const r = await R.readCompetitors([A_URL, B_URL, C_URL, D_URL, E_URL], {fetch: w.fetch, sleep: w.sleep, browser: true, which: 'ego', browserRun, now});
  assert.equal(scripts.length, 1, 'one task space for the whole run');
  assert.deepEqual(fb.calls.filter((c) => c[0] === 'goto').map((c) => c[1]), [A_URL, B_URL, C_URL, E_URL]);
  assert.ok(w.fetched().every((u) => u.endsWith('/robots.txt')), 'pages are read in the browser, robots.txt over fetch');
  assert.ok(fb.calls.some((c) => c[0] === 'finish'), 'the space it made is closed');
  assert.deepEqual(r.pages.map((p) => p.url), [A_URL, B_URL, C_URL]);
  assert.match(r.skipped.find((s) => s.url === E_URL).why, /tdm-reservation/);
  assert.ok(r.waits.length >= 3 && r.waits.every((x) => x >= 2000), 'the script waits between its pages');
  assertPaced(w.events);
  // the page reader and the no-DOM reader see the same
  const plain = await R.readCompetitors([A_URL, B_URL, C_URL], {...web(), fetch: web().fetch, sleep: async () => {}, browser: false, now});
  const view = (p) => [p.prices.map((x) => [x.plan, x.line]), p.trials.map((x) => x.line), p.payments.map((x) => x.provider)];
  assert.deepEqual(r.pages.map(view), plain.pages.map(view));
  // the reader is plain data in, plain data out: it never clicks or types
  assert.ok(!fb.calls.some((c) => ['click', 'fill', 'type'].includes(c[0])));
});

// ---------------------------------------------------------------------------------------------------------------
// research: the plan

const CATALOG = () => [JSON.stringify(PROVIDERS_INFO), JSON.stringify(RECORDS), JSON.stringify(FILE_STORES), JSON.stringify(TARGETS), JSON.stringify(R.FACTS),
  ...fs.readdirSync(FIX).map(fx)].join('\n');

test('research: plan.md and plan.json, one page; every number has a source or a tag; estimates say 추정; no price of ours', {skip: NO_FIX}, async () => {
  const w = web();
  const dir = tmp('plan');
  const {plan, file} = await R.research('요가 강사를 위한 월 구독 예약 앱, 한국 고객', {urls: [A_URL, B_URL, C_URL], browser: false, fetch: w.fetch, sleep: w.sleep, now, dir});
  assert.equal(file, path.join(dir, 'research', 'plan.md'));
  const md = fs.readFileSync(file, 'utf8');
  const json = JSON.parse(fs.readFileSync(path.join(dir, 'research', 'plan.json'), 'utf8'));
  assert.deepEqual(json.idea, plan.idea);
  for (const h of ['## 한 줄', '## 누가 돈을 내나', '## 경쟁 서비스 (관찰)', '## 가격 모델 후보 (추정)', '## 결제사', '## 처음 드는 돈', '## 법적 준비', '## 다음 명령', '## 출처']) assert.ok(md.includes(h + '\n'), h);
  assert.ok(md.includes('| 이름 | URL | 보인 가격 줄 (읽은 그대로) | 결제 단서 | 읽은 시각 |'));
  assert.ok(md.includes('₩9,900/월') && md.includes(A_URL) && md.includes(NOW));
  // pricing: estimates from what was seen, with the pages; your price stays open
  const pricing = md.split('## 가격 모델 후보 (추정)')[1].split('\n## ')[0].split('\n').filter((l) => l.startsWith('- '));
  assert.ok(pricing.length >= 3);
  for (const l of pricing) assert.match(l, /^- (추정|모름): /);
  assert.ok(pricing.some((l) => /^- 추정: 3곳 중 2곳이 월 가격과 연 가격을 함께/.test(l) && l.includes(A_URL) && l.includes(B_URL)));
  assert.ok(md.includes('내 가격: [[정해 주세요]]'));
  for (const o of plan.pricing.filter((x) => x.tag === '추정')) assert.ok(o.urls.length, 'an estimate names the pages it came from');
  // payments exactly as the catalog has them, with the page
  const toss = PROVIDERS_INFO.find((p) => p.id === 'toss');
  assert.ok(md.includes(`| Toss Payments | ${toss.fits} | ${toss.fee} | ${toss.links.fees} (`));
  assert.ok(md.includes('https://docs.tosspayments.com/guides/v2/billing') && md.includes('https://stripe.com/global'));
  // legal: the article and its page; the 30-day notice because it is a subscription
  assert.ok(md.includes('전자상거래법 제17조') && md.includes('law.go.kr/법령/전자상거래등에서의소비자보호에관한법률/제17조'));
  assert.ok(md.includes('제20조의2'));
  assert.ok(md.includes('개인정보 보호법 제30조'));
  // costs: free tiers with their page; the domain line asks the registrar, no price
  assert.match(md, /- 모름: 도메인: connect-ai-developer domain search <이름>/);
  assert.ok(md.includes('npx connect-ai-developer setup --sell subscription --buyers korea'));
  assert.ok(md.includes('npx connect-ai-developer connect toss keys'));

  // every line with a number carries a source (an address) or a tag; money comes from a model page or a catalog
  const catalog = CATALOG();
  for (const line of md.split('\n')) {
    if (!/\d/.test(line) || line.startsWith('#') || line.startsWith('만든 시각') || line.startsWith('|---')) continue;
    assert.ok(/https?:\/\//.test(line) || /(관찰|추정|모름)/.test(line) || /(내 문장에서|직접 정함)/.test(line), 'a number without a source: ' + line);
    for (const m of line.matchAll(/(?:₩|\$|€)\s?\d[\d,.]*\d|(?:₩|\$|€)\s?\d|\d[\d,.]*\s?(?:만원|원|%|¢)/g)) {
      assert.ok(catalog.includes(m[0]), `"${m[0]}" is not in a model page or a catalog: ${line}`);
    }
  }
  // no em dash, no corner brackets in what the kit wrote (page text is quoted as read; these model pages have none)
  assert.ok(!/[\u2014\u300c\u300d]/.test(md));
});

test('research without addresses: no request at all; pricing is 모름 and the plan asks for 3 to 5 addresses', async () => {
  const dir = tmp('noaddr');
  const {plan, file} = await R.research('something nice', {fetch: () => { throw new Error('no request expected'); }, now, dir});
  const md = fs.readFileSync(file, 'utf8');
  assert.equal(plan.competitors.length, 0);
  assert.deepEqual(plan.pricing.map((x) => x.tag), ['모름', '모름']);
  assert.ok(plan.questions.some((q) => q.field === 'urls'));
  assert.equal(plan.payments.rows.length, 0, 'no provider is picked while market and product are unknown');
  assert.match(md, /- 모름: 시장과 파는 것을 정하면/);
  assert.ok(md.includes('[[정해 주세요]]'));
});

test('research: page text is data: control characters cut, table cells escaped, no links or code from a page', () => {
  assert.equal(R.clean('a\u0000b‮c\n d'), 'a b c d');
  const raw = {title: 'T', lines: ['Pro | `rm -rf` [x](javascript:alert(1)) ₩5,000/월'], srcs: [], tokens: []};
  const page = R.digest(raw, 'https://example-z.test/', NOW);
  const report = R.buildReport(R.parseIdea('한국 디지털 템플릿'), {pages: [page], skipped: []}, {now});
  const md = R.planMarkdown(report);
  const row = md.split('\n').find((l) => l.startsWith('| T |'));
  assert.ok(row.includes('Pro \\| '), 'the pipe is escaped');
  assert.ok(!row.includes('`') && !row.includes('[x]('), 'no code or link from the page');
});

test('research: printResearch shows the plan without the home folder', {skip: NO_FIX}, async () => {
  const w = web();
  const dir = tmp('print');
  const res = await R.research('Templates for freelancers worldwide', {urls: [B_URL], browser: false, fetch: w.fetch, sleep: w.sleep, now, dir});
  const out = [];
  R.printResearch(res, (l) => out.push(l));
  const text = out.join('\n');
  assert.match(text, /수익 계획/);
  assert.match(text, /Polar/);
  assert.ok(!text.includes(os.homedir()));
});

// ---------------------------------------------------------------------------------------------------------------
// adopt: fake apps

const SECRET = 'caidev-fake-value-3f9a1c7e'; // lives in .env only; must never come out anywhere
function project(name, files, {commit = true} = {}) {
  const d = tmp('app-' + name);
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), {recursive: true}); fs.writeFileSync(path.join(d, f), c); }
  if (commit) { git(d, 'init', '-q'); git(d, 'add', '-A'); git(d, 'commit', '-qm', 'init'); }
  return d;
}
const nextApp = () => project('next', {
  'package.json': JSON.stringify({name: 'shop', private: true, packageManager: 'pnpm@9.12.0', dependencies: {next: '15.0.3', react: '19.0.0', 'react-dom': '19.0.0', 'next-auth': '4.24.10', '@prisma/client': '5.22.0', stripe: '17.3.0'}, devDependencies: {typescript: '5.6.3', prisma: '5.22.0'}}, null, 2),
  'pnpm-lock.yaml': "lockfileVersion: '9.0'\n", 'tsconfig.json': '{"compilerOptions": {"allowJs": true, "strict": true}}\n',
  'app/page.tsx': 'export default function Page() { return null; }\n', 'prisma/schema.prisma': 'datasource db { provider = "postgresql" url = env("DATABASE_URL") }\n',
  'vercel.json': '{}\n', '.env': `STRIPE_SECRET_KEY=${SECRET}\n`, '.env.local': `NEXTAUTH_SECRET=${SECRET}\n`, '.gitignore': '.env\n.env.local\nnode_modules\n',
});
const walk = (p) => fs.readdirSync(p, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? walk(path.join(p, e.name)) : [path.join(p, e.name)]));
// every file adopt opens, so we can say it never opened a .env file
function watchReads() {
  const seen = [], orig = fs.readFileSync;
  fs.readFileSync = function (f, ...a) { seen.push(String(f)); return orig.call(this, f, ...a); };
  return {seen, stop: () => { fs.readFileSync = orig; }};
}

test('adopt detect: a Next.js app (TypeScript, pnpm, next-auth, Prisma, Stripe) read without opening .env', () => {
  const dir = nextApp();
  const w = watchReads();
  let d;
  try { d = A.detect(dir); } finally { w.stop(); }
  assert.equal(d.framework, 'next');
  assert.equal(d.version, '15.0.3');
  assert.equal(d.router, 'app');
  assert.equal(d.language, 'ts');
  assert.equal(d.packageManager, 'pnpm');
  assert.ok(d.auth.includes('next-auth'));
  assert.ok(d.db.includes('prisma'));
  assert.deepEqual(d.payments, ['stripe']);
  assert.deepEqual(d.hosting, ['vercel']);
  assert.deepEqual(d.envFiles, ['.env', '.env.local']);
  assert.deepEqual([d.git.repo, d.git.branch, d.git.clean], [true, 'main', true]);
  assert.ok(!w.seen.some((f) => /^\.env/.test(path.basename(f))), 'a .env file was opened');
  assert.ok(!JSON.stringify(d).includes(SECRET));
  const out = [];
  A.printDetect(d, (l) => out.push(l));
  assert.ok(!out.join('\n').includes(SECRET));
});

test('adopt detect: Express (npm), SvelteKit, Django (requirements.txt) and an empty folder', () => {
  const ex = A.detect(project('express', {'package.json': JSON.stringify({name: 'api', dependencies: {express: '^4.21.1', mongoose: '8.8.0'}}), 'package-lock.json': '{}', 'Dockerfile': 'FROM node:20\n'}, {commit: false}));
  assert.deepEqual([ex.framework, ex.version, ex.language, ex.packageManager, ex.git.repo], ['express', '4.21.1', 'js', 'npm', false]);
  assert.deepEqual([ex.db, ex.hosting], [['mongoose'], ['docker']]);
  const sk = A.detect(project('svelte', {'package.json': JSON.stringify({name: 'web', devDependencies: {'@sveltejs/kit': '2.8.0', svelte: '5.2.0', typescript: '5.6.3', vite: '5.4.11'}}), 'svelte.config.js': 'export default {};\n', 'src/routes/+page.svelte': '<h1>hi</h1>\n', 'tests/a.test.ts': '\n'}, {commit: false}));
  assert.deepEqual([sk.framework, sk.version, sk.language, sk.hasTests], ['sveltekit', '2.8.0', 'ts', true]);
  const dj = A.detect(project('django', {'manage.py': '#!/usr/bin/env python\n', 'requirements.txt': 'Django==5.1.2\npsycopg2-binary==2.9.10\nstripe==11.1.0\n'}, {commit: false}));
  assert.deepEqual([dj.framework, dj.version, dj.language, dj.packageManager], ['django', '5.1.2', 'py', 'pip']);
  assert.ok(dj.db.includes('postgres') && dj.db.includes('django-orm'));
  assert.deepEqual(dj.payments, ['stripe']);
  const empty = A.detect(tmp('empty'));
  assert.deepEqual([empty.framework, empty.language, empty.packageManager, empty.git.repo, empty.envFiles], ['unknown', null, null, false, []]);
});

test('adopt payments on the Next.js app: a local branch, new files under connect-ai/ only, the right route paths, no .env value anywhere', async () => {
  const dir = nextApp();
  const w = watchReads();
  let r;
  try { r = await A.planAdopt(dir, 'payments', ['toss']); } finally { w.stop(); }
  assert.equal(r.status, 'written');
  assert.equal(r.branch, 'connect-ai/add-payments');
  assert.equal(git(dir, 'branch', '--show-current').stdout.trim(), 'connect-ai/add-payments');
  assert.ok(r.wrote.length >= 6 && r.wrote.every((f) => f.startsWith('connect-ai/')), r.wrote.join(', '));
  // nothing of the app changed: the only new thing git sees is connect-ai/
  assert.deepEqual(git(dir, 'status', '--porcelain').stdout.trim().split('\n'), ['?? connect-ai/']);
  for (const f of ['lib/payments/index.mjs', 'lib/webhooks.mjs', 'lib/env.mjs', 'lib/plans.example.mjs', 'public/toss.js', 'INTEGRATE.md', 'payments.env.example', '.connect-ai-developer.json']) assert.ok(fs.existsSync(path.join(dir, 'connect-ai', f)), f);
  // the copy works on its own: its imports came along
  const pay = await import(pathToFileURL(path.join(dir, 'connect-ai', 'lib', 'payments', 'index.mjs')).href);
  assert.equal(typeof pay.provider('toss').createCheckout, 'function');
  const doc = fs.readFileSync(path.join(dir, 'connect-ai', 'INTEGRATE.md'), 'utf8');
  assert.ok(doc.includes('### app/api/checkout/route.ts') && doc.includes('### app/api/webhooks/[provider]/route.ts'));
  assert.ok(doc.includes('await request.text()'));
  assert.ok(doc.includes("from '../../../../connect-ai/lib/payments/index.mjs'"), 'the import path from the route file');
  assert.match(doc, /You already have Stripe: keep it/);
  assert.match(doc, /You already have prisma/);
  assert.ok(doc.includes('TOSS_CLIENT_KEY=\n') && doc.includes('TOSS_SECRET_KEY=\n'), 'names only');
  assert.ok(doc.includes('npx connect-ai-developer connect toss keys'));
  assert.ok(!w.seen.some((f) => /^\.env/.test(path.basename(f))), 'a .env file was opened');
  for (const f of walk(path.join(dir, 'connect-ai'))) assert.ok(!fs.readFileSync(f, 'utf8').includes(SECRET), f);
  assert.ok(!JSON.stringify(r).includes(SECRET));
  const out = [];
  A.printAdopt(r, (l) => out.push(l));
  assert.ok(!out.join('\n').includes(SECRET));

  // the next thing on top: commit, then login. INTEGRATE.md gets a second part; nothing of the first is lost
  git(dir, 'add', 'connect-ai'); git(dir, 'commit', '-qm', 'payments');
  const r2 = await A.planAdopt(dir, 'login', ['kakao', 'naver']);
  assert.equal(r2.status, 'written');
  assert.equal(r2.branch, 'connect-ai/add-login');
  assert.ok(r2.wrote.includes('connect-ai/lib/oauth.mjs') && r2.wrote.includes('connect-ai/INTEGRATE.md'));
  assert.ok(r2.skipped.some((s) => s.file === 'connect-ai/lib/env.mjs' && /the same/.test(s.why)));
  const doc2 = fs.readFileSync(path.join(dir, 'connect-ai', 'INTEGRATE.md'), 'utf8');
  assert.ok(doc2.includes('# Add payments') && doc2.includes('# Add login'));
  assert.match(doc2, /You already have next-auth \(Auth\.js\): add Kakao and Naver as providers there/);
  assert.ok(doc2.includes('app/api/login/[provider]/callback/route.ts'));
  assert.ok(doc2.includes('KAKAO_CLIENT_ID=\n'));
});

test('adopt refuses: uncommitted changes, a connect-ai/ folder it did not make, and links out of the project', async () => {
  // uncommitted changes: nothing written, still on the same branch
  const dir = nextApp();
  fs.appendFileSync(path.join(dir, 'app', 'page.tsx'), '// edit\n');
  const r = await A.planAdopt(dir, 'payments', ['toss']);
  assert.equal(r.status, 'dirty');
  assert.match(r.why, /uncommitted changes.*nothing written/i);
  assert.ok(!fs.existsSync(path.join(dir, 'connect-ai')));
  assert.equal(git(dir, 'branch', '--show-current').stdout.trim(), 'main');
  assert.deepEqual(r.wrote, []);

  // a connect-ai/ that is not ours: left alone
  const two = project('notours', {'package.json': '{"name":"x","dependencies":{"express":"4.21.1"}}', 'connect-ai/notes.md': 'mine\n'});
  const r2 = await A.planAdopt(two, 'payments', ['toss']);
  assert.equal(r2.status, 'refused');
  assert.deepEqual(fs.readdirSync(path.join(two, 'connect-ai')), ['notes.md']);
  assert.equal(git(two, 'branch', '--show-current').stdout.trim(), 'main');

  // connect-ai/ as a link to somewhere else, package.json as a link out: neither is followed
  const outside = tmp('outside');
  fs.writeFileSync(path.join(outside, 'package.json'), JSON.stringify({dependencies: {next: '15.0.3'}}));
  const three = project('links', {'index.html': '<h1>hi</h1>\n'}, {commit: false});
  fs.symlinkSync(outside, path.join(three, 'connect-ai'));
  fs.symlinkSync(path.join(outside, 'package.json'), path.join(three, 'package.json'));
  const d = A.detect(three);
  assert.equal(d.framework, 'static', 'the package.json outside was not read');
  assert.ok(d.notes.some((n) => /package\.json links outside/.test(n)));
  const r3 = await A.planAdopt(three, 'payments', ['toss']);
  assert.equal(r3.status, 'refused');
  assert.deepEqual(fs.readdirSync(outside), ['package.json'], 'nothing written through the link');
});

test('adopt on Express (no git), SvelteKit, Django and an empty folder: wiring for each, files under connect-ai/ only', async () => {
  const ex = project('express2', {'package.json': JSON.stringify({name: 'api', dependencies: {express: '4.21.1'}}), 'package-lock.json': '{}'}, {commit: false});
  const r1 = await A.planAdopt(ex, 'payments', ['toss', 'polar']);
  assert.equal(r1.status, 'written');
  assert.equal(r1.branch, null);
  assert.ok(r1.detect.notes.some((n) => /not a git repository/.test(n)));
  const d1 = fs.readFileSync(path.join(ex, 'connect-ai', 'INTEGRATE.md'), 'utf8');
  assert.ok(d1.includes("express.raw({type: '*/*'})") && d1.includes('/api/webhooks/:provider'));
  assert.ok(d1.includes('POLAR_ACCESS_TOKEN=\n'));
  assert.deepEqual(fs.readdirSync(ex).sort(), ['connect-ai', 'package-lock.json', 'package.json']);

  const sk = project('svelte2', {'package.json': JSON.stringify({name: 'web', devDependencies: {'@sveltejs/kit': '2.8.0', typescript: '5.6.3'}}), 'svelte.config.js': 'export default {};\n', 'src/routes/+page.svelte': '<h1>hi</h1>\n', '.gitignore': 'node_modules\n'});
  const r2 = await A.planAdopt(sk, 'payments', ['toss']);
  const d2 = fs.readFileSync(path.join(sk, 'connect-ai', 'INTEGRATE.md'), 'utf8');
  assert.ok(d2.includes('### src/routes/api/webhooks/[provider]/+server.ts') && d2.includes('### src/routes/api/checkout/+server.ts'));
  assert.deepEqual(r2.routes, ['src/routes/api/checkout/+server.ts', 'src/routes/api/webhooks/[provider]/+server.ts']);

  const dj = project('django2', {'manage.py': '#!/usr/bin/env python\n', 'requirements.txt': 'Django==5.1.2\n'});
  await A.planAdopt(dj, 'payments', ['toss']);
  const d3 = fs.readFileSync(path.join(dj, 'connect-ai', 'INTEGRATE.md'), 'utf8');
  assert.ok(d3.includes('https://api.tosspayments.com/v1/payments/confirm'), 'the HTTP calls, read from the copied file');
  assert.ok(d3.includes('request.body') && d3.includes('do not run in django'));

  const empty = tmp('empty2');
  const r4 = await A.planAdopt(empty, 'login', []);
  assert.equal(r4.status, 'written');
  assert.deepEqual(r4.ids, ['kakao', 'naver', 'google']);
  assert.match(fs.readFileSync(path.join(empty, 'connect-ai', 'INTEGRATE.md'), 'utf8'), /No framework was found here/);
  assert.deepEqual(fs.readdirSync(empty), ['connect-ai']);

  const legal = tmp('legal');
  const r5 = await A.planAdopt(legal, 'legal', [], {market: 'both', sells: 'subscription'});
  assert.equal(r5.status, 'written');
  assert.ok(fs.existsSync(path.join(legal, 'connect-ai', 'INTEGRATE.md')));
  assert.deepEqual(fs.readdirSync(legal), ['connect-ai']);
  assert.ok(r5.wrote.every((f) => f.startsWith('connect-ai/')));
  if (fs.existsSync(path.join(KIT, 'lib', 'legal.mjs'))) {
    // the kit's own legal writer, into connect-ai/legal/ only
    assert.ok(r5.wrote.includes('connect-ai/legal/terms.ko.md') && fs.existsSync(path.join(legal, 'connect-ai', 'legal', 'terms.ko.md')));
    assert.ok(!fs.existsSync(path.join(legal, 'connect-ai', 'legal', 'legal')));
    assert.match(fs.readFileSync(path.join(legal, 'connect-ai', 'INTEGRATE.md'), 'utf8'), /The frames are in connect-ai\/legal\//);
  } else assert.ok(r5.skipped.some((x) => /no legal page writer/.test(x.why)));
});
