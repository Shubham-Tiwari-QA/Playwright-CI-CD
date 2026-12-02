#!/usr/bin/env node
/** Click Create Order for env phone and dump dialog HTML/text. */
const path = require('path');
const { chromium } = require('@playwright/test');
const { loadEnvFile } = require('../utils/helpers');
const { loadStagelearnOrderConfig } = require('../test-data/stagelearnOrder');

loadEnvFile(path.join(__dirname, '..', '.env'));
const config = loadStagelearnOrderConfig();
const phone10 = config.phone10;

(async () => {
  const browser = await chromium.launch({
    channel: config.browserChannel || 'chrome',
    headless: false,
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(config.loginUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'E-Mail Address' }).fill(config.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(config.password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForLoadState('networkidle').catch(() => {});

  await page.getByRole('link', { name: /Extras/i }).click();
  await page.getByRole('link', { name: /Subscriptions Requests/i }).click();
  await page.waitForTimeout(2000);

  const search = page.getByPlaceholder(/Search Keywords here/i);
  await search.fill(phone10);
  await search.press('Enter');
  await page.waitForTimeout(2000);

  const row = page.locator('table tbody tr').filter({ hasText: new RegExp(phone10) }).first();
  console.log('ROW_VISIBLE', await row.isVisible());
  const html = await row.locator('td').nth(-2).innerHTML().catch(() => '');
  console.log('ORDER_CELL_HTML:', html.slice(0, 500));

  const create = row.locator('a, button, span, td').filter({ hasText: /^Create Order$/i }).first();
  console.log('CREATE_TAG', await create.evaluate((el) => ({
    tag: el.tagName,
    href: el.getAttribute('href'),
    onclick: el.getAttribute('onclick'),
    wire: el.getAttribute('wire:click') || el.getAttribute('wire:click.prevent'),
    className: el.className,
  })).catch((e) => e.message));

  await create.click({ force: true });
  await page.waitForTimeout(2000);

  const dialogs = await page.locator('.swal2-container, [role="dialog"], .modal.show, .modal').count();
  console.log('DIALOG_COUNT', dialogs);
  const visibleText = await page.locator('.swal2-popup, [role="dialog"], .modal.show').allInnerTexts().catch(() => []);
  console.log('DIALOG_TEXT', JSON.stringify(visibleText).slice(0, 1000));

  const buttons = await page.locator('.swal2-popup button, [role="dialog"] button, .modal.show button').allInnerTexts().catch(() => []);
  console.log('DIALOG_BUTTONS', buttons);

  await page.screenshot({ path: path.join(__dirname, '..', 'test-results', 'probe-create-order.png'), fullPage: true });
  console.log('SCREENSHOT test-results/probe-create-order.png');
  await page.waitForTimeout(3000);
  await browser.close();
})().catch((err) => {
  console.error('PROBE_FAIL:', err.message);
  process.exit(1);
});
