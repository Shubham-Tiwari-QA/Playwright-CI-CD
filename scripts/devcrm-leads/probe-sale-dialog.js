#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '../..', '.env'));

async function main() {
  const out = path.join(__dirname, '../..', 'artifacts', 'devcrm-probe');
  fs.mkdirSync(out, { recursive: true });

  const base = (process.env.DEVCRM_BASE_URL || '').replace(/\/$/, '');
  const phone = (process.env.DEVCRM_LEAD_PHONE || '').replace(/\D/g, '').slice(-10);

  const browser = await chromium.launch({
    channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome',
    headless: false,
  });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });

  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#email').fill(process.env.DEVCRM_LOGIN_EMAIL);
  await page.locator('#password').fill(process.env.DEVCRM_LOGIN_PASSWORD);
  await page.getByRole('button', { name: /^Sign in$/i }).click();
  await page.waitForURL(/\/admin\//, { timeout: 45000 });

  await page.goto(`${base}/admin/lead`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const search = page.getByPlaceholder(/Search name or phone/i);
  await search.fill(phone);
  await search.press('Enter');
  await page.waitForTimeout(2000);

  let row = page.locator('table tbody tr').filter({ hasText: new RegExp(phone) }).first();
  if (!(await row.isVisible().catch(() => false))) {
    await search.fill('');
    await search.press('Enter');
    await page.waitForTimeout(1500);
    row = page.locator('table tbody tr').first();
  }
  await row.locator('td, a, button').filter({ hasText: /\d{10}/ }).first().click();
  await page.waitForTimeout(1000);

  await page.getByRole('button', { name: /Call Lead/i }).click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(out, 'sale-01-dialog.png'), fullPage: true });

  const before = await page.evaluate(() => document.body.innerText.slice(0, 4000));
  fs.writeFileSync(path.join(out, 'sale-01-before.txt'), before);

  await page.getByText(/^SALE$/i).last().click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(out, 'sale-02-after-sale.png'), fullPage: true });

  const after = await page.evaluate(() => ({
    text: document.body.innerText.slice(0, 6000),
    spinbuttons: [...document.querySelectorAll('input[type="number"], [role="spinbutton"]')].map(
      (el) => ({
        name: el.getAttribute('name') || '',
        id: el.id || '',
        aria: el.getAttribute('aria-label') || '',
        placeholder: el.placeholder || '',
        visible: !!(el.offsetWidth || el.offsetHeight),
      })
    ),
    selects: [...document.querySelectorAll('select')].slice(0, 30).map((el) => ({
      name: el.name || '',
      id: el.id || '',
      options: [...el.options].slice(0, 8).map((o) => `${o.value}:${o.textContent.trim()}`),
      visible: !!(el.offsetWidth || el.offsetHeight),
    })),
    labels: [...document.querySelectorAll('label')].map((l) => l.innerText.trim()).filter(Boolean).slice(0, 40),
  }));
  fs.writeFileSync(path.join(out, 'sale-02-after.json'), JSON.stringify(after, null, 2));
  console.log(JSON.stringify({ spinbuttons: after.spinbuttons, labels: after.labels, selectCount: after.selects.length }, null, 2));
  console.log('TEXT_HAS_QUANTITY', /Quantity/i.test(after.text));
  console.log('TEXT_HAS_PACKAGE', /Package/i.test(after.text));

  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
