/**
 * ClassMonitor All Local Servers — master control panel.
 *
 * Lists every local server in this project, shows its live status,
 * starts any single server by name, and starts all of them with one click.
 *
 * Start: npm run all-local-servers:button
 * Open:  http://127.0.0.1:5053
 * Flags: --start-all  start every service as soon as the panel is up
 *        --check / --wait  print the panel URL if it is running (used by launchers)
 */
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { loadEnvFile } = require('../../utils/helpers');

const root = path.join(__dirname, '..', '..');
// Children read .env themselves, so pass on only the original environment.
const baseEnv = { ...process.env };
loadEnvFile(path.join(root, '.env'));

const PORT = Number(process.env.ALL_LOCAL_SERVERS_PORT || 5053);
const PAGE = `http://127.0.0.1:${PORT}`;
const publicDir = path.join(__dirname, 'public');
const logDir = path.join(root, 'logs', 'all-local-servers');
const START_TIMEOUT_MS = 30000;
const args = new Set(process.argv.slice(2));

const portFrom = (key, fallback) => Number((key && process.env[key]) || fallback);

/**
 * id      : stable key used by the API
 * name    : label shown inside the button
 * file    : node entry point, relative to the project root
 * health  : path that answers 200 when the service is up
 * api     : endpoint to show for services that have no web page
 * needs   : data file the service cannot run without
 */
const SERVERS = [
  { id: 'daily-check', name: 'Storefront Daily Check', group: 'main', portKey: 'STOREFRONT_BUTTON_PORT', port: 5055, file: 'scripts/storefront-daily/button-server.js', desc: 'Daily website check and report' },
  { id: 'subscription-flow', name: 'Subscription Flow', group: 'main', portKey: 'SUB_FLOW_BUTTON_PORT', port: 5056, file: 'scripts/subscription-flow/button-server.js', desc: 'Buy offline, batch and assign teacher' },
  { id: 'crm-order', name: 'CRM Order', group: 'main', portKey: 'CRM_ORDER_BUTTON_PORT', port: 5057, file: 'scripts/crm-order/button-server.js', desc: 'CRM sale to Stagelearn order' },
  { id: 'session-flow', name: 'Session Flow', group: 'main', portKey: 'SESSION_FLOW_BUTTON_PORT', port: 5058, file: 'scripts/session-flow/button-server.js', desc: 'Stagelearn session flow and mail' },
  { id: 'user-preference', name: 'User Preference', group: 'main', portKey: 'USER_PREF_BUTTON_PORT', port: 5059, file: 'scripts/user-preference/button-server.js', desc: 'User preference and enrollment flow' },
  { id: 'newcrm-api', name: 'NewCRM Assigned Leads API', group: 'main', portKey: 'NEWCRM_ASSIGNED_API_PORT', port: 5061, file: 'scripts/newcrm-assigned-api.js', api: 'POST /api/assigned-leads/today', desc: "API for today's assigned leads" },
  { id: 'bulk-lead-assign', name: 'Bulk Lead Assign', group: 'main', portKey: 'BULK_ASSIGN_BUTTON_PORT', port: 5062, file: 'scripts/bulk-lead-assign/button-server.js', desc: 'WhatsApp bulk lead assignment' },
  { id: 'teacher-success', name: 'Teacher Success 360°', group: 'main', portKey: 'TEACHER_SUCCESS_PORT', port: portFrom('PORT', 5179), file: 'scripts/teacher-success-demo/server.js', desc: 'Teacher success dashboard and class audit' },
  { id: 'hr-mail', name: 'HR Mail Composer', group: 'other', portKey: 'HR_MAIL_BUTTON_PORT', port: 5054, file: 'scripts/hr-mail/button-server.js', health: '/health', desc: 'Job application email drafts' },
  { id: 'irctc-finder', name: 'IRCTC Seat Finder', group: 'other', portKey: 'IRCTC_FINDER_PORT', port: 3030, file: 'irctc-seat-finder/server.js', health: '/', desc: 'Train seat availability search' },
  { id: 'mysql-viewer', name: 'MySQL Viewer', group: 'other', port: 8765, file: 'scripts/serve-mysql-viewer.js', health: '/', needs: 'reports/mysql-viewer.html', desc: 'Saved MySQL data view' },
  { id: 'ginimini-report', name: 'GiniMini QA Report', group: 'other', port: 8766, file: 'scripts/ginimini-serve-report.js', health: '/', needs: 'reports/ginimini-full-qa/GiniMini_Mobile_QA_Report_22-Dec-2026.html', desc: 'Saved GiniMini mobile QA report' },
].map((s) => ({ health: '/api/health', ...s, port: portFrom(s.portKey, s.port) }));

