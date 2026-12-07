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

function resolveTarget(opts = {}) {
  const raw = String(
    opts.target ||
      env('SESSION_FLOW_TARGET', env('FLOW_TARGET', 'stage'))
  ).toLowerCase();
  if (raw === 'prod' || raw === 'live' || raw === 'production') return 'prod';
  return 'stage';
}

function resolveAdminBase(target) {
  const explicit = env('FLOW_ADMIN_BASE_URL').replace(/\/$/, '');
  if (explicit) return explicit;
  if (target === 'prod') return 'https://classmonitor.com';
  const login = env('STAGELEARN_ADMIN_LOGIN_URL');
  if (login) {
    try {
      return new URL(login).origin;
    } catch (_) {
      /* ignore */
    }
  }
  return 'https://stagelearn.classmonitor.com';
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

function extractPhone(text) {
  const m = String(text || '').match(/(?:\+91[-\s]?)?([6-9]\d{9})/);
  return m ? m[1] : '';
}

function loadLiveTestTeacherPhone() {
  // Prefer explicit env, then fallback name (often embeds +91-…), then known live Test Teacher.
  const fromEnv = env(
    'SESSION_FLOW_LIVE_TEACHER_PHONE',
    env('LIVE_TEST_TEACHER_PHONE', '')
  );
  if (fromEnv) return fromEnv.replace(/\D/g, '').slice(-10);

  const fromFallbackName = extractPhone(env('ASSIGN_TEACHER_FALLBACK_NAME'));
  if (fromFallbackName) return fromFallbackName;

  try {
    const cache = require('../scripts/subscription-flow/test-teachers.prod.json');
    const list = cache.activeTestTeachers || cache.testTeachers || [];
    const hit = list.find((t) => /test\s*teacher/i.test(t.name || '')) || list[0];
    if (hit && hit.phone) return String(hit.phone).replace(/\D/g, '').slice(-10);
  } catch (_) {
    /* cache optional */
  }

  return '8319779122';
}

function loadSessionFlowConfig() {
  const target = resolveTarget();
  const isProd = target === 'prod';
  const adminBase = resolveAdminBase(target);
  // Live always Test Teacher. Stage only if SESSION_FLOW_FORCE_TEST_TEACHER=1
  // (do not inherit subscription FLOW_FORCE_TEST_TEACHER on stage).
  const forceTestTeacher =
    isProd || env('SESSION_FLOW_FORCE_TEST_TEACHER', '0') === '1';

  const masterImageRaw = env('SESSION_FLOW_MASTER_IMAGE');
  const masterImage = masterImageRaw
    ? path.isAbsolute(masterImageRaw)
      ? masterImageRaw
      : path.join(process.cwd(), masterImageRaw)
    : '';

  const autoPickBatch = env('SESSION_FLOW_AUTO_BATCH', '1') !== '0';
  const useCurrentDateTime = env('SESSION_FLOW_USE_NOW', '1') !== '0';
  const running = resolveRunningDateTime();

  const stageTeacherPhone = env(
    'SESSION_FLOW_TEACHER_PHONE',
    env('TEACHER_PHONE', '8817001132')
  );
  const liveTeacherPhone = loadLiveTestTeacherPhone();
  const teacherPhone = forceTestTeacher ? liveTeacherPhone : stageTeacherPhone;

  const loginUrl = isProd
    ? env('LIVE_ADMIN_LOGIN_URL', `${adminBase}/learn/admin/login`)
    : env(
        'STAGELEARN_ADMIN_LOGIN_URL',
        `${adminBase}/learn/admin/login`
      );
  const email = isProd
    ? env('LIVE_ADMIN_EMAIL', env('STAGELEARN_ADMIN_EMAIL'))
    : env('STAGELEARN_ADMIN_EMAIL');
  const password = isProd
    ? env('LIVE_ADMIN_PASSWORD', env('STAGELEARN_ADMIN_PASSWORD'))
    : env('STAGELEARN_ADMIN_PASSWORD');

  const httpUser =
    env('LIVE_HTTP_USER') ||
    env('LIVE_BASIC_USER') ||
    env('LIVE_ADMIN_EMAIL') ||
    env('STAGELEARN_ADMIN_EMAIL');
  const httpPass =
    env('LIVE_HTTP_PASSWORD') ||
    env('LIVE_BASIC_PASSWORD') ||
    env('LIVE_ADMIN_PASSWORD') ||
    env('STAGELEARN_ADMIN_PASSWORD');
  const httpCredentials =
    isProd && httpUser && httpPass
      ? { username: httpUser, password: httpPass }
      : null;

  // Always derive from selected target so stale TEACHER_BASE_URL in .env cannot pin stage.
  const teacherBaseUrl = `${adminBase}/teacher`;
  const batchesUrl = `${adminBase}/learn/admin/live_class/batches`;

  return {
    browserChannel: env('PLAYWRIGHT_CHANNEL', 'chrome'),
    target,
    isProd,
    adminBase,
    forceTestTeacher,
    testTeacherNamePattern: env('LIVE_TEST_TEACHER_PATTERN', 'test'),
    loginUrl,
    batchesUrl,
    email,
    password,
    httpCredentials,
    rememberMe: env('STAGELEARN_REMEMBER_ME', '1') !== '0',
    autoPickBatch,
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
    teacherPhone,
    teacherOtp: env('SESSION_FLOW_TEACHER_OTP', env('TEACHER_OTP', '1111')),
    teacherBaseUrl,
    teacherLoginUrl: env('TEACHER_LOGIN_URL', `${teacherBaseUrl.replace(/\/$/, '')}/login`),
    skipMasterImage: env('SESSION_FLOW_SKIP_MASTER_IMAGE', '0') === '1',
  };
}

function assertSessionFlowConfig(config) {
  const missing = [];
  if (!config.email) {
    missing.push(
      config.isProd
        ? 'LIVE_ADMIN_EMAIL or STAGELEARN_ADMIN_EMAIL'
        : 'STAGELEARN_ADMIN_EMAIL'
    );
  }
  if (!config.password) {
    missing.push(
      config.isProd
        ? 'LIVE_ADMIN_PASSWORD or STAGELEARN_ADMIN_PASSWORD'
        : 'STAGELEARN_ADMIN_PASSWORD'
    );
  }
  if (!config.autoPickBatch && !config.batchName && !config.batchId) {
    missing.push('SESSION_FLOW_BATCH_NAME or BATCH_ID (or set SESSION_FLOW_AUTO_BATCH=1)');
  }
  if (!config.teacherPhone) missing.push('SESSION_FLOW_TEACHER_PHONE / LIVE test teacher phone');
  if (!config.teacherOtp) missing.push('SESSION_FLOW_TEACHER_OTP');
  if (missing.length) {
    throw new Error(`Missing required .env keys: ${missing.join(', ')}`);
  }
}

module.exports = {
  resolveTarget,
  resolveAdminBase,
  resolveRunningDateTime,
  loadLiveTestTeacherPhone,
  loadSessionFlowConfig,
  assertSessionFlowConfig,
};
