const L = require('./lib');
const { DevCrmSalePage } = require('../../pages/DevCrmSalePage');
(async () => {
  const phone = process.argv[2];
  if (phone !== '9696956566') throw new Error('unexpected phone');
  const browser = await L.launch();
  try {
    const cp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const crm = new DevCrmSalePage(cp, L.crmConfig('https://newcrm.classmonitor.com'));
    await crm.login();
    await crm.gotoLeadTab('/admin/lead/create');
    const f = cp.locator('form').filter({ has: cp.locator('[name=phone]') });
    await f.locator('[name=name]').fill('Test automation');
    await f.locator('[name=country_code]').selectOption('91', { force: true });
    await f.locator('[name=phone]').fill(phone);
    await f.locator('[name=address]').fill('Test address');
    await f.locator('[name=source]').fill('demo_shubham_tiwari_qa');
    await f.locator('[name=assign]').check({ force: true });
    await cp.waitForTimeout(800);
    await f.locator('[name=leadstatus]').selectOption('1', { force: true });
    await f.locator('[name=assigned_to]').selectOption('1023', { force: true });
    const vals = await f.evaluate((x) => Object.fromEntries(new FormData(x)));
    delete vals._token;
    console.log(vals);
    if (vals.assigned_to !== '1023' || vals.phone !== phone || vals.country_code !== '91') throw new Error('bad form');
    if (process.argv[3] !== 'go') { await cp.screenshot({ path: `${L.OUT}/add-lead.png`, fullPage: true }); return; }
    await f.getByRole('button', { name: 'Add', exact: true }).click();
    await cp.waitForLoadState('networkidle').catch(() => {});
    await cp.waitForTimeout(3000);
    console.log(cp.url());
    console.log(await cp.evaluate(() => [...document.querySelectorAll('.text-red-500,.text-red-600,.alert,[role=alert],.invalid-feedback,.text-danger')].map((e) => e.innerText.trim()).filter(Boolean)));
    console.log(await cp.evaluate(() => [...document.querySelectorAll('input,select')].filter((e) => e.willValidate && !e.checkValidity()).map((e) => `${e.name}:${e.validationMessage}`)));
    await cp.screenshot({ path: `${L.OUT}/add-lead-after.png`, fullPage: true });
    await crm.gotoLeadTab('/admin/lead?show=20');
    const c = await crm.searchPhoneOnCurrentTab(phone, [phone]);
    console.log(c ? (await cp.locator('table tbody tr').filter({ hasText: phone }).first().innerText()).replace(/\s+/g, ' ') : 'not found');
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
