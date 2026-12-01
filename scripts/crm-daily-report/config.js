const path = require('path');
const { loadEnvFile } = require('../../utils/helpers');

const ROOT = path.resolve(__dirname, '../..');
const ENV_PATH = path.join(ROOT, '.env');
const LOG_DIR = path.join(ROOT, 'logs', 'crm-daily-report');
const STATE_DIR = path.join(ROOT, 'state', 'crm-daily-report');
const ARTIFACT_DIR = path.join(ROOT, 'artifacts', 'crm-daily-report');

loadEnvFile(ENV_PATH);

function required(name) {
  const value = (process.env[name] || '').trim();
  if (!value) {
    throw new Error(
      `Missing required setting ${name} in .env. Save credentials in ${ENV_PATH} and retry.`
    );
  }
  return value;
}

function optional(name) {
  return (process.env[name] || '').trim();
}

function loadConfig() {
  const smtpPort = Number(optional('SMTP_PORT') || '465');
  const emailFrom = optional('EMAIL_FROM') || optional('SMTP_USER');

  return {
    root: ROOT,
    envPath: ENV_PATH,
    logDir: LOG_DIR,
    stateDir: STATE_DIR,
    artifactDir: ARTIFACT_DIR,
    crm: {
      url: required('CRM_URL'),
      username: required('CRM_USERNAME'),
      password: required('CRM_PASSWORD'),
      freshPath: optional('CRM_FRESH_LEADS_PATH'),
      repeatPath: optional('CRM_REPEAT_LEADS_PATH'),
    },
    email: {
      to: required('EMAIL_TO'),
      from: emailFrom || required('EMAIL_FROM'),
    },
    smtp: {
      host: optional('SMTP_HOST') || 'smtp.gmail.com',
      port: smtpPort,
      secure: smtpPort === 465,
      user: required('SMTP_USER'),
      pass: required('SMTP_PASS'),
      // Default true; email.js auto-falls back if antivirus SSL scan breaks verify.
      // Set SMTP_TLS_REJECT_UNAUTHORIZED=false to skip strict verify always.
      rejectUnauthorized: optional('SMTP_TLS_REJECT_UNAUTHORIZED').toLowerCase() !== 'false',
    },
    retries: {
      maxAttempts: Number(optional('CRM_REPORT_MAX_ATTEMPTS') || '3'),
      delayMs: Number(optional('CRM_REPORT_RETRY_DELAY_MS') || '15000'),
    },
  };
}

module.exports = {
  ROOT,
  ENV_PATH,
  LOG_DIR,
  STATE_DIR,
  ARTIFACT_DIR,
  loadConfig,
};
