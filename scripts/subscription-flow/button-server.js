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
  cachePathForTarget,
  resolveAdminBase,
} = require('./fetch-packages-with-tracks');
const {
  fetchLiveTestTeachers,
  readTestTeachersCache,
} = require('./fetch-live-test-teachers');

const root = path.join(__dirname, '..', '..');
const envPath = path.join(root, '.env');
loadEnvFile(envPath);

// Never die on stray spawn EPERM / unhandled rejection (Windows + Cursor shells).
process.on('uncaughtException', (err) => {
  console.error('[button] uncaughtException (kept alive):', err && err.message ? err.message : err);
});
process.on('unhandledRejection', (err) => {
  console.error('[button] unhandledRejection (kept alive):', err && err.message ? err.message : err);
});

const PORT = Number(process.env.SUB_FLOW_BUTTON_PORT || 5056);
const publicDir = path.join(__dirname, 'public');
const jenkinsUrl = (process.env.JENKINS_URL || 'http://localhost:8080').replace(/\/$/, '');
const jenkinsJob =
  process.env.JENKINS_SUB_FLOW_JOB || 'ClassMonitor-Subscription-Flow-CI';

const CONFIG_KEYS = [
  'FLOW_TARGET',
  'FLOW_ADMIN_BASE_URL',
  'FLOW_DASHBOARD_URL',
  'FLOW_FORCE_TEST_TEACHER',
  'FLOW_PHONE',
  'FLOW_PACKAGE',
  'FLOW_PACKAGE_ID',
  'FLOW_SKIP_BUY',
  'FLOW_DO_BUY',
  'FLOW_DO_BATCH',
  'FLOW_DO_ASSIGN',
  'FLOW_PASTED_PHONE',
  'FLOW_AUTO_CHECK_BATCH_ASSIGN',
  'BUY_OFFLINE_USER_NAME',
  'BUY_OFFLINE_USER_EMAIL',
  'BUY_OFFLINE_LOCATION',
  'BUY_OFFLINE_REFERRED_BY',
  'BUY_OFFLINE_STUDENT_NAME',
  'BUY_OFFLINE_STUDENT_CLASS',
  'BUY_OFFLINE_PACKAGE_FILTER',
  'BUY_OFFLINE_AMOUNT',
  'BUY_OFFLINE_AGENT_VALUE',
  'BUY_OFFLINE_AGENT_NAME',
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
  'LIVE_ADMIN_EMAIL',
  'LIVE_ADMIN_PASSWORD',
  'LIVE_HTTP_USER',
  'LIVE_HTTP_PASSWORD',
  'LIVE_TEST_TEACHER_PATTERN',
  'FLOW_SUBSCRIPTIONS_URL',
  'ASSIGN_TEACHER_BATCHES_URL',
  'ASSIGN_TEACHER_AVAILABLE_URL',
  'SUB_FLOW_EMAIL_TO',
];

const DEFAULTS = {
  FLOW_TARGET: 'stage',
  FLOW_ADMIN_BASE_URL: 'https://stagelearn.classmonitor.com',
  FLOW_DASHBOARD_URL:
    'https://stagelearn.classmonitor.com/learn/admin/dashboard',
  FLOW_FORCE_TEST_TEACHER: '0',
  FLOW_PHONE: '8556007755',
  FLOW_PACKAGE: 'Public Speaking - 30 Sessions',
  FLOW_PACKAGE_ID: '',
  FLOW_SKIP_BUY: '0',
  // Payment/Buy OFF by default — only batch+assign for existing numbers.
  FLOW_DO_BUY: '0',
  FLOW_DO_BATCH: '1',
  FLOW_DO_ASSIGN: '1',
  FLOW_PASTED_PHONE: '0',
  FLOW_AUTO_CHECK_BATCH_ASSIGN: '1',
  BUY_OFFLINE_USER_NAME: 'Test automation',
  BUY_OFFLINE_USER_EMAIL: 'automation@classmonitor.com',
  BUY_OFFLINE_LOCATION: 'Indore',
  BUY_OFFLINE_REFERRED_BY: 'School',
  BUY_OFFLINE_STUDENT_NAME: 'Child automation',
  BUY_OFFLINE_STUDENT_CLASS: 'Class 1',
  // All = kits + live + addons (Live Classes tab pe kit nahi milte)
  // Always All — Live Classes tab pe kits / kuch packages miss ho jaate hain
  BUY_OFFLINE_PACKAGE_FILTER: 'All',
  BUY_OFFLINE_AMOUNT: '100',
  BUY_OFFLINE_AGENT_VALUE: '521',
  BUY_OFFLINE_AGENT_NAME: 'Shubham Tiwari',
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
  LIVE_ADMIN_EMAIL: '',
  LIVE_ADMIN_PASSWORD: '',
  LIVE_HTTP_USER: '',
  LIVE_HTTP_PASSWORD: '',
  LIVE_TEST_TEACHER_PATTERN: 'test',
  FLOW_SUBSCRIPTIONS_URL:
    'https://stagelearn.classmonitor.com/learn/admin/live_class/subscriptions',
  ASSIGN_TEACHER_BATCHES_URL:
    'https://stagelearn.classmonitor.com/learn/admin/live_class/batches',
  ASSIGN_TEACHER_AVAILABLE_URL:
    'https://stagelearn.classmonitor.com/learn/admin/live_class/availableTeacher',
  // Comma-separated list OK — button UI supports multiple report emails.
  SUB_FLOW_EMAIL_TO: 'shubham@classmonitor.com,tech@classmonitor.com',
};

