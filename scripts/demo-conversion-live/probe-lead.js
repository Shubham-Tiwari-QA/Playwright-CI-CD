const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');
(async () => {
  const browser = await L.launch();
  try {
    const cp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const crm = new DevCrmSalePage(cp, L.crmConfig('https://newcrm.classmonitor.com'));
    await crm.login();
    for (const tab of ['/admin/lead/leadbank', '/admin/lead/assigned', '/admin/dnd', '/admin/lead/log', '/admin/lead/create']) {
      await crm.gotoLeadTab(tab);
      await cp.waitForTimeout(2000);
      const info = await cp.evaluate(() => ({
        inputs: [...document.querySelectorAll('input,select,textarea')].filter((e) => e.type !== 'hidden').map((e) => `${e.tagName}:${e.type}:${e.name || e.id}:${e.placeholder || ''}:${[...e.attributes].filter((a) => a.name.startsWith('wire:model')).map((a) => a.value).join()}`),
        selects: [...document.querySelectorAll('select')].map((s) => `${s.name || s.id}=${[...s.options].slice(0, 12).map((o) => o.value + ':' + o.text.trim()).join(',')}`),
        rows: [...document.querySelectorAll('table tbody tr')].slice(0, 3).map((r) => r.innerText.replace(/\s+/g, ' ').slice(0, 120)),
        text: (document.querySelector('main') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 600),
      }));
      console.log('\n==', tab, JSON.stringify(info, null, 1));
      for (const p of process.argv.slice(2)) {
        const box = cp.locator('input[type=search], input[placeholder*="earch" i]').first();
        if (tab.endsWith('create') || !(await box.count())) break;
        await box.fill(p);
        await box.press('Enter');
        await cp.waitForTimeout(3000);
        const hit = await cp.locator('table tbody tr').filter({ hasText: p }).allInnerTexts();
        console.log('hit', p, hit.map((t) => t.replace(/\s+/g, ' ').slice(0, 160)));
      }
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
