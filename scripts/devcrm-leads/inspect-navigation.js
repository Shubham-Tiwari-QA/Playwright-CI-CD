#!/usr/bin/env node
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../../utils/helpers');
loadEnvFile(path.join(__dirname, '../..', '.env'));

async function setValue(page, selector, value) {
  await page.locator(selector).fill(value);
  await page.locator(selector).press('Tab');
  await page.waitForTimeout(1000);
}

async function main() {
  const base = (process.env.DEVCRM_BASE_URL || 'https://devcrm.classmonitor.com').replace(/\/$/, '');
  const browser = await chromium.launch({
    channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome',
    headless: false,
    slowMo: 700,
    args: ['--start-maximized'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('#email').fill(process.env.DEVCRM_LOGIN_EMAIL || process.env.CRM_USERNAME);
    await page.locator('#password').fill(process.env.DEVCRM_LOGIN_PASSWORD || process.env.CRM_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/admin\//, { timeout: 45000 });

    const now = new Date();
    const freshStart = new Date(now.getTime() - (15 * 24 * 60 * 60 * 1000));
    const repeatCutoff = new Date(now.getTime() - (7 * 24 * 60 * 60 * 1000));
    const fmtDate = (d) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const fmtTime = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
    const freshWindow = `${fmtDate(freshStart)} ${fmtTime(freshStart)} - ${fmtDate(now)} ${fmtTime(now)}`;

    await page.goto(`${base}/admin/lead/distribution?assigntype=fresh`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await setValue(page, '#leadsrange', freshWindow);
    const fresh = await page.locator('#leadsrange').inputValue();
    const freshText = await page.locator('body').innerText();
    await page.screenshot({ path: path.join(__dirname, '../../artifacts/devcrm-fresh-7days-filter.png'), fullPage: true });

    await page.goto(`${base}/admin/lead/distribution?assigntype=repeat`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const lastCallBefore = page.getByRole('textbox', { name: 'Last Call Before' });
    await lastCallBefore.click();
    await lastCallBefore.fill(fmtDate(repeatCutoff));
    await lastCallBefore.press('Tab');
    await page.waitForTimeout(1200);
    const repeat = await page.locator('#distAssignBefore').inputValue();
    const repeatText = await page.locator('body').innerText();
    await page.screenshot({ path: path.join(__dirname, '../../artifacts/devcrm-repeat-7days-filter.png'), fullPage: true });
    console.log(JSON.stringify({
      freshRange: fresh,
      repeatAssignBefore: repeat,
      allocation100: /100%/.test(freshText) && /100%/.test(repeatText),
      assigned: false,
    }, null, 2));
    const holdMs = Number(process.env.LEAD_DISTRIBUTION_HOLD_MS || 120000);
    console.log(`Browser will remain open for ${Math.round(holdMs / 1000)} seconds. Password is masked; no assignment is performed.`);
    await page.waitForTimeout(holdMs);
  } finally { await browser.close(); }
}
main().catch((err) => { console.error(err.stack || err.message); process.exit(1); });
