#!/usr/bin/env node
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '../..', '.env'));

async function main() {
  const base = (process.env.DEVCRM_BASE_URL || '').replace(/\/$/, '');
  const phone = (process.env.DEVCRM_LEAD_PHONE || '').replace(/\D/g, '').slice(-10);
  const browser = await chromium.launch({
    channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  const page = await browser.newPage();
  await page.goto(`${base}/login`);
  await page.locator('#email').fill(process.env.DEVCRM_LOGIN_EMAIL);
  await page.locator('#password').fill(process.env.DEVCRM_LOGIN_PASSWORD);
  await page.getByRole('button', { name: /^Sign in$/i }).click();
  await page.waitForURL(/admin/);
  await page.goto(`${base}/admin/lead`);
  await page.waitForTimeout(1500);
  await page.getByPlaceholder(/Search name or phone/i).fill(phone);
  await page.getByPlaceholder(/Search name or phone/i).press('Enter');
  await page.waitForTimeout(1500);
  await page
    .locator('table tbody tr')
    .first()
    .locator('td,a,button')
    .filter({ hasText: /\d{10}/ })
    .first()
    .click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Call Lead/i }).click();
  await page.waitForTimeout(800);
  const dialog = page
    .locator('div')
    .filter({ hasText: /Call Duration/i })
    .filter({ hasText: /Lead Status/i })
    .last();
  await dialog.locator('label').filter({ hasText: /^Sale$/i }).click();
  await page.waitForTimeout(1500);

  const select = page.locator('select[wire\\:model="packageRows.0.package_id"]');
  const opts = await select.locator('option').evaluateAll((os) =>
    os.map((o) => ({ value: o.value, text: o.textContent.trim() }))
  );
  console.log(JSON.stringify(opts, null, 2));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
