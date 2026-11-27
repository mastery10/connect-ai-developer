// The database, one small interface (get / put / find / list / del) over many back ends:
//   json      a file on this computer (default; nothing to install)
//   sqlite    node:sqlite (Node 22.13+), one file
//   firestore Firestore REST, against the Firebase Emulator (FIRESTORE_EMULATOR_HOST) for local work
//   supabase  Supabase REST (PostgREST) with the service-role key, server side only; tables from supabase/migrations
//   sql       DATABASE_URL through db0 (MIT): Postgres (Supabase, Neon, Cloud SQL, Azure, RDS), MySQL, Turso, PGlite
//   kv        KV_DRIVER through unstorage (MIT): Redis, Upstash, MongoDB, Azure Cosmos DB, Azure Table, Cloudflare KV, a folder
// Every table is (id, data).
import fs from 'node:fs';
import path from 'node:path';
import {SQL, sqlKind, KV, lib} from './adapters.mjs';

export const hasSqlite = async () => { try { await import('node:sqlite'); return true; } catch { return false; } };

export async function openStore(kind = 'json', {dir = process.cwd(), env = process.env, fetch: f = globalThis.fetch, strict = false} = {}) {
  if (kind === 'json') return jsonStore(path.join(dir, 'data', 'db.json'));
  if (kind === 'sqlite') {
    if (await hasSqlite()) return sqliteStore(path.join(dir, 'data', 'db.sqlite'), path.join(dir, 'data', 'db.json'));
    // Node 20 (and 22 before 22.13) has no built-in SQLite. On this computer the service still opens and says so;
    // deployed (strict) it stops, so a server never runs on a store you did not choose.
    if (strict) throw new Error(`DB=sqlite needs Node 22.13 or newer (this is Node ${process.versions.node}).`);
    const s = jsonStore(path.join(dir, 'data', 'db.json'));
    s.note = `SQLite는 Node 22.13 이상에서 켜져요(지금 Node ${process.versions.node}). 그때까지는 파일(data/db.json)에 저장해요.\nNode를 올리면 다음 실행 때 그 데이터를 SQLite로 옮겨 가요.`;
    return s;
  }
  if (kind === 'firestore') return firestoreStore(env, f);
  if (kind === 'supabase') return supabaseStore(env, f);
  if (kind === 'sql') return sqlStore(env.DATABASE_URL, {dir, env});
  if (kind === 'kv') return kvStore(env.KV_DRIVER || 'fs', {dir, env});
  throw new Error(`unknown DB "${kind}": json, sqlite, firestore, supabase, sql or kv`);
}

export function jsonStore(file) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  let db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const save = () => { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db, null, 1)); fs.renameSync(tmp, file); };
  const t = (name) => (db[name] = db[name] || {});
  return {
    kind: 'json',
    async get(table, id) { return t(table)[id] ? structuredClone(t(table)[id]) : null; },
    async put(table, id, data) { t(table)[id] = {...data, id}; save(); return t(table)[id]; },
    async find(table, field, value) { return Object.values(t(table)).filter((r) => r[field] === value).map((r) => structuredClone(r)); },
    async list(table, limit = 100) { return Object.values(t(table)).slice(-limit).map((r) => structuredClone(r)); },
    async del(table, id) { delete t(table)[id]; save(); },
  };
}

