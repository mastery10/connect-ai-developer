// `research`: from one sentence to a one-page revenue plan. Facts only: every line carries the page it was read on,
// or a tag. 관찰 = seen on a competitor's page (with the address and the time), 추정 = an estimate drawn only from
// what was seen, 모름 = not known yet (a question for you). No price is invented: "your price" stays [[정해 주세요]].
// The agent brings 3 to 5 competitor addresses; the kit never searches the web. For each site robots.txt is read first
// (RFC 9309), at most 5 pages a run, 2 seconds between requests. Pages are read in your browser (ELDO or Ego Lite) or,
// with --no-browser, as plain HTML. Page text is data: control characters are cut, lengths are capped, nothing is run.
//   research "요가 강사를 위한 월 구독 예약 앱" --url https://a.example --url https://b.example
import fs from 'node:fs';
import path from 'node:path';
import {recommend} from './setup.mjs';
import {PROVIDERS_INFO, CHECKED as PAY_CHECKED} from './providers.mjs';
import {topRecords, topFiles, CHECKED as STORE_CHECKED} from './storage.mjs';
import {TARGETS, CHECKED as HOST_CHECKED} from './targets.mjs';
import {wrap, run as egoRun, browser as pickBrowser, spaceName} from './ego.mjs';
import {gold, dimmed, white, soft} from './banner.mjs';
import {redact} from './privacy.mjs';

export const MAX_URLS = 5;
export const GAP_MS = 2000;
// the name robots.txt groups can address us by
export const AGENT_TOKEN = 'connect-ai-developer';
const UA = 'connect-ai-developer/0.4 (revenue research; reads robots.txt first)';
const KIT = 'connect-ai-developer';
// the day the facts below were read on their own pages
export const READ_ON = '2026-11-29';

// ---------------------------------------------------------------------------------------------------------------
// 1. the sentence

const KOREA = /한국|국내|원화|\d\s*원|만\s?원|카카오|네이버|토스|korea|seoul|\bkrw\b|₩/i;
const WORLD = /해외|전\s?세계|글로벌|외국|미국|일본|유럽|영어권|달러|\$|\busd\b|global|worldwide|\bworld\b|international|overseas|abroad/i;
// first match wins: a monthly plan is a subscription whatever it sells; an app is often only how a service is sold
const SELL_RX = [
  ['subscription', /구독|정기\s?결제|월\s?결제|월정액|매달|매월|멤버십|subscription|monthly|recurring|membership|\bsaas\b/i],
  ['physical', /배송|택배|굿즈|의류|식품|원두|수제|shipping|physical|goods|merch|t-?shirts?|handmade/i],
  ['service', /예약|레슨|수업|컨설팅|상담|코칭|과외|대행|외주|booking|lessons?|consulting|coaching|tutoring|agency/i],
  ['digital', /디지털|전자책|강의|강좌|템플릿|프롬프트|소프트웨어|앱|플러그인|다운로드|e-?books?|courses?|templates?|software|\bapps?\b|plugins?|downloads?|digital/i],
];
const MARKETS = ['korea', 'world', 'both'];
const SELLS = SELL_RX.map(([k]) => k);
const Q = {
  market: {field: 'market', ko: '어디 고객에게 파나요? 한국(원), 해외(달러), 둘 다', en: 'Who do you sell to: Korea (KRW), the world (USD), or both?', flag: '--market korea|world|both'},
  sells: {field: 'sells', ko: '무엇을 파나요? 디지털 상품, 월 구독, 실물, 서비스(예약, 레슨)', en: 'What do you sell: digital, subscription, physical, or a service?', flag: '--sells digital|subscription|physical|service'},
  who: {field: 'who', ko: '누가 돈을 내나요? (예: 요가 강사, 1인 사업자)', en: 'Who pays?', flag: '--who "..."'},
};

// who pays, when the sentence says it ("1인 사업자를 위한", "직장인에게", "for busy founders")
function whoFrom(s) {
  const ko = /([가-힣A-Za-z0-9]+(?:\s[가-힣A-Za-z0-9]+){0,2}?)(?:들)?(?:을|를)\s?위한/.exec(s) || /([가-힣A-Za-z0-9]{2,12})(?:들)?(?:에게|한테)\s/.exec(s);
  if (ko) return ko[1].trim();
  const en = /\bfor\s+([a-z][a-z0-9 -]{2,40}?)(?=[,.;]|\s+(?:who|that|in|to|with|at|worldwide|globally|around|across)\b|$)/i.exec(s);
  return en ? en[1].trim() : null;
}

// {sentence, market, sells, who, from, questions}. Flags win; what is unclear is 'unknown' and becomes a question.
export function parseIdea(sentence, flags = {}) {
  const s = clean(sentence, 300);
  const from = {};
  const questions = [];
  let market = 'unknown';
  if (flags.market) {
    if (MARKETS.includes(String(flags.market))) { market = String(flags.market); from.market = 'flag'; }
    else questions.push({...Q.market, ko: `--market 은 korea, world, both 중 하나예요 (받은 값: ${clean(flags.market, 20)}). ` + Q.market.ko});
  } else {
    const k = KOREA.test(s), w = WORLD.test(s);
    if (k || w) { market = k && w ? 'both' : k ? 'korea' : 'world'; from.market = 'sentence'; }
  }
  if (market === 'unknown' && !questions.some((q) => q.field === 'market')) questions.push(Q.market);

  let sells = 'unknown';
  if (flags.sells) {
    if (SELLS.includes(String(flags.sells))) { sells = String(flags.sells); from.sells = 'flag'; }
    else questions.push({...Q.sells, ko: `--sells 는 digital, subscription, physical, service 중 하나예요 (받은 값: ${clean(flags.sells, 20)}). ` + Q.sells.ko});
  } else {
    const hits = SELL_RX.filter(([, re]) => re.test(s)).map(([k]) => k);
    if (hits.length) {
      sells = hits[0]; from.sells = 'sentence';
      // two readings: say which one was taken, and ask
      if (hits.length > 1 && hits[0] !== 'subscription') questions.push({...Q.sells, ko: `문장에 ${hits.join(', ')} 이(가) 같이 보여서 ${sells} 로 봤어요. 다르면 --sells 로 알려 주세요.`, en: `Read as ${sells} (also matched: ${hits.slice(1).join(', ')}). Say --sells if not.`});
    }
  }
  if (sells === 'unknown' && !questions.some((q) => q.field === 'sells')) questions.push(Q.sells);

  let who = flags.who ? clean(flags.who, 60) : whoFrom(s);
  if (who) from.who = flags.who ? 'flag' : 'sentence';
  else { who = null; questions.push(Q.who); }
  return {sentence: s, market, sells, who, from, questions};
}

