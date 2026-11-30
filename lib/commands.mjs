// The v0.4 commands, handed over by bin/cli.mjs: pick a backend, connect a provider's console or API (keys, redirect URIs,
// webhooks, products), social login, the legal page frames, revenue research, domains (search, prices, the checkout
// hand-off, DNS, mail) and adding to an app that already exists (adopt).
// Anything that changes a console, an API, DNS or GitHub becomes a plan that runs only after the person's yes (approve).
// Payments, sign-ins, terms and business facts are the person's own steps, always.
import fs from 'node:fs';
import path from 'node:path';
import {gold, dimmed, white, soft, red, para} from './banner.mjs';
import {makePlan} from './gate.mjs';

// ---------------------------------------------------------------- shared
const envOf = async (dir) => { const {loadEnv} = await import('../templates/service/lib/env.mjs'); return loadEnv(dir, {}); };
const baseUrl = (env) => String(env.PUBLIC_URL || `http://127.0.0.1:${env.PORT || 3000}`).replace(/\/+$/, '');
// a console app or token name: letters, digits, space . _ -, up to 40
const nameOf = (env, dir) => (String(env.APP_NAME || path.basename(dir)).replace(/[^\p{L}\p{N} ._-]+/gu, '-').replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 40) || 'my-service');
const answers = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, '.connect-ai-dev', 'setup.json'), 'utf8')).answers || {}; } catch { return {}; } };
const row = (log, k, v) => log(`  ${dimmed(String(k).padEnd(9))}${v}`);

export async function run(cmd, c) {
  const H = {backend, connect, login, legal, research, domain, adopt}[cmd];
  if (!H) throw new Error(`unknown command ${cmd}`);
  return H(c);
}

// ---------------------------------------------------------------- backend
async function backend(c) {
  const B = await import('./backends.mjs');
  const sub = c.pos[1] || 'compare';
  const dir = c.here();
  if (sub === 'compare' || sub === 'list') {
    const a = answers(dir);
    const ids = B.backendCard({buyers: c.opt('buyers', a.buyers || 'korea'), budget: c.opt('budget', a.budget || 'free'), runs: c.opt('runs', a.runs || 'here'), login: c.opt('login', 'own')}, c.log, {all: c.flag('all')});
    c.log(`\n  You pick; then ${gold(`${c.CMD} backend setup ${ids[0] || 'pglite'}`)}   ${dimmed('(a plan: nothing is made before your yes)')}`);
    if (!c.flag('all')) c.log(dimmed(`  All ${B.BACKENDS.length}: ${c.CMD} backend --all`));
    return;
  }
  if (sub === 'setup') {
    const id = c.pos[2];
    if (!B.backendById(id)) throw new Error(`backend setup <id>: ${B.BACKENDS.map((b) => b.id).join(', ')}`);
    const r = B.planBackend(dir, id, {name: c.opt('name'), region: c.opt('region'), project: c.opt('project'), instance: c.opt('instance'), buyers: answers(dir).buyers});
    if (r.status !== 'plan') { B.printBackendPlan(r, c.log); return; }
    for (const h of r.human || []) c.log(para(`  ${soft('yours')}    `, h, 11));
    await c.showPlan(r.plan);
    if (r.hint) c.log(`  then     ${gold(r.hint)}`);
    return;
  }
  throw new Error('backend [compare] [--all] | backend setup <id> [--project ..] [--name ..] [--region ..]');
}

