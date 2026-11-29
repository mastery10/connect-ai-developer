// A fake ELDO / Ego Lite for tests: a task space whose page serves recorded or model pages (linkedom), so a browser
// script written by the kit really runs: goto, read, fill, click, screenshot, the person's turn. Every call is written down.
// No network, no browser. Used by the v0.4 tests (recipes, domains, research).
import fs from 'node:fs';

let parseHTML = null;
try { ({parseHTML} = await import('linkedom')); } catch {}
export const NO_DOM = parseHTML ? false : 'linkedom is a dev dependency (npm install in the kit)';

// routes: {urlPrefix: html | (url) => html | {redirect: url}}. The longest matching prefix wins.
// clicks: {selectorPart: (doc, load, url) => void}: what a click on a matching selector does (load(url) moves the page).
// human: what the person does when the space is handed to them: (doc, load) => void, or null = they never come back.
// navigating: the first n reads of the page fail the way a real browser fails while a redirect replaces the page.
// slow: url prefixes whose page shows but never finishes loading (goto times out after the page is there).
export function fakeBrowser({routes = {}, clicks = {}, human = null, files = {}, navigating = 0, slow = []} = {}) {
  const calls = [];
  let moving = navigating;
  let cur = null, curUrl = 'about:blank';
  const load = (url) => {
    const key = Object.keys(routes).sort((a, b) => b.length - a.length).find((k) => url === k || url.startsWith(k));
    let v = key ? routes[key] : '<html><head><title>Not found</title></head><body>404</body></html>';
    if (typeof v === 'function') v = v(url);
    // {redirect: url}: the site sends you elsewhere (a console that is signed out goes to its sign-in page)
    if (v && typeof v === 'object' && v.redirect) return load(v.redirect);
    cur = parseHTML(v).document; curUrl = url;
  };
  const el = (sel) => { try { return cur.querySelector(String(sel).replace(/^loc=css:/, '')); } catch { return null; } };
  const ev = (fnOrStr, arg) => {
    const src = typeof fnOrStr === 'string' ? fnOrStr : `(${fnOrStr.toString()})(${JSON.stringify(arg === undefined ? null : arg)})`;
    return new Function('document', 'location', 'return ' + src)(cur, {href: curUrl});
  };
  const page = {
    label: 'p1',
    goto: async (u) => { calls.push(['goto', u]); load(u); if (slow.some((x) => u.startsWith(x))) throw new Error('page.goto: Timeout 60000ms exceeded.'); },
    reload: async () => load(curUrl), url: async () => curUrl, title: async () => (cur?.querySelector('title')?.textContent || ''),
    waitForLoadState: async () => {}, waitForTimeout: async () => {}, waitForNetworkIdle: async () => {},
    waitForSelector: async (sel) => { if (!el(sel)) throw new Error('timeout waiting for ' + sel); },
    waitForFunction: async () => true, waitForURL: async () => {},
    evaluate: async (f, a) => { if (moving > 0) { moving--; calls.push(['navigating']); throw new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation'); } return ev(f, a); },
    fill: async (sel, v) => { calls.push(['fill', sel, v]); const e = el(sel); if (!e) throw new Error('fill: no ' + sel); e.setAttribute('value', v); e.value = v; },
    type: async (sel, v) => { calls.push(['type', sel, v]); const e = el(sel); if (e) { e.setAttribute('value', v); e.value = v; } },
    check: async (sel) => { calls.push(['check', sel]); const e = el(sel); if (e) { e.setAttribute('checked', ''); e.checked = true; } },
    selectOption: async (sel, v) => { calls.push(['select', sel, v]); const e = el(sel); if (e) e.setAttribute('data-selected', String(v)); },
    press: async (sel, k) => calls.push(['press', sel, k]), focus: async (sel) => calls.push(['focus', sel]),
    click: async (sel, o) => {
      calls.push(['click', sel, o && o.label]);
      const e = el(sel);
      if (!e && !/^text=|:has-text/.test(sel)) throw new Error('click: no ' + sel);
      const h = Object.keys(clicks).find((k) => String(sel).includes(k) || (e && (e.getAttribute('data-caidev') === k || (e.textContent || '').trim() === k)));
      if (h) clicks[h](cur, load, curUrl);
    },
    setInputFiles: async (sel, f) => calls.push(['files', sel, [].concat(f).length]),
    screenshot: async ({path: f}) => { calls.push(['shot', f]); if (f) fs.writeFileSync(f, files.png || 'png'); return f; },
  };
  const task = {
    spaceId: 999, page: () => page,
    plan: async (l) => calls.push(['plan', l.length]), step: async (t) => calls.push(['step', t]), done: async () => calls.push(['done']),
    handOff: async (reason) => calls.push(['handOff', reason]),
    waitForControl: async () => { calls.push(['waitForControl']); if (!human) throw new Error('timeout'); human(cur, load, curUrl); },
    askHuman: async (reason) => { calls.push(['askHuman', reason]); if (!human) throw new Error('timeout'); human(cur, load, curUrl); },
    finish: async (o) => calls.push(['finish', JSON.stringify(o)]),
  };
  return {calls, page, doc: () => cur, taskSpace: async () => task, newTaskSpace: async () => task};
}

// run a script the kit wrote (ego.mjs wrap) inside the fake, return the result object it prints
export async function runScript(script, f) {
  const AF = Object.getPrototypeOf(async function () {}).constructor;
  let line = null;
  const con = {log: (...a) => { const s = a.join(' '); if (s.includes('__CAIDEV_RESULT__')) line = s.slice(s.indexOf('__CAIDEV_RESULT__') + 17).replace(/^[0-9a-f]{16} /, ''); }};
  const proc = {stdout: {write: (t, cb) => { con.log(String(t).replace(/\n$/, '')); if (cb) cb(); return true; }}, env: process.env};
  const imp = (m) => import(m);
  await new AF('taskSpace', 'newTaskSpace', 'console', 'process', '__import', script.replace(/\bawait import\(/g, 'await __import('))(f.taskSpace, f.newTaskSpace, con, proc, imp);
  return JSON.parse(line);
}
