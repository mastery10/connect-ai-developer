// File storage (uploads), one small interface for many places:
//   local     a folder on this computer: data/uploads (default; nothing to install)
//   firebase  Cloud Storage for Firebase, against the Storage emulator (FIREBASE_STORAGE_EMULATOR_HOST) for local work
//   supabase  Supabase Storage with the service-role key, server side only (private bucket)
//   s3        any S3-compatible storage: Cloudflare R2, AWS S3, Backblaze B2, Supabase Storage (S3), through FlyDrive
//   gcs       Google Cloud Storage / a real Firebase Storage bucket, through FlyDrive
//   azure     Azure Blob Storage, through unstorage
// put(key, bytes, type) / get(key) -> {bytes, type} | null / del(key). Keys look like uploads/<user>/<id>.
// The browser never talks to the storage directly: the server checks who you are, then reads or writes.
import fs from 'node:fs';
import path from 'node:path';
import {lib} from './adapters.mjs';

export const FILE_KINDS = ['local', 'firebase', 'supabase', 's3', 'gcs', 'azure'];
const okKey = (k) => { if (!/^[\w-]+(\/[\w.-]+)*$/.test(k) || k.includes('..')) throw new Error('bad file key'); return k; };

export async function openFiles(kind = 'local', {dir = process.cwd(), env = process.env, fetch: f = globalThis.fetch} = {}) {
  if (kind === 'local') return localFiles(path.join(dir, 'data', 'uploads'));
  if (kind === 'firebase') return firebaseFiles(env, f);
  if (kind === 'supabase') return supabaseFiles(env, f);
  if (kind === 's3') return s3Files(env);
  if (kind === 'gcs') return gcsFiles(env);
  if (kind === 'azure') return azureFiles(env);
  throw new Error(`unknown FILES "${kind}": ${FILE_KINDS.join(', ')}`);
}

export function localFiles(root) {
  const at = (k) => path.join(root, ...okKey(k).split('/'));
  return {
    kind: 'local',
    async put(key, bytes, type) { const p = at(key); fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p, bytes); fs.writeFileSync(p + '.type', type); },
    async get(key) { const p = at(key); if (!fs.existsSync(p)) return null; return {bytes: fs.readFileSync(p), type: fs.existsSync(p + '.type') ? fs.readFileSync(p + '.type', 'utf8') : 'application/octet-stream'}; },
    async del(key) { const p = at(key); fs.rmSync(p, {force: true}); fs.rmSync(p + '.type', {force: true}); },
  };
}

