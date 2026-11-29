// The legal pages (/terms, /privacy, /refund-policy) and the business footer, from the files in legal/:
//   business.json            the business facts shown in every footer (you fill each value; empty = a visible blank)
//   terms|privacy|refund.ko.md   the pages in Korean (.en.md for English, ?lang=en)
// A blank looks like [[채워 주세요: 보유 기간]] (or [[Fill in: ...]]) and shows on the page as a marked [채워 주세요: 보유 기간].
// {{company_name}} in a page takes the value from business.json, or its blank when that value is still empty.
// A tiny Markdown: headings, paragraphs, lists, quotes, **bold**, links (https only). Everything else is shown as text.
// <!-- ... --> is a note for the owner: kept in the file, never shown on the page.
import fs from 'node:fs';
import path from 'node:path';

export const PAGES = {terms: {file: 'terms', ko: '이용약관', en: 'Terms of Service'}, privacy: {file: 'privacy', ko: '개인정보처리방침', en: 'Privacy Policy'}, 'refund-policy': {file: 'refund', ko: '환불정책', en: 'Refund Policy'}};
export const BLANK_RE = /\[\[(채워 주세요|Fill in):\s*([^\]]+?)\]\]/g;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);

export const blankOf = (label, lang = 'ko') => (lang === 'en' ? `[[Fill in: ${label}]]` : `[[채워 주세요: ${label}]]`);
const filled = (f) => !!(f && String(f.value ?? '').trim());

export function readBusiness(dir) {
  const f = path.join(dir, 'legal', 'business.json');
  if (!fs.existsSync(f)) return null;
  try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j && typeof j.fields === 'object' ? j : null; } catch { return null; }
}

// {{key}} -> the value from business.json, or its blank
export function fillTokens(md, business, lang = 'ko') {
  return String(md).replace(/\{\{([a-z_]+)\}\}/g, (all, k) => {
    const f = business?.fields?.[k];
    if (!f) return all;
    return filled(f) ? String(f.value).replace(/[[\]{}]/g, '') : blankOf(lang === 'en' ? f.en || f.ko : f.ko, lang);
  });
}

// every blank left in a text: [{field}]
export const findBlanks = (text) => [...String(text).replace(/<!--[\s\S]*?-->/g, '').matchAll(BLANK_RE)].map((m) => ({field: m[2].trim()}));

function inline(s) {
  // the text is escaped first; only our own small set of marks becomes HTML again
  const parts = [];
  let rest = String(s).replace(/\u0000/g, ''), out = '';
  const linkRe = /\[([^\]\n]+)\]\(([^)\s]+)\)/;
  // blanks first, so a blank's brackets are never read as a link
  rest = rest.replace(BLANK_RE, (m, kind, label) => { parts.push(`<mark class="blank">[${esc(kind)}: ${esc(label.trim())}]</mark>`); return `\u0000${parts.length - 1}\u0000`; });
  let m;
  while ((m = linkRe.exec(rest))) {
    out += rest.slice(0, m.index);
    let u = null;
    try { u = new URL(m[2]); } catch {}
    // https, or a page of this same site (/refund-policy); nothing else becomes a link
    const local = /^\/(?![/\\])[\w\-/?=&.]*$/.test(m[2]);
    parts.push(local ? `<a href="${esc(m[2])}">${esc(m[1])}</a>` : u && u.protocol === 'https:' ? `<a href="${esc(u.href)}" rel="noopener noreferrer">${esc(m[1])}</a>` : esc(m[1]));
    out += `\u0000${parts.length - 1}\u0000`;
    rest = rest.slice(m.index + m[0].length);
  }
  out += rest;
  return esc(out).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\u0000(\d+)\u0000/g, (x, i) => parts[Number(i)]);
}

