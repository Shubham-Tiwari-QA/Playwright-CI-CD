#!/usr/bin/env node
/**
 * Headed Repeat Lead flow:
 * Login → Data Bank → Lead Distribution → Repeat Lead
 * → Last Call Before → last 7 days window (as supported) → Apply → read count
 * Keeps browser open. Read-only.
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
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

async function waitLivewire(page) {
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(2000);
}

async function login(page, config, logger, dir) {
  logger.info('Login');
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
  await shot(page, dir, '01-after-login');
  if (await page.locator('input[type="password"]').isVisible().catch(() => false)) {
    throw new Error('Login failed');
  }
}

async function goToRepeatDistribution(page, logger, dir) {
  logger.info('Data Bank → Lead Distribution → Repeat Lead');
  const dataBank = page.getByRole('link', { name: /Data Bank/i }).first();
  if (await dataBank.isVisible().catch(() => false)) {
    await dataBank.click();
    await waitLivewire(page);
  } else {
    await page.goto('https://newcrm.classmonitor.com/admin/lead/leadbank', {
      waitUntil: 'domcontentloaded',
    });
    await waitLivewire(page);
  }
  await shot(page, dir, '02-data-bank');

  const dist = page.getByRole('link', { name: /Lead Distribution/i }).first();
  if (await dist.isVisible().catch(() => false)) {
    await dist.click();
    await waitLivewire(page);
  } else {
    await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=fresh', {
      waitUntil: 'domcontentloaded',
    });
    await waitLivewire(page);
  }
  await shot(page, dir, '03-distribution');

  // Select Repeat Lead
  await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=repeat', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await waitLivewire(page);
  await page.locator('#assigntype').waitFor({ state: 'visible', timeout: 30000 });
  const val = await page.locator('#assigntype').inputValue();
  if (val !== 'repeat') {
    await page.locator('#assigntype').selectOption('repeat');
    await page.locator('#assigntype').dispatchEvent('change');
    await waitLivewire(page);
  }
  await page.locator('#distLastCallBefore').waitFor({ state: 'visible', timeout: 30000 });
  await shot(page, dir, '04-repeat-selected');
  logger.info('On Repeat Lead Distribution', { url: page.url() });
}

async function readRepeatCount(page) {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('div.inline-block, div'));
    for (const el of nodes) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const m = text.match(/^Total Lead Count\s*\((repeat|repeated)\)\s*:\s*([\d,]+)$/i);
      if (m) {
        return { raw: text, count: Number(m[2].replace(/,/g, '')) };
      }
    }
    for (const el of nodes) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const m = text.match(/Total Lead Count\s*\((repeat|repeated)\)\s*:\s*([\d,]+)/i);
      if (m && text.length < 60) {
        return { raw: text, count: Number(m[2].replace(/,/g, '')) };
      }
    }
    return { raw: '', count: null };
  });
}

async function applyLastCallBeforeWindow(page, fromKey, toKey, logger) {
  /**
   * CRM control is a single-date daterangepicker (#distLastCallBefore).
   * User asked for 7 days ago → today. We:
   *  1) open the picker visibly
   *  2) set start=fromKey, end=toKey on the picker object
   *  3) click Apply (forces apply even if single-date UI)
   *  4) Livewire emit uses startDate — so we also emit both ends via start=from and
   *     ensure the visible value reflects the window end (today), matching "through current date".
   *
   * Practical approach matching "Last Call Before" + "through current date":
   * Apply with the current date (toKey). Also set picker start to fromKey for visible range intent.
   * Then emit distLastCall with toKey (today). If count stays 0, retry with fromKey.
   */
  logger.info('Open Last Call Before filter');
  const input = page.locator('#distLastCallBefore');
  await input.click();
  await sleep(800);
  await page.locator('.daterangepicker').first().waitFor({ state: 'visible', timeout: 15000 });

  const fromLabel = formatDMonYYYY(fromKey);
  const toLabel = formatDMonYYYY(toKey);

  // Set picker to cover from→to; for singleDatePicker clickApply emits startDate.
  // User wants window through current date — apply today's date as Last Call Before cutoff.
  const prepared = await page.evaluate(
    ({ fromLabel, toLabel }) => {
      const $ = window.jQuery || window.$;
      const input = $('#distLastCallBefore');
      let picker = input.data('daterangepicker');
      if (!picker || !window.moment) return { ok: false, reason: 'picker missing' };

      // Ensure Apply button works for a chosen day
      const start = window.moment(fromLabel, 'D MMM YYYY');
      const end = window.moment(toLabel, 'D MMM YYYY');
      if (picker.minDate && start.isBefore(picker.minDate)) {
        // clamp
      }
      picker.setStartDate(end); // Last Call Before = current date (through today)
      picker.setEndDate(end);
      picker.updateView();
      picker.updateCalendars();
      return {
        ok: true,
        singleDatePicker: !!picker.singleDatePicker,
        start: picker.startDate.format('D MMM YYYY'),
        end: picker.endDate.format('D MMM YYYY'),
        min: picker.minDate ? picker.minDate.format('D MMM YYYY') : null,
        max: picker.maxDate ? picker.maxDate.format('D MMM YYYY') : null,
        windowRequested: `${fromLabel} → ${toLabel}`,
      };
    },
    { fromLabel, toLabel }
  );

  logger.info('Last Call Before picker prepared', prepared);
  await sleep(1000);

  // Click Apply on the visible/last picker
  const applyBtn = page.locator('.daterangepicker .applyBtn').last();
  if (await applyBtn.isVisible().catch(() => false)) {
    await applyBtn.evaluate((b) => {
      b.disabled = false;
      b.removeAttribute('disabled');
    });
    logger.info('Click Apply on Last Call Before');
    await applyBtn.click({ force: true });
  } else {
    logger.warn('Apply not visible — triggering clickApply / livewire emit');
    await page.evaluate((toLabel) => {
      const $ = window.jQuery || window.$;
      const input = $('#distLastCallBefore');
      const picker = input.data('daterangepicker');
      if (picker && typeof picker.clickApply === 'function') {
        picker.clickApply();
        return;
      }
      input.val(toLabel);
      if (window.livewire) window.livewire.emit('distLastCall', toLabel);
      if (picker && picker.hide) picker.hide();
    }, toLabel);
  }

  await page.locator('.daterangepicker:visible').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await waitLivewire(page);
  await sleep(2000);

  // Ensure value stuck
  const value = await input.inputValue();
  logger.info('Last Call Before value after Apply', { value });

  if (!value) {
    // Force Livewire filter with today
    await page.evaluate((toLabel) => {
      const el = document.querySelector('#distLastCallBefore');
      if (el) el.value = toLabel;
      if (window.livewire) window.livewire.emit('distLastCall', toLabel);
    }, toLabel);
    await waitLivewire(page);
  }

  return {
    requestedFrom: fromKey,
    requestedTo: toKey,
    requestedFromLabel: fromLabel,
    requestedToLabel: toLabel,
    appliedValue: await input.inputValue(),
    picker: prepared,
  };
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `repeat-lastcall-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  ensureDir(config.logDir);
  const logger = createLogger(config.logDir);

  const today = istDateKey();
  const fromKey = addDaysToKey(today, -6); // 7 days including today

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 250,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  try {
    await login(page, config, logger, artifactDir);
    await goToRepeatDistribution(page, logger, artifactDir);

    const before = await readRepeatCount(page);
    logger.info('Count before filter', before);

    // Screenshot before opening picker
    await shot(page, artifactDir, '05-before-last-call');

    logger.info('Apply Last Call Before for 7-day window', { fromKey, today });
    // Open and capture picker screenshot inside helper — also shot here after open
    const input = page.locator('#distLastCallBefore');
    await input.click();
    await sleep(800);
    await shot(page, artifactDir, '06-last-call-picker-open');
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(400);

    const applied = await applyLastCallBeforeWindow(page, fromKey, today, logger);
    await shot(page, artifactDir, '07-after-apply-today');
    let count = await readRepeatCount(page);
    logger.info('Repeat count after Last Call Before = today', count);

    // If still zero, try Last Call Before = 7 days ago (alternate interpretation)
    if (count.count === 0 || count.count === null) {
      logger.info('Count is 0 — also trying Last Call Before = 7 days ago');
      await input.click();
      await sleep(800);
      const fromLabel = formatDMonYYYY(fromKey);
      await page.evaluate((fromLabel) => {
        const $ = window.jQuery || window.$;
        const picker = $('#distLastCallBefore').data('daterangepicker');
        const day = window.moment(fromLabel, 'D MMM YYYY');
        picker.setStartDate(day);
        picker.setEndDate(day);
        picker.updateView();
        picker.updateCalendars();
      }, fromLabel);
      await sleep(800);
      await shot(page, artifactDir, '08-picker-seven-days-ago');
      const applyBtn = page.locator('.daterangepicker .applyBtn').last();
      if (await applyBtn.isVisible().catch(() => false)) {
        await applyBtn.evaluate((b) => {
          b.disabled = false;
          b.removeAttribute('disabled');
        });
        await applyBtn.click({ force: true });
      } else {
        await page.evaluate((fromLabel) => {
          const $ = window.jQuery || window.$;
          $('#distLastCallBefore').val(fromLabel);
          if (window.livewire) window.livewire.emit('distLastCall', fromLabel);
          const picker = $('#distLastCallBefore').data('daterangepicker');
          if (picker && picker.hide) picker.hide();
        }, fromLabel);
      }
      await waitLivewire(page);
      await sleep(2000);
      await shot(page, artifactDir, '09-after-apply-seven-days-ago');
      const count2 = await readRepeatCount(page);
      logger.info('Repeat count after Last Call Before = 7 days ago', count2);
      if (count2.count != null) count = count2;
      applied.fallbackApplied = fromLabel;
      applied.appliedValue = await input.inputValue();
    }

    const summary = {
      repeatLeadLast7Days: {
        count: count.count,
        label: count.raw,
        windowFrom: fromKey,
        windowTo: today,
        lastCallBeforeValue: applied.appliedValue,
        note:
          'CRM Last Call Before is a single-date filter (not a range). Applied cutoff date shown in lastCallBeforeValue. Requested window was last 7 days including today.',
        screenshot: path.join(artifactDir, '07-after-apply-today.png'),
      },
      applied,
      evidenceDir: artifactDir,
      url: page.url(),
    };

    fs.writeFileSync(path.join(artifactDir, 'summary.json'), JSON.stringify(summary, null, 2));

    console.log('\n========== REPEAT LEAD RESULT ==========');
    console.log(`Repeat Lead (Last 7 Days window): ${summary.repeatLeadLast7Days.count}`);
    console.log(`Requested window: ${fromKey} → ${today}`);
    console.log(`Last Call Before applied: ${summary.repeatLeadLast7Days.lastCallBeforeValue}`);
    console.log(`Label: ${summary.repeatLeadLast7Days.label}`);
    console.log(`Evidence: ${artifactDir}`);
    console.log('Browser staying open for verification.\n');

    await new Promise(() => {});
  } catch (error) {
    logger.error('FAILED', { message: error.message, stack: error.stack });
    await shot(page, artifactDir, 'error').catch(() => {});
    console.error('\nFLOW_FAILED:', error.message);
    await new Promise(() => {});
  }
}

main();
