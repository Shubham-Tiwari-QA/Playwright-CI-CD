process.env.DEMO_RANGE = 'January 1, 2025 - December 31, 2026';
const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');

(async () => {
  const browser = await L.launch();
  try {
    const phones = process.argv.slice(2);
    const page = await L.openAdmin(browser);
    for (const p of phones) {
      const d = (await L.readDemos(page, `search=${p}`)).filter((x) => x.phone === p);
      console.log('DEMOS', p, d.map((x) => `${x.id}/${x.cc}/${x.pkg}/${x.status}/${x.teacherId}/${x.agent}/${x.created.slice(0, 10)}/c${x.converted}`).join(' ; ') || 'none');
    }
    const cp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const crm = new DevCrmSalePage(cp, L.crmConfig('https://newcrm.classmonitor.com'));
    await crm.login();
    for (const tab of ['/admin/lead?show=20', '/admin/lead/leadbank?show=20', '/admin/lead/assigned?show=20', '/admin/lead/followup?show=20', '/admin/lead/leadVisits?visit=true&show=20']) {
      await crm.gotoLeadTab(tab);
      for (const p of phones) {
        const c = await crm.searchPhoneOnCurrentTab(p, [p]);
        if (c) console.log('CRM', tab, (await cp.locator('table tbody tr').filter({ hasText: p }).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').slice(0, 140)));
      }
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
