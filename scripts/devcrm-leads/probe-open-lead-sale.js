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
  await page.waitForTimeout(2000);

  // Prefer an Open status row
  const openRow = page.locator('table tbody tr').filter({ hasText: /Open/i }).first();
  let phone = '';
  if (await openRow.isVisible().catch(() => false)) {
    const text = await openRow.innerText();
    const m = text.match(/91\s*([6-9]\d{9})/);
    phone = m ? m[1] : '';
    await openRow.locator('td, a, button').filter({ hasText: /\d{10}/ }).first().click();
  } else {
    await page.locator('table tbody tr').nth(1).locator('td, a, button').filter({ hasText: /\d{10}/ }).first().click();
  }
  await page.waitForTimeout(1000);
  console.log('opened lead phone', phone);

  await page.getByRole('button', { name: /Call Lead/i }).click();
  await page.waitForTimeout(1000);
  await page.getByText(/^SALE$/i).last().click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(out, 'open-lead-after-sale.png'), fullPage: true });

  const info = await page.evaluate(() => ({
    hasQuantity: !!document.body.innerText.match(/Quantity/i),
    hasPackagePrice: !!document.body.innerText.match(/Package Price/i),
    hasAddMore: !!document.body.innerText.match(/Add More/i),
    hasSelectPackage: !!document.body.innerText.match(/Select Package/i),
    spin: [...document.querySelectorAll('input')].map((el) => ({
      type: el.type,
      name: el.name,
      id: el.id,
      aria: el.getAttribute('aria-label'),
      placeholder: el.placeholder,
      visible: !!(el.offsetWidth || el.offsetHeight),
    })).filter((x) => x.visible).slice(0, 40),
  }));
  console.log(JSON.stringify(info, null, 2));
  fs.writeFileSync(path.join(out, 'open-lead-after-sale.json'), JSON.stringify(info, null, 2));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
