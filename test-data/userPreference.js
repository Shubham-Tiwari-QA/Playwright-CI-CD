const path = require('path');
const { loadEnvFile, uniqueIndianMobile } = require('../utils/helpers');

loadEnvFile(path.join(__dirname, '..', '.env'));

function env(name, fallback = '') {
  const value = process.env[name];
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  return String(value).trim();
}

/** Always create two different fresh 10-digit Indian mobiles. */
function freshPhones() {
  const phone10 = uniqueIndianMobile();
  let altPhone = uniqueIndianMobile();
  // ensure alternate != primary
  let guard = 0;
  while (altPhone === phone10 && guard < 5) {
    altPhone = uniqueIndianMobile();
    guard += 1;
  }
  return { phone10, altPhone };
}

function resolveTarget() {
  const t = env('USER_PREF_TARGET', 'stage').toLowerCase();
  if (t === 'prod' || t === 'live' || t === 'production') return 'prod';
  return 'stage';
}

function resolveBaseUrl(target) {
  const explicit = env('USER_PREF_BASE_URL');
  if (explicit) {
    // Avoid stale stage URL when Live is selected
    if (target === 'prod' && /stagelearn/i.test(explicit)) {
      return 'https://classmonitor.com';
    }
    if (target === 'stage' && /^https?:\/\/(www\.)?classmonitor\.com$/i.test(explicit)) {
      return 'https://stagelearn.classmonitor.com';
    }
    return explicit.replace(/\/$/, '');
  }
  return target === 'prod'
    ? 'https://classmonitor.com'
    : 'https://stagelearn.classmonitor.com';
}

function loadLiveTestTeacherPhone() {
  const fromEnv = env(
    'USER_PREF_LIVE_TEACHER_PHONE',
    env('SESSION_FLOW_LIVE_TEACHER_PHONE', env('LIVE_TEST_TEACHER_PHONE', ''))
  );
  if (fromEnv) return fromEnv.replace(/\D/g, '').slice(-10);
  try {
    const cache = require('../scripts/subscription-flow/test-teachers.prod.json');
    const list = cache.activeTestTeachers || cache.testTeachers || [];
    const hit = list.find((t) => /test\s*teacher/i.test(t.name || '')) || list[0];
    if (hit && hit.phone) return String(hit.phone).replace(/\D/g, '').slice(-10);
  } catch (_) {
    /* optional */
  }
  return '8319779122';
}

/**
 * USER_PREF_KIT_MODE:
 *  - withoutkit | withkit | both
 * USER_PREF_FORM_TYPE:
 *  - one | group | both
 * USER_PREF_TARGET:
 *  - stage | prod (live) — live pe sirf Test Teacher
 *
 * Phone + Alternate Number:
 *  - USER_PREF_PHONE / USER_PREF_ALT_PHONE set → use those (button “Enter number”)
 *  - otherwise generate fresh random mobiles
 */
