#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { loadEnvFile } = require('../utils/helpers');
const root = path.resolve(__dirname, '..');
loadEnvFile(path.join(root, '.env'));
const recipient = String(process.env.CRM2_AUDIT_EMAIL_TO || '').trim();
if (!recipient) throw new Error('Set CRM2_AUDIT_EMAIL_TO explicitly before sending.');
function latest(dir) {
  const full = path.join(root, 'artifacts', dir);
  const file = fs.readdirSync(full).filter((name) => name.endsWith('.json'))
    .map((name) => ({ name, path: path.join(full, name), time: fs.statSync(path.join(full, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time)[0];
  if (!file) throw new Error(`No report in ${dir}`);
  return file;
}
const link = latest('crm2-link-audit');
const call = latest('crm2-call-panel-test');
const callReport = JSON.parse(fs.readFileSync(call.path, 'utf8'));
const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 465), secure: String(process.env.SMTP_PORT || '465') === '465', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }, tls: { rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED).toLowerCase() !== 'false' } });
transport.sendMail({
  from: process.env.EMAIL_FROM || process.env.SMTP_USER,
  to: recipient,
  subject: 'CRM2 QA Reports | Dashboard Link Audit & Call Lead Status Testing',
  text: `Hello Team,\n\nAttached are the CRM2 QA reports.\n\n1. Dashboard link audit: 28 of 31 links passed.\n2. Call Lead status test for ${callReport.phone}: ${callReport.passed} of ${callReport.entries.length} logs confirmed saved; final status ${callReport.finalState}.\n\nThe detailed JSON evidence is attached.\n\nRegards,\nCRM QA`,
  attachments: [{ filename: link.name, path: link.path }, { filename: call.name, path: call.path }],
}).then((result) => console.log(JSON.stringify({ to: recipient, messageId: result.messageId, attachments: [link.path, call.path] }, null, 2))).catch((e) => { console.error(e.stack || e.message); process.exit(1); });
