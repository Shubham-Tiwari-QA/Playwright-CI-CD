/**
 * Sends CRM sale → Stagelearn order CI report by SMTP (Nodemailer).
 * Attaches Playwright ZIP + Excel verification sheet (which links/steps passed).
 *
 * Env:
 *   EMAIL_TO / CRM_ORDER_EMAIL_TO
 *   EMAIL_FROM / SMTP_USER
 *   SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS
 */
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { loadEnvFile } = require('../../utils/helpers');
const { main: buildVerificationSheet } = require('./build-verification-sheet');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));
loadEnvFile('E:\\ClassMonitor-Automation\\.env');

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

function parseSummaryField(text, key) {
  if (!text) return '';
  const match = text.match(new RegExp(`^${key}:\\s*(.+)$`, 'mi'));
  return match ? match[1].trim() : '';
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

function statusColor(status) {
  if (status === 'PASS') return '#0a7a32';
  if (status === 'FAIL') return '#b42318';
  if (status === 'SKIP') return '#b54708';
  return '#667085';
}

function verificationTableHtml(rows) {
  if (!rows || !rows.length) return '<p>No verification rows.</p>';
  const body = rows
    .map(
      (r) => `<tr>
      <td>${r.SNo}</td>
      <td>${String(r.LinkOrPage).replace(/</g, '&lt;')}</td>
      <td style="font-size:12px">${String(r.URL).replace(/</g, '&lt;')}</td>
      <td style="color:${statusColor(r.Status)};font-weight:700">${r.Status}</td>
      <td style="font-size:12px">${String(r.TestCase || '-').replace(/</g, '&lt;')}</td>
    </tr>`
    )
    .join('');
  return `<table cellpadding="6" cellspacing="0" border="1" style="border-collapse:collapse;width:100%">
    <tr style="background:#f2f4f7">
      <th>#</th><th>Link / Page verified</th><th>URL / Path</th><th>Status</th><th>Test case</th>
    </tr>
    ${body}
  </table>`;
}

async function main() {
  const root = path.join(__dirname, '..', '..');
  const reportDir = path.join(root, 'playwright-report-crm-order');
  const zipPath = path.join(root, 'playwright-report-crm-order.zip');
  const summaryPath = path.join(root, 'reports', 'crm-order-execution-summary.txt');
  const junitPath = path.join(reportDir, 'junit.xml');
  const xlsPath = path.join(root, 'reports', 'crm-order-verified-links.xls');
  const csvPath = path.join(root, 'reports', 'crm-order-verified-links.csv');

  if (!fs.existsSync(path.join(reportDir, 'index.html')) && !fs.existsSync(zipPath)) {
    throw new Error(
      'No CRM-order report found. Run Jenkinsfile.crm-order / npm run test:crm-order first.'
    );
  }

  if (!fs.existsSync(zipPath) && fs.existsSync(reportDir)) {
    const { execSync } = require('child_process');
    execSync(
      `powershell -NoProfile -Command "Compress-Archive -Path '${reportDir}\\*' -DestinationPath '${zipPath}' -Force"`,
      { stdio: 'inherit' }
    );
  }

  // Excel-like sheet: which links/steps verified in this build.
  let sheetRows = [];
  try {
    const sheet = buildVerificationSheet();
    sheetRows = sheet.rows || [];
  } catch (err) {
    console.warn('Verification sheet build skipped:', err.message || err);
  }

  const counts = parseCountsFromJunit(junitPath);
  const summaryText =
    readSummary(summaryPath) ||
    [
      'ClassMonitor CRM Sale → Stagelearn Order CI',
      `WhenIST: ${istStamp()}`,
      `Total: ${counts.total}`,
      `Passed: ${counts.passed}`,
      `Failed: ${counts.failed}`,
      `Skipped: ${counts.skipped}`,
    ].join('\n');

  const to = (process.env.CRM_ORDER_EMAIL_TO || process.env.EMAIL_TO || '').trim();
  const from = (process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
  if (!to) throw new Error('CRM_ORDER_EMAIL_TO or EMAIL_TO missing');
  if (!from) throw new Error('EMAIL_FROM or SMTP_USER missing');

  const status = parseSummaryField(summaryText, 'Status') || process.env.CRM_ORDER_STATUS || 'UNKNOWN';
  const build = parseSummaryField(summaryText, 'Build') || process.env.BUILD_NUMBER || '-';
  const passPct =
    parseSummaryField(summaryText, 'PassPct') ||
    (counts.total ? ((counts.passed * 100) / counts.total).toFixed(2) : '0.00');
  const buildUrl = parseSummaryField(summaryText, 'BuildURL') || process.env.BUILD_URL || '';
  const phone = parseSummaryField(summaryText, 'LeadPhone') || process.env.DEVCRM_LEAD_PHONE || '';
  const sheetPass = sheetRows.filter((r) => r.Status === 'PASS').length;
  const sheetFail = sheetRows.filter((r) => r.Status === 'FAIL').length;

  const subject = `CRM→Stagelearn Order CI - Build #${build} - ${status} - Passed ${counts.passed}/${counts.total}`;

  const html = `
  <html><body style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#222">
    <h2>CRM Sale → Stagelearn Create Order</h2>
    <table cellpadding="6" cellspacing="0" border="1" style="border-collapse:collapse">
      <tr><td><b>Status</b></td><td>${status}</td></tr>
      <tr><td><b>Build</b></td><td>#${build}</td></tr>
      <tr><td><b>When (IST)</b></td><td>${istStamp()}</td></tr>
      <tr><td><b>Lead phone</b></td><td>${phone || 'from .env'}</td></tr>
      <tr><td><b>Total tests</b></td><td>${counts.total}</td></tr>
      <tr><td><b>Passed</b></td><td>${counts.passed}</td></tr>
      <tr><td><b>Failed</b></td><td>${counts.failed}</td></tr>
      <tr><td><b>Pass %</b></td><td>${passPct}%</td></tr>
      <tr><td><b>Links verified (PASS)</b></td><td>${sheetPass}/${sheetRows.length} (FAIL ${sheetFail})</td></tr>
      ${buildUrl ? `<tr><td><b>Build URL</b></td><td><a href="${buildUrl}">${buildUrl}</a></td></tr>` : ''}
    </table>
    <h3>Verified links / pages (Excel attached)</h3>
    ${verificationTableHtml(sheetRows)}
    <p style="margin-top:12px">Attachments: <b>crm-order-verified-links.xls</b> (open in Excel), CSV, Playwright HTML ZIP.</p>
  </body></html>`;

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_PORT || '465') === '465',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    tls: {
      rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false',
    },
  });

  const attachments = [];
  if (fs.existsSync(xlsPath)) {
    attachments.push({ filename: 'crm-order-verified-links.xls', path: xlsPath });
  }
  if (fs.existsSync(csvPath)) {
    attachments.push({ filename: 'crm-order-verified-links.csv', path: csvPath });
  }
  if (fs.existsSync(zipPath)) {
    attachments.push({ filename: 'playwright-report-crm-order.zip', path: zipPath });
  }
  if (fs.existsSync(summaryPath)) {
    attachments.push({ filename: 'crm-order-execution-summary.txt', path: summaryPath });
  }

  const info = await transporter.sendMail({
    from,
    to,
    subject,
    html,
    text: summaryText,
    attachments,
  });

  console.log('CRM-order email sent.');
  console.log(`To: ${to}`);
  console.log(`Subject: ${subject}`);
  console.log(`MessageId: ${info.messageId}`);
  console.log(`Excel sheet attached: ${fs.existsSync(xlsPath)}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
