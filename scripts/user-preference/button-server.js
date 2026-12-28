/**
 * Simple User Preference button panel.
 * Start: node scripts/user-preference/button-server.js
 * Open:  http://127.0.0.1:5059
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { loadEnvFile, uniqueIndianMobile } = require('../../utils/helpers');
const {
  sendDemoCompleteEmail,
  normalizeRecipients,
} = require('./send-demo-complete-email');
const {
  fetchPackagesWithTracks,
  cachePathForTarget,
} = require('../subscription-flow/fetch-packages-with-tracks');

const root = path.join(__dirname, '..', '..');
const envPath = path.join(root, '.env');
loadEnvFile(envPath);

process.on('uncaughtException', (err) => {
  console.error('[user-pref-button]', err && err.message ? err.message : err);
});
process.on('unhandledRejection', (err) => {
  console.error('[user-pref-button]', err && err.message ? err.message : err);
});

const PORT = Number(process.env.USER_PREF_BUTTON_PORT || 5059);
const publicDir = path.join(__dirname, 'public');

const DEFAULTS = {
  USER_PREF_TARGET: 'stage',
  USER_PREF_BASE_URL: 'https://stagelearn.classmonitor.com',
  USER_PREF_FORM_TYPE: 'both',
  USER_PREF_KIT_MODE: 'both',
  USER_PREF_PARENT_NAME: 'Test automation',
  USER_PREF_EMAIL: 'automation@classmonitor.com',
  USER_PREF_CHILD_NAME: 'Child automation',
  USER_PREF_CHILD_AGE: '6',
  USER_PREF_EXECUTIVE: 'Shubham Tiwari QA',
  USER_PREF_ONE_PACKAGE_ID: '63',
  USER_PREF_ONE_TRACK_ID: '50',
  USER_PREF_ONE_TRACK: 'Public Speaking - JavaScript',
  USER_PREF_ONE_WITHKIT_PACKAGE_ID: '82',
  USER_PREF_ONE_WITHKIT_TRACK_ID: '110',
  USER_PREF_ONE_WITHKIT_TRACK: 'All check',
  USER_PREF_GROUP_PACKAGE_ID: '52',
  USER_PREF_GROUP_WITHKIT_PACKAGE_ID: '38',
  USER_PREF_PAYMENT_TYPE: 'full',
  USER_PREF_PAID_AMOUNT: '1000',
  USER_PREF_REMAIN_AMOUNT: '0',
  USER_PREF_SHIP_COUNTRY: '101',
  USER_PREF_SHIP_STATE: '4039',
  USER_PREF_SHIP_CITY: '132166',
  USER_PREF_SHIP_PINCODE: '452001',
  PLAYWRIGHT_CHANNEL: 'chrome',
};

function resolveTarget(raw) {
  const t = String(raw || 'stage').toLowerCase().trim();
  if (t === 'prod' || t === 'live' || t === 'production') return 'prod';
  return 'stage';
}

function readPackagesCache(target) {
  const resolved = resolveTarget(target);
  // Older Stage refreshes used this legacy filename; keep their list visible.
  const paths = [cachePathForTarget(resolved)];
  if (resolved === 'stage') paths.push(path.join(__dirname, '..', 'subscription-flow', 'packages-with-tracks.json'));
  for (const cachePath of paths) {
    if (!fs.existsSync(cachePath)) continue;
    try {
      return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    } catch (_) {
      // Try the next compatible cache file.
    }
  }
  return null;
}

function cachedPackage(target, packageId) {
  const data = readPackagesCache(target);
  const list = (data && (data.allPackages || data.withTracks)) || [];
  return list.find((item) => String(item.packageId) === String(packageId)) || null;
}

function envForTarget(target) {
  const prod = resolveTarget(target) === 'prod';
  if (prod) {
    return {
      USER_PREF_TARGET: 'prod',
      USER_PREF_BASE_URL: 'https://classmonitor.com',
      USER_PREF_FORCE_TEST_TEACHER: '1',
      FLOW_FORCE_TEST_TEACHER: '1',
      USER_PREF_EXECUTIVE: process.env.USER_PREF_LIVE_EXECUTIVE || 'Shubham QA',
      TEACHER_BASE_URL: 'https://classmonitor.com/teacher',
      TEACHER_LOGIN_URL: 'https://classmonitor.com/teacher/login',
      TEACHER_PHONE:
        process.env.SESSION_FLOW_LIVE_TEACHER_PHONE ||
        process.env.LIVE_TEST_TEACHER_PHONE ||
        '8319779122',
      TEACHER_OTP: process.env.LIVE_TEACHER_OTP || '7089',
      DEMO_TEACHER_ID: process.env.USER_PREF_LIVE_TEACHER_ID || '117',
      DEMO_TIME_OFFSET_MINUTES: process.env.DEMO_TIME_OFFSET_MINUTES || '15',
    };
  }
  return {
    USER_PREF_TARGET: 'stage',
    USER_PREF_BASE_URL: 'https://stagelearn.classmonitor.com',
    USER_PREF_FORCE_TEST_TEACHER: '0',
    FLOW_FORCE_TEST_TEACHER: '0',
    TEACHER_BASE_URL: 'https://stagelearn.classmonitor.com/teacher',
    TEACHER_LOGIN_URL: 'https://stagelearn.classmonitor.com/teacher/login',
    TEACHER_PHONE: process.env.TEACHER_PHONE || '8817001132',
    TEACHER_OTP: process.env.TEACHER_OTP || '1111',
    DEMO_TEACHER_ID: process.env.DEMO_TEACHER_ID || '117',
    DEMO_TIME_OFFSET_MINUTES: process.env.DEMO_TIME_OFFSET_MINUTES || '0',
  };
}

const job = {
  running: false,
  phase: 'idle',
  startedAt: null,
  finishedAt: null,
  error: null,
  logs: [],
  result: null,
  mail: null,
};

function pushLog(line) {
  const text = String(line || '');
  if (!text) return;
  job.logs.push(text);
  if (job.logs.length > 300) job.logs = job.logs.slice(-250);
}

/** Windows desktop pe browser kholo. EPERM-safe: write .url + explorer.exe */
async function openDesktopUrl(rawUrl) {
  const { execFile } = require('child_process');
  const os = require('os');
  const u = String(rawUrl || '').trim();
  if (!/^https?:\/\/[^\s]+$/i.test(u)) {
    return { ok: false, error: 'Invalid URL' };
  }
  const safe = u.replace(/"/g, '');
  const errors = [];

  const launch = (file, args, label) => new Promise((resolve) => {
    try {
      execFile(file, args, { windowsHide: false }, (err) => {
        if (err) return resolve({ ok: false, error: `${label}:${err.message || err}` });
        resolve({ ok: true, url: safe, via: label });
      });
    } catch (err) {
      resolve({ ok: false, error: `${label}:${err && err.message ? err.message : err}` });
    }
  });

  // 1) Internet shortcut + Explorer. Await callback: previously this returned
  // success before Windows reported an EPERM/launch failure.
  const urlFile = path.join(os.tmpdir(), 'classmonitor-user-pref-open.url');
  try {
    fs.writeFileSync(urlFile, `[InternetShortcut]\r\nURL=${safe}\r\n`, 'utf8');
    const opened = await launch('explorer.exe', [urlFile], 'explorer-url');
    if (opened.ok) return opened;
    errors.push(opened.error);
  } catch (err) {
    errors.push('explorer-url:' + (err && err.message ? err.message : err));
  }

  // 2) Fallback via cmd's built-in start, including a specific Chrome path
  // when configured. cmd.exe must be used because `start` is not an .exe.
  const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const startArgs = fs.existsSync(chrome)
    ? ['start', '""', chrome, '--new-window', safe]
    : ['start', '""', safe];
  const fallback = await launch('cmd.exe', ['/d', '/s', '/c', ...startArgs], 'cmd-start');
  if (fallback.ok) return fallback;
  errors.push(fallback.error);

  return { ok: false, error: errors.join(' | ') || 'open failed' };
}

function firstStepUrl(target, stepsRaw) {
  const base =
    resolveTarget(target) === 'prod'
      ? 'https://classmonitor.com'
      : 'https://stagelearn.classmonitor.com';
  const list = String(stepsRaw || 'all')
    .toLowerCase()
    .split(/[,+\s|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const first = list[0] || 'preference';
  if (first === 'demo') return `${base}/demo`;
  if (first === 'assign') return `${base}/learn/admin/live_class/demos?status=pending`;
  if (first === 'complete') return `${base}/teacher/mydemos`;
  return `${base}/user-preference/one`;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function upsertEnvKeys(updates) {
  let text = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  if (text && !text.endsWith('\n')) text += '\n';
  for (const [key, value] of Object.entries(updates)) {
    const line = `${key}=${value}`;
    const re = new RegExp(`^${key}=.*$`, 'm');
    if (re.test(text)) text = text.replace(re, line);
    else text += `${line}\n`;
    process.env[key] = String(value);
  }
  fs.writeFileSync(envPath, text, 'utf8');
}

function flowEnv(extra = {}) {
  const env = { ...process.env, ...DEFAULTS, ...extra, CI: 'false' };
  env.PLAYWRIGHT_CHANNEL = env.PLAYWRIGHT_CHANNEL || 'chrome';
  env.PLAYWRIGHT_HTML_REPORT = 'playwright-report-user-preference';
  env.PLAYWRIGHT_JSON_OUTPUT = 'playwright-report-user-preference\\results.json';
  env.PLAYWRIGHT_JUNIT_OUTPUT = 'playwright-report-user-preference\\junit.xml';
  env.PLAYWRIGHT_OUTPUT_DIR = 'test-results-user-preference';
  return env;
}

function spawnPlaywright(command, args, env, useCmdFallback = false) {
  return new Promise((resolve) => {
    const spawnCommand = useCmdFallback ? 'cmd.exe' : command;
    const spawnArgs = useCmdFallback
      ? ['/d', '/s', '/c', [command, ...args].map((v) => `"${String(v).replace(/"/g, '\\"')}"`).join(' ')]
      : args;
    const child = spawn(spawnCommand, spawnArgs, {
      cwd: root,
      env,
      windowsHide: false,
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => {
      const t = c.toString();
      stdout += t;
      t.split(/\r?\n/).filter(Boolean).forEach(pushLog);
    });
    child.stderr.on('data', (c) => {
      const t = c.toString();
      stderr += t;
      t.split(/\r?\n/).filter(Boolean).forEach(pushLog);
    });
    child.on('error', (err) => resolve({
      code: 1, stdout, stderr: String(err.message || err), spawnError: true,
    }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

async function runPlaywright(envExtra) {
  const safe = path.join(root, 'scripts', 'playwright-safe.js');
  const cli = fs.existsSync(safe)
    ? safe
    : path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
  const args = fs.existsSync(safe)
    ? [safe, 'test', 'tests/stagelearn/user-preference.spec.js', '--project=chromium', '--headed']
    : [cli, 'test', 'tests/stagelearn/user-preference.spec.js', '--project=chromium', '--headed'];
  const env = {
    ...flowEnv(envExtra),
    // Force a visible Chrome window even when the button server is hidden.
    HEADED: '1',
    PLAYWRIGHT_HEADED: '1',
  };
  let result = await spawnPlaywright(process.execPath, args, env);
  if (result.spawnError && /eperm|einval|enoent/i.test(result.stderr || '')) {
    pushLog('Direct process launch blocked; retrying through Windows command shell…');
    result = await spawnPlaywright(process.execPath, args, env, true);
  }
  return result;
}

function parseJunit() {
  const junitPath = path.join(root, 'playwright-report-user-preference', 'junit.xml');
  if (!fs.existsSync(junitPath)) return { total: 0, passed: 0, failed: 0, skipped: 0 };
  const text = fs.readFileSync(junitPath, 'utf8');
  const total = Number((text.match(/\btests="(\d+)"/) || [])[1] || 0);
  const failures = Number((text.match(/\bfailures="(\d+)"/) || [])[1] || 0);
  const errors = Number((text.match(/\berrors="(\d+)"/) || [])[1] || 0);
  const skipped = Number((text.match(/\bskipped="(\d+)"/) || [])[1] || 0);
  const failed = failures + errors;
  return { total, failed, skipped, passed: Math.max(total - failed - skipped, 0) };
}

/** Short fail reason for mail (no full Playwright dump). */
function extractFailHint(text) {
  const raw = String(text || '');
  const patterns = [
    /Error:\s*([^\n\r]+)/i,
    /Pending demo not found[^\n\r]*/i,
    /Timeout[^\n\r]{0,120}/i,
    /expect\([^\n\r]{0,80}/i,
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m) return String(m[0]).replace(/\s+/g, ' ').trim().slice(0, 220);
  }
  return '';
}

function startJob(body = {}) {
  if (job.running) return { started: false, alreadyRunning: true };
  const target = resolveTarget(
    body.USER_PREF_TARGET || process.env.USER_PREF_TARGET || 'stage'
  );
  const targetEnv = envForTarget(target);
  let formType = String(body.USER_PREF_FORM_TYPE || process.env.USER_PREF_FORM_TYPE || 'both');
  const kitMode = String(body.USER_PREF_KIT_MODE || process.env.USER_PREF_KIT_MODE || 'both');
  const demoTime = String(body.USER_PREF_DEMO_TIME || '').trim();
  const packageId = String(body.USER_PREF_PACKAGE_ID || '').trim();
  let packageLabel = String(body.USER_PREF_PACKAGE_LABEL || '').trim();
  let packageTrackId = String(body.USER_PREF_PACKAGE_TRACK_ID || '').trim();
  let packageTrackLabel = String(body.USER_PREF_PACKAGE_TRACK_LABEL || '').trim();
  const chosenPackage = packageId ? cachedPackage(target, packageId) : null;
  if (packageId && chosenPackage) {
    packageLabel = chosenPackage.packageName;
    const firstTrack = (chosenPackage.tracks || [])[0] || {};
    packageTrackId = String(firstTrack.trackId || packageTrackId);
    packageTrackLabel = String(firstTrack.trackName || packageTrackLabel);
    if (chosenPackage.kind === 'group') formType = 'group';
    else if (chosenPackage.kind === '1-1') formType = 'one';
  }
  const steps = String(body.USER_PREF_STEPS || process.env.USER_PREF_STEPS || 'all')
    .toLowerCase()
    .trim();
  const stepList = steps.split(/[,+\s|]+/).map((s) => s.trim()).filter(Boolean);
  const needsNewPhone =
    !stepList.length ||
    stepList.includes('all') ||
    stepList.includes('full') ||
    stepList.includes('preference');

  const manualPhone = String(body.USER_PREF_PHONE || '')
    .replace(/\D/g, '')
    .slice(-10);
  const manualAlt = String(body.USER_PREF_ALT_PHONE || '')
    .replace(/\D/g, '')
    .slice(-10);
  const hasManualPhone = /^[6-9]\d{9}$/.test(manualPhone);

  // Manual phone (UI) → sab steps pe same. Warna preference pe random; baaki last-run.
  let phone = '';
  let altPhone = '';
  if (hasManualPhone) {
    phone = manualPhone;
    altPhone = /^[6-9]\d{9}$/.test(manualAlt) && manualAlt !== phone
      ? manualAlt
      : uniqueIndianMobile();
    if (altPhone === phone) altPhone = uniqueIndianMobile();
  } else if (needsNewPhone) {
    phone = uniqueIndianMobile();
    altPhone = uniqueIndianMobile();
    if (altPhone === phone) altPhone = uniqueIndianMobile();
  }

  const mailTo = normalizeRecipients(
    body.emailTo ||
      body.USER_PREF_EMAIL_TO ||
      process.env.USER_PREF_EMAIL_TO ||
      process.env.EMAIL_TO ||
      ''
  ).join(', ');
  const autoMail =
    body.autoMail === true ||
    body.autoMail === '1' ||
    body.autoMail === 1 ||
    String(body.autoMail || '').toLowerCase() === 'true';

  job.running = true;
  job.phase = 'running';
  job.startedAt = new Date().toISOString();
  job.finishedAt = null;
  job.error = null;
  job.result = null;
  job.logs = [];
  job.mail = { auto: autoMail, to: mailTo, sent: false, error: null };
  pushLog('Job queued');
  pushLog(
    'Target: ' +
      (target === 'prod' ? 'LIVE classmonitor.com (Test Teacher only)' : 'Stage stagelearn')
  );
  pushLog('Teacher phone: ' + targetEnv.TEACHER_PHONE);
  pushLog('Steps: ' + (steps || 'all'));
  pushLog('Form: ' + formType);
  pushLog('Kit: ' + kitMode);
  if (/^\d{2}:\d{2}$/.test(demoTime)) pushLog('Preferred demo time: ' + demoTime);
  if (packageId) pushLog(`Package: ${packageLabel || packageId} (${packageId})`);
  if (phone) {
    pushLog(
      (hasManualPhone ? 'Phone (entered): ' : 'Phone (random): ') + phone
    );
    pushLog('Alt phone: ' + altPhone);
  } else {
    pushLog('Phone: last-run state se');
  }
  if (autoMail && mailTo) {
    pushLog('Auto mail ON → ' + mailTo + ' (full flow report after finish)');
  } else if (autoMail && !mailTo) {
    pushLog('Auto mail ON but recipients empty — mail skip hogi');
  }

  // Click pe desktop Chrome kholo (visible proof + popup block bypass)
  const previewUrl = firstStepUrl(target, steps);

  setImmediate(async () => {
    try {
      // The control panel opens this URL in the user's click handler. Launching
      // Explorer from Node is blocked by some Windows security policies.
      pushLog('Live browser requested → ' + previewUrl);
      upsertEnvKeys({
        USER_PREF_FORM_TYPE: formType,
        USER_PREF_KIT_MODE: kitMode,
        USER_PREF_DEMO_TIME: demoTime,
        USER_PREF_TARGET: target,
        USER_PREF_BASE_URL: targetEnv.USER_PREF_BASE_URL,
      });
      pushLog('Running headed Playwright…');
      const envExtra = {
        ...targetEnv,
        USER_PREF_FORM_TYPE: formType,
        USER_PREF_KIT_MODE: kitMode,
        USER_PREF_DEMO_TIME: demoTime,
        USER_PREF_PACKAGE_ID: packageId,
        USER_PREF_PACKAGE_LABEL: packageLabel,
        USER_PREF_PACKAGE_TRACK_ID: packageTrackId,
        USER_PREF_PACKAGE_TRACK_LABEL: packageTrackLabel,
        USER_PREF_STEPS: steps || 'all',
      };
      if (phone) {
        envExtra.USER_PREF_PHONE = phone;
        envExtra.USER_PREF_ALT_PHONE = altPhone;
        // Manual number on later-only runs: keep last-run package, swap phone
        if (hasManualPhone && !needsNewPhone) {
          envExtra.USER_PREF_OVERRIDE_PHONE = '1';
        }
      }
      const result = await runPlaywright(envExtra);
      const counts = parseJunit();
      const ok = result.code === 0 && counts.failed === 0 && counts.total > 0;
      const failHint = ok
        ? null
        : extractFailHint(result.stdout + '\n' + result.stderr) ||
          `Failed (${counts.passed}/${counts.total})`;
      job.result = {
        ok,
        ...counts,
        target,
        formType,
        kitMode,
        steps,
        phone,
        altPhone,
        startedAt: job.startedAt,
        error: failHint,
      };
      job.phase = ok ? 'ok' : 'bad';
      job.error = failHint;
      pushLog(ok ? `DONE PASS ${counts.passed}/${counts.total}` : `DONE FAIL ${counts.passed}/${counts.total}`);
    } catch (err) {
      job.phase = 'bad';
      job.error = String(err && err.message ? err.message : err);
      job.result = {
        ok: false,
        total: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        target,
        formType,
        kitMode,
        steps,
        phone,
        altPhone,
        startedAt: job.startedAt,
        error: job.error,
      };
      pushLog('ERROR: ' + job.error);
    } finally {
      job.running = false;
      job.finishedAt = new Date().toISOString();
      if (job.result) job.result.finishedAt = job.finishedAt;

      // Har button trigger ke baad — pura flow report mail (agar autoMail + recipients)
      if (autoMail && mailTo) {
        try {
          pushLog('Sending full-flow mail → ' + mailTo);
          const sent = await sendDemoCompleteEmail({
            to: mailTo,
            target: (job.result && job.result.target) || target,
            steps: (job.result && job.result.steps) || steps,
            result: job.result || { ok: false },
            error: job.error,
          });
          job.mail = { auto: true, to: sent.to, sent: true, error: null };
          pushLog('Mail sent → ' + sent.to);
        } catch (err) {
          const msg = String(err && err.message ? err.message : err);
          job.mail = { auto: true, to: mailTo, sent: false, error: msg };
          pushLog('Mail ERROR: ' + msg);
        }
      }
    }
  });

  return { started: true, alreadyRunning: false };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    const file = path.join(publicDir, 'index.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(file));
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, port: PORT, service: 'user-preference-button' });
  }

  if (req.method === 'GET' && url.pathname === '/api/packages') {
    const target = resolveTarget(url.searchParams.get('target'));
    const cached = readPackagesCache(target);
    return sendJson(res, 200, cached
      ? { ok: true, ...cached }
      : { ok: true, target, allPackages: [], note: 'Package list not loaded yet. Click Refresh packages.' });
  }

  if (req.method === 'POST' && url.pathname === '/api/packages/refresh') {
    try {
      const body = await readBody(req);
      const data = await fetchPackagesWithTracks({ target: resolveTarget(body.target) });
      return sendJson(res, 200, { ok: true, ...data });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/config') {
    const emailTo =
      process.env.USER_PREF_EMAIL_TO ||
      process.env.EMAIL_TO ||
      'shubham@classmonitor.com';
    return sendJson(res, 200, {
      ok: true,
      emailTo,
      defaultAutoMail: true,
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/status') {
    return sendJson(res, 200, {
      ok: true,
      running: job.running,
      phase: job.phase,
      error: job.error,
      logs: job.logs.slice(-80),
      result: job.result,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      mail: job.mail || null,
    });
  }

  // Browser refresh → fresh panel (old PASS/FAIL clear). Running job ko kill nahi karta.
  if (req.method === 'POST' && url.pathname === '/api/reset') {
    if (job.running) {
      return sendJson(res, 200, {
        ok: true,
        cleared: false,
        running: true,
        message: 'A workflow is still running — status kept.',
      });
    }
    job.phase = 'idle';
    job.error = null;
    job.result = null;
    job.logs = [];
    job.mail = null;
    job.startedAt = null;
    job.finishedAt = null;
    return sendJson(res, 200, { ok: true, cleared: true, running: false });
  }

  if (req.method === 'POST' && url.pathname === '/api/open-url') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch (_) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON' });
      }
      const opened = await openDesktopUrl(body.url);
      return sendJson(res, opened.ok ? 200 : 400, opened);
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/run') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch (_) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON' });
      }
      const started = startJob(body);
      return sendJson(res, started.alreadyRunning ? 409 : 200, started);
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/send-mail') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch (_) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON' });
      }
      const to = normalizeRecipients(
        body.to || process.env.USER_PREF_EMAIL_TO || process.env.EMAIL_TO || ''
      ).join(', ');
      if (!to) {
        return sendJson(res, 400, { ok: false, error: 'Email add karo (recipients empty)' });
      }
      try {
        pushLog('Sending mail → ' + to);
        const sent = await sendDemoCompleteEmail({
          to,
          target: body.target || (job.result && job.result.target) || 'stage',
          steps: body.steps || (job.result && job.result.steps) || '',
          result: body.result || job.result || { ok: true },
          error: body.error || job.error,
        });
        pushLog('Mail sent → ' + sent.to);
        return sendJson(res, 200, { ok: true, ...sent });
      } catch (err) {
        const msg = String(err && err.message ? err.message : err);
        pushLog('Mail ERROR: ' + msg);
        return sendJson(res, 500, { ok: false, error: msg });
      }
    });
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[user-pref-button] http://127.0.0.1:${PORT}`);
});
