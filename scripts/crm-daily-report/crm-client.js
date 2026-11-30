const path = require('path');
const { chromium } = require('playwright');
const { ensureDir, istDateKey } = require('./logger');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toAbsoluteUrl(baseUrl, maybePath) {
  if (!maybePath) {
    return null;
  }
  try {
    return new URL(maybePath, baseUrl).toString();
  } catch {
    return null;
  }
}

function formatInputDate(date, style = 'ymd') {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  if (style === 'dmy') {
    return `${d}-${m}-${y}`;
  }
  if (style === 'dmySlash') {
    return `${d}/${m}/${y}`;
  }
  return `${y}-${m}-${d}`;
}

function istTodayParts() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
  };
}

function istDateFromParts({ year, month, day }) {
  // Construct a UTC noon date for stable formatting helpers.
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

function addDays(date, days) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function parseCountCandidate(text) {
  if (!text) {
    return null;
  }
  const cleaned = String(text).replace(/,/g, '').trim();
  const patterns = [
    /(?:total|showing|records?|leads?|entries|results?)[^\d]{0,20}(\d+)/i,
    /(\d+)\s*(?:total|records?|leads?|entries|results?)/i,
    /\bof\s+(\d+)\b/i,
    /^(\d+)$/,
  ];

  for (const pattern of patterns) {
    const match = cleaned.match(pattern);
    if (match) {
      return Number(match[1]);
    }
  }

  const digits = cleaned.match(/\d+/g);
  if (digits && digits.length === 1) {
    return Number(digits[0]);
  }
  return null;
}

async function fillFirstVisible(page, selectors, value) {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    if (await locator.count()) {
      if (await locator.isVisible().catch(() => false)) {
        await locator.fill(String(value));
        return selector;
      }
    }
  }
  return null;
}

async function clickFirstVisible(page, selectors) {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    if (await locator.count()) {
      if (await locator.isVisible().catch(() => false)) {
        await locator.click();
        return selector;
      }
    }
  }
  return null;
}

async function loginToCrm(page, config, logger) {
  logger.info('Opening CRM login page', { url: config.crm.url });
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded' });

  const userFilled = await fillFirstVisible(page, [
    'input[name="username"]',
    'input[name="email"]',
    'input[name="user"]',
    'input[name="login"]',
    'input[type="email"]',
    'input[id*="user" i]',
    'input[id*="email" i]',
    'input[placeholder*="user" i]',
    'input[placeholder*="email" i]',
    'input[placeholder*="mobile" i]',
    'input[type="text"]',
  ], config.crm.username);

  if (!userFilled) {
    throw new Error('Could not find CRM username/email field on the login page.');
  }

  const passFilled = await fillFirstVisible(page, [
    'input[name="password"]',
    'input[type="password"]',
    'input[id*="pass" i]',
    'input[placeholder*="pass" i]',
  ], config.crm.password);

  if (!passFilled) {
    throw new Error('Could not find CRM password field on the login page.');
  }

  const submitted = await clickFirstVisible(page, [
    'button[type="submit"]',
    'input[type="submit"]',
    'button:has-text("Login")',
    'button:has-text("Log In")',
    'button:has-text("Sign In")',
    'a:has-text("Login")',
    'button:has-text("Submit")',
  ]);

  if (!submitted) {
    await page.keyboard.press('Enter');
  }

  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
  await sleep(1500);

  const stillHasPassword = await page.locator('input[type="password"]').first().isVisible().catch(() => false);
  if (stillHasPassword) {
    const bodyText = (await page.locator('body').innerText().catch(() => '')).slice(0, 500);
    throw new Error(
      `CRM login appears unsuccessful (password field still visible). Page snippet: ${bodyText}`
    );
  }

  logger.info('CRM login succeeded');
}

