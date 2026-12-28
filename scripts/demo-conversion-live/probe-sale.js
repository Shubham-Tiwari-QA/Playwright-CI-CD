const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');

(async () => {
  const browser = await L.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const crm = new DevCrmSalePage(page, L.crmConfig('https://newcrm.classmonitor.com'));
  await crm.login();
  await crm.gotoLeadTab('/admin/lead/leadbank?show=20');
  for (const p of ['8109650953', '8080808080']) {
    const c = await crm.searchPhoneOnCurrentTab(p, [p]);
    console.log(p, c ? (await page.locator('table tbody tr').filter({ hasText: p }).first().innerText()).replace(/\s+/g, ' ').slice(0, 200) : 'not found');
  }
  await crm.gotoLeadTab('/admin/lead?show=20');
  await (await crm.searchPhoneOnCurrentTab('8600000000', ['8600000000'])).click();
  await page.waitForTimeout(2000);
  try { await crm.startSaleCall(); } catch (e) { console.log('startSale', e.message.slice(0, 200)); await page.screenshot({ path: `${L.OUT}/sale.png`, fullPage: true }); }
  const dump = () => page.evaluate(() => [...document.querySelectorAll('select,input,textarea,button')].filter((e) => e.offsetParent).map((e) => {
    const w = [...e.attributes].filter((a) => a.name.startsWith('wire:')).map((a) => `${a.name}=${a.value}`).join(' ');
    const o = e.tagName === 'SELECT' && /packageRows/.test(w) ? [...e.options].map((x) => `${x.value}:${x.textContent.trim()}`).join('|') : '';
    return `${e.tagName} ${e.type || ''} ${e.name || ''} ${e.placeholder || ''} ${w} ${e.tagName === 'BUTTON' ? e.innerText.trim() : ''} ${o}`;
  }).filter((s) => !/leadStartTime|selectedDays|leadsource|leadphase|leadstage|leadfrequency/.test(s)));
  console.log((await dump()).join('\n'));
  const sel = page.locator('select[wire\\:model="packageRows.0.package_id"]');
  if (await sel.count()) for (const p of ['52', '82', '109']) {
    await sel.selectOption(p).catch((e) => console.log('no', p));
    await page.waitForTimeout(2500);
    console.log(p, (await dump()).filter((s) => /track/i.test(s)).join(' ; '));
  }
  await page.screenshot({ path: `${L.OUT}/sale.png`, fullPage: true });
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
