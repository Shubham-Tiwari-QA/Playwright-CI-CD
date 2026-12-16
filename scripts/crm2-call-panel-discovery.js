#!/usr/bin/env node
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../utils/helpers');
loadEnvFile(path.join(__dirname, '..', '.env'));

const base = 'https://crm2.classmonitor.com';
const phone = '8109000007';

async function main() {
  const email = process.env.CRM2_TEST_USERNAME || process.env.CRM_USERNAME || process.env.DEVCRM_LOGIN_EMAIL;
  const password = process.env.CRM2_TEST_PASSWORD || process.env.CRM_PASSWORD || process.env.DEVCRM_LOGIN_PASSWORD;
  const browser = await chromium.launch({ channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: 'Email address' }).fill(email);
    await page.getByRole('textbox', { name: 'Password' }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(/\/admin\//, { timeout: 45000 });
    await page.goto(`${base}/admin/lead/leadbank?show=20`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: 'Search name or phone' }).fill('test');
    await page.getByRole('textbox', { name: 'Search name or phone' }).press('Enter');
    await page.goto(`${base}/admin/lead/leadbank?show=20`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(1200);
    await page.locator('td').filter({ hasText: phone }).first().click();
    await page.getByRole('button', { name: 'Call Lead' }).click();
    await page.waitForTimeout(700);
    const discovery = await page.evaluate(() => ({
      text: (document.body.innerText || '').split(/\n/).map((x) => x.trim()).filter(Boolean).slice(-130),
      controls: Array.from(document.querySelectorAll('button, input, select, textarea')).map((el) => ({
        tag: el.tagName.toLowerCase(), text: (el.innerText || el.value || el.placeholder || '').trim(),
        type: el.type || '', name: el.name || '', id: el.id || '', className: el.className || '',
      })).filter((x) => /average|mild|hot|sale|no.answer|guidence|churn|not.required|summer|demo|parent|denied|price|reference|feedback|busy|dead|call|note|save|cancel|follow/i.test(`${x.text} ${x.name} ${x.id}`) && x.tag !== 'select'),
      statusElements: Array.from(document.querySelectorAll('*')).filter((el) => ['AVERAGE','MILD','HOT','SALE','NO_ANSWER','GUIDENCE','CHURN_NO_ANSWER','CHURN_NOT_INTERESTED','NOT_REQUIRED_NOW','SUMMER','DEMO ALIGNED','NOT_A_PARENT','DENIED_ENQUIRY','SALE_DAY','PRICE_ISSUE','REFERENCE','FEEDBACK','N/A','ALREADY_SALE','BUSY','DEAD'].includes((el.textContent || '').trim())).map((el) => ({ tag: el.tagName.toLowerCase(), text: el.textContent.trim(), className: el.className || '', id: el.id || '', type: el.getAttribute('type') || '' })),
      statusContainer: Array.from(document.querySelectorAll('*')).filter((el) => (el.textContent || '').includes('AVERAGE MILD HOT SALE NO_ANSWER') && (el.textContent || '').includes('ALREADY_SALE BUSY DEAD')).map((el) => el.outerHTML).sort((a, b) => a.length - b.length)[0],
    }));
    console.log(JSON.stringify({ statusElements: discovery.statusElements, statusContainer: discovery.statusContainer }, null, 2));
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
