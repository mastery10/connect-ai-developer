// node --test tests/v04_domain.mjs   Domains, DNS and mail records. Offline: every answer is a recorded or model fixture
// (tests/fixtures/domain), browser scripts run in tests/fake-browser.mjs. Nothing is bought, no record is written anywhere.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fakeBrowser, runScript, NO_DOM} from './fake-browser.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FX = path.join(KIT, 'tests', 'fixtures', 'domain');
const fx = (f) => JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
const page = (f) => fs.readFileSync(path.join(FX, f), 'utf8');
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `caidev-${n}-`));
const D = await import('../lib/domain.mjs');
const {wrap} = await import('../lib/ego.mjs');
const API = fx('model-api.json');
const TODAY = new Date().toISOString().slice(0, 10);

// keys are built at run time so no key-shaped text sits in the source
const CF_TOKEN = ['cfTESTONLY', 'q'.repeat(30)].join('');
const PB_KEY = ['pk1', 'TESTONLY' + 'a'.repeat(40)].join('_');
const PB_SECRET = ['sk1', 'TESTONLY' + 'b'.repeat(40)].join('_');
const RS_KEY = ['re', 'TESTONLY' + 'c'.repeat(24)].join('_');
const ENV = {CLOUDFLARE_API_TOKEN: CF_TOKEN, PORKBUN_API_KEY: PB_KEY, PORKBUN_SECRET_API_KEY: PB_SECRET, RESEND_API_KEY: RS_KEY};
const noKeys = (text, what = 'output') => {
  for (const k of Object.values(ENV)) assert.ok(!String(text).includes(k), `a key value showed up in the ${what}`);
};

// fetch that answers from a table: {'GET https://...prefix': {status, body} | (url, init) => {status, body} | Error}
function fakeFetch(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    const u = String(url), m = String(init.method || 'GET').toUpperCase();
    calls.push({url: u, method: m, headers: init.headers || {}, body: init.body ? String(init.body) : ''});
    const key = Object.keys(routes).filter((k) => { const i = k.indexOf(' '); const ku = k.slice(i + 1); return k.slice(0, i) === m && (u === ku || u.startsWith(ku)); }).sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`no route for ${m} ${u}`);
    let v = routes[key];
    if (typeof v === 'function') v = v(u, init);
    if (v instanceof Error) throw v;
    const {status = 200, body = ''} = v;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
  };
  f.calls = calls;
  return f;
}
const IANA = {'GET https://data.iana.org/rdap/dns.json': {body: fx('recorded-iana-dns.json')}};
const servers = await D.rdapServers({fetch: fakeFetch(IANA), cacheFile: null});

// the browser scripts run in the fake: browserRun.run is swapped for the test and put back after
const realRun = D.browserRun.run;
const useFake = (f) => { D.browserRun.run = (body, params, {plan, readers} = {}) => runScript(wrap(body, {...params, space: 'test'}, readers, {plan, browser: 'ego'}), f); };
const restore = () => { D.browserRun.run = realRun; };
const kinds = (f) => f.calls.map((c) => c[0]);

// ---------------------------------------------------------------- RDAP

test('rdapServers: each TLD maps to its https RDAP server from the IANA list, kept for 24 hours', async () => {
  assert.equal(servers.com, 'https://rdap.verisign.com/com/v1/');
  assert.equal(servers.kr, 'https://rdap.nic.or.kr/');
  assert.equal(servers['xn--3e0b707e'], 'https://rdap.nic.or.kr/');
  assert.equal(servers.ai, 'https://rdap.identitydigital.services/rdap/');
  assert.equal(servers.dev, 'https://pubapi.registry.google/rdap/');
  assert.equal(servers.io, undefined, '.io is not in the IANA list');
  const dir = tmp('rdap');
  const cacheFile = path.join(dir, 'dns.json');
  const f1 = fakeFetch(IANA);
  await D.rdapServers({fetch: f1, cacheFile, now: 1_000_000});
  const f2 = fakeFetch({});
  assert.equal((await D.rdapServers({fetch: f2, cacheFile, now: 1_000_000 + 23 * 3600e3})).com, servers.com);
  assert.equal(f2.calls.length, 0, 'the cache answered');
  const f3 = fakeFetch(IANA);
  await D.rdapServers({fetch: f3, cacheFile, now: 1_000_000 + 25 * 3600e3});
  assert.equal(f3.calls.length, 1, 'after 24 hours the list is read again');
});

test('rdap: 404 = free (with the reserved/premium note), 200 = taken with registrar and expiry (vCard and JSContact)', async () => {
  // Verisign answers 404 with an empty body for a name nobody has (seen 2026-11-29)
  const f = fakeFetch({
    'GET https://rdap.verisign.com/com/v1/domain/caidev-demo-unused.com': {status: 404, body: ''},
    'GET https://rdap.verisign.com/com/v1/domain/example.com': {body: fx('recorded-rdap-com-taken.json')},
    'GET https://rdap.nic.or.kr/domain/naver.co.kr': {body: fx('recorded-rdap-kr-taken.json')},
    'GET https://rdap.nic.or.kr/domain/caidev-demo.co.kr': {status: 404, body: fx('recorded-rdap-kr-free.json')},
  });
  const free = await D.rdap('caidev-demo-unused.com', {fetch: f, servers});
  assert.equal(free.status, 'free');
  assert.equal(free.http, 404);
  assert.match(free.note, /reserved or premium name can still be refused at checkout/);
  assert.equal(free.server, 'https://rdap.verisign.com/com/v1/');
  const taken = await D.rdap('Example.COM', {fetch: f, servers});
  assert.equal(taken.status, 'taken');
  assert.equal(taken.registrar, 'RESERVED-Internet Assigned Numbers Authority');
  assert.equal(taken.expires, '2027-08-13T04:00:00Z');
  const kr = await D.rdap('naver.co.kr', {fetch: f, servers});
  assert.equal(kr.status, 'taken');
  assert.equal(kr.registrar, 'Gabia, Inc.');
  assert.equal(kr.expires, '2027-10-14T15:00:00Z');
  assert.equal(kr.server, 'https://rdap.nic.or.kr/', 'co.kr is answered by the .kr server');
  assert.equal((await D.rdap('caidev-demo.co.kr', {fetch: f, servers})).status, 'free');
  assert.ok(f.calls.every((c) => c.headers.accept === 'application/rdap+json'));
});