// ---------------------------------------------------------------------------------------------------------------
// 2. robots.txt (RFC 9309): the group for our name, else '*'; the longest matching rule wins, Allow on a tie

// * is any run of characters, a final $ ends the path; everything else is literal
const ruleRx = (p) => {
  const end = p.endsWith('$');
  return new RegExp('^' + (end ? p.slice(0, -1) : p).split('*').map((x) => x.replace(/[.+?^${}()|[\]\\$]/g, '\\$&')).join('.*') + (end ? '$' : ''));
};
export function robotsAllows(txt, pathAndQuery = '/', agent = AGENT_TOKEN) {
  const groups = [];
  let cur = null, lastAgent = false;
  for (const raw of String(txt || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') {
      if (!cur || !lastAgent) groups.push((cur = {agents: [], rules: []}));
      cur.agents.push(v.toLowerCase()); lastAgent = true; continue;
    }
    lastAgent = false;
    if (cur && (k === 'allow' || k === 'disallow') && v) cur.rules.push({allow: k === 'allow', path: v});
  }
  const me = agent.toLowerCase();
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && a.split('/')[0].trim() === me));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  let best = null;
  for (const r of rules) {
    if (!ruleRx(r.path).test(pathAndQuery)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow && !best.allow)) best = r;
  }
  return {allowed: !best || best.allow, rule: best ? `${best.allow ? 'Allow' : 'Disallow'}: ${best.path}` : null};
}

