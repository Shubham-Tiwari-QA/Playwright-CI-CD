/**
 * Sends subscription-flow CI status by SMTP (Nodemailer).
 * Same SMTP/.env pattern as storefront + CRM-order jobs.
 *
 * Env:
 *   EMAIL_TO / SUB_FLOW_EMAIL_TO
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

async function main() {
  const root = path.join(__dirname, '..', '..');
  const reportDir = path.join(root, 'playwright-report-subscription-flow');
  const zipPath = path.join(root, 'playwright-report-subscription-flow.zip');
  const summaryPath = path.join(root, 'reports', 'subscription-flow-execution-summary.txt');
  const junitPath = path.join(reportDir, 'junit.xml');

  if (!fs.existsSync(path.join(reportDir, 'index.html')) && !fs.existsSync(zipPath) && !fs.existsSync(summaryPath)) {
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
  const status =
    (process.env.SUB_FLOW_STATUS || pickFromSummary(summaryText, 'Status') || 'UNKNOWN').trim();
  if (/^(ABORTED|NOT_BUILT)$/i.test(status)) {
    console.log(`Skipping email because status is ${status}`);
    return;
  }
  const phone = pickFromSummary(summaryText, 'Phone') || process.env.FLOW_PHONE || '';
  const pkg = pickFromSummary(summaryText, 'Package') || process.env.FLOW_PACKAGE || '';

  const to = (process.env.SUB_FLOW_EMAIL_TO || process.env.EMAIL_TO || '').trim();
  const from = (process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
  if (!to) throw new Error('Set SUB_FLOW_EMAIL_TO or EMAIL_TO');
  if (!from) throw new Error('Set EMAIL_FROM or SMTP_USER');

  const host = requireEnv('SMTP_HOST');
  const port = Number(process.env.SMTP_PORT || 465);
  const user = requireEnv('SMTP_USER');
  const pass = requireEnv('SMTP_PASS');

  const via = (process.env.SUB_FLOW_EMAIL_VIA || 'Local Button').trim();
  const subject = `Subscription Flow (${via}) - ${status} - Passed ${counts.passed}/${counts.total} - ${istStamp()} IST`;
  const statusColor = /success/i.test(status) ? '#0a7a32' : /fail/i.test(status) ? '#b00020' : '#555';

  const html = `
    <html><body style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;">
      <h2>Buy Offline → Create Batch → Assign Teacher</h2>
      <table cellpadding="6" cellspacing="0" border="1" style="border-collapse:collapse;">
        <tr><td><b>When (IST)</b></td><td>${istStamp()}</td></tr>
        <tr><td><b>Status</b></td><td style="color:${statusColor};font-weight:bold;">${status}</td></tr>
        <tr><td><b>Phone</b></td><td>${phone || '—'}</td></tr>
        <tr><td><b>Package</b></td><td>${pkg || '—'}</td></tr>
        <tr><td><b>Total</b></td><td>${counts.total}</td></tr>
        <tr><td><b>Passed</b></td><td>${counts.passed}</td></tr>
        <tr><td><b>Failed</b></td><td>${counts.failed}</td></tr>
        <tr><td><b>Skipped</b></td><td>${counts.skipped}</td></tr>
      </table>
      <p>Full Playwright HTML report ZIP is attached when available.</p>
      <pre>${(summaryText || 'No summary file').replace(/</g, '&lt;')}</pre>
    </body></html>
  `;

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

  console.log(`Sending subscription-flow status to ${to} ...`);
  const info = await transporter.sendMail({
    from,
    to,
    subject,
    html,
    text: summaryText || subject,
    attachments,
  });

  console.log('Email sent.');
  console.log(`messageId: ${info.messageId}`);
  console.log(`response: ${info.response}`);
}

main().catch((err) => {
  console.error(String(err && err.stack ? err.stack : err));
  process.exit(1);
});
