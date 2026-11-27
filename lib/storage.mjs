// Where a service keeps its records (database) and its files (uploads): a broad catalog, grouped by the standard
// each one speaks, so moving later means changing one line in .env, not rewriting the service.
//   Postgres-compatible   DATABASE_URL=postgres://...   (db0, MIT)        your own, Supabase, Neon, Cloud SQL, Azure, RDS, PGlite
//   MySQL-compatible      DATABASE_URL=mysql://...                         your own, Cloud SQL, Azure, RDS
//   SQLite family         DB=sqlite, or DATABASE_URL=libsql://...          this computer, Turso
//   document / key-value  KV_DRIVER=...                 (unstorage, MIT)   Redis, Upstash, MongoDB, Atlas, Cosmos DB, Azure Table, Cloudflare KV
//   S3-compatible files   FILES=s3 + S3_ENDPOINT        (FlyDrive, MIT)    Cloudflare R2, AWS S3, Backblaze B2, Supabase Storage
//   other file APIs       FILES=gcs (FlyDrive) | azure (unstorage) | firebase | supabase
// Every "free" line was read on the provider's own page on CHECKED; `src` is that page. Where a page could not be read,
// the entry says so instead of guessing. `wired: false` = listed so you can compare, not connected by this kit yet.
export const CHECKED = '2026-11-27';

export const STANDARDS = {
  postgres: 'Postgres-compatible: move between them by changing DATABASE_URL',
  mysql: 'MySQL-compatible: DATABASE_URL=mysql://',
  sqlite: 'SQLite family: one file, or SQLite over HTTP',
  document: 'document / key-value: KV_DRIVER, one interface (unstorage)',
  backend: 'all-in-one backend: records + files + accounts',
  s3: 'S3-compatible files: change S3_ENDPOINT to move',
  files: 'other file APIs',
  local: 'this computer',
};

