const nodemailer = require('nodemailer');
const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));

const to = process.argv[2] || 'shubham@classmonitor.com';
const subject = 'Testing Report: Automatic Demo Conversion on Subscription Request';

const tests = [
  ['Test 1: All conditions match', 'Pass', [
    'Mobile: +91 9940061610',
    'Demo 300: Public Speaking - 30 Sessions, completed, 9 Dec 2026',
    'Subscription Request 131: Nursery and Public Speaking - 30 Sessions',
    'Expected: Demo is converted',
    'Actual: Demo was converted at 11:06 AM, the same time the request was created',
  ]],
  ['Test 2: Demo is not completed', 'Pass', [
    'Mobile: +91 7000000022',
    'Demo 315: Public Speaking - 30 Sessions, status Aligned, 17 Dec 2026',
    'Subscription Request 132: Nursery and Public Speaking - 30 Sessions',
    'Expected: Demo is not converted',
    'Actual: Demo was not converted',
  ]],
  ['Test 3: Package does not match', 'Pass', [
    'Mobile: +91 9958473732',
    'Demo 298: 360° Math Program, completed, 9 Dec 2026',
    'Subscription Request 133: Nursery and Public Speaking - 30 Sessions',
    'Expected: Demo is not converted',
    'Actual: Demo was not converted',
  ]],
  ['Test 4: Country code does not match', 'Pass', [
    'Demo 319: +91 8606231698, 360° Math Program, completed, 27 Dec 2026',
    'Subscription Request 135: +1 8606231698, Nursery and 360° Math Program',
    'Expected: Demo is not converted',
    'Actual: Demo was not converted',
  ]],
  ['Test 5: Mobile number does not match', 'Pass', [
    'Demo 319: +91 8606231698, 360° Math Program, completed',
    'Subscription Request 136: +91 8500669900, Nursery and 360° Math Program',
    'Expected: Demo is not converted',
    'Actual: Demo was not converted',
  ]],
  ['Test 6: Demo is older than 30 days', 'Pass', [
    'Mobile: +91 8596666691',
    'Demo 226: HIndi Live (group demo), completed, created on 2 Nov 2026',
    'Subscription Request 138: Nursery and HIndi Live (group demo)',
    'Expected: Demo is not converted',
    'Actual: Demo was not converted',
  ]],
  ['Test 7: Demo created within the last 30 days', 'Pass', [
    '+91 7744553366: Demo 318, Request 134',
    '+91 9119110551: Demo 320, Request 139',
    '+91 8319779155: Demo 321, Request 140',
    'All three were 360° Math Program demos, created and completed on 28 Dec 2026.',
    'Expected: Demos are converted',
    'Actual: All three demos were converted',
  ]],
];

const s = [
  ['p', 'Hi [Name],'],
  ['p', 'We have tested the automatic demo conversion feature on DevCRM and Stagelearn. All tested scenarios passed and the feature is working as expected.'],
  ['h', '1. What the feature does'],
  ['p', 'When a CRM agent creates a Subscription Request for a customer, the system checks whether that customer had a demo earlier. The demo is automatically marked as Converted when all of these conditions are met:'],
  ['ul', [
    'The demo status is Completed.',
    'The demo was created within the last 30 days.',
    'The country code and mobile number are the same on the demo and the Subscription Request.',
    'The demo\'s package matches any one of the packages in the Subscription Request.',
  ]],
  ['h', '2. How we tested'],
  ['ul', [
    'Environment: DevCRM and Stagelearn',
    'Test date: 28 Dec 2026',
    'We created Subscription Requests from DevCRM using Call Lead → SALE.',
    'Each request had two packages: Nursery and one live-class package.',
    'We then checked the Converted status of the demo on the Stagelearn Demos page.',
    'No orders were created from these requests.',
  ]],
  ['h', '3. Test results'],
  ...tests.flatMap(([t, st, items]) => [['t', t, st], ['ul', items]]),
  ['h', '4. Not covered in this round'],
  ['ul', [
    'Subscription Requests created through the Create Order link',
    'Deleted demos',
    'Demos that were already converted',
    'Multiple matching demos for the same customer',
  ]],
  ['h', '5. Conclusion'],
  ['p', 'The automatic demo conversion feature is working as expected. Completed status, the 30-day window from the demo creation date, country code, mobile number and package matching all behaved correctly. The demo was marked Converted as soon as a matching Subscription Request was created.'],
];

const text = s.map(([k, v, st]) => {
  if (k === 'ul') return v.map((x) => `- ${x}`).join('\n');
  if (k === 'ol') return v.map((x, i) => `${i + 1}. ${x}`).join('\n');
  if (k === 't') return `${v} (${st})`;
  return v;
}).join('\n\n') + '\n\nRegards,\n[Your Name]';

const ui = require('./report-ui');

(async () => {
  if (to === '--preview') { console.log(await ui.preview(tests)); return; }
  await ui.renderChart();
  const html = ui.buildHtml(tests, 'cid:report-chart');
  const from = String(process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_PORT || '465') === '465',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    tls: { rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED || 'false').toLowerCase() === 'true' },
  });
  const info = await transporter.sendMail({ from, to, subject, text, html, attachments: [{ filename: 'report-chart.png', path: ui.CHART, cid: 'report-chart' }] });
  console.log('accepted', info.accepted.join(','), 'rejected', info.rejected.join(','));
})().catch((e) => { console.error(e.message); process.exit(1); });
