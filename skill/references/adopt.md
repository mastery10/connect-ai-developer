# An app the person already has: `DEV adopt`

`DEV adopt` (in their project, or `--dir`) reads, changes nothing: the language and framework, the auth library, the database client, payment SDKs already in use, the hosting files, and what is missing (payments, social login, legal pages, a database).

`DEV adopt payments toss,polar` / `adopt login kakao,naver` / `adopt legal` / `adopt db neon`:

1. In a git repository, from a clean working tree only (uncommitted changes: it stops and asks to commit or stash). It switches to a local branch `connect-ai/add-<what>`.
2. New files only, under `connect-ai/` (the kit's payment, login, legal or database code for what the app uses, plus `connect-ai/INTEGRATE.md` with the wiring steps for this framework). Nothing of theirs is edited; a file that already exists is not overwritten, and a `connect-ai/` folder the kit did not make is left alone.
3. `connect-ai/<what>.env.example` (names only) and the next commands: `connect <provider> keys`, `keys`, `check`, and the `git add connect-ai && git commit` line for that branch.
4. The person (or you, with their OK) wires the routes in by following `connect-ai/INTEGRATE.md`, then `npm test` and `DEV check`. Pushing that branch is a plan like any other.

Rules: never rewrite their auth or database layer; never remove their code; payments still test mode only; the server still decides the amount (rule 5).
