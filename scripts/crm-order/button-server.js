/**
 * One-button panel: DEVCRM Sale → Stagelearn Create Order (full flow).
 *
 * Start: npm run crm-order:button
 * Open:  http://127.0.0.1:5057
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { loadEnvFile } = require('../../utils/helpers');
const {
  fetchCrmPackages,
  readPackagesCache,
} = require('./fetch-crm-packages');

const root = path.join(__dirname, '..', '..');
const envPath = path.join(root, '.env');
loadEnvFile(envPath);

process.on('uncaughtException', (err) => {
  console.error('[crm-order-button] uncaughtException:', err && err.message ? err.message : err);
});
process.on('unhandledRejection', (err) => {
  console.error('[crm-order-button] unhandledRejection:', err && err.message ? err.message : err);
});

const PORT = Number(process.env.CRM_ORDER_BUTTON_PORT || 5057);
const publicDir = path.join(__dirname, 'public');
const historyPath = path.join(root, 'reports', 'crm-order-runs.json');
const PAGES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/test-plan': 'test-plan.html',
  '/execution': 'execution.html',
  '/evidence': 'evidence.html',
  '/coverage': 'coverage.html',
};
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
};
const jenkinsUrl = (process.env.JENKINS_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const jenkinsJob =
  process.env.JENKINS_CRM_ORDER_JOB || 'ClassMonitor-CRM-Order-CI';

const CONFIG_KEYS = [
  'DEVCRM_BASE_URL',
  'DEVCRM_LOGIN_PATH',
  'DEVCRM_LEADS_PATH',
  'DEVCRM_LOGIN_EMAIL',
  'DEVCRM_LOGIN_PASSWORD',
  'DEVCRM_BROWSER_CHANNEL',
  'DEVCRM_LEAD_PHONE',
  'DEVCRM_LEAD_SEARCH',
  'DEVCRM_LEAD_SEARCH_TABS',
  'DEVCRM_ENTRY_MODE',
  'DEVCRM_CALL_STATUS',
  'DEVCRM_CREATE_ORDER_BUTTON',
  'DEVCRM_PKG1_VALUE',
  'DEVCRM_PKG1_QTY',
  'DEVCRM_PKG1_PRICE',
  'DEVCRM_PKG2_VALUE',
  'DEVCRM_PKG2_TRACK_VALUE',
  'DEVCRM_PKG2_QTY',
  'DEVCRM_PKG2_PRICE',
  'DEVCRM_CHILD_NAME',
  'DEVCRM_CHILD_AGE',
  'DEVCRM_PARENT_NAME',
  'DEVCRM_SHIP_NAME',
  'DEVCRM_SHIP_EMAIL',
  'DEVCRM_SHIP_STREET',
  'DEVCRM_SHIP_LOCALITY',
  'DEVCRM_SHIP_COUNTRY_FIRST',
  'DEVCRM_SHIP_COUNTRY',
  'DEVCRM_SHIP_STATE',
  'DEVCRM_SHIP_CITY',
  'DEVCRM_SHIP_PINCODE',
  'STAGELEARN_ADMIN_LOGIN_URL',
  'STAGELEARN_ADMIN_EMAIL',
  'STAGELEARN_ADMIN_PASSWORD',
  'STAGELEARN_ORDER_PHONE',
  'STAGELEARN_PACKAGES_BUTTON',
  'STAGELEARN_CREATE_ORDER_TEXT',
  'STAGELEARN_CONFIRM_BUTTON',
  'STAGELEARN_SYNC_TIMEOUT_MS',
  'STAGELEARN_POLL_MS',
  'CRM_ORDER_EMAIL_TO',
  'EMAIL_TO',
];

const DEFAULTS = {
  DEVCRM_BASE_URL: 'https://devcrm.classmonitor.com',
  DEVCRM_LOGIN_PATH: '/login',
  DEVCRM_LEADS_PATH: '/admin/lead',
  DEVCRM_LOGIN_EMAIL: '',
  DEVCRM_LOGIN_PASSWORD: '',
  DEVCRM_BROWSER_CHANNEL: 'chrome',
  DEVCRM_LEAD_PHONE: '',
  DEVCRM_LEAD_SEARCH: '',
  DEVCRM_LEAD_SEARCH_TABS:
    '/admin/lead?show=20,/admin/lead/leadbank?show=20,/admin/lead/assigned?show=20,/admin/lead/followup?show=20,/admin/lead/leadVisits?visit=true&show=20,/admin/lead/callhistory,/admin/lead/distribution?assigntype=fresh,/admin/lead/distribution?assigntype=repeat',
  DEVCRM_ENTRY_MODE: 'call_lead',
  DEVCRM_CALL_STATUS: 'Sale',
  DEVCRM_CREATE_ORDER_BUTTON: 'Create Order',
  DEVCRM_PKG1_VALUE: '',
  DEVCRM_PKG1_QTY: '2',
  DEVCRM_PKG1_PRICE: '2000',
  DEVCRM_PKG2_VALUE: '106',
  DEVCRM_PKG2_TRACK_VALUE: '114',
  DEVCRM_PKG2_QTY: '22',
  DEVCRM_PKG2_PRICE: '2000',
  DEVCRM_CHILD_NAME: 'tyest',
  DEVCRM_CHILD_AGE: '2',
  DEVCRM_PARENT_NAME: 'Test Parent',
  DEVCRM_SHIP_NAME: 'shubha',
  DEVCRM_SHIP_EMAIL: 'shubham@yopmail.com',
  DEVCRM_SHIP_STREET: 'indore',
  DEVCRM_SHIP_LOCALITY: 'indore',
  DEVCRM_SHIP_COUNTRY_FIRST: '11',
  DEVCRM_SHIP_COUNTRY: '101',
  DEVCRM_SHIP_STATE: '4039',
  DEVCRM_SHIP_CITY: '133430',
  DEVCRM_SHIP_PINCODE: '482001',
  STAGELEARN_ADMIN_LOGIN_URL:
    'https://stagelearn.classmonitor.com/learn/admin/login',
  STAGELEARN_ADMIN_EMAIL: '',
  STAGELEARN_ADMIN_PASSWORD: '',
  STAGELEARN_ORDER_PHONE: '',
  STAGELEARN_PACKAGES_BUTTON: 'packages',
  STAGELEARN_CREATE_ORDER_TEXT: 'Create Order',
  STAGELEARN_CONFIRM_BUTTON: 'Yes, Confirmed!',
  STAGELEARN_SYNC_TIMEOUT_MS: '180000',
  STAGELEARN_POLL_MS: '5000',
  CRM_ORDER_EMAIL_TO: 'shubham@classmonitor.com',
  EMAIL_TO: 'shubham@classmonitor.com',
};

const STUCK_MS = 45 * 60 * 1000;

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
    logs: job.logs.slice(-100),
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

function readHistory() {
  try { return JSON.parse(fs.readFileSync(historyPath, 'utf8')); } catch { return []; }
}

function recordRun() {
  const result = job.result || {};
  const runs = readHistory();
  runs.unshift({
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    phone: job.phone || result.phone || '',
    ok: job.phase === 'ok',
    passed: result.passed || 0,
    failed: result.failed || 0,
    total: result.total || 0,
    emailSent: !!result.emailSent,
    mailOnly: !!result.mailOnly,
    error: job.error || null,
  });
  fs.mkdirSync(path.dirname(historyPath), { recursive: true });
  fs.writeFileSync(historyPath, JSON.stringify(runs.slice(0, 50), null, 1));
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
  for (const key of CONFIG_KEYS) {
    cfg[key] = envVal(key);
  }
  if (!cfg.STAGELEARN_ORDER_PHONE && cfg.DEVCRM_LEAD_PHONE) {
    cfg.STAGELEARN_ORDER_PHONE = cfg.DEVCRM_LEAD_PHONE;
  }
  if (!cfg.CRM_ORDER_EMAIL_TO) {
    cfg.CRM_ORDER_EMAIL_TO = cfg.EMAIL_TO || DEFAULTS.CRM_ORDER_EMAIL_TO;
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

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  // Keep country code if present (91…), else last 10.
  if (digits.length >= 12 && digits.startsWith('91')) return digits.slice(0, 12);
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function buildFlowEnv(overrides = {}) {
  const base = getConfig();
  const merged = { ...base, ...sanitizeOverrides(overrides) };
  const phone = normalizePhone(merged.DEVCRM_LEAD_PHONE);
  if (!phone || phone.replace(/\D/g, '').length < 10) {
    throw new Error('Phone empty/invalid. My Leads wala number daalo, phir Run Full Flow.');
  }

  merged.DEVCRM_LEAD_PHONE = phone;
  merged.STAGELEARN_ORDER_PHONE = normalizePhone(merged.STAGELEARN_ORDER_PHONE) || phone;
  if (!merged.CRM_ORDER_EMAIL_TO) {
    merged.CRM_ORDER_EMAIL_TO = merged.EMAIL_TO || DEFAULTS.CRM_ORDER_EMAIL_TO;
  }

  return { phone, flowEnv: merged };
}

function childEnv(envExtra = {}) {
  return {
    ...process.env,
    ...envExtra,
    CI: 'false',
    PLAYWRIGHT_CHANNEL: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    PLAYWRIGHT_BROWSERS_PATH:
      process.env.PLAYWRIGHT_BROWSERS_PATH ||
      path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    PLAYWRIGHT_HTML_REPORT: 'playwright-report-crm-order',
    PLAYWRIGHT_JSON_OUTPUT: 'playwright-report-crm-order\\results.json',
    PLAYWRIGHT_JUNIT_OUTPUT: 'playwright-report-crm-order\\junit.xml',
    PLAYWRIGHT_OUTPUT_DIR: 'test-results-crm-order',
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
  const junitPath = path.join(root, 'playwright-report-crm-order', 'junit.xml');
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
  const summaryPath = path.join(reportsDir, 'crm-order-execution-summary.txt');
  const text = [
    'ClassMonitor CRM → Stagelearn Order',
    `Status: ${counts.failed ? 'FAILURE' : 'SUCCESS'}`,
    `Phone: ${phone || '-'}`,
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

function tailLines(text, n = 14) {
  return text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-n);
}

async function triggerJenkins(logs, flowEnv = {}) {
  const user = (process.env.JENKINS_USER || '').trim();
  const token = (
    process.env.JENKINS_TOKEN ||
    process.env.JENKINS_API_TOKEN ||
    ''
  ).trim();
  const emailTo = (
    flowEnv.CRM_ORDER_EMAIL_TO ||
    process.env.CRM_ORDER_EMAIL_TO ||
    process.env.EMAIL_TO ||
    'shubham@classmonitor.com'
  ).trim();

  const params = new URLSearchParams({
    CRM_ORDER_EMAIL_TO: emailTo,
    CRM_ORDER_GIT_BRANCH:
      process.env.CRM_ORDER_GIT_BRANCH || 'feature/crm-sale-to-stagelearn-order',
  });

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

async function runCrmOrderFlow(form = {}, onLog = () => {}) {
  const logs = [];
  const log = (line) => {
    logs.push(line);
    onLog(line);
  };

  const cleaned = sanitizeOverrides(form);
  if (Object.keys(cleaned).length) {
    // Keep phones in sync when user edits lead phone only.
    if (cleaned.DEVCRM_LEAD_PHONE && !cleaned.STAGELEARN_ORDER_PHONE) {
      cleaned.STAGELEARN_ORDER_PHONE = normalizePhone(cleaned.DEVCRM_LEAD_PHONE);
    }
    upsertEnvKeys(cleaned);
    log('Saved form edits to .env');
  }

  const { phone, flowEnv } = buildFlowEnv(form);
  upsertEnvKeys({
    DEVCRM_LEAD_PHONE: flowEnv.DEVCRM_LEAD_PHONE,
    STAGELEARN_ORDER_PHONE: flowEnv.STAGELEARN_ORDER_PHONE,
  });

  log(`Phone: ${phone}`);
  log('1/3 Headed CRM sale → Stagelearn Create Order…');

  const test = await runCommand(
    nodeBin(),
    [
      path.join(root, 'node_modules', '@playwright', 'test', 'cli.js'),
      'test',
      'tests/crm-order',
      '--project=chromium',
      '--headed',
    ],
    flowEnv
  );
  tailLines(test.stdout, 18).forEach((line) => log(line));
  if (test.code !== 0) {
    tailLines(test.stderr, 10).forEach((line) => log(line));
    const counts = parseCountsFromJunit();
    writeSummary(counts, phone);
    return {
      ok: false,
      error: `CRM→Stagelearn flow failed for ${phone} (${counts.passed}/${counts.total})`,
      phone,
      ...counts,
      emailSent: false,
      sheetBuilt: false,
      jenkinsStarted: false,
      logs,
    };
  }
  log('Headed flow: OK');

  const counts = parseCountsFromJunit();
  writeSummary(counts, phone);
  log(`Status: Passed ${counts.passed}/${counts.total}`);

  log('2/3 Excel sheet + email…');
  const mail = await runCommand(
    nodeBin(),
    [path.join(root, 'scripts', 'crm-order', 'send-report-email.js')],
    {
      ...flowEnv,
      CRM_ORDER_STATUS: counts.failed ? 'FAILURE' : 'SUCCESS',
      CRM_ORDER_EMAIL_VIA: 'Local Button',
    }
  );
  const emailSent = mail.code === 0;
  log(emailSent ? 'Email: sent (+ Excel sheet)' : 'Email: failed');
  if (!emailSent) {
    tailLines(mail.stderr || mail.stdout, 8).forEach((line) => log(line));
  }

  let jenkinsStarted = false;
  if (String(form.triggerJenkins || process.env.CRM_ORDER_BUTTON_JENKINS || '0') === '1') {
    log('3/3 Triggering Jenkins…');
    const jenkinsLogs = [];
    jenkinsStarted = await triggerJenkins(jenkinsLogs, flowEnv);
    jenkinsLogs.forEach((line) => log(line));
  } else {
    log('3/3 Jenkins skipped (local button only — tick “Also start Jenkins” if needed)');
  }

  return {
    ok: test.code === 0 && counts.failed === 0 && counts.total > 0,
    phone,
    ...counts,
    emailSent,
    sheetBuilt: true,
    jenkinsStarted,
    logs,
  };
}

async function runMailOnly(form = {}, onLog = () => {}) {
  const logs = [];
  const log = (line) => {
    logs.push(line);
    onLog(line);
  };

  const cleaned = sanitizeOverrides(form);
  if (Object.keys(cleaned).length) {
    if (cleaned.DEVCRM_LEAD_PHONE && !cleaned.STAGELEARN_ORDER_PHONE) {
      cleaned.STAGELEARN_ORDER_PHONE = normalizePhone(cleaned.DEVCRM_LEAD_PHONE);
    }
    upsertEnvKeys(cleaned);
    log('Saved form edits to .env');
  }

  const cfg = getConfig();
  const phone = normalizePhone(cfg.DEVCRM_LEAD_PHONE) || '-';
  const emailTo = cfg.CRM_ORDER_EMAIL_TO || cfg.EMAIL_TO || DEFAULTS.CRM_ORDER_EMAIL_TO;
  log(`Mail only · phone ${phone} · to ${emailTo}`);
  log('Building Excel sheet + sending email (no browser flow)…');

  const mail = await runCommand(
    nodeBin(),
    [path.join(root, 'scripts', 'crm-order', 'send-report-email.js')],
    {
      ...cfg,
      CRM_ORDER_EMAIL_VIA: 'Local Button (mail only)',
    }
  );
  const emailSent = mail.code === 0;
  tailLines(mail.stdout || '', 12).forEach((line) => log(line));
  if (!emailSent) {
    tailLines(mail.stderr || mail.stdout, 10).forEach((line) => log(line));
  }

  const counts = parseCountsFromJunit();
  return {
    ok: emailSent,
    phone,
    error: emailSent ? null : 'Email send failed — pehle Run Full Flow se report banao / SMTP check karo',
    ...counts,
    emailSent,
    sheetBuilt: emailSent,
    jenkinsStarted: false,
    mailOnly: true,
    logs,
  };
}

function startJob(form, mode = 'flow') {
  if (job.running) {
    return { started: false, alreadyRunning: true, ...jobStatus() };
  }

  const mailOnly = mode === 'mail';
  job.running = true;
  job.phase = 'running';
  job.startedAt = new Date().toISOString();
  job.finishedAt = null;
  job.phone = '';
  job.result = null;
  job.error = null;
  job.logs = [];
  pushLog(
    (mailOnly ? 'Mail-only job' : 'Full-flow job') +
      ' queued at ' +
      new Date().toLocaleString()
  );

  setImmediate(async () => {
    try {
      const result = mailOnly
        ? await runMailOnly(form, pushLog)
        : await runCrmOrderFlow(form, pushLog);
      job.phone = result.phone || '';
      job.result = result;
      job.error = result.ok ? null : result.error || 'Failed';
      job.phase = result.ok ? 'ok' : 'bad';
      if (mailOnly) {
        pushLog(result.ok ? 'DONE: MAIL SENT' : `DONE: MAIL FAIL — ${job.error}`);
      } else {
        pushLog(result.ok ? 'DONE: PASS — full flow OK' : `DONE: FAIL — ${job.error}`);
      }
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
        sheetBuilt: false,
        jenkinsStarted: false,
        mailOnly,
        logs: job.logs.slice(),
      };
      pushLog('ERROR: ' + message);
    } finally {
      job.running = false;
      job.finishedAt = new Date().toISOString();
      try { recordRun(); } catch (err) { console.error('history', err && err.message); }
    }
  });

  return { started: true, alreadyRunning: false, ...jobStatus() };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (req.method === 'GET' && PAGES[url.pathname]) {
    return serveFile(res, path.join(publicDir, PAGES[url.pathname]), TYPES['.html']);
  }

  if (req.method === 'GET' && /^\/[a-z0-9._-]+\.(css|js|png)$/i.test(url.pathname)) {
    const file = path.join(publicDir, path.basename(url.pathname));
    const type = TYPES[path.extname(file).toLowerCase()];
    if (type && fs.existsSync(file)) return serveFile(res, file, type);
  }

  if (req.method === 'GET' && url.pathname === '/api/history') {
    return sendJson(res, 200, { ok: true, runs: readHistory() });
  }

  if (req.method === 'GET' && url.pathname === '/api/config') {
    return sendJson(res, 200, getConfig());
  }

  if (req.method === 'GET' && url.pathname === '/api/packages') {
    const cached = readPackagesCache();
    if (cached) return sendJson(res, 200, { ok: true, ...cached });
    return sendJson(res, 200, {
      ok: true,
      packageCount: 0,
      packages: [],
      note: 'Cache empty — click Refresh packages (CRM se saari list aayegi)',
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/packages/refresh') {
    try {
      const body = await readBody(req);
      const authBits = sanitizeOverrides(body);
      if (Object.keys(authBits).length) upsertEnvKeys(authBits);
      const data = await fetchCrmPackages({
        baseUrl: body.DEVCRM_BASE_URL || process.env.DEVCRM_BASE_URL,
        email: body.DEVCRM_LOGIN_EMAIL || process.env.DEVCRM_LOGIN_EMAIL,
        password: body.DEVCRM_LOGIN_PASSWORD || process.env.DEVCRM_LOGIN_PASSWORD,
        channel: body.DEVCRM_BROWSER_CHANNEL || process.env.DEVCRM_BROWSER_CHANNEL,
      });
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
      if (updates.DEVCRM_LEAD_PHONE && !updates.STAGELEARN_ORDER_PHONE) {
        updates.STAGELEARN_ORDER_PHONE = normalizePhone(updates.DEVCRM_LEAD_PHONE);
      }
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
      const started = startJob(body, 'flow');
      return sendJson(res, 200, { ok: true, ...started });
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: String(err && err.message ? err.message : err),
      });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/mail') {
    try {
      const body = await readBody(req);
      const started = startJob(body, 'mail');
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
      `Port ${PORT} already in use. Close old CRM Order Button, then retry.`
    );
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  const page = `http://127.0.0.1:${PORT}`;
  console.log(`CRM Order Button ready: ${page}`);
  if (process.env.CRM_ORDER_OPEN_BROWSER === '1' && process.platform === 'win32') {
    try {
      const opener = spawn(
        process.env.ComSpec || 'cmd.exe',
        ['/d', '/s', '/c', `start "" "${page}"`],
        { windowsHide: true, detached: true, stdio: 'ignore' }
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