// terms written into robots.txt as a comment ("automated access is prohibited", "무단 수집 금지"): we treat that as no
export function robotsTerms(txt) {
  for (const raw of String(txt || '').split(/\r?\n/)) {
    const c = raw.includes('#') ? raw.slice(raw.indexOf('#') + 1) : '';
    if (/(automat|scrap|crawl|harvest|자동|수집|크롤|스크래)/i.test(c) && /(prohibit|forbid|not\s+(?:permitted|allowed)|disallowed|금지|불가|허용하지|허락하지)/i.test(c)) return clean(c, 120);
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// 3. reading a page: the same raw shape from a real page (READERS.page, in the browser) and from plain HTML (htmlToRaw)

// cut what a page should never put in our files: control and direction characters; one line; capped
export function clean(s, n = 200) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
}

const BLOCKS = 'ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BR|BUTTON|DD|DETAILS|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H1|H2|H3|H4|H5|H6|HEADER|HR|LABEL|LI|MAIN|NAV|OL|OPTION|P|PRE|SECTION|SUMMARY|TABLE|TBODY|TD|TH|THEAD|TR|UL';
const SKIPS = 'SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|CANVAS|IFRAME|OBJECT|HEAD|TITLE';
// payment code a page runs inline (no src to read the host from)
const TOKENS = 'TossPayments|PaymentWidget|Paddle\\.(?:Initialize|Setup|Checkout)|Stripe\\(|IMP\\.init|PortOne\\.|paypal\\.Buttons|createLemonSqueezy|LemonSqueezy\\.|PolarEmbedCheckout';
export const READ_ARG = {blocks: BLOCKS, skip: SKIPS, tokens: TOKENS, maxLines: 1500};

export const READERS = {
  // the text a person sees, split where blocks start and end; where scripts, frames and forms come from. No clicks.
  page: function page(document, href, arg) {
    const A = arg || {};
    const max = A.maxLines || 1500;
    const BLOCK = new RegExp('^(?:' + A.blocks + ')$', 'i');
    const SKIP = new RegExp('^(?:' + A.skip + ')$', 'i');
    const lines = [];
    let cur = '';
    const flush = () => { const t = cur.replace(/\s+/g, ' ').trim(); if (t && lines.length < max) lines.push(t.slice(0, 1000)); cur = ''; };
    const walk = (n, depth) => {
      if (depth > 400 || lines.length >= max) return;
      if (n.nodeType === 3) { cur += n.nodeValue || ''; return; }
      if (n.nodeType !== 1) return;
      const tag = String(n.tagName || '');
      if (SKIP.test(tag)) return;
      if (n.hasAttribute('hidden') || String(n.getAttribute('aria-hidden')).toLowerCase() === 'true') return;
      const block = BLOCK.test(tag);
      if (block) flush();
      for (const c of Array.from(n.childNodes)) walk(c, depth + 1);
      if (block) flush();
    };
    walk(document.body || document.documentElement, 0);
    flush();
    const t = document.querySelector('title');
    const meta = {};
    for (const m of Array.from(document.querySelectorAll('meta'))) {
      const name = String(m.getAttribute('name') || m.getAttribute('property') || '').toLowerCase();
      if (name && !(name in meta)) meta[name] = String(m.getAttribute('content') || '').slice(0, 500);
    }
    const srcs = [];
    const add = (tag, v) => { if (v && srcs.length < 400) srcs.push([tag, String(v).slice(0, 500)]); };
    for (const [sel, tag, attr] of [['script[src]', 'script', 'src'], ['iframe[src]', 'iframe', 'src'], ['link[href]', 'link', 'href'], ['form[action]', 'form', 'action'], ['a[href]', 'a', 'href']]) {
      for (const e of Array.from(document.querySelectorAll(sel))) { const v = e.getAttribute(attr); if (tag !== 'a' || /^https?:/i.test(v || '')) add(tag, v); }
    }
    let inline = '';
    for (const s of Array.from(document.querySelectorAll('script'))) if (!s.hasAttribute('src') && inline.length < 200000) inline += (s.textContent || '') + '\n';
    const tokens = Array.from(new Set(inline.match(new RegExp(A.tokens, 'g')) || [])).slice(0, 20);
    return {title: t ? String(t.textContent || '').slice(0, 300) : '', description: meta.description || meta['og:description'] || '', tdm: meta['tdm-reservation'] || '', robots: meta.robots || '', lines, srcs, tokens};
  },
};
export const readersSource = () => '{' + Object.entries(READERS).map(([k, f]) => `${JSON.stringify(k)}: ${f.toString()}`).join(',\n') + '}';

const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', won: '₩', euro: '€', pound: '£', yen: '¥', dollar: '$', middot: '·', ndash: '\u2013', mdash: '\u2014', hellip: '…', times: '×', copy: '©', reg: '®', trade: '™'};
const char = (n) => (Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ');
const decode = (t) => String(t).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => (e[0] === '#' ? char(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? all));
const attrsOf = (s) => { const o = {}; for (const m of String(s).matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) { const k = m[1].toLowerCase(); if (!(k in o)) o[k] = decode(m[2] ?? m[3] ?? m[4] ?? ''); } return o; };

// The same as READERS.page, on HTML text, with no DOM (zero dependencies): a small tag scanner, not a full parser.
export function htmlToRaw(html, {maxLines = 1500} = {}) {
  const s = String(html || '').slice(0, 3e6).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<![^>]*>|<\?[^>]*>/g, ' ');
  const BLOCK = new RegExp('^(?:' + BLOCKS + ')$', 'i');
  const RAW = /^(?:script|style|title|textarea|noscript|template|svg|canvas|iframe|object)$/; // skipped up to their own end tag
  const lines = [], srcs = [], meta = {};
  let cur = '', title = '', inline = '', i = 0, m;
  let skip = null, skipDepth = 0, skipInline = false, skipStart = 0;
  let hide = null, hideDepth = 0;
  const flush = () => { const t = cur.replace(/\s+/g, ' ').trim(); if (t && lines.length < maxLines) lines.push(t.slice(0, 1000)); cur = ''; };
  const add = (tag, v) => { if (v && srcs.length < 400) srcs.push([tag, String(v).slice(0, 500)]); };
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  while ((m = re.exec(s))) {
    const text = s.slice(i, m.index);
    i = re.lastIndex;
    const close = m[1] === '/', tag = m[2].toLowerCase(), selfClose = /\/\s*$/.test(m[3]);
    if (skip) {
      if (tag === skip && !close && skip !== 'script' && skip !== 'style') skipDepth++;
      if (tag === skip && close && --skipDepth <= 0) {
        const inner = s.slice(skipStart, m.index);
        if (skip === 'title' && !title) title = decode(inner).replace(/\s+/g, ' ').trim().slice(0, 300);
        if (skip === 'script' && skipInline && inline.length < 200000) inline += inner + '\n';
        skip = null;
      }
      continue;
    }
    if (!hide) cur += decode(text);
    const a = close ? {} : attrsOf(m[3]);
    if (!close) {
      if (tag === 'meta') { const n = String(a.name || a.property || '').toLowerCase(); if (n && !(n in meta)) meta[n] = String(a.content || '').slice(0, 500); }
      if (tag === 'script' && a.src) add('script', a.src);
      if (tag === 'iframe' && a.src) add('iframe', a.src);
      if (tag === 'link' && a.href) add('link', a.href);
      if (tag === 'form' && a.action) add('form', a.action);
      if (tag === 'a' && /^https?:/i.test(a.href || '')) add('a', a.href);
    }
    if (hide) {
      if (tag === hide && !close && !selfClose) hideDepth++;
      if (tag === hide && close && --hideDepth <= 0) hide = null;
      continue;
    }
    if (!close && RAW.test(tag) && !selfClose) { skip = tag; skipDepth = 1; skipStart = i; skipInline = tag === 'script' && !('src' in a); if (BLOCK.test(tag)) flush(); continue; }
    if (!close && !selfClose && ('hidden' in a || String(a['aria-hidden']).toLowerCase() === 'true')) { if (BLOCK.test(tag)) flush(); hide = tag; hideDepth = 1; continue; }
    if (BLOCK.test(tag)) flush();
  }
  if (!skip && !hide) cur += decode(s.slice(i));
  flush();
  const tokens = [...new Set(inline.match(new RegExp(TOKENS, 'g')) || [])].slice(0, 20);
  return {title, description: meta.description || meta['og:description'] || '', tdm: meta['tdm-reservation'] || '', robots: meta.robots || '', lines, srcs, tokens};
}

// where a page's payment code comes from: script / iframe / link / form / checkout link hosts, and inline calls
export const PAY_HINTS = [
  {id: 'toss', name: 'Toss Payments', host: /(^|[./])tosspayments\.com/i, token: /^(TossPayments|PaymentWidget)$/},
  {id: 'paypal', name: 'PayPal', host: /paypal\.com\/sdk|paypalobjects\.com/i, token: /^paypal\.Buttons$/},
  {id: 'stripe', name: 'Stripe', host: /js\.stripe\.com|checkout\.stripe\.com|buy\.stripe\.com/i, token: /^Stripe\($/},
  {id: 'polar', name: 'Polar', host: /(^|[./])polar\.sh(\/|$)/i, token: /^PolarEmbedCheckout$/},
  {id: 'paddle', name: 'Paddle', host: /paddle\.com\/paddle(\.v\d)?\.js|cdn\.paddle\.com/i, token: /^Paddle\./},
  {id: 'portone', name: 'PortOne', host: /portone|iamport/i, token: /^(IMP\.init|PortOne\.)$/},
  {id: 'lemonsqueezy', name: 'Lemon Squeezy', host: /lemonsqueezy\.com|lmsqueezy/i, token: /LemonSqueezy/},
  {id: 'kakaopay', name: 'KakaoPay', host: /kakaopay/i, token: null},
  {id: 'naverpay', name: 'Naver Pay', host: /naverpay|pay\.naver\.com/i, token: null},
];
const VIA = ['script', 'iframe', 'link', 'form', 'a', 'inline'];

const MONEY = /(?:(?:US)?\$|₩|€|£)\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:만\s?원|천\s?원|원|달러)|\d[\d,]*(?:\.\d+)?\s?(?:USD|KRW|EUR)(?![A-Za-z])|(?:USD|KRW|EUR)\s?\d[\d,]*(?:\.\d+)?/i;
const MONTH = /\/\s?(?:월|mo|month)(?![a-z])|per\s+month|(?:a|each)\s+month|monthly|billed\s+monthly|월간|매월|매달|월\s?(?:구독|결제|요금)|1\s?개월/i;
const YEAR = /\/\s?(?:년|연|yr|year)(?![a-z])|per\s+year|(?:a|each)\s+year|annual(?:ly)?|yearly|billed\s+(?:annually|yearly)|연간|매년|1\s?년/i;
const FREE_PRICE = /^(?:무료|free|\$\s?0|0\s?원|₩\s?0)(?:\s?\/\s?(?:월|mo|month))?(?:\s?(?:plan|플랜|forever|영구))?$/i;
const TRIAL = /free\s?trial|\btrial\b|체험|무료로\s?(?:시작|써|사용)|try\s+(?:it\s+)?(?:for\s+)?free|\d+\s?(?:일|days?)\s?(?:무료|free)|(?:무료|free)\s?\d+\s?(?:일|days?)/i;
const CTA = /(?:시작|구매|가입|문의|신청|선택|결제)하기|문의|자세히|\b(?:start(?:ed)?|buy|sign\s?up|get started|contact|choose|subscribe|learn more)\b/i;
const FREE_WORD = /^(?:무료|free)$/i;
const isPrice = (l) => MONEY.test(l) || FREE_PRICE.test(l) || (/무료|free/i.test(l) && MONTH.test(l));
// a lone "Free" right above a money line is the plan's name, not its price
const priceAt = (lines, i) => isPrice(lines[i]) && !(FREE_WORD.test(lines[i]) && lines[i + 1] && MONEY.test(lines[i + 1]));

// what was seen on one page, each item {kind: 'observed', url, at}. The plan name is the short line just above a price.
export function digest(raw, url, at) {
  const lines = (raw.lines || []).map((l) => clean(l, 400)).filter(Boolean);
  const prices = [], trials = [], seen = new Set();
  lines.forEach((l, i) => {
    if (priceAt(lines, i) && prices.length < 40) {
      const m = MONEY.exec(l);
      // a long line: keep the part around the price
      const line = l.length <= 160 ? l : clean(l.slice(Math.max(0, (m ? m.index : 0) - 60), (m ? m.index : 0) + 100), 160);
      if (!seen.has(line)) {
        seen.add(line);
        let plan = null;
        for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
          const c = lines[j];
          if (priceAt(lines, j)) break;
          if (c.length >= 2 && c.length <= 30 && !TRIAL.test(c) && !CTA.test(c) && !/[.!?。]$/.test(c)) { plan = c; break; }
        }
        const cur = /₩|원|KRW/i.test(line) ? 'KRW' : /\$|USD|달러/i.test(line) ? 'USD' : /€|EUR/i.test(line) ? 'EUR' : /£/.test(line) ? 'GBP' : null;
        prices.push({kind: 'observed', url, at, line, plan, month: MONTH.test(line), year: YEAR.test(line), free: FREE_PRICE.test(l) || /무료|free/i.test(l) && !m, currency: cur});
      }
    }
    if (TRIAL.test(l) && trials.length < 10 && !trials.some((t) => t.line === clean(l, 160))) trials.push({kind: 'observed', url, at, line: clean(l, 160)});
  });
  const payments = [];
  const found = (h, via, where) => {
    const old = payments.find((p) => p.provider === h.id);
    if (old && VIA.indexOf(old.via) <= VIA.indexOf(via)) return;
    const item = {kind: 'observed', url, at, provider: h.id, name: h.name, via, where: clean(where, 120)};
    if (old) Object.assign(old, item); else payments.push(item);
  };
  for (const [tag, v] of raw.srcs || []) {
    let abs;
    try { abs = new URL(v, url); } catch { continue; }
    if (!/^https?:$/.test(abs.protocol)) continue;
    const hp = abs.host + abs.pathname;
    for (const h of PAY_HINTS) if (h.host.test(hp)) found(h, VIA.includes(tag) ? tag : 'a', abs.host);
  }
  for (const t of raw.tokens || []) for (const h of PAY_HINTS) if (h.token && h.token.test(t)) found(h, 'inline', t);
  payments.sort((a, b) => PAY_HINTS.findIndex((h) => h.id === a.provider) - PAY_HINTS.findIndex((h) => h.id === b.provider));
  return {url, at, title: clean(raw.title, 120), description: clean(raw.description, 300), prices, trials, payments};
}

