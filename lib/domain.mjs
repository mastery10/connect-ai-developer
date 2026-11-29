// Domains: is the name free, what does it cost, and the checkout page handed to you. The kit never buys a domain, never calls a
// registration API and never accepts terms: it reads (RDAP, the registries' own answer; Porkbun's public price list; the
// registrars' public search pages) and then opens the registrar's page in your browser and hands it to you to pay.
// Prices are shown only as read, with the date and where they came from. DNS and mail records: lib/dns.mjs (exported here too).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {normDomain, CHECKED, browserRun, cleanText, show} from './dns.mjs';

export * from './dns.mjs';

// ---------------------------------------------------------------- RDAP: is the name taken? (RFC 7480: 404 = not found)

export const IANA_RDAP = 'https://data.iana.org/rdap/dns.json';
// TLDs that are not in the IANA list but whose registry answers RDAP anyway. Undocumented: it can stop working.
export const UNDOCUMENTED_RDAP = {
  io: {url: 'https://rdap.identitydigital.services/rdap/', note: '.io is not in the IANA RDAP list; Identity Digital (the .io registry operator) answered for .io on ' + CHECKED + '. Undocumented, so it can stop working.'},
};
export const FREE_NOTE = 'free in the registry; a reserved or premium name can still be refused at checkout';
const DAY = 24 * 60 * 60 * 1000;
const defaultCache = () => path.join(os.tmpdir(), 'connect-ai-developer-rdap-dns.json');

