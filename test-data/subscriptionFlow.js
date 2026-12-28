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
 *   FLOW_TARGET = stage | prod  (prod = https://classmonitor.com)
 */
function resolveAdminBase() {
  const target = env('FLOW_TARGET', 'stage').toLowerCase();
  // Never let the Stage URL stored in .env leak into a Production run.
  // The local console keeps FLOW_ADMIN_BASE_URL at the active-tab URL, but
  // a direct CLI/Jenkins run can still inherit the Stage value from .env.
  if (target === 'prod' || target === 'live' || target === 'production') {
    return 'https://classmonitor.com';
  }
  const explicit = env('FLOW_ADMIN_BASE_URL');
  if (explicit) return explicit.replace(/\/$/, '');
  const login = env('STAGELEARN_ADMIN_LOGIN_URL');
  if (login) {
    try {
      const u = new URL(login);
      return `${u.protocol}//${u.host}`;
    } catch (_) {
      /* ignore */
    }
  }
  return 'https://stagelearn.classmonitor.com';
}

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

  const target = env('FLOW_TARGET', 'stage').toLowerCase();
  const isProd = target === 'prod' || target === 'live' || target === 'production';
  const adminBase = resolveAdminBase();
  const forceTestTeacher =
    env('FLOW_FORCE_TEST_TEACHER', isProd ? '1' : '0') === '1';

  // Prod can use LIVE_ADMIN_* if set; else same STAGELEARN_* keys.
  const email = isProd
    ? env('LIVE_ADMIN_EMAIL', env('STAGELEARN_ADMIN_EMAIL', env('DEVCRM_LOGIN_EMAIL')))
    : env('STAGELEARN_ADMIN_EMAIL', env('DEVCRM_LOGIN_EMAIL'));
  const password = isProd
    ? env('LIVE_ADMIN_PASSWORD', env('STAGELEARN_ADMIN_PASSWORD'))
    : env('STAGELEARN_ADMIN_PASSWORD');
  // Live admin is behind HTTP Basic Auth — same id/password as stage by default.
  const httpUser = env(
    'LIVE_HTTP_USER',
    env('LIVE_BASIC_USER', env('LIVE_ADMIN_EMAIL', email))
  );
  const httpPassword = env(
    'LIVE_HTTP_PASSWORD',
    env('LIVE_BASIC_PASSWORD', env('LIVE_ADMIN_PASSWORD', password))
  );
  const httpCredentials =
    isProd && httpUser && httpPassword
      ? { username: httpUser, password: httpPassword }
      : null;

  // Prod ignores stagelearn URL env overrides so .env stage links don't leak in.
  const loginUrl = isProd
    ? env('LIVE_ADMIN_LOGIN_URL', `${adminBase}/learn/admin/login`)
    : env('STAGELEARN_ADMIN_LOGIN_URL', `${adminBase}/learn/admin/login`);
  const subscriptionsUrl = isProd
    ? env('LIVE_SUBSCRIPTIONS_URL', `${adminBase}/learn/admin/live_class/subscriptions`)
    : env('FLOW_SUBSCRIPTIONS_URL', `${adminBase}/learn/admin/live_class/subscriptions`);
  const batchesUrl = isProd
    ? env('LIVE_BATCHES_URL', `${adminBase}/learn/admin/live_class/batches`)
    : env('ASSIGN_TEACHER_BATCHES_URL', `${adminBase}/learn/admin/live_class/batches`);
  const availableTeachersUrl = isProd
    ? env('LIVE_AVAILABLE_TEACHERS_URL', `${adminBase}/learn/admin/live_class/availableTeacher`)
    : env('ASSIGN_TEACHER_AVAILABLE_URL', `${adminBase}/learn/admin/live_class/availableTeacher`);
  const teachersUrl = isProd
    ? env('LIVE_TEACHERS_URL', `${adminBase}/learn/admin/expert/teachers`)
    : env('FLOW_TEACHERS_URL', `${adminBase}/learn/admin/expert/teachers`);

  return {
    browserChannel: env('PLAYWRIGHT_CHANNEL', 'chrome'),
    target: isProd ? 'prod' : 'stage',
    adminBase,
    dashboardUrl: env(
      isProd ? 'LIVE_DASHBOARD_URL' : 'FLOW_DASHBOARD_URL',
      `${adminBase}/learn/admin/dashboard`
    ),
    loginUrl,
    email,
    password,
    httpCredentials,
    forceTestTeacher,
    testTeacherNamePattern: env('LIVE_TEST_TEACHER_PATTERN', 'test'),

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
    // All includes kits; Live Classes tab hides kit packages.
    packageFilter: env('BUY_OFFLINE_PACKAGE_FILTER', 'All'),
    amount: env('BUY_OFFLINE_AMOUNT', '100'),
    agentValue: env('BUY_OFFLINE_AGENT_VALUE', '521'),
    agentName: env('BUY_OFFLINE_AGENT_NAME', 'Shubham Tiwari'),

    // buy offline direct URL (Extras menu often missing on live)
    buyOfflineUrl: env(
      isProd ? 'LIVE_BUY_OFFLINE_URL' : 'BUY_OFFLINE_URL',
      `${adminBase}/learn/admin/offline/buy/withoutOTP`
    ),

    // batch + teacher
    subscriptionsUrl,
    batchesUrl,
    availableTeachersUrl,
    teachersUrl,
    trackId: env('FLOW_TRACK_ID', ''),
    startDate: env('FLOW_START_DATE', env('ASSIGN_TEACHER_START_DATE', defaultStartDate)),
    batchRemark: env('FLOW_BATCH_REMARK', 'automation'),
    preferDayIndex: Number(env('ASSIGN_TEACHER_DAY_INDEX', '0')),
    preferTime: env('ASSIGN_TEACHER_TIME', '15:30'),
    preferTimeLabel: env('ASSIGN_TEACHER_TIME_LABEL', '3:30 PM'),
    // Always "test teacher" when force flag is on (prod tab).
    fallbackTeacherId: env('ASSIGN_TEACHER_FALLBACK_ID', '157'),
    fallbackTeacherName: env('ASSIGN_TEACHER_FALLBACK_NAME', 'Avible Teacher'),
    // Legacy: FLOW_SKIP_BUY=1 means do not buy. Prefer FLOW_DO_BUY.
    skipBuy: env('FLOW_SKIP_BUY', '0') === '1',
    // Payment/Buy default OFF — existing numbers only need batch+assign.
    doBuy: env('FLOW_DO_BUY', '0') === '1' && env('FLOW_SKIP_BUY', '0') !== '1',
    doBatch: env('FLOW_DO_BATCH', '1') === '1',
    doAssign: env('FLOW_DO_ASSIGN', '1') === '1',
    // Phone paste / manual entry: check subscription → batch if missing → assign.
    pastedPhone: env('FLOW_PASTED_PHONE', '0') === '1',
    autoCheckBatchAssign: env('FLOW_AUTO_CHECK_BATCH_ASSIGN', '1') !== '0',
  };
}

function assertRequired(config) {
  const missing = [];
  if (!config.email) missing.push('STAGELEARN_ADMIN_EMAIL');
  if (!config.password) missing.push('STAGELEARN_ADMIN_PASSWORD');
  // Live sometimes shows +998 - 945000001 (9 digits). Allow 9–12 digit mobiles.
  if (!/^[6-9]\d{8,11}$/.test(config.phone10)) missing.push('FLOW_PHONE / BUY_OFFLINE_PHONE');
  if (!config.packageText) missing.push('FLOW_PACKAGE / BUY_OFFLINE_PACKAGE');
  if (missing.length) {
    throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
  }
}

module.exports = {
  loadSubscriptionFlowConfig,
  assertRequired,
};
