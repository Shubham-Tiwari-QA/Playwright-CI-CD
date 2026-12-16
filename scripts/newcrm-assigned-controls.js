#!/usr/bin/env node
const path = require('path'); const { chromium } = require('playwright'); const { loadEnvFile } = require('../utils/helpers');
loadEnvFile(path.join(__dirname, '..', '.env'));
(async () => {
  const browser = await chromium.launch({ channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome', headless: true });
  try {
    const page = await browser.newPage(); const base = 'https://newcrm.classmonitor.com';
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: 'Email address' }).fill(process.env.NEWCRM_LOGIN_EMAIL);
    await page.getByRole('textbox', { name: 'Password' }).fill(process.env.NEWCRM_INITIAL_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForTimeout(600);
    if (!/\/admin\//.test(page.url())) { await page.getByRole('textbox', { name: 'Password' }).fill(process.env.NEWCRM_LOGIN_PASSWORD); await page.getByRole('button', { name: 'Sign in' }).click(); }
    await page.waitForURL(/\/admin\//, { timeout: 45000 }); await page.goto(`${base}/admin/lead/assigned?show=5`, { waitUntil: 'domcontentloaded' });
    await page.locator('#assignedat').click();
    await page.waitForTimeout(300);
    const details = await page.evaluate(() => {
      const executive = document.querySelector('#executive');
      return {
        executive: executive && executive.outerHTML,
        parent: executive && executive.parentElement && executive.parentElement.outerHTML,
        picker: document.querySelector('.daterangepicker')?.outerHTML,
        pickerApi: (() => { const $ = window.jQuery || window.$; const x = $ && $('#assignedat').data('daterangepicker'); return { hasJquery: !!$, hasInstance: !!x, keys: x ? Object.keys(x) : [] }; })(),
      };
    });
    const dateHandlers = await page.evaluate(() => Array.from(document.scripts)
      .map((script) => script.textContent || '')
      .filter((text) => text.includes('assignedat'))
      .map((text) => text.slice(Math.max(0, text.indexOf('assignedat') - 500), text.indexOf('assignedat') + 1500)));
    console.log(JSON.stringify({ picker: details.picker, pickerApi: details.pickerApi, dateHandlers }, null, 2));
  } finally { await browser.close(); }
})().catch(e=>{console.error(e.stack||e.message);process.exit(1)});
