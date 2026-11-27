# Database

`lib/store.mjs` gives one small interface (`get`, `put`, `find`, `list`, `del`) over four back ends. Tables: `users`, `sessions`, `orders`, `events`.

| DB | When | Setup |
|---|---|---|
| `json` | learning, one person, this computer | nothing; `data/db.json` (in `.gitignore`) |
| `sqlite` | one server with a disk | Node 22.13+; `data/db.sqlite`. On an older Node the service opens with the file store and prints why (deployed, it stops instead); the first SQLite run later brings the file's rows over once. Back it up; on Cloud Run the disk is not kept between restarts, so use Firestore or Supabase there |
| `firestore` | Google Cloud / Firebase users | `firebase emulators:start` (port 8080). The kit talks to the emulator over REST. `firestore.rules` denies everything except a user reading their own user document and orders |
| `supabase` | Postgres, SQL, dashboards | `supabase start`; `supabase db reset` runs `supabase/migrations/0001_init.sql`. RLS is on with no policies, so the browser's anon key can read nothing. The server uses the service-role key from `.env`; it never goes into a page or a `NEXT_PUBLIC_` variable |

## Going from the emulator to a real Firebase project
The user creates the project and logs in (`firebase login`). On the server use the Firebase Admin SDK with the platform's own identity (Cloud Run service account), not a key file in the folder. Publish rules with `DEV deploy firebase-rules --project <id>` (a plan). For every other store, see `storage.md`.

## Rules
- Deny by default. Open one thing at a time, for one page that needs it, and say it to the user.
- Never store full card numbers, passwords in plain text, or keys in the database. Passwords are scrypt hashes; session tokens are stored hashed.
