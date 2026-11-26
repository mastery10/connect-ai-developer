// Deploy as a plan. Preview first; production only when you ask for it, and still only on approve.
// Keys are never put on the command line: you set them in the host's secret settings yourself.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {makePlan} from './gate.mjs';
import {readEnvFile} from './keys.mjs';
import {PROVIDERS} from '../templates/service/lib/payments/index.mjs';

export const TARGETS = {
  vercel: {label: 'Vercel', cli: 'vercel', fits: 'Next.js and Node apps, preview links per deploy', docs: 'https://vercel.com/docs/deployments/environments', login: 'vercel login'},
  cloudrun: {label: 'Google Cloud Run', cli: 'gcloud', fits: 'any server in a container (this starter as is)', docs: 'https://cloud.google.com/run/docs/deploying-source-code', login: 'gcloud auth login'},
  swa: {label: 'Azure Static Web Apps', cli: 'swa', fits: 'static pages plus small API functions (not a long-running Node server)', docs: 'https://learn.microsoft.com/en-us/azure/static-web-apps/overview', login: 'swa login'},
  firebase: {label: 'Firebase (Firestore rules)', cli: 'firebase', fits: 'publishing your firestore.rules', docs: 'https://firebase.google.com/docs/rules/manage-deploy', login: 'firebase login'},
};

const has = (bin) => spawnSync(bin, ['--version'], {encoding: 'utf8'}).status === 0;

export function planDeploy(dir, target, {prod = false, pub = false, service, region = 'asia-northeast3', project} = {}) {
  dir = path.resolve(dir);
  const t = TARGETS[target];
  if (!t) throw new Error(`Deploy target: ${Object.keys(TARGETS).join(', ')}`);
  const env = {...readEnvFile(path.join(dir, '.env')), ...readEnvFile(path.join(dir, '.env.local'))};
  const keys = Object.keys(env).filter((k) => /KEY|SECRET|TOKEN|CLIENT_ID/.test(k) && env[k]);
  const lines = [`fits: ${t.fits}`];
  if (!has(t.cli)) lines.push(`${t.cli} is not installed on this computer; install it and log in yourself (${t.login}) before approving.`);
  if (keys.length) lines.push(`set these in ${t.label}'s secret settings yourself (not sent by this step): ${keys.join(', ')}`);
  const pays = String(env.PAYMENTS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const empty = pays.flatMap((p) => (PROVIDERS[p]?.needs || []).filter((k) => !env[k]));
  if (empty.length) lines.push(`still empty in .env: ${empty.join(', ')}. Deployed, the service will not start until you set these TEST keys in the host.`);
  let commands, where;
  if (target === 'vercel') {
    commands = [['vercel', 'deploy', ...(prod ? ['--prod'] : [])]];
    where = `Vercel ${prod ? 'PRODUCTION (your real domain)' : 'preview (a separate link, your live site is untouched)'}`;
  } else if (target === 'cloudrun') {
    const name = (service || path.basename(dir)).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 49);
    commands = [['gcloud', 'run', 'deploy', name, '--source', '.', '--region', region, ...(project ? ['--project', project] : []), pub ? '--allow-unauthenticated' : '--no-allow-unauthenticated', ...(prod ? [] : ['--no-traffic', '--tag', 'preview'])]];
    where = `Cloud Run service ${name} in ${region}${project ? ' (project ' + project + ')' : ''}, ${pub ? 'open to everyone' : 'only signed-in Google accounts you allow'}, ${prod ? 'this version gets all of its traffic' : 'tagged preview, no traffic moved'}`;
    lines.push('Cloud Run bills per use (a build also uses Cloud Build and image storage).');
    if (!prod) lines.push('a brand-new service cannot start with no traffic: for the very first deploy, plan it with --prod (it stays private unless you add --public).');
  } else if (target === 'swa') {
    const outDir = fs.existsSync(path.join(dir, 'public')) ? './public' : '.';
    commands = [['swa', 'deploy', outDir, '--env', prod ? 'production' : 'preview']];
    where = `Azure Static Web Apps, ${prod ? 'production' : 'preview environment'} (${outDir})`;
    if (fs.existsSync(path.join(dir, 'server.mjs'))) lines.push('this project is a Node server; Static Web Apps only serves the files in public/. Use cloudrun for the server.');
  } else {
    if (!fs.existsSync(path.join(dir, 'firestore.rules'))) throw new Error('No firestore.rules in this folder.');
    commands = [['firebase', 'deploy', '--only', 'firestore:rules', ...(project ? ['--project', project] : [])]];
    where = `Firestore rules of ${project || 'the Firebase project linked to this folder'}`;
    lines.push('rules take effect for every user of that database at once.');
  }
  return makePlan(dir, {kind: 'deploy', title: `deploy to ${t.label}${prod ? ' (production)' : ''}`, where, lines, commands});
}
