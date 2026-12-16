#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { loadEnvFile } = require('../utils/helpers');

const root = path.resolve(__dirname, '..');
loadEnvFile(path.join(root, '.env'));
const reportDir = path.join(root, 'artifacts', 'crm2-test-lead-audit');
const recipient = String(process.env.CRM2_AUDIT_EMAIL_TO || '').trim();
if (!recipient) throw new Error('Set CRM2_AUDIT_EMAIL_TO explicitly before sending.');

const latest = fs.readdirSync(reportDir)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({ name, path: path.join(reportDir, name), mtime: fs.statSync(path.join(reportDir, name)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime)[0];
if (!latest) throw new Error('No CRM2 test-lead report found.');

const report = JSON.parse(fs.readFileSync(latest.path, 'utf8'));
const transport = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 465),
  secure: String(process.env.SMTP_PORT || '465') === '465',
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  tls: { rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED).toLowerCase() !== 'false' },
});

const mail = transport.sendMail({
  from: process.env.EMAIL_FROM || process.env.SMTP_USER,
  to: recipient,
  subject: 'CRM2 test-lead audit report',
  text: [
    'CRM2 test-lead audit completed in read-only mode.',
    'Tested: login, My Leads navigation, and safe Open-detail action.',
    'Not submitted: call, status, sale, assign, delete, edit, save, and mass-assignment controls.',
    `Report attachment: ${path.basename(latest.path)}`,
  ].join('\n'),
  html: `<h2>CRM2 test-lead audit</h2><p><b>Tested:</b> login, My Leads, and safe Open-detail action.</p><p><b>Not submitted:</b> call, status, sale, assign, delete, edit, save, and mass-assignment controls.</p><p>The detailed JSON report is attached.</p>`,
  attachments: [{ filename: path.basename(latest.path), path: latest.path }],
});

mail.then((result) => console.log(JSON.stringify({ to: recipient, messageId: result.messageId, report: latest.path }, null, 2)))
  .catch((error) => { console.error(error.stack || error.message); process.exit(1); });
