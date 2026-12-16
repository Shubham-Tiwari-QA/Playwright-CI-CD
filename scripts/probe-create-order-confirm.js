#!/usr/bin/env node
/** Full Create Order + Yes Confirmed probe with result dump. */
const path = require('path');
const { chromium } = require('@playwright/test');
const { loadEnvFile } = require('../utils/helpers');
const { loadStagelearnOrderConfig } = require('../test-data/stagelearnOrder');

loadEnvFile(path.join(__dirname, '..', '.env'));
const config = loadStagelearnOrderConfig();
const phone10 = config.phone10;

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('dialog', async (d) => {
    console.log('NATIVE_DIALOG', d.type(), d.message());
    await d.accept();
  });
  page.on('console', (msg) => {
    if (/error|order|confirm/i.test(msg.text())) console.log('CONSOLE', msg.type(), msg.text());
  });
  page.on('response', async (res) => {
    const url = res.url();
    if (/order|subscription|request|livewire/i.test(url) && res.request().method() !== 'GET') {
      console.log('XHR', res.status(), res.request().method(), url.slice(0, 120));
    }
  });

  await page.goto(config.loginUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'E-Mail Address' }).fill(config.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(config.password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.getByRole('link', { name: /Extras/i }).click();
  await page.getByRole('link', { name: /Subscriptions Requests/i }).click();
  await page.waitForTimeout(1500);

  const search = page.getByPlaceholder(/Search Keywords here/i);
  await search.fill(phone10);
  await search.press('Enter');
  await page.waitForTimeout(1500);

  const create = page.locator('a.orderConfirmed').filter({ hasText: /Create Order/i }).first();
  console.log('CREATE_VISIBLE', await create.isVisible());
  await create.click();
  await page.waitForTimeout(1500);

  const confirm = page.getByRole('button', { name: /Yes,\s*Confirmed!/i });
  console.log('CONFIRM_VISIBLE', await confirm.isVisible());
  console.log('CONFIRM_COUNT', await page.getByRole('button', { name: /Yes,\s*Confirmed!/i }).count());
  await confirm.click();
  await page.waitForTimeout(5000);

  const stillCreate = await page.locator('a.orderConfirmed').filter({ hasText: /Create Order/i }).count();
  console.log('STILL_CREATE_COUNT', stillCreate);
  console.log('BODY_HAS_BATCH', await page.getByText(/Batch Assignment/i).isVisible().catch(() => false));
  console.log('ALERTS', await page.locator('.alert, .toast, .swal2-popup, [role=alert]').allInnerTexts().catch(() => []));
  await page.screenshot({ path: 'test-results/probe-after-confirm.png', fullPage: true });
  console.log('URL', page.url());
  await page.waitForTimeout(2000);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
