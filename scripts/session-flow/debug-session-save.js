/* One controlled Stagelearn form submission with post-save verification. */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { loadSessionFlowConfig } = require('../../test-data/sessionFlow');
const { StagelearnAdminSessionPage } = require('../../pages/StagelearnAdminSessionPage');

async function main() {
  const config = loadSessionFlowConfig();
  const sessionId = config.sessionId || '11131';
  const browser = await chromium.launch({ channel: config.browserChannel || 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const admin = new StagelearnAdminSessionPage(page, config);
    await admin.login();
    await page.goto(admin.sessionEditUrl(sessionId), { waitUntil: 'domcontentloaded' });
    const traffic = [];
    page.on('request', (request) => {
      if (new RegExp(`live_class/session/${sessionId}$`).test(request.url())) {
        traffic.push({ type: 'request', method: request.method(), url: request.url() });
      }
    });
    page.on('response', (response) => {
      if (new RegExp(`live_class/session/${sessionId}$`).test(response.url())) {
        traffic.push({ type: 'response', status: response.status(), url: response.url() });
      }
    });
    const field = page.locator('#txtSessionDateTime');
    const before = await field.inputValue();
    const time = new Date(config.sessionDateTime);
    const target = [
      time.getFullYear(),
      String(time.getMonth() + 1).padStart(2, '0'),
      String(time.getDate()).padStart(2, '0'),
    ].join('-') + ` ${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
    await field.fill(target);
    await field.evaluate((el) => {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const validity = await field.evaluate((el) => {
      const form = el.closest('form');
      return {
        formValid: form.checkValidity(),
        invalid: Array.from(form.elements)
          .filter((control) => !control.checkValidity())
          .map((control) => ({ name: control.name, id: control.id, message: control.validationMessage })),
      };
    });
    await field.evaluate((el) => HTMLFormElement.prototype.submit.call(el.closest('form')));
    await page.waitForTimeout(5000);
    const after = await page.locator('#txtSessionDateTime').inputValue().catch(() => 'field unavailable after submit');
    const pageText = await page.locator('body').innerText();
    const result = {
      ok: after === target,
      sessionId,
      before,
      target,
      after,
      currentUrl: page.url(),
      traffic,
      validity,
      notices: pageText.match(/.{0,60}(error|invalid|success|date).{0,120}/ig)?.slice(0, 8) || [],
    };
    fs.writeFileSync(path.join(process.cwd(), 'reports', 'session-save-debug.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 1;
});
