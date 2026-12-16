const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { loadSessionFlowConfig } = require('../../test-data/sessionFlow');
const { loginAsTeacher } = require('../../tests/helpers/auth');
const { openBatches, openBatchById, verifySessionOnBatch } = require('../../tests/helpers/portal');

async function main() {
  const config = loadSessionFlowConfig();
  const browser = await chromium.launch({ channel: config.browserChannel || 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const batchesLink = await loginAsTeacher(page, { phone: config.teacherPhone, otp: config.teacherOtp });
    await openBatches(page, batchesLink);
    await openBatchById(page, '773');
    const card = await verifySessionOnBatch(page, '11135');
    const controls = await card.locator('button, a').evaluateAll((els) => els.map((el) => ({
      text: (el.innerText || '').trim(), type: el.getAttribute('type'), href: el.getAttribute('href'),
      onclick: el.getAttribute('onclick'), className: el.className, disabled: el.hasAttribute('disabled'),
    })));
    const result = { cardText: (await card.innerText()).replace(/\s+/g, ' ').trim(), controls };
    fs.writeFileSync(path.join(process.cwd(), 'reports', 'end-session-control.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });
