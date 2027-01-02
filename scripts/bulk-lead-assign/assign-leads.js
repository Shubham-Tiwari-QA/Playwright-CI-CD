#!/usr/bin/env node
/**
 * Assign CRM leads from parsed WhatsApp rows.
 * Stage = https://devcrm.classmonitor.com
 * Live  = https://newcrm.classmonitor.com
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const session = require('./session');
const { loadEnvFile } = require('../../utils/helpers');
const {
  parseWhatsAppPaste,
  matchRow,
  dateFilterWindow,
  normalizeDateFilter,
} = require('./parse-whatsapp');

const root = path.resolve(__dirname, '..', '..');
loadEnvFile(path.join(root, '.env'));

function normalizeTarget(target) {
  const value = String(target || 'stage').trim().toLowerCase();
  if (['live', 'prod', 'production', 'newcrm'].includes(value)) return 'live';
  return 'stage';
}

function crmConfig(target = 'stage') {
  const selected = normalizeTarget(target);
  const channel = process.env.DEVCRM_BROWSER_CHANNEL || 'chrome';
  const headed = process.env.BULK_ASSIGN_HEADED === '1';

  if (selected === 'live') {
    return {
      target: 'live',
      label: 'Production',
      baseUrl: (process.env.BULK_ASSIGN_LIVE_URL || 'https://newcrm.classmonitor.com').replace(/\/$/, ''),
      email: process.env.BULK_ASSIGN_LIVE_EMAIL || process.env.CRM_USERNAME || process.env.DEVCRM_LOGIN_EMAIL,
      password: process.env.BULK_ASSIGN_LIVE_PASSWORD || process.env.CRM_PASSWORD || '',
      channel,
      headed,
    };
  }

  return {
    target: 'stage',
    label: 'Staging',
    baseUrl: (process.env.BULK_ASSIGN_CRM_URL || 'https://devcrm.classmonitor.com').replace(/\/$/, ''),
    email: process.env.BULK_ASSIGN_EMAIL || process.env.DEVCRM_LOGIN_EMAIL || process.env.CRM_USERNAME,
    password:
      process.env.BULK_ASSIGN_PASSWORD ||
      process.env.LEAD_DIST_PASSWORD ||
      process.env.DEVCRM_UAT_PASSWORD ||
      '',
    channel,
    headed,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function login(page, config) {
  if (!config.email || !config.password) {
    throw new Error(`${config.label || 'CRM'} credentials are not configured. Add them to the .env file.`);
  }
  await page.goto(`${config.baseUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('#email').fill(config.email);
  await page.locator('#password').fill(config.password);
  const remember = page.locator('#remember-me, input[name*="remember" i]').first();
  if (await remember.count()) {
    await remember.check({ timeout: 5000 }).catch(() => remember.check({ force: true, timeout: 3000 }).catch(() => {}));
  }
  await page.getByRole('button', { name: /sign in/i }).click();
  const outcome = await Promise.race([
    page.waitForURL(/\/admin\//, { timeout: 45000, waitUntil: 'domcontentloaded' }).then(() => 'ok'),
    page.getByText(/credentials do not match|too many login attempts/i).first()
      .waitFor({ state: 'visible', timeout: 45000 }).then(() => 'rejected'),
  ]);
  if (outcome !== 'ok') {
    throw new Error(`${config.label} CRM rejected the saved login. Update the credentials in the .env file.`);
  }
}

const pendingLogins = new Map();

// Sign in with a hidden browser so the login page is never shown.
function refreshSession(config, saved) {
  if (!pendingLogins.has(config.target)) {
    const job = (async () => {
      const browser = await chromium.launch({ channel: config.channel, headless: true });
      try {
        const context = await browser.newContext({ storageState: saved || undefined, viewport: { width: 1440, height: 960 } });
        const page = await context.newPage();
        if (saved) await page.goto(`${config.baseUrl}/admin/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        if (!saved || !new URL(page.url()).pathname.startsWith('/admin')) {
          await context.clearCookies();
          await login(page, config);
        }
        const state = await context.storageState();
        session.saveSession(config, state);
        return state;
      } catch (err) {
        throw new Error(`Could not sign in to ${config.label} CRM. ${String(err.message || err).split('\n')[0]}`);
      } finally {
        await browser.close().catch(() => {});
      }
    })().finally(() => pendingLogins.delete(config.target));
    pendingLogins.set(config.target, job);
  }
  return pendingLogins.get(config.target);
}

async function ensureSession(config) {
  if (pendingLogins.has(config.target)) return pendingLogins.get(config.target);
  const status = await session.checkSession(config);
  const state = session.readSession(config);
  if (status === 'valid' && state) return state;
  return refreshSession(config, status === 'unknown' ? state : null);
}

async function keepSessionsAlive() {
  for (const target of ['stage', 'live']) {
    const config = crmConfig(target);
    if (!pendingLogins.has(target) && session.readSession(config)) await session.checkSession(config);
  }
}

const sessionContexts = new WeakSet();

async function openCrm(page, config, url) {
  const open = () => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await open();
  if (new URL(page.url()).pathname.startsWith('/admin')) return;
  const context = page.context();
  if (sessionContexts.has(context)) {
    const state = await refreshSession(config);
    await context.clearCookies();
    await context.addCookies(state.cookies);
  } else {
    await login(page, config);
  }
  await open();
}

function showingCount(text) {
  const match = String(text || '').match(/Showing\s+\d+\s+to\s+\d+\s+of\s+([\d,]+)/i);
  return match ? match[1] : '';
}

async function applyDateFilter(page, filter, now = new Date()) {
  const window = dateFilterWindow(filter, now);
  if (!window) return null;
  const input = page.locator('#leadsrange');
  if (!(await input.count())) {
    throw new Error('CRM Lead Bank date filter was not found');
  }

  const beforeCount = showingCount(await page.locator('body').innerText());
  const response = page
    .waitForResponse((res) => /livewire/i.test(res.url()) && res.request().method() === 'POST', { timeout: 40000 })
    .catch(() => null);
  const emitted = await page.evaluate(({ startLabel, endLabel, label }) => {
    const el = document.querySelector('#leadsrange');
    if (el) el.value = label;
    if (window.livewire && typeof window.livewire.emit === 'function') {
      window.livewire.emit('filterDateRange', startLabel, endLabel);
      return true;
    }
    return false;
  }, { startLabel: window.startLabel, endLabel: window.endLabel, label: window.label });
  if (!emitted) throw new Error('Could not apply the CRM Lead Bank date filter');
  await response;

  for (let i = 0; i < 6; i += 1) {
    await page.waitForTimeout(300);
    const afterCount = showingCount(await page.locator('body').innerText());
    if (afterCount !== beforeCount) break;
  }
  await page.evaluate((label) => {
    const el = document.querySelector('#leadsrange');
    if (el) el.value = label;
  }, window.label);
  await page.waitForTimeout(400);
  return window;
}

async function applyLast7DaysFilter(page, now = new Date()) {
  return applyDateFilter(page, 'last7', now);
}

function leadNotFoundError(config, options = {}, lead = {}) {
  const window = dateFilterWindow(normalizeDateFilter(options), options.now || new Date());
  if (window && lead.outsideRange) {
    return `Lead exists but is outside ${window.name} (${window.label}). Updated ${lead.updatedAt || lead.generatedAt}. Choose All dates to include it.`;
  }
  return window
    ? `Lead not found in ${config.label} Lead Bank for ${window.name} (${window.label})`
    : `No lead with this phone number exists in the ${config.label} Lead Bank.`;
}

async function openLeadBank(page, config, options = {}) {
  await openCrm(page, config, `${config.baseUrl}/admin/lead/leadbank?show=20`);
  await searchBox(page).waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  const filter = normalizeDateFilter(options);
  if (filter !== 'all') {
    await applyDateFilter(page, filter, options.now);
  }
}

function searchBox(page) {
  return page
    .getByPlaceholder(/Search name or phone/i)
    .or(page.locator('#search:visible'))
    .first();
}

async function readExecutiveOptions(page) {
  const executives = await page.locator('#assignto option').evaluateAll((opts) =>
    opts.map((o) => ({ value: o.value, text: (o.textContent || '').replace(/\s+/g, ' ').trim() }))
  );
  return executives.filter((x) => x.value && x.text);
}

async function loadExecutives(page, config) {
  let lastError = new Error(`No executives were found in ${config.label} CRM.`);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const executives = await readExecutives(page, config);
      if (executives.length) return executives;
    } catch (err) {
      if (page.isClosed()) throw err;
      lastError = err;
    }
  }
  throw new Error(`Could not load the executive list from ${config.label} CRM. ${String(lastError.message).split('\n')[0]}`);
}

async function readExecutives(page, config) {
  await openLeadBank(page, config);
  const firstCheck = page.locator('input.leadCheck').first();
  if (await firstCheck.count()) {
    await firstCheck.check({ force: true }).catch(() => {});
    await sleep(400);
  }
  const massBtn = page.locator('#massAssignment');
  await massBtn.click({ force: true });
  await page.locator('#assignto').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(() => [...document.querySelectorAll('#assignto option')].some((o) => o.value), null, { timeout: 10000 }).catch(() => {});
  const executives = await readExecutiveOptions(page);
  const close = page.getByRole('button', { name: /^CLOSE$/i }).first();
  if (await close.isVisible().catch(() => false)) {
    await close.click().catch(() => {});
  } else {
    await page.keyboard.press('Escape').catch(() => {});
  }
  await sleep(400);
  return executives.filter((x) => x.value && x.text);
}

function leadRow(page, phone) {
  return page.locator('table tbody tr').filter({ hasText: phone }).first();
}

async function readLead(page, phone) {
  const row = leadRow(page, phone);
  if (!(await row.isVisible().catch(() => false))) {
    return { found: false, assignedTo: '', generatedAt: '', updatedAt: '', status: 'not-found' };
  }
  const data = await row.evaluate((tr) => {
    const table = tr.closest('table');
    const headers = table ? [...table.querySelectorAll('thead th')].map((h) => (h.innerText || '').replace(/\s+/g, ' ').trim()) : [];
    const cells = [...tr.querySelectorAll('td')].map((c) => (c.innerText || '').replace(/\s+/g, ' ').trim());
    const col = (name, fallback) => {
      const index = headers.findIndex((h) => h.toLowerCase() === name);
      return cells[index >= 0 ? index : fallback] || '';
    };
    return {
      text: cells.join(' '),
      assignedTo: col('assigned to', cells.length - 2),
      generatedAt: col('generated at', 7),
      updatedAt: col('updated at', 8),
    };
  });
  return { found: true, row, ...data };
}

async function waitForSearchResult(page, phone, timeout = 40000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const state = await page.evaluate((p) => {
      const rows = [...document.querySelectorAll('table tbody tr')].map((r) => r.innerText || '');
      if (rows.some((t) => t.includes(p))) return 'found';
      if (rows.some((t) => /no (?:leads?|data|records?|results?) (?:found|available)/i.test(t))) return 'none';
      if (/\/login/.test(location.pathname)) return 'login';
      return '';
    }, phone).catch(() => '');
    if (state === 'login') throw new Error('CRM session expired.');
    if (state) return state;
    await sleep(150);
  }
  throw new Error(`The CRM search for ${phone} timed out. Please try again.`);
}

async function searchLead(page, phone, options = {}) {
  const search = searchBox(page);
  await search.waitFor({ state: 'visible', timeout: 20000 });
  const response = page
    .waitForResponse((res) => /livewire/i.test(res.url()) && res.request().method() === 'POST', { timeout: 40000 })
    .catch(() => null);
  await search.fill(phone);
  await search.press('Enter');
  await response;
  await sleep(400);
  await waitForSearchResult(page, phone);
  const filter = normalizeDateFilter(options);
  if (filter !== 'all') {
    const window = dateFilterWindow(filter, options.now || new Date());
    const range = await page.locator('#leadsrange').inputValue().catch(() => '');
    if (range !== window.label) {
      await applyDateFilter(page, filter, options.now);
    }
  }
  return readLead(page, phone);
}

async function closeAssignModal(page) {
  const select = page.locator('#assignto');
  if (!(await select.isVisible().catch(() => false))) return;
  const close = page.getByRole('button', { name: /^CLOSE$/i }).first();
  if (await close.isVisible().catch(() => false)) await close.click().catch(() => {});
  else await page.keyboard.press('Escape').catch(() => {});
  await select.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
}

async function searchOnPage(page, phone) {
  await closeAssignModal(page);
  const search = searchBox(page);
  await search.waitFor({ state: 'visible', timeout: 8000 });
  const response = page
    .waitForResponse((res) => /livewire/i.test(res.url()) && res.request().method() === 'POST', { timeout: 20000 })
    .catch(() => null);
  await search.fill(phone);
  await search.press('Enter');
  await response;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const state = await page.evaluate((p) => {
      const box = document.querySelector('#search') || document.querySelector('input[placeholder*="Search"]');
      const typed = box ? String(box.value || '').replace(/\D/g, '') : '';
      if (typed && typed !== p && !typed.endsWith(p)) return '';
      const rows = [...document.querySelectorAll('table tbody tr')].map((r) => r.innerText || '');
      if (rows.some((t) => t.replace(/\D/g, '').includes(p))) return 'found';
      if (rows.some((t) => /no (?:leads?|data|records?|results?) (?:found|available)/i.test(t))) return 'none';
      if (/\/login/.test(location.pathname)) return 'login';
      return '';
    }, phone).catch(() => '');
    if (state === 'login') throw new Error('CRM session expired.');
    if (state) return readLead(page, phone);
    await sleep(150);
  }
  throw new Error(`The CRM search for ${phone} timed out. Please try again.`);
}

async function openLead(page, config, phone) {
  if (!page.isClosed() && page.url().includes('/admin/lead/leadbank')) {
    try {
      return await searchOnPage(page, phone);
    } catch (err) {
      if (page.isClosed()) throw err;
    }
  }
  await openCrm(page, config, `${config.baseUrl}/admin/lead/leadbank?show=20&search=${encodeURIComponent(phone)}`);
  await waitForSearchResult(page, phone);
  return readLead(page, phone);
}

function sameName(a, b) {
  const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return norm(a) === norm(b);
}

function isAssignedTo(lead, executive) {
  return !!lead.found && sameName(lead.assignedTo, executive.text);
}

function livewirePost(res, needle) {
  const req = res.request();
  return /livewire/i.test(res.url()) && req.method() === 'POST' && (req.postData() || '').includes(needle);
}

async function openAssignModal(page, hit) {
  const assignBtn = hit.row.getByRole('button', { name: /^Assign$/i }).first();
  if (await assignBtn.isVisible().catch(() => false)) {
    await assignBtn.click();
  } else {
    const checkbox = hit.row.locator('input.leadCheck, input[name="leads"]').first();
    await checkbox.check({ force: true });
    await page.locator('#massAssignment').click({ force: true });
  }
  const select = page.locator('#assignto');
  await select.waitFor({ state: 'visible', timeout: 20000 });
  return select;
}

// The per-lead dialog can list executives that the bulk dialog does not.
async function leadExecutives(page, hit) {
  await openAssignModal(page, hit);
  await page.waitForFunction(() => [...document.querySelectorAll('#assignto option')].some((o) => o.value), null, { timeout: 10000 }).catch(() => {});
  return readExecutiveOptions(page);
}

async function saveAssignment(page, hit, executive) {
  const select = page.locator('#assignto');
  if (!(await select.isVisible().catch(() => false))) await openAssignModal(page, hit);
  await select.selectOption(executive.value);
  const saved = page.waitForResponse((res) => livewirePost(res, 'submit_exec'), { timeout: 40000 }).catch(() => null);
  const refreshed = page
    .waitForResponse((res) => /leads-list/i.test(res.url()) && res.request().method() === 'POST', { timeout: 45000 })
    .catch(() => null);
  await page.getByRole('button', { name: /SAVE CHANGES/i }).click();
  const res = await saved;
  if (!res) throw new Error('CRM did not respond after saving the assignment.');
  if (!res.ok()) throw new Error(`CRM could not save the assignment (HTTP ${res.status()}).`);
  await select.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await Promise.race([refreshed, sleep(2500)]);
}

async function verifyAssignment(page, config, phone, executive) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const lead = await readLead(page, phone).catch(() => ({ found: false }));
    if (isAssignedTo(lead, executive)) return lead;
    await sleep(200);
  }
  // The table can still show the previous owner. Reload this lead before deciding.
  await openCrm(page, config, `${config.baseUrl}/admin/lead/leadbank?show=20&search=${encodeURIComponent(phone)}`);
  await waitForSearchResult(page, phone);
  return readLead(page, phone);
}

async function assignLead(page, config, phone, executive, hit) {
  if (!hit.found) {
    return { ok: false, skipped: true, phone, executive: executive.text, error: leadNotFoundError(config) };
  }
  await saveAssignment(page, hit, executive);
  const verify = await verifyAssignment(page, config, phone, executive);
  const assigned = isAssignedTo(verify, executive);
  return {
    ok: assigned,
    phone,
    executive: executive.text,
    previous: hit.assignedTo,
    assignedTo: verify.assignedTo || '',
    error: assigned ? '' : `CRM still shows ${verify.assignedTo || 'no owner'} instead of ${executive.text}.`,
  };
}

async function assignOne(page, config, phone, executive) {
  const hit = await openLead(page, config, phone);
  return assignLead(page, config, phone, executive, hit);
}

function matchError(match, row) {
  if (match.status === 'ambiguous') {
    return `Multiple CRM executives match "${row.executive}": ${(match.candidates || []).map((c) => c.text).join(', ')}. Use the full name.`;
  }
  if (!row.executive) return 'No executive name was provided for this lead.';
  if (match.leftEmployee) return `"${row.executive}" is listed as a left employee in CRM (${match.leftEmployee}).`;
  const similar = (match.suggestions || []).length ? ` Similar names: ${match.suggestions.join(', ')}.` : '';
  return `No CRM executive matches "${row.executive}".${similar}`;
}

const crmOps = { openLead, leadExecutives, assignLead };

// Process every row independently: a missing lead or executive only skips that row.
async function processRows(parsedRows, executives, { page, config, assign, onProgress, onRow, recover, refreshExecutives, ops = crmOps }) {
  const rows = [];
  const results = [];
  let known = [...executives];
  let stale = typeof refreshExecutives === 'function';
  const checked = new Set();
  let stopped = '';

  const findLead = async (phone) => {
    try {
      return await ops.openLead(page, config, phone);
    } catch (err) {
      if (recover) page = await recover(page);
      return ops.openLead(page, config, phone);
    }
  };

  for (const row of parsedRows) {
    let match = { status: 'missing', match: null, candidates: [] };
    let lead = { found: false, assignedTo: '' };
    let result = null;
    try {
      match = matchRow(row, known);
      if (stopped) throw new Error(stopped);
      if (row.validPhone) lead = await findLead(row.phone);

      // The saved list is only a starting point; confirm it against CRM before assigning.
      if (stale && row.validPhone && match.status !== 'matched') {
        const fresh = await refreshExecutives(page, lead);
        if (fresh && fresh.length) {
          if (lead.found && fresh.moved) lead = await findLead(row.phone);
          known = [...fresh];
          stale = false;
          match = matchRow(row, known);
        }
      }

      const key = String(row.executive || '').toLowerCase();
      if (lead.found && match.status === 'unmatched' && !checked.has(key)) {
        checked.add(key);
        const extra = await ops.leadExecutives(page, lead).catch(() => []);
        if (!assign) await closeAssignModal(page).catch(() => {});
        const ids = new Set(known.map((e) => String(e.value)));
        known.push(...extra.filter((e) => !ids.has(String(e.value))));
        match = matchRow(row, known);
      }

      if (assign) {
        if (!row.validPhone) {
          result = { ok: false, skipped: true, phone: row.phone, executive: row.executive, error: 'Invalid phone number. Enter a valid 10-digit number.' };
        } else if (match.status !== 'matched') {
          result = { ok: false, skipped: true, phone: row.phone, executive: row.executive, error: matchError(match, row) };
        } else {
          try {
            result = await ops.assignLead(page, config, row.phone, match.match, lead);
          } catch (err) {
            if (recover) page = await recover(page);
            const again = await ops.openLead(page, config, row.phone);
            result = isAssignedTo(again, match.match)
              ? { ok: true, phone: row.phone, executive: match.match.text, previous: lead.assignedTo, assignedTo: again.assignedTo, error: '' }
              : await ops.assignLead(page, config, row.phone, match.match, again);
          }
        }
      }
    } catch (err) {
      let error = String((err && err.message) || err).split('\n')[0];
      if (!stopped && recover) {
        try {
          page = await recover(page);
        } catch (fatal) {
          stopped = `Not processed. Could not reconnect to CRM: ${String(fatal.message || fatal).split('\n')[0]}`;
          error = stopped;
        }
      }
      if (assign) result = { ok: false, phone: row.phone, executive: match.match ? match.match.text : row.executive, error };
      lead = { ...lead, error };
    }
    if (result) {
      results.push(result);
      if (typeof onProgress === 'function') {
        try { onProgress(result); } catch (err) { console.error(err.message); }
      }
    }
    const out = {
      ...row,
      executive: row.executive || (match.match ? match.match.text : ''),
      matchStatus: !row.validPhone ? 'invalid-phone' : match.status,
      matchError: row.validPhone && match.status !== 'matched' ? matchError(match, row) : '',
      matchedExecutive: match.match ? match.match.text : '',
      matchedValue: match.match ? match.match.value : '',
      candidates: (match.candidates || []).map((c) => c.text),
      leadFound: !!lead.found,
      currentAssignedTo: lead.assignedTo || '',
      generatedAt: lead.generatedAt || '',
      updatedAt: lead.updatedAt || '',
      leadError: lead.error || (row.validPhone && !lead.found ? leadNotFoundError(config) : ''),
    };
    rows.push(out);
    if (typeof onRow === 'function') {
      try { onRow(out, result); } catch (err) { console.error(err.message); }
    }
  }
  return { rows, results, executives: known };
}

let shared = null;

async function closeShared() {
  const held = shared;
  shared = null;
  if (!held) return;
  if (held.page && !held.page.isClosed() && held.page.url().startsWith(`${held.baseUrl}/admin`)) {
    const state = await held.page.context().storageState().catch(() => null);
    if (state) session.saveSession(held.config, state);
  }
  if (held.browser) await held.browser.close().catch(() => {});
}

async function openShared(config) {
  if (shared && shared.target === config.target && shared.browser.isConnected() && !shared.page.isClosed()) {
    return shared.page;
  }
  await closeShared();
  const storageState = await ensureSession(config);
  const browser = await chromium.launch({
    channel: config.channel,
    headless: !config.headed,
    args: config.headed ? ['--start-maximized'] : [],
  });
  const context = await browser.newContext({ storageState, viewport: config.headed ? null : { width: 1440, height: 960 } });
  sessionContexts.add(context);
  await context.route('**/*', (route) => {
    const type = route.request().resourceType();
    if (type === 'image' || type === 'font' || type === 'media') return route.abort();
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  shared = { target: config.target, baseUrl: config.baseUrl, config, browser, page };
  return page;
}

