// DNS records for a domain you own, and the mail records for sending from it (Resend). Every change is a plan you approve:
// the plan lists each record (type, name, value) and the kit writes exactly those through the DNS host's official API
// (Cloudflare or Porkbun). Where there is no API for you (Gabia and most Korean registrars) the kit opens the DNS page in
// your browser, shows the exact records and hands the page to you. Afterwards two public resolvers (Google, Cloudflare)
// are asked whether the records show yet.
// Keys come from the environment, .connect-ai-dev/ops.env or .env, only by name, and are never printed.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import {scrub} from './privacy.mjs';
import {mask} from '../templates/service/lib/env.mjs';
import {wrap, run as egoRun, spaceName} from './ego.mjs';

export const CHECKED = '2026-11-29';
export const KEY_NAMES = ['CLOUDFLARE_API_TOKEN', 'PORKBUN_API_KEY', 'PORKBUN_SECRET_API_KEY', 'RESEND_API_KEY'];
// which keys each step reads (names only)
export const STEP_KEYS = {
  'dns-create cloudflare': ['CLOUDFLARE_API_TOKEN'],
  'dns-create porkbun': ['PORKBUN_API_KEY', 'PORKBUN_SECRET_API_KEY'],
  'dns-verify': [],
  'dns-manual': [],
  'resend-domain-create': ['RESEND_API_KEY'],
  'resend-domain-verify': ['RESEND_API_KEY'],
};

// ---------------------------------------------------------------- keys and text

// The keys this file uses, from the environment first, then .connect-ai-dev/ops.env, then .env. Other lines are not read.
export function opsEnv(dir = process.cwd(), base = process.env) {
  const out = {};
  for (const k of KEY_NAMES) if (base && base[k]) out[k] = String(base[k]);
  for (const f of [path.join(dir, '.connect-ai-dev', 'ops.env'), path.join(dir, '.env')]) {
    let text = '';
    try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m || !KEY_NAMES.includes(m[1]) || out[m[1]]) continue;
      let v = m[2];
      if (/^".*"$|^'.*'$/.test(v)) v = v.slice(1, -1);
      else v = v.replace(/\s+#.*$/, '');
      if (v) out[m[1]] = v;
    }
  }
  return out;
}

// what can be shown about the keys: the name and a mask (length only), never a character of the value
export const keyStatus = (env = {}) => Object.fromEntries(KEY_NAMES.map((k) => [k, env[k] ? mask(env[k]) : '(not set)']));

// text from an API or an error, made safe to print: our key values become their mask, then the usual scrub
export function hideKeys(text, env = {}) {
  let s = String(text == null ? '' : text);
  for (const k of KEY_NAMES) { const v = env[k]; if (v && v.length >= 6) s = s.split(v).join(mask(v)); }
  return scrub(s);
}

// control and direction characters out (page and API text can carry them), shortened
const CTRL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
export const cleanText = (v, max = 200) => (v == null ? v : String(v).replace(CTRL, ' ').replace(/\s+/g, ' ').trim().slice(0, max));
export const show = (v) => String(v == null ? '' : v).replace(CTRL, '?').slice(0, 80);

const need = (env, name, how) => {
  if (!env || !env[name]) throw new Error(`${name} is not set. ${how}`);
  return env[name];
};

// one HTTP call: status, parsed JSON when there is some, the text otherwise
async function call(fetch, url, init = {}) {
  const r = await fetch(url, {...init, signal: init.signal || AbortSignal.timeout(20000)});
  const text = await r.text().catch(() => '');
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return {status: r.status, ok: r.ok, json, text};
}

// ---------------------------------------------------------------- names and records

const LDH = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const LABEL_US = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/;

// a domain name the kit will ask about or write records for: ASCII only (an IDN goes in its punycode form, xn--)
export function normDomain(input) {
  const s = String(input == null ? '' : input).trim().toLowerCase().replace(/\.$/, '');
  if (!s) throw new Error('No domain name given.');
  if (/[^\x00-\x7f]/.test(s)) throw new Error(`"${show(s)}" has letters outside a-z: write an international name in its punycode form (xn--...).`);
  if (/[^a-z0-9.-]/.test(s)) throw new Error(`"${show(s)}" is not a valid domain name: only a-z, 0-9, - and dots.`);
  if (s.length > 253) throw new Error('That domain name is longer than 253 characters.');
  const labels = s.split('.');
  if (labels.length < 2) throw new Error(`"${show(s)}" is not a full domain name (like example.com).`);
  for (const l of labels) {
    if (!LDH.test(l)) throw new Error(`"${show(s)}" is not a valid domain name: each part is a-z, 0-9 and -, 1 to 63 long, not starting or ending with -.`);
    if (/^..--/.test(l) && !l.startsWith('xn--')) throw new Error(`"${show(s)}": a part with -- in the 3rd and 4th place is reserved (only xn-- is allowed).`);
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,63}$/.test(tld) && !/^xn--[a-z0-9-]{1,59}$/.test(tld)) throw new Error(`"${show(s)}" does not end in a real top-level domain.`);
  return s;
}

