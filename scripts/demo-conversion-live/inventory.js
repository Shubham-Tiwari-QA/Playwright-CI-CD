const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');
const { DemoPage } = require('../../pages/DemoPage');
const { DemoAssignPage } = require('../../pages/DemoAssignPage');

(async () => {
  const browser = await L.launch();
  try {
    const cp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const crm = new DevCrmSalePage(cp, L.crmConfig('https://newcrm.classmonitor.com'));
    await crm.login();
    await crm.gotoLeadTab('/admin/lead?show=200');
    await cp.waitForTimeout(3000);
    console.log((await cp.locator('body').innerText()).match(/Showing[^\n]*/)?.[0]);
    const leads = await cp.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
    L.save('crm-leads.json', leads);
    console.log('leads', leads.length);
    for (const l of leads) console.log(l.slice(0, 110));
    for (const p of process.argv.slice(2)) {
      const c = await crm.searchPhoneOnCurrentTab(p, [p]);
      console.log('SEARCH', p, c ? (await cp.locator('table tbody tr').filter({ hasText: p }).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').slice(0, 120)) : 'none');
    }
    if (process.env.ONLY_CRM) return;

    const dp = await L.newPage(browser);
    const demo = new DemoPage(dp);
    await demo.goto(`${L.BASE}/demo`);
    const pk = await demo.listPackageOptions();
    console.log('demo pkgs', pk.map((o) => `${o.value}:${o.text}`).join(' | '));
    console.log('exec', await demo.executive.evaluate((s) => [...s.options].filter((o) => /shubham/i.test(o.textContent)).map((o) => o.value)));

    const page = await L.openAdmin(browser);
    const assign = new DemoAssignPage(page, { adminBaseUrl: L.BASE });
    for (const id of ['52', '82', '109', '18']) {
      const t = await assign.listTeachersForPackage(id);
      console.log('teachers', id, t.length, t.filter((x) => /test/i.test(x.name || x.display_name || '')).map((x) => `${x.id}:${x.name}`));
    }
    const agent = await L.readDemos(page, 'selexecutive=1023');
    L.save('agent-demos.json', agent);
    for (const d of agent) console.log([d.id, d.cc, d.phone, d.pkg, d.teacherId, d.status, d.sched, d.converted].join(' | '));
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