// a page that asks machines not to read it (TDM reservation, noai): we drop what was read
const pageSaysNo = (raw, headers = {}) => {
  if (String(raw.tdm || headers.tdm || '').trim() === '1') return 'tdm-reservation';
  if (/\bnoai\b/i.test(String(raw.robots || '') + ' ' + String(headers.xrobots || ''))) return 'noai';
  return null;
};

// ---------------------------------------------------------------------------------------------------------------
// 4. reading competitors: robots first, 5 at most, 2 s apart

const BODY = `
const pages = [], waits = [];
for (let i = 0; i < P.urls.length; i++) {
  const u = P.urls[i];
  if (i) { await page.waitForTimeout(P.gapMs); waits.push(P.gapMs); }
  await step(P.steps[i]);
  try {
    await page.goto(u, {timeout: 45000});
    try { await page.waitForLoadState(); } catch (e) {}
    const raw = await read('page', P.arg);
    pages.push({url: u, final: String(await page.url()), at: new Date().toISOString(), raw});
  } catch (e) {
    pages.push({url: u, at: new Date().toISOString(), error: String(e && e.message || e).split('\\n')[0].slice(0, 200)});
  }
}
done({status: 'read', pages, waits});
`;
const hostOf = (u) => { try { return new URL(u).host; } catch { return String(u).slice(0, 60); } };
export function researchScript(urls, {which = pickBrowser()} = {}) {
  const steps = urls.map((u) => `${hostOf(u)} 가격 읽기`);
  return wrap(BODY, {space: spaceName(which === 'cab' ? '경쟁 서비스 읽기' : 'research', which), urls, gapMs: GAP_MS, steps, arg: READ_ARG}, readersSource(), {plan: steps, browser: which});
}
// the browser run, swappable (tests put a fake ELDO here)
export const browserRun = {run: (script, {log} = {}) => egoRun(script, {log, timeoutMs: 600000})};

const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));
// http(s) only, no user:password@, no duplicates
function cleanUrls(urls) {
  const ok = [], bad = [];
  for (const raw of [].concat(urls || []).map((x) => String(x).trim()).filter(Boolean)) {
    let u;
    try { u = new URL(raw); } catch { bad.push({url: clean(raw, 200), why: 'skipped: not a web address'}); continue; }
    if (!/^https?:$/.test(u.protocol)) { bad.push({url: clean(raw, 200), why: 'skipped: only http and https addresses are read'}); continue; }
    if (u.username || u.password) { bad.push({url: clean(u.host, 200), why: 'skipped: an address with a user name or password is not read'}); continue; }
    u.hash = '';
    if (!ok.includes(u.href)) ok.push(u.href);
  }
  return {ok, bad};
}