async function runPaste(text, target, { assign = false, onProgress, onRow, includeSenders, keepOpen = false } = {}) {
  const parsed = parseWhatsAppPaste(text, { includeSenders });
  const config = crmConfig(target);
  let browser = null;
  let current = null;
  const close = async () => {
    if (keepOpen) {
      if (current && !current.isClosed() && current.url().startsWith(`${config.baseUrl}/admin`)) {
        const state = await current.context().storageState().catch(() => null);
        if (state) session.saveSession(config, state);
      }
      return;
    }
    current = null;
    browser = null;
    await closeShared();
  };
  const start = async () => {
    if (keepOpen) {
      current = await openShared(config);
      browser = shared.browser;
      return current;
    }
    await closeShared();
    const storageState = await ensureSession(config);
    browser = await chromium.launch({
      channel: config.channel,
      headless: !config.headed,
      args: config.headed ? ['--start-maximized'] : [],
    });
    const context = await browser.newContext({ storageState, viewport: config.headed ? null : { width: 1440, height: 960 } });
    sessionContexts.add(context);
    await context.route('**/*', (route) => {
      const type = route.request().resourceType();
      if (type === 'image' || type === 'font' || type === 'media') return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    current = page;
    shared = { target: config.target, baseUrl: config.baseUrl, config, browser, page };
    return page;
  };
  const refreshExecutives = async (page, lead) => {
    let fresh = lead.found ? await leadExecutives(page, lead).catch(() => []) : [];
    if (fresh.length && !assign) await closeAssignModal(page).catch(() => {});
    if (!fresh.length) fresh = Object.assign(await loadExecutives(page, config), { moved: true });
    session.cacheExecutives(config, fresh);
    return fresh;
  };
  let recoveries = 0;
  const recover = async (page) => {
    if (browser && browser.isConnected() && !page.isClosed()) return page;
    if (recoveries >= 2) throw new Error('The CRM browser was closed.');
    recoveries += 1;
    await closeShared();
    current = null;
    browser = null;
    return start();
  };

  try {
    const page = await start();
    const cached = session.readCachedExecutives(config);
    const executives = cached || await loadExecutives(page, config);
    if (!cached) session.cacheExecutives(config, executives);
    const done = await processRows(parsed.rows, executives, {
      page, config, assign, onProgress, onRow, recover, refreshExecutives: cached ? refreshExecutives : null,
    });
    const { results } = done;
    const data = {
      ok: true,
      target: config.target,
      label: config.label,
      crm: config.baseUrl,
      executives: done.executives.map((e) => e.text),
      parsed,
      rows: done.rows,
    };
    if (!assign) return data;
    return {
      ...data,
      dryRun: false,
      results,
      assigned: results.filter((r) => r.ok).length,
      skipped: results.filter((r) => !r.ok && r.skipped).length,
      failed: results.filter((r) => !r.ok).length,
    };
  } finally {
    await close();
  }
}

async function previewPaste(text, target = 'stage', options = {}) {
  return runPaste(text, target, { onRow: options.onRow, includeSenders: options.includeSenders, keepOpen: options.keepOpen });
}

async function assignPaste(text, options = {}) {
  const { includeSenders } = options;
  if (options.dryRun === true) {
    return { ...(await runPaste(text, options.target, { includeSenders, keepOpen: options.keepOpen })), dryRun: true, results: [] };
  }
  return runPaste(text, options.target, { assign: true, onProgress: options.onProgress, onRow: options.onRow, includeSenders, keepOpen: options.keepOpen });
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const fileFlag = args.indexOf('--file');
  let text = '';
  if (fileFlag >= 0) {
    text = fs.readFileSync(args[fileFlag + 1], 'utf8');
  } else if (!process.stdin.isTTY) {
    text = fs.readFileSync(0, 'utf8');
  } else {
    throw new Error('Paste text via --file path or stdin');
  }
  const out = dryRun ? await previewPaste(text) : await assignPaste(text, { dryRun: false });
  console.log(JSON.stringify(out, null, 2));
}

process.on('exit', () => { if (shared && shared.browser) shared.browser.close().catch(() => {}); });

if (require.main === module) {
  main().catch((err) => {
    console.error(err.stack || err.message);
    process.exit(1);
  });
}

module.exports = {
  crmConfig,
  normalizeTarget,
  previewPaste,
  assignPaste,
  assignOne,
  processRows,
  loadExecutives,
  login,
  ensureSession,
  keepSessionsAlive,
  closeShared,
  applyLast7DaysFilter,
  applyDateFilter,
  searchLead,
};
