#!/usr/bin/env node
// One browser step of an approved plan (create, about, protect, pages, visibility, upload), run by `approve`.
// You do not run this yourself: the plan card shows it as `ego-step <kind> ...`, and approve runs it only after your yes.
import fs from 'node:fs';
import {runStep} from '../lib/ghweb.mjs';
import {label as browserLabel} from '../lib/ego.mjs';
import {redact} from '../lib/privacy.mjs';

const [kind, ...rest] = process.argv.slice(2);
const a = {};
for (let i = 0; i < rest.length; i++) {
  const k = rest[i];
  if (!k.startsWith('--')) continue;
  // on/off/dry are switches; every other flag takes the next word as its value, even one that starts with --
  if (['--dry', '--on', '--off'].includes(k)) { a[k.slice(2)] = true; continue; }
  const v = rest[i + 1];
  if (v === undefined) a[k.slice(2)] = true;
  else { a[k.slice(2)] = v; i++; }
}
import {hideName} from '../lib/privacy.mjs';
if (a.owner) hideName(a.owner);
if (a.repo) hideName(String(a.repo).split('/')[0]);
const say = (s) => console.log(redact(s));
// a step that changes GitHub runs only inside approve, for the plan being run right now (the gate sets CONNECT_AI_PLAN).
// --dry (rehearsal) stops before every click that changes GitHub, so it needs no plan.
if (!a.dry) {
  const {runningPlanHas} = await import('../lib/gate.mjs');
  if (!runningPlanHas(process.cwd(), process.env.CONNECT_AI_PLAN, ['ego-step', kind, ...rest])) {
    console.error('  browser  not run: this step changes GitHub, so it runs only from approve <plan id> after your yes.');
    process.exit(1);
  }
}
try {
  const r = await runStep(kind, a, {log: say});
  const what = {created: `created ${r.url}`, saved: 'About box saved', protected: `rule saved${r.checks && r.checks !== 'none' ? ', ' + r.checks + ' required' : ''}`, already: 'already that way; nothing changed', on: `Pages on${r.after?.live ? ': ' + r.after.live : ''}`, off: 'Pages off',
    'handed-off': `handed to you in ${browserLabel()}: confirm it there yourself`, dry: `rehearsal: stopped before ${r.stoppedBefore}; nothing on GitHub changed${r.screenshot || r.shot ? '' : ''}`, uploaded: `uploaded in ${(r.commits || []).length} commit(s)`}[r.status] || r.status;
  say(`  browser  ${what}`);
  if (r.shot && fs.existsSync(r.shot)) say(`  picture  ${r.shot}`);
  process.exitCode = 0;
} catch (e) {
  console.error(redact(`  browser  stopped: ${e.message}`));
  process.exitCode = 1;
}
