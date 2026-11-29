// A small service that already has the hard parts: accounts (email or Kakao, Naver, Google), a database, file uploads,
// a pricing page, payments and refunds in test mode, and the legal pages with the business footer (legal/).
// Run:  node server.mjs        (reads .env; DB=json and PAYMENTS=mock work with nothing installed)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {loadEnv, guardTestMode} from './lib/env.mjs';
import {openStore} from './lib/store.mjs';
import {makeAuth, newId, cookies} from './lib/auth.mjs';
import {PLANS, currencyFor, priceOf} from './lib/plans.mjs';
import {provider, missingEnv, amountMatches, minor, major, refundOrder} from './lib/payments/index.mjs';
import {loginProvider, enabledLogins, wantedLogins, missingLoginEnv, redirectUris, startLogin, finishLogin, sameState} from './lib/oauth.mjs';
import {loadLegal, legalPage, legalFooter} from './lib/legal-pages.mjs';
import {signMock} from './lib/webhooks.mjs';
import {openFiles, parseMultipart, sniff, ALLOWED, MAX_BYTES} from './lib/files.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const safeNext = (n) => /^\/(?![/\\])[a-z/]*$/.test(n || '');
const money = (amount, currency) => currency === 'KRW' ? `${Number(amount).toLocaleString('ko-KR')}원` : `$${Number(amount).toFixed(2)}`;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// what an order shows: a refund in progress first, then the order's own state
const LABEL = {paid: '결제 완료 (테스트)', pending: '결제 대기', amount_mismatch: '금액 불일치 (확인 필요)', refused_live: '실결제 거부', failed: '실패', canceled: '취소', refunded: '환불 완료 (테스트)', partially_refunded: '부분 환불'};
const REFUND_LABEL = {requested: '환불 요청됨', pending: '환불 처리 중', manual: '대시보드에서 직접 환불'};
const stateOf = (o) => REFUND_LABEL[o.refundState] || LABEL[o.status] || o.status;
const paidMinor = (o) => o.amountMinor ?? minor(o.amount, o.currency);
// refunded, still with the provider, or left to its dashboard: all of it counts against what is left to refund
const refundedMinor = (o, states = ['refunded', 'pending', 'manual']) => (o.refunds || []).filter((r) => states.includes(r.status)).reduce((a, r) => a + r.amountMinor, 0);
const oneLine = (s, n = 300) => String(s || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n);

