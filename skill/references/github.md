# GitHub

Read freely: `DEV github status`, `gh pr list`, `gh issue list`, `gh pr view`, `git log`, `git diff`. Every write is a plan.

| Want | Plan | Note |
|---|---|---|
| new repo, ready | `DEV github create <name> --private` (or `--public`) | writes README, `.gitignore`, `.github/workflows/ci.yml` (Node 20/22/24, job `ci-ok`), `.github/dependabot.yml`, `.github/workflows/weekly-check.yml`, `--codeql` adds CodeQL; commits once (never `.env`); ONE plan: `gh repo create` + push |
| new repo only | `DEV github repo-create <name>` | private; `--public` only if the user says public |
| protect main | `DEV github protect` | PRs only, `ci-ok` must pass, no force push, no delete. GitHub may answer 403 on a free private repo (needs Pro) |
| push | `DEV github push` | the current branch; never force; lists the commits that go |
| PR | `DEV github pr --title "..." --body-file pr.md` | draft by default; `--ready` for review |
| issue | `DEV github issue --title "..." --body "..." --label bug` | |
| release | `DEV github release --tag v0.1.0 --notes-file notes.md` | only after the commit is pushed; points at that exact commit |
| merge | `DEV github pr-merge 12` | merges only the PR head the user saw (`--match-head-commit`) |

Then show the plan, wait for the user's yes, `DEV approve <id> --yes --code <code>` (the 6 letters on the plan card: they tie the yes to the plan the user saw).

## Commits
- Small commits, clear messages in the user's words. Use the user's own git identity. No "Co-Authored-By" AI line, no "Generated with" line.
- Before the first push: `DEV check` must be PASS (`.env` not tracked, no keys in code).
- If a key was ever committed, removing the file is not enough: the user must change (roll) that key at the provider.

## Auto-deploy
A `deploy-<host>.yml` made by `DEV deploy <host>` deploys main after the tests pass: the user picked that. Any other workflow that deploys on push: if `check` says `AUTO_DEPLOY`, change the workflow trigger from `push` to `workflow_dispatch`, or disconnect the Git integration in Vercel / Cloud Build, with the user's OK.
