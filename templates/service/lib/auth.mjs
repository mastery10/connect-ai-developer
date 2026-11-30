// Accounts and sessions on Node's own crypto: scrypt password hashes, random session tokens (stored hashed),
// HttpOnly + SameSite=Lax cookies, a CSRF token per session, and a simple limit on login attempts.
// For a Next.js app use Better Auth instead (see the skill reference); the rules are the same.
import crypto from 'node:crypto';

const N = 16384, KEYLEN = 64;
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, KEYLEN, {N});
  return `scrypt$${N}$${salt.toString('base64')}$${h.toString('base64')}`;
}
export function checkPassword(pw, stored) {
  const [alg, n, salt, hash] = String(stored || '').split('$');
  if (alg !== 'scrypt') return false;
  const h = crypto.scryptSync(String(pw), Buffer.from(salt, 'base64'), KEYLEN, {N: +n});
  const want = Buffer.from(hash, 'base64');
  return want.length === h.length && crypto.timingSafeEqual(h, want);
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const newId = (p = '') => p + crypto.randomBytes(12).toString('base64url');

export function cookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
export function sessionCookie(token, {secure = false, maxAge = 60 * 60 * 24 * 14} = {}) {
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export function makeAuth(store, {secure = false} = {}) {
  const tries = new Map(); // ip -> {n, until}
  // a new session for someone already proven (a password, or a social login). An account made by a social
  // login has no password: checkPassword is false for it, so it signs in only through that login.
  async function startSession(user) {
    const token = crypto.randomBytes(32).toString('base64url');
    await store.put('sessions', sha(token), {user: user.id, csrf: crypto.randomBytes(16).toString('hex'), created: new Date().toISOString(), expires: Date.now() + 14 * 86400000});
    return {user, token, cookie: sessionCookie(token, {secure})};
  }
  return {
    async signUp(email, password) {
      email = String(email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('이메일 주소를 확인해 주세요');
      if (String(password || '').length < 10) throw new Error('비밀번호는 10자 이상으로 해 주세요');
      if ((await store.find('users', 'email', email)).length) throw new Error('이미 가입된 이메일이에요');
      const user = {id: newId('u_'), email, password: hashPassword(password), created: new Date().toISOString()};
      await store.put('users', user.id, user);
      return user;
    },
    async logIn(email, password, ip = '') {
      const t = tries.get(ip) || {n: 0, until: 0};
      if (t.until > Date.now()) throw new Error('잠시 뒤에 다시 해 주세요');
      const [user] = await store.find('users', 'email', String(email || '').trim().toLowerCase());
      if (!user || !checkPassword(password, user.password)) {
        t.n++; if (t.n >= 5) { t.until = Date.now() + 60000; t.n = 0; } tries.set(ip, t);
        throw new Error('이메일이나 비밀번호가 맞지 않아요');
      }
      tries.delete(ip);
      return startSession(user);
    },
    startSession,
    async current(req) {
      const token = cookies(req).sid;
      if (!token) return null;
      const s = await store.get('sessions', sha(token));
      if (!s || s.expires < Date.now()) return null;
      const user = await store.get('users', s.user);
      return user ? {user, session: s, sid: sha(token)} : null;
    },
    async logOut(req) { const token = cookies(req).sid; if (token) await store.del('sessions', sha(token)); return sessionCookie('', {secure, maxAge: 0}); },
  };
}
