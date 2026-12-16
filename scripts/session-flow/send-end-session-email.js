const nodemailer = require('nodemailer');
const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));

function escapeHtml(value) {
  return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function main() {
  const to = String(process.env.SESSION_FLOW_EMAIL_TO || process.env.EMAIL_TO || '')
    .split(/[,;]+/).map((value) => value.trim()).filter(Boolean).join(', ');
  const from = String(process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
  const batchId = process.env.SESSION_FLOW_END_BATCH_ID || '-';
  const sessionId = process.env.SESSION_FLOW_END_SESSION_ID || '-';
  const teacher = process.env.SESSION_FLOW_TEACHER_PHONE || process.env.TEACHER_PHONE || '-';
  const target = String(process.env.SESSION_FLOW_TARGET || 'stage').toLowerCase();
  if (!to || !from) throw new Error('Email recipient or SMTP sender is missing.');

  const environment = target === 'prod' ? 'Production' : 'Stagelearn';
  const completedAt = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_PORT || '465') === '465',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    tls: { rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED || 'false').toLowerCase() === 'true' },
  });
  const subject = `${environment} Teacher Portal - Session Ended | Batch ${batchId} | Session ${sessionId}`;
  const text = `Teacher Portal session ended successfully.\nEnvironment: ${environment}\nBatch ID: ${batchId}\nSession ID: ${sessionId}\nTeacher: ${teacher}\nCompleted (IST): ${completedAt}`;
  const rows = [['Environment', environment], ['Batch ID', batchId], ['Session ID', sessionId], ['Teacher', teacher], ['Completed (IST)', completedAt]]
    .map(([label, value]) => `<tr><td><b>${escapeHtml(label)}</b></td><td>${escapeHtml(value)}</td></tr>`).join('');
  await transporter.sendMail({
    from, to, subject, text,
    html: `<h2>Teacher Portal - Session Ended</h2><p>The selected session was ended successfully.</p><table border="1" cellpadding="8" cellspacing="0">${rows}</table>`,
  });
  console.log(`End-session email sent for batch ${batchId}, session ${sessionId}.`);
}

main().catch((error) => { console.error(error.message || error); process.exitCode = 1; });
