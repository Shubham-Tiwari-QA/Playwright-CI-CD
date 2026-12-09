/**
 * Email after Teacher Demo Complete (user-preference flow).
 * Uses same SMTP as subscription-flow (.env SMTP_* / EMAIL_*).
 */
const nodemailer = require('nodemailer');
const path = require('path');
const fs = require('fs');
const { loadEnvFile } = require('../../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '..', '.env'));

function normalizeRecipients(raw) {
  return String(raw || '')
    .split(/[,;\n\r]+/)
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(s))
    .filter((s, i, arr) => arr.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i);
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function row(label, value) {
  return `<tr>
    <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;width:180px;"><b>${esc(label)}</b></td>
    <td style="padding:8px 10px;border:1px solid #e2e8f0;">${esc(value || '—')}</td>
  </tr>`;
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

function readLastRun(target) {
  const t = target === 'prod' || target === 'live' ? 'prod' : 'stage';
  const p = path.join(__dirname, `last-run.${t}.json`);
  try {
    if (!fs.existsSync(p)) return {};
    return JSON.parse(fs.readFileSync(p, 'utf8') || '{}');
  } catch (_) {
    return {};
  }
}

async function sendDemoCompleteEmail(opts = {}) {
  const toRaw =
    opts.to ||
    process.env.USER_PREF_EMAIL_TO ||
    process.env.EMAIL_TO ||
    '';
  const recipients = normalizeRecipients(toRaw);
  if (!recipients.length) {
    throw new Error('Mail recipients missing. Email add karo.');
  }

  const host = (process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const from = (process.env.EMAIL_FROM || user || '').trim();
  if (!host || !user || !pass || !from) {
    throw new Error('SMTP settings missing in .env (SMTP_HOST/USER/PASS, EMAIL_FROM)');
  }

  const target = opts.target || process.env.USER_PREF_TARGET || 'stage';
  const state = { ...readLastRun(target), ...(opts.state || {}) };
  const result = opts.result || {};
  const ok = result.ok !== false;
  const envLabel = target === 'prod' ? 'LIVE (classmonitor.com)' : 'Stage (stagelearn)';

  const subject = ok
    ? `[ClassMonitor] Demo marked complete · ${envLabel}`
    : `[ClassMonitor] Enrollment workflow failed · ${envLabel}`;

  const html = `<!doctype html><html><body style="font-family:Segoe UI,Arial,sans-serif;background:#f1f5f9;padding:20px;">
  <div style="max-width:640px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:${ok ? '#0f766e' : '#b91c1c'};color:#fff;padding:16px 20px;">
      <h1 style="margin:0;font-size:18px;">Enrollment Automation Report</h1>
      <p style="margin:6px 0 0;opacity:.9;font-size:13px;">${esc(istStamp())} IST · ClassMonitor QA</p>
    </div>
    <div style="padding:18px 20px;">
      <p style="margin:0 0 14px;color:#334155;">
        ${ok
          ? 'The teacher demo was marked <b>Complete</b> successfully in the teacher portal.'
          : 'The enrollment workflow did not complete successfully. Details are below.'}
      </p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;color:#0f172a;">
        ${row('Environment', envLabel)}
        ${row('Status', ok ? 'PASS' : 'FAIL')}
        ${row('Steps', result.steps || opts.steps || '—')}
        ${row('Parent phone', state.phone10 || result.phone || '—')}
        ${row('Package', `${state.packageLabel || ''} (${state.packageId || '—'})`)}
        ${row('Teacher', `${state.teacherName || ''} (${state.teacherId || '—'})`)}
        ${row('Demo / Slot', state.demoId || state.completedSlotId || '—')}
        ${row('Preferred time', state.preferredTime || state.slotTime || '—')}
        ${row('Tests', `${result.passed || 0}/${result.total || 0} passed`)}
      </table>
    </div>
  </div>
</body></html>`;

  const plainText = [
    `Teacher Demo Complete · ${envLabel}`,
    `Status: ${ok ? 'PASS' : 'FAIL'}`,
    `Phone: ${state.phone10 || result.phone || ''}`,
    `Package: ${state.packageLabel || ''} (${state.packageId || ''})`,
    `Teacher: ${state.teacherName || ''} (${state.teacherId || ''})`,
    `Steps: ${result.steps || opts.steps || ''}`,
  ].join('\n');

  const strictTls = process.env.SMTP_TLS_REJECT_UNAUTHORIZED === 'true';
  const createTransport = (rejectUnauthorized) =>
    nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      tls: { rejectUnauthorized },
    });

  let transporter = createTransport(strictTls);
  try {
    await transporter.verify();
  } catch (err) {
    if (strictTls && /self-signed|certificate/i.test(String(err.message || err))) {
      transporter = createTransport(false);
      await transporter.verify();
    } else {
      throw err;
    }
  }

  const info = await transporter.sendMail({
    from,
    to: recipients,
    subject,
    html,
    text: plainText,
  });

  return {
    ok: true,
    to: recipients.join(', '),
    messageId: info.messageId,
    response: info.response,
  };
}

module.exports = {
  sendDemoCompleteEmail,
  normalizeRecipients,
  readLastRun,
};

if (require.main === module) {
  sendDemoCompleteEmail({
    to: process.env.USER_PREF_EMAIL_TO || process.env.EMAIL_TO,
    target: process.env.USER_PREF_TARGET || 'stage',
  })
    .then((r) => {
      console.log('Email sent →', r.to);
      console.log(r.messageId);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