// tld -> RDAP base URL (ends in /), from IANA's bootstrap file, kept for 24 hours in cacheFile
export async function rdapServers({fetch = globalThis.fetch, cacheFile = defaultCache(), now = Date.now()} = {}) {
  if (cacheFile) {
    try {
      const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (c && c.servers && typeof c.at === 'number' && now - c.at >= 0 && now - c.at < DAY) return c.servers;
    } catch {}
  }
  const r = await fetch(IANA_RDAP, {signal: AbortSignal.timeout(20000)});
  if (!r.ok) throw new Error(`The IANA RDAP list answered ${r.status}.`);
  const j = await r.json();
  const servers = {};
  for (const [tlds, urls] of j.services || []) {
    const u = (urls || []).find((x) => /^https:\/\/[a-z0-9.-]+(?::\d+)?\//i.test(String(x)));
    if (!u) continue;
    for (const t of tlds || []) servers[String(t).toLowerCase()] = String(u).endsWith('/') ? String(u) : String(u) + '/';
  }
  if (cacheFile) {
    try { fs.mkdirSync(path.dirname(cacheFile), {recursive: true}); fs.writeFileSync(cacheFile, JSON.stringify({at: now, publication: j.publication || null, servers})); } catch {}
  }
  return servers;
}

// the registrar's name from an RDAP answer (vCard "fn" or JSContact "name.full")
function registrarName(j) {
  const e = (j.entities || []).find((x) => (x.roles || []).includes('registrar'));
  if (!e) return null;
  let n = null;
  const v = e.vcardArray && e.vcardArray[1];
  if (Array.isArray(v)) {
    const fn = v.find((x) => x[0] === 'fn' && x[3]);
    const org = v.find((x) => x[0] === 'org' && x[3]);
    n = (fn && fn[3]) || (org && org[3]) || null;
  }
  const c = e.jscontact_card;
  if (!n && c) n = (c.name && c.name.full) || (c.organizations && Object.values(c.organizations).map((o) => o && o.name).find(Boolean)) || null;
  return n ? cleanText(n, 120) : null;
}
const expiration = (j) => {
  const ev = (j.events || []).find((x) => x.eventAction === 'expiration');
  return ev && /^\d{4}-\d\d-\d\dT/.test(String(ev.eventDate)) ? String(ev.eventDate) : null;
};

// {domain, status: 'taken'|'free'|'unknown', http, server, registrar?, expires?, note}
export async function rdap(domain, {fetch = globalThis.fetch, servers = null} = {}) {
  const d = normDomain(domain);
  const map = servers || (await rdapServers({fetch}));
  const labels = d.split('.');
  let server = null, undocumented = null;
  for (let i = 1; i < labels.length && !server; i++) server = map[labels.slice(i).join('.')] || null; // longest suffix first (co.kr, then kr)
  const tld = labels[labels.length - 1];
  if (!server && UNDOCUMENTED_RDAP[tld]) { server = UNDOCUMENTED_RDAP[tld].url; undocumented = UNDOCUMENTED_RDAP[tld].note; }
  if (!server) return {domain: d, status: 'unknown', http: null, server: null, note: `no RDAP server for .${tld} in the IANA list: check at a registrar`};
  const url = server + 'domain/' + d;
  const base = {domain: d, http: null, server, url, ...(undocumented ? {undocumented: true} : {})};
  const say = (note) => (undocumented ? `${note}. ${undocumented}` : note);
  let r, text = '';
  try {
    r = await fetch(url, {headers: {accept: 'application/rdap+json'}, redirect: 'follow', signal: AbortSignal.timeout(15000)});
    text = await r.text().catch(() => '');
  } catch (e) { return {...base, status: 'unknown', note: say(`could not reach the registry (${show(e && e.message)})`)}; }
  base.http = r.status;
  if (r.status === 404) return {...base, status: 'free', note: say(FREE_NOTE)};
  if (r.status === 429) return {...base, status: 'unknown', note: say('the registry asks us to slow down (429): try again in a minute')};
  if (r.status !== 200) return {...base, status: 'unknown', note: say(`the registry answered ${r.status}`)};
  let j;
  try { j = JSON.parse(text); } catch { return {...base, status: 'unknown', note: say('the registry answered, but not with RDAP data')}; }
  if (j && j.errorCode === 404) return {...base, status: 'free', note: say(FREE_NOTE)};
  if (!j || j.objectClassName !== 'domain') return {...base, status: 'unknown', note: say('the registry answered, but not about a domain')};
  return {...base, status: 'taken', registrar: registrarName(j), expires: expiration(j), note: say('registered')};
}

// ---------------------------------------------------------------- prices: Porkbun's public price list (no key)

export const PORKBUN_PRICING = 'https://api.porkbun.com/api/json/v3/pricing/get';

// {read, src, prices: {tld: {registration, renewal, transfer, currency: 'USD'}}}
export async function porkbunPrices({fetch = globalThis.fetch, tlds = null, now = Date.now()} = {}) {
  const want = tlds ? [...new Set(tlds.map((t) => String(t).toLowerCase().replace(/^\./, '')))].filter((t) => /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(t)) : null;
  const read = new Date(now).toISOString().slice(0, 10);
  const r = await fetch(PORKBUN_PRICING, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(want ? {tlds: want} : {}), signal: AbortSignal.timeout(20000)});
  const text = await r.text().catch(() => '');
  let j = null;
  try { j = JSON.parse(text); } catch {}
  if (r.status === 400 && j && j.code === 'INVALID_TLD') return {read, src: PORKBUN_PRICING, prices: {}, unsupported: want || []};
  if (!r.ok || !j || j.status !== 'SUCCESS' || !j.pricing || typeof j.pricing !== 'object') throw new Error(`Porkbun pricing answered ${r.status}${j && j.message ? ': ' + show(j.message) : ''}.`);
  const num = (x) => { const n = Number(x); return x !== '' && x != null && Number.isFinite(n) && n >= 0 ? n : null; };
  const prices = {};
  for (const [t, v] of Object.entries(j.pricing)) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(t) || !v || (want && !want.includes(t))) continue;
    prices[t] = {registration: num(v.registration), renewal: num(v.renewal), transfer: num(v.transfer), currency: 'USD', ...(v.specialType ? {special: cleanText(v.specialType, 40)} : {})};
  }
  return {read, src: PORKBUN_PRICING, prices, ...(Array.isArray(j.unsupported) ? {unsupported: j.unsupported.map((x) => cleanText(x, 40))} : {})};
}

