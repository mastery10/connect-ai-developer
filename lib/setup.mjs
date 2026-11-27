// `setup`: choose, then connect. The person decides; the kit asks two short questions, shows what fits with the
// public facts (and where each fact was read), and only then wires the picks into a service.
//   setup                                   ask in the terminal (when there is one)
//   setup --sell digital --buyers world     show the cards with what fits (for an agent: it asks in chat, then runs this)
//   setup my-shop --pay toss,polar --storage local    make (or change) the service with the picks
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {PROVIDERS_INFO, CHECKED, ADVICE} from './providers.mjs';
import {newService, addPayments, addStorage, resolveStorage} from './scaffold.mjs';
import {RECORDS, FILE_STORES, STANDARDS, ASK, topRecords, topFiles, CHECKED as S_CHECKED} from './storage.mjs';
import {gold, dimmed, white, soft, width, wrap} from './banner.mjs';

export const SELLS = {digital: 'digital products, software, courses', subscription: 'a monthly subscription', physical: 'physical goods', service: 'a service or booking (lessons, consulting)'};
export const BUYERS = {korea: 'customers in Korea (원)', world: 'customers worldwide (USD)', both: 'both'};

// what fits, from the two answers. Only providers a new business can still sign up for.
export function recommend({sell = 'digital', buyers = 'korea', budget = 'free', runs = 'here'} = {}) {
  const pay = [];
  const digital = sell === 'digital' || sell === 'subscription';
  if (buyers === 'korea' || buyers === 'both') pay.push('toss');
  if (buyers === 'world' || buyers === 'both') pay.push(digital ? 'polar' : 'paypal');
  const why = [];
  if (pay.includes('toss')) why.push('Korean cards in 원: Toss Payments.');
  if (pay.includes('polar')) why.push('Digital, worldwide: Polar is the merchant of record, so it handles sales tax and VAT abroad. Paddle does the same; pick one of the two.');
  if (sell === 'subscription' && pay.includes('toss')) why.push('Monthly in 원: this starter does one-time Toss payments. Toss recurring billing (빌링) needs its own contract and code.');
  if (pay.includes('paypal')) why.push('Physical goods or services abroad: merchant-of-record providers are for digital products, so PayPal.');
  const records = topRecords({budget, runs}), files = topFiles({budget, runs});
  return {pay, records: records.map((r) => r.id), files: files.map((f) => f.id), storage: {records: records[0].id, files: records[0].files || files[0].id}, why, mock: true, budget, runs};
}

const lineW = () => Math.max(60, Math.min((process.stdout.columns || +process.env.COLUMNS || 100) - 6, 96));
// a gold card, every row the same width (Korean counts as two columns)
export function card(title, right, blocks, out = console.log) {
  const W = lineW();
  const rows = [''];
  for (const b of blocks) {
    if (b === null) { rows.push(''); continue; }
    const [label, text, paint = (x) => x, indent = 0] = b;
    const lead = ' '.repeat(2 + indent) + (label ? dimmed(label.padEnd(6)) : ' '.repeat(6));
    const room = W - 2 - indent - 6 - 2;
    wrap(String(text), room).forEach((l, i) => rows.push((i ? ' '.repeat(2 + indent + 6) : lead) + paint(l)));
  }
  rows.push('');
  const head = ` ${title} `, tail = ` ${right} `;
  out('  ' + gold('╭─') + white(head) + gold('─'.repeat(Math.max(2, W - width(head) - width(tail) - 2))) + dimmed(tail) + gold('─╮'));
  for (const r of rows) out('  ' + gold('│') + r + ' '.repeat(Math.max(0, W - width(r))) + gold('│'));
  out('  ' + gold('╰' + '─'.repeat(W) + '╯'));
}

