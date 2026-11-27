// Page readers for GitHub in the browser. Each one takes (document, url, arg) and returns plain data.
// They run inside the browser (page.evaluate, CONNECT AI Browser or Ego Lite) and, in the tests, on recorded pages (tests/fixtures/github).
// Every function is self-contained (no outside names), because it is sent to the page as text.
// GitHub changes its pages now and then: each reader tries the page's own data first, then the visible page,
// and says `unknown` instead of guessing.

export const READERS = {
  // signed in? GitHub puts the account in <meta name="user-login"> on every page when you are signed in
  login: function (doc, url) {
    const m = doc.querySelector('meta[name="user-login"]');
    const login = m ? (m.getAttribute('content') || '').trim() : '';
    let p = '';
    try { p = new URL(url).pathname; } catch (e) {}
    const signInPage = /^\/(login|session|sessions\/)/.test(p) || !!doc.querySelector('input[name="password"]');
    return {signedIn: !!login && !signInPage, login: login || null};
  },

  // github.com/new: what the form says now (owner, name, description, visibility, template, README, .gitignore, license)
  newForm: function (doc) {
    const t = (e) => (e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : '');
    const aria = (sel) => { const e = doc.querySelector(sel); return e ? e.getAttribute('aria-label') || '' : ''; };
    const after = (s) => (s.indexOf(':') >= 0 ? s.slice(s.indexOf(':') + 1).trim() : s);
    const ownerLabel = aria('#owner-dropdown-header-button');
    const nameEl = doc.querySelector('#repository-name-input');
    const descEl = doc.querySelector('input[name="Description"], textarea[name="Description"]');
    const ok = doc.querySelector('#RepoNameInput-is-available');
    const bad = doc.querySelector('#RepoNameInput-message');
    const readme = doc.querySelector('button[aria-labelledby="add-readme"]');
    const byLabel = (id) => { const b = [...doc.querySelectorAll('button[aria-labelledby]')].find((x) => (x.getAttribute('aria-labelledby') || '').split(' ')[0] === id); return b ? t(b) : ''; };
    const template = [...doc.querySelectorAll('button[aria-label]')].map((b) => b.getAttribute('aria-label')).find((l) => /^Start with a template:/.test(l)) || '';
    const submit = [...doc.querySelectorAll('button[type="submit"]')].find((b) => /Create repository/i.test(t(b)));
    return {
      found: !!(nameEl && ownerLabel),
      owner: ownerLabel ? ownerLabel.split(',')[0].trim() : null,
      name: nameEl ? nameEl.value || nameEl.getAttribute('value') || '' : null,
      description: descEl ? descEl.value || descEl.getAttribute('value') || '' : null,
      visibility: after(aria('#visibility-anchor-button')).toLowerCase() || null,
      template: after(template) || null,
      readme: readme ? readme.getAttribute('aria-pressed') === 'true' : null,
      gitignore: byLabel('add-gitignore') || null,
      license: byLabel('add-license') || null,
      nameOk: ok && t(ok) ? true : bad && t(bad) ? false : null,
      nameMessage: t(ok) || t(bad) || '',
      submit: !!submit,
    };
  },

  // owner choices in the open owner menu
  owners: function (doc) {
    return [...doc.querySelectorAll('[role="menuitemradio"]')].map((e) => ({name: (e.textContent || '').trim().split(/\s+/)[0], checked: e.getAttribute('aria-checked') === 'true'})).filter((x) => x.name);
  },

  // the repository home: description, website, topics, visibility label, empty repository or not
  about: function (doc) {
    const t = (e) => (e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : '');
    const box = [...doc.querySelectorAll('h2')].find((h) => /^About\b/.test(t(h)));
    const side = box ? box.parentElement && box.parentElement.parentElement || box.parentElement : doc;
    const p = side ? side.querySelector('p') : null;
    const topics = [...new Set([...doc.querySelectorAll('a[href*="/topics/"]')].map((a) => (a.getAttribute('href') || '').split('/topics/')[1]).filter((x) => x && /^[a-z0-9-]+$/.test(x)))];
    const site = side ? [...side.querySelectorAll('a[href^="http"]')].map((a) => a.getAttribute('href')).find((h) => !/github\.com\//.test(h)) : null;
    const label = [...doc.querySelectorAll('span.Label, span[class*="Label"]')].map(t).find((x) => /^(Public|Private|Internal)( template)?$/.test(x)) || null;
    const body = t(doc.body);
    return {description: p ? t(p) : null, website: site || null, topics, visibility: label ? label.split(' ')[0].toLowerCase() : null, empty: /Quick setup|This repository is empty|uploading an existing file/i.test(body)};
  },

  // Settings > General: visibility (Danger Zone), and whether we are allowed to see settings at all
  settings: function (doc) {
    const body = (doc.body ? doc.body.textContent : '').replace(/\s+/g, ' ');
    const m = /This repository is currently (public|private|internal)/i.exec(body);
    return {visibility: m ? m[1].toLowerCase() : null, danger: /Danger Zone/.test(body), canAdmin: /Danger Zone|Change visibility/.test(body)};
  },

  // Settings > Branches (and rulesets): which rules protect which branches; whether GitHub asks for a paid plan
  branches: function (doc, url) {
    const body = (doc.body ? doc.body.textContent : '').replace(/\s+/g, ' ');
    const rules = [...new Set([...doc.querySelectorAll('a[href*="/settings/branch_protection_rules/"]')].filter((a) => /branch_protection_rules\/\d+/.test(a.getAttribute('href') || '')).map((a) => (a.textContent || '').trim()).filter(Boolean))];
    const rulesets = [...doc.querySelectorAll('a[href*="/settings/rules/"]')].filter((a) => /\/settings\/rules\/\d+/.test(a.getAttribute('href') || '')).map((a) => (a.textContent || '').trim()).filter(Boolean);
    return {classic: rules, rulesets: [...new Set(rulesets)], needsUpgrade: /(Upgrade to GitHub (Pro|Team)|won.t be enforced|not enforced)/i.test(body)};
  },

  // the classic "new branch protection rule" form: which boxes are ticked now
  protectForm: function (doc) {
    const f = [...doc.querySelectorAll('form')].find((x) => /branch_protection_rules/.test(x.getAttribute('action') || ''));
    if (!f) return {found: false};
    const box = (n) => { const e = f.querySelector('input[name="' + n + '"]'); return e ? !!(e.checked || e.hasAttribute('checked')) : null; };
    const pat = f.querySelector('input[name="rule"]');
    const count = f.querySelector('input[name="required_approving_review_count"]:checked') || [...f.querySelectorAll('input[name="required_approving_review_count"]')].find((e) => e.hasAttribute('checked'));
    return {found: true, pattern: pat ? pat.value || pat.getAttribute('value') || '' : null, pullRequest: box('has_required_reviews'), approvals: box('has_required_reviews_reviews'), approvalCount: count ? Number(count.getAttribute('value')) : null,
      statusChecks: box('has_required_statuses'), strict: box('strict_required_status_checks_policy'), forcePush: box('allows_force_pushes'), deletions: box('allows_deletions'), admins: box('enforce_all_for_admins'),
      create: !![...f.querySelectorAll('button[type="submit"]')].find((b) => /^\s*Create\s*$/.test(b.textContent || ''))};
  },

  // Actions: the latest runs, newest first. The page's own data first, the links on the page second.
  runs: function (doc) {
    const out = [];
    const norm = (s) => String(s || '').replace(/^WORKFLOW_RUN_(CONCLUSION|STATUS)_/, '').toLowerCase() || null;
    const scan = (o, depth) => {
      if (!o || depth > 8 || out.length > 50) return;
      if (Array.isArray(o)) { for (const x of o) scan(x, depth + 1); return; }
      if (typeof o !== 'object') return;
      if (o.runUrl && o.state) { out.push({workflowName: o.workflowName || o.name || null, title: o.title || null, number: o.runNumber || null, status: norm(o.state.status), conclusion: norm(o.state.conclusion), headBranch: o.branch ? o.branch.title || String(o.branch.name || '').replace(/^refs\/heads\//, '') : null, createdAt: o.createdAt ? o.createdAt.timestamp || o.createdAt : null, url: o.runUrl}); return; }
      for (const k of Object.keys(o)) scan(o[k], depth + 1);
    };
    for (const s of doc.querySelectorAll('script[type="application/json"][data-target="react-app.embeddedData"]')) { try { scan(JSON.parse(s.textContent), 0); } catch (e) {} }
    if (out.length) return {source: 'page-data', runs: out};
    const seen = new Set();
    for (const a of doc.querySelectorAll('a[href*="/actions/runs/"]')) {
      const h = a.getAttribute('href') || '';
      if (!/\/actions\/runs\/\d+$/.test(h) || seen.has(h)) continue;
      seen.add(h);
      const row = a.closest('[data-testid], li, [role="row"], .Box-row') || a.parentElement;
      const txt = (row ? row.textContent : '').replace(/\s+/g, ' ');
      const c = /(completed successfully|failed|cancelled|canceled|skipped|in progress|queued)/i.exec(txt);
      const map = {'completed successfully': 'success', failed: 'failure', cancelled: 'cancelled', canceled: 'cancelled', skipped: 'skipped', 'in progress': null, queued: null};
      out.push({workflowName: null, title: (a.textContent || '').trim() || null, number: null, status: c && /progress|queued/i.test(c[1]) ? 'in_progress' : 'completed', conclusion: c ? map[c[1].toLowerCase()] : null, headBranch: null, createdAt: null, url: h.startsWith('http') ? h : 'https://github.com' + h});
    }
    return {source: out.length ? 'page' : 'none', runs: out};
  },

  // open issues or pull requests on the list page
  items: function (doc, url, kind) {
    const re = kind === 'pulls' ? /\/pull\/(\d+)$/ : /\/issues\/(\d+)$/;
    const seen = new Map();
    const links = [...doc.querySelectorAll('a[data-testid$="title-link"], a[data-hovercard-type="issue"], a[data-hovercard-type="pull_request"], a.Link--primary')];
    for (const a of links) {
      const h = a.getAttribute('href') || '';
      const m = re.exec(h);
      if (!m || seen.has(m[1])) continue;
      seen.set(m[1], {number: Number(m[1]), title: (a.textContent || '').replace(/\s+/g, ' ').trim(), url: h.startsWith('http') ? h : 'https://github.com' + h});
    }
    const body = (doc.body ? doc.body.textContent : '').replace(/\s+/g, ' ');
    const none = /(There aren.t any open|No results|0 Open|No (pull requests|issues) matched)/i.test(body);
    return {items: [...seen.values()], none: none && !seen.size};
  },

  // Dependabot alerts: on or off, and the open ones on the page
  dependabot: function (doc) {
    const body = (doc.body ? doc.body.textContent : '').replace(/\s+/g, ' ');
    if (/Dependabot alerts are disabled/i.test(body)) return {enabled: false, open: null, alerts: []};
    const alerts = [];
    const seen = new Set();
    for (const a of doc.querySelectorAll('a[href*="/security/dependabot/"]')) {
      const h = a.getAttribute('href') || '';
      if (!/\/security\/dependabot\/\d+$/.test(h) || seen.has(h)) continue;
      seen.add(h);
      const row = a.closest('li, [role="row"], .Box-row') || a.parentElement;
      const sev = /\b(critical|high|moderate|medium|low)\b/i.exec(row ? row.textContent : '');
      alerts.push({title: (a.textContent || '').replace(/\s+/g, ' ').trim(), severity: sev ? sev[1].toLowerCase() : null, url: h.startsWith('http') ? h : 'https://github.com' + h});
    }
    const m = /(\d+)\s+Open/i.exec(body);
    return {enabled: /Dependabot alerts|No open alerts|Open\b/i.test(body) ? true : null, open: m ? Number(m[1]) : alerts.length, alerts};
  },

  // Settings > Pages: live or not, built from which branch and folder, or by a workflow
  pages: function (doc) {
    const body = (doc.body ? doc.body.textContent : '').replace(/\s+/g, ' ');
    const live = /Your site is live at (https?:\/\/\S+?)(\s|$)/.exec(body);
    const from = /currently being built from the (\S+) folder in the (\S+) branch/.exec(body);
    const type = doc.querySelector('input[name="build_type"][checked]');
    const off = /GitHub Pages is currently disabled|Select a source below to enable|None\s*Save/i.test(body) && !live;
    return {live: live ? live[1].replace(/[.,]$/, '') : null, enabled: live || from ? true : off ? false : null, source: type ? (type.getAttribute('value') === 'workflow' ? 'actions' : 'branch') : null, branch: from ? from[2] : null, folder: from ? from[1] : null, canUnpublish: /Unpublish site/.test(body)};
  },

  // Settings > Secrets and variables > Actions: the NAMES of repository secrets (never values; GitHub never shows them)
  secrets: function (doc) {
    const names = [];
    for (const s of doc.querySelectorAll('script[type="application/json"][data-target="react-partial.embeddedData"]')) {
      try { const p = JSON.parse(s.textContent).props; if (p && p.scope === 'Repository') for (const it of p.items || []) if (it && it.name) names.push(it.name); } catch (e) {}
    }
    const body = (doc.body ? doc.body.textContent : '').replace(/\s+/g, ' ');
    return {names, none: /This repository has no secrets/.test(body) && !names.length};
  },

  // Add file > Upload files: the file box, the commit message, commit straight to the branch, the button
  upload: function (doc) {
    const inp = doc.querySelector('#upload-manifest-files-input');
    const msg = doc.querySelector('#commit-summary-input');
    const direct = doc.querySelector('input[name="commit-choice"][value="direct"]');
    const btn = [...doc.querySelectorAll('button[type="submit"]')].find((b) => /Commit changes/.test(b.textContent || ''));
    const box = doc.querySelector('file-attachment');
    const man = doc.querySelector('input[name="manifest_id"]');
    const br = doc.querySelector('.branch-name');
    return {found: !!(inp && msg && btn), direct: direct ? !!(direct.checked || direct.hasAttribute('checked')) : null, maxFiles: box ? Number(box.getAttribute('data-directory-upload-max-files')) || null : null,
      branch: br ? (br.textContent || '').trim() : null, manifest: man ? man.value || man.getAttribute('value') || '' : null, ready: btn ? !(btn.disabled || btn.hasAttribute('disabled')) : null};
  },

  // the "new secret" page: is the form there, what name is filled in (the value box is never read)
  secretForm: function (doc) {
    const n = doc.querySelector('input[name="secret_name"]');
    return {found: !!n && !!doc.querySelector('textarea[name="secret_value"]'), name: n ? n.value || n.getAttribute('value') || '' : null};
  },
};

// the readers as one object literal (text), for the script that runs in the browser
export const readersSource = () => '{' + Object.entries(READERS).map(([k, f]) => `${JSON.stringify(k)}: ${f.toString()}`).join(',\n') + '}';
