#!/usr/bin/env node
/* Saves one QA call-history entry for every status on the designated test lead. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { loadEnvFile } = require('../utils/helpers');
loadEnvFile(path.join(__dirname, '..', '.env'));

const base = 'https://crm2.classmonitor.com';
const phone = '7319585883';
const statuses = [
  ['average', 'AVERAGE'], ['mild', 'MILD'], ['hot', 'HOT'], ['SALE', 'SALE'], ['no_answer', 'NO_ANSWER'],
  ['guidence', 'GUIDENCE'], ['Churn_No_Answer', 'CHURN_NO_ANSWER'], ['Churn_Not_Interested', 'CHURN_NOT_INTERESTED'],
  ['Not_Required_Now', 'NOT_REQUIRED_NOW'], ['SUMMER', 'SUMMER'], ['Demo Aligned', 'DEMO ALIGNED'],
  ['Not_A_Parent', 'NOT_A_PARENT'], ['Denied_Enquiry', 'DENIED_ENQUIRY'], ['sale_day', 'SALE_DAY'],
  ['price_issue', 'PRICE_ISSUE'], ['reference', 'REFERENCE'], ['feedback', 'FEEDBACK'], ['N/A', 'N/A'],
  ['already_sale', 'ALREADY_SALE'], ['busy', 'BUSY'], ['dead', 'DEAD'],
];

async function openPanel(page) {
  await page.goto(`${base}/admin/lead/leadbank?show=20`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByRole('textbox', { name: 'Search name or phone' }).fill(phone);
  await page.getByRole('textbox', { name: 'Search name or phone' }).press('Enter');
  await page.waitForTimeout(900);
  await page.getByRole('cell', { name: phone }).click();
  await page.getByRole('button', { name: 'Call Lead' }).click();
  const panel = page.locator('#frmcalllead');
  await panel.waitFor({ state: 'visible', timeout: 15000 });
  return panel;
}

async function main() {
  const email = process.env.CRM2_TEST_USERNAME || process.env.CRM_USERNAME || process.env.DEVCRM_LOGIN_EMAIL;
  const password = process.env.CRM2_TEST_PASSWORD || process.env.CRM_PASSWORD || process.env.DEVCRM_LOGIN_PASSWORD;
  if (!email || !password) throw new Error('CRM2 test credentials missing.');
  const browser = await chromium.launch({ channel: process.env.DEVCRM_BROWSER_CHANNEL || 'chrome', headless: true });
  const report = { phone, startedAt: new Date().toISOString(), entries: [], requestedStatusLabels: 21, scheduleFollowUp: 'not submitted (would create a follow-up record)' };
  try {
    const page = await browser.newPage();
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: 'Email address' }).fill(email);
    await page.getByRole('textbox', { name: 'Password' }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(/\/admin\//, { timeout: 45000 });

    let panel;

    for (const [uiText, status] of statuses) {
      try {
        panel = await openPanel(page);
        const control = panel.getByText(uiText, { exact: true });
        await control.click();
        await control.check();
        const duration = panel.locator('input[type="number"]:visible');
        for (let i = 0; i < await duration.count(); i += 1) await duration.nth(i).fill('0');
        const note = `QA status test: ${status}`;
        await panel.locator('#note').fill(note);
        if (status === 'NO_ANSWER' && await panel.locator('#quickNote').count()) {
          await panel.locator('#quickNote').selectOption({ label: 'Not reachable' });
        }
        await panel.locator('button.callSubmit').filter({ hasText: 'Save' }).last().click();
        await page.waitForTimeout(900);
        report.entries.push({ status, saved: !(await panel.isVisible().catch(() => false)), note });
      } catch (error) {
        report.entries.push({ status, saved: false, error: error.message });
      }
    }

    // Leave the designated test lead in the final approved test status.
    panel = await openPanel(page);
    const finalControl = panel.getByText('dead', { exact: true });
    await finalControl.click();
    await finalControl.check();
    await panel.locator('#note').fill('QA final state: DEAD after all-status control test.');
    await panel.locator('button.callSubmit').filter({ hasText: 'Save' }).last().click();
    await page.waitForTimeout(900);
    report.finalState = 'DEAD';
    report.finishedAt = new Date().toISOString();
    report.passed = report.entries.filter((entry) => entry.saved).length;
    report.failed = report.entries.length - report.passed;
    const dir = path.join(__dirname, '..', 'artifacts', 'crm2-call-panel-test');
    fs.mkdirSync(dir, { recursive: true });
    const reportPath = path.join(dir, `call-panel-test-${Date.now()}.json`);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(JSON.stringify({ ...report, reportPath }, null, 2));
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error.stack || error.message); process.exit(1); });
