/**
 * One-button panel for subscription flow (headed) + editable config + mail + Jenkins.
 *
 * Start: npm run subscription-flow:button
 * Open:  http://127.0.0.1:5056
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { loadEnvFile } = require('../../utils/helpers');
const {
  fetchPackagesWithTracks,
  CACHE_PATH: PACKAGES_CACHE,
} = require('./fetch-packages-with-tracks');

const root = path.join(__dirname, '..', '..');
const envPath = path.join(root, '.env');
loadEnvFile(envPath);

const PORT = Number(process.env.SUB_FLOW_BUTTON_PORT || 5056);
const publicDir = path.join(__dirname, 'public');
const jenkinsUrl = (process.env.JENKINS_URL || 'http://localhost:8080').replace(/\/$/, '');
const jenkinsJob =
  process.env.JENKINS_SUB_FLOW_JOB || 'ClassMonitor-Subscription-Flow-CI';

const CONFIG_KEYS = [
  'FLOW_PHONE',
  'FLOW_PACKAGE',
  'FLOW_PACKAGE_ID',
  'FLOW_SKIP_BUY',
  'FLOW_DO_BUY',
  'FLOW_DO_BATCH',
  'FLOW_DO_ASSIGN',
  'BUY_OFFLINE_USER_NAME',
  'BUY_OFFLINE_USER_EMAIL',
  'BUY_OFFLINE_LOCATION',
  'BUY_OFFLINE_REFERRED_BY',
  'BUY_OFFLINE_STUDENT_NAME',
  'BUY_OFFLINE_STUDENT_CLASS',
  'BUY_OFFLINE_PACKAGE_FILTER',
  'BUY_OFFLINE_AMOUNT',
  'BUY_OFFLINE_AGENT_VALUE',
  'FLOW_START_DATE',
  'FLOW_BATCH_REMARK',
  'FLOW_TRACK_ID',
  'ASSIGN_TEACHER_DAY_INDEX',
  'ASSIGN_TEACHER_TIME',
  'ASSIGN_TEACHER_TIME_LABEL',
  'ASSIGN_TEACHER_FALLBACK_ID',
  'ASSIGN_TEACHER_FALLBACK_NAME',
  'STAGELEARN_ADMIN_EMAIL',
  'STAGELEARN_ADMIN_PASSWORD',
  'STAGELEARN_ADMIN_LOGIN_URL',
  'FLOW_SUBSCRIPTIONS_URL',
  'ASSIGN_TEACHER_BATCHES_URL',
  'ASSIGN_TEACHER_AVAILABLE_URL',
  'SUB_FLOW_EMAIL_TO',
];

const DEFAULTS = {
  FLOW_PHONE: '8556007755',
  FLOW_PACKAGE: 'Public Speaking - 30 Sessions',
  FLOW_PACKAGE_ID: '',
  FLOW_SKIP_BUY: '0',
  FLOW_DO_BUY: '1',
  FLOW_DO_BATCH: '1',
  FLOW_DO_ASSIGN: '1',
  BUY_OFFLINE_USER_NAME: 'Test automation',
  BUY_OFFLINE_USER_EMAIL: 'automation@classmonitor.com',
  BUY_OFFLINE_LOCATION: 'Indore',
  BUY_OFFLINE_REFERRED_BY: 'School',
  BUY_OFFLINE_STUDENT_NAME: 'Child automation',
  BUY_OFFLINE_STUDENT_CLASS: 'Class 1',
  BUY_OFFLINE_PACKAGE_FILTER: 'Live Classes',
  BUY_OFFLINE_AMOUNT: '1200',
  BUY_OFFLINE_AGENT_VALUE: '521',
  FLOW_START_DATE: '',
  FLOW_BATCH_REMARK: 'automation',
  FLOW_TRACK_ID: '',
  ASSIGN_TEACHER_DAY_INDEX: '0',
  ASSIGN_TEACHER_TIME: '15:30',
  ASSIGN_TEACHER_TIME_LABEL: '3:30 PM',
  ASSIGN_TEACHER_FALLBACK_ID: '157',
  ASSIGN_TEACHER_FALLBACK_NAME: 'Avible Teacher',
  STAGELEARN_ADMIN_LOGIN_URL:
    'https://stagelearn.classmonitor.com/learn/admin/login',
  FLOW_SUBSCRIPTIONS_URL:
    'https://stagelearn.classmonitor.com/learn/admin/live_class/subscriptions',
  ASSIGN_TEACHER_BATCHES_URL:
    'https://stagelearn.classmonitor.com/learn/admin/live_class/batches',
  ASSIGN_TEACHER_AVAILABLE_URL:
    'https://stagelearn.classmonitor.com/learn/admin/live_class/availableTeacher',
  SUB_FLOW_EMAIL_TO: 'shubham@classmonitor.com',
};

const STUCK_MS = 45 * 60 * 1000; // auto-unlock after 45 min

const job = {
  running: false,
  phase: 'idle',
  startedAt: null,
  finishedAt: null,
  phone: '',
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
    job.phase = 'idle';
    job.error = 'Previous run timed out / unlocked';
    job.finishedAt = new Date().toISOString();
  }

  return {
    ok: true,
    running: job.running,
    phase: job.phase,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    phone: job.phone,
    error: job.error,
    logs: job.logs.slice(-80),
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

function readPackagesCache() {
  if (!fs.existsSync(PACKAGES_CACHE)) return null;
  try {
    return JSON.parse(fs.readFileSync(PACKAGES_CACHE, 'utf8'));
  } catch (_) {
    return null;
  }
}

function envVal(key) {
  const v = process.env[key];
  if (v === undefined || v === null || String(v).trim() === '') {
    return DEFAULTS[key] != null ? DEFAULTS[key] : '';
  }
  return String(v);
}

function getConfig() {
  const cfg = { freshPhone: false };
  for (const key of CONFIG_KEYS) {
    cfg[key] = envVal(key);
  }
  if (!cfg.FLOW_START_DATE) {
    const start = new Date();
    start.setDate(start.getDate() + 4);
    const yyyy = start.getFullYear();
    const mm = String(start.getMonth() + 1).padStart(2, '0');
    const dd = String(start.getDate()).padStart(2, '0');
    cfg.FLOW_START_DATE = `${yyyy}-${mm}-${dd}`;
  }
  if (!cfg.SUB_FLOW_EMAIL_TO) {
    cfg.SUB_FLOW_EMAIL_TO = envVal('EMAIL_TO') || DEFAULTS.SUB_FLOW_EMAIL_TO;
  }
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
    if (re.test(text)) {
      text = text.replace(re, line);
    } else {
      text += `${line}\n`;
    }
    process.env[key] = value;
  }

  fs.writeFileSync(envPath, text, 'utf8');
}

/**
 * Form / POST body wins 100%. No silent phone swap, no auto skip-buy.
 * Jo edit kiya — wahi env child process ko milti hai.
 */