function loadUserPreferenceConfig() {
  const target = resolveTarget();
  const isProd = target === 'prod';
  const baseUrl = resolveBaseUrl(target);
  // Live: always Test Teacher only. Stage: Test Teacher 117 / OTP phone.
  const forceTestTeacher =
    isProd || env('USER_PREF_FORCE_TEST_TEACHER', '0') === '1';

  const envPhone = env('USER_PREF_PHONE', '').replace(/\D/g, '').slice(-10);
  const envAlt = env('USER_PREF_ALT_PHONE', '').replace(/\D/g, '').slice(-10);
  const generated = freshPhones();
  const phone10 = /^[6-9]\d{9}$/.test(envPhone) ? envPhone : generated.phone10;
  let altPhone = /^[6-9]\d{9}$/.test(envAlt) ? envAlt : generated.altPhone;
  if (altPhone === phone10) {
    altPhone = generated.altPhone === phone10 ? uniqueIndianMobile() : generated.altPhone;
  }

  const stageTeacherPhone = env('TEACHER_PHONE', '8817001132');
  const teacherPhone = forceTestTeacher
    ? loadLiveTestTeacherPhone()
    : stageTeacherPhone;
  // Live teacher portal OTP is 7089; stage stays 1111
  const teacherOtp = isProd
    ? env('LIVE_TEACHER_OTP', env('TEACHER_OTP', '7089'))
    : env('TEACHER_OTP', '1111');
  const demoTeacherId = forceTestTeacher
    ? env('USER_PREF_LIVE_TEACHER_ID', env('DEMO_TEACHER_ID', '117'))
    : env('DEMO_TEACHER_ID', '117');
  // Live demos: preferred time = now - 15 minutes
  const demoMinutesBehind = Number(
    env(
      'DEMO_TIME_OFFSET_MINUTES',
      isProd ? '15' : '0'
    )
  );

  const adminEmail = isProd
    ? env('LIVE_ADMIN_EMAIL', env('STAGELEARN_ADMIN_EMAIL'))
    : env('STAGELEARN_ADMIN_EMAIL');
  const adminPassword = isProd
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

  return {
    target,
    isProd,
    forceTestTeacher,
    baseUrl,
    teacherBaseUrl: `${baseUrl}/teacher`,
    teacherLoginUrl: `${baseUrl}/teacher/login`,
    teacherPhone,
    teacherOtp,
    demoTeacherId,
    demoMinutesBehind,
    demoPreferredTime: env('USER_PREF_DEMO_TIME', ''),
    testTeacherNamePattern: env('LIVE_TEST_TEACHER_PATTERN', 'test'),
    adminEmail,
    adminPassword,
    httpCredentials,
    formType: env('USER_PREF_FORM_TYPE', 'both'),
    kitMode: env('USER_PREF_KIT_MODE', env('USER_PREF_KIT', 'both')),
    phone10,
    altPhone,
    parentName: env(
      'USER_PREF_PARENT_NAME',
      env('BUY_OFFLINE_USER_NAME', 'Test automation')
    ),
    email: env(
      'USER_PREF_EMAIL',
      env('BUY_OFFLINE_USER_EMAIL', 'automation@classmonitor.com')
    ),
    childName: env(
      'USER_PREF_CHILD_NAME',
      env('BUY_OFFLINE_STUDENT_NAME', 'Child automation')
    ),
    childAge: env('USER_PREF_CHILD_AGE', '6'),
    // Live: hamesha Shubham QA agent. Stage: env / Shubham Tiwari QA.
    executiveLabel: isProd
      ? env('USER_PREF_LIVE_EXECUTIVE', env('USER_PREF_EXECUTIVE', 'Shubham QA'))
      : env('USER_PREF_EXECUTIVE', 'Shubham Tiwari QA'),

    // Optional package picked from the local control-panel dropdown.
    selectedPackageId: env('USER_PREF_PACKAGE_ID', ''),
    selectedPackageLabel: env('USER_PREF_PACKAGE_LABEL', ''),
    selectedPackageTrackId: env('USER_PREF_PACKAGE_TRACK_ID', ''),
    selectedPackageTrackLabel: env('USER_PREF_PACKAGE_TRACK_LABEL', ''),

    // Without kit (1-1)
    onePackageId: env('USER_PREF_ONE_PACKAGE_ID', '63'),
    onePackageLabel: env('USER_PREF_ONE_PACKAGE', 'Public Speaking - 30 Sessions'),
    oneTrackId: env('USER_PREF_ONE_TRACK_ID', '50'),
    oneTrackLabel: env('USER_PREF_ONE_TRACK', 'Public Speaking - JavaScript'),

    // With kit (1-1) — package must allow With Kit
    oneWithKitPackageId: env('USER_PREF_ONE_WITHKIT_PACKAGE_ID', '82'),
    oneWithKitPackageLabel: env(
      'USER_PREF_ONE_WITHKIT_PACKAGE',
      'Mental Math Senior-48 Sessions'
    ),
    oneWithKitTrackId: env('USER_PREF_ONE_WITHKIT_TRACK_ID', '110'),
    oneWithKitTrackLabel: env('USER_PREF_ONE_WITHKIT_TRACK', 'All check'),

    // Without kit (group)
    groupPackageId: env('USER_PREF_GROUP_PACKAGE_ID', '52'),
    groupPackageLabel: env('USER_PREF_GROUP_PACKAGE', 'Public Speaking Program'),

    // With kit (group)
    groupWithKitPackageId: env('USER_PREF_GROUP_WITHKIT_PACKAGE_ID', '38'),
    groupWithKitPackageLabel: env(
      'USER_PREF_GROUP_WITHKIT_PACKAGE',
      '360° Math Program'
    ),

    paymentType: env('USER_PREF_PAYMENT_TYPE', 'full'),
    paidAmount: env('USER_PREF_PAID_AMOUNT', '1000'),
    remainAmount: env('USER_PREF_REMAIN_AMOUNT', '0'),
    startDaysAhead: Number(env('USER_PREF_START_DAYS_AHEAD', '1')) || 1,
    dayChecks: env('USER_PREF_DAYS', 'Mon,Wed')
      .split(/[,;\s]+/)
      .filter(Boolean),
    dayTime: env('USER_PREF_TIME', '15:00'),
    preferenceRemark: env(
      'USER_PREF_REMARK',
      'Prefer Mon/Wed 3:00 PM IST. Automation test enrollment.'
    ),

    // Shipping (required for With Kit)
    shippingName: env('USER_PREF_SHIP_NAME', env('BUY_OFFLINE_USER_NAME', 'Test automation')),
    shippingEmail: env(
      'USER_PREF_SHIP_EMAIL',
      env('BUY_OFFLINE_USER_EMAIL', 'automation@classmonitor.com')
    ),
    shippingPhone: phone10,
    shippingStreet: env('USER_PREF_SHIP_STREET', '12 MG Road'),
    shippingLocality: env('USER_PREF_SHIP_LOCALITY', 'Vijay Nagar'),
    shippingCountryId: env('USER_PREF_SHIP_COUNTRY', '101'),
    shippingStateId: env('USER_PREF_SHIP_STATE', '4039'),
    shippingCityId: env('USER_PREF_SHIP_CITY', '132166'),
    shippingPincode: env('USER_PREF_SHIP_PINCODE', '452001'),

    screenshotPath: env(
      'USER_PREF_SCREENSHOT',
      path.join(__dirname, 'fixtures', 'payment-screenshot.png')
    ),
  };
}

