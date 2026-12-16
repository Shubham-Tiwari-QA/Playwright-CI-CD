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
 * Assign a free teacher to the Public Speaking (or configured) live-class batch.
 * If no free teacher is found for a slot, create availability on a fallback teacher
 * then assign via /live_class/teacherUpdate.
 */
function loadAssignTeacherConfig() {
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
    packageId: env('ASSIGN_TEACHER_PACKAGE_ID', '63'),
    packageText: env('ASSIGN_TEACHER_PACKAGE', 'Public Speaking - 30 Sessions'),
    studentName: env('ASSIGN_TEACHER_STUDENT', env('BUY_OFFLINE_STUDENT_NAME', 'Child automation')),
    // Preferred free slot to search (Available Teachers uses 24h-ish values like 15:30)
    preferDayIndex: Number(env('ASSIGN_TEACHER_DAY_INDEX', '0')), // 0=Monday
    preferTime: env('ASSIGN_TEACHER_TIME', '15:30'), // Monday 3:30 PM
    preferTimeLabel: env('ASSIGN_TEACHER_TIME_LABEL', '3:30 PM'),
    startDate: env('ASSIGN_TEACHER_START_DATE', '2026-12-07'),
    // Used when Available Teachers returns nobody — create slot then assign.
    fallbackTeacherId: env('ASSIGN_TEACHER_FALLBACK_ID', '157'),
    fallbackTeacherName: env('ASSIGN_TEACHER_FALLBACK_NAME', 'Avible Teacher'),
  };
}

function assertRequired(config) {
  const missing = [];
  if (!config.email) missing.push('STAGELEARN_ADMIN_EMAIL');
  if (!config.password) missing.push('STAGELEARN_ADMIN_PASSWORD');
  if (missing.length) {
    throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
  }
}

module.exports = {
  loadAssignTeacherConfig,
  assertRequired,
};
