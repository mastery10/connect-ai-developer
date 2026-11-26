#!/usr/bin/env node
// connect-ai-developer: the developer employee of CONNECT AI LAB.
// Makes a service with accounts, a database and payments in test mode; checks it like a reviewer;
// and handles GitHub and deploys as plans that run only when you approve them.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {KIT, KIT_NAME, VERSION} from '../lib/name.mjs';
import {banner, gold, dimmed, white, soft, para} from '../lib/banner.mjs';
import {redact} from '../lib/privacy.mjs';

// --name=value works the same as --name value
const argv = process.argv.slice(2).flatMap((a) => (/^--[\w-]+=/.test(a) ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a]));
const VALUE_FLAGS = ['db', 'pay', 'payments', 'name', 'currency', 'title', 'body', 'body-file', 'base', 'tag', 'notes', 'notes-file', 'label', 'branch', 'service', 'region', 'project', 'out', 'agent', 'dir', 'stack', 'description', 'method'];
const flag = (n) => argv.includes('--' + n);
const opt = (n, d = null) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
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
  log('  ' + gold('GitHub and deploys run only after your OK.') + dimmed('   AI 개발 직원'));
  log('');
}

const HELP = `
  npx ${KIT_NAME} demo                          try it on this computer: a service, its tests, check, the approval gate
  npx ${KIT_NAME} new <folder>                  a service with sign-up, pricing, dashboard and payments in test mode
        --db json|sqlite|firestore|supabase      --pay mock,toss,polar,paypal,stripe,lemonsqueezy   --stack next (Next.js plan)
  npx ${KIT_NAME} add payments <ids>            add providers to a service (puts empty key lines in .env)
  npx ${KIT_NAME} add db <kind>                 switch the database (rules / migration files included)
  npx ${KIT_NAME} keys                          which keys are set, test or live, what is missing (values never shown)
  npx ${KIT_NAME} check                         live keys, .env in git, open DB rules, tables without RLS, secrets in the page ...
  npx ${KIT_NAME} providers                     payment providers: fits, public fees with sources, test mode
  npx ${KIT_NAME} stack                         the open source it works with, and licenses

  npx ${KIT_NAME} github status                 login, branch, remote, open PRs (reads only)
  npx ${KIT_NAME} github repo-create <name>     plan: new PRIVATE repo (--public to make it public)
  npx ${KIT_NAME} github push                   plan: push this branch (never force)
  npx ${KIT_NAME} github pr --title "..."       plan: draft PR (--body / --body-file, --base main, --ready)
  npx ${KIT_NAME} github issue --title "..."    plan: new issue (--body, --label)
  npx ${KIT_NAME} github release --tag v0.1.0   plan: release on the pushed commit (--notes / --notes-file)
  npx ${KIT_NAME} github pr-merge <number>      plan: merge only that exact PR head (--method squash|merge|rebase)
  npx ${KIT_NAME} deploy <vercel|cloudrun|swa|firebase>   plan: preview deploy (--prod, --public, --project, --region)

  npx ${KIT_NAME} pending                       plans waiting for you
  npx ${KIT_NAME} approve <id>                  run that plan, if nothing changed since you saw it (30 min)
  npx ${KIT_NAME} reject <id>                   drop it

  npx ${KIT_NAME} install-skill                 add the agent skill (Claude Code, Codex, Antigravity, Cursor, Gemini)
  npx ${KIT_NAME} doctor                        Node, git, gh, Stripe / Firebase / Supabase / Vercel / gcloud CLIs, skill

  --dir <project>   work on that folder instead of the current one
  --show            print your home folder, user name and GitHub account as they are (hidden by default)
  CONNECT_AI_CMD=dev   hints use your alias instead of npx ${KIT_NAME}
`;

async function confirm(plan, yes) {
  if (yes) return true;
  if (!process.stdin.isTTY) { log(`\n  Not run: approve needs you. Type it in your terminal, or (in an agent chat) say yes and the agent adds --yes.`); return false; }
  const rl = readline.createInterface({input: process.stdin, output: process.stdout});
  const a = await new Promise((ok) => rl.question(`\n  Run plan ${plan.id} now? Type yes: `, ok));
  rl.close();
  return a.trim().toLowerCase() === 'yes';
}

