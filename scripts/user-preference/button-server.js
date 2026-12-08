/**
 * One-button panel for User Preference forms (one + group).
 *
 * Start: npm run user-preference:button
 * Open:  http://127.0.0.1:5059
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { loadEnvFile } = require('../../utils/helpers');

const root = path.join(__dirname, '..', '..');
const envPath = path.join(root, '.env');
loadEnvFile(envPath);

process.on('uncaughtException', (err) => {
  console.error(
    '[user-pref-button] uncaughtException:',
    err && err.message ? err.message : err
  );
});
process.on('unhandledRejection', (err) => {
  console.error(
    '[user-pref-button] unhandledRejection:',
    err && err.message ? err.message : err
  );
});

const PORT = Number(process.env.USER_PREF_BUTTON_PORT || 5059);
const publicDir = path.join(__dirname, 'public');

const CONFIG_KEYS = [
  'USER_PREF_BASE_URL',
  'USER_PREF_FORM_TYPE',
  'USER_PREF_PHONE',
  'USER_PREF_PARENT_NAME',
  'USER_PREF_EMAIL',
  'USER_PREF_CHILD_NAME',
  'USER_PREF_CHILD_AGE',
  'USER_PREF_EXECUTIVE',
  'USER_PREF_ONE_PACKAGE_ID',
  'USER_PREF_ONE_PACKAGE',
  'USER_PREF_ONE_TRACK_ID',
  'USER_PREF_ONE_TRACK',
  'USER_PREF_GROUP_PACKAGE_ID',
  'USER_PREF_GROUP_PACKAGE',
  'USER_PREF_KIT',
  'USER_PREF_PAYMENT_TYPE',
  'USER_PREF_PAID_AMOUNT',
  'USER_PREF_REMAIN_AMOUNT',
  'USER_PREF_START_DAYS_AHEAD',
  'USER_PREF_DAYS',
  'USER_PREF_TIME',
  'USER_PREF_REMARK',
  'USER_PREF_SCREENSHOT',
  'PLAYWRIGHT_CHANNEL',
];

const DEFAULTS = {
  USER_PREF_BASE_URL: 'https://stagelearn.classmonitor.com',
  USER_PREF_FORM_TYPE: 'both',
  USER_PREF_PHONE: '8556007755',
  USER_PREF_PARENT_NAME: 'Test automation',
  USER_PREF_EMAIL: 'automation@classmonitor.com',
  USER_PREF_CHILD_NAME: 'Child automation',
  USER_PREF_CHILD_AGE: '6',
  USER_PREF_EXECUTIVE: 'Shubham Tiwari QA',
  USER_PREF_ONE_PACKAGE_ID: '63',
  USER_PREF_ONE_PACKAGE: 'Public Speaking - 30 Sessions',
  USER_PREF_ONE_TRACK_ID: '50',
  USER_PREF_ONE_TRACK: 'Public Speaking - JavaScript',
  USER_PREF_GROUP_PACKAGE_ID: '52',
  USER_PREF_GROUP_PACKAGE: 'Public Speaking Program',
  USER_PREF_KIT: 'withoutkit',
  USER_PREF_PAYMENT_TYPE: 'full',
  USER_PREF_PAID_AMOUNT: '1000',
  USER_PREF_REMAIN_AMOUNT: '0',
  USER_PREF_START_DAYS_AHEAD: '1',
  USER_PREF_DAYS: 'Mon,Wed',
  USER_PREF_TIME: '15:00',
  USER_PREF_REMARK:
    'Prefer Mon/Wed 3:00 PM IST. Automation test enrollment.',
  USER_PREF_SCREENSHOT: path.join(
    root,
    'test-data',
    'fixtures',
    'payment-screenshot.png'
  ),
  PLAYWRIGHT_CHANNEL: 'chrome',
};

const STUCK_MS = 45 * 60 * 1000;

const job = {
  running: false,
  phase: 'idle',
  startedAt: null,
  finishedAt: null,
  formType: '',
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
    ok: true,
    running: job.running,
    phase: job.phase,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    formType: job.formType,
    error: job.error,
    logs: job.logs.slice(-120),
    result: job.result,
  };
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function serveFile(res, filePath, contentType) {
  res.writeHead(200, { 'Content-Type': contentType });
  res.end(fs.readFileSync(filePath));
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
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function envVal(key) {
  const v = process.env[key];
  if (v === undefined || v === null || String(v).trim() === '') {
    return DEFAULTS[key] != null ? DEFAULTS[key] : '';
  }
  return String(v);
}

function getConfig() {
  const cfg = {};
  for (const key of CONFIG_KEYS) cfg[key] = envVal(key);
  return cfg;
}

function sanitizeOverrides(input = {}) {
  const out = {};
  for (const key of CONFIG_KEYS) {
    if (Object.prototype.hasOwnProperty.call(input, key)) {
      out[key] = String(input[key] == null ? '' : input[key]).trim();
    }
  }
  return out;
}

function upsertEnvKeys(updates) {
  let text = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  if (text && !text.endsWith('\n')) text += '\n';

  for (const [key, value] of Object.entries(updates)) {
    const line = `${key}=${value}`;
    const re = new RegExp(`^${key}=.*$`, 'm');
    if (re.test(text)) text = text.replace(re, line);
    else text += `${line}\n`;
    process.env[key] = value;
  }

  fs.writeFileSync(envPath, text, 'utf8');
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
    PLAYWRIGHT_HTML_REPORT: 'playwright-report-user-preference',
    PLAYWRIGHT_JSON_OUTPUT: 'playwright-report-user-preference\\results.json',
    PLAYWRIGHT_JUNIT_OUTPUT: 'playwright-report-user-preference\\junit.xml',
    PLAYWRIGHT_OUTPUT_DIR: 'test-results-user-preference',
  };
}

function nodeBin() {
  return process.execPath || 'node';
}

function runSpawnOnce(command, args, envExtra, useShell) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const child = spawn(command, args, {
      cwd: root,
      env: childEnv(envExtra),
      shell: !!useShell,
      windowsHide: true,
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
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
    result = await runSpawnOnce('cmd.exe', ['/d', '/s', '/c', quoted], envExtra, false);
  }
  return result;
}

function parseCountsFromJunit() {
  const junitPath = path.join(root, 'playwright-report-user-preference', 'junit.xml');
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

function writeSummary(counts, formType = '') {
  const reportsDir = path.join(root, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const summaryPath = path.join(reportsDir, 'user-preference-execution-summary.txt');
  const text = [
    'ClassMonitor User Preference Forms',
    `Status: ${counts.failed ? 'FAILURE' : 'SUCCESS'}`,
    `FormType: ${formType || '-'}`,
    `Total: ${counts.total}`,
    `Passed: ${counts.passed}`,
    `Failed: ${counts.failed}`,
    `Skipped: ${counts.skipped}`,
    `WhenIST: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
    `Via: Local Button`,
    '',
  ].join('\n');
  fs.writeFileSync(summaryPath, text, 'utf8');
  return summaryPath;
}

function tailLines(text, n = 16) {
  return text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-n);
}

async function runUserPreferenceFlow(form = {}, onLog = () => {}) {
  const logs = [];
  const log = (line) => {
    logs.push(line);
    onLog(line);
  };

  const cleaned = sanitizeOverrides(form);
  if (Object.keys(cleaned).length) {
    upsertEnvKeys(cleaned);
    log('Saved form edits to .env');
  }

  const flowEnv = { ...getConfig(), ...sanitizeOverrides(form) };
  const formType = String(flowEnv.USER_PREF_FORM_TYPE || 'both').toLowerCase();
  if (!['one', 'group', 'both'].includes(formType)) {
    throw new Error('USER_PREF_FORM_TYPE must be one | group | both');
  }
  flowEnv.USER_PREF_FORM_TYPE = formType;

  const phone = String(flowEnv.USER_PREF_PHONE || '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(phone)) {
    throw new Error('USER_PREF_PHONE must be a valid 10-digit Indian mobile');
  }
  flowEnv.USER_PREF_PHONE = phone;

  log(`Form type: ${formType}`);
  log(`Phone: ${phone}`);
  log(`Base: ${flowEnv.USER_PREF_BASE_URL}`);
  log('Running headed Playwright user-preference specs…');

  const test = await runCommand(
    nodeBin(),
    [
      path.join(root, 'scripts', 'playwright-safe.js'),
      'test',
      'tests/stagelearn/user-preference.spec.js',
      '--project=chromium',
      '--headed',
    ],
    flowEnv
  );

  tailLines(test.stdout, 20).forEach((line) => log(line));
  if (test.code !== 0) {
    tailLines(test.stderr, 12).forEach((line) => log(line));
  }

  const counts = parseCountsFromJunit();
  writeSummary(counts, formType);
  const ok = test.code === 0 && counts.failed === 0 && counts.total > 0;

  log(
    ok
      ? `DONE: PASS — ${counts.passed}/${counts.total}`
      : `DONE: FAIL — ${counts.passed}/${counts.total}`
  );

  return {
    ok,
    formType,
    phone,
    error: ok
      ? null
      : `User preference flow failed (${counts.passed}/${counts.total})`,
    ...counts,
    logs,
  };
}

function startJob(form) {
  if (job.running) {
    return { started: false, alreadyRunning: true, ...jobStatus() };
  }

  job.running = true;
  job.phase = 'running';
  job.startedAt = new Date().toISOString();
  job.finishedAt = null;
  job.formType = String(form.USER_PREF_FORM_TYPE || getConfig().USER_PREF_FORM_TYPE || 'both');
  job.result = null;
  job.error = null;
  job.logs = [];
  pushLog('Job queued at ' + new Date().toLocaleString());

  setImmediate(async () => {
    try {
      const result = await runUserPreferenceFlow(form, pushLog);
      job.formType = result.formType || job.formType;
      job.result = result;
      job.error = result.ok ? null : result.error || 'Failed';
      job.phase = result.ok ? 'ok' : 'bad';
      pushLog(result.ok ? 'DONE: PASS' : `DONE: FAIL — ${job.error}`);
    } catch (err) {
      const message = String(err && err.message ? err.message : err);
      job.error = message;
      job.phase = 'bad';
      job.result = {
        ok: false,
        error: message,
        total: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        logs: job.logs.slice(),
      };
      pushLog('ERROR: ' + message);
    } finally {
      job.running = false;
      job.finishedAt = new Date().toISOString();
    }
  });

  return { started: true, alreadyRunning: false, ...jobStatus() };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    return serveFile(
      res,
      path.join(publicDir, 'index.html'),
      'text/html; charset=utf-8'
    );
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, port: PORT, service: 'user-preference-button' });
  }

  if (req.method === 'GET' && url.pathname === '/api/config') {
    return sendJson(res, 200, getConfig());
  }

  if (req.method === 'GET' && url.pathname === '/api/status') {
    return sendJson(res, 200, jobStatus());
  }

  if (req.method === 'POST' && url.pathname === '/api/config') {
    try {
      const body = await readBody(req);
      const cleaned = sanitizeOverrides(body);
      upsertEnvKeys(cleaned);
      return sendJson(res, 200, { ok: true, config: getConfig() });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: String(err.message || err) });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/run') {
    try {
      const body = await readBody(req);
      const started = startJob(body || {});
      return sendJson(res, started.alreadyRunning ? 409 : 200, started);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: String(err.message || err) });
    }
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[user-pref-button] http://127.0.0.1:${PORT}`);
});