function isProdTarget(target) {
  const t = String(target || '').toLowerCase();
  return t === 'prod' || t === 'live' || t === 'production';
}

function urlsForTarget(target) {
  const adminBase = resolveAdminBase({ target: isProdTarget(target) ? 'prod' : 'stage' });
  const prod = isProdTarget(target);
  return {
    FLOW_TARGET: prod ? 'prod' : 'stage',
    FLOW_ADMIN_BASE_URL: adminBase,
    FLOW_DASHBOARD_URL: `${adminBase}/learn/admin/dashboard`,
    FLOW_FORCE_TEST_TEACHER: prod ? '1' : '0',
    STAGELEARN_ADMIN_LOGIN_URL: `${adminBase}/learn/admin/login`,
    FLOW_SUBSCRIPTIONS_URL: `${adminBase}/learn/admin/live_class/subscriptions`,
    ASSIGN_TEACHER_BATCHES_URL: `${adminBase}/learn/admin/live_class/batches`,
    ASSIGN_TEACHER_AVAILABLE_URL: `${adminBase}/learn/admin/live_class/availableTeacher`,
    // Live ACTIVE Test Teacher (scraped): #117
    ...(prod
      ? {
          ASSIGN_TEACHER_FALLBACK_ID: '117',
          ASSIGN_TEACHER_FALLBACK_NAME: 'Test Teacher',
        }
      : {}),
  };
}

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

function readPackagesCache(target = 'stage') {
  const cachePath = cachePathForTarget(target);
  const legacy = path.join(__dirname, 'packages-with-tracks.json');
  const tryPaths =
    resolveTargetSafe(target) === 'stage'
      ? [cachePath, legacy]
      : [cachePath];
  for (const p of tryPaths) {
    if (!fs.existsSync(p)) continue;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (_) {
      /* next */
    }
  }
  return null;
}

function resolveTargetSafe(target) {
  const t = String(target || '').toLowerCase();
  if (t === 'prod' || t === 'live' || t === 'production') return 'prod';
  return 'stage';
}

function envVal(key) {
  const v = process.env[key];
  if (v === undefined || v === null || String(v).trim() === '') {
    return DEFAULTS[key] != null ? DEFAULTS[key] : '';
  }
  return String(v);
}

/** Do not persist these into .env — derived from FLOW_TARGET so stage/.env stay clean. */
const DERIVED_URL_KEYS = new Set([
  'FLOW_ADMIN_BASE_URL',
  'FLOW_DASHBOARD_URL',
  'FLOW_FORCE_TEST_TEACHER',
  'STAGELEARN_ADMIN_LOGIN_URL',
  'FLOW_SUBSCRIPTIONS_URL',
  'ASSIGN_TEACHER_BATCHES_URL',
  'ASSIGN_TEACHER_AVAILABLE_URL',
]);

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
  // Prefer SUB_FLOW list; if empty fall back to EMAIL_TO. Never invent clears — UI keeps until ×.
  if (!String(cfg.SUB_FLOW_EMAIL_TO || '').trim()) {
    cfg.SUB_FLOW_EMAIL_TO = envVal('EMAIL_TO') || DEFAULTS.SUB_FLOW_EMAIL_TO;
  }
  // Always overlay URLs from active tab target.
  Object.assign(cfg, urlsForTarget(cfg.FLOW_TARGET || 'stage'));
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

const SECRET_ENV_KEYS = new Set([
  'STAGELEARN_ADMIN_PASSWORD',
  'LIVE_ADMIN_PASSWORD',
  'LIVE_HTTP_PASSWORD',
]);

