/**
 * Sends subscription-flow status by SMTP (Nodemailer).
 * Plain-language HTML so any teammate understands what ran.
 *
 * Env:
 *   EMAIL_TO / SUB_FLOW_EMAIL_TO  (comma / semicolon / newline separated — multiple OK)
 *   EMAIL_FROM / SMTP_USER
 *   SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS
 *   SUB_FLOW_STATUS (SUCCESS/FAILURE/…)
 */
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));
loadEnvFile('E:\\ClassMonitor-Automation\\.env');

function requireEnv(name) {
  const value = (process.env[name] || '').trim();
  if (!value) {
    throw new Error(`${name} is missing in .env`);
  }
  return value;
}

function readSummary(summaryPath) {
  if (!fs.existsSync(summaryPath)) return null;
  return fs.readFileSync(summaryPath, 'utf8');
}

function parseCountsFromJunit(junitPath) {
  if (!fs.existsSync(junitPath)) {
    return { total: 0, passed: 0, failed: 0, skipped: 0 };
  }
  const text = fs.readFileSync(junitPath, 'utf8');
  const tests = Number((text.match(/tests="(\d+)"/) || [])[1] || 0);
  const failures = Number((text.match(/failures="(\d+)"/) || [])[1] || 0);
  const skipped = Number((text.match(/skipped="(\d+)"/) || [])[1] || 0);
  return {
    total: tests,
    failed: failures,
    skipped,
    passed: Math.max(tests - failures - skipped, 0),
  };
}

function istStamp() {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date());
}

function pickFromSummary(text, key) {
  if (!text) return '';
  const m = text.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Accept "a@x.com, b@y.com" / semicolon / newlines → unique valid list. */
function normalizeRecipients(raw) {
  return String(raw || '')
    .split(/[,;\n\r]+/)
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(s))
    .filter((s, i, arr) => {
      const lower = s.toLowerCase();
      return arr.findIndex((x) => x.toLowerCase() === lower) === i;
    });
}

function row(label, value) {
  return `<tr>
    <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;width:180px;"><b>${esc(label)}</b></td>
    <td style="padding:8px 10px;border:1px solid #e2e8f0;">${esc(value || '—')}</td>
  </tr>`;
}