async function discoverLeadEntry(page, kind) {
  const keywords =
    kind === 'fresh'
      ? [/fresh\s*lead/i, /fresh/i]
      : [/repeat\s*lead/i, /repeat/i];

  const candidates = page.locator(
    'a, button, [role="link"], [role="tab"], [role="menuitem"], .nav-link, .menu-item, li, span, div'
  );
  const total = await candidates.count();
  const scored = [];

  for (let i = 0; i < Math.min(total, 400); i += 1) {
    const item = candidates.nth(i);
    const visible = await item.isVisible().catch(() => false);
    if (!visible) {
      continue;
    }
    const text = ((await item.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 80) {
      continue;
    }
    for (let rank = 0; rank < keywords.length; rank += 1) {
      if (keywords[rank].test(text)) {
        scored.push({ index: i, text, rank });
        break;
      }
    }
  }

  scored.sort((a, b) => a.rank - b.rank || a.text.length - b.text.length);
  return scored[0] || null;
}

async function openLeadSection(page, config, kind, logger) {
  const configuredPath = kind === 'fresh' ? config.crm.freshPath : config.crm.repeatPath;
  const absolute = toAbsoluteUrl(config.crm.url, configuredPath);

  if (absolute) {
    logger.info(`Opening configured ${kind} leads path`, { url: absolute });
    await page.goto(absolute, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    return { mode: 'configured-path', url: absolute };
  }

  const found = await discoverLeadEntry(page, kind);
  if (!found) {
    throw new Error(
      `Could not auto-identify the ${kind} leads section. Set CRM_${kind.toUpperCase()}_LEADS_PATH in .env.`
    );
  }

  logger.info(`Auto-identified ${kind} leads section`, { label: found.text });
  const locator = page
    .locator('a, button, [role="link"], [role="tab"], [role="menuitem"], .nav-link, .menu-item, li, span, div')
    .nth(found.index);
  await locator.click({ timeout: 15000 });
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await sleep(1000);
  return { mode: 'auto-discovered', label: found.text, url: page.url() };
}

async function setDateInputs(page, fromDate, toDate, logger) {
  const fromValues = [
    formatInputDate(fromDate, 'ymd'),
    formatInputDate(fromDate, 'dmy'),
    formatInputDate(fromDate, 'dmySlash'),
  ];
  const toValues = [
    formatInputDate(toDate, 'ymd'),
    formatInputDate(toDate, 'dmy'),
    formatInputDate(toDate, 'dmySlash'),
  ];

  const fromSelectors = [
    'input[name*="from" i]',
    'input[id*="from" i]',
    'input[placeholder*="from" i]',
    'input[name*="start" i]',
    'input[id*="start" i]',
    'input[placeholder*="start" i]',
    'input[type="date"]',
  ];
  const toSelectors = [
    'input[name*="to" i]',
    'input[id*="to" i]',
    'input[placeholder*="to" i]',
    'input[name*="end" i]',
    'input[id*="end" i]',
    'input[placeholder*="end" i]',
    'input[type="date"]',
  ];

  let fromSet = false;
  let toSet = false;

  for (const value of fromValues) {
    const used = await fillFirstVisible(page, fromSelectors, value);
    if (used) {
      fromSet = true;
      logger.info('Set From date', { selector: used, value });
      break;
    }
  }

  for (const value of toValues) {
    // Prefer a dedicated "to" field; fall back to second date input.
    const used = await fillFirstVisible(page, toSelectors, value);
    if (used) {
      toSet = true;
      logger.info('Set To date', { selector: used, value });
      break;
    }
  }

  if (!fromSet || !toSet) {
    const dateInputs = page.locator('input[type="date"], input[type="text"][name*="date" i], input[id*="date" i]');
    const count = await dateInputs.count();
    if (count >= 2) {
      await dateInputs.nth(0).fill(fromValues[0]).catch(async () => {
        await dateInputs.nth(0).fill(fromValues[1]);
      });
      await dateInputs.nth(1).fill(toValues[0]).catch(async () => {
        await dateInputs.nth(1).fill(toValues[1]);
      });
      fromSet = true;
      toSet = true;
      logger.info('Set date range via paired date inputs');
    }
  }

  // Clear filters / choose All Time when Fresh has no from-date available.
  if (!fromSet) {
    const allTime = await clickFirstVisible(page, [
      'button:has-text("All Time")',
      'a:has-text("All Time")',
      'option:has-text("All Time")',
      'button:has-text("All")',
      'select >> text=All',
    ]);
    if (allTime) {
      logger.info('Selected All Time filter', { selector: allTime });
    }
  }

  await clickFirstVisible(page, [
    'button:has-text("Search")',
    'button:has-text("Filter")',
    'button:has-text("Apply")',
    'button:has-text("Go")',
    'button:has-text("Submit")',
    'input[type="submit"]',
    'button[type="submit"]',
  ]);

  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await sleep(1200);

  return { fromSet, toSet };
}

async function extractLeadCount(page, logger) {
  const preferredSelectors = [
    '.dataTables_info',
    '.pagination-info',
    '[class*="total" i]',
    '[id*="total" i]',
    '.badge',
    '.count',
    'caption',
    'h1',
    'h2',
    'h3',
    '.card-title',
    '.page-title',
  ];

  for (const selector of preferredSelectors) {
    const nodes = page.locator(selector);
    const count = await nodes.count();
    for (let i = 0; i < Math.min(count, 20); i += 1) {
      const text = ((await nodes.nth(i).innerText().catch(() => '')) || '').trim();
      const parsed = parseCountCandidate(text);
      if (parsed !== null) {
        logger.info('Parsed lead count from UI text', { selector, text, parsed });
        return parsed;
      }
    }
  }

  const bodyText = await page.locator('body').innerText();
  const lines = bodyText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (/fresh|repeat|lead|total|record|showing|entries/i.test(line)) {
      const parsed = parseCountCandidate(line);
      if (parsed !== null) {
        logger.info('Parsed lead count from page text', { line, parsed });
        return parsed;
      }
    }
  }

  const rows = page.locator(
    'table tbody tr:visible, .ag-center-cols-container .ag-row, [role="row"]:visible'
  );
  const rowCount = await rows.count();
  if (rowCount > 0) {
    logger.warn('Falling back to visible row count', { rowCount });
    return rowCount;
  }

  throw new Error('Unable to extract lead count from the current CRM page.');
}

async function earliestAvailableFromDate(page, today) {
  // Prefer the earliest selectable date if a date input exposes min.
  const dateInput = page.locator('input[type="date"]').first();
  if (await dateInput.count()) {
    const min = await dateInput.getAttribute('min');
    if (min) {
      const [y, m, d] = min.split('-').map(Number);
      return istDateFromParts({ year: y, month: m, day: d });
    }
  }

  // Historical default: 10 years back from today (all-time practical window).
  return addDays(today, -3650);
}

async function fetchLeadCounts(config, logger) {
  ensureDir(config.artifactDir);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();

  try {
    await loginToCrm(page, config, logger);

    const todayParts = istTodayParts();
    const today = istDateFromParts(todayParts);
    const repeatFrom = addDays(today, -6); // last 7 days including today

    // Fresh leads — all available history through today
    const freshOpen = await openLeadSection(page, config, 'fresh', logger);
    const freshFrom = await earliestAvailableFromDate(page, today);
    await setDateInputs(page, freshFrom, today, logger);
    const freshCount = await extractLeadCount(page, logger);
    await page.screenshot({
      path: path.join(config.artifactDir, `fresh-${istDateKey()}.png`),
      fullPage: true,
    });

    // Repeat leads — last 7 days including today
    // Re-open CRM root if needed so discovery can find Repeat again.
    if (!config.crm.repeatPath) {
      await page.goto(config.crm.url, { waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    }
    const repeatOpen = await openLeadSection(page, config, 'repeat', logger);
    await setDateInputs(page, repeatFrom, today, logger);
    const repeatCount = await extractLeadCount(page, logger);
    await page.screenshot({
      path: path.join(config.artifactDir, `repeat-${istDateKey()}.png`),
      fullPage: true,
    });

    return {
      freshCount,
      repeatCount,
      meta: {
        freshOpen,
        repeatOpen,
        freshFrom: formatInputDate(freshFrom, 'ymd'),
        freshTo: formatInputDate(today, 'ymd'),
        repeatFrom: formatInputDate(repeatFrom, 'ymd'),
        repeatTo: formatInputDate(today, 'ymd'),
      },
    };
  } catch (error) {
    const shot = path.join(config.artifactDir, `error-${Date.now()}.png`);
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
    logger.error('CRM fetch failed; screenshot saved', { shot, message: error.message });
    throw error;
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

module.exports = {
  fetchLeadCounts,
  parseCountCandidate,
};
