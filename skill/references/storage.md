# Storage: records and files

The person picks from the card (`DEV setup ...` or `DEV compare storage --all`). Grouped by standard, so moving later is one `.env` line.

| Standard | .env | Library (added to the service at an exact version) | Places |
|---|---|---|---|
| Postgres | `DB=sql`, `DATABASE_URL=postgres://...` or `pglite:./data/pg` | db0 + pg / PGlite | PGlite (this computer), your own, Supabase, Neon, Cloud SQL, RDS, Azure Database for PostgreSQL |
| MySQL | `DB=sql`, `DATABASE_URL=mysql://...` | db0 + mysql2 | your own, Cloud SQL, RDS |
| SQLite | `DB=sqlite` (Node 22.13+), or `DB=sql` + `libsql://` | built in / db0 + libsql | this computer, Turso |
| document / key-value | `DB=kv`, `KV_DRIVER=fs|redis|upstash|mongodb|azure-cosmos|azure-table|cloudflare-kv` | unstorage + driver | a folder, Redis/Valkey, Upstash, MongoDB / Atlas, Cosmos DB, Azure Table, Cloudflare KV |
| Firestore | `DB=firestore` | none (REST to the emulator) | Firebase |
| Supabase | `DB=supabase`, `FILES=supabase` | none (REST) | Supabase (RLS on, private bucket) |
| S3 files | `FILES=s3`, `S3_ENDPOINT`, `S3_BUCKET`, key pair | FlyDrive + AWS SDK | Cloudflare R2 (`S3_REGION=auto`), Backblaze B2, AWS S3, Supabase S3 |
| other files | `FILES=gcs|azure|firebase|local` | FlyDrive / unstorage | Google Cloud Storage, Azure Blob, Firebase Storage emulator, data/uploads |

Compare only (not connected yet): Azure SQL (T-SQL), DynamoDB, Cloudflare D1 (Worker binding), PocketBase, Appwrite.

## Safety the kit sets up
- SQL tables: `migrations/0001_init.<dialect>.sql`; Postgres tables get Row Level Security with no policies (only the server, as owner, reads and writes). The service also creates them on start (IF NOT EXISTS).
- Firestore / Storage rules deny by default; buckets private; uploads go through the server (owner check, type by first bytes, 5 MB limit).
- `.env` gets names with empty values; the user pastes keys. Google and Azure prefer the server's own identity over a key file.
- `find` on `DB=kv` reads the whole table: fine for thousands of rows, past that pick SQL.

## Tested here
Real: SQLite (Node 22.13+), PGlite (Postgres), unstorage on a folder, local files. With fakes: S3 (a fake client; presigned links signed offline), Azure Blob (unstorage memory driver), Firestore / Supabase (fake fetch). Real clouds need the user's account and keys.
