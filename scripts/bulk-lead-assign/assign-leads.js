#!/usr/bin/env node
/**
 * Assign CRM leads from parsed WhatsApp rows.
 * Stage = https://devcrm.classmonitor.com
 * Live  = https://newcrm.classmonitor.com
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../../utils/helpers');
const {
  parseWhatsAppPaste,
  matchExecutive,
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
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL(/\/admin\//, { timeout: 45000, waitUntil: 'domcontentloaded' });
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
  await page.goto(`${config.baseUrl}/admin/lead/leadbank?show=20`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(1500);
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

async function loadExecutives(page, config) {
  await openLeadBank(page, config);
  const firstCheck = page.locator('input.leadCheck').first();
  if (await firstCheck.count()) {
    await firstCheck.check({ force: true }).catch(() => {});
    await sleep(400);
  }
  const massBtn = page.locator('#massAssignment');
  await massBtn.click({ force: true });
  await page.locator('#assignto').waitFor({ state: 'visible', timeout: 15000 });
  const executives = await page.locator('#assignto option').evaluateAll((opts) =>
    opts.map((o) => ({ value: o.value, text: (o.textContent || '').trim() }))
  );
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
  const cells = await row.locator('td').allInnerTexts();
  const cell = (i) => (cells.at(i) || '').replace(/\s+/g, ' ').trim();
  return {
    found: true,
    row,
    text: cells.join(' ').replace(/\s+/g, ' ').trim(),
    assignedTo: cell(-2),
    generatedAt: cell(7),
    updatedAt: cell(8),
  };
}

async function waitForSearchResult(page, phone, timeout = 40000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const state = await page.evaluate((p) => {
      const rows = [...document.querySelectorAll('table tbody tr')].map((r) => r.innerText || '');
      if (rows.some((t) => t.includes(p))) return 'found';
      if (rows.some((t) => /no leads found/i.test(t))) return 'none';
      return '';
    }, phone).catch(() => '');
    if (state) return state;
    await sleep(300);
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

async function openLead(page, config, phone) {
  await page.goto(`${config.baseUrl}/admin/lead/leadbank?show=20&search=${encodeURIComponent(phone)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await waitForSearchResult(page, phone);
  return readLead(page, phone);
}

function isAssignedTo(lead, executive) {
  return lead.found && lead.assignedTo.toLowerCase() === executive.text.toLowerCase();
}

function livewirePost(res, needle) {
  const req = res.request();
  return /livewire/i.test(res.url()) && req.method() === 'POST' && (req.postData() || '').includes(needle);
}

async function saveAssignment(page, hit, executive) {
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
  await select.selectOption(executive.value);
  const saved = page.waitForResponse((res) => livewirePost(res, 'submit_exec'), { timeout: 40000 });
  const refreshed = page
    .waitForResponse((res) => /leads-list/i.test(res.url()) && res.request().method() === 'POST', { timeout: 45000 })
    .catch(() => null);
  await page.getByRole('button', { name: /SAVE CHANGES/i }).click();
  const res = await saved;
  if (!res.ok()) throw new Error(`CRM could not save the assignment (HTTP ${res.status()}).`);
  await select.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await Promise.race([refreshed, sleep(5000)]);
  await sleep(300);
}

async function verifyAssignment(page, config, phone, executive) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const lead = await readLead(page, phone).catch(() => ({ found: false }));
    if (isAssignedTo(lead, executive)) return lead;
    await sleep(300);
  }
  return openLead(page, config, phone);
}

async function assignLead(page, config, phone, executive, hit) {
  if (!hit.found) {
    return { ok: false, phone, executive: executive.text, error: leadNotFoundError(config) };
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
    error: assigned ? '' : 'CRM did not confirm the new lead owner.',
  };
}

async function assignOne(page, config, phone, executive) {
  const hit = await openLead(page, config, phone);
  return assignLead(page, config, phone, executive, hit);
}

async function runPaste(text, target, { assign = false, onProgress } = {}) {
  const parsed = parseWhatsAppPaste(text);
  const config = crmConfig(target);
  const browser = await chromium.launch({
    channel: config.channel,
    headless: !config.headed,
    args: config.headed ? ['--start-maximized'] : [],
  });
  try {
    const page = await browser.newPage({ viewport: config.headed ? null : { width: 1440, height: 960 } });
    await login(page, config);
    const executives = await loadExecutives(page, config);
    const rows = [];
    const results = [];
    for (const row of parsed.rows) {
      const match = matchExecutive(row.executive, executives);
      let lead = { found: false, assignedTo: '' };
      let result = null;
      try {
        if (row.validPhone) lead = await openLead(page, config, row.phone);
        if (assign) {
          if (!row.validPhone) {
            result = { ok: false, phone: row.phone, error: 'Invalid phone number. Enter a valid 10-digit number.' };
          } else if (match.status !== 'matched') {
            result = {
              ok: false,
              phone: row.phone,
              executive: row.executive,
              error: match.status === 'ambiguous'
                ? `Multiple CRM executives match: ${(match.candidates || []).map((c) => c.text).join(', ')}`
                : row.executive ? `No CRM executive matches "${row.executive}".` : 'No executive name was provided for this lead.',
            };
          } else {
            result = await assignLead(page, config, row.phone, match.match, lead);
          }
        }
      } catch (err) {
        if (page.isClosed()) throw err;
        const error = String(err.message || err).split('\n')[0];
        if (assign) result = { ok: false, phone: row.phone, executive: match.match ? match.match.text : row.executive, error };
        else lead = { ...lead, error };
      }
      if (result) {
        results.push(result);
        if (typeof onProgress === 'function') onProgress(result);
      }
      rows.push({
        ...row,
        matchStatus: !row.validPhone ? 'invalid-phone' : match.status,
        matchedExecutive: match.match ? match.match.text : '',
        matchedValue: match.match ? match.match.value : '',
        candidates: (match.candidates || []).map((c) => c.text),
        leadFound: !!lead.found,
        currentAssignedTo: lead.assignedTo || '',
        generatedAt: lead.generatedAt || '',
        updatedAt: lead.updatedAt || '',
        leadError: lead.error || (row.validPhone && !lead.found ? leadNotFoundError(config) : ''),
      });
    }
    const data = {
      ok: true,
      target: config.target,
      label: config.label,
      crm: config.baseUrl,
      executives: executives.map((e) => e.text),
      parsed,
      rows,
    };
    if (!assign) return data;
    return {
      ...data,
      dryRun: false,
      results,
      assigned: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
    };
  } finally {
    await browser.close();
  }
}

async function previewPaste(text, target = 'stage') {
  return runPaste(text, target);
}

async function assignPaste(text, options = {}) {
  if (options.dryRun === true) {
    return { ...(await runPaste(text, options.target)), dryRun: true, results: [] };
  }
  return runPaste(text, options.target, { assign: true, onProgress: options.onProgress });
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
  loadExecutives,
  login,
  applyLast7DaysFilter,
  applyDateFilter,
  searchLead,
};
