# Where the data lives: `DEV backend`

`DEV backend` shows cards for the places a small service usually keeps its data, each fact with the page it came from and the date it was read (2026-11-29). `--all` shows every one. The person picks; never pick for them.

| id | What | Setup through |
|---|---|---|
| `firebase` | Firestore, Authentication, Hosting | Firebase CLI (`firebase login` is theirs) |
| `cloudrun-firestore` | Cloud Run + Firestore in Native mode | gcloud; a billing account must be linked first (theirs) |
| `cloudrun-sql` | Cloud Run + Cloud SQL for PostgreSQL | gcloud; billed from the first hour; the instance is theirs to create |
| `supabase` | Postgres, Storage, Auth | Supabase CLI; the project and its database password are made in the dashboard by them |
| `neon` | serverless Postgres | neonctl |
| `turso` | libSQL (SQLite over HTTP) | Turso CLI |
| `cloudflare-d1` | D1 + R2 | Wrangler |
| `sqlite`, `pglite` | on this computer, no account | nothing to set up |

## `DEV backend setup <id>`

CLI first. The result is one of:

- `local`: nothing to set up; it prints the `add storage` line.
- `install`: the CLI is missing; it prints the official install line and the link. Installing is the person's choice.
- `login`: the CLI is not signed in; it prints the sign-in command (`firebase login`, `gcloud auth login`, `supabase login`, `neon auth`, `turso auth login`, `npx wrangler login`). The person runs it; the browser sign-in is theirs.
- `human`: a step only the person can do (link billing, make the Supabase project, make the Cloud SQL instance), with the console link and the command to run next.
- `plan`: ONE plan: the create commands, then `dev-step env-from` which runs one known read (`neonctl connection-string`, `turso db tokens create`, `supabase projects api-keys --reveal`, the D1 id) and writes the result straight into `.env`. The screen shows names and masks only. Show the plan, wait for yes, approve.

Flags: `--name` (project or database name, from the folder by default), `--project` (use an existing one), `--region`, `--instance` (Cloud SQL). The buyers answer from `setup` picks a region near them when one exists.

After it: `DEV add storage <id>` switches the service to that store (rules or migrations included), then `npm test`.

## Never

- Link a billing account, pick a paid plan, accept terms, or create an organization for them.
- Print a connection string or a token. They carry passwords; they go into `.env` only.
- Change the region of an existing database (most cannot move).