const state = new Map(SERVERS.map((s) => [s.id, { pending: null, child: null, error: null, startedAt: null }]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const done = (open) => { socket.destroy(); resolve(open); };
    socket.setTimeout(500, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

function request(port, urlPath, method = 'GET', timeout = 3000, headersOnly = false) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, timeout, agent: false }, (res) => {
      if (headersOnly) {
        resolve({ status: res.statusCode, body: '' });
        res.destroy();
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
      res.on('error', () => resolve({ status: 0, body: '' }));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve({ status: 0, body: '' }));
    req.end();
  });
}

async function probe(s) {
  if (!(await portOpen(s.port))) return 'off';
  const res = await request(s.port, s.health, 'GET', 5000, true);
  return res.status === 200 ? 'on' : 'busy';
}

function missingFile(s) {
  return [s.file, s.needs].find((f) => f && !fs.existsSync(path.join(root, f))) || null;
}

function view(s, status, error) {
  const st = state.get(s.id);
  return {
    id: s.id,
    name: s.name,
    group: s.group,
    desc: s.desc,
    port: s.port,
    file: s.file,
    url: s.api ? null : `http://127.0.0.1:${s.port}/`,
    api: s.api ? s.api.replace(' ', ` http://127.0.0.1:${s.port}`) : null,
    status,
    error: error || null,
    startedAt: status === 'on' ? st.startedAt : null,
  };
}

async function statusOf(s) {
  const st = state.get(s.id);
  if (st.pending) return view(s, 'starting');
  const missing = missingFile(s);
  if (missing) return view(s, 'missing', `Missing file: ${missing}`);
  const live = await probe(s);
  if (st.pending) return view(s, 'starting');
  if (live === 'on') { st.error = null; return view(s, 'on'); }
  if (live === 'busy') return view(s, 'error', `Port ${s.port} is in use but ${s.name} is not responding.`);
  return st.error ? view(s, 'error', st.error) : view(s, 'off');
}

const allStatus = () => Promise.all(SERVERS.map(statusOf));

function lastLogLines(file) {
  try {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const err = lines.filter((l) => /error|cannot find|EADDRINUSE|EACCES/i.test(l));
    return (err[0] || lines[lines.length - 1] || '').slice(0, 240);
  } catch { return ''; }
}

function childEnv(s) {
  const env = {
    ...baseEnv,
    CI: 'false',
    STOREFRONT_OPEN_BROWSER: '0',
    SUB_FLOW_OPEN_BROWSER: '0',
    CRM_ORDER_OPEN_BROWSER: '0',
    SESSION_FLOW_OPEN_BROWSER: '0',
  };
  if (s.portKey) env[s.portKey] = String(s.port);
  return env;
}

async function launch(s) {
  const st = state.get(s.id);
  const missing = missingFile(s);
  if (missing) return { started: false, alreadyRunning: false };
  const live = await probe(s);
  if (live === 'on') return { started: false, alreadyRunning: true };
  if (live === 'busy') return { started: false, alreadyRunning: false };

  st.error = null;
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, `${s.id}.log`);
  const fd = fs.openSync(logFile, 'w');
  let exit = null;
  let child;
  try {
    // Shares this panel's console so test commands do not open extra windows.
    child = spawn(process.execPath, [path.join(root, s.file)], {
      cwd: root,
      env: childEnv(s),
      windowsHide: true,
      stdio: ['ignore', fd, fd],
    });
  } finally {
    fs.closeSync(fd);
  }
  st.child = child;
  child.once('error', (err) => { exit = err.message; });
  child.once('exit', (code) => {
    exit = `Exited with code ${code}`;
    if (st.child === child) { st.child = null; st.startedAt = null; }
  });

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(300);
    if ((await probe(s)) === 'on') {
      st.startedAt = new Date().toISOString();
      console.log(`[on]    ${s.name} (${s.port})`);
      return { started: !exit, alreadyRunning: Boolean(exit) };
    }
    if (exit) break;
  }
  if (!exit) child.kill();
  st.error = lastLogLines(logFile) || exit || `Did not start within ${START_TIMEOUT_MS / 1000} seconds.`;
  console.error(`[error] ${s.name} (${s.port}): ${st.error}`);
  return { started: false, alreadyRunning: false };
}