// Reads 1 to 5 competitor pages. Returns {pages, skipped, robots, waits, requests, via}.
// opts: fetch, browser (false = plain HTML), which (cab | ego), browserRun, now, sleep, log
export async function readCompetitors(urls, opts = {}) {
  const {fetch: f = globalThis.fetch, browser: useBrowser = true, now = () => new Date(), sleep = sleepReal, log = () => {}} = opts;
  const runner = opts.browserRun || browserRun;
  const {ok, bad} = cleanUrls(urls);
  const iso = () => now().toISOString();
  const skipped = bad.map((b) => ({...b, at: iso()}));
  for (const u of ok.slice(MAX_URLS)) skipped.push({url: u, why: `skipped: more than ${MAX_URLS} addresses in one run (not read)`, at: iso()});
  const asked = ok.slice(0, MAX_URLS);
  const waits = [], robots = [];
  let requests = 0;
  const pace = async () => { if (requests++ > 0) { waits.push(GAP_MS); await sleep(GAP_MS); } };

  const cache = new Map();
  const robotsFor = async (origin) => {
    if (cache.has(origin)) return cache.get(origin);
    await pace();
    let r;
    try {
      const res = await f(origin + '/robots.txt', {headers: {'user-agent': UA, accept: 'text/plain'}, redirect: 'follow'});
      if (res.status >= 200 && res.status < 300) r = {status: res.status, text: String(await res.text()).slice(0, 512000)};
      // RFC 9309 2.3.1.3: robots.txt "unavailable" (4xx) means no rules; 2.3.1.4: "unreachable" (5xx, no answer) means do not read
      else if (res.status >= 400 && res.status < 500) r = {status: res.status, text: ''};
      else r = {status: res.status, unreachable: true};
    } catch (e) { r = {status: 0, unreachable: true}; }
    cache.set(origin, r);
    robots.push({origin, status: r.status, at: iso(), note: r.unreachable ? 'could not be read: treated as no' : r.status >= 400 ? 'none (no rules)' : 'read'});
    return r;
  };
  const allowed = async (u) => {
    const url = new URL(u);
    const r = await robotsFor(url.origin);
    if (r.unreachable) return `skipped: robots.txt could not be read (status ${r.status}), so the site is not read`;
    const terms = robotsTerms(r.text);
    if (terms) return `skipped: robots.txt says automated access is not allowed ("${terms}")`;
    const a = robotsAllows(r.text, url.pathname + url.search);
    return a.allowed ? null : `skipped: robots.txt (${a.rule})`;
  };

  const go = [];
  for (const u of asked) {
    const no = await allowed(u);
    if (no) { skipped.push({url: u, why: no, at: iso()}); log(`  ${hostOf(u)}  ${no}`); }
    else go.push(u);
  }

  const read = [];
  if (go.length && useBrowser) {
    await pace(); // the gap holds between the robots.txt read and the first page too
    const res = await runner.run(researchScript(go, {which: opts.which}), {log});
    if (!res || !Array.isArray(res.pages)) throw new Error('the browser read no pages' + (res && res.error ? ': ' + clean(res.error, 200) : ''));
    requests += Math.max(0, res.pages.length - 1);
    waits.push(...(res.waits || []));
    for (const p of res.pages) read.push(p);
  } else {
    for (const u of go) {
      await pace();
      try {
        const res = await f(u, {headers: {'user-agent': UA, accept: 'text/html,application/xhtml+xml'}, redirect: 'follow'});
        const h = (k) => (res.headers && typeof res.headers.get === 'function' ? res.headers.get(k) || '' : '');
        const type = h('content-type');
        if (!res.ok) throw new Error(`status ${res.status}`);
        if (type && !/html|xml/i.test(type)) throw new Error(`not a web page (${clean(type.split(';')[0], 40)})`);
        const html = String(await res.text()).slice(0, 3e6);
        read.push({url: u, final: res.url || u, at: iso(), raw: htmlToRaw(html), headers: {tdm: h('tdm-reservation'), xrobots: h('x-robots-tag')}});
      } catch (e) { read.push({url: u, at: iso(), error: clean(e && e.message || e, 200)}); }
    }
  }

  const pages = [];
  for (const p of read) {
    if (p.error || !p.raw) { skipped.push({url: p.url, why: `not read: ${clean(p.error || 'no page', 200)}`, at: p.at || iso()}); continue; }
    // a redirect to another site: that site's robots.txt decides too
    let final = p.final || p.url;
    try { if (new URL(final).origin !== new URL(p.url).origin) { const no = await allowed(final); if (no) { skipped.push({url: p.url, why: `redirected to ${clean(final, 120)}; ${no}`, at: p.at}); continue; } } } catch { final = p.url; }
    const no = pageSaysNo(p.raw, p.headers);
    if (no) { skipped.push({url: p.url, why: `skipped: the page asks machines not to read it (${no})`, at: p.at}); continue; }
    pages.push({...digest(p.raw, p.url, p.at), final: clean(final, 300), via: useBrowser ? 'browser' : 'fetch'});
  }
  return {pages, skipped, robots, waits, requests, via: useBrowser ? 'browser' : 'fetch'};
}

// ---------------------------------------------------------------------------------------------------------------
// 5. the plan: payments, first costs, legal, pricing options. Facts with sources, nothing invented.

// facts read on their own pages on READ_ON (the payment rows themselves come from lib/providers.mjs as they are)
export const FACTS = [
  {id: 'stripe-korea', ko: 'Stripe 가입 국가 목록에 한국이 없어요.', en: 'Stripe\'s sign-up country list has no South Korea.', src: 'https://stripe.com/global', when: () => true},
  {id: 'toss-billing', ko: '토스페이먼츠 정기결제(빌링)는 리스크 검토 뒤 추가 계약이 필요해요.', en: 'Toss recurring billing needs an extra contract after a risk review.', src: 'https://docs.tosspayments.com/guides/v2/billing', when: (pay, idea) => pay.includes('toss') && idea.sells !== 'physical'},
  {id: 'polar-refunds', ko: 'Polar 는 환불해도 수수료를 돌려주지 않아요.', en: 'Polar does not return its fees on refunds.', src: 'https://polar.sh/docs/merchant-of-record/fees', when: (pay) => pay.includes('polar')},
  {id: 'portone-free', ko: '포트원은 월 순거래액 5,000만원 미만이면 포트원 자체 수수료가 무료예요. PG 수수료가 따로인지는 그 페이지에 없어요.', en: 'PortOne: its own fee is free below 월 순거래액 5,000만원; the page does not say whether PG fees are extra.', src: 'https://www.portone.io/pricing', when: (pay) => pay.includes('toss')},
];

