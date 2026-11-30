#!/usr/bin/env node
/**
 * Headed CRM flow:
 * Login → Data Bank → Lead Distribution → Fresh Lead / Repeat Lead counts
 * Read-only. Keeps browser open for verification.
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

function formatDisplay(yyyyMmDd) {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[m - 1]} ${y}`;
}

async function shot(page, dir, name) {
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

async function clickVisibleText(page, patterns, label, logger) {
  for (const pattern of patterns) {
    const locators = [
      page.getByRole('link', { name: pattern }).first(),
      page.getByRole('button', { name: pattern }).first(),
      page.getByRole('tab', { name: pattern }).first(),
      page.getByText(pattern, { exact: false }).first(),
    ];
    for (const loc of locators) {
      if (await loc.isVisible().catch(() => false)) {
        const text = ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
        logger.info(`Clicking ${label}`, { text });
        await loc.click({ timeout: 15000 });
        await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
        await sleep(1200);
        return text || String(pattern);
      }
    }
  }
  return null;
}

async function login(page, config, logger, dir) {
  logger.info('Step 1: Open CRM and login', { url: config.crm.url });
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await shot(page, dir, '01-login-page');

  await page
    .locator('input[type="email"], input[name="email"], input[name="username"], input[type="text"]')
    .first()
    .fill(config.crm.username);
  await page.locator('input[type="password"]').first().fill(config.crm.password);
  await shot(page, dir, '02-login-filled');
  await page
    .locator('button[type="submit"], input[type="submit"], button:has-text("Login"), button:has-text("Log In")')
    .first()
    .click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(2000);
  await shot(page, dir, '03-after-login');

  if (await page.locator('input[type="password"]').isVisible().catch(() => false)) {
    throw new Error('CRM login failed — password field still visible.');
  }
  logger.info('Login successful', { url: page.url() });
}

async function discoverDateInputs(page) {
  return page.evaluate(() => {
    const isVisible = (el) => {
      const s = window.getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && el.offsetParent !== null;
    };
    return Array.from(document.querySelectorAll('input'))
      .filter(isVisible)
      .map((el, index) => ({
        index,
        type: el.type || '',
        name: el.name || '',
        id: el.id || '',
        placeholder: el.placeholder || '',
        className: String(el.className || '').slice(0, 120),
        value: el.value || '',
        min: el.getAttribute('min') || '',
        max: el.getAttribute('max') || '',
      }))
      .filter((x) =>
        /date|from|to|start|end/i.test(`${x.type} ${x.name} ${x.id} ${x.placeholder} ${x.className}`)
      );
  });
}

async function setDateValue(locator, value) {
  await locator.click({ timeout: 10000 }).catch(() => {});
  await locator.fill('');
  await locator.fill(value);
  await locator.evaluate((el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function applyDateRange(page, fromDate, toDate, logger) {
  const formats = [
    fromDate,
    formatDisplay(fromDate).replace(/ /g, '-'), // 24-Nov-2026 style variants below
  ];

  // Common display formats used by CRM date pickers
  const altFrom = [
    fromDate,
    fromDate.split('-').reverse().join('-'), // dd-mm-yyyy
    fromDate.split('-').reverse().join('/'),
    formatDisplay(fromDate),
    formatDisplay(fromDate).replace(/ /g, '-'),
  ];
  const altTo = [
    toDate,
    toDate.split('-').reverse().join('-'),
    toDate.split('-').reverse().join('/'),
    formatDisplay(toDate),
    formatDisplay(toDate).replace(/ /g, '-'),
  ];

  const fields = await discoverDateInputs(page);
  logger.info('Date inputs discovered', { fields });

  const fromLoc = page
    .locator(
      [
        'input[name*="from" i]',
        'input[id*="from" i]',
        'input[placeholder*="from" i]',
        'input[name*="start" i]',
        'input[id*="start" i]',
        'input[placeholder*="start" i]',
        'input[type="date"]',
      ].join(', ')
    )
    .first();
  const toLoc = page
    .locator(
      [
        'input[name*="to" i]',
        'input[id*="to" i]',
        'input[placeholder*="to" i]',
        'input[name*="end" i]',
        'input[id*="end" i]',
        'input[placeholder*="end" i]',
        'input[type="date"]',
      ].join(', ')
    )
    .nth(1);

  let fromSet = null;
  let toSet = null;
  let earliestUsed = fromDate;

  // Prefer native date inputs with min
  const nativeDates = page.locator('input[type="date"]');
  const nativeCount = await nativeDates.count();
  if (nativeCount >= 2) {
    const min = (await nativeDates.nth(0).getAttribute('min')) || '';
    if (min) {
      earliestUsed = min;
      logger.info('Using earliest available min date from start input', { min });
    }
    await setDateValue(nativeDates.nth(0), earliestUsed);
    await setDateValue(nativeDates.nth(1), toDate);
    fromSet = earliestUsed;
    toSet = toDate;
  } else if (nativeCount === 1) {
    // unlikely for range UI
    await setDateValue(nativeDates.first(), toDate);
    toSet = toDate;
  } else {
    // text / flatpickr / daterangepicker style
    const startCandidates = page.locator(
      'input[name*="from" i], input[id*="from" i], input[placeholder*="From" i], input[placeholder*="Start" i], input[name*="start" i], input[id*="start" i]'
    );
    const endCandidates = page.locator(
      'input[name*="to" i], input[id*="to" i], input[placeholder*="To" i], input[placeholder*="End" i], input[name*="end" i], input[id*="end" i]'
    );

    if (await startCandidates.first().isVisible().catch(() => false)) {
      const min = (await startCandidates.first().getAttribute('min')) || '';
      if (min) earliestUsed = min;
      for (const value of [earliestUsed, ...altFrom]) {
        try {
          await setDateValue(startCandidates.first(), value);
          fromSet = value;
          break;
        } catch {
          // try next format
        }
      }
    }

    if (await endCandidates.first().isVisible().catch(() => false)) {
      for (const value of altTo) {
        try {
          await setDateValue(endCandidates.first(), value);
          toSet = value;
          break;
        } catch {
          // try next format
        }
      }
    }

    // Single range input (daterangepicker)
    if (!fromSet || !toSet) {
      const range = page.locator(
        'input[name*="date" i], input[id*="date" i], input[placeholder*="date" i], input.daterange, input[id*="range" i]'
      ).first();
      if (await range.isVisible().catch(() => false)) {
        await range.click();
        await sleep(600);
        // If this is Fresh Lead earliest→today, may need custom range typing
        const displayFrom = formatDisplay(earliestUsed);
        const displayTo = formatDisplay(toDate);
        const combined = `${displayFrom} - ${displayTo}`;
        await range.fill('');
        await range.fill(combined);
        await range.press('Enter').catch(() => {});
        fromSet = earliestUsed;
        toSet = toDate;
        logger.info('Filled combined date range input', { combined });
      }
    }
  }

  // Click Apply
  const applied = await clickVisibleText(
    page,
    [/^Apply$/i, /Apply Filter/i, /^Search$/i, /^Filter$/i, /^Go$/i],
    'Apply',
    logger
  );
  if (!applied) {
    // try submit buttons near date controls
    const btn = page.locator('button:has-text("Apply"), input[value*="Apply" i], button[type="submit"]').first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.click();
      logger.info('Clicked Apply via fallback button');
    } else {
      throw new Error('Could not find Apply button after setting dates');
    }
  }

  // Wait for filtered data to load
  await page.waitForLoadState('networkidle', { timeout: 90000 }).catch(() => {});
  await sleep(2500);
  // Wait for common loading indicators to disappear
  await page
    .locator('.loading, .spinner, .MuiCircularProgress-root, [wire\\:loading], .dataTables_processing')
    .first()
    .waitFor({ state: 'hidden', timeout: 60000 })
    .catch(() => {});
  await sleep(1500);

  return { fromSet, toSet, earliestUsed, formats };
}

async function extractTotalCount(page, logger) {
  const result = await page.evaluate(() => {
    const patterns = [
      /showing\s+\d+\s*(?:to|–|-)\s*\d+\s*of\s*([\d,]+)/i,
      /(?:total|records?|leads?|entries|results?)[^\d]{0,24}([\d,]+)/i,
      /([\d,]+)\s*(?:total|records?|leads?|entries|results?)/i,
      /\bof\s+([\d,]+)\b/i,
    ];

    const nodes = Array.from(
      document.querySelectorAll(
        '.dataTables_info, .pagination-info, .p-paginator-current, .ant-pagination-total-text, .MuiTablePagination-displayedRows, .badge, .count, h1, h2, h3, .card-title, .page-title, [class*="total" i]'
      )
    );

    for (const el of nodes) {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      for (const p of patterns) {
        const m = text.match(p);
        if (m) return { count: Number(m[1].replace(/,/g, '')), from: text, selector: el.className || el.tagName };
      }
    }

    const bodyLines = (document.body.innerText || '')
      .split(/\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    for (const line of bodyLines) {
      if (!/total|showing|of\s+\d+|lead|record|result|entries/i.test(line)) continue;
      for (const p of patterns) {
        const m = line.match(p);
        if (m) return { count: Number(m[1].replace(/,/g, '')), from: line, selector: 'body-line' };
      }
    }

    return null;
  });

  if (!result) {
    throw new Error('Could not read total count after Apply');
  }
  logger.info('Extracted total count', result);
  return result;
}

async function dumpPageClues(page, logger, label) {
  const clues = await page.evaluate(() => {
    const texts = Array.from(document.querySelectorAll('a, button, [role="tab"], [role="link"], h1, h2, h3, h4, label, span, div'))
      .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim())
      .filter((t) => t && t.length < 60)
      .filter((t) => /data bank|lead distribution|fresh|repeat|apply|lead/i.test(t));
    return [...new Set(texts)].slice(0, 80);
  });
  logger.info(`Page clues: ${label}`, { url: page.url(), clues });
  return clues;
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `databank-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  ensureDir(config.logDir);
  const logger = createLogger(config.logDir);

  const today = istDateKey();
  const repeatFrom = addDaysToKey(today, -6);

  logger.info('Starting Data Bank Lead Distribution count flow', {
    artifactDir,
    today,
    repeatFrom,
  });

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 250,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  const result = {
    fresh: null,
    repeat: null,
  };

  try {
    await login(page, config, logger, artifactDir);

    // Step 2: Data Bank → Lead Distribution
    logger.info('Step 2: Navigate to Data Bank → Lead Distribution');
    await dumpPageClues(page, logger, 'after-login');

    // Expand Leads menu if needed, then Data Bank
    await clickVisibleText(page, [/^Leads$/i], 'Leads menu', logger);
    const dataBank = await clickVisibleText(page, [/^Data Bank$/i, /Data Bank/i], 'Data Bank', logger);
    if (!dataBank) {
      // Direct URL fallback known from earlier exploration
      logger.warn('Data Bank link not clicked; opening known URL');
      await page.goto('https://newcrm.classmonitor.com/admin/lead/leadbank', {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      });
      await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
      await sleep(1500);
    }
    await shot(page, artifactDir, '04-data-bank');
    await dumpPageClues(page, logger, 'data-bank');

    const leadDist = await clickVisibleText(
      page,
      [/^Lead Distribution$/i, /Lead Distribution/i, /Distribution/i],
      'Lead Distribution',
      logger
    );
    if (!leadDist) {
      // Maybe under a tab/button on Data Bank page — broader search
      const clicked = await page.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll('a, button, [role="tab"], span, div, li'));
        const hit = nodes.find((el) => {
          const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
          return /^lead distribution$/i.test(t) || /lead\s*distribution/i.test(t);
        });
        if (hit) {
          hit.click();
          return (hit.innerText || '').replace(/\s+/g, ' ').trim();
        }
        return null;
      });
      if (!clicked) {
        throw new Error('Could not find Lead Distribution after opening Data Bank');
      }
      logger.info('Clicked Lead Distribution via DOM search', { clicked });
      await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
      await sleep(1500);
    }
    await shot(page, artifactDir, '05-lead-distribution');
    await dumpPageClues(page, logger, 'lead-distribution');

    // Step 3: Fresh Lead
    logger.info('Step 3: Fresh Lead — earliest available → today');
    const freshClick = await clickVisibleText(
      page,
      [/^Fresh Lead$/i, /^Fresh Leads$/i, /Fresh Lead/i],
      'Fresh Lead',
      logger
    );
    if (!freshClick) {
      throw new Error('Could not find Fresh Lead control');
    }
    await shot(page, artifactDir, '06-fresh-lead-opened');

    // Determine earliest available date from start input min / datepicker
    let earliest = null;
    const minAttr = await page.locator('input[type="date"]').first().getAttribute('min').catch(() => null);
    if (minAttr) earliest = minAttr;

    // If no min, try reading disabled/earliest day from open calendar later; default probe via page
    if (!earliest) {
      earliest = await page.evaluate(() => {
        const el =
          document.querySelector('input[name*="from" i]') ||
          document.querySelector('input[id*="from" i]') ||
          document.querySelector('input[type="date"]');
        return (el && (el.getAttribute('min') || el.dataset.min || '')) || '';
      });
    }

    // If still unknown, use a very early bound and let the UI clamp; also try to open picker and read first enabled day
    if (!earliest) {
      const startInput = page
        .locator(
          'input[type="date"], input[name*="from" i], input[id*="from" i], input[placeholder*="from" i], input[placeholder*="start" i]'
        )
        .first();
      if (await startInput.isVisible().catch(() => false)) {
        await startInput.click();
        await sleep(800);
        // Try navigating to earliest month if prev buttons exist
        for (let i = 0; i < 24; i += 1) {
          const prev = page
            .locator(
              '.datepicker .prev, .flatpickr-prev-month, button[aria-label*="prev" i], .react-datepicker__navigation--previous, th.prev'
            )
            .first();
          if (!(await prev.isVisible().catch(() => false))) break;
          const disabled = await prev.getAttribute('class');
          if (disabled && /disabled|invisible/i.test(disabled)) break;
          await prev.click().catch(() => {});
          await sleep(150);
        }
        const firstDay = page
          .locator(
            '.datepicker-days td.day:not(.disabled):not(.old):not(.new), .flatpickr-day:not(.flatpickr-disabled), .react-datepicker__day:not(--disabled), td.available'
          )
          .first();
        if (await firstDay.isVisible().catch(() => false)) {
          const dayText = await firstDay.innerText();
          await firstDay.click();
          await sleep(400);
          const startVal = await startInput.inputValue().catch(() => '');
          earliest = startVal || null;
          logger.info('Picked earliest calendar day', { dayText, earliest });
        }
      }
    }

    if (!earliest) {
      // Fallback: use first date shown in any hint; otherwise 2019-01-01 as practical CRM start
      earliest = '2019-01-01';
      logger.warn('No earliest date discovered from UI; using 2019-01-01 as start bound');
    }

    const freshDates = await applyDateRange(page, earliest, today, logger);
    await shot(page, artifactDir, '07-fresh-after-apply');
    const freshCount = await extractTotalCount(page, logger);
    result.fresh = {
      fromDate: freshDates.earliestUsed || earliest,
      toDate: today,
      appliedFrom: freshDates.fromSet,
      appliedTo: freshDates.toSet,
      totalCount: freshCount.count,
      countSource: freshCount.from,
      screenshot: path.join(artifactDir, '07-fresh-after-apply.png'),
    };
    logger.info('Fresh Lead result', result.fresh);

    // Step 4: Repeat Lead
    logger.info('Step 4: Repeat Lead — last 7 days including today');
    const repeatClick = await clickVisibleText(
      page,
      [/^Repeat Lead$/i, /^Repeat Leads$/i, /Repeat Lead/i],
      'Repeat Lead',
      logger
    );
    if (!repeatClick) {
      throw new Error('Could not find Repeat Lead control');
    }
    await shot(page, artifactDir, '08-repeat-lead-opened');

    const repeatDates = await applyDateRange(page, repeatFrom, today, logger);
    await shot(page, artifactDir, '09-repeat-after-apply');
    const repeatCount = await extractTotalCount(page, logger);
    result.repeat = {
      fromDate: repeatFrom,
      toDate: today,
      appliedFrom: repeatDates.fromSet,
      appliedTo: repeatDates.toSet,
      totalCount: repeatCount.count,
      countSource: repeatCount.from,
      screenshot: path.join(artifactDir, '09-repeat-after-apply.png'),
    };
    logger.info('Repeat Lead result', result.repeat);

    const summary = {
      generatedAtIst: new Date().toISOString(),
      today,
      fresh: result.fresh,
      repeat: result.repeat,
      evidenceDir: artifactDir,
      finalUrl: page.url(),
    };
    fs.writeFileSync(path.join(artifactDir, 'summary.json'), JSON.stringify(summary, null, 2));

    console.log('\n========== FINAL RESULT ==========');
    console.log('| Lead Type   | From Date              | To Date    | Total Count |');
    console.log('|-------------|------------------------|------------|-------------|');
    console.log(
      `| Fresh Lead  | ${result.fresh.fromDate} | ${result.fresh.toDate} | ${result.fresh.totalCount} |`
    );
    console.log(
      `| Repeat Lead | ${result.repeat.fromDate} | ${result.repeat.toDate} | ${result.repeat.totalCount} |`
    );
    console.log('==================================');
    console.log(`Evidence: ${artifactDir}`);
    console.log('Browser will stay open for verification. Press Ctrl+C in the terminal to close.\n');

    // Keep browser open for manual verification
    await new Promise(() => {});
  } catch (error) {
    logger.error('Flow failed', { message: error.message, stack: error.stack });
    await shot(page, artifactDir, 'error').catch(() => {});
    console.error('\nFLOW_FAILED:', error.message);
    console.error('Browser staying open for 10 minutes so you can inspect.');
    await sleep(600000);
    process.exitCode = 1;
  }
}

main();
