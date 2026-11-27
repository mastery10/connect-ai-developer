// Which open-source library carries each kind of storage, and the exact versions a service gets when you pick it.
// The starter itself needs no package (json, sqlite, local files, Firestore and Supabase over their REST APIs).
// Pick anything below and `npm install` adds only the libraries for that pick:
//   DB=sql   DATABASE_URL=...   db0 (unjs, MIT): one SQL interface over Postgres, MySQL, libSQL/Turso, PGlite
//   DB=kv    KV_DRIVER=...      unstorage (unjs, MIT): one key-value interface over Redis, MongoDB, Azure, Cloudflare ...
//   FILES=s3|gcs               FlyDrive (MIT): one file interface over S3-compatible storage and Google Cloud Storage
//   FILES=azure                unstorage's Azure Blob driver
import fs from 'node:fs';
import path from 'node:path';

const V = {db0: '0.4.2', unstorage: '1.17.6', flydrive: '2.2.0'};
const AZ_ID = {'@azure/identity': '4.14.1'}; // unstorage's Azure drivers import it even when you use a key

// ---- DB=sql: the kind of database is read from DATABASE_URL ----
export const SQL = [
  {id: 'pglite', match: /^pglite:/, connector: 'db0/connectors/pglite', dialect: 'postgresql', deps: {db0: V.db0, '@electric-sql/pglite': '0.5.17'},
    opts: (url, {dir}) => { const p = url.slice('pglite:'.length).replace(/^\/\//, ''); if (!p || p === 'memory') return {}; const d = path.resolve(dir, p); fs.mkdirSync(path.dirname(d), {recursive: true}); return {dataDir: d}; },
    about: 'Postgres inside this Node process (PGlite, WebAssembly). No server, no Docker.'},
  {id: 'postgres', match: /^postgres(ql)?:\/\//, connector: 'db0/connectors/postgresql', dialect: 'postgresql', deps: {db0: V.db0, pg: '8.23.1'},
    opts: (url) => ({url}), about: 'any Postgres: your own, Supabase, Neon, Cloud SQL, Azure Database for PostgreSQL, AWS RDS'},
  {id: 'mysql', match: /^mysql:\/\//, connector: 'db0/connectors/mysql2', dialect: 'mysql', deps: {db0: V.db0, mysql2: '3.24.6'},
    opts: (url) => ({uri: url}), about: 'any MySQL: your own, Cloud SQL, Azure Database for MySQL, AWS RDS, PlanetScale'},
  {id: 'libsql', match: /^(libsql|https?):\/\//, connector: 'db0/connectors/libsql/http', dialect: 'sqlite', deps: {db0: V.db0, '@libsql/client': '0.17.4'},
    opts: (url, {env}) => ({url, authToken: env.DATABASE_AUTH_TOKEN || undefined}), about: 'Turso (libSQL, SQLite over HTTP)'},
];
export const sqlKind = (url) => SQL.find((s) => s.match.test(String(url || '')));

// ---- DB=kv: records as JSON documents in a key-value store ----
export const KV = {
  fs: {driver: 'unstorage/drivers/fs', deps: {unstorage: V.unstorage}, need: [], opts: (env, {dir}) => ({base: path.join(dir, 'data', 'kv')}), about: 'a folder on this computer (data/kv)'},
  memory: {driver: 'unstorage/drivers/memory', deps: {unstorage: V.unstorage}, need: [], opts: () => ({}), about: 'memory only (tests)'},
  redis: {driver: 'unstorage/drivers/redis', deps: {unstorage: V.unstorage, ioredis: '5.11.1'}, need: ['REDIS_URL'], opts: (env) => ({url: env.REDIS_URL, base: 'app'}), about: 'Redis or Valkey: your own, Upstash (TCP), Azure Cache, ElastiCache'},
  upstash: {driver: 'unstorage/drivers/upstash', deps: {unstorage: V.unstorage, '@upstash/redis': '1.41.1'}, need: ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'], opts: (env) => ({url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN, base: 'app'}), about: 'Upstash Redis over HTTPS (serverless)'},
  mongodb: {driver: 'unstorage/drivers/mongodb', deps: {unstorage: V.unstorage, mongodb: '6.22.0'}, need: ['MONGODB_URI'], opts: (env) => ({connectionString: env.MONGODB_URI, databaseName: env.MONGODB_DB || 'app', collectionName: 'kv'}), about: 'MongoDB: your own, Atlas, Azure Cosmos DB for MongoDB'},
  'azure-cosmos': {driver: 'unstorage/drivers/azure-cosmos', deps: {unstorage: V.unstorage, '@azure/cosmos': '4.10.2', ...AZ_ID}, need: ['COSMOS_ENDPOINT', 'COSMOS_KEY'], opts: (env) => ({endpoint: env.COSMOS_ENDPOINT, accountKey: env.COSMOS_KEY, databaseName: env.COSMOS_DATABASE || 'app', containerName: 'kv'}), about: 'Azure Cosmos DB (NoSQL API)'},
  'azure-table': {driver: 'unstorage/drivers/azure-storage-table', deps: {unstorage: V.unstorage, '@azure/data-tables': '13.3.2', ...AZ_ID}, need: ['AZURE_STORAGE_ACCOUNT', 'AZURE_STORAGE_KEY'], opts: (env) => ({accountName: env.AZURE_STORAGE_ACCOUNT, accountKey: env.AZURE_STORAGE_KEY, tableName: env.AZURE_TABLE || 'app'}), about: 'Azure Table Storage'},
  'cloudflare-kv': {driver: 'unstorage/drivers/cloudflare-kv-http', deps: {unstorage: V.unstorage}, need: ['CF_ACCOUNT_ID', 'CF_KV_NAMESPACE_ID', 'CF_API_TOKEN'], opts: (env) => ({accountId: env.CF_ACCOUNT_ID, namespaceId: env.CF_KV_NAMESPACE_ID, apiToken: env.CF_API_TOKEN}), about: 'Cloudflare Workers KV over its HTTP API'},
};

// ---- FILES: where uploads go ----
export const FILE_LIBS = {
  s3: {deps: {flydrive: V.flydrive, '@aws-sdk/client-s3': '3.1178.0', '@aws-sdk/s3-request-presigner': '3.1178.0'}, need: ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'], about: 'S3-compatible: Cloudflare R2, AWS S3, Backblaze B2, Supabase Storage (S3), MinIO'},
  gcs: {deps: {flydrive: V.flydrive, '@google-cloud/storage': '8.4.0'}, need: ['GCS_BUCKET'], about: 'Google Cloud Storage, and Firebase Storage buckets on a real project (signs in with the server\'s Google identity)'},
  azure: {deps: {unstorage: V.unstorage, '@azure/storage-blob': '12.34.0', ...AZ_ID}, need: ['AZURE_STORAGE_ACCOUNT', 'AZURE_STORAGE_KEY'], about: 'Azure Blob Storage (private container)'},
};

// the packages a service needs for its .env picks (the kit writes these into package.json)
export function depsFor({db, url, kv, files} = {}) {
  const d = {};
  if (db === 'sql') Object.assign(d, (sqlKind(url) || SQL[0]).deps);
  if (db === 'kv') Object.assign(d, (KV[kv] || KV.fs).deps);
  if (FILE_LIBS[files]) Object.assign(d, FILE_LIBS[files].deps);
  return d;
}

// load an installed library; a clear line when it is not installed yet
export async function lib(name) {
  try { return await import(name); } catch (e) {
    if (e && (e.code === 'ERR_MODULE_NOT_FOUND' || /Cannot find (package|module)/.test(e.message))) throw new Error(`${name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/')} is not installed yet. Run: npm install`);
    throw e;
  }
}