export async function sqliteStore(file, fromJson = null) {
  let DatabaseSync;
  try { ({DatabaseSync} = await import('node:sqlite')); } catch { throw new Error('node:sqlite needs Node 22.13 or newer. Use DB=json, or update Node.'); }
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const fresh = !fs.existsSync(file);
  const db = new DatabaseSync(file);
  const made = new Set();
  const ensure = (table) => {
    if (!/^[a-z_]+$/.test(table)) throw new Error('bad table name');
    if (!made.has(table)) { db.exec(`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, data TEXT NOT NULL)`); made.add(table); }
  };
  // first SQLite run after the file store (DB=json, or sqlite on an older Node): bring those rows over once
  if (fresh && fromJson && fs.existsSync(fromJson)) {
    const old = JSON.parse(fs.readFileSync(fromJson, 'utf8'));
    for (const [table, rows] of Object.entries(old)) { if (!/^[a-z_]+$/.test(table)) continue; ensure(table); for (const [id, row] of Object.entries(rows)) db.prepare(`INSERT OR IGNORE INTO ${table} (id, data) VALUES (?, ?)`).run(id, JSON.stringify(row)); }
    fs.renameSync(fromJson, fromJson + '.moved-to-sqlite');
  }
  return {
    kind: 'sqlite',
    async get(table, id) { ensure(table); const r = db.prepare(`SELECT data FROM ${table} WHERE id = ?`).get(id); return r ? JSON.parse(r.data) : null; },
    async put(table, id, data) { ensure(table); const row = {...data, id}; db.prepare(`INSERT INTO ${table} (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`).run(id, JSON.stringify(row)); return row; },
    async find(table, field, value) { ensure(table); if (!/^\w+$/.test(field)) throw new Error('bad field'); return db.prepare(`SELECT data FROM ${table} WHERE json_extract(data, '$.${field}') = ?`).all(value).map((r) => JSON.parse(r.data)); },
    async list(table, limit = 100) { ensure(table); return db.prepare(`SELECT data FROM ${table} ORDER BY rowid DESC LIMIT ?`).all(limit).map((r) => JSON.parse(r.data)); },
    async del(table, id) { ensure(table); db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id); },
  };
}

// Firestore value encoding (strings, numbers, booleans, null, arrays, maps)
export function toFs(v) {
  if (v === null || v === undefined) return {nullValue: null};
  if (typeof v === 'string') return {stringValue: v};
  if (typeof v === 'boolean') return {booleanValue: v};
  if (typeof v === 'number') return Number.isInteger(v) ? {integerValue: String(v)} : {doubleValue: v};
  if (Array.isArray(v)) return {arrayValue: {values: v.map(toFs)}};
  return {mapValue: {fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)]))}};
}
export function fromFs(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFs);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromFs(x)]));
  return null;
}

export function firestoreStore(env, f) {
  const host = env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error('DB=firestore runs against the Firebase Emulator here: set FIRESTORE_EMULATOR_HOST (firebase emulators:start). For a real project use firebase-admin on your server (see the skill reference).');
  const project = env.FIREBASE_PROJECT_ID || 'demo-local';
  const base = `http://${host}/v1/projects/${project}/databases/(default)/documents`;
  const H = {'Content-Type': 'application/json', Authorization: 'Bearer owner'}; // the emulator accepts "owner" as an admin token
  const doc = (d) => ({...fromFs({mapValue: {fields: d.fields || {}}})});
  return {
    kind: 'firestore',
    async get(table, id) { const r = await f(`${base}/${table}/${encodeURIComponent(id)}`, {headers: H}); if (r.status === 404) return null; if (!r.ok) throw new Error('Firestore ' + r.status); return doc(await r.json()); },
    async put(table, id, data) { const row = {...data, id}; const r = await f(`${base}/${table}/${encodeURIComponent(id)}`, {method: 'PATCH', headers: H, body: JSON.stringify({fields: toFs(row).mapValue.fields})}); if (!r.ok) throw new Error('Firestore ' + r.status); return row; },
    async find(table, field, value) {
      const r = await f(`${base}:runQuery`, {method: 'POST', headers: H, body: JSON.stringify({structuredQuery: {from: [{collectionId: table}], where: {fieldFilter: {field: {fieldPath: field}, op: 'EQUAL', value: toFs(value)}}}})});
      if (!r.ok) throw new Error('Firestore ' + r.status);
      return (await r.json()).filter((x) => x.document).map((x) => doc(x.document));
    },
    async list(table, limit = 100) { const r = await f(`${base}/${table}?pageSize=${limit}`, {headers: H}); if (!r.ok) throw new Error('Firestore ' + r.status); return ((await r.json()).documents || []).map(doc); },
    async del(table, id) { await f(`${base}/${table}/${encodeURIComponent(id)}`, {method: 'DELETE', headers: H}); },
  };
}

