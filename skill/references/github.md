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

## Without the GitHub CLI: your browser (CONNECT AI Browser, or Ego Lite)

`DEV github route` first: gh signed in, which browser is here (CONNECT AI Browser first, Ego Lite when cab is not installed), and how `git push` will sign in. `--via cab` or `--via ego` (or `CONNECT_AI_BROWSER=cab|ego`) picks the browser; `--via ego` on older notes still means the browser route. In CONNECT AI Browser the kit is the agent `developer`, each run in a new space of its own.

| Want | Command | What happens |
|---|---|---|
| new repo | `DEV github create <name> --private --via cab` (`--via ego` for Ego Lite; `--owner <org>`, `--description ".."`) | commit as above; the browser fills github.com/new, picture of it on the plan card; approve: same form again, checked, Create repository, `git remote add`, `git push` |
| see it first | `DEV approve <id> --rehearse` | browser steps up to the click that would change GitHub, then stop; git does not run; the plan keeps waiting |
| read everything | `DEV github web` (`--only actions,issues`) | About, visibility, rules, newest run per workflow (pass/FAIL + link), issues, PRs, Dependabot, Pages, secret names; saved for `care` |
| About box | `DEV github web about --description ".." --topics a,b` | plan; topics are only added |
| protect main | `DEV github web protect` | plan; classic rule: PRs (no approvals needed), `ci-ok` once it ran in the last week, no force push, no delete |
| Pages | `DEV github web pages on --folder /docs` / `pages off` | plan; off = GitHub's Unpublish site (GitHub can build it again on the next push unless Source is set to None: say so) |
| visibility | `DEV github web visibility public` | plan with a loud warning; the page is handed to the user, GitHub asks THEM to confirm |
| a secret | `DEV github web secret VERCEL_TOKEN` | not a plan: name filled, page handed over, the user pastes the value and clicks Add secret |
| no git sign-in, tiny project | `DEV github upload` | plan; the committed files only, top folder only (files in folders go with git push), one commit; refused above 100 files or 25 MB |
| weekly care without gh | `DEV care --via cab` (or `--via ego`) | Actions, issues, Dependabot read in the browser |

`git push` sign-in, best first: Git Credential Manager (the browser opens once, the user signs in), gh as git's helper, a saved keychain login, an SSH key. The kit reads only the helper names, never a token.

Never: type a password, a 2FA code or a token; claim, take over or close a task space the kit did not make; click GitHub's own confirmation for a visibility change; read a secret's value.

Browser steps that change GitHub (`ego-step ...` on a plan card) run only from `approve`, for the plan being run; called directly they refuse. `--code` is exactly the 6 letters on the card.
