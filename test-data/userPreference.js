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
 * Stagelearn public Batch Enrollment forms:
 *  - /user-preference/one
 *  - /user-preference/group
 */
function loadUserPreferenceConfig() {
  const phoneRaw = env('USER_PREF_PHONE', env('FLOW_PHONE', '8556007755'));
  const phoneDigits = phoneRaw.replace(/\D/g, '');

  return {
    browserChannel: env('PLAYWRIGHT_CHANNEL', 'chrome'),
    baseUrl: env(
      'USER_PREF_BASE_URL',
      'https://stagelearn.classmonitor.com'
    ).replace(/\/$/, ''),
    formType: env('USER_PREF_FORM_TYPE', 'both'), // one | group | both
    phone10: phoneDigits.slice(-10),
    parentName: env('USER_PREF_PARENT_NAME', env('BUY_OFFLINE_USER_NAME', 'Test automation')),
    email: env(
      'USER_PREF_EMAIL',
      env('BUY_OFFLINE_USER_EMAIL', 'automation@classmonitor.com')
    ),
    childName: env(
      'USER_PREF_CHILD_NAME',
      env('BUY_OFFLINE_STUDENT_NAME', 'Child automation')
    ),
    childAge: env('USER_PREF_CHILD_AGE', '6'),
    executiveLabel: env(
      'USER_PREF_EXECUTIVE',
      env('BUY_OFFLINE_AGENT_NAME', 'Shubham Tiwari QA')
    ),
    // 1-1
    onePackageId: env('USER_PREF_ONE_PACKAGE_ID', '63'),
    onePackageLabel: env(
      'USER_PREF_ONE_PACKAGE',
      'Public Speaking - 30 Sessions'
    ),
    oneTrackId: env('USER_PREF_ONE_TRACK_ID', '50'),
    oneTrackLabel: env(
      'USER_PREF_ONE_TRACK',
      'Public Speaking - JavaScript'
    ),
    // group
    groupPackageId: env('USER_PREF_GROUP_PACKAGE_ID', '52'),
    groupPackageLabel: env(
      'USER_PREF_GROUP_PACKAGE',
      'Public Speaking Program'
    ),
    kitOption: env('USER_PREF_KIT', 'withoutkit'),
    paymentType: env('USER_PREF_PAYMENT_TYPE', 'full'), // full | partial
    paidAmount: env('USER_PREF_PAID_AMOUNT', '1000'),
    remainAmount: env('USER_PREF_REMAIN_AMOUNT', '0'),
    startDaysAhead: Number(env('USER_PREF_START_DAYS_AHEAD', '1')) || 1,
    dayChecks: env('USER_PREF_DAYS', 'Mon,Wed')
      .split(/[,;\s]+/)
      .map((d) => d.trim())
      .filter(Boolean),
    dayTime: env('USER_PREF_TIME', '15:00'),
    preferenceRemark: env(
      'USER_PREF_REMARK',
      'Prefer Mon/Wed 3:00 PM IST. Automation test enrollment.'
    ),
    screenshotPath: env(
      'USER_PREF_SCREENSHOT',
      path.join(__dirname, 'fixtures', 'payment-screenshot.png')
    ),
    headed: env('USER_PREF_HEADED', '1') !== '0',
  };
}

function assertRequired(config) {
  const missing = [];
  if (!/^[6-9]\d{9}$/.test(config.phone10)) {
    missing.push('USER_PREF_PHONE (10-digit mobile)');
  }
  if (!config.parentName) missing.push('USER_PREF_PARENT_NAME');
  if (!config.email) missing.push('USER_PREF_EMAIL');
  if (!config.childName) missing.push('USER_PREF_CHILD_NAME');
  if (!config.onePackageId) missing.push('USER_PREF_ONE_PACKAGE_ID');
  if (!config.groupPackageId) missing.push('USER_PREF_GROUP_PACKAGE_ID');
  if (missing.length) {
    throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
  }
}

module.exports = {
  loadUserPreferenceConfig,
  assertRequired,
};