// runs: where it lives (here | self | google | azure | aws | cloudflare | vercel | any).  free: ongoing | trial | none | own
export const RECORDS = [
  {id: 'sqlite', name: 'SQLite on this computer', std: 'sqlite', runs: ['here', 'self'], free: 'own', wired: true,
    use: {db: 'sqlite'}, facts: 'free; one file in data/. Node 22.13+ has it built in (older Node: a JSON file and a note)', lock: 'standard SQL file', src: 'https://nodejs.org/api/sqlite.html', local: 'runs as is'},
  {id: 'pglite', name: 'Postgres on this computer (PGlite)', std: 'postgres', runs: ['here'], free: 'own', wired: true,
    use: {db: 'sql', url: 'pglite:./data/pg'}, facts: 'free; real Postgres compiled to WebAssembly, inside the Node process. No server, no Docker', lock: 'standard Postgres: later, point DATABASE_URL at Supabase, Neon or Cloud SQL', src: 'https://github.com/electric-sql/pglite', local: 'runs as is (npm install)'},
  {id: 'postgres', name: 'PostgreSQL (your own server)', std: 'postgres', runs: ['self', 'here'], free: 'own', wired: true,
    use: {db: 'sql', url: 'postgres://'}, facts: 'free software; you run and back it up', lock: 'standard Postgres', src: 'https://www.postgresql.org/download/', local: 'if installed: DATABASE_URL=postgres://localhost/app'},
  {id: 'mysql', name: 'MySQL (your own server)', std: 'mysql', runs: ['self'], free: 'own', wired: true,
    use: {db: 'sql', url: 'mysql://'}, facts: 'free software (Community edition); you run it', lock: 'standard MySQL', src: 'https://dev.mysql.com/downloads/', local: 'if installed'},
  {id: 'supabase', name: 'Supabase', std: 'backend', runs: ['any', 'vercel', 'self'], free: 'ongoing', wired: true, files: 'supabase',
    use: {db: 'supabase'}, facts: 'Free: 500 MB database per project, 1 GB files, 2 active projects; paused after 1 week without activity', lock: 'standard Postgres underneath; open source (Apache-2.0), can self-host', src: 'https://supabase.com/pricing', local: 'supabase start (needs Docker)'},
  {id: 'firebase', name: 'Firebase Firestore', std: 'document', runs: ['google', 'any'], free: 'ongoing', wired: true, files: 'firebase',
    use: {db: 'firestore'}, facts: 'Spark (free): 1 GiB stored, 50K reads, 20K writes and 20K deletes a day', lock: 'Firestore API (Google only)', src: 'https://firebase.google.com/pricing', local: 'Firebase emulators (Firebase CLI + Java 11+)',
    limit: 'emulator only in this version: a real project needs firebase-admin on your server (not wired yet)'},
  {id: 'neon', name: 'Neon', std: 'postgres', runs: ['any', 'vercel'], free: 'ongoing', wired: true,
    use: {db: 'sql', url: 'postgres://'}, facts: 'Free: 1 GB storage per project (20 GB in all), 100 CU-hours per project a month, 100 projects; scales to zero after 5 min', lock: 'standard Postgres', src: 'https://neon.com/pricing', local: 'PGlite here, Neon when deployed (same SQL)'},
  {id: 'turso', name: 'Turso', std: 'sqlite', runs: ['any', 'vercel', 'cloudflare'], free: 'ongoing', wired: true,
    use: {db: 'sql', url: 'libsql://'}, facts: 'Free: 100 databases, 5 GB storage, 500M rows read and 10M rows written a month', lock: 'libSQL (SQLite-compatible)', src: 'https://turso.tech/pricing', local: 'SQLite here, Turso when deployed'},
  {id: 'atlas', name: 'MongoDB Atlas', std: 'document', runs: ['any', 'aws', 'google', 'azure'], free: 'ongoing', wired: true,
    use: {db: 'kv', kv: 'mongodb'}, facts: 'Free (M0): 512 MB storage, shared CPU, up to 100 operations a second, no backups', lock: 'MongoDB API', src: 'https://www.mongodb.com/pricing', local: 'KV_DRIVER=fs here, mongodb when deployed'},
  {id: 'mongodb', name: 'MongoDB (your own server)', std: 'document', runs: ['self'], free: 'own', wired: true,
    use: {db: 'kv', kv: 'mongodb'}, facts: 'Community Server is free to run yourself', lock: 'MongoDB API', src: 'https://www.mongodb.com/try/download/community', local: 'if installed'},
  {id: 'upstash', name: 'Upstash Redis', std: 'document', runs: ['any', 'vercel', 'cloudflare'], free: 'ongoing', wired: true,
    use: {db: 'kv', kv: 'upstash'}, facts: 'Free: 500K commands a month, 256 MB data, 10 GB bandwidth, 1 database', lock: 'Redis protocol', src: 'https://upstash.com/pricing/redis', local: 'KV_DRIVER=fs here'},
  {id: 'redis', name: 'Redis / Valkey (your own server)', std: 'document', runs: ['self'], free: 'own', wired: true,
    use: {db: 'kv', kv: 'redis'}, facts: 'free to run yourself; keep it off the public internet', lock: 'Redis protocol', src: 'https://valkey.io/', local: 'if installed'},
  {id: 'cosmos', name: 'Azure Cosmos DB', std: 'document', runs: ['azure'], free: 'ongoing', wired: true,
    use: {db: 'kv', kv: 'azure-cosmos'}, facts: 'free tier: first 1000 RU/s and 25 GB for the life of the account, one free-tier account per subscription', lock: 'Cosmos DB API (Azure only)', src: 'https://learn.microsoft.com/en-us/azure/cosmos-db/free-tier', local: 'KV_DRIVER=fs here'},
  {id: 'azure-table', name: 'Azure Table Storage', std: 'document', runs: ['azure'], free: 'none', wired: true,
    use: {db: 'kv', kv: 'azure-table'}, facts: 'pay as you go; no free amount found on the pages read on 2026-11-27', lock: 'Azure Tables API', src: 'https://azure.microsoft.com/en-us/pricing/details/storage/tables/', local: 'KV_DRIVER=fs here'},
  {id: 'azure-sql', name: 'Azure SQL Database', std: 'mysql', runs: ['azure'], free: 'ongoing', wired: false,
    facts: 'free offer per database: 100,000 vCore seconds and 32 GB a month, up to 10 free databases per subscription, pauses after 15 min idle', lock: 'SQL Server (T-SQL): not Postgres or MySQL', src: 'https://learn.microsoft.com/en-us/azure/azure-sql/database/free-tier', local: 'not wired here: for Azure, Cosmos DB or a Postgres server keeps the service as is'},
  {id: 'cloud-sql', name: 'Google Cloud SQL (Postgres / MySQL)', std: 'postgres', runs: ['google'], free: 'trial', wired: true,
    use: {db: 'sql', url: 'postgres://'}, facts: 'no ongoing free tier: a 30-day free trial instance, then billed by the hour', lock: 'standard Postgres or MySQL', src: 'https://docs.cloud.google.com/free/docs/free-cloud-features', local: 'PGlite here, same SQL'},
  {id: 'rds', name: 'AWS RDS (Postgres / MySQL)', std: 'postgres', runs: ['aws'], free: 'trial', wired: true,
    use: {db: 'sql', url: 'postgres://'}, facts: 'new AWS accounts: Free plan with up to $200 in credits, ends after 6 months or when the credits run out', lock: 'standard Postgres or MySQL', src: 'https://aws.amazon.com/free/', local: 'PGlite here, same SQL'},
  {id: 'dynamodb', name: 'AWS DynamoDB', std: 'document', runs: ['aws'], free: 'ongoing', wired: false,
    facts: 'free tier includes 25 GB storage a month (provisioned capacity, per region)', lock: 'DynamoDB API (AWS only)', src: 'https://aws.amazon.com/dynamodb/pricing/', local: 'not wired here: unstorage has no DynamoDB driver yet'},
  {id: 'cloudflare-kv', name: 'Cloudflare Workers KV', std: 'document', runs: ['cloudflare'], free: 'ongoing', wired: true,
    use: {db: 'kv', kv: 'cloudflare-kv'}, facts: 'Workers Free: KV 100,000 reads a day, 1 GB stored', lock: 'Cloudflare KV API', src: 'https://developers.cloudflare.com/workers/platform/pricing/', local: 'KV_DRIVER=fs here'},
  {id: 'd1', name: 'Cloudflare D1', std: 'sqlite', runs: ['cloudflare'], free: 'ongoing', wired: false,
    facts: 'Workers Free: 5 GB total, 10 databases, 5M rows read and 100,000 rows written a day; queries fail at the limit', lock: 'SQLite inside a Worker binding', src: 'https://developers.cloudflare.com/d1/platform/pricing/', local: 'not wired: D1 is reached from inside a Worker'},
  {id: 'pocketbase', name: 'PocketBase', std: 'backend', runs: ['self'], free: 'own', wired: false,
    facts: 'MIT, one file with SQLite, accounts and files inside; v0.40.6 (2026-10-23). The GitHub repo now says it has moved', lock: 'its own REST API', src: 'https://github.com/pocketbase/pocketbase', local: 'not wired: listed as an all-in-one you run yourself'},
  {id: 'appwrite', name: 'Appwrite', std: 'backend', runs: ['any', 'self'], free: 'ongoing', wired: false,
    facts: 'open source (BSD-3-Clause), self-host or Cloud. Cloud free plan numbers: open the page (not readable automatically on 2026-11-27)', lock: 'its own API', src: 'https://appwrite.io/pricing', local: 'not wired'},
];

