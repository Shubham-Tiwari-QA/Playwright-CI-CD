const { DemoPage } = require('../../pages/DemoPage');
const { DemoAssignPage } = require('../../pages/DemoAssignPage');
const { TeacherDemoPage } = require('../../pages/TeacherDemoPage');
const { buildDemoLead } = require('../../test-data/demoData');
const { currentPreferredDate, currentPreferredTime } = require('../../utils/helpers');
const { openAdmin, readDemos, go } = require('./lib');

// usage: node make-demo.js phone:pkg:YYYY-MM-DD:HH:MM[:country]
(async () => {
  const { browser, page } = await openAdmin();
  const tctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const tpage = await tctx.newPage();
  const teacher = new TeacherDemoPage(tpage, { teacherBaseUrl: 'https://stagelearn.classmonitor.com/teacher', teacherPhone: '8817001132', teacherOtp: '1111' });
  process.env.TEACHER_BASE_URL = 'https://stagelearn.classmonitor.com/teacher';
  process.env.TEACHER_LOGIN_URL = 'https://stagelearn.classmonitor.com/teacher/login';
  let logged = false;
  let filterDate = '';
  teacher.openMyDemos = async () => {
    const f = new Date(`${filterDate}T00:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    await tpage.goto(`https://stagelearn.classmonitor.com/teacher/mydemos?filter=${encodeURIComponent(`${f} - ${f}`)}`, { waitUntil: 'domcontentloaded' });
    await tpage.waitForTimeout(1500);
  };
  try {
    for (const arg of process.argv.slice(2)) {
      const [phone, pkg, date, hh, mm, country] = arg.split(':');
      const time = `${hh}:${mm}`;
      filterDate = date;
      try {
        if (country === 'existing') {
          const d0 = (await readDemos(page)).map((x) => x.demo).find((x) => String(x.user_mobile) === phone && x.demo_status === 'aligned');
          if (!logged) { await teacher.login(); logged = true; }
          await teacher.openMyDemos();
          const ids = await tpage.locator('a.btnCompleteDemo').evaluateAll((els) => els.map((e) => e.getAttribute('data-demoid')));
          console.log('buttons', ids, 'slot', d0.selected_slot);
          const id = ids.find((i) => i === String(d0.selected_slot) || i === String(d0.id));
          if (!id) throw new Error('complete button not found');
          await teacher.completeDemo({ demoId: id, parentPhone: phone });
          const d1 = (await readDemos(page)).map((x) => x.demo).find((x) => x.id === d0.id);
          console.log('final', d1.id, d1.country_code, d1.user_mobile, d1.package_id, d1.schedule_datetime, d1.demo_status);
          continue;
        }
        if (country !== 'pending') {
        const dctx = await browser.newContext();
        const dpage = await dctx.newPage();
        const demo = new DemoPage(dpage);
        await demo.goto('https://stagelearn.classmonitor.com/demo');
        if (country && country !== 'pastpref') await demo.selectCountry(country);
        const lead = buildDemoLead({ phone, name: 'Test automation', packageValue: pkg, remarks: 'QA demo conversion test' });
        await demo.phone.fill(phone);
        await demo.name.fill(lead.name);
        await demo.email.fill(lead.email);
        await demo.childAge.selectOption(lead.childAge);
        await demo.painPoints.fill(lead.painPoints);
        await demo.aspirations.fill(lead.aspirations);
        await demo.selectPackage(pkg);
        await demo.selectExecutiveByLabel('Shubham Tiwari QA');
        await demo.remarks.fill(lead.remarks);
        await demo.chooseOneToOneDemo();
        await demo.preferredDate.fill(currentPreferredDate(country === 'pastpref' ? new Date(`${date}T00:00:00`) : new Date()));
        await demo.preferredTime.fill(currentPreferredTime());
        const r = await demo.submitRegistration();
        console.log('created', phone, r.status());
        await dctx.close();
        }

        const assign = new DemoAssignPage(page, { demoTeacherId: '117', forceTestTeacher: true });
        assign.demosUrl += `?filter=${encodeURIComponent('September 1, 2026 - December 31, 2026')}&x=1`;
        const goto = page.goto.bind(page);
        page.goto = (u, o) => goto(u.replace('&x=1?', '&'), o);
        const a = await assign.assignForPhone(phone, pkg, { preferredDateIso: date, preferredTime: time });
        page.goto = goto;
        if (a.teacherId !== '117') throw new Error(`unexpected teacher ${a.teacherId}`);
        let d = (await readDemos(page)).map((x) => x.demo).find((x) => String(x.id) === a.demoId);
        console.log('assigned', d.id, d.country_code, d.schedule_datetime, d.demo_status, d.selected_slot);

        if (!logged) { await teacher.login(); logged = true; }
        await teacher.openMyDemos();
        const btns = await tpage.locator('a.btnCompleteDemo').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-demoid'), pkg: e.getAttribute('data-package_id'), card: (e.closest('.cm-session-card') || e.parentElement).innerText.replace(/\s+/g, ' ').slice(0, 200) })));
        const hit = btns.find((b) => b.id === String(d.selected_slot)) || btns.find((b) => b.id === String(d.id));
        if (!hit) { console.log(JSON.stringify(btns.slice(0, 10), null, 1)); throw new Error('complete button not found for this demo'); }
        console.log('completing', hit.id, hit.card);
        await teacher.completeDemo({ demoId: hit.id, parentPhone: phone });
        d = (await readDemos(page)).map((x) => x.demo).find((x) => String(x.id) === a.demoId);
        console.log('final', d.id, d.country_code, d.user_mobile, d.package_id, d.schedule_datetime, d.demo_status);
      } catch (e) { console.log('FAIL', arg, e.message.slice(0, 400)); }
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
