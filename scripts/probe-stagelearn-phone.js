#!/usr/bin/env node
/**
 * Probe: login Stagelearn and search Subscription Requests + Orders for a phone.
 */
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
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

  await page.goto(config.loginUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'E-Mail Address' }).fill(config.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(config.password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForLoadState('networkidle').catch(() => {});

  await page.getByRole('link', { name: /Extras/i }).click();
  await page.getByRole('link', { name: /Subscriptions Requests/i }).click();
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);

  const heading = await page
    .getByRole('heading', { name: /Subscriptions Requests/i })
    .innerText()
    .catch(() => '');
  const search = page.getByPlaceholder(/Search Keywords here/i);
  if (!(await search.isVisible().catch(() => false))) {
    throw new Error('Search Keywords field not visible on Subscriptions Requests');
  }
  await search.fill(phone10);
  await search.press('Enter');
  await page.waitForTimeout(2500);

  const body = await page.locator('table tbody').innerText().catch(() => '');
  const reqHit = body.includes(phone10);
  console.log('REQUESTS_HEADING:', heading);
  console.log('REQUESTS_HIT:', reqHit);
  console.log('REQUESTS_SNIPPET:', body.slice(0, 800).replace(/\s+/g, ' '));

  await page.getByRole('link', { name: /Orders/i }).first().click();
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  const orderSearch = page.getByPlaceholder(/^Search\.\.\.$/i).or(page.getByPlaceholder(/^Search$/i));
  if (await orderSearch.first().isVisible().catch(() => false)) {
    await orderSearch.first().fill(phone10);
    await orderSearch.first().press('Enter');
    await page.waitForTimeout(2500);
  }
  const ordersBody = await page.locator('table tbody').innerText().catch(() => '');
  const ordersHit = ordersBody.includes(phone10);
  console.log('ORDERS_HIT:', ordersHit);
  console.log('ORDERS_SNIPPET:', ordersBody.slice(0, 800).replace(/\s+/g, ' '));

  await browser.close();
})().catch((err) => {
  console.error('PROBE_FAIL:', err.message);
  process.exit(1);
});
