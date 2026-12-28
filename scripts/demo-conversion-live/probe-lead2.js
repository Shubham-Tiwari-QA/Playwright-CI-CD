const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');
(async () => {
  const browser = await L.launch();
  try {
    const cp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const crm = new DevCrmSalePage(cp, L.crmConfig('https://newcrm.classmonitor.com'));
    await crm.login();
    for (const tab of ['/admin/lead/leadbank', '/admin/lead/assigned', '/admin/lead/log']) {
      await crm.gotoLeadTab(tab);
      await cp.waitForTimeout(2000);
      if (tab.endsWith('assigned')) { await cp.locator('select[wire\\:model="executive"], #executive').first().selectOption('all', { force: true }); await cp.waitForTimeout(4000); }
      for (const p of process.argv.slice(2)) {
        const box = cp.getByPlaceholder('Search name or phone');
        await box.fill(p);
        await box.press('Enter');
        await cp.waitForTimeout(7000);
        const rows = await cp.locator('table tbody tr').allInnerTexts();
        console.log(tab, p, rows.slice(0, 2).map((t) => t.replace(/\s+/g, ' ').slice(0, 200)), rows.length);
      }
    }
    await crm.gotoLeadTab('/admin/lead/create');
    console.log(await cp.evaluate(() => {
      const f = document.querySelector('[name=phone]').form;
      return { action: f.action, html: f.innerText.replace(/\s+/g, ' ').slice(-500), cc: f.country_code.value, status: [...f.leadstatus.options].map((o) => o.value + ':' + o.text).join(','), qa: [...f.assigned_to.options].filter((o) => /shubham/i.test(o.text)).map((o) => o.value + ':' + o.text), req: [...f.elements].filter((e) => e.required).map((e) => e.name), assign: f.assign.checked, call: f.call_date.outerHTML, btns: [...f.querySelectorAll('button,input[type=submit]')].map((b) => b.innerText || b.value) };
    }));
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
