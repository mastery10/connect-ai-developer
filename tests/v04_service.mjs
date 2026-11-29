// node --test tests/v04_service.mjs   The v0.4 service parts on the kit side, offline: legal page frames (writeLegal,
// legalReport, addLegal), social login settings (addLogin), the key report and check. Nothing here touches the network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const {newService, addLogin, addLegal, addDb} = await import('../lib/scaffold.mjs');
const {writeLegal, legalReport, BUSINESS_FIELDS, PADDLE_DOMAIN} = await import('../lib/legal.mjs');
const {keyReport, printKeys} = await import('../lib/keys.mjs');
const {check} = await import('../lib/check.mjs');
const {loadLegal, legalPage, legalFooter} = await import('../templates/service/lib/legal-pages.mjs');

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `caidev-v04-${n}-`));
const fakeKey = (...p) => p.join('_'); // keys are built at runtime so no key-shaped text sits in the source
const read = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');
const setLine = (file, k, v) => { let t = fs.readFileSync(file, 'utf8'); const re = new RegExp(`^\\s*#?\\s*${k}=.*$`, 'm'); t = re.test(t) ? t.replace(re, `${k}=${v}`) : t + `\n${k}=${v}\n`; fs.writeFileSync(file, t); };
// copy rules for every public word: no emoji, no corner brackets, no em dash
const CLEAN = (t) => !/[\u2014\u300c\u300d\u300e\u300f]|\p{Extended_Pictographic}/u.test(t);

