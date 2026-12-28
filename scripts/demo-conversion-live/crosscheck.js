const L = require('./lib');
(async () => {
  const browser = await L.launch();
  try {
    const page = await L.openAdmin(browser);
    const reqs = await L.readRequests(page, '', process.argv[2] || '2026-12-28', process.argv[3] || '2026-12-28');
    const demos = await L.readDemos(page, '');
    console.log('requests', reqs.length, 'demos', demos.length, 'oldest demo', demos.map((d) => d.created).sort()[0]);
    const conv = demos.filter((d) => Number(d.converted) === 1);
    console.log('converted', conv.length, 'without order', conv.filter((d) => !d.order).length);
    for (const d of conv.filter((x) => !x.order)) console.log('NOORDER', d.id, d.convertedAt, d.sub, d.agent);
    let n = 0;
    for (const r of reqs) {
      const [cc, ph] = r.phone.split(/\s+/);
      for (const d of demos) {
        if (d.phone !== ph || String(d.cc) !== cc || d.status !== 'complete') continue;
        const match = r.packages.includes(d.pkgName);
        if (!match) continue;
        n++;
        console.log(JSON.stringify({ req: r.id, at: r.at, order: r.order, demo: d.id, pkg: d.pkg, created: d.created, conv: d.converted, convAt: d.convertedAt, dOrder: d.order }));
      }
    }
    console.log('matches', n);
    L.save('crosscheck-requests.json', reqs);
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
