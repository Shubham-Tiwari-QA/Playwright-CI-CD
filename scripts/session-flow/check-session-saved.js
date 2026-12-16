/* Read-only confirmation of the actual Session Date Time stored by Stagelearn. */
const { chromium } = require('playwright');
const { loadSessionFlowConfig } = require('../../test-data/sessionFlow');
const { StagelearnAdminSessionPage } = require('../../pages/StagelearnAdminSessionPage');

async function main() {
  const config = loadSessionFlowConfig();
  const browser = await chromium.launch({ channel: config.browserChannel || 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const admin = new StagelearnAdminSessionPage(page, config);
    await admin.login();
    await page.goto(admin.sessionEditUrl('11131'), { waitUntil: 'domcontentloaded' });
    const value = await page.getByRole('textbox', { name: /Session Date Time/i }).inputValue();
    const form = await page.locator('#txtSessionDateTime').evaluate((field) => {
      const el = field.closest('form');
      return ({
      action: el.action,
      method: el.method,
      dateField: field.outerHTML,
      updateControl: Array.from(el.querySelectorAll('button,input[type="submit"]'))
        .find((node) => /Update Session/i.test(node.textContent || node.value || ''))?.outerHTML || '',
      });
    });
    const picker = await page.evaluate(() => ({
      jquery: !!window.jQuery,
      datetimepicker: !!(window.jQuery && window.jQuery.fn && window.jQuery.fn.datetimepicker),
      names: Array.from(document.querySelector('#txtSessionDateTime')?.closest('form')?.elements || [])
        .map((el) => ({ name: el.name, id: el.id, type: el.type, value: el.value }))
        .filter((el) => el.name || el.id),
    }));
    console.log(JSON.stringify({ ok: true, sessionId: '11131', savedSessionDateTime: value, form, picker }));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 1;
});
