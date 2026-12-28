const L = require('./lib');
(async () => {
  const browser = await L.launch();
  try {
    const page = await L.openAdmin(browser);
    const phone = process.argv[2] || '8600000000';
    await L.readDemos(page, `search=${phone}`);
    const raw = await page.evaluate(() => [...document.querySelectorAll('.open-demo-details')].map((a) => JSON.parse(a.getAttribute('data-demo'))));
    L.save(`raw-demo-${phone}.json`, raw);
    for (const d of raw) {
      const o = {};
      for (const [k, v] of Object.entries(d)) if (v === null || typeof v !== 'object') o[k] = v;
      console.log(JSON.stringify(o));
      console.log('nested', Object.keys(d).filter((k) => d[k] && typeof d[k] === 'object'));
    }
    await L.readRequests(page, phone);
    const req = await page.evaluate(() => {
      const table = document.querySelector('table');
      const r = [...table.tBodies[0].children].find((x) => x.children.length > 10);
      const target = r.children[0].querySelector('[data-target]')?.getAttribute('data-target');
      const box = target ? document.querySelector(target) : null;
      return { row: r.innerText.replace(/\s+/g, ' '), html: r.innerHTML.slice(0, 4000), box: box ? box.innerHTML.replace(/\s+/g, ' ').slice(0, 4000) : '' };
    });
    L.save(`raw-req-${phone}.json`, req);
    console.log(req.row);
    console.log(req.box.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));

    const demos = await L.readDemos(page, 'filterteacher=117');
    const conv = demos.filter((d) => Number(d.converted) === 1).sort((a, b) => String(b.convertedAt).localeCompare(String(a.convertedAt)));
    console.log('teacher117 demos', demos.length, 'converted', conv.length);
    for (const d of conv.slice(0, 15)) console.log(JSON.stringify(d));
    const recent = await L.readDemos(page, '');
    const rc = recent.filter((d) => Number(d.converted) === 1).sort((a, b) => String(b.convertedAt).localeCompare(String(a.convertedAt)));
    console.log('recent demos', recent.length, 'converted', rc.length);
    for (const d of rc.slice(0, 15)) console.log(d.id, d.pkg, d.status, d.created, d.convertedAt, 'sub', d.sub, 'order', d.order, d.agent);
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
