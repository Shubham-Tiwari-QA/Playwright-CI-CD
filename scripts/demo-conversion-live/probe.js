const L = require('./lib');
const { DemoPage } = require('../../pages/DemoPage');

(async () => {
  const browser = await L.launch();
  const page = await L.openAdmin(browser);
  await L.go(page, '/learn/admin/live_class/demos');
  const opts = await page.evaluate(() => ({
    teachers: [...document.querySelectorAll('#filterteacher option')].filter((o) => /test/i.test(o.textContent)).map((o) => `${o.value}:${o.textContent.trim()}`),
    agents: [...document.querySelectorAll('#selExecutive option')].filter((o) => /shubham/i.test(o.textContent)).map((o) => `${o.value}:${o.textContent.trim()}`),
    pkgs: [...document.querySelectorAll('#filterpackage option')].map((o) => `${o.value}:${o.textContent.trim()}`),
    conv: !!document.querySelector('#demo_converted'),
  }));
  console.log(JSON.stringify(opts, null, 1));
  const agent = opts.agents.find((a) => /qa/i.test(a)) || opts.agents[0];
  if (agent) {
    const demos = await L.readDemos(page, `selexecutive=${agent.split(':')[0]}`);
    L.save('agent-demos.json', demos);
    console.log('agent demos', demos.length);
    for (const d of demos) console.log([d.id, d.cc, d.phone, d.name, d.pkg, d.pkgName, d.teacherId, d.teacher, d.status, d.sched, d.created, d.converted, d.convertedAt, d.sub].join(' | '));
  }
  const dp = await L.newPage(browser);
  const demo = new DemoPage(dp);
  await demo.goto(`${L.BASE}/demo`);
  console.log('demo pkgs', JSON.stringify(await demo.listPackageOptions()));
  console.log('demo exec', await demo.executive.evaluate((s) => [...s.options].filter((o) => /shubham/i.test(o.textContent)).map((o) => o.value)));
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
