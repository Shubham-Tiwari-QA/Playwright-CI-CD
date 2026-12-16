/**
 * Sends Stagelearn session-flow CI report (Nodemailer).
 * Plain-language HTML so boss / company members understand what ran.
 *
 * Env:
 *   SESSION_FLOW_EMAIL_TO / EMAIL_TO
 *   EMAIL_FROM / SMTP_USER
 *   SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS
 */
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { loadEnvFile } = require('../../utils/helpers');
const { istStamp } = require('./write-run-details');

const ROOT = path.join(__dirname, '..', '..');
loadEnvFile(path.join(ROOT, '.env'));
loadEnvFile('E:\\ClassMonitor-Automation\\.env');

function readJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function readText(filePath) {
  if (!fs.existsSync(filePath)) return '';
  return fs.readFileSync(filePath, 'utf8');
}

function parseSummaryField(text, key) {
  if (!text) return '';
  const match = text.match(new RegExp(`^${key}:\\s*(.+)$`, 'mi'));
  return match ? match[1].trim() : '';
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

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function statusBadge(status) {
  const s = String(status || 'UNKNOWN').toUpperCase();
  const color =
    s === 'SUCCESS' || s === 'PASSED' || s === 'PASS'
      ? '#0a7a32'
      : s === 'FAILURE' || s === 'FAILED' || s === 'FAIL'
        ? '#b42318'
        : '#b54708';
  return `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${color};color:#fff;font-weight:700">${esc(s)}</span>`;
}

function stepsTable(steps) {
  if (!steps || !steps.length) {
    return '<p>Step list not available for this build.</p>';
  }
  const rows = steps
    .map((s, i) => {
      const ok = String(s.status || '').toUpperCase();
      const color =
        ok === 'PASS' || ok === 'DONE' || ok === 'OK'
          ? '#0a7a32'
          : ok === 'FAIL'
            ? '#b42318'
            : '#667085';
      return `<tr>
        <td>${i + 1}</td>
        <td>${esc(s.title)}</td>
        <td style="color:${color};font-weight:700">${esc(s.status || 'DONE')}</td>
        <td style="font-size:12px">${esc(s.detail || '-')}</td>
      </tr>`;
    })
    .join('');
  return `<table cellpadding="8" cellspacing="0" border="1" style="border-collapse:collapse;width:100%">
    <tr style="background:#f2f4f7">
      <th>#</th><th>Step (what we did)</th><th>Result</th><th>Details</th>
    </tr>
    ${rows}
  </table>`;
}

async function main() {
  const reportDir = path.join(ROOT, 'playwright-report-session-flow');
  const zipPath = path.join(ROOT, 'playwright-report-session-flow.zip');
  const summaryPath = path.join(ROOT, 'reports', 'session-flow-execution-summary.txt');
  const detailsPath = path.join(ROOT, 'reports', 'session-flow-run-details.json');
  const junitPath = path.join(reportDir, 'junit.xml');

  if (!fs.existsSync(path.join(reportDir, 'index.html')) && !fs.existsSync(zipPath) && !fs.existsSync(detailsPath)) {
    throw new Error(
      'No session-flow report found. Run Jenkinsfile.session-flow / npm run test:session-flow first.'
    );
  }

  if (!fs.existsSync(zipPath) && fs.existsSync(path.join(reportDir, 'index.html'))) {
    const { execSync } = require('child_process');
    execSync(
      `powershell -NoProfile -Command "Compress-Archive -Path '${reportDir}\\*' -DestinationPath '${zipPath}' -Force"`,
      { stdio: 'inherit' }
    );
  }

  const details = readJson(detailsPath) || {};
  const summaryText = readText(summaryPath);
  const counts = parseCountsFromJunit(junitPath);

  const to = (
    process.env.SESSION_FLOW_EMAIL_TO ||
    process.env.EMAIL_TO ||
    ''
  )
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ');
  const from = (process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
  if (!to) throw new Error('SESSION_FLOW_EMAIL_TO or EMAIL_TO missing');
  if (!from) throw new Error('EMAIL_FROM or SMTP_USER missing');

  const status =
    details.status ||
    parseSummaryField(summaryText, 'Status') ||
    process.env.SESSION_FLOW_STATUS ||
    'UNKNOWN';
  const build =
    details.buildNumber ||
    parseSummaryField(summaryText, 'Build') ||
    process.env.BUILD_NUMBER ||
    '-';
  const buildUrl =
    details.buildUrl ||
    parseSummaryField(summaryText, 'BuildURL') ||
    process.env.BUILD_URL ||
    '';
  const batchId = details.batchId || parseSummaryField(summaryText, 'BatchId') || '-';
  const batchName = details.batchName || parseSummaryField(summaryText, 'BatchName') || '-';
  const sessionId = details.sessionId || parseSummaryField(summaryText, 'SessionId') || '-';
  const sessionTime =
    details.sessionTime ||
    parseSummaryField(summaryText, 'SessionTime') ||
    '-';
  const sessionDay = details.sessionDay || parseSummaryField(summaryText, 'SessionDay') || '-';
  const teacherPhone =
    details.teacherPhone || parseSummaryField(summaryText, 'TeacherPhone') || '-';
  const duration = details.duration || parseSummaryField(summaryText, 'Duration') || '-';
  const total = details.total ?? counts.total;
  const passed = details.passed ?? counts.passed;
  const failed = details.failed ?? counts.failed;
  const passPct =
    details.passPct ||
    parseSummaryField(summaryText, 'PassPct') ||
    (total ? ((passed * 100) / total).toFixed(2) : '0.00');

  const steps = details.steps || [];
  const targetRaw = String(
    details.target ||
      parseSummaryField(summaryText, 'Target') ||
      process.env.SESSION_FLOW_TARGET ||
      process.env.FLOW_TARGET ||
      'stage'
  ).toLowerCase();
  const isProd =
    details.isProd === true ||
    targetRaw === 'prod' ||
    targetRaw === 'live' ||
    targetRaw === 'production' ||
    /Live \(Production\)/i.test(summaryText) ||
    /Live Session Flow/i.test(String(details.flowName || ''));
  const envLabel =
    details.envLabel ||
    parseSummaryField(summaryText, 'Environment') ||
    (isProd ? 'Live (Production)' : 'Stagelearn (Stage)');
  const reportTitle = isProd
    ? 'ClassMonitor — Live Session Flow Report'
    : 'ClassMonitor — Stagelearn Session Flow Report';

  const extraLinks = String(
    process.env.SESSION_FLOW_EXTRA_LINKS ||
      details.extraLinks ||
      parseSummaryField(summaryText, 'ExtraLinks') ||
      ''
  )
    .split(/\n|;/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      if (line.includes('|')) {
        const i = line.indexOf('|');
        return {
          label: line.slice(0, i).trim() || 'Link',
          url: line.slice(i + 1).trim(),
        };
      }
      return { label: 'Link', url: line };
    })
    .filter((x) => /^https?:\/\//i.test(x.url));

  const extraLinksHtml = extraLinks.length
    ? `<h3>Useful links</h3>
    <ul style="padding-left:18px;margin:0">
      ${extraLinks
        .map(
          (l) =>
            `<li style="margin:6px 0"><b>${esc(l.label)}:</b> <a href="${esc(l.url)}">${esc(
              l.url
            )}</a></li>`
        )
        .join('')}
    </ul>`
    : '';

  const viaLocal = String(build).includes('local') || /Local Button/i.test(summaryText);
  const subject = viaLocal
    ? `${isProd ? 'Live' : 'Stage'} Session Flow - ${status} - Batch ${batchId} / Session ${sessionId}`
    : `${isProd ? 'Live' : 'Stage'} Session Flow CI - Build #${build} - ${status} - Batch ${batchId} / Session ${sessionId}`;

  const html = `
  <html><body style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#222;line-height:1.45">
    <h2 style="margin-bottom:4px">${esc(reportTitle)}</h2>
    <p style="margin-top:0;color:#667085">Automated QA run for Live Class session update + teacher attendance + meeting on <b>${esc(envLabel)}</b>.</p>

    <p><b>Build status:</b> ${statusBadge(status)} &nbsp; <b>Environment:</b> ${esc(envLabel)}</p>

    <h3>What this email means (for management)</h3>
    <div style="background:#f8fafc;border:1px solid #e4e7ec;padding:12px 14px;border-radius:8px">
      <p style="margin:0 0 8px 0">
        This is <b>not</b> a sales/order report. This automation checks the <b>Live Class operations path</b> on <b>${esc(
          isProd ? 'Production (classmonitor.com)' : 'Stage (stagelearn)'
        )}</b>:
      </p>
      <ol style="margin:0;padding-left:18px">
        <li>Admin logs into <b>${esc(isProd ? 'Live Learn Admin' : 'Stagelearn Learn Admin')}</b>.</li>
        <li>Picks an available Live Class <b>batch</b>${isProd ? ' (prefer Test Teacher batches)' : ' (auto, unless fixed in .env)'}.</li>
        <li>Opens a <b>session</b> and sets date/time to <b>today’s current running slot</b> so the class is active now.</li>
        <li>Logs in as ${isProd ? 'the <b>Test Teacher only</b>' : 'the assigned <b>teacher</b>'}.</li>
        <li>Completes <b>teacher attendance</b>, <b>student attendance</b>, and <b>Create Meeting / Join Class</b>.</li>
      </ol>
      <p style="margin:10px 0 0 0">
        If status is <b>SUCCESS</b>, these steps worked on ${esc(
          isProd ? 'production' : 'staging'
        )} for the batch/session below.
        If <b>FAILURE</b>, one or more steps broke — open the attached Playwright ZIP / build for screenshots.
      </p>
    </div>

    <h3>This run — key details</h3>
    <table cellpadding="8" cellspacing="0" border="1" style="border-collapse:collapse;width:100%">
      <tr><td style="width:220px"><b>When (IST)</b></td><td>${esc(istStamp())}</td></tr>
      <tr><td><b>Environment</b></td><td>${esc(envLabel)}</td></tr>
      <tr><td><b>Build</b></td><td>#${esc(build)}</td></tr>
      <tr><td><b>Duration</b></td><td>${esc(duration)}</td></tr>
      <tr><td><b>Batch</b></td><td>${esc(batchName)} (ID ${esc(batchId)})</td></tr>
      <tr><td><b>Session ID</b></td><td>${esc(sessionId)}</td></tr>
      <tr><td><b>Session date/time set</b></td><td>Day ${esc(sessionDay)} · ${esc(sessionTime)} (today / running)</td></tr>
      <tr><td><b>Teacher phone</b></td><td>${esc(teacherPhone)}${isProd ? ' (Test Teacher)' : ''}</td></tr>
      <tr><td><b>Tests</b></td><td>Passed ${esc(passed)} / ${esc(total)} (Failed ${esc(failed)}) · ${esc(passPct)}%</td></tr>
      ${buildUrl ? `<tr><td><b>Build URL</b></td><td><a href="${esc(buildUrl)}">${esc(buildUrl)}</a></td></tr>` : ''}
    </table>

    <h3>Step-by-step result</h3>
    ${stepsTable(steps)}

    <h3>What was tested (plain language)</h3>
    <p>${esc(
      details.whatWeTested ||
        'Admin session datetime update on Stagelearn + teacher portal attendance + meeting verification.'
    )}</p>

    ${extraLinksHtml}

    <p style="margin-top:16px;color:#667085;font-size:12px">
      Attachments: Playwright HTML report ZIP (screenshots + traces when available), execution summary TXT, run-details JSON.
      Secrets/passwords are never included in this mail.
    </p>
  </body></html>`;

  // Corporate proxies often present a self-signed chain to smtp.gmail.com.
  // Default allow unless SMTP_TLS_REJECT_UNAUTHORIZED=true is set explicitly.
  const rejectUnauthorized =
    String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED || 'false').toLowerCase() ===
    'true';

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_PORT || '465') === '465',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    tls: {
      rejectUnauthorized,
    },
  });

  const attachments = [];
  if (fs.existsSync(zipPath)) {
    attachments.push({ filename: 'playwright-report-session-flow.zip', path: zipPath });
  }
  if (fs.existsSync(summaryPath)) {
    attachments.push({ filename: 'session-flow-execution-summary.txt', path: summaryPath });
  }
  if (fs.existsSync(detailsPath)) {
    attachments.push({ filename: 'session-flow-run-details.json', path: detailsPath });
  }

  const textBody =
    summaryText ||
    [
      `ClassMonitor ${isProd ? 'Live' : 'Stagelearn'} Session Flow`,
      `Environment: ${envLabel}`,
      `Status: ${status}`,
      `Build: #${build}`,
      `Batch: ${batchName} (${batchId})`,
      `Session: ${sessionId}`,
      `Time set: day ${sessionDay} ${sessionTime}`,
      `Teacher: ${teacherPhone}`,
      `Passed: ${passed}/${total}`,
    ].join('\n');

  const info = await transporter.sendMail({
    from,
    to,
    subject,
    html,
    text: textBody,
    attachments,
  });

  console.log('Session-flow email sent.');
  console.log(`To: ${to}`);
  console.log(`Subject: ${subject}`);
  console.log(`MessageId: ${info.messageId}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