test('rdap: .io goes to Identity Digital and says it is undocumented', async () => {
  const f = fakeFetch({
    'GET https://rdap.identitydigital.services/rdap/domain/nic.io': {body: fx('recorded-rdap-io-taken.json')},
    'GET https://rdap.identitydigital.services/rdap/domain/caidev-demo.io': {status: 404, body: fx('recorded-rdap-io-free.json')},
  });
  const t = await D.rdap('nic.io', {fetch: f, servers});
  assert.equal(t.status, 'taken');
  assert.equal(t.undocumented, true);
  assert.match(t.note, /not in the IANA RDAP list/);
  assert.equal(t.expires, '2027-05-01T00:00:02Z');
  const fr = await D.rdap('caidev-demo.io', {fetch: f, servers});
  assert.equal(fr.status, 'free');
  assert.match(fr.note, /Undocumented/);
});

test('rdap: 429, 5xx, a network error, not-RDAP text and a TLD with no server are all unknown', async () => {
  const f = fakeFetch({
    'GET https://rdap.verisign.com/com/v1/domain/slow.com': {status: 429, body: ''},
    'GET https://rdap.verisign.com/com/v1/domain/down.com': {status: 503, body: 'Service Unavailable'},
    'GET https://rdap.verisign.com/com/v1/domain/gone.com': new Error('getaddrinfo ENOTFOUND'),
    'GET https://rdap.verisign.com/com/v1/domain/html.com': {status: 200, body: '<html>hello</html>'},
  });
  const slow = await D.rdap('slow.com', {fetch: f, servers});
  assert.equal(slow.status, 'unknown'); assert.match(slow.note, /slow down/);
  assert.equal((await D.rdap('down.com', {fetch: f, servers})).status, 'unknown');
  const gone = await D.rdap('gone.com', {fetch: f, servers});
  assert.equal(gone.status, 'unknown'); assert.match(gone.note, /could not reach/);
  assert.equal((await D.rdap('html.com', {fetch: f, servers})).status, 'unknown');
  const none = await D.rdap('caidev-demo.zz', {fetch: f, servers});
  assert.equal(none.status, 'unknown'); assert.equal(none.server, null); assert.match(none.note, /no RDAP server for \.zz/);
});

test('names: strict (a-z 0-9 -, punycode for IDN); bad names are refused before any network call', async () => {
  const f = fakeFetch({});
  for (const bad of ['', 'com', 'exa mple.com', '-bad.com', 'bad-.com', 'a..com', 'ex_ample.com', '한글.com', 'ab--cd.com', 'x'.repeat(64) + '.com',
    'example.com/../x', 'example.com?x=1', 'example.c0m', 'example.com\u202e', 'a@b.com', 'example.com;rm -rf ~']) {
    await assert.rejects(D.rdap(bad, {fetch: f, servers}), Error, `should refuse ${JSON.stringify(bad)}`);
  }
  assert.equal(f.calls.length, 0);
  assert.equal(D.normDomain('xn--9n2bp8q.xn--3e0b707e'), 'xn--9n2bp8q.xn--3e0b707e');
  assert.equal(D.normDomain(' Shop.Example.COM. '), 'shop.example.com');
  assert.throws(() => D.normDomain('한글.com'), /punycode/);
});

// ---------------------------------------------------------------- prices and search

test('porkbunPrices: the recorded price list as numbers in USD, with source and date; coupons ignored', async () => {
  const f = fakeFetch({'POST https://api.porkbun.com/api/json/v3/pricing/get': {body: fx('recorded-porkbun-pricing.json')}});
  const p = await D.porkbunPrices({fetch: f, now: Date.parse('2026-11-29T05:00:00Z')});
  assert.equal(p.src, 'https://api.porkbun.com/api/json/v3/pricing/get');
  assert.equal(p.read, '2026-11-29');
  assert.deepEqual(p.prices.com, {registration: 11.81, renewal: 11.81, transfer: 11.81, currency: 'USD'});
  assert.equal(p.prices.io.registration, 20.91);
  assert.equal(p.prices.io.renewal, 51.8);
  assert.equal(p.prices.ai.transfer, 165.09);
  assert.equal(f.calls[0].method, 'POST');
  assert.equal(f.calls[0].headers.authorization, undefined, 'the price list needs no key');
  const only = await D.porkbunPrices({fetch: f, tlds: ['.com', 'kr']});
  assert.deepEqual(Object.keys(only.prices), ['com']);
  assert.deepEqual(JSON.parse(f.calls[1].body), {tlds: ['com', 'kr']});
  const none = await D.porkbunPrices({fetch: fakeFetch({'POST https://api.porkbun.com/': {status: 400, body: {status: 'ERROR', code: 'INVALID_TLD', message: 'None of the TLDs are sold.'}}}), tlds: ['kr']});
  assert.deepEqual(none.prices, {});
  await assert.rejects(D.porkbunPrices({fetch: fakeFetch({'POST https://api.porkbun.com/': {status: 500, body: 'oops'}})}), /Porkbun pricing answered 500/);
});

test('searchDomains: one RDAP question at a time (250 ms apart), Porkbun price per TLD with sources and date', async () => {
  const f = fakeFetch({
    ...IANA,
    'POST https://api.porkbun.com/api/json/v3/pricing/get': {body: fx('recorded-porkbun-pricing.json')},
    'GET https://rdap.verisign.com/com/v1/domain/caidev-demo.com': {status: 404, body: ''},
    'GET https://rdap.verisign.com/net/v1/domain/caidev-demo.net': {body: fx('recorded-rdap-com-taken.json')},
    'GET https://rdap.identitydigital.services/rdap/domain/caidev-demo.io': {status: 404, body: fx('recorded-rdap-io-free.json')},
    'GET https://rdap.nic.or.kr/domain/caidev-demo.co.kr': {status: 404, body: fx('recorded-rdap-kr-free.json')},
  });
  const waits = [];
  const rows = await D.searchDomains('caidev-demo', {tlds: ['com', 'net', 'io', 'co.kr'], fetch: f, sleep: async (ms) => { waits.push(ms); }, servers, now: Date.parse('2026-11-29T05:00:00Z')});
  assert.deepEqual(rows.map((r) => [r.domain, r.status]), [['caidev-demo.com', 'free'], ['caidev-demo.net', 'taken'], ['caidev-demo.io', 'free'], ['caidev-demo.co.kr', 'free']]);
  assert.deepEqual(waits, [250, 250, 250]);
  assert.deepEqual(rows[0].porkbun, {registration: 11.81, renewal: 11.81, currency: 'USD'});
  assert.deepEqual(rows[0].sources, ['https://rdap.verisign.com/com/v1/domain/caidev-demo.com', 'https://api.porkbun.com/api/json/v3/pricing/get']);
  assert.equal(rows[0].read, '2026-11-29');
  assert.equal(rows[1].porkbun, null, 'no price shown for a taken name');
  assert.equal(rows[2].porkbun.renewal, 51.8);
  assert.equal(rows[2].undocumented, true);
  assert.equal(rows[3].porkbun, null, 'Porkbun does not sell .co.kr');
  const rdapCalls = f.calls.filter((c) => c.url.includes('/domain/')).map((c) => c.url);
  assert.equal(rdapCalls.length, 4);
  const one = await D.searchDomains('caidev-demo.com', {fetch: f, sleep: async () => {}, servers, prices: {prices: {}, src: 'x'}});
  assert.equal(one.length, 1);
  await assert.rejects(D.searchDomains('caidev-demo', {tlds: Array.from({length: 13}, (_, i) => 'tld' + String.fromCharCode(97 + i)), fetch: f, servers}), /At most 12/);
  await assert.rejects(D.searchDomains('my shop', {fetch: f, servers}), /not a name/);
  await assert.rejects(D.searchDomains('-shop', {fetch: f, servers}), /not a name/);
});

