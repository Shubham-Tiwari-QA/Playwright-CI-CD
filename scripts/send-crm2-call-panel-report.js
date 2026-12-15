#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { loadEnvFile } = require('../utils/helpers');

const root = path.resolve(__dirname, '..');
loadEnvFile(path.join(root, '.env'));
const recipient = String(process.env.CRM2_AUDIT_EMAIL_TO || '').trim();
if (!recipient) throw new Error('Set CRM2_AUDIT_EMAIL_TO explicitly before sending.');
const reportDir = path.join(root, 'artifacts', 'crm2-call-panel-test');
const latest = fs.readdirSync(reportDir).filter((name) => name.endsWith('.json'))
  .map((name) => ({ name, path: path.join(reportDir, name), mtime: fs.statSync(path.join(reportDir, name)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime)[0];
if (!latest) throw new Error('No call-panel test report found.');
const report = JSON.parse(fs.readFileSync(latest.path, 'utf8'));
const passed = report.entries.filter((entry) => entry.saved).map((entry) => entry.status);
const pending = report.entries.filter((entry) => !entry.saved).map((entry) => entry.status);
const transport = nodemailer.createTransport({
  host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 465), secure: String(process.env.SMTP_PORT || '465') === '465',
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  tls: { rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED).toLowerCase() !== 'false' },
});
transport.sendMail({
  from: process.env.EMAIL_FROM || process.env.SMTP_USER,
  to: recipient,
  subject: `QA Report | CRM2 Call Lead Status Testing | ${report.phone}`,
  text: `CRM2 QA TEST REPORT\n\nScope: Call Lead status logging for approved test lead ${report.phone}.\nExecution: ${report.startedAt} to ${report.finishedAt}.\n\nSummary\n- Statuses tested: ${report.entries.length}\n- Confirmed saved: ${report.passed}\n- Requires verification: ${report.failed}\n- Final lead status: ${report.finalState}\n- Follow-up: Not submitted\n\nConfirmed saved\n${passed.map((status) => `- ${status}`).join('\n')}\n\nRequires verification\n${pending.map((status) => `- ${status}`).join('\n')}\n\nControls covered: Call Lead panel, status selection, duration, notes, quick note, and Save.\n\nThe detailed machine-readable QA evidence is attached.`,
  html: `<div style="font-family:Arial,sans-serif;color:#1f2937;max-width:720px"><h2 style="color:#1d4ed8">CRM2 Call Lead – QA Test Report</h2><p><b>Test lead:</b> ${report.phone}<br><b>Execution window:</b> ${report.startedAt} to ${report.finishedAt}</p><table style="border-collapse:collapse;width:100%;margin:16px 0"><tr><th style="text-align:left;padding:8px;background:#e5e7eb">Metric</th><th style="text-align:left;padding:8px;background:#e5e7eb">Result</th></tr><tr><td style="padding:8px;border-bottom:1px solid #e5e7eb">Statuses tested</td><td style="padding:8px;border-bottom:1px solid #e5e7eb">${report.entries.length}</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e5e7eb">Confirmed saved</td><td style="padding:8px;border-bottom:1px solid #e5e7eb">${report.passed}</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e5e7eb">Requires verification</td><td style="padding:8px;border-bottom:1px solid #e5e7eb">${report.failed}</td></tr><tr><td style="padding:8px">Final lead status</td><td style="padding:8px">${report.finalState}</td></tr></table><h3 style="color:#15803d">Confirmed saved</h3><p>${passed.join(', ')}</p><h3 style="color:#b45309">Requires verification</h3><p>${pending.join(', ')}</p><p><b>Controls covered:</b> Call Lead panel, status selection, duration, notes, quick note, and Save.</p><p><b>Follow-up:</b> Not submitted.</p><p>The detailed QA evidence is attached.</p></div>`,
  attachments: [{ filename: latest.name, path: latest.path }],
}).then((result) => console.log(JSON.stringify({ to: recipient, messageId: result.messageId, report: latest.path }, null, 2)))
  .catch((error) => { console.error(error.stack || error.message); process.exit(1); });
