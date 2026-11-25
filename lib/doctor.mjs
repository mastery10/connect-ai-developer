// `doctor`: the tools this employee uses, which are here, and how to get the rest. It never logs in for you.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {KIT_NAME, VERSION} from './name.mjs';
import {agentTable} from './install.mjs';
import {gold, dimmed} from './banner.mjs';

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
  const ok = (t) => `  ${gold('ok  ')} ${t}`, no = (t, fix) => `  --   ${t}${fix ? dimmed('   ' + fix) : ''}`;
  log(ok(`${KIT_NAME} ${VERSION}`));
  const [maj, min] = process.versions.node.split('.').map(Number);
  log(maj >= 20 ? ok(`Node.js ${process.versions.node}${maj > 22 || (maj === 22 && min >= 13) ? ' (SQLite built in)' : '  (DB=sqlite needs 22.13+; json works)'}`) : no(`Node.js ${process.versions.node}`, 'Node 20 or newer: https://nodejs.org'));
  for (const t of TOOLS) { const v = ver(t.bin); log(v ? ok(`${t.bin}  ${v}  ${dimmed(t.why)}`) : no(`${t.bin} not found  ${t.why}`, t.get)); }
  const gh = ver('gh', ['api', 'user', '--jq', '.login']);
  if (gh) log(ok(`GitHub login: ${gh}`));
  const skills = agentTable().map((a) => ({...a, path: path.join(a.skills, KIT_NAME)})).filter((a) => fs.existsSync(path.join(a.path, 'SKILL.md')));
  log(skills.length ? ok(`skill installed for ${skills.map((a) => a.label).join(', ')}`) : no('Skill not installed yet', `npx ${KIT_NAME} install-skill`));
  log('');
  log(dimmed('  Push, deploy and every charge wait for your approve. Logins, keys and 2FA are always yours.'));
}
