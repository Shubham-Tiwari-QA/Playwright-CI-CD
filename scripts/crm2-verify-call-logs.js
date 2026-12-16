#!/usr/bin/env node
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../utils/helpers');
loadEnvFile(path.join(__dirname, '..', '.env'));

const base = 'https://crm2.classmonitor.com';
const expected = ['QA status test: SUMMER', 'QA status test: N/A', 'QA final state: N/A after available status-control test.'];

async function main() {
  const email = process.env.CRM2_TEST_USERNAME || process.env.CRM_USERNAME || process.env.DEVCRM_LOGIN_EMAIL;
  const password = process.env.CRM2_TEST_PASSWORD || process.env.CRM_PASSWORD || process.env.DEVCRM_LOGIN_PASSWORD;
  if (!email || !password) throw new Error('CRM2 test credentials missing.');
  const browser = await chromium.launch({ channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: 'Email address' }).fill(email);
    await page.getByRole('textbox', { name: 'Password' }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(/\/admin\//, { timeout: 45000 });
    await page.goto(`${base}/admin/lead/leadbank?show=20`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const search = page.getByRole('textbox', { name: 'Search name or phone' });
    await search.fill('test');
    await search.press('Enter');
    await page.waitForTimeout(1500);
    await page.getByRole('cell', { name: '8109000007' }).click();
    await page.waitForTimeout(800);
    const text = await page.locator('body').innerText();
    const found = expected.map((note) => ({ note, found: text.includes(note) }));
    console.log(JSON.stringify({ phone: '8109000007', found, verified: found.every((entry) => entry.found) }, null, 2));
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error.stack || error.message); process.exit(1); });
