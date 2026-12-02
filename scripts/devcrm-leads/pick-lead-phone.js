#!/usr/bin/env node
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '../..', '.env'));

async function main() {
  const base = (process.env.DEVCRM_BASE_URL || 'https://devcrm.classmonitor.com').replace(
    /\/$/,
    ''
  );
  const email = process.env.DEVCRM_LOGIN_EMAIL || process.env.CRM_USERNAME;
  const password = process.env.DEVCRM_LOGIN_PASSWORD || process.env.CRM_PASSWORD;

  const browser = await chromium.launch({
    channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  const page = await browser.newPage();

  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: /^Sign in$/i }).click();
  await page.waitForURL(/\/admin\//, { timeout: 45000 });

  await page.goto(`${base}/admin/lead`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  const phones = await page.evaluate(() => {
    const text = document.body.innerText;
    const matches = [...text.matchAll(/\b91\s*([6-9]\d{9})\b/g)].map((m) => `91${m[1]}`);
    return [...new Set(matches)].slice(0, 10);
  });

  console.log(JSON.stringify({ url: page.url(), phones }, null, 2));
  await browser.close();

  if (!phones.length) {
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
