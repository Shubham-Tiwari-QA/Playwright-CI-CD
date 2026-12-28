const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..', '..', 'artifacts', 'demo-conversion-live');
const CHART = path.join(OUT, 'report-chart.png');
const status = JSON.parse(fs.readFileSync(path.join(OUT, 'final-check.json'), 'utf8'));

const demo = (id) => {
  const d = status.demos.find((x) => x.id === id);
  if (!d || d.teacherId !== 117 || d.agentId !== 1023) throw new Error(`bad demo ${id}`);
  return d;
};
const req = (id) => {
  const r = status.requests.find((x) => x.id === String(id));
  if (!r || r.agent !== 'Shubham Tiwari QA') throw new Error(`bad request ${id}`);
  return r;
};
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const clock = (s) => new Date(`${s.replace(' ', 'T')}+05:30`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Kolkata' });
const dPhone = (d) => `+${d.cc} ${d.phone}`;
const rPhone = (r) => `+${r.phone}`;
const dLine = (d, withPhone) => `Demo ${d.id}: ${withPhone ? `${dPhone(d)}, ` : ''}${d.pkgName}, ${d.status === 'complete' ? 'completed' : `status ${d.status[0].toUpperCase()}${d.status.slice(1)}`}, created on ${day(d.created)}`;
const rLine = (r, withPhone) => `Subscription Request ${r.id}: ${withPhone ? `${rPhone(r)}, ` : ''}${r.packages.join(' and ')}, created at ${clock(r.at)}`;

const cases = [
  ['All conditions match', 'All conditions match', [[38238, 7260]], true],
  ['Demo is not completed', 'Demo not completed', [[38320, 7261]], false],
  ['Package does not match', 'Package mismatch', [[37388, 7262]], false],
  ['Country code does not match', 'Country code mismatch', [[38902, 7239]], false, true],
  ['Mobile number does not match', 'Mobile number mismatch', [[38907, 7246]], false, true],
  ['Demo is older than 30 days', 'Demo older than 30 days', [[8, 7245]], false],
  ['Demo created within the last 30 days', 'Demo created within 30 days', [[38896, 7259]], true],
];

const tests = cases.map(([title, short, pairs, expect, split], i) => {
  const ps = pairs.map(([a, b]) => ({ d: demo(a), r: req(b) }));
  const conv = ps.filter((p) => Number(p.d.converted) === 1).length;
  const pass = expect ? conv === ps.length : conv === 0;
  let items;
  if (ps.length > 1) {
    items = [
      ...ps.map((p) => `${dPhone(p.d)}: Demo ${p.d.id}, Request ${p.r.id}`),
      `All three were ${ps[0].d.pkgName} demos, created and completed on ${day(ps[0].d.created)}. Each request had Nursery and ${ps[0].d.pkgName}.`,
      'Expected: Demos are converted',
      `Actual: ${conv === 0 ? 'None of the three demos was converted' : `${conv} of 3 demos were converted`}`,
    ];
  } else {
    const { d, r } = ps[0];
    items = [
      ...(split ? [] : [`Mobile: ${dPhone(d)}`]),
      dLine(d, split),
      rLine(r, split),
      `Expected: Demo is ${expect ? 'converted' : 'not converted'}`,
      `Actual: Demo was ${conv ? `converted at ${clock(d.convertedAt)}` : 'not converted'}`,
    ];
  }
  return {
    n: i + 1, title: `Test ${i + 1}: ${title}`, short, items, pass, ps,
    mobile: ps.map((p) => (split ? `${dPhone(p.d)}<br>${rPhone(p.r)}` : dPhone(p.d))).join('<br>'),
    demos: ps.map((p) => p.d.id).join('<br>'),
    reqs: ps.map((p) => p.r.id).join('<br>'),
    outcome: conv === ps.length ? 'Converted' : conv ? `${conv}/${ps.length} converted` : 'Not converted',
  };
});

const all = tests.flatMap((t) => t.ps);
const passed = tests.filter((t) => t.pass).length;
const failed = tests.length - passed;
const converted = all.filter((p) => Number(p.d.converted) === 1).length;
const pct = Math.round((passed / tests.length) * 100);

const C = { ink: '#1f2937', mute: '#6b7280', line: '#e5e7eb', brand: '#e11d48', green: '#15803d', greenBg: '#dcfce7', red: '#b91c1c', redBg: '#fee2e2', blue: '#2563eb', blueBg: '#dbeafe', bg: '#f3f4f6' };

if (failed) throw new Error('Unexpected failed case');
const intro = `We have tested the automatic demo conversion feature on the live environment (NewCRM and ClassMonitor). All tested scenarios passed and the feature is working as expected.`;
const conditions = ['The demo status is Completed.', 'The demo was created within the last 30 days.', 'The country code and mobile number are the same on the demo and the Subscription Request.', "The demo's package matches any one of the packages in the Subscription Request."];
const how = [
  'Environment: Live NewCRM (newcrm.classmonitor.com) and ClassMonitor (classmonitor.com)',
  'Test date: 28 Dec 2026',
  'Teacher: Test Teacher. Agent: Shubham Tiwari QA.',
  'We used only test leads in NewCRM and created Subscription Requests using Call Lead → SALE.',
  'Each request had two packages: Nursery and one live-class package.',
  'We then checked the Converted status of the demo on the ClassMonitor Demos page.',
  'No orders were created from these requests.',
];
const notCovered = ['Subscription Requests created through the Create Order link', 'Deleted demos', 'Demos that were already converted', 'Multiple matching demos for the same customer'];
const conclusion = 'The automatic demo conversion feature is working as expected on live. Completed status, the 30-day window from the demo creation date, country code, mobile number and package matching all behaved correctly. The demo was marked Converted within seconds of a matching Subscription Request.';

function chartHtml() {
  const groups = [['Demo status check', [2]], ['Package match check', [1, 3]], ['Country code & mobile check', [4, 5]], ['30-day window check', [6, 7]]];
  const bar = ([l, ns]) => {
    const v = ns.filter((n) => tests[n - 1].pass).length;
    const t = ns.length;
    return `<div style="display:flex;align-items:center;margin:10px 0;font-size:13px">
    <div style="width:190px;color:${C.ink}">${l}</div>
    <div style="flex:1;background:#fca5a5;border-radius:6px;height:18px;overflow:hidden"><div style="width:${(v / t) * 100}%;height:18px;background:#22c55e"></div></div>
    <div style="width:60px;text-align:right;font-weight:700;color:${v === t ? C.green : C.red}">${v}/${t}</div></div>`;
  };
  const seg = (n, color, label) => (n ? `<div style="width:${(n / all.length) * 100}%;background:${color}">${n} ${label}</div>` : '');
  return `<html><body style="margin:0;font-family:Arial,sans-serif;background:#fff">
  <div id="c" style="width:640px;padding:20px;box-sizing:border-box">
    <div style="display:flex;gap:28px;align-items:center">
      <div style="text-align:center">
        <div style="width:130px;height:130px;border-radius:50%;background:conic-gradient(#22c55e 0 ${pct}%, #ef4444 0);display:flex;align-items:center;justify-content:center">
          <div style="width:92px;height:92px;border-radius:50%;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center">
            <b style="font-size:24px;color:${C.ink}">${pct}%</b><span style="font-size:11px;color:${C.mute}">Passed</span></div></div>
        <div style="font-size:12px;color:${C.mute};margin-top:8px">${passed} of ${tests.length} tests</div>
      </div>
      <div style="flex:1">
        <div style="font-weight:700;color:${C.ink};font-size:14px">Tests passed by condition</div>
        ${groups.map(bar).join('')}
      </div>
    </div>
    <div style="margin-top:18px;font-weight:700;color:${C.ink};font-size:14px">Demo outcomes across ${all.length} Subscription Requests</div>
    <div style="display:flex;height:26px;border-radius:6px;overflow:hidden;margin-top:8px;color:#fff;font-size:12px;font-weight:700;text-align:center;line-height:26px">
      ${seg(converted, '#2563eb', 'Converted')}${seg(all.length - converted, '#94a3b8', 'Not converted')}</div>
    <div style="font-size:12px;color:${C.mute};margin-top:6px">Every outcome matched the expected result.</div>
  </div></body></html>`;
}

async function renderChart() {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await b.newPage({ deviceScaleFactor: 2 });
  await p.setContent(chartHtml());
  await p.locator('#c').screenshot({ path: CHART });
  await b.close();
}

const card = (n, l, color) => `<td width="25%" style="padding:4px"><div style="border:1px solid ${C.line};border-radius:10px;padding:12px 6px;text-align:center;background:#fff">
  <div style="font-size:24px;font-weight:700;color:${color}">${n}</div><div style="font-size:12px;color:${C.mute}">${l}</div></div></td>`;
const h = (t) => `<h2 style="font-size:17px;margin:26px 0 10px;color:${C.ink};border-left:4px solid ${C.brand};padding-left:10px">${t}</h2>`;
const ul = (items) => `<ul style="margin:6px 0;padding-left:20px">${items.map((i) => `<li style="margin:3px 0">${i}</li>`).join('')}</ul>`;
const pill = (t, fg, bg) => `<span style="display:inline-block;padding:2px 9px;border-radius:12px;background:${bg};color:${fg};font-size:12px;font-weight:700;white-space:nowrap">${t}</span>`;
const res = (t) => (t.pass ? pill('Pass', C.green, C.greenBg) : pill('Fail', C.red, C.redBg));

function buildHtml(chartSrc) {
  const th = (t) => `<th style="text-align:left;padding:8px;background:#f9fafb;border-bottom:1px solid ${C.line};font-size:12px;color:${C.mute}">${t}</th>`;
  const td = (t) => `<td style="padding:8px;border-bottom:1px solid ${C.line};font-size:12px;vertical-align:top">${t}</td>`;
  const table = `<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid ${C.line}">
    <tr>${['#', 'Scenario', 'Mobile', 'Demo', 'Request', 'Outcome', 'Result'].map(th).join('')}</tr>
    ${tests.map((t) => `<tr>${[t.n, t.short, t.mobile, t.demos, t.reqs].map(td).join('')}${td(t.outcome === 'Converted' ? pill(t.outcome, C.blue, C.blueBg) : pill(t.outcome, '#475569', '#f1f5f9'))}${td(res(t))}</tr>`).join('')}
  </table>`;
  const details = tests.map((t) => `<div style="border:1px solid ${t.pass ? C.line : '#fca5a5'};border-radius:10px;padding:12px 14px;margin:10px 0">
    <div style="font-weight:700;margin-bottom:4px">${t.title} ${res(t)}</div>${ul(t.items)}</div>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>Testing Report: Automatic Demo Conversion on Subscription Request (Live)</title></head><body style="margin:0;background:${C.bg};font-family:Arial,sans-serif;color:${C.ink};font-size:14px;line-height:1.55">
  <table width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 8px">
  <table width="700" cellspacing="0" cellpadding="0" style="max-width:700px;width:100%;background:#fff;border-radius:12px;overflow:hidden">
    <tr><td style="background:${C.brand};color:#fff;padding:22px 26px">
      <div style="font-size:12px;letter-spacing:1px;opacity:.85">QA TESTING REPORT · LIVE</div>
      <div style="font-size:22px;font-weight:700">Automatic Demo Conversion on Subscription Request</div>
      <div style="font-size:13px;opacity:.9">NewCRM &amp; ClassMonitor (Live) · 28 Dec 2026</div></td></tr>
    <tr><td style="padding:22px 26px">
      <p style="margin-top:0">Hi [Name],</p>
      <p>${intro}</p>
      <table width="100%" cellspacing="0" cellpadding="0"><tr>${card(tests.length, 'Tests run', C.ink)}${card(passed, 'Passed', C.green)}${card(failed, 'Failed', failed ? C.red : C.mute)}${card(all.length, 'Requests created', C.blue)}</tr></table>
      ${h('Results overview')}
      <img src="${chartSrc}" width="640" alt="Chart: ${passed} of ${tests.length} tests passed" style="width:100%;max-width:640px;border:1px solid ${C.line};border-radius:10px">
      ${h('1. What the feature does')}
      <p>When a CRM agent creates a Subscription Request for a customer, the system checks whether that customer had a demo earlier. The demo is automatically marked as Converted when all of these conditions are met:</p>
      ${ul(conditions)}
      ${h('2. How we tested')}
      ${ul(how)}
      ${h('3. Test summary')}
      ${table}
      ${h('4. Test details')}
      ${details}
      ${h('5. Not covered in this round')}
      ${ul(notCovered)}
      ${h('6. Conclusion')}
      <div style="background:${C.greenBg};border-radius:10px;padding:14px;color:#14532d">${conclusion}</div>
      <p style="margin-top:22px">Regards,<br>[Your Name]</p>
    </td></tr></table></td></tr></table></body></html>`;
}

(async () => {
  await renderChart();
  const file = path.join(OUT, 'report.html');
  fs.writeFileSync(file, buildHtml('report-chart.png'));
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await b.newPage({ viewport: { width: 760, height: 1100 } });
  await p.goto(`file:///${file.replace(/\\/g, '/')}`);
  await p.screenshot({ path: path.join(OUT, 'report-preview.png') });
  await p.screenshot({ path: path.join(OUT, 'report-full.png'), fullPage: true });
  await b.close();
  const body = tests.map((t) => `${t.title} (${t.pass ? 'Pass' : 'Fail'})\n${t.items.map((i) => `- ${i}`).join('\n')}`).join('\n\n');
  console.log(body);
  console.log(file);
  const to = process.argv[2];
  if (!to) return;
  require('../../utils/helpers').loadEnvFile(path.join(__dirname, '..', '..', '.env'));
  const list = (a) => a.map((x) => `- ${x}`).join('\n');
  const text = ['Hi [Name],', intro, `1. What the feature does\n${list(conditions)}`, `2. How we tested\n${list(how)}`, `3. Test results\n\n${body}`, `4. Not covered in this round\n${list(notCovered)}`, `5. Conclusion\n${conclusion}`, 'Regards,\n[Your Name]'].join('\n\n');
  const transporter = require('nodemailer').createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_PORT || '465') === '465',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    tls: { rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED || 'false').toLowerCase() === 'true' },
  });
  const info = await transporter.sendMail({
    from: String(process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim(),
    to,
    subject: 'Testing Report: Automatic Demo Conversion on Subscription Request (Live)',
    text,
    html: buildHtml('cid:report-chart'),
    attachments: [{ filename: 'report-chart.png', path: CHART, cid: 'report-chart' }],
  });
  console.log('accepted', info.accepted.join(','), 'rejected', info.rejected.join(','));
})().catch((e) => { console.error(e); process.exit(1); });
