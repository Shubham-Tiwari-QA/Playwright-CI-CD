#!/usr/bin/env node
/**
 * Headed CRM exploration: login, locate Fresh/Repeat leads, capture real counts.
 * Read-only — does not modify CRM records. Does not send email.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadConfig } = require('./config');
const { ensureDir, istDateKey, createLogger } = require('./logger');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function istToday() {
  const key = istDateKey(); // YYYY-MM-DD
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d, key, date: new Date(Date.UTC(y, m - 1, d, 12)) };
}

function addDays(date, days) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function fmt(date, style = 'ymd') {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  if (style === 'dmy') return `${d}-${m}-${y}`;
  if (style === 'dmySlash') return `${d}/${m}/${y}`;
  if (style === 'mdy') return `${m}/${d}/${y}`;
  return `${y}-${m}-${d}`;
}

async function shot(page, dir, name) {
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

async function dumpNav(page, logger) {
  const items = await page.evaluate(() => {
    const nodes = Array.from(
      document.querySelectorAll('a, button, [role="link"], [role="menuitem"], [role="tab"], .nav-link, li')
    );
    return nodes
      .map((el) => {
        const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        const href = el.getAttribute('href') || '';
        if (!text || text.length > 100) return null;
        return { text, href, tag: el.tagName.toLowerCase() };
      })
      .filter(Boolean)
      .filter((x) => /lead|fresh|repeat|enquiry|inquiry|customer|dashboard|report/i.test(x.text + x.href))
      .slice(0, 80);
  });
  logger.info('Interesting navigation candidates', { count: items.length, items });
  return items;
}

async function login(page, config, logger, artifactDir) {
  logger.info('Navigating to CRM login', { url: config.crm.url });
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await shot(page, artifactDir, '01-login-page');

  // Prefer explicit fields on this CRM login
  const user = page.locator(
    'input[name="email"], input[type="email"], input[name="username"], input[placeholder*="Email" i], input[placeholder*="User" i]'
  ).first();
  const pass = page.locator('input[type="password"]').first();

  await user.waitFor({ state: 'visible', timeout: 20000 });
  await user.fill(config.crm.username);
  await pass.fill(config.crm.password);
  await shot(page, artifactDir, '02-login-filled');

  const loginBtn = page.locator(
    'button[type="submit"], input[type="submit"], button:has-text("Login"), button:has-text("Log In"), button:has-text("Sign In")'
  ).first();
  await loginBtn.click();

  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(2000);
  await shot(page, artifactDir, '03-after-login');

  const stillLogin = await page.locator('input[type="password"]').isVisible().catch(() => false);
  if (stillLogin) {
    const body = (await page.locator('body').innerText()).slice(0, 800);
    throw new Error(`Login failed — still on login form. Snippet: ${body}`);
  }
  logger.info('Login OK', { url: page.url() });
}

async function clickMatching(page, patterns, logger, label) {
  const handle = await page.evaluateHandle((patternSources) => {
    const patterns = patternSources.map((s) => new RegExp(s, 'i'));
    const nodes = Array.from(
      document.querySelectorAll('a, button, [role="tab"], [role="menuitem"], [role="link"], span, div, li')
    );
    const scored = [];
    for (const el of nodes) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length > 60) continue;
      for (let i = 0; i < patterns.length; i++) {
        if (patterns[i].test(text)) {
          scored.push({ el, text, i, len: text.length });
          break;
        }
      }
    }
    scored.sort((a, b) => a.i - b.i || a.len - b.len);
    return scored[0] ? scored[0].el : null;
  }, patterns.map((p) => p.source));

  const el = handle.asElement();
  if (!el) {
    await handle.dispose();
    return null;
  }
  const text = await el.innerText();
  logger.info(`Clicking ${label}`, { text: text.replace(/\s+/g, ' ').trim() });
  await el.click({ timeout: 15000 });
  await handle.dispose();
  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
  await sleep(1500);
  return text.replace(/\s+/g, ' ').trim();
}

async function tryOpenSidebarMenus(page, logger) {
  // Expand common sidebar groups that may hide Fresh/Repeat
  const labels = ['Leads', 'Lead', 'Sales', 'CRM', 'Enquiries', 'Enquiry', 'Customers'];
  for (const label of labels) {
    const clicked = await clickMatching(page, [new RegExp(`^${label}$`)], logger, `menu:${label}`);
    if (clicked) {
      await sleep(800);
    }
  }
}

async function extractCount(page, logger) {
  const result = await page.evaluate(() => {
    function parse(text) {
      if (!text) return null;
      const cleaned = String(text).replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
      const patterns = [
        /showing\s+\d+\s*(?:to|–|-)\s*\d+\s*of\s*(\d+)/i,
        /(?:total|records?|leads?|entries|results?)[^\d]{0,24}(\d+)/i,
        /(\d+)\s*(?:total|records?|leads?|entries|results?)/i,
        /\bof\s+(\d+)\b/i,
      ];
      for (const p of patterns) {
        const m = cleaned.match(p);
        if (m) return { value: Number(m[1]), from: cleaned.slice(0, 120) };
      }
      return null;
    }

    const selectors = [
      '.dataTables_info',
      '.pagination-info',
      '.p-paginator-current',
      '[class*="total"]',
      '[id*="total"]',
      '.badge',
      '.count',
      'h1',
      'h2',
      'h3',
      '.card-title',
      '.page-title',
      '.ant-pagination-total-text',
      '.MuiTablePagination-displayedRows',
    ];

    for (const sel of selectors) {
      for (const el of Array.from(document.querySelectorAll(sel))) {
        const parsed = parse(el.innerText || '');
        if (parsed) return { ...parsed, selector: sel };
      }
    }

    const body = document.body.innerText || '';
    for (const line of body.split(/\n/)) {
      const t = line.trim();
      if (!t || t.length > 160) continue;
      if (/total|showing|lead|record|entries|result|of\s+\d+/i.test(t)) {
        const parsed = parse(t);
        if (parsed) return { ...parsed, selector: 'body-line' };
      }
    }

    const rows = document.querySelectorAll(
      'table tbody tr, .ag-center-cols-container .ag-row, [role="row"]'
    );
    const visibleRows = Array.from(rows).filter((r) => {
      const style = window.getComputedStyle(r);
      return style.display !== 'none' && style.visibility !== 'hidden' && (r.innerText || '').trim();
    });
    // Exclude header-like rows
    const dataRows = visibleRows.filter((r) => !r.querySelector('th'));
    if (dataRows.length) {
      return { value: dataRows.length, from: 'visible-table-rows', selector: 'rows-fallback', approximate: true };
    }
    return null;
  });

  if (!result) {
    throw new Error('Could not extract lead count from page');
  }
  logger.info('Extracted count', result);
  return result;
}

async function applyDateRange(page, fromDate, toDate, logger, mode) {
  const fromCandidates = [fmt(fromDate, 'ymd'), fmt(fromDate, 'dmy'), fmt(fromDate, 'dmySlash'), fmt(fromDate, 'mdy')];
  const toCandidates = [fmt(toDate, 'ymd'), fmt(toDate, 'dmy'), fmt(toDate, 'dmySlash'), fmt(toDate, 'mdy')];

  const info = await page.evaluate(
    ({ fromCandidates, toCandidates, mode }) => {
      const isVisible = (el) => {
        const s = window.getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden' && el.offsetParent !== null;
      };

      const inputs = Array.from(
        document.querySelectorAll(
          'input[type="date"], input[type="text"], input:not([type]), input[type="tel"]'
        )
      ).filter(isVisible);

      const scoredFrom = inputs.filter((el) =>
        /from|start|begin/i.test(
          `${el.name} ${el.id} ${el.placeholder} ${el.getAttribute('aria-label') || ''}`
        )
      );
      const scoredTo = inputs.filter((el) =>
        /to|end|till|until/i.test(
          `${el.name} ${el.id} ${el.placeholder} ${el.getAttribute('aria-label') || ''}`
        )
      );

      const dateLike = inputs.filter((el) =>
        /date/i.test(`${el.name} ${el.id} ${el.placeholder} ${el.className}`) || el.type === 'date'
      );

      return {
        fromIds: scoredFrom.map((e) => ({ name: e.name, id: e.id, placeholder: e.placeholder, type: e.type })),
        toIds: scoredTo.map((e) => ({ name: e.name, id: e.id, placeholder: e.placeholder, type: e.type })),
        dateLike: dateLike.map((e) => ({ name: e.name, id: e.id, placeholder: e.placeholder, type: e.type })),
        mode,
        fromCandidates,
        toCandidates,
      };
    },
    { fromCandidates, toCandidates, mode }
  );

  logger.info('Date filter fields discovered', info);

  async function fillLocator(locator, values) {
    if (!(await locator.count())) return false;
    const el = locator.first();
    if (!(await el.isVisible().catch(() => false))) return false;
    for (const value of values) {
      try {
        await el.click({ timeout: 3000 });
        await el.fill('');
        await el.fill(value);
        await el.press('Tab').catch(() => {});
        return value;
      } catch {
        // try next format
      }
    }
    return false;
  }

  let fromSet = await fillLocator(
    page.locator(
      'input[name*="from" i], input[id*="from" i], input[placeholder*="from" i], input[name*="start" i], input[id*="start" i], input[placeholder*="start" i]'
    ),
    fromCandidates
  );
  let toSet = await fillLocator(
    page.locator(
      'input[name*="to" i], input[id*="to" i], input[placeholder*="to" i], input[name*="end" i], input[id*="end" i], input[placeholder*="end" i]'
    ),
    toCandidates
  );

  if (!fromSet || !toSet) {
    const dateInputs = page.locator(
      'input[type="date"], input[name*="date" i], input[id*="date" i], input[placeholder*="date" i]'
    );
    const n = await dateInputs.count();
    if (n >= 2) {
      if (!fromSet) {
        fromSet = await fillLocator(dateInputs.nth(0), fromCandidates);
      }
      if (!toSet) {
        toSet = await fillLocator(dateInputs.nth(1), toCandidates);
      }
    } else if (n === 1 && mode === 'fresh') {
      // Single date may not apply for all-time; leave as-is
      logger.warn('Only one date input found; leaving all-time/default filter for Fresh if possible');
    }
  }

  // All-time / clear filter controls for Fresh
  if (mode === 'fresh') {
    const allTime = page.locator(
      'button:has-text("All Time"), a:has-text("All Time"), option:has-text("All Time"), button:has-text("Clear"), a:has-text("Clear Filter"), button:has-text("Reset")'
    );
    if (await allTime.first().isVisible().catch(() => false)) {
      await allTime.first().click().catch(() => {});
      logger.info('Clicked All Time / Clear control');
    }
  }

  const search = page.locator(
    'button:has-text("Search"), button:has-text("Filter"), button:has-text("Apply"), button:has-text("Go"), button[type="submit"], input[type="submit"]'
  ).first();
  if (await search.isVisible().catch(() => false)) {
    await search.click();
    await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await sleep(1500);
  }

  return {
    fromSet: fromSet || null,
    toSet: toSet || null,
    discovered: info,
  };
}

async function handlePaginationTotal(page, logger) {
  // Prefer explicit total-of-N text over page size
  const info = await page.locator(
    '.dataTables_info, .p-paginator-current, .ant-pagination-total-text, .MuiTablePagination-displayedRows, text=/of\\s+\\d+/i'
  ).first();
  if (await info.isVisible().catch(() => false)) {
    const text = await info.innerText();
    const m = text.replace(/,/g, '').match(/of\s+(\d+)/i);
    if (m) {
      logger.info('Pagination total detected', { text, total: Number(m[1]) });
      return Number(m[1]);
    }
  }
  return null;
}

async function collectLeadCount(page, logger, artifactDir, name, dateMeta) {
  await shot(page, artifactDir, name);
  const paginated = await handlePaginationTotal(page, logger);
  if (paginated !== null) {
    return { count: paginated, source: 'pagination-total', dateMeta };
  }
  const extracted = await extractCount(page, logger);
  return { count: extracted.value, source: extracted.selector, approximate: extracted.approximate, raw: extracted.from, dateMeta };
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `explore-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  ensureDir(config.logDir);
  const logger = createLogger(config.logDir);

  const today = istToday();
  const repeatFrom = addDays(today.date, -6);

  logger.info('Starting headed CRM lead exploration', {
    artifactDir,
    today: today.key,
    repeatFrom: fmt(repeatFrom),
    repeatTo: fmt(today.date),
  });

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 250,
    args: ['--start-maximized'],
  });

  const context = await browser.newContext({
    viewport: null,
    ignoreHTTPSErrors: true,
  });
  const page = await context.newPage();

  const result = {
    fresh: null,
    repeat: null,
    urls: {},
  };

  try {
    await login(page, config, logger, artifactDir);
    result.urls.afterLogin = page.url();
    await dumpNav(page, logger);
    await tryOpenSidebarMenus(page, logger);
    await dumpNav(page, logger);
    await shot(page, artifactDir, '04-nav-explored');

    // --- Fresh Leads ---
    let freshLabel = await clickMatching(
      page,
      [/^fresh\s*leads?$/i, /fresh\s*leads?/i, /^fresh$/i],
      logger,
      'Fresh Leads'
    );
    if (!freshLabel) {
      // Maybe nested: open Leads then Fresh
      await clickMatching(page, [/^leads?$/i], logger, 'Leads parent');
      freshLabel = await clickMatching(
        page,
        [/^fresh\s*leads?$/i, /fresh\s*leads?/i, /^fresh$/i],
        logger,
        'Fresh Leads retry'
      );
    }
    if (!freshLabel) {
      throw new Error('Could not locate Fresh Leads section in CRM navigation');
    }
    result.urls.fresh = page.url();
    await shot(page, artifactDir, '05-fresh-section');

    const freshDates = await applyDateRange(page, addDays(today.date, -3650), today.date, logger, 'fresh');
    await shot(page, artifactDir, '06-fresh-after-filter');
    result.fresh = await collectLeadCount(page, logger, artifactDir, '07-fresh-count', {
      requestedFrom: 'earliest/all-available',
      requestedTo: fmt(today.date),
      appliedFrom: freshDates.fromSet,
      appliedTo: freshDates.toSet,
    });

    // --- Repeat Leads ---
    // Return toward main shell if needed
    await tryOpenSidebarMenus(page, logger);
    let repeatLabel = await clickMatching(
      page,
      [/^repeat\s*leads?$/i, /repeat\s*leads?/i, /^repeat$/i],
      logger,
      'Repeat Leads'
    );
    if (!repeatLabel) {
      await clickMatching(page, [/^leads?$/i], logger, 'Leads parent for Repeat');
      repeatLabel = await clickMatching(
        page,
        [/^repeat\s*leads?$/i, /repeat\s*leads?/i, /^repeat$/i],
        logger,
        'Repeat Leads retry'
      );
    }
    if (!repeatLabel) {
      throw new Error('Could not locate Repeat Leads section in CRM navigation');
    }
    result.urls.repeat = page.url();
    await shot(page, artifactDir, '08-repeat-section');

    const repeatDates = await applyDateRange(page, repeatFrom, today.date, logger, 'repeat');
    await shot(page, artifactDir, '09-repeat-after-filter');
    result.repeat = await collectLeadCount(page, logger, artifactDir, '10-repeat-count', {
      requestedFrom: fmt(repeatFrom),
      requestedTo: fmt(today.date),
      appliedFrom: repeatDates.fromSet,
      appliedTo: repeatDates.toSet,
    });

    const summary = {
      freshLeadsAllTime: result.fresh.count,
      repeatLeadsLast7Days: result.repeat.count,
      appliedDateRange: {
        fresh: result.fresh.dateMeta,
        repeat: {
          from: result.repeat.dateMeta.appliedFrom || result.repeat.dateMeta.requestedFrom,
          to: result.repeat.dateMeta.appliedTo || result.repeat.dateMeta.requestedTo,
          inclusiveDays: 7,
        },
      },
      evidence: artifactDir,
      urls: result.urls,
      freshSource: result.fresh.source,
      repeatSource: result.repeat.source,
    };

    const summaryPath = path.join(artifactDir, 'summary.json');
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');
    logger.info('EXPLORATION_SUMMARY', summary);

    console.log('\n========== CRM LEAD COUNTS ==========');
    console.log(`Fresh Leads (All Time): ${summary.freshLeadsAllTime}`);
    console.log(`Repeat Leads (Last 7 Days): ${summary.repeatLeadsLast7Days}`);
    console.log(
      `Applied Date Range (Repeat): ${summary.appliedDateRange.repeat.from} → ${summary.appliedDateRange.repeat.to}`
    );
    console.log(
      `Applied Date Range (Fresh): ${summary.appliedDateRange.fresh.appliedFrom || 'all available / default'} → ${summary.appliedDateRange.fresh.appliedTo || summary.appliedDateRange.fresh.requestedTo}`
    );
    console.log(`Evidence: ${artifactDir}`);
    console.log('=====================================\n');

    // Keep browser open briefly so the user can see the final page
    await sleep(8000);
  } catch (error) {
    await shot(page, artifactDir, 'error-final').catch(() => {});
    logger.error('Exploration failed', { message: error.message, stack: error.stack });
    console.error('\nEXPLORATION_FAILED:', error.message);
    await sleep(10000);
    process.exitCode = 1;
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main();
