const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');

(async () => {
  const browser = await L.launch();
  for (const base of process.argv.slice(2)) {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
    const crm = new DevCrmSalePage(page, L.crmConfig(base));
    try {
      await crm.login();
      console.log(base, 'login ok', page.url());
      await crm.gotoLeadTab('/admin/lead?show=50');
      await page.waitForTimeout(3000);
      const body = await page.locator('body').innerText();
      console.log(body.match(/Showing[^\n]*/)?.[0]);
      console.log(await page.evaluate(() => [...document.querySelectorAll('table tbody tr')].slice(0, 25).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 150)).join('\n')));
      for (const p of ['8600000000', '8109650953', '9117713482', '8080808080', '8600010000']) {
        const c = await crm.searchPhoneOnCurrentTab(p, [p]);
        console.log(p, c ? (await page.locator('table tbody tr').filter({ hasText: p }).first().innerText()).replace(/\s+/g, ' ').slice(0, 150) : 'not in my leads');
      }
    } catch (e) { console.log(base, 'ERR', e.message.slice(0, 200)); }
    await page.context().close();
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