export const FILE_STORES = [
  {id: 'local', name: 'This computer (data/uploads)', std: 'local', runs: ['here', 'self'], free: 'own', wired: true, use: {files: 'local'},
    facts: 'free; a server like Cloud Run forgets local files on restart', lock: 'plain files', src: '', local: 'runs as is'},
  {id: 'r2', name: 'Cloudflare R2', std: 's3', runs: ['any', 'cloudflare', 'vercel'], free: 'ongoing', wired: true, use: {files: 's3', endpoint: 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com', region: 'auto'},
    facts: 'Free each month: 10 GB-month stored, 1M Class A and 10M Class B operations; no egress fees', lock: 'S3 API', src: 'https://developers.cloudflare.com/r2/pricing/', local: 'tested with a fake S3 client'},
  {id: 'b2', name: 'Backblaze B2', std: 's3', runs: ['any'], free: 'ongoing', wired: true, use: {files: 's3', endpoint: 'https://s3.<region>.backblazeb2.com', region: '<region>'},
    facts: 'first 10 GB free, then $6.95 per TB a month; egress free up to 3x what you store', lock: 'S3 API', src: 'https://www.backblaze.com/cloud-storage/pricing', local: 'tested with a fake S3 client'},
  {id: 's3', name: 'AWS S3', std: 's3', runs: ['aws'], free: 'trial', wired: true, use: {files: 's3', endpoint: '', region: 'ap-northeast-2'},
    facts: 'new accounts: Free plan credits (up to $200, 6 months); no separate S3 amount on the pages read', lock: 'S3 API', src: 'https://aws.amazon.com/free/', local: 'tested with a fake S3 client'},
  {id: 'supabase', name: 'Supabase Storage', std: 'backend', runs: ['any', 'vercel'], free: 'ongoing', wired: true, use: {files: 'supabase'},
    facts: 'Free: 1 GB files (with the 500 MB database); private bucket, server reads with the service-role key', lock: 'also speaks S3', src: 'https://supabase.com/pricing', local: 'supabase start (needs Docker)'},
  {id: 'firebase', name: 'Cloud Storage for Firebase', std: 'files', runs: ['google'], free: 'ongoing', wired: true, use: {files: 'firebase'},
    facts: 'needs the Blaze plan (not on Spark). No cost up to 5 GB-months, 100 GB download a month, only in us-central1, us-west1, us-east1', lock: 'Google Cloud Storage', src: 'https://firebase.google.com/pricing', local: 'Storage emulator (Firebase CLI + Java 11+)',
    limit: 'emulator only in this version: a real bucket needs firebase-admin (not wired yet)'},
  {id: 'gcs', name: 'Google Cloud Storage', std: 'files', runs: ['google'], free: 'ongoing', wired: true, use: {files: 'gcs'},
    facts: 'always free: 5 GB-months of regional storage, US regions only (us-east1, us-west1, us-central1)', lock: 'GCS API (also S3-interoperable)', src: 'https://docs.cloud.google.com/free/docs/free-cloud-features', local: 'local files here'},
  {id: 'azure-blob', name: 'Azure Blob Storage', std: 'files', runs: ['azure'], free: 'none', wired: true, use: {files: 'azure'},
    facts: 'pay as you go; no free Blob amount was readable on the pages read on 2026-11-27', lock: 'Azure Blob API', src: 'https://azure.microsoft.com/en-us/pricing/details/storage/blobs/', local: 'tested with unstorage memory driver'},
];

export const ASK = {
  budget: {free: 'free to start', small: 'a few dollars a month is fine', any: 'cost is not the point'},
  runs: {here: 'this computer / not sure yet', google: 'Google Cloud / Firebase', azure: 'Microsoft Azure', aws: 'AWS', cloudflare: 'Cloudflare', vercel: 'Vercel', self: 'my own server'},
};

function score(e, {budget = 'free', runs = 'here'} = {}) {
  if (!e.wired) return -99;
  let s = 0;
  if (e.runs.includes(runs)) s += e.runs[0] === runs ? 6 : 5; else if (e.runs.includes('any')) s += 2;
  if (runs === 'here' && e.id === 'local') s += 1;
  if (budget === 'free') s += {own: 2, ongoing: 2, trial: -3, none: -2}[e.free];
  if (budget === 'small') s += {own: 1, ongoing: 1, trial: 0, none: 0}[e.free];
  if (e.std === 'postgres') s += 1; // the most portable choice
  if (e.std === 'sqlite' && runs === 'here') s += 1;
  if (e.limit) s -= 3; // works, but only in a test setup for now: do not put it in the top 3 unless asked for
  return s;
}
// top 3 for the answers (stable order: catalog order breaks ties)
export function topRecords(a, n = 3) { return RECORDS.map((e, i) => [score(e, a), i, e]).filter((x) => x[0] > -99).sort((x, y) => y[0] - x[0] || x[1] - y[1]).slice(0, n).map((x) => x[2]); }
export function topFiles(a, n = 3) { return FILE_STORES.map((e, i) => [score(e, a), i, e]).sort((x, y) => y[0] - x[0] || x[1] - y[1]).slice(0, n).map((x) => x[2]); }

export const recordById = (id) => RECORDS.find((r) => r.id === id);
export const fileById = (id) => FILE_STORES.find((f) => f.id === id);
