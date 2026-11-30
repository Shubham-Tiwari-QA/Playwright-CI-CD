#!/usr/bin/env node
/**
 * Headed quick fetch of Fresh/Repeated via Lead Log widget + API.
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
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

async function shot(page, dir, name) {
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
}

async function login(page, config) {
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[type="email"], input[name="email"], input[type="text"]').first().fill(config.crm.username);
  await page.locator('input[type="password"]').first().fill(config.crm.password);
  await page.locator('button[type="submit"], button:has-text("Login"), button:has-text("Log In")').first().click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(1500);
  if (await page.locator('input[type="password"]').isVisible().catch(() => false)) {
    throw new Error('Login failed');
  }
}

async function fetchCountApi(page, { leadsource = '', date = '' } = {}) {
  return page.evaluate(async ({ leadsource, date }) => {
    const params = new URLSearchParams();
    params.set('leadsource', leadsource);
    params.set('date', date);
    const url = `https://newcrm.classmonitor.com/admin/lead/leadCountBySource?${params.toString()}`;
    const res = await fetch(url, { credentials: 'include' });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { parseError: true, text: text.slice(0, 500) };
    }
    return { url, status: res.status, json };
  }, { leadsource, date });
}

async function main() {
  const config = loadConfig();
  const artifactDir = path.join(config.artifactDir, `quick-${istDateKey()}-${Date.now()}`);
  ensureDir(artifactDir);
  const logger = createLogger(config.logDir);
  const today = istDateKey();
  const days = [];
  for (let i = 6; i >= 0; i -= 1) days.push(addDaysToKey(today, -i));

  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome',
    slowMo: 180,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  try {
    await login(page, config);
    await shot(page, artifactDir, '01-login');

    await page.goto('https://newcrm.classmonitor.com/admin/lead/log', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await sleep(2000);
    await page.getByText('Lead Count (Fresh/Repeated)').first().scrollIntoViewIfNeeded();
    await shot(page, artifactDir, '02-lead-log');

    const probes = [];
    for (const p of [
      { leadsource: '', date: '' },
      { leadsource: '', date: today },
      { leadsource: '', date: days[0] },
    ]) {
      const r = await fetchCountApi(page, p);
      probes.push(r);
      logger.info('probe', r);
    }

    // UI today
    await page.locator('#dateforCount').fill(today);
    await page.evaluate((d) => {
      const el = document.querySelector('#dateforCount');
      el.value = d;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, today);

    const uiResponse = page.waitForResponse(
      (res) => res.url().includes('leadCountBySource') && res.ok(),
      { timeout: 30000 }
    ).catch(() => null);
    await uiResponse;
    await sleep(1200);
    const badgeText = await page.locator('#lead-results').innerText().catch(() => '');
    await shot(page, artifactDir, '03-today-badges');
    logger.info('UI badges', { badgeText });

    const daily = [];
    for (const day of days) {
      const r = await fetchCountApi(page, { leadsource: '', date: day });
      const fresh = Number(r.json?.data?.fresh_count || 0);
      const repeated = Number(r.json?.data?.repeated_count || 0);
      daily.push({ day, fresh, repeated, status: r.json?.Status, raw: r.json });
      await page.locator('#dateforCount').fill(day);
      await page.evaluate((d) => {
        const el = document.querySelector('#dateforCount');
        el.value = d;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, day);
      await sleep(600);
      logger.info(`day ${day}`, { fresh, repeated });
    }
    await shot(page, artifactDir, '04-after-7days');

    // Table total unfiltered
    const tableInfo = await page.locator('text=/Showing .* results/i').first().innerText().catch(() => '');

    const summary = {
      probes,
      badgeText,
      daily,
      repeatSum7: daily.reduce((s, d) => s + d.repeated, 0),
      freshSum7: daily.reduce((s, d) => s + d.fresh, 0),
      emptyDateFresh: probes[0]?.json?.data?.fresh_count ?? null,
      emptyDateRepeated: probes[0]?.json?.data?.repeated_count ?? null,
      tableInfo,
      today,
      range7: { from: days[0], to: days[6] },
      evidence: artifactDir,
    };

    fs.writeFileSync(path.join(artifactDir, 'summary.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    await sleep(6000);
  } catch (e) {
    console.error('FAILED', e);
    process.exitCode = 1;
    await sleep(5000);
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main();