async function main() {
  const root = path.join(__dirname, '..', '..');
  const reportDir = path.join(root, 'playwright-report-subscription-flow');
  const zipPath = path.join(root, 'playwright-report-subscription-flow.zip');
  const summaryPath = path.join(root, 'reports', 'subscription-flow-execution-summary.txt');
  const junitPath = path.join(reportDir, 'junit.xml');

  if (
    !fs.existsSync(path.join(reportDir, 'index.html')) &&
    !fs.existsSync(zipPath) &&
    !fs.existsSync(summaryPath)
  ) {
    throw new Error(
      'No subscription-flow report found. Run: npm run test:subscription-flow'
    );
  }

  if (!fs.existsSync(zipPath) && fs.existsSync(path.join(reportDir, 'index.html'))) {
    const { execSync } = require('child_process');
    execSync(
      `powershell -NoProfile -Command "Compress-Archive -Path '${reportDir}\\*' -DestinationPath '${zipPath}' -Force"`,
      { stdio: 'inherit' }
    );
  }

  const counts = parseCountsFromJunit(junitPath);
  const summaryText = readSummary(summaryPath) || '';
  const status = (
    process.env.SUB_FLOW_STATUS ||
    pickFromSummary(summaryText, 'Status') ||
    'UNKNOWN'
  ).trim();
  if (/^(ABORTED|NOT_BUILT)$/i.test(status)) {
    console.log(`Skipping email because status is ${status}`);
    return;
  }

  const phone =
    pickFromSummary(summaryText, 'Phone') || process.env.FLOW_PHONE || '';
  const pkg =
    pickFromSummary(summaryText, 'Package') || process.env.FLOW_PACKAGE || '';
  const packageId =
    pickFromSummary(summaryText, 'PackageId') ||
    process.env.FLOW_PACKAGE_ID ||
    '';
  const batchId = pickFromSummary(summaryText, 'BatchId') || '';
  const teacher =
    pickFromSummary(summaryText, 'Teacher') ||
    process.env.ASSIGN_TEACHER_FALLBACK_NAME ||
    '';
  const steps = pickFromSummary(summaryText, 'Steps') || '';
  const envLabel =
    pickFromSummary(summaryText, 'Environment') ||
    (String(process.env.FLOW_TARGET || '').toLowerCase() === 'prod'
      ? 'Production (classmonitor.com)'
      : 'Stage (stagelearn)');
  const meaning =
    pickFromSummary(summaryText, 'Meaning') ||
    (/success/i.test(status)
      ? 'All selected steps completed successfully.'
      : 'One or more steps failed. Review the details below and the attached report.');

  const recipients = normalizeRecipients(
    process.env.SUB_FLOW_EMAIL_TO || process.env.EMAIL_TO || ''
  );
  const to = recipients.join(', ');
  const from = (process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
  if (!recipients.length) {
    throw new Error('Set SUB_FLOW_EMAIL_TO or EMAIL_TO (one or more emails)');
  }
  if (!from) throw new Error('Set EMAIL_FROM or SMTP_USER');

  const host = requireEnv('SMTP_HOST');
  const port = Number(process.env.SMTP_PORT || 465);
  const user = requireEnv('SMTP_USER');
  const pass = requireEnv('SMTP_PASS');

  const via = (process.env.SUB_FLOW_EMAIL_VIA || 'Local Button').trim();
  const ok = /success/i.test(status);
  const statusColor = ok ? '#0a7a32' : /fail/i.test(status) ? '#b00020' : '#555';
  const statusWord = ok ? 'Passed' : /fail/i.test(status) ? 'Failed' : status;
  const when = istStamp();
  const verifyUrl = /production/i.test(envLabel)
    ? 'https://classmonitor.com/learn/admin/live_class/subscriptions'
    : 'https://stagelearn.classmonitor.com/learn/admin/live_class/subscriptions';

  const subject = ok
    ? `[ClassMonitor] Subscription flow passed · ${phone || 'n/a'} · ${pkg || 'package'}`
    : `[ClassMonitor] Subscription flow failed · ${phone || 'n/a'}`;

  const plainText = [
    'ClassMonitor — Subscription Flow Execution Report',
    '',
    'Purpose',
    'This email summarizes an automated admin workflow that validates or creates a live-class subscription, then creates a batch and assigns a teacher.',
    '',
    'Workflow steps',
    '  1. Buy Offline — create/confirm subscription and offline payment',
    '  2. Create Batch — create the live-class batch for the package',
    '  3. Assign Teacher — assign an available teacher (Test Teacher on Production)',
    '',
    `Result: ${statusWord}`,
    `Summary: ${meaning}`,
    '',
    `Executed at (IST): ${when}`,
    `Triggered from: ${via}`,
    `Environment: ${envLabel}`,
    `Registered mobile: ${phone || '—'}`,
    `Package: ${pkg || '—'}`,
    `Package ID: ${packageId || '—'}`,
    `Batch ID: ${batchId || '—'}`,
    `Teacher: ${teacher || '—'}`,
    `Steps executed: ${steps || '—'}`,
    `Automation result: Passed ${counts.passed}/${counts.total} · Failed ${counts.failed} · Skipped ${counts.skipped}`,
    '',
    `Admin verification: ${verifyUrl}`,
    '',
    '--- Technical summary ---',
    summaryText || '(no summary file)',
    '',
    'A Playwright HTML report ZIP is attached when available.',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:640px;margin:24px auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <div style="padding:20px 22px;background:${ok ? '#ecfdf5' : '#fef2f2'};border-bottom:1px solid #e2e8f0;">
      <div style="font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:#64748b;margin-bottom:6px;">ClassMonitor · Subscription Flow</div>
      <div style="font-size:22px;font-weight:700;color:${statusColor};">${esc(statusWord)}</div>
      <div style="margin-top:8px;font-size:14px;line-height:1.5;color:#334155;">${esc(meaning)}</div>
    </div>
    <div style="padding:20px 22px;">
      <p style="margin:0 0 8px;font-size:13px;font-weight:650;color:#0f172a;">Purpose</p>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.55;color:#334155;">
        This report covers an automated admin workflow that processes a live-class
        subscription end to end: <b>Buy Offline</b> (subscription),
        <b>Create Batch</b>, and <b>Assign Teacher</b>.
        Use the reference details below to verify the record in admin.
      </p>
      <p style="margin:0 0 8px;font-size:13px;font-weight:650;color:#0f172a;">Execution details</p>
      <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px;">
        ${row('Executed at (IST)', when)}
        ${row('Triggered from', via)}
        ${row('Environment', envLabel)}
        ${row('Registered mobile', phone)}
        ${row('Package', pkg)}
        ${row('Package ID', packageId)}
        ${row('Batch ID', batchId)}
        ${row('Teacher', teacher)}
        ${row('Steps executed', steps)}
        ${row('Automation result', `Passed ${counts.passed}/${counts.total} · Failed ${counts.failed} · Skipped ${counts.skipped}`)}
      </table>
      <p style="margin:16px 0 0;font-size:13px;color:#64748b;line-height:1.5;">
        Admin verification:
        <a href="${verifyUrl}" style="color:#0f766e;">Open subscriptions</a>
        · A Playwright HTML report ZIP is attached when available.
      </p>
      <details style="margin-top:14px;">
        <summary style="cursor:pointer;color:#0f766e;font-size:13px;">Technical summary</summary>
        <pre style="white-space:pre-wrap;background:#0f172a;color:#e2e8f0;padding:12px;border-radius:8px;font-size:12px;overflow:auto;">${esc(summaryText || 'No summary file')}</pre>
      </details>
    </div>
  </div>
</body></html>`;

  function createTransport(rejectUnauthorized) {
    return nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      tls: { rejectUnauthorized },
    });
  }

  const strictTls = process.env.SMTP_TLS_REJECT_UNAUTHORIZED === 'true';
  let transporter = createTransport(strictTls);
  console.log(`Verifying SMTP (rejectUnauthorized=${strictTls})...`);
  try {
    await transporter.verify();
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    if (!strictTls) throw err;
    if (/self-signed|certificate/i.test(msg)) {
      console.log('Retrying SMTP with TLS rejectUnauthorized=false');
      transporter = createTransport(false);
      await transporter.verify();
    } else {
      throw err;
    }
  }

  const attachments = [];
  if (fs.existsSync(zipPath)) {
    attachments.push({
      filename: 'playwright-report-subscription-flow.zip',
      path: zipPath,
    });
  }
  if (fs.existsSync(summaryPath)) {
    attachments.push({
      filename: 'subscription-flow-execution-summary.txt',
      path: summaryPath,
    });
  }

  console.log(
    `Sending subscription-flow status to ${recipients.length} recipient(s): ${to} ...`
  );
  const info = await transporter.sendMail({
    from,
    to: recipients,
    subject,
    html,
    text: plainText,
    attachments,
  });

  console.log('Email sent.');
  console.log(`to: ${to}`);
  console.log(`messageId: ${info.messageId}`);
  console.log(`response: ${info.response}`);
}

main().catch((err) => {
  console.error(String(err && err.stack ? err.stack : err));
  process.exit(1);
});
