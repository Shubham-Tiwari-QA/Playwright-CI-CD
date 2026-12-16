/**
 * One-button panel: Stagelearn Session Flow (headed) + status email.
 *
 * Start: npm run session-flow:button
 * Open:  http://127.0.0.1:5058
 *
 * Flow: Admin session update → teacher attendance → student attendance → meeting
 * Then: Nodemailer report to SESSION_FLOW_EMAIL_TO / EMAIL_TO
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { loadEnvFile } = require('../../utils/helpers');
const {
  loadLiveTestTeacherPhone,
  resolveTarget,
} = require('../../test-data/sessionFlow');

const root = path.join(__dirname, '..', '..');
const envPath = path.join(root, '.env');
loadEnvFile(envPath);

process.on('uncaughtException', (err) => {
  console.error(
    '[session-flow-button] uncaughtException:',
    err && err.message ? err.message : err
  );
});
process.on('unhandledRejection', (err) => {
  console.error(
    '[session-flow-button] unhandledRejection:',
    err && err.message ? err.message : err
  );
});

const PORT = Number(process.env.SESSION_FLOW_BUTTON_PORT || 5058);
const publicDir = path.join(__dirname, 'public');

const CONFIG_KEYS = [
  'SESSION_FLOW_TARGET',
  'FLOW_TARGET',
  'STAGELEARN_ADMIN_LOGIN_URL',
  'STAGELEARN_ADMIN_EMAIL',
  'STAGELEARN_ADMIN_PASSWORD',
  'LIVE_ADMIN_EMAIL',
  'LIVE_ADMIN_PASSWORD',
  'LIVE_HTTP_USER',
  'LIVE_HTTP_PASSWORD',
  'SESSION_FLOW_BATCHES_URL',
  'SESSION_FLOW_AUTO_BATCH',
  'SESSION_FLOW_BATCH_NAME',
  'SESSION_FLOW_BATCH_ID',
  'BATCH_ID',
  'SESSION_ID',
  'SESSION_FLOW_SESSION_ID',
  'SESSION_FLOW_USE_NOW',
  'SESSION_FLOW_TIME_LABEL',
  'SESSION_FLOW_END_SESSION',
  'SESSION_FLOW_STEPS',
  'SESSION_FLOW_TEACHER_PHONE',
  'TEACHER_PHONE',
  'SESSION_FLOW_LIVE_TEACHER_PHONE',
  'SESSION_FLOW_TEACHER_OTP',
  'TEACHER_OTP',
  'TEACHER_BASE_URL',
  'TEACHER_LOGIN_URL',
  'SESSION_FLOW_FORCE_TEST_TEACHER',
  'FLOW_FORCE_TEST_TEACHER',
  'SESSION_FLOW_MASTER_IMAGE',
  'SESSION_FLOW_SKIP_MASTER_IMAGE',
  'PLAYWRIGHT_CHANNEL',
  'SESSION_FLOW_EMAIL_TO',
  'EMAIL_TO',
  'SESSION_FLOW_EXTRA_LINKS',
];

/** Derived from target — keep stage .env URLs stable; do not overwrite on Save. */
const EPHEMERAL_KEYS = new Set([
  'STAGELEARN_ADMIN_LOGIN_URL',
  'SESSION_FLOW_BATCHES_URL',
  'TEACHER_BASE_URL',
  'TEACHER_LOGIN_URL',
  'SESSION_FLOW_FORCE_TEST_TEACHER',
  'FLOW_FORCE_TEST_TEACHER',
  'TEACHER_PHONE',
]);

const DEFAULTS = {
  SESSION_FLOW_TARGET: 'stage',
  FLOW_TARGET: 'stage',
  STAGELEARN_ADMIN_LOGIN_URL:
    'https://stagelearn.classmonitor.com/learn/admin/login',
  SESSION_FLOW_BATCHES_URL:
    'https://stagelearn.classmonitor.com/learn/admin/live_class/batches',
  SESSION_FLOW_AUTO_BATCH: '1',
  SESSION_FLOW_USE_NOW: '1',
  SESSION_FLOW_TIME_LABEL: '',
  SESSION_FLOW_END_SESSION: '0',
  SESSION_FLOW_STEPS: 'admin,batch,teacher,student,meeting,mail',
  SESSION_FLOW_TEACHER_PHONE: '8817001132',
  TEACHER_PHONE: '8817001132',
  SESSION_FLOW_LIVE_TEACHER_PHONE: '8319779122',
  SESSION_FLOW_TEACHER_OTP: '1111',
  TEACHER_OTP: '1111',
  TEACHER_BASE_URL: 'https://stagelearn.classmonitor.com/teacher',
  SESSION_FLOW_FORCE_TEST_TEACHER: '0',
  FLOW_FORCE_TEST_TEACHER: '0',
  SESSION_FLOW_SKIP_MASTER_IMAGE: '0',
  PLAYWRIGHT_CHANNEL: 'chrome',
  SESSION_FLOW_EMAIL_TO: 'shubham@classmonitor.com',
  EMAIL_TO: 'shubham@classmonitor.com',
  SESSION_FLOW_EXTRA_LINKS: '',
};