function assertRequired(config) {
  if (!/^[6-9]\d{9}$/.test(config.phone10)) {
    throw new Error('USER_PREF_PHONE must be a valid 10-digit Indian mobile');
  }
}

function kitModesFor(config) {
  const mode = String(config.kitMode || 'both').toLowerCase();
  if (mode === 'withkit' || mode === 'with') return ['withkit'];
  if (mode === 'withoutkit' || mode === 'without') return ['withoutkit'];
  return ['withoutkit', 'withkit'];
}

function formTypesFor(config) {
  const mode = String(config.formType || 'both').toLowerCase();
  if (mode === 'one') return ['one'];
  if (mode === 'group') return ['group'];
  return ['one', 'group'];
}

/**
 * Map user-preference package/track → demo "Subject / Package" option.
 * Demo dropdown is a smaller list; match by id, then label, then keywords.
 */
function resolveDemoSubjectPackage(preference, demoOptions = []) {
  const packageId = String(preference.packageId || '').trim();
  const packageLabel = String(preference.packageLabel || '').trim();
  const trackLabel = String(
    (preference.track && preference.track.trackLabel) || preference.trackLabel || ''
  ).trim();
  const options = (demoOptions || []).filter((o) => o && o.value);

  const byId = options.find((o) => String(o.value) === packageId);
  if (byId) {
    return {
      value: String(byId.value),
      label: byId.text || packageLabel,
      match: 'id',
    };
  }

  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[°]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const wantLabels = [packageLabel, trackLabel].map(norm).filter(Boolean);
  for (const wanted of wantLabels) {
    const exact = options.find((o) => norm(o.text) === wanted);
    if (exact) {
      return { value: String(exact.value), label: exact.text, match: 'label' };
    }
  }
  for (const wanted of wantLabels) {
    const partial = options.find(
      (o) => norm(o.text).includes(wanted) || wanted.includes(norm(o.text))
    );
    if (partial) {
      return { value: String(partial.value), label: partial.text, match: 'partial' };
    }
  }

  const haystack = `${packageLabel} ${trackLabel}`;
  const keywordMap = [
    { re: /grammar/i, id: '26' },
    { re: /hindi/i, id: '96' },
    { re: /scholar/i, id: '79' },
    { re: /demo\s*check/i, id: '103' },
  ];
  for (const rule of keywordMap) {
    if (!rule.re.test(haystack)) continue;
    const hit = options.find((o) => String(o.value) === rule.id);
    if (hit) {
      return { value: String(hit.value), label: hit.text, match: 'keyword' };
    }
  }

  const fallback = options.find((o) => String(o.value) === '103') || options[0];
  if (!fallback) {
    throw new Error('Demo Subject/Package dropdown has no options');
  }
  return {
    value: String(fallback.value),
    label: fallback.text,
    match: 'fallback',
    wanted: { packageId, packageLabel, trackLabel },
  };
}

module.exports = {
  loadUserPreferenceConfig,
  assertRequired,
  kitModesFor,
  formTypesFor,
  freshPhones,
  resolveDemoSubjectPackage,
  resolveTarget,
  resolveBaseUrl,
  loadLiveTestTeacherPhone,
};
