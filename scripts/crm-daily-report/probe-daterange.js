#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadConfig } = require('./config');
const { ensureDir, istDateKey } = require('./logger');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function login(page, config) {
  await page.goto(config.crm.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[type="email"], input[name="email"], input[type="text"]').first().fill(config.crm.username);
  await page.locator('input[type="password"]').first().fill(config.crm.password);
  await page.locator('button[type="submit"], button:has-text("Login"), button:has-text("Log In")').first().click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(1500);
}

async function main() {
  const config = loadConfig();
  const dir = path.join(config.artifactDir, `drp-${istDateKey()}-${Date.now()}`);
  ensureDir(dir);
  const browser = await chromium.launch({ headless: false, channel: 'chrome', slowMo: 120, args: ['--start-maximized'] });
  const page = await (await browser.newContext({ viewport: null, ignoreHTTPSErrors: true })).newPage();
  await login(page, config);
  await page.goto('https://newcrm.classmonitor.com/admin/lead/distribution?assigntype=fresh', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await sleep(2000);

  const scripts = await page.evaluate(() => {
    return Array.from(document.scripts)
      .map((s) => s.textContent || '')
      .filter((t) => /leadsrange|assigntype|daterangepicker|Total Lead/i.test(t))
      .map((t) => t.slice(0, 8000));
  });
  fs.writeFileSync(path.join(dir, 'scripts.json'), JSON.stringify(scripts, null, 2));

  // Open daterangepicker and capture UI
  await page.locator('#leadsrange').click();
  await sleep(1000);
  await page.screenshot({ path: path.join(dir, 'daterange-open.png'), fullPage: true });

  const picker = await page.evaluate(() => {
    const root = document.querySelector('.daterangepicker');
    if (!root) return null;
    return {
      visible: root.style.display !== 'none',
      ranges: Array.from(root.querySelectorAll('.ranges li')).map((li) => li.textContent.trim()),
      html: root.innerHTML.slice(0, 5000),
    };
  });
  fs.writeFileSync(path.join(dir, 'picker.json'), JSON.stringify(picker, null, 2));
  console.log(JSON.stringify({ scriptsFound: scripts.length, picker }, null, 2));
  console.log('DIR', dir);
  await sleep(4000);
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
