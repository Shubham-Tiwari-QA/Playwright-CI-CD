const L = require('./lib');
const { DemoPage } = require('../../pages/DemoPage');
const { DemoAssignPage } = require('../../pages/DemoAssignPage');
const { TeacherDemoPage } = require('../../pages/TeacherDemoPage');
const { buildDemoLead } = require('../../test-data/demoData');
const { preferredScheduleNow } = require('../../utils/helpers');

const EXEC = '1023-Shubham Tiwari QA';
const TEACHER = '117';
const DATE = '2026-12-28';

// usage: node make-demo.js phone:pkg:HHMM[:country[:aligned]]
(async () => {
  process.env.TEACHER_BASE_URL = L.cfg.teacherBaseUrl;
  process.env.TEACHER_LOGIN_URL = L.cfg.teacherLoginUrl;
  const browser = await L.launch();
  const page = await L.openAdmin(browser);
  const tpage = await L.newPage(browser);
  const teacher = new TeacherDemoPage(tpage, { teacherBaseUrl: L.cfg.teacherBaseUrl, teacherPhone: '8319779122', teacherOtp: process.env.LIVE_TEACHER_OTP || '7089' });
  teacher.openMyDemos = async () => {
    await tpage.goto(`${L.cfg.teacherBaseUrl}/mydemos?filter=${encodeURIComponent('December 28, 2026 - December 28, 2026')}`, { waitUntil: 'domcontentloaded' });
    await tpage.waitForTimeout(2000);
  };
  let logged = false;
  const find = async (phone, id) => (await L.readDemos(page, `search=${phone}`)).find((d) => String(d.id) === String(id));
  try {
    for (const arg of process.argv.slice(2)) {
      const [phone, pkg, hm, country, mode] = arg.split(':');
      const time = `${hm.slice(0, 2)}:${hm.slice(2)}`;
      const cc = country === 'us' ? 1 : 91;
      try {
        const before = (await L.readDemos(page, `search=${phone}`)).filter((d) => d.phone === phone);
        let d = before.find((x) => Number(x.cc) === cc && String(x.pkg) === pkg && x.created.startsWith(DATE) && x.status !== 'cancelled');
        if (!d) {
          const dp = await L.newPage(browser);
          try {
            const demo = new DemoPage(dp);
            await demo.goto(`${L.BASE}/demo`);
            if (cc !== 91) await demo.selectCountry(country);
            const lead = buildDemoLead({ phone, name: 'Test automation', email: 'automation@classmonitor.com', packageValue: pkg, remarks: 'QA demo conversion test' });
            await demo.phone.fill(phone);
            await demo.name.fill(lead.name);
            await demo.email.fill(lead.email);
            await demo.childAge.selectOption(lead.childAge);
            await demo.painPoints.fill(lead.painPoints);
            await demo.aspirations.fill(lead.aspirations);
            await demo.selectPackage(pkg);
            await demo.executive.selectOption(EXEC);
            if ((await demo.executive.inputValue()) !== EXEC) throw new Error('QA agent not selected');
            await demo.remarks.fill(lead.remarks);
            await demo.chooseOneToOneDemo();
            const s = preferredScheduleNow({ minutesBehind: 15 });
            await demo.preferredDate.fill(s.preferredDate);
            await demo.preferredTime.fill(s.preferredTime);
            const r = await demo.submitRegistration().catch(async (e) => {
              await dp.screenshot({ path: `${L.OUT}/demo-fail-${phone}.png`, fullPage: true });
              throw e;
            });
            console.log('created', phone, r.status());
          } finally { await dp.context().close(); }
          d = (await L.readDemos(page, `search=${phone}`)).find((x) => x.phone === phone && !before.some((b) => b.id === x.id));
          if (!d) throw new Error('new demo not found');
        }
        if (Number(d.agentId) !== 1023 || Number(d.cc) !== cc) throw new Error(`unexpected demo ${JSON.stringify(d)}`);
        if (d.status === 'pending') {
          const assign = new DemoAssignPage(page, { adminBaseUrl: L.BASE, demoTeacherId: TEACHER, forceTestTeacher: true });
          assign.pickTeacher = (list) => {
            const t = list.find((x) => String(x.id) === TEACHER && /test teacher/i.test(x.name || ''));
            if (!t) throw new Error('Test Teacher 117 missing');
            return t;
          };
          assign.demosUrl += `?filter=${encodeURIComponent('December 28, 2026 - December 28, 2026')}&search=${phone}&x=1`;
          const goto = page.goto.bind(page);
          page.goto = (u, o) => goto(u.replace('&x=1?', '&'), o);
          try {
            const a = await assign.assignForPhone(phone, pkg, { preferredDateIso: DATE, preferredTime: time });
            if (a.demoId !== String(d.id) || a.teacherId !== TEACHER) throw new Error(`unexpected assignment ${JSON.stringify(a)}`);
          } finally { page.goto = goto; }
          await page.waitForTimeout(4000);
          d = await find(phone, d.id);
        }
        console.log('assigned', JSON.stringify(d));
        if (Number(d.teacherId) !== 117) throw new Error('demo not on Test Teacher');
        if (mode === 'aligned' || d.status === 'complete') continue;
        if (!logged) { await teacher.login(); logged = true; }
        await teacher.openMyDemos();
        const ids = await tpage.locator('a.btnCompleteDemo').evaluateAll((els) => els.map((e) => e.getAttribute('data-demoid')));
        if (!ids.includes(String(d.slot))) throw new Error(`complete button ${d.slot} missing; have ${ids.join(',')}`);
        await teacher.completeDemo({ demoId: String(d.slot), parentPhone: phone });
        d = await find(phone, d.id);
        console.log('final', d.id, d.cc, d.phone, d.pkg, d.sched, d.status);
      } catch (e) { console.log('FAIL', arg, e.message.slice(0, 500)); }
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
