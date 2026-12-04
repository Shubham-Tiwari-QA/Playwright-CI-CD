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
 * Full offline subscription flow knobs.
 * Normally you only change:
 *   FLOW_PHONE / BUY_OFFLINE_PHONE
 *   FLOW_PACKAGE / BUY_OFFLINE_PACKAGE
 */
function loadSubscriptionFlowConfig() {
  const phoneRaw = env('FLOW_PHONE', env('BUY_OFFLINE_PHONE', '8556007755'));
  const phoneDigits = phoneRaw.replace(/\D/g, '');
  const packageText = env(
    'FLOW_PACKAGE',
    env('BUY_OFFLINE_PACKAGE', 'Public Speaking - 30 Sessions')
  );

  const start = new Date();
  start.setDate(start.getDate() + 4);
  const yyyy = start.getFullYear();
  const mm = String(start.getMonth() + 1).padStart(2, '0');
  const dd = String(start.getDate()).padStart(2, '0');
  const defaultStartDate = `${yyyy}-${mm}-${dd}`;

  return {
    browserChannel: env('PLAYWRIGHT_CHANNEL', 'chrome'),
    loginUrl: env(
      'STAGELEARN_ADMIN_LOGIN_URL',
      'https://stagelearn.classmonitor.com/learn/admin/login'
    ),
    email: env('STAGELEARN_ADMIN_EMAIL', env('DEVCRM_LOGIN_EMAIL')),
    password: env('STAGELEARN_ADMIN_PASSWORD'),

    // --- change these two for each run ---
    phone10: phoneDigits.slice(-10),
    packageText,
    packageId: env('FLOW_PACKAGE_ID', env('BUY_OFFLINE_PACKAGE_ID', env('ASSIGN_TEACHER_PACKAGE_ID', ''))),

    // buy offline form fields (all editable via .env)
    userName: env('BUY_OFFLINE_USER_NAME', 'Test automation'),
    userEmail: env('BUY_OFFLINE_USER_EMAIL', 'automation@classmonitor.com'),
    location: env('BUY_OFFLINE_LOCATION', 'Indore'),
    referredBy: env('BUY_OFFLINE_REFERRED_BY', 'School'),
    studentName: env('BUY_OFFLINE_STUDENT_NAME', 'Child automation'),
    studentDob: env('BUY_OFFLINE_STUDENT_DOB', '01-01-2018'),
    studentClass: env('BUY_OFFLINE_STUDENT_CLASS', 'Class 1'),
    programHeading: env('BUY_OFFLINE_PROGRAM', packageText),
    packageFilter: env('BUY_OFFLINE_PACKAGE_FILTER', 'Live Classes'),
    amount: env('BUY_OFFLINE_AMOUNT', '1200'),
    agentValue: env('BUY_OFFLINE_AGENT_VALUE', '521'),

    // batch + teacher
    subscriptionsUrl: env(
      'FLOW_SUBSCRIPTIONS_URL',
      'https://stagelearn.classmonitor.com/learn/admin/live_class/subscriptions'
    ),
    batchesUrl: env(
      'ASSIGN_TEACHER_BATCHES_URL',
      'https://stagelearn.classmonitor.com/learn/admin/live_class/batches'
    ),
    availableTeachersUrl: env(
      'ASSIGN_TEACHER_AVAILABLE_URL',
      'https://stagelearn.classmonitor.com/learn/admin/live_class/availableTeacher'
    ),
    trackId: env('FLOW_TRACK_ID', ''),
    startDate: env('FLOW_START_DATE', env('ASSIGN_TEACHER_START_DATE', defaultStartDate)),
    batchRemark: env('FLOW_BATCH_REMARK', 'automation'),
    preferDayIndex: Number(env('ASSIGN_TEACHER_DAY_INDEX', '0')),
    preferTime: env('ASSIGN_TEACHER_TIME', '15:30'),
    preferTimeLabel: env('ASSIGN_TEACHER_TIME_LABEL', '3:30 PM'),
    fallbackTeacherId: env('ASSIGN_TEACHER_FALLBACK_ID', '157'),
    fallbackTeacherName: env('ASSIGN_TEACHER_FALLBACK_NAME', 'Avible Teacher'),
    // Legacy: FLOW_SKIP_BUY=1 means do not buy. Prefer FLOW_DO_BUY.
    skipBuy: env('FLOW_SKIP_BUY', '0') === '1',
    // Step ticks (button UI). Default all on for full flow.
    doBuy: env('FLOW_DO_BUY', env('FLOW_SKIP_BUY', '0') === '1' ? '0' : '1') === '1',
    doBatch: env('FLOW_DO_BATCH', '1') === '1',
    doAssign: env('FLOW_DO_ASSIGN', '1') === '1',
  };
}

function assertRequired(config) {
  const missing = [];
  if (!config.email) missing.push('STAGELEARN_ADMIN_EMAIL');
  if (!config.password) missing.push('STAGELEARN_ADMIN_PASSWORD');
  if (!/^[6-9]\d{9}$/.test(config.phone10)) missing.push('FLOW_PHONE / BUY_OFFLINE_PHONE');
  if (!config.packageText) missing.push('FLOW_PACKAGE / BUY_OFFLINE_PACKAGE');
  if (missing.length) {
    throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
  }
}

module.exports = {
  loadSubscriptionFlowConfig,
  assertRequired,
};
