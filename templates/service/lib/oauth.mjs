// Social login with Kakao, Naver and Google: the OAuth 2.0 code flow on Node's own crypto and fetch.
// A provider is on when both of its keys are in .env (LOGINS=kakao,naver,google keeps only those). A missing key never stops
// the server: that button is just not shown. The address the provider sends the person back to comes from PUBLIC_URL
// (or this computer's own address), never from the request.
// The token request sends client_id and client_secret in the form body (client_secret_post). Google also gets PKCE (S256).
import crypto from 'node:crypto';

export const LOGIN_PROVIDERS = {
  kakao: {
    name: '카카오', label: 'Kakao', button: '카카오로 계속하기', needs: ['KAKAO_CLIENT_ID', 'KAKAO_CLIENT_SECRET'], // the REST API key is the client id
    authorize: 'https://kauth.kakao.com/oauth/authorize', token: 'https://kauth.kakao.com/oauth/token', me: 'https://kapi.kakao.com/v2/user/me',
    // the email counts only when Kakao says it is both verified and still valid
    profile: (j) => { const a = j.kakao_account || {}; return {subject: j.id, email: a.email || null, verified: a.is_email_verified === true && a.is_email_valid === true}; },
  },
  naver: {
    name: '네이버', label: 'Naver', button: '네이버로 계속하기', needs: ['NAVER_CLIENT_ID', 'NAVER_CLIENT_SECRET'],
    authorize: 'https://nid.naver.com/oauth2.0/authorize', token: 'https://nid.naver.com/oauth2.0/token', me: 'https://openapi.naver.com/v1/nid/me', sendState: true,
    // Naver does not say whether the email was checked, so it is never used to find or make an account
    profile: (j) => { if (j.resultcode && j.resultcode !== '00') throw new Error(`Naver profile: ${j.message || j.resultcode}`); const r = j.response || {}; return {subject: r.id, email: r.email || null, verified: false}; },
  },
  google: {
    name: 'Google', label: 'Google', button: 'Google로 계속하기', needs: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', me: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile', pkce: true,
    profile: (j) => ({subject: j.sub, email: j.email || null, verified: j.email_verified === true || j.email_verified === 'true'}),
  },
};
export const LOGIN_IDS = Object.keys(LOGIN_PROVIDERS);

export function loginProvider(id) {
  const p = LOGIN_PROVIDERS[id];
  if (!p) throw new Error(`unknown login "${id}". Use ${LOGIN_IDS.join(', ')}`);
  return p;
}
export const missingLoginEnv = (id, env) => loginProvider(id).needs.filter((k) => !env[k]);
// LOGINS limits the list; without it every provider with both keys is on
export const wantedLogins = (env) => (env.LOGINS ? String(env.LOGINS).split(',').map((s) => s.trim().toLowerCase()).filter((s) => LOGIN_PROVIDERS[s]) : LOGIN_IDS);
export const enabledLogins = (env) => wantedLogins(env).filter((id) => !missingLoginEnv(id, env).length);

// the callback addresses to register in each provider's console: PUBLIC_URL wins over the local address
export function redirectUris(env = {}, baseUrl = 'http://127.0.0.1:3000', ids = LOGIN_IDS) {
  const base = String(env.PUBLIC_URL || baseUrl).replace(/\/+$/, '');
  return Object.fromEntries(ids.map((id) => [id, `${base}/auth/${id}/callback`]));
}

const b64 = (buf) => buf.toString('base64url');
// where to send the person: a fresh state (and a PKCE verifier for Google). The caller keeps both on its side.
export function startLogin(id, {env, redirectUri}) {
  const p = loginProvider(id);
  const state = b64(crypto.randomBytes(24));
  const q = new URLSearchParams({response_type: 'code', client_id: env[p.needs[0]], redirect_uri: redirectUri, state});
  if (p.scope) q.set('scope', p.scope);
  let verifier = null;
  if (p.pkce) { verifier = b64(crypto.randomBytes(48)); q.set('code_challenge', b64(crypto.createHash('sha256').update(verifier).digest())); q.set('code_challenge_method', 'S256'); }
  return {url: `${p.authorize}?${q}`, state, verifier};
}

// the same length either way, so the comparison takes the same time whatever the input
export function sameState(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const h = (s) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

async function call(f, url, init, what) {
  const r = await f(url, init);
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = {}; }
  if (!r.ok) throw new Error(`${what}: HTTP ${r.status} ${body.error_description || body.error || ''}`.trim());
  return body;
}

// the code from the callback: trade it for a token on the server, then read who this is.
// Returns {subject, email, verified}; email counts only when verified is true.
export async function finishLogin(id, {code, state, verifier, redirectUri, env, fetch: f = globalThis.fetch}) {
  const p = loginProvider(id);
  const form = new URLSearchParams({grant_type: 'authorization_code', client_id: env[p.needs[0]], client_secret: env[p.needs[1]], code, redirect_uri: redirectUri});
  if (p.sendState) form.set('state', state);
  if (p.pkce) form.set('code_verifier', verifier || '');
  const t = await call(f, p.token, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8', Accept: 'application/json'}, body: form.toString()}, `${p.label} token`);
  // Naver answers 200 with an error inside
  if (!t.access_token) throw new Error(`${p.label} token: ${t.error_description || t.error || 'no access token'}`);
  const me = await call(f, p.me, {headers: {Authorization: `Bearer ${t.access_token}`, Accept: 'application/json'}}, `${p.label} profile`);
  const prof = p.profile(me);
  if (prof.subject === undefined || prof.subject === null || prof.subject === '') throw new Error(`${p.label} profile: no user id`);
  const email = prof.verified && prof.email ? String(prof.email).trim().toLowerCase() : null;
  return {subject: String(prof.subject), email, verified: !!email};
}