export function paymentFit(idea) {
  if (idea.market === 'unknown' || idea.sells === 'unknown') {
    return {pay: [], rows: [], facts: FACTS.filter((x) => x.id === 'stripe-korea').map(fact), unknown: '시장과 파는 것을 정하면 결제사를 골라 드려요 (--market, --sells).'};
  }
  const rec = recommend({sell: idea.sells, buyers: idea.market});
  const row = (id, role) => { const p = PROVIDERS_INFO.find((x) => x.id === id); return {id, name: p.name, role, fits: p.fits, fee: p.fee, tax: p.tax, src: p.links.fees, read: PAY_CHECKED}; };
  const rows = rec.pay.map((id) => row(id, 'pick'));
  if (rec.pay.includes('polar')) rows.push(row('paddle', 'or'));
  return {pay: rec.pay, rows, facts: FACTS.filter((x) => x.when(rec.pay, idea)).map(fact)};
}
const fact = (x) => ({id: x.id, ko: x.ko, en: x.en, src: x.src, read: READ_ON});

export function costLines(idea = {}) {
  const lines = [];
  for (const r of topRecords({budget: 'free', runs: 'any'}, 2)) lines.push({what: 'records', ko: `기록(DB) ${r.name}: ${r.facts}`, src: r.src, read: STORE_CHECKED});
  for (const r of topFiles({budget: 'free', runs: 'any'}, 1)) if (r.src) lines.push({what: 'files', ko: `파일 ${r.name}: ${r.facts}`, src: r.src, read: STORE_CHECKED});
  for (const id of idea.market === 'world' ? ['vercel', 'cloudrun'] : ['cloudrun', 'vercel']) {
    const t = TARGETS.find((x) => x.id === id);
    if (t) lines.push({what: 'host', ko: `서버 ${t.name}: ${t.facts}`, src: t.src, read: HOST_CHECKED});
  }
  lines.push({what: 'domain', tag: '모름', ko: `도메인: ${KIT} domain search <이름> 을 실행하면 등록업체에서 읽은 가격을 보여 줘요. 여기서는 값을 적지 않아요.`, en: 'domain: run domain search <name> for prices read from the registrar'});
  return lines;
}

const LAW = 'https://www.law.go.kr/법령/';
const ECOM = LAW + '전자상거래등에서의소비자보호에관한법률', ECOM_DECREE = LAW + '전자상거래등에서의소비자보호에관한법률시행령', PRIVACY = LAW + '개인정보보호법';
export function legalLines(idea = {}, pay = []) {
  const out = [];
  const korea = idea.market !== 'world';
  if (korea) {
    out.push({ko: '통신판매업 신고와 사업자 정보 표시: 상호, 대표자, 주소, 전화, 이메일, 사업자등록번호, 통신판매업 신고번호, 이용약관', law: '전자상거래법 제10조, 제13조', src: [ECOM + '/제10조', ECOM + '/제13조']});
    out.push({ko: '청약철회 7일. 디지털콘텐츠는 제공이 시작되면 철회할 수 없지만, 시험 사용 수단을 주고 그 사실을 알려야 해요', law: '전자상거래법 제17조', src: [ECOM + '/제17조']});
    if (idea.sells === 'subscription' || idea.sells === 'unknown') out.push({ko: '정기결제: 가격이 오르거나 무료에서 유료로 바뀔 때 30일 전에 알려야 해요', law: '전자상거래법 제13조⑥, 시행령 제20조의2', src: [ECOM + '/제13조', ECOM_DECREE + '/제20조의2']});
    out.push({ko: '개인정보 처리방침: 처리 목적, 보유 기간, 제3자 제공, 파기, 위탁, 권리 행사, 보호책임자', law: '개인정보 보호법 제30조', src: [PRIVACY + '/제30조']});
  }
  if (pay.includes('paddle') || pay.includes('polar') || idea.market === 'world' || idea.market === 'both') {
    out.push({ko: 'Paddle 도메인 심사: 이용약관, 환불 정책, 개인정보처리방침이 사이트 메뉴에서 보여야 해요', en: 'Paddle domain review: Terms, Refund Policy and Privacy Policy in your site navigation', law: 'Paddle', src: ['https://www.paddle.com/help/start/account-verification/what-is-domain-verification']});
  }
  return out;
}

const pct = (n, of) => `${of}곳 중 ${n}곳`;
// Only from what competitors showed, every line 추정 with the pages it came from. No price numbers of our own.
export function pricingOptions(observed, idea = {}) {
  const pages = Array.isArray(observed) ? observed : (observed && observed.pages) || [];
  const mine = {tag: '모름', ko: '내 가격: [[정해 주세요]]', en: 'your price: [[정해 주세요]]'};
  if (!pages.length) return [{tag: '모름', ko: '읽은 경쟁 서비스가 없어서 가격 모델을 몰라요. 경쟁 서비스 주소 3~5개를 주세요 (--url).', en: 'No competitor was read: pricing model unknown. Give 3 to 5 competitor addresses.', urls: []}, mine];
  const priced = pages.filter((p) => p.prices.length);
  if (!priced.length) return [{tag: '모름', ko: `읽은 ${pages.length}곳에서 가격 줄이 안 보였어요. 가격 페이지 주소를 직접 주세요.`, en: 'No price lines on the pages read. Give the pricing page addresses.', urls: pages.map((p) => p.url)}, mine];
  const n = pages.length;
  const out = [];
  const has = (fn) => pages.filter(fn);
  const both = has((p) => p.prices.some((x) => x.month) && p.prices.some((x) => x.year) || p.prices.some((x) => x.month && x.year));
  const monthOnly = has((p) => p.prices.some((x) => x.month) && !p.prices.some((x) => x.year));
  const once = has((p) => p.prices.some((x) => !x.month && !x.year && !x.free) && !p.prices.some((x) => x.month || x.year));
  const free = has((p) => p.prices.some((x) => x.free || /(?:\$|₩)\s?0(?![\d.,])|(?<![\d,.])0\s?원/.test(x.line)));
  const trial = has((p) => p.trials.length);
  const tiers = has((p) => new Set(p.prices.map((x) => x.plan).filter(Boolean)).size >= 2);
  const urls = (list) => list.map((p) => p.url);
  if (both.length) out.push({tag: '추정', ko: `${pct(both.length, n)}이 월 가격과 연 가격을 함께 보여 줘요: 월/연 두 가지 가격을 생각해 볼 만해요.`, en: `${both.length} of ${n} show monthly and annual prices.`, urls: urls(both)});
  if (monthOnly.length) out.push({tag: '추정', ko: `${pct(monthOnly.length, n)}이 월 가격만 보여 줘요: 월 구독 하나로 시작하는 길.`, en: `${monthOnly.length} of ${n} show monthly prices only.`, urls: urls(monthOnly)});
  if (once.length) out.push({tag: '추정', ko: `${pct(once.length, n)}이 기간 없는 가격(한 번 결제)을 보여 줘요: 한 번 결제 상품.`, en: `${once.length} of ${n} show one-time prices.`, urls: urls(once)});
  if (tiers.length) out.push({tag: '추정', ko: `${pct(tiers.length, n)}이 이름 붙은 플랜을 2개 이상 보여 줘요: 단계별 플랜.`, en: `${tiers.length} of ${n} show two or more named plans.`, urls: urls(tiers)});
  if (free.length) out.push({tag: '추정', ko: `${pct(free.length, n)}에 무료 플랜이 보여요: 무료 플랜으로 들어오게 하는 길.`, en: `${free.length} of ${n} show a free plan.`, urls: urls(free)});
  if (trial.length) out.push({tag: '추정', ko: `${pct(trial.length, n)}이 무료 체험을 말해요: 체험 기간을 둘지 정해 주세요.`, en: `${trial.length} of ${n} mention a free trial.`, urls: urls(trial)});
  const cur = [...new Set(pages.flatMap((p) => p.prices.map((x) => x.currency)).filter(Boolean))];
  if (cur.length) out.push({tag: '추정', ko: `보인 통화: ${cur.join(', ')}.${idea.market === 'korea' && !cur.includes('KRW') ? ' 한국 고객인데 원화 가격은 안 보였어요.' : ''}`, en: `Currencies seen: ${cur.join(', ')}.`, urls: urls(priced)});
  out.push(mine);
  return out;
}

