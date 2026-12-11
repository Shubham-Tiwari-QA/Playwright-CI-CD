/**
 * Email after user-preference button run — full flow summary (what happened).
 * Uses same SMTP as subscription-flow (.env SMTP_* / EMAIL_*).
 */
const nodemailer = require('nodemailer');
const path = require('path');
const fs = require('fs');
const { loadEnvFile } = require('../../utils/helpers');
const { parseSteps } = require('./run-state');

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

function istStamp(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return String(iso || '');
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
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

const STEP_META = {
  preference: {
    title: '1. User Preference',
    detail: (s) =>
      [
        s.formType ? `Form: ${s.formType}` : '',
        s.kit ? `Kit: ${s.kit}` : '',
        s.packageLabel || s.packageId
          ? `Package: ${s.packageLabel || ''} (${s.packageId || '—'})`
          : '',
        s.parentName ? `Parent: ${s.parentName}` : '',
        s.childName ? `Child: ${s.childName} (age ${s.childAge || '—'})` : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Enrollment preference form submitted',
  },
  demo: {
    title: '2. Demo Registration',
    detail: (s) =>
      [
        s.preferredDate ? `Date: ${s.preferredDate}` : '',
        s.preferredTime ? `Time: ${s.preferredTime}` : '',
        s.packageLabel || s.packageId
          ? `Package: ${s.packageLabel || ''} (${s.packageId || '—'})`
          : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Demo slot registered',
  },
  assign: {
    title: '3. Demo Assign (Admin)',
    detail: (s) =>
      [
        s.teacherName || s.teacherId
          ? `Teacher: ${s.teacherName || ''} (${s.teacherId || '—'})`
          : '',
        s.demoId ? `Demo ID: ${s.demoId}` : '',
        s.slotTime ? `Slot: ${s.slotTime}` : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Demo assigned to teacher',
  },
  complete: {
    title: '4. Teacher Demo Complete',
    detail: (s) =>
      [
        s.completedSlotId ? `Completed slot: ${s.completedSlotId}` : '',
        s.demoId ? `Demo ID: ${s.demoId}` : '',
        s.teacherName ? `Teacher: ${s.teacherName}` : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Teacher marked demo complete (+ ratings)',
  },
};

function stepOrderRank(name) {
  return { preference: 1, demo: 2, assign: 3, complete: 4 }[name] || 0;
}

/** State se clear proof ke step successfully finish hua */
function stepHasSuccessEvidence(name, state) {
  const s = state || {};
  if (name === 'preference') return !!(s.packageId || s.packageLabel);
  if (name === 'demo') return !!(s.preferredTime || s.preferredDate || s.packageId);
  if (name === 'assign') return !!(s.teacherId || s.demoId);
  if (name === 'complete') return !!(s.completedSlotId);
  return false;
}

function buildFlowSteps(requestedSteps, state, ok) {
  const selected = parseSteps(
    Array.isArray(requestedSteps) ? requestedSteps.join(',') : requestedSteps
  );
  const reached = String(state.lastStep || '').toLowerCase();
  const reachedRank = stepOrderRank(reached);

  return selected.map((name) => {
    const meta = STEP_META[name] || { title: name, detail: () => '' };
    let status = 'SKIPPED (not selected)';
    let tone = '#64748b';
    const rank = stepOrderRank(name);
    const evidence = stepHasSuccessEvidence(name, state);

    if (selected.includes(name)) {
      // Overall FAIL ho to bhi — saved proof (e.g. completedSlotId) = step DONE
      if (ok || evidence || (reachedRank && rank < reachedRank)) {
        status = 'DONE';
        tone = '#059669';
      } else if (reached === name) {
        status = 'FAILED during this step';
        tone = '#dc2626';
      } else if (reachedRank && rank > reachedRank) {
        status = 'NOT REACHED';
        tone = '#dc2626';
      } else {
        status = 'FAILED / NOT CONFIRMED';
        tone = '#dc2626';
      }
    }
    return {
      name,
      title: meta.title,
      status,
      tone,
      detail: meta.detail(state || {}),
    };
  });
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
  const stepsRaw = result.steps || opts.steps || state.lastStep || 'all';
  const flowSteps = buildFlowSteps(stepsRaw, state, ok);
  const stepsLabel = flowSteps.map((s) => s.name).join(' → ') || String(stepsRaw);
  const failReason = String(result.error || opts.error || '').trim();

  const subject = ok
    ? `[ClassMonitor] Full flow PASS · ${envLabel} · ${stepsLabel}`
    : `[ClassMonitor] Full flow FAIL · ${envLabel} · ${stepsLabel}`;

  const flowHtml = flowSteps
    .map(
      (s) => `<tr>
      <td style="padding:10px 12px;border:1px solid #e2e8f0;vertical-align:top;">
        <div style="font-weight:700;color:#0f172a;">${esc(s.title)}</div>
        <div style="margin-top:4px;font-size:13px;color:#475569;">${esc(s.detail)}</div>
      </td>
      <td style="padding:10px 12px;border:1px solid #e2e8f0;width:160px;vertical-align:top;">
        <span style="display:inline-block;padding:4px 8px;border-radius:999px;background:${s.tone};color:#fff;font-size:12px;font-weight:700;">${esc(s.status)}</span>
      </td>
    </tr>`
    )
    .join('');

  const html = `<!doctype html><html><body style="font-family:Segoe UI,Arial,sans-serif;background:#f1f5f9;padding:20px;">
  <div style="max-width:720px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:${ok ? '#0f766e' : '#b91c1c'};color:#fff;padding:16px 20px;">
      <h1 style="margin:0;font-size:18px;">Enrollment Full Flow Report</h1>
      <p style="margin:6px 0 0;opacity:.9;font-size:13px;">${esc(istStamp())} IST · ClassMonitor QA</p>
    </div>
    <div style="padding:18px 20px;">
      <p style="margin:0 0 14px;color:#334155;">
        Button run finished for <b>${esc(stepsLabel)}</b>.
        ${ok ? 'Below is what happened in this flow.' : 'Run did not finish successfully — see step status below.'}
      </p>

      <h2 style="margin:0 0 8px;font-size:15px;color:#0f172a;">Run summary</h2>
      <table style="width:100%;border-collapse:collapse;font-size:14px;color:#0f172a;margin-bottom:18px;">
        ${row('Environment', envLabel)}
        ${row('Status', ok ? 'PASS' : 'FAIL')}
        ${row('Steps selected', stepsLabel)}
        ${row('Parent phone', state.phone10 || result.phone || '—')}
        ${row('Alt phone', state.altPhone || result.altPhone || '—')}
        ${row('Package', `${state.packageLabel || ''} (${state.packageId || '—'})`)}
        ${row('Form / Kit', `${state.formType || result.formType || '—'} / ${state.kit || result.kitMode || '—'}`)}
        ${row('Teacher', `${state.teacherName || ''} (${state.teacherId || '—'})`)}
        ${row('Demo / Slot', state.demoId || state.completedSlotId || '—')}
        ${row('Preferred time', state.preferredTime || state.slotTime || '—')}
        ${row('Last saved step', state.lastStep || '—')}
        ${row('Tests', `${result.passed || 0}/${result.total || 0} passed`)}
        ${failReason ? row('Failure', failReason) : ''}
        ${row('Started', result.startedAt ? istStamp(result.startedAt) + ' IST' : '—')}
        ${row('Finished', result.finishedAt ? istStamp(result.finishedAt) + ' IST' : '—')}
      </table>

      <h2 style="margin:0 0 8px;font-size:15px;color:#0f172a;">What happened (step by step)</h2>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:0;">
        ${flowHtml || row('Flow', 'No steps')}
      </table>
    </div>
  </div>
</body></html>`;

  const plainText = [
    `Enrollment Full Flow · ${envLabel}`,
    `Status: ${ok ? 'PASS' : 'FAIL'}`,
    `Steps: ${stepsLabel}`,
    `Phone: ${state.phone10 || result.phone || ''}`,
    `Package: ${state.packageLabel || ''} (${state.packageId || ''})`,
    `Teacher: ${state.teacherName || ''} (${state.teacherId || ''})`,
    `Last step: ${state.lastStep || ''}`,
    failReason ? `Failure: ${failReason}` : '',
    '',
    'What happened:',
    ...flowSteps.map((s) => `- ${s.title}: ${s.status} — ${s.detail}`),
  ]
    .filter(Boolean)
    .join('\n');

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
  buildFlowSteps,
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
