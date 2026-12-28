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
    async function avail(day, t, startDate, pkg = '') {
      const q = new URLSearchParams({ _token: token, 'slots[0][day]': day, 'slots[0][start_time]': t, selPackage: pkg, selSubject: '', startDate, selRating: '', selExpertRating: '', selTags: '', selLangs: '' });
      const res = await fetch(`/learn/admin/live_class/get-teachers-by-slot?${q}`, { headers });
      const json = await res.json().catch(() => null);
      return Array.isArray(json) ? json.map((x) => `${x.id}:${x.name}:${x.substatus}`) : `ERR ${res.status}`;
    }
    const times = [...document.querySelector('select.slot-select').options].map((o) => o.value).filter((v) => /^\d/.test(v));
    const jobs = [];
    for (let day = 1; day <= 7; day += 1) for (const t of times) jobs.push({ day, t, start: '2026-12-25', pkg: '' });
    const cases = [[1, '18:00'], [1, '11:00'], [1, '01:00'], [1, '15:30'], [1, '14:30'], [3, '15:30'], [5, '10:00'], [1, '23:00'], [2, '10:00'], [3, '04:00'], [3, '00:00'], [6, '18:00'], [7, '18:00']];
    const starts = ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-28', '2027-01-01', '2027-01-04', '2027-01-08', '2027-01-11', '2027-01-15', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-05'];
    for (const [day, t] of cases) for (const start of starts) jobs.push({ day, t, start, pkg: '' });
    for (const [day, t] of cases) for (const start of ['2026-12-18', '2026-12-25', '2027-01-01', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-02-05']) jobs.push({ day, t, start, pkg: '82' });
    const out = [];
    let i = 0;
    async function worker() {
      while (i < jobs.length) {
        const j = jobs[i++];
        out.push({ ...j, r: await avail(j.day, j.t, j.start, j.pkg) });
      }
    }
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);

    const past = [];
    for (const id of ['141', '157', '139', '162', '120', '129', '161']) {
      for (const [day, t] of cases) {
        const q = new URLSearchParams({ _token: token, teacher_id: id, startDate: '2026-12-04', 'slots[0][day]': day, 'slots[0][start_time]': t });
        const json = await (await fetch(`/learn/admin/live_class/get-teacher-occupied-sessions?${q}`, { headers })).json().catch(() => null);
        if (json && json.sessions && json.sessions.length) past.push({ id, day, t, s: json.sessions.slice(0, 10).map((s) => `${s.session_date_label} ${s.session_flag}`) });
      }
    }
    return { out, past };
  });
  fs.writeFileSync(path.join(OUT, 'probe.json'), JSON.stringify(data, null, 1));
  console.log('done', data.out.length);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