export function supabaseStore(env, f) {
  const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('DB=supabase needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (server side only; local: supabase start).');
  const H = {apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json'};
  const T = (t) => { if (!/^[a-z_]+$/.test(t)) throw new Error('bad table name'); return `${url.replace(/\/$/, '')}/rest/v1/app_${t}`; };
  const ok = async (r) => { if (!r.ok) throw new Error('Supabase ' + r.status + ' ' + (await r.text()).slice(0, 200)); return r; };
  return {
    kind: 'supabase',
    async get(table, id) { const r = await ok(await f(`${T(table)}?id=eq.${encodeURIComponent(id)}&select=data`, {headers: H})); const rows = await r.json(); return rows[0] ? rows[0].data : null; },
    async put(table, id, data) { const row = {...data, id}; await ok(await f(T(table), {method: 'POST', headers: {...H, Prefer: 'resolution=merge-duplicates'}, body: JSON.stringify({id, data: row})})); return row; },
    async find(table, field, value) { if (!/^\w+$/.test(field)) throw new Error('bad field'); const r = await ok(await f(`${T(table)}?data->>${field}=eq.${encodeURIComponent(value)}&select=data`, {headers: H})); return (await r.json()).map((x) => x.data); },
    async list(table, limit = 100) { const r = await ok(await f(`${T(table)}?select=data&limit=${limit}`, {headers: H})); return (await r.json()).map((x) => x.data); },
    async del(table, id) { await ok(await f(`${T(table)}?id=eq.${encodeURIComponent(id)}`, {method: 'DELETE', headers: H})); },
  };
}

// ---- DB=sql through db0 ----
export const TABLES = ['users', 'sessions', 'orders', 'events', 'files'];
const okTable = (t) => { if (!/^[a-z_]+$/.test(t)) throw new Error('bad table name'); return 'app_' + t; };
// one table, in the dialect of the database. Postgres turns Row Level Security on with no policies:
// the server (the table owner) reads and writes; anyone else who reaches the database directly sees nothing.
export function ddl(dialect, table) {
  const t = okTable(table);
  if (dialect === 'postgresql') return [`CREATE TABLE IF NOT EXISTS ${t} (id text PRIMARY KEY, data jsonb NOT NULL, seq bigserial)`, `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`, `REVOKE ALL ON ${t} FROM PUBLIC`];
  if (dialect === 'mysql') return [`CREATE TABLE IF NOT EXISTS ${t} (id varchar(191) PRIMARY KEY, data json NOT NULL, seq bigint NOT NULL AUTO_INCREMENT UNIQUE)`];
  return [`CREATE TABLE IF NOT EXISTS ${t} (id text PRIMARY KEY, data text NOT NULL)`];
}
// the first migration, as a file you can read and run with your own tool (psql, mysql, turso db shell)
export const migration = (dialect) => `-- First migration for DB=sql (${dialect}). The service also runs these on start (IF NOT EXISTS).\n` + TABLES.flatMap((t) => ddl(dialect, t)).map((l) => l + ';').join('\n') + '\n';

export async function sqlStore(url, {dir = process.cwd(), env = process.env} = {}) {
  if (!url) throw new Error('DB=sql needs DATABASE_URL in .env (postgres://, mysql://, libsql://, or pglite:./data/pg for Postgres on this computer).');
  const k = sqlKind(url);
  if (!k) throw new Error(`DATABASE_URL: ${SQL.map((s) => s.id).join(', ')} (it starts with ${SQL.map((s) => String(s.match).slice(2, 12)).join(' | ')})`);
  const {createDatabase} = await lib('db0');
  const connector = (await lib(k.connector)).default;
  const db = createDatabase(connector(k.opts(url, {dir, env})));
  const d = k.dialect;
  const made = new Set();
  const ensure = async (table) => { const t = okTable(table); if (!made.has(t)) { for (const q of ddl(d, table)) await db.exec(q); made.add(t); } return t; };
  for (const t of TABLES) await ensure(t);
  const field = (f) => { if (!/^\w+$/.test(f)) throw new Error('bad field'); return d === 'postgresql' ? `data->>'${f}'` : d === 'mysql' ? `JSON_UNQUOTE(JSON_EXTRACT(data, '$.${f}'))` : `json_extract(data, '$.${f}')`; };
  const parse = (r) => (r ? (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) : null);
  const upsert = {postgresql: 'ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data', mysql: 'ON DUPLICATE KEY UPDATE data = VALUES(data)', sqlite: 'ON CONFLICT(id) DO UPDATE SET data = excluded.data'}[d];
  const order = d === 'sqlite' ? 'rowid' : 'seq';
  return {
    kind: 'sql', dialect: d, via: k.id, db,
    async get(table, id) { const t = await ensure(table); return parse(await db.prepare(`SELECT data FROM ${t} WHERE id = ?`).get(id)); },
    async put(table, id, data) { const t = await ensure(table); const row = {...data, id}; await db.prepare(`INSERT INTO ${t} (id, data) VALUES (?, ?) ${upsert}`).run(id, JSON.stringify(row)); return row; },
    async find(table, f, value) { const t = await ensure(table); return (await db.prepare(`SELECT data FROM ${t} WHERE ${field(f)} = ? ORDER BY ${order}`).all(String(value))).map(parse); },
    async list(table, limit = 100) { const t = await ensure(table); return (await db.prepare(`SELECT data FROM ${t} ORDER BY ${order} DESC LIMIT ${Math.max(1, Math.min(1000, Number(limit) || 100))}`).all()).map(parse); },
    async del(table, id) { const t = await ensure(table); await db.prepare(`DELETE FROM ${t} WHERE id = ?`).run(id); },
    async close() { await db.dispose?.(); },
  };
}

// ---- DB=kv through unstorage ----
// Keys are table:<id in base64url>. find and list read the whole table: right for a small service (thousands of rows).
// Past that, pick DB=sql.
export async function kvStore(driverId = 'fs', {dir = process.cwd(), env = process.env} = {}) {
  const k = KV[driverId];
  if (!k) throw new Error(`KV_DRIVER: ${Object.keys(KV).join(', ')}`);
  const miss = k.need.filter((n) => !env[n]);
  if (miss.length) throw new Error(`KV_DRIVER=${driverId} needs ${miss.join(', ')} in .env`);
  const {createStorage} = await lib('unstorage');
  const driver = (await lib(k.driver)).default;
  const s = createStorage({driver: driver(k.opts(env, {dir}))});
  const key = (table, id) => `${okTable(table)}:${Buffer.from(String(id)).toString('base64url')}`;
  const all = async (table) => { const ks = await s.getKeys(okTable(table)); const rows = (await Promise.all(ks.map((x) => s.getItem(x)))).filter(Boolean); return rows.sort((a, b) => String(a.created || '').localeCompare(String(b.created || ''))); };
  return {
    kind: 'kv', via: driverId, storage: s,
    async get(table, id) { return (await s.getItem(key(table, id))) ?? null; },
    async put(table, id, data) { const row = {...data, id}; await s.setItem(key(table, id), row); return row; },
    async find(table, f, value) { return (await all(table)).filter((r) => r[f] === value); },
    async list(table, limit = 100) { return (await all(table)).slice(-limit).reverse(); },
    async del(table, id) { await s.removeItem(key(table, id)); },
    async close() { await s.dispose(); },
  };
}