// ---------------------------------------------------------------- search: one name across TLDs

export const DEFAULT_TLDS = ['com', 'net', 'io', 'ai', 'dev', 'app', 'kr', 'co.kr'];
export const MAX_NAMES = 12;
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

// 'myshop' -> myshop.com, myshop.net ... ; 'myshop.com' -> that one name. RDAP one at a time, at least 250 ms apart.
// rows: {domain, status, porkbun: {registration, renewal, currency}|null, sources, read, registrar?, expires?, note}
export async function searchDomains(name, {tlds = DEFAULT_TLDS, fetch = globalThis.fetch, sleep = sleepMs, gapMs = 250, servers = null, prices = null, cacheFile, now = Date.now()} = {}) {
  const n = String(name == null ? '' : name).trim().toLowerCase();
  let names;
  if (n.includes('.')) names = [normDomain(n)];
  else {
    if (!/^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(n) || (/^..--/.test(n) && !n.startsWith('xn--'))) throw new Error(`"${show(name)}" is not a name the kit can look up: a-z, 0-9 and - (an international name in its xn-- form).`);
    names = tlds.map((t) => normDomain(`${n}.${String(t).toLowerCase().replace(/^\./, '')}`));
  }
  names = [...new Set(names)];
  if (names.length > MAX_NAMES) throw new Error(`At most ${MAX_NAMES} names in one search (the registries ask for light use).`);
  const map = servers || (await rdapServers({fetch, ...(cacheFile !== undefined ? {cacheFile} : {}), now}));
  const tldOf = (d) => d.split('.').slice(1).join('.');
  let pb = prices;
  if (!pb) {
    try { pb = await porkbunPrices({fetch, tlds: [...new Set(names.map(tldOf))], now}); } catch (e) { pb = {prices: {}, error: show(e.message)}; }
  }
  const read = new Date(now).toISOString().slice(0, 10);
  const rows = [];
  for (const [i, d] of names.entries()) {
    if (i) await sleep(Math.max(250, gapMs));
    const r = await rdap(d, {fetch, servers: map});
    const p = r.status !== 'taken' && pb.prices ? pb.prices[tldOf(d)] : null;
    rows.push({
      domain: d, status: r.status,
      porkbun: p ? {registration: p.registration, renewal: p.renewal, currency: p.currency} : null,
      sources: [r.url, p ? pb.src : null].filter(Boolean),
      read,
      ...(r.registrar ? {registrar: r.registrar} : {}), ...(r.expires ? {expires: r.expires} : {}),
      note: r.note, ...(r.undocumented ? {undocumented: true} : {}),
    });
  }
  return rows;
}

// ---------------------------------------------------------------- registrars (facts with their source)

