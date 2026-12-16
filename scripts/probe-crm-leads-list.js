#!/usr/bin/env node
/** List first My Leads rows so we can pick a real phone for .env. */
const path = require('path');
const { chromium } = require('@playwright/test');
const { loadEnvFile } = require('../utils/helpers');
const { loadDevCrmSaleConfig } = require('../test-data/devcrmSale');

loadEnvFile(path.join(__dirname, '..', '.env'));
const config = loadDevCrmSaleConfig();

(async () => {
  const browser = await chromium.launch({
    channel: config.browserChannel || 'chrome',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`${config.baseUrl}${config.loginPath}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#email').fill(config.email);
  await page.locator('#password').fill(config.password);
  await page.getByRole('button', { name: /^Sign in$/i }).click();
  await page.waitForURL(/\/admin\//, { timeout: 45000 });

  await page.goto(`${config.baseUrl}${config.leadsPath}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const rows = page.locator('table tbody tr');
  const n = Math.min(await rows.count(), 12);
  for (let i = 0; i < n; i += 1) {
    const text = (await rows.nth(i).innerText()).replace(/\s+/g, ' ').trim();
    const phone = (text.match(/91\s*\d{10}|\d{10}/) || [''])[0];
    console.log(`${i + 1}. phone=${phone} | ${text.slice(0, 180)}`);
  }
  await browser.close();
})().catch((err) => {
  console.error('PROBE_FAIL:', err.message);
  process.exit(1);
});