function isProdTarget(target) {
  const t = String(target || '').toLowerCase();
  return t === 'prod' || t === 'live' || t === 'production';
}

function urlsForTarget(target) {
  const prod = isProdTarget(target);
  const adminBase = prod
    ? 'https://classmonitor.com'
    : 'https://stagelearn.classmonitor.com';
  const liveTeacher = loadLiveTestTeacherPhone() || '8319779122';
  return {
    SESSION_FLOW_TARGET: prod ? 'prod' : 'stage',
    FLOW_TARGET: prod ? 'prod' : 'stage',
    STAGELEARN_ADMIN_LOGIN_URL: `${adminBase}/learn/admin/login`,
    SESSION_FLOW_BATCHES_URL: `${adminBase}/learn/admin/live_class/batches`,
    TEACHER_BASE_URL: `${adminBase}/teacher`,
    TEACHER_LOGIN_URL: `${adminBase}/teacher/login`,
    SESSION_FLOW_FORCE_TEST_TEACHER: prod ? '1' : '0',
    FLOW_FORCE_TEST_TEACHER: prod ? '1' : '0',
    ...(prod
      ? {
          SESSION_FLOW_TEACHER_PHONE: liveTeacher,
          TEACHER_PHONE: liveTeacher,
          SESSION_FLOW_LIVE_TEACHER_PHONE: liveTeacher,
        }
      : {}),
  };
}

const STUCK_MS = 45 * 60 * 1000;

const job = {
  running: false,
  phase: 'idle',
  startedAt: null,
  finishedAt: null,
  result: null,
  error: null,
  logs: [],
};

function resetJobIdle() {
  job.running = false;
  job.phase = 'idle';
}

function pushLog(line) {
  const text = String(line == null ? '' : line);
  if (!text) return;
  job.logs.push(text);
  if (job.logs.length > 500) job.logs = job.logs.slice(-400);
}

function jobStatus() {
  if (
    job.running &&
    job.startedAt &&
    Date.now() - Date.parse(job.startedAt) > STUCK_MS
  ) {
    pushLog('Auto-unlock: run exceeded 45 minutes');
    resetJobIdle();
    job.error = 'Previous run timed out / unlocked';
    job.finishedAt = new Date().toISOString();
  }

  return {
    running: job.running,
    phase: job.phase,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    result: job.result,
    error: job.error,
    logs: job.logs.slice(-80),
  };
}

function sendJson(res, code, body) {
  const payload = JSON.stringify(body);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function readEnvFileMap() {
  if (!fs.existsSync(envPath)) return {};
  const map = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trim().startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    map[key] = val;
  }
  return map;
}

function getConfig() {
  loadEnvFile(envPath);
  const fileMap = readEnvFileMap();
  const config = {};
  for (const key of CONFIG_KEYS) {
    const fromEnv = process.env[key];
    const fromFile = fileMap[key];
    const value =
      fromEnv !== undefined && String(fromEnv).trim() !== ''
        ? String(fromEnv).trim()
        : fromFile !== undefined && String(fromFile).trim() !== ''
          ? String(fromFile).trim()
          : DEFAULTS[key] !== undefined
            ? DEFAULTS[key]
            : '';
    config[key] = value;
  }
  const target = resolveTarget({
    target: config.SESSION_FLOW_TARGET || config.FLOW_TARGET || 'stage',
  });
  Object.assign(config, urlsForTarget(target));
  if (!config.SESSION_FLOW_LIVE_TEACHER_PHONE) {
    config.SESSION_FLOW_LIVE_TEACHER_PHONE = loadLiveTestTeacherPhone();
  }
  return config;
}

function sanitizeOverrides(body = {}) {
  const out = {};
  for (const key of CONFIG_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
    const raw = body[key];
    if (raw === undefined || raw === null) continue;
    out[key] = String(raw).trim();
  }
  return out;
}

