const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..', '..', 'artifacts', 'demo-conversion');
const CHART = path.join(OUT, 'report-chart.png');

const rows = [
  ['1', 'All conditions match', '+91 9940061610', '300', '131', 'Converted'],
  ['2', 'Demo not completed', '+91 7000000022', '315', '132', 'Not converted'],
  ['3', 'Package mismatch', '+91 9958473732', '298', '133', 'Not converted'],
  ['4', 'Country code mismatch', '+91 / +1 8606231698', '319', '135', 'Not converted'],
  ['5', 'Mobile number mismatch', '+91 8500669900', '319', '136', 'Not converted'],
  ['6', 'Demo older than 30 days', '+91 8596666691', '226', '138', 'Not converted'],
  ['7', 'Demo created within 30 days', '+91 7744553366<br>+91 9119110551<br>+91 8319779155', '318<br>320<br>321', '134<br>139<br>140', 'Converted'],
];

const C = { ink: '#1f2937', mute: '#6b7280', line: '#e5e7eb', brand: '#e11d48', green: '#15803d', greenBg: '#dcfce7', blue: '#2563eb', blueBg: '#dbeafe', bg: '#f3f4f6' };

function chartHtml() {
  const bars = [
    ['Demo status check', 1, 1],
    ['Package match check', 2, 2],
    ['Country code & mobile check', 2, 2],
    ['30-day window check', 2, 2],
  ];
  const bar = ([l, v, t]) => `<div style="display:flex;align-items:center;margin:10px 0;font-size:13px">
    <div style="width:190px;color:${C.ink}">${l}</div>
    <div style="flex:1;background:#eef2f7;border-radius:6px;height:18px"><div style="width:${(v / t) * 100}%;height:18px;background:#22c55e;border-radius:6px"></div></div>
    <div style="width:60px;text-align:right;font-weight:700;color:${C.green}">${v}/${t}</div></div>`;
  return `<html><body style="margin:0;font-family:Arial,sans-serif;background:#fff">
  <div id="c" style="width:640px;padding:20px;box-sizing:border-box">
    <div style="display:flex;gap:28px;align-items:center">
      <div style="text-align:center">
        <div style="width:130px;height:130px;border-radius:50%;background:conic-gradient(#22c55e 0 100%, #e5e7eb 0);display:flex;align-items:center;justify-content:center">
          <div style="width:92px;height:92px;border-radius:50%;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center">
            <b style="font-size:24px;color:${C.ink}">100%</b><span style="font-size:11px;color:${C.mute}">Passed</span></div></div>
        <div style="font-size:12px;color:${C.mute};margin-top:8px">7 of 7 tests</div>
      </div>
      <div style="flex:1">
        <div style="font-weight:700;color:${C.ink};font-size:14px">Tests passed by condition</div>
        ${bars.map(bar).join('')}
      </div>
    </div>
    <div style="margin-top:18px;font-weight:700;color:${C.ink};font-size:14px">Demo outcomes across 9 Subscription Requests</div>
    <div style="display:flex;height:26px;border-radius:6px;overflow:hidden;margin-top:8px;color:#fff;font-size:12px;font-weight:700;text-align:center;line-height:26px">
      <div style="width:44.4%;background:#2563eb">4 Converted</div><div style="width:55.6%;background:#94a3b8">5 Not converted</div></div>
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

function buildHtml(tests, chartSrc) {
  const th = (t) => `<th style="text-align:left;padding:8px;background:#f9fafb;border-bottom:1px solid ${C.line};font-size:12px;color:${C.mute}">${t}</th>`;
  const td = (t) => `<td style="padding:8px;border-bottom:1px solid ${C.line};font-size:12px;vertical-align:top">${t}</td>`;
  const table = `<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid ${C.line}">
    <tr>${['#', 'Scenario', 'Mobile', 'Demo', 'Request', 'Outcome', 'Result'].map(th).join('')}</tr>
    ${rows.map((r) => `<tr>${r.slice(0, 5).map(td).join('')}${td(r[5] === 'Converted' ? pill(r[5], C.blue, C.blueBg) : pill(r[5], '#475569', '#f1f5f9'))}${td(pill('Pass', C.green, C.greenBg))}</tr>`).join('')}
  </table>`;
  const details = tests.map(([t, , items]) => `<div style="border:1px solid ${C.line};border-radius:10px;padding:12px 14px;margin:10px 0">
    <div style="font-weight:700;margin-bottom:4px">${t} ${pill('Pass', C.green, C.greenBg)}</div>${ul(items)}</div>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:${C.bg};font-family:Arial,sans-serif;color:${C.ink};font-size:14px;line-height:1.55">
  <table width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 8px">
  <table width="700" cellspacing="0" cellpadding="0" style="max-width:700px;width:100%;background:#fff;border-radius:12px;overflow:hidden">
    <tr><td style="background:${C.brand};color:#fff;padding:22px 26px">
      <div style="font-size:12px;letter-spacing:1px;opacity:.85">QA TESTING REPORT</div>
      <div style="font-size:22px;font-weight:700">Automatic Demo Conversion on Subscription Request</div>
      <div style="font-size:13px;opacity:.9">DevCRM &amp; Stagelearn · 28 Dec 2026</div></td></tr>
    <tr><td style="padding:22px 26px">
      <p style="margin-top:0">Hi [Name],</p>
      <p>We have tested the automatic demo conversion feature on DevCRM and Stagelearn. All tested scenarios passed and the feature is working as expected.</p>
      <table width="100%" cellspacing="0" cellpadding="0"><tr>${card('7', 'Tests run', C.ink)}${card('7', 'Passed', C.green)}${card('0', 'Failed', C.mute)}${card('9', 'Requests created', C.blue)}</tr></table>
      ${h('Results overview')}
      <img src="${chartSrc}" width="640" alt="Chart: 7 of 7 tests passed" style="width:100%;max-width:640px;border:1px solid ${C.line};border-radius:10px">
      ${h('1. What the feature does')}
      <p>When a CRM agent creates a Subscription Request for a customer, the system checks whether that customer had a demo earlier. The demo is automatically marked as Converted when all of these conditions are met:</p>
      ${ul(['The demo status is Completed.', 'The demo was created within the last 30 days.', 'The country code and mobile number are the same on the demo and the Subscription Request.', "The demo's package matches any one of the packages in the Subscription Request."])}
      ${h('2. How we tested')}
      ${ul(['We created Subscription Requests from DevCRM using Call Lead → SALE.', 'Each request had two packages: Nursery and one live-class package.', 'We then checked the Converted status of the demo on the Stagelearn Demos page.', 'No orders were created from these requests.'])}
      ${h('3. Test summary')}
      ${table}
      ${h('4. Test details')}
      ${details}
      ${h('5. Not covered in this round')}
      ${ul(['Subscription Requests created through the Create Order link', 'Deleted demos', 'Demos that were already converted', 'Multiple matching demos for the same customer'])}
      ${h('6. Conclusion')}
      <div style="background:${C.greenBg};border-radius:10px;padding:14px;color:#14532d">The automatic demo conversion feature is working as expected. Completed status, the 30-day window from the demo creation date, country code, mobile number and package matching all behaved correctly. The demo was marked Converted as soon as a matching Subscription Request was created.</div>
      <p style="margin-top:22px">Regards,<br>[Your Name]</p>
    </td></tr></table></td></tr></table></body></html>`;
}

async function preview(tests) {
  await renderChart();
  const file = path.join(OUT, 'report.html');
  fs.writeFileSync(file, buildHtml(tests, 'report-chart.png'));
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await b.newPage({ viewport: { width: 760, height: 1100 } });
  await p.goto(`file:///${file.replace(/\\/g, '/')}`);
  await p.screenshot({ path: path.join(OUT, 'report-preview.png') });
  await b.close();
  return file;
}

module.exports = { CHART, renderChart, buildHtml, preview };
