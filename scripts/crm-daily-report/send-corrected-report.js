#!/usr/bin/env node
/**
 * Fetch Fresh + Repeat counts and ALWAYS send the email on every run.
 * Assign Before is left unchanged. Repeat uses Last Call Before = today - 7.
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
  await sleep(3000);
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
      const exact = text.match(new RegExp(`^${re.source}$`, 'i'));
      if (exact) return { raw: text, count: Number(exact[2].replace(/,/g, '')) };
    }
    for (const el of nodes) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const m = text.match(re);
      if (m && text.length < 80) return { raw: text, count: Number(m[2].replace(/,/g, '')) };
    }
    return { raw: '', count: null };
  }, type);
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `corrected-mail-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  ensureDir(config.logDir);
  ensureDir(config.stateDir);
  const logger = createLogger(config.logDir);

  const today = istDateKey();
  const sevenAgo = addDaysToKey(today, -7);
  const dateLabel = formatDMonYYYY(sevenAgo);

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 220,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  try {
    await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('input[type="email"], input[name="email"], input[type="text"]').first().fill(config.crm.username);
    await page.locator('input[type="password"]').first().fill(config.crm.password);
    await page.locator('button[type="submit"], button:has-text("Login"), button:has-text("Log In")').first().click();
    await waitLivewire(page);
    await shot(page, artifactDir, '01-login');

    // ----- Fresh -----
    await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=fresh', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await waitLivewire(page);
    await page.locator('#leadsrange').waitFor({ state: 'visible', timeout: 30000 });

    await page.locator('#leadsrange').click();
    await sleep(800);
    const freshRange = await page.evaluate(() => {
      const $ = window.jQuery || window.$;
      const picker = $('#leadsrange').data('daterangepicker');
      const start = picker.minDate.clone().startOf('day');
      const end = picker.maxDate.clone();
      picker.setStartDate(start);
      picker.setEndDate(end);
      picker.updateView();
      picker.updateCalendars();
      const startFmt = start.format('MMM D, YYYY HH:mm');
      const endFmt = end.format('MMM D, YYYY HH:mm');
      $('#leadsrange').val(`${startFmt} - ${endFmt}`);
      if (typeof picker.clickApply === 'function') picker.clickApply();
      else if (window.livewire) {
        window.livewire.emit('distFilterDateRange', startFmt, endFmt);
        picker.hide();
      }
      return { startFmt, endFmt, startKey: start.format('YYYY-MM-DD'), endKey: end.format('YYYY-MM-DD') };
    });
    await waitLivewire(page);
    await sleep(2000);

    // Ensure livewire got the filter
    await page.evaluate((r) => {
      if (window.livewire) window.livewire.emit('distFilterDateRange', r.startFmt, r.endFmt);
    }, freshRange);
    await waitLivewire(page);

    await shot(page, artifactDir, '02-fresh');
    let fresh = await readCount(page, 'fresh');
    logger.info('Fresh', fresh);

    // Retry once if 0
    if (!fresh.count) {
      await page.evaluate((r) => {
        const $ = window.jQuery || window.$;
        $('#leadsrange').val(`${r.startFmt} - ${r.endFmt}`);
        if (window.livewire) window.livewire.emit('distFilterDateRange', r.startFmt, r.endFmt);
      }, freshRange);
      await waitLivewire(page);
      await sleep(2000);
      fresh = await readCount(page, 'fresh');
      logger.info('Fresh retry', fresh);
      await shot(page, artifactDir, '02b-fresh-retry');
    }

    const freshRangeDisplay =
      (await page.locator('#leadsrange').inputValue().catch(() => '')) ||
      `${freshRange.startFmt} - ${freshRange.endFmt}`;

    // ----- Repeat -----
    await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=repeat', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await waitLivewire(page);
    await page.locator('#distLastCallBefore').waitFor({ state: 'visible', timeout: 30000 });

    // Leave Assign Before as CRM shows it (do not clear/change).
    const assignVal = await page.locator('#distAssignBefore').inputValue().catch(() => '');
    logger.info('Assign Before left unchanged', { assignVal });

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
    await sleep(2000);

    // Force emit
    await page.evaluate((dateLabel) => {
      const el = document.querySelector('#distLastCallBefore');
      if (el) el.value = dateLabel;
      if (window.livewire) window.livewire.emit('distLastCall', dateLabel);
    }, dateLabel);
    await waitLivewire(page);

    await shot(page, artifactDir, '03-repeat');
    let repeat = await readCount(page, 'repeat');
    logger.info('Repeat', repeat);

    if (!repeat.count) {
      await page.evaluate((dateLabel) => {
        if (window.livewire) window.livewire.emit('distLastCall', dateLabel);
      }, dateLabel);
      await waitLivewire(page);
      await sleep(2000);
      repeat = await readCount(page, 'repeat');
      logger.info('Repeat retry', repeat);
      await shot(page, artifactDir, '03b-repeat-retry');
    }

    if (fresh.count == null || repeat.count == null) {
      throw new Error(`Bad counts fresh=${fresh.count} repeat=${repeat.count}`);
    }

    const reportPayload = {
      freshCount: fresh.count,
      repeatCount: repeat.count,
      fresh: {
        count: fresh.count,
        page: 'Data Bank → Lead Distribution',
        leadType: 'Fresh Leads',
        dateFilterName: 'Select date range (Time filter / #leadsrange)',
        dateFrom: freshRange.startFmt,
        dateTo: freshRange.endFmt,
        dateRangeDisplay: freshRangeDisplay,
        filters: [
          'Lead Type = Fresh Leads',
          'Time filter = Select date range',
          `From = ${freshRange.startFmt}`,
          `To = ${freshRange.endFmt}`,
          'Source = All (default)',
        ],
      },
      repeat: {
        count: repeat.count,
        page: 'Data Bank → Lead Distribution',
        leadType: 'Repeat Leads',
        dateFilterName: 'Last Call Before',
        lastCallBefore: dateLabel,
        assignBefore: assignVal || '(CRM default / unchanged)',
        filters: [
          'Lead Type = Repeat Leads',
          `Last Call Before = ${dateLabel} (today - 7 days)`,
          `Assign Before = ${assignVal || '(CRM default / unchanged)'}`,
          'Assign Before left unchanged by script',
        ],
      },
    };

    console.log('\n========== COUNTS ==========');
    console.log(`Fresh Leads (All Time): ${fresh.count}`);
    console.log(`Fresh Range: ${freshRange.startFmt} → ${freshRange.endFmt}`);
    console.log(`Repeat Leads (Last 7 Days): ${repeat.count}`);
    console.log(`Last Call Before: ${dateLabel}`);
    console.log(`Assign Before (unchanged): ${assignVal || '(empty)'}`);
    console.log('============================\n');
    console.log('Sending detailed email report...');

    const mail = await sendLeadReport(config, reportPayload, logger);

    // Record latest send for logs; does NOT block future runs from emailing again.
    markSent(
      config.stateDir,
      {
        ...reportPayload,
        subject: mail.subject,
        messageId: mail.messageId,
        evidenceDir: artifactDir,
        alwaysSend: true,
      },
      `${istDateKey()}-${Date.now()}`
    );

    fs.writeFileSync(
      path.join(artifactDir, 'summary.json'),
      JSON.stringify(
        { reportPayload, mail: { subject: mail.subject, messageId: mail.messageId } },
        null,
        2
      )
    );

    console.log('EMAIL_SENT_OK');
    console.log(`To: ${config.email.to}`);
    console.log(`Subject: ${mail.subject}`);
    console.log(`MessageId: ${mail.messageId}`);

    await sleep(6000);
  } catch (e) {
    logger.error('FAILED', { message: e.message, stack: e.stack });
    await shot(page, artifactDir, 'error').catch(() => {});
    console.error('FLOW_FAILED:', e.message);
    process.exitCode = 1;
    await sleep(5000);
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main();