async function showPlan(p) {
  const {printPlan} = await import('../lib/gate.mjs');
  printPlan(p, log);
  log(`\n    Plan saved. Nothing has run yet.` + dimmed('  계획만 만들었어요. 승인해야 실행돼요.'));
  log(`    run it   ${gold(`${CMD} approve ${p.id}`)}`);
  log(dimmed(`    drop it  ${CMD} reject ${p.id}`));
  log('');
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

    case 'new': {
      hello();
      const dest = pos[1];
      if (!dest) throw new Error('Which folder? new my-service');
      if (opt('stack') === 'next') {
        const {planNext} = await import('../lib/scaffold.mjs');
        return showPlan(planNext(path.dirname(path.resolve(dest)), path.basename(dest)));
      }
      const {newService} = await import('../lib/scaffold.mjs');
      const r = newService(dest, {name: opt('name'), db: opt('db', 'json'), payments: list(opt('pay', opt('payments', 'mock'))), currency: (opt('currency', 'KRW')).toUpperCase()});
      log(`  made     ${near(r.dir)}`);
      log(`  DB       ${r.db}     payments ${r.payments.join(', ')} (test mode)`);
      if (r.missing.length) { log(`  .env     put your TEST keys in: ${white(r.missing.join(', '))}`); log(para('           ', 'you paste them; they stay in .env. Until then npm start opens with the mock payment.', 11, dimmed)); }
      log(`\n  ${white(`cd ${q(near(r.dir))} && npm start`)}     then open ${gold('http://127.0.0.1:3000')}`);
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
      for (const s of STACK) log(`  ${s.name.padEnd(30)} ${s.license.padEnd(11)} ${s.role}\n  ${dimmed(''.padEnd(30) + ' ' + s.url)}`);
      return;
    }

    case 'github': {
      const gh = await import('../lib/github.mjs');
      const sub = pos[1] || 'status';
      if (sub === 'status') { gh.printStatus(gh.status(here()), log); return; }
      if (sub === 'repo-create') return showPlan(gh.planRepoCreate(here(), pos[2] || gh.repoName(here()), {pub: flag('public'), description: opt('description', '')}));
      if (sub === 'push') return showPlan(gh.planPush(here(), {branch: opt('branch')}));
      if (sub === 'pr') return showPlan(gh.planPr(here(), {title: opt('title'), body: textOpt('body'), base: opt('base', 'main'), draft: !flag('ready')}));
      if (sub === 'issue') return showPlan(gh.planIssue(here(), {title: opt('title'), body: textOpt('body'), labels: list(opt('label'))}));
      if (sub === 'release') return showPlan(gh.planRelease(here(), {tag: opt('tag'), notes: textOpt('notes'), title: opt('title')}));
      if (sub === 'pr-merge') return showPlan(gh.planMerge(here(), pos[2], {method: opt('method', 'squash')}));
      throw new Error('github status | repo-create | push | pr | issue | release | pr-merge');
    }
    case 'deploy': {
      const {planDeploy} = await import('../lib/deploy.mjs');
      return showPlan(planDeploy(here(), pos[1], {prod: flag('prod'), pub: flag('public'), service: opt('service'), region: opt('region', 'asia-northeast3'), project: opt('project')}));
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
      g.printPlan(p, log);
      if (!(await confirm(p, flag('yes')))) { process.exitCode = 1; return; }
      g.approve(here(), id, {out: log, expect: g.planHash(p)});
      log(`\n  ${gold('done')}  plan ${id} ran. Log: .connect-ai-dev/log.jsonl`);
      return;
    }
    case 'reject': {
      const {reject} = await import('../lib/gate.mjs');
      reject(here(), pos[1]); log(`  dropped ${pos[1]}`); return;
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
  if (process.env.DEBUG) console.error(e.stack);
  process.exitCode = 1;
});
void KIT;
