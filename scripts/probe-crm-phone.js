#!/usr/bin/env node
/** Probe: does DEVCRM_LEAD_PHONE exist under My Leads? */
const path = require('path');
const { chromium } = require('@playwright/test');
const { loadEnvFile } = require('../utils/helpers');
const { loadDevCrmSaleConfig } = require('../test-data/devcrmSale');

loadEnvFile(path.join(__dirname, '..', '.env'));
const config = loadDevCrmSaleConfig();
const digits = String(config.leadPhone || '').replace(/\D/g, '').slice(-10);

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
  const search = page.getByPlaceholder(/Search name or phone/i);
  await search.fill(digits);
  await search.press('Enter');
  await page.waitForTimeout(2500);

  const rows = page.locator('table tbody tr').filter({ hasText: new RegExp(digits) });
  const count = await rows.count();
  const text = count ? await rows.first().innerText() : '';
  console.log('CRM_PHONE:', digits);
  console.log('CRM_HIT_COUNT:', count);
  console.log('CRM_ROW:', text.replace(/\s+/g, ' ').slice(0, 300));
  await browser.close();
})().catch((err) => {
  console.error('PROBE_FAIL:', err.message);
  process.exit(1);
});
