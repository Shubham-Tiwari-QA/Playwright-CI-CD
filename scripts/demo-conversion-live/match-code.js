const L = require('./lib');
const REQ_PKG = { 7229: 52, 7237: 109, 7238: 52, 7239: 109, 7246: 109, 7245: 53, 7242: 82, 7243: 82, 7244: 82 };
const CASES = [[1, 38238, 7229], [2, 38320, 7237], [3, 37388, 7238], [4, 38902, 7239], [5, 38907, 7246], [6, 8, 7245], [7, 38896, 7242], [7, 38898, 7243], [7, 38899, 7244]];
(async () => {
  const prev = L.load('status.json');
  const browser = await L.launch();
  try {
    const page = await L.openAdmin(browser);
    const out = [];
    for (const [t, did, rid] of CASES) {
      const pd = prev.demos.find((d) => d.id === did);
      const pr = prev.requests.find((r) => r.id === String(rid));
      const r = (await L.readRequests(page, pr.phone.split(' ')[1])).find((x) => x.id === String(rid));
      const detail = await page.evaluate(() => {
        const row = [...document.querySelector('table').tBodies[0].children].find((x) => x.children.length > 10);
        return [...row.querySelectorAll('*')].flatMap((e) => [...e.attributes].filter((a) => a.name.startsWith('data-') || a.name === 'href' || a.name === 'onclick').map((a) => `${a.name}=${a.value.slice(0, 300)}`));
      });
      await L.go(page, `/learn/admin/live_class/demos?status=all&show=500&filter=${encodeURIComponent('January 1, 2025 - December 31, 2026')}&search=${pd.phone}`);
      const d = await page.evaluate((id) => [...document.querySelectorAll('.open-demo-details')].map((a) => JSON.parse(a.getAttribute('data-demo'))).find((x) => x.id === id), did);
      const [cc, num] = r.phone.split(' ');
      const reqAt = new Date(`${r.at.replace(' ', 'T')}+05:30`);
      const cutoff = new Date(reqAt.getTime() - 30 * 864e5);
      const ids = [9, REQ_PKG[rid]];
      const checks = {
        country_code: Number(d.country_code) === Number(cc),
        user_mobile: String(d.user_mobile) === num,
        demo_status: d.demo_status === 'complete',
        package_id: ids.includes(Number(d.package_id)),
        created_at: new Date(d.created_at) >= cutoff,
        demo_converted: !d.demo_converted,
        deleted_at: d.deleted_at == null,
      };
      const row = { t, demo: did, req: rid, reqAt: r.at, reqPkgs: r.packages, d: { cc: d.country_code, mobile: d.user_mobile, status: d.demo_status, pkg: d.package_id, created: d.created_at, feedback: d.feedback_at, conv: d.demo_converted, convAt: d.demo_converted_at, deleted: d.deleted_at, updated: d.updated_at }, checks, expected: Object.values(checks).every(Boolean) };
      out.push(row);
      console.log(JSON.stringify(row));
      if (t === 7 && did === 38896) console.log('ATTRS', detail.join('\n'));
    }
    L.save('code-match.json', out);
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