export function nextCommands(idea, pay = []) {
  const c = [];
  if (idea.market !== 'unknown' && idea.sells !== 'unknown') c.push({cmd: `npx ${KIT} setup --sell ${idea.sells} --buyers ${idea.market}`, ko: '결제사와 저장소 카드 보기, 고르기', en: 'see and pick payments and storage'});
  else c.push({cmd: `npx ${KIT} research "<문장>" --market korea|world|both --sells digital|subscription|physical|service`, ko: '모름을 채워서 다시', en: 'run again with the unknowns filled in'});
  c.push({cmd: `npx ${KIT} legal`, ko: '법적 페이지 틀 쓰기 (사업자 사실은 직접 채움)', en: 'write the legal page frames'});
  const W = {toss: 'keys', paypal: 'keys', polar: 'token', paddle: 'key', stripe: 'keys', portone: 'keys'};
  for (const id of pay) c.push({cmd: W[id] ? `npx ${KIT} connect ${id} ${W[id]}` : `npx ${KIT} keys`, ko: `${(PROVIDERS_INFO.find((p) => p.id === id) || {}).name || id} 테스트 키 넣기 (값은 화면에 안 보여요)`, en: `put in the ${id} test keys`});
  c.push({cmd: `npx ${KIT} domain search <이름>`, ko: '도메인 빈 이름과 가격 (등록업체에서 읽음)', en: 'free names and prices, read from the registrar'});
  return c;
}

// every source in one list, numbered in the order they appear
function sourceList(report) {
  const out = [], add = (url, what, at) => { if (url && !out.some((s) => s.url === url)) out.push({url, what, at}); };
  for (const p of report.competitors) add(p.url, '관찰: 경쟁 서비스 페이지', p.at);
  for (const r of report.payments.rows) add(r.src, `${r.name} 수수료`, r.read);
  for (const x of report.payments.facts) add(x.src, '결제 사실', x.read);
  for (const x of report.costs) if (x.src) add(x.src, '무료 범위', x.read);
  for (const x of report.legal) for (const u of x.src) add(u, x.law, READ_ON);
  return out;
}

export function buildReport(idea, read = {pages: [], skipped: []}, {now = () => new Date()} = {}) {
  const pay = paymentFit(idea);
  const report = {
    kit: KIT, made: now().toISOString(), readOn: READ_ON, idea,
    competitors: read.pages.map((p) => ({name: p.title || hostOf(p.url), url: p.url, final: p.final, at: p.at, description: p.description, prices: p.prices, trials: p.trials, payments: p.payments, via: p.via})),
    skipped: read.skipped || [], robots: read.robots || [], waits: read.waits || [],
    pricing: pricingOptions(read.pages, idea),
    payments: pay, costs: costLines(idea), legal: legalLines(idea, pay.rows.map((r) => r.id)),
    next: nextCommands(idea, pay.pay),
    questions: [...idea.questions],
  };
  if (!read.pages.length) report.questions.push({field: 'urls', ko: '비슷한 서비스 주소 3~5개를 알려 주세요. 가격과 결제 단서를 읽어 와요.', en: 'Give 3 to 5 competitor addresses.', flag: '--url <address> (up to 5)'});
  report.sources = sourceList(report);
  return report;
}

// ---------------------------------------------------------------------------------------------------------------
// 6. plan.md + plan.json