export async function startServer({dir = HERE, dataDir = dir, env = {...process.env}, port, host, fetch: f = globalThis.fetch, log = console.log} = {}) {
  loadEnv(dir, env);
  // local: this computer only. On Cloud Run (K_SERVICE) or with HOST set, listen on every interface and the given PORT.
  port = port ?? Number(env.PORT || 3000);
  host = host ?? (env.HOST || (env.K_SERVICE ? '0.0.0.0' : '127.0.0.1'));
  const wanted = String(env.PAYMENTS || 'mock').split(',').map((s) => s.trim()).filter(Boolean);
  // a live key always stops the server. A missing TEST key does not: on this computer that provider waits
  // (it shows up once you paste its test keys into .env) and the mock payment keeps the service usable.
  // Deployed (Cloud Run, a https PUBLIC_URL) or with STRICT_KEYS=1, a missing key stops the server instead.
  guardTestMode(env, wanted);
  const strict = !!env.K_SERVICE || env.STRICT_KEYS === '1' || String(env.PUBLIC_URL || '').startsWith('https://');
  const providers = [], waiting = [];
  for (const p of wanted) { provider(p); const miss = missingEnv(p, env); if (!miss.length) providers.push(p); else if (p === 'mock' && !strict) { env.MOCK_WEBHOOK_SECRET = crypto.randomBytes(24).toString('base64url'); providers.push(p); } else waiting.push({id: p, missing: miss}); }
  if (waiting.length && strict) throw new Error(waiting.map((w) => `${w.id} needs ${w.missing.join(', ')} in .env (test keys)`).join('; '));
  if (!providers.length) { if (!env.MOCK_WEBHOOK_SECRET) env.MOCK_WEBHOOK_SECRET = crypto.randomBytes(24).toString('base64url'); providers.push('mock'); }
  // each note: one line that says what happened, then one line that says what to do
  // Korean particles follow the last sound of the name: 토스는 / 페이팔은
  const batchim = {paypal: true, mock: true, portone: true};
  const nm = (id, a, b) => provider(id).short + (batchim[id] ? a : b);
  const notes = waiting.map((w) => `${provider(w.id).short} 테스트 키가 아직 없어서 ${nm(w.id, '은', '는')} 잠깐 꺼 뒀어요. 지금은 ${providers.map((p) => (p === 'mock' ? 'mock 테스트' : provider(p).short)).join(', ')} 결제로 열려요.\n.env에 ${w.missing.join(', ')}를 붙여 넣고 다시 켜면 ${nm(w.id, '이', '가')} 나와요.`);
  // the store you picked has no keys (or no package) on this computer yet: here the service still opens on
  // local files and says so; deployed (strict) it stops, so a server never runs on a store you did not choose
  const setupMissing = (e) => /needs .* in \.env|is not installed yet|emulator here/.test(e.message);
  let store;
  try { store = await openStore(env.DB || 'json', {dir: dataDir, env, fetch: f, strict}); } catch (e) {
    if (strict || !setupMissing(e)) throw e;
    store = await openStore('json', {dir: dataDir, env});
    notes.push(`고른 저장소(DB=${env.DB})는 아직 준비가 안 돼서, 지금은 이 컴퓨터 파일(data/db.json)에 저장해요.\n${e.message.split('\n')[0]}`);
  }
  if (store.note) notes.push(store.note);
  let files;
  try { files = await openFiles(env.FILES || 'local', {dir: dataDir, env, fetch: f}); } catch (e) {
    if (strict || !setupMissing(e)) throw e;
    files = await openFiles('local', {dir: dataDir, env});
    notes.push(`고른 파일 저장소(FILES=${env.FILES})는 아직 준비가 안 돼서, 지금은 이 컴퓨터(data/uploads)에 저장해요.\n${e.message.split('\n')[0]}`);
  }
  const secure = String(env.PUBLIC_URL || '').startsWith('https://');
  const auth = makeAuth(store, {secure});
  const appName = env.APP_NAME || 'My Service';
  // social login buttons: only the providers whose keys are in .env. LOGINS names the ones you want; a missing key is a note, not a stop.
  const logins = enabledLogins(env);
  if (env.LOGINS) for (const id of wantedLogins(env)) { const miss = missingLoginEnv(id, env); if (miss.length) notes.push(`${loginProvider(id).name} 로그인 키가 아직 없어서 그 버튼은 숨겼어요.\n.env에 ${miss.join(', ')}를 붙여 넣고 다시 켜면 나와요.`); }
  // who may refund: the emails in ADMIN_EMAILS (an account with no email never is)
  const admins = String(env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const isAdmin = (me) => !!(me && me.user.email && admins.includes(String(me.user.email).toLowerCase()));
  // legal/: the pages and the footer. Blanks stay visible until you fill them.
  const legal0 = loadLegal(dir);
  if (legal0 && legal0.blanks) notes.push(`법적 페이지(legal/)에 빈칸이 ${legal0.blanks}개 남아 있어서 빈칸이 보이는 채로 나와요.\nlegal/business.json 과 legal/*.md 의 빈칸을 직접 채워 주세요. 법률 자문이 아니니 필요하면 전문가에게 확인해 주세요.`);

  const page = (title, body, me, {lang = 'ko'} = {}) => `<!doctype html><html lang="${lang === 'en' ? 'en' : 'ko'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(appName)}</title><link rel="stylesheet" href="/style.css"></head><body>
<header><a class="logo" href="/">${esc(appName)}</a><nav><a href="/pricing">가격</a>${me ? `${isAdmin(me) ? '<a href="/admin">관리</a>' : ''}<a href="/dashboard">내 계정</a><form method="post" action="/logout"><input type="hidden" name="csrf" value="${esc(me.session.csrf)}"><button class="link">로그아웃</button></form>` : '<a href="/login">로그인</a><a class="btn" href="/signup">시작하기</a>'}</nav></header>
<main>${body}</main><footer>${legalFooter(loadLegal(dir), lang)}<p>${providers.map((p) => esc(provider(p).label)).join(' · ')} · 테스트 모드</p></footer></body></html>`;

  const send = (res, code, body, headers = {}) => {
    res.writeHead(code, {'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' https://js.tosspayments.com; frame-src https://*.tosspayments.com; connect-src 'self' https://*.tosspayments.com; img-src 'self' data:; style-src 'self'", ...headers});
    res.end(body);
  };
  const redirect = (res, to, headers = {}) => { res.writeHead(303, {Location: to, ...headers}); res.end(); };
  const readBytes = (req, limit = 65536) => new Promise((ok, bad) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { bad(Object.assign(new Error('파일이 너무 커요'), {code: 413})); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks))); req.on('error', bad);
  });
  const readBody = async (req, limit) => (await readBytes(req, limit)).toString('utf8');
  const formOf = (raw) => Object.fromEntries(new URLSearchParams(raw));
  const sameOrigin = (req) => { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };

  // one change at a time per order (this process). Several server instances need a DB transaction instead.
  const locks = new Map();
  const oauthBusy = new Set(); // a login callback being handled now (the same state twice at once is refused)
  async function withOrder(id, fn) {
    const prev = locks.get(id) || Promise.resolve();
    let release; const mine = new Promise((ok) => (release = ok));
    locks.set(id, prev.then(() => mine));
    await prev;
    try { const o = await store.get('orders', id); return o ? await fn(o) : null; }
    finally { release(); if (locks.get(id) === mine || locks.size > 1000) locks.delete(id); }
  }
  // paid is final: nothing moves an order out of paid
  async function markPaid(orderId, got, how) {
    return withOrder(orderId, async (order) => {
      if (order.status === 'paid' || order.paidAt) return order; // also after a refund: a late event never makes it paid again
      if (got.livemode) { order.status = 'refused_live'; log(`[pay] ${order.id} refused: live-mode event in a test-mode service`); }
      else if (!amountMatches(order, got)) { order.status = 'amount_mismatch'; log(`[pay] ${order.id} amount mismatch (${how})`); }
      else { order.status = 'paid'; order.paidAt = new Date().toISOString(); order.paidBy = how; if (got.paymentRef) order.paymentRef = String(got.paymentRef); }
      await store.put('orders', order.id, order);
      return order;
    });
  }

  const seen = new Set();
  async function webhook(pid, raw, headers) {
    // Toss and PayPal look the payment up with the provider's API; if that call fails we answer 500 so the provider retries
    const got = await provider(pid).parseWebhook(raw, headers, {env, fetch: f});
    if (!got.ok) return [400, 'bad signature'];
    if (got.ignore) return [200, 'ignored'];
    if (!got.eventId) return [400, 'no event id'];
    const key = `${pid}_${got.eventId}`;
    if (seen.has(key) || await store.get('events', key)) return [200, 'duplicate'];
    seen.add(key);
    try {
      const order = got.orderId && await store.get('orders', got.orderId);
      if (order && order.provider === pid && (!got.ref || !order.providerRef || got.ref === order.providerRef) && got.status === 'paid') await markPaid(order.id, got, 'webhook');
      // the event is stored only after it was handled, so a crash before this point lets the provider's retry through
      await store.put('events', key, {provider: pid, at: new Date().toISOString(), order: got.orderId || null, matched: !!order});
      return [200, order ? 'ok' : 'unknown order'];
    } finally { seen.delete(key); }
  }

  // an admin refund: never more than what was paid minus what is already refunded (in minor units). If the provider
  // says no, the order stays as it was and the admin sees why.
  async function adminRefund(orderId, form, me) {
    let out = {error: '주문을 찾을 수 없어요.', code: 404};
    await withOrder(orderId, async (o) => {
      if (!o.paidAt || !['paid', 'partially_refunded'].includes(o.status)) { out = {error: '결제 완료된 주문만 환불할 수 있어요.', code: 400}; return; }
      const paid = paidMinor(o), used = refundedMinor(o), left = paid - used;
      if (left <= 0) { out = {error: '이미 전액 환불했거나 환불 처리 중이에요.', code: 400}; return; }
      // blank = the rest; won in whole numbers, dollars with up to two decimals
      const typed = String(form.amount || '').replace(/,/g, '').trim();
      const ok = minor(1, o.currency) === 1 ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
      const amt = !typed ? left : ok.test(typed) ? minor(Number(typed), o.currency) : NaN;
      if (!Number.isInteger(amt) || amt <= 0 || amt > left) { out = {error: `환불할 수 있는 금액은 ${money(major(left, o.currency), o.currency)}까지예요.`, code: 400}; return; }
      const reason = oneLine(form.reason || o.refund?.reason);
      // the same refund (n-th, same amount) always has the same key: a retry after a lost answer cannot refund twice
      const key = `${o.id}_rf${(o.refunds || []).length + 1}_${amt}`;
      let r;
      try { r = await refundOrder(o, {amount: major(amt, o.currency), amountMinor: amt, full: used === 0 && amt === paid, reason, key}, {env, fetch: f}); }
      catch (e) { log('[refund]', o.id, e.message); out = {error: `환불이 되지 않았어요. 주문은 그대로예요. (${oneLine(e.message, 200)})`, code: 502}; return; }
      const at = new Date().toISOString();
      o.refunds = [...(o.refunds || []), {id: newId('rf_'), amount: major(amt, o.currency), amountMinor: amt, status: r.status, ref: r.ref || null, note: r.note || null, reason, by: me.user.id, at}];
      const done = refundedMinor(o, ['refunded']);
      if (done >= paid) o.status = 'refunded'; else if (done > 0) o.status = 'partially_refunded';
      o.refund = {...(o.refund || {}), status: r.status === 'refunded' ? 'done' : r.status, at};
      if (r.status === 'refunded') delete o.refundState; else o.refundState = r.status;
      await store.put('orders', o.id, o);
      log(`[refund] ${o.id} ${r.status} ${amt} (${o.provider})`);
      out = {ok: true};
    });
    return out;
  }
  async function adminPage(me, err) {
    const open = (await Promise.all(['requested', 'pending', 'manual'].map((st) => store.find('orders', 'refundState', st)))).flat();
    const recent = (await store.list('orders', 50)).filter((o) => !open.some((x) => x.id === o.id));
    const byDate = (a, b) => String(b.created).localeCompare(String(a.created));
    const users = new Map();
    const who = async (id) => { if (!users.has(id)) { const u = await store.get('users', id); users.set(id, u ? (u.email || `${u.via ? loginProvider(u.via).name + ' 로그인' : '이메일 없음'}`) : '(없음)'); } return users.get(id); };
    const row = async (o) => {
      const left = paidMinor(o) - refundedMinor(o);
      const can = o.paidAt && ['paid', 'partially_refunded'].includes(o.status) && left > 0;
      const form = can ? `<form class="inline" method="post" action="/admin/orders/${esc(o.id)}/refund"><input type="hidden" name="csrf" value="${esc(me.session.csrf)}"><input name="amount" inputmode="decimal" size="8" placeholder="${esc(money(major(left, o.currency), o.currency))}" aria-label="환불 금액 (비우면 남은 전액)"><input name="reason" maxlength="300" value="${esc(o.refund?.reason || '')}" placeholder="사유" aria-label="사유"><button class="btn small">환불</button></form>` : '';
      const done = refundedMinor(o, ['refunded']);
      const notes = (o.refunds || []).filter((r) => r.note).map((r) => esc(r.note)).join('<br>');
      return `<tr><td>${esc(o.id)}</td><td>${esc(await who(o.user))}</td><td>${esc(o.planName)}</td><td>${esc(money(o.amount, o.currency))}</td><td>${esc(provider(o.provider).short)}</td><td class="st-${esc(o.refundState || o.status)}">${esc(stateOf(o))}</td><td>${done ? esc(money(major(done, o.currency), o.currency)) : ''}</td><td>${esc(o.refund?.reason || '')}${notes ? `<br><span class="note">${notes}</span>` : ''}</td><td>${form}</td></tr>`;
    };
    const head = '<tr><th>주문</th><th>구매자</th><th>상품</th><th>금액</th><th>결제</th><th>상태</th><th>환불됨</th><th>요청 사유</th><th>환불</th></tr>';
    const table = async (list) => `<table class="admin">${head}${(await Promise.all(list.sort(byDate).map(row))).join('')}</table>`;
    return page('관리', `<h1>관리</h1>${err ? `<p class="err">${esc(err)}</p>` : ''}<p class="note">테스트 모드예요. 환불은 각 결제사의 테스트 환경으로만 가요. 금액을 비우면 남은 전액을 환불해요.</p>
<h2>환불 요청</h2>${open.length ? await table(open) : '<p class="note">지금 들어온 환불 요청이 없어요.</p>'}<h2>최근 주문</h2>${recent.length ? await table(recent) : '<p class="note">아직 주문이 없어요.</p>'}`, me);
  }

  const static_ = (res, file, type) => { const p = path.join(dir, 'public', file); if (!fs.existsSync(p)) return send(res, 404, 'not found'); res.writeHead(200, {'Content-Type': type, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff'}); fs.createReadStream(p).pipe(res); };

  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end('bad request'); }
    const p = url.pathname;
    // links we hand to payment providers come from PUBLIC_URL, or this computer's own address, never from the request
    const baseUrl = env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/$/, '') : `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${server.address().port}`;
    try {
      if (req.method === 'POST' && p.startsWith('/webhooks/')) {
        const pid = p.split('/')[2];
        if (!providers.includes(pid)) return send(res, 404, 'not found');
        const raw = await readBody(req);
        const [code, msg] = await webhook(pid, raw, req.headers);
        res.writeHead(code, {'Content-Type': 'text/plain'}); return res.end(msg);
      }
      if (req.method === 'POST' && !sameOrigin(req)) return send(res, 403, 'cross-site request refused');
      const me = await auth.current(req);
      const needCsrf = (form) => { if (!me || form.csrf !== me.session.csrf) throw Object.assign(new Error('다시 시도해 주세요 (보안 토큰)'), {code: 403}); };

      if (p === '/style.css') return static_(res, 'style.css', 'text/css; charset=utf-8');
      if (p === '/toss.js') return static_(res, 'toss.js', 'text/javascript; charset=utf-8');
      if (p === '/portone.js') return static_(res, 'portone.js', 'text/javascript; charset=utf-8');
      if (p === '/health') { res.writeHead(200, {'Content-Type': 'application/json'}); return res.end(JSON.stringify({ok: true, db: store.kind, payments: providers})); }

      if (p === '/' && req.method === 'GET') return send(res, 200, page('홈', `<section class="hero"><h1>${esc(env.HEADLINE || '여기에 서비스 한 줄 소개')}</h1><p>${esc(env.SUBLINE || '무엇을 해 주는지, 누구를 위한 건지 한 문장으로.')}</p><a class="btn big" href="/pricing">가격 보기</a></section>`, me));

      if (p === '/pricing' && req.method === 'GET') {
        const main = currencyFor(providers[0], env);
        const cards = PLANS.map((pl) => `<div class="card"><h2>${esc(pl.name)}</h2><p class="note">${esc(pl.blurb)}</p><p class="price">${esc(money(pl.price[main] ?? Object.values(pl.price)[0], pl.price[main] !== undefined ? main : Object.keys(pl.price)[0]))}</p>${providers.map((pid) => { const cur = currencyFor(pid, env); const price = pl.price[cur]; if (price === undefined) return ''; return me
          ? `<form method="post" action="/checkout"><input type="hidden" name="csrf" value="${esc(me.session.csrf)}"><input type="hidden" name="plan" value="${esc(pl.id)}"><input type="hidden" name="provider" value="${esc(pid)}"><button class="btn">${esc(pid === 'mock' ? '테스트' : provider(pid).short)} 결제 · ${esc(money(price, cur))}</button></form>`
          : `<a class="btn ghost" href="/login?next=/pricing">로그인 후 결제 · ${esc(money(price, cur))}</a>`; }).join('')}</div>`).join('');
        const later = waiting.length ? `<p class="note wait">${waiting.map((w) => esc(provider(w.id).short)).join(', ')} 결제는 테스트 키를 넣으면 여기에 나와요.</p>` : '';
        return send(res, 200, page('가격', `<h1>가격</h1><p class="note">지금은 테스트 모드예요. 실제 돈은 나가지 않아요.</p><div class="cards">${cards}</div>${later}`, me));
      }

      if ((p === '/signup' || p === '/login') && req.method === 'GET') {
        const isUp = p === '/signup';
        const pre = crypto.randomBytes(16).toString('hex');
        const nextQ = safeNext(url.searchParams.get('next')) ? `?next=${encodeURIComponent(url.searchParams.get('next'))}` : '';
        return send(res, 200, page(isUp ? '가입' : '로그인', `<form class="box" method="post" action="${esc(p + nextQ)}"><input type="hidden" name="pre" value="${pre}"><h1>${isUp ? '가입하기' : '로그인'}</h1><label>이메일<input name="email" type="email" required autocomplete="email"></label><label>비밀번호<input name="password" type="password" required minlength="${isUp ? 10 : 1}" autocomplete="${isUp ? 'new-password' : 'current-password'}"></label>${url.searchParams.get('e') ? `<p class="err">${esc(url.searchParams.get('e'))}</p>` : ''}<button class="btn">${isUp ? '가입' : '로그인'}</button><p class="note">${isUp ? '이미 계정이 있으면 <a href="/login">로그인</a>' : '처음이면 <a href="/signup">가입</a>'}</p>${logins.length ? `<div class="social"><p class="note">또는</p>${logins.map((id) => `<a class="btn social ${id}" href="/auth/${id}/start${nextQ}">${esc(loginProvider(id).button)}</a>`).join('')}</div>` : ''}</form>`, me), {'Set-Cookie': `pre=${pre}; Path=/; HttpOnly; SameSite=Strict; Max-Age=3600${secure ? '; Secure' : ''}`});
      }
      if ((p === '/signup' || p === '/login') && req.method === 'POST') {
        const form = formOf(await readBody(req));
        const next = safeNext(url.searchParams.get('next')) ? url.searchParams.get('next') : '/dashboard';
        if (!form.pre || form.pre !== cookies(req).pre) return redirect(res, `${p}?e=${encodeURIComponent('페이지를 새로 고친 뒤 다시 해 주세요')}`);
        try {
          if (p === '/signup') await auth.signUp(form.email, form.password);
          const s = await auth.logIn(form.email, form.password, req.socket.remoteAddress);
          return redirect(res, next, {'Set-Cookie': s.cookie});
        } catch (e) { return redirect(res, `${p}?e=${encodeURIComponent(e.message)}`); }
      }
      if (p === '/logout' && req.method === 'POST') { needCsrf(formOf(await readBody(req))); return redirect(res, '/', {'Set-Cookie': await auth.logOut(req)}); }

      // social login: /auth/<kakao|naver|google>/start sends the person to the provider, which sends them back to .../callback
      const authMatch = /^\/auth\/([a-z]+)\/(start|callback)$/.exec(p);
      if (authMatch && req.method === 'GET') {
        const [, lid, step] = authMatch;
        if (!logins.includes(lid)) return send(res, 404, page('없음', '<h1>페이지가 없어요</h1><p><a href="/">처음으로</a></p>', me));
        const lp = loginProvider(lid);
        const redirectUri = redirectUris(env, baseUrl, [lid])[lid];
        const stateCookie = (v, age) => `oa_state=${v}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
        const fail = (code, title, msg) => send(res, code, page('로그인', `<div class="box"><h1>${esc(title)}</h1><p>${esc(msg)}</p><p><a href="${me ? '/dashboard' : '/login'}">${me ? '내 계정으로' : '로그인으로'} 돌아가기</a></p></div>`, me), {'Set-Cookie': stateCookie('', 0)});
        if (step === 'start') {
          // link=1: connect this provider to the account that is signed in now (from 내 계정)
          const link = url.searchParams.get('link') === '1';
          if (link && !me) return redirect(res, '/login?next=/dashboard');
          const nx = url.searchParams.get('next');
          const s = startLogin(lid, {env, redirectUri});
          // kept on the server for 10 minutes, found by the state's hash, used once
          await store.put('sessions', `oauth_${sha(s.state)}`, {oauth: lid, verifier: s.verifier, next: !link && safeNext(nx) ? nx : '/dashboard', link: link ? me.sid : null, created: new Date().toISOString(), expires: Date.now() + 600000});
          return redirect(res, s.url, {'Set-Cookie': stateCookie(s.state, 600)});
        }
        // the state must be the one this browser started with (cookie), and it works once
        const q = url.searchParams.get('state');
        if (!sameState(q, cookies(req).oa_state)) return fail(400, '로그인을 다시 시작해 주세요', '확인 값이 맞지 않아요. 로그인 버튼을 다시 눌러 주세요.');
        const sid = `oauth_${sha(q)}`;
        if (oauthBusy.has(sid)) return fail(400, '로그인을 다시 시작해 주세요', '이미 처리 중인 로그인이에요. 로그인 버튼을 다시 눌러 주세요.');
        oauthBusy.add(sid);
        try {
          const rec = await store.get('sessions', sid);
          if (rec) await store.del('sessions', sid);
          if (!rec || rec.oauth !== lid || !(rec.expires > Date.now())) return fail(400, '로그인을 다시 시작해 주세요', '로그인 시간이 지났거나 이미 쓴 확인 값이에요. 로그인 버튼을 다시 눌러 주세요.');
          const err = url.searchParams.get('error');
          if (err) return fail(400, '로그인하지 않았어요', err === 'access_denied' ? `${lp.name} 로그인을 취소했어요.` : `${lp.name}에서 로그인을 마치지 못했어요 (${oneLine(err, 60)}).`);
          const code = url.searchParams.get('code');
          if (!code) return fail(400, '로그인을 다시 시작해 주세요', '로그인 결과가 오지 않았어요.');
          let prof;
          try { prof = await finishLogin(lid, {code, state: q, verifier: rec.verifier, redirectUri, env, fetch: f}); }
          catch (e) { log('[login]', lid, e.message); return fail(502, '로그인을 마치지 못했어요', `${lp.name} 쪽 확인이 되지 않았어요. 잠시 뒤 다시 해 주세요.`); }
          const key = `${lid}:${prof.subject}`;
          const ident = await store.get('identities', key);
          const now = new Date().toISOString();
          if (rec.link) {
            if (!me || me.sid !== rec.link) return fail(403, '다시 로그인해 주세요', '연결을 시작한 로그인과 지금 로그인이 달라요. 내 계정에서 다시 연결해 주세요.');
            if (ident && ident.user !== me.user.id) return fail(409, '이미 다른 계정에 연결돼 있어요', `이 ${lp.name} 계정은 다른 사용자에 연결돼 있어서 여기에 연결할 수 없어요.`);
            if (!ident) await store.put('identities', key, {provider: lid, subject: prof.subject, user: me.user.id, created: now});
            return redirect(res, '/dashboard', {'Set-Cookie': stateCookie('', 0)});
          }
          let user = ident && await store.get('users', ident.user);
          if (!user) {
            // a verified email that already has an account is never joined on its own: the owner signs in first and connects it
            if (prof.email && (await store.find('users', 'email', prof.email)).length) return fail(409, '이미 가입된 이메일이에요', `${prof.email} 로 가입된 계정이 있어요. 원래 쓰던 방법(이메일과 비밀번호, 또는 전에 연결한 로그인)으로 먼저 로그인한 다음, 내 계정에서 ${lp.name} 로그인을 연결해 주세요.`);
            user = {id: newId('u_'), email: prof.email, password: null, via: lid, created: now};
            await store.put('users', user.id, user);
            await store.put('identities', key, {provider: lid, subject: prof.subject, user: user.id, created: now});
          }
          if (me) await store.del('sessions', me.sid);
          const s = await auth.startSession(user);
          return redirect(res, safeNext(rec.next) ? rec.next : '/dashboard', {'Set-Cookie': [s.cookie, stateCookie('', 0)]});
        } finally { oauthBusy.delete(sid); }
      }

      // the legal pages from legal/*.md (?lang=en for the English ones)
      const legalSlug = {'/terms': 'terms', '/privacy': 'privacy', '/refund-policy': 'refund-policy'}[p];
      if (legalSlug && req.method === 'GET') {
        const lg = legalPage(loadLegal(dir), legalSlug, url.searchParams.get('lang') === 'en' ? 'en' : 'ko');
        if (!lg) return send(res, 404, page('없음', '<h1>페이지가 없어요</h1><p><a href="/">처음으로</a></p>', me));
        const other = lg.other ? `<p class="note"><a href="${p}${lg.other === 'en' ? '?lang=en' : ''}">${lg.other === 'en' ? 'English' : '한국어'}</a></p>` : '';
        return send(res, 200, page(lg.title, `<article class="legal">${other}${lg.html}</article>`, me, {lang: lg.lang}));
      }

      if (p === '/dashboard' && req.method === 'GET') {
        if (!me) return redirect(res, '/login?next=/dashboard');
        const orders = (await store.find('orders', 'user', me.user.id)).sort((a, b) => b.created.localeCompare(a.created));
        // a paid order can ask for a refund once; the admin decides on /admin
        const canAsk = (o) => o.paidAt && ['paid', 'partially_refunded'].includes(o.status) && !['requested', 'pending', 'manual'].includes(o.refundState) && paidMinor(o) - refundedMinor(o) > 0;
        const ask = (o) => (canAsk(o) ? `<form class="inline" method="post" action="/orders/${esc(o.id)}/refund-request"><input type="hidden" name="csrf" value="${esc(me.session.csrf)}"><input name="reason" maxlength="300" placeholder="사유 (선택)" aria-label="환불 사유"><button class="link">환불 요청</button></form>` : '');
        const rows = orders.map((o) => `<tr><td>${esc(o.planName)}</td><td>${esc(money(o.amount, o.currency))}</td><td>${esc(provider(o.provider).label)}</td><td class="st-${esc(o.refundState || o.status)}">${esc(stateOf(o))}</td><td>${esc(new Date(o.created).toLocaleString('sv-SE', {timeZone: env.TIME_ZONE || 'Asia/Seoul'}).slice(0, 16))}</td><td>${ask(o)}</td></tr>`).join('');
        // the logins this account can use, and the ones it can still connect
        const linked = new Set((await store.find('identities', 'user', me.user.id)).map((x) => x.provider));
        const connect = logins.length ? `<h2>로그인 연결</h2><ul class="logins">${logins.map((id) => `<li>${linked.has(id) ? `${esc(loginProvider(id).name)} 연결됨` : `<a href="/auth/${id}/start?link=1">${esc(loginProvider(id).name)} 연결하기</a>`}</li>`).join('')}</ul>` : '';
        const who = me.user.email || `${me.user.via ? loginProvider(me.user.via).name : '소셜'} 로그인 계정`;
        const mineFiles = (await store.find('files', 'user', me.user.id)).sort((a, b) => b.created.localeCompare(a.created));
        const frows = mineFiles.map((x) => `<tr><td><a href="/files/${esc(x.id)}">${esc(x.name)}</a></td><td>${esc(Math.max(1, Math.round(x.size / 1024)))} KB</td><td><form method="post" action="/files/${esc(x.id)}/delete"><input type="hidden" name="csrf" value="${esc(me.session.csrf)}"><button class="link">지우기</button></form></td></tr>`).join('');
        const upload = `<h2>파일</h2><p class="note">나만 볼 수 있어요. ${esc({local: '이 컴퓨터의 data/uploads', firebase: 'Cloud Storage (에뮬레이터)', supabase: 'Supabase Storage (비공개 버킷)', s3: 'S3 호환 저장소 (R2 / S3)'}[files.kind])}에 저장돼요. PNG, JPG, WebP, PDF, TXT, 5MB까지.</p>
<form class="upload" method="post" action="/files" enctype="multipart/form-data"><input type="hidden" name="csrf" value="${esc(me.session.csrf)}"><input type="file" name="file" required accept="${Object.keys(ALLOWED).join(',')}"><button class="btn">올리기</button></form>${mineFiles.length ? `<table><tr><th>이름</th><th>크기</th><th></th></tr>${frows}</table>` : ''}`;
        return send(res, 200, page('내 계정', `<h1>내 계정</h1><p>${esc(who)}</p><h2>주문</h2>${orders.length ? `<table><tr><th>상품</th><th>금액</th><th>결제</th><th>상태</th><th>시간</th><th></th></tr>${rows}</table>` : '<p class="note">아직 주문이 없어요. <a href="/pricing">가격 보기</a></p>'}${upload}${connect}`, me));
      }

      if (p === '/checkout' && req.method === 'POST') {
        const form = formOf(await readBody(req));
        if (!me) return redirect(res, '/login?next=/pricing');
        needCsrf(form);
        if (!providers.includes(form.provider)) return send(res, 400, page('오류', '<p>지원하지 않는 결제 방식이에요.</p>', me));
        const {plan, amount, currency} = priceOf(form.plan, currencyFor(form.provider, env));
        const order = {id: newId('ord_'), user: me.user.id, plan: plan.id, planName: plan.name, amount, currency, amountMinor: minor(amount, currency), provider: form.provider, status: 'pending', created: new Date().toISOString()};
        await store.put('orders', order.id, order);
        const c = await provider(form.provider).createCheckout(order, {env, baseUrl, fetch: f});
        await withOrder(order.id, async (o) => { o.providerRef = c.ref; await store.put('orders', o.id, o); });
        if (!c.url) throw new Error('결제 페이지 주소를 받지 못했어요');
        return redirect(res, c.url);
      }

      // files: only the owner reads, the type is checked by its first bytes, and it always downloads (never opens as a page)
      if (p === '/files' && req.method === 'POST') {
        if (!me) return redirect(res, '/login?next=/dashboard');
        const {fields, files: up} = parseMultipart(await readBytes(req, MAX_BYTES + 65536), req.headers['content-type']);
        needCsrf(fields);
        const file = up[0];
        if (!file || !file.bytes.length) return send(res, 400, page('파일', '<p>파일을 골라 주세요.</p><p><a href="/dashboard">돌아가기</a></p>', me));
        if (file.bytes.length > MAX_BYTES) throw Object.assign(new Error('파일이 너무 커요'), {code: 413});
        const type = sniff(file.bytes);
        if (!type || !ALLOWED[type]) return send(res, 415, page('파일', '<p>PNG, JPG, WebP, PDF, TXT만 올릴 수 있어요.</p><p><a href="/dashboard">돌아가기</a></p>', me));
        const id = newId('f_');
        const key = `uploads/${me.user.id}/${id}${ALLOWED[type]}`;
        await files.put(key, file.bytes, type);
        const name = String(file.filename || 'file').replace(/[\\/\r\n"]/g, '_').slice(0, 120) || 'file';
        await store.put('files', id, {id, user: me.user.id, name, type, size: file.bytes.length, key, created: new Date().toISOString()});
        return redirect(res, '/dashboard');
      }
      const fileMatch = /^\/files\/(f_[\w-]+)(\/delete)?$/.exec(p);
      if (fileMatch) {
        const rec = me && await store.get('files', fileMatch[1]);
        if (!rec || rec.user !== me.user.id) return send(res, 404, page('없음', '<p>파일을 찾을 수 없어요.</p>', me));
        if (fileMatch[2] && req.method === 'POST') { needCsrf(formOf(await readBody(req))); await files.del(rec.key); await store.del('files', rec.id); return redirect(res, '/dashboard'); }
        if (req.method !== 'GET') return send(res, 405, 'method not allowed');
        const got = await files.get(rec.key);
        if (!got) return send(res, 404, page('없음', '<p>파일을 찾을 수 없어요.</p>', me));
        res.writeHead(200, {'Content-Type': ALLOWED[rec.type] ? rec.type : 'application/octet-stream', 'Content-Disposition': `attachment; filename="${rec.name.replace(/[^\w.-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(rec.name)}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox"});
        return res.end(got.bytes);
      }

      const mine = async (id) => { const o = id && await store.get('orders', id); return o && me && o.user === me.user.id ? o : null; };

      // the buyer asks for a refund from 내 계정; nothing moves until an admin refunds on /admin
      const askMatch = /^\/orders\/(ord_[\w-]+)\/refund-request$/.exec(p);
      if (askMatch && req.method === 'POST') {
        const form = formOf(await readBody(req));
        if (!me) return redirect(res, '/login?next=/dashboard');
        needCsrf(form);
        const own = await mine(askMatch[1]);
        if (!own) return send(res, 404, page('없음', '<p>주문을 찾을 수 없어요.</p>', me));
        await withOrder(own.id, async (o) => {
          if (!o.paidAt || !['paid', 'partially_refunded'].includes(o.status) || ['requested', 'pending', 'manual'].includes(o.refundState)) return;
          o.refund = {status: 'requested', reason: oneLine(form.reason), at: new Date().toISOString()};
          o.refundState = 'requested';
          await store.put('orders', o.id, o);
        });
        return redirect(res, '/dashboard');
      }

      // /admin: only for ADMIN_EMAILS. Everyone else gets the same "no such page" as for any unknown address.
      if (p === '/admin' || p.startsWith('/admin/')) {
        if (!isAdmin(me)) return send(res, 404, page('없음', '<h1>페이지가 없어요</h1><p><a href="/">처음으로</a></p>', me));
        const rf = /^\/admin\/orders\/(ord_[\w-]+)\/refund$/.exec(p);
        if (rf && req.method === 'POST') {
          const form = formOf(await readBody(req));
          needCsrf(form);
          const r = await adminRefund(rf[1], form, me);
          if (r.error) return send(res, r.code, await adminPage(me, r.error));
          return redirect(res, '/admin');
        }
        if (p === '/admin' && req.method === 'GET') return send(res, 200, await adminPage(me));
        return send(res, 404, page('없음', '<h1>페이지가 없어요</h1><p><a href="/">처음으로</a></p>', me));
      }

      if (p.startsWith('/mock-pay/') && providers.includes('mock')) {
        const order = await mine(p.split('/')[2]);
        if (!order || order.provider !== 'mock') return send(res, 404, page('없음', '<p>주문을 찾을 수 없어요.</p>', me));
        if (req.method === 'GET') return send(res, 200, page('테스트 결제', `<form class="box" method="post"><h1>테스트 결제</h1><p>${esc(order.planName)} · ${esc(money(order.amount, order.currency))}</p><p class="note">이 컴퓨터 안에서만 도는 연습 결제예요. 실제 돈은 안 나가요. 토스나 Stripe 를 붙이면 그 회사의 테스트 결제창이 이 자리에 떠요.</p><input type="hidden" name="csrf" value="${esc(me.session.csrf)}"><button class="btn" name="do" value="pay">결제하기 (테스트)</button> <button class="btn ghost" name="do" value="cancel">취소</button></form>`, me));
        const form = formOf(await readBody(req)); needCsrf(form);
        if (form.do !== 'pay') { await withOrder(order.id, async (o) => { if (o.status === 'pending') { o.status = 'canceled'; await store.put('orders', o.id, o); } }); return redirect(res, '/dashboard'); }
        // the "provider" sends its signed webhook; we take the same path a real one takes
        const event = JSON.stringify({id: newId('evt_'), order_id: order.id, status: 'paid', amount: order.amount, currency: order.currency});
        await webhook('mock', event, {'x-mock-signature': signMock(event, env.MOCK_WEBHOOK_SECRET)});
        return redirect(res, '/dashboard');
      }

      if (p.startsWith('/pay/toss/') && providers.includes('toss') && req.method === 'GET') {
        const order = await mine(p.split('/')[3]);
        if (!order || order.provider !== 'toss' || order.status !== 'pending') return send(res, 404, page('없음', '<p>주문을 찾을 수 없어요.</p>', me));
        return send(res, 200, page('결제', `<div class="box"><h1>${esc(order.planName)}</h1><p>${esc(money(order.amount, order.currency))}</p><div id="toss" data-client-key="${esc(env.TOSS_CLIENT_KEY)}" data-order="${esc(order.id)}" data-amount="${esc(order.amount)}" data-name="${esc(order.planName)}" data-customer="${esc('cust_' + crypto.createHash('sha256').update(me.user.id).digest('hex').slice(0, 32))}" data-success="${esc(baseUrl)}/pay/return/toss?order=${esc(order.id)}" data-fail="${esc(baseUrl)}/pricing"></div><div id="payment-method"></div><div id="agreement"></div><button class="btn" id="pay">결제하기 (테스트)</button></div><script src="https://js.tosspayments.com/v2/standard"></script><script src="/toss.js"></script>`, me));
      }

      // PortOne's window comes from the payment company the channel uses (its scripts and frames are on their own hosts),
      // so only this page allows https scripts and frames. Nothing on it comes from the buyer except escaped order fields.
      if (p.startsWith('/pay/portone/') && providers.includes('portone') && req.method === 'GET') {
        const order = await mine(p.split('/')[3]);
        if (!order || order.provider !== 'portone' || order.status !== 'pending') return send(res, 404, page('없음', '<p>주문을 찾을 수 없어요.</p>', me));
        const back = `${baseUrl}/pay/return/portone?order=${order.id}`;
        return send(res, 200, page('결제', `<div class="box"><h1>${esc(order.planName)}</h1><p>${esc(money(order.amount, order.currency))}</p><div id="portone" data-store="${esc(env.PORTONE_STORE_ID)}" data-channel="${esc(env.PORTONE_CHANNEL_KEY)}" data-payment="${esc(order.id)}" data-name="${esc(order.planName)}" data-amount="${esc(order.amount)}" data-redirect="${esc(back)}"></div><p class="note" id="portone-error" hidden></p><button class="btn" id="pay">결제하기 (테스트 채널)</button></div><script src="https://cdn.portone.io/v2/browser-sdk.js"></script><script src="/portone.js"></script>`, me),
          {'Content-Security-Policy': "default-src 'self'; script-src 'self' https://cdn.portone.io https:; frame-src https:; connect-src 'self' https:; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'"});
      }

      if (p.startsWith('/pay/return/') && req.method === 'GET') {
        const pid = p.split('/')[3];
        if (!providers.includes(pid)) return send(res, 404, 'not found');
        const order = await mine(url.searchParams.get('order'));
        if (!order || order.provider !== pid) return redirect(res, '/dashboard');
        if (order.status === 'pending') {
          // a return link alone never fails an order; it can only confirm one, through the provider's own API
          const r = await provider(pid).handleReturn(Object.fromEntries(url.searchParams), order, {env, fetch: f});
          if (r.status === 'paid') await markPaid(order.id, r, 'return');
        }
        return redirect(res, '/dashboard');
      }

      return send(res, 404, page('없음', '<h1>페이지가 없어요</h1><p><a href="/">처음으로</a></p>', me));
    } catch (e) {
      log('[error]', req.method, p, e.message);
      const code = [403, 413].includes(e.code) ? e.code : 500;
      return send(res, code, page('오류', `<h1>잠깐 문제가 생겼어요</h1><p>${esc(code === 500 ? '다시 시도해 주세요.' : e.message)}</p>`, null));
    }
  });
  await new Promise((ok) => server.listen(port, host, ok));
  const addr = server.address();
  return {server, store, files, providers, waiting, notes, url: `http://${host}:${addr.port}`, close: () => new Promise((ok) => server.close(ok)), webhook};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tty = (!!process.stdout.isTTY || !!process.env.FORCE_COLOR) && !process.env.NO_COLOR;
  const c = (code, t) => (tty ? `\x1b[${code}m${t}\x1b[0m` : t);
  const gold = (t) => c('38;2;214;137;42', t), dim = (t) => c('2', t), white = (t) => c('1;38;2;245;242;235', t);
  try {
    const s = await startServer();
    const fk = {local: 'data/uploads', firebase: 'Cloud Storage 에뮬레이터', supabase: 'Supabase Storage', s3: 'S3 호환 (R2 / S3)'}[s.files.kind];
    const db = {json: '파일 하나 (data/db.json)', sqlite: 'SQLite (data/db.sqlite)', firestore: 'Firestore 에뮬레이터', supabase: 'Supabase'}[s.store.kind] || s.store.kind;
    console.log('');
    console.log(`  ${gold('●')} ${white('열렸어요')}   ${gold(s.url)}`);
    console.log(dim(`    DB ${db} · 파일 ${fk} · 결제 ${s.providers.map((p) => (p === 'mock' ? 'mock (테스트)' : provider(p).short)).join(', ')} · 실제 돈은 안 나가요`));
    for (const n of s.notes) { const [head, ...rest] = n.split('\n'); console.log(`  ${gold('!')} ${head}`); for (const r of rest) console.log(dim(`    ${r}`)); }
    console.log(dim('    끄려면 Ctrl+C'));
    console.log('');
  } catch (e) { console.error('시작 못 함: ' + e.message); process.exit(1); }
}