export function paymentCard(rec = {pay: []}, out = console.log, {all = false} = {}) {
  const list = PROVIDERS_INFO.filter((p) => p.id !== 'mock' && (all || !p.closed || rec.pay.includes(p.id)));
  const blocks = [];
  list.forEach((p, i) => {
    const star = rec.pay.includes(p.id);
    blocks.push(['', `${i + 1}  ${star ? '★ ' : '  '}${p.name}${p.mor ? '   merchant of record' : ''}${p.closed ? '   CLOSED to new sign-ups' : ''}`, star ? gold : white]);
    blocks.push(['', p.fits, soft, 5]);
    blocks.push(['fee', p.fee, (x) => x, 5]);
    blocks.push(['tax', p.tax, dimmed, 5]);
    blocks.push(['Korea', p.korea, dimmed, 5]);
    blocks.push(['test', p.test, dimmed, 5]);
    blocks.push(['read', p.links.fees, dimmed, 5]);
    if (i < list.length - 1) blocks.push(null);
  });
  card('PAYMENTS  pick one or more', `read ${CHECKED}`, blocks, out);
  return list.map((p) => p.id);
}

function storeBlocks(list, star) {
  const blocks = [];
  list.forEach((e, i) => {
    blocks.push(['', `${i + 1}  ${e.id === star ? '★ ' : '  '}${e.name}${e.wired ? '' : '   (compare only, not connected yet)'}`, e.id === star ? gold : white]);
    blocks.push(['', STANDARDS[e.std], soft, 5]);
    blocks.push(['free', e.facts, (x) => x, 5]);
    blocks.push(['lock', e.lock, dimmed, 5]);
    blocks.push(['local', e.local, dimmed, 5]);
    if (e.limit) blocks.push(['note', e.limit, soft, 5]);
    if (e.src) blocks.push(['read', e.src, dimmed, 5]);
    if (i < list.length - 1) blocks.push(null);
  });
  return blocks;
}
// top 3 for the answers. The whole catalog (22 record stores, 8 file stores) is in: compare --all
export function storageCard(rec, out = console.log, {all = false} = {}) {
  const recs = all ? RECORDS : rec.records.map((id) => RECORDS.find((r) => r.id === id));
  const files = all ? FILE_STORES : rec.files.map((id) => FILE_STORES.find((f) => f.id === id));
  card(`RECORDS  ${all ? 'every option' : 'top 3 for your answers'}`, `read ${S_CHECKED}`, storeBlocks(recs, rec.storage?.records), out);
  out('');
  card(`FILES  ${all ? 'every option' : 'top 3'}`, `read ${S_CHECKED}`, storeBlocks(files, rec.storage?.files), out);
  return {records: recs.map((r) => r.id), files: files.map((f) => f.id)};
}

// one pick: a number from the list shown, or any name the kit knows
export function pickOne(answer, shown, known) { const a = String(answer || '').trim().toLowerCase(); if (!a) return null; if (/^\d+$/.test(a)) return shown[Number(a) - 1] || null; return known.includes(a) ? a : null; }

// numbers or names -> provider ids ("1,2" or "toss,polar")
export function parsePicks(answer, ids) {
  return [...new Set(String(answer || '').split(/[\s,]+/).filter(Boolean).map((a) => (/^\d+$/.test(a) ? ids[Number(a) - 1] : a.toLowerCase())).filter((x) => ids.includes(x)))];
}