export const REGISTRARS = {
  cloudflare: {
    name: 'Cloudflare Registrar', checked: CHECKED,
    buy: () => 'https://dash.cloudflare.com/?to=/:account/registrar/register', searchBox: null, signIn: true, readPrices: false,
    facts: [
      {text: 'Sells at cost: you pay what the registry and ICANN charge, no markup.', source: 'https://developers.cloudflare.com/registrar/'},
      {text: 'Every domain bought there uses Cloudflare nameservers; you cannot switch to another DNS host.', source: 'https://developers.cloudflare.com/registrar/get-started/register-domain/'},
      {text: 'You buy in the dashboard: sign in, review the terms, pay. The kit stops at that page.', source: 'https://developers.cloudflare.com/registrar/get-started/register-domain/'},
      {text: 'DNS records through the API with a token that can edit DNS for the zone (CLOUDFLARE_API_TOKEN).', source: 'https://developers.cloudflare.com/api/resources/dns/subresources/records/methods/create/'},
    ],
  },
  porkbun: {
    name: 'Porkbun', checked: CHECKED,
    buy: (d) => `https://porkbun.com/checkout/search?q=${d}`, searchBox: null, signIn: false, readPrices: true,
    facts: [
      {text: 'Prices for every TLD it sells come from its public pricing API (no key).', source: 'https://porkbun.com/api/json/v3/documentation'},
      {text: 'DNS records through the API with PORKBUN_API_KEY and PORKBUN_SECRET_API_KEY; API access is turned on per domain.', source: 'https://porkbun.com/api/json/v3/documentation'},
      {text: 'Its API can buy domains too; the kit never calls that.', source: 'https://porkbun.com/api/json/v3/documentation'},
    ],
  },
  namecheap: {
    name: 'Namecheap', checked: CHECKED,
    buy: (d) => `https://www.namecheap.com/domains/registration/results/?domain=${d}`, searchBox: null, signIn: false, readPrices: true,
    facts: [
      {text: 'Its API is open only to accounts that meet its conditions (such as 20 or more domains, or $50 on the balance) from a whitelisted IP, so the kit reads the public search page.', source: 'https://www.namecheap.com/support/api/intro/'},
    ],
  },
  gabia: {
    name: 'Gabia', checked: CHECKED,
    buy: () => 'https://domain.gabia.com/', searchBox: 'input[name="new_domain"]', signIn: false, readPrices: true,
    facts: [
      {text: 'Korean registrar for .kr and .co.kr; the search page shows prices in KRW with VAT (부가세 포함).', source: 'https://domain.gabia.com/'},
      {text: 'No public API for your DNS: you add records in its DNS manager yourself (it asks you to sign in); the kit shows the exact records.', source: 'https://dns.gabia.com/'},
    ],
  },
};

// ---------------------------------------------------------------- page readers (run in the browser, and on the test pages)
// Each takes (document, url, arg), is self-contained (it is sent to the page as text) and reads the visible text, not
// the site's markup, so a redesign does not break it as easily. They report what they saw and `null` when unsure.

