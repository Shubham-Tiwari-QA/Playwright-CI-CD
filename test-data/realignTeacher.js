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
 * Realign an existing batch to any other free teacher.
 * Normally change only:
 *   REALIGN_BATCH_ID=761
 */
function loadRealignTeacherConfig() {
  const start = new Date();
  start.setDate(start.getDate() + 4);
  const yyyy = start.getFullYear();
  const mm = String(start.getMonth() + 1).padStart(2, '0');
  const dd = String(start.getDate()).padStart(2, '0');

  return {
    browserChannel: env('PLAYWRIGHT_CHANNEL', 'chrome'),
    loginUrl: env(
      'STAGELEARN_ADMIN_LOGIN_URL',
      'https://stagelearn.classmonitor.com/learn/admin/login'
    ),
    email: env('STAGELEARN_ADMIN_EMAIL', env('DEVCRM_LOGIN_EMAIL')),
    password: env('STAGELEARN_ADMIN_PASSWORD'),
    batchesUrl: env(
      'ASSIGN_TEACHER_BATCHES_URL',
      'https://stagelearn.classmonitor.com/learn/admin/live_class/batches'
    ),
    availableTeachersUrl: env(
      'ASSIGN_TEACHER_AVAILABLE_URL',
      'https://stagelearn.classmonitor.com/learn/admin/live_class/availableTeacher'
    ),
    // --- primary editable ---
    batchId: env('REALIGN_BATCH_ID', ''),

    // optional overrides (auto-read from batch page when empty)
    packageId: env('REALIGN_PACKAGE_ID', env('ASSIGN_TEACHER_PACKAGE_ID', '')),
    packageText: env('REALIGN_PACKAGE', env('ASSIGN_TEACHER_PACKAGE', '')),
    excludeTeacherId: env('REALIGN_EXCLUDE_TEACHER_ID', ''),
    preferDayIndex: Number(env('ASSIGN_TEACHER_DAY_INDEX', '0')),
    preferTime: env('ASSIGN_TEACHER_TIME', '15:30'),
    preferTimeLabel: env('ASSIGN_TEACHER_TIME_LABEL', '3:30 PM'),
    startDate: env('REALIGN_START_DATE', env('ASSIGN_TEACHER_START_DATE', `${yyyy}-${mm}-${dd}`)),
    fallbackTeacherId: env('ASSIGN_TEACHER_FALLBACK_ID', '157'),
    fallbackTeacherName: env('ASSIGN_TEACHER_FALLBACK_NAME', 'Avible Teacher'),
  };
}

function assertRequired(config) {
  const missing = [];
  if (!config.email) missing.push('STAGELEARN_ADMIN_EMAIL');
  if (!config.password) missing.push('STAGELEARN_ADMIN_PASSWORD');
  if (!/^\d+$/.test(String(config.batchId || ''))) missing.push('REALIGN_BATCH_ID');
  if (missing.length) {
    throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
  }
}

module.exports = {
  loadRealignTeacherConfig,
  assertRequired,
};