// The Storage emulator speaks the Cloud Storage JSON API. For a real project, use firebase-admin on the server
// (it signs in with the service identity); this starter does not hold a Google key.
export function firebaseFiles(env, f) {
  const host = env.FIREBASE_STORAGE_EMULATOR_HOST;
  if (!host) throw new Error('FILES=firebase runs against the Storage emulator here: set FIREBASE_STORAGE_EMULATOR_HOST (firebase emulators:start). For a real project use firebase-admin (see the skill reference storage.md).');
  const bucket = env.FIREBASE_STORAGE_BUCKET || `${env.FIREBASE_PROJECT_ID || 'demo-local'}.appspot.com`;
  const H = {Authorization: 'Bearer owner'}; // the emulator's admin token
  const obj = (k) => `http://${host}/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(okKey(k))}`;
  return {
    kind: 'firebase',
    async put(key, bytes, type) { const r = await f(`http://${host}/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(okKey(key))}`, {method: 'POST', headers: {...H, 'Content-Type': type}, body: bytes}); if (!r.ok) throw new Error('Storage ' + r.status); },
    async get(key) { const r = await f(obj(key) + '?alt=media', {headers: H}); if (r.status === 404) return null; if (!r.ok) throw new Error('Storage ' + r.status); return {bytes: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') || 'application/octet-stream'}; },
    async del(key) { const r = await f(obj(key), {method: 'DELETE', headers: H}); if (!r.ok && r.status !== 404) throw new Error('Storage ' + r.status); },
  };
}

export function supabaseFiles(env, f) {
  const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY, bucket = env.SUPABASE_BUCKET || 'uploads';
  if (!url || !key) throw new Error('FILES=supabase needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (server side only; local: supabase start).');
  const H = {apikey: key, Authorization: `Bearer ${key}`};
  const obj = (k) => `${url.replace(/\/$/, '')}/storage/v1/object/${encodeURIComponent(bucket)}/${okKey(k)}`;
  return {
    kind: 'supabase',
    async put(k, bytes, type) { const r = await f(obj(k), {method: 'POST', headers: {...H, 'Content-Type': type, 'x-upsert': 'false'}, body: bytes}); if (!r.ok) throw new Error('Supabase Storage ' + r.status + ' ' + (await r.text()).slice(0, 200)); },
    async get(k) { const r = await f(obj(k), {headers: H}); if (r.status === 404 || r.status === 400) return null; if (!r.ok) throw new Error('Supabase Storage ' + r.status); return {bytes: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') || 'application/octet-stream'}; },
    async del(k) { const r = await f(obj(k), {method: 'DELETE', headers: H}); if (!r.ok && r.status !== 404) throw new Error('Supabase Storage ' + r.status); },
  };
}

// ---- S3-compatible and Google Cloud Storage through FlyDrive (MIT), Azure Blob through unstorage (MIT) ----
// R2: S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com, S3_REGION=auto. B2: https://s3.<region>.backblazeb2.com.
// Supabase Storage (S3): https://<project>.storage.supabase.co/storage/v1/s3. AWS: leave S3_ENDPOINT empty, set S3_REGION.
const flyFiles = (kind, disk) => ({
  kind, disk,
  async put(k, bytes, type) { await disk.put(okKey(k), bytes, {contentType: type}); },
  async get(k) { k = okKey(k); if (!(await disk.exists(k))) return null; const [bytes, meta] = await Promise.all([disk.getBytes(k), disk.getMetaData(k)]); return {bytes: Buffer.from(bytes), type: meta.contentType || 'application/octet-stream'}; },
  async del(k) { await disk.delete(okKey(k)); },
  // a link that works for a few minutes without the key (a download link for the owner)
  async link(k, expiresIn = '5m') { return disk.getSignedUrl(okKey(k), {expiresIn}); },
});

export async function s3Files(env, {client} = {}) {
  const need = ['S3_BUCKET', ...(client ? [] : ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])].filter((k) => !env[k]);
  if (need.length) throw new Error(`FILES=s3 needs ${need.join(', ')} in .env (R2: S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com, S3_REGION=auto).`);
  const {Disk} = await lib('flydrive');
  const {S3Driver} = await lib('flydrive/drivers/s3');
  const cfg = client ? {client} : {credentials: {accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY}, region: env.S3_REGION || 'auto', ...(env.S3_ENDPOINT ? {endpoint: env.S3_ENDPOINT, forcePathStyle: env.S3_PATH_STYLE !== '0'} : {})};
  // private files; R2 and B2 have no ACLs, so FlyDrive is told not to send them
  return flyFiles('s3', new Disk(new S3Driver({...cfg, bucket: env.S3_BUCKET, visibility: 'private', supportsACL: false})));
}

// Google Cloud Storage, and the bucket of a real Firebase project. It signs in with the server's Google identity
// (on Cloud Run: the service account; on your computer: gcloud auth application-default login). No key in .env.
export async function gcsFiles(env, {storage} = {}) {
  if (!env.GCS_BUCKET) throw new Error('FILES=gcs needs GCS_BUCKET in .env (Firebase: <project>.firebasestorage.app).');
  const {Disk} = await lib('flydrive');
  const {GCSDriver} = await lib('flydrive/drivers/gcs');
  return flyFiles('gcs', new Disk(new GCSDriver({...(storage ? {storage} : {projectId: env.GOOGLE_CLOUD_PROJECT || undefined}), bucket: env.GCS_BUCKET, visibility: 'private', usingUniformAcl: true})));
}

export async function azureFiles(env, {driver} = {}) {
  const need = driver ? [] : ['AZURE_STORAGE_ACCOUNT', 'AZURE_STORAGE_KEY'].filter((k) => !env[k]);
  if (need.length) throw new Error(`FILES=azure needs ${need.join(', ')} in .env (container: AZURE_BLOB_CONTAINER, default uploads).`);
  const {createStorage} = await lib('unstorage');
  const d = driver || (await lib('unstorage/drivers/azure-storage-blob')).default(azureBlobOptions(env));
  const s = createStorage({driver: d});
  const id = (k) => okKey(k).replace(/\//g, ':');
  return {
    kind: 'azure', storage: s,
    async put(k, bytes, type) { await s.setItemRaw(id(k), bytes); await s.setMeta(id(k), {type}); },
    async get(k) { const raw = await s.getItemRaw(id(k)); if (raw == null) return null; const meta = await s.getMeta(id(k)).catch(() => ({})); return {bytes: Buffer.from(raw), type: meta.type || 'application/octet-stream'}; },
    async del(k) { await s.removeItem(id(k), {removeMeta: true}); },
  };
}
export const azureBlobOptions = (env) => ({accountName: env.AZURE_STORAGE_ACCOUNT, accountKey: env.AZURE_STORAGE_KEY, containerName: env.AZURE_BLOB_CONTAINER || 'uploads'});

// ---- uploads from a form (multipart/form-data), no packages ----
export const ALLOWED = {'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'application/pdf': '.pdf', 'text/plain': '.txt'};
export const MAX_BYTES = 5 * 1024 * 1024;
export function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!m) throw new Error('not a file upload');
  const b = Buffer.from('--' + (m[1] || m[2]));
  const fields = {}, files = [];
  let i = buf.indexOf(b);
  while (i >= 0) {
    const start = i + b.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    const next = buf.indexOf(b, start);
    if (next < 0) break;
    const part = buf.slice(start + 2, next - 2); // skip CRLF after the boundary and before the next one
    const sep = part.indexOf('\r\n\r\n');
    if (sep > 0) {
      const head = part.slice(0, sep).toString('utf8'), body = part.slice(sep + 4);
      const name = /name="([^"]*)"/i.exec(head)?.[1];
      const filename = /filename="([^"]*)"/i.exec(head)?.[1];
      const type = /content-type:\s*([^\r\n;]+)/i.exec(head)?.[1]?.trim().toLowerCase();
      if (filename !== undefined) files.push({field: name, filename, type, bytes: body});
      else if (name) fields[name] = body.toString('utf8');
    }
    i = next;
  }
  return {fields, files};
}
// what the first bytes say, so a renamed file cannot pass as an image
export function sniff(bytes) {
  if (bytes.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.slice(0, 4).toString() === 'RIFF' && bytes.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (bytes.slice(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (!bytes.includes(0)) return 'text/plain';
  return null;
}