export const READERS = {
  // the result line for one domain: {found, priceText, prices, available, premium}
  offer: function (doc, url, domain) {
    const clean = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
    const want = String(domain || '').toLowerCase();
    const none = {found: false, priceText: null, prices: [], available: null, premium: false};
    if (!want || !doc.body) return none;
    const SKIP = /^(script|style|noscript|template|svg|head)$/i;
    // hidden copies (closed tabs, a second list still loading) are not what the person sees: skip them
    const hidden = (e) => e.hasAttribute('hidden') || e.getAttribute('aria-hidden') === 'true' || /display\s*:\s*none/i.test(e.getAttribute('style') || '')
      || /(^|[\s_-])(hide|hidden|d-none)(\s|$)/i.test(e.getAttribute('class') || '') || (typeof e.checkVisibility === 'function' && !e.checkVisibility());
    const texts = new Map();
    const walk = (n) => {
      let s = '';
      for (const c of Array.from(n.childNodes || [])) {
        if (c.nodeType === 3) s += c.nodeValue;
        else if (c.nodeType === 1 && !SKIP.test(c.tagName) && !hidden(c)) s += ' ' + walk(c) + ' ';
      }
      texts.set(n, s);
      return s;
    };
    walk(doc.body);
    const norm = (s) => clean(s).toLowerCase().replace(/\s*\.\s*/g, '.');
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const label = want.split('.')[0], tail = want.slice(label.length + 1);
    const end = '(?![a-z0-9-]|\\.[a-z0-9])';
    const hit = new RegExp('(^|[^a-z0-9-])' + esc(want) + end);
    const sib = new RegExp('(^|[^a-z0-9-])' + esc(label) + '\\.(?!' + esc(tail) + end + ')[a-z0-9]');
    const PRICE = /(?:US\$|\$|€|£|₩)\s?\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s?(?:원|USD|KRW)/g;
    let el = null, len = Infinity;
    for (const [n, s] of texts) if (s.length < len && hit.test(norm(s))) { el = n; len = s.length; }
    if (!el) return none;
    // up from the domain's own text to its row: stop at the first price, or before a box that holds the same name in another TLD
    let row = el, priced = null;
    for (let e = el, i = 0; e && i < 8; e = e.parentElement, i++) {
      const s = texts.get(e);
      if (s === undefined || (i > 0 && sib.test(norm(s)))) break;
      row = e;
      if (clean(s).match(PRICE)) { priced = e; break; }
    }
    const t = clean(texts.get(row));
    const prices = [...new Set(((priced && clean(texts.get(priced)).match(PRICE)) || []).map((p) => p.replace(/\s+/g, '')))].slice(0, 4);
    const NO = /\b(taken|unavailable|not available|already registered|registered|in use)\b|등록\s?불가|이미\s?등록|사용\s?중|구매\s?불가|신청\s?불가/i;
    const YES = /\b(available|add to cart|buy now)\b|등록\s?가능|등록할\s?수\s?있는|구매\s?가능|신청\s?가능/i;
    return {found: true, priceText: prices[0] || null, prices, available: NO.test(t) ? false : YES.test(t) ? true : null, premium: /\bpremium\b|프리미엄/i.test(t)};
  },

  // a sign-in page? (a password box, or a login address)
  signin: function (doc, url) {
    let p = '', h = '';
    try { const u = new URL(url); p = u.pathname; h = u.hostname; } catch (e) {}
    const pw = !!doc.querySelector('input[type="password"]');
    return {signIn: pw || /(^|\/)(login|signin|sign-in|sign_in)(\/|$|\.)/i.test(p) || /^(accounts|login|auth)\./i.test(h)};
  },

  // the site stopped the automated browser (a bot check page instead of the results): say so, the person opens it
  blocked: function (doc) {
    const t = String((doc.body && doc.body.textContent) || '').replace(/\s+/g, ' ') + ' ' + String(doc.title || '');
    // a check page is short; a long page that mentions a CAPTCHA somewhere is not one
    const form = !!doc.querySelector('form[id*="captcha"], #challenge-form, #challenge-running, iframe[src*="captcha"], iframe[src*="challenges.cloudflare.com"]');
    return {blocked: t.length < 4000 && (form || /hacker detected|countermeasures deployed|verify you are human|checking your browser|just a moment|unusual traffic|access denied|attention required|are you a robot|captcha|보안 확인 수행 중|잠시만 기다리십시오|차단되었습니다|사람인지 확인|자동입력 방지/i.test(t))};
  },

  // the site's own search box: marks it with data-caidev="search" so the script can type the name there
  searchBox: function (doc, url, sel) {
    for (const x of Array.from(doc.querySelectorAll('[data-caidev="search"]'))) x.removeAttribute('data-caidev');
    let e = null;
    if (sel) e = doc.querySelector(sel);
    if (!e) {
      e = Array.from(doc.querySelectorAll('input')).find((x) => {
        const t = (x.getAttribute('type') || 'text').toLowerCase();
        const hint = ((x.getAttribute('name') || '') + ' ' + (x.getAttribute('placeholder') || '') + ' ' + (x.getAttribute('aria-label') || '')).toLowerCase();
        return t === 'search' || (t === 'text' && /domain|도메인|search|검색/.test(hint));
      }) || null;
    }
    if (!e) return {found: false};
    e.setAttribute('data-caidev', 'search');
    return {found: true};
  },
};
export const readersSource = () => '{' + Object.entries(READERS).map(([k, f]) => `${JSON.stringify(k)}: ${f.toString()}`).join(',\n') + '}';

// ---------------------------------------------------------------- browser scripts (ELDO or Ego Lite)

export const PAY_LINE = '결제는 직접 해 주세요. 도메인 이름과 가격을 확인하고 결제하시면 돼요. Please review and pay yourself.';
export const SIGN_IN_LINE = '로그인은 직접 해 주세요. 로그인하신 다음 다 했어요를 눌러 주세요. Please sign in yourself, then press Done.';

