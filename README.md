<p align="center"><img src="docs/banner.jpg" width="100%" alt="DEV, CONNECT AI LAB"></p>

<p align="center">
  <b>CONNECT AI LAB</b> · AI education for everyone · 모두를 위한 AI 교육<br>
  <a href="https://www.youtube.com/@CONNECT-AI-LAB">YouTube: CONNECT AI LAB</a> · <a href="https://www.aicitybuilders.com/vibecoding">Course: Visual Vibe Coding</a> · <a href="README.ko.md">한국어</a>
</p>

# connect-ai-developer

**An AI developer automation agent. Give it one sentence, and it researches how the idea can make money, then makes a service with sign-up, Kakao, Naver and Google login, a pricing page, a database, payments, refunds and legal pages. You pick the backend, the payment provider and the host from cards with today's facts; it connects them, using each provider's own CLI or API first and otherwise your own signed-in browser ([ELDO](https://eldobrowser.com)) for the console work you used to click through by hand. It puts the code on GitHub, deploys it, finds a domain and sets its DNS, and checks on it every week. Payments run in test mode only, nothing changes outside your computer until you say yes, and sign-ins, codes, terms and payments stay yours.**

```bash
npx github:wonseokjung/connect-ai-developer install-skill
```

Paste that line into your agent's chat (Claude Code, Codex, Antigravity, Cursor) and ask it to install. Then open a new chat and say: "Make me a small paid service with Toss test payments." Node.js 20 or newer is all you need. The starter needs no npm packages; pick a cloud database or file store and it adds only that library, at an exact version.

<p align="center"><img src="docs/shots/service.jpg" width="100%" alt="The pricing page and the account page of a service it made"></p>
<p align="center"><sub>A service made by the demo. Left: pricing. Right: orders. A payment with the wrong amount never becomes "paid".</sub></p>

## What it does

| | |
|---|---|
| **You pick, it connects** | `setup` asks four things (what you sell, to whom, budget, where it runs) and shows cards: payments, records, files. Each card has the facts from the provider's own page, the page link and the date it was read. You choose; several payments at once is fine |
| **Payments** | Toss Payments, PortOne, Polar, Paddle, PayPal, Stripe, Lemon Squeezy (closed to new sign-ups, ends 2027-03-31), all in test mode. A built-in mock lets you try the whole flow before you have any key |
| **Backend, your pick** | `backend` shows Firebase, Cloud Run with Firestore or Cloud SQL, Supabase, Neon, Turso, Cloudflare D1 and local, with free tiers and costs as read on their own pages. `backend setup <id>` uses the official CLI: install and sign-in are yours, billing too, then one plan creates the project or database and writes the connection info straight into `.env` |
| **Storage, broad** | 22 places for records and 8 for files, grouped by the standard they speak, so moving within one standard is one line in `.env`: Postgres (PGlite on this computer, your own, Supabase, Neon, Cloud SQL, RDS), MySQL, SQLite and Turso, document and key-value (Firestore, MongoDB / Atlas, Redis / Upstash, Cosmos DB, Azure Table, Cloudflare KV), files (local, Cloudflare R2, Backblaze B2, S3, Supabase Storage, Firebase Storage, Google Cloud Storage, Azure Blob). Built on [unstorage](https://github.com/unjs/unstorage), [db0](https://github.com/unjs/db0), [FlyDrive](https://github.com/flydrive-js/core) and [PGlite](https://github.com/electric-sql/pglite). Firestore and Firebase Storage run against the emulators only, for now |
| **Consoles, in your browser** | `connect toss keys`, `connect kakao redirect`, `connect google client`, `connect polar token` and 15 more: the console opens in ELDO (or Ego Lite), you sign in yourself when it asks (a gold banner), and the kit reads the test keys straight into `.env` without showing them, or fills the webhook, redirect or app form, takes a picture with every key blurred, and stops before Save. Save runs on your yes. Webhooks and products for PayPal, Polar, Paddle and Stripe go through their sandbox APIs, also as plans |
| **Social login** | `login add kakao,naver,google`: the buttons, state and PKCE, accounts found by the provider's own id (never by e-mail alone), and the callback address to register in each console |
| **Refunds and legal pages** | Buyers ask for a refund on their account page; an admin refunds in full or in part through the provider's test API, never more than what is left. `legal` writes terms, privacy and refund policy frames with the law cited for each section; every business fact (name, registration number, address) stays a blank you fill yourself. `legal check` lists the blanks |
| **Revenue research** | `research "one sentence" --competitor <url>`: reads 3 to 5 competitor pages (robots.txt first, 2 seconds apart) and writes one page: what they show, with the address and the time; pricing options marked as estimates; payment fit, costs and legal lines with sources; the next commands. No made-up numbers |
| **Domains** | `domain search` asks the registry itself (RDAP) and shows prices from Porkbun's public API, dated; `domain prices` reads each registrar's page as shown. `domain buy` opens the checkout with the name searched and stops: you pay. `domain dns` sets the records through the Cloudflare or Porkbun API as a plan, or hands you the registrar's DNS page with the exact records, then checks them through public resolvers. `domain email` adds the domain to Resend |
| **An app you already have** | `adopt` reads what your app uses and changes nothing. `adopt payments toss` (or login, legal, db) writes new files under `connect-ai/` on a new local branch, with the wiring steps for your framework. Your own files are never edited |
| **Safe by default** | Firestore and Storage rules deny by default, Postgres tables get Row Level Security, buckets stay private, `.env` templates hold names only. The server sets the price, webhook signatures are checked, a wrong amount is never "paid", a live key stops the server |
| **GitHub** | `github create --private` (or `--public`): README, `.gitignore`, CI on Node 20/22/24, Dependabot, a weekly check, optional CodeQL, one commit without `.env`, then one plan: new repo + push. Branch protection as its own plan |
| **GitHub without the CLI** | No `gh`? Your own browser does it. `github create --private --via cab` fills github.com/new in [ELDO](https://eldobrowser.com) (the browser you are already signed in with; `--via ego` for [Ego Lite](https://lite.ego.app)) and shows you the filled form. Create is clicked only after your yes; then `git push`, and git signs in through your browser (Git Credential Manager), so no token passes through the kit. `github web` reads About, visibility, rules, the newest run of each workflow (pass or fail, with the link), issues, PRs, Dependabot and Pages; `care` uses it. Protect main, Pages on or off, About text: plans. A secret: it fills the name, you paste the value. A visibility change: GitHub asks you to confirm |
| **Deploy** | 13 hosts: Cloud Run, Vercel, Netlify, Cloudflare Pages, Firebase Hosting, Azure Static Web Apps, Azure App Service, AWS Amplify, Fly.io, Railway, Render, Coolify and Dokku on your own server. `deploy` shows the top 3 for your project (free tier, Seoul region, how secrets are set, how to go back). It writes the Dockerfile and a GitHub Actions workflow: once you push it, main deploys only after the tests pass (add yourself as a reviewer on the `production` environment to approve each one). Preview first, rollback as a plan |
| **Weekly care** | `care`: pull, install, test, `npm audit`, the reviewer's check, failed Actions runs, Dependabot, open issues, the live site's `/health`. A report with keys and folder names hidden, and each fix (`care fix`) on a new branch with its tests run, offered as one plan: push + draft PR. A broken CI run: its failed log is saved and a branch opened; once the fix passes the tests, `care pr` plans the push and the draft PR. Merging stays yours |

## It asks before anything leaves your computer

Push, new repo, PR, release, merge and deploy never run straight away. Neither does a console save, a payment API call, a new cloud project or a DNS record. You see a plan first: where it goes, which commit, the exact commands, and for a console form a picture of it filled in. It runs when you say yes.

If any file changes after you saw the plan, the plan will not run. Same after 30 minutes. You get a fresh plan and a fresh question.

## What it never does

- Real payments. Test keys only. Going live is a step you take yourself.
- Sign-ups, logins, passwords, 2FA codes, CAPTCHA, accepting terms, business, ID, bank or card details. In the browser these pages are handed to you with a gold banner and the kit waits. It never tries to get past a site's bot check.
- Showing a key. Keys read from a console go straight into `.env` (owner-only, kept out of git); you see a name and a mask, never the value, not in chat, logs or pictures.
- Paying for anything. A domain checkout, a paid plan, a billing account: the kit opens the page and stops.
- Force push, merging past branch protection, deleting a repo.
- Putting an AI's name on your commits and PRs. They stay in your name, in your words.

## Run it on a schedule (your agent, your computer)

`care` is safe to run unattended: on this computer it pulls (fast-forward only), installs without install scripts, runs your own tests, writes a report into `.connect-ai-dev/care/`, and never pushes, merges or deploys. Ask your own agent to run it weekly, for example a Claude Code scheduled task or a cron line that runs `npx connect-ai-developer care --dir ~/my-service`, and to bring you the report. The kit installs no schedule by itself. The GitHub side already has one: the `weekly-check` workflow opens or updates a report issue every Monday.

## Try it first

```bash
npx github:wonseokjung/connect-ai-developer demo
```

Everything runs on your computer. No account, no key. It makes a service, runs that service's tests (sign-up, mock payment, a forged webhook, a wrong-amount webhook, the same webhook twice, a live key), checks a project with planted mistakes, and finally makes a deploy plan, changes a file, and shows the plan refusing to run.

<!-- team:start -->
## CONNECT AI LAB's AI Agent Team (14) · ELDO Browser

I build AI agents in the open, one by one. Grab the one you need, or browse and hire all 14 with [ELDO Browser](https://eldobrowser.com) and [`wonseokjung/eldo`](https://github.com/wonseokjung/eldo) (`npx github:wonseokjung/eldo`).

<table>
<tr><td width="34%" valign="top"><b>ELDO Browser · Open-Source Hub</b><br><a href="https://eldobrowser.com"><code>eldobrowser.com</code></a> · <a href="https://github.com/wonseokjung/eldo"><code>eldo</code></a></td><td valign="top">The free Browser for AI Agents (Apple Notarized macOS &amp; Windows). Sign in once; AI agents work in isolated gold spaces and hand off auth and payments to you.</td></tr>
<tr><td width="34%" valign="top"><b>AI autonomous company HQ</b><br><a href="https://github.com/wonseokjung/connect-ai-autonomous-company"><code>connect-ai-autonomous-company</code></a></td><td valign="top">Local AI company OS connecting your life, AI agents, automations, and ELDO browser.</td></tr>
<tr><td width="34%" valign="top"><b>Developer AI Agent</b> · <b>this one</b><br><a href="https://github.com/wonseokjung/connect-ai-developer"><code>connect-ai-developer</code></a></td><td valign="top">One sentence in, a service with sign-up, database, test payments, GitHub and deploy plans out.</td></tr>
<tr><td width="34%" valign="top"><b>AI Accounting Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-accountant"><code>connect-ai-accountant</code></a></td><td valign="top">Receipts, 홈택스, card and bank in. A monthly sheet and a package for your tax accountant out.</td></tr>
<tr><td width="34%" valign="top"><b>AI Marketing Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-marketer"><code>connect-ai-marketer</code></a></td><td valign="top">8 AI teammates handling replies, social listening and YouTube uploads 24/7 in your browser.</td></tr>
<tr><td width="34%" valign="top"><b>AI Writing Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-writer"><code>connect-ai-writer</code></a></td><td valign="top">Give it one video or topic; it researches and writes platform posts in your voice, with pictures.</td></tr>
<tr><td width="34%" valign="top"><b>AI Business Analysis Agent</b><br><a href="https://github.com/wonseokjung/reversebusiness"><code>reversebusiness</code></a></td><td valign="top">Give it a website URL, and it breaks down how that business makes money and designs your version.</td></tr>
<tr><td width="34%" valign="top"><b>AI Image Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-image"><code>connect-ai-image</code></a></td><td valign="top">Free-first local ComfyUI + FLUX or logged-in browser image series for every platform.</td></tr>
<tr><td width="34%" valign="top"><b>AI Presentation Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-slides-web"><code>connect-ai-slides-web</code></a></td><td valign="top">Turn a few lines or an old PPT into a motion-first 3D web deck and a real PowerPoint (.pptx) file.</td></tr>
<tr><td width="34%" valign="top"><b>AI Web 3D Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-three"><code>connect-ai-three</code></a></td><td valign="top">Say it, get an interactive Three.js 3D web page and a frame-exact film from one spec.</td></tr>
<tr><td width="34%" valign="top"><b>AI Motion Graphics Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-motion"><code>connect-ai-motion</code></a></td><td valign="top">Give it a few lines of text, and it makes a 16:9 and 9:16 motion graphics video. No footage needed.</td></tr>
<tr><td width="34%" valign="top"><b>AI Video Editing Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-video-motion"><code>connect-ai-video-motion</code></a></td><td valign="top">Give it your video, and it puts 80 body-aware motion graphics in the empty space around you.</td></tr>
<tr><td width="34%" valign="top"><b>AI XR Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-xr"><code>connect-ai-xr</code></a></td><td valign="top">Give it one sentence, and it makes a WebXR app for Meta Quest passthrough AR, VR, and desktop.</td></tr>
<tr><td width="34%" valign="top"><b>AI Product Photo Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-product-photo"><code>connect-ai-product-photo</code></a></td><td valign="top">Drop phone product photos in a folder and get platform-ready studio shots keeping real sharp labels.</td></tr>
<tr><td width="34%" valign="top"><b>AI Localization Agent</b><br><a href="https://github.com/wonseokjung/connect-ai-localizer"><code>connect-ai-localizer</code></a></td><td valign="top">Rewrite your Korean post or subtitles natively for English, Japanese and Spanish in your own voice.</td></tr>
</table>
<!-- team:end -->
---

Every command: `npx github:wonseokjung/connect-ai-developer help`. What the agent follows is in [skill/SKILL.md](skill/SKILL.md).

Source available under MIT with the Commons Clause (free to use, not for resale). Use it, change it, share it, and use it for your own business. The services you make with it are yours, and you can sell those. Do not Sell this tool: do not charge others for a product or service whose value comes entirely or substantially from this tool. See [LICENSE](LICENSE). The open source it is built on (unstorage, db0, FlyDrive, PGlite, GitHub CLI, Dependabot, each host's own CLI and Action, Coolify, Dokku and more), with licences and how each is used, is in [NOTICE.md](NOTICE.md) and `npx connect-ai-developer stack`.

If you want to build tools like this with your own AI agent, I show you how in [Visual Vibe Coding](https://www.aicitybuilders.com/vibecoding).

<table><tr>
<td width="140" valign="top"><img src="docs/brand/jay.jpg" width="128" alt="AI Mentor Jay"></td>
<td valign="top"><b>Made by AI Mentor Jay</b> · CONNECT AI LAB<br>
I build AI agents like this one in the open, one by one, and show how on YouTube and in my course.<br>
<a href="https://www.youtube.com/@CONNECT-AI-LAB">YouTube</a> · <a href="https://www.aicitybuilders.com/vibecoding">Visual Vibe Coding</a> · <a href="https://github.com/wonseokjung">More open source</a></td>
</tr></table>
