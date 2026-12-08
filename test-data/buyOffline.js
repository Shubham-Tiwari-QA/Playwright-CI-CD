const path = require('path');
const { loadEnvFile } = require('../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '.env'));

function env(name, fallback = '') {
  const value = process.env[name];
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  return String(value).trim();
}

/**
 * Stagelearn admin: Extras → Buy Offline W/O OTP.
 * Login reuses STAGELEARN_ADMIN_EMAIL / STAGELEARN_ADMIN_PASSWORD.
 */
function loadBuyOfflineConfig() {
  const phoneRaw = env('BUY_OFFLINE_PHONE', '8556007755');
  const phoneDigits = phoneRaw.replace(/\D/g, '');

  return {
    browserChannel: env('PLAYWRIGHT_CHANNEL', 'chrome'),
    loginUrl: env(
      'STAGELEARN_ADMIN_LOGIN_URL',
      'https://stagelearn.classmonitor.com/learn/admin/login'
    ),
    email: env('STAGELEARN_ADMIN_EMAIL', env('DEVCRM_LOGIN_EMAIL')),
    password: env('STAGELEARN_ADMIN_PASSWORD'),
    phone10: phoneDigits.slice(-10),
    userName: env('BUY_OFFLINE_USER_NAME', 'Test automation'),
    userEmail: env('BUY_OFFLINE_USER_EMAIL', 'automation@classmonitor.com'),
    location: env('BUY_OFFLINE_LOCATION', 'Indore'),
    referredBy: env('BUY_OFFLINE_REFERRED_BY', 'School'),
    studentName: env('BUY_OFFLINE_STUDENT_NAME', 'Child automation'),
    studentClass: env('BUY_OFFLINE_STUDENT_CLASS', 'Class 1'),
    // Prefer a 1-1 live class that still has Create-Batch tracks (not already Active).
    packageText: env('BUY_OFFLINE_PACKAGE', 'Mental Math - 30 sessions'),
    programHeading: env('BUY_OFFLINE_PROGRAM', 'Mental Math - 30 sessions'),
    packageFilter: env('BUY_OFFLINE_PACKAGE_FILTER', 'Live Classes'),
    amount: env('BUY_OFFLINE_AMOUNT', '1200'),
    agentValue: env('BUY_OFFLINE_AGENT_VALUE', '521'),
  };
}

function assertRequired(config) {
  const missing = [];
  if (!config.email) missing.push('STAGELEARN_ADMIN_EMAIL');
  if (!config.password) missing.push('STAGELEARN_ADMIN_PASSWORD');
  if (!/^[6-9]\d{9}$/.test(config.phone10)) missing.push('BUY_OFFLINE_PHONE (10-digit mobile)');
  if (!config.amount) missing.push('BUY_OFFLINE_AMOUNT');
  if (missing.length) {
    throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
  }
}

module.exports = {
  loadBuyOfflineConfig,
  assertRequired,
};
