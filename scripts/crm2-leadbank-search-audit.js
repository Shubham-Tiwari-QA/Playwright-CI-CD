#!/usr/bin/env node
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../utils/helpers');
loadEnvFile(path.join(__dirname, '..', '.env'));

const base = 'https://crm2.classmonitor.com';
const phone = '8109000007';

async function main() {
  const email = process.env.CRM2_TEST_USERNAME || process.env.CRM_USERNAME || process.env.DEVCRM_LOGIN_EMAIL;
  const password = process.env.CRM2_TEST_PASSWORD || process.env.CRM_PASSWORD || process.env.DEVCRM_LOGIN_PASSWORD;
  const browser = await chromium.launch({ channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await page.locator('#email, input[type="email"]').first().fill(email);
    await page.locator('#password, input[type="password"]').first().fill(password);
    await page.getByRole('button', { name: /sign in|login/i }).first().click();
    await page.waitForURL(/\/admin\//, { timeout: 45000 });
    const checks = [
      { label: 'Search name or phone', selector: '#search:visible', values: ['Test', phone, `91 ${phone}`, `91${phone}`] },
    ];
    const results = [];
    for (const check of checks) {
      for (const value of check.values) {
        await page.goto(`${base}/admin/lead/leadbank?show=20`, { waitUntil: 'domcontentloaded' });
        const input = page.locator(check.selector);
        await input.fill(value);
        await input.press('Enter').catch(() => {});
        await page.waitForTimeout(4000);
        const visibleText = await page.locator('body').innerText();
        results.push({
          filter: check.label,
          value,
          found: visibleText.includes(phone),
          matchingRows: await page.locator('tr', { hasText: phone }).count(),
          inputValue: await input.inputValue(),
        });
      }
    }
    console.log(JSON.stringify({ phone, results }, null, 2));
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