test('writeLegal (korea, digital): Korean frames only, every business fact blank, every section cites law.go.kr', () => {
  const d = tmp('legal-ko');
  const r = writeLegal(d, {market: 'korea', sells: 'digital', service: 'Lesson Box'});
  assert.deepEqual(r.written.sort(), ['legal/business.json', 'legal/privacy.ko.md', 'legal/refund.ko.md', 'legal/terms.ko.md']);
  assert.deepEqual(r.kept, []);
  const biz = JSON.parse(read(d, 'legal/business.json'));
  assert.equal(Object.keys(biz.fields).length, BUSINESS_FIELDS.length);
  for (const k of ['company_name', 'representative', 'business_number', 'mail_order_number', 'mail_order_office', 'address', 'phone', 'email', 'hosting', 'privacy_officer_name', 'privacy_officer_contact']) {
    assert.equal(biz.fields[k].value, '', k); assert.ok(biz.fields[k].ko && biz.fields[k].en && /law\.go\.kr/.test(biz.fields[k].law), k);
  }
  for (const f of ['terms.ko.md', 'refund.ko.md', 'privacy.ko.md']) {
    const t = read(d, `legal/${f}`);
    assert.match(t.split('\n')[0], /^> 초안 틀이에요\. 법률 자문이 아니에요\. 사업자가/, f);
    assert.ok(CLEAN(t), f + ' has an em dash, a corner bracket or an emoji');
    // every ## section has its basis line with a law.go.kr link
    for (const sec of t.split(/^(?=## )/m).slice(1)) assert.match(sec, /^근거: .*\(https:\/\/www\.law\.go\.kr\/법령\/[^)]+\/제\d+조(의\d+)?\)/m, `${f}: ${sec.split('\n')[0]}`);
    assert.ok(t.includes('Lesson Box'), f);
  }
  const refund = read(d, 'legal/refund.ko.md');
  assert.match(refund, /7일/); assert.match(refund, /3영업일/); assert.match(refund, /디지털콘텐츠/); assert.match(refund, /시험 사용/); assert.ok(!/정기결제/.test(refund));
  assert.match(refund, /전자상거래법 제17조\]\(https:\/\/www\.law\.go\.kr\/법령\/전자상거래등에서의소비자보호에관한법률\/제17조\)/);
  assert.match(refund, /전자상거래법 제18조/);
  const privacy = read(d, 'legal/privacy.ko.md');
  assert.match(privacy, /개인정보 보호법 제30조 제1항/); assert.match(privacy, /개인정보 보호법 시행령 제31조/);
  assert.match(privacy, /\{\{privacy_officer_name\}\}/);
  const terms = read(d, 'legal/terms.ko.md');
  assert.match(terms, /통신판매업 신고번호: \{\{mail_order_number\}\} \(신고기관: \{\{mail_order_office\}\}\)/); assert.match(terms, /전자상거래법 제13조 제2항/);
  assert.ok(!fs.existsSync(path.join(d, 'legal', 'terms.en.md')));
  assert.throws(() => writeLegal(d, {market: 'mars'}), /market/); assert.throws(() => writeLegal(d, {sells: 'stocks'}), /sells/);
});

test('writeLegal (world, subscription): English frames too, Paddle domain review noted, 30-day notice for subscriptions', () => {
  const d = tmp('legal-world');
  const r = writeLegal(d, {market: 'world', sells: 'subscription', service: 'Pro Club'});
  for (const f of ['terms.en.md', 'refund.en.md', 'privacy.en.md', 'terms.ko.md']) assert.ok(r.written.includes(`legal/${f}`), f);
  const en = read(d, 'legal/terms.en.md');
  assert.match(en.split('\n')[0], /^> A draft frame, not legal advice\./);
  assert.ok(en.includes(PADDLE_DOMAIN)); assert.match(en, /Legal business name: \{\{company_name\}\}/); assert.match(en, /Polar does not list/);
  assert.match(read(d, 'legal/refund.ko.md'), /30일 전까지/); assert.match(read(d, 'legal/refund.ko.md'), /전자상거래법 시행령 제20조의2\]\(https:\/\/www\.law\.go\.kr\//);
  assert.match(read(d, 'legal/refund.en.md'), /30 days/);
  for (const f of r.written) assert.ok(CLEAN(read(d, f)), f);
  for (const f of ['terms.en.md', 'refund.en.md', 'privacy.en.md']) for (const sec of read(d, `legal/${f}`).split(/^(?=## )/m).slice(1)) assert.match(sec, /^Basis: \[/m, `${f}: ${sec.split('\n')[0]}`);
});

test('writeLegal never writes over a file that is there; legalReport lists every blank with its law', () => {
  const d = tmp('legal-keep');
  writeLegal(d, {market: 'both', sells: 'physical'});
  fs.writeFileSync(path.join(d, 'legal', 'terms.ko.md'), '# 우리 약관\n직접 쓴 내용\n');
  const again = writeLegal(d, {market: 'both', sells: 'physical'});
  assert.deepEqual(again.written, []); assert.ok(again.kept.includes('legal/terms.ko.md'));
  assert.equal(read(d, 'legal/terms.ko.md'), '# 우리 약관\n직접 쓴 내용\n');
  const rep = legalReport(d);
  assert.equal(rep.files.length, 7);
  assert.equal(rep.business.blank.length, BUSINESS_FIELDS.length); assert.deepEqual(rep.business.filled, []);
  assert.ok(rep.blanks.some((b) => b.file === 'legal/refund.ko.md' && b.field === '반품 주소' && b.law === '전자상거래법 제13조 제2항'));
  assert.ok(rep.blanks.some((b) => b.file === 'legal/refund.ko.md' && /청약철회 기간/.test(b.field) && b.law === '전자상거래법 제17조'));
  assert.ok(rep.blanks.some((b) => b.file === 'legal/business.json' && b.field === '통신판매업 신고번호' && b.law === '전자상거래법 제13조 제1항'));
  for (const b of rep.blanks) assert.ok(b.law, `${b.file} ${b.field} has no law`);
  // filled by the person: it leaves the blank list
  const bf = path.join(d, 'legal', 'business.json'); const j = JSON.parse(fs.readFileSync(bf, 'utf8')); j.fields.company_name.value = 'Test Company'; fs.writeFileSync(bf, JSON.stringify(j));
  const rep2 = legalReport(d);
  assert.deepEqual(rep2.business.filled, ['company_name']); assert.ok(!rep2.blanks.some((b) => b.field === '상호'));
  // the service side shows the value where the page says {{company_name}}, and the footer keeps the other blanks visible
  const lg = loadLegal(d);
  assert.ok(legalPage(lg, 'privacy', 'ko').html.includes('Test Company'));
  const foot = legalFooter(lg, 'ko'); assert.ok(foot.includes('상호 Test Company') && foot.includes('[채워 주세요: 대표자 성명]') && foot.includes('href="/refund-policy"'));
  assert.equal(legalReport(tmp('legal-none')).files.length, 0);
});

test('newService writes no legal files; addLegal does, from the setup answers and APP_NAME, and keeps what is there', () => {
  const d = path.join(tmp('add-legal'), 'shop');
  newService(d, {name: 'Gold Shop'});
  assert.ok(!fs.existsSync(path.join(d, 'legal')));
  fs.mkdirSync(path.join(d, '.connect-ai-dev'), {recursive: true});
  fs.writeFileSync(path.join(d, '.connect-ai-dev', 'setup.json'), JSON.stringify({answers: {sell: 'service', buyers: 'both'}}));
  const r = addLegal(d);
  assert.equal(r.market, 'both'); assert.equal(r.sells, 'service'); assert.equal(r.served, true); assert.ok(r.written.includes('legal/terms.en.md'));
  assert.ok(read(d, 'legal/terms.ko.md').includes('Gold Shop')); assert.match(read(d, 'legal/refund.ko.md'), /예약과 취소/);
  const r2 = addLegal(d); assert.deepEqual(r2.written, []); assert.equal(r2.kept.length, 7);
});

test('addLogin: empty key lines, LOGINS, callback addresses from PUBLIC_URL or this computer; Supabase gets its table', () => {
  const d = path.join(tmp('add-login'), 'svc');
  newService(d, {name: 'Login Svc'});
  const env = path.join(d, '.env');
  const r = addLogin(d, ['kakao', 'Google']);
  assert.deepEqual(r.logins, ['kakao', 'google']);
  assert.deepEqual(r.missing, ['KAKAO_CLIENT_ID', 'KAKAO_CLIENT_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']);
  assert.deepEqual(r.redirectUris, {kakao: 'http://127.0.0.1:3000/auth/kakao/callback', google: 'http://127.0.0.1:3000/auth/google/callback'}); assert.equal(r.served, true);
  const t = fs.readFileSync(env, 'utf8');
  assert.match(t, /^LOGINS=kakao,google$/m); assert.match(t, /^KAKAO_CLIENT_ID=$/m); assert.match(t, /^GOOGLE_CLIENT_SECRET=$/m); assert.ok(!/^NAVER_CLIENT_ID=/m.test(t));
  setLine(env, 'PUBLIC_URL', 'https://shop.example');
  setLine(env, 'KAKAO_CLIENT_ID', 'kakao-rest-key'); setLine(env, 'KAKAO_CLIENT_SECRET', fakeKey('kakao', 'secret', 'value', '0123456789'));
  const r2 = addLogin(d, ['naver']);
  assert.deepEqual(r2.logins, ['kakao', 'google', 'naver']);
  assert.equal(r2.redirectUris.naver, 'https://shop.example/auth/naver/callback'); assert.equal(r2.redirectUris.kakao, 'https://shop.example/auth/kakao/callback');
  assert.deepEqual(r2.missing, ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'NAVER_CLIENT_ID', 'NAVER_CLIENT_SECRET']);
  assert.equal(fs.readFileSync(env, 'utf8').match(/^KAKAO_CLIENT_ID=.*$/m)[0], 'KAKAO_CLIENT_ID=kakao-rest-key'); // a key already there stays
  assert.throws(() => addLogin(d, ['facebook']), /login: kakao, naver, google/);
  assert.throws(() => addLogin(tmp('no-env'), ['kakao']), /No \.env here/);
  // a service on Supabase gets app_identities with Row Level Security on
  const s = path.join(tmp('add-login-sb'), 'svc');
  newService(s, {name: 'sb'}); addDb(s, 'supabase');
  assert.ok(!fs.existsSync(path.join(s, 'supabase', 'migrations', '0003_identities.sql')));
  addLogin(s, ['google']);
  const mig = read(s, 'supabase/migrations/0003_identities.sql');
  assert.match(mig, /create table if not exists app_identities/); assert.match(mig, /alter table app_identities enable row level security/);
  assert.ok(!check(s).findings.some((x) => x.code === 'RLS_MISSING'));
});

test('keys: login keys in the report (masked), and the ones LOGINS still waits for', () => {
  const d = path.join(tmp('keys-login'), 'svc');
  newService(d, {name: 'Keys'});
  addLogin(d, ['kakao', 'google']);
  const secret = fakeKey('kakao', 'secret', 'value', '0123456789');
  setLine(path.join(d, '.env'), 'KAKAO_CLIENT_ID', 'kakao-rest-key'); setLine(path.join(d, '.env'), 'KAKAO_CLIENT_SECRET', secret);
  const r = keyReport(d);
  assert.deepEqual(r.logins, ['kakao']);
  assert.ok(r.missing.includes('google login: GOOGLE_CLIENT_ID') && r.missing.includes('google login: GOOGLE_CLIENT_SECRET'));
  assert.ok(!r.missing.some((m) => m.startsWith('kakao login')));
  const row = r.rows.find((x) => x.name === 'KAKAO_CLIENT_SECRET'); assert.ok(row && row.set && !row.shown.includes('secret_value'));
  const out = []; printKeys(r, (l) => out.push(l)); const text = out.join('\n');
  assert.ok(!text.includes(secret) && !text.includes('kakao-rest-key')); assert.match(text, /logins kakao/); assert.match(text, /google login waits for: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET/);
  // without LOGINS nothing is asked for: a service may have no social login at all
  const e = path.join(tmp('keys-none'), 'svc'); newService(e, {name: 'none'});
  assert.ok(!keyReport(e).missing.some((m) => /login/.test(m)));
});

test('check: a social login secret name in a public file is STOP; blank business facts on an https PUBLIC_URL are LOOK', () => {
  const d = path.join(tmp('check-v04'), 'svc');
  newService(d, {name: 'Check'});
  fs.writeFileSync(path.join(d, 'public', 'login.js'), 'const s = window.GOOGLE_CLIENT_SECRET;\n');
  assert.ok(check(d).findings.some((x) => x.code === 'SECRET_IN_PUBLIC' && x.file === 'public/login.js'));
  for (const n of ['KAKAO_CLIENT_SECRET', 'NAVER_CLIENT_SECRET']) { fs.writeFileSync(path.join(d, 'public', 'login.js'), `fetch('/x?k=' + ${n});\n`); assert.ok(check(d).findings.some((x) => x.code === 'SECRET_IN_PUBLIC'), n); }
  fs.rmSync(path.join(d, 'public', 'login.js'));
  addLegal(d);
  const env = path.join(d, '.env');
  assert.ok(!check(d).findings.some((x) => x.code === 'LEGAL_BLANK')); // not public yet
  setLine(env, 'PUBLIC_URL', 'http://127.0.0.1:3000');
  assert.ok(!check(d).findings.some((x) => x.code === 'LEGAL_BLANK'));
  setLine(env, 'PUBLIC_URL', 'https://shop.example');
  const f = check(d).findings.find((x) => x.code === 'LEGAL_BLANK');
  assert.ok(f && f.level === 'LOOK' && f.file === 'legal/business.json'); assert.match(f.msg, /11 business facts are still blank \(상호, 대표자 성명/);
  const bf = path.join(d, 'legal', 'business.json'); const j = JSON.parse(fs.readFileSync(bf, 'utf8'));
  for (const k of Object.keys(j.fields)) j.fields[k].value = 'filled by the owner';
  fs.writeFileSync(bf, JSON.stringify(j));
  assert.ok(!check(d).findings.some((x) => x.code === 'LEGAL_BLANK'));
  assert.equal(check(d).stop, 0);
});
