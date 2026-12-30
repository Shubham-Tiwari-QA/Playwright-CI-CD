/**
 * One-button local panel:
 *  - site visit tests
 *  - report email
 *  - Jenkins ClassMonitor-Daily-Site-Visit trigger
 *
 * Start: npm run storefront:button
 * Open:  http://127.0.0.1:5055
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { loadEnvFile } = require('../../utils/helpers');

const root = path.join(__dirname, '..', '..');
loadEnvFile(path.join(root, '.env'));

const PORT = Number(process.env.STOREFRONT_BUTTON_PORT || 5055);
const publicDir = path.join(__dirname, 'public');
const jenkinsUrl = (process.env.JENKINS_URL || 'http://localhost:8080').replace(/\/$/, '');
const jenkinsJob = process.env.JENKINS_STOREFRONT_JOB || 'ClassMonitor-Daily-Site-Visit';

let running = false;

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function serveFile(res, filePath, contentType) {
  const data = fs.readFileSync(filePath);
  res.writeHead(200, { 'Content-Type': contentType });
  res.end(data);
}

function runCommand(command, args, envExtra = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: root,
      env: {
        ...process.env,
        ...envExtra,
        CI: 'true',
        SITE_BASE_URL: process.env.SITE_BASE_URL || 'https://classmonitor.com',
        PLAYWRIGHT_BROWSERS_PATH:
          process.env.PLAYWRIGHT_BROWSERS_PATH ||
          path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
        PLAYWRIGHT_HTML_REPORT: 'playwright-report-storefront',
        PLAYWRIGHT_JSON_OUTPUT: 'playwright-report-storefront\\results.json',
        PLAYWRIGHT_JUNIT_OUTPUT: 'playwright-report-storefront\\junit.xml',
        PLAYWRIGHT_OUTPUT_DIR: 'test-results-storefront',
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
  const junitPath = path.join(root, 'playwright-report-storefront', 'junit.xml');
  if (!fs.existsSync(junitPath)) {
    return { total: 0, passed: 0, failed: 0, skipped: 0 };
  }
  const text = fs.readFileSync(junitPath, 'utf8');
  const total = Number((text.match(/tests="(\d+)"/) || [])[1] || 0);
  const failed = Number((text.match(/failures="(\d+)"/) || [])[1] || 0);
  const skipped = Number((text.match(/skipped="(\d+)"/) || [])[1] || 0);
  return {
    total,
    failed,
    skipped,
    passed: Math.max(total - failed - skipped, 0),
  };
}

function writeSummary(counts) {
  const reportsDir = path.join(root, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const summaryPath = path.join(reportsDir, 'storefront-execution-summary.txt');
  const text = [
    'ClassMonitor Daily Site Visit',
    `Status: ${counts.failed ? 'FAILURE' : 'SUCCESS'}`,
    `Site: ${(process.env.SITE_BASE_URL || 'https://classmonitor.com').replace(/\/$/, '')}`,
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

async function triggerJenkins(logs) {
  const user = (process.env.JENKINS_USER || '').trim();
  const token = (process.env.JENKINS_TOKEN || process.env.JENKINS_API_TOKEN || '').trim();
  const emailTo = (
    process.env.SF_EMAIL_TO ||
    process.env.EMAIL_TO ||
    'shubham@classmonitor.com'
  ).trim();

  const buildUrl =
    `${jenkinsUrl}/job/${encodeURIComponent(jenkinsJob)}/buildWithParameters` +
    `?SF_EMAIL_TO=${encodeURIComponent(emailTo)}`;

  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };

  if (user && token) {
    headers.Authorization =
      'Basic ' + Buffer.from(`${user}:${token}`).toString('base64');
  }

  try {
    // Crumb when security is on
    const crumbRes = await fetch(`${jenkinsUrl}/crumbIssuer/api/json`, {
      headers: user && token ? { Authorization: headers.Authorization } : {},
    });
    if (crumbRes.ok) {
      const crumb = await crumbRes.json();
      if (crumb && crumb.crumbRequestField && crumb.crumb) {
        headers[crumb.crumbRequestField] = crumb.crumb;
      }
    }

    const res = await fetch(buildUrl, {
      method: 'POST',
      headers,
    });

    if (res.status === 201 || res.status === 200 || res.status === 302) {
      logs.push(`Jenkins: started ${jenkinsJob}`);
      return true;
    }

    logs.push(`Jenkins: HTTP ${res.status} — ${await res.text().then((t) => t.slice(0, 180))}`);
    return false;
  } catch (err) {
    logs.push(`Jenkins: ${String(err && err.message ? err.message : err)}`);
    return false;
  }
}

async function runDailyCheck() {
  const logs = [];

  logs.push('1/3 Site testing…');
  const test = await runCommand('npm', ['run', 'test:storefront']);
  if (test.code !== 0) {
    logs.push(test.stdout.trim().split(/\r?\n/).slice(-8).join('\n'));
    logs.push(test.stderr.trim().split(/\r?\n/).slice(-8).join('\n'));
    throw new Error('Site testing failed');
  }
  logs.push('Site testing: OK');

  const counts = parseCountsFromJunit();
  writeSummary(counts);
  logs.push(`Result: Passed ${counts.passed}/${counts.total}`);

  logs.push('2/3 Sending email…');
  const mail = await runCommand('npm', ['run', 'storefront:email']);
  const emailSent = mail.code === 0;
  if (emailSent) {
    logs.push('Email: sent');
  } else {
    logs.push('Email: failed');
    logs.push(mail.stderr.trim().split(/\r?\n/).slice(-5).join('\n') || mail.stdout.trim().split(/\r?\n/).slice(-5).join('\n'));
  }

  logs.push('3/3 Triggering Jenkins…');
  const jenkinsStarted = await triggerJenkins(logs);

  return {
    ok: counts.failed === 0 && counts.total > 0,
    ...counts,
    emailSent,
    jenkinsStarted,
    logs,
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    return serveFile(res, path.join(publicDir, 'index.html'), 'text/html; charset=utf-8');
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, port: PORT, running });
  }

  if (req.method === 'POST' && url.pathname === '/api/run') {
    if (running) {
      return sendJson(res, 409, {
        ok: false,
        error: 'Already running. Wait for current check to finish.',
        logs: ['Busy'],
      });
    }

    running = true;
    try {
      const result = await runDailyCheck();
      return sendJson(res, result.ok ? 200 : 500, result);
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: String(err && err.message ? err.message : err),
        total: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        emailSent: false,
        jenkinsStarted: false,
        logs: [String(err && err.message ? err.message : err)],
      });
    } finally {
      running = false;
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  const page = `http://127.0.0.1:${PORT}`;
  console.log(`ClassMonitor Daily Button ready: ${page}`);
  console.log('Open that page and click "Run Daily Check".');

  // Open browser on Windows.
  if (process.platform === 'win32' && process.env.STOREFRONT_OPEN_BROWSER !== '0') {
    try {
      const browser = spawn('cmd', ['/c', 'start', '', page], {
        windowsHide: true,
        detached: true,
        stdio: 'ignore',
      });
      // Some restricted Windows sessions block cmd spawning. The panel itself
      // must stay alive even when the automatic browser open is unavailable.
      browser.on('error', (err) => console.warn('Browser open skipped:', err.message));
      browser.unref();
    } catch (err) {
      console.warn('Browser open skipped:', err.message);
    }
  }
});