function upsertEnvKeys(updates) {
  let text = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  if (text && !text.endsWith('\n')) text += '\n';

  for (const [key, value] of Object.entries(updates)) {
    // Keep stage URL keys in .env stable; target switch is FLOW_TARGET only.
    if (DERIVED_URL_KEYS.has(key)) {
      process.env[key] = value;
      continue;
    }
    // Never blank secrets from empty password inputs (browser often clears them).
    if (SECRET_ENV_KEYS.has(key) && !String(value || '').trim()) {
      continue;
    }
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
  const cleaned = sanitizeOverrides(overrides);
  // Empty password fields must not wipe .env / process.env secrets for this run.
  for (const key of SECRET_ENV_KEYS) {
    if (Object.prototype.hasOwnProperty.call(cleaned, key) && !String(cleaned[key] || '').trim()) {
      delete cleaned[key];
    }
  }
  const merged = { ...base, ...cleaned };
  delete merged.freshPhone;

  const phone = String(merged.FLOW_PHONE || '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{8,11}$/.test(phone)) {
    throw new Error(
      'Phone invalid/empty. Form mein 9–12 digit number daalo (ya Generate dabao), phir Run.'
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

  const target = isProdTarget(merged.FLOW_TARGET) ? 'prod' : 'stage';
  const urlBits = urlsForTarget(target);
  // Prod always forces test teacher only (no random free teacher).
  const forceTest =
    target === 'prod' || merged.FLOW_FORCE_TEST_TEACHER === '1' ? '1' : '0';

  // Kits are hidden on "Live Classes" tab — force All whenever name looks like a kit.
  let packageFilter = String(merged.BUY_OFFLINE_PACKAGE_FILTER || 'All').trim() || 'All';
  if (/kit|skill\s*booster|learning\s*starter|annual/i.test(packageName) && !/^all$/i.test(packageFilter)) {
    packageFilter = 'All';
  }

  const flowEnv = {
    ...merged,
    ...urlBits,
    FLOW_TARGET: target,
    FLOW_FORCE_TEST_TEACHER: forceTest,
    FLOW_PHONE: phone,
    BUY_OFFLINE_PHONE: phone,
    FLOW_PACKAGE: packageName,
    BUY_OFFLINE_PACKAGE: packageName,
    FLOW_PACKAGE_ID: packageId,
    BUY_OFFLINE_PACKAGE_ID: packageId,
    ASSIGN_TEACHER_PACKAGE_ID: packageId || merged.ASSIGN_TEACHER_PACKAGE_ID || '',
    BUY_OFFLINE_PACKAGE_FILTER: packageFilter,
    FLOW_TRACK_ID: trackId,
    FLOW_DO_BUY: doBuy,
    FLOW_DO_BATCH: doBatch,
    FLOW_DO_ASSIGN: doAssign,
    FLOW_SKIP_BUY: skipBuy,
    FLOW_PASTED_PHONE: merged.FLOW_PASTED_PHONE === '1' ? '1' : '0',
    FLOW_AUTO_CHECK_BATCH_ASSIGN:
      merged.FLOW_AUTO_CHECK_BATCH_ASSIGN === '0' ? '0' : '1',
    FLOW_PHONE_FALLBACK: '0',
  };

  return {
    phone,
    flowEnv,
    packageName,
    packageId,
    skipBuy,
    doBuy,
    doBatch,
    doAssign,
    target,
  };
}

function childEnv(envExtra = {}) {
  return {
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

    const child = spawn(command, args, {
      cwd: root,
      env: childEnv(envExtra),
      shell: !!useShell,
      windowsHide: true,
      // Avoid inheriting Cursor/agent handle locks that trigger Windows EPERM.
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
  // Prefer direct node.exe (no npm.cmd) — Windows often returns EPERM on .cmd spawn.
  let result = await runSpawnOnce(command, args, envExtra, false);
  if (
    result.spawnError &&
    /eperm|einval|enoent/i.test(result.stderr || '') &&
    process.platform === 'win32'
  ) {
    // Fallback: cmd.exe /c "node.exe" args… (still not npm.cmd)
    const quoted = [command, ...args].map((a) => `"${String(a).replace(/"/g, '\\"')}"`).join(' ');
    result = await runSpawnOnce('cmd.exe', ['/d', '/s', '/c', quoted], envExtra, false);
  }
  return result;
}

function nodeBin() {
  // Absolute node.exe path — relative "node" can EPERM under some Windows shells.
  return process.execPath || 'node';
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

function pickFromLog(logsOrText, re) {
  const text = Array.isArray(logsOrText)
    ? logsOrText.join('\n')
    : String(logsOrText || '');
  const m = text.match(re);
  return m ? String(m[1] || '').trim() : '';
}

function writeSummary(counts, phone = '', extra = {}) {
  const reportsDir = path.join(root, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const summaryPath = path.join(
    reportsDir,
    'subscription-flow-execution-summary.txt'
  );
  const status = counts.failed ? 'FAILURE' : 'SUCCESS';
  const target = extra.target || process.env.FLOW_TARGET || 'stage';
  const packageName = extra.packageName || process.env.FLOW_PACKAGE || '-';
  const packageId = extra.packageId || process.env.FLOW_PACKAGE_ID || '-';
  const teacher =
    extra.teacher ||
    process.env.ASSIGN_TEACHER_FALLBACK_NAME ||
    process.env.ASSIGN_TEACHER_FALLBACK_ID ||
    '-';
  const batchId = extra.batchId || '-';
  const steps = extra.steps || '-';
  const meaning =
    status === 'SUCCESS'
      ? 'All selected steps completed successfully.'
      : 'One or more steps failed. Review the details below and the attached report.';

  const text = [
    'ClassMonitor Subscription Flow',
    'What: Automated Buy Offline → Create Batch → Assign Teacher workflow',
    `Meaning: ${meaning}`,
    `Status: ${status}`,
    `Environment: ${target === 'prod' ? 'Production (classmonitor.com)' : 'Stage (stagelearn)'}`,
    `Phone: ${phone || '-'}`,
    `Package: ${packageName}`,
    `PackageId: ${packageId}`,
    `BatchId: ${batchId}`,
    `Teacher: ${teacher}`,
    `Steps: ${steps}`,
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

  const { phone, flowEnv, packageName, packageId, doBuy, doBatch, doAssign, target } =
    buildFlowEnv(form);

  log(`Target: ${target} · ${flowEnv.FLOW_ADMIN_BASE_URL}`);
  log(`Dashboard: ${flowEnv.FLOW_DASHBOARD_URL}`);
  log(
    `Teacher mode: ${
      flowEnv.FLOW_FORCE_TEST_TEACHER === '1'
        ? `TEST ONLY (${flowEnv.ASSIGN_TEACHER_FALLBACK_NAME || flowEnv.ASSIGN_TEACHER_FALLBACK_ID}) — slot create if missing`
        : 'any free teacher (fallback if empty)'
    }`
  );
  log(`EXACT phone: ${phone}`);
  log(`EXACT package: ${packageName} (id ${packageId || '-'})`);
  log(`EXACT track: ${flowEnv.FLOW_TRACK_ID || '-'}`);
  log(
    `Ticks → Subscription:${doBuy === '1' ? 'ON' : 'off'} | Batch:${doBatch === '1' ? 'ON' : 'off'} | Assign:${doAssign === '1' ? 'ON' : 'off'}` +
      ` | pasted=${flowEnv.FLOW_PASTED_PHONE === '1' ? 'yes' : 'no'} autoCheck=${flowEnv.FLOW_AUTO_CHECK_BATCH_ASSIGN !== '0' ? 'ON' : 'off'}`
  );
  log('1/3 Headed subscription flow…');

  const test = await runCommand(
    nodeBin(),
    [
      path.join(root, 'node_modules', '@playwright', 'test', 'cli.js'),
      'test',
      'tests/stagelearn/subscription-flow.spec.js',
      '--project=chromium',
      '--headed',
    ],
    flowEnv
  );
  tailLines(test.stdout, 15).forEach((line) => log(line));
  const outAll = `${test.stdout || ''}\n${test.stderr || ''}`;
  const batchId =
    pickFromLog(outAll, /Batch done:.*?batchId=(\d+)/i) ||
    pickFromLog(outAll, /batch already (\d+)/i) ||
    pickFromLog(outAll, /Assigned:\s*(\d+)/i) ||
    '-';
  const teacherFromLog =
    pickFromLog(outAll, /Using Test teacher #\d+\s+([^\n@]+)/i) ||
    pickFromLog(outAll, /Teacher \d+\s+([^\n@]+?)(?:\s+@|\s*$)/i) ||
    flowEnv.ASSIGN_TEACHER_FALLBACK_NAME ||
    flowEnv.ASSIGN_TEACHER_FALLBACK_ID ||
    '-';
  const stepsLabel = [
    doBuy === '1' ? 'Subscription/Buy' : null,
    doBatch === '1' ? 'Create Batch' : null,
    doAssign === '1' ? 'Assign Teacher' : null,
  ]
    .filter(Boolean)
    .join(' → ');
  const summaryExtra = {
    target,
    packageName,
    packageId,
    batchId,
    teacher: String(teacherFromLog).replace(/\s+/g, ' ').trim(),
    steps: stepsLabel || '-',
  };

  if (test.code !== 0) {
    tailLines(test.stderr, 8).forEach((line) => log(line));
  } else {
    log('Headed flow: OK');
  }

  const counts = parseCountsFromJunit();
  writeSummary(counts, phone, summaryExtra);
  log(
    `Status: ${counts.failed || test.code !== 0 ? 'FAIL' : 'PASS'} ${counts.passed}/${counts.total} · phone ${phone}`
  );

  const mailTo = String(flowEnv.SUB_FLOW_EMAIL_TO || '').trim() || '(none)';
  log(`2/3 Sending detail email → ${mailTo}`);
  const mail = await runCommand(
    nodeBin(),
    [path.join(root, 'scripts', 'subscription-flow', 'send-report-email.js')],
    {
      ...flowEnv,
      SUB_FLOW_STATUS:
        counts.failed || test.code !== 0 ? 'FAILURE' : 'SUCCESS',
      SUB_FLOW_EMAIL_VIA: 'Local Button',
    }
  );
  const emailSent = mail.code === 0;
  log(emailSent ? `Email: sent → ${mailTo}` : 'Email: failed');
  if (!emailSent) {
    tailLines(mail.stderr || mail.stdout, 6).forEach((line) => log(line));
  }

  let jenkinsStarted = false;
  if (test.code !== 0 || counts.failed) {
    return {
      ok: false,
      error: `Subscription flow failed for ${phone} (${counts.passed}/${counts.total})`,
      phone,
      target,
      ...counts,
      emailSent,
      jenkinsStarted: false,
      logs,
    };
  }

  if (target === 'prod') {
    log('3/3 Jenkins skipped (Production / live run — CI stays on stage)');
  } else {
    log('3/3 Triggering Jenkins…');
    const jenkinsLogs = [];
    jenkinsStarted = await triggerJenkins(jenkinsLogs, flowEnv);
    jenkinsLogs.forEach((line) => log(line));
  }

  return {
    ok: test.code === 0 && counts.failed === 0 && counts.total > 0,
    phone,
    target,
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
    const target = resolveTargetSafe(url.searchParams.get('target') || process.env.FLOW_TARGET);
    const cached = readPackagesCache(target);
    if (cached) return sendJson(res, 200, { ok: true, ...cached });
    return sendJson(res, 200, {
      ok: true,
      target,
      packagesWithTracksCount: 0,
      withTracks: [],
      packages: [],
      note: 'Cache empty — click Refresh packages',
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/packages/refresh') {
    try {
      const body = await readBody(req);
      const target = resolveTargetSafe(
        body.target || url.searchParams.get('target') || process.env.FLOW_TARGET
      );
      // Persist HTTP basic auth from form before scrape (prod needs it).
      const authBits = sanitizeOverrides(body);
      if (Object.keys(authBits).length) upsertEnvKeys(authBits);
      const data = await fetchPackagesWithTracks({ target });
      return sendJson(res, 200, { ok: true, ...data });
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: String(err && err.message ? err.message : err),
      });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/test-teachers') {
    const target = resolveTargetSafe(
      url.searchParams.get('target') || process.env.FLOW_TARGET
    );
    const cached = readTestTeachersCache(target);
    if (cached) return sendJson(res, 200, { ok: true, ...cached });
    return sendJson(res, 200, {
      ok: true,
      target,
      activeTestTeachers: [],
      note: 'Cache empty — click Refresh Test teachers',
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/test-teachers/refresh') {
    try {
      const body = await readBody(req);
      const target = resolveTargetSafe(
        body.target || url.searchParams.get('target') || process.env.FLOW_TARGET
      );
      const authBits = sanitizeOverrides(body);
      if (Object.keys(authBits).length) upsertEnvKeys(authBits);
      const data = await fetchLiveTestTeachers({ target });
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
  // Optional browser open — never let spawn EPERM kill the server (Cursor/Win lock).
  if (process.env.SUB_FLOW_OPEN_BROWSER === '1' && process.platform === 'win32') {
    try {
      const opener = spawn(
        process.env.ComSpec || 'cmd.exe',
        ['/d', '/s', '/c', `start "" "${page}"`],
        {
          windowsHide: true,
          detached: true,
          stdio: 'ignore',
        }
      );
      opener.on('error', (err) => {
        console.warn(`Browser open skipped: ${err && err.message ? err.message : err}`);
      });
      opener.unref();
    } catch (err) {
      console.warn(`Browser open skipped: ${err && err.message ? err.message : err}`);
    }
  }
});
