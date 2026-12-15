#!/usr/bin/env node
/* Read-only audit of one existing CRM2 test lead and its detail controls. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../utils/helpers');

const root = path.resolve(__dirname, '..');
loadEnvFile(path.join(root, '.env'));
const base = 'https://crm2.classmonitor.com';

function credential(primary, fallback) {
  return String(process.env[primary] || process.env[fallback] || '').trim();
}

async function main() {
  const email = credential('CRM_USERNAME', 'DEVCRM_LOGIN_EMAIL');
  const password = credential('CRM_PASSWORD', 'DEVCRM_LOGIN_PASSWORD');
  if (!email || !password) throw new Error('CRM credentials missing from .env');
  const browser = await chromium.launch({ channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('#email, input[type="email"]').first().fill(email);
    await page.locator('#password, input[type="password"]').first().fill(password);
    await page.getByRole('button', { name: /sign in|login|log in/i }).first().click();
    await page.waitForURL(/\/admin\//, { timeout: 45000 });
    await page.goto(`${base}/admin/lead?show=20`, { waitUntil: 'domcontentloaded', timeout: 60000 });

    const candidate = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('tbody tr'));
      const testRow = rows.find((row) => /\btest\b|qa|automation/i.test(row.innerText || '')) || rows[0];
      if (!testRow) return null;
      const links = Array.from(testRow.querySelectorAll('a[href]')).map((a) => ({ text: (a.innerText || '').trim(), href: a.href }));
      const controls = Array.from(testRow.querySelectorAll('a, button, input, [role="button"]')).map((el) => ({
        tag: el.tagName.toLowerCase(), text: (el.innerText || el.value || '').replace(/\s+/g, ' ').trim(),
        href: el.href || '', id: el.id || '', classes: el.className || '',
        data: Array.from(el.attributes).filter((a) => a.name.startsWith('data-')).map((a) => [a.name, a.value]),
      }));
      return {
        text: (testRow.innerText || '').replace(/\s+/g, ' ').trim(), links, controls,
        leadId: testRow.getAttribute('data-lid') || '',
        rowAttributes: Array.from(testRow.attributes).map((a) => [a.name, a.value]),
        rowHtml: testRow.outerHTML.slice(0, 12000),
      };
    });
    if (!candidate) throw new Error('No lead row found in My Leads.');
    const detail = candidate.links.find((link) => /\/admin\/lead\//.test(link.href) && !/\/edit/.test(link.href));
    if (detail) {
      await page.goto(detail.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    } else {
      await page.locator(`.show-lead-detail[data-lid="${candidate.leadId}"]`).first().click();
      await page.waitForTimeout(1200);
    }
    const report = await page.evaluate((selected) => ({
      selectedLeadRow: selected,
      detailUrl: location.href,
      title: document.title,
      detailLines: (document.body.innerText || '').split(/\n/).map((x) => x.trim()).filter(Boolean).slice(0, 160),
      controls: Array.from(document.querySelectorAll('a, button, input[type="button"], input[type="submit"]')).map((el) => ({
        label: (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(),
        tag: el.tagName.toLowerCase(), href: el.href || '', type: el.type || '',
        risk: /delete|remove|save|submit|update|call|sale|assign|status|close/i.test(`${el.innerText} ${el.value} ${el.href}`) ? 'state-changing-or-unknown' : 'read-only-or-navigation',
      })).filter((x) => x.label || x.href),
    }), candidate.text);
    const outDir = path.join(root, 'artifacts', 'crm2-test-lead-audit');
    fs.mkdirSync(outDir, { recursive: true });
    const reportPath = path.join(outDir, `test-lead-audit-${Date.now()}.json`);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(JSON.stringify({ ...report, reportPath }, null, 2));
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error.stack || error.message); process.exit(1); });
