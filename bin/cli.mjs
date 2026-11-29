#!/usr/bin/env node
// connect-ai-developer: the AI developer agent of CONNECT AI LAB.
// Makes a service with accounts, a database and payments in test mode; checks it like a reviewer;
// and handles GitHub and deploys as plans that run only when you approve them.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {KIT, KIT_NAME, VERSION} from '../lib/name.mjs';
import {banner, gold, dimmed, white, soft, para, red} from '../lib/banner.mjs';
import {redact} from '../lib/privacy.mjs';
import {label as browserLabel} from '../lib/ego.mjs';

// --name=value works the same as --name value
const argv = process.argv.slice(2).flatMap((a) => (/^--[\w-]+=/.test(a) ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a]));
const VALUE_FLAGS = ['db', 'pay', 'payments', 'name', 'currency', 'title', 'body', 'body-file', 'base', 'tag', 'notes', 'notes-file', 'label', 'branch', 'service', 'region', 'project', 'out', 'agent', 'dir', 'stack', 'description', 'method', 'sell', 'buyers', 'storage', 'files', 'since', 'report', 'budget', 'runs', 'records', 'target', 'url', 'image', 'version-id', 'to', 'app-id', 'code', 'via', 'owner', 'repo', 'topics', 'folder', 'only',
  'uri', 'site', 'app', 'client', 'domain', 'preset', 'host', 'value', 'type', 'priority', 'provider', 'registrar', 'registrars', 'competitor', 'competitors', 'market', 'sells', 'who', 'tlds', 'at', 'instance', 'interval', 'plans', 'tax-category', 'login'];
