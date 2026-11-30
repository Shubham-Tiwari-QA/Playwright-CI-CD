#!/usr/bin/env node
/**
 * Full run: Fresh + Repeat (Last Call Before = today-7) → email.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadConfig } = require('./config');
const { ensureDir, istDateKey, createLogger } = require('./logger');
const { sendLeadReport } = require('./email');
const { markSent } = require('./dedupe');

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
  await page.waitForLoadState('networkidle', { timeout: 90000 }).catch(() => {});
  await sleep(2500);
}

async function login(page, config, logger, dir) {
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
  await shot(page, dir, '01-login');
  if (await page.locator('input[type="password"]').isVisible().catch(() => false)) {
    throw new Error('Login failed');
  }
  logger.info('Login OK');
}

async function readCount(page, type) {
  return page.evaluate((type) => {
    const re =
      type === 'fresh'
        ? /Total Lead Count\s*\((fresh)\)\s*:\s*([\d,]+)/i
        : /Total Lead Count\s*\((repeat|repeated)\)\s*:\s*([\d,]+)/i;
    const nodes = Array.from(document.querySelectorAll('div.inline-block, div'));
    for (const el of nodes) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.match(new RegExp(`^${re.source}$`, 'i'))) {
        const m = text.match(re);
        return { raw: text, count: Number(m[2].replace(/,/g, '')) };
      }
    }
    for (const el of nodes) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const m = text.match(re);
      if (m && text.length < 80) return { raw: text, count: Number(m[2].replace(/,/g, '')) };
    }
    return { raw: '', count: null };
  }, type);
}

async function applyDatePicker(page, inputSelector, setFn, logger, label) {
  const input = page.locator(inputSelector);
  await input.click();
  await sleep(800);
  await page.locator('.daterangepicker').first().waitFor({ state: 'visible', timeout: 15000 });
  await setFn();
  await sleep(800);

  const applyBtn = page.locator('.daterangepicker .applyBtn').last();
  let applied = false;
  if (await applyBtn.count()) {
    await applyBtn.evaluate((b) => {
      b.disabled = false;
      b.removeAttribute('disabled');
    });
    try {
      await applyBtn.click({ timeout: 4000 });
      applied = true;
    } catch {
      try {
        await applyBtn.click({ force: true, timeout: 4000 });
        applied = true;
      } catch {
        applied = false;
      }
    }
  }
  if (!applied) {
    logger.warn(`${label}: Apply UI failed — using clickApply/livewire`);
    await page.evaluate((sel) => {
      const $ = window.jQuery || window.$;
      const input = $(sel);
      const picker = input.data('daterangepicker');
      if (picker && typeof picker.clickApply === 'function') picker.clickApply();
    }, inputSelector);
  }
  await page.locator('.daterangepicker:visible').waitFor({ state: 'hidden', timeout: 20000 }).catch(() => {});
  await waitLivewire(page);
}

async function fetchFresh(page, logger, dir) {
  logger.info('Fresh Lead');
  await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=fresh', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await waitLivewire(page);
  await page.locator('#leadsrange').waitFor({ state: 'visible', timeout: 30000 });

  let rangeMeta = null;
  await applyDatePicker(
    page,
    '#leadsrange',
    async () => {
      rangeMeta = await page.evaluate(() => {
        const $ = window.jQuery || window.$;
        const picker = $('#leadsrange').data('daterangepicker');
        const start = picker.minDate
          ? picker.minDate.clone().startOf('day')
          : window.moment().subtract(15, 'days').startOf('day');
        const end = picker.maxDate ? picker.maxDate.clone() : window.moment();
        picker.setStartDate(start);
        picker.setEndDate(end);
        picker.updateView();
        picker.updateCalendars();
        return {
          start: start.format('MMM D, YYYY HH:mm'),
          end: end.format('MMM D, YYYY HH:mm'),
          startKey: start.format('YYYY-MM-DD'),
          endKey: end.format('YYYY-MM-DD'),
        };
      });
    },
    logger,
    'Fresh'
  );

  // Force livewire if range empty
  const rangeValue = await page.locator('#leadsrange').inputValue().catch(() => '');
  if (!rangeValue && rangeMeta) {
    await page.evaluate((meta) => {
      const $ = window.jQuery || window.$;
      $('#leadsrange').val(`${meta.start} - ${meta.end}`);
      if (window.livewire) window.livewire.emit('distFilterDateRange', meta.start, meta.end);
    }, rangeMeta);
    await waitLivewire(page);
  }

  await shot(page, dir, '02-fresh');
  const count = await readCount(page, 'fresh');
  logger.info('Fresh count', count);
  return { ...count, range: rangeMeta };
}

async function fetchRepeat(page, logger, dir) {
  const today = istDateKey();
  const sevenAgo = addDaysToKey(today, -7);
  const dateLabel = formatDMonYYYY(sevenAgo);
  logger.info('Repeat Lead Last Call Before', { today, sevenAgo, dateLabel });

  await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=repeat', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await waitLivewire(page);
  await page.locator('#distLastCallBefore').waitFor({ state: 'visible', timeout: 30000 });

  // Clear Assign Before (was causing false 0)
  if (await page.locator('#distAssignBefore').isVisible().catch(() => false)) {
    const v = await page.locator('#distAssignBefore').inputValue().catch(() => '');
    if (v) {
      logger.info('Clearing Assign Before', { v });
      await page.locator('#distAssignBefore').click();
      await sleep(500);
      const clearBtn = page.locator('.daterangepicker:visible .cancelBtn, .daterangepicker:visible button:has-text("Clear")').last();
      if (await clearBtn.isVisible().catch(() => false)) {
        await clearBtn.click();
      } else {
        await page.evaluate(() => {
          const $ = window.jQuery || window.$;
          $('#distAssignBefore').val('');
          if (window.livewire) window.livewire.emit('distAssignBefore', '');
          const p = $('#distAssignBefore').data('daterangepicker');
          if (p && p.hide) p.hide();
        });
        await page.keyboard.press('Escape').catch(() => {});
      }
      await waitLivewire(page);
    }
  }

  await applyDatePicker(
    page,
    '#distLastCallBefore',
    async () => {
      await page.evaluate((dateLabel) => {
        const $ = window.jQuery || window.$;
        const picker = $('#distLastCallBefore').data('daterangepicker');
        const day = window.moment(dateLabel, 'D MMM YYYY');
        picker.setStartDate(day);
        picker.setEndDate(day);
        picker.updateView();
        picker.updateCalendars();
      }, dateLabel);
    },
    logger,
    'Repeat'
  );

  let value = await page.locator('#distLastCallBefore').inputValue();
  if (value !== dateLabel) {
    await page.evaluate((dateLabel) => {
      const el = document.querySelector('#distLastCallBefore');
      if (el) el.value = dateLabel;
      if (window.livewire) window.livewire.emit('distLastCall', dateLabel);
    }, dateLabel);
    await waitLivewire(page);
  }

  await shot(page, dir, '03-repeat');
  const count = await readCount(page, 'repeat');
  logger.info('Repeat count', count);
  return { ...count, lastCallBefore: dateLabel, appliedValue: await page.locator('#distLastCallBefore').inputValue() };
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `mail-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  ensureDir(config.logDir);
  ensureDir(config.stateDir);
  const logger = createLogger(config.logDir);

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 180,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  try {
    await login(page, config, logger, artifactDir);
    const fresh = await fetchFresh(page, logger, artifactDir);
    const repeat = await fetchRepeat(page, logger, artifactDir);

    if (fresh.count == null || repeat.count == null) {
      throw new Error(`Missing counts fresh=${fresh.count} repeat=${repeat.count}`);
    }

    console.log('\n========== COUNTS ==========');
    console.log(`Fresh Leads (All Time): ${fresh.count}`);
    console.log(`Repeat Leads (Last 7 Days): ${repeat.count}`);
    console.log(`Repeat Last Call Before: ${repeat.lastCallBefore}`);
    console.log('============================\n');

    const mail = await sendLeadReport(
      config,
      { freshCount: fresh.count, repeatCount: repeat.count },
      logger
    );

    markSent(config.stateDir, {
      freshCount: fresh.count,
      repeatCount: repeat.count,
      subject: mail.subject,
      messageId: mail.messageId,
      evidenceDir: artifactDir,
    });

    fs.writeFileSync(
      path.join(artifactDir, 'summary.json'),
      JSON.stringify({ fresh, repeat, mail: { subject: mail.subject, messageId: mail.messageId, to: config.email.to } }, null, 2)
    );

    console.log('EMAIL_SENT_OK');
    console.log(`To: ${config.email.to}`);
    console.log(`Subject: ${mail.subject}`);
    console.log(`MessageId: ${mail.messageId}`);

    await sleep(5000);
  } catch (error) {
    logger.error('FAILED', { message: error.message });
    await shot(page, artifactDir, 'error').catch(() => {});
    console.error('FLOW_FAILED:', error.message);
    process.exitCode = 1;
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main();
