/**
 * Sends the daily classmonitor.com site-visit report by SMTP (Nodemailer).
 * Uses the same .env SMTP values as the CRM daily report.
 *
 * Env:
 *   EMAIL_TO / SF_EMAIL_TO
 *   EMAIL_FROM / SMTP_USER
 *   SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS
 *   SITE_BASE_URL (optional)
 */
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));
// Jenkins workspace may not contain .env (gitignored). Fall back to the local project copy.
loadEnvFile('E:\\ClassMonitor-Automation\\.env');

function requireEnv(name) {
  const value = (process.env[name] || '').trim();
  if (!value) {
    throw new Error(`${name} is missing in .env`);
  }
  return value;
}

function readSummary(summaryPath) {
  if (!fs.existsSync(summaryPath)) {
    return null;
  }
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

async function main() {
  const root = path.join(__dirname, '..', '..');
  const reportDir = path.join(root, 'playwright-report-storefront');
  const zipPath = path.join(root, 'playwright-report-storefront.zip');
  const summaryPath = path.join(root, 'reports', 'storefront-execution-summary.txt');
  const junitPath = path.join(reportDir, 'junit.xml');

  if (!fs.existsSync(path.join(reportDir, 'index.html')) && !fs.existsSync(zipPath)) {
    throw new Error(
      'No storefront report found. Run: npm run test:storefront (with PLAYWRIGHT_HTML_REPORT=playwright-report-storefront)'
    );
  }

  if (!fs.existsSync(zipPath) && fs.existsSync(reportDir)) {
    const { execSync } = require('child_process');
    execSync(
      `powershell -NoProfile -Command "Compress-Archive -Path '${reportDir}\\*' -DestinationPath '${zipPath}' -Force"`,
      { stdio: 'inherit' }
    );
  }

  const counts = parseCountsFromJunit(junitPath);
  const summaryText =
    readSummary(summaryPath) ||
    [
      'ClassMonitor Daily Site Visit',
      `WhenIST: ${istStamp()}`,
      `Site: ${(process.env.SITE_BASE_URL || 'https://classmonitor.com').replace(/\/$/, '')}`,
      `Total: ${counts.total}`,
      `Passed: ${counts.passed}`,
      `Failed: ${counts.failed}`,
      `Skipped: ${counts.skipped}`,
    ].join('\n');

  const to = (process.env.SF_EMAIL_TO || process.env.EMAIL_TO || '').trim();
  const from = (process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
  if (!to) {
    throw new Error('Set SF_EMAIL_TO or EMAIL_TO in .env');
  }
  if (!from) {
    throw new Error('Set EMAIL_FROM or SMTP_USER in .env');
  }

  const host = requireEnv('SMTP_HOST');
  const port = Number(process.env.SMTP_PORT || 465);
  const user = requireEnv('SMTP_USER');
  const pass = requireEnv('SMTP_PASS');

  const subject = `ClassMonitor daily site visit - Passed ${counts.passed}/${counts.total} - ${istStamp()} IST`;
  const html = `
    <html><body style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;">
      <h2>ClassMonitor daily site visit — full report</h2>
      <table cellpadding="6" cellspacing="0" border="1" style="border-collapse:collapse;">
        <tr><td><b>When (IST)</b></td><td>${istStamp()}</td></tr>
        <tr><td><b>Site</b></td><td>https://classmonitor.com</td></tr>
        <tr><td><b>Total</b></td><td>${counts.total}</td></tr>
        <tr><td><b>Passed</b></td><td>${counts.passed}</td></tr>
        <tr><td><b>Failed</b></td><td>${counts.failed}</td></tr>
        <tr><td><b>Skipped</b></td><td>${counts.skipped}</td></tr>
      </table>
      <h3>Pages</h3>
      <ul>
        <li>Home</li><li>Login</li><li>Playgroup</li><li>Nursery</li>
        <li>Grammar Live Class</li><li>Hindi Live Class</li>
      </ul>
      <p>Full Playwright HTML report ZIP is attached.</p>
      <pre>${summaryText.replace(/</g, '&lt;')}</pre>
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

  // Corporate antivirus SSL scan injects a self-signed cert on this PC.
  // Default to false unless SMTP_TLS_REJECT_UNAUTHORIZED is explicitly "true".
  const strictTls = process.env.SMTP_TLS_REJECT_UNAUTHORIZED === 'true';
  let transporter = createTransport(strictTls);
  console.log(`Verifying SMTP (rejectUnauthorized=${strictTls})...`);
  try {
    await transporter.verify();
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    if (!strictTls) {
      throw err;
    }
    if (/self-signed|certificate/i.test(msg)) {
      console.log('Retrying SMTP with TLS rejectUnauthorized=false (local SSL inspection)');
      transporter = createTransport(false);
      await transporter.verify();
    } else {
      throw err;
    }
  }

  const attachments = [];
  if (fs.existsSync(zipPath)) {
    attachments.push({
      filename: 'playwright-report-storefront.zip',
      path: zipPath,
    });
  }
  if (fs.existsSync(summaryPath)) {
    attachments.push({
      filename: 'storefront-execution-summary.txt',
      path: summaryPath,
    });
  }

  console.log(`Sending report to ${to} ...`);
  const info = await transporter.sendMail({
    from,
    to,
    subject,
    html,
    text: summaryText,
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
