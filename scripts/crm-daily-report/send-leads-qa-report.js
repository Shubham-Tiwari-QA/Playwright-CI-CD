#!/usr/bin/env node
/**
 * Send CRM2 Leads tabs/filters QA report email.
 */
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { loadConfig } = require('./config');

const REPORT_JSON = path.join(
  __dirname,
  '../../artifacts/crm-daily-report/leads-filter-probe/report-1797240794293.json'
);

function escapeHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildEmail() {
  const raw = JSON.parse(fs.readFileSync(REPORT_JSON, 'utf8'));
  const testedAt = new Date(raw.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const base = raw.base;

  // Manual Data Bank proof from live browser session (same day)
  const dataBankManual = [
    { filter: 'Buckets = Domestic', before: '14,90,300', after: '13,94,155', status: 'PASS' },
    { filter: 'Moved = Not Moved to Lead', before: '13,94,155', after: '1,01,064', status: 'PASS' },
    { filter: 'Phase = Buy Attempt', before: '1,01,064', after: '1,489', status: 'PASS' },
    { filter: 'Status = New Leads', before: '1,489', after: '1,466', status: 'PASS' },
    { filter: 'FB leads only = ON', before: '1,466', after: 'filtered', status: 'PASS' },
    { filter: 'Search name/phone = Facebook', before: '-', after: 'No leads found (expected)', status: 'PASS' },
  ];

  const pages = raw.report || [];
  const passPages = pages.filter((p) => p.loadOk);
  const failPages = pages.filter((p) => !p.loadOk);

  const subject = `QA Report: CRM2 Leads Tabs & Filters Check — ${new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`;

  const pageRowsHtml = pages
    .map((p) => {
      const status = p.loadOk ? 'PASS' : 'FAIL';
      const color = p.loadOk ? '#166534' : '#b91c1c';
      const bg = p.loadOk ? '#dcfce7' : '#fee2e2';
      const filters = (p.filters || []).filter((f) => f && f !== '5').join(', ') || '—';
      const tested = (p.tested || [])
        .map((t) => {
          if (t.filter === 'page-load') return 'page load only';
          const ch = t.changed ? 'count changed' : 'applied';
          return `${t.filter} → ${ch}${t.before && t.after && t.changed ? ` (${escapeHtml(t.before)} → ${escapeHtml(t.after)})` : ''}`;
        })
        .join('<br/>') || (p.notes || []).join('<br/>') || '—';
      const notes = (p.notes || []).join(' ') || '—';
      return `<tr>
        <td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">${escapeHtml(p.name)}</td>
        <td style="padding:8px;border:1px solid #e5e7eb;"><code>${escapeHtml(p.path)}</code></td>
        <td style="padding:8px;border:1px solid #e5e7eb;text-align:center;"><span style="background:${bg};color:${color};padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;">${status}</span></td>
        <td style="padding:8px;border:1px solid #e5e7eb;font-size:12px;">${escapeHtml(filters)}</td>
        <td style="padding:8px;border:1px solid #e5e7eb;font-size:12px;">${tested}</td>
        <td style="padding:8px;border:1px solid #e5e7eb;font-size:12px;color:#6b7280;">${escapeHtml(notes)}</td>
      </tr>`;
    })
    .join('');

  const manualRows = dataBankManual
    .map(
      (r) => `<tr>
      <td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(r.filter)}</td>
      <td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(r.before)}</td>
      <td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(r.after)}</td>
      <td style="padding:8px;border:1px solid #e5e7eb;color:#166534;font-weight:700;">${r.status}</td>
    </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="font-family:Segoe UI,Arial,sans-serif;color:#111827;line-height:1.45;background:#f8fafc;padding:16px;">
  <div style="max-width:980px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
    <div style="background:#0f172a;color:#fff;padding:20px 24px;">
      <div style="font-size:12px;opacity:.8;letter-spacing:.04em;text-transform:uppercase;">ClassMonitor QA</div>
      <h1 style="margin:6px 0 0;font-size:22px;">CRM2 Leads — Tabs & Filters QA Report</h1>
      <div style="margin-top:8px;font-size:13px;opacity:.9;">Environment: <b>${escapeHtml(base)}</b> &nbsp;|&nbsp; Tested: <b>${escapeHtml(testedAt)} IST</b></div>
    </div>

    <div style="padding:20px 24px;">
      <h2 style="font-size:16px;margin:0 0 10px;">1) Executive Summary</h2>
      <ul style="margin:0 0 18px;padding-left:18px;">
        <li><b>Total Leads menu tabs checked:</b> ${pages.length}</li>
        <li><b>Pages loaded successfully:</b> ${passPages.length}</li>
        <li><b>Pages failed:</b> ${failPages.length}${failPages.length ? ` (${failPages.map((p) => p.name).join(', ')})` : ''}</li>
        <li><b>Data Bank filters:</b> Verified manually with result-count changes (PASS)</li>
        <li><b>My Leads / Call History filters:</b> Verified with result-count changes (PASS)</li>
        <li><b>Critical defects:</b> Repitch Leads + Lead Dispositions return <b>504 Gateway Time-out</b></li>
      </ul>

      <h2 style="font-size:16px;margin:0 0 10px;">2) Data Bank — Detailed Filter Proof (Manual Browser)</h2>
      <p style="margin:0 0 8px;color:#4b5563;font-size:13px;">URL: <code>/admin/lead/leadbank?show=20</code></p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;font-size:13px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">Filter Applied</th>
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">Before</th>
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">After</th>
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">Status</th>
          </tr>
        </thead>
        <tbody>${manualRows}</tbody>
      </table>

      <h2 style="font-size:16px;margin:0 0 10px;">3) All Leads Tabs — Page + Filter Inventory</h2>
      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;font-size:13px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">Tab</th>
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">Path</th>
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">Load</th>
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">Filters Present</th>
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">Filter Test Result</th>
            <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;">Notes</th>
          </tr>
        </thead>
        <tbody>${pageRowsHtml}</tbody>
      </table>

      <h2 style="font-size:16px;margin:0 0 10px;">4) Defects / Failures</h2>
      <ol style="margin:0 0 18px;padding-left:18px;">
        <li><b>Lead Dispositions</b> (<code>/admin/reports/lead-disposition</code>) — <span style="color:#b91c1c;font-weight:700;">504 Gateway Time-out</span> (reproduced multiple times)</li>
        <li><b>Repitch Leads</b> (<code>/admin/lead/repitch/nextkit</code>) — <span style="color:#b91c1c;font-weight:700;">504 Gateway Time-out</span></li>
      </ol>

      <h2 style="font-size:16px;margin:0 0 10px;">5) Pass Highlights</h2>
      <ul style="margin:0 0 18px;padding-left:18px;">
        <li><b>My Leads:</b> Phase=Buy Attempt → 614 → No leads found; Status=open → 614 → 567</li>
        <li><b>Call History:</b> Status=open → 2 results → No leads found</li>
        <li><b>Followup / Team Leads / Recent Visitors / Lead Log / Source Report / Source Status / Partial Sales / DND / Call Logs / Add Lead:</b> Page load OK</li>
      </ul>

      <h2 style="font-size:16px;margin:0 0 10px;">6) Recommendation</h2>
      <ul style="margin:0;padding-left:18px;">
        <li>Investigate server/query timeout on <b>Lead Dispositions</b> and <b>Repitch Leads</b> (504).</li>
        <li>Other Leads tabs and core Data Bank filters are usable on CRM2.</li>
      </ul>
    </div>

    <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
      Auto-generated QA report from ClassMonitor Automation · CRM2 filter probe
    </div>
  </div>
</body>
</html>`;

  const text = [
    'CRM2 Leads — Tabs & Filters QA Report',
    `Environment: ${base}`,
    `Tested: ${testedAt} IST`,
    '',
    `Pages checked: ${pages.length}`,
    `Pass: ${passPages.length}`,
    `Fail: ${failPages.length} (${failPages.map((p) => p.name).join(', ') || 'none'})`,
    '',
    'Data Bank manual filter proof:',
    ...dataBankManual.map((r) => `- ${r.filter}: ${r.before} → ${r.after} [${r.status}]`),
    '',
    'Failures:',
    '- Lead Dispositions: 504 Gateway Time-out',
    '- Repitch Leads: 504 Gateway Time-out',
    '',
    'Full page table included in HTML email body.',
  ].join('\n');

  return { subject, html, text };
}

async function main() {
  const config = loadConfig();
  const to = (process.env.QA_REPORT_TO || 'shubham@classmonitor.com').trim();
  const { subject, html, text } = buildEmail();

  const transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
    tls: { rejectUnauthorized: config.smtp.rejectUnauthorized },
  });

  const info = await transporter.sendMail({
    from: config.email.from || config.smtp.user,
    to,
    subject,
    text,
    html,
  });

  console.log(JSON.stringify({ ok: true, to, subject, messageId: info.messageId }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
