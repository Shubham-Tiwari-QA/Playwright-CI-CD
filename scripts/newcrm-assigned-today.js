#!/usr/bin/env node
// NewCRM Assigned Leads: login and filter Assigned At to the current local date.
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../utils/helpers');
loadEnvFile(path.join(__dirname, '..', '.env'));

const base = 'https://newcrm.classmonitor.com';
const executives = ['Dipendra Sharma', 'Iti Jaggi', 'aparna bhati', 'Team Individuals', 'Navneet Sunmoriya', 'Muhammad Azharuddin'];
const executiveHoldMs = Number(process.env.NEWCRM_EXECUTIVE_HOLD_MS || 5000);

async function getPaginationResult(page) {
  const text = await page.locator('body').innerText();
  const match = text.match(/Showing\s+(\d+)\s+to\s+(\d+)\s+of\s+([\d,]+)\s+results/i);
  const assignedAt = await page.locator('#assignedat').innerText().catch(() => '');
  if (!match) return { assignedAt, shownFrom: null, shownTo: null, total: null };
  return { assignedAt, shownFrom: Number(match[1]), shownTo: Number(match[2]), total: Number(match[3].replace(/,/g, '')) };
}

async function chooseExecutive(page, name) {
  const visibleSelect = page.locator('#executive + span.select2 .select2-selection').first();
  if (await visibleSelect.count()) {
    await visibleSelect.click();
    const search = page.locator('.select2-container--open .select2-search__field').last();
    await search.fill(name);
    const option = page.locator('.select2-results__option:visible').filter({ hasText: new RegExp(`^${name}$`, 'i') }).first();
    await option.click();
    return;
  }
  await page.locator('#executive').selectOption({ label: name });
}

async function main() {
  const email = process.env.NEWCRM_LOGIN_EMAIL || process.env.CRM2_TEST_USERNAME || process.env.CRM_USERNAME;
  const password = process.env.NEWCRM_LOGIN_PASSWORD || process.env.CRM2_TEST_PASSWORD || process.env.CRM_PASSWORD;
  const initialPassword = process.env.NEWCRM_INITIAL_PASSWORD || password;
  if (!email || !password) throw new Error('Set NEWCRM_LOGIN_EMAIL and NEWCRM_LOGIN_PASSWORD before running.');
  const showBrowser = process.env.NEWCRM_SHOW_BROWSER === '1';
  const browser = await chromium.launch({
    channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome',
    headless: !showBrowser,
    args: showBrowser ? ['--start-maximized'] : [],
  });
  try {
    const context = await browser.newContext(showBrowser ? { viewport: null } : {});
    const page = await context.newPage();
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: 'Email address' }).fill(email);
    await page.getByRole('textbox', { name: 'Password' }).fill(initialPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    if (!/\/admin\//.test(page.url()) && initialPassword !== password) {
      await page.waitForTimeout(600);
      await page.getByRole('textbox', { name: 'Password' }).fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
    }
    await page.waitForURL(/\/admin\//, { timeout: 45000 });

    await page.goto(`${base}/admin/lead/assigned?show=20`, { waitUntil: 'domcontentloaded' });
    await page.locator('#show').selectOption('5');
    await page.goto(`${base}/admin/lead/assigned?show=5`, { waitUntil: 'domcontentloaded' });

    const assignedAt = page.locator('#assignedat');
    await assignedAt.getByText(/Select date|\d{2}/).click();
    const picker = page.locator('.daterangepicker:visible, .datepicker:visible').last();
    await picker.waitFor({ state: 'visible', timeout: 10000 });
    const applied = await page.evaluate((testDate) => {
      // CRM's own clock is the source of truth for "Today".
      const value = testDate ? window.moment(testDate, 'YYYY-MM-DD') : window.moment();
      if (!window.livewire || typeof window.livewire.emit !== 'function') return false;
      const text = `${value.format('MMM D, YYYY')} - ${value.format('MMM D, YYYY')}`;
      document.querySelector('#assignedat span').textContent = text;
      window.livewire.emit('filterAssignedAt', value.format('MMM D, YYYY'), value.format('MMM D, YYYY'));
      return text;
    }, process.env.NEWCRM_TEST_DATE || '');
    if (!applied) throw new Error('NewCRM Assigned At handler is unavailable.');
    await page.waitForTimeout(800);
    await page.waitForTimeout(800);
    const selectedDate = await page.locator('#assignedat').innerText();
    if (!selectedDate.includes(applied)) throw new Error(`Assigned At did not select the current CRM date: ${selectedDate}`);

    await page.locator('#executive').waitFor({ state: 'attached', timeout: 15000 });
    const searches = [];
    for (const name of executives) {
      await chooseExecutive(page, name);
      // Keep each executive result visible for team review in the live browser.
      await page.waitForTimeout(executiveHoldMs);
      searches.push({ executive: name, ...(await getPaginationResult(page)) });
    }

    console.log(JSON.stringify({ ok: true, page: page.url(), assignedAt: applied, executives, searches }, null, 2));
    if (showBrowser) await page.waitForTimeout(600000);
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error.stack || error.message); process.exit(1); });
