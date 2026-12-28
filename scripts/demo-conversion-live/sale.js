const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');

const TRACKS = { 52: '402', 82: '92', 109: '449' };

async function createSale(browser, phone, pkg, cc = '91') {
  const cfg = L.crmConfig('https://newcrm.classmonitor.com', { leadPhone: phone, leadSearch: phone, parentName: 'Test automation', childName: 'Child automation' });
  cfg.package1 = { value: process.env.PKG1 || '9', quantity: '1', price: '1000' };
  cfg.package2 = { value: String(pkg), trackValue: TRACKS[pkg] || '', quantity: '10', price: '1000' };
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const crm = new DevCrmSalePage(page, cfg);
  try {
    await crm.login();
    await crm.gotoLeadTab('/admin/lead?show=20');
    if (!(await crm.searchPhoneOnCurrentTab(phone, [phone]))) throw new Error(`Lead ${phone} not in My Leads`);
    const rows = page.locator('table tbody tr').filter({ hasText: phone });
    const texts = (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    console.log('leads', texts.map((t) => t.slice(0, 70)));
    const idx = texts.findIndex((t) => new RegExp(`^\\+?${cc} ${phone}`).test(t));
    if (idx < 0) throw new Error(`Lead ${cc} ${phone} not found`);
    if (!/^\+?\d+ \d+ test\b.*demo_shubham_tiwari_qa/i.test(texts[idx])) throw new Error('Refusing non-test lead');
    if (/\bSale$/.test(texts[idx]) && !String(process.env.ALLOW_RESALE || '').split(',').includes(phone)) throw new Error('Lead already has a sale');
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
      await page.locator('select[wire\\:model="packageRows.0.package_id"]').selectOption(cfg.package1.value);
      await page.waitForTimeout(2500);
    }
    const orig = page.locator.bind(page);
    page.locator = (sel, o) => (sel === '.py-4-none > .fixed' ? orig('#__none__') : orig(sel, o));
    await crm.fillPackagesAndSave();
    await crm.fillShippingAndProceed();
    await page.waitForTimeout(3000);
    if (await page.getByRole('button', { name: 'Proceed' }).isVisible().catch(() => false)) throw new Error('Shipping dialog still open');
    console.log('sale done', cc, phone, pkg);
  } catch (e) {
    await page.screenshot({ path: `${L.OUT}/sale-fail-${phone}.png`, fullPage: true }).catch(() => {});
    throw e;
  } finally { await ctx.close(); }
}

(async () => {
  const browser = await L.launch();
  try {
    for (const arg of process.argv.slice(2)) {
      const [phone, pkg, cc] = arg.split(':');
      try { await createSale(browser, phone, pkg, cc || '91'); } catch (e) { console.log('FAIL', arg, e.message.slice(0, 400)); }
    }
  } finally { await browser.close(); }
})();