function upsertEnvKeys(updates, { persistEphemeral = false } = {}) {
  const keys = Object.keys(updates || {});
  if (!keys.length) return;
  let text = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  if (text && !text.endsWith('\n')) text += '\n';

  for (const key of keys) {
    const value = String(updates[key] ?? '');
    process.env[key] = value;
    if (!persistEphemeral && EPHEMERAL_KEYS.has(key)) continue;
    const line = `${key}=${value}`;
    const re = new RegExp(`^${key}=.*$`, 'm');
    if (re.test(text)) {
      text = text.replace(re, line);
    } else {
      text += `${line}\n`;
    }
  }
  fs.writeFileSync(envPath, text, 'utf8');
}

function nodeBin() {
  return process.execPath || 'node';
}

function childEnv(envExtra = {}) {
  return {
    ...process.env,
    ...envExtra,
    CI: 'false',
    PLAYWRIGHT_CHANNEL:
      envExtra.PLAYWRIGHT_CHANNEL ||
      process.env.PLAYWRIGHT_CHANNEL ||
      'chrome',
    PLAYWRIGHT_BROWSERS_PATH:
      process.env.PLAYWRIGHT_BROWSERS_PATH ||
      path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    PLAYWRIGHT_HTML_REPORT: 'playwright-report-session-flow',
    PLAYWRIGHT_JSON_OUTPUT: 'playwright-report-session-flow\\results.json',
    PLAYWRIGHT_JUNIT_OUTPUT: 'playwright-report-session-flow\\junit.xml',
    PLAYWRIGHT_OUTPUT_DIR: 'test-results-session-flow',
    PLAYWRIGHT_VIDEO: 'off',
  };
}

function runSpawnOnce(command, args, envExtra, useShell) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let child;
    try {
      child = spawn(command, args, {
        cwd: root,
        env: childEnv(envExtra),
        shell: !!useShell,
        windowsHide: true,
        detached: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      // On Windows, a direct process launch can be rejected by endpoint policy.
      // Return a normal spawn result so runCommand can retry through cmd.exe.
      finish({
        code: 1,
        stdout: '',
        stderr: String(err && err.message ? err.message : err),
        spawnError: true,
      });
      return;
    }

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout += text;
      text
        .split(/\r?\n/)
        .filter(Boolean)
        .forEach((line) => pushLog(line));
    });
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      text
        .split(/\r?\n/)
        .filter(Boolean)
        .forEach((line) => pushLog(line));
    });
    child.on('error', (err) => {
      finish({
        code: 1,
        stdout,
        stderr: String(err && err.message ? err.message : err),
        spawnError: true,
      });
    });
    child.on('close', (code) => {
      finish({ code: code ?? 1, stdout, stderr, spawnError: false });
    });
  });
}

async function runCommand(command, args, envExtra = {}) {
  let result = await runSpawnOnce(command, args, envExtra, false);
  if (
    result.spawnError &&
    /eperm|einval|enoent/i.test(result.stderr || '') &&
    process.platform === 'win32'
  ) {
    const quoted = [command, ...args]
      .map((a) => `"${String(a).replace(/"/g, '\\"')}"`)
      .join(' ');
    result = await runSpawnOnce(
      'cmd.exe',
      ['/d', '/s', '/c', quoted],
      envExtra,
      false
    );
  }
  return result;
}

function parseCountsFromJunit() {
  const junitPath = path.join(
    root,
    'playwright-report-session-flow',
    'junit.xml'
  );
  if (!fs.existsSync(junitPath)) {
    return { total: 0, passed: 0, failed: 0, skipped: 0 };
  }
  const text = fs.readFileSync(junitPath, 'utf8');
  const total = Number((text.match(/\btests="(\d+)"/) || [])[1] || 0);
  const failures = Number((text.match(/\bfailures="(\d+)"/) || [])[1] || 0);
  const errors = Number((text.match(/\berrors="(\d+)"/) || [])[1] || 0);
  const skipped = Number((text.match(/\bskipped="(\d+)"/) || [])[1] || 0);
  const failed = failures + errors;
  return {
    total,
    failed,
    skipped,
    passed: Math.max(total - failed - skipped, 0),
  };
}

