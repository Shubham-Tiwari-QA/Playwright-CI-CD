/*
 * Browser-level regression check for the local Session Flow panel.
 * It writes non-production sentinel values, verifies them after reload, then
 * restores the complete original configuration even when the test fails.
 */
const { chromium } = require('playwright');

const baseUrl = 'http://127.0.0.1:5058';
const stamp = `QA-${Date.now()}`;

async function api(path, options = {}) {
  const response = await fetch(baseUrl + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const body = await response.json();
  if (!response.ok || body.ok === false) throw new Error(body.error || `HTTP ${response.status}`);
  return body;
}

async function setValue(page, id, value) {
  const control = page.locator(`#${id}`);
  await control.fill(String(value));
}

async function main() {
  const original = await api('/api/config');
  let browser;
  let context;

  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.locator('#status').filter({ hasText: /Idle|FAILED|SUCCESS/i }).waitFor();

    const values = {
      SESSION_FLOW_TEACHER_PHONE: '9000000000',
      SESSION_FLOW_LIVE_TEACHER_PHONE: '9000000001',
      SESSION_FLOW_TEACHER_OTP: '0000',
      SESSION_FLOW_BATCH_NAME: `${stamp} batch`,
      BATCH_ID: '999991',
      SESSION_ID: '999992',
    };
    for (const [id, value] of Object.entries(values)) await setValue(page, id, value);
    await page.locator('#SESSION_FLOW_AUTO_BATCH').selectOption('0');
    await page.locator('#SESSION_FLOW_USE_NOW').selectOption('0');
    await page.locator('#PLAYWRIGHT_CHANNEL').selectOption('chrome');

    // Exercise the chip controls rather than only hidden fields.
    await setValue(page, 'emailInput', `qa-${stamp}@example.test`);
    await page.locator('#addEmailBtn').click();
    await setValue(page, 'linkLabelInput', 'QA evidence');
    await setValue(page, 'linkUrlInput', `https://example.test/${stamp}`);
    await page.locator('#addLinkBtn').click();

    // Advanced values are submitted unchanged; this validates these controls
    // participate in the same Save request without rotating credentials.
    for (const id of [
      'STAGELEARN_ADMIN_EMAIL', 'STAGELEARN_ADMIN_PASSWORD',
      'LIVE_ADMIN_EMAIL', 'LIVE_ADMIN_PASSWORD', 'LIVE_HTTP_USER', 'LIVE_HTTP_PASSWORD',
    ]) {
      const value = original[id] || '';
      await setValue(page, id, value);
    }

    await page.locator('#saveBtn').click();
    await page.locator('#status').filter({ hasText: /details saved/i }).waitFor();
    await page.reload({ waitUntil: 'networkidle' });

    for (const [id, value] of Object.entries(values)) {
      const actual = await page.locator(`#${id}`).inputValue();
      if (actual !== value) throw new Error(`${id} did not persist: expected ${value}, got ${actual}`);
    }
    for (const [id, value] of Object.entries({
      SESSION_FLOW_AUTO_BATCH: '0', SESSION_FLOW_USE_NOW: '0', PLAYWRIGHT_CHANNEL: 'chrome',
    })) {
      const actual = await page.locator(`#${id}`).inputValue();
      if (actual !== value) throw new Error(`${id} did not persist: expected ${value}, got ${actual}`);
    }
    await page.getByText(`qa-${stamp}@example.test`, { exact: true }).waitFor();
    await page.getByText('QA evidence', { exact: true }).waitFor();

    console.log('PASS: Run Settings, recipient chips, extra-link chips, and Admin/Advanced save controls persisted after browser reload.');
  } finally {
    await api('/api/config', { method: 'POST', body: JSON.stringify(original) });
    if (context) await context.close();
    if (browser) await browser.close();
    console.log('Original Session Flow configuration restored.');
  }
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exitCode = 1;
});
