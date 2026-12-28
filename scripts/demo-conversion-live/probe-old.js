process.env.DEMO_RANGE = 'January 1, 2026 - November 27, 2026';
const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');

(async () => {
  const browser = await L.launch();
  const page = await L.openAdmin(browser);
  const demos = (await L.readDemos(page, 'filterteacher=117')).filter((d) => d.status === 'complete' && !d.converted);
  L.save('old-test-teacher-demos.json', demos);
  for (const d of demos) console.log([d.id, d.cc, d.phone, d.name, d.pkg, d.pkgName, d.agent, d.created].join(' | '));

  const cp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const crm = new DevCrmSalePage(cp, L.crmConfig('https://newcrm.classmonitor.com'));
  await crm.login();
  const phones = [...new Set(demos.map((d) => d.phone))].slice(0, 15);
  for (const tab of ['/admin/lead?show=20', '/admin/lead/leadbank?show=20', '/admin/lead/assigned?show=20']) {
    await crm.gotoLeadTab(tab);
    for (const p of phones) {
      const c = await crm.searchPhoneOnCurrentTab(p, [p]);
      if (c) console.log('FOUND', tab, (await cp.locator('table tbody tr').filter({ hasText: p }).first().innerText()).replace(/\s+/g, ' ').slice(0, 200));
    }
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
