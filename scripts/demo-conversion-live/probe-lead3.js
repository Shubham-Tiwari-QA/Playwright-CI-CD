const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');
(async () => {
  const browser = await L.launch();
  try {
    const cp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const crm = new DevCrmSalePage(cp, L.crmConfig('https://newcrm.classmonitor.com'));
    await crm.login();
    await crm.gotoLeadTab('/admin/lead');
    await cp.waitForTimeout(2000);
    console.log(await cp.evaluate(() => [...document.querySelectorAll('select,input[type=text],input[type=date]')].map((e) => `${e.id || e.name}=${e.value}`).join(' | ')));
    for (const p of process.argv.slice(2)) {
      await crm.gotoLeadTab('/admin/lead/leadbank');
      await cp.waitForTimeout(2000);
      const box = cp.getByPlaceholder('Search name or phone');
      await box.fill(p);
      await box.press('Enter');
      await cp.waitForFunction((x) => { const t = document.querySelector('table tbody').innerText; return t.includes(x) || /No leads/i.test(t); }, p, { timeout: 40000 }).catch(() => {});
      await cp.waitForTimeout(1000);
      console.log('BANK', p, (await cp.locator('table tbody tr').allInnerTexts()).slice(0, 2).map((t) => t.replace(/\s+/g, ' ').slice(0, 220)));
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