function writeSummary(counts, extra = {}) {
  const reportsDir = path.join(root, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const summaryPath = path.join(
    reportsDir,
    'session-flow-execution-summary.txt'
  );
  const status = counts.failed || counts.total === 0 ? 'FAILURE' : 'SUCCESS';
  const target = String(
    extra.target ||
      process.env.SESSION_FLOW_TARGET ||
      process.env.FLOW_TARGET ||
      'stage'
  ).toLowerCase();
  const isProd = target === 'prod' || target === 'live' || target === 'production';
  const text = [
    `ClassMonitor ${isProd ? 'Live' : 'Stagelearn'} Session Flow`,
    `Environment: ${isProd ? 'Live (Production)' : 'Stagelearn (Stage)'}`,
    `Target: ${isProd ? 'prod' : 'stage'}`,
    `Status: ${status}`,
    `Build: local-button`,
    `Via: Local Button`,
    `BatchId: ${extra.batchId || '-'}`,
    `BatchName: ${extra.batchName || '-'}`,
    `SessionId: ${extra.sessionId || '-'}`,
    `TeacherPhone: ${extra.teacherPhone || '-'}`,
    `Total: ${counts.total}`,
    `Passed: ${counts.passed}`,
    `Failed: ${counts.failed}`,
    `Skipped: ${counts.skipped}`,
    `WhenIST: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
    '',
  ].join('\n');
  fs.writeFileSync(summaryPath, text, 'utf8');
  return { summaryPath, status };
}

function readRunDetails() {
  const p = path.join(root, 'reports', 'session-flow-run-details.json');
  if (!fs.existsSync(p)) return {};
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return {};
  }
}

function historyFileForTarget(target) {
  const normalized = resolveTarget({ target });
  return path.join(root, 'reports', `session-flow-run-details-${normalized}.json`);
}

function saveTargetRunDetails(target, details) {
  if (!details || !Object.keys(details).length) return;
  fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
  fs.writeFileSync(historyFileForTarget(target), JSON.stringify(details, null, 2), 'utf8');
}

function readTargetRunDetails(target) {
  const file = historyFileForTarget(target);
  if (!fs.existsSync(file)) {
    // One-time compatibility with the old single-history file. Never return a
    // Production run on Stage (or the reverse) while target files are created.
    const legacy = readRunDetails();
    return legacy && resolveTarget({ target: legacy.target }) === resolveTarget({ target })
      ? legacy
      : {};
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

async function runSessionFlow(form = {}) {
  const cleaned = sanitizeOverrides(form);
  if (Object.keys(cleaned).length) {
    if (cleaned.SESSION_FLOW_TARGET && !cleaned.FLOW_TARGET) {
      cleaned.FLOW_TARGET = cleaned.SESSION_FLOW_TARGET;
    }
    if (cleaned.FLOW_TARGET && !cleaned.SESSION_FLOW_TARGET) {
      cleaned.SESSION_FLOW_TARGET = cleaned.FLOW_TARGET;
    }
    if (cleaned.SESSION_FLOW_TEACHER_PHONE && !cleaned.TEACHER_PHONE) {
      cleaned.TEACHER_PHONE = cleaned.SESSION_FLOW_TEACHER_PHONE;
    }
    if (cleaned.SESSION_FLOW_TEACHER_OTP && !cleaned.TEACHER_OTP) {
      cleaned.TEACHER_OTP = cleaned.SESSION_FLOW_TEACHER_OTP;
    }
    if (cleaned.SESSION_FLOW_EMAIL_TO && !cleaned.EMAIL_TO) {
      cleaned.EMAIL_TO = cleaned.SESSION_FLOW_EMAIL_TO;
    }
    upsertEnvKeys(cleaned);
    pushLog('Saved form edits to .env');
  }

  const cfg = getConfig();
  const target = resolveTarget({
    target: cfg.SESSION_FLOW_TARGET || cfg.FLOW_TARGET || 'stage',
  });
  const targetUrls = urlsForTarget(target);
  const liveTeacher =
    cfg.SESSION_FLOW_LIVE_TEACHER_PHONE ||
    loadLiveTestTeacherPhone() ||
    '8319779122';
  const teacherPhone =
    target === 'prod'
      ? liveTeacher
      : cfg.SESSION_FLOW_TEACHER_PHONE || cfg.TEACHER_PHONE || '';

  const flowEnv = {
    SESSION_FLOW_TARGET: target,
    FLOW_TARGET: target,
    SESSION_FLOW_FORCE_TEST_TEACHER: target === 'prod' ? '1' : '0',
    FLOW_FORCE_TEST_TEACHER: target === 'prod' ? '1' : '0',
    SESSION_FLOW_AUTO_BATCH: cfg.SESSION_FLOW_AUTO_BATCH || '1',
    SESSION_FLOW_USE_NOW: cfg.SESSION_FLOW_USE_NOW || '1',
    SESSION_FLOW_TIME_LABEL: cfg.SESSION_FLOW_TIME_LABEL || '',
    SESSION_FLOW_END_SESSION: cfg.SESSION_FLOW_END_SESSION || '0',
    SESSION_FLOW_STEPS: cfg.SESSION_FLOW_STEPS || 'admin,batch,teacher,student,meeting,mail',
    SESSION_FLOW_BATCH_NAME: cfg.SESSION_FLOW_BATCH_NAME || '',
    SESSION_FLOW_BATCH_ID: cfg.SESSION_FLOW_BATCH_ID || cfg.BATCH_ID || '',
    BATCH_ID: cfg.BATCH_ID || cfg.SESSION_FLOW_BATCH_ID || '',
    SESSION_ID: cfg.SESSION_ID || cfg.SESSION_FLOW_SESSION_ID || '',
    SESSION_FLOW_SESSION_ID: cfg.SESSION_FLOW_SESSION_ID || cfg.SESSION_ID || '',
    SESSION_FLOW_TEACHER_PHONE: teacherPhone,
    TEACHER_PHONE: teacherPhone,
    SESSION_FLOW_LIVE_TEACHER_PHONE: liveTeacher,
    SESSION_FLOW_TEACHER_OTP:
      cfg.SESSION_FLOW_TEACHER_OTP || cfg.TEACHER_OTP || '',
    TEACHER_OTP: cfg.TEACHER_OTP || cfg.SESSION_FLOW_TEACHER_OTP || '',
    SESSION_FLOW_EMAIL_TO: cfg.SESSION_FLOW_EMAIL_TO || cfg.EMAIL_TO || '',
    EMAIL_TO: cfg.EMAIL_TO || cfg.SESSION_FLOW_EMAIL_TO || '',
    SESSION_FLOW_EXTRA_LINKS: cfg.SESSION_FLOW_EXTRA_LINKS || '',
    PLAYWRIGHT_CHANNEL: cfg.PLAYWRIGHT_CHANNEL || 'chrome',
    STAGELEARN_ADMIN_LOGIN_URL: targetUrls.STAGELEARN_ADMIN_LOGIN_URL,
    STAGELEARN_ADMIN_EMAIL: cfg.STAGELEARN_ADMIN_EMAIL || '',
    STAGELEARN_ADMIN_PASSWORD: cfg.STAGELEARN_ADMIN_PASSWORD || '',
    LIVE_ADMIN_EMAIL: cfg.LIVE_ADMIN_EMAIL || cfg.STAGELEARN_ADMIN_EMAIL || '',
    LIVE_ADMIN_PASSWORD:
      cfg.LIVE_ADMIN_PASSWORD || cfg.STAGELEARN_ADMIN_PASSWORD || '',
    LIVE_HTTP_USER: cfg.LIVE_HTTP_USER || '',
    LIVE_HTTP_PASSWORD: cfg.LIVE_HTTP_PASSWORD || '',
    SESSION_FLOW_BATCHES_URL: targetUrls.SESSION_FLOW_BATCHES_URL,
    TEACHER_BASE_URL: targetUrls.TEACHER_BASE_URL,
    TEACHER_LOGIN_URL: targetUrls.TEACHER_LOGIN_URL,
    SESSION_FLOW_MASTER_IMAGE: cfg.SESSION_FLOW_MASTER_IMAGE || '',
    SESSION_FLOW_SKIP_MASTER_IMAGE: cfg.SESSION_FLOW_SKIP_MASTER_IMAGE || '0',
  };

  // Apply target URLs into process env for this run (not necessarily persisted).
  upsertEnvKeys(flowEnv, { persistEphemeral: false });

  pushLog(
    `Target: ${target === 'prod' ? 'LIVE (classmonitor.com)' : 'STAGE'} · Teacher: ${
      flowEnv.TEACHER_PHONE || '-'
    }${target === 'prod' ? ' [TEST TEACHER ONLY]' : ''} · Auto batch: ${
      flowEnv.SESSION_FLOW_AUTO_BATCH
    } · Email: ${flowEnv.SESSION_FLOW_EMAIL_TO || '-'}`
  );
  pushLog('1/2 Running headed session flow…');

  const test = await runCommand(
    nodeBin(),
    [
      path.join(root, 'scripts', 'session-flow', 'run-tests.js'),
      '--headed',
    ],
    flowEnv
  );

  const counts = parseCountsFromJunit();
  const details = readRunDetails();
  saveTargetRunDetails(target, details);
  // Prefer Playwright exit + details.json — junit path can be empty on some reporters.
  const detailFailed = Number(details.failed || 0);
  const detailTotal = Number(details.total || 0);
  const detailPassed = Number(details.passed || 0);
  const mergedCounts = {
    total: counts.total || detailTotal || (test.code === 0 ? 1 : 0),
    passed:
      counts.total > 0
        ? counts.passed
        : detailTotal > 0
          ? detailPassed
          : test.code === 0
            ? 1
            : 0,
    failed:
      counts.total > 0
        ? counts.failed
        : detailTotal > 0
          ? detailFailed
          : test.code === 0
            ? 0
            : 1,
    skipped: counts.skipped || Number(details.skipped || 0),
  };
  const { status } = writeSummary(mergedCounts, {
    batchId: details.batchId,
    batchName: details.batchName,
    sessionId: details.sessionId,
    teacherPhone: details.teacherPhone || flowEnv.TEACHER_PHONE,
    target,
  });

  if (test.code !== 0) {
    pushLog(`Flow failed (${mergedCounts.passed}/${mergedCounts.total})`);
  } else {
    pushLog(`Headed flow OK · Passed ${mergedCounts.passed}/${mergedCounts.total}`);
  }

  pushLog('2/2 Sending status email…');
  const selectedSteps = new Set(String(flowEnv.SESSION_FLOW_STEPS || '').split(',').map((step) => step.trim()).filter(Boolean));
  if (!selectedSteps.has('mail')) {
    pushLog('Email skipped because Mail step is not selected.');
    return {
      ok: test.code === 0 && mergedCounts.failed === 0,
      ...mergedCounts,
      status,
      emailSent: false,
      batchId: details.batchId || '',
      batchName: details.batchName || '',
      sessionId: details.sessionId || '',
      teacherPhone: details.teacherPhone || flowEnv.TEACHER_PHONE || '',
    };
  }
  const mail = await runCommand(
    nodeBin(),
    [path.join(root, 'scripts', 'session-flow', 'send-report-email.js')],
    {
      ...flowEnv,
      SESSION_FLOW_STATUS: status,
      BUILD_NUMBER: 'local-button',
      BUILD_URL: `http://127.0.0.1:${PORT}/`,
      SMTP_TLS_REJECT_UNAUTHORIZED: 'false',
      NODE_OPTIONS: [process.env.NODE_OPTIONS, '--use-system-ca']
        .filter(Boolean)
        .join(' '),
    }
  );
  const emailSent = mail.code === 0;
  pushLog(emailSent ? 'Email: sent' : 'Email: failed');
  if (!emailSent) {
    String(mail.stderr || mail.stdout || '')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-8)
      .forEach((line) => pushLog(line));
  }

  return {
    ok: test.code === 0 && mergedCounts.failed === 0,
    ...mergedCounts,
    status,
    emailSent,
    batchId: details.batchId || '',
    batchName: details.batchName || '',
    sessionId: details.sessionId || '',
    teacherPhone: details.teacherPhone || flowEnv.TEACHER_PHONE || '',
  };
}

