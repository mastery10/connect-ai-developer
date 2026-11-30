#!/usr/bin/env node
// One step of an approved plan that is not git or gh: a console recipe in your browser, a payment API call (sandbox),
// a DNS record, a mail domain, or reading a CLI's connection info into .env. Run by `approve`, never by hand:
// a step that changes something runs only for the plan being run right now (the gate sets CONNECT_AI_PLAN).
// --dry (approve --rehearse) stops before anything changes, so it needs no plan.
// Keys and secrets go into .env only; this prints names, masks and what happened.
import {redact, scrub} from '../lib/privacy.mjs';

const [kind, ...rest] = process.argv.slice(2);
const dir = process.cwd();
const dry = rest.includes('--dry');
const argv = rest.filter((a) => a !== '--dry');
const say = (s) => console.log(redact(s));

// the flags as one object; every flag takes one value (the modules check names and values again)
function flags(list) {
  const a = {};
  for (let i = 0; i < list.length; i += 2) {
    const k = list[i], v = list[i + 1];
    if (!/^--[a-z][a-z0-9-]*$/.test(String(k)) || v === undefined) throw new Error(`dev-step ${kind}: arguments come as --name value`);
    const n = k.slice(2);
    if (Object.prototype.hasOwnProperty.call(a, n)) throw new Error(`dev-step ${kind}: --${n} given twice`);
    a[n] = v;
  }
  return a;
}

async function main() {
  if (!kind) throw new Error('dev-step <kind> ...: run by approve');
  if (!dry) {
    const {runningPlanHas} = await import('../lib/gate.mjs');
    if (!runningPlanHas(dir, process.env.CONNECT_AI_PLAN, ['dev-step', kind, ...argv])) {
      console.error('  step     not run: it changes something, so it runs only from approve <plan id> after your yes.');
      process.exitCode = 1;
      return;
    }
  }
  const {loadEnv} = await import('../templates/service/lib/env.mjs');
  const dns = await import('../lib/dns.mjs');
  const env = {...loadEnv(dir, {...process.env}), ...dns.opsEnv(dir)};

  if (kind === 'console') {
    const R = await import('../lib/recipes.mjs');
    const [id, ...more] = argv;
    const r = await R.runRecipeStep(id, flags(more), {dir, log: say, dry});
    R.printRecipe(r, say);
    if (!['done', 'already', 'dry', 'done-by-you', 'read'].includes(r.status)) process.exitCode = 1;
    return;
  }
  if (dns.DNS_STEPS.includes(kind) || dns.RESEND_STEPS.includes(kind)) {
    if (dry) { say(`  step     ${kind}: skipped in a rehearsal (it writes DNS or mail settings)`); return; }
    const run = dns.DNS_STEPS.includes(kind) ? dns.runDnsStep : dns.runResendStep;
    const r = await run(kind, argv, {env, log: say});
    say(`  ${kind.padEnd(8)} ${r.status || 'done'}${r.note ? ': ' + r.note : ''}`);
    for (const x of r.records || []) say(`           ${x.type} ${x.name} ${x.status || ''}`);
    if (r.status === 'not-yet' || r.status === 'error') process.exitCode = kind === 'dns-verify' ? 0 : 1;
    return;
  }
  const pay = await import('../lib/payapi.mjs');
  if (pay.API_STEPS.includes(kind)) {
    const r = await pay.runApiStep(kind, flags(argv), {env, log: say, dir, dry});
    pay.printApiResult(r, say);
    return;
  }
  const be = await import('../lib/backends.mjs');
  if (be.BACKEND_STEPS.includes(kind)) {
    const r = await be.runBackendStep(kind, argv, {dir, log: say, dry});
    say(`  ${kind}  ${r.status}${r.backend ? ' (' + r.backend + ')' : ''}`);
    for (const e of r.env || []) say(`  .env     ${e.name.padEnd(24)} ${e.mask || ''}  ${e.status}`);
    return;
  }
  throw new Error(`dev-step: unknown step ${String(kind).slice(0, 40)}`);
}

main().catch((e) => {
  console.error(redact(scrub(`  step     stopped: ${e && e.message || e}`)));
  process.exitCode = 1;
});
