// Settings from .env, and the test-mode guard: the service refuses to start with a live payment key.
// Going live is a step the owner takes on purpose, outside this starter (see README "Going live").
import fs from 'node:fs';
import path from 'node:path';

export function loadEnv(dir = process.cwd(), env = process.env) {
  for (const name of ['.env', '.env.local']) {
    const f = path.join(dir, name);
    if (!fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || line.trim().startsWith('#')) continue;
      let v = m[2];
      if (/^".*"$|^'.*'$/.test(v)) v = v.slice(1, -1);
      else v = v.replace(/\s+#.*$/, '');
      if (env[m[1]] === undefined) env[m[1]] = v;
    }
  }
  return env;
}

// What a key looks like, by its prefix. Never returns or prints the key itself.
export function classifyKey(value) {
  const v = String(value || '');
  const rules = [
    [/^sk_live_|^rk_live_/, 'stripe', 'live', 'secret'], [/^pk_live_/, 'stripe', 'live', 'publishable'],
    [/^sk_test_|^rk_test_/, 'stripe', 'test', 'secret'], [/^pk_test_/, 'stripe', 'test', 'publishable'], [/^whsec_/, 'webhook', 'any', 'webhook secret'],
    [/^live_(g?sk)_/, 'toss', 'live', 'secret'], [/^live_(g?ck)_/, 'toss', 'live', 'client'],
    [/^test_(g?sk)_/, 'toss', 'test', 'secret'], [/^test_(g?ck)_/, 'toss', 'test', 'client'],
    [/^polar_(oat|pat)_/, 'polar', 'unknown', 'token'],
    [/^pdl_live_/, 'paddle', 'live', 'key'], [/^pdl_sdbx_/, 'paddle', 'test', 'key'],
    [/^ghp_|^github_pat_|^gho_/, 'github', 'any', 'token'],
    [/^-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private-key', 'any', 'private key'],
  ];
  for (const [re, provider, mode, kind] of rules) if (re.test(v)) return {provider, mode, kind};
  return {provider: null, mode: 'unknown', kind: null};
}
// only a known type prefix (sk_test_, test_gsk_ ...) and the length; never a character of the secret itself
export const mask = (v) => { const s = String(v || ''); const m = /^((?:sk|rk|pk|whsec|test|live|polar|ghp|gho|github|pdl)_(?:[a-z]+_)?)/i.exec(s); return s ? `${m ? m[1] : ''}•••(${s.length})` : '(empty)'; };

// throws if anything could move real money
export function guardTestMode(env = process.env, providers = []) {
  const problems = [];
  for (const [k, v] of Object.entries(env)) {
    const c = classifyKey(v);
    if (c.mode === 'live' && /KEY|SECRET|TOKEN/i.test(k)) problems.push(`${k} is a LIVE ${c.provider} ${c.kind} (${mask(v)})`);
  }
  // and the keys a provider uses must look like TEST keys, not just "not live"
  const mustBe = {stripe: [['STRIPE_SECRET_KEY', /^(sk|rk)_test_/]], toss: [['TOSS_SECRET_KEY', /^test_g?sk_/], ['TOSS_CLIENT_KEY', /^test_g?ck_/]]};
  for (const pr of providers) for (const [k, re] of mustBe[pr] || []) if (env[k] && !re.test(env[k])) problems.push(`${k} is not a test key (${mask(env[k])})`);
  if (providers.includes('paypal') && (env.PAYPAL_ENV || 'sandbox') !== 'sandbox') problems.push('PAYPAL_ENV must be sandbox');
  if (providers.includes('polar') && (env.POLAR_SERVER || 'sandbox') !== 'sandbox') problems.push('POLAR_SERVER must be sandbox');
  if (providers.includes('paddle') && env.PADDLE_API_KEY && !/^pdl_sdbx_/.test(env.PADDLE_API_KEY)) problems.push(`PADDLE_API_KEY is not a sandbox key (${mask(env.PADDLE_API_KEY)})`);
  // PortOne keys carry no test/live mark: PORTONE_TEST=1 is the owner's word that the channel is a test channel
  if (providers.includes('portone') && ![undefined, '', '1'].includes(env.PORTONE_TEST)) problems.push('PORTONE_TEST must be 1 (a test channel)');
  if (providers.includes('lemonsqueezy') && (env.LEMONSQUEEZY_TEST_MODE || '1') !== '1') problems.push('LEMONSQUEEZY_TEST_MODE must be 1');
  if (problems.length) throw new Error('Test mode only. ' + problems.join('; ') + '. Use test keys (sk_test_, test_sk_, pdl_sdbx_, sandbox). Going live is your own step, see README.');
  return true;
}
