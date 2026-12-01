#!/usr/bin/env node
/**
 * Repeat Lead only: Last Call Before = today - 7 days.
 * Leaves Assign Before unchanged (as CRM shows it).
 */
const { chromium } = require('playwright');
const { loadConfig } = require('./config');
const { istDateKey } = require('./logger');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function addDaysToKey(yyyyMmDd, days) {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function formatDMonYYYY(yyyyMmDd) {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[m - 1]} ${y}`;
}

async function waitLivewire(page) {
  await page.waitForLoadState('networkidle', { timeout: 90000 }).catch(() => {});
  await sleep(2500);
}

async function readRepeatCount(page) {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('div.inline-block, div'));
    for (const el of nodes) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const m = text.match(/^Total Lead Count\s*\((repeat|repeated)\)\s*:\s*([\d,]+)$/i);
      if (m) return { raw: text, count: Number(m[2].replace(/,/g, '')) };
    }
    for (const el of nodes) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const m = text.match(/Total Lead Count\s*\((repeat|repeated)\)\s*:\s*([\d,]+)/i);
      if (m && text.length < 80) return { raw: text, count: Number(m[2].replace(/,/g, '')) };
    }
    return { raw: '', count: null };
  });
}

async function main() {
  const config = loadConfig();
  const today = istDateKey();
  const sevenAgo = addDaysToKey(today, -7);
  const dateLabel = formatDMonYYYY(sevenAgo);

  console.log(`Today: ${today}`);
  console.log(`Last Call Before target: ${dateLabel}`);

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 180,
    args: ['--start-maximized'],
  });
  const page = await (await browser.newContext({ viewport: null, ignoreHTTPSErrors: true })).newPage();

  try {
    await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page
      .locator('input[type="email"], input[name="email"], input[type="text"]')
      .first()
      .fill(config.crm.username);
    await page.locator('input[type="password"]').first().fill(config.crm.password);
    await page
      .locator('button[type="submit"], button:has-text("Login"), button:has-text("Log In")')
      .first()
      .click();
    await waitLivewire(page);

    await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=repeat', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await waitLivewire(page);
    await page.locator('#distLastCallBefore').waitFor({ state: 'visible', timeout: 30000 });

    // Leave Assign Before as CRM shows it (do not clear/change).
    const assignVal = await page.locator('#distAssignBefore').inputValue().catch(() => '');
    console.log(`Assign Before (unchanged): ${assignVal || '(empty)'}`);

    await page.locator('#distLastCallBefore').click();
    await sleep(800);
    await page.evaluate((dateLabel) => {
      const $ = window.jQuery || window.$;
      const picker = $('#distLastCallBefore').data('daterangepicker');
      const day = window.moment(dateLabel, 'D MMM YYYY');
      picker.setStartDate(day);
      picker.setEndDate(day);
      picker.updateView();
      picker.updateCalendars();
      $('#distLastCallBefore').val(dateLabel);
      if (typeof picker.clickApply === 'function') picker.clickApply();
      else if (window.livewire) {
        window.livewire.emit('distLastCall', dateLabel);
        picker.hide();
      }
    }, dateLabel);
    await waitLivewire(page);

    await page.evaluate((dateLabel) => {
      const el = document.querySelector('#distLastCallBefore');
      if (el) el.value = dateLabel;
      if (window.livewire) window.livewire.emit('distLastCall', dateLabel);
    }, dateLabel);
    await waitLivewire(page);
    await sleep(2000);

    const applied = await page.locator('#distLastCallBefore').inputValue();
    const result = await readRepeatCount(page);

    console.log('\n========== RESULT ==========');
    console.log(`Filter: Last Call Before only`);
    console.log(`Applied: ${applied}`);
    console.log(`Repeat Leads (Last 7 Days): ${result.count}`);
    console.log(`Label: ${result.raw}`);
    console.log('============================\n');

    await sleep(8000);
  } finally {
    await browser.close().catch(() => {});
  }
}

main().catch((e) => {
  console.error('FAIL:', e.message);
  process.exit(1);
});
