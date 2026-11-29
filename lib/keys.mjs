// `keys`: which keys a project has, test or live, and what is still missing. Never prints a key, only its prefix and length.
import fs from 'node:fs';
import path from 'node:path';

export {classifyKey, mask} from '../templates/service/lib/env.mjs';
import {classifyKey, mask} from '../templates/service/lib/env.mjs';
import {PROVIDERS} from '../templates/service/lib/payments/index.mjs';
import {LOGIN_PROVIDERS, wantedLogins, enabledLogins} from '../templates/service/lib/oauth.mjs';

export function readEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '').replace(/\s+#.*$/, '');
  }
  return out;
}

export function keyReport(dir) {
  const env = {...readEnvFile(path.join(dir, '.env')), ...readEnvFile(path.join(dir, '.env.local'))};
  const payments = String(env.PAYMENTS || 'mock').split(',').map((s) => s.trim()).filter(Boolean);
  const rows = [];
  for (const [k, v] of Object.entries(env)) {
    if (!/KEY|SECRET|TOKEN|CLIENT_ID|PASSWORD/i.test(k)) continue;
    const c = classifyKey(v);
    rows.push({name: k, set: !!v, mode: v ? c.mode : '-', provider: c.provider, shown: v ? mask(v) : '(empty)'});
  }
  const missing = [];
  for (const p of payments) for (const need of (PROVIDERS[p]?.needs || [])) if (!env[need]) missing.push(`${p}: ${need}`);
  // social login: on when both keys are set; the ones named in LOGINS and not set yet are missing
  const logins = enabledLogins(env);
  if (env.LOGINS) for (const id of wantedLogins(env)) for (const need of LOGIN_PROVIDERS[id].needs) if (!env[need]) missing.push(`${id} login: ${need}`);
  const live = rows.filter((r) => r.mode === 'live');
  return {env: Object.keys(env).length, payments, db: env.DB || 'json', rows, missing, live, logins};
}

export function printKeys(r, log = console.log) {
  const waiting = [...new Set(r.missing.map((m) => m.split(':')[0]))];
  log(`  DB ${r.db}   payments ${r.payments.join(', ')}${waiting.length ? `   (waiting for test keys: ${waiting.join(', ')})` : ''}`);
  if (r.logins && r.logins.length) log(`  logins ${r.logins.join(', ')}`);
  for (const x of r.rows) log(`  ${x.mode === 'live' ? 'LIVE' : x.mode === 'test' ? 'test' : '    '}  ${x.name.padEnd(30)} ${x.shown}`);
  const by = {};
  for (const m of r.missing) { const [p, k] = m.split(': '); (by[p] = by[p] || []).push(k); }
  for (const [p, ks] of Object.entries(by)) log(`  --    ${p} waits for: ${ks.join(', ')}  (you paste them into .env)`);
  if (r.live.length) log('\n  STOP  live keys found. This kit works in test mode only. Going live is your own step, outside this kit.');
}
