const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');
const phones = ['8640000000', '8650000000', '8660000000'];
(async () => {
  const browser = await L.launch();
  try {
    const cp = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const crm = new DevCrmSalePage(cp, L.crmConfig('https://newcrm.classmonitor.com'));
    await crm.login();
    const page = await L.openAdmin(browser);
    const out = [];
    for (const p of phones) {
      await crm.gotoLeadTab('/admin/lead?show=20');
      const c = await crm.searchPhoneOnCurrentTab(p, [p]);
      const leads = c ? (await cp.locator('table tbody tr').filter({ hasText: p }).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()) : [];
      console.log('CRM', p, leads);
      if (c) {
        await c.click();
        await cp.waitForTimeout(2500);
        await cp.screenshot({ path: `${L.OUT}/crm-${p}.png`, fullPage: true });
        const txt = (await cp.locator('body').innerText()).replace(/\s+/g, ' ');
        const i = txt.indexOf(p);
        console.log('DETAIL', txt.slice(Math.max(0, i - 200), i + 900));
      }
      const reqs = (await L.readRequests(page, p)).filter((r) => r.phone.includes(p));
      const demos = (await L.readDemos(page, `search=${p}`)).filter((d) => d.phone === p);
      console.log('REQ', JSON.stringify(reqs));
      console.log('DEMO', JSON.stringify(demos));
      out.push({ p, leads, reqs, demos });
    }
    L.save('test7-recheck.json', out);
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
