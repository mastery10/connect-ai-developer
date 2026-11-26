// `doctor`: the tools this employee uses, which are here, and how to get the rest. It never logs in for you.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {KIT_NAME, VERSION} from './name.mjs';
import {agentTable} from './install.mjs';
import {gold, dimmed, white} from './banner.mjs';
import {hideName, showAll} from './privacy.mjs';

const ver = (bin, args = ['--version']) => { const r = spawnSync(bin, args, {encoding: 'utf8', timeout: 15000}); return r.status === 0 ? (r.stdout || r.stderr).trim().split('\n')[0] : null; };

export const TOOLS = [
  {bin: 'git', why: 'commits and history', get: 'https://git-scm.com'},
  {bin: 'gh', why: 'GitHub: repo, push, PR, issue, release', get: 'https://cli.github.com  then you run: gh auth login'},
  {bin: 'stripe', why: 'Stripe test webhooks to this computer (stripe listen)', get: 'https://docs.stripe.com/stripe-cli'},
  {bin: 'firebase', why: 'Firestore emulator and rules', get: 'npm i -g firebase-tools'},
  {bin: 'supabase', why: 'local Postgres with Row Level Security', get: 'https://supabase.com/docs/guides/local-development'},
  {bin: 'vercel', why: 'preview deploys', get: 'npm i -g vercel'},
  {bin: 'gcloud', why: 'Cloud Run deploys', get: 'https://cloud.google.com/sdk/docs/install'},
  {bin: 'swa', why: 'Azure Static Web Apps deploys', get: 'npm i -g @azure/static-web-apps-cli'},
];

export function doctor({log = console.log} = {}) {
  const ok = (name, t) => `  ${gold('ok')}   ${white(name.padEnd(10))} ${t}`;
  const no = (name, t, fix) => `  ${dimmed('--')}   ${name.padEnd(10)} ${dimmed('optional, not installed  ' + t)}` + (fix ? '\n' + dimmed(' '.repeat(18) + 'get it: ' + fix) : '');
  log(ok(KIT_NAME.replace('connect-ai-', ''), `${KIT_NAME} ${VERSION}`));
  const [maj, min] = process.versions.node.split('.').map(Number);
  const sqlite = maj > 22 || (maj === 22 && min >= 13);
  log(maj >= 20 ? ok('Node.js', `${process.versions.node}  ${dimmed(sqlite ? 'SQLite built in' : 'SQLite needs Node 22.13+ (a file DB until then)')}`) : no('Node.js', process.versions.node, 'Node 20 or newer: https://nodejs.org'));
  for (const t of TOOLS) { const v = ver(t.bin); log(v ? ok(t.bin, `${shortVer(v)}  ${dimmed(t.why)}`) : no(t.bin, t.why, t.get)); }
  const gh = ver('gh', ['api', 'user', '--jq', '.login']);
  if (gh) { hideName(gh); log(ok('GitHub', `signed in${showAll() ? ' as ' + gh : dimmed('  (account name hidden; doctor --show to see it)')}`)); }
  const skills = agentTable().map((a) => ({...a, path: path.join(a.skills, KIT_NAME)})).filter((a) => fs.existsSync(path.join(a.path, 'SKILL.md')));
  log(skills.length ? ok('skill', `installed for ${skills.map((a) => a.label).join(', ')}`) : no('skill', 'the agent skill (Claude Code, Codex, Antigravity, Cursor, Gemini)', `npx ${KIT_NAME} install-skill`));
  log('');
  log(dimmed('  GitHub and deploys run only after your OK. Logins, keys and 2FA stay yours.'));
}
// "git version 2.50.1 (Apple Git-155)" -> "2.50.1", "Google Cloud SDK 501.0.0" -> "501.0.0"
const shortVer = (v) => (/\d+\.\d+(\.\d+)?/.exec(v) || [v])[0];
