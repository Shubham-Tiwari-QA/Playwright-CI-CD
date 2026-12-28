const nodemailer = require('nodemailer');
const path = require('path');
const { loadEnvFile } = require('../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '.env'));

const to = process.argv[2] || 'shubham@classmonitor.com';
const subject = 'Stage Testing Report: Available Teacher Search (3 of 4 Weekly Slots Rule)';

const sections = [
  ['p', 'Hi [Client Name],'],
  ['p', 'We have completed testing of the updated Available Teacher search on the stage environment. The new rule is working as expected.'],
  ['h', 'What the feature does'],
  ['p', 'When a start date, day and time are selected, the search checks that slot for 4 consecutive weeks. A teacher is shown as available only when at least 3 of those 4 weeks are free.'],
  ['h', 'How we tested'],
  ['p', 'We used the Available Teachers page in the stage admin panel.'],
  ['ol', [
    'We searched for teachers using a start date, day and time.',
    "We checked each teacher's booked sessions with Search Occupied Sessions.",
    'We counted how many of the 4 weekly dates were free and compared that with the search result.',
  ]],
  ['p', 'For a start date of 25 Dec 2026, the 4 weeks checked were:'],
  ['ul', [
    'Friday: 25 Dec, 1 Jan, 8 Jan, 15 Jan',
    'Monday: 28 Dec, 4 Jan, 11 Jan, 18 Jan',
    'Wednesday: 30 Dec, 6 Jan, 13 Jan, 20 Jan',
  ]],
  ['p', 'The other days follow the same pattern, starting from the first matching day on or after the start date.'],
  ['h', 'Scenarios tested'],
  ['s', '1. 4 of 4 weeks free: teacher shown (Pass)'],
  ['ul', [
    'Start date 25 Dec 2026, Saturday 6:00 PM',
    'Avible Teacher and Group Teacher 11 had no bookings and were listed.',
  ]],
  ['s', '2. 3 of 4 weeks free: teacher shown (Pass)'],
  ['ul', [
    'Start date 1 Jan 2027, Monday 6:00 PM: Avible Teacher (Batch 770), booked only on 4 Jan',
    'Start date 1 Jan 2027, Monday 11:00 AM: Teacher Feedbook (Batch 768) and Test, ID 120 (Batch 769), booked only on 4 Jan',
    'Start date 8 Jan 2027, Monday 11:00 AM: Teacher Diya (Batch 766), booked only on 11 Jan',
    'Start date 8 Jan 2027, Monday 1:00 AM: ONE TEACh (Batch 731), booked only on 11 Jan',
    'All of these teachers were listed.',
  ]],
  ['s', '3. 2 of 4 weeks free: teacher hidden (Pass)'],
  ['ul', [
    'Start date 25 Dec 2026',
    'Group Teacher 11, Friday 10:00 AM (Batch 760), booked on 8 Jan and 15 Jan',
    'Avible Teacher, Monday 6:00 PM (Batch 770), booked on 28 Dec and 4 Jan',
    'Teacher Feedbook and Test, ID 120, Monday 11:00 AM (Batches 768 and 769), booked on 28 Dec and 4 Jan',
    'None of these teachers were listed.',
  ]],
  ['s', '4. 1 of 4 weeks free: teacher hidden (Pass)'],
  ['ul', [
    'Start date 25 Dec 2026',
    'Teacher Diya, Monday 11:00 AM (Batch 766)',
    'ONE TEACh, Monday 1:00 AM (Batch 731)',
    'Both were booked on 28 Dec, 4 Jan and 11 Jan, and neither was listed.',
  ]],
  ['s', '5. 0 of 4 weeks free: teacher hidden (Pass)'],
  ['ul', [
    'Start date 25 Dec 2026',
    'Group Teacher 11, Monday 6:00 PM (Batch 758)',
    'Avible Teacher, Monday 2:30 PM (Batches 763 and 777)',
    'Taylor, Monday 3:30 PM (Batch 757) and Wednesday 3:30 PM (Batch 759)',
    'Co Teacher, Wednesday 4:00 AM (Batch 553)',
    'GT JOY, Wednesday 12:00 AM (Batch 742)',
    'None of these teachers were listed.',
  ]],
  ['s', '6. Package filter (Pass)'],
  ['ul', ['The same rule applied when searching with the Mental Math Senior-48 Sessions package selected.']],
  ['h', 'Note on test dates'],
  ['p', 'No stage teacher had exactly 3 of 4 weeks free for the 25 Dec 2026 start date, so we verified that case with start dates of 1 Jan and 8 Jan 2027.'],
  ['h', 'Additional observation'],
  ['p', "Avible Teacher's 11:00 PM slot was not shown even though no sessions were booked at that time. This slot is configured twice on that teacher's profile. This appears to be separate from the 3-of-4 rule, and we suggest reviewing that slot setup."],
  ['h', 'Conclusion'],
  ['p', 'The Available Teacher search correctly applies the 3-of-4 weekly availability rule on stage.'],
  ['p', 'Please let us know if you have any questions or would like any additional scenarios tested.'],
];

const text = sections.map(([k, v]) => {
  if (k === 'ul') return v.map((x) => `- ${x}`).join('\n');
  if (k === 'ol') return v.map((x, i) => `${i + 1}. ${x}`).join('\n');
  return v;
}).join('\n\n') + '\n\nRegards,\n[Your Name]';

const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#222">${sections.map(([k, v]) => {
  if (k === 'h') return `<h3 style="margin:20px 0 6px">${v}</h3>`;
  if (k === 's') return `<p style="margin:12px 0 4px"><b>${v}</b></p>`;
  if (k === 'ul' || k === 'ol') return `<${k} style="margin:4px 0 10px">${v.map((x) => `<li>${x}</li>`).join('')}</${k}>`;
  return `<p style="margin:6px 0">${v}</p>`;
}).join('')}<p>Regards,<br>[Your Name]</p></div>`;

(async () => {
  const from = String(process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_PORT || '465') === '465',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    tls: { rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED || 'false').toLowerCase() === 'true' },
  });
  const info = await transporter.sendMail({ from, to, subject, text, html });
  console.log('accepted', info.accepted.join(','), 'rejected', info.rejected.join(','));
})().catch((e) => { console.error(e.message); process.exit(1); });
