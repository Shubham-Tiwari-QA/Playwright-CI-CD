const { chromium } = require('playwright');
const { loadSessionFlowConfig } = require('../../test-data/sessionFlow');
const { loginAsTeacher } = require('../../tests/helpers/auth');
const { openBatches, verifySessionOnBatch, dismissSweetOverlay, dismissNonPendingOk } = require('../../tests/helpers/portal');

async function main() {
  const config = loadSessionFlowConfig();
  const batchId = process.env.SESSION_FLOW_END_BATCH_ID || config.batchId;
  const sessionId = process.env.SESSION_FLOW_END_SESSION_ID || config.sessionId;
  if (!batchId || !sessionId) throw new Error('Choose both Batch ID and Session ID before ending a session.');
  const browser = await chromium.launch({ channel: config.browserChannel || 'chrome', headless: false });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, ...(config.httpCredentials ? { httpCredentials: config.httpCredentials } : {}) });
    const page = await context.newPage();
    const batchesLink = await loginAsTeacher(page, { phone: config.teacherPhone, otp: config.teacherOtp });
    await openBatches(page, batchesLink);
    await page.goto(`${config.teacherBaseUrl}/batch/${batchId}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    await dismissSweetOverlay(page);
    const card = await verifySessionOnBatch(page, sessionId);
    const end = card.getByRole('button', { name: /End (Session|Class|Meeting|Live Session)/i })
      .or(card.getByRole('link', { name: /End (Session|Class|Meeting|Live Session)/i }))
      .or(card.locator('button, a').filter({ hasText: /End (Session|Class|Meeting|Live Session)/i })).first();
    if (!(await end.isVisible().catch(() => false))) throw new Error(`End Session is unavailable for session ${sessionId}.`);
    await end.click();
    await page.waitForTimeout(2000);
    await dismissNonPendingOk(page);
    await dismissSweetOverlay(page);
    await page.goto(`${config.teacherBaseUrl}/batch/${batchId}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    const refreshed = await verifySessionOnBatch(page, sessionId);
    const text = (await refreshed.innerText()).replace(/\s+/g, ' ').trim();
    if (/\bongoing\b/i.test(text)) throw new Error(`Session ${sessionId} is still ongoing after End Class action.`);
    console.log(`SUCCESS: Teacher session ended and verified · batch ${batchId} · session ${sessionId}`);
    await context.close();
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(`ERROR: ${error.message}`); process.exitCode = 1; });
