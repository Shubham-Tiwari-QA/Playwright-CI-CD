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
 * Round "now" down to a picker-friendly slot so the session is already running.
 * Prefers 30-min then 15-min labels like "12:00 pm".
 */
function resolveRunningDateTime(now = new Date()) {
  const base = new Date(now);
  base.setSeconds(0, 0);

  const floorTo = (mins) => {
    const d = new Date(base);
    d.setMinutes(Math.floor(d.getMinutes() / mins) * mins);
    return d;
  };

  const formatLabel = (d) => {
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? 'pm' : 'am';
    hours = hours % 12;
    if (hours === 0) hours = 12;
    return `${hours}:${String(minutes).padStart(2, '0')} ${ampm}`;
  };

  const slot30 = floorTo(30);
  const slot15 = floorTo(15);
  const labels = [];
  for (const d of [slot30, slot15, base]) {
    const label = formatLabel(d);
    if (!labels.includes(label)) labels.push(label);
    const upper = label.replace(' am', ' AM').replace(' pm', ' PM');
    if (!labels.includes(upper)) labels.push(upper);
  }

  return {
    day: String(slot30.getDate()),
    timeLabel: labels[0],
    timeLabelCandidates: labels,
    iso: slot30.toISOString(),
  };
}

function loadSessionFlowConfig() {
  const masterImageRaw = env('SESSION_FLOW_MASTER_IMAGE');
  const masterImage = masterImageRaw
    ? path.isAbsolute(masterImageRaw)
      ? masterImageRaw
      : path.join(process.cwd(), masterImageRaw)
    : '';

  const autoPickBatch = env('SESSION_FLOW_AUTO_BATCH', '1') !== '0';
  const useCurrentDateTime = env('SESSION_FLOW_USE_NOW', '1') !== '0';
  const running = resolveRunningDateTime();

  return {
    browserChannel: env('PLAYWRIGHT_CHANNEL', 'chrome'),
    loginUrl: env(
      'STAGELEARN_ADMIN_LOGIN_URL',
      'https://stagelearn.classmonitor.com/learn/admin/login'
    ),
    batchesUrl: env(
      'SESSION_FLOW_BATCHES_URL',
      env(
        'ASSIGN_TEACHER_BATCHES_URL',
        'https://stagelearn.classmonitor.com/learn/admin/live_class/batches'
      )
    ),
    email: env('STAGELEARN_ADMIN_EMAIL'),
    password: env('STAGELEARN_ADMIN_PASSWORD'),
    rememberMe: env('STAGELEARN_REMEMBER_ME', '1') !== '0',
    autoPickBatch,
    // Optional filters — when empty and autoPickBatch=1, first usable batch/session is taken
    batchName: env('SESSION_FLOW_BATCH_NAME'),
    batchId: env('BATCH_ID', env('SESSION_FLOW_BATCH_ID')),
    sessionId: env('SESSION_ID', env('SESSION_FLOW_SESSION_ID')),
    sessionTopic: env('SESSION_FLOW_TOPIC'),
    useCurrentDateTime,
    sessionDay: useCurrentDateTime
      ? running.day
      : env('SESSION_FLOW_DAY', running.day),
    sessionTimeLabel: useCurrentDateTime
      ? running.timeLabel
      : env('SESSION_FLOW_TIME_LABEL', running.timeLabel),
    sessionTimeLabelCandidates: useCurrentDateTime
      ? running.timeLabelCandidates
      : [env('SESSION_FLOW_TIME_LABEL', running.timeLabel)].filter(Boolean),
    masterImage,
    teacherPhone: env('SESSION_FLOW_TEACHER_PHONE', env('TEACHER_PHONE', '8817001132')),
    teacherOtp: env('SESSION_FLOW_TEACHER_OTP', env('TEACHER_OTP', '1111')),
    teacherBaseUrl: env(
      'TEACHER_BASE_URL',
      'https://stagelearn.classmonitor.com/teacher'
    ),
    skipMasterImage: env('SESSION_FLOW_SKIP_MASTER_IMAGE', '0') === '1',
  };
}

function assertSessionFlowConfig(config) {
  const missing = [];
  if (!config.email) missing.push('STAGELEARN_ADMIN_EMAIL');
  if (!config.password) missing.push('STAGELEARN_ADMIN_PASSWORD');
  if (!config.autoPickBatch && !config.batchName && !config.batchId) {
    missing.push('SESSION_FLOW_BATCH_NAME or BATCH_ID (or set SESSION_FLOW_AUTO_BATCH=1)');
  }
  if (!config.teacherPhone) missing.push('SESSION_FLOW_TEACHER_PHONE');
  if (!config.teacherOtp) missing.push('SESSION_FLOW_TEACHER_OTP');
  if (missing.length) {
    throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
  }
}

module.exports = {
  resolveRunningDateTime,
  loadSessionFlowConfig,
  assertSessionFlowConfig,
};