function buildFlowEnv(overrides = {}) {
  const base = getConfig();
  const merged = { ...base, ...sanitizeOverrides(overrides) };
  delete merged.freshPhone;

  const phone = String(merged.FLOW_PHONE || '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(phone)) {
    throw new Error(
      'Phone invalid/empty. Form mein 10-digit number daalo (ya Generate dabao), phir Run.'
    );
  }

  const packageName = String(merged.FLOW_PACKAGE || '').trim();
  if (!packageName) {
    throw new Error('Package empty. List se package choose karo, phir Run.');
  }

  const packageId = String(merged.FLOW_PACKAGE_ID || '').trim();
  const trackId = String(merged.FLOW_TRACK_ID || '').trim();

  // Step ticks from UI (1/0). FLOW_SKIP_BUY kept in sync with DO_BUY.
  const doBuy = merged.FLOW_DO_BUY === '0' ? '0' : '1';
  const doBatch = merged.FLOW_DO_BATCH === '0' ? '0' : '1';
  const doAssign = merged.FLOW_DO_ASSIGN === '0' ? '0' : '1';
  if (doBuy === '0' && doBatch === '0' && doAssign === '0') {
    throw new Error(
      'Koi step tick nahi. Subscription / Batch / Assign Teacher mein se kam se kam ek tick karo.'
    );
  }
  const skipBuy = doBuy === '0' ? '1' : '0';

  const flowEnv = {
    ...merged,
    FLOW_PHONE: phone,
    BUY_OFFLINE_PHONE: phone,
    FLOW_PACKAGE: packageName,
    BUY_OFFLINE_PACKAGE: packageName,
    FLOW_PACKAGE_ID: packageId,
    BUY_OFFLINE_PACKAGE_ID: packageId,
    ASSIGN_TEACHER_PACKAGE_ID: packageId || merged.ASSIGN_TEACHER_PACKAGE_ID || '',
    FLOW_TRACK_ID: trackId,
    FLOW_DO_BUY: doBuy,
    FLOW_DO_BATCH: doBatch,
    FLOW_DO_ASSIGN: doAssign,
    FLOW_SKIP_BUY: skipBuy,
    FLOW_PASTED_PHONE: '0',
    FLOW_PHONE_FALLBACK: '0',
  };

  return { phone, flowEnv, packageName, packageId, skipBuy, doBuy, doBatch, doAssign };
}