async function startOne(s) {
  const st = state.get(s.id);
  if (!st.pending) {
    st.pending = launch(s)
      .catch((err) => { st.error = err.message; return { started: false, alreadyRunning: false }; })
      .finally(() => { st.pending = null; });
  }
  const result = await st.pending;
  return { ...result, ...(await statusOf(s)) };
}

function startAll() {
  return Promise.all(SERVERS.map(startOne));
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

async function handle(req, res) {
  if (!HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'Forbidden host' });
  const origin = req.headers.origin;
  if (req.method === 'POST' && origin && !HOSTS.has(origin.replace(/^http:\/\//, ''))) {
    return sendJson(res, 403, { ok: false, error: 'Forbidden origin' });
  }
  const { pathname } = new URL(req.url || '/', PAGE);

  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, service: 'all-local-servers', port: PORT, count: SERVERS.length });
  }
  if (req.method === 'GET' && pathname === '/api/servers') {
    const servers = await allStatus();
    return sendJson(res, 200, { ok: true, count: servers.length, online: servers.filter((s) => s.status === 'on').length, servers });
  }
  if (req.method === 'POST' && pathname === '/api/start-all') {
    const results = await startAll();
    return sendJson(res, 200, { ok: results.every((r) => r.status === 'on'), results });
  }
  const m = pathname.match(/^\/api\/start\/([^/]+)$/);
  if (req.method === 'POST' && m) {
    const key = decodeURIComponent(m[1]);
    const s = SERVERS.find((x) => x.id === key || x.name === key);
    if (!s) return sendJson(res, 404, { ok: false, error: `Unknown service: ${key}` });
    const result = await startOne(s);
    return sendJson(res, 200, { ok: result.status === 'on', ...result });
  }

  const name = pathname === '/' ? 'index.html' : pathname.slice(1);
  const type = TYPES[path.extname(name).toLowerCase()];
  if (req.method === 'GET' && type && /^[a-z0-9._-]+$/i.test(name)) {
    const file = path.join(publicDir, name);
    if (fs.existsSync(file)) {
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(file));
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

function openBrowser() {
  if (process.platform !== 'win32') return;
  try {
    const opener = spawn('cmd', ['/c', 'start', '', PAGE], { windowsHide: true, detached: true, stdio: 'ignore' });
    opener.on('error', (err) => console.warn(`Browser open skipped: ${err.message}`));
    opener.unref();
  } catch (err) {
    console.warn(`Browser open skipped: ${err.message}`);
  }
}

async function panelUp() {
  if (!(await portOpen(PORT))) return false;
  const res = await request(PORT, '/api/health', 'GET', 1500);
  return res.status === 200 && res.body.includes('all-local-servers');
}

// Used by the launcher scripts: prints the panel URL, exits 1 if it is not up.
async function checkPanel(waitMs) {
  const deadline = Date.now() + waitMs;
  while (!(await panelUp())) {
    if (Date.now() >= deadline) process.exit(1);
    await sleep(300);
  }
  if (args.has('--start-all')) await request(PORT, '/api/start-all', 'POST', 60000);
  console.log(PAGE);
}

function serve() {
  process.on('uncaughtException', (err) => console.error('[all-local-servers]', err));
  process.on('unhandledRejection', (err) => console.error('[all-local-servers]', err));

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: err.message });
      else res.end();
    });
  });
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use.` : err);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`All Services panel ready: ${PAGE} (${SERVERS.length} services)`);
    console.log('Keep this window open. Closing it stops the services started here.');
    if (args.has('--start-all')) startAll();
    if (process.env.ALL_LOCAL_SERVERS_OPEN_BROWSER === '1') openBrowser();
  });
}

if (args.has('--check')) checkPanel(0);
else if (args.has('--wait')) checkPanel(30000);
else serve();