// Shared by both scripts: a page whose load event never comes (a slow tracker) is read anyway once it is there, and
// results a site fills in by script after the page (prices still loading) are read again for a few seconds.
const PAGE_HELPERS = String.raw`
const settle = async () => { try { await page.waitForLoadState('load', {timeout: 15000}); } catch (e) {} };
const go = async (u) => {
  try { await page.goto(u, {timeout: 45000}); } catch (e) { if (!/timeout/i.test(String(e && e.message || e))) throw e; }
  await settle();
};
const offerNow = async (settleMs) => {
  let o = await read('offer', P.domain);
  for (let i = 0; i < 12 && !(o.found && (o.priceText || o.available === false)); i++) {
    if (!o.found && ((await read('blocked')).blocked || (await read('signin')).signIn)) break;
    await page.waitForTimeout(Math.max(1000, Math.round(settleMs / 2)));
    o = await read('offer', P.domain);
  }
  return o;
};
// a picture of what the person will see. Some pages never finish loading their fonts and the normal picture waits
// for them; then the picture is taken straight from the browser (cdp) instead.
const picture = async (file) => {
  try { await page.screenshot({path: file}); return file; } catch (e) {
    try {
      const r = await page.cdp('Page.captureScreenshot', {format: 'png'});
      const fs = await import('node:fs');
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    } catch (e2) { say('picture not saved: ' + String(e && e.message || e).split('\n')[0].slice(0, 160)); return null; }
  }
};
`;

// Opens the registrar's page for the name, reads the name and price, takes a picture and hands the page to you.
// It never clicks: no add to cart, register, checkout or pay. A search box is filled with the name and Enter pressed (a search).
const BUY_BODY = PAGE_HELPERS + String.raw`
const open = async () => {
  await go(P.url);
  if (P.useSearch && (await read('searchBox', P.searchBox)).found) {
    await page.fill('[data-caidev="search"]', P.domain);
    await page.press('[data-caidev="search"]', 'Enter');
    await settle();
  }
  await page.waitForTimeout(P.settleMs);
};
await step('등록 페이지 열기');
await open();
let o = await offerNow(P.settleMs);
if (!o.found && (await read('signin')).signIn) {
  await step('로그인 (직접)');
  const back = await askHuman(P.signInLine);
  if (!back) { done({status: 'waiting-sign-in', domain: P.domain, at: P.at, url: P.url, handedOff: true}); return; }
  await open();
  o = await offerNow(P.settleMs);
}
const blocked = !o.found && (await read('blocked')).blocked;
await step('도메인과 가격 읽기');
say(P.domain + ': ' + (o.priceText || (blocked ? 'the site stopped the automated browser (a bot check); open it yourself' : 'no price on the page')) + (o.available === false ? ' (not available)' : ''));
const shot = P.shot ? await picture(P.shot) : null;
await step('결제 (직접)');
const back = await askHuman(P.payLine);
done({status: 'handed-off', domain: P.domain, at: P.at, url: P.url, found: o.found, priceText: o.priceText, prices: o.prices, available: o.available, premium: o.premium, ...(blocked ? {blocked: true} : {}), shot, back, keepOpen: true});
`;

// {body, params, plan, readers} for browserRun.run(body, params, {plan, readers})
export function buyScript(domain, {at = 'porkbun', shot = null, humanWaitMs, settleMs = 2500} = {}) {
  const d = normDomain(domain);
  const reg = REGISTRARS[at];
  if (!reg) throw new Error(`Unknown registrar "${show(at)}": ${Object.keys(REGISTRARS).join(', ')}.`);
  const useSearch = at === 'gabia' || at === 'cloudflare';
  return {
    body: BUY_BODY,
    params: {job: '도메인 결제 화면', domain: d, at, url: reg.buy(d), useSearch, searchBox: reg.searchBox, settleMs: at === 'gabia' ? Math.max(settleMs, 4000) : settleMs, shot, payLine: PAY_LINE, signInLine: SIGN_IN_LINE, ...(humanWaitMs ? {humanWaitMs} : {})},
    plan: ['등록 페이지 열기', '도메인과 가격 읽기', '결제 (직접)'],
    readers: readersSource(),
  };
}

