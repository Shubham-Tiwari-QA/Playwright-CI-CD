const { openAdmin, readDemos, go, OUT, save } = require('./lib');
(async () => {
  const { browser, page } = await openAdmin();
  const rows = await readDemos(page);
  const ids = [226, 298, 300, 315, 318, 319, 320, 321];
  const ev = rows.filter((r) => ids.includes(r.demo.id)).map((r) => ({
    id: r.demo.id, cc: r.demo.country_code, phone: r.demo.user_mobile, pkg: r.Package, status: r.demo.demo_status,
    sched: r.demo.schedule_datetime, pref: r.demo.preferred_datetime, created: r.demo.created_at, aligned: r.demo.aligned_at,
    feedback: r.demo.feedback_at, converted: r.Converted, convertedAt: r['Converted At'], inMonth: r.demo.converted_in_month,
  }));
  save('evidence.json', ev);
  for (const e of ev) console.log(JSON.stringify(e));
  const range = encodeURIComponent('September 1, 2026 - December 31, 2026');
  await go(page, `/learn/admin/live_class/demos?status=all&show=100&demo_converted=1&filter=${range}`);
  await page.screenshot({ path: `${OUT}/converted-demos.png`, fullPage: true });
  await go(page, '/learn/admin/subscriptionsRequests?startDate=2026-12-28&endDate=2026-12-28');
  await page.screenshot({ path: `${OUT}/requests-today.png`, fullPage: true });
  await go(page, '/learn/admin/live_class/demoConversionsFinal');
  console.log((await page.locator('body').innerText()).split('\n').filter((l) => /Summary|Public Speaking - 30 Sessions\t/.test(l)).join('\n'));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
