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
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  await page.goto(`${base}/learn/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'E-Mail Address' }).fill(config.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(config.password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.goto(`${base}/learn/admin/live_class/availableTeacher`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});

  const meta = await page.evaluate(() => ({
    packages: [...document.querySelectorAll('#selPackageList option')].map((o) => `${o.value}|${o.textContent.trim()}`),
    teachers: [...document.querySelectorAll('#selActiveTeacher option')].filter((o) => o.value).map((o) => ({ id: o.value, name: o.textContent.trim() })),
    days: [...document.querySelectorAll('select.slot-select')].map((s) => `${s.dataset.day}|${s.closest('tr')?.innerText.split('\n')[0]}`),
    times: [...document.querySelector('select.slot-select').options].map((o) => o.value),
    start: { value: document.querySelector('#startDate').value, min: document.querySelector('#startDate').min },
  }));
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2));

  const schedules = await page.evaluate(async (teachers) => {
    const out = [];
    let i = 0;
    async function worker() {
      while (i < teachers.length) {
        const t = teachers[i++];
        const html = await (await fetch(`/learn/admin/expert/teacher/${t.id}/edit-slots`)).text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const form = doc.querySelector('#updateTeacher');
        const fields = form ? [...form.querySelectorAll('input,select')].filter((e) => e.name && e.name !== '_token').map((e) => {
          if (e.type === 'checkbox' || e.type === 'radio') return e.hasAttribute('checked') ? `${e.name}=${e.value}` : null;
          return `${e.name}=${e.value}`;
        }).filter(Boolean) : [];
        out.push({ ...t, fields });
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    return out;
  }, meta.teachers);
  fs.writeFileSync(path.join(OUT, 'schedules.json'), JSON.stringify(schedules, null, 2));

  const holidays = await page.evaluate(async () => {
    const html = await (await fetch('/learn/admin/live_class/holidays')).text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return [...doc.querySelectorAll('table tr')].map((r) => [...r.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  });
  fs.writeFileSync(path.join(OUT, 'holidays.json'), JSON.stringify(holidays, null, 2));

  const occ = await page.evaluate(async (teachers) => {
    const token = document.querySelector('input[name="_token"]').value;
    const out = [];
    const times = [...document.querySelector('select.slot-select').options].map((o) => o.value).filter((v) => /^\d/.test(v));
    const jobs = [];
    for (const t of teachers) for (let day = 1; day <= 7; day += 1) jobs.push({ t, day });
    let i = 0;
    async function worker() {
      while (i < jobs.length) {
        const { t, day } = jobs[i++];
        const q = new URLSearchParams({ _token: token, teacher_id: t.id, startDate: '2026-12-25' });
        times.forEach((tm, k) => { q.set(`slots[${k}][day]`, day); q.set(`slots[${k}][start_time]`, tm); });
        const res = await fetch(`/learn/admin/live_class/get-teacher-occupied-sessions?${q}`, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
        const json = await res.json().catch(() => null);
        if (!json || !json.status) { out.push({ id: t.id, day, error: res.status }); continue; }
        if (json.sessions && json.sessions.length) out.push({ id: t.id, name: t.name, day, count: json.count, sessions: json.sessions.map((s) => ({ id: s.id, day: s.day_label, when: s.session_date_label, name: s.session_name, flag: s.session_flag, batch: s.batch_name })) });
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    return out;
  }, meta.teachers);
  fs.writeFileSync(path.join(OUT, 'occupied.json'), JSON.stringify(occ, null, 2));
  console.log('teachers', meta.teachers.length, 'with slots', schedules.filter((s) => s.fields.length).length, 'holidays', holidays.length, 'occupied groups', occ.length);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