// ---------------------------------------------------------------- connect: console recipes (browser) and payment APIs
async function connect(c) {
  const R = await import('./recipes.mjs');
  const P = await import('./payapi.mjs');
  const dir = c.here();
  const p = c.pos[1], what = c.pos[2];
  const apiFor = (prov) => P.API_STEPS.filter((k) => k.startsWith(prov + '-')).map((k) => k.slice(prov.length + 1));
  const providers = [...new Set([...Object.keys(R.CONNECT), ...P.API_STEPS.map((k) => k.split('-')[0])])];
  if (!p || !providers.includes(p)) {
    if (p) {
      const {backendById} = await import('./backends.mjs');
      if (backendById(p)) { c.log(`  ${p} is a backend: ${gold(`${c.CMD} backend setup ${p}`)}`); return; }
      throw new Error(`connect <provider>: ${providers.join(', ')}`);
    }
    c.log(`  ${white('connect')}  ${dimmed('official API first; your browser for the console parts with no API. Changes wait for your OK.')}\n`);
    for (const prov of providers) {
      const rs = Object.entries(R.CONNECT[prov] || {}).map(([w, id]) => `${w}${R.RECIPES[id].kind === 'read' ? '' : '*'}`);
      const api = apiFor(prov).map((w) => w + ' (API)');
      c.log(`  ${gold(prov.padEnd(11))} ${[...rs, ...api].join('  ')}`);
    }
    c.log(dimmed(`\n  * and (API): a plan you approve before anything changes. The rest only reads (keys go to .env, never shown).`));
    c.log(dimmed(`  ${c.CMD} connect toss keys   ${c.CMD} connect kakao redirect   ${c.CMD} connect polar webhook`));
    return;
  }
  const recipe = (R.CONNECT[p] || {})[what];
  if (!what || (!recipe && !apiFor(p).includes(what) && !(p === 'stripe' && what === 'listen'))) {
    c.log(`  ${gold(p)}`);
    for (const [w, id] of Object.entries(R.CONNECT[p] || {})) { const r = R.RECIPES[id]; c.log(`  ${white(`connect ${p} ${w}`.padEnd(26))} ${r.title}  ${dimmed(r.kind === 'read' ? '(reads)' : '(plan)')}`); }
    for (const w of apiFor(p)) c.log(`  ${white(`connect ${p} ${w}`.padEnd(26))} ${w === 'webhook' ? 'webhook through the API (sandbox)' : 'products and prices from your plans (sandbox)'}  ${dimmed('(plan)')}`);
    if (p === 'toss') c.log(dimmed(`  ${P.TOSS_WEBHOOK_FACT.text || ''}`));
    if (p === 'stripe') c.log(`  ${white('connect stripe listen'.padEnd(26))} webhooks to this computer with the Stripe CLI`);
    if (what) process.exitCode = 1;
    return;
  }
  if (p === 'stripe' && what === 'listen') {
    const env = await envOf(dir);
    c.log(`  ${gold(P.STRIPE_LISTEN.command(env.PORT || 3000))}`);
    c.log(para('  ', P.STRIPE_LISTEN.note, 2, dimmed));
    c.log(dimmed(`  read ${P.STRIPE_LISTEN.src}`));
    return;
  }
  if (!recipe) {
    if (what === 'webhook') return c.showPlan(P.planWebhook(dir, p, {url: c.opt('url')}));
    if (what === 'products') return c.showPlan(await P.planProducts(dir, p, {interval: c.opt('interval', 'once'), plans: c.opt('plans') ? c.list(c.opt('plans')) : undefined, taxCategory: c.opt('tax-category')}));
  }
  const env = await envOf(dir);
  const base = baseUrl(env), name = c.opt('name') || nameOf(env, dir);
  const cb = (prov) => c.opt('uri') || `${base}/auth/${prov}/callback`;
  const A = {
    'toss-webhook': {url: c.opt('url') || `${base}/webhooks/toss`, name},
    'kakao-keys': {app: c.opt('app')}, 'kakao-login-on': {app: c.opt('app')}, 'kakao-redirect': {app: c.opt('app'), uri: cb('kakao')}, 'kakao-app': {name},
    'naver-app': {name, site: c.opt('site') || base, uri: cb('naver')}, 'naver-keys': {app: c.opt('app')}, 'naver-callback': {app: c.opt('app'), uri: cb('naver')},
    'google-client': {project: c.opt('project'), name, uri: cb('google')}, 'google-redirect': {project: c.opt('project'), client: c.opt('client'), uri: cb('google')},
    'paypal-app': {name}, 'polar-token': {name}, 'paddle-key': {name}, 'resend-key': {name}, 'cloudflare-token': {domain: c.opt('domain')},
  }[recipe] || {};
  const args = Object.fromEntries(Object.entries(A).filter(([, v]) => v));
  try { R.checkArgs(recipe, args); } catch (e) {
    if (recipe === 'toss-webhook' && /https/.test(e.message)) throw new Error(`Toss has to reach your service over https: deploy it first (PUBLIC_URL=https://... in .env) or give --url https://.../webhooks/toss. For tests on this computer the mock payment needs no webhook.`);
    throw e;
  }
  const r = R.RECIPES[recipe];
  c.log(`  ${white(r.title)}  ${dimmed(r.en)}`);
  c.log(dimmed(`  in your browser (${(await import('./ego.mjs')).label()}); sign-in, terms and anything about money stay yours (the gold banner)`));
  if (r.kind === 'read') {
    const out = await R.readRecipe(dir, recipe, args, {log: c.log});
    R.printRecipe(out, c.log);
    if (out.status === 'read' && out.env.some((e) => e.status === 'written' || e.status === 'replaced')) c.log(dimmed(`  check: ${c.CMD} keys`));
    return;
  }
  const out = await R.planRecipe(dir, recipe, args, {look: !c.flag('no-look'), log: c.log});
  if (out.status === 'planned') {
    if (out.seen?.shot) c.log(dimmed(`  picture  ${out.seen.shot}  (the filled form, keys blurred)`));
    return c.showPlan(out.plan);
  }
  R.printRecipe(out.seen || out, c.log);
  if (out.status === 'pick-app') c.log(`  then     ${gold(`${c.CMD} connect ${p} ${what} --app <id>`)}`);
  if (out.status === 'no-app') c.log(`  then     ${gold(`${c.CMD} connect ${p} app`)}  ${dimmed('(make one first)')}`);
}

