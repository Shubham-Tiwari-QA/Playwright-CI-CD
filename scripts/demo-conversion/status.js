const { openAdmin, readDemos, readRequests, save } = require('./lib');

(async () => {
  const phones = process.argv.slice(2);
  const { browser, page } = await openAdmin();
  const reqs = await readRequests(page, '2026-12-28', '2026-12-28');
  const demos = (await readDemos(page)).map((r) => r.demo).filter((d) => !phones.length || phones.includes(String(d.user_mobile)));
  const out = {
    requests: reqs.map((r) => ({ id: r.subId, phone: r['Parent Number'], at: r['Requested At'], packages: r.packages, order: r.Order })),
    demos: demos.map((d) => ({ id: d.id, cc: d.country_code, phone: d.user_mobile, pkg: d.package_id, pkgName: d.resolved_package, sched: d.schedule_datetime, status: d.demo_status, converted: d.demo_converted, convertedAt: d.demo_converted_at, sub: d.subscription_id, order: d.order_id, inMonth: d.converted_in_month, afterMonth: d.converted_after_month, slot: d.selected_slot })),
  };
  save('status.json', out);
  for (const r of out.requests) console.log('REQ', JSON.stringify(r));
  for (const d of out.demos) console.log('DEMO', JSON.stringify(d));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
