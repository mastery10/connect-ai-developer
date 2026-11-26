<p align="center"><img src="docs/banner.jpg" width="100%" alt="DEV, CONNECT AI LAB"></p>

<p align="center">
  <b>CONNECT AI LAB</b> · AI education for everyone · 모두를 위한 AI 교육<br>
  <a href="https://www.youtube.com/@CONNECT-AI-LAB">YouTube: CONNECT AI LAB</a> · <a href="https://www.aicitybuilders.com/vibecoding">Course: Visual Vibe Coding</a> · <a href="README.ko.md">한국어</a>
</p>

# connect-ai-developer

**An AI developer employee. Give it one sentence, and it makes a service with sign-up, log-in, a pricing page, a database and payments. Payments run in test mode only, and nothing goes to GitHub or a server until you say yes.**

```bash
npx github:wonseokjung/connect-ai-developer install-skill
```

Paste that line into your agent's chat (Claude Code, Codex, Antigravity, Cursor) and ask it to install. Then open a new chat and say: "Make me a small paid service with Toss test payments." Node.js 20 or newer is all you need. No npm packages.

<p align="center"><img src="docs/shots/service.jpg" width="100%" alt="The pricing page and the account page of a service it made"></p>
<p align="center"><sub>A service made by the demo. Left: pricing. Right: orders. A payment with the wrong amount never becomes "paid".</sub></p>

## What it does

| | |
|---|---|
| **The service** | Home, pricing, sign-up, log-in and an account page, ready. `npm start` and it opens; nothing to install |
| **Payments** | Toss Payments, Polar, PayPal, Stripe, Lemon Squeezy, all in test mode. A built-in mock lets you try the whole flow before you have any key |
| **Payment safety** | The server sets the price. Webhook signatures are checked, each event counts once, and a wrong amount is never marked paid. With a live key in `.env` the server will not even start. With a test key still missing, it opens on this computer with the mock payment and says which key to paste |
| **Database** | A local file, SQLite, Firestore (emulator) or Supabase. Everything starts closed. SQLite needs Node 22.13+; on an older Node the service saves to the file instead and says so |
| **Check** | Looks at the project like a reviewer before it leaves your computer: live keys, `.env` in git, open database rules, secrets in the page, deploy-on-push |
| **GitHub** | New private repo, push, draft PR, issue, release, merge |
| **Deploy** | Cloud Run, Vercel, Azure Static Web Apps, Firestore rules. Preview first |
| **Providers** | Fees with a link to each provider's own pricing page. Korean cards in 원: start with Toss. Digital products to the world: start with Polar |

## It asks before anything leaves your computer

Push, new repo, PR, release, merge and deploy never run straight away. You see a plan first: where it goes, which commit, the exact commands. It runs when you say yes.

If any file changes after you saw the plan, the plan will not run. Same after 30 minutes. You get a fresh plan and a fresh question.

## What it never does

- Real payments. Test keys only. Going live is a step you take yourself.
- Sign-ups, logins, typing keys. You paste your keys into `.env` yourself; they never go into chat or code.
- Force push, merging past branch protection, deleting a repo.
- Putting an AI's name on your commits and PRs. They stay in your name, in your words.

## Try it first

```bash
npx github:wonseokjung/connect-ai-developer demo
```

Everything runs on your computer. No account, no key. It makes a service, runs that service's tests (sign-up, mock payment, a forged webhook, a wrong-amount webhook, the same webhook twice, a live key), checks a project with planted mistakes, and finally makes a deploy plan, changes a file, and shows the plan refusing to run.

<!-- team:start -->
## CONNECT AI LAB's AI employees

I'm building AI employees one by one, in the open. Grab the one you need first.

<table>
<tr><td width="34%" valign="top"><b>Business analyst</b><br><a href="https://github.com/wonseokjung/reversebusiness"><code>reversebusiness</code></a></td><td valign="top">Give it a website, and it breaks down how that business makes money.</td></tr>
<tr><td width="34%" valign="top"><b>Video editor</b><br><a href="https://github.com/wonseokjung/connect-ai-video-motion"><code>connect-ai-video-motion</code></a></td><td valign="top">Give it your video, and it puts motion graphics in the empty space around you.</td></tr>
<tr><td width="34%" valign="top"><b>Motion designer</b><br><a href="https://github.com/wonseokjung/connect-ai-motion"><code>connect-ai-motion</code></a></td><td valign="top">Give it a few lines of text, and it makes a motion graphics video. No footage needed.</td></tr>
<tr><td width="34%" valign="top"><b>Marketing team</b><br><a href="https://github.com/wonseokjung/connect-ai-marketer"><code>connect-ai-marketer</code></a></td><td valign="top">Replies, social listening and uploads, 24/7 in your own browser.</td></tr>
<tr><td width="34%" valign="top"><b>Writer</b><br><a href="https://github.com/wonseokjung/connect-ai-writer"><code>connect-ai-writer</code></a></td><td valign="top">Give it one video, and it writes a post for every platform in your voice, with pictures.</td></tr>
<tr><td width="34%" valign="top"><b>XR developer</b><br><a href="https://github.com/wonseokjung/connect-ai-xr"><code>connect-ai-xr</code></a></td><td valign="top">Give it one sentence, and it makes an XR app that opens on Meta Quest, and on any computer or phone.</td></tr>
<tr><td width="34%" valign="top"><b>Admin + bookkeeping</b><br><a href="https://github.com/wonseokjung/connect-ai-accountant"><code>connect-ai-accountant</code></a></td><td valign="top">Receipts, 홈택스, card and bank in. A monthly sheet and a package for your tax accountant out.</td></tr>
<tr><td width="34%" valign="top"><b>Developer</b> · <b>this one</b><br><a href="https://github.com/wonseokjung/connect-ai-developer"><code>connect-ai-developer</code></a></td><td valign="top">One sentence in, a service with sign-up, a database and test payments out. Push and deploy only when you say yes.</td></tr>
</table>
<!-- team:end -->
---

Every command: `npx github:wonseokjung/connect-ai-developer help`. What the agent follows is in [skill/SKILL.md](skill/SKILL.md).

Source available under MIT with the Commons Clause (free to use, not for resale). Use it, change it, share it, and use it for your own business. The services you make with it are yours, and you can sell those. Do not Sell this tool: do not charge others for a product or service whose value comes entirely or substantially from this tool. See [LICENSE](LICENSE). The open source it works with (GitHub CLI, Next.js, Better Auth, Firebase CLI, Supabase CLI, Vercel CLI, Stripe CLI) and how is in [NOTICE.md](NOTICE.md).

If you want to build tools like this with your own AI agent, I show you how in [Visual Vibe Coding](https://www.aicitybuilders.com/vibecoding).

<table><tr>
<td width="140" valign="top"><img src="docs/brand/jay.jpg" width="128" alt="AI Mentor Jay"></td>
<td valign="top"><b>Made by AI Mentor Jay</b> · CONNECT AI LAB<br>
I build AI employees like this one in the open, one by one, and show how on YouTube and in my course.<br>
<a href="https://www.youtube.com/@CONNECT-AI-LAB">YouTube</a> · <a href="https://www.aicitybuilders.com/vibecoding">Visual Vibe Coding</a> · <a href="https://github.com/wonseokjung">More open source</a></td>
</tr></table>