function runCommand(command, args, envExtra = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: root,
      env: {
        ...process.env,
        ...envExtra,
        // Keep headed visible: do not force CI=true.
        CI: 'false',
        PLAYWRIGHT_BROWSERS_PATH:
          process.env.PLAYWRIGHT_BROWSERS_PATH ||
          path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
        PLAYWRIGHT_HTML_REPORT: 'playwright-report-subscription-flow',
        PLAYWRIGHT_JSON_OUTPUT: 'playwright-report-subscription-flow\\results.json',
        PLAYWRIGHT_JUNIT_OUTPUT: 'playwright-report-subscription-flow\\junit.xml',
        PLAYWRIGHT_OUTPUT_DIR: 'test-results-subscription-flow',
      },
      shell: true,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

function parseCountsFromJunit() {
  const junitPath = path.join(
    root,
    'playwright-report-subscription-flow',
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

function writeSummary(counts, phone = '') {
  const reportsDir = path.join(root, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const summaryPath = path.join(
    reportsDir,
    'subscription-flow-execution-summary.txt'
  );
  const text = [
    'ClassMonitor Subscription Flow',
    `Status: ${counts.failed ? 'FAILURE' : 'SUCCESS'}`,
    `Phone: ${phone || '-'}`,
    `Total: ${counts.total}`,
    `Passed: ${counts.passed}`,
    `Failed: ${counts.failed}`,
    `Skipped: ${counts.skipped}`,
    `WhenIST: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
    '',
  ].join('\n');
  fs.writeFileSync(summaryPath, text, 'utf8');
  return summaryPath;
}

function tailLines(text, n = 12) {
  return text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-n);
}

async function triggerJenkins(logs, flowEnv = {}) {
  const user = (process.env.JENKINS_USER || '').trim();
  const token = (process.env.JENKINS_TOKEN || process.env.JENKINS_API_TOKEN || '').trim();
  const emailTo = (
    flowEnv.SUB_FLOW_EMAIL_TO ||
    process.env.SUB_FLOW_EMAIL_TO ||
    process.env.EMAIL_TO ||
    'shubham@classmonitor.com'
  ).trim();

  const params = new URLSearchParams({
    SUB_FLOW_EMAIL_TO: emailTo,
    // Local button already emails. Keep Jenkins CI silent on trigger (no SUCCESS spam).
    SUB_FLOW_SEND_EMAIL: 'false',
  });
  if ((flowEnv.FLOW_PHONE || '').trim()) {
    params.set('FLOW_PHONE', flowEnv.FLOW_PHONE.trim());
  }
  if ((flowEnv.FLOW_PACKAGE || '').trim()) {
    params.set('FLOW_PACKAGE', flowEnv.FLOW_PACKAGE.trim());
  }

  const buildUrl =
    `${jenkinsUrl}/job/${encodeURIComponent(jenkinsJob)}/buildWithParameters?` +
    params.toString();

  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (user && token) {
    headers.Authorization =
      'Basic ' + Buffer.from(`${user}:${token}`).toString('base64');
  }

  try {
    const crumbRes = await fetch(`${jenkinsUrl}/crumbIssuer/api/json`, {
      headers: user && token ? { Authorization: headers.Authorization } : {},
    });
    if (crumbRes.ok) {
      const crumb = await crumbRes.json();
      if (crumb && crumb.crumbRequestField && crumb.crumb) {
        headers[crumb.crumbRequestField] = crumb.crumb;
      }
    }

    const res = await fetch(buildUrl, { method: 'POST', headers });
    if (res.status === 201 || res.status === 200 || res.status === 302) {
      logs.push(`Jenkins: started ${jenkinsJob}`);
      return true;
    }
    logs.push(
      `Jenkins: HTTP ${res.status} — ${(await res.text()).slice(0, 180)}`
    );
    return false;
  } catch (err) {
    logs.push(`Jenkins: ${String(err && err.message ? err.message : err)}`);
    return false;
  }
}

async function runSubscriptionFlow(form = {}, onLog = () => {}) {
  const logs = [];
  const log = (line) => {
    logs.push(line);
    onLog(line);
  };

  // Persist exact form edits to .env so run matches what user sees.
  const cleaned = sanitizeOverrides(form);
  if (Object.keys(cleaned).length) {
    upsertEnvKeys(cleaned);
    log('Saved form edits to .env');
  }

  const { phone, flowEnv, packageName, packageId, doBuy, doBatch, doAssign } =
    buildFlowEnv(form);

  log(`EXACT phone: ${phone}`);
  log(`EXACT package: ${packageName} (id ${packageId || '-'})`);
  log(`EXACT track: ${flowEnv.FLOW_TRACK_ID || '-'}`);
  log(
    `Ticks → Subscription:${doBuy === '1' ? 'ON' : 'off'} | Batch:${doBatch === '1' ? 'ON' : 'off'} | Assign:${doAssign === '1' ? 'ON' : 'off'}`
  );
  log('1/3 Headed subscription flow…');

  const test = await runCommand(
    'npm',
    ['run', 'test:subscription-flow:headed'],
    flowEnv
  );
  tailLines(test.stdout, 15).forEach((line) => log(line));
  if (test.code !== 0) {
    tailLines(test.stderr, 8).forEach((line) => log(line));
    const counts = parseCountsFromJunit();
    writeSummary(counts, phone);
    return {
      ok: false,
      error: `Subscription flow failed for ${phone} (${counts.passed}/${counts.total})`,
      phone,
      ...counts,
      emailSent: false,
      jenkinsStarted: false,
      logs,
    };
  }
  log('Headed flow: OK');

  const counts = parseCountsFromJunit();
  writeSummary(counts, phone);
  log(`Status: Passed ${counts.passed}/${counts.total} · phone ${phone}`);

  log('2/3 Sending email…');
  const mail = await runCommand('npm', ['run', 'subscription-flow:email'], {
    ...flowEnv,
    SUB_FLOW_STATUS: counts.failed ? 'FAILURE' : 'SUCCESS',
    SUB_FLOW_EMAIL_VIA: 'Local Button',
  });
  const emailSent = mail.code === 0;
  log(emailSent ? 'Email: sent' : 'Email: failed');
  if (!emailSent) {
    tailLines(mail.stderr || mail.stdout, 6).forEach((line) => log(line));
  }

  log('3/3 Triggering Jenkins…');
  const jenkinsLogs = [];
  const jenkinsStarted = await triggerJenkins(jenkinsLogs, flowEnv);
  jenkinsLogs.forEach((line) => log(line));

  return {
    ok: test.code === 0 && counts.failed === 0 && counts.total > 0,
    phone,
    ...counts,
    emailSent,
    jenkinsStarted,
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
  job.phone = '';
  job.result = null;
  job.error = null;
  job.logs = [];
  pushLog('Job queued at ' + new Date().toLocaleString());

  setImmediate(async () => {
    try {
      const result = await runSubscriptionFlow(form, pushLog);
      job.phone = result.phone || '';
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
        emailSent: false,
        jenkinsStarted: false,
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

  if (req.method === 'GET' && url.pathname === '/api/config') {
    return sendJson(res, 200, getConfig());
  }

  if (req.method === 'GET' && url.pathname === '/api/packages') {
    const cached = readPackagesCache();
    if (cached) return sendJson(res, 200, { ok: true, ...cached });
    return sendJson(res, 200, {
      ok: true,
      packagesWithTracksCount: 0,
      withTracks: [],
      packages: [],
      note: 'Cache empty — click Refresh packages',
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/packages/refresh') {
    try {
      const data = await fetchPackagesWithTracks();
      return sendJson(res, 200, { ok: true, ...data });
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: String(err && err.message ? err.message : err),
      });
    }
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
    job.phase = 'idle';
    job.error = null;
    pushLog('Manual unlock at ' + new Date().toLocaleString());
    return sendJson(res, 200, { ok: true, ...jobStatus() });
  }

  if (req.method === 'POST' && url.pathname === '/api/run') {
    try {
      const body = await readBody(req);
      const started = startJob(body);
      // Always return quickly — UI polls /api/status (no long-lived HTTP hang).
      return sendJson(res, 200, { ok: true, ...started });
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: String(err && err.message ? err.message : err),
      });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, port: PORT, running: job.running });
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
      `Port ${PORT} already in use. Close old Subscription Flow Button, then retry.`
    );
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  const page = `http://127.0.0.1:${PORT}`;
  console.log(`Subscription Flow Button ready: ${page}`);
  // Bat/shortcut opens Chrome; avoid extra tabs on every restart.
  if (process.env.SUB_FLOW_OPEN_BROWSER === '1' && process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', 'chrome', page], {
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    }).unref();
  }
});