// make the service, or change the one in `dir`, with what the person picked
export function applySetup(dir, {pay = [], storage, name, answers = {}} = {}) {
  dir = path.resolve(dir);
  const closed = pay.filter((p) => PROVIDERS_INFO.find((x) => x.id === p)?.closed);
  const payments = ['mock', ...pay.filter((p) => p !== 'mock')];
  const isService = fs.existsSync(path.join(dir, '.env')) && fs.existsSync(path.join(dir, 'server.mjs'));
  let r;
  const before = (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, '.connect-ai-dev', 'setup.json'), 'utf8')); } catch { return null; } })();
  if (isService) {
    // an existing service: payments are added; storage changes only when a storage pick is given
    const a = addPayments(dir, payments);
    if (storage) {
      storage = resolveStorage(storage);
      const b = addStorage(dir, storage, {reset: !before || before.records !== storage.records || before.filesAt !== storage.files});
      r = {dir, made: false, payments: a.payments, missing: [...a.missing, ...b.empty], db: b.db, files: b.files, next: b.next, moved: before && (before.records !== storage.records || before.filesAt !== storage.files) ? 'Records and files already saved stay where they were: this changes where NEW ones go. Move old data yourself if you need it.' : null};
    } else {
      storage = before ? {records: before.records, files: before.filesAt} : {records: '(unchanged)', files: '(unchanged)'};
      r = {dir, made: false, payments: a.payments, missing: a.missing, db: '(unchanged)', files: '(unchanged)'};
    }
  } else {
    storage = resolveStorage(storage || 'local');
    const n = newService(dir, {name, payments, storage, currency: pay.includes('toss') || !pay.length ? 'KRW' : 'USD'});
    r = {dir, made: true, payments: n.payments, missing: n.missing, db: n.db, files: n.files};
  }
  // what was chosen, when, and from which facts: the care report and the agent read this later
  const rec = {at: new Date().toISOString(), factsRead: CHECKED, answers, pay, records: storage.records, filesAt: storage.files, db: r.db, files: r.files};
  fs.mkdirSync(path.join(dir, '.connect-ai-dev'), {recursive: true});
  fs.writeFileSync(path.join(dir, '.connect-ai-dev', 'setup.json'), JSON.stringify(rec, null, 2) + '\n');
  return {...r, closed, records: storage.records, filesAt: storage.files};
}

export async function interview({ask, out = console.log}) {
  out('  ' + white('Four questions, then you pick.') + dimmed('   네 가지만 여쭤볼게요. 고르는 건 여러분들이 해요.'));
  out('');
  const sellIds = Object.keys(SELLS);
  sellIds.forEach((k, i) => out(`    ${i + 1}  ${SELLS[k]}`));
  const sell = sellIds[Number(await ask('  What do you sell? 무엇을 파나요? (1-4): ')) - 1] || 'digital';
  out('');
  const buyIds = Object.keys(BUYERS);
  buyIds.forEach((k, i) => out(`    ${i + 1}  ${BUYERS[k]}`));
  const buyers = buyIds[Number(await ask('  Who buys? 누가 사나요? (1-3): ')) - 1] || 'korea';
  out('');
  const bIds = Object.keys(ASK.budget);
  bIds.forEach((k, i) => out(`    ${i + 1}  ${ASK.budget[k]}`));
  const budget = bIds[Number(await ask('  Budget? 예산은요? (1-3): ')) - 1] || 'free';
  out('');
  const rIds = Object.keys(ASK.runs);
  rIds.forEach((k, i) => out(`    ${i + 1}  ${ASK.runs[k]}`));
  const runs = rIds[Number(await ask(`  Where will it run? 어디서 돌릴까요? (1-${rIds.length}): `)) - 1] || 'here';
  out('');
  const rec = recommend({sell, buyers, budget, runs});
  const ids = paymentCard(rec, out);
  for (const w of rec.why) out('  ' + soft(w));
  out(dimmed('  ★ = fits your answers. Mock (this computer only) is always added, so the flow works before any key.'));
  const pay = parsePicks(await ask(`  Pick payments (numbers or names, comma between; Enter = ${rec.pay.join(', ')}): `), ids);
  out('');
  const ids2 = storageCard(rec, out);
  const recId = pickOne(await ask(`  Pick where records go (number, or any name from compare --all; Enter = ${rec.storage.records}): `), ids2.records, RECORDS.filter((x) => x.wired).map((x) => x.id)) || rec.storage.records;
  const r = RECORDS.find((x) => x.id === recId);
  const filesDefault = r?.files || rec.storage.files;
  const fPick = pickOne(await ask(`  Pick where files go (Enter = ${filesDefault}): `), ids2.files, FILE_STORES.map((x) => x.id));
  return {sell, buyers, budget, runs, pay: pay.length ? pay : rec.pay, storage: {records: recId, files: fPick || filesDefault}};
}

export function terminalAsk() {
  const rl = readline.createInterface({input: process.stdin, output: process.stdout});
  const ask = (q) => new Promise((ok) => rl.question(q, ok));
  return {ask, close: () => rl.close()};
}

export const _advice = ADVICE;
export {ASK};
