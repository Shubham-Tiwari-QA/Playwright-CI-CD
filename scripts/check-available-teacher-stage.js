const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { loadAssignTeacherConfig, assertRequired } = require('../test-data/assignTeacher');

const OUT = path.join(__dirname, '..', 'artifacts', 'available-teacher-check');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const config = loadAssignTeacherConfig();
  assertRequired(config);
  const base = 'https://stagelearn.classmonitor.com';
  const browser = await chromium.launch({ channel: config.browserChannel, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(`${base}/learn/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'E-Mail Address' }).fill(config.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(config.password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.goto(`${base}/learn/admin/live_class/availableTeacher`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});

  const scripts = await page.evaluate(() => [...document.scripts].map((s) => s.textContent).filter((t) => /get-teachers-by-slot|selActiveTeacher|occupied/i.test(t)).join('\n\n'));
  fs.writeFileSync(path.join(OUT, 'page-script.js'), scripts.replace(/[A-Za-z0-9]{40}/g, 'REDACTED'));

  const nav = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => `${a.innerText.trim()} -> ${a.getAttribute('href')}`).filter((x) => /session|teacher|slot|batch|leave|holiday|schedule/i.test(x)));
  fs.writeFileSync(path.join(OUT, 'nav.json'), JSON.stringify(nav, null, 2));

  const data = await page.evaluate(async () => {
    const token = document.querySelector('input[name="_token"]').value;
    const times = [...document.querySelector('select.slot-select').options].map((o) => o.value).filter((v) => /^\d/.test(v));
    const out = {};
    for (const pkg of ['82', '83', '63']) {
      out[pkg] = [];
      const jobs = [];
      for (let day = 1; day <= 7; day += 1) for (const t of times) jobs.push({ day, t });
      let idx = 0;
      async function worker() {
        while (idx < jobs.length) {
          const j = jobs[idx++];
          const q = new URLSearchParams({ _token: token, 'slots[0][day]': j.day, 'slots[0][start_time]': j.t, selPackage: pkg, selSubject: '', startDate: '2026-12-25', selRating: '', selExpertRating: '', selTags: '', selLangs: '' });
          const res = await fetch(`/learn/admin/live_class/get-teachers-by-slot?${q}`, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
          const json = await res.json().catch(() => null);
          if (Array.isArray(json) && json.length) out[pkg].push({ day: j.day, t: j.t, teachers: json.map((x) => `${x.id}:${x.name}`) });
          else if (!Array.isArray(json)) out[pkg].push({ day: j.day, t: j.t, error: res.status });
        }
      }
      await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
      out[pkg].sort((a, b) => a.day - b.day || a.t.localeCompare(b.t));
    }
    return out;
  });
  fs.writeFileSync(path.join(OUT, 'scan.json'), JSON.stringify(data, null, 2));
  for (const [pkg, rows] of Object.entries(data)) {
    const by = {};
    for (const r of rows) for (const t of r.teachers || []) by[t] = (by[t] || 0) + 1;
    console.log(pkg, 'slots', rows.length, 'errors', rows.filter((r) => r.error).length, JSON.stringify(by));
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