// a record name relative to the domain: '@' for the domain itself, 'www', 'send', 'resend._domainkey'
export function relName(name, domain) {
  let n = String(name == null ? '@' : name).trim().toLowerCase().replace(/\.$/, '');
  if (n === '' || n === '@' || n === domain) return '@';
  if (n.endsWith('.' + domain)) n = n.slice(0, -(domain.length + 1));
  if (n.length + domain.length + 1 > 253) throw new Error(`Record name "${show(name)}" is too long.`);
  for (const l of n.split('.')) {
    if (l === '*') throw new Error(`Record name "${show(name)}": wildcard names are refused (GitHub warns they let others take over your subdomains).`);
    if (!LABEL_US.test(l)) throw new Error(`Record name "${show(name)}" is not allowed: letters, digits, - and _ only, parts 1 to 63 long.`);
  }
  return n;
}
export const fullName = (rel, domain) => (rel === '@' ? domain : `${rel}.${domain}`);

function hostName(v, what) {
  const h = String(v == null ? '' : v).trim().toLowerCase().replace(/\.$/, '');
  const labels = h.split('.');
  if (!h || h.length > 253 || labels.length < 2 || !labels.every((l) => LABEL_US.test(l)) || !/^[a-z][a-z0-9-]*$|^xn--/.test(labels[labels.length - 1])) {
    throw new Error(`${what} "${show(v)}" is not a host name (like name.example.com).`);
  }
  return h;
}

function txtValue(v) {
  let s = String(v == null ? '' : v);
  if (/^".*"$/s.test(s) && s.length >= 2) s = s.slice(1, -1); // one surrounding pair of quotes (Resend sends the SPF value quoted)
  if (!s) throw new Error('TXT value is empty.');
  if (s.length > 2048) throw new Error('TXT value is longer than 2048 characters.');
  if (/[^\x20-\x7e]/.test(s)) throw new Error('TXT value: printable ASCII only (no line breaks or control characters).');
  if (/["\\]/.test(s)) throw new Error('TXT value: no quotes or backslashes inside.');
  if (s.startsWith('-')) throw new Error('TXT value cannot start with -.');
  return s;
}

const CAA_RE = /^(0|128) (issue|issuewild|iodef) "([^"\\\s]{1,253})"$/;
export const TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'CAA'];

// one record, checked strictly (these values go to a DNS host's API): {type, name, content, priority?, ttl?}
export function checkRecord(r, domain) {
  if (!r || typeof r !== 'object') throw new Error('A record must be an object with type, name and value.');
  const type = String(r.type || '').toUpperCase();
  if (!TYPES.includes(type)) throw new Error(`Record type "${show(r.type)}" is not one the kit writes (${TYPES.join(', ')}).`);
  const name = relName(r.name, domain);
  const raw = r.content !== undefined ? r.content : r.value;
  let content;
  if (type === 'A') {
    content = String(raw == null ? '' : raw).trim();
    if (!net.isIPv4(content)) throw new Error(`A record: "${show(raw)}" is not an IPv4 address.`);
  } else if (type === 'AAAA') {
    content = String(raw == null ? '' : raw).trim().toLowerCase();
    if (!net.isIPv6(content)) throw new Error(`AAAA record: "${show(raw)}" is not an IPv6 address.`);
  } else if (type === 'CNAME') {
    if (name === '@') throw new Error('A CNAME cannot sit on the domain itself (@): use the A/AAAA records your host gives.');
    content = hostName(raw, 'CNAME target');
    if (content === fullName(name, domain)) throw new Error('That CNAME points at itself.');
  } else if (type === 'MX') {
    content = hostName(raw, 'MX mail server');
  } else if (type === 'TXT') {
    content = txtValue(raw);
  } else {
    content = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ');
    if (!CAA_RE.test(content)) throw new Error(`CAA record: "${show(raw)}" must look like 0 issue "letsencrypt.org".`);
  }
  const out = {type, name, content};
  if (type === 'MX') {
    const p = Number(r.priority !== undefined ? r.priority : r.prio);
    if (r.priority == null && r.prio == null || !Number.isInteger(p) || p < 0 || p > 65535) throw new Error('MX record: priority must be a whole number from 0 to 65535.');
    out.priority = p;
  }
  if (r.ttl != null && r.ttl !== '' && String(r.ttl).toLowerCase() !== 'auto') {
    const t = Number(r.ttl);
    if (!Number.isInteger(t) || t < 60 || t > 86400) throw new Error('TTL must be a whole number of seconds from 60 to 86400.');
    out.ttl = t;
  }
  return out;
}

// ---------------------------------------------------------------- presets (values only from the host's own docs)

const GH_DOC = 'https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site';
export const DNS_PRESETS = {
  'github-pages': {
    title: 'GitHub Pages', source: GH_DOC, checked: CHECKED,
    a: ['185.199.108.153', '185.199.109.153', '185.199.110.153', '185.199.111.153'],
    aaaa: ['2606:50c0:8000::153', '2606:50c0:8001::153', '2606:50c0:8002::153', '2606:50c0:8003::153'],
    needs: 'host: <user>.github.io (or <organization>.github.io) for www and other subdomains',
    note: 'Add the custom domain in the repository (Settings, Pages) before the DNS records, as GitHub says. No wildcard records.',
  },
  vercel: {
    title: 'Vercel', source: 'https://vercel.com/docs/domains/working-with-domains/add-a-domain', checked: CHECKED,
    needs: 'value: the A address and host: the CNAME target that your Vercel project shows (Settings, Domains) or `vercel domains inspect <domain>` prints',
    note: 'Vercel shows the values per project, so the kit does not guess them.',
  },
  cloudrun: {
    title: 'Cloud Run domain mapping', source: 'https://cloud.google.com/run/docs/mapping-custom-domains', checked: CHECKED,
    needs: 'records: the ones `gcloud beta run domain-mappings describe --domain <domain>` lists (resourceRecords)',
  },
  firebase: {
    title: 'Firebase Hosting', source: 'https://firebase.google.com/docs/hosting/custom-domain', checked: CHECKED,
    needs: 'records: the A and TXT records the Firebase console shows (Hosting, Add custom domain)',
  },
  custom: {title: 'One record of your own', needs: 'type, name, value (and priority for MX)'},
};

