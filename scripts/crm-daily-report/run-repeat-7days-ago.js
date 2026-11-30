#!/usr/bin/env node
/**
 * Headed: Repeat Lead → Last Call Before = current date minus 7 days → Apply → read count.
 * Keeps browser open.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadConfig } = require('./config');
const { ensureDir, istDateKey, createLogger } = require('./logger');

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

async function shot(page, dir, name) {
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
}

async function waitLivewire(page) {
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(2000);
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
      if (m && text.length < 60) return { raw: text, count: Number(m[2].replace(/,/g, '')) };
    }
    return { raw: '', count: null };
  });
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `repeat-7ago-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  const logger = createLogger(config.logDir);

  const today = istDateKey();
  const sevenDaysAgo = addDaysToKey(today, -7); // current date se 7 days peeche
  const dateLabel = formatDMonYYYY(sevenDaysAgo);

  logger.info('Target Last Call Before date', { today, sevenDaysAgo, dateLabel });

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 280,
    args: ['--start-maximized'],
  });
  const page = await (await browser.newContext({ viewport: null, ignoreHTTPSErrors: true })).newPage();

  try {
    await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('input[type="email"], input[name="email"], input[type="text"]').first().fill(config.crm.username);
    await page.locator('input[type="password"]').first().fill(config.crm.password);
    await page.locator('button[type="submit"], button:has-text("Login"), button:has-text("Log In")').first().click();
    await waitLivewire(page);
    await shot(page, artifactDir, '01-login');

    await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=repeat', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await waitLivewire(page);
    await page.locator('#distLastCallBefore').waitFor({ state: 'visible', timeout: 30000 });
    await shot(page, artifactDir, '02-repeat-page');

    const before = await readRepeatCount(page);
    logger.info('Count before', before);

    logger.info('Open Last Call Before and mark 7 days before today', { dateLabel });
    const input = page.locator('#distLastCallBefore');
    await input.click();
    await sleep(800);
    await page.locator('.daterangepicker').first().waitFor({ state: 'visible', timeout: 15000 });

    await page.evaluate((dateLabel) => {
      const $ = window.jQuery || window.$;
      const picker = $('#distLastCallBefore').data('daterangepicker');
      const day = window.moment(dateLabel, 'D MMM YYYY');
      picker.setStartDate(day);
      picker.setEndDate(day);
      picker.updateView();
      picker.updateCalendars();
    }, dateLabel);
    await sleep(1000);
    await shot(page, artifactDir, '03-picker-7days-ago');

    const applyBtn = page.locator('.daterangepicker .applyBtn').last();
    if (await applyBtn.isVisible().catch(() => false)) {
      await applyBtn.evaluate((b) => {
        b.disabled = false;
        b.removeAttribute('disabled');
      });
      logger.info('Click Apply');
      await applyBtn.click({ force: true });
    } else {
      logger.warn('Apply hidden — emit livewire directly');
      await page.evaluate((dateLabel) => {
        const $ = window.jQuery || window.$;
        const input = $('#distLastCallBefore');
        const picker = input.data('daterangepicker');
        if (picker && typeof picker.clickApply === 'function') {
          picker.clickApply();
          return;
        }
        input.val(dateLabel);
        if (window.livewire) window.livewire.emit('distLastCall', dateLabel);
        if (picker && picker.hide) picker.hide();
      }, dateLabel);
    }

    await page.locator('.daterangepicker:visible').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
    await waitLivewire(page);
    await sleep(2000);

    const value = await input.inputValue();
    if (!value) {
      await page.evaluate((dateLabel) => {
        const el = document.querySelector('#distLastCallBefore');
        if (el) el.value = dateLabel;
        if (window.livewire) window.livewire.emit('distLastCall', dateLabel);
      }, dateLabel);
      await waitLivewire(page);
    }

    await shot(page, artifactDir, '04-after-apply');
    const count = await readRepeatCount(page);
    const finalValue = await input.inputValue();

    const summary = {
      today,
      lastCallBefore: sevenDaysAgo,
      lastCallBeforeLabel: dateLabel,
      appliedValue: finalValue,
      count: count.count,
      label: count.raw,
      evidenceDir: artifactDir,
    };
    fs.writeFileSync(path.join(artifactDir, 'summary.json'), JSON.stringify(summary, null, 2));

    console.log('\n========== RESULT ==========');
    console.log(`Today: ${today}`);
    console.log(`Last Call Before (7 days peeche): ${finalValue || dateLabel}`);
    console.log(`Repeat Lead Count: ${count.count}`);
    console.log(`Label: ${count.raw}`);
    console.log(`Evidence: ${artifactDir}`);
    console.log('Browser open for verification.\n');

    await new Promise(() => {});
  } catch (e) {
    logger.error('FAILED', { message: e.message, stack: e.stack });
    await shot(page, artifactDir, 'error').catch(() => {});
    console.error('FLOW_FAILED:', e.message);
    await new Promise(() => {});
  }
}

main();
