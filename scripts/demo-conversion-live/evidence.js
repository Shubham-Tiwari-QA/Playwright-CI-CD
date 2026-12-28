const L = require('./lib');
(async () => {
  const browser = await L.launch();
  try {
    const page = await L.openAdmin(browser);
    const phone = '8600000000';
    const demos = await L.readDemos(page, `search=${phone}`);
    await page.screenshot({ path: `${L.OUT}/live-demo.png`, fullPage: true });
    const requests = await L.readRequests(page, phone);
    await page.locator('table tbody tr [data-target]').first().click().catch(() => {});
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${L.OUT}/live-request.png`, fullPage: true });
    const all = await L.readDemos(page, '');
    const conv = all.filter((d) => Number(d.converted) === 1);
    const out = { checkedAt: new Date().toISOString(), demos, requests, recentDemos: all.length, recentConverted: conv.length, convertedWithoutOrder: conv.filter((d) => !d.order).length };
    L.save('evidence.json', out);
    console.log(JSON.stringify(out, null, 1));
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
