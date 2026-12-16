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
 * Use the previous 30-minute picker slot. Examples: 4:00 PM becomes 3:30 PM,
 * and 3:30 PM becomes 3:00 PM. This matches the slots displayed by Stagelearn.
 */
function resolveRunningDateTime(now = new Date()) {
  const target = new Date(now);
  target.setSeconds(0, 0);
  target.setMinutes(Math.floor(target.getMinutes() / 30) * 30 - 30);

  const formatLabel = (d) => {
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? 'pm' : 'am';
    hours = hours % 12;
    if (hours === 0) hours = 12;
    return `${hours}:${String(minutes).padStart(2, '0')} ${ampm}`;
  };

  const label = formatLabel(target);
  const labels = [label, label.replace(' am', ' AM').replace(' pm', ' PM')];

  return {
    day: String(target.getDate()),
    timeLabel: labels[0],
    timeLabelCandidates: labels,
    iso: target.toISOString(),
  };
}

function resolveSelectedTimeDateTime(label, now = new Date()) {
  const match = String(label || '').trim().match(/^(\d{1,2}):(\d{2})\s*([ap]m)$/i);
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  if (match[3].toLowerCase() === 'pm') hour += 12;
  const target = new Date(now);
  target.setHours(hour, Number(match[2]), 0, 0);
  return target;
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
  const workflowSteps = new Set(
    env('SESSION_FLOW_STEPS', 'admin,batch,teacher,student,meeting,mail')
      .split(',').map((step) => step.trim().toLowerCase()).filter(Boolean)
  );
  const useCurrentDateTime = env('SESSION_FLOW_USE_NOW', '1') !== '0';
  const running = resolveRunningDateTime();
  const selectedTimeLabel = env('SESSION_FLOW_TIME_LABEL', '');
  const selectedDateTime = useCurrentDateTime
    ? null
    : resolveSelectedTimeDateTime(selectedTimeLabel);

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
    workflowSteps,
    batchName: env('SESSION_FLOW_BATCH_NAME'),
    batchId: env('BATCH_ID', env('SESSION_FLOW_BATCH_ID')),
    sessionId: env('SESSION_ID', env('SESSION_FLOW_SESSION_ID')),
    sessionTopic: env('SESSION_FLOW_TOPIC'),
    useCurrentDateTime,
    endSession: env('SESSION_FLOW_END_SESSION', '0') === '1',
    sessionDay: useCurrentDateTime
      ? running.day
      : env('SESSION_FLOW_DAY', running.day),
    sessionTimeLabel: useCurrentDateTime
      ? running.timeLabel
      : selectedTimeLabel || running.timeLabel,
    sessionTimeLabelCandidates: useCurrentDateTime
      ? running.timeLabelCandidates
      : [env('SESSION_FLOW_TIME_LABEL', running.timeLabel)].filter(Boolean),
    sessionDateTime: (selectedDateTime || new Date(running.iso)).toISOString(),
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
  if (config.workflowSteps.has('batch') && !config.autoPickBatch && !config.batchName && !config.batchId) {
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
