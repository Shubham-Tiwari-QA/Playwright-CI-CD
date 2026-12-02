const nodemailer = require('nodemailer');
const { istDateKey } = require('./logger');

function formatReportDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * counts shape:
 * {
 *   freshCount, repeatCount,
 *   fresh: { leadType, page, filters[], dateFrom, dateTo, dateRangeDisplay },
 *   repeat: { leadType, page, filters[], lastCallBefore, assignBefore },
 * }
 */
function buildReport(payload = {}, date = new Date()) {
  const dateLabel = formatReportDate(date);
  const subject = `Daily CRM Lead Report - ${dateLabel}`;

  const freshCount = payload.freshCount ?? payload.fresh?.count ?? '-';
  const repeatCount = payload.repeatCount ?? payload.repeat?.count ?? '-';

  const fresh = payload.fresh || {};
  const repeat = payload.repeat || {};

  const freshFilters = (fresh.filters || [
    'Lead Type: Fresh Leads',
    'Date filter: Time / Date Range (#leadsrange)',
    `From: ${fresh.dateFrom || '-'}`,
    `To: ${fresh.dateTo || '-'}`,
  ]).join('\n  - ');

  const repeatFilters = (repeat.filters || [
    'Lead Type: Repeat Leads',
    'Date filter: Last Call Before (#distLastCallBefore)',
    `Last Call Before: ${repeat.lastCallBefore || '-'}`,
    `Assign Before: ${repeat.assignBefore || '(CRM default / unchanged)'}`,
  ]).join('\n  - ');

  const text = [
    '========================================',
    '       DAILY CRM LEAD REPORT',
    `       Date: ${dateLabel}`,
    '========================================',
    '',
    '1) FRESH LEADS',
    '----------------------------------------',
    `Total Count              : ${freshCount}`,
    `Page                     : ${fresh.page || 'Lead Distribution'}`,
    `Lead Type Selected       : ${fresh.leadType || 'Fresh Leads'}`,
    `Time / Date Filter       : ${fresh.dateFilterName || 'Select date range (#leadsrange)'}`,
    `From Date-Time           : ${fresh.dateFrom || '-'}`,
    `To Date-Time             : ${fresh.dateTo || '-'}`,
    `Applied Range            : ${fresh.dateRangeDisplay || `${fresh.dateFrom || '-'} - ${fresh.dateTo || '-'}`}`,
    'Filters Applied:',
    `  - ${freshFilters}`,
    '',
    '2) REPEAT LEADS',
    '----------------------------------------',
    `Total Count              : ${repeatCount}`,
    `Page                     : ${repeat.page || 'Lead Distribution'}`,
    `Lead Type Selected       : ${repeat.leadType || 'Repeat Leads'}`,
    `Date Filter Used         : ${repeat.dateFilterName || 'Last Call Before'}`,
    `Last Call Before (Date)  : ${repeat.lastCallBefore || '-'}`,
    `Assign Before (Date)     : ${repeat.assignBefore || '(CRM default / unchanged)'}`,
    `Window Meaning           : Last 7 days end = today - 7 days on Last Call Before`,
    'Filters Applied:',
    `  - ${repeatFilters}`,
    '',
    '========================================',
    'SUMMARY',
    '----------------------------------------',
    `Fresh Leads (All Available Range): ${freshCount}`,
    `Repeat Leads (Last Call Before)  : ${repeatCount}`,
    '========================================',
    '',
    'Notes:',
    '- Fresh uses CRM earliest available date through current date/time on the Time filter.',
    '- Repeat uses Last Call Before = current date minus 7 days.',
    '- Assign Before is left as shown by CRM (not cleared/changed by the script).',
    '- This report is generated automatically from newcrm.classmonitor.com.',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f5f7fb;font-family:Segoe UI,Arial,sans-serif;color:#1f2937;">
  <div style="max-width:720px;margin:24px auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
    <div style="background:#111827;color:#fff;padding:18px 24px;">
      <div style="font-size:18px;font-weight:700;">Daily CRM Lead Report</div>
      <div style="font-size:13px;opacity:0.85;margin-top:4px;">${escapeHtml(dateLabel)}</div>
    </div>

    <div style="padding:20px 24px;">
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:18px;">
        <tr>
          <td style="padding:12px;border:1px solid #e5e7eb;border-radius:8px;background:#f9fafb;">
            <div style="font-size:12px;color:#6b7280;">Fresh Leads</div>
            <div style="font-size:28px;font-weight:700;color:#111827;">${escapeHtml(freshCount)}</div>
          </td>
          <td width="12"></td>
          <td style="padding:12px;border:1px solid #e5e7eb;border-radius:8px;background:#f9fafb;">
            <div style="font-size:12px;color:#6b7280;">Repeat Leads</div>
            <div style="font-size:28px;font-weight:700;color:#111827;">${escapeHtml(repeatCount)}</div>
          </td>
        </tr>
      </table>

      <h3 style="margin:0 0 8px;font-size:16px;">1) Fresh Leads</h3>
      <table width="100%" cellpadding="8" cellspacing="0" style="border-collapse:collapse;font-size:13px;margin-bottom:18px;">
        <tr style="background:#f3f4f6;">
          <td style="border:1px solid #e5e7eb;width:40%;"><b>Page</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(fresh.page || 'Lead Distribution')}</td>
        </tr>
        <tr>
          <td style="border:1px solid #e5e7eb;"><b>Lead Type</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(fresh.leadType || 'Fresh Leads')}</td>
        </tr>
        <tr style="background:#f3f4f6;">
          <td style="border:1px solid #e5e7eb;"><b>Time / Date Filter</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(fresh.dateFilterName || 'Select date range')}</td>
        </tr>
        <tr>
          <td style="border:1px solid #e5e7eb;"><b>From Date-Time</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(fresh.dateFrom || '-')}</td>
        </tr>
        <tr style="background:#f3f4f6;">
          <td style="border:1px solid #e5e7eb;"><b>To Date-Time</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(fresh.dateTo || '-')}</td>
        </tr>
        <tr>
          <td style="border:1px solid #e5e7eb;"><b>Applied Range</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(fresh.dateRangeDisplay || `${fresh.dateFrom || '-'} - ${fresh.dateTo || '-'}`)}</td>
        </tr>
        <tr style="background:#f3f4f6;">
          <td style="border:1px solid #e5e7eb;"><b>Total Count</b></td>
          <td style="border:1px solid #e5e7eb;"><b>${escapeHtml(freshCount)}</b></td>
        </tr>
      </table>

      <h3 style="margin:0 0 8px;font-size:16px;">2) Repeat Leads</h3>
      <table width="100%" cellpadding="8" cellspacing="0" style="border-collapse:collapse;font-size:13px;margin-bottom:18px;">
        <tr style="background:#f3f4f6;">
          <td style="border:1px solid #e5e7eb;width:40%;"><b>Page</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(repeat.page || 'Lead Distribution')}</td>
        </tr>
        <tr>
          <td style="border:1px solid #e5e7eb;"><b>Lead Type</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(repeat.leadType || 'Repeat Leads')}</td>
        </tr>
        <tr style="background:#f3f4f6;">
          <td style="border:1px solid #e5e7eb;"><b>Date Filter Used</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(repeat.dateFilterName || 'Last Call Before')}</td>
        </tr>
        <tr>
          <td style="border:1px solid #e5e7eb;"><b>Last Call Before</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(repeat.lastCallBefore || '-')}</td>
        </tr>
        <tr style="background:#f3f4f6;">
          <td style="border:1px solid #e5e7eb;"><b>Assign Before</b></td>
          <td style="border:1px solid #e5e7eb;">${escapeHtml(repeat.assignBefore || '(CRM default / unchanged)')}</td>
        </tr>
        <tr>
          <td style="border:1px solid #e5e7eb;"><b>Total Count</b></td>
          <td style="border:1px solid #e5e7eb;"><b>${escapeHtml(repeatCount)}</b></td>
        </tr>
      </table>

      <div style="font-size:12px;color:#6b7280;line-height:1.5;">
        <b>Notes</b><br/>
        Fresh uses CRM earliest available date through current date/time on the Time filter.<br/>
        Repeat uses Last Call Before = current date minus 7 days.<br/>
        Assign Before is left as shown by CRM (not cleared/changed by the script).
      </div>
    </div>
  </div>