export function renderMarkdown(md) {
  const lines = String(md).replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let list = null, para = [], quote = [];
  const flush = () => {
    if (para.length) { html.push(`<p>${inline(para.join(' '))}</p>`); para = []; }
    if (list) { html.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; }
    if (quote.length) { html.push(`<blockquote class="note">${inline(quote.join(' '))}</blockquote>`); quote = []; }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flush(); continue; }
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { flush(); const n = m[1].length; html.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if ((m = /^>\s?(.*)$/.exec(line))) { if (para.length || list) flush(); quote.push(m[1]); continue; }
    if ((m = /^\s*[-*]\s+(.*)$/.exec(line)) || (m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
      const tag = /^\s*\d/.test(line) ? 'ol' : 'ul';
      if (para.length || quote.length || (list && list.tag !== tag)) flush();
      if (!list) list = {tag, items: []};
      list.items.push(m[1]); continue;
    }
    if (list && /^\s{2,}\S/.test(raw)) { list.items[list.items.length - 1] += ' ' + line.trim(); continue; }
    if (list || quote.length) flush();
    para.push(line.trim());
  }
  flush();
  return html.join('\n');
}

// what is in legal/ now. Read again only when a file changes, so an edit shows on the next page load.
const cache = new Map();
export function loadLegal(dir) {
  const d = path.join(dir, 'legal');
  if (!fs.existsSync(d)) return null;
  const names = ['business.json', ...Object.values(PAGES).flatMap((p) => [`${p.file}.ko.md`, `${p.file}.en.md`])];
  const stamp = names.map((n) => { try { return fs.statSync(path.join(d, n)).mtimeMs; } catch { return 0; } }).join(',');
  const hit = cache.get(d);
  if (hit && hit.stamp === stamp) return hit.value;
  const business = readBusiness(dir);
  const pages = {};
  for (const [slug, p] of Object.entries(PAGES)) for (const lang of ['ko', 'en']) {
    const f = path.join(d, `${p.file}.${lang}.md`);
    if (fs.existsSync(f)) (pages[slug] = pages[slug] || {})[lang] = fs.readFileSync(f, 'utf8');
  }
  // a page's own blanks, plus each empty business fact once (a {{token}} of it is not counted again)
  let blanks = 0;
  for (const byLang of Object.values(pages)) for (const md of Object.values(byLang)) blanks += findBlanks(md).length;
  if (business) blanks += Object.values(business.fields).filter((f) => !filled(f)).length;
  const value = {business, pages, blanks};
  cache.set(d, {stamp, value});
  return value;
}

// one page as HTML, or null when that page is not there
export function legalPage(legal, slug, lang = 'ko') {
  const byLang = legal?.pages?.[slug];
  if (!byLang) return null;
  const use = lang === 'en' && byLang.en ? 'en' : byLang.ko ? 'ko' : 'en';
  return {lang: use, title: PAGES[slug][use], html: renderMarkdown(fillTokens(byLang[use], legal.business, use)), other: use === 'ko' ? (byLang.en ? 'en' : null) : (byLang.ko ? 'ko' : null)};
}

// the footer: business facts (blanks stay visible) and links to the pages that exist
const FOOT = [['company_name'], ['representative'], ['business_number'], ['mail_order_number', 'mail_order_office'], ['address'], ['phone'], ['email'], ['hosting'], ['privacy_officer_name', 'privacy_officer_contact']];
export function legalFooter(legal, lang = 'ko') {
  if (!legal) return '';
  const b = legal.business?.fields || {};
  const show = (k) => { const f = b[k]; if (!f) return ''; return filled(f) ? esc(f.value) : inline(blankOf(lang === 'en' ? f.en || f.ko : f.ko, lang)); };
  const label = (k) => esc(lang === 'en' ? b[k].en || b[k].ko : b[k].ko);
  const facts = FOOT.filter(([k]) => b[k]).map(([k, k2]) => `<span>${label(k)} ${show(k)}${k2 && b[k2] ? ` (${label(k2)} ${show(k2)})` : ''}</span>`).join(' · ');
  const links = Object.entries(PAGES).filter(([slug]) => legal.pages[slug]).map(([slug, p]) => `<a href="/${slug}${lang === 'en' ? '?lang=en' : ''}">${esc(p[lang] || p.ko)}</a>`).join(' · ');
  return `${facts ? `<p class="biz">${facts}</p>` : ''}${links ? `<p class="legal-links">${links}</p>` : ''}`;
}
