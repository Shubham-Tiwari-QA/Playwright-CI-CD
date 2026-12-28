const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { loadAssignTeacherConfig, assertRequired } = require('../test-data/assignTeacher');

const OUT = path.join(__dirname, '..', 'artifacts', 'available-teacher-check');

(async () => {
  const config = loadAssignTeacherConfig();
  assertRequired(config);
  const base = 'https://stagelearn.classmonitor.com';
  const browser = await chromium.launch({ channel: config.browserChannel, headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  await page.goto(`${base}/learn/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'E-Mail Address' }).fill(config.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(config.password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.goto(`${base}/learn/admin/live_class/availableTeacher`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});

  const data = await page.evaluate(async () => {
    const token = document.querySelector('input[name="_token"]').value;
    const headers = { 'X-Requested-With': 'XMLHttpRequest' };
    const cases = [
      ['141', 5, '10:00'], ['157', 1, '18:00'], ['162', 1, '11:00'], ['120', 1, '11:00'],
      ['129', 1, '11:00'], ['161', 1, '01:00'], ['141', 1, '18:00'], ['157', 1, '14:30'],
      ['139', 1, '15:30'], ['139', 3, '15:30'], ['160', 3, '04:00'], ['143', 3, '00:00'],
    ];
    const out = [];
    for (const [id, day, t] of cases) {
      const q = new URLSearchParams({ _token: token, teacher_id: id, startDate: '2026-12-25', 'slots[0][day]': day, 'slots[0][start_time]': t });
      const json = await (await fetch(`/learn/admin/live_class/get-teacher-occupied-sessions?${q}`, { headers })).json();
      out.push({ id, day, t, sessions: json.sessions.slice(0, 8) });
    }
    const batches = {};
    for (const c of out) for (const s of c.sessions) {
      if (!s.batch_url || batches[s.batch_url]) continue;
      const html = await (await fetch(s.batch_url)).text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelectorAll('script,style,nav,header,.navbar,.sidebar').forEach((e) => e.remove());
      const main = doc.querySelector('.page-content, .content, main, #content') || doc.body;
      batches[s.batch_url] = { title: doc.title, text: main.textContent.replace(/\s+/g, ' ').trim().slice(0, 1500) };
    }
    return { out, batches };
  });
  fs.writeFileSync(path.join(OUT, 'scenario-sessions.json'), JSON.stringify(data, null, 1));
  console.log(Object.keys(data.out[0].sessions[0]).join(','));
  console.log(Object.keys(data.batches).join('\n'));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
