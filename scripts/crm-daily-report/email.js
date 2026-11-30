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

function buildReport({ freshCount, repeatCount, date = new Date() }) {
  const dateLabel = formatReportDate(date);
  const subject = `Daily CRM Lead Report - ${dateLabel}`;
  const text = [
    `Fresh Leads (All Time): ${freshCount}`,
    '',
    `Repeat Leads (Last 7 Days): ${repeatCount}`,
  ].join('\n');

  return { subject, text, dateLabel, dateKey: istDateKey(date) };
}

async function sendLeadReport(config, counts, logger) {
  const report = buildReport(counts);
  const transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass,
    },
  });

  logger.info('Verifying SMTP connection');
  await transporter.verify();

  logger.info('Sending lead report email', {
    to: config.email.to,
    subject: report.subject,
  });

  const info = await transporter.sendMail({
    from: config.email.from,
    to: config.email.to,
    subject: report.subject,
    text: report.text,
  });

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