// the records for a preset. name '@' = the domain itself; another name = that subdomain.
export function recordsFor(preset, {domain, name = '@', host, value, records, type, priority, ttl} = {}) {
  const d = normDomain(domain);
  const p = DNS_PRESETS[preset];
  if (!p) throw new Error(`Unknown DNS preset "${show(preset)}": ${Object.keys(DNS_PRESETS).join(', ')}.`);
  const n = relName(name, d);
  let out = [];
  if (preset === 'github-pages') {
    if (host != null && !/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\.github\.io$/.test(String(host).toLowerCase())) throw new Error('github-pages: host is <user>.github.io (or <organization>.github.io).');
    if (n === '@') {
      out = [...p.a.map((ip) => ({type: 'A', name: '@', content: ip})), ...p.aaaa.map((ip) => ({type: 'AAAA', name: '@', content: ip}))];
      if (host) out.push({type: 'CNAME', name: 'www', content: host});
    } else {
      if (!host) throw new Error(`github-pages: a subdomain needs ${p.needs}.`);
      out = [{type: 'CNAME', name: n, content: host}];
    }
  } else if (preset === 'vercel') {
    if (n === '@') {
      if (!value) throw new Error(`vercel: the domain itself needs ${p.needs}.`);
      out = [{type: 'A', name: '@', content: value}];
      if (host) out.push({type: 'CNAME', name: 'www', content: host});
    } else {
      if (!host) throw new Error(`vercel: a subdomain needs ${p.needs}.`);
      out = [{type: 'CNAME', name: n, content: host}];
    }
  } else if (preset === 'cloudrun' || preset === 'firebase') {
    if (!Array.isArray(records) || !records.length) throw new Error(`${preset}: give ${p.needs}.`);
    out = records;
  } else {
    if (!type) throw new Error(`custom: give ${p.needs}.`);
    out = [{type, name: n, content: value, priority, ttl}];
  }
  return dedupe(out.map((r) => checkRecord(r, d)));
}

const dedupe = (recs) => {
  const seen = new Set();
  return recs.filter((r) => { const k = `${r.type} ${r.name} ${r.content} ${r.priority ?? ''}`; if (seen.has(k)) return false; seen.add(k); return true; });
};

// ---------------------------------------------------------------- reading DNS (DNS-over-HTTPS JSON, no key)

export const RESOLVERS = {
  google: {url: (n, t) => `https://dns.google/resolve?name=${encodeURIComponent(n)}&type=${t}`, doc: 'https://developers.google.com/speed/public-dns/docs/doh/json'},
  cloudflare: {url: (n, t) => `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(n)}&type=${t}`, doc: 'https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/'},
};
const TYPE_NO = {A: 1, NS: 2, CNAME: 5, MX: 15, TXT: 16, AAAA: 28, CAA: 257};

