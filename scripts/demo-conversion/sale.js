const { chromium } = require('playwright');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');
const { OUT, devCrmConfig } = require('./lib');

const TRACKS = { 63: '50', 38: '40', 103: '109', 106: '114', 59: '96' };

async function createSale(browser, phone, pkg, cc = '91') {
  const cfg = devCrmConfig({ leadPhone: phone, leadSearch: phone, parentName: 'Test automation', childName: 'QA Child' });
  cfg.package1 = { value: '9', quantity: '1', price: '2000' };
  cfg.package2 = { value: String(pkg), trackValue: TRACKS[pkg] || '', quantity: '10', price: '2000' };
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const crm = new DevCrmSalePage(page, cfg);
  try {
    await crm.login();
    await crm.gotoLeadTab(process.env.CRM_TAB || '/admin/lead?show=20');
    const cell = await crm.searchPhoneOnCurrentTab(phone, [phone]);
    if (!cell) throw new Error(`Lead ${phone} not in My Leads`);
    const rows = page.locator('table tbody tr').filter({ hasText: phone });
    const texts = (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    console.log('leads', texts.map((t) => t.slice(0, 60)));
    const idx = texts.findIndex((t) => new RegExp(`^\\+?${cc} ${phone}`).test(t));
    if (idx < 0) throw new Error(`Lead ${cc} ${phone} not found`);
    await rows.nth(idx).locator('td, a, button').filter({ hasText: phone }).first().click();
    await page.waitForTimeout(1500);
    await crm.startSaleCall();
    if (!cfg.package2.trackValue) {
      await page.locator('select[wire\\:model="packageRows.0.package_id"]').selectOption(String(pkg));
      await page.waitForTimeout(2500);
      cfg.package2.trackValue = await page.evaluate(() => {
        const s = document.querySelector('select[wire\\:model\\.defer="packageRows.0.track"]');
        return s ? ([...s.options].find((o) => o.value)?.value || '') : '';
      });
      console.log('track', cfg.package2.trackValue);
    }
    if (process.env.CRM_TAB) {
      const orig = page.locator.bind(page);
      page.locator = (sel, o) => (sel === '.py-4-none > .fixed' ? orig('#__none__') : orig(sel, o));
    }
    await crm.fillPackagesAndSave();
    await crm.fillShippingAndProceed();
    await page.waitForTimeout(3000);
    if (await page.getByRole('button', { name: 'Proceed' }).isVisible().catch(() => false)) throw new Error('Shipping dialog still open');
    console.log('sale done', phone, pkg);
  } catch (e) {
    await page.screenshot({ path: `${OUT}/sale-fail-${phone}.png`, fullPage: true }).catch(() => {});
    throw e;
  } finally {
    await ctx.close();
  }
}

module.exports = { createSale };

if (require.main === module) {
  (async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
      for (const arg of process.argv.slice(2)) {
        const [phone, pkg, cc] = arg.split(':');
        try { await createSale(browser, phone, pkg, cc || '91'); } catch (e) { console.log('FAIL', phone, e.message.slice(0, 400)); }
      }
    } finally { await browser.close(); }
  })();
}