// ---------------------------------------------------------------- login
async function login(c) {
  const sub = c.pos[1];
  if (sub !== 'add') throw new Error('login add kakao,naver,google');
  const {addLogin} = await import('./scaffold.mjs');
  const r = addLogin(c.here(), c.list(c.pos[2] || c.opt('only') || 'kakao,naver,google'));
  c.log(`  logins   ${r.logins.join(', ')}`);
  if (r.missing.length) c.log(`  .env     empty lines for ${white(r.missing.join(', '))}`);
  for (const [id, u] of Object.entries(r.redirectUris)) row(c.log, id, `${u}  ${dimmed('(the callback address to register)')}`);
  if (!r.served) c.log(para(`  ${soft('note')}     `, 'This service was made before v0.4, so it has no login routes yet. The settings are written; copy lib/oauth.mjs from a new service, or make a new one.', 11, soft));
  c.log('');
  const next = {kakao: [`connect kakao keys`, `connect kakao redirect`, `connect kakao on`], naver: [`connect naver app`], google: [`connect google client`]};
  for (const id of r.logins) for (const n of next[id] || []) c.log(`  ${gold('›')} ${white(`${c.CMD} ${n}`)}`);
  c.log(dimmed('  Kakao and Naver publish their own login button designs: use them before you launch (README).'));
}

// ---------------------------------------------------------------- legal
async function legal(c) {
  const L = await import('./legal.mjs');
  const dir = c.here();
  if (c.pos[1] === 'check') {
    const r = L.legalReport(dir);
    if (!r.files.length) { c.log(`  No legal/ folder yet: ${gold(`${c.CMD} legal`)}`); return; }
    c.log(`  ${white('legal')}  ${r.files.length} file(s), ${r.blanks.length ? red(r.blanks.length + ' blank(s) to fill') : gold('no blanks')}`);
    const by = new Map(); for (const b of r.blanks) by.set(b.file, [...(by.get(b.file) || []), b]);
    for (const [f, bs] of by) { c.log(`  ${soft(f)}`); for (const b of bs.slice(0, 12)) c.log(`    ${b.field}${b.law ? dimmed('  (' + b.law + ')') : ''}`); if (bs.length > 12) c.log(dimmed(`    and ${bs.length - 12} more`)); }
    c.log(dimmed('  A draft frame, not legal advice: the business fills the blanks and checks it (a lawyer for anything unclear).'));
    if (r.blanks.length) process.exitCode = 2;
    return;
  }
  const {addLegal} = await import('./scaffold.mjs');
  const r = addLegal(dir, {market: c.opt('market'), sells: c.opt('sells', c.opt('sell'))});
  for (const f of r.written) c.log(`  wrote    ${f}`);
  for (const f of r.kept) c.log(dimmed(`  kept     ${f} (already there, not written over)`));
  c.log(para('  ', `Every business fact is a blank (상호, 대표자, 사업자등록번호, 통신판매업 신고번호, 주소, 연락처, 개인정보 보호책임자 ...). The kit never fills them in. Then: ${c.CMD} legal check`, 2, dimmed));
  if (!r.served) c.log(para(`  ${soft('note')}     `, 'This service has no /terms, /privacy, /refund-policy pages yet (made before v0.4). The files are written.', 11, soft));
}

