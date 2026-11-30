#!/usr/bin/env node
/**
 * Headed: Login → Data Bank → Lead Distribution
 * Fresh: earliest available → today → Apply → read count
 * Repeat: Last 7 Days → Apply → read count
 * Read-only. Keeps browser open.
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

async function shot(page, dir, name) {
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

async function login(page, config, logger, dir) {
  logger.info('1) Login');
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await shot(page, dir, '01-login');
  await page
    .locator('input[type="email"], input[name="email"], input[type="text"]')
    .first()
    .fill(config.crm.username);
  await page.locator('input[type="password"]').first().fill(config.crm.password);
  await page
    .locator('button[type="submit"], button:has-text("Login"), button:has-text("Log In")')
    .first()
    .click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(2000);
  await shot(page, dir, '02-after-login');
  if (await page.locator('input[type="password"]').isVisible().catch(() => false)) {
    throw new Error('Login failed');
  }
  logger.info('Login OK', { url: page.url() });
}

async function goToLeadDistribution(page, logger, dir) {
  logger.info('2) Data Bank → Lead Distribution');
  const leads = page.getByRole('link', { name: /^Leads$/i }).first();
  if (await leads.isVisible().catch(() => false)) {
    await leads.click().catch(() => {});
    await sleep(500);
  }

  const dataBank = page.getByRole('link', { name: /Data Bank/i }).first();
  if (await dataBank.isVisible().catch(() => false)) {
    await Promise.all([
      page.waitForURL(/leadbank|lead\/bank|distribution/i, { timeout: 30000 }).catch(() => {}),
      dataBank.click(),
    ]);
  } else {
    await page.goto('https://newcrm.classmonitor.com/admin/lead/leadbank', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
  }
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(1200);
  await shot(page, dir, '03-data-bank');

  const dist = page.getByRole('link', { name: /Lead Distribution/i }).first();
  if (await dist.isVisible().catch(() => false)) {
    await Promise.all([
      page.waitForURL(/distribution/i, { timeout: 30000 }).catch(() => {}),
      dist.click(),
    ]);
  } else {
    await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=fresh', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
  }
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.locator('#assigntype').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#leadsrange').waitFor({ state: 'visible', timeout: 30000 });
  await sleep(1500);
  await shot(page, dir, '04-lead-distribution');
  logger.info('On Lead Distribution', { url: page.url() });
}

async function waitForLivewire(page, timeoutMs = 45000) {
  await page.waitForLoadState('networkidle', { timeout: timeoutMs }).catch(() => {});
  // Livewire often finishes with a short settle period
  await sleep(2000);
  await page
    .locator('[wire\\:loading], .loading, .spinner')
    .first()
    .waitFor({ state: 'hidden', timeout: 15000 })
    .catch(() => {});
  await sleep(1000);
}

async function selectLeadType(page, type, logger) {
  // type: fresh | repeat — navigate by URL for a reliable Livewire state
  const before = await readCountLabel(page);
  logger.info(`Select ${type} lead`, { before, url: page.url() });

  const targetUrl = `https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=${type}`;
  if (!page.url().includes(`assigntype=${type}`)) {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitForLivewire(page);
  }

  const select = page.locator('#assigntype');
  await select.waitFor({ state: 'visible', timeout: 30000 });
  const current = await select.inputValue().catch(() => '');
  if (current !== type) {
    await select.selectOption(type);
    await select.evaluate((el) => {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
    });
    await page.locator('h2, h1').first().click().catch(() => {});
    await waitForLivewire(page);
  }

  await page
    .locator('#leadsrange, input[name="leadsrange"], input[placeholder*="date range" i]')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
  await sleep(1000);

  // Confirm label matches requested type
  for (let i = 0; i < 15; i += 1) {
    const label = await readCountLabel(page);
    const header = (label.raw.split(':')[0] || '').toLowerCase();
    if (type === 'fresh' && header.includes('fresh')) break;
    if (type === 'repeat' && header.includes('repeat')) break;
    await sleep(400);
  }

  logger.info(`Lead type ready: ${type}`, {
    selectValue: await select.inputValue().catch(() => null),
    url: page.url(),
    label: await readCountLabel(page),
  });
}

async function readCountLabel(page) {
  return page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('div.inline-block, div, span'));
    for (const el of candidates) {
      const text = (el.childNodes && el.childNodes.length === 1
        ? el.textContent
        : el.innerText || '')
        .replace(/\s+/g, ' ')
        .trim();
      const m = text.match(/^Total Lead Count\s*\((fresh|repeat|repeated)\)\s*:\s*([\d,]+)$/i);
      if (m) {
        return { raw: text, type: m[1].toLowerCase(), count: Number(m[2].replace(/,/g, '')) };
      }
    }
    // Looser match: first Total Lead Count occurrence only (not including dropdown text)
    const all = Array.from(document.querySelectorAll('div'));
    for (const el of all) {
      if (el.children.length > 2) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const m = text.match(/Total Lead Count\s*\((fresh|repeat|repeated)\)\s*:\s*([\d,]+)/i);
      if (m && text.length < 60) {
        return { raw: text, type: m[1].toLowerCase(), count: Number(m[2].replace(/,/g, '')) };
      }
    }
    return { raw: '', type: null, count: null };
  });
}

async function openTimeFilter(page, logger) {
  logger.info('Open Time filter (#leadsrange)');
  // Livewire re-renders the filter after Fresh/Repeat switches — wait for a stable input.
  const input = page.locator('#leadsrange, input[name="leadsrange"], input[placeholder*="date range" i]').first();
  await input.waitFor({ state: 'visible', timeout: 60000 });
  await sleep(500);
  await input.click({ timeout: 15000 });
  await sleep(800);
  const pickerVisible = await page.locator('.daterangepicker').first().isVisible().catch(() => false);
  if (!pickerVisible) {
    // Retry click once after short settle (Livewire morph)
    await sleep(1500);
    await input.click({ timeout: 15000 });
    await sleep(800);
  }
  await page.locator('.daterangepicker').first().waitFor({ state: 'visible', timeout: 15000 });
}

async function getPickerBounds(page) {
  return page.evaluate(() => {
    const $ = window.jQuery || window.$;
    const p = $ && $('#leadsrange').data('daterangepicker');
    if (!p) return null;
    return {
      minKey: p.minDate ? p.minDate.format('YYYY-MM-DD') : null,
      maxKey: p.maxDate ? p.maxDate.format('YYYY-MM-DD') : null,
      minDisplay: p.minDate ? p.minDate.format('MMM D, YYYY HH:mm') : null,
      maxDisplay: p.maxDate ? p.maxDate.format('MMM D, YYYY HH:mm') : null,
    };
  });
}

async function clickApplyOnPicker(page, logger) {
  const beforeLabel = await readCountLabel(page);
  const beforeRange = await page.locator('#leadsrange').inputValue().catch(() => '');

  logger.info('Click Apply on Time filter');

  // Prefer a visible Apply button; fall back to forcing the daterangepicker apply callback
  const applyBtn = page.locator('.daterangepicker .applyBtn').last();
  const visible = await applyBtn.isVisible().catch(() => false);

  if (visible) {
    await applyBtn.evaluate((btn) => {
      btn.disabled = false;
      btn.removeAttribute('disabled');
    });
    await applyBtn.click({ force: true });
  } else {
    logger.warn('Apply button not visible — triggering daterangepicker apply via jQuery');
    const triggered = await page.evaluate(() => {
      const $ = window.jQuery || window.$;
      const input = $('#leadsrange');
      const picker = input.data('daterangepicker');
      if (!picker) return false;
      // Mimic Apply: fire the same handler the UI uses
      input.trigger({
        type: 'apply.daterangepicker',
        startDate: picker.startDate,
        endDate: picker.endDate,
      });
      // Also call clickApply if available
      if (typeof picker.clickApply === 'function') {
        picker.clickApply();
      } else if (picker.hide) {
        const start = picker.startDate.format('MMM D, YYYY HH:mm');
        const end = picker.endDate.format('MMM D, YYYY HH:mm');
        input.val(`${start} - ${end}`);
        if (window.livewire) {
          window.livewire.emit('distFilterDateRange', start, end);
        }
        picker.hide();
      }
      return true;
    });
    if (!triggered) {
      throw new Error('Could not click/trigger Apply on the Time filter');
    }
  }

  await page.locator('.daterangepicker:visible').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await waitForLivewire(page, 60000);

  for (let i = 0; i < 25; i += 1) {
    const range = await page.locator('#leadsrange').inputValue().catch(() => '');
    const label = await readCountLabel(page);
    if (range && range !== beforeRange) break;
    if (label.raw && label.raw !== beforeLabel.raw) break;
    await sleep(400);
  }
  await sleep(1500);
}

async function applyEarliestToToday(page, logger) {
  await openTimeFilter(page, logger);
  const bounds = await getPickerBounds(page);
  logger.info('Earliest available bounds from CRM picker', bounds);

  const set = await page.evaluate(() => {
    const $ = window.jQuery || window.$;
    const picker = $('#leadsrange').data('daterangepicker');
    if (!picker || !window.moment) return { ok: false, reason: 'no picker' };

    const start = picker.minDate
      ? picker.minDate.clone().startOf('day')
      : window.moment().subtract(15, 'days').startOf('day');
    const end = picker.maxDate ? picker.maxDate.clone() : window.moment();

    picker.setStartDate(start);
    picker.setEndDate(end);
    picker.updateView();
    picker.updateCalendars();

    return {
      ok: true,
      start: start.format('MMM D, YYYY HH:mm'),
      end: end.format('MMM D, YYYY HH:mm'),
      startKey: start.format('YYYY-MM-DD'),
      endKey: end.format('YYYY-MM-DD'),
    };
  });

  if (!set.ok) throw new Error(`Could not set earliest→today: ${set.reason}`);
  logger.info('Time filter set to earliest → current', set);
  await sleep(1000);
  await clickApplyOnPicker(page, logger);
  return { ...set, bounds };
}

async function applyLast7Days(page, logger) {
  await openTimeFilter(page, logger);

  // Prefer clicking a "Last 7 Days" preset if the CRM shows one
  const preset = page.locator(
    '.daterangepicker li[data-range-key="Last 7 Days"], .daterangepicker .ranges li:has-text("Last 7 Days")'
  ).first();

  let mode = 'manual';
  let set = null;

  if (await preset.isVisible().catch(() => false)) {
    logger.info('Clicking Last 7 Days preset');
    await preset.click();
    await sleep(600);
    mode = 'preset';
    set = await page.evaluate(() => {
      const $ = window.jQuery || window.$;
      const picker = $('#leadsrange').data('daterangepicker');
      if (!picker) return null;
      return {
        start: picker.startDate.format('MMM D, YYYY HH:mm'),
        end: picker.endDate.format('MMM D, YYYY HH:mm'),
        startKey: picker.startDate.format('YYYY-MM-DD'),
        endKey: picker.endDate.format('YYYY-MM-DD'),
      };
    });
  } else {
    logger.info('No Last 7 Days preset in picker — setting last 7 days manually (including today)');
    set = await page.evaluate(() => {
      const $ = window.jQuery || window.$;
      const picker = $('#leadsrange').data('daterangepicker');
      if (!picker || !window.moment) return { ok: false, reason: 'no picker' };

      let end = picker.maxDate ? picker.maxDate.clone() : window.moment();
      let start = end.clone().startOf('day').subtract(6, 'days');
      if (picker.minDate && start.isBefore(picker.minDate)) {
        start = picker.minDate.clone().startOf('day');
      }

      picker.setStartDate(start);
      picker.setEndDate(end);
      picker.updateView();
      picker.updateCalendars();

      return {
        ok: true,
        start: start.format('MMM D, YYYY HH:mm'),
        end: end.format('MMM D, YYYY HH:mm'),
        startKey: start.format('YYYY-MM-DD'),
        endKey: end.format('YYYY-MM-DD'),
      };
    });
    if (!set || set.ok === false) throw new Error(`Could not set Last 7 Days: ${set && set.reason}`);
  }

  logger.info('Time filter set to Last 7 Days', { mode, set });
  await sleep(1000);
  await clickApplyOnPicker(page, logger);
  return { mode, ...(set || {}) };
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `distribution-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  ensureDir(config.logDir);
  const logger = createLogger(config.logDir);

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 280,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  try {
    await login(page, config, logger, artifactDir);
    await goToLeadDistribution(page, logger, artifactDir);

    // ----- Fresh -----
    logger.info('3) Fresh Lead');
    await selectLeadType(page, 'fresh', logger);
    await shot(page, artifactDir, '05-fresh-selected');
    const freshRange = await applyEarliestToToday(page, logger);
    await shot(page, artifactDir, '06-fresh-after-apply');
    const freshCount = await readCountLabel(page);
    logger.info('Fresh Lead count', freshCount);

    // ----- Repeat -----
    logger.info('4) Repeat Lead');
    await selectLeadType(page, 'repeat', logger);
    await shot(page, artifactDir, '07-repeat-selected');
    const repeatRange = await applyLast7Days(page, logger);
    await shot(page, artifactDir, '08-repeat-after-apply');
    const repeatCount = await readCountLabel(page);
    logger.info('Repeat Lead count', repeatCount);

    const summary = {
      freshLeadAllAvailable: {
        count: freshCount.count,
        label: freshCount.raw,
        from: freshRange.startKey,
        to: freshRange.endKey,
        rangeValue: await page.locator('#leadsrange').inputValue().catch(() => ''),
        screenshot: path.join(artifactDir, '06-fresh-after-apply.png'),
      },
      repeatLeadLast7Days: {
        count: repeatCount.count,
        label: repeatCount.raw,
        from: repeatRange.startKey,
        to: repeatRange.endKey,
        mode: repeatRange.mode,
        screenshot: path.join(artifactDir, '08-repeat-after-apply.png'),
      },
      evidenceDir: artifactDir,
      url: page.url(),
    };

    // Re-read fresh range value was overwritten after repeat — restore from freshRange object
    summary.freshLeadAllAvailable.rangeDisplay = `${freshRange.start} - ${freshRange.end}`;
    summary.repeatLeadLast7Days.rangeDisplay = `${repeatRange.start} - ${repeatRange.end}`;
    summary.repeatLeadLast7Days.rangeValue = await page.locator('#leadsrange').inputValue();

    fs.writeFileSync(path.join(artifactDir, 'summary.json'), JSON.stringify(summary, null, 2));

    console.log('\n========== FINAL OUTPUT ==========');
    console.log(`Fresh Lead (All Available Data): ${summary.freshLeadAllAvailable.count}`);
    console.log(`Repeat Lead (Last 7 Days): ${summary.repeatLeadLast7Days.count}`);
    console.log(`Fresh range: ${summary.freshLeadAllAvailable.rangeDisplay}`);
    console.log(`Repeat range: ${summary.repeatLeadLast7Days.rangeDisplay}`);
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
