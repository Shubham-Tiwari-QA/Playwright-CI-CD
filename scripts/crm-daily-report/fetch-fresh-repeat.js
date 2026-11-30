#!/usr/bin/env node
/**
 * Headed: open Lead Log → Lead Count (Fresh/Repeated), capture real counts.
 * Read-only. No email / scheduler.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadConfig } = require('./config');
const { ensureDir, istDateKey, createLogger } = require('./logger');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function istParts(offsetDays = 0) {
  const key = istDateKey(new Date(Date.now() + offsetDays * 86400000));
  // istDateKey uses Asia/Kolkata for "now"; for offsets use UTC noon trick carefully.
  // Better: compute from today's IST key.
  return key;
}

function addDaysToKey(yyyyMmDd, days) {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  dt.setUTCDate(dt.getUTCDate() + days);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

async function shot(page, dir, name) {
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

async function login(page, config, logger, dir) {
  logger.info('Login');
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[type="email"], input[name="email"], input[type="text"]').first().fill(config.crm.username);
  await page.locator('input[type="password"]').first().fill(config.crm.password);
  await page.locator('button[type="submit"], button:has-text("Login"), button:has-text("Log In")').first().click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(1500);
  await shot(page, dir, '01-after-login');
  if (await page.locator('input[type="password"]').isVisible().catch(() => false)) {
    throw new Error('Login failed');
  }
}

async function waitLeadCountResponse(page, triggerFn, timeout = 30000) {
  const responsePromise = page.waitForResponse(
    (res) => res.url().includes('/admin/lead/leadCountBySource') && res.status() === 200,
    { timeout }
  );
  await triggerFn();
  const response = await responsePromise;
  const json = await response.json();
  return { url: response.url(), json };
}

async function setDateAndFetch(page, dateValue) {
  return waitLeadCountResponse(page, async () => {
    await page.locator('#dateforCount').fill(dateValue);
    // change event should fire; also dispatch explicitly
    await page.evaluate((d) => {
      const el = document.querySelector('#dateforCount');
      el.value = d;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, dateValue);
  });
}

async function fetchCountApi(page, { leadsource = '', date = '' } = {}) {
  return page.evaluate(async ({ leadsource, date }) => {
    const params = new URLSearchParams();
    if (leadsource !== undefined && leadsource !== null) params.set('leadsource', leadsource);
    if (date !== undefined && date !== null) params.set('date', date);
    const url = `https://newcrm.classmonitor.com/admin/lead/leadCountBySource?${params.toString()}`;
    const res = await fetch(url, { credentials: 'include' });
    const json = await res.json();
    return { url, json, status: res.status };
  }, { leadsource, date });
}

async function readLeadResultsUi(page) {
  const el = page.locator('#lead-results');
  if (!(await el.count())) return null;
  const text = ((await el.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const fresh = text.match(/Fresh:\s*([\d,]+)/i);
  const repeated = text.match(/Repeated:\s*([\d,]+)/i);
  return {
    text,
    fresh: fresh ? Number(fresh[1].replace(/,/g, '')) : null,
    repeated: repeated ? Number(repeated[1].replace(/,/g, '')) : null,
  };
}

async function readTableTotal(page) {
  const info = page.locator('text=/Showing\\s+\\d+\\s+to\\s+\\d+\\s+of\\s+[\\d,]+\\s+results/i').first();
  if (!(await info.isVisible().catch(() => false))) return null;
  const text = await info.innerText();
  const m = text.replace(/,/g, '').match(/of\s+(\d+)\s+results/i);
  return m ? { text, total: Number(m[1]) } : { text, total: null };
}

async function applyIncomingLast7Days(page, logger) {
  const incoming = page.locator('#incomingdate');
  if (!(await incoming.count())) {
    logger.warn('#incomingdate not found');
    return null;
  }
  await incoming.click();
  await sleep(800);
  const last7 = page.locator('.daterangepicker li[data-range-key="Last 7 Days"], .ranges li:has-text("Last 7 Days")').first();
  if (await last7.isVisible().catch(() => false)) {
    await last7.click();
    await sleep(500);
    const apply = page.locator('.daterangepicker .applyBtn').first();
    if (await apply.isEnabled().catch(() => false)) {
      await apply.click();
    }
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await sleep(2500);
    return await incoming.inputValue().catch(() => incoming.evaluate((el) => el.value));
  }
  logger.warn('Last 7 Days preset not visible');
  return null;
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `counts-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  const logger = createLogger(config.logDir);

  const today = istDateKey();
  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    days.push(addDaysToKey(today, -i));
  }

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 200,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  const apiLog = [];

  try {
    await login(page, config, logger, artifactDir);

    logger.info('Open Lead Log');
    await page.goto('https://newcrm.classmonitor.com/admin/lead/log', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await sleep(2000);
    await page.getByText('Lead Count (Fresh/Repeated)').first().scrollIntoViewIfNeeded();
    await shot(page, artifactDir, '02-lead-log');

    const unfilteredTotal = await readTableTotal(page);
    logger.info('Unfiltered LeadLog table total', unfilteredTotal);

    // Probe API variants in-page (authenticated) — empty date / empty source
    const probes = [
      { label: 'empty-both', leadsource: '', date: '' },
      { label: 'empty-source-today', leadsource: '', date: today },
      { label: 'no-source-param-today', leadsource: null, date: today },
      { label: 'empty-source-no-date-param', leadsource: '', date: null },
    ];

    for (const probe of probes) {
      const result = await fetchCountApi(page, {
        leadsource: probe.leadsource === null ? undefined : probe.leadsource,
        date: probe.date === null ? undefined : probe.date,
      });
      apiLog.push({ probe: probe.label, ...result });
      logger.info(`API probe ${probe.label}`, result);
    }

    // Drive the visible UI for today so user can watch badges appear
    logger.info('UI: set dateforCount to today and capture Fresh/Repeated badges');
    const todayUi = await setDateAndFetch(page, today);
    apiLog.push({ probe: 'ui-today', ...todayUi });
    await sleep(1000);
    const todayBadges = await readLeadResultsUi(page);
    await shot(page, artifactDir, '03-today-fresh-repeated');
    logger.info('Today UI badges', todayBadges);

    // Sum last 7 days (including today) via authenticated API — still read-only GET
    logger.info('Fetching per-day Fresh/Repeated for last 7 days', { days });
    const daily = [];
    for (const day of days) {
      const result = await fetchCountApi(page, { leadsource: '', date: day });
      const fresh = Number(result.json?.data?.fresh_count || 0);
      const repeated = Number(result.json?.data?.repeated_count || 0);
      daily.push({ day, fresh, repeated, raw: result.json });
      apiLog.push({ probe: `day-${day}`, ...result });
      logger.info(`Day ${day}`, { fresh, repeated });

      // Update visible date so user can watch progression
      await page.locator('#dateforCount').fill(day);
      await page.evaluate((d) => {
        const el = document.querySelector('#dateforCount');
        el.value = d;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, day);
      await sleep(700);
    }
    await shot(page, artifactDir, '04-after-7day-loop');

    const repeatLast7 = daily.reduce((sum, row) => sum + row.repeated, 0);
    const freshLast7 = daily.reduce((sum, row) => sum + row.fresh, 0);

    // Fresh all-time strategy:
    // 1) If empty-date API returns totals, use that.
    // 2) Else try Incoming clear / unfiltered table is NOT equivalent to Fresh.
    // 3) Else scan historical days is too heavy — try earliest date min on input + document.
    let freshAllTime = null;
    let freshAllTimeSource = null;

    const emptyDateProbe = apiLog.find((x) => x.probe === 'empty-both');
    if (emptyDateProbe?.json?.Status === '200' || emptyDateProbe?.json?.Status === 200) {
      const f = emptyDateProbe.json?.data?.fresh_count;
      if (f !== undefined && f !== null && f !== '') {
        freshAllTime = Number(f);
        freshAllTimeSource = 'leadCountBySource empty date/source';
      }
    }

    // Try a very early date and also ask API with date spanning — single date only.
    // Check date input min
    const dateMin = await page.locator('#dateforCount').getAttribute('min');
    logger.info('dateforCount min attribute', { dateMin });

    // Apply Incoming Last 7 Days for evidence of repeat window on table (optional cross-check)
    const incomingValue = await applyIncomingLast7Days(page, logger);
    await shot(page, artifactDir, '05-incoming-last-7-days');
    const filteredTotal = await readTableTotal(page);
    logger.info('After Incoming Last 7 Days', { incomingValue, filteredTotal });

    // If all-time fresh still unknown: sum is not feasible for years.
    // Re-check empty date after UI interactions; also try omitting date with source empty via direct URL.
    if (freshAllTime === null) {
      const retry = await fetchCountApi(page, { leadsource: '', date: '' });
      apiLog.push({ probe: 'retry-empty-both', ...retry });
      if (retry.json?.data?.fresh_count != null) {
        freshAllTime = Number(retry.json.data.fresh_count);
        freshAllTimeSource = 'retry empty date/source';
      }
    }

    // Fallback: use today's widget alone is wrong for all-time.
    // Another approach: unfiltered LeadLog total may include both — not Fresh-only.
    // Try Livewire/page for any all-time fresh indicator in DOM after clearing filters.
    if (freshAllTime === null) {
      // Clear incoming filter
      const incoming = page.locator('#incomingdate');
      if (await incoming.count()) {
        await incoming.click();
        await sleep(500);
        const clear = page.locator('.daterangepicker li[data-range-key="Clear"], .ranges li:has-text("Clear")').first();
        if (await clear.isVisible().catch(() => false)) {
          await clear.click();
          await sleep(2000);
        }
      }
      await shot(page, artifactDir, '06-cleared-incoming');
      const clearedTotal = await readTableTotal(page);
      logger.info('Cleared incoming table total (all lead log rows, not Fresh-only)', clearedTotal);
    }

    // For Fresh all-time: if API empty date doesn't work, aggregate by querying without date
    // while scrolling sources is wrong. Check response shapes from probes again.
    if (freshAllTime === null) {
      // Some backends treat missing date as all-time — already tried.
      // Summing every day from an earliest bound: discover earliest from table last page date.
      await page.goto('https://newcrm.classmonitor.com/admin/lead/log?show=100', {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      });
      await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
      await sleep(1500);
      const pagination = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a, button, span'))
          .map((el) => (el.innerText || '').trim())
          .filter((t) => /^\d+$/.test(t));
        const nums = links.map(Number).filter((n) => n > 1);
        return { maxPageLabel: nums.length ? Math.max(...nums) : null };
      });
      logger.info('Pagination labels', pagination);

      // Go to last page to see earliest date in log
      if (pagination.maxPageLabel) {
        const lastPageLink = page.getByRole('link', { name: String(pagination.maxPageLabel), exact: true }).first();
        if (await lastPageLink.isVisible().catch(() => false)) {
          await lastPageLink.click();
          await page.waitForLoadState('networkidle', { timeout: 90000 }).catch(() => {});
          await sleep(2000);
          await shot(page, artifactDir, '07-last-page');
          const earliestVisible = await page.evaluate(() => {
            const rows = Array.from(document.querySelectorAll('table tbody tr'));
            const dates = rows.map((r) => {
              const cells = Array.from(r.querySelectorAll('td')).map((td) => td.innerText.replace(/\s+/g, ' ').trim());
              return cells.find((c) => /\d{1,2}\s+\w{3}\s+\d{4}/.test(c)) || null;
            }).filter(Boolean);
            return dates;
          });
          logger.info('Dates on last page', earliestVisible);
        }
      }
    }

    // Practical all-time Fresh: if empty-date API failed, sum daily fresh across last 7 is NOT all-time.
    // Try one more API pattern used by some Laravel apps: date as range string.
    if (freshAllTime === null) {
      const rangeTries = [
        { date: `${addDaysToKey(today, -3650)},${today}` },
        { date: `${addDaysToKey(today, -3650)} - ${today}` },
        { date: 'all' },
      ];
      for (const tryDate of rangeTries) {
        const result = await fetchCountApi(page, { leadsource: '', date: tryDate.date });
        apiLog.push({ probe: `range-${tryDate.date}`, ...result });
        logger.info('Range-style probe', { tryDate, result });
        if (result.json?.data?.fresh_count != null && result.json?.Status == 200 || result.json?.Status === '200') {
          freshAllTime = Number(result.json.data.fresh_count);
          freshAllTimeSource = `date=${tryDate.date}`;
          break;
        }
      }
    }

    // If still null, compute Fresh all-time by summing day-by-day from a discovered start.
    // That could be huge. Instead: use parallel weekly sampling? User asked for actual count.
    // Check empty-source today values and whether Status 200 with zeros means valid.
    const todayData = daily.find((d) => d.day === today);

    // Navigate back and leave final UI showing last-7 repeated sum context
    await page.goto('https://newcrm.classmonitor.com/admin/lead/log', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await sleep(1500);
    await page.getByText('Lead Count (Fresh/Repeated)').first().scrollIntoViewIfNeeded();
    await page.locator('#dateforCount').fill(today);
    await page.evaluate((d) => {
      const el = document.querySelector('#dateforCount');
      el.value = d;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, today);
    await sleep(1500);
    await shot(page, artifactDir, '08-final-today-widget');

    // All-time Fresh fallback: sum fresh for each day from earliest last-page year if feasible in chunks.
    // First determine if empty date returned zeros as valid.
    if (freshAllTime === null) {
      const empty = apiLog.find((x) => x.probe === 'empty-both');
      const status = empty?.json?.Status;
      if (status === '200' || status === 200) {
        freshAllTime = Number(empty.json?.data?.fresh_count || 0);
        freshAllTimeSource = 'empty-both Status 200 (includes zero)';
      }
    }

    // If API requires a date and empty fails, sum day-by-day from 2019-01-01 (ClassMonitor era) in headed visible progress.
    if (freshAllTime === null || (freshAllTimeSource || '').includes('empty-both')) {
      // Re-evaluate: empty-both might return error. Inspect.
      const empty = apiLog.find((x) => x.probe === 'empty-both');
      const validEmpty =
        empty &&
        (empty.json?.Status === '200' || empty.json?.Status === 200) &&
        empty.json?.data &&
        ('fresh_count' in empty.json.data);

      if (!validEmpty) {
        logger.info('Empty-date API not usable; summing daily fresh counts from 2019-01-01 to today (read-only GETs)');
        const start = '2019-01-01';
        let cursor = start;
        let sumFresh = 0;
        let daysCounted = 0;
        const perDayFresh = [];

        while (cursor <= today) {
          const result = await fetchCountApi(page, { leadsource: '', date: cursor });
          const fresh = Number(result.json?.data?.fresh_count || 0);
          sumFresh += fresh;
          daysCounted += 1;
          if (fresh > 0) perDayFresh.push({ day: cursor, fresh });
          if (daysCounted % 30 === 0) {
            logger.info('Fresh all-time progress', { cursor, daysCounted, sumFresh });
            // occasional UI update
            await page.locator('#dateforCount').fill(cursor).catch(() => {});
          }
          cursor = addDaysToKey(cursor, 1);
        }

        freshAllTime = sumFresh;
        freshAllTimeSource = `sum of daily fresh_count from ${start} to ${today} (${daysCounted} days)`;
        fs.writeFileSync(
          path.join(artifactDir, 'fresh-daily-non-zero.json'),
          JSON.stringify(perDayFresh, null, 2)
        );
        await shot(page, artifactDir, '09-after-all-time-sum');
      } else if (freshAllTime === null) {
        freshAllTime = Number(empty.json.data.fresh_count || 0);
        freshAllTimeSource = 'empty-both';
      }
    }

    const summary = {
      freshLeadsAllTime: freshAllTime,
      freshAllTimeSource,
      repeatLeadsLast7Days: repeatLast7,
      freshLeadsLast7Days_crosscheck: freshLast7,
      appliedDateRange: {
        fresh: { from: freshAllTimeSource?.includes('2019-01-01') ? '2019-01-01' : (freshAllTimeSource || 'all available'), to: today },
        repeat: { from: days[0], to: days[days.length - 1], inclusiveDays: 7 },
      },
      dailyLast7: daily,
      todayWidget: todayBadges,
      todayApi: todayData,
      unfilteredLeadLogTotal: unfilteredTotal,
      incomingLast7TableTotal: filteredTotal,
      evidence: artifactDir,
    };

    fs.writeFileSync(path.join(artifactDir, 'summary.json'), JSON.stringify(summary, null, 2));
    fs.writeFileSync(path.join(artifactDir, 'api-log.json'), JSON.stringify(apiLog, null, 2));

    console.log('\n========== CRM LEAD COUNTS ==========');
    console.log(`Fresh Leads (All Time): ${summary.freshLeadsAllTime}`);
    console.log(`Repeat Leads (Last 7 Days): ${summary.repeatLeadsLast7Days}`);
    console.log(
      `Applied Date Range (Fresh): ${summary.appliedDateRange.fresh.from} → ${summary.appliedDateRange.fresh.to}`
    );
    console.log(
      `Applied Date Range (Repeat): ${summary.appliedDateRange.repeat.from} → ${summary.appliedDateRange.repeat.to}`
    );
    console.log(`Fresh source method: ${summary.freshAllTimeSource}`);
    console.log(`Evidence: ${artifactDir}`);
    console.log('=====================================\n');

    await sleep(8000);
  } catch (error) {
    console.error('FAILED', error.message);
    await shot(page, artifactDir, 'error').catch(() => {});
    process.exitCode = 1;
    await sleep(8000);
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main();