function startJob(form = {}) {
  if (job.running) {
    return { started: false, reason: 'already-running', ...jobStatus() };
  }

  job.running = true;
  job.phase = 'running';
  job.startedAt = new Date().toISOString();
  job.finishedAt = null;
  job.result = null;
  job.error = null;
  job.logs = [];
  pushLog('Started at ' + new Date().toLocaleString('en-IN'));

  setImmediate(async () => {
    try {
      const result = await runSessionFlow(form || {});
      job.result = result;
      job.phase = result.ok ? 'success' : 'failed';
      if (!result.ok) {
        job.error = result.status || 'Flow failed';
      }
    } catch (err) {
      job.phase = 'failed';
      job.error = String(err && err.message ? err.message : err);
      pushLog('ERROR: ' + job.error);
      job.result = { ok: false, error: job.error, emailSent: false };
    } finally {
      job.running = false;
      job.finishedAt = new Date().toISOString();
      pushLog('Finished at ' + new Date().toLocaleString('en-IN'));
    }
  });

  return { started: true, ...jobStatus() };
}

function serveStatic(req, res, url) {
  let rel = url.pathname === '/' ? '/index.html' : url.pathname;
  rel = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(publicDir, rel);
  if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
  };
  res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, port: PORT, running: job.running });
  }

  if (req.method === 'GET' && url.pathname === '/api/config') {
    return sendJson(res, 200, { ok: true, ...getConfig() });
  }

  if (req.method === 'POST' && url.pathname === '/api/config') {
    try {
      const body = await readBody(req);
      const updates = sanitizeOverrides(body);
      upsertEnvKeys(updates);
      return sendJson(res, 200, { ok: true, ...getConfig() });
    } catch (err) {
      return sendJson(res, 400, {
        ok: false,
        error: String(err && err.message ? err.message : err),
      });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/status') {
    return sendJson(res, 200, jobStatus());
  }

  if (req.method === 'POST' && url.pathname === '/api/reset') {
    resetJobIdle();
    job.error = null;
    pushLog('Manual unlock at ' + new Date().toLocaleString());
    return sendJson(res, 200, { ok: true, ...jobStatus() });
  }

  if (req.method === 'POST' && url.pathname === '/api/run') {
    try {
      const body = await readBody(req);
      const started = startJob(body);
      return sendJson(res, 200, { ok: true, ...started });
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: String(err && err.message ? err.message : err),
      });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/end-session') {
    try {
      const body = await readBody(req);
      const batchId = String(body.batchId || '').trim();
      const sessionId = String(body.sessionId || '').trim();
      if (!batchId || !sessionId) {
        return sendJson(res, 400, { ok: false, error: 'Batch ID and Session ID are required.' });
      }
      const cleaned = sanitizeOverrides(body);
      if (Object.keys(cleaned).length) upsertEnvKeys(cleaned);
      const cfg = getConfig();
      const target = resolveTarget({ target: cfg.SESSION_FLOW_TARGET || cfg.FLOW_TARGET || 'stage' });
      const urls = urlsForTarget(target);
      const teacherPhone = target === 'prod'
        ? (cfg.SESSION_FLOW_LIVE_TEACHER_PHONE || loadLiveTestTeacherPhone())
        : (cfg.SESSION_FLOW_TEACHER_PHONE || cfg.TEACHER_PHONE || '');
      pushLog(`Ending selected Teacher Portal session · batch ${batchId} · session ${sessionId}`);
      const result = await runCommand(nodeBin(), [path.join(root, 'scripts', 'session-flow', 'end-teacher-session.js')], {
        SESSION_FLOW_TARGET: target,
        FLOW_TARGET: target,
        BATCH_ID: batchId,
        SESSION_ID: sessionId,
        SESSION_FLOW_END_BATCH_ID: batchId,
        SESSION_FLOW_END_SESSION_ID: sessionId,
        SESSION_FLOW_TEACHER_PHONE: teacherPhone,
        TEACHER_PHONE: teacherPhone,
        SESSION_FLOW_TEACHER_OTP: cfg.SESSION_FLOW_TEACHER_OTP || cfg.TEACHER_OTP || '',
        TEACHER_OTP: cfg.TEACHER_OTP || cfg.SESSION_FLOW_TEACHER_OTP || '',
        TEACHER_BASE_URL: urls.TEACHER_BASE_URL,
        TEACHER_LOGIN_URL: urls.TEACHER_LOGIN_URL,
        PLAYWRIGHT_CHANNEL: cfg.PLAYWRIGHT_CHANNEL || 'chrome',
        LIVE_HTTP_USER: cfg.LIVE_HTTP_USER || '',
        LIVE_HTTP_PASSWORD: cfg.LIVE_HTTP_PASSWORD || '',
      });
      const ok = result.code === 0;
      if (!ok) {
        return sendJson(res, 500, {
          ok: false,
          emailSent: false,
          error: String(result.stderr || result.stdout || 'Could not end session.').slice(-600),
        });
      }
      writeSummary({ total: 1, passed: 1, failed: 0, skipped: 0 }, {
        batchId,
        sessionId,
        teacherPhone,
        target,
      });
      pushLog(`Session ended · sending status email · batch ${batchId} · session ${sessionId}`);
      const mail = await runCommand(nodeBin(), [path.join(root, 'scripts', 'session-flow', 'send-end-session-email.js')], {
        SESSION_FLOW_EMAIL_TO: cfg.SESSION_FLOW_EMAIL_TO || cfg.EMAIL_TO,
        EMAIL_TO: cfg.EMAIL_TO || cfg.SESSION_FLOW_EMAIL_TO,
        SESSION_FLOW_END_BATCH_ID: batchId,
        SESSION_FLOW_END_SESSION_ID: sessionId,
        SESSION_FLOW_TEACHER_PHONE: teacherPhone,
        TEACHER_PHONE: teacherPhone,
        SESSION_FLOW_TARGET: target,
        SMTP_TLS_REJECT_UNAUTHORIZED: 'false',
        NODE_OPTIONS: [process.env.NODE_OPTIONS, '--use-system-ca'].filter(Boolean).join(' '),
      });
      const emailSent = mail.code === 0;
      pushLog(emailSent ? 'End-session email: sent' : 'End-session email: failed');
      return sendJson(res, emailSent ? 200 : 500, {
        ok: emailSent,
        emailSent,
        error: emailSent ? null : String(mail.stderr || mail.stdout || 'End-session email failed.').slice(-600),
      });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/history/latest') {
    const target = resolveTarget({ target: url.searchParams.get('target') || 'stage' });
    const details = readTargetRunDetails(target);
    if (!details || !Object.keys(details).length) {
      return sendJson(res, 404, { ok: false, error: `No completed ${target === 'prod' ? 'Production' : 'Stage'} Session Flow report found yet.` });
    }
    return sendJson(res, 200, { ok: true, target, details });
  }

  if (req.method === 'POST' && url.pathname === '/api/email-last') {
    try {
      const body = await readBody(req);
      const target = resolveTarget({ target: body.target || 'stage' });
      const details = readTargetRunDetails(target);
      if (!details || !Object.keys(details).length) {
        return sendJson(res, 404, { ok: false, error: `No completed ${target === 'prod' ? 'Production' : 'Stage'} Session Flow report found yet.` });
      }
      const cfg = getConfig();
      pushLog(`Sending last flow email; batch ${details.batchId || '-'}; session ${details.sessionId || '-'}`);
      const mail = await runCommand(nodeBin(), [path.join(root, 'scripts', 'session-flow', 'send-report-email.js')], {
        SESSION_FLOW_EMAIL_TO: cfg.SESSION_FLOW_EMAIL_TO || cfg.EMAIL_TO,
        EMAIL_TO: cfg.EMAIL_TO || cfg.SESSION_FLOW_EMAIL_TO,
        SESSION_FLOW_EXTRA_LINKS: cfg.SESSION_FLOW_EXTRA_LINKS || '',
        SESSION_FLOW_TARGET: details.target || target,
        SESSION_FLOW_STATUS: details.status || 'UNKNOWN',
        BUILD_NUMBER: 'last-flow-report',
        BUILD_URL: `http://127.0.0.1:${PORT}/`,
        SMTP_TLS_REJECT_UNAUTHORIZED: 'false',
        NODE_OPTIONS: [process.env.NODE_OPTIONS, '--use-system-ca'].filter(Boolean).join(' '),
      });
      const emailSent = mail.code === 0;
      pushLog(emailSent ? 'Last flow email: sent' : 'Last flow email: failed');
      return sendJson(res, emailSent ? 200 : 500, {
        ok: emailSent, emailSent, details,
        error: emailSent ? null : String(mail.stderr || mail.stdout || 'Last flow email failed.').slice(0, 400),
      });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/email') {
    try {
      const body = await readBody(req);
      const cleaned = sanitizeOverrides(body);
      if (Object.keys(cleaned).length) upsertEnvKeys(cleaned);
      const cfg = getConfig();
      pushLog('Manual email send…');
      const mail = await runCommand(
        nodeBin(),
        [path.join(root, 'scripts', 'session-flow', 'send-report-email.js')],
        {
          SESSION_FLOW_EMAIL_TO: cfg.SESSION_FLOW_EMAIL_TO || cfg.EMAIL_TO,
          EMAIL_TO: cfg.EMAIL_TO || cfg.SESSION_FLOW_EMAIL_TO,
          SESSION_FLOW_EXTRA_LINKS: cfg.SESSION_FLOW_EXTRA_LINKS || '',
          SESSION_FLOW_STATUS:
            process.env.SESSION_FLOW_STATUS ||
            (fs.existsSync(
              path.join(root, 'reports', 'session-flow-run-details.json')
            )
              ? 'SUCCESS'
              : 'UNKNOWN'),
          BUILD_NUMBER: 'local-button',
          SMTP_TLS_REJECT_UNAUTHORIZED: 'false',
          NODE_OPTIONS: [process.env.NODE_OPTIONS, '--use-system-ca']
            .filter(Boolean)
            .join(' '),
        }
      );
      const emailSent = mail.code === 0;
      pushLog(emailSent ? 'Email: sent' : 'Email: failed');
      return sendJson(res, emailSent ? 200 : 500, {
        ok: emailSent,
        emailSent,
        error: emailSent
          ? null
          : String(mail.stderr || mail.stdout || 'email failed').slice(0, 400),
      });
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: String(err && err.message ? err.message : err),
      });
    }
  }

  if (req.method === 'GET') {
    return serveStatic(req, res, url);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.requestTimeout = 0;
server.headersTimeout = 0;
server.keepAliveTimeout = 120000;
server.timeout = 0;

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(
      `Port ${PORT} already in use. Close old Session Flow Button, then retry.`
    );
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  const page = `http://127.0.0.1:${PORT}`;
  console.log(`Session Flow Button ready: ${page}`);
  if (process.env.SESSION_FLOW_OPEN_BROWSER === '1' && process.platform === 'win32') {
    try {
      const opener = spawn(
        process.env.ComSpec || 'cmd.exe',
        ['/d', '/s', '/c', `start "" "${page}"`],
        { windowsHide: true, detached: true, stdio: 'ignore' }
      );
      opener.on('error', (err) => {
        console.warn(
          `Browser open skipped: ${err && err.message ? err.message : err}`
        );
      });
      opener.unref();
    } catch (err) {
      console.warn(
        `Browser open skipped: ${err && err.message ? err.message : err}`
      );
    }
  }
});