const expand6 = (ip) => {
  const [head, tail] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [], t = tail !== undefined && tail ? tail.split(':') : [];
  const mid = tail !== undefined ? Array(8 - h.length - t.length).fill('0') : [];
  return [...h, ...mid, ...t].map((g) => g.replace(/^0+(?=.)/, '')).join(':');
};
const txtJoin = (d) => {
  const s = String(d).trim();
  if (!s.startsWith('"')) return s;
  const parts = s.match(/"((?:[^"\\]|\\.)*)"/g) || [];
  return parts.map((p) => p.slice(1, -1).replace(/\\(.)/g, '$1')).join('');
};
// an answer or a record value, written the same way for comparing
function canon(type, v, priority) {
  const s = String(v == null ? '' : v).trim();
  if (type === 'A') return s;
  if (type === 'AAAA') return net.isIPv6(s) ? expand6(s) : s.toLowerCase();
  if (type === 'CNAME' || type === 'NS') return s.toLowerCase().replace(/\.$/, '');
  if (type === 'MX') {
    if (priority !== undefined) return `${priority} ${s.toLowerCase().replace(/\.$/, '')}`;
    const m = /^(\d+)\s+(\S+)$/.exec(s);
    return m ? `${Number(m[1])} ${m[2].toLowerCase().replace(/\.$/, '')}` : s.toLowerCase();
  }
  if (type === 'TXT') return txtJoin(s);
  if (type === 'CAA') return s.toLowerCase().replace(/"/g, '').replace(/\s+/g, ' ');
  return s;
}
const expected = (r) => canon(r.type, r.content, r.type === 'MX' ? r.priority : undefined);

// one question to one public resolver: {nx, answers: [canonical values]}
export async function doh(which, name, type, {fetch = globalThis.fetch} = {}) {
  const R = RESOLVERS[which];
  if (!R) throw new Error(`Unknown resolver ${show(which)}.`);
  const r = await call(fetch, R.url(name, type), {headers: {accept: 'application/dns-json'}});
  if (!r.ok || !r.json) throw new Error(`${which} DNS answered ${r.status}`);
  if (r.json.Status === 3) return {nx: true, answers: []};
  if (r.json.Status !== 0) throw new Error(`${which} DNS status ${r.json.Status}`);
  return {nx: false, answers: (r.json.Answer || []).filter((a) => a.type === TYPE_NO[type]).map((a) => canon(type, a.data))};
}

export const PROPAGATION_NOTE = 'Resolvers keep an old answer until its TTL runs out, so a new record can take minutes (sometimes hours) to show everywhere. Run dns-verify again later.';

// do the records show yet? Each record is asked of Google and Cloudflare: ok (both see it), missing, or different (something else is there)
export async function verifyRecords(domain, records, {fetch = globalThis.fetch, resolvers = ['google', 'cloudflare']} = {}) {
  const d = normDomain(domain);
  const recs = records.map((r) => checkRecord(r, d));
  const out = [];
  for (const r of recs) {
    const want = expected(r), seen = {}, by = {};
    for (const w of resolvers) {
      try {
        const a = await doh(w, fullName(r.name, d), r.type, {fetch});
        by[w] = a.answers.includes(want) ? 'ok' : a.answers.length ? 'different' : 'missing';
        if (by[w] === 'different') seen[w] = a.answers.slice(0, 4).map((x) => cleanText(x, 120));
      } catch (e) { by[w] = 'error'; seen[w] = [cleanText(e.message, 120)]; }
    }
    const vals = Object.values(by);
    const status = vals.every((v) => v === 'ok') ? 'ok' : vals.some((v) => v === 'different') && !vals.includes('ok') ? 'different' : 'missing';
    const row = {type: r.type, name: r.name, host: fullName(r.name, d), content: r.content, ...(r.priority !== undefined ? {priority: r.priority} : {}), status, resolvers: by};
    if (status === 'different') { row.seen = seen; row.note = 'Something else answers at this name now. Change or remove the old record at your DNS host (the kit does not delete records).'; }
    else if (status === 'missing') row.note = vals.includes('ok') ? 'One resolver sees it already: it is on its way. ' + PROPAGATION_NOTE : PROPAGATION_NOTE;
    out.push(row);
  }
  const ok = out.every((x) => x.status === 'ok');
  return {status: ok ? 'ok' : 'not-yet', domain: d, records: out, ...(ok ? {} : {note: PROPAGATION_NOTE}), sources: resolvers.map((w) => RESOLVERS[w].doc)};
}

// ---------------------------------------------------------------- DNS hosts with an API

const CF = 'https://api.cloudflare.com/client/v4';
const CF_HOW = 'Make a token at https://dash.cloudflare.com/profile/api-tokens (Zone, DNS, Edit for this zone) and put it in .env as CLOUDFLARE_API_TOKEN.';
const cfCall = (fetch, env, method, p, body) => call(fetch, CF + p, {
  method, headers: {authorization: `Bearer ${need(env, 'CLOUDFLARE_API_TOKEN', CF_HOW)}`, 'content-type': 'application/json'},
  ...(body ? {body: JSON.stringify(body)} : {}),
});
const cfErrs = (r) => ((r.json && r.json.errors) || []).map((e) => ({code: Number(e.code), message: String(e.message || '')}));
const cfText = (r) => cfErrs(r).map((e) => `${e.code} ${e.message}`).join('; ') || `HTTP ${r.status}`;
const zoneCandidates = (d) => { const l = d.split('.'); const out = []; for (let i = 0; i <= l.length - 2; i++) out.push(l.slice(i).join('.')); return out; };

// the Cloudflare zone that holds this domain, in the account the token can see: {id, name, status} or null
export async function cloudflareZone(domain, {env = opsEnv(), fetch = globalThis.fetch} = {}) {
  const d = normDomain(domain);
  for (const z of zoneCandidates(d)) {
    const r = await cfCall(fetch, env, 'GET', `/zones?name=${encodeURIComponent(z)}`);
    if (!r.ok || !r.json || !r.json.success) {
      const perm = r.status === 401 || r.status === 403 ? ' The token needs Zone Read and DNS Edit for this zone.' : '';
      throw new Error(hideKeys(`Cloudflare did not list zones: ${cfText(r)}.${perm}`, env));
    }
    const hit = (r.json.result || []).find((x) => String(x.name).toLowerCase() === z);
    if (hit) {
      if (!/^[a-f0-9]{32}$/.test(String(hit.id))) throw new Error('Cloudflare sent a zone id the kit does not recognise.');
      return {id: hit.id, name: z, status: String(hit.status || '')};
    }
  }
  return null;
}

async function cloudflareCreate(domain, rec, {env, fetch}) {
  const zone = await cloudflareZone(domain, {env, fetch});
  if (!zone) throw new Error(`Cloudflare has no zone for ${domain} in the account this token can see. Add the site in Cloudflare first (or pick another DNS host).`);
  const host = fullName(rec.name, domain);
  const list = await cfCall(fetch, env, 'GET', `/zones/${zone.id}/dns_records?type=${rec.type}&name=${encodeURIComponent(host)}`);
  if (list.ok && list.json && list.json.success) {
    const same = (list.json.result || []).find((x) => canon(rec.type, rec.type === 'CAA' && x.data ? `${x.data.flags} ${x.data.tag} "${x.data.value}"` : x.content, rec.type === 'MX' ? x.priority : undefined) === expected(rec));
    if (same) return {status: 'already', provider: 'cloudflare', type: rec.type, host, content: rec.content, id: same.id};
  }
  const body = {type: rec.type, name: host, ttl: rec.ttl || 300};
  if (rec.type === 'CAA') { const m = CAA_RE.exec(rec.content); body.data = {flags: Number(m[1]), tag: m[2], value: m[3]}; } else body.content = rec.content;
  if (rec.type === 'MX') body.priority = rec.priority;
  if (['A', 'AAAA', 'CNAME'].includes(rec.type)) body.proxied = false;
  const r = await cfCall(fetch, env, 'POST', `/zones/${zone.id}/dns_records`, body);
  if (r.ok && r.json && r.json.success) return {status: 'created', provider: 'cloudflare', type: rec.type, host, content: rec.content, id: r.json.result && r.json.result.id, zoneStatus: zone.status};
  const codes = cfErrs(r).map((e) => e.code);
  if (codes.includes(81057) || codes.includes(81058)) return {status: 'already', provider: 'cloudflare', type: rec.type, host, content: rec.content};
  const clash = codes.includes(81053) || codes.includes(81054) ? ' Another record already uses this name: change or remove it in Cloudflare first (the kit does not delete records).' : '';
  throw new Error(hideKeys(`Cloudflare did not add ${rec.type} ${host}: ${cfText(r)}.${clash}`, env));
}

const PB = 'https://api.porkbun.com/api/json/v3';
const PB_HOW = 'Make an API key at https://porkbun.com/account/api, put PORKBUN_API_KEY and PORKBUN_SECRET_API_KEY in .env, and turn on API ACCESS for this domain (Domain Management).';
const pbCall = (fetch, env, p, extra = {}) => call(fetch, PB + p, {
  method: 'POST', headers: {'content-type': 'application/json'},
  body: JSON.stringify({apikey: need(env, 'PORKBUN_API_KEY', PB_HOW), secretapikey: need(env, 'PORKBUN_SECRET_API_KEY', PB_HOW), ...extra}),
});
const pbText = (r) => (r.json ? [r.json.code, r.json.message, r.json.next_action && r.json.next_action.hint].filter(Boolean).map(String).join(': ') : `HTTP ${r.status}`);

async function porkbunCreate(domain, rec, {env, fetch}) {
  const sub = rec.name === '@' ? '' : rec.name;
  const host = fullName(rec.name, domain);
  const list = await pbCall(fetch, env, `/dns/retrieveByNameType/${domain}/${rec.type}${sub ? '/' + sub : ''}`);
  if (list.json && list.json.status === 'SUCCESS') {
    const same = (list.json.records || []).find((x) => canon(rec.type, x.content, rec.type === 'MX' ? Number(x.prio) : undefined) === expected(rec));
    if (same) return {status: 'already', provider: 'porkbun', type: rec.type, host, content: rec.content, id: String(same.id)};
  }
  const r = await pbCall(fetch, env, `/dns/create/${domain}`, {name: sub, type: rec.type, content: rec.content, ttl: rec.ttl || 600, ...(rec.type === 'MX' ? {prio: rec.priority} : {})});
  if (r.json && r.json.status === 'SUCCESS') return {status: 'created', provider: 'porkbun', type: rec.type, host, content: rec.content, id: String(r.json.id)};
  if (r.json && r.json.code === 'DUPLICATE_RECORD') return {status: 'already', provider: 'porkbun', type: rec.type, host, content: rec.content};
  const off = r.json && r.json.code === 'API_ACCESS_DISABLED' ? ' Turn on API ACCESS for this domain at porkbun.com (Domain Management, the domain\'s details).' : '';
  throw new Error(hideKeys(`Porkbun did not add ${rec.type} ${host}: ${pbText(r)}.${off}`, env));
}

// Who serves this domain's DNS, and can the kit write there? {provider: 'cloudflare'|'porkbun'|'manual', ns, zone?, note?}
export async function dnsSetup(domain, {env = opsEnv(), fetch = globalThis.fetch} = {}) {
  const d = normDomain(domain);
  let ns = [];
  try { ns = (await doh('google', d, 'NS', {fetch})).answers; } catch {}
  const on = (re) => ns.some((n) => re.test(n));
  const notes = [];
  if (env.CLOUDFLARE_API_TOKEN && (!ns.length || on(/\.ns\.cloudflare\.com$/))) {
    try {
      const zone = await cloudflareZone(d, {env, fetch});
      if (zone) return {provider: 'cloudflare', ns, zone, ...(zone.status && zone.status !== 'active' ? {note: `The Cloudflare zone is ${zone.status}: records work once the domain uses Cloudflare's nameservers.`} : {})};
    } catch (e) { notes.push(hideKeys(e.message, env)); }
  }
  if (env.PORKBUN_API_KEY && env.PORKBUN_SECRET_API_KEY && (!ns.length || on(/\.porkbun\.com$/))) {
    try {
      const r = await pbCall(fetch, env, `/dns/retrieve/${d}`);
      if (r.json && r.json.status === 'SUCCESS') return {provider: 'porkbun', ns};
      notes.push(hideKeys(`Porkbun: ${pbText(r)}`, env));
    } catch (e) { notes.push(hideKeys(e.message, env)); }
  }
  const host = on(/\.ns\.cloudflare\.com$/) ? 'Cloudflare (no CLOUDFLARE_API_TOKEN that sees it)' : on(/\.porkbun\.com$/) ? 'Porkbun (no API key with API access for it)' : on(/gabia/) ? 'Gabia' : ns.length ? ns[0] : null;
  return {provider: 'manual', ns, note: [host ? `DNS is served by ${host}: you add the records yourself, the kit shows them.` : 'You add the records at your DNS host yourself, the kit shows them.', ...notes].join(' ')};
}
export const dnsProvider = async (domain, opts = {}) => (await dnsSetup(domain, opts)).provider;

// ---------------------------------------------------------------- plans (the person approves these lines) and steps

export const PROVIDERS = ['cloudflare', 'porkbun', 'manual'];
// Cloudflare takes 300; Porkbun's minimum is set per account, "typically 600" (its API spec), so 600 there and for hand entry
export const TTL = {cloudflare: 300, porkbun: 600, manual: 600};

// manual: registrar = the DNS page to open for you (gabia by default, see MANUAL_DNS)
export function planDnsCommands(domain, records, provider, {registrar = null} = {}) {
  const d = normDomain(domain);
  if (!PROVIDERS.includes(provider)) throw new Error(`DNS host "${show(provider)}" is not one of ${PROVIDERS.join(', ')}.`);
  if (!Array.isArray(records) || !records.length) throw new Error('No DNS records to add.');
  if (records.length > 20) throw new Error('At most 20 records in one plan.');
  const recs = dedupe(records.map((r) => checkRecord(r, d)));
  const cmds = [];
  if (registrar && !MANUAL_DNS[registrar]) throw new Error(`No DNS page known for "${show(registrar)}": ${Object.keys(MANUAL_DNS).join(', ')}.`);
  if (provider === 'manual') cmds.push(['dev-step', 'dns-manual', '--domain', d, '--records', JSON.stringify(recs.map((r) => ({...r, ttl: r.ttl || TTL.manual}))), ...(registrar ? ['--registrar', registrar] : [])]);
  else for (const r of recs) {
    cmds.push(['dev-step', 'dns-create', '--provider', provider, '--domain', d, '--type', r.type, '--name', r.name, '--content', r.content, '--ttl', String(r.ttl || TTL[provider]), ...(r.type === 'MX' ? ['--priority', String(r.priority)] : [])]);
  }
  cmds.push(['dev-step', 'dns-verify', '--domain', d, '--records', JSON.stringify(recs.map(({type, name, content, priority}) => ({type, name, content, ...(priority !== undefined ? {priority} : {})})))]);
  return cmds;
}

const FLAGS = {
  'dns-create': ['provider', 'domain', 'type', 'name', 'content', 'ttl', 'priority'],
  'dns-verify': ['domain', 'records'],
  'dns-manual': ['domain', 'records', 'registrar'],
  'resend-domain-create': ['domain', 'region'],
  'resend-domain-verify': ['domain'],
};
export const DNS_STEPS = ['dns-create', 'dns-verify', 'dns-manual'];
export const RESEND_STEPS = ['resend-domain-create', 'resend-domain-verify'];

function parseArgs(kind, args) {
  const allowed = FLAGS[kind];
  if (!allowed) throw new Error(`Unknown step "${show(kind)}".`);
  if (!Array.isArray(args)) throw new Error('Step arguments must be a list.');
  const a = {};
  for (let i = 0; i < args.length; i += 2) {
    const k = String(args[i]);
    if (!k.startsWith('--') || !allowed.includes(k.slice(2))) throw new Error(`${kind}: unknown argument "${show(k)}".`);
    if (i + 1 >= args.length) throw new Error(`${kind}: ${k} has no value.`);
    if (a[k.slice(2)] !== undefined) throw new Error(`${kind}: ${k} given twice.`);
    a[k.slice(2)] = String(args[i + 1]);
  }
  return a;
}
function parseRecords(json, domain) {
  let list;
  try { list = JSON.parse(json); } catch { throw new Error('--records is not a JSON list.'); }
  if (!Array.isArray(list) || !list.length || list.length > 20) throw new Error('--records must list 1 to 20 records.');
  return list.map((r) => checkRecord(r, domain));
}

// the records as lines a person can copy into a DNS page (호스트 = the name part)
export function recordLines(domain, records) {
  return records.map((r) => `${r.type.padEnd(5)} host ${r.name.padEnd(22)} value ${r.content}${r.type === 'MX' ? `  priority ${r.priority}` : ''}  TTL ${r.ttl || TTL.manual}   (${fullName(r.name, domain)})`);
}

// the runner for browser scripts (ELDO or Ego Lite through lib/ego.mjs). Tests put a fake in its place.
export const browserRun = {
  run: (body, params, {log = () => {}, plan = [], readers = ''} = {}) => egoRun(wrap(body, {...params, space: params.space || spaceName(params.job || 'domain')}, readers, {plan}), {log}),
};

// DNS pages for hand entry. Gabia: dns.gabia.com sends you to its sign-in page when you are signed out (seen 2026-11-29).
export const MANUAL_DNS = {
  gabia: {name: 'Gabia', url: () => 'https://dns.gabia.com/', source: 'https://dns.gabia.com/ (redirects to accounts.gabia.com sign-in when signed out, seen ' + CHECKED + ')'},
  namecheap: {name: 'Namecheap', url: (d) => `https://ap.www.namecheap.com/Domains/DomainControlPanel/${d}/advancedns`, source: 'Namecheap dashboard, Domain List, Manage, Advanced DNS'},
};

const MANUAL_BODY = String.raw`
await step('DNS 관리 페이지 열기');
await page.goto(P.url, {timeout: 45000});
await page.waitForLoadState();
for (const l of P.lines) say(l);
if (P.shot) { try { await page.screenshot({path: P.shot}); } catch (e) {} }
await step('레코드 넣기 (직접)');
const back = await askHuman(P.ask);
done({status: 'handed-off', domain: P.domain, registrar: P.registrar, records: P.lines.length, back, keepOpen: true, next: 'dns-verify'});
`;

// Opens the DNS page and hands it to you with the exact records. Nothing is typed or clicked by the kit.
export function manualDnsScript(domain, records, {registrar = 'gabia', shot = null, humanWaitMs} = {}) {
  const d = normDomain(domain);
  const m = MANUAL_DNS[registrar];
  if (!m) throw new Error(`No DNS page known for "${show(registrar)}": ${Object.keys(MANUAL_DNS).join(', ')}. Add the records at your DNS host yourself.`);
  const recs = records.map((r) => checkRecord(r, d));
  const lines = recordLines(d, recs);
  const ask = `${m.name} 에 로그인하시고 DNS 관리에서 ${d} 에 아래 레코드를 그대로 넣어 주세요. 끝나면 다 했어요를 눌러 주세요. Sign in, add these records to ${d}, then press Done.\n` + lines.join('\n');
  return {
    body: MANUAL_BODY,
    params: {job: 'DNS 레코드 넣기', domain: d, registrar, url: m.url(d), lines, ask, shot, ...(humanWaitMs ? {humanWaitMs} : {})},
    plan: ['DNS 관리 페이지 열기', '레코드 넣기 (직접)'],
  };
}

// one approved step from a plan
export async function runDnsStep(kind, args, {env = opsEnv(), fetch = globalThis.fetch, log = () => {}, browser = true, shot = null} = {}) {
  try {
    const a = parseArgs(kind, args);
    const d = normDomain(a.domain);
    if (kind === 'dns-create') {
      const rec = checkRecord({type: a.type, name: a.name, content: a.content, ttl: a.ttl, priority: a.priority}, d);
      if (a.provider === 'cloudflare') return await cloudflareCreate(d, rec, {env, fetch});
      if (a.provider === 'porkbun') return await porkbunCreate(d, rec, {env, fetch});
      throw new Error(`dns-create writes through cloudflare or porkbun, not "${show(a.provider)}".`);
    }
    if (kind === 'dns-verify') return await verifyRecords(d, parseRecords(a.records, d), {fetch});
    if (kind === 'dns-manual') {
      const recs = parseRecords(a.records, d);
      for (const l of recordLines(d, recs)) log('  ' + l);
      if (!browser) return {status: 'shown', domain: d, records: recs};
      const s = manualDnsScript(d, recs, {registrar: a.registrar || 'gabia', shot});
      return await browserRun.run(s.body, s.params, {log, plan: s.plan});
    }
    throw new Error(`Unknown DNS step "${show(kind)}".`);
  } catch (e) { throw new Error(hideKeys(e.message, env)); }
}

// ---------------------------------------------------------------- mail: Resend (records come from Resend itself)

const RS = 'https://api.resend.com';
const RS_HOW = 'Make an API key at https://resend.com/api-keys and put it in .env as RESEND_API_KEY.';
export const RESEND_REGIONS = ['us-east-1', 'eu-west-1', 'sa-east-1', 'ap-northeast-1'];
const rsCall = (fetch, env, method, p, body) => call(fetch, RS + p, {
  method, headers: {authorization: `Bearer ${need(env, 'RESEND_API_KEY', RS_HOW)}`, 'content-type': 'application/json', 'user-agent': 'connect-ai-developer'},
  ...(body ? {body: JSON.stringify(body)} : {}),
});
const rsText = (r) => (r.json ? [r.json.name, r.json.message].filter(Boolean).map(String).join(': ') : '') || `HTTP ${r.status}`;
const RS_ID = /^[A-Za-z0-9-]{8,64}$/;

// Resend's records as ours: {type, name (relative), content, priority?, record: 'SPF'|'DKIM'|..., status}
export function resendRecords(domain, raw = []) {
  const d = normDomain(domain);
  return raw.filter((x) => x && TYPES.includes(String(x.type).toUpperCase())).map((x) => ({
    ...checkRecord({type: x.type, name: x.name, content: x.value, priority: x.priority}, d),
    record: cleanText(x.record, 20), status: cleanText(x.status, 30),
  }));
}

// Is the domain in Resend already? {found, id, status, region, records}
export async function resendDomain(domain, {env = opsEnv(), fetch = globalThis.fetch} = {}) {
  const d = normDomain(domain);
  const l = await rsCall(fetch, env, 'GET', '/domains');
  if (!l.ok || !l.json) throw new Error(hideKeys(`Resend did not list domains: ${rsText(l)}`, env));
  const hit = (l.json.data || []).find((x) => String(x.name).toLowerCase() === d);
  if (!hit) return {found: false, domain: d};
  if (!RS_ID.test(String(hit.id))) throw new Error('Resend sent a domain id the kit does not recognise.');
  const g = await rsCall(fetch, env, 'GET', `/domains/${hit.id}`);
  if (!g.ok || !g.json) throw new Error(hideKeys(`Resend did not show ${d}: ${rsText(g)}`, env));
  return {found: true, domain: d, id: hit.id, status: cleanText(g.json.status, 30), region: cleanText(g.json.region, 30), records: resendRecords(d, g.json.records || [])};
}

// The plan for sending mail from the domain. Records known (the domain is in Resend): make it if needed, add its DNS records,
// check them, ask Resend to verify. Not known yet: only the step that makes it; its result lists the records for the next plan.
export function planResendCommands(domain, {records = null, provider = 'manual', exists = false, region = null} = {}) {
  const d = normDomain(domain);
  if (region && !RESEND_REGIONS.includes(region)) throw new Error(`Resend region is one of ${RESEND_REGIONS.join(', ')}.`);
  const cmds = [];
  if (!exists) cmds.push(['dev-step', 'resend-domain-create', '--domain', d, ...(region ? ['--region', region] : [])]);
  if (records && records.length) {
    cmds.push(...planDnsCommands(d, records.map(({type, name, content, priority}) => ({type, name, content, priority})), provider));
    cmds.push(['dev-step', 'resend-domain-verify', '--domain', d]);
  }
  return cmds;
}

// looks first (Resend, the DNS host), then plans
export async function planResendSetup(domain, {env = opsEnv(), fetch = globalThis.fetch, provider = null, region = null} = {}) {
  const r = await resendDomain(domain, {env, fetch});
  const p = provider || (await dnsProvider(domain, {env, fetch}));
  return {
    exists: r.found, provider: p, records: r.records || null,
    commands: planResendCommands(domain, {records: r.records, provider: p, exists: r.found, region}),
    ...(r.found ? {} : {next: 'Resend gives the DNS records when the domain is made there: run the email plan again after this step.'}),
  };
}

export async function runResendStep(kind, args, {env = opsEnv(), fetch = globalThis.fetch, log = () => {}} = {}) {
  try {
    const a = parseArgs(kind, args);
    const d = normDomain(a.domain);
    if (kind === 'resend-domain-create') {
      if (a.region && !RESEND_REGIONS.includes(a.region)) throw new Error(`Resend region is one of ${RESEND_REGIONS.join(', ')}.`);
      const have = await resendDomain(d, {env, fetch});
      if (have.found) return {...have, status: 'already', resendStatus: have.status};
      const r = await rsCall(fetch, env, 'POST', '/domains', {name: d, ...(a.region ? {region: a.region} : {})});
      if (!r.ok || !r.json || !RS_ID.test(String(r.json.id))) throw new Error(`Resend did not make ${d}: ${rsText(r)}`);
      const records = resendRecords(d, r.json.records || []);
      for (const l of recordLines(d, records)) log('  ' + l);
      return {status: 'created', domain: d, id: r.json.id, records, next: 'Add these DNS records: run the email plan again (it now knows them).'};
    }
    if (kind === 'resend-domain-verify') {
      const have = await resendDomain(d, {env, fetch});
      if (!have.found) throw new Error(`${d} is not in Resend yet: make it first (resend-domain-create).`);
      const v = await rsCall(fetch, env, 'POST', `/domains/${have.id}/verify`);
      if (!v.ok) throw new Error(`Resend did not start the check: ${rsText(v)}`);
      const after = await resendDomain(d, {env, fetch});
      return {status: after.status || 'pending', domain: d, id: have.id, records: (after.records || []).map(({record, type, name, status}) => ({record, type, name, status})), note: 'Resend checks the records in the background; the status changes to verified when it is done.'};
    }
    throw new Error(`Unknown Resend step "${show(kind)}".`);
  } catch (e) { throw new Error(hideKeys(e.message, env)); }
}

// what sending mail costs and needs, read from the providers' own pages
export const EMAIL = {
  resend: {
    name: 'Resend', key: 'RESEND_API_KEY', checked: CHECKED,
    facts: [
      {text: 'Free plan: $0, 3,000 emails a month, 100 a day, 3 domains.', source: 'https://resend.com/pricing'},
      {text: 'DNS for a domain: MX and SPF TXT on send.<domain> (the return path), DKIM TXT on resend._domainkey.<domain>; Resend lists the exact values for each domain.', source: 'https://resend.com/docs/api-reference/domains/get-domain'},
      {text: 'POST /domains makes the domain and returns its records; POST /domains/{id}/verify starts the check.', source: 'https://resend.com/docs/api-reference/domains/create-domain'},
    ],
  },
  ses: {
    name: 'Amazon SES', key: null, checked: CHECKED,
    facts: [
      {text: 'A new account starts in the sandbox: mail only to verified addresses or domains, at most 200 messages per 24 hours and 1 per second.', source: 'https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html'},
      {text: 'Leaving the sandbox is a request for production access that you send to AWS yourself; the kit does not send it.', source: 'https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html'},
    ],
  },
};