</body>
</html>`;

  return { subject, text, html, dateLabel, dateKey: istDateKey(date) };
}

function isTlsCertError(err) {
  const msg = String(err && err.message ? err.message : err || '');
  return /self-signed|certificate|CERT_|UNABLE_TO_VERIFY|SSL|TLS/i.test(msg);
}

function createSmtpTransport(config, { rejectUnauthorized }) {
  return nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass,
    },
    tls: {
      minVersion: 'TLSv1.2',
      servername: config.smtp.host,
      // Antivirus SSL inspection (e.g. Avast) injects a local CA Node may not trust.
      rejectUnauthorized,
    },
  });
}

async function sendLeadReport(config, payload, logger) {
  const report = buildReport(payload);
  const preferStrict = config.smtp.rejectUnauthorized !== false;
  let rejectUnauthorized = preferStrict;
  let transporter = createSmtpTransport(config, { rejectUnauthorized });

  logger.info('Verifying SMTP connection', { rejectUnauthorized });
  try {
    await transporter.verify();
  } catch (err) {
    if (preferStrict && isTlsCertError(err)) {
      logger.warn(
        'SMTP TLS certificate rejected (likely antivirus SSL scan). Retrying with compatible TLS settings.',
        { message: err.message }
      );
      rejectUnauthorized = false;
      transporter = createSmtpTransport(config, { rejectUnauthorized });
      await transporter.verify();
    } else {
      throw err;
    }
  }

  logger.info('Sending lead report email', {
    to: config.email.to,
    subject: report.subject,
  });

  let info;
  try {
    info = await transporter.sendMail({
      from: config.email.from,
      to: config.email.to,
      subject: report.subject,
      text: report.text,
      html: report.html,
    });
  } catch (err) {
    if (rejectUnauthorized && isTlsCertError(err)) {
      logger.warn('SMTP send hit TLS certificate error; retrying with compatible TLS settings.', {
        message: err.message,
      });
      transporter = createSmtpTransport(config, { rejectUnauthorized: false });
      info = await transporter.sendMail({
        from: config.email.from,
        to: config.email.to,
        subject: report.subject,
        text: report.text,
        html: report.html,
      });
    } else {
      throw err;
    }
  }

  return {
    ...report,
    messageId: info.messageId,
    response: info.response,
  };
}

module.exports = {
  formatReportDate,
  buildReport,
  sendLeadReport,
};
