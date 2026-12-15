#!/usr/bin/env node
/*
 * Read-only CRM2 dashboard link audit.
 * Logs in, follows each same-origin dashboard navigation link with GET only,
 * writes a detailed JSON report, and emails the result to EMAIL_TO.
 */
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../utils/helpers');

const root = path.resolve(__dirname, '..');
loadEnvFile(path.join(root, '.env'));

const base = 'https://crm2.classmonitor.com';
const dashboardUrl = `${base}/admin/dashboard`;
const artifactDir = path.join(root, 'artifacts', 'crm2-link-audit');

function required(name) {
  const value = String(process.env[name] || '').trim();
  if (!value) throw new Error(`${name} is required in .env`);
  return value;
}

function esc(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function login(page) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const email = process.env.CRM_USERNAME || process.env.DEVCRM_LOGIN_EMAIL;
  const password = process.env.CRM_PASSWORD || process.env.DEVCRM_LOGIN_PASSWORD;
  await page.locator('#email, input[type="email"]').first().fill(requiredValue(email, 'CRM username'));
  await page.locator('#password, input[type="password"]').first().fill(requiredValue(password, 'CRM password'));
  await page.getByRole('button', { name: /sign in|login|log in/i }).first().click();
  await page.waitForURL(/\/admin\//, { timeout: 45000 });
}

function requiredValue(value, label) {
  if (!String(value || '').trim()) throw new Error(`${label} is missing in .env`);
  return value;
}

async function main() {
  fs.mkdirSync(artifactDir, { recursive: true });
  const username = process.env.CRM_USERNAME || process.env.DEVCRM_LOGIN_EMAIL;
  const password = process.env.CRM_PASSWORD || process.env.DEVCRM_LOGIN_PASSWORD;
  requiredValue(username, 'CRM username');
  requiredValue(password, 'CRM password');

  const browser = await chromium.launch({
    channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  const startedAt = new Date().toISOString();
  let rows = [];
  try {
    const page = await browser.newPage();
    await login(page);
    await page.goto(dashboardUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const links = await page.evaluate((origin) => {
      const seen = new Set();
      return Array.from(document.querySelectorAll('a[href]'))
        .map((a) => ({
          label: (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim() || '(unlabelled)',
          href: a.href,
        }))
        .filter((item) => item.href.startsWith(origin) && !/logout|javascript:|#$/i.test(item.href))
        .filter((item) => !seen.has(item.href) && seen.add(item.href));
    }, base);

    for (const link of links) {
      const started = Date.now();
      try {
        const response = await page.goto(link.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
        const title = await page.title();
        const finalUrl = page.url();
        const text = await page.locator('body').innerText().catch(() => '');
        const redirectedToLogin = /\/login(?:\?|$)/i.test(finalUrl);
        const status = response ? response.status() : 0;
        rows.push({
          label: link.label,
          href: link.href,
          finalUrl,
          status,
          result: !redirectedToLogin && status >= 200 && status < 400 ? 'PASS' : 'FAIL',
          detail: redirectedToLogin ? 'Redirected to login' : title || text.slice(0, 120) || 'Loaded',
          durationMs: Date.now() - started,
        });
      } catch (error) {
        rows.push({ label: link.label, href: link.href, status: 0, result: 'FAIL', detail: error.message, durationMs: Date.now() - started });
      }
    }
  } finally {
    await browser.close();
  }

  const finishedAt = new Date().toISOString();
  const passed = rows.filter((r) => r.result === 'PASS').length;
  const failed = rows.length - passed;
  const report = { target: dashboardUrl, startedAt, finishedAt, total: rows.length, passed, failed, rows };
  const reportPath = path.join(artifactDir, `crm2-link-audit-${startedAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  const recipients = required('EMAIL_TO');
  const from = process.env.EMAIL_FROM || required('SMTP_USER');
  const htmlRows = rows.map((r) => `<tr><td>${esc(r.label)}</td><td>${esc(r.result)}</td><td>${r.status || '-'}</td><td>${esc(r.detail)}</td><td><a href="${esc(r.href)}">Open</a></td></tr>`).join('');
  const transporter = nodemailer.createTransport({
    host: required('SMTP_HOST'),
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_PORT || '465') === '465',
    auth: { user: required('SMTP_USER'), pass: required('SMTP_PASS') },
    tls: { rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED).toLowerCase() !== 'false' },
  });
  const mail = await transporter.sendMail({
    from,
    to: recipients,
    subject: `CRM2 dashboard link audit — ${passed}/${rows.length} passed`,
    text: `CRM2 link audit complete. Passed: ${passed}; Failed: ${failed}; Report: ${reportPath}`,
    html: `<h2>CRM2 dashboard link audit</h2><p>Target: <a href="${dashboardUrl}">${dashboardUrl}</a></p><p><b>Passed:</b> ${passed} &nbsp; <b>Failed:</b> ${failed} &nbsp; <b>Total:</b> ${rows.length}</p><table border="1" cellpadding="6" cellspacing="0"><thead><tr><th>Tab</th><th>Result</th><th>HTTP</th><th>Detail</th><th>Link</th></tr></thead><tbody>${htmlRows}</tbody></table>`,
    attachments: [{ filename: path.basename(reportPath), path: reportPath }],
  });
  console.log(JSON.stringify({ ...report, reportPath, email: { to: recipients, messageId: mail.messageId } }, null, 2));
}

main().catch((error) => { console.error(error.stack || error.message); process.exit(1); });
