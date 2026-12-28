const L = require('./lib');
(async () => {
  const phones = process.argv.slice(2);
  const browser = await L.launch();
  const page = await L.openAdmin(browser);
  const out = { requests: [], demos: [] };
  for (const p of phones) {
    out.requests.push(...(await L.readRequests(page, p)).filter((r) => r.phone.includes(p)));
    out.demos.push(...(await L.readDemos(page, `search=${p}`)).filter((d) => d.phone === p));
  }
  L.save('status.json', out);
  for (const r of out.requests) console.log('REQ', JSON.stringify(r));
  for (const d of out.demos) console.log('DEMO', JSON.stringify(d));
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