// ---------------------------------------------------------------- research
async function research(c) {
  const Rs = await import('./research.mjs');
  const sentence = c.pos.slice(1).join(' ').trim();
  if (!sentence) throw new Error('research "한 줄로 어떤 서비스인지" --competitor https://... (3 to 5, from your own web search)');
  const urls = [...c.opts('competitor'), ...c.list(c.opt('competitors'))];
  c.log(`  ${white('revenue research')}  ${dimmed(urls.length ? `${urls.length} competitor page(s), robots.txt first, 2 s apart` : 'no competitor pages given: catalog facts only')}`);
  const r = await Rs.research(sentence, {urls, market: c.opt('market'), sells: c.opt('sells', c.opt('sell')), who: c.opt('who'), dir: c.here(), browser: !c.flag('no-browser'), log: c.log});
  Rs.printResearch(r, c.log);
}

// ---------------------------------------------------------------- domain
async function domain(c) {
  const D = await import('./domain.mjs');
  const dir = c.here();
  const sub = c.pos[1];
  const d = c.pos[2];
  if (sub === 'search') {
    if (!d) throw new Error('domain search <name> [--tlds com,io,kr]');
    const rows = await D.searchDomains(d, {tlds: c.opt('tlds') ? c.list(c.opt('tlds')) : undefined});
    for (const r of rows) {
      const st = r.status === 'free' ? gold('free') : r.status === 'taken' ? dimmed('taken') : soft('unknown');
      const pr = r.porkbun ? `${dimmed('Porkbun')} $${r.porkbun.registration} ${dimmed('then')} $${r.porkbun.renewal}/yr` : '';
      c.log(`  ${white(r.domain.padEnd(30))} ${st.padEnd(14)} ${pr}`);
    }
    const read = rows.find((r) => r.read)?.read;
    c.log(dimmed(`\n  free = not in the registry (RDAP). A reserved or premium name can still be refused at checkout.`));
    if (read) c.log(dimmed(`  Prices as Porkbun's pricing API showed them at ${read}. Others differ: ${c.CMD} domain prices <name.tld>`));
    return;
  }
  if (sub === 'prices') {
    if (!d) throw new Error('domain prices <name.tld> [--registrars porkbun,namecheap,gabia]');
    const r = await D.readPrices(d, {registrars: c.opt('registrars') ? c.list(c.opt('registrars')) : undefined, log: c.log});
    for (const x of r.rows || []) c.log(`  ${white(String(x.registrar).padEnd(10))} ${x.priceText || dimmed(x.note || 'no price shown')}${x.available === false ? red('  not available') : ''}  ${dimmed(x.read || '')}`);
    c.log(dimmed('  As each page showed it, in your browser, at that time. Prices change; the checkout page is what counts.'));
    return;
  }
  if (sub === 'registrars') {
    for (const [id, r] of Object.entries(D.REGISTRARS)) { c.log(`  ${gold(r.name)}  ${dimmed(id + ', read ' + r.checked)}`); for (const f of r.facts) { c.log(para('    ', f.text, 4)); c.log(dimmed('    ' + f.source)); } }
    return;
  }
  if (sub === 'buy') {
    if (!d) throw new Error('domain buy <name.tld> [--at porkbun|gabia|cloudflare|namecheap]');
    c.log(`  ${white('opening the checkout page for you')}  ${dimmed('the kit reads the price, takes a picture and hands the page to you. It never pays.')}`);
    const r = await D.buyDomain(d, {at: c.opt('at', 'porkbun'), log: c.log});
    c.log(`  status   ${r.status === 'handed-off' ? gold('yours now (the gold banner): review the name and price, then pay yourself') : r.status}`);
    if (r.priceText) c.log(`  price    ${r.priceText}  ${dimmed('as the page showed it')}`);
    if (r.blocked) c.log(soft('  the site stopped the automated browser: open the page yourself'));
    if (r.shot) c.log(dimmed(`  picture  ${r.shot}`));
    c.log(dimmed(`  After you bought it: ${c.CMD} domain dns ${d} --preset github-pages|vercel|cloudrun|firebase|custom`));
    return;
  }
  if (sub === 'dns' || sub === 'verify') {
    if (!d) throw new Error(`domain ${sub} <name.tld> --preset github-pages|vercel|cloudrun|firebase|custom [--name @] [--host ..] [--value ..] [--type ..] [--records '[{...}]']`);
    const preset = c.opt('preset', 'custom');
    let records = null;
    if (c.opt('records')) { try { records = JSON.parse(c.opt('records')); } catch { throw new Error('--records is JSON: [{"type":"A","name":"@","content":"..."}]'); } }
    const recs = D.recordsFor(preset, {domain: d, name: c.opt('name', '@'), host: c.opt('host'), value: c.opt('value'), records, type: c.opt('type'), priority: c.opt('priority') ? Number(c.opt('priority')) : undefined});
    if (sub === 'verify') {
      const v = await D.verifyRecords(d, recs);
      for (const x of v.records || []) c.log(`  ${(x.status === 'ok' ? gold : x.status === 'missing' ? red : soft)(String(x.status).padEnd(9))} ${x.type} ${x.name} ${dimmed(x.content || '')}`);
      c.log(dimmed('  ' + D.PROPAGATION_NOTE));
      return;
    }
    const env = D.opsEnv(dir);
    const s = await D.dnsSetup(d, {env});
    const provider = c.opt('provider') || s.provider;
    const cmds = D.planDnsCommands(d, recs, provider, {registrar: c.opt('registrar')});
    const P = D.DNS_PRESETS[preset];
    const plan = makePlan(dir, {kind: 'dns', title: `DNS for ${d}: ${P.title}`, where: provider === 'manual' ? `${d}: your registrar's DNS page (you type the records; the kit shows them)` : `${d} at ${provider} (API, ${provider === 'cloudflare' ? 'CLOUDFLARE_API_TOKEN' : 'PORKBUN keys'})`,
      lines: [...recs.map((r) => `${r.type} ${r.name} ${r.content}${r.priority !== undefined ? ' (priority ' + r.priority + ')' : ''}`), provider === 'manual' ? 'no DNS API for this domain: the page opens and the gold banner shows these records for you to type' : 'a record that is already there is not added again', 'then checks through DNS-over-HTTPS (Google and Cloudflare)', ...(P.source ? [`values from ${P.source} (read ${P.checked})`] : []), ...(s.note ? [s.note] : [])],
      commands: cmds, needsCheck: false});
    if (P.note) c.log(para(`  ${soft('note')}     `, P.note, 11, soft));
    return c.showPlan(plan);
  }
  if (sub === 'email') {
    if (!d) throw new Error('domain email <name.tld> [--region us-east-1|eu-west-1|sa-east-1|ap-northeast-1]');
    const env = D.opsEnv(dir);
    if (!env.RESEND_API_KEY) { c.log(`  RESEND_API_KEY is not set: ${gold(`${c.CMD} connect resend key`)} ${dimmed('(or paste it into .env yourself)')}`); return; }
    const s = await D.planResendSetup(d, {env, region: c.opt('region')});
    if (!s.commands.length) { c.log('  Resend already has this domain and its records: nothing to plan.'); return; }
    const plan = makePlan(dir, {kind: 'email', title: `Send mail from ${d} (Resend)`, where: `Resend API${s.records ? ' and ' + (s.provider === 'manual' ? 'your registrar DNS page' : s.provider + ' DNS') : ''}`,
      lines: [s.exists ? 'the domain is already in Resend' : 'add the domain in Resend (it gives the DNS records)', ...(s.records || []).map((r) => `${r.type} ${r.name} ${r.content.length > 60 ? r.content.slice(0, 57) + '...' : r.content}`), ...(s.next ? [s.next] : [])],
      commands: s.commands, needsCheck: false});
    return c.showPlan(plan);
  }
  c.log(`  ${white('domain')}  ${dimmed('search, prices as read, the checkout page handed to you, DNS and mail records as plans')}`);
  for (const l of ['search <name> [--tlds com,io,kr]', 'prices <name.tld>', 'registrars', 'buy <name.tld> [--at porkbun|gabia|cloudflare|namecheap]', 'dns <name.tld> --preset github-pages|vercel|cloudrun|firebase|custom', 'verify <name.tld> --preset ...', 'email <name.tld>']) c.log(`  ${gold(`${c.CMD} domain ${l}`)}`);
}

// ---------------------------------------------------------------- adopt
async function adopt(c) {
  const A = await import('./adopt.mjs');
  const dir = c.here();
  const what = c.pos[1];
  if (!what || what === 'detect') { A.printDetect(A.detect(dir), c.log); c.log(dimmed(`  then: ${c.CMD} adopt payments|login|legal|db [ids]  (new files under connect-ai/ on a new branch; nothing of yours is edited)`)); return; }
  if (!A.WHAT.includes(what)) throw new Error(`adopt ${A.WHAT.join('|')} [ids]`);
  const r = await A.planAdopt(dir, what, c.list(c.pos[2]), {market: c.opt('market'), sells: c.opt('sells', c.opt('sell')), log: c.log});
  A.printAdopt(r, c.log);
  if (r.status !== 'written') process.exitCode = 1;
}