// Reads the public search pages (no sign-in, no hand-off): one row per registrar, as read, with the date.
const READ_BODY = PAGE_HELPERS + String.raw`
const rows = [];
for (const r of P.list) {
  await step(r.title);
  const row = {registrar: r.id, url: r.url, read: new Date().toISOString().slice(0, 10)};
  try {
    await go(r.url);
    if (r.searchBox) {
      const box = await read('searchBox', r.searchBox);
      if (box.found) { await page.fill('[data-caidev="search"]', P.domain); await page.press('[data-caidev="search"]', 'Enter'); await settle(); }
    }
    await page.waitForTimeout(r.settleMs);
    const o = await offerNow(r.settleMs);
    Object.assign(row, {found: o.found, priceText: o.priceText, prices: o.prices, available: o.available, premium: o.premium});
    if (!o.found && (await read('blocked')).blocked) row.note = 'the site stopped the automated browser (a bot check); open the link yourself';
    else if (!o.found && (await read('signin')).signIn) row.note = 'the page asks to sign in';
  } catch (e) {
    Object.assign(row, {found: false, priceText: null, available: null, error: String(e && e.message || e).split('\n')[0].slice(0, 200)});
  }
  rows.push(row);
}
done({status: 'read', domain: P.domain, rows});
`;

export function readPricesScript(domain, {registrars = ['porkbun', 'namecheap', 'gabia'], settleMs = 2500} = {}) {
  const d = normDomain(domain);
  const list = registrars.map((id) => {
    const reg = REGISTRARS[id];
    if (!reg) throw new Error(`Unknown registrar "${show(id)}": ${Object.keys(REGISTRARS).join(', ')}.`);
    if (!reg.readPrices) throw new Error(`${reg.name} shows prices only after you sign in: use the buy step for it.`);
    return {id, title: `${reg.name} 가격 읽기`, url: reg.buy(d), searchBox: reg.searchBox, settleMs: id === 'gabia' ? Math.max(settleMs, 4000) : settleMs};
  });
  return {body: READ_BODY, params: {job: '도메인 가격 읽기', domain: d, list}, plan: list.map((x) => x.title), readers: readersSource()};
}

// rows as safe text: no control or direction characters, short
export const cleanRows = (rows = []) => rows.map((r) => ({
  registrar: cleanText(r.registrar, 20), url: cleanText(r.url, 300), read: cleanText(r.read, 10),
  found: r.found === true, priceText: cleanText(r.priceText, 40) || null, prices: (r.prices || []).map((p) => cleanText(p, 40)).slice(0, 4),
  available: typeof r.available === 'boolean' ? r.available : null, premium: r.premium === true,
  ...(r.note ? {note: cleanText(r.note, 120)} : {}), ...(r.error ? {error: cleanText(r.error, 200)} : {}),
}));

// the two browser runs, through browserRun (swap browserRun.run in tests)
export async function buyDomain(domain, opts = {}) {
  const s = buyScript(domain, opts);
  const r = await browserRun.run(s.body, s.params, {log: opts.log, plan: s.plan, readers: s.readers});
  return {...r, priceText: cleanText(r.priceText, 40) || null, prices: (r.prices || []).map((p) => cleanText(p, 40)), checked: new Date().toISOString().slice(0, 10)};
}
export async function readPrices(domain, opts = {}) {
  const s = readPricesScript(domain, opts);
  const r = await browserRun.run(s.body, s.params, {log: opts.log, plan: s.plan, readers: s.readers});
  return {...r, rows: cleanRows(r.rows || [])};
}