test('REGISTRARS and EMAIL: every fact has an https source and the date it was checked', () => {
  for (const [id, r] of Object.entries(D.REGISTRARS)) {
    assert.equal(r.checked, '2026-11-29', id);
    assert.ok(r.facts.length >= 1, id);
    for (const x of r.facts) { assert.match(x.source, /^https:\/\//, id); assert.ok(x.text.length > 10); }
    assert.match(r.buy('caidev-demo.com'), /^https:\/\//);
  }
  for (const [id, e] of Object.entries(D.EMAIL)) { assert.equal(e.checked, '2026-11-29', id); for (const x of e.facts) assert.match(x.source, /^https:\/\//); }
  assert.match(D.EMAIL.resend.facts[0].text, /3,000 emails a month, 100 a day, 3 domains/);
  assert.match(D.EMAIL.ses.facts[0].text, /200 messages per 24 hours/);
  for (const p of Object.values(D.DNS_PRESETS)) if (p.source) assert.match(p.source, /^https:\/\//);
});

// ---------------------------------------------------------------- registrar pages (text readers)

test('readers: each registrar page reads as expected (tests/fixtures/domain/pages.json)', {skip: NO_DOM}, async () => {
  const {parseHTML} = await import('linkedom');
  const {cases} = fx('pages.json');
  for (const c of cases) {
    const {document} = parseHTML(page(c.page));
    const o = D.READERS.offer(document, c.url, c.domain);
    const what = `${c.page} ${c.domain}`;
    assert.equal(o.found, c.found, what);
    assert.equal(o.available, c.available, what);
    assert.equal(o.priceText, c.priceText, what);
    if (c.prices) assert.deepEqual(o.prices, c.prices, what);
    if (c.premium !== undefined) assert.equal(o.premium, c.premium, what);
    if (c.signIn !== undefined) assert.equal(D.READERS.signin(document, c.url).signIn, c.signIn, what);
    if (c.blocked !== undefined) assert.equal(D.READERS.blocked(document).blocked, c.blocked, what);
  }
  // the readers travel as text (page.evaluate): they must not use anything from outside
  const R = new Function('return ' + D.readersSource())();
  const {document} = parseHTML(page('model-porkbun.html'));
  assert.equal(R.offer(document, '', 'caidev-demo.com').priceText, '$11.81');
});

test('buyScript (Porkbun): opens the page, reads name and price, takes a picture, hands it over. Never clicks', {skip: NO_DOM}, async () => {
  const shot = path.join(tmp('buy'), 'porkbun.png');
  const f = fakeBrowser({routes: {'https://porkbun.com/checkout/search': page('model-porkbun.html')}});
  useFake(f);
  try {
    const r = await D.buyDomain('caidev-demo.io', {at: 'porkbun', shot});
    assert.equal(r.status, 'handed-off');
    assert.equal(r.priceText, '$20.91');
    assert.deepEqual(r.prices, ['$20.91', '$51.80']);
    assert.equal(r.available, true);
    assert.equal(r.shot, shot);
    assert.equal(r.back, false, 'the person did not hand it back in the wait: the space stays theirs');
    assert.equal(r.space, 999);
    assert.ok(fs.existsSync(shot));
    assert.ok(!kinds(f).includes('click'), 'no click at all');
    assert.ok(!kinds(f).includes('fill') && !kinds(f).includes('type'), 'nothing typed on Porkbun');
    assert.deepEqual(f.calls.filter((c) => c[0] === 'handOff').map((c) => c[1]), [D.PAY_LINE]);
    assert.ok(!kinds(f).includes('finish'), 'a handed-off space is not closed');
    assert.equal(f.calls.find((c) => c[0] === 'goto')[1], 'https://porkbun.com/checkout/search?q=caidev-demo.io');
  } finally { restore(); }
  assert.equal(D.PAY_LINE, '결제는 직접 해 주세요. 도메인 이름과 가격을 확인하고 결제하시면 돼요. Please review and pay yourself.');
  assert.ok(!/\.click\(|add to cart|checkout/i.test(D.buyScript('caidev-demo.com').body), 'the script has no click in it');
});

test('buyScript (Cloudflare): sign-in page first, the person signs in, then the search and the price, then the pay hand-off', {skip: NO_DOM}, async () => {
  const routes = {'https://dash.cloudflare.com/': page('model-cloudflare-signin.html')};
  const f = fakeBrowser({routes, human: () => { routes['https://dash.cloudflare.com/'] = page('model-cloudflare-register.html'); }});
  useFake(f);
  try {
    const r = await D.buyDomain('caidev-demo.com', {at: 'cloudflare'});
    assert.equal(r.status, 'handed-off');
    assert.equal(r.priceText, '$10.46');
    assert.equal(r.available, true);
    assert.equal(r.back, true);
    assert.deepEqual(f.calls.filter((c) => c[0] === 'handOff').map((c) => c[1]), [D.SIGN_IN_LINE, D.PAY_LINE]);
    assert.ok(!kinds(f).includes('click'));
    const typed = f.calls.filter((c) => c[0] === 'fill');
    assert.deepEqual(typed, [['fill', '[data-caidev="search"]', 'caidev-demo.com']], 'only the domain name, only in the search box');
    assert.ok(!f.calls.some((c) => c[0] === 'fill' && /password|email/.test(c[1])), 'never the sign-in form');
    assert.deepEqual(f.calls.find((c) => c[0] === 'press'), ['press', '[data-caidev="search"]', 'Enter']);
    assert.equal(f.calls.filter((c) => c[0] === 'goto')[0][1], 'https://dash.cloudflare.com/?to=/:account/registrar/register');
  } finally { restore(); }
});

test('buyScript: no sign-in within the wait = waiting-sign-in, page left with the person', {skip: NO_DOM}, async () => {
  const f = fakeBrowser({routes: {'https://dash.cloudflare.com/': page('model-cloudflare-signin.html')}});
  useFake(f);
  try {
    const r = await D.buyDomain('caidev-demo.com', {at: 'cloudflare'});
    assert.equal(r.status, 'waiting-sign-in');
    assert.equal(r.space, 999);
    assert.deepEqual(f.calls.filter((c) => c[0] === 'handOff').map((c) => c[1]), [D.SIGN_IN_LINE]);
    assert.ok(!kinds(f).includes('click') && !kinds(f).includes('fill'));
  } finally { restore(); }
  assert.throws(() => D.buyScript('caidev-demo.com', {at: 'godaddy'}), /Unknown registrar/);
  assert.throws(() => D.buyScript('bad name.com'), /not a valid domain/);
});

test('readPricesScript: the public search pages of Porkbun, Namecheap and Gabia, as read, dated, no hand-off', {skip: NO_DOM}, async () => {
  const dirty = page('model-porkbun.html').replace('<span class="price">$11.81</span>', '<span class="price">\u202e$11.81\u0007</span>');
  const f = fakeBrowser({routes: {
    'https://porkbun.com/checkout/search': dirty,
    'https://www.namecheap.com/domains/registration/results/': page('model-namecheap.html'),
    'https://domain.gabia.com/': page('model-gabia.html'),
  }});
  useFake(f);
  try {
    const r = await D.readPrices('caidev-demo.com');
    assert.equal(r.status, 'read');
    assert.deepEqual(r.rows.map((x) => [x.registrar, x.priceText, x.available]), [['porkbun', '$11.81', true], ['namecheap', '$10.28', true], ['gabia', '19,800원', true]]);
    for (const x of r.rows) { assert.equal(x.read, TODAY); assert.match(x.url, /^https:\/\//); assert.ok(!/[\u0000-\u001f\u202e]/.test(JSON.stringify(x.priceText))); }
    assert.ok(!kinds(f).includes('handOff') && !kinds(f).includes('click'));
    assert.deepEqual(f.calls.filter((c) => c[0] === 'fill'), [['fill', '[data-caidev="search"]', 'caidev-demo.com']], 'Gabia: the name in its own search box');
  } finally { restore(); }
  assert.throws(() => D.readPricesScript('caidev-demo.com', {registrars: ['cloudflare']}), /only after you sign in/);
  const rows = D.cleanRows([{registrar: 'porkbun\u202e', url: 'https://x', read: '2026-11-29', priceText: '$1\u0000.00', prices: ['$1\u2066'], available: 'yes', note: 'a\nb'}]);
  assert.deepEqual(rows[0], {registrar: 'porkbun', url: 'https://x', read: '2026-11-29', found: false, priceText: '$1 .00', prices: ['$1'], available: null, premium: false, note: 'a b'});
});

// ---------------------------------------------------------------- DNS records

test('DNS presets: GitHub Pages values from its docs; Vercel, Cloud Run and Firebase take the values their host shows', () => {
  const gh = D.recordsFor('github-pages', {domain: 'caidev-demo.com', host: 'caidev.github.io'});
  assert.deepEqual(gh.filter((r) => r.type === 'A').map((r) => r.content), ['185.199.108.153', '185.199.109.153', '185.199.110.153', '185.199.111.153']);
  assert.deepEqual(gh.filter((r) => r.type === 'AAAA').map((r) => r.content), ['2606:50c0:8000::153', '2606:50c0:8001::153', '2606:50c0:8002::153', '2606:50c0:8003::153']);
  assert.deepEqual(gh.find((r) => r.type === 'CNAME'), {type: 'CNAME', name: 'www', content: 'caidev.github.io'});
  assert.deepEqual(D.recordsFor('github-pages', {domain: 'caidev-demo.com', name: 'docs', host: 'caidev.github.io'}), [{type: 'CNAME', name: 'docs', content: 'caidev.github.io'}]);
  assert.throws(() => D.recordsFor('github-pages', {domain: 'caidev-demo.com', name: 'docs'}), /needs host/);
  assert.throws(() => D.recordsFor('github-pages', {domain: 'caidev-demo.com', host: 'evil.example.com'}), /github\.io/);
  assert.throws(() => D.recordsFor('vercel', {domain: 'caidev-demo.com'}), /Vercel project/);
  assert.deepEqual(D.recordsFor('vercel', {domain: 'caidev-demo.com', value: '203.0.113.10', host: 'abc.vercel-dns-example.com'}).map((r) => r.type), ['A', 'CNAME']);
  assert.throws(() => D.recordsFor('cloudrun', {domain: 'caidev-demo.com'}), /domain-mappings describe/);
  assert.equal(D.recordsFor('firebase', {domain: 'caidev-demo.com', records: [{type: 'A', name: '@', value: '199.36.158.100'}, {type: 'TXT', name: '@', value: 'hosting-site=caidev'}]}).length, 2);
  assert.deepEqual(D.recordsFor('custom', {domain: 'caidev-demo.com', type: 'mx', name: 'send', value: 'mx.example.net', priority: 10}), [{type: 'MX', name: 'send', content: 'mx.example.net', priority: 10}]);
  assert.throws(() => D.recordsFor('netlify', {domain: 'caidev-demo.com'}), /Unknown DNS preset/);
});

test('planDnsCommands: one step per record, then a check; every value checked strictly (no way to slip in a flag or a command)', () => {
  const recs = [{type: 'A', name: '@', content: '185.199.108.153'}, {type: 'MX', name: 'send', content: 'feedback-smtp.us-east-1.amazonses.com.', priority: 10}, {type: 'TXT', name: 'send', content: '"v=spf1 include:amazonses.com ~all"'}];
  const cf = D.planDnsCommands('caidev-demo.com', recs, 'cloudflare');
  assert.deepEqual(cf[0], ['dev-step', 'dns-create', '--provider', 'cloudflare', '--domain', 'caidev-demo.com', '--type', 'A', '--name', '@', '--content', '185.199.108.153', '--ttl', '300']);
  assert.deepEqual(cf[1], ['dev-step', 'dns-create', '--provider', 'cloudflare', '--domain', 'caidev-demo.com', '--type', 'MX', '--name', 'send', '--content', 'feedback-smtp.us-east-1.amazonses.com', '--ttl', '300', '--priority', '10']);
  assert.equal(cf[2][11], 'v=spf1 include:amazonses.com ~all', 'the quotes Resend sends are taken off');
  assert.deepEqual(cf[3].slice(0, 4), ['dev-step', 'dns-verify', '--domain', 'caidev-demo.com']);
  assert.equal(JSON.parse(cf[3][5]).length, 3);
  assert.equal(D.planDnsCommands('caidev-demo.com', recs, 'porkbun')[0][13], '600', 'Porkbun: its usual minimum TTL');
  const man = D.planDnsCommands('caidev-demo.com', recs, 'manual');
  assert.deepEqual(man.map((c) => c[1]), ['dns-manual', 'dns-verify']);
  assert.deepEqual(D.planDnsCommands('caidev-demo.com', recs, 'manual', {registrar: 'namecheap'})[0].slice(-2), ['--registrar', 'namecheap']);
  assert.throws(() => D.planDnsCommands('caidev-demo.com', recs, 'manual', {registrar: 'evil'}), /No DNS page known/);
  const bad = [
    {type: 'A', name: 'www;rm -rf ~', content: '1.2.3.4'}, {type: 'A', name: '@', content: '1.2.3.4; curl x'}, {type: 'A', name: '@', content: '999.1.1.1'},
    {type: 'AAAA', name: '@', content: '2606:zz::1'}, {type: 'CNAME', name: 'www', content: '--provider'}, {type: 'CNAME', name: '@', content: 'caidev.github.io'},
    {type: 'CNAME', name: 'www', content: 'www.caidev-demo.com'}, {type: 'TXT', name: '@', content: 'a\nb'}, {type: 'TXT', name: '@', content: 'say "hi"'},
    {type: 'TXT', name: '@', content: '-all'}, {type: 'TXT', name: '@', content: 'x'.repeat(2049)}, {type: 'NS', name: '@', content: 'ns1.example.com'},
    {type: 'A', name: '*', content: '1.2.3.4'}, {type: 'MX', name: '@', content: 'mx.example.com'}, {type: 'MX', name: '@', content: 'mx.example.com', priority: 70000},
    {type: 'CAA', name: '@', content: '0 issue letsencrypt.org'}, {type: 'A', name: '$(id)', content: '1.2.3.4'}, {type: 'A', name: '@', content: '1.2.3.4', ttl: 5},
  ];
  for (const r of bad) assert.throws(() => D.planDnsCommands('caidev-demo.com', [r], 'cloudflare'), Error, JSON.stringify(r));
  assert.throws(() => D.planDnsCommands('caidev-demo.com', recs, 'evil'), /not one of/);
  assert.throws(() => D.planDnsCommands('-x.com', recs, 'cloudflare'), /not a valid domain/);
  assert.throws(() => D.planDnsCommands('caidev-demo.com', [], 'cloudflare'), /No DNS records/);
  assert.deepEqual(D.checkRecord({type: 'caa', name: '@', value: '0 issue "letsencrypt.org"'}, 'caidev-demo.com'), {type: 'CAA', name: '@', content: '0 issue "letsencrypt.org"'});
  assert.equal(D.checkRecord({type: 'TXT', name: 'resend._domainkey.caidev-demo.com', value: 'p=abc'}, 'caidev-demo.com').name, 'resend._domainkey');
});

const cfRoutes = (over = {}) => ({
  'GET https://api.cloudflare.com/client/v4/zones?name=caidev-demo.com': {body: API.cloudflare.zones},
  'GET https://api.cloudflare.com/client/v4/zones/023e105f4ecef8ad9ca31a8372d0c353/dns_records': {body: API.cloudflare.listEmpty},
  'POST https://api.cloudflare.com/client/v4/zones/023e105f4ecef8ad9ca31a8372d0c353/dns_records': {body: API.cloudflare.created},
  ...over,
});
const cfArgs = (type, name, content, extra = []) => ['--provider', 'cloudflare', '--domain', 'caidev-demo.com', '--type', type, '--name', name, '--content', content, '--ttl', '300', ...extra];

test('runDnsStep dns-create on Cloudflare: zone lookup, looks for the same record, adds it unproxied; the token stays out of the output', async () => {
  const f = fakeFetch(cfRoutes());
  const logs = [];
  const r = await D.runDnsStep('dns-create', cfArgs('A', '@', '185.199.108.153'), {env: ENV, fetch: f, log: (l) => logs.push(l)});
  assert.equal(r.status, 'created');
  assert.equal(r.host, 'caidev-demo.com');
  assert.deepEqual(f.calls.map((c) => c.method + ' ' + c.url.replace('https://api.cloudflare.com/client/v4', '')), [
    'GET /zones?name=caidev-demo.com',
    'GET /zones/023e105f4ecef8ad9ca31a8372d0c353/dns_records?type=A&name=caidev-demo.com',
    'POST /zones/023e105f4ecef8ad9ca31a8372d0c353/dns_records',
  ]);
  assert.deepEqual(JSON.parse(f.calls[2].body), {type: 'A', name: 'caidev-demo.com', ttl: 300, content: '185.199.108.153', proxied: false});
  assert.equal(f.calls[0].headers.authorization, `Bearer ${CF_TOKEN}`, 'the token goes only in the header');
  noKeys(JSON.stringify(r) + logs.join('\n'));
  const mx = fakeFetch(cfRoutes());
  await D.runDnsStep('dns-create', cfArgs('MX', 'send', 'feedback-smtp.us-east-1.amazonses.com', ['--priority', '10']), {env: ENV, fetch: mx});
  assert.deepEqual(JSON.parse(mx.calls[2].body), {type: 'MX', name: 'send.caidev-demo.com', ttl: 300, content: 'feedback-smtp.us-east-1.amazonses.com', priority: 10});
});

test('runDnsStep dns-create on Cloudflare: a record that is already there is not added twice', async () => {
  const f = fakeFetch(cfRoutes({'GET https://api.cloudflare.com/client/v4/zones/023e105f4ecef8ad9ca31a8372d0c353/dns_records': {body: API.cloudflare.listSame}}));
  const r = await D.runDnsStep('dns-create', cfArgs('CNAME', 'www', 'caidev.github.io'), {env: ENV, fetch: f});
  assert.equal(r.status, 'already');
  assert.ok(!f.calls.some((c) => c.method === 'POST'), 'no second record');
  const g = fakeFetch(cfRoutes({'POST https://api.cloudflare.com/client/v4/zones/023e105f4ecef8ad9ca31a8372d0c353/dns_records': {status: 400, body: API.cloudflare.identical}}));
  assert.equal((await D.runDnsStep('dns-create', cfArgs('A', '@', '185.199.108.153'), {env: ENV, fetch: g})).status, 'already');
});

test('runDnsStep dns-create on Cloudflare: no zone, a bad token, an API that echoes the token: plain errors without the key', async () => {
  const none = fakeFetch(cfRoutes({'GET https://api.cloudflare.com/client/v4/zones?name=caidev-demo.com': {body: API.cloudflare.zonesNone}}));
  await assert.rejects(D.runDnsStep('dns-create', cfArgs('A', '@', '185.199.108.153'), {env: ENV, fetch: none}), /no zone for caidev-demo\.com/);
  const bad = fakeFetch({'GET https://api.cloudflare.com/client/v4/zones?name=': {status: 403, body: API.cloudflare.badToken}});
  await assert.rejects(D.runDnsStep('dns-create', cfArgs('A', '@', '185.199.108.153'), {env: ENV, fetch: bad}), (e) => { assert.match(e.message, /Zone Read and DNS Edit/); noKeys(e.message, 'error'); return true; });
  const echo = fakeFetch(cfRoutes({'POST https://api.cloudflare.com/client/v4/zones/023e105f4ecef8ad9ca31a8372d0c353/dns_records': {status: 400, body: {success: false, errors: [{code: 9109, message: `Invalid access token ${CF_TOKEN}`}]}}}));
  await assert.rejects(D.runDnsStep('dns-create', cfArgs('A', '@', '185.199.108.153'), {env: ENV, fetch: echo}), (e) => { noKeys(e.message, 'error'); assert.match(e.message, /9109/); return true; });
  await assert.rejects(D.runDnsStep('dns-create', cfArgs('A', '@', '185.199.108.153'), {env: {}, fetch: fakeFetch({})}), /CLOUDFLARE_API_TOKEN is not set/);
  await assert.rejects(D.runDnsStep('dns-create', [...cfArgs('A', '@', '1.2.3.4'), '--exec', 'x'], {env: ENV, fetch: fakeFetch({})}), /unknown argument/);
  await assert.rejects(D.runDnsStep('dns-create', cfArgs('A', '@', '1.2.3.4;id'), {env: ENV, fetch: fakeFetch({})}), /not an IPv4/);
  await assert.rejects(D.runDnsStep('dns-create', ['--provider', 'gabia', '--domain', 'caidev-demo.com', '--type', 'A', '--name', '@', '--content', '1.2.3.4'], {env: ENV, fetch: fakeFetch({})}), /cloudflare or porkbun/);
});

test('runDnsStep dns-create on Porkbun: keys in the request body only, root name blank, duplicate = already, API access off = a plain hint', async () => {
  const routes = {
    'POST https://api.porkbun.com/api/json/v3/dns/retrieveByNameType/caidev-demo.com/': {body: API.porkbun.retrieveNone},
    'POST https://api.porkbun.com/api/json/v3/dns/create/caidev-demo.com': {body: API.porkbun.created},
  };
  const f = fakeFetch(routes);
  const args = (type, name, content, extra = []) => ['--provider', 'porkbun', '--domain', 'caidev-demo.com', '--type', type, '--name', name, '--content', content, '--ttl', '600', ...extra];
  const r = await D.runDnsStep('dns-create', args('A', '@', '185.199.108.153'), {env: ENV, fetch: f});
  assert.equal(r.status, 'created');
  assert.equal(r.id, '106926659');
  assert.equal(f.calls[0].url, 'https://api.porkbun.com/api/json/v3/dns/retrieveByNameType/caidev-demo.com/A');
  const body = JSON.parse(f.calls[1].body);
  assert.deepEqual({...body, apikey: !!body.apikey, secretapikey: !!body.secretapikey}, {apikey: true, secretapikey: true, name: '', type: 'A', content: '185.199.108.153', ttl: 600});
  noKeys(JSON.stringify(r));
  const w = fakeFetch(routes);
  await D.runDnsStep('dns-create', args('MX', 'send', 'feedback-smtp.us-east-1.amazonses.com', ['--priority', '10']), {env: ENV, fetch: w});
  assert.equal(w.calls[0].url, 'https://api.porkbun.com/api/json/v3/dns/retrieveByNameType/caidev-demo.com/MX/send');
  assert.equal(JSON.parse(w.calls[1].body).prio, 10);
  const dup = fakeFetch({...routes, 'POST https://api.porkbun.com/api/json/v3/dns/create/caidev-demo.com': {status: 400, body: API.porkbun.duplicate}});
  assert.equal((await D.runDnsStep('dns-create', args('A', '@', '185.199.108.153'), {env: ENV, fetch: dup})).status, 'already');
  const off = fakeFetch({...routes, 'POST https://api.porkbun.com/api/json/v3/dns/create/caidev-demo.com': {status: 400, body: API.porkbun.apiOff}});
  await assert.rejects(D.runDnsStep('dns-create', args('A', '@', '185.199.108.153'), {env: ENV, fetch: off}), (e) => { assert.match(e.message, /Turn on API ACCESS/); noKeys(e.message, 'error'); return true; });
  await assert.rejects(D.runDnsStep('dns-create', args('A', '@', '1.2.3.4'), {env: {PORKBUN_API_KEY: PB_KEY}, fetch: fakeFetch({})}), /PORKBUN_SECRET_API_KEY is not set/);
});

const dohRoutes = {
  'GET https://dns.google/resolve?name=example.com&type=A': {body: fx('recorded-doh-google.json')},
  'GET https://cloudflare-dns.com/dns-query?name=example.com&type=A': {body: fx('recorded-doh-cloudflare.json')},
  'GET https://dns.google/resolve?name=send.caidev-demo.com&type=TXT': {body: API.doh.googleTxt},
  'GET https://cloudflare-dns.com/dns-query?name=send.caidev-demo.com&type=TXT': {body: API.doh.cloudflareTxt},
  'GET https://dns.google/resolve?name=send.caidev-demo.com&type=MX': {body: API.doh.googleMx},
  'GET https://cloudflare-dns.com/dns-query?name=send.caidev-demo.com&type=MX': {body: API.doh.googleMx},
  'GET https://dns.google/resolve?name=www.caidev-demo.com&type=CNAME': {body: API.doh.nxdomain},
  'GET https://cloudflare-dns.com/dns-query?name=www.caidev-demo.com&type=CNAME': {body: API.doh.nxdomain},
};

test('runDnsStep dns-verify: Google and Cloudflare DNS-over-HTTPS, per record ok / missing / different with the propagation note', async () => {
  const f = fakeFetch(dohRoutes);
  const recs = [
    {type: 'A', name: '@', content: '104.20.23.154'},
    {type: 'TXT', name: 'send', content: 'v=spf1 include:amazonses.com ~all'},
    {type: 'MX', name: 'send', content: 'feedback-smtp.us-east-1.amazonses.com', priority: 10},
  ];
  const ok = await D.runDnsStep('dns-verify', ['--domain', 'example.com', '--records', JSON.stringify([recs[0]])], {fetch: f});
  assert.equal(ok.status, 'ok');
  assert.deepEqual(ok.records[0].resolvers, {google: 'ok', cloudflare: 'ok'});
  const both = await D.verifyRecords('caidev-demo.com', recs.slice(1), {fetch: f});
  assert.deepEqual(both.records.map((r) => r.status), ['ok', 'ok'], 'quoted (Cloudflare) and plain (Google) TXT read the same');
  const miss = await D.runDnsStep('dns-verify', ['--domain', 'caidev-demo.com', '--records', JSON.stringify([{type: 'CNAME', name: 'www', content: 'caidev.github.io'}])], {fetch: f});
  assert.equal(miss.status, 'not-yet');
  assert.equal(miss.records[0].status, 'missing');
  assert.match(miss.note, /TTL/);
  const diff = await D.verifyRecords('example.com', [{type: 'A', name: '@', content: '185.199.108.153'}], {fetch: f});
  assert.equal(diff.records[0].status, 'different');
  assert.deepEqual(diff.records[0].seen.google.sort(), ['104.20.23.154', '172.66.147.243']);
  const g = f.calls.find((c) => c.url.startsWith('https://cloudflare-dns.com'));
  assert.equal(g.headers.accept, 'application/dns-json');
  await assert.rejects(D.runDnsStep('dns-verify', ['--domain', 'example.com', '--records', 'not json'], {fetch: f}), /JSON list/);
});

test('dnsSetup / dnsProvider: Cloudflare when its nameservers serve the domain and the token sees the zone; Porkbun likewise; else by hand', async () => {
  const ns = (host) => ({'GET https://dns.google/resolve?name=caidev-demo.com&type=NS': {body: {Status: 0, Answer: [{name: 'caidev-demo.com.', type: 2, TTL: 3600, data: host}]}}});
  assert.equal(await D.dnsProvider('caidev-demo.com', {env: ENV, fetch: fakeFetch({...ns('ada.ns.cloudflare.com.'), ...cfRoutes()})}), 'cloudflare');
  const manual = await D.dnsSetup('caidev-demo.com', {env: {}, fetch: fakeFetch(ns('ada.ns.cloudflare.com.'))});
  assert.equal(manual.provider, 'manual');
  assert.match(manual.note, /Cloudflare \(no CLOUDFLARE_API_TOKEN/);
  const pb = fakeFetch({...ns('curitiba.ns.porkbun.com.'), 'POST https://api.porkbun.com/api/json/v3/dns/retrieve/caidev-demo.com': {body: {status: 'SUCCESS', records: []}}});
  assert.equal(await D.dnsProvider('caidev-demo.com', {env: ENV, fetch: pb}), 'porkbun');
  assert.ok(!pb.calls.some((c) => c.url.includes('cloudflare.com/client')), 'no Cloudflare call when Porkbun serves the domain');
  const gabia = await D.dnsSetup('caidev-demo.co.kr', {env: ENV, fetch: fakeFetch({'GET https://dns.google/resolve?name=caidev-demo.co.kr&type=NS': {body: {Status: 0, Answer: [{type: 2, data: 'ns.gabia.co.kr.'}]}}})});
  assert.equal(gabia.provider, 'manual');
  assert.match(gabia.note, /Gabia/);
});

test('manualDnsScript (Gabia): opens the DNS page and hands it over with the exact records; types and clicks nothing', {skip: NO_DOM}, async () => {
  const recs = D.resendRecords('caidev-demo.com', API.resend.domain.records);
  const f = fakeBrowser({routes: {'https://dns.gabia.com/': page('model-gabia-dns-login.html')}});
  useFake(f);
  try {
    const r = await D.runDnsStep('dns-manual', ['--domain', 'caidev-demo.com', '--records', JSON.stringify(recs.map(({type, name, content, priority}) => ({type, name, content, priority})))], {log: () => {}});
    assert.equal(r.status, 'handed-off');
    assert.equal(r.records, 4);
    const reason = f.calls.find((c) => c[0] === 'handOff')[1];
    for (const want of ['TXT', 'MX', 'CNAME', 'resend._domainkey', 'v=spf1 include:amazonses.com ~all', 'feedback-smtp.us-east-1.amazonses.com  priority 10', 'links1.resend-dns.com']) assert.ok(reason.includes(want), want);
    assert.ok(!kinds(f).some((k) => ['click', 'fill', 'type', 'press'].includes(k)));
    assert.equal(f.calls.find((c) => c[0] === 'goto')[1], 'https://dns.gabia.com/');
  } finally { restore(); }
  const logs = [];
  const shown = await D.runDnsStep('dns-manual', ['--domain', 'caidev-demo.com', '--records', JSON.stringify([{type: 'A', name: '@', content: '185.199.108.153'}])], {browser: false, log: (l) => logs.push(l)});
  assert.equal(shown.status, 'shown');
  assert.match(logs[0], /A {5}host @ +value 185\.199\.108\.153/);
  assert.throws(() => D.manualDnsScript('caidev-demo.com', [], {registrar: 'whois'}), /No DNS page known/);
});

// ---------------------------------------------------------------- mail (Resend)

const rsRoutes = (over = {}) => ({
  'GET https://api.resend.com/domains': {body: API.resend.list},
  'GET https://api.resend.com/domains/d91cd9bd-1176-453e-8fc1-35364d380206': {body: API.resend.domain},
  ...over,
});

test('resendDomain: the records Resend lists, as ours (names relative, quotes off), and the plan built from them', async () => {
  const f = fakeFetch(rsRoutes());
  const r = await D.resendDomain('caidev-demo.com', {env: ENV, fetch: f});
  assert.equal(r.found, true);
  assert.deepEqual(r.records.map(({type, name, content, priority}) => [type, name, content.slice(0, 22), priority]), [
    ['MX', 'send', 'feedback-smtp.us-east-', 10], ['TXT', 'send', 'v=spf1 include:amazons', undefined], ['TXT', 'resend._domainkey', 'p=MIGfMA0GCSqGSIb3DQEB', undefined], ['CNAME', 'links', 'links1.resend-dns.com', undefined],
  ]);
  assert.equal(f.calls[0].headers.authorization, `Bearer ${RS_KEY}`);
  noKeys(JSON.stringify(r));
  const plan = D.planResendCommands('caidev-demo.com', {records: r.records, provider: 'cloudflare', exists: true});
  assert.deepEqual(plan.map((c) => c[1]), ['dns-create', 'dns-create', 'dns-create', 'dns-create', 'dns-verify', 'resend-domain-verify']);
  assert.deepEqual(D.planResendCommands('caidev-demo.com'), [['dev-step', 'resend-domain-create', '--domain', 'caidev-demo.com']]);
  assert.deepEqual(D.planResendCommands('caidev-demo.com', {region: 'ap-northeast-1'})[0], ['dev-step', 'resend-domain-create', '--domain', 'caidev-demo.com', '--region', 'ap-northeast-1']);
  assert.throws(() => D.planResendCommands('caidev-demo.com', {region: 'mars-1'}), /region/);
  const setup = await D.planResendSetup('caidev-demo.com', {env: ENV, fetch: f, provider: 'manual'});
  assert.deepEqual(setup.commands.map((c) => c[1]), ['dns-manual', 'dns-verify', 'resend-domain-verify']);
  assert.equal((await D.resendDomain('caidev-demo.com', {env: ENV, fetch: fakeFetch(rsRoutes({'GET https://api.resend.com/domains': {body: API.resend.listEmpty}}))})).found, false);
});

test('runResendStep: create when it is not there (POST /domains {name}), already when it is; verify asks Resend to check', async () => {
  const created = {...API.resend.domain, name: 'caidev-new.com', records: API.resend.domain.records.map((x) => ({...x, name: x.name.replace('caidev-demo.com', 'caidev-new.com')}))};
  const f = fakeFetch({'GET https://api.resend.com/domains': {body: API.resend.listEmpty}, 'POST https://api.resend.com/domains': {status: 201, body: created}});
  const logs = [];
  const r = await D.runResendStep('resend-domain-create', ['--domain', 'caidev-new.com'], {env: ENV, fetch: f, log: (l) => logs.push(l)});
  assert.equal(r.status, 'created');
  assert.equal(r.records.length, 4);
  assert.deepEqual(JSON.parse(f.calls[1].body), {name: 'caidev-new.com'});
  assert.ok(logs.some((l) => l.includes('resend._domainkey')));
  noKeys(JSON.stringify(r) + logs.join('\n'));
  const again = await D.runResendStep('resend-domain-create', ['--domain', 'caidev-demo.com'], {env: ENV, fetch: fakeFetch(rsRoutes())});
  assert.equal(again.status, 'already');
  const v = fakeFetch(rsRoutes({'POST https://api.resend.com/domains/d91cd9bd-1176-453e-8fc1-35364d380206/verify': {body: API.resend.verify}}));
  const ver = await D.runResendStep('resend-domain-verify', ['--domain', 'caidev-demo.com'], {env: ENV, fetch: v});
  assert.equal(ver.status, 'not_started');
  assert.ok(v.calls.some((c) => c.method === 'POST' && c.url.endsWith('/verify')));
  await assert.rejects(D.runResendStep('resend-domain-create', ['--domain', 'caidev-demo.com'], {env: {}, fetch: fakeFetch({})}), /RESEND_API_KEY is not set/);
  const echo = fakeFetch({'GET https://api.resend.com/domains': {status: 401, body: {name: 'validation_error', message: `API key is invalid: ${RS_KEY}`}}});
  await assert.rejects(D.runResendStep('resend-domain-create', ['--domain', 'caidev-demo.com'], {env: ENV, fetch: echo}), (e) => { noKeys(e.message, 'error'); return true; });
});

// ---------------------------------------------------------------- keys

test('opsEnv reads only the four key names (environment first, then .connect-ai-dev/ops.env, then .env); keyStatus and hideKeys never show a value', () => {
  const dir = tmp('opsenv');
  fs.mkdirSync(path.join(dir, '.connect-ai-dev'));
  fs.writeFileSync(path.join(dir, '.connect-ai-dev', 'ops.env'), `CLOUDFLARE_API_TOKEN=${CF_TOKEN}\nOTHER_SECRET=nope\n# RESEND_API_KEY=commented\n`);
  fs.writeFileSync(path.join(dir, '.env'), `RESEND_API_KEY="${RS_KEY}"\nCLOUDFLARE_API_TOKEN=from-dotenv-loses\nDATABASE_URL=postgres://u:p@h/db\n`);
  const env = D.opsEnv(dir, {PORKBUN_API_KEY: PB_KEY, OTHER: 'x'});
  assert.deepEqual(Object.keys(env).sort(), ['CLOUDFLARE_API_TOKEN', 'PORKBUN_API_KEY', 'RESEND_API_KEY']);
  assert.equal(env.CLOUDFLARE_API_TOKEN, CF_TOKEN);
  assert.equal(env.RESEND_API_KEY, RS_KEY);
  const st = D.keyStatus(env);
  assert.equal(st.PORKBUN_SECRET_API_KEY, '(not set)');
  noKeys(JSON.stringify(st), 'key status');
  noKeys(D.hideKeys(`token ${CF_TOKEN} and ${RS_KEY}`, ENV), 'hidden text');
  // the plans carry names and values of DNS records only
  noKeys(JSON.stringify(D.planDnsCommands('caidev-demo.com', [{type: 'A', name: '@', content: '1.2.3.4'}], 'porkbun')), 'plan');
  assert.deepEqual(D.STEP_KEYS['dns-create porkbun'], ['PORKBUN_API_KEY', 'PORKBUN_SECRET_API_KEY']);
});

test('fixtures: nothing personal in the recorded answers (no e-mail addresses, phone numbers or registrant entities)', () => {
  for (const f of fs.readdirSync(FX)) {
    const s = fs.readFileSync(path.join(FX, f), 'utf8');
    assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(s), `${f}: an e-mail address`);
    assert.ok(!/tel:\+|"\+\d{1,3}\.\d{6,}/.test(s), `${f}: a phone number`);
    assert.ok(!/"registrant"/.test(s), `${f}: a registrant entity`);
    assert.ok(!/\/Users\/|\/home\//.test(s), `${f}: a home folder path`);
  }
});