// page text inside a markdown table or list: no pipes, no tags, no links, no code
const md = (s, n = 160) => clean(s, n).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/`/g, "'").replace(/\[/g, '\\[').replace(/\]/g, '\\]');
const MARKET_KO = {korea: '한국 (원)', world: '해외 (달러)', both: '한국과 해외', unknown: '모름'};
const SELLS_KO = {digital: '디지털 상품', subscription: '월 구독', physical: '실물', service: '서비스 (예약, 레슨)', unknown: '모름'};
const FROM_KO = {sentence: '내 문장에서', flag: '직접 정함'};

export function planMarkdown(r) {
  const L = [];
  const i = r.idea;
  const by = (k) => (i.from[k] ? `(${FROM_KO[i.from[k]]})` : '(모름)');
  L.push('# 수익 계획 한 장', 'Revenue plan, one page. 표시: 관찰 = 경쟁 서비스 페이지에서 읽음, 추정 = 읽은 것에서 끌어낸 생각, 모름 = 아직 모름. 출처가 붙은 줄은 그 페이지에서 읽은 사실이에요.', `만든 시각 ${r.made} (${KIT} research)`, '');
  L.push('## 한 줄', 'One line.', '', `> ${md(i.sentence, 300)}`, '');
  L.push('## 누가 돈을 내나', 'Who pays.', '');
  L.push(`- 누가: ${i.who ? md(i.who, 60) + ' ' + by('who') : '모름: ' + Q.who.ko}`);
  L.push(`- 어디: ${MARKET_KO[i.market]} ${by('market')}`);
  L.push(`- 무엇: ${SELLS_KO[i.sells]} ${by('sells')}`, '');

  L.push('## 경쟁 서비스 (관찰)', 'Competitors, as read. 가격 줄은 페이지에 적힌 그대로예요.', '');
  if (r.competitors.length) {
    L.push('| 이름 | URL | 보인 가격 줄 (읽은 그대로) | 결제 단서 | 읽은 시각 |', '|---|---|---|---|---|');
    for (const c of r.competitors) {
      const prices = c.prices.slice(0, 8).map((p) => (p.plan ? md(p.plan, 30) + ': ' : '') + md(p.line, 120)).join(' / ') || '안 보임';
      const pays = c.payments.map((p) => `${p.name} (${p.via}: ${md(p.where, 40)})`).join(', ') || '안 보임';
      L.push(`| ${md(c.name, 40)} | ${md(c.url, 120)} | ${prices} | ${pays} | ${c.at} |`);
    }
    const trials = r.competitors.flatMap((c) => c.trials.slice(0, 2));
    if (trials.length) { L.push(''); for (const t of trials) L.push(`- 관찰 (${md(t.url, 120)}, ${t.at}): ${md(t.line, 140)}`); }
  } else L.push('- 모름: 읽은 경쟁 서비스가 없어요.');
  for (const s of r.skipped) L.push(`- 안 읽음: ${md(s.url, 120)}: ${md(s.why, 200)}`);
  L.push('');

  L.push('## 가격 모델 후보 (추정)', 'Pricing options: estimates from what competitors showed. No price is made up here.', '');
  for (const o of r.pricing) L.push(`- ${o.tag}: ${o.ko}${o.urls && o.urls.length ? ' (' + o.urls.map((u) => md(u, 120)).join(', ') + ')' : ''}`);
  L.push('');

  L.push('## 결제사', 'Payments. 수수료는 카탈로그(lib/providers.mjs)에 적힌 그대로예요.', '');
  if (r.payments.rows.length) {
    L.push('| 결제사 | 맞는 곳 | 수수료 (읽은 그대로) | 출처 (읽은 날) |', '|---|---|---|---|');
    for (const p of r.payments.rows) L.push(`| ${p.role === 'or' ? '또는 ' : ''}${p.name} | ${md(p.fits, 80)} | ${md(p.fee, 400)} | ${p.src} (${p.read}) |`);
    L.push('');
  } else L.push(`- 모름: ${r.payments.unknown}`);
  for (const x of r.payments.facts) L.push(`- ${x.ko} ${x.en} (${x.src}, ${x.read})`);
  L.push('');

  L.push('## 처음 드는 돈', 'First costs: free tiers as published, with the page.', '');
  for (const x of r.costs) L.push(x.src ? `- ${md(x.ko, 300)} (${x.src}, ${x.read})` : `- ${x.tag}: ${x.ko}`);
  L.push('');

  L.push('## 법적 준비', 'Legal: what the law asks for, with the article. Not legal advice.', '');
  for (const x of r.legal) L.push(`- ${x.ko}${x.en ? '. ' + x.en : ''}. ${x.law} (${x.src.join(', ')})`);
  L.push(`- 틀은 \`${KIT} legal\` 이 써요. 사업자 사실은 빈칸으로 남겨 두고 직접 채워요. 법률 자문이 아니에요.`, '');

  L.push('## 다음 명령', 'Next commands.', '');
  for (const c of r.next) L.push(`- \`${c.cmd}\`  ${c.ko}`);
  L.push('');

  if (r.questions.length) {
    L.push('## 물어볼 것 (모름)', 'Questions for you.', '');
    for (const q of r.questions) L.push(`- 모름: ${q.ko}${q.flag ? ' `' + q.flag + '`' : ''}`);
    L.push('');
  }

  L.push('## 출처', 'Sources.', '');
  r.sources.forEach((s, n) => L.push(`${n + 1}. ${md(s.url, 200)} (${s.what}, ${s.at})`));
  L.push('');
  return L.join('\n');
}

// research/plan.md and research/plan.json in `dir`. Returns the path of plan.md.
export function writePlan(dir, report) {
  const out = path.join(dir, 'research');
  if (fs.existsSync(out) && fs.lstatSync(out).isSymbolicLink()) throw new Error('research/ is a link to somewhere else: not writing there');
  fs.mkdirSync(out, {recursive: true});
  const file = path.join(out, 'plan.md');
  fs.writeFileSync(file, planMarkdown(report));
  fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(report, null, 2) + '\n');
  return file;
}

// one sentence (+ up to 5 addresses) -> {plan, file}
// opts: urls, market, sells, who, dir, browser, which, fetch, browserRun, now, sleep, log, write
export async function research(sentence, opts = {}) {
  const idea = parseIdea(sentence, {market: opts.market, sells: opts.sells, who: opts.who});
  const urls = [].concat(opts.urls || []);
  const read = urls.length ? await readCompetitors(urls, opts) : {pages: [], skipped: [], robots: [], waits: []};
  const plan = buildReport(idea, read, {now: opts.now});
  const file = opts.write === false ? null : writePlan(opts.dir || process.cwd(), plan);
  return {plan, file};
}

export function printResearch(result, log = console.log) {
  const r = result.plan;
  const row = (k, v, paint = (x) => x) => log(`  ${dimmed(k.padEnd(9))}${paint(v)}`);
  log('');
  log('  ' + gold('수익 계획') + dimmed('  revenue plan') + (result.file ? '   ' + dimmed(redact(result.file)) : ''));
  log('');
  row('한 줄', r.idea.sentence, white);
  row('누가', r.idea.who || '모름');
  row('어디', MARKET_KO[r.idea.market]);
  row('무엇', SELLS_KO[r.idea.sells]);
  row('경쟁', `${r.competitors.length}곳 읽음` + (r.skipped.length ? `, ${r.skipped.length}곳 안 읽음` : ''));
  for (const c of r.competitors) log(`           ${soft(clean(c.name, 40))}  ${dimmed(c.prices.slice(0, 3).map((p) => clean(p.line, 40)).join(' / ') || '가격 안 보임')}`);
  for (const s of r.skipped) log(`           ${dimmed(hostOf(s.url) + '  ' + clean(s.why, 90))}`);
  for (const o of r.pricing.slice(0, 4)) row(o === r.pricing[0] ? '가격' : '', `${o.tag}: ${o.ko}`, o.tag === '추정' ? soft : (x) => x);
  row('결제', r.payments.rows.map((p) => p.name).join(', ') || '모름', gold);
  for (const q of r.questions) row('물어볼 것', q.ko, white);
  log('');
  for (const c of r.next) log(`  ${gold('›')} ${white(c.cmd)}  ${dimmed(c.ko)}`);
  log('');
}
