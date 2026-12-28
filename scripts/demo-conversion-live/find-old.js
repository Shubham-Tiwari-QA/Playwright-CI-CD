process.env.DEMO_RANGE = 'January 1, 2024 - November 27, 2026';
const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');

(async () => {
  const browser = await L.launch();
  try {
    const page = await L.openAdmin(browser);
    const qa = await L.readDemos(page, 'selexecutive=1023');
    console.log('qa old', qa.length);
    for (const d of qa) console.log([d.id, d.cc, d.phone, d.name, d.pkg, d.teacherId, d.agent, d.status, d.created.slice(0, 10), d.converted].join(' | '));
    const t = await L.readDemos(page, 'filterteacher=117');
    L.save('all-old-teacher.json', t);
    console.log('teacher old', t.length);
    for (const d of t.filter((x) => x.status === 'complete' && !x.converted)) console.log('T', [d.id, d.cc, d.phone, d.name, d.pkg, d.agent, d.agentId, d.created.slice(0, 10)].join(' | '));

    const cp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const crm = new DevCrmSalePage(cp, L.crmConfig('https://newcrm.classmonitor.com'));
    await crm.login();
    await crm.gotoLeadTab('/admin/lead?show=20');
    console.log(await cp.evaluate(() => [...document.querySelectorAll('a[href*="/admin/"]')].map((a) => `${a.innerText.trim()} ${a.getAttribute('href')}`).filter((x, i, s) => s.indexOf(x) === i).join('\n')));
    console.log(await cp.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean).slice(0, 60).join(' | ')));
    const phones = [...new Set([...qa, ...t].filter((x) => x.status === 'complete' && !x.converted && x.teacherId === 117).map((x) => x.phone))];
    for (const tab of ['/admin/lead?show=20', '/admin/lead/leadbank?show=20', '/admin/lead/assigned?show=20']) {
      await crm.gotoLeadTab(tab);
      for (const p of phones) {
        if (await crm.searchPhoneOnCurrentTab(p, [p])) console.log('FOUND', tab, (await cp.locator('table tbody tr').filter({ hasText: p }).first().innerText()).replace(/\s+/g, ' ').slice(0, 160));
      }
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