const flag = (n) => argv.includes('--' + n);
const opt = (n, d = null) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
// every value of a flag given more than once (--competitor a --competitor b)
const opts = (n) => argv.flatMap((a, i) => (a === '--' + n && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? [argv[i + 1]] : []));
const pos = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--') && VALUE_FLAGS.includes(argv[i - 1].slice(2))));
const cmd = flag('help') || argv.includes('-h') ? 'help' : flag('version') || argv.includes('-v') ? 'version' : pos[0] || 'help';
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? redact(x) : x)));
const here = () => path.resolve(opt('dir') && !['install-skill', 'remove-skill'].includes(cmd) ? opt('dir') : '.');
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
// a path to show: relative when it is under here, else as is (the home folder becomes ~ on screen)
const near = (p) => { const r = path.relative(process.cwd(), p); return !r ? '.' : r.startsWith('..') ? p : r; };
const q = (p) => (/[\s"'$`\\]/.test(p) ? JSON.stringify(p) : p);
// how hints spell the command: npx connect-ai-developer, or your own alias (CONNECT_AI_CMD=dev)
const CMD = process.env.CONNECT_AI_CMD || `npx ${KIT_NAME}`;
const textOpt = (n) => opt(n + '-file') ? fs.readFileSync(opt(n + '-file'), 'utf8') : opt(n, '');

function hello() {
  log(banner());
  log('  ' + white('Your AI developer.') + '  ' + gold('A web service with test payments, a database, GitHub and deploys.'));
  log('  ' + gold('GitHub and deploys run only after your OK.') + dimmed('   개발 AI 에이전트'));
  log('');
}

const HELP = `
  npx ${KIT_NAME} demo                          try it on this computer: a service, its tests, check, the approval gate
  npx ${KIT_NAME} setup                         four questions, then YOU pick payments, records and files from cards with sources
        --sell digital|subscription|physical|service  --buyers korea|world|both
        --budget free|small|any  --runs here|google|azure|aws|cloudflare|vercel|self       (show what fits)
        setup <folder> --pay toss,polar --records pglite --files r2      (make or change the service)
  npx ${KIT_NAME} compare [payments|storage] [--all]   the cards, nothing chosen (--all: every option, 22 + 8 stores)
  npx ${KIT_NAME} new <folder>                  a service with sign-up, pricing, dashboard and payments in test mode
        --db json|sqlite|firestore|supabase|sql|kv   --files local|firebase|supabase|s3|gcs|azure   --stack next (Next.js plan)
        --records <id> [--files <id>]   a pick from the storage cards (pglite, neon, supabase, r2 ... see compare storage --all)
        --pay mock,toss,polar,paddle,paypal,stripe,lemonsqueezy
  npx ${KIT_NAME} add payments <ids>            add providers to a service (puts empty key lines in .env)
  npx ${KIT_NAME} add db <kind>                 switch the database (rules / migration files included)
  npx ${KIT_NAME} add storage <id> [--files <id>]  records + files: local, firebase, supabase, r2, or any id from compare --all
  npx ${KIT_NAME} keys                          which keys are set, test or live, what is missing (values never shown)
  npx ${KIT_NAME} check                         live keys, .env in git, open DB rules, tables without RLS, secrets in the page ...
  npx ${KIT_NAME} providers                     payment providers: fits, public fees with sources, test mode
  npx ${KIT_NAME} stack                         the open source it works with, and licenses

  npx ${KIT_NAME} github status                 login, branch, remote, open PRs (reads only)
  npx ${KIT_NAME} github create <name> --private|--public   README, .gitignore, CI, Dependabot, weekly check;
                                                then ONE plan: new repo + first push (--codeql adds CodeQL)
        --via cab   in your browser (ELDO; --via ego for Ego Lite), no GitHub CLI needed: fills github.com/new, shows it, Create only on yes
        --via gh    the GitHub CLI   (default: gh when it is signed in, else your browser)   --owner <org>  --description ".."
  npx ${KIT_NAME} github route                  gh, your browser, and how git push signs in (Git Credential Manager, keychain, ssh)
  npx ${KIT_NAME} github web                    read GitHub in your browser: About, visibility, rules, Actions (pass/fail + link),
                                                issues, PRs, Dependabot, Pages, secret names. Nothing changes
  npx ${KIT_NAME} github web about --description ".." --topics a,b    plan: the About box
  npx ${KIT_NAME} github web protect            plan: a rule for main in the browser (PRs, CI, no force push)
  npx ${KIT_NAME} github web pages on|off       plan: GitHub Pages (--branch main --folder / or /docs)
  npx ${KIT_NAME} github web visibility public|private   plan with a loud warning; GitHub asks YOU to confirm
  npx ${KIT_NAME} github web secret NAME        opens New secret with the name filled; you paste the value
  npx ${KIT_NAME} github upload                 plan: tiny project with no git sign-in, upload in the browser (100 files, 25 MB)
  npx ${KIT_NAME} github protect                plan: protect main (PRs only, CI must pass, no force push)
  npx ${KIT_NAME} github repo-create <name>     plan: new PRIVATE repo only (--public to make it public)
  npx ${KIT_NAME} github push                   plan: push this branch (never force)
  npx ${KIT_NAME} github pr --title "..."       plan: draft PR (--body / --body-file, --base main, --ready)
  npx ${KIT_NAME} github issue --title "..."    plan: new issue (--body, --label)
  npx ${KIT_NAME} github release --tag v0.1.0   plan: release on the pushed commit (--notes / --notes-file)
  npx ${KIT_NAME} github pr-merge <number>      plan: merge only that exact PR head (--method squash|merge|rebase)
  npx ${KIT_NAME} deploy                        the top 3 hosts for this project, with facts and sources (--all: all 13)
  npx ${KIT_NAME} deploy <host>                 Dockerfile + GitHub Actions deploy workflow, then a PREVIEW plan
        hosts: cloudrun vercel netlify cloudflare firebase swa azure-app amplify fly railway render coolify dokku
        --prod  --public  --project  --region  (firebase-rules: publish firestore.rules)
  npx ${KIT_NAME} deploy rollback <host> --to <version>   plan: back to an earlier version

  npx ${KIT_NAME} care                          the weekly check: pull, install, test, npm audit, failed Actions runs (gh, or --via ego),
                                                open issues; a health report, and fixes as branch + PR plans
  npx ${KIT_NAME} care fix <n>                  make fix n on a new local branch, then plan its push + draft PR
  npx ${KIT_NAME} care url <https://...>        the deployed address; care checks its /health each time
  npx ${KIT_NAME} care pr                       after a CI fix on its care/ci-* branch: tests, then plan push + draft PR

  npx ${KIT_NAME} pending                       plans waiting for you
  npx ${KIT_NAME} approve <id>                  run that plan, if nothing changed since you saw it (30 min)
        --rehearse   browser and API steps only, up to the change (a click, a POST); then stop (for a first look or a shoot)
  npx ${KIT_NAME} reject <id>                   drop it

  npx ${KIT_NAME} backend [--all]               where the data lives: Firebase, Cloud Run + Firestore or Cloud SQL, Supabase, Neon,
                                                Turso, Cloudflare D1, or local (SQLite, PGlite): facts with sources, you pick
  npx ${KIT_NAME} backend setup <id>            CLI first (the sign-in is yours), then a plan; connection info goes into .env
  npx ${KIT_NAME} connect [provider] [what]     the consoles you used to click through by hand, in your browser (ELDO):
        connect toss keys | toss webhook        test keys into .env (never shown); the webhook form filled, saved on your OK
        connect kakao keys|redirect|on|app   naver app|keys|callback   google client|redirect
        connect paypal keys|app|webhook   polar token|webhook|products   paddle key|webhook|products   stripe keys|webhook|listen
        connect portone keys   cloudflare token --domain <d>   resend key
                                                sign-in, codes, terms, business facts and payments: the gold banner, yours
  npx ${KIT_NAME} login add kakao,naver,google  social login in the service: .env lines and the callback addresses to register
  npx ${KIT_NAME} legal [--market korea|world|both]   terms, privacy and refund page frames with the law cited; every business
                                                fact is a blank you fill (never invented). legal check lists the blanks
  npx ${KIT_NAME} research "one sentence" --competitor <url> (3 to 5)   a one-page revenue plan: competitors as read,
                                                pricing ideas marked as estimates, payment fit, costs, legal, sources
  npx ${KIT_NAME} domain search <name>          free or taken (RDAP) with prices read from the registrar API, dated
  npx ${KIT_NAME} domain prices|buy <name.tld>  prices as each registrar shows them; buy opens the checkout and STOPS: you pay
  npx ${KIT_NAME} domain dns <name.tld> --preset github-pages|vercel|cloudrun|firebase|custom   plan: records + check
  npx ${KIT_NAME} domain email <name.tld>       plan: the domain in Resend and its DNS records
  npx ${KIT_NAME} adopt [payments|login|legal|db] [ids]   an app you already have: what it uses, then new files under
                                                connect-ai/ on a new branch and the wiring steps; nothing of yours is edited

  npx ${KIT_NAME} install-skill                 add the agent skill (Claude Code, Codex, Antigravity, Cursor, Gemini)
  npx ${KIT_NAME} doctor                        Node, git, gh, Stripe / Firebase / Supabase / Vercel / gcloud CLIs, skill

  --dir <project>   work on that folder instead of the current one
  --show            print your home folder, user name and GitHub account as they are (hidden by default)
  CONNECT_AI_CMD=dev   hints use your alias instead of npx ${KIT_NAME}
`;

// the store you picked added packages (db0, PGlite, FlyDrive ...): they need one npm install first
const needsInstall = (d) => { try { const p = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')); return Object.keys(p.dependencies || {}).length > 0 && !fs.existsSync(path.join(d, 'node_modules')); } catch { return false; } };

async function confirm(plan, yes, code, hash) {
  if (yes) {
    // --yes alone is not enough: the code on the plan card ties the yes to the exact plan the person saw
    if (!code) { log(`\n  Not run: --yes needs --code (the 6 letters on the plan card), so the yes is for the plan the user saw.`); return false; }
    if (!/^[0-9a-f]{6}$/i.test(String(code)) || !hash.startsWith(String(code).toLowerCase())) { log(`\n  Not run: code ${code} is not this plan's code. Show the user the plan again.`); return false; }
    return true;
  }
  if (!process.stdin.isTTY) { log(`\n  Not run: approve needs you. Type it in your terminal, or (in an agent chat) say yes and the agent adds --yes --code <code>.`); return false; }
  const rl = readline.createInterface({input: process.stdin, output: process.stdout});
  const a = await new Promise((ok) => rl.question(`\n  Run plan ${plan.id} now? Type yes: `, ok));
  rl.close();
  return a.trim().toLowerCase() === 'yes';
}

async function showPlan(p) {
  const {printPlan} = await import('../lib/gate.mjs');
  printPlan(p, log);
  log(`\n    Plan saved. Nothing has run yet.` + dimmed('  계획만 세워 뒀어요. 여러분들이 좋다고 하셔야 실행돼요.'));
  const {planHash} = await import('../lib/gate.mjs');
  log(`    run it   ${gold(`${CMD} approve ${p.id}`)}` + dimmed(`   (an agent adds --yes --code ${planHash(p).slice(0, 6)} after your yes)`));
  log(dimmed(`    drop it  ${CMD} reject ${p.id}`));
  log('');
}

function printSetup(r) {
  log(`  ${r.made ? 'made    ' : 'changed '} ${near(r.dir)}`);
  log(`  payments ${r.payments.join(', ')} ${dimmed('(test mode)')}`);
  log(`  records  ${r.records}  ${dimmed(`(DB=${r.db})`)}`);
  log(`  files    ${r.filesAt}  ${dimmed(`(FILES=${r.files})`)}`);
  if (r.closed.length) log(`  ${soft('note')}     ${r.closed.join(', ')} is closed to new sign-ups (existing stores only).`);
  if (r.moved) log(para(`  ${soft('note')}     `, r.moved, 11, soft));
  if (r.missing.length) { log(`  .env     put your TEST keys in: ${white(r.missing.join(', '))}`); log(para('           ', 'you paste them; they stay in .env. Until then npm start opens with the mock payment.', 11, dimmed)); }
  if (r.next) log(`  next     ${r.next}`);
  log(`\n  ${white(`cd ${q(near(r.dir))} && ${needsInstall(r.dir) ? 'npm install && ' : ''}npm start`)}     then open ${gold('http://127.0.0.1:3000')}`);
  log(dimmed('  What you picked is in .connect-ai-dev/setup.json. 고르신 건 .connect-ai-dev/setup.json에 저장해 뒀어요.'));
}

// what github web read: one screen, links included, names hidden
function printWeb(r) {
  const d = r.data || {};
  const row = (k, v) => log(`  ${dimmed(k.padEnd(10))} ${v}`);
  log(`  ${white(r.repo.replace(/^[^/]+/, '•••'))}  ${dimmed(`read in your browser (${browserLabel()}), nothing changed`)}\n`);
  if (d.about) row('about', `${d.about.visibility || '?'} · ${d.about.description || '(no description)'}${d.about.topics?.length ? ' · ' + d.about.topics.join(', ') : ''}${d.about.empty ? ' · empty' : ''}`);
  if (d.settings) row('settings', d.settings.noAccess ? 'no admin access' : `visibility ${d.settings.visibility || '?'}`);
  if (d.branches) row('rules', d.branches.noAccess ? 'no admin access' : d.branches.classic?.length || d.branches.rulesets?.length ? `protected: ${[...(d.branches.classic || []), ...(d.branches.rulesets || [])].join(', ')}` : 'no branch rules yet (github web protect)');
  if (d.actions) {
    // the newest run of each workflow, pass or fail, with its link
    const runs = d.actions.runs || [];
    const latest = new Map(); for (const x of runs) { const k = x.workflowName || x.title; if (!latest.has(k)) latest.set(k, x); }
    if (!latest.size) row('actions', 'no runs yet');
    [...latest.values()].slice(0, 4).forEach((x, i) => row(i ? '' : 'actions', `${x.conclusion === 'success' ? gold('pass') : x.conclusion === 'failure' ? red('FAIL') : (x.conclusion || x.status || '?')}  ${x.workflowName || x.title} on ${x.headBranch || '?'}  ${dimmed(x.url)}`));
  }
  if (d.issues) row('issues', d.issues.items?.length ? `${d.issues.items.length} open: ${d.issues.items.slice(0, 3).map((x) => '#' + x.number + ' ' + x.title).join(' · ')}` : 'none open');
  if (d.pulls) row('PRs', d.pulls.items?.length ? `${d.pulls.items.length} open: ${d.pulls.items.slice(0, 3).map((x) => '#' + x.number + ' ' + x.title).join(' · ')}` : 'none open');
  if (d.dependabot) row('dependabot', d.dependabot.enabled === false ? 'alerts are OFF (Settings > Advanced Security: turn them on, one click)' : `${d.dependabot.open ?? '?'} open alert(s)`);
  if (d.pages) row('pages', d.pages.noAccess ? 'no admin access' : d.pages.live ? `on: ${d.pages.live} (${d.pages.branch || '?'} ${d.pages.folder || ''})` : d.pages.enabled === false ? 'off' : 'not set');
  if (d.secrets) row('secrets', d.secrets.noAccess ? 'no admin access' : d.secrets.names?.length ? d.secrets.names.join(', ') + dimmed('  (names only)') : 'none');
  if (r.file) log(dimmed(`\n  saved ${r.file}; care uses it when gh is not signed in`));
}

async function main() {
  switch (cmd) {
    case 'help': hello(); log(HELP); return;
    case 'version': log(VERSION); return;

    case 'demo': {
      hello();
      const {demo} = await import('../lib/demo.mjs');
      const r = demo({out: path.resolve(opt('out', 'connect-ai-developer-demo')), log});
      log('');
      log(`  Try the service   ${white(`cd ${q(near(r.shop))} && npm start`)}`);
      log(`                    then open ${gold('http://127.0.0.1:3000')}`);
      log(dimmed(`  Your own: ${CMD} new my-service --pay mock,toss`));
      if (!r.smoke || !r.refused || r.good.stop) process.exitCode = 1;
      return;
    }

    case 'setup': case 'compare': {
      const st = await import('../lib/setup.mjs');
      const pay = opt('pay') !== null ? list(opt('pay')) : null;
      // --storage local|firebase|supabase|r2 (shortcut), or --records <id> [--files <id>] from the catalog
      const storage = opt('records') ? {records: opt('records'), files: opt('files')} : opt('storage');
      const answers = {sell: opt('sell', 'digital'), buyers: opt('buyers', 'korea'), budget: opt('budget', 'free'), runs: opt('runs', 'here')};
      if (cmd === 'setup' && (pay || storage)) {
        hello();
        const dest = path.resolve(pos[1] || here());
        const r = st.applySetup(dest, {pay: pay || [], storage, name: opt('name'), answers});
        printSetup(r);
        return;
      }
      const rec = st.recommend(answers);
      if (cmd === 'compare') rec.pay = [];
      const asking = cmd === 'setup' && !['sell', 'buyers', 'budget', 'runs'].some((k) => opt(k)) && process.stdin.isTTY && !flag('no-ask');
      if (asking) {
        hello();
        const t = st.terminalAsk();
        try {
          const a = await st.interview({ask: t.ask, out: log});
          const dest = pos[1] || (await t.ask(`  Folder for the service (Enter = my-service): `)).trim() || 'my-service';
          log('');
          printSetup(st.applySetup(path.resolve(dest), {pay: a.pay, storage: a.storage, name: opt('name'), answers: {sell: a.sell, buyers: a.buyers, budget: a.budget, runs: a.runs}}));
        } finally { t.close(); }
        return;
      }
      if (cmd === 'setup') log(`  ${white(st.SELLS[answers.sell] || answers.sell)}  ·  ${white(st.BUYERS[answers.buyers] || answers.buyers)}  ·  ${white(st.ASK.budget[answers.budget] || answers.budget)}  ·  ${white(st.ASK.runs[answers.runs] || answers.runs)}\n`);
      const what = opt('show') || pos[1];
      if (!what || what === 'payments') { st.paymentCard(rec, log, {all: flag('all')}); for (const w of rec.why || []) log('  ' + soft(w)); log(''); }
      if (!what || what === 'storage') { st.storageCard(rec, log, {all: flag('all')}); log(''); }
      if (cmd === 'setup') {
        log(`  ★ fits your answers. The person picks; then:`);
        log(`  ${gold(`${CMD} setup my-service --pay ${rec.pay.filter((p) => !(p === 'paddle' && rec.pay.includes('polar'))).join(',')} --records ${rec.storage.records} --files ${rec.storage.files}`)}`);
        log(dimmed('  Mock (this computer only) is always added, so everything works before any key.'));
      } else if (!flag('all')) log(dimmed(`  Everything, Lemon Squeezy (closed to new sign-ups) and the stores not connected yet included: compare --all`));
      return;
    }

    case 'new': {
      hello();
      const dest = pos[1];
      if (!dest) throw new Error('Which folder? new my-service');
      if (opt('stack') === 'next') {
        const {planNext} = await import('../lib/scaffold.mjs');
        return showPlan(planNext(path.dirname(path.resolve(dest)), path.basename(dest)));
      }
      const {newService} = await import('../lib/scaffold.mjs');
      // --records <catalog id> [--files <catalog id>] picks from the storage cards (compare storage --all); --db/--files stay the short form
      const storage = opt('records') ? {records: opt('records'), files: opt('files', 'local')} : undefined;
      const r = newService(dest, {name: opt('name'), db: opt('db', 'json'), files: opt('files', 'local'), storage, payments: list(opt('pay', opt('payments', 'mock'))), currency: (opt('currency', 'KRW')).toUpperCase()});
      log(`  made     ${near(r.dir)}`);
      log(`  DB       ${r.db}     payments ${r.payments.join(', ')} (test mode)`);
      if (r.missing.length) { log(`  .env     put your TEST keys in: ${white(r.missing.join(', '))}`); log(para('           ', 'you paste them; they stay in .env. Until then npm start opens with the mock payment.', 11, dimmed)); }
      log(`\n  ${white(`cd ${q(near(r.dir))} && ${needsInstall(r.dir) ? 'npm install && ' : ''}npm start`)}     then open ${gold('http://127.0.0.1:3000')}`);
      log(`  npm test     sign up, payment, webhook rules, live keys refused`);
      return;
    }

    case 'add': {
      const what = pos[1];
      const sc = await import('../lib/scaffold.mjs');
      if (what === 'payments' || what === 'payment' || what === 'pay') {
        const r = sc.addPayments(here(), list(pos[2]));
        log(`  payments  ${r.payments.join(', ')}`);
        if (r.missing.length) {
          log(`  .env      empty test-key lines added: ${white(r.missing.join(', '))}`);
          log(para('            ', 'you paste the TEST keys yourself. Until then npm start opens with the mock payment and says so.', 12, dimmed));
        }
        return;
      }
      if (what === 'db') {
        const r = sc.addDb(here(), pos[2]);
        const [maj, min] = process.versions.node.split('.').map(Number);
        if (r.db === 'sqlite' && !(maj > 22 || (maj === 22 && min >= 13))) log(para('  ', `DB sqlite. This Node (${process.versions.node}) has no SQLite yet, so npm start saves to data/db.json and says so. Node 22.13 or newer turns SQLite on, and the first run moves the data over.`, 2));
        else log(`  DB ${r.db}. Next: ${r.next}`);
        return;
      }
      if (what === 'storage' || what === 'files') {
        const r = what === 'storage' ? sc.addStorage(here(), opt('files') ? {records: pos[2], files: opt('files')} : pos[2]) : sc.addFiles(here(), pos[2]);
        log(`  ${what === 'storage' ? `records ${r.storage.records} (DB=${r.db}), files ${r.storage.files} (FILES=${r.files})` : `files ${r.files}`}. Next: ${r.next}`);
        return;
      }
      if (what === 'auth') { log('  Accounts are already in the starter: sign up, log in, sessions (scrypt, HttpOnly cookie, CSRF, login limit). For Next.js: new <name> --stack next (Better Auth).'); return; }
      throw new Error('add payments <ids> | add db <kind> | add auth');
    }

    case 'keys': {
      const {keyReport, printKeys} = await import('../lib/keys.mjs');
      const r = keyReport(here()); printKeys(r, log); if (r.live.length) process.exitCode = 2; return;
    }
    case 'check': {
      const {check, printCheck} = await import('../lib/check.mjs');
      const r = check(here()); printCheck(r, log); if (r.stop) process.exitCode = 2; return;
    }
    case 'providers': {
      const {PROVIDERS_INFO, CHECKED, ADVICE} = await import('../lib/providers.mjs');
      const all = flag('all');
      for (const p of PROVIDERS_INFO.filter((x) => all || x.id !== 'lemonsqueezy')) {
        log(para(`  ${gold(p.name.padEnd(14))}  `, p.fits, 18, white));
        log(para(`  ${''.padEnd(14)}  ${dimmed('fee ')}  `, p.fee, 24));
        log(para(`  ${''.padEnd(14)}  ${dimmed('test')}  `, p.test, 24, dimmed));
        for (const [k, u] of Object.entries(p.links)) log(dimmed(`  ${''.padEnd(14)}  ${k.padEnd(4)}  ${u}`));
        log('');
      }
      log(para('  ', ADVICE, 2, soft) + '\n' + dimmed(`  Fees as published on ${CHECKED}. They change; open the fee page before you decide.`) + (all ? '' : dimmed('\n  Lemon Squeezy (closed to new sign-ups) is in: providers --all')));
      return;
    }
    case 'stack': {
      const {STACK} = await import('../lib/stack.mjs');
      for (const s of STACK) { log(`  ${(s.use === 'not used' || s.use === 'idea' || s.use === 'compare only' ? dimmed : white)(s.name)}  ${gold(s.license)}  ${dimmed(s.use + (s.stars ? ', ' + s.stars.toLocaleString('en-US') + ' stars' : ''))}`); log(para('    ', s.role, 4, soft)); log(dimmed('    ' + s.url)); }
      log(dimmed('\n  Licences as GitHub shows them; stars on 2026-11-27. No code is copied from these projects.'));
      return;
    }

    case 'github': {
      const gh = await import('../lib/github.mjs');
      const sub = pos[1] || 'status';
      if (sub === 'status') { gh.printStatus(gh.status(here()), log); return; }
      if (sub === 'create') {
        const {prepareRepo, planCreate} = await import('../lib/repo.mjs');
        if (!flag('private') && !flag('public')) throw new Error('Private or public? github create <name> --private   (or --public: anyone can see the code)');
        const web = await import('../lib/ghweb.mjs');
        const route = web.chooseRoute(opt('via', 'auto'));
        const name = pos[2] || gh.repoName(here());
        if (route.via === 'ego' && !web.NAME_RE.test(name)) throw new Error('Repository name: letters, numbers, - _ . (up to 100)');
        const prep = prepareRepo(here(), {codeql: flag('codeql'), name: pos[2]});
        for (const w of prep.wrote) log(`  wrote    ${w}`);
        if (prep.commit) log(`  commit   ${prep.commit}`);
        log(`  route    ${route.via === 'ego' ? `your browser (${browserLabel()})` : 'GitHub CLI (gh)'}  ${dimmed(route.why)}`);
        if (route.via === 'gh') return showPlan(planCreate(here(), name, {pub: flag('public'), description: opt('description', '')}));
        const r = await web.planCreateWeb(here(), name, {pub: flag('public'), description: opt('description', ''), owner: opt('owner'), leaveOpen: flag('leave-open'), log});
        if (r.push.route === 'none') log(para('  ', 'git cannot sign in to GitHub on this computer yet, so this plan makes the repository only. ' + web.GCM_HELP.join(' '), 2, soft));
        return showPlan(r.plan);
      }
      if (sub === 'route') {
        const web = await import('../lib/ghweb.mjs');
        const E = await import('../lib/ego.mjs'); const {INSTALL_CAB} = await import('../lib/browser.mjs');
        const g = web.ghState(); const p = web.pushRoute({cwd: here(), probeSsh: flag('ssh')});
        log(`  gh       ${g.installed ? (g.login ? 'signed in' : 'installed, not signed in') : 'not installed'}`);
        const c = E.browserReady('cab'), e = E.egoReady();
        log(`  ELDO ${c ? c.replace(/^ELDO /, '') : 'not installed (' + INSTALL_CAB + ')'}${E.browser() === 'cab' ? '  (in use)' : ''}`);
        log(`  Ego Lite ${e ? e : 'not installed (https://lite.ego.app)'}${E.browser() === 'ego' ? '  (in use)' : ''}`);
        log(`  push     ${p.route}: ${p.say}`);
        if (p.route === 'none' || p.route === 'keychain') for (const l of web.GCM_HELP) log(dimmed('           ' + l));
        try { const r = web.chooseRoute('auto'); log(`  GitHub   ${gold(r.via === 'ego' ? `through your browser (${browserLabel()})` : 'through gh')}  ${dimmed(r.why)}`); } catch (err) { log(para('  GitHub   ', err.message, 11)); }
        return;
      }
      if (sub === 'web' || sub === 'upload') {
        const web = await import('../lib/ghweb.mjs');
        const what = sub === 'upload' ? 'upload' : pos[2] || 'read';
        const o = {repo: opt('repo'), log};
        if (what === 'upload') return showPlan(await web.planUploadWeb(here(), {...o, branch: opt('branch', 'main')}));
        if (what === 'about') return showPlan(await web.planAboutWeb(here(), {...o, description: opt('description'), topics: list(opt('topics'))}));
        if (what === 'protect') return showPlan(await web.planProtectWeb(here(), {...o, branch: opt('branch', 'main')}));
        if (what === 'pages') { if (!['on', 'off'].includes(pos[3])) throw new Error('github web pages on|off  (on: --branch main --folder / or /docs)'); return showPlan(await web.planPagesWeb(here(), {...o, on: pos[3] === 'on', branch: opt('branch', 'main'), folder: opt('folder', '/')})); }
        if (what === 'visibility') return showPlan(await web.planVisibilityWeb(here(), {...o, to: pos[3]}));
        if (what === 'secret') {
          const r = await web.openSecretWeb(here(), {...o, name: pos[3]});
          log(`\n  ${gold(`Your turn in ${browserLabel()}.`)} The name ${white(String(pos[3]).toUpperCase())} is filled in. Paste the value into Secret and click Add secret.`);
          log(dimmed('  The kit never sees the value. 값은 직접 붙여 넣어 주세요. 키트는 값을 보지 않아요.') + (r.space ? dimmed(`  (task space ${r.space})`) : ''));
          return;
        }
        if (what === 'read' || what === 'status') {
          const only = opt('only') ? list(opt('only')) : web.READ_ALL;
          hello();
          const r = await web.readWeb(here(), {...o, what: only, shot: flag('picture')});
          printWeb(r);
          if (r.shot) log(dimmed(`  picture ${r.shot}`));
          return;
        }
        throw new Error('github web [read] | about | protect | pages on|off | visibility public|private | secret NAME   (and: github upload)');
      }
      if (sub === 'protect') {
        const want = opt('via');
        if (want === 'cab' || want === 'ego') process.env.CONNECT_AI_BROWSER = want;
        const route = ['ego', 'cab', 'browser'].includes(want) ? 'ego' : want === 'gh' ? 'gh' : null;
        if (route === 'ego') { const web = await import('../lib/ghweb.mjs'); return showPlan(await web.planProtectWeb(here(), {repo: opt('repo'), branch: opt('branch', 'main'), log})); }
        const {planProtect} = await import('../lib/repo.mjs'); return showPlan(planProtect(here(), {branch: opt('branch', 'main')}));
      }
      if (sub === 'repo-create') return showPlan(gh.planRepoCreate(here(), pos[2] || gh.repoName(here()), {pub: flag('public'), description: opt('description', '')}));
      if (sub === 'push') return showPlan(gh.planPush(here(), {branch: opt('branch')}));
      if (sub === 'pr') return showPlan(gh.planPr(here(), {title: opt('title'), body: textOpt('body'), base: opt('base', 'main'), draft: !flag('ready')}));
      if (sub === 'issue') return showPlan(gh.planIssue(here(), {title: opt('title'), body: textOpt('body'), labels: list(opt('label'))}));
      if (sub === 'release') return showPlan(gh.planRelease(here(), {tag: opt('tag'), notes: textOpt('notes'), title: opt('title')}));
      if (sub === 'pr-merge') return showPlan(gh.planMerge(here(), pos[2], {method: opt('method', 'squash')}));
      throw new Error('github status | route | create | protect | web | upload | repo-create | push | pr | issue | release | pr-merge');
    }
    case 'deploy': {
      const dp = await import('../lib/deploy.mjs');
      const sub = pos[1];
      const o = {prod: flag('prod'), pub: flag('public'), service: opt('service'), region: opt('region'), project: opt('project'), appId: opt('app-id'), branch: opt('branch', 'main'), to: opt('to')};
      if (!sub || sub === 'compare') {
        const {card} = await import('../lib/setup.mjs');
        const p = dp.project(here());
        const a = {kind: p.kind, runs: opt('runs', p.answers.runs || 'here'), buyers: opt('buyers', p.answers.buyers || 'korea'), budget: opt('budget', p.answers.budget || 'free')};
        const list = flag('all') ? dp.TARGETS : dp.topTargets(a);
        const blocks = [];
        list.forEach((t, i) => {
          const fit = t.fits.includes(a.kind);
          blocks.push(['', `${i + 1}  ${t.name}   ${dimmed(t.id)}${fit ? '' : '   (does not run this project as is)'}`, i === 0 && !flag('all') ? gold : white]);
          blocks.push(['runs', t.fits.join(', '), soft, 5]);
          blocks.push(['free', t.facts, (x) => x, 5]);
          blocks.push(['where', t.region, dimmed, 5]);
          blocks.push(['keys', t.secret, dimmed, 5]);
          blocks.push(['back', t.rollback, dimmed, 5]);
          blocks.push(['read', t.src, dimmed, 5]);
          if (i < list.length - 1) blocks.push(null);
        });
        log(`  ${white('this project: ' + (a.kind === 'server' ? 'a Node server' : a.kind))}  ·  ${white(a.runs)}  ·  ${white(a.buyers)}  ·  ${white(a.budget)}\n`);
        card(`DEPLOY  ${flag('all') ? 'every host' : 'top 3 for this project'}`, `read ${dp.CHECKED}`, blocks, log);
        log(`\n  You pick; then ${gold(`${CMD} deploy ${list[0]?.id || 'cloudrun'}`)}   ${dimmed('(preview first; --prod for production)')}`);
        if (!flag('all')) log(dimmed(`  All 13 hosts: ${CMD} deploy --all`));
        return;
      }
      if (sub === 'rollback') {
        const r = dp.planRollback(here(), pos[2], o);
        if (r.manual) { log(`  ${white(r.title)}\n  ${r.where}`); return; }
        return showPlan(r);
      }
      if (sub === 'workflow') { const r = dp.prepareDeploy(here(), pos[2], o); for (const w of r.wrote) log(`  wrote    ${w}`); if (!r.wrote.length) log('  nothing new: the files are already there.'); return; }
      hello();
      const prep = dp.prepareDeploy(here(), sub, o);
      for (const w of prep.wrote) log(`  wrote    ${w}`);
      if (prep.wrote.length) log(dimmed(`  commit these with the rest; the workflow deploys on pushes to main after the tests pass.\n`));
      const plan = dp.planDeploy(here(), sub, o);
      if (plan.manual) { log(`  ${white(plan.title)}`); log(para('  ', plan.where, 2)); for (const l of plan.lines) log(para('  ', l, 2, dimmed)); return; }
      return showPlan(plan);
    }

    case 'care': {
      const care = await import('../lib/care.mjs');
      if (pos[1] === 'fix') {
        const r = care.fix(here(), pos[2], {log});
        log(`  branch   ${r.branch}`);
        if (r.ci) { if (r.ci.log) log(`  log      ${r.ci.log}  ${dimmed('(the failed run, keys hidden)')}`); if (r.ci.url) log(dimmed(`  run      ${r.ci.url}`)); log(`  next     ${gold(r.next)}`); return; }
        if (!r.plans.length) log(dimmed('  No GitHub remote yet: the fix stays on this branch. github create makes the repository.'));
        for (const p of r.plans) await showPlan(p);
        return;
      }
      if (pos[1] === 'url') { log(`  care checks ${care.setUrl(here(), pos[2])}/health from now on.`); return; }
      if (pos[1] === 'pr') { const r = care.pr(here(), {log}); if (!r.plans.length) log(dimmed('  No GitHub remote yet: the fix stays on this branch.')); for (const p of r.plans) await showPlan(p); return; }
      hello();
      log(`  ${white('Weekly check')}  ${dimmed('pull, install, test, audit, check, GitHub Actions and issues, health')}\n`);
      const want = opt('via');
      if (want === 'cab' || want === 'ego') process.env.CONNECT_AI_BROWSER = want;
      const via = ['ego', 'cab', 'browser'].includes(want) ? 'ego' : want;
      let web = null;
      if (via === 'ego' || (!via && !(await import('../lib/ghweb.mjs')).ghState().login && (await import('../lib/ego.mjs')).browserReady())) {
        const w = await import('../lib/ghweb.mjs');
        web = async () => w.forCare(await w.readWeb(here(), {what: ['actions', 'issues', 'pulls', 'dependabot'], log}));
      }
      const r = await care.care(here(), {log, pull: !flag('no-pull'), install: !flag('no-install'), gh: !flag('no-gh'), web, preferWeb: via === 'ego'});
      care.printCare(r, log);
      if (r.stop) process.exitCode = 2;
      return;
    }

    case 'pending': {
      const {listPending, printPlan} = await import('../lib/gate.mjs');
      const ps = listPending(here());
      if (!ps.length) { log('  No plans waiting.'); return; }
      for (const p of ps) { printPlan(p, log); log(''); }
      return;
    }
    case 'approve': {
      const g = await import('../lib/gate.mjs');
      const id = pos[1];
      const p = g.listPending(here()).find((x) => x.id === id);
      if (!p) throw new Error(`No pending plan ${id || ''}. See: ${CMD} pending`);
      // the GitHub account in this plan stays hidden on screen here too (approve runs in a new process)
      const {hideName} = await import('../lib/privacy.mjs');
      for (const m of JSON.stringify([p.where, p.commands]).matchAll(/github\.com[/:]([\w.-]+)\//g)) hideName(m[1]);
      for (const c of p.commands) { const i = c.indexOf('--owner'); if (i > 0) hideName(c[i + 1]); }
      g.printPlan(p, log);
      if (flag('rehearse')) {
        // the browser steps up to the click that would change GitHub, then stop. git commands do not run. The plan stays waiting.
        log(`\n  ${gold('rehearsal')}  browser and API steps stop before anything changes; git and gh do not run; the plan keeps waiting`);
        let bad = 0;
        for (const [bin, ...args] of p.commands) {
          if (!g.KIT_STEPS.includes(bin)) { log(dimmed(`  skipped  ${bin} ${args[0]} (rehearsal)`)); continue; }
          const r = g.realRun(bin, [...args, '--dry'], here());
          if (r.status !== 0) { bad++; break; }
        }
        if (bad) process.exitCode = 1;
        return;
      }
      if (!(await confirm(p, flag('yes'), opt('code'), g.planHash(p)))) { process.exitCode = 1; return; }
      g.approve(here(), id, {out: log, expect: g.planHash(p)});
      log(`\n  ${gold('done')}  plan ${id} ran. Log: .connect-ai-dev/log.jsonl`);
      return;
    }
    case 'reject': {
      const {reject} = await import('../lib/gate.mjs');
      reject(here(), pos[1]); log(`  dropped ${pos[1]}`); return;
    }

    case 'backend': case 'connect': case 'login': case 'legal': case 'research': case 'domain': case 'adopt': {
      if (!['legal'].includes(cmd) || pos[1] !== 'check') hello();
      const {run} = await import('../lib/commands.mjs');
      return run(cmd, {pos, opt, opts, flag, log, here, list, showPlan, CMD});
    }

    case 'doctor': { hello(); const {doctor} = await import('../lib/doctor.mjs'); doctor({log}); return; }
    case 'install-skill': {
      hello();
      const {installSkill} = await import('../lib/install.mjs');
      const l = installSkill({agent: opt('agent', 'all'), dir: opt('dir'), project: flag('project'), dryRun: flag('dry-run'), runtime: !flag('no-runtime')});
      if (!flag('dry-run') && !l.some((t) => t.done)) { log('  Nothing was installed.'); process.exitCode = 1; return; }
      if (l.some((t) => t.done)) log(`\n  Open a new chat in your agent and say: "${gold('make me a small paid service with Toss test payments')}"` + dimmed('\n  에이전트에서 새 채팅을 열고 "토스 테스트 결제 붙은 작은 서비스 하나 만들어 줘" 라고 말해 보세요'));
      return;
    }
    case 'remove-skill': {
      const {removeSkill} = await import('../lib/install.mjs');
      removeSkill({agent: opt('agent', 'all'), dir: opt('dir'), project: flag('project'), dryRun: flag('dry-run')});
      return;
    }
    default:
      log(`  unknown command "${cmd}".`); log(HELP); process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(redact(`\n  ${e.message}`));
  if (e.check) for (const f of e.check.findings.filter((x) => x.level === 'STOP')) console.error(redact(`  STOP  ${f.code}  ${f.file}`));
  if (e.failed === 'git push') {
    console.error(`\n  git could not sign in to GitHub, so nothing was pushed.${e.done > 0 ? ' The steps before it did run (the repository exists).' : ''}`);
    console.error('  Install Git Credential Manager once; the next push opens GitHub in your browser and you sign in there.');
    console.error('    macOS  brew install --cask git-credential-manager     then: github push');
    console.error('  Tiny project, no git sign-in: github upload (in your browser, 100 files / 25 MB at most).');
  }
  if (process.env.DEBUG) console.error(e.stack);
  process.exitCode = 1;
});
void KIT;
